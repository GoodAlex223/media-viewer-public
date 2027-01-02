// Catches M21: a forced re-sort of an already sorted folder sorts it again, it does not restore the folder's order.
import { describe, it, expect, afterEach } from 'vitest';
import { runHarness, media, names } from './harness.js';

let h;
afterEach(() => {
    h?.restore();
    h = null;
});

describe('a forced re-sort while the similarity order is on screen', () => {
    it('drops the cached order, sorts again and keeps the similarity order on screen', async () => {
        h = await runHarness({
            files: media('c', 'a', 'b'),
            viewer: { isSortedBySimilarity: true, originalMediaFiles: media('a', 'b', 'c') },
        });
        delete h.mod._applySimilarityOrder; // the real apply, so the new order reaches the list

        await h.mod.handleSortBySimilarity(true);

        // The harness's sorting worker answers with the list it was sent, reversed.
        expect(names(h.viewer.mediaFiles)).toEqual(['b', 'a', 'c']);
        expect(h.viewer.isSortedBySimilarity).toBe(true);
        expect(h.mod.deleteSortCache).toHaveBeenCalledWith('vptree', h.visit);
        expect(h.mod.loadSortCache).not.toHaveBeenCalled();
        expect(h.mod.runSortingWorker).toHaveBeenCalledOnce();
        // Restore Order still has the folder's own order to go back to.
        expect(names(h.viewer.originalMediaFiles)).toEqual(['a', 'b', 'c']);
        expect(h.lastPerf().outcome).toBe('done');
    });
});
