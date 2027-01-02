import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';
import { MlTrainingManager } from '../ml-training.js';

const require = createRequire(import.meta.url);
const { packFeatureChunk } = require('../feature-cache-transport.js');

const file = (folder, name, size, mtimeMs) => ({ name, path: `${folder}/${name}`, size, mtimeMs });
const LIKES = [file('likes', 'l1.jpg', 10, 1), file('likes', 'l2.jpg', 11, 2), file('likes', 'l3.jpg', 12, 3)];
const DISLIKES = [
    file('dislikes', 'd1.jpg', 20, 4),
    file('dislikes', 'd2.jpg', 21, 5),
    file('dislikes', 'd3.jpg', 22, 6),
];

// Catches M17: with CLIP off, a cached file that has no CLIP vector is a cache hit, not a miss.
describe('cached training files without a CLIP vector, CLIP off', () => {
    it('trains from the cache without extracting any of them again', async () => {
        const pairs = [...LIKES, ...DISLIKES].map((f) => [
            f.name,
            { vector: new Array(64).fill(0.5), clipVector: null, size: f.size, mtime: f.mtimeMs },
        ]);
        const computeFeatures = vi.fn(async () => new Float32Array(64).fill(0.5));
        const extractClipEmbedding = vi.fn(async () => new Float32Array(512).fill(0.25));
        const trainModel = vi.fn(async () => ({
            stats: { isReady: true, positiveCount: 3, negativeCount: 3 },
            modelState: { weights: [1] },
        }));
        const logPerf = vi.fn();
        const manager = new MlTrainingManager({
            loadFolder: vi.fn(async (p) => ({ success: true, files: p === 'likes' ? LIKES : DISLIKES })),
            computeFeatures,
            extractClipEmbedding,
            trainModel,
            loadModelState: vi.fn(),
            getConfig: () => ({
                customLikeFolder: 'likes',
                customDislikeFolder: 'dislikes',
                enableClipFeatures: false,
                versions: { mlModelVersion: 3, featureCacheVersion: 4, featureVersion: 2, trainingConfigVersion: 1 },
            }),
            getBulkRatedContext: () => ({
                bulkRated: new Map(),
                mediaFiles: [],
                featureCache: new Map(),
                clipCache: new Map(),
            }),
            cacheIo: {
                acquireLock: vi.fn(async () => () => {}),
                open: vi.fn(async () => ({ success: true, version: 4, count: pairs.length })),
                chunk: vi.fn(async (offset, limit) => packFeatureChunk(pairs.slice(offset, offset + limit))),
                close: vi.fn(async () => ({ success: true })),
                writeOpen: vi.fn(async () => ({ success: true })),
                writeChunk: vi.fn(async () => ({ success: true })),
                writeClose: vi.fn(async () => ({ success: true })),
            },
            modelCache: {
                read: vi.fn(async () => ({ success: true, store: null })),
                write: vi.fn(async () => ({ success: true })),
            },
            logPerf,
            now: () => 0,
        });

        const res = await manager.ensureTrainedModel({});

        expect(res.source).toBe('trained');
        const [liked, disliked] = trainModel.mock.calls[0];
        expect(liked).toHaveLength(3);
        expect(disliked).toHaveLength(3);
        expect(computeFeatures).not.toHaveBeenCalled(); // the cache really was warm
        expect(extractClipEmbedding).not.toHaveBeenCalled();
        const line = logPerf.mock.calls[0][0];
        expect(line).toContain('| likes: load=0ms (disk 6) misses=0 ');
        expect(line).toContain('| dislikes: load=0ms (disk 6) misses=0 ');
    });
});
