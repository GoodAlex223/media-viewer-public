// Catches M12: a cached order none of whose files remain still places every file now in the folder, in list order.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { similarityHarness, media, names } from './harness.js';

let h;
afterEach(() => {
    h?.restore();
    h = null;
});

describe('a cached order none of whose files remain (M12)', () => {
    it('applyCachedSortOrder returns every new file, in list order', async () => {
        h = await similarityHarness({ files: media('b.jpg', 'a.jpg') });

        const { order, stats } = await h.mod.applyCachedSortOrder(
            { sortedPaths: ['gone1.jpg', 'gone2.jpg'] },
            'vptree'
        );

        expect(names(order)).toEqual(['b.jpg', 'a.jpg']);
        expect(stats).toEqual({ cached: 0, removed: 2, added: 2 });
    });

    // The commit lays the computed order over the live list and appends a file restored since (core/order.js), so an
    // empty computed order would leave the restored file in front of the files the order was computed for.
    it('a file restored during the render wait is appended after the computed order', async () => {
        h = await similarityHarness({ files: media('b.jpg', 'a.jpg') });
        const v = h.viewer;
        v._waitForRenderIdle = vi.fn(async () => {
            v.mediaFiles.splice(0, 0, ...media('restored.jpg')); // an undo during the wait
            return true;
        });

        const result = await h.mod._applySimilarityOrder({
            gen: h.mod._similarityRunGen,
            visit: h.visit,
            algorithm: 'vptree',
            sortedPaths: ['gone1.jpg', 'gone2.jpg'],
            doneMessage: 'done',
        });

        expect(result.applied).toBe(true);
        expect(names(v.mediaFiles)).toEqual(['b.jpg', 'a.jpg', 'restored.jpg']);
    });
});
