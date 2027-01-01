'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../common');
const { loadScript, rows, cacheFolder } = require('./helper');

const D = 576;
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

test('K09: every file is scored without its metadata, dislikes too', () => {
    const RF = loadScript();
    const ctx = RF.buildContext(rows([{ 42: 10 }]), rows([{ 42: 20 }, { 42: 30 }]));
    const standard = Math.fround(RF.SCORING_DEFAULTS[42]);
    assert.deepEqual(
        [0, 1, 2].map((i) => ctx.scored[i * D + 42]),
        [standard, standard, standard]
    );
    assert.deepEqual(
        [0, 1, 2].map((i) => ctx.trained[i * D + 42]),
        [10, 20, 30]
    );
});

test('K10: 29 files in one class are too few, 30 in each are enough', async (t) => {
    const RF = loadScript();
    const [small, enough] = [cacheFolder(t, 29), cacheFolder(t, 30)];
    const status = async (like, dislike) => (await RF.measurePair({ like, dislike }, {}, () => ({}))).status;
    assert.match(await status(enough, small), /^too small/);
    assert.match(await status(small, enough), /^too small/);
    assert.equal(await status(enough, enough), 'measured');
});

test('K11: the largest group is placed first, so the folds come out even', () => {
    const RF = loadScript();
    for (const seed of SEEDS) {
        // A group of 4 and four single files, all likes, in 2 folds: 4 in one fold, then the four singles in the other.
        const folds = RF.assignFolds([0, 0, 0, 0, 1, 2, 3, 4], new Uint8Array(8).fill(1), 2, seed);
        assert.equal(folds.filter((f) => f === 0).length, 4, `seed ${seed}`);
    }
});

test('K12: a group with both classes keeps away from a fold full of dislikes', () => {
    const RF = loadScript();
    // Six dislikes go to fold 0. A like with four dislikes costs 1/1 + 10/10 there and 1/1 + 4/10 in fold 1.
    const labels = Uint8Array.from([0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
    const folds = RF.assignFolds([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1], labels, 2, 1);
    assert.notEqual(folds[0], folds[6]);
});

test('K13: when every step has too large a group, the strictest one is taken', () => {
    const RF = loadScript();
    // Three equal files are more than the 2 allowed at every step. The other two are at cosine 0.96: apart at 0.99.
    const files = [{ 64: 1 }, { 64: 1 }, { 64: 1 }, { 65: 1 }, { 65: 0.96, 66: 0.28 }];
    const { threshold, capped, groups, largestGroup } = RF.groupNearDuplicates(rows(files).vectors, 5);
    assert.deepEqual(
        { threshold, capped, groups, largestGroup },
        { threshold: 0.99, capped: true, groups: 3, largestGroup: 3 }
    );
});

test('K14: the first 60 are counted on the scores a sort would give', () => {
    const RF = loadScript();
    // As trained the like scores 0 + 10 and leads. As scored all have the same dim 42, so it is last of 61.
    const ctx = RF.buildContext(rows([{ 0: 0, 42: 10 }]), rows(Array.from({ length: 60 }, () => ({ 0: 1, 42: 0 }))));
    const all = Array.from(ctx.labels, (_, i) => i);
    const result = RF.runLearner(ctx, ctx.labels, all, all, { fit: () => (x) => x[0] + x[42] }, 1);
    assert.equal(result.first60, 0);
    assert.equal(result.last60, 59);
});

test('K15: the learner without metadata never sees it', () => {
    const RF = loadScript();
    const ctx = RF.buildContext(rows([{ 42: 10 }]), rows([{ 42: 20 }]));
    const learner = RF.CONTEXT_LEARNERS['converged + z-scoring, metadata left out of training'];
    let seen;
    const fit = (X) => {
        seen = X[0][42];
        return () => 0;
    };
    RF.runLearner(ctx, ctx.labels, [0, 1], [0, 1], { ...learner, fit }, 1);
    assert.equal(seen, Math.fround(RF.SCORING_DEFAULTS[42])); // not the like's own 10
});

/** 12 likes, then 12 dislikes: number 0 is 1 for a like, and the CLIP half is a 1 in a place of its own (the id). */
function twelveEach(RF) {
    const file = (id) => ({ 0: id < 12 ? 1 : 0, [64 + id]: 1 });
    const ids = Array.from({ length: 24 }, (_, i) => i);
    for (const learner of [...Object.values(RF.MAIN_LEARNERS), ...Object.values(RF.CONTEXT_LEARNERS)]) {
        learner.fit = () => () => 0;
    }
    return RF.buildContext(rows(ids.slice(0, 12).map(file)), rows(ids.slice(12).map(file)));
}

test('K16: no file is ever held out and learned from, and a second repeat has other folds', () => {
    const RF = loadScript();
    const ctx = twelveEach(RF);
    const idOf = (x) => x.indexOf(1, 64) - 64;
    const heldOut = [];
    RF.MAIN_LEARNERS['app today'].fit = (X) => {
        const learned = X.map(idOf);
        const scored = new Set();
        heldOut.push(scored);
        return (x) => {
            assert.ok(!learned.includes(idOf(x)), `file ${idOf(x)} is in both parts`);
            scored.add(idOf(x));
            return 0;
        };
    };
    // Folds of 4 likes and 4 dislikes leave 8 of each to learn from, all of which the curve takes.
    RF.evaluateContext(ctx, { folds: 3, repeats: 2, trials: 3, sizes: [8] });
    const folds = heldOut.slice(0, 6).map((ids) => [...ids].sort((a, b) => a - b).join(' '));
    assert.notDeepEqual(folds.slice(0, 3), folds.slice(3));
});

test('K17: the shuffled-label control fails when a single learner still finds the labels', (t) => {
    const RF = loadScript();
    const ctx = twelveEach(RF);
    // A shuffle that changes nothing: the control's labels are the real ones, and one learner reads them.
    t.mock.method(C, 'shuffle', (list) => list.slice());
    RF.MAIN_LEARNERS['app + z-scoring'].fit = () => (x) => x[0];
    const { shuffled } = RF.evaluateContext(ctx, { folds: 3, repeats: 1, trials: 2, sizes: [3] });
    assert.deepEqual(shuffled.rows, { 'app today': 0.5, 'app + z-scoring': 1, 'converged + z-scoring': 0.5 });
    assert.equal(shuffled.ok, false);
});
