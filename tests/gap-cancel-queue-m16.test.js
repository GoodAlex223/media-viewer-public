// Catches M16: cancelling a background extraction rejects its queued files, so the run ends instead of hanging.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FakeMain, makeHost, makeFiles, openFolder, resetHarness, settle } from './feature-cache-harness.js';

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    resetHarness();
    vi.restoreAllMocks();
});

describe('cancelPendingFeatureExtractions: queued files (M16)', () => {
    it('a run cancelled with files still queued settles once the file in the worker is done', async () => {
        const main = new FakeMain();
        const host = makeHost(main);
        const worker = host.featureWorkers[0];
        await openFolder(main, host, 'folderA', makeFiles('folderA', 'a', 3));

        let ended = false;
        host.startBackgroundFeatureExtraction().then(() => {
            ended = true;
        });
        await settle();
        expect(worker.posted).toHaveLength(1); // one file in the worker
        expect(host.featureTaskQueue).toHaveLength(2); // two waiting

        host.cancelBackgroundExtraction();
        const { id } = worker.posted[0].data;
        host.handleFeatureWorkerMessage(0, { type: 'result', id, features: new Array(64).fill(0.5) });
        await settle();

        expect(worker.posted).toHaveLength(1); // the queued files were dropped
        expect(ended).toBe(true);
    });
});
