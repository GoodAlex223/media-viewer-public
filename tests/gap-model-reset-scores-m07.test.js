// Catches M07: scores from a model the worker threw away must not seed a tournament.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';

const handleMlWorkerMessage = extract('handleMlWorkerMessage');
const buildAiSeedingPairings = extract('buildAiSeedingPairings');

describe('M07: initComplete reports that the saved model was reset', () => {
    beforeEach(() => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('drops the old scores, so there is no AI seeding from them', () => {
        const ctx = {
            mediaFiles: [
                { name: 'a.jpg', path: 'photos/a.jpg' },
                { name: 'b.jpg', path: 'photos/b.jpg' },
            ],
            predictionScores: new Map([
                ['photos/a.jpg', 0.1],
                ['photos/b.jpg', 0.9],
            ]),
            mlModelState: { weights: [1] },
            _initCompleteCallback: null,
            _mlWorkerInitResolve: null,
            updateSortPredictionButton: () => {},
            requestPredictionScores: () => {},
        };
        expect(buildAiSeedingPairings.call(ctx)).toEqual([['photos/b.jpg', 'photos/a.jpg']]);

        handleMlWorkerMessage.call(ctx, {
            type: 'initComplete',
            stats: { isReady: false, positiveCount: 0, negativeCount: 0, totalSamples: 0 },
            modelWasReset: true,
            modelVersion: 3,
            trainingConfigVersion: 1,
        });

        expect(buildAiSeedingPairings.call(ctx)).toBeNull();
    });
});
