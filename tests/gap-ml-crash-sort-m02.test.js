// Catches M02: an ML worker crash during a prediction sort must reject the sort that waits on it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract, settle } from './feature-cache-harness.js';

const initializeMlWorker = extract('initializeMlWorker');
const handleMlWorkerMessage = extract('handleMlWorkerMessage');
const runMlSort = extract('runMlSort');

class FakeMlWorker {
    postMessage() {}
    terminate() {}
}

describe('M02: the ML worker crashes while a sort waits for its reply', () => {
    beforeEach(() => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubGlobal('Worker', FakeMlWorker);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('rejects the pending sort', async () => {
        const ctx = {
            isMlEnabled: true,
            mlWorker: null,
            mlStats: null,
            _mlSortResolve: null,
            _mlSortReject: null,
            _mlWorkerInitResolve: null,
            _initCompleteCallback: null,
            mediaFiles: [],
            updateSortPredictionButton: () => {},
            handleMlWorkerMessage,
        };
        const started = initializeMlWorker.call(ctx);
        ctx.mlWorker.onmessage({
            data: { type: 'initComplete', stats: { isReady: false }, modelVersion: 3, trainingConfigVersion: 1 },
        });
        await started;

        let outcome = 'pending';
        runMlSort.call(ctx, { 'a.jpg': [1, 2] }, 1).then(
            () => (outcome = 'resolved'),
            (err) => (outcome = err.message)
        );
        ctx.mlWorker.onerror(new Error('boom'));
        await settle();

        expect(outcome).toBe('ML worker crashed');
    });
});
