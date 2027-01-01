// A worker that crashed while it held a file used to lose that file's task, which then never settled: the extraction
// run, and an AI sort waiting for it, hung.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FakeMain, makeHost, resetHarness, settle, extract } from './feature-cache-harness.js';

const savedWorker = globalThis.Worker;

class FakeWorker {
    constructor() {
        this.posted = [];
    }
    postMessage(msg) {
        this.posted.push(msg);
    }
    terminate() {}
}

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    globalThis.Worker = FakeWorker;
});

afterEach(() => {
    globalThis.Worker = savedWorker;
    resetHarness();
    vi.restoreAllMocks();
});

describe('handleFeatureWorkerError: the task in the crashed worker', () => {
    it('settles the task or sends it to the new worker', async () => {
        const host = makeHost(new FakeMain());
        host.handleFeatureWorkerError = extract('handleFeatureWorkerError');
        const image = { data: new Uint8ClampedArray(4), width: 1, height: 1 };
        let settled = false;
        const done = () => {
            settled = true;
        };
        host.enqueueFeatureExtraction('photos/a.jpg', image, 0).then(done, done);

        host.handleFeatureWorkerError(0, new Error('worker crashed'));
        await settle();

        const resent = host.featureWorkers[0].posted.length > 0;
        expect(settled || resent).toBe(true);
    });

    it('fails the file after three crashes, and the files after it go on', async () => {
        const host = makeHost(new FakeMain());
        host.handleFeatureWorkerError = extract('handleFeatureWorkerError');
        const image = { data: new Uint8ClampedArray(4), width: 1, height: 1 };
        const first = host.enqueueFeatureExtraction('photos/a.jpg', image, 0).catch((err) => err.message);
        const second = host.enqueueFeatureExtraction('photos/b.jpg', image, 1);
        for (let i = 0; i < 3; i++) host.handleFeatureWorkerError(0, new Error('worker crashed'));
        expect(await first).toBe('feature worker crashed');
        const { id } = host.featureWorkers[0].posted[0].data;
        host.handleFeatureWorkerMessage(0, { type: 'result', id, features: new Array(64).fill(0.5) });
        expect(await second).toHaveLength(64);
    });

    it('leaves the file of another worker alone', () => {
        const host = makeHost(new FakeMain());
        host.handleFeatureWorkerError = extract('handleFeatureWorkerError');
        host.featureWorkers.push(new FakeWorker());
        const image = { data: new Uint8ClampedArray(4), width: 1, height: 1 };
        host.enqueueFeatureExtraction('photos/a.jpg', image, 0);
        host.enqueueFeatureExtraction('photos/b.jpg', image, 1); // the second worker's
        host.handleFeatureWorkerError(1, new Error('worker crashed'));
        expect([...host.featurePendingTasks.values()].map((t) => t.filePath)).toEqual(['photos/a.jpg', 'photos/b.jpg']);
        expect(host.featureWorkers[0].posted).toHaveLength(1);
        expect(host.featureWorkers[1].posted).toHaveLength(1);
    });
});
