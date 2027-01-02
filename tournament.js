// tournament.js
// TournamentManager — owns Tournament Mode UI lifecycle: config modal, pair display,
// summary modal, resume/invalidation prompts, IPC glue. Follows v2.0 modularization
// pattern (see fullscreen.js): receives MediaViewer dependencies via constructor;
// MediaViewer delegates to this.tournament.*.

import {
    TournamentEngine,
    SwissStrategy,
    validateTournamentState,
    movedPaths,
    rebaseTournamentState,
    InvalidTournamentStateError,
} from './tournament-engine.js';

// Trailing-edge debounce for state writes. Picks coalesce within this window into a
// single write of the latest state; a hard crash can lose at most this much progress.
const PERSIST_DEBOUNCE_MS = 500;

export class TournamentManager {
    constructor(host, options = {}) {
        // host: MediaViewer instance — provides mediaFiles, currentFolder, showNotification, etc.
        this.host = host;
        this.engine = null;
        this.options = options;
        // Debounced persistence state: one pending write at a time, one write chain per folder.
        this._persistTimer = null;
        this._persistPending = false;
        this._persistFolder = null;
        this.lastWriteFailed = false;
        // A failed write is said once per folder visit: releaseEngine makes a new one, and a write keeps the one of the
        // visit it started in, as a ratings save does. `note` is it on screen: Save & leave says more, and removes it.
        this.writeWarning = { warned: false, note: null };
        // One write chain per folder (PR #104 review round 2, #2): folder -> its last queued write. Writes to one
        // folder run in order; a hung write to another folder holds up nothing here.
        this._writes = new Map();
    }

    async handleStartClick(folderPath, rounds, opts = {}) {
        const files = this.host.mediaFiles.map((f) => f.path);
        if (files.length < 2) {
            this.host.showNotification('Tournament needs at least 2 files.', 'warning');
            return false;
        }
        const engineOptions = { rounds };
        if (opts.seedingPairings) {
            engineOptions.round1Pairings = opts.seedingPairings;
        }
        this.engine = new TournamentEngine(files, new SwissStrategy(), engineOptions);
        // flush()/_drain() write to this._persistFolder, which is otherwise only set by
        // _schedulePersist() (never called on the start path) — set it so the initial state
        // is persisted to the real folder, not null.
        this._persistFolder = folderPath;
        await this.flush();
        return true;
    }

    async handlePairResult(winner, loser) {
        if (!this.engine) return false;
        this.engine.recordResult(winner, loser);
        this._schedulePersist(this.host.baseFolderPath);
        return true;
    }

    async handlePairDraw(a, b, outcome) {
        if (!this.engine) return false;
        this.engine.recordDraw(a, b, outcome);
        this._schedulePersist(this.host.baseFolderPath);
        return true;
    }

    async handleApply() {
        if (!this.engine || !this.engine.isComplete()) {
            return { success: false, error: 'Tournament not complete' };
        }
        const assignments = {};
        for (const file of this.engine.files) {
            assignments[file] = this.engine.getTier(file);
        }
        const folder = this.host.baseFolderPath;
        // Every pick is on disk before the first file moves: a close, a crash or a power cut half way then leaves a saved
        // tournament to go on with. And no write may land after the delete, and bring the file back (round 3, #4).
        if (this._persistPending || this.lastWriteFailed) await this.flush();
        await this.waitForWriteTo(folder);
        if (this.lastWriteFailed) {
            return { success: false, error: 'its picks could not be saved first, so nothing was moved' };
        }
        const applied = this.engine;
        const result = await window.electronAPI.applyTournamentResults(folder, assignments);
        // Only the tournament it applied: another folder can open, and start its own, while main moves the files.
        if (this.engine !== applied) return result;
        if (!result.success) this._schedulePersist(folder);
        if (result.success) {
            this.engine = null;
        } else if (result.failed?.length > 0) {
            // Main moved the rest. They leave the tournament, or a second Apply would try each again, fail on it and never
            // finish (AI Pro hub, C02). The caller takes them off the list.
            const failed = new Set(result.failed.map((f) => f.path));
            result.movedPaths = applied.files.filter((f) => !failed.has(f));
            const hadUndo = applied.peekUndoKind() !== null;
            applied.retainFiles(failed);
            if (hadUndo) this.host.showNotification('Tournament undo history cleared', 'info');
        }
        return result;
    }

    async handleDiscard() {
        this.cancelPending(); // don't let a queued write recreate the file after delete
        this.engine = null;
        const folder = this.host.baseFolderPath; // before the wait: a folder can open during it
        await this.waitForWriteTo(folder); // nor a running one, whose rename would land after it
        const res = await window.electronAPI.deleteTournamentState(folder);
        if (res && res.success === false) {
            // Retry once — a transient IO/lock failure shouldn't orphan .tournament_state.json
            // and re-prompt resume next time. If it still fails, log (best-effort) and move on.
            const retry = await window.electronAPI.deleteTournamentState(folder);
            if (retry && retry.success === false) {
                window.electronAPI?.logError?.(
                    'Tournament discard: state delete failed twice: ' + (retry.error ?? 'unknown')
                );
            }
        }
    }

    // G1: may a saved state be shown and resumed at all? The resume path asks this before the
    // Continue prompt reads anything from it. Only a validation failure answers false: any other
    // error propagates, so a validator bug can never silently discard a legitimate save (a fresh
    // start would then overwrite it on the next persist).
    isLoadableState(state) {
        try {
            validateTournamentState(state);
            return true;
        } catch (err) {
            if (!(err instanceof InvalidTournamentStateError)) throw err;
            window.electronAPI?.logError?.({ level: 'warn', message: err.message, source: 'renderer' });
            return false;
        }
    }

    validateStateFile(state, currentFiles) {
        const moved = movedPaths(state.files, currentFiles); // the folder's path changed: those files are still here
        const stateSet = new Set(state.files.map((f) => moved.get(f) ?? f));
        const currentSet = new Set(currentFiles);
        const removed = [...stateSet].filter((f) => !currentSet.has(f));
        const added = [...currentSet].filter((f) => !stateSet.has(f));
        return {
            valid: removed.length === 0 && added.length === 0,
            removed,
            added,
        };
    }

    // Prune the live engine's file-set to only files still present in `currentFiles` (paths).
    // Idempotent — safe to call on every tournament entry. Files added to the folder since the
    // tournament started are ignored (they don't join an in-progress bracket). Schedules a
    // debounced persist if anything changed. Returns the number of files removed.
    reconcileWithFiles(currentFiles) {
        if (!this.engine) return 0;
        const currentSet = new Set(currentFiles);
        const removed = this.engine.files.filter((f) => !currentSet.has(f));
        if (removed.length > 0) {
            // The prune loop below stays UNTRACKED on purpose: {trackUndo:true} per file would
            // push an O(n) strategy.serialize() snapshot each, and a bulk reconcile can drop
            // hundreds at once — that is the CW-T/PR #55 24k perf win, undone. Instead drop the
            // whole session-only stack once, in O(1). Undoing PAST an untracked removal would
            // otherwise restore engine.files from a stale filesSnapshot but not strategy state,
            // stranding the file at Tier-0.
            const droppedUndo = this.engine.clearHistory();
            if (this.engine.isComplete()) {
                this.engine.retainFiles(this.engine.files.filter((f) => currentSet.has(f)));
            } else {
                for (const f of removed) this.engine.removeFile(f);
            }
            if (droppedUndo > 0) {
                this.host.showNotification(
                    `${removed.length} file${removed.length === 1 ? '' : 's'} left the folder — ` +
                        `tournament undo history cleared`,
                    'info'
                );
            }
            this._schedulePersist(this.host.baseFolderPath);
        }
        return removed.length;
    }

    // Resume, whether or not the file set changed: rebuild from the tournament's
    // ORIGINAL file set, then reconcile away files that no longer exist on disk. Files added to
    // the folder since the tournament started are simply ignored. Returns { ok, removedCount }.
    async handleResumeReconciled(state, currentFiles) {
        const here = rebaseTournamentState(state, currentFiles);
        this.engine = TournamentEngine.deserialize(here, here.files);
        // A flush with no pick yet would otherwise write this folder's tournament over the last folder's save.
        this._persistFolder = this.host.baseFolderPath;
        const removedCount = this.reconcileWithFiles(currentFiles);
        return { ok: true, removedCount };
    }

    getProgressText() {
        if (!this.engine) return '';
        const p = this.engine.getProgress();
        return `Round ${p.round} of ${p.totalRounds} · Game ${p.gameInRound}/${p.gamesInRound}`;
    }

    getTierBreakdownText() {
        if (!this.engine) return '';
        const opts = this.engine.strategy.options ?? { rounds: 3 };
        const R = opts.rounds;
        const bd = this.engine.getTierBreakdown();
        const parts = [];
        for (let i = R; i >= 0; i--) {
            parts.push(String(bd[i] ?? 0));
        }
        return `Tiers: ${parts.join('·')}`;
    }

    // Mark state dirty and arm a single trailing-edge timer. Non-blocking — the next
    // tournament pair renders without waiting for disk. Coalesces a burst of picks.
    _schedulePersist(folderPath) {
        this._persistFolder = folderPath;
        this._persistPending = true;
        if (this._persistTimer) return;
        this._persistTimer = setTimeout(() => {
            this._persistTimer = null;
            this._drain();
        }, PERSIST_DEBOUNCE_MS);
    }

    // Write the latest state if dirty, single-flight per folder: one write to the persist folder at a time.
    // It serializes the CURRENT engine state at call time, so draining always persists the latest picks.
    async _drain() {
        if (this._writes.has(this._persistFolder)) return; // a write is running; it re-drains on completion
        if (!this.engine) {
            // Nothing to write, and a flag left set would spin flush() and hand this write to the next tournament.
            this._persistPending = false;
            return;
        }
        if (!this._persistPending) return;
        this._persistPending = false;
        await this._startWrite(this._persistFolder, this.engine.serialize());
    }

    // One write of `state` to `folder`, queued behind that folder's chain. Never rejects; a failure is logged, said
    // on screen and sets lastWriteFailed. On settling it re-drains a pick that arrived meanwhile.
    _startWrite(folder, state) {
        const before = this._writes.get(folder);
        const warning = this.writeWarning;
        // Async, so a synchronous throw from the bridge rejects instead of reaching `finally` before `write` exists
        // (PR #104 review round 2, #4). An unqueued write still starts at once.
        const call = async () => window.electronAPI.writeTournamentState(folder, state);
        const write = (async () => {
            try {
                if (before) await before;
                const result = await call();
                if (result?.success === false) throw new Error(result.error);
                this.lastWriteFailed = false;
            } catch (err) {
                this.lastWriteFailed = true;
                window.electronAPI?.logError?.(
                    'Tournament persist failed: ' + (err && err.message ? err.message : err)
                );
                this._warnWriteFailed(folder, warning);
            } finally {
                // A later write to this folder may have queued behind this one: that one is now its chain.
                if (this._writes.get(folder) === write) this._writes.delete(folder);
                if (this._persistPending) this._drain(); // a pick arrived during the write
            }
        })();
        this._writes.set(folder, write);
        return write;
    }

    // Never throws: the folder's next write waits for the failed one, and would be lost with it.
    _warnWriteFailed(folder, warning) {
        if (warning.warned) return;
        warning.warned = true;
        try {
            // The folder written, not the host's: a folder load has set the next one's name before it releases this one.
            const text = `⚠️ Failed to save the tournament for ${window.electronAPI.path.basename(folder)}`;
            warning.note = this.host.showNotification(text, 'warning');
        } catch (err) {
            window.electronAPI?.logError?.('Tournament write warning failed: ' + err.message);
        }
    }

    // Tournament entry waits for its own folder's writes only: another folder's may hang on a slow share (PR #104
    // review rounds 1 and 2, #4 and #2).
    async waitForWriteTo(folder) {
        while (this._writes.has(folder)) {
            await this._writes.get(folder);
        }
    }

    // A folder switch drops the engine (G2 rating-data tail, member 6): a pick still in the debounce is written now,
    // to the folder it was made in, from a snapshot taken here, on that folder's chain, so the quit (flushPending)
    // and a resume's read wait for it. Never awaits.
    releaseEngine() {
        const owed = (this._persistPending || this.lastWriteFailed) && this.engine; // a failed save is tried once more
        this.cancelPending();
        if (owed) this._startWrite(this._persistFolder, this.engine.serialize());
        this.writeWarning = { warned: false, note: null };
        this.engine = null;
    }

    // Force the current engine state to disk now and await it. Used on must-be-durable
    // paths (start, Save & leave). Loops until fully quiescent — no write in flight and
    // nothing pending — so a pick that interleaved an in-flight write (which triggers a
    // re-drain) is also awaited: on return the latest state has been attempted. A failed write is
    // logged and sets lastWriteFailed, for a caller that can tell the user.
    async flush() {
        if (this._persistTimer) {
            clearTimeout(this._persistTimer);
            this._persistTimer = null;
        }
        if (!this.engine) return;
        this._persistPending = true;
        while (this._persistPending || this._writes.has(this._persistFolder)) {
            const write = this._writes.get(this._persistFolder);
            if (write) {
                await write;
            } else {
                await this._drain();
            }
        }
    }

    // What a quit owes: a queued or running write to any folder, and nothing else. flush() forces a write of the
    // engine as it stands.
    async flushPending() {
        if (this._persistPending || this.lastWriteFailed) {
            await this.flush(); // a completed tournament gets no leave prompt, so a failed last save went unsaid (B58)
        }
        while (this._writes.size > 0) {
            await Promise.all(this._writes.values());
        }
    }

    // Drop a pending write without writing (used before a delete; Apply writes it first).
    cancelPending() {
        if (this._persistTimer) {
            clearTimeout(this._persistTimer);
            this._persistTimer = null;
        }
        this._persistPending = false;
    }
}
