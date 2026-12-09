// G2: launchApp()'s environment (tests/e2e/helpers/launch-env.js). Every E2E launch is hidden unless a test asks for a
// real window or the user's shell sets MV_E2E_SHOW_WINDOWS; a variable the launch sets itself is never inherited.
// Spec 2026-12-06-g2-push-gate-design.md § 5.1 and § 5.3 item 4: the visible branch is proven here, with no window.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRequire } from 'module';
import {
    HIDE_WINDOW_ENV,
    SHOW_WINDOWS_ENV,
    LAUNCH_OWNED_ENV,
    USER_DATA_ENV,
    filterInheritedEnv,
    shouldHideWindow,
    shouldKeepProfile,
    raceWithTimeout,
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

    // G1: a shell set up to run the real app on a profile copy must not put every E2E launch on that copy.
    it('owns the profile variable, in any spelling', () => {
        expect(USER_DATA_ENV).toBe('MV_USER_DATA_DIR');
        expect(LAUNCH_OWNED_ENV.has('MV_USER_DATA_DIR')).toBe(true);
        expect(filterInheritedEnv({ mv_user_data_dir: 'X', PATH: 'p' })).toEqual({ PATH: 'p' });
    });
});

// G1: closeApp keeps a launch's profile only when its test went wrong, so its session log can be read.
describe('shouldKeepProfile', () => {
    it.each([
        [{ status: 'passed', expectedStatus: 'passed' }, false],
        [{ status: 'failed', expectedStatus: 'passed' }, true],
        [{ status: 'timedOut', expectedStatus: 'passed' }, true],
        [{ status: 'interrupted', expectedStatus: 'passed' }, true],
        [{ status: 'skipped', expectedStatus: 'skipped' }, false],
        // test.fail(): an expected failure is a pass
        [{ status: 'failed', expectedStatus: 'failed' }, false],
        // inside a test.fail() body, before it fails: Playwright's status starts at 'passed'
        [{ status: 'passed', expectedStatus: 'failed' }, true],
        // outside any test
        [null, false],
    ])('%j → %s', (info, keep) => {
        expect(shouldKeepProfile(info)).toBe(keep);
    });
});

describe('the hide variable', () => {
    it('is the one main reads (main/window-mode.js)', () => {
        expect(HIDE_WINDOW_ENV).toBe(require('../main/window-mode').HIDE_WINDOW_ENV);
    });
});

// G1: closeApp's read of main's error boxes gives up after a time limit, so a main that does not answer cannot hang it.
describe('raceWithTimeout', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('resolves with the fallback at the limit, not before', async () => {
        vi.useFakeTimers();
        let result = 'pending';
        raceWithTimeout(new Promise(() => {}), 3000, 'fallback').then((v) => {
            result = v;
        });
        await vi.advanceTimersByTimeAsync(2999);
        expect(result).toBe('pending');
        await vi.advanceTimersByTimeAsync(1);
        expect(result).toBe('fallback');
    });

    it('a promise that settles first wins, and leaves no timer behind', async () => {
        vi.useFakeTimers();
        const p = raceWithTimeout(new Promise((resolve) => setTimeout(() => resolve('read'), 10)), 3000, 'fallback');
        await vi.advanceTimersByTimeAsync(10);
        await expect(p).resolves.toBe('read');
        expect(vi.getTimerCount()).toBe(0);
    });

    it('a rejection resolves with the fallback, and leaves no timer behind', async () => {
        vi.useFakeTimers();
        const p = raceWithTimeout(Promise.reject(new Error('gone')), 3000, []);
        await expect(p).resolves.toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
    });
});
