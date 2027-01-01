import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// sorting-worker.js references `self` (Web Worker global) at module level.
globalThis.self = { onmessage: null, postMessage: () => {} };
const { sortMediaBySimilarityMST } = require('../modules/similarity/workers/sorting-worker');

describe('sortMediaBySimilarityMST with files that have no hash', () => {
    // Catches M11: files without a hash go to the end of the order, not to its start.
    it('puts a file without a hash last', () => {
        const files = [{ path: 'photos/no-hash.jpg' }, { path: 'photos/a.jpg' }, { path: 'photos/b.jpg' }];
        const hashes = { 'photos/a.jpg': '0000', 'photos/b.jpg': '0001' };

        const result = sortMediaBySimilarityMST(files, hashes, 1);

        expect(result).toEqual(['photos/a.jpg', 'photos/b.jpg', 'photos/no-hash.jpg']);
    });
});
