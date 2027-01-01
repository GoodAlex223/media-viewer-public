// Catches M08: the version probe is retried once after a crash, never again on the next respawn.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';

const savedWorker = globalThis.Worker;
let workers;

class FakeWorker {
    constructor() {
        this.posted = [];
        workers.push(this);
    }
    addEventListener() {}
    removeEventListener() {}
    terminate() {}
    postMessage(msg) {
        this.posted.push(msg);
    }
}

beforeEach(() => {
    workers = [];
    globalThis.Worker = FakeWorker;
});

afterEach(() => {
    globalThis.Worker = savedWorker;
});

describe('_probeFeatureVersion: one retry only (M08)', () => {
    it('does not probe the worker that replaces a crashed retry', async () => {
        const ctx = {
            featureWorkerCount: 1,
            featureWorkers: [],
            featurePendingTasks: new Map(),
            featureCacheStore: { startAutoSave: vi.fn() },
            shutdownFeaturePool: vi.fn(),
            handleFeatureWorkerMessage: vi.fn(),
            dispatchNextFeatureTask: vi.fn(),
            // The real respawn: each new worker gets its own onerror, so a second crash respawns again.
            handleFeatureWorkerError: extract('handleFeatureWorkerError'),
            _probeFeatureVersion: extract('_probeFeatureVersion'),
        };
        const getVersion = { type: 'getVersion', data: {} };

        const ready = extract('initializeFeaturePool').call(ctx);
        workers[0].onerror(new Error('first crash'));
        await ready;
        expect(workers).toHaveLength(2);
        expect(workers[1].posted).toEqual([getVersion]); // the one retry

        workers[1].onerror(new Error('second crash'));
        expect(workers).toHaveLength(3);
        expect(ctx.featureWorkers[0]).toBe(workers[2]);
        expect(workers[2].posted).toEqual([]); // no further probe
    });
});
