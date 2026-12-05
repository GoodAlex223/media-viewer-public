// How a similarity run ends (spec § 8, D3, my calls 2–3, A4, A7, A9; T4) on the module (v2 P1b plan Task 11; moved from
// tests/similarity-sort-glue.test.js, "how a run ends"): one apply function, or the sticky Show. Each case keeps its
// assertions; the run's folder is its visit, and a notice the module posts carries the host's { sticky: false }.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runHarness as makeRunHarness, media } from './harness.js';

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
const notices = () => h.viewer.showNotification.mock.calls;
const outcome = () => h.lastPerf().outcome;
const cacheHit = () => vi.fn(async () => ({ algorithm: 'vptree', sortedPaths: ['c', 'a'], timestamp: 1 }));

/** The real apply, past its guards, with a stub placement that reverses the live list. */
function realApply() {
    delete h.mod._applySimilarityOrder;
    h.mod.applyCachedSortOrder = vi.fn(async () => ({
        order: [...h.viewer.mediaFiles].reverse(),
        stats: { cached: 3, added: 0, removed: 0 },
    }));
}

describe('how a run ends (my call 3)', () => {
    it('a computed run applies directly when the user did nothing', async () => {
        await runHarness();
        const seq = [];
        let signalIsRuns = null;
        h.mod._applySimilarityOrder.mockImplementation(async (_entry, signal) => {
            signalIsRuns = signal instanceof AbortSignal && signal === h.mod._runController?.signal;
            seq.push('apply');
            return { applied: true, stats: { cached: 3, added: 0, removed: 0 }, committedPaths: [] };
        });
        h.groups.progress.clear = vi.fn(() => seq.push('clear'));
        // #22: the entry's names come from the snapshot's file.name, never from the host's path.basename.
        const basename = vi.spyOn(h.groups.path, 'basename');
        await h.mod.handleSortBySimilarity(false);
        expect(basename).not.toHaveBeenCalled();
        // #22: entry.startFile was never read; saveSortCache stores the start file from run.startPath.
        expect(h.mod._applySimilarityOrder.mock.calls[0][0]).not.toHaveProperty('startFile');
        expect(h.mod.saveSortCache).toHaveBeenCalledWith('vptree', ['/f/c', '/f/b', '/f/a'], '/f/a', h.visit);
        expect(h.mod._applySimilarityOrder).toHaveBeenCalledWith(
            expect.objectContaining({
                algorithm: 'vptree',
                sortedPaths: ['c', 'b', 'a'],
                gen: h.mod._similarityRunGen,
                visit: h.visit,
            }),
            expect.any(AbortSignal),
            // #3: the run's mark, checked again at the commit
            expect.objectContaining({ currentPath: '/f/a', currentIndex: 0, historyLength: 0 }),
            // PR #87 review #11: its placement hashes through the run's own hooks
            { stats: expect.objectContaining({ worker: 3 }), onResult: expect.any(Function) }
        );
        expect(h.mod._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(h.viewer.showNotification).toHaveBeenCalledWith(
            '✅ Sorted 3 files with VP-Tree (fastest)!',
            'success',
            NOTIFY
        );
        expect(outcome()).toBe('done');
        // P1: the card is cleared after the apply (whose placement may re-create it), never before.
        expect(seq).toEqual(['apply', 'clear']);
        expect(signalIsRuns).toBe(true); // R-T4b: the run passes its own controller's signal
    });

    // R-T4b: the run's own signal is checked after the render-idle wait, so a Cancel pressed during it commits
    // nothing.
    it('a Cancel during the render-idle wait commits nothing and ends the run cancelled', async () => {
        await runHarness();
        realApply();
        h.viewer._waitForRenderIdle = vi.fn(async () => {
            h.mod._runController.abort(); // the Sort button's Cancel press
            return true;
        });
        const listBefore = h.viewer.mediaFiles;
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer._waitForRenderIdle).toHaveBeenCalledOnce();
        expect(h.viewer.mediaFiles).toBe(listBefore);
        expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
        expect(h.viewer.isSortedBySimilarity).toBe(false);
        expect(h.viewer.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info', NOTIFY);
        expect(outcome()).toBe('cancelled');
    });

    it.each([
        ['navigated', (v) => (v.currentIndex = 1)],
        ['rated a file', (v) => v.moveHistory.push({})],
        ['switched to compare', (v) => (v.isCompareMode = true)],
    ])('a computed run offers Show when the user %s during it', async (_l, act) => {
        await runHarness();
        const listBefore = h.viewer.mediaFiles;
        h.mod.computePerceptualHash.mockImplementationOnce(async () => {
            act(h.viewer);
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod._offerSimilarityOrder).toHaveBeenCalledOnce();
        expect(h.mod._offerSimilarityOrder.mock.calls[0][0]).toMatchObject({
            sortedPaths: ['c', 'b', 'a'],
            doneMessage: '✅ Sorted 3 files with VP-Tree (fastest)!',
        });
        expect(h.mod._applySimilarityOrder).not.toHaveBeenCalled();
        expect(h.viewer.mediaFiles).toBe(listBefore);
        expect(outcome()).toBe('offered');
        expect(h.groups.progress.clear).toHaveBeenCalledOnce();
    });

    it('a busy direct apply falls back to Show', async () => {
        await runHarness();
        h.mod._applySimilarityOrder.mockResolvedValue({ applied: false, reason: 'busy' });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod._offerSimilarityOrder).toHaveBeenCalledWith(h.mod._applySimilarityOrder.mock.calls[0][0]);
        expect(notices().filter((c) => /✅/.test(c[0]))).toEqual([]);
        expect(outcome()).toBe('offered');
    });

    // M5: `done` means applied (spec A2); a run that ends with nothing applied or offered is `declined`.
    it.each([
        ['a direct apply', 'empty'],
        ['a direct apply', 'tournament'],
        ['a cache-hit apply', 'empty'],
        ['a cache-hit apply', 'tournament'],
    ])('%s declined (%s) ends declined with nothing written', async (route, reason) => {
        await runHarness();
        if (route === 'a cache-hit apply') {
            h.mod.loadSortCache = cacheHit();
        }
        h.mod._applySimilarityOrder.mockResolvedValue({ applied: false, reason });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(notices().filter((c) => /✅|❌/.test(c[0]))).toEqual([]);
        expect(h.viewer.showMedia).not.toHaveBeenCalled();
        expect(outcome()).toBe('declined');
    });

    // F1 (Review Focus #1 at the run level): moving every file away is itself a user action, so the run used to
    // offer a sticky Show over the empty screen, or fail with "Only N files have valid hashes" once the moves
    // purged the hashes. Either way the run now ends quietly.
    const quietEnd = () => {
        expect(h.mod._applySimilarityOrder).not.toHaveBeenCalled();
        expect(h.mod._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(notices().filter((c) => /✅|❌/.test(c[0]))).toEqual([]);
        expect(h.groups.progress.clear).toHaveBeenCalled();
        expect(outcome()).toBe('declined');
        expect([h.mod.isComputingHashes, h.viewer.sorting.controller]).toEqual([false, null]);
    };

    it('a list emptied during the graph build ends quietly (F1)', async () => {
        await runHarness();
        h.mod.runSortingWorker.mockImplementationOnce(async ({ mediaFiles }) => {
            h.viewer.mediaFiles.splice(0); // every file moved away (removeFileFromList splices)
            h.viewer.moveHistory.push({}, {}, {});
            return mediaFiles.map((f) => f.path).reverse();
        });
        await h.mod.handleSortBySimilarity(false);
        quietEnd();
    });

    it('a list emptied during hashing ends quietly and keeps what it hashed (F1)', async () => {
        await runHarness();
        h.mod.computePerceptualHash.mockImplementation(async (p) => {
            if (p === '/f/c') {
                // While c is hashed, every file is moved away: each removal purges its hash (onFileRemoved).
                for (const f of h.viewer.mediaFiles.splice(0)) {
                    h.mod.perceptualHashes.delete(f.path);
                    h.viewer.moveHistory.push({});
                }
            }
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        quietEnd();
        expect(h.mod.runSortingWorker).not.toHaveBeenCalled();
        expect(h.mod.saveHashCache).toHaveBeenCalledWith(h.visit); // as Cancel does
    });

    // M6: the apply no longer renders. The run renders after its finally (run released, label set), so a click on
    // "Restore Order" is never swallowed by the run's Cancel branch.
    it('a run that applied renders after its run is released and its label is set', async () => {
        await runHarness();
        h.mod._applySimilarityOrder.mockImplementation(async () => {
            h.viewer.isSortedBySimilarity = true; // the commit's flag
            return { applied: true, stats: { cached: 3, added: 0, removed: 0 }, committedPaths: [] };
        });
        const atRender = [];
        h.viewer.showMedia = vi.fn(async () => {
            atRender.push([h.mod.isComputingHashes, h.viewer.sorting.controller, h.mod.controls.label.textContent]);
        });
        await h.mod.handleSortBySimilarity(false);
        expect(atRender).toEqual([[false, null, 'Restore Order']]);
        expect(h.groups.sorting.logRun).toHaveBeenCalledOnce();
    });

    it('a render failure after the run applied is a warning, not an error', async () => {
        await runHarness();
        h.viewer.showMedia = vi.fn(async () => {
            throw new Error('decode');
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.showMedia).toHaveBeenCalledOnce();
        expect(h.viewer.showNotification).toHaveBeenCalledWith(
            '⚠️ Sorted successfully but failed to load media',
            'warning',
            NOTIFY
        );
        expect(outcome()).toBe('done');
    });

    it('a cache hit applies through the apply function with the captured algorithm', async () => {
        await runHarness();
        h.mod.loadSortCache = vi.fn(async () => ({ algorithm: 'mst', sortedPaths: ['c', 'b', 'a'], timestamp: 1 }));
        h.mod._applySimilarityOrder.mockResolvedValue({
            applied: true,
            stats: { cached: 3, added: 0, removed: 0 },
            committedPaths: ['/f/c', '/f/b', '/f/a'],
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.loadSortCache).toHaveBeenCalledWith('vptree', h.visit); // M4: the run's visit, named
        expect(h.mod._applySimilarityOrder.mock.calls[0][0]).toMatchObject({
            algorithm: 'vptree',
            gen: h.mod._similarityRunGen,
            visit: h.visit,
            sortedPaths: ['c', 'b', 'a'],
        });
        expect(h.viewer.showNotification).toHaveBeenCalledWith(
            '✅ Restored cached VP-Tree (fastest) order (3 cached) — cached just now',
            'success',
            NOTIFY
        );
        expect(h.mod.saveHashCache).not.toHaveBeenCalled();
        expect(h.mod.saveSortCache).not.toHaveBeenCalled();
        expect(h.mod.computePerceptualHash).not.toHaveBeenCalled();
        expect(outcome()).toBe('done');
    });

    it('a cache hit with new files saves both caches from the committed order', async () => {
        await runHarness();
        h.mod.loadSortCache = cacheHit();
        const committedPaths = ['/f/c', '/f/b', '/f/a'];
        h.mod._applySimilarityOrder.mockResolvedValue({
            applied: true,
            stats: { cached: 2, added: 1, removed: 0 },
            committedPaths,
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.saveHashCache).toHaveBeenCalledWith(h.visit);
        expect(h.mod.saveSortCache).toHaveBeenCalledWith('vptree', committedPaths, '/f/c', h.visit);
    });

    // R-F6: the two saves await. Rendered after them, the screen would show the old file while the cursor points
    // at the new order's first file, and a rating key pressed meanwhile would move a file the user has not seen.
    it('a cache hit with new files renders the committed order before its saves, and only once', async () => {
        await runHarness();
        h.mod.loadSortCache = cacheHit();
        h.mod._applySimilarityOrder.mockResolvedValue({
            applied: true,
            stats: { cached: 2, added: 1, removed: 0 },
            committedPaths: ['/f/c', '/f/b', '/f/a'],
        });
        let renderedBeforeSave = null;
        h.mod.saveHashCache = vi.fn(async () => {
            renderedBeforeSave = h.viewer.showMedia.mock.calls.length > 0;
        });
        await h.mod.handleSortBySimilarity(false);
        expect(renderedBeforeSave).toBe(true);
        expect(h.viewer.showMedia).toHaveBeenCalledOnce();
        expect(outcome()).toBe('done');
    });

    it('a busy cache-hit apply falls back to Show', async () => {
        await runHarness();
        h.mod.loadSortCache = cacheHit();
        h.mod._applySimilarityOrder.mockResolvedValue({ applied: false, reason: 'busy' });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod._offerSimilarityOrder).toHaveBeenCalledWith(h.mod._applySimilarityOrder.mock.calls[0][0]);
        expect(h.mod.saveSortCache).not.toHaveBeenCalled();
        expect(outcome()).toBe('offered');
    });

    it('a cancel during the cache-hit placement leaves the list as it is', async () => {
        await runHarness();
        h.mod.loadSortCache = cacheHit();
        delete h.mod._applySimilarityOrder;
        h.mod.applyCachedSortOrder = vi.fn(async () => {
            h.mod._runController.abort();
            throw new Error('Sorting cancelled by user');
        });
        const listBefore = h.viewer.mediaFiles;
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.applyCachedSortOrder).toHaveBeenCalledOnce();
        expect(h.viewer.mediaFiles).toBe(listBefore);
        expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
        expect(h.mod.saveSortCache).not.toHaveBeenCalled();
        expect(h.viewer.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info', NOTIFY);
        expect(outcome()).toBe('cancelled');
    });

    // ---- PR #85 code review, fix wave (groups A and B) ----

    // #11: the hash branch ends quietly when every file was moved away; the CLIP branch failed instead.
    it('a CLIP list emptied during the extraction wait ends quietly (#11)', async () => {
        await runHarness({
            settings: { sortAlgorithm: 'clip' },
            viewer: { clipCache: new Map(['a', 'b', 'c'].map((n) => [`/f/${n}`, new Float32Array([1, 0])])) },
        });
        h.groups.features.needsExtraction.mockReturnValue(true);
        h.groups.features.extract.mockImplementation(async () => {
            // Every file moved away during the extraction: removeFileFromList purges each one's CLIP vector.
            for (const f of h.viewer.mediaFiles.splice(0)) {
                h.viewer.clipCache.delete(f.path);
                h.viewer.moveHistory.push({});
            }
        });
        await h.mod.handleSortBySimilarity(false);
        quietEnd();
        expect(h.mod.runSortingWorker).not.toHaveBeenCalled();
    });

    // #13: a folder switch during a render throws in the old folder; its warning must not land in the new one.
    it('a cache-hit render that throws after the run went stale posts no warning (#13, R-F6 site)', async () => {
        await runHarness();
        h.mod.loadSortCache = cacheHit();
        h.mod._applySimilarityOrder.mockResolvedValue({
            applied: true,
            stats: { cached: 2, added: 1, removed: 0 },
            committedPaths: ['/f/c', '/f/b', '/f/a'],
        });
        h.viewer.showMedia = vi.fn(async () => {
            h.mod._similarityRunGen++; // loadFolder for another folder during showSingleMedia's cleanup wait
            throw new Error('cleanup wait');
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.showMedia).toHaveBeenCalledOnce();
        expect(notices().filter((c) => /⚠️/.test(c[0]))).toEqual([]);
        expect(outcome()).toBe('stale');
    });

    it('a post-finally render that throws after the run went stale posts no warning (#13)', async () => {
        await runHarness();
        h.viewer.showMedia = vi.fn(async () => {
            h.mod._similarityRunGen++;
            throw new Error('cleanup wait');
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.showMedia).toHaveBeenCalledOnce();
        expect(notices().filter((c) => /⚠️/.test(c[0]))).toEqual([]);
    });

    // #6: the placement hashed the files added since the order was saved; a declined apply used to drop them.
    it('a busy cache hit that placed new files saves its hashes, not the order, and offers Show (#6)', async () => {
        await runHarness();
        h.mod.loadSortCache = cacheHit();
        h.mod._applySimilarityOrder.mockResolvedValue({
            applied: false,
            reason: 'busy',
            stats: { cached: 2, added: 1, removed: 0 },
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.saveHashCache).toHaveBeenCalledWith(h.visit);
        expect(h.mod.saveSortCache).not.toHaveBeenCalled();
        expect(h.mod._offerSimilarityOrder).toHaveBeenCalledOnce();
        expect(outcome()).toBe('offered');
    });

    // #3: a far-behind cache hashes each new file while navigation stays live.
    it('a cache hit where the user navigates during the placement offers Show and saves the hashes (#3)', async () => {
        await runHarness();
        h.mod.loadSortCache = cacheHit();
        realApply();
        h.mod.applyCachedSortOrder = vi.fn(async () => {
            h.viewer.currentIndex = 1; // Next, while the placement hashes b
            return { order: [...h.viewer.mediaFiles].reverse(), stats: { cached: 2, added: 1, removed: 0 } };
        });
        const listBefore = h.viewer.mediaFiles;
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.mediaFiles).toBe(listBefore);
        expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
        expect(h.viewer.currentIndex).toBe(1);
        expect(h.mod._offerSimilarityOrder).toHaveBeenCalledOnce();
        expect(h.mod.saveHashCache).toHaveBeenCalledWith(h.visit);
        expect(h.mod.saveSortCache).not.toHaveBeenCalled();
        expect(outcome()).toBe('offered');
    });

    // Re-review: the run's handling of an 'empty' apply with the real apply — every file moved away during the
    // render wait (itself a user action) ends quietly: declined, no offer, nothing saved, no notice.
    it("a list emptied during the apply's wait ends declined with no offer, though the user acted", async () => {
        await runHarness();
        realApply();
        h.viewer._waitForRenderIdle = vi.fn(async () => {
            h.viewer.mediaFiles.splice(0);
            h.viewer.moveHistory.push({}, {}, {});
            return true;
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
        expect(h.mod.saveHashCache).toHaveBeenCalledTimes(1); // only the hash phase's own end save
        expect(notices().filter((c) => /✅|❌/.test(c[0]))).toEqual([]);
        expect(outcome()).toBe('declined');
    });

    it("a computing run where the user acts during the apply's wait offers Show (#3)", async () => {
        await runHarness();
        realApply();
        h.viewer._waitForRenderIdle = vi.fn(async () => {
            h.viewer.currentIndex = 2; // Next, while a render settles
            return true;
        });
        const listBefore = h.viewer.mediaFiles;
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.mediaFiles).toBe(listBefore);
        expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
        expect(h.mod._offerSimilarityOrder).toHaveBeenCalledOnce();
        expect(outcome()).toBe('offered');
    });

    // #2: after the capped wait gives up, the run must not commit under a render still running.
    it('a run whose render did not settle within the cap offers Show (#2)', async () => {
        await runHarness({ viewer: { _waitForRenderIdle: vi.fn(async () => false) } });
        realApply();
        const listBefore = h.viewer.mediaFiles;
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.mediaFiles).toBe(listBefore);
        expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
        expect(h.mod._offerSimilarityOrder).toHaveBeenCalledOnce();
        expect(outcome()).toBe('offered');
    });

    // #8: the press only aborts (A3), so a press the abort cannot act on was swallowed without a word.
    it('a press while the run unwinds from an abort says wait and aborts nothing more (#8)', async () => {
        await runHarness();
        const controller = new AbortController();
        controller.abort();
        const abortSpy = vi.spyOn(controller, 'abort');
        h.mod._runController = controller;
        await h.mod.handleSortBySimilarity(false);
        expect(notices()).toEqual([['Wait for the sort to finish', 'info', NOTIFY]]);
        expect(abortSpy).not.toHaveBeenCalled();
    });

    it("a press during the cache hit's post-commit render says wait; the run still ends done with its saves (#8)", async () => {
        await runHarness();
        h.mod.loadSortCache = cacheHit();
        h.mod._applySimilarityOrder.mockResolvedValue({
            applied: true,
            stats: { cached: 2, added: 1, removed: 0 },
            committedPaths: ['/f/c', '/f/b', '/f/a'],
        });
        let runSignal = null;
        h.viewer.showMedia = vi.fn(async () => {
            runSignal = h.mod._runController.signal;
            await h.mod.handleSortBySimilarity(false); // the Sort button, still reading "Cancel"
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.showNotification).toHaveBeenCalledWith('Wait for the sort to finish', 'info', NOTIFY);
        expect(runSignal.aborted).toBe(false);
        expect(h.mod.saveHashCache).toHaveBeenCalledWith(h.visit);
        expect(h.mod.saveSortCache).toHaveBeenCalledOnce();
        expect(outcome()).toBe('done');
        expect(h.mod._similarityRunCommitted).toBe(false); // cleared by the finally
    });

    // #4: a moved file's hash is dropped (onFileRemoved), and the undo gives it back (onFileRestored): the move site
    // stashes it, through the host's real file hooks, as the renderer's move and undo call them.
    it("a rate and its undo during the run keep the file's hash for the sort (#4)", async () => {
        await runHarness();
        h.mod.computePerceptualHash.mockImplementation(async (p) => {
            if (p === '/f/b') {
                // a is hashed. The user rates a and undoes it.
                const fileA = h.viewer.mediaFiles.find((f) => f.path === '/f/a');
                const stashes = h.host.collectStashes('/f/a'); // _captureUndoFields, before the removal
                h.viewer.mediaFiles.splice(0, 1);
                h.host.fileRemoved('/f/a'); // removeFileFromList
                h.viewer.mediaFiles.splice(0, 0, fileA);
                h.host.fileRestored('/f/a', stashes); // restoreFeatureCachesFromHistory
            }
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.perceptualHashes.get('/f/a')).toBe('0101');
        expect(Object.keys(h.mod.runSortingWorker.mock.calls[0][0].hashes)).toContain('/f/a');
        expect(outcome()).toBe('done');
    });

    it('a sort press that passes the refusals dismisses a pending offer; a refused one keeps it', async () => {
        await runHarness();
        const invalidate = vi.spyOn(h.mod, '_invalidateSimilarityRun');
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod._dismissSimilarityOffer).toHaveBeenCalledOnce();
        expect(invalidate).not.toHaveBeenCalled(); // a new run bumps the gen itself
        h.restore();

        // F2: Restore Order changes the order, so it invalidates (which dismisses the offer and makes an in-flight
        // Show stale).
        await runHarness({ viewer: { isSortedBySimilarity: true, originalMediaFiles: media('a', 'b', 'c') } });
        const restoreInvalidate = vi.spyOn(h.mod, '_invalidateSimilarityRun');
        await h.mod.handleSortBySimilarity(false);
        expect(restoreInvalidate).toHaveBeenCalledOnce();
        h.restore();

        await runHarness({ viewer: { _fileOpInFlight: true } });
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod._dismissSimilarityOffer).not.toHaveBeenCalled();
        h.restore();

        await runHarness({ files: media(...Array.from({ length: 1001 }, (_, i) => `f${i}`)) });
        h.groups.ui.confirm.mockReturnValue(false);
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod._dismissSimilarityOffer).not.toHaveBeenCalled();
    });

    it('Tournament entry and a folder switch dismiss the offer', async () => {
        // F2: Tournament entry invalidates, which dismisses the offer (and makes an in-flight Show stale).
        await runHarness();
        const invalidate = vi.spyOn(h.mod, '_invalidateSimilarityRun');
        h.viewer.order.restoreForTournament();
        expect(invalidate).toHaveBeenCalledOnce();

        // A folder switch's will-change signal, the real one.
        h.mod._dismissSimilarityOffer.mockClear();
        h.viewer.order.willChange('folder');
        expect(h.mod._dismissSimilarityOffer).toHaveBeenCalledOnce();
    });
});
