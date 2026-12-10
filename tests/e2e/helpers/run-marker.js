/**
 * One marker file per E2E run in the temp folder while it runs (G1), so a run that starts during another one can see it
 * and take one worker (worker-count.js): two runs that start close together would otherwise both read the same free
 * memory and both take extra workers. A marker whose process is gone (a run that was killed) is ignored and removed, and
 * so is one older than MAX_RUN_AGE_MS: a killed run's process id can be given to a long-lived process (PR #5 review #4).
 * Node built-ins only, so playwright.config.js and a unit test (tests/run-marker.test.js) can both load it.
 */
import { readdirSync, statSync, unlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

export const RUN_MARKER_PREFIX = 'mv-e2e-run-';
const MARKER_NAME = new RegExp(`^${RUN_MARKER_PREFIX}(\\d+)\\.json$`);
// Past this, a marker is a leftover whatever its process id: more than twice the longest full run measured (about 13 min
// at one worker). A real run still going past it only lets a later run take more workers, as before the marker.
export const MAX_RUN_AGE_MS = 30 * 60_000;

// Whether a process with this id exists: signal 0 tests without signalling; EPERM means it exists but is not ours.
function processExists(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (err) {
        return err.code === 'EPERM';
    }
}

// The number of other runs whose marker is in `dir`, whose process is alive and whose marker is younger than
// MAX_RUN_AGE_MS; any other marker is removed. A reused process id can only make a run take fewer workers, for at most
// that long. The age is the file's own time, written once at the run's start, so a marker read mid-write still has one.
// A folder that cannot be read counts as no other run.
export function countOtherLiveRuns({ dir = tmpdir(), pid = process.pid, isAlive = processExists } = {}) {
    let names;
    try {
        names = readdirSync(dir);
    } catch {
        return 0;
    }
    let live = 0;
    for (const name of names) {
        const match = MARKER_NAME.exec(name);
        if (!match || Number(match[1]) === pid) {
            continue;
        }
        let modifiedAt;
        try {
            modifiedAt = statSync(join(dir, name)).mtimeMs;
        } catch {
            continue; // its run removed it first
        }
        if (Date.now() - modifiedAt <= MAX_RUN_AGE_MS && isAlive(Number(match[1]))) {
            live++;
        } else {
            try {
                unlinkSync(join(dir, name));
            } catch {
                // Another run removed it first.
            }
        }
    }
    return live;
}

// Writes this run's marker; returns the function that removes it (safe to call twice).
export function writeRunMarker({ dir = tmpdir(), pid = process.pid } = {}) {
    const file = join(dir, `${RUN_MARKER_PREFIX}${pid}.json`);
    writeFileSync(file, JSON.stringify({ pid, startedAt: new Date().toISOString() }));
    return () => {
        try {
            unlinkSync(file);
        } catch {
            // Already gone.
        }
    };
}
