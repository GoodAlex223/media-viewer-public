/**
 * launchApp()'s environment rules (G2), kept apart from electron-app.js and importing nothing, so a unit test
 * (tests/launch-env.test.js) can load them without Playwright.
 */

// Set by launchApp() for a hidden launch; main reads it (main/window-mode.js). On only for exactly '1'.
export const HIDE_WINDOW_ENV = 'MV_E2E_HIDE_WINDOW';
// Typed by the user in their shell to watch a run: every launch shows its window (also the visible fallback, D3).
export const SHOW_WINDOWS_ENV = 'MV_E2E_SHOW_WINDOWS';

// The launch's profile folder (G1): main runs on it instead of %APPDATA% (main.js), and launchApp() gives every launch
// its own. A shell set up to run the real app on a copy of the user's profile must not pass it to an E2E launch.
export const USER_DATA_ENV = 'MV_USER_DATA_DIR';

// Variables a launch sets itself, dropped from the inherited environment in any spelling (Windows names are
// case-insensitive): a shell that left one set must not change every launch.
export const LAUNCH_OWNED_ENV = new Set([
    'MV_HASH_PARITY',
    'MV_E2E_STATE_DIR',
    'MV_E2E_MODULE_ROOT',
    HIDE_WINDOW_ENV,
    USER_DATA_ENV,
]);

// `env` without any launch-owned variable, whatever its case (PR #87 review #9: a `mv_hash_parity` copied through
// would still read as MV_HASH_PARITY in main).
export function filterInheritedEnv(env) {
    return Object.fromEntries(Object.entries(env).filter(([name]) => !LAUNCH_OWNED_ENV.has(name.toUpperCase())));
}

// The show-all values that mean off, after trimming and lower-casing (the user's ruling on PR #3 review #5).
const SHOW_WINDOWS_OFF = new Set(['', '0', 'false', 'no', 'off']);

// Hidden unless the test asks for a real window, or the shell sets MV_E2E_SHOW_WINDOWS to anything but an off value:
// a user who types `=true` or `=yes` expects windows, not a silent hidden run, and one who types `=false` does not.
export function shouldHideWindow({ showWindow = false, env = {} } = {}) {
    if (showWindow) {
        return false;
    }
    const showAll = env[SHOW_WINDOWS_ENV];
    return showAll === undefined || SHOW_WINDOWS_OFF.has(showAll.trim().toLowerCase());
}

// Whether closeApp keeps a launch's profile (G1): only when its test ended in a way it was not expected to (failed,
// timed out, interrupted), so the session log in it can be read. `info` is Playwright's test.info(), or null outside a
// test. Playwright's status starts at 'passed' and changes only once the body or a hook has thrown (PR #5 review), so a
// close in the test body, its `finally` included, removes the profile even when the body is failing: a test keeps a
// failed launch's profile by closing it in afterEach. A relaunch test's earlier launches are removed as they close.
export function shouldKeepProfile(info) {
    if (!info) {
        return false;
    }
    return info.status !== info.expectedStatus && info.status !== 'skipped';
}

// `promise`'s value, or `fallback` once `ms` pass first or if it rejects (G1: closeApp's error-box read, so a main that
// does not answer cannot hang it). The timer is cleared either way.
export function raceWithTimeout(promise, ms, fallback) {
    let timer;
    const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
    });
    const settled = Promise.resolve(promise).then(
        (value) => value,
        () => fallback
    );
    return Promise.race([settled, timeout]).finally(() => clearTimeout(timer));
}
