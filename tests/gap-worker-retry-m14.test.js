// Catches M14: a file that keeps failing in the worker is tried three times, then its extraction rejects.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FakeMain, makeHost, resetHarness } from './feature-cache-harness.js';

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    resetHarness();
    vi.restoreAllMocks();
});

describe('handleFeatureWorkerMessage: bounded retries (M14)', () => {
    it('rejects after the third failure and sends the file no more', async () => {
        const host = makeHost(new FakeMain());
        const worker = host.featureWorkers[0];
        const image = { data: new Uint8ClampedArray(4), width: 1, height: 1 };
        const outcome = host.enqueueFeatureExtraction('photos/a.jpg', image, 0).then(
            () => 'resolved',
            (err) => err.message
        );

        for (let attempt = 1; attempt <= 3; attempt++) {
            expect(worker.posted).toHaveLength(attempt);
            const { id } = worker.posted[attempt - 1].data;
            host.handleFeatureWorkerMessage(0, { type: 'error', id, message: 'bad pixels' });
        }

        expect(worker.posted).toHaveLength(3); // no fourth attempt
        expect(worker.busy).toBe(false);
        expect(await outcome).toBe('bad pixels');
    });
});
