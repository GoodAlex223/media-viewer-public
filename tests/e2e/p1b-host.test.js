// v2 P1b (plan Task 6): a fixture module, sort-probe, uses the P1b host groups the way the similarity module does, in
// the real app: one sort run with the progress card, an order through order.apply,
// Restore Order, the will-change signal making a held order stale, the file hooks across a move and its undo, the hash
// JXL queue, core's features service and a legacy setting. The store-at-scale measurement (Step 2) runs only with
// MV_P1B_BENCH_OUT set: it times, and records, but asserts nothing.
import { test, expect } from '@playwright/test';
import { copyFile, mkdir, readdir, writeFile } from 'fs/promises';
import { createRequire } from 'module';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import {
    MODULE_FIXTURES_DIR,
    closeApp,
    createTempFixtureDir,
    launchApp,
    loadFolder,
    seedLocalStorage,
    waitForMedia,
} from './helpers/electron-app.js';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const PROBE = 'sort-probe';

// Real PNGs (the committed 1x1 ones are malformed on purpose), named in folder order.
async function writeImages(dir, names) {
    const colors = [
        [200, 30, 30],
        [30, 200, 30],
        [30, 30, 200],
        [200, 200, 30],
    ];
    for (const [i, name] of names.entries()) {
        const [r, g, b] = colors[i % colors.length];
        await sharp({ create: { width: 64, height: 64, channels: 3, background: { r, g, b } } })
            .png()
            .toFile(join(dir, name));
    }
}

const call = (page, fn, ...args) =>
    page.evaluate(([id, name, a]) => window.mediaViewer.modules[id][name](...a), [PROBE, fn, args]);
const names = (page) => page.evaluate(() => window.mediaViewer.mediaFiles.map((f) => f.name));
// The probe's events since `before` (a folder load sends willChange('folder') and an order change of its own).
async function eventsSince(page, before) {
    const now = await call(page, 'events');
    return Object.fromEntries(Object.entries(now).map(([k, v]) => [k, v.slice(before[k].length)]));
}

async function waitForIdle(page) {
    await page.waitForFunction(
        () =>
            !window.mediaViewer._folderLoadInFlight &&
            !window.mediaViewer._fileOpInFlight &&
            !window.mediaViewer.isLoading &&
            !window.mediaViewer.mediaNavigationInProgress,
        null,
        { timeout: 10_000 }
    );
}

test.describe('v2 P1b: the host groups, through a fixture module', () => {
    let electronApp;
    let page;
    let fixtures;
    let other;

    test.beforeEach(async () => {
        fixtures = await createTempFixtureDir([]);
        await writeImages(fixtures.dir, ['a.png', 'b.png', 'c.png', 'd.png']);
        ({ electronApp, page } = await launchApp({
            moduleRoot: MODULE_FIXTURES_DIR,
            modulesEnabled: { [PROBE]: true },
        }));
        await page.evaluate(() => window.mediaViewer.moduleHost.ready);
    });

    test.afterEach(async () => {
        // closeApp's own throw (an uncaught error main recorded, G2) must fail the test, so it is not caught here.
        try {
            if (electronApp) await closeApp(electronApp);
        } finally {
            if (fixtures) await fixtures.cleanup().catch(() => {});
            if (other) await other.cleanup().catch(() => {});
            electronApp = page = fixtures = other = undefined;
        }
    });

    // The slot holds a module's sort controls (plan D6), since P1b PR 2 the similarity module's own (the slot's one
    // owner, C15): shown with a folder, hidden at the drop zone and while Tournament mode hides the controls (at Start,
    // through setSortControlsVisible).
    test("the similarity module's controls sit in the sort slot, shown and hidden with it", async () => {
        const button = page.locator('#sortSlot [data-module="similarity"] #sortSimilarityBtn');
        const select = page.locator('#sortSlot [data-module="similarity"] #sortAlgorithmSelect');
        const same = async (visible) => {
            await expect(button).toBeVisible({ visible });
            await expect(select).toBeVisible({ visible });
        };
        await expect(button).toBeAttached();
        await same(false);
        await loadFolder(page, fixtures.dir);
        await waitForMedia(page);
        await same(true);
        expect(await page.evaluate(() => getComputedStyle(document.getElementById('sortSlot')).display)).toBe(
            'contents'
        );
        await page.evaluate(() => window.mediaViewer.setSortControlsVisible(false));
        await same(false);
        await page.evaluate(() => window.mediaViewer.setSortControlsVisible(true));
        await same(true);
        await page.evaluate(() => window.mediaViewer.showDropZone());
        await same(false);
    });

    test('one run: the progress card, the order applied over the screen, Restore Order, and the signals', async () => {
        await loadFolder(page, fixtures.dir);
        await waitForMedia(page);
        expect(await names(page)).toEqual(['a.png', 'b.png', 'c.png', 'd.png']);
        const before = await call(page, 'events');

        await call(page, 'holdSort');
        // The run owns the sort run and the card, with its Cancel.
        expect(await page.evaluate(() => window.mediaViewer.sorting.owner)).toBe(PROBE);
        await expect(page.locator('.notification-progress .progress-cancel')).toBeVisible();
        const applied = await call(page, 'releaseSort');
        expect(applied).toEqual({
            applied: true,
            committedPaths: ['d.png', 'c.png', 'b.png', 'a.png'].map((n) => join(fixtures.dir, n)),
        });
        expect(await call(page, 'isRunning')).toBe(false);
        await expect(page.locator('.notification-progress')).not.toBeAttached();

        await page.evaluate(() => window.mediaViewer.showMedia());
        await waitForIdle(page);
        expect(await names(page)).toEqual(['d.png', 'c.png', 'b.png', 'a.png']);
        const current = await call(page, 'current');
        expect(current).toEqual({
            order: 'similarity',
            file: { path: join(fixtures.dir, 'd.png'), index: 0 },
            count: 4,
        });
        expect(await page.locator('.media-display').first().getAttribute('src')).toContain('d.png');

        await call(page, 'restore');
        await waitForIdle(page);
        expect(await names(page)).toEqual(['a.png', 'b.png', 'c.png', 'd.png']);
        const events = await eventsSince(page, before);
        expect(events.willChange).toEqual(['restore']);
        expect(events.orderChanged).toEqual(['other', 'other']);
    });

    test('a folder switch makes a held order stale before it commits', async () => {
        other = await createTempFixtureDir([]);
        await writeImages(other.dir, ['x.png', 'y.png']);
        await loadFolder(page, fixtures.dir);
        await waitForMedia(page);
        const before = await call(page, 'events');
        await call(page, 'holdSort');
        await loadFolder(page, other.dir);
        await waitForMedia(page);
        expect(await call(page, 'releaseSort')).toEqual({ applied: false, reason: 'stale' });
        expect(await names(page)).toEqual(['x.png', 'y.png']);
        expect((await eventsSince(page, before)).willChange).toEqual(['folder']);
    });

    test('a move asks for the stash before the removal, and its undo hands the stash back', async () => {
        await seedLocalStorage(page, { customLikeFolder: fixtures.likeDir, customDislikeFolder: fixtures.dislikeDir });
        await loadFolder(page, fixtures.dir);
        await waitForMedia(page);
        await waitForIdle(page);
        const moved = join(fixtures.dir, 'a.png');
        await page.keyboard.press('q'); // like: moves the file on screen
        await expect.poll(async () => (await readdir(fixtures.likeDir)).length, { timeout: 5000 }).toBe(1);
        await waitForIdle(page);
        expect(await names(page)).toEqual(['b.png', 'c.png', 'd.png']);
        // Once for the stash (before the removal), once from removeFileFromList (plan D5).
        expect((await call(page, 'events')).removed).toEqual([moved, moved]);
        const stashes = await page.evaluate(() => window.mediaViewer.moveHistory.at(-1).moduleStashes);
        expect(stashes).toEqual({ [PROBE]: { probe: moved } });

        await page.keyboard.press('Control+KeyA'); // undo
        await expect.poll(async () => (await readdir(fixtures.likeDir)).length, { timeout: 5000 }).toBe(0);
        await waitForIdle(page);
        expect((await names(page)).sort()).toEqual(['a.png', 'b.png', 'c.png', 'd.png']);
        expect((await call(page, 'events')).restored).toEqual([[moved, { probe: moved }]]);
    });

    test("the hash JXL queue decodes a JPEG XL, and core's features follow the CLIP toggle", async () => {
        await copyFile(join(FIXTURES_DIR, 'static.jxl'), join(fixtures.dir, 'static.jxl'));
        await loadFolder(page, fixtures.dir);
        await waitForMedia(page);
        const decoded = await call(page, 'decodeJxl', join(fixtures.dir, 'static.jxl'));
        expect(decoded.frames).toBeGreaterThan(0);
        expect(decoded.width).toBeGreaterThan(0);

        // The E2E profile is shared across launches: start from CLIP on, and leave it on.
        const setClip = (on) =>
            page.evaluate((value) => {
                const toggle = document.getElementById('clipFeaturesToggle');
                toggle.checked = value;
                toggle.dispatchEvent(new Event('change'));
            }, on);
        try {
            await setClip(true);
            const before = await call(page, 'events');
            expect(await call(page, 'featuresEnabled')).toBe(true);
            await setClip(false);
            expect(await call(page, 'featuresEnabled')).toBe(false);
            expect((await eventsSince(page, before)).toggled).toEqual([false]);
        } finally {
            await setClip(true);
        }
    });

    test('a legacy setting is kept raw, under its own key', async () => {
        expect(await call(page, 'legacy', '42')).toBe('42');
        expect(await page.evaluate(() => localStorage.getItem('probeLegacyKey'))).toBe('42');
        await page.evaluate(() => localStorage.removeItem('probeLegacyKey'));
    });

    // Plan Task 6 Step 2 (Risks row 1): the module store against today's text channel on one synthetic 31,913-entry
    // hash-cache-shaped object, 5 interleaved pairs, and an image load timed during each write. Measured, not asserted.
    test('the store at 31,913 entries (measured only with MV_P1B_BENCH_OUT)', async () => {
        const out = process.env.MV_P1B_BENCH_OUT;
        test.skip(!out, 'set MV_P1B_BENCH_OUT to a folder outside the repo to run the measurement');
        test.setTimeout(300_000);
        await loadFolder(page, fixtures.dir);
        await waitForMedia(page);
        const image = join(fixtures.dir, 'b.png');
        const results = await page.evaluate(
            async ({ folder, image: img, probe }) => {
                const value = {};
                for (let i = 0; i < 31913; i++) {
                    let hash = '';
                    for (let j = 0; j < 256; j++) hash += (i * 31 + j * 7) % 3 === 0 ? '1' : '0';
                    value[`${String(i).padStart(6, '0')}-a-plausible-wallpaper-file-name.webp`] = hash;
                }
                const api = window.electronAPI;
                const mod = window.mediaViewer.modules[probe];
                const loadImage = () =>
                    new Promise((resolve) => {
                        const t0 = performance.now();
                        const el = new Image();
                        el.onload = el.onerror = () => resolve(performance.now() - t0);
                        // media-url.js toMediaUrl, with a query so every load reaches main.
                        el.src = `app://media-viewer/@fs/${encodeURIComponent(img)}?t=${Math.random()}`;
                    });
                const timeText = async () => {
                    const t0 = performance.now();
                    const res = await api.writeFolderCache(folder, 'hash', JSON.stringify(value, null, 2));
                    return { ms: performance.now() - t0, ok: res?.success === true };
                };
                const readText = async () => {
                    const t0 = performance.now();
                    const text = await api.readFolderCache(folder, 'hash');
                    const n = Object.keys(JSON.parse(text)).length;
                    return { ms: performance.now() - t0, entries: n };
                };
                const rows = [];
                for (let pair = 0; pair < 5; pair++) {
                    const idle = await loadImage();
                    const storeImg = loadImage();
                    const storeWrite = await mod.storeWrite(value);
                    const storeImage = await storeImg;
                    const storeRead = await mod.storeRead();
                    const textImg = loadImage();
                    const textWrite = await timeText();
                    const textImage = await textImg;
                    const textRead = await readText();
                    rows.push({ idle, storeWrite, storeImage, storeRead, textWrite, textImage, textRead });
                }
                return rows;
            },
            { folder: fixtures.dir, image, probe: PROBE }
        );
        await mkdir(out, { recursive: true });
        await writeFile(join(out, `store-bench-${Date.now()}.json`), JSON.stringify(results, null, 1));
    });
});
