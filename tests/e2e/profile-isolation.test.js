// G1: every E2E launch runs on its own temp profile (launchApp, tests/e2e/helpers/electron-app.js), so nothing one
// test saves reaches the next, and a shell's MV_USER_DATA_DIR never reaches a launch. Each test here failed on the old
// helper (main at d08f3d7), where every launch shared %APPDATA%\Electron.
// Spec: docs/superpowers/specs/2026-12-09-g1-e2e-side-by-side-design.md § 5
import { test, expect } from '@playwright/test';
import { existsSync } from 'fs';
import { mkdtemp, readdir, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { basename, dirname, join } from 'path';
import { launchApp, closeApp } from './helpers/electron-app.js';

const LEAK_KEY = 'g1-leak-probe';

let electronApp;
let page;

test.afterEach(async () => {
    if (electronApp) {
        await closeApp(electronApp);
        electronApp = null;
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
    try {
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
    } finally {
        if (electronApp) {
            const app = electronApp;
            electronApp = null;
            await closeApp(app);
        }
        await rm(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
});

// The user's documented way to run the real app on a copy of their profile is MV_USER_DATA_DIR in the shell; a push
// from that shell must not run the suite on the copy.
test('an inherited MV_USER_DATA_DIR does not reach the launch', async () => {
    const shellProfile = await mkdtemp(join(tmpdir(), 'mv-e2e-g1-shell-'));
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
        // Closed first: an app running on the folder (the failure this test looks for) holds files in it.
        if (electronApp) {
            const app = electronApp;
            electronApp = null;
            await closeApp(app);
        }
        await rm(shellProfile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
});

// closeApp fails a test on main's recorded error box (G2) and points at the session log, so that log is kept.
test('an error box in main keeps the profile, and closeApp names where', async () => {
    ({ electronApp } = await launchApp());
    const launchDir = dirname((await profilePaths(electronApp)).userData);
    await electronApp.evaluate(() => global.__mvHiddenErrorBoxes.push('g1-probe'));
    const app = electronApp;
    electronApp = null;
    try {
        await expect(closeApp(app)).rejects.toThrow(launchDir);
        expect(existsSync(launchDir)).toBe(true);
    } finally {
        // Only ever a launch folder: on the old helper this parent was %APPDATA% itself.
        if (basename(launchDir).startsWith('mv-e2e-launch-')) {
            await rm(launchDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
        }
    }
});
