// The harness the similarity glue cases moved onto (v2 P1b, plan Task 11). Not a test file.
// `viewer` holds what MediaViewer holds for the sort (the list, the cursor, the sorted flags, the guards, the sort run)
// with core's real OrderController and SortState; the real module host is built over it with the groups
// MediaViewer._moduleHostGroups builds; `mod` is the real SimilarityModule, activated by that host, its visit begun.
// A case sets the viewer's state where its old mock `this` set MediaViewer's, and stands in for a module member on
// `mod` where it stood in for that member on the old `this`.
import { vi } from 'vitest';
import { ModuleHost } from '../../../core/module-host.js';
import { OrderController, takeUserMark } from '../../../core/order.js';
import { SortState, formatSortPerf } from '../../../core/sorting.js';
import * as SimilarityEntry from '../../../modules/similarity/ui/index.js';
import { fakeHashPool } from '../../hash-pool-harness.js';
import { fakeDocument } from './fake-dom.js';
import { memFolderFiles, memStorage } from './fake-host.js';

export const FOLDER = '/f';

/** Files in `folder`, as the old cases listed them. */
export const media = (...names) =>
    names.map((n) => ({ name: n, path: `${FOLDER}/${n}`, size: 10, type: 'image/jpeg' }));
export const names = (files) => files.map((f) => f.name);

/** 'settled' if the promise settles (either way) within `ms`, else 'pending'. */
export function settledWithin(promise, ms) {
    return Promise.race([
        promise.then(
            () => 'settled',
            () => 'settled'
        ),
        new Promise((resolve) => setTimeout(() => resolve('pending'), ms)),
    ]);
}

/** A stand-in for the sorting Web Worker: records what it is sent and whether it was terminated. */
export class FakeWorker {
    static instances = [];
    constructor(url, options) {
        this.url = String(url);
        this.options = options;
        this.posted = [];
        this.terminated = false;
        this.onmessage = null;
        this.onerror = null;
        FakeWorker.instances.push(this);
    }
    postMessage(message) {
        this.posted.push(message);
    }
    terminate() {
        this.terminated = true;
    }
}

// The similarity module's list row, as main's registry gives it (module.json).
const ROW = Object.freeze({
    id: 'similarity',
    name: 'Similarity sort',
    version: '1.0.0',
    description: '',
    root: 'app',
    entryPath: 'modules/similarity/ui/index.js',
    status: 'enabled',
    reason: null,
    enabledAtLaunch: true,
    enabledNext: true,
    defaultEnabled: true,
    requires: [],
    optional: [],
    folderFiles: [
        { name: '.hash_cache.json', kind: 'cache', maxBytes: 134217728 },
        { name: '.sort_cache.json', kind: 'cache', maxBytes: 67108864 },
    ],
    uses: [{ name: 'features', optional: false }],
    contributes: { sortSlot: true },
    workers: ['workers/sorting-worker.js', 'workers/hash-worker.js'],
    legacySettingsKeys: ['sortAlgorithm', 'sortKValue'],
});

/**
 * The viewer, the host and the module, with the module's visit begun on `folder` (pass `visit: false` for none).
 * `files` is the open folder's list; `settings` seeds localStorage (sortAlgorithm, sortKValue); `viewer` overrides
 * any viewer field or method.
 */
export async function similarityHarness({
    files = [],
    folder = FOLDER,
    settings = {},
    viewer: over = {},
    visit = true,
} = {}) {
    const storage = memStorage(settings);
    const store = memFolderFiles();
    const doc = fakeDocument();
    const slot = doc.createElement('span');
    slot.id = 'sortSlot';
    const toggled = [];
    let moduleHost = null;

    const viewer = {
        mediaFiles: [...files],
        originalMediaFiles: [],
        currentIndex: 0,
        mlComparePairIndex: 0,
        moveHistory: [],
        isTournamentMode: false,
        isCompareMode: false,
        isSortedBySimilarity: false,
        isSortedByPrediction: false,
        isPredictionSorting: false,
        _fileOpInFlight: false,
        _folderLoadInFlight: false,
        _orderGeneration: 0,
        clipCache: new Map(),
        sorting: new SortState(),
        // core/order.js's restore re-check reads this name (D15's getter, until P1b's PR 2 rewires it).
        get isComputingHashes() {
            return this.sorting.isRunning('similarity');
        },
        get sortAbortController() {
            return this.sorting.controller;
        },
        _waitForRenderIdle: vi.fn(async () => true),
        _onOrderChanged: vi.fn(function (kind) {
            this._orderGeneration++;
            moduleHost?.orderChanged(kind);
        }),
        showMedia: vi.fn(async () => {}),
        showNotification: vi.fn(() => ({ remove: vi.fn() })),
        updateSortPredictionButton: vi.fn(),
        // core/order.js's restore still writes the old button's label until P1b's Task 10 removes that line.
        sortSimilarityBtn: { querySelector: () => ({ textContent: '' }) },
        // MediaViewer's own refusal helpers, as written there.
        _refuseIfFileOpInFlight() {
            if (!this._fileOpInFlight) {
                return false;
            }
            this.showNotification('Wait for the move to finish', 'info');
            return true;
        },
        _refuseIfFolderLoadInFlight() {
            if (!this._folderLoadInFlight) {
                return false;
            }
            this.showNotification('Wait for the folder to finish loading', 'info');
            return true;
        },
        // MediaViewer._refuseSortStart and _sortRunningNotice, as written there.
        _refuseSortStart(owner) {
            if (this.isTournamentMode) {
                return true;
            }
            if (this.sorting.isRunning() && this.sorting.owner !== owner) {
                const o = this.sorting.owner;
                const name = o === 'ai-sort' ? 'Prediction sort' : o === 'similarity' ? 'Similarity sort' : 'A sort is';
                this.showNotification(`⏳ ${name} in progress`, 'info');
                return true;
            }
            return false;
        },
        ...over,
    };
    viewer.order = new OrderController(viewer);

    const groups = {
        sorting: {
            refuseStart: (owner) => viewer._refuseSortStart(owner),
            begin: (owner, controller) => viewer.sorting.begin(owner, controller),
            end: (controller) => viewer.sorting.end(controller),
            isRunning: () => viewer.sorting.isRunning(),
            logRun: vi.fn((perf) => formatSortPerf(perf, perf.files ?? viewer.mediaFiles.length)),
        },
        order: {
            commit: (paths, options) => viewer.order.commit(paths, options),
            restore: (kind) => viewer.order.restore(kind),
            mark: () => takeUserMark(viewer),
            current: () => viewer.order.current(),
            onWillChange: (fn) => viewer.order.onWillChange(fn),
        },
        files: {
            current: () => {
                const f = viewer.mediaFiles[viewer.currentIndex];
                return f ? { path: f.path, index: viewer.currentIndex } : null;
            },
        },
        progress: { update: vi.fn(), clear: vi.fn(), clearIfOrphaned: vi.fn() },
        media: {
            decodeJxlForHash: vi.fn(async () => ({ frames: [{ pngBytes: new Uint8Array([1]) }] })),
            toUrl: (p) => `app://media-viewer/@fs/${p}`,
            isJxl: vi.fn((p) => p.endsWith('.jxl')),
            releaseVideo: vi.fn(),
        },
        features: {
            enabled: vi.fn(() => true),
            clipVector: (p) => viewer.clipCache.get(p),
            needsExtraction: vi.fn(() => false),
            extract: vi.fn(async () => {}),
            onEmbeddingsToggled: (fn) => toggled.push(fn),
        },
        render: { show: () => viewer.showMedia() },
        ui: { sortSlot: () => slot, icons: vi.fn(), confirm: vi.fn(() => true) },
        path: {
            join: (...parts) => parts.join('/'),
            basename: (p) => p.split(/[\\/]/).pop(),
        },
        actions: {
            isBusy: () => viewer._fileOpInFlight || viewer._folderLoadInFlight,
            refuseIfBusy: ({ folderLoad }) =>
                viewer._refuseIfFileOpInFlight() || (folderLoad && viewer._refuseIfFolderLoadInFlight()),
        },
    };
    const api = {
        listModules: vi.fn(async () => ({
            apiVersions: [1],
            order: ['similarity'],
            restartNeeded: false,
            modules: [ROW],
        })),
        folderFileRead: store.read,
        folderFileWrite: store.write,
        folderFileDelete: store.remove,
        logError: vi.fn(),
        logPerf: vi.fn(),
    };

    // The module's controls build with the global document (M-2: it never looks one up).
    const realDocument = globalThis.document;
    globalThis.document = doc;
    moduleHost = new ModuleHost({
        api,
        notify: (...args) => viewer.showNotification(...args),
        getFiles: () => viewer.mediaFiles,
        importModule: async () => SimilarityEntry,
        storage,
        ...groups,
    });
    await moduleHost.start();
    const mod = moduleHost.testApis.similarity;
    if (visit) {
        moduleHost.beginVisit(folder);
    }
    return {
        viewer,
        mod,
        host: moduleHost,
        groups,
        api,
        store,
        storage,
        slot,
        /** The module's own visit (null when none was begun). */
        get visit() {
            return mod._visit;
        },
        /** The perf lines the run logged, as core formats them. */
        perfLines: () => groups.sorting.logRun.mock.results.map((r) => r.value),
        /** The last run's perf object. */
        lastPerf: () => groups.sorting.logRun.mock.calls.at(-1)?.[0],
        /** The CLIP toggle's announcement, as core sends it. */
        toggleClip: (enabled) => toggled.map((fn) => fn(enabled)),
        restore: () => {
            globalThis.document = realDocument;
        },
    };
}

/**
 * Three images a, b, c in /f, past every guard, with the run's collaborators stubbed on the module (the old cases'
 * run context). The run's end is stubbed too (T4): with the real apply function the placement would hash files
 * restored mid-run. A case un-stubs a member with `delete h.mod.<name>` (the prototype's real one).
 */
export async function runHarness({ files = media('a', 'b', 'c'), settings = {}, viewer = {} } = {}) {
    const h = await similarityHarness({
        files,
        settings: { sortAlgorithm: 'vptree', sortKValue: '50', ...settings },
        viewer,
    });
    const m = h.mod;
    m.computePerceptualHash = vi.fn(async () => '0101');
    m.runSortingWorker = vi.fn(async ({ mediaFiles }) => mediaFiles.map((f) => f.path).reverse());
    m.loadSortCache = vi.fn(async () => null);
    m.loadHashCache = vi.fn(async () => 0);
    m.saveHashCache = vi.fn(async () => {});
    m.saveSortCache = vi.fn(async () => {});
    m.deleteSortCache = vi.fn(async () => {});
    m.formatTimeAgo = () => 'just now';
    m._applySimilarityOrder = vi.fn(async () => ({
        applied: true,
        stats: { cached: 0, added: 0, removed: 0 },
        committedPaths: [],
    }));
    m._offerSimilarityOrder = vi.fn();
    m._dismissSimilarityOffer = vi.fn();
    m._reportHashCanaryFailure = vi.fn();
    // G2 PR 2 T5: the run hashes through a pool. The fake hashes through the module's own computePerceptualHash,
    // serially and in path order, so every mock of it keeps its meaning. Each pool made is recorded.
    m.hashPools = [];
    m._createHashPool = function () {
        const pool = fakeHashPool((p) => this.computePerceptualHash(p));
        this.hashPools.push(pool);
        return pool;
    };
    return h;
}
