// Catches M18: a score of exactly 0.6 is styled high, and one of exactly 0.4 medium.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';

const displayPredictionBadge = extract('displayPredictionBadge');

describe('M18: displayPredictionBadge at its thresholds', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it.each([
        [0.6, '60%', 'prediction-badge high'],
        [0.4, '40%', 'prediction-badge medium'],
    ])('styles a score of %s by the level it reaches', (score, text, className) => {
        const badge = { id: 'prediction-badge-single', className: '', textContent: '', style: {} };
        vi.stubGlobal('document', { getElementById: () => badge });

        displayPredictionBadge.call({ mlStats: { isReady: true } }, score, 'single');

        expect(badge.textContent).toBe(text);
        expect(badge.className).toBe(className);
    });
});
