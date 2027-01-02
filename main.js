const { app, BrowserWindow, ipcMain, dialog, Menu, protocol, session } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const fsSync = require('fs'); // createReadStream/createWriteStream for streaming the feature cache
const { execFile } = require('child_process');
const { promisify } = require('util');
const logger = require('./logger');
logger.installCrashLogging();
const { appMenuTemplate } = require('./app-menu');
const { isMediaFile, getMimeType } = require('./media-formats');
const { packFeatureChunk } = require('./feature-cache-transport');
const {
    createFeatureCacheLedger,
    validateWriteHeader,
    classifyReadError,
    withReadRetries,
    readFeatureCacheFile,
    openWriteStream,
    writeWithBackpressure,
    endWriteStream,
    listMediaFiles,
    listMediaEntries,
    cacheFileExists,
    featureCacheKey,
    checkClose,
} = require('./feature-cache-ledger');
const { createGrantStore, createTempDirRegistry, isInsideDir, createMediaReadRule } = require('./path-grants');
const { createIpcGuard, externalToolPath, tierAssignmentsKind, tierDirMatches } = require('./ipc-guard');
const { createAppProtocol, isBlockedEgress, APP_SCHEME, APP_HOST } = require('./app-protocol');
const { migrateStorage } = require('./storage-migration');
const { readClipImage } = require('./clip-image');
const { createAtomicWriter, readBounded, readRecoveryCopy } = require('./atomic-write');
const { createModuleRegistry } = require('./main/module-registry');
const { createFolderFiles } = require('./main/folder-files');
const { registerModuleIpc } = require('./main/module-ipc');
const { readWindowMode } = require('./main/window-mode');

// G2: an E2E launch's window is hidden and unthrottled (main/window-mode.js); unset, as under `npm start`, it is
// today's visible window.
const WINDOW_MODE = readWindowMode(process.env);
// A Chromium switch, so it must be set before the app is ready.
if (!WINDOW_MODE.limitFrameRate) {
    app.commandLine.appendSwitch('disable-frame-rate-limit');
}
// Electron's error box for an uncaught throw is a window of its own: recorded and logged instead, and closeApp() fails
// the test on it (main/window-mode.js).
if (!WINDOW_MODE.showErrorBox) {
    global.__mvHiddenErrorBoxes = [];
    dialog.showErrorBox = (title, content) => {
        global.__mvHiddenErrorBoxes.push(String(title));
        console.error(`Error box not shown (hidden test window): ${title}\n${content}`);
    };
}

// Per-folder cache files the renderer may read and write by NAME (G1): main joins the file
// name, so the renderer never names a file path for these channels.
const FOLDER_CACHE_FILES = Object.freeze({
    hash: '.hash_cache.json',
    sort: '.sort_cache.json',
    feature: '.feature_cache.json',
});

// The most main reads of a .bulk_rated.json, or of one of its recovery copies. Far above any real one (it holds only
// file names, as .sort_cache.json does, which has the same cap): a file over it cannot be read by the app at all.
const BULK_RATED_MAX_BYTES = 64 * 1024 * 1024;

// The app is served from its own scheme (G1 I1), so the page can load only what app-protocol.js
// allows: the app's own files and media from granted folders. The one page this app shows is
// loaded, trusted by the IPC guard and allowed by the navigation lock from this constant (final
// review I1: one expression for the page we load and the page we trust). APP_ROOT is Node's JS
// realpath, the same one app-protocol.js compares each file against.
const APP_ROOT = fsSync.realpathSync(__dirname);
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const INDEX_URL = `${APP_ORIGIN}/index.html`;
const MIGRATE_URL = `${APP_ORIGIN}/migrate.html`;

// The page's Content-Security-Policy, sent as a response header on every app file (G1 I1, spec
// D8), so it also governs each worker, which takes its policy from its own script's response.
// 'wasm-unsafe-eval' and inline styles are needed (measured by the E2E walk, G1 § 6.1);
// frame-ancestors works only as a header.
const APP_CSP = [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    "worker-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
].join('; ');

// Must run before 'ready'. Not bypassCSP, corsEnabled or allowServiceWorkers.
protocol.registerSchemesAsPrivileged([
    {
        scheme: APP_SCHEME,
        privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
    },
]);

// Run on another profile folder (G1 I1, user ruling 2026-10-18). A manual session before the merge
// runs on a COPY of the real profile, so the one-time settings copy (storage-migration.js) happens
// there. The real profile then migrates at its first launch after the merge, with the settings it
// has then, not a copy that went stale while older builds kept writing the old store. Set before
// 'ready', so Chromium's storage follows it too.
if (process.env.MV_USER_DATA_DIR) {
    app.setPath('userData', process.env.MV_USER_DATA_DIR);
}

// Streaming JSON reader for the feature cache (parse a 250MB+ file with a tiny memory
// footprint instead of fs.readFile + JSON.parse, which peaks past ~1GB and kills the process).
const { parser: jsonParser } = require('stream-json');
const { pick: jsonPick } = require('stream-json/filters/Pick');
const { streamObject: jsonStreamObject } = require('stream-json/streamers/StreamObject');

// ffprobe for video metadata extraction
let ffprobePath;
try {
    ffprobePath = require('ffprobe-static').path;
    console.log('ffprobe loaded from:', ffprobePath);
} catch (e) {
    console.warn('ffprobe-static not available:', e.message);
    ffprobePath = null;
}

// ffmpeg for video keyframe extraction
let ffmpegPath;
try {
    ffmpegPath = require('ffmpeg-static');
    console.log('ffmpeg loaded from:', ffmpegPath);
} catch (e) {
    console.warn('ffmpeg-static not available:', e.message);
    ffmpegPath = null;
}

const execFileAsync = promisify(execFile);

// Every ffmpeg/ffprobe run is pinned to the file protocol (G1): a media file is opened by path,
// and nothing it references (a playlist entry, a concat list) may reach the network or another
// protocol. Measured on the bundled builds: real files, keyframe extraction and Windows drive
// paths are unaffected. tests/main-hardening.test.js pins that no call bypasses this wrapper.
function runMediaTool(toolPath, args, options) {
    // The containers of the listed videos (.mp4, .mov, .webm), by what the file holds: a playlist named like a video could
    // otherwise point the tool at files outside the folder (AI Pro hub, B51).
    const limits = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp4,matroska,webm'];
    return execFileAsync(toolPath, [...limits, ...args], options);
}

// CLIP model for semantic embedding extraction (lazy-loaded)
let clipProcessor = null;
let clipVisionModel = null;
let clipModelLoading = false;
let clipModelError = null;

async function loadClipModel(event) {
    if (clipVisionModel) return { success: true };
    if (clipModelError) return { success: false, error: clipModelError };
    if (clipModelLoading) {
        // Wait for in-progress load
        return new Promise((resolve) => {
            const check = setInterval(() => {
                if (!clipModelLoading) {
                    clearInterval(check);
                    resolve(clipVisionModel ? { success: true } : { success: false, error: clipModelError });
                }
            }, 200);
        });
    }

    clipModelLoading = true;
    try {
        const { AutoProcessor, CLIPVisionModelWithProjection } = await import('@huggingface/transformers');

        clipProcessor = await AutoProcessor.from_pretrained('Xenova/clip-vit-base-patch32', {
            progress_callback: (progress) => {
                if (progress.status === 'progress' && event && !event.sender.isDestroyed()) {
                    event.sender.send('clip-download-progress', {
                        progress: Math.round(progress.progress || 0),
                        file: progress.file || '',
                    });
                }
            },
        });

        clipVisionModel = await CLIPVisionModelWithProjection.from_pretrained('Xenova/clip-vit-base-patch32', {
            dtype: 'q8',
            progress_callback: (progress) => {
                if (progress.status === 'progress' && event && !event.sender.isDestroyed()) {
                    event.sender.send('clip-download-progress', {
                        progress: Math.round(progress.progress || 0),
                        file: progress.file || '',
                    });
                }
            },
        });

        clipModelLoading = false;
        return { success: true };
    } catch (error) {
        clipModelLoading = false;
        clipModelError = error.message;
        return { success: false, error: error.message };
    }
}

let mainWindow;
let isQuitting = false; // set true once the user confirms, to let the re-issued close() through

async function createWindow() {
    isQuitting = false; // re-arm the close confirm for this window (macOS dock-activate re-creates it)
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 800,
        minHeight: 600,
        show: WINDOW_MODE.show,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js'),
            sandbox: false, // Changed from true to false
            spellcheck: false, // no dictionary download (G1 I1: the renderer makes no network requests)
            backgroundThrottling: WINDOW_MODE.backgroundThrottling,
        },
        title: 'Media Viewer',
    });
    const win = mainWindow;
    win.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'); // with the dead proxy: no WebRTC path out

    // Navigation lock (G1 § 6.2): the window only ever shows INDEX_URL, the page the IPC guard
    // trusts, so another page on the app's own origin is refused too. A page-initiated navigation
    // anywhere else, and every window.open, is refused and logged. A reload fires no will-navigate,
    // and neither do main's own loadURL/loadFile calls (the migration below needs no hole here).
    win.webContents.on('will-navigate', (event, legacyUrl) => {
        const url = event.url ?? legacyUrl;
        if (url === INDEX_URL) {
            return;
        }
        event.preventDefault();
        logger.warn('navigation', `Blocked navigation to ${String(url).slice(0, 200)}`);
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
        logger.warn('navigation', `Blocked window.open of ${String(url).slice(0, 200)}`);
        return { action: 'deny' };
    });

    // Enable DevTools toggle with F12 or Ctrl+Shift+I
    mainWindow.webContents.on('before-input-event', (event, input) => {
        if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
            mainWindow.webContents.toggleDevTools();
        }
    });

    // Confirm before close when a tournament is in progress. Every close path — the window
    // "X", app.quit() (via window-all-closed), and Alt+F4 (Windows' own close) — fires this
    // 'close' event, so one handler covers them all.
    // preventDefault, ask the renderer (which owns tournament state), and proceed only when
    // it replies via 'app-close-allow'.
    mainWindow.on('close', (e) => {
        if (isQuitting) return; // already confirmed → let the re-issued close() through
        const wc = mainWindow.webContents;
        if (wc.isDestroyed() || wc.isCrashed()) return; // dead renderer → never trap the app
        e.preventDefault();
        wc.send('app-close-requested');
    });

    // One-time localStorage move to the app scheme's origin (storage-migration.js). Never blocks
    // startup: a failure is logged and retried next launch. E2E points the marker at a file it
    // pre-writes, so tests skip it unless they ask.
    await migrateStorage({
        markerPath: process.env.MV_E2E_MIGRATION_MARKER || path.join(app.getPath('userData'), 'storage-migration.json'),
        fs,
        loadOldOrigin: () => win.loadFile(path.join(APP_ROOT, 'migrate.html')),
        loadNewOrigin: () => win.loadURL(MIGRATE_URL),
        // flushStorageData() returns nothing to await; the pause lets the write reach disk.
        flush: async () => {
            win.webContents.session.flushStorageData();
            await new Promise((resolve) => setTimeout(resolve, 1000));
        },
        executeJavaScript: (code) => win.webContents.executeJavaScript(code),
        logger,
    });
    if (!win.isDestroyed()) {
        // MV_HASH_PARITY=1 (G2 PR 2 T6, spec § 9.1): the flag travels as a query (F15). main's own loadURL fires no
        // will-navigate, and the IPC guard compares the sender URL without its query, so neither needs a change.
        await win.loadURL(process.env.MV_HASH_PARITY === '1' ? `${INDEX_URL}?hashParity=1` : INDEX_URL);
    }
}

// App lifecycle
app.whenReady().then(async () => {
    // Initialize file logger
    logger.init(app.getPath('logs'));

    Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate()));

    // Intercept console methods to also write to log file
    const formatArgs = (args) => args.map((a) => (a instanceof Error ? a.stack || String(a) : String(a))).join(' ');
    const originalLog = console.log;
    const originalWarn = console.warn;
    const originalError = console.error;
    console.log = (...args) => {
        originalLog(...args);
        logger.log('main', formatArgs(args));
    };
    console.warn = (...args) => {
        originalWarn(...args);
        logger.warn('main', formatArgs(args));
    };
    console.error = (...args) => {
        originalError(...args);
        logger.error('main', formatArgs(args));
    };
    // First line through the intercepted console, so every kept session log says which build wrote it.
    console.log(
        `Media Viewer ${app.getVersion()} (${app.isPackaged ? 'packaged' : 'dev'}) — session log: ${logger.getLogPath()}`
    );

    // Folder grants (G1): privileged file IPC acts on paths inside a folder the user picked in main's
    // own dialog, with the exceptions ipc-guard's argument kinds document (main's own keyframe temp
    // folders; a link entry inside a granted folder; a link there to a media file). The page's own
    // media loads go through the same media-read rule (app-protocol.js). MV_E2E_GRANTS_FILE gives each
    // E2E launch a fresh store and exposes it to electronApp.evaluate (main process only — the
    // renderer cannot reach it).
    const grants = createGrantStore({
        storePath: process.env.MV_E2E_GRANTS_FILE || path.join(app.getPath('userData'), 'folder-grants.json'),
    });
    const grantLoad = await grants.load();
    console.log(`Folder grants: ${grantLoad.ok ? `${grantLoad.count} loaded` : grantLoad.reason}`);
    if (process.env.MV_HASH_PARITY === '1') {
        console.log('Hash parity mode: on (MV_HASH_PARITY=1)');
    }
    const tempDirs = createTempDirRegistry();
    const guard = createIpcGuard({
        ipcMain,
        grants,
        tempDirs,
        expectedUrl: INDEX_URL,
        logger,
        isMediaFile, // the shared media-read rule (path-grants.js) needs it; without it, content reads refuse
    });
    const { kinds, int, optional, oneOf, arrayOf, shape } = guard;

    // A fixed-name file inside a granted folder can itself be a planted link out of it (final
    // review I2): the folder argument passed the guard, but readFile/writeFile would follow a link
    // at the joined name. refuseLink throws for a link (the app never creates one); assertFixedPath,
    // which every handler's concrete path goes through, adds that it must resolve inside a granted
    // folder. refuseLink alone is for a file outside the grants, such as modules.json in userData.
    // Both throw, so each handler's existing catch turns it into that channel's usual failure value.
    async function refuseLink(p) {
        try {
            if ((await fs.lstat(p)).isSymbolicLink()) {
                throw new Error(`Not permitted: ${path.basename(p)} is a link`);
            }
        } catch (err) {
            if (err.code !== 'ENOENT') {
                throw err;
            }
        }
    }
    async function assertFixedPath(p) {
        await refuseLink(p);
        if ((await grants.resolveAllowed(p)) === null) {
            throw new Error(`Not permitted: ${path.basename(p)}`);
        }
    }

    // Folder files a quit mid-save must not tear (G2 PR 2, B2): the writer checks its tmp and the target with
    // assertFixedPath before it touches the disk, so its callers do not check them again.
    const atomicWriter = createAtomicWriter({ fs, assertPath: assertFixedPath, withRetries: withReadRetries });

    // Modules (v2 P1a, spec §§ 6.4–6.5). The registry reads each root's module folders as data: main never requires
    // a module's code (rule M-1). The toggles live in modules.json, in the state folder: userData, or MV_E2E_STATE_DIR
    // for an E2E launch (plan C7). The E2E fixture root is a second root only when both E2E variables are set (C5).
    const stateDir = process.env.MV_E2E_STATE_DIR || app.getPath('userData');
    const moduleRoots = [{ dir: path.join(APP_ROOT, 'modules'), kind: 'app' }];
    if (process.env.MV_E2E_STATE_DIR && process.env.MV_E2E_MODULE_ROOT) {
        moduleRoots.push({ dir: process.env.MV_E2E_MODULE_ROOT, kind: 'e2e' });
    }
    const registry = createModuleRegistry({
        // Node's JS realpath, the one app-protocol.js compares module files against (the native one resolves a subst
        // or mapped drive to its target, and every module file would then be refused).
        fs: { ...fs, realpath: promisify(fsSync.realpath) },
        roots: moduleRoots,
        statePath: path.join(stateDir, 'modules.json'),
        // The state folder is not a granted folder, so modules.json gets a writer that refuses a planted link only.
        writer: createAtomicWriter({ fs, assertPath: refuseLink, withRetries: withReadRetries }),
        logger,
    });
    await registry.load();
    const moduleRows = registry.list().modules;
    console.log(
        `Modules: ${moduleRows.length} found, ${moduleRows.filter((m) => m.status === 'enabled').length} enabled`
    );
    // Per-folder files by owner and declared name, and the module channels (main/module-ipc.js). Registered before
    // the window loads, so the page's first listModules finds its handler.
    const folderFiles = createFolderFiles({
        fs,
        registry,
        assertPath: assertFixedPath,
        writer: atomicWriter,
        readRecoveryCopy,
        logger,
    });
    registerModuleIpc({ guard, registry, folderFiles });

    // The app scheme (G1 I1): app files from an allowlist; media through the same read rule as the
    // IPC guard's content-read kinds; module files from the folders the registry found (v2 P1a).
    const appProtocol = createAppProtocol({
        appRoot: APP_ROOT,
        resolveModuleDir: (id) => registry.moduleDir(id),
        resolveMediaRead: createMediaReadRule({ grants, isMediaFile }),
        getMimeType,
        csp: APP_CSP,
        logger,
    });
    protocol.handle(APP_SCHEME, (request) => appProtocol.handle(request));

    // The renderer's network (G1 I1, spec § 7): every http(s) and ws(s) request is cancelled and
    // logged, and the session's proxy is a dead one with no loopback exemption, so nothing outside
    // webRequest's view reaches a host either. Main-process network (Node's fetch) is untouched.
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
        if (isBlockedEgress(details.url)) {
            logger.warn('egress', `Cancelled ${details.resourceType} ${String(details.url).slice(0, 200)}`);
            callback({ cancel: true });
            return;
        }
        callback({});
    });
    await session.defaultSession.setProxy({ proxyRules: '127.0.0.1:9', proxyBypassRules: '<-loopback>' });
    if (process.env.MV_E2E_GRANTS_FILE) {
        global.__mvGrants = grants;
        global.__mvAppProtocol = appProtocol; // E2E only: its open-stream count (handle release)
        global.__mvModules = registry; // E2E only: the module registry (v2 P1a)
        global.__mvLogPath = logger.getLogPath(); // E2E only: this launch's own session log (PR #100 review #15)
    }

    createWindow().catch((err) => logger.error('window', `Window failed to load: ${err.message}`));

    // Renderer's verdict on a close confirm (no tournament, or Save & leave / Discard chosen).
    // Registered once here (not in createWindow) so it does not accumulate when a window is
    // re-created via the macOS dock-activate path. It closes over the module-level mainWindow,
    // which createWindow reassigns, so it always targets the current window.
    // Trusted by sender identity, not the page URL: closing is not privileged, and the close
    // handler has already called preventDefault — a refusal here would trap the window.
    const isMainWindowSender = (event) =>
        !!mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents;
    guard.on(
        'app-close-allow',
        () => {
            // mainWindow is never nulled, so guard on isDestroyed() (symmetric to the close
            // handler's send-side guard) — calling close() on a destroyed window would throw.
            if (mainWindow && !mainWindow.isDestroyed()) {
                isQuitting = true;
                mainWindow.close();
            }
        },
        { isTrusted: isMainWindowSender }
    );

    // Restart (v2 P1a, plan C8): module toggles take effect on the next launch. The renderer sends this only at the
    // end of its own close flow (the leave prompt, the saves, the modules' deactivation), as it sends app-close-allow,
    // so main arms the relaunch only as the window closes: a Cancel in that flow never leaves one armed. Trusted by
    // sender identity for the same reason: the page has already wound down, and a refusal would strand the window.
    // Once a plain close is allowed (isQuitting), a restart that arrives after it arms nothing.
    guard.on(
        'restart-app',
        () => {
            if (mainWindow && !mainWindow.isDestroyed() && !isQuitting) {
                console.log('Restart requested: relaunching after close');
                app.relaunch();
                isQuitting = true;
                mainWindow.close();
            }
        },
        { isTrusted: isMainWindowSender }
    );

    // Handle folder selection. The ONLY place a folder is granted (G1): the user picked it here.
    guard.handle(
        'open-folder-dialog',
        [optional(kinds.string)],
        async (_event, defaultPath) => {
            try {
                const options = {
                    properties: ['openDirectory'],
                    title: 'Select Media Folder',
                    buttonLabel: 'Select Folder',
                };
                if (typeof defaultPath === 'string' && path.isAbsolute(defaultPath)) {
                    options.defaultPath = defaultPath; // re-pick opens at the saved folder
                }
                const result = await dialog.showOpenDialog(mainWindow, options);
                if (result.canceled) {
                    return null;
                }
                const picked = result.filePaths[0];
                const granted = await grants.grant(picked);
                if (!granted.path) {
                    // Say so (deep review #4): returning null alone looked exactly like Cancel.
                    console.warn('Folder grant failed for', picked);
                    await dialog.showMessageBox(mainWindow, {
                        type: 'warning',
                        title: 'Folder not opened',
                        message: "This folder couldn't be opened",
                        detail:
                            'Media Viewer could not confirm where this folder is on disk, so it will not use it. ' +
                            'Some RAM disks and virtual drives do not support that check; a folder on another drive will work.',
                    });
                    return null;
                }
                if (!granted.persisted) {
                    console.warn('Folder grant not persisted (session only):', picked);
                }
                return picked;
            } catch (error) {
                console.error('Dialog error:', error);
                return null;
            }
        },
        { rejectValue: null }
    );

    // Which of these paths are granted (G1 re-pick flow). Reveals grant membership only.
    guard.handle(
        'get-grant-status',
        [arrayOf(kinds.string, 16)],
        // true = granted, false = not granted (re-pick), 'unreachable' = granted but nothing on the
        // path resolves, e.g. its drive is absent (review M-b). Reveals grant membership only.
        // One path at a time (deep review #3): realpath on an offline share holds a thread for ~21 s.
        async (_event, paths) =>
            (await grants.statusMany(paths)).map((s) =>
                s === 'granted' ? true : s === 'unreachable' ? 'unreachable' : false
            ),
        { rejectValue: null }
    );

    // Load media files from folder
    guard.handle('load-folder', [kinds.grantedPath], async (event, folderPath) => {
        try {
            console.log('Loading folder:', folderPath);
            // The listing write-close's coverage check uses too (feature-cache-ledger.js, review #7). A name it could
            // not stat is still in the folder: the renderer keeps its bulk label (G2 rating-data tail, member 1).
            const statFailed = [];
            const listed = await listMediaEntries(folderPath, isMediaFile, {
                onSkip: (file, fileError) => {
                    statFailed.push(file);
                    console.warn(`Could not process file ${file}:`, fileError.message);
                },
            });
            const mediaFiles = listed.map(({ name, path: filePath, stats }) => ({
                name,
                path: filePath,
                size: stats.size,
                mtimeMs: stats.mtimeMs,
                type: getMimeType(path.extname(name).toLowerCase()),
            }));

            console.log(`Found ${mediaFiles.length} media files`);
            return { success: true, files: mediaFiles, statFailed };
        } catch (error) {
            console.error('Load folder error:', error);
            return { success: false, error: error.message };
        }
    });

    // File operations. A move carries a media file under a media file name (deep review #8).
    guard.handle(
        'move-file',
        [shape({ sourcePath: kinds.mediaEntry, targetFolder: kinds.grantedPath, fileName: kinds.mediaBasename })],
        async (event, data) => {
            try {
                const { sourcePath, targetFolder, fileName } = data;
                await fs.mkdir(targetFolder, { recursive: true });
                // Never replace an existing entry (deep review #1): fs.rename overwrites on Windows,
                // so liking a second IMG_0001.jpg destroyed the first one, beyond undo's reach.
                // lstat, not access: a dangling link at the name is taken too. The returned
                // targetPath is the real one; the renderer's history and undo already use it.
                const ext = path.extname(fileName);
                const stem = path.basename(fileName, ext);
                let targetPath = path.join(targetFolder, fileName);
                // Already there (moved into the folder it sits in, e.g. the Like folder opened as the
                // source): a no-op, as before G1, not a collision with itself (PR #78 review). Same
                // real parent folder and same device + inode; not a name compare, which a
                // case-sensitive folder would get wrong.
                const sameEntry = async (a, b) => {
                    try {
                        const [pa, pb] = await Promise.all([
                            fs.realpath(path.dirname(a)),
                            fs.realpath(path.dirname(b)),
                        ]);
                        if (pa !== pb) {
                            return false;
                        }
                        const [x, y] = await Promise.all([
                            fs.lstat(a, { bigint: true }),
                            fs.lstat(b, { bigint: true }),
                        ]);
                        return x.dev === y.dev && x.ino === y.ino;
                    } catch (_err) {
                        return false;
                    }
                };
                if (await sameEntry(sourcePath, targetPath)) {
                    return { success: true, targetPath: sourcePath };
                }
                for (let n = 1; ; n++) {
                    try {
                        await fs.lstat(targetPath);
                    } catch (err) {
                        if (err.code === 'ENOENT') {
                            break;
                        }
                        throw err;
                    }
                    targetPath = path.join(targetFolder, `${stem} (${n})${ext}`);
                }
                await fs.rename(sourcePath, targetPath);
                return { success: true, targetPath };
            } catch (error) {
                console.error('File move error:', error);
                return { success: false, error: error.message };
            }
        }
    );

    // Tournament state persistence
    guard.handle('readTournamentState', [kinds.grantedPath], async (_event, folderPath) => {
        const statePath = path.join(folderPath, '.tournament_state.json');
        try {
            await assertFixedPath(statePath);
            const text = await fs.readFile(statePath, 'utf-8');
            const json = JSON.parse(text);
            return { success: true, state: json };
        } catch (err) {
            if (err.code === 'ENOENT') {
                return { success: true, state: null };
            }
            // A torn file, as .bulk_rated.json's read: the writer's in-place write of a held-open file was cut short,
            // and its tmp is the last whole copy (PR #104 review round 4, #1).
            if (err instanceof SyntaxError) {
                const state = await readRecoveryCopy(statePath, { fs, assertPath: assertFixedPath, parse: JSON.parse });
                if (state !== null) {
                    logger.warn(
                        'main',
                        `.tournament_state.json did not parse (${err.message}); read its last whole copy`
                    );
                    return { success: true, state, recovered: true };
                }
                return { success: false, error: err.message, corrupt: true }; // no whole copy: entry starts fresh
            }
            return { success: false, error: err.message };
        }
    });

    // Through the folder-file writer: a unique temp file per write, checked with assertFixedPath, then a rename. The
    // renderer keeps one write chain per folder spelling, so one folder opened under two spellings (a mapped drive
    // and its UNC path) can overlap two writes; a fixed temp name let them tear the file (PR #104 review round 3).
    guard.handle('writeTournamentState', [kinds.grantedPath, kinds.any], async (_event, folderPath, state) => {
        try {
            const statePath = path.join(folderPath, '.tournament_state.json');
            await atomicWriter.writeFileAtomic(statePath, JSON.stringify(state, null, 2));
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });

    guard.handle('deleteTournamentState', [kinds.grantedPath], async (_event, folderPath) => {
        try {
            const statePath = path.join(folderPath, '.tournament_state.json');
            await fs.unlink(statePath);
            return { success: true };
        } catch (err) {
            if (err.code === 'ENOENT') {
                return { success: true };
            }
            return { success: false, error: err.message };
        }
    });

    // ---- ML model cache (app data, keyed by training-set fingerprint) ----
    // Lives in userData, NOT in a media folder: the model is a function of the like/dislike
    // folders and is reusable from every source folder, which is the whole point of the
    // fingerprint. See docs/superpowers/specs/2026-09-10-ml-training-pipeline-design.md.
    const mlModelCachePath = () => path.join(app.getPath('userData'), 'ml-model-cache.json');

    guard.handle('read-ml-model-cache', [], async () => {
        try {
            const text = await fs.readFile(mlModelCachePath(), 'utf-8');
            return { success: true, store: JSON.parse(text) };
        } catch (err) {
            if (err.code === 'ENOENT') {
                return { success: true, store: null };
            }
            return { success: false, error: err.message };
        }
    });

    guard.handle('write-ml-model-cache', [kinds.any], async (_event, store) => {
        const target = mlModelCachePath();
        const tmpPath = target + '.tmp';
        try {
            await fs.writeFile(tmpPath, JSON.stringify(store), 'utf-8');
            await fs.rename(tmpPath, target); // atomic replace — no torn file on crash mid-write
            return { success: true };
        } catch (err) {
            await fs.unlink(tmpPath).catch(() => {}); // best-effort cleanup
            return { success: false, error: err.message };
        }
    });

    guard.handle('readBulkRatedFile', [kinds.grantedPath], async (_event, folderPath) => {
        const filePath = path.join(folderPath, '.bulk_rated.json');
        try {
            await assertFixedPath(filePath);
            // Over the cap this throws, and the answer is "could not read": the page then saves nothing over the file.
            const text = await readBounded(fs, filePath, BULK_RATED_MAX_BYTES);
            const json = JSON.parse(text);
            return { success: true, data: json };
        } catch (err) {
            if (err.code === 'ENOENT') {
                return { success: true, data: null };
            }
            // A torn file: the writer's in-place write of a held-open file was cut short, and its tmp is the last whole
            // copy (atomic-write.js, the user's ruling on PR #87 review #2). Only for a file that does not parse: a
            // missing one stays missing, so ratings the user deleted are not brought back.
            if (err instanceof SyntaxError) {
                const data = await readRecoveryCopy(filePath, {
                    fs,
                    assertPath: assertFixedPath,
                    parse: JSON.parse,
                    maxBytes: BULK_RATED_MAX_BYTES,
                    maxCopies: 10,
                });
                if (data !== null) {
                    logger.warn('main', `.bulk_rated.json did not parse (${err.message}); read its last whole copy`);
                    return { success: true, data, recovered: true };
                }
            }
            return { success: false, error: err.message };
        }
    });

    guard.handle('writeBulkRatedFile', [kinds.grantedPath, kinds.any], async (_event, folderPath, data) => {
        try {
            const filePath = path.join(folderPath, '.bulk_rated.json');
            await atomicWriter.writeFileAtomic(filePath, JSON.stringify(data, null, 2));
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });

    guard.handle(
        'applyTournamentResults',
        [kinds.grantedPath, tierAssignmentsKind({ isMediaFile })],
        async (_event, folderPath, tierAssignments) => {
            const moved = [];
            const failed = [];

            // Belt-and-braces (G1): the guard already refused anything that could leave the folder;
            // this re-checks the paths actually built, so a future change to how they are built
            // cannot silently reopen it.
            const root = path.resolve(folderPath);
            // isInsideDir, not `startsWith(root + sep)`: that form rejected every path on a
            // drive-root folder such as E:\ (final review I4).
            const insideRoot = (p) => isInsideDir(path.resolve(p), root);
            let realRoot;
            try {
                realRoot = await fs.realpath(root);
            } catch (err) {
                return { success: false, error: `Failed to resolve ${root}: ${err.message}`, moved, failed };
            }

            const tiers = new Set(Object.values(tierAssignments));

            // Each tier becomes a path segment (`_Tier-<tier>`), and it is rebuilt from the folder's own
            // .tournament_state.json, which anyone who can write to the folder controls. Only the engine's
            // win count — a non-negative integer — is a safe single segment; a string such as '/../../x'
            // would let path.join climb out of folderPath. Refuse the whole batch before any mkdir/rename.
            for (const tier of tiers) {
                if (!Number.isSafeInteger(tier) || tier < 0) {
                    return { success: false, error: 'Invalid tier value in tournament results', moved, failed };
                }
            }

            for (const tier of tiers) {
                const tierDir = path.join(folderPath, `_Tier-${tier}`);
                if (!insideRoot(tierDir)) {
                    return { success: false, error: 'Tier folder outside the media folder', moved, failed };
                }
                try {
                    await fs.mkdir(tierDir, { recursive: true });
                } catch (err) {
                    return {
                        success: false,
                        error: `Failed to create ${tierDir}: ${err.message}`,
                        moved,
                        failed,
                    };
                }
                // mkdir(recursive) succeeds silently on an existing _Tier-N, and rename would follow
                // it if it were a link or junction planted in the folder: each tier folder must
                // resolve to exactly itself, directly inside the real folder. Checked for every tier
                // before the first rename, so a refusal moves nothing.
                try {
                    const realTier = await fs.realpath(tierDir);
                    // Exact parent, ASCII case on the tier name only (deep review #5; ipc-guard).
                    if (!tierDirMatches(realTier, realRoot, `_Tier-${tier}`)) {
                        return { success: false, error: `Tier folder is a link: _Tier-${tier}`, moved, failed };
                    }
                } catch (err) {
                    return { success: false, error: `Failed to check ${tierDir}: ${err.message}`, moved, failed };
                }
            }

            for (const [srcPath, tier] of Object.entries(tierAssignments)) {
                try {
                    const tierDir = path.join(folderPath, `_Tier-${tier}`);
                    const baseName = path.basename(srcPath);
                    let destPath = path.join(tierDir, baseName);

                    let counter = 1;
                    const ext = path.extname(baseName);
                    const stem = path.basename(baseName, ext);
                    while (
                        await fs
                            .access(destPath)
                            .then(() => true)
                            .catch(() => false)
                    ) {
                        destPath = path.join(tierDir, `${stem} (${counter})${ext}`);
                        counter++;
                    }

                    if (!insideRoot(destPath)) {
                        failed.push({ path: srcPath, error: 'Destination outside the media folder' });
                        continue;
                    }
                    await fs.rename(srcPath, destPath);
                    moved.push({ srcPath, destPath });
                } catch (err) {
                    failed.push({ path: srcPath, error: err.message });
                }
            }

            if (failed.length === 0) {
                try {
                    await fs.unlink(path.join(folderPath, '.tournament_state.json'));
                } catch (_err) {
                    // state file may not exist — ignore
                }
            }

            return { success: failed.length === 0, moved: moved.length, failed };
        },
        { rejectValue: () => ({ success: false, error: 'Not permitted', moved: 0, failed: [] }) }
    );

    guard.handle(
        'check-folder-exists',
        [kinds.grantedPath],
        async (event, folderPath) => {
            try {
                await fs.access(folderPath);
                return true;
            } catch {
                return false;
            }
        },
        { rejectValue: null } // refused ≠ missing (deep review #7): the renderer must not offer to create it
    );

    guard.handle(
        'check-file-exists',
        [kinds.grantedEntry],
        async (event, filePath) => {
            try {
                await fs.access(filePath);
                return true;
            } catch {
                return false;
            }
        },
        { rejectValue: false }
    );

    guard.handle('create-folder', [kinds.grantedPath], async (event, folderPath) => {
        try {
            await fs.mkdir(folderPath, { recursive: true });
            return { success: true };
        } catch (error) {
            console.error('Create folder error:', error);
            return { success: false, error: error.message };
        }
    });

    // Fixed-name per-folder caches (G1): replaces the generic read-file/write-file, which acted
    // on any path the renderer named.
    guard.handle(
        'read-folder-cache',
        [kinds.grantedPath, oneOf('hash', 'sort')], // 'feature' reads stream (feature-cache-open)
        async (_event, folderPath, name) => {
            try {
                const filePath = path.join(folderPath, FOLDER_CACHE_FILES[name]);
                await assertFixedPath(filePath);
                return await fs.readFile(filePath, 'utf8');
            } catch (_error) {
                return null; // missing or unreadable — same contract as the old read-file
            }
        },
        { rejectValue: null }
    );

    guard.handle(
        'write-folder-cache',
        [kinds.grantedPath, oneOf('hash', 'sort'), kinds.string], // 'feature' writes stream (deep review #10)
        async (_event, folderPath, name, data) => {
            try {
                const filePath = path.join(folderPath, FOLDER_CACHE_FILES[name]);
                await atomicWriter.writeFileAtomic(filePath, data);
                return { success: true };
            } catch (error) {
                console.error('Write folder cache error:', error);
                return { success: false, error: error.message };
            }
        }
    );

    // Read a media file inside a granted folder (or a link there to a media file — see ipc-guard's
    // grantedMediaRead) as raw bytes, returned as an ArrayBuffer. Used by the JXL decode pipeline,
    // which needs the original compressed bytes rather than a UTF-8 string.
    guard.handle(
        'read-file-buffer',
        [kinds.grantedMediaRead],
        async (_event, filePath) => {
            try {
                const data = await fs.readFile(filePath); // Buffer (no encoding)
                // Slice out exactly this Buffer's view — Node Buffers can be windows into a larger
                // pooled ArrayBuffer, so returning data.buffer directly would leak unrelated bytes.
                return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
            } catch (_error) {
                return null;
            }
        },
        { rejectValue: null }
    );

    // Read the vendored jxl-oxide decoder wasm and return its bytes as an ArrayBuffer. Passing
    // explicit wasm bytes to the decode worker avoids fetch(file://) resolution issues.
    guard.handle(
        'read-jxl-wasm',
        [],
        async () => {
            try {
                const wasmPath = path.join(__dirname, 'vendor', 'jxl-oxide-wasm', 'jxl_oxide_wasm_bg.wasm');
                const data = await fs.readFile(wasmPath);
                return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
            } catch (_error) {
                return null;
            }
        },
        { rejectValue: null }
    );

    // ---- Streaming feature-cache reader ----
    // The .feature_cache.json can grow to hundreds of MB on large folders; transferring it as
    // one string + JSON.parse on EITHER process peaks past ~1GB and kills it. Instead we
    // stream-parse the file with stream-json (SAX-style, tiny footprint), accumulate the
    // entries here, and let the renderer pull them in small batches via feature-cache-chunk.
    let featureCacheSession = null; // Array<[filename, entry]> between open and close

    // What main last saw of each cache file this session (feature-cache-ledger.js); write-close checks against it.
    const featureCacheLedger = createFeatureCacheLedger();
    const ledgerKey = (folderPath) => featureCacheKey(folderPath, grants.canonicalize, FOLDER_CACHE_FILES.feature);
    const FEATURE_CACHE_JSON = { parser: jsonParser, pick: jsonPick, streamObject: jsonStreamObject };

    guard.handle('feature-cache-open', [kinds.grantedPath], async (_event, folderPath) => {
        const filePath = path.join(folderPath, FOLDER_CACHE_FILES.feature);
        const key = await ledgerKey(folderPath);
        // The file's generation (review #5): the renderer's visit sends it back as its write's basis.
        const gen = featureCacheLedger.generation(key);
        featureCacheSession = null;
        try {
            await assertFixedPath(filePath);
        } catch (err) {
            featureCacheLedger.recordOpen(key, { seen: 'unreadable' });
            return { success: false, unreadable: true, error: err.message, gen };
        }
        try {
            // A brief lock (antivirus, the thumbnailer) is retried, as write-close's rename is.
            const { version, entries } = await readFeatureCacheFile(filePath, {
                access: fs.access,
                createReadStream: fsSync.createReadStream,
                json: FEATURE_CACHE_JSON,
            });
            featureCacheSession = entries;
            featureCacheLedger.recordOpen(key, { seen: 'read', count: entries.length, version });
            return { success: true, version, count: entries.length, gen };
        } catch (err) {
            // No file, a corrupt one, or one main could not read (spec my call 12): only the first two let the
            // renderer write a fresh file.
            const kind = classifyReadError(err);
            if (kind === 'absent') {
                featureCacheLedger.recordOpen(key, { seen: 'absent' });
                return { success: false, notFound: true, gen };
            }
            if (kind === 'corrupt') {
                featureCacheLedger.recordOpen(key, { seen: 'corrupt' });
                return { success: false, corrupt: true, error: err.message, gen };
            }
            featureCacheLedger.recordOpen(key, { seen: 'unreadable' });
            return { success: false, unreadable: true, error: err.message, gen };
        }
    });
    guard.handle(
        'feature-cache-chunk',
        [int(0, Number.MAX_SAFE_INTEGER), int(1, 100000)],
        async (_event, offset, limit) => {
            if (!featureCacheSession) return { entries: [] };
            return packFeatureChunk(featureCacheSession.slice(offset, offset + limit));
        },
        { rejectValue: () => ({ entries: [] }) }
    );
    guard.handle('feature-cache-close', [], async () => {
        featureCacheSession = null; // release the parsed array
        return { success: true };
    });

    // ---- Streaming feature-cache writer ----
    // Mirrors the reader: the renderer sends entries in small batches and main appends them to
    // a temp file as monolithic JSON (same format the reader expects), then atomically renames
    // into place. Avoids the renderer building a ~130MB JSON string + IPC'ing it every 30s.
    // { stream, tmpPath, finalPath, first, folderPath, key, header, names, clipNames }: the names written, and those with
    // a CLIP vector, feed write-close's coverage check.
    let featureCacheWriter = null;
    guard.handle('feature-cache-write-open', [kinds.grantedPath, kinds.any], async (_event, folderPath, header) => {
        const filePath = path.join(folderPath, FOLDER_CACHE_FILES.feature);
        // fileCount is required (spec § 7.2), so a caller cannot skip the shrink rule's third conjunct.
        const checked = validateWriteHeader(header);
        if (!checked.ok) {
            return { success: false, error: checked.error };
        }
        try {
            // Close any leftover writer from an aborted save.
            if (featureCacheWriter) {
                try {
                    featureCacheWriter.stream.destroy();
                } catch (_e) {
                    // ignore
                }
                featureCacheWriter = null;
            }
            const tmpPath = filePath + '.tmp';
            await assertFixedPath(tmpPath);
            await assertFixedPath(filePath);
            const key = await ledgerKey(folderPath);
            const stream = await openWriteStream(tmpPath, fsSync.createWriteStream);
            const h = header;
            const prefix =
                `{"version":${JSON.stringify(h.version ?? null)},` +
                `"featureDim":${JSON.stringify(h.featureDim ?? 64)},` +
                `"clipDim":${JSON.stringify(h.clipDim ?? 512)},"features":{`;
            await writeWithBackpressure(stream, prefix);
            featureCacheWriter = {
                stream,
                tmpPath,
                finalPath: filePath,
                first: true,
                folderPath,
                key,
                header: checked,
                names: new Set(),
                clipNames: new Set(),
            };
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });
    guard.handle('feature-cache-write-chunk', [kinds.any], async (_event, entries) => {
        // Capture the module-level writer into a local so a concurrent
        // feature-cache-write-open swapping/destroying it during the 'drain'
        // await cannot make us operate on stale state (documented required
        // pattern for long-running IPC handlers; mirrors the close handler).
        const writer = featureCacheWriter;
        if (!writer) return { success: false, error: 'no open writer' };
        try {
            let buf = '';
            for (const [key, value] of entries) {
                buf += (writer.first ? '' : ',') + JSON.stringify(key) + ':' + JSON.stringify(value);
                writer.first = false;
                writer.names.add(key);
                if (value && value.clipVector) {
                    writer.clipNames.add(key);
                }
            }
            if (buf) {
                await writeWithBackpressure(writer.stream, buf);
            }
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });
    guard.handle('feature-cache-write-close', [], async () => {
        if (!featureCacheWriter) return { success: false, error: 'no open writer' };
        const writer = featureCacheWriter;
        featureCacheWriter = null;
        try {
            // Write the closing braces, end the stream, and wait for the OS flush ('finish').
            await endWriteStream(writer.stream, '}}');
            // Main's check (spec § 7.2), before the rename: a refused write leaves the cache file as it was.
            const written = writer.names.size;
            const verdict = await checkClose({
                record: featureCacheLedger.get(writer.key),
                destinationExists: await cacheFileExists(writer.finalPath, fs.access),
                header: writer.header,
                written,
                writtenNames: writer.names,
                clipNames: writer.clipNames,
                listFolderMedia: () => listMediaFiles(writer.folderPath, isMediaFile),
                generation: featureCacheLedger.generation(writer.key),
            });
            if (!verdict.ok) {
                await fs.unlink(writer.tmpPath).catch(() => {});
                return { success: false, refused: verdict.refused, seen: verdict.seen, written: verdict.written };
            }
            // Atomic replace so a crash mid-write never corrupts the live cache. On Windows the
            // rename can transiently fail with EPERM/EACCES/EBUSY if something briefly holds the
            // destination open (antivirus, Explorer thumbnailer, a lingering read handle) — retry
            // a few times before giving up.
            let lastErr;
            for (let attempt = 0; attempt < 5; attempt++) {
                try {
                    await fs.rename(writer.tmpPath, writer.finalPath);
                    const gen = featureCacheLedger.recordWrite(writer.key, {
                        count: written,
                        version: writer.header.version,
                    });
                    return { success: true, written, gen };
                } catch (err) {
                    lastErr = err;
                    if (['EPERM', 'EACCES', 'EBUSY'].includes(err.code) && attempt < 4) {
                        await new Promise((r) => setTimeout(r, 150));
                        continue;
                    }
                    throw err;
                }
            }
            throw lastErr;
        } catch (error) {
            try {
                await fs.unlink(writer.tmpPath);
            } catch (_e) {
                // ignore
            }
            return { success: false, error: error.message };
        }
    });

    // Video probing using ffprobe
    guard.handle('probe-video', [kinds.grantedMediaRead], async (_event, videoPath) => {
        if (!ffprobePath) {
            return { success: false, error: 'ffprobe not available' };
        }

        try {
            const input = externalToolPath(videoPath);
            const args = ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', input];

            const { stdout } = await runMediaTool(ffprobePath, args, {
                timeout: 10000, // 10 second timeout
                maxBuffer: 1024 * 1024, // 1MB buffer
            });

            const data = JSON.parse(stdout);

            // Extract video stream info
            const videoStream = data.streams?.find((s) => s.codec_type === 'video');
            const audioStream = data.streams?.find((s) => s.codec_type === 'audio');
            const format = data.format || {};

            // Calculate FPS from frame rate string (e.g., "30/1" or "29.97")
            let fps = 0;
            if (videoStream?.r_frame_rate) {
                const parts = videoStream.r_frame_rate.split('/');
                if (parts.length === 2) {
                    fps = parseFloat(parts[0]) / parseFloat(parts[1]);
                } else {
                    fps = parseFloat(videoStream.r_frame_rate);
                }
            }

            // Get bitrate in kbps
            const bitrate = format.bit_rate ? Math.round(parseInt(format.bit_rate) / 1000) : 0;

            return {
                success: true,
                info: {
                    duration: parseFloat(format.duration) || 0,
                    fps: Math.round(fps * 100) / 100,
                    hasAudio: !!audioStream,
                    bitrate: bitrate,
                    width: videoStream?.width || 0,
                    height: videoStream?.height || 0,
                    codec: videoStream?.codec_name || 'unknown',
                    audioCodec: audioStream?.codec_name || null,
                },
            };
        } catch (error) {
            console.error('Video probe error:', error);
            return { success: false, error: error.message };
        }
    });

    guard.handle(
        'extractKeyframes',
        [kinds.grantedMediaRead, optional(int(1, 100))],
        async (_event, videoPath, maxFrames = 20) => {
            if (!ffmpegPath) {
                return { success: false, error: 'ffmpeg not available' };
            }

            const os = require('os');
            const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mv-keyframes-'));
            tempDirs.add(tempDir); // cleanupKeyframes may remove only directories main made (G1)

            try {
                // Scene-change detection: extract frames where scene score > 0.3
                const outputPattern = path.join(tempDir, 'frame-%03d.png');
                await runMediaTool(
                    ffmpegPath,
                    [
                        '-i',
                        videoPath,
                        '-vf',
                        `select='gt(scene,0.3)',setpts=N/FRAME_RATE/TB`,
                        '-frames:v',
                        String(maxFrames),
                        '-vsync',
                        'vfr',
                        outputPattern,
                    ],
                    { timeout: 60000 }
                );

                // Read extracted frames
                const files = await fs.readdir(tempDir);
                const framePaths = files
                    .filter((f) => f.endsWith('.png'))
                    .sort()
                    .map((f) => path.join(tempDir, f));

                // Fallback: if scene detection yielded < 3 frames, sample uniformly
                if (framePaths.length < 3) {
                    // Clean up scene-detected frames
                    for (const fp of framePaths) {
                        await fs.unlink(fp).catch(() => {});
                    }

                    // Get duration for uniform sampling
                    let duration = 10; // default fallback
                    if (ffprobePath) {
                        try {
                            const probeResult = await runMediaTool(
                                ffprobePath,
                                [
                                    '-v',
                                    'error',
                                    '-show_entries',
                                    'format=duration',
                                    '-of',
                                    'default=noprint_wrappers=1:nokey=1',
                                    externalToolPath(videoPath),
                                ],
                                { timeout: 10000 } // as the other three: an unanswered probe would hold the run forever
                            );
                            duration = parseFloat(probeResult.stdout.trim()) || 10;
                        } catch (_e) {
                            // Use default duration
                        }
                    }

                    // Extract first, middle, last frames.
                    // Clamp timestamps inside the duration so very short videos don't seek past EOF
                    // (ffmpeg can exit with code 0 yet skip writing the output file in that case).
                    const safeDuration = Math.max(0.1, duration);
                    const timestamps = [0, safeDuration / 2, Math.max(0, safeDuration - 0.1)];
                    const fallbackPaths = [];
                    for (let idx = 0; idx < timestamps.length; idx++) {
                        const outPath = path.join(tempDir, `fallback-${idx}.png`);
                        try {
                            await runMediaTool(
                                ffmpegPath,
                                [
                                    '-ss',
                                    String(timestamps[idx]),
                                    '-i',
                                    videoPath,
                                    '-frames:v',
                                    '1',
                                    '-q:v',
                                    '2',
                                    outPath,
                                ],
                                { timeout: 15000 }
                            );
                            // ffmpeg sometimes exits 0 without writing the file — verify before reporting.
                            // Without this, downstream RawImage.read throws 404 and accumulates native
                            // allocations in transformers.js/ONNX Runtime that the renderer can't see.
                            await fs.access(outPath);
                            fallbackPaths.push(outPath);
                        } catch (_e) {
                            // Skip failed frame (ffmpeg error OR file not written)
                        }
                    }

                    return { success: true, framePaths: fallbackPaths, tempDir };
                }

                // Defense in depth: also verify scene-detected frames exist. Normally they do
                // (readdir saw them), but if ffmpeg races a write or the file is unlinked between
                // readdir and access, we'd otherwise return a broken path.
                const verifiedFramePaths = [];
                for (const fp of framePaths) {
                    try {
                        await fs.access(fp);
                        verifiedFramePaths.push(fp);
                    } catch (_e) {
                        // Skip missing
                    }
                }
                return { success: true, framePaths: verifiedFramePaths, tempDir };
            } catch (error) {
                // Clean up temp dir on error
                await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
                tempDirs.delete(tempDir);
                return { success: false, error: error.message };
            }
        }
    );

    guard.handle('cleanupKeyframes', [kinds.trackedTempDir], async (_event, tempDir) => {
        try {
            await fs.rm(tempDir, { recursive: true, force: true });
            tempDirs.delete(tempDir);
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    // CLIP model IPC handlers
    guard.handle('loadClipModel', [], async (event) => {
        return loadClipModel(event);
    });

    guard.handle('unloadClipModel', [], () => {
        if (clipModelLoading) {
            return { success: false, reason: 'loading' };
        }
        clipProcessor = null;
        clipVisionModel = null;
        clipModelError = null;
        return { success: true };
    });

    guard.handle('extractClipEmbedding', [kinds.grantedMediaRead], async (event, imagePath) => {
        // Load model if needed
        const loadResult = await loadClipModel(event);
        if (!loadResult.success) {
            return { success: false, error: loadResult.error };
        }

        // Capture local refs to survive a concurrent unloadClipModel during await
        const processor = clipProcessor;
        const model = clipVisionModel;
        if (!processor || !model) {
            return { success: false, error: 'CLIP unavailable' };
        }

        try {
            const { RawImage } = await import('@huggingface/transformers');

            // Read the image. A file sharp's strict defaults reject gets a lenient decode (clip-image.js, G3), so a
            // truncated or oversized training image still gets a CLIP vector and no longer blocks the model cache.
            const image = await readClipImage(imagePath, {
                RawImage,
                sharp: require('sharp'),
                warn: (message) => logger.warn('clip', message),
            });

            // Process through CLIP vision encoder
            const inputs = await processor(image);
            const output = await model(inputs);

            // Extract and normalize embedding
            const embedding = output.image_embeds.data;
            const dim = 512;
            const result = new Float32Array(dim);

            let norm = 0;
            for (let i = 0; i < dim; i++) {
                norm += embedding[i] * embedding[i];
            }
            norm = Math.sqrt(norm);
            for (let i = 0; i < dim; i++) {
                result[i] = norm > 0 ? embedding[i] / norm : 0;
            }

            return { success: true, embedding: Array.from(result) };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    guard.handle('extractClipEmbeddingFromBuffer', [kinds.binary], async (event, pngBytes) => {
        // Load model if needed
        const loadResult = await loadClipModel(event);
        if (!loadResult.success) {
            return { success: false, error: loadResult.error };
        }

        // Capture local refs to survive a concurrent unloadClipModel during await
        const processor = clipProcessor;
        const model = clipVisionModel;
        if (!processor || !model) {
            return { success: false, error: 'CLIP unavailable' };
        }

        try {
            const { RawImage } = await import('@huggingface/transformers');

            // Build RawImage from decoded PNG bytes (JXL frame-0) instead of a path
            const blob = new Blob([Buffer.from(pngBytes)], { type: 'image/png' });
            const image = await RawImage.fromBlob(blob);

            // Process through CLIP vision encoder
            const inputs = await processor(image);
            const output = await model(inputs);

            // Extract and normalize embedding
            const embedding = output.image_embeds.data;
            const dim = 512;
            const result = new Float32Array(dim);

            let norm = 0;
            for (let i = 0; i < dim; i++) {
                norm += embedding[i] * embedding[i];
            }
            norm = Math.sqrt(norm);
            for (let i = 0; i < dim; i++) {
                result[i] = norm > 0 ? embedding[i] / norm : 0;
            }

            return { success: true, embedding: Array.from(result) };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    const clipBatchPaths = arrayOf(kinds.grantedOrTempMediaRead, 100); // keyframes or (linked) media
    guard.handle('extractClipEmbeddingBatch', [clipBatchPaths], async (event, imagePaths) => {
        // Load model if needed
        const loadResult = await loadClipModel(event);
        if (!loadResult.success) {
            return { success: false, error: loadResult.error };
        }

        // Capture local refs to survive a concurrent unloadClipModel during await
        const processor = clipProcessor;
        const model = clipVisionModel;
        if (!processor || !model) {
            return { success: false, error: 'CLIP unavailable' };
        }

        try {
            const { RawImage } = await import('@huggingface/transformers');
            const dim = 512;
            const embeddings = [];

            for (const imagePath of imagePaths) {
                try {
                    const image = await RawImage.read(imagePath);
                    const inputs = await processor(image);
                    const output = await model(inputs);

                    const embedding = output.image_embeds.data;
                    const normalized = new Float32Array(dim);
                    let normVal = 0;
                    for (let i = 0; i < dim; i++) {
                        normVal += embedding[i] * embedding[i];
                    }
                    normVal = Math.sqrt(normVal);
                    for (let i = 0; i < dim; i++) {
                        normalized[i] = normVal > 0 ? embedding[i] / normVal : 0;
                    }
                    embeddings.push(Array.from(normalized));
                } catch (err) {
                    console.warn(`CLIP extraction failed for ${imagePath}:`, err.message);
                }
            }

            if (embeddings.length === 0) {
                return { success: false, error: 'No valid embeddings' };
            }

            // Average embeddings
            const averaged = new Float32Array(dim);
            for (const emb of embeddings) {
                for (let i = 0; i < dim; i++) {
                    averaged[i] += emb[i];
                }
            }
            let norm = 0;
            for (let i = 0; i < dim; i++) {
                averaged[i] /= embeddings.length;
                norm += averaged[i] * averaged[i];
            }
            norm = Math.sqrt(norm);
            for (let i = 0; i < dim; i++) {
                averaged[i] = norm > 0 ? averaged[i] / norm : 0;
            }

            return { success: true, embedding: Array.from(averaged), frameCount: embeddings.length };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    // Receive renderer errors for file logging (fire-and-forget). Callers pass a string or
    // { level, message, source }; normalise both (see logger.normalizeRendererLogEntry).
    guard.on('log-renderer-error', (_event, data) => {
        const { level, message, source } = logger.normalizeRendererLogEntry(data);
        const fn = level === 'warn' ? logger.warn : logger.error;
        fn(source, message);
    });

    // Receive renderer perf/diagnostics lines for the persistent perf log (fire-and-forget). Newlines fold and the
    // length is capped, so a line cannot forge another (v2 § 8.7).
    guard.on('log-perf', (_event, message) => {
        logger.logPerf(logger.sanitizeLogText(message ?? '', 2000));
    });

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow().catch((err) => logger.error('window', `Window failed to load: ${err.message}`));
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('will-quit', () => {
    logger.cleanup();
});
