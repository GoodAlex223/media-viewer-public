// Catches M21: an init whose saved model is incompatible replies modelWasReset: true, with a fresh empty model.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// The worker runs under importScripts('ml-model.js'): its globals are put in place before the require, as
// tests/ml-worker.test.js does.
const {
    OnlineLogisticRegression,
    ML_MODEL_VERSION,
    DEFAULT_FEATURE_DIM,
    TRAINING_CONFIG_VERSION,
} = require('../ml-model.js');

const posted = [];
globalThis.OnlineLogisticRegression = OnlineLogisticRegression;
globalThis.ML_MODEL_VERSION = ML_MODEL_VERSION;
globalThis.DEFAULT_FEATURE_DIM = DEFAULT_FEATURE_DIM;
globalThis.TRAINING_CONFIG_VERSION = TRAINING_CONFIG_VERSION;
globalThis.importScripts = () => {};
globalThis.self = { onmessage: null, postMessage: (m) => posted.push(m) };

require('../ml-worker.js');

/** The worker's reply to an init with `savedModel`. */
const init = (savedModel) => {
    posted.length = 0;
    globalThis.self.onmessage({ data: { type: 'init', data: { savedModel } } });
    expect(posted).toHaveLength(1);
    expect(posted[0].type).toBe('initComplete');
    return posted[0];
};

const savedModel = (overrides = {}) => ({
    ...new OnlineLogisticRegression().toJSON(),
    positiveCount: 5,
    negativeCount: 4,
    totalSamples: 9,
    ...overrides,
});

let warnSpy;
beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
    warnSpy.mockRestore();
});

describe('ml-worker init with a saved model (M21)', () => {
    it.each([
        ['version', { version: ML_MODEL_VERSION + 1 }],
        ['feature dimension', { featureDim: DEFAULT_FEATURE_DIM + 1 }],
    ])('reports a reset when the saved %s does not match', (_what, overrides) => {
        const reply = init(savedModel(overrides));
        expect(reply.modelWasReset).toBe(true);
        expect(reply.stats.totalSamples).toBe(0); // the saved model was not loaded
    });

    it('reports no reset when the saved model is restored', () => {
        const reply = init(savedModel());
        expect(reply.modelWasReset).toBe(false);
        expect(reply.stats.totalSamples).toBe(9);
    });
});
