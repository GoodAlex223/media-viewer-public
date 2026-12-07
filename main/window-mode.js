// G2: the test window mode (spec docs/superpowers/specs/2026-12-06-g2-push-gate-design.md § 5.1). Test-only:
// launchApp() (tests/e2e/helpers/electron-app.js) sets MV_E2E_HIDE_WINDOW=1 for every E2E launch unless a test asks
// for a real window, and `npm start` sets nothing, so the app's own window is unchanged.
//
// Hidden means five things, and only for exactly '1' (an internal contract between launchApp() and main):
// - `show: false`: the window never appears. Nothing in the app shows or focuses it later.
// - `backgroundThrottling: false`: the page still behaves as visible. Electron 39 docs, browser-window.md § Page
//   visibility: "If a `BrowserWindow` is created with `show: false`, the initial visibility state will be `visible`
//   despite the window actually being hidden", and "If `backgroundThrottling` is disabled, the visibility state will
//   remain `visible` even if the window is minimized, occluded, or hidden." web-preferences.md: with it disabled,
//   "frames will be drawn and swapped for the whole window". tests/e2e/window-hidden.test.js measures it.
// - no frame rate limit (`--disable-frame-rate-limit`, appended before the app is ready): measured 2026-12-06 on
//   Electron 39.1.2, a never-shown window drops to one frame a second after its first mouse input, and Chromium hands
//   mouse moves to the page on frames, so each move took ~1 s and stepped drags timed out. With the limit lifted the
//   page draws a frame when it needs one (GPU 7%, page 7% of CPU under an endless CSS animation; ~3% idle), and moves
//   take milliseconds. Not the visible window's 60 Hz: an E2E check that counts frames against wall time would differ.
// - no Alt+F4: main registers it through globalShortcut, a system-wide hotkey on Windows, so a hidden test app would
//   take the key from the user's own programs for the length of a run.
// - no error box: an uncaught throw in main shows Electron's error box (logger.js keeps it on purpose), a window of its
//   own on the user's screen. Main records it in `global.__mvHiddenErrorBoxes` and logs it instead, and closeApp()
//   fails the test on it: shown, the box blocked main and the test timed out, so a hidden run must fail it too.
'use strict';

const HIDE_WINDOW_ENV = 'MV_E2E_HIDE_WINDOW';

function windowModeFromEnv(env) {
    const visible = env[HIDE_WINDOW_ENV] !== '1';
    return {
        show: visible,
        backgroundThrottling: visible,
        registerAltF4: visible,
        limitFrameRate: visible,
        showErrorBox: visible,
    };
}

module.exports = { HIDE_WINDOW_ENV, windowModeFromEnv };
