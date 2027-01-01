// Catches M01: a worker that is only slow to start must not leave AI sorting switched off.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';

const initializeMlWorker = extract('initializeMlWorker');
const handleMlWorkerMessage = extract('handleMlWorkerMessage');
const updateSortPredictionButton = extract('updateSortPredictionButton');

class FakeMlWorker {
    postMessage() {}
    terminate() {}
}

describe('M01: the ML worker answers after the 5 s startup backstop', () => {
    beforeEach(() => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal('Worker', FakeMlWorker);
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('keeps ML on, so the late initComplete shows the AI sort button', async () => {
        const label = { textContent: '' };
        const ctx = {
            isMlEnabled: true,
            mlWorker: null,
            mlStats: null,
            _mlWorkerInitResolve: null,
            _initCompleteCallback: null,
            isTournamentMode: false,
            isSortedByPrediction: false,
            mediaFiles: [{ name: 'a.jpg', path: 'photos/a.jpg' }],
            sortPredictionBtn: { style: {}, disabled: false, title: '', querySelector: () => label },
            _updateResortChip: () => {},
            handleMlWorkerMessage,
            updateSortPredictionButton,
        };
        let settled = false;
        initializeMlWorker.call(ctx).then(() => (settled = true));

        await vi.advanceTimersByTimeAsync(5001);
        expect(settled).toBe(true); // the backstop fired

        ctx.mlWorker.onmessage({
            data: { type: 'initComplete', stats: { isReady: false }, modelVersion: 3, trainingConfigVersion: 1 },
        });

        expect(ctx.sortPredictionBtn.style.display).toBe('inline-flex');
        expect(ctx.isMlEnabled).toBe(true);
    });
});
