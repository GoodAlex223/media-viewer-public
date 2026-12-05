// core/media.js (v2 P1b plan Task 4): the queue of JXL decodes a hash asks for, one at a time app-wide (PR #87 review
// #1). The cases moved here from tests/similarity-sort-glue.test.js ("JXL decodes for hashing run one at a time") with
// their assertions unchanged; a stopped run is now an aborted signal (the similarity module passes a view over its hash
// pool's isStopped: its own stoppedSignal, tests/modules/similarity/format.test.js).
import { describe, it, expect, vi } from 'vitest';
import { MediaService, HASH_JXL_TURN_TIMEOUT_MS } from '../core/media.js';
import { stoppedSignal } from '../modules/similarity/ui/format.js';
import { MAIN_ROUTE_TIMEOUT_MS } from '../modules/similarity/ui/main-thread-hash.js';

const flush = () => new Promise((r) => setTimeout(r, 0));

function jxlService() {
    const pending = [];
    const decodeJxl = vi.fn(
        (p) =>
            new Promise((resolve, reject) => {
                pending.push({ p, resolve: () => resolve({ frames: [{ pngBytes: p }] }), reject });
            })
    );
    const svc = new MediaService({ decodeJxl, isJxl: () => true, releaseVideo: vi.fn(), toMediaUrl: (p) => `u:${p}` });
    return { svc, decodeJxl, pending };
}

describe('MediaService.decodeJxlForHash: one at a time', () => {
    it('a decode starts only when the one before it settled, and a failed one does not stall the queue', async () => {
        const { svc, decodeJxl, pending } = jxlService();
        const a = svc.decodeJxlForHash('/f/a.jxl');
        const b = svc.decodeJxlForHash('/f/b.jxl');
        const c = svc.decodeJxlForHash('/f/c.jxl');
        a.catch(() => {});
        await flush();
        expect(decodeJxl.mock.calls.map((x) => x[0])).toEqual(['/f/a.jxl']);
        pending[0].reject(new Error('JXL decode timeout'));
        await flush();
        expect(decodeJxl.mock.calls.map((x) => x[0])).toEqual(['/f/a.jxl', '/f/b.jxl']);
        pending[1].resolve();
        expect((await b).frames[0].pngBytes).toBe('/f/b.jxl');
        await flush();
        pending[2].resolve();
        await c;
        await expect(a).rejects.toThrow('JXL decode timeout');
        expect(decodeJxl).toHaveBeenCalledTimes(3);
    });

    it("a stopped run's queued decode skips its turn, and the next one still runs", async () => {
        const { svc, decodeJxl, pending } = jxlService();
        const run = new AbortController();
        const a = svc.decodeJxlForHash('/f/a.jxl');
        const b = svc.decodeJxlForHash('/f/b.jxl', { signal: run.signal });
        const c = svc.decodeJxlForHash('/f/c.jxl');
        await flush();
        run.abort(); // the run's Cancel while a decodes
        pending[0].resolve();
        await a;
        await expect(b).rejects.toThrow('Stopped');
        await flush();
        expect(decodeJxl.mock.calls.map((x) => x[0])).toEqual(['/f/a.jxl', '/f/c.jxl']);
        pending[1].resolve();
        expect((await c).frames[0].pngBytes).toBe('/f/c.jxl');
    });

    it('a view over isStopped is read at the turn, not at the call', async () => {
        const { svc, decodeJxl, pending } = jxlService();
        let stopped = false;
        const a = svc.decodeJxlForHash('/f/a.jxl');
        const b = svc.decodeJxlForHash('/f/b.jxl', { signal: stoppedSignal(() => stopped) });
        await flush();
        stopped = true;
        pending[0].resolve();
        await a;
        await expect(b).rejects.toThrow('Stopped');
        expect(decodeJxl).toHaveBeenCalledOnce();
    });

    // Bounded like the main route: a decode that never settles must not hold the queue for the session.
    it("a decode that never settles gives up its turn after the main route's timeout", async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const { svc, decodeJxl, pending } = jxlService();
            const a = svc.decodeJxlForHash('/f/a.jxl'); // never settled below
            const b = svc.decodeJxlForHash('/f/b.jxl');
            a.catch(() => {});
            await vi.advanceTimersByTimeAsync(HASH_JXL_TURN_TIMEOUT_MS - 1);
            expect(decodeJxl).toHaveBeenCalledOnce();
            await vi.advanceTimersByTimeAsync(1);
            await expect(a).rejects.toThrow('JXL decode timeout');
            expect(decodeJxl).toHaveBeenCalledTimes(2);
            pending[1].resolve();
            expect((await b).frames[0].pngBytes).toBe('/f/b.jxl');
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    // PR #87 round 2 #2: decodeJxl resolves at frame 0, but the worker decodes every frame of an animated JXL before it
    // takes the next request, so the next decode's own 15 s timer ran during the rest of the stream.
    it("the next decode waits for the current file's whole stream, not its frame 0", async () => {
        const { svc, decodeJxl, pending } = jxlService();
        let finishStream;
        const whenComplete = new Promise((resolve) => (finishStream = resolve));
        decodeJxl.mockImplementationOnce(async (p) => ({ frames: [{ pngBytes: p }], whenComplete }));
        const a = svc.decodeJxlForHash('/f/anim.jxl');
        const b = svc.decodeJxlForHash('/f/b.jxl');
        expect((await a).frames[0].pngBytes).toBe('/f/anim.jxl'); // the hash gets its frame 0 at once
        await flush();
        expect(decodeJxl).toHaveBeenCalledOnce(); // b waits while the worker decodes anim's other frames
        finishStream();
        await flush();
        expect(decodeJxl).toHaveBeenCalledTimes(2);
        pending[0].resolve();
        expect((await b).frames[0].pngBytes).toBe('/f/b.jxl');
    });

    it('a stream that never ends frees the queue after the bound', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const { svc, decodeJxl, pending } = jxlService();
            decodeJxl.mockImplementationOnce(async (p) => ({
                frames: [{ pngBytes: p }],
                whenComplete: new Promise(() => {}),
            }));
            await svc.decodeJxlForHash('/f/anim.jxl');
            const b = svc.decodeJxlForHash('/f/b.jxl');
            await vi.advanceTimersByTimeAsync(HASH_JXL_TURN_TIMEOUT_MS - 1);
            expect(decodeJxl).toHaveBeenCalledOnce();
            await vi.advanceTimersByTimeAsync(1);
            expect(decodeJxl).toHaveBeenCalledTimes(2);
            pending[0].resolve();
            await b;
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('the timeout is the one the caller gives', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const decodeJxl = vi.fn(() => new Promise(() => {}));
            const svc = new MediaService({
                decodeJxl,
                isJxl: () => true,
                releaseVideo: () => {},
                toMediaUrl: (p) => p,
                timeoutMs: 50,
            });
            const a = svc.decodeJxlForHash('/f/a.jxl');
            a.catch(() => {});
            await vi.advanceTimersByTimeAsync(50);
            await expect(a).rejects.toThrow('JXL decode timeout');
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('MediaService pass-throughs', () => {
    it('toUrl, isJxl and releaseVideo call their deps', () => {
        const releaseVideo = vi.fn();
        const svc = new MediaService({
            decodeJxl: vi.fn(),
            isJxl: (p) => p.endsWith('.jxl'),
            releaseVideo,
            toMediaUrl: (p) => `app://x/${p}`,
        });
        expect(svc.toUrl('a.png')).toBe('app://x/a.png');
        expect([svc.isJxl('a.jxl'), svc.isJxl('a.png')]).toEqual([true, false]);
        const video = {};
        svc.releaseVideo(video);
        expect(releaseVideo).toHaveBeenCalledWith(video);
    });
});

// PR #2 review #7: core may not import a module's file, so core/media.js keeps its own copy of the main hash route's
// bound. Before v2 the renderer passed the route's constant in; this pins the two together.
describe('the hash JXL turn timeout', () => {
    it("equals the main hash route's own timeout (MAIN_ROUTE_TIMEOUT_MS)", () => {
        expect(HASH_JXL_TURN_TIMEOUT_MS).toBe(MAIN_ROUTE_TIMEOUT_MS);
    });
});
