// The session's record of the model that the ML worker holds. A model that was trained but not cached replaced the
// worker's model, and the manager went on believing that the worker held the last cached one. From the AI Pro hub's
// planted-bug rounds of 2026-12-20 and its check C08 (2026-12-29).
import { describe, it, expect, vi } from 'vitest';
import { MlTrainingManager } from '../ml-training.js';

const file = (folder, name, size, mtimeMs) => ({ name, path: `${folder}/${name}`, size, mtimeMs });
const LIKES = [1, 2, 3].map((n) => file('likes', `l${n}.jpg`, 10 + n, n));
const DISLIKES = [1, 2, 3].map((n) => file('dislikes', `d${n}.jpg`, 20 + n, n));
const MORE_LIKES = [...LIKES, file('likes', 'l4.jpg', 14, 4)];
const NO_CLIP = file('likes', 'l5.jpg', 15, 5); // its CLIP extraction always gives null

const statsOf = ({ likes, dislikes }) => ({
    isReady: likes >= 3 && dislikes >= 3,
    positiveCount: likes,
    negativeCount: dislikes,
    totalSamples: likes + dislikes,
});

/** A manager over a stand-in worker: `worker.model` is the one model it holds; training or loading replaces it. */
function setup() {
    const worker = { model: null };
    const state = { likeFiles: LIKES, dislikesReadable: true, store: null };
    const loadModelState = vi.fn(async (modelState) => {
        worker.model = modelState;
        return { stats: statsOf(modelState), modelWasReset: false };
    });
    const manager = new MlTrainingManager({
        loadFolder: async (folder) => {
            if (folder === 'likes') return { success: true, files: state.likeFiles };
            return state.dislikesReadable ? { success: true, files: DISLIKES } : { success: false, error: 'EACCES' };
        },
        computeFeatures: async () => new Float32Array(64).fill(0.5),
        extractClipEmbedding: async (p) => (p === NO_CLIP.path ? null : new Float32Array(512).fill(0.25)),
        trainModel: async (liked, disliked) => {
            worker.model = { likes: liked.length, dislikes: disliked.length };
            return { stats: statsOf(worker.model), modelState: worker.model };
        },
        loadModelState,
        getConfig: () => ({
            customLikeFolder: 'likes',
            customDislikeFolder: 'dislikes',
            enableClipFeatures: true,
            versions: { mlModelVersion: 3, featureCacheVersion: 4, featureVersion: 2, trainingConfigVersion: 1 },
        }),
        getBulkRatedContext: () => ({
            bulkRated: new Map(),
            mediaFiles: [],
            featureCache: new Map(),
            clipCache: new Map(),
        }),
        cacheIo: {
            acquireLock: async () => () => {},
            open: async () => ({ success: false, notFound: true }),
            close: async () => ({ success: true }),
            writeOpen: async () => ({ success: true }),
            writeChunk: async () => ({ success: true }),
            writeClose: async () => ({ success: true }),
        },
        modelCache: {
            read: async () => ({ success: true, store: state.store }),
            write: async (store) => {
                state.store = store;
                return { success: true };
            },
        },
    });
    const sort = async (likeFiles, signal) => {
        state.likeFiles = likeFiles;
        const { source, stats } = await manager.ensureTrainedModel({ signal });
        return { source, stats, model: worker.model };
    };
    return { sort, state, worker, loadModelState };
}

describe('a training set that comes back after a run that was not cached', () => {
    it('the worker holds its model again, not the one of the run between', async () => {
        const { sort } = setup();
        expect(await sort(LIKES)).toMatchObject({ source: 'trained', model: { likes: 3 } });
        expect(await sort([...LIKES, NO_CLIP])).toMatchObject({ source: 'trained', model: { likes: 4 } });
        expect(await sort(LIKES)).toMatchObject({ source: 'model-cache', model: { likes: 3 } });
    });

    it('after one sort with an unreadable dislike folder, the next has both classes again', async () => {
        const { sort, state } = setup();
        await sort(LIKES);
        state.dislikesReadable = false;
        expect((await sort(LIKES)).model).toEqual({ likes: 3, dislikes: 0 });
        state.dislikesReadable = true;
        const last = await sort(LIKES);
        expect(last.model).toEqual({ likes: 3, dislikes: 3 });
        expect(last.stats.isReady).toBe(true);
    });

    it('a cached model that the worker dropped, in a sort cancelled right after, is not taken for the earlier one', async () => {
        const { sort, worker, loadModelState } = setup();
        await sort(MORE_LIKES);
        await sort(LIKES);
        const cancel = new AbortController();
        loadModelState.mockImplementationOnce(async () => {
            worker.model = { likes: 0, dislikes: 0 }; // an incompatible model: the worker starts an empty one
            cancel.abort();
            return { stats: statsOf(worker.model), modelWasReset: true };
        });
        expect((await sort(MORE_LIKES, cancel.signal)).source).toBe('skipped');
        expect(await sort(LIKES)).toMatchObject({ source: 'model-cache', model: { likes: 3, dislikes: 3 } });
    });

    it('control: the same training set twice costs nothing the second time', async () => {
        const { sort } = setup();
        await sort(LIKES);
        expect((await sort(LIKES)).source).toBe('session');
    });
});
