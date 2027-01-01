// An <img> with no address reports complete: its empty picture was stored as a JPEG XL file's features (AI Pro hub, C11).
import { it, expect, vi, afterEach } from 'vitest';
import { extract, stubFeatureCacheStore } from './feature-cache-harness.js';

const prioritizeDisplayedFilesExtraction = extract('prioritizeDisplayedFilesExtraction');
const extractFeaturesFromMediaElement = extract('extractFeaturesFromMediaElement');

const saved = { document: globalThis.document, extractFeatures: globalThis.extractFeatures };
afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete globalThis[k];
        else globalThis[k] = v;
    }
});

async function runPriorityExtraction({ loaded }) {
    globalThis.extractFeatures = vi.fn(() => new Float32Array(64).fill(0.5));
    globalThis.document = {
        createElement: vi.fn(() => ({
            width: 0,
            height: 0,
            getContext: vi.fn(() => ({
                drawImage: vi.fn(),
                getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(16), width: 256, height: 256 })),
            })),
        })),
    };
    const file = { name: 'b.jxl', path: '/open/b.jxl', size: 4096, mtimeMs: 8000, type: 'image/jxl' };
    const ctx = {
        baseFolderPath: '/open',
        isMlEnabled: true,
        isCompareMode: false,
        isLoading: !loaded,
        mediaNavigationInProgress: !loaded,
        featureWorkers: [{}],
        mediaFiles: [file],
        currentIndex: 0,
        featureCache: new Map(),
        clipCache: new Map(),
        featureMetadata: new Map(),
        currentMedia: loaded
            ? {
                  tagName: 'IMG',
                  src: 'blob:b',
                  currentSrc: 'blob:b',
                  complete: true,
                  naturalWidth: 640,
                  naturalHeight: 480,
              }
            : { tagName: 'IMG', src: '', currentSrc: '', complete: true, naturalWidth: 0, naturalHeight: 0 },
        extractFeaturesFromMediaElement,
        loadMediaAsImageData: vi.fn(async () => ({ data: new Uint8ClampedArray(16), width: 256, height: 256 })),
        enqueueFeatureExtraction: vi.fn(async () => {}),
    };
    ctx.featureCacheStore = stubFeatureCacheStore(ctx);

    await prioritizeDisplayedFilesExtraction.call(ctx);
    return ctx;
}

it('no features are stored for a file from an img element that has no picture yet', async () => {
    const ctx = await runPriorityExtraction({ loaded: false });
    expect(ctx.featureCache.has('/open/b.jxl')).toBe(false);
});

it('control: features are stored for a file whose img element has loaded a picture', async () => {
    const ctx = await runPriorityExtraction({ loaded: true });
    expect(ctx.featureCache.has('/open/b.jxl')).toBe(true);
});
