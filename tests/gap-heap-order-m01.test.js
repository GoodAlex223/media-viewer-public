import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// sorting-worker.js references `self` (Web Worker global) at module level.
globalThis.self = { onmessage: null, postMessage: () => {} };
const { MinHeap } = require('../modules/similarity/workers/sorting-worker');

describe('MinHeap with several levels', () => {
    // Catches M01: a pushed item is compared with its real parent, so pop() always returns the minimum.
    // The 4 lands at index 6, whose parent is index 2 (the 10). Left below it, the 10 is popped before the 4.
    it('pops ten items in ascending order when a small item is pushed under a large parent', () => {
        const heap = new MinHeap();
        for (const distance of [1, 2, 10, 3, 11, 12, 4, 13, 14, 15]) {
            heap.push({ distance });
        }

        const popped = [];
        while (!heap.isEmpty()) {
            popped.push(heap.pop().distance);
        }

        expect(popped).toEqual([1, 2, 3, 4, 10, 11, 12, 13, 14, 15]);
    });
});
