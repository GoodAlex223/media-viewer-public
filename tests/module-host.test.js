// v2 P1a: the module host (core/module-host.js), spec §§ 6.3, 6.5 step 3, 7.1–7.3, 7.9, 7.13. It imports each enabled
// module in dependency order and calls activate(host) under one 5 s race, keeps a failure to that module, and runs
// folder visits: a store call is checked for liveness at the call (plan C9), so a save asked for in onVisitEnd reaches
// the old folder and a later one is refused with no IPC (Review Focus 2). A failed read is never "absent" (Focus 1).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ModuleHost, ACTIVATION_TIMEOUT_MS } from '../core/module-host.js';

function row(id, extra = {}) {
    return {
        id,
        name: id,
        version: '1.2.3',
        description: '',
        root: 'e2e',
        entryPath: `modules/${id}/ui/index.js`,
        status: 'enabled',
        reason: null,
        enabledAtLaunch: true,
        enabledNext: true,
        defaultEnabled: false,
        requires: [],
        optional: [],
        folderFiles: [],
        ...extra,
    };
}

const listOf = (rows, order = rows.filter((r) => r.status !== 'invalid').map((r) => r.id)) => ({
    apiVersions: [1],
    order,
    restartNeeded: false,
    modules: rows,
});

function fakeApi(list) {
    return {
        listModules: vi.fn(async () => list),
        folderFileRead: vi.fn(async () => ({ status: 'ok', value: { n: 1 }, recovered: false })),
        folderFileWrite: vi.fn(async () => ({ success: true })),
        folderFileDelete: vi.fn(async () => ({ success: true })),
        logError: vi.fn(),
        logPerf: vi.fn(),
    };
}

function memStorage() {
    const map = new Map();
    return {
        map,
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k),
    };
}

const FILES = [
    { name: 'a.jpg', path: 'C:\\f\\a.jpg', size: 10, mtimeMs: 1000, type: 'image/jpeg', extra: 'not copied' },
    { name: 'b.mp4', path: 'C:\\f\\b.mp4', size: 20, mtimeMs: 2000, type: 'video/mp4' },
];

// A host over `rows`, whose modules are `modules[id]` (an object with activate, or a function returning one).
function makeHost(rows, modules, { files = FILES, storage = memStorage(), notify = vi.fn(), order } = {}) {
    const api = fakeApi(listOf(rows, order));
    const imported = [];
    const getFiles = vi.fn(() => files);
    const importModule = vi.fn(async (entryPath) => {
        const id = entryPath.split('/')[1];
        imported.push(id);
        const m = modules[id];
        return typeof m === 'function' ? m() : m;
    });
    const host = new ModuleHost({ api, notify, getFiles, importModule, storage });
    return { host, api, imported, getFiles, importModule, storage, notify };
}

// A module that records its host and returns `result`.
function capturing(result = {}) {
    const mod = { host: null };
    mod.activate = (h) => {
        mod.host = h;
        return result;
    };
    return mod;
}

describe('activation', () => {
    it('imports and activates the enabled modules in list order', async () => {
        const calls = [];
        const mk = (id) => ({ activate: () => calls.push(id) && {} });
        const { host, imported } = makeHost(
            [row('a'), row('b'), row('c')],
            { a: mk('a'), b: mk('b'), c: mk('c') },
            {
                order: ['c', 'a', 'b'],
            }
        );
        await host.start();
        expect(imported).toEqual(['c', 'a', 'b']);
        expect(calls).toEqual(['c', 'a', 'b']);
        expect(['a', 'b', 'c'].map((id) => host.outcome(id))).toEqual([
            { state: 'active', reason: null },
            { state: 'active', reason: null },
            { state: 'active', reason: null },
        ]);
    });

    it('does not import a module that is not enabled', async () => {
        const rows = [row('on'), row('off', { status: 'off' }), row('bl', { status: 'blocked', reason: 'x' })];
        const { host, imported } = makeHost(rows, { on: capturing(), off: capturing(), bl: capturing() });
        await host.start();
        expect(imported).toEqual(['on']);
        expect(host.outcome('off')).toBeNull();
    });

    it('records a module that throws as failed, and logs it with its id as the source', async () => {
        const boom = {
            activate: () => {
                throw new Error('x: planted activation failure');
            },
        };
        const { host, api } = makeHost([row('x'), row('y')], { x: boom, y: capturing() });
        await host.start();
        expect(host.outcome('x')).toEqual({ state: 'failed', reason: 'x: planted activation failure' });
        expect(host.outcome('y').state).toBe('active');
        expect(api.logError).toHaveBeenCalledWith(
            expect.objectContaining({ level: 'error', source: 'module:x', message: expect.stringContaining('planted') })
        );
    });

    it('records an entry with no activate function, or an import that fails, as failed', async () => {
        const { host } = makeHost([row('a'), row('b')], {
            a: { notActivate: true },
            b: () => {
                throw new Error('import failed');
            },
        });
        await host.start();
        expect(host.outcome('a').state).toBe('failed');
        expect(host.outcome('b')).toEqual({ state: 'failed', reason: 'import failed' });
    });

    it('blocks a module whose required module failed to start', async () => {
        const boom = {
            activate: () => {
                throw new Error('no');
            },
        };
        const { host, imported } = makeHost([row('a'), row('b', { requires: ['a'] }), row('c', { optional: ['a'] })], {
            a: boom,
            b: capturing(),
            c: capturing(),
        });
        await host.start();
        expect(host.outcome('b')).toEqual({ state: 'blocked', reason: 'disabled because a failed to start' });
        expect(imported).toEqual(['a', 'c']);
        expect(host.outcome('c').state).toBe('active'); // an optional dependency only orders
    });

    it('fills testApis for active modules only', async () => {
        const boom = {
            activate: () => {
                throw new Error('no');
            },
        };
        const { host } = makeHost([row('a'), row('b')], { a: capturing({ testApi: { ok: 1 } }), b: boom });
        await host.start();
        expect(host.testApis).toEqual({ a: { ok: 1 } });
    });

    it('is idempotent: a second start activates nothing again', async () => {
        const { host, imported } = makeHost([row('a')], { a: capturing() });
        await Promise.all([host.start(), host.start()]);
        await host.start();
        expect(imported).toEqual(['a']);
    });

    it.each([
        ['rejects', () => Promise.reject(new Error('ipc down'))],
        ['answers null', () => Promise.resolve(null)],
        ['answers a malformed list', () => Promise.resolve({ modules: 'x' })],
    ])('starts with no modules when listModules %s, and ready still resolves', async (_label, impl) => {
        const { host, api, imported } = makeHost([row('a')], { a: capturing() });
        api.listModules.mockImplementation(impl);
        host.start();
        await host.ready;
        expect(imported).toEqual([]);
        expect(host.list()).toBeNull();
        expect(host.testApis).toEqual({});
        expect(api.logError).toHaveBeenCalledOnce();
    });

    it('never rejects, even on a row it cannot read, and still settles ready', async () => {
        const { host, api } = makeHost([row('a', { requires: 5 })], { a: capturing() });
        await expect(host.start()).resolves.toBeUndefined();
        await host.ready;
        expect(api.logError).toHaveBeenCalledWith(expect.objectContaining({ source: 'modules' }));
    });

    it('settles ready when start does', async () => {
        const { host } = makeHost([], {});
        let settled = false;
        host.ready.then(() => (settled = true));
        await Promise.resolve();
        expect(settled).toBe(false);
        await host.start();
        expect(settled).toBe(true);
        expect(host.list()).toMatchObject({ order: [], modules: [] });
    });
});

describe('the activation timeout', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('is 5 s, covering import and activate together', () => {
        expect(ACTIVATION_TIMEOUT_MS).toBe(5000);
    });

    it('fails a module at 5,000 ms, not 4,999, and ignores its later result', async () => {
        let finish;
        const slow = { activate: () => new Promise((resolve) => (finish = resolve)) };
        const { host, api } = makeHost([row('slow'), row('next')], { slow, next: capturing() });
        let ready = false;
        host.start().then(() => (ready = true));
        await vi.advanceTimersByTimeAsync(4999);
        expect(host.outcome('slow')).toBeNull();
        expect(ready).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(ready).toBe(true);
        expect(host.outcome('slow')).toEqual({ state: 'failed', reason: 'did not finish activating within 5 s' });
        expect(host.outcome('next').state).toBe('active');
        expect(api.logError).toHaveBeenCalledWith(expect.objectContaining({ source: 'module:slow' }));
        finish({ testApi: { late: true } });
        await vi.advanceTimersByTimeAsync(0);
        expect(host.outcome('slow').state).toBe('failed');
        expect(host.testApis).toEqual({});
    });

    it('counts a slow import against the same 5 s', async () => {
        const { host, importModule } = makeHost([row('a')], {});
        importModule.mockImplementation(() => new Promise(() => {}));
        host.start();
        await vi.advanceTimersByTimeAsync(5000);
        expect(host.outcome('a').state).toBe('failed');
    });

    it('drops what a timed-out module registers late, and refuses its store', async () => {
        let finish;
        let lateHost;
        const slow = {
            activate: (h) => {
                lateHost = h;
                return new Promise((resolve) => (finish = resolve));
            },
        };
        // A second module, active, hands the test a real visit of this host.
        const watch = capturing();
        const { host, api } = makeHost(
            [row('slow', { folderFiles: [{ name: '.s.json', kind: 'data', maxBytes: 9 }] }), row('watch')],
            { slow, watch }
        );
        host.start();
        await vi.advanceTimersByTimeAsync(5000);
        let visit = null;
        watch.host.folder.onLoaded((v) => (visit = v));
        const onLoaded = vi.fn();
        lateHost.folder.onLoaded(onLoaded);
        finish({});
        await vi.advanceTimersByTimeAsync(0);
        host.beginVisit('C:\\f');
        expect(onLoaded).not.toHaveBeenCalled();
        expect(visit).not.toBeNull();
        expect(await lateHost.store.folderFile('.s.json').read(visit)).toEqual({
            status: 'unreadable',
            reason: 'module is not active',
        });
        expect(api.folderFileRead).not.toHaveBeenCalled();
    });
});

describe('the per-module host', () => {
    async function hostFor(extra = {}, opts = {}) {
        const mod = capturing();
        const made = makeHost([row('x', extra)], { x: mod }, opts);
        await made.host.start();
        return { ...made, h: mod.host };
    }

    // P1a's seven groups, and the eight v2 P1b added (plan Task 5, § 3.1).
    it('has the fifteen groups, and is frozen through', async () => {
        const { h } = await hostFor();
        expect(Object.keys(h).sort()).toEqual([
            'actions',
            'files',
            'folder',
            'log',
            'media',
            'module',
            'order',
            'path',
            'progress',
            'render',
            'services',
            'settings',
            'sorting',
            'store',
            'ui',
        ]);
        expect(() => {
            h.extra = 1;
        }).toThrow(TypeError);
        for (const group of Object.values(h)) {
            expect(Object.isFrozen(group)).toBe(true);
        }
        expect(h.module).toEqual({ id: 'x', version: '1.2.3' });
    });

    it('logs with the module id as the source, and perf lines with the id in front', async () => {
        const { h, api } = await hostFor();
        h.log.error('it broke');
        h.log.error('it broke', 'because');
        h.log.perf('scan=3ms');
        expect(api.logError.mock.calls).toEqual([
            [{ level: 'error', message: 'it broke', source: 'module:x' }],
            [{ level: 'error', message: 'it broke: because', source: 'module:x' }],
        ]);
        expect(api.logPerf).toHaveBeenCalledWith('[x] scan=3ms');
    });

    it('keeps settings under module.<id>.<key> as JSON, and falls back on a missing key or bad JSON', async () => {
        const { h, storage } = await hostFor();
        expect(h.settings.get('size', 7)).toBe(7);
        h.settings.set('size', { w: 2 });
        expect(storage.map.get('module.x.size')).toBe('{"w":2}');
        expect(h.settings.get('size', 7)).toEqual({ w: 2 });
        storage.map.set('module.x.bad', '{nope');
        expect(h.settings.get('bad', 'fb')).toBe('fb');
    });

    it.each([[''], ['a b'], ['k'.repeat(65)], ['a/b'], [7]])('refuses the setting key %j', async (key) => {
        const { h } = await hostFor();
        expect(() => h.settings.get(key)).toThrow();
        expect(() => h.settings.set(key, 1)).toThrow();
    });

    it('logs, and does not throw, when storage refuses a write', async () => {
        const storage = memStorage();
        storage.setItem = () => {
            throw new Error('quota');
        };
        const { h, api } = await hostFor({}, { storage });
        expect(() => h.settings.set('k', 1)).not.toThrow();
        expect(api.logError).toHaveBeenCalledWith(expect.objectContaining({ source: 'module:x' }));
    });

    it('maps notify to the notification system, with its action and level, and returns close()', async () => {
        const element = { remove: vi.fn() };
        const notify = vi.fn(() => element);
        const { h } = await hostFor({}, { notify });
        const run = vi.fn();
        const handle = h.ui.notify('Ready', 'success', { sticky: true, action: { label: 'Show', run } });
        expect(notify).toHaveBeenCalledWith('Ready', 'success', {
            sticky: true,
            actionButton: 'Show',
            actionCallback: expect.any(Function),
        });
        notify.mock.calls[0][2].actionCallback();
        expect(run).toHaveBeenCalledOnce();
        handle.close();
        expect(element.remove).toHaveBeenCalledOnce();
        h.ui.notify('plain');
        expect(notify).toHaveBeenLastCalledWith('plain', 'info', { sticky: false });
        h.ui.notify('odd', 'shout');
        expect(notify.mock.calls.at(-1)[1]).toBe('info');
    });

    it('lists the files as a frozen snapshot of name, path, size, mtimeMs and type', async () => {
        const { h } = await hostFor();
        const list = h.files.list();
        expect(list).toEqual([
            { name: 'a.jpg', path: 'C:\\f\\a.jpg', size: 10, mtimeMs: 1000, type: 'image/jpeg' },
            { name: 'b.mp4', path: 'C:\\f\\b.mp4', size: 20, mtimeMs: 2000, type: 'video/mp4' },
        ]);
        expect(Object.isFrozen(list)).toBe(true);
        expect(Object.isFrozen(list[0])).toBe(true);
    });
});

describe('visits and the folder-file store', () => {
    const DECL = [{ name: '.x_state.json', kind: 'data', maxBytes: 4096 }];

    async function started(extraRows = [], modules = {}) {
        const x = capturing();
        const made = makeHost([row('x', { folderFiles: DECL }), ...extraRows], { x, ...modules });
        await made.host.start();
        return { ...made, h: x.host };
    }

    it('calls onLoaded with the live visit and the file snapshot', async () => {
        const { host, h } = await started();
        const onLoaded = vi.fn();
        h.folder.onLoaded(onLoaded);
        host.beginVisit('C:\\f');
        const [visit, files] = onLoaded.mock.calls[0];
        expect(visit).toMatchObject({ folder: 'C:\\f' });
        expect(Object.isFrozen(visit)).toBe(true);
        expect(visit.isLive()).toBe(true);
        expect(files.map((f) => f.name)).toEqual(['a.jpg', 'b.mp4']);
        expect(h.folder.current()).toEqual({ path: 'C:\\f', name: 'f' });
        host.endVisit();
        expect(visit.isLive()).toBe(false);
        expect(h.folder.current()).toBeNull();
    });

    it('builds no snapshot when no module listens', async () => {
        const { host, getFiles } = await started();
        host.beginVisit('C:\\f');
        expect(getFiles).not.toHaveBeenCalled();
    });

    it('runs every handler though one throws and another rejects, logging each with its module', async () => {
        const y = capturing();
        const { host, h, api } = await started([row('y')], { y });
        h.folder.onLoaded(() => {
            throw new Error('sync boom');
        });
        y.host.folder.onLoaded(async () => {
            throw new Error('async boom');
        });
        const last = vi.fn();
        h.folder.onLoaded(last);
        host.beginVisit('C:\\f');
        await Promise.resolve();
        await Promise.resolve();
        expect(last).toHaveBeenCalledOnce();
        const sources = api.logError.mock.calls.map(([e]) => e.source);
        expect(sources).toEqual(expect.arrayContaining(['module:x', 'module:y']));
    });

    it('stops calling a handler once its disposer runs', async () => {
        const { host, h } = await started();
        const fn = vi.fn();
        const dispose = h.folder.onLoaded(fn);
        dispose();
        host.beginVisit('C:\\f');
        expect(fn).not.toHaveBeenCalled();
    });

    it('a write asked for inside onVisitEnd reaches the old folder (C9)', async () => {
        const { host, h, api } = await started();
        let visit;
        h.folder.onLoaded((v) => (visit ??= v)); // the first visit, C:\old
        h.folder.onVisitEnd((v) => {
            h.store.folderFile('.x_state.json').write(v, { frozen: true });
        });
        host.beginVisit('C:\\old');
        host.beginVisit('C:\\new'); // ends the old visit first
        expect(api.folderFileWrite).toHaveBeenCalledWith('x', 'C:\\old', '.x_state.json', { frozen: true });
        expect(visit.isLive()).toBe(false);
    });

    it('refuses a write or a read after the visit ended, with no IPC', async () => {
        const { host, h, api } = await started();
        let visit;
        h.folder.onLoaded((v) => (visit = v));
        host.beginVisit('C:\\f');
        host.endVisit();
        const file = h.store.folderFile('.x_state.json');
        expect(await file.write(visit, { n: 1 })).toEqual({ success: false, error: 'visit ended' });
        expect(await file.read(visit)).toEqual({ status: 'unreadable', reason: 'visit ended' });
        expect(await file.delete(visit)).toEqual({ success: false, error: 'visit ended' });
        expect(api.folderFileWrite).not.toHaveBeenCalled();
        expect(api.folderFileRead).not.toHaveBeenCalled();
        expect(api.folderFileDelete).not.toHaveBeenCalled();
    });

    it('issues the IPC at the call, so the value is the one at the call', async () => {
        const { host, h, api } = await started();
        let visit;
        h.folder.onLoaded((v) => (visit = v));
        host.beginVisit('C:\\f');
        const file = h.store.folderFile('.x_state.json');
        const pending = file.write(visit, { n: 1 });
        expect(api.folderFileWrite).toHaveBeenCalledOnce(); // before any await
        expect(await pending).toEqual({ success: true });
        expect(await file.read(visit)).toEqual({ status: 'ok', value: { n: 1 }, recovered: false });
        expect(api.folderFileRead).toHaveBeenCalledWith('x', 'C:\\f', '.x_state.json');
        await file.delete(visit);
        expect(api.folderFileDelete).toHaveBeenCalledWith('x', 'C:\\f', '.x_state.json');
    });

    it('maps an IPC failure to unreadable or an error, never absent (Review Focus 1)', async () => {
        const { host, h, api } = await started();
        let visit;
        h.folder.onLoaded((v) => (visit = v));
        host.beginVisit('C:\\f');
        api.folderFileRead.mockRejectedValueOnce(new Error('channel closed'));
        api.folderFileWrite.mockRejectedValueOnce(new Error('channel closed'));
        const file = h.store.folderFile('.x_state.json');
        expect(await file.read(visit)).toEqual({ status: 'unreadable', reason: 'channel closed' });
        expect(await file.write(visit, 1)).toEqual({ success: false, error: 'channel closed' });
        api.folderFileRead.mockResolvedValueOnce(undefined);
        expect((await file.read(visit)).status).toBe('unreadable');
    });

    // PR #100 review #13: read checks its reply's shape; write and delete passed anything but null through.
    const NO_REPLY = { success: false, error: 'no reply' };
    it.each([
        [{}, NO_REPLY],
        [0, NO_REPLY],
        ['garbage', NO_REPLY],
        [{ success: 'yes' }, NO_REPLY],
        [{ success: false, error: 7 }, NO_REPLY],
        [{ success: true, extra: 1 }, { success: true }],
        [
            { success: false, error: 'disk full', extra: 1 },
            { success: false, error: 'disk full' },
        ],
    ])('maps a write or delete reply %j to %j', async (reply, expected) => {
        const { host, h, api } = await started();
        let visit;
        h.folder.onLoaded((v) => (visit = v));
        host.beginVisit('C:\\f');
        api.folderFileWrite.mockResolvedValueOnce(reply);
        api.folderFileDelete.mockResolvedValueOnce(reply);
        const file = h.store.folderFile('.x_state.json');
        expect(await file.write(visit, 1)).toEqual(expected);
        expect(await file.delete(visit)).toEqual(expected);
    });

    it('throws for a folder file the module did not declare', async () => {
        const { h } = await started();
        expect(() => h.store.folderFile('.other.json')).toThrow(
            'x: folder file .other.json is not declared in module.json'
        );
    });

    it('throws for a visit this host did not make', async () => {
        const { host, h } = await started();
        host.beginVisit('C:\\f');
        const forged = Object.freeze({ id: 1, folder: 'C:\\elsewhere', isLive: () => true });
        expect(() => h.store.folderFile('.x_state.json').read(forged)).toThrow();
    });

    it("refuses a failed module's store", async () => {
        let failedHost;
        const boom = {
            activate: (hh) => {
                failedHost = hh;
                throw new Error('no');
            },
        };
        const { host, h, api } = await started(
            [row('bad', { folderFiles: [{ name: '.bad.json', kind: 'cache', maxBytes: 9 }] })],
            {
                bad: boom,
            }
        );
        let visit;
        h.folder.onLoaded((v) => (visit = v));
        host.beginVisit('C:\\f');
        expect(await failedHost.store.folderFile('.bad.json').read(visit)).toEqual({
            status: 'unreadable',
            reason: 'module is not active',
        });
        expect(api.folderFileRead).not.toHaveBeenCalled();
    });

    it('ends a live visit before the next begins, and endVisit is idempotent', async () => {
        const { host, h } = await started();
        const ended = vi.fn();
        h.folder.onVisitEnd(ended);
        host.endVisit(); // nothing live
        host.beginVisit('C:\\a');
        host.beginVisit('C:\\b');
        host.endVisit();
        host.endVisit();
        expect(ended.mock.calls.map(([v]) => v.folder)).toEqual(['C:\\a', 'C:\\b']);
    });
});

describe('deactivateAll', () => {
    // A save asked for in onVisitEnd is issued at once (C9), but the quit must not close the window before main has it:
    // the close flow awaits deactivateAll, which waits for every store call still in flight.
    it('waits for a store call still in flight, such as a save asked for in onVisitEnd', async () => {
        const x = capturing();
        const { host, api } = makeHost([row('x', { folderFiles: [{ name: '.x.json', kind: 'data', maxBytes: 99 }] })], {
            x,
        });
        await host.start();
        let finishWrite;
        api.folderFileWrite.mockImplementation(() => new Promise((resolve) => (finishWrite = resolve)));
        x.host.folder.onVisitEnd((v) => {
            x.host.store.folderFile('.x.json').write(v, { last: true });
        });
        host.beginVisit('C:\\f');
        host.endVisit();
        let done = false;
        host.deactivateAll().then(() => (done = true));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(done).toBe(false);
        finishWrite({ success: true });
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(done).toBe(true);
    });

    it('deactivates in reverse activation order, survives a throw, and leaves every store refusing', async () => {
        const order = [];
        const mk = (id, opts = {}) => {
            const mod = { host: null };
            mod.activate = (h) => {
                mod.host = h;
                return {
                    deactivate: async () => {
                        order.push(id);
                        if (opts.throws) {
                            throw new Error('deactivate failed');
                        }
                    },
                };
            };
            return mod;
        };
        const a = mk('a');
        const b = mk('b', { throws: true });
        const c = mk('c');
        const decl = [{ name: '.a.json', kind: 'cache', maxBytes: 9 }];
        const { host, api } = makeHost([row('a', { folderFiles: decl }), row('b'), row('c')], { a, b, c });
        await host.start();
        let visit;
        a.host.folder.onLoaded((v) => (visit = v));
        host.beginVisit('C:\\f');
        await expect(host.deactivateAll()).resolves.toBeUndefined();
        expect(order).toEqual(['c', 'b', 'a']);
        expect(api.logError).toHaveBeenCalledWith(expect.objectContaining({ source: 'module:b' }));
        expect(await a.host.store.folderFile('.a.json').read(visit)).toEqual({
            status: 'unreadable',
            reason: 'module is not active',
        });
        const late = vi.fn();
        a.host.folder.onLoaded(late);
        host.beginVisit('C:\\g');
        expect(late).not.toHaveBeenCalled();
    });

    // PR #100 review #6: the spec's own `return { deactivate() { … } }` shape reads `this`.
    it('calls deactivate as a method of the object activate returned', async () => {
        const teardown = {
            closed: 0,
            deactivate() {
                this.closed += 1;
            },
        };
        const { host, api } = makeHost([row('a')], { a: { activate: () => teardown } });
        await host.start();
        await host.deactivateAll();
        expect(teardown.closed).toBe(1);
        expect(api.logError).not.toHaveBeenCalled();
    });

    // PR #100 review #4: one deactivate that never settles held every older module's and the whole close flow.
    it('bounds each deactivate by the activation timeout, names the module, and still deactivates the older ones', async () => {
        const order = [];
        const a = { activate: () => ({ deactivate: () => order.push('a') }) };
        const b = {
            activate: () => ({
                deactivate: () => {
                    order.push('b');
                    return new Promise(() => {});
                },
            }),
        };
        const { host, api } = makeHost([row('a'), row('b')], { a, b });
        await host.start();
        vi.useFakeTimers();
        try {
            let done = false;
            host.deactivateAll().then(() => (done = true));
            await vi.advanceTimersByTimeAsync(ACTIVATION_TIMEOUT_MS - 1);
            expect(done).toBe(false);
            expect(order).toEqual(['b']);
            await vi.advanceTimersByTimeAsync(1);
            expect(done).toBe(true);
            expect(order).toEqual(['b', 'a']);
            expect(api.logError).toHaveBeenCalledWith(
                expect.objectContaining({
                    source: 'module:b',
                    message: 'Module b failed to deactivate: did not finish deactivating within 5 s',
                })
            );
        } finally {
            vi.useRealTimers();
        }
    });
});

// v2 P1b (plan Task 5, § 3.1): the groups a module needs to run a sort. Each maps to a dep MediaViewer supplies; a
// disposed module's calls that act refuse with no effect, by the list in core/host-api.js (what still answers: reads,
// logging, P1a's notify and settings.set, and what a run's finally gives back); its listeners are dropped.
// The header slot: each module that claims it gets its own part, an element made once and appended to the slot.
function fakeSlot() {
    const slot = {
        id: 'sortSlot',
        children: [],
        appendChild(el) {
            slot.children.push(el);
            el.parentNode = slot;
            return el;
        },
        ownerDocument: {
            createElement: (tag) => {
                const el = {
                    tag,
                    style: {},
                    dataset: {},
                    parentNode: null,
                    remove: vi.fn(() => {
                        slot.children = slot.children.filter((c) => c !== el);
                        el.parentNode = null;
                    }),
                };
                return el;
            },
        },
    };
    return slot;
}

function p1bGroups() {
    const fire = { willChange: [], toggled: [] };
    const slot = fakeSlot();
    return {
        fire: {
            willChange: (reason) => fire.willChange.forEach((fn) => fn(reason)),
            toggled: (on) => fire.toggled.forEach((fn) => fn(on)),
        },
        slot,
        groups: {
            sorting: {
                refuseStart: vi.fn(() => false),
                begin: vi.fn(),
                end: vi.fn(),
                isRunning: vi.fn(() => true),
                logRun: vi.fn(),
            },
            order: {
                commit: vi.fn(async () => ({ applied: true, committedPaths: ['C:\\f\\b.mp4'] })),
                restore: vi.fn(async () => {}),
                mark: vi.fn(() => ({ currentIndex: 0 })),
                current: vi.fn(() => 'similarity'),
                onWillChange: vi.fn((fn) => fire.willChange.push(fn)),
            },
            files: { current: vi.fn(() => ({ path: 'C:\\f\\a.jpg', index: 0 })) },
            progress: { update: vi.fn(), clear: vi.fn(), clearIfOrphaned: vi.fn() },
            media: {
                decodeJxlForHash: vi.fn(async () => ({ frames: [] })),
                toUrl: vi.fn((p) => `app://media-viewer/@fs/${p}`),
                isJxl: vi.fn(() => false),
                releaseVideo: vi.fn(),
            },
            features: {
                enabled: vi.fn(() => true),
                clipVector: vi.fn(() => undefined),
                needsExtraction: vi.fn(() => false),
                extract: vi.fn(async () => {}),
                onEmbeddingsToggled: vi.fn((fn) => fire.toggled.push(fn)),
            },
            render: { show: vi.fn(async () => {}) },
            ui: { sortSlot: vi.fn(() => slot), icons: vi.fn(), confirm: vi.fn(() => true) },
            path: { join: vi.fn((...p) => p.join('\\')), basename: vi.fn((p) => p.split('\\').pop()) },
            actions: { isBusy: vi.fn(() => false), refuseIfBusy: vi.fn(() => false) },
        },
    };
}

async function p1bHost(rows, modules, options = {}) {
    const g = p1bGroups();
    const api = fakeApi(listOf(rows));
    const storage = options.storage ?? memStorage();
    const host = new ModuleHost({
        api,
        notify: vi.fn(),
        getFiles: () => FILES,
        importModule: async (entryPath) => modules[entryPath.split('/')[1]],
        storage,
        ...g.groups,
    });
    await host.start();
    return { host, api, storage, ...g };
}

const sortRow = (id, extra = {}) =>
    row(id, {
        uses: [{ name: 'features', optional: false }],
        contributes: { sortSlot: true },
        legacySettingsKeys: ['sortKValue'],
        ...extra,
    });

describe('P1b host groups (§ 3.1)', () => {
    // P1b PR 2: the similarity module's hash pool notes a failed file and a failed canary at warn level, as the
    // renderer did, under the module's own source.
    it('log.warn writes a warn-level line under the module id', async () => {
        const mod = capturing();
        const { api } = await p1bHost([sortRow('sim')], { sim: mod });
        mod.host.log.warn('Hash failed: a.png', 'decode');
        mod.host.log.warn('Hash canary failed: x');
        expect(api.logError.mock.calls).toEqual([
            [{ level: 'warn', message: 'Hash failed: a.png: decode', source: 'module:sim' }],
            [{ level: 'warn', message: 'Hash canary failed: x', source: 'module:sim' }],
        ]);
    });

    it('maps every call to its dep, with the module id where core needs an owner', async () => {
        const mod = capturing();
        const { host, groups, slot } = await p1bHost([sortRow('sim')], { sim: mod });
        const h = mod.host;
        const c = new AbortController();
        const signal = c.signal;

        expect(h.sorting.refuseStart()).toBe(false);
        expect(groups.sorting.refuseStart).toHaveBeenCalledWith('sim');
        h.sorting.beginRun(c);
        expect(groups.sorting.begin).toHaveBeenCalledWith('sim', c);
        h.sorting.endRun(c);
        expect(groups.sorting.end).toHaveBeenCalledWith(c);
        expect(h.sorting.isRunning()).toBe(true);
        const perf = { label: 'Similarity sort', start: 0, outcome: 'done', phases: [] };
        h.sorting.logRun(perf);
        expect(groups.sorting.logRun).toHaveBeenCalledWith(perf);

        const isLive = () => true;
        const mark = h.order.mark();
        expect(await h.order.apply(['C:\\f\\b.mp4'], { kind: 'similarity', mark, isLive })).toEqual({
            applied: true,
            committedPaths: ['C:\\f\\b.mp4'],
        });
        expect(groups.order.commit).toHaveBeenCalledWith(['C:\\f\\b.mp4'], { kind: 'similarity', mark, isLive });
        await h.order.restore();
        expect(groups.order.restore).not.toHaveBeenCalled(); // refused while a run is on (PR #1 review #3)
        groups.sorting.isRunning.mockReturnValue(false);
        await h.order.restore();
        // P1b knows one module order kind, 'similarity' (core/order.js).
        expect(groups.order.restore).toHaveBeenCalledWith('similarity');
        expect(h.order.current()).toBe('similarity');

        expect(h.files.current()).toEqual({ path: 'C:\\f\\a.jpg', index: 0 });
        expect(h.files.count()).toBe(FILES.length);

        expect(h.actions.isBusy()).toBe(false);
        expect(h.actions.refuseIfBusy({ folderLoad: true })).toBe(false);
        expect(groups.actions.refuseIfBusy).toHaveBeenCalledWith({ folderLoad: true });
        h.actions.refuseIfBusy();
        expect(groups.actions.refuseIfBusy).toHaveBeenLastCalledWith({ folderLoad: false });

        h.progress.update({ phase: 'Computing hashes', current: 1, total: 2 });
        expect(groups.progress.update).toHaveBeenCalledWith({ phase: 'Computing hashes', current: 1, total: 2 });
        h.progress.clear();
        h.progress.clearIfOrphaned();
        expect([groups.progress.clear, groups.progress.clearIfOrphaned].map((f) => f.mock.calls.length)).toEqual([
            1, 1,
        ]);

        await h.render.show();
        expect(groups.render.show).toHaveBeenCalledOnce();
        // The module's own part of the slot, laid out as the slot's own, made once (PR #1 review round 2 #2).
        const part = h.ui.sortSlot();
        expect(slot.children).toEqual([part]);
        expect([part.tag, part.style.display, part.dataset.module]).toEqual(['span', 'contents', 'sim']);
        expect(h.ui.sortSlot()).toBe(part);
        expect(slot.children).toHaveLength(1);
        const root = {};
        h.ui.icons(root);
        expect(groups.ui.icons).toHaveBeenCalledWith(root);
        expect(h.ui.confirm('Sort 7,000 files?')).toBe(true);
        expect(groups.ui.confirm).toHaveBeenCalledWith('Sort 7,000 files?');

        await h.media.decodeJxl('C:\\f\\a.jxl', { purpose: 'hash', signal });
        expect(groups.media.decodeJxlForHash).toHaveBeenCalledWith('C:\\f\\a.jxl', { signal });
        expect(h.media.toUrl('C:\\f\\a.jpg')).toBe('app://media-viewer/@fs/C:\\f\\a.jpg');
        expect(h.media.isJxl('C:\\f\\a.jpg')).toBe(false);
        const video = {};
        h.media.releaseVideo(video);
        expect(groups.media.releaseVideo).toHaveBeenCalledWith(video);
        expect(h.path.join('C:\\f', '.hash_cache.json')).toBe('C:\\f\\.hash_cache.json');
        expect(h.path.basename('C:\\f\\a.jpg')).toBe('a.jpg');
        expect(host.outcome('sim')).toEqual({ state: 'active', reason: null });
    });

    it('media.decodeJxl serves only the hash queue', async () => {
        const mod = capturing();
        await p1bHost([sortRow('sim')], { sim: mod });
        expect(() => mod.host.media.decodeJxl('C:\\f\\a.jxl', { purpose: 'show' })).toThrow("purpose must be 'hash'");
    });

    it('the sort slot is only for the module whose manifest claims it', async () => {
        const mod = capturing();
        await p1bHost([sortRow('sim', { contributes: {} })], { sim: mod });
        expect(() => mod.host.ui.sortSlot()).toThrow("sim: sortSlot is not in module.json's contributes");
    });

    it('registers each sorter id once across modules, in the lowercase id form', async () => {
        const a = capturing();
        const b = capturing();
        const { host } = await p1bHost([sortRow('sim', { contributes: {} }), row('other')], { sim: a, other: b });
        a.host.sorting.registerSorter({ id: 'vptree', label: 'VP-Tree (Fastest)' });
        expect(() => b.host.sorting.registerSorter({ id: 'vptree', label: 'Mine' })).toThrow(
            'other: sorter vptree is already registered'
        );
        expect(() => b.host.sorting.registerSorter({ id: 'VP Tree', label: 'x' })).toThrow('other: sorter id');
        expect(host.sorters()).toEqual([{ id: 'vptree', label: 'VP-Tree (Fastest)', module: 'sim' }]);
    });

    it('a legacy setting is read and written raw under its own key; any other keeps the module. JSON form', async () => {
        const storage = memStorage();
        storage.setItem('sortKValue', '500');
        const mod = capturing();
        await p1bHost([sortRow('sim')], { sim: mod }, { storage });
        expect(mod.host.settings.get('sortKValue', '1')).toBe('500');
        mod.host.settings.set('sortKValue', '600');
        expect(storage.map.get('sortKValue')).toBe('600');
        storage.map.delete('sortKValue');
        expect(mod.host.settings.get('sortKValue', 'fallback')).toBe('fallback');
        mod.host.settings.set('other', 600);
        expect(storage.map.get('module.sim.other')).toBe('600');
        expect(mod.host.settings.get('other')).toBe(600);
        expect(storage.map.has('other')).toBe(false);
    });

    it("services.use returns core's features only to a module that declared it", async () => {
        const a = capturing();
        const b = capturing();
        const { groups } = await p1bHost([sortRow('sim'), row('other')], { sim: a, other: b });
        const features = a.host.services.use('features');
        expect(features.enabled()).toBe(true);
        expect(groups.features.enabled).toHaveBeenCalledOnce();
        await features.extract({ signal: null });
        expect(groups.features.extract).toHaveBeenCalledWith({ signal: null });
        expect(() => b.host.services.use('features')).toThrow("other: service features is not in module.json's uses");
        expect(() => a.host.services.use('magic')).toThrow("sim: service magic is not in module.json's uses");
    });

    it("collectStashes keeps each module's defined stash, by id, and logs a throwing hook", async () => {
        const a = capturing();
        const b = capturing();
        const c = capturing();
        const { host, api } = await p1bHost([row('a'), row('b'), row('c')], { a, b, c });
        a.host.files.onFileRemoved((p) => ({ hash: `h:${p}` }));
        b.host.files.onFileRemoved(() => undefined);
        c.host.files.onFileRemoved(() => {
            throw new Error('boom');
        });
        expect(host.collectStashes('C:\\f\\a.jpg')).toEqual({ a: { hash: 'h:C:\\f\\a.jpg' } });
        expect(api.logError).toHaveBeenCalledWith(expect.objectContaining({ source: 'module:c' }));
        expect(host.collectStashes('C:\\f\\none.jpg')).toEqual({ a: { hash: 'h:C:\\f\\none.jpg' } });
    });

    it('fileRemoved calls every hook and keeps nothing', async () => {
        const a = capturing();
        const { host } = await p1bHost([row('a')], { a });
        const hook = vi.fn(() => ({ kept: false }));
        a.host.files.onFileRemoved(hook);
        expect(host.fileRemoved('C:\\f\\a.jpg')).toBeUndefined();
        expect(hook).toHaveBeenCalledWith('C:\\f\\a.jpg');
    });

    it('fileRestored hands each module only its own stash', async () => {
        const a = capturing();
        const b = capturing();
        const { host } = await p1bHost([row('a'), row('b')], { a, b });
        const seenA = vi.fn();
        const seenB = vi.fn();
        a.host.files.onFileRestored(seenA);
        b.host.files.onFileRestored(seenB);
        host.fileRestored('C:\\f\\a.jpg', { a: { hash: '01' } });
        expect(seenA).toHaveBeenCalledWith('C:\\f\\a.jpg', { hash: '01' });
        expect(seenB).toHaveBeenCalledWith('C:\\f\\a.jpg', undefined);
        host.fileRestored('C:\\f\\b.jpg', undefined);
        expect(seenA).toHaveBeenLastCalledWith('C:\\f\\b.jpg', undefined);
    });

    it('fans out the will-change signal, the order change and the embeddings toggle, synchronously', async () => {
        const a = capturing();
        const { host, fire } = await p1bHost([sortRow('a')], { a });
        const seq = [];
        a.host.order.onWillChange((r) => seq.push(`will:${r}`));
        a.host.files.onOrderChanged((k) => seq.push(`changed:${k}`));
        a.host.services.use('features').onEmbeddingsToggled((on) => seq.push(`clip:${on}`));
        fire.willChange('folder');
        host.orderChanged('other');
        fire.toggled(false);
        seq.push('after');
        expect(seq).toEqual(['will:folder', 'changed:other', 'clip:false', 'after']);
    });

    it("drops a disposed module's listeners and refuses its calls, but lets its run give back what it held", async () => {
        const a = capturing();
        const { host, fire, groups } = await p1bHost([sortRow('a')], { a });
        const heard = vi.fn();
        a.host.order.onWillChange(heard);
        a.host.files.onOrderChanged(heard);
        a.host.files.onFileRemoved(() => 'stash');
        a.host.services.use('features').onEmbeddingsToggled(heard);
        await host.deactivateAll();

        fire.willChange('folder');
        host.orderChanged('other');
        fire.toggled(false);
        expect(heard).not.toHaveBeenCalled();
        expect(host.collectStashes('C:\\f\\a.jpg')).toEqual({});

        expect(a.host.sorting.refuseStart()).toBe(true);
        expect(groups.sorting.refuseStart).not.toHaveBeenCalled();
        expect(() => a.host.sorting.beginRun(new AbortController())).toThrow('a: module is not active');
        expect(groups.sorting.begin).not.toHaveBeenCalled();
        expect(await a.host.order.apply([], { kind: 'similarity', isLive: () => true })).toEqual({
            applied: false,
            reason: 'stale',
        });
        expect(groups.order.commit).not.toHaveBeenCalled();
        a.host.progress.update({ phase: 'x' });
        expect(groups.progress.update).not.toHaveBeenCalled();
        expect(a.host.actions.refuseIfBusy()).toBe(true);
        expect(a.host.ui.confirm('?')).toBe(false);

        const c = new AbortController();
        a.host.sorting.endRun(c);
        a.host.progress.clear();
        a.host.progress.clearIfOrphaned();
        expect(groups.sorting.end).toHaveBeenCalledWith(c);
        expect(groups.progress.clear).toHaveBeenCalledOnce();
        expect(groups.progress.clearIfOrphaned).toHaveBeenCalledOnce();
    });

    // PR #1 review #2: the contract says a disposed module's calls that act refuse with no effect. These P1b calls once
    // still reached core. What still answers is pinned too: reads, logging and P1a's notify and settings.set (a module is
    // disposed before its deactivate runs), and what a run's finally gives back.
    it("a disposed module's P1b calls that act refuse: the decode, the extraction, the icons and the slot", async () => {
        const a = capturing();
        const { host, groups, api } = await p1bHost([sortRow('a')], { a });
        const features = a.host.services.use('features');
        await host.deactivateAll();

        await expect(a.host.media.decodeJxl('C:\\f\\a.jxl', { purpose: 'hash' })).rejects.toThrow(
            'a: module is not active'
        );
        expect(groups.media.decodeJxlForHash).not.toHaveBeenCalled();
        expect(await features.extract({ signal: null })).toBeUndefined();
        expect(groups.features.extract).not.toHaveBeenCalled();
        a.host.ui.icons({});
        expect(groups.ui.icons).not.toHaveBeenCalled();
        expect(a.host.ui.sortSlot()).toBe(null);
        expect(groups.ui.sortSlot).not.toHaveBeenCalled();

        expect(features.enabled()).toBe(true);
        a.host.sorting.logRun({ label: 'Similarity sort', start: 0, outcome: 'stopped', phases: [] });
        expect(groups.sorting.logRun).toHaveBeenCalledOnce();
        a.host.log.error('late');
        expect(api.logError).toHaveBeenCalledWith(expect.objectContaining({ source: 'module:a' }));
    });

    // PR #1 review #3: Restore Order's will-change signal aborts a similarity run that is computing. Core's own callers
    // refuse first; a module's restore is refused here, before any signal.
    it("order.restore refuses while a run is on, before core's restore signals", async () => {
        const a = capturing();
        const { groups } = await p1bHost([sortRow('a')], { a });
        groups.sorting.isRunning.mockReturnValue(true);
        await a.host.order.restore();
        expect(groups.order.restore).not.toHaveBeenCalled();
    });

    // PR #1 review #6: a module id may be any name the registry's id rule accepts, and 'constructor' is one.
    it('a module named like an Object.prototype member keeps its own stash, and only its own', async () => {
        const a = capturing();
        const b = capturing();
        const { host } = await p1bHost([row('constructor'), row('b')], { constructor: a, b });
        const seen = vi.fn();
        a.host.files.onFileRemoved(() => ({ hash: '01' }));
        a.host.files.onFileRestored(seen);
        const stashes = host.collectStashes('C:\\f\\a.jpg');
        expect(Object.hasOwn(stashes, 'constructor')).toBe(true);
        expect(stashes.constructor).toEqual({ hash: '01' });
        host.fileRestored('C:\\f\\a.jpg', { b: { other: true } });
        expect(seen).toHaveBeenLastCalledWith('C:\\f\\a.jpg', undefined);
    });

    it('a stash returned as a promise is not kept, and its rejection is logged (PR #1 review #6)', async () => {
        const a = capturing();
        const { host, api } = await p1bHost([row('a')], { a });
        a.host.files.onFileRemoved(async () => {
            throw new Error('async boom');
        });
        expect(host.collectStashes('C:\\f\\a.jpg')).toEqual({});
        await new Promise((r) => setTimeout(r, 0));
        expect(api.logError).toHaveBeenCalledWith(
            expect.objectContaining({ source: 'module:a', message: expect.stringContaining('async boom') })
        );
    });

    // PR #1 review #8: core reads K back with `savedK || '500'`, which takes the text "undefined" as a value.
    it('a legacy setting set to undefined or null is removed, and a failed legacy read gives the fallback', async () => {
        const storage = memStorage();
        storage.setItem('sortKValue', '500');
        const mod = capturing();
        await p1bHost([sortRow('sim')], { sim: mod }, { storage });
        mod.host.settings.set('sortKValue', undefined);
        expect(storage.map.has('sortKValue')).toBe(false);
        storage.setItem('sortKValue', '500');
        mod.host.settings.set('sortKValue', null);
        expect(storage.map.has('sortKValue')).toBe(false);
        storage.getItem = () => {
            throw new Error('storage unavailable');
        };
        expect(mod.host.settings.get('sortKValue', 'fallback')).toBe('fallback');
    });

    // PR #1 review #10: a module that fails after its setup left its sorter listed and a dead button in the header.
    // Round 2 #2: the activation race does not stop activate, so a module that took the slot before its timeout could
    // append after the cleanup. Its part of the slot is detached instead, and a late append lands there, off screen.
    it('a module that fails to start loses its sorters, and its part of the slot, even for a late append', async () => {
        const g = p1bGroups();
        let late = null;
        const host = new ModuleHost({
            api: fakeApi(listOf([sortRow('sim'), row('other')])),
            notify: vi.fn(),
            getFiles: () => FILES,
            importModule: async (entryPath) =>
                ({
                    sim: {
                        activate: async (h) => {
                            h.sorting.registerSorter({ id: 'vptree', label: 'VP-Tree' });
                            const part = h.ui.sortSlot();
                            late = new Promise((resolve) =>
                                setTimeout(() => {
                                    part.appended = 'button'; // past the timeout: the module is failed by now
                                    resolve(part);
                                }, 40)
                            );
                            await late;
                        },
                    },
                    other: {
                        activate: (h) => {
                            h.sorting.registerSorter({ id: 'other-sort', label: 'Other' });
                            throw new Error('also failed');
                        },
                    },
                })[entryPath.split('/')[1]],
            storage: memStorage(),
            timeoutMs: 10,
            ...g.groups,
        });
        await host.start();
        expect(host.outcome('sim').state).toBe('failed');
        expect(host.outcome('other').state).toBe('failed');
        expect(host.sorters()).toEqual([]);
        expect(g.slot.children).toEqual([]);
        const part = await late;
        expect(part.parentNode).toBe(null); // the late append went into a detached part
        expect(part.remove).toHaveBeenCalledOnce();
        expect(g.slot.children).toEqual([]);
    });

    // The app closes after deactivateAll: the sort controls stay on screen through the quit's save.
    it('deactivateAll drops the sorters and leaves the slot as it is (PR #1 review #10)', async () => {
        const mod = capturing();
        const { host, slot } = await p1bHost([sortRow('sim')], { sim: mod });
        mod.host.sorting.registerSorter({ id: 'vptree', label: 'VP-Tree' });
        const part = mod.host.ui.sortSlot();
        await host.deactivateAll();
        expect(host.sorters()).toEqual([]);
        expect(slot.children).toEqual([part]);
        expect(part.remove).not.toHaveBeenCalled();
    });

    it('a host built without the P1b groups still runs P1a modules, and says which group is missing', async () => {
        const mod = capturing();
        const { host } = makeHost([row('a')], { a: mod });
        await host.start();
        expect(host.outcome('a')).toEqual({ state: 'active', reason: null });
        expect(() => mod.host.sorting.isRunning()).toThrow('host.sorting is not available');
        expect(host.collectStashes('C:\\f\\a.jpg')).toEqual({});
    });
});
