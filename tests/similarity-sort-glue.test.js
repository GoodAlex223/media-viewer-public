// G2 hash-sort glue (spec docs/superpowers/specs, G2 PR 1): the MediaViewer methods that connect
// similarity-sort.js to the app, tested by extracting their source.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'module';
import * as SimilaritySort from '../similarity-sort.js';
import * as HashPool from '../hash-pool.js';
import * as HashParity from '../hash-parity.js';
import * as MainThreadHash from '../main-thread-hash.js';
import { fakeHashPool } from './hash-pool-harness.js';
import { fieldSortState } from './feature-cache-harness.js';
import { Notifier } from '../core/notifications.js';

const require = createRequire(import.meta.url);
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '..', 'media-viewer.js'), 'utf-8');

// media-viewer.js imports the module as a namespace. An extracted method runs in the global scope, so
// it resolves `SimilaritySort` through the global object.
globalThis.SimilaritySort = SimilaritySort;
globalThis.HashPool = HashPool;
globalThis.HashParity = HashParity;
globalThis.MainThreadHash = MainThreadHash;

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

/** A MediaViewer method as a callable (the technique of media-viewer-utils.test.js, sync or async). */
function extract(name) {
    // The parameter list may hold one level of parentheses (a default like `isLive = () => true`).
    const match = source.match(new RegExp(`^ {4}(async\\s+)?${name}\\(((?:[^()]|\\([^()]*\\))*)\\)\\s*\\{`, 'm'));
    if (!match) {
        throw new Error(`Could not find method: ${name}`);
    }
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') {
            depth++;
        } else if (source[i] === '}' && --depth === 0) {
            const Ctor = match[1] ? AsyncFunction : Function;
            return new Ctor(match[2], source.slice(open + 1, i));
        }
    }
    throw new Error(`Unbalanced braces in: ${name}`);
}

/** A stand-in for the sorting Web Worker: records what it is sent and whether it was terminated. */
class FakeWorker {
    static instances = [];
    constructor(url) {
        this.url = url;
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

/** 'settled' if the promise settles (either way) within `ms`, else 'pending'. */
function settledWithin(promise, ms) {
    return Promise.race([
        promise.then(
            () => 'settled',
            () => 'settled'
        ),
        new Promise((resolve) => setTimeout(() => resolve('pending'), ms)),
    ]);
}

const media = (...names) => names.map((n) => ({ name: n, path: `/f/${n}`, size: 10, type: 'image/jpeg' }));
const names = (files) => files.map((f) => f.name);

/** A mock `this` for the similarity / AI sort entry points, past every guard; override per test. */
function similarityCtx(overrides = {}) {
    const label = { textContent: '' };
    return {
        get sorting() {
            return fieldSortState(this);
        },
        isTournamentMode: false,
        isPredictionSorting: false,
        isComputingHashes: false,
        isMlEnabled: true,
        isSortedBySimilarity: false,
        isSortedByPrediction: false,
        sortAbortController: null,
        mediaFiles: [],
        originalMediaFiles: [],
        currentIndex: 5,
        mlComparePairIndex: 3,
        sortSimilarityBtn: { querySelector: () => label },
        _refuseIfFileOpInFlight: vi.fn(() => false),
        _refuseIfFolderLoadInFlight: vi.fn(() => false),
        _waitForRenderIdle: vi.fn(async () => true),
        _onOrderChanged: vi.fn(),
        _dismissSimilarityOffer: vi.fn(),
        _invalidateSimilarityRun: vi.fn(),
        // PR #87: the gen bump (which aborts the gen's signal), the run's hold on the button, and the one pool
        // sequence: the real ones, by default.
        _similarityGenAbort: new AbortController(),
        _bumpSimilarityRunGen: extract('_bumpSimilarityRunGen'),
        _beginSimilarityRunState: extract('_beginSimilarityRunState'),
        _endSimilarityRunState: extract('_endSimilarityRunState'),
        _hashThroughPool: extract('_hashThroughPool'),
        _reportHashCanaryFailure: vi.fn(),
        // Both Restore Order handlers delegate to the shared protocol (PR #85 #21): the real one, by default.
        _restoreOriginalOrder: extract('_restoreOriginalOrder'),
        _originalOrderOverLive: extract('_originalOrderOverLive'),
        showMedia: vi.fn(async () => {}),
        showNotification: vi.fn(),
        updateSortPredictionButton: vi.fn(),
        // G2 PR 2 T5: the run and the placement hash through a pool. The fake hashes through this context's own
        // computePerceptualHash, serially and in path order, so every mock of it keeps its meaning. Each pool made
        // is recorded.
        hashPools: [],
        _createHashPool() {
            const pool = fakeHashPool((p) => this.computePerceptualHash(p));
            this.hashPools.push(pool);
            return pool;
        },
        ...overrides,
    };
}

// On screen: [c, a, d]. b was moved since the sort; d was restored by an undo and is absent from the snapshot.
const screenState = () => ({
    mediaFiles: media('c', 'a', 'd'),
    originalMediaFiles: media('a', 'b', 'c'),
});

describe('Restore Order keeps every listed file (spec § 7, A1)', () => {
    it('similarity Restore Order: snapshot order, moved files dropped, restored files appended', async () => {
        const ctx = similarityCtx({ ...screenState(), isSortedBySimilarity: true });
        await extract('handleSortBySimilarity').call(ctx, false);
        expect(names(ctx.mediaFiles)).toEqual(['a', 'c', 'd']);
        expect(ctx._onOrderChanged).toHaveBeenCalledWith('other');
        expect(ctx.currentIndex).toBe(0);
    });

    it('AI toggle-off: the same rule', async () => {
        const ctx = similarityCtx({ ...screenState(), isSortedByPrediction: true });
        await extract('handleSortByPrediction').call(ctx);
        expect(names(ctx.mediaFiles)).toEqual(['a', 'c', 'd']);
        expect(ctx._onOrderChanged).toHaveBeenCalledWith('other');
        // F2: an order change makes a similarity order in flight (Show's apply) stale.
        expect(ctx._invalidateSimilarityRun).toHaveBeenCalledOnce();
    });

    it('Tournament entry: the same rule', () => {
        const ctx = similarityCtx({ ...screenState(), isSortedBySimilarity: true });
        extract('restoreOriginalOrderForTournament').call(ctx);
        expect(names(ctx.mediaFiles)).toEqual(['a', 'c', 'd']);
    });

    // T6: showMedia() returns early on isLoading, so a restore committed mid-render would leave the screen on
    // another file than the cursor. Both paths wait for render idle first, then re-check before they commit. PR #85
    // #21: both run one protocol, _restoreOriginalOrder(kind), so every case below runs for both kinds.
    describe('Restore Order waits for an in-flight render (T6)', () => {
        const restorePaths = {
            similarity: {
                method: 'handleSortBySimilarity',
                args: [false],
                flag: 'isSortedBySimilarity',
                notice: ['📋 Restored original order', 'success'],
            },
            prediction: {
                method: 'handleSortByPrediction',
                args: [],
                flag: 'isSortedByPrediction',
                notice: ['Restored original order', 'info'],
            },
        };
        const kinds = Object.keys(restorePaths);

        /** A restore-ready ctx whose `_waitForRenderIdle` runs `during(ctx)`; seq records wait/commit/render. */
        function restoreCtx(kind, during = () => {}) {
            const seq = [];
            const ctx = similarityCtx({
                ...screenState(),
                [restorePaths[kind].flag]: true,
                _fileOpInFlight: false,
                _folderLoadInFlight: false,
                _orderGeneration: 0,
                _refuseIfFileOpInFlight: extract('_refuseIfFileOpInFlight'),
                _refuseIfFolderLoadInFlight: extract('_refuseIfFolderLoadInFlight'),
            });
            ctx._waitForRenderIdle = vi.fn(async () => {
                seq.push('wait');
                during(ctx);
                return true;
            });
            ctx._onOrderChanged = vi.fn(() => seq.push('commit'));
            ctx.showMedia = vi.fn(async () => seq.push('render'));
            return { ctx, seq };
        }

        const run = (kind, ctx) => extract(restorePaths[kind].method).call(ctx, ...restorePaths[kind].args);

        it.each(kinds)('%s: the handler delegates to _restoreOriginalOrder with its kind', async (kind) => {
            const { ctx } = restoreCtx(kind);
            ctx._restoreOriginalOrder = vi.fn(async () => {});
            await run(kind, ctx);
            expect(ctx._restoreOriginalOrder.mock.calls).toEqual([[kind]]);
        });

        it.each(kinds)('%s: Restore Order waits for an in-flight render, then restores and renders', async (kind) => {
            const { ctx, seq } = restoreCtx(kind);
            await run(kind, ctx);
            expect(seq).toEqual(['wait', 'commit', 'render']);
            expect(names(ctx.mediaFiles)).toEqual(['a', 'c', 'd']);
            expect(ctx[restorePaths[kind].flag]).toBe(false);
            expect(ctx.currentIndex).toBe(0);
            // The prediction kind also resets the compare pair index; the similarity kind leaves it.
            expect(ctx.mlComparePairIndex).toBe(kind === 'prediction' ? 0 : 3);
            expect(ctx.showNotification.mock.calls).toEqual([restorePaths[kind].notice]);
            expect(ctx.updateSortPredictionButton).toHaveBeenCalledTimes(kind === 'prediction' ? 1 : 0);
            expect(ctx.sortSimilarityBtn.querySelector('.btn-label').textContent).toBe(
                kind === 'similarity' ? 'Sort by Similarity' : ''
            );
            // The invalidation stays first, ahead of the wait (F2).
            expect(ctx._invalidateSimilarityRun.mock.invocationCallOrder[0]).toBeLessThan(
                ctx._waitForRenderIdle.mock.invocationCallOrder[0]
            );
        });

        // PR #85 review #2: the wait is capped. A render still running at the cap (a stranded isLoading, a long
        // JXL decode) must not be restored under: showMedia() would return early, leaving the screen on one file
        // and the cursor on another.
        it.each(kinds)(
            '%s: a render still running at the cap refuses with a notice and restores nothing (#2)',
            async (kind) => {
                const { ctx } = restoreCtx(kind);
                ctx._waitForRenderIdle = vi.fn(async () => false);
                const before = ctx.mediaFiles;
                await run(kind, ctx);
                expect(ctx.mediaFiles).toBe(before);
                expect(ctx[restorePaths[kind].flag]).toBe(true);
                expect(ctx._onOrderChanged).not.toHaveBeenCalled();
                expect(ctx.showMedia).not.toHaveBeenCalled();
                expect(ctx.showNotification.mock.calls).toEqual([['Wait for the file to finish loading', 'info']]);
            }
        );

        // One table for both kinds (PR #85 #21): each change lands during the wait.
        const changes = {
            'the path already restored': [(ctx, kind) => (ctx[restorePaths[kind].flag] = false), null],
            'a forced re-sort started': [(ctx) => (ctx.isComputingHashes = true), null],
            // The re-sort chip (handleSortByPrediction({ resort: true })) can start an AI sort during the wait.
            'an AI sort started': [(ctx) => (ctx.isPredictionSorting = true), null],
            'Tournament mode': [(ctx) => (ctx.isTournamentMode = true), null],
            'a file action': [(ctx) => (ctx._fileOpInFlight = true), 'Wait for the move to finish'],
            'a folder load': [(ctx) => (ctx._folderLoadInFlight = true), 'Wait for the folder to finish loading'],
            // Fix round 1: an order committed during the wait, with every flag back to clear (a folder load that
            // finished, a cache-hit similarity sort whose finally released isComputingHashes).
            'an order change (every flag clear)': [(ctx) => ctx._orderGeneration++, null],
            // The reviewer's scenario: during the wait, a cache-hit similarity sort commits over the order on screen
            // and snapshots it as originalMediaFiles. Restoring to that snapshot would restore the sorted order.
            'a similarity sort committed': [
                (ctx) => {
                    ctx._orderGeneration++;
                    ctx.isSortedBySimilarity = true;
                    ctx.originalMediaFiles = [...ctx.mediaFiles];
                },
                null,
            ],
        };

        it.each(kinds.flatMap((kind) => Object.keys(changes).map((key) => [kind, key])))(
            '%s: %s during the wait restores nothing and renders nothing',
            async (kind, key) => {
                const [change, notice] = changes[key];
                const { ctx } = restoreCtx(kind, (c) => change(c, kind));
                const before = ctx.mediaFiles;
                await run(kind, ctx);
                expect(ctx._waitForRenderIdle).toHaveBeenCalledOnce();
                expect(ctx.mediaFiles).toBe(before);
                expect(ctx._onOrderChanged).not.toHaveBeenCalled();
                expect(ctx.showMedia).not.toHaveBeenCalled();
                if (notice) {
                    expect(ctx.showNotification.mock.calls).toEqual([[notice, 'info']]);
                } else {
                    expect(ctx.showNotification).not.toHaveBeenCalled();
                }
            }
        );
    });
});

// ---------------------------------------------------------------------------------------------------
// The run (spec § 6–7, T3): it works on a snapshot taken at the press, saves hashes as it goes, restores
// nothing on cancel or failure, and writes nothing once stale.
// ---------------------------------------------------------------------------------------------------

/** The run's globals (window.electronAPI.path, localStorage, confirm), installed per test. */
let store;
function useRunGlobals() {
    let saved;
    let errorSpy;
    beforeEach(() => {
        saved = { window: globalThis.window, localStorage: globalThis.localStorage, confirm: globalThis.confirm };
        store = { sortKValue: '50' };
        globalThis.window = {
            electronAPI: { path: { join: (a, b) => `${a}/${b}`, basename: (p) => p.split('/').pop() } },
        };
        globalThis.localStorage = {
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => {
                store[k] = String(v);
            },
        };
        globalThis.confirm = () => true;
        errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
        globalThis.window = saved.window;
        globalThis.localStorage = saved.localStorage;
        globalThis.confirm = saved.confirm;
        errorSpy.mockRestore();
    });
}

/**
 * Three images a, b, c in /f, past every guard, with the run's collaborators stubbed. The run's end is
 * stubbed too (T4): with the real apply function the placement would hash files restored mid-run.
 */
function runCtx(overrides = {}) {
    return similarityCtx({
        sortAlgorithm: 'vptree',
        baseFolderPath: '/f',
        mediaFiles: media('a', 'b', 'c'),
        currentIndex: 0,
        moveHistory: [],
        isCompareMode: false,
        perceptualHashes: new Map(),
        clipCache: new Map(),
        enableClipFeatures: false,
        _similarityRunGen: 0,
        _orderGeneration: 0,
        computePerceptualHash: vi.fn(async () => '0101'),
        runSortingWorker: vi.fn(async ({ mediaFiles }) => mediaFiles.map((f) => f.path).reverse()),
        loadSortCache: vi.fn(async () => null),
        loadHashCache: vi.fn(async () => 0),
        saveHashCache: vi.fn(async () => {}),
        saveSortCache: vi.fn(async () => {}),
        deleteSortCache: vi.fn(async () => {}),
        updateSortProgress: vi.fn(),
        clearProgressNotification: vi.fn(),
        formatTimeAgo: () => 'just now',
        _logSortPerf: vi.fn(),
        kickoffBackgroundExtractionIfEnabled: vi.fn(async () => {}),
        clipVectorsNeedExtraction: () => false,
        _isStaleSimilarityRun: extract('_isStaleSimilarityRun'),
        _assertSimilarityRunLive: extract('_assertSimilarityRunLive'),
        _applySimilarityOrder: vi.fn(async () => ({
            applied: true,
            stats: { cached: 0, added: 0, removed: 0 },
            committedPaths: [],
        })),
        _offerSimilarityOrder: vi.fn(),
        _dismissSimilarityOffer: vi.fn(),
        ...overrides,
    });
}

describe('the run (spec § 6–7, T3)', () => {
    const handleSortBySimilarity = extract('handleSortBySimilarity');
    useRunGlobals();

    // Mid-run, during the first hash: b is moved out of the live list and d is restored into it.
    const moveBRestoreD = (ctx) => async () => {
        ctx.mediaFiles.splice(1, 1);
        ctx.mediaFiles.push(...media('d'));
        return '0101';
    };

    it('captures the algorithm and K at the press: a change mid-run sorts and saves with the captured ones', async () => {
        const ctx = runCtx();
        ctx.computePerceptualHash.mockImplementationOnce(async () => {
            ctx.sortAlgorithm = 'mst';
            store.sortKValue = '7';
            return '0101';
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.runSortingWorker).toHaveBeenCalledWith(
            expect.objectContaining({ algorithm: 'vptree', maxComparisons: 50 })
        );
        expect(ctx.saveSortCache.mock.calls[0][0]).toBe('vptree');
    });

    it('hashes the snapshot taken at the press, not the live list', async () => {
        const ctx = runCtx();
        ctx.computePerceptualHash.mockImplementationOnce(moveBRestoreD(ctx));
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.computePerceptualHash.mock.calls.map((c) => c[0])).toEqual(['/f/a', '/f/b', '/f/c']);
        expect(ctx.runSortingWorker.mock.calls[0][0].mediaFiles).toEqual([
            { path: '/f/a' },
            { path: '/f/b' },
            { path: '/f/c' },
        ]);
    });

    it('Cancel leaves the list as it is and saves the hashes computed so far', async () => {
        const ctx = runCtx();
        const listBefore = ctx.mediaFiles;
        ctx.computePerceptualHash
            .mockImplementationOnce(async () => '0101')
            .mockImplementationOnce(async () => {
                ctx.sortAbortController.abort();
                return '0101';
            });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx._orderGeneration).toBe(0);
        expect(ctx.saveHashCache).toHaveBeenCalledWith('/f');
        expect(ctx.saveSortCache).not.toHaveBeenCalled();
        expect(ctx.perceptualHashes.has('/f/b')).toBe(false); // the in-flight result is dropped
        expect(ctx.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info');
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
        expect([ctx.isComputingHashes, ctx.sortAbortController]).toEqual([false, null]);
    });

    it('a failure leaves the list as it is, saves the hashes and reports the error', async () => {
        const ctx = runCtx();
        const listBefore = ctx.mediaFiles;
        ctx.computePerceptualHash.mockImplementation(async (p) => {
            if (p !== '/f/a') {
                throw new Error('decode failed');
            }
            return '0101';
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx.saveHashCache).toHaveBeenCalledWith('/f');
        expect(ctx.showNotification).toHaveBeenCalledWith(
            '❌ Error: Only 1 files have valid hashes. Need at least 2 to sort.',
            'error'
        );
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('failed');
    });

    it.each([
        [
            'another folder opened',
            (ctx) => {
                ctx._similarityRunGen++;
                ctx.baseFolderPath = '/g';
            },
        ],
        [
            'the same folder reopened',
            (ctx) => {
                ctx._similarityRunGen++;
            },
        ],
    ])('a run made stale (%s) writes nothing', async (_label, switchFolder) => {
        const ctx = runCtx();
        const newList = media('x', 'y');
        ctx.computePerceptualHash.mockImplementationOnce(async () => {
            switchFolder(ctx);
            ctx.mediaFiles = newList;
            ctx.perceptualHashes = new Map();
            return '0101';
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.mediaFiles).toBe(newList);
        expect(ctx.perceptualHashes.size).toBe(0);
        for (const m of ['saveHashCache', 'saveSortCache', 'runSortingWorker', 'clearProgressNotification']) {
            expect(ctx[m], m).not.toHaveBeenCalled();
        }
        expect(ctx.showNotification.mock.calls.filter((c) => /cancelled|Error/.test(c[0]))).toEqual([]);
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('stale');
        expect([ctx.isComputingHashes, ctx.sortAbortController]).toEqual([false, null]);
    });

    it('saves every 1,000 new hashes and once at the end', async () => {
        const many = Array.from({ length: 2500 }, (_, i) => `f${i}`);
        const ctx = runCtx({ mediaFiles: media(...many) });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.saveHashCache).toHaveBeenCalledTimes(3);
    });

    // PR #85 #19: the 60 s rule. Each hash takes 1 s, so with fewer than 1,000 new hashes isHashSaveDue fires when
    // 60 s have passed since the run's start or its last save: after hashes 60, 120 and 180 (each save resets
    // lastSaveAt to Date.now()), then the end save writes the last 20.
    it('saves every 60 s while it hashes, and once at the end', async () => {
        vi.useFakeTimers();
        try {
            vi.setSystemTime(new Date('2026-10-20T00:00:00Z'));
            const many = Array.from({ length: 200 }, (_, i) => `f${i}`);
            const ctx = runCtx({ mediaFiles: media(...many) });
            ctx.computePerceptualHash.mockImplementation(async () => {
                vi.setSystemTime(Date.now() + 1000);
                return '0101';
            });
            await handleSortBySimilarity.call(ctx, false);
            expect(ctx.computePerceptualHash).toHaveBeenCalledTimes(200);
            expect(ctx.saveHashCache).toHaveBeenCalledTimes(4);
        } finally {
            vi.useRealTimers();
        }
    });

    // PR #85 #18: a read-only folder failed every periodic save, and each failure posted its own warning.
    it('a run whose every hash-cache write fails warns once', async () => {
        const many = Array.from({ length: 2500 }, (_, i) => `f${i}`);
        const writeFolderCache = vi.fn(async () => ({ success: false, error: 'EROFS' }));
        globalThis.window.electronAPI.readFolderCache = vi.fn(async () => null);
        globalThis.window.electronAPI.writeFolderCache = writeFolderCache;
        const ctx = runCtx({
            mediaFiles: media(...many),
            _hashCacheMergedFolder: null,
            saveHashCache: extract('saveHashCache'),
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(writeFolderCache).toHaveBeenCalledTimes(3); // 1,000, 2,000 and the end save
        const warnings = ctx.showNotification.mock.calls.filter((c) => c[0] === '⚠️ Failed to save hash cache');
        expect(warnings).toEqual([['⚠️ Failed to save hash cache', 'warning']]);
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('done');
    });

    // Spec § 6.4: a stale run shows nothing, its one failed-save warning included.
    it('a save that fails after the run went stale posts no warning', async () => {
        const ctx = runCtx();
        ctx.saveHashCache = vi.fn(async () => {
            ctx._similarityRunGen++; // a folder switch during the failing save
            return false;
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.saveHashCache).toHaveBeenCalledOnce();
        expect(ctx.showNotification.mock.calls.filter((c) => c[0] === '⚠️ Failed to save hash cache')).toEqual([]);
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('stale');
    });

    it('skips the end save when nothing new was hashed', async () => {
        const ctx = runCtx({
            perceptualHashes: new Map([
                ['/f/a', '0101'],
                ['/f/b', '0110'],
                ['/f/c', '1100'],
            ]),
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.saveHashCache).not.toHaveBeenCalled();
        expect(ctx.runSortingWorker).toHaveBeenCalledOnce();
    });

    function clipCtx(overrides = {}) {
        const vec = () => new Float32Array([1, 0]);
        return runCtx({
            sortAlgorithm: 'clip',
            enableClipFeatures: true,
            clipVectorsNeedExtraction: () => true,
            currentIndex: 1,
            clipCache: new Map(['a', 'b', 'c', 'd'].map((n) => [`/f/${n}`, vec()])),
            ...overrides,
        });
    }

    it('a CLIP run sorts the snapshot from the captured start file', async () => {
        const ctx = clipCtx();
        // d is restored into the live list while the run waits on the extraction.
        ctx.kickoffBackgroundExtractionIfEnabled = vi.fn(async () => {
            ctx.mediaFiles = [...ctx.mediaFiles, ...media('d')];
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.runSortingWorker).toHaveBeenCalledWith(
            expect.objectContaining({ algorithm: 'clip', currentIndex: 1 })
        );
        expect(Object.keys(ctx.runSortingWorker.mock.calls[0][0].clipVectors)).toEqual(['/f/a', '/f/b', '/f/c']);
    });

    it.each(['cancelled', 'stale'])('a CLIP run %s during its extraction wait writes nothing', async (how) => {
        const ctx = clipCtx();
        const listBefore = ctx.mediaFiles;
        ctx.kickoffBackgroundExtractionIfEnabled = vi.fn(async () => {
            if (how === 'cancelled') {
                ctx.sortAbortController.abort();
            } else {
                ctx._similarityRunGen++;
            }
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.runSortingWorker).not.toHaveBeenCalled();
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx.saveHashCache).not.toHaveBeenCalled();
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe(how);
    });

    // R-F3b: the run's Cancel reaches the kickoff, which runs for minutes on a folder without vectors. These run
    // the real kickoff, with the run's own signal, against stubbed cache, model and extraction.
    describe("Cancel reaches the CLIP branch's extraction (R-F3b)", () => {
        const kickoff = extract('kickoffBackgroundExtractionIfEnabled');

        function realKickoffCtx(overrides = {}) {
            return clipCtx({
                kickoffBackgroundExtractionIfEnabled: kickoff,
                featureWorkers: [{}],
                clipWorkerReady: true,
                initClipModel: vi.fn(async () => {}),
                loadFeatureCache: vi.fn(async () => {}),
                startBackgroundFeatureExtraction: vi.fn(async () => {}),
                cancelBackgroundExtraction: vi.fn(),
                ...overrides,
            });
        }

        it('(a) a Cancel during the cache load starts no extraction and ends the run cancelled', async () => {
            const ctx = realKickoffCtx();
            ctx.loadFeatureCache = vi.fn(async () => {
                ctx.sortAbortController.abort(); // the Sort button's Cancel press
            });
            await handleSortBySimilarity.call(ctx, false);
            expect(ctx.loadFeatureCache).toHaveBeenCalledWith({ signal: expect.any(AbortSignal) });
            expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();
            expect(ctx.runSortingWorker).not.toHaveBeenCalled();
            expect(ctx.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info');
            expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
        });

        it('(b) a Cancel during the extraction cancels it at once and ends the run cancelled', async () => {
            const ctx = realKickoffCtx();
            let finishExtraction;
            ctx.startBackgroundFeatureExtraction = vi.fn(() => {
                const extraction = new Promise((resolve) => {
                    finishExtraction = resolve;
                });
                ctx.sortAbortController.abort();
                return extraction;
            });
            // cancelBackgroundExtraction stops the loop: the extraction then settles.
            ctx.cancelBackgroundExtraction = vi.fn(() => finishExtraction());
            const done = handleSortBySimilarity.call(ctx, false);
            const settled = await settledWithin(done, 200);
            finishExtraction(); // lets an unfixed run finish, so a RED run does not leak
            await done;
            expect(settled).toBe('settled');
            expect(ctx.cancelBackgroundExtraction).toHaveBeenCalledOnce();
            expect(ctx.runSortingWorker).not.toHaveBeenCalled();
            expect(ctx.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info');
            expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
        });

        it('(c) a run made stale during the kickoff starts no extraction and says nothing', async () => {
            const ctx = realKickoffCtx({ _invalidateSimilarityRun: extract('_invalidateSimilarityRun') });
            ctx.loadFeatureCache = vi.fn(async () => {
                ctx._invalidateSimilarityRun(); // loadFolder: bumps the gen and aborts the computing run
            });
            await handleSortBySimilarity.call(ctx, false);
            expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();
            expect(ctx.runSortingWorker).not.toHaveBeenCalled();
            expect(ctx.showNotification.mock.calls.filter((c) => /cancelled|Error/.test(c[0]))).toEqual([]);
            expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('stale');
        });
    });

    // Fix round 1: sorting-worker.js's loops are synchronous and keep posting progress until they end, so the
    // renderer posts no abort and terminates the worker instead. A run made stale while the worker sorts must end
    // at once, silently.
    it('a run made stale while the worker sorts ends at once and writes nothing more', async () => {
        const savedWorker = globalThis.Worker;
        globalThis.Worker = FakeWorker;
        FakeWorker.instances = [];
        try {
            const ctx = runCtx({
                sortingWorker: null,
                runSortingWorker: extract('runSortingWorker'),
                _invalidateSimilarityRun: extract('_invalidateSimilarityRun'),
            });
            const done = handleSortBySimilarity.call(ctx, false);
            await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(1));
            const [worker] = FakeWorker.instances;

            // loadFolder for another folder: it invalidates the run while the worker is still sorting.
            ctx.baseFolderPath = '/g';
            ctx._invalidateSimilarityRun();
            const progressCalls = ctx.updateSortProgress.mock.calls.length;
            const hashSaves = ctx.saveHashCache.mock.calls.length;
            worker.onmessage?.({ data: { type: 'progress', message: 'Sorting…', current: 1, total: 3 } });

            expect(await settledWithin(done, 50)).toBe('settled');
            expect(worker.terminated).toBe(true);
            expect(ctx.updateSortProgress.mock.calls.length).toBe(progressCalls);
            expect(ctx.clearProgressNotification).toHaveBeenCalledOnce(); // the invalidate's own clear
            expect(ctx.saveHashCache.mock.calls.length).toBe(hashSaves);
            expect(ctx.saveSortCache).not.toHaveBeenCalled();
            expect(ctx.showNotification.mock.calls.filter((c) => /cancelled|Error/.test(c[0]))).toEqual([]);
            expect([ctx.isComputingHashes, ctx.sortAbortController]).toEqual([false, null]);
            expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('stale');
        } finally {
            globalThis.Worker = savedWorker;
        }
    });

    it('writes one perf record per run', async () => {
        const ctx = runCtx();
        await handleSortBySimilarity.call(ctx, false);
        const [perf] = ctx._logSortPerf.mock.calls[0];
        expect(ctx._logSortPerf).toHaveBeenCalledOnce();
        expect(perf).toMatchObject({ label: 'Similarity sort', outcome: 'done', files: 3 });
        expect(perf.phases.map((p) => p[0])).toEqual(['load', 'hash', 'save', 'sort', 'apply']);
        expect(perf.phases[1][2]).toBe('new 3, worker 3, fallback 0, skipped 0, pool 3');
    });
});

describe('the run hashes through the pool (PR 2 T5)', () => {
    const handleSortBySimilarity = extract('handleSortBySimilarity');
    useRunGlobals();

    const hashNote = (ctx) => ctx._logSortPerf.mock.calls[0][0].phases.find((p) => p[0] === 'hash')[2];
    const outcome = (ctx) => ctx._logSortPerf.mock.calls[0][0].outcome;

    it("hashes the snapshot's unhashed paths through one pool, with the run's signal", async () => {
        const ctx = runCtx({ perceptualHashes: new Map([['/f/b', '0110']]) });
        let signal = null;
        ctx.computePerceptualHash.mockImplementationOnce(async () => {
            signal = ctx.sortAbortController.signal; // captured during the call: the finally nulls it
            return '0101';
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.hashPools).toHaveLength(1);
        const [pool] = ctx.hashPools;
        expect(pool.hashFiles).toHaveBeenCalledOnce();
        expect(pool.hashFiles.mock.calls[0][0]).toEqual(['/f/a', '/f/c']);
        expect(signal).toBeInstanceOf(AbortSignal);
        expect(pool.hashFiles.mock.calls[0][1]).toEqual({ signal });
        expect(pool.hashFiles.mock.calls[0][1].signal).toBe(signal);
        // The canary is awaited first, on the fresh pool.
        expect(pool.checkCanary.mock.invocationCallOrder[0]).toBeLessThan(pool.hashFiles.mock.invocationCallOrder[0]);
        expect(outcome(ctx)).toBe('done');
    });

    it('makes no pool when every file is hashed', async () => {
        const ctx = runCtx({
            perceptualHashes: new Map([
                ['/f/a', '0101'],
                ['/f/b', '0110'],
                ['/f/c', '1100'],
            ]),
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.hashPools).toHaveLength(0);
        expect(hashNote(ctx)).toBe('new 0, worker 0, fallback 0, skipped 0, pool 0');
        expect(outcome(ctx)).toBe('done');
    });

    it('counts worker and fallback hashes in the perf note', async () => {
        const ctx = runCtx();
        const routes = { '/f/a': 'worker', '/f/b': 'main', '/f/c': 'none' };
        ctx._createHashPool = function () {
            const pool = fakeHashPool(async () => '0101');
            pool.hashFiles = vi.fn(async function* (paths) {
                for (const p of paths) {
                    yield routes[p] === 'none'
                        ? { path: p, hash: null, route: 'none', error: 'decode failed' }
                        : { path: p, hash: '0101', route: routes[p] };
                }
            });
            this.hashPools.push(pool);
            return pool;
        };
        await handleSortBySimilarity.call(ctx, false);
        expect(hashNote(ctx)).toBe('new 2, worker 1, fallback 1, skipped 1, pool 3');
        expect([...ctx.perceptualHashes.keys()]).toEqual(['/f/a', '/f/b']);
        expect(outcome(ctx)).toBe('done');
    });

    it('a failed canary is reported once, and the note says so', async () => {
        const logError = vi.fn();
        globalThis.window.electronAPI.logError = logError;
        const ctx = runCtx({ _reportHashCanaryFailure: extract('_reportHashCanaryFailure') });
        ctx._createHashPool = function () {
            // A failed canary sets the real pool's mainOnly, so every file then goes to the main lane.
            const pool = fakeHashPool((p) => this.computePerceptualHash(p), {
                route: 'main',
                canary: { ok: false, detail: 'pixels differ' },
            });
            this.hashPools.push(pool);
            return pool;
        };
        await handleSortBySimilarity.call(ctx, false);
        const warning = '⚠️ Background hashing check failed — hashing on the main thread';
        expect(ctx.showNotification.mock.calls.filter((c) => c[0] === warning)).toEqual([[warning, 'warning']]);
        expect(logError).toHaveBeenCalledOnce();
        expect(logError).toHaveBeenCalledWith({
            level: 'warn',
            source: 'hash-pool',
            message: 'Hash canary failed: pixels differ',
        });
        expect(hashNote(ctx)).toBe('new 3, worker 0, fallback 3, skipped 0, pool 3, canary failed');
        expect(outcome(ctx)).toBe('done');
    });

    it('a run made stale during the canary check shows nothing and terminates its pool', async () => {
        const ctx = runCtx({ _reportHashCanaryFailure: vi.fn() });
        ctx._createHashPool = function () {
            const pool = fakeHashPool((p) => this.computePerceptualHash(p));
            pool.checkCanary = vi.fn(async () => {
                ctx._similarityRunGen++; // a folder switch during the check
                return { ok: false, detail: 'x' };
            });
            this.hashPools.push(pool);
            return pool;
        };
        await handleSortBySimilarity.call(ctx, false);
        const [pool] = ctx.hashPools;
        expect(pool.hashFiles).not.toHaveBeenCalled();
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(ctx._reportHashCanaryFailure).not.toHaveBeenCalled();
        expect(ctx.perceptualHashes.size).toBe(0);
        for (const m of ['saveHashCache', 'saveSortCache', 'runSortingWorker', 'clearProgressNotification']) {
            expect(ctx[m], m).not.toHaveBeenCalled();
        }
        expect(ctx.showNotification.mock.calls.filter((c) => /cancelled|Error|⚠️/.test(c[0]))).toEqual([]);
        expect(outcome(ctx)).toBe('stale');
    });

    it.each([
        ['done', () => {}],
        [
            'cancelled',
            (ctx) => {
                ctx.computePerceptualHash.mockImplementationOnce(async () => {
                    ctx.sortAbortController.abort();
                    return '0101';
                });
            },
        ],
        [
            'failed',
            (ctx) => {
                ctx.computePerceptualHash.mockImplementation(async () => {
                    throw new Error('decode failed');
                });
            },
        ],
        [
            'stale',
            (ctx) => {
                ctx.computePerceptualHash.mockImplementationOnce(async () => {
                    ctx._similarityRunGen++;
                    return '0101';
                });
            },
        ],
    ])('the pool is terminated on every ending: %s', async (ending, arrange) => {
        const ctx = runCtx();
        arrange(ctx);
        await handleSortBySimilarity.call(ctx, false);
        expect(outcome(ctx)).toBe(ending);
        expect(ctx.hashPools).toHaveLength(1);
        expect(ctx.hashPools[0].terminate).toHaveBeenCalledOnce();
    });

    // Closes PR 1's deferred note: a Cancel during a periodic save left newSinceSave at 1,000, so the catch saved the
    // same hashes a second time.
    it('a Cancel during a periodic save does not save the same hashes twice', async () => {
        const many = Array.from({ length: 1001 }, (_, i) => `f${i}`);
        const ctx = runCtx({ mediaFiles: media(...many) });
        ctx.saveHashCache = vi.fn(async () => {
            ctx.sortAbortController.abort(); // the Cancel press, during the 1,000th result's save
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.saveHashCache).toHaveBeenCalledOnce();
        expect(ctx.perceptualHashes.size).toBe(1000);
        expect(outcome(ctx)).toBe('cancelled');
    });

    // R-F3: the end-of-phase save had the same hole as the periodic one.
    it('a Cancel during the end-of-phase save does not save the same hashes twice', async () => {
        const ctx = runCtx();
        ctx.saveHashCache = vi.fn(async () => {
            ctx.sortAbortController.abort(); // the Cancel press, during the save of a, b and c
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.perceptualHashes.size).toBe(3);
        expect(ctx.saveHashCache).toHaveBeenCalledOnce();
        expect(ctx.runSortingWorker).not.toHaveBeenCalled();
        expect(outcome(ctx)).toBe('cancelled');
    });

    // Fix round 1 (R-T5a): the real pool ends its iteration on an abort and yields nothing more, so a Cancel or a
    // folder switch while the run awaits the next result reaches only the check after the loop. The last file's hash
    // is the one in flight, so the two before it are stored and the end-save would run without that check.
    it('a Cancel while the run waits for the next result saves once and ends cancelled', async () => {
        const ctx = runCtx();
        ctx.computePerceptualHash.mockImplementation(async (p) => {
            if (p === '/f/c') {
                ctx.sortAbortController.abort(); // the Cancel press, while c is in flight
            }
            return '0101';
        });
        await handleSortBySimilarity.call(ctx, false);
        const [pool] = ctx.hashPools;
        expect([...ctx.perceptualHashes.keys()]).toEqual(['/f/a', '/f/b']); // c's result was never yielded
        expect(ctx.saveHashCache).toHaveBeenCalledOnce();
        expect(ctx.runSortingWorker).not.toHaveBeenCalled();
        expect(ctx.saveSortCache).not.toHaveBeenCalled();
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(ctx.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info');
        expect(outcome(ctx)).toBe('cancelled');
    });

    it('a folder switch while the run waits for the next result writes nothing and ends stale', async () => {
        const ctx = runCtx({ _invalidateSimilarityRun: extract('_invalidateSimilarityRun') });
        ctx.computePerceptualHash.mockImplementation(async (p) => {
            if (p === '/f/c') {
                // loadFolder while c is in flight: the gen moves and the computing run's signal aborts.
                ctx._invalidateSimilarityRun();
            }
            return '0101';
        });
        await handleSortBySimilarity.call(ctx, false);
        const [pool] = ctx.hashPools;
        expect(ctx.sortAbortController).toBeNull();
        expect(ctx.saveHashCache).not.toHaveBeenCalled();
        expect(ctx.saveSortCache).not.toHaveBeenCalled();
        expect(ctx.runSortingWorker).not.toHaveBeenCalled();
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(ctx.showNotification.mock.calls.filter((c) => /cancelled|Error|⚠️/.test(c[0]))).toEqual([]);
        expect(outcome(ctx)).toBe('stale');
    });

    it('the confirm over 1,000 files says the work runs in the background', async () => {
        const many = Array.from({ length: 1001 }, (_, i) => `f${i}`);
        const ctx = runCtx({ mediaFiles: media(...many) });
        const confirmSpy = vi.fn(() => false);
        globalThis.confirm = confirmSpy;
        await handleSortBySimilarity.call(ctx, false);
        expect(confirmSpy).toHaveBeenCalledWith(
            'Sorting 1001 files may take several minutes.\n\n' +
                'Hashing runs in the background, so you can keep using the app while it works.\n\n' +
                'Hash data will be cached at:\n/f\\.hash_cache.json\n\n' +
                'Continue?'
        );
        expect(ctx.hashPools).toHaveLength(0);
    });
});

describe('_invalidateSimilarityRun', () => {
    it('bumps the gen; while a run computes, also aborts it and clears its card', () => {
        const invalidate = extract('_invalidateSimilarityRun');
        const ctx = {
            _similarityRunGen: 3,
            _similarityGenAbort: new AbortController(),
            _bumpSimilarityRunGen: extract('_bumpSimilarityRunGen'),
            isComputingHashes: false,
            sortAbortController: new AbortController(),
            clearProgressNotification: vi.fn(),
            _dismissSimilarityOffer: vi.fn(),
        };
        const gen3 = ctx._similarityGenAbort.signal;
        invalidate.call(ctx);
        expect(ctx._similarityRunGen).toBe(4);
        expect(gen3.aborted).toBe(true); // PR #87 review #10: the old gen's placements stop
        expect(ctx._similarityGenAbort.signal.aborted).toBe(false);
        expect(ctx.sortAbortController.signal.aborted).toBe(false);
        expect(ctx.clearProgressNotification).not.toHaveBeenCalled();

        ctx.isComputingHashes = true;
        invalidate.call(ctx);
        expect(ctx._similarityRunGen).toBe(5);
        expect(ctx.sortAbortController.signal.aborted).toBe(true);
        expect(ctx.clearProgressNotification).toHaveBeenCalledOnce();
    });
});

// Fix round 1 (T3 review): the worker's sort loops are synchronous, so an abort flag in the worker would be read
// only after a loop ends. runSortingWorker itself stops on abort, posting no abort message: terminate, reject at
// once, ignore late messages.
describe('runSortingWorker stops on abort (T3 fix round 1)', () => {
    const runSortingWorker = extract('runSortingWorker');
    let savedWorker;
    beforeEach(() => {
        savedWorker = globalThis.Worker;
        globalThis.Worker = FakeWorker;
        FakeWorker.instances = [];
    });
    afterEach(() => {
        globalThis.Worker = savedWorker;
    });

    const progress = { data: { type: 'progress', message: 'Sorting…', current: 1, total: 3 } };

    it('an abort mid-sort terminates the worker, rejects at once and ignores a later progress message', async () => {
        const ctx = { sortingWorker: null, sortAbortController: new AbortController(), updateSortProgress: vi.fn() };
        const sorting = runSortingWorker.call(ctx, { algorithm: 'vptree' });
        const [worker] = FakeWorker.instances;
        worker.onmessage(progress);
        expect(ctx.updateSortProgress).toHaveBeenCalledOnce();

        ctx.sortAbortController.abort();
        expect(await settledWithin(sorting, 50)).toBe('settled');
        await expect(sorting).rejects.toThrow('Sorting cancelled by user');
        expect(worker.terminated).toBe(true);
        expect(ctx.sortingWorker).toBeNull();

        worker.onmessage(progress);
        expect(ctx.updateSortProgress).toHaveBeenCalledOnce();
    });

    it('rejects without starting a worker when the controller is already aborted', async () => {
        const controller = new AbortController();
        controller.abort();
        const ctx = { sortingWorker: null, sortAbortController: controller, updateSortProgress: vi.fn() };
        const sorting = runSortingWorker.call(ctx, { algorithm: 'vptree' });
        expect(await settledWithin(sorting, 50)).toBe('settled');
        await expect(sorting).rejects.toThrow('Sorting cancelled by user');
        expect(FakeWorker.instances).toHaveLength(0);
    });

    it('leaves the worker of a newer call in place when an older call is aborted', async () => {
        const controller = new AbortController();
        const ctx = { sortingWorker: null, sortAbortController: controller, updateSortProgress: vi.fn() };
        const sorting = runSortingWorker.call(ctx, { algorithm: 'vptree' });
        const newer = new FakeWorker('sorting-worker.js');
        ctx.sortingWorker = newer;
        controller.abort();
        await expect(sorting).rejects.toThrow('Sorting cancelled by user');
        expect(ctx.sortingWorker).toBe(newer);
    });

    it('without a controller it still resolves on complete', async () => {
        const ctx = { sortingWorker: null, sortAbortController: null, updateSortProgress: vi.fn() };
        const sorting = runSortingWorker.call(ctx, { algorithm: 'vptree' });
        FakeWorker.instances[0].onmessage({ data: { type: 'complete', sortedPaths: ['/f/b', '/f/a'] } });
        await expect(sorting).resolves.toEqual(['/f/b', '/f/a']);
        expect(ctx.sortingWorker).toBeNull();
    });
});

// ---------------------------------------------------------------------------------------------------
// How a run ends (spec § 8, D3, my calls 2–3, A4, A7, A9; T4): one apply function, or Show.
// ---------------------------------------------------------------------------------------------------

const hamming = (h1, h2) => {
    if (!h1 || !h2 || h1.length !== h2.length) {
        return Infinity;
    }
    let d = 0;
    for (let i = 0; i < h1.length; i++) {
        if (h1[i] !== h2[i]) {
            d++;
        }
    }
    return d;
};

const sortEntry = (overrides = {}) => ({
    gen: 1,
    folder: '/f',
    algorithm: 'vptree',
    sortedPaths: ['c', 'a', 'b', 'e'],
    doneMessage: '✅ Sorted 4 files with VP-Tree (fastest)!',
    ...overrides,
});

describe('_applySimilarityOrder (spec § 8, A4)', () => {
    const apply = extract('_applySimilarityOrder');
    useRunGlobals();

    /** Live [a, c, d, e] in /f; the real placement (applyCachedSortOrder + insertNewFilesInSortedOrder). */
    function applyCtx(overrides = {}) {
        return similarityCtx({
            baseFolderPath: '/f',
            _similarityRunGen: 1,
            _fileOpInFlight: false,
            mediaFiles: media('a', 'c', 'd', 'e'),
            currentIndex: 2,
            perceptualHashes: new Map([
                ['/f/c', '1111'],
                ['/f/a', '0000'],
                ['/f/e', '0011'],
                ['/f/d', '0001'],
            ]),
            clipCache: new Map(),
            calculateHammingDistance: hamming,
            computePerceptualHash: vi.fn(async () => '0001'),
            updateSortProgress: vi.fn(),
            applyCachedSortOrder: extract('applyCachedSortOrder'),
            insertNewFilesInSortedOrder: extract('insertNewFilesInSortedOrder'),
            _waitForRenderIdle: vi.fn(async () => true),
            _isStaleSimilarityRun: extract('_isStaleSimilarityRun'),
            ...overrides,
        });
    }

    it('drops files moved since, places files restored since by similarity, and lands on the start file', async () => {
        const ctx = applyCtx();
        const r = await apply.call(ctx, sortEntry());
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['c', 'a', 'd', 'e']);
        expect(r).toMatchObject({ applied: true, committedPaths: ['/f/c', '/f/a', '/f/d', '/f/e'] });
        expect(r.stats).toEqual({ cached: 3, removed: 1, added: 1 });
        expect(ctx.currentIndex).toBe(0);
        expect(ctx._onOrderChanged).toHaveBeenCalledWith('other');
        expect(ctx.isSortedBySimilarity).toBe(true);
        // M6: the caller renders and sets the label where its flags are released, never the apply.
        expect(ctx.sortSimilarityBtn.querySelector('.btn-label').textContent).toBe('');
        expect(ctx.showMedia).not.toHaveBeenCalled();
    });

    it('computes, waits for an in-flight render, then commits', async () => {
        const seq = [];
        const ctx = applyCtx({
            applyCachedSortOrder: vi.fn(async function () {
                seq.push('compute');
                return { order: [...this.mediaFiles].reverse(), stats: { cached: 4, added: 0, removed: 0 } };
            }),
            _waitForRenderIdle: vi.fn(async () => {
                seq.push('wait');
                return true;
            }),
            _onOrderChanged: vi.fn(() => seq.push('commit')),
        });
        await apply.call(ctx, sortEntry());
        expect(seq).toEqual(['compute', 'wait', 'commit']);
    });

    it.each([
        [
            'busy',
            (ctx) => {
                ctx._fileOpInFlight = true;
            },
        ],
        [
            'stale',
            (ctx) => {
                ctx._similarityRunGen++;
            },
        ],
        [
            'tournament',
            (ctx) => {
                ctx.isTournamentMode = true;
            },
        ],
    ])('declines (%s) when the state changed during the wait, writing nothing', async (reason, change) => {
        const ctx = applyCtx();
        ctx._waitForRenderIdle = vi.fn(async () => {
            change(ctx);
            return true;
        });
        const listBefore = ctx.mediaFiles;
        // PR #85 review #6: a busy decline carries its stats, so the caller can save what the placement hashed.
        const stats = { cached: 3, removed: 1, added: 1 };
        expect(await apply.call(ctx, sortEntry())).toEqual(
            reason === 'busy' ? { applied: false, reason, stats } : { applied: false, reason }
        );
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx.originalMediaFiles).toEqual([]);
        expect(ctx.isSortedBySimilarity).toBe(false);
        expect(ctx.currentIndex).toBe(2);
        expect(ctx.showMedia).not.toHaveBeenCalled();
    });

    // M2: loadFolder bumps the run counter only after its listing await, so a commit could land during a load.
    it('declines (busy) while a folder load is in flight, writing nothing', async () => {
        const ctx = applyCtx();
        ctx._waitForRenderIdle = vi.fn(async () => {
            ctx._folderLoadInFlight = true;
            return true;
        });
        const listBefore = ctx.mediaFiles;
        expect(await apply.call(ctx, sortEntry())).toEqual({
            applied: false,
            reason: 'busy',
            stats: { cached: 3, removed: 1, added: 1 },
        });
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx.originalMediaFiles).toEqual([]);
    });

    // PR #85 #23: the AI sort's start invalidates the run right after it sets isPredictionSorting, so an entry that
    // meets a running AI sort is already stale: there is no separate 'sorting' decline.
    it('declines (stale) when an AI sort started during the wait, writing nothing (R-T4b, F2)', async () => {
        const ctx = applyCtx();
        ctx._waitForRenderIdle = vi.fn(async () => {
            ctx.isPredictionSorting = true; // handleSortByPrediction's start: the flag, then the invalidation
            extract('_invalidateSimilarityRun').call(ctx);
            return true;
        });
        const listBefore = ctx.mediaFiles;
        expect(await apply.call(ctx, sortEntry())).toEqual({ applied: false, reason: 'stale' });
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
    });

    it('with no signal (Show), an aborted shared sortAbortController is ignored (R-T4b)', async () => {
        const foreign = new AbortController();
        foreign.abort(); // e.g. an AI sort's Cancel
        const ctx = applyCtx({
            sortAbortController: foreign,
            // d needs a hash: the placement runs its loop, every check included
            perceptualHashes: new Map([
                ['/f/c', '1111'],
                ['/f/a', '0000'],
                ['/f/e', '0011'],
            ]),
        });
        const r = await apply.call(ctx, sortEntry());
        expect(r).toMatchObject({ applied: true, committedPaths: ['/f/c', '/f/a', '/f/d', '/f/e'] });
        expect(ctx.computePerceptualHash).toHaveBeenCalledOnce();
    });

    it('an aborted own signal stops the placement (R-T4b)', async () => {
        const controller = new AbortController();
        const ctx = applyCtx({
            perceptualHashes: new Map([
                ['/f/c', '1111'],
                ['/f/a', '0000'],
                ['/f/e', '0011'],
            ]),
        });
        ctx.computePerceptualHash = vi.fn(async () => {
            controller.abort();
            return '0001';
        });
        const listBefore = ctx.mediaFiles;
        await expect(apply.call(ctx, sortEntry(), controller.signal)).rejects.toThrow('Sorting cancelled by user');
        expect(ctx.perceptualHashes.has('/f/d')).toBe(false);
        expect(ctx.mediaFiles).toBe(listBefore);
    });

    // PR #85 review #2: after the capped wait gives up, a commit would land under a render still running.
    it('declines (busy) with its stats when the render did not settle within the cap (#2)', async () => {
        const ctx = applyCtx({ _waitForRenderIdle: vi.fn(async () => false) });
        const listBefore = ctx.mediaFiles;
        expect(await apply.call(ctx, sortEntry())).toEqual({
            applied: false,
            reason: 'busy',
            stats: { cached: 3, removed: 1, added: 1 },
        });
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx.currentIndex).toBe(2);
    });

    // PR #85 review #3: the run's mark is checked at the commit, after the placement and the render wait, so a
    // user who navigated meanwhile is not moved to index 0 under their hands. Show passes no mark.
    it('declines (acted) with its stats when the user acted since the mark (#3)', async () => {
        const ctx = applyCtx({ moveHistory: [], isCompareMode: false });
        const mark = SimilaritySort.takeUserMark(ctx);
        ctx._waitForRenderIdle = vi.fn(async () => {
            ctx.currentIndex = 3; // Next, during the wait
            return true;
        });
        const listBefore = ctx.mediaFiles;
        expect(await apply.call(ctx, sortEntry(), null, mark)).toEqual({
            applied: false,
            reason: 'acted',
            stats: { cached: 3, removed: 1, added: 1 },
        });
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx.currentIndex).toBe(3);
    });

    // Re-review: moving every file away is itself a user action, so 'acted' must not outrank 'empty' (F1): an
    // emptied list ends quietly instead of offering Show over the empty screen.
    it("an emptied list declines 'empty' even though the user acted since the mark", async () => {
        const ctx = applyCtx({ moveHistory: [], isCompareMode: false });
        const mark = SimilaritySort.takeUserMark(ctx);
        ctx._waitForRenderIdle = vi.fn(async () => {
            ctx.mediaFiles.splice(0); // every file moved away during the wait
            ctx.moveHistory.push({}, {}, {}, {});
            ctx.currentIndex = 0;
            return true;
        });
        expect(await apply.call(ctx, sortEntry(), null, mark)).toEqual({ applied: false, reason: 'empty' });
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
    });

    it('an emptied list is left alone', async () => {
        // every file moved away during the run
        const ctx = applyCtx({ mediaFiles: [] });
        expect(await apply.call(ctx, sortEntry())).toEqual({ applied: false, reason: 'empty' });
        expect(ctx.showMedia).not.toHaveBeenCalled();
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
    });

    it.each([
        [false, 'takes the Restore Order snapshot now'],
        [true, 'keeps the existing snapshot (forced re-sort)'],
    ])('already sorted %s: %s', async (sorted) => {
        const earlier = media('z');
        const ctx = applyCtx({ isSortedBySimilarity: sorted, originalMediaFiles: earlier });
        // A file is restored during the wait: the snapshot is the live list AT THE COMMIT.
        ctx._waitForRenderIdle = vi.fn(async () => {
            ctx.mediaFiles = [...ctx.mediaFiles, ...media('f')];
            return true;
        });
        await apply.call(ctx, sortEntry());
        if (sorted) {
            expect(ctx.originalMediaFiles).toBe(earlier);
        } else {
            expect(names(ctx.originalMediaFiles)).toEqual(['a', 'c', 'd', 'e', 'f']);
        }
    });

    // R-T4a: a placement made stale mid-await stores no hash and makes no progress call after that point.
    it('a placement made stale mid-hash stores no hash, makes no progress call after it and commits nothing', async () => {
        let progressAtStale = null;
        const ctx = applyCtx({
            perceptualHashes: new Map([
                ['/f/c', '1111'],
                ['/f/a', '0000'],
                ['/f/e', '0011'],
            ]),
        });
        ctx.computePerceptualHash = vi.fn(async () => {
            ctx._similarityRunGen++; // a folder switch while d is hashed
            progressAtStale = ctx.updateSortProgress.mock.calls.length;
            return '0001';
        });
        const listBefore = ctx.mediaFiles;
        await expect(apply.call(ctx, sortEntry())).rejects.toThrow('Sorting cancelled by user');
        expect(ctx.computePerceptualHash).toHaveBeenCalledOnce();
        expect(ctx.perceptualHashes.has('/f/d')).toBe(false);
        expect(ctx.updateSortProgress.mock.calls.length).toBe(progressAtStale);
        expect(ctx._waitForRenderIdle).not.toHaveBeenCalled();
        expect(ctx.mediaFiles).toBe(listBefore);
    });
});

describe('the offer and Show (spec D3, my call 2, A7)', () => {
    const offer = extract('_offerSimilarityOrder');
    const onShow = extract('_onSimilarityShow');

    function showCtx(overrides = {}) {
        const entry = sortEntry();
        const ctx = similarityCtx({
            baseFolderPath: '/f',
            _similarityRunGen: 1,
            _fileOpInFlight: false,
            _folderLoadInFlight: false,
            _refuseIfFileOpInFlight: extract('_refuseIfFileOpInFlight'),
            _refuseIfFolderLoadInFlight: extract('_refuseIfFolderLoadInFlight'),
            _isStaleSimilarityRun: extract('_isStaleSimilarityRun'),
            _dismissSimilarityOffer: extract('_dismissSimilarityOffer'),
            _offerSimilarityOrder: vi.fn(),
            _applySimilarityOrder: vi.fn(async () => ({
                applied: true,
                stats: { cached: 4, added: 0, removed: 0 },
                committedPaths: [],
            })),
            clearProgressNotification: vi.fn(),
            _similarityOffer: { entry, element: { remove: vi.fn() } },
            ...overrides,
        });
        return { ctx, entry };
    }

    // The shared progress element in its two forms (#14): updateSortProgress's card carries
    // `notification-progress`; updateProgressNotification's text form (ML scoring, extraction) never does.
    const textCard = () => ({ parentNode: {}, classList: { contains: () => false } });
    const sortCard = () => ({ parentNode: {}, classList: { contains: (c) => c === 'notification-progress' } });

    it('a new offer replaces an earlier one', () => {
        const first = { remove: vi.fn() };
        const second = { remove: vi.fn() };
        const ctx = similarityCtx({
            _similarityOffer: null,
            _dismissSimilarityOffer: extract('_dismissSimilarityOffer'),
            _onSimilarityShow: vi.fn(),
            showNotification: vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second),
        });
        const e1 = sortEntry();
        const e2 = sortEntry({ gen: 2 });
        offer.call(ctx, e1);
        offer.call(ctx, e2);
        expect(first.remove).toHaveBeenCalledOnce();
        expect(second.remove).not.toHaveBeenCalled();
        expect(ctx._similarityOffer).toEqual({ entry: e2, element: second });
        expect(ctx.showNotification).toHaveBeenCalledWith(
            'Similarity order ready',
            'success',
            expect.objectContaining({ sticky: true, actionButton: 'Show' })
        );
        ctx.showNotification.mock.calls[1][2].actionCallback();
        expect(ctx._onSimilarityShow).toHaveBeenCalledOnce();
    });

    it.each([
        ['in Tournament mode', { isTournamentMode: true }, []],
        ['during a file action', { _fileOpInFlight: true }, [['Wait for the move to finish', 'info']]],
        ['during a folder load', { _folderLoadInFlight: true }, [['Wait for the folder to finish loading', 'info']]],
        ['while a sort runs', { isComputingHashes: true }, [['Wait for the sort to finish', 'info']]],
    ])('Show refuses %s and keeps the offer', async (_l, state, notices) => {
        const { ctx } = showCtx(state);
        await onShow.call(ctx);
        expect(ctx._applySimilarityOrder).not.toHaveBeenCalled();
        expect(ctx._similarityOffer).not.toBeNull();
        expect(ctx.showNotification.mock.calls).toEqual(notices);
    });

    it('Show on a stale offer dismisses it and applies nothing', async () => {
        const { ctx } = showCtx({ _similarityRunGen: 2 });
        const { element } = ctx._similarityOffer;
        await onShow.call(ctx);
        expect(element.remove).toHaveBeenCalledOnce();
        expect(ctx._similarityOffer).toBeNull();
        expect(ctx._applySimilarityOrder).not.toHaveBeenCalled();
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    it('Show whose apply meets a new AI sort writes nothing and does not re-offer (R-T4b, A9)', async () => {
        const { ctx, entry } = showCtx({
            _applySimilarityOrder: extract('_applySimilarityOrder'),
            applyCachedSortOrder: vi.fn(async function () {
                return { order: [...this.mediaFiles].reverse(), stats: { cached: 3, added: 0, removed: 0 } };
            }),
            mediaFiles: media('a', 'b', 'c'),
            isTournamentMode: false,
        });
        ctx._waitForRenderIdle = vi.fn(async () => {
            // An AI sort pressed while Show applies: its start sets the flag, then invalidates (F2, PR #85 #23).
            ctx.isPredictionSorting = true;
            extract('_invalidateSimilarityRun').call(ctx);
            return true;
        });
        const listBefore = ctx.mediaFiles;
        await onShow.call(ctx);
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(ctx._similarityOffer).toBeNull();
        expect(ctx.showNotification).not.toHaveBeenCalledWith(entry.doneMessage, 'success');
    });

    it('Show applies the offered order and reports it', async () => {
        const { ctx, entry } = showCtx();
        await onShow.call(ctx);
        expect(ctx._applySimilarityOrder).toHaveBeenCalledWith(entry);
        expect(ctx.showNotification).toHaveBeenCalledWith(entry.doneMessage, 'success');
        expect(ctx._similarityOffer).toBeNull();
        // M6: Show renders and sets the label itself, right after its apply succeeds.
        expect(ctx.showMedia).toHaveBeenCalledOnce();
        expect(ctx.sortSimilarityBtn.querySelector('.btn-label').textContent).toBe('Restore Order');
    });

    it('a render failure after Show applied is a warning', async () => {
        const { ctx, entry } = showCtx({
            showMedia: vi.fn(async () => {
                throw new Error('decode');
            }),
        });
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            await onShow.call(ctx);
        } finally {
            errorSpy.mockRestore();
        }
        expect(ctx.showNotification.mock.calls).toEqual([
            ['⚠️ Sorted successfully but failed to load media', 'warning'],
            [entry.doneMessage, 'success'],
        ]);
    });

    it('a busy commit puts the offer back', async () => {
        const { ctx, entry } = showCtx();
        ctx._applySimilarityOrder = vi.fn(async () => ({ applied: false, reason: 'busy' }));
        await onShow.call(ctx);
        expect(ctx._offerSimilarityOrder).toHaveBeenCalledWith(entry);
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    // PR #85 review #6 (follow-up): a busy Show still placed the files added since; their hashes are kept, the order
    // (not committed) is not.
    it('a busy Show that placed new files saves its hashes, not the order, and puts the offer back (#6)', async () => {
        const { ctx, entry } = showCtx({
            _applySimilarityOrder: vi.fn(async () => ({
                applied: false,
                reason: 'busy',
                stats: { cached: 2, added: 1, removed: 0 },
            })),
            saveHashCache: vi.fn(async () => {}),
            saveSortCache: vi.fn(async () => {}),
        });
        await onShow.call(ctx);
        expect(ctx.saveHashCache).toHaveBeenCalledWith('/f');
        expect(ctx.saveSortCache).not.toHaveBeenCalled();
        expect(ctx._offerSimilarityOrder).toHaveBeenCalledWith(entry);
        expect(ctx.saveHashCache.mock.invocationCallOrder[0]).toBeLessThan(
            ctx._offerSimilarityOrder.mock.invocationCallOrder[0]
        );
    });

    // Re-review: the save awaits. A folder switch, Restore Order, an AI sort's start or Tournament entry during it
    // makes the entry stale, and a re-offer would post a sticky Show into the new state (spec § 6.4, F2).
    it('a busy Show whose entry goes stale during its hash save does not re-offer', async () => {
        const { ctx } = showCtx({
            _applySimilarityOrder: vi.fn(async () => ({
                applied: false,
                reason: 'busy',
                stats: { cached: 2, added: 1, removed: 0 },
            })),
            saveSortCache: vi.fn(async () => {}),
        });
        ctx.saveHashCache = vi.fn(async () => {
            ctx._similarityRunGen++; // _invalidateSimilarityRun, during the save
        });
        await onShow.call(ctx);
        expect(ctx.saveHashCache).toHaveBeenCalledOnce();
        expect(ctx._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    it('a failed apply reports the error', async () => {
        const { ctx } = showCtx();
        ctx._applySimilarityOrder = vi.fn(async () => {
            throw new Error('boom');
        });
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            await onShow.call(ctx);
        } finally {
            errorSpy.mockRestore();
        }
        expect(ctx.showNotification.mock.calls).toEqual([['❌ Error: boom', 'error']]);
    });

    // R-T4a: a folder switch during Show's apply makes the entry stale; its placement throws, silently.
    it('a throw on an entry gone stale during the apply shows no notice', async () => {
        const { ctx } = showCtx();
        ctx._applySimilarityOrder = vi.fn(async () => {
            ctx._similarityRunGen++;
            throw new Error('Sorting cancelled by user');
        });
        await onShow.call(ctx);
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    // P1: Show runs outside any run; after its apply it clears the card unless a sort started meanwhile.
    it.each([
        ['after an applied order', async () => ({ applied: true, stats: {}, committedPaths: [] }), true],
        [
            'after a throw',
            async () => {
                throw new Error('boom');
            },
            true,
        ],
        [
            'not when a similarity sort started meanwhile',
            async function () {
                this.isComputingHashes = true;
                return { applied: true, stats: {}, committedPaths: [] };
            },
            false,
        ],
        [
            'not when an AI sort started meanwhile',
            async function () {
                this.isPredictionSorting = true;
                return { applied: true, stats: {}, committedPaths: [] };
            },
            false,
        ],
    ])('Show clears the card %s', async (_l, applyImpl, clears) => {
        const { ctx } = showCtx({ progressNotification: sortCard() }); // the card its placement drew
        const seq = [];
        ctx._applySimilarityOrder = vi.fn(async function (...args) {
            seq.push('apply');
            return applyImpl.apply(this, args);
        });
        ctx.clearProgressNotification = vi.fn(() => seq.push('clear'));
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            await onShow.call(ctx);
        } finally {
            errorSpy.mockRestore();
        }
        expect(seq).toEqual(clears ? ['apply', 'clear'] : ['apply']);
    });

    // M8: a card on screen before Show (another owner's) is not Show's to clear. #14: owned by form, so a text-form
    // card (ML scoring's, the extraction's) survives.
    it('a text-form card that existed before Show survives it', async () => {
        const { ctx } = showCtx({ progressNotification: textCard() });
        await onShow.call(ctx);
        expect(ctx._applySimilarityOrder).toHaveBeenCalledOnce();
        expect(ctx.clearProgressNotification).not.toHaveBeenCalled();
    });

    // PR #85 review #14: a snapshot taken before Show's awaits misjudged this. Scoring's unconditional clear lands
    // during the placement, the placement re-creates a sort card ("Placing new files…", Cancel hidden), and with
    // no sort running nobody else will ever clear it.
    it('a sort card its placement re-created after scoring cleared the text card is cleared by Show (#14)', async () => {
        const { ctx } = showCtx({ progressNotification: textCard() });
        ctx._applySimilarityOrder = vi.fn(async () => {
            ctx.progressNotification = sortCard();
            return { applied: true, stats: { cached: 4, added: 0, removed: 0 }, committedPaths: [] };
        });
        await onShow.call(ctx);
        expect(ctx.clearProgressNotification).toHaveBeenCalledOnce();
    });

    // PR #85 review #13: a folder switch during the render throws in the old folder; its warning must not land in
    // the new one (spec § 6.4: no message).
    it('a render that throws after the entry went stale posts no warning (#13)', async () => {
        const { ctx } = showCtx();
        ctx.showMedia = vi.fn(async () => {
            ctx._similarityRunGen++; // loadFolder for another folder during showSingleMedia's cleanup wait
            throw new Error('cleanup wait');
        });
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            await onShow.call(ctx);
        } finally {
            errorSpy.mockRestore();
        }
        expect(ctx.showMedia).toHaveBeenCalledOnce();
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    // PR #85 review #6: Show's placement hashes files added since the order was computed. Saved after the render,
    // to the entry's own folder, as the run's cache hit does; otherwise every later Sort hashes them again.
    it('Show that placed new files saves both caches to its folder after its render (#6)', async () => {
        const seq = [];
        const committedPaths = ['/f/c', '/f/a', '/f/d'];
        const { ctx } = showCtx({
            _applySimilarityOrder: vi.fn(async () => ({
                applied: true,
                stats: { cached: 2, added: 1, removed: 0 },
                committedPaths,
            })),
            showMedia: vi.fn(async () => seq.push('render')),
            saveHashCache: vi.fn(async () => seq.push('hash')),
            saveSortCache: vi.fn(async () => seq.push('sort')),
        });
        await onShow.call(ctx);
        expect(seq).toEqual(['render', 'hash', 'sort']);
        expect(ctx.saveHashCache).toHaveBeenCalledWith('/f');
        expect(ctx.saveSortCache).toHaveBeenCalledWith('vptree', committedPaths, '/f/c', '/f');
    });

    it('a failed save after Show is a console warning, never a Show error (#6)', async () => {
        const { ctx, entry } = showCtx({
            _applySimilarityOrder: vi.fn(async () => ({
                applied: true,
                stats: { cached: 2, added: 1, removed: 0 },
                committedPaths: ['/f/c'],
            })),
            saveHashCache: vi.fn(async () => {
                throw new Error('disk full');
            }),
            saveSortCache: vi.fn(async () => {}),
        });
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        let warned;
        try {
            await onShow.call(ctx);
            warned = warnSpy.mock.calls.length;
        } finally {
            warnSpy.mockRestore();
        }
        expect(ctx.saveHashCache).toHaveBeenCalledOnce();
        expect(warned).toBe(1);
        expect(ctx.showNotification.mock.calls.filter((c) => /❌/.test(c[0]))).toEqual([]);
        expect(ctx.showNotification).toHaveBeenCalledWith(entry.doneMessage, 'success');
    });

    // PR #85 #18: saveHashCache reports a failed write by returning false; the caller posts the warning, once.
    it.each([
        ['applied', { applied: true, stats: { cached: 2, added: 1, removed: 0 }, committedPaths: ['/f/c'] }],
        ['busy', { applied: false, reason: 'busy', stats: { cached: 2, added: 1, removed: 0 } }],
    ])('a Show (%s) whose hash save fails posts one warning', async (_l, result) => {
        const { ctx } = showCtx({
            _applySimilarityOrder: vi.fn(async () => result),
            saveHashCache: vi.fn(async () => false),
            saveSortCache: vi.fn(async () => {}),
        });
        await onShow.call(ctx);
        expect(ctx.saveHashCache).toHaveBeenCalledOnce();
        expect(ctx.showNotification.mock.calls.filter((c) => c[0] === '⚠️ Failed to save hash cache')).toEqual([
            ['⚠️ Failed to save hash cache', 'warning'],
        ]);
    });

    // Spec § 6.4: an entry gone stale during its failing save shows nothing, on either save path.
    it.each([
        ['applied', { applied: true, stats: { cached: 2, added: 1, removed: 0 }, committedPaths: ['/f/c'] }],
        ['busy', { applied: false, reason: 'busy', stats: { cached: 2, added: 1, removed: 0 } }],
    ])('a Show (%s) whose hash save fails after the entry went stale posts no warning', async (_l, result) => {
        const { ctx } = showCtx({
            _applySimilarityOrder: vi.fn(async () => result),
            saveSortCache: vi.fn(async () => {}),
        });
        ctx.saveHashCache = vi.fn(async () => {
            ctx._similarityRunGen++; // a folder switch during the failing save
            return false;
        });
        await onShow.call(ctx);
        expect(ctx.saveHashCache).toHaveBeenCalledOnce();
        expect(ctx.showNotification.mock.calls.filter((c) => c[0] === '⚠️ Failed to save hash cache')).toEqual([]);
    });

    // PR #85 review #2: a render still running at the cap is not committed under; the offer comes back.
    it('Show re-offers when the render did not settle within the cap (#2)', async () => {
        const { ctx, entry } = showCtx({
            _applySimilarityOrder: extract('_applySimilarityOrder'),
            _waitForRenderIdle: vi.fn(async () => false),
            applyCachedSortOrder: vi.fn(async function () {
                return { order: [...this.mediaFiles].reverse(), stats: { cached: 3, added: 0, removed: 0 } };
            }),
            mediaFiles: media('a', 'b', 'c'),
        });
        const listBefore = ctx.mediaFiles;
        await onShow.call(ctx);
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx.showMedia).not.toHaveBeenCalled();
        expect(ctx._offerSimilarityOrder).toHaveBeenCalledWith(entry);
    });

    // M2: a folder switch during Show's render makes the entry stale: no success notice for an order that is gone.
    it('Show reports nothing when its entry went stale during the render', async () => {
        const { ctx, entry } = showCtx({
            _applySimilarityOrder: extract('_applySimilarityOrder'),
            _waitForRenderIdle: vi.fn(async () => true),
            applyCachedSortOrder: vi.fn(async function () {
                return { order: [...this.mediaFiles].reverse(), stats: { cached: 3, added: 0, removed: 0 } };
            }),
            mediaFiles: media('a', 'b', 'c'),
        });
        ctx.showMedia = vi.fn(async () => {
            ctx._similarityRunGen++; // loadFolder for another folder while the pair renders
        });
        await onShow.call(ctx);
        expect(ctx.showMedia).toHaveBeenCalledOnce();
        expect(ctx.showNotification).not.toHaveBeenCalledWith(entry.doneMessage, 'success');
    });

    // F2: Show holds no flag, so an order change during its apply must make its entry stale. Each case runs the
    // real order-changing code inside Show's render-idle wait, with the real apply.
    describe('a later order change cancels an in-flight Show (F2)', () => {
        const realApply = extract('_applySimilarityOrder');
        const handleSortBySimilarity = extract('handleSortBySimilarity');
        const handleSortByPrediction = extract('handleSortByPrediction');
        const restoreOriginalOrderForTournament = extract('restoreOriginalOrderForTournament');

        function inFlightShow(during, overrides = {}) {
            const { ctx, entry } = showCtx({
                mediaFiles: media('a', 'b', 'c'),
                applyCachedSortOrder: vi.fn(async function () {
                    return { order: [...this.mediaFiles].reverse(), stats: { cached: 3, added: 0, removed: 0 } };
                }),
                _invalidateSimilarityRun: extract('_invalidateSimilarityRun'),
                ...overrides,
            });
            const results = [];
            ctx._applySimilarityOrder = vi.fn(async function (...args) {
                const r = await realApply.apply(this, args);
                results.push(r);
                return r;
            });
            let ran = false;
            ctx._waitForRenderIdle = vi.fn(async () => {
                if (!ran) {
                    ran = true; // the AI sort waits for render idle too: run the change once
                    await during(ctx);
                }
                return true;
            });
            return { ctx, entry, results };
        }

        const expectStale = ({ ctx, entry, results }, originalBefore) => {
            expect(results).toEqual([{ applied: false, reason: 'stale' }]);
            expect(ctx.originalMediaFiles).toBe(originalBefore);
            expect(ctx.showNotification).not.toHaveBeenCalledWith(entry.doneMessage, 'success');
            expect(ctx.showNotification.mock.calls.filter((c) => /✅/.test(c[0]))).toEqual([]);
        };

        it('(a) a Restore Order press', async () => {
            const original = media('a', 'b', 'c');
            const show = inFlightShow((ctx) => handleSortBySimilarity.call(ctx, false), {
                isSortedBySimilarity: true,
                originalMediaFiles: original,
            });
            await onShow.call(show.ctx);
            expect(show.ctx.isSortedBySimilarity).toBe(false); // the Restore Order press itself ran
            expectStale(show, original);
        });

        it('(b) Tournament entry (the config modal opens before isTournamentMode is set)', async () => {
            const original = [];
            const show = inFlightShow((ctx) => restoreOriginalOrderForTournament.call(ctx), {
                originalMediaFiles: original,
            });
            await onShow.call(show.ctx);
            expectStale(show, original);
        });

        it('(c) an AI sort that starts and finishes during the apply', async () => {
            let aiSnapshot = null;
            const show = inFlightShow(
                async (ctx) => {
                    await handleSortByPrediction.call(ctx);
                    aiSnapshot = ctx.originalMediaFiles; // the folder-order snapshot the AI sort took
                },
                {
                    isMlEnabled: true,
                    _refuseIfNeedsRegrant: () => false,
                    sortRunId: 0,
                    mlWorker: {},
                    featureWorkers: [{}],
                    enableClipFeatures: false,
                    featureCache: new Map(['a', 'b', 'c'].map((n) => [`/f/${n}`, new Float32Array(64)])),
                    featureCacheStore: { needsRead: () => false }, // this visit has read its cache
                    moveHistory: [],
                    mlStats: { isReady: true },
                    mlTraining: { ensureTrainedModel: async () => ({ source: 'session', stats: { isReady: true } }) },
                    showMlLearningIndicator: () => {},
                    getCombinedFeatures: () => new Float32Array(576),
                    runMlSort: async () => ({ sortedFilenames: ['b', 'c', 'a'], scores: {} }),
                    applyPredictionSortResult: function (r) {
                        this.mediaFiles = r.sortedFilenames.map((n) => this.mediaFiles.find((f) => f.name === n));
                        this.isSortedByPrediction = true;
                    },
                    cancelBackgroundExtraction: () => {},
                    loadFeatureCache: async () => {},
                    startBackgroundFeatureExtraction: async () => {},
                    updateSortProgress: vi.fn(),
                    _acquireClipLease: () => {},
                    _releaseClipLease: () => {},
                    _logSortPerf: vi.fn(),
                }
            );
            await onShow.call(show.ctx);
            expect(show.ctx.isSortedByPrediction).toBe(true); // the AI sort ran and applied
            expect(names(show.ctx.mediaFiles)).toEqual(['b', 'c', 'a']);
            expectStale(show, aiSnapshot);
        });
    });
});

describe('how a run ends (my call 3)', () => {
    const handleSortBySimilarity = extract('handleSortBySimilarity');
    useRunGlobals();

    it('a computed run applies directly when the user did nothing', async () => {
        const ctx = runCtx();
        const seq = [];
        let signalIsRuns = null;
        ctx._applySimilarityOrder.mockImplementation(async (_entry, signal) => {
            signalIsRuns = signal instanceof AbortSignal && signal === ctx.sortAbortController?.signal;
            seq.push('apply');
            return { applied: true, stats: { cached: 3, added: 0, removed: 0 }, committedPaths: [] };
        });
        ctx.clearProgressNotification = vi.fn(() => seq.push('clear'));
        // #22: the entry's names come from the snapshot's file.name, never from the preload's path.basename.
        const basename = vi.fn((p) => p.split('/').pop());
        globalThis.window.electronAPI.path.basename = basename;
        await handleSortBySimilarity.call(ctx, false);
        expect(basename).not.toHaveBeenCalled();
        // #22: entry.startFile was never read; saveSortCache stores the start file from run.startPath.
        expect(ctx._applySimilarityOrder.mock.calls[0][0]).not.toHaveProperty('startFile');
        expect(ctx.saveSortCache).toHaveBeenCalledWith('vptree', ['/f/c', '/f/b', '/f/a'], '/f/a', '/f');
        expect(ctx._applySimilarityOrder).toHaveBeenCalledWith(
            expect.objectContaining({
                algorithm: 'vptree',
                sortedPaths: ['c', 'b', 'a'],
                gen: ctx._similarityRunGen,
                folder: '/f',
            }),
            expect.any(AbortSignal),
            // #3: the run's mark, checked again at the commit
            expect.objectContaining({ currentPath: '/f/a', currentIndex: 0, historyLength: 0 }),
            // PR #87 review #11: its placement hashes through the run's own hooks
            { stats: expect.objectContaining({ worker: 3 }), onResult: expect.any(Function) }
        );
        expect(ctx._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(ctx.showNotification).toHaveBeenCalledWith('✅ Sorted 3 files with VP-Tree (fastest)!', 'success');
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('done');
        // P1: the card is cleared after the apply (whose placement may re-create it), never before.
        expect(seq).toEqual(['apply', 'clear']);
        expect(signalIsRuns).toBe(true); // R-T4b: the run passes its own controller's signal
    });

    // R-T4b: the run's own signal is checked after the render-idle wait, so a Cancel pressed during it commits
    // nothing.
    it('a Cancel during the render-idle wait commits nothing and ends the run cancelled', async () => {
        const ctx = runCtx({
            _applySimilarityOrder: extract('_applySimilarityOrder'),
            _fileOpInFlight: false,
            applyCachedSortOrder: vi.fn(async function () {
                return { order: [...this.mediaFiles].reverse(), stats: { cached: 3, added: 0, removed: 0 } };
            }),
        });
        ctx._waitForRenderIdle = vi.fn(async () => {
            ctx.sortAbortController.abort(); // the Sort button's Cancel press
            return true;
        });
        const listBefore = ctx.mediaFiles;
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx._waitForRenderIdle).toHaveBeenCalledOnce();
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx.isSortedBySimilarity).toBe(false);
        expect(ctx.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info');
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
    });

    it.each([
        [
            'navigated',
            (ctx) => {
                ctx.currentIndex = 1;
            },
        ],
        [
            'rated a file',
            (ctx) => {
                ctx.moveHistory.push({});
            },
        ],
        [
            'switched to compare',
            (ctx) => {
                ctx.isCompareMode = true;
            },
        ],
    ])('a computed run offers Show when the user %s during it', async (_l, act) => {
        const ctx = runCtx();
        const listBefore = ctx.mediaFiles;
        ctx.computePerceptualHash.mockImplementationOnce(async () => {
            act(ctx);
            return '0101';
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx._offerSimilarityOrder).toHaveBeenCalledOnce();
        expect(ctx._offerSimilarityOrder.mock.calls[0][0]).toMatchObject({
            sortedPaths: ['c', 'b', 'a'],
            doneMessage: '✅ Sorted 3 files with VP-Tree (fastest)!',
        });
        expect(ctx._applySimilarityOrder).not.toHaveBeenCalled();
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('offered');
        expect(ctx.clearProgressNotification).toHaveBeenCalledOnce();
    });

    it('a busy direct apply falls back to Show', async () => {
        const ctx = runCtx();
        ctx._applySimilarityOrder.mockResolvedValue({ applied: false, reason: 'busy' });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx._offerSimilarityOrder).toHaveBeenCalledWith(ctx._applySimilarityOrder.mock.calls[0][0]);
        expect(ctx.showNotification.mock.calls.filter((c) => /✅/.test(c[0]))).toEqual([]);
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('offered');
    });

    // M5: `done` means applied (spec A2); a run that ends with nothing applied or offered is `declined`.
    it.each([
        ['a direct apply', 'empty'],
        ['a direct apply', 'tournament'],
        ['a cache-hit apply', 'empty'],
        ['a cache-hit apply', 'tournament'],
    ])('%s declined (%s) ends declined with nothing written', async (route, reason) => {
        const ctx = runCtx();
        if (route === 'a cache-hit apply') {
            ctx.loadSortCache = vi.fn(async () => ({ algorithm: 'vptree', sortedPaths: ['c', 'a'], timestamp: 1 }));
        }
        ctx._applySimilarityOrder.mockResolvedValue({ applied: false, reason });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(ctx.showNotification.mock.calls.filter((c) => /✅|❌/.test(c[0]))).toEqual([]);
        expect(ctx.showMedia).not.toHaveBeenCalled();
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('declined');
    });

    // F1 (Review Focus #1 at the run level): moving every file away is itself a user action, so the run used to
    // offer a sticky Show over the empty screen, or fail with "Only N files have valid hashes" once the moves
    // purged the hashes. Either way the run now ends quietly.
    const quietEnd = (ctx) => {
        expect(ctx._applySimilarityOrder).not.toHaveBeenCalled();
        expect(ctx._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(ctx.showNotification.mock.calls.filter((c) => /✅|❌/.test(c[0]))).toEqual([]);
        expect(ctx.clearProgressNotification).toHaveBeenCalled();
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('declined');
        expect([ctx.isComputingHashes, ctx.sortAbortController]).toEqual([false, null]);
    };

    it('a list emptied during the graph build ends quietly (F1)', async () => {
        const ctx = runCtx();
        ctx.runSortingWorker.mockImplementationOnce(async ({ mediaFiles }) => {
            ctx.mediaFiles.splice(0); // every file moved away (removeFileFromList splices)
            ctx.moveHistory.push({}, {}, {});
            return mediaFiles.map((f) => f.path).reverse();
        });
        await handleSortBySimilarity.call(ctx, false);
        quietEnd(ctx);
    });

    it('a list emptied during hashing ends quietly and keeps what it hashed (F1)', async () => {
        const ctx = runCtx();
        ctx.computePerceptualHash.mockImplementation(async (p) => {
            if (p === '/f/c') {
                // While c is hashed, every file is moved away: removeFileFromList purges each one's hash.
                for (const f of ctx.mediaFiles.splice(0)) {
                    ctx.perceptualHashes.delete(f.path);
                    ctx.moveHistory.push({});
                }
            }
            return '0101';
        });
        await handleSortBySimilarity.call(ctx, false);
        quietEnd(ctx);
        expect(ctx.runSortingWorker).not.toHaveBeenCalled();
        expect(ctx.saveHashCache).toHaveBeenCalledWith('/f'); // as Cancel does
    });

    // M6: the apply no longer renders. The run renders after its finally (flags released, label set), so a
    // click on "Restore Order" is never swallowed by isComputingHashes.
    it('a run that applied renders after its flags are released and its label is set', async () => {
        const ctx = runCtx();
        const label = ctx.sortSimilarityBtn.querySelector('.btn-label');
        ctx._applySimilarityOrder.mockImplementation(async function () {
            this.isSortedBySimilarity = true;
            return { applied: true, stats: { cached: 3, added: 0, removed: 0 }, committedPaths: [] };
        });
        const atRender = [];
        ctx.showMedia = vi.fn(async () => {
            atRender.push([ctx.isComputingHashes, ctx.sortAbortController, label.textContent]);
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(atRender).toEqual([[false, null, 'Restore Order']]);
        expect(ctx._logSortPerf).toHaveBeenCalledOnce();
    });

    it('a render failure after the run applied is a warning, not an error', async () => {
        const ctx = runCtx();
        ctx.showMedia = vi.fn(async () => {
            throw new Error('decode');
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.showMedia).toHaveBeenCalledOnce();
        expect(ctx.showNotification).toHaveBeenCalledWith('⚠️ Sorted successfully but failed to load media', 'warning');
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('done');
    });

    it('a cache hit applies through the apply function with the captured algorithm', async () => {
        const ctx = runCtx({
            loadSortCache: vi.fn(async () => ({ algorithm: 'mst', sortedPaths: ['c', 'b', 'a'], timestamp: 1 })),
        });
        ctx._applySimilarityOrder.mockResolvedValue({
            applied: true,
            stats: { cached: 3, added: 0, removed: 0 },
            committedPaths: ['/f/c', '/f/b', '/f/a'],
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.loadSortCache).toHaveBeenCalledWith('vptree', '/f'); // M4: the run's folder, named
        expect(ctx._applySimilarityOrder.mock.calls[0][0]).toMatchObject({
            algorithm: 'vptree',
            gen: ctx._similarityRunGen,
            folder: '/f',
            sortedPaths: ['c', 'b', 'a'],
        });
        expect(ctx.showNotification).toHaveBeenCalledWith(
            '✅ Restored cached VP-Tree (fastest) order (3 cached) — cached just now',
            'success'
        );
        expect(ctx.saveHashCache).not.toHaveBeenCalled();
        expect(ctx.saveSortCache).not.toHaveBeenCalled();
        expect(ctx.computePerceptualHash).not.toHaveBeenCalled();
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('done');
    });

    it('a cache hit with new files saves both caches from the committed order', async () => {
        const ctx = runCtx({
            loadSortCache: vi.fn(async () => ({ algorithm: 'vptree', sortedPaths: ['c', 'a'], timestamp: 1 })),
        });
        const committedPaths = ['/f/c', '/f/b', '/f/a'];
        ctx._applySimilarityOrder.mockResolvedValue({
            applied: true,
            stats: { cached: 2, added: 1, removed: 0 },
            committedPaths,
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.saveHashCache).toHaveBeenCalledWith('/f');
        expect(ctx.saveSortCache).toHaveBeenCalledWith('vptree', committedPaths, '/f/c', '/f');
    });

    // R-F6: the two saves await. Rendered after them, the screen would show the old file while the cursor points
    // at the new order's first file, and a rating key pressed meanwhile would move a file the user has not seen.
    it('a cache hit with new files renders the committed order before its saves, and only once', async () => {
        const ctx = runCtx({
            loadSortCache: vi.fn(async () => ({ algorithm: 'vptree', sortedPaths: ['c', 'a'], timestamp: 1 })),
        });
        ctx._applySimilarityOrder.mockResolvedValue({
            applied: true,
            stats: { cached: 2, added: 1, removed: 0 },
            committedPaths: ['/f/c', '/f/b', '/f/a'],
        });
        let renderedBeforeSave = null;
        ctx.saveHashCache = vi.fn(async () => {
            renderedBeforeSave = ctx.showMedia.mock.calls.length > 0;
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(renderedBeforeSave).toBe(true);
        expect(ctx.showMedia).toHaveBeenCalledOnce();
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('done');
    });

    it('a busy cache-hit apply falls back to Show', async () => {
        const ctx = runCtx({
            loadSortCache: vi.fn(async () => ({ algorithm: 'vptree', sortedPaths: ['c', 'a'], timestamp: 1 })),
        });
        ctx._applySimilarityOrder.mockResolvedValue({ applied: false, reason: 'busy' });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx._offerSimilarityOrder).toHaveBeenCalledWith(ctx._applySimilarityOrder.mock.calls[0][0]);
        expect(ctx.saveSortCache).not.toHaveBeenCalled();
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('offered');
    });

    it('a cancel during the cache-hit placement leaves the list as it is', async () => {
        const ctx = runCtx({
            loadSortCache: vi.fn(async () => ({ algorithm: 'vptree', sortedPaths: ['c', 'a'], timestamp: 1 })),
            _applySimilarityOrder: extract('_applySimilarityOrder'),
            _waitForRenderIdle: vi.fn(async () => true),
            _fileOpInFlight: false,
        });
        ctx.applyCachedSortOrder = vi.fn(async () => {
            ctx.sortAbortController.abort();
            throw new Error('Sorting cancelled by user');
        });
        const listBefore = ctx.mediaFiles;
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.applyCachedSortOrder).toHaveBeenCalledOnce();
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx.saveSortCache).not.toHaveBeenCalled();
        expect(ctx.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info');
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
    });

    // ---- PR #85 code review, fix wave (groups A and B) ----
    const cacheHit = () => vi.fn(async () => ({ algorithm: 'vptree', sortedPaths: ['c', 'a'], timestamp: 1 }));
    const outcome = (ctx) => ctx._logSortPerf.mock.calls[0][0].outcome;
    /** The real apply, past its guards, with a stub placement that reverses the live list. */
    const realApply = (overrides = {}) => ({
        _applySimilarityOrder: extract('_applySimilarityOrder'),
        _fileOpInFlight: false,
        _folderLoadInFlight: false,
        applyCachedSortOrder: vi.fn(async function () {
            return { order: [...this.mediaFiles].reverse(), stats: { cached: 3, added: 0, removed: 0 } };
        }),
        ...overrides,
    });

    // #11: the hash branch ends quietly when every file was moved away; the CLIP branch failed instead.
    it('a CLIP list emptied during the extraction wait ends quietly (#11)', async () => {
        const ctx = runCtx({
            sortAlgorithm: 'clip',
            enableClipFeatures: true,
            clipVectorsNeedExtraction: () => true,
            clipCache: new Map(['a', 'b', 'c'].map((n) => [`/f/${n}`, new Float32Array([1, 0])])),
        });
        ctx.kickoffBackgroundExtractionIfEnabled = vi.fn(async () => {
            // Every file moved away during the extraction: removeFileFromList purges each one's CLIP vector.
            for (const f of ctx.mediaFiles.splice(0)) {
                ctx.clipCache.delete(f.path);
                ctx.moveHistory.push({});
            }
        });
        await handleSortBySimilarity.call(ctx, false);
        quietEnd(ctx);
        expect(ctx.runSortingWorker).not.toHaveBeenCalled();
    });

    // #13: a folder switch during a render throws in the old folder; its warning must not land in the new one.
    it('a cache-hit render that throws after the run went stale posts no warning (#13, R-F6 site)', async () => {
        const ctx = runCtx({ loadSortCache: cacheHit() });
        ctx._applySimilarityOrder.mockResolvedValue({
            applied: true,
            stats: { cached: 2, added: 1, removed: 0 },
            committedPaths: ['/f/c', '/f/b', '/f/a'],
        });
        ctx.showMedia = vi.fn(async () => {
            ctx._similarityRunGen++; // loadFolder for another folder during showSingleMedia's cleanup wait
            throw new Error('cleanup wait');
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.showMedia).toHaveBeenCalledOnce();
        expect(ctx.showNotification.mock.calls.filter((c) => /⚠️/.test(c[0]))).toEqual([]);
        expect(outcome(ctx)).toBe('stale');
    });

    it('a post-finally render that throws after the run went stale posts no warning (#13)', async () => {
        const ctx = runCtx();
        ctx.showMedia = vi.fn(async () => {
            ctx._similarityRunGen++;
            throw new Error('cleanup wait');
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.showMedia).toHaveBeenCalledOnce();
        expect(ctx.showNotification.mock.calls.filter((c) => /⚠️/.test(c[0]))).toEqual([]);
    });

    // #6: the placement hashed the files added since the order was saved; a declined apply used to drop them.
    it('a busy cache hit that placed new files saves its hashes, not the order, and offers Show (#6)', async () => {
        const ctx = runCtx({ loadSortCache: cacheHit() });
        ctx._applySimilarityOrder.mockResolvedValue({
            applied: false,
            reason: 'busy',
            stats: { cached: 2, added: 1, removed: 0 },
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.saveHashCache).toHaveBeenCalledWith('/f');
        expect(ctx.saveSortCache).not.toHaveBeenCalled();
        expect(ctx._offerSimilarityOrder).toHaveBeenCalledOnce();
        expect(outcome(ctx)).toBe('offered');
    });

    // #3: a far-behind cache hashes each new file while navigation stays live.
    it('a cache hit where the user navigates during the placement offers Show and saves the hashes (#3)', async () => {
        const ctx = runCtx({ loadSortCache: cacheHit(), ...realApply() });
        ctx.applyCachedSortOrder = vi.fn(async function () {
            this.currentIndex = 1; // Next, while the placement hashes b
            return { order: [...this.mediaFiles].reverse(), stats: { cached: 2, added: 1, removed: 0 } };
        });
        const listBefore = ctx.mediaFiles;
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx.currentIndex).toBe(1);
        expect(ctx._offerSimilarityOrder).toHaveBeenCalledOnce();
        expect(ctx.saveHashCache).toHaveBeenCalledWith('/f');
        expect(ctx.saveSortCache).not.toHaveBeenCalled();
        expect(outcome(ctx)).toBe('offered');
    });

    // Re-review: the run's handling of an 'empty' apply with the real apply — every file moved away during the
    // render wait (itself a user action) ends quietly: declined, no offer, nothing saved, no notice.
    it("a list emptied during the apply's wait ends declined with no offer, though the user acted", async () => {
        const ctx = runCtx(realApply());
        ctx._waitForRenderIdle = vi.fn(async () => {
            ctx.mediaFiles.splice(0);
            ctx.moveHistory.push({}, {}, {});
            return true;
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx.saveHashCache).toHaveBeenCalledTimes(1); // only the hash phase's own end save
        expect(ctx.showNotification.mock.calls.filter((c) => /✅|❌/.test(c[0]))).toEqual([]);
        expect(outcome(ctx)).toBe('declined');
    });

    it("a computing run where the user acts during the apply's wait offers Show (#3)", async () => {
        const ctx = runCtx(realApply());
        ctx._waitForRenderIdle = vi.fn(async () => {
            ctx.currentIndex = 2; // Next, while a render settles
            return true;
        });
        const listBefore = ctx.mediaFiles;
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx._offerSimilarityOrder).toHaveBeenCalledOnce();
        expect(outcome(ctx)).toBe('offered');
    });

    // #2: after the capped wait gives up, the run must not commit under a render still running.
    it('a run whose render did not settle within the cap offers Show (#2)', async () => {
        const ctx = runCtx(realApply({ _waitForRenderIdle: vi.fn(async () => false) }));
        const listBefore = ctx.mediaFiles;
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.mediaFiles).toBe(listBefore);
        expect(ctx._onOrderChanged).not.toHaveBeenCalled();
        expect(ctx._offerSimilarityOrder).toHaveBeenCalledOnce();
        expect(outcome(ctx)).toBe('offered');
    });

    // #8: the press only aborts (A3), so a press the abort cannot act on was swallowed without a word.
    it('a press while the run unwinds from an abort says wait and aborts nothing more (#8)', async () => {
        const controller = new AbortController();
        controller.abort();
        const abortSpy = vi.spyOn(controller, 'abort');
        const ctx = runCtx({ isComputingHashes: true, sortAbortController: controller });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.showNotification.mock.calls).toEqual([['Wait for the sort to finish', 'info']]);
        expect(abortSpy).not.toHaveBeenCalled();
    });

    it("a press during the cache hit's post-commit render says wait; the run still ends done with its saves (#8)", async () => {
        const ctx = runCtx({ loadSortCache: cacheHit(), _similarityRunCommitted: false });
        ctx._applySimilarityOrder.mockResolvedValue({
            applied: true,
            stats: { cached: 2, added: 1, removed: 0 },
            committedPaths: ['/f/c', '/f/b', '/f/a'],
        });
        let runSignal = null;
        ctx.showMedia = vi.fn(async () => {
            runSignal = ctx.sortAbortController.signal;
            await handleSortBySimilarity.call(ctx, false); // the Sort button, still reading "Cancel"
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.showNotification).toHaveBeenCalledWith('Wait for the sort to finish', 'info');
        expect(runSignal.aborted).toBe(false);
        expect(ctx.saveHashCache).toHaveBeenCalledWith('/f');
        expect(ctx.saveSortCache).toHaveBeenCalledOnce();
        expect(outcome(ctx)).toBe('done');
        expect(ctx._similarityRunCommitted).toBe(false); // cleared by the finally
    });

    // #4: removeFileFromList drops the moved file's hash, and the undo did not put it back.
    it("a rate and its undo during the run keep the file's hash for the sort (#4)", async () => {
        const ctx = runCtx({
            predictionScores: new Map(),
            featureCache: new Map(),
            jxlFrameCache: new Map(),
            featureMetadata: new Map(),
            bulkRated: new Map(),
            bulkRatedPairs: new Set(),
            _bulkPairKeysReferencing: () => [],
            likeOrSkip: { forget: vi.fn() },
            saveBulkRatedFile: vi.fn(),
        });
        const removeFileFromList = extract('removeFileFromList');
        const restoreFeatureCachesFromHistory = extract('restoreFeatureCachesFromHistory');
        ctx.computePerceptualHash.mockImplementation(async (p) => {
            if (p === '/f/b') {
                // a is hashed. The user rates a and undoes it: the move site stashes the hash (pinned in
                // media-viewer-utils.test.js), removeFileFromList prunes it, the undo restores it.
                const fileA = ctx.mediaFiles.find((f) => f.path === '/f/a');
                const entry = {
                    originalPath: '/f/a',
                    mlFeatures: null,
                    perceptualHash: ctx.perceptualHashes.get('/f/a'),
                };
                removeFileFromList.call(ctx, '/f/a');
                ctx.mediaFiles.splice(0, 0, fileA);
                restoreFeatureCachesFromHistory.call(ctx, entry);
            }
            return '0101';
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.perceptualHashes.get('/f/a')).toBe('0101');
        expect(Object.keys(ctx.runSortingWorker.mock.calls[0][0].hashes)).toContain('/f/a');
        expect(outcome(ctx)).toBe('done');
    });

    it('a sort press that passes the refusals dismisses a pending offer; a refused one keeps it', async () => {
        const passed = runCtx();
        await handleSortBySimilarity.call(passed, false);
        expect(passed._dismissSimilarityOffer).toHaveBeenCalledOnce();
        expect(passed._invalidateSimilarityRun).not.toHaveBeenCalled(); // a new run bumps the gen itself

        // F2: Restore Order changes the order, so it invalidates (which dismisses the offer and makes an
        // in-flight Show stale).
        const restore = runCtx({ isSortedBySimilarity: true, originalMediaFiles: media('a', 'b', 'c') });
        await handleSortBySimilarity.call(restore, false);
        expect(restore._invalidateSimilarityRun).toHaveBeenCalledOnce();

        const refused = runCtx({ _refuseIfFileOpInFlight: vi.fn(() => true) });
        await handleSortBySimilarity.call(refused, false);
        expect(refused._dismissSimilarityOffer).not.toHaveBeenCalled();

        const declined = runCtx({ mediaFiles: media(...Array.from({ length: 1001 }, (_, i) => `f${i}`)) });
        globalThis.confirm = () => false;
        await handleSortBySimilarity.call(declined, false);
        expect(declined._dismissSimilarityOffer).not.toHaveBeenCalled();
    });

    it('Tournament entry and a folder switch dismiss the offer', () => {
        // F2: Tournament entry invalidates, which dismisses the offer (and makes an in-flight Show stale).
        const tournament = similarityCtx();
        extract('restoreOriginalOrderForTournament').call(tournament);
        expect(tournament._invalidateSimilarityRun).toHaveBeenCalledOnce();

        const folder = {
            _similarityRunGen: 0,
            _similarityGenAbort: new AbortController(),
            _bumpSimilarityRunGen: extract('_bumpSimilarityRunGen'),
            isComputingHashes: false,
            sortAbortController: null,
            clearProgressNotification: vi.fn(),
            _dismissSimilarityOffer: vi.fn(),
        };
        extract('_invalidateSimilarityRun').call(folder);
        expect(folder._dismissSimilarityOffer).toHaveBeenCalledOnce();
    });
});

describe('showNotification: sticky (spec D3)', () => {
    // Vitest runs in node: this block stands up the few DOM pieces the notifier touches. Since v2 P1a the body is
    // core/notifications.js's Notifier.show, and MediaViewer.showNotification delegates to it.
    let savedDocument;
    let savedSetTimeout;
    let timers;

    function el(tag) {
        const listeners = {};
        const node = {
            tag,
            className: '',
            textContent: '',
            title: '',
            style: {},
            children: [],
            parentNode: null,
            appendChild(child) {
                child.parentNode = node;
                node.children.push(child);
                return child;
            },
            remove() {
                if (node.parentNode) {
                    node.parentNode.children = node.parentNode.children.filter((c) => c !== node);
                    node.parentNode = null;
                }
            },
            addEventListener(type, fn) {
                (listeners[type] ??= []).push(fn);
            },
            click() {
                for (const fn of listeners.click ?? []) {
                    fn({ stopPropagation() {} });
                }
            },
        };
        return node;
    }

    function container() {
        const c = el('div');
        const classes = (n) => n.className.split(' ');
        c.querySelectorAll = (selector) => {
            const all = c.children;
            if (selector === '.notification:not(.sticky)') {
                return all.filter((n) => !classes(n).includes('sticky'));
            }
            if (selector === '.notification.info:not(.sticky)') {
                return all.filter((n) => !classes(n).includes('sticky') && classes(n).includes('info'));
            }
            if (selector === '.notification') {
                return all;
            }
            if (selector === '.notification.info') {
                return all.filter((n) => classes(n).includes('info'));
            }
            throw new Error(`unexpected selector ${selector}`);
        };
        return c;
    }

    beforeEach(() => {
        savedDocument = globalThis.document;
        savedSetTimeout = globalThis.setTimeout;
        timers = [];
        globalThis.document = { createElement: (tag) => el(tag) };
        globalThis.setTimeout = (fn, ms) => {
            timers.push({ fn, ms });
            return timers.length;
        };
    });
    afterEach(() => {
        globalThis.document = savedDocument;
        globalThis.setTimeout = savedSetTimeout;
    });

    const notifierOn = (c, autoCloseErrors = true) =>
        new Notifier({ container: c, autoCloseErrors: () => autoCloseErrors });

    it('returns its element; a sticky one has the class, no auto-close, and survives both prunes', () => {
        const notifier = notifierOn(container());
        const callback = vi.fn();
        const sticky = notifier.show('Similarity order ready', 'success', {
            sticky: true,
            actionButton: 'Show',
            actionCallback: callback,
        });
        expect(sticky.className).toBe('notification success sticky');
        expect(timers).toEqual([]); // no auto-close
        for (let i = 0; i < 6; i++) {
            notifier.show(`info ${i}`, 'info');
        }
        for (let i = 0; i < 6; i++) {
            notifier.show(`ok ${i}`, 'success');
        }
        expect(notifier.container.children).toContain(sticky);

        // The action button runs the callback and leaves the notification open.
        timers = [];
        const actionBtn = sticky.children.find((c) => c.className === 'notification-action');
        actionBtn.click();
        expect(callback).toHaveBeenCalledOnce();
        expect(timers).toEqual([]);

        // × still closes it.
        const closeBtn = sticky.children.find((c) => c.className === 'notification-close');
        closeBtn.click();
        const close = timers.find((t) => t.ms === 300);
        expect(close).toBeDefined();
        close.fn();
        expect(notifier.container.children).not.toContain(sticky);
    });

    // PR #104 review round 1, #3: a refused Remove closed the load-error toast the spec keeps for another click.
    it('a non-sticky notification stays when its action returns false, and closes otherwise', () => {
        const actionOf = (n) => n.children.find((c) => c.className === 'notification-action');
        const refused = notifierOn(container(), false).show('Failed to load image: a.png', 'error', {
            actionButton: 'Remove',
            actionCallback: () => false,
        });
        actionOf(refused).click();
        expect(timers).toEqual([]);
        const done = notifierOn(container(), false).show('Failed to load image: b.png', 'error', {
            actionButton: 'Remove',
            actionCallback: () => undefined,
        });
        actionOf(done).click();
        expect(timers.map((t) => t.ms)).toEqual([300]);
    });

    it('a non-sticky notification is returned too and still auto-closes', () => {
        const n = notifierOn(container()).show('hello', 'success');
        expect(n.className).toBe('notification success');
        expect(timers.map((t) => t.ms)).toEqual([2000]);
    });

    it('reads the auto-close-errors setting at each show, not once', () => {
        let autoClose = false;
        const notifier = new Notifier({ container: container(), autoCloseErrors: () => autoClose });
        notifier.show('kept', 'error');
        expect(timers).toEqual([]);
        autoClose = true;
        notifier.show('closes', 'error');
        expect(timers.map((t) => t.ms)).toEqual([8000]);
    });

    it('MediaViewer.showNotification hands every call to the notifier and returns its element', () => {
        const element = {};
        const ctx = { notifier: { show: vi.fn(() => element) } };
        const options = { sticky: true };
        expect(extract('showNotification').call(ctx, 'm', 'warning', options)).toBe(element);
        expect(ctx.notifier.show).toHaveBeenCalledWith('m', 'warning', options);
    });
});

// M7: a card drawn by Show's placement (no sort flag set) has no abort to reach, so it shows no Cancel.
describe('updateSortProgress: Cancel only while a sort can be cancelled (M7)', () => {
    const updateSortProgress = extract('updateSortProgress');
    let savedDocument;

    // The few DOM pieces updateSortProgress touches: the card, its static markup's parts and the container.
    function card() {
        const parts = {};
        const part = () => ({ textContent: '', style: {}, hidden: false, addEventListener() {} });
        return {
            className: '',
            parentNode: null,
            classList: { add() {}, remove() {} },
            set innerHTML(_html) {
                for (const cls of ['progress-phase', 'progress-fill', 'progress-counts', 'progress-cancel']) {
                    parts[`.${cls}`] = part();
                }
            },
            querySelector: (selector) => parts[selector] ?? null,
        };
    }

    beforeEach(() => {
        savedDocument = globalThis.document;
        globalThis.document = { createElement: () => card() };
    });
    afterEach(() => {
        globalThis.document = savedDocument;
    });

    it('hides Cancel on a card drawn with neither sort flag set, and shows it while a sort runs', () => {
        const ctx = {
            isComputingHashes: false,
            isPredictionSorting: false,
            progressNotification: null,
            notificationContainer: {
                appendChild(child) {
                    child.parentNode = this;
                },
            },
            computeSortProgressView: extract('computeSortProgressView'),
        };
        updateSortProgress.call(ctx, { phase: 'Placing new files', current: 1, total: 2 });
        const cancel = ctx.progressNotification.querySelector('.progress-cancel');
        expect(cancel.hidden).toBe(true);

        ctx.isComputingHashes = true;
        updateSortProgress.call(ctx, { phase: 'Computing hashes', current: 1, total: 2 });
        expect(ctx.progressNotification.querySelector('.progress-cancel')).toBe(cancel); // the same card
        expect(cancel.hidden).toBe(false);

        ctx.isComputingHashes = false;
        ctx.isPredictionSorting = true;
        updateSortProgress.call(ctx, { phase: 'Sorting…' });
        expect(cancel.hidden).toBe(false);
    });
});

// PR #85 review #10: the kickoff's early return after the model load skipped the extraction, whose tail holds
// this path's only _scheduleClipUnload(). initClipModel had cleared any pending unload and the similarity run holds
// no lease, so a Cancel or folder switch during the load pinned the model for the session.
describe('kickoff: an abort during the model load re-arms the CLIP unload (#10)', () => {
    const kickoff = extract('kickoffBackgroundExtractionIfEnabled');

    function kickoffCtx(overrides = {}) {
        return {
            enableClipFeatures: true,
            mediaFiles: media('a'),
            featureWorkers: [{}],
            clipWorkerReady: false,
            showNotification: vi.fn(),
            loadFeatureCache: vi.fn(async () => {}),
            initClipModel: vi.fn(async () => {}),
            startBackgroundFeatureExtraction: vi.fn(async () => {}),
            cancelBackgroundExtraction: vi.fn(),
            _scheduleClipUnload: vi.fn(),
            ...overrides,
        };
    }

    it('an abort during initClipModel schedules the unload and starts no extraction', async () => {
        const controller = new AbortController();
        const ctx = kickoffCtx({ initClipModel: vi.fn(async () => controller.abort()) });
        await kickoff.call(ctx, { signal: controller.signal });
        expect(ctx._scheduleClipUnload).toHaveBeenCalledOnce();
        expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();

        // Without an abort, unchanged: the extraction runs, and its own tail arms the unload.
        const live = kickoffCtx();
        await kickoff.call(live, { signal: new AbortController().signal });
        expect(live.startBackgroundFeatureExtraction).toHaveBeenCalledOnce();
        expect(live._scheduleClipUnload).not.toHaveBeenCalled();

        // The return after the cache load cleared no timer: it schedules nothing.
        const early = new AbortController();
        const cacheAbort = kickoffCtx({ loadFeatureCache: vi.fn(async () => early.abort()) });
        await kickoff.call(cacheAbort, { signal: early.signal });
        expect(cacheAbort.initClipModel).not.toHaveBeenCalled();
        expect(cacheAbort._scheduleClipUnload).not.toHaveBeenCalled();
    });
});

// PR #85 review #7: switchMode refuses a running sort only before enterTournamentMode's state-read await. Start and
// Continue re-check it, and restore the folder order again, since an order may have committed while the modal was
// open (the engine would otherwise be built from a sorted list).
describe('Tournament Start and Continue re-check the sort (#7)', () => {
    const showConfig = extract('showTournamentConfigModal');
    const showContinue = extract('showTournamentContinuePrompt');
    const restoreForTournament = extract('restoreOriginalOrderForTournament');
    let savedDocument;
    let els;

    beforeEach(() => {
        savedDocument = globalThis.document;
        const el = () => ({
            style: {},
            textContent: '',
            value: '',
            disabled: false,
            onclick: null,
            querySelector: () => null,
            replaceChildren: vi.fn(),
            append: vi.fn(),
            focus: vi.fn(),
            click: vi.fn(),
        });
        els = {};
        globalThis.document = { getElementById: (id) => (els[id] ??= el()), createElement: () => el() };
    });
    afterEach(() => {
        globalThis.document = savedDocument;
    });

    /** On screen: [c, a, d] sorted; the folder order restores to [a, c, d]. `seen` records the list at build. */
    function tournamentCtx(overrides = {}) {
        const seen = [];
        const ctx = similarityCtx({
            ...screenState(),
            baseFolderPath: '/f',
            predictionScores: new Map(),
            restoreOriginalOrderForTournament: restoreForTournament,
            mediaContainer: { classList: { add: vi.fn() } },
            setSortControlsVisible: vi.fn(),
            tournamentChrome: [],
            showTournamentPair: vi.fn(async () => {}),
            _enterResumedTournamentUI: vi.fn(async () => {}),
            switchMode: vi.fn(),
            _applyModeSwitch: vi.fn(async () => {}),
            _tournamentEntering: null,
            _setModeHighlight: vi.fn(),
            _endTournamentEntry: extract('_endTournamentEntry'),
            ...overrides,
        });
        ctx.tournament = {
            handleStartClick: vi.fn(async () => {
                seen.push(names(ctx.mediaFiles));
                return true;
            }),
            handleResumeReconciled: vi.fn(async () => {
                seen.push(names(ctx.mediaFiles));
                return { ok: true, removedCount: 0 };
            }),
            validateStateFile: () => ({ valid: true, removed: [], added: [] }),
            handleDiscard: vi.fn(async () => {}),
        };
        return { ctx, seen };
    }

    const state = { createdAt: Date.now(), gamesPlayed: 0, files: ['/f/a', '/f/c'], options: { rounds: 3 } };
    const paths = {
        Start: {
            open: (ctx) => showConfig.call(ctx),
            press: () => els.tournamentConfigStart.onclick(),
            modal: 'tournamentConfigModal',
            build: (ctx) => ctx.tournament.handleStartClick,
        },
        Continue: {
            open: (ctx) => showContinue.call(ctx, state, state.files),
            press: () => els.tournamentResumeAccept.onclick(),
            modal: 'tournamentResumeModal',
            build: (ctx) => ctx.tournament.handleResumeReconciled,
        },
    };

    it.each([
        ['Start', 'isComputingHashes'],
        ['Start', 'isPredictionSorting'],
        ['Continue', 'isComputingHashes'],
        ['Continue', 'isPredictionSorting'],
    ])('%s while a sort runs (%s) says wait, leaves the modal open and starts no tournament', async (which, flag) => {
        const { ctx } = tournamentCtx();
        paths[which].open(ctx);
        ctx[flag] = true; // a sort started while the modal was open (Tab, Tab, Enter on the Sort button)
        await paths[which].press();
        expect(ctx.showNotification.mock.calls).toEqual([['Wait for the sort to finish', 'info']]);
        expect(paths[which].build(ctx)).not.toHaveBeenCalled();
        expect(els[paths[which].modal].style.display).toBe('flex');
        expect(ctx.isTournamentMode).toBe(false);
    });

    it.each(['Start', 'Continue'])(
        '%s after an order committed behind the modal builds the tournament from the folder order',
        async (which) => {
            const { ctx, seen } = tournamentCtx();
            paths[which].open(ctx);
            ctx.isSortedBySimilarity = true; // a similarity run committed while the modal was open
            await paths[which].press();
            expect(seen).toEqual([['a', 'c', 'd']]);
            expect(ctx.isSortedBySimilarity).toBe(false);
        }
    );
});

describe('parity mode (PR 2 T6)', () => {
    const handleSortBySimilarity = extract('handleSortBySimilarity');
    useRunGlobals();

    const parityConfirm = (images) =>
        `Hash parity check: ${images} images are hashed by both routes. Nothing is sorted and no cache is written.` +
        '\n\nThe second pass runs on the main thread, so the app will not respond for several minutes.\n\nContinue?';
    const parityNotices = (ctx) => ctx.showNotification.mock.calls.filter((c) => /[Pp]arity|Error/.test(c[0]));

    let logPerf;
    beforeEach(() => {
        logPerf = vi.fn();
        globalThis.window.electronAPI.logPerf = logPerf;
    });

    /** Three images and a video in /f, in parity mode. */
    const parityCtx = (overrides = {}) =>
        runCtx({
            mediaFiles: media('a.jpg', 'b.jpg', 'v.mp4', 'c.jpg'),
            hashParityMode: true,
            lastHashParityReport: null,
            isJxl: () => false,
            _runHashParity: extract('_runHashParity'),
            ...overrides,
        });

    // Review Focus #5: MV_HASH_PARITY=1 left set in the user's shell. The second pass freezes the app, so even a
    // 3-file folder asks first.
    it('parity mode always asks first, and declining starts nothing', async () => {
        const ctx = parityCtx({ mediaFiles: media('a.jpg', 'b.jpg', 'c.jpg') });
        const confirmSpy = vi.fn(() => false);
        globalThis.confirm = confirmSpy;
        const createPool = vi.spyOn(ctx, '_createHashPool');
        await handleSortBySimilarity.call(ctx, false);
        expect(confirmSpy).toHaveBeenCalledOnce();
        expect(confirmSpy).toHaveBeenCalledWith(parityConfirm(3));
        expect(createPool).not.toHaveBeenCalled();
        expect(ctx.isComputingHashes).toBe(false);
        expect(ctx.sortAbortController).toBeNull();
        expect(ctx._similarityRunGen).toBe(0);
        expect(ctx._dismissSimilarityOffer).not.toHaveBeenCalled();
        expect(logPerf).not.toHaveBeenCalled();
        expect(ctx.lastHashParityReport).toBeNull();
    });

    it('a parity run writes no cache, sorts nothing and offers nothing', async () => {
        const ctx = parityCtx();
        const confirmSpy = vi.fn(() => true);
        globalThis.confirm = confirmSpy;
        await handleSortBySimilarity.call(ctx, false);
        expect(confirmSpy).toHaveBeenCalledWith(parityConfirm(3)); // the video is not an image
        for (const m of [
            'saveHashCache',
            'saveSortCache',
            'runSortingWorker',
            '_offerSimilarityOrder',
            '_applySimilarityOrder',
            'loadHashCache',
            'loadSortCache',
            '_logSortPerf',
        ]) {
            expect(ctx[m], m).not.toHaveBeenCalled();
        }
        expect(ctx.perceptualHashes.size).toBe(0);
        const [pool] = ctx.hashPools;
        expect(ctx.hashPools).toHaveLength(1);
        expect(pool.hashFiles.mock.calls.map((c) => [c[0], c[1].route])).toEqual([
            [['/f/a.jpg', '/f/b.jpg', '/f/c.jpg'], 'worker'],
            [['/f/a.jpg', '/f/b.jpg', '/f/c.jpg'], 'main'],
        ]);
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(logPerf.mock.calls[0][0]).toMatch(
            /^Hash parity: outcome=done verdict=pass images=3 compared=3 identical=3 diff1=0 diff2plus=0 rate=0\.00% workerFailed=0 mainFailed=0 videos=1 canary=pass \| worker=\d+ms \(pool 3\) \| main=\d+ms \| order=worker,main \| folder=\/f$/
        );
        expect(logPerf).toHaveBeenCalledOnce();
        expect(ctx.lastHashParityReport).toMatchObject({
            outcome: 'done',
            verdict: 'pass',
            compared: 3,
            identical: 3,
            videos: 1,
        });
        expect(ctx.updateSortProgress).toHaveBeenCalledWith({
            phase: 'Parity: background route',
            current: 3,
            total: 3,
        });
        expect(ctx.updateSortProgress).toHaveBeenCalledWith({
            phase: 'Parity: main-thread route',
            current: 3,
            total: 3,
        });
        expect(ctx.clearProgressNotification).toHaveBeenCalled();
        expect(parityNotices(ctx)).toEqual([['Parity check done — see the perf log', 'success']]);
        expect(ctx._dismissSimilarityOffer).toHaveBeenCalledOnce();
        expect([ctx.isComputingHashes, ctx.sortAbortController]).toEqual([false, null]);
        expect(ctx.sortSimilarityBtn.querySelector('.btn-label').textContent).toBe('Sort by Similarity');
    });

    it('a failing verdict posts the done notice as a warning', async () => {
        const ctx = parityCtx();
        let call = 0;
        // Worker pass: calls 1-3; main pass: calls 4-6. a's main hash differs by 2 bits: a defect.
        ctx.computePerceptualHash.mockImplementation(async () => (++call === 4 ? '1111' : '0011'));
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.lastHashParityReport.verdict).toBe('fail');
        expect(parityNotices(ctx)).toEqual([['Parity check done — see the perf log', 'warning']]);
        expect(logPerf.mock.calls.map((c) => c[0]).slice(1)).toEqual([
            'Hash parity diff: a.jpg bits=2 class=defect type=null format=- icc=no maxPixel=-',
        ]);
    });

    it.each([
        ['a newer run (the gen moves)', (ctx) => ctx._similarityRunGen++],
        ['a folder switch (_invalidateSimilarityRun)', (ctx) => ctx._invalidateSimilarityRun()],
    ])('a stale parity run logs and notifies nothing: %s', async (_label, makeStale) => {
        const ctx = parityCtx({ _invalidateSimilarityRun: extract('_invalidateSimilarityRun') });
        let progressAtStale = null;
        ctx.computePerceptualHash.mockImplementationOnce(async () => {
            makeStale(ctx);
            progressAtStale = ctx.updateSortProgress.mock.calls.length;
            return '0101';
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(logPerf).not.toHaveBeenCalled();
        expect(ctx.lastHashParityReport).toBeNull();
        expect(parityNotices(ctx)).toEqual([]);
        expect(ctx.updateSortProgress.mock.calls.length).toBe(progressAtStale); // no card after it went stale
        expect(ctx.hashPools[0].terminate).toHaveBeenCalledOnce();
        expect([ctx.isComputingHashes, ctx.sortAbortController]).toEqual([false, null]);
        for (const m of ['saveHashCache', 'saveSortCache', 'runSortingWorker', '_offerSimilarityOrder']) {
            expect(ctx[m], m).not.toHaveBeenCalled();
        }
    });

    it('Cancel posts ❌ Parity check cancelled and logs the partial summary', async () => {
        const ctx = parityCtx();
        let call = 0;
        ctx.computePerceptualHash.mockImplementation(async () => {
            if (++call === 5) {
                // The Sort button's Cancel press, while b's main-route hash is in flight.
                await handleSortBySimilarity.call(ctx, false);
            }
            return '0101';
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(logPerf.mock.calls[0][0]).toMatch(
            /^Hash parity: outcome=cancelled verdict=incomplete images=3 compared=1 identical=1 diff1=0 diff2plus=0 /
        );
        expect(ctx.lastHashParityReport).toMatchObject({ outcome: 'cancelled', verdict: 'incomplete', compared: 1 });
        expect(ctx.clearProgressNotification).toHaveBeenCalled();
        expect(parityNotices(ctx)).toEqual([['❌ Parity check cancelled', 'info']]);
        expect(ctx.hashPools[0].terminate).toHaveBeenCalledOnce();
        expect([ctx.isComputingHashes, ctx.sortAbortController]).toEqual([false, null]);
        expect(ctx.sortSimilarityBtn.querySelector('.btn-label').textContent).toBe('Sort by Similarity');
    });

    it("a parity failure posts the sort's ❌ Error and terminates the pool", async () => {
        const ctx = parityCtx();
        ctx._createHashPool = function () {
            const pool = fakeHashPool(async () => '0101');
            pool.hashFiles = vi.fn(async function* () {
                yield* [];
                throw new Error('pool broke');
            });
            this.hashPools.push(pool);
            return pool;
        };
        await handleSortBySimilarity.call(ctx, false);
        expect(parityNotices(ctx)).toEqual([['❌ Error: pool broke', 'error']]);
        expect(logPerf).not.toHaveBeenCalled();
        expect(ctx.lastHashParityReport).toBeNull();
        expect(ctx.hashPools[0].terminate).toHaveBeenCalledOnce();
        expect([ctx.isComputingHashes, ctx.sortAbortController]).toEqual([false, null]);
    });

    it('outside parity mode the sort runs as before', async () => {
        const ctx = parityCtx({ hashParityMode: false });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx.runSortingWorker).toHaveBeenCalledOnce();
        expect(logPerf).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------------------------------
// PR #87 review, round 1: the one pool sequence (#11), the gen signal (#10), JXL decodes one at a time (#1) and the
// logged fallbacks (#7).
// ---------------------------------------------------------------------------------------------------

describe('a placement hashes through the run (PR #87 review #11)', () => {
    const handleSortBySimilarity = extract('handleSortBySimilarity');
    useRunGlobals();

    // A cache hit over [c, a] with b listed too: the placement hashes b.
    const cacheHitCtx = (overrides = {}) =>
        runCtx({
            loadSortCache: vi.fn(async () => ({ algorithm: 'vptree', sortedPaths: ['c', 'a'], timestamp: 1 })),
            perceptualHashes: new Map([
                ['/f/a', '0000'],
                ['/f/c', '1111'],
            ]),
            calculateHammingDistance: hamming,
            _applySimilarityOrder: extract('_applySimilarityOrder'),
            applyCachedSortOrder: extract('applyCachedSortOrder'),
            insertNewFilesInSortedOrder: extract('insertNewFilesInSortedOrder'),
            _fileOpInFlight: false,
            _folderLoadInFlight: false,
            ...overrides,
        });
    const phases = (ctx) => Object.fromEntries(ctx._logSortPerf.mock.calls[0][0].phases.map((p) => [p[0], p]));

    it("a cache hit's perf line counts the placement's hashing", async () => {
        const ctx = cacheHitCtx();
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('done');
        expect(ctx.perceptualHashes.get('/f/b')).toBe('0101');
        const p = phases(ctx);
        expect(p.hash[2]).toBe('new 1, worker 1, fallback 0, skipped 0, pool 3');
        expect(p.apply).toBeDefined();
    });

    it("a Cancel after the placement hashed keeps the placement's hashes", async () => {
        const ctx = cacheHitCtx();
        ctx._waitForRenderIdle = vi.fn(async () => {
            ctx.sortAbortController.abort(); // the Cancel press, once b is hashed and stored
            return true;
        });
        await handleSortBySimilarity.call(ctx, false);
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
        expect(ctx.perceptualHashes.get('/f/b')).toBe('0101');
        expect(ctx.saveHashCache).toHaveBeenCalledOnce();
        expect(ctx.saveHashCache).toHaveBeenCalledWith('/f');
        expect(ctx.saveSortCache).not.toHaveBeenCalled();
    });
});

describe("a placement's pool stops with its entry (PR #87 review #10)", () => {
    const apply = extract('_applySimilarityOrder');
    useRunGlobals();

    // Live [a, c, d, e, g]; the order lists c, a, b, e: d and g are new, and d has no hash.
    const placementCtx = (computePerceptualHash) =>
        similarityCtx({
            baseFolderPath: '/f',
            _similarityRunGen: 1,
            _fileOpInFlight: false,
            _folderLoadInFlight: false,
            mediaFiles: media('a', 'c', 'd', 'e', 'g'),
            perceptualHashes: new Map([
                ['/f/c', '1111'],
                ['/f/a', '0000'],
                ['/f/e', '0011'],
                ['/f/g', '0111'],
            ]),
            clipCache: new Map(),
            calculateHammingDistance: hamming,
            computePerceptualHash,
            updateSortProgress: vi.fn(),
            applyCachedSortOrder: extract('applyCachedSortOrder'),
            insertNewFilesInSortedOrder: extract('insertNewFilesInSortedOrder'),
            _waitForRenderIdle: vi.fn(async () => true),
            _isStaleSimilarityRun: extract('_isStaleSimilarityRun'),
        });
    const signalOf = (ctx) => ctx.hashPools[0].hashFiles.mock.calls[0][1].signal;

    it("Show's placement hashes on the gen's signal, which a gen bump aborts", async () => {
        let ctx = null;
        ctx = placementCtx(
            vi.fn(async () => {
                ctx._bumpSimilarityRunGen(); // a new Sort, or a folder switch, while d is hashed
                return '0001';
            })
        );
        await expect(apply.call(ctx, sortEntry())).rejects.toThrow('Sorting cancelled by user');
        expect(signalOf(ctx)).toBeInstanceOf(AbortSignal);
        expect(signalOf(ctx).aborted).toBe(true);
        expect(ctx.perceptualHashes.has('/f/d')).toBe(false);
        expect(ctx.hashPools[0].terminate).toHaveBeenCalledOnce();
    });

    it("a run's placement stops on the run's own signal too", async () => {
        const own = new AbortController();
        const ctx = placementCtx(
            vi.fn(async () => {
                own.abort(); // the run's Cancel while d is hashed
                return '0001';
            })
        );
        await expect(apply.call(ctx, sortEntry(), own.signal)).rejects.toThrow('Sorting cancelled by user');
        expect(signalOf(ctx).aborted).toBe(true);
        expect(ctx._similarityGenAbort.signal.aborted).toBe(false); // the gen did not move
    });
});

describe('JXL decodes for hashing run one at a time (PR #87 review #1)', () => {
    const decodeForHash = extract('_decodeJxlForHash');
    const flush = () => new Promise((r) => setTimeout(r, 0));

    function jxlCtx() {
        const pending = [];
        return {
            pending,
            _hashJxlTail: Promise.resolve(),
            decodeJxl: vi.fn(
                (p) =>
                    new Promise((resolve, reject) => {
                        pending.push({ p, resolve: () => resolve({ frames: [{ pngBytes: p }] }), reject });
                    })
            ),
        };
    }

    it('a decode starts only when the one before it settled, and a failed one does not stall the queue', async () => {
        const ctx = jxlCtx();
        const a = decodeForHash.call(ctx, '/f/a.jxl');
        const b = decodeForHash.call(ctx, '/f/b.jxl');
        const c = decodeForHash.call(ctx, '/f/c.jxl');
        a.catch(() => {});
        await flush();
        expect(ctx.decodeJxl.mock.calls.map((x) => x[0])).toEqual(['/f/a.jxl']);
        ctx.pending[0].reject(new Error('JXL decode timeout'));
        await flush();
        expect(ctx.decodeJxl.mock.calls.map((x) => x[0])).toEqual(['/f/a.jxl', '/f/b.jxl']);
        ctx.pending[1].resolve();
        expect((await b).frames[0].pngBytes).toBe('/f/b.jxl');
        await flush();
        ctx.pending[2].resolve();
        await c;
        await expect(a).rejects.toThrow('JXL decode timeout');
        expect(ctx.decodeJxl).toHaveBeenCalledTimes(3);
    });

    it("a stopped run's queued decode skips its turn", async () => {
        const ctx = jxlCtx();
        let stopped = false;
        const a = decodeForHash.call(ctx, '/f/a.jxl');
        const b = decodeForHash.call(ctx, '/f/b.jxl', () => stopped);
        await flush();
        stopped = true; // the run's Cancel while a decodes
        ctx.pending[0].resolve();
        await a;
        await expect(b).rejects.toThrow('Stopped');
        expect(ctx.decodeJxl).toHaveBeenCalledOnce();
    });

    // Bounded like the main route: a decode that never settles must not hold the queue for the session.
    it("a decode that never settles gives up its turn after the main route's timeout", async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const ctx = jxlCtx();
            const a = decodeForHash.call(ctx, '/f/a.jxl'); // never settled below
            const b = decodeForHash.call(ctx, '/f/b.jxl');
            a.catch(() => {});
            await vi.advanceTimersByTimeAsync(MainThreadHash.MAIN_ROUTE_TIMEOUT_MS - 1);
            expect(ctx.decodeJxl).toHaveBeenCalledOnce();
            await vi.advanceTimersByTimeAsync(1);
            await expect(a).rejects.toThrow('JXL decode timeout');
            expect(ctx.decodeJxl).toHaveBeenCalledTimes(2);
            ctx.pending[1].resolve();
            expect((await b).frames[0].pngBytes).toBe('/f/b.jxl');
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    // PR #87 round 2 #2: decodeJxl resolves at frame 0, but the worker decodes every frame of an animated JXL before it
    // takes the next request, so the next decode's own 15 s timer ran during the rest of the stream.
    it("the next decode waits for the current file's whole stream, not its frame 0", async () => {
        const ctx = jxlCtx();
        let finishStream;
        const whenComplete = new Promise((resolve) => (finishStream = resolve));
        ctx.decodeJxl.mockImplementationOnce(async (p) => ({ frames: [{ pngBytes: p }], whenComplete }));
        const a = decodeForHash.call(ctx, '/f/anim.jxl');
        const b = decodeForHash.call(ctx, '/f/b.jxl');
        expect((await a).frames[0].pngBytes).toBe('/f/anim.jxl'); // the hash gets its frame 0 at once
        await flush();
        expect(ctx.decodeJxl).toHaveBeenCalledOnce(); // b waits while the worker decodes anim's other frames
        finishStream();
        await flush();
        expect(ctx.decodeJxl).toHaveBeenCalledTimes(2);
        ctx.pending[0].resolve();
        expect((await b).frames[0].pngBytes).toBe('/f/b.jxl');
    });

    it('a stream that never ends frees the queue after the bound', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const ctx = jxlCtx();
            ctx.decodeJxl.mockImplementationOnce(async (p) => ({
                frames: [{ pngBytes: p }],
                whenComplete: new Promise(() => {}),
            }));
            await decodeForHash.call(ctx, '/f/anim.jxl');
            const b = decodeForHash.call(ctx, '/f/b.jxl');
            await vi.advanceTimersByTimeAsync(MainThreadHash.MAIN_ROUTE_TIMEOUT_MS - 1);
            expect(ctx.decodeJxl).toHaveBeenCalledOnce();
            await vi.advanceTimersByTimeAsync(1);
            expect(ctx.decodeJxl).toHaveBeenCalledTimes(2);
            ctx.pending[0].resolve();
            await b;
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it("the pool's JXL bytes and its main lane both decode through the queue", async () => {
        const saved = globalThis.MediaUrl;
        globalThis.MediaUrl = await import('../media-url.js');
        try {
            const stop = () => false;
            const ctx = {
                isJxl: (p) => p.endsWith('.jxl'),
                _decodeJxlForHash: vi.fn(async (p) => ({ frames: [{ pngBytes: `png of ${p}` }] })),
                computePerceptualHash: vi.fn(async () => '0101'),
            };
            const pool = extract('_createHashPool').call(ctx);
            expect(await pool.getJxlPngBytes('/f/a.jxl', stop)).toBe('png of /f/a.jxl');
            expect(ctx._decodeJxlForHash).toHaveBeenCalledWith('/f/a.jxl', stop);
            await pool.hashOnMainThread('/f/b.jxl', stop);
            expect(ctx.computePerceptualHash).toHaveBeenCalledWith('/f/b.jxl', stop);
            expect(extract('computePerceptualHash').toString()).toContain('this._decodeJxlForHash(p, isStopped)');
        } finally {
            globalThis.MediaUrl = saved;
        }
    });
});

describe('_hashThroughPool: the one pool sequence (PR #87 review #7, #11)', () => {
    const hashThroughPool = extract('_hashThroughPool');
    useRunGlobals();

    /** A pool stub that yields `results` as given. */
    function poolCtx(results) {
        const pool = {
            size: 3,
            checkCanary: vi.fn(async () => ({ ok: true, detail: '' })),
            hashFiles: vi.fn(async function* () {
                yield* results;
            }),
            terminate: vi.fn(),
        };
        return {
            pool,
            ctx: { perceptualHashes: new Map(), _createHashPool: () => pool, _reportHashCanaryFailure: vi.fn() },
        };
    }

    it('logs each worker fallback with its file and reasons, at most 20 lines, then a count', async () => {
        const logError = vi.fn();
        globalThis.window.electronAPI.logError = logError;
        const results = Array.from({ length: 25 }, (_, i) => ({
            path: `/f/${i}.jpg`,
            hash: '0101',
            route: 'main',
            workerErrors: ['crash: Worker crashed: boom', 'timeout: Worker timed out'],
        }));
        const { ctx } = poolCtx(results);
        const stats = HashPool.newHashStats();
        await hashThroughPool.call(
            ctx,
            results.map((r) => r.path),
            { assertLive: () => {}, stats }
        );
        expect(logError).toHaveBeenCalledTimes(21);
        expect(logError.mock.calls[0][0]).toEqual({
            level: 'warn',
            source: 'hash-pool',
            message:
                'Hash worker: /f/0.jpg: crash: Worker crashed: boom; timeout: Worker timed out -> hashed on the main route',
        });
        expect(logError.mock.calls[20][0].message).toBe('Hash pool: 5 more fallback or failure lines not logged');
        expect(stats).toMatchObject({ poolSize: 3, worker: 0, fallback: 25, failed: 0 });
    });

    it('reports progress every 5 results and at the end, after each result is counted', async () => {
        const results = Array.from({ length: 12 }, (_, i) => ({ path: `/f/${i}.jpg`, hash: '0101', route: 'worker' }));
        const { ctx } = poolCtx(results);
        let counted = 0;
        const seen = [];
        await hashThroughPool.call(
            ctx,
            results.map((r) => r.path),
            {
                assertLive: () => {},
                onResult: () => {
                    counted++;
                },
                onProgress: (done) => seen.push([done, counted]),
            }
        );
        expect(seen).toEqual([
            [5, 5],
            [10, 10],
            [12, 12],
        ]);
    });

    // Round 2 #3: the wait inside hashFiles could not see a stop, since this call had already waited for the canary.
    // The plan's Residual: a Cancel during a sort's canary waited up to ~25 s (the parity check's still does, accepted).
    it('a Cancel during the canary ends the call at once', async () => {
        const { ctx, pool } = poolCtx([{ path: '/f/a.jpg', hash: '0101', route: 'worker' }]);
        pool.checkCanary = vi.fn(() => new Promise(() => {})); // a canary still comparing
        const controller = new AbortController();
        const assertLive = () => {
            if (controller.signal.aborted) {
                throw new Error('Sorting cancelled by user');
            }
        };
        const call = hashThroughPool.call(ctx, ['/f/a.jpg'], { assertLive, signal: controller.signal });
        call.catch(() => {});
        await new Promise((r) => setTimeout(r, 0));
        controller.abort();
        expect(await settledWithin(call, 100)).toBe('settled');
        await expect(call).rejects.toThrow('Sorting cancelled by user');
        expect(pool.hashFiles).not.toHaveBeenCalled();
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(ctx._reportHashCanaryFailure).not.toHaveBeenCalled();
    });

    // Round 2, held back: a progress call that threw left the result's own save unawaited.
    it('a progress call that throws still awaits the save its result started', async () => {
        const results = Array.from({ length: 5 }, (_, i) => ({ path: `/f/${i}.jpg`, hash: '0101', route: 'worker' }));
        const { ctx } = poolCtx(results);
        const unhandled = vi.fn();
        process.on('unhandledRejection', unhandled);
        try {
            const call = hashThroughPool.call(
                ctx,
                results.map((r) => r.path),
                {
                    assertLive: () => {},
                    // Only the fifth result's save fails: it is the one in flight when the progress call (at 5) throws.
                    onResult: (r) =>
                        r.path === '/f/4.jpg'
                            ? new Promise((_, reject) => setTimeout(() => reject(new Error('save failed')), 0))
                            : undefined,
                    onProgress: () => {
                        throw new Error('progress failed');
                    },
                }
            );
            await expect(call).rejects.toThrow();
            await new Promise((r) => setTimeout(r, 20));
            expect(unhandled).not.toHaveBeenCalled();
        } finally {
            process.off('unhandledRejection', unhandled);
        }
    });

    it('runs no canary when every file is a video', async () => {
        const results = [{ path: '/f/v.mp4', hash: '0101', route: 'main' }];
        const { ctx, pool } = poolCtx(results);
        await hashThroughPool.call(ctx, ['/f/v.mp4'], { assertLive: () => {} });
        expect(pool.checkCanary).not.toHaveBeenCalled();
        expect(ctx.perceptualHashes.get('/f/v.mp4')).toBe('0101');
    });
});
