// compare-queue.js (G2, plan docs/planning/plans/2026-11-16_g2-compare-special-move-place.md): the cursor of
// compare mode's queue with no sort, after a special move, its undo, and Next/Previous. Each expected value is
// worked out by hand from the list in its comment; a pair is the files at `cursor` and `cursor + 1`.
import { describe, it, expect } from 'vitest';
import * as CompareQueue from '../compare-queue.js';

describe('cursorAfterSpecialMove', () => {
    it.each([
        // a b [c d] e f, left c moved → a b d e f: the partner d slides left, e joins
        ['left file moved mid-list', 2, 5, 2, 2],
        // a b [c d] e f, right d moved → a b c e f: the partner c stays left, e joins
        ['right file moved mid-list', 2, 5, 2, 2],
        // a b c [d e], left d moved → a b c e: nothing follows the partner e, so c|e
        ['left file of the last pair', 3, 4, 3, 2],
        // a b c [d e], right e moved → a b c d: nothing follows the partner d, so c|d
        ['right file of the last pair', 3, 4, 3, 2],
        // [a b], a moved → b: one file left (the caller switches to single view)
        ['one file left', 0, 1, 0, 0],
        // the partner is not in the list: keep the cursor, clamped so a pair exists (a b c d → cursor ≤ 2)
        ['partner absent', -1, 4, 3, 2],
        ['partner absent, cursor in range', -1, 4, 1, 1],
    ])('%s', (_name, partnerIndex, length, cursor, expected) => {
        expect(CompareQueue.cursorAfterSpecialMove(partnerIndex, length, cursor)).toBe(expected);
    });
});

describe('planSpecialUndo', () => {
    it.each([
        // a b [c d] e f, left c moved → a b d e f; undo puts c back at 2 → a b c d e f, pair c|d
        [
            'left, order unchanged',
            { side: 'left', movedIndex: 2, listUnchanged: true, partnerIndex: 2, length: 5 },
            2,
            2,
        ],
        // a b [c d] e f, right d moved → a b c e f; undo puts d back at 3 → a b c d e f, pair c|d
        [
            'right, order unchanged',
            { side: 'right', movedIndex: 3, listUnchanged: true, partnerIndex: 2, length: 5 },
            3,
            2,
        ],
        // right d moved, then a re-sort → c a b e f; d goes right after its partner → c d a b e f, pair c|d
        [
            'right, order changed',
            { side: 'right', movedIndex: 3, listUnchanged: false, partnerIndex: 0, length: 5 },
            1,
            0,
        ],
        // left c moved, then a re-sort → a b e f d; c goes right before its partner → a b e f c d, pair c|d
        [
            'left, order changed',
            { side: 'left', movedIndex: 2, listUnchanged: false, partnerIndex: 4, length: 5 },
            4,
            4,
        ],
        // AI-sorted pairs are not neighbours: high b of b|d moved from a b c d e → a c d e (d at 2); back at 1,
        // d moves to 3, and the cursor is the lower of the two indices
        [
            'order unchanged, partner not adjacent',
            { side: 'left', movedIndex: 1, listUnchanged: true, partnerIndex: 2, length: 4 },
            1,
            1,
        ],
        // the partner has left the list: the recorded index, clamped to the end (a b c d → a b c d x), and the
        // cursor clamped so a pair exists (≤ 3)
        [
            'partner absent, index past the end',
            { side: 'right', movedIndex: 9, listUnchanged: false, partnerIndex: -1, length: 4 },
            4,
            3,
        ],
        [
            'partner absent, index in range',
            { side: 'left', movedIndex: 1, listUnchanged: false, partnerIndex: -1, length: 4 },
            1,
            1,
        ],
    ])('%s', (_name, args, insertAt, cursor) => {
        expect(CompareQueue.planSpecialUndo(args)).toEqual({ insertAt, cursor });
    });
});

describe('planSpecialUndo after the partner moved with no new order (PR #102 review #1)', () => {
    it.each([
        // left c moved from a b [c d] e f g h, then d e moved to the end with no new order: a b f g h d e (d at 5), the
        // shape a pair undo left before its own fix (PR #102 round 3). The caller sees the partner off its recorded
        // index and passes listUnchanged false: c goes right before d → a b f g h c d e, pair c|d
        [
            'partner pushed to the end',
            { side: 'left', movedIndex: 2, listUnchanged: false, partnerIndex: 5, length: 7 },
            5,
            5,
        ],
        // left c moved from a b [c d] e f, then a left the list: b d e f (d at 1); c before d → b c d e f, pair c|d
        [
            'a file before the pair left the list',
            { side: 'left', movedIndex: 2, listUnchanged: false, partnerIndex: 1, length: 4 },
            1,
            1,
        ],
    ])('%s', (_name, args, insertAt, cursor) => {
        expect(CompareQueue.planSpecialUndo(args)).toEqual({ insertAt, cursor });
    });
});

describe('cursorAfterPairRemoval', () => {
    it.each([
        // a b [c d] e f g h → a b e f g h: the next two files slid into place
        ['mid-list', 2, 6, 2],
        // a b [c d] e f → a b e f: the last pair slid in
        ['the pair before the last', 2, 4, 2],
        // a b [c d] e → a b e: one file left after it, so it pairs with the one before it
        ['odd: one file after', 2, 3, 1],
        // a b c d [e f] → a b c d: nothing after, so the wrap (not a replay of c|d)
        ['even: the last pair', 4, 4, 0],
        // [a b] c → c: fewer than two files (the caller switches to single view)
        ['one file left', 0, 1, 0],
    ])('%s', (_name, cursor, length, expected) => {
        expect(CompareQueue.cursorAfterPairRemoval(cursor, length)).toBe(expected);
    });
});

// G4: a file skipped at render (missing on disk, or an undecodable JXL) leaves its partner on screen, as a special
// move does; with both gone, the pair rating's rule.
describe('cursorAfterSkip', () => {
    it.each([
        // a b c d [e f], f missing → a b c d e: nothing follows the partner e, so d|e (not the wrap to a|b)
        ['the last pair, right file missing', 4, 4, 5, 3],
        // a b c d [e f], e missing → a b c d f: nothing follows the partner f, so d|f
        ['the last pair, left file missing', 4, 4, 5, 3],
        // a b [c d] e f, d missing → a b c e f: the partner c stays left, e joins
        ['mid-list, right file missing', 2, 2, 5, 2],
        // a b [c d] e f, c missing → a b d e f: the partner d slides left, e joins (today's cursor, unchanged)
        ['mid-list, left file missing', 2, 2, 5, 2],
        // a b c d [e f], both missing → a b c d: the wrap, as after a pair rating
        ['the last pair, both missing', 4, -1, 4, 0],
        // a b [c d] e f, both missing → a b e f: the next two files slid into place
        ['mid-list, both missing', 2, -1, 4, 2],
        // a b c [d e] (an odd list's last pair), e missing → a b c d: c|d
        ["an odd list's last pair, right file missing", 3, 3, 4, 2],
    ])('%s', (_name, pairIndex, partnerIndex, length, expected) => {
        expect(CompareQueue.cursorAfterSkip(pairIndex, partnerIndex, length)).toBe(expected);
    });
});

describe('planPairUndo', () => {
    // A rating's two history entries: the first carries the order generation and the AI pair number.
    const entries = (firstSide, firstIndex, secondIndex, { gen = 7, pair = 3 } = {}) => [
        { name: 'first', compareSide: firstSide, listIndex: firstIndex, orderGeneration: gen, prevPairIndex: pair },
        { name: 'second', compareSide: firstSide === 'left' ? 'right' : 'left', listIndex: secondIndex },
    ];
    const plan = ([first, second], length, gen = 7) => {
        const p = CompareQueue.planPairUndo(first, second, gen, length);
        return {
            left: p.left.name,
            right: p.right.name,
            inserts: p.inserts.map((i) => `${i.side}@${i.at}`),
            cursor: p.cursor,
            pairIndex: p.pairIndex,
        };
    };

    it.each([
        // a b [c d] e f g h rated from the left → a b e f g h; back at 2 and 3 → a b c d e f g h, pair c|d
        ['no sort, rated from the left', entries('left', 2, 3), 6, 7, ['first', 'second', ['left@2', 'right@3'], 2, 3]],
        // the same pair rated from the right: the right file's entry is first, and the sides still come back
        [
            'no sort, rated from the right',
            entries('right', 3, 2),
            6,
            7,
            ['second', 'first', ['left@2', 'right@3'], 2, 3],
        ],
        // AI-sorted: b (high, left) and g (low, right) of a…h are not neighbours; back at 1 and 6, the lower first
        ['AI pair, left lower', entries('left', 1, 6), 6, 7, ['first', 'second', ['left@1', 'right@6'], 1, 3]],
        ['AI pair, right lower', entries('left', 5, 2), 6, 7, ['first', 'second', ['right@2', 'left@5'], 2, 3]],
        // a re-sort since the rating: the end, left then right (as before G2), and the pair number left alone
        ['order changed', entries('left', 2, 3), 6, 8, ['first', 'second', ['left@6', 'right@7'], 6, null]],
        // a file left the list with no history: each index clamped, the two still together
        ['indices past the end', entries('left', 6, 7), 5, 7, ['first', 'second', ['left@5', 'right@6'], 5, 3]],
        // no recorded place (an entry from before G2): the end, and no pair number
        [
            'no recorded place',
            [
                { name: 'first', compareMode: true },
                { name: 'second', compareMode: true },
            ],
            6,
            7,
            ['first', 'second', ['left@6', 'right@7'], 6, null],
        ],
    ])('%s', (_name, pair, length, gen, [left, right, inserts, cursor, pairIndex]) => {
        expect(plan(pair, length, gen)).toEqual({ left, right, inserts, cursor, pairIndex });
    });
});

describe('nextPairCursor', () => {
    it.each([
        // even length: every step is +2, and the wrap comes after the last pair (as before G2)
        [0, 6, 2],
        [2, 6, 4],
        [4, 6, 0],
        // odd length: a b [c d] e → [d e] shows e, then the wrap
        [2, 5, 3],
        [3, 5, 0],
        [0, 3, 1],
        [1, 3, 0],
        [0, 2, 0],
        // a cursor past the end (a stale one) wraps
        [7, 5, 0],
    ])('from %i of %i files → %i', (cursor, length, expected) => {
        expect(CompareQueue.nextPairCursor(cursor, length)).toBe(expected);
    });
});

describe('previousPairCursor', () => {
    it.each([
        // even length: every step is -2, and the wrap comes before the first pair (as before G2)
        [4, 6, 2],
        [2, 6, 0],
        [0, 6, 4],
        // odd cursor: a [b c] d e → [a b] shows a, then the wrap
        [1, 5, 0],
        [0, 5, 3],
        [3, 5, 1],
        [1, 3, 0],
        [0, 3, 1],
        [0, 2, 0],
    ])('from %i of %i files → %i', (cursor, length, expected) => {
        expect(CompareQueue.previousPairCursor(cursor, length)).toBe(expected);
    });
});

// G2 rating-data tail, member 4: a pair is its two entries by tag, never two compareMode entries that happen to be on top.
describe('isPairOnTop', () => {
    const rating = () => {
        const first = { compareMode: true, actionType: 'like' };
        return [first, { compareMode: true, actionType: 'dislike', pairOf: first }];
    };
    it("a rating's two entries", () => {
        expect(CompareQueue.isPairOnTop(rating())).toBe(true);
    });
    it("a special entry over a rating's second", () => {
        expect(CompareQueue.isPairOnTop([...rating(), { compareMode: true, actionType: 'special' }])).toBe(false);
    });
    it('an orphan primary (its second rename failed)', () => {
        expect(CompareQueue.isPairOnTop([...rating(), { compareMode: true, actionType: 'like' }])).toBe(false);
    });
    it('a lone leftover over an unrelated rating', () => {
        const [, lost] = rating();
        expect(CompareQueue.isPairOnTop([...rating(), lost])).toBe(false);
    });
    it('fewer than two entries', () => {
        expect(CompareQueue.isPairOnTop([])).toBe(false);
        expect(CompareQueue.isPairOnTop([rating()[1]])).toBe(false);
    });
});

// G2 rating-data tail, member 3: where the one file of a pair undo that came back goes. `listIndex` is each file's index
// before the rating; the list now lacks both.
describe('planLoneUndo', () => {
    const entries = (leftIndex, rightIndex) => {
        const left = { compareSide: 'left', listIndex: leftIndex, orderGeneration: 7, prevPairIndex: 2 };
        return { left, right: { compareSide: 'right', listIndex: rightIndex } };
    };
    it('the left came back: its own index', () => {
        const { left, right } = entries(3, 4);
        expect(CompareQueue.planLoneUndo({ back: left, lost: right, first: left }, 7, 6)).toEqual({
            at: 3,
            pairIndex: 2,
        });
    });
    it('the right came back with the left before it: one less', () => {
        const { left, right } = entries(3, 4);
        expect(CompareQueue.planLoneUndo({ back: right, lost: left, first: left }, 7, 6).at).toBe(3);
    });
    it('the right came back with the left after it: its own index', () => {
        const { left, right } = entries(5, 2);
        expect(CompareQueue.planLoneUndo({ back: right, lost: left, first: left }, 7, 6).at).toBe(2);
    });
    it('after a re-sort: the end, and the pair number left alone', () => {
        const { left, right } = entries(3, 4);
        expect(CompareQueue.planLoneUndo({ back: left, lost: right, first: left }, 8, 6)).toEqual({
            at: 6,
            pairIndex: null,
        });
    });
    it('clamped past the end', () => {
        const { left, right } = entries(9, 10);
        expect(CompareQueue.planLoneUndo({ back: left, lost: right, first: left }, 7, 4).at).toBe(4);
    });
});
