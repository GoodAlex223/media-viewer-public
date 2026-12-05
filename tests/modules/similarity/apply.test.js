// _applySimilarityOrder (spec § 8, A4) on the module (v2 P1b plan Task 11; moved from tests/similarity-sort-glue.test.js):
// it computes the order over the files listed now (the real placement), then commits through host.order.apply, which
// is core's OrderController.commit here, or declines and writes nothing. Each case keeps its assertions.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fakeHashPool } from '../../hash-pool-harness.js';
import { similarityHarness, media, names } from './harness.js';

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

/** Live [a, c, d, e] in /f; the real placement (applyCachedSortOrder + insertNewFilesInSortedOrder). */
async function applyHarness({ viewer = {}, hashes } = {}) {
    h = await similarityHarness({ files: media('a', 'c', 'd', 'e'), viewer: { currentIndex: 2, ...viewer } });
    const m = h.mod;
    m._similarityRunGen = 1;
    m.perceptualHashes =
        hashes ??
        new Map([
            ['/f/c', '1111'],
            ['/f/a', '0000'],
            ['/f/e', '0011'],
            ['/f/d', '0001'],
        ]);
    m.computePerceptualHash = vi.fn(async () => '0001');
    m._createHashPool = function () {
        return fakeHashPool((p) => this.computePerceptualHash(p));
    };
    return h;
}

// Without d's hash: the placement runs its loop, every check included.
const withoutD = () =>
    new Map([
        ['/f/c', '1111'],
        ['/f/a', '0000'],
        ['/f/e', '0011'],
    ]);

const sortEntry = (overrides = {}) => ({
    gen: 1,
    visit: h.visit,
    algorithm: 'vptree',
    sortedPaths: ['c', 'a', 'b', 'e'],
    doneMessage: '✅ Sorted 4 files with VP-Tree (fastest)!',
    ...overrides,
});

describe('_applySimilarityOrder (spec § 8, A4)', () => {
    it('drops files moved since, places files restored since by similarity, and lands on the start file', async () => {
        await applyHarness();
        const v = h.viewer;
        // M6: the caller renders and sets the label where its run is released, never the apply: under a run, the
        // label stays the run's.
        h.mod._beginSimilarityRunState({ controller: new AbortController() });
        const r = await h.mod._applySimilarityOrder(sortEntry());
        expect(v.mediaFiles.map((f) => f.name)).toEqual(['c', 'a', 'd', 'e']);
        expect(r).toMatchObject({ applied: true, committedPaths: ['/f/c', '/f/a', '/f/d', '/f/e'] });
        expect(r.stats).toEqual({ cached: 3, removed: 1, added: 1 });
        expect(v.currentIndex).toBe(0);
        expect(v._onOrderChanged).toHaveBeenCalledWith('other');
        expect(v.isSortedBySimilarity).toBe(true);
        expect(h.mod.controls.label.textContent).toBe('Cancel');
        expect(v.showMedia).not.toHaveBeenCalled();
    });

    it('computes, waits for an in-flight render, then commits', async () => {
        await applyHarness();
        const seq = [];
        const v = h.viewer;
        h.mod.applyCachedSortOrder = vi.fn(async () => {
            seq.push('compute');
            return { order: [...v.mediaFiles].reverse(), stats: { cached: 4, added: 0, removed: 0 } };
        });
        v._waitForRenderIdle = vi.fn(async () => {
            seq.push('wait');
            return true;
        });
        v._onOrderChanged = vi.fn(() => seq.push('commit'));
        await h.mod._applySimilarityOrder(sortEntry());
        expect(seq).toEqual(['compute', 'wait', 'commit']);
    });

    it.each([
        ['busy', (v) => (v._fileOpInFlight = true)],
        ['stale', () => h.mod._similarityRunGen++],
        ['tournament', (v) => (v.isTournamentMode = true)],
    ])('declines (%s) when the state changed during the wait, writing nothing', async (reason, change) => {
        await applyHarness();
        const v = h.viewer;
        v._waitForRenderIdle = vi.fn(async () => {
            change(v);
            return true;
        });
        const listBefore = v.mediaFiles;
        // PR #85 review #6: a busy decline carries its stats, so the caller can save what the placement hashed.
        const stats = { cached: 3, removed: 1, added: 1 };
        expect(await h.mod._applySimilarityOrder(sortEntry())).toEqual(
            reason === 'busy' ? { applied: false, reason, stats } : { applied: false, reason }
        );
        expect(v.mediaFiles).toBe(listBefore);
        expect(v._onOrderChanged).not.toHaveBeenCalled();
        expect(v.originalMediaFiles).toEqual([]);
        expect(v.isSortedBySimilarity).toBe(false);
        expect(v.currentIndex).toBe(2);
        expect(v.showMedia).not.toHaveBeenCalled();
    });

    // M2: loadFolder bumps the run counter only after its listing await, so a commit could land during a load.
    it('declines (busy) while a folder load is in flight, writing nothing', async () => {
        await applyHarness();
        const v = h.viewer;
        v._waitForRenderIdle = vi.fn(async () => {
            v._folderLoadInFlight = true;
            return true;
        });
        const listBefore = v.mediaFiles;
        expect(await h.mod._applySimilarityOrder(sortEntry())).toEqual({
            applied: false,
            reason: 'busy',
            stats: { cached: 3, removed: 1, added: 1 },
        });
        expect(v.mediaFiles).toBe(listBefore);
        expect(v._onOrderChanged).not.toHaveBeenCalled();
        expect(v.originalMediaFiles).toEqual([]);
    });

    // PR #85 #23: the AI sort's start signals will-change right after it sets isPredictionSorting, so an entry that
    // meets a running AI sort is already stale: there is no separate 'sorting' decline.
    it('declines (stale) when an AI sort started during the wait, writing nothing (R-T4b, F2)', async () => {
        await applyHarness();
        const v = h.viewer;
        v._waitForRenderIdle = vi.fn(async () => {
            v.isPredictionSorting = true; // handleSortByPrediction's start: the flag, then the will-change signal
            v.order.willChange('ai-sort');
            return true;
        });
        const listBefore = v.mediaFiles;
        expect(await h.mod._applySimilarityOrder(sortEntry())).toEqual({ applied: false, reason: 'stale' });
        expect(v.mediaFiles).toBe(listBefore);
        expect(v._onOrderChanged).not.toHaveBeenCalled();
    });

    it("with no signal (Show), an aborted run of another owner's is ignored (R-T4b)", async () => {
        await applyHarness({ hashes: withoutD() });
        const foreign = new AbortController();
        h.viewer.sorting.begin('ai-sort', foreign);
        foreign.abort(); // e.g. an AI sort's Cancel
        const r = await h.mod._applySimilarityOrder(sortEntry());
        expect(r).toMatchObject({ applied: true, committedPaths: ['/f/c', '/f/a', '/f/d', '/f/e'] });
        expect(h.mod.computePerceptualHash).toHaveBeenCalledOnce();
    });

    it('an aborted own signal stops the placement (R-T4b)', async () => {
        await applyHarness({ hashes: withoutD() });
        const controller = new AbortController();
        h.mod.computePerceptualHash = vi.fn(async () => {
            controller.abort();
            return '0001';
        });
        const listBefore = h.viewer.mediaFiles;
        await expect(h.mod._applySimilarityOrder(sortEntry(), controller.signal)).rejects.toThrow(
            'Sorting cancelled by user'
        );
        expect(h.mod.perceptualHashes.has('/f/d')).toBe(false);
        expect(h.viewer.mediaFiles).toBe(listBefore);
    });

    // PR #85 review #2: after the capped wait gives up, a commit would land under a render still running.
    it('declines (busy) with its stats when the render did not settle within the cap (#2)', async () => {
        await applyHarness({ viewer: { _waitForRenderIdle: vi.fn(async () => false) } });
        const listBefore = h.viewer.mediaFiles;
        expect(await h.mod._applySimilarityOrder(sortEntry())).toEqual({
            applied: false,
            reason: 'busy',
            stats: { cached: 3, removed: 1, added: 1 },
        });
        expect(h.viewer.mediaFiles).toBe(listBefore);
        expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
        expect(h.viewer.currentIndex).toBe(2);
    });

    // PR #85 review #3: the run's mark is checked at the commit, after the placement and the render wait, so a
    // user who navigated meanwhile is not moved to index 0 under their hands. Show passes no mark.
    it('declines (acted) with its stats when the user acted since the mark (#3)', async () => {
        await applyHarness();
        const v = h.viewer;
        const mark = h.mod.host.order.mark();
        v._waitForRenderIdle = vi.fn(async () => {
            v.currentIndex = 3; // Next, during the wait
            return true;
        });
        const listBefore = v.mediaFiles;
        expect(await h.mod._applySimilarityOrder(sortEntry(), null, mark)).toEqual({
            applied: false,
            reason: 'acted',
            stats: { cached: 3, removed: 1, added: 1 },
        });
        expect(v.mediaFiles).toBe(listBefore);
        expect(v._onOrderChanged).not.toHaveBeenCalled();
        expect(v.currentIndex).toBe(3);
    });

    // Re-review: moving every file away is itself a user action, so 'acted' must not outrank 'empty' (F1): an
    // emptied list ends quietly instead of offering Show over the empty screen.
    it("an emptied list declines 'empty' even though the user acted since the mark", async () => {
        await applyHarness();
        const v = h.viewer;
        const mark = h.mod.host.order.mark();
        v._waitForRenderIdle = vi.fn(async () => {
            v.mediaFiles.splice(0); // every file moved away during the wait
            v.moveHistory.push({}, {}, {}, {});
            v.currentIndex = 0;
            return true;
        });
        expect(await h.mod._applySimilarityOrder(sortEntry(), null, mark)).toEqual({ applied: false, reason: 'empty' });
        expect(v._onOrderChanged).not.toHaveBeenCalled();
    });

    it('an emptied list is left alone', async () => {
        // every file moved away during the run
        await applyHarness({ viewer: { mediaFiles: [] } });
        expect(await h.mod._applySimilarityOrder(sortEntry())).toEqual({ applied: false, reason: 'empty' });
        expect(h.viewer.showMedia).not.toHaveBeenCalled();
        expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
    });

    it.each([
        [false, 'takes the Restore Order snapshot now'],
        [true, 'keeps the existing snapshot (forced re-sort)'],
    ])('already sorted %s: %s', async (sorted) => {
        const earlier = media('z');
        await applyHarness({ viewer: { isSortedBySimilarity: sorted, originalMediaFiles: earlier } });
        const v = h.viewer;
        // A file is restored during the wait: the snapshot is the live list AT THE COMMIT.
        v._waitForRenderIdle = vi.fn(async () => {
            v.mediaFiles = [...v.mediaFiles, ...media('f')];
            return true;
        });
        await h.mod._applySimilarityOrder(sortEntry());
        if (sorted) {
            expect(v.originalMediaFiles).toBe(earlier);
        } else {
            expect(names(v.originalMediaFiles)).toEqual(['a', 'c', 'd', 'e', 'f']);
        }
    });

    // R-T4a: a placement made stale mid-await stores no hash and makes no progress call after that point.
    it('a placement made stale mid-hash stores no hash, makes no progress call after it and commits nothing', async () => {
        await applyHarness({ hashes: withoutD() });
        let progressAtStale = null;
        h.mod.computePerceptualHash = vi.fn(async () => {
            h.mod._similarityRunGen++; // a folder switch while d is hashed
            progressAtStale = h.groups.progress.update.mock.calls.length;
            return '0001';
        });
        const listBefore = h.viewer.mediaFiles;
        await expect(h.mod._applySimilarityOrder(sortEntry())).rejects.toThrow('Sorting cancelled by user');
        expect(h.mod.computePerceptualHash).toHaveBeenCalledOnce();
        expect(h.mod.perceptualHashes.has('/f/d')).toBe(false);
        expect(h.groups.progress.update.mock.calls.length).toBe(progressAtStale);
        expect(h.viewer._waitForRenderIdle).not.toHaveBeenCalled();
        expect(h.viewer.mediaFiles).toBe(listBefore);
    });
});
