// Catches M09: a score from the worker must reach the badge of its file, which looks it up by path.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';

const handleMlWorkerMessage = extract('handleMlWorkerMessage');
const updatePredictionBadges = extract('updatePredictionBadges');
const displayPredictionBadge = extract('displayPredictionBadge');

describe('M09: scoreComplete', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("shows the current file's new score on its badge", () => {
        vi.stubGlobal('document', {
            getElementById: () => null,
            createElement: () => ({ id: '', className: '', textContent: '', style: {} }),
        });
        const appended = [];
        const ctx = {
            mediaFiles: [{ name: 'a.jpg', path: 'photos/a.jpg' }],
            currentIndex: 0,
            predictionScores: new Map(),
            mlStats: { isReady: true },
            showPredictionBadges: true,
            isSortedByPrediction: true,
            isCompareMode: false,
            mediaContainer: { appendChild: (el) => appended.push(el) },
            sorting: { isRunning: () => false },
            clearProgressNotification: () => {},
            updatePredictionBadges,
            displayPredictionBadge,
        };

        handleMlWorkerMessage.call(ctx, { type: 'scoreComplete', scores: { 'a.jpg': 0.73 } });

        expect(appended.map((el) => el.textContent)).toEqual(['73%']);
        expect(ctx.predictionScores.get('photos/a.jpg')).toBe(0.73);
    });
});
