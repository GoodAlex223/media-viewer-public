// v2 P1a exit criteria (spec § 14): an empty module loads, a broken or hung one fails safely, a failure cascades to
// its dependents, and a toggle takes effect through a restart. The test modules live in tests/e2e/fixtures/modules/,
// a second module root main reads only when an E2E launch sets both MV_E2E_STATE_DIR and MV_E2E_MODULE_ROOT (plan
// C5); every launch keeps its modules.json in its own state folder (C7).
import { test, expect } from '@playwright/test';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import {
    launchApp,
    closeApp,
    loadFolder,
    seedLocalStorage,
    createTempFixtureDir,
    grantFolder,
    waitForMedia,
    sessionLogPath,
    MODULE_FIXTURES_DIR,
} from './helpers/electron-app.js';

const STATE_FILE = '.e2e_module_state.json';
// P1a's seven groups and the eight v2 P1b added (plan Task 5).
const HOST_KEYS = [
    'actions',
    'files',
    'folder',
    'log',
    'media',
    'module',
    'order',
    'path',
    'progress',
    'render',
    'services',
    'settings',
    'sorting',
    'store',
    'ui',
];

async function waitForIdle(page) {
    await page.waitForFunction(
        () =>
            !window.mediaViewer._folderLoadInFlight &&
            !window.mediaViewer.isLoading &&
            !window.mediaViewer.mediaNavigationInProgress,
        null,
        { timeout: 10_000 }
    );
}

const modulesReady = (page) => page.evaluate(() => window.mediaViewer.moduleHost.ready);
const testApi = (page, id) => page.evaluate((m) => window.mediaViewer.modules[m], id);
const row = (page, name) =>
    page.locator('#modulesList .module-row').filter({ has: page.locator('.module-row-name', { hasText: name }) });

// F1 and Escape, as a user opens and closes it, with or without a folder open (PR #100 review #9: the empty state
// used to drop F1, so the Modules section was out of reach until a folder had loaded).
async function openModules(page) {
    await page.keyboard.press('F1');
    await expect(page.locator('#helpOverlay')).toHaveClass(/\bshow\b/);
    await expect(page.locator('#modulesSection')).toBeVisible();
}

async function closeModules(page) {
    await page.keyboard.press('Escape');
    await expect(page.locator('#helpOverlay')).not.toHaveClass(/\bshow\b/);
}

// The app still works with these modules: a folder loads and a like moves a file.
async function likeMovesAFile(page, fixtures) {
    await seedLocalStorage(page, { customLikeFolder: fixtures.likeDir, customDislikeFolder: fixtures.dislikeDir });
    await loadFolder(page, fixtures.dir);
    await waitForMedia(page);
    await waitForIdle(page);
    await page.keyboard.press('q');
    await expect.poll(async () => (await readdir(fixtures.likeDir)).length, { timeout: 5000 }).toBe(1);
}

test.describe('v2 P1a: the module host', () => {
    let electronApp, page, fixtures, stateDir;
    const extraApps = [];

    test.afterEach(async () => {
        // Every app is closed and every folder removed first; then closeApp's first throw (an uncaught error main
        // recorded, G2) fails the test, as it must.
        let firstError = null;
        for (const app of [electronApp, ...extraApps.splice(0)]) {
            if (app) {
                await closeApp(app).catch((err) => {
                    firstError ??= err;
                });
            }
        }
        electronApp = null;
        if (fixtures) {
            await fixtures.cleanup();
            fixtures = null;
        }
        if (stateDir) {
            await rm(stateDir, { recursive: true, force: true });
            stateDir = null;
        }
        if (firstError) {
            throw firstError;
        }
    });

    // v2 P1b: the app's one first-party module, the similarity sort, is on by default; F1 lists it where it read
    // "No modules yet" (the one visible change of P1b, design § 2).
    test('a default launch has the similarity module only, lists it in F1, and works as before', async () => {
        fixtures = await createTempFixtureDir();
        ({ electronApp, page } = await launchApp());
        await modulesReady(page);
        expect(await page.evaluate(() => Object.keys(window.mediaViewer.modules))).toEqual(['similarity']);
        await openModules(page);
        await expect(page.locator('#modulesList .module-row')).toHaveCount(1);
        await expect(row(page, 'Similarity sort')).toBeVisible();
        await expect(page.locator('#modulesRestartBar')).toBeHidden();
        // PR #100 review #5: a notice raised while F1 is open (a toggle's failure, Rebuild model) is on top of it.
        // Measured once its 0.3 s slide-in has ended: mid-animation the point can miss it either way.
        await page.evaluate(() => window.mediaViewer.showNotification('stacking probe', 'info'));
        await page.waitForTimeout(500);
        const stacking = await page.evaluate(() => {
            const note = [...document.querySelectorAll('.notification')].find((n) =>
                n.textContent.includes('stacking probe')
            );
            const r = note.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return {
                helpShown: document.getElementById('helpOverlay').classList.contains('show'),
                onTop: note.contains(hit),
            };
        });
        expect(stacking).toEqual({ helpShown: true, onTop: true });
        await closeModules(page);
        await likeMovesAFile(page, fixtures);
        // PR #100 review round 3: with a folder open too, Escape closes F1 (it used to run behind the overlay).
        await openModules(page);
        await closeModules(page);
    });

    test('an empty module activates and gets the fifteen host groups', async () => {
        ({ electronApp, page } = await launchApp({
            moduleRoot: MODULE_FIXTURES_DIR,
            modulesEnabled: { 'e2e-empty': true },
        }));
        await modulesReady(page);
        const api = await testApi(page, 'e2e-empty');
        expect(api.activated).toBe(true);
        expect(api.hostKeys).toEqual(HOST_KEYS);
        await openModules(page);
        await expect(row(page, 'E2E empty')).toContainText('On');
    });

    test('a module that throws fails alone, its dependent is disabled, and the app still works', async () => {
        fixtures = await createTempFixtureDir();
        ({ electronApp, page } = await launchApp({
            moduleRoot: MODULE_FIXTURES_DIR,
            modulesEnabled: { 'e2e-throws': true, 'e2e-needs-throws': true },
        }));
        await modulesReady(page);
        await openModules(page);
        await expect(row(page, 'E2E throws on start')).toContainText('Failed: e2e-throws: planted activation failure');
        await expect(row(page, 'E2E needs the thrower')).toContainText('Disabled because e2e-throws failed to start');
        expect(await readFile(await sessionLogPath(electronApp), 'utf8')).toContain('[module:e2e-throws]');
        await closeModules(page);
        await likeMovesAFile(page, fixtures);
    });

    test('a module that never finishes activating fails at 5 s, and a folder loaded at launch still shows', async () => {
        fixtures = await createTempFixtureDir();
        ({ electronApp, page } = await launchApp({
            moduleRoot: MODULE_FIXTURES_DIR,
            modulesEnabled: { 'e2e-hangs': true },
        }));
        const started = Date.now();
        await loadFolder(page, fixtures.dir); // waits for the host, at most 5 s
        await waitForMedia(page);
        expect(Date.now() - started).toBeLessThan(10_000);
        await modulesReady(page);
        await openModules(page);
        await expect(row(page, 'E2E hangs on start')).toContainText('Failed: did not finish activating within 5 s');
    });

    test('an invalid manifest and a missing dependency show at discovery', async () => {
        ({ electronApp, page } = await launchApp({
            moduleRoot: MODULE_FIXTURES_DIR,
            modulesEnabled: { 'e2e-needs-empty': true },
        }));
        await modulesReady(page);
        await openModules(page);
        await expect(row(page, 'e2e-invalid')).toContainText('Not valid:');
        await expect(row(page, 'e2e-invalid')).toContainText('folder name');
        await expect(row(page, 'E2E needs empty')).toContainText('Disabled because e2e-empty is off');
        await expect(row(page, 'e2e-invalid').locator('input')).toBeDisabled();
    });

    test('a toggle is saved at once and takes effect through Restart now', async () => {
        stateDir = await mkdtemp(join(tmpdir(), 'mv-e2e-state-'));
        ({ electronApp, page } = await launchApp({ moduleRoot: MODULE_FIXTURES_DIR, stateDir }));
        await modulesReady(page);
        await openModules(page);
        await row(page, 'E2E empty').locator('input').check();
        await expect(page.locator('#modulesRestartBar')).toBeVisible();
        await expect(row(page, 'E2E empty')).toContainText('restart to apply');
        await expect
            .poll(async () => JSON.parse(await readFile(join(stateDir, 'modules.json'), 'utf8')).enabled)
            .toEqual({ 'e2e-empty': true });

        // app.relaunch would start a real second app outside Playwright: main logs instead, and the test reads it.
        await electronApp.evaluate(({ app }) => {
            app.relaunch = () => console.log('MV_E2E relaunch stub');
        });
        const logPath = await sessionLogPath(electronApp);
        const closed = electronApp.waitForEvent('close');
        // The click closes the app, and a Playwright click still in flight when that close lands throws "Target page…
        // closed" (G1 flake #4, shown by a forced-order probe). Dispatched from a timer, the click runs only after this
        // evaluate has replied, so the close can never overtake it.
        const restartBtn = page.locator('#modulesRestartBtn');
        await expect(restartBtn).toBeVisible();
        await expect(restartBtn).toBeEnabled();
        await restartBtn.evaluate((b) => setTimeout(() => b.click(), 0));
        await closed;
        const log = await readFile(logPath, 'utf8');
        const asked = log.indexOf('Restart requested');
        expect(asked).toBeGreaterThan(-1);
        expect(log.indexOf('MV_E2E relaunch stub')).toBeGreaterThan(asked);

        extraApps.push(electronApp);
        ({ electronApp, page } = await launchApp({ moduleRoot: MODULE_FIXTURES_DIR, stateDir }));
        await modulesReady(page);
        expect((await testApi(page, 'e2e-empty')).activated).toBe(true);
    });

    test("a module's folder file goes through its visit: written, read, removed, and refused once the visit ends", async () => {
        fixtures = await createTempFixtureDir();
        const second = await createTempFixtureDir();
        try {
            ({ electronApp, page } = await launchApp({
                moduleRoot: MODULE_FIXTURES_DIR,
                modulesEnabled: { 'e2e-storage': true },
            }));
            await modulesReady(page);
            const visits = () => page.evaluate(() => window.mediaViewer.modules['e2e-storage'].visitFolders().length);
            await loadFolder(page, fixtures.dir);
            await expect.poll(visits).toBe(1);
            await waitForIdle(page);
            const call = (method, ...args) =>
                page.evaluate(([m, a]) => window.mediaViewer.modules['e2e-storage'][m](...a), [method, args]);
            const target = join(fixtures.dir, STATE_FILE);

            expect(await call('write', { n: 1 })).toEqual({ success: true });
            expect(JSON.parse(await readFile(target, 'utf8'))).toEqual({ n: 1 });
            expect(await call('read')).toEqual({ status: 'ok', value: { n: 1 }, recovered: false });
            expect(await call('remove')).toEqual({ success: true });
            await expect(readFile(target, 'utf8')).rejects.toThrow();
            expect(await call('read')).toEqual({ status: 'absent' });

            await loadFolder(page, second.dir);
            await expect.poll(visits).toBe(2);
            expect(await call('writeTo', 0, { late: true })).toEqual({ success: false, error: 'visit ended' });
            expect(await readdir(fixtures.dir)).not.toContain(STATE_FILE);
            expect(await readdir(second.dir)).not.toContain(STATE_FILE);
            expect(await call('readUndeclared')).toContain('not declared');
        } finally {
            await second.cleanup();
        }
    });

    test('main refuses a folder file for an owner that is not active: unreadable, never absent', async () => {
        fixtures = await createTempFixtureDir();
        await writeFile(join(fixtures.dir, STATE_FILE), '{"kept":true}');
        ({ electronApp, page } = await launchApp({ moduleRoot: MODULE_FIXTURES_DIR })); // e2e-storage stays off
        await modulesReady(page);
        await grantFolder(electronApp, fixtures.dir);
        const reply = await page.evaluate(
            ([dir, name]) => window.electronAPI.folderFileRead('e2e-storage', dir, name),
            [fixtures.dir, STATE_FILE]
        );
        expect(reply).toEqual({ status: 'unreadable', reason: 'Not permitted' });
        expect(await readFile(join(fixtures.dir, STATE_FILE), 'utf8')).toBe('{"kept":true}');
    });

    test('a toggle in one launch does not reach the next launch with its own state folder', async () => {
        ({ electronApp, page } = await launchApp({ moduleRoot: MODULE_FIXTURES_DIR }));
        await modulesReady(page);
        const saved = await page.evaluate(() => window.electronAPI.setModuleEnabled('e2e-empty', true));
        expect(saved.restartNeeded).toBe(true);
        extraApps.push(electronApp);
        await closeApp(electronApp);

        ({ electronApp, page } = await launchApp({ moduleRoot: MODULE_FIXTURES_DIR }));
        await modulesReady(page);
        expect(await testApi(page, 'e2e-empty')).toBeUndefined();
        await openModules(page);
        await expect(row(page, 'E2E empty')).toContainText('Off');
    });
});
