import { describe, it, expect } from 'vitest';
import { buildDescriptor, fingerprintDescriptor } from '../ml-training.js';

// Catches M03: each 32-bit lane of the fingerprint starts from its own basis. FNV-1a steps are
// one-to-one on the running hash, so different bases always end in different lanes for the same text.
describe('fingerprint lanes', () => {
    it('gives four different 32-bit lanes, not one lane repeated', () => {
        const fingerprint = fingerprintDescriptor(
            buildDescriptor({
                likeFolder: 'likes',
                likeFiles: [{ name: 'a.jpg', size: 100, mtimeMs: 1000 }],
                dislikeFolder: 'dislikes',
                dislikeFiles: [{ name: 'c.jpg', size: 300, mtimeMs: 3000 }],
                bulkRated: [],
                enableClipFeatures: true,
                versions: { mlModelVersion: 3, featureCacheVersion: 4, featureVersion: 2, trainingConfigVersion: 1 },
            })
        );
        const lanes = fingerprint.match(/.{8}/g);
        expect(lanes).toHaveLength(4);
        expect(new Set(lanes).size).toBe(4);
    });
});
