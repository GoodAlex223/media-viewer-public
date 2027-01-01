// G2 "The rating-data tail" (spec docs/superpowers/specs/2026-11-19-g2-rating-data-tail-design.md): the MediaViewer
// methods behind each member, tested by extracting their source.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { stubModuleHost } from './feature-cache-harness.js';
import { createRequire } from 'module';
import * as CompareQueue from '../compare-queue.js';

const require = createRequire(import.meta.url);
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '..', 'media-viewer.js'), 'utf-8');

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

/** A MediaViewer method as a callable (the technique of media-viewer-utils.test.js, sync or async). */
function extract(name) {
    const match = source.match(new RegExp(`^ {4}(async\\s+)?${name}\\(((?:[^()]|\\([^()]*\\))*)\\)\\s*\\{`, 'm'));
    if (!match) {
        throw new Error(`Could not find method: ${name}`);
    }
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') {
            depth++;
        } else if (source[i] === '}' && --depth === 0) {
            const Ctor = match[1] ? AsyncFunction : Function;
            return new Ctor(match[2], source.slice(open + 1, i));
        }
    }
    throw new Error(`Unbalanced braces in: ${name}`);
}

describe('member 1: a label stays unless its file left', () => {
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    function makeCtx(onDisk) {
        globalThis.window = {
            electronAPI: {
                readBulkRatedFile: vi.fn().mockResolvedValue({ success: true, data: onDisk }),
                logError: vi.fn(),
            },
        };
        const ctx = {
            baseFolderPath: '/f',
            currentFolderPath: 'f',
            mediaFiles: [{ name: 'listed.png', path: '/f/listed.png' }],
            bulkRated: new Map(),
            _heldBulkRated: new Map(),
            _bulkRatedSaver: { whenIdle: vi.fn().mockResolvedValue(), request: vi.fn().mockResolvedValue() },
            _bulkRatedSaveWarning: { warned: false },
            _bulkRatedUnread: false,
            showNotification: vi.fn(),
        };
        ctx.saveBulkRatedFile = extract('saveBulkRatedFile').bind(ctx);
        return ctx;
    }

    // Planned as an E2E with a lone-surrogate file name; Node writes such a name as U+FFFD, so the listing can stat
    // every name a test can create (plan Task 1 Step 1's fallback).
    it('member 1: a name the listing cannot stat keeps its label', async () => {
        const ctx = makeCtx({ version: 1, good: ['listed.png', 'unstattable.png', 'gone.png'], bad: [] });
        await extract('loadBulkRatedFile').call(ctx, ['unstattable.png']);
        const saves = ctx._bulkRatedSaver.request.mock.calls;
        expect(saves).toHaveLength(1); // gone.png was pruned
        expect([...saves[0][1].data.good].sort()).toEqual(['listed.png', 'unstattable.png']);
    });
});

describe('member 1: removeFileFromList and the label maps', () => {
    function makeCtx() {
        const ctx = {
            moduleHost: stubModuleHost(),
            mediaFiles: [
                { name: 'a.png', path: '/f/a.png' },
                { name: 'b.png', path: '/f/b.png' },
            ],
            currentIndex: 0,
            predictionScores: new Map(),
            featureCache: new Map(),
            clipCache: new Map(),
            jxlFrameCache: new Map(),
            featureMetadata: new Map(),
            bulkRated: new Map([['a.png', 'good']]),
            _heldBulkRated: new Map(),
            bulkRatedPairs: new Set(),
            _bulkPairKeysReferencing: () => [],
            likeOrSkip: { forget: vi.fn() },
            saveBulkRatedFile: vi.fn(),
        };
        return ctx;
    }
    const remove = extract('removeFileFromList');

    it('a file that leaves the list without moving keeps its label, held, with no save', () => {
        const ctx = makeCtx();
        remove.call(ctx, '/f/a.png');
        expect(ctx.bulkRated.has('a.png')).toBe(false);
        expect(ctx._heldBulkRated.get('a.png')).toBe('good');
        expect(ctx.saveBulkRatedFile).not.toHaveBeenCalled();
    });

    it('a move drops the label and saves', () => {
        const ctx = makeCtx();
        remove.call(ctx, '/f/a.png', { dropLabel: true });
        expect(ctx.bulkRated.has('a.png')).toBe(false);
        expect(ctx._heldBulkRated.has('a.png')).toBe(false);
        expect(ctx.saveBulkRatedFile).toHaveBeenCalledOnce();
    });

    it('a batch move drops the label and leaves the save to the batch', () => {
        const ctx = makeCtx();
        remove.call(ctx, '/f/a.png', { dropLabel: true, deferBulkSave: true });
        expect(ctx.bulkRated.has('a.png')).toBe(false);
        expect(ctx._heldBulkRated.has('a.png')).toBe(false);
        expect(ctx.saveBulkRatedFile).not.toHaveBeenCalled();
    });
});

describe('member 1: the held labels are loaded and saved', () => {
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = {
            electronAPI: {
                readBulkRatedFile: vi.fn().mockResolvedValue({
                    success: true,
                    data: { version: 1, good: ['listed.png', 'gone-but-listed.png', 'absent.png'], bad: [] },
                }),
                logError: vi.fn(),
            },
        };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    function makeCtx() {
        const ctx = {
            baseFolderPath: '/f',
            currentFolderPath: 'f',
            mediaFiles: [{ name: 'listed.png', path: '/f/listed.png' }],
            bulkRated: new Map(),
            _heldBulkRated: new Map([['stale.png', 'bad']]),
            _bulkRatedSaver: { whenIdle: vi.fn().mockResolvedValue(), request: vi.fn().mockResolvedValue() },
            _bulkRatedSaveWarning: { warned: false },
            _bulkRatedUnread: false,
            showNotification: vi.fn(),
        };
        ctx.saveBulkRatedFile = extract('saveBulkRatedFile').bind(ctx);
        return ctx;
    }

    it('a listed label is active, an unstattable one held, any other pruned with one save', async () => {
        const ctx = makeCtx();
        await extract('loadBulkRatedFile').call(ctx, ['gone-but-listed.png']);
        expect([...ctx.bulkRated]).toEqual([['listed.png', 'good']]);
        expect([...ctx._heldBulkRated]).toEqual([['gone-but-listed.png', 'good']]); // the last folder's are gone
        expect(ctx._bulkRatedSaver.request).toHaveBeenCalledOnce();
    });

    it('a save writes the held and the active labels, each once', async () => {
        const ctx = makeCtx();
        ctx.bulkRated = new Map([
            ['a.png', 'good'],
            ['b.png', 'bad'],
        ]);
        ctx._heldBulkRated = new Map([
            ['c.png', 'good'],
            ['d.png', 'bad'],
        ]);
        await ctx.saveBulkRatedFile();
        const { data } = ctx._bulkRatedSaver.request.mock.calls[0][1];
        expect([...data.good].sort()).toEqual(['a.png', 'c.png']);
        expect([...data.bad].sort()).toEqual(['b.png', 'd.png']);
    });
});

describe('member 1: every removal is classified', () => {
    // A new call site fails here until someone decides whether the file left the folder (dropLabel: true) or only
    // the list (the label is held).
    it('the moves drop the label; every other removal keeps it', () => {
        const calls = [...source.matchAll(/this\.removeFileFromList\(([^)]*)\)/g)].map((m) => m[1]);
        const dropping = calls.filter((args) => args.includes('dropLabel: true'));
        expect(dropping).toEqual([
            'currentFile.path, { dropLabel: true }', // moveCurrentFile
            'fileToMove.path, { dropLabel: true }', // moveToSpecialFolder
            'm.originalPath, { deferBulkSave: true, dropLabel: true }', // dislikeSkippedFiles
            'path, { dropLabel: true }', // the summary's Apply: what main moved before a file failed
            'primaryFile.path, { dropLabel: true }', // moveComparePair: the first moved, the second failed
            'leftFile.path, { dropLabel: true }', // moveComparePair
            'rightFile.path, { dropLabel: true }',
        ]);
        // The toast's Remove, showCompareMedia's four missing-file removals, and the tournament skip.
        expect(calls.length - dropping.length).toBe(6);
    });
});

describe('members 3 and 4: a pair undo', () => {
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = { electronAPI: { logError: vi.fn() } };
        globalThis.CompareQueue = CompareQueue; // media-viewer.js imports it as a namespace
    });
    afterEach(() => {
        globalThis.window = origWindow;
        delete globalThis.CompareQueue;
    });

    /** A pair rating's two entries as moveComparePair records them: c (left, liked) and d (right, disliked). */
    function pairEntries() {
        const first = {
            fileName: 'c.png',
            originalPath: '/f/c.png',
            newPath: '/liked/c.png',
            actionType: 'like',
            compareMode: true,
            compareSide: 'left',
            listIndex: 2,
            orderGeneration: 5,
            prevPairIndex: null,
        };
        const second = {
            fileName: 'd.png',
            originalPath: '/f/d.png',
            newPath: '/disliked/d.png',
            actionType: 'dislike',
            compareMode: true,
            compareSide: 'right',
            listIndex: 3,
            pairOf: first,
        };
        return [first, second];
    }

    function makeCtx({ history, failing = [], isCompareMode = false }) {
        const files = ['a', 'b', 'e', 'f'].map((n) => ({ name: `${n}.png`, path: `/f/${n}.png` }));
        const ctx = {
            _fileOpInFlight: false,
            _folderLoadInFlight: false,
            isLoading: false,
            mediaNavigationInProgress: false,
            isCompareMode,
            isPredictionSorting: false,
            isComputingHashes: false,
            _orderGeneration: 5,
            mediaFiles: files,
            currentIndex: 2,
            moveHistory: history,
            _refuseIfFolderLoadInFlight: () => false,
            signalUserActivity: vi.fn(),
            _moveBackFromHistory: vi.fn(async (entry) => {
                if (failing.includes(entry.fileName)) {
                    throw new Error('ENOENT');
                }
            }),
            _reinsertUndonePair: vi.fn(() => ({ left: {}, right: {} })),
            _reinsertLoneOfPair: extract('_reinsertLoneOfPair'),
            _parkFailedUndo: () => {},
            _fileFromHistory: (entry) => ({ name: entry.fileName, path: entry.originalPath }),
            restoreFeatureCachesFromHistory: vi.fn(),
            updateFolderInfo: vi.fn(),
            showMedia: vi.fn(async () => {}),
            showError: vi.fn(),
            showNotification: vi.fn(),
        };
        return ctx;
    }
    const handleCancel = () => extract('handleCancel');
    const names = (ctx) => ctx.mediaFiles.map((f) => f.name);

    it('both back: the pair goes back together and both entries leave the history', async () => {
        const below = { fileName: 'z.png' };
        const ctx = makeCtx({ history: [below, ...pairEntries()] });
        await handleCancel().call(ctx);
        expect(ctx._reinsertUndonePair).toHaveBeenCalledOnce();
        expect(ctx.moveHistory).toEqual([below]);
        expect(ctx.showError).not.toHaveBeenCalled();
        expect(ctx.showMedia).toHaveBeenCalledOnce();
    });

    it('only the first back: it stays back, and only the lost file is left to undo', async () => {
        const [first, second] = pairEntries();
        const ctx = makeCtx({ history: [first, second], failing: ['d.png'] });
        await handleCancel().call(ctx);
        expect(names(ctx)).toEqual(['a.png', 'b.png', 'c.png', 'e.png', 'f.png']);
        expect(ctx.currentIndex).toBe(2);
        expect(ctx.restoreFeatureCachesFromHistory.mock.calls).toEqual([[first]]);
        expect(ctx.showError).toHaveBeenCalledWith('Could not restore d.png: ENOENT. Press Undo to try it again');
        expect(ctx.moveHistory).toEqual([second]);
        expect(CompareQueue.isPairOnTop(ctx.moveHistory)).toBe(false);
        expect(ctx._reinsertUndonePair).not.toHaveBeenCalled();
        expect(ctx.showMedia).toHaveBeenCalledOnce();
    });

    it('only the second back: mirrored', async () => {
        const [first, second] = pairEntries();
        const ctx = makeCtx({ history: [first, second], failing: ['c.png'] });
        await handleCancel().call(ctx);
        expect(names(ctx)).toEqual(['a.png', 'b.png', 'd.png', 'e.png', 'f.png']); // d's 3, less c's slot before it
        expect(ctx.restoreFeatureCachesFromHistory.mock.calls).toEqual([[second]]);
        expect(ctx.showError).toHaveBeenCalledWith('Could not restore c.png: ENOENT. Press Undo to try it again');
        expect(ctx.moveHistory).toEqual([first]);
    });

    it('both fail: nothing is inserted, the history is as it was, one error', async () => {
        const [first, second] = pairEntries();
        const ctx = makeCtx({ history: [first, second], failing: ['c.png', 'd.png'] });
        await handleCancel().call(ctx);
        expect(names(ctx)).toEqual(['a.png', 'b.png', 'e.png', 'f.png']);
        expect(ctx.moveHistory).toEqual([first, second]);
        expect(ctx.showError).toHaveBeenCalledOnce();
        expect(ctx.showMedia).not.toHaveBeenCalled();
    });

    // PR #104 review round 1, #5: the work after the restores threw into handleCancel's caller, the entries popped.
    it('a throw after both restores is shown, and the entries stay off the history', async () => {
        const below = { fileName: 'z.png' };
        const ctx = makeCtx({ history: [below, ...pairEntries()] });
        ctx._reinsertUndonePair = vi.fn(() => {
            throw new Error('boom');
        });
        await expect(handleCancel().call(ctx)).resolves.toBeUndefined();
        expect(ctx.showError).toHaveBeenCalledWith('Failed to undo move: boom');
        expect(ctx.moveHistory).toEqual([below]); // both files are back on disk: pushing them back is member 3's wedge
    });

    // PR #104 review round 1, #6: in compare mode the file that came back is on screen, on its own side.
    it('compare mode, only the second back: it shows on the right of the pair', async () => {
        const [first, second] = pairEntries();
        const ctx = makeCtx({ history: [first, second], failing: ['c.png'], isCompareMode: true });
        await handleCancel().call(ctx);
        expect(names(ctx)[ctx.currentIndex + 1]).toBe('d.png');
    });

    it('compare mode, a file appended at the end: the cursor shows the last pair, not a wrap to 0', async () => {
        const [first, second] = pairEntries();
        const ctx = makeCtx({ history: [first, second], failing: ['d.png'], isCompareMode: true });
        ctx._orderGeneration = 6; // the order changed since the rating: planLoneUndo appends
        await handleCancel().call(ctx);
        expect(names(ctx).at(-1)).toBe('c.png');
        expect(ctx.currentIndex).toBe(ctx.mediaFiles.length - 2);
    });

    it("a special move over a rating's second, in single mode: one file is undone", async () => {
        const special = {
            fileName: 'e.png',
            originalPath: '/f/e.png',
            newPath: '/special/e.png',
            actionType: 'special',
            compareMode: true,
            compareSide: 'left',
        };
        const ctx = makeCtx({ history: [...pairEntries(), special] });
        await handleCancel().call(ctx);
        expect(ctx._moveBackFromHistory.mock.calls).toEqual([[special]]);
        expect(ctx.moveHistory).toHaveLength(2);
    });
});

describe('member 2: a render whose list changed under it draws nothing', () => {
    function makeCtx(over = {}) {
        return {
            _renderTicket: null,
            isLoading: true,
            mediaNavigationInProgress: true,
            isVideoLoading: true,
            hideLoadingSpinner: vi.fn(),
            cleanupCurrentMedia: vi.fn(),
            _renderLost(ticket) {
                return renderLost.call(this, ticket);
            },
            ...over,
        };
    }
    const renderLost = extract('_renderLost');

    it('the current render is not lost, and nothing is touched', () => {
        const ticket = {};
        const ctx = makeCtx({ _renderTicket: ticket });
        expect(renderLost.call(ctx, ticket)).toBe(false);
        expect(ctx.isLoading).toBe(true);
        expect(ctx.hideLoadingSpinner).not.toHaveBeenCalled();
    });

    it('a revoked render with no newer one is lost, and gives the flags up', () => {
        const ctx = makeCtx();
        expect(renderLost.call(ctx, {})).toBe(true);
        expect([ctx.isLoading, ctx.mediaNavigationInProgress, ctx.isVideoLoading]).toEqual([false, false, false]);
        expect(ctx.hideLoadingSpinner).toHaveBeenCalledOnce();
    });

    it("a render overtaken by a newer one is lost, and leaves the newer one's flags alone", () => {
        const ctx = makeCtx({ _renderTicket: {} });
        expect(renderLost.call(ctx, {})).toBe(true);
        expect([ctx.isLoading, ctx.mediaNavigationInProgress, ctx.isVideoLoading]).toEqual([true, true, true]);
        expect(ctx.hideLoadingSpinner).not.toHaveBeenCalled();
    });

    // PR #104 review round 2, #10: every handler carries a ticket, so one without fails closed (it never draws).
    it('a handler with no ticket counts as lost once the render it belongs to is not current', () => {
        const ctx = makeCtx({ _renderTicket: {} });
        expect(renderLost.call(ctx, undefined)).toBe(true);
    });

    it('_settleRevokedRender settles a revoked render still in flight, and nothing else', async () => {
        const settle = extract('_settleRevokedRender');
        const inFlight = makeCtx();
        await settle.call(inFlight);
        expect(inFlight.cleanupCurrentMedia).toHaveBeenCalledOnce();
        expect([inFlight.isLoading, inFlight.mediaNavigationInProgress]).toEqual([false, false]);

        const current = makeCtx({ _renderTicket: {} });
        await settle.call(current);
        expect(current.cleanupCurrentMedia).not.toHaveBeenCalled();
        const idle = makeCtx({ isLoading: false, mediaNavigationInProgress: false });
        await settle.call(idle);
        expect(idle.cleanupCurrentMedia).not.toHaveBeenCalled();
    });

    // PR #104 review round 1, #1 and #10: Tournament entry revoked a render in flight, and Cancel's showMedia returned
    // early on its flags. showMedia itself settles a revoked render, for every caller of _onOrderChanged.
    it('showMedia settles a revoked render in flight and draws; a current one it leaves alone', async () => {
        const show = extract('showMedia');
        const settle = extract('_settleRevokedRender');
        const ctxFor = (over) => {
            const ctx = makeCtx({
                mediaFiles: [{ path: '/f/a.png' }],
                moveHistory: [],
                isCompareMode: false,
                mediaContainer: { querySelector: () => null },
                updateCompareUndoButton() {},
                updateBulkRateButtonsVisibility() {},
                updateDislikeSkippedButton() {},
                _updateResortChip() {},
                showSingleMedia: vi.fn(async () => {}),
                ...over,
            });
            ctx._settleRevokedRender = () => settle.call(ctx);
            return ctx;
        };
        const revoked = ctxFor();
        await show.call(revoked);
        expect(revoked.cleanupCurrentMedia).toHaveBeenCalledOnce();
        expect(revoked.showSingleMedia).toHaveBeenCalledOnce();

        const current = ctxFor({ _renderTicket: {} });
        await show.call(current);
        expect(current.cleanupCurrentMedia).not.toHaveBeenCalled();
        expect(current.showSingleMedia).not.toHaveBeenCalled();
    });

    it('loadFolder leaves the settling to showMedia', () => {
        expect(extract('loadFolder').toString()).not.toContain('_settleRevokedRender');
    });

    // PR #104 review round 1, #2: a tournament image loading after a folder switch cleared the new folder's flags.
    it("the tournament fast path's handlers carry the render's ticket", () => {
        expect(extract('showTournamentPairFast').toString()).toContain(
            'const ticket = this._renderTicket ?? this._takeRenderTicket();'
        );
        expect(extract('_buildTournamentSide').toString().split('{ skipErrorHandler: true, ticket }').length - 1).toBe(
            2
        );
    });

    // PR #104 review round 2, #5: a pick scheduled during the listing went to '' and was lost.
    it('a header folder switch leaves the tournament before the reset empties the folder', () => {
        const body = extract('_switchToFolderNow').toString();
        const release = body.indexOf('this.tournament.releaseEngine();');
        expect(release).toBeGreaterThan(-1);
        expect(body.indexOf('this.exitTournamentMode();')).toBeLessThan(release);
        expect(release).toBeLessThan(body.indexOf("this.baseFolderPath = '';"));
    });

    // Review Focus #1: every point where a render resumes after its list may have changed checks its ticket. A new
    // await or handler in these methods changes a count here, and has to be classified.
    it('every resume point checks the ticket', () => {
        const lostChecks = (name) => extract(name).toString().split('this._renderLost(').length - 1;
        expect(lostChecks('showSingleMedia')).toBe(4); // the cleanup wait; the decode and its failure; the animation
        expect(lostChecks('showCompareMedia')).toBe(7); // cleanup; the 50 ms wait; the file check; each decode and failure
        expect(lostChecks('setupImageHandlers')).toBe(2); // load, error
        expect(lostChecks('setupVideoHandlers')).toBe(2); // loadedmetadata, error
        expect(lostChecks('setupCompareImageHandlers')).toBe(2);
        expect(lostChecks('setupCompareVideoHandlers')).toBe(2);
        // PR #104 review round 3, #2: the tournament fast path's cleanup and build, and its side's decode and failure.
        expect(lostChecks('showTournamentPairFast')).toBe(2);
        expect(lostChecks('_buildTournamentSide')).toBe(2);
    });

    it('a ticket is taken first thing in each render', () => {
        expect(extract('showSingleMedia').toString()).toMatch(/\{\s*const ticket = this\._takeRenderTicket\(\);/);
        const compare = extract('showCompareMedia').toString();
        expect(compare.indexOf('const ticket = this._takeRenderTicket();')).toBeGreaterThan(
            compare.indexOf('if (this.mediaFiles.length < 2)')
        );
    });

    it("the toast's Remove reports each refusal, so the toast stays for another click", () => {
        const remove = extract('_removeFailedFileByPath');
        const base = {
            isLoading: false,
            mediaNavigationInProgress: false,
            mediaFiles: [{ path: '/f/a.png' }],
            _refuseIfFileOpInFlight: () => false,
            _refuseIfFolderLoadInFlight: () => false,
            showNotification: vi.fn(),
            removeFailedFile: vi.fn(),
        };
        expect(remove.call({ ...base, _refuseIfFileOpInFlight: () => true }, '/f/a.png')).toBe(false);
        expect(remove.call({ ...base, _refuseIfFolderLoadInFlight: () => true }, '/f/a.png')).toBe(false);
        const done = { ...base, removeFailedFile: vi.fn() };
        expect(remove.call(done, '/f/a.png')).not.toBe(false);
        expect(done.removeFailedFile).toHaveBeenCalledOnce();
    });

    it("the toast's Remove waits while a file loads", () => {
        const remove = extract('_removeFailedFileByPath');
        for (const flag of ['isLoading', 'mediaNavigationInProgress']) {
            const ctx = {
                isLoading: false,
                mediaNavigationInProgress: false,
                [flag]: true,
                mediaFiles: [{ path: '/f/a.png' }],
                _refuseIfFileOpInFlight: () => false,
                _refuseIfFolderLoadInFlight: () => false,
                showNotification: vi.fn(),
                removeFailedFile: vi.fn(),
            };
            expect(remove.call(ctx, '/f/a.png')).toBe(false); // the toast stays (PR #104 review round 1, #3)
            expect(ctx.showNotification).toHaveBeenCalledWith('Wait for the file to finish loading', 'info');
            expect(ctx.removeFailedFile).not.toHaveBeenCalled();
        }
    });
});

describe('member 6: Tournament entry waits only for its own folder', () => {
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    // PR #104 review round 1, #4: entry waited on any folder's write, then read the folder open after the wait.
    function makeCtx(waitForWriteTo) {
        globalThis.window = {
            electronAPI: {
                readTournamentState: vi.fn(async () => ({ success: true, state: null })),
                logError: vi.fn(),
            },
        };
        return {
            baseFolderPath: '/B',
            mediaFiles: [],
            restoreOriginalOrderForTournament: vi.fn(),
            tournament: { engine: null, waitForWriteTo: vi.fn(waitForWriteTo), flushPending: vi.fn(async () => {}) },
            showTournamentConfigModal: vi.fn(),
            showTournamentContinuePrompt: vi.fn(),
            _logSlowPhase: vi.fn(),
            showNotification: vi.fn(),
            showError: vi.fn(),
            _applyModeSwitch: vi.fn(async () => {}),
            _setModeHighlight: vi.fn(),
            _tournamentEntering: null,
            _endTournamentEntry(token, folder) {
                return extract('_endTournamentEntry').call(this, token, folder);
            },
        };
    }
    const enter = () => extract('enterTournamentMode');

    // PR #104 review round 2, #1: the cursor was reset with nothing drawn, and the rating keys stayed live.
    it('holds the entry flag across its waits, and drops it after', async () => {
        let during;
        const ctx = makeCtx(async () => {
            during = ctx._tournamentEntering;
        });
        await enter().call(ctx);
        expect(during).toBeTruthy();
        expect(ctx._tournamentEntering).toBeNull();

        const failing = makeCtx(async () => {
            throw new Error('IPC gone');
        });
        await enter().call(failing);
        expect(failing._tournamentEntering).toBeNull();
    });

    it('the entry flag counts as a prompt: file actions and keys refuse on it', () => {
        const open = extract('_tournamentPromptOpen');
        const saved = globalThis.document;
        globalThis.document = { getElementById: () => null };
        try {
            expect(open.call({ _tournamentEntering: null })).toBe(false);
            expect(open.call({ _tournamentEntering: {} })).toBe(true);
        } finally {
            globalThis.document = saved;
        }
    });

    it("Start holds the entry flag from its modal's close until the tournament shows, and stops if it was lost", () => {
        const body = extract('showTournamentConfigModal').toString();
        const flag = body.indexOf('const token = (this._tournamentEntering = {});');
        expect(flag).toBeGreaterThan(-1);
        expect(flag).toBeLessThan(body.indexOf('cleanup();\n'));
        // PR #104 review round 3, #1: the same folder check as entry, after handleStartClick.
        expect(body).toMatch(
            /finally \{\s*current = this\._endTournamentEntry\(token, folder\);\s*\}\s*if \(!current\) return;/
        );
    });

    // PR #104 review round 3, #1: the flag outlived a folder switch, and the new folder's keys stayed dead.
    it('a folder load clears the entry flag, so the new folder takes keys', async () => {
        const saved = globalThis.document;
        globalThis.document = { getElementById: () => null };
        try {
            let after;
            const ctx = makeCtx(async () => {
                extract('_closeTournamentPrompts').call(ctx); // what loadFolder does after its refusals
                ctx.baseFolderPath = '/C';
                after = ctx._tournamentEntering;
            });
            await enter().call(ctx);
            expect(after).toBeNull();
            expect(ctx.showTournamentConfigModal).not.toHaveBeenCalled();
        } finally {
            globalThis.document = saved;
        }
    });

    it('_endTournamentEntry: goes on only while its token is current and the folder unchanged', () => {
        const end = extract('_endTournamentEntry');
        const ctxOf = (flag, folder = '/B') => ({
            _tournamentEntering: flag,
            baseFolderPath: folder,
            _setModeHighlight: vi.fn(),
        });
        const token = {};
        const current = ctxOf(token);
        expect(end.call(current, token, '/B')).toBe(true);
        expect(current._tournamentEntering).toBeNull();
        expect(current._setModeHighlight).not.toHaveBeenCalled();

        const cleared = ctxOf(null, '/C'); // a folder load cleared it, and set the highlight itself (round 4, #3)
        expect(end.call(cleared, token, '/B')).toBe(false);
        expect(cleared._setModeHighlight).not.toHaveBeenCalled();

        const newer = {};
        const superseded = ctxOf(newer); // a second entry took over: it owns the flag and the highlight
        expect(end.call(superseded, token, '/B')).toBe(false);
        expect(superseded._tournamentEntering).toBe(newer);
        expect(superseded._setModeHighlight).not.toHaveBeenCalled();

        const moved = ctxOf(token, '/C');
        expect(end.call(moved, token, '/B')).toBe(false);
        expect(moved._tournamentEntering).toBeNull();
        expect(moved._setModeHighlight).toHaveBeenCalledWith('single');
    });

    // PR #104 review round 4, #3: a null token also means a newer entry finished, so the highlight moves at the clear.
    it('a folder load that clears an entry token restores the Single highlight; with none it leaves it', () => {
        const close = extract('_closeTournamentPrompts');
        const saved = globalThis.document;
        globalThis.document = { getElementById: () => null };
        try {
            const waiting = { _tournamentEntering: {}, _setModeHighlight: vi.fn() };
            close.call(waiting);
            expect(waiting._tournamentEntering).toBeNull();
            expect(waiting._setModeHighlight).toHaveBeenCalledWith('single');
            const idle = { _tournamentEntering: null, _setModeHighlight: vi.fn() };
            close.call(idle);
            expect(idle._setModeHighlight).not.toHaveBeenCalled();
        } finally {
            globalThis.document = saved;
        }
    });

    // PR #104 review round 4, #1 (the older gap), and the owner's ruling after round 5: a read error (a lock, a dropped
    // share) opened the config, where Start overwrote the saved progress. Entry now refuses and goes back to single.
    it('a saved tournament that could not be read refuses entry, and nothing can overwrite it', async () => {
        const ctx = makeCtx(async () => {});
        globalThis.window.electronAPI.readTournamentState = vi.fn(async () => ({ success: false, error: 'EBUSY' }));
        await enter().call(ctx);
        expect(ctx.showError).toHaveBeenCalledWith(
            "Couldn't read the saved tournament (EBUSY); nothing changed. Try again later"
        );
        expect(ctx.showTournamentConfigModal).not.toHaveBeenCalled();
        expect(ctx.showTournamentContinuePrompt).not.toHaveBeenCalled();
        expect(ctx._applyModeSwitch).toHaveBeenCalledWith('single');
    });

    it('a saved tournament that is corrupt with no whole copy starts fresh, with a note that stays', async () => {
        const ctx = makeCtx(async () => {});
        globalThis.window.electronAPI.readTournamentState = vi.fn(async () => ({
            success: false,
            error: 'Unexpected end of JSON input',
            corrupt: true,
        }));
        await enter().call(ctx);
        expect(ctx.showNotification).toHaveBeenCalledWith(
            "Saved tournament couldn't be read — starting fresh",
            'info',
            {
                sticky: true,
            }
        );
        expect(ctx.showError).not.toHaveBeenCalled();
        expect(ctx.showTournamentConfigModal).toHaveBeenCalledOnce();
    });

    it('waits for a write to the folder being entered, then reads it', async () => {
        const ctx = makeCtx(async () => {});
        await enter().call(ctx);
        expect(ctx.tournament.waitForWriteTo).toHaveBeenCalledWith('/B');
        expect(ctx.tournament.flushPending).not.toHaveBeenCalled();
        expect(globalThis.window.electronAPI.readTournamentState).toHaveBeenCalledWith('/B');
        expect(ctx.showTournamentConfigModal).toHaveBeenCalledOnce();
    });

    it('a folder opened during the wait gets no prompt', async () => {
        const ctx = makeCtx(async () => {
            ctx._tournamentEntering = null; // loadFolder clears it (_closeTournamentPrompts)
            ctx.baseFolderPath = '/C';
        });
        await enter().call(ctx);
        // Round 2 #7's Single highlight is set by the folder load's clear now (round 4, #3), not by the entry.
        expect(ctx._setModeHighlight).not.toHaveBeenCalled();
        expect(globalThis.window.electronAPI.readTournamentState).not.toHaveBeenCalledWith('/C');
        expect(ctx.showTournamentConfigModal).not.toHaveBeenCalled();
        expect(ctx.showTournamentContinuePrompt).not.toHaveBeenCalled();
    });
});
