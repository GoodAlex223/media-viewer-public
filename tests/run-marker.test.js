// G1: each E2E run leaves a marker in the temp folder while it runs (tests/e2e/helpers/run-marker.js), so a run that
// starts during another one can see it and take one worker. A marker whose process is gone is ignored and removed.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { MAX_RUN_AGE_MS, RUN_MARKER_PREFIX, countOtherLiveRuns, writeRunMarker } from './e2e/helpers/run-marker.js';

let dir;
beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mv-run-marker-test-'));
});
afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

const plant = (pid) => writeFileSync(join(dir, `${RUN_MARKER_PREFIX}${pid}.json`), '{}');

describe('countOtherLiveRuns', () => {
    it('counts the markers of other live runs, not its own', () => {
        plant(111);
        plant(222);
        plant(999);
        const isAlive = (pid) => pid === 111 || pid === 999;
        expect(countOtherLiveRuns({ dir, pid: 999, isAlive })).toBe(1);
    });

    it("ignores a dead run's marker, and removes it", () => {
        plant(222);
        expect(countOtherLiveRuns({ dir, pid: 999, isAlive: () => false })).toBe(0);
        expect(readdirSync(dir)).toEqual([]);
    });

    // A run killed before it could remove its marker (taskkill /F, a reboot) leaves it behind, and Windows can give its
    // process id to a long-lived process (PR #5 review #4): past the age bound, a live id no longer counts.
    it('ignores a marker older than the bound even when its id is alive, and removes it', () => {
        plant(222);
        const old = (Date.now() - MAX_RUN_AGE_MS - 60_000) / 1000;
        utimesSync(join(dir, `${RUN_MARKER_PREFIX}222.json`), old, old);
        expect(countOtherLiveRuns({ dir, pid: 999, isAlive: () => true })).toBe(0);
        expect(readdirSync(dir)).toEqual([]);
    });

    it('counts a live marker inside the bound', () => {
        plant(222);
        const recent = (Date.now() - MAX_RUN_AGE_MS + 60_000) / 1000;
        utimesSync(join(dir, `${RUN_MARKER_PREFIX}222.json`), recent, recent);
        expect(countOtherLiveRuns({ dir, pid: 999, isAlive: () => true })).toBe(1);
    });

    it('the bound is more than twice the longest full run measured (about 13 min at one worker)', () => {
        expect(MAX_RUN_AGE_MS).toBe(30 * 60_000);
    });

    it('ignores files that are not markers', () => {
        writeFileSync(join(dir, `${RUN_MARKER_PREFIX}abc.json`), '{}');
        writeFileSync(join(dir, 'mv-e2e-launch-x'), '');
        expect(countOtherLiveRuns({ dir, pid: 999, isAlive: () => true })).toBe(0);
    });

    it('a folder it cannot read counts as no other run', () => {
        expect(countOtherLiveRuns({ dir: join(dir, 'missing'), pid: 999, isAlive: () => true })).toBe(0);
    });
});

describe('writeRunMarker', () => {
    it('writes this run’s marker and gives back a remover', () => {
        const remove = writeRunMarker({ dir, pid: 4242 });
        expect(readdirSync(dir)).toEqual([`${RUN_MARKER_PREFIX}4242.json`]);
        expect(countOtherLiveRuns({ dir, pid: 1, isAlive: (pid) => pid === 4242 })).toBe(1);
        remove();
        expect(readdirSync(dir)).toEqual([]);
        remove(); // a second call is harmless
    });
});
