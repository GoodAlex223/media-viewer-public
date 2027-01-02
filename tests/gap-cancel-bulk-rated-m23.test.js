import { describe, it, expect, vi } from 'vitest';
import { MlTrainingManager } from '../ml-training.js';

const file = (folder, name, size, mtimeMs) => ({ name, path: `${folder}/${name}`, size, mtimeMs });
const LIKES = [file('likes', 'l1.jpg', 10, 1), file('likes', 'l2.jpg', 11, 2), file('likes', 'l3.jpg', 12, 3)];
const DISLIKES = [
    file('dislikes', 'd1.jpg', 20, 4),
    file('dislikes', 'd2.jpg', 21, 5),
    file('dislikes', 'd3.jpg', 22, 6),
];
const SOURCE = [file('src', 'b1.jpg', 30, 7), file('src', 'b2.jpg', 31, 8)];

// Catches M23: a cancel while bulk-rated files are being extracted stops the run before training.
describe('cancel during bulk-rated extraction', () => {
    it('neither trains nor caches a model', async () => {
        const controller = new AbortController();
        const extractClipEmbedding = vi.fn(async (path) => {
            if (path === 'src/b1.jpg') controller.abort(); // both training folders are already done
            return new Float32Array(512).fill(0.25);
        });
        const trainModel = vi.fn(async () => ({
            stats: { isReady: true, positiveCount: 4, negativeCount: 3 },
            modelState: { weights: [1] },
        }));
        const writeModelCache = vi.fn(async () => ({ success: true }));
        const manager = new MlTrainingManager({
            loadFolder: vi.fn(async (p) => ({ success: true, files: p === 'likes' ? LIKES : DISLIKES })),
            computeFeatures: vi.fn(async () => new Float32Array(64).fill(0.5)),
            extractClipEmbedding,
            trainModel,
            loadModelState: vi.fn(),
            getConfig: () => ({
                customLikeFolder: 'likes',
                customDislikeFolder: 'dislikes',
                enableClipFeatures: true,
                versions: { mlModelVersion: 3, featureCacheVersion: 4, featureVersion: 2, trainingConfigVersion: 1 },
            }),
            getBulkRatedContext: () => ({
                bulkRated: new Map([
                    ['b1.jpg', 'good'],
                    ['b2.jpg', 'bad'],
                ]),
                mediaFiles: SOURCE,
                featureCache: new Map(),
                clipCache: new Map(),
            }),
            cacheIo: {
                acquireLock: vi.fn(async () => () => {}),
                open: vi.fn(async () => ({ success: false, notFound: true })),
                chunk: vi.fn(),
                close: vi.fn(async () => ({ success: true })),
                writeOpen: vi.fn(async () => ({ success: true })),
                writeChunk: vi.fn(async () => ({ success: true })),
                writeClose: vi.fn(async () => ({ success: true })),
            },
            modelCache: { read: vi.fn(async () => ({ success: true, store: null })), write: writeModelCache },
        });

        const res = await manager.ensureTrainedModel({ signal: controller.signal });

        // The cancel landed in the bulk-rated phase, not before it.
        expect(extractClipEmbedding).toHaveBeenCalledTimes(LIKES.length + DISLIKES.length + 1);
        expect(extractClipEmbedding).toHaveBeenLastCalledWith('src/b1.jpg');

        expect(trainModel).not.toHaveBeenCalled();
        expect(writeModelCache).not.toHaveBeenCalled();
        expect(res.source).toBe('skipped');
    });
});
