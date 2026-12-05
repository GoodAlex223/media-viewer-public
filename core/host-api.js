// The host API a module's code is given (v2 spec § 7, host API version 1; the P1a part and the P1b groups). Types only: a module may
// import this file for its JSDoc, and it is the one file outside its own folder a module may import
// (mv/module-imports). The host itself is built in core/module-host.js.

/**
 * One folder visit: from a folder's load until the next folder's load, or the quit. A store call is checked against
 * it at the call (plan C9): a call made while the visit is live, including inside onVisitEnd, reaches this folder.
 * @typedef {Readonly<{ id: number, folder: string, isLive: () => boolean }>} Visit
 */

/**
 * A file in the open folder, as files.list() and onLoaded give it.
 * @typedef {Readonly<{ name: string, path: string, size: number | null, mtimeMs: number | null, type: string | null }>} FileEntry
 */

/**
 * A folder-file read. A read that fails is `unreadable`, never `absent`: treat it as never read, and do not save
 * over it.
 * @typedef {{ status: 'ok', value: any, recovered: boolean } | { status: 'absent' } | { status: 'unreadable', reason: string }} ReadResult
 */

/**
 * The user's mark at a moment: what a user action moves (cursor, file on screen, history, mode). core/order.js.
 * @typedef {Readonly<object>} UserMark
 */

/**
 * Why an order did not reach the screen. stale: the caller's isLive turned false; tournament: Tournament mode; busy: a
 * file action, a folder load or an unsettled render (offer "Show" instead); empty: no files; acted: the user acted
 * since the mark.
 * @typedef {{ applied: true, committedPaths: string[] } | { applied: false, reason: 'stale' | 'tournament' | 'busy'
 *     | 'empty' | 'acted' }} ApplyResult
 */

/**
 * Core's features while they are still core's (P4a moves them to the features module): host.services.use('features').
 * @typedef {Readonly<{ enabled: () => boolean, clipVector: (path: string) => (Float32Array | undefined),
 *     needsExtraction: () => boolean, extract: (options?: { signal?: AbortSignal }) => Promise<void>,
 *     onEmbeddingsToggled: (fn: (enabled: boolean) => void) => () => void }>} FeaturesService
 *     onEmbeddingsToggled runs synchronously, before the CLIP toggle's own async work. clipVector returns core's own
 *     vector, not a copy (a copy per file would cost a CLIP sort 2 KB a file): read it, never write it. ML training and
 *     the feature-cache save read the same array (PR #1 review #11).
 */

/**
 * Once a module is disposed (deactivated, or failed), its listeners are dropped and its calls that act refuse with no
 * effect: refuseStart answers true, beginRun throws, apply declines 'stale', and restore, refuseIfBusy (true),
 * progress.update, render.show, confirm (false), icons, extract and sortSlot (null) do nothing; decodeJxl rejects.
 * Still answered: reads (the file list and cursor, isRunning, settings.get, clipVector and the like); logging (log.*,
 * sorting.logRun); P1a's ui.notify and settings.set, since a module is disposed before its deactivate is called and may
 * still save or report there; media.releaseVideo, which acts only on the module's own element; and what a run's
 * finally gives back: sorting.endRun, progress.clear and progress.clearIfOrphaned (PR #1 review #2). A module that
 * fails to start also loses its sorters and its part of the sort slot, which is detached, so a late append lands off
 * screen. A throwing listener is logged with the module's id.
 * @typedef {object} Host
 * @property {Readonly<{ id: string, version: string }>} module
 * @property {Readonly<{ error: (msg: string, detail?: string) => void, warn: (msg: string, detail?: string) => void,
 *     perf: (line: string) => void }>} log
 *     error and warn write a session-log line at that level under module:<id>; perf a perf-log line, prefixed [<id>].
 * @property {Readonly<{ get: (key: string, fallback?: any) => any, set: (key: string, value: any) => void }>} settings
 *     Kept in localStorage under module.<id>.<key>, as JSON. A key is 1–64 of A–Z a–z 0–9 _ . -
 *     A key in module.json's legacySettingsKeys is read and written raw under its own name (a string, no prefix, no
 *     JSON), so an existing user's setting carries over (v2 spec § 13); set(key, null or undefined) removes it. A read
 *     that fails gives the fallback.
 * @property {Readonly<{ notify: (message: string, level?: 'info' | 'success' | 'warning' | 'error',
 *     options?: { sticky?: boolean, action?: { label: string, run: () => void } }) => { close: () => void },
 *     sortSlot: () => (HTMLElement | null), icons: (root: HTMLElement) => void,
 *     confirm: (message: string) => boolean }>} ui
 *     sortSlot: the header's sort controls go here; only for the module whose contributes claims sortSlot. It returns
 *     the module's own part of the slot, one element made at the first call and laid out as the slot's own (display:
 *     contents); null once the module is disposed. icons: the vendored Lucide icons under root.
 * @property {Readonly<{ current: () => ({ path: string, name: string } | null),
 *     onLoaded: (fn: (visit: Visit, files: ReadonlyArray<FileEntry>) => void) => () => void,
 *     onVisitEnd: (fn: (visit: Visit) => void) => () => void }>} folder
 * @property {Readonly<{ list: () => ReadonlyArray<FileEntry>, current: () => ({ path: string, index: number } | null),
 *     count: () => number, onOrderChanged: (fn: (kind: string) => void) => () => void,
 *     onFileRemoved: (fn: (path: string) => any) => () => void,
 *     onFileRestored: (fn: (path: string, stash: any) => void) => () => void }>} files
 *     count takes no snapshot. onFileRemoved's return value is the module's stash for an undo, returned synchronously
 *     (a promise is not kept), and the hook must be idempotent: a move calls it twice (before the removal, for the
 *     stash, then from the removal). onFileRestored gets the module's own stash, or undefined. onOrderChanged runs once
 *     the new order and the cursor are in place (files.current() reads the new one); a folder load's 'folder' comes
 *     before that folder's onLoaded, while folder.current() is still null (PR #1 review #4).
 * @property {Readonly<{ folderFile: (name: string) => {
 *     read: (visit: Visit) => Promise<ReadResult>,
 *     write: (visit: Visit, value: any) => Promise<{ success: true } | { success: false, error: string }>,
 *     delete: (visit: Visit) => Promise<{ success: true } | { success: false, error: string }> } }>} store
 *     Only names the module declared in module.json's folderFiles. A write takes plain JSON only (plain objects,
 *     arrays, strings, finite numbers, booleans, null); a Map, a Set, a typed array, a Date, NaN or an undefined
 *     property is refused, since JSON would not give it back. One module's calls on one name run in the order made.
 * @property {Readonly<{ registerSorter: (sorter: { id: string, label: string }) => void, refuseStart: () => boolean,
 *     beginRun: (controller: AbortController) => void, endRun: (controller: AbortController) => void,
 *     isRunning: () => boolean, logRun: (perf: { label: string, start: number, outcome: string, files: number,
 *     phases: Array<[string, number, string?]> }) => void }>} sorting
 *     One sort runs at a time, either sort's. refuseStart: true in Tournament mode (silently), or while another owner's
 *     run is on (with a notice). beginRun throws while any run is active, and for anything but an AbortController;
 *     endRun clears only its own run. logRun writes the perf-log line in the text every build writes.
 * @property {Readonly<{ apply: (paths: string[], options: { kind: string, mark?: UserMark, isLive: () => boolean })
 *     => Promise<ApplyResult>, restore: () => Promise<void>, mark: () => UserMark,
 *     current: () => ('folder' | 'similarity' | 'prediction'),
 *     onWillChange: (fn: (reason: 'folder' | 'restore' | 'tournament' | 'ai-sort') => void) => () => void }>} order
 *     apply waits for an in-flight render, then commits with no await between its checks and the write, or declines; a
 *     missing isLive throws at the call. restore does nothing while any run is on (its will-change signal would end a
 *     computing run). mark is frozen and holds no history entry. onWillChange runs synchronously, before the change's
 *     first await.
 * @property {Readonly<{ isBusy: () => boolean, refuseIfBusy: (options?: { folderLoad?: boolean }) => boolean }>} actions
 *     refuseIfBusy posts today's notice and returns true while a file action (or, with folderLoad, a folder load) runs.
 * @property {Readonly<{ update: (view: { phase: string, current?: number, total?: number }) => void,
 *     clear: () => void, clearIfOrphaned: () => void }>} progress
 *     The sort card; its Cancel aborts the active run's controller.
 * @property {Readonly<{ show: () => Promise<void> }>} render
 * @property {Readonly<{ decodeJxl: (path: string, options: { purpose: 'hash', signal?: AbortSignal }) => Promise<object>,
 *     toUrl: (path: string) => string, isJxl: (path: string) => boolean,
 *     releaseVideo: (video: HTMLVideoElement) => void }>} media
 *     decodeJxl queues behind every other hash decode, one at a time app-wide, each turn bounded.
 * @property {Readonly<{ join: (...parts: string[]) => string, basename: (p: string) => string }>} path
 * @property {Readonly<{ use: (name: 'features') => FeaturesService }>} services
 *     Only names module.json's uses lists.
 */

/**
 * What a module's entry exports. activate may return a promise; the host waits for it up to 5 s, import included.
 * @typedef {{ activate: (host: Host) => (void | { deactivate?: () => any, testApi?: any }
 *     | Promise<void | { deactivate?: () => any, testApi?: any }>) }} ModuleExports
 */

export {};
