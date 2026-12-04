// The order on screen (v2 P1b, plan Task 3, D3–D4): the one commit a module's order goes through, Restore Order, the
// Tournament reset, and the will-change signal. v2 spec § 15: only this file assigns the list (MediaViewer's own
// reassigning methods aside, each reviewed in tests/like-or-skip-glue.test.js). alignToLive and the user mark moved
// here from similarity-sort.js, since they read core state and a module may not import core.
//
// Path identity is exact string equality: no case folding, no normalisation.

/**
 * Lay a computed order over the live file list. Returns the live objects: first those whose path is in
 * `orderedPaths`, in that order and each once; then every live file the order lacks, in live order.
 * Never mutates its inputs.
 */
export function alignToLive(orderedPaths, liveFiles) {
    const byPath = new Map();
    for (const file of liveFiles) {
        byPath.set(file.path, file);
    }
    const out = [];
    const placed = new Set();
    for (const p of orderedPaths) {
        const file = byPath.get(p);
        if (file !== undefined && !placed.has(p)) {
            placed.add(p);
            out.push(file);
        }
    }
    for (const file of liveFiles) {
        if (!placed.has(file.path)) {
            placed.add(file.path);
            out.push(file);
        }
    }
    return out;
}

// A history entry's stand-in in a mark: one frozen token per entry, so `userActedSince` still compares the top entry
// by identity, and a mark never hands out the entry itself. A module keeps its mark (host.order.mark()), and undo
// reads the entry (PR #1 review #5).
const entryTokens = new WeakMap();
function entryToken(entry) {
    if (entry === null || typeof entry !== 'object') {
        return entry;
    }
    let token = entryTokens.get(entry);
    if (token === undefined) {
        token = Object.freeze({});
        entryTokens.set(entry, token);
    }
    return token;
}

/** A frozen snapshot of everything a user action moves, compared later by `userActedSince`. */
export function takeUserMark(viewer) {
    const history = viewer.moveHistory;
    return Object.freeze({
        currentPath: viewer.mediaFiles[viewer.currentIndex]?.path ?? null,
        currentIndex: viewer.currentIndex,
        pairIndex: viewer.mlComparePairIndex,
        historyLength: history.length,
        historyTop: history.length > 0 ? entryToken(history[history.length - 1]) : null,
        mode: viewer.isTournamentMode ? 'tournament' : viewer.isCompareMode ? 'compare' : 'single',
    });
}

/** True when any field of the two marks differs. */
export function userActedSince(before, after) {
    return (
        before.currentPath !== after.currentPath ||
        before.currentIndex !== after.currentIndex ||
        before.pairIndex !== after.pairIndex ||
        before.historyLength !== after.historyLength ||
        before.historyTop !== after.historyTop ||
        before.mode !== after.mode
    );
}

export class OrderController {
    #listeners = [];

    /**
     * @param {object} viewer MediaViewer: reads and writes mediaFiles, currentIndex, originalMediaFiles, the two
     * sorted flags and mlComparePairIndex; reads isTournamentMode, isComputingHashes, isPredictionSorting,
     * _fileOpInFlight, _folderLoadInFlight and _orderGeneration; calls _onOrderChanged, _waitForRenderIdle, showMedia,
     * showNotification, _refuseIfFileOpInFlight, _refuseIfFolderLoadInFlight and updateSortPredictionButton.
     */
    constructor(viewer) {
        this.viewer = viewer;
    }

    // The order on screen is about to change (reason: 'folder' | 'restore' | 'tournament' | 'ai-sort'). Called
    // synchronously, before the change's first await, so a computed order waiting to commit goes stale before any
    // wait (G2 PR 1, F2). A throwing listener is logged and skipped. Returns a disposer.
    onWillChange(fn) {
        this.#listeners.push(fn);
        return () => {
            this.#listeners = this.#listeners.filter((l) => l !== fn);
        };
    }

    willChange(reason) {
        for (const fn of [...this.#listeners]) {
            try {
                fn(reason);
            } catch (err) {
                console.error('order.willChange listener failed:', err);
            }
        }
    }

    current() {
        const v = this.viewer;
        return v.isSortedBySimilarity ? 'similarity' : v.isSortedByPrediction ? 'prediction' : 'folder';
    }

    // Restore Order (G2 spec § 7, A1): the snapshot's order over the files still listed, then any file restored since
    // the sort (an undo) that the snapshot lacks; a moved file is not resurrected. An empty snapshot yields the live
    // list unchanged.
    originalOverLive() {
        const v = this.viewer;
        return alignToLive(
            v.originalMediaFiles.map((f) => f.path),
            v.mediaFiles
        );
    }

    // The one way a module's order reaches the screen (G2 PR 1, spec § 8, A4). It waits for an in-flight render, then
    // commits synchronously, or declines and writes nothing: { applied: false, reason: 'stale' | 'tournament' | 'busy'
    // | 'empty' | 'acted' }. `isLive`: the caller's own liveness (its run or offer not stale, its signal not
    // aborted). `mark`: the user mark from the caller's press (none for an order the user asked to see); a user who
    // acted since is not moved to the new order (PR #85 review #3). It renders nothing: the caller renders and sets
    // its own label, where its own flags are released (M6).
    async commit(paths, { kind, mark = null, isLive }) {
        if (kind !== 'similarity') {
            throw new Error(`order.commit: unknown kind ${kind}`);
        }
        // At the call, not after the wait (PR #1 review #9).
        if (typeof isLive !== 'function') {
            throw new TypeError('order.commit: isLive must be a function');
        }
        const v = this.viewer;
        const renderSettled = await v._waitForRenderIdle();

        // No await from here to the end of the commit: a file moved during one would come back.
        if (!isLive()) {
            return { applied: false, reason: 'stale' };
        }
        if (v.isTournamentMode) {
            return { applied: false, reason: 'tournament' };
        }
        if (v._fileOpInFlight) {
            // A file action is moving files: a reorder now would leave the screen and the cursor on different files
            // when it finishes. The caller offers "Show" instead.
            return { applied: false, reason: 'busy' };
        }
        if (v._folderLoadInFlight) {
            // A folder load is listing its files (M2): it bumps the run counter only after that await, so the caller's
            // stale check cannot see it yet. Same reasoning as the file action; the load then dismisses the offer.
            return { applied: false, reason: 'busy' };
        }
        if (v.mediaFiles.length === 0) {
            return { applied: false, reason: 'empty' };
        }
        // After 'empty': moving every file away is itself a user action, and a Show over the empty screen would do
        // nothing, so an emptied list ends quietly (F1) rather than as 'acted'.
        if (mark && userActedSince(mark, takeUserMark(v))) {
            // The user acted since the caller's press (navigated during its placement or the render wait): the order
            // waits on "Show" (spec D3, PR #85 review #3).
            return { applied: false, reason: 'acted' };
        }
        if (!renderSettled) {
            // The render-idle wait hit its cap with a render still running (PR #85 review #2): showMedia() would return
            // early on isLoading, leaving the screen on one file and the cursor on another. The caller turns 'busy'
            // into an offer or a re-offer.
            return { applied: false, reason: 'busy' };
        }
        // Restore Order's snapshot is taken here, at the commit. A forced re-sort from the sorted state keeps the
        // existing one, so Restore Order still returns to the true disk order.
        if (!v.isSortedBySimilarity) {
            v.originalMediaFiles = [...v.mediaFiles];
        }
        // The computed order over the live list: a file moved since is dropped, a file restored after the order was
        // computed is kept (appended).
        v.mediaFiles = alignToLive(paths, v.mediaFiles);
        v.isSortedBySimilarity = true;
        // The cursor first: a module's files.onOrderChanged listener reads it (PR #1 review #4).
        v.currentIndex = 0;
        v._onOrderChanged('other');
        return { applied: true, committedPaths: v.mediaFiles.map((f) => f.path) };
    }

    // The one Restore Order protocol (PR #85 #21): `kind` 'similarity' (the Sort button's Restore Order) or
    // 'prediction' (the AI sort's toggle-off). Each caller has passed its own refusals.
    async restore(kind) {
        if (kind !== 'similarity' && kind !== 'prediction') {
            throw new Error(`order.restore: unknown kind ${kind}`);
        }
        const v = this.viewer;
        const prediction = kind === 'prediction';
        // The order on screen changes, so it signals first (G2 PR 1, F2): a pending "Show" offer is dismissed, and a
        // Show whose apply is in flight goes stale and commits nothing over the restored order. Before the wait below,
        // so a press refused after the wait has already dismissed the offer, by design.
        this.willChange('restore');
        // Any order committed during the wait (a folder load, a sort) bumps this; see the re-check below.
        const orderGen = v._orderGeneration;
        // showMedia() returns early on isLoading: a restore committed mid-render would leave the screen on another
        // file than the cursor, and a rating key would then move a file the user has not seen (T6). The wait is
        // capped: a render still running at the cap refuses the restore (PR #85 review #2). The trade-off: a
        // stranded isLoading now keeps Restore Order refusing, instead of restoring under a render.
        if (!(await v._waitForRenderIdle())) {
            v.showNotification('Wait for the file to finish loading', 'info');
            return;
        }
        // The wait yielded: re-check, with no await from here to the commit. First, another order committed during
        // the wait: its originalMediaFiles may no longer be the folder order (a cache-hit similarity sort snapshots
        // the order on screen, and its finally releases the sort run), so every flag below can pass and restoring now
        // would restore to the sorted order (fix round 1). Then: already restored (a second press, a folder load), a
        // re-sort or an AI sort started (the re-sort chip can start one), or Tournament mode.
        if (v._orderGeneration !== orderGen) {
            return;
        }
        const stillSorted = prediction ? v.isSortedByPrediction : v.isSortedBySimilarity;
        if (!stillSorted || v.isTournamentMode || v.isComputingHashes || v.isPredictionSorting) {
            return;
        }
        if (v._refuseIfFileOpInFlight() || v._refuseIfFolderLoadInFlight()) {
            return;
        }
        v.mediaFiles = this.originalOverLive();
        if (prediction) {
            v.isSortedByPrediction = false;
        } else {
            v.isSortedBySimilarity = false;
        }
        // The cursor first: a module's files.onOrderChanged listener reads it (PR #1 review #4).
        if (prediction) {
            v.mlComparePairIndex = 0;
        }
        v.currentIndex = 0;
        v._onOrderChanged('other');
        await v.showMedia();
        if (prediction) {
            v.updateSortPredictionButton();
            v.showNotification('Restored original order', 'info');
        } else {
            v.showNotification('📋 Restored original order', 'success');
            v.sortSimilarityBtn.querySelector('.btn-label').textContent = 'Sort by Similarity';
        }
    }

    // Tournament mode is strict + deterministic: it operates on the canonical folder order, not a transient sort.
    // Restore the pre-sort order (if any) on entry. predictionScores are kept so the config modal's AI-seeding option
    // still works — that's the in-tournament equivalent of sorting first.
    restoreForTournament() {
        const v = this.viewer;
        // A pending similarity order is not for Tournament mode (G2 PR 1), and a Show whose apply is in flight must
        // not commit behind the config modal: isTournamentMode is set only at Start (F2).
        this.willChange('tournament');
        if ((v.isSortedBySimilarity || v.isSortedByPrediction) && v.originalMediaFiles.length > 0) {
            v.mediaFiles = this.originalOverLive();
        }
        v.isSortedBySimilarity = false;
        v.isSortedByPrediction = false;
        v.mlComparePairIndex = 0;
        v.currentIndex = 0;
        v._onOrderChanged('other'); // after the cursor (PR #1 review #4)
        const simLabel = v.sortSimilarityBtn?.querySelector('.btn-label');
        if (simLabel) simLabel.textContent = 'Sort by Similarity';
    }
}
