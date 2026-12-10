// G1: the E2E worker count, sized to the memory free at the start of each run (tests/e2e/helpers/worker-count.js).
// One worker always runs; each extra one only while the free memory left after it stays above the reserve; never
// above the top count; MV_E2E_WORKERS overrides. Spec 2026-12-09-g1-e2e-side-by-side-design.md § 7.1.
import { describe, it, expect } from 'vitest';
import { pickWorkerCount, WORKERS_ENV } from './e2e/helpers/worker-count.js';

const GiB = 2 ** 30;
const base = { perCopyBytes: 0.5 * GiB, reserveBytes: 2.5 * GiB, topCount: 4 };

describe('pickWorkerCount: the formula', () => {
    it.each([
        [1.5, 4, 1],
        [2.5, 4, 1],
        [3, 4, 2],
        [3.4, 4, 2],
        [4, 4, 4],
        [6, 4, 4],
        [6, 1, 1],
    ])('free %s GiB, top %s → %s', (free, topCount, workers) => {
        expect(pickWorkerCount({ ...base, topCount, freeBytes: free * GiB }).workers).toBe(workers);
    });

    it.each([0, NaN, undefined, -1])('a bad or missing free figure (%s) → 1', (freeBytes) => {
        expect(pickWorkerCount({ ...base, freeBytes }).workers).toBe(1);
    });

    it('names the free memory, the count and the top count', () => {
        expect(pickWorkerCount({ ...base, freeBytes: 6 * GiB }).reason).toBe('free 6.0 GiB → 4 workers (top 4)');
    });
});

// The shipped figures (G1 decision 7, the user's reserve): a second worker from about 1.75 GB free, never a third.
describe('pickWorkerCount: the shipped figures', () => {
    it.each([
        [1.0, 1],
        [1.5, 1],
        [1.7, 1],
        [1.8, 2],
        [3.0, 2],
        [8.0, 2],
    ])('free %s GB → %s', (gb, workers) => {
        expect(pickWorkerCount({ freeBytes: gb * 1e9 }).workers).toBe(workers);
    });
});

// Two suites starting close together would each see the same free memory and both take extra workers (spec § 7.1's
// known limit); a run that starts while another is live takes one (G1, the user's choice).
describe('pickWorkerCount: another E2E run is live', () => {
    it('takes one worker however much memory is free, and says why', () => {
        const pick = pickWorkerCount({ ...base, freeBytes: 8 * GiB, otherRuns: 1 });
        expect(pick.workers).toBe(1);
        expect(pick.reason).toBe('another E2E run is live → 1 workers (free 8.0 GiB)');
    });

    it('no other run leaves the formula alone', () => {
        expect(pickWorkerCount({ ...base, freeBytes: 8 * GiB, otherRuns: 0 }).workers).toBe(4);
    });

    it('MV_E2E_WORKERS still wins', () => {
        expect(pickWorkerCount({ ...base, freeBytes: 8 * GiB, otherRuns: 2, override: '2' }).workers).toBe(2);
    });
});

describe('pickWorkerCount: MV_E2E_WORKERS', () => {
    it('names the variable', () => {
        expect(WORKERS_ENV).toBe('MV_E2E_WORKERS');
    });

    it.each([
        ['3', 3],
        [' 3 ', 3],
        ['1', 1],
    ])('%j → %s, past the top count and the free memory', (override, workers) => {
        const pick = pickWorkerCount({ ...base, topCount: 1, freeBytes: 1 * GiB, override });
        expect(pick.workers).toBe(workers);
        expect(pick.reason).toContain(WORKERS_ENV);
    });

    it.each(['0', '-1', 'abc', '2.5', ''])('%j is ignored with a note, and the formula decides', (override) => {
        const pick = pickWorkerCount({ ...base, freeBytes: 4 * GiB, override });
        expect(pick.workers).toBe(4);
        expect(pick.reason).toContain('ignored MV_E2E_WORKERS');
    });
});
