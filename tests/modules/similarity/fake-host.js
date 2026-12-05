// Fakes for the similarity module's unit tests (v2 P1b, plan Tasks 9 and 11): small working stand-ins for the deps
// MediaViewer hands the module host (core/module-host.js), over one shared `state`, with core's real SortState. Not a
// test file.
import { vi } from 'vitest';
import { SortState } from '../../../core/sorting.js';
import { fakeDocument } from './fake-dom.js';

export const FOLDER = 'C:\\f';

/** A file in FOLDER, shaped as the open folder's list gives it. */
export const fileAt = (name, folder = FOLDER) => ({
    name,
    path: `${folder}\\${name}`,
    size: 1,
    mtimeMs: 1,
    type: 'image/png',
});

export function memStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k),
    };
}

// main's folder-file store over a Map, (folder, name) → value. A read hands back a copy, as IPC does.
export function memFolderFiles() {
    const files = new Map();
    const key = (folder, name) => `${folder}|${name}`;
    return {
        get: (folder, name) => files.get(key(folder, name)),
        set: (folder, name, value) => files.set(key(folder, name), value),
        read: vi.fn(async (_owner, folder, name) =>
            files.has(key(folder, name))
                ? { status: 'ok', value: structuredClone(files.get(key(folder, name))), recovered: false }
                : { status: 'absent' }
        ),
        write: vi.fn(async (_owner, folder, name, value) => {
            files.set(key(folder, name), structuredClone(value));
            return { success: true };
        }),
        remove: vi.fn(async (_owner, folder, name) => {
            files.delete(key(folder, name));
            return { success: true };
        }),
    };
}

/**
 * The bridge and the P1b groups ModuleHost takes from MediaViewer, as fakes that behave like core's: one sort run
 * (SortState), an order commit that reorders state.files, Restore Order, the will-change and CLIP-toggle signals
 * (`fire`), the header slot, and the folder-file store (`store`).
 */
export function fakeViewerDeps({ files = [] } = {}) {
    const state = { files: [...files], currentIndex: 0, order: 'folder', tournament: false, busy: false };
    const sorting = new SortState();
    const listeners = { willChange: [], toggled: [] };
    const doc = fakeDocument();
    const slot = doc.createElement('span');
    slot.id = 'sortSlot';
    const store = memFolderFiles();
    const api = {
        listModules: vi.fn(async () => ({ apiVersions: [1], order: [], restartNeeded: false, modules: [] })),
        folderFileRead: store.read,
        folderFileWrite: store.write,
        folderFileDelete: store.remove,
        logError: vi.fn(),
        logPerf: vi.fn(),
    };
    const groups = {
        sorting: {
            refuseStart: vi.fn((owner) => state.tournament || (sorting.isRunning() && sorting.owner !== owner)),
            begin: vi.fn((owner, controller) => sorting.begin(owner, controller)),
            end: vi.fn((controller) => sorting.end(controller)),
            isRunning: () => sorting.isRunning(),
            logRun: vi.fn(),
        },
        order: {
            commit: vi.fn(async (paths, { isLive }) => {
                if (!isLive()) {
                    return { applied: false, reason: 'stale' };
                }
                const byPath = new Map(state.files.map((f) => [f.path, f]));
                state.files = paths.map((p) => byPath.get(p)).filter(Boolean);
                state.order = 'similarity';
                state.currentIndex = 0;
                return { applied: true, committedPaths: state.files.map((f) => f.path) };
            }),
            restore: vi.fn(async () => {
                state.order = 'folder';
            }),
            mark: vi.fn(() => Object.freeze({ currentIndex: state.currentIndex })),
            current: () => state.order,
            onWillChange: (fn) => listeners.willChange.push(fn),
        },
        files: {
            current: () => {
                const f = state.files[state.currentIndex];
                return f ? { path: f.path, index: state.currentIndex } : null;
            },
        },
        progress: { update: vi.fn(), clear: vi.fn(), clearIfOrphaned: vi.fn() },
        media: {
            decodeJxlForHash: vi.fn(async () => ({ frames: [] })),
            toUrl: (p) => `app://media-viewer/@fs/${p}`,
            isJxl: () => false,
            releaseVideo: vi.fn(),
        },
        features: {
            enabled: vi.fn(() => true),
            clipVector: vi.fn(() => undefined),
            needsExtraction: vi.fn(() => false),
            extract: vi.fn(async () => {}),
            onEmbeddingsToggled: (fn) => listeners.toggled.push(fn),
        },
        render: { show: vi.fn(async () => {}) },
        ui: { sortSlot: () => slot, icons: vi.fn(), confirm: vi.fn(() => true) },
        path: { join: (...parts) => parts.join('\\'), basename: (p) => p.split('\\').pop() },
        actions: { isBusy: () => state.busy, refuseIfBusy: vi.fn(() => state.busy) },
    };
    return {
        state,
        sorting,
        slot,
        store,
        api,
        groups,
        fire: {
            willChange: (reason) => listeners.willChange.forEach((fn) => fn(reason)),
            toggled: (enabled) => listeners.toggled.forEach((fn) => fn(enabled)),
        },
    };
}
