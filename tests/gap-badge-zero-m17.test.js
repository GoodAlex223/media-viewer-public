// Catches M17: a prediction score of exactly 0 is a score, so its badge shows 0%.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';

const displayPredictionBadge = extract('displayPredictionBadge');

describe('M17: displayPredictionBadge with a score of 0', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('shows 0% instead of hiding the badge', () => {
        const badge = { id: 'prediction-badge-single', className: '', textContent: '87%', style: { display: 'none' } };
        vi.stubGlobal('document', { getElementById: () => badge });

        displayPredictionBadge.call({ mlStats: { isReady: true } }, 0, 'single');

        expect(badge.style.display).toBe('block');
        expect(badge.textContent).toBe('0%');
        expect(badge.className).toBe('prediction-badge low');
    });
});
