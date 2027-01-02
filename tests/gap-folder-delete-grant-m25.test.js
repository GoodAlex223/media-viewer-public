// Catches M25: folder-file-delete refuses a folder the user has not granted before the folder-file service runs, as
// folder-file-read does. Registered through the real IPC guard on a fake ipcMain, as in module-ipc.test.js.
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';
import { join } from 'path';
import { tmpdir } from 'os';

const require = createRequire(import.meta.url);
const { createIpcGuard } = require('../ipc-guard.js');
const { createTempDirRegistry } = require('../path-grants.js');
const { registerModuleIpc } = require('../main/module-ipc.js');

const APP_URL = 'app://media-viewer/index.html';
const GRANTED = join(tmpdir(), 'granted');
const UNGRANTED = join(tmpdir(), 'elsewhere');
const NAME = '.mod_state.json';
const trusted = { senderFrame: { url: APP_URL, parent: null } };

function setup() {
    const handlers = new Map();
    const guard = createIpcGuard({
        ipcMain: { handle: (channel, fn) => handlers.set(channel, fn), on: vi.fn() },
        grants: {
            resolveAllowed: async (p) => (p === GRANTED ? p : null),
            resolveEntry: async () => null,
            canonicalize: async (p) => p,
        },
        tempDirs: createTempDirRegistry(),
        expectedUrl: APP_URL,
        logger: { warn: vi.fn() },
    });
    const registry = {
        list: vi.fn(),
        setEnabled: vi.fn(),
        isActive: (id) => id === 'mod',
        folderFileDecl: (owner, name) => (owner === 'mod' && name === NAME ? { kind: 'data', maxBytes: 64 } : null),
    };
    const folderFiles = {
        read: vi.fn(async () => ({ status: 'absent' })),
        write: vi.fn(async () => ({ success: true })),
        remove: vi.fn(async () => ({ success: true })),
    };
    registerModuleIpc({ guard, registry, folderFiles });
    const call = (channel, ...args) => handlers.get(channel)(trusted, ...args);
    return { folderFiles, call };
}

describe('folder-file-delete (M25)', () => {
    it('refuses an ungranted folder and never reaches the service', async () => {
        const { call, folderFiles } = setup();
        // The same owner and name in the granted folder go through, so only the folder can be what is refused below.
        expect(await call('folder-file-delete', 'mod', GRANTED, NAME)).toEqual({ success: true });
        expect(folderFiles.remove).toHaveBeenCalledTimes(1);

        expect(await call('folder-file-delete', 'mod', UNGRANTED, NAME)).toEqual({
            success: false,
            error: 'Not permitted',
        });
        expect(folderFiles.remove).toHaveBeenCalledTimes(1);
    });
});
