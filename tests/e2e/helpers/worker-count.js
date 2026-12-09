/**
 * The E2E worker count (G1), chosen at the start of each run from the memory free right then. Imports nothing, so
 * playwright.config.js and a unit test (tests/worker-count.test.js) can both load it.
 * Spec: docs/superpowers/specs/2026-12-09-g1-e2e-side-by-side-design.md § 7.1
 */

// Typed in the shell to force the count for one run: a whole number ≥ 1, never capped.
export const WORKERS_ENV = 'MV_E2E_WORKERS';
// The most workers a run starts: a count that passed the adoption bar (spec § 7.4; 2 on 2026-12-09, three green full
// runs in a row under load on the user's busy machine, and a planted failure still stopping the push).
export const TOP_COUNT = 2;
// Free memory left for the rest of the machine after the extra workers (the user's choice, 2026-12-09): a busy push takes
// its second worker from about 1.75 GB free, and a push under heavier load keeps one.
export const RESERVE_BYTES = 0.5 * 2 ** 30;
// One E2E worker's peak memory: its Electron app plus its Playwright process, sampled every 2 s through full two-worker
// runs (G1 plan Task 8, 2026-12-09: 1,135 MiB a worker at the most), rounded up to the next 64 MiB.
export const PER_COPY_BYTES = 1152 * 2 ** 20;

const GiB = 2 ** 30;

function parseOverride(override) {
    if (override === undefined) {
        return { valid: false, given: false };
    }
    const text = String(override).trim();
    return /^\d+$/.test(text) && Number(text) >= 1
        ? { valid: true, count: Number(text) }
        : { valid: false, given: true };
}

// One worker always; one more per per-copy of memory free above the reserve; never above the top count. A bad or
// missing free figure gives one worker, and so does another E2E run that is live (`otherRuns`, run-marker.js): it saw
// the same free memory and may hold extra workers of its own. A valid override wins; a bad one is ignored with a note,
// so a typo cannot block a push. Returns the count and a line saying why.
export function pickWorkerCount({
    freeBytes,
    override,
    otherRuns = 0,
    topCount = TOP_COUNT,
    reserveBytes = RESERVE_BYTES,
    perCopyBytes = PER_COPY_BYTES,
}) {
    const forced = parseOverride(override);
    if (forced.valid) {
        return { workers: forced.count, reason: `${WORKERS_ENV}=${forced.count} → ${forced.count} workers` };
    }
    const free = Number.isFinite(freeBytes) && freeBytes > 0 ? freeBytes : 0;
    const freeText = `free ${(free / GiB).toFixed(1)} GiB`;
    let workers;
    let reason;
    if (otherRuns > 0) {
        workers = 1;
        reason = `another E2E run is live → 1 workers (${freeText})`;
    } else {
        workers = Math.max(1, Math.min(topCount, 1 + Math.floor((free - reserveBytes) / perCopyBytes)));
        reason = `${freeText} → ${workers} workers (top ${topCount})`;
    }
    if (forced.given) {
        reason += `; ignored ${WORKERS_ENV}=${JSON.stringify(override)} (not a whole number ≥ 1)`;
    }
    return { workers, reason };
}
