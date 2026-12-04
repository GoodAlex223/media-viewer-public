// core/sorting.js (v2 P1b plan Task 1): the sort-run state the similarity sort and the AI sort share, and the
// perf-log line both write. The expected lines are real ones from a perf log (counts and timings only).
import { describe, expect, it } from 'vitest';
import { SortState, formatSortPerf } from '../core/sorting.js';

describe('SortState', () => {
    it('starts idle', () => {
        const s = new SortState();
        expect(s.isRunning()).toBe(false);
        expect(s.owner).toBe(null);
        expect(s.controller).toBe(null);
    });

    it('begin records the owner and the controller', () => {
        const s = new SortState();
        const c = new AbortController();
        s.begin('similarity', c);
        expect(s.isRunning()).toBe(true);
        expect(s.owner).toBe('similarity');
        expect(s.controller).toBe(c);
    });

    it('begin twice throws and keeps the first run', () => {
        const s = new SortState();
        const first = new AbortController();
        s.begin('similarity', first);
        expect(() => s.begin('ai-sort', new AbortController())).toThrow('a sort is already running');
        expect(s.owner).toBe('similarity');
        expect(s.controller).toBe(first);
    });

    it('end with a stale controller leaves the active run', () => {
        const s = new SortState();
        const active = new AbortController();
        s.begin('ai-sort', active);
        s.end(new AbortController());
        expect(s.isRunning()).toBe(true);
        expect(s.controller).toBe(active);
    });

    it('end with the active controller clears the run, and a new run may begin', () => {
        const s = new SortState();
        const c = new AbortController();
        s.begin('similarity', c);
        s.end(c);
        expect(s.isRunning()).toBe(false);
        expect(s.owner).toBe(null);
        expect(s.controller).toBe(null);
        s.begin('ai-sort', new AbortController());
        expect(s.owner).toBe('ai-sort');
    });

    it("isRunning(owner) is true only for that owner's run", () => {
        const s = new SortState();
        s.begin('ai-sort', new AbortController());
        expect(s.isRunning('similarity')).toBe(false);
        expect(s.isRunning('ai-sort')).toBe(true);
        expect(s.isRunning()).toBe(true);
    });

    it('abort aborts the active controller only', () => {
        const s = new SortState();
        const old = new AbortController();
        s.begin('similarity', old);
        s.end(old);
        const active = new AbortController();
        s.begin('ai-sort', active);
        s.abort();
        expect(active.signal.aborted).toBe(true);
        expect(old.signal.aborted).toBe(false);
    });

    it('abort with nothing running does nothing', () => {
        expect(() => new SortState().abort()).not.toThrow();
    });

    // PR #1 review #9: begin with no controller once left isRunning() true and no end could clear it.
    it.each([
        ['no controller', 'similarity', undefined],
        ['null', 'similarity', null],
        ['a plain object', 'similarity', { abort() {} }],
        ['an empty owner', '', 'controller'],
        ['an owner that is not a string', 7, 'controller'],
    ])('begin with %s throws at the call and starts no run', (_label, owner, controller) => {
        const s = new SortState();
        const c = controller === 'controller' ? new AbortController() : controller;
        expect(() => s.begin(owner, c)).toThrow(TypeError);
        expect(s.isRunning()).toBe(false);
        expect(s.owner).toBe(null);
    });
});

describe('formatSortPerf', () => {
    it("gives a cold similarity run's line, byte for byte", () => {
        const perf = {
            label: 'Similarity sort',
            start: 1000,
            outcome: 'offered',
            files: 14201,
            phases: [
                ['load', 8],
                ['hash', 579963, 'new 14201, worker 14150, fallback 51, skipped 0, pool 3'],
                ['save', 1891],
                ['sort', 361520],
            ],
        };
        expect(formatSortPerf(perf, 99, 1000 + 943422)).toBe(
            'Similarity sort: outcome=offered total=943422ms | load=8ms | hash=579963ms (new 14201, worker 14150, ' +
                'fallback 51, skipped 0, pool 3) | save=1891ms | sort=361520ms | files=14201'
        );
    });

    it("gives an AI sort's line: the default label and the live count", () => {
        const perf = {
            start: 0,
            outcome: 'done',
            phases: [
                ['clipLoad', 367.4],
                ['sourceCacheLoad', 140.6],
                ['training', 35848, 'trained'],
                ['sort', 2],
            ],
        };
        expect(formatSortPerf(perf, 35, 36362.2)).toBe(
            'AI sort: outcome=done total=36362ms | clipLoad=367ms | sourceCacheLoad=141ms | training=35848ms (trained) ' +
                '| sort=2ms | files=35'
        );
    });
});
