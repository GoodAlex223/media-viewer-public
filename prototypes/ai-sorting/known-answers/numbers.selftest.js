'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../common');
const { standardiser, trainStandardisedFit, knnFit } = require('../bench');
const { loadScript } = require('./helper');

const RF = loadScript();
const near = (actual, expected, what) =>
    assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual}, not ${expected}`);

test('K01: a tie counts half in ROC AUC', () => {
    // Pairs of a like (0.9, 0.5) and a dislike (0.5, 0.1): won, won, tied, won = 3.5 of 4.
    near(C.rocAuc([0.9, 0.5, 0.5, 0.1], [1, 1, 0, 0]), 0.875, 'AUC');
});

test('K02: the 95% interval for 4 and for 10 folds', () => {
    // Mean 2, squares 9 + 1 + 1 + 1 = 12, 12 / 3 = 4, sqrt(4 / 4) = 1, so half the width is t(3) = 3.182.
    const four = RF.pairedStats([5, 1, 1, 1]);
    near(four.low, 2 - 3.182, 'low of 4');
    near(four.high, 2 + 3.182, 'high of 4');
    // Mean 1, squares 81 + 9 = 90, 90 / 9 = 10, sqrt(10 / 10) = 1, so half the width is t(9) = 2.262.
    near(RF.pairedStats([10, 0, 0, 0, 0, 0, 0, 0, 0, 0]).high, 1 + 2.262, 'high of 10');
});

test('K03: a list shorter than 60 counts all its dislikes', () => {
    assert.equal(RF.dislikesInLast([0.9, 0.5, 0.1], [0, 1, 0], 60, 1), 2);
});

test('K04: the gain is the learner minus today', () => {
    const fold = (auc, first60, last60) => ({ auc, aucAsTrained: auc, first60, last60, fitMs: 1 });
    const { deltaVsToday } = RF.summarise(
        [fold(0.75, 30, 20), fold(0.75, 30, 20)],
        [fold(0.5, 20, 25), fold(0.5, 20, 25)]
    );
    near(deltaVsToday.auc.mean, 0.25, 'AUC'); // 0.75 - 0.5
    near(deltaVsToday.first60.mean, 10, 'first 60'); // 30 - 20
    near(deltaVsToday.last60.mean, -5, 'last 60'); // 20 - 25
});

test('K05: a column that never changes is not divided by its spread of 0', () => {
    // Column 1: mean 5, spread 0, taken as 1. Column 2: mean 2, spread sqrt((1 + 1) / 2) = 1.
    const z = standardiser([
        [5, 1],
        [5, 3],
    ]);
    assert.deepEqual([...z([5, 3])], [0, 1]);
    assert.deepEqual([...z([6, 1])], [1, -1]);
});

test('K06: a held-out file is scaled like the training files', () => {
    // Once scaled, likes are at +1 and dislikes at -1: a like scores above one half and a dislike below it.
    const X = Array.from({ length: 20 }, (_, i) => [i < 10 ? 1002 : 1000]);
    const score = trainStandardisedFit(
        X,
        X.map(([x]) => (x === 1002 ? 1 : -1))
    );
    assert.ok(score([1002]) > 0.5, `like: ${score([1002])}`);
    assert.ok(score([1000]) < 0.5, `dislike: ${score([1000])}`);
});

test('K07: the three nearest files of each class count', () => {
    // To [1, 0]: three likes at cosine 1 and three at -1, all dislikes at 0. Nearest three: 1 - 0 = 1.
    const X = [
        [1, 0],
        [1, 0],
        [1, 0],
        [-1, 0],
        [-1, 0],
        [-1, 0],
        [0, 1],
        [0, 1],
        [0, 1],
    ];
    near(knnFit(X, [1, 1, 1, 1, 1, 1, -1, -1, -1])([1, 0]), 1, 'score');
});

test('K08: the candidate with the larger gain is judged, and each number keeps its place', () => {
    const gain = (mean) => ({
        auc: { mean, low: mean - 0.01, high: mean + 0.01 },
        first60: { mean: 1, low: 0, high: 2 },
    });
    const main = {
        'app + z-scoring': { deltaVsToday: gain(0.08) },
        'converged + z-scoring': { deltaVsToday: gain(0.05) },
    };
    const input = RF.verdictInput({ label: 'A', likes: 10, dislikes: 30, result: { main, shuffled: { ok: true } } });
    assert.equal(input.likeShare, 0.25); // 10 / 40
    assert.equal(input.candidates['app + z-scoring'].auc.mean, 0.08);
    assert.equal(input.candidates['converged + z-scoring'].auc.mean, 0.05);
    const [context] = RF.verdict([input]).perContext;
    assert.equal(context.best, 'app + z-scoring');
    assert.equal(context.gain, 0.08);
});
