// The module host (v2 P1a; spec §§ 6.3, 6.5 step 3, 7.1–7.3, 7.9, 7.13). It fetches main's resolved module list,
// imports each enabled module in dependency order and calls its activate(host) with a frozen host of its own. A module
// that throws, has no activate, or takes longer than 5 s (import and activate together) fails alone: its host is
// disposed, its dependents are blocked, and the app goes on. Types: core/host-api.js.
//
// Folder visits: beginVisit/endVisit bracket each folder load. A store call is checked at the call (plan C9): one made
// while its visit is live, including inside onVisitEnd, issues its IPC at once into that visit's folder; one made after
// is refused with no IPC. A failed read is never "absent" (Review Focus 1).

export const ACTIVATION_TIMEOUT_MS = 5000;

const SETTING_KEY = /^[A-Za-z0-9_.-]{1,64}$/;
const SORTER_ID = /^[a-z][a-z0-9-]{0,39}$/;
// The groups MediaViewer supplies for P1b (§ 3.1). A host built without one (the P1a tests) throws when a module calls it.
const P1B_GROUPS = ['sorting', 'order', 'files', 'progress', 'media', 'features', 'render', 'ui', 'path', 'actions'];
const NOTIFY_LEVELS = new Set(['info', 'success', 'warning', 'error']);
const READ_STATUSES = new Set(['ok', 'absent', 'unreadable']);

const messageOf = (err) => (err && typeof err.message === 'string' ? err.message : String(err));
const folderName = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() ?? String(p);
const fileEntry = (f) =>
    Object.freeze({
        name: f.name,
        path: f.path,
        size: f.size ?? null,
        mtimeMs: f.mtimeMs ?? null,
        type: f.type ?? null,
    });

export class ModuleHost {
    /**
     * @param {object} deps
     * @param {{ listModules, folderFileRead, folderFileWrite, folderFileDelete, logError, logPerf }} deps.api the bridge
     * @param {(message: string, type?: string, options?: object) => any} deps.notify showNotification
     * @param {() => Array<object>} deps.getFiles the open folder's files
     * @param {(entryPath: string) => Promise<object>} [deps.importModule]
     * @param {number} [deps.timeoutMs]
     * @param {Storage} [deps.storage]
     * The P1b groups (plan Task 5), each an object of plain functions MediaViewer supplies:
     * @param {{ refuseStart, begin, end, isRunning, logRun }} [deps.sorting] core/sorting.js, by owner
     * @param {{ commit, restore, mark, current, onWillChange }} [deps.order] core/order.js
     * @param {{ current }} [deps.files] the file on screen: { path, index } | null
     * @param {{ update, clear, clearIfOrphaned }} [deps.progress] core/progress.js
     * @param {{ decodeJxlForHash, toUrl, isJxl, releaseVideo }} [deps.media] core/media.js
     * @param {object} [deps.features] core/features-service.js
     * @param {{ show }} [deps.render] showMedia()
     * @param {{ sortSlot, icons, confirm }} [deps.ui]
     * @param {{ join, basename }} [deps.path] window.electronAPI.path
     * @param {{ isBusy, refuseIfBusy }} [deps.actions] a file action or a folder load in flight
     */
    constructor({
        api,
        notify,
        getFiles,
        importModule = (entryPath) => import(new URL(entryPath, document.baseURI).href),
        timeoutMs = ACTIVATION_TIMEOUT_MS,
        storage = globalThis.localStorage,
        ...groups
    }) {
        this.api = api;
        this.notify = notify;
        this.getFiles = getFiles;
        this.importModule = importModule;
        this.timeoutMs = timeoutMs;
        this.storage = storage;
        this.testApis = {}; // id → the testApi an active module returned; MediaViewer exposes it as this.modules
        this._list = null;
        this._outcomes = new Map(); // id → { state, reason }
        this._records = []; // per-module records, in activation order
        this._active = []; // { record, deactivate } for each active module, in activation order
        this._visits = new WeakSet(); // every visit this host made
        this._liveVisit = null;
        this._visitSeq = 0;
        this._started = null;
        this._inFlight = new Set(); // store calls whose IPC has not settled
        this.ready = new Promise((resolve) => (this._resolveReady = resolve));
        this._groups = Object.fromEntries(P1B_GROUPS.map((g) => [g, groups[g] ?? null]));
        this._sorters = new Map(); // sorter id → { id, label, module }
        // Core's signals, fanned out to each live module's listeners, synchronously.
        this._groups.order?.onWillChange?.((reason) => this._fanOut('willChange', 'order.onWillChange', reason));
        this._groups.features?.onEmbeddingsToggled?.((enabled) =>
            this._fanOut('embeddingsToggled', 'onEmbeddingsToggled', enabled)
        );
    }

    /** Fetches the list and activates the modules. Idempotent; never rejects; settles `ready`. */
    start() {
        if (!this._started) {
            this._started = this._run()
                .catch((err) => this._log('modules', `Starting the modules stopped: ${messageOf(err)}`))
                .finally(() => this._resolveReady());
        }
        return this._started;
    }

    async _run() {
        let list;
        try {
            list = await this.api.listModules();
        } catch (err) {
            this._log('modules', `The module list could not be read (${messageOf(err)}); starting with no modules`);
            return;
        }
        if (!list || !Array.isArray(list.modules) || !Array.isArray(list.order)) {
            this._log('modules', 'The module list was missing or malformed; starting with no modules');
            return;
        }
        this._list = list;
        const rows = new Map(list.modules.filter((m) => m && m.status !== 'invalid').map((m) => [m.id, m]));
        for (const id of list.order) {
            const row = rows.get(id);
            if (!row || row.status !== 'enabled') {
                continue;
            }
            const failedDep = (row.requires || []).find((dep) => this.outcome(dep)?.state !== 'active');
            if (failedDep !== undefined) {
                const why = this.outcome(failedDep)?.state === 'failed' ? 'failed to start' : 'is disabled';
                this._outcomes.set(id, { state: 'blocked', reason: `disabled because ${failedDep} ${why}` });
                continue;
            }
            await this._activate(row);
        }
    }

    async _activate(row) {
        const record = this._newRecord(row);
        const attempt = (async () => {
            const mod = await this.importModule(row.entryPath);
            if (!mod || typeof mod.activate !== 'function') {
                throw new Error('its entry exports no activate function');
            }
            return mod.activate(record.host);
        })();
        attempt.catch(() => {}); // settled after a timeout: nobody waits for it, and its rejection is not unhandled
        let timer;
        const timeout = new Promise((_resolve, reject) => {
            timer = setTimeout(
                () => reject(new Error(`did not finish activating within ${this.timeoutMs / 1000} s`)),
                this.timeoutMs
            );
        });
        try {
            const result = await Promise.race([attempt, timeout]);
            const exported = result && typeof result === 'object' ? result : {};
            this._outcomes.set(row.id, { state: 'active', reason: null });
            // The object itself, so deactivate is called as its method (`this` is the object it was returned on).
            this._active.push({ record, exported });
            if (exported.testApi !== undefined) {
                this.testApis[row.id] = exported.testApi;
            }
        } catch (err) {
            record.disposed = true;
            this._dropContributions(record);
            const reason = messageOf(err);
            this._outcomes.set(row.id, { state: 'failed', reason });
            this._log(`module:${row.id}`, `Module ${row.id} failed to start: ${reason}`);
        } finally {
            clearTimeout(timer);
        }
    }

    /** main's list as fetched at start, or null when it could not be read. */
    list() {
        return this._list;
    }

    /** What became of a module this launch: active, failed or blocked; null for one never started. */
    outcome(id) {
        return this._outcomes.get(id) ?? null;
    }

    /** Starts a visit of `folderPath` (ending any live one first) and tells each module's onLoaded. */
    beginVisit(folderPath) {
        this.endVisit();
        const visit = Object.freeze({
            id: ++this._visitSeq,
            folder: folderPath,
            isLive: () => this._liveVisit === visit,
        });
        this._visits.add(visit);
        this._liveVisit = visit;
        const handlers = this._handlers('loaded');
        if (handlers.length === 0) {
            return; // no snapshot of a 24k-file folder for nobody
        }
        const files = this._snapshot();
        for (const [record, fn] of handlers) {
            this._callHandler(record, 'onLoaded', () => fn(visit, files));
        }
    }

    /** Ends the live visit: each onVisitEnd runs while it is still live, then it is dead. Synchronous; idempotent. */
    endVisit() {
        const visit = this._liveVisit;
        if (!visit) {
            return;
        }
        for (const [record, fn] of this._handlers('visitEnd')) {
            this._callHandler(record, 'onVisitEnd', () => fn(visit));
        }
        this._liveVisit = null;
    }

    /**
     * Deactivates every active module, newest first, then waits for every store call still in flight (a save asked for
     * in onVisitEnd is issued at once, and the quit must not close before main has it). Never rejects; a module's
     * failure is logged. Each deactivate gets the activation timeout, so one that never settles costs the close flow
     * that long and no more, and the older modules are still deactivated.
     */
    async deactivateAll() {
        const active = this._active.splice(0).reverse();
        for (const { record, exported } of active) {
            record.disposed = true;
            // The sorters only: the app closes after this, and emptying the header would take the sort controls
            // off screen during the quit's save.
            this._dropContributions(record, { emptySlot: false });
            if (typeof exported.deactivate !== 'function') {
                continue;
            }
            const run = Promise.resolve().then(() => exported.deactivate());
            run.catch(() => {}); // settled after a timeout: nobody waits for it
            let timer;
            const timeout = new Promise((_resolve, reject) => {
                timer = setTimeout(
                    () => reject(new Error(`did not finish deactivating within ${this.timeoutMs / 1000} s`)),
                    this.timeoutMs
                );
            });
            try {
                await Promise.race([run, timeout]);
            } catch (err) {
                this._log(`module:${record.id}`, `Module ${record.id} failed to deactivate: ${messageOf(err)}`);
            } finally {
                clearTimeout(timer);
            }
        }
        await Promise.allSettled([...this._inFlight]);
    }

    /** The sorters every module registered, in registration order. */
    sorters() {
        return [...this._sorters.values()].map((s) => ({ ...s }));
    }

    // A disposed module's marks on the app (PR #1 review #10): its sorters leave the list, and, for a module that failed
    // to start, its part of the header slot is detached, so it leaves no dead button behind, even one appended late.
    _dropContributions(record, { emptySlot = true } = {}) {
        for (const [sorterId, sorter] of this._sorters) {
            if (sorter.module === record.id) {
                this._sorters.delete(sorterId);
            }
        }
        if (emptySlot) {
            record.slotPart?.remove();
        }
    }

    /**
     * Each module's stash for a file about to leave the list, by module id; only defined stashes (plan D5). Keyed with no
     * prototype, since a module id may be 'constructor' (PR #1 review #6). A stash is returned synchronously: a promise
     * is not kept, and its rejection is logged.
     */
    collectStashes(path) {
        const out = Object.create(null);
        for (const [record, fn] of this._handlers('fileRemoved')) {
            try {
                const stash = fn(path);
                if (stash && typeof stash.then === 'function') {
                    stash.then(undefined, (err) =>
                        this._log(`module:${record.id}`, `onFileRemoved failed: ${messageOf(err)}`)
                    );
                } else if (stash !== undefined && !Object.hasOwn(out, record.id)) {
                    out[record.id] = stash;
                }
            } catch (err) {
                this._log(`module:${record.id}`, `onFileRemoved failed: ${messageOf(err)}`);
            }
        }
        return out;
    }

    /** A file left the list (a move already collected its stashes; this call's results are dropped). */
    fileRemoved(path) {
        this._fanOut('fileRemoved', 'onFileRemoved', path);
    }

    /** A file came back (an undo): each module gets its own stash from `stashes`, or undefined. */
    fileRestored(path, stashes) {
        for (const [record, fn] of this._handlers('fileRestored')) {
            const stash = stashes && Object.hasOwn(stashes, record.id) ? stashes[record.id] : undefined;
            this._callHandler(record, 'onFileRestored', () => fn(path, stash));
        }
    }

    /** Core put a new order of the list on screen (MediaViewer._onOrderChanged). */
    orderChanged(kind) {
        this._fanOut('orderChanged', 'files.onOrderChanged', kind);
    }

    _fanOut(kind, where, ...args) {
        for (const [record, fn] of this._handlers(kind)) {
            this._callHandler(record, where, () => fn(...args));
        }
    }

    _handlers(kind) {
        return this._records.filter((r) => !r.disposed).flatMap((r) => [...r.handlers[kind]].map((fn) => [r, fn]));
    }

    _callHandler(record, where, call) {
        try {
            const result = call();
            if (result && typeof result.then === 'function') {
                result.then(undefined, (err) => this._log(`module:${record.id}`, `${where} failed: ${messageOf(err)}`));
            }
        } catch (err) {
            this._log(`module:${record.id}`, `${where} failed: ${messageOf(err)}`);
        }
    }

    _snapshot() {
        let files;
        try {
            files = this.getFiles() || [];
        } catch (_err) {
            files = [];
        }
        return Object.freeze(Array.from(files, fileEntry));
    }

    _log(source, message, level = 'error') {
        try {
            this.api.logError({ level, message, source });
        } catch (_err) {
            // logging must not turn into a module failure
        }
    }

    // One module's record and its frozen host. `disposed` turns every handler and store call off for good.
    _newRecord(row) {
        const id = row.id;
        const record = {
            id,
            disposed: false,
            handlers: {
                loaded: new Set(),
                visitEnd: new Set(),
                willChange: new Set(),
                orderChanged: new Set(),
                fileRemoved: new Set(),
                fileRestored: new Set(),
                embeddingsToggled: new Set(),
            },
            host: null,
            claimsSortSlot: Boolean(row.contributes?.sortSlot),
            slotPart: null, // its part of the header slot, made at its first ui.sortSlot()
        };
        this._records.push(record);
        const declared = new Set((row.folderFiles || []).map((f) => f.name));
        const legacy = new Set(row.legacySettingsKeys || []); // v2 spec § 13: read and written raw, under their own key
        const uses = new Set((row.uses || []).map((u) => u.name));
        // A P1b group's dep, or a throw naming it (a host built without it).
        const group = (name) => {
            const g = this._groups[name];
            if (!g) {
                throw new Error(`${id}: host.${name} is not available in this host`);
            }
            return g;
        };
        // A call that refuses with no effect once the module is disposed: `refused` is its answer then.
        const live =
            (fn, refused) =>
            (...args) =>
                record.disposed ? refused : fn(...args);
        const settingKey = (key) => {
            if (typeof key !== 'string' || !SETTING_KEY.test(key)) {
                throw new Error(`${id}: setting key ${JSON.stringify(key)} must be 1–64 of A–Z a–z 0–9 _ . -`);
            }
            return `module.${id}.${key}`;
        };
        const on = (kind) => (fn) => {
            if (record.disposed || typeof fn !== 'function') {
                return () => {};
            }
            record.handlers[kind].add(fn);
            return () => record.handlers[kind].delete(fn);
        };
        // The refusal for a store call, or null when its IPC may go: checked at the call (C9).
        const refusal = (visit) => {
            if (!this._visits.has(visit)) {
                throw new Error(`${id}: that visit is not one this host started`);
            }
            if (record.disposed) {
                return 'module is not active';
            }
            return visit === this._liveVisit ? null : 'visit ended';
        };
        const issue = (call) => {
            let sent;
            try {
                sent = Promise.resolve(call());
            } catch (err) {
                return Promise.reject(err);
            }
            this._inFlight.add(sent);
            const done = () => this._inFlight.delete(sent);
            sent.then(done, done);
            return sent;
        };
        // A write or delete reply main could have sent, or a failure: like read's, an unknown shape is no reply (PR #100
        // review #13).
        const writeReply = (r) => {
            if (r && typeof r === 'object') {
                if (r.success === true) {
                    return { success: true };
                }
                if (r.success === false && typeof r.error === 'string') {
                    return { success: false, error: r.error };
                }
            }
            return { success: false, error: 'no reply' };
        };
        const folderFile = (name) => {
            if (!declared.has(name)) {
                throw new Error(`${id}: folder file ${name} is not declared in module.json`);
            }
            return Object.freeze({
                read: (visit) => {
                    const refused = refusal(visit);
                    if (refused) {
                        return Promise.resolve({ status: 'unreadable', reason: refused });
                    }
                    return issue(() => this.api.folderFileRead(id, visit.folder, name)).then(
                        (r) => (r && READ_STATUSES.has(r.status) ? r : { status: 'unreadable', reason: 'no reply' }),
                        (err) => ({ status: 'unreadable', reason: messageOf(err) })
                    );
                },
                write: (visit, value) => {
                    const refused = refusal(visit);
                    if (refused) {
                        return Promise.resolve({ success: false, error: refused });
                    }
                    return issue(() => this.api.folderFileWrite(id, visit.folder, name, value)).then(
                        writeReply,
                        (err) => ({ success: false, error: messageOf(err) })
                    );
                },
                delete: (visit) => {
                    const refused = refusal(visit);
                    if (refused) {
                        return Promise.resolve({ success: false, error: refused });
                    }
                    return issue(() => this.api.folderFileDelete(id, visit.folder, name)).then(writeReply, (err) => ({
                        success: false,
                        error: messageOf(err),
                    }));
                },
            });
        };

        record.host = Object.freeze({
            module: Object.freeze({ id, version: row.version }),
            log: Object.freeze({
                error: (msg, detail) => this._log(`module:${id}`, detail ? `${msg}: ${detail}` : String(msg)),
                warn: (msg, detail) => this._log(`module:${id}`, detail ? `${msg}: ${detail}` : String(msg), 'warn'),
                perf: (line) => {
                    try {
                        this.api.logPerf(`[${id}] ${line}`);
                    } catch (_err) {
                        // diagnostics only
                    }
                },
            }),
            settings: Object.freeze({
                get: (key, fallback) => {
                    const isLegacy = legacy.has(key);
                    const k = isLegacy ? key : settingKey(key);
                    try {
                        const raw = this.storage.getItem(k);
                        if (raw === null) {
                            return fallback;
                        }
                        return isLegacy ? raw : JSON.parse(raw);
                    } catch (_err) {
                        return fallback;
                    }
                },
                // A legacy key holds text, as core reads it: null or undefined removes it, since core reads the text
                // "undefined" back as a value (PR #1 review #8).
                set: (key, value) => {
                    const isLegacy = legacy.has(key);
                    const k = isLegacy ? key : settingKey(key);
                    try {
                        if (isLegacy && (value === null || value === undefined)) {
                            this.storage.removeItem(k);
                        } else {
                            this.storage.setItem(k, isLegacy ? String(value) : JSON.stringify(value));
                        }
                    } catch (err) {
                        this._log(`module:${id}`, `setting ${key} could not be saved: ${messageOf(err)}`);
                    }
                },
            }),
            ui: Object.freeze({
                notify: (message, level = 'info', { sticky = false, action } = {}) => {
                    const options = { sticky: sticky === true };
                    if (action && typeof action.run === 'function') {
                        options.actionButton = String(action.label);
                        options.actionCallback = () => {
                            try {
                                action.run();
                            } catch (err) {
                                this._log(`module:${id}`, `notification action failed: ${messageOf(err)}`);
                            }
                        };
                    }
                    const element = this.notify(String(message), NOTIFY_LEVELS.has(level) ? level : 'info', options);
                    return Object.freeze({ close: () => element?.remove?.() });
                },
                // The header's sort controls go here (plan D6), for the one module whose manifest claims the slot: the
                // module's own part of it, made once, laid out as the slot's own (display: contents). A failed start
                // detaches the part, so even a late append lands off screen (PR #1 review #10, round 2 #2). Null once
                // the module is disposed.
                sortSlot: () => {
                    if (!record.claimsSortSlot) {
                        throw new Error(`${id}: sortSlot is not in module.json's contributes`);
                    }
                    if (record.disposed) {
                        return null;
                    }
                    if (!record.slotPart) {
                        const slot = group('ui').sortSlot();
                        const part = slot.ownerDocument.createElement('span');
                        part.style.display = 'contents';
                        part.dataset.module = id;
                        record.slotPart = slot.appendChild(part);
                    }
                    return record.slotPart;
                },
                icons: live((root) => group('ui').icons(root), undefined),
                confirm: live((message) => group('ui').confirm(String(message)), false),
            }),
            folder: Object.freeze({
                current: () =>
                    this._liveVisit ? { path: this._liveVisit.folder, name: folderName(this._liveVisit.folder) } : null,
                onLoaded: on('loaded'),
                onVisitEnd: on('visitEnd'),
            }),
            files: Object.freeze({
                list: () => this._snapshot(),
                current: () => group('files').current(),
                count: () => (this.getFiles() || []).length,
                onOrderChanged: on('orderChanged'),
                onFileRemoved: on('fileRemoved'), // must be idempotent: a move calls it twice (plan D5)
                onFileRestored: on('fileRestored'),
            }),
            store: Object.freeze({ folderFile }),
            // The one sort run (core/sorting.js), owned by this module's id. A run's finally gives back what it held even
            // after the module is disposed: endRun and the card's clears.
            sorting: Object.freeze({
                registerSorter: ({ id: sorterId, label } = {}) => {
                    if (record.disposed) {
                        return;
                    }
                    if (typeof sorterId !== 'string' || !SORTER_ID.test(sorterId) || typeof label !== 'string') {
                        throw new Error(`${id}: sorter id ${JSON.stringify(sorterId)} must be lowercase, with a label`);
                    }
                    if (this._sorters.has(sorterId)) {
                        throw new Error(`${id}: sorter ${sorterId} is already registered`);
                    }
                    this._sorters.set(sorterId, { id: sorterId, label, module: id });
                },
                refuseStart: live(() => group('sorting').refuseStart(id), true),
                beginRun: (controller) => {
                    if (record.disposed) {
                        throw new Error(`${id}: module is not active`);
                    }
                    group('sorting').begin(id, controller);
                },
                endRun: (controller) => group('sorting').end(controller),
                isRunning: () => group('sorting').isRunning(),
                logRun: (perf) => group('sorting').logRun(perf),
            }),
            // The order on screen (core/order.js): every order a module puts on screen goes through apply.
            order: Object.freeze({
                apply: live(
                    (paths, { kind, mark = null, isLive } = {}) => group('order').commit(paths, { kind, mark, isLive }),
                    Promise.resolve({ applied: false, reason: 'stale' })
                ),
                // P1b knows one module order kind, 'similarity' (core/order.js commit refuses any other). Refused while
                // any run is on, before core's restore signals will-change, which aborts a computing similarity run;
                // core's own callers refuse first too (PR #1 review #3).
                restore: live(
                    () => (group('sorting').isRunning() ? Promise.resolve() : group('order').restore('similarity')),
                    Promise.resolve()
                ),
                mark: () => group('order').mark(),
                current: () => group('order').current(),
                onWillChange: on('willChange'),
            }),
            actions: Object.freeze({
                isBusy: () => group('actions').isBusy(),
                refuseIfBusy: live(
                    ({ folderLoad = false } = {}) => group('actions').refuseIfBusy({ folderLoad }),
                    true
                ),
            }),
            progress: Object.freeze({
                update: live((view) => group('progress').update(view), undefined),
                clear: () => group('progress').clear(),
                clearIfOrphaned: () => group('progress').clearIfOrphaned(),
            }),
            render: Object.freeze({ show: live(() => group('render').show(), Promise.resolve()) }),
            media: Object.freeze({
                decodeJxl: (path, { purpose, signal = null } = {}) => {
                    if (purpose !== 'hash') {
                        throw new Error(`${id}: media.decodeJxl: purpose must be 'hash'`);
                    }
                    if (record.disposed) {
                        return Promise.reject(new Error(`${id}: module is not active`));
                    }
                    return group('media').decodeJxlForHash(path, { signal });
                },
                toUrl: (path) => group('media').toUrl(path),
                isJxl: (path) => group('media').isJxl(path),
                releaseVideo: (video) => group('media').releaseVideo(video),
            }),
            path: Object.freeze({
                join: (...parts) => group('path').join(...parts),
                basename: (p) => group('path').basename(p),
            }),
            // Only the services the manifest's uses names; in P1b, core's features.
            services: Object.freeze({
                use: (name) => {
                    if (!uses.has(name)) {
                        throw new Error(`${id}: service ${name} is not in module.json's uses`);
                    }
                    const features = group('features');
                    return Object.freeze({
                        enabled: () => features.enabled(),
                        clipVector: (path) => features.clipVector(path),
                        needsExtraction: () => features.needsExtraction(),
                        extract: live(({ signal } = {}) => features.extract({ signal }), undefined),
                        onEmbeddingsToggled: on('embeddingsToggled'),
                    });
                },
            }),
        });
        return record;
    }
}
