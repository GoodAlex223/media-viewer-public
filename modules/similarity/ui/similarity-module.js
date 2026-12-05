// The similarity sort, the first v2 module (P1b, plan Task 9; design § 5): the run, its hashing, the sticky "Show"
// offer, the hash parity check and the sort worker, moved from media-viewer.js with their control flow, notices and
// comments. It reaches the app only through `host` (M-2): the file list, the order commit and Restore Order
// (core/order.js), the one sort run (core/sorting.js), the progress card, the hash JXL queue, core's features and the
// folder-file store. The run is the module's own (design § 5): core runs no sorter; the four are registered by name
// for P6a's Sort menu. The cache IO and the placement are in caches.js, the header controls in controls.js.
import * as SimilaritySort from './similarity-sort.js';
import * as MainThreadHash from './main-thread-hash.js';
import * as HashPool from './hash-pool.js';
import * as HashParity from './hash-parity.js';
import { cacheMethods, HASH_CACHE } from './caches.js';
import { renderSortControls } from './controls.js';
import { formatTimeAgo, marksDiffer, stoppedSignal } from './format.js';

// The four sorters, with the picker's text (P6a's Sort menu lists them by these names).
export const SORTERS = Object.freeze([
    Object.freeze({ id: 'vptree', label: 'VP-Tree (Fastest)' }),
    Object.freeze({ id: 'mst', label: 'MST (Best Quality)' }),
    Object.freeze({ id: 'simple', label: 'Simple (Limited)' }),
    Object.freeze({ id: 'clip', label: 'CLIP (Semantic)' }),
]);

export class SimilarityModule {
    /** @param {import('../../../core/host-api.js').Host} host */
    constructor(host) {
        this.host = host;
        this.features = host.services.use('features');
        // Visual similarity state
        this.perceptualHashes = new Map(); // Map<filePath, hash>
        this._hashCacheMergedVisit = null; // the visit whose hash cache file memory already holds (PR #85 #20)
        this._visit = null; // the open folder's visit (host.folder.onLoaded), null between folders
        // The run on now, and its controller: its press is the run's Cancel. Null when none runs.
        this._activeRun = null;
        this._runController = null;
        // Bumped per similarity run and by _invalidateSimilarityRun (the order's will-change signal: every folder load,
        // both Restore Order paths, Tournament entry, the AI sort's start; and the module's deactivate): a run, or a
        // Show, that sees it move is stale. Each bump also aborts the gen's controller, so a placement's hash pool stops
        // with it (_bumpSimilarityRunGen)
        this._similarityRunGen = 0;
        this._similarityGenAbort = new AbortController();
        // True from a similarity run's commit until its finally: a Sort press then can no longer cancel anything (#8)
        this._similarityRunCommitted = false;
        this._similarityOffer = null; // { entry, handle }: a computed similarity order waiting on its sticky "Show"
        // MV_HASH_PARITY=1 (main loads ?hashParity=1): every similarity sort is the parity check instead (spec § 9.1).
        // The page's own URL, read once (plan D14): M-2 bars the app's globals, not location.
        this.hashParityMode = HashParity.readParityFlag(globalThis.location?.search ?? '');
        this.lastHashParityReport = null; // the last parity run's report, for the E2E (B5)
        // The user's setting, under its own key since before v2 (legacySettingsKeys): 'vptree', 'mst', 'simple', 'clip'.
        // A saved 'clip' with CLIP off goes back to vptree, as the CLIP toggle does (_onEmbeddingsToggled): CLIP turned
        // off while this module was off reached no listener (PR #2 review #6).
        this.sortAlgorithm = host.settings.get('sortAlgorithm', null) || 'vptree';
        if (this.sortAlgorithm === 'clip' && !this.features.enabled()) {
            this.sortAlgorithm = 'vptree';
            host.settings.set('sortAlgorithm', 'vptree');
        }
        this.sortingWorker = null; // Web Worker for sorting to prevent UI freeze
        this.controls = null;
    }

    // A similarity run is on (core's sort run, owned by this module).
    get isComputingHashes() {
        return this._runController !== null;
    }

    /** Registers the sorters, renders the controls and subscribes to core's signals. Called once, from activate. */
    start() {
        const host = this.host;
        for (const sorter of SORTERS) {
            host.sorting.registerSorter(sorter);
        }
        this.controls = renderSortControls(host, {
            sorters: SORTERS,
            algorithm: this.sortAlgorithm,
            kValue: host.settings.get('sortKValue', null) || '500',
            onSort: (forceResort) => this.handleSortBySimilarity(forceResort),
            onAlgorithm: (value) => this._onAlgorithmChange(value),
            onK: (input) => this._onKChange(input),
        });
        host.order.onWillChange(() => this._invalidateSimilarityRun());
        host.files.onOrderChanged((kind) => this._onOrderChanged(kind));
        host.files.onFileRemoved((path) => this._onFileRemoved(path));
        host.files.onFileRestored((path, stash) => this._onFileRestored(path, stash));
        host.folder.onLoaded((visit) => {
            this._visit = visit;
        });
        host.folder.onVisitEnd(() => this._onVisitEnd());
        this.features.onEmbeddingsToggled((enabled) => this._onEmbeddingsToggled(enabled));
    }

    // The quit (deactivateAll, after the visit ended): a run in flight, and a Show's placement, stop.
    deactivate() {
        this._invalidateSimilarityRun();
    }

    // ==================== CORE'S SIGNALS ====================

    // The picker: the run reads the algorithm at its press.
    _onAlgorithmChange(value) {
        this.sortAlgorithm = value;
        this.host.settings.set('sortAlgorithm', value);
        this.controls?.setAlgorithm(value); // Show/hide K settings
        console.log(`Sorting algorithm changed to: ${value}`);
    }

    // K, for the Simple algorithm: read by the run at its press.
    _onKChange(input) {
        const value = parseInt(input.value, 10);
        if (value >= 10) {
            this.host.settings.set('sortKValue', value.toString());
            console.log(`K value changed to: ${value}`);
        } else {
            // Reset to minimum
            input.value = 10;
            this.host.settings.set('sortKValue', '10');
        }
    }

    // Core put a new order on screen (plan D4): the label says what the next press does, as core's restores and folder
    // loads used to write it. A run owns its label ("Cancel", then its end sets it), except under a folder's order: a
    // folder load made the run stale first (its will-change signal), and the label belongs to the new folder.
    _onOrderChanged(kind) {
        if (this._runController && kind !== 'folder') {
            return;
        }
        this._setLabelFromOrder();
    }

    _setLabelFromOrder() {
        this.controls?.setLabel(this.host.order.current() === 'similarity' ? 'Restore Order' : 'Sort by Similarity');
    }

    // A file leaves the list (plan D5): its hash goes with it, and is the stash its undo gives back (PR #85 review #4). A
    // move calls this twice (its history entry's stash, then the removal), so the second call finds nothing.
    _onFileRemoved(path) {
        const hash = this.perceptualHashes.get(path);
        this.perceptualHashes.delete(path);
        return hash;
    }

    // An undo put the file back, at the path it actually came back to: its hash returns with it.
    _onFileRestored(path, stash) {
        if (typeof stash === 'string') {
            this.perceptualHashes.set(path, stash);
        }
    }

    // A folder visit ends: a folder load, or the quit (C9). A run that is not stale saves the hashes it has not saved
    // yet, issued now, while the visit is live: the quit's case, as the run's own Cancel ending saved them before v2. A
    // folder load made the run stale first (its will-change signal), and a stale run writes nothing (G2 spec § 6). Then
    // the folder's hashes leave memory, as the folder load cleared them, and the label reads as for a folder's order:
    // a sorted order was the folder's just left, and a header folder switch lists the next one before loadFolder
    // announces its order (PR #2 review #4). A run still unwinding sets it again from the order at its end.
    _onVisitEnd() {
        this._activeRun?.onVisitEnd?.();
        this.perceptualHashes.clear();
        this._hashCacheMergedVisit = null;
        this._visit = null;
        this.controls?.setLabel('Sort by Similarity');
    }

    // The Settings CLIP toggle, announced before its own async work (Review Focus 4). Switched off with CLIP selected,
    // the algorithm and the picker revert to vptree synchronously, so the UI reflects the new state at once (no
    // transient where the picker shows CLIP while CLIP is off); then the 'clip' sort cache goes. Toggle-on is
    // intentionally lazy (Group P3): it only advertises the capability.
    _onEmbeddingsToggled(enabled) {
        if (enabled) {
            return undefined;
        }
        if (this.sortAlgorithm === 'clip') {
            this.sortAlgorithm = 'vptree';
            this.host.settings.set('sortAlgorithm', 'vptree');
            this.controls?.setAlgorithm('vptree');
        }
        // Persisted 'clip' sort cache may now reference files without vectors or vectors from a model version that
        // won't load again — drop it. Best effort: deleteSortCache shows a notification on failure.
        return this.deleteSortCache('clip');
    }

    // ==================== THE RUN ====================

    // G2 spec § 6: a similarity run is stale once a newer run or a folder load took its place (the gen moved), or the
    // visit it started in has ended (its folder is no longer the open one). Reopening the same folder bumps the gen too.
    _isStaleSimilarityRun(run) {
        return run.gen !== this._similarityRunGen || !run.visit?.isLive();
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
    // here: the stale run's own ending touches nothing. It runs as the order's will-change listener (core/order.js);
    // each reason, and why the bump is safe at each:
    // - 'folder' (loadFolder and _switchToFolderNow): the folder being left owns the run and the offer.
    // - 'restore' (the similarity Restore Order and the AI sort's toggle-off) and 'ai-sort' (handleSortByPrediction's
    //   start): each changes the order on screen, so an order computed for the old one must not commit over it (F2).
    // - 'tournament': Tournament entry, and again at the modal's Start or Continue (PR #85 review #7).
    //   isTournamentMode is set only at Start, after the config modal, so the apply's tournament check alone would
    //   let Show commit behind the modal (F2).
    // Only 'folder' is reachable while a run computes (the others refuse while one runs, a module's restore too: PR #1
    // review #3), so for them this only bumps the gen and dismisses the offer. The module's deactivate calls it too.
    _invalidateSimilarityRun() {
        this._bumpSimilarityRunGen();
        this._dismissSimilarityOffer();
        if (this._runController) {
            this._runController.abort();
            this.host.progress.clear();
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
        // Sorting is disabled in tournament mode (strict/deterministic) — exit first to sort — and one sort runs at a
        // time: another owner's run (the AI sort's) refuses this press with a notice. Core's refusal, in that order
        // (host.sorting.refuseStart). This module's own run passes: the press is its Cancel, below.
        if (this.host.sorting.refuseStart()) return;
        // If currently computing, cancel the operation. The press only aborts (G2 spec A3): the run's own
        // ending says "❌ Sorting cancelled" once it has unwound and saved what it hashed. A press the abort cannot
        // act on says so instead of vanishing (PR #85 review #8): a run already aborted (or made stale) is still
        // unwinding, and a run past its commit renders and saves an order that a Cancel no longer undoes.
        if (this._runController) {
            if (this._runController.signal.aborted || this._similarityRunCommitted) {
                this.host.ui.notify('Wait for the sort to finish', 'info');
                return;
            }
            this._runController.abort();
            return;
        }

        // A file action (G1 guard) is moving files: a reorder now would leave the screen and the cursor on
        // different files when it finishes (G2 review). Below the Cancel branch above, which stays live.
        if (this.host.actions.refuseIfBusy()) {
            return;
        }

        const count = this.host.files.count();
        if (count < 2) {
            this.host.ui.notify('Need at least 2 media files to sort', 'error');
            return;
        }

        // Parity mode (spec § 9.1): this press is the diagnostic, not a sort. It always asks first (B5).
        if (this.hashParityMode) {
            await this._runHashParity();
            return;
        }

        const sorted = this.host.order.current() === 'similarity';
        // Warn about large datasets (skipped when already sorted, including force re-sort)
        if (count > 1000 && !sorted) {
            const cacheFile = `${this._visit?.folder}\\${HASH_CACHE}`;
            const confirmed = this.host.ui.confirm(
                `Sorting ${count} files may take several minutes.\n\n` +
                    `Hashing runs in the background, so you can keep using the app while it works.\n\n` +
                    `Hash data will be cached at:\n${cacheFile}\n\n` +
                    `Continue?`
            );
            if (!confirmed) {
                return;
            }
        }

        // Toggle sorting (skip restore when force re-sorting)
        if (sorted && !forceResort) {
            // The press passed every refusal so far: Restore Order (spec § 7), the protocol the AI toggle-off shares.
            await this.host.order.restore();
            return;
        }

        // The press passed every refusal and the confirm: a new run replaces a pending "Show" offer (G2 PR 1), and
        // its gen bump below makes a Show whose apply is in flight stale. A press refused above keeps the offer
        // (Restore Order is the exception: it dismisses the offer before its render wait, then may refuse).
        this._dismissSimilarityOffer();

        // G2 spec § 6: everything the run works from is captured once, here, at the press. The run hashes and
        // sorts its snapshot, never the live list, and after every await it checks that it is still live: a
        // newer run or a folder load makes it stale (it then writes nothing at all), a Cancel aborts it.
        const savedK = this.host.settings.get('sortKValue', null);
        const current = this.host.files.current();
        const run = {
            gen: this._bumpSimilarityRunGen(),
            visit: this._visit,
            controller: new AbortController(),
            algorithm: this.sortAlgorithm,
            kValue: savedK ? parseInt(savedK, 10) : 500,
            startIndex: current?.index ?? 0,
            startPath: current?.path ?? null,
            snapshot: [...this.host.files.list()],
            mark: this.host.order.mark(),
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
            const saved = await this.saveHashCache(run.visit);
            if (saved === false && !run.hashSaveWarned && !this._isStaleSimilarityRun(run)) {
                run.hashSaveWarned = true;
                this.host.ui.notify('⚠️ Failed to save hash cache', 'warning');
            }
        };
        // The visit ends under this run (_onVisitEnd). A folder load made it stale first, and it writes nothing. Not
        // stale, it is the quit's close flow (only a folder load and the close end a visit): the run will end as
        // cancelled, as before v2, not as stale (PR #2 review #5), and the hashes it has not saved are saved now, while
        // the visit is live. Reset first, as at every save, so the run's own ending does not save them again.
        run.onVisitEnd = () => {
            if (this._isStaleSimilarityRun(run)) {
                return;
            }
            run.closed = true;
            if (newSinceSave > 0) {
                newSinceSave = 0;
                saveHashes();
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
            this.host.progress.clear();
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
        // Set once an order was committed. The run renders it after its finally (M6), once its run is released and its
        // button reads "Restore Order", so a click on that label is never swallowed by the run's Cancel branch.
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
                this.host.ui.notify('🔄 Force re-sorting, ignoring cache...', 'info');
                const t0 = performance.now();
                await this.deleteSortCache(run.algorithm, run.visit);
                addPhase('save', t0);
                this._assertSimilarityRunLive(run);
            }

            // Check for cached sort order first (bypassed when force re-sorting)
            let cachedSortData = null;
            if (!forceResort) {
                const t0 = performance.now();
                cachedSortData = await this.loadSortCache(run.algorithm, run.visit);
                addPhase('load', t0);
                this._assertSimilarityRunLive(run);
            }
            if (cachedSortData && cachedSortData.sortedPaths.length > 0) {
                this.host.progress.update({ phase: 'Loading cached sort order…' });

                // Load hash cache for inserting new files
                const loadStart = performance.now();
                await this.loadHashCache(run.visit);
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
                    visit: run.visit,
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
                            await this.host.render.show();
                        } catch (mediaError) {
                            console.error('Error showing media after sort:', mediaError);
                            // Don't undo the sort - media loading is separate concern. A folder switch during
                            // the render made it throw: no warning in the new folder (spec § 6.4, #13).
                            if (!this._isStaleSimilarityRun(run)) {
                                this.host.ui.notify('⚠️ Sorted successfully but failed to load media', 'warning');
                            }
                        }
                        endIfStale();
                        newSinceSave = 0; // reset first, as at every save: a throw after it must not save again
                        const saveStart = performance.now();
                        await saveHashes();
                        endIfStale();
                        await this.saveSortCache(run.algorithm, committedPaths, committedPaths[0] ?? null, run.visit);
                        addPhase('save', saveStart);
                        endIfStale();
                    }

                    // Show success notification with cache stats
                    const details = [];
                    if (stats.cached > 0) details.push(`${stats.cached} cached`);
                    if (stats.added > 0) details.push(`${stats.added} new`);
                    if (stats.removed > 0) details.push(`${stats.removed} removed`);
                    const detailText = details.length > 0 ? ` (${details.join(', ')})` : '';
                    this.host.ui.notify(`${restoredLine}${detailText}${cachedAgo}`, 'success');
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
                this.host.progress.clear();
            } else {
                // No cache - perform full sorting
                let sortedPaths;
                let sortedCount;

                if (run.algorithm === 'clip') {
                    // CLIP semantic sorting — uses core's CLIP vectors (the features service), no hash computation
                    if (!this.features.enabled()) {
                        throw new Error('CLIP features are disabled. Enable in Settings (F1) to use semantic sorting.');
                    }

                    // Lazy extraction (Group P3): vectors are no longer pre-warmed on folder open.
                    // If any current file lacks an in-memory CLIP vector, extract now and wait —
                    // the extraction loads the cache + model and runs to completion, reporting on
                    // the background-extraction progress, not on this run's card. It takes the run's
                    // signal (R-F3b): a Cancel, or a folder load's abort of a stale run, stops the cache
                    // load, starts nothing after it, and cancels a running extraction, so the run ends at
                    // once. A cold-start model download cannot be interrupted; an abort during it takes
                    // effect when it resolves. Gated so a repeat CLIP sort (vectors already cached) skips
                    // the ~40s feature-cache reload.
                    if (this.features.needsExtraction()) {
                        const t0 = performance.now();
                        await this.features.extract({ signal: run.controller.signal });
                        addPhase('extract', t0);
                        this._assertSimilarityRunLive(run);
                    }

                    // Collect the snapshot's CLIP vectors (Float32Array → plain Array for postMessage serialization)
                    const clipVectors = {};
                    let vectorCount = 0;
                    for (const file of run.snapshot) {
                        const vec = this.features.clipVector(file.path);
                        if (vec) {
                            clipVectors[file.path] = Array.from(vec);
                            vectorCount++;
                        }
                    }

                    if (vectorCount < 2) {
                        if (this.host.files.count() === 0) {
                            // Every file was moved away during the extraction wait, and each move purged its
                            // file's vector (removeFileFromList): not a failure, as in the hash branch (F1, #11).
                            await endQuietly();
                            return;
                        }
                        throw new Error(
                            `Only ${vectorCount} files have CLIP embeddings. Wait for background extraction to complete, then retry.`
                        );
                    }

                    this.host.ui.notify(
                        `🧠 Using CLIP embeddings for ${vectorCount} files (${run.snapshot.length - vectorCount} without vectors appended at end)`,
                        'info'
                    );

                    this.host.progress.update({ phase: `Sorting with ${algorithmName}…` });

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
                    const cachedCount = await this.loadHashCache(run.visit);
                    addPhase('load', loadStart);
                    this._assertSimilarityRunLive(run);

                    // Show cache location (one notification). The host's path calls are synchronous: no check.
                    const cacheFile = this.host.path.join(run.visit.folder, HASH_CACHE);
                    this.host.ui.notify(`💾 Cache: ${cacheFile} (${cachedCount} hashes loaded)`, 'info');

                    // Start progress notification
                    this.host.progress.update({ phase: 'Starting hash computation…' });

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
                            this.host.progress.update({
                                phase: `Computing hashes (${newHashes} new, ${skipped} skipped)`,
                                current: alreadyHashed + done,
                                total,
                            }),
                    });

                    // Check if we have enough hashes to sort
                    const filesWithHashes = run.snapshot.filter((f) => this.perceptualHashes.has(f.path));
                    if (filesWithHashes.length < 2) {
                        if (this.host.files.count() === 0) {
                            // Every file was moved away while it hashed, and each move purged its file's hash
                            // (onFileRemoved): not a failure (F1).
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
                        this.host.ui.notify(`🔢 Using K=${actualK} neighbors per file (max: ${maxK})`, 'info');
                    }

                    this.host.progress.update({ phase: `Sorting with ${algorithmName}…` });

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
                await this.saveSortCache(run.algorithm, sortedPaths, run.startPath, run.visit);
                addPhase('save', saveStart);
                this._assertSimilarityRunLive(run);

                // The entry: the computed order in the .sort_cache.json shape (file names), so a computed order and
                // a cached one reach the screen the same way. Every sorted path comes from the snapshot, so its name is
                // the snapshot file's (PR #85 #22).
                const nameByPath = new Map(run.snapshot.map((f) => [f.path, f.name]));
                const entry = {
                    gen: run.gen,
                    visit: run.visit,
                    algorithm: run.algorithm,
                    sortedPaths: sortedPaths.map((p) => nameByPath.get(p)),
                    doneMessage: `✅ Sorted ${sortedCount} files with ${algorithmName}!`,
                };

                // Every file was moved away during the run (F1). Moving them is itself a user action, so this
                // comes first: a Show over the empty screen would do nothing.
                if (this.host.files.count() === 0) {
                    await endQuietly();
                    return;
                }

                // A user who acted since the press (navigated, rated, switched mode) is not moved to a new order
                // under their hands: the order waits on a sticky "Show" (spec D3, my call 2). Checked here, so a user
                // who already acted is spared the placement, and again by the apply at its commit (PR #85 review #3),
                // after its own placement and render wait.
                if (marksDiffer(run.mark, this.host.order.mark())) {
                    this._offerSimilarityOrder(entry);
                    perf.outcome = 'offered';
                } else {
                    const result = await applyOrder(entry);
                    if (result.applied) {
                        renderPending = true; // first: whatever follows, a committed order gets its render
                        this._similarityRunCommitted = true; // a Sort press can no longer cancel (#8)
                        endIfStale();
                        this.host.ui.notify(entry.doneMessage, 'success');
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
                this.host.progress.clear();
            }
        } catch (error) {
            // Classified by state, never by the message (spec § 6.6): stale first, then cancelled, else failed. A run
            // the close ended (run.closed, set while it was live) is cancelled: the quit is not a newer run or a folder
            // load, though its visit has ended (PR #2 review #5).
            const stale = () => !run.closed && this._isStaleSimilarityRun(run);
            if (run.closed) {
                perf.outcome = 'cancelled';
            } else if (stale()) {
                perf.outcome = 'stale';
            } else if (run.controller.signal.aborted) {
                perf.outcome = 'cancelled';
            } else {
                perf.outcome = 'failed';
                console.error('Error sorting by similarity:', error);
            }
            // A stale run writes nothing: no hashes, cache, list, card or notice (the folder load that made it
            // stale cleared its card). A cancelled or failed one keeps what it hashed and leaves the list as it
            // is — nothing was written to it, so there is nothing to put back. (A closed run's hashes were saved at
            // the visit's end; a save now would find the visit ended and write nothing.)
            if (perf.outcome !== 'stale' && newSinceSave > 0) {
                const saveStart = performance.now();
                await saveHashes();
                addPhase('save', saveStart);
                if (stale()) {
                    perf.outcome = 'stale';
                }
            }
            if (perf.outcome !== 'stale') {
                this.host.progress.clear();
                if (perf.outcome === 'cancelled') {
                    this.host.ui.notify('❌ Sorting cancelled', 'info');
                } else {
                    this.host.ui.notify(`❌ Error: ${error.message}`, 'error');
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
            this.host.sorting.logRun(perf);
        }

        // The committed order's first file, after the finally (M6): the run is released and the label reads
        // "Restore Order". No await between the finally and this call, so nothing can act in between. (A cache hit
        // with new files has already rendered, before its saves: R-F6.) A run made
        // stale since the commit leaves the screen to the folder load that made it so.
        if (renderPending && !this._isStaleSimilarityRun(run)) {
            try {
                await this.host.render.show();
            } catch (mediaError) {
                console.error('Error showing media after sort:', mediaError);
                // Don't undo the sort - media loading is separate concern. A folder switch during the render made
                // it throw: no warning in the new folder (spec § 6.4, #13).
                if (!this._isStaleSimilarityRun(run)) {
                    this.host.ui.notify('⚠️ Sorted successfully but failed to load media', 'warning');
                }
            }
        }
    }

    // The one way a similarity order reaches the screen (G2 PR 1, spec § 8, A4): a computed run, a cache hit and
    // "Show" all come here. It computes the order over the files listed now, then commits through host.order.apply
    // (core's render-idle wait, then the checks and the write with no await between), or declines and writes nothing.
    // It renders nothing and leaves the button label alone (M6): each caller does both where its own run is released.
    // `entry`: { gen, visit, algorithm, sortedPaths (file names, the .sort_cache.json shape), doneMessage }. Liveness
    // belongs to the entry (R-T4b): stale, or its own `signal` aborted (a run passes its controller's; Show passes
    // none). Core's sort run is never read here, so an AI sort's Cancel cannot end a Show. `mark`: the run's user mark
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
        const result = await this.host.order.apply(
            order.map((f) => f.path),
            { kind: 'similarity', mark, isLive }
        );
        if (result.reason === 'stale' && !this._isStaleSimilarityRun(entry)) {
            // Not stale, so its own signal was aborted: Cancel pressed during the render-idle wait. The run's catch
            // classifies it as cancelled.
            throw new Error('Sorting cancelled by user');
        }
        // A 'busy' or 'acted' decline carries the placement's stats, so the caller can save what it hashed (#6).
        return result.applied || result.reason === 'busy' || result.reason === 'acted' ? { ...result, stats } : result;
    }

    // A computed order the user did not ask to see yet: a sticky "Similarity order ready — Show". One offer at a
    // time; a new one replaces the earlier one.
    _offerSimilarityOrder(entry) {
        this._dismissSimilarityOffer();
        this._similarityOffer = {
            entry,
            handle: this.host.ui.notify('Similarity order ready', 'success', {
                sticky: true,
                action: { label: 'Show', run: () => this._onSimilarityShow() },
            }),
        };
    }

    // Dismissed by a new similarity run and by Show itself, and through _invalidateSimilarityRun by a folder switch,
    // Restore Order, Tournament entry and the AI sort's start and toggle-off.
    _dismissSimilarityOffer() {
        this._similarityOffer?.handle?.close();
        this._similarityOffer = null;
    }

    // The offer's "Show". It runs outside any run, so it holds no sort run; a refusal keeps the offer.
    async _onSimilarityShow() {
        const offer = this._similarityOffer;
        // Tournament mode (silently), as at a press (host.sorting.refuseStart). An AI sort's start dismisses the offer,
        // so Show never meets another owner's run (PR #85 #23).
        if (!offer || this.host.sorting.refuseStart()) {
            return;
        }
        const { entry } = offer;
        if (this._isStaleSimilarityRun(entry)) {
            this._dismissSimilarityOffer();
            return;
        }
        if (this.host.actions.refuseIfBusy({ folderLoad: true })) {
            return;
        }
        // A similarity run in flight.
        if (this._runController) {
            this.host.ui.notify('Wait for the sort to finish', 'info');
            return;
        }
        this._dismissSimilarityOffer();
        try {
            const result = await this._applySimilarityOrder(entry);
            if (result.applied) {
                // Show holds no run, so it sets the label and renders right away (M6).
                this.controls?.setLabel('Restore Order');
                try {
                    await this.host.render.show();
                } catch (mediaError) {
                    console.error('Error showing media after sort:', mediaError);
                    // Don't undo the sort - media loading is separate concern. A folder switch during the render
                    // made it throw: no warning in the new folder (spec § 6.4, #13).
                    if (!this._isStaleSimilarityRun(entry)) {
                        this.host.ui.notify('⚠️ Sorted successfully but failed to load media', 'warning');
                    }
                }
                // A folder switch during the render made the order the old folder's: no success notice (M2).
                if (!this._isStaleSimilarityRun(entry)) {
                    this.host.ui.notify(entry.doneMessage, 'success');
                    // The placement hashed files added since the order was computed: saved to the entry's own
                    // visit, both caches, as the run's cache hit does (PR #85 review #6). A failed hash write posts
                    // the warning saveHashCache leaves to its caller, once (#18), unless the entry went stale during it
                    // (§ 6.4); a throw is logged. Never a Show error: the order is already on screen.
                    if (result.stats?.added > 0) {
                        try {
                            if (
                                (await this.saveHashCache(entry.visit)) === false &&
                                !this._isStaleSimilarityRun(entry)
                            ) {
                                this.host.ui.notify('⚠️ Failed to save hash cache', 'warning');
                            }
                            await this.saveSortCache(
                                entry.algorithm,
                                result.committedPaths,
                                result.committedPaths[0] ?? null,
                                entry.visit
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
                        if ((await this.saveHashCache(entry.visit)) === false && !this._isStaleSimilarityRun(entry)) {
                            this.host.ui.notify('⚠️ Failed to save hash cache', 'warning');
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
                this.host.ui.notify(`❌ Error: ${error.message}`, 'error');
            }
        } finally {
            // The placement may have drawn the progress card (with no Cancel: no abort reaches Show, M7); a sort card
            // with no sort running can only be Show's leftover (core/progress.js, PR #85 review #14).
            this.host.progress.clearIfOrphaned();
        }
    }

    // A cached order's age, for its notice (format.js).
    formatTimeAgo(timestamp) {
        return formatTimeAgo(timestamp);
    }

    // ==================== HASHING ====================

    // The main-thread route, the pool's fallback lane. Its JXL decodes queue with the workers' (_decodeJxlForHash).
    computePerceptualHash(filePath, isStopped = null) {
        return MainThreadHash.hashFile(filePath, {
            isJxl: (p) => this.host.media.isJxl(p),
            decodeJxl: (p) => this._decodeJxlForHash(p, isStopped),
            releaseVideo: (v) => this.host.media.releaseVideo(v),
            toMediaUrl: this.host.media.toUrl,
        });
    }

    // Every JXL decode a hash asks for, one at a time app-wide (core/media.js, PR #87 review #1). `isStopped` lets a
    // stopped run's queued decode skip its turn.
    _decodeJxlForHash(filePath, isStopped = null) {
        return this.host.media.decodeJxl(filePath, { purpose: 'hash', signal: stoppedSignal(isStopped) });
    }

    // The parity diagnostic (G2 PR 2 T6, spec § 9.1, B5): every image on both hash routes, the report to the perf log.
    // It sorts nothing, writes no cache and offers nothing. It takes a run like a sort (the Cancel branch above aborts
    // its controller; a folder load makes it stale), and a stale run writes nothing at all.
    async _runHashParity() {
        const files = this.host.files.list();
        const images = files.filter((f) => !HashPool.isVideoPath(f.path)).map((f) => f.path);
        const videos = files.length - images.length;
        // Always, whatever the folder's size: the second pass freezes the app (Review Focus #5).
        const confirmed = this.host.ui.confirm(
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
            visit: this._visit,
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
                        this.host.progress.update({ phase, current, total });
                    }
                },
                isJxl: (p) => this.host.media.isJxl(p),
                videos,
            });
            if (this._isStaleSimilarityRun(run)) {
                return;
            }
            for (const line of HashParity.formatParityLines(report, { folder: run.visit.folder })) {
                this.host.log.perf(line);
            }
            this.lastHashParityReport = report;
            this.host.progress.clear();
            if (report.outcome === 'cancelled') {
                this.host.ui.notify('❌ Parity check cancelled', 'info');
            } else {
                this.host.ui.notify(
                    'Parity check done — see the perf log',
                    report.verdict === 'pass' ? 'success' : 'warning'
                );
            }
        } catch (error) {
            if (!this._isStaleSimilarityRun(run)) {
                console.error('Hash parity check failed:', error);
                this.host.progress.clear();
                this.host.ui.notify(`❌ Error: ${error.message}`, 'error');
            }
        } finally {
            pool?.terminate();
            this._endSimilarityRunState(run);
        }
    }

    // A similarity run's hold on core's sort run and on the Sort button, for a sort and the parity check alike (PR #87
    // review, held back: the parity check copied the run's). The button stays enabled: its press is now the run's
    // Cancel.
    _beginSimilarityRunState(run) {
        this.host.sorting.beginRun(run.controller);
        this._activeRun = run;
        this._runController = run.controller;
        this.controls?.setLabel('Cancel');
        if (this.controls) {
            this.controls.button.disabled = false;
        }
    }

    // Its release, in the run's finally. The label says what the next press does.
    _endSimilarityRunState(run) {
        this.host.sorting.endRun(run.controller);
        if (this._runController === run.controller) {
            this._activeRun = null;
            this._runController = null;
        }
        this._similarityRunCommitted = false;
        if (this.controls) {
            this.controls.button.disabled = false;
        }
        this._setLabelFromOrder();
    }

    // A fresh hash pool (G2 PR 2, B4) for one run or one placement. Its workers live for the pool's life, so the
    // caller terminates it in a finally. The main-thread route (computePerceptualHash) is its fallback lane.
    _createHashPool() {
        return new HashPool.HashPool({
            size: HashPool.POOL_SIZE,
            createWorker: () => new Worker(new URL('../workers/hash-worker.js', import.meta.url), { type: 'module' }),
            hashOnMainThread: (p, isStopped) => this.computePerceptualHash(p, isStopped),
            hashMainUrlPixels: (url) => MainThreadHash.hashImageUrl(url, { wantPixels: true }),
            makeCanaryImages: () => MainThreadHash.makeCanaryImages(),
            getJxlPngBytes: async (p, isStopped) => (await this._decodeJxlForHash(p, isStopped)).frames[0].pngBytes,
            isJxl: (p) => this.host.media.isJxl(p),
            toMediaUrl: this.host.media.toUrl,
        });
    }

    // The one hash-pool sequence (HashPool.hashThroughPool, PR #87 review #11), for a run's hash phase and a
    // placement's new files: into this folder's hash map, with this module's canary notice and session log.
    async _hashThroughPool(paths, options) {
        return HashPool.hashThroughPool(paths, {
            ...options,
            createPool: () => this._createHashPool(),
            store: (path, hash) => this.perceptualHashes.set(path, hash),
            onCanaryFailure: (detail) => this._reportHashCanaryFailure(detail),
            log: (message) => this.host.log.warn(message),
        });
    }

    // The pool's canary failed, so every file goes to the main-thread route. Said once per run or placement, and
    // logged.
    _reportHashCanaryFailure(detail) {
        this.host.ui.notify('⚠️ Background hashing check failed — hashing on the main thread', 'warning');
        this.host.log.warn(`Hash canary failed: ${detail}`);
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
        // Dead-code path in practice — callers gate every invocation behind clipVector truthy checks.
        if (!vec1 || !vec2 || vec1.length !== vec2.length) return 1;
        let dot = 0;
        for (let i = 0; i < vec1.length; i++) dot += vec1[i] * vec2[i];
        return 1 - dot;
    }

    // Run sorting in Web Worker to prevent UI freeze when window is minimized
    // An abort stops the sort here, not in the worker: sorting-worker.js's loops are synchronous and keep posting
    // progress until they end (T3 review), so no `{type:'abort'}` is posted (the worker's abort flag stays as its
    // message contract, unused by the module). On abort this call terminates its worker, rejects at once, and
    // ignores any message still queued, so a cancelled or stale similarity run neither waits out the sort nor
    // re-creates the progress card it no longer owns. A classic worker (plan D10): its tests need its CJS export.
    runSortingWorker(data) {
        const controller = this._runController;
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
                worker = new Worker(new URL('../workers/sorting-worker.js', import.meta.url));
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
                        this.host.progress.update({ phase: message, current, total });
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
}

// The cache IO and the placement (caches.js) are methods of the module, called as `this.…` as the run always did.
Object.assign(SimilarityModule.prototype, cacheMethods);
