// The tournament summary's buttons: Apply, Discard and Undo, run with the real TournamentManager and engine on a made-up
// disk. From the AI Pro hub's check C02 and two live bugs its planted-bug rounds found (2026-12-20 to 2026-12-30).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { posix } from 'node:path';
import { extract, deferred } from './feature-cache-harness.js';
import { TournamentManager } from '../tournament.js';
import { TournamentEngine, SwissStrategy } from '../tournament-engine.js';

const saved = {};
let els;
let disk;
let locked;
beforeEach(() => {
    Object.assign(saved, { window: globalThis.window, document: globalThis.document });
    saved.TOURNAMENT_RESTORE_MAX_ATTEMPTS = globalThis.TOURNAMENT_RESTORE_MAX_ATTEMPTS;
    globalThis.TOURNAMENT_RESTORE_MAX_ATTEMPTS = 2;
    disk = new Set();
    locked = new Set();
    els = {
        tournamentSummaryModal: { style: { display: 'none' } },
        tournamentSummaryBody: { replaceChildren: vi.fn() },
        tournamentSummaryApply: { onclick: null },
        tournamentSummaryDiscard: { onclick: null },
        tournamentSummaryUndo: { onclick: null, disabled: false },
    };
    globalThis.document = {
        getElementById: (id) => els[id] ?? null,
        createElement: () => ({ style: {}, append: () => {} }),
    };
    globalThis.window = {
        electronAPI: {
            logError: vi.fn(),
            path: { basename: posix.basename, dirname: posix.dirname },
            writeTournamentState: vi.fn(async () => ({ success: true })),
            moveFile: vi.fn(async () => ({ success: false, error: 'EBUSY' })),
            // As main's handler: file by file, the failures collected, the count of the rest.
            applyTournamentResults: vi.fn(async (folder, tiers) => {
                let moved = 0;
                const failed = [];
                for (const [path, tier] of Object.entries(tiers)) {
                    const error = !disk.has(path) ? 'ENOENT' : locked.has(path) ? 'EBUSY' : null;
                    if (error) {
                        failed.push({ path, error });
                        continue;
                    }
                    disk.delete(path);
                    disk.add(posix.join(folder, `_Tier-${tier}`, posix.basename(path)));
                    moved++;
                }
                return { success: failed.length === 0, moved, failed };
            }),
        },
    };
});
afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete globalThis[name];
        else globalThis[name] = value;
    }
});

/** A one-round tournament of `names` in `/open`, every left file picked, its summary on screen. */
function finished(names) {
    const paths = names.map((n) => `/open/${n}`);
    paths.forEach((p) => disk.add(p));
    const ctx = {
        isTournamentMode: true,
        isLoading: false,
        baseFolderPath: '/open',
        mediaFiles: paths.map((path) => ({ path, name: posix.basename(path) })),
        moveHistory: [],
        _tournamentRestoreFailures: new WeakMap(),
        _refuseIfFileOpInFlight: () => false,
        _refuseIfFolderLoadInFlight: () => false,
        removeFileFromList: vi.fn((path) => {
            ctx.mediaFiles = ctx.mediaFiles.filter((f) => f.path !== path);
        }),
        updateFolderInfo: vi.fn(),
        showNotification: vi.fn(),
        showError: vi.fn(),
        exitTournamentMode: vi.fn(),
        loadFolder: vi.fn(async () => {}),
        switchMode: vi.fn(async () => {}),
        handleTournamentUndo: extract('handleTournamentUndo'),
        showTournamentSummaryModal: extract('showTournamentSummaryModal'),
        // As the real render of a complete tournament: it shows the summary.
        showTournamentPair: vi.fn(async () => ctx.showTournamentSummaryModal()),
    };
    ctx.tournament = new TournamentManager(ctx);
    ctx.tournament.engine = new TournamentEngine(paths, new SwissStrategy(), { rounds: 1 });
    for (let pair; (pair = ctx.tournament.engine.getCurrentPair()); ) {
        ctx.tournament.engine.recordResult(pair.left, pair.right);
    }
    ctx.showTournamentSummaryModal();
    return ctx;
}
const messages = (ctx) => ctx.showNotification.mock.calls.map(([text]) => text);

describe('Apply that ends after another folder was opened', () => {
    async function applyThenOpenAnother({ success }) {
        const ctx = finished(['a.jpg', 'b.jpg']);
        const main = deferred();
        globalThis.window.electronAPI.applyTournamentResults.mockReturnValueOnce(main.promise);
        const applying = els.tournamentSummaryApply.onclick();
        await new Promise((resolve) => setTimeout(resolve, 0)); // main is moving the files
        // What loadFolder does, then a new tournament there.
        ctx.tournament.releaseEngine();
        ctx.baseFolderPath = '/other';
        ctx.mediaFiles = ['/other/a.jpg', '/other/b.jpg'].map((path) => ({ path, name: posix.basename(path) }));
        await ctx.tournament.handleStartClick('/other', 1);
        const next = ctx.tournament.engine;
        main.resolve(
            success
                ? { success: true, moved: 2, failed: [] }
                : { success: false, moved: 1, failed: [{ path: '/open/b.jpg', error: 'EBUSY' }] }
        );
        await applying;
        return { ctx, next };
    }

    it.each([{ success: true }, { success: false }])(
        'leaves the tournament and the screen of the new folder alone (success: $success)',
        async ({ success }) => {
            const { ctx, next } = await applyThenOpenAnother({ success });
            expect(ctx.tournament.engine).toBe(next);
            expect(next.files).toEqual(['/other/a.jpg', '/other/b.jpg']);
            expect(ctx.mediaFiles).toHaveLength(2);
            for (const method of ['exitTournamentMode', 'loadFolder', 'switchMode', 'removeFileFromList']) {
                expect(ctx[method], method).not.toHaveBeenCalled();
            }
            expect(messages(ctx)).toHaveLength(1); // and still says how the Apply ended
            expect(els.tournamentSummaryModal.style.display).toBe('none');
        }
    );

    it('control: in the same folder it leaves the tournament and reads the folder again', async () => {
        const ctx = finished(['a.jpg', 'b.jpg']);
        await els.tournamentSummaryApply.onclick();
        expect(ctx.tournament.engine).toBeNull();
        expect(ctx.loadFolder).toHaveBeenCalledWith('/open');
        expect(ctx.switchMode).toHaveBeenCalledWith('single');
    });
});

describe('Apply with a file that another program holds (C02)', () => {
    it('the files that moved leave the tournament and the list, and a second Apply finishes', async () => {
        const ctx = finished(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        const { engine } = ctx.tournament;
        const tier = engine.getTier('/open/b.jpg');
        locked.add('/open/b.jpg');
        await els.tournamentSummaryApply.onclick();
        expect(engine.files).toEqual(['/open/b.jpg']);
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['b.jpg']);
        expect(messages(ctx)).toContain('Apply failed: 1 files (EBUSY)');
        expect(ctx.exitTournamentMode).not.toHaveBeenCalled();
        await ctx.tournament.flush();
        expect(globalThis.window.electronAPI.writeTournamentState.mock.lastCall[1].files).toEqual(['/open/b.jpg']);

        locked.clear();
        await ctx.showTournamentPair(); // the Tournament button
        await els.tournamentSummaryApply.onclick();
        expect(messages(ctx).at(-1)).toBe('Moved 1 files into tier folders');
        expect(disk.has(`/open/_Tier-${tier}/b.jpg`)).toBe(true);
        expect(ctx.tournament.engine).toBeNull();
    });

    it('an Apply that main refuses as a whole changes nothing', async () => {
        const ctx = finished(['a.jpg', 'b.jpg']);
        globalThis.window.electronAPI.applyTournamentResults.mockResolvedValueOnce({
            success: false,
            error: 'Tier folder is a link: _Tier-1',
            moved: [],
            failed: [],
        });
        await els.tournamentSummaryApply.onclick();
        expect(ctx.tournament.engine.files).toHaveLength(2);
        expect(ctx.removeFileFromList).not.toHaveBeenCalled();
        expect(messages(ctx)).toEqual(['Apply failed: 0 files (Tier folder is a link: _Tier-1)']);
    });
});

describe("the summary's Undo", () => {
    /** The last action was a special-folder move, and the file does not come back. */
    function afterSpecialMove() {
        const ctx = finished(['a.jpg', 'b.jpg', 'c.jpg']);
        const move = { fileName: 'a.jpg', originalPath: '/open/a.jpg', newPath: '/special/a.jpg' };
        ctx.moveHistory.push(move);
        ctx.tournament.engine.removeFile('/open/a.jpg', { trackUndo: true, kind: 'special', meta: move });
        ctx.showTournamentSummaryModal();
        return ctx;
    }

    it('leaves the summary on screen when the undo failed', async () => {
        const ctx = afterSpecialMove();
        await els.tournamentSummaryUndo.onclick();
        expect(ctx.showError).toHaveBeenCalledWith('Failed to undo move: EBUSY');
        expect(els.tournamentSummaryModal.style.display).toBe('flex');
        expect(els.tournamentSummaryApply.onclick).toBeTypeOf('function');
    });

    it('control: closes it for an undone pick, whose pair is on screen again', async () => {
        const ctx = finished(['a.jpg', 'b.jpg']);
        ctx.showTournamentPair = vi.fn(async () => {});
        await els.tournamentSummaryUndo.onclick();
        expect(els.tournamentSummaryModal.style.display).toBe('none');
        expect(ctx.showTournamentPair).toHaveBeenCalledOnce();
    });
});

describe('Apply that fails keeps the last pick (B67)', () => {
    it.each([
        ['one file is held', () => locked.add('/open/b.jpg')],
        [
            'main refuses as a whole',
            () =>
                globalThis.window.electronAPI.applyTournamentResults.mockResolvedValueOnce({
                    success: false,
                    error: 'Tier folder is a link: _Tier-1',
                    failed: [],
                }),
        ],
        ['no file could be moved', () => ['/open/a.jpg', '/open/b.jpg'].forEach((p) => locked.add(p))],
    ])('it is saved before the files move, and the quit saves what is left: %s', async (_name, fail) => {
        const ctx = finished(['a.jpg', 'b.jpg']);
        ctx.tournament._schedulePersist('/open'); // the last pick, still in the debounce
        fail();
        await els.tournamentSummaryApply.onclick();
        const write = globalThis.window.electronAPI.writeTournamentState;
        expect(write).toHaveBeenCalledOnce();
        expect(write.mock.lastCall[1].gamesPlayed).toBe(1);
        await ctx.tournament.flushPending(); // the quit
        expect(write).toHaveBeenCalledTimes(2);
        expect(write.mock.lastCall[1].files).toEqual(ctx.mediaFiles.map((f) => f.path));
        expect(write.mock.lastCall[1].gamesPlayed).toBe(1);
    });
});

describe("the summary's buttons while Apply moves the files (B67)", () => {
    it('do nothing: a second Apply would send the same files again and report them as failed', async () => {
        const ctx = finished(['a.jpg', 'b.jpg']);
        const main = deferred();
        const { applyTournamentResults } = globalThis.window.electronAPI;
        applyTournamentResults.mockReturnValueOnce(main.promise);
        const applying = els.tournamentSummaryApply.onclick();
        await new Promise((resolve) => setTimeout(resolve, 0));
        for (const button of ['Apply', 'Discard', 'Undo']) {
            await els[`tournamentSummary${button}`].onclick?.();
        }
        expect(ctx.showTournamentPair).not.toHaveBeenCalled(); // no pick was taken back
        main.resolve({ success: true, moved: 2, failed: [] });
        await applying;
        expect(applyTournamentResults).toHaveBeenCalledOnce();
        expect(messages(ctx)).toEqual(['Moved 2 files into tier folders']);
    });
});

describe('a failed Apply leaves the summary on screen', () => {
    it('with the files that are left, and Apply works on them', async () => {
        const ctx = finished(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        locked.add('/open/b.jpg');
        await els.tournamentSummaryApply.onclick();
        expect(els.tournamentSummaryModal.style.display).toBe('flex');
        locked.clear();
        await els.tournamentSummaryApply.onclick();
        expect(messages(ctx).at(-1)).toBe('Moved 1 files into tier folders');
        expect(els.tournamentSummaryModal.style.display).toBe('none');
    });
});

describe('leaving the tournament from its summary (Escape)', () => {
    it('takes the summary off the screen: over single mode it held back every key', async () => {
        const ctx = Object.assign(finished(['a.jpg', 'b.jpg']), {
            exitTournamentMode: extract('exitTournamentMode'),
            tournamentChrome: [],
            mediaContainer: { classList: { remove: () => {} } },
            setSortControlsVisible: () => {},
        });
        ctx.exitTournamentMode();
        expect(els.tournamentSummaryModal.style.display).toBe('none');
        expect(ctx.tournament.engine).not.toBeNull(); // the Tournament button brings it back
    });

    it.each([
        ['the tournament was left', (ctx) => (ctx.isTournamentMode = false)],
        [
            'another one was started in the same folder',
            async (ctx) => {
                ctx.tournament.releaseEngine();
                await ctx.tournament.handleStartClick('/open', 1);
            },
        ],
    ])('an Apply that fails after %s opens no summary', async (_name, meanwhile) => {
        const ctx = finished(['a.jpg', 'b.jpg']);
        const main = deferred();
        globalThis.window.electronAPI.applyTournamentResults.mockReturnValueOnce(main.promise);
        const applying = els.tournamentSummaryApply.onclick();
        await new Promise((resolve) => setTimeout(resolve, 0));
        await meanwhile(ctx);
        main.resolve({ success: false, moved: 1, failed: [{ path: '/open/b.jpg', error: 'EBUSY' }] });
        await applying;
        expect(els.tournamentSummaryModal.style.display).toBe('none');
        expect(messages(ctx)).toContain('Apply failed: 1 files (EBUSY)');
    });
});

it('a failed Apply says that the picks can no longer be undone', async () => {
    const ctx = finished(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
    locked.add('/open/b.jpg');
    await els.tournamentSummaryApply.onclick();
    expect(messages(ctx)).toContain('Tournament undo history cleared');
    expect(els.tournamentSummaryUndo.disabled).toBe(true);

    // The file is still held, and only the app's own removals are left: nothing that Undo would have taken back.
    ctx.tournament.engine.history.push({ kind: 'prune', file: '/open/gone.jpg' });
    await els.tournamentSummaryApply.onclick();
    expect(messages(ctx).filter((text) => text === 'Tournament undo history cleared')).toHaveLength(1);
});

describe('Apply is a file action until main has answered', () => {
    /** An Apply of a.jpg and b.jpg that waits on main, with the real mode switch and guard. */
    async function applying() {
        const ctx = Object.assign(finished(['a.jpg', 'b.jpg']), {
            _fileOpInFlight: false,
            _refuseIfFileOpInFlight: extract('_refuseIfFileOpInFlight'),
            switchMode: extract('switchMode'),
            _applyModeSwitch: vi.fn(async () => {}),
        });
        const main = deferred();
        globalThis.window.electronAPI.applyTournamentResults.mockReturnValueOnce(main.promise);
        const done = els.tournamentSummaryApply.onclick();
        await new Promise((resolve) => setTimeout(resolve, 0));
        return { ctx, main, done };
    }

    it('Escape waits for it: after it, a like would have moved another file than the one on screen', async () => {
        const { ctx, main, done } = await applying();
        await ctx.switchMode('single'); // Escape
        expect(ctx._applyModeSwitch).not.toHaveBeenCalled();
        let ended = false;
        ctx._applying.then(() => (ended = true)); // what a close waits for
        expect(messages(ctx)).toEqual(['Wait for the move to finish']);
        expect(ended).toBe(false);
        main.resolve({ success: false, moved: 1, failed: [{ path: '/open/b.jpg', error: 'EBUSY' }] });
        await done;
        expect(ended).toBe(true);
        expect(els.tournamentSummaryModal.style.display).toBe('flex');
        await ctx.switchMode('single');
        expect(ctx._applyModeSwitch).toHaveBeenCalledWith('single');
    });

    it('a finished one lets the folder load again', async () => {
        const { ctx, main, done } = await applying();
        ctx.loadFolder.mockImplementation(async () => expect(ctx._fileOpInFlight).toBe(false));
        main.resolve({ success: true, moved: 2, failed: [] });
        await done;
        expect(ctx.loadFolder).toHaveBeenCalledOnce();
    });

    it('a call to main that breaks says so, and the summary works again', async () => {
        const { ctx, main, done } = await applying();
        main.reject(new Error('no answer'));
        await done;
        expect(messages(ctx)).toContain('Apply failed: 0 files (no answer)');
        expect(ctx._fileOpInFlight).toBe(false);
        expect(els.tournamentSummaryApply.onclick).toBeTypeOf('function');
    });
});
