// Catches M08: when training finishes, the open folder's files are sent to be scored with the new model.
import { describe, it, expect } from 'vitest';
import { extract } from './feature-cache-harness.js';

const handleMlWorkerMessage = extract('handleMlWorkerMessage');
const requestPredictionScores = extract('requestPredictionScores');

describe('M08: trainComplete', () => {
    it('asks the worker to score every file that has features', async () => {
        const posted = [];
        const features = { 'photos/a.jpg': [0.1, 0.2], 'photos/b.jpg': [0.3, 0.4] };
        const ctx = {
            isMlEnabled: true,
            mlWorker: { postMessage: (msg) => posted.push(msg) },
            mediaFiles: [
                { name: 'a.jpg', path: 'photos/a.jpg' },
                { name: 'b.jpg', path: 'photos/b.jpg' },
                { name: 'c.jpg', path: 'photos/c.jpg' }, // no features yet
            ],
            getCombinedFeatures: (filePath) => features[filePath] ?? null,
            _trainingCompleteCallback: null,
            requestPredictionScores,
        };

        handleMlWorkerMessage.call(ctx, {
            type: 'trainComplete',
            modelState: { weights: [1] },
            stats: { isReady: true, positiveCount: 3, negativeCount: 3, totalSamples: 6 },
        });
        await Promise.resolve();

        expect(posted).toEqual([
            { type: 'scoreAll', data: { allFeatures: { 'a.jpg': [0.1, 0.2], 'b.jpg': [0.3, 0.4] } } },
        ]);
    });
});
