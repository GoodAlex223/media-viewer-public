// Catches M19: a model is ready only with at least 3 samples of BOTH classes, never with 3 of one class alone.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { OnlineLogisticRegression } = require('../ml-model');

const train = (likes, dislikes) => {
    const model = new OnlineLogisticRegression(4);
    for (let i = 0; i < likes; i++) {
        model.update([1, 0, 0, 0], 1);
    }
    for (let i = 0; i < dislikes; i++) {
        model.update([0, 1, 0, 0], 0);
    }
    return model;
};

describe('a model short of one class is not ready (M19)', () => {
    it.each([
        [3, 0],
        [3, 2],
        [0, 3],
        [2, 3],
    ])('%i likes and %i dislikes: not ready', (likes, dislikes) => {
        const model = train(likes, dislikes);
        expect(model.positiveCount).toBe(likes);
        expect(model.negativeCount).toBe(dislikes);
        expect(model.hasEnoughSamples()).toBe(false);
        expect(model.getStats().isReady).toBe(false);
    });

    it('3 likes and 3 dislikes: ready', () => {
        expect(train(3, 3).getStats().isReady).toBe(true);
    });
});
