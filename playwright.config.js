import { defineConfig } from '@playwright/test';
import { freemem } from 'os';
import { countOtherLiveRuns, writeRunMarker } from './tests/e2e/helpers/run-marker.js';
import { WORKERS_ENV, pickWorkerCount } from './tests/e2e/helpers/worker-count.js';

// The worker count is sized to the memory free at the start of each run (G1, tests/e2e/helpers/worker-count.js):
// one always, more only above the reserve, never above the top count, and one while another E2E run is live (its
// marker in the temp folder, run-marker.js); MV_E2E_WORKERS=<n> forces it for one run. Each worker loads this file
// too; only the runner (no TEST_WORKER_INDEX) looks for other runs, leaves its own marker and prints the count.
const isRunner = process.env.TEST_WORKER_INDEX === undefined;
const pick = pickWorkerCount({
    freeBytes: freemem(),
    override: process.env[WORKERS_ENV],
    otherRuns: isRunner ? countOtherLiveRuns() : 0,
});
if (isRunner) {
    process.on('exit', writeRunMarker());
    console.log(`E2E workers: ${pick.reason}`);
}

export default defineConfig({
    testDir: './tests/e2e',
    timeout: 30_000,
    workers: pick.workers,
    // Files run side by side; the tests inside one file keep their order (G1 spec § 7.1).
    fullyParallel: false,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? 'github' : 'list',
    use: {
        screenshot: 'only-on-failure',
        trace: 'on-first-retry',
    },
    projects: [
        {
            name: 'electron',
        },
    ],
});
