// What is on screen after an action: the real MediaViewer methods on page-harness.js's made-up page. Most of these are
// the AI Pro hub's checks C13 to C24 (2026-12-30), each red before its repair.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    makeViewer,
    installPage,
    removePage,
    step,
    fire,
    finishLoads,
    pageMedia,
    screen,
    order,
} from './page-harness.js';
import { deferred, extract } from './feature-cache-harness.js';
import { TournamentEngine, SwissStrategy } from '../tournament-engine.js';

beforeEach(installPage);
afterEach(removePage);

/** Two or more files side by side, loaded. */
async function comparing(names = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], overrides = {}) {
    const ctx = makeViewer(names, { isCompareMode: true, ...overrides });
    await step(ctx, ctx.showMedia());
    expect(ctx.isLoading, 'setup').toBe(false);
    return ctx;
}

/** A tournament over the files, its first pairs as given, the first one loaded. */
async function inTournament(names, pairs, overrides = {}) {
    const ctx = makeViewer(names, { isTournamentMode: true, ...overrides });
    const round1Pairings = pairs.map((pair) => pair.map((name) => `/open/${name}`));
    const paths = ctx.mediaFiles.map((f) => f.path);
    ctx.tournament.engine = new TournamentEngine(paths, new SwissStrategy(), { rounds: 2, round1Pairings });
    await step(ctx, ctx.showTournamentPair());
    expect(screen(ctx), 'setup').toBe(pairs[0].join(' | '));
    return ctx;
}

describe('a move that fails draws again what it tore down (C17)', () => {
    it('a special move in Compare mode leaves the same pair on screen', async () => {
        const ctx = await comparing();
        ctx.locked.add('/open/a.jpg');
        await step(ctx, ctx.moveToSpecialFolder('left'));
        expect(screen(ctx)).toBe('a.jpg | b.jpg');
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it('a special move in Tournament mode leaves the same pair on screen', async () => {
        const ctx = await inTournament(
            ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'],
            [
                ['c.jpg', 'a.jpg'],
                ['b.jpg', 'd.jpg'],
            ]
        );
        ctx.locked.add('/open/c.jpg');
        await step(ctx, ctx.handleTournamentSpecial('left'));
        expect(screen(ctx)).toBe('c.jpg | a.jpg');
    });

    it.each([
        ['a like', (ctx) => ctx.handleLike()],
        ['a special move', (ctx) => ctx.moveToSpecialFolder()],
    ])('%s of a video in Single mode leaves the video on screen', async (_name, move) => {
        const ctx = makeViewer(['a.mp4', 'b.jpg']);
        await step(ctx, ctx.showMedia());
        ctx.locked.add('/open/a.mp4');
        await step(ctx, move(ctx), 700);
        expect(screen(ctx)).toBe('a.mp4');
    });

    it('a like of a picture in Single mode does not draw it a second time: it was never torn down', async () => {
        const ctx = makeViewer(['a.jpg', 'b.jpg']);
        await step(ctx, ctx.showMedia());
        const [onScreen] = pageMedia(ctx);
        ctx.locked.add('/open/a.jpg');
        await step(ctx, ctx.handleLike());
        expect(pageMedia(ctx)).toEqual([onScreen]);
        expect(screen(ctx)).toBe('a.jpg');
    });

    it('control: a special move that succeeds draws the partner with the next file', async () => {
        const ctx = await comparing();
        await step(ctx, ctx.moveToSpecialFolder('left'));
        expect(screen(ctx)).toBe('b.jpg | c.jpg');
    });
});

describe('a pair takes no action until both sides are on screen (C15)', () => {
    it.each([
        ['the picture first', ['a.jpg', 'b.mp4', 'c.jpg', 'd.jpg'], 0, 'load', 'a.jpg | empty'],
        ['the video first', ['a.jpg', 'b.mp4', 'c.jpg', 'd.jpg'], 1, 'loadedmetadata', 'empty | b.mp4'],
        ['the left of two pictures', ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], 0, 'load', 'a.jpg | empty'],
    ])('%s: a like moves nothing', async (_name, names, loaded, event, seen) => {
        const ctx = makeViewer(names, { isCompareMode: true });
        ctx.showMedia();
        await vi.advanceTimersByTimeAsync(100);
        fire(pageMedia(ctx)[loaded], event);
        expect(screen(ctx), 'setup').toBe(seen);
        await step(ctx, ctx.handleLeftLike());
        expect(ctx.moved).toEqual([]);

        finishLoads(ctx); // and once both are there, the same press counts
        await step(ctx, ctx.handleLeftLike());
        expect(ctx.moved).toEqual(names.slice(0, 2));
    });

    it('a video that cannot load does not hold the pair: the picture beside it still ends the loading', async () => {
        const ctx = makeViewer(['a.jpg', 'b.mp4', 'c.jpg'], { isCompareMode: true });
        ctx.showMedia();
        await vi.advanceTimersByTimeAsync(100);
        const [picture, video] = pageMedia(ctx);
        fire(video, 'error');
        fire(picture, 'load');
        expect(ctx.isLoading).toBe(false);
        expect(ctx.updatePredictionBadges).toHaveBeenCalled();
    });
});

describe('a picture beside a JPEG XL file (C16)', () => {
    it('a picture that loads during the decoding stays on screen, and nothing acts on the pair before both are', async () => {
        const decoding = deferred();
        const ctx = makeViewer(['a.jpg', 'b.jxl', 'c.jpg', 'd.jpg'], {
            isCompareMode: true,
            decodeJxl: vi.fn(() => decoding.promise),
        });
        const render = ctx.showMedia();
        await vi.advanceTimersByTimeAsync(100);
        expect(ctx.decodeJxl, 'setup').toHaveBeenCalled();
        fire(ctx.leftMedia, 'load');
        await step(ctx, ctx.handleLeftLike());
        expect(ctx.moved).toEqual([]);

        decoding.resolve({ frames: [{}] });
        await step(ctx, render);
        expect(screen(ctx)).toBe('a.jpg | b.jxl');
        expect(ctx.isLoading).toBe(false);
    });

    it('control: a picture that loads after the decoding', async () => {
        const ctx = await comparing(['a.jpg', 'b.jxl', 'c.jpg']);
        expect(screen(ctx)).toBe('a.jpg | b.jxl');
    });
});

describe('Tournament mode takes no pick for a pair that is not on screen yet (C01)', () => {
    const FOUR = ['f0.jpg', 'f1.jpg', 'f2.jpg', 'f3.jpg'];
    const PAIRS = [
        ['f0.jpg', 'f1.jpg'],
        ['f2.jpg', 'f3.jpg'],
    ];
    const picks = (ctx) => ctx.tournament.engine.history.length;
    const ACTIONS = [
        ['a like', (ctx) => ctx.handleLeftLike()],
        ['a dislike', (ctx) => ctx.handleRightDislike()],
        ['a draw', (ctx) => ctx.handleTournamentDraw('win')],
        ['a special move', (ctx) => ctx.handleTournamentSpecial('left')],
    ];

    it.each(ACTIONS)('%s pressed while the next pair is still loading does nothing', async (_name, press) => {
        const ctx = await inTournament(FOUR, PAIRS);
        await ctx.handleLeftLike(); // its render has ended; the two pictures have not loaded
        expect(screen(ctx), 'setup').toBe('empty | empty');
        press(ctx);
        await vi.advanceTimersByTimeAsync(100);
        fire(ctx.leftMedia, 'load');
        press(ctx); // one side is not a pair
        await vi.advanceTimersByTimeAsync(100);
        expect(picks(ctx)).toBe(1);
        expect(ctx.moved).toEqual([]);
        expect(screen(ctx)).toBe('f2.jpg | empty');
    });

    it.each(ACTIONS)('control: %s counts once the pair is on screen', async (_name, press) => {
        const ctx = await inTournament(FOUR, PAIRS);
        await step(ctx, ctx.handleLeftLike());
        await step(ctx, press(ctx));
        expect(picks(ctx)).toBe(2);
    });

    it.each(ACTIONS)(
        '%s pressed while a JPEG XL file of the next pair is decoding does nothing',
        async (_name, press) => {
            const decoding = deferred();
            const ctx = await inTournament(['f0.jpg', 'f1.jpg', 'f2.jxl', 'f3.jpg'], [PAIRS[0], ['f2.jxl', 'f3.jpg']], {
                decodeJxl: vi.fn(() => decoding.promise),
            });
            const first = ctx.handleLeftLike();
            await vi.advanceTimersByTimeAsync(10);
            fire(ctx.rightMedia, 'load'); // the other side is ready first
            press(ctx);
            await vi.advanceTimersByTimeAsync(100);
            decoding.resolve({ frames: [{}] });
            await step(ctx, first);
            expect(picks(ctx)).toBe(1);
            expect(ctx.moved).toEqual([]);
            expect(screen(ctx)).toBe('b.jxl | f3.jpg');
        }
    );

    it('a second press while the videos of the pair before are still being closed does nothing', async () => {
        const ctx = await inTournament(['f0.mp4', 'f1.mp4', 'f2.jpg', 'f3.jpg'], [['f0.mp4', 'f1.mp4'], PAIRS[1]]);
        ctx.handleLeftLike();
        await vi.advanceTimersByTimeAsync(10);
        ctx.handleLeftLike(); // a double click
        await step(ctx);
        expect(picks(ctx)).toBe(1);
        expect(screen(ctx)).toBe('f2.jpg | f3.jpg');
    });

    it('a pick works again after a pair whose file could not be loaded', async () => {
        const ctx = await inTournament(
            ['f0.jpg', 'f1.jpg', 'f2.jpg', 'f3.jpg', 'f4.jpg', 'f5.jpg'],
            [...PAIRS, ['f4.jpg', 'f5.jpg']]
        );
        await ctx.handleLeftLike();
        fire(ctx.leftMedia, 'error'); // f2.jpg is skipped
        await step(ctx, null, 50);
        expect(screen(ctx), 'setup').toBe('f4.jpg | f5.jpg');
        await step(ctx, ctx.handleLeftLike());
        expect(ctx.tournament.engine.getTier('/open/f4.jpg')).toBe(1);
    });
});

describe('a mode switch while a file is loading (C13, C14)', () => {
    it.each([
        ['before its element is on the page', 50],
        ['while its picture loads', 200],
    ])('Single to Compare, pressed %s, draws the pair, and Next works', async (_name, pressedAfter) => {
        const ctx = makeViewer(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        await step(ctx, ctx.showMedia());
        ctx.nextMedia(); // b.jpg: its render waits 150 ms before it puts the picture on the page
        await vi.advanceTimersByTimeAsync(pressedAfter);
        expect(ctx.isLoading, 'setup').toBe(true);
        await step(ctx, ctx.switchMode('compare'), 400);
        expect(screen(ctx)).toBe('a.jpg | b.jpg');
        ctx.nextMedia();
        await step(ctx);
        expect(screen(ctx)).toBe('c.jpg | d.jpg');
        expect(pageMedia(ctx)).toHaveLength(2);
    });

    it('Compare to Single draws the left file of the pair, so a like moves the file on screen', async () => {
        const ctx = makeViewer(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], { isCompareMode: true, currentIndex: 2 });
        ctx.showMedia();
        await vi.advanceTimersByTimeAsync(100);
        expect(ctx.isLoading, 'setup').toBe(true);
        await step(ctx, ctx.switchMode('single'));
        expect(screen(ctx)).toBe('c.jpg');
        await step(ctx, ctx.handleLike());
        expect(ctx.moved).toEqual(['c.jpg']);
    });

    it('Single pressed again while a picture loads draws the file the cursor went to', async () => {
        const ctx = makeViewer(['a.jpg', 'b.jpg', 'c.jpg']);
        await step(ctx, ctx.showMedia());
        ctx.nextMedia();
        await vi.advanceTimersByTimeAsync(200);
        await step(ctx, ctx.switchMode('single'));
        expect(screen(ctx)).toBe(ctx.mediaFiles[ctx.currentIndex].name);
        expect(pageMedia(ctx)).toHaveLength(1);
    });

    it('Compare pressed again while its pair loads leaves the pair to finish', async () => {
        const ctx = makeViewer(['a.jpg', 'b.jpg', 'c.jpg'], { isCompareMode: true });
        ctx.showMedia();
        await vi.advanceTimersByTimeAsync(100);
        await step(ctx, ctx.switchMode('compare'));
        expect(screen(ctx)).toBe('a.jpg | b.jpg');
        expect(ctx.isLoading).toBe(false);
    });
});

describe('the undo of one file of a pair rating puts it back in its own place (C18, C19)', () => {
    /** Rates the pair on screen with `held` kept by another program, then lets it go. */
    async function rateWithHeld(ctx, held, rate) {
        ctx.locked.add(held);
        await step(ctx, rate(ctx));
        ctx.locked.clear();
    }

    it.each([
        ['the first pair, right file moved', 0, '/open/a.jpg', (ctx) => ctx.handleRightLike(), 'a.jpg | b.jpg'],
        ['the first pair, left file moved', 0, '/open/b.jpg', (ctx) => ctx.handleLeftLike(), 'a.jpg | b.jpg'],
        ['the last pair, right file moved', 2, '/open/c.jpg', (ctx) => ctx.handleRightLike(), 'c.jpg | d.jpg'],
        ['the last pair, left file moved', 2, '/open/d.jpg', (ctx) => ctx.handleLeftLike(), 'c.jpg | d.jpg'],
    ])('after a rating of which only half went through: %s (C18)', async (_name, currentIndex, held, rate, pair) => {
        const ctx = await comparing(undefined, { currentIndex });
        expect(screen(ctx), 'setup').toBe(pair);
        await rateWithHeld(ctx, held, rate);
        expect(ctx.moved, 'setup').toHaveLength(1);
        await step(ctx, ctx.handleCancel());
        expect(`${order(ctx)}; ${screen(ctx)}`).toBe(`a b c d; ${pair}`);
    });

    it.each([
        ['the first pair, right file held', 0, '/dislike/b.jpg', 'a.jpg | b.jpg'],
        ['the first pair, left file held', 0, '/like/a.jpg', 'a.jpg | b.jpg'],
        ['the last pair, right file held', 2, '/dislike/d.jpg', 'c.jpg | d.jpg'],
        ['the last pair, left file held', 2, '/like/c.jpg', 'c.jpg | d.jpg'],
    ])('after an undo that brought back only one of the two: %s (C19)', async (_name, currentIndex, held, pair) => {
        const ctx = await comparing(undefined, { currentIndex });
        await step(ctx, ctx.handleLeftLike());
        ctx.locked.add(held);
        await step(ctx, ctx.handleCancel());
        expect(ctx.mediaFiles, 'setup').toHaveLength(3);
        ctx.locked.clear();
        await step(ctx, ctx.handleCancel());
        expect(`${order(ctx)}; ${screen(ctx)}`).toBe(`a b c d; ${pair}`);
    });

    it('after a new order it goes to the end: its old place means nothing there', async () => {
        const ctx = await comparing();
        await rateWithHeld(ctx, '/open/b.jpg', (c) => c.handleLeftLike());
        ctx.mediaFiles = ctx.mediaFiles.toReversed(); // d c b
        ctx._orderGeneration++;
        await step(ctx, ctx.handleCancel());
        expect(`${order(ctx)}; ${screen(ctx)}`).toBe('d c b a; b.jpg | a.jpg');
    });

    it('control: a single-mode move still comes back at the cursor', async () => {
        const ctx = makeViewer(['a.jpg', 'b.jpg', 'c.jpg'], { currentIndex: 1 });
        await step(ctx, ctx.showMedia());
        await step(ctx, ctx.handleLike());
        await step(ctx, ctx.handleCancel());
        expect(`${order(ctx)}; ${screen(ctx)}`).toBe('a b c; b.jpg');
    });
});

describe('a move that cannot be undone does not hold up the undo of the ones before it (C05)', () => {
    const notes = (ctx, kind) => ctx.notifier.show.mock.calls.filter(([, type]) => type === kind).map(([text]) => text);
    const undo = async (ctx, times = 1) => {
        for (let i = 0; i < times; i++) await step(ctx, ctx.handleCancel());
    };

    it('Single mode: it gets a second try, then the next Undo takes the move before it', async () => {
        const ctx = makeViewer(['a.jpg', 'b.jpg', 'c.jpg']);
        await step(ctx, ctx.showMedia());
        await step(ctx, ctx.handleLike()); // a
        await step(ctx, ctx.handleLike()); // b
        ctx.disk.delete('/like/b.jpg'); // another program took it away
        await undo(ctx);
        expect(ctx.moveHistory.at(-1).fileName).toBe('b.jpg');
        expect(notes(ctx, 'info')).toEqual([]);
        await undo(ctx);
        expect(notes(ctx, 'error')).toEqual(Array(2).fill('❌ Failed to undo move: ENOENT'));
        expect(notes(ctx, 'info')).toEqual(['b.jpg is skipped for now: the next Undo takes the move before it']);
        await undo(ctx);
        expect(`${order(ctx)}; ${screen(ctx)}`).toBe('a c; a.jpg');

        ctx.disk.add('/like/b.jpg'); // it is back, and so is its undo: nothing was given up
        await undo(ctx);
        expect(order(ctx)).toContain('b');
        expect(ctx.moveHistory).toEqual([]);
    });

    it('a second try that works leaves the order of the others alone', async () => {
        const ctx = makeViewer(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        await step(ctx, ctx.showMedia());
        for (let i = 0; i < 3; i++) await step(ctx, ctx.handleLike()); // a, b, c
        ctx.locked.add('/like/c.jpg');
        await undo(ctx);
        ctx.locked.clear();
        await undo(ctx, 2);
        expect(order(ctx)).toBe('b c d');
    });

    it('the only move left stays where it is, however often it fails', async () => {
        const ctx = makeViewer(['a.jpg', 'b.jpg']);
        await step(ctx, ctx.showMedia());
        await step(ctx, ctx.handleLike());
        ctx.locked.add('/like/a.jpg');
        await undo(ctx, 3);
        expect(notes(ctx, 'error')).toEqual(Array(3).fill('❌ Failed to undo move: EBUSY'));
        expect(notes(ctx, 'info')).toEqual([]);
        ctx.locked.clear();
        await undo(ctx);
        expect(order(ctx)).toBe('a b');
    });

    it('a batch of dislikes that fails as a whole', async () => {
        const ctx = makeViewer(['a.jpg', 'b.jpg'], { _undoSkipBatch: async (entry) => ctx.moveHistory.push(entry) });
        await step(ctx, ctx.showMedia());
        await step(ctx, ctx.handleLike()); // a
        ctx.moveHistory.push({ skipBatch: true, files: [{}, {}] });
        await undo(ctx, 3);
        expect(notes(ctx, 'info')).toEqual(['2 files are skipped for now: the next Undo takes the move before it']);
        expect(order(ctx)).toBe('a b');
    });

    it('Compare mode: a special move', async () => {
        const ctx = await comparing(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg']);
        await step(ctx, ctx.handleLeftLike()); // a, b
        await step(ctx, ctx.moveToSpecialFolder('left')); // c
        ctx.disk.delete('/special/c.jpg');
        await undo(ctx, 3);
        expect(`${order(ctx)}; ${screen(ctx)}`).toBe('a b d e; a.jpg | b.jpg');
    });

    it('Compare mode: a pair of which neither file comes back stays a pair', async () => {
        const ctx = await comparing(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg']);
        await step(ctx, ctx.handleLeftLike()); // a, b
        await step(ctx, ctx.handleLeftLike()); // c, d
        ctx.locked.add('/like/c.jpg').add('/dislike/d.jpg');
        await undo(ctx, 3);
        expect(`${order(ctx)}; ${screen(ctx)}`).toBe('a b e f; a.jpg | b.jpg');
        ctx.locked.clear();
        await undo(ctx);
        expect(screen(ctx)).toBe('c.jpg | d.jpg');
        expect(ctx.mediaFiles).toHaveLength(6);
    });
});

describe('Remove on the notice of a file that could not be loaded', () => {
    const LETTERS = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'];

    /** Single mode on the file at `index`, which fails to load: its notice stays open. */
    async function withNotice(names, index) {
        const ctx = makeViewer(names, { currentIndex: index });
        ctx.showMedia();
        await vi.advanceTimersByTimeAsync(10);
        fire(pageMedia(ctx)[0], 'error');
        expect(ctx.notices, 'setup').toHaveLength(1);
        return ctx;
    }
    const press = async (ctx) => {
        ctx.notices[0]();
        await step(ctx, null, 350);
    };

    it('during a tournament takes the file out of it, and the tournament pair stays on screen (C22)', async () => {
        const ctx = await withNotice(LETTERS, 5);
        const names = LETTERS.map((n) => `/open/${n}`);
        ctx.isTournamentMode = true;
        ctx.tournament.engine = new TournamentEngine(names, new SwissStrategy(), {
            rounds: 2,
            round1Pairings: [
                [names[2], names[4]],
                [names[0], names[3]],
                [names[1], names[5]],
            ],
        });
        await step(ctx, ctx.showTournamentPair());
        expect(screen(ctx), 'setup').toBe('c.jpg | e.jpg');
        await press(ctx);
        expect(screen(ctx)).toBe('c.jpg | e.jpg');
        expect(order(ctx)).toBe('a b c d e');
        expect(ctx.tournament.engine.files).not.toContain('/open/f.jpg');
        await step(ctx, ctx.handleLeftLike());
        expect(ctx.tournament.engine.getTier('/open/c.jpg')).toBe(1);
    });

    it.each([
        ['Single', false, 'c.jpg', 'd.jpg'],
        ['Compare', true, 'c.jpg | d.jpg', 'e.jpg | f.jpg'],
    ])('of an earlier file keeps the one on screen, in %s mode (C21)', async (_mode, isCompareMode, seen, next) => {
        const ctx = await withNotice(LETTERS, 0);
        ctx.cleanupCurrentMedia();
        Object.assign(ctx, { isCompareMode, currentIndex: 2 });
        await step(ctx, ctx.showMedia());
        expect(screen(ctx), 'setup').toBe(seen);
        await press(ctx);
        expect(screen(ctx)).toBe(seen);
        ctx.nextMedia();
        await step(ctx);
        expect(screen(ctx)).toBe(next);
    });

    it('control: of a later file keeps the one on screen', async () => {
        const ctx = await withNotice(LETTERS, 5);
        ctx.currentIndex = 1;
        await step(ctx, ctx.showMedia());
        await press(ctx);
        expect(screen(ctx)).toBe('b.jpg');
    });

    it('of the file on screen shows the one after it', async () => {
        const ctx = await withNotice(['a.jpg', 'b.jpg', 'c.jpg'], 1);
        await press(ctx);
        expect(screen(ctx)).toBe('c.jpg');
    });

    it('of the last file of the list, while it is on screen, shows the one before it', async () => {
        const ctx = await withNotice(['a.jpg', 'b.jpg', 'c.jpg'], 2);
        await press(ctx);
        expect(screen(ctx)).toBe('b.jpg');
    });

    it('with two files left in Compare mode goes to Single mode and shows the other one (C20)', async () => {
        const ctx = makeViewer(['a.jpg', 'b.jpg'], { isCompareMode: true });
        ctx.showMedia();
        await vi.advanceTimersByTimeAsync(100);
        fire(ctx.leftMedia, 'load');
        fire(ctx.rightMedia, 'error');
        await press(ctx);
        expect(ctx.isCompareMode).toBe(false);
        expect(screen(ctx)).toBe('a.jpg');
    });
});

describe('Next and Previous in the AI order of Compare mode (C23)', () => {
    const scored = (...pairs) => new Map(pairs.map(([name, score]) => [`/open/${name}.jpg`, score]));
    const LETTERS = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'];
    const inAiOrder = (predictionScores) => comparing(LETTERS, { isSortedByPrediction: true, predictionScores });

    it.each([
        ['Next', (ctx) => ctx.nextMedia(), 'c.jpg | d.jpg'],
        ['Previous', (ctx) => ctx.previousMedia(), 'e.jpg | f.jpg'],
    ])('%s moves on with fewer than two scored files left, when the pairs follow the list', async (_name, go, seen) => {
        const ctx = await inAiOrder(scored(['a', 0.9]));
        expect(screen(ctx), 'setup').toBe('a.jpg | b.jpg');
        go(ctx);
        await step(ctx);
        expect(screen(ctx)).toBe(seen);
    });

    it('control: with two scored files, Next shows the next AI pair', async () => {
        const ctx = await inAiOrder(scored(['a', 0.1], ['b', 0.9], ['c', 0.8], ['d', 0.2]));
        const first = screen(ctx);
        ctx.nextMedia();
        await step(ctx);
        expect(screen(ctx)).not.toBe(first);
        expect(ctx.mlComparePairIndex).toBe(1);
        expect(ctx.currentIndex).toBe(0);
    });
});

describe('Next on the empty screen with Undo last move (C24)', () => {
    const undoOffered = (ctx) =>
        Boolean(ctx.mediaContainer.querySelector('.empty-state-undo')) && ctx.dropZone.style.display === 'none';

    it.each([
        ['Next', (ctx) => ctx.nextMedia()],
        ['Previous', (ctx) => ctx.previousMedia()],
    ])('%s keeps the button', async (_name, go) => {
        const ctx = makeViewer(['a.jpg']);
        await step(ctx, ctx.showMedia());
        await step(ctx, ctx.handleLike());
        expect(undoOffered(ctx), 'setup').toBe(true);
        go(ctx);
        await step(ctx);
        expect(undoOffered(ctx)).toBe(true);
    });

    it('Remove of the last file left keeps the button for the moves made before it', async () => {
        const ctx = makeViewer(['a.jpg', 'b.jpg']);
        await step(ctx, ctx.showMedia());
        ctx.handleLike();
        await vi.advanceTimersByTimeAsync(400);
        fire(pageMedia(ctx)[0], 'error');
        ctx.notices[0]();
        await step(ctx);
        expect(undoOffered(ctx)).toBe(true);
    });

    it('control: with nothing to undo it stays the start screen', async () => {
        const ctx = makeViewer([]);
        ctx.nextMedia();
        await step(ctx);
        expect(undoOffered(ctx)).toBe(false);
    });
});

describe('an Undo that moves a file back in Tournament mode is a file action (B67)', () => {
    const NAMES = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'];
    const PAIRS = [
        ['a.jpg', 'b.jpg'],
        ['c.jpg', 'd.jpg'],
    ];

    /** a.jpg was moved to the special folder, and its undo waits on a slow disk until `finish`. */
    async function undoOnSlowDisk() {
        const ctx = await inTournament(NAMES, PAIRS);
        await step(ctx, ctx.handleTournamentSpecial('left'));
        const { moveFile } = globalThis.window.electronAPI;
        const disk = deferred();
        globalThis.window.electronAPI.moveFile = async (args) => {
            await disk.promise;
            return moveFile(args);
        };
        const undo = ctx.handleTournamentUndo();
        await vi.advanceTimersByTimeAsync(10);
        const finish = async () => {
            disk.resolve();
            await step(ctx, undo);
        };
        return { ctx, finish };
    }
    const notes = (ctx) => ctx.notifier.show.mock.calls.map(([text]) => text);

    it('leaving the tournament waits for it, so the file comes back into the tournament with its place', async () => {
        const { ctx, finish } = await undoOnSlowDisk();
        await ctx.switchMode('single');
        expect(ctx.showTournamentLeavePrompt).not.toHaveBeenCalled();
        expect(notes(ctx)).toContain('Wait for the move to finish');
        await finish();
        expect(ctx.tournament.engine.files).toContain('/open/a.jpg');
        expect(ctx.restoreFeatureCachesFromHistory).toHaveBeenCalledOnce(); // its bulk label, above all
        expect(ctx.moveHistory).toEqual([]);
        expect(ctx._fileOpInFlight).toBe(false);
        await ctx.switchMode('single');
        expect(ctx.showTournamentLeavePrompt).toHaveBeenCalledOnce();
    });

    it('pressed while a special move still runs, it says so and takes no pick back', async () => {
        const ctx = await inTournament(NAMES, PAIRS);
        await step(ctx, ctx.handleLeftLike()); // a pick
        const move = ctx.handleTournamentSpecial('left');
        await vi.advanceTimersByTimeAsync(10);
        await ctx.handleTournamentUndo();
        expect(notes(ctx)).toContain('A move is still in progress — press Undo again in a moment');
        await step(ctx, move);
        expect(ctx.tournament.engine.history.map((entry) => entry.kind)).toEqual(['pick', 'special']);
    });

    it('releases the guard when the file cannot be moved back', async () => {
        const ctx = await inTournament(NAMES, PAIRS);
        await step(ctx, ctx.handleTournamentSpecial('left'));
        ctx.locked.add('/special/a.jpg');
        await step(ctx, ctx.handleTournamentUndo());
        expect(ctx._fileOpInFlight).toBe(false);
        expect(ctx.tournament.engine.peekUndoKind()).toBe('special');
    });
});

describe('Compare chosen in a tournament whose next pair is still loading (B67)', () => {
    const NAMES = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'];
    const PAIRS = [
        ['a.jpg', 'b.jpg'],
        ['c.jpg', 'd.jpg'],
    ];

    it('draws the pair as Compare does, so a like waits until both files are on screen', async () => {
        const ctx = await inTournament(NAMES, PAIRS);
        await ctx.handleLeftLike(); // c and d are on the page, not loaded
        await ctx._applyModeSwitch('compare'); // what the leave prompt goes on with
        expect(ctx.isTournamentMode).toBe(false);
        ctx.handleLeftLike();
        await vi.advanceTimersByTimeAsync(300);
        expect(ctx.moved).toEqual([]);
        finishLoads(ctx);
        expect(screen(ctx)).toBe('c.jpg | d.jpg');
        await step(ctx, ctx.handleLeftLike());
        expect(ctx.moved).toEqual(['c.jpg', 'd.jpg']);
    });

    it('a file of that pair that cannot be loaded gets its notice with Remove', async () => {
        const ctx = await inTournament(NAMES, PAIRS);
        await ctx.handleLeftLike();
        await ctx._applyModeSwitch('compare');
        await vi.advanceTimersByTimeAsync(300);
        fire(ctx.leftMedia, 'error');
        expect(ctx.notices).toHaveLength(1);
    });

    it('control: a loaded pair stays as it is', async () => {
        const ctx = await inTournament(NAMES, PAIRS);
        const before = pageMedia(ctx);
        await step(ctx, ctx._applyModeSwitch('compare'));
        expect(pageMedia(ctx)).toEqual(before);
        expect(screen(ctx)).toBe('a.jpg | b.jpg');
    });
});

it('a key pressed in the 100 ms before Compare draws its pair moves nothing: the pair before is not on screen', async () => {
    const ctx = await comparing();
    await step(ctx, ctx.switchMode('single'));
    ctx.switchMode('compare');
    await vi.advanceTimersByTimeAsync(20);
    expect(screen(ctx), 'setup').toBe('empty');
    ctx.handleLeftLike();
    ctx.moveToSpecialFolder('left');
    await vi.advanceTimersByTimeAsync(600);
    finishLoads(ctx);
    expect(ctx.moved).toEqual([]);
    expect(screen(ctx)).toBe('a.jpg | b.jpg');
});

describe('a bulk rating undone while the move of one of its files waits at the bottom of the history', () => {
    it.each([
        ['it had no label before', undefined],
        ['it was rated bad before', 'bad'],
    ])('the undone label does not come back with the file: %s', async (_name, previous) => {
        const ctx = makeViewer(['a.jpg', 'b.jpg', 'c.jpg'], {
            undoBulkRating: extract('undoBulkRating'),
            restoreFeatureCachesFromHistory: extract('restoreFeatureCachesFromHistory'),
        });
        const pair = ctx.bulkPairKey('a.jpg', 'b.jpg');
        ctx.bulkRated.set('a.jpg', 'good').set('b.jpg', 'good'); // just marked good together
        ctx.bulkRatedPairs.add(pair);
        ctx.moveHistory.push({ bothGood: true, bulkFiles: [{ name: 'a.jpg', previous }, { name: 'b.jpg' }] });
        await step(ctx, ctx.showMedia());
        await step(ctx, ctx.handleLike()); // a
        ctx.locked.add('/like/a.jpg');
        for (let i = 0; i < 3; i++) await step(ctx, ctx.handleCancel()); // fails twice, then the bulk rating's undo
        expect([...ctx.bulkRated], 'setup').toEqual([]);

        ctx.locked.clear();
        await step(ctx, ctx.handleCancel());
        expect(order(ctx)).toBe('a b c');
        expect(ctx.bulkRated.get('a.jpg')).toBe(previous);
        expect(ctx.bulkRatedPairs.size).toBe(0); // and the two can meet again
    });
});

describe("a tournament's special move undone in Single mode, after Escape from the summary", () => {
    /** Four files in two pairs: a.jpg went to the special folder, and the tournament over the rest is complete. */
    async function leftFromTheSummary() {
        const ctx = await inTournament(
            ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'],
            [
                ['a.jpg', 'b.jpg'],
                ['c.jpg', 'd.jpg'],
            ]
        );
        await step(ctx, ctx.handleTournamentSpecial('left'));
        const { engine } = ctx.tournament;
        for (let pair; (pair = engine.getCurrentPair()); ) engine.recordResult(pair.left, pair.right);
        await step(ctx, ctx.switchMode('single'));
        expect(ctx.isTournamentMode, 'setup').toBe(false);
        return { ctx, engine };
    }

    it('leaves no Undo in the tournament that would look for the file in the special folder', async () => {
        const { ctx, engine } = await leftFromTheSummary();
        await step(ctx, ctx.handleCancel());
        expect(ctx.disk.has('/open/a.jpg')).toBe(true);
        expect(engine.peekUndoKind()).toBeNull();
        expect(ctx.notifier.show.mock.calls.map(([text]) => text)).toContain('Tournament undo history cleared');
    });

    it('control: the undo of another move leaves the picks to be undone', async () => {
        const { ctx, engine } = await leftFromTheSummary();
        await step(ctx, ctx.handleLike());
        await step(ctx, ctx.handleCancel());
        expect(engine.peekUndoKind()).toBe('pick');
    });
});
