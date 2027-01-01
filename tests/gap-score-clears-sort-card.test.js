// A background scoring reply used to remove the progress card, with its Cancel button, of a sort still running.
import { describe, it, expect, vi } from 'vitest';
import { extract } from './feature-cache-harness.js';
import { SortState } from '../core/sorting.js';

const handleMlWorkerMessage = extract('handleMlWorkerMessage');

function scoreCompleteWith(sorting, isPredictionSorting) {
    const ctx = {
        sorting,
        isPredictionSorting,
        mediaFiles: [],
        predictionScores: new Map(),
        clearProgressNotification: vi.fn(),
        updatePredictionBadges: () => {},
    };
    handleMlWorkerMessage.call(ctx, { type: 'scoreComplete', scores: {} });
    return ctx;
}

describe('scoreComplete and the shared progress card', () => {
    it('control: with no sort running it clears the scoring text', () => {
        const ctx = scoreCompleteWith(new SortState(), false);
        expect(ctx.clearProgressNotification).toHaveBeenCalledTimes(1);
    });

    it('leaves the card of a running sort alone', () => {
        const sorting = new SortState();
        sorting.begin('ai-sort', new AbortController());
        const ctx = scoreCompleteWith(sorting, true);
        expect(ctx.clearProgressNotification).not.toHaveBeenCalled();
    });
});
