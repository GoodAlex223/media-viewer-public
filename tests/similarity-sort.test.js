import { describe, it, expect } from 'vitest';
import * as SimilaritySort from '../modules/similarity/ui/similarity-sort.js';

// alignToLive and the user mark moved to core/order.js in v2 P1b (D3); their cases are in tests/order.test.js.

describe('isHashSaveDue', () => {
    it('is due at 1,000 new hashes, not at 999', () => {
        expect(SimilaritySort.isHashSaveDue({ newSinceSave: 1000, lastSaveAt: 0, now: 1 })).toBe(true);
        expect(SimilaritySort.isHashSaveDue({ newSinceSave: 999, lastSaveAt: 0, now: 1 })).toBe(false);
    });
    it('is due after 60 s with at least one new hash', () => {
        expect(SimilaritySort.isHashSaveDue({ newSinceSave: 1, lastSaveAt: 0, now: 60_000 })).toBe(true);
        expect(SimilaritySort.isHashSaveDue({ newSinceSave: 1, lastSaveAt: 0, now: 59_999 })).toBe(false);
    });
    it('is never due with nothing new', () => {
        expect(SimilaritySort.isHashSaveDue({ newSinceSave: 0, lastSaveAt: 0, now: 1e12 })).toBe(false);
    });
});
