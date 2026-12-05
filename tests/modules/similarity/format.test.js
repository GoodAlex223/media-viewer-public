// The similarity module's own pure helpers (modules/similarity/ui/format.js; v2 P1b plan Task 11). formatTimeAgo's
// cases moved from tests/media-viewer-utils.test.js unchanged (the module's copy is now the only one, D11);
// marksDiffer is the module's stand-in for core/order.js's userActedSince, which a module may not import, and
// stoppedSignal the view over the hash pool's isStopped that host.media.decodeJxl reads at a queued turn.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { formatTimeAgo, marksDiffer, stoppedSignal } from '../../../modules/similarity/ui/format.js';
import { takeUserMark, userActedSince } from '../../../core/order.js';

describe('formatTimeAgo', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-03-12T12:00:00Z'));
    });

    it('returns "just now" for < 60 seconds', () => {
        const timestamp = Date.now() - 30 * 1000;
        expect(formatTimeAgo(timestamp)).toBe('just now');
    });

    it('returns singular minute', () => {
        const timestamp = Date.now() - 60 * 1000;
        expect(formatTimeAgo(timestamp)).toBe('1 minute ago');
    });

    it('returns plural minutes', () => {
        const timestamp = Date.now() - 5 * 60 * 1000;
        expect(formatTimeAgo(timestamp)).toBe('5 minutes ago');
    });

    it('returns singular hour', () => {
        const timestamp = Date.now() - 60 * 60 * 1000;
        expect(formatTimeAgo(timestamp)).toBe('1 hour ago');
    });

    it('returns plural hours', () => {
        const timestamp = Date.now() - 3 * 60 * 60 * 1000;
        expect(formatTimeAgo(timestamp)).toBe('3 hours ago');
    });

    it('returns singular day', () => {
        const timestamp = Date.now() - 24 * 60 * 60 * 1000;
        expect(formatTimeAgo(timestamp)).toBe('1 day ago');
    });

    it('returns weeks', () => {
        const timestamp = Date.now() - 14 * 24 * 60 * 60 * 1000;
        expect(formatTimeAgo(timestamp)).toBe('2 weeks ago');
    });

    afterEach(() => {
        vi.useRealTimers();
    });
});

// The run's early "user acted" check compares two marks from host.order.mark() (core's takeUserMark): it must agree
// with core's own userActedSince on every field a user action moves.
describe('marksDiffer agrees with core/order.js userActedSince', () => {
    const viewer = () => ({
        mediaFiles: [{ path: '/f/a' }, { path: '/f/b' }],
        currentIndex: 0,
        mlComparePairIndex: 0,
        moveHistory: [{ id: 1 }],
        isTournamentMode: false,
        isCompareMode: false,
    });

    it.each([
        ['nothing', () => {}],
        ['the cursor', (v) => (v.currentIndex = 1)],
        ['the file at the cursor', (v) => (v.mediaFiles = [{ path: '/f/x' }, { path: '/f/b' }])],
        ['the compare pair', (v) => (v.mlComparePairIndex = 2)],
        ['a new history entry', (v) => v.moveHistory.push({ id: 2 })],
        ['a different top entry', (v) => (v.moveHistory = [{ id: 3 }])],
        ['the mode', (v) => (v.isCompareMode = true)],
    ])('when %s changed', (_l, act) => {
        const v = viewer();
        const before = takeUserMark(v);
        act(v);
        const after = takeUserMark(v);
        expect(marksDiffer(before, after)).toBe(userActedSince(before, after));
    });
});

describe('stoppedSignal', () => {
    it('reads isStopped when asked, and no function reads as not stopped', () => {
        let stopped = false;
        const signal = stoppedSignal(() => stopped);
        expect(signal.aborted).toBe(false);
        stopped = true;
        expect(signal.aborted).toBe(true);
        expect(stoppedSignal(null).aborted).toBe(false);
    });
});
