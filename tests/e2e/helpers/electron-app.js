/**
 * Shared E2E test helpers for launching the Electron app, managing fixtures,
 * and seeding state.
 */

import { _electron as electron, test } from '@playwright/test';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { dirname, isAbsolute, join, relative, resolve } from 'path';
import { fileURLToPath } from 'url';
import {
    HIDE_WINDOW_ENV,
    USER_DATA_ENV,
    filterInheritedEnv,
    shouldHideWindow,
    shouldKeepProfile,
    raceWithTimeout,
} from './launch-env.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '..', '..', '..');
const FIXTURES_DIR = resolve(__dirname, '..', 'fixtures');
// The E2E module root (v2 P1a, plan C5): main reads it only when a launch sets both MV_E2E_STATE_DIR and
// MV_E2E_MODULE_ROOT, so its test modules never reach the user's Modules list.
export const MODULE_FIXTURES_DIR = join(FIXTURES_DIR, 'modules');

// page → electronApp, so page-only helpers (loadFolder, seedLocalStorage) can reach the main
// process to grant a folder without every call site changing signature (G1).
const appByPage = new WeakMap();
// electronApp → { launchDir, profile, ownsProfile }. The launch folder holds the grant store, migration marker and
// default modules.json, and the profile too unless the caller brought one (`profileDir`) (G1). closeApp removes it,
// except a failed test's folder that holds its profile.
const launchByApp = new WeakMap();
// Caller-owned profiles whose launch recorded an error box: closeApp's throw fails the test only after the caller's
// afterEach has run, so removeProfileDir keeps these itself (PR #5 review #2).
const profilesWithErrorBox = new Set();
// closeApp's read of main's recorded error boxes gives up after this (G1): a main that does not answer is killed by the
// close race below either way, and a timeout here does not fail the test.
const ERROR_BOX_READ_TIMEOUT_MS = 3_000;

/**
 * Get the path to the Electron wrapper script.
 * Workaround for Playwright + Electron 30+ incompatibility:
 * Electron rejects --remote-debugging-port=0 as a CLI flag.
 * The wrapper strips it and sets it via app.commandLine.appendSwitch instead.
 * See: https://github.com/microsoft/playwright/issues/39008
 */
function getElectronWrapperPath() {
    if (process.platform === 'win32') {
        return resolve(__dirname, 'electron-wrapper.cmd');
    }
    // Unix: use the .cjs wrapper directly via node
    return process.execPath; // node binary
}

// Every launch runs on its own temp profile (G1: MV_USER_DATA_DIR, set by launchApp), so its userData and session logs
// never touch the real app's %APPDATA%\media_viewer\ or another launch's.
function getLaunchArgs() {
    if (process.platform === 'win32') {
        return [join(PROJECT_ROOT, 'main.js')];
    }
    // Unix: node runs the wrapper script, which spawns Electron
    return [resolve(__dirname, 'electron-wrapper.cjs'), join(PROJECT_ROOT, 'main.js')];
}

/**
 * Launch the Electron app and wait for it to be ready.
 * `env` adds environment variables for this launch. An inherited MV_HASH_PARITY is always dropped, so a shell
 * that left it set cannot turn the launch into a parity run; pass it in `env` to ask for one.
 * Profile (G1): every launch runs on its own temp profile (MV_USER_DATA_DIR), inside its launch folder, which closeApp
 * removes unless the test failed. `profileDir` runs it on a folder the caller made instead, for a test whose later
 * launch must see what an earlier one saved; the caller removes it with removeProfileDir, in afterEach.
 * Modules (v2 P1a): every launch keeps its modules.json in its own state folder (MV_E2E_STATE_DIR): `stateDir`
 * when given (the caller owns and removes it, and can launch again on it), else this launch's folder.
 * `moduleRoot` adds that module root (MV_E2E_MODULE_ROOT; MODULE_FIXTURES_DIR for the test modules), and
 * `modulesEnabled` ({ id: true }) is written as the state folder's modules.json before launch.
 * The window is hidden (G2: MV_E2E_HIDE_WINDOW=1, main/window-mode.js), so a run puts nothing on the user's screens.
 * `showWindow: true` launches today's visible window; use it only for a test shown to need a real window, with a
 * comment naming what needs it and the run that showed it. MV_E2E_SHOW_WINDOWS=1 in the shell shows every window.
 * Returns { electronApp, page }.
 */
export async function launchApp({
    migrationMarker,
    env = {},
    stateDir,
    moduleRoot,
    modulesEnabled,
    showWindow = false,
    profileDir,
} = {}) {
    // One folder per launch (G1): the profile, unless the caller brought one, and the grant store. Main reads
    // MV_E2E_GRANTS_FILE instead of <userData>/folder-grants.json, and the same env var exposes global.__mvGrants in the
    // main process, reachable only through electronApp.evaluate — never from the renderer.
    const launchDir = await mkdtemp(join(tmpdir(), 'mv-e2e-launch-'));
    const profile = profileDir ?? join(launchDir, 'profile');
    await mkdir(profile, { recursive: true });
    // The one-time localStorage migration (G1 I1) runs only when a test asks for it: a marker already present means
    // "done". A fresh profile has no old file:// store to copy, so the marker only saves each launch the migration's work.
    let marker = migrationMarker;
    if (!marker) {
        marker = join(launchDir, 'storage-migration.json');
        await writeFile(marker, JSON.stringify({ version: 1, migratedAt: 'e2e-skip', keys: 0, written: 0 }));
    }
    // A shell that left MV_HASH_PARITY set must not turn every E2E launch into a parity run (G2 PR 2, Review Focus
    // #5): drop it, then let the test ask for it through `env`. In any spelling: Windows names are case-insensitive,
    // so a `mv_hash_parity` copied here would still read as MV_HASH_PARITY in main (PR #87 review #9). The two module
    // variables and the hide variable are dropped too, and set below from this launch's own options
    // (LAUNCH_OWNED_ENV, launch-env.js).
    const launchEnv = filterInheritedEnv(process.env);
    const state = stateDir ?? launchDir;
    if (modulesEnabled) {
        await writeFile(join(state, 'modules.json'), JSON.stringify({ version: 1, enabled: modulesEnabled }));
    }
    let electronApp;
    try {
        electronApp = await electron.launch({
            executablePath: getElectronWrapperPath(),
            args: getLaunchArgs(),
            cwd: PROJECT_ROOT,
            env: {
                ...launchEnv,
                ...env,
                // After `env`, so neither the shell nor a test can put this launch on another profile.
                [USER_DATA_ENV]: profile,
                MV_E2E_GRANTS_FILE: join(launchDir, 'folder-grants.json'),
                MV_E2E_MIGRATION_MARKER: marker,
                MV_E2E_STATE_DIR: state,
                ...(moduleRoot ? { MV_E2E_MODULE_ROOT: moduleRoot } : {}),
                // Hidden unless this test or the user's shell asks to see it. Last, so nothing above can clear it; when
                // the window is shown, an inherited value is already dropped (LAUNCH_OWNED_ENV), but a test's own `env`
                // could still set it (none does).
                ...(shouldHideWindow({ showWindow, env: process.env }) ? { [HIDE_WINDOW_ENV]: '1' } : {}),
            },
        });
    } catch (err) {
        await removeFolder(launchDir);
        throw err;
    }
    launchByApp.set(electronApp, { launchDir, profile, ownsProfile: !profileDir });

    const page = await electronApp.firstWindow();
    appByPage.set(page, electronApp);

    // Wait for the renderer to be fully initialized
    await page.waitForFunction(() => typeof window.mediaViewer !== 'undefined', null, { timeout: 10_000 });

    return { electronApp, page };
}

// The running test's info, or null outside a test (test.info() throws there).
function currentTestInfo() {
    try {
        return test.info();
    } catch {
        return null;
    }
}

// Windows can hold a just-closed Chromium child's files in the profile for a moment, hence the retries. A folder that
// still cannot be removed is reported, not thrown: the test's own result stands.
async function removeFolder(dir) {
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch((err) =>
        console.warn(`E2E cleanup: could not remove ${dir}: ${err.message}`)
    );
}

// Whether `dir` is, or holds, a profile whose launch recorded an error box.
function holdsProfileWithErrorBox(dir) {
    for (const profile of profilesWithErrorBox) {
        const rel = relative(dir, profile);
        if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
            return true;
        }
    }
    return false;
}

/**
 * Remove a folder a test made for its launches (launchApp's `profileDir`, or a folder holding one), by closeApp's rule
 * for its own profile (G1, PR #5 review #2): kept, with its path printed, when the test failed or main recorded an
 * error box on a profile in it, so the session log can be read; a folder that cannot be removed is reported, not thrown
 * (review #3). Call it after closeApp, in afterEach: inside the test body Playwright has not yet recorded a failure
 * (launch-env.js, shouldKeepProfile).
 */
export async function removeProfileDir(dir) {
    if (holdsProfileWithErrorBox(dir) || shouldKeepProfile(currentTestInfo())) {
        console.warn(`removeProfileDir: kept this failed test's profile at ${dir}`);
        return;
    }
    await removeFolder(dir);
}

/**
 * This launch's own session log (global.__mvLogPath, set by main for E2E launches). Read it, never the newest file in
 * the logs folder: a launch that starts in the same second as the one before it is named "…-2.log", which sorts before
 * "….log" (logger.js), so the newest name can be another launch's log (G1, flake #1).
 */
export async function sessionLogPath(electronApp) {
    const logPath = await electronApp.evaluate(() => global.__mvLogPath);
    if (!logPath) {
        throw new Error('sessionLogPath: this launch exposes no session log path');
    }
    return logPath;
}

/**
 * Close the Electron app with a timeout fallback.
 * electronApp.close() can hang on Windows; kill the process if it takes too long.
 *
 * The wrapper pattern (electron-wrapper.cjs → electron.exe) means SIGKILL on the
 * wrapper orphans the real Electron child on Windows. Use taskkill /F /T /PID to
 * kill the entire process tree.
 *
 * A hidden launch records Electron's error box instead of showing it (main/window-mode.js); after closing, this
 * throws if main recorded one, so an uncaught throw in main fails its test, as the shown box's hang once did.
 */
export async function closeApp(electronApp) {
    const errorBoxes = await raceWithTimeout(
        electronApp.evaluate(() =>
            Array.isArray(global.__mvHiddenErrorBoxes) ? [...global.__mvHiddenErrorBoxes] : []
        ),
        ERROR_BOX_READ_TIMEOUT_MS,
        []
    );
    const CLOSE_TIMEOUT = 5_000;
    let timer;
    try {
        await Promise.race([
            electronApp.close().then((v) => {
                clearTimeout(timer);
                return v;
            }),
            new Promise((_resolve, reject) => {
                timer = setTimeout(() => reject(new Error('close timeout')), CLOSE_TIMEOUT);
            }),
        ]);
    } catch {
        // Force-kill the entire process tree (wrapper + electron.exe children)
        try {
            const proc = electronApp.process();
            if (process.platform === 'win32') {
                // taskkill /T kills the process tree; /F forces termination
                const { execSync } = await import('child_process');
                execSync(`taskkill /F /T /PID ${proc.pid}`, { stdio: 'ignore' });
            } else {
                proc.kill('SIGKILL');
            }
        } catch {
            // Process already exited
        }
    }
    const launch = launchByApp.get(electronApp);
    if (launch) {
        // An error box fails the test below, so its profile is kept too: the session log in it has the details. A
        // caller-owned profile is the caller's to keep (removeProfileDir), and the launch folder then holds no log.
        if (launch.ownsProfile && (errorBoxes.length > 0 || shouldKeepProfile(currentTestInfo()))) {
            console.warn(`closeApp: kept this failed test's profile at ${launch.launchDir}`);
        } else {
            await removeFolder(launch.launchDir);
        }
        if (errorBoxes.length > 0 && !launch.ownsProfile) {
            profilesWithErrorBox.add(launch.profile);
        }
    }
    if (errorBoxes.length > 0) {
        throw new Error(
            `main hit an uncaught error during this test; Electron's error box was not shown (hidden window): ` +
                `${errorBoxes.join(' | ')}. The session log under ${launch?.profile ?? "this launch's profile"} ` +
                `has the details.`
        );
    }
}

/**
 * Grant a folder in the main process, as a pick in the native folder dialog would (G1).
 * Returns 'no-hook' on a build without grants (before G1), so RED tests run unchanged there.
 */
export async function grantFolder(electronApp, folderPath) {
    const outcome = await electronApp.evaluate(async (_electron, p) => {
        if (!global.__mvGrants) {
            return 'no-hook';
        }
        const res = await global.__mvGrants.grant(p);
        return res.path ? 'granted' : 'failed';
    }, folderPath);
    if (outcome === 'failed') {
        throw new Error(`grantFolder: main refused to grant ${folderPath}`);
    }
    return outcome;
}

/**
 * Set localStorage keys and update the running MediaViewer instance properties.
 * The constructor reads localStorage during init, so we must also update
 * the instance properties and re-enable buttons for the current session.
 * Since G1 the three folder keys are also granted in main first (pass { grant: false } to seed
 * a folder main has not granted, as a folder saved before G1 would be).
 */
export async function seedLocalStorage(page, kvMap, { grant = true } = {}) {
    const app = appByPage.get(page);
    if (grant && app) {
        for (const key of ['customLikeFolder', 'customDislikeFolder', 'customSpecialFolder']) {
            if (kvMap[key]) {
                await grantFolder(app, kvMap[key]);
            }
        }
    }
    await page.evaluate(async (kv) => {
        const viewer = window.mediaViewer;
        for (const [key, value] of Object.entries(kv)) {
            localStorage.setItem(key, value);
            // Sync instance properties with localStorage keys
            if (key === 'customLikeFolder') {
                viewer.customLikeFolder = value;
            }
            if (key === 'customDislikeFolder') {
                viewer.customDislikeFolder = value;
            }
            if (key === 'customSpecialFolder') {
                viewer.customSpecialFolder = value;
            }
        }
        // Since G1: re-ask main which saved folders are granted (marks + tooltips).
        await viewer.refreshFolderGrants?.();
        // Re-enable rating buttons after updating folder paths
        viewer.updateRatingButtonsState();
        viewer.updateSpecialButtonsState();
    }, kvMap);
}

/**
 * Replace the open-folder-dialog IPC handler in the main process
 * to return a preset path instead of showing a native dialog.
 */
export async function mockFolderDialog(electronApp, returnPath) {
    await electronApp.evaluate(({ ipcMain }, folderPath) => {
        ipcMain.removeHandler('open-folder-dialog');
        // How often the dialog opened since this mock was installed (G4: "no dialog" is asserted directly).
        global.__mvDialogCalls = 0;
        ipcMain.handle('open-folder-dialog', async (_event, defaultPath) => {
            global.__mvDialogCalls += 1;
            // Where the dialog would have opened (G1 re-pick opens it at the saved folder).
            global.__mvLastDialogDefaultPath = defaultPath;
            // A real pick grants the folder (G1); mirror that so later IPC on it is allowed.
            await global.__mvGrants?.grant(folderPath);
            return folderPath;
        });
    }, returnPath);
}

/**
 * Load a folder directly via the renderer's loadFolder method.
 * Waits for media to be displayed. Grants the folder in main first (G1), as the dialog would.
 */
export async function loadFolder(page, folderPath) {
    const app = appByPage.get(page);
    if (app) {
        await grantFolder(app, folderPath);
    }
    await page.evaluate((fp) => window.mediaViewer.loadFolder(fp), folderPath);
    // Wait for the drop zone to be hidden (folder loaded successfully)
    await page.waitForFunction(
        () => {
            const dropZone = document.getElementById('dropZone');
            return dropZone && dropZone.style.display === 'none';
        },
        null,
        { timeout: 10_000 }
    );
}

/**
 * Wait for a .media-display element to be visible (image or video loaded).
 */
export async function waitForMedia(page) {
    await page.locator('.media-display').first().waitFor({ state: 'visible', timeout: 10_000 });
}

/**
 * Wait for a notification containing specific text.
 */
export async function waitForNotification(page, textPattern) {
    await page.locator('.notification').filter({ hasText: textPattern }).waitFor({ state: 'visible', timeout: 5_000 });
}

/**
 * Copy named fixtures to a new temp directory.
 * Creates 'liked' and 'disliked' subdirs for rating tests.
 * Returns { dir, likeDir, dislikeDir, specialDir, cleanup, addFile }.
 * addFile(name) copies a fixed fixture (red-1x1.png) into `dir` under `name` — see its own
 * comment below for why.
 */
export async function createTempFixtureDir(fixtureNames = ['red-1x1.png', 'green-1x1.png', 'blue-1x1.png']) {
    const dir = await mkdtemp(join(tmpdir(), 'mv-e2e-'));
    const likeDir = join(dir, 'liked');
    const dislikeDir = join(dir, 'disliked');
    const specialDir = join(dir, 'special');

    await mkdir(likeDir, { recursive: true });
    await mkdir(dislikeDir, { recursive: true });
    await mkdir(specialDir, { recursive: true });

    for (const name of fixtureNames) {
        await cp(join(FIXTURES_DIR, name), join(dir, name));
    }

    const cleanup = async () => {
        await rm(dir, { recursive: true, force: true });
    };

    // Copies a fixed fixture (red-1x1.png) into this directory under `name`. Lets a test mutate
    // a training folder mid-run (e.g. adding a file to change its fingerprint) without needing a
    // distinct fixture per call — the pixel content is irrelevant, only that it is a real,
    // decodable image the feature extractor can process.
    const addFile = async (name) => {
        await cp(join(FIXTURES_DIR, 'red-1x1.png'), join(dir, name));
    };

    return { dir, likeDir, dislikeDir, specialDir, cleanup, addFile };
}

// Absolute path of the committed visual-evidence directory. Screenshots taken here are
// deliberately checked into git: WEEKLY G2's acceptance check is that they exist, not that
// a reviewer saw them once in a CI artifact.
const EVIDENCE_DIR = join(__dirname, '..', '..', '..', 'docs', 'superpowers', 'specs', 'assets');

/**
 * Capture a full-page screenshot into the committed evidence directory.
 * @param {import('@playwright/test').Page} page
 * @param {string} name - file stem, e.g. 'g2-compare-short-after'
 * @returns {Promise<string>} the path written
 */
export async function captureScreenshot(page, name) {
    await mkdir(EVIDENCE_DIR, { recursive: true });
    const target = join(EVIDENCE_DIR, `${name}.png`);
    await page.screenshot({ path: target });
    return target;
}
