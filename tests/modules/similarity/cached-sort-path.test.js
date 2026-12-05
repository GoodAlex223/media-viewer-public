// Integration: the REAL call graph between applyCachedSortOrder and insertNewFilesInSortedOrder, on the module (v2 P1b
// plan Task 11; moved from tests/integration/cached-sort-path.test.js). The PR #33 algorithm-threading bug slipped
// through 7 unit tests because each test stubbed the boundary between these two methods; these use both real methods.
// Each case keeps its assertions.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { similarityHarness } from './harness.js';

let h;
afterEach(() => {
    h?.restore();
    h = null;
});

describe('cache-hit sort path — algorithm threading (integration)', () => {
    async function pathHarness({ files, hashes = new Map(), clip = new Map() }) {
        h = await similarityHarness({ files, viewer: { clipCache: clip } });
        // The names come from each file's `name` (PR #85 #22): a basename call is a regression.
        h.groups.path.basename = () => {
            throw new Error('applyCachedSortOrder must read file.name');
        };
        h.mod.perceptualHashes = hashes;
        // computePerceptualHash should NOT be called when the hash is already cached in the tests below, and no
        // hash pool is made when nothing needs a hash (G2 PR 2 T5). Spies let us assert both.
        h.mod.computePerceptualHash = vi.fn();
        h.mod._createHashPool = vi.fn();
        return h;
    }

    it('CLIP cache entry routes through CLIP branch and uses cosine distance', async () => {
        // Setup: cached order [a, c] + 1 new file b; all three have CLIP vectors.
        // Expected: b inserted at index 0 (closest cosine to a).
        const a = { name: 'a.png', path: '/a.png' };
        const b = { name: 'b.png', path: '/b.png' };
        const c = { name: 'c.png', path: '/c.png' };
        await pathHarness({
            files: [a, b, c], // includes new file b
            clip: new Map([
                ['/a.png', new Float32Array([1, 0, 0, 0])],
                ['/b.png', new Float32Array([0.99, 0.14, 0, 0])],
                ['/c.png', new Float32Array([0, 1, 0, 0])],
            ]),
        });

        const cachedData = {
            algorithm: 'clip',
            sortedPaths: ['a.png', 'c.png'], // b.png missing → treated as new
        };

        const listBefore = h.viewer.mediaFiles;
        const { order, stats } = await h.mod.applyCachedSortOrder(cachedData, 'clip');

        expect(stats).toEqual({ cached: 2, removed: 0, added: 1 });
        expect(order.map((f) => f.path)).toEqual(['/b.png', '/a.png', '/c.png']);
        expect(h.viewer.mediaFiles).toBe(listBefore); // the order is returned, never written
        // Hash branch must NOT have been taken — no on-demand hash computation
        expect(h.mod.computePerceptualHash).not.toHaveBeenCalled();
        expect(h.mod._createHashPool).not.toHaveBeenCalled();
    });

    it('VPTree cache entry routes through hash branch and uses Hamming distance', async () => {
        // Setup: cached order [a, c] + 1 new file b; all three have perceptual hashes.
        // Expected: b inserted at index 0 (closest Hamming to a).
        const a = { name: 'a.png', path: '/a.png' };
        const b = { name: 'b.png', path: '/b.png' };
        const c = { name: 'c.png', path: '/c.png' };
        await pathHarness({
            files: [a, b, c],
            hashes: new Map([
                ['/a.png', '0000'],
                ['/b.png', '0001'],
                ['/c.png', '1111'],
            ]),
            // clip vectors deliberately empty — must not be consulted
        });

        const cachedData = {
            algorithm: 'vptree',
            sortedPaths: ['a.png', 'c.png'],
        };

        const listBefore = h.viewer.mediaFiles;
        const { order, stats } = await h.mod.applyCachedSortOrder(cachedData, 'vptree');

        expect(stats).toEqual({ cached: 2, removed: 0, added: 1 });
        expect(order.map((f) => f.path)).toEqual(['/b.png', '/a.png', '/c.png']);
        expect(h.viewer.mediaFiles).toBe(listBefore); // the order is returned, never written
        // Hash already cached, no on-demand extraction expected
        expect(h.mod.computePerceptualHash).not.toHaveBeenCalled();
        expect(h.mod._createHashPool).not.toHaveBeenCalled();
    });

    it('old cache entry without algorithm field falls through to Hamming (pre-PR#33 format)', async () => {
        // Pre-PR#33 caches don't have an algorithm field. applyCachedSortOrder must
        // resolve algorithm = explicit-param ?? cachedData.algorithm and route safely.
        // Here we call with algorithm=undefined to force fallback to cachedData.algorithm,
        // which is ALSO undefined — must route to Hamming, not crash.
        const a = { name: 'a.png', path: '/a.png' };
        const b = { name: 'b.png', path: '/b.png' };
        const c = { name: 'c.png', path: '/c.png' };
        await pathHarness({
            files: [a, b, c],
            hashes: new Map([
                ['/a.png', '0000'],
                ['/b.png', '0001'],
                ['/c.png', '1111'],
            ]),
        });

        const cachedData = {
            // No algorithm field — old format
            sortedPaths: ['a.png', 'c.png'],
        };

        const listBefore = h.viewer.mediaFiles;
        const { order, stats } = await h.mod.applyCachedSortOrder(cachedData, undefined);

        expect(stats).toEqual({ cached: 2, removed: 0, added: 1 });
        // Hash branch reached safely — b inserted at index 0 by Hamming distance
        expect(order.map((f) => f.path)).toEqual(['/b.png', '/a.png', '/c.png']);
        expect(h.viewer.mediaFiles).toBe(listBefore); // the order is returned, never written
        expect(h.mod.computePerceptualHash).not.toHaveBeenCalled();
        expect(h.mod._createHashPool).not.toHaveBeenCalled();
    });
});
