import { FullscreenManager } from './fullscreen.js';
import { ZoomManager } from './zoom.js';
import { TournamentManager } from './tournament.js';
import { MlTrainingManager } from './ml-training.js';
import { FeatureCacheStore } from './feature-cache-store.js';
import { CoalescingSaver } from './coalescing-saver.js';
import * as LikeOrSkip from './like-or-skip.js';
import * as CompareQueue from './compare-queue.js';
import * as RecentFolders from './recent-folders.js';
import * as SimilaritySort from './similarity-sort.js';
import * as MediaUrl from './media-url.js';
import * as MainThreadHash from './main-thread-hash.js';
import * as HashPool from './hash-pool.js';
import * as HashParity from './hash-parity.js';
import { Notifier } from './core/notifications.js';
import { ModuleHost } from './core/module-host.js';
import { ModulesPanel } from './core/modules-panel.js';

const DEFAULT_SHORTCUTS = {
    single: {
        like: 'KeyQ',
        dislike: 'KeyW',
        next: 'KeyS',
        previous: 'KeyA',
        undo: 'Ctrl+KeyA',
        // Additive (G1), matching compare/tournament's leftSpecial: no loadShortcuts version bump —
        // _mergeModeShortcuts leaves it unbound if a stored single-mode remap already holds Digit1.
        special: 'Digit1',
        // Additive (G2 like-or-skip), mirroring compare's F = Both bad: no loadShortcuts version bump —
        // _mergeModeShortcuts leaves it unbound if a stored single-mode remap already holds KeyF.
        dislikeSkipped: 'KeyF',
    },
    compare: {
        leftLike: 'KeyQ',
        leftDislike: 'KeyW',
        rightLike: 'KeyE',
        rightDislike: 'KeyR',
        next: 'KeyS',
        previous: 'KeyA',
        undo: 'Ctrl+KeyA',
        bothGood: 'KeyD',
        bothBad: 'KeyF',
        // Mirrors the tournament block below so 1/2 mean "this side to the special folder"
        // in both two-up modes. Additive keys, so no loadShortcuts version bump is needed:
        // a stored object that predates them falls through to these defaults via Object.assign.
        leftSpecial: 'Digit1',
        rightSpecial: 'Digit2',
    },
    tournament: {
        // Like/dislike handlers are tournament-aware (see _tournamentPickFromSide)
        // so reuse the same Q/W/E/R layout as Compare Mode for muscle memory.
        leftLike: 'KeyQ',
        leftDislike: 'KeyW',
        rightLike: 'KeyE',
        rightDislike: 'KeyR',
        bothWin: 'KeyD',
        bothLose: 'KeyF',
        undo: 'Ctrl+KeyA',
        leftSpecial: 'Digit1',
        rightSpecial: 'Digit2',
    },
};

const ACTION_LABELS = {
    like: 'Like media',
    dislike: 'Dislike media',
    next: 'Next media',
    previous: 'Previous media',
    undo: 'Undo last move',
    special: 'Move to special folder',
    dislikeSkipped: 'Dislike all skipped',
    leftLike: 'Left media Like',
    leftDislike: 'Left media Dislike',
    rightLike: 'Right media Like',
    rightDislike: 'Right media Dislike',
    leftSpecial: 'Left to special folder',
    rightSpecial: 'Right to special folder',
    bothGood: 'Both media good',
    bothBad: 'Both media bad',
    bothWin: 'Both win (tie up)',
    bothLose: 'Both lose (tie down)',
};

// Actions a held key may auto-repeat. Everything else — every rating, special and bulk action,
// tournament picks and draws, and undo — fires once per physical press: a held Q used to move
// files at the OS key-repeat rate (~30/s, G1). Navigation is the one place hold-to-repeat is wanted.
const REPEATABLE_ACTIONS = new Set(['next', 'previous']);

const CLIP_UNLOAD_DELAY_MS = 30000; // grace period before unloading the CLIP model after extraction

// Cumulative failed disk restores of the SAME tournament `special` undo entry (not a
// consecutive-attempts streak — see _tournamentRestoreFailures below) before the entry is
// discarded. 1 would let a transient lock (antivirus, network drive) cost the user an undo;
// leaving it forever wedges the stack, since every later press retries the same absent path.
const TOURNAMENT_RESTORE_MAX_ATTEMPTS = 2;

class MediaViewer {
    constructor() {
        this.mediaFiles = [];
        // Cached path→index map for O(1) tournament pair lookup; rebuilt when mediaFiles changes.
        this._mediaPathIndex = null;
        this._mediaPathIndexSource = null;
        this.currentIndex = 0;
        this.currentMedia = null;
        this.currentFolderPath = '';
        this.baseFolderPath = '';
        this.moveHistory = [];
        this.isLoading = false;
        // Per-entry failure count for tournament `special` undo restores. WeakMap, not a field on
        // the entry: `meta` is the only renderer-owned field on an engine entry, and this is
        // collected automatically when the entry leaves the stack.
        // CUMULATIVE per entry lifetime, not a consecutive-attempts streak: nothing resets it except
        // the entry leaving the stack (a successful undo pops it; the second failure drops it). An
        // entry that fails once, survives while unrelated picks/draws/specials come and go, and only
        // later fails again is dropped on that second failure even though it reads to the user as a
        // fresh attempt — intended, since it bounds total attempts against a permanently-broken path.
        this._tournamentRestoreFailures = new WeakMap();
        // Tournament render owner state (G3) — see showTournamentPair.
        this._tournamentRenderLoop = null;
        this._tournamentRenderDirty = false;
        this.isVideoLoading = false;
        this.videoEventListeners = []; // Track video event listeners for proper cleanup
        this.mediaNavigationInProgress = false; // Prevent overlapping navigation
        this._renderTicket = null; // the render allowed to draw; null once the list it read is gone (_renderLost)
        this._tournamentEntering = null; // the token of Tournament entry's or Start's wait: cursor reset, nothing drawn
        this.isBeingCleaned = false; // Flag to prevent error notifications during cleanup
        // Held by every file-acting method (moveCurrentFile, moveToSpecialFolder, handleCancel — and
        // moveComparePair, applyBulkRating, dislikeSkippedFiles) from before its first await until its
        // finally. Any other file action that arrives meanwhile is refused (G1), and so are the header
        // actions (switchMode, both sort handlers except the similarity sort's Cancel, loadFolder,
        // switchToFolder — the change-folder button and the header recent-folders menu — and a recent-folder
        // open), the tournament summary's Apply/Discard and the load-error Remove — G2/G4, through
        // _refuseIfFileOpInFlight().
        // Not isLoading: render handlers clear that at first paint, and showMedia() itself returns early on it.
        this._fileOpInFlight = false;
        // Like-or-skip (G2): the files passed with Next while the AI order is on screen, and that token
        // itself (likeOrSkip.active). Changed only by _onOrderChanged, nextMedia, removeFileFromList and
        // _undoSkipBatch (likeOrSkip.restore) (spec §§ 4–5, 7).
        this.likeOrSkip = new LikeOrSkip.SkipTracker();
        // Bumped by _onOrderChanged, i.e. by every method that puts a new ORDER of mediaFiles on screen
        // (reassigns it). In-place insertions and removals by moves and undos do not bump it. A batch undo
        // restores exact positions only when no new order was applied since the batch (spec § 7).
        this._orderGeneration = 0;
        // The out-of-date mark (G2 spec § 8): a snapshot of moveHistory's entry references taken when the
        // AI order on screen was computed (null off the AI order). _pendingStaleMark is the snapshot a
        // running sort took before training; _onOrderChanged commits it when the result applies.
        this._staleMark = null;
        this._pendingStaleMark = null;

        // Compare mode state
        this.isCompareMode = false;
        this.leftMedia = null;
        this.rightMedia = null;
        this.leftMediaWrapper = null;
        this.rightMediaWrapper = null;
        this.hiddenMediaIndices = []; // Indices of media that were not rated
        this.videoEventListenersLeft = [];
        this.videoEventListenersRight = [];

        // Visual similarity state
        this.perceptualHashes = new Map(); // Map<filePath, hash>
        this._hashCacheMergedFolder = null; // the folder whose hash cache file memory already holds (PR #85 #20)
        this.isSortedBySimilarity = false;
        this.originalMediaFiles = []; // Backup of original order
        this.isComputingHashes = false;
        this.sortAbortController = null;
        // Bumped per similarity run and by _invalidateSimilarityRun (every folder load, both Restore Order paths,
        // Tournament entry, the AI sort's start): a run, or a Show, that sees it move is stale. Each bump also aborts
        // the gen's controller, so a placement's hash pool stops with it (_bumpSimilarityRunGen)
        this._similarityRunGen = 0;
        this._similarityGenAbort = new AbortController();
        // True from a similarity run's commit until its finally: a Sort press then can no longer cancel anything (#8)
        this._similarityRunCommitted = false;
        this._similarityOffer = null; // { entry, element }: a computed similarity order waiting on its sticky "Show"
        // MV_HASH_PARITY=1 (main loads ?hashParity=1): every similarity sort is the parity check instead (spec § 9.1)
        this.hashParityMode = HashParity.readParityFlag(globalThis.location?.search ?? '');
        this.lastHashParityReport = null; // the last parity run's report, left on the viewer for the E2E (B5)
        this.progressNotification = null; // Reusable progress notification
        this.sortAlgorithm = localStorage.getItem('sortAlgorithm') || 'vptree'; // 'vptree', 'mst', or 'simple'
        this.sortingWorker = null; // Web Worker for sorting to prevent UI freeze

        // JXL decode state (module Web Worker)
        this.jxlWorker = null;
        this.jxlFrameCache = new Map(); // filePath -> { frames (grows in place), width, height, animated, numLoops, frameCount, complete, whenComplete }
        this._jxlReqId = 0;
        this._hashJxlTail = Promise.resolve(); // the queue of hash-initiated JXL decodes (_decodeJxlForHash)
        this._jxlPending = new Map(); // id -> { entry, resolveFirst, rejectFirst, resolveComplete, rejectComplete }
        this._jxlReady = null;
        this._jxlResolveReady = null;
        this._jxlRejectReady = null;
        // NOTE: _jxlObjectURLs is shared across single + both compare sides. Safe only because
        // compare always cleans + re-renders BOTH sides together; a future per-side re-render
        // must scope URL revocation per side to avoid blanking the still-displayed side.
        this._jxlObjectURLs = null; // Set<string> of active object URLs for decoded JXL frames
        this._jxlAnimToken = null; // identity token for the active animated-JXL playback loop
        this._jxlAnimTimer = null; // setTimeout handle for the next animation frame

        // ML Prediction state
        this.mlWorker = null;
        this.featureCache = new Map(); // Map<filePath, Float32Array>
        this.clipCache = new Map(); // Map<filePath, Float32Array(512)>
        this.featureMetadata = new Map(); // Map<filePath, {size: number, mtime: number}>
        this.predictionScores = new Map(); // Map<filePath, number (0-1)>
        this.mlModelState = null; // Persisted model weights
        this.isMlEnabled = localStorage.getItem('mlPredictionEnabled') !== 'false';
        this.enableClipFeatures = localStorage.getItem('enableClipFeatures') !== 'false';
        this.showPredictionBadges = localStorage.getItem('showPredictionBadges') !== 'false';
        this.isSortedByPrediction = false;
        this.mlStats = null; // Current model statistics

        // Versions reported by the workers that own them — never re-declared here, so they
        // cannot drift from the code they describe. Populated by initComplete and by the
        // feature pool's getVersion probe.
        this._mlWorkerVersions = { mlModelVersion: 0, trainingConfigVersion: 0 };
        this._featureExtractorVersion = 0;
        // Pending _runWorkerTraining/_runWorkerInit resolvers, settled (by reference identity)
        // in handleMlWorkerMessage's trainComplete/initComplete cases.
        this._trainingCompleteCallback = null;
        this._initCompleteCallback = null;
        // initializeMlWorker()'s own startup-handshake promise resolver — settled by ANY
        // initComplete (see handleMlWorkerMessage), distinct from _initCompleteCallback above.
        this._mlWorkerInitResolve = null;

        // The source folder's .feature_cache.json, one folder visit at a time (feature-cache-store.js). loadFolder
        // and _switchToFolderNow end and begin the visits; every extraction result goes through putFeature/putClip
        // with the visit its work started in.
        this.featureCacheStore = new FeatureCacheStore({
            io: {
                open: (p) => window.electronAPI.featureCacheOpen(p),
                chunk: (o, l) => window.electronAPI.featureCacheChunk(o, l),
                close: () => window.electronAPI.featureCacheClose(),
                writeOpen: (p, h) => window.electronAPI.featureCacheWriteOpen(p, h),
                writeChunk: (e) => window.electronAPI.featureCacheWriteChunk(e),
                writeClose: () => window.electronAPI.featureCacheWriteClose(),
            },
            getMaps: () => ({
                featureCache: this.featureCache,
                clipCache: this.clipCache,
                featureMetadata: this.featureMetadata,
            }),
            getMediaFiles: () => this.mediaFiles,
            getConfig: () => ({ featureCacheVersion: MediaViewer.FEATURE_CACHE_VERSION }),
            basename: (p) => window.electronAPI.path.basename(p),
            logError: (msg) => window.electronAPI?.logError?.(msg),
            notify: (msg, level) => this.showNotification(msg, level),
        });

        this.mlTraining = new MlTrainingManager({
            loadFolder: (p) => window.electronAPI.loadFolder(p),
            // useHostCache:false — the manager extracts LIKE/DISLIKE-folder files, which must
            // never enter the source folder's featureCache/featureMetadata (design doc § 4.1).
            // Applied at the injection point rather than per call site so the invariant is
            // "the manager never writes the host's maps," with no exceptions to audit. The one
            // thing this gives up is warming the host cache for a bulk-rated SOURCE file the
            // manager happens to extract (a legitimate direction, per § 3.1) — in practice a
            // no-op, since the sort's Phase 1 hydrates featureCache before ensureTrainedModel
            // runs and Phase 2 extracts anything still missing.
            computeFeatures: (p, info) => this.computeFeatures(p, info, { useHostCache: false }),
            extractClipEmbedding: (p) => this.extractClipEmbedding(p),
            trainModel: (liked, disliked, seed) => this._runWorkerTraining(liked, disliked, seed),
            loadModelState: (modelState) => this._runWorkerInit(modelState),
            getConfig: () => ({
                customLikeFolder: this.customLikeFolder,
                customDislikeFolder: this.customDislikeFolder,
                enableClipFeatures: this.enableClipFeatures,
                versions: {
                    mlModelVersion: this._mlWorkerVersions.mlModelVersion,
                    featureCacheVersion: MediaViewer.FEATURE_CACHE_VERSION,
                    featureVersion: this._featureExtractorVersion,
                    trainingConfigVersion: this._mlWorkerVersions.trainingConfigVersion,
                },
            }),
            getBulkRatedContext: () => ({
                bulkRated: this.bulkRated,
                mediaFiles: this.mediaFiles,
                featureCache: this.featureCache,
                clipCache: this.clipCache,
            }),
            cacheIo: {
                acquireLock: () => this.featureCacheStore.acquireLock(),
                open: (p) => window.electronAPI.featureCacheOpen(p),
                chunk: (o, l) => window.electronAPI.featureCacheChunk(o, l),
                close: () => window.electronAPI.featureCacheClose(),
                writeOpen: (p, h) => window.electronAPI.featureCacheWriteOpen(p, h),
                writeChunk: (e) => window.electronAPI.featureCacheWriteChunk(e),
                writeClose: () => window.electronAPI.featureCacheWriteClose(),
            },
            modelCache: {
                read: () => window.electronAPI.readMlModelCache(),
                write: (store) => window.electronAPI.writeMlModelCache(store),
            },
            onProgress: (p) => this.updateSortProgress(p),
            logError: (msg) => window.electronAPI?.logError?.(msg),
            logPerf: (line) => window.electronAPI?.logPerf?.(line),
            notify: (msg, level) => this.showNotification(msg, level),
        });

        this.compareLeftFile = null; // Current left file in compare mode (highest score)
        this.compareRightFile = null; // Current right file in compare mode (lowest score)
        this.mlComparePairIndex = 0; // Index for ML pair selection (0 = highest vs lowest)
        // Corrective training: filename -> 'good' | 'bad'; with _heldBulkRated, the per-folder .bulk_rated.json
        this.bulkRated = new Map();
        this._heldBulkRated = new Map(); // labels of files in the folder but not the list: saved, never trained on

        // Exact two-file combos already bulk-rated together, keyed by bulkPairKey(). Session-only
        // (spec G3 D2): reset empty on each folder load, never persisted. Suppresses re-showing the
        // same pair in AI-sorted compare.
        this.bulkRatedPairs = new Set();
        // saveBulkRatedFile's once-per-visit warning: loadFolder makes a new one per visit, and a save keeps the one of
        // the visit it started in, so a late failure warns for its own folder (PR #87 review #8)
        this._bulkRatedSaveWarning = { warned: false };
        this._bulkRatedSaver = new CoalescingSaver((folder, payload) => this._writeBulkRated(folder, payload));
        this._bulkRatedUnread = false; // this visit's read failed: saving would replace ratings it never saw
        this._closeSaveInFlight = false; // a close is saving what it owes
        this._closeSaveNoteShown = false; // and has said so: a second close now quits at once
        this._leaveChoiceMade = false; // the leave prompt is writing the user's choice: a further close quits at once

        // CLIP model state (main process IPC)
        this.clipWorkerReady = false;
        this.clipModelDownloading = false;

        // Feature extraction worker pool state
        this.featureWorkers = []; // Array of Worker instances
        const savedWorkerCount = parseInt(localStorage.getItem('featureWorkerCount'), 10);
        this.featureWorkerCount = savedWorkerCount >= 1 && savedWorkerCount <= 8 ? savedWorkerCount : 4;

        this.featureTaskQueue = []; // Priority queue of pending tasks
        this.featurePendingTasks = new Map(); // Map<taskId, {resolve, reject, filePath, retries}>
        this.featureTaskIdCounter = 0; // Incrementing task ID
        this.isBackgroundExtracting = false;
        this.backgroundExtractionAbort = null; // AbortController for cancellation
        this.extractionStartTime = null; // Date.now() when extraction starts
        this.extractionCompletionTimes = []; // Rolling window of completion timestamps
        this.extractionRunId = 0; // Generation counter for cancel-then-restart safety
        this.sortRunId = 0; // Generation counter — ignores a stale/cancelled ML sortComplete.
        this._mlSortResolve = null;
        this._mlSortReject = null;
        this.isPredictionSorting = false; // re-entrancy guard for handleSortByPrediction
        this.extractionProgressSink = null; // when set, extraction reports here instead of its own indicator
        this.clipProgressSink = null; // when set, CLIP download % reports here as well as its toasts
        this.extractionPaused = false; // True while user is navigating/rating
        this.extractionResumeResolve = null; // Resolves awaitExtractionGate() when paused
        this.extractionResumeTimer = null; // setTimeout handle for 2s idle resume
        this.clipUnloadTimer = null; // setTimeout handle for 30s CLIP model unload after extraction
        this.clipLeases = 0; // >0 while a CLIP-consuming operation is in flight; blocks the unload
        this._extractionLastCurrent = 0; // Last known current count for paused redisplay
        this._extractionLastTotal = 0; // Last known total count for paused redisplay
        this._extractionCachedCount = 0; // Cached file count for progress display

        // User settings
        this.showRatingConfirmations = localStorage.getItem('showRatingConfirmations') !== 'false'; // default: true
        this.autoCloseErrors = localStorage.getItem('autoCloseErrors') === 'true'; // default: false
        this.customLikeFolder = localStorage.getItem('customLikeFolder') || '';
        this.customDislikeFolder = localStorage.getItem('customDislikeFolder') || '';
        this.customSpecialFolder = localStorage.getItem('customSpecialFolder') || '';
        // Recently opened folders (G4): validated and clamped like the prefs above; a corrupted value reads as an
        // empty list. Hygiene only — main's grant check on every folder IPC is the boundary (spec § 5).
        this.recentFolders = RecentFolders.parseRecentFolders(localStorage.getItem('recentFolders'));
        this._recentMenuCleanup = null; // set exactly while #recentFoldersMenu is open: removes its listeners
        this._recentOpenInFlight = null; // the path whose click openRecentFolder is resolving: other clicks are ignored
        this._folderIntentGen = 0; // +1 as a folder is chosen or loaded; openRecentFolder compares it across awaits
        this._folderLoadInFlight = false; // loadFolder is running: another folder change is refused (PR #81 review #1)
        // G1 re-pick: which saved folders main has not granted ('like' | 'dislike' | 'special'),
        // filled by refreshFolderGrants(). A Browse or Clear bumps the generation so a query
        // already in flight cannot re-mark the folder the user just picked.
        this.folderNeedsRegrant = new Set();
        // Granted, but nothing on the path resolves right now (its drive is absent): refused with
        // a "check the drive" notice rather than a re-confirm one (review M-b).
        this.folderUnreachable = new Set();
        this._grantRefreshGen = 0;
        this._grantRefresh = null; // the in-flight grant query (single-flight, deep review #3)
        this._grantRefreshQueued = null;
        this.shortcuts = this.loadShortcuts();
        this.shortcutReverseMap = this.buildReverseMap();
        this._listeningState = null;
        this._listeningHandler = null;
        this.renderShortcutRows();
        this.attachShortcutKeyListeners();

        // Tournament manager (v2.0 module pattern — instantiated before fullscreen because
        // its setup is lightweight and there's no cross-dependency)
        this.tournament = new TournamentManager(this);
        this.isTournamentMode = false;

        // Fullscreen manager (v2.0 module pattern — stateful manager with callbacks)
        this.fullscreen = new FullscreenManager({
            isZoomed: (wrapper) => this.zoom.isWrapperZoomed(wrapper),
            pauseOtherVideos: (wrapper) => {
                if (this.leftMedia && this.leftMedia.tagName === 'VIDEO' && this.leftMediaWrapper !== wrapper) {
                    this.leftMedia.pause();
                }
                if (this.rightMedia && this.rightMedia.tagName === 'VIDEO' && this.rightMediaWrapper !== wrapper) {
                    this.rightMedia.pause();
                }
            },
        });

        // Zoom manager (v2.0 module pattern — stateful manager with callbacks)
        this.zoom = new ZoomManager({
            getMediaElement: (target) => {
                if (target === 'left') return this.leftMedia;
                if (target === 'right') return this.rightMedia;
                return this.currentMedia;
            },
            isCompareMode: () => this.isCompareMode,
            createIcons: (root) => {
                if (typeof lucide !== 'undefined') {
                    lucide.createIcons({ root });
                }
            },
        });

        this.initializeElements();
        // v2 P1a: the module host fetches main's module list and activates the enabled modules, not awaited here. A
        // folder load waits for it (loadFolder), so its first visit reaches every module that started.
        this.moduleHost = new ModuleHost({
            api: window.electronAPI,
            notify: (...args) => this.showNotification(...args),
            getFiles: () => this.mediaFiles,
        });
        this.modules = this.moduleHost.testApis; // each active module's testApi (E2E)
        // F1's Modules section (core/modules-panel.js): rows once the host is ready; Restart runs the close flow.
        this.modulesPanel = new ModulesPanel({
            root: document.getElementById('modulesSection'),
            api: window.electronAPI,
            notify: (...args) => this.showNotification(...args),
            getList: () => this.moduleHost.list(),
            outcomeOf: (id) => this.moduleHost.outcome(id),
            requestRestart: () => this._requestRestart(),
        });
        this.moduleHost.start().then(() => this.modulesPanel.render());
        this.setupEventListeners();
        this.setupHeaderVisibility();
        this.setupFileInfoVisibility();
        this.setupControlsVisibility();
        this.updateRatingButtonsState();
        this.updateSpecialButtonsState();
        // The drop zone is visible at startup (index.html), so its recent-folders list renders now (G4).
        this.renderRecentFolders();
        // After initializeElements(): loadShortcuts runs far earlier in this constructor, before
        // the notification container exists, so the report is deferred to here.
        this._reportShortcutCollisions();
        // Folders saved before G1 are not granted in main: mark them and say so once. Not
        // awaited (never rejects); a move or AI sort checks the marks synchronously.
        this.refreshFolderGrants({ notify: true });
        // ML worker and feature pool are initialized lazily when user clicks "Sort by Prediction"

        if (!window.electronAPI) {
            console.error('Electron API not available');
            this.showError("Electron API not available. Please make sure you're running this in Electron.");
        }

        // Global error handlers — forward uncaught errors to main process log
        window.onerror = (msg, url, line, col, _err) => {
            const message = `${msg} at ${url}:${line}:${col}`;
            if (window.electronAPI && window.electronAPI.logError) {
                window.electronAPI.logError({ level: 'error', message, source: 'renderer' });
            }
        };

        window.addEventListener('unhandledrejection', (event) => {
            const message = `Unhandled promise rejection: ${event.reason}`;
            if (window.electronAPI && window.electronAPI.logError) {
                window.electronAPI.logError({ level: 'error', message, source: 'renderer' });
            }
        });
    }

    initializeElements() {
        this.dropZone = document.getElementById('dropZone');
        this.fileInfo = document.getElementById('fileInfoPanel');
        this.fileName = document.getElementById('fileName');
        this.fileDetails = document.getElementById('fileDetails');
        this.infoToggleBtn = document.getElementById('infoToggleBtn');
        this.fileInfoClose = document.getElementById('fileInfoClose');
        this.folderInfo = document.getElementById('folderInfo');
        this.controls = document.getElementById('controls');
        this.likeBtn = document.getElementById('likeBtn');
        this.dislikeBtn = document.getElementById('dislikeBtn');
        this.dislikeSkippedBtn = document.getElementById('dislikeSkippedBtn');
        this.cancelBtn = document.getElementById('cancelBtn');
        this.navInfo = document.getElementById('navInfo');
        this.mediaIndex = document.getElementById('mediaIndex');
        this.videoControls = document.getElementById('videoControls');
        this.playPauseBtn = document.getElementById('playPauseBtn');
        this.playIcon = document.getElementById('playIcon');
        this.pauseIcon = document.getElementById('pauseIcon');
        this.volumeSlider = document.getElementById('volumeSlider');
        this.progressSlider = document.getElementById('progressSlider');
        this.currentTime = document.getElementById('currentTime');
        this.totalTime = document.getElementById('totalTime');
        this.skipBackwardBtn = document.getElementById('skipBackwardBtn');
        this.skipForwardBtn = document.getElementById('skipForwardBtn');
        this.header = document.getElementById('header');
        this.notificationContainer = document.getElementById('notificationContainer');
        this.notifier = new Notifier({
            container: this.notificationContainer,
            autoCloseErrors: () => this.autoCloseErrors,
        });
        this.mediaContainer = document.querySelector('.media-container');
        this.loadingContainer = document.getElementById('loadingContainer');
        this.navPrev = document.getElementById('navPrev');
        this.navNext = document.getElementById('navNext');
        this.changeFolderBtn = document.getElementById('changeFolderBtn');
        this.recentFoldersDrop = document.getElementById('recentFoldersDrop');
        this.recentFoldersAnchor = document.getElementById('recentFoldersAnchor');
        this.recentFoldersBtn = document.getElementById('recentFoldersBtn');
        this.recentFoldersMenu = document.getElementById('recentFoldersMenu');
        this.helpBtn = document.getElementById('helpBtn');

        // Special folder button (single mode)
        this.specialBtn = document.getElementById('specialBtn');

        // Compare mode elements
        this.viewModeBtn = document.getElementById('viewModeBtn');
        this.viewModeLabel = document.getElementById('viewModeLabel');
        this.compareControls = document.getElementById('compareControls');
        this.leftLikeBtn = document.getElementById('leftLikeBtn');
        this.leftDislikeBtn = document.getElementById('leftDislikeBtn');
        this.rightLikeBtn = document.getElementById('rightLikeBtn');
        this.rightDislikeBtn = document.getElementById('rightDislikeBtn');
        this.leftSpecialBtn = document.getElementById('leftSpecialBtn');
        this.rightSpecialBtn = document.getElementById('rightSpecialBtn');
        this.cancelBtnCompare = document.getElementById('cancelBtnCompare');
        this.bothGoodBtn = document.getElementById('bothGoodBtn');
        this.bothBadBtn = document.getElementById('bothBadBtn');

        // Compare mode file info panels
        this.leftFileInfo = document.getElementById('leftFileInfo');
        this.leftFileName = document.getElementById('leftFileName');
        this.leftFileDetails = document.getElementById('leftFileDetails');
        this.leftFileInfoToggle = document.getElementById('leftFileInfoToggle');
        this.rightFileInfo = document.getElementById('rightFileInfo');
        this.rightFileName = document.getElementById('rightFileName');
        this.rightFileDetails = document.getElementById('rightFileDetails');
        this.rightFileInfoToggle = document.getElementById('rightFileInfoToggle');

        // Visual similarity button
        this.sortSimilarityBtn = document.getElementById('sortSimilarityBtn');
        this.sortAlgorithmSelect = document.getElementById('sortAlgorithmSelect');
        this.sortSettings = document.getElementById('sortSettings');
        this.sortKValueInput = document.getElementById('sortKValue');

        // Set initial values from localStorage
        if (this.sortAlgorithmSelect) {
            this.sortAlgorithmSelect.value = this.sortAlgorithm;
        }
        if (this.sortKValueInput) {
            const savedK = localStorage.getItem('sortKValue');
            this.sortKValueInput.value = savedK || '500';
        }

        // Show/hide K settings based on algorithm
        this.updateSortSettingsVisibility();

        // ML Prediction button
        this.sortPredictionBtn = document.getElementById('sortPredictionBtn');
        this.resortPredictionBtn = document.getElementById('resortPredictionBtn');

        // Zoom popover controls
        this.zoom.init();
    }

    updateSortSettingsVisibility() {
        if (!this.sortSettings) return;
        // Sorting is disabled in tournament mode — keep the K settings hidden.
        if (this.isTournamentMode) {
            this.sortSettings.style.display = 'none';
            return;
        }

        // Show K settings only for Simple algorithm
        if (this.sortAlgorithm === 'simple') {
            this.sortSettings.style.display = 'inline-flex';
        } else {
            this.sortSettings.style.display = 'none';
        }
    }

    areFoldersConfigured() {
        return this.customLikeFolder && this.customDislikeFolder;
    }

    // The title suffix for a like/dislike folder main has not granted (G1 re-pick) or cannot reach: such a
    // button stays enabled — a click explains the refusal — and its title says so. '' otherwise.
    _folderStateSuffix(list) {
        if (this.folderNeedsRegrant?.has(list)) {
            return ' — folder needs re-confirming (F1)';
        }
        if (this.folderUnreachable?.has(list)) {
            return ' — folder not reachable';
        }
        return '';
    }

    // Sole runtime owner of the six static like/dislike titles: overwrites index.html's at init,
    // on every like/dislike-folder browse/clear, from saveShortcut/resetShortcuts, and from
    // refreshFolderGrants when a re-confirm mark changes (G1). Ends by refreshing #dislikeSkippedBtn (G2).
    updateRatingButtonsState() {
        const enabled = this.areFoldersConfigured();
        const tooltip = enabled ? '' : 'Configure like/dislike folders in Settings (F1)';
        // Hotkeys come from the live bindings (G1). The single-mode titles once read
        // 'Arrow Up'/'Arrow Down' — wrong even with the default Q/W.
        // A folder main has not granted (G1 re-pick) stays enabled — a click explains the refusal —
        // and says so here (_folderStateSuffix).
        const title = (label, mode, action, list) =>
            enabled ? label + this._shortcutSuffix(mode, action) + this._folderStateSuffix(list) : tooltip;

        // Single mode buttons
        if (this.likeBtn) {
            this.likeBtn.disabled = !enabled;
            this.likeBtn.title = title('Like', 'single', 'like', 'like');
        }
        if (this.dislikeBtn) {
            this.dislikeBtn.disabled = !enabled;
            this.dislikeBtn.title = title('Dislike', 'single', 'dislike', 'dislike');
        }

        // Compare mode buttons. Like the special pair, these live in .left/.right-media-controls,
        // which CSS hides in tournament mode, so they always read the compare map.
        if (this.leftLikeBtn) {
            this.leftLikeBtn.disabled = !enabled;
            this.leftLikeBtn.title = title('Like Left', 'compare', 'leftLike', 'like');
        }
        if (this.leftDislikeBtn) {
            this.leftDislikeBtn.disabled = !enabled;
            this.leftDislikeBtn.title = title('Dislike Left', 'compare', 'leftDislike', 'dislike');
        }
        if (this.rightLikeBtn) {
            this.rightLikeBtn.disabled = !enabled;
            this.rightLikeBtn.title = title('Like Right', 'compare', 'rightLike', 'like');
        }
        if (this.rightDislikeBtn) {
            this.rightDislikeBtn.disabled = !enabled;
            this.rightDislikeBtn.title = title('Dislike Right', 'compare', 'rightDislike', 'dislike');
        }

        // Update folder config warning
        const warning = document.getElementById('folderConfigWarning');
        if (warning) {
            warning.style.display = enabled ? 'none' : 'block';
        }

        // #dislikeSkippedBtn shares the dislike folder's state (G2 final review F12): every refresh point
        // above reaches it from here.
        this.updateDislikeSkippedButton();
    }

    // The " (Q)" a button tooltip carries for `action` in `mode`, derived from the live binding
    // rather than hardcoded, so a remap in the F1 panel reaches the button. Returns '' when the
    // action is unbound in that mode (a default that yielded to a user remap, or an unknown mode).
    _shortcutSuffix(mode, action) {
        const key = this.shortcuts?.[mode]?.[action];
        return key ? ` (${this.keyDisplayName(key)})` : '';
    }

    // Sole runtime owner of the three static special-button titles: it overwrites whatever
    // index.html declared, on init and on every special-folder browse/clear. saveShortcut and
    // resetShortcuts also call it so a rebinding refreshes the suffix, and refreshFolderGrants
    // so a re-confirm mark (G1) reaches the titles.
    updateSpecialButtonsState() {
        const enabled = !!this.customSpecialFolder;
        const tooltip = enabled ? 'Move to special folder' : 'Configure special folder in Settings (F1)';
        // Not granted in main (G1 re-pick): stays enabled, a click explains the refusal.
        const regrant = this.folderNeedsRegrant?.has('special')
            ? ' — folder needs re-confirming (F1)'
            : this.folderUnreachable?.has('special')
              ? ' — folder not reachable'
              : '';

        // Single mode button — suffix from single's `special` binding (Digit1 by default).
        if (this.specialBtn) {
            this.specialBtn.disabled = !enabled;
            this.specialBtn.title = enabled ? tooltip + this._shortcutSuffix('single', 'special') + regrant : tooltip;
        }

        // Compare mode buttons. These live in .left/.right-media-controls, which CSS hides in
        // tournament mode, so they are compare-only surfaces and always read the compare map.
        if (this.leftSpecialBtn) {
            this.leftSpecialBtn.disabled = !enabled;
            this.leftSpecialBtn.title = enabled
                ? 'Move left to special folder' + this._shortcutSuffix('compare', 'leftSpecial') + regrant
                : tooltip;
        }
        if (this.rightSpecialBtn) {
            this.rightSpecialBtn.disabled = !enabled;
            this.rightSpecialBtn.title = enabled
                ? 'Move right to special folder' + this._shortcutSuffix('compare', 'rightSpecial') + regrant
                : tooltip;
        }
    }

    // G1 re-pick. Every file IPC on a folder main has not granted is refused, and folders saved
    // before grants existed never were. The marks mirror main's answer so a move or AI sort can
    // refuse up front with a re-confirm notice, instead of failing halfway (review C1). Never
    // rejects: a refused or failed query logs and leaves the marks as they were.
    //
    // Single-flight (deep review #3): one query at a time. A call while one runs shares it and
    // queues ONE trailing query (notify OR-ed in), which reads the settings as they are then;
    // startup, every folder load and every refused 'unreachable' press used to start their own,
    // piling realpaths on an offline share. Overlapping replies could also land last-wins.
    async refreshFolderGrants({ notify = false } = {}) {
        if (this._grantRefresh) {
            this._grantRefreshQueued = { notify: notify || !!this._grantRefreshQueued?.notify };
            return this._grantRefresh;
        }
        const run = async (first) => {
            for (let next = first; next; next = this._grantRefreshQueued) {
                this._grantRefreshQueued = null;
                const saved = [
                    ['like', this.customLikeFolder],
                    ['dislike', this.customDislikeFolder],
                    ['special', this.customSpecialFolder],
                ].filter(([, folder]) => !!folder);
                const gen = this._grantRefreshGen;
                // Per folder: true (granted), false (re-pick needed) or 'unreachable' (granted,
                // drive absent).
                let statuses = [];
                if (saved.length > 0) {
                    try {
                        statuses = await window.electronAPI.getGrantStatus(saved.map(([, folder]) => folder));
                    } catch (_err) {
                        statuses = null;
                    }
                    if (!Array.isArray(statuses) || statuses.length !== saved.length) {
                        window.electronAPI?.logError?.({
                            level: 'warn',
                            message: 'Could not check which saved folders are granted; re-confirm marks unchanged',
                            source: 'renderer',
                        });
                        continue;
                    }
                }
                // A Browse, Clear or folder load landed while the query was in flight, so this reply
                // describes settings that no longer hold. Ask again rather than drop it: dropping lost
                // the OTHER folders' marks and the startup notice for the session (review M-c).
                if (gen !== this._grantRefreshGen) {
                    this._grantRefreshQueued = { notify: next.notify || !!this._grantRefreshQueued?.notify };
                    continue;
                }

                const listsWhere = (test) => new Set(saved.filter((_, i) => test(statuses[i])).map(([list]) => list));
                this.folderUnreachable = listsWhere((st) => st === 'unreachable');
                this.folderNeedsRegrant = listsWhere((st) => st !== true && st !== 'unreachable'); // fail safe
                this.updateRatingButtonsState();
                this.updateSpecialButtonsState();
                if (next.notify && this.folderNeedsRegrant.size > 0) {
                    const { list, plural } = this._regrantListText([...this.folderNeedsRegrant]);
                    this.showNotification(
                        `Re-confirm your ${list} folder${plural ? 's' : ''} in Settings (F1) — click Browse and pick ${plural ? 'each' : 'it'} again (security update)`,
                        'warning'
                    );
                }
            }
        };
        this._grantRefresh = run({ notify }).finally(() => {
            this._grantRefresh = null;
        });
        return this._grantRefresh;
    }

    // Main refused a folder check: the marks were stale (e.g. the startup query still in flight),
    // and the folder is not granted. Mark it, ask main again, and refuse with the re-confirm notice
    // — never the create-folder prompt a "missing" folder gets (deep review #7).
    _refuseUngrantedFolder(list) {
        this.folderNeedsRegrant.add(list);
        this.updateRatingButtonsState();
        this.updateSpecialButtonsState();
        this.refreshFolderGrants();
        return this._refuseIfNeedsRegrant([list], 'move');
    }

    // 'like' / 'like and dislike' / 'like, dislike and special': fixed order, duplicates dropped.
    _regrantListText(lists) {
        const names = ['like', 'dislike', 'special'].filter((name) => lists.includes(name));
        const list =
            names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || '';
        return { list, plural: names.length > 1 };
    }

    // A file action holds _fileOpInFlight (G1): refuse a reorder, mode switch, folder change or other list
    // change now, or the screen and the cursor end up on different files when it finishes (G2 review).
    // Refuses only — it takes no guard, so a caller stays outside the "no guarded method calls another" rule.
    _refuseIfFileOpInFlight() {
        if (!this._fileOpInFlight) {
            return false;
        }
        this.showNotification('Wait for the move to finish', 'info');
        return true;
    }

    // A folder load is running (PR #81 review #1): a second one beside it interleaves with it — the older load's
    // ratings read resolves against the newer folder's files and saves into that folder. Refuses only, like the
    // helper above, so only loadFolder holds the flag.
    _refuseIfFolderLoadInFlight() {
        if (!this._folderLoadInFlight) {
            return false;
        }
        this.showNotification('Wait for the folder to finish loading', 'info');
        return true;
    }

    // Synchronous on purpose: the move methods call it before their first await, so a refusal
    // tears no media down (review C1) and leaves nothing in flight. `purpose`: 'move' | 'sort'.
    _refuseIfNeedsRegrant(lists, purpose) {
        const marked = lists.filter((name) => this.folderNeedsRegrant?.has(name));
        if (marked.length > 0) {
            const { list, plural } = this._regrantListText(marked);
            const tail = purpose === 'sort' ? 'before using the AI sort' : 'before moving files there';
            this.showNotification(
                `Re-confirm your ${list} folder${plural ? 's' : ''} in Settings (F1) ${tail}`,
                'warning'
            );
            return true;
        }
        const unreachable = lists.filter((name) => this.folderUnreachable?.has(name));
        if (unreachable.length > 0) {
            const { list, plural } = this._regrantListText(unreachable);
            this.showNotification(
                plural
                    ? `Your ${list} folders aren't reachable — check that their drives are connected`
                    : `Your ${list} folder isn't reachable — check that its drive is connected`,
                'warning'
            );
            // Re-check in the background, so the next press works once the drive is back (M-b).
            this.refreshFolderGrants();
            return true;
        }
        return false;
    }

    setupFolderSettings() {
        const likeFolderInput = document.getElementById('likeFolderInput');
        const dislikeFolderInput = document.getElementById('dislikeFolderInput');
        const likeFolderBrowse = document.getElementById('likeFolderBrowse');
        const dislikeFolderBrowse = document.getElementById('dislikeFolderBrowse');
        const likeFolderClear = document.getElementById('likeFolderClear');
        const dislikeFolderClear = document.getElementById('dislikeFolderClear');

        // Set initial values from stored settings
        if (likeFolderInput) {
            likeFolderInput.value = this.customLikeFolder;
        }
        if (dislikeFolderInput) {
            dislikeFolderInput.value = this.customDislikeFolder;
        }

        // Browse button for like folder
        if (likeFolderBrowse) {
            likeFolderBrowse.addEventListener('click', async () => {
                // Opens at the saved folder, so a re-pick (G1) is one click.
                const folder = await window.electronAPI.openFolderDialog(this.customLikeFolder || undefined);
                if (folder) {
                    // The pick granted it in main: drop its mark, and any query still in flight.
                    this._grantRefreshGen++;
                    this.folderNeedsRegrant.delete('like');
                    this.folderUnreachable.delete('like');
                    this.customLikeFolder = folder;
                    localStorage.setItem('customLikeFolder', folder);
                    if (likeFolderInput) {
                        likeFolderInput.value = folder;
                    }
                    this.updateRatingButtonsState();
                    this.resetMlModel();
                }
            });
        }

        // Browse button for dislike folder
        if (dislikeFolderBrowse) {
            dislikeFolderBrowse.addEventListener('click', async () => {
                // Opens at the saved folder, so a re-pick (G1) is one click.
                const folder = await window.electronAPI.openFolderDialog(this.customDislikeFolder || undefined);
                if (folder) {
                    // The pick granted it in main: drop its mark, and any query still in flight.
                    this._grantRefreshGen++;
                    this.folderNeedsRegrant.delete('dislike');
                    this.folderUnreachable.delete('dislike');
                    this.customDislikeFolder = folder;
                    localStorage.setItem('customDislikeFolder', folder);
                    if (dislikeFolderInput) {
                        dislikeFolderInput.value = folder;
                    }
                    this.updateRatingButtonsState();
                    this.resetMlModel();
                }
            });
        }

        // Clear button for like folder
        if (likeFolderClear) {
            likeFolderClear.addEventListener('click', () => {
                this._grantRefreshGen++;
                this.folderNeedsRegrant.delete('like');
                this.folderUnreachable.delete('like');
                this.customLikeFolder = '';
                localStorage.removeItem('customLikeFolder');
                if (likeFolderInput) {
                    likeFolderInput.value = '';
                }
                this.updateRatingButtonsState();
                this.resetMlModel();
            });
        }

        // Clear button for dislike folder
        if (dislikeFolderClear) {
            dislikeFolderClear.addEventListener('click', () => {
                this._grantRefreshGen++;
                this.folderNeedsRegrant.delete('dislike');
                this.folderUnreachable.delete('dislike');
                this.customDislikeFolder = '';
                localStorage.removeItem('customDislikeFolder');
                if (dislikeFolderInput) {
                    dislikeFolderInput.value = '';
                }
                this.updateRatingButtonsState();
                this.resetMlModel();
            });
        }

        // Special folder settings
        const specialFolderInput = document.getElementById('specialFolderInput');
        const specialFolderBrowse = document.getElementById('specialFolderBrowse');
        const specialFolderClear = document.getElementById('specialFolderClear');

        // Set initial value
        if (specialFolderInput) {
            specialFolderInput.value = this.customSpecialFolder;
        }

        // Browse button for special folder
        if (specialFolderBrowse) {
            specialFolderBrowse.addEventListener('click', async () => {
                // Opens at the saved folder, so a re-pick (G1) is one click.
                const folder = await window.electronAPI.openFolderDialog(this.customSpecialFolder || undefined);
                if (folder) {
                    // The pick granted it in main: drop its mark, and any query still in flight.
                    this._grantRefreshGen++;
                    this.folderNeedsRegrant.delete('special');
                    this.folderUnreachable.delete('special');
                    this.customSpecialFolder = folder;
                    localStorage.setItem('customSpecialFolder', folder);
                    if (specialFolderInput) {
                        specialFolderInput.value = folder;
                    }
                    this.updateSpecialButtonsState();
                }
            });
        }

        // Clear button for special folder
        if (specialFolderClear) {
            specialFolderClear.addEventListener('click', () => {
                this._grantRefreshGen++;
                this.folderNeedsRegrant.delete('special');
                this.folderUnreachable.delete('special');
                this.customSpecialFolder = '';
                localStorage.removeItem('customSpecialFolder');
                if (specialFolderInput) {
                    specialFolderInput.value = '';
                }
                this.updateSpecialButtonsState();
            });
        }
    }

    showFolderCreationDialog(folderPath) {
        return new Promise((resolve) => {
            const modal = document.createElement('div');
            modal.className = 'folder-creation-modal';

            // Static markup only; the path (a saved setting) goes in as text, never parsed (G1).
            modal.innerHTML = `
                <div class="folder-creation-content">
                    <div class="folder-creation-title">
                        <i data-lucide="folder-plus"></i>
                        Create Folder
                    </div>
                    <p class="folder-creation-text">
                        The target folder doesn't exist. Would you like to create it?
                    </p>
                    <div class="folder-creation-path"></div>
                    <div class="folder-creation-actions">
                        <button id="createBtn" class="folder-creation-btn folder-creation-btn-create">Create Folder</button>
                        <button id="cancelBtn" class="folder-creation-btn folder-creation-btn-cancel">Cancel</button>
                    </div>
                </div>
            `;
            modal.querySelector('.folder-creation-path').textContent = folderPath;

            // Initialize Lucide icons in the modal
            if (typeof lucide !== 'undefined') {
                document.body.appendChild(modal);
                lucide.createIcons({ root: modal });
            } else {
                document.body.appendChild(modal);
            }

            const createBtn = modal.querySelector('#createBtn');
            const cancelBtn = modal.querySelector('#cancelBtn');

            const cleanup = () => modal.remove();

            createBtn.addEventListener('click', () => {
                cleanup();
                resolve(true);
            });

            cancelBtn.addEventListener('click', () => {
                cleanup();
                resolve(false);
            });

            const handleKeydown = (e) => {
                if (e.key === 'Escape') {
                    cleanup();
                    resolve(false);
                    document.removeEventListener('keydown', handleKeydown);
                }
            };
            document.addEventListener('keydown', handleKeydown);
        });
    }

    isJxl(filePath) {
        return /\.jxl$/i.test(filePath);
    }

    ensureJxlWorker() {
        if (this.jxlWorker) return this._jxlReady;
        // Local ref so the error/init-failure paths terminate THIS worker instance and only
        // null this.jxlWorker if it still points here (a newer worker may have replaced it).
        const worker = new Worker('jxl-decode-worker.js', { type: 'module' });
        this.jxlWorker = worker;
        const teardownWorker = () => {
            worker.terminate(); // release the underlying thread (was leaked before)
            if (this.jxlWorker === worker) this.jxlWorker = null; // allow re-creation next decode
        };
        worker.addEventListener('message', (e) => this._handleJxlWorkerMessage(e.data));
        worker.addEventListener('error', (e) => {
            const msg = (e && e.message) || 'JXL decode worker crashed';
            for (const pending of this._jxlPending.values()) this._rejectJxlPending(pending, new Error(msg));
            this._jxlPending.clear();
            if (this._jxlRejectReady) {
                this._jxlRejectReady(new Error(msg));
                this._jxlRejectReady = null;
                this._jxlResolveReady = null;
            }
            teardownWorker();
        });
        // Explicit-bytes wasm init (spike §9): main process reads the vendored .wasm.
        this._jxlReady = new Promise((res, rej) => {
            this._jxlResolveReady = res;
            this._jxlRejectReady = rej;
        });
        window.electronAPI
            .readJxlWasm()
            .then((wasmBytes) => {
                if (!wasmBytes) throw new Error('JXL WASM unavailable (read-jxl-wasm returned null)');
                worker.postMessage({ type: 'init', wasmBytes }, [wasmBytes]);
            })
            .catch((err) => {
                if (this._jxlRejectReady) {
                    this._jxlRejectReady(
                        new Error('JXL WASM load failed: ' + (err && err.message ? err.message : err))
                    );
                    this._jxlRejectReady = null;
                    this._jxlResolveReady = null;
                }
                teardownWorker();
            });
        return this._jxlReady;
    }

    // Routes one streaming message from the JXL decode worker (spec 2026-06-12).
    // Protocol: meta -> frame xN -> done, or error at any point. The pending record
    // (keyed by request id) carries both promise layers: resolveFirst/rejectFirst settle
    // decodeJxl() at frame-0 time; resolveComplete/rejectComplete settle entry.whenComplete.
    _handleJxlWorkerMessage(m) {
        if (m.type === 'ready') {
            if (this._jxlResolveReady) this._jxlResolveReady();
            this._jxlResolveReady = null; // init settled — drop the resolver refs
            this._jxlRejectReady = null;
            return;
        }
        if (m.type === 'init-error') {
            if (this._jxlRejectReady) this._jxlRejectReady(new Error(m.message));
            this._jxlResolveReady = null; // init settled (failed) — drop the resolver refs
            this._jxlRejectReady = null;
            return;
        }
        const pending = this._jxlPending.get(m.id);
        if (!pending) return;
        if (m.type === 'meta') {
            const entry = {
                frames: [], // grows in place as 'frame' messages arrive
                width: m.width,
                height: m.height,
                animated: m.animated,
                numLoops: m.numLoops,
                frameCount: m.frameCount, // total; gate animation on this, NOT frames.length
                complete: false,
                whenComplete: null,
            };
            entry.whenComplete = new Promise((res, rej) => {
                pending.resolveComplete = res;
                pending.rejectComplete = rej;
            });
            // Frame-0-only consumers never await whenComplete; swallow its rejection here
            // so a mid-stream error doesn't surface as an unhandled rejection. Real
            // consumers (startJxlAnimation) attach their own handlers.
            entry.whenComplete.catch(() => {});
            pending.entry = entry;
            return;
        }
        if (m.type === 'frame') {
            if (!pending.entry) return; // protocol violation: frame before meta — ignore
            pending.entry.frames.push({ pngBytes: m.pngBytes, duration: m.duration });
            if (pending.entry.frames.length === 1) pending.resolveFirst(pending.entry);
            return;
        }
        if (m.type === 'done') {
            this._jxlPending.delete(m.id);
            if (!pending.entry || pending.entry.frames.length === 0) {
                // Defensive: a stream that "finishes" without delivering any frame must
                // still settle decodeJxl's promise, or navigation hangs silently.
                this._rejectJxlPending(pending, new Error('JXL decode finished without producing frames'));
                return;
            }
            pending.entry.complete = true;
            if (pending.resolveComplete) pending.resolveComplete(pending.entry);
            return;
        }
        if (m.type === 'error') {
            this._jxlPending.delete(m.id);
            this._rejectJxlPending(pending, new Error(m.message));
        }
    }

    // Settles a pending JXL decode with an error at whichever layer is still open:
    // after frame 0 only whenComplete is outstanding (static frame-0 fallback);
    // before frame 0 both layers reject (decodeJxl callers handle it).
    _rejectJxlPending(pending, err) {
        if (pending.entry && pending.entry.frames.length > 0) {
            if (pending.rejectComplete) pending.rejectComplete(err);
        } else {
            pending.rejectFirst(err);
            if (pending.rejectComplete) pending.rejectComplete(err);
        }
    }

    async decodeJxl(filePath) {
        this._jxlPending = this._jxlPending || new Map();
        if (this.jxlFrameCache.has(filePath)) {
            const cached = this.jxlFrameCache.get(filePath);
            this.jxlFrameCache.delete(filePath);
            this.jxlFrameCache.set(filePath, cached); // move to most-recently-used (end)
            return cached;
        }
        await this.ensureJxlWorker(); // resolves once the worker posts {type:'ready'}
        const buffer = await window.electronAPI.readFileBuffer(filePath);
        if (!buffer) throw new Error('Could not read JXL file: ' + filePath);
        const id = ++this._jxlReqId;
        // Resolves at frame-0 time: _handleJxlWorkerMessage settles resolveFirst as soon as
        // meta + the first 'frame' message arrive. The entry's frames array keeps growing
        // in place afterwards; entry.whenComplete settles when the stream finishes.
        const entry = await new Promise((resolve, reject) => {
            // Guard the frame-0 wait: if the worker never streams a first frame (hang),
            // reject + drop the pending entry rather than wait forever. Mirrors
            // loadMediaAsImageData's 15s pattern. whenComplete (later frames) stays
            // unbounded — a stall there merely leaves frame 0 displayed static.
            const timer = setTimeout(() => {
                this._jxlPending.delete(id);
                reject(new Error('JXL decode timeout'));
            }, 15000);
            this._jxlPending.set(id, {
                entry: null,
                resolveFirst: (val) => {
                    clearTimeout(timer);
                    resolve(val);
                },
                rejectFirst: (err) => {
                    clearTimeout(timer);
                    reject(err);
                },
                resolveComplete: null,
                rejectComplete: null,
            });
            this.jxlWorker.postMessage({ type: 'decode', id, buffer }, [buffer]);
        });
        this.jxlFrameCache.set(filePath, entry);
        // Bound the cache as a true-LRU. Animated JXL entries can be very large
        // (a 270-frame file holds ~77 MB of PNG bytes), so cap to a small number
        // of most-recently-used entries to avoid unbounded growth across navigation.
        const JXL_CACHE_MAX = 8;
        while (this.jxlFrameCache.size > JXL_CACHE_MAX) {
            const oldestKey = this.jxlFrameCache.keys().next().value; // Map preserves insertion order
            this.jxlFrameCache.delete(oldestKey);
        }
        return entry;
    }

    jxlFrameToObjectURL(frame) {
        const blob = new Blob([frame.pngBytes], { type: 'image/png' });
        const url = URL.createObjectURL(blob);
        this._jxlObjectURLs = this._jxlObjectURLs || new Set();
        this._jxlObjectURLs.add(url);
        return url;
    }

    revokeJxlObjectURLs() {
        if (!this._jxlObjectURLs) return;
        for (const url of this._jxlObjectURLs) URL.revokeObjectURL(url);
        this._jxlObjectURLs.clear();
    }

    // Pure helper: map decoded JXL frames to per-frame display delays (ms).
    // jxl-oxide RenderResult.duration is already in MILLISECONDS; floor zero/short
    // frames to MIN_MS so a 0-duration frame doesn't busy-loop the scheduler.
    computeJxlFrameSchedule(frames) {
        const MIN_MS = 20;
        return frames.map((f) => Math.max(MIN_MS, Math.round(f.duration || 0)));
    }

    // Animated JXL playback: decode ONE frame at a time to an ImageBitmap, draw, close it.
    // Never holds more than ~1 decoded frame in memory (270x720p as bitmaps would be ~1GB).
    // Frame-0-first (spec 2026-06-12): draws frame 0 as soon as it exists, then waits for
    // decoded.whenComplete before starting the loop. Returns after canvas setup — the
    // buffering wait runs fire-and-forget so callers can append + finish display immediately.
    async startJxlAnimation(decoded) {
        const canvas = document.createElement('canvas');
        canvas.className = 'media-display';
        canvas.width = decoded.width;
        canvas.height = decoded.height;
        this.currentMedia = canvas; // caller appends this.currentMedia after we return
        const ctx = canvas.getContext('2d');
        const token = {}; // identity token for teardown
        this._jxlAnimToken = token;
        const runWhenBuffered = async () => {
            // Show frame 0 immediately — the rest of the animation may still be streaming
            // in from the decode worker.
            try {
                const bmp0 = await createImageBitmap(new Blob([decoded.frames[0].pngBytes], { type: 'image/png' }));
                if (this._jxlAnimToken !== token) {
                    if (bmp0.close) bmp0.close();
                    return;
                }
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(bmp0, 0, 0);
                if (bmp0.close) bmp0.close();
            } catch (_e) {
                // Frame 0 undrawable — the loop below may still recover via its skip logic.
            }
            // Wait until every frame is buffered. Mid-stream decode errors reject
            // whenComplete: leave frame 0 displayed as a static image (approved fallback).
            if (decoded.whenComplete) {
                try {
                    await decoded.whenComplete;
                } catch (err) {
                    window.electronAPI.logError(
                        'JXL streaming decode failed mid-animation (showing frame 0 static): ' +
                            (err && err.message ? err.message : err)
                    );
                    return;
                }
                if (this._jxlAnimToken !== token) return; // superseded during buffering
            }
            const delays = this.computeJxlFrameSchedule(decoded.frames);
            let i = 0;
            let loop = 0;
            let consecutiveFailures = 0;
            // Advance to the next frame, wrapping + counting loops. Returns false once a finite
            // numLoops has completed (caller stops), true to keep playing.
            const advance = () => {
                i++;
                if (i >= decoded.frames.length) {
                    i = 0;
                    loop++;
                    if (decoded.numLoops !== 0 && loop >= decoded.numLoops) return false; // finite loops done
                }
                return true;
            };
            const drawNext = async () => {
                if (this._jxlAnimToken !== token) return; // superseded by navigation/cleanup
                const delay = delays[i];
                let bmp;
                try {
                    bmp = await createImageBitmap(new Blob([decoded.frames[i].pngBytes], { type: 'image/png' }));
                    consecutiveFailures = 0;
                } catch (_e) {
                    // Skip a single corrupt frame and keep playing; bail only if an entire pass fails.
                    consecutiveFailures++;
                    if (consecutiveFailures >= decoded.frames.length) {
                        // Whole animation undecodable — surface it instead of freezing silently.
                        // drawNext is not re-scheduled after this return, so it fires at most once.
                        this._jxlAnimTimer = null; // loop is stopping; mirror stopJxlAnimation housekeeping
                        this.showNotification('Could not play animation — showing first frame', 'warning');
                        return;
                    }
                    if (!advance()) return;
                    this._jxlAnimTimer = setTimeout(drawNext, delay);
                    return;
                }
                if (this._jxlAnimToken !== token) {
                    if (bmp.close) bmp.close();
                    return;
                }
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(bmp, 0, 0);
                if (bmp.close) bmp.close();
                if (!advance()) return;
                this._jxlAnimTimer = setTimeout(drawNext, delay);
            };
            drawNext();
        };
        // Fire-and-forget: a synchronous throw outside the inner try blocks must not
        // become an unhandled rejection.
        runWhenBuffered().catch((e) =>
            window.electronAPI.logError('JXL animation startup failed: ' + (e && e.message ? e.message : e))
        );
    }

    stopJxlAnimation() {
        this._jxlAnimToken = null;
        if (this._jxlAnimTimer) {
            clearTimeout(this._jxlAnimTimer);
            this._jxlAnimTimer = null;
        }
    }

    formatTimeAgo(timestamp) {
        const seconds = Math.floor((Date.now() - timestamp) / 1000);
        if (seconds < 60) return 'just now';
        const minutes = Math.floor(seconds / 60);
        if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
        const days = Math.floor(hours / 24);
        if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
        const weeks = Math.floor(days / 7);
        return `${weeks} week${weeks === 1 ? '' : 's'} ago`;
    }

    formatElapsed(totalSeconds) {
        totalSeconds = Math.round(totalSeconds);
        if (!isFinite(totalSeconds) || totalSeconds < 0) return '?';
        if (totalSeconds < 60) return `${totalSeconds}s`;
        const m = Math.floor(totalSeconds / 60);
        const s = totalSeconds % 60;
        if (m < 60) return s > 0 ? `${m}m ${s}s` : `${m}m`;
        const h = Math.floor(m / 60);
        const rm = m % 60;
        return rm > 0 ? `${h}h ${rm}m` : `${h}h`;
    }

    formatEta(totalSeconds) {
        return `~${this.formatElapsed(totalSeconds)}`;
    }

    // Returns the notification element. The system lives in core/notifications.js (sticky, the prunes, actions).
    showNotification(message, type = 'success', options = {}) {
        return this.notifier.show(message, type, options);
    }

    showError(message, options = {}) {
        console.error('Error:', message);
        if (window.electronAPI && window.electronAPI.logError) {
            window.electronAPI.logError({ level: 'error', message, source: 'renderer' });
        }
        this.showNotification(`❌ ${message}`, 'error', options);
    }

    /**
     * Show subtle ML learning indicator (bottom-left, auto-dismiss)
     */
    showMlLearningIndicator(stats, source = 'trained') {
        // Remove existing indicator
        const existing = document.getElementById('ml-learning-indicator');
        if (existing) existing.remove();

        const indicator = document.createElement('div');
        indicator.id = 'ml-learning-indicator';
        indicator.style.cssText = `
            position: fixed;
            bottom: 10px;
            left: 10px;
            background: rgba(76, 175, 80, 0.9);
            color: white;
            padding: 6px 12px;
            border-radius: 4px;
            font-size: 12px;
            z-index: 10000;
            opacity: 1;
            transition: opacity 0.3s ease;
        `;
        const label = source === 'trained' ? 'Trained on' : 'Model reused —';
        indicator.textContent = `🧠 ${label} ${stats.positiveCount}👍 ${stats.negativeCount}👎`;

        document.body.appendChild(indicator);

        // Auto-dismiss after 2.5s — this now fires once per AI sort rather than once per
        // rating, so it needs to be readable rather than glanceable.
        setTimeout(() => {
            indicator.style.opacity = '0';
            setTimeout(() => indicator.remove(), 300);
        }, 2500);
    }

    /**
     * Centralized file removal from the media list.
     * Handles array splice, cache cleanup (predictionScores, featureCache, clipCache, featureMetadata, perceptualHashes,
     * the bulk label (held, or dropped by a move), bulkRatedPairs keys, the like-or-skip set), and the currentIndex clamp.
     * @param {string} filePath - Absolute path of the file to remove
     * @param {{deferBulkSave?: boolean, dropLabel?: boolean}} [options] - the file left the folder (a move), so its
     *   label goes; skip that label's save, the caller saving once
     * @returns {number} The index the file was at before removal, or -1 if not found
     */
    removeFileFromList(filePath, { deferBulkSave = false, dropLabel = false } = {}) {
        const index = this.mediaFiles.findIndex((f) => f.path === filePath);
        if (index === -1) return -1;

        const removedName = this.mediaFiles[index].name;
        this.mediaFiles.splice(index, 1);
        this._mediaPathIndex = null; // invalidate cached path→index map

        this.predictionScores.delete(filePath);
        this.featureCache.delete(filePath);
        this.clipCache.delete(filePath);
        this.jxlFrameCache.delete(filePath);
        this.featureMetadata.delete(filePath);
        this.perceptualHashes.delete(filePath);
        // A move (dropLabel) takes the label with it; a file that left only the list keeps it, held (rating-data tail,
        // member 1). A batch (deferBulkSave) saves once at the end.
        const label = this.bulkRated.get(removedName);
        if (label) {
            this.bulkRated.delete(removedName);
            if (!dropLabel) this._heldBulkRated.set(removedName, label);
            else if (!deferBulkSave) this.saveBulkRatedFile();
        }

        // A removed/moved file can never re-pair — drop any rated-pair key that references it.
        for (const key of this._bulkPairKeysReferencing(removedName)) this.bulkRatedPairs.delete(key);
        this.likeOrSkip.forget(filePath); // a rated or moved file is no longer a skip (G2)

        if (this.currentIndex >= this.mediaFiles.length) {
            this.currentIndex = Math.max(0, this.mediaFiles.length - 1);
        }

        return index;
    }

    // Every rated-pair key that names `fileName` on either side. removeFileFromList prunes these;
    // the move sites capture them onto the history entry FIRST (as `prunedPairKeys`) so undo can
    // reinstate them via restoreFeatureCachesFromHistory — otherwise a pair rated before a
    // single-file move could re-pair after that move is undone.
    _bulkPairKeysReferencing(fileName) {
        const keys = [];
        for (const key of this.bulkRatedPairs) {
            const [a, b] = key.split('\u0000');
            if (a === fileName || b === fileName) keys.push(key);
        }
        return keys;
    }

    // The one place a new ORDER of mediaFiles is announced (G2 spec § 4). Every method that puts a new
    // order on screen (reassigns mediaFiles) calls it; in-place insertions and removals by moves and undos
    // (splice/push) are not announced. tests/like-or-skip-glue.test.js fails on a `this.mediaFiles =`
    // outside its reviewed list — it matches those assignments only — so a new reassigning site cannot
    // skip it silently.
    // 'ai-fresh' / 'ai-resort' turn like-or-skip tracking on (skips emptied / kept); 'other' / 'folder'
    // turn it off — 'other' tells the user how many un-disliked skips it discarded.
    // An AI order also commits the out-of-date mark (spec § 8) the re-sort chip counts from; any other
    // order drops it.
    _onOrderChanged(kind) {
        this._orderGeneration++;
        this._renderTicket = null; // a render in flight read the old order: it must not draw (rating-data tail, member 2)
        if (kind === 'ai-fresh' || kind === 'ai-resort') {
            this.likeOrSkip.activate({ keepSkips: kind === 'ai-resort' });
            // The training set this order was computed with (spec § 8): the snapshot the sort took before
            // training, else — an order applied outside a sort run — the history now.
            this._staleMark = this._pendingStaleMark ?? this.moveHistory.slice();
        } else {
            const discarded = this.likeOrSkip.skippedIn(this.mediaFiles).length;
            this.likeOrSkip.deactivate();
            this._staleMark = null;
            if (discarded > 0 && kind !== 'folder') {
                this.showNotification(`Skipped list cleared (${LikeOrSkip.formatCount(discarded, 'file')})`, 'info');
            }
        }
        this._pendingStaleMark = null;
        this.updateDislikeSkippedButton();
        this._updateResortChip();
    }

    getMediaIndex(path) {
        if (
            !this._mediaPathIndex ||
            this._mediaPathIndexSource !== this.mediaFiles ||
            this._mediaPathIndex.size !== this.mediaFiles.length
        ) {
            this._mediaPathIndex = new Map(this.mediaFiles.map((f, i) => [f.path, i]));
            this._mediaPathIndexSource = this.mediaFiles;
        }
        const idx = this._mediaPathIndex.get(path);
        return idx === undefined ? -1 : idx;
    }

    // Where an undo actually put a file back (PR #78 review). move-file never replaces an entry
    // (deep review #1), so if a same-named file appeared in the source folder after the move, the
    // restore lands at "name (n).ext". Re-point the history entry being undone at that path, so the
    // list entry, the notice and the feature caches built from it follow the file, not its old name.
    // (handleCancel's legs pop the entry first, and _undoSkipBatch re-points each file of a popped
    // batch entry; the tournament leg peeks it and re-points it only once the undo proceeds.)
    _followRestoredFile(move, moveResult) {
        const restoredPath = moveResult?.targetPath;
        if (!restoredPath || restoredPath === move.originalPath) return;
        move.originalPath = restoredPath;
        move.fileName = window.electronAPI.path.basename(restoredPath);
    }

    // An undo puts a file back where it came from, whichever folder is open (G3 member 1). Throws when the move fails,
    // leaving the entry as it was.
    async _moveBackFromHistory(entry) {
        const result = await window.electronAPI.moveFile({
            sourcePath: entry.newPath,
            targetFolder: window.electronAPI.path.dirname(entry.originalPath),
            fileName: entry.fileName,
        });
        if (!result.success) {
            throw new Error(result.error);
        }
        this._followRestoredFile(entry, result); // land where it was actually put back
    }

    // An undone pair rating's two files back where they were, on their sides (G2, CompareQueue.planPairUndo); returns
    // the pair. The cursor goes to it, and AI-sorted compare back to the pair number of the rating.
    _reinsertUndonePair(firstMove, secondMove) {
        const plan = CompareQueue.planPairUndo(firstMove, secondMove, this._orderGeneration, this.mediaFiles.length);
        const pair = { left: this._fileFromHistory(plan.left), right: this._fileFromHistory(plan.right) };
        plan.inserts.forEach(({ side, at }) => this.mediaFiles.splice(at, 0, pair[side]));
        this.currentIndex = plan.cursor;
        if (plan.pairIndex !== null) this.mlComparePairIndex = plan.pairIndex;
        return pair;
    }

    _fileFromHistory(entry) {
        return {
            name: entry.fileName,
            path: entry.originalPath,
            size: entry.fileSize,
            mtimeMs: entry.fileMtimeMs,
            type: entry.fileType,
        };
    }

    // What removeFileFromList is about to destroy for this file, for a history entry: every move site spreads this in
    // before the removal, and restoreFeatureCachesFromHistory gives it back. A field the file lacks is omitted.
    _captureUndoFields(file) {
        const prunedPairKeys = this._bulkPairKeysReferencing(file.name);
        const perceptualHash = this.perceptualHashes.get(file.path);
        const score = this.predictionScores.get(file.path);
        const bulkBucket = this.bulkRated.get(file.name);
        return {
            ...(prunedPairKeys.length > 0 ? { prunedPairKeys } : {}),
            ...(perceptualHash !== undefined ? { perceptualHash } : {}), // PR #85 review #4
            ...(score !== undefined ? { score } : {}),
            ...(bulkBucket ? { bulkBucket } : {}),
        };
    }

    restoreFeatureCachesFromHistory(entry, { deferBulkSave = false } = {}) {
        if (!entry) return;
        // Re-admit the rated-pair keys removeFileFromList pruned for this file (captured by the move
        // sites as prunedPairKeys). Before the features guard: a file with no features still owns them.
        if (entry.prunedPairKeys) {
            for (const key of entry.prunedPairKeys) this.bulkRatedPairs.add(key);
        }
        // The perceptual hash removeFileFromList dropped (stashed by the same move sites, PR #85 review #4), under
        // the path the file actually came back to: the undo re-points originalPath first (_followRestoredFile).
        // Before the features guard, for the same reason as the keys.
        if (entry.perceptualHash !== undefined) {
            this.perceptualHashes.set(entry.originalPath, entry.perceptualHash);
        }
        // Its score and its bulk label (G3 member 3), the same way. The label exists nowhere else, so it is saved.
        if (typeof entry.score === 'number') {
            this.predictionScores.set(entry.originalPath, entry.score);
        }
        if (entry.bulkBucket) {
            this.bulkRated.set(entry.fileName, entry.bulkBucket);
            if (!deferBulkSave) this.saveBulkRatedFile();
        }
        if (!entry.mlFeatures) return;
        const features = entry.mlFeatures;
        const path = entry.originalPath;

        if (features.length === 576) {
            this.featureCache.set(path, new Float32Array(features.slice(0, 64)));
            // CLAUDE.md "silent zero CLIP half": getCombinedFeatures zero-pads a missing CLIP half. A real
            // embedding is unit-normalised, never all zero, so an all-zero half is that padding — writing it
            // here would hand it to training as a real vector (the bulk collector's hasClip checks length
            // only, and a batch undo restores bulk labels too). Leave clipCache without the file instead, so
            // the next extraction fills it (G2 final review F6).
            const clipHalf = features.slice(64, 576);
            if (clipHalf.some((v) => v !== 0)) {
                this.clipCache.set(path, new Float32Array(clipHalf));
            }
        } else if (features.length === 64) {
            this.featureCache.set(path, new Float32Array(features));
        } else {
            return;
        }

        if (entry.fileSize !== undefined) {
            // The mtime the file left with (move-file is a rename, so it comes back with it): an entry at 0 is
            // skipped by every save, and one such file kept an unread visit's full-coverage save from writing
            // (PR #86 review #6). 0 only for an entry that never recorded it.
            this.featureMetadata.set(path, { size: entry.fileSize, mtime: entry.fileMtimeMs ?? 0 });
        }
        // The maps are written directly here, so the visit counts it as a change: its next save carries the file
        // (PR #86 close-out round 2, N1).
        this.featureCacheStore.markChanged();
    }

    // The load-error toast's Remove action (G2 final review F8). Error toasts persist, so the index at error
    // time can name another file by the time Remove is clicked (a batch or a move shifts the list): resolve
    // the failing file by path now, and do nothing if it is no longer listed. Refused while a file action
    // is in flight — the removal is a list change plus a render. A refusal returns false: the toast stays.
    _removeFailedFileByPath(filePath, side = null) {
        if (this._refuseIfFileOpInFlight() || this._refuseIfFolderLoadInFlight()) {
            return false;
        }
        // A render in flight read the list before this removal: its file would land on another cursor (member 2).
        if (this.isLoading || this.mediaNavigationInProgress) {
            this.showNotification('Wait for the file to finish loading', 'info');
            return false;
        }
        const index = this.mediaFiles.findIndex((f) => f.path === filePath);
        if (index === -1) {
            return;
        }
        this.removeFailedFile(index, side);
    }

    removeFailedFile(index, side = null) {
        if (index < 0 || index >= this.mediaFiles.length) return;

        const filePath = this.mediaFiles[index].path;
        this.removeFileFromList(filePath);

        // Handle navigation after removal
        if (this.mediaFiles.length === 0) {
            this.showDropZone();
            return;
        }

        this.updateFolderInfo();

        // Navigate based on mode
        if (side === 'left' || side === 'right') {
            // Compare mode
            if (this.mediaFiles.length >= 2) {
                this.showMedia();
            } else {
                // Only one file left, switch to single mode
                this.viewMode = 'single';
                this.updateViewModeUI();
                this.showMedia();
            }
        } else {
            // Single mode
            this.showMedia();
        }

        this.showNotification('File removed from list', 'info');
    }

    // Pure view-model for the sort progress card. Locale-independent thousands
    // grouping so the value is deterministic across environments (tests + CI).
    computeSortProgressView({ phase, current, total }) {
        const hasCount = typeof current === 'number' && typeof total === 'number' && total > 0;
        const groupThousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        return {
            phase: phase || '',
            determinate: hasCount,
            percent: hasCount ? Math.min(100, Math.round((current / total) * 100)) : null,
            countsText: hasCount ? `${groupThousands(current)} / ${groupThousands(total)}` : '',
        };
    }

    // Update or create a single progress notification instead of creating many
    updateProgressNotification(message) {
        if (!this.progressNotification || !this.progressNotification.parentNode) {
            // Create new progress notification
            this.progressNotification = document.createElement('div');
            this.progressNotification.className = 'notification info';

            const messageSpan = document.createElement('span');
            messageSpan.className = 'progress-message';
            messageSpan.textContent = message;

            this.progressNotification.appendChild(messageSpan);
            this.progressNotification.style.display = 'flex';
            this.progressNotification.style.alignItems = 'center';

            this.notificationContainer.appendChild(this.progressNotification);
        } else {
            // Update existing notification.
            // Guard: if the element was taken over by updateSortProgress (which builds a
            // different DOM structure without .progress-message), rebuild the simple text
            // structure so we don't dereference null. The remaining caller is ML worker
            // progress arriving while no prediction sort owns the card — background scoring's
            // requestPredictionScores() firing on its own when extraction finishes with a ready
            // model (see the 'progress' case below) — which can still land while a sort's card is
            // up, so the guard stays load-bearing.
            let messageSpan = this.progressNotification.querySelector('.progress-message');
            if (!messageSpan) {
                // Element was in sort-progress card form — reset to simple text form.
                this.progressNotification.className = 'notification info';
                this.progressNotification.innerHTML = '';
                messageSpan = document.createElement('span');
                messageSpan.className = 'progress-message';
                this.progressNotification.appendChild(messageSpan);
                this.progressNotification.style.display = 'flex';
                this.progressNotification.style.alignItems = 'center';
            }
            messageSpan.textContent = message;
        }
    }

    // Clear progress notification
    clearProgressNotification() {
        if (this.progressNotification && this.progressNotification.parentNode) {
            this.progressNotification.remove();
            this.progressNotification = null;
        }
    }

    // Determinate, cancelable sort-progress card (design spec 2026-06-19 §1, Option C).
    // Reuses the same reusable element as updateProgressNotification (glass, primary
    // left-border, bottom-right container) but renders a phase label, a determinate bar,
    // a counts/% line, and a Cancel button wired to the sort abort controller.
    updateSortProgress({ phase, current, total }) {
        const view = this.computeSortProgressView({ phase, current, total });

        if (!this.progressNotification || !this.progressNotification.parentNode) {
            this.progressNotification = document.createElement('div');
            this.notificationContainer.appendChild(this.progressNotification);
        }
        const el = this.progressNotification;
        el.className = 'notification info notification-progress';

        if (!el.querySelector('.progress-phase')) {
            // One static literal (no whitespace between the nodes, as before); the lint guard (G1)
            // accepts only a static string here, and the phase text goes in below as textContent.
            el.innerHTML = `<div class="progress-phase"></div><div class="progress-track"><div class="progress-fill"></div></div><div class="progress-meta"><span class="progress-counts"></span><button type="button" class="notification-action progress-cancel">Cancel</button></div>`;
            el.querySelector('.progress-cancel').addEventListener('click', () => {
                this.sortAbortController?.abort();
            });
        }

        el.querySelector('.progress-phase').textContent = view.phase;
        // Cancel only while a sort can be cancelled (G2 PR 1, M7). A card drawn by Show's new-file placement runs with
        // neither flag set, and no abort reaches it: a Cancel there would do nothing.
        el.querySelector('.progress-cancel').hidden = !(this.isComputingHashes || this.isPredictionSorting);
        const fill = el.querySelector('.progress-fill');
        const counts = el.querySelector('.progress-counts');
        if (view.determinate) {
            el.classList.remove('indeterminate');
            fill.style.width = `${view.percent}%`;
            counts.textContent = `${view.countsText} · ${view.percent}%`;
        } else {
            el.classList.add('indeterminate');
            fill.style.width = '';
            counts.textContent = '';
        }
    }

    nextMedia() {
        // First thing: a render racing the load's own render leaves the screen and the cursor on different files, and
        // the list may simply not be in place yet (G3 member 1).
        if (this._folderLoadInFlight) return;
        if (this.mediaFiles.length === 0) {
            this.showDropZone();
            return;
        }

        // A file action renders the next file itself; navigating underneath it raced that render.
        if (this.isLoading || this.mediaNavigationInProgress || this._fileOpInFlight) return;

        this.signalUserActivity();

        if (this.isCompareMode) {
            // In ML sorted mode, navigate through pairs by score
            if (this.isSortedByPrediction) {
                const maxPairIndex = Math.max(0, this.computeValidComparePairs().length - 1);
                this.mlComparePairIndex = Math.min(this.mlComparePairIndex + 1, maxPairIndex);
            } else {
                // Regular mode: two files on; the last pair before the wrap, so an odd list's last file shows (G2)
                this.currentIndex = CompareQueue.nextPairCursor(this.currentIndex, this.mediaFiles.length);
            }
        } else {
            // Like-or-skip (G2): leaving a file with Next on the AI order records it as skipped. After the
            // guards above, so a refused Next records nothing; never on a one-file list, where Next stays put.
            // Read before the wrap: a stale out-of-range cursor (G2 final review F3) records nothing and
            // self-heals through the modulo below, as it did before skips were tracked.
            const leaving = this.mediaFiles[this.currentIndex];
            if (this.mediaFiles.length > 1 && leaving) {
                this.likeOrSkip.recordSkip(leaving.path);
            }
            this.currentIndex = (this.currentIndex + 1) % this.mediaFiles.length;
        }
        this.showMedia();
    }

    previousMedia() {
        if (this._folderLoadInFlight) return;
        if (this.mediaFiles.length === 0 || this.isLoading || this.mediaNavigationInProgress || this._fileOpInFlight) {
            return;
        }

        this.signalUserActivity();

        if (this.isCompareMode) {
            // In ML sorted mode, navigate through pairs by score
            if (this.isSortedByPrediction) {
                this.mlComparePairIndex = Math.max(this.mlComparePairIndex - 1, 0);
            } else {
                // Regular mode: two files back; the first pair before the wrap, so the first file shows (G2)
                this.currentIndex = CompareQueue.previousPairCursor(this.currentIndex, this.mediaFiles.length);
            }
        } else {
            this.currentIndex = (this.currentIndex - 1 + this.mediaFiles.length) % this.mediaFiles.length;
        }
        this.showMedia();
    }

    toggleHelp() {
        const helpOverlay = document.getElementById('helpOverlay');
        if (helpOverlay.classList.contains('show')) {
            helpOverlay.classList.remove('show');
            this.stopListeningMode(); // a remap waiting for its key ends with F1 (PR #100 review round 4)
            document.body.style.overflow = '';
        } else {
            helpOverlay.classList.add('show');
            // Prevent body scrolling when overlay is open
            document.body.style.overflow = 'hidden';
        }
    }

    async moveCurrentFile(actionType) {
        // One file action at a time (G1). A second Like arriving during this method's awaits read
        // the same currentFile and failed at fs.rename with ENOENT — and, with a video on screen,
        // raced forceVideoCleanup against the next render. Refused rather than queued: the press
        // targets a file the user has not seen yet. So does a press while a folder opens (G3 member 1): the new list is
        // in place before its first file is on screen. And one behind a tournament prompt: entry has reset the cursor
        // with no render, and focus can reach the rating buttons (PR #95 round 2).
        if (this._fileOpInFlight || this._folderLoadInFlight || this._tournamentPromptOpen()) return;
        if (this.mediaFiles.length === 0 || this.isLoading) return;
        if (!this.areFoldersConfigured()) {
            this.showNotification('Configure like/dislike folders in Settings (F1)', 'error');
            return;
        }
        // Before the first await: the video cleanup below must not run for a move main would
        // refuse (G1 re-pick, review C1).
        if (this._refuseIfNeedsRegrant([actionType], 'move')) return;

        this._fileOpInFlight = true;
        try {
            const currentFile = this.mediaFiles[this.currentIndex];
            const targetFolderPath = actionType === 'like' ? this.customLikeFolder : this.customDislikeFolder;
            const targetFolderName = window.electronAPI.path.basename(targetFolderPath);

            // Extract ML features BEFORE moving file (while media is still accessible)
            let mlFeatures = null;
            if (this.isMlEnabled && this.mlWorker) {
                let rawFeatures = this.featureCache.get(currentFile.path);
                if (!rawFeatures && this.currentMedia) {
                    // The visit the move started in, taken before the await: a result lands only in its own visit,
                    // whatever happens across the extraction (PR #86 close-out cut 8).
                    const visit = this.featureCacheStore.visit;
                    try {
                        rawFeatures = await this.extractFeaturesFromDisplayedMedia();
                        if (rawFeatures) {
                            this.featureCacheStore.putFeature(visit, currentFile.path, rawFeatures);
                        }
                    } catch (err) {
                        console.warn('Could not extract ML features:', err);
                    }
                }
                // Use combined features (64-dim basic + 512-dim CLIP) for ML pipeline
                const combined = this.getCombinedFeatures(currentFile.path);
                mlFeatures = combined || (rawFeatures ? Array.from(rawFeatures) : null);
            }

            try {
                // The folder is checked (and created if the user agrees) BEFORE the video is torn
                // down, so a refused or declined move leaves it playing (deep review #7, as C1).
                const folderExists = await window.electronAPI.checkFolderExists(targetFolderPath);
                if (folderExists === null) {
                    this._refuseUngrantedFolder(actionType); // refused by main, not missing
                    return;
                }
                if (!folderExists) {
                    const shouldCreate = await this.showFolderCreationDialog(targetFolderPath);
                    if (!shouldCreate) return;

                    const createResult = await window.electronAPI.createFolder(targetFolderPath);
                    if (!createResult.success) {
                        throw new Error(createResult.error);
                    }
                }

                // For videos, ensure proper cleanup before moving
                if (this.currentMedia && this.currentMedia.tagName === 'VIDEO') {
                    await this.forceVideoCleanup();
                    // Additional wait for file handles to be fully released
                    await new Promise((resolve) => setTimeout(resolve, 500));
                }

                // Move the file
                const moveResult = await window.electronAPI.moveFile({
                    sourcePath: currentFile.path,
                    targetFolder: targetFolderPath,
                    fileName: currentFile.name,
                });

                if (!moveResult.success) {
                    throw new Error(moveResult.error);
                }

                // Store move in history for undo functionality (mlFeatures feeds
                // restoreFeatureCachesFromHistory's cache restoration on undo)
                const historyEntry = {
                    fileName: currentFile.name,
                    originalPath: currentFile.path,
                    newPath: moveResult.targetPath,
                    fileSize: currentFile.size,
                    fileMtimeMs: currentFile.mtimeMs,
                    fileType: currentFile.type,
                    actionType: actionType,
                    mlFeatures: mlFeatures ? Array.from(mlFeatures) : null,
                    ...this._captureUndoFields(currentFile),
                };
                this.moveHistory.push(historyEntry);

                // Show success notification (if enabled)
                if (this.showRatingConfirmations) {
                    const fileName =
                        currentFile.name.length > 20 ? currentFile.name.substring(0, 20) + '...' : currentFile.name;
                    this.showNotification(
                        `${actionType === 'like' ? '👍' : '👎'} Moved ${fileName} to ${targetFolderName}`,
                        actionType === 'like' ? 'success' : 'dislike'
                    );
                }

                // Remove current file from array and clean up caches
                this.removeFileFromList(currentFile.path, { dropLabel: true });

                // Wrap to start when rating the last file (intentional UX: cycle through all files)
                if (this.mediaFiles.length > 0 && this.currentIndex >= this.mediaFiles.length) {
                    this.currentIndex = 0;
                }

                this.updateFolderInfo();
                // showMedia() reaches the render, which takes isLoading, with no task boundary after finally
                // releases _fileOpInFlight, so no input lands between the gates until the next file paints.
                this.showMedia();
            } catch (error) {
                console.error('Error moving file:', error);
                this.showError(`Failed to move file: ${error.message}`);
            }
        } finally {
            this._fileOpInFlight = false;
        }
    }

    async moveToSpecialFolder(side = null) {
        // Check if special folder is configured
        if (!this.customSpecialFolder) {
            this.showNotification('Configure special folder in Settings (F1)', 'error');
            return;
        }

        // Shared by all three modes; see moveCurrentFile for why a second file action is refused.
        if (this.isLoading || this._fileOpInFlight || this._folderLoadInFlight || this._tournamentPromptOpen()) return;
        // Before the pane/video cleanup below (G1 re-pick, review C1).
        if (this._refuseIfNeedsRegrant(['special'], 'move')) return;
        this.signalUserActivity();

        this._fileOpInFlight = true;
        try {
            // Determine which file to move based on mode and side
            let fileToMove;
            let fileIndex;
            let remainingFile = null;

            if (side === 'left' || side === 'right') {
                // Compare mode - use stored file references (set by showCompareMedia)
                if (this.mediaFiles.length < 2) return;

                const leftFile = this.compareLeftFile;
                const rightFile = this.compareRightFile;

                if (!leftFile || !rightFile) return;

                // Get the file to move and the remaining file
                fileToMove = side === 'left' ? leftFile : rightFile;
                remainingFile = side === 'left' ? rightFile : leftFile;

                // Find actual indices in the array
                fileIndex = this.mediaFiles.findIndex((f) => f.path === fileToMove.path);

                if (fileIndex === -1) return;
            } else {
                // Single mode
                if (this.mediaFiles.length === 0) return;
                fileIndex = this.currentIndex;
                fileToMove = this.mediaFiles[fileIndex];
            }

            if (!fileToMove) return;

            const targetFolderPath = this.customSpecialFolder;

            // The folder is checked (and created if the user agrees) BEFORE any media is torn down,
            // so a refused or declined move leaves it on screen (deep review #7, as C1).
            try {
                const folderExists = await window.electronAPI.checkFolderExists(targetFolderPath);
                if (folderExists === null) {
                    this._refuseUngrantedFolder('special'); // refused by main, not missing
                    return;
                }
                if (!folderExists) {
                    if (!(await this.showFolderCreationDialog(targetFolderPath))) return;
                    const createResult = await window.electronAPI.createFolder(targetFolderPath);
                    if (!createResult.success) {
                        throw new Error(createResult.error);
                    }
                }
            } catch (error) {
                console.error('Error moving file to special folder:', error);
                this.showError(`Failed to move file: ${error.message}`);
                return;
            }

            if (side === 'left' || side === 'right') {
                // Cleanup both media before moving
                const cleanupPromises = [];
                if (this.leftMedia) {
                    cleanupPromises.push(this.cleanupCompareMedia('left'));
                }
                if (this.rightMedia) {
                    cleanupPromises.push(this.cleanupCompareMedia('right'));
                }
                await Promise.all(cleanupPromises);
                await new Promise((resolve) => setTimeout(resolve, 50));
            } else if (this.currentMedia && this.currentMedia.tagName === 'VIDEO') {
                // For videos, ensure proper cleanup before moving
                await this.forceVideoCleanup();
                await new Promise((resolve) => setTimeout(resolve, 500));
            }
            const targetFolderName = window.electronAPI.path.basename(targetFolderPath);

            // Extract ML features BEFORE moving file (while media is still accessible).
            // Captured into history so undo can restore feature caches that
            // removeFileFromList clears below.
            let mlFeatures = null;
            if (this.isMlEnabled && this.mlWorker) {
                const combined = this.getCombinedFeatures(fileToMove.path);
                const rawFeatures = this.featureCache.get(fileToMove.path);
                mlFeatures = combined || (rawFeatures ? Array.from(rawFeatures) : null);
            }

            try {
                // Move the file
                const moveResult = await window.electronAPI.moveFile({
                    sourcePath: fileToMove.path,
                    targetFolder: targetFolderPath,
                    fileName: fileToMove.name,
                });

                if (!moveResult.success) {
                    throw new Error(moveResult.error);
                }

                // Store move in history for undo functionality
                const historyEntry = {
                    fileName: fileToMove.name,
                    originalPath: fileToMove.path,
                    newPath: moveResult.targetPath,
                    fileSize: fileToMove.size,
                    fileMtimeMs: fileToMove.mtimeMs,
                    fileType: fileToMove.type,
                    actionType: 'special',
                    mlFeatures: mlFeatures ? Array.from(mlFeatures) : null,
                    ...this._captureUndoFields(fileToMove),
                };

                // Compare mode: what the undo needs to bring the pair back as it was (G2, CompareQueue.planSpecialUndo)
                if (side === 'left' || side === 'right') {
                    Object.assign(historyEntry, {
                        compareMode: true,
                        compareSide: side,
                        remainingFile,
                        movedFileIndex: fileIndex,
                        orderGeneration: this._orderGeneration,
                        prevPairIndex: this.mlComparePairIndex,
                    });
                }

                this.moveHistory.push(historyEntry);

                // Show success notification
                if (this.showRatingConfirmations) {
                    const fileName =
                        fileToMove.name.length > 20 ? fileToMove.name.substring(0, 20) + '...' : fileToMove.name;
                    this.showNotification(`📁 Moved ${fileName} to ${targetFolderName}`, 'info');
                }

                // Remove file from array and clean up caches
                this.removeFileFromList(fileToMove.path, { dropLabel: true });

                // Tournament mode: also drop the moved file from the engine. `trackUndo` records it
                // on engine.history as a `special` entry, IN ORDER with the picks, so Ctrl+A reverses
                // whichever action happened last; `meta` carries this moveHistory entry back to
                // handleTournamentUndo (opaque to the engine). The state write is debounced
                // (non-blocking) — a crash before it lands is self-healing, since the file is gone
                // from disk and resume reconciliation prunes it anyway.
                if (this.isTournamentMode && this.tournament.engine) {
                    this.tournament.engine.removeFile(fileToMove.path, {
                        trackUndo: true,
                        kind: 'special',
                        meta: historyEntry,
                    });
                    this.tournament._schedulePersist(this.baseFolderPath);
                }

                // Compare mode keeps the queue's place (G2): the partner stays on screen, with the file after it, and its
                // index goes in the entry for the undo. AI-sorted compare's mlComparePairIndex is left as it is.
                if (side === 'left' || side === 'right') {
                    const partnerIndex = this.mediaFiles.findIndex((f) => f.path === remainingFile.path);
                    historyEntry.partnerIndexAfterMove = partnerIndex;
                    const length = this.mediaFiles.length;
                    this.currentIndex = CompareQueue.cursorAfterSpecialMove(partnerIndex, length, this.currentIndex);
                }

                this.updateFolderInfo();

                // Tournament mode: re-render via engine, skip compare/single navigation logic
                if (this.isTournamentMode) {
                    await this.showTournamentPair();
                    return;
                }

                // Navigate based on mode
                if (side === 'left' || side === 'right') {
                    // In compare mode, show next pair
                    if (this.mediaFiles.length >= 2) {
                        this.showMedia();
                    } else if (this.mediaFiles.length === 1) {
                        // Only one file left, switch to single mode
                        this.switchToSingleModeUI();
                        this.showNotification('Last file in compare mode — switched to single view', 'info');
                        this.currentIndex = 0;
                        await this.showMedia();
                    } else {
                        // No files left — preserve undo
                        if (this.moveHistory.length > 0) {
                            this.switchToSingleModeUI();
                            this.showNotification('All files rated — press Ctrl+Z to undo', 'info');
                            this.showEmptyStateWithUndo();
                        } else {
                            this.showDropZone();
                        }
                    }
                } else {
                    // Single mode - show next media
                    if (this.mediaFiles.length > 0) {
                        this.showMedia();
                    } else if (this.moveHistory.length > 0) {
                        this.showNotification('All files rated — press Ctrl+Z to undo', 'info');
                        this.showEmptyStateWithUndo();
                    } else {
                        this.showDropZone();
                    }
                }
            } catch (error) {
                console.error('Error moving file to special folder:', error);
                this.showError(`Failed to move file: ${error.message}`);
            }
        } finally {
            this._fileOpInFlight = false;
        }
    }

    // New method for thorough video cleanup before file operations
    async forceVideoCleanup() {
        if (!this.currentMedia || this.currentMedia.tagName !== 'VIDEO') return;

        this.isBeingCleaned = true;

        // Remove all event listeners first
        this.videoEventListeners.forEach(({ event, handler }) => {
            this.currentMedia.removeEventListener(event, handler);
        });
        this.videoEventListeners = [];

        // Aggressively clean up video
        const video = this.currentMedia;
        video.pause();
        video.currentTime = 0;
        video.removeAttribute('src');
        video.load();

        // Wait for cleanup to complete
        await new Promise((resolve) => setTimeout(resolve, 100));

        // Remove from DOM
        if (video.parentNode) {
            video.remove();
        }

        // Release only our own reference. By the end of the 100 ms wait a render may already have
        // installed the NEXT media; nulling that one left its load handler (which requires
        // currentMedia to be its element) ignoring the event, so isLoading never cleared — the
        // held-Like blank view with dead controls (G1 spec F3, reproduced in Phase 0).
        if (this.currentMedia === video) {
            this.currentMedia = null;
        }
        this.isBeingCleaned = false;

        // Force garbage collection if available
        if (window.gc) {
            window.gc();
        }
    }

    setupEventListeners() {
        // A mouse click never leaves a button holding keyboard focus (G2 final review F5). Enter is unbound in
        // single mode and never prevented, so a focused button takes it: after a click on Restore Order, the
        // "F then Enter" of a bulk dislike whose F was dropped mid-render pressed Restore Order and discarded
        // every skip. Bubble phase, after the button's own handler; only pointer clicks (detail > 0) — a
        // keyboard activation (detail 0) keeps focus, for accessibility. The bulk-dislike dialog focuses its
        // confirm button programmatically, and a click on either of its buttons closes it first.
        document.addEventListener('click', (e) => {
            if (e.detail > 0) {
                e.target.closest?.('button')?.blur();
            }
        });

        // The recent-folders list sits inside the drop zone, whose click opens the dialog: a click on the list is not
        // a click on the drop zone (G4 spec F3). Skipped here rather than stopped at the list, so document click
        // listeners (the button blur above) still see list clicks (G4 final review F2). composedPath(), NOT
        // contains(e.target): a ✕ re-renders the list (replaceChildren) before its click bubbles here, so the target
        // is already detached and contains() is false — the dialog opened on every ✕. The path is fixed at
        // dispatch, so it still holds the list.
        this.dropZone.addEventListener('click', (e) => {
            if (this.recentFoldersDrop && e.composedPath().includes(this.recentFoldersDrop)) {
                return;
            }
            this.openFolderDialog();
        });

        this.dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            this.dropZone.classList.add('dragover');
        });

        this.dropZone.addEventListener('dragleave', () => {
            this.dropZone.classList.remove('dragover');
        });

        this.dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            this.dropZone.classList.remove('dragover');
            this.handleFolderDrop(e);
        });

        if (this.recentFoldersBtn) {
            this.recentFoldersBtn.addEventListener('click', () => this.toggleRecentFoldersMenu());
        }
        if (this.recentFoldersMenu) {
            // The document wheel handler navigates: over the open menu it would change the file behind it (and on
            // the AI order record a skip). Since G4 final review F6 that handler also returns while the menu is open,
            // wherever the pointer is, so this is defence in depth. The menu never scrolls — 8 rows at most.
            this.recentFoldersMenu.addEventListener('wheel', (e) => e.stopPropagation());
        }

        this.likeBtn.addEventListener('click', () => this.handleLike());
        this.dislikeBtn.addEventListener('click', () => this.handleDislike());
        if (this.dislikeSkippedBtn) {
            this.dislikeSkippedBtn.addEventListener('click', () => this.dislikeSkippedFiles());
        }
        this.cancelBtn.addEventListener('click', () => this.handleCancel());
        if (this.specialBtn) {
            this.specialBtn.addEventListener('click', () => this.moveToSpecialFolder());
        }

        this.playPauseBtn.addEventListener('click', () => this.togglePlayPause());
        this.volumeSlider.addEventListener('input', (e) => this.setVolume(e.target.value));
        this.progressSlider.addEventListener('input', (e) => this.seekVideo(e.target.value));
        this.skipBackwardBtn.addEventListener('click', () => this.skipVideo(-10));
        this.skipForwardBtn.addEventListener('click', () => this.skipVideo(10));

        this.navPrev.addEventListener('click', () => this.previousMedia());
        this.navNext.addEventListener('click', () => this.nextMedia());
        if (this.changeFolderBtn) {
            this.changeFolderBtn.addEventListener('click', async () => {
                // switchToFolder would refuse the pick; refuse before the dialog instead (PR #81 review #1).
                if (this._refuseIfFolderLoadInFlight()) {
                    return;
                }
                // Before the dialog, not on a pick: a check answering while the dialog is open must not open a
                // folder or a second dialog behind it. A Cancel does not revive that click (PR #81 review #4).
                this._folderIntentGen += 1; // a recent-folder check in flight drops its decision (G4 final review F1)
                const folderPath = await window.electronAPI.openFolderDialog();
                if (folderPath) {
                    await this.switchToFolder(folderPath);
                }
            });
        }

        // Info toggle button click to show/hide file info panel
        if (this.infoToggleBtn) {
            this.infoToggleBtn.addEventListener('click', () => this.toggleFileInfo());
        }

        // File info close button
        if (this.fileInfoClose) {
            this.fileInfoClose.addEventListener('click', () => this.hideFileInfo());
        }

        // Filename click to copy
        if (this.fileName) {
            this.fileName.style.cursor = 'pointer';
            this.fileName.addEventListener('click', async () => {
                if (this.mediaFiles.length > 0 && this.currentIndex < this.mediaFiles.length) {
                    const currentFile = this.mediaFiles[this.currentIndex];
                    try {
                        await navigator.clipboard.writeText(currentFile.name);
                        this.showNotification('📋 Filename copied!', 'success');
                    } catch (error) {
                        console.error('Failed to copy filename:', error);
                        this.showNotification('Failed to copy filename', 'error');
                    }
                }
            });
        }

        // Left file info toggle click to copy filename
        if (this.leftFileInfoToggle) {
            this.leftFileInfoToggle.addEventListener('click', async () => {
                // Use stored file reference (works for both AI-sorted and regular mode)
                const leftFile = this.compareLeftFile;
                if (leftFile) {
                    try {
                        await navigator.clipboard.writeText(leftFile.name);
                        this.showNotification('📋 Left filename copied!', 'success');
                    } catch (error) {
                        console.error('Failed to copy filename:', error);
                        this.showNotification('Failed to copy filename', 'error');
                    }
                }
            });
        }

        // Right file info toggle click to copy filename
        if (this.rightFileInfoToggle) {
            this.rightFileInfoToggle.addEventListener('click', async () => {
                // Use stored file reference (works for both AI-sorted and regular mode)
                const rightFile = this.compareRightFile;
                if (rightFile) {
                    try {
                        await navigator.clipboard.writeText(rightFile.name);
                        this.showNotification('📋 Right filename copied!', 'success');
                    } catch (error) {
                        console.error('Failed to copy filename:', error);
                        this.showNotification('Failed to copy filename', 'error');
                    }
                }
            });
        }

        // Help button
        if (this.helpBtn) {
            this.helpBtn.addEventListener('click', () => this.toggleHelp());
        }

        // Sort similarity button
        if (this.sortSimilarityBtn) {
            this.sortSimilarityBtn.addEventListener('click', (e) => this.handleSortBySimilarity(e.shiftKey));
        }

        // Sort by prediction button
        if (this.sortPredictionBtn) {
            this.sortPredictionBtn.addEventListener('click', () => this.handleSortByPrediction());
        }

        // The out-of-date chip re-sorts in place, keeping skips (G2). Never the plain button's handler:
        // on a sorted list that one means Restore Order.
        if (this.resortPredictionBtn) {
            this.resortPredictionBtn.addEventListener('click', () => this.handleSortByPrediction({ resort: true }));
        }

        if (this.sortAlgorithmSelect) {
            this.sortAlgorithmSelect.addEventListener('change', (e) => {
                this.sortAlgorithm = e.target.value;
                localStorage.setItem('sortAlgorithm', e.target.value);
                this.updateSortSettingsVisibility(); // Show/hide K settings
                console.log(`Sorting algorithm changed to: ${e.target.value}`);
            });
        }

        if (this.sortKValueInput) {
            this.sortKValueInput.addEventListener('change', (e) => {
                const value = parseInt(e.target.value, 10);
                if (value >= 10) {
                    localStorage.setItem('sortKValue', value.toString());
                    console.log(`K value changed to: ${value}`);
                } else {
                    // Reset to minimum
                    e.target.value = 10;
                    localStorage.setItem('sortKValue', '10');
                }
            });
        }

        // Help overlay close button
        const helpCloseBtn = document.getElementById('helpCloseBtn');
        if (helpCloseBtn) {
            helpCloseBtn.addEventListener('click', () => this.toggleHelp());
        }

        const resetShortcutsBtn = document.getElementById('resetShortcutsBtn');
        if (resetShortcutsBtn) {
            resetShortcutsBtn.addEventListener('click', () => this.resetShortcuts());
        }

        // Close help overlay when clicking on background
        const helpOverlay = document.getElementById('helpOverlay');
        if (helpOverlay) {
            helpOverlay.addEventListener('click', (e) => {
                // Only close if clicking on the overlay itself, not the content
                if (e.target === helpOverlay) {
                    this.toggleHelp();
                }
            });
        }

        // Settings toggle for rating confirmations
        const ratingConfirmToggle = document.getElementById('showRatingConfirmationsToggle');
        if (ratingConfirmToggle) {
            ratingConfirmToggle.checked = this.showRatingConfirmations;
            ratingConfirmToggle.addEventListener('change', (e) => {
                this.showRatingConfirmations = e.target.checked;
                localStorage.setItem('showRatingConfirmations', e.target.checked.toString());
            });
        }

        // Settings toggle for auto-close errors
        const autoCloseErrorsToggle = document.getElementById('autoCloseErrorsToggle');
        if (autoCloseErrorsToggle) {
            autoCloseErrorsToggle.checked = this.autoCloseErrors;
            autoCloseErrorsToggle.addEventListener('change', (e) => {
                this.autoCloseErrors = e.target.checked;
                localStorage.setItem('autoCloseErrors', e.target.checked.toString());
            });
        }

        // Settings toggle for ML prediction
        const mlPredictionToggle = document.getElementById('mlPredictionToggle');
        if (mlPredictionToggle) {
            mlPredictionToggle.checked = this.isMlEnabled;
            mlPredictionToggle.addEventListener('change', (e) => {
                this.isMlEnabled = e.target.checked;
                localStorage.setItem('mlPredictionEnabled', e.target.checked.toString());
                if (this.isMlEnabled && !this.mlWorker) {
                    this.initializeMlWorker();
                }
                this.updateSortPredictionButton();
                if (!this.isMlEnabled) {
                    this.hidePredictionBadges();
                }
            });
        }

        // Settings toggle for prediction badges
        const showPredictionBadgesToggle = document.getElementById('showPredictionBadgesToggle');
        if (showPredictionBadgesToggle) {
            showPredictionBadgesToggle.checked = this.showPredictionBadges;
            showPredictionBadgesToggle.addEventListener('change', (e) => {
                this.showPredictionBadges = e.target.checked;
                localStorage.setItem('showPredictionBadges', e.target.checked.toString());
                if (this.showPredictionBadges) {
                    this.updatePredictionBadges();
                } else {
                    this.hidePredictionBadges();
                }
            });
        }

        // Feature extraction worker count setting
        const workerCountInput = document.getElementById('featureWorkerCountInput');
        if (workerCountInput) {
            workerCountInput.value = this.featureWorkerCount;
            workerCountInput.addEventListener('change', (e) => {
                let value = parseInt(e.target.value, 10);
                if (isNaN(value) || value < 1) value = 1;
                if (value > 8) value = 8;
                e.target.value = value;
                this.featureWorkerCount = value;
                localStorage.setItem('featureWorkerCount', value.toString());
            });
        }

        // Settings toggle for CLIP features
        const clipToggle = document.getElementById('clipFeaturesToggle');
        if (clipToggle) {
            clipToggle.checked = this.enableClipFeatures;
            clipToggle.addEventListener('change', async () => {
                this.enableClipFeatures = clipToggle.checked;
                localStorage.setItem('enableClipFeatures', String(clipToggle.checked));
                this.resetMlModel();

                if (!clipToggle.checked) {
                    // Cancel any pending 30s CLIP unload — Group E pattern (4918aa7)
                    // requires every code path that changes CLIP state to clear the timer.
                    if (this.clipUnloadTimer !== null) {
                        clearTimeout(this.clipUnloadTimer);
                        this.clipUnloadTimer = null;
                    }
                    // Revert sortAlgorithm + dropdown synchronously first so the UI reflects
                    // the new state instantly (no transient where dropdown shows CLIP but
                    // CLIP is disabled). Then await the cache deletion IPC.
                    if (this.sortAlgorithm === 'clip') {
                        this.sortAlgorithm = 'vptree';
                        localStorage.setItem('sortAlgorithm', 'vptree');
                        if (this.sortAlgorithmSelect) {
                            this.sortAlgorithmSelect.value = 'vptree';
                        }
                    }
                    // Persisted 'clip' sort cache may now reference files without vectors
                    // or vectors from a model version that won't load again — drop it.
                    try {
                        await this.deleteSortCache('clip');
                    } catch (_e) {
                        // Best-effort cleanup — deleteSortCache already shows a notification
                        // on failure. Explicit catch makes the contract obvious.
                    }
                }
                // Toggle-on is intentionally lazy (Group P3): enabling CLIP only advertises the
                // capability; vectors are produced on first use of an AI feature, not on toggle.
            });
        }

        // Escape hatch for the fingerprint-keyed model cache (Task 9). If a training-set
        // descriptor ever misses an input, this is the only way a user can force a rebuild short
        // of touching a training folder — so it exists on purpose, not as a convenience.
        const rebuildModelBtn = document.getElementById('rebuildModelBtn');
        if (rebuildModelBtn) {
            rebuildModelBtn.addEventListener('click', () => this.handleRebuildModelClick());
        }

        // Folder settings
        this.setupFolderSettings();

        // 3-way mode selector (Single/Compare/Tournament)
        const modeButtons = document.querySelectorAll('.mode-btn');
        modeButtons.forEach((btn) => {
            btn.addEventListener('click', () => {
                this.switchMode(btn.dataset.mode);
            });
        });

        // Tournament control row buttons
        const tournamentUndoBtn = document.getElementById('tournamentUndoBtn');
        if (tournamentUndoBtn) {
            tournamentUndoBtn.addEventListener('click', () => this.handleTournamentUndo());
        }
        const tournamentBothWinBtn = document.getElementById('tournamentBothWinBtn');
        if (tournamentBothWinBtn) {
            tournamentBothWinBtn.addEventListener('click', () => this.handleTournamentDraw('win'));
        }
        const tournamentBothLoseBtn = document.getElementById('tournamentBothLoseBtn');
        if (tournamentBothLoseBtn) {
            tournamentBothLoseBtn.addEventListener('click', () => this.handleTournamentDraw('lose'));
        }
        const tournamentExitBtn = document.getElementById('tournamentExitBtn');
        if (tournamentExitBtn) {
            tournamentExitBtn.addEventListener('click', () => this.switchMode('single'));
        }

        // App-close confirm: main asks before quitting with a tournament in progress. Store the
        // unsubscribe fn (per the CLAUDE.md IPC-listener gotcha). The listener is app-lifetime,
        // so this is for teardown symmetry / test cleanup rather than a live leak in normal use.
        if (window.electronAPI.onAppCloseRequested) {
            this._removeAppCloseListener = window.electronAPI.onAppCloseRequested(() => this.handleAppCloseRequest());
        }

        // Compare-mode floating Undo button
        this.compareUndoBtn = document.getElementById('compareUndoBtn');
        if (this.compareUndoBtn) {
            this.compareUndoBtn.addEventListener('click', () => this.handleCancel());
        }

        // Compare mode event listeners (legacy viewModeBtn kept for backward-compat — hidden in UI)
        if (this.viewModeBtn) {
            this.viewModeBtn.addEventListener('click', () => this.toggleViewMode());
        }
        if (this.leftLikeBtn) {
            this.leftLikeBtn.addEventListener('click', () => this.handleLeftLike());
        }
        if (this.leftDislikeBtn) {
            this.leftDislikeBtn.addEventListener('click', () => this.handleLeftDislike());
        }
        if (this.rightLikeBtn) {
            this.rightLikeBtn.addEventListener('click', () => this.handleRightLike());
        }
        if (this.rightDislikeBtn) {
            this.rightDislikeBtn.addEventListener('click', () => this.handleRightDislike());
        }
        if (this.cancelBtnCompare) {
            this.cancelBtnCompare.addEventListener('click', () => this.handleCancel());
        }
        if (this.leftSpecialBtn) {
            this.leftSpecialBtn.addEventListener('click', () => this.moveToSpecialFolder('left'));
        }
        if (this.rightSpecialBtn) {
            this.rightSpecialBtn.addEventListener('click', () => this.moveToSpecialFolder('right'));
        }
        if (this.bothGoodBtn) {
            this.bothGoodBtn.addEventListener('click', () => this.handleBothGood());
        }
        if (this.bothBadBtn) {
            this.bothBadBtn.addEventListener('click', () => this.handleBothBad());
        }

        document.addEventListener('keydown', (e) => {
            // Behind a tournament prompt the cursor has been reset with no render: a rating key moved a file that is
            // not on screen (PR #95 review 3). Focus can still reach a button, so the file actions refuse too.
            if (this._tournamentPromptOpen() && e.key !== 'Escape' && e.key !== 'F1') return;
            // Escape closes F1 first, folder or not: help stacks above every prompt and the media (PR #100 review
            // rounds 1 and 3; with a folder open, Escape used to run behind it).
            if (e.key === 'Escape' && document.getElementById('helpOverlay')?.classList.contains('show')) {
                e.preventDefault();
                this.toggleHelp();
                return;
            }
            if (this.mediaFiles.length === 0) {
                // F1 opens help, Settings and Modules with no folder open (Escape closes it, above): a module that
                // misbehaves on a folder's first load can be turned off before one is opened (PR #100 review #9).
                if (e.key === 'F1') {
                    e.preventDefault();
                    this.toggleHelp();
                    return;
                }
                // Allow undo shortcut even when no media remains
                const mode = this.isTournamentMode ? 'tournament' : this.isCompareMode ? 'compare' : 'single';
                const keyStr = this.buildKeyString(e);
                const action = this.shortcutReverseMap[mode]?.[keyStr];
                // Ctrl+A in a form field selects its text; it must not undo a move.
                if (this._isTextEntryTarget(e.target)) return;
                if (this._isSuppressedRepeat(e, action)) {
                    e.preventDefault();
                    return;
                }
                // The undo shortcut must also fire for a tournament whose engine still holds an
                // undoable entry. #tournamentUndoBtn already consults peekUndoKind() (in
                // _renderTournamentPairOnce, where the button's disabled state is set), so
                // gating the SHORTCUT on moveHistory alone let the button read enabled while
                // Ctrl+A silently no-opped. The isTournamentMode conjunct is load-bearing:
                // executeAction('undo') resolves through the mode-keyed reverse map, so without it
                // a stale engine.history would let a SINGLE-mode Ctrl+A call handleCancel against
                // an empty moveHistory.
                const canUndo =
                    this.moveHistory.length > 0 ||
                    (this.isTournamentMode && this.tournament?.engine?.peekUndoKind() != null);
                if (action === 'undo' && canUndo) {
                    e.preventDefault();
                    this.executeAction('undo');
                }
                return;
            }

            // Fixed utility shortcuts (not customizable)
            if (e.key === 'Escape') {
                e.preventDefault();
                // Never a second switchMode while the leave prompt is open (PR #100 review round 2, #1).
                if (this._escapeLeavePrompt()) return;
                if (this.leftMediaWrapper && this.leftMediaWrapper.classList.contains('fullscreen')) {
                    this.fullscreen.cleanup(this.leftMediaWrapper);
                }
                if (this.rightMediaWrapper && this.rightMediaWrapper.classList.contains('fullscreen')) {
                    this.fullscreen.cleanup(this.rightMediaWrapper);
                }
                if (this.zoom.isZoomed()) {
                    this.zoom.reset('all');
                    return;
                }
                // Tournament: Escape pauses (exits to single mode, state preserved)
                if (this.isTournamentMode) {
                    this.switchMode('single');
                    return;
                }
                return;
            }

            if (e.key === 'F1') {
                e.preventDefault();
                this.toggleHelp();
                return;
            }

            // Escape and F1 above stay global. Everything below is a letter or digit that belongs to
            // the field when one has focus: typing "10" into the tournament Rounds box — open while
            // the dispatch mode is still 'single', where 1 is `special` — moved a file (G1 review).
            if (this._isTextEntryTarget(e.target)) return;

            if (!this.isCompareMode) {
                // Single mode fixed utilities
                if (e.key === ' ') {
                    e.preventDefault();
                    if (this.currentMedia && this.currentMedia.tagName === 'VIDEO') {
                        this.togglePlayPause();
                    }
                    return;
                }
                if (e.code === 'KeyI') {
                    e.preventDefault();
                    this.toggleFileInfo();
                    return;
                }
            } else {
                // Compare mode fixed utilities
                if (e.code === 'KeyZ') {
                    e.preventDefault();
                    if (this.leftMediaWrapper) {
                        this.fullscreen.toggle(this.leftMediaWrapper);
                    }
                    return;
                }
                if (e.code === 'KeyX') {
                    e.preventDefault();
                    if (this.rightMediaWrapper) {
                        this.fullscreen.toggle(this.rightMediaWrapper);
                    }
                    return;
                }
            }

            // Customizable shortcuts via reverse map lookup
            const mode = this.isTournamentMode ? 'tournament' : this.isCompareMode ? 'compare' : 'single';
            const keyStr = this.buildKeyString(e);
            const action = this.shortcutReverseMap[mode]?.[keyStr];
            if (this._isSuppressedRepeat(e, action)) {
                e.preventDefault();
                return;
            }
            if (action && !this.isLoading) {
                e.preventDefault();
                this.signalUserActivity();
                this.executeAction(action);
            }
        });

        // Mouse wheel navigation (or zoom when over media)
        document.addEventListener(
            'wheel',
            (e) => {
                // Don't navigate if help overlay is open
                const helpOverlayEl = document.getElementById('helpOverlay');
                if (helpOverlayEl && helpOverlayEl.classList.contains('show')) return;

                // Nor while the recent-folders menu is open, wherever the pointer is (G4 final review F6): the menu
                // owns the keyboard, and no wheel navigates behind it (G4 spec § 7). Its own wheel listener covers
                // only the pointer over it; elsewhere a wheel would change the file, and on the AI order record a
                // skip. A wheel over media still zooms: the media element's own listener
                // (ZoomManager.handleWheel) runs first and stops propagation.
                if (this._recentMenuCleanup) {
                    return;
                }

                // Tournament mode drives pair progression through the Swiss engine — wheel
                // navigation would advance currentIndex and desync the display from the
                // engine's chosen pair. Return before preventDefault, matching the help-overlay
                // guard above. Zoom over media is unaffected: the media elements' own wheel
                // listeners fire in the bubble phase before this document-level handler, which
                // never calls stopPropagation.
                if (this.isTournamentMode) return;

                if (this.mediaFiles.length === 0 || this.isLoading || this.mediaNavigationInProgress) return;

                // Check if wheel event is over a media element - handle zoom instead of navigation
                const target = e.target;
                const isOverMedia = target.classList.contains('media-display') || target.closest('.media-wrapper');

                if (isOverMedia) {
                    // Zoom is handled by the element's own wheel listener
                    // Let it propagate to the element
                    return;
                }

                // Not over media - proceed with navigation
                // Prevent default scrolling behavior
                e.preventDefault();

                // Debounce wheel events
                if (this.wheelTimeout) return;

                this.wheelTimeout = setTimeout(() => {
                    this.wheelTimeout = null;
                }, 300);

                // Navigate based on wheel direction
                if (e.deltaY > 0) {
                    // Scrolling down - next media
                    this.nextMedia();
                } else if (e.deltaY < 0) {
                    // Scrolling up - previous media
                    this.previousMedia();
                }
            },
            { passive: false }
        );
    }

    // Shared auto-hide wiring. `el` is hidden by default (CSS opacity: 0) and revealed by the
    // `show` class — while the pointer is inside `inZone(e)`, or while it is over `el` itself —
    // then hidden `delay` ms after the pointer leaves. `enabled()` gates the zone check so
    // tournament chrome ignores mouse movement outside tournament mode.
    _setupAutoHide(el, inZone, { delay = 3000, enabled = () => true } = {}) {
        if (!el) return null;
        let timeout;
        const show = () => {
            el.classList.add('show');
            clearTimeout(timeout);
            timeout = setTimeout(() => el.classList.remove('show'), delay);
        };
        const hide = () => {
            clearTimeout(timeout);
            el.classList.remove('show');
        };
        el.addEventListener('mouseenter', show);
        el.addEventListener('mouseleave', hide);
        document.addEventListener('mousemove', (e) => {
            if (enabled() && inZone(e)) show();
        });
        return { show, hide };
    }

    setupHeaderVisibility() {
        this._setupAutoHide(this.header, (e) => e.clientY < 50);

        // Tournament chrome (G2): hidden at rest to maximise viewing area. The top band spans
        // the main header AND the tournament bar (which sits at margin-top: 56px), so one
        // upward motion reveals both; the bottom band reveals the shared Undo / Both Win /
        // Both Lose row.
        const inTournament = () => this.isTournamentMode;
        this.tournamentChrome = [
            this._setupAutoHide(document.getElementById('tournamentHeader'), (e) => e.clientY < 110, {
                enabled: inTournament,
            }),
            this._setupAutoHide(
                document.getElementById('tournamentControls'),
                (e) => e.clientY > window.innerHeight - 110,
                { enabled: inTournament }
            ),
        ].filter(Boolean);
    }

    setupFileInfoVisibility() {
        // File info is now click-based, no hover logic needed
        // Panel visibility is controlled by toggleFileInfo() and hideFileInfo()
    }

    toggleFileInfo() {
        if (this.fileInfo.classList.contains('show')) {
            this.hideFileInfo();
        } else {
            this.showFileInfo();
        }
    }

    showFileInfo() {
        this.fileInfo.style.display = 'block';
        // Small delay to allow display:block to take effect before adding show class
        requestAnimationFrame(() => {
            this.fileInfo.classList.add('show');
        });
        if (this.infoToggleBtn) {
            this.infoToggleBtn.classList.add('active');
        }
    }

    hideFileInfo() {
        this.fileInfo.classList.remove('show');
        if (this.infoToggleBtn) {
            this.infoToggleBtn.classList.remove('active');
        }
        // Hide after transition completes
        setTimeout(() => {
            if (!this.fileInfo.classList.contains('show')) {
                this.fileInfo.style.display = 'none';
            }
        }, 300);
    }

    setupControlsVisibility() {
        let controlsTimeout;
        let videoControlsTimeout;
        let isHoveringControl = false;

        const showControls = () => {
            this.controls.classList.add('show');
            this.navInfo.classList.add('show');
            this.navPrev.classList.add('show');
            this.navNext.classList.add('show');
            if (this.videoControls.style.display === 'flex') {
                this.videoControls.classList.add('show');
            }
            clearTimeout(controlsTimeout);
            clearTimeout(videoControlsTimeout);
        };

        const hideControls = () => {
            controlsTimeout = setTimeout(() => {
                this.controls.classList.remove('show');
                this.navInfo.classList.remove('show');
                this.navPrev.classList.remove('show');
                this.navNext.classList.remove('show');
            }, 300);

            videoControlsTimeout = setTimeout(() => {
                this.videoControls.classList.remove('show');
            }, 300);
        };

        document.addEventListener('mousemove', () => {
            if (this.mediaFiles.length > 0) {
                showControls();
                clearTimeout(controlsTimeout);
                clearTimeout(videoControlsTimeout);

                // Only set timeout to hide if mouse is not hovering over controls
                if (!isHoveringControl) {
                    controlsTimeout = setTimeout(() => {
                        this.controls.classList.remove('show');
                        this.navInfo.classList.remove('show');
                        this.navPrev.classList.remove('show');
                        this.navNext.classList.remove('show');
                        this.videoControls.classList.remove('show');
                    }, 2000);
                }
            }
        });

        [this.controls, this.videoControls, this.navInfo, this.navPrev, this.navNext].forEach((element) => {
            element.addEventListener('mouseenter', () => {
                isHoveringControl = true;
                clearTimeout(controlsTimeout);
                clearTimeout(videoControlsTimeout);
                showControls();
            });

            element.addEventListener('mouseleave', () => {
                isHoveringControl = false;
                hideControls();
            });
        });
    }

    async openFolderDialog() {
        if (!window.electronAPI) {
            this.showError('Electron API not available');
            return;
        }

        try {
            console.log('Opening folder dialog...');
            // Before the dialog, not on a pick, as in change-folder's handler (PR #81 review #4).
            this._folderIntentGen += 1; // a recent-folder check in flight drops its decision (G4 final review F1)
            const folderPath = await window.electronAPI.openFolderDialog();
            console.log('Selected folder:', folderPath);

            if (folderPath) {
                await this.loadFolder(folderPath);
            }
        } catch (error) {
            console.error('Error opening folder:', error);
            this.showError(`Failed to open folder dialog: ${error.message}`);
        }
    }

    async handleFolderDrop(event) {
        event.preventDefault();
        this.dropZone.classList.remove('dragover');

        const items = Array.from(event.dataTransfer.files);
        console.log('Dropped items:', items);

        if (items.length > 0 && items[0].path) {
            const folderPath = items[0].path;
            console.log('Dropped folder path:', folderPath);
            await this.loadFolder(folderPath);
        } else {
            this.showError('Please drop a folder, not individual files');
        }
    }

    async loadFolder(folderPath) {
        // A file action (G1 guard) is moving files: a folder change now would leave the screen and the
        // cursor on different files when it finishes, and push the old folder's history entry into the new
        // folder's moveHistory (G2 review). switchToFolder (change-folder, the header recent-folders menu) refuses
        // before its own reset (G2 final review); this stays as defence in depth for the other callers.
        // One load at a time (PR #81 review #1): switchToFolder and openRecentFolder refuse first too, and ▾ is
        // disabled while one runs; this covers a folder dropped on the window. None while the close flow saves: its
        // visit would never end, since the close ended the modules' visit before saving (PR #100 review #14).
        if (this._closeSaveInFlight || this._refuseIfFileOpInFlight() || this._refuseIfFolderLoadInFlight()) {
            return;
        }
        // A load that starts is a change of folder: a recent-folder check still in flight drops its decision
        // (G4 final review F1). After the refusal (a refused load changes nothing), before any await.
        this._folderIntentGen += 1;
        this._closeTournamentPrompts(); // their buttons would act on the folder that opens (PR #95 review 7)
        if (!window.electronAPI) {
            this.showError('Electron API not available');
            return;
        }

        // Held until this load settles, on every path. Two loads used to interleave: the older one's ratings read
        // resolved against the newer folder's files and saved into that folder's .bulk_rated.json.
        this._folderLoadInFlight = true;
        try {
            this._updateRecentFoldersButton(); // inside the try: the finally must release the flag whatever throws
            console.log('Loading folder:', folderPath);
            this.showLoadingSpinner();
            // The modules start with the app; a load waits for them (a hung one for at most 5 s) under the spinner.
            await this.moduleHost.ready;

            const result = await window.electronAPI.loadFolder(folderPath);
            console.log('Load result:', result);

            this.hideLoadingSpinner();

            // Folder switches always exit tournament mode (mode is folder-scoped, mirrors the compare-mode reset
            // pattern from fbc6125). Before every branch, a failed load included: after a header switch's Save &
            // leave or Discard the engine is already gone, and a failure that returned first left tournament mode
            // on with no engine (PR #81 review #2).
            if (this.isTournamentMode) this.exitTournamentMode();

            if (!result.success) {
                this.showDropZone();
                this.showError(result.error || 'Failed to load folder');
                return;
            }

            // This folder's grant covers any saved like/dislike/special folder inside it (G1), so a
            // mark may be stale now, or a reply still in flight from before this grant would re-mark
            // it (deep review #13): invalidate that reply and re-check whenever a folder is saved,
            // marks or no marks. Not awaited; refreshFolderGrants never rejects.
            if (this.customLikeFolder || this.customDislikeFolder || this.customSpecialFolder) {
                this._grantRefreshGen++;
                this.refreshFolderGrants();
            }

            // Same reasoning as exitTournamentMode above: must also run BEFORE both branches
            // diverge, or switching to an EMPTY folder would skip all four — leaving an
            // in-flight sort/extraction running against the folder that's about to disappear.
            // A skipped _abortInFlightPredictionSort() in particular never settles the pending
            // runMlSort promise, so isPredictionSorting stays true and (via the shared
            // sortAbortController mutual-exclusion guard) wedges BOTH sort paths, not just the
            // one that was running. _invalidateSimilarityRun() makes any similarity run stale
            // (G2 spec § 6), even when the same folder is reopened: a stale run writes nothing,
            // so the old run can neither save its hashes nor reorder the folder that loads now.
            // The old folder's visit ends here too, unless _switchToFolderNow already ended it
            // (spec my call 11): its flush freezes its copy now, while mediaFiles still lists the
            // old folder, and a new visit begins on each branch below, the empty one included.
            this.cancelBackgroundExtraction();
            this._invalidateSimilarityRun();
            this._abortInFlightPredictionSort();
            this.featureCacheStore.endVisit();
            this.moduleHost.endVisit();
            this._bulkRatedSaveWarning = { warned: false }; // a failed .bulk_rated.json write warns once per visit

            if (result.files.length === 0) {
                this.mediaFiles = [];
                this.baseFolderPath = folderPath;
                this.currentFolderPath = window.electronAPI.path.basename(folderPath);
                this.currentIndex = 0;
                this.moveHistory = [];
                this._onOrderChanged('folder');
                this.tournament.releaseEngine(); // a pick still in the debounce goes to the folder it was made in
                this.featureCache.clear();
                this.clipCache.clear();
                this.featureMetadata.clear();
                this.featureCacheStore.beginVisit(folderPath);
                this.moduleHost.beginVisit(folderPath);
                this.showDropZone();
                this.showError('No media files found in the selected folder');
                return;
            }

            this.mediaFiles = result.files;
            this.baseFolderPath = folderPath;
            this.currentFolderPath = window.electronAPI.path.basename(folderPath);
            this.currentIndex = 0;
            this.moveHistory = [];

            // A saved tournament in this folder is offered when the user enters Tournament mode
            // (see enterTournamentMode), not on folder open. Drop any stale in-memory engine so
            // switching folders never carries a previous folder's tournament across (its pending pick is written).
            this.tournament.releaseEngine();
            // Reset sorting state when loading new folder
            this.isSortedBySimilarity = false;
            this.isSortedByPrediction = false;
            this.originalMediaFiles = [];
            this._onOrderChanged('folder');
            this.perceptualHashes.clear();
            this._hashCacheMergedFolder = null;
            this.featureCache.clear();
            this.clipCache.clear();
            this.featureMetadata.clear();
            this.featureCacheStore.beginVisit(folderPath);
            this.moduleHost.beginVisit(folderPath);
            this.predictionScores.clear();
            // Hydrate corrective-training records for this folder (prunes stale filenames)
            await this.loadBulkRatedFile(result.statFailed);
            if (this.sortSimilarityBtn) {
                this.sortSimilarityBtn.querySelector('.btn-label').textContent = 'Sort by Similarity';
            }
            this.switchToSingleModeUI();
            this.hideDropZone();
            await this.showMedia();
            this.updateFolderInfo();
            // G4: only a folder that showed media is worth reopening (spec § 5).
            this._recordRecentFolder(folderPath);

            // Lazy extraction (Group P3): feature/CLIP vectors are produced on first use of an
            // AI feature (CLIP sort / Sort by Prediction), not on folder open — keeps large
            // folders responsive. See docs/superpowers/specs/2026-06-25-extraction-timing-design.md.
            console.log(`Successfully loaded ${this.mediaFiles.length} media files`);

            // Update ML button state (actual initialization happens when user clicks the button)
            this.updateSortPredictionButton();
        } catch (error) {
            this.hideLoadingSpinner();
            if (this.isTournamentMode) this.exitTournamentMode(); // a listing that threw (PR #81 review #2)
            this.showDropZone();
            console.error('Error loading folder:', error);
            this.showError(`Failed to load folder: ${error.message}`);
        } finally {
            this._folderLoadInFlight = false;
            this._updateRecentFoldersButton();
        }
    }

    _tournamentPromptOpen() {
        // Entry's waits count too: the cursor was reset with nothing drawn (PR #104 review round 2, #1).
        if (this._tournamentEntering) return true;
        return ['tournamentConfigModal', 'tournamentResumeModal', 'tournamentSummaryModal'].some(
            (id) => document.getElementById(id)?.style.display === 'flex'
        );
    }

    _closeTournamentPrompts() {
        this._cancelLeavePrompt?.(); // the leave prompt's own Cancel, so no stale one outlives it (PR #100 round 3)
        if (this._tournamentEntering) this._setModeHighlight('single'); // that folder opens in single mode (round 4, #3)
        this._tournamentEntering = null; // an entry or Start waiting on the folder left (PR #104 review round 3, #1)
        for (const id of ['tournamentConfigModal', 'tournamentResumeModal', 'tournamentSummaryModal']) {
            const modal = document.getElementById(id);
            if (modal) modal.style.display = 'none';
        }
    }

    hideDropZone() {
        this.dropZone.style.display = 'none';
        this.controls.style.display = 'flex';
        this.fileInfo.style.display = 'block';
        this.navInfo.style.display = 'block';
        // Show change folder button when media is shown
        if (this.changeFolderBtn) {
            this.changeFolderBtn.style.display = 'inline-flex';
        }
        if (this.recentFoldersAnchor) {
            this.recentFoldersAnchor.style.display = 'inline-flex';
            this._updateRecentFoldersButton();
        }
        // Show the 3-way mode selector when media is shown
        // (legacy #viewModeBtn stays hidden — kept only for backward-compat code refs)
        const modeSelector = document.getElementById('modeSelector');
        if (modeSelector) {
            modeSelector.style.display = 'inline-flex';
        }
        // Show help button when media is shown
        if (this.helpBtn) {
            this.helpBtn.style.display = 'inline-flex';
        }
        // Show info toggle button when media is shown (only in single mode)
        if (this.infoToggleBtn && !this.isCompareMode) {
            this.infoToggleBtn.style.display = 'flex';
        }
        // Show sort similarity button when media is shown
        if (this.sortSimilarityBtn) {
            this.sortSimilarityBtn.style.display = 'inline-flex';
        }
        if (this.sortAlgorithmSelect) {
            this.sortAlgorithmSelect.style.display = 'inline-flex';
        }
        // Show/hide K settings based on current algorithm
        this.updateSortSettingsVisibility();
        // Show/hide sort prediction button
        this.updateSortPredictionButton();
    }

    showDropZone() {
        // Remove empty-state undo prompt if present (prevents stale overlay on top of drop zone)
        const emptyState = this.mediaContainer.querySelector('.empty-state-undo');
        if (emptyState) {
            emptyState.remove();
        }
        this.dropZone.style.display = 'flex';
        this.renderRecentFolders();
        this.controls.style.display = 'none';
        this.fileInfo.style.display = 'none';
        this.navInfo.style.display = 'none';
        this.videoControls.style.display = 'none';
        // Hide change folder button when drop zone is shown
        if (this.changeFolderBtn) {
            this.changeFolderBtn.style.display = 'none';
        }
        this.closeRecentFoldersMenu();
        if (this.recentFoldersAnchor) {
            this.recentFoldersAnchor.style.display = 'none';
        }
        // Hide sort similarity button when drop zone is shown
        if (this.sortSimilarityBtn) {
            this.sortSimilarityBtn.style.display = 'none';
        }
        if (this.sortAlgorithmSelect) {
            this.sortAlgorithmSelect.style.display = 'none';
        }
        if (this.sortSettings) {
            this.sortSettings.style.display = 'none';
        }
        // Hide sort prediction button
        if (this.sortPredictionBtn) {
            this.sortPredictionBtn.style.display = 'none';
        }
        if (this.resortPredictionBtn) {
            this.resortPredictionBtn.style.display = 'none';
        }
        // Hide prediction badges
        this.hidePredictionBadges();
        if (this.currentMedia) {
            this.cleanupCurrentMedia();
        }
        // Tear down compare-mode media so stale wrappers don't survive (e.g. after Tournament Apply moved files into subfolders)
        if (this.leftMediaWrapper) {
            this.fullscreen.cleanup(this.leftMediaWrapper);
            this.leftMediaWrapper.remove();
            this.leftMediaWrapper = null;
            this.leftMedia = null;
        }
        if (this.rightMediaWrapper) {
            this.fullscreen.cleanup(this.rightMediaWrapper);
            this.rightMediaWrapper.remove();
            this.rightMediaWrapper = null;
            this.rightMedia = null;
        }
    }

    // G4 (spec § 5): the list changes only through these three. A write that throws (quota, a blocked
    // accessor) is logged; the session list still updates.
    _recordRecentFolder(folderPath) {
        this._setRecentFolders(RecentFolders.recordRecentFolder(this.recentFolders, folderPath, Date.now()));
    }

    _removeRecentFolder(folderPath) {
        this._setRecentFolders(RecentFolders.removeRecentFolder(this.recentFolders, folderPath));
    }

    _setRecentFolders(entries) {
        this.recentFolders = entries;
        try {
            localStorage.setItem('recentFolders', RecentFolders.serializeRecentFolders(entries));
        } catch (err) {
            window.electronAPI?.logError?.({
                level: 'warn',
                message: `Could not save recent folders: ${err.message}`,
                source: 'renderer',
            });
        }
        this.renderRecentFolders();
        this._updateRecentFoldersButton();
        this._refreshRecentFoldersMenu();
    }

    // One row per entry, for the drop-zone list ('drop') or the header menu ('menu'): the folder button (name;
    // full path, ellipsized, title = full path) and a sibling ✕ button. Text only — no markup is ever built
    // from a path (spec § 7). In the menu the folder on screen is marked current and disabled.
    _buildRecentFolderRows(surface) {
        return this.recentFolders.map(({ path: folderPath }) => {
            const name = RecentFolders.folderDisplayName(folderPath, window.electronAPI?.path?.basename);
            const isCurrent = surface === 'menu' && folderPath === this.baseFolderPath;

            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'recent-folder-item';
            item.title = folderPath;
            item.dataset.path = folderPath;
            if (surface === 'menu') {
                item.setAttribute('role', 'menuitem');
            }
            const nameEl = document.createElement('span');
            nameEl.className = 'recent-folder-name';
            nameEl.textContent = name;
            const pathEl = document.createElement('span');
            pathEl.className = 'recent-folder-path';
            pathEl.textContent = folderPath;
            item.append(nameEl, pathEl);
            // The row being checked keeps its "Checking…" across a re-render (a ✕ on another row, say): its
            // clicks, and every other row's, are still ignored until main answers (PR #81 review #5).
            if (folderPath === this._recentOpenInFlight) {
                item.setAttribute('aria-busy', 'true');
                pathEl.textContent = 'Checking…';
            }
            if (isCurrent) {
                item.disabled = true;
                item.classList.add('current');
                const tag = document.createElement('span');
                tag.className = 'recent-folder-current';
                tag.textContent = 'current';
                item.append(tag);
            } else {
                item.addEventListener('click', () => this.openRecentFolder(folderPath, surface));
            }

            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'recent-folder-remove';
            remove.textContent = '✕';
            remove.title = 'Remove from recent folders';
            remove.setAttribute('aria-label', `Remove "${name}" from recent folders`);
            remove.addEventListener('click', () => this._removeRecentFolder(folderPath));

            const row = document.createElement('li');
            row.className = 'recent-folder-row';
            row.append(item, remove);
            return row;
        });
    }

    // The drop-zone list (spec § 7): hidden when empty, so a first launch looks as before. Runs at init, from
    // showDropZone() and after every change. It asks main nothing: a folder is checked when it is chosen,
    // never when it is listed — one status query on an offline share holds main ~21 s (spec F7).
    renderRecentFolders() {
        const container = this.recentFoldersDrop;
        if (!container) {
            return;
        }
        container.querySelector('.recent-folders-list').replaceChildren(...this._buildRecentFolderRows('drop'));
        container.style.display = this.recentFolders.length > 0 ? 'flex' : 'none';
    }

    // The ▾ button is enabled only when the menu would list a folder other than the one on screen.
    _hasOtherRecentFolders() {
        return this.recentFolders.some((entry) => entry.path !== this.baseFolderPath);
    }

    // Also disabled while a folder loads (PR #81 review #1): change-folder's reset empties baseFolderPath before
    // the load, so every listed folder reads as "other" and the ▾ would otherwise offer a second, overlapping load.
    // loadFolder refreshes it when the load starts and when it settles.
    _updateRecentFoldersButton() {
        if (!this.recentFoldersBtn) {
            return;
        }
        const enabled = !this._folderLoadInFlight && this._hasOtherRecentFolders();
        this.recentFoldersBtn.disabled = !enabled;
        if (enabled) {
            this.recentFoldersBtn.title = 'Recent folders';
        } else if (this._folderLoadInFlight) {
            this.recentFoldersBtn.title = 'Wait for the folder to finish loading';
        } else {
            this.recentFoldersBtn.title = 'No other recent folders';
        }
    }

    toggleRecentFoldersMenu() {
        if (this._recentMenuCleanup) {
            this.closeRecentFoldersMenu();
        } else {
            this.openRecentFoldersMenu();
        }
    }

    // The header menu (spec § 7). While open it owns the keyboard — capture-phase document listeners, the
    // .bulk-dislike-modal pattern — so a rating key cannot move a file behind it; and it pins the header
    // (.menu-open): the header's auto-hide timer re-arms only in the top band, so a pointer resting in the menu
    // would otherwise fade both out after 3 s (planning amendment).
    openRecentFoldersMenu() {
        const menu = this.recentFoldersMenu;
        if (!menu || this._recentMenuCleanup || this._folderLoadInFlight || !this._hasOtherRecentFolders()) {
            return;
        }
        this._renderRecentFoldersMenu();
        menu.style.display = 'flex';
        this.recentFoldersBtn.setAttribute('aria-expanded', 'true');
        this.header.classList.add('menu-open');

        const swallow = (e) => {
            e.preventDefault();
            e.stopImmediatePropagation();
        };
        // Arrows move between the rows; Tab also reaches each row's ✕, so a ✕ stays keyboard-reachable while the
        // native Tab is swallowed. Both wrap.
        const cycle = (list, step) => {
            const at = list.indexOf(document.activeElement);
            const next = step > 0 ? (at + 1) % list.length : (at <= 0 ? list.length : at) - 1;
            list[next]?.focus();
        };
        const onKeydown = (e) => {
            swallow(e);
            const rows = [...menu.querySelectorAll('.recent-folder-item:not(:disabled)')];
            const buttons = [...menu.querySelectorAll('button:not(:disabled)')];
            if (e.key === 'Escape') {
                this.closeRecentFoldersMenu();
            } else if (e.key === 'ArrowDown') {
                cycle(rows, 1);
            } else if (e.key === 'ArrowUp') {
                cycle(rows, -1);
            } else if (e.key === 'Tab') {
                cycle(buttons, e.shiftKey ? -1 : 1);
            } else if (e.repeat) {
                // a held Enter (the one that opened the menu) chooses nothing
            } else if (e.key === 'Enter' || e.key === ' ') {
                const at = buttons.indexOf(document.activeElement);
                if (at !== -1) {
                    buttons[at].click();
                }
            }
        };
        const onPointerDown = (e) => {
            if (!menu.contains(e.target) && !this.recentFoldersBtn.contains(e.target)) {
                this.closeRecentFoldersMenu();
            }
        };
        document.addEventListener('keydown', onKeydown, true);
        document.addEventListener('keyup', swallow, true);
        document.addEventListener('pointerdown', onPointerDown, true);
        this._recentMenuCleanup = () => {
            document.removeEventListener('keydown', onKeydown, true);
            document.removeEventListener('keyup', swallow, true);
            document.removeEventListener('pointerdown', onPointerDown, true);
        };
        menu.querySelector('.recent-folder-item:not(:disabled)')?.focus();
    }

    // The one close path (spec § 11): every way out comes here, so the capture listeners never outlive the menu.
    // Idempotent.
    closeRecentFoldersMenu() {
        if (!this._recentMenuCleanup) {
            return;
        }
        this._recentMenuCleanup();
        this._recentMenuCleanup = null;
        this.recentFoldersMenu.style.display = 'none';
        this.recentFoldersBtn.setAttribute('aria-expanded', 'false');
        this.header.classList.remove('menu-open');
    }

    _renderRecentFoldersMenu() {
        this.recentFoldersMenu
            .querySelector('.recent-folders-list')
            .replaceChildren(...this._buildRecentFolderRows('menu'));
    }

    // After the list changed (a ✕ in the menu): rebuild the open menu, or close it when nothing else is left.
    _refreshRecentFoldersMenu() {
        if (!this._recentMenuCleanup) {
            return;
        }
        if (!this._hasOtherRecentFolders()) {
            this.closeRecentFoldersMenu();
            return;
        }
        this._renderRecentFoldersMenu();
        this.recentFoldersMenu.querySelector('.recent-folder-item:not(:disabled)')?.focus();
    }

    // #changeFolderBtn's handler body, moved here (G4 spec § 6) so the header's recent-folders menu opens a folder
    // exactly the way change-folder does, reset included. During an unfinished tournament both ask first, as Escape
    // and the mode buttons do (spec D3): the switch leaves the tournament without asking. A pick still in the 500 ms
    // debounce is written by releaseEngine (member 6); Save & leave flushes it first.
    async switchToFolder(folderPath) {
        if (!folderPath || folderPath === this.baseFolderPath) {
            return;
        }
        if (this._refuseIfFileOpInFlight() || this._refuseIfFolderLoadInFlight()) {
            return;
        }
        if (this.isTournamentMode && this.tournament.engine && !this.tournament.engine.isComplete()) {
            this.showTournamentLeavePrompt(() => this._switchToFolderNow(folderPath));
            return;
        }
        await this._switchToFolderNow(folderPath);
    }

    // The switch itself: change-folder's reset, then the load. Also the leave prompt's continuation, which runs
    // after the user chose — an undo started behind the prompt can be running by then.
    // It leaves tournament mode before its reset, releasing the engine to the folder being left. A refusal returns first:
    // after Save & leave that leaves tournament mode on with no engine (inert until Escape or a mode button).
    async _switchToFolderNow(folderPath) {
        // Before the reset below, not only in loadFolder (G2 final review F1): a pick during a
        // file action would otherwise wipe the list and the history, then be refused, and the
        // action would push onto the wiped history. The same holds for a pick during another
        // folder's load (PR #81 review #1). And none while the close flow saves, as in loadFolder (PR #100 review #14).
        if (this._closeSaveInFlight || this._refuseIfFileOpInFlight() || this._refuseIfFolderLoadInFlight()) {
            return;
        }
        this._renderTicket = null; // a render in flight must not draw the folder being left (member 2)
        // Before the reset: a pick scheduled during the listing would go to '' (PR #104 review round 2, #5).
        if (this.isTournamentMode) this.exitTournamentMode();
        this.tournament.releaseEngine();
        // Before the reset (G2 spec § 6): a similarity run still hashing would otherwise resume against the
        // emptied list and maps, and save or sort them, during cleanupCurrentMedia's await.
        this._invalidateSimilarityRun();
        await this.cleanupCurrentMedia();
        // The visit ends at this reset, not at the listing (spec my call 11): its flush freezes the copy while the
        // list is still the old folder's. After a failed listing no visit is current, so nothing saves.
        this.cancelBackgroundExtraction();
        this.featureCacheStore.endVisit();
        this.moduleHost.endVisit();
        this.mediaFiles = [];
        this.currentIndex = 0;
        this.currentMedia = null;
        this.currentFolderPath = '';
        this.baseFolderPath = '';
        this.moveHistory = [];
        this.isLoading = false;
        this.isVideoLoading = false;
        this.videoEventListeners = [];
        this.mediaNavigationInProgress = false;
        this.isBeingCleaned = false;
        // Reset sorting state
        this.isSortedBySimilarity = false;
        this.originalMediaFiles = [];
        this.perceptualHashes.clear();
        this._hashCacheMergedFolder = null;
        if (this.sortSimilarityBtn) {
            this.sortSimilarityBtn.querySelector('.btn-label').textContent = 'Sort by Similarity';
        }
        this.hideDropZone();
        await this.loadFolder(folderPath);
    }

    // G4 spec § 6: a listed folder is checked when it is chosen, never when it is listed (one status query on an
    // offline share holds main ~21 s). Main's answers decide (RecentFolders.classifyRecentFolder): open it, drop
    // it as gone, re-confirm it through the dialog, or say its drive is absent.
    async openRecentFolder(folderPath, surface) {
        if (this._recentOpenInFlight || this._refuseIfFileOpInFlight() || this._refuseIfFolderLoadInFlight()) {
            return;
        }
        this._recentOpenInFlight = folderPath;
        const intentGen = this._folderIntentGen;
        try {
            const name = RecentFolders.folderDisplayName(folderPath, window.electronAPI?.path?.basename);
            this._markRecentFolderBusy(folderPath, surface);
            let status;
            let exists;
            try {
                status = (await window.electronAPI.getGrantStatus([folderPath]))?.[0];
                if (status === true) {
                    exists = await window.electronAPI.checkFolderExists(folderPath);
                }
            } catch (_err) {
                // an IPC failure leaves status or exists undefined: classified as 'error' below
            }
            const outcome = RecentFolders.classifyRecentFolder(status, exists);
            // Decided: the menu closes before the dialog, the open or a notice (spec § 6 step 2).
            this.closeRecentFoldersMenu();
            // A ✕ on this row during the check (PR #81 review #3): the user asked to forget the folder, so nothing
            // decided for it applies — no open that would list it again, no dialog, no notice.
            if (!this.recentFolders.some((entry) => entry.path === folderPath)) {
                return;
            }
            // The check can take seconds (an offline share ~21 s) and the UI stays live meanwhile: a folder the user
            // chose since (the drop zone's dialog, change-folder, any load) must not be replaced by this stale
            // decision, so 'open' and 'regrant' are dropped silently (G4 final review F1). 'missing' and
            // 'unreachable' stay: still true, and they change no folder.
            const superseded = this._folderIntentGen !== intentGen;
            if (outcome === 'open') {
                if (!superseded) {
                    await this._openRecentFolderOn(surface, folderPath);
                }
            } else if (outcome === 'missing') {
                this._removeRecentFolder(folderPath);
                this.showNotification(`"${name}" no longer exists — removed from recent folders`, 'warning');
            } else if (outcome === 'regrant') {
                // A file action can have started during the status query: the dialog would lead only to a refusal.
                if (superseded || this._refuseIfFileOpInFlight()) {
                    return;
                }
                this.showNotification(`Confirm "${name}" — press Select Folder (security update)`, 'info');
                const picked = await window.electronAPI.openFolderDialog(folderPath);
                if (picked) {
                    await this._openRecentFolderOn(surface, picked);
                }
            } else if (outcome === 'unreachable') {
                // Main fails closed on EACCES/EPERM, so a granted folder that now denies access reads 'unreachable'
                // too, its drive mounted (PR #81 review #6).
                this.showNotification(
                    `"${name}" isn't reachable — its drive may be disconnected, or access denied`,
                    'warning'
                );
            } else {
                window.electronAPI.logError?.({
                    level: 'warn',
                    message: `Recent folder check failed (status ${String(status)}, exists ${String(exists)})`,
                    source: 'renderer',
                });
                this.showError("Couldn't open that folder");
            }
        } catch (error) {
            console.error('Error opening a recent folder:', error);
            this.showError(`Failed to open folder: ${error.message}`);
        } finally {
            this._recentOpenInFlight = null; // before the re-render, which then drops the row's "Checking…"
            this.closeRecentFoldersMenu();
            this.renderRecentFolders();
        }
    }

    // Each surface opens like the existing button on it (spec § 6 step 4): the drop zone like its own click
    // (loadFolder), the header menu like change-folder (switchToFolder, reset included). switchToFolder's
    // same-folder no-op would swallow a drop-zone retry of a folder whose last load was empty.
    _openRecentFolderOn(surface, folderPath) {
        return surface === 'menu' ? this.switchToFolder(folderPath) : this.loadFolder(folderPath);
    }

    // The chosen row reads "Checking…" while main answers (spec § 6 step 2) — not the loading spinner, which
    // hides the drop zone (spec F9). Marked in place, so the clicked button keeps focus. A re-render while the check
    // runs keeps the mark (_buildRecentFolderRows); the one in openRecentFolder's finally clears it.
    _markRecentFolderBusy(folderPath, surface) {
        const root = surface === 'menu' ? this.recentFoldersMenu : this.recentFoldersDrop;
        const item = [...(root?.querySelectorAll('.recent-folder-item') ?? [])].find(
            (el) => el.dataset.path === folderPath
        );
        if (item) {
            item.setAttribute('aria-busy', 'true');
            item.querySelector('.recent-folder-path').textContent = 'Checking…';
        }
    }

    showEmptyStateWithUndo() {
        if (this.currentMedia) {
            this.cleanupCurrentMedia();
        }
        this.hideLoadingSpinner();

        // Hide drop zone — this is "folder loaded but empty", not "no folder"
        this.dropZone.style.display = 'none';

        // Remove any existing empty-state element
        const existing = this.mediaContainer.querySelector('.empty-state-undo');
        if (existing) {
            existing.remove();
        }

        // Create empty-state undo prompt
        const emptyState = document.createElement('div');
        emptyState.className = 'empty-state-undo';

        const text = document.createElement('div');
        text.className = 'empty-state-undo-text';
        text.textContent = 'No media files remaining';
        emptyState.appendChild(text);

        const undoBtn = document.createElement('button');
        undoBtn.className = 'empty-state-undo-btn';
        undoBtn.textContent = 'Undo last move';
        undoBtn.addEventListener('click', () => this.handleCancel());
        emptyState.appendChild(undoBtn);

        this.mediaContainer.appendChild(emptyState);

        // Show appropriate controls bar with undo button visible
        if (this.isCompareMode) {
            this.compareControls.style.display = 'flex';
            this.controls.style.display = 'none';
        } else {
            this.controls.style.display = 'flex';
            this.compareControls.style.display = 'none';
        }

        this.updateFolderInfo();
        this.updateNavigationInfo();
        // The list is empty: the AI-sort button (and through it the re-sort chip) and Dislike-skipped hide.
        // The move and pair-move empty branches render nothing else that would refresh them (G2 final review
        // F10).
        this.updateSortPredictionButton();
        this.updateDislikeSkippedButton();
    }

    // Improved cleanup method
    cleanupCurrentMedia() {
        // Stop any animated-JXL playback first so navigating away never leaks a timer,
        // even if currentMedia is already null (early-return below).
        this.stopJxlAnimation();

        if (!this.currentMedia) return;

        this.isBeingCleaned = true;

        // Remove all video event listeners to prevent errors
        this.videoEventListeners.forEach(({ event, handler }) => {
            this.currentMedia.removeEventListener(event, handler);
        });
        this.videoEventListeners = [];

        if (this.currentMedia.tagName === 'VIDEO') {
            // Properly stop and cleanup video
            this.currentMedia.pause();
            this.currentMedia.currentTime = 0;
            this.currentMedia.removeAttribute('src');
            this.currentMedia.load(); // This is important to release the file handle

            // Remove from DOM
            if (this.currentMedia.parentNode) {
                this.currentMedia.remove();
            }
        } else {
            // For images, immediate removal is fine
            this.currentMedia.remove();
        }

        this.currentMedia = null;
        this.isVideoLoading = false;
        this.mediaNavigationInProgress = false;
        this.isBeingCleaned = false;

        // Release any object URLs created for decoded JXL frames
        this.revokeJxlObjectURLs();
    }

    // A render draws only while its ticket is current (rating-data tail, member 2): a list change revokes it.
    _takeRenderTicket() {
        return (this._renderTicket = {});
    }

    // Checked wherever a render resumes. A revoked render with no newer one gives its flags up; never draws. A handler
    // set up without a ticket fails closed once any render holds one (PR #104 review round 2, #10).
    _renderLost(ticket) {
        if (ticket === this._renderTicket) return false;
        if (this._renderTicket === null) {
            this.isLoading = false;
            this.mediaNavigationInProgress = false;
            this.isVideoLoading = false;
            this.hideLoadingSpinner();
        }
        return true;
    }

    // showMedia must not return early on the flags of a revoked render still in flight (PR #104 review round 1, #1).
    async _settleRevokedRender() {
        if (this._renderTicket !== null || !(this.isLoading || this.mediaNavigationInProgress)) return;
        await this.cleanupCurrentMedia();
        this._renderLost({}); // revoked, no newer render: gives the flags up
    }

    async showMedia() {
        this.updateCompareUndoButton();
        this.updateBulkRateButtonsVisibility();
        this.updateDislikeSkippedButton();
        this._updateResortChip();
        if (this.mediaFiles.length === 0) {
            if (this.moveHistory.length > 0) {
                this.showEmptyStateWithUndo();
            } else {
                this.showDropZone();
            }
            return;
        }

        // Clean up empty-state undo prompt if present
        const emptyState = this.mediaContainer.querySelector('.empty-state-undo');
        if (emptyState) {
            emptyState.remove();
            // showEmptyStateWithUndo hid the AI-sort button over the empty list; an undo brought files back
            // (G2 final review F10).
            this.updateSortPredictionButton();
        }

        await this._settleRevokedRender();
        if (this.isLoading || this.mediaNavigationInProgress) {
            return;
        }

        if (this.isCompareMode) {
            await this.showCompareMedia();
        } else {
            await this.showSingleMedia();
        }
    }

    async showSingleMedia() {
        const ticket = this._takeRenderTicket();
        this.mediaNavigationInProgress = true;
        this.isLoading = true;
        this.showLoadingSpinner();

        // Reset zoom when changing files
        this.zoom.reset('single');

        // Properly cleanup previous media
        if (this.currentMedia) {
            this.cleanupCurrentMedia();
            await new Promise((resolve) => setTimeout(resolve, 150));
            if (this._renderLost(ticket)) return;
        }

        const file = this.mediaFiles[this.currentIndex];
        console.log('Showing media:', file.name);

        const fileUrl = MediaUrl.toMediaUrl(file.path);

        let jxlAnimated = false;
        if (file.type.startsWith('image/')) {
            this.currentMedia = document.createElement('img');
            if (this.isJxl(file.path)) {
                try {
                    const decoded = await this.decodeJxl(file.path);
                    if (this._renderLost(ticket)) return;
                    if (!decoded.frames || decoded.frames.length === 0) {
                        throw new Error('JXL decoded with no frames');
                    }
                    if (decoded.animated && decoded.frameCount > 1) {
                        // Animated JXL: drive a <canvas>, decoding one frame at a time.
                        // startJxlAnimation replaces this.currentMedia with the canvas.
                        jxlAnimated = true;
                        await this.startJxlAnimation(decoded);
                        if (this._renderLost(ticket)) return;
                    } else {
                        // Static JXL: render frame 0 via the existing <img> + object-URL path.
                        this.currentMedia.src = this.jxlFrameToObjectURL(decoded.frames[0]);
                    }
                } catch (err) {
                    if (this._renderLost(ticket)) return;
                    window.electronAPI.logError('JXL decode failed: ' + (err && err.message ? err.message : err));
                    this.showNotification('Could not decode JXL file', 'error');
                    this.isLoading = false;
                    this.mediaNavigationInProgress = false;
                    this.hideLoadingSpinner();
                    return; // graceful skip — do not crash
                }
            } else {
                this.currentMedia.src = fileUrl;
            }
            this.videoControls.style.display = 'none';
            // A <canvas> has no 'load' event, so setupImageHandlers (which gates on an
            // 'load' listener) would never hide the spinner or reset state. The animated
            // path is finished synchronously below (after append), via finishJxlCanvasDisplay.
            if (!jxlAnimated) {
                this.setupImageHandlers(file, ticket);
            }
        } else if (file.type.startsWith('video/')) {
            this.currentMedia = document.createElement('video');
            this.currentMedia.src = fileUrl;
            this.currentMedia.autoplay = true;
            this.currentMedia.loop = true;
            this.currentMedia.muted = false;
            this.currentMedia.controls = false;
            this.currentMedia.volume = parseFloat(this.volumeSlider.value);
            this.currentMedia.preload = 'metadata';
            this.videoControls.style.display = 'flex';
            this.setupVideoHandlers(file, ticket);
        }

        this.currentMedia.className = 'media-display';
        this.currentMedia.style.display = 'none';
        this.mediaContainer.appendChild(this.currentMedia);

        // Animated-JXL canvas: dimensions are known immediately (no async 'load'),
        // so finish display now — after append — un-hiding the canvas set above.
        if (jxlAnimated) {
            this.finishJxlCanvasDisplay(file);
        }

        this.zoom.hideAllPopovers();

        this.updateBasicFileInfo(file);
        // For the animated-JXL canvas there is no async 'load' to call
        // updateFileInfoWithDimensions later, so write dimensions now (after the
        // basic info reset above would otherwise clobber them).
        if (jxlAnimated) {
            this.updateFileInfoWithDimensions(file);
        }
        this.updateNavigationInfo();

        // Prioritize feature extraction for displayed file (after small delay for media to load)
        setTimeout(() => this.prioritizeDisplayedFilesExtraction(), 200);
    }

    // Shared tail for "a file became unusable mid-render" (missing on disk OR undecodable JXL):
    // fall back to single mode when < 2 files remain, else retry the pair (bounded). The caller
    // must have already removeFileFromList()'d the bad file and reset isLoading /
    // mediaNavigationInProgress / hidden the spinner before calling this.
    async _retryCompareAfterRemoval(retryCount) {
        if (this.mediaFiles.length < 2) {
            if (this.isTournamentMode) this.exitTournamentMode();
            this.switchToSingleModeUI();
            if (this.mediaFiles.length === 1) {
                this.showNotification('Not enough files for compare mode', 'info');
                this.currentIndex = 0;
                await this.showMedia();
            } else if (this.moveHistory.length > 0) {
                this.showNotification('All files rated — press Ctrl+Z to undo', 'info');
                this.showEmptyStateWithUndo();
            } else {
                this.showDropZone();
            }
            return;
        }
        if (retryCount >= 10) {
            this.showNotification('Too many unusable files, unable to find valid pair', 'error');
            return;
        }
        return this.showCompareMedia(retryCount + 1);
    }

    // Canonical, order-independent key for a bulk-rated pair. The NUL separator ('\u0000') is
    // illegal in filenames on every OS, so distinct pairs can never collide. Keyed by filename to
    // match bulkRated / .bulk_rated.json (filenames are unique within a folder).
    bulkPairKey(nameA, nameB) {
        return [nameA, nameB].sort().join('\u0000');
    }

    // Full "extremes" candidate list for AI-sorted compare (i-th highest vs i-th lowest), with no
    // suppression applied. This is the real, stable pair count — the navigation counter reads it so
    // the total never shrinks as pairs are rated nor jumps when fall-through re-admits them.
    // Pure — reads only mediaFiles / predictionScores.
    computeAllComparePairs() {
        const filesWithScores = this.mediaFiles
            .map((f) => ({ file: f, score: this.predictionScores.get(f.path) ?? 0.5 }))
            .sort((a, b) => b.score - a.score);
        const n = filesWithScores.length;
        const candidates = [];
        for (let i = 0; i < Math.floor(n / 2); i++) {
            candidates.push({
                leftFile: filesWithScores[i].file,
                rightFile: filesWithScores[n - 1 - i].file,
            });
        }
        return candidates;
    }

    // computeAllComparePairs() minus any exact two-file combo already in bulkRatedPairs. Falls
    // through to the full list when every pair is suppressed, so the user can always re-rate.
    // Pure; safe to recompute each render.
    computeValidComparePairs() {
        const candidates = this.computeAllComparePairs();
        // Dominant case (nothing bulk-rated this session): skip building a key for every
        // candidate — on a 24k-file folder that's thousands of sorts+string-joins per nav
        // keypress for a filter that can suppress nothing.
        if (this.bulkRatedPairs.size === 0) return candidates;
        const valid = candidates.filter(
            (p) => !this.bulkRatedPairs.has(this.bulkPairKey(p.leftFile.name, p.rightFile.name))
        );
        return valid.length ? valid : candidates;
    }

    async showCompareMedia(retryCount = 0) {
        if (this.mediaFiles.length < 2) {
            // Clean up any stale compare media from a prior render
            if (this.leftMedia) {
                await this.cleanupCompareMedia('left');
            }
            if (this.rightMedia) {
                await this.cleanupCompareMedia('right');
            }
            // switchToSingleModeUI() tears down the stale compare wrappers.
            if (this.isTournamentMode) this.exitTournamentMode();
            this.switchToSingleModeUI();

            if (this.mediaFiles.length === 1) {
                this.showNotification('Not enough files for compare mode', 'info');
                this.currentIndex = 0;
                await this.showMedia();
            } else if (this.moveHistory.length > 0) {
                this.showNotification('All files rated — press Ctrl+Z to undo', 'info');
                this.showEmptyStateWithUndo();
            } else {
                this.showDropZone();
            }
            return;
        }

        const ticket = this._takeRenderTicket();
        this.mediaNavigationInProgress = true;
        this.isLoading = true;
        this.showLoadingSpinner();

        // Reset zoom when changing files
        this.zoom.reset('left');
        this.zoom.reset('right');

        // Cleanup previous media in parallel
        const cleanupPromises = [];
        if (this.leftMedia) {
            cleanupPromises.push(this.cleanupCompareMedia('left'));
        }
        if (this.rightMedia) {
            cleanupPromises.push(this.cleanupCompareMedia('right'));
        }
        await Promise.all(cleanupPromises);
        if (this._renderLost(ticket)) return;

        if (this.leftMediaWrapper) {
            this.fullscreen.cleanup(this.leftMediaWrapper);
            this.leftMediaWrapper.remove();
        }
        if (this.rightMediaWrapper) {
            this.fullscreen.cleanup(this.rightMediaWrapper);
            this.rightMediaWrapper.remove();
        }

        await new Promise((resolve) => setTimeout(resolve, 50));
        if (this._renderLost(ticket)) return;

        // Select files for comparison
        let leftFile, rightFile;

        // Check if we have restored pair files to display (from undo operation)
        if (this._restoredPairFiles) {
            leftFile = this._restoredPairFiles.left;
            rightFile = this._restoredPairFiles.right;
            console.log('Showing restored pair:', leftFile.name, 'vs', rightFile.name);
            // Clear the flag after use
            this._restoredPairFiles = null;
        }
        // If sorted by prediction, select from the valid-pairs list (exact rated combos removed,
        // full-list fall-through). computeValidComparePairs is the single source of truth shared
        // with undo; updateNavigationInfo now derives its own valid subset locally for performance.
        else if (this.isSortedByPrediction && this.predictionScores.size >= 2) {
            const pairs = this.computeValidComparePairs();
            const idx = Math.min(this.mlComparePairIndex, pairs.length - 1);
            leftFile = pairs[idx].leftFile;
            rightFile = pairs[idx].rightFile;

            const leftScore = this.predictionScores.get(leftFile.path) ?? 0.5;
            const rightScore = this.predictionScores.get(rightFile.path) ?? 0.5;
            console.log(
                `ML Compare [${idx}/${pairs.length}]: ${leftFile.name} (${(leftScore * 100).toFixed(1)}%) vs ${rightFile.name} (${(rightScore * 100).toFixed(1)}%)`
            );
        } else {
            // Regular mode: consecutive files based on currentIndex
            if (this.currentIndex >= this.mediaFiles.length - 1) {
                this.currentIndex = 0;
            }
            leftFile = this.mediaFiles[this.currentIndex];
            rightFile = this.mediaFiles[this.currentIndex + 1];
        }

        // Store references for use in moveComparePair
        this.compareLeftFile = leftFile;
        this.compareRightFile = rightFile;
        this.updateBulkRateButtonsVisibility();

        // Safety check: ensure left and right are different files
        if (!leftFile || !rightFile || leftFile === rightFile) {
            console.error('Invalid file selection in compare mode');
            this.isLoading = false;
            this.mediaNavigationInProgress = false;
            this.hideLoadingSpinner();
            return;
        }

        // Validate files exist on disk before displaying
        const [leftExists, rightExists] = await Promise.all([
            window.electronAPI.checkFileExists(leftFile.path),
            window.electronAPI.checkFileExists(rightFile.path),
        ]);
        if (this._renderLost(ticket)) return;

        // Tournament mode: this render is a pass of the tournament render owner (it draws the first
        // pair, and any pair after a failure that left no wrappers). Skip each missing file through
        // the one tournament failure path and let the owner's next pass render the engine's pair —
        // _retryCompareAfterRemoval would render mediaFiles[currentIndex..+1], a pair the engine is
        // not on (G3). Request, never await: we are inside a pass.
        if (this.isTournamentMode && (!leftExists || !rightExists)) {
            if (!leftExists) this._skipFailedTournamentFile(leftFile, { reason: 'missing' });
            if (!rightExists) this._skipFailedTournamentFile(rightFile, { reason: 'missing' });
            return;
        }

        let removedCount = 0;
        if (!leftExists) {
            console.warn('Compare file missing:', leftFile.path);
            this.removeFileFromList(leftFile.path);
            removedCount++;
        }
        if (!rightExists) {
            console.warn('Compare file missing:', rightFile.path);
            this.removeFileFromList(rightFile.path);
            removedCount++;
        }

        if (removedCount > 0) {
            this.showNotification(`Skipped ${removedCount} missing file${removedCount > 1 ? 's' : ''}`, 'warning');
            this.isLoading = false;
            this.mediaNavigationInProgress = false;
            this.hideLoadingSpinner();
            return this._retryCompareAfterRemoval(retryCount);
        }

        console.log('Showing compare media:', leftFile.name, 'vs', rightFile.name);

        // Create wrappers with distinct classes for badge positioning
        this.leftMediaWrapper = document.createElement('div');
        this.leftMediaWrapper.className = 'media-wrapper left-media-wrapper';
        this.rightMediaWrapper = document.createElement('div');
        this.rightMediaWrapper.className = 'media-wrapper right-media-wrapper';

        // Create left media
        const leftFileUrl = MediaUrl.toMediaUrl(leftFile.path);
        if (leftFile.type.startsWith('image/')) {
            this.leftMedia = document.createElement('img');
            if (this.isJxl(leftFile.path)) {
                try {
                    const decoded = await this.decodeJxl(leftFile.path);
                    if (this._renderLost(ticket)) return;
                    if (!decoded.frames || decoded.frames.length === 0) {
                        throw new Error('JXL decoded with no frames');
                    }
                    // Compare mode shows frame 0 only (no animation in compare for v1).
                    this.leftMedia.src = this.jxlFrameToObjectURL(decoded.frames[0]);
                } catch (err) {
                    // Undecodable JXL: purge it and retry the pair (mirrors the missing-file path),
                    // rather than leaving compare half-rendered.
                    if (this._renderLost(ticket)) return;
                    window.electronAPI.logError('JXL decode failed: ' + (err && err.message ? err.message : err));
                    this.leftMedia = null; // detached <img>, never appended
                    if (this.isTournamentMode) {
                        // The one tournament failure path — see the missing-file branch above.
                        this._skipFailedTournamentFile(leftFile, { reason: 'decode' });
                        return;
                    }
                    this.showNotification('Skipping undecodable JXL file', 'warning');
                    this.removeFileFromList(leftFile.path);
                    this.isLoading = false;
                    this.mediaNavigationInProgress = false;
                    this.hideLoadingSpinner();
                    return this._retryCompareAfterRemoval(retryCount);
                }
            } else {
                this.leftMedia.src = leftFileUrl;
            }
            // Tournament mode: a load failure goes through the one tournament failure path (auto-skip),
            // never compare's Remove toast, whose removeFailedFile → showMedia renders a pair the
            // engine is not on (G3). Attached right after src, before the render's next await.
            this.setupCompareImageHandlers(this.leftMedia, leftFile, 'left', {
                skipErrorHandler: this.isTournamentMode,
                ticket,
            });
            if (this.isTournamentMode) this._attachTournamentFailureListener(this.leftMedia, 'left', leftFile);
        } else if (leftFile.type.startsWith('video/')) {
            this.leftMedia = document.createElement('video');
            this.leftMedia.src = leftFileUrl;
            this.leftMedia.autoplay = true;
            this.leftMedia.loop = true;
            this.leftMedia.muted = false;
            this.leftMedia.controls = true; // Enable native browser controls in compare mode
            this.leftMedia.volume = parseFloat(this.volumeSlider.value);
            this.leftMedia.preload = 'metadata';
            this.setupCompareVideoHandlers(this.leftMedia, leftFile, 'left', {
                skipErrorHandler: this.isTournamentMode,
                ticket,
            });
            if (this.isTournamentMode) this._attachTournamentFailureListener(this.leftMedia, 'left', leftFile);
        }

        // Create right media
        const rightFileUrl = MediaUrl.toMediaUrl(rightFile.path);
        if (rightFile.type.startsWith('image/')) {
            this.rightMedia = document.createElement('img');
            if (this.isJxl(rightFile.path)) {
                try {
                    const decoded = await this.decodeJxl(rightFile.path);
                    if (this._renderLost(ticket)) return;
                    if (!decoded.frames || decoded.frames.length === 0) {
                        throw new Error('JXL decoded with no frames');
                    }
                    // Compare mode shows frame 0 only (no animation in compare for v1).
                    this.rightMedia.src = this.jxlFrameToObjectURL(decoded.frames[0]);
                } catch (err) {
                    // Undecodable JXL: purge it and retry the pair. The retry re-enters
                    // showCompareMedia, whose start-cleanup revokes the already-set left object URL.
                    if (this._renderLost(ticket)) return;
                    window.electronAPI.logError('JXL decode failed: ' + (err && err.message ? err.message : err));
                    this.rightMedia = null; // detached <img>, never appended
                    if (this.isTournamentMode) {
                        // The one tournament failure path — see the missing-file branch above.
                        this._skipFailedTournamentFile(rightFile, { reason: 'decode' });
                        return;
                    }
                    this.showNotification('Skipping undecodable JXL file', 'warning');
                    this.removeFileFromList(rightFile.path);
                    this.isLoading = false;
                    this.mediaNavigationInProgress = false;
                    this.hideLoadingSpinner();
                    return this._retryCompareAfterRemoval(retryCount);
                }
            } else {
                this.rightMedia.src = rightFileUrl;
            }
            this.setupCompareImageHandlers(this.rightMedia, rightFile, 'right', {
                skipErrorHandler: this.isTournamentMode,
                ticket,
            });
            if (this.isTournamentMode) this._attachTournamentFailureListener(this.rightMedia, 'right', rightFile);
        } else if (rightFile.type.startsWith('video/')) {
            this.rightMedia = document.createElement('video');
            this.rightMedia.src = rightFileUrl;
            this.rightMedia.autoplay = true;
            this.rightMedia.loop = true;
            this.rightMedia.muted = false;
            this.rightMedia.controls = true; // Enable native browser controls in compare mode
            this.rightMedia.volume = parseFloat(this.volumeSlider.value);
            this.rightMedia.preload = 'metadata';
            this.setupCompareVideoHandlers(this.rightMedia, rightFile, 'right', {
                skipErrorHandler: this.isTournamentMode,
                ticket,
            });
            if (this.isTournamentMode) this._attachTournamentFailureListener(this.rightMedia, 'right', rightFile);
        }

        this.leftMedia.className = 'media-display';
        this.rightMedia.className = 'media-display';
        this.leftMedia.style.display = 'none';
        this.rightMedia.style.display = 'none';

        // Add click handlers for fullscreen
        this.leftMediaWrapper.addEventListener('click', (e) => {
            if (!this.leftMediaWrapper.classList.contains('fullscreen')) {
                e.stopPropagation();
                this.fullscreen.toggle(this.leftMediaWrapper);
            }
        });
        this.rightMediaWrapper.addEventListener('click', (e) => {
            if (!this.rightMediaWrapper.classList.contains('fullscreen')) {
                e.stopPropagation();
                this.fullscreen.toggle(this.rightMediaWrapper);
            }
        });

        this.leftMediaWrapper.appendChild(this.leftMedia);
        this.rightMediaWrapper.appendChild(this.rightMedia);

        // Add overlay controls to the container-anchored bar (not the wrappers — G2)
        this.addMediaOverlayControls('left');
        this.addMediaOverlayControls('right');

        this.mediaContainer.appendChild(this.leftMediaWrapper);
        this.mediaContainer.appendChild(this.rightMediaWrapper);

        this.zoom.hideAllPopovers();

        // Initialize Lucide icons for overlay controls (must be after DOM append).
        // Scope to the bar, not the wrappers: the control groups moved there in G2, and a
        // {root} pointing at a subtree that no longer contains them silently renders nothing.
        if (typeof lucide !== 'undefined') {
            const bar = document.getElementById('compareOverlayBar');
            if (bar) lucide.createIcons({ root: bar });
        }

        // Update file info for both media
        this.updateCompareFileInfo(leftFile, rightFile);
        this.updateNavigationInfo();

        // Prioritize feature extraction for displayed files (after small delay for media to load)
        setTimeout(() => this.prioritizeDisplayedFilesExtraction(), 200);
    }

    // The control group lives in #compareOverlayBar's side slot, never inside .media-wrapper:
    // the wrapper is content-sized and overflow:hidden, which clipped these buttons out of
    // reach on short media (G2). Rebuilding is idempotent — the old group is dropped first,
    // which also detaches the old zoom button with it.
    addMediaOverlayControls(side) {
        const slot = document.querySelector(`#compareOverlayBar .overlay-bar-slot[data-side="${side}"]`);
        if (!slot) return;

        const controls = document.createElement('div');
        controls.className = 'media-overlay-controls';
        // This bar is rebuilt on every compare AND tournament render, so reading the mode here keeps
        // every title's hotkey current with no separate refresh hook (tournament reuses Q/W/E/R for
        // picks, but each map can be remapped on its own).
        const overlayMode = this.isTournamentMode ? 'tournament' : 'compare';

        const likeBtn = document.createElement('button');
        likeBtn.className = 'overlay-btn overlay-like-btn';
        likeBtn.innerHTML = '<i data-lucide="thumbs-up"></i>';
        likeBtn.title =
            side === 'left'
                ? 'Like Left' + this._shortcutSuffix(overlayMode, 'leftLike')
                : 'Like Right' + this._shortcutSuffix(overlayMode, 'rightLike');
        likeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (side === 'left') this.handleLeftLike();
            else this.handleRightLike();
        });

        const dislikeBtn = document.createElement('button');
        dislikeBtn.className = 'overlay-btn overlay-dislike-btn';
        dislikeBtn.innerHTML = '<i data-lucide="thumbs-down"></i>';
        dislikeBtn.title =
            side === 'left'
                ? 'Dislike Left' + this._shortcutSuffix(overlayMode, 'leftDislike')
                : 'Dislike Right' + this._shortcutSuffix(overlayMode, 'rightDislike');
        dislikeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (side === 'left') this.handleLeftDislike();
            else this.handleRightDislike();
        });

        const specialBtn = document.createElement('button');
        specialBtn.className = 'overlay-btn overlay-special-btn';
        specialBtn.innerHTML = '<i data-lucide="folder-heart"></i>';
        const specialAction = side === 'left' ? 'leftSpecial' : 'rightSpecial';
        specialBtn.title = this.customSpecialFolder
            ? 'Move to special folder' + this._shortcutSuffix(overlayMode, specialAction)
            : 'Configure special folder in Settings (F1)';
        specialBtn.disabled = !this.customSpecialFolder;
        specialBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.moveToSpecialFolder(side);
        });

        // Zoom button with popover wrapper
        const zoomWrapper = document.createElement('div');
        zoomWrapper.className = 'control-btn-wrapper';
        const zoomBtn = document.createElement('button');
        zoomBtn.className = 'overlay-btn overlay-zoom-btn';
        zoomBtn.innerHTML = '<i data-lucide="zoom-in"></i>';
        zoomBtn.title = 'Zoom controls';
        zoomWrapper.appendChild(zoomBtn);

        controls.appendChild(zoomWrapper);
        controls.appendChild(specialBtn);
        controls.appendChild(likeBtn);
        controls.appendChild(dislikeBtn);

        // Drop any previous group for this side before appending the new one.
        slot.replaceChildren();
        slot.appendChild(controls);

        // Clean up old zoom popover for this side and create new one
        this.zoom.removePopover(side);
        this.zoom.createPopover(side, zoomWrapper, zoomBtn);
    }

    setupCompareImageHandlers(media, file, side, opts = {}) {
        const listeners = side === 'left' ? this.videoEventListenersLeft : this.videoEventListenersRight;

        const onLoad = () => {
            if (media && media.tagName === 'IMG' && !this.isBeingCleaned && !this._renderLost(opts.ticket)) {
                media.style.display = 'block';

                // Update file info with dimensions now that image is loaded
                // Use stored file references (works for both AI-sorted and regular mode)
                if (this.compareLeftFile && this.compareRightFile) {
                    this.updateCompareFileInfo(this.compareLeftFile, this.compareRightFile);
                }

                // Setup zoom events for the loaded image
                this.zoom.attachToMedia(media, side);

                // Check if both media are loaded
                const bothLoaded =
                    (!this.leftMedia || this.leftMedia.complete || this.leftMedia.tagName === 'VIDEO') &&
                    (!this.rightMedia || this.rightMedia.complete || this.rightMedia.tagName === 'VIDEO');

                if (bothLoaded) {
                    this.hideLoadingSpinner();
                    this.isLoading = false;
                    this.mediaNavigationInProgress = false;
                    // Update prediction badges for both
                    this.updatePredictionBadges();
                }
            }
        };

        const onError = (e) => {
            if (media && media.tagName === 'IMG' && !this.isBeingCleaned && !this._renderLost(opts.ticket)) {
                console.error('Image load error:', e);
                this.hideLoadingSpinner();
                this.showError(`Failed to load image: ${file.name}`, {
                    actionButton: 'Remove',
                    actionCallback: () => this._removeFailedFileByPath(file.path, side),
                });
                this.isLoading = false;
                this.mediaNavigationInProgress = false;
            }
        };

        listeners.push({ event: 'load', handler: onLoad });
        if (!opts.skipErrorHandler) {
            listeners.push({ event: 'error', handler: onError });
        }

        media.addEventListener('load', onLoad);
        if (!opts.skipErrorHandler) {
            media.addEventListener('error', onError);
        }
    }

    setupCompareVideoHandlers(media, file, side, opts = {}) {
        const listeners = side === 'left' ? this.videoEventListenersLeft : this.videoEventListenersRight;

        const onLoadedMetadata = () => {
            if (media && media.tagName === 'VIDEO' && !this.isBeingCleaned && !this._renderLost(opts.ticket)) {
                media.style.display = 'block';

                // Update file info with dimensions and duration now that metadata is loaded
                // Use stored file references (works for both AI-sorted and regular mode)
                if (this.compareLeftFile && this.compareRightFile) {
                    this.updateCompareFileInfo(this.compareLeftFile, this.compareRightFile);
                }

                // Setup zoom events for the loaded video
                this.zoom.attachToMedia(media, side);

                // Check if both media are loaded
                const bothLoaded =
                    (!this.leftMedia || this.leftMedia.tagName !== 'VIDEO' || this.leftMedia.readyState >= 1) &&
                    (!this.rightMedia || this.rightMedia.tagName !== 'VIDEO' || this.rightMedia.readyState >= 1);

                if (bothLoaded) {
                    this.hideLoadingSpinner();
                    this.isLoading = false;
                    this.mediaNavigationInProgress = false;
                    // Update prediction badges for both
                    this.updatePredictionBadges();
                }
            }
        };

        const onError = (e) => {
            if (media && media.tagName === 'VIDEO' && !this.isBeingCleaned && !this._renderLost(opts.ticket)) {
                console.error('Video load error:', e);
                this.hideLoadingSpinner();
                this.showError(`Failed to load video: ${file.name}`, {
                    actionButton: 'Remove',
                    actionCallback: () => this._removeFailedFileByPath(file.path, side),
                });
                this.isLoading = false;
                this.mediaNavigationInProgress = false;
            }
        };

        listeners.push({ event: 'loadedmetadata', handler: onLoadedMetadata });
        if (!opts.skipErrorHandler) {
            listeners.push({ event: 'error', handler: onError });
        }

        media.addEventListener('loadedmetadata', onLoadedMetadata);
        if (!opts.skipErrorHandler) {
            media.addEventListener('error', onError);
        }
    }

    setupImageHandlers(file, ticket) {
        const onLoad = () => {
            if (this.currentMedia?.tagName === 'IMG' && !this.isBeingCleaned && !this._renderLost(ticket)) {
                this.hideLoadingSpinner();
                this.fitMediaToScreen();
                this.currentMedia.style.display = 'block';
                this.isLoading = false;
                this.mediaNavigationInProgress = false;
                this.updateFileInfoWithDimensions(file);
                // Setup zoom events for the loaded image
                this.zoom.attachToMedia(this.currentMedia, 'single');
                // Update prediction badges
                this.updatePredictionBadges();
            }
        };

        const onError = (e) => {
            if (this.currentMedia?.tagName === 'IMG' && !this.isBeingCleaned && !this._renderLost(ticket)) {
                console.error('Image load error:', e);
                this.hideLoadingSpinner();
                this.showError(`Failed to load image: ${file.name}`, {
                    actionButton: 'Remove',
                    actionCallback: () => this._removeFailedFileByPath(file.path),
                });
                this.isLoading = false;
                this.mediaNavigationInProgress = false;
            }
        };

        // Store event listeners for cleanup
        this.videoEventListeners.push({ event: 'load', handler: onLoad }, { event: 'error', handler: onError });

        this.currentMedia.addEventListener('load', onLoad);
        this.currentMedia.addEventListener('error', onError);
    }

    // Post-display work for an animated-JXL <canvas>. Mirrors the onLoad path of
    // setupImageHandlers, but runs synchronously because a canvas has no 'load'
    // event and its dimensions are known the moment it is created.
    finishJxlCanvasDisplay(_file) {
        const canvas = this.currentMedia;
        if (!canvas || canvas.tagName !== 'CANVAS' || this.isBeingCleaned) return;
        this.hideLoadingSpinner();
        // Size the canvas to fit the screen (fitMediaToScreen only handles IMG/VIDEO).
        // object-fit is IGNORED on <canvas>, so we compute explicit aspect-preserving
        // CSS pixel dimensions instead. Mirror fitMediaToScreen, which never upscales
        // small media (it shows it at native size), so clamp the fit scale to <= 1.
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const scale = Math.min(vw / canvas.width, vh / canvas.height, 1);
        canvas.style.width = Math.round(canvas.width * scale) + 'px';
        canvas.style.height = Math.round(canvas.height * scale) + 'px';
        canvas.style.maxWidth = 'none';
        canvas.style.maxHeight = 'none';
        canvas.style.display = 'block';
        this.isLoading = false;
        this.mediaNavigationInProgress = false;
        this.zoom.attachToMedia(canvas, 'single');
        this.updatePredictionBadges();
    }

    setupVideoHandlers(file, ticket) {
        this.isVideoLoading = true;

        const onLoadedMetadata = () => {
            if (this.currentMedia?.tagName === 'VIDEO' && !this.isBeingCleaned && !this._renderLost(ticket)) {
                this.hideLoadingSpinner();
                this.fitMediaToScreen();
                this.currentMedia.style.display = 'block';
                this.isLoading = false;
                this.isVideoLoading = false;
                this.mediaNavigationInProgress = false;
                this.updateFileInfoWithDimensions(file);
                this.setupVideoProgressTracking();
                // Setup zoom events for the loaded video
                this.zoom.attachToMedia(this.currentMedia, 'single');
                // Update prediction badges
                this.updatePredictionBadges();
            }
        };

        const onError = (e) => {
            // Only show error if we're not in the middle of cleanup
            if (this.currentMedia?.tagName === 'VIDEO' && !this.isBeingCleaned && !this._renderLost(ticket)) {
                console.error('Video load error:', e);
                this.hideLoadingSpinner();
                this.showError(`Failed to load video: ${file.name}`, {
                    actionButton: 'Remove',
                    actionCallback: () => this._removeFailedFileByPath(file.path),
                });
                this.isLoading = false;
                this.isVideoLoading = false;
                this.mediaNavigationInProgress = false;
            }
        };

        const onCanPlay = () => {
            if (this.currentMedia && this.currentMedia.tagName === 'VIDEO' && !this.isBeingCleaned) {
                this.isVideoLoading = false;
            }
        };

        const onPlay = () => {
            if (this.currentMedia && this.currentMedia.tagName === 'VIDEO' && !this.isBeingCleaned) {
                this.playIcon.style.display = 'none';
                this.pauseIcon.style.display = 'block';
            }
        };

        const onPause = () => {
            if (this.currentMedia && this.currentMedia.tagName === 'VIDEO' && !this.isBeingCleaned) {
                this.playIcon.style.display = 'block';
                this.pauseIcon.style.display = 'none';
            }
        };

        // Store event listeners for cleanup
        this.videoEventListeners.push(
            { event: 'loadedmetadata', handler: onLoadedMetadata },
            { event: 'error', handler: onError },
            { event: 'canplay', handler: onCanPlay },
            { event: 'play', handler: onPlay },
            { event: 'pause', handler: onPause }
        );

        this.currentMedia.addEventListener('loadedmetadata', onLoadedMetadata);
        this.currentMedia.addEventListener('error', onError);
        this.currentMedia.addEventListener('canplay', onCanPlay);
        this.currentMedia.addEventListener('play', onPlay);
        this.currentMedia.addEventListener('pause', onPause);
    }

    setupVideoProgressTracking() {
        if (!this.currentMedia || this.currentMedia.tagName !== 'VIDEO') return;

        const updateProgress = () => {
            if (this.currentMedia && this.currentMedia.tagName === 'VIDEO' && !this.isBeingCleaned) {
                const video = this.currentMedia;
                if (video.duration) {
                    const progress = (video.currentTime / video.duration) * 100;
                    this.progressSlider.value = progress;
                    this.currentTime.textContent = this.formatDuration(video.currentTime);
                    this.totalTime.textContent = this.formatDuration(video.duration);
                }
            }
        };

        // Store event listeners for cleanup
        const onTimeUpdate = updateProgress;
        const onLoadedMetadata = updateProgress;

        this.videoEventListeners.push(
            { event: 'timeupdate', handler: onTimeUpdate },
            { event: 'loadedmetadata', handler: onLoadedMetadata }
        );

        this.currentMedia.addEventListener('timeupdate', onTimeUpdate);
        this.currentMedia.addEventListener('loadedmetadata', onLoadedMetadata);
    }

    fitMediaToScreen() {
        if (!this.currentMedia) return;

        const windowWidth = window.innerWidth;
        const windowHeight = window.innerHeight;

        if (this.currentMedia.tagName === 'IMG') {
            const img = this.currentMedia;

            const handleImageLoad = () => {
                const naturalWidth = img.naturalWidth;
                const naturalHeight = img.naturalHeight;

                if (naturalWidth > windowWidth || naturalHeight > windowHeight) {
                    img.style.width = '100vw';
                    img.style.height = '100vh';
                    img.style.objectFit = 'contain';
                    img.style.maxWidth = 'none';
                    img.style.maxHeight = 'none';
                } else {
                    img.style.width = naturalWidth + 'px';
                    img.style.height = naturalHeight + 'px';
                    img.style.objectFit = 'none';
                    img.style.maxWidth = 'none';
                    img.style.maxHeight = 'none';
                }
            };

            if (img.complete && img.naturalWidth > 0) {
                handleImageLoad();
            } else {
                img.addEventListener('load', handleImageLoad);
            }
        } else if (this.currentMedia.tagName === 'VIDEO') {
            const video = this.currentMedia;

            const handleVideoMetadata = () => {
                const videoWidth = video.videoWidth;
                const videoHeight = video.videoHeight;

                if (videoWidth > windowWidth || videoHeight > windowHeight) {
                    video.style.width = '100vw';
                    video.style.height = '100vh';
                    video.style.objectFit = 'contain';
                    video.style.maxWidth = 'none';
                    video.style.maxHeight = 'none';
                } else {
                    video.style.width = videoWidth + 'px';
                    video.style.height = videoHeight + 'px';
                    video.style.objectFit = 'none';
                    video.style.maxWidth = 'none';
                    video.style.maxHeight = 'none';
                }
            };

            if (video.videoWidth && video.videoHeight) {
                handleVideoMetadata();
            } else {
                video.addEventListener('loadedmetadata', handleVideoMetadata);
            }
        }
    }

    togglePlayPause() {
        if (!this.currentMedia || this.currentMedia.tagName !== 'VIDEO' || this.isVideoLoading) return;

        if (this.currentMedia.paused) {
            this.currentMedia.play();
        } else {
            this.currentMedia.pause();
        }
    }

    setVolume(value) {
        if (!this.currentMedia || this.currentMedia.tagName !== 'VIDEO') return;

        this.currentMedia.volume = parseFloat(value);
    }

    seekVideo(value) {
        if (!this.currentMedia || this.currentMedia.tagName !== 'VIDEO' || this.isVideoLoading) return;

        const video = this.currentMedia;
        if (video.duration) {
            video.currentTime = (parseFloat(value) / 100) * video.duration;
        }
    }

    skipVideo(seconds) {
        if (!this.currentMedia || this.currentMedia.tagName !== 'VIDEO') return;
        const video = this.currentMedia;
        video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + seconds));
    }

    showLoadingSpinner() {
        // Hide drop zone to prevent overlap with loading spinner
        this.dropZone.style.display = 'none';
        this.loadingContainer.classList.add('show');
    }

    hideLoadingSpinner() {
        this.loadingContainer.classList.remove('show');
    }

    updateBasicFileInfo(file) {
        const maxLength = 35;
        const displayName = file.name.length > maxLength ? file.name.substring(0, maxLength) + '...' : file.name;

        this.fileName.textContent = displayName;
        this.fileName.title = file.name;

        let detailsText = this.formatFileSize(file.size);
        detailsText += `\nType: ${file.type}`;

        this.fileDetails.textContent = detailsText;
    }

    updateFileInfoWithDimensions(file) {
        const maxLength = 35;
        const displayName = file.name.length > maxLength ? file.name.substring(0, maxLength) + '...' : file.name;

        this.fileName.textContent = displayName;
        this.fileName.title = file.name;

        let detailsText = this.formatFileSize(file.size);
        detailsText += `\nType: ${file.type}`;

        if (this.currentMedia) {
            if (this.currentMedia.tagName === 'IMG') {
                const img = this.currentMedia;
                if (img.naturalWidth && img.naturalHeight) {
                    const aspectRatio = (img.naturalWidth / img.naturalHeight).toFixed(2);
                    detailsText += `\nDimensions: ${img.naturalWidth} × ${img.naturalHeight}`;
                    detailsText += `\nAspect ratio: ${aspectRatio}:1`;
                }
            } else if (this.currentMedia.tagName === 'VIDEO') {
                const video = this.currentMedia;
                if (video.videoWidth && video.videoHeight) {
                    const aspectRatio = (video.videoWidth / video.videoHeight).toFixed(2);
                    detailsText += `\nDimensions: ${video.videoWidth} × ${video.videoHeight}`;
                    detailsText += `\nAspect ratio: ${aspectRatio}:1`;
                    if (video.duration && !isNaN(video.duration)) {
                        detailsText += `\nDuration: ${this.formatDuration(video.duration)}`;
                    }
                }
            } else if (this.currentMedia.tagName === 'CANVAS') {
                // Animated-JXL canvas: dimensions are the canvas's intrinsic size.
                const canvas = this.currentMedia;
                if (canvas.width && canvas.height) {
                    const aspectRatio = (canvas.width / canvas.height).toFixed(2);
                    detailsText += `\nDimensions: ${canvas.width} × ${canvas.height}`;
                    detailsText += `\nAspect ratio: ${aspectRatio}:1`;
                }
            }
        }

        this.fileDetails.textContent = detailsText;
    }

    updateCompareFileInfo(leftFile, rightFile) {
        // Hide main file info panel in compare mode
        this.fileInfo.classList.remove('show');

        // Update left panel
        const maxLength = 30;
        const leftName =
            leftFile.name.length > maxLength ? leftFile.name.substring(0, maxLength) + '...' : leftFile.name;
        this.leftFileName.textContent = leftName;
        this.leftFileName.title = leftFile.name;

        let leftDetails = this.formatFileSize(leftFile.size);
        leftDetails += `\nType: ${leftFile.type}`;

        // Add dimensions for left media if available
        if (this.leftMedia) {
            if (this.leftMedia.tagName === 'IMG' && this.leftMedia.naturalWidth && this.leftMedia.naturalHeight) {
                const aspectRatio = (this.leftMedia.naturalWidth / this.leftMedia.naturalHeight).toFixed(2);
                leftDetails += `\nDimensions: ${this.leftMedia.naturalWidth} × ${this.leftMedia.naturalHeight}`;
                leftDetails += `\nAspect ratio: ${aspectRatio}:1`;
            } else if (this.leftMedia.tagName === 'VIDEO' && this.leftMedia.videoWidth && this.leftMedia.videoHeight) {
                const aspectRatio = (this.leftMedia.videoWidth / this.leftMedia.videoHeight).toFixed(2);
                leftDetails += `\nDimensions: ${this.leftMedia.videoWidth} × ${this.leftMedia.videoHeight}`;
                leftDetails += `\nAspect ratio: ${aspectRatio}:1`;
                if (this.leftMedia.duration && !isNaN(this.leftMedia.duration)) {
                    leftDetails += `\nDuration: ${this.formatDuration(this.leftMedia.duration)}`;
                }
            }
        }

        this.leftFileDetails.textContent = leftDetails;

        // Update right panel
        const rightName =
            rightFile.name.length > maxLength ? rightFile.name.substring(0, maxLength) + '...' : rightFile.name;
        this.rightFileName.textContent = rightName;
        this.rightFileName.title = rightFile.name;

        let rightDetails = this.formatFileSize(rightFile.size);
        rightDetails += `\nType: ${rightFile.type}`;

        // Add dimensions for right media if available
        if (this.rightMedia) {
            if (this.rightMedia.tagName === 'IMG' && this.rightMedia.naturalWidth && this.rightMedia.naturalHeight) {
                const aspectRatio = (this.rightMedia.naturalWidth / this.rightMedia.naturalHeight).toFixed(2);
                rightDetails += `\nDimensions: ${this.rightMedia.naturalWidth} × ${this.rightMedia.naturalHeight}`;
                rightDetails += `\nAspect ratio: ${aspectRatio}:1`;
            } else if (
                this.rightMedia.tagName === 'VIDEO' &&
                this.rightMedia.videoWidth &&
                this.rightMedia.videoHeight
            ) {
                const aspectRatio = (this.rightMedia.videoWidth / this.rightMedia.videoHeight).toFixed(2);
                rightDetails += `\nDimensions: ${this.rightMedia.videoWidth} × ${this.rightMedia.videoHeight}`;
                rightDetails += `\nAspect ratio: ${aspectRatio}:1`;
                if (this.rightMedia.duration && !isNaN(this.rightMedia.duration)) {
                    rightDetails += `\nDuration: ${this.formatDuration(this.rightMedia.duration)}`;
                }
            }
        }

        this.rightFileDetails.textContent = rightDetails;

        // Show compare panels (but not visible until hover)
        this.leftFileInfo.style.display = 'block';
        this.rightFileInfo.style.display = 'block';
    }

    formatDuration(seconds) {
        if (!seconds || isNaN(seconds)) return '0:00';
        const minutes = Math.floor(seconds / 60);
        const remainingSeconds = Math.floor(seconds % 60);
        return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
    }

    updateNavigationInfo() {
        if (this.isCompareMode && this.mediaFiles.length >= 2) {
            // In ML sorted mode, show pair index instead of file indices
            if (this.isSortedByPrediction && this.predictionScores.size >= 2) {
                const allPairs = this.computeAllComparePairs();
                // Derive the valid subset locally instead of calling computeValidComparePairs() —
                // that would rebuild + re-filter the full candidate list a SECOND time on every nav
                // keypress (measured ~64ms extra at 24k files). Carry each surviving pair's index
                // into `allPairs` along with it, so the position lookup below needs no findIndex
                // key scan. Mirrors computeValidComparePairs' filter + fall-through exactly.
                let validIndexed;
                if (this.bulkRatedPairs.size === 0) {
                    validIndexed = allPairs.map((pair, originalIndex) => ({ pair, originalIndex }));
                } else {
                    validIndexed = [];
                    for (let i = 0; i < allPairs.length; i++) {
                        const p = allPairs[i];
                        if (!this.bulkRatedPairs.has(this.bulkPairKey(p.leftFile.name, p.rightFile.name))) {
                            validIndexed.push({ pair: p, originalIndex: i });
                        }
                    }
                    if (validIndexed.length === 0) {
                        validIndexed = allPairs.map((pair, originalIndex) => ({ pair, originalIndex }));
                    }
                }
                const idx = Math.min(this.mlComparePairIndex, Math.max(0, validIndexed.length - 1));
                const current = validIndexed[idx];
                // Report the displayed pair's position in the FULL list, so neither the numerator
                // nor the denominator moves when suppression shrinks the valid list or fall-through
                // re-admits it. Falls back to the cursor if the pair is somehow not found.
                const pos = current ? current.originalIndex : -1;
                this.mediaIndex.textContent = `Pair ${pos >= 0 ? pos + 1 : idx + 1} of ${allPairs.length}`;
            } else {
                this.mediaIndex.textContent = `${this.currentIndex + 1}-${this.currentIndex + 2} of ${this.mediaFiles.length}`;
            }
        } else {
            this.mediaIndex.textContent = `${this.currentIndex + 1} of ${this.mediaFiles.length}`;
        }
    }

    updateFolderInfo() {
        const folderText =
            this.currentFolderPath.length > 25
                ? this.currentFolderPath.substring(0, 25) + '...'
                : this.currentFolderPath;
        this.folderInfo.textContent = `Current: ${folderText} (${this.mediaFiles.length} files)`;
        this.folderInfo.title = `${this.currentFolderPath} (${this.mediaFiles.length} files)`;
    }

    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    async handleLike() {
        if (this.mediaFiles.length === 0 || this.isLoading) return;
        this.signalUserActivity();
        await this.moveCurrentFile('like');
    }

    async handleDislike() {
        if (this.mediaFiles.length === 0 || this.isLoading) return;
        this.signalUserActivity();
        await this.moveCurrentFile('dislike');
    }

    // Sole owner of #dislikeSkippedBtn (G2 spec § 9): label, title and visibility follow the skipped set,
    // the mode and the live binding; disabled state and title suffix follow the dislike folder (G1). Called
    // on every render (showMedia), after a batch or an undo that does not render, from _onOrderChanged,
    // showEmptyStateWithUndo, updateRatingButtonsState (every folder-state refresh) and
    // saveShortcut/resetShortcuts.
    updateDislikeSkippedButton() {
        if (!this.dislikeSkippedBtn) {
            return;
        }
        const count =
            this.isCompareMode || this.isTournamentMode ? 0 : this.likeOrSkip.skippedIn(this.mediaFiles).length;
        this.dislikeSkippedBtn.style.display = count > 0 ? '' : 'none';
        if (count === 0) {
            return;
        }
        this.dislikeSkippedBtn.querySelector('.btn-label').textContent = `Dislike ${count} skipped`;
        // The G1 folder state #dislikeBtn carries (G2 final review F12): disabled without a dislike folder —
        // the batch needs only that one, so not areFoldersConfigured — and the re-confirm / unreachable
        // suffix after the shortcut, in #dislikeBtn's order.
        this.dislikeSkippedBtn.disabled = !this.customDislikeFolder;
        this.dislikeSkippedBtn.title =
            'Dislike all skipped files' +
            this._shortcutSuffix('single', 'dislikeSkipped') +
            this._folderStateSuffix('dislike');
    }

    // The like-or-skip confirmation (G2 spec § 9). Static markup; the count and the folder go in as text
    // (G1 lint guard). While open it owns the keyboard: capture-phase listeners on document run before
    // the app's own keydown handler, so Enter/Escape decide, Tab moves between the two buttons, and no
    // other key reaches a shortcut. Both listeners come off on every close path.
    showBulkDislikeConfirm({ count, folderName, includesOnScreen }) {
        return new Promise((resolve) => {
            const modal = document.createElement('div');
            modal.className = 'bulk-dislike-modal';
            modal.innerHTML = `
                <div class="folder-creation-content">
                    <div class="folder-creation-title">
                        <i data-lucide="thumbs-down"></i>
                        <span class="bulk-dislike-title"></span>
                    </div>
                    <p class="folder-creation-text bulk-dislike-text"></p>
                    <p class="folder-creation-text bulk-dislike-onscreen"></p>
                    <div class="folder-creation-actions">
                        <button type="button" class="folder-creation-btn bulk-dislike-btn-confirm"></button>
                        <button type="button" class="folder-creation-btn folder-creation-btn-cancel bulk-dislike-btn-cancel">Cancel</button>
                    </div>
                </div>
            `;
            modal.querySelector('.bulk-dislike-title').textContent =
                `Dislike ${count} skipped ${count === 1 ? 'file' : 'files'}?`;
            modal.querySelector('.bulk-dislike-text').textContent =
                `They'll move to ${folderName}. One Undo${this._shortcutSuffix('single', 'undo')} brings them all back.`;
            modal.querySelector('.bulk-dislike-onscreen').textContent = includesOnScreen
                ? 'Includes the file on screen.'
                : '';
            const confirmBtn = modal.querySelector('.bulk-dislike-btn-confirm');
            const cancelBtn = modal.querySelector('.bulk-dislike-btn-cancel');
            confirmBtn.textContent = `Move ${LikeOrSkip.formatCount(count, 'file')}`;

            const close = (result) => {
                document.removeEventListener('keydown', onKeydown, true);
                document.removeEventListener('keyup', swallow, true);
                modal.remove();
                resolve(result);
            };
            const swallow = (e) => {
                e.preventDefault();
                e.stopImmediatePropagation();
            };
            const onKeydown = (e) => {
                swallow(e);
                if (e.key === 'Tab') {
                    (document.activeElement === confirmBtn ? cancelBtn : confirmBtn).focus();
                } else if (e.repeat) {
                    // a held key (the F that opened this, or Enter) decides nothing
                } else if (e.key === 'Enter') {
                    close(document.activeElement !== cancelBtn);
                } else if (e.key === 'Escape') {
                    close(false);
                }
            };
            document.addEventListener('keydown', onKeydown, true);
            document.addEventListener('keyup', swallow, true);
            confirmBtn.addEventListener('click', () => close(true));
            cancelBtn.addEventListener('click', () => close(false));

            document.body.appendChild(modal);
            if (typeof lucide !== 'undefined') {
                lucide.createIcons({ root: modal });
            }
            confirmBtn.focus();
        });
    }

    // Like-or-skip (G2 spec § 6): dislike every file passed with Next on the AI order, as ONE file action.
    // Holds _fileOpInFlight across the dialog and every rename, and never calls moveCurrentFile — a
    // guarded method calling another is silently refused. One history entry; one Ctrl+A undoes it.
    async dislikeSkippedFiles() {
        if (this._fileOpInFlight || this._folderLoadInFlight || this.isLoading || this._tournamentPromptOpen()) {
            return;
        }
        if (this.isCompareMode || this.isTournamentMode || !this.likeOrSkip.active) {
            return;
        }
        // A sort still running would reorder mediaFiles under the batch, dialog open or not.
        if (this.isPredictionSorting || this.isComputingHashes) {
            this.showNotification('Wait for the sort to finish', 'info');
            return;
        }
        if (this.likeOrSkip.skippedIn(this.mediaFiles).length === 0) {
            this.showNotification('Nothing skipped yet', 'info');
            return;
        }
        if (!this.customDislikeFolder) {
            this.showNotification('Configure like/dislike folders in Settings (F1)', 'error');
            return;
        }
        // Before the first await, as in moveCurrentFile: nothing is torn down for a move main would refuse.
        if (this._refuseIfNeedsRegrant(['dislike'], 'move')) {
            return;
        }

        this._fileOpInFlight = true;
        try {
            this.signalUserActivity();
            const batch = this.likeOrSkip.skippedIn(this.mediaFiles);
            const filesBefore = [...this.mediaFiles];
            const onScreen = this.mediaFiles[this.currentIndex] ?? null;
            // Captured with the snapshot: they describe the list originalIndex refers to, not the live fields.
            const indexBefore = this.currentIndex;
            const generationBefore = this._orderGeneration;
            const includesOnScreen = onScreen !== null && batch.includes(onScreen);
            const targetFolderPath = this.customDislikeFolder;
            const folderName = window.electronAPI.path.basename(targetFolderPath);

            const confirmed = await this.showBulkDislikeConfirm({ count: batch.length, folderName, includesOnScreen });
            if (!confirmed) {
                return;
            }

            // Checked (and created if the user agrees) before anything is torn down, as in moveCurrentFile.
            try {
                const folderExists = await window.electronAPI.checkFolderExists(targetFolderPath);
                if (folderExists === null) {
                    this._refuseUngrantedFolder('dislike'); // refused by main, not missing
                    return;
                }
                if (!folderExists) {
                    if (!(await this.showFolderCreationDialog(targetFolderPath))) {
                        return;
                    }
                    const createResult = await window.electronAPI.createFolder(targetFolderPath);
                    if (!createResult.success) {
                        throw new Error(createResult.error);
                    }
                }
            } catch (error) {
                console.error('Error preparing the dislike folder:', error);
                this.showError(`Failed to move files: ${error.message}`);
                return;
            }

            // Captured before any file leaves: undo rebuilds every per-file cache from these (spec § 6 step 4).
            const captured = batch.map((file) => {
                const combined = this.getCombinedFeatures(file.path);
                const raw = this.featureCache.get(file.path);
                return {
                    file: { ...file },
                    originalIndex: filesBefore.indexOf(file),
                    fileName: file.name,
                    originalPath: file.path,
                    fileSize: file.size,
                    fileMtimeMs: file.mtimeMs,
                    mlFeatures: combined ? Array.from(combined) : raw ? Array.from(raw) : null,
                    ...this._captureUndoFields(file),
                };
            });

            let tornDown = false;
            if (includesOnScreen && this.currentMedia && this.currentMedia.tagName === 'VIDEO') {
                await this.forceVideoCleanup();
                // Additional wait for file handles to be fully released (as moveCurrentFile)
                await new Promise((resolve) => setTimeout(resolve, 500));
                tornDown = true;
            }

            if (captured.length > 50) {
                this.showNotification(`Moving ${LikeOrSkip.formatCount(captured.length, 'file')}…`, 'info');
            }

            // One at a time: main's no-overwrite suffix probe (lstat, then rename) is not atomic.
            const moved = [];
            const failures = [];
            for (const sub of captured) {
                try {
                    const result = await window.electronAPI.moveFile({
                        sourcePath: sub.originalPath,
                        targetFolder: targetFolderPath,
                        fileName: sub.fileName,
                    });
                    if (!result.success) {
                        throw new Error(result.error);
                    }
                    moved.push({ ...sub, newPath: result.targetPath });
                } catch (error) {
                    failures.push(error.message);
                }
            }

            const movedPaths = new Set(moved.map((m) => m.originalPath));
            // Where the undo puts each file back: in front of this file, whatever leaves the list meanwhile (member 5).
            const neighbours = LikeOrSkip.neighboursAfter(filesBefore, movedPaths);
            moved.forEach((m) => (m.neighbourPath = neighbours[m.originalIndex]));
            const target = LikeOrSkip.planCursorAfterBatch(filesBefore, movedPaths, indexBefore);
            for (const m of moved) {
                this.removeFileFromList(m.originalPath, { deferBulkSave: true, dropLabel: true });
            }
            if (moved.some((m) => m.bulkBucket)) {
                await this.saveBulkRatedFile();
            }
            // Mapped by path onto the list as it is now (removeFileFromList only clamps the index).
            const targetIndex = target ? this.mediaFiles.findIndex((f) => f.path === target) : -1;
            this.currentIndex = targetIndex === -1 ? 0 : targetIndex;

            if (moved.length > 0) {
                this.moveHistory.push({
                    skipBatch: true,
                    actionType: 'dislike',
                    files: moved,
                    prevCurrentPath: onScreen?.path ?? null,
                    orderGeneration: generationBefore,
                });
            }
            if (failures.length === 0) {
                this.showNotification(
                    `👎 Moved ${LikeOrSkip.formatCount(moved.length, 'file')} to ${folderName}`,
                    'dislike'
                );
            } else {
                this.showError(
                    `Moved ${moved.length} of ${captured.length} — ${failures.length} failed: ${failures[0]}`
                );
            }

            this.updateFolderInfo();
            if (tornDown || (onScreen !== null && movedPaths.has(onScreen.path))) {
                // showMedia() takes isLoading with no task boundary after finally releases _fileOpInFlight.
                this.showMedia();
            } else {
                this.updateNavigationInfo();
                this.updateDislikeSkippedButton();
                this._updateResortChip();
            }
        } finally {
            this._fileOpInFlight = false;
        }
    }

    async undoBulkRating(lastMove) {
        for (const f of lastMove.bulkFiles) {
            const labels = this._heldBulkRated.has(f.name) ? this._heldBulkRated : this.bulkRated; // member 1
            if (f.previous) labels.set(f.name, f.previous);
            else labels.delete(f.name);
        }
        await this.saveBulkRatedFile();
        // Re-admit the exact combo so it can reappear at its natural extreme position on re-render.
        this.bulkRatedPairs.delete(this.bulkPairKey(lastMove.bulkFiles[0].name, lastMove.bulkFiles[1].name));
        this.showNotification('↩️ Bulk rating undone', 'info');
    }

    // Batch undo for dislikeSkippedFiles (G2 spec § 7). Runs inside handleCancel's _fileOpInFlight hold
    // and takes no guard itself. The entry is already popped: files that fail to come back are pushed
    // back as a smaller skipBatch entry (the same entry when none came back), so the next Ctrl+A retries
    // just those.
    async _undoSkipBatch(entry) {
        const onScreenBefore = this.mediaFiles[this.currentIndex] ?? null;
        let targetPath = entry.prevCurrentPath;
        const restored = [];
        const failed = [];
        let firstError = null;
        for (const sub of entry.files) {
            try {
                const wasOnScreen = sub.originalPath === targetPath;
                await this._moveBackFromHistory(sub); // lands at "name (n).ext" if the name was taken
                if (wasOnScreen) {
                    targetPath = sub.originalPath;
                }
                restored.push(sub);
            } catch (error) {
                failed.push(sub);
                firstError ??= error.message;
            }
        }

        if (restored.length > 0) {
            const reinsert = restored.map((sub) => ({
                file: { ...sub.file, path: sub.originalPath, name: sub.fileName },
                originalIndex: sub.originalIndex,
                neighbourPath: sub.neighbourPath,
            }));
            this.mediaFiles = LikeOrSkip.planUndoReinsertion(this.mediaFiles, reinsert, {
                orderUnchanged: entry.orderGeneration === this._orderGeneration,
                missing: failed.map((sub) => sub.originalIndex),
                placed: entry.placed,
            });
            for (const sub of restored) {
                this.restoreFeatureCachesFromHistory(sub, { deferBulkSave: true });
                this.likeOrSkip.restore(sub.originalPath);
            }
            if (restored.some((sub) => sub.bulkBucket)) {
                await this.saveBulkRatedFile();
            }
        }
        if (failed.length > 0) {
            // Nothing came back: the SAME object goes back. computeStaleCount counts entries by identity,
            // so a copy would count the unchanged batch twice ("Re-sort · 2N new"). A partial failure's
            // smaller entry still counts as new; spec § 8 accepts that overcount.
            // A retry places itself before the files that came back now and came after it (PR #104 review round 3, #3).
            const placed = [...(entry.placed ?? []), ...restored.map((sub) => [sub.originalPath, sub.originalIndex])];
            this.moveHistory.push(
                restored.length === 0 ? entry : { ...entry, files: failed, prevCurrentPath: targetPath, placed }
            );
        }

        const targetIndex = targetPath ? this.mediaFiles.findIndex((f) => f.path === targetPath) : -1;
        if (targetIndex !== -1) {
            this.currentIndex = targetIndex;
        } else if (onScreenBefore) {
            this.currentIndex = Math.max(0, this.mediaFiles.indexOf(onScreenBefore));
        }

        if (failed.length === 0) {
            this.showNotification(`✅ Restored ${LikeOrSkip.formatCount(restored.length, 'file')}`, 'success');
        } else {
            this.showError(
                `Restored ${restored.length} of ${entry.files.length} — ${failed.length} failed: ${firstError}`
            );
        }
        this.updateFolderInfo();

        const nowOnScreen = this.mediaFiles[this.currentIndex] ?? null;
        if (this.isCompareMode || nowOnScreen !== onScreenBefore || !this.currentMedia) {
            await this.showMedia();
        } else {
            this.updateNavigationInfo();
            this.updateDislikeSkippedButton();
            this._updateResortChip();
        }
    }

    async handleCancel() {
        // Before the empty-history branch: an undo pressed during the session's first move would
        // otherwise read "No moves to undo". Refused WITH a notice — a silent drop lost a prompt
        // Ctrl+A in the tournament guard trial (BACKLOG 🟤 [2026-08-31]).
        if (this._fileOpInFlight) {
            this.showNotification('A move is still in progress — press Undo again in a moment', 'info');
            return;
        }
        if (this._refuseIfFolderLoadInFlight()) {
            return;
        }

        if (this.moveHistory.length === 0) {
            this.showNotification('No moves to undo', 'error');
            return;
        }

        // A batch undo while a sort runs (G2 final review F2): a result applied mid-undo reorders mediaFiles
        // under _undoSkipBatch, which decides about rendering from the file on screen before its renames —
        // the screen and the cursor end up on different files. The batch itself is refused the same way.
        // Other entry kinds are unchanged.
        if (
            this.moveHistory[this.moveHistory.length - 1].skipBatch &&
            (this.isPredictionSorting || this.isComputingHashes)
        ) {
            this.showNotification('Wait for the sort to finish', 'info');
            return;
        }

        // mediaNavigationInProgress is held for the whole of an in-flight showMedia() render
        // (showSingleMedia/showCompareMedia set it at the top, clear it once the media has
        // loaded). Block re-entry here, same as isLoading, so a Ctrl+Z landing mid-render can't
        // pop moveHistory out from under a render that's still reading it.
        if (this.isLoading || this.mediaNavigationInProgress) return;
        this.signalUserActivity();

        // An undo moves files back across awaits too: hold the flag so a Like pressed meanwhile
        // cannot act on a list being restored underneath it.
        this._fileOpInFlight = true;
        try {
            // Check if last move was a special move in compare mode
            const lastMove = this.moveHistory[this.moveHistory.length - 1];

            // Bulk rating (Both good / Both bad): no file move to reverse, and no model update to
            // reverse either — undoBulkRating only clears the bulkRated/bulkRatedPairs bookkeeping and
            // re-saves. Return to the pair that was bulk-rated (applyBulkRating clamped the cursor when
            // the rated pair dropped out of the valid list; prevPairIndex holds the original index),
            // refresh prediction badges, and re-render so the floating Undo button visibility updates.
            if (lastMove.bothGood || lastMove.bothBad) {
                this.moveHistory.pop();
                await this.undoBulkRating(lastMove);
                if (typeof lastMove.prevPairIndex === 'number') {
                    this.mlComparePairIndex = lastMove.prevPairIndex;
                }
                if (this.isSortedByPrediction) this.requestPredictionScores();
                await this.showMedia();
                return;
            }

            // Like-or-skip batch (G2 spec § 7): one entry, one Ctrl+A, the whole batch back.
            if (lastMove.skipBatch) {
                this.moveHistory.pop();
                await this._undoSkipBatch(lastMove);
                return;
            }

            if (this.isCompareMode && lastMove.compareMode && lastMove.actionType === 'special') {
                // Undo special folder move in compare mode
                this.moveHistory.pop();

                try {
                    // Restore the moved file from special folder
                    await this._moveBackFromHistory(lastMove);

                    // At its own index while the list is as the move left it, else beside its partner on its old side:
                    // a removal with no history (a missing-file skip) moves it with no new order (G2, PR #102 #1).
                    const restoredFile = this._fileFromHistory(lastMove);
                    const partnerIndex = this.mediaFiles.findIndex((f) => f.path === lastMove.remainingFile.path);
                    const partner = this.mediaFiles[partnerIndex];
                    const orderUnchanged = lastMove.orderGeneration === this._orderGeneration;
                    const plan = CompareQueue.planSpecialUndo({
                        side: lastMove.compareSide,
                        movedIndex: lastMove.movedFileIndex,
                        listUnchanged: orderUnchanged && partnerIndex === lastMove.partnerIndexAfterMove,
                        partnerIndex,
                        length: this.mediaFiles.length,
                    });
                    this.mediaFiles.splice(plan.insertAt, 0, restoredFile);

                    this.showNotification(`✅ Restored ${lastMove.fileName}`, 'success');
                    this.updateFolderInfo();

                    if (partner) {
                        this._restoredPairFiles =
                            lastMove.compareSide === 'right'
                                ? { left: partner, right: restoredFile }
                                : { left: restoredFile, right: partner };
                    }
                    this.currentIndex = plan.cursor;
                    if (orderUnchanged) this.mlComparePairIndex = lastMove.prevPairIndex; // AI pairs follow scores, not the list
                    this.restoreFeatureCachesFromHistory(lastMove);
                    if (this.isSortedByPrediction) this.requestPredictionScores();
                    await this.showMedia();
                } catch (error) {
                    console.error('Error undoing special move:', error);
                    this.showError(`Failed to undo move: ${error.message}`);
                    this.moveHistory.push(lastMove);
                }
            } else if (CompareQueue.isPairOnTop(this.moveHistory)) {
                // A pair rating, by its tag (rating-data tail, member 4). Each file is restored on its own; only a lost
                // one goes back on the history, alone, for the next Undo to retry (member 3).
                const secondMove = this.moveHistory.pop();
                const firstMove = this.moveHistory.pop();
                const failures = new Map();
                for (const move of [firstMove, secondMove]) {
                    try {
                        await this._moveBackFromHistory(move);
                    } catch (error) {
                        failures.set(move, error);
                    }
                }
                if (failures.size === 2) {
                    this.showError(`Failed to undo move: ${failures.get(firstMove).message}`);
                    this.moveHistory.push(firstMove, secondMove);
                    return;
                }
                try {
                    if (failures.size === 0) {
                        // Both back on their sides; compare mode shows them directly (bypasses ML pair selection)
                        const pair = this._reinsertUndonePair(firstMove, secondMove);
                        if (this.isCompareMode) this._restoredPairFiles = pair;
                    } else {
                        const [[lost, error]] = failures;
                        const back = lost === firstMove ? secondMove : firstMove;
                        const plan = CompareQueue.planLoneUndo(
                            { back, lost, first: firstMove },
                            this._orderGeneration,
                            this.mediaFiles.length
                        );
                        this.mediaFiles.splice(plan.at, 0, this._fileFromHistory(back));
                        // Compare mode shows it on its own side, never past the last pair (PR #104 review round 1, #6).
                        const onRight = this.isCompareMode && back.compareSide === 'right' ? 1 : 0;
                        this.currentIndex = this.isCompareMode
                            ? Math.max(0, Math.min(plan.at - onRight, this.mediaFiles.length - 2))
                            : plan.at;
                        if (plan.pairIndex !== null) this.mlComparePairIndex = plan.pairIndex;
                        this.showError(
                            `Could not restore ${lost.fileName}: ${error.message}. Press Undo to try it again`
                        );
                        this.moveHistory.push(lost);
                    }
                    for (const move of [firstMove, secondMove].filter((m) => !failures.has(m))) {
                        this.restoreFeatureCachesFromHistory(move);
                        this.showNotification(`✅ Restored ${move.fileName}`, 'success');
                    }
                    this.updateFolderInfo();
                    await this.showMedia();
                } catch (error) {
                    // The restored files are back on disk: their entries stay off the history (member 3's wedge).
                    console.error('Error undoing pair:', error);
                    this.showError(`Failed to undo move: ${error.message}`);
                }
            } else {
                // Single mode - restore one file
                const undoMove = this.moveHistory.pop();

                try {
                    await this._moveBackFromHistory(undoMove);

                    // Insert file back at current position to maintain order
                    this.mediaFiles.splice(this.currentIndex, 0, this._fileFromHistory(undoMove));

                    this.restoreFeatureCachesFromHistory(undoMove);
                    this.showNotification(`✅ Restored ${undoMove.fileName}`, 'success');
                    this.updateFolderInfo();

                    // currentIndex already points to the restored file's position
                    await this.showMedia();
                } catch (error) {
                    console.error('Error undoing move:', error);
                    this.showError(`Failed to undo move: ${error.message}`);
                    this.moveHistory.push(undoMove);
                }
            }
        } finally {
            this._fileOpInFlight = false;
        }
    }

    switchToSingleModeUI() {
        this.isCompareMode = false;
        this.viewModeLabel.textContent = 'Single';
        this.controls.style.display = 'flex';
        this.compareControls.style.display = 'none';
        this.mediaContainer.classList.remove('compare-mode');
        this.videoControls.style.display = 'none';
        this.leftFileInfo.classList.remove('show');
        this.leftFileInfo.style.display = 'none';
        this.rightFileInfo.classList.remove('show');
        this.rightFileInfo.style.display = 'none';
        this.fileInfo.style.display = 'block';
        if (this.infoToggleBtn) {
            this.infoToggleBtn.style.display = 'flex';
        }
        // Tear down stale compare wrappers so exit-to-single paths (mode switch, folder
        // switch, <2-files fallback) never leave shrunken/shifted leftover nodes. Wrappers
        // are recreated by showCompareMedia on the next compare entry, so removal is safe.
        for (const key of ['leftMediaWrapper', 'rightMediaWrapper']) {
            const wrapper = this[key];
            if (wrapper) {
                this.fullscreen.cleanup(wrapper);
                wrapper.remove();
                this[key] = null;
            }
        }
        // The media element refs are owned by the (now-removed) wrappers; null them
        // too so stale compare elements can't be reused after exit-to-single.
        this.leftMedia = null;
        this.rightMedia = null;
        this.hidePredictionBadges();
        this.zoom.hideAllPopovers();
    }

    // Show the floating Compare-mode Undo button when in compare mode (not tournament) with undo history available
    updateCompareUndoButton() {
        if (!this.compareUndoBtn) return;
        const visible = this.isCompareMode && !this.isTournamentMode && this.moveHistory.length > 0;
        this.compareUndoBtn.style.display = visible ? 'inline-flex' : 'none';
    }

    // ---------- Tournament Mode ----------
    async switchMode(mode) {
        // A file action (G1 guard) is moving files: a mode switch now would leave the screen and the cursor
        // on different files when it finishes (G2 review). A folder load's render would do the same (G3 member 1).
        if (this._refuseIfFileOpInFlight() || this._refuseIfFolderLoadInFlight()) {
            return;
        }
        // A sort still running would apply its order inside Tournament mode: the AI pair drawn on screen
        // while picks go to the engine's unseen pair, and Apply later moving files from those picks. Entry's
        // _onOrderChanged('other') would also drop the running sort's _pendingStaleMark (G2 final review F7).
        // Before any leave or config prompt.
        if (mode === 'tournament' && (this.isPredictionSorting || this.isComputingHashes)) {
            this.showNotification('Wait for the sort to finish', 'info');
            return;
        }
        // Leaving an active, incomplete tournament → confirm Save/Discard first. The leave
        // prompt resumes the switch (to `mode`) after the user chooses.
        if (
            this.isTournamentMode &&
            mode !== 'tournament' &&
            this.tournament.engine &&
            !this.tournament.engine.isComplete()
        ) {
            this.showTournamentLeavePrompt(() => this._applyModeSwitch(mode));
            return;
        }
        await this._applyModeSwitch(mode);
    }

    // Ends entry's or Start's wait: true when it may go on (PR #104 review rounds 2-4, #1, #3). A token that is not
    // current changes nothing: a folder load cleared it and set the highlight, or a newer entry owns the screen.
    _endTournamentEntry(token, folder) {
        if (this._tournamentEntering !== token) return false;
        this._tournamentEntering = null;
        if (this.baseFolderPath === folder) return true;
        this._setModeHighlight('single');
        return false;
    }

    _setModeHighlight(mode) {
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    }

    async _applyModeSwitch(mode) {
        this._setModeHighlight(mode);

        if (mode === 'single') {
            if (this.isTournamentMode) this.exitTournamentMode();
            // Land single view on the file the user was actually viewing — the left file of
            // the current compare pair (filesWithScores[mlComparePairIndex] when AI-sorted).
            // Gate on isCompareMode: compareLeftFile is never cleared on compare exit, so an
            // un-gated capture would hijack non-compare re-entry (re-clicking the active Single
            // button, or tournament→single) with a stale value. Capture before
            // switchToSingleModeUI runs. -1 (null / just-rated / removed / not-from-compare) → 0.
            const target = this.isCompareMode ? this.compareLeftFile : null;
            if (this.isCompareMode) this.switchToSingleModeUI();
            if (this.mediaFiles.length > 0) {
                const idx = target ? this.mediaFiles.findIndex((f) => f.path === target.path) : -1;
                this.currentIndex = idx >= 0 ? idx : 0;
                this.showMedia();
            }
        } else if (mode === 'compare') {
            if (this.isTournamentMode) this.exitTournamentMode();
            if (!this.isCompareMode) await this.toggleViewMode();
        } else if (mode === 'tournament') {
            if (this.isCompareMode) this.switchToSingleModeUI();
            await this.enterTournamentMode();
        }
        this.updateCompareUndoButton();
    }

    // Restore Order (spec § 7, A1): the snapshot's order over the files still listed, then any file restored since
    // the sort (an undo) that the snapshot lacks; a moved file is not resurrected. An empty snapshot yields the live
    // list unchanged.
    _originalOrderOverLive() {
        return SimilaritySort.alignToLive(
            this.originalMediaFiles.map((f) => f.path),
            this.mediaFiles
        );
    }

    // The one Restore Order protocol (PR #85 #21): `kind` 'similarity' (the Sort button's Restore Order) or
    // 'prediction' (the AI sort's toggle-off). Each caller has passed its own refusals.
    async _restoreOriginalOrder(kind) {
        const prediction = kind === 'prediction';
        // The order on screen changes, so it invalidates first (G2 PR 1, F2): a pending "Show" offer is dismissed,
        // and a Show whose apply is in flight goes stale and commits nothing over the restored order. Before the wait
        // below, so a press refused after the wait has already dismissed the offer, by design.
        this._invalidateSimilarityRun();
        // Any order committed during the wait (a folder load, a sort) bumps this; see the re-check below.
        const orderGen = this._orderGeneration;
        // showMedia() returns early on isLoading: a restore committed mid-render would leave the screen on another
        // file than the cursor, and a rating key would then move a file the user has not seen (T6). The wait is
        // capped: a render still running at the cap refuses the restore (PR #85 review #2). The trade-off: a
        // stranded isLoading now keeps Restore Order refusing, instead of restoring under a render.
        if (!(await this._waitForRenderIdle())) {
            this.showNotification('Wait for the file to finish loading', 'info');
            return;
        }
        // The wait yielded: re-check, with no await from here to the commit. First, another order committed during
        // the wait: its originalMediaFiles may no longer be the folder order (a cache-hit similarity sort snapshots
        // the order on screen, and its finally releases isComputingHashes), so every flag below can pass and
        // restoring now would restore to the sorted order (fix round 1). Then: already restored (a second press, a
        // folder load), a re-sort or an AI sort started (the re-sort chip can start one), or Tournament mode.
        if (this._orderGeneration !== orderGen) {
            return;
        }
        const stillSorted = prediction ? this.isSortedByPrediction : this.isSortedBySimilarity;
        if (!stillSorted || this.isTournamentMode || this.isComputingHashes || this.isPredictionSorting) {
            return;
        }
        if (this._refuseIfFileOpInFlight() || this._refuseIfFolderLoadInFlight()) {
            return;
        }
        this.mediaFiles = this._originalOrderOverLive();
        if (prediction) {
            this.isSortedByPrediction = false;
        } else {
            this.isSortedBySimilarity = false;
        }
        this._onOrderChanged('other');
        if (prediction) {
            this.mlComparePairIndex = 0;
        }
        this.currentIndex = 0;
        await this.showMedia();
        if (prediction) {
            this.updateSortPredictionButton();
            this.showNotification('Restored original order', 'info');
        } else {
            this.showNotification('📋 Restored original order', 'success');
            this.sortSimilarityBtn.querySelector('.btn-label').textContent = 'Sort by Similarity';
        }
    }

    // Tournament mode is strict + deterministic: it operates on the canonical folder order, not
    // a transient sort. Restore the pre-sort order (if any) on entry. predictionScores are kept
    // so the config modal's AI-seeding option still works — that's the in-tournament equivalent
    // of sorting first.
    restoreOriginalOrderForTournament() {
        // A pending similarity order is not for Tournament mode (G2 PR 1), and a Show whose apply is in flight must
        // not commit behind the config modal: isTournamentMode is set only at Start (F2).
        this._invalidateSimilarityRun();
        if ((this.isSortedBySimilarity || this.isSortedByPrediction) && this.originalMediaFiles.length > 0) {
            this.mediaFiles = this._originalOrderOverLive();
        }
        this.isSortedBySimilarity = false;
        this.isSortedByPrediction = false;
        this._onOrderChanged('other');
        this.mlComparePairIndex = 0;
        this.currentIndex = 0;
        const simLabel = this.sortSimilarityBtn?.querySelector('.btn-label');
        if (simLabel) simLabel.textContent = 'Sort by Similarity';
    }

    // Show/hide the header sort controls. Hidden while in tournament mode so sorting can't run
    // mid-tournament (exit first to sort); restored on exit when a folder is loaded.
    setSortControlsVisible(visible) {
        const display = visible ? 'inline-flex' : 'none';
        if (this.sortSimilarityBtn) this.sortSimilarityBtn.style.display = display;
        if (this.sortAlgorithmSelect) this.sortAlgorithmSelect.style.display = display;
        if (visible) {
            this.updateSortSettingsVisibility();
            this.updateSortPredictionButton();
        } else {
            if (this.sortSettings) this.sortSettings.style.display = 'none';
            if (this.sortPredictionBtn) this.sortPredictionBtn.style.display = 'none';
            if (this.resortPredictionBtn) {
                this.resortPredictionBtn.style.display = 'none';
            }
        }
    }

    async enterTournamentMode() {
        // Reset to canonical order before any tournament UI (deterministic start).
        this.restoreOriginalOrderForTournament();
        // Live engine already in memory (defensive — exit nulls it) → resume directly.
        if (this.tournament.engine) {
            await this._enterResumedTournamentUI();
            return;
        }
        // Look for a saved tournament in this folder; offer Continue / Start over if found.
        let state = null;
        const _tResume = performance.now();
        const folder = this.baseFolderPath;
        const token = (this._tournamentEntering = {});
        let current;
        try {
            await this.tournament.waitForWriteTo(folder); // a folder switch's release write, when it left this folder
            const result = await window.electronAPI.readTournamentState(folder);
            // Not "none" (PR #104 round 4, #1): a read error refuses entry, since Start would overwrite the save (round 5).
            if (!result.success) throw Object.assign(new Error(result.error), { corrupt: result.corrupt === true });
            state = result.state;
        } catch (err) {
            window.electronAPI.logError?.(`Tournament state read failed: ${err.message}`);
            state = err.corrupt ? false : err;
        } finally {
            current = this._endTournamentEntry(token, folder);
        }
        if (!current) return; // another folder opened meanwhile (PR #104 review rounds 1-3, #4, #7, #1)
        if (state instanceof Error) {
            this.showError(`Couldn't read the saved tournament (${state.message}); nothing changed. Try again later`);
            await this._applyModeSwitch('single');
            return;
        }
        // The saved file travels with the folder (G1): one that fails validation, or is corrupt with no whole copy, is
        // treated as absent. It is not deleted; a fresh start overwrites it, so the note stays until closed.
        if (state === false || (state && !this.tournament.isLoadableState(state))) {
            state = null;
            this.showNotification("Saved tournament couldn't be read — starting fresh", 'info', { sticky: true });
        }
        if (state) {
            this._logSlowPhase('tournament state read+parse', _tResume, 0); // always record resume timing
            const currentFiles = this.mediaFiles.map((f) => f.path);
            this.showTournamentContinuePrompt(state, currentFiles);
        } else {
            this.showTournamentConfigModal();
        }
    }

    // Prompt shown when leaving an active tournament: Save (keep state on disk to resume later)
    // or Discard (delete state). Both then invoke onAfterLeave (e.g. complete a pending mode switch).
    // Escape with the leave prompt open is its Cancel, or nothing while a choice's write runs (cleanup would hide the
    // prompt while the leave went on). True when the prompt was open. A second switchMode here re-bound the prompt to
    // a mode switch and dropped a Restart's, folder switch's or close's continuation (PR #100 review rounds 2, 3).
    _escapeLeavePrompt() {
        if (!this._cancelLeavePrompt) return false;
        if (!this._leaveChoiceMade) this._cancelLeavePrompt();
        return true;
    }

    showTournamentLeavePrompt(onAfterLeave) {
        // F1 stacks above the prompt: close it, or the window's X with F1 open draws the prompt under it (PR #100
        // review round 3).
        if (document.getElementById('helpOverlay')?.classList.contains('show')) this.toggleHelp();
        const modal = document.getElementById('tournamentResumeModal');
        const title = document.getElementById('tournamentResumeTitle');
        const body = document.getElementById('tournamentResumeBody');
        const acceptBtn = document.getElementById('tournamentResumeAccept');
        const discardBtn = document.getElementById('tournamentResumeDiscard');

        const cancelBtn = document.getElementById('tournamentResumeCancel');
        title.textContent = 'Leave tournament?';
        const p = this.tournament.engine.getProgress();
        // Built from text nodes, never parsed as HTML: on a resumed tournament gamesPlayed comes
        // from the folder's untrusted .tournament_state.json (see showTournamentContinuePrompt).
        const progressRow = document.createElement('div');
        progressRow.className = 'modal-row';
        const progressLabel = document.createElement('span');
        progressLabel.textContent = 'Progress:';
        const progressValue = document.createElement('span');
        progressValue.textContent = `${p.gamesPlayed}/${p.gamesTotal} games`;
        progressRow.append(progressLabel, progressValue);
        const hint = document.createElement('p');
        hint.style.cssText = 'font-size:12px;color:#888';
        hint.textContent = 'Save to resume later from this folder, or discard it.';
        body.replaceChildren(progressRow, hint);
        acceptBtn.textContent = 'Save & leave';
        discardBtn.textContent = 'Discard';
        if (cancelBtn) cancelBtn.style.display = '';

        const cleanup = () => {
            this._leaveChoiceMade = false;
            this._cancelLeavePrompt = null;
            modal.style.display = 'none';
            acceptBtn.onclick = null;
            discardBtn.onclick = null;
            if (cancelBtn) cancelBtn.onclick = null;
        };

        acceptBtn.onclick = async () => {
            this._leaveChoiceMade = true;
            // State is persisted per-pick (debounced); flush any pending write so the latest
            // picks are durable, then drop the in-memory engine (disk is the single source of truth).
            await this.tournament.flush();
            if (this.tournament.lastWriteFailed) {
                this.showNotification(
                    '⚠️ The tournament could not be saved: picks since its last save are lost',
                    'warning',
                    {
                        sticky: true,
                    }
                );
            }
            this.tournament.engine = null;
            cleanup();
            await onAfterLeave();
        };
        discardBtn.onclick = async () => {
            this._leaveChoiceMade = true;
            // Best-effort discard: even if deleting the saved state fails (disk/IPC error),
            // still tear down the modal and run the continuation. onAfterLeave may be the
            // app-close fail-safe (allowAppClose) which must never be blocked by an IO error
            // — mirrors the persist-error swallow on the Save path (tournament.js _drain).
            try {
                await this.tournament.handleDiscard();
            } catch (err) {
                window.electronAPI.logError?.('tournament discard failed: ' + err.message);
            }
            cleanup();
            await onAfterLeave();
        };
        // Cancel: stay in tournament mode (nothing changed — we never left). Escape takes it too (keydown).
        if (cancelBtn) {
            cancelBtn.onclick = () => cleanup();
        }
        this._cancelLeavePrompt = cleanup;
        modal.style.display = 'flex';
    }

    // Main process intercepted a window-close (X / Alt+F4 / quit) and is asking whether it
    // may proceed. For an incomplete tournament, show the same Save/Discard/Cancel leave
    // prompt the user sees on Escape — Save/Discard then close, Cancel keeps the app open.
    // Every close saves what it owes first (_saveThenAllowClose). Fail-safe: any error still
    // allows the close, so a renderer bug can never make the app unclosable. `restart` (v2 P1a, the
    // Modules section's Restart now): the same flow, then a relaunch; a Cancel arms nothing.
    handleAppCloseRequest({ restart = false } = {}) {
        try {
            if (this._closeSaveInFlight) {
                // A restart pressed during a save is ignored. A close during a restart's save always turns the relaunch
                // off (PR #100 review #10), but closes at once only once the note has offered it: until then it is a
                // double click, and closing would drop a queued save.
                if (!restart) {
                    this._closeRestarts = false;
                    if (this._closeSaveNoteShown) window.electronAPI.allowAppClose();
                }
                return;
            }
            // Re-entrancy guard: suppress a 2nd close request ONLY while the *leave* prompt is
            // open (title 'Leave tournament?'), so it can't re-bind the continuation. The same
            // modal element is reused for the 'Resume tournament?' prompt (shown while
            // isTournamentMode is still false, before entering) — clicking X during THAT must
            // fall through to the save-then-close below, not be swallowed here (else the window is
            // unclosable during the resume prompt). Once the user has chosen, the prompt's own write is
            // running with no cap of its own, so a further close starts the save-then-close, whose cap
            // bounds it and which still saves the rest (PR #95 review 9, round 2).
            const leaveModal = document.getElementById('tournamentResumeModal');
            const leaveTitle = document.getElementById('tournamentResumeTitle');
            if (
                leaveModal &&
                leaveModal.style.display === 'flex' &&
                leaveTitle &&
                leaveTitle.textContent === 'Leave tournament?'
            ) {
                if (this._leaveChoiceMade) this._saveThenAllowClose(restart);
                return;
            }
            if (this.isTournamentMode && this.tournament.engine && !this.tournament.engine.isComplete()) {
                this.showTournamentLeavePrompt(() => this._saveThenAllowClose(restart));
            } else {
                this._saveThenAllowClose(restart);
            }
        } catch (err) {
            window.electronAPI.logError?.('app-close handler failed: ' + err.message);
            window.electronAPI[restart ? 'restartApp' : 'allowAppClose']();
        }
    }

    // The Modules section's Restart now. F1 stacks above the leave prompt and the save note, so it closes first (PR #100
    // review #5).
    _requestRestart() {
        if (document.getElementById('helpOverlay')?.classList.contains('show')) this.toggleHelp();
        this.handleAppCloseRequest({ restart: true });
    }

    // A quit writes what the app still owes the disk (G3 member 6): a coalesced bulk-rated save waits in the renderer,
    // where closing would lose it. This wait cannot trap the window: the cap, a close once the note has shown (above),
    // and the finally. Past the cap a streaming save's temp file is abandoned and the file on disk stays as it was.
    async _saveThenAllowClose(restart = false) {
        if (this._closeSaveInFlight) return; // the leave prompt's continuation, after a close let this start early
        this._closeSaveInFlight = true;
        this._closeRestarts = restart; // a close let through meanwhile turns the relaunch off (handleAppCloseRequest)
        const start = Date.now();
        let outcome = 'settled'; // a failed write settles too, and logs itself
        let capTimer;
        const noteTimer = setTimeout(() => {
            this._closeSaveNoteShown = true;
            this.showNotification('Saving before closing — close again to quit now', 'info', { sticky: true });
        }, 300);
        try {
            const cap = new Promise((resolve) => {
                capTimer = setTimeout(() => {
                    outcome = 'capped';
                    resolve();
                }, 15000);
            });
            await Promise.race([this._settleSavesForClose(), cap]);
            window.electronAPI.logPerf?.(`Quit save: ${Date.now() - start}ms, ${outcome}`);
        } catch (err) {
            window.electronAPI.logError?.('save before close failed: ' + err.message);
        } finally {
            clearTimeout(noteTimer);
            clearTimeout(capTimer);
            window.electronAPI[this._closeRestarts ? 'restartApp' : 'allowAppClose']();
        }
    }

    async _settleSavesForClose() {
        // A file action's own saves (an undo's label) are requested only as it ends. Not _waitForRenderIdle: a render
        // owes the disk nothing.
        const start = Date.now();
        while (this._fileOpInFlight && Date.now() - start < 2000) {
            await new Promise((resolve) => setTimeout(resolve, 25));
        }
        try {
            // The modules' visit ends first: each asks for its last save while the visit is live (v2 P1a, plan C9).
            this.moduleHost.endVisit();
        } catch (err) {
            window.electronAPI.logError?.('ending the modules visit before close failed: ' + err.message);
        }
        try {
            // Stops new work. A result already in flight can still land after the flush froze its copy; the next
            // visit extracts it again.
            this.cancelBackgroundExtraction();
            this.sortAbortController?.abort();
        } catch (err) {
            window.electronAPI.logError?.('stopping extraction before close failed: ' + err.message);
        }
        await Promise.allSettled([
            this._bulkRatedSaver.whenIdle(),
            this.featureCacheStore.flush(),
            this.tournament.flushPending(),
            this.moduleHost.deactivateAll(), // waits for the saves the modules asked for, too
        ]);
    }

    // Prompt shown when entering tournament mode with a saved tournament on disk:
    // Continue (resume, reconciling any file-set delta) or Start over (discard + config).
    showTournamentContinuePrompt(state, currentFiles) {
        const modal = document.getElementById('tournamentResumeModal');
        const title = document.getElementById('tournamentResumeTitle');
        const body = document.getElementById('tournamentResumeBody');
        const acceptBtn = document.getElementById('tournamentResumeAccept');
        const discardBtn = document.getElementById('tournamentResumeDiscard');
        const cancelBtn = document.getElementById('tournamentResumeCancel');

        title.textContent = 'Resume tournament?';
        const v = this.tournament.validateStateFile(state, currentFiles);
        const startedAgo = Math.round((Date.now() - state.createdAt) / 60000);
        // v2 payloads carry no history; read gamesPlayed (falls back to strategyState for legacy v1 files).
        const progress = state.gamesPlayed ?? state.strategyState?.gamesPlayed ?? 0;
        const totalGames = Math.floor(state.files.length / 2) * (state.options?.rounds ?? 3);
        // `state` is parsed from the folder's .tournament_state.json, which travels with the media
        // folder and can be planted by whoever supplied it: render it as text nodes, never parse it
        // as HTML (an innerHTML sink here ran script with the full electronAPI bridge).
        const rows = [
            ['Started:', `${startedAgo} min ago`],
            ['Progress:', `${progress}/${totalGames} games`],
        ].map(([label, value]) => {
            const row = document.createElement('div');
            row.className = 'modal-row';
            const labelEl = document.createElement('span');
            labelEl.textContent = label;
            const valueEl = document.createElement('span');
            valueEl.textContent = value;
            row.append(labelEl, valueEl);
            return row;
        });
        if (!v.valid) {
            const deltaNote = document.createElement('p');
            deltaNote.style.cssText = 'font-size:12px;color:#888';
            deltaNote.textContent =
                `${v.removed.length} file(s) removed, ` +
                `${v.added.length} added since start — they'll be reconciled on continue.`;
            rows.push(deltaNote);
        }
        body.replaceChildren(...rows);
        acceptBtn.textContent = 'Continue';
        discardBtn.textContent = 'Start over';
        if (cancelBtn) cancelBtn.style.display = '';

        const cleanup = () => {
            modal.style.display = 'none';
            acceptBtn.onclick = null;
            discardBtn.onclick = null;
            if (cancelBtn) cancelBtn.onclick = null;
        };

        acceptBtn.onclick = async () => {
            // As the config modal's Start (PR #85 review #7): a sort may have started while this prompt was open
            // (focus stays on the mode button, so Tab, Tab, Enter reaches the Sort button), and an order may have
            // committed behind it.
            if (this.isComputingHashes || this.isPredictionSorting) {
                this.showNotification('Wait for the sort to finish', 'info');
                return;
            }
            // The list may have changed since this prompt opened: a button stays reachable behind it (G3 member 5).
            if (this._refuseIfFileOpInFlight() || this._refuseIfFolderLoadInFlight()) {
                return;
            }
            this.restoreOriginalOrderForTournament();
            const livePaths = this.mediaFiles.map((f) => f.path);
            const result = await this.tournament.handleResumeReconciled(state, livePaths);
            cleanup();
            if (result?.ok) {
                if (result.removedCount > 0) {
                    this.showNotification(`Resumed — dropped ${result.removedCount} missing file(s)`, 'info');
                }
                await this._enterResumedTournamentUI();
            }
        };
        discardBtn.onclick = async () => {
            await this.tournament.handleDiscard();
            cleanup();
            this.showTournamentConfigModal();
        };
        // Cancel: don't enter tournament; the saved state stays on disk for next time.
        if (cancelBtn) {
            cancelBtn.onclick = async () => {
                cleanup();
                await this._applyModeSwitch('single');
            };
        }
        modal.style.display = 'flex';
    }

    // INVARIANT: every exit path that can leave entries in `engine.history` must ALSO null
    // `tournament.engine`. The unified undo stack is session-only and mode-agnostic, so a
    // surviving engine after a mode switch is a cross-mode undo hazard. This method does NOT null
    // it — callers do: loadFolder (both branches of its empty/non-empty split), handleDiscard
    // (tournament.js:77), handleApply (tournament.js:70) and showTournamentLeavePrompt's
    // Save & leave accept handler (after tournament.flush()).
    //
    // KNOWN HOLES — exit paths that do NOT null the engine. This list is the whole of them today;
    // treat it as the thing to extend when adding an exit, not as proof the next one is safe:
    //   1. _applyModeSwitch's 'single' and 'compare' branches, when switchMode skipped the leave
    //      prompt because engine.isComplete() — reachable via Escape-out-of-summary-modal. The
    //      summary modal's own Undo button likewise calls handleTournamentUndo WITHOUT exiting.
    //   2. _retryCompareAfterRemoval and showCompareMedia's <2-files branch, both of which drop to
    //      single mode mid-render. Since G3 neither is reached through the tournament render owner:
    //      showCompareMedia's tournament branches skip a failed file and return before the retry,
    //      and a pass reaches showCompareMedia only with both pair files listed. They stay holes
    //      for a showCompareMedia entered in tournament mode OUTSIDE the owner (a showMedia() call);
    //      none is known today.
    // The empty-state keydown guard's isTournamentMode conjunct (the `canUndo` disjunction in the
    // keydown handler) neutralizes the one consequence that matters today.
    exitTournamentMode() {
        this.isTournamentMode = false;
        const overlay = document.getElementById('tournamentOverlay');
        if (overlay) overlay.style.display = 'none';
        this.tournamentChrome?.forEach((c) => c.hide()); // drop .show + clear pending timers
        this.mediaContainer.classList.remove('tournament-mode');
        // Restore sort controls (hidden on entry) when a folder is loaded.
        if (this.mediaFiles.length > 0) {
            this.setSortControlsVisible(true);
        }
    }

    // Build round-1 seeding pairings by AI prediction (best-vs-worst).
    // Returns [[winnerCandidate, loserCandidate], ...] paths, or null if not enough scores.
    buildAiSeedingPairings() {
        if (this.predictionScores.size < 2 || this.mediaFiles.length < 2) return null;
        const ranked = this.mediaFiles
            .map((f) => ({ path: f.path, score: this.predictionScores.get(f.path) ?? 0.5 }))
            .sort((a, b) => b.score - a.score);
        const pairs = [];
        let i = 0;
        let j = ranked.length - 1;
        while (i < j) {
            pairs.push([ranked[i].path, ranked[j].path]);
            i++;
            j--;
        }
        // If odd N, ranked[i] === ranked[j] is the middle file → bye (handled by engine).
        return pairs;
    }

    showTournamentConfigModal() {
        const modal = document.getElementById('tournamentConfigModal');
        const folderEl = document.getElementById('tournamentConfigFolder');
        const roundsSelect = document.getElementById('tournamentRoundsSelect');
        const seedingSelect = document.getElementById('tournamentSeedingSelect');
        const estimateEl = document.getElementById('tournamentConfigEstimate');
        const startBtn = document.getElementById('tournamentConfigStart');
        const cancelBtn = document.getElementById('tournamentConfigCancel');

        folderEl.textContent = `${this.baseFolderPath ?? '(no folder)'} (${this.mediaFiles.length} files)`;

        // Configure the AI seeding option: enabled only when prediction scores exist.
        const aiOpt = seedingSelect?.querySelector('option[value="ai"]');
        const aiAvailable = this.predictionScores.size >= 2;
        if (aiOpt) {
            aiOpt.disabled = !aiAvailable;
            aiOpt.textContent = 'AI prediction (best vs worst)';
            if (!aiAvailable && seedingSelect.value === 'ai') seedingSelect.value = 'random';
        }

        // Explain the selected seeding, and (when AI is greyed out) how to enable it. Sorting is
        // disabled inside tournament mode, so the user must score files BEFORE entering.
        const seedingHint = document.getElementById('tournamentSeedingHint');
        const updateSeedingHint = () => {
            if (!seedingHint) return;
            const scored = this.predictionScores.size;
            const total = this.mediaFiles.length;
            if (seedingSelect.value === 'ai') {
                seedingHint.textContent = `Pairs highest- vs lowest-predicted files in round 1 (${scored}/${total} scored).`;
            } else if (!aiAvailable) {
                seedingHint.textContent =
                    'Tip: “AI prediction” needs scores — exit tournament, click “Sort by Predicted”, then start again.';
            } else {
                seedingHint.textContent = 'Round 1 pairs are shuffled at random.';
            }
        };
        seedingSelect.onchange = updateSeedingHint;
        updateSeedingHint();

        // Clamp the rounds value to [1, 50]; falls back to 3 on empty/NaN.
        const readRounds = () => {
            const raw = parseInt(roundsSelect.value, 10);
            if (!Number.isFinite(raw)) return 3;
            return Math.max(1, Math.min(50, raw));
        };

        const updateEstimate = () => {
            const R = readRounds();
            const N = this.mediaFiles.length;
            const games = Math.floor(N / 2) * R;
            const minutes = Math.ceil((games * 5) / 60);
            estimateEl.textContent = `${N} files → ${R + 1} tier folders · ~${games} games (~${minutes} min)`;
        };
        // 'input' fires as user types; 'change' fires on commit (covers paste, arrow buttons, blur).
        roundsSelect.oninput = updateEstimate;
        roundsSelect.onchange = updateEstimate;
        // Enter in the input starts the tournament; Escape cancels.
        roundsSelect.onkeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                startBtn.click();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelBtn.click();
            }
        };
        updateEstimate();

        startBtn.disabled = this.mediaFiles.length < 2;

        const cleanup = () => {
            modal.style.display = 'none';
            startBtn.onclick = null;
            cancelBtn.onclick = null;
            roundsSelect.oninput = null;
            roundsSelect.onchange = null;
            roundsSelect.onkeydown = null;
            seedingSelect.onchange = null;
        };

        startBtn.onclick = async () => {
            // switchMode refused a running sort only before enterTournamentMode's state-read await; one can start
            // while this modal is open (PR #85 review #7). Refused here with the modal left open, and the folder
            // order restored again, since an order may have committed behind the modal. Idempotent when nothing is
            // sorted.
            if (this.isComputingHashes || this.isPredictionSorting) {
                this.showNotification('Wait for the sort to finish', 'info');
                return;
            }
            this.restoreOriginalOrderForTournament();
            const R = readRounds();
            const seedMode = seedingSelect?.value ?? 'random';
            const opts = {};
            if (seedMode === 'ai') {
                const pairs = this.buildAiSeedingPairings();
                if (pairs && pairs.length > 0) {
                    opts.seedingPairings = pairs;
                } else {
                    this.showNotification('AI seeding unavailable — falling back to random', 'info');
                }
            }
            const folder = this.baseFolderPath;
            const token = (this._tournamentEntering = {}); // until the tournament shows (PR #104 review round 2, #1)
            cleanup();
            let ok = false;
            let current;
            try {
                ok = await this.tournament.handleStartClick(folder, R, opts);
            } finally {
                current = this._endTournamentEntry(token, folder);
            }
            if (!current) return; // another folder opened during the start's write (PR #104 review round 3, #1)
            if (ok) {
                this.isTournamentMode = true;
                this.mediaContainer.classList.add('tournament-mode');
                this.setSortControlsVisible(false);
                document.getElementById('tournamentOverlay').style.display = 'block';
                // Reveal the chrome once on entry (the 3s timer then hides it) so the pause /
                // exit affordance and the shared buttons announce themselves before hiding.
                this.tournamentChrome?.forEach((c) => c.show());
                await this.showTournamentPair();
            } else {
                this.switchMode('single');
            }
        };

        cancelBtn.onclick = () => {
            cleanup();
            this.switchMode('single');
        };

        modal.style.display = 'flex';
        // Focus the input so the user can immediately type a custom value
        setTimeout(() => roundsSelect.focus(), 0);
    }

    // Fire-and-forget phase timing → the persistent perf log (media-viewer-perf.log, survives
    // quit) so real-run behavior can be reviewed after the fact. Logs when the phase takes at
    // least `thresholdMs` (default 100 — only anomalies; pass 0 for a once-per-event phase like
    // resume that should always be recorded without per-pick spam).
    _logSlowPhase(label, startMs, thresholdMs = 100) {
        const ms = performance.now() - startMs;
        if (ms >= thresholdMs) {
            window.electronAPI.logPerf?.(`${label}: ${Math.round(ms)}ms`);
        }
    }

    // The single owner of tournament pair rendering (G3). Single-flight and coalescing: a call
    // during a render marks it dirty and returns the running loop's promise; the loop re-renders
    // the engine's CURRENT pair until nothing is dirty, so intermediate pairs are never painted.
    // The promise resolves when no render is pending — the screen shows the engine's pair, or the
    // pass ended at the summary or because tournament mode was left — and never rejects.
    // Code running INSIDE a render pass (showTournamentPairFast, _buildTournamentSide,
    // showCompareMedia's tournament branches) may call this, but must never await it: the pass
    // would be waiting on the loop it belongs to.
    showTournamentPair() {
        this._tournamentRenderDirty = true;
        if (!this._tournamentRenderLoop) this._tournamentRenderLoop = this._runTournamentRenderLoop();
        return this._tournamentRenderLoop;
    }

    async _runTournamentRenderLoop() {
        // Yield once so _tournamentRenderLoop is assigned before the first pass runs any code; a
        // request made synchronously inside that pass then joins this loop instead of starting another.
        await null;
        try {
            while (this._tournamentRenderDirty) {
                this._tournamentRenderDirty = false;
                try {
                    await this._renderTournamentPairOnce();
                } catch (err) {
                    // One failed pass must not end the loop: a request queued behind it still runs.
                    window.electronAPI.logError?.(`Tournament render failed: ${err?.message ?? err}`);
                }
            }
        } finally {
            // Same synchronous continuation as the last while-check: no request can land in between.
            this._tournamentRenderLoop = null;
        }
    }

    // Before the summary: drop every engine file no longer in mediaFiles. The -1 capture net only
    // sees files dealt into a pair, so a skipped file that an undo returned to the engine (its prune
    // absorbed by undoUserAction) and that then only drew byes would otherwise get a tier, and Apply
    // would move an undecodable file into _Tier-N, or fail on a missing one (G3 final review).
    // Tracked like every other prune, so the summary's Undo stays consistent.
    _pruneUnlistedEngineFiles() {
        const engine = this.tournament.engine;
        const unlisted = engine.files.filter((f) => this.getMediaIndex(f) === -1);
        for (const f of unlisted) engine.removeFile(f, { trackUndo: true });
        if (unlisted.length > 0) this.tournament._schedulePersist(this.baseFolderPath);
    }

    // One render pass of the engine's current pair. Only the owner (showTournamentPair) calls this,
    // apart from the -1 capture net's own bounded recursion below.
    async _renderTournamentPairOnce(_pruneDepth = 0) {
        if (!this.isTournamentMode || !this.tournament.engine) return;

        if (this.tournament.engine.isComplete()) {
            this._pruneUnlistedEngineFiles();
            this.showTournamentSummaryModal();
            return;
        }

        const pair = this.tournament.engine.getCurrentPair();
        if (!pair) {
            this._pruneUnlistedEngineFiles();
            this.showTournamentSummaryModal();
            return;
        }

        document.getElementById('tournamentProgress').textContent = this.tournament.getProgressText();
        document.getElementById('tournamentTiers').textContent = this.tournament.getTierBreakdownText();
        // Undo is available only when the stack holds a user action (system prunes don't count).
        const undoBtn = document.getElementById('tournamentUndoBtn');
        if (undoBtn) undoBtn.disabled = this.tournament.engine.peekUndoKind() === null;

        const leftIdx = this.getMediaIndex(pair.left);
        const rightIdx = this.getMediaIndex(pair.right);

        if (leftIdx === -1 || rightIdx === -1) {
            const missing = leftIdx === -1 ? pair.left : pair.right;
            // Capture net: an engine file absent from mediaFiles. Expected after an undo whose
            // undoUserAction() absorbed a skip's prune — the skipped file returns to the engine but
            // not to mediaFiles (see _skipFailedTournamentFile); otherwise the engine and mediaFiles
            // diverged in a way reconcileWithFiles missed. Log the shape so a real 24k repro is
            // diagnosable in the session log, then prune + retry (bounded).
            const absent = this.tournament.engine.files.filter((f) => this.getMediaIndex(f) === -1).length;
            window.electronAPI.logError?.(
                `Tournament divergence: pair file absent from mediaFiles. ` +
                    `engineFiles=${this.tournament.engine.files.length} mediaFiles=${this.mediaFiles.length} ` +
                    `absentEngineFiles=${absent} ` +
                    `sorted=${this.isSortedByPrediction || this.isSortedBySimilarity} sample=${missing}`
            );
            this.showNotification(`File missing — removed from tournament: ${missing}`, 'warning');
            // trackUndo: record a snapshot-based undo entry so undoing back past this prune fully
            // restores the strategy state (not just engine.files) — the picks' O(1) inverse-deltas
            // can't resurrect a removed file's strategy state on their own.
            this.tournament.engine.removeFile(missing, { trackUndo: true });
            this.tournament._schedulePersist(this.baseFolderPath);
            // Bound the retry: each retry removes exactly one engine file, so recursion is
            // naturally bounded by the engine size; the depth cap is belt-and-suspenders against
            // an engine that can never resolve a present pair (fall to the summary instead).
            if (_pruneDepth > this.mediaFiles.length + 1) {
                this.showTournamentSummaryModal();
                return;
            }
            // Recurse into the pass, never the owner: awaiting the owner from inside a pass waits
            // on the loop this pass belongs to.
            return this._renderTournamentPairOnce(_pruneDepth + 1);
        }

        // Reuse compare-mode rendering: temporarily activate compare layout w/o the binary toggle
        if (!this.isCompareMode) {
            // Tear down single-mode media before switching layouts (toggleViewMode does this normally)
            if (this.currentMedia) {
                this.cleanupCurrentMedia();
            }
            this.isCompareMode = true;
            this.controls.style.display = 'none';
            this.compareControls.style.display = 'none';
            this.mediaContainer.classList.add('compare-mode');
            this.videoControls.style.display = 'none';
            this.hideFileInfo();
            if (this.infoToggleBtn) this.infoToggleBtn.style.display = 'none';
        }
        // Keep tournament-mode class so the tournament-specific CSS overrides apply
        this.mediaContainer.classList.add('tournament-mode');

        this.leftFileIndex = leftIdx;
        this.rightFileIndex = rightIdx;
        // Fast-path render reuses the compare wrappers (see showTournamentPairFast); the first
        // pair (no wrappers yet) falls back to showCompareMedia via _restoredPairFiles.
        await this.showTournamentPairFast(this.mediaFiles[leftIdx], this.mediaFiles[rightIdx]);
    }

    // Fast per-pair render for tournament mode: reuse the existing compare wrappers, swapping
    // only the inner media element. The overlay controls are REBUILT, not reused as-is — see
    // the addMediaOverlayControls calls below and _buildTournamentSide's header for why. Avoids
    // showCompareMedia's full teardown (.remove() + 50ms reflow grace + 2× checkFileExists IPC +
    // 2× lucide.createIcons), which makes pair changes sluggish at 24k. Falls back to
    // showCompareMedia for the first pair, or whenever the wrappers are not in the document. Both sides re-render atomically
    // (shared-_jxlObjectURLs invariant).
    async showTournamentPairFast(leftFile, rightFile) {
        // isConnected, not mere presence: showCompareMedia removes the old wrappers before it can
        // fail and return without new ones, leaving these fields on detached divs (G3).
        if (!this.leftMediaWrapper?.isConnected || !this.rightMediaWrapper?.isConnected) {
            this._restoredPairFiles = { left: leftFile, right: rightFile };
            await this.showCompareMedia();
            return;
        }
        const t0 = performance.now();
        const ticket = this._renderTicket ?? this._takeRenderTicket(); // a folder switch revokes it (PR #104 review, #2)
        this.zoom.reset('left');
        this.zoom.reset('right');
        this.compareLeftFile = leftFile;
        this.compareRightFile = rightFile;
        this.updateBulkRateButtonsVisibility();
        // Phase 1: revoke/teardown BOTH sides first (cleanupCompareMedia's revokeJxlObjectURLs()
        // clears the shared _jxlObjectURLs set) and only THEN build both sides. Building
        // concurrently is safe because building only ADDS object URLs; if cleanup and build were
        // interleaved per-side (as in the old _swapTournamentSide), side B's cleanup could revoke
        // the object URL side A just assigned, blanking it.
        await Promise.all([this.cleanupCompareMedia('left'), this.cleanupCompareMedia('right')]);
        if (this._renderLost(ticket)) return; // a folder switch since (PR #104 review round 3, #2)
        // cleanupCompareMedia dismissed both zoom popovers. Rebuild the control groups so the
        // zoom button gets a live popover again — this path never ran addMediaOverlayControls,
        // which is why the zoom control vanished after the first pair (G2). Rebuilding the whole
        // group (4 buttons) rather than just the popover also re-derives specialBtn.disabled
        // from the current customSpecialFolder.
        this.addMediaOverlayControls('left');
        this.addMediaOverlayControls('right');
        if (typeof lucide !== 'undefined') {
            const bar = document.getElementById('compareOverlayBar');
            if (bar) lucide.createIcons({ root: bar });
        }
        await Promise.all([
            this._buildTournamentSide('left', leftFile, ticket),
            this._buildTournamentSide('right', rightFile, ticket),
        ]);
        if (this._renderLost(ticket)) return;
        // A side that failed to build has already requested the next pass, which paints the engine's
        // new pair and its info — don't paint this stale pair's info first.
        if (this._tournamentRenderDirty) return;
        this.updateCompareFileInfo(leftFile, rightFile);
        this.updateNavigationInfo();
        this._logSlowPhase('tournament pair render (fast)', t0);
    }

    // Build one side's media element in place, keeping the wrapper. Overlay controls live in
    // #compareOverlayBar's slots, not the wrapper (G2) — showTournamentPairFast rebuilds them
    // itself, between its cleanup and build phases, so this method no longer needs to preserve
    // them. Assumes cleanupCompareMedia(side) has already run for this side (see
    // showTournamentPairFast's phase separation). A file that fails to load or decode goes to
    // _skipFailedTournamentFile, which drops it and requests the engine's next pair; this method
    // never renders (it runs inside a pass of the render owner).
    async _buildTournamentSide(side, file, ticket) {
        const wrapper = side === 'left' ? this.leftMediaWrapper : this.rightMediaWrapper;

        let media;
        const fileUrl = MediaUrl.toMediaUrl(file.path);
        if (file.type.startsWith('image/')) {
            media = document.createElement('img');
            if (this.isJxl(file.path)) {
                try {
                    const decoded = await this.decodeJxl(file.path);
                    if (this._renderLost(ticket)) return;
                    if (!decoded.frames || decoded.frames.length === 0) {
                        throw new Error('JXL decoded with no frames');
                    }
                    media.src = this.jxlFrameToObjectURL(decoded.frames[0]);
                } catch (err) {
                    if (this._renderLost(ticket)) return;
                    window.electronAPI.logError('JXL decode failed: ' + (err && err.message ? err.message : err));
                    // The one tournament failure path; it requests the next pass itself, never awaits it.
                    this._skipFailedTournamentFile(file, { reason: 'decode' });
                    return;
                }
            } else {
                media.src = fileUrl;
            }
            this.setupCompareImageHandlers(media, file, side, { skipErrorHandler: true, ticket });
        } else if (file.type.startsWith('video/')) {
            media = document.createElement('video');
            media.src = fileUrl;
            media.autoplay = true;
            media.loop = true;
            media.muted = false;
            media.controls = true;
            media.volume = parseFloat(this.volumeSlider.value);
            media.preload = 'metadata';
            this.setupCompareVideoHandlers(media, file, side, { skipErrorHandler: true, ticket });
        }
        media.className = 'media-display';
        media.style.display = 'none';
        // Insert as the FIRST child so it sits behind the persistent overlay controls.
        wrapper.insertBefore(media, wrapper.firstChild);
        this._attachTournamentFailureListener(media, side, file);
        if (side === 'left') this.leftMedia = media;
        else this.rightMedia = media;
    }

    // The ONE tournament media-failure path (G3). A missing, undecodable or unloadable file is
    // skipped: dropped from mediaFiles and from the engine as a tracked 'prune' (so undoUserAction
    // stays consistent), with one toast, and the engine's next pair requested. Every failure site
    // calls this — _buildTournamentSide (load error, JXL decode) and showCompareMedia's tournament
    // branches (first pair). It never renders and never awaits the render: callers can be inside a
    // pass of the render owner (see showTournamentPair), and awaiting it there would wait on itself.
    _skipFailedTournamentFile(file, { side = null, media = null, reason = 'load' } = {}) {
        const engine = this.tournament.engine;
        if (!this.isTournamentMode || !engine) return;
        // A late event from an element a later render already tore down: not the file on screen.
        if (media && media !== (side === 'left' ? this.leftMedia : this.rightMedia)) return;
        const inList = this.mediaFiles.some((f) => f.path === file.path);
        if (!inList && !engine.files.includes(file.path)) return; // already skipped
        window.electronAPI.logError?.(`Tournament file skipped (${reason}): ${file.path}`);
        this.showNotification(`Skipping ${file.name} — couldn't be loaded`, 'warning');
        this.removeFileFromList(file.path);
        this.updateFolderInfo();
        // Before the render request, so the next pass renders the engine's new pair instead of
        // falling into the -1 capture net in _renderTournamentPairOnce.
        engine.removeFile(file.path, { trackUndo: true });
        this.tournament._schedulePersist(this.baseFolderPath);
        // As compare's onError does: a failed first pair (showCompareMedia set these) must not leave
        // the controls dead. isLoading is advisory in tournament mode (see handleTournamentUndo).
        this.isLoading = false;
        this.mediaNavigationInProgress = false;
        this.hideLoadingSpinner();
        this.showTournamentPair();
    }

    // Route a tournament media element's load failure to _skipFailedTournamentFile. Registered on the
    // side's tracked listener list, so cleanupCompareMedia removes it with the others — the untracked
    // listener it replaces outlived its element (G3).
    _attachTournamentFailureListener(media, side, file) {
        const listeners = side === 'left' ? this.videoEventListenersLeft : this.videoEventListenersRight;
        const onFailed = () => this._skipFailedTournamentFile(file, { side, media, reason: 'load' });
        listeners.push({ event: 'error', handler: onFailed });
        media.addEventListener('error', onFailed, { once: true });
    }

    async handleTournamentPick(winner, loser) {
        if (!this.isTournamentMode || this.isLoading) return;
        this.signalUserActivity();
        try {
            await this.tournament.handlePairResult(winner, loser);
        } catch (err) {
            window.electronAPI.logError('Tournament pick failed: ' + (err && err.message ? err.message : err));
        }
        await this.showTournamentPair();
    }

    async handleTournamentDraw(outcome) {
        if (!this.isTournamentMode || this.isLoading || !this.tournament.engine) return;
        this.signalUserActivity();
        const pair = this.tournament.engine.getCurrentPair();
        if (!pair) return;
        try {
            await this.tournament.handlePairDraw(pair.left, pair.right, outcome);
            // Confirmation toast lives INSIDE the try: only show "recorded" after the
            // draw actually persisted. A thrown record (e.g. stale pair) must NOT show a
            // false success toast — it falls to the catch, and showTournamentPair below
            // still advances the UI regardless.
            if (this.showRatingConfirmations) {
                this.showNotification(
                    outcome === 'win' ? '🤝 Both advance (tie)' : '👎 Both stay (tie)',
                    outcome === 'win' ? 'success' : 'info'
                );
            }
        } catch (err) {
            window.electronAPI.logError('Tournament draw failed: ' + (err && err.message ? err.message : err));
        }
        await this.showTournamentPair();
    }

    async handleTournamentUndo() {
        if (!this.isTournamentMode || this.isLoading || !this.tournament.engine) return;
        if (this._refuseIfFolderLoadInFlight()) return;
        // engine.history is the single chronological undo stack: picks and tournament-mode
        // special-folder moves interleave in it, and system `prune` entries (the -1 auto-prune in
        // _renderTournamentPairOnce, the load-failure skip in _skipFailedTournamentFile and the
        // pre-summary _pruneUnlistedEngineFiles) are absorbed by undoUserAction so they never cost a press.
        const pending = this.tournament.engine.peekUndoEntry();
        if (!pending) {
            // Also the post-resume case: undo is session-only, so a resumed tournament starts
            // with an empty stack (the version:2 payload is deliberately history-free).
            this.showNotification('Nothing to undo', 'info');
            return;
        }

        if ((pending.kind ?? 'pick') === 'special') {
            // The file was physically moved off disk and dropped from mediaFiles + the feature
            // caches. Restore it FIRST and only then advance the stack, so a failed move leaves
            // engine.history and moveHistory exactly as they were.
            const move = pending.meta;
            // Best-effort mutex across this await: handleTournamentPick/handleTournamentDraw/
            // moveToSpecialFolder all guard on isLoading, so this blocks a concurrent pick/draw/special
            // from landing while the disk restore is in flight. Cleared in finally on every exit path,
            // before showTournamentPair() runs.
            //
            // ADVISORY ONLY — isLoading is not exclusively owned. showTournamentPairFast never sets it,
            // but the setupCompare*Handlers it attaches CLEAR it on bothLoaded (and
            // _skipFailedTournamentFile clears it on a tournament media failure), so a pair render
            // still in flight when undo starts (special-move → immediate Ctrl+A) can drop this flag
            // mid-restore. The identity re-check below, not this flag, is what actually guarantees we
            // reverse the entry we peeked.
            let restoreFailed = false;
            let droppedWedged = false;
            // Where the restore actually put the file (a suffixed name when the original was taken).
            // The entry is re-pointed at it only once the undo proceeds, below the stack check: an
            // interrupted undo must leave the entry as it was (PR #78 close-out A).
            let restoredPath = move.originalPath;
            this.isLoading = true;
            try {
                const moveResult = await window.electronAPI.moveFile({
                    sourcePath: move.newPath,
                    targetFolder: window.electronAPI.path.dirname(move.originalPath),
                    fileName: move.fileName,
                });
                if (!moveResult.success) {
                    throw new Error(moveResult.error);
                }
                restoredPath = moveResult.targetPath || move.originalPath;
            } catch (error) {
                restoreFailed = true;
                console.error('Error undoing tournament special:', error);
                const failures = (this._tournamentRestoreFailures.get(pending) ?? 0) + 1;
                this._tournamentRestoreFailures.set(pending, failures);
                if (failures >= TOURNAMENT_RESTORE_MAX_ATTEMPTS) {
                    droppedWedged = true;
                    // Unlike the first failure (forwarded via showError below, which logs
                    // error.message itself), this permanent-discard path shows the user only
                    // a generic message — so the OS error must be logged explicitly here or
                    // it is lost to console.error alone (not forwarded to the session log).
                    window.electronAPI.logError?.(
                        `Tournament undo restore permanently failed for ${move.fileName}: ${error.message}`
                    );
                } else {
                    this.showError(`Failed to undo move: ${error.message}`);
                }
            } finally {
                this.isLoading = false;
            }
            // The stack must still be exactly where we left it. peekUndoEntry() is non-mutating, so an
            // unchanged stack returns the same object; anything else means a pick/draw/special landed
            // during the await (see the advisory note above). Nothing serializes the tournament
            // handler family — the render itself is single-flight since G3 (showTournamentPair), but
            // the handler guard is still BACKLOG [2026-08-31] item 2 — so isLoading is the only
            // thing in the way, and it is advisory. Reachable, not theoretical. BOTH
            // exits below need the check: the failure path mutates the stack too, and
            // _dropWedgedSpecialEntry's clearHistory() would take the entry that just landed with it.
            const stackMoved = this.tournament.engine.peekUndoEntry() !== pending;
            if (restoreFailed) {
                if (droppedWedged) {
                    if (stackMoved) {
                        // Leave the wedged entry in place. Its failure count lives on
                        // _tournamentRestoreFailures keyed by the entry object itself, so the next
                        // undo that reaches it fails once more and discards it then — nothing leaks.
                        this.showError('Undo interrupted by another action — please try again');
                    } else {
                        this._dropWedgedSpecialEntry(pending, move);
                        this.showError(`Couldn't restore ${move.fileName} — skipping this undo`);
                        // Re-render so #tournamentUndoBtn re-reads peekUndoKind() and can disable.
                        await this.showTournamentPair();
                    }
                }
                // Not wedged yet: the catch above already surfaced the OS error via showError.
                return;
            }
            // Never reverse an entry the user did not ask us to — roll the file back to the special
            // folder so the whole undo is a no-op and the user can simply retry, rather than leaving
            // it on disk but absent from mediaFiles with a stale moveHistory entry. (No rollback is
            // needed on the failure path above: the restore failed, so the file never moved.)
            if (stackMoved) {
                const rollback = await window.electronAPI.moveFile({
                    sourcePath: restoredPath, // from where the restore actually put it
                    targetFolder: window.electronAPI.path.dirname(move.newPath),
                    fileName: window.electronAPI.path.basename(move.newPath), // its name there, not the restored one
                });
                if (!rollback.success) {
                    // Rollback failed: the file sits in the source folder but is not in mediaFiles.
                    // Recoverable by reloading the folder; log it so the state is diagnosable.
                    window.electronAPI.logError?.(
                        `Tournament undo rollback failed for ${move.fileName}: ${rollback.error ?? 'unknown'}`
                    );
                }
                this.showError('Undo interrupted by another action — please try again');
                return;
            }
            // Disk restored — safe to advance. undoUserAction reverses any trailing prunes plus
            // this removal, restoring strategy state (files/winCounts/byes/roundQueue) AND
            // engine.files from the snapshot, so the file re-pairs and reports its real tier.
            this._followRestoredFile(move, { targetPath: restoredPath }); // only now: see above
            this.tournament.engine.undoUserAction();
            this.mediaFiles.push(this._fileFromHistory(move));
            this.restoreFeatureCachesFromHistory(move);
            const moveIdx = this.moveHistory.lastIndexOf(move);
            if (moveIdx !== -1) this.moveHistory.splice(moveIdx, 1);
            if (this.showRatingConfirmations) {
                this.showNotification(`✅ Restored ${move.fileName}`, 'success');
            }
            this.updateFolderInfo();
        } else {
            this.tournament.engine.undoUserAction();
        }

        this.tournament._schedulePersist(this.baseFolderPath);
        await this.showTournamentPair();
    }

    // A `special` undo entry whose disk restore keeps failing can never be reversed — the file is
    // not where the entry says it is. Discard both halves so the stack cannot wedge: the engine
    // entry (dropped, NOT undone) and its moveHistory twin, which handleCancel would otherwise
    // re-attempt from single mode. A moveHistory entry we can no longer honour is not worth keeping.
    //
    // Also clears the REST of the stack (engine.clearHistory()) — dropping the one entry is NOT
    // enough. Every entry still beneath it holds a filesSnapshot captured BEFORE this removal, and
    // undoing one is a 'delta'-kind undo for most picks (SwissStrategy.captureUndo — only a
    // round-boundary pick snapshots) that restores engine.files from that stale snapshot without
    // touching strategy.files at all. That resurrects a phantom: present in engine.files, absent
    // from strategy.files. Pairs are drawn from strategy, so the phantom is never dealt into a
    // pair — the -1 auto-prune that would otherwise clean it up NEVER fires — and it sits
    // over-counted by getTierBreakdown() and persisted by serialize() until the tournament ends.
    // Clearing removes the only path to that state; same O(1) trade reconcileWithFiles already
    // makes on a bulk prune. The caller's showError already reports the failed restore, so this
    // only adds a toast when the clear actually cost the user something.
    _dropWedgedSpecialEntry(entry, move) {
        this.tournament.engine?.dropEntry(entry);
        const droppedUndo = this.tournament.engine?.clearHistory() ?? 0;
        if (droppedUndo > 0) {
            this.showNotification('Tournament undo history cleared', 'info');
        }
        const moveIdx = this.moveHistory.lastIndexOf(move);
        if (moveIdx !== -1) this.moveHistory.splice(moveIdx, 1);
    }

    async handleTournamentSpecial(side) {
        if (!this.isTournamentMode || !this.tournament.engine) return;
        // moveToSpecialFolder handles engine sync + showTournamentPair when isTournamentMode (see Navigate branch)
        await this.moveToSpecialFolder(side);
    }

    showTournamentSummaryModal() {
        const modal = document.getElementById('tournamentSummaryModal');
        const body = document.getElementById('tournamentSummaryBody');
        const applyBtn = document.getElementById('tournamentSummaryApply');
        const discardBtn = document.getElementById('tournamentSummaryDiscard');
        const undoBtn = document.getElementById('tournamentSummaryUndo');

        const bd = this.tournament.engine.getTierBreakdown();
        const maxCount = Math.max(...Object.values(bd), 1);
        const R = this.tournament.engine.strategy.options.rounds;

        // Built from DOM nodes, never parsed as HTML: on a resumed tournament `rounds` comes from
        // the folder's untrusted .tournament_state.json (see showTournamentContinuePrompt).
        const rows = [];
        for (let i = R; i >= 0; i--) {
            const count = bd[i] ?? 0;
            const pct = Math.round((count / maxCount) * 100);
            const row = document.createElement('div');
            row.className = 'tier-row';
            const tierLabel = document.createElement('span');
            tierLabel.textContent = `Tier-${i}`;
            const bar = document.createElement('div');
            bar.className = 'tier-bar';
            const fill = document.createElement('div');
            fill.className = 'tier-bar-fill';
            fill.style.width = `${pct}%`;
            bar.append(fill);
            const countLabel = document.createElement('span');
            countLabel.textContent = `${count} files`;
            row.append(tierLabel, bar, countLabel);
            rows.push(row);
        }
        const destination = document.createElement('p');
        destination.style.cssText = 'font-size:12px;margin-top:12px;color:#888';
        destination.textContent = `→ Files will move into _Tier-{0..${R}}/ inside ${this.baseFolderPath}`;
        body.replaceChildren(...rows, destination);

        const cleanup = () => {
            modal.style.display = 'none';
            applyBtn.onclick = null;
            discardBtn.onclick = null;
            if (undoBtn) undoBtn.onclick = null;
        };

        if (undoBtn) {
            // Enable only if there's a user action to undo (a prune-only stack is not one).
            undoBtn.disabled = this.tournament.engine?.peekUndoKind() == null;
            undoBtn.onclick = async () => {
                cleanup();
                await this.handleTournamentUndo();
            };
        }

        // Apply and Discard refuse at the start while a file action holds the guard (G2 final review F1):
        // the modal stays and nothing irreversible runs.
        applyBtn.onclick = async () => {
            if (this._refuseIfFileOpInFlight()) {
                return;
            }
            const result = await this.tournament.handleApply();
            cleanup();
            if (result.success) {
                this.showNotification(`Moved ${result.moved} files into tier folders`, 'success');
                this.exitTournamentMode();
                // Reload first so mediaFiles + UI reflect the now-empty top-level folder,
                // then switchMode (no media to show → drop zone already visible).
                if (this.baseFolderPath) await this.loadFolder(this.baseFolderPath);
                await this.switchMode('single');
            } else {
                this.showNotification(
                    `Apply failed: ${result.failed?.length ?? 0} files (${result.error ?? 'unknown'})`,
                    'error'
                );
            }
        };

        discardBtn.onclick = async () => {
            if (this._refuseIfFileOpInFlight()) {
                return;
            }
            await this.tournament.handleDiscard();
            cleanup();
            this.exitTournamentMode();
            await this.switchMode('single');
            this.showNotification('Tournament results discarded', 'info');
        };

        modal.style.display = 'flex';
    }

    // Shared UI setup for entering a resumed tournament.
    async _enterResumedTournamentUI() {
        this.isTournamentMode = true;
        this.mediaContainer.classList.add('tournament-mode');
        this.setSortControlsVisible(false);
        document.getElementById('tournamentOverlay').style.display = 'block';
        this.tournamentChrome?.forEach((c) => c.show());
        this._setModeHighlight('tournament');
        // Defensive reconciliation: guarantees every engine pair resolves to a present index.
        // The disk-resume path already reconciled in handleResumeReconciled; this ALSO covers
        // the live-engine fast-path (enterTournamentMode ~4149, which skips reconciliation) and
        // is idempotent on the disk path. Root fix for "cannot enter after add-media + AI sort".
        this.tournament.reconcileWithFiles(this.mediaFiles.map((f) => f.path));
        await this.showTournamentPair();
    }

    // Compare mode methods
    async toggleViewMode() {
        // Hide prediction badges before switching modes
        this.hidePredictionBadges();

        this.zoom.hideAllPopovers();

        // Clean up media from previous mode before switching
        if (this.isCompareMode) {
            // Switching FROM compare TO single - clean up compare media
            if (this.leftMedia) {
                await this.cleanupCompareMedia('left');
            }
            if (this.rightMedia) {
                await this.cleanupCompareMedia('right');
            }
            if (this.leftMediaWrapper) {
                this.fullscreen.cleanup(this.leftMediaWrapper);
                this.leftMediaWrapper.remove();
                this.leftMediaWrapper = null;
            }
            if (this.rightMediaWrapper) {
                this.fullscreen.cleanup(this.rightMediaWrapper);
                this.rightMediaWrapper.remove();
                this.rightMediaWrapper = null;
            }
        } else {
            // Switching FROM single TO compare - clean up single media
            if (this.currentMedia) {
                this.cleanupCurrentMedia();
            }
        }

        this.isCompareMode = !this.isCompareMode;

        if (this.isCompareMode) {
            this.viewModeLabel.textContent = 'Compare';
            this.controls.style.display = 'none';
            this.compareControls.style.display = 'none'; // Hide old bottom controls (now using overlay controls)
            this.mediaContainer.classList.add('compare-mode');
            // Hide custom video controls in compare mode (videos will have native browser controls)
            this.videoControls.style.display = 'none';
            // Hide main file info panel and toggle button in compare mode
            this.hideFileInfo();
            if (this.infoToggleBtn) {
                this.infoToggleBtn.style.display = 'none';
            }
        } else {
            this.switchToSingleModeUI();
        }

        // Small delay to ensure cleanup is complete
        await new Promise((resolve) => setTimeout(resolve, 100));

        // Reload media in new mode
        if (this.mediaFiles.length > 0) {
            this.currentIndex = 0;
            this.showMedia();
        }
    }

    async _tournamentPickFromSide(winnerSide) {
        const pair = this.tournament.engine?.getCurrentPair();
        if (!pair) return;
        const winner = winnerSide === 'left' ? pair.left : pair.right;
        const loser = winnerSide === 'left' ? pair.right : pair.left;
        await this.handleTournamentPick(winner, loser);
    }

    async handleLeftLike() {
        if (this.mediaFiles.length < 2 || this.isLoading || this.mediaNavigationInProgress) return;
        this.signalUserActivity();
        if (this.isTournamentMode) return this._tournamentPickFromSide('left');
        // Left is liked, right is disliked
        await this.moveComparePair('left', 'like', 'dislike');
    }

    async handleLeftDislike() {
        if (this.mediaFiles.length < 2 || this.isLoading || this.mediaNavigationInProgress) return;
        this.signalUserActivity();
        if (this.isTournamentMode) return this._tournamentPickFromSide('right');
        // Left is disliked, right is liked
        await this.moveComparePair('left', 'dislike', 'like');
    }

    async handleRightLike() {
        if (this.mediaFiles.length < 2 || this.isLoading || this.mediaNavigationInProgress) return;
        this.signalUserActivity();
        if (this.isTournamentMode) return this._tournamentPickFromSide('right');
        // Right is liked, left is disliked
        await this.moveComparePair('right', 'like', 'dislike');
    }

    async handleRightDislike() {
        if (this.mediaFiles.length < 2 || this.isLoading || this.mediaNavigationInProgress) return;
        this.signalUserActivity();
        if (this.isTournamentMode) return this._tournamentPickFromSide('left');
        // Right is disliked, left is liked
        await this.moveComparePair('right', 'dislike', 'like');
    }

    async moveComparePair(primarySide, primaryAction, secondaryAction) {
        // _fileOpInFlight (G1 spec F5): a quick Q-then-E ran two pair moves on the same compare
        // files — both moved, then each call's secondary failed with ENOENT before
        // removeFileFromList, leaving both as phantoms in mediaFiles with orphan history entries.
        // Checked here rather than in the handlers, whose tournament branch must stay unguarded.
        if (this.isLoading || this._fileOpInFlight || this._folderLoadInFlight || this._tournamentPromptOpen()) return;
        if (!this.areFoldersConfigured()) {
            this.showNotification('Configure like/dislike folders in Settings (F1)', 'error');
            return;
        }
        // Before the pane cleanup below (G1 re-pick, review C1). A pair move uses both folders.
        if (this._refuseIfNeedsRegrant([primaryAction, secondaryAction], 'move')) return;

        this._fileOpInFlight = true;
        try {
            // Use stored file references (set by showCompareMedia)
            const leftFile = this.compareLeftFile;
            const rightFile = this.compareRightFile;

            if (!leftFile || !rightFile) return;

            // Find indices for removal
            const leftFileIndex = this.mediaFiles.findIndex((f) => f.path === leftFile.path);
            const rightFileIndex = this.mediaFiles.findIndex((f) => f.path === rightFile.path);

            if (leftFileIndex === -1 || rightFileIndex === -1) {
                console.error('Could not find files in mediaFiles array');
                return;
            }

            // Get cached ML features, with fallback extraction from displayed media
            let leftFeatures = null;
            let rightFeatures = null;
            if (this.isMlEnabled && this.mlWorker) {
                leftFeatures = this.featureCache.get(leftFile.path);
                rightFeatures = this.featureCache.get(rightFile.path);
                // The visit the move started in, taken before the awaits (as moveCurrentFile's, close-out cut 8).
                const visit = this.featureCacheStore.visit;

                // Fallback: extract from displayed media if not cached (must happen before cleanup)
                if (!leftFeatures && this.leftMedia) {
                    try {
                        console.log('[ML Debug] Fallback extraction for left:', leftFile.name);
                        leftFeatures = await this.extractFeaturesFromMediaElement(this.leftMedia);
                        if (leftFeatures) {
                            this.featureCacheStore.putFeature(visit, leftFile.path, leftFeatures);
                            console.log('[ML Debug] Left features extracted successfully');
                        }
                    } catch (err) {
                        console.warn('[ML Debug] Could not extract left features:', err);
                    }
                }
                if (!rightFeatures && this.rightMedia) {
                    try {
                        console.log('[ML Debug] Fallback extraction for right:', rightFile.name);
                        rightFeatures = await this.extractFeaturesFromMediaElement(this.rightMedia);
                        if (rightFeatures) {
                            this.featureCacheStore.putFeature(visit, rightFile.path, rightFeatures);
                            console.log('[ML Debug] Right features extracted successfully');
                        }
                    } catch (err) {
                        console.warn('[ML Debug] Could not extract right features:', err);
                    }
                }

                // Use combined features (64-dim basic + 512-dim CLIP) for ML pipeline
                const leftCombined = this.getCombinedFeatures(leftFile.path);
                leftFeatures = leftCombined || (leftFeatures ? Array.from(leftFeatures) : null);
                const rightCombined = this.getCombinedFeatures(rightFile.path);
                rightFeatures = rightCombined || (rightFeatures ? Array.from(rightFeatures) : null);

                // Debug: log feature status
                console.log(
                    '[ML Debug] Rating pair - Left features:',
                    leftFeatures ? 'YES' : 'NO',
                    '| Right features:',
                    rightFeatures ? 'YES' : 'NO'
                );
            }

            try {
                const primaryFile = primarySide === 'left' ? leftFile : rightFile;
                const primaryFolderPath = primaryAction === 'like' ? this.customLikeFolder : this.customDislikeFolder;
                const primaryFolderName = window.electronAPI.path.basename(primaryFolderPath);
                const secondaryFile = primarySide === 'left' ? rightFile : leftFile;
                const secondaryFolderPath =
                    secondaryAction === 'like' ? this.customLikeFolder : this.customDislikeFolder;
                const secondaryFolderName = window.electronAPI.path.basename(secondaryFolderPath);

                // BOTH folders are checked (and created) before either file moves and before the
                // panes are torn down (deep review #7). A refusal used to read as "missing": the
                // primary file had already moved when the secondary create was refused, leaving a
                // phantom entry with an orphan history entry.
                const primaryExists = await window.electronAPI.checkFolderExists(primaryFolderPath);
                const secondaryExists = await window.electronAPI.checkFolderExists(secondaryFolderPath);
                if (primaryExists === null || secondaryExists === null) {
                    this._refuseUngrantedFolder(primaryExists === null ? primaryAction : secondaryAction);
                    return;
                }
                if (!primaryExists) {
                    const shouldCreate = await this.showFolderCreationDialog(primaryFolderPath);
                    if (!shouldCreate) return;
                    const createResult = await window.electronAPI.createFolder(primaryFolderPath);
                    if (!createResult.success) {
                        throw new Error(createResult.error);
                    }
                }
                if (!secondaryExists && secondaryFolderPath !== primaryFolderPath) {
                    const createResult = await window.electronAPI.createFolder(secondaryFolderPath);
                    if (!createResult.success) {
                        throw new Error(createResult.error);
                    }
                }

                // Cleanup both media in parallel before moving
                const cleanupPromises = [];
                if (this.leftMedia) {
                    cleanupPromises.push(this.cleanupCompareMedia('left'));
                }
                if (this.rightMedia) {
                    cleanupPromises.push(this.cleanupCompareMedia('right'));
                }
                await Promise.all(cleanupPromises);
                await new Promise((resolve) => setTimeout(resolve, 50));

                // Move primary file (the one being rated)
                const primaryMoveResult = await window.electronAPI.moveFile({
                    sourcePath: primaryFile.path,
                    targetFolder: primaryFolderPath,
                    fileName: primaryFile.name,
                });

                if (!primaryMoveResult.success) {
                    throw new Error(primaryMoveResult.error);
                }

                // Store primary move in history (mlFeatures feeds restoreFeatureCachesFromHistory's
                // cache restoration on undo)
                const primaryFeatures = primarySide === 'left' ? leftFeatures : rightFeatures;
                const primaryEntry = {
                    fileName: primaryFile.name,
                    originalPath: primaryFile.path,
                    newPath: primaryMoveResult.targetPath,
                    fileSize: primaryFile.size,
                    fileMtimeMs: primaryFile.mtimeMs,
                    fileType: primaryFile.type,
                    actionType: primaryAction,
                    mlFeatures: primaryFeatures ? Array.from(primaryFeatures) : null,
                    compareMode: true,
                    compareSide: primarySide, // where each file was, for the undo (G2, CompareQueue.planPairUndo)
                    listIndex: primarySide === 'left' ? leftFileIndex : rightFileIndex,
                    orderGeneration: this._orderGeneration,
                    prevPairIndex: this.mlComparePairIndex,
                    ...this._captureUndoFields(primaryFile),
                };
                this.moveHistory.push(primaryEntry);

                // Move secondary file (the other one); its folder was checked above
                const secondaryMoveResult = await window.electronAPI.moveFile({
                    sourcePath: secondaryFile.path,
                    targetFolder: secondaryFolderPath,
                    fileName: secondaryFile.name,
                });

                if (!secondaryMoveResult.success) {
                    // The first file moved: its undo puts it back once (PR #104 review round 2, #3).
                    this.removeFileFromList(primaryFile.path, { dropLabel: true });
                    throw new Error(secondaryMoveResult.error);
                }

                // Store secondary move in history (mlFeatures feeds restoreFeatureCachesFromHistory's
                // cache restoration on undo)
                const secondaryFeatures = primarySide === 'left' ? rightFeatures : leftFeatures;
                const secondaryEntry = {
                    fileName: secondaryFile.name,
                    originalPath: secondaryFile.path,
                    newPath: secondaryMoveResult.targetPath,
                    fileSize: secondaryFile.size,
                    fileMtimeMs: secondaryFile.mtimeMs,
                    fileType: secondaryFile.type,
                    actionType: secondaryAction,
                    mlFeatures: secondaryFeatures ? Array.from(secondaryFeatures) : null,
                    compareMode: true,
                    compareSide: primarySide === 'left' ? 'right' : 'left',
                    listIndex: primarySide === 'left' ? rightFileIndex : leftFileIndex,
                    pairOf: primaryEntry, // the pair's tag: only this entry has one (CompareQueue.isPairOnTop)
                    ...this._captureUndoFields(secondaryFile),
                };
                this.moveHistory.push(secondaryEntry);

                // Show notifications (if enabled)
                if (this.showRatingConfirmations) {
                    const primaryFileName =
                        primaryFile.name.length > 20 ? primaryFile.name.substring(0, 20) + '...' : primaryFile.name;
                    const secondaryFileName =
                        secondaryFile.name.length > 20
                            ? secondaryFile.name.substring(0, 20) + '...'
                            : secondaryFile.name;

                    this.showNotification(
                        `${primaryAction === 'like' ? '👍' : '👎'} ${primaryFileName} → ${primaryFolderName}`,
                        primaryAction === 'like' ? 'success' : 'dislike'
                    );
                    this.showNotification(
                        `${secondaryAction === 'like' ? '👍' : '👎'} ${secondaryFileName} → ${secondaryFolderName}`,
                        secondaryAction === 'like' ? 'success' : 'dislike'
                    );
                }

                // Remove both files from current view and clean up caches. The pair's index first: removeFileFromList
                // clamps the cursor, which hides whether a file is left after the pair (PR #102 review #2).
                const pairIndex = this.currentIndex;
                this.removeFileFromList(leftFile.path, { dropLabel: true });
                this.removeFileFromList(rightFile.path, { dropLabel: true });

                // Clear stored file references
                this.compareLeftFile = null;
                this.compareRightFile = null;

                // Reset ML pair index to show new highest vs lowest
                this.mlComparePairIndex = 0;

                // TASK-022: Clean switch to single mode when <2 files remain
                if (this.mediaFiles.length < 2) {
                    // Reset state flags
                    this.isLoading = false;
                    this.mediaNavigationInProgress = false;
                    this.hideLoadingSpinner();

                    // switchToSingleModeUI() tears down the stale compare wrappers.
                    this.switchToSingleModeUI();
                    this.updateFolderInfo();

                    if (this.mediaFiles.length === 1) {
                        this.showNotification('Last pair rated — switched to single view', 'info');
                        this.currentIndex = 0;
                        await this.showMedia();
                    } else {
                        this.showNotification('All files rated — press Ctrl+Z to undo', 'info');
                        this.showEmptyStateWithUndo();
                    }
                    return;
                }

                // The next two files slide in; an odd list's last file pairs with the one before it; then the wrap
                this.currentIndex = CompareQueue.cursorAfterPairRemoval(pairIndex, this.mediaFiles.length);

                this.updateFolderInfo();

                await this.showMedia();
            } catch (error) {
                console.error('Error moving compare files:', error);
                this.showError(`Failed to move files: ${error.message}`);
            }
        } finally {
            this._fileOpInFlight = false;
        }
    }

    async cleanupCompareMedia(side) {
        const media = side === 'left' ? this.leftMedia : this.rightMedia;
        const listeners = side === 'left' ? this.videoEventListenersLeft : this.videoEventListenersRight;

        if (!media) return;

        // Clean up zoom popover and its document-level listeners (AbortController)
        this.zoom.removePopover(side);

        this.isBeingCleaned = true;

        // Remove event listeners
        listeners.forEach(({ event, handler }) => {
            media.removeEventListener(event, handler);
        });

        if (side === 'left') {
            this.videoEventListenersLeft = [];
        } else {
            this.videoEventListenersRight = [];
        }

        if (media.tagName === 'VIDEO') {
            media.pause();
            media.currentTime = 0;
            media.removeAttribute('src');
            media.load();
            await new Promise((resolve) => setTimeout(resolve, 100));
        }

        if (media.parentNode) {
            media.remove();
        }

        if (side === 'left') {
            this.leftMedia = null;
        } else {
            this.rightMedia = null;
        }

        this.isBeingCleaned = false;

        // Release any object URLs created for decoded JXL frames
        this.revokeJxlObjectURLs();
    }

    // Visual Similarity Sorting Functions

    // G2 spec § 6: a similarity run is stale once a newer run or a folder load took its place (the gen moved),
    // or the folder it started in is no longer open. Reopening the same folder bumps the gen too.
    _isStaleSimilarityRun(run) {
        return run.gen !== this._similarityRunGen || run.folder !== this.baseFolderPath;
    }

    // Called after every await in the run. The message is for the log only: the run's catch classifies the
    // ending by state (stale, then aborted, else failed), never by this text.
    _assertSimilarityRunLive(run) {
        if (this._isStaleSimilarityRun(run) || run.controller.signal.aborted) {
            throw new Error('Sorting cancelled by user');
        }
    }

    // Makes any similarity run, and any Show whose apply is in flight, stale (the gen moves), and dismisses a pending
    // "Show" offer. A run still computing is also aborted, so its worker stops, and its progress card is cleared
    // here: the stale run's own ending touches nothing. Callers, and why the bump is safe at each:
    // - loadFolder and _switchToFolderNow: the folder being left owns the run and the offer.
    // - _restoreOriginalOrder (the similarity Restore Order and the AI sort's toggle-off), and the AI sort's start
    //   (handleSortByPrediction): each changes the order on screen, so an order computed for the old one must not
    //   commit over it (F2).
    // - restoreOriginalOrderForTournament: Tournament entry, and again at the modal's Start or Continue (PR #85 review
    //   #7). isTournamentMode is set only at Start, after the config modal, so the apply's tournament check alone
    //   would let Show commit behind the modal (F2).
    // None of the last four is reachable while a run computes (each refuses while isComputingHashes), so for them
    // this only bumps the gen and dismisses the offer.
    _invalidateSimilarityRun() {
        this._bumpSimilarityRunGen();
        this._dismissSimilarityOffer();
        if (this.isComputingHashes) {
            this.sortAbortController?.abort();
            this.clearProgressNotification();
        }
    }

    // Every move of the similarity gen comes here: a new run, the parity check and _invalidateSimilarityRun. It aborts
    // the old gen's signal, which every placement started under it hashes with (PR #87 review #10): a Show that went
    // stale stops reading the old folder's files at once, not at its next result.
    _bumpSimilarityRunGen() {
        this._similarityGenAbort.abort();
        this._similarityGenAbort = new AbortController();
        return ++this._similarityRunGen;
    }

    async handleSortBySimilarity(forceResort = false) {
        // Sorting is disabled in tournament mode (strict/deterministic) — exit first to sort.
        if (this.isTournamentMode) return;
        // Mutual exclusion with the prediction sort — both share this.sortAbortController;
        // starting one mid-run would clobber the other's controller and defeat its Cancel.
        if (this.isPredictionSorting) {
            this.showNotification('⏳ Prediction sort in progress', 'info');
            return;
        }
        // If currently computing, cancel the operation. The press only aborts (G2 spec A3): the run's own
        // ending says "❌ Sorting cancelled" once it has unwound and saved what it hashed. A press the abort cannot
        // act on says so instead of vanishing (PR #85 review #8): a run already aborted (or made stale) is still
        // unwinding, and a run past its commit renders and saves an order that a Cancel no longer undoes.
        if (this.isComputingHashes && this.sortAbortController) {
            if (this.sortAbortController.signal.aborted || this._similarityRunCommitted) {
                this.showNotification('Wait for the sort to finish', 'info');
                return;
            }
            this.sortAbortController.abort();
            return;
        }

        if (this.isComputingHashes) {
            this.showNotification('⏳ Hash computation already in progress', 'info');
            return;
        }

        // A file action (G1 guard) is moving files: a reorder now would leave the screen and the cursor on
        // different files when it finishes (G2 review). Below the Cancel branch above, which stays live.
        if (this._refuseIfFileOpInFlight()) {
            return;
        }

        if (this.mediaFiles.length < 2) {
            this.showNotification('Need at least 2 media files to sort', 'error');
            return;
        }

        // Parity mode (spec § 9.1): this press is the diagnostic, not a sort. It always asks first (B5).
        if (this.hashParityMode) {
            await this._runHashParity();
            return;
        }

        // Warn about large datasets (skipped when already sorted, including force re-sort)
        if (this.mediaFiles.length > 1000 && !this.isSortedBySimilarity) {
            const cacheFile = `${this.baseFolderPath}\\.hash_cache.json`;
            const confirmed = confirm(
                `Sorting ${this.mediaFiles.length} files may take several minutes.\n\n` +
                    `Hashing runs in the background, so you can keep using the app while it works.\n\n` +
                    `Hash data will be cached at:\n${cacheFile}\n\n` +
                    `Continue?`
            );
            if (!confirmed) {
                return;
            }
        }

        // Toggle sorting (skip restore when force re-sorting)
        if (this.isSortedBySimilarity && !forceResort) {
            // The press passed every refusal so far: Restore Order (spec § 7), the protocol the AI toggle-off shares.
            await this._restoreOriginalOrder('similarity');
            return;
        }

        // The press passed every refusal and the confirm: a new run replaces a pending "Show" offer (G2 PR 1), and
        // its gen bump below makes a Show whose apply is in flight stale. A press refused above keeps the offer
        // (Restore Order is the exception: it dismisses the offer before its render wait, then may refuse).
        this._dismissSimilarityOffer();

        // G2 spec § 6: everything the run works from is captured once, here, at the press. The run hashes and
        // sorts its snapshot, never the live list, and after every await it checks that it is still live: a
        // newer run or a folder load makes it stale (it then writes nothing at all), a Cancel aborts it.
        const savedK = localStorage.getItem('sortKValue');
        const run = {
            gen: this._bumpSimilarityRunGen(),
            folder: this.baseFolderPath,
            controller: new AbortController(),
            algorithm: this.sortAlgorithm,
            kValue: savedK ? parseInt(savedK, 10) : 500,
            startIndex: this.currentIndex,
            startPath: this.mediaFiles[this.currentIndex]?.path ?? null,
            snapshot: [...this.mediaFiles],
            mark: SimilaritySort.takeUserMark(this),
            hashSaveWarned: false,
        };
        // One perf line per run (spec A2). Milliseconds accumulate per phase; a phase that never ran stays null
        // and is left out of the line. The outcome: `done` (an order was applied), `offered` (it waits behind
        // Show), `declined` (nothing applied or offered: every file moved away, or the apply declined), `cancelled`,
        // `failed` or `stale`.
        const perf = { label: 'Similarity sort', start: performance.now(), outcome: null, files: run.snapshot.length };
        const phaseMs = { load: null, extract: null, hash: null, save: null, sort: null, apply: null };
        const addPhase = (phase, t0) => {
            phaseMs[phase] = (phaseMs[phase] ?? 0) + (performance.now() - t0);
        };
        let newHashes = 0;
        let skipped = 0;
        let newSinceSave = 0; // hashes computed since the last hash-cache save
        let lastSaveAt = Date.now();
        // The hash note's pool counts (G2 PR 2), for the hash phase's pool and a placement's alike (PR #87 review #11):
        // a new hash came from a worker or from the main-thread route (fallback). poolSize stays 0 when nothing
        // needed a hash, so no pool was made. hashSavesMs: the saves made while hashing, timed into 'save', not 'hash'.
        const hashStats = HashPool.newHashStats();
        let hashSavesMs = 0;
        // Every hash-cache save of the run goes through here. A failed write warns once per run (PR #85 #18): a
        // read-only folder fails every periodic save, and saveHashCache itself only returns false. A run gone stale
        // during the save shows nothing (spec § 6.4).
        const saveHashes = async () => {
            const saved = await this.saveHashCache(run.folder);
            if (saved === false && !run.hashSaveWarned && !this._isStaleSimilarityRun(run)) {
                run.hashSaveWarned = true;
                this.showNotification('⚠️ Failed to save hash cache', 'warning');
            }
        };
        // Each hash a pool of this run stored, in the hash phase or in a placement: counted, and saved as it goes (spec
        // § 6.3), so a long run that is cancelled, fails or is closed keeps what it hashed. A placement's hashes were
        // kept only by the saves after its apply, so a Cancel during one lost them (PR #87 review #11).
        const onHashResult = async (r) => {
            if (r.hash === null) {
                skipped++;
                return;
            }
            newHashes++;
            newSinceSave++;
            if (SimilaritySort.isHashSaveDue({ newSinceSave, lastSaveAt, now: Date.now() })) {
                // Reset first: a Cancel during this save must not make the catch save the same hashes again.
                newSinceSave = 0;
                lastSaveAt = Date.now();
                const saveStart = performance.now();
                await saveHashes();
                addPhase('save', saveStart);
                hashSavesMs += performance.now() - saveStart;
                this._assertSimilarityRunLive(run);
            }
        };
        // The run's one way to apply an order (a cache hit, a computed one). Its placement hashes through this run's
        // hooks, and the hashing is timed as the hash phase's, not the apply's.
        const applyOrder = async (entry) => {
            const applyStart = performance.now();
            const hashMsBefore = hashStats.ms;
            const result = await this._applySimilarityOrder(entry, run.controller.signal, run.mark, {
                stats: hashStats,
                onResult: onHashResult,
            });
            addPhase('apply', applyStart);
            phaseMs.apply -= hashStats.ms - hashMsBefore;
            return result;
        };
        // Past a commit, a Cancel press has nothing left to undo, so only staleness ends the run there. The catch
        // classifies by state, stale first.
        const endIfStale = () => {
            if (this._isStaleSimilarityRun(run)) {
                throw new Error('Sorting cancelled by user');
            }
        };
        // Every file was moved away during the run (F1, Review Focus #1): there is nothing to apply or offer, and
        // nothing went wrong. The run keeps what it hashed, as Cancel does, clears its card and says nothing.
        const endQuietly = async () => {
            if (newSinceSave > 0) {
                const saveStart = performance.now();
                await saveHashes();
                addPhase('save', saveStart);
                newSinceSave = 0;
                endIfStale();
            }
            this.clearProgressNotification();
            perf.outcome = 'declined';
        };
        // The apply declined 'busy' (a guard is held, or the render did not settle within the cap) or 'acted' (the
        // user acted since the press): the order waits on "Show". Its placement may have hashed files added since the
        // order was saved: kept now (PR #85 review #6), or every later Sort hashes them again. The order is not
        // committed, so the sort cache is not saved here.
        const offerAfterDecline = async (entry, stats) => {
            if (stats?.added > 0) {
                newSinceSave = 0; // reset first, as at every save: a Cancel during it must not save again
                const saveStart = performance.now();
                await saveHashes();
                addPhase('save', saveStart);
                this._assertSimilarityRunLive(run);
            }
            this._offerSimilarityOrder(entry);
            perf.outcome = 'offered';
        };
        // Set once an order was committed. The run renders it after its finally (M6), once its flags are released
        // and its button reads "Restore Order", so a click on that label is never swallowed by isComputingHashes.
        // A cache hit with new files renders before its saves instead, and clears it (R-F6).
        let renderPending = false;

        try {
            this._beginSimilarityRunState(run);

            const algorithmNames = {
                vptree: 'VP-Tree (fastest)',
                mst: 'MST (best quality)',
                simple: 'Simple (limited)',
                clip: 'CLIP (semantic)',
            };
            const algorithmName = algorithmNames[run.algorithm] || run.algorithm;

            // Force re-sort: delete cached order and skip cache lookup
            if (forceResort) {
                this.showNotification('🔄 Force re-sorting, ignoring cache...', 'info');
                const t0 = performance.now();
                await this.deleteSortCache(run.algorithm, run.folder);
                addPhase('save', t0);
                this._assertSimilarityRunLive(run);
            }

            // Check for cached sort order first (bypassed when force re-sorting)
            let cachedSortData = null;
            if (!forceResort) {
                const t0 = performance.now();
                cachedSortData = await this.loadSortCache(run.algorithm, run.folder);
                addPhase('load', t0);
                this._assertSimilarityRunLive(run);
            }
            if (cachedSortData && cachedSortData.sortedPaths.length > 0) {
                this.updateSortProgress({ phase: 'Loading cached sort order…' });

                // Load hash cache for inserting new files
                const loadStart = performance.now();
                await this.loadHashCache(run.folder);
                addPhase('load', loadStart);
                this._assertSimilarityRunLive(run);

                // A cache hit applies directly (spec my call 3), through the one apply function, unless the user
                // acted since the press: the apply checks the run's mark at its commit (PR #85 review #3), since a
                // far-behind cache's placement hashes every new file (in its hash pool) while navigation stays
                // live. The captured algorithm is passed explicitly so it threads through to the placement even if
                // the cached entry was written before the algorithm field existed (older caches).
                const restoredLine = `✅ Restored cached ${algorithmName} order`;
                const cachedAgo =
                    typeof cachedSortData.timestamp === 'number'
                        ? ` — cached ${this.formatTimeAgo(cachedSortData.timestamp)}`
                        : '';
                const entry = {
                    ...cachedSortData,
                    algorithm: run.algorithm,
                    gen: run.gen,
                    folder: run.folder,
                    doneMessage: `${restoredLine}${cachedAgo}`,
                };
                const result = await applyOrder(entry);

                if (result.applied) {
                    renderPending = true; // first: whatever follows, a committed order gets its render
                    this._similarityRunCommitted = true; // a Sort press can no longer cancel (#8)
                    const { stats, committedPaths } = result;
                    endIfStale();
                    // Save the hashes and the order the placement added to, from the committed order
                    if (stats.added > 0) {
                        // Rendered now, before the two saves (R-F6): they await, and the screen would otherwise
                        // show the old file while the cursor points at the new order's first file, so a rating
                        // key pressed meanwhile would move a file the user has not seen. Not again after the
                        // finally.
                        renderPending = false;
                        try {
                            await this.showMedia();
                        } catch (mediaError) {
                            console.error('Error showing media after sort:', mediaError);
                            // Don't undo the sort - media loading is separate concern. A folder switch during
                            // the render made it throw: no warning in the new folder (spec § 6.4, #13).
                            if (!this._isStaleSimilarityRun(run)) {
                                this.showNotification('⚠️ Sorted successfully but failed to load media', 'warning');
                            }
                        }
                        endIfStale();
                        newSinceSave = 0; // reset first, as at every save: a throw after it must not save again
                        const saveStart = performance.now();
                        await saveHashes();
                        endIfStale();
                        await this.saveSortCache(run.algorithm, committedPaths, committedPaths[0] ?? null, run.folder);
                        addPhase('save', saveStart);
                        endIfStale();
                    }

                    // Show success notification with cache stats
                    const details = [];
                    if (stats.cached > 0) details.push(`${stats.cached} cached`);
                    if (stats.added > 0) details.push(`${stats.added} new`);
                    if (stats.removed > 0) details.push(`${stats.removed} removed`);
                    const detailText = details.length > 0 ? ` (${details.join(', ')})` : '';
                    this.showNotification(`${restoredLine}${detailText}${cachedAgo}`, 'success');
                    perf.outcome = 'done';
                } else if (result.reason === 'busy' || result.reason === 'acted') {
                    // A file action or a folder load holds its guard, the render did not settle, or the user acted
                    // since the press: the order waits on "Show" instead.
                    await offerAfterDecline(entry, result.stats);
                } else if (result.reason === 'stale') {
                    throw new Error('Sorting cancelled by user'); // the catch classifies it as stale, by state
                } else {
                    // An emptied list: nothing written. 'tournament' is not expected while this run computes:
                    // isTournamentMode is set only by the Tournament modal's Start or Continue, which refuse while a
                    // sort runs (PR #85 review #7). It still ends the run with nothing written.
                    perf.outcome = 'declined';
                }
                // After the apply, never before: its placement re-creates the card.
                this.clearProgressNotification();
            } else {
                // No cache - perform full sorting
                let sortedPaths;
                let sortedCount;

                if (run.algorithm === 'clip') {
                    // CLIP semantic sorting — uses clipCache, no hash computation
                    if (!this.enableClipFeatures) {
                        throw new Error('CLIP features are disabled. Enable in Settings (F1) to use semantic sorting.');
                    }

                    // Lazy extraction (Group P3): vectors are no longer pre-warmed on folder open.
                    // If any current file lacks an in-memory CLIP vector, extract now and wait —
                    // kickoff loads the cache + model and runs extraction to completion, reporting on
                    // the background-extraction progress, not on this run's card. It takes the run's
                    // signal (R-F3b): a Cancel, or a folder load's abort of a stale run, stops the cache
                    // load, starts nothing after it, and cancels a running extraction, so the run ends at
                    // once. A cold-start model download cannot be interrupted; an abort during it takes
                    // effect when it resolves. Gated so a repeat CLIP sort (vectors already cached) skips
                    // the ~40s feature-cache reload.
                    if (this.clipVectorsNeedExtraction()) {
                        const t0 = performance.now();
                        await this.kickoffBackgroundExtractionIfEnabled({ signal: run.controller.signal });
                        addPhase('extract', t0);
                        this._assertSimilarityRunLive(run);
                    }

                    // Collect the snapshot's CLIP vectors from clipCache (Float32Array → plain Array for
                    // postMessage serialization)
                    const clipVectors = {};
                    let vectorCount = 0;
                    for (const file of run.snapshot) {
                        const vec = this.clipCache.get(file.path);
                        if (vec) {
                            clipVectors[file.path] = Array.from(vec);
                            vectorCount++;
                        }
                    }

                    if (vectorCount < 2) {
                        if (this.mediaFiles.length === 0) {
                            // Every file was moved away during the extraction wait, and each move purged its
                            // file's vector (removeFileFromList): not a failure, as in the hash branch (F1, #11).
                            await endQuietly();
                            return;
                        }
                        throw new Error(
                            `Only ${vectorCount} files have CLIP embeddings. Wait for background extraction to complete, then retry.`
                        );
                    }

                    this.showNotification(
                        `🧠 Using CLIP embeddings for ${vectorCount} files (${run.snapshot.length - vectorCount} without vectors appended at end)`,
                        'info'
                    );

                    this.updateSortProgress({ phase: `Sorting with ${algorithmName}…` });

                    const sortStart = performance.now();
                    sortedPaths = await this.runSortingWorker({
                        algorithm: 'clip',
                        mediaFiles: run.snapshot.map((f) => ({ path: f.path })),
                        clipVectors,
                        currentIndex: run.startIndex,
                    });
                    addPhase('sort', sortStart);
                    this._assertSimilarityRunLive(run);

                    sortedCount = vectorCount;
                } else {
                    // Hash-based sorting (vptree, mst, simple)
                    // Load cached hashes
                    const loadStart = performance.now();
                    const cachedCount = await this.loadHashCache(run.folder);
                    addPhase('load', loadStart);
                    this._assertSimilarityRunLive(run);

                    // Show cache location (one notification). The preload's path calls are synchronous: no check.
                    const cacheFile = window.electronAPI.path.join(run.folder, '.hash_cache.json');
                    this.showNotification(`💾 Cache: ${cacheFile} (${cachedCount} hashes loaded)`, 'info');

                    // Start progress notification
                    this.updateSortProgress({ phase: 'Starting hash computation…' });

                    const total = run.snapshot.length;
                    // Hashing runs in a per-run pool (G2 PR 2, B4) through the one pool sequence, _hashThroughPool:
                    // images in workers, videos and failures on the main-thread route, in completion order. A failed
                    // canary sends every file to the main-thread route: the run goes on, slower.
                    const toHash = run.snapshot.filter((f) => !this.perceptualHashes.has(f.path)).map((f) => f.path);
                    const alreadyHashed = total - toHash.length;
                    phaseMs.hash = 0; // the hash phase runs (and is logged) even when every hash was cached
                    await this._hashThroughPool(toHash, {
                        assertLive: () => this._assertSimilarityRunLive(run),
                        signal: run.controller.signal,
                        stats: hashStats,
                        onResult: onHashResult,
                        onProgress: (done) =>
                            this.updateSortProgress({
                                phase: `Computing hashes (${newHashes} new, ${skipped} skipped)`,
                                current: alreadyHashed + done,
                                total,
                            }),
                    });

                    // Check if we have enough hashes to sort
                    const filesWithHashes = run.snapshot.filter((f) => this.perceptualHashes.has(f.path));
                    if (filesWithHashes.length < 2) {
                        if (this.mediaFiles.length === 0) {
                            // Every file was moved away while it hashed, and each move purged its file's hash
                            // (removeFileFromList): not a failure (F1).
                            await endQuietly();
                            return;
                        }
                        throw new Error(
                            `Only ${filesWithHashes.length} files have valid hashes. Need at least 2 to sort.`
                        );
                    }

                    // Save the hashes not yet saved (none new → no write, spec A8)
                    if (newSinceSave > 0) {
                        // Reset first, as at the periodic save: a Cancel during it must not make the catch save again.
                        newSinceSave = 0;
                        const saveStart = performance.now();
                        await saveHashes();
                        addPhase('save', saveStart);
                        this._assertSimilarityRunLive(run);
                    }

                    // For Simple algorithm, show K value as separate notification
                    if (run.algorithm === 'simple') {
                        const maxK = filesWithHashes.length - 1;
                        const actualK = Math.min(run.kValue, maxK);
                        this.showNotification(`🔢 Using K=${actualK} neighbors per file (max: ${maxK})`, 'info');
                    }

                    this.updateSortProgress({ phase: `Sorting with ${algorithmName}…` });

                    // Delegate sorting to Web Worker to prevent UI freeze when minimized
                    const sortStart = performance.now();
                    sortedPaths = await this.runSortingWorker({
                        algorithm: run.algorithm,
                        mediaFiles: run.snapshot.map((f) => ({ path: f.path })),
                        hashes: Object.fromEntries(this.perceptualHashes),
                        currentIndex: run.startIndex,
                        maxComparisons: run.kValue,
                    });
                    addPhase('sort', sortStart);
                    this._assertSimilarityRunLive(run);

                    sortedCount = filesWithHashes.length;
                }

                // Save sort cache for this algorithm: the computed order, from the file the run started on
                const saveStart = performance.now();
                await this.saveSortCache(run.algorithm, sortedPaths, run.startPath, run.folder);
                addPhase('save', saveStart);
                this._assertSimilarityRunLive(run);

                // The entry: the computed order in the .sort_cache.json shape (file names), so a computed order and
                // a cached one reach the screen the same way. Every sorted path comes from the snapshot, so its name is
                // the snapshot file's (PR #85 #22).
                const nameByPath = new Map(run.snapshot.map((f) => [f.path, f.name]));
                const entry = {
                    gen: run.gen,
                    folder: run.folder,
                    algorithm: run.algorithm,
                    sortedPaths: sortedPaths.map((p) => nameByPath.get(p)),
                    doneMessage: `✅ Sorted ${sortedCount} files with ${algorithmName}!`,
                };

                // Every file was moved away during the run (F1). Moving them is itself a user action, so this
                // comes first: a Show over the empty screen would do nothing.
                if (this.mediaFiles.length === 0) {
                    await endQuietly();
                    return;
                }

                // A user who acted since the press (navigated, rated, switched mode) is not moved to a new order
                // under their hands: the order waits on a sticky "Show" (spec D3, my call 2). Checked here, so a user
                // who already acted is spared the placement, and again by the apply at its commit (PR #85 review #3),
                // after its own placement and render wait.
                if (SimilaritySort.userActedSince(run.mark, SimilaritySort.takeUserMark(this))) {
                    this._offerSimilarityOrder(entry);
                    perf.outcome = 'offered';
                } else {
                    const result = await applyOrder(entry);
                    if (result.applied) {
                        renderPending = true; // first: whatever follows, a committed order gets its render
                        this._similarityRunCommitted = true; // a Sort press can no longer cancel (#8)
                        endIfStale();
                        this.showNotification(entry.doneMessage, 'success');
                        perf.outcome = 'done';
                    } else if (result.reason === 'busy' || result.reason === 'acted') {
                        // A file action or a folder load holds its guard, the render did not settle, or the user
                        // acted during the apply: the order waits on "Show" instead.
                        await offerAfterDecline(entry, result.stats);
                    } else if (result.reason === 'stale') {
                        // The apply's own placement and render-idle wait await, so a folder switch can make the
                        // run stale inside it: the catch classifies it as stale, by state.
                        throw new Error('Sorting cancelled by user');
                    } else {
                        // An emptied list (every file moved during the apply's awaits): nothing written. 'tournament'
                        // is not expected while this run computes: isTournamentMode is set only by the Tournament
                        // modal's Start or Continue, which refuse while a sort runs (PR #85 review #7). It still ends
                        // the run with nothing written.
                        perf.outcome = 'declined';
                    }
                }
                // After the apply or the offer, never before: the apply's placement re-creates the card.
                this.clearProgressNotification();
            }
        } catch (error) {
            // Classified by state, never by the message (spec § 6.6): stale first, then cancelled, else failed.
            if (this._isStaleSimilarityRun(run)) {
                perf.outcome = 'stale';
            } else if (run.controller.signal.aborted) {
                perf.outcome = 'cancelled';
            } else {
                perf.outcome = 'failed';
                console.error('Error sorting by similarity:', error);
            }
            // A stale run writes nothing: no hashes, cache, list, card or notice (the folder load that made it
            // stale cleared its card). A cancelled or failed one keeps what it hashed and leaves the list as it
            // is — nothing was written to it, so there is nothing to put back.
            if (perf.outcome !== 'stale' && newSinceSave > 0) {
                const saveStart = performance.now();
                await saveHashes();
                addPhase('save', saveStart);
                if (this._isStaleSimilarityRun(run)) {
                    perf.outcome = 'stale';
                }
            }
            if (perf.outcome !== 'stale') {
                this.clearProgressNotification();
                if (perf.outcome === 'cancelled') {
                    this.showNotification('❌ Sorting cancelled', 'info');
                } else {
                    this.showNotification(`❌ Error: ${error.message}`, 'error');
                }
            }
        } finally {
            this._endSimilarityRunState(run);
            // The time spent hashing, in the hash phase or in a placement, less the saves made meanwhile. A cache hit
            // whose placement hashed now reports it too (PR #87 review #11).
            if (hashStats.poolSize > 0) {
                phaseMs.hash = hashStats.ms - hashSavesMs;
            }
            perf.phases = ['load', 'extract', 'hash', 'save', 'sort', 'apply']
                .filter((phase) => phaseMs[phase] !== null)
                .map((phase) =>
                    phase === 'hash'
                        ? [
                              phase,
                              phaseMs[phase],
                              `new ${newHashes}, worker ${hashStats.worker}, fallback ${hashStats.fallback}, ` +
                                  `skipped ${skipped}, pool ${hashStats.poolSize}` +
                                  (hashStats.canaryFailed ? ', canary failed' : ''),
                          ]
                        : [phase, phaseMs[phase]]
                );
            this._logSortPerf(perf);
        }

        // The committed order's first file, after the finally (M6): the flags are released and the label reads
        // "Restore Order". No await between the finally and this call, so nothing can act in between. (A cache hit
        // with new files has already rendered, before its saves: R-F6.) A run made
        // stale since the commit leaves the screen to the folder load that made it so.
        if (renderPending && !this._isStaleSimilarityRun(run)) {
            try {
                await this.showMedia();
            } catch (mediaError) {
                console.error('Error showing media after sort:', mediaError);
                // Don't undo the sort - media loading is separate concern. A folder switch during the render made
                // it throw: no warning in the new folder (spec § 6.4, #13).
                if (!this._isStaleSimilarityRun(run)) {
                    this.showNotification('⚠️ Sorted successfully but failed to load media', 'warning');
                }
            }
        }
    }

    // The one way a similarity order reaches the screen (G2 PR 1, spec § 8, A4): a computed run, a cache hit and
    // "Show" all come here. It computes the order over the files listed now, waits for an in-flight render, then
    // commits synchronously, or declines and writes nothing. It renders nothing and leaves the button label alone
    // (M6): each caller does both where its own flags are released. `entry`: { gen, folder, algorithm, sortedPaths
    // (file names, the .sort_cache.json shape), doneMessage }. Liveness belongs to the entry (R-T4b):
    // stale, or its own `signal` aborted (a run passes its controller's; Show passes none). The shared
    // sortAbortController is never read here, so an AI sort's Cancel cannot end a Show. `mark`: the run's user mark
    // from its press (Show passes none); a user who acted since is not moved to the new order at the commit (PR #85
    // review #3). A 'busy' or 'acted' decline carries `stats`, so the caller can save what the placement hashed (#6).
    // `hashHooks`: a run's { stats, onResult } for its placement's hashing (PR #87 review #11); Show passes none.
    async _applySimilarityOrder(entry, signal = null, mark = null, hashHooks = null) {
        const isLive = () => !this._isStaleSimilarityRun(entry) && !signal?.aborted;
        // The placement's pool stops with the entry (PR #87 review #10): on the caller's own signal (a run's Cancel),
        // and on the gen's, which every gen bump aborts, so a Show that went stale stops reading files at once.
        const genSignal = this._similarityGenAbort.signal;
        const hashing = { ...hashHooks, signal: signal ? AbortSignal.any([signal, genSignal]) : genSignal };
        const { order, stats } = await this.applyCachedSortOrder(entry, entry.algorithm, isLive, hashing);
        const renderSettled = await this._waitForRenderIdle();

        // No await from here to the end of the commit: a file moved during one would come back.
        if (this._isStaleSimilarityRun(entry)) {
            return { applied: false, reason: 'stale' };
        }
        if (signal?.aborted) {
            // Cancel pressed during the render-idle wait: the run's catch classifies it as cancelled.
            throw new Error('Sorting cancelled by user');
        }
        if (this.isTournamentMode) {
            return { applied: false, reason: 'tournament' };
        }
        if (this._fileOpInFlight) {
            // A file action is moving files: a reorder now would leave the screen and the cursor on different
            // files when it finishes. The caller offers "Show" instead.
            return { applied: false, reason: 'busy', stats };
        }
        if (this._folderLoadInFlight) {
            // A folder load is listing its files (M2): it bumps the run counter only after that await, so the
            // stale check above cannot see it yet. Same reasoning as the file action; the load then dismisses
            // the offer.
            return { applied: false, reason: 'busy', stats };
        }
        if (this.mediaFiles.length === 0) {
            return { applied: false, reason: 'empty' };
        }
        // After 'empty': moving every file away is itself a user action, and a Show over the empty screen would do
        // nothing, so an emptied list ends quietly (F1) rather than as 'acted'.
        if (mark && SimilaritySort.userActedSince(mark, SimilaritySort.takeUserMark(this))) {
            // The user acted since the run's press (navigated during the placement, which hashes new files in its
            // hash pool, or during the render wait): the order waits on "Show" (spec D3, PR #85 review #3).
            return { applied: false, reason: 'acted', stats };
        }
        if (!renderSettled) {
            // The render-idle wait hit its cap with a render still running (PR #85 review #2): showMedia() would
            // return early on isLoading, leaving the screen on one file and the cursor on another. The caller turns
            // 'busy' into an offer (the run) or a re-offer (Show). The trade-off: a stranded isLoading now keeps Show
            // re-offering, instead of committing under a render.
            return { applied: false, reason: 'busy', stats };
        }
        // Restore Order's snapshot is taken here, at the commit. A force re-sort from the sorted state keeps the
        // existing one, so Restore Order still returns to the true disk order.
        if (!this.isSortedBySimilarity) {
            this.originalMediaFiles = [...this.mediaFiles];
        }
        // The computed order over the live list: a file moved since is dropped, a file restored after the
        // placement ran is kept (appended).
        this.mediaFiles = SimilaritySort.alignToLive(
            order.map((f) => f.path),
            this.mediaFiles
        );
        this.isSortedBySimilarity = true;
        this._onOrderChanged('other');
        this.currentIndex = 0;
        // The caller renders and sets the button label (M6), at the point its own flags are released.
        return { applied: true, stats, committedPaths: this.mediaFiles.map((f) => f.path) };
    }

    // A computed order the user did not ask to see yet: a sticky "Similarity order ready — Show". One offer at a
    // time; a new one replaces the earlier one.
    _offerSimilarityOrder(entry) {
        this._dismissSimilarityOffer();
        this._similarityOffer = {
            entry,
            element: this.showNotification('Similarity order ready', 'success', {
                sticky: true,
                actionButton: 'Show',
                actionCallback: () => this._onSimilarityShow(),
            }),
        };
    }

    // Dismissed by a new similarity run and by Show itself, and through _invalidateSimilarityRun by a folder switch,
    // Restore Order, Tournament entry and the AI sort's start and toggle-off.
    _dismissSimilarityOffer() {
        this._similarityOffer?.element?.remove();
        this._similarityOffer = null;
    }

    // The offer's "Show". It runs outside any run, so it holds no sort flag; a refusal keeps the offer.
    async _onSimilarityShow() {
        const offer = this._similarityOffer;
        if (!offer || this.isTournamentMode) {
            return;
        }
        const { entry } = offer;
        if (this._isStaleSimilarityRun(entry)) {
            this._dismissSimilarityOffer();
            return;
        }
        if (this._refuseIfFileOpInFlight() || this._refuseIfFolderLoadInFlight()) {
            return;
        }
        // A similarity run in flight. (An AI sort's start dismisses the offer, so Show never meets one: PR #85 #23.)
        if (this.isComputingHashes) {
            this.showNotification('Wait for the sort to finish', 'info');
            return;
        }
        this._dismissSimilarityOffer();
        try {
            const result = await this._applySimilarityOrder(entry);
            if (result.applied) {
                // Show holds no flag, so it sets the label and renders right away (M6).
                const label = this.sortSimilarityBtn?.querySelector('.btn-label');
                if (label) {
                    label.textContent = 'Restore Order';
                }
                try {
                    await this.showMedia();
                } catch (mediaError) {
                    console.error('Error showing media after sort:', mediaError);
                    // Don't undo the sort - media loading is separate concern. A folder switch during the render
                    // made it throw: no warning in the new folder (spec § 6.4, #13).
                    if (!this._isStaleSimilarityRun(entry)) {
                        this.showNotification('⚠️ Sorted successfully but failed to load media', 'warning');
                    }
                }
                // A folder switch during the render made the order the old folder's: no success notice (M2).
                if (!this._isStaleSimilarityRun(entry)) {
                    this.showNotification(entry.doneMessage, 'success');
                    // The placement hashed files added since the order was computed: saved to the entry's own
                    // folder, both caches, as the run's cache hit does (PR #85 review #6). A failed hash write posts
                    // the warning saveHashCache leaves to its caller, once (#18), unless the entry went stale during it
                    // (§ 6.4); a throw is logged. Never a Show error: the order is already on screen.
                    if (result.stats?.added > 0) {
                        try {
                            if (
                                (await this.saveHashCache(entry.folder)) === false &&
                                !this._isStaleSimilarityRun(entry)
                            ) {
                                this.showNotification('⚠️ Failed to save hash cache', 'warning');
                            }
                            await this.saveSortCache(
                                entry.algorithm,
                                result.committedPaths,
                                result.committedPaths[0] ?? null,
                                entry.folder
                            );
                        } catch (saveError) {
                            console.warn('Saving the similarity caches after Show failed:', saveError);
                        }
                    }
                }
            } else if (result.reason === 'busy') {
                // The placement still hashed the files added since the order was computed: kept before the re-offer
                // (PR #85 review #6). The order is not committed, so the sort cache is not saved. A failed write posts
                // the warning saveHashCache leaves to its caller, once (#18), unless the entry went stale during it
                // (§ 6.4); a throw is logged. Never a Show error.
                if (result.stats?.added > 0 && !this._isStaleSimilarityRun(entry)) {
                    try {
                        if ((await this.saveHashCache(entry.folder)) === false && !this._isStaleSimilarityRun(entry)) {
                            this.showNotification('⚠️ Failed to save hash cache', 'warning');
                        }
                    } catch (saveError) {
                        console.warn('Saving the hash cache after a declined Show failed:', saveError);
                    }
                    // The save awaited: a folder switch, Restore Order, an AI sort's start or Tournament entry
                    // during it made the entry stale, and its offer must not reappear in the new state (§ 6.4, F2).
                    if (this._isStaleSimilarityRun(entry)) {
                        return;
                    }
                }
                this._offerSimilarityOrder(entry);
            }
            // 'stale': a folder switch, Restore Order, Tournament entry or an AI sort's start changed the order during
            // the apply (F2); the offer stays dismissed.
        } catch (error) {
            // A folder switch during the apply made the entry stale: its placement stopped, and says nothing.
            if (!this._isStaleSimilarityRun(entry)) {
                console.error('Error applying the similarity order:', error);
                this.showNotification(`❌ Error: ${error.message}`, 'error');
            }
        } finally {
            // The placement may have drawn the progress card (with no Cancel: no abort reaches Show, M7). Owned by
            // form, not by a snapshot taken before the awaits (PR #85 review #14): the shared element's co-owner is
            // the ML scoring text, whose unconditional clear can land during the placement, after which the
            // placement re-creates a sort card. updateProgressNotification rebuilds the element into text form,
            // which never carries `notification-progress`, so a sort card with no sort running can only be Show's
            // leftover. A card while a sort runs is that sort's.
            if (
                !this.isComputingHashes &&
                !this.isPredictionSorting &&
                this.progressNotification?.classList.contains('notification-progress')
            ) {
                this.clearProgressNotification();
            }
        }
    }

    // The main-thread route, the pool's fallback lane. Its JXL decodes queue with the workers' (_decodeJxlForHash).
    computePerceptualHash(filePath, isStopped = null) {
        return MainThreadHash.hashFile(filePath, {
            isJxl: (p) => this.isJxl(p),
            decodeJxl: (p) => this._decodeJxlForHash(p, isStopped),
            releaseVideo: (v) => this._releaseVideo(v),
        });
    }

    // Every JXL decode a hash asks for, one at a time app-wide (PR #87 review #1). The JXL worker decodes one request
    // at a time, and decodeJxl's 15 s frame-0 timer starts at the post, so decodes posted together timed each other
    // out (8-12 s each at 6000x4000) and the files went unsorted. Queued here, a decode waits outside its timer, as
    // the one-file-at-a-time loop's did; the main route's hashFile timer, armed before its decode, still counts the
    // wait (plan Residual "A long animated JXL stalls the hash JXL queue"). `isStopped` lets a stopped run's queued
    // decode skip its turn.
    _decodeJxlForHash(filePath, isStopped = null) {
        // Bounded like the main route: decodeJxl's own timer starts only at its post, after the worker's init and the
        // file read, so a decode, or a stream, that never settles would otherwise hold the queue for the session.
        const bounded = (promise) => {
            let timer;
            return Promise.race([
                promise,
                new Promise((_, reject) => {
                    timer = setTimeout(
                        () => reject(new Error('JXL decode timeout')),
                        MainThreadHash.MAIN_ROUTE_TIMEOUT_MS
                    );
                }),
            ]).finally(() => clearTimeout(timer));
        };
        const turn = this._hashJxlTail.then(() => {
            if (isStopped?.()) {
                throw new Error('Stopped');
            }
            return bounded(this.decodeJxl(filePath));
        });
        // The hash has its frame 0 when the turn resolves, but the worker decodes every frame of an animated JXL
        // before it takes the next request: the queue moves on when the stream completes (round 2 #2), or after 30 s.
        // A longer stream lets the next request into a worker still streaming (the same Residual).
        this._hashJxlTail = turn
            .then((entry) => (entry?.whenComplete ? bounded(entry.whenComplete) : undefined))
            .then(
                () => {},
                () => {}
            );
        return turn;
    }

    // The parity diagnostic (G2 PR 2 T6, spec § 9.1, B5): every image on both hash routes, the report to the perf log.
    // It sorts nothing, writes no cache and offers nothing. It takes a run like a sort (the Cancel branch above aborts
    // its controller; a folder load makes it stale), and a stale run writes nothing at all.
    async _runHashParity() {
        const images = this.mediaFiles.filter((f) => !HashPool.isVideoPath(f.path)).map((f) => f.path);
        const videos = this.mediaFiles.length - images.length;
        // Always, whatever the folder's size: the second pass freezes the app (Review Focus #5).
        const confirmed = confirm(
            `Hash parity check: ${images.length} images are hashed by both routes. ` +
                `Nothing is sorted and no cache is written.\n\n` +
                `The second pass runs on the main thread, so the app will not respond for several minutes.\n\n` +
                `Continue?`
        );
        if (!confirmed) {
            return;
        }
        this._dismissSimilarityOffer();
        const run = {
            gen: this._bumpSimilarityRunGen(),
            folder: this.baseFolderPath,
            controller: new AbortController(),
        };
        let pool = null;
        try {
            this._beginSimilarityRunState(run);
            pool = this._createHashPool();
            const report = await HashParity.runHashParity(pool, images, {
                signal: run.controller.signal,
                // A stale run draws no card: the folder load that made it so cleared it.
                onProgress: (phase, current, total) => {
                    if (!this._isStaleSimilarityRun(run)) {
                        this.updateSortProgress({ phase, current, total });
                    }
                },
                isJxl: (p) => this.isJxl(p),
                videos,
            });
            if (this._isStaleSimilarityRun(run)) {
                return;
            }
            for (const line of HashParity.formatParityLines(report, { folder: run.folder })) {
                window.electronAPI?.logPerf?.(line);
            }
            this.lastHashParityReport = report;
            this.clearProgressNotification();
            if (report.outcome === 'cancelled') {
                this.showNotification('❌ Parity check cancelled', 'info');
            } else {
                this.showNotification(
                    'Parity check done — see the perf log',
                    report.verdict === 'pass' ? 'success' : 'warning'
                );
            }
        } catch (error) {
            if (!this._isStaleSimilarityRun(run)) {
                console.error('Hash parity check failed:', error);
                this.clearProgressNotification();
                this.showNotification(`❌ Error: ${error.message}`, 'error');
            }
        } finally {
            pool?.terminate();
            this._endSimilarityRunState(run);
        }
    }

    // A similarity run's hold on the sort button and the shared abort controller, for a sort and the parity check
    // alike (PR #87 review, held back: the parity check copied the run's). The button stays enabled: its press is now
    // the run's Cancel.
    _beginSimilarityRunState(run) {
        this.isComputingHashes = true;
        this.sortAbortController = run.controller;
        this.sortSimilarityBtn.querySelector('.btn-label').textContent = 'Cancel';
        this.sortSimilarityBtn.disabled = false;
    }

    // Its release, in the run's finally. The label says what the next press does.
    _endSimilarityRunState(run) {
        this.isComputingHashes = false;
        this._similarityRunCommitted = false;
        if (this.sortAbortController === run.controller) {
            this.sortAbortController = null;
        }
        this.sortSimilarityBtn.disabled = false;
        this.sortSimilarityBtn.querySelector('.btn-label').textContent = this.isSortedBySimilarity
            ? 'Restore Order'
            : 'Sort by Similarity';
    }

    // A fresh hash pool (G2 PR 2, B4) for one run or one placement. Its workers live for the pool's life, so the
    // caller terminates it in a finally. The main-thread route (computePerceptualHash) is its fallback lane.
    _createHashPool() {
        return new HashPool.HashPool({
            size: HashPool.POOL_SIZE,
            createWorker: () => new Worker('hash-worker.js', { type: 'module' }),
            hashOnMainThread: (p, isStopped) => this.computePerceptualHash(p, isStopped),
            hashMainUrlPixels: (url) => MainThreadHash.hashImageUrl(url, { wantPixels: true }),
            makeCanaryImages: () => MainThreadHash.makeCanaryImages(),
            getJxlPngBytes: async (p, isStopped) => (await this._decodeJxlForHash(p, isStopped)).frames[0].pngBytes,
            isJxl: (p) => this.isJxl(p),
            toMediaUrl: MediaUrl.toMediaUrl,
        });
    }

    // The one hash-pool sequence (HashPool.hashThroughPool, PR #87 review #11), for a run's hash phase and a
    // placement's new files: into this folder's hash map, with this page's canary notice and session log.
    async _hashThroughPool(paths, options) {
        return HashPool.hashThroughPool(paths, {
            ...options,
            createPool: () => this._createHashPool(),
            store: (path, hash) => this.perceptualHashes.set(path, hash),
            onCanaryFailure: (detail) => this._reportHashCanaryFailure(detail),
            log: (message) => window.electronAPI?.logError?.({ level: 'warn', source: 'hash-pool', message }),
        });
    }

    // The pool's canary failed, so every file goes to the main-thread route. Said once per run or placement, and
    // logged.
    _reportHashCanaryFailure(detail) {
        this.showNotification('⚠️ Background hashing check failed — hashing on the main thread', 'warning');
        window.electronAPI?.logError?.({
            level: 'warn',
            source: 'hash-pool',
            message: `Hash canary failed: ${detail}`,
        });
    }

    calculateHammingDistance(hash1, hash2) {
        if (!hash1 || !hash2 || hash1.length !== hash2.length) {
            return Infinity;
        }

        let distance = 0;
        for (let i = 0; i < hash1.length; i++) {
            if (hash1[i] !== hash2[i]) {
                distance++;
            }
        }
        return distance;
    }

    calculateCosineDistance(vec1, vec2) {
        // Returns 1 (not Infinity, unlike calculateHammingDistance and the worker's calculateCosineDistance)
        // because cosine distance is bounded [0, 2]; 1 = orthogonal, the natural "no signal" value.
        // Dead-code path in practice — callers gate every invocation behind clipCache truthy checks.
        if (!vec1 || !vec2 || vec1.length !== vec2.length) return 1;
        let dot = 0;
        for (let i = 0; i < vec1.length; i++) dot += vec1[i] * vec2[i];
        return 1 - dot;
    }

    // Run sorting in Web Worker to prevent UI freeze when window is minimized
    // An abort stops the sort here, not in the worker: sorting-worker.js's loops are synchronous and keep posting
    // progress until they end (T3 review), so no `{type:'abort'}` is posted (the worker's abort flag stays as its
    // message contract, unused by the renderer). On abort this call terminates its worker, rejects at once, and
    // ignores any message still queued, so a cancelled or stale similarity run neither waits out the sort nor
    // re-creates the progress card it no longer owns.
    runSortingWorker(data) {
        const controller = this.sortAbortController;
        return new Promise((resolve, reject) => {
            if (controller?.signal.aborted) {
                reject(new Error('Sorting cancelled by user'));
                return;
            }

            // Terminate previous worker if exists
            if (this.sortingWorker) {
                this.sortingWorker.terminate();
            }

            let worker;
            try {
                worker = new Worker('sorting-worker.js');
                this.sortingWorker = worker;
            } catch (err) {
                console.error('Failed to create sorting worker:', err);
                // Fall back to main thread sorting
                reject(new Error('Web Worker not supported, please try again'));
                return;
            }

            this.sortingWorker.onmessage = (e) => {
                if (controller?.signal.aborted) {
                    return; // aborted: this call has already rejected and owns nothing any more
                }
                const { type, sortedPaths, message, current, total } = e.data;

                switch (type) {
                    case 'progress':
                        this.updateSortProgress({ phase: message, current, total });
                        break;
                    case 'complete':
                        this.sortingWorker.terminate();
                        this.sortingWorker = null;
                        resolve(sortedPaths);
                        break;
                    case 'error':
                        this.sortingWorker.terminate();
                        this.sortingWorker = null;
                        reject(new Error(message));
                        break;
                }
            };

            this.sortingWorker.onerror = (err) => {
                console.error('Sorting worker error:', err);
                this.sortingWorker.terminate();
                this.sortingWorker = null;
                reject(new Error('Sorting worker failed: ' + err.message));
            };

            // Set up abort handling: stop this call's worker and settle now, without waiting for the sort.
            if (controller) {
                controller.signal.addEventListener(
                    'abort',
                    () => {
                        worker.terminate();
                        if (this.sortingWorker === worker) {
                            this.sortingWorker = null;
                        }
                        reject(new Error('Sorting cancelled by user'));
                    },
                    { once: true }
                );
            }

            // Send sorting request to worker
            this.sortingWorker.postMessage({ type: 'startSort', data });
        });
    }

    // Folder-explicit (G2 spec § 6.4): reads folderPath's cache, and loads nothing (returns 0) when that folder is
    // no longer the open one once the read resolves, so one folder's hashes never land in another's map. A load
    // that parsed a cache object marks the folder merged (saveHashCache then skips its read); a missing or invalid
    // file clears the mark; a load gone stale leaves it alone (PR #85 #20).
    async loadHashCache(folderPath = this.baseFolderPath) {
        if (!folderPath) return 0;

        try {
            const cacheData = await window.electronAPI.readFolderCache(folderPath, 'hash');
            if (folderPath !== this.baseFolderPath) return 0;
            this._hashCacheMergedFolder = null;

            if (cacheData) {
                const cache = JSON.parse(cacheData);
                if (!cache || typeof cache !== 'object' || Array.isArray(cache)) return 0;
                // Convert cache entries back to a Map with full paths, built aside and swapped in only if the
                // folder is still open after the awaits below.
                const loaded = new Map();
                for (const [fileName, hash] of Object.entries(cache)) {
                    // The file lives in the media folder, so its values are untrusted (G1): only a
                    // blockhash bit string may reach calculateHammingDistance, whose loop runs to
                    // hash.length. Anything else is skipped and simply recomputed.
                    if (typeof hash !== 'string' || hash.length > 4096 || !/^[01]+$/.test(hash)) continue;
                    // Reconstruct full path from base folder + filename
                    const fullPath = await window.electronAPI.path.join(folderPath, fileName);
                    loaded.set(fullPath, hash);
                }
                if (folderPath !== this.baseFolderPath) return 0;
                this.perceptualHashes = loaded;
                this._hashCacheMergedFolder = folderPath;
                console.log(`Loaded ${this.perceptualHashes.size} hashes from cache`);
                return this.perceptualHashes.size;
            }
        } catch (_error) {
            // Cache file doesn't exist or is invalid, start fresh
            if (folderPath === this.baseFolderPath) {
                this._hashCacheMergedFolder = null;
            }
            console.log('No hash cache found, will compute fresh hashes');
        }
        return 0;
    }

    // Folder-explicit (G2 spec § 6.4): writes nothing unless folderPath is the open folder, and then writes the
    // entries it holds at the call (copied before any await) to folderPath, never to whatever opens meanwhile.
    // Merge on save (G2 PR 1, F5), like saveSortCache's read-before-write: read-folder-cache returns null for ANY read
    // error, so an unreadable file looks missing, and a save of the in-memory hashes alone would overwrite the whole
    // file with a partial set. The file's entries are kept, under the same validation loadHashCache applies (the
    // file is untrusted folder content), and the in-memory entries overlay them. The merge runs once per folder
    // (PR #85 #20): its disk-only entries join memory, so later saves write memory alone, with no read. A load that
    // parsed the file already counts as the merge (_hashCacheMergedFolder).
    // Returns true when written, false when the write failed, null when folderPath is not open (nothing written). The
    // caller posts the user-facing warning, so a run posts it once, not once per periodic save (PR #85 #18).
    async saveHashCache(folderPath = this.baseFolderPath) {
        if (!folderPath || folderPath !== this.baseFolderPath) return null;

        try {
            const entries = [...this.perceptualHashes.entries()];
            const cacheFile = await window.electronAPI.path.join(folderPath, '.hash_cache.json');
            // Store only filenames as keys, not full paths
            const cache = {};
            if (this._hashCacheMergedFolder !== folderPath) {
                let existing = null;
                try {
                    existing = JSON.parse(await window.electronAPI.readFolderCache(folderPath, 'hash'));
                } catch (_e) {
                    // Unreadable or invalid: memory only, as before
                }
                if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
                    for (const [fileName, hash] of Object.entries(existing)) {
                        if (typeof hash === 'string' && hash.length <= 4096 && /^[01]+$/.test(hash)) {
                            cache[fileName] = hash;
                        }
                    }
                }
                // The folder changed during the read: the map is the new folder's now, so it is left alone, and the
                // merge is still written to folderPath below.
                if (folderPath === this.baseFolderPath) {
                    for (const [fileName, hash] of Object.entries(cache)) {
                        const fullPath = window.electronAPI.path.join(folderPath, fileName);
                        if (!this.perceptualHashes.has(fullPath)) {
                            this.perceptualHashes.set(fullPath, hash);
                        }
                    }
                    this._hashCacheMergedFolder = folderPath;
                }
            }
            for (const [fullPath, hash] of entries) {
                // Extract filename from full path
                const fileName = await window.electronAPI.path.basename(fullPath);
                cache[fileName] = hash;
            }
            const res = await window.electronAPI.writeFolderCache(folderPath, 'hash', JSON.stringify(cache, null, 2));
            if (!res?.success) {
                throw new Error(res?.error || 'write failed'); // a refused write is reported, not silent
            }
            console.log(`Hash cache saved to: ${cacheFile}`);
            return true;
        } catch (error) {
            console.error('Failed to save hash cache:', error);
            return false;
        }
    }

    // ==================== SORT CACHE METHODS ====================

    // Folder-explicit (G2 spec § 6.4, M4): reads folderPath's cache, and returns nothing when that folder is no
    // longer the open one once the read resolves.
    async loadSortCache(algorithm, folderPath = this.baseFolderPath) {
        if (!folderPath) return null;

        try {
            const cacheData = await window.electronAPI.readFolderCache(folderPath, 'sort');
            if (folderPath !== this.baseFolderPath) return null;

            if (cacheData) {
                const cache = JSON.parse(cacheData);
                if (cache[algorithm] && cache[algorithm].sortedPaths) {
                    return cache[algorithm];
                }
            }
        } catch (_error) {
            // Cache file doesn't exist or is invalid
            console.log('No sort cache found for algorithm:', algorithm);
        }
        return null;
    }

    // Folder-explicit (G2 spec § 6.4): reads and writes folderPath only.
    async saveSortCache(algorithm, sortedPaths, startFile, folderPath = this.baseFolderPath) {
        if (!folderPath) return;

        try {
            // Load existing cache or create new
            let cache = {};
            try {
                const existingData = await window.electronAPI.readFolderCache(folderPath, 'sort');
                if (existingData) {
                    cache = JSON.parse(existingData);
                }
            } catch (_e) {
                // No existing cache, start fresh
            }
            // The file is folder content: JSON that is not a plain object ([] would drop the entry when stringified,
            // null or a string would throw on the assignment) starts fresh (PR #85 #17).
            if (!cache || typeof cache !== 'object' || Array.isArray(cache)) {
                cache = {};
            }

            // Store only filenames, not full paths
            const fileNames = [];
            for (const fullPath of sortedPaths) {
                const fileName = await window.electronAPI.path.basename(fullPath);
                fileNames.push(fileName);
            }

            // Get start file name
            let startFileName = null;
            if (startFile) {
                startFileName = await window.electronAPI.path.basename(startFile);
            }

            cache[algorithm] = {
                algorithm,
                sortedPaths: fileNames,
                timestamp: Date.now(),
                startFile: startFileName,
                totalFiles: fileNames.length,
            };

            const res = await window.electronAPI.writeFolderCache(folderPath, 'sort', JSON.stringify(cache, null, 2));
            if (!res?.success) {
                throw new Error(res?.error || 'write failed');
            }
            console.log(`Sort cache saved for ${algorithm}: ${fileNames.length} files`);
        } catch (error) {
            console.error('Failed to save sort cache:', error);
            this.showNotification('⚠️ Failed to save sort cache', 'warning');
        }
    }

    // Folder-explicit (G2 spec § 6.4): reads and writes folderPath only.
    async deleteSortCache(algorithm, folderPath = this.baseFolderPath) {
        if (!folderPath) return;

        try {
            let existingData;
            try {
                existingData = await window.electronAPI.readFolderCache(folderPath, 'sort');
            } catch (_e) {
                // Cache file does not exist — nothing to delete
                return;
            }

            let cache = {};
            if (existingData) {
                try {
                    cache = JSON.parse(existingData);
                } catch (_e) {
                    // Malformed cache — overwrite with empty object
                    cache = {};
                }
            }
            // Valid JSON that is not a plain object (null would throw below) holds no entry to delete (PR #85 #17).
            if (!cache || typeof cache !== 'object' || Array.isArray(cache)) {
                cache = {};
            }

            if (!cache[algorithm]) return;

            delete cache[algorithm];
            const res = await window.electronAPI.writeFolderCache(folderPath, 'sort', JSON.stringify(cache, null, 2));
            if (!res?.success) {
                throw new Error(res?.error || 'write failed');
            }
            console.log(`Sort cache deleted for algorithm: ${algorithm}`);
        } catch (error) {
            console.error('Failed to delete sort cache entry:', error);
            this.showNotification('⚠️ Failed to delete sort cache', 'warning');
        }
    }

    // Computes a cached order over the files listed now and returns it with its stats; it never writes
    // this.mediaFiles (G2 PR 1: _applySimilarityOrder commits). `isLive` is the only liveness check (R-T4b): the
    // apply function passes its entry's (not stale, its own signal not aborted). After every await, a placement
    // no longer live throws before it stores a hash, reports progress or returns. Passed through to the placement, with
    // `hashing` (insertNewFilesInSortedOrder's).
    async applyCachedSortOrder(cachedData, algorithm, isLive = null, hashing = null) {
        // The default (null) is the shared sortAbortController, for a direct caller.
        const live = isLive ?? (() => !this.sortAbortController?.signal.aborted);
        const assertLive = () => {
            if (!live()) {
                throw new Error('Sorting cancelled by user');
            }
        };
        // Get current file names in folder, from each listed file's name (PR #85 #22): no await before the placement,
        // so the live list cannot change under this loop.
        const currentFileNames = new Set();
        const fileNameToFile = new Map();
        for (const file of this.mediaFiles) {
            currentFileNames.add(file.name);
            fileNameToFile.set(file.name, file);
        }

        // Separate cached files that still exist vs new files
        const cachedOrder = [];
        const removedFiles = [];
        for (const fileName of cachedData.sortedPaths) {
            if (currentFileNames.has(fileName)) {
                cachedOrder.push(fileNameToFile.get(fileName));
                currentFileNames.delete(fileName); // Mark as processed
            } else {
                removedFiles.push(fileName);
            }
        }

        // Remaining files in currentFileNames are new files
        const newFiles = [];
        for (const fileName of currentFileNames) {
            newFiles.push(fileNameToFile.get(fileName));
        }

        // If we have new files, find best positions for them
        let order;
        if (newFiles.length > 0 && cachedOrder.length > 0) {
            this.updateSortProgress({ phase: `Inserting ${newFiles.length} new files…` });
            // Prefer explicit algorithm from caller; fall back to the cache entry's algorithm
            // field (added in feature/clip-sort-followups). Old caches without either route
            // safely through the Hamming else-branch.
            order = await this.insertNewFilesInSortedOrder(
                cachedOrder,
                newFiles,
                algorithm ?? cachedData.algorithm,
                isLive,
                hashing
            );
            assertLive();
        } else {
            // Just use cached order (new files at end if any)
            order = [...cachedOrder, ...newFiles];
        }

        return {
            order,
            stats: {
                cached: cachedOrder.length,
                removed: removedFiles.length,
                added: newFiles.length,
            },
        };
    }

    // Returns sortedFiles with newFiles placed by similarity; never writes this.mediaFiles. Throws
    // 'Sorting cancelled by user' at the top of each placement iteration and after every await (the hash pool's
    // canary, each of its results, the 25-file yield) once `isLive()` turns false (G2 PR 1 R-T4a/R-T4b, PR 2 B4):
    // the last await must not resolve into a hash write or a progress call. The pool is terminated in a finally.
    // `isLive` is the only check; the default (for a direct caller) is the shared sortAbortController, the apply
    // function's is its entry's. `hashing`: the apply function's { signal, stats?, onResult? } for the pool. The header
    // stays on one line (no arrow default) so the tests' method-header scan can read it.
    async insertNewFilesInSortedOrder(sortedFiles, newFiles, algorithm, isLive = null, hashing = null) {
        // The default (null) is the shared sortAbortController, for a direct caller.
        const live = isLive ?? (() => !this.sortAbortController?.signal.aborted);
        const assertLive = () => {
            if (!live()) {
                throw new Error('Sorting cancelled by user');
            }
        };
        const insertions = [];

        if (algorithm === 'clip') {
            // CLIP path: score by cosine distance over clipCache vectors.
            // Files without CLIP vectors are end-appended (matches sortMediaBySimilarityClip's
            // first-time-sort fallback). No on-demand CLIP extraction here — the cache-hit
            // path is expected to be near-instant; firing main-process inference would
            // add ~100-200ms per missing file via IPC.
            for (let i = 0; i < newFiles.length; i++) {
                assertLive();
                const newFile = newFiles[i];
                const newVec = this.clipCache.get(newFile.path);

                if (!newVec) {
                    insertions.push({ file: newFile, index: sortedFiles.length, distance: Infinity });
                    continue;
                }

                let bestIndex = sortedFiles.length;
                let bestScore = Infinity;

                for (let j = 0; j <= sortedFiles.length; j++) {
                    let score = 0;
                    let count = 0;

                    if (j > 0) {
                        const prevVec = this.clipCache.get(sortedFiles[j - 1].path);
                        if (prevVec) {
                            score += this.calculateCosineDistance(newVec, prevVec);
                            count++;
                        }
                    }

                    if (j < sortedFiles.length) {
                        const nextVec = this.clipCache.get(sortedFiles[j].path);
                        if (nextVec) {
                            score += this.calculateCosineDistance(newVec, nextVec);
                            count++;
                        }
                    }

                    if (count > 0) {
                        score = score / count;
                        if (score < bestScore) {
                            bestScore = score;
                            bestIndex = j;
                        }
                    }
                }

                insertions.push({ file: newFile, index: bestIndex, distance: bestScore });

                if ((i + 1) % 10 === 0 || i === newFiles.length - 1) {
                    this.updateSortProgress({ phase: 'Placing new files', current: i + 1, total: newFiles.length });
                }
                if ((i + 1) % 25 === 0) {
                    await new Promise((resolve) => setTimeout(resolve, 0));
                    assertLive();
                }
            }
        } else {
            // Hash path (vptree, mst, simple, or undefined). The new files with no hash are hashed first, through the
            // one pool sequence (_hashThroughPool): a stale placement must not put a folder's hashes into the map of
            // the folder open now (spec A6). Its signal stops the pool on a Cancel or a gen bump (PR #87 review #10).
            const missing = newFiles.filter((f) => !this.perceptualHashes.has(f.path)).map((f) => f.path);
            await this._hashThroughPool(missing, {
                assertLive,
                signal: hashing?.signal ?? null,
                stats: hashing?.stats ?? null,
                onResult: hashing?.onResult ?? null,
                onProgress: (done) =>
                    this.updateSortProgress({ phase: 'Hashing new files', current: done, total: missing.length }),
            });

            // The placement: a file with no hash (its hash failed) goes to the end.
            for (let i = 0; i < newFiles.length; i++) {
                assertLive();
                const newFile = newFiles[i];

                const newHash = this.perceptualHashes.get(newFile.path);
                if (!newHash) {
                    insertions.push({ file: newFile, index: sortedFiles.length, distance: Infinity });
                    continue;
                }

                let bestIndex = sortedFiles.length;
                let bestScore = Infinity;

                for (let j = 0; j <= sortedFiles.length; j++) {
                    let score = 0;
                    let count = 0;

                    if (j > 0) {
                        const prevHash = this.perceptualHashes.get(sortedFiles[j - 1].path);
                        if (prevHash) {
                            score += this.calculateHammingDistance(newHash, prevHash);
                            count++;
                        }
                    }

                    if (j < sortedFiles.length) {
                        const nextHash = this.perceptualHashes.get(sortedFiles[j].path);
                        if (nextHash) {
                            score += this.calculateHammingDistance(newHash, nextHash);
                            count++;
                        }
                    }

                    if (count > 0) {
                        score = score / count;
                        if (score < bestScore) {
                            bestScore = score;
                            bestIndex = j;
                        }
                    }
                }

                insertions.push({ file: newFile, index: bestIndex, distance: bestScore });

                if ((i + 1) % 10 === 0 || i === newFiles.length - 1) {
                    this.updateSortProgress({ phase: 'Placing new files', current: i + 1, total: newFiles.length });
                }
                if ((i + 1) % 25 === 0) {
                    await new Promise((resolve) => setTimeout(resolve, 0));
                    assertLive();
                }
            }
        }

        // Sort insertions by index descending so we can insert without affecting indices
        insertions.sort((a, b) => b.index - a.index);

        const result = [...sortedFiles];
        for (const { file, index } of insertions) {
            result.splice(index, 0, file);
        }

        return result;
    }

    // ==================== ML PREDICTION METHODS ====================

    /**
     * Returns a promise that settles once this worker's OWN startup handshake is done -- either
     * its 'initComplete' reply landed (see handleMlWorkerMessage, which resolves
     * `_mlWorkerInitResolve` unconditionally on every initComplete, not just this one) or the
     * worker never started at all. Task 9 review, Important 1(b): callers that don't need to
     * wait (e.g. the mlPredictionToggle handler) can still fire-and-forget this; the only caller
     * that awaits it is handleSortByPrediction's lazy-init block, which previously used a
     * hard-coded 100ms sleep as a guess at how long this handshake takes. That guess is also a
     * correctness gap, not just a timing one: ensureTrainedModel's fingerprint depends on
     * `_mlWorkerVersions`, which this handshake populates -- see ml-training.js's `versionsKnown`
     * gate for the other half of that fix. Every exit path here resolves so the caller can never
     * hang: a disabled worker, a construction failure, and a hard runtime error all resolve
     * immediately rather than waiting for a reply that will never come.
     *
     * `_mlWorkerInitResolve` is a single slot, and this method is explicitly re-entrant (it
     * terminates an existing worker below) -- a second call before the first's promise settles
     * would otherwise silently ABANDON the first caller's resolver (nothing would ever invoke
     * it, since the slot now points at the second call's resolver instead). Unreachable via any
     * current call site today (all three guard on `!this.mlWorker`, assigned synchronously
     * inside the executor below), but settling any stale resolver before it can be overwritten --
     * and identity-guarding the `onerror` path so it only clears a slot it still owns -- makes
     * that hold regardless of caller discipline, mirroring the reference-identity pattern
     * _runWorkerTraining/_runWorkerInit use for their own single-slot callbacks.
     *
     * Final whole-branch review, Important 3: the settle paths enumerated above do not exclude
     * the non-settling one — a worker that constructs, parses, and then never replies without
     * raising `error`. handleSortByPrediction awaits `Promise.all([initializeMlWorker(),
     * initializeFeaturePool()])`, so that hangs the sort exactly as a hung version probe did,
     * latching `isPredictionSorting` and pinning the progress card for the session. The 5s
     * backstop below is the same three lines initializeFeaturePool already carries, for the same
     * reason; it never gates the happy path, which settles on the real reply whenever it lands.
     */
    initializeMlWorker() {
        console.log('[ML Debug] initializeMlWorker called, isMlEnabled:', this.isMlEnabled);
        if (!this.isMlEnabled) {
            console.log('[ML Debug] ML is disabled, skipping worker init');
            return Promise.resolve();
        }

        if (this.mlWorker) {
            this.mlWorker.terminate();
        }
        if (this._mlWorkerInitResolve) {
            const stale = this._mlWorkerInitResolve;
            this._mlWorkerInitResolve = null;
            stale(); // settle the abandoned call's promise instead of losing it silently
        }

        return new Promise((resolve) => {
            let settled = false;
            const settle = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timeoutId);
                resolve();
            };
            // Backstop for a worker that neither replies NOR raises `error`. Deliberately does
            // NOT set isMlEnabled=false: a merely slow worker's initComplete still lands later and
            // still refreshes _mlWorkerVersions, and ml-training.js's `versionsKnown` gate already
            // degrades an unsettled sort honestly (trains, does not cache, logs why).
            const timeoutId = setTimeout(() => {
                console.warn('[ML Debug] ML worker init did not reply within 5s — continuing degraded');
                if (this._mlWorkerInitResolve === settle) this._mlWorkerInitResolve = null;
                settle();
            }, 5000);

            try {
                this.mlWorker = new Worker('ml-worker.js');
                console.log('[ML Debug] ML Worker created');

                this.mlWorker.onmessage = (e) => {
                    this.handleMlWorkerMessage(e.data);
                };

                this.mlWorker.onerror = (err) => {
                    console.error('[ML Debug] ML Worker error:', err);
                    this.isMlEnabled = false;
                    // A hard worker crash must settle any pending runMlSort() promise (reject),
                    // otherwise its awaiter (Task 3) hangs forever.
                    const reject = this._mlSortReject;
                    this._mlSortResolve = null;
                    this._mlSortReject = null;
                    if (reject) reject(new Error('ML worker crashed'));
                    // No initComplete is coming from a worker that just errored — resolve here so
                    // a crash during startup can't hang the caller. Harmless if initComplete
                    // already resolved this same promise (a settled promise ignores later
                    // settle attempts). Identity-guarded: only clear the slot if it still belongs
                    // to THIS call — a newer initializeMlWorker() call may have already taken it
                    // over (and already settled this call via the stale-resolver check above).
                    if (this._mlWorkerInitResolve === settle) {
                        this._mlWorkerInitResolve = null;
                    }
                    settle();
                };

                this._mlWorkerInitResolve = settle;
                // Initialize worker (will load saved model if exists)
                this.mlWorker.postMessage({ type: 'init', data: {} });
            } catch (err) {
                console.warn('[ML Debug] ML Worker not available:', err);
                this.isMlEnabled = false;
                settle(); // construction itself failed — nothing will ever reply
            }
        });
    }

    handleMlWorkerMessage(message) {
        switch (message.type) {
            case 'initComplete':
                console.log('[ML Debug] ML Model initialized:', message.stats);
                this.mlStats = message.stats;
                // `message.featureDim` is deliberately not captured: nothing read it, and it
                // is already implied for descriptor purposes by mlModelVersion (ML_MODEL_VERSION
                // bumps with the model's shape) and enforced on load by
                // OnlineLogisticRegression.isCompatible, which checks it directly.
                this._mlWorkerVersions = {
                    mlModelVersion: message.modelVersion || 0,
                    trainingConfigVersion: message.trainingConfigVersion || 0,
                };
                if (this._initCompleteCallback) {
                    const cb = this._initCompleteCallback;
                    this._initCompleteCallback = null;
                    // `modelWasReset` MUST be forwarded: an init that could not restore the saved
                    // model still replies here with valid-shaped (all-zero) stats, so it is the
                    // only signal that distinguishes "your cached model is loaded" from "I threw
                    // it away and built an empty one." _safeLoadModelState treats true as a
                    // model-cache miss (ml-training.js).
                    cb({ stats: message.stats, modelWasReset: !!message.modelWasReset });
                }
                // Distinct from _initCompleteCallback above: that one is _runWorkerInit's
                // per-call cache-hit-load mechanism (matched by reference identity); this one is
                // initializeMlWorker's OWN startup handshake promise. Both can be pending at once
                // only in the impossible case of two concurrent inits on one worker, so resolving
                // unconditionally here — regardless of which call led to this initComplete — is
                // correct: _mlWorkerVersions was just refreshed either way, which is the only
                // thing this promise promises.
                if (this._mlWorkerInitResolve) {
                    const resolveInit = this._mlWorkerInitResolve;
                    this._mlWorkerInitResolve = null;
                    resolveInit();
                }
                this.updateSortPredictionButton();
                // If worker reset the model (version/dim mismatch), clear stale state
                if (message.modelWasReset) {
                    console.warn('ML model was reset (version/dim mismatch) — clearing stale cache');
                    this.mlModelState = null;
                    this.predictionScores = new Map();
                }
                // If model was restored with samples, request scores
                if (message.stats?.isReady && this.mediaFiles.length > 0) {
                    this.requestPredictionScores();
                }
                break;

            case 'trainComplete':
                this.mlModelState = message.modelState;
                this.mlStats = message.stats;
                // No toast here. Decision D6 made showMlLearningIndicator the once-per-sort
                // report ("🧠 Trained on N👍 M👎"), which fires moments later with the same two
                // numbers. Beyond the redundancy this was an active hazard: showNotification
                // evicts the oldest element once five stack, and the sort progress card IS a
                // notification element — so on a degraded run (up to four `notify` warnings from
                // ml-training.js) this could evict the card mid-sort, taking its Cancel button
                // with it. Same failure an earlier task fixed for the CLIP toast.
                if (this._trainingCompleteCallback) {
                    const cb = this._trainingCompleteCallback;
                    this._trainingCompleteCallback = null;
                    cb({ stats: message.stats, modelState: message.modelState });
                }
                // Trigger re-scoring
                this.requestPredictionScores();
                break;

            case 'scoreComplete':
                this.clearProgressNotification(); // Clear "Scoring" progress
                if (message.scores) {
                    // Build filename->path map once for O(1) lookups
                    const filenameToPath = new Map(this.mediaFiles.map((f) => [f.name, f.path]));
                    for (const [filename, score] of Object.entries(message.scores)) {
                        const path = filenameToPath.get(filename);
                        if (path) {
                            this.predictionScores.set(path, score);
                        }
                    }
                    this.updatePredictionBadges();
                }
                break;

            case 'sortComplete': {
                // Ignore a completion from a superseded or cancelled run (guarded by the
                // generation token). A legacy worker that doesn't echo sortRunId is treated
                // as matching (undefined !== a number would wrongly drop it).
                if (message.sortRunId !== undefined && message.sortRunId !== this.sortRunId) {
                    break;
                }
                this.clearProgressNotification(); // Clear "Scoring" progress
                const resolve = this._mlSortResolve;
                this._mlSortResolve = null;
                this._mlSortReject = null;
                if (resolve) {
                    resolve({
                        sortedFilenames: message.sortedFilenames,
                        scores: message.scores,
                        reason: message.reason,
                    });
                }
                break;
            }

            case 'progress': {
                // The worker answers trainHistorical/sortByPrediction with its own progress.
                // While a prediction sort owns the shared element as a cancelable card, these
                // must stay in card form — updateProgressNotification would rebuild it as
                // plain text and destroy Cancel for the tail of training and all of scoring.
                const hasCounts = typeof message.total === 'number' && message.total > 0;
                if (this.isPredictionSorting) {
                    this.updateSortProgress({
                        phase: message.message,
                        current: message.current,
                        total: message.total,
                    });
                } else if (!this.isComputingHashes) {
                    // No card (e.g. requestPredictionScores() firing from handleCancel's undo
                    // branches, initComplete, or background extraction finishing while no sort is
                    // active) — keep the counts the plain-text form would otherwise lose.
                    this.updateProgressNotification(
                        hasCounts ? `${message.message} ${message.current}/${message.total}` : message.message
                    );
                }
                // else: a similarity sort owns the card. requestPredictionScores() fires by
                // itself when extraction finishes with a ready model, so this lands with no
                // user action. Plain text would destroy THAT sort's Cancel button and card
                // form would mislabel its phase, so background scoring goes unreported.
                break;
            }

            case 'error':
                console.error('ML Worker error:', message.message);
                break;
        }
    }

    // Apply a completed ML sort result to the file list. Returns true if an order was applied. A fresh
    // sort lands on the top file; a chip re-sort (`resort`, G2) parks the skips first and lands on the
    // first unjudged file.
    applyPredictionSortResult(result, { resort = false } = {}) {
        if (!result || !result.sortedFilenames) {
            this.showNotification(result?.reason || 'Could not sort files', 'warning');
            return false;
        }
        const filenameToFile = new Map(this.mediaFiles.map((f) => [f.name, f]));
        const orderedPaths = result.sortedFilenames.map((name) => filenameToFile.get(name)?.path).filter(Boolean);
        if (orderedPaths.length === 0) {
            this.showNotification('No files to sort', 'warning');
            return false;
        }
        // Every listed file stays (G3 member 4): one the result omits goes after the ordered ones, with no new score.
        const sorted = SimilaritySort.alignToLive(orderedPaths, this.mediaFiles);
        // Sync prediction scores so badges align with the re-ordered files.
        if (result.scores) {
            for (const [filename, score] of Object.entries(result.scores)) {
                const file = filenameToFile.get(filename);
                if (file) this.predictionScores.set(file.path, score);
            }
        }
        if (resort) {
            // A chip re-sort (G2 spec D2, D3): un-disliked skips stay parked behind the cursor, and the
            // cursor lands on the new best unjudged file — and in compare mode on the new best pair.
            const parked = LikeOrSkip.parkSkippedOrder(this.mediaFiles, sorted, this.likeOrSkip.skipped);
            this.mediaFiles = parked.files;
            this.currentIndex = parked.cursor;
            this.mlComparePairIndex = 0;
        } else {
            this.mediaFiles = sorted;
            this.currentIndex = 0;
        }
        this.isSortedByPrediction = true;
        this._onOrderChanged(resort ? 'ai-resort' : 'ai-fresh');
        this.showMedia();
        this.updateSortPredictionButton();
        this.showNotification(
            resort ? 'Re-sorted by predicted preference' : 'Sorted by predicted preference',
            'success'
        );
        return true;
    }

    /**
     * Discard the live model. `{type:'reset'}` zeroes the worker's weights AND both class counts,
     * so after this call the worker holds an empty model no matter what it was trained on.
     *
     * The manager's session tier must be cleared in the same breath. `ensureTrainedModel` resolves
     * its `session` hit by fingerprint equality alone — it has no way to notice that the worker was
     * emptied behind its back — and every call site here returns the descriptor to the SAME
     * fingerprint (a CLIP toggle off-then-on, or re-picking the same like/dislike folder), so a
     * stale `sessionFingerprint` would be re-matched immediately: `sessionStats` (ready-looking,
     * e.g. 412👍/380👎) would flow back into `mlStats`, the indicator would claim "Model reused",
     * the readiness gate would pass, and the zeroed worker would answer the sort with
     * `scores: null, reason: 'Need more samples (0 likes, 0 dislikes)'` — for the rest of the
     * session, since the session tier keeps hitting. Clearing it here (the one place that already
     * owns this state transition) is what keeps the reset self-healing, as it was before the model
     * cache existed and `mlStats = null` alone re-armed the retrain gate.
     */
    resetMlModel() {
        this.mlModelState = null;
        this.mlStats = null;
        this.predictionScores = new Map();
        this.mlTraining.sessionFingerprint = null; // the live worker no longer holds
        this.mlTraining.sessionStats = null; // what this fingerprint describes
        if (this.mlWorker) {
            this.mlWorker.postMessage({ type: 'reset' });
        }
        this.updateSortPredictionButton();
    }

    /**
     * Settings "Rebuild model" click handler. invalidateModelCache() clears both mlTraining's
     * in-memory sessionFingerprint and the on-disk model-cache store, so a SUCCESSFUL call means
     * the very next ensureTrainedModel() call cannot hit session or model-cache and must retrain.
     * resetMlModel() mirrors the CLIP-toggle handler: it also clears predictionScores, so stale
     * badges from the discarded model don't linger until the next sort recomputes them.
     *
     * Task 9 review, Important 2: invalidateModelCache() can fail its disk write (already
     * logged internally) and still leave the stale entry being served as 'model-cache' on the
     * next sort — telling the user "it will rebuild" in that case is false precisely when this
     * last-resort control matters, since a user who was told it worked has no reason to retry.
     * Branching on the return value here is what keeps the message honest.
     */
    async handleRebuildModelClick() {
        // PR #68 review, finding 1: this control was reachable mid-sort. resetMlModel() below
        // posts {type:'reset'} to mlWorker, which zeroes the weights AND both class counts --
        // so clicking during an in-flight sort throws away the model that sort just trained,
        // and the scoreFiles reply that follows is `scores: null` ("Need more samples (0 likes,
        // 0 dislikes)"). The sort then finishes having reordered nothing, silently. Refusing is
        // right rather than queueing: the user's intent is "discard the model", and the sort
        // they are already waiting on would still be scored by the discarded weights.
        if (this.isPredictionSorting) {
            this.showNotification(
                'An AI sort is still running — cancel it or let it finish before rebuilding the model.',
                'warning'
            );
            return;
        }
        const cleared = await this.mlTraining.invalidateModelCache();
        // Re-checked AFTER the await, not only at entry (review round 2): invalidateModelCache()
        // is an IPC round trip, and a sort started inside it reaches resetMlModel() below — the
        // identical worker-zeroing failure the gate above prevents, with the two clicks in the
        // other order. Skipping the reset is safe as well as necessary: invalidateModelCache()
        // has already nulled the session fingerprint and cleared the store, so the next
        // ensureTrainedModel() cannot hit session or model-cache and must retrain regardless —
        // which is the whole of what this control promises. The in-memory mlModelState and
        // predictionScores that resetMlModel() would also drop belong to the sort now running.
        const sortStarted = this.isPredictionSorting;
        if (!sortStarted) {
            this.resetMlModel();
        }
        if (!cleared) {
            this.showNotification(
                'Could not clear the cached prediction model — it may still serve a stale result. Try again.',
                'warning'
            );
        } else if (sortStarted) {
            this.showNotification(
                'Prediction model cleared — an AI sort is already running and was left alone; the model retrains on that sort or the next one.',
                'info'
            );
        } else {
            this.showNotification('Prediction model cleared — it will rebuild on the next AI sort.', 'info');
        }
    }

    // The source folder's .feature_cache.json format version. It does NOT move with feature-extractor.js's
    // FEATURE_VERSION (they differ today), so the training fingerprint includes both (CLAUDE.md § Active gotchas).
    static FEATURE_CACHE_VERSION = 4;

    // Reads the current folder visit's cache, at most once per visit (feature-cache-store.js).
    loadFeatureCache(options = {}) {
        return this.featureCacheStore.ensureRead(options);
    }

    // Saves the current visit's entries from a copy frozen now (feature-cache-store.js).
    saveFeatureCache() {
        return this.featureCacheStore.requestSave();
    }

    // Lets go of a <video> without firing `error` (G3 spec D2). With NO src attribute, the media element load
    // algorithm just empties the element; an EMPTY src attribute is a load failure that fires `error`, and an
    // `error` handler that empties src again loops forever (~37,000 events a second, measured). The only way
    // computeFeatures and main-thread-hash.js (hashFile) release a video. Never `video.src = ''`.
    _releaseVideo(video) {
        video.removeAttribute('src');
        video.load();
    }

    /**
     * Compute features for a file with full metadata support (v2)
     * @param {string} filePath - Path to the file
     * @param {Object} fileInfo - Optional file info from mediaFiles array
     * @param {Object} [options]
     * @param {boolean} [options.useHostCache=true] Read from and write to `this.featureCache` /
     *   `this.featureMetadata`. Those maps belong to the SOURCE folder, so a caller extracting a
     *   file that is not a source-folder file must pass `false` — `MlTrainingManager`'s injected
     *   callback does, for the like/dislike folders it scans (design doc § 4.1). Two concrete
     *   costs of not doing so, both traced by the final whole-branch review:
     *   (1) the feature-cache store's save copies every `this.featureCache` entry, so training
     *   entries would be written into the source folder's cache and inflate the shrink guard's
     *   count — the guard that caught a real 23,559-entry → 32-entry overwrite; and
     *   (2) the `has()` short-circuit below hands back a PRE-modification vector for a training
     *   file the manager's own `size`/`mtime` check just rejected as stale, which is then stored
     *   under the new stat and trained into a model cached under the new fingerprint — a stale
     *   model reached through ambient state that no descriptor key covers.
     * @returns {Promise<Float32Array>} 64-dimensional feature vector
     */
    async computeFeatures(filePath, fileInfo = null, { useHostCache = true } = {}) {
        // Check cache first
        if (useHostCache && this.featureCache.has(filePath)) {
            return this.featureCache.get(filePath);
        }

        const isVideo = /\.(mp4|webm|mov)$/i.test(filePath);
        const ext = filePath.split('.').pop().toLowerCase();

        // Get file info from mediaFiles if not provided
        if (!fileInfo) {
            fileInfo = this.mediaFiles.find((f) => f.path === filePath) || {};
        }

        // Build metadata object for v2 features
        const metadata = {
            fileSize: fileInfo.size || 0,
            isVideo: isVideo,
            format: ext,
            // These will be filled below
            width: 0,
            height: 0,
            videoInfo: null,
            faceInfo: null,
        };

        // Get video metadata via ffprobe if available
        if (isVideo && window.electronAPI.probeVideo) {
            try {
                const probeResult = await window.electronAPI.probeVideo(filePath);
                if (probeResult.success) {
                    metadata.videoInfo = {
                        duration: probeResult.info.duration,
                        fps: probeResult.info.fps,
                        hasAudio: probeResult.info.hasAudio,
                        bitrate: probeResult.info.bitrate,
                    };
                    metadata.width = probeResult.info.width;
                    metadata.height = probeResult.info.height;
                }
            } catch (e) {
                console.warn('Video probe failed:', e.message);
            }
        }

        return new Promise((resolve, reject) => {
            // Set by the video branch, so a stalled video is released rather than left holding its decoder (G3).
            let releaseOnTimeout = () => {};
            const timeout = setTimeout(() => {
                releaseOnTimeout();
                reject(new Error('Timeout'));
            }, 30000);
            const cleanup = () => clearTimeout(timeout);

            const processImageData = async (imageData, mediaWidth, mediaHeight) => {
                try {
                    // Update dimensions from actual media
                    if (!metadata.width) metadata.width = mediaWidth;
                    if (!metadata.height) metadata.height = mediaHeight;

                    // Optional: Face detection (only if available and enabled)
                    if (window.FaceDetector && this.enableFaceDetection !== false) {
                        try {
                            // Create canvas for face detection
                            const canvas = document.createElement('canvas');
                            canvas.width = imageData.width;
                            canvas.height = imageData.height;
                            const ctx = canvas.getContext('2d');
                            ctx.putImageData(imageData, 0, 0);

                            const faceResult = await window.FaceDetector.detect(canvas, {
                                minConfidence: 0.5,
                                inputSize: 224,
                            });

                            metadata.faceInfo = {
                                hasFace: faceResult.hasFace,
                                count: faceResult.count,
                                areaRatio: faceResult.areaRatio,
                            };
                        } catch (faceError) {
                            // Face detection failed, continue without it
                            console.warn('Face detection failed:', faceError.message);
                        }
                    }

                    // Feature extraction using extractFeatures from feature-extractor.js (v2 with metadata)
                    const features = extractFeatures(imageData, metadata);
                    // Both writes are gated together so featureCache and featureMetadata can never
                    // disagree about which paths they cover (the feature-cache store's frozen copy
                    // walks featureCache and looks each path up in featureMetadata).
                    if (useHostCache) {
                        this.featureCache.set(filePath, features);
                        const computeFileInfo = this.mediaFiles.find((f) => f.path === filePath);
                        if (computeFileInfo) {
                            this.featureMetadata.set(filePath, {
                                size: computeFileInfo.size,
                                mtime: computeFileInfo.mtimeMs || 0,
                            });
                        }
                    }
                    cleanup();
                    resolve(features);
                } catch (error) {
                    cleanup();
                    reject(error);
                }
            };

            if (isVideo) {
                const video = document.createElement('video');
                video.preload = 'metadata';
                video.muted = true;

                // G3: nothing here empties `src` (see _releaseVideo). Before, `seeked` emptied it ahead of the async
                // processImageData, whose face-detection await let the resulting `error` reject every video —
                // so every training-folder video failed and no training set with one could be cached.
                const onError = () => {
                    cleanup();
                    reject(new Error('Video load error'));
                };
                releaseOnTimeout = () => {
                    // Defensive: the timeout rejects right after this call, so an `error` still queued for the element
                    // could only no-op in onError (_releaseVideo itself fires none).
                    video.removeEventListener('error', onError);
                    this._releaseVideo(video);
                };

                video.addEventListener('loadeddata', () => {
                    video.currentTime = 0.1;
                });

                video.addEventListener('seeked', () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = 256;
                    canvas.height = 256;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(video, 0, 0, 256, 256);
                    const imageData = ctx.getImageData(0, 0, 256, 256); // a copy: the element can go now
                    const videoWidth = video.videoWidth;
                    const videoHeight = video.videoHeight;
                    // Detach before releasing: processImageData settles the promise later, so an `error`
                    // reaching onError now would reject a frame that was read successfully.
                    video.removeEventListener('error', onError);
                    this._releaseVideo(video);
                    processImageData(imageData, videoWidth, videoHeight);
                });

                video.addEventListener('error', onError, { once: true });

                video.src = MediaUrl.toMediaUrl(filePath);
            } else {
                const img = new Image();

                img.addEventListener('load', () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = 256;
                    canvas.height = 256;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, 256, 256);
                    const imageData = ctx.getImageData(0, 0, 256, 256);
                    processImageData(imageData, img.naturalWidth, img.naturalHeight);
                });

                img.addEventListener('error', () => {
                    cleanup();
                    reject(new Error('Image load error'));
                });

                if (this.isJxl(filePath)) {
                    this.decodeJxl(filePath)
                        .then((decoded) => {
                            if (!decoded.frames || decoded.frames.length === 0) {
                                cleanup();
                                reject(new Error('JXL decoded with no frames'));
                                return;
                            }
                            // Local, self-contained object URL: revoke as soon as the img loads/fails.
                            // (Do NOT use jxlFrameToObjectURL here — that set is revoked on media-display
                            //  cleanup and could revoke this in-flight extraction URL mid-load.)
                            const url = URL.createObjectURL(
                                new Blob([decoded.frames[0].pngBytes], { type: 'image/png' })
                            );
                            img.addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
                            img.addEventListener('error', () => URL.revokeObjectURL(url), { once: true });
                            img.src = url;
                        })
                        .catch((err) => {
                            cleanup();
                            reject(new Error('JXL decode failed: ' + (err && err.message ? err.message : err)));
                        });
                } else {
                    img.src = MediaUrl.toMediaUrl(filePath);
                }
            }
        });
    }

    getCombinedFeatures(filePath) {
        const features = this.featureCache.get(filePath);
        if (!features) return null;

        const combined = new Float32Array(576);
        combined.set(features, 0);

        const clipVector = this.clipCache.get(filePath);
        if (clipVector) {
            combined.set(clipVector, 64);
        }

        return Array.from(combined);
    }

    // True when CLIP is enabled and at least one current file lacks an in-memory CLIP vector.
    // Gates the lazy on-demand extraction trigger in handleSortBySimilarity's CLIP branch so a
    // repeat CLIP sort (vectors already in memory) does not needlessly reload the ~40s feature
    // cache. See docs/superpowers/specs/2026-06-25-extraction-timing-design.md (D3).
    clipVectorsNeedExtraction() {
        if (!this.enableClipFeatures) return false;
        return this.mediaFiles.some((f) => !this.clipCache.has(f.path));
    }

    // Active for a listed file, held for one the listing could not stat, else pruned (rating-data tail, member 1).
    async loadBulkRatedFile(statFailed = []) {
        this.bulkRated = new Map();
        this._heldBulkRated = new Map();
        this.bulkRatedPairs = new Set(); // session-only; starts empty on each folder load
        this._bulkRatedUnread = false;
        this._bulkRatedUnreadNote?.remove();
        if (!this.baseFolderPath) return;
        try {
            // A save of this folder still on its way would make this read older than the folder's last rating. This
            // folder only: an offline folder's write must not hold up the load of another one.
            await this._bulkRatedSaver.whenIdle(this.baseFolderPath);
            const result = await window.electronAPI.readBulkRatedFile(this.baseFolderPath);
            if (!result.success) throw new Error(result.error);
            if (!result.data) return;
            const validNames = new Set(this.mediaFiles.map((f) => f.name));
            const unstattable = new Set(statFailed);
            let pruned = false;
            for (const bucket of ['good', 'bad']) {
                for (const name of result.data[bucket] || []) {
                    if (validNames.has(name)) this.bulkRated.set(name, bucket);
                    else if (unstattable.has(name)) this._heldBulkRated.set(name, bucket);
                    else pruned = true;
                }
            }
            // `recovered`: main read the file's last whole copy because the file itself was torn (PR #87 review #2).
            // Written back now, so the file is whole again before the next crash can find it torn.
            if (pruned || result.recovered) await this.saveBulkRatedFile();
        } catch (err) {
            // "Never read" is not "no ratings": the next save would replace ratings that exist nowhere else.
            this._bulkRatedUnread = true;
            console.warn('Failed to load .bulk_rated.json:', err.message);
            window.electronAPI.logError?.(`Failed to read .bulk_rated.json of ${this.baseFolderPath}: ${err.message}`);
            this._bulkRatedUnreadNote = this.showNotification(
                `⚠️ Could not read the bulk ratings for ${this.currentFolderPath}. New ones will not be saved. To retry, open another folder and come back`,
                'warning',
                { sticky: true }
            );
        }
    }

    // Resolves once these ratings, or newer ones of this folder, have been attempted: a failed write warns and logs.
    // Never rejects.
    async saveBulkRatedFile() {
        if (!this.baseFolderPath) return;
        if (this._bulkRatedUnread) {
            if (!this._bulkRatedSaveWarning.warned) {
                this._bulkRatedSaveWarning.warned = true;
                this.showNotification(
                    `⚠️ This change was not saved: the ratings of ${this.currentFolderPath} could not be read`,
                    'warning'
                );
            }
            return;
        }
        const data = { version: 1, good: [], bad: [] };
        for (const [name, bucket] of new Map([...this._heldBulkRated, ...this.bulkRated])) {
            if (bucket === 'good') data.good.push(name);
            else if (bucket === 'bad') data.bad.push(name);
        }
        // Frozen at the request (PR #87 review #8): a save still in flight or queued when the user switches folder
        // fails, if it does, for the folder it was writing, and must not use up the next folder's warning.
        return this._bulkRatedSaver.request(this.baseFolderPath, {
            data,
            warning: this._bulkRatedSaveWarning,
            folderName: this.currentFolderPath,
        });
    }

    // The saver's write: one at a time per folder, so two saves cannot reach main in the wrong order.
    async _writeBulkRated(folder, { data, warning, folderName }) {
        let result;
        try {
            result = await window.electronAPI.writeBulkRatedFile(folder, data);
        } catch (err) {
            result = { success: false, error: err.message };
        }
        // These ratings exist nowhere else, so a failed write is said, once per folder visit (R-F8).
        if (!result?.success) {
            console.warn('Failed to save .bulk_rated.json:', result?.error);
            window.electronAPI.logError?.(`Failed to save .bulk_rated.json of ${folder}: ${result?.error}`);
            if (!warning.warned) {
                warning.warned = true;
                this.showNotification(`⚠️ Failed to save the bulk ratings for ${folderName}`, 'warning');
            }
        }
    }

    // Await one ML sort round-trip. Resolves when a sortComplete with a matching
    // sortRunId arrives (see handleMlWorkerMessage). The persistent mlWorker means we
    // can't use runSortingWorker's fresh-worker pattern — a pending resolver bridges it.
    runMlSort(allFeatures, runId) {
        return new Promise((resolve, reject) => {
            if (!this.mlWorker) {
                reject(new Error('ML worker not available'));
                return;
            }
            // Settle a superseded pending sort so its awaiter doesn't hang.
            if (this._mlSortReject) {
                this._mlSortReject(new Error('superseded'));
            }
            this._mlSortResolve = resolve;
            this._mlSortReject = reject;
            this.mlWorker.postMessage({
                type: 'getSortedOrder',
                data: { allFeatures, sortRunId: runId },
            });
        });
    }

    // Abort an in-flight prediction sort (folder change). The sort reads this.mediaFiles LIVE,
    // so leaving it running after a folder switch drives work against the NEW folder.
    // Bumping sortRunId alone is NOT enough: a stale sortComplete then `break`s without
    // resolving, so `await runMlSort` would hang forever and wedge BOTH sort paths (the
    // mutual-exclusion guard blocks similarity too). The pending promise must be settled.
    _abortInFlightPredictionSort(reason = 'folder changed') {
        this.sortRunId++;
        this.sortAbortController?.abort();
        const pendingReject = this._mlSortReject;
        this._mlSortResolve = null;
        this._mlSortReject = null;
        if (pendingReject) pendingReject(new Error(reason));
    }

    /**
     * Post a trainHistorical job and resolve on trainComplete. Replaces
     * trainFromHistoricalRatingsAndWait's callback+30s-timeout pairing; the manager owns the
     * decision to train at all, this owns only the round trip.
     *
     * Rejects — never resolves with a fabricated payload — when the worker doesn't reply in
     * time. ensureTrainedModel would otherwise record a crashed/hung worker's stale
     * this.mlStats/this.mlModelState as "trained on the current set" and cache it under the NEW
     * fingerprint: exactly the silently-wrong-model class this whole feature exists to prevent
     * (review round 1, Important 2). _safeLoadModelState/trainModel's caller already treat a
     * rejection as "rebuild" / an honest failure, so rejecting is a drop-in.
     *
     * The pending callback is matched by REFERENCE (`this._trainingCompleteCallback === cb`),
     * not truthiness. Ensuring this runs on EVERY sort (not just the first, per the CLIP-await
     * hoist) makes overlapping runs reachable: without the identity check, run A's stale 30s
     * timer — armed before A's own trainComplete arrived — would see run B's callback as merely
     * "truthy", null it, and resolve A's ALREADY-SETTLED promise a second time. B's genuine
     * trainComplete then finds the field null and settles nothing, and B's own timer's `if` is
     * now false too, so B's promise never settles — wedging isPredictionSorting permanently
     * (review round 1, Important 1). Clearing the timer inside `cb` means a reply that arrives
     * before the timeout leaves nothing dangling.
     */
    _runWorkerTraining(likedFeatures, dislikedFeatures, seed) {
        return new Promise((resolve, reject) => {
            const cb = (payload) => {
                clearTimeout(timer);
                resolve(payload);
            };
            this._trainingCompleteCallback = cb;
            this.mlWorker.postMessage({
                type: 'trainHistorical',
                data: { likedFeatures, dislikedFeatures, seed },
            });
            const timer = setTimeout(() => {
                if (this._trainingCompleteCallback === cb) {
                    this._trainingCompleteCallback = null;
                    reject(new Error('_runWorkerTraining: ML worker did not respond to trainHistorical within 30s'));
                }
            }, 30000);
        });
    }

    /**
     * Post an init with a cached model and resolve on initComplete. Same reject-on-timeout and
     * reference-identity treatment as _runWorkerTraining, and for the same reasons — a hung
     * worker must surface as a rebuild via _safeLoadModelState's catch, never as a fabricated
     * "the cached model loaded fine" result.
     */
    _runWorkerInit(modelState) {
        return new Promise((resolve, reject) => {
            const cb = (payload) => {
                clearTimeout(timer);
                resolve(payload);
            };
            this._initCompleteCallback = cb;
            this.mlWorker.postMessage({ type: 'init', data: { savedModel: modelState } });
            const timer = setTimeout(() => {
                if (this._initCompleteCallback === cb) {
                    this._initCompleteCallback = null;
                    reject(new Error('_runWorkerInit: ML worker did not respond to init within 10s'));
                }
            }, 10000);
        });
    }

    async requestPredictionScores() {
        if (!this.isMlEnabled || !this.mlWorker) return;

        // Only use cached features - background extraction handles the actual extraction
        // This prevents duplicate progress indicators and competing extraction processes
        const allFeatures = {};

        for (const file of this.mediaFiles) {
            const combined = this.getCombinedFeatures(file.path);
            if (combined) {
                allFeatures[file.name] = combined;
            }
        }

        if (Object.keys(allFeatures).length > 0) {
            this.mlWorker.postMessage({
                type: 'scoreAll',
                data: { allFeatures },
            });
        }
    }

    updatePredictionBadges() {
        // Only show badges when ML sorting is applied
        if (!this.showPredictionBadges || !this.isSortedByPrediction) {
            this.hidePredictionBadges();
            return;
        }

        // For single mode - update current media and hide compare badges
        if (!this.isCompareMode) {
            // Hide compare mode badges
            const leftBadge = document.getElementById('prediction-badge-left');
            const rightBadge = document.getElementById('prediction-badge-right');
            if (leftBadge) leftBadge.style.display = 'none';
            if (rightBadge) rightBadge.style.display = 'none';

            const currentFile = this.mediaFiles[this.currentIndex];
            if (currentFile) {
                const score = this.predictionScores.get(currentFile.path);
                this.displayPredictionBadge(score, 'single');
            }
        } else {
            // Hide single mode badge
            const singleBadge = document.getElementById('prediction-badge-single');
            if (singleBadge) singleBadge.style.display = 'none';

            // For compare mode - use stored references (may be ML-selected or currentIndex-based)
            const leftFile = this.compareLeftFile;
            const rightFile = this.compareRightFile;

            if (leftFile) {
                const leftScore = this.predictionScores.get(leftFile.path);
                this.displayPredictionBadge(leftScore, 'left');
            }
            if (rightFile) {
                const rightScore = this.predictionScores.get(rightFile.path);
                this.displayPredictionBadge(rightScore, 'right');
            }
        }
    }

    // Both Good / Both Bad live in the compare action bar (#compareActionBar) alongside the
    // floating Undo button. They appear only in AI-sorted compare (not tournament — which has
    // its own undo and tournament-aware Like/Dislike). Each button is toggled individually
    // because Undo, their sibling in the same bar, has a different visibility condition.
    updateBulkRateButtonsVisibility() {
        const show = this.isCompareMode && this.isSortedByPrediction && !this.isTournamentMode;
        const display = show ? 'inline-flex' : 'none';
        if (this.bothGoodBtn) this.bothGoodBtn.style.display = display;
        if (this.bothBadBtn) this.bothBadBtn.style.display = display;
    }

    displayPredictionBadge(score, position) {
        const containerId = `prediction-badge-${position}`;
        let badge = document.getElementById(containerId);

        if (score === undefined || score === null || !this.mlStats?.isReady) {
            if (badge) badge.style.display = 'none';
            return;
        }

        if (!badge) {
            badge = document.createElement('div');
            badge.id = containerId;
            badge.className = 'prediction-badge';

            // All three badges hang off .media-container (G2). They used to be appended into
            // the compare wrappers, which are content-sized and overflow:hidden — so on short
            // media the badge was clipped or covered the picture. Consequence to know: these
            // elements now OUTLIVE a render instead of being destroyed with the wrapper, so
            // every hide path must be explicit (updatePredictionBadges / hidePredictionBadges
            // already are).
            this.mediaContainer.appendChild(badge);
        }

        const percentage = Math.round(score * 100);
        badge.textContent = `${percentage}%`;
        badge.className = `prediction-badge ${score >= 0.6 ? 'high' : score >= 0.4 ? 'medium' : 'low'}`;
        badge.style.display = 'block';
    }

    hidePredictionBadges() {
        ['single', 'left', 'right'].forEach((pos) => {
            const badge = document.getElementById(`prediction-badge-${pos}`);
            if (badge) badge.style.display = 'none';
        });
    }

    updateSortPredictionButton() {
        if (!this.sortPredictionBtn) return;
        // Sorting is disabled in tournament mode — keep the button hidden even if ML events fire. Hidden over
        // an empty list too, as the chip is (G2 final review F10): a click there would train to sort nothing,
        // and the post-training refresh of a sort a folder change aborted would otherwise re-show it.
        if (this.isTournamentMode || this.mediaFiles.length === 0) {
            this.sortPredictionBtn.style.display = 'none';
            this._updateResortChip();
            return;
        }

        const isInitialized = this.mlWorker !== null;
        const isReady = this.mlStats?.isReady;
        const likesCount = this.mlStats?.positiveCount || 0;
        const dislikesCount = this.mlStats?.negativeCount || 0;

        // Button is always enabled if ML is enabled (initialization happens on click)
        this.sortPredictionBtn.disabled = false;
        this.sortPredictionBtn.style.display = this.isMlEnabled ? 'inline-flex' : 'none';

        // Update label based on state
        const labelEl = this.sortPredictionBtn.querySelector('.btn-label');
        if (this.isSortedByPrediction) {
            labelEl.textContent = 'Restore Order';
            this.sortPredictionBtn.title = 'Click to restore original order';
        } else if (!isInitialized) {
            // Not initialized yet - show generic label
            labelEl.textContent = 'Sort by Predicted';
            this.sortPredictionBtn.title = 'Click to initialize ML and sort by predicted preference';
        } else if (!isReady) {
            const needLikes = Math.max(0, 3 - likesCount);
            const needDislikes = Math.max(0, 3 - dislikesCount);
            labelEl.textContent = `Need ${needLikes}+ likes, ${needDislikes}+ dislikes`;
            this.sortPredictionBtn.title = 'Rate more files to enable prediction sorting';
        } else {
            labelEl.textContent = 'Sort by Predicted';
            this.sortPredictionBtn.title = 'Sort by predicted preference (learned from your ratings)';
        }
        this._updateResortChip();
    }

    // "↻ Re-sort · N new" (G2 spec § 8): visible only while the AI order is on screen and the training set
    // has changed since it was computed. Called from showMedia (every rating renders), from
    // updateSortPredictionButton, _onOrderChanged, and the batch / batch-undo branches that do not render.
    _updateResortChip() {
        if (!this.resortPredictionBtn) {
            return;
        }
        const count = LikeOrSkip.computeStaleCount(this.moveHistory, this._staleMark);
        const visible =
            count > 0 &&
            this.likeOrSkip.active &&
            this.isMlEnabled &&
            !this.isPredictionSorting &&
            !this.isTournamentMode &&
            this.mediaFiles.length > 0;
        this.resortPredictionBtn.style.display = visible ? 'inline-flex' : 'none';
        if (!visible) {
            return;
        }
        this.resortPredictionBtn.querySelector('.btn-label').textContent = `Re-sort · ${count} new`;
        this.resortPredictionBtn.title = `${LikeOrSkip.formatCount(count, 'rating')} since the last AI sort — re-sort to include them (retrains the model)`;
    }

    // Wait for an in-flight render to settle before applying a new order (G2 review): showMedia()
    // returns early on isLoading, so an order applied mid-render would paint the old file under the
    // new cursor. Capped — a stranded flag must not hold the sort (its card, its CLIP lease) forever.
    // Resolves true once everything it waits on settled, false when the cap was hit with one still running (PR #85
    // review #2). With includeFileOp it also waits out a file action (_fileOpInFlight), for the AI sort's apply
    // (G2 PR 1, Task 7). Every caller declines on false rather than commit under the render: the similarity apply,
    // both Restore Order paths, and the AI sort's apply, which fails the sort. An isLive that turns false ends the
    // wait at once (the AI sort's Cancel, fix round 1); the caller then classifies the result.
    async _waitForRenderIdle(maxMs = 2000, includeFileOp = false, isLive = null) {
        const busy = () => this.isLoading || this.mediaNavigationInProgress || (includeFileOp && this._fileOpInFlight);
        const start = Date.now();
        while (busy() && Date.now() - start < maxMs && !(isLive && !isLive())) {
            await new Promise((resolve) => setTimeout(resolve, 25));
        }
        return !busy();
    }

    async handleSortByPrediction({ resort = false } = {}) {
        // The chip re-sort (G2) acts only on the AI order it was shown for. First, ahead of the guards
        // below that notify (similarity sort running, ML disabled): a stale chip click does nothing.
        if (resort && !this.likeOrSkip.active) {
            return;
        }
        if (this.isTournamentMode) return;
        if (this.isPredictionSorting) return; // re-entrancy guard; Cancel is the abort affordance
        // A file action (G1 guard) is moving files: a reorder now would leave the screen and the cursor on
        // different files when it finishes (G2 review). Ahead of the two notices below, so a refused click
        // shows only this one. A folder load too: the sort checks it after every phase (isLive), so one started
        // during the load's tail cancelled itself at once (PR #86 close-out R2).
        if (this._refuseIfFileOpInFlight() || this._refuseIfFolderLoadInFlight()) {
            return;
        }
        // Mutual exclusion with the similarity sort — both share this.sortAbortController.
        if (this.isComputingHashes) {
            this.showNotification('⏳ Similarity sort in progress', 'info');
            return;
        }
        if (!this.isMlEnabled) {
            this.showNotification('ML prediction is disabled', 'warning');
            return;
        }

        // Toggle off — restore original order. Not for the re-sort chip (G2), which re-sorts in place. The protocol is
        // the similarity Restore Order's (PR #85 #21).
        if (this.isSortedByPrediction && !resort) {
            await this._restoreOriginalOrder('prediction');
            return;
        }

        // Training reads both folders, which main refuses until they are re-confirmed (G1). Stop
        // here — no worker, no CLIP lease, no training — rather than train on a failed scan.
        if (this._refuseIfNeedsRegrant(['like', 'dislike'], 'sort')) return;

        this.isPredictionSorting = true;
        // The AI order replaces a pending similarity order (G2 PR 1, A9), and a Show whose apply is in flight goes
        // stale: otherwise one could commit after this sort finished, over its order and its originalMediaFiles (F2).
        this._invalidateSimilarityRun();
        this.updateSortPredictionButton(); // the re-sort chip hides while a sort runs
        this.sortAbortController = new AbortController();
        const runId = ++this.sortRunId;
        const signal = this.sortAbortController.signal;
        // Live until a cancel, a newer sort or a folder load. Checked after every phase, not only the signal: a folder
        // switch empties the list and ends Phase 2 at its reset, and loadFolder aborts this sort only once the new
        // listing returns (PR #86 review #10: the collect loop then ran over the empty list).
        const isLive = () => !signal.aborted && runId === this.sortRunId && !this._folderLoadInFlight;
        // Cancel must also stop an in-progress background extraction (frees CPU).
        signal.addEventListener('abort', () => this.cancelBackgroundExtraction(), { once: true });
        this.updateSortProgress({ phase: 'Preparing…' }); // card visible before any await
        // One perf-log line per sort (G3 spec § 7), written by the finally below whatever the outcome.
        const sortPerf = { start: performance.now(), outcome: 'stopped', phases: [] };
        const timePhase = (name, startedAt, note) => sortPerf.phases.push([name, performance.now() - startedAt, note]);

        // Hold the CLIP model for the whole sort. The initClipModel() await below fixes
        // clipWorkerReady at the instant the sort starts; the lease is what keeps it true across
        // the training loop and the feature collection that follow, both of which call
        // extractClipEmbedding and both of which silently degrade to a zero CLIP half when an
        // idle-unload lands mid-flight. Released in the finally at the bottom.
        this._acquireClipLease();
        try {
            // Lazy ML init on first use. Awaiting both handshakes (rather than guessing at a
            // fixed delay) closes a real correctness gap, not just a timing one: the descriptor
            // ensureTrainedModel builds below depends on _mlWorkerVersions/
            // _featureExtractorVersion, which these two calls' replies populate — see
            // ml-training.js's `versionsKnown` gate for the belt-and-suspenders half of this fix,
            // which still applies even if a worker replies unusually slowly.
            if (!this.mlWorker || this.featureWorkers.length === 0) {
                const tInit = performance.now();
                await Promise.all([this.initializeMlWorker(), this.initializeFeaturePool()]);
                timePhase('mlInit', tInit);
            }
            // initializeMlWorker()'s own catch sets isMlEnabled=false and leaves mlWorker null
            // when Worker construction throws — the top-of-method guard already passed (ML was
            // enabled when this call STARTED), so this is the only place that catches "became
            // unavailable during lazy-init." Without this, ensureTrainedModel below would scan
            // and feature-extract BOTH training folders in full before _runWorkerTraining threw
            // on a null this.mlWorker.postMessage (review round 1, Minor).
            if (!this.isMlEnabled || !this.mlWorker) {
                this.showNotification('ML prediction is unavailable', 'warning');
                return;
            }
            // AWAIT the model load. Fired un-awaited, extractClipEmbedding returns null for
            // every file processed before clipWorkerReady flips, so the training set collected
            // below (now via ensureTrainedModel) would silently train on 576-dim vectors whose
            // CLIP half was all zeros. This now runs on EVERY sort, not just the first lazy-init:
            // clipUnloadTimer nulls the CLIP model after 30s idle, so a second sort in the same
            // session could otherwise find clipWorkerReady false again — and since
            // ensureTrainedModel now runs unconditionally, that would silently degrade (and
            // refuse to cache) an otherwise healthy session's model on every sort after the
            // first. initClipModel() is documented lazy and concurrent-safe, so re-awaiting an
            // already-loaded model here is cheap.
            if (this.enableClipFeatures) {
                const tClip = performance.now();
                this.updateSortProgress({ phase: 'Loading CLIP model…' });
                this.clipProgressSink = (percent) =>
                    this.updateSortProgress({
                        phase: 'Downloading CLIP model…',
                        current: percent,
                        total: 100,
                    });
                try {
                    await this.initClipModel();
                } finally {
                    this.clipProgressSink = null;
                }
                timePhase('clipLoad', tClip);
            }
            // Cancel stays clickable throughout the load above; it cannot interrupt the
            // in-flight IPC download, so it takes effect here instead.
            if (!isLive()) throw new Error('cancelled');

            // Phase 1 — load cached features (incremental + determinate + cancelable).
            // Once per folder visit (spec my call 4): a repeat sort in the same visit skips the ~40 s read.
            // Not "every file is in memory": a small folder browsed end to end would then never be read,
            // and a visit that has not tried to read never saves (D2).
            if (this.featureCacheStore.needsRead()) {
                const tLoad = performance.now();
                await this.loadFeatureCache({
                    signal,
                    onProgress: (current, total) =>
                        this.updateSortProgress({ phase: 'Loading cached features…', current, total }),
                });
                timePhase('sourceCacheLoad', tLoad);
            }
            if (!isLive()) throw new Error('cancelled');

            // The out-of-date mark (G2 spec § 8): the history BEFORE training reads the folders. A rating
            // made while the sort runs then counts as new even if training saw it — the hint may
            // overcount, never undercount. _onOrderChanged commits it when the result applies.
            this._pendingStaleMark = this.moveHistory.slice();
            // Ensure the worker holds a model trained on the CURRENT training set. The manager
            // decides whether that costs nothing (same session), a small read (model cache) or a
            // rebuild from cached vectors — the gate is the training set, not the source folder.
            const tTraining = performance.now();
            const training = await this.mlTraining.ensureTrainedModel({ signal });
            timePhase('training', tTraining, training.source);
            if (training.stats) this.mlStats = training.stats;
            this.updateSortPredictionButton();
            if (training.source !== 'skipped' && this.mlStats?.isReady) {
                this.showMlLearningIndicator(this.mlStats, training.source);
            }
            if (!isLive()) throw new Error('cancelled');
            if (!this.mlStats?.isReady) {
                this.showNotification(
                    `Need more ratings (${this.mlStats?.positiveCount || 0} likes, ${this.mlStats?.negativeCount || 0} dislikes)`,
                    'warning'
                );
                return;
            }

            // A re-sort (G2) keeps the snapshot from the first sort: the list on screen is already the AI
            // order, and copying it here would make Restore Order "restore" that.
            if (!resort) {
                this.originalMediaFiles = [...this.mediaFiles];
            }

            // Phase 2 — extract any missing features (drives the SAME card via the sink).
            const uncachedFiles = this.mediaFiles.filter((f) => !this.featureCache.has(f.path));
            if (uncachedFiles.length > 0) {
                const tExtract = performance.now();
                // No indeterminate priming needed: startBackgroundFeatureExtraction's head is
                // await-free, so it reaches showBackgroundExtractionProgress — and through it
                // this sink — synchronously, with a real cached/total count.
                this.extractionProgressSink = (current, total) =>
                    this.updateSortProgress({ phase: 'Extracting features…', current, total });
                try {
                    await this.startBackgroundFeatureExtraction();
                } finally {
                    this.extractionProgressSink = null;
                }
                timePhase('extract', tExtract);
            }
            if (!isLive()) throw new Error('cancelled');

            // Collect features.
            const allFeatures = {};
            for (const file of this.mediaFiles) {
                const combined = this.getCombinedFeatures(file.path);
                if (combined) allFeatures[file.name] = combined;
            }
            if (Object.keys(allFeatures).length === 0) {
                this.showNotification('Could not extract features from any files', 'error');
                return;
            }

            // Phase 3 — sort (awaitable, stale-guarded).
            this.updateSortProgress({ phase: 'Sorting…' });
            const tSort = performance.now();
            const result = await this.runMlSort(allFeatures, runId);
            timePhase('sort', tSort);
            // Let an in-flight render or file action settle first (G2 final review F4; G2 PR 1, Task 7): an order
            // applied under a loading file leaves the screen on one file while currentIndex names another, and the
            // next rating key moves the unseen one. Never applied past the cap: the sort fails and asks for a
            // re-run. A cancel, a newer sort or a folder load ends the wait at once (fix round 1) and wins below;
            // a folder load counts from its start, because _switchToFolderNow empties the list and clears isLoading
            // before the load's listing await aborts this sort. Then check staleness and apply with no await in
            // between. No order check is needed: Tournament entry, the similarity sort and Restore Order all refuse
            // while this sort runs, and a folder load aborts it.
            const AI_APPLY_WAIT_MS = 30_000;
            if (this.isLoading || this.mediaNavigationInProgress || this._fileOpInFlight) {
                this.updateSortProgress({ phase: 'Waiting for the file to load…' });
            }
            const settled = await this._waitForRenderIdle(AI_APPLY_WAIT_MS, true, isLive);
            if (!isLive()) throw new Error('cancelled');
            if (!settled) throw new Error('a file is still loading — sort again');
            this.applyPredictionSortResult(result, { resort });
            sortPerf.outcome = 'done';
        } catch (err) {
            if (signal.aborted || err.message === 'cancelled') {
                sortPerf.outcome = 'cancelled';
                this.showNotification('Sorting cancelled', 'info');
            } else {
                sortPerf.outcome = 'failed';
                console.error('Error sorting by prediction:', err);
                this.showNotification(`Could not sort: ${err.message}`, 'warning');
            }
        } finally {
            this.clearProgressNotification();
            this.sortAbortController = null;
            this.isPredictionSorting = false;
            this._pendingStaleMark = null;
            this.updateSortPredictionButton(); // hides itself over an emptied list (a folder change aborted us)
            this.extractionProgressSink = null;
            this.clipProgressSink = null;
            // Last out restarts the 30 s idle window, so a cancelled or thrown sort reclaims the
            // model exactly like a completed one.
            this._releaseClipLease();
            this._logSortPerf(sortPerf);
        }
    }

    // One perf-log line per sort run: the AI sort's (G3 spec § 7, from handleSortByPrediction's finally; read back
    // beside the "ML training:" line the training phase writes) and the similarity sort's (G2 spec A2, from
    // handleSortBySimilarity's finally). The outcome, the total, each phase that ran, and the file count. The
    // label defaults to "AI sort"; the count to the live list, which the similarity sort replaces with its
    // snapshot's length.
    _logSortPerf(perf) {
        try {
            const ms = (v) => `${Math.round(v)}ms`;
            const parts = perf.phases.map(([name, v, note]) => `${name}=${ms(v)}${note ? ` (${note})` : ''}`);
            parts.push(`files=${perf.files ?? this.mediaFiles.length}`);
            window.electronAPI.logPerf?.(
                `${perf.label ?? 'AI sort'}: outcome=${perf.outcome} total=${ms(performance.now() - perf.start)} | ${parts.join(' | ')}`
            );
        } catch (_err) {
            // Diagnostics only — the log line must never turn a finished sort into an error.
        }
    }

    async applyBulkRating(bucket) {
        // Drop a re-entrant press: otherwise a fast double D/F or a double-click re-rates the SAME
        // on-screen pair before it changes — duplicate bulkRated writes plus two moveHistory entries
        // for one user action. mediaNavigationInProgress covers the render; _fileOpInFlight (G1)
        // covers the earlier saveBulkRatedFile await, which nothing guarded, and any other file
        // action in flight.
        if (
            !this.isSortedByPrediction ||
            !this.isCompareMode ||
            this.mediaNavigationInProgress ||
            this._fileOpInFlight ||
            this._folderLoadInFlight ||
            this._tournamentPromptOpen()
        ) {
            return;
        }
        const left = this.compareLeftFile;
        const right = this.compareRightFile;
        if (!left || !right) return;

        this._fileOpInFlight = true;
        try {
            const bulkFiles = [];
            for (const f of [left, right]) {
                const previous = this.bulkRated.get(f.name);
                bulkFiles.push(previous ? { name: f.name, previous } : { name: f.name });
                this.bulkRated.set(f.name, bucket);
            }

            await this.saveBulkRatedFile();

            // Suppress re-showing this exact combo (spec G3 D1). Session-only.
            this.bulkRatedPairs.add(this.bulkPairKey(left.name, right.name));

            this.moveHistory.push({
                bothGood: bucket === 'good',
                bothBad: bucket === 'bad',
                bulkFiles,
                // Current pair index. showMedia() no longer advances it (the rated pair drops out of
                // computeValidComparePairs and the next pair slides into this same index) — but the user
                // may still navigate away with prev/next before undoing, so this remains a real restore point.
                prevPairIndex: this.mlComparePairIndex,
            });

            // The rated pair dropped out of the valid list — clamp the cursor into the now-shorter list
            // so the "Pair N of M" count and the selected pair stay coherent (rating the last valid pair
            // would otherwise leave the cursor past the end). prevPairIndex above keeps undo exact.
            this.mlComparePairIndex = Math.min(
                this.mlComparePairIndex,
                Math.max(0, this.computeValidComparePairs().length - 1)
            );

            this.showNotification(
                bucket === 'good' ? '👍 Both files marked good' : '👎 Both files marked bad',
                'success'
            );

            this.showMedia();
        } finally {
            this._fileOpInFlight = false;
        }
    }

    async handleBothGood() {
        await this.applyBulkRating('good');
    }

    async handleBothBad() {
        await this.applyBulkRating('bad');
    }

    /**
     * Extract features from currently displayed media element (single mode)
     */
    async extractFeaturesFromDisplayedMedia() {
        return this.extractFeaturesFromMediaElement(this.currentMedia);
    }

    /**
     * Extract features from a media element (image or video)
     */
    async extractFeaturesFromMediaElement(mediaElement) {
        if (!mediaElement) return null;

        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext('2d');

        if (mediaElement.tagName === 'VIDEO') {
            // Draw current video frame
            ctx.drawImage(mediaElement, 0, 0, 256, 256);
        } else if (mediaElement.tagName === 'IMG') {
            // Draw image
            ctx.drawImage(mediaElement, 0, 0, 256, 256);
        } else {
            return null;
        }

        const imageData = ctx.getImageData(0, 0, 256, 256);
        return extractFeatures(imageData);
    }

    /**
     * Prioritize feature extraction for currently displayed files
     * Called after showing media to ensure features are ready for rating
     */
    async prioritizeDisplayedFilesExtraction() {
        // Skip silently if ML not initialized yet (will be initialized when user clicks sort button)
        if (!this.isMlEnabled || this.featureWorkers.length === 0) {
            return;
        }

        const filesToExtract = [];

        if (this.isCompareMode) {
            // Compare mode: extract for both displayed files
            if (this.compareLeftFile && !this.featureCache.has(this.compareLeftFile.path)) {
                filesToExtract.push({ file: this.compareLeftFile, media: this.leftMedia, side: 'left' });
            }
            if (this.compareRightFile && !this.featureCache.has(this.compareRightFile.path)) {
                filesToExtract.push({ file: this.compareRightFile, media: this.rightMedia, side: 'right' });
            }
        } else {
            // Single mode: extract for current file
            const currentFile = this.mediaFiles[this.currentIndex];
            if (currentFile && !this.featureCache.has(currentFile.path)) {
                filesToExtract.push({ file: currentFile, media: this.currentMedia, side: 'single' });
            }
        }

        if (filesToExtract.length === 0) return;

        console.log(`[ML Debug] Prioritizing extraction for ${filesToExtract.length} displayed file(s)`);

        // The folder visit these files belong to: a result that lands after a folder change is dropped.
        const visit = this.featureCacheStore.visit;

        // Extract from displayed media elements directly (faster than loading from disk)
        for (const { file, media, side } of filesToExtract) {
            if (media && (media.complete || media.readyState >= 2)) {
                try {
                    const features = await this.extractFeaturesFromMediaElement(media);
                    if (features && this.featureCacheStore.putFeature(visit, file.path, features)) {
                        console.log(`[ML Debug] Priority extraction complete for ${side}: ${file.name}`);
                    }
                } catch (err) {
                    console.warn(`[ML Debug] Priority extraction failed for ${side}:`, err);
                }
            } else {
                // Media not ready yet, queue for background extraction with high priority
                try {
                    const imageData = await this.loadMediaAsImageData(file.path);
                    if (!this.featureCacheStore.isCurrent(visit)) {
                        return;
                    }
                    await this.enqueueFeatureExtraction(file.path, imageData, 0, visit); // Priority 0 = highest
                    console.log(`[ML Debug] Queued priority extraction for ${side}: ${file.name}`);
                } catch (err) {
                    console.warn(`[ML Debug] Could not queue extraction for ${side}:`, err);
                }
            }
        }
    }

    // ==================== FEATURE EXTRACTION WORKER POOL ====================

    /**
     * Initialize the feature extraction worker pool.
     *
     * Returns a promise that settles once the version probe's reply lands, the probe worker
     * errors, or a timeout elapses (or immediately if there is no probe to answer, or
     * construction failed) — see initializeMlWorker's doc comment for why a caller needs this:
     * `_featureExtractorVersion` feeds ensureTrainedModel's fingerprint, and this is the only
     * place that ever sets it.
     *
     * Task 9 review round 2 (the Important finding in that round): the FIRST version of this fix
     * only resolved on a real reply or an immediate setup failure. If the probe worker
     * (featureWorkers[0]) raised a runtime `error` before answering `getVersion` — a script
     * fetch/parse failure, a top-level throw in feature-worker.js/feature-extractor.js — nothing
     * ever settled this promise: handleFeatureWorkerError respawns a NEW worker object but never
     * re-arms the version probe, and the probe's own message listener stays bound to the now-
     * terminated one. That hung handleSortByPrediction's `await Promise.all([...])` forever,
     * wedging isPredictionSorting so every LATER AI-sort press became a silent no-op — strictly
     * worse than the pre-fix 100ms guess, which at least let the sort proceed in the degraded
     * (uncached) mode this class already supports elsewhere. Fixed by settling on the probe's
     * OWN error too (see _probeFeatureVersion) and by an overall timeout below (covers a worker
     * that hangs without ever raising `error`), while still making one best-effort attempt to
     * re-probe the respawned worker so a LATER sort in the same session can still pick up a real
     * version instead of being stuck at the degraded default (uncached, every sort retrains —
     * see ml-training.js's `versionsKnown` gate) for the rest of the session.
     */
    initializeFeaturePool() {
        console.log('[ML Debug] initializeFeaturePool called');
        // Terminate any existing workers
        this.shutdownFeaturePool();

        return new Promise((resolve) => {
            let settled = false;
            const settle = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timeoutId);
                resolve();
            };
            // Backstop for a probe that neither replies NOR raises `error` (e.g. it hangs before
            // its own message handler is ready). 5s is generous for a trivial, no-computation
            // reply — this never gates the happy path, which settles on the real reply whenever
            // it arrives, however long that legitimately takes.
            const timeoutId = setTimeout(settle, 5000);

            try {
                for (let i = 0; i < this.featureWorkerCount; i++) {
                    const worker = new Worker('feature-worker.js');
                    worker.busy = false;
                    worker.index = i;

                    worker.onmessage = (e) => this.handleFeatureWorkerMessage(i, e.data);
                    worker.onerror = (err) => this.handleFeatureWorkerError(i, err);

                    this.featureWorkers.push(worker);
                }

                // One-shot version probe: feature-worker.js answers `getVersion` with the
                // FEATURE_VERSION that feature-extractor.js actually compiled with, so the training
                // fingerprint never re-declares it. (FEATURE_CACHE_VERSION does not move with it — they are 4
                // and 2 — which is why both are fingerprinted.)
                const probe = this.featureWorkers[0];
                if (probe) {
                    this._probeFeatureVersion(probe, settle, false);
                } else {
                    settle(); // featureWorkerCount is 0 — nothing will ever reply
                }

                console.log(`[ML Debug] Feature extraction pool initialized with ${this.featureWorkerCount} workers`);

                // The feature cache's 30 s autosave runs for as long as the pool does.
                this.featureCacheStore.startAutoSave();
            } catch (err) {
                console.warn('[ML Debug] Failed to initialize feature workers:', err);
                settle(); // construction failed — nothing will ever reply
            }
        });
    }

    /**
     * One probe attempt for FEATURE_VERSION against `worker` (normally featureWorkers[0], or its
     * respawn). `settle` always runs when `worker` raises `error` — a crashed probe must never
     * hang initializeFeaturePool's promise. `isRetry` bounds the recovery attempt to exactly one
     * extra try against a respawned worker, not unbounded recursion tailing
     * handleFeatureWorkerError's own (separately owned, intentionally untouched) respawn loop: if
     * the retry ALSO errors, `settle` has already run and the overall timeout in
     * initializeFeaturePool is the only remaining backstop. Does not modify
     * handleFeatureWorkerError itself — only observes its result (the `this.featureWorkers[0]`
     * it leaves behind) and, once, re-arms the probe against whatever that is.
     */
    _probeFeatureVersion(worker, settle, isRetry) {
        const onVersion = (e) => {
            if (e.data?.type === 'version') {
                this._featureExtractorVersion = e.data.version || 0;
                worker.removeEventListener('message', onVersion);
                settle();
            }
        };
        worker.addEventListener('message', onVersion);
        worker.postMessage({ type: 'getVersion', data: {} });

        const outerOnError = worker.onerror;
        worker.onerror = (err) => {
            outerOnError?.(err); // preserve the normal respawn (handleFeatureWorkerError)
            worker.removeEventListener('message', onVersion);
            settle(); // idempotent — never hang the caller on a crashed probe
            if (!isRetry) {
                // Best-effort recovery for the common case (a one-off crash that respawns
                // cleanly): give the respawned worker ONE chance to answer, purely so a LATER
                // sort in this same session can capture a real _featureExtractorVersion instead
                // of being stuck at the degraded default. Does not affect this call's own
                // settlement, already triggered above.
                const respawned = this.featureWorkers[0];
                if (respawned && respawned !== worker) this._probeFeatureVersion(respawned, settle, true);
            }
            // Deliberately not restored to `outerOnError` afterward: on any FUTURE crash of this
            // exact worker object (rare — only reachable if this retry's own target survives and
            // later errors again), this same handler runs again, but every step in it is already
            // idempotent (settle(), a redundant removeEventListener, `isRetry` gating out a
            // further retry) except outerOnError itself, which is exactly the respawn every OTHER
            // worker's crash already gets. Benign, not a correctness issue — simpler than
            // rewinding onerror mid-dispatch to save a handful of no-op calls in a rare path.
        };
    }

    // ==================== CLIP FEATURES (Main Process IPC) ====================

    async initClipModel() {
        if (!this.enableClipFeatures) return;
        if (!window.electronAPI.loadClipModel) return;

        // The model is being DEMANDED here, so any pending idle-unload is stale by definition.
        // This is what makes the await at the head of a prediction sort mean something: without
        // it, a timer armed by an extraction that finished <30 s earlier survives this call and
        // fires mid-sort, flipping clipWorkerReady false for the rest of the training loop.
        // Clearing here covers every demand site at once; the lease below covers a timer armed
        // AFTER this point (an extraction that completes while the sort is still running).
        if (this.clipUnloadTimer !== null) {
            clearTimeout(this.clipUnloadTimer);
            this.clipUnloadTimer = null;
        }

        // G1 task 6 review round 1 (Minor): this now runs before EVERY sort, not just the
        // first (the CLIP-await hoist), and loadClipModel() resolves {success:true} immediately
        // when the model is already loaded. Without this flag, a healthy multi-sort session
        // would show "CLIP model loaded" on every single sort — and the sort-progress card is
        // itself a `.notification` the 5-deep eviction cap can reclaim, so each redundant toast
        // nudges the card closer to being evicted mid-sort. The failure/unavailable toasts below
        // are left unconditional: those represent a NEW problem each time, not "still fine."
        const alreadyReady = this.clipWorkerReady;

        // Listen for download progress (returns cleanup function)
        let removeProgressListener;
        if (window.electronAPI.onClipDownloadProgress) {
            removeProgressListener = window.electronAPI.onClipDownloadProgress((data) => {
                this.clipModelDownloading = true;
                // Sink first and unthrottled: when a prediction sort owns the operation it
                // renders this as a determinate bar, where every-10%-only reads as a stall.
                this.clipProgressSink?.(data.progress);
                if (data.progress % 10 === 0) {
                    this.showNotification(`Downloading CLIP model... ${data.progress}%`, 'info');
                }
            });
        }

        try {
            const result = await window.electronAPI.loadClipModel();
            this.clipModelDownloading = false;
            if (result.success) {
                this.clipWorkerReady = true;
                if (!alreadyReady) {
                    this.showNotification('CLIP model loaded', 'success');
                }
            } else {
                this.clipWorkerReady = false;
                console.error('CLIP model failed to load:', result.error);
                this.showNotification('CLIP model unavailable — using basic features only', 'warning');
            }
        } catch (err) {
            this.clipWorkerReady = false;
            this.clipModelDownloading = false;
            console.error('CLIP model init error:', err.message);
            this.showNotification('CLIP model unavailable — using basic features only', 'warning');
        } finally {
            if (removeProgressListener) {
                removeProgressListener();
            }
        }
    }

    async extractClipEmbedding(filePath, _imageData = null) {
        if (!this.clipWorkerReady || !this.enableClipFeatures) {
            return null;
        }

        const isVideo = /\.(mp4|webm|mov)$/i.test(filePath);

        if (isVideo) {
            return this.extractClipFromVideo(filePath);
        }

        if (this.isJxl(filePath)) {
            try {
                const decoded = await this.decodeJxl(filePath);
                if (!decoded.frames || decoded.frames.length === 0) {
                    return null;
                }
                // Send a COPY of the cached frame-0 PNG bytes (no transfer — display still needs them).
                const result = await window.electronAPI.extractClipEmbeddingFromBuffer(decoded.frames[0].pngBytes);
                if (result.success) {
                    return new Float32Array(result.embedding);
                }
                console.warn('CLIP extraction failed (jxl):', result.error);
                return null;
            } catch (err) {
                console.warn('CLIP extraction error (jxl):', err.message);
                return null;
            }
        }

        try {
            const result = await window.electronAPI.extractClipEmbedding(filePath);
            if (result.success) {
                return new Float32Array(result.embedding);
            }
            console.warn('CLIP extraction failed:', result.error);
            return null;
        } catch (err) {
            console.warn('CLIP extraction error:', err.message);
            return null;
        }
    }

    async extractClipFromVideo(filePath) {
        if (!window.electronAPI.extractKeyframes) return null;

        try {
            const result = await window.electronAPI.extractKeyframes(filePath, 20);
            if (!result.success || !result.framePaths || result.framePaths.length === 0) {
                return null;
            }

            const batchResult = await window.electronAPI.extractClipEmbeddingBatch(result.framePaths);

            // Clean up temp files
            if (result.tempDir) {
                window.electronAPI.cleanupKeyframes(result.tempDir).catch(() => {});
            }

            if (batchResult.success) {
                return new Float32Array(batchResult.embedding);
            }
            return null;
        } catch (err) {
            console.warn('Video CLIP extraction failed:', err.message);
            return null;
        }
    }

    /**
     * Shutdown the feature extraction worker pool
     */
    shutdownFeaturePool() {
        this.featureCacheStore.stopAutoSave();
        this.cancelBackgroundExtraction();

        for (const worker of this.featureWorkers) {
            try {
                worker.terminate();
            } catch (_e) {
                // Ignore termination errors
            }
        }

        this.featureWorkers = [];
        this.featureTaskQueue = [];

        // Reject all pending tasks
        for (const [_taskId, task] of this.featurePendingTasks) {
            task.reject(new Error('Worker pool shutdown'));
        }
        this.featurePendingTasks.clear();
    }

    /**
     * Handle message from a feature extraction worker
     * @param {number} workerIndex - Index of the worker
     * @param {Object} message - Message from worker
     */
    handleFeatureWorkerMessage(workerIndex, message) {
        const worker = this.featureWorkers[workerIndex];
        if (!worker) return;

        switch (message.type) {
            case 'result': {
                const task = this.featurePendingTasks.get(message.id);
                if (task) {
                    // Into the cache only for the folder visit the task was queued in: a result that arrives after
                    // a folder change is dropped (T1), though its caller still gets the vector.
                    const features = new Float32Array(message.features);
                    this.featureCacheStore.putFeature(task.visit, task.filePath, features);
                    task.resolve(features);
                    this.featurePendingTasks.delete(message.id);
                }

                worker.busy = false;
                this.dispatchNextFeatureTask();
                break;
            }

            case 'error': {
                const task = this.featurePendingTasks.get(message.id);
                if (task) {
                    if (task.retries < 2) {
                        // Retry the task
                        task.retries++;
                        this.featureTaskQueue.unshift(task);
                        console.warn(`Retrying feature extraction for ${task.filePath} (attempt ${task.retries + 1})`);
                    } else {
                        task.reject(new Error(message.message));
                    }
                    this.featurePendingTasks.delete(message.id);
                }

                worker.busy = false;
                this.dispatchNextFeatureTask();
                break;
            }

            case 'progress':
                // Progress from batch operations (not used for single extractions)
                break;
        }
    }

    /**
     * Handle error from a feature extraction worker
     * @param {number} workerIndex - Index of the worker
     * @param {Error} error - Error object
     */
    handleFeatureWorkerError(workerIndex, error) {
        console.error(`Feature worker ${workerIndex} error:`, error);

        // Respawn the crashed worker
        try {
            const oldWorker = this.featureWorkers[workerIndex];
            if (oldWorker) {
                oldWorker.terminate();
            }

            const newWorker = new Worker('feature-worker.js');
            newWorker.busy = false;
            newWorker.index = workerIndex;
            newWorker.onmessage = (e) => this.handleFeatureWorkerMessage(workerIndex, e.data);
            newWorker.onerror = (err) => this.handleFeatureWorkerError(workerIndex, err);

            this.featureWorkers[workerIndex] = newWorker;
            console.log(`Feature worker ${workerIndex} respawned`);

            this.dispatchNextFeatureTask();
        } catch (err) {
            console.error(`Failed to respawn feature worker ${workerIndex}:`, err);
        }
    }

    /**
     * Calculate priority for a file based on distance from current index
     * Lower value = higher priority
     * @param {number} fileIndex - Index of the file in mediaFiles
     * @returns {number} Priority value
     */
    calculateFeaturePriority(fileIndex) {
        const distance = Math.abs(fileIndex - this.currentIndex);
        // Slightly prefer forward direction
        const direction = fileIndex >= this.currentIndex ? 0 : 1;
        return distance * 2 + direction;
    }

    /**
     * Enqueue a file for feature extraction
     * @param {string} filePath - Path to the file
     * @param {ImageData} imageData - Extracted image data
     * @param {number} priority - Priority value (lower = higher priority)
     * @param {object} [visit] - The folder visit the work started in; its result is cached only while it is current
     * @returns {Promise<Float32Array>} Promise resolving to features
     */
    enqueueFeatureExtraction(filePath, imageData, priority, visit = this.featureCacheStore.visit) {
        // Check cache first
        if (this.featureCache.has(filePath)) {
            return Promise.resolve(this.featureCache.get(filePath));
        }

        const taskId = ++this.featureTaskIdCounter;

        return new Promise((resolve, reject) => {
            const task = {
                id: taskId,
                filePath,
                imageData,
                priority,
                visit,
                retries: 0,
                resolve,
                reject,
            };

            // Insert into priority queue (sorted by priority)
            const insertIndex = this.featureTaskQueue.findIndex((t) => t.priority > priority);
            if (insertIndex === -1) {
                this.featureTaskQueue.push(task);
            } else {
                this.featureTaskQueue.splice(insertIndex, 0, task);
            }

            this.dispatchNextFeatureTask();
        });
    }

    /**
     * Dispatch the next task to an available worker
     */
    dispatchNextFeatureTask() {
        if (this.featureTaskQueue.length === 0) return;

        // Find an available worker
        const availableWorker = this.featureWorkers.find((w) => !w.busy);
        if (!availableWorker) return;

        const task = this.featureTaskQueue.shift();
        availableWorker.busy = true;

        this.featurePendingTasks.set(task.id, task);

        // Send to worker
        availableWorker.postMessage({
            type: 'extract',
            data: {
                id: task.id,
                pixels: task.imageData.data,
                width: task.imageData.width,
                height: task.imageData.height,
            },
        });
    }

    /**
     * Cancel all pending feature extractions
     */
    cancelPendingFeatureExtractions() {
        // Clear the queue
        for (const task of this.featureTaskQueue) {
            task.reject(new Error('Extraction cancelled'));
        }
        this.featureTaskQueue = [];

        // In-flight tasks are not cancelled: they complete, and handleFeatureWorkerMessage drops a result whose
        // folder visit has ended.
    }

    /**
     * Load media file and extract ImageData for worker processing
     * @param {string} filePath - Path to the media file
     * @returns {Promise<ImageData>} Promise resolving to ImageData
     */
    loadMediaAsImageData(filePath) {
        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                reject(new Error('Media load timeout'));
            }, 15000);

            const cleanup = () => clearTimeout(timeout);

            const processMedia = (mediaElement) => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = 256;
                    canvas.height = 256;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(mediaElement, 0, 0, 256, 256);
                    const imageData = ctx.getImageData(0, 0, 256, 256);
                    cleanup();
                    resolve(imageData);
                } catch (err) {
                    cleanup();
                    reject(err);
                }
            };

            const isVideo = /\.(mp4|webm|mov)$/i.test(filePath);

            if (isVideo) {
                const video = document.createElement('video');
                video.preload = 'metadata';
                video.muted = true;

                video.addEventListener('loadeddata', () => {
                    video.currentTime = 0.1;
                });

                video.addEventListener('seeked', () => {
                    processMedia(video);
                    video.src = '';
                });

                video.addEventListener('error', () => {
                    cleanup();
                    reject(new Error('Video load error'));
                });

                video.src = MediaUrl.toMediaUrl(filePath);
            } else {
                const img = new Image();

                img.addEventListener('load', () => {
                    processMedia(img);
                });

                img.addEventListener('error', () => {
                    cleanup();
                    reject(new Error('Image load error'));
                });

                if (this.isJxl(filePath)) {
                    this.decodeJxl(filePath)
                        .then((decoded) => {
                            if (!decoded.frames || decoded.frames.length === 0) {
                                cleanup();
                                reject(new Error('JXL decoded with no frames'));
                                return;
                            }
                            // Local, self-contained object URL: revoke as soon as the img loads/fails.
                            // (Do NOT use jxlFrameToObjectURL here — that set is revoked on media-display
                            //  cleanup and could revoke this in-flight extraction URL mid-load.)
                            const url = URL.createObjectURL(
                                new Blob([decoded.frames[0].pngBytes], { type: 'image/png' })
                            );
                            img.addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
                            img.addEventListener('error', () => URL.revokeObjectURL(url), { once: true });
                            img.src = url;
                        })
                        .catch((err) => {
                            cleanup();
                            reject(new Error('JXL decode failed: ' + (err && err.message ? err.message : err)));
                        });
                } else {
                    img.src = MediaUrl.toMediaUrl(filePath);
                }
            }
        });
    }

    // `signal` (G2 PR 1, R-F3b; the similarity sort's CLIP branch passes its run's) works as in handleSortByPrediction:
    // the cache load takes it, an abort seen after an await starts nothing more, and an abort while the extraction
    // runs cancels it. A cold-start model download cannot be interrupted (the IPC is in flight): an abort during it
    // takes effect once it resolves. Without a signal the kickoff behaves as before.
    async kickoffBackgroundExtractionIfEnabled({ signal } = {}) {
        if (!this.enableClipFeatures) return;
        // No folder loaded → nothing to extract. Defensive: the lazy CLIP-sort caller already
        // gates on clipVectorsNeedExtraction() (false for an empty folder), so this guards any
        // future caller and avoids a surprise ~87 MB model download with nothing on screen.
        if (this.mediaFiles.length === 0) return;
        try {
            // Fire immediately, before the awaited cache-load / model-load, so the
            // otherwise-silent kickoff window (and the kickoff-never-fired failure
            // class) is visible. Transient info toast (auto-dismisses in 2s).
            this.showNotification('⏳ Starting feature extraction…', 'info');
            if (this.featureWorkers.length === 0) {
                this.initializeFeaturePool();
            }
            // loadFolder() clears featureCache/clipCache/featureMetadata; rehydrate from
            // disk before extraction so cached entries are honored on every folder switch.
            await this.loadFeatureCache({ signal });
            if (signal?.aborted) return;
            // Await CLIP model load so extraction sees clipWorkerReady === true. Without
            // this, on cold start (first 87 MB download) every extractClipEmbedding call
            // returns null while the IPC is in flight and the run silently completes
            // with zero CLIP vectors.
            if (!this.clipWorkerReady) {
                await this.initClipModel();
                if (signal?.aborted) {
                    // initClipModel cleared any pending unload, and the extraction skipped here holds this path's
                    // only re-arm (its tail). The similarity run holds no lease, so without this a Cancel or a folder
                    // switch during the load would keep the model resident for the session (PR #85 review #10).
                    // _scheduleClipUnload refuses while a lease is held.
                    this._scheduleClipUnload();
                    return;
                }
            }
            // Only while this extraction runs: removed once it settles, so a later abort cancels nothing unrelated.
            const onAbort = () => this.cancelBackgroundExtraction();
            signal?.addEventListener('abort', onAbort, { once: true });
            try {
                await this.startBackgroundFeatureExtraction();
            } finally {
                signal?.removeEventListener('abort', onAbort);
            }
        } catch (err) {
            if (window.electronAPI?.logError) {
                window.electronAPI.logError(`Background extraction failed: ${err?.message ?? err}`);
            }
        }
    }

    /**
     * Start background feature extraction for all uncached files
     */
    async startBackgroundFeatureExtraction() {
        if (this.featureWorkers.length === 0 || this.mediaFiles.length === 0) {
            return;
        }

        // Cancel any pending CLIP unload — extraction is restarting, keep the model loaded
        if (this.clipUnloadTimer !== null) {
            clearTimeout(this.clipUnloadTimer);
            this.clipUnloadTimer = null;
        }

        // Cancel any existing background extraction
        this.cancelBackgroundExtraction();

        this.isBackgroundExtracting = true;
        this.backgroundExtractionAbort = new AbortController();
        this.extractionStartTime = Date.now();
        this.extractionCompletionTimes = [];
        const runId = ++this.extractionRunId;
        // The folder visit this run extracts for. extractionRunId alone does not cover a folder change:
        // cancelBackgroundExtraction does not bump it.
        const visit = this.featureCacheStore.visit;

        // Get files that need extraction (not in cache, or missing CLIP)
        const filesToProcess = this.mediaFiles
            .map((file, index) => ({ file, index }))
            .filter(({ file }) => {
                const hasFeatures = this.featureCache.has(file.path);
                const hasClip = !this.enableClipFeatures || this.clipCache.has(file.path);
                return !hasFeatures || !hasClip;
            });

        if (filesToProcess.length === 0) {
            this.isBackgroundExtracting = false;
            this.hideBackgroundExtractionProgress();
            this.showNotification(`All ${this.mediaFiles.length} features loaded from cache`, 'success');
            return;
        }

        // Sort by priority (distance from current index)
        filesToProcess.sort((a, b) => this.calculateFeaturePriority(a.index) - this.calculateFeaturePriority(b.index));

        const cachedCount = this.mediaFiles.length - filesToProcess.length;
        let completedCount = cachedCount;
        const totalCount = this.mediaFiles.length;

        // Show progress with cache info
        this.showBackgroundExtractionProgress(completedCount, totalCount, null, false, cachedCount);

        // Process in batches to avoid memory pressure
        const BATCH_SIZE = 10;
        for (let i = 0; i < filesToProcess.length; i += BATCH_SIZE) {
            if (!this.backgroundExtractionAbort || this.backgroundExtractionAbort.signal.aborted) {
                break;
            }

            // Yield while user is navigating/rating
            if (!this.backgroundExtractionAbort) break;
            await this.awaitExtractionGate(this.backgroundExtractionAbort.signal);
            if (!this.backgroundExtractionAbort || this.backgroundExtractionAbort.signal.aborted) break;

            const batch = filesToProcess.slice(i, i + BATCH_SIZE);
            const promises = [];

            for (const { file, index } of batch) {
                if (!this.backgroundExtractionAbort || this.backgroundExtractionAbort.signal.aborted) {
                    break;
                }

                try {
                    const needsHandCrafted = !this.featureCache.has(file.path);
                    const imageData = needsHandCrafted ? await this.loadMediaAsImageData(file.path) : null;
                    const priority = this.calculateFeaturePriority(index);

                    const featurePromise = this.enqueueFeatureExtraction(file.path, imageData, priority, visit)
                        .then(() => {
                            if (this.extractionRunId !== runId) return;
                        })
                        .catch((err) => {
                            if (this.extractionRunId !== runId) return;
                            console.warn(`Feature extraction failed for ${file.name}:`, err.message);
                        });

                    const clipPromise = this.extractClipEmbedding(file.path, imageData)
                        .then((clipVector) => {
                            if (this.extractionRunId !== runId) return;
                            if (clipVector) {
                                this.featureCacheStore.putClip(visit, file.path, clipVector);
                            }
                        })
                        .catch((err) => {
                            if (this.extractionRunId !== runId) return;
                            console.warn(`CLIP extraction failed for ${file.name}:`, err.message);
                        });

                    const combinedPromise = Promise.all([featurePromise, clipPromise]).then(() => {
                        if (this.extractionRunId !== runId) return;
                        completedCount++;
                        this.recordExtractionCompletion(completedCount, totalCount);
                    });

                    promises.push(combinedPromise);
                } catch (err) {
                    console.warn(`Failed to load ${file.name}:`, err.message);
                    completedCount++;
                    this.showBackgroundExtractionProgress(completedCount, totalCount);
                }
            }

            // Wait for batch to complete
            await Promise.all(promises);
        }

        this.isBackgroundExtracting = false;

        // Clean up pause state (may still be set if user acted just before completion)
        if (this.extractionResumeTimer !== null) {
            clearTimeout(this.extractionResumeTimer);
            this.extractionResumeTimer = null;
        }
        this.extractionPaused = false;
        if (this.extractionResumeResolve !== null) {
            this.extractionResumeResolve();
            this.extractionResumeResolve = null;
        }

        this.hideBackgroundExtractionProgress();

        // Show completion notification with total time (skip if a new run started)
        if (this.extractionRunId === runId && this.extractionStartTime) {
            const totalSecs = Math.round((Date.now() - this.extractionStartTime) / 1000);
            const timeStr = this.formatElapsed(totalSecs);
            const extractedCount = totalCount - cachedCount;
            const cacheNote = cachedCount > 0 ? ` (${cachedCount} cached, ${extractedCount} extracted)` : '';
            this.showNotification(
                `Feature extraction complete \u2014 ${totalCount} files${cacheNote} in ${timeStr}`,
                'success'
            );
            this.extractionStartTime = null;
        }

        if (this._closeSaveInFlight) return; // the quit's flush covers this visit: a second full stream only delays it

        // Save this run's visit, if it is still the current one; otherwise its flush on leave saved what it could. A
        // visit that could not read its cache and cannot save its work says once that the work was not saved.
        await this.featureCacheStore.finishExtractionRun(visit);

        // Trigger ML scoring if enabled and model is ready
        if (this.isMlEnabled && this.mlStats?.isReady) {
            this.requestPredictionScores();
        }

        // Schedule CLIP model unload 30s from now to reclaim ~200-400 MB.
        // If extraction restarts within the grace window, the timer is cleared
        // at the start of startBackgroundFeatureExtraction(). The existing
        // loadClipModel() lazy path re-loads transparently on next CLIP IPC.
        // Routed through _scheduleClipUnload() rather than arming directly so the lease check
        // lives in exactly one place: this tail can run WHILE a prediction sort is in flight.
        this._scheduleClipUnload();
    }

    // Arm the CLIP idle-unload timer, unless a CLIP consumer currently holds a lease. Sole owner
    // of the arming decision — both callers (background extraction's tail and _releaseClipLease)
    // route through here, so the lease check cannot be forgotten at one of them.
    _scheduleClipUnload() {
        if (this.clipUnloadTimer !== null) {
            clearTimeout(this.clipUnloadTimer);
            this.clipUnloadTimer = null;
        }
        if (!this.enableClipFeatures) return;
        if (this.clipLeases > 0) return;
        this.clipUnloadTimer = setTimeout(() => this._handleClipUnloadTimer(), CLIP_UNLOAD_DELAY_MS);
    }

    // Hold the loaded CLIP model for the duration of one CLIP-consuming operation. Counted, not
    // boolean, so one consumer releasing does not disarm another's protection. MUST be paired
    // with _releaseClipLease() from a `finally` — a leaked lease pins ~200-400 MB for the rest
    // of the session, since nothing else arms the timer.
    //
    // ACQUIRE DOES NOT ENSURE. A lease taker MUST `await this.initClipModel()` after acquiring,
    // because this cannot un-issue an unload already in flight: _handleClipUnloadTimer() decides
    // to unload before its IPC await, so a lease taken during that round trip arrives after the
    // model is already gone in the main process. The lease guarantees no unload starts from here
    // on; the awaited init guarantees the model is actually resident. handleSortByPrediction is
    // the only taker today and does both, in that order — pinned by a test, not left to habit,
    // because the whole point of this mechanism is that the degraded path is silent.
    _acquireClipLease() {
        this.clipLeases++;
        if (this.clipUnloadTimer !== null) {
            clearTimeout(this.clipUnloadTimer);
            this.clipUnloadTimer = null;
        }
    }

    // Release one lease; the last one out restarts the idle grace window. Starting a fresh
    // window here (rather than restoring whatever was pending on acquire) is deliberate: the
    // grace period should count from last use, and it is the only path that reclaims the model
    // after a sort that outlived the original timer.
    _releaseClipLease() {
        if (this.clipLeases > 0) this.clipLeases--;
        if (this.clipLeases === 0) this._scheduleClipUnload();
    }

    // Timer callback: unload the CLIP model after the idle grace window. Re-checks
    // enableClipFeatures at fire time (toggle-off during the window cancels the unload),
    // awaits the IPC + handles errors, and only resets clipWorkerReady on a SUCCESSFUL
    // unload — the IPC returns { success:false, reason:'loading' } when a load is in
    // flight, in which case the model stays resident and the flag must stay true.
    async _handleClipUnloadTimer() {
        this.clipUnloadTimer = null;
        if (!this.enableClipFeatures) return;
        // A lease taken after this timer was armed must not lose the model mid-operation. Drop
        // the timer rather than re-arming it: _releaseClipLease() opens a fresh grace window
        // when the last lease goes, so the model is still reclaimed, and a re-arm here would
        // only burn a timer every 30 s for the length of the operation.
        if (this.clipLeases > 0) return;
        try {
            const result = await window.electronAPI.unloadClipModel();
            if (result && result.success) {
                // Deliberately NOT re-checking clipLeases here. A success reply means the main
                // process has already nulled its refs, so the model IS gone and false is the
                // truthful mirror of that. Suppressing the write under a late lease would make
                // the flag claim a resident model that does not exist — and kickoff's
                // `if (!this.clipWorkerReady) await this.initClipModel()` (the PR #34 guard) is
                // gated on exactly this flag, so it would then skip its load await. The window
                // is closed at the other end instead: see the acquire contract on
                // _acquireClipLease(). PR #69 review, recorded as a non-blocking residual.
                this.clipWorkerReady = false;
            }
        } catch (err) {
            window.electronAPI.logError('CLIP model unload failed: ' + (err && err.message ? err.message : err));
        }
    }

    /**
     * Cancel background feature extraction
     */
    cancelBackgroundExtraction() {
        if (this.backgroundExtractionAbort) {
            this.backgroundExtractionAbort.abort();
            this.backgroundExtractionAbort = null;
        }

        // Clear pause state
        if (this.extractionResumeTimer !== null) {
            clearTimeout(this.extractionResumeTimer);
            this.extractionResumeTimer = null;
        }
        this.extractionPaused = false;
        if (this.extractionResumeResolve !== null) {
            this.extractionResumeResolve();
            this.extractionResumeResolve = null;
        }

        this.cancelPendingFeatureExtractions();
        this.isBackgroundExtracting = false;
        this.extractionStartTime = null;
        this.extractionCompletionTimes = [];
        this._extractionCachedCount = 0;
        this.hideBackgroundExtractionProgress();
    }

    /**
     * Signal that the user performed a navigation or rating action.
     * Pauses background extraction and schedules resume after 2s idle.
     */
    signalUserActivity() {
        if (!this.isBackgroundExtracting) return;

        // Reset the idle timer on every activity signal (debounce)
        if (this.extractionResumeTimer !== null) {
            clearTimeout(this.extractionResumeTimer);
        }

        if (!this.extractionPaused) {
            this.extractionPaused = true;
            // Show paused state in progress indicator
            this.showBackgroundExtractionProgress(null, null, null, true);
        }

        this.extractionResumeTimer = setTimeout(() => {
            this.resumeExtraction();
        }, 2000);
    }

    /**
     * Resume extraction after idle period. Called by the resume timer.
     */
    resumeExtraction() {
        this.extractionResumeTimer = null;
        if (!this.extractionPaused) return;
        this.extractionPaused = false;

        // Reset indicator from "Paused" to "Extracting" immediately
        this.showBackgroundExtractionProgress(null, null, null, false);

        // Unblock the awaiting gate
        if (this.extractionResumeResolve !== null) {
            this.extractionResumeResolve();
            this.extractionResumeResolve = null;
        }
    }

    /**
     * Async gate for the extraction loop. Resolves immediately when not paused;
     * blocks until resumeExtraction() is called when paused.
     * @param {AbortSignal} signal - Abort signal to unblock on cancellation
     * @returns {Promise<void>}
     */
    awaitExtractionGate(signal) {
        if (!this.extractionPaused || signal.aborted) {
            return Promise.resolve();
        }
        return new Promise((resolve) => {
            this.extractionResumeResolve = resolve;
            signal.addEventListener('abort', resolve, { once: true });
        });
    }

    /**
     * Record a file completion and update extraction progress with ETA
     * @param {number} completedCount - Files completed so far
     * @param {number} totalCount - Total files to process
     */
    recordExtractionCompletion(completedCount, totalCount) {
        if (!this.isBackgroundExtracting) return;

        const now = Date.now();
        this.extractionCompletionTimes.push(now);
        if (this.extractionCompletionTimes.length > 20) {
            this.extractionCompletionTimes.shift();
        }

        let etaText = null;
        const times = this.extractionCompletionTimes;
        const remaining = totalCount - completedCount;
        if (remaining > 0 && times.length >= 5) {
            const elapsed = times[times.length - 1] - times[0];
            if (elapsed > 0) {
                const rate = (times.length - 1) / (elapsed / 1000); // files per second
                const etaSeconds = remaining / rate;
                etaText = this.formatEta(etaSeconds);
            }
        }

        this.showBackgroundExtractionProgress(completedCount, totalCount, etaText);
    }

    /**
     * Show subtle background extraction progress indicator
     * @param {number} current - Current count
     * @param {number} total - Total count
     * @param {string|null} etaText - Formatted ETA string (e.g. "~3m 12s")
     * @param {boolean} [paused=false] - When true, renders paused state instead of extracting
     */
    showBackgroundExtractionProgress(current, total, etaText = null, paused = false, cachedCount = 0) {
        // Store last known counts for paused state redisplay
        if (current !== null) this._extractionLastCurrent = current;
        if (total !== null) this._extractionLastTotal = total;
        if (cachedCount > 0) this._extractionCachedCount = cachedCount;
        const displayCached = this._extractionCachedCount || 0;
        const displayCurrent = current ?? this._extractionLastCurrent ?? 0;
        const displayTotal = total ?? this._extractionLastTotal ?? 0;

        // When a prediction sort owns the operation, report into its unified card instead of
        // the standalone bottom-left indicator.
        if (this.extractionProgressSink) {
            this.extractionProgressSink(displayCurrent, displayTotal);
            return;
        }

        let indicator = document.getElementById('featureExtractionProgress');

        if (!indicator) {
            indicator = document.createElement('div');
            indicator.id = 'featureExtractionProgress';
            indicator.style.cssText = `
                position: fixed;
                bottom: 10px;
                left: 10px;
                background: rgba(0, 0, 0, 0.7);
                color: #fff;
                padding: 6px 12px;
                border-radius: 4px;
                font-size: 12px;
                z-index: 1000;
                display: flex;
                align-items: center;
                gap: 8px;
                backdrop-filter: blur(4px);
            `;
            document.body.appendChild(indicator);
        }

        const percentage = displayTotal > 0 ? Math.round((displayCurrent / displayTotal) * 100) : 0;

        // Static icon markup; the counts go in as text (G1 lint guard: no built string is parsed).
        const cachedSuffix = displayCached > 0 ? ` \u2014 ${displayCached} cached` : '';
        if (paused) {
            indicator.innerHTML = `
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>
                </svg>
                <span></span>
            `;
            indicator.querySelector('span').textContent =
                `Paused \u2014 ${displayCurrent}/${displayTotal} (${percentage}%)${cachedSuffix}`;
        } else {
            const etaSuffix = etaText ? ` \u2014 ${etaText}` : '';
            indicator.innerHTML = `
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin 1s linear infinite;">
                    <path d="M12 2v4m0 12v4m-7-7H3m18 0h-2M5.6 5.6l1.4 1.4m9.9 9.9l1.4 1.4M5.6 18.4l1.4-1.4m9.9-9.9l1.4-1.4"/>
                </svg>
                <span></span>
            `;
            indicator.querySelector('span').textContent =
                `Extracting features: ${displayCurrent}/${displayTotal} (${percentage}%)${cachedSuffix}${etaSuffix}`;
        }

        // Add spin animation if not already present
        if (!document.getElementById('featureExtractionSpinStyle')) {
            const style = document.createElement('style');
            style.id = 'featureExtractionSpinStyle';
            style.textContent = `
                @keyframes spin {
                    from { transform: rotate(0deg); }
                    to { transform: rotate(360deg); }
                }
            `;
            document.head.appendChild(style);
        }
    }

    /**
     * Hide background extraction progress indicator
     */
    hideBackgroundExtractionProgress() {
        const indicator = document.getElementById('featureExtractionProgress');
        if (indicator) {
            indicator.remove();
        }
    }

    loadShortcuts() {
        const raw = localStorage.getItem('customShortcuts');
        let custom = {};
        if (raw) {
            try {
                custom = JSON.parse(raw);
            } catch (_e) {
                // Invalid JSON — ignore and use defaults
            }
        }
        // One-time migration. saveShortcut persists the FULL shortcuts object, so a binding
        // frozen before a default change (e.g. next: 'KeyD') would otherwise override the new
        // default (next: 'KeyS') forever. Bump the version and drop the now-stale overrides so
        // the new defaults reach existing users; intentional remaps of other actions are kept.
        // v1 -> v2: 'next' remapped KeyD -> KeyS in single + compare (compare also gained
        // bothGood/bothBad, which simply fall through to defaults since they were never stored).
        if (raw && (custom.version || 1) < 2) {
            if (custom.single) delete custom.single.next;
            if (custom.compare) delete custom.compare.next;
            custom.version = 2;
            if (typeof localStorage.setItem === 'function') {
                localStorage.setItem('customShortcuts', JSON.stringify(custom));
            }
        }
        // Collisions are recomputed from storage on every load, never written back — so if a
        // colliding default is ever removed, the user's binding simply works again.
        this._shortcutCollisions = [];
        return {
            single: this._mergeModeShortcuts('single', custom.single),
            compare: this._mergeModeShortcuts('compare', custom.compare),
            tournament: this._mergeModeShortcuts('tournament', custom.tournament),
        };
    }

    // Drops the null bindings _mergeModeShortcuts produces. They are runtime state, not a user
    // choice, and persisting one would make the next load's `hasOwnProperty` check short-circuit
    // the sweep — pinning that action Unbound permanently, so freeing the key would never bring
    // its default back. Keeping them out is what makes "recomputed every load, never written
    // back" actually true.
    _persistableBindings(modeShortcuts) {
        return Object.fromEntries(Object.entries(modeShortcuts).filter(([, key]) => key));
    }

    // Surfaced once per launch, after initializeElements() has built the notification
    // container. Silence here was the sharper half of the defect: the user would simply find
    // a key they had bound doing nothing, with no way to connect it to an upgrade.
    _reportShortcutCollisions() {
        if (!this._shortcutCollisions?.length) return;
        for (const { action, key, heldBy } of this._shortcutCollisions) {
            const label = ACTION_LABELS[action] ?? action;
            const holder = ACTION_LABELS[heldBy] ?? heldBy;
            this.showNotification(
                `"${label}" has no shortcut: ${this.keyDisplayName(key)} is already your "${holder}" key. ` +
                    `Assign one in Settings (F1).`,
                'warning'
            );
        }
    }

    // A stored remap claims a physical key for its whole mode, so a default ADDED LATER that
    // wants the same key must yield rather than steal it. Without this, `buildReverseMap` is
    // last-write-wins and defaults iterate last (Object.assign preserves the default key
    // order), so the new action silently captured the key: a user who had bound compare
    // `next` to `1` would press `1` and get `moveToSpecialFolder('left')` — a real file move —
    // with their `next` left unreachable and nothing reporting it. `checkShortcutConflict`
    // cannot catch this; it only runs at remap time, never at load against newly-added defaults.
    //
    // The loser is the NEW default, not the user's binding: dropping the user's remap instead
    // would still leave `1` moving a file for someone who pressed it expecting to navigate.
    // Yielding leaves the new action unbound — `keyDisplayName` renders that as "Unbound" and
    // `_shortcutSuffix` omits the suffix — with the on-screen button and F1 rebinding
    // both still working. This is also why an additive default needs no version bump: the
    // merge itself is collision-safe, rather than each new binding needing its own migration.
    _mergeModeShortcuts(mode, customMode) {
        const defaults = DEFAULT_SHORTCUTS[mode];
        const merged = Object.assign({}, defaults, customMode);
        if (!customMode) return merged;

        // saveShortcut persists the FULL mode object, so this covers every key the user holds.
        const claimedBy = new Map();
        for (const [action, key] of Object.entries(customMode)) {
            if (key) claimedBy.set(key, action);
        }

        for (const action of Object.keys(defaults)) {
            // An explicit stored binding ON this action is the user's own choice, not a clash.
            // This skip is also what guarantees `holder !== action` below: every holder comes
            // from `customMode`, and every action reaching the lookup is absent from it. Drop
            // this `continue` and that invariant goes with it.
            if (Object.prototype.hasOwnProperty.call(customMode, action)) continue;
            const holder = claimedBy.get(merged[action]);
            if (holder) {
                this._shortcutCollisions.push({ mode, action, key: merged[action], heldBy: holder });
                merged[action] = null;
            }
        }
        return merged;
    }

    // True for an auto-repeat keydown of a bound action outside REPEATABLE_ACTIONS. An unbound key
    // (action undefined) is never suppressed: the dispatcher does not own it, and a held key in a
    // text or number field must keep repeating.
    _isSuppressedRepeat(e, action) {
        return Boolean(action) && e.repeat === true && !REPEATABLE_ACTIONS.has(action);
    }

    // True when keystrokes are the field's typed content rather than shortcuts: text-like inputs,
    // textareas, contenteditable. Sliders, checkboxes, buttons and selects keep focus after a click,
    // and shortcuts must keep working there, as they always have. A <select> is deliberately NOT
    // text entry (PR #74 review): returning early skipped the dispatch's preventDefault, so the toolbar
    // #sortAlgorithmSelect's type-ahead took S and switched the algorithm instead of navigating.
    _isTextEntryTarget(target) {
        if (!target) return false;
        if (target.isContentEditable === true) return true;
        const tag = target.tagName;
        if (tag === 'TEXTAREA') return true;
        const nonText = ['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color', 'image'];
        return tag === 'INPUT' && !nonText.includes(target.type);
    }

    buildKeyString(e) {
        let key = '';
        if (e.ctrlKey) key += 'Ctrl+';
        if (e.shiftKey) key += 'Shift+';
        key += e.code;
        return key;
    }

    buildReverseMap() {
        const reverse = { single: {}, compare: {}, tournament: {} };
        for (const mode of ['single', 'compare', 'tournament']) {
            for (const [action, key] of Object.entries(this.shortcuts[mode] ?? {})) {
                // Skip actions left unbound by _mergeModeShortcuts, or they'd register under
                // the literal key "null" and shadow nothing while looking bound.
                if (!key) continue;
                reverse[mode][key] = action;
            }
        }
        return reverse;
    }

    executeAction(action) {
        const actions = {
            like: () => this.handleLike(),
            dislike: () => this.handleDislike(),
            next: () => this.nextMedia(),
            previous: () => this.previousMedia(),
            undo: () => {
                if (this.isTournamentMode) {
                    this.handleTournamentUndo();
                } else {
                    this.handleCancel();
                }
            },
            leftLike: () => this.handleLeftLike(),
            leftDislike: () => this.handleLeftDislike(),
            rightLike: () => this.handleRightLike(),
            rightDislike: () => this.handleRightDislike(),
            bothGood: () => this.handleBothGood(),
            bothBad: () => this.handleBothBad(),
            bothWin: () => this.handleTournamentDraw('win'),
            bothLose: () => this.handleTournamentDraw('lose'),
            // Single mode only; the reverse map produces `special` nowhere else, and the mode check
            // is the second line of defence. Same guarded path as #specialBtn's click.
            special: () => {
                if (!this.isCompareMode && !this.isTournamentMode) this.moveToSpecialFolder();
            },
            // Single mode only, like `special`: the reverse map produces it nowhere else, and the mode
            // check is the second line of defence. Same guarded path as #dislikeSkippedBtn's click.
            dislikeSkipped: () => {
                if (!this.isCompareMode && !this.isTournamentMode) {
                    this.dislikeSkippedFiles();
                }
            },
            // Bound in compare and tournament only. Tournament needs the engine-sync wrapper;
            // compare goes straight to the move, the same path #leftSpecialBtn's click takes.
            // Single mode binds `special` instead, so the reverse map never produces these there —
            // the mode check is the second line of defence, not the only one.
            leftSpecial: () => {
                if (this.isTournamentMode) this.handleTournamentSpecial('left');
                else if (this.isCompareMode) this.moveToSpecialFolder('left');
            },
            rightSpecial: () => {
                if (this.isTournamentMode) this.handleTournamentSpecial('right');
                else if (this.isCompareMode) this.moveToSpecialFolder('right');
            },
        };
        actions[action]?.();
    }

    checkShortcutConflict(mode, currentAction, newKey) {
        // Block reserved keys used by fixed utility shortcuts
        const reservedKeys = ['F1', 'Space', 'KeyI', 'KeyZ', 'KeyX', 'Escape'];
        if (reservedKeys.includes(newKey)) {
            return '_reserved';
        }
        for (const [action, key] of Object.entries(this.shortcuts[mode])) {
            if (key === newKey && action !== currentAction) {
                return action;
            }
        }
        return null;
    }

    saveShortcut(mode, action, newKey) {
        this.shortcuts[mode][action] = newKey;
        this.shortcutReverseMap = this.buildReverseMap();
        // Button tooltips are derived from this.shortcuts; without these the buttons would keep
        // advertising the old key while the F1 row already shows the new one.
        this.updateSpecialButtonsState();
        this.updateRatingButtonsState();
        this.updateDislikeSkippedButton();

        // Persist the current shortcuts — loadShortcuts merges on load so full save is safe.
        // version must be written so the v1->v2 migration in loadShortcuts does not re-run and
        // clobber an intentional 'next' remap on the next load.
        const custom = {
            version: 2,
            single: this._persistableBindings(this.shortcuts.single),
            compare: this._persistableBindings(this.shortcuts.compare),
        };
        localStorage.setItem('customShortcuts', JSON.stringify(custom));
    }

    keyDisplayName(keyStr) {
        // null when _mergeModeShortcuts made a new default yield to a user's existing remap.
        // renderShortcutRows and stopListeningMode both feed this straight from the shortcut
        // map, so without this guard one unbound action takes down the whole F1 panel.
        if (!keyStr) return 'Unbound';
        return keyStr.replace('Key', '').replace('Digit', '').replace('+Key', '+').replace('+Digit', '+');
    }

    renderShortcutRows() {
        const singleGrid = document.getElementById('shortcutSingleGrid');
        const compareGrid = document.getElementById('shortcutCompareGrid');
        if (!singleGrid || !compareGrid) return;

        singleGrid.innerHTML = '';
        compareGrid.innerHTML = '';

        // Built from DOM nodes (G1): action names and keys come from localStorage.
        const buildRow = (mode, action, key) => {
            const row = document.createElement('div');
            row.className = 'shortcut-item';
            const kbd = document.createElement('kbd');
            kbd.className = 'shortcut-key';
            kbd.dataset.action = action;
            kbd.dataset.mode = mode;
            kbd.textContent = this.keyDisplayName(key);
            const label = document.createElement('span');
            label.textContent = ACTION_LABELS[action];
            row.append(kbd, ' ', label);
            return row;
        };

        for (const [action, key] of Object.entries(this.shortcuts.single)) {
            singleGrid.appendChild(buildRow('single', action, key));
        }

        for (const [action, key] of Object.entries(this.shortcuts.compare)) {
            compareGrid.appendChild(buildRow('compare', action, key));
        }
    }

    startListeningMode(kbdElement) {
        this.stopListeningMode();

        const action = kbdElement.dataset.action;
        const mode = kbdElement.dataset.mode;

        kbdElement.classList.add('listening');
        kbdElement.textContent = 'Press a key...';

        const existingWarning = kbdElement.parentElement.querySelector('.shortcut-conflict-warning');
        if (existingWarning) existingWarning.remove();

        this._listeningState = { kbdElement, action, mode };

        this._listeningHandler = (e) => {
            e.preventDefault();
            e.stopPropagation();

            if (e.key === 'Escape') {
                this.stopListeningMode();
                return;
            }

            if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;

            const newKey = this.buildKeyString(e);
            const conflict = this.checkShortcutConflict(mode, action, newKey);

            if (conflict) {
                const warning = document.createElement('div');
                warning.className = 'shortcut-conflict-warning';
                warning.textContent =
                    conflict === '_reserved'
                        ? 'Reserved key (used by fixed shortcut)'
                        : `Already used by "${ACTION_LABELS[conflict]}"`;
                const existingWarn = kbdElement.parentElement.querySelector('.shortcut-conflict-warning');
                if (existingWarn) existingWarn.remove();
                kbdElement.parentElement.appendChild(warning);
                return;
            }

            this.saveShortcut(mode, action, newKey);
            this.stopListeningMode();
            this.renderShortcutRows();
            this.attachShortcutKeyListeners();
        };

        document.addEventListener('keydown', this._listeningHandler, true);
    }

    stopListeningMode() {
        if (!this._listeningState) return;

        const { kbdElement, action, mode } = this._listeningState;
        kbdElement.classList.remove('listening');
        kbdElement.textContent = this.keyDisplayName(this.shortcuts[mode][action]);

        const warning = kbdElement.parentElement.querySelector('.shortcut-conflict-warning');
        if (warning) warning.remove();

        if (this._listeningHandler) {
            document.removeEventListener('keydown', this._listeningHandler, true);
            this._listeningHandler = null;
        }
        this._listeningState = null;
    }

    attachShortcutKeyListeners() {
        const keys = document.querySelectorAll('.shortcut-key');
        keys.forEach((kbd) => {
            const newKbd = kbd.cloneNode(true);
            kbd.parentNode.replaceChild(newKbd, kbd);
            newKbd.addEventListener('click', () => this.startListeningMode(newKbd));
        });
    }

    resetShortcuts() {
        this.stopListeningMode();
        this.shortcuts = {
            single: Object.assign({}, DEFAULT_SHORTCUTS.single),
            compare: Object.assign({}, DEFAULT_SHORTCUTS.compare),
            tournament: Object.assign({}, DEFAULT_SHORTCUTS.tournament),
        };
        this.shortcutReverseMap = this.buildReverseMap();
        localStorage.removeItem('customShortcuts');
        this.updateSpecialButtonsState();
        this.updateRatingButtonsState();
        this.updateDislikeSkippedButton();
        this.renderShortcutRows?.();
        this.attachShortcutKeyListeners?.();
    }
}

// Add CSS animations
const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from {
            opacity: 0;
            transform: translate(-50%, -50%) scale(0.8);
        }
        to {
            opacity: 1;
            transform: translate(-50%, -50%) scale(1);
        }
    }

    @keyframes slideOut {
        from {
            opacity: 1;
            transform: translate(-50%, -50%) scale(1);
        }
        to {
            opacity: 0;
            transform: translate(-50%, -50%) scale(0.8);
        }
    }

    @keyframes slideOutTop {
        from {
            opacity: 1;
            transform: translateY(0);
        }
        to {
            opacity: 0;
            transform: translateY(-20px);
        }
    }
`;
document.head.appendChild(style);

// G1 § 6.1: make Content-Security-Policy breakage loud. A blocked script, worker, WASM compile or
// fetch otherwise fails silently somewhere lazy; every violation raised after this module runs
// reaches the session log. (One raised earlier, in the page head, is not seen here; the E2E
// zero-violation walk covers those.)
document.addEventListener('securitypolicyviolation', (e) => {
    window.electronAPI?.logError?.({
        level: 'warn',
        message: `CSP violation: ${e.violatedDirective} blocked ${e.blockedURI || '(inline)'}`,
        source: 'renderer',
    });
});

// Initialize the viewer when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    // Static Lucide icons in index.html. This was an inline <script> there, which the CSP now
    // forbids (G1); it ran first, before the viewer, and still does.
    if (typeof lucide !== 'undefined') {
        lucide.createIcons();
    }
    console.log('=== MediaViewer Starting ===');
    console.log('DOM loaded, initializing MediaViewer...');
    const viewer = new MediaViewer();
    window.mediaViewer = viewer; // For debugging
    console.log('[ML Debug] MediaViewer initialized. ML setting:', viewer.isMlEnabled);
    console.log('[ML Debug] ML will initialize when "Sort by Prediction" is clicked');
});
