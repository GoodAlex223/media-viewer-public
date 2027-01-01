// Catches M15: a free worker gets the queued file nearest to the one on screen, not the farthest.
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

// The message to the worker names no file, so each image gets its own width.
const image = (width) => ({ data: new Uint8ClampedArray(width * 4), width, height: 1 });

describe('dispatchNextFeatureTask: nearest first (M15)', () => {
    it('sends the queued tasks in priority order, whatever order they were queued in', () => {
        const host = makeHost(new FakeMain());
        const worker = host.featureWorkers[0];
        host.enqueueFeatureExtraction('photos/first.jpg', image(1), 0); // takes the only worker
        host.enqueueFeatureExtraction('photos/far.jpg', image(30), 30);
        host.enqueueFeatureExtraction('photos/near.jpg', image(10), 10);
        host.enqueueFeatureExtraction('photos/middle.jpg', image(20), 20);

        for (let i = 0; i < 3; i++) {
            const { id } = worker.posted[i].data;
            host.handleFeatureWorkerMessage(0, { type: 'result', id, features: new Array(64).fill(0.5) });
        }

        expect(worker.posted.map((m) => m.data.width)).toEqual([1, 10, 20, 30]);
    });
});
