// Catches M19: a file with cached features but no CLIP vector still gets its CLIP vector from a background run.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FakeMain, makeHost, makeFiles, openFolder, resetHarness } from './feature-cache-harness.js';

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    resetHarness();
    vi.restoreAllMocks();
});

describe('startBackgroundFeatureExtraction: half-cached files (M19)', () => {
    it('extracts the CLIP vector of a file whose features are already cached', async () => {
        const main = new FakeMain();
        const host = makeHost(main, { enableClipFeatures: true });
        const files = makeFiles('folderA', 'a', 1);
        await openFolder(main, host, 'folderA', files);
        host.featureCache.set(files[0].path, new Float32Array(64).fill(0.1));

        await host.startBackgroundFeatureExtraction();

        expect(host.clipCache.get(files[0].path)).toHaveLength(512);
        expect(host.featureWorkers[0].posted).toHaveLength(0); // its features are not computed again
    });
});
