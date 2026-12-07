// G2: the test window mode (main/window-mode.js). One test-only variable, set by launchApp(), turns the app window
// hidden, keeps its page unthrottled and leaves the system-wide Alt+F4 alone. The visible branch is proven here, so no
// E2E test has to flash a window to prove it (spec 2026-12-06-g2-push-gate-design.md § 5.3 item 4).
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const require = createRequire(import.meta.url);
const { HIDE_WINDOW_ENV, windowModeFromEnv } = require('../main/window-mode');

const VISIBLE = {
    show: true,
    backgroundThrottling: true,
    registerAltF4: true,
    limitFrameRate: true,
    showErrorBox: true,
};

describe('windowModeFromEnv', () => {
    it('keeps the visible window when the variable is unset', () => {
        expect(windowModeFromEnv({})).toEqual(VISIBLE);
    });

    it.each(['0', '', 'true', ' 1', '1 ', 'yes'])('stays visible for %j', (value) => {
        expect(windowModeFromEnv({ MV_E2E_HIDE_WINDOW: value })).toEqual(VISIBLE);
    });

    it('hides the window and its error box, keeps the page unthrottled, lifts the frame rate limit and leaves Alt+F4 alone for "1"', () => {
        expect(windowModeFromEnv({ MV_E2E_HIDE_WINDOW: '1' })).toEqual({
            show: false,
            backgroundThrottling: false,
            registerAltF4: false,
            limitFrameRate: false,
            showErrorBox: false,
        });
    });

    it('names the variable', () => {
        expect(HIDE_WINDOW_ENV).toBe('MV_E2E_HIDE_WINDOW');
    });
});

// main.js's wiring, pinned at the source as tests/main-hardening.test.js pins the ffmpeg flag: no E2E check can tell
// two of these apart on the dev machine. Under Playwright's launch the page stays visible whatever backgroundThrottling
// says, and another program holds Alt+F4 there, so isRegistered('Alt+F4') reads false whether main tried or not
// (G2 plan § 4, 2026-12-06).
describe('main.js applies the window mode', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf-8');

    it('reads it once from the environment', () => {
        expect(main).toContain('const WINDOW_MODE = windowModeFromEnv(process.env);');
    });

    it("sets the window's show and backgroundThrottling from it", () => {
        const options = main.match(/mainWindow = new BrowserWindow\(\{([\s\S]*?)\n {4}\}\);/);
        expect(options).not.toBeNull();
        expect(options[1]).toContain('\n        show: WINDOW_MODE.show,\n');
        expect(options[1]).toContain('\n            backgroundThrottling: WINDOW_MODE.backgroundThrottling,\n');
    });

    it('lifts the frame rate limit only when the mode says so, before the app is ready', () => {
        const lift = main.match(
            /\nif \(!WINDOW_MODE\.limitFrameRate\) \{\n\s*app\.commandLine\.appendSwitch\('disable-frame-rate-limit'\);\n\}\n/
        );
        expect(lift).not.toBeNull();
        expect(main.match(/disable-frame-rate-limit/g)).toHaveLength(1);
        expect(lift.index).toBeLessThan(main.indexOf('app.whenReady()'));
    });

    // PR #3 review #3: an uncaught throw in main shows Electron's error box (logger.js keeps it on purpose), a window on
    // the user's screen even in a hidden run. Hidden, main records it instead, and closeApp fails the test on it.
    it('replaces the error box only when the mode says so, before the app is ready', () => {
        const stub = main.match(
            /\nif \(!WINDOW_MODE\.showErrorBox\) \{\n\s*global\.__mvHiddenErrorBoxes = \[\];\n\s*dialog\.showErrorBox = /
        );
        expect(stub).not.toBeNull();
        expect(main.match(/dialog\.showErrorBox = /g)).toHaveLength(1);
        expect(stub.index).toBeLessThan(main.indexOf('app.whenReady()'));
    });

    it('registers Alt+F4 only when the mode says so, and nothing else system-wide', () => {
        const registers = [...main.matchAll(/globalShortcut\.register\(/g)];
        expect(registers).toHaveLength(1);
        expect(main).toMatch(/if \(WINDOW_MODE\.registerAltF4\) \{\n\s*globalShortcut\.register\('Alt\+F4',/);
    });
});
