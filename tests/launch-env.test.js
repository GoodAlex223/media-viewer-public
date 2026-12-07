// G2: launchApp()'s environment (tests/e2e/helpers/launch-env.js). Every E2E launch is hidden unless a test asks for a
// real window or the user's shell sets MV_E2E_SHOW_WINDOWS; a variable the launch sets itself is never inherited.
// Spec 2026-12-06-g2-push-gate-design.md § 5.1 and § 5.3 item 4: the visible branch is proven here, with no window.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import {
    HIDE_WINDOW_ENV,
    SHOW_WINDOWS_ENV,
    LAUNCH_OWNED_ENV,
    filterInheritedEnv,
    shouldHideWindow,
} from './e2e/helpers/launch-env.js';
const require = createRequire(import.meta.url);

describe('shouldHideWindow', () => {
    it('hides by default', () => {
        expect(shouldHideWindow()).toBe(true);
    });

    it('shows the window a test asks for', () => {
        expect(shouldHideWindow({ showWindow: true })).toBe(false);
    });

    it.each(['1', 'true', 'yes', ' 1 ', 'on', 'show'])(
        'shows every window when the shell sets MV_E2E_SHOW_WINDOWS=%j',
        (value) => {
            expect(shouldHideWindow({ env: { MV_E2E_SHOW_WINDOWS: value } })).toBe(false);
        }
    );

    // The user's ruling on PR #3 review #5: a typed "false", "no" or "off" means off, in any case.
    it.each(['', '0', ' 0 ', undefined, 'false', 'FALSE', ' no ', 'off', 'Off'])(
        'stays hidden for MV_E2E_SHOW_WINDOWS=%j',
        (value) => {
            expect(shouldHideWindow({ env: { MV_E2E_SHOW_WINDOWS: value } })).toBe(true);
        }
    );

    it('names the show-all variable', () => {
        expect(SHOW_WINDOWS_ENV).toBe('MV_E2E_SHOW_WINDOWS');
    });
});

describe('filterInheritedEnv', () => {
    it('drops every variable the launch sets itself, in any spelling, and keeps the rest', () => {
        expect(
            filterInheritedEnv({
                PATH: 'p',
                MV_HASH_PARITY: '1',
                mv_e2e_hide_window: '1',
                Mv_E2E_State_Dir: 's',
                MV_E2E_MODULE_ROOT: 'r',
            })
        ).toEqual({ PATH: 'p' });
    });

    it('owns the hide variable, so a shell that left it set cannot hide a window a test asked to see', () => {
        expect(LAUNCH_OWNED_ENV.has(HIDE_WINDOW_ENV)).toBe(true);
    });
});

describe('the hide variable', () => {
    it('is the one main reads (main/window-mode.js)', () => {
        expect(HIDE_WINDOW_ENV).toBe(require('../main/window-mode').HIDE_WINDOW_ENV);
    });
});
