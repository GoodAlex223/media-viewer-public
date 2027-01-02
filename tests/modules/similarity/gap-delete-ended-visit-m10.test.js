// Catches M10: deleteSortCache whose visit ended during its read stops quietly: no write, no error logged, and no
// warning in the folder open now.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { similarityHarness, media, FOLDER } from './harness.js';

const SORT = '.sort_cache.json';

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

describe('deleteSortCache whose visit ended during its read (M10)', () => {
    it('writes nothing, logs no error and warns nothing in the new folder', async () => {
        h = await similarityHarness({ files: media('a.jpg', 'b.jpg') });
        const visit = h.visit;
        h.store.read.mockImplementationOnce(async () => {
            h.host.beginVisit('next-folder'); // the next folder opens during the read
            return {
                status: 'ok',
                value: { vptree: { algorithm: 'vptree', sortedPaths: ['a.jpg', 'b.jpg'] } },
                recovered: false,
            };
        });

        await h.mod.deleteSortCache('vptree', visit);

        expect(h.store.read).toHaveBeenCalledWith('similarity', FOLDER, SORT);
        expect(visit.isLive()).toBe(false); // the visit did end inside the read
        expect(h.store.write).not.toHaveBeenCalled();
        expect(h.viewer.showNotification.mock.calls).toEqual([]);
        expect(errorSpy).not.toHaveBeenCalled();
    });
});
