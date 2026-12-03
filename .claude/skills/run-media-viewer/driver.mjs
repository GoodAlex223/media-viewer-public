// Drives the real media_viewer app for agents (Windows): launches it as `npm start` does (the project
// directory, so it runs as "media_viewer") on a throwaway profile, then runs one command per stdin line.
// Only the OS folder dialog is replaced: main's own handler still grants what it returns. See SKILL.md.
import { _electron as electron } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const REAL_PROFILE = path.join(process.env.APPDATA ?? '', 'media_viewer');
const SHOT_DIR = process.env.SHOT_DIR || path.join(os.tmpdir(), 'mv-shots');
const IDLE =
    '!window.mediaViewer.isLoading && !window.mediaViewer.mediaNavigationInProgress && ' +
    '!window.mediaViewer._fileOpInFlight && !window.mediaViewer._folderLoadInFlight';
const EVAL_TIMEOUT_MS = 30_000;
const CLOSE_TIMEOUT_MS = 30_000;
// The settings a copied profile carries that name the user's real folders (global localStorage keys). A rating, a
// special move or an AI sort on the fixtures would move files into, or write caches in, those folders.
const REAL_FOLDER_CLEARS = ['#likeFolderClear', '#dislikeFolderClear', '#specialFolderClear'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// ASCII-only fold, for a refusal check only (an over-broad match refuses more, never less).
const fold = (p) => p.replace(/[A-Z]/g, (c) => c.toLowerCase());

/** The path as this machine spells it: the native realpath of its deepest existing ancestor, the rest appended. An
 * 8.3 short name or a \\?\ prefix gives the same answer as the long form. */
export function canonicalPath(p) {
    const abs = path.resolve(p);
    try {
        return fs.realpathSync.native(abs);
    } catch {
        const parent = path.dirname(abs);
        return parent === abs ? abs : path.join(canonicalPath(parent), path.basename(abs));
    }
}

export const isRealProfile = (p) => fold(canonicalPath(p)) === fold(canonicalPath(REAL_PROFILE));

/** `{fixtures}` as a forward-slash path: valid in a folder argument and inside a JS string alike. */
export const expandFixtures = (line, fixturesDir) => line.replaceAll('{fixtures}', fixturesDir.replaceAll('\\', '/'));

export function parseArgs(argv) {
    const opts = { profile: null, copyReal: false, keep: false };
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--profile') {
            const dir = argv[++i];
            if (!dir || dir.startsWith('--')) {
                throw new Error('--profile needs a folder');
            }
            opts.profile = dir;
        } else if (argv[i] === '--copy-real-profile') {
            opts.copyReal = true;
        } else if (argv[i] === '--keep-profile') {
            opts.keep = true;
        } else {
            throw new Error(`unknown option ${argv[i]} (use --profile <dir>, --copy-real-profile, --keep-profile)`);
        }
    }
    if (opts.profile && opts.copyReal) {
        throw new Error(
            '--profile and --copy-real-profile do not combine: the copy always goes to a fresh temp folder'
        );
    }
    return opts;
}

// A fresh temp profile by default; a copy of the real one on request; never the real one itself.
function prepareProfile(opts) {
    if (opts.profile) {
        if (isRealProfile(opts.profile)) {
            throw new Error('refusing to run on the real profile; use --copy-real-profile');
        }
        fs.mkdirSync(opts.profile, { recursive: true });
        return { dir: path.resolve(opts.profile), owned: false };
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mv-run-profile-'));
    if (opts.copyReal) {
        fs.cpSync(REAL_PROFILE, dir, { recursive: true });
    }
    return { dir, owned: true };
}

// Synthetic folders: source (10 images, a seeded .bulk_rated.json: s01, s02 good, s03 bad), like (4), dislike (4).
// `root` is this run's own temp folder.
async function makeFixtures(root) {
    const { default: sharp } = await import('sharp');
    const image = (seed, rgb) => {
        const w = 320;
        const h = 240;
        const buf = Buffer.alloc(w * h * 3);
        let s = seed;
        const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 3;
                const ring = Math.sin(Math.hypot(x / w, y / h) * (10 + seed)) * 50;
                const n = (rnd() - 0.5) * 60;
                buf[i] = Math.max(0, Math.min(255, rgb[0] + ring + n));
                buf[i + 1] = Math.max(0, Math.min(255, rgb[1] - ring + n));
                buf[i + 2] = Math.max(0, Math.min(255, rgb[2] + n));
            }
        }
        return sharp(buf, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 90 });
    };
    const warm = [200, 120, 60];
    const cool = [60, 120, 200];
    for (const d of ['source', 'like', 'dislike']) {
        fs.rmSync(path.join(root, d), { recursive: true, force: true });
        fs.mkdirSync(path.join(root, d), { recursive: true });
    }
    for (let i = 1; i <= 10; i++) {
        await image(i, i % 2 ? warm : cool).toFile(path.join(root, 'source', `s${String(i).padStart(2, '0')}.jpg`));
    }
    for (let i = 1; i <= 4; i++) {
        await image(100 + i, warm).toFile(path.join(root, 'like', `l${i}.jpg`));
        await image(200 + i, cool).toFile(path.join(root, 'dislike', `d${i}.jpg`));
    }
    const rated = { version: 1, good: ['s01.jpg', 's02.jpg'], bad: ['s03.jpg'] };
    fs.writeFileSync(path.join(root, 'source', '.bulk_rated.json'), JSON.stringify(rated, null, 2));
}

/** `promise`, or a rejection after `ms`: a renderer stuck in a loop never answers, and the driver must not wait with
 * it. Every call into the page goes through this: evaluations and key presses alike. */
export async function bounded(promise, ms, what) {
    let timer;
    const timeout = new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${what}: no answer from the page within ${ms} ms (busy?)`)), ms);
    });
    promise.catch(() => {});
    try {
        return await Promise.race([promise, timeout]);
    } finally {
        clearTimeout(timer);
    }
}

const evaluate = (page, fn, arg, ms = EVAL_TIMEOUT_MS) => bounded(page.evaluate(fn, arg), ms, 'evaluate');

// Polls a string expression with page.evaluate. page.waitForFunction cannot take a string here: it builds a
// function inside the page, which the app's CSP (no 'unsafe-eval') refuses; evaluate goes through CDP.
async function poll(page, expr, ms) {
    const deadline = Date.now() + ms;
    let last;
    for (;;) {
        try {
            // At least 250 ms per try, so a try near the deadline reports the page's answer, not a timeout of its own.
            if (await evaluate(page, expr, undefined, Math.max(250, deadline - Date.now()))) {
                return;
            }
            last = 'still false';
        } catch (e) {
            last = e.message.split('\n')[0];
        }
        if (Date.now() >= deadline) {
            throw new Error(`timed out after ${ms} ms (${last}): ${expr}`);
        }
        await sleep(100);
    }
}

// Launches the app and returns its state. The console listeners attach at the first window, so the constructor's own
// errors are caught. If anything after the launch fails, the app is killed before the error goes on.
async function launch(profileDir, consoleLines) {
    const env = Object.fromEntries(
        Object.entries(process.env).filter(([n]) => !/^MV_/i.test(n) && n.toUpperCase() !== 'ELECTRON_RUN_AS_NODE')
    );
    env.MV_USER_DATA_DIR = profileDir;
    // The E2E wrapper works around playwright#39008 (Electron rejects --remote-debugging-port=0).
    const app = await electron.launch({
        executablePath: path.join(REPO, 'tests', 'e2e', 'helpers', 'electron-wrapper.cmd'),
        args: [REPO],
        cwd: REPO,
        env,
        timeout: 60_000,
    });
    const state = { app, page: null, closed: false, closedPromise: null };
    // The app can end on its own (Restart, a crash, a script's window.close()): every command checks this.
    state.closedPromise = new Promise((resolve) =>
        app.once('close', () => {
            state.closed = true;
            resolve();
        })
    );
    try {
        const page = await app.firstWindow();
        page.on('console', (m) => {
            if (m.type() === 'error' || m.type() === 'warning') {
                consoleLines.push(`${m.type()}: ${m.text()}`.slice(0, 400));
            }
        });
        page.on('pageerror', (e) => consoleLines.push(`pageerror: ${e.message.trim()}`.slice(0, 400)));
        await page.waitForFunction(() => typeof window.mediaViewer !== 'undefined', null, { timeout: 30_000 });
        await app.evaluate(({ dialog }) => {
            global.__driverDialogQueue = [];
            dialog.showOpenDialog = async () => {
                const next = global.__driverDialogQueue.shift();
                return next ? { canceled: false, filePaths: [next] } : { canceled: true, filePaths: [] };
            };
        });
        state.page = page;
        return state;
    } catch (e) {
        killApp(state);
        throw e;
    }
}

// The fallback when the app does not close: the whole process tree, never a throw (it may be gone already).
function killApp(state) {
    if (state.closed) {
        return;
    }
    try {
        const pid = state.app.process()?.pid;
        if (pid) {
            execFileSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore' });
        }
    } catch {
        // already gone
    }
    state.closed = true;
}

// Close the way the window's X does: main's window close, which runs the renderer's close flow first. An unfinished
// tournament answers with its leave prompt, which waits for a choice; the driver takes Save & leave, so the close
// flow's saves still run.
async function closeLikeUser(state) {
    if (state.closed) {
        return { winner: 'already closed', ms: 0, answered: false };
    }
    const t0 = Date.now();
    let answered = false;
    await state.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close()).catch(() => {});
    const answerLeavePrompt = (async () => {
        const until = Date.now() + 3000;
        while (!state.closed && Date.now() < until) {
            const clicked = await evaluate(
                state.page,
                () => {
                    const modal = document.getElementById('tournamentResumeModal');
                    const title = document.getElementById('tournamentResumeTitle');
                    if (modal?.style.display === 'flex' && title?.textContent === 'Leave tournament?') {
                        document.getElementById('tournamentResumeAccept')?.click();
                        return true;
                    }
                    return false;
                },
                undefined,
                1000
            ).catch(() => false);
            if (clicked) {
                answered = true;
                return;
            }
            await sleep(100);
        }
    })();
    let timer;
    const winner = await Promise.race([
        state.closedPromise.then(() => 'closed'),
        new Promise((resolve) => (timer = setTimeout(() => resolve('timeout'), CLOSE_TIMEOUT_MS))),
    ]);
    clearTimeout(timer);
    await answerLeavePrompt;
    if (winner === 'timeout') {
        killApp(state);
    }
    return { winner, ms: Date.now() - t0, answered };
}

function newestSessionLog(logsDir) {
    if (!fs.existsSync(logsDir)) {
        return null;
    }
    const logs = fs.readdirSync(logsDir).filter((n) => /^media-viewer-\d/.test(n));
    return logs.length ? path.join(logsDir, logs.sort().pop()) : null;
}

function removeTemp(dir, what) {
    try {
        fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) {
        console.log(`could not remove the ${what} (${e.code || e.message}): ${dir}`);
    }
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    const profile = prepareProfile(opts);
    const fixturesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mv-run-fixtures-'));
    const logsDir = path.join(profile.dir, 'logs');
    const perfPath = path.join(logsDir, 'media-viewer-perf.log');
    const perfStart = fs.existsSync(perfPath) ? fs.readFileSync(perfPath, 'utf8').split('\n').length - 1 : 0;
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    console.log(`profile: ${profile.dir}${opts.copyReal ? ' (copy of the real profile)' : ''}`);
    let failures = 0;
    let state = null;
    const consoleLines = [];

    try {
        state = await launch(profile.dir, consoleLines);
        const page = state.page;
        console.log('launched');
        if (opts.copyReal) {
            // The copy keeps the real folder settings: clear them through the app's own Clear buttons, and the recent
            // list as the E2E helper does, before any command can rate into them.
            await evaluate(
                page,
                (sels) => {
                    for (const s of sels) {
                        document.querySelector(s)?.click();
                    }
                    localStorage.removeItem('recentFolders');
                    window.mediaViewer.recentFolders = [];
                    window.mediaViewer.renderRecentFolders?.();
                },
                REAL_FOLDER_CLEARS
            );
            const left = await evaluate(page, () => {
                const mv = window.mediaViewer;
                return [mv.customLikeFolder, mv.customDislikeFolder, mv.customSpecialFolder, mv.recentFolders.length];
            });
            if (left.some(Boolean)) {
                throw new Error(`the copied profile still names real folders (${JSON.stringify(left)}); stopping`);
            }
            console.log('copied profile: its like, dislike, special and recent folders are cleared (they are real)');
        }

        const needApp = () => {
            if (state.closed) {
                throw new Error('the app has closed');
            }
        };
        const timeoutAndRest = (arg, fallback) => {
            const m = /^(\d+)\s+([\s\S]+)$/.exec(arg);
            return m ? [Number(m[1]), m[2]] : [fallback, arg];
        };

        // eval, expect and wait run the operator's own expressions in the app's page, on purpose: this is a test
        // driver, and its input is the agent's script, never content from the app or a folder.
        const COMMANDS = {
            async ss(name) {
                needApp();
                const file = path.join(SHOT_DIR, `${name || `ss-${Date.now()}`}.png`);
                await page.screenshot({ path: file, timeout: EVAL_TIMEOUT_MS });
                console.log('screenshot:', file);
            },
            async click(sel) {
                needApp();
                // A DOM click, not a coordinate click: the media overlay intercepts pointer events. A hidden element
                // still runs its handler (the Settings controls rely on that); a disabled one would do nothing.
                const r = await evaluate(
                    page,
                    (s) => {
                        const el = document.querySelector(s);
                        if (!el) {
                            return 'NOT_FOUND';
                        }
                        if (el.disabled) {
                            return 'DISABLED';
                        }
                        el.click();
                        return 'OK';
                    },
                    sel
                );
                if (r !== 'OK') {
                    throw new Error(`click ${sel}: ${r}`);
                }
            },
            async key(k) {
                needApp();
                await bounded(page.keyboard.press(k), EVAL_TIMEOUT_MS, `key ${k}`);
            },
            async eval(expr) {
                needApp();
                console.log(JSON.stringify(await evaluate(page, expr)));
            },
            async expect(expr) {
                needApp();
                const value = await evaluate(page, expr);
                if (value) {
                    console.log(`PASS  ${expr}`);
                } else {
                    failures += 1;
                    console.log(`FAIL  ${expr}  -> ${JSON.stringify(value)}`);
                }
            },
            async wait(arg) {
                needApp();
                const [ms, expr] = timeoutAndRest(arg, 30_000);
                await poll(page, expr, ms);
            },
            async idle(arg) {
                needApp();
                await poll(page, IDLE, Number(arg) || 30_000);
            },
            async text(sel) {
                needApp();
                console.log(await evaluate(page, (s) => document.querySelector(s)?.innerText ?? '(not found)', sel));
            },
            async dialog(folder) {
                needApp();
                await state.app.evaluate((_e, p) => global.__driverDialogQueue.push(p), path.resolve(folder));
            },
            // The queue is emptied first, and the folder that loaded is checked: a stale pick or a refused load would
            // otherwise leave another folder on screen with no error.
            async open(folder) {
                needApp();
                const want = path.resolve(folder);
                await state.app.evaluate((_e, p) => {
                    global.__driverDialogQueue.length = 0;
                    global.__driverDialogQueue.push(p);
                }, want);
                await evaluate(page, () => window.mediaViewer.openFolderDialog(), undefined, 60_000);
                await poll(page, IDLE, 60_000);
                const got = await evaluate(page, () => window.mediaViewer.baseFolderPath);
                if (!got || fold(canonicalPath(got)) !== fold(canonicalPath(want))) {
                    throw new Error(`open: the app shows ${got || 'no folder'}, not ${want} (a refused load?)`);
                }
                console.log('mediaFiles:', await evaluate(page, () => window.mediaViewer.mediaFiles.length));
            },
            async fixtures() {
                await makeFixtures(fixturesDir);
                console.log('fixtures:', fixturesDir, '(source, like, dislike)');
            },
            async sleep(ms) {
                await sleep(Number(ms) || 1000);
            },
            console() {
                console.log(`console errors/warnings: ${consoleLines.length}`);
                consoleLines.splice(0).forEach((l) => console.log('  ' + l));
            },
            logs(n) {
                const session = newestSessionLog(logsDir);
                const lines = session ? fs.readFileSync(session, 'utf8').trimEnd().split('\n') : [];
                console.log(`session log ${session ?? '(none)'}:`);
                lines.slice(-(Number(n) || 20)).forEach((l) => console.log('  ' + l));
                const perf = fs.existsSync(perfPath)
                    ? fs.readFileSync(perfPath, 'utf8').split('\n').slice(perfStart)
                    : [];
                console.log('perf log, this run:');
                perf.filter(Boolean).forEach((l) => console.log('  ' + l));
            },
            async close() {
                const r = await closeLikeUser(state);
                const note = r.answered ? ' (answered the tournament leave prompt with Save & leave)' : '';
                console.log(`close: ${r.winner} after ${r.ms} ms${note}`);
                if (r.winner === 'timeout') {
                    failures += 1;
                }
            },
            help() {
                console.log('commands:', Object.keys(COMMANDS).join(', '));
            },
        };

        // One line at a time, each awaited: a pipe or a heredoc runs as a script.
        const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
        for await (const raw of rl) {
            const line = expandFixtures(raw.trim(), fixturesDir);
            if (!line || line.startsWith('#')) {
                continue;
            }
            console.log(`> ${line}`);
            const [cmd] = line.split(/\s+/);
            const fn = COMMANDS[cmd];
            if (!fn) {
                failures += 1;
                console.log(`ERROR: unknown command ${cmd}; try help`);
                continue;
            }
            try {
                await fn(line.slice(cmd.length).trim());
            } catch (e) {
                failures += 1;
                console.log(`ERROR: ${e.message.split('\n')[0]}`);
            }
        }
        if (!state.closed) {
            await COMMANDS.close();
        }
    } catch (e) {
        failures += 1;
        console.log(`ERROR: ${e.message.split('\n')[0]}`);
    } finally {
        if (state) {
            killApp(state);
        }
        if (opts.keep) {
            console.log(`kept: ${profile.dir} and ${fixturesDir}`);
        } else {
            removeTemp(fixturesDir, 'fixtures folder');
            if (profile.owned) {
                removeTemp(profile.dir, 'temp profile');
            } else {
                console.log(`profile kept: ${profile.dir}`);
            }
        }
        console.log(failures ? `done: ${failures} failed` : 'done: all passed');
        process.exitCode = failures ? 1 : 0;
    }
}

/** Whether this module was started as the script (`node driver.mjs`), not imported by a test. */
export function runsAsScript(argv1, moduleUrl) {
    if (!argv1) {
        return false;
    }
    // Real paths on both sides: run through a junction, the path as typed is not the module's own, and a plain
    // comparison made the driver do nothing and exit 0 (PR #101 review round 2 #2).
    try {
        const typed = fs.realpathSync.native(path.resolve(argv1));
        return fold(typed) === fold(fs.realpathSync.native(fileURLToPath(moduleUrl)));
    } catch {
        return false;
    }
}

// Run as a script only: the tests import the pure helpers above.
if (runsAsScript(process.argv[1], import.meta.url)) {
    main().catch((e) => {
        console.error('driver failed:', e.message);
        process.exitCode = 1;
    });
}
