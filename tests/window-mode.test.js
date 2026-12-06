// G2: the test window mode (main/window-mode.js). One test-only variable, set by launchApp(), turns the app window
// hidden, keeps its page unthrottled and leaves the system-wide Alt+F4 alone. The visible branch is proven here, so no
// E2E test has to flash a window to prove it (spec 2026-12-06-g2-push-gate-design.md § 5.3 item 4).
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { HIDE_WINDOW_ENV, windowModeFromEnv } = require('../main/window-mode');

const VISIBLE = { show: true, backgroundThrottling: true, registerAltF4: true };

describe('windowModeFromEnv', () => {
    it('keeps the visible window when the variable is unset', () => {
        expect(windowModeFromEnv({})).toEqual(VISIBLE);
    });

    it.each(['0', '', 'true', ' 1', '1 ', 'yes'])('stays visible for %j', (value) => {
        expect(windowModeFromEnv({ MV_E2E_HIDE_WINDOW: value })).toEqual(VISIBLE);
    });

    it('hides the window, keeps the page unthrottled and leaves Alt+F4 alone for "1"', () => {
        expect(windowModeFromEnv({ MV_E2E_HIDE_WINDOW: '1' })).toEqual({
            show: false,
            backgroundThrottling: false,
            registerAltF4: false,
        });
    });

    it('names the variable', () => {
        expect(HIDE_WINDOW_ENV).toBe('MV_E2E_HIDE_WINDOW');
    });
});
