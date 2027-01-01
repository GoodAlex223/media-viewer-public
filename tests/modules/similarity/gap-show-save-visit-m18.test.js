// Catches M18: Show saves its order to the visit the offer was made in, never to the folder open by then.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { similarityHarness, media, names } from './harness.js';

const NEXT_FOLDER = 'photos/next';

let h;
afterEach(() => {
    h?.restore();
    h = null;
});

describe('Show whose folder is left while its hash cache is being written', () => {
    it('writes no sort cache into the folder opened meanwhile', async () => {
        h = await similarityHarness({ files: media('a', 'b', 'c') });
        const { mod, host, viewer, api, store } = h;
        const oldFolder = h.visit.folder;
        // Every hash is known, so the placement of b (new since the order was computed) needs no hash pool.
        const hashes = { a: '0000', b: '0011', c: '1111' };
        for (const file of viewer.mediaFiles) {
            mod.perceptualHashes.set(file.path, hashes[file.name]);
        }
        mod._offerSimilarityOrder({
            gen: mod._similarityRunGen,
            visit: h.visit,
            algorithm: 'vptree',
            sortedPaths: ['c', 'a'],
            doneMessage: 'sorted',
        });

        // The folder switch lands while the hash cache write is awaited, in loadFolder's order: the will-change signal,
        // the new list, the new visit.
        let committed = null;
        const write = api.folderFileWrite;
        api.folderFileWrite = vi.fn(async (owner, folder, name, value) => {
            const reply = await write(owner, folder, name, value);
            if (folder === oldFolder && name === '.hash_cache.json') {
                committed = names(viewer.mediaFiles);
                viewer.order.willChange('folder');
                viewer.mediaFiles = [];
                host.beginVisit(NEXT_FOLDER);
            }
            return reply;
        });

        await mod._onSimilarityShow();

        // Show committed its order and saved the hashes to its own folder, and the switch happened during that save.
        expect([...committed].sort()).toEqual(['a', 'b', 'c']);
        expect(store.get(oldFolder, '.hash_cache.json')).toEqual(hashes);
        expect(h.visit.folder).toBe(NEXT_FOLDER);
        // The old folder's order never reaches the new folder.
        expect(store.get(NEXT_FOLDER, '.sort_cache.json')).toBeUndefined();
        expect(api.folderFileWrite.mock.calls.filter((c) => c[1] === NEXT_FOLDER)).toEqual([]);
    });
});
