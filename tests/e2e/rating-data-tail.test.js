// G2 "The rating-data tail": six held-back safety bugs from the PR #95 and PR #102 reviews. Each test here failed on
// this branch before its fix (plan § 4 records each failure line).
// Spec: docs/superpowers/specs/2026-11-19-g2-rating-data-tail-design.md
import { test, expect } from '@playwright/test';
import { readdir, readFile, writeFile, rename, rm } from 'fs/promises';
import { join } from 'path';
import {
    launchApp,
    closeApp,
    loadFolder,
    seedLocalStorage,
    createTempFixtureDir,
    grantFolder,
} from './helpers/electron-app.js';

async function waitForIdle(page) {
    await page.waitForFunction(
        () =>
            !window.mediaViewer.isLoading &&
            !window.mediaViewer.mediaNavigationInProgress &&
            !window.mediaViewer._fileOpInFlight &&
            !window.mediaViewer._folderLoadInFlight,
        null,
        { timeout: 10_000 }
    );
}

const mediaIn = async (dir) =>
    (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name);

/** The file the screen names, and how many media elements are showing. */
const shown = (page) =>
    page.evaluate(() => {
        const mv = window.mediaViewer;
        const visible = [...document.querySelectorAll('.media-container .media-display')].filter(
            (el) => getComputedStyle(el).display !== 'none'
        ).length;
        return { name: mv.fileName.title, visible, listed: mv.mediaFiles[mv.currentIndex]?.name ?? null };
    });

/** Every decodeJxl call waits for window.__releaseJxl(); window.__jxlWaiting counts the calls held. */
async function gateJxl(page) {
    await page.evaluate(() => {
        const mv = window.mediaViewer;
        const original = mv.decodeJxl.bind(mv);
        let release;
        const gate = new Promise((resolve) => (release = resolve));
        window.__jxlWaiting = 0;
        window.__releaseJxl = () => release();
        mv.decodeJxl = async (...args) => {
            window.__jxlWaiting++;
            await gate;
            return original(...args);
        };
    });
}

/** The folder's .bulk_rated.json once every save the renderer has asked for has been attempted. */
async function bulkRatedOnDisk(page, dir) {
    await page.evaluate((folder) => window.mediaViewer._bulkRatedSaver.whenIdle(folder), dir);
    return JSON.parse(await readFile(join(dir, '.bulk_rated.json'), 'utf-8'));
}

/** Garbage bytes under an image name, labelled `good` before the folder is opened. */
async function plantBrokenGood(dir) {
    await writeFile(join(dir, 'broken.png'), 'not an image');
    await writeFile(join(dir, '.bulk_rated.json'), JSON.stringify({ version: 1, good: ['broken.png'], bad: [] }));
}

/** The load of the first file failed and its render settled (the error toast stays). */
async function waitForFailedRender(page) {
    await page.locator('.notification').filter({ hasText: 'broken.png' }).first().waitFor({ timeout: 10_000 });
    await waitForIdle(page);
}

const pathOf = (page, name) =>
    page.evaluate((n) => window.mediaViewer.mediaFiles.find((f) => f.name === n)?.path ?? null, name);

/**
 * Main's next `fs.promises[op]` call whose first path ends with `name` throws `code`, once (a file another program
 * holds open, a folder Windows refuses to create); every other call goes through. `global.__mvRefused` counts the
 * refusals. Patched in main like the `stat` stub below: the same object main's `require('fs').promises` returns.
 */
async function refuseInMainOnce(app, op, name, code) {
    await app.evaluate(
        (_electron, stub) => {
            const fsp = process.getBuiltinModule('fs').promises;
            const original = fsp[stub.op];
            global.__mvRefused = 0;
            fsp[stub.op] = async (p, ...rest) => {
                if (global.__mvRefused === 0 && String(p).endsWith(stub.name)) {
                    global.__mvRefused++;
                    throw Object.assign(new Error(`${stub.code}: refused (E2E stub)`), { code: stub.code });
                }
                return original.call(fsp, p, ...rest);
            };
        },
        { op, name, code }
    );
}

test.describe('G2 rating-data tail', () => {
    let electronApp, page, source, other;

    /**
     * Open a temp folder made of `names` (fixtures), after `prepare(fixture)` has changed it on disk. The like,
     * dislike and special folders are `folders`' own, or the source's.
     */
    async function open(names, { prepare, folders } = {}) {
        source = await createTempFixtureDir(names);
        if (prepare) {
            await prepare(source);
        }
        const f = folders ?? source;
        await seedLocalStorage(page, {
            customLikeFolder: f.likeDir,
            customDislikeFolder: f.dislikeDir,
            customSpecialFolder: f.specialDir,
        });
        await loadFolder(page, source.dir);
    }

    test.beforeEach(async () => {
        ({ electronApp, page } = await launchApp());
    });

    test.afterEach(async () => {
        if (electronApp) {
            await closeApp(electronApp);
        }
        if (source) {
            await source.cleanup();
            source = null;
        }
        if (other) {
            await other.cleanup();
            other = null;
        }
    });

    test.describe('member 1: a label stays unless its file left', () => {
        // The stat-failure case below stubs main's fs.promises.stat: Node writes a lone surrogate in a name as U+FFFD,
        // so the listing can stat every name an E2E can create. Its fallback is also a unit test.

        test('member 1: the toast Remove keeps the label on disk', async () => {
            await open(['red-1x1.png', 'green-1x1.png'], { prepare: (s) => plantBrokenGood(s.dir) });
            await waitForFailedRender(page);
            const broken = await pathOf(page, 'broken.png');
            await page.evaluate((p) => window.mediaViewer._removeFailedFileByPath(p), broken);
            await waitForIdle(page);
            expect(await pathOf(page, 'broken.png')).toBeNull(); // the Remove did run
            expect((await bulkRatedOnDisk(page, source.dir)).good).toContain('broken.png');
        });

        test('member 1: a kept label is back in use after a reload', async () => {
            await open(['red-1x1.png', 'green-1x1.png'], { prepare: (s) => plantBrokenGood(s.dir) });
            await waitForFailedRender(page);
            const broken = await pathOf(page, 'broken.png');
            await page.evaluate((p) => window.mediaViewer._removeFailedFileByPath(p), broken);
            await waitForIdle(page);
            await bulkRatedOnDisk(page, source.dir);
            await loadFolder(page, source.dir);
            await waitForIdle(page);
            expect(await page.evaluate(() => window.mediaViewer.bulkRated.get('broken.png'))).toBe('good');
        });

        test('member 1: a compare-mode load failure keeps the label', async () => {
            // Every fixture name sorts after broken.png, so it is the first pair's left file.
            await open(['red-1x1.png', 'green-1x1.png', 'normal-320x240.png'], {
                prepare: (s) => plantBrokenGood(s.dir),
            });
            await waitForFailedRender(page);
            await page.evaluate(() => window.mediaViewer.switchMode('compare'));
            await page.waitForFunction(() => window.mediaViewer.isCompareMode);
            await waitForIdle(page);
            const broken = await pathOf(page, 'broken.png');
            await page.evaluate((p) => window.mediaViewer._removeFailedFileByPath(p, 'left'), broken);
            await waitForIdle(page);
            expect(await pathOf(page, 'broken.png')).toBeNull();
            expect((await bulkRatedOnDisk(page, source.dir)).good).toContain('broken.png');
        });

        // The real listing path: main's stat fails for one name (stubbed in main, since Node cannot make a name NTFS
        // lists and stat refuses), main reports it in statFailed, and the renderer holds its label instead of pruning.
        test('member 1: a name the listing cannot stat keeps its label', async () => {
            source = await createTempFixtureDir(['red-1x1.png', 'green-1x1.png']);
            await rename(join(source.dir, 'green-1x1.png'), join(source.dir, 'held.png'));
            await writeFile(
                join(source.dir, '.bulk_rated.json'),
                JSON.stringify({ version: 1, good: ['red-1x1.png', 'held.png', 'gone.png'], bad: [] })
            );
            await electronApp.evaluate(() => {
                const fsp = process.getBuiltinModule('fs').promises; // the same object main's require('fs') returns
                const stat = fsp.stat;
                global.__mvStatRefused = 0;
                fsp.stat = async (p, ...rest) => {
                    if (String(p).endsWith('held.png')) {
                        global.__mvStatRefused++;
                        throw Object.assign(new Error('EPERM: operation not permitted (E2E stub)'), { code: 'EPERM' });
                    }
                    return stat.call(fsp, p, ...rest);
                };
            });
            await seedLocalStorage(page, {
                customLikeFolder: source.likeDir,
                customDislikeFolder: source.dislikeDir,
                customSpecialFolder: source.specialDir,
            });
            await loadFolder(page, source.dir);
            await waitForIdle(page);
            expect(await electronApp.evaluate(() => global.__mvStatRefused)).toBeGreaterThan(0); // the stub fired
            expect(await pathOf(page, 'held.png')).toBeNull(); // not listed
            const onDisk = await bulkRatedOnDisk(page, source.dir); // saved: gone.png was pruned
            expect([...onDisk.good].sort()).toEqual(['held.png', 'red-1x1.png']);
        });

        test('member 1: a tournament skip keeps the label', async () => {
            await open(['red-1x1.png'], { prepare: (s) => plantBrokenGood(s.dir) });
            await waitForFailedRender(page);
            await page.evaluate(() => window.mediaViewer.switchMode('tournament'));
            await expect(page.locator('#tournamentConfigModal')).toBeVisible();
            await page.locator('#tournamentRoundsSelect').fill('1');
            await page.locator('#tournamentConfigStart').click();
            // Two files: the first pair deals broken.png in, and its load failure skips it.
            await page.waitForFunction(() => !window.mediaViewer.mediaFiles.some((f) => f.name === 'broken.png'));
            expect((await bulkRatedOnDisk(page, source.dir)).good).toContain('broken.png');
        });
    });

    test.describe('member 2: nothing draws a file the list no longer has under the cursor', () => {
        test("member 2: a folder switch during a JXL decode ends on the new folder's file", async () => {
            other = await createTempFixtureDir(['red-1x1.png', 'green-1x1.png']);
            await open(['static.jxl', 'red-1x1.png'], {
                prepare: (s) => rename(join(s.dir, 'static.jxl'), join(s.dir, 'a.jxl')),
                folders: other,
            });
            await page.waitForFunction(() => window.mediaViewer.currentMedia !== null);
            await waitForIdle(page);
            expect((await shown(page)).name).toBe('a.jxl');
            await grantFolder(electronApp, other.dir);
            await gateJxl(page);
            await page.evaluate(() => {
                window.mediaViewer.showMedia(); // held at its decode
            });
            await page.waitForFunction(() => window.__jxlWaiting === 1);
            await page.evaluate((folder) => {
                window.__load = window.mediaViewer.loadFolder(folder);
            }, other.dir);
            await page.waitForFunction((folder) => window.mediaViewer.baseFolderPath === folder, other.dir);
            await page.evaluate(() => window.__releaseJxl());
            await page.evaluate(() => window.__load);
            await page.waitForTimeout(500);
            await waitForIdle(page);
            const screen = await shown(page);
            expect(screen.name).toBe(screen.listed);
            expect(screen.visible).toBe(1);
            await page.evaluate(() => window.mediaViewer.moveCurrentFile('like'));
            await waitForIdle(page);
            expect(await mediaIn(other.likeDir)).toEqual([screen.name]);
        });

        // Review Focus #2: the load switches to single mode while the old folder's compare render waits on its decode.
        test('member 2: a compare render in flight at a folder switch opens the new folder in single mode', async () => {
            other = await createTempFixtureDir(['red-1x1.png', 'green-1x1.png']);
            await open(['static.jxl', 'normal-320x240.png'], {
                prepare: (s) => rename(join(s.dir, 'static.jxl'), join(s.dir, 'a.jxl')),
                folders: other,
            });
            await page.waitForFunction(() => window.mediaViewer.currentMedia !== null);
            await waitForIdle(page);
            await grantFolder(electronApp, other.dir);
            await gateJxl(page);
            await page.evaluate(() => {
                window.mediaViewer.switchMode('compare'); // its render is held at the left decode
            });
            await page.waitForFunction(() => window.__jxlWaiting === 1);
            await page.evaluate((folder) => {
                window.__load = window.mediaViewer.loadFolder(folder);
            }, other.dir);
            await page.waitForFunction((folder) => window.mediaViewer.baseFolderPath === folder, other.dir);
            await page.evaluate(() => window.__releaseJxl());
            await page.evaluate(() => window.__load);
            await page.waitForTimeout(500);
            await waitForIdle(page);
            expect(await page.evaluate(() => window.mediaViewer.isCompareMode)).toBe(false);
            const screen = await shown(page);
            expect(screen.name).toBe(await page.evaluate(() => window.mediaViewer.mediaFiles[0].name));
            expect(screen.visible).toBe(1);
        });

        // Spec § 3.2 leaves the tournament pass out: loadFolder exits tournament mode and removes the compare wrappers,
        // so a late side lands in a detached wrapper. This checks that claim.
        test('member 2: a tournament pair in flight at a folder switch is never shown', async () => {
            other = await createTempFixtureDir(['red-1x1.png', 'green-1x1.png']);
            // Two files: the first pair is both of them, so the JXL side is always in it.
            await open(['static.jxl', 'normal-320x240.png'], {
                prepare: (s) => rename(join(s.dir, 'static.jxl'), join(s.dir, 'a.jxl')),
                folders: other,
            });
            await page.waitForFunction(() => window.mediaViewer.currentMedia !== null);
            await waitForIdle(page);
            await page.evaluate(() => window.mediaViewer.switchMode('tournament'));
            await expect(page.locator('#tournamentConfigModal')).toBeVisible();
            await page.locator('#tournamentRoundsSelect').fill('2');
            await gateJxl(page);
            await page.locator('#tournamentConfigStart').click();
            await page.waitForFunction(() => window.__jxlWaiting >= 1); // a.jxl dealt into the first pair, held
            await grantFolder(electronApp, other.dir);
            await page.evaluate((folder) => {
                window.__load = window.mediaViewer.loadFolder(folder);
            }, other.dir);
            await page.waitForFunction((folder) => window.mediaViewer.baseFolderPath === folder, other.dir);
            await page.evaluate(() => window.__releaseJxl());
            await page.evaluate(() => window.__load);
            await page.waitForTimeout(500);
            await waitForIdle(page);
            const screen = await shown(page);
            expect(screen.visible).toBe(1);
            expect(['red-1x1.png', 'green-1x1.png']).toContain(screen.name);
            expect(screen.name).toBe(screen.listed);
        });

        test('member 2: Remove on an old toast while the next file loads moves nothing unseen', async () => {
            await open(['static.jxl'], {
                prepare: async (s) => {
                    await plantBrokenGood(s.dir);
                    // Named to sort after broken.png: it fails first, then Next lands on the JXL file.
                    await rename(join(s.dir, 'static.jxl'), join(s.dir, 'c.jxl'));
                    await s.addFile('d.png');
                    await s.addFile('e.png');
                },
            });
            await waitForFailedRender(page);
            const broken = await pathOf(page, 'broken.png');
            await gateJxl(page);
            await page.evaluate(() => window.mediaViewer.nextMedia());
            await page.waitForFunction(() => window.__jxlWaiting === 1);
            await page.evaluate((p) => window.mediaViewer._removeFailedFileByPath(p), broken);
            await page.evaluate(() => window.__releaseJxl());
            await page.waitForTimeout(500);
            await waitForIdle(page);
            const screen = await shown(page);
            expect(screen.name).toBe('c.jxl');
            await page.evaluate(() => window.mediaViewer.moveCurrentFile('like'));
            await waitForIdle(page);
            expect(await mediaIn(source.likeDir)).toEqual([screen.name]);
        });

        // PR #104 review round 1, #1: Tournament entry revoked the render in flight, and Cancel's render returned early
        // on its flags, so nothing was drawn and Like moved a file never shown.
        test('member 2: Cancel on Tournament entry during a JXL decode draws the file under the cursor', async () => {
            await open(['normal-320x240.png', 'static.jxl'], {
                prepare: async (s) => {
                    await rename(join(s.dir, 'normal-320x240.png'), join(s.dir, 'a.png'));
                    await rename(join(s.dir, 'static.jxl'), join(s.dir, 'b.jxl'));
                },
            });
            await page.waitForFunction(() => window.mediaViewer.currentMedia !== null);
            await waitForIdle(page);
            await gateJxl(page);
            await page.evaluate(() => window.mediaViewer.nextMedia()); // b.jxl, held at its decode
            await page.waitForFunction(() => window.__jxlWaiting === 1);
            await page.evaluate(() => window.mediaViewer.switchMode('tournament'));
            await expect(page.locator('#tournamentConfigModal')).toBeVisible();
            await page.locator('#tournamentConfigCancel').click();
            await page.evaluate(() => window.__releaseJxl());
            await page.waitForTimeout(500);
            await waitForIdle(page);
            const screen = await shown(page);
            expect(screen.visible).toBe(1);
            expect(screen.name).toBe(screen.listed);
            await page.evaluate(() => window.mediaViewer.moveCurrentFile('like'));
            await waitForIdle(page);
            expect(await mediaIn(source.likeDir)).toEqual([screen.name]);
        });

        // PR #104 review round 1, #3: the refusal showed its notice and then closed the toast it refused (spec § 3.2).
        test("member 2: the toast's Remove refused while a file loads keeps the toast for another click", async () => {
            await open(['static.jxl'], {
                prepare: async (s) => {
                    await plantBrokenGood(s.dir);
                    await rename(join(s.dir, 'static.jxl'), join(s.dir, 'c.jxl'));
                },
            });
            await waitForFailedRender(page);
            const toast = page.locator('.notification').filter({ hasText: 'broken.png' }).first();
            await gateJxl(page);
            await page.evaluate(() => window.mediaViewer.nextMedia());
            await page.waitForFunction(() => window.__jxlWaiting === 1);
            await toast.locator('.notification-action').click({ force: true });
            await expect(
                page.locator('.notification').filter({ hasText: 'Wait for the file to finish loading' })
            ).toBeVisible();
            await page.waitForTimeout(600); // past the 300 ms close animation
            await expect(toast).toBeVisible();
            await page.evaluate(() => window.__releaseJxl());
            await waitForIdle(page);
            await toast.locator('.notification-action').click({ force: true });
            await page.waitForFunction(() => !window.mediaViewer.mediaFiles.some((f) => f.name === 'broken.png'));
        });
    });

    test.describe('members 3 and 4: pair undo', () => {
        async function openCompare(names, prepare) {
            await open(names, { prepare });
            await page.waitForFunction(() => window.mediaViewer.currentMedia !== null);
            await waitForIdle(page);
            await page.evaluate(() => window.mediaViewer.switchMode('compare'));
            await page.waitForFunction(() => window.mediaViewer.isCompareMode);
            await waitForIdle(page);
        }

        test('member 3: a pair undo keeps the file that came back', async () => {
            await openCompare(['red-1x1.png', 'green-1x1.png', 'blue-1x1.png', 'normal-320x240.png']);
            const pair = await page.evaluate(() => {
                const mv = window.mediaViewer;
                return [mv.mediaFiles[mv.currentIndex].name, mv.mediaFiles[mv.currentIndex + 1].name];
            });
            await page.evaluate(() => window.mediaViewer.moveComparePair('left', 'like', 'dislike'));
            await waitForIdle(page);
            expect(await mediaIn(source.likeDir)).toEqual([pair[0]]);
            await rm(join(source.dislikeDir, pair[1]));
            await page.evaluate(() => window.mediaViewer.handleCancel());
            await waitForIdle(page);
            expect(await mediaIn(source.dir)).toContain(pair[0]);
            const after = await page.evaluate(() => ({
                listed: window.mediaViewer.mediaFiles.map((f) => f.name),
                history: window.mediaViewer.moveHistory.length,
            }));
            expect(after.listed).toContain(pair[0]);
            expect(after.history).toBe(1);
            await page.evaluate(() => window.mediaViewer.handleCancel());
            await waitForIdle(page);
            const listed = await page.evaluate(() => window.mediaViewer.mediaFiles.map((f) => f.name));
            expect(listed.filter((n) => n === pair[0])).toHaveLength(1);
        });

        // PR #104 review round 2, #3: the first file moved, the second failed, and the first stayed listed; the undo
        // then listed it twice.
        test('a pair whose second move fails drops the first from the list, and its undo lists it once', async () => {
            await openCompare(['red-1x1.png', 'green-1x1.png', 'blue-1x1.png', 'normal-320x240.png']);
            const pair = await page.evaluate(() => {
                const mv = window.mediaViewer;
                return [mv.mediaFiles[mv.currentIndex].name, mv.mediaFiles[mv.currentIndex + 1].name];
            });
            await rm(join(source.dir, pair[1])); // the second move fails
            await page.evaluate(() => window.mediaViewer.moveComparePair('left', 'like', 'dislike'));
            await waitForIdle(page);
            expect(await mediaIn(source.likeDir)).toEqual([pair[0]]);
            const listed = () => page.evaluate(() => window.mediaViewer.mediaFiles.map((f) => f.name));
            expect(await listed()).not.toContain(pair[0]);
            await page.evaluate(() => window.mediaViewer.handleCancel());
            await waitForIdle(page);
            expect((await listed()).filter((n) => n === pair[0])).toHaveLength(1);
        });

        // G4: a pair move that failed after the panes were torn down left both sides blank. A file another program
        // holds open is the real case: main's rename refuses it (EBUSY) and the file stays where it was.
        const readPair = () =>
            page.evaluate(() => {
                const mv = window.mediaViewer;
                return [mv.mediaFiles[mv.currentIndex].name, mv.mediaFiles[mv.currentIndex + 1].name];
            });
        const onScreen = () =>
            page.evaluate(() => {
                const mv = window.mediaViewer;
                return {
                    names: [mv.compareLeftFile?.name ?? null, mv.compareRightFile?.name ?? null],
                    drawn: Boolean(mv.leftMedia?.isConnected && mv.rightMedia?.isConnected),
                };
            });

        test('a pair whose first move fails is drawn again', async () => {
            await openCompare(['red-1x1.png', 'green-1x1.png', 'blue-1x1.png', 'normal-320x240.png']);
            const pair = await readPair();
            await refuseInMainOnce(electronApp, 'rename', pair[0], 'EBUSY');
            await page.evaluate(() => window.mediaViewer.moveComparePair('left', 'like', 'dislike'));
            await waitForIdle(page);
            expect(await electronApp.evaluate(() => global.__mvRefused)).toBe(1); // the stub fired
            expect(await onScreen()).toEqual({ names: pair, drawn: true });
            expect(await mediaIn(source.likeDir)).toEqual([]);
            expect(await mediaIn(source.dislikeDir)).toEqual([]);
            expect(await page.evaluate(() => window.mediaViewer.moveHistory.length)).toBe(0);
            await expect(page.locator('.notification').filter({ hasText: 'Failed to move files' })).toBeVisible();
        });

        test('a pair whose second move fails keeps the other file on screen', async () => {
            await openCompare(['red-1x1.png', 'green-1x1.png', 'blue-1x1.png', 'normal-320x240.png']);
            const pair = await readPair();
            await refuseInMainOnce(electronApp, 'rename', pair[1], 'EBUSY');
            await page.evaluate(() => window.mediaViewer.moveComparePair('left', 'like', 'dislike'));
            await waitForIdle(page);
            expect(await electronApp.evaluate(() => global.__mvRefused)).toBe(1);
            expect(await mediaIn(source.likeDir)).toEqual([pair[0]]);
            // The special-move rule: the list is pair[1] and the two files after it, so the cursor is 0.
            const screen = await onScreen();
            expect(screen.drawn).toBe(true);
            expect(screen.names[0]).toBe(pair[1]);
        });

        // Review Focus 2: a refusal before the teardown leaves the panes up; nothing needs drawing again.
        test('a pair move whose folder cannot be created keeps the pair up', async () => {
            await openCompare(['red-1x1.png', 'green-1x1.png', 'blue-1x1.png', 'normal-320x240.png']);
            const pair = await readPair();
            await rm(source.dislikeDir, { recursive: true }); // checkFolderExists → false, so the move creates it
            await refuseInMainOnce(electronApp, 'mkdir', 'disliked', 'EPERM');
            await page.evaluate(() => window.mediaViewer.moveComparePair('left', 'like', 'dislike'));
            await waitForIdle(page);
            expect(await electronApp.evaluate(() => global.__mvRefused)).toBe(1);
            expect(await onScreen()).toEqual({ names: pair, drawn: true });
            const left = await mediaIn(source.dir);
            expect(left).toContain(pair[0]);
            expect(left).toContain(pair[1]);
        });

        // G4: a file skipped at the last pair used to send the cursor to the wrap (a|b), so its partner waited a lap.
        const openLastPair = async (extra) => {
            await openCompare([], async (s) => {
                for (const n of ['a', 'b', 'c', 'd', 'e']) {
                    await s.addFile(`${n}.png`);
                }
                await extra(s);
            });
            await page.evaluate(async () => {
                const mv = window.mediaViewer;
                mv.currentIndex = 4;
                await mv.showMedia();
            });
            await waitForIdle(page);
        };
        const pairOnScreen = () =>
            page.evaluate(() => [window.mediaViewer.compareLeftFile?.name, window.mediaViewer.compareRightFile?.name]);

        test('a missing file at the last pair keeps its partner on screen', async () => {
            await openLastPair((s) => s.addFile('f.png'));
            expect(await pairOnScreen()).toEqual(['e.png', 'f.png']);
            await rm(join(source.dir, 'f.png'));
            await page.evaluate(() => window.mediaViewer.showMedia());
            await waitForIdle(page);
            expect(await pairOnScreen()).toEqual(['d.png', 'e.png']);
        });

        // Review Focus 4: the JXL skip sites, which the missing-file case does not reach.
        test('an undecodable JXL at the last pair keeps its partner on screen', async () => {
            await openLastPair((s) => writeFile(join(s.dir, 'f.jxl'), 'not a jxl'));
            expect(await pairOnScreen()).toEqual(['d.png', 'e.png']);
        });

        test('member 4: a single-mode undo never pairs a special move with a rating', async () => {
            await openCompare([], async (s) => {
                for (const n of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
                    await s.addFile(`${n}.png`);
                }
            });
            await page.evaluate(async () => {
                const mv = window.mediaViewer;
                mv.currentIndex = 2;
                await mv.showMedia();
            });
            await waitForIdle(page);
            await page.evaluate(() => window.mediaViewer.moveComparePair('left', 'like', 'dislike')); // c | d
            await waitForIdle(page);
            expect(await mediaIn(source.dislikeDir)).toEqual(['d.png']);
            const left = await page.evaluate(() => window.mediaViewer.mediaFiles[window.mediaViewer.currentIndex].name);
            expect(left).toBe('e.png');
            await page.evaluate(() => window.mediaViewer.moveToSpecialFolder('left'));
            await waitForIdle(page);
            expect(await mediaIn(source.specialDir)).toEqual(['e.png']);
            await page.evaluate(() => window.mediaViewer.switchMode('single'));
            await waitForIdle(page);
            await page.evaluate(() => window.mediaViewer.handleCancel());
            await waitForIdle(page);
            expect(await mediaIn(source.dir)).toContain('e.png');
            expect(await mediaIn(source.dislikeDir)).toEqual(['d.png']);
        });
    });

    test.describe('member 5: a batch undo puts each file beside its neighbour', () => {
        const ORDER = ['a.png', 'b.png', 'c.png', 'd.png', 'e.png'];

        test('member 5: the batch undo after a toast Remove keeps the order', async () => {
            await open([], {
                prepare: async (s) => {
                    for (const n of ORDER) {
                        await s.addFile(n);
                    }
                },
            });
            await page.waitForFunction(() => window.mediaViewer.currentMedia !== null);
            await waitForIdle(page);
            // The AI order, through the production entry point (like-or-skip.test.js's enterAiOrder).
            await page.evaluate((names) => {
                const scores = Object.fromEntries(names.map((n, i) => [n, 1 - i / names.length]));
                window.mediaViewer.applyPredictionSortResult({ sortedFilenames: names, scores });
            }, ORDER);
            await page.waitForFunction(() => window.mediaViewer.currentMedia !== null);
            await waitForIdle(page);
            // Skip b and d (a stays unjudged): put the cursor on each, then Next.
            for (const at of [1, 3]) {
                await page.evaluate(async (i) => {
                    const mv = window.mediaViewer;
                    mv.currentIndex = i;
                    await mv.showMedia();
                }, at);
                await waitForIdle(page);
                await page.keyboard.press('s');
                await waitForIdle(page);
            }
            await page.keyboard.press('f');
            await expect(page.locator('.bulk-dislike-modal')).toBeVisible();
            await page.keyboard.press('Enter');
            await expect(page.locator('.bulk-dislike-modal')).toHaveCount(0);
            await waitForIdle(page);
            expect((await mediaIn(source.dislikeDir)).sort()).toEqual(['b.png', 'd.png']);
            // A removal with no history entry, of a file before the batch's files.
            const a = await pathOf(page, 'a.png');
            await page.evaluate((p) => window.mediaViewer._removeFailedFileByPath(p), a);
            await waitForIdle(page);
            await page.keyboard.press('Control+a');
            await page.waitForFunction(() => window.mediaViewer.mediaFiles.length === 4);
            await waitForIdle(page);
            expect(await page.evaluate(() => window.mediaViewer.mediaFiles.map((f) => f.name))).toEqual(ORDER.slice(1));
        });
    });

    test.describe('member 6: a pick pending at a folder switch reaches disk', () => {
        test('member 6: a pick just before a direct folder switch reaches disk', async () => {
            other = await createTempFixtureDir(['red-1x1.png', 'green-1x1.png']);
            await open(['red-1x1.png', 'green-1x1.png', 'blue-1x1.png', 'normal-320x240.png']);
            await page.waitForFunction(() => window.mediaViewer.currentMedia !== null);
            await waitForIdle(page);
            await page.evaluate(() => window.mediaViewer.switchMode('tournament'));
            await expect(page.locator('#tournamentConfigModal')).toBeVisible();
            await page.locator('#tournamentRoundsSelect').fill('2');
            await page.locator('#tournamentConfigStart').click();
            await page.waitForFunction(
                () => window.mediaViewer.isTournamentMode && window.mediaViewer.tournament.engine
            );
            await page.waitForFunction(
                () => !window.mediaViewer._tournamentRenderLoop && !window.mediaViewer.isLoading
            );
            await page.evaluate(() => document.activeElement && document.activeElement.blur());
            const stateFile = join(source.dir, '.tournament_state.json');
            await expect
                .poll(async () => JSON.parse(await readFile(stateFile, 'utf-8').catch(() => 'null'))?.gamesPlayed)
                .toBe(0);
            await grantFolder(electronApp, other.dir);
            await page.keyboard.press('q');
            await page.waitForFunction(() => window.mediaViewer.tournament.engine?.history.length === 1);
            await page.evaluate((folder) => {
                window.mediaViewer.loadFolder(folder);
            }, other.dir);
            await page.waitForTimeout(1500);
            expect(await page.evaluate(() => window.mediaViewer.baseFolderPath)).toBe(other.dir);
            expect(JSON.parse(await readFile(stateFile, 'utf-8')).gamesPlayed).toBe(1);
        });

        // PR #104 review round 3, held back: since round 2 the renderer keeps one write chain per folder spelling, so
        // one folder opened under two spellings can send overlapping writes. They shared one fixed temp file in main.
        // The second write names the folder with its drive letter's case swapped (round 4, #5): main's writer orders
        // writes by the target's text, so the two run at once, as two spellings would.
        test('two overlapping saved-state writes to one folder both land, whole', async () => {
            await open(['red-1x1.png']);
            const swapped = source.dir.replace(/^[A-Za-z]/, (c) =>
                c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()
            );
            const results = await page.evaluate(
                async ([folder, spelling]) => {
                    const state = (n) => ({ version: 2, n, pad: 'x'.repeat(4_000_000) });
                    return Promise.all([
                        window.electronAPI.writeTournamentState(folder, state(1)),
                        window.electronAPI.writeTournamentState(spelling, state(2)),
                    ]);
                },
                [source.dir, swapped]
            );
            expect(results.map((r) => r.success)).toEqual([true, true]);
            const saved = JSON.parse(await readFile(join(source.dir, '.tournament_state.json'), 'utf-8'));
            expect([1, 2]).toContain(saved.n);
            expect((await readdir(source.dir)).filter((n) => n.endsWith('.tmp'))).toEqual([]);
        });

        // PR #104 review round 4, #1: a write that had to go in place (the file held open) and was cut short leaves
        // the file torn, and the writer's tmp is the last whole copy. The read now falls back to it.
        test("a torn saved-state file is read from the writer's last whole copy", async () => {
            await open(['red-1x1.png']);
            await writeFile(join(source.dir, '.tournament_state.json'), '{"version": 2, "n": 1, "pad": "xx');
            await writeFile(
                join(source.dir, '.tournament_state.json.0123456789ab.tmp'),
                JSON.stringify({ version: 2, n: 7 })
            );
            const result = await page.evaluate((folder) => window.electronAPI.readTournamentState(folder), source.dir);
            expect(result).toMatchObject({ success: true, state: { n: 7 }, recovered: true });
        });

        // The owner's ruling after review round 5: entry refuses on a read error, so main says when a file is corrupt
        // with no whole copy, the one failure that still starts fresh.
        test('a torn saved-state file with no whole copy is reported corrupt', async () => {
            await open(['red-1x1.png']);
            await writeFile(join(source.dir, '.tournament_state.json'), '{"version": 2, "n": 1, "pad": "xx');
            const result = await page.evaluate((folder) => window.electronAPI.readTournamentState(folder), source.dir);
            expect(result).toMatchObject({ success: false, corrupt: true });
        });
    });
});
