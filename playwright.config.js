import { defineConfig } from '@playwright/test';
import { freemem } from 'os';
import { WORKERS_ENV, pickWorkerCount } from './tests/e2e/helpers/worker-count.js';

// The worker count is sized to the memory free at the start of each run (G1, tests/e2e/helpers/worker-count.js):
// one always, more only above the reserve, never above the top count; MV_E2E_WORKERS=<n> forces it for one run.
const pick = pickWorkerCount({ freeBytes: freemem(), override: process.env[WORKERS_ENV] });
// Printed once, by the runner (each worker loads this file too), so a slow run can be explained afterwards.
if (process.env.TEST_WORKER_INDEX === undefined) {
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
