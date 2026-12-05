// The similarity run (spec § 6–7, T3), on the module (v2 P1b plan Task 11; moved from tests/similarity-sort-glue.test.js,
// "the run"): it works on a snapshot taken at the press, saves hashes as it goes, restores nothing on cancel or
// failure, and writes nothing once stale. Each case keeps its assertions; the old mock `this` became the harness's
// viewer (the list, the cursor, the sort run) and the module's own members.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fakeHashPool } from '../../hash-pool-harness.js';
import { similarityHarness, media, settledWithin, FakeWorker } from './harness.js';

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

/**
 * Three images a, b, c in /f, past every guard, with the run's collaborators stubbed on the module. The run's end is
 * stubbed too (T4): with the real apply function the placement would hash files restored mid-run.
 */
async function runHarness({ files = media('a', 'b', 'c'), settings = {}, viewer = {} } = {}) {
    h = await similarityHarness({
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
    // G2 PR 2 T5: the run hashes through a pool. The fake hashes through the module's own computePerceptualHash,
    // serially and in path order, so every mock of it keeps its meaning. Each pool made is recorded.
    m.hashPools = [];
    m._createHashPool = () => {
        const pool = fakeHashPool((p) => m.computePerceptualHash(p));
        m.hashPools.push(pool);
        return pool;
    };
    return h;
}

const notices = () => h.viewer.showNotification.mock.calls;
const outcome = () => h.lastPerf().outcome;

describe('the run (spec § 6–7, T3)', () => {
    // Mid-run, during the first hash: b is moved out of the live list and d is restored into it.
    const moveBRestoreD = (v) => async () => {
        v.mediaFiles.splice(1, 1);
        v.mediaFiles.push(...media('d'));
        return '0101';
    };

    it('captures the algorithm and K at the press: a change mid-run sorts and saves with the captured ones', async () => {
        await runHarness();
        h.mod.computePerceptualHash.mockImplementationOnce(async () => {
            h.mod.sortAlgorithm = 'mst';
            h.storage.setItem('sortKValue', '7');
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.runSortingWorker).toHaveBeenCalledWith(
            expect.objectContaining({ algorithm: 'vptree', maxComparisons: 50 })
        );
        expect(h.mod.saveSortCache.mock.calls[0][0]).toBe('vptree');
    });

    it('hashes the snapshot taken at the press, not the live list', async () => {
        await runHarness();
        h.mod.computePerceptualHash.mockImplementationOnce(moveBRestoreD(h.viewer));
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.computePerceptualHash.mock.calls.map((c) => c[0])).toEqual(['/f/a', '/f/b', '/f/c']);
        expect(h.mod.runSortingWorker.mock.calls[0][0].mediaFiles).toEqual([
            { path: '/f/a' },
            { path: '/f/b' },
            { path: '/f/c' },
        ]);
    });

    it('Cancel leaves the list as it is and saves the hashes computed so far', async () => {
        await runHarness();
        const listBefore = h.viewer.mediaFiles;
        h.mod.computePerceptualHash
            .mockImplementationOnce(async () => '0101')
            .mockImplementationOnce(async () => {
                h.mod._runController.abort();
                return '0101';
            });
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.mediaFiles).toBe(listBefore);
        expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
        expect(h.viewer._orderGeneration).toBe(0);
        expect(h.mod.saveHashCache).toHaveBeenCalledWith(h.visit);
        expect(h.visit.folder).toBe('/f');
        expect(h.mod.saveSortCache).not.toHaveBeenCalled();
        expect(h.mod.perceptualHashes.has('/f/b')).toBe(false); // the in-flight result is dropped
        expect(h.viewer.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info', { sticky: false });
        expect(outcome()).toBe('cancelled');
        expect([h.mod.isComputingHashes, h.viewer.sorting.controller]).toEqual([false, null]);
    });

    it('a failure leaves the list as it is, saves the hashes and reports the error', async () => {
        await runHarness();
        const listBefore = h.viewer.mediaFiles;
        h.mod.computePerceptualHash.mockImplementation(async (p) => {
            if (p !== '/f/a') {
                throw new Error('decode failed');
            }
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.mediaFiles).toBe(listBefore);
        expect(h.mod.saveHashCache).toHaveBeenCalledWith(h.visit);
        expect(h.viewer.showNotification).toHaveBeenCalledWith(
            '❌ Error: Only 1 files have valid hashes. Need at least 2 to sort.',
            'error',
            { sticky: false }
        );
        expect(outcome()).toBe('failed');
    });

    it.each([
        // A folder load: its visit ends (the module clears its hashes) and the new folder's begins.
        ['another folder opened', () => (h.mod._similarityRunGen++, h.host.beginVisit('/g'))],
        ['the same folder reopened', () => h.mod._similarityRunGen++],
    ])('a run made stale (%s) writes nothing', async (_label, switchFolder) => {
        await runHarness();
        const newList = media('x', 'y');
        h.mod.computePerceptualHash.mockImplementationOnce(async () => {
            switchFolder();
            h.viewer.mediaFiles = newList;
            h.mod.perceptualHashes = new Map();
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.mediaFiles).toBe(newList);
        expect(h.mod.perceptualHashes.size).toBe(0);
        for (const m of ['saveHashCache', 'saveSortCache', 'runSortingWorker']) {
            expect(h.mod[m], m).not.toHaveBeenCalled();
        }
        expect(h.groups.progress.clear).not.toHaveBeenCalled();
        expect(notices().filter((c) => /cancelled|Error/.test(c[0]))).toEqual([]);
        expect(outcome()).toBe('stale');
        expect([h.mod.isComputingHashes, h.viewer.sorting.controller]).toEqual([false, null]);
    });

    it('saves every 1,000 new hashes and once at the end', async () => {
        const many = Array.from({ length: 2500 }, (_, i) => `f${i}`);
        await runHarness({ files: media(...many) });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.saveHashCache).toHaveBeenCalledTimes(3);
    });

    // PR #85 #19: the 60 s rule. Each hash takes 1 s, so with fewer than 1,000 new hashes isHashSaveDue fires when
    // 60 s have passed since the run's start or its last save: after hashes 60, 120 and 180 (each save resets
    // lastSaveAt to Date.now()), then the end save writes the last 20.
    it('saves every 60 s while it hashes, and once at the end', async () => {
        const many = Array.from({ length: 200 }, (_, i) => `f${i}`);
        await runHarness({ files: media(...many) });
        vi.useFakeTimers();
        try {
            vi.setSystemTime(new Date('2026-10-20T00:00:00Z'));
            h.mod.computePerceptualHash.mockImplementation(async () => {
                vi.setSystemTime(Date.now() + 1000);
                return '0101';
            });
            await h.mod.handleSortBySimilarity(false);
            expect(h.mod.computePerceptualHash).toHaveBeenCalledTimes(200);
            expect(h.mod.saveHashCache).toHaveBeenCalledTimes(4);
        } finally {
            vi.useRealTimers();
        }
    });

    // PR #85 #18: a read-only folder failed every periodic save, and each failure posted its own warning.
    it('a run whose every hash-cache write fails warns once', async () => {
        const many = Array.from({ length: 2500 }, (_, i) => `f${i}`);
        await runHarness({ files: media(...many) });
        delete h.mod.saveHashCache; // the real one, over the module's folder file
        h.store.write.mockImplementation(async () => ({ success: false, error: 'EROFS' }));
        await h.mod.handleSortBySimilarity(false);
        const hashWrites = h.store.write.mock.calls.filter((c) => c[2] === '.hash_cache.json');
        expect(hashWrites).toHaveLength(3); // 1,000, 2,000 and the end save
        const warnings = notices().filter((c) => c[0] === '⚠️ Failed to save hash cache');
        expect(warnings).toEqual([['⚠️ Failed to save hash cache', 'warning', { sticky: false }]]);
        expect(outcome()).toBe('done');
    });

    // Spec § 6.4: a stale run shows nothing, its one failed-save warning included.
    it('a save that fails after the run went stale posts no warning', async () => {
        await runHarness();
        h.mod.saveHashCache = vi.fn(async () => {
            h.mod._similarityRunGen++; // a folder switch during the failing save
            return false;
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.saveHashCache).toHaveBeenCalledOnce();
        expect(notices().filter((c) => c[0] === '⚠️ Failed to save hash cache')).toEqual([]);
        expect(outcome()).toBe('stale');
    });

    it('skips the end save when nothing new was hashed', async () => {
        await runHarness();
        h.mod.perceptualHashes = new Map([
            ['/f/a', '0101'],
            ['/f/b', '0110'],
            ['/f/c', '1100'],
        ]);
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.saveHashCache).not.toHaveBeenCalled();
        expect(h.mod.runSortingWorker).toHaveBeenCalledOnce();
    });

    async function clipHarness() {
        const vec = () => new Float32Array([1, 0]);
        await runHarness({
            settings: { sortAlgorithm: 'clip' },
            viewer: { currentIndex: 1, clipCache: new Map(['a', 'b', 'c', 'd'].map((n) => [`/f/${n}`, vec()])) },
        });
        h.groups.features.needsExtraction.mockReturnValue(true);
        return h;
    }

    it('a CLIP run sorts the snapshot from the captured start file', async () => {
        await clipHarness();
        // d is restored into the live list while the run waits on the extraction.
        h.groups.features.extract.mockImplementation(async () => {
            h.viewer.mediaFiles = [...h.viewer.mediaFiles, ...media('d')];
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.runSortingWorker).toHaveBeenCalledWith(
            expect.objectContaining({ algorithm: 'clip', currentIndex: 1 })
        );
        expect(Object.keys(h.mod.runSortingWorker.mock.calls[0][0].clipVectors)).toEqual(['/f/a', '/f/b', '/f/c']);
    });

    it.each(['cancelled', 'stale'])('a CLIP run %s during its extraction wait writes nothing', async (how) => {
        await clipHarness();
        const listBefore = h.viewer.mediaFiles;
        h.groups.features.extract.mockImplementation(async () => {
            if (how === 'cancelled') {
                h.mod._runController.abort();
            } else {
                h.mod._similarityRunGen++;
            }
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.runSortingWorker).not.toHaveBeenCalled();
        expect(h.viewer.mediaFiles).toBe(listBefore);
        expect(h.mod.saveHashCache).not.toHaveBeenCalled();
        expect(outcome()).toBe(how);
    });

    // R-F3b: the run's Cancel reaches core's extraction, which runs for minutes on a folder without vectors: the run
    // hands it its own controller's signal. (What the extraction does with it is core's: the renderer's tests.)
    it("the CLIP branch's extraction gets the run's own signal (R-F3b)", async () => {
        await clipHarness();
        let signal;
        h.groups.features.extract.mockImplementation(async (options) => {
            signal = options.signal;
            h.mod._runController.abort(); // the Sort button's Cancel press, during the extraction
        });
        await h.mod.handleSortBySimilarity(false);
        expect(signal).toBeInstanceOf(AbortSignal);
        expect(signal.aborted).toBe(true);
        expect(h.mod.runSortingWorker).not.toHaveBeenCalled();
        expect(h.viewer.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info', { sticky: false });
        expect(outcome()).toBe('cancelled');
    });

    // Fix round 1: sorting-worker.js's loops are synchronous and keep posting progress until they end, so the
    // module posts no abort and terminates the worker instead. A run made stale while the worker sorts must end at
    // once, silently.
    it('a run made stale while the worker sorts ends at once and writes nothing more', async () => {
        const savedWorker = globalThis.Worker;
        globalThis.Worker = FakeWorker;
        FakeWorker.instances = [];
        try {
            await runHarness();
            delete h.mod.runSortingWorker; // the real one
            const done = h.mod.handleSortBySimilarity(false);
            await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(1));
            const [worker] = FakeWorker.instances;
            expect(worker.url).toMatch(/\/modules\/similarity\/workers\/sorting-worker\.js$/);

            // loadFolder for another folder: its will-change signal invalidates the run while the worker still sorts.
            h.mod._invalidateSimilarityRun();
            const progressCalls = h.groups.progress.update.mock.calls.length;
            const hashSaves = h.mod.saveHashCache.mock.calls.length;
            worker.onmessage?.({ data: { type: 'progress', message: 'Sorting…', current: 1, total: 3 } });

            expect(await settledWithin(done, 50)).toBe('settled');
            expect(worker.terminated).toBe(true);
            expect(h.groups.progress.update.mock.calls.length).toBe(progressCalls);
            expect(h.groups.progress.clear).toHaveBeenCalledOnce(); // the invalidate's own clear
            expect(h.mod.saveHashCache.mock.calls.length).toBe(hashSaves);
            expect(h.mod.saveSortCache).not.toHaveBeenCalled();
            expect(notices().filter((c) => /cancelled|Error/.test(c[0]))).toEqual([]);
            expect([h.mod.isComputingHashes, h.viewer.sorting.controller]).toEqual([false, null]);
            expect(outcome()).toBe('stale');
        } finally {
            globalThis.Worker = savedWorker;
        }
    });

    it('writes one perf record per run', async () => {
        await runHarness();
        await h.mod.handleSortBySimilarity(false);
        const perf = h.lastPerf();
        expect(h.groups.sorting.logRun).toHaveBeenCalledOnce();
        expect(perf).toMatchObject({ label: 'Similarity sort', outcome: 'done', files: 3 });
        expect(perf.phases.map((p) => p[0])).toEqual(['load', 'hash', 'save', 'sort', 'apply']);
        expect(perf.phases[1][2]).toBe('new 3, worker 3, fallback 0, skipped 0, pool 3');
        // Core formats it: the text the timing harness reads (D7).
        expect(h.perfLines()[0]).toMatch(/^Similarity sort: outcome=done total=\d+ms \| load=\d+ms \| hash=\d+ms/);
    });
});
