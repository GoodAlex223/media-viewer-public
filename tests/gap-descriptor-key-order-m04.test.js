import { describe, it, expect } from 'vitest';
import { buildDescriptor, fingerprintDescriptor } from '../ml-training.js';

// Catches M04: the fingerprint follows the declared key order, not the order the object's keys were added in.
describe('fingerprint key order', () => {
    it('is the same for one descriptor whose keys were added in another order', () => {
        const descriptor = buildDescriptor({
            likeFolder: 'likes',
            likeFiles: [{ name: 'a.jpg', size: 100, mtimeMs: 1000 }],
            dislikeFolder: 'dislikes',
            dislikeFiles: [{ name: 'c.jpg', size: 300, mtimeMs: 3000 }],
            bulkRated: [{ name: 'd.jpg', bucket: 'good', size: 400, mtimeMs: 4000 }],
            enableClipFeatures: true,
            versions: { mlModelVersion: 3, featureCacheVersion: 4, featureVersion: 2, trainingConfigVersion: 1 },
        });
        const reordered = Object.fromEntries(Object.entries(descriptor).reverse());

        // Same content, different insertion order.
        expect(reordered).toEqual(descriptor);
        expect(Object.keys(reordered)).not.toEqual(Object.keys(descriptor));

        expect(fingerprintDescriptor(reordered)).toBe(fingerprintDescriptor(descriptor));
    });
});
