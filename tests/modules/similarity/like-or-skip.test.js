// The similarity module's press against the like-or-skip state and a file action in flight (v2 P1b plan Task 11; moved
// from tests/like-or-skip-glue.test.js: "a failed similarity sort leaves the list and the skips as they are" and the
// handleSortBySimilarity cases of "header actions refuse while a file action is in flight"). Each case keeps its
// assertions.
import { describe, it, expect, vi, afterEach } from 'vitest';
import * as LikeOrSkip from '../../../like-or-skip.js';
import { similarityHarness, media } from './harness.js';

let h;
afterEach(() => {
    h?.restore();
    h = null;
});

const activeTracker = (...skippedPaths) => {
    const t = new LikeOrSkip.SkipTracker();
    t.activate();
    for (const p of skippedPaths) {
        t.recordSkip(p);
    }
    return t;
};

describe('a failed similarity sort leaves the list and the skips as they are (spec D1; G2 PR 1, T3)', () => {
    it('writes nothing to the list, announces no reorder and leaves the generation alone', async () => {
        h = await similarityHarness({
            files: media('a', 'b', 'c'),
            viewer: { likeOrSkip: activeTracker('/f/a', '/f/b') },
        });
        const list = h.viewer.mediaFiles;
        h.mod.saveHashCache = vi.fn();
        // loadSortCache is the run's first collaborator (forceResort is false, so deleteSortCache is skipped): its
        // throw drives the catch.
        h.mod.loadSortCache = vi.fn(() => {
            throw new Error('boom');
        });
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            await h.mod.handleSortBySimilarity(false);
        } finally {
            errorSpy.mockRestore();
        }

        expect(h.mod.loadSortCache).toHaveBeenCalledOnce();
        expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
        expect(h.viewer._orderGeneration).toBe(0);
        expect(h.viewer.likeOrSkip.active).toBe(true);
        expect([...h.viewer.likeOrSkip.skipped]).toEqual(['/f/a', '/f/b']);
        expect(h.viewer.mediaFiles).toBe(list);
        expect(h.viewer.mediaFiles.map((f) => f.path)).toEqual(['/f/a', '/f/b', '/f/c']);
        expect(h.lastPerf().outcome).toBe('failed');
        const messages = h.viewer.showNotification.mock.calls.map((c) => String(c[0]));
        expect(messages.filter((m) => m.includes('Skipped list cleared'))).toEqual([]);
    });
});

describe('header actions refuse while a file action is in flight (G2 review R6)', () => {
    const WAIT = ['Wait for the move to finish', 'info'];

    // The state none of the refused calls may touch.
    function untouched(v) {
        return {
            mediaFiles: v.mediaFiles.map((f) => f.path),
            currentIndex: v.currentIndex,
            isSortedBySimilarity: v.isSortedBySimilarity,
            isSortedByPrediction: v.isSortedByPrediction,
            isCompareMode: v.isCompareMode,
            isTournamentMode: v.isTournamentMode,
            moveHistory: [...v.moveHistory],
        };
    }

    async function busyHarness(viewer = {}) {
        h = await similarityHarness({
            files: media('a', 'b', 'c', 'd'),
            settings: { sortAlgorithm: 'vptree' },
            viewer: { _fileOpInFlight: true, currentIndex: 2, moveHistory: [{ actionType: 'like' }], ...viewer },
        });
        const m = h.mod;
        m.loadSortCache = vi.fn(async () => ({ sortedPaths: ['/f/d', '/f/c', '/f/b', '/f/a'], timestamp: null }));
        m.loadHashCache = vi.fn(async () => 0);
        m.applyCachedSortOrder = vi.fn(async () => ({
            order: [...h.viewer.mediaFiles].reverse(),
            stats: { cached: 4, added: 0, removed: 0 },
        }));
        m.saveHashCache = vi.fn(async () => {});
        m.saveSortCache = vi.fn(async () => {});
        m.deleteSortCache = vi.fn(async () => {});
        m.formatTimeAgo = () => 'just now';
        return h;
    }

    describe('handleSortBySimilarity', () => {
        it.each([false, true])('refuses to start a sort (force re-sort: %s)', async (force) => {
            await busyHarness();
            const before = untouched(h.viewer);
            await h.mod.handleSortBySimilarity(force);
            expect(h.viewer.showNotification.mock.calls).toEqual([WAIT]);
            expect(h.mod.loadSortCache).not.toHaveBeenCalled();
            expect(h.mod.deleteSortCache).not.toHaveBeenCalled();
            expect(h.mod.isComputingHashes).toBe(false);
            expect(h.viewer.originalMediaFiles).toEqual([]);
            expect(untouched(h.viewer)).toEqual(before);
        });

        it('refuses to restore the original order', async () => {
            await busyHarness({ isSortedBySimilarity: true, originalMediaFiles: media('d', 'c', 'b', 'a') });
            const before = untouched(h.viewer);
            await h.mod.handleSortBySimilarity();
            expect(h.viewer.showNotification.mock.calls).toEqual([WAIT]);
            expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
            expect(h.viewer.showMedia).not.toHaveBeenCalled();
            expect(untouched(h.viewer)).toEqual(before);
        });

        // The press only aborts (G2 PR 1, A3): the run's end shows "❌ Sorting cancelled" once it unwinds.
        it('Cancel stays live: a running similarity sort still aborts', async () => {
            await busyHarness();
            const controller = new AbortController();
            h.mod._runController = controller;
            await h.mod.handleSortBySimilarity();
            expect(controller.signal.aborted).toBe(true);
            expect(h.viewer.showNotification).not.toHaveBeenCalled();
        });
    });
});
