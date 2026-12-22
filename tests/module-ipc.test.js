// v2 P1a: the module channels (main/module-ipc.js), registered through the real IPC guard on a fake ipcMain. The
// refusals are the contract: a folder-file read the guard refuses is "unreadable", never "absent" (Review Focus 1),
// and an owner that is not active, or a name it did not declare, is refused before the service runs.
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';
import { join } from 'path';
import { tmpdir } from 'os';

const require = createRequire(import.meta.url);
const { createIpcGuard, ORDER_TURN_MS } = require('../ipc-guard.js');
const { createTempDirRegistry } = require('../path-grants.js');
const { registerModuleIpc } = require('../main/module-ipc.js');

const APP_URL = 'app://media-viewer/index.html';
const GRANTED = join(tmpdir(), 'granted');
const NAME = '.mod_state.json';
const trusted = { senderFrame: { url: APP_URL, parent: null } };
const foreign = { senderFrame: { url: 'app://media-viewer/other.html', parent: null } };

function setup({ resolveAllowed = async (p) => (typeof p === 'string' && p === GRANTED ? p : null) } = {}) {
    const handlers = new Map();
    const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn), on: vi.fn() };
    const grants = {
        resolveAllowed,
        resolveEntry: async () => null,
        canonicalize: async (p) => p,
    };
    const guard = createIpcGuard({
        ipcMain,
        grants,
        tempDirs: createTempDirRegistry(),
        expectedUrl: APP_URL,
        logger: { warn: vi.fn() },
    });
    const registry = {
        list: vi.fn(() => ({ apiVersions: [1], order: [], restartNeeded: false, modules: [] })),
        setEnabled: vi.fn(async () => ({ apiVersions: [1], order: [], restartNeeded: true, modules: [] })),
        isActive: (id) => id === 'mod',
        folderFileDecl: (owner, name) => (owner === 'mod' && name === NAME ? { kind: 'data', maxBytes: 64 } : null),
    };
    const folderFiles = {
        read: vi.fn(async () => ({ status: 'absent' })),
        write: vi.fn(async () => ({ success: true })),
        remove: vi.fn(async () => ({ success: true })),
    };
    registerModuleIpc({ guard, registry, folderFiles });
    const call = (channel, event, ...args) => handlers.get(channel)(event, ...args);
    return { handlers, registry, folderFiles, call };
}

describe('registerModuleIpc', () => {
    it('registers the five channels', () => {
        expect([...setup().handlers.keys()].sort()).toEqual([
            'folder-file-delete',
            'folder-file-read',
            'folder-file-write',
            'list-modules',
            'set-module-enabled',
        ]);
    });

    it("list-modules answers the registry's list, and null to a foreign page", async () => {
        const { call } = setup();
        expect(await call('list-modules', trusted)).toMatchObject({ apiVersions: [1] });
        expect(await call('list-modules', foreign)).toBeNull();
    });

    it('set-module-enabled takes an id and a boolean only', async () => {
        const { call, registry } = setup();
        expect(await call('set-module-enabled', trusted, 'mod', true)).toMatchObject({ restartNeeded: true });
        expect(registry.setEnabled).toHaveBeenCalledWith('mod', true);
        expect(await call('set-module-enabled', trusted, 'mod', 'yes')).toEqual({
            success: false,
            error: 'Not permitted',
        });
        expect(await call('set-module-enabled', trusted, 7, false)).toEqual({ success: false, error: 'Not permitted' });
        expect(registry.setEnabled).toHaveBeenCalledTimes(1);
    });

    it('folder-file-read passes an active owner and its declared name in a granted folder to the service', async () => {
        const { call, folderFiles } = setup();
        expect(await call('folder-file-read', trusted, 'mod', GRANTED, NAME)).toEqual({ status: 'absent' });
        expect(folderFiles.read).toHaveBeenCalledWith('mod', GRANTED, NAME);
    });

    it.each([
        ['an inactive owner', 'other', GRANTED, NAME],
        ['owner core', 'core', GRANTED, '.bulk_rated.json'],
        ['an undeclared name', 'mod', GRANTED, '.other.json'],
        ['a path as the name', 'mod', GRANTED, `sub/${NAME}`],
        ['an ungranted folder', 'mod', join(tmpdir(), 'elsewhere'), NAME],
    ])('folder-file-read refuses %s as unreadable, never absent', async (_label, owner, folder, name) => {
        const { call, folderFiles } = setup();
        expect(await call('folder-file-read', trusted, owner, folder, name)).toEqual({
            status: 'unreadable',
            reason: 'Not permitted',
        });
        expect(folderFiles.read).not.toHaveBeenCalled();
    });

    it('folder-file-write and -delete run for a declared name and refuse an undeclared one', async () => {
        const { call, folderFiles } = setup();
        expect(await call('folder-file-write', trusted, 'mod', GRANTED, NAME, { n: 1 })).toEqual({ success: true });
        expect(folderFiles.write).toHaveBeenCalledWith('mod', GRANTED, NAME, { n: 1 });
        expect(await call('folder-file-delete', trusted, 'mod', GRANTED, NAME)).toEqual({ success: true });
        expect(folderFiles.remove).toHaveBeenCalledWith('mod', GRANTED, NAME);
        const refused = { success: false, error: 'Not permitted' };
        expect(await call('folder-file-write', trusted, 'mod', GRANTED, '.other.json', {})).toEqual(refused);
        expect(await call('folder-file-delete', trusted, 'other', GRANTED, NAME)).toEqual(refused);
        expect(folderFiles.write).toHaveBeenCalledTimes(1);
        expect(folderFiles.remove).toHaveBeenCalledTimes(1);
    });

    // PR #100 review #1 and #2: the guard's grant check is async, so a later call could finish its checks first and
    // overtake an earlier one (a delete before the write asked for ahead of it, a read before the old visit's save).
    // Each check here waits until released, and the newest pending one is released first: without an order the three
    // calls run newest first; with one, only one check is ever pending.
    it("runs one owner's calls on one file name in arrival order, checks included, whatever the folder's spelling", async () => {
        const ALIAS = GRANTED.toUpperCase();
        const gates = [];
        const { folderFiles, call } = setup({
            resolveAllowed: (p) =>
                new Promise((resolve) => gates.push(() => resolve(p === GRANTED || p === ALIAS ? p : null))),
        });
        const seen = [];
        folderFiles.write.mockImplementation(async () => (seen.push('write'), { success: true }));
        folderFiles.remove.mockImplementation(async () => (seen.push('delete'), { success: true }));
        folderFiles.read.mockImplementation(async () => (seen.push('read'), { status: 'absent' }));
        const calls = [
            call('folder-file-write', trusted, 'mod', GRANTED, NAME, { n: 1 }),
            call('folder-file-delete', trusted, 'mod', GRANTED, NAME),
            call('folder-file-read', trusted, 'mod', ALIAS, NAME),
        ];
        for (let i = 0; i < 10; i++) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            gates.pop()?.();
        }
        await Promise.all(calls);
        expect(seen).toEqual(['write', 'delete', 'read']);
    });

    // The test above makes every call at once. A call made after an earlier one has finished must still find the queue
    // the later ones are in (PR #10 review #3; the atomic writer's M05, in the guard's queue).
    it('keeps a call made after the first of two finished behind the second', async () => {
        const { folderFiles, call } = setup();
        const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
        let releaseSecond;
        const seen = [];
        folderFiles.write.mockImplementation(async (_owner, _folder, _name, value) => {
            if (value.n === 2) {
                await new Promise((resolve) => (releaseSecond = resolve));
            }
            seen.push(`write ${value.n}`);
            return { success: true };
        });
        folderFiles.read.mockImplementation(async () => (seen.push('read'), { status: 'absent' }));
        const first = call('folder-file-write', trusted, 'mod', GRANTED, NAME, { n: 1 });
        const second = call('folder-file-write', trusted, 'mod', GRANTED, NAME, { n: 2 });
        await first;
        await tick(); // the first call's queue clean-up has run, and the second is held in the service
        expect(folderFiles.write).toHaveBeenCalledTimes(2);
        const read = call('folder-file-read', trusted, 'mod', GRANTED, NAME);
        await tick();
        expect(folderFiles.read).not.toHaveBeenCalled();
        releaseSecond();
        await Promise.all([second, read]);
        expect(seen).toEqual(['write 1', 'write 2', 'read']);
    });

    // A queue turns one hung call into a stall of every call behind it (memory: PR #87), so each turn is bounded.
    it('lets the next call on a file name start once a hung one has run for the turn bound', async () => {
        vi.useFakeTimers();
        try {
            const { folderFiles, call } = setup();
            folderFiles.write.mockImplementation(() => new Promise(() => {}));
            call('folder-file-write', trusted, 'mod', GRANTED, NAME, { n: 1 });
            const read = call('folder-file-read', trusted, 'mod', GRANTED, NAME);
            await vi.advanceTimersByTimeAsync(ORDER_TURN_MS - 1);
            expect(folderFiles.read).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            expect(await read).toEqual({ status: 'absent' });
        } finally {
            vi.useRealTimers();
        }
    });
});
