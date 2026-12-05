// The module's hashing: parity mode (PR 2 T6), a placement's hashes (PR #87 review #10, #11), the JXL decodes' one
// queue (#1) and the one pool sequence (#7, #11). v2 P1b plan Task 11; moved from tests/similarity-sort-glue.test.js.
// Each case keeps its assertions. Parity's perf lines go through host.log.perf, which prefixes the module's id (D7);
// the pool's session-log lines through host.log.warn, under module:similarity (Task 9 ruling).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as HashPool from '../../../modules/similarity/ui/hash-pool.js';
import { fakeHashPool } from '../../hash-pool-harness.js';
import { runHarness as makeRunHarness, similarityHarness, media, settledWithin } from './harness.js';

let h;
let errorSpy;
beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    h?.restore();
    h = null;
    errorSpy.mockRestore();
});

async function runHarness(options) {
    h = await makeRunHarness(options);
    return h;
}

const NOTIFY = { sticky: false };

const sortEntry = (overrides = {}) => ({
    gen: 1,
    visit: h.visit,
    algorithm: 'vptree',
    sortedPaths: ['c', 'a', 'b', 'e'],
    doneMessage: '✅ Sorted 4 files with VP-Tree (fastest)!',
    ...overrides,
});

describe('parity mode (PR 2 T6)', () => {
    const parityConfirm = (images) =>
        `Hash parity check: ${images} images are hashed by both routes. Nothing is sorted and no cache is written.` +
        '\n\nThe second pass runs on the main thread, so the app will not respond for several minutes.\n\nContinue?';
    const parityNotices = () => h.viewer.showNotification.mock.calls.filter((c) => /[Pp]arity|Error/.test(c[0]));
    const logPerf = () => h.api.logPerf;

    /** Three images and a video in /f, in parity mode. */
    async function parityHarness(files = media('a.jpg', 'b.jpg', 'v.mp4', 'c.jpg')) {
        await runHarness({ files });
        h.mod.hashParityMode = true;
        h.mod.lastHashParityReport = null;
        return h;
    }

    // Review Focus #5: MV_HASH_PARITY=1 left set in the user's shell. The second pass freezes the app, so even a
    // 3-file folder asks first.
    it('parity mode always asks first, and declining starts nothing', async () => {
        await parityHarness(media('a.jpg', 'b.jpg', 'c.jpg'));
        h.groups.ui.confirm.mockReturnValue(false);
        const createPool = vi.spyOn(h.mod, '_createHashPool');
        await h.mod.handleSortBySimilarity(false);
        expect(h.groups.ui.confirm).toHaveBeenCalledOnce();
        expect(h.groups.ui.confirm).toHaveBeenCalledWith(parityConfirm(3));
        expect(createPool).not.toHaveBeenCalled();
        expect(h.mod.isComputingHashes).toBe(false);
        expect(h.viewer.sorting.controller).toBeNull();
        expect(h.mod._similarityRunGen).toBe(0);
        expect(h.mod._dismissSimilarityOffer).not.toHaveBeenCalled();
        expect(logPerf()).not.toHaveBeenCalled();
        expect(h.mod.lastHashParityReport).toBeNull();
    });

    it('a parity run writes no cache, sorts nothing and offers nothing', async () => {
        await parityHarness();
        await h.mod.handleSortBySimilarity(false);
        expect(h.groups.ui.confirm).toHaveBeenCalledWith(parityConfirm(3)); // the video is not an image
        for (const m of [
            'saveHashCache',
            'saveSortCache',
            'runSortingWorker',
            '_offerSimilarityOrder',
            '_applySimilarityOrder',
            'loadHashCache',
            'loadSortCache',
        ]) {
            expect(h.mod[m], m).not.toHaveBeenCalled();
        }
        expect(h.groups.sorting.logRun).not.toHaveBeenCalled();
        expect(h.mod.perceptualHashes.size).toBe(0);
        const [pool] = h.mod.hashPools;
        expect(h.mod.hashPools).toHaveLength(1);
        expect(pool.hashFiles.mock.calls.map((c) => [c[0], c[1].route])).toEqual([
            [['/f/a.jpg', '/f/b.jpg', '/f/c.jpg'], 'worker'],
            [['/f/a.jpg', '/f/b.jpg', '/f/c.jpg'], 'main'],
        ]);
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(logPerf().mock.calls[0][0]).toMatch(
            /^\[similarity\] Hash parity: outcome=done verdict=pass images=3 compared=3 identical=3 diff1=0 diff2plus=0 rate=0\.00% workerFailed=0 mainFailed=0 videos=1 canary=pass \| worker=\d+ms \(pool 3\) \| main=\d+ms \| order=worker,main \| folder=\/f$/
        );
        expect(logPerf()).toHaveBeenCalledOnce();
        expect(h.mod.lastHashParityReport).toMatchObject({
            outcome: 'done',
            verdict: 'pass',
            compared: 3,
            identical: 3,
            videos: 1,
        });
        expect(h.groups.progress.update).toHaveBeenCalledWith({
            phase: 'Parity: background route',
            current: 3,
            total: 3,
        });
        expect(h.groups.progress.update).toHaveBeenCalledWith({
            phase: 'Parity: main-thread route',
            current: 3,
            total: 3,
        });
        expect(h.groups.progress.clear).toHaveBeenCalled();
        expect(parityNotices()).toEqual([['Parity check done — see the perf log', 'success', NOTIFY]]);
        expect(h.mod._dismissSimilarityOffer).toHaveBeenCalledOnce();
        expect([h.mod.isComputingHashes, h.viewer.sorting.controller]).toEqual([false, null]);
        expect(h.mod.controls.label.textContent).toBe('Sort by Similarity');
    });

    it('a failing verdict posts the done notice as a warning', async () => {
        await parityHarness();
        let call = 0;
        // Worker pass: calls 1-3; main pass: calls 4-6. a's main hash differs by 2 bits: a defect.
        h.mod.computePerceptualHash.mockImplementation(async () => (++call === 4 ? '1111' : '0011'));
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.lastHashParityReport.verdict).toBe('fail');
        expect(parityNotices()).toEqual([['Parity check done — see the perf log', 'warning', NOTIFY]]);
        expect(
            logPerf()
                .mock.calls.map((c) => c[0])
                .slice(1)
        ).toEqual(['[similarity] Hash parity diff: a.jpg bits=2 class=defect type=null format=- icc=no maxPixel=-']);
    });

    it.each([
        ['a newer run (the gen moves)', () => h.mod._similarityRunGen++],
        ['a folder switch (_invalidateSimilarityRun)', () => h.mod._invalidateSimilarityRun()],
    ])('a stale parity run logs and notifies nothing: %s', async (_label, makeStale) => {
        await parityHarness();
        let progressAtStale = null;
        h.mod.computePerceptualHash.mockImplementationOnce(async () => {
            makeStale();
            progressAtStale = h.groups.progress.update.mock.calls.length;
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(logPerf()).not.toHaveBeenCalled();
        expect(h.mod.lastHashParityReport).toBeNull();
        expect(parityNotices()).toEqual([]);
        expect(h.groups.progress.update.mock.calls.length).toBe(progressAtStale); // no card after it went stale
        expect(h.mod.hashPools[0].terminate).toHaveBeenCalledOnce();
        expect([h.mod.isComputingHashes, h.viewer.sorting.controller]).toEqual([false, null]);
        for (const m of ['saveHashCache', 'saveSortCache', 'runSortingWorker', '_offerSimilarityOrder']) {
            expect(h.mod[m], m).not.toHaveBeenCalled();
        }
    });

    it('Cancel posts ❌ Parity check cancelled and logs the partial summary', async () => {
        await parityHarness();
        let call = 0;
        h.mod.computePerceptualHash.mockImplementation(async () => {
            if (++call === 5) {
                // The Sort button's Cancel press, while b's main-route hash is in flight.
                await h.mod.handleSortBySimilarity(false);
            }
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(logPerf().mock.calls[0][0]).toMatch(
            /^\[similarity\] Hash parity: outcome=cancelled verdict=incomplete images=3 compared=1 identical=1 diff1=0 diff2plus=0 /
        );
        expect(h.mod.lastHashParityReport).toMatchObject({ outcome: 'cancelled', verdict: 'incomplete', compared: 1 });
        expect(h.groups.progress.clear).toHaveBeenCalled();
        expect(parityNotices()).toEqual([['❌ Parity check cancelled', 'info', NOTIFY]]);
        expect(h.mod.hashPools[0].terminate).toHaveBeenCalledOnce();
        expect([h.mod.isComputingHashes, h.viewer.sorting.controller]).toEqual([false, null]);
        expect(h.mod.controls.label.textContent).toBe('Sort by Similarity');
    });

    it("a parity failure posts the sort's ❌ Error and terminates the pool", async () => {
        await parityHarness();
        h.mod._createHashPool = function () {
            const pool = fakeHashPool(async () => '0101');
            pool.hashFiles = vi.fn(async function* () {
                yield* [];
                throw new Error('pool broke');
            });
            this.hashPools.push(pool);
            return pool;
        };
        await h.mod.handleSortBySimilarity(false);
        expect(parityNotices()).toEqual([['❌ Error: pool broke', 'error', NOTIFY]]);
        expect(logPerf()).not.toHaveBeenCalled();
        expect(h.mod.lastHashParityReport).toBeNull();
        expect(h.mod.hashPools[0].terminate).toHaveBeenCalledOnce();
        expect([h.mod.isComputingHashes, h.viewer.sorting.controller]).toEqual([false, null]);
    });

    it('outside parity mode the sort runs as before', async () => {
        await parityHarness();
        h.mod.hashParityMode = false;
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.runSortingWorker).toHaveBeenCalledOnce();
        expect(logPerf()).not.toHaveBeenCalled();
    });
});

describe('a placement hashes through the run (PR #87 review #11)', () => {
    // A cache hit over [c, a] with b listed too: the placement hashes b, with the real apply and placement.
    async function cacheHitHarness() {
        await runHarness();
        h.mod.loadSortCache = vi.fn(async () => ({ algorithm: 'vptree', sortedPaths: ['c', 'a'], timestamp: 1 }));
        h.mod.perceptualHashes = new Map([
            ['/f/a', '0000'],
            ['/f/c', '1111'],
        ]);
        delete h.mod._applySimilarityOrder;
        return h;
    }
    const phases = () => Object.fromEntries(h.lastPerf().phases.map((p) => [p[0], p]));

    it("a cache hit's perf line counts the placement's hashing", async () => {
        await cacheHitHarness();
        await h.mod.handleSortBySimilarity(false);
        expect(h.lastPerf().outcome).toBe('done');
        expect(h.mod.perceptualHashes.get('/f/b')).toBe('0101');
        const p = phases();
        expect(p.hash[2]).toBe('new 1, worker 1, fallback 0, skipped 0, pool 3');
        expect(p.apply).toBeDefined();
    });

    it("a Cancel after the placement hashed keeps the placement's hashes", async () => {
        await cacheHitHarness();
        h.viewer._waitForRenderIdle = vi.fn(async () => {
            h.mod._runController.abort(); // the Cancel press, once b is hashed and stored
            return true;
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.lastPerf().outcome).toBe('cancelled');
        expect(h.mod.perceptualHashes.get('/f/b')).toBe('0101');
        expect(h.mod.saveHashCache).toHaveBeenCalledOnce();
        expect(h.mod.saveHashCache).toHaveBeenCalledWith(h.visit);
        expect(h.mod.saveSortCache).not.toHaveBeenCalled();
    });
});

describe("a placement's pool stops with its entry (PR #87 review #10)", () => {
    // Live [a, c, d, e, g]; the order lists c, a, b, e: d and g are new, and d has no hash.
    async function placementHarness(computePerceptualHash) {
        h = await similarityHarness({ files: media('a', 'c', 'd', 'e', 'g') });
        const m = h.mod;
        m._similarityRunGen = 1;
        m.perceptualHashes = new Map([
            ['/f/c', '1111'],
            ['/f/a', '0000'],
            ['/f/e', '0011'],
            ['/f/g', '0111'],
        ]);
        m.computePerceptualHash = computePerceptualHash;
        m.hashPools = [];
        m._createHashPool = function () {
            const pool = fakeHashPool((p) => this.computePerceptualHash(p));
            this.hashPools.push(pool);
            return pool;
        };
        return h;
    }
    const signalOf = () => h.mod.hashPools[0].hashFiles.mock.calls[0][1].signal;

    it("Show's placement hashes on the gen's signal, which a gen bump aborts", async () => {
        await placementHarness(
            vi.fn(async () => {
                h.mod._bumpSimilarityRunGen(); // a new Sort, or a folder switch, while d is hashed
                return '0001';
            })
        );
        await expect(h.mod._applySimilarityOrder(sortEntry())).rejects.toThrow('Sorting cancelled by user');
        expect(signalOf()).toBeInstanceOf(AbortSignal);
        expect(signalOf().aborted).toBe(true);
        expect(h.mod.perceptualHashes.has('/f/d')).toBe(false);
        expect(h.mod.hashPools[0].terminate).toHaveBeenCalledOnce();
    });

    it("a run's placement stops on the run's own signal too", async () => {
        const own = new AbortController();
        await placementHarness(
            vi.fn(async () => {
                own.abort(); // the run's Cancel while d is hashed
                return '0001';
            })
        );
        await expect(h.mod._applySimilarityOrder(sortEntry(), own.signal)).rejects.toThrow('Sorting cancelled by user');
        expect(signalOf().aborted).toBe(true);
        expect(h.mod._similarityGenAbort.signal.aborted).toBe(false); // the gen did not move
    });
});

// The queue itself is core's since v2 P1b (core/media.js, tests/media-service.test.js); the module's hash routes reach
// it through host.media.decodeJxl.
describe('JXL decodes for hashing go through the one queue (PR #87 review #1)', () => {
    it("_decodeJxlForHash hands the queue a view over the run's isStopped", async () => {
        h = await similarityHarness({ files: media('a.jxl', 'b.jxl') });
        let stopped = false;
        await h.mod._decodeJxlForHash('/f/a.jxl', () => stopped);
        const [file, { signal }] = h.groups.media.decodeJxlForHash.mock.calls[0];
        expect(file).toBe('/f/a.jxl');
        expect(signal.aborted).toBe(false);
        stopped = true;
        expect(signal.aborted).toBe(true);
    });

    it("the pool's JXL bytes and its main lane both decode through the queue", async () => {
        h = await similarityHarness({ files: media('a.jxl', 'b.jxl') });
        const stop = () => false;
        h.mod._decodeJxlForHash = vi.fn(async (p) => ({ frames: [{ pngBytes: `png of ${p}` }] }));
        h.mod.computePerceptualHash = vi.fn(async () => '0101');
        const pool = h.mod._createHashPool();
        expect(await pool.getJxlPngBytes('/f/a.jxl', stop)).toBe('png of /f/a.jxl');
        expect(h.mod._decodeJxlForHash).toHaveBeenCalledWith('/f/a.jxl', stop);
        await pool.hashOnMainThread('/f/b.jxl', stop);
        expect(h.mod.computePerceptualHash).toHaveBeenCalledWith('/f/b.jxl', stop);
        // The main route's own decodes take the same queue: the prototype's computePerceptualHash.
        delete h.mod.computePerceptualHash;
        expect(h.mod.computePerceptualHash.toString()).toContain('this._decodeJxlForHash(p, isStopped)');
    });
});

describe('_hashThroughPool: the one pool sequence (PR #87 review #7, #11)', () => {
    /** A pool stub that yields `results` as given. */
    async function poolHarness(results) {
        h = await similarityHarness({ files: media('a', 'b') });
        const pool = {
            size: 3,
            checkCanary: vi.fn(async () => ({ ok: true, detail: '' })),
            hashFiles: vi.fn(async function* () {
                yield* results;
            }),
            terminate: vi.fn(),
        };
        h.mod.perceptualHashes = new Map();
        h.mod._createHashPool = () => pool;
        h.mod._reportHashCanaryFailure = vi.fn();
        return { pool };
    }

    it('logs each worker fallback with its file and reasons, at most 20 lines, then a count', async () => {
        const results = Array.from({ length: 25 }, (_, i) => ({
            path: `/f/${i}.jpg`,
            hash: '0101',
            route: 'main',
            workerErrors: ['crash: Worker crashed: boom', 'timeout: Worker timed out'],
        }));
        await poolHarness(results);
        const stats = HashPool.newHashStats();
        await h.mod._hashThroughPool(
            results.map((r) => r.path),
            { assertLive: () => {}, stats }
        );
        const logError = h.api.logError;
        expect(logError).toHaveBeenCalledTimes(21);
        expect(logError.mock.calls[0][0]).toEqual({
            level: 'warn',
            source: 'module:similarity',
            message:
                'Hash worker: /f/0.jpg: crash: Worker crashed: boom; timeout: Worker timed out -> hashed on the main route',
        });
        expect(logError.mock.calls[20][0].message).toBe('Hash pool: 5 more fallback or failure lines not logged');
        expect(stats).toMatchObject({ poolSize: 3, worker: 0, fallback: 25, failed: 0 });
    });

    it('reports progress every 5 results and at the end, after each result is counted', async () => {
        const results = Array.from({ length: 12 }, (_, i) => ({ path: `/f/${i}.jpg`, hash: '0101', route: 'worker' }));
        await poolHarness(results);
        let counted = 0;
        const seen = [];
        await h.mod._hashThroughPool(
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
        const { pool } = await poolHarness([{ path: '/f/a.jpg', hash: '0101', route: 'worker' }]);
        pool.checkCanary = vi.fn(() => new Promise(() => {})); // a canary still comparing
        const controller = new AbortController();
        const assertLive = () => {
            if (controller.signal.aborted) {
                throw new Error('Sorting cancelled by user');
            }
        };
        const call = h.mod._hashThroughPool(['/f/a.jpg'], { assertLive, signal: controller.signal });
        call.catch(() => {});
        await new Promise((r) => setTimeout(r, 0));
        controller.abort();
        expect(await settledWithin(call, 100)).toBe('settled');
        await expect(call).rejects.toThrow('Sorting cancelled by user');
        expect(pool.hashFiles).not.toHaveBeenCalled();
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(h.mod._reportHashCanaryFailure).not.toHaveBeenCalled();
    });

    // Round 2, held back: a progress call that threw left the result's own save unawaited.
    it('a progress call that throws still awaits the save its result started', async () => {
        const results = Array.from({ length: 5 }, (_, i) => ({ path: `/f/${i}.jpg`, hash: '0101', route: 'worker' }));
        await poolHarness(results);
        const unhandled = vi.fn();
        process.on('unhandledRejection', unhandled);
        try {
            const call = h.mod._hashThroughPool(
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
        const { pool } = await poolHarness(results);
        await h.mod._hashThroughPool(['/f/v.mp4'], { assertLive: () => {} });
        expect(pool.checkCanary).not.toHaveBeenCalled();
        expect(h.mod.perceptualHashes.get('/f/v.mp4')).toBe('0101');
    });
});
