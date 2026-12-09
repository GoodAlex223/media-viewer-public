/**
 * One marker file per E2E run in the temp folder while it runs (G1), so a run that starts during another one can see it
 * and take one worker (worker-count.js): two runs that start close together would otherwise both read the same free
 * memory and both take extra workers. A marker whose process is gone (a run that was killed) is ignored and removed.
 * Node built-ins only, so playwright.config.js and a unit test (tests/run-marker.test.js) can both load it.
 */
import { readdirSync, unlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

export const RUN_MARKER_PREFIX = 'mv-e2e-run-';
const MARKER_NAME = new RegExp(`^${RUN_MARKER_PREFIX}(\\d+)\\.json$`);

// Whether a process with this id exists: signal 0 tests without signalling; EPERM means it exists but is not ours.
function processExists(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (err) {
        return err.code === 'EPERM';
    }
}

// The number of other runs whose marker is in `dir` and whose process is alive. A reused process id can only make a
// run take fewer workers. A folder that cannot be read counts as no other run.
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
        if (isAlive(Number(match[1]))) {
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
