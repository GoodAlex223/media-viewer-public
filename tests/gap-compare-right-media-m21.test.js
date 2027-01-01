// Catches M21: in compare mode each file's features come from its own picture.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract, stubFeatureCacheStore } from './feature-cache-harness.js';

const prioritizeDisplayedFilesExtraction = extract('prioritizeDisplayedFilesExtraction');

describe('M21: priority extraction in compare mode', () => {
    beforeEach(() => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("stores the left picture's features for the left file and the right picture's for the right file", async () => {
        const left = { name: 'left.jpg', path: 'photos/left.jpg', size: 1, mtimeMs: 1 };
        const right = { name: 'right.jpg', path: 'photos/right.jpg', size: 2, mtimeMs: 2 };
        const ctx = {
            isMlEnabled: true,
            featureWorkers: [{}],
            isCompareMode: true,
            baseFolderPath: 'photos',
            mediaFiles: [left, right],
            compareLeftFile: left,
            compareRightFile: right,
            leftMedia: { complete: true, naturalWidth: 1, features: [0.1] },
            rightMedia: { complete: true, naturalWidth: 1, features: [0.9] },
            featureCache: new Map(),
            featureMetadata: new Map(),
            extractFeaturesFromMediaElement: async (media) => media.features,
        };
        ctx.featureCacheStore = stubFeatureCacheStore(ctx);

        await prioritizeDisplayedFilesExtraction.call(ctx);

        expect([...ctx.featureCache]).toEqual([
            ['photos/left.jpg', [0.1]],
            ['photos/right.jpg', [0.9]],
        ]);
    });
});
