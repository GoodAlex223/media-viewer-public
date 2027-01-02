import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// sorting-worker.js references `self` (Web Worker global) at module level.
globalThis.self = { onmessage: null, postMessage: () => {} };
const { sortMediaBySimilarityMST } = require('../modules/similarity/workers/sorting-worker');

describe('sortMediaBySimilarityMST start file', () => {
    // Catches M09: the order starts at the file on screen (currentIndex), not at the first hashed file.
    it('starts the order at the current file when it is not the first one', () => {
        const files = [{ path: 'photos/a.jpg' }, { path: 'photos/b.jpg' }, { path: 'photos/c.jpg' }];
        const hashes = { 'photos/a.jpg': '0000', 'photos/b.jpg': '0001', 'photos/c.jpg': '1111' };

        const result = sortMediaBySimilarityMST(files, hashes, 2);

        expect(result).toEqual(['photos/c.jpg', 'photos/b.jpg', 'photos/a.jpg']);
    });
});
