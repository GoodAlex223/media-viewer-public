import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TournamentManager } from '../tournament.js';
import { TournamentEngine, SwissStrategy } from '../tournament-engine.js';

function makeHost(mediaFiles = []) {
    return {
        mediaFiles: mediaFiles.map((p) => ({ path: p })),
        showNotification: vi.fn(),
        baseFolderPath: '/test/folder',
    };
}

let origWindow;
beforeEach(() => {
    origWindow = globalThis.window;
    globalThis.window = {
        electronAPI: {
            writeTournamentState: vi.fn().mockResolvedValue({ success: true }),
            deleteTournamentState: vi.fn().mockResolvedValue({ success: true }),
            applyTournamentResults: vi.fn().mockResolvedValue({ success: true, moved: 2, failed: [] }),
            path: { basename: (p) => p.slice(p.lastIndexOf('/') + 1) },
        },
    };
});
afterEach(() => {
    globalThis.window = origWindow;
});

describe('TournamentManager.handleStartClick', () => {
    it('returns false and shows notification when N<2', async () => {
        const host = makeHost(['a.jpg']);
        const tm = new TournamentManager(host);
        const ok = await tm.handleStartClick('/test/folder', 3);
        expect(ok).toBe(false);
        expect(host.showNotification).toHaveBeenCalled();
        expect(tm.engine).toBeNull();
    });

    it('returns true and creates engine when N>=2', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        const ok = await tm.handleStartClick('/test/folder', 3);
        expect(ok).toBe(true);
        expect(tm.engine).toBeTruthy();
        expect(tm.engine.files.length).toBe(4);
        expect(globalThis.window.electronAPI.writeTournamentState).toHaveBeenCalled();
    });

    it('persists the initial state to the given folder (not null) on start', async () => {
        // Regression: handleStartClick must set _persistFolder before flush(), else _drain()
        // writes to a null folder, path.join(null,…) throws in main, the error is swallowed,
        // and the started tournament is not persisted until the first pick.
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);

        const calls = globalThis.window.electronAPI.writeTournamentState.mock.calls;
        expect(calls.length).toBeGreaterThanOrEqual(1);
        const [folderArg, stateArg] = calls[0];
        expect(folderArg).toBe('/test/folder'); // null before the fix
        expect(stateArg).toBeTruthy();
    });
});

describe('TournamentManager.handlePairResult', () => {
    it('records the result and persists state', async () => {
        const host = makeHost(['a.jpg', 'b.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 1);

        const pair = tm.engine.getCurrentPair();
        const ok = await tm.handlePairResult(pair.left, pair.right);
        expect(ok).toBe(true);
        expect(tm.engine.history.length).toBe(1);
        await tm.flush(); // debounced write — force it for the assertion
        expect(globalThis.window.electronAPI.writeTournamentState).toHaveBeenCalledTimes(2);
    });
});

describe('TournamentManager.handleApply', () => {
    it('calls applyTournamentResults with correct tier assignments', async () => {
        const host = makeHost(['a.jpg', 'b.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 1);

        const pair = tm.engine.getCurrentPair();
        await tm.handlePairResult(pair.left, pair.right);

        const result = await tm.handleApply();
        expect(result.success).toBe(true);
        expect(globalThis.window.electronAPI.applyTournamentResults).toHaveBeenCalled();
        const [folderArg, assignmentsArg] = globalThis.window.electronAPI.applyTournamentResults.mock.calls[0];
        expect(folderArg).toBe('/test/folder');
        expect(Object.keys(assignmentsArg).length).toBe(2);
    });

    // PR #104 review round 3, #4: a running write's rename landed after Apply's delete and recreated the state file.
    it('waits for a running write to its folder before it applies', async () => {
        const host = makeHost(['a.jpg', 'b.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 1);
        let finish;
        globalThis.window.electronAPI.writeTournamentState = vi.fn(
            () => new Promise((resolve) => (finish = () => resolve({ success: true })))
        );
        const pair = tm.engine.getCurrentPair();
        await tm.handlePairResult(pair.left, pair.right);
        const draining = tm._drain(); // the final pick's write, held
        const applying = tm.handleApply();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(globalThis.window.electronAPI.applyTournamentResults).not.toHaveBeenCalled();
        finish();
        await Promise.all([draining, applying]);
        expect(globalThis.window.electronAPI.applyTournamentResults).toHaveBeenCalledOnce();
    });

    // A close, a crash or a power cut half way leaves the saved tournament to go on with, so it must hold every pick.
    it.each([
        ['a pick whose save is not due yet', { success: true }],
        ['a pick whose save has failed', { success: false, error: 'EBUSY' }],
    ])('saves %s before the first file moves', async (_name, firstAnswer) => {
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg']));
            await tm.handleStartClick('/test/folder', 1);
            const { electronAPI } = globalThis.window;
            const write = (electronAPI.writeTournamentState = vi.fn(async () => ({ success: true })));
            write.mockResolvedValueOnce(firstAnswer);
            const pair = tm.engine.getCurrentPair();
            await tm.handlePairResult(pair.left, pair.right);
            if (!firstAnswer.success) await vi.advanceTimersByTimeAsync(1000); // the save came due, and failed
            const before = write.mock.calls.length;
            await tm.handleApply();
            expect(write).toHaveBeenCalledTimes(before + 1);
            expect(write.mock.lastCall[1].gamesPlayed).toBe(1);
            expect(write.mock.invocationCallOrder.at(-1)).toBeLessThan(
                electronAPI.applyTournamentResults.mock.invocationCallOrder[0]
            );
        } finally {
            vi.useRealTimers();
            vi.restoreAllMocks();
        }
    });

    it('moves nothing when the picks cannot be saved first, and goes on once they can', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg']));
        await tm.handleStartClick('/test/folder', 1);
        const { electronAPI } = globalThis.window;
        electronAPI.writeTournamentState = vi.fn(async () => ({ success: false, error: 'EPERM' }));
        const pair = tm.engine.getCurrentPair();
        await tm.handlePairResult(pair.left, pair.right);
        const refused = await tm.handleApply();
        expect(refused).toEqual({ success: false, error: 'its picks could not be saved first, so nothing was moved' });
        expect(electronAPI.applyTournamentResults).not.toHaveBeenCalled();
        expect(tm.engine.isComplete()).toBe(true);

        electronAPI.writeTournamentState.mockResolvedValue({ success: true });
        expect((await tm.handleApply()).success).toBe(true);
        tm.cancelPending();
        vi.restoreAllMocks();
    });

    it('writes nothing when every pick is saved', async () => {
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg']));
        await tm.handleStartClick('/test/folder', 1);
        const pair = tm.engine.getCurrentPair();
        await tm.handlePairResult(pair.left, pair.right);
        await tm.flush();
        const write = (globalThis.window.electronAPI.writeTournamentState = vi.fn(async () => ({ success: true })));
        await tm.handleApply();
        expect(write).not.toHaveBeenCalled();
    });
});

describe('TournamentManager.handleDiscard', () => {
    it('clears engine and deletes state file', async () => {
        const host = makeHost(['a.jpg', 'b.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 1);

        await tm.handleDiscard();
        expect(tm.engine).toBeNull();
        expect(globalThis.window.electronAPI.deleteTournamentState).toHaveBeenCalledWith('/test/folder');
    });

    it('retries the state delete once when the first delete fails', async () => {
        const host = makeHost(['a.jpg', 'b.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 1);
        const del = globalThis.window.electronAPI.deleteTournamentState;
        del.mockReset();
        del.mockResolvedValueOnce({ success: false, error: 'EBUSY' }).mockResolvedValueOnce({ success: true });

        await tm.handleDiscard();
        expect(del).toHaveBeenCalledTimes(2);
        expect(tm.engine).toBeNull();
    });
});

describe('TournamentManager.validateStateFile', () => {
    it('returns valid when file lists match', () => {
        const tm = new TournamentManager(makeHost([]));
        const state = { files: ['a.jpg', 'b.jpg', 'c.jpg'] };
        const result = tm.validateStateFile(state, ['a.jpg', 'b.jpg', 'c.jpg']);
        expect(result.valid).toBe(true);
    });

    it('returns invalid with delta when files differ', () => {
        const tm = new TournamentManager(makeHost([]));
        const state = { files: ['a.jpg', 'b.jpg', 'c.jpg'] };
        const result = tm.validateStateFile(state, ['a.jpg', 'b.jpg', 'd.jpg']);
        expect(result.valid).toBe(false);
        expect(result.removed).toEqual(['c.jpg']);
        expect(result.added).toEqual(['d.jpg']);
    });
});

// B101 H1: a save holds full paths, so a renamed or moved folder, a new drive letter or another spelling of the folder
// matched no file, and Continue dropped every pick and then saved the empty tournament over them.
describe('TournamentManager: a saved tournament whose folder path changed', () => {
    const OLD = ['D:\\old\\a.jpg', 'D:\\old\\b.jpg', 'D:\\old\\c.jpg', 'D:\\old\\d.jpg', 'D:\\old\\e.jpg'];
    const NEW = OLD.map((f) => f.replace('D:\\old', 'E:\\new'));
    const moved = (f) => f.replace('D:\\old', 'E:\\new');

    async function savedAfterPicks(picks) {
        const tm = new TournamentManager(makeHost(OLD));
        await tm.handleStartClick('D:\\old', 3);
        for (let i = 0; i < picks; i++) {
            const { left, right } = tm.engine.getCurrentPair();
            tm.engine.recordResult(left, right);
        }
        return tm.engine.serialize();
    }

    it('Continue keeps every pick: wins, byes, the queue and the played pairs follow the files', async () => {
        const saved = await savedAfterPicks(3); // round 1 (two games and a bye) is over, one game of round 2 played
        const tm = new TournamentManager(makeHost(NEW));
        const result = await tm.handleResumeReconciled(saved, NEW);

        expect(result).toEqual({ ok: true, removedCount: 0 });
        const { files, strategyState: now } = tm.engine.serialize();
        const was = saved.strategyState;
        expect(files).toEqual(saved.files.map(moved));
        expect(now.files).toEqual(was.files.map(moved));
        expect(now.winCounts).toEqual(was.winCounts.map(([f, n]) => [moved(f), n]));
        expect(now.byes).toEqual(was.byes.map(moved));
        expect(now.roundQueue).toEqual(was.roundQueue.map((pair) => pair.map(moved)));
        expect(now.playedPairs).toEqual(was.playedPairs.map((key) => key.split('|').map(moved).join('|')));
        expect(was.byes.length).toBeGreaterThan(0); // not vacuous
        expect(now.gamesPlayed).toBe(3);
    });

    it('still drops a file that left the folder, and says so in the prompt', async () => {
        const saved = await savedAfterPicks(1);
        const current = [...NEW.slice(0, 4), 'E:\\new\\z.jpg']; // e.jpg is gone, z.jpg is new
        const tm = new TournamentManager(makeHost(current));

        expect(tm.validateStateFile(saved, current)).toEqual({
            valid: false,
            removed: ['D:\\old\\e.jpg'],
            added: ['E:\\new\\z.jpg'],
        });
        expect((await tm.handleResumeReconciled(saved, current)).removedCount).toBe(1);
        expect(tm.engine.files).toEqual(NEW.slice(0, 4));
        tm.cancelPending();
    });

    it('the prompt reports nothing removed or added when only the folder moved', async () => {
        const saved = await savedAfterPicks(0);
        const tm = new TournamentManager(makeHost(NEW));
        expect(tm.validateStateFile(saved, NEW)).toEqual({ valid: true, removed: [], added: [] });
    });

    it('re-keys a played pair whose order changes when only one of its files moves', async () => {
        const saved = await savedAfterPicks(0);
        saved.strategyState.playedPairs = ['D:\\old\\a.jpg|D:\\old\\b.jpg'];
        const current = ['E:\\new\\a.jpg', ...OLD.slice(1)];
        const tm = new TournamentManager(makeHost(current));
        await tm.handleResumeReconciled(saved, current);
        expect(tm.engine.serialize().strategyState.playedPairs).toEqual(['D:\\old\\b.jpg|E:\\new\\a.jpg']);
    });

    it('never moves two saved files onto one: a planted save cannot pair a file with itself', async () => {
        const saved = await savedAfterPicks(0);
        const planted = JSON.parse(JSON.stringify(saved).replaceAll('b.jpg', 'x/a.jpg')); // D:\old\x/a.jpg: the same name
        const tm = new TournamentManager(makeHost(NEW));
        await tm.handleResumeReconciled(planted, NEW);
        expect(tm.engine.files.filter((f) => f === 'E:\\new\\a.jpg')).toHaveLength(1);
        tm.cancelPending();
    });
});

describe('TournamentManager.handleResumeReconciled', () => {
    it('resumes and ignores files added since the tournament started', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        const savedState = tm.engine.serialize();

        // Current folder has 2 extra files (added since tournament started)
        const currentFiles = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'];
        const tm2 = new TournamentManager(host);
        const result = await tm2.handleResumeReconciled(savedState, currentFiles);

        expect(result.ok).toBe(true);
        expect(result.removedCount).toBe(0); // nothing removed, only added
        // Engine still tracks the original 4 — added files are not part of the bracket
        expect(tm2.engine.files.length).toBe(4);
        expect(tm2.engine.files).not.toContain('e.jpg');
    });

    it('purges files removed from disk and re-persists state', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        const savedState = tm.engine.serialize();

        // Current folder is missing 2 of the original files
        const currentFiles = ['a.jpg', 'b.jpg'];
        const tm2 = new TournamentManager(host);
        const result = await tm2.handleResumeReconciled(savedState, currentFiles);

        expect(result.ok).toBe(true);
        expect(result.removedCount).toBe(2);
        expect(tm2.engine.files.length).toBe(2);
        expect(tm2.engine.files).not.toContain('c.jpg');
        expect(tm2.engine.files).not.toContain('d.jpg');
        await tm2.flush(); // reconcile schedules a debounced write — force it
        // Removed files trigger a re-persist
        expect(globalThis.window.electronAPI.writeTournamentState).toHaveBeenCalled();
    });
});

describe('TournamentManager.handlePairDraw', () => {
    it('records the draw and persists state', async () => {
        const host = makeHost(['a.jpg', 'b.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 1);

        const pair = tm.engine.getCurrentPair();
        const ok = await tm.handlePairDraw(pair.left, pair.right, 'win');

        expect(ok).toBe(true);
        expect(tm.engine.history.length).toBe(1);
        expect(tm.engine.history[0].draw).toBe(true);
        expect(tm.engine.history[0].outcome).toBe('win');
        await tm.flush(); // debounced write — force it for the assertion
        // once on start, once on the draw
        expect(globalThis.window.electronAPI.writeTournamentState).toHaveBeenCalledTimes(2);
    });

    it('returns false when there is no engine', async () => {
        const host = makeHost(['a.jpg', 'b.jpg']);
        const tm = new TournamentManager(host);
        const ok = await tm.handlePairDraw('a.jpg', 'b.jpg', 'lose');
        expect(ok).toBe(false);
    });
});

describe('TournamentManager debounced persistence', () => {
    it('coalesces multiple scheduled persists within the debounce window into one write', async () => {
        vi.useFakeTimers();
        try {
            const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
            const tm = new TournamentManager(host);
            await tm.handleStartClick('/test/folder', 3); // 1 write (start flush)
            const writeSpy = globalThis.window.electronAPI.writeTournamentState;
            writeSpy.mockClear();

            tm._schedulePersist('/test/folder');
            tm._schedulePersist('/test/folder');
            tm._schedulePersist('/test/folder');
            expect(writeSpy).not.toHaveBeenCalled(); // nothing written before the timer fires

            await vi.advanceTimersByTimeAsync(600);
            expect(writeSpy).toHaveBeenCalledTimes(1); // three schedules → one write
        } finally {
            vi.useRealTimers();
        }
    });

    // G2 rating-data tail, member 6 (spec § 3.6): loadFolder nulled the engine with a pick still in the 500 ms debounce,
    // and _drain drops a write when the engine is gone, so the pick never reached its folder.
    it('member 6: a pick pending at a folder switch is written to its folder', async () => {
        vi.useFakeTimers();
        try {
            const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
            await tm.handleStartClick('/test/folder', 3);
            const writeSpy = globalThis.window.electronAPI.writeTournamentState;
            writeSpy.mockClear();
            const pair = tm.engine.getCurrentPair();
            await tm.handlePairResult(pair.left, pair.right); // schedules the debounced write
            // What loadFolder does to the engine of the folder it leaves.
            tm.releaseEngine();
            await vi.advanceTimersByTimeAsync(600);
            await tm.flushPending();
            expect(writeSpy.mock.calls.map((c) => c[0])).toEqual(['/test/folder']);
            expect(writeSpy.mock.calls[0][1].gamesPlayed).toBe(1);
        } finally {
            vi.useRealTimers();
        }
    });

    describe('releaseEngine (G2 rating-data tail, member 6)', () => {
        /** A writeTournamentState whose calls settle only when the test says so. */
        function heldWrites() {
            const calls = [];
            globalThis.window.electronAPI.writeTournamentState = vi.fn(
                (folder, state) =>
                    new Promise((resolve) => calls.push({ folder, state, done: () => resolve({ success: true }) }))
            );
            return calls;
        }
        const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

        it('releaseEngine writes nothing when nothing is owed', async () => {
            const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
            await tm.handleStartClick('/test/folder', 3);
            const pair = tm.engine.getCurrentPair();
            await tm.handlePairResult(pair.left, pair.right);
            tm.cancelPending();
            const writeSpy = globalThis.window.electronAPI.writeTournamentState;
            writeSpy.mockClear();
            tm.releaseEngine();
            await tick();
            await tm.flushPending();
            expect(tm.engine).toBeNull();
            expect(writeSpy).not.toHaveBeenCalled();
        });

        it('releaseEngine chains after a running write; the two land in order', async () => {
            const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
            await tm.handleStartClick('/test/folder', 3);
            const calls = heldWrites();
            tm._schedulePersist('/test/folder');
            const running = tm.flush(); // write 1 starts, gamesPlayed 0
            await tick();
            expect(calls).toHaveLength(1);
            const pair = tm.engine.getCurrentPair();
            await tm.handlePairResult(pair.left, pair.right); // owed: gamesPlayed 1
            tm.releaseEngine();
            expect(tm.engine).toBeNull();
            await tick();
            expect(calls).toHaveLength(1); // the release write waits for the running one
            calls[0].done();
            await tick();
            expect(calls).toHaveLength(2);
            expect(calls.map((c) => [c.folder, c.state.gamesPlayed])).toEqual([
                ['/test/folder', 0],
                ['/test/folder', 1],
            ]);
            calls[1].done();
            await running; // flush() waits until no write is in flight, the chained one included
            await tm.flushPending();
        });

        it('flushPending waits for the release write', async () => {
            const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
            await tm.handleStartClick('/test/folder', 3);
            const calls = heldWrites();
            const pair = tm.engine.getCurrentPair();
            await tm.handlePairResult(pair.left, pair.right);
            tm.releaseEngine();
            let settled = false;
            const quit = tm.flushPending().then(() => (settled = true));
            await tick();
            expect(calls).toHaveLength(1);
            expect(settled).toBe(false);
            calls[0].done();
            await quit;
            expect(settled).toBe(true);
        });

        // PR #104 review round 1, #4: Tournament entry in another folder waited on this write, with no limit.
        it('waitForWriteTo waits for a write to that folder only', async () => {
            const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
            await tm.handleStartClick('/test/folder', 3);
            const calls = heldWrites();
            const pair = tm.engine.getCurrentPair();
            await tm.handlePairResult(pair.left, pair.right);
            tm.releaseEngine();
            const other = await Promise.race([
                tm.waitForWriteTo('/other/folder').then(() => 'done'),
                tick().then(() => 'waiting'),
            ]);
            expect(other).toBe('done');
            let settled = false;
            const own = tm.waitForWriteTo('/test/folder').then(() => (settled = true));
            await tick();
            expect(settled).toBe(false);
            calls[0].done();
            await own;
            expect(settled).toBe(true);
            await tm.waitForWriteTo('/test/folder'); // nothing in flight: returns
        });

        // PR #104 review round 2, #2: a hung write to the folder just left held up the next folder's Start, its picks
        // and its Discard, and a wait for the first folder returned once a later write to another folder was queued.
        it("a hung write to one folder never holds up another folder's writes", async () => {
            const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
            host.baseFolderPath = '/A';
            const tm = new TournamentManager(host);
            await tm.handleStartClick('/A', 3);
            const calls = heldWrites();
            const pair = tm.engine.getCurrentPair();
            await tm.handlePairResult(pair.left, pair.right);
            tm.releaseEngine(); // the write to /A hangs
            await tick();
            host.baseFolderPath = '/B';
            const started = tm.handleStartClick('/B', 3).then(() => 'started');
            await tick();
            expect(calls.map((c) => c.folder)).toEqual(['/A', '/B']);
            calls[1].done();
            expect(await started).toBe('started');
            const discarded = tm.handleDiscard().then(() => 'discarded');
            expect(await Promise.race([discarded, tick().then(() => 'waiting')])).toBe('discarded');
            calls[0].done();
        });

        it('waitForWriteTo waits for its folder even when a later write to another folder was queued', async () => {
            const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
            await tm.handleStartClick('/A', 3);
            const calls = heldWrites();
            tm._startWrite('/A', tm.engine.serialize());
            tm._startWrite('/B', tm.engine.serialize());
            let settled = false;
            const wait = tm.waitForWriteTo('/A').then(() => (settled = true));
            await tick();
            expect(settled).toBe(false);
            calls[0].done();
            await tick();
            calls.at(-1).done();
            await wait;
            expect(settled).toBe(true);
        });

        it('the quit waits for every folder', async () => {
            const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
            host.baseFolderPath = '/A';
            const tm = new TournamentManager(host);
            await tm.handleStartClick('/A', 3);
            const calls = heldWrites();
            const pair = tm.engine.getCurrentPair();
            await tm.handlePairResult(pair.left, pair.right);
            tm.releaseEngine();
            host.baseFolderPath = '/B';
            const start = tm.handleStartClick('/B', 3);
            await tick();
            calls[1].done();
            await start;
            let settled = false;
            const quit = tm.flushPending().then(() => (settled = true));
            await tick();
            expect(settled).toBe(false);
            calls[0].done();
            await quit;
        });

        // PR #104 review round 2, #4: a synchronous throw from the bridge left the write in flight for the session.
        it('a write whose call throws at once is logged, and later writes still run', async () => {
            const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
            await tm.handleStartClick('/test/folder', 3);
            globalThis.window.electronAPI.logError = vi.fn();
            globalThis.window.electronAPI.writeTournamentState = vi.fn(() => {
                throw new Error('could not clone');
            });
            tm._schedulePersist('/test/folder');
            await expect(tm.flush()).resolves.toBeUndefined();
            expect(tm.lastWriteFailed).toBe(true);
            globalThis.window.electronAPI.writeTournamentState = vi.fn().mockResolvedValue({ success: true });
            tm._schedulePersist('/test/folder');
            await tm.flush();
            expect(globalThis.window.electronAPI.writeTournamentState).toHaveBeenCalledOnce();
            expect(tm.lastWriteFailed).toBe(false);
        });

        it('releaseEngine returns at once even when the write never settles', async () => {
            const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
            await tm.handleStartClick('/test/folder', 3);
            globalThis.window.electronAPI.writeTournamentState = vi.fn(() => new Promise(() => {}));
            const pair = tm.engine.getCurrentPair();
            await tm.handlePairResult(pair.left, pair.right);
            expect(tm.releaseEngine()).toBeUndefined();
            expect(tm.engine).toBeNull();
            await tick();
            expect(globalThis.window.electronAPI.writeTournamentState).toHaveBeenCalledTimes(1);
        });
    });

    // BACKLOG 2026-11-22 "A failed `releaseEngine` write is only logged": the pick was lost with a line in the log.
    describe('a failed write is said on screen, once per folder visit', () => {
        const FILES = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'];
        const said = (name) => [`⚠️ Failed to save the tournament for ${name}`, 'warning'];
        const refused = { success: false, error: 'EBUSY' };
        let host;
        let tm;
        let write;

        beforeEach(async () => {
            vi.useFakeTimers();
            globalThis.window.electronAPI.logError = vi.fn();
            host = makeHost(FILES);
            Object.assign(host, { baseFolderPath: '/pics/A', currentFolderPath: 'A' });
            tm = new TournamentManager(host);
            await tm.handleStartClick('/pics/A', 3);
            write = globalThis.window.electronAPI.writeTournamentState;
            write.mockClear();
        });
        afterEach(() => {
            vi.useRealTimers();
        });

        async function pick() {
            const pair = tm.engine.getCurrentPair();
            await tm.handlePairResult(pair.left, pair.right);
        }

        /** loadFolder's order: the new folder's path and name are set before it releases the engine. */
        function openFolder(name) {
            Object.assign(host, { baseFolderPath: `/pics/${name}`, currentFolderPath: name });
            tm.releaseEngine();
        }

        it("a folder switch's write that fails names the folder left, not the one opened", async () => {
            write.mockResolvedValue(refused);
            await pick();
            openFolder('B');
            await vi.advanceTimersByTimeAsync(0);
            expect(write).toHaveBeenCalledOnce();
            expect(host.showNotification.mock.calls).toEqual([said('A')]);
        });

        it('a pick whose write fails says so; later failures of the visit are only logged', async () => {
            write.mockResolvedValue(refused);
            await pick();
            await vi.advanceTimersByTimeAsync(500);
            expect(host.showNotification.mock.calls).toEqual([said('A')]);
            await pick();
            await vi.advanceTimersByTimeAsync(500);
            await pick();
            openFolder('B');
            await vi.advanceTimersByTimeAsync(500);
            expect(write).toHaveBeenCalledTimes(3);
            expect(globalThis.window.electronAPI.logError).toHaveBeenCalledTimes(3);
            expect(host.showNotification).toHaveBeenCalledOnce();
        });

        it("a late failure leaves the next folder's own warning to it", async () => {
            const held = [];
            write.mockImplementation(() => new Promise((resolve) => held.push(resolve)));
            await pick();
            openFolder('B');
            tm.handleStartClick('/pics/B', 3); // not awaited: its first write is held too
            await vi.advanceTimersByTimeAsync(0);
            expect(write.mock.calls.map((c) => c[0])).toEqual(['/pics/A', '/pics/B']);
            held[0](refused);
            await vi.advanceTimersByTimeAsync(0);
            held[1](refused);
            await vi.advanceTimersByTimeAsync(0);
            expect(host.showNotification.mock.calls).toEqual([said('A'), said('B')]);
        });

        it('a write that lands says nothing', async () => {
            await pick();
            await vi.advanceTimersByTimeAsync(500);
            await pick();
            openFolder('B');
            await vi.advanceTimersByTimeAsync(0);
            expect(write).toHaveBeenCalledTimes(2);
            expect(host.showNotification).not.toHaveBeenCalled();
        });

        // The next write of the folder waits for this one: were it to reject, that pick would never be written.
        it('a warning that cannot be shown does not cost the next pick', async () => {
            host.showNotification.mockImplementation(() => {
                throw new Error('no container');
            });
            let fail;
            write.mockImplementationOnce(() => new Promise((resolve) => (fail = resolve)));
            await pick();
            await vi.advanceTimersByTimeAsync(500); // this write is held...
            await pick();
            openFolder('B'); // ...and the next pick's is queued behind it
            fail(refused);
            await tm.flushPending();
            expect(host.showNotification).toHaveBeenCalledOnce();
            expect(write.mock.calls.map(([folder, state]) => [folder, state.gamesPlayed])).toEqual([
                ['/pics/A', 1],
                ['/pics/A', 2],
            ]);
        });
    });

    // PR #95 review 1: Save & leave of a tournament resumed without a pick wrote it over the previous folder's save.
    it('handleResumeReconciled points later writes at its own folder', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/A', 3);
        const state = tm.engine.serialize();
        tm.engine = null;
        host.baseFolderPath = '/B';
        await tm.handleResumeReconciled(state, ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const writeSpy = globalThis.window.electronAPI.writeTournamentState;
        writeSpy.mockClear();
        await tm.flush();
        expect(writeSpy.mock.calls.map((c) => c[0])).toEqual(['/B']);
    });

    // PR #95 review 5: a load nulling the engine during a write with a pick pending made flush() spin on microtasks,
    // which starved the quit's cap and a second close.
    it('flush() settles when the engine goes away during a write, and leaves no flag for the next tournament', async () => {
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
        await tm.handleStartClick('/A', 3);
        let finish;
        globalThis.window.electronAPI.writeTournamentState = vi.fn(
            () => new Promise((resolve) => (finish = () => resolve({ success: true })))
        );
        const drain = tm._drain.bind(tm);
        let drains = 0;
        tm._drain = () => {
            if (++drains > 50) {
                throw new Error('flush() is spinning');
            }
            return drain();
        };
        tm._schedulePersist('/A');
        const flushing = tm.flush();
        await new Promise((resolve) => setTimeout(resolve, 0));
        tm._schedulePersist('/A'); // a pick during the held write
        tm.engine = null; // what loadFolder does
        finish();
        await flushing;
        expect(tm._persistPending).toBe(false);
    });

    // PR #95 review 6: Save & leave treated a refused write as durable, and nothing logged it.
    it('a write main refuses is logged', async () => {
        const logError = vi.fn();
        globalThis.window.electronAPI.logError = logError;
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
        await tm.handleStartClick('/A', 3);
        globalThis.window.electronAPI.writeTournamentState = vi.fn(async () => ({ success: false, error: 'EPERM' }));
        await tm.flush();
        expect(logError).toHaveBeenCalledTimes(1);
        expect(logError.mock.calls[0][0]).toContain('EPERM');
    });

    // PR #95 round 2, issue 2: a folder change during the wait below redirected the delete to the new folder.
    it('a discard deletes the folder it was pressed in, whatever opens during its wait', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        host.baseFolderPath = '/A';
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/A', 3);
        let finish;
        globalThis.window.electronAPI.writeTournamentState = vi.fn(
            () => new Promise((resolve) => (finish = () => resolve({ success: true })))
        );
        const remove = vi.fn().mockResolvedValueOnce({ success: false }).mockResolvedValueOnce({ success: true });
        globalThis.window.electronAPI.deleteTournamentState = remove;
        tm._schedulePersist('/A');
        const draining = tm._drain();
        const discarding = tm.handleDiscard();
        host.baseFolderPath = '/B';
        finish();
        await Promise.all([draining, discarding]);
        expect(remove.mock.calls).toEqual([['/A'], ['/A']]); // the retry too
    });

    // PR #95 round 2, issue 5: the renderer tells the user when a Save & leave did not land.
    it('lastWriteFailed follows the latest write', async () => {
        globalThis.window.electronAPI.logError = vi.fn();
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
        await tm.handleStartClick('/A', 3);
        expect(tm.lastWriteFailed).toBe(false);
        globalThis.window.electronAPI.writeTournamentState = vi.fn(async () => ({ success: false, error: 'EPERM' }));
        await tm.flush();
        expect(tm.lastWriteFailed).toBe(true);
        globalThis.window.electronAPI.writeTournamentState = vi.fn(async () => ({ success: true }));
        await tm.flush();
        expect(tm.lastWriteFailed).toBe(false);
    });

    // PR #95 review 16: a write between main's writeFile and rename recreated the file the delete had just removed.
    it('a discard waits for a running write to its folder before it deletes', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        host.baseFolderPath = '/A'; // the discard's folder: a write to another folder no longer holds it (round 2, #2)
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/A', 3);
        let finish;
        globalThis.window.electronAPI.writeTournamentState = vi.fn(
            () => new Promise((resolve) => (finish = () => resolve({ success: true })))
        );
        const remove = globalThis.window.electronAPI.deleteTournamentState;
        tm._schedulePersist('/A');
        const draining = tm._drain();
        const discarding = tm.handleDiscard();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(remove).not.toHaveBeenCalled();
        finish();
        await Promise.all([draining, discarding]);
        expect(remove).toHaveBeenCalledTimes(1);
    });

    // G3 member 6: flush() forces a write of the engine as it stands. A quit must write what is owed, and nothing else.
    it('flushPending() writes a queued pick and clears its timer', async () => {
        vi.useFakeTimers();
        try {
            const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
            await tm.handleStartClick('/test/folder', 3);
            const writeSpy = globalThis.window.electronAPI.writeTournamentState;
            writeSpy.mockClear();
            tm._schedulePersist('/test/folder');
            await tm.flushPending();
            expect(writeSpy).toHaveBeenCalledTimes(1);
            expect(tm._persistTimer).toBeNull();
            await vi.advanceTimersByTimeAsync(600);
            expect(writeSpy).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('flushPending() waits for a write already running', async () => {
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
        await tm.handleStartClick('/test/folder', 3);
        let finish;
        globalThis.window.electronAPI.writeTournamentState = vi.fn(
            () => new Promise((resolve) => (finish = () => resolve({ success: true })))
        );
        tm._schedulePersist('/test/folder');
        const draining = tm._drain();
        let flushed = false;
        const flush = tm.flushPending().then(() => {
            flushed = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(flushed).toBe(false);
        finish();
        await Promise.all([draining, flush]);
    });

    it('flushPending() also waits for the write a pick during the running one starts', async () => {
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
        await tm.handleStartClick('/test/folder', 3);
        const finish = [];
        globalThis.window.electronAPI.writeTournamentState = vi.fn(
            () => new Promise((resolve) => finish.push(() => resolve({ success: true })))
        );
        tm._schedulePersist('/test/folder');
        const draining = tm._drain();
        const flush = tm.flushPending();
        tm._persistPending = true; // a pick during the write: its finally starts the next one
        let flushed = false;
        flush.then(() => {
            flushed = true;
        });
        finish[0]();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(finish).toHaveLength(2);
        expect(flushed).toBe(false);
        finish[1]();
        await Promise.all([draining, flush]);
    });

    it('flushPending() writes nothing with nothing owed, an engine in place or not', async () => {
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']));
        await tm.flushPending();
        await tm.handleStartClick('/test/folder', 3);
        const writeSpy = globalThis.window.electronAPI.writeTournamentState;
        writeSpy.mockClear();
        await tm.flushPending();
        expect(writeSpy).not.toHaveBeenCalled();
    });

    it('flush() writes immediately and clears the pending timer', async () => {
        vi.useFakeTimers();
        try {
            const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
            const tm = new TournamentManager(host);
            await tm.handleStartClick('/test/folder', 3);
            const writeSpy = globalThis.window.electronAPI.writeTournamentState;
            writeSpy.mockClear();

            tm._schedulePersist('/test/folder');
            await tm.flush();
            expect(writeSpy).toHaveBeenCalledTimes(1);

            expect(vi.getTimerCount()).toBe(0); // the armed timer is gone, not just forgotten

            // the armed timer must not fire a second write afterwards
            await vi.advanceTimersByTimeAsync(600);
            expect(writeSpy).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('cancelPending() drops a scheduled write (discard does not resurrect the file)', async () => {
        vi.useFakeTimers();
        try {
            const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
            const tm = new TournamentManager(host);
            await tm.handleStartClick('/test/folder', 3);
            const writeSpy = globalThis.window.electronAPI.writeTournamentState;
            writeSpy.mockClear();

            tm._schedulePersist('/test/folder');
            tm.cancelPending();
            await vi.advanceTimersByTimeAsync(600);
            expect(writeSpy).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it('single-flight: concurrent flushes never run two writes at once', async () => {
        // Real timers here (no fake-timer setup) so setTimeout(0) drains microtasks between writes.
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);

        // Each write blocks until its resolver is called; resolvers are drained one at a time.
        let concurrent = 0;
        let maxConcurrent = 0;
        const resolvers = [];
        const writeSpy = vi.fn(() => {
            concurrent++;
            maxConcurrent = Math.max(maxConcurrent, concurrent);
            return new Promise((resolve) => {
                resolvers.push(() => {
                    concurrent--;
                    resolve({ success: true });
                });
            });
        });
        globalThis.window.electronAPI.writeTournamentState = writeSpy;

        // Three overlapping flushes — the single-flight guard must serialize them.
        const flushes = [tm.flush(), tm.flush(), tm.flush()];
        await Promise.resolve();

        // Drain blocked writes; resolving one may queue the next (latest-wins re-drain).
        for (let guard = 0; guard < 50 && resolvers.length; guard++) {
            resolvers.shift()();
            await new Promise((res) => setTimeout(res, 0)); // let chained microtasks settle
        }
        await Promise.all(flushes);

        expect(maxConcurrent).toBe(1); // the single-flight guard held throughout
        expect(writeSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
    });

    it('flush() awaits a durable write of the latest state when a pick interleaves an in-flight write', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);

        // Controlled write mock: ALL writes block until individually released. This ensures
        // write #2 (triggered by the re-drain in write #1's finally) is still in-flight when
        // the buggy flush() exits, exposing the quiescence gap.
        const releases = [];
        const writes = [];
        globalThis.window.electronAPI.writeTournamentState = vi.fn((folder, state) => {
            writes.push(state);
            return new Promise((resolve) => {
                releases.push(() => resolve({ success: true }));
            });
        });

        // Begin write #1 (it will block).
        tm._persistPending = true;
        tm._persistFolder = '/test/folder';
        tm._drain();
        // Let the async _drain() run until write #1 blocks.
        await new Promise((r) => setTimeout(r, 0));
        expect(writes.length).toBe(1); // write #1 started

        // A pick lands mid-write → pending becomes true.
        tm._persistPending = true;
        tm._persistFolder = '/test/folder';

        // flush() must NOT resolve until the latest state is durably written.
        let flushResolved = false;
        const flushP = tm.flush().then(() => {
            flushResolved = true;
        });
        // Give the event loop a turn — flush is blocked awaiting write #1.
        await new Promise((r) => setTimeout(r, 0));
        expect(flushResolved).toBe(false);

        // Release write #1. This triggers write #2 (re-drain in write #1's finally).
        // The bug: buggy flush() returns here before write #2 completes.
        releases[0]();
        // Yield once to let write #1's finally start write #2.
        await new Promise((r) => setTimeout(r, 0));

        // Write #2 must have started (the re-drain or flush's own drain should have triggered it).
        expect(writes.length).toBeGreaterThanOrEqual(2);

        // flush() must still be pending — it must not resolve until write #2 is durable.
        expect(flushResolved).toBe(false);

        // Release write #2. Now flush() can resolve.
        releases[1]();
        await flushP;

        expect(flushResolved).toBe(true);
        expect(tm._writes.size).toBe(0); // fully quiescent
        expect(tm._persistPending).toBe(false); // nothing left pending
        expect(writes.length).toBeGreaterThanOrEqual(2); // latest state written after the pick
    });
});

describe('TournamentManager progress + breakdown text', () => {
    it('formats progress as "Round X of Y · Game N/M"', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        const text = tm.getProgressText();
        expect(text).toMatch(/Round 1 of 3/);
        expect(text).toMatch(/Game 0\/2/);
    });

    it('formats tier breakdown as "Tiers: 0·0·0·0"', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        const text = tm.getTierBreakdownText();
        const parts = text
            .replace(/^Tiers: /, '')
            .split('·')
            .map((s) => s.trim());
        expect(parts.length).toBe(4);
        expect(parts.reduce((a, b) => a + parseInt(b, 10), 0)).toBe(4);
    });
});

describe('TournamentManager.reconcileWithFiles', () => {
    it('takes them out of the pairs still to come of a tournament that goes on', () => {
        const paths = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `/test/folder/${name}.jpg`);
        const tm = new TournamentManager(makeHost(paths));
        tm.engine = new TournamentEngine(paths, new SwissStrategy(), { rounds: 2 });
        const left = paths.slice(1);
        expect(tm.reconcileWithFiles(left)).toBe(1);
        const met = new Set();
        for (let pair; (pair = tm.engine.getCurrentPair()); ) {
            met.add(pair.left).add(pair.right);
            tm.engine.recordResult(pair.left, pair.right);
        }
        expect([...met].sort()).toEqual(left);
        tm.cancelPending();
    });

    // An Apply cut short by a close leaves thousands of moved files. One by one, 5,000 of them took several seconds.
    it('takes the files of a completed tournament out in one pass, and keeps the wins of the rest', () => {
        const paths = Array.from({ length: 6000 }, (_, i) => `/test/folder/${i}.jpg`);
        const tm = new TournamentManager(makeHost(paths));
        tm.engine = new TournamentEngine(paths, new SwissStrategy(), { rounds: 3 });
        for (let pair; (pair = tm.engine.getCurrentPair()); ) tm.engine.recordResult(pair.left, pair.right);
        const left = paths.slice(0, 1000);
        const tiers = left.map((p) => tm.engine.getTier(p));
        const start = performance.now();
        expect(tm.reconcileWithFiles(left)).toBe(5000);
        expect(performance.now() - start).toBeLessThan(1000);
        expect(tm.engine.files).toEqual(left);
        expect(left.map((p) => tm.engine.getTier(p))).toEqual(tiers);
        expect(new Set(tiers).size).toBeGreaterThan(1);
        expect(tm.engine.isComplete()).toBe(true);
        expect(tm.host.showNotification.mock.calls[0][0]).toContain('tournament undo history cleared');
        tm.cancelPending();
    });

    it('prunes engine files absent from currentFiles and returns the count', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        tm.cancelPending();

        const removed = tm.reconcileWithFiles(['a.jpg', 'b.jpg']); // c,d gone from disk
        expect(removed).toBe(2);
        expect(tm.engine.files).toEqual(['a.jpg', 'b.jpg']);
        tm.cancelPending();
    });

    it('ignores files added since start (returns 0, engine unchanged)', async () => {
        const host = makeHost(['a.jpg', 'b.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        tm.cancelPending();

        const removed = tm.reconcileWithFiles(['a.jpg', 'b.jpg', 'e.jpg', 'f.jpg']);
        expect(removed).toBe(0);
        expect(tm.engine.files).toEqual(['a.jpg', 'b.jpg']);
    });

    it('returns 0 when there is no engine', () => {
        const tm = new TournamentManager(makeHost([]));
        expect(tm.reconcileWithFiles(['a.jpg'])).toBe(0);
    });

    it('is idempotent — a second call removes nothing more', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        tm.cancelPending();

        expect(tm.reconcileWithFiles(['a.jpg', 'b.jpg'])).toBe(2);
        tm.cancelPending();
        expect(tm.reconcileWithFiles(['a.jpg', 'b.jpg'])).toBe(0);
        tm.cancelPending();
    });

    it('drops the session-only undo history when it prunes anything', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        tm.cancelPending();
        const p = tm.engine.getCurrentPair();
        tm.engine.recordResult(p.left, p.right);
        expect(tm.engine.history.length).toBe(1);

        tm.reconcileWithFiles(['a.jpg', 'b.jpg']); // c,d gone from disk
        tm.cancelPending();

        // Untracked removal + a live history would strand a file at Tier-0 on undo-past.
        expect(tm.engine.history).toEqual([]);
        expect(tm.engine.peekUndoKind()).toBeNull();
    });

    it('notifies exactly once when a non-empty history is dropped', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        tm.cancelPending();
        const p = tm.engine.getCurrentPair();
        tm.engine.recordResult(p.left, p.right);
        host.showNotification.mockClear();

        tm.reconcileWithFiles(['a.jpg', 'b.jpg']);
        tm.cancelPending();

        expect(host.showNotification).toHaveBeenCalledTimes(1);
        expect(host.showNotification).toHaveBeenCalledWith(expect.stringContaining('undo history cleared'), 'info');
    });

    it('stays silent when it prunes but the history was already empty', async () => {
        // The disk-resume path: deserialize() sets history = [] (session-only undo), so a
        // reconcile there must not toast about an undo stack the user never had.
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        tm.cancelPending();
        host.showNotification.mockClear();

        expect(tm.reconcileWithFiles(['a.jpg', 'b.jpg'])).toBe(2);
        tm.cancelPending();

        expect(host.showNotification).not.toHaveBeenCalled();
    });

    it('leaves the history intact when it prunes nothing', async () => {
        const host = makeHost(['a.jpg', 'b.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        tm.cancelPending();
        const p = tm.engine.getCurrentPair();
        tm.engine.recordResult(p.left, p.right);
        host.showNotification.mockClear();

        expect(tm.reconcileWithFiles(['a.jpg', 'b.jpg', 'e.jpg'])).toBe(0);

        expect(tm.engine.history.length).toBe(1);
        expect(host.showNotification).not.toHaveBeenCalled();
    });

    it('singularises the notification for a one-file prune', async () => {
        const host = makeHost(['a.jpg', 'b.jpg', 'c.jpg']);
        const tm = new TournamentManager(host);
        await tm.handleStartClick('/test/folder', 3);
        tm.cancelPending();
        const p = tm.engine.getCurrentPair();
        tm.engine.recordResult(p.left, p.right);
        host.showNotification.mockClear();

        tm.reconcileWithFiles(['a.jpg', 'b.jpg']);
        tm.cancelPending();

        expect(host.showNotification).toHaveBeenCalledWith(expect.stringContaining('1 file left'), 'info');
    });
});

// G1: the resume path asks this before showing anything from a saved state.
describe('TournamentManager.isLoadableState (G1)', () => {
    function savedState() {
        const eng = new TournamentEngine(['a.jpg', 'b.jpg', 'c.jpg'], new SwissStrategy(), { rounds: 2 });
        const pair = eng.getCurrentPair();
        eng.recordResult(pair.left, pair.right);
        return JSON.parse(JSON.stringify(eng.serialize()));
    }

    it('accepts a state the engine serialized', () => {
        const tm = new TournamentManager(makeHost());
        expect(tm.isLoadableState(savedState())).toBe(true);
    });

    it('refuses an invalid state without throwing, and logs why', () => {
        globalThis.window.electronAPI.logError = vi.fn();
        const tm = new TournamentManager(makeHost());
        const s = savedState();
        s.options.rounds = '<b data-probe="1">7</b>';
        expect(tm.isLoadableState(s)).toBe(false);
        expect(globalThis.window.electronAPI.logError).toHaveBeenCalledWith(
            expect.objectContaining({ level: 'warn', message: expect.stringContaining('Invalid tournament state') })
        );
    });

    it('lets an unexpected error through rather than reading it as "invalid"', () => {
        const tm = new TournamentManager(makeHost());
        const trap = {};
        Object.defineProperty(trap, 'version', {
            get() {
                throw new RangeError('not a validation failure');
            },
        });
        expect(() => tm.isLoadableState(trap)).toThrow(RangeError);
    });
});

describe('TournamentManager: a save that failed is still owed (B58)', () => {
    /** A one-round tournament of a and b, its only pick made, and every save of it failing. */
    async function finishedOnFullDisk() {
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg']));
        await tm.handleStartClick('/test/folder', 1);
        const write = globalThis.window.electronAPI.writeTournamentState;
        globalThis.window.electronAPI.logError = vi.fn();
        write.mockResolvedValue({ success: false, error: 'ENOSPC' });
        const { left, right } = tm.engine.getCurrentPair();
        await tm.handlePairResult(left, right);
        await tm._drain(); // the debounced save
        expect(tm.lastWriteFailed).toBe(true);
        write.mockClear();
        write.mockResolvedValue({ success: true }); // the disk has room again
        return { tm, write };
    }

    it('the quit tries it once more', async () => {
        const { tm, write } = await finishedOnFullDisk();
        await tm.flushPending();
        expect(write.mock.calls.map(([folder, state]) => [folder, state.gamesPlayed])).toEqual([['/test/folder', 1]]);
        await tm.flushPending();
        expect(write).toHaveBeenCalledOnce(); // and not again once it is saved
    });

    it('a folder switch tries it once more, for the folder it was made in', async () => {
        const { tm, write } = await finishedOnFullDisk();
        tm.host.baseFolderPath = '/other';
        tm.releaseEngine();
        expect(write.mock.calls.map(([folder, state]) => [folder, state.gamesPlayed])).toEqual([['/test/folder', 1]]);
        await tm.waitForWriteTo('/test/folder');
        expect(tm.engine).toBeNull();
    });

    it('a save that fails again does not keep the quit waiting', async () => {
        const { tm, write } = await finishedOnFullDisk();
        write.mockResolvedValue({ success: false, error: 'ENOSPC' });
        await tm.flushPending();
        expect(write).toHaveBeenCalledOnce();
    });
});
