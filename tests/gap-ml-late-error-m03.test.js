// Catches M03: a late error from a replaced ML worker must not drop the newer worker's startup resolver.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';

const initializeMlWorker = extract('initializeMlWorker');
const handleMlWorkerMessage = extract('handleMlWorkerMessage');

class FakeMlWorker {
    postMessage() {}
    terminate() {}
}

describe('M03: the first ML worker errors after a second one replaced it', () => {
    beforeEach(() => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubGlobal('Worker', FakeMlWorker);
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("the second worker's initComplete settles the second call at once", async () => {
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
        initializeMlWorker.call(ctx);
        const firstWorker = ctx.mlWorker;
        let secondSettled = false;
        initializeMlWorker.call(ctx).then(() => (secondSettled = true));

        firstWorker.onerror(new Error('late'));
        await vi.advanceTimersByTimeAsync(0);
        expect(secondSettled).toBe(false); // the second worker has not answered yet

        ctx.mlWorker.onmessage({
            data: { type: 'initComplete', stats: { isReady: false }, modelVersion: 3, trainingConfigVersion: 1 },
        });
        await vi.advanceTimersByTimeAsync(0); // no time passes, so the 5 s backstop cannot be what settles it

        expect(secondSettled).toBe(true);
    });
});
