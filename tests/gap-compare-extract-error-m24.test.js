// Catches M24: a failed extraction of the left file must not skip the right file.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract, stubFeatureCacheStore } from './feature-cache-harness.js';

const prioritizeDisplayedFilesExtraction = extract('prioritizeDisplayedFilesExtraction');

describe('M24: priority extraction when the left picture cannot be read', () => {
    beforeEach(() => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("still stores the right file's features", async () => {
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
            leftMedia: { complete: true, naturalWidth: 1, broken: true },
            rightMedia: { complete: true, naturalWidth: 1, broken: false },
            featureCache: new Map(),
            featureMetadata: new Map(),
            extractFeaturesFromMediaElement: async (media) => {
                if (media.broken) throw new Error('the image is broken');
                return [0.9];
            },
        };
        ctx.featureCacheStore = stubFeatureCacheStore(ctx);

        await prioritizeDisplayedFilesExtraction.call(ctx);

        expect([...ctx.featureCache]).toEqual([['photos/right.jpg', [0.9]]]);
    });
});
