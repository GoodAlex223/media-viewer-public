// Shared harness for tests of what is on screen: the real MediaViewer methods (extracted from media-viewer.js) on a
// made-up page, disk and folder. Not a test file. From the AI Pro hub's checks C13 to C24 (2026-12-30), which each
// carried a copy of it. The page, the load events and the disk are stand-ins: a test fires `load`, `loadedmetadata` or
// `error` itself (`fire`, `finishLoads`), so it says nothing about how long a real file takes.
import { vi } from 'vitest';
import { extract, stubModuleHost } from './feature-cache-harness.js';
import * as CompareQueue from '../compare-queue.js';
import * as LikeOrSkip from '../like-or-skip.js';
import { TournamentManager } from '../tournament.js';

const REAL = `showMedia showSingleMedia showCompareMedia _retryCompareAfterRemoval setupImageHandlers setupVideoHandlers
    setupCompareImageHandlers setupCompareVideoHandlers _bothSidesLoaded cleanupCurrentMedia cleanupCompareMedia
    forceVideoCleanup _redrawAfterFailedMove switchToSingleModeUI switchMode _applyModeSwitch _setModeHighlight
    toggleViewMode nextMedia previousMedia handleLike handleDislike moveCurrentFile handleLeftLike handleLeftDislike
    handleRightLike handleRightDislike moveComparePair moveToSpecialFolder handleCancel _parkFailedUndo _moveBackFromHistory
    _followRestoredFile _reinsertUndonePair _reinsertLoneOfPair _fileFromHistory _captureUndoFields computeAllComparePairs
    computeValidComparePairs bulkPairKey _takeRenderTicket _renderLost _settleRevokedRender _waitForRenderIdle
    _refuseIfFileOpInFlight _refuseIfFolderLoadInFlight _refuseIfNeedsRegrant _tournamentPromptOpen
    _removeFailedFileByPath removeFailedFile removeFileFromList _bulkPairKeysReferencing getMediaIndex isJxl
    revokeJxlObjectURLs showNotification showError showLoadingSpinner hideLoadingSpinner exitTournamentMode showDropZone
    showEmptyStateWithUndo showTournamentPair _runTournamentRenderLoop _renderTournamentPairOnce
    _pruneUnlistedEngineFiles showTournamentPairFast _buildTournamentSide _skipFailedTournamentFile
    _attachTournamentFailureListener _tournamentPickFromSide handleTournamentPick
    handleTournamentDraw handleTournamentSpecial handleTournamentUndo`.split(/\s+/);
const STUBS = `updateCompareUndoButton updateBulkRateButtonsVisibility updateDislikeSkippedButton _updateResortChip
    updateSortPredictionButton stopJxlAnimation fitMediaToScreen updateBasicFileInfo updateFileInfoWithDimensions
    updateCompareFileInfo updateNavigationInfo updateFolderInfo updatePredictionBadges hidePredictionBadges
    prioritizeDisplayedFilesExtraction addMediaOverlayControls hideFileInfo setSortControlsVisible signalUserActivity
    saveBulkRatedFile renderRecentFolders closeRecentFoldersMenu setupVideoProgressTracking startJxlAnimation
    finishJxlCanvasDisplay _refuseUngrantedFolder showFolderCreationDialog _regrantListText refreshFolderGrants
    restoreFeatureCachesFromHistory requestPredictionScores undoBulkRating _undoSkipBatch showTournamentSummaryModal
    showTournamentLeavePrompt enterTournamentMode _logSlowPhase`.split(/\s+/);
// A method that media-viewer.js does not have is left out, so calling it throws, as it would in the app.
const METHODS = Object.fromEntries(REAL.map((name) => [name, extract(name)]).filter(([, fn]) => fn));

const fill = (names, make) => Object.fromEntries(names.split(/\s+/).map((name) => [name, make()]));
export const base = (p) => (p ? p.slice(p.lastIndexOf('/') + 1) : '');
const inPage = (n) => Boolean(n && (n._root || inPage(n.parentNode)));
const byClass = (n, c) => n.children.reduce((hit, k) => hit || (k.classList.contains(c) ? k : byClass(k, c)), null);

export function makeEl(tag, root = false) {
    const classes = new Set();
    let src = '';
    const detach = (c) => {
        if (!c.parentNode) return;
        c.parentNode.children = c.parentNode.children.filter((x) => x !== c);
        c.parentNode = null;
    };
    const el = {
        tagName: tag.toUpperCase(),
        _root: root,
        parentNode: null,
        children: [],
        _listeners: [],
        style: { display: '' },
        textContent: '',
        disabled: false,
        value: '1',
        complete: true, // as a browser's <img> with no address
        readyState: 0,
        error: null,
        pause: vi.fn(),
        load: () => {
            el.readyState = 0;
        },
        remove: () => detach(el),
        classList: {
            add: (...a) => a.forEach((c) => c && classes.add(c)),
            remove: (...a) => a.forEach((c) => classes.delete(c)),
            contains: (c) => classes.has(c),
            toggle: (c, on) => ((on ?? !classes.has(c)) ? classes.add(c) : classes.delete(c)),
        },
        appendChild: (c) => {
            detach(c);
            c.parentNode = el;
            el.children.push(c);
            return c;
        },
        insertBefore: (c, before) => {
            detach(c);
            c.parentNode = el;
            const at = before ? el.children.indexOf(before) : -1;
            el.children.splice(at === -1 ? el.children.length : at, 0, c);
            return c;
        },
        addEventListener: (type, fn, opts) => el._listeners.push({ type, fn, once: Boolean(opts?.once) }),
        removeEventListener: (type, fn) => {
            el._listeners = el._listeners.filter((l) => !(l.type === type && l.fn === fn));
        },
        querySelector: (s) => (s.startsWith('.') ? byClass(el, s.slice(1)) : null),
        removeAttribute: (a) => {
            if (a === 'src') {
                src = '';
                el.complete = true;
                el.readyState = 0;
            }
        },
    };
    Object.defineProperties(el, {
        isConnected: { get: () => inPage(el) },
        firstChild: { get: () => el.children[0] ?? null },
        className: {
            get: () => [...classes].join(' '),
            set: (v) => {
                classes.clear();
                String(v || '')
                    .split(/\s+/)
                    .filter(Boolean)
                    .forEach((c) => classes.add(c));
            },
        },
        src: {
            get: () => src,
            set: (v) => {
                src = v ?? '';
                if (el.tagName === 'IMG') el.complete = !src;
            },
        },
    });
    return el;
}

/** A browser event on `el`, with what the element itself reports by then. */
export function fire(el, type) {
    if (el.tagName === 'IMG' && (type === 'load' || type === 'error')) el.complete = true;
    if (el.tagName === 'VIDEO' && type === 'loadedmetadata') el.readyState = 1;
    if (el.tagName === 'VIDEO' && type === 'error') el.error = { code: 4 };
    for (const l of el._listeners.filter((x) => x.type === type)) {
        const i = el._listeners.indexOf(l);
        if (i === -1) continue;
        if (l.once) el._listeners.splice(i, 1);
        l.fn({ target: el, stopPropagation: () => {} });
    }
}

/** The <img> and <video> elements on the page, in order. */
export function pageMedia(ctx) {
    const walk = (n) => n.children.flatMap((c) => (/IMG|VIDEO/.test(c.tagName) ? [c, ...walk(c)] : walk(c)));
    return walk(ctx.mediaContainer);
}

/** Every file still loading on the page loads now. */
export function finishLoads(ctx) {
    for (const m of pageMedia(ctx)) {
        if (m.tagName === 'IMG' && !m.complete) fire(m, 'load');
        if (m.tagName === 'VIDEO' && m.readyState < 1) fire(m, 'loadedmetadata');
    }
}

/** What the user sees: `a.jpg`, `a.jpg | b.jpg`, or `empty` for a side with no visible file. */
export function screen(ctx) {
    const shown = (n) =>
        n.children
            .filter((c) => /IMG|VIDEO/.test(c.tagName) && c.style.display !== 'none')
            .map((m) => base(m.src))
            .join(',') || 'empty';
    const wrapper = (c) => ctx.mediaContainer.children.find((w) => w.classList.contains(`${c}-media-wrapper`));
    const [left, right] = [wrapper('left'), wrapper('right')];
    return left || right
        ? `${left ? shown(left) : 'none'} | ${right ? shown(right) : 'none'}`
        : shown(ctx.mediaContainer);
}

/** The list on screen, as letters: `a b c d`. */
export const order = (ctx) => ctx.mediaFiles.map((f) => f.name.replace(/\.[^.]+$/, '')).join(' ');

/** Lets the renders' own waits pass, then loads what they put on the page. */
export async function step(ctx, promise, ms = 250) {
    await vi.advanceTimersByTimeAsync(ms);
    await promise;
    finishLoads(ctx);
}

const TYPES = { jpg: 'image/jpeg', jxl: 'image/jxl', mp4: 'video/mp4' };

/**
 * A viewer on `/open` with `names`, and like, dislike and special folders. `ctx.notices` holds the callback of every
 * Remove button offered, `ctx.disk` the paths that exist, `ctx.locked` the paths another program holds, `ctx.moved` the
 * names of the files moved.
 */
export function makeViewer(names, overrides = {}) {
    const files = names.map((name, i) => ({
        name,
        path: `/open/${name}`,
        size: 100 + i,
        mtimeMs: 1000 + i,
        type: TYPES[name.split('.').pop()],
    }));
    const notices = [];
    const ctx = {
        ...Object.fromEntries(STUBS.map((name) => [name, vi.fn()])),
        ...METHODS,
        ...fill(
            'predictionScores featureCache clipCache jxlFrameCache featureMetadata bulkRated _heldBulkRated',
            () => new Map()
        ),
        ...fill(
            `dropZone loadingContainer controls compareControls videoControls fileInfo leftFileInfo rightFileInfo navInfo
            navNext navPrev infoToggleBtn viewModeLabel changeFolderBtn recentFoldersAnchor sortSlot sortPredictionBtn
            resortPredictionBtn playIcon pauseIcon`,
            () => makeEl('div')
        ),
        ...fill(
            `isLoading mediaNavigationInProgress isVideoLoading isBeingCleaned _fileOpInFlight _folderLoadInFlight
            _tournamentRenderDirty isCompareMode isTournamentMode isSortedByPrediction isSortedBySimilarity
            isPredictionSorting isMlEnabled showRatingConfirmations`,
            () => false
        ),
        ...fill(
            `currentMedia _renderTicket _tournamentEntering _tournamentRenderLoop _mediaPathIndex _mediaPathIndexSource
            leftMedia rightMedia leftMediaWrapper rightMediaWrapper compareLeftFile compareRightFile _restoredPairFiles
            mlWorker`,
            () => null
        ),
        ...fill(
            'moveHistory videoEventListeners videoEventListenersLeft videoEventListenersRight tournamentChrome',
            () => []
        ),
        mediaFiles: files,
        originalMediaFiles: [...files],
        currentIndex: 0,
        mlComparePairIndex: 0,
        _orderGeneration: 0,
        baseFolderPath: '/open',
        customLikeFolder: '/like',
        customDislikeFolder: '/dislike',
        customSpecialFolder: '/special',
        areFoldersConfigured: () => true,
        bulkRatedPairs: new Set(),
        folderNeedsRegrant: new Set(),
        folderUnreachable: new Set(),
        _tournamentRestoreFailures: new WeakMap(),
        sorting: { isRunning: () => false },
        moduleHost: stubModuleHost(),
        likeOrSkip: { recordSkip: vi.fn(), forget: vi.fn() },
        volumeSlider: { value: '1' },
        zoom: { reset: vi.fn(), attachToMedia: vi.fn(), hideAllPopovers: vi.fn(), removePopover: vi.fn() },
        fullscreen: { cleanup: vi.fn(), toggle: vi.fn() },
        mediaContainer: makeEl('div', true),
        notifier: {
            show: vi.fn((_message, _type, opts) => {
                if (opts?.actionButton === 'Remove') notices.push(opts.actionCallback);
            }),
        },
        decodeJxl: vi.fn(async () => ({ frames: [{ pngBytes: new Uint8Array([1]) }] })),
        jxlFrameToObjectURL: vi.fn(() => 'blob:/b.jxl'),
        notices,
        disk: new Set(files.map((f) => f.path)),
        locked: new Set(),
        moved: [],
        ...overrides,
    };
    ctx.tournament = new TournamentManager(ctx);
    current = ctx;
    return ctx;
}

let current = null; // the viewer whose disk main answers from
let quiet = []; // the app's own console lines about the failures the tests cause
const saved = new Map();
const setGlobal = (name, value) => {
    saved.set(name, name in globalThis ? { value: globalThis[name] } : null);
    globalThis[name] = value;
};

/** For beforeEach: fake timers, the page's globals, and a main process that moves files on the made-up disk. */
export function installPage() {
    vi.useFakeTimers();
    quiet = ['log', 'warn', 'error'].map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    const byId = fill('tournamentProgress tournamentTiers tournamentUndoBtn tournamentOverlay', () => makeEl('div'));
    setGlobal('CompareQueue', CompareQueue);
    setGlobal('LikeOrSkip', LikeOrSkip);
    setGlobal('MediaUrl', { toMediaUrl: (p) => `media://${p}` });
    setGlobal('TOURNAMENT_RESTORE_MAX_ATTEMPTS', 2);
    setGlobal('document', {
        createElement: (tag) => makeEl(tag),
        getElementById: (id) => byId[id] ?? null,
        querySelectorAll: () => [],
    });
    setGlobal('window', {
        electronAPI: {
            checkFileExists: vi.fn(async (p) => current.disk.has(p)),
            checkFolderExists: vi.fn(async () => true),
            writeTournamentState: vi.fn(async () => ({ success: true })),
            logError: vi.fn(),
            path: { basename: base, dirname: (p) => p.slice(0, p.lastIndexOf('/')) },
            moveFile: vi.fn(async ({ sourcePath, targetFolder, fileName }) => {
                const { disk, locked, moved } = current;
                if (locked.has(sourcePath)) return { success: false, error: 'EBUSY' };
                if (!disk.has(sourcePath)) return { success: false, error: 'ENOENT' };
                // As main: an existing name is never replaced.
                const [, stem, ext] = fileName.match(/^(.*?)(\.[^.]*)?$/);
                let targetPath = `${targetFolder}/${fileName}`;
                for (let n = 1; disk.has(targetPath); n++) targetPath = `${targetFolder}/${stem} (${n})${ext ?? ''}`;
                disk.delete(sourcePath);
                disk.add(targetPath);
                moved.push(fileName);
                return { success: true, targetPath };
            }),
        },
    });
}

/** For afterEach. */
export function removePage() {
    current?.tournament.cancelPending();
    current = null;
    quiet.forEach((spy) => spy.mockRestore());
    vi.clearAllTimers();
    vi.useRealTimers();
    for (const [name, had] of saved) {
        if (had) globalThis[name] = had.value;
        else delete globalThis[name];
    }
    saved.clear();
}
