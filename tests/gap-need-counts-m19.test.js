// Catches M19: the sort button never asks for a negative number of likes or dislikes.
import { describe, it, expect } from 'vitest';
import { extract } from './feature-cache-harness.js';

const updateSortPredictionButton = extract('updateSortPredictionButton');

describe('M19: the AI sort button while more ratings are needed', () => {
    it.each([
        [5, 1, 'Need 0+ likes, 2+ dislikes'],
        [1, 5, 'Need 2+ likes, 0+ dislikes'],
    ])('with %i likes and %i dislikes it says "%s"', (positiveCount, negativeCount, text) => {
        const label = { textContent: '' };
        const ctx = {
            sortPredictionBtn: { style: {}, disabled: false, title: '', querySelector: () => label },
            isTournamentMode: false,
            isMlEnabled: true,
            isSortedByPrediction: false,
            mlWorker: {},
            mlStats: { isReady: false, positiveCount, negativeCount },
            mediaFiles: [{ name: 'a.jpg', path: 'photos/a.jpg' }],
            _updateResortChip: () => {},
        };

        updateSortPredictionButton.call(ctx);

        expect(label.textContent).toBe(text);
    });
});
