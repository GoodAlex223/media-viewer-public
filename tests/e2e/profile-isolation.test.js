// G1: every E2E launch runs on its own temp profile (launchApp, tests/e2e/helpers/electron-app.js), so nothing one
// test saves reaches the next, and a shell's MV_USER_DATA_DIR never reaches a launch. Each test up to the error-box one
// failed on the old helper (main at d08f3d7), where every launch shared %APPDATA%\Electron; the ones after it failed
// before PR #5's review fixes.
// Spec: docs/superpowers/specs/2026-12-09-g1-e2e-side-by-side-design.md § 5
import { test, expect } from '@playwright/test';
import { existsSync } from 'fs';
import { mkdtemp, readdir, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { basename, dirname, join } from 'path';
import { launchApp, closeApp, removeProfileDir } from './helpers/electron-app.js';
import { shouldHideWindow } from './helpers/launch-env.js';

const LEAK_KEY = 'g1-leak-probe';

let electronApp;
let page;
// Folders a test made, removed once its app is closed (an app running on a folder holds files in it), and kept when
// the test failed (removeProfileDir). Here, not in the test's own `finally`: Playwright records a failure only after
// the body has thrown, so a removal inside the body would not keep a failed test's folder.
const testDirs = [];

test.afterEach(async () => {
    try {
        if (electronApp) {
            const app = electronApp;
            electronApp = null;
            await closeApp(app);
        }
    } finally {
        for (const dir of testDirs.splice(0)) {
            await removeProfileDir(dir);
        }
    }
});

async function profilePaths(app) {
    return app.evaluate(({ app: a }) => ({ userData: a.getPath('userData'), logs: a.getPath('logs') }));
}

// localStorage reaches the disk on its own schedule; flush it so the next launch reads what this one wrote.
async function setAndFlush(app, pg, key) {
    await pg.evaluate((k) => localStorage.setItem(k, 'x'), key);
    await app.evaluate(({ session }) => session.defaultSession.flushStorageData());
}

test("a launch's userData and logs are inside its own temp folder", async () => {
    ({ electronApp } = await launchApp());
    const { userData, logs } = await profilePaths(electronApp);
    for (const p of [userData, logs]) {
        expect(p.startsWith(tmpdir())).toBe(true);
        expect(p).toContain('mv-e2e-launch-');
    }
});

test.describe('a key written by one launch is not seen by the next', () => {
    test.describe.configure({ mode: 'serial' });

    test('the first launch writes it', async () => {
        ({ electronApp, page } = await launchApp());
        await setAndFlush(electronApp, page, LEAK_KEY);
        expect(await page.evaluate((k) => localStorage.getItem(k), LEAK_KEY)).toBe('x');
    });

    test('the next launch does not see it', async () => {
        ({ electronApp, page } = await launchApp());
        expect(await page.evaluate((k) => localStorage.getItem(k), LEAK_KEY)).toBeNull();
    });
});

test("closeApp removes a passing test's profile", async () => {
    ({ electronApp } = await launchApp());
    const { userData } = await profilePaths(electronApp);
    expect(existsSync(userData)).toBe(true);
    const app = electronApp;
    electronApp = null;
    await closeApp(app);
    expect(existsSync(userData)).toBe(false);
});

test('a profileDir survives closeApp and a relaunch sees its localStorage', async () => {
    const profileDir = await mkdtemp(join(tmpdir(), 'mv-e2e-g1-profile-'));
    testDirs.push(profileDir);
    ({ electronApp, page } = await launchApp({ profileDir }));
    expect((await profilePaths(electronApp)).userData).toBe(profileDir);
    await setAndFlush(electronApp, page, 'g1-profile-probe');
    let app = electronApp;
    electronApp = null;
    await closeApp(app);
    expect(existsSync(profileDir)).toBe(true);

    ({ electronApp, page } = await launchApp({ profileDir }));
    expect(await page.evaluate(() => localStorage.getItem('g1-profile-probe'))).toBe('x');
    app = electronApp;
    electronApp = null;
    await closeApp(app);
    expect(existsSync(profileDir)).toBe(true);
});

// The user's documented way to run the real app on a copy of their profile is MV_USER_DATA_DIR in the shell; a push
// from that shell must not run the suite on the copy.
test('an inherited MV_USER_DATA_DIR does not reach the launch', async () => {
    const shellProfile = await mkdtemp(join(tmpdir(), 'mv-e2e-g1-shell-'));
    // Removed after the app closes (afterEach): an app running on it (the failure this test looks for) holds files in it.
    testDirs.push(shellProfile);
    const before = process.env.MV_USER_DATA_DIR;
    process.env.MV_USER_DATA_DIR = shellProfile;
    try {
        ({ electronApp } = await launchApp());
        expect((await profilePaths(electronApp)).userData).not.toBe(shellProfile);
        expect(await readdir(shellProfile)).toEqual([]);
    } finally {
        if (before === undefined) {
            delete process.env.MV_USER_DATA_DIR;
        } else {
            process.env.MV_USER_DATA_DIR = before;
        }
    }
});

// Main records an error box only for a hidden window (main.js): with MV_E2E_SHOW_WINDOWS it is shown instead, as in
// window-hidden.test.js, so these tests skip there (PR #5 review #1).
const NO_RECORDED_ERROR_BOX = 'MV_E2E_SHOW_WINDOWS shows the error box instead of recording it';

// closeApp fails a test on main's recorded error box (G2) and points at the session log, so that log is kept.
test('an error box in main keeps the profile, and closeApp names where', async () => {
    test.skip(!shouldHideWindow({ env: process.env }), NO_RECORDED_ERROR_BOX);
    ({ electronApp } = await launchApp());
    const launchDir = dirname((await profilePaths(electronApp)).userData);
    // Only ever a launch folder: on the old helper this parent was %APPDATA% itself.
    if (basename(launchDir).startsWith('mv-e2e-launch-')) {
        testDirs.push(launchDir);
    }
    await electronApp.evaluate(() => global.__mvHiddenErrorBoxes.push('g1-probe'));
    const app = electronApp;
    electronApp = null;
    await expect(closeApp(app)).rejects.toThrow(launchDir);
    expect(existsSync(launchDir)).toBe(true);
});

// A caller-owned profile holds its launch's session log, so closeApp's error names that profile, and removeProfileDir
// keeps it, though the test's status still reads 'passed' when its afterEach removes it (PR #5 review #2).
test('an error box on a profileDir launch: closeApp names that profile, and removeProfileDir keeps it', async () => {
    test.skip(!shouldHideWindow({ env: process.env }), NO_RECORDED_ERROR_BOX);
    const profileDir = await mkdtemp(join(tmpdir(), 'mv-e2e-g1-profile-'));
    ({ electronApp } = await launchApp({ profileDir }));
    await electronApp.evaluate(() => global.__mvHiddenErrorBoxes.push('g1-probe'));
    const app = electronApp;
    electronApp = null;
    await expect(closeApp(app)).rejects.toThrow(profileDir);
    await removeProfileDir(profileDir);
    expect(existsSync(profileDir)).toBe(true);
    await rm(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch((err) =>
        console.warn(`could not remove ${profileDir}: ${err.message}`)
    );
});

// A folder that cannot be removed is reported, not thrown, so the test's own result stands (PR #5 review #3).
test('removeProfileDir reports a folder it cannot remove, and does not throw', async () => {
    test.skip(process.platform !== 'win32', "only Windows refuses to remove a process's working folder");
    const dir = await mkdtemp(join(tmpdir(), 'mv-e2e-g1-held-'));
    testDirs.push(dir);
    const cwd = process.cwd();
    const warnings = [];
    const warn = console.warn;
    console.warn = (message) => warnings.push(String(message));
    // Windows refuses to remove a process's working folder (EBUSY), past all the retries.
    process.chdir(dir);
    try {
        await expect(removeProfileDir(dir)).resolves.toBeUndefined();
    } finally {
        process.chdir(cwd);
        console.warn = warn;
    }
    expect(existsSync(dir)).toBe(true);
    expect(warnings.join('\n')).toContain(dir);
});
