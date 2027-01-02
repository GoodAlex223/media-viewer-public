import { describe, it, expect, vi } from 'vitest';
import {
    TournamentEngine,
    SwissStrategy,
    validateTournamentState,
    InvalidTournamentStateError,
} from '../tournament-engine.js';

function makeMockStrategy(pairSequence) {
    let idx = 0;
    const removed = new Set();
    const StrategyClass = function () {};
    StrategyClass.deserialize = vi.fn();

    const mock = {
        init: vi.fn(),
        getNextPair: vi.fn(() => {
            while (idx < pairSequence.length) {
                const pair = pairSequence[idx];
                if (!removed.has(pair[0]) && !removed.has(pair[1])) {
                    return [...pair];
                }
                idx++;
            }
            return null;
        }),
        recordResult: vi.fn(() => {
            idx++;
        }),
        removeFile: vi.fn((file) => {
            removed.add(file);
        }),
        isComplete: vi.fn(() => idx >= pairSequence.length),
        getTier: vi.fn(() => 0),
        getProgress: vi.fn(() => ({
            round: 1,
            totalRounds: 1,
            gameInRound: idx,
            gamesInRound: pairSequence.length,
            gamesPlayed: idx,
            gamesTotal: pairSequence.length,
        })),
        serialize: vi.fn(() => ({ idx, removed: Array.from(removed) })),
        captureUndo: vi.fn(() => ({ kind: 'delta', pair: pairSequence[idx] ? [...pairSequence[idx]] : [] })),
        applyUndo: vi.fn(() => {
            idx = Math.max(0, idx - 1);
        }),
    };

    Object.setPrototypeOf(mock, { constructor: StrategyClass });
    return mock;
}

describe('TournamentEngine constructor', () => {
    it('initializes the strategy with files and options', () => {
        const mock = makeMockStrategy([['a.jpg', 'b.jpg']]);
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], mock, { rounds: 1 });
        expect(mock.init).toHaveBeenCalledWith(['a.jpg', 'b.jpg'], { rounds: 1 });
        expect(eng.files).toEqual(['a.jpg', 'b.jpg']);
        expect(eng.history).toEqual([]);
    });
});

describe('TournamentEngine.getCurrentPair + recordResult', () => {
    it('getCurrentPair delegates to strategy', () => {
        const mock = makeMockStrategy([['a.jpg', 'b.jpg']]);
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], mock);
        const pair = eng.getCurrentPair();
        expect(mock.getNextPair).toHaveBeenCalled();
        expect(pair).toEqual({ left: 'a.jpg', right: 'b.jpg' });
    });

    it('getCurrentPair returns null when strategy is complete', () => {
        const mock = makeMockStrategy([]);
        const eng = new TournamentEngine([], mock);
        expect(eng.getCurrentPair()).toBeNull();
    });

    it('recordResult appends to history with an undo record', () => {
        const mock = makeMockStrategy([['a.jpg', 'b.jpg']]);
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], mock);
        eng.getCurrentPair();
        eng.recordResult('a.jpg', 'b.jpg');

        expect(mock.recordResult).toHaveBeenCalledWith('a.jpg', 'b.jpg');
        expect(eng.history.length).toBe(1);
        expect(eng.history[0].winner).toBe('a.jpg');
        expect(eng.history[0].loser).toBe('b.jpg');
        expect(eng.history[0].undo).toBeTruthy();
        expect(eng.history[0].undo.winner).toBe('a.jpg');
    });
});

describe('TournamentEngine.undo', () => {
    it('pops the last history entry and calls the strategy applyUndo', () => {
        const mock = makeMockStrategy([['a.jpg', 'b.jpg']]);
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], mock);
        eng.getCurrentPair();
        eng.recordResult('a.jpg', 'b.jpg');
        expect(eng.history.length).toBe(1);

        const entry = eng.history[0];
        eng.undo();

        expect(eng.history.length).toBe(0);
        expect(mock.applyUndo).toHaveBeenCalledWith(entry.undo);
    });

    it('undo on empty history is a no-op', () => {
        const mock = makeMockStrategy([]);
        const eng = new TournamentEngine([], mock);
        expect(() => eng.undo()).not.toThrow();
        expect(eng.history.length).toBe(0);
    });

    it('undo restores engine.files removed between picks (removeFile + recordResult + undo)', () => {
        const eng = new TournamentEngine(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], new SwissStrategy(), { rounds: 3 });

        const firstPair = eng.getCurrentPair();
        eng.recordResult(firstPair.left, firstPair.right);
        expect(eng.files).toEqual(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);

        // File vanishes mid-tournament (e.g., Special-moved to disk-elsewhere)
        eng.removeFile('c.jpg');
        expect(eng.files).toEqual(['a.jpg', 'b.jpg', 'd.jpg']);

        const secondPair = eng.getCurrentPair();
        eng.recordResult(secondPair.left, secondPair.right);

        // Undo the second pick — engine.files must rewind to include c.jpg again,
        // otherwise getTierBreakdown() and handleApply() under-count.
        eng.undo();
        expect(eng.files).toEqual(['a.jpg', 'b.jpg', 'd.jpg']);

        // Undo the first pick — engine.files must rewind to the pre-removeFile state.
        eng.undo();
        expect(eng.files).toEqual(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        expect(Object.values(eng.getTierBreakdown()).reduce((a, b) => a + b, 0)).toBe(4);
    });
});

describe('TournamentEngine delegation methods', () => {
    it('removeFile delegates to strategy', () => {
        const mock = makeMockStrategy([['a.jpg', 'b.jpg']]);
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], mock);
        eng.removeFile('a.jpg');
        expect(mock.removeFile).toHaveBeenCalledWith('a.jpg');
        expect(eng.files).toEqual(['b.jpg']);
    });

    it('isComplete delegates', () => {
        const mock = makeMockStrategy([]);
        const eng = new TournamentEngine([], mock);
        expect(eng.isComplete()).toBe(true);
        expect(mock.isComplete).toHaveBeenCalled();
    });

    it('getTier delegates', () => {
        const mock = makeMockStrategy([]);
        mock.getTier = vi.fn(() => 2);
        const eng = new TournamentEngine(['a.jpg'], mock);
        expect(eng.getTier('a.jpg')).toBe(2);
    });

    it('getTierBreakdown counts files per tier', () => {
        const mock = makeMockStrategy([]);
        mock.getTier = vi.fn((file) => (file === 'a.jpg' ? 2 : 0));
        const eng = new TournamentEngine(['a.jpg', 'b.jpg', 'c.jpg'], mock);
        const bd = eng.getTierBreakdown();
        expect(bd[2]).toBe(1);
        expect(bd[0]).toBe(2);
    });

    it('getProgress delegates', () => {
        const mock = makeMockStrategy([['a.jpg', 'b.jpg']]);
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], mock);
        const p = eng.getProgress();
        expect(p.totalRounds).toBe(1);
    });
});

describe('TournamentEngine serialize/deserialize', () => {
    it('roundtrip preserves strategy state; history is NOT persisted (session-only undo)', () => {
        const eng1 = new TournamentEngine(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], new SwissStrategy(), { rounds: 3 });

        for (let i = 0; i < 2; i++) {
            const pair = eng1.getCurrentPair();
            eng1.recordResult(pair.left, pair.right);
        }

        const json = eng1.serialize();
        expect(json.version).toBe(2);
        expect(json.history).toBeUndefined();
        expect(json.gamesPlayed).toBe(eng1.strategy.getProgress().gamesPlayed);

        const eng2 = TournamentEngine.deserialize(json, ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);

        expect(eng2.files).toEqual(eng1.files);
        expect(eng2.history).toEqual([]); // session-only undo: history is dropped on (de)serialize
        expect(eng2.strategy.gamesPlayed).toBe(eng1.strategy.gamesPlayed);
    });

    it('deserialize accepts a legacy version:1 payload (with history) and drops the history', () => {
        const eng1 = new TournamentEngine(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], new SwissStrategy(), { rounds: 3 });
        const pair = eng1.getCurrentPair();
        eng1.recordResult(pair.left, pair.right);

        // Hand-craft a v1 payload shaped like the pre-slim format.
        const v1 = {
            version: 1,
            strategy: 'swiss',
            files: [...eng1.files],
            options: { rounds: 3 },
            createdAt: eng1.createdAt,
            lastUpdatedAt: 123,
            history: [{ winner: pair.left, loser: pair.right, strategyStateSnapshot: eng1.strategy.serialize() }],
            strategyState: eng1.strategy.serialize(),
        };

        const eng2 = TournamentEngine.deserialize(v1, ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        expect(eng2.history).toEqual([]);
        expect(eng2.strategy.gamesPlayed).toBe(1);
    });

    it('serialize output is JSON-safe', () => {
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], new SwissStrategy(), {
            rounds: 1,
        });
        const json = eng.serialize();
        const text = JSON.stringify(json);
        expect(() => JSON.parse(text)).not.toThrow();
    });

    // Since G1 the version check is part of validateTournamentState, which runs first.
    it('deserialize throws on an unsupported version', () => {
        expect(() => TournamentEngine.deserialize({ version: 3, strategy: 'swiss' }, [])).toThrow(
            'Invalid tournament state: unsupported version'
        );
    });

    it('serialize embeds gamesPlayed in strategyState (resume-prompt progress source)', () => {
        const eng = new TournamentEngine(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], new SwissStrategy(), { rounds: 3 });
        const pair = eng.getCurrentPair();
        eng.recordResult(pair.left, pair.right);

        const json = eng.serialize();
        expect(json.gamesPlayed).toBe(1); // top-level (v2)
        expect(json.strategyState.gamesPlayed).toBe(1); // fallback source for legacy v1 files
    });
});

describe('TournamentEngine.recordDraw', () => {
    it('pushes a draw history entry with outcome and a snapshot', () => {
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], new SwissStrategy(), { rounds: 1 });
        const pair = eng.getCurrentPair();
        eng.recordDraw(pair.left, pair.right, 'win');

        expect(eng.history.length).toBe(1);
        expect(eng.history[0].draw).toBe(true);
        expect(eng.history[0].outcome).toBe('win');
        expect(eng.history[0].a).toBe(pair.left);
        expect(eng.history[0].b).toBe(pair.right);
        expect(eng.history[0].undo).toBeTruthy();
        expect(eng.history[0].filesSnapshot).toBeTruthy();
        expect(eng.strategy.winCounts.get(pair.left)).toBe(1);
        expect(eng.strategy.winCounts.get(pair.right)).toBe(1);
    });

    it('undo() after a draw restores win counts and the round queue', () => {
        const eng = new TournamentEngine(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], new SwissStrategy(), { rounds: 3 });
        const pair = eng.getCurrentPair();
        eng.recordDraw(pair.left, pair.right, 'win');
        expect(eng.strategy.winCounts.get(pair.left)).toBe(1);
        expect(eng.strategy.winCounts.get(pair.right)).toBe(1);
        expect(eng.strategy.gamesPlayed).toBe(1);

        eng.undo();

        expect(eng.history.length).toBe(0);
        expect(eng.strategy.winCounts.get(pair.left)).toBe(0);
        expect(eng.strategy.winCounts.get(pair.right)).toBe(0);
        expect(eng.strategy.gamesPlayed).toBe(0);
        // the same pair is current again
        const again = eng.getCurrentPair();
        expect([again.left, again.right].sort()).toEqual([pair.left, pair.right].sort());
    });

    it("'lose' draw then undo leaves all win counts at zero throughout", () => {
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], new SwissStrategy(), { rounds: 1 });
        const pair = eng.getCurrentPair();
        eng.recordDraw(pair.left, pair.right, 'lose');
        expect(eng.strategy.winCounts.get(pair.left)).toBe(0);
        eng.undo();
        expect(eng.strategy.winCounts.get(pair.left)).toBe(0);
        expect(eng.history.length).toBe(0);
    });
});

describe('TournamentEngine undo-history cap', () => {
    it('retains at most the most recent 100 picks', () => {
        // 250 files, rounds high enough to keep games flowing past 100.
        const files = Array.from({ length: 250 }, (_, i) => `f${i}.jpg`);
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });

        let recorded = 0;
        while (recorded < 101) {
            const pair = eng.getCurrentPair();
            if (!pair) break;
            eng.recordResult(pair.left, pair.right);
            recorded++;
        }

        expect(recorded).toBe(101);
        expect(eng.history.length).toBe(100); // capped — oldest dropped
    });

    it('undo still works within the cap window', () => {
        const eng = new TournamentEngine(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], new SwissStrategy(), { rounds: 3 });
        const pair = eng.getCurrentPair();
        eng.recordResult(pair.left, pair.right);
        expect(eng.history.length).toBe(1);
        eng.undo();
        expect(eng.history.length).toBe(0);
        // same pair is current again
        const again = eng.getCurrentPair();
        expect([again.left, again.right].sort()).toEqual([pair.left, pair.right].sort());
    });
});

describe('TournamentEngine inverse-delta undo (real SwissStrategy)', () => {
    it('a non-boundary pick is stored as a delta and undo restores the exact pair + win counts', () => {
        // 6 files → round 1 has 3 pairs; the first pick leaves the queue non-empty (delta).
        const files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'];
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        const p = eng.getCurrentPair();
        eng.recordResult(p.left, p.right);
        expect(eng.history[0].undo.kind).toBe('delta');
        expect(eng.strategy.winCounts.get(p.left)).toBe(1);
        expect(eng.strategy.gamesPlayed).toBe(1);

        eng.undo();
        const again = eng.getCurrentPair();
        expect([again.left, again.right].sort()).toEqual([p.left, p.right].sort());
        expect(eng.strategy.winCounts.get(p.left)).toBe(0);
        expect(eng.strategy.gamesPlayed).toBe(0);
        expect(eng.history.length).toBe(0);
    });

    it('the pick that empties a round is stored as a snapshot', () => {
        // 2 files → round 1 has exactly 1 pair; the only pick empties the round (snapshot).
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], new SwissStrategy(), { rounds: 3 });
        const p = eng.getCurrentPair();
        eng.recordResult(p.left, p.right);
        expect(eng.history[0].undo.kind).toBe('snapshot');
    });

    it('undoing a draw-win delta decrements both files', () => {
        const files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'];
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        const p = eng.getCurrentPair();
        eng.recordDraw(p.left, p.right, 'win');
        expect(eng.strategy.winCounts.get(p.left)).toBe(1);
        expect(eng.strategy.winCounts.get(p.right)).toBe(1);
        eng.undo();
        expect(eng.strategy.winCounts.get(p.left)).toBe(0);
        expect(eng.strategy.winCounts.get(p.right)).toBe(0);
        expect(eng.strategy.gamesPlayed).toBe(0);
    });

    it('undoing a draw-lose delta leaves win counts unchanged', () => {
        const files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'];
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        const p = eng.getCurrentPair();
        eng.recordDraw(p.left, p.right, 'lose');
        expect(eng.strategy.winCounts.get(p.left)).toBe(0);
        eng.undo();
        expect(eng.strategy.winCounts.get(p.left)).toBe(0);
        expect(eng.strategy.gamesPlayed).toBe(0);
    });

    it('a streak of picks undone in reverse returns to the initial state (delta ≡ snapshot)', () => {
        const files = Array.from({ length: 8 }, (_, i) => `f${i}.jpg`);
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        const picks = [];
        for (let i = 0; i < 3; i++) {
            const p = eng.getCurrentPair();
            picks.push([p.left, p.right].sort());
            eng.recordResult(p.left, p.right);
        }
        for (let i = 2; i >= 0; i--) {
            eng.undo();
            const p = eng.getCurrentPair();
            expect([p.left, p.right].sort()).toEqual(picks[i]);
        }
        expect(eng.strategy.gamesPlayed).toBe(0);
        for (const f of files) expect(eng.strategy.winCounts.get(f)).toBe(0);
    });
});

describe('TournamentEngine undo-history cap pins', () => {
    it('undo still works at the cap boundary (most recent pick is reversible)', () => {
        const files = Array.from({ length: 250 }, (_, i) => `f${i}.jpg`);
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        let recorded = 0;
        while (recorded < 105) {
            const pair = eng.getCurrentPair();
            if (!pair) break;
            eng.recordResult(pair.left, pair.right);
            recorded++;
        }
        expect(eng.history.length).toBe(100); // capped
        const lastWinner = eng.history[eng.history.length - 1].winner;
        const winsBefore = eng.strategy.winCounts.get(lastWinner);
        eng.undo();
        expect(eng.history.length).toBe(99);
        expect(eng.strategy.winCounts.get(lastWinner)).toBe(winsBefore - 1);
    });

    it('recordDraw is also capped at 100 entries', () => {
        const files = Array.from({ length: 250 }, (_, i) => `f${i}.jpg`);
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        let recorded = 0;
        while (recorded < 101) {
            const pair = eng.getCurrentPair();
            if (!pair) break;
            eng.recordDraw(pair.left, pair.right, recorded % 2 === 0 ? 'win' : 'lose');
            recorded++;
        }
        expect(recorded).toBe(101);
        expect(eng.history.length).toBe(100);
    });
});

describe('TournamentEngine removeFile trackUndo (undo across a mid-tournament removal)', () => {
    it('undoing past a trackUndo removal restores full strategy state, not just engine.files', () => {
        // 6 files → round-1 picks are non-boundary deltas (the case that cannot resurrect a
        // removed file's strategy state without a snapshot). Mirrors the -1 auto-prune path.
        const files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'];
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });

        const p1 = eng.getCurrentPair();
        eng.recordResult(p1.left, p1.right); // delta

        eng.removeFile('c.jpg', { trackUndo: true }); // records a snapshot-based undo entry
        expect(eng.files).not.toContain('c.jpg');
        expect(eng.strategy.files).not.toContain('c.jpg');

        const p2 = eng.getCurrentPair();
        eng.recordResult(p2.left, p2.right); // delta

        eng.undo(); // reverse pick 2 (delta)
        eng.undo(); // reverse the removal (snapshot) — strategy AND files must have c.jpg back
        expect(eng.files).toContain('c.jpg');
        expect(eng.strategy.files).toContain('c.jpg'); // the regression this guards against
        expect(eng.strategy.winCounts.has('c.jpg')).toBe(true);

        eng.undo(); // reverse pick 1 (delta) → fully pristine
        expect(eng.strategy.files.slice().sort()).toEqual([...files].sort());
        expect(eng.strategy.gamesPlayed).toBe(0);
        expect(eng.strategy.byes.size).toBe(0); // no phantom bye left by the removal
        for (const f of files) expect(eng.strategy.winCounts.get(f)).toBe(0);
    });

    it('removeFile defaults to no undo tracking, and to kind:"prune" when tracked', () => {
        const eng = new TournamentEngine(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], new SwissStrategy(), { rounds: 3 });
        const before = eng.history.length;
        eng.removeFile('c.jpg'); // no options → default { trackUndo: false }
        expect(eng.history.length).toBe(before);
        expect(eng.files).not.toContain('c.jpg');

        // When tracked without an explicit kind (the -1 auto-prune call site), the entry is a
        // system prune — it must not consume a user Undo press.
        eng.removeFile('d.jpg', { trackUndo: true });
        expect(eng.history[eng.history.length - 1].kind).toBe('prune');
        expect(eng.peekUndoKind()).toBeNull();
    });
});

describe('TournamentEngine unified undo stack (peekUndoEntry / peekUndoKind / undoUserAction)', () => {
    const FILES = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'];
    // 6 files → 3 pairs in round 1, so the first two picks are non-boundary inverse-deltas
    // (roundQueue.length > 1 at captureUndo time), which is the interesting case.
    const makeEngine = () => new TournamentEngine(FILES, new SwissStrategy(), { rounds: 3 });

    it('peekUndoKind returns null on an empty history', () => {
        expect(makeEngine().peekUndoKind()).toBeNull();
        expect(makeEngine().peekUndoEntry()).toBeNull();
    });

    it('peekUndoKind returns "pick" after a recorded result', () => {
        const eng = makeEngine();
        const p = eng.getCurrentPair();
        eng.recordResult(p.left, p.right);
        expect(eng.peekUndoKind()).toBe('pick');
    });

    it('peekUndoKind returns "special" for a kind:"special" removal', () => {
        const eng = makeEngine();
        eng.removeFile('c.jpg', { trackUndo: true, kind: 'special', meta: { fileName: 'c.jpg' } });
        expect(eng.peekUndoKind()).toBe('special');
    });

    it('peekUndoKind sees past trailing system prunes without mutating', () => {
        const eng = makeEngine();
        const p = eng.getCurrentPair();
        eng.recordResult(p.left, p.right);
        eng.removeFile('e.jpg', { trackUndo: true }); // default kind → 'prune'
        eng.removeFile('f.jpg', { trackUndo: true });
        const depth = eng.history.length;
        expect(eng.peekUndoKind()).toBe('pick');
        expect(eng.history.length).toBe(depth); // a peek must never consume
    });

    it('peekUndoKind returns null when the history holds only system prunes', () => {
        const eng = makeEngine();
        eng.removeFile('e.jpg', { trackUndo: true });
        expect(eng.peekUndoKind()).toBeNull();
    });

    it('undoUserAction consumes trailing prunes and exactly one user entry', () => {
        const eng = makeEngine();
        const p1 = eng.getCurrentPair();
        eng.recordResult(p1.left, p1.right);
        const p2 = eng.getCurrentPair();
        eng.recordResult(p2.left, p2.right);
        eng.removeFile('e.jpg', { trackUndo: true }); // a system prune sits on top

        const entry = eng.undoUserAction();
        expect(entry.kind).toBe('pick');
        expect(eng.history.length).toBe(1); // only the first pick remains
        expect(eng.peekUndoKind()).toBe('pick');
        expect(eng.strategy.files).toContain('e.jpg'); // the prune was reversed too
    });

    it('undoUserAction absorbs two consecutive trailing prunes on top of one pick', () => {
        const eng = makeEngine();
        const p1 = eng.getCurrentPair();
        eng.recordResult(p1.left, p1.right);
        eng.removeFile('e.jpg', { trackUndo: true }); // first system prune
        eng.removeFile('f.jpg', { trackUndo: true }); // second prune stacks directly on top, no pick between them

        const entry = eng.undoUserAction();
        expect(entry.kind).toBe('pick');
        expect(eng.history.length).toBe(0); // the pick and both prunes are all consumed by one Undo press
        expect(eng.files).toContain('e.jpg');
        expect(eng.files).toContain('f.jpg');
        expect(eng.strategy.files).toContain('e.jpg'); // both prunes reversed, not just the top one
        expect(eng.strategy.files).toContain('f.jpg');
    });

    it('undoUserAction returns null and mutates nothing on a prune-only history', () => {
        const eng = makeEngine();
        eng.removeFile('e.jpg', { trackUndo: true });
        const before = eng.history.length;
        expect(eng.undoUserAction()).toBeNull();
        expect(eng.history.length).toBe(before);
        expect(eng.files).not.toContain('e.jpg'); // nothing reversed
    });

    it('undoing a kind:"special" removal restores full strategy state, not just engine.files', () => {
        const eng = makeEngine();
        const meta = { fileName: 'c.jpg', newPath: '/special/c.jpg' };
        eng.removeFile('c.jpg', { trackUndo: true, kind: 'special', meta });
        expect(eng.strategy.files).not.toContain('c.jpg');

        const entry = eng.undoUserAction();
        expect(entry.meta).toBe(meta); // opaque payload round-trips by identity
        expect(eng.files).toContain('c.jpg');
        expect(eng.strategy.files).toContain('c.jpg'); // the divergence regression
        expect(eng.strategy.winCounts.has('c.jpg')).toBe(true);
        expect(eng.strategy.byes.size).toBe(0); // no phantom bye left by the removal
    });

    it('treats a history entry with no kind as a pick (entries written before G2)', () => {
        const eng = makeEngine();
        eng.history.push({ undo: { kind: 'snapshot', strategyStateSnapshot: eng.strategy.serialize() } });
        expect(eng.peekUndoKind()).toBe('pick');
    });

    it('recordResult and recordDraw tag their history entries kind:"pick"', () => {
        const eng = makeEngine();
        const p1 = eng.getCurrentPair();
        eng.recordResult(p1.left, p1.right);
        const p2 = eng.getCurrentPair();
        eng.recordDraw(p2.left, p2.right, 'win');
        expect(eng.history.map((h) => h.kind)).toEqual(['pick', 'pick']);
    });
});

describe('TournamentEngine.clearHistory', () => {
    it('empties the stack and returns the number of entries dropped', () => {
        const files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'];
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        const p1 = eng.getCurrentPair();
        eng.recordResult(p1.left, p1.right);
        const p2 = eng.getCurrentPair();
        eng.recordResult(p2.left, p2.right);
        expect(eng.history.length).toBe(2);

        expect(eng.clearHistory()).toBe(2);
        expect(eng.history).toEqual([]);
        expect(eng.peekUndoKind()).toBeNull();
    });

    it('returns 0 and stays a no-op on an already-empty stack', () => {
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], new SwissStrategy(), { rounds: 3 });
        expect(eng.clearHistory()).toBe(0);
        expect(eng.history).toEqual([]);
    });

    it('does NOT reverse the picks it drops — strategy state stands', () => {
        // The whole point: dropping is not undoing. Win counts and gamesPlayed must survive,
        // otherwise a reconcile would silently rewind the tournament.
        const files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'];
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        const p = eng.getCurrentPair();
        eng.recordResult(p.left, p.right);
        expect(eng.strategy.winCounts.get(p.left)).toBe(1);

        eng.clearHistory();

        expect(eng.strategy.winCounts.get(p.left)).toBe(1);
        expect(eng.strategy.gamesPlayed).toBe(1);
    });
});

describe('TournamentEngine.dropEntry', () => {
    it('removes the entry without reversing it and returns true', () => {
        const files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'];
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        const p = eng.getCurrentPair();
        eng.recordResult(p.left, p.right);
        eng.removeFile('c.jpg', { trackUndo: true, kind: 'special', meta: { fileName: 'c.jpg' } });
        const special = eng.history[eng.history.length - 1];
        expect(special.kind).toBe('special');
        const winsBefore = eng.strategy.winCounts.get(p.left);

        expect(eng.dropEntry(special)).toBe(true);

        expect(eng.history).not.toContain(special);
        expect(eng.history.length).toBe(1); // the pick survives
        // Not reversed: the file stays removed and the strategy is untouched.
        expect(eng.files).not.toContain('c.jpg');
        expect(eng.strategy.winCounts.get(p.left)).toBe(winsBefore);
    });

    it('returns false for an entry that is not on the stack', () => {
        const eng = new TournamentEngine(['a.jpg', 'b.jpg'], new SwissStrategy(), { rounds: 3 });
        expect(eng.dropEntry({ kind: 'special' })).toBe(false);
        expect(eng.history).toEqual([]);
    });

    it('removes only the given entry when two share a kind', () => {
        const files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'];
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        eng.removeFile('c.jpg', { trackUndo: true, kind: 'special', meta: { fileName: 'c.jpg' } });
        eng.removeFile('d.jpg', { trackUndo: true, kind: 'special', meta: { fileName: 'd.jpg' } });
        const [first, second] = eng.history;

        // Drop the LATER of two same-kind entries first: this is the only call pattern that
        // discriminates reference-identity removal from a match-by-kind scan, which would
        // wrongly remove `first`. Dropping `first` alone cannot catch that — index 0 is where
        // a kind-matching scan lands anyway.
        expect(eng.dropEntry(second)).toBe(true);
        expect(eng.history).toEqual([first]);

        expect(eng.dropEntry(first)).toBe(true);
        expect(eng.history).toEqual([]);
    });

    it('leaves the newest user entry visible to peekUndoEntry after a drop', () => {
        const files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'];
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        const p = eng.getCurrentPair();
        eng.recordResult(p.left, p.right);
        eng.removeFile('c.jpg', { trackUndo: true, kind: 'special', meta: { fileName: 'c.jpg' } });
        const special = eng.history[eng.history.length - 1];
        expect(eng.peekUndoEntry()).toBe(special);

        eng.dropEntry(special);

        // The pick beneath is now reachable — this is what un-wedges the stack.
        expect(eng.peekUndoKind()).toBe('pick');
    });
});

// G1: a saved .tournament_state.json travels with the media folder, so the resume path treats it
// as untrusted input. Validation runs before anything is constructed or shown.
describe('validateTournamentState (G1)', () => {
    const MARKUP = '<b data-probe="1">7</b>';

    function playedState({ files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg'], rounds = 3, picks = 3 } = {}) {
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds });
        for (let i = 0; i < picks; i++) {
            const pair = eng.getCurrentPair();
            if (!pair) break;
            eng.recordResult(pair.left, pair.right);
        }
        return JSON.parse(JSON.stringify(eng.serialize()));
    }

    // toThrow(undefined) accepts ANY throw, so a missing export would pass every reject case.
    const expectInvalid = (json) => {
        expect(InvalidTournamentStateError).toBeTypeOf('function');
        expect(() => validateTournamentState(json)).toThrow(InvalidTournamentStateError);
    };

    it('accepts what the engine itself serialized, and returns it', () => {
        const s = playedState();
        expect(validateTournamentState(s)).toBe(s);
    });

    it('accepts a legacy version-1 payload with its persisted history', () => {
        const s = playedState();
        s.version = 1;
        delete s.gamesPlayed;
        s.history = [{ winner: 'a.jpg', loser: 'b.jpg', round: 1, gameIndex: 0, timestamp: 1 }];
        expect(validateTournamentState(s)).toBe(s);
    });

    it('ignores unknown fields, at the top level and in the strategy state', () => {
        const s = playedState();
        s.futureField = { anything: [1, 'x'] };
        s.strategyState.futureField = 'x';
        expect(validateTournamentState(s)).toBe(s);
    });

    it.each([1, 50])('accepts %i rounds, the config modal clamp bounds', (rounds) => {
        expect(() => validateTournamentState(playedState({ rounds }))).not.toThrow();
    });

    it('names its error class and the reason', () => {
        const s = playedState();
        s.gamesPlayed = MARKUP;
        let err;
        try {
            validateTournamentState(s);
        } catch (e) {
            err = e;
        }
        expect(err).toBeInstanceOf(InvalidTournamentStateError);
        expect(err.name).toBe('InvalidTournamentStateError');
        expect(err.message).toMatch(/^Invalid tournament state: \S/);
    });

    it.each([
        ['markup as the top-level game count', (s) => (s.gamesPlayed = MARKUP)],
        ['a fractional top-level game count', (s) => (s.gamesPlayed = 1.5)],
        ['markup as the start time', (s) => (s.createdAt = MARKUP)],
        ['a negative strategy game count', (s) => (s.strategyState.gamesPlayed = -1)],
        ['markup as the current round', (s) => (s.strategyState.currentRound = MARKUP)],
        ['top-level rounds as a string', (s) => (s.options.rounds = '3')],
        ['top-level rounds of 0', (s) => (s.options.rounds = 0)],
        ['top-level rounds of 51', (s) => (s.options.rounds = 51)],
        ['fractional top-level rounds', (s) => (s.options.rounds = 2.5)],
        ['markup as the strategy rounds', (s) => (s.strategyState.options.rounds = MARKUP)],
        ['strategy rounds above the clamp', (s) => (s.strategyState.options.rounds = 1e9)],
        ['a fractional win count', (s) => (s.strategyState.winCounts[0][1] = 0.5)],
        ['a win count above twice the rounds', (s) => (s.strategyState.winCounts[0][1] = 7)],
        ['a negative win count', (s) => (s.strategyState.winCounts[0][1] = -1)],
        ['a markup win count', (s) => (s.strategyState.winCounts[0][1] = MARKUP)],
        ['a non-string win-count key', (s) => (s.strategyState.winCounts[0][0] = 5)],
        ['win counts as an object', (s) => (s.strategyState.winCounts = { 'a.jpg': 1 })],
        ['a non-string file', (s) => (s.files[0] = 7)],
        ['files missing', (s) => delete s.files],
        ['a non-string strategy file', (s) => (s.strategyState.files[0] = {})],
        ['byes as a string', (s) => (s.strategyState.byes = 'a.jpg')],
        ['a non-string bye', (s) => (s.strategyState.byes = [1])],
        ['a round-queue entry that is not a pair', (s) => (s.strategyState.roundQueue = [['a.jpg']])],
        ['a non-string in a round-queue pair', (s) => (s.strategyState.roundQueue = [['a.jpg', 2]])],
        ['a non-string played pair', (s) => (s.strategyState.playedPairs = [3])],
        ['an unsupported version', (s) => (s.version = 3)],
        ['an unknown strategy', (s) => (s.strategy = 'elo')],
        ['missing strategy state', (s) => delete s.strategyState],
        // Null-shaped JSON must reach the validator's own error, never a stray TypeError.
        ['top-level options of null', (s) => (s.options = null)],
        ['strategy options of null', (s) => (s.strategyState.options = null)],
        ['a null win-count entry', (s) => (s.strategyState.winCounts = [null])],
        ['a null round-queue entry', (s) => (s.strategyState.roundQueue = [null])],
    ])('rejects %s', (_label, mutate) => {
        const s = playedState();
        mutate(s);
        expectInvalid(s);
    });

    it.each([null, [], 'state', 42])('rejects a payload that is not an object (%j)', (json) => {
        expectInvalid(json);
    });

    it('TournamentEngine.deserialize refuses an invalid state before constructing anything', () => {
        const s = playedState();
        s.strategyState.options.rounds = MARKUP;
        expect(() => TournamentEngine.deserialize(s, s.files)).toThrow(InvalidTournamentStateError);
    });

    // (SwissStrategy.deserialize itself no longer validates: it restores trusted undo snapshots —
    // deep review #11; the load boundary is covered below.)

    // Property: every state the engine can reach validates — so the check can never reject a
    // legitimate saved tournament — and no file ever wins more often than there are rounds,
    // which is the headroom that justifies the loose 2 × rounds bound.
    it('every state reached by random play validates, and no win count exceeds the rounds', () => {
        let seed = 20261011;
        const rand = () => {
            seed = (seed * 1103515245 + 12345) % 2147483648;
            return seed / 2147483648;
        };
        let checked = 0;
        for (let t = 0; t < 80; t++) {
            const n = 2 + Math.floor(rand() * 11);
            const rounds = 1 + Math.floor(rand() * 7);
            const files = Array.from({ length: n }, (_, i) => `f${i}.jpg`);
            const eng = new TournamentEngine(files, new SwissStrategy(), { rounds });
            for (let step = 0; step < 300; step++) {
                const pair = eng.getCurrentPair();
                if (!pair) break;
                const r = rand();
                if (r < 0.35) eng.recordResult(pair.left, pair.right);
                else if (r < 0.65) eng.recordResult(pair.right, pair.left);
                else if (r < 0.75) eng.recordDraw(pair.left, pair.right, 'win');
                else if (r < 0.85) eng.recordDraw(pair.left, pair.right, 'lose');
                else if (r < 0.92 && eng.files.length > 2) eng.removeFile(pair.left, { trackUndo: true });
                else eng.undoUserAction();
                const json = JSON.parse(JSON.stringify(eng.serialize()));
                expect(() => validateTournamentState(json)).not.toThrow();
                for (const [file, wins] of json.strategyState.winCounts) {
                    expect(wins, `${file} after step ${step} of tournament ${t}`).toBeLessThanOrEqual(rounds);
                }
                checked++;
            }
        }
        expect(checked).toBeGreaterThan(500);
    });
});

// Deep review fix pass (Task 10), group C.
describe('tournament state checks at the load boundary only, with membership (deep review #11, #14)', () => {
    const GHOST = 'ghost.jpg';

    function playedState({ files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg'], rounds = 3, picks = 3 } = {}) {
        const eng = new TournamentEngine(files, new SwissStrategy(), { rounds });
        for (let i = 0; i < picks; i++) {
            const pair = eng.getCurrentPair();
            if (!pair) break;
            eng.recordResult(pair.left, pair.right);
        }
        return JSON.parse(JSON.stringify(eng.serialize()));
    }

    // #11: undo restores in-memory snapshots through SwissStrategy.deserialize AFTER the history
    // entry is popped; validating there threw mid-undo and lost the entry (and, for a special
    // move, left the restored file out of the list).
    it('undo restores a snapshot the load-time bound would reject, without throwing', () => {
        const json = playedState({ files: ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], rounds: 1, picks: 0 });
        json.strategyState.winCounts = json.strategyState.winCounts.map(([f]) => [f, f === 'a.jpg' ? 2 : 0]);
        const eng = TournamentEngine.deserialize(json, json.files); // at the 2 × rounds bound: accepted
        eng.strategy.winCounts.set('a.jpg', 3); // one more win in play
        eng.removeFile('d.jpg', { trackUndo: true, kind: 'special' }); // snapshot holds a.jpg at 3
        expect(() => eng.undoUserAction()).not.toThrow();
        expect(eng.files).toContain('d.jpg');
        expect(eng.strategy.winCounts.get('a.jpg')).toBe(3);
    });

    it('the load boundary still refuses an invalid strategy state', () => {
        const s = playedState();
        s.strategyState.winCounts[0][1] = '<b data-probe="1">7</b>';
        expect(() => TournamentEngine.deserialize(s, s.files)).toThrow(InvalidTournamentStateError);
    });

    // #14: shape alone let a planted state name a file outside the tournament in its queue; the
    // missing-file net's removeFile() then did nothing for it, and the render recursed once per
    // media file (a measured freeze, up to a stack overflow).
    it.each([
        [
            'a queue entry naming a file outside the tournament',
            (s) => (s.strategyState.roundQueue = [[GHOST, s.files[0]]]),
        ],
        ['a queue pair of one file with itself', (s) => (s.strategyState.roundQueue = [[s.files[0], s.files[0]]])],
        ['a bye outside the strategy files', (s) => (s.strategyState.byes = [GHOST])],
        ['a win count for a file outside the strategy files', (s) => s.strategyState.winCounts.push([GHOST, 0])],
        ['strategy files outside the tournament files', (s) => s.strategyState.files.push(GHOST)],
    ])('rejects %s', (_label, mutate) => {
        const s = playedState();
        mutate(s);
        expect(InvalidTournamentStateError).toBeTypeOf('function');
        expect(() => validateTournamentState(s)).toThrow(InvalidTournamentStateError);
    });
});

describe('TournamentEngine.retainFiles', () => {
    /** A completed three-round tournament of n files, every left file picked. */
    function completed(n) {
        const files = Array.from({ length: n }, (_, i) => `C:\\pictures\\p${i}.jpg`);
        const engine = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });
        for (let pair; (pair = engine.getCurrentPair()); ) engine.recordResult(pair.left, pair.right);
        return { engine, files };
    }

    it('keeps the given files with their wins, byes and played pairs, and nothing of the others', () => {
        const { engine, files } = completed(9);
        const before = engine.serialize().strategyState;
        const kept = files.filter((f) => f !== before.byes[0]).slice(0, 5); // one file with a bye leaves
        engine.retainFiles(kept);
        const { files: left, strategyState: now } = engine.serialize();
        const isKept = (f) => kept.includes(f);
        expect(left).toEqual(kept);
        expect(now.files).toEqual(before.files.filter(isKept));
        expect(now.winCounts).toEqual(before.winCounts.filter(([f]) => isKept(f)));
        expect(now.byes).toEqual(before.byes.filter(isKept));
        expect(now.playedPairs).toEqual(before.playedPairs.filter((key) => key.split('|').every(isKept)));
        expect(now.playedPairs.length).toBeLessThan(before.playedPairs.length); // not vacuous
        expect(now.byes.length).toBeLessThan(before.byes.length);
        expect(engine.isComplete()).toBe(true);
        expect(engine.history).toEqual([]); // an undo would bring a removed file back
    });

    it('takes the files out in one pass: file by file, 6,000 of them took about eight seconds', () => {
        const { engine, files } = completed(6000);
        const start = performance.now();
        engine.retainFiles([files[0]]);
        expect(performance.now() - start).toBeLessThan(1000);
    });
});
