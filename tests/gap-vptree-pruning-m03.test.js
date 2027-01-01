import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// sorting-worker.js references `self` (Web Worker global) at module level.
globalThis.self = { onmessage: null, postMessage: () => {} };
const { VPTree } = require('../modules/similarity/workers/sorting-worker');

describe('VPTree.findNearest when one side is pruned', () => {
    const euclidean = (a, b) => Math.abs(a.value - b.value);

    // Catches M03: items inside the radius belong to the left subtree, the one searched first for a target inside it.
    // The root is 0 with radius 1000. The target is 21 away from it, so only the inside subtree is searched: with the
    // subtrees swapped, 10 and 20 are never looked at and the root itself is returned.
    it('finds the nearest item inside a radius much larger than the search distance', () => {
        const items = [{ value: 0 }, { value: 10 }, { value: 20 }, { value: 1000 }, { value: 1010 }];
        const tree = new VPTree(items, euclidean);

        expect(tree.findNearest({ value: 21 }).value).toBe(20);
    });
});
