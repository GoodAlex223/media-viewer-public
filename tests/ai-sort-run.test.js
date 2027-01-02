// The AI sort's run as a whole: the real handleSortByPrediction on a viewer whose training, extraction and scoring are
// stand-ins. From the AI Pro hub's check C09 (2026-12-29) and its AI-sort hunt's H1 (2026-12-28).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    extract,
    deferred,
    stubFeatureCacheStore,
    fieldSortState,
    viewerOrder,
    stubModuleHost,
} from './feature-cache-harness.js';

const handleSortByPrediction = extract('handleSortByPrediction');

const savedStorage = globalThis.localStorage;
beforeEach(() => {
    globalThis.localStorage = { setItem: vi.fn(), getItem: vi.fn(), removeItem: vi.fn() };
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    vi.restoreAllMocks();
    if (savedStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = savedStorage;
});

const features = () => new Float32Array(64).fill(0.5);
const clip = () => new Float32Array(512).fill(0.25);

/** A viewer on `/open` with a.jpg and b.jpg; `cached` and `withClip` name the files whose vectors are in memory. */
function makeViewer({ cached = [], withClip = [], ...overrides } = {}) {
    const mediaFiles = ['a.jpg', 'b.jpg'].map((name) => ({ name, path: `/open/${name}`, size: 100, mtimeMs: 1000 }));
    const ctx = {
        baseFolderPath: '/open',
        isMlEnabled: true,
        isTournamentMode: false,
        isPredictionSorting: false,
        isSortedByPrediction: false,
        isComputingHashes: false,
        isLoading: false,
        mediaNavigationInProgress: false,
        _fileOpInFlight: false,
        _folderLoadInFlight: false,
        enableClipFeatures: true,
        clipWorkerReady: true,
        clipUnloadTimer: null,
        sortAbortController: null,
        sortRunId: 0,
        featureWorkers: [{}],
        mediaFiles,
        originalMediaFiles: [],
        moveHistory: [],
        _pendingStaleMark: null,
        likeOrSkip: { active: false },
        predictionScores: new Map(),
        featureMetadata: new Map(),
        featureCache: new Map(cached.map((n) => [`/open/${n}`, features()])),
        clipCache: new Map(withClip.map((n) => [`/open/${n}`, clip()])),
        features: { emitEmbeddingsToggled: vi.fn() },
        mlModelState: null,
        mlStats: null,
        mlWorker: { postMessage: vi.fn() },
        mlTraining: {
            ensureTrainedModel: vi.fn(async () => ({
                source: 'trained',
                stats: { isReady: true, positiveCount: 3, negativeCount: 3 },
            })),
        },
        _refuseIfFileOpInFlight: () => false,
        _refuseIfFolderLoadInFlight: () => false,
        _refuseIfNeedsRegrant: () => false,
        _sortRunningNotice: () => '',
        updateSortPredictionButton: vi.fn(),
        updateSortProgress: vi.fn(),
        clearProgressNotification: vi.fn(),
        initClipModel: vi.fn(async () => {}),
        _acquireClipLease: vi.fn(),
        _releaseClipLease: vi.fn(),
        showMlLearningIndicator: vi.fn(),
        showNotification: vi.fn(),
        _logSortPerf: vi.fn(),
        _waitForRenderIdle: vi.fn(async () => true),
        applyPredictionSortResult: vi.fn(() => true),
        // As the real one: every file with no vector of a kind that is on.
        startBackgroundFeatureExtraction: vi.fn(async () => {
            for (const { path } of mediaFiles) {
                if (!ctx.featureCache.has(path)) ctx.featureCache.set(path, features());
                if (ctx.enableClipFeatures && ctx.clipWorkerReady && !ctx.clipCache.has(path)) {
                    ctx.clipCache.set(path, clip());
                }
            }
        }),
        runMlSort: vi.fn(async (allFeatures) => ({ sortedFilenames: Object.keys(allFeatures), scores: {} })),
        resetMlModel: extract('resetMlModel'),
        getCombinedFeatures: extract('getCombinedFeatures'),
        _clipFailures: new WeakMap(),
        cancelBackgroundExtraction: vi.fn(),
        ...overrides,
    };
    ctx.sorting = fieldSortState(ctx);
    ctx.order = viewerOrder(ctx);
    ctx.moduleHost = stubModuleHost();
    ctx.featureCacheStore = stubFeatureCacheStore(ctx);
    ctx.featureCacheStore.needsRead = () => false;
    return ctx;
}
/** Per scored file, whether its CLIP half holds a vector. */
const clipHalves = (ctx) =>
    Object.fromEntries(
        Object.entries(ctx.runMlSort.mock.calls[0][0]).map(([name, v]) => [name, v.slice(64).some((x) => x !== 0)])
    );

describe('files with the 64 hand-made numbers but no CLIP vector (H1)', () => {
    it.each([
        ['none of them has one: the folder was sorted with CLIP off', []],
        ['one lacks it: a new file that was only looked at', ['a.jpg']],
    ])('are extracted before the sort: %s', async (_name, withClip) => {
        const ctx = makeViewer({ cached: ['a.jpg', 'b.jpg'], withClip });
        await handleSortByPrediction.call(ctx);
        expect(clipHalves(ctx)).toEqual({ 'a.jpg': true, 'b.jpg': true });
        expect(ctx.applyPredictionSortResult).toHaveBeenCalledOnce();
    });

    it.each([
        ['every vector is in memory', { withClip: ['a.jpg', 'b.jpg'] }],
        ['CLIP is off', { enableClipFeatures: false }],
        ['the CLIP model could not be loaded, so no run could add one', { clipWorkerReady: false }],
    ])('no extraction runs when %s', async (_name, overrides) => {
        const ctx = makeViewer({ cached: ['a.jpg', 'b.jpg'], ...overrides });
        await handleSortByPrediction.call(ctx);
        expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();
        expect(ctx.applyPredictionSortResult).toHaveBeenCalledOnce();
    });

    it('a file with no numbers at all is still extracted with CLIP off', async () => {
        const ctx = makeViewer({ cached: ['a.jpg'], enableClipFeatures: false });
        await handleSortByPrediction.call(ctx);
        expect(ctx.startBackgroundFeatureExtraction).toHaveBeenCalledOnce();
    });
});

describe('the model is reset while the AI sort runs (C09)', () => {
    /** A sort stopped in its extraction phase, its model trained already. */
    async function sortInExtraction() {
        const started = deferred();
        const gate = deferred();
        const ctx = makeViewer({
            startBackgroundFeatureExtraction: vi.fn(async () => {
                started.resolve();
                await gate.promise;
                ctx.featureCache.set('/open/a.jpg', features());
            }),
        });
        const sort = handleSortByPrediction.call(ctx);
        await started.promise;
        const finish = async () => {
            gate.resolve();
            await sort;
        };
        return { ctx, finish };
    }
    const notes = (ctx) => ctx.showNotification.mock.calls.map(([text]) => text);

    it('the CLIP switch cancels the sort: it would score with an emptied model', async () => {
        const { ctx, finish } = await sortInExtraction();
        extract('_onClipToggleChanged').call(ctx, false);
        await finish();
        expect(ctx.runMlSort).not.toHaveBeenCalled();
        expect(notes(ctx)).toEqual(['Sorting cancelled']);
        expect(ctx.isPredictionSorting).toBe(false);
    });

    it("leaves another owner's sort alone", () => {
        const ctx = makeViewer();
        const similarity = new AbortController();
        ctx.sorting = { owner: 'similarity', abort: () => similarity.abort() };
        ctx.resetMlModel();
        expect(similarity.signal.aborted).toBe(false);
        expect(ctx.mlWorker.postMessage).toHaveBeenCalledWith({ type: 'reset' });
    });

    it('control: a sort that nobody disturbs scores and applies', async () => {
        const { ctx, finish } = await sortInExtraction();
        await finish();
        expect(ctx.runMlSort).toHaveBeenCalledOnce();
        expect(ctx.applyPredictionSortResult).toHaveBeenCalledOnce();
    });
});

describe('a file that CLIP cannot read (H1)', () => {
    /** Runs the real extraction over b.jpg, whose features are cached and whose CLIP vector never comes. */
    async function sortTimes(sorts, overrides = {}) {
        const extraction = extract('startBackgroundFeatureExtraction');
        const clipAsked = vi.fn();
        const ctx = makeViewer({
            cached: ['a.jpg', 'b.jpg'],
            withClip: ['a.jpg'],
            startBackgroundFeatureExtraction: vi.fn(extraction),
            extractClipEmbedding: async (path) => (clipAsked(path), null),
            enqueueFeatureExtraction: async () => {},
            loadMediaAsImageData: async () => ({}),
            calculateFeaturePriority: () => 0,
            awaitExtractionGate: async () => {},
            recordExtractionCompletion: vi.fn(),
            showBackgroundExtractionProgress: vi.fn(),
            hideBackgroundExtractionProgress: vi.fn(),
            formatElapsed: () => '',
            _scheduleClipUnload: vi.fn(),
            requestPredictionScores: vi.fn(),
            extractionRunId: 0,
            extractionResumeTimer: null,
            extractionResumeResolve: null,
            ...overrides,
        });
        ctx.featureCacheStore.finishExtractionRun ??= async () => {};
        for (let i = 0; i < sorts; i++) await handleSortByPrediction.call(ctx);
        return { ctx, clipAsked };
    }

    it('is tried twice, since another program may have held it, then no more before each sort', async () => {
        const { ctx, clipAsked } = await sortTimes(4);
        expect(clipAsked.mock.calls).toEqual([['/open/b.jpg'], ['/open/b.jpg']]);
        expect(ctx.applyPredictionSortResult).toHaveBeenCalledTimes(4);

        ctx.resetMlModel(); // Rebuild model, or CLIP off and on
        await handleSortByPrediction.call(ctx);
        expect(clipAsked).toHaveBeenCalledTimes(3);
    });

    it('is tried again when the model was unloaded meanwhile: that says nothing about the file', async () => {
        const asked = vi.fn();
        await sortTimes(3, {
            async extractClipEmbedding(path) {
                asked(path);
                this.clipWorkerReady = false;
                return null;
            },
            async initClipModel() {
                this.clipWorkerReady = true;
            },
        });
        expect(asked).toHaveBeenCalledTimes(3);
    });

    it("is tried by the sort itself, however often the similarity sort's extraction failed on it", async () => {
        const { ctx, clipAsked } = await sortTimes(0);
        for (let i = 0; i < 2; i++) await ctx.startBackgroundFeatureExtraction();
        await vi.waitFor(() => expect(clipAsked).toHaveBeenCalledTimes(2));
        await handleSortByPrediction.call(ctx);
        expect(clipAsked).toHaveBeenCalledTimes(3);
    });

    it('is not taken for unreadable by a run with CLIP off', async () => {
        const { ctx } = await sortTimes(2, { cached: ['a.jpg'], enableClipFeatures: false });
        expect(ctx._clipFailures.has(ctx.mediaFiles[1])).toBe(false);
    });
});
