// The run's hashing through its pool, the run's invalidation and the sort worker's stop on abort, on the module (v2 P1b
// plan Task 11; moved from tests/similarity-sort-glue.test.js: "the run hashes through the pool (PR 2 T5)",
// "_invalidateSimilarityRun", "runSortingWorker stops on abort (T3 fix round 1)"). Each case keeps its assertions.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fakeHashPool } from '../../hash-pool-harness.js';
import { runHarness as makeRunHarness, similarityHarness, media, settledWithin, FakeWorker } from './harness.js';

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

const notices = () => h.viewer.showNotification.mock.calls;
const hashNote = () => h.lastPerf().phases.find((p) => p[0] === 'hash')[2];
const outcome = () => h.lastPerf().outcome;

describe('the run hashes through the pool (PR 2 T5)', () => {
    it("hashes the snapshot's unhashed paths through one pool, with the run's signal", async () => {
        await runHarness();
        h.mod.perceptualHashes = new Map([['/f/b', '0110']]);
        let signal = null;
        h.mod.computePerceptualHash.mockImplementationOnce(async () => {
            signal = h.mod._runController.signal; // captured during the call: the finally nulls it
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.hashPools).toHaveLength(1);
        const [pool] = h.mod.hashPools;
        expect(pool.hashFiles).toHaveBeenCalledOnce();
        expect(pool.hashFiles.mock.calls[0][0]).toEqual(['/f/a', '/f/c']);
        expect(signal).toBeInstanceOf(AbortSignal);
        expect(pool.hashFiles.mock.calls[0][1]).toEqual({ signal });
        expect(pool.hashFiles.mock.calls[0][1].signal).toBe(signal);
        // The canary is awaited first, on the fresh pool.
        expect(pool.checkCanary.mock.invocationCallOrder[0]).toBeLessThan(pool.hashFiles.mock.invocationCallOrder[0]);
        expect(outcome()).toBe('done');
    });

    it('makes no pool when every file is hashed', async () => {
        await runHarness();
        h.mod.perceptualHashes = new Map([
            ['/f/a', '0101'],
            ['/f/b', '0110'],
            ['/f/c', '1100'],
        ]);
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.hashPools).toHaveLength(0);
        expect(hashNote()).toBe('new 0, worker 0, fallback 0, skipped 0, pool 0');
        expect(outcome()).toBe('done');
    });

    it('counts worker and fallback hashes in the perf note', async () => {
        await runHarness();
        const routes = { '/f/a': 'worker', '/f/b': 'main', '/f/c': 'none' };
        h.mod._createHashPool = function () {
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
        await h.mod.handleSortBySimilarity(false);
        expect(hashNote()).toBe('new 2, worker 1, fallback 1, skipped 1, pool 3');
        expect([...h.mod.perceptualHashes.keys()]).toEqual(['/f/a', '/f/b']);
        expect(outcome()).toBe('done');
    });

    it('a failed canary is reported once, and the note says so', async () => {
        await runHarness();
        delete h.mod._reportHashCanaryFailure; // the real one
        h.mod._createHashPool = function () {
            // A failed canary sets the real pool's mainOnly, so every file then goes to the main lane.
            const pool = fakeHashPool((p) => this.computePerceptualHash(p), {
                route: 'main',
                canary: { ok: false, detail: 'pixels differ' },
            });
            this.hashPools.push(pool);
            return pool;
        };
        await h.mod.handleSortBySimilarity(false);
        const warning = '⚠️ Background hashing check failed — hashing on the main thread';
        expect(notices().filter((c) => c[0] === warning)).toEqual([[warning, 'warning', { sticky: false }]]);
        // The session log, through host.log.warn: warn level, under the module's source.
        expect(h.api.logError).toHaveBeenCalledOnce();
        expect(h.api.logError).toHaveBeenCalledWith({
            level: 'warn',
            source: 'module:similarity',
            message: 'Hash canary failed: pixels differ',
        });
        expect(hashNote()).toBe('new 3, worker 0, fallback 3, skipped 0, pool 3, canary failed');
        expect(outcome()).toBe('done');
    });

    it('a run made stale during the canary check shows nothing and terminates its pool', async () => {
        await runHarness();
        h.mod._createHashPool = function () {
            const pool = fakeHashPool((p) => this.computePerceptualHash(p));
            pool.checkCanary = vi.fn(async () => {
                h.mod._similarityRunGen++; // a folder switch during the check
                return { ok: false, detail: 'x' };
            });
            this.hashPools.push(pool);
            return pool;
        };
        await h.mod.handleSortBySimilarity(false);
        const [pool] = h.mod.hashPools;
        expect(pool.hashFiles).not.toHaveBeenCalled();
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(h.mod._reportHashCanaryFailure).not.toHaveBeenCalled();
        expect(h.mod.perceptualHashes.size).toBe(0);
        for (const m of ['saveHashCache', 'saveSortCache', 'runSortingWorker']) {
            expect(h.mod[m], m).not.toHaveBeenCalled();
        }
        expect(h.groups.progress.clear).not.toHaveBeenCalled();
        expect(notices().filter((c) => /cancelled|Error|⚠️/.test(c[0]))).toEqual([]);
        expect(outcome()).toBe('stale');
    });

    it.each([
        ['done', () => {}],
        [
            'cancelled',
            () => {
                h.mod.computePerceptualHash.mockImplementationOnce(async () => {
                    h.mod._runController.abort();
                    return '0101';
                });
            },
        ],
        [
            'failed',
            () => {
                h.mod.computePerceptualHash.mockImplementation(async () => {
                    throw new Error('decode failed');
                });
            },
        ],
        [
            'stale',
            () => {
                h.mod.computePerceptualHash.mockImplementationOnce(async () => {
                    h.mod._similarityRunGen++;
                    return '0101';
                });
            },
        ],
    ])('the pool is terminated on every ending: %s', async (ending, arrange) => {
        await runHarness();
        arrange();
        await h.mod.handleSortBySimilarity(false);
        expect(outcome()).toBe(ending);
        expect(h.mod.hashPools).toHaveLength(1);
        expect(h.mod.hashPools[0].terminate).toHaveBeenCalledOnce();
    });

    // Closes PR 1's deferred note: a Cancel during a periodic save left newSinceSave at 1,000, so the catch saved the
    // same hashes a second time.
    it('a Cancel during a periodic save does not save the same hashes twice', async () => {
        const many = Array.from({ length: 1001 }, (_, i) => `f${i}`);
        await runHarness({ files: media(...many) });
        h.mod.saveHashCache = vi.fn(async () => {
            h.mod._runController.abort(); // the Cancel press, during the 1,000th result's save
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.saveHashCache).toHaveBeenCalledOnce();
        expect(h.mod.perceptualHashes.size).toBe(1000);
        expect(outcome()).toBe('cancelled');
    });

    // R-F3: the end-of-phase save had the same hole as the periodic one.
    it('a Cancel during the end-of-phase save does not save the same hashes twice', async () => {
        await runHarness();
        h.mod.saveHashCache = vi.fn(async () => {
            h.mod._runController.abort(); // the Cancel press, during the save of a, b and c
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.perceptualHashes.size).toBe(3);
        expect(h.mod.saveHashCache).toHaveBeenCalledOnce();
        expect(h.mod.runSortingWorker).not.toHaveBeenCalled();
        expect(outcome()).toBe('cancelled');
    });

    // Fix round 1 (R-T5a): the real pool ends its iteration on an abort and yields nothing more, so a Cancel or a
    // folder switch while the run awaits the next result reaches only the check after the loop. The last file's hash
    // is the one in flight, so the two before it are stored and the end-save would run without that check.
    it('a Cancel while the run waits for the next result saves once and ends cancelled', async () => {
        await runHarness();
        h.mod.computePerceptualHash.mockImplementation(async (p) => {
            if (p === '/f/c') {
                h.mod._runController.abort(); // the Cancel press, while c is in flight
            }
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        const [pool] = h.mod.hashPools;
        expect([...h.mod.perceptualHashes.keys()]).toEqual(['/f/a', '/f/b']); // c's result was never yielded
        expect(h.mod.saveHashCache).toHaveBeenCalledOnce();
        expect(h.mod.runSortingWorker).not.toHaveBeenCalled();
        expect(h.mod.saveSortCache).not.toHaveBeenCalled();
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(h.viewer.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info', { sticky: false });
        expect(outcome()).toBe('cancelled');
    });

    it('a folder switch while the run waits for the next result writes nothing and ends stale', async () => {
        await runHarness();
        h.mod.computePerceptualHash.mockImplementation(async (p) => {
            if (p === '/f/c') {
                // loadFolder while c is in flight: the gen moves and the computing run's signal aborts.
                h.mod._invalidateSimilarityRun();
            }
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        const [pool] = h.mod.hashPools;
        expect(h.viewer.sorting.controller).toBeNull();
        expect(h.mod.saveHashCache).not.toHaveBeenCalled();
        expect(h.mod.saveSortCache).not.toHaveBeenCalled();
        expect(h.mod.runSortingWorker).not.toHaveBeenCalled();
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(notices().filter((c) => /cancelled|Error|⚠️/.test(c[0]))).toEqual([]);
        expect(outcome()).toBe('stale');
    });

    it('the confirm over 1,000 files says the work runs in the background', async () => {
        const many = Array.from({ length: 1001 }, (_, i) => `f${i}`);
        await runHarness({ files: media(...many) });
        h.groups.ui.confirm.mockReturnValue(false);
        await h.mod.handleSortBySimilarity(false);
        expect(h.groups.ui.confirm).toHaveBeenCalledWith(
            'Sorting 1001 files may take several minutes.\n\n' +
                'Hashing runs in the background, so you can keep using the app while it works.\n\n' +
                'Hash data will be cached at:\n/f\\.hash_cache.json\n\n' +
                'Continue?'
        );
        expect(h.mod.hashPools).toHaveLength(0);
    });
});

describe('_invalidateSimilarityRun', () => {
    it('bumps the gen; while a run computes, also aborts it and clears its card', async () => {
        h = await similarityHarness({ files: media('a', 'b') });
        h.mod._similarityRunGen = 3;
        const gen3 = h.mod._similarityGenAbort.signal;
        // No similarity run computes: another owner's (an AI sort's) controller is left alone.
        const aiSort = new AbortController();
        h.viewer.sorting.begin('ai-sort', aiSort);
        h.mod._invalidateSimilarityRun();
        expect(h.mod._similarityRunGen).toBe(4);
        expect(gen3.aborted).toBe(true); // PR #87 review #10: the old gen's placements stop
        expect(h.mod._similarityGenAbort.signal.aborted).toBe(false);
        expect(aiSort.signal.aborted).toBe(false);
        expect(h.groups.progress.clear).not.toHaveBeenCalled();
        h.viewer.sorting.end(aiSort);

        const run = { controller: new AbortController() };
        h.mod._beginSimilarityRunState(run);
        h.mod._invalidateSimilarityRun();
        expect(h.mod._similarityRunGen).toBe(5);
        expect(run.controller.signal.aborted).toBe(true);
        expect(h.groups.progress.clear).toHaveBeenCalledOnce();
    });
});

// Fix round 1 (T3 review): the worker's sort loops are synchronous, so an abort flag in the worker would be read
// only after a loop ends. runSortingWorker itself stops on abort, posting no abort message: terminate, reject at
// once, ignore late messages.
describe('runSortingWorker stops on abort (T3 fix round 1)', () => {
    let savedWorker;
    beforeEach(async () => {
        savedWorker = globalThis.Worker;
        globalThis.Worker = FakeWorker;
        FakeWorker.instances = [];
        h = await similarityHarness({ files: media('a', 'b') });
    });
    afterEach(() => {
        globalThis.Worker = savedWorker;
    });

    const progress = { data: { type: 'progress', message: 'Sorting…', current: 1, total: 3 } };

    it('an abort mid-sort terminates the worker, rejects at once and ignores a later progress message', async () => {
        h.mod._runController = new AbortController();
        const sorting = h.mod.runSortingWorker({ algorithm: 'vptree' });
        const [worker] = FakeWorker.instances;
        worker.onmessage(progress);
        expect(h.groups.progress.update).toHaveBeenCalledOnce();

        h.mod._runController.abort();
        expect(await settledWithin(sorting, 50)).toBe('settled');
        await expect(sorting).rejects.toThrow('Sorting cancelled by user');
        expect(worker.terminated).toBe(true);
        expect(h.mod.sortingWorker).toBeNull();

        worker.onmessage(progress);
        expect(h.groups.progress.update).toHaveBeenCalledOnce();
    });

    it('rejects without starting a worker when the controller is already aborted', async () => {
        const controller = new AbortController();
        controller.abort();
        h.mod._runController = controller;
        const sorting = h.mod.runSortingWorker({ algorithm: 'vptree' });
        expect(await settledWithin(sorting, 50)).toBe('settled');
        await expect(sorting).rejects.toThrow('Sorting cancelled by user');
        expect(FakeWorker.instances).toHaveLength(0);
    });

    it('leaves the worker of a newer call in place when an older call is aborted', async () => {
        const controller = new AbortController();
        h.mod._runController = controller;
        const sorting = h.mod.runSortingWorker({ algorithm: 'vptree' });
        const newer = new FakeWorker('sorting-worker.js');
        h.mod.sortingWorker = newer;
        controller.abort();
        await expect(sorting).rejects.toThrow('Sorting cancelled by user');
        expect(h.mod.sortingWorker).toBe(newer);
    });

    it('without a controller it still resolves on complete', async () => {
        h.mod._runController = null;
        const sorting = h.mod.runSortingWorker({ algorithm: 'vptree' });
        FakeWorker.instances[0].onmessage({ data: { type: 'complete', sortedPaths: ['/f/b', '/f/a'] } });
        await expect(sorting).resolves.toEqual(['/f/b', '/f/a']);
        expect(h.mod.sortingWorker).toBeNull();
    });
});
