// G2 guard test (spec docs/superpowers/specs/2026-12-06-g2-push-gate-design.md § 5.3 item 4): a default E2E launch is
// hidden from the user's screens, yet its page behaves as a visible one, and it holds no system-wide key. If an
// Electron or Playwright upgrade changes any of this, this test fails by name instead of scattering timeouts across
// the suite. The visible branch is unit-tested (tests/window-mode.test.js, tests/launch-env.test.js): an E2E test of
// it would flash a window on every push.
//
// What the page-side checks measure (G2 plan § 4, 2026-12-06): under Playwright's launch the page stays visible, with
// frames and full-rate timers, whatever main sets. backgroundThrottling on, paintWhenInitiallyHidden off, both, a
// show-then-hide, and a second CDP session with focus emulation off all left it so: Playwright's own session holds it.
// So these checks do not test main's window options (tests/window-mode.test.js pins those at the source); they fail
// when the launch stops presenting a visible page, the condition in which the suite's waits would time out.
import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './helpers/electron-app.js';
import { shouldHideWindow } from './helpers/launch-env.js';

test.describe('Hidden test window', () => {
    // MV_E2E_SHOW_WINDOWS shows every window on purpose (watching a run, or the visible fallback): there is no hidden
    // window to check, and failing here would leave that whole run red (G2's visible run, 2026-12-06).
    test.skip(!shouldHideWindow({ env: process.env }), 'MV_E2E_SHOW_WINDOWS shows every window');
    let electronApp, page;

    test.beforeEach(async () => {
        ({ electronApp, page } = await launchApp());
    });

    test.afterEach(async () => {
        if (electronApp) {
            await closeApp(electronApp);
        }
    });

    test('the test window is hidden, behaves as visible, and leaves Alt+F4 alone', async () => {
        // Main's view: the one window exists and is not shown.
        const visible = await electronApp.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows().map((w) => w.isVisible())
        );
        expect(visible).toEqual([false]);

        // The page's view: visible, so nothing in the app takes a hidden-page path.
        expect(await page.evaluate(() => document.visibilityState)).toBe('visible');

        // Animation frames run: two nested frames, as like-or-skip.test.js waits for. A hidden, throttled page runs
        // none, so the race reports false here instead of a hang elsewhere.
        const framesRan = await page.evaluate(() =>
            Promise.race([
                new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
                new Promise((resolve) => setTimeout(() => resolve(false), 2000)),
            ])
        );
        expect(framesRan).toBe(true);

        // Timers run at full rate: five chained 50 ms timers take ~250 ms; a throttled page aligns each to a 1 s
        // wake-up, so they would take seconds. Five, not one: a single timer under 1 s alignment lands under any
        // threshold by chance about half the time.
        const chainedMs = await page.evaluate(async () => {
            const start = performance.now();
            for (let i = 0; i < 5; i++) {
                await new Promise((resolve) => setTimeout(resolve, 50));
            }
            return performance.now() - start;
        });
        expect(chainedMs).toBeLessThan(1000);

        // Frames keep their rate after mouse input. A hidden window drops to one frame a second after the first mouse
        // move, and Chromium hands mouse moves to the page on frames, so each move then takes ~1 s and a stepped drag
        // times out (zoom and recent-folders tests, G2 plan § 4). Five moves take ~4 s at that rate, ~50 ms at full
        // rate; then ten frames.
        const movesStart = Date.now();
        for (let i = 0; i < 5; i++) {
            await page.mouse.move(200 + i * 10, 200);
        }
        expect(Date.now() - movesStart).toBeLessThan(2000);
        const tenFramesMs = await page.evaluate(() =>
            Promise.race([
                (async () => {
                    const start = performance.now();
                    for (let i = 0; i < 10; i++) {
                        await new Promise((resolve) => requestAnimationFrame(resolve));
                    }
                    return performance.now() - start;
                })(),
                new Promise((resolve) => setTimeout(() => resolve(Infinity), 3000)),
            ])
        );
        expect(tenFramesMs).toBeLessThan(1000);

        // No system-wide key: main registers none at all since G4 (Windows closes the window on Alt+F4 itself), and a
        // registered one would take the key from the user's own programs. Kept as a guard. Where another program
        // already holds Alt+F4 (the dev machine, 2026-12-06: RegisterHotKey fails with 1409) this reads false either
        // way; tests/window-mode.test.js pins main.js at the source for that case.
        expect(await electronApp.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Alt+F4'))).toBe(false);

        // No error box on screen (PR #3 review #3): an uncaught throw in main shows Electron's box, a window of its own.
        // Hidden, main records it instead and closeApp fails the test on it. Checked for the stub first, so a missing
        // one fails here rather than putting a real box on screen.
        const recorded = await electronApp.evaluate(({ dialog }) => {
            if (!Array.isArray(global.__mvHiddenErrorBoxes)) {
                return 'no stub: a real error box would show';
            }
            dialog.showErrorBox('g2-probe', 'a hidden launch records this box instead of showing it');
            const titles = [...global.__mvHiddenErrorBoxes];
            global.__mvHiddenErrorBoxes.length = 0; // the probe's own box is not this test's failure
            return titles;
        });
        expect(recorded).toEqual(['g2-probe']);
    });
});
