// What is on screen after an action: the real MediaViewer methods on page-harness.js's made-up page. Most of these are
// the AI Pro hub's checks C13 to C24 (2026-12-30), each red before its repair.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeViewer, installPage, removePage, step, fire, finishLoads, pageMedia, screen } from './page-harness.js';
import { deferred } from './feature-cache-harness.js';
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
