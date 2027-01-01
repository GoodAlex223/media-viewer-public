// tournament-engine.js
// Tournament engine + pluggable pairing strategies.
// Pure ES module — imported by both tournament.js (renderer) and Vitest tests.
// Unlike sorting-worker.js (loaded as a Web Worker), this file is consumed via
// ES module import, so it does NOT use the conditional CJS export pattern.

// Session-only undo is capped to bound RAM on long sessions over large folders.
// Most history entries hold a cheap O(1) inverse-delta; only a pick that empties a round
// (round-boundary) captures a full O(n) strategy snapshot, so 100 × O(n) is the worst-case ceiling.
const UNDO_HISTORY_CAP = 100;

// Saved state is untrusted input (G1): .tournament_state.json travels with the media folder, and
// the resume prompt and the summary read it. TournamentEngine.deserialize validates before
// constructing anything; SwissStrategy.deserialize deliberately does not (it also restores trusted
// in-memory undo snapshots, after the history entry is popped — deep review #11). Rounds follow the config modal's own clamp; the summary iterates tiers 0..rounds, so
// the upper bound matters beyond type safety. Integer-ness is the safety property for counts;
// the 2 × rounds bound on a win count is deliberately loose (a file gains at most one win per
// round — pinned by a property test), so a bound that turned out tight cannot reject a legitimate
// save. Unknown fields are ignored, keeping the format forward-compatible.
export const MAX_ROUNDS = 50;

export class InvalidTournamentStateError extends Error {
    constructor(reason) {
        super(`Invalid tournament state: ${reason}`);
        this.name = 'InvalidTournamentStateError';
    }
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = (v) => Number.isSafeInteger(v) && v >= 0;
const isRounds = (v) => Number.isSafeInteger(v) && v >= 1 && v <= MAX_ROUNDS;
const isStringArray = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');

function requireValid(ok, reason) {
    if (!ok) throw new InvalidTournamentStateError(reason);
}

// SwissStrategy.serialize()'s shape. Returns `s` unchanged, or throws InvalidTournamentStateError.
export function validateStrategyState(s) {
    requireValid(isPlainObject(s), 'strategy state is not an object');
    requireValid(isStringArray(s.files), 'strategy files');
    requireValid(isPlainObject(s.options) && isRounds(s.options.rounds), 'strategy rounds');
    const maxWins = 2 * s.options.rounds;
    requireValid(
        Array.isArray(s.winCounts) &&
            s.winCounts.every(
                (e) =>
                    Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' && isCount(e[1]) && e[1] <= maxWins
            ),
        'win counts'
    );
    requireValid(isStringArray(s.playedPairs), 'played pairs');
    requireValid(isStringArray(s.byes), 'byes');
    requireValid(isCount(s.currentRound), 'current round');
    requireValid(
        Array.isArray(s.roundQueue) && s.roundQueue.every((p) => isStringArray(p) && p.length === 2),
        'round queue'
    );
    requireValid(isCount(s.gamesPlayed), 'strategy game count');
    // Membership (deep review #14): shape alone let a planted state name a file outside the
    // tournament in its queue; the missing-file net's removeFile() then did nothing for it and the
    // render recursed once per media file. Every reachable state keeps these (property test).
    const files = new Set(s.files);
    requireValid(
        s.roundQueue.every(([a, b]) => a !== b && files.has(a) && files.has(b)),
        'round queue names a file outside the tournament'
    );
    requireValid(
        s.byes.every((f) => files.has(f)),
        'byes name a file outside the tournament'
    );
    requireValid(
        s.winCounts.every(([f]) => files.has(f)),
        'win counts name a file outside the tournament'
    );
    return s;
}

// TournamentEngine.serialize()'s shape, version 1 or 2. Returns `json` unchanged, or throws
// InvalidTournamentStateError.
export function validateTournamentState(json) {
    requireValid(isPlainObject(json), 'not an object');
    requireValid(json.version === 1 || json.version === 2, 'unsupported version');
    requireValid(json.strategy === 'swiss', 'unknown strategy');
    requireValid(isStringArray(json.files), 'files');
    requireValid(
        json.options === undefined ||
            (isPlainObject(json.options) && (json.options.rounds === undefined || isRounds(json.options.rounds))),
        'rounds'
    );
    requireValid(json.gamesPlayed === undefined || isCount(json.gamesPlayed), 'game count');
    requireValid(json.createdAt === undefined || Number.isFinite(json.createdAt), 'start time');
    validateStrategyState(json.strategyState);
    const tournamentFiles = new Set(json.files);
    requireValid(
        json.strategyState.files.every((f) => tournamentFiles.has(f)),
        'strategy files outside the tournament'
    );
    return json;
}

// A save holds full paths, but it travels with its folder: after a rename, a move, another drive letter or another
// spelling of the folder, none of them is listed, and a resume dropped every file with its picks. A tournament covers one
// folder, so a saved path that is not listed means the listed file of the same name. Saved path -> listed path, for the
// saved files that moved; never two onto one, so a planted save cannot make a pair of one file.
export function movedPaths(savedFiles, currentFiles) {
    const nameOf = (p) => p.split(/[\\/]/).pop();
    const byName = new Map(currentFiles.map((f) => [nameOf(f), f]));
    const taken = new Set(savedFiles); // a saved file that is still listed has taken its own name
    const moved = new Map();
    for (const f of savedFiles) {
        const target = byName.get(nameOf(f));
        if (target === undefined || taken.has(target)) continue;
        taken.add(target);
        moved.set(f, target);
    }
    return moved;
}

// A validated save with its moved files under their listed paths (movedPaths).
export function rebaseTournamentState(json, currentFiles) {
    const moved = movedPaths(json.files, currentFiles);
    if (moved.size === 0) return json;
    const at = (f) => moved.get(f) ?? f;
    const s = json.strategyState;
    const strategyState = {
        ...s,
        files: s.files.map(at),
        winCounts: s.winCounts.map(([f, wins]) => [at(f), wins]),
        playedPairs: s.playedPairs.map((key) => key.split('|').map(at).sort().join('|')), // _pairKey's form
        byes: s.byes.map(at),
        roundQueue: s.roundQueue.map((pair) => pair.map(at)),
    };
    return { ...json, files: json.files.map(at), strategyState };
}

export class SwissStrategy {
    constructor() {
        this.files = [];
        this.options = { rounds: 3 };
        this.winCounts = new Map();
        this.playedPairs = new Set();
        this.byes = new Set();
        this.currentRound = 0;
        this.roundQueue = [];
        this.gamesPlayed = 0;
    }

    init(files, options = {}) {
        // round1Pairings is a one-shot seeding hint; it must not persist in this.options
        // (would corrupt round 2+ if re-applied, and is irrelevant on resume).
        const { round1Pairings, ...restOptions } = options;
        this.files = [...files];
        this.options = { rounds: 3, ...restOptions };
        this.winCounts = new Map(files.map((f) => [f, 0]));
        this.playedPairs = new Set();
        this.byes = new Set();
        this.currentRound = 1;
        this.gamesPlayed = 0;

        if (round1Pairings && Array.isArray(round1Pairings) && round1Pairings.length > 0) {
            this.roundQueue = round1Pairings.map((p) => [p[0], p[1]]);
            // Identify any file that didn't appear in the seeding → bye (matches the
            // unmatched-leftover behavior in _buildRoundPairings).
            const paired = new Set();
            for (const [a, b] of round1Pairings) {
                paired.add(a);
                paired.add(b);
            }
            for (const file of this.files) {
                if (!paired.has(file)) {
                    this.byes.add(file);
                    this.winCounts.set(file, 1);
                }
            }
        } else {
            this.roundQueue = this._buildRoundPairings();
        }
    }

    _pairKey(a, b) {
        return [a, b].sort().join('|');
    }

    _shuffle(arr) {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }

    _buildRoundPairings() {
        // Group files by current win count
        const buckets = new Map();
        for (const file of this.files) {
            const wins = this.winCounts.get(file) ?? 0;
            if (!buckets.has(wins)) buckets.set(wins, []);
            buckets.get(wins).push(file);
        }

        // Process buckets from highest win count down
        const sortedWinCounts = Array.from(buckets.keys()).sort((a, b) => b - a);
        const pairs = [];
        let unmatched = null;

        for (const wins of sortedWinCounts) {
            const bucket = this._shuffle([...buckets.get(wins)]);
            // consumed[i] marks bucket[i] as already placed; `head` is the lowest
            // un-consumed index. Replaces O(n) array splices with O(1) marking so a
            // single giant round-1 bucket builds in O(n) instead of O(n²).
            const consumed = new Array(bucket.length).fill(false);
            let remaining = bucket.length;
            let head = 0;

            // Carry-over from previous bucket (cross-bucket pairing)
            if (unmatched !== null && remaining > 0) {
                let oppIdx = -1;
                for (let k = 0; k < bucket.length; k++) {
                    if (consumed[k]) continue;
                    if (!this.playedPairs.has(this._pairKey(unmatched, bucket[k]))) {
                        oppIdx = k;
                        break;
                    }
                }
                if (oppIdx === -1) {
                    for (let k = 0; k < bucket.length; k++) {
                        if (!consumed[k]) {
                            oppIdx = k;
                            break;
                        }
                    }
                }
                if (oppIdx !== -1) {
                    consumed[oppIdx] = true;
                    remaining--;
                    pairs.push([unmatched, bucket[oppIdx]]);
                }
                unmatched = null;
            }

            // Pair within the bucket — scan all un-consumed index pairs in order and take the
            // first un-played pair (mirrors the original double loop), falling back to a rematch
            // of the first two un-consumed only when no un-played pair remains anywhere.
            while (remaining >= 2) {
                while (consumed[head]) head++;
                let aIdx = -1;
                let bIdx = -1;
                outer: for (let i = head; i < bucket.length; i++) {
                    if (consumed[i]) continue;
                    for (let j = i + 1; j < bucket.length; j++) {
                        if (consumed[j]) continue;
                        if (!this.playedPairs.has(this._pairKey(bucket[i], bucket[j]))) {
                            aIdx = i;
                            bIdx = j;
                            break outer;
                        }
                    }
                }
                if (aIdx === -1) {
                    // All remaining un-consumed members have played each other — accept a rematch
                    // of the first two un-consumed (matches the original aIdx=0,bIdx=1 fallback).
                    aIdx = head;
                    for (let j = aIdx + 1; j < bucket.length; j++) {
                        if (!consumed[j]) {
                            bIdx = j;
                            break;
                        }
                    }
                }
                consumed[aIdx] = true;
                consumed[bIdx] = true;
                remaining -= 2;
                pairs.push([bucket[aIdx], bucket[bIdx]]);
            }

            if (remaining === 1) {
                while (consumed[head]) head++;
                const leftover = bucket[head];
                // Prefer to keep an un-bye'd file as the carry-over (so the bye doesn't double up)
                if (unmatched && this.byes.has(leftover) && !this.byes.has(unmatched)) {
                    pairs.push([unmatched, leftover]);
                    unmatched = null;
                } else {
                    unmatched = leftover;
                }
            }
        }

        // Award bye to leftover unmatched file
        if (unmatched) {
            this.byes.add(unmatched);
            this.winCounts.set(unmatched, (this.winCounts.get(unmatched) ?? 0) + 1);
        }

        return pairs;
    }

    getNextPair() {
        while (this.roundQueue.length === 0) {
            if (this.currentRound >= this.options.rounds) {
                return null;
            }
            this.currentRound++;
            this.roundQueue = this._buildRoundPairings();
            if (this.roundQueue.length === 0 && this.currentRound >= this.options.rounds) {
                return null;
            }
        }
        return [this.roundQueue[0][0], this.roundQueue[0][1]];
    }

    recordResult(winner, loser) {
        if (this.roundQueue.length === 0) {
            throw new Error('No active pair to record');
        }
        const [a, b] = this.roundQueue[0];
        const validPair = (winner === a && loser === b) || (winner === b && loser === a);
        if (!validPair) {
            throw new Error(
                `Invalid result: expected winner/loser from current pair [${a}, ${b}], got winner=${winner}, loser=${loser}`
            );
        }
        this.roundQueue.shift();
        this.winCounts.set(winner, (this.winCounts.get(winner) ?? 0) + 1);
        this.playedPairs.add(this._pairKey(a, b));
        this.gamesPlayed++;
    }

    recordDraw(a, b, outcome) {
        if (this.roundQueue.length === 0) {
            throw new Error('No active pair to record');
        }
        const [x, y] = this.roundQueue[0];
        const validPair = (a === x && b === y) || (a === y && b === x);
        if (!validPair) {
            throw new Error(`Invalid draw: expected the current pair [${x}, ${y}], got [${a}, ${b}]`);
        }
        this.roundQueue.shift();
        if (outcome === 'win') {
            this.winCounts.set(a, (this.winCounts.get(a) ?? 0) + 1);
            this.winCounts.set(b, (this.winCounts.get(b) ?? 0) + 1);
        }
        // outcome === 'lose' → neither file gains a win
        this.playedPairs.add(this._pairKey(x, y));
        this.gamesPlayed++;
    }

    removeFile(file) {
        if (!this.files.includes(file)) return;

        this.files = this.files.filter((f) => f !== file);
        this.winCounts.delete(file);
        this.byes.delete(file);

        for (const key of [...this.playedPairs]) {
            const [x, y] = key.split('|');
            if (x === file || y === file) {
                this.playedPairs.delete(key);
            }
        }

        const orphans = [];
        const survivingQueue = [];
        for (const [a, b] of this.roundQueue) {
            if (a === file) {
                orphans.push(b);
            } else if (b === file) {
                orphans.push(a);
            } else {
                survivingQueue.push([a, b]);
            }
        }
        this.roundQueue = survivingQueue;

        while (orphans.length >= 2) {
            const a = orphans.shift();
            const b = orphans.shift();
            this.roundQueue.push([a, b]);
        }
        if (orphans.length === 1) {
            const lone = orphans[0];
            this.byes.add(lone);
            this.winCounts.set(lone, (this.winCounts.get(lone) ?? 0) + 1);
        }
    }

    // Every file but `keep` (a Set) leaves a completed tournament: nobody waits for an opponent, so unlike removeFile it
    // has no free win to give, and one pass is enough.
    retainFiles(keep) {
        this.files = this.files.filter((f) => keep.has(f));
        this.winCounts = new Map([...this.winCounts].filter(([f]) => keep.has(f)));
        this.byes = new Set([...this.byes].filter((f) => keep.has(f)));
        this.playedPairs = new Set([...this.playedPairs].filter((key) => key.split('|').every((f) => keep.has(f))));
    }

    isComplete() {
        return this.currentRound >= this.options.rounds && this.roundQueue.length === 0;
    }

    getTier(file) {
        return this.winCounts.get(file) ?? 0;
    }

    getProgress() {
        const gamesPerRound = Math.floor(this.files.length / 2);
        const gamesTotal = gamesPerRound * this.options.rounds;
        return {
            round: this.currentRound,
            totalRounds: this.options.rounds,
            gameInRound: gamesPerRound - this.roundQueue.length,
            gamesInRound: gamesPerRound,
            gamesPlayed: this.gamesPlayed,
            gamesTotal,
        };
    }

    serialize() {
        return {
            files: [...this.files],
            options: { ...this.options },
            winCounts: Array.from(this.winCounts.entries()),
            playedPairs: Array.from(this.playedPairs),
            byes: Array.from(this.byes),
            currentRound: this.currentRound,
            roundQueue: this.roundQueue.map((p) => [...p]),
            gamesPlayed: this.gamesPlayed,
        };
    }

    // Restores TRUSTED state: an in-memory undo snapshot, or a strategyState that
    // TournamentEngine.deserialize has already validated. It must not validate itself (deep review
    // #11): undo calls it after popping the history entry, so a throw there lost the entry.
    static deserialize(json) {
        const s = new SwissStrategy();
        s.files = [...json.files];
        s.options = { ...json.options };
        s.winCounts = new Map(json.winCounts);
        s.playedPairs = new Set(json.playedPairs);
        s.byes = new Set(json.byes);
        s.currentRound = json.currentRound;
        s.roundQueue = json.roundQueue.map((p) => [...p]);
        s.gamesPlayed = json.gamesPlayed;
        return s;
    }

    // Capture a cheap undo token for the pick ABOUT to be recorded (call before
    // recordResult/recordDraw mutates). Returns a full snapshot when this pick empties the
    // round (so undo can also rewind the subsequent non-deterministic round rebuild), else a
    // compact inverse-delta holding just the current pair. The engine augments a delta with
    // `winner` (result) or `outcome` (draw) before storing it.
    captureUndo() {
        if (this.roundQueue.length <= 1) {
            return { kind: 'snapshot', strategyStateSnapshot: this.serialize() };
        }
        return { kind: 'delta', pair: [...this.roundQueue[0]] };
    }

    // Reverse a pick from a captureUndo() record (augmented by the engine).
    applyUndo(record) {
        if (record.kind === 'snapshot') {
            const restored = SwissStrategy.deserialize(record.strategyStateSnapshot);
            Object.assign(this, restored);
            return;
        }
        const [a, b] = record.pair;
        this.roundQueue.unshift([a, b]);
        this.playedPairs.delete(this._pairKey(a, b));
        this.gamesPlayed--;
        if (record.winner !== undefined) {
            // result: the winner gained one win
            this.winCounts.set(record.winner, (this.winCounts.get(record.winner) ?? 0) - 1);
        } else if (record.outcome === 'win') {
            // draw 'win': both files gained a win
            this.winCounts.set(a, (this.winCounts.get(a) ?? 0) - 1);
            this.winCounts.set(b, (this.winCounts.get(b) ?? 0) - 1);
        }
        // draw 'lose': neither gained a win → nothing to decrement
    }
}

export class TournamentEngine {
    constructor(files, strategy, options = {}) {
        this.files = [...files];
        this.strategy = strategy;
        this.history = [];
        this.createdAt = Date.now();
        this.strategy.init(this.files, options);
    }

    getCurrentPair() {
        const pair = this.strategy.getNextPair();
        if (!pair) return null;
        return { left: pair[0], right: pair[1] };
    }

    recordResult(winner, loser) {
        const undo = this.strategy.captureUndo();
        undo.winner = winner; // augment a delta; ignored by applyUndo for a snapshot
        const progressBefore = this.strategy.getProgress();
        this.strategy.recordResult(winner, loser);
        this.history.push({
            kind: 'pick',
            winner,
            loser,
            round: progressBefore.round,
            gameIndex: progressBefore.gamesPlayed,
            timestamp: Date.now(),
            undo,
            // Engine-level files list captured separately so undo() can rewind a removeFile()
            // that happened between picks (getTierBreakdown/handleApply read engine.files).
            filesSnapshot: [...this.files],
        });
        if (this.history.length > UNDO_HISTORY_CAP) this.history.shift();
    }

    recordDraw(a, b, outcome) {
        const undo = this.strategy.captureUndo();
        undo.outcome = outcome; // augment a delta; ignored by applyUndo for a snapshot
        const progressBefore = this.strategy.getProgress();
        this.strategy.recordDraw(a, b, outcome);
        this.history.push({
            kind: 'pick',
            draw: true,
            outcome,
            a,
            b,
            round: progressBefore.round,
            gameIndex: progressBefore.gamesPlayed,
            timestamp: Date.now(),
            undo,
            filesSnapshot: [...this.files],
        });
        if (this.history.length > UNDO_HISTORY_CAP) this.history.shift();
    }

    // Reverse exactly one history entry, whatever its kind. Returns the popped entry (or null).
    // Prefer undoUserAction() for user-facing undo — it also absorbs system `prune` entries.
    undo() {
        if (this.history.length === 0) return null;
        const entry = this.history.pop();
        this.strategy.applyUndo(entry.undo);
        if (entry.filesSnapshot) {
            this.files = [...entry.filesSnapshot];
        }
        return entry;
    }

    // A `prune` entry is system-initiated — the renderer removing a file the user did not act on:
    // the -1 auto-prune (an engine file absent from mediaFiles), the skip of a file that failed to
    // load or decode, and the pre-summary prune of unlisted files. It is reversed transparently as
    // part of the following user undo, so it never costs the user a press. Everything else
    // (`pick`, `special`) is a user action.
    // Entries written before G2 carry no `kind`; they are picks.
    _isUserEntry(entry) {
        return (entry.kind ?? 'pick') !== 'prune';
    }

    // Newest user entry, looking past trailing system prunes. Does NOT mutate.
    // Returns null when there is nothing the user can undo (empty, or prunes only).
    peekUndoEntry() {
        for (let i = this.history.length - 1; i >= 0; i--) {
            if (this._isUserEntry(this.history[i])) return this.history[i];
        }
        return null;
    }

    peekUndoKind() {
        const entry = this.peekUndoEntry();
        return entry ? (entry.kind ?? 'pick') : null;
    }

    // Reverse trailing system prunes, then exactly one user entry; return that entry so the
    // caller can read its `meta`. Mutates nothing when there is no user entry to reverse.
    undoUserAction() {
        if (this.peekUndoEntry() === null) return null;
        let entry = this.undo();
        while (entry && !this._isUserEntry(entry)) {
            entry = this.undo();
        }
        return entry;
    }

    // `trackUndo: true` records a snapshot-based undo entry BEFORE removing, so a later undo()
    // fully reverses a mid-tournament removal — restoring the strategy state (files/byes/
    // winCounts/roundQueue), not just engine.files. Without it, the O(1) inverse-delta of the
    // picks recorded before the removal cannot resurrect the removed file's strategy state,
    // corrupting the tournament on undo-past-a-removal.
    //
    // `kind` places the entry on the unified undo stack (G2):
    //   'prune'   (default) — system-initiated, absorbed transparently by undoUserAction()
    //   'special' — the renderer's special-folder move, a user action worth one Undo press
    // `meta` is an opaque renderer payload (the moveHistory entry) stored and handed back by
    // peekUndoEntry()/undoUserAction(); the engine never inspects it.
    removeFile(filePath, { trackUndo = false, kind = 'prune', meta = null } = {}) {
        if (!this.files.includes(filePath)) return;
        if (trackUndo) {
            // Same entry shape as a boundary-snapshot pick, so undo() reverses it with no extra
            // dispatch: applyUndo restores the strategy from the snapshot, filesSnapshot restores
            // engine.files. Snapshot is captured BEFORE the mutations below.
            this.history.push({
                kind,
                file: filePath,
                meta,
                undo: { kind: 'snapshot', strategyStateSnapshot: this.strategy.serialize() },
                filesSnapshot: [...this.files],
            });
            if (this.history.length > UNDO_HISTORY_CAP) this.history.shift();
        }
        this.files = this.files.filter((f) => f !== filePath);
        this.strategy.removeFile(filePath);
    }

    // Discard the entire session-only undo stack in O(1). Used where a bulk mutation would
    // otherwise need one O(n) strategy snapshot per file (reconcileWithFiles' prune can drop
    // hundreds at once on a 24k folder — that would undo the PR #55 perf win). Dropping is NOT
    // undoing: strategy state stands, only the ability to reverse it is given up. Honest
    // outcome: peekUndoKind() -> null, the button disables, Ctrl+A says "Nothing to undo".
    // Returns the number of entries dropped so the caller can decide whether to notify.
    clearHistory() {
        const dropped = this.history.length;
        this.history = [];
        return dropped;
    }

    // Remove ONE entry without reversing it. For a `special` entry whose disk restore is
    // permanently failing: reversing it is impossible (the file is not on disk), and leaving it
    // on top wedges every later undo, since each press retries the same absent path.
    // Returns true if the entry was found and removed.
    dropEntry(entry) {
        const i = this.history.lastIndexOf(entry);
        if (i === -1) return false;
        this.history.splice(i, 1);
        return true;
    }

    // A completed tournament goes on with `kept` only, after an Apply that moved the rest. removeFile file by file walks
    // every played pair each time: about two minutes for 24,000 files. Its undo stack goes, as with any untracked removal; returns how many picks.
    retainFiles(kept) {
        const keep = new Set(kept);
        this.files = this.files.filter((f) => keep.has(f));
        this.strategy.retainFiles(keep);
        return this.clearHistory();
    }

    isComplete() {
        return this.strategy.isComplete();
    }

    getTier(filePath) {
        return this.strategy.getTier(filePath);
    }

    getTierBreakdown() {
        const bd = {};
        for (const file of this.files) {
            const tier = this.strategy.getTier(file);
            bd[tier] = (bd[tier] ?? 0) + 1;
        }
        return bd;
    }

    getProgress() {
        return this.strategy.getProgress();
    }

    serialize() {
        return {
            version: 2,
            strategy: this.strategy.constructor.name === 'SwissStrategy' ? 'swiss' : 'unknown',
            files: [...this.files],
            options: { ...(this.strategy.options ?? {}) },
            createdAt: this.createdAt,
            lastUpdatedAt: Date.now(),
            // Session-only undo (D1): history is NOT persisted. Expose gamesPlayed so the
            // resume prompt can show progress without parsing strategyState.
            gamesPlayed: this.strategy.getProgress().gamesPlayed,
            strategyState: this.strategy.serialize(),
        };
    }

    static deserialize(json, files) {
        // Throws InvalidTournamentStateError (version and strategy included) before anything is built.
        validateTournamentState(json);
        let strategy;
        if (json.strategy === 'swiss') {
            strategy = SwissStrategy.deserialize(json.strategyState);
        } else {
            throw new Error(`Unknown strategy: ${json.strategy}`);
        }
        const eng = Object.create(TournamentEngine.prototype);
        eng.files = [...files];
        eng.strategy = strategy;
        // Session-only undo (D1): any persisted history (v1) is intentionally dropped.
        eng.history = [];
        eng.createdAt = json.createdAt;
        return eng;
    }
}
