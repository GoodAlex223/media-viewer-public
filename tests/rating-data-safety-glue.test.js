// G3 "Rating data that can't go wrong" (spec docs/superpowers/specs/2026-11-02-g3-rating-data-safety-design.md):
// the MediaViewer methods behind each member, tested by extracting their source.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { stubModuleHost } from './feature-cache-harness.js';
import { SortState } from '../core/sorting.js';
import * as LikeOrSkip from '../like-or-skip.js';
import { TournamentManager } from '../tournament.js';
import { createRequire } from 'module';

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

describe('member 1: nothing acts on files while a folder opens', () => {
    const LOADING = 'Wait for the folder to finish loading';
    const files = [
        { name: 'a.jpg', path: '/f/a.jpg' },
        { name: 'b.jpg', path: '/f/b.jpg' },
    ];
    let moveFile;

    function makeCtx(over = {}) {
        return {
            _folderLoadInFlight: true,
            _fileOpInFlight: false,
            isLoading: false,
            mediaNavigationInProgress: false,
            mediaFiles: [...files],
            currentIndex: 0,
            moveHistory: [],
            customSpecialFolder: '/special',
            isSortedByPrediction: true,
            isCompareMode: true,
            isTournamentMode: false,
            isPredictionSorting: false,
            sorting: new SortState(), // no sort runs (core/sorting.js)
            showNotification: vi.fn(),
            showDropZone: vi.fn(),
            signalUserActivity: vi.fn(),
            // Each is the first thing its method reaches past the guard, ending it there.
            areFoldersConfigured: vi.fn(() => false),
            _refuseIfNeedsRegrant: vi.fn(() => true),
            _refuseIfFileOpInFlight: () => false,
            _refuseIfFolderLoadInFlight: extract('_refuseIfFolderLoadInFlight'),
            _tournamentPromptOpen: () => false,
            removeFailedFile: vi.fn(),
            likeOrSkip: { active: true, skippedIn: vi.fn(() => []) },
            get compareLeftFile() {
                this.pairRead = true;
                return null;
            },
            compareRightFile: null,
            ...over,
        };
    }

    beforeEach(() => {
        moveFile = vi.fn(async () => ({ success: true }));
        globalThis.window = { electronAPI: { moveFile } };
    });
    afterEach(() => {
        delete globalThis.window;
    });

    // [method, args, did it get past the guard?] With the flag down, the same call must reach its check.
    const QUIET = [
        ['moveCurrentFile', ['like'], (c) => c.areFoldersConfigured.mock.calls.length > 0],
        ['moveToSpecialFolder', [], (c) => c._refuseIfNeedsRegrant.mock.calls.length > 0],
        ['moveComparePair', ['left', 'like', 'dislike'], (c) => c.areFoldersConfigured.mock.calls.length > 0],
        ['applyBulkRating', ['good'], (c) => c.pairRead === true],
        ['dislikeSkippedFiles', [], (c) => c.likeOrSkip.skippedIn.mock.calls.length > 0, { isCompareMode: false }],
    ];

    it.each(QUIET)('%s refuses quietly and takes no flag', async (name, args, reached, over = {}) => {
        const method = extract(name);
        const ctx = makeCtx(over);
        await method.apply(ctx, args);
        expect(reached(ctx)).toBe(false);
        expect(ctx._fileOpInFlight).toBe(false);
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(moveFile).not.toHaveBeenCalled();

        const control = makeCtx({ ...over, _folderLoadInFlight: false });
        await method.apply(control, args);
        expect(reached(control)).toBe(true);
    });

    // PR #95 round 2, issue 1: the key gate does not cover focus reaching a rating button behind a prompt, and entry
    // has reset the cursor with no render. Refused at the action, like a press during a load.
    it.each(QUIET)('%s also refuses behind a tournament prompt', async (name, args, reached, over = {}) => {
        const method = extract(name);
        const ctx = makeCtx({ ...over, _folderLoadInFlight: false, _tournamentPromptOpen: () => true });
        await method.apply(ctx, args);
        expect(reached(ctx)).toBe(false);
        expect(ctx._fileOpInFlight).toBe(false);
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    // BACKLOG 2026-11-03 "File actions are not refused during the save at quit": the file moved, and its label change
    // could miss the quit's save. Quiet: "Saving before closing" is on screen after 300 ms.
    describe('nor while the app saves before it closes', () => {
        const CLOSING = { _folderLoadInFlight: false, _closeSaveInFlight: true };

        it.each(QUIET)('%s refuses quietly and takes no flag', async (name, args, reached, over = {}) => {
            const ctx = makeCtx({ ...over, ...CLOSING });
            await extract(name).apply(ctx, args);
            expect(reached(ctx)).toBe(false);
            expect(ctx._fileOpInFlight).toBe(false);
            expect(ctx.showNotification).not.toHaveBeenCalled();
        });

        it('an undo refuses quietly, and keeps its entry', async () => {
            const entry = { fileName: 'c.jpg', originalPath: '/f/c.jpg', newPath: '/liked/c.jpg' };
            const ctx = makeCtx({ ...CLOSING, isCompareMode: false, moveHistory: [entry] });
            await extract('handleCancel').call(ctx);
            expect(ctx.moveHistory).toEqual([entry]);
            expect(ctx.signalUserActivity).not.toHaveBeenCalled(); // the first thing past the guards
            expect(ctx.showNotification).not.toHaveBeenCalled();
        });

        function tournamentCtx(over = {}) {
            const engine = {
                getCurrentPair: () => ({ left: 'L', right: 'R' }),
                peekUndoEntry: vi.fn(() => ({ kind: 'pick' })),
                undoUserAction: vi.fn(),
            };
            return makeCtx({
                ...CLOSING,
                isTournamentMode: true,
                _bothSidesLoaded: () => true,
                updateFolderInfo: vi.fn(),
                showTournamentPair: vi.fn(async () => {}),
                tournament: {
                    engine,
                    handlePairResult: vi.fn(async () => true),
                    handlePairDraw: vi.fn(async () => true),
                    _schedulePersist: vi.fn(),
                },
                ...over,
            });
        }

        it.each([
            ['handleTournamentPick', ['L', 'R'], (c) => c.tournament.handlePairResult],
            ['handleTournamentDraw', ['win'], (c) => c.tournament.handlePairDraw],
            ['handleTournamentUndo', [], (c) => c.tournament.engine.undoUserAction],
        ])('%s records nothing, and the pair stays', async (name, args, acts) => {
            const ctx = tournamentCtx();
            await extract(name).apply(ctx, args);
            expect(acts(ctx)).not.toHaveBeenCalled();
            expect(ctx.showTournamentPair).not.toHaveBeenCalled();
            expect(ctx.showNotification).not.toHaveBeenCalled();

            const control = tournamentCtx({ _closeSaveInFlight: false });
            await extract(name).apply(control, args);
            expect(acts(control)).toHaveBeenCalledOnce();
        });

        it("the summary's Apply moves nothing, and the summary stays", async () => {
            const els = {};
            const el = () => ({ style: {}, append: vi.fn(), replaceChildren: vi.fn() });
            globalThis.document = { getElementById: (id) => (els[id] ??= el()), createElement: el };
            try {
                const handleApply = vi.fn(async () => ({ success: false, error: 'control' }));
                const engine = {
                    getTierBreakdown: () => ({ 0: 1 }),
                    strategy: { options: { rounds: 1 } },
                    peekUndoKind: () => null,
                };
                const showTournamentSummaryModal = extract('showTournamentSummaryModal');
                const ctx = tournamentCtx({ tournament: { engine, handleApply }, showTournamentSummaryModal });
                ctx.showTournamentSummaryModal();
                await els.tournamentSummaryApply.onclick();
                expect(handleApply).not.toHaveBeenCalled();
                expect(els.tournamentSummaryModal.style.display).toBe('flex');
                expect(ctx.showNotification).not.toHaveBeenCalled();
                ctx._closeSaveInFlight = false;
                await els.tournamentSummaryApply.onclick();
                expect(handleApply).toHaveBeenCalledOnce();
            } finally {
                delete globalThis.document;
            }
        });

        // Everything a move reaches up to the first change on disk, which fails and so ends it.
        const MOVES = [
            ['moveCurrentFile', ['like'], { isCompareMode: false }],
            ['moveToSpecialFolder', [], { isCompareMode: false }],
            ['moveComparePair', ['left', 'like', 'dislike'], {}],
            ['dislikeSkippedFiles', [], { isCompareMode: false }],
        ];

        function moveCtx(over = {}) {
            const ctx = makeCtx({
                _folderLoadInFlight: false,
                _closeSaveInFlight: false,
                areFoldersConfigured: () => true,
                _refuseIfNeedsRegrant: () => false,
                customLikeFolder: '/liked',
                customDislikeFolder: '/disliked',
                likeOrSkip: { active: true, skippedIn: (list) => list.slice(0, 1) },
                featureCache: new Map(),
                getCombinedFeatures: () => null,
                showBulkDislikeConfirm: vi.fn(async () => true),
                showFolderCreationDialog: vi.fn(async () => true),
                updateFolderInfo: vi.fn(),
                updateNavigationInfo: vi.fn(),
                updateDislikeSkippedButton: vi.fn(),
                _updateResortChip: vi.fn(),
                _redrawAfterFailedMove: vi.fn(async () => {}),
                showError: vi.fn(),
                showMedia: vi.fn(async () => {}),
                ...over,
            });
            Object.defineProperty(ctx, 'compareLeftFile', { value: files[0] });
            ctx.compareRightFile = files[1];
            Object.assign(globalThis.window.electronAPI, {
                path: { basename: (p) => p.slice(p.lastIndexOf('/') + 1) },
                checkFolderExists: vi.fn(async () => false),
                createFolder: vi.fn(async () => ({ success: false, error: 'stop' })),
            });
            return ctx;
        }

        beforeEach(() => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            globalThis.LikeOrSkip = LikeOrSkip; // media-viewer.js imports it as a namespace
            moveFile.mockResolvedValue({ success: false, error: 'stop' });
        });
        afterEach(() => {
            vi.restoreAllMocks();
            delete globalThis.LikeOrSkip;
        });

        it.each(MOVES)('%s: Create answered after the close began does nothing', async (name, args, over) => {
            const { electronAPI } = globalThis.window;
            const control = moveCtx(over);
            await extract(name).apply(control, args);
            expect(electronAPI.createFolder).toHaveBeenCalled();

            const ctx = moveCtx(over);
            ctx.showFolderCreationDialog = vi.fn(async () => {
                ctx._closeSaveInFlight = true; // the window's X, with the dialog open
                return true;
            });
            await extract(name).apply(ctx, args);
            expect(ctx.showFolderCreationDialog).toHaveBeenCalledOnce();
            expect(electronAPI.createFolder).not.toHaveBeenCalled();
            expect(moveFile).not.toHaveBeenCalled();
            expect(ctx.mediaFiles).toEqual(files);
            expect(ctx._fileOpInFlight).toBe(false); // the quit waits for it
            expect(ctx.showError).not.toHaveBeenCalled();
        });

        it('dislikeSkippedFiles: its question answered after the close began does nothing', async () => {
            const ctx = moveCtx({ isCompareMode: false });
            ctx.showBulkDislikeConfirm = vi.fn(async () => {
                ctx._closeSaveInFlight = true;
                return true;
            });
            await extract('dislikeSkippedFiles').call(ctx);
            expect(globalThis.window.electronAPI.checkFolderExists).not.toHaveBeenCalled();
            expect(moveFile).not.toHaveBeenCalled();
            expect(ctx._fileOpInFlight).toBe(false);
        });

        // Q, then the window's X: the press came first, and the quit waits for it. Refusing here would lose a rating.
        it.each(MOVES)('%s: a press made before the close still moves its file', async (name, args, over) => {
            const ctx = moveCtx(over);
            globalThis.window.electronAPI.checkFolderExists = vi.fn(async () => {
                ctx._closeSaveInFlight = true;
                return true;
            });
            await extract(name).apply(ctx, args);
            expect(moveFile).toHaveBeenCalledOnce();
        });
    });

    it('nextMedia returns first thing: not even the empty-list branch runs', () => {
        const nextMedia = extract('nextMedia');
        const ctx = makeCtx({ mediaFiles: [], showMedia: vi.fn() });
        nextMedia.call(ctx);
        expect(ctx.showMedia).not.toHaveBeenCalled();
        const control = makeCtx({ mediaFiles: [], showMedia: vi.fn(), _folderLoadInFlight: false });
        nextMedia.call(control);
        expect(control.showMedia).toHaveBeenCalledOnce();
    });

    it('previousMedia returns before it acts', () => {
        const previousMedia = extract('previousMedia');
        const ctx = makeCtx();
        previousMedia.call(ctx);
        expect(ctx.signalUserActivity).not.toHaveBeenCalled();
    });

    it('an undo says why, ahead of "No moves to undo"', async () => {
        const ctx = makeCtx();
        await extract('handleCancel').call(ctx);
        expect(ctx.showNotification.mock.calls).toEqual([[LOADING, 'info']]);
        expect(moveFile).not.toHaveBeenCalled();

        const control = makeCtx({ _folderLoadInFlight: false });
        await extract('handleCancel').call(control);
        expect(control.showNotification.mock.calls).toEqual([['No moves to undo', 'error']]);
    });

    it('a tournament undo says why, and leaves the stack alone', async () => {
        const peekUndoEntry = vi.fn(() => null);
        const ctx = makeCtx({ isTournamentMode: true, tournament: { engine: { peekUndoEntry } } });
        await extract('handleTournamentUndo').call(ctx);
        expect(ctx.showNotification.mock.calls).toEqual([[LOADING, 'info']]);
        expect(peekUndoEntry).not.toHaveBeenCalled();
    });

    it("the load-error toast's Remove refuses", () => {
        const ctx = makeCtx();
        extract('_removeFailedFileByPath').call(ctx, files[0].path);
        expect(ctx.removeFailedFile).not.toHaveBeenCalled();
        expect(ctx.showNotification.mock.calls).toEqual([[LOADING, 'info']]);
    });

    it('a mode switch refuses', async () => {
        const ctx = makeCtx();
        await extract('switchMode').call(ctx, 'tournament');
        expect(ctx.showNotification.mock.calls).toEqual([[LOADING, 'info']]);
    });
});

describe('member 1: an undo puts a file back where it came from', () => {
    const moveBack = () => extract('_moveBackFromHistory');
    const body = (name) => extract(name).toString();

    afterEach(() => {
        delete globalThis.window;
    });

    function api(result) {
        const moveFile = vi.fn(async () => result);
        globalThis.window = {
            electronAPI: {
                moveFile,
                path: {
                    dirname: (p) => p.slice(0, p.lastIndexOf('/')),
                    basename: (p) => p.slice(p.lastIndexOf('/') + 1),
                },
            },
        };
        return moveFile;
    }

    const _followRestoredFile = extract('_followRestoredFile');
    const ctx = () => ({ baseFolderPath: '/another', moveHistory: [], _followRestoredFile });

    it('targets the folder the file came from, whatever folder is open', async () => {
        const moveFile = api({ success: true, targetPath: '/from/a.jpg' });
        const entry = { fileName: 'a.jpg', originalPath: '/from/a.jpg', newPath: '/liked/a.jpg' };
        await moveBack().call(ctx(), entry);
        expect(moveFile.mock.calls).toEqual([
            [{ sourcePath: '/liked/a.jpg', targetFolder: '/from', fileName: 'a.jpg' }],
        ]);
    });

    it('follows a suffixed landing, and throws on a failure with the entry as it was', async () => {
        api({ success: true, targetPath: '/from/a (1).jpg' });
        const entry = { fileName: 'a.jpg', originalPath: '/from/a.jpg', newPath: '/liked/a.jpg' };
        await moveBack().call(ctx(), entry);
        expect(entry).toMatchObject({ fileName: 'a (1).jpg', originalPath: '/from/a (1).jpg' });

        api({ success: false, error: 'EBUSY' });
        const failing = { fileName: 'b.jpg', originalPath: '/from/b.jpg', newPath: '/liked/b.jpg' };
        await expect(moveBack().call(ctx(), failing)).rejects.toThrow('EBUSY');
        expect(failing.originalPath).toBe('/from/b.jpg');
    });

    // A convention would not hold: this fails on any new undo site that targets the open folder.
    it('no method moves a file back into the open folder', () => {
        expect(source).not.toContain('targetFolder: this.baseFolderPath');
    });

    it('every undo branch goes through the helper; the tournament keeps its own move', () => {
        const calls = (name) => body(name).split('this._moveBackFromHistory(').length - 1;
        expect(calls('handleCancel')).toBe(3); // compare special, the pair (one call in a loop over its two), one file
        expect(calls('_undoSkipBatch')).toBe(1);
        expect(body('handleTournamentUndo')).toContain(
            'targetFolder: window.electronAPI.path.dirname(move.originalPath)'
        );
    });
});

describe('member 3: an undo gives a file back what its removal destroyed', () => {
    const captureUndoFields = extract('_captureUndoFields');
    const restore = extract('restoreFeatureCachesFromHistory');
    const file = { name: 'a.jpg', path: '/f/a.jpg' };

    function captureCtx(over = {}) {
        return {
            moduleHost: stubModuleHost(),
            _bulkPairKeysReferencing: () => [],
            predictionScores: new Map(),
            bulkRated: new Map(),
            ...over,
        };
    }

    function restoreCtx() {
        return {
            moduleHost: stubModuleHost(),
            bulkRatedPairs: new Set(),
            predictionScores: new Map(),
            bulkRated: new Map(),
            saveBulkRatedFile: vi.fn(async () => {}),
        };
    }

    // The perceptual hash is the similarity module's since v2 P1b: it rides the entry as that module's stash (D5).
    it('captures all four fields', () => {
        const ctx = captureCtx({
            _bulkPairKeysReferencing: () => ['a.jpg|b.jpg'],
            predictionScores: new Map([[file.path, 0.9]]),
            bulkRated: new Map([[file.name, 'good']]),
        });
        ctx.moduleHost.collectStashes = vi.fn((p) => (p === file.path ? { similarity: '0101' } : {}));
        expect(captureUndoFields.call(ctx, file)).toEqual({
            prunedPairKeys: ['a.jpg|b.jpg'],
            score: 0.9,
            bulkBucket: 'good',
            moduleStashes: { similarity: '0101' },
        });
    });

    it('omits what the file does not have, and keeps a score of 0', () => {
        expect(Object.keys(captureUndoFields.call(captureCtx(), file))).toEqual([]);
        const ctx = captureCtx({ predictionScores: new Map([[file.path, 0]]) });
        expect(captureUndoFields.call(ctx, file)).toEqual({ score: 0 });
    });

    it('every move site captures through the one helper, before the removal', () => {
        const count = (text, needle) => text.split(needle).length - 1;
        expect(count(source, '...this._captureUndoFields(')).toBe(5);
        for (const [method, sites] of [
            ['moveCurrentFile', 1],
            ['moveToSpecialFolder', 1],
            ['moveComparePair', 2],
            ['dislikeSkippedFiles', 1],
        ]) {
            expect(count(extract(method).toString(), '...this._captureUndoFields('), method).toBe(sites);
        }
    });

    // PR #95 review 19: a one-word slip here gives the right-hand file the left one's label, and labels feed training.
    it("a pair move captures each file's own fields", () => {
        const body = extract('moveComparePair').toString();
        expect(body).toMatch(/const primaryEntry = \{[^}]*\.\.\.this\._captureUndoFields\(primaryFile\),\s*\};/);
        expect(body).toMatch(/const secondaryEntry = \{[^}]*\.\.\.this\._captureUndoFields\(secondaryFile\),\s*\};/);
    });

    it('restores the label and the score, and saves the label', () => {
        const ctx = restoreCtx();
        restore.call(ctx, { fileName: 'a.jpg', originalPath: '/f/a.jpg', score: 0.9, bulkBucket: 'bad' });
        expect(ctx.bulkRated.get('a.jpg')).toBe('bad');
        expect(ctx.predictionScores.get('/f/a.jpg')).toBe(0.9);
        expect(ctx.saveBulkRatedFile).toHaveBeenCalledOnce();
    });

    it('a batch undo defers the save, and makes its own once', () => {
        const ctx = restoreCtx();
        restore.call(ctx, { fileName: 'a.jpg', originalPath: '/f/a.jpg', bulkBucket: 'bad' }, { deferBulkSave: true });
        expect(ctx.bulkRated.get('a.jpg')).toBe('bad');
        expect(ctx.saveBulkRatedFile).not.toHaveBeenCalled();
    });

    it('restores a score of 0, and saves nothing for a file with no label', () => {
        const ctx = restoreCtx();
        restore.call(ctx, { fileName: 'a.jpg', originalPath: '/f/a.jpg', score: 0 });
        expect(ctx.predictionScores.get('/f/a.jpg')).toBe(0);
        expect(ctx.bulkRated.size).toBe(0);
        expect(ctx.saveBulkRatedFile).not.toHaveBeenCalled();
    });

    it('a file with no features still gets both back, under the name it came back to', () => {
        const ctx = restoreCtx();
        // What _followRestoredFile leaves when the name was taken: the entry already points at the suffixed file.
        restore.call(ctx, {
            fileName: 'a (1).jpg',
            originalPath: '/f/a (1).jpg',
            mlFeatures: null,
            score: 0.4,
            bulkBucket: 'good',
        });
        expect([...ctx.bulkRated]).toEqual([['a (1).jpg', 'good']]);
        expect([...ctx.predictionScores]).toEqual([['/f/a (1).jpg', 0.4]]);
    });
});

describe('member 5: Continue reads the list when it is pressed', () => {
    const showContinue = extract('showTournamentContinuePrompt');
    const state = { createdAt: 0, gamesPlayed: 0, files: ['/f/a', '/f/b'], options: { rounds: 3 } };
    let els;

    function makeCtx(over = {}) {
        return {
            mediaFiles: [{ path: '/f/a' }, { path: '/f/b' }],
            sorting: new SortState(), // no sort runs (core/sorting.js)
            isPredictionSorting: false,
            restoreOriginalOrderForTournament: vi.fn(),
            _refuseIfFileOpInFlight: vi.fn(() => false),
            _refuseIfFolderLoadInFlight: vi.fn(() => false),
            _enterResumedTournamentUI: vi.fn(async () => {}),
            showNotification: vi.fn(),
            tournament: {
                validateStateFile: () => ({ valid: true, removed: [], added: [] }),
                handleResumeReconciled: vi.fn(async () => ({ ok: true, removedCount: 0 })),
            },
            ...over,
        };
    }

    beforeEach(() => {
        els = {};
        const el = () => ({ style: {}, textContent: '', append: vi.fn(), replaceChildren: vi.fn() });
        globalThis.document = { getElementById: (id) => (els[id] ??= el()), createElement: el };
    });
    afterEach(() => {
        delete globalThis.document;
    });

    it('a file that came back behind the prompt is in the list it reconciles against', async () => {
        const ctx = makeCtx();
        showContinue.call(ctx, state, ['/f/a']); // the list when the prompt opened: /f/b was in the like folder
        await els.tournamentResumeAccept.onclick();
        expect(ctx.tournament.handleResumeReconciled).toHaveBeenCalledWith(state, ['/f/a', '/f/b']);
    });

    it('reads the list after the folder order is restored', async () => {
        const ctx = makeCtx();
        ctx.restoreOriginalOrderForTournament = vi.fn(() => {
            ctx.mediaFiles = [{ path: '/f/b' }, { path: '/f/a' }];
        });
        showContinue.call(ctx, state, ['/f/a']);
        await els.tournamentResumeAccept.onclick();
        expect(ctx.tournament.handleResumeReconciled).toHaveBeenCalledWith(state, ['/f/b', '/f/a']);
    });

    it.each(['_refuseIfFileOpInFlight', '_refuseIfFolderLoadInFlight'])(
        '%s refuses Continue: nothing resumes and the prompt stays',
        async (guard) => {
            const ctx = makeCtx({ [guard]: vi.fn(() => true) });
            showContinue.call(ctx, state, ['/f/a']);
            els.tournamentResumeModal.style.display = 'flex';
            await els.tournamentResumeAccept.onclick();
            expect(ctx.restoreOriginalOrderForTournament).not.toHaveBeenCalled();
            expect(ctx.tournament.handleResumeReconciled).not.toHaveBeenCalled();
            expect(els.tournamentResumeModal.style.display).toBe('flex');
        }
    );
});

describe('the tournament prompts (PR #95 review 3, 7)', () => {
    const IDS = ['tournamentConfigModal', 'tournamentResumeModal', 'tournamentSummaryModal'];
    let els;

    beforeEach(() => {
        els = Object.fromEntries(IDS.map((id) => [id, { style: { display: 'none' } }]));
        globalThis.document = { getElementById: (id) => els[id] ?? null };
    });
    afterEach(() => {
        delete globalThis.document;
    });

    it.each(IDS)('%s open: a key must not dispatch behind it', (id) => {
        const open = extract('_tournamentPromptOpen');
        expect(open.call({})).toBe(false);
        els[id].style.display = 'flex';
        expect(open.call({})).toBe(true);
    });

    it('the keydown handler checks first, with only Escape and F1 let past', () => {
        const gate = source.indexOf(
            "if (this._tournamentPromptOpen() && e.key !== 'Escape' && e.key !== 'F1') return;"
        );
        expect(gate).toBeGreaterThan(-1);
        const handler = source.lastIndexOf("document.addEventListener('keydown', (e) => {", gate);
        expect(gate - handler).toBeLessThan(300); // the handler's first statement, comment aside
        expect(source.indexOf('if (this.mediaFiles.length === 0) {', handler)).toBeGreaterThan(gate);
    });

    it('a folder load closes every prompt, after its refusals', () => {
        const close = extract('_closeTournamentPrompts');
        for (const id of IDS) els[id].style.display = 'flex';
        close.call({});
        for (const id of IDS) expect(els[id].style.display).toBe('none');

        const load = extract('loadFolder').toString();
        const refusal = load.indexOf('this._refuseIfFolderLoadInFlight()');
        const closing = load.indexOf('this._closeTournamentPrompts()');
        expect(refusal).toBeGreaterThan(-1);
        expect(closing).toBeGreaterThan(refusal);
        expect(closing).toBeLessThan(load.indexOf('await '));
    });

    // Round 2, issue 5: from a mode or folder switch the app stays open, and the picks since the last write are gone.
    it('Save & leave says so on screen when its write failed', async () => {
        const accept = { style: {}, textContent: '' };
        const el = () => ({ style: {}, textContent: '', append: vi.fn(), replaceChildren: vi.fn() });
        els.tournamentResumeAccept = accept;
        for (const id of ['tournamentResumeTitle', 'tournamentResumeBody', 'tournamentResumeDiscard']) els[id] = el();
        globalThis.document.createElement = el;
        const after = vi.fn();
        for (const failed of [true, false]) {
            const ctx = {
                _refuseIfFileOpInFlight: () => false,
                showNotification: vi.fn(),
                tournament: {
                    lastWriteFailed: failed,
                    flush: vi.fn(async () => {}),
                    engine: { getProgress: () => ({ gamesPlayed: 0, gamesTotal: 1 }) },
                },
            };
            extract('showTournamentLeavePrompt').call(ctx, after);
            await accept.onclick();
            expect(ctx.showNotification.mock.calls.length, String(failed)).toBe(failed ? 1 : 0);
            if (failed) {
                expect(ctx.showNotification.mock.calls[0][1]).toBe('warning');
                expect(ctx.showNotification.mock.calls[0][2]).toEqual({ sticky: true });
            }
        }
        expect(after).toHaveBeenCalledTimes(2); // it still leaves
    });

    // The manager warns of a failed write too; Save & leave's own message says more, and stays.
    it("Save & leave whose write failed leaves one message on screen, the prompt's own", async () => {
        const el = () => ({ style: {}, textContent: '', append: vi.fn(), replaceChildren: vi.fn() });
        const accept = el();
        els.tournamentResumeAccept = accept;
        for (const id of ['tournamentResumeTitle', 'tournamentResumeBody', 'tournamentResumeDiscard']) els[id] = el();
        globalThis.document.createElement = el;
        const write = vi.fn(async () => ({ success: true }));
        globalThis.window = { electronAPI: { writeTournamentState: write, path: { basename: () => 'f' } } };
        try {
            let onScreen = [];
            const ctx = {
                mediaFiles: ['/f/a', '/f/b', '/f/c', '/f/d'].map((p) => ({ path: p })),
                baseFolderPath: '/f',
                showNotification: vi.fn((text) => {
                    onScreen.push(text);
                    return { remove: () => (onScreen = onScreen.filter((t) => t !== text)) };
                }),
                _refuseIfFileOpInFlight: () => false,
            };
            ctx.tournament = new TournamentManager(ctx);
            await ctx.tournament.handleStartClick('/f', 3);
            write.mockResolvedValue({ success: false, error: 'EBUSY' });
            extract('showTournamentLeavePrompt').call(ctx, vi.fn());
            await accept.onclick();
            expect(onScreen).toEqual(['⚠️ The tournament could not be saved: picks since its last save are lost']);
        } finally {
            delete globalThis.window;
        }
    });

    it('the leave prompt marks a choice as soon as it is made, and clears it with the prompt', () => {
        const body = extract('showTournamentLeavePrompt').toString();
        expect(body.split('this._leaveChoiceMade = true;').length - 1).toBe(2); // Save & leave, Discard
        expect(body).toContain('this._leaveChoiceMade = false;');
    });

    // PR #100 review round 2 #1: Escape behind the leave prompt ran switchMode('single'), which opened the same prompt
    // again with a mode switch as its continuation. Restart's, a folder switch's or a close's continuation was replaced,
    // and Save & leave then only left the mode.
    it('the leave prompt offers its Cancel while open, and Escape takes it before any switchMode', () => {
        const el = () => ({ style: {}, textContent: '', append: vi.fn(), replaceChildren: vi.fn() });
        for (const id of [
            'tournamentResumeTitle',
            'tournamentResumeBody',
            'tournamentResumeAccept',
            'tournamentResumeDiscard',
            'tournamentResumeCancel',
        ]) {
            els[id] = el();
        }
        globalThis.document.createElement = el;
        const ctx = { tournament: { engine: { getProgress: () => ({ gamesPlayed: 0, gamesTotal: 1 }) } } };
        extract('showTournamentLeavePrompt').call(ctx, vi.fn());
        expect(els.tournamentResumeModal.style.display).toBe('flex');
        expect(typeof ctx._cancelLeavePrompt).toBe('function');
        ctx._cancelLeavePrompt();
        expect(els.tournamentResumeModal.style.display).toBe('none');
        expect(els.tournamentResumeCancel.onclick).toBeNull();
        expect(ctx._cancelLeavePrompt).toBeNull();

        const escape = source.indexOf("if (e.key === 'Escape') {\n                e.preventDefault();");
        expect(escape).toBeGreaterThan(-1);
        const cancel = source.indexOf('if (this._escapeLeavePrompt()) return;', escape);
        const modeSwitch = source.indexOf("this.switchMode('single');", escape);
        expect(cancel).toBeGreaterThan(escape);
        expect(cancel).toBeLessThan(modeSwitch);
    });

    // A real leave prompt, its DOM stubbed, for the round-3 cases below.
    function openLeavePrompt(ctx) {
        const el = () => ({ style: {}, textContent: '', append: vi.fn(), replaceChildren: vi.fn() });
        for (const id of [
            'tournamentResumeTitle',
            'tournamentResumeBody',
            'tournamentResumeAccept',
            'tournamentResumeDiscard',
            'tournamentResumeCancel',
        ]) {
            els[id] = el();
        }
        globalThis.document.createElement = el;
        ctx.tournament = { engine: { getProgress: () => ({ gamesPlayed: 0, gamesTotal: 1 }) } };
        extract('showTournamentLeavePrompt').call(ctx, vi.fn());
    }

    // PR #100 review round 3 #1: nothing pinned "Escape does nothing while a choice's write runs". Without it, Escape
    // during Save & leave's write hid the prompt while the leave went on, and a close then lost its own prompt.
    it("Escape is the open prompt's Cancel, and does nothing while a choice runs", () => {
        const escapeLeavePrompt = extract('_escapeLeavePrompt');
        expect(escapeLeavePrompt.call({})).toBe(false); // no prompt: not Escape's business here

        const choosing = {};
        openLeavePrompt(choosing);
        choosing._leaveChoiceMade = true; // Save & leave or Discard pressed, its write running
        expect(escapeLeavePrompt.call(choosing)).toBe(true);
        expect(els.tournamentResumeModal.style.display).toBe('flex');
        expect(typeof choosing._cancelLeavePrompt).toBe('function');

        const open = {};
        openLeavePrompt(open);
        expect(escapeLeavePrompt.call(open)).toBe(true);
        expect(els.tournamentResumeModal.style.display).toBe('none');
        expect(open._cancelLeavePrompt).toBeNull();
    });

    // Round 3, held back: hidden by style alone, the prompt left its Cancel set, and a later Escape would run that
    // stale cleanup on the shared modal (under the resume prompt, say).
    it('closing every prompt cancels an open leave prompt, so no stale Cancel outlives it', () => {
        const ctx = {};
        openLeavePrompt(ctx);
        extract('_closeTournamentPrompts').call(ctx);
        expect(els.tournamentResumeModal.style.display).toBe('none');
        expect(ctx._cancelLeavePrompt).toBeNull();
    });

    // Round 3, held back: F1 stacks above the prompt. The window's X with F1 open drew the prompt under it.
    it('the leave prompt closes F1 when it opens', () => {
        els.helpOverlay = { classList: { contains: (c) => c === 'show' } };
        const ctx = { toggleHelp: vi.fn() };
        openLeavePrompt(ctx);
        expect(ctx.toggleHelp).toHaveBeenCalledOnce();
    });

    // Round 3, held back: with a folder open, Escape never closed F1, and in a tournament it paused behind it. Escape
    // now closes F1 first, in one check after the prompt gate and before either branch.
    it('Escape closes F1 first, before the empty-state and main branches', () => {
        const gate = source.indexOf(
            "if (this._tournamentPromptOpen() && e.key !== 'Escape' && e.key !== 'F1') return;"
        );
        const help = source.indexOf(
            "if (e.key === 'Escape' && document.getElementById('helpOverlay')?.classList.contains('show')) {",
            gate
        );
        expect(help).toBeGreaterThan(gate);
        expect(help).toBeLessThan(source.indexOf('if (this.mediaFiles.length === 0) {', gate));
    });
});

describe('member 6: _saveThenAllowClose', () => {
    const saveThenAllowClose = extract('_saveThenAllowClose');
    const settleSavesForClose = extract('_settleSavesForClose');
    let allowAppClose, logPerf, logError;

    function makeCtx(over = {}) {
        const ctx = {
            _fileOpInFlight: false,
            cancelBackgroundExtraction: vi.fn(),
            _bulkRatedSaver: { whenIdle: vi.fn(async () => {}) },
            featureCacheStore: { flush: vi.fn(async () => {}) },
            tournament: { flushPending: vi.fn(async () => {}) },
            moduleHost: { endVisit: vi.fn(), deactivateAll: vi.fn(async () => {}) }, // v2 P1a: no modules
            sorting: { abort: vi.fn() }, // the one sort run (core/sorting.js)
            showNotification: vi.fn(),
            ...over,
        };
        ctx._settleSavesForClose = settleSavesForClose.bind(ctx);
        return ctx;
    }

    const NOTE = 'Saving before closing — close again to quit now';

    beforeEach(() => {
        vi.useFakeTimers();
        allowAppClose = vi.fn();
        logPerf = vi.fn();
        logError = vi.fn();
        globalThis.window = { electronAPI: { allowAppClose, logPerf, logError } };
    });
    afterEach(() => {
        vi.useRealTimers();
        delete globalThis.window;
    });

    it('with nothing owed it closes without a note, and the timers it armed cannot fire later', async () => {
        const ctx = makeCtx();
        await saveThenAllowClose.call(ctx);
        expect(allowAppClose).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(allowAppClose).toHaveBeenCalledTimes(1);
    });

    it('settles all three saves before it closes, the extraction stopped first', async () => {
        const order = [];
        let finishFeatures;
        const ctx = makeCtx({
            cancelBackgroundExtraction: vi.fn(() => order.push('cancel')),
            _bulkRatedSaver: {
                whenIdle: vi.fn(async (...args) => {
                    order.push(`bulk(${args.length})`); // no folder: a queued save of a folder left behind counts
                }),
            },
            featureCacheStore: {
                flush: vi.fn(() => {
                    order.push('features');
                    return new Promise((resolve) => (finishFeatures = resolve));
                }),
            },
            tournament: { flushPending: vi.fn(async () => order.push('tournament')) },
        });
        const closing = saveThenAllowClose.call(ctx);
        await vi.advanceTimersByTimeAsync(0);
        expect(order).toEqual(['cancel', 'bulk(0)', 'features', 'tournament']);
        expect(allowAppClose).not.toHaveBeenCalled();
        finishFeatures();
        await closing;
        expect(allowAppClose).toHaveBeenCalledTimes(1);
    });

    // Round 2, issue 3: a close let through during the leave prompt's write, then that prompt's own continuation.
    it('a second run while one is waiting does nothing: one wait, one close', async () => {
        let finish;
        const ctx = makeCtx({
            featureCacheStore: { flush: vi.fn(() => new Promise((resolve) => (finish = resolve))) },
        });
        const first = saveThenAllowClose.call(ctx);
        await vi.advanceTimersByTimeAsync(0);
        await saveThenAllowClose.call(ctx);
        expect(ctx.featureCacheStore.flush).toHaveBeenCalledTimes(1);
        expect(allowAppClose).not.toHaveBeenCalled();
        finish();
        await first;
        expect(allowAppClose).toHaveBeenCalledTimes(1);
        expect(ctx._closeSaveInFlight).toBe(true); // held until the window is gone: no save would follow a late press
    });

    it('holds the flag a second close looks at from the first moment', () => {
        const ctx = makeCtx({ featureCacheStore: { flush: () => new Promise(() => {}) } });
        saveThenAllowClose.call(ctx);
        expect(ctx._closeSaveInFlight).toBe(true);
    });

    it('a slow save shows the sticky note at 300 ms, not before', async () => {
        const ctx = makeCtx({ featureCacheStore: { flush: () => new Promise(() => {}) } });
        saveThenAllowClose.call(ctx);
        await vi.advanceTimersByTimeAsync(299);
        expect(ctx.showNotification).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(ctx.showNotification.mock.calls).toEqual([[NOTE, 'info', { sticky: true }]]);
        expect(ctx._closeSaveNoteShown).toBe(true); // what lets a second close through
    });

    it('a save that never settles closes at the 15 s cap, and the perf log says so', async () => {
        const ctx = makeCtx({ featureCacheStore: { flush: () => new Promise(() => {}) } });
        const closing = saveThenAllowClose.call(ctx);
        await vi.advanceTimersByTimeAsync(14_999);
        expect(allowAppClose).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await closing;
        expect(allowAppClose).toHaveBeenCalledTimes(1);
        expect(logPerf.mock.calls).toEqual([['Quit save: 15000ms, capped']]);
        expect(vi.getTimerCount()).toBe(0);
    });

    // "settled", not "saved": a failed write settles too, and it reaches the session log on its own (PR #95 review 6).
    it('a finished wait logs as settled', async () => {
        await saveThenAllowClose.call(makeCtx());
        expect(logPerf).toHaveBeenCalledTimes(1);
        expect(logPerf.mock.calls[0][0]).toMatch(/^Quit save: \d+ms, settled$/);
    });

    it('a flush that rejects does not end the wait for the others', async () => {
        let finishBulk;
        const ctx = makeCtx({
            _bulkRatedSaver: { whenIdle: vi.fn(() => new Promise((resolve) => (finishBulk = resolve))) },
            featureCacheStore: {
                flush: vi.fn(async () => {
                    throw new Error('disk');
                }),
            },
        });
        const closing = saveThenAllowClose.call(ctx);
        await vi.advanceTimersByTimeAsync(0);
        expect(allowAppClose).not.toHaveBeenCalled();
        finishBulk();
        await closing;
        expect(allowAppClose).toHaveBeenCalledTimes(1);
    });

    // PR #95 review 11: a running sort kept collecting vectors behind the flush.
    it('stops a running sort as well as the extraction', async () => {
        const abort = vi.fn();
        await saveThenAllowClose.call(makeCtx({ sorting: { abort } }));
        expect(abort).toHaveBeenCalledOnce();
    });

    it("the extraction's tail does not start a second full save behind the quit's", () => {
        const body = extract('startBackgroundFeatureExtraction').toString();
        const gate = body.indexOf('if (this._closeSaveInFlight)');
        expect(gate).toBeGreaterThan(-1);
        expect(gate).toBeLessThan(body.indexOf('this.featureCacheStore.finishExtractionRun('));
    });

    it('a rejecting flush does not stop the other saves or the close', async () => {
        const ctx = makeCtx({
            featureCacheStore: {
                flush: vi.fn(async () => {
                    throw new Error('disk');
                }),
            },
        });
        await saveThenAllowClose.call(ctx);
        expect(ctx.tournament.flushPending).toHaveBeenCalledTimes(1);
        expect(allowAppClose).toHaveBeenCalledTimes(1);
    });

    it('a flush or a cancel that throws synchronously still closes, and is logged', async () => {
        for (const over of [
            {
                cancelBackgroundExtraction: () => {
                    throw new Error('dom gone');
                },
            },
            {
                featureCacheStore: {
                    flush: () => {
                        throw new Error('sync');
                    },
                },
            },
        ]) {
            allowAppClose.mockClear();
            logError.mockClear();
            await saveThenAllowClose.call(makeCtx(over));
            expect(allowAppClose).toHaveBeenCalledTimes(1);
            expect(logError).toHaveBeenCalledTimes(1);
        }
    });

    it('a logPerf that throws still closes', async () => {
        logPerf.mockImplementation(() => {
            throw new Error('ipc');
        });
        await saveThenAllowClose.call(makeCtx());
        expect(allowAppClose).toHaveBeenCalledTimes(1);
    });

    it('waits for a file action to finish before it reads what is owed', async () => {
        const ctx = makeCtx({ _fileOpInFlight: true });
        const closing = saveThenAllowClose.call(ctx);
        await vi.advanceTimersByTimeAsync(100);
        expect(ctx._bulkRatedSaver.whenIdle).not.toHaveBeenCalled();
        ctx._fileOpInFlight = false;
        await vi.advanceTimersByTimeAsync(25);
        expect(ctx._bulkRatedSaver.whenIdle).toHaveBeenCalledTimes(1);
        await closing;
    });

    it('stops waiting on a stuck file action after 2 s', async () => {
        const ctx = makeCtx({ _fileOpInFlight: true });
        const closing = saveThenAllowClose.call(ctx);
        await vi.advanceTimersByTimeAsync(1_950);
        expect(ctx._bulkRatedSaver.whenIdle).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(75);
        expect(ctx._bulkRatedSaver.whenIdle).toHaveBeenCalledTimes(1);
        await closing;
        expect(allowAppClose).toHaveBeenCalledTimes(1);
    });

    describe('while Apply moves the files', () => {
        function applying() {
            let finish;
            const _applying = new Promise((resolve) => (finish = resolve));
            return { ctx: makeCtx({ _fileOpInFlight: true, _applying }), finish };
        }

        it('saves the rest after 2 s, and closes only when Apply has ended', async () => {
            const { ctx, finish } = applying();
            const closing = saveThenAllowClose.call(ctx);
            await vi.advanceTimersByTimeAsync(10_000);
            expect(ctx._bulkRatedSaver.whenIdle).toHaveBeenCalledOnce();
            expect(ctx.featureCacheStore.flush).toHaveBeenCalledOnce();
            expect(allowAppClose).not.toHaveBeenCalled();
            finish();
            await closing;
            expect(allowAppClose).toHaveBeenCalledOnce();
        });

        it('closes at the cap all the same: the saved tournament holds every pick', async () => {
            const { ctx } = applying();
            const closing = saveThenAllowClose.call(ctx);
            await vi.advanceTimersByTimeAsync(15_000);
            await closing;
            expect(allowAppClose).toHaveBeenCalledOnce();
        });
    });
});

// v2 P1a (plan C8, Review Focus 4): Restart is a close with a relaunch. It runs the same close flow (the leave prompt,
// the saves, the modules' visit end and deactivation) and only then asks main to relaunch, so a Cancel never leaves
// one armed, and a plain close during a restart's save closes without one.
describe('v2 P1a: restart through the close flow', () => {
    const handleAppCloseRequest = extract('handleAppCloseRequest');
    const saveThenAllowClose = extract('_saveThenAllowClose');
    const settleSavesForClose = extract('_settleSavesForClose');
    let allowAppClose, restartApp, logPerf, logError;

    const unfinished = () => ({ engine: { isComplete: () => false }, flushPending: vi.fn(async () => {}) });

    function makeCtx(over = {}) {
        const ctx = {
            _fileOpInFlight: false,
            isTournamentMode: false,
            tournament: { engine: null, flushPending: vi.fn(async () => {}) },
            cancelBackgroundExtraction: vi.fn(),
            _bulkRatedSaver: { whenIdle: vi.fn(async () => {}) },
            featureCacheStore: { flush: vi.fn(async () => {}) },
            moduleHost: { endVisit: vi.fn(), deactivateAll: vi.fn(async () => {}) },
            showNotification: vi.fn(),
            showTournamentLeavePrompt: vi.fn(),
            ...over,
        };
        ctx._settleSavesForClose = settleSavesForClose.bind(ctx);
        ctx._saveThenAllowClose = saveThenAllowClose.bind(ctx);
        ctx.handleAppCloseRequest = handleAppCloseRequest.bind(ctx);
        return ctx;
    }

    beforeEach(() => {
        vi.useFakeTimers();
        allowAppClose = vi.fn();
        restartApp = vi.fn();
        logPerf = vi.fn();
        logError = vi.fn();
        globalThis.window = { electronAPI: { allowAppClose, restartApp, logPerf, logError } };
        globalThis.document = { getElementById: () => null };
    });
    afterEach(() => {
        vi.useRealTimers();
        delete globalThis.window;
        delete globalThis.document;
    });

    it('with no tournament, saves and then asks main to restart, never to close', async () => {
        const ctx = makeCtx();
        ctx.handleAppCloseRequest({ restart: true });
        await vi.advanceTimersByTimeAsync(0);
        expect(ctx.featureCacheStore.flush).toHaveBeenCalledOnce();
        expect(restartApp).toHaveBeenCalledOnce();
        expect(allowAppClose).not.toHaveBeenCalled();
    });

    it('a plain close still asks main to close', async () => {
        const ctx = makeCtx();
        ctx.handleAppCloseRequest();
        await vi.advanceTimersByTimeAsync(0);
        expect(allowAppClose).toHaveBeenCalledOnce();
        expect(restartApp).not.toHaveBeenCalled();
    });

    it('with an unfinished tournament, opens the leave prompt, and its continuation restarts', async () => {
        const ctx = makeCtx({ isTournamentMode: true, tournament: unfinished() });
        ctx.handleAppCloseRequest({ restart: true });
        expect(ctx.showTournamentLeavePrompt).toHaveBeenCalledOnce();
        expect(restartApp).not.toHaveBeenCalled();
        ctx.showTournamentLeavePrompt.mock.calls[0][0]();
        await vi.advanceTimersByTimeAsync(0);
        expect(restartApp).toHaveBeenCalledOnce();
        expect(allowAppClose).not.toHaveBeenCalled();
    });

    it("the prompt's Cancel arms nothing: a later plain close closes, and never restarts", async () => {
        const ctx = makeCtx({ isTournamentMode: true, tournament: unfinished() });
        ctx.handleAppCloseRequest({ restart: true });
        // Cancel: the prompt closes and its continuation is never called.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(restartApp).not.toHaveBeenCalled();
        expect(allowAppClose).not.toHaveBeenCalled();
        ctx.isTournamentMode = false;
        ctx.handleAppCloseRequest();
        await vi.advanceTimersByTimeAsync(0);
        expect(allowAppClose).toHaveBeenCalledOnce();
        expect(restartApp).not.toHaveBeenCalled();
    });

    it("a close once the save note shows closes at once, and the restart's save then closes, never restarts", async () => {
        let finish;
        const ctx = makeCtx({
            featureCacheStore: { flush: vi.fn(() => new Promise((resolve) => (finish = resolve))) },
        });
        ctx.handleAppCloseRequest({ restart: true });
        await vi.advanceTimersByTimeAsync(300); // the note shows
        expect(ctx._closeSaveNoteShown).toBe(true);
        ctx.handleAppCloseRequest(); // the main window's close, from main
        expect(allowAppClose).toHaveBeenCalledOnce();
        finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(restartApp).not.toHaveBeenCalled();
    });

    // PR #100 review #10: before the note, a close was dropped as a double click and the relaunch stayed armed.
    it("a close before the save note shows turns the relaunch off; the restart's save then closes, not earlier", async () => {
        let finish;
        const ctx = makeCtx({
            featureCacheStore: { flush: vi.fn(() => new Promise((resolve) => (finish = resolve))) },
        });
        ctx.handleAppCloseRequest({ restart: true });
        await vi.advanceTimersByTimeAsync(20);
        expect(ctx._closeSaveNoteShown).toBeFalsy();
        ctx.handleAppCloseRequest(); // the main window's close, from main
        expect(allowAppClose).not.toHaveBeenCalled(); // no early close: that would drop a queued save
        finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(allowAppClose).toHaveBeenCalledOnce();
        expect(restartApp).not.toHaveBeenCalled();
    });

    // PR #100 review #5: Restart is pressed in F1, which stacks above the leave prompt and the save note.
    it('Restart now closes F1 first, then runs the close flow with a relaunch', () => {
        const requestRestart = extract('_requestRestart');
        const overlay = { classList: { contains: (c) => c === 'show' } };
        globalThis.document = { getElementById: (id) => (id === 'helpOverlay' ? overlay : null) };
        const ctx = { toggleHelp: vi.fn(), handleAppCloseRequest: vi.fn() };
        requestRestart.call(ctx);
        expect(ctx.toggleHelp).toHaveBeenCalledOnce();
        expect(ctx.handleAppCloseRequest).toHaveBeenCalledWith({ restart: true });
        expect(ctx.toggleHelp.mock.invocationCallOrder[0]).toBeLessThan(
            ctx.handleAppCloseRequest.mock.invocationCallOrder[0]
        );
        overlay.classList.contains = () => false; // F1 already closed: nothing to toggle
        requestRestart.call(ctx);
        expect(ctx.toggleHelp).toHaveBeenCalledOnce();
    });

    it('a restart pressed during a close save is ignored, and the close still closes', async () => {
        let finish;
        const ctx = makeCtx({
            featureCacheStore: { flush: vi.fn(() => new Promise((resolve) => (finish = resolve))) },
        });
        ctx.handleAppCloseRequest();
        await vi.advanceTimersByTimeAsync(300);
        ctx.handleAppCloseRequest({ restart: true });
        expect(allowAppClose).not.toHaveBeenCalled();
        finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(allowAppClose).toHaveBeenCalledOnce();
        expect(restartApp).not.toHaveBeenCalled();
    });

    it('a handler that throws on a restart still restarts (the window is never stranded)', () => {
        const ctx = makeCtx({ isTournamentMode: true, tournament: null });
        ctx.handleAppCloseRequest({ restart: true });
        expect(restartApp).toHaveBeenCalledOnce();
        expect(allowAppClose).not.toHaveBeenCalled();
    });

    it("ends the modules' visit before deactivating them, and waits for the deactivation", async () => {
        const order = [];
        let finishDeactivate;
        const ctx = makeCtx({
            moduleHost: {
                endVisit: vi.fn(() => order.push('endVisit')),
                deactivateAll: vi.fn(() => {
                    order.push('deactivateAll');
                    return new Promise((resolve) => (finishDeactivate = resolve));
                }),
            },
        });
        const closing = ctx._saveThenAllowClose();
        await vi.advanceTimersByTimeAsync(0);
        expect(order).toEqual(['endVisit', 'deactivateAll']);
        expect(allowAppClose).not.toHaveBeenCalled();
        finishDeactivate();
        await closing;
        expect(allowAppClose).toHaveBeenCalledOnce();
    });

    it('an endVisit that throws does not stop the saves or the close, and is logged', async () => {
        const ctx = makeCtx({
            moduleHost: {
                endVisit: vi.fn(() => {
                    throw new Error('handler');
                }),
                deactivateAll: vi.fn(async () => {}),
            },
        });
        await ctx._saveThenAllowClose();
        expect(ctx.featureCacheStore.flush).toHaveBeenCalledOnce();
        expect(ctx.moduleHost.deactivateAll).toHaveBeenCalledOnce();
        expect(allowAppClose).toHaveBeenCalledOnce();
        expect(logError).toHaveBeenCalled();
    });
});

describe('v2 P1a: the module host at each folder visit', () => {
    it('loadFolder waits for the modules after the spinner, before it lists the folder', async () => {
        const loadFolder = extract('loadFolder');
        const listing = vi.fn(async () => ({ success: false, error: 'x' }));
        globalThis.window = { electronAPI: { loadFolder: listing } };
        const ctx = {
            _folderIntentGen: 0,
            _closeTournamentPrompts: vi.fn(),
            _refuseIfFileOpInFlight: () => false,
            _refuseIfFolderLoadInFlight: () => false,
            _updateRecentFoldersButton: vi.fn(),
            showLoadingSpinner: vi.fn(),
            moduleHost: { ready: new Promise(() => {}) }, // a module that never settles
        };
        vi.spyOn(console, 'log').mockImplementation(() => {});
        loadFolder.call(ctx, 'C:\\f');
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(ctx.showLoadingSpinner).toHaveBeenCalledOnce();
        expect(listing).not.toHaveBeenCalled();
        expect(ctx._folderLoadInFlight).toBe(true);
        vi.restoreAllMocks();
        delete globalThis.window;
    });

    // PR #100 review #14: a folder opened during the close flow's save got a visit whose onVisitEnd never ran (the
    // close ended the visit before its saves), and the modules saw it mid-teardown.
    it('loadFolder refuses while the close flow saves, before it changes anything', async () => {
        const loadFolder = extract('loadFolder');
        const listing = vi.fn(async () => ({ success: false, error: 'x' }));
        globalThis.window = { electronAPI: { loadFolder: listing } };
        const ctx = {
            _closeSaveInFlight: true,
            _folderIntentGen: 0,
            _closeTournamentPrompts: vi.fn(),
            _refuseIfFileOpInFlight: () => false,
            _refuseIfFolderLoadInFlight: () => false,
            _updateRecentFoldersButton: vi.fn(),
            showLoadingSpinner: vi.fn(),
            moduleHost: { ready: Promise.resolve(), beginVisit: vi.fn(), endVisit: vi.fn() },
        };
        vi.spyOn(console, 'log').mockImplementation(() => {});
        await loadFolder.call(ctx, 'C:\\f');
        expect(ctx._folderIntentGen).toBe(0);
        expect(ctx._closeTournamentPrompts).not.toHaveBeenCalled();
        expect(ctx.showLoadingSpinner).not.toHaveBeenCalled();
        expect(listing).not.toHaveBeenCalled();
        expect(ctx._folderLoadInFlight).toBeUndefined();
        vi.restoreAllMocks();
        delete globalThis.window;
    });

    // PR #100 review round 2, held back: a header folder switch ran its reset (cleanup, the visit ends, the list
    // emptied) before loadFolder refused. The guard belongs where the change starts.
    it('_switchToFolderNow refuses while the close flow saves, before its reset', async () => {
        const switchNow = extract('_switchToFolderNow');
        const ctx = {
            _closeSaveInFlight: true,
            mediaFiles: [{ name: 'a.jpg' }],
            _refuseIfFileOpInFlight: () => false,
            _refuseIfFolderLoadInFlight: () => false,
            willChangeListener: vi.fn(), // a module's (viewerOrder)
            cleanupCurrentMedia: vi.fn(async () => {}),
            cancelBackgroundExtraction: vi.fn(),
            featureCacheStore: { endVisit: vi.fn() },
            moduleHost: { endVisit: vi.fn() },
            loadFolder: vi.fn(async () => {}),
        };
        await switchNow.call(ctx, 'C:\\g');
        expect(ctx.cleanupCurrentMedia).not.toHaveBeenCalled();
        expect(ctx.featureCacheStore.endVisit).not.toHaveBeenCalled();
        expect(ctx.moduleHost.endVisit).not.toHaveBeenCalled();
        expect(ctx.mediaFiles).toHaveLength(1);
        expect(ctx.loadFolder).not.toHaveBeenCalled();
    });

    it("each feature-cache visit start and end is followed by the module host's", () => {
        const begins = extract('loadFolder')
            .toString()
            .split('this.featureCacheStore.beginVisit(folderPath);')
            .slice(1);
        expect(begins).toHaveLength(2);
        for (const after of begins) {
            expect(after.trimStart().startsWith('this.moduleHost.beginVisit(folderPath);')).toBe(true);
        }
        for (const method of ['loadFolder', '_switchToFolderNow']) {
            const ends = extract(method).toString().split('this.featureCacheStore.endVisit();').slice(1);
            expect(ends, method).toHaveLength(1);
            expect(ends[0].trimStart().startsWith('this.moduleHost.endVisit();'), method).toBe(true);
        }
    });
});

// PR #100 review round 4: Restart and the leave prompt close F1 from code. A shortcut remap still waiting for its key
// kept its capture listener, so the next key anywhere (Enter on the prompt's button) was saved as the new binding.
describe('closing F1 ends a remap still waiting for its key (PR #100 review round 4)', () => {
    let listeners;
    let ctx;
    let kbd;

    beforeEach(() => {
        listeners = new Set();
        const shown = new Set();
        const overlay = {
            classList: { contains: (c) => shown.has(c), add: (c) => shown.add(c), remove: (c) => shown.delete(c) },
        };
        globalThis.document = {
            getElementById: (id) => (id === 'helpOverlay' ? overlay : null),
            body: { style: {} },
            addEventListener: (_type, fn) => listeners.add(fn),
            removeEventListener: (_type, fn) => listeners.delete(fn),
        };
        kbd = {
            dataset: { action: 'like', mode: 'single' },
            classList: { add() {}, remove() {} },
            textContent: '',
            parentElement: { querySelector: () => null },
        };
        ctx = {
            shortcuts: { single: { like: 'KeyQ' } },
            keyDisplayName: (k) => k,
            buildKeyString: (e) => e.key,
            checkShortcutConflict: () => null,
            saveShortcut: vi.fn(),
            renderShortcutRows: vi.fn(),
            attachShortcutKeyListeners: vi.fn(),
        };
        for (const name of ['toggleHelp', 'startListeningMode', 'stopListeningMode']) {
            ctx[name] = extract(name).bind(ctx);
        }
    });
    afterEach(() => {
        delete globalThis.document;
    });

    const enter = () => ({ key: 'Enter', preventDefault() {}, stopPropagation() {} });

    it('control: while a remap listens, the next key is saved as the binding', () => {
        ctx.toggleHelp();
        ctx.startListeningMode(kbd);
        expect(listeners.size).toBe(1);
        [...listeners][0](enter());
        expect(ctx.saveShortcut).toHaveBeenCalledWith('single', 'like', 'Enter');
    });

    it('F1 closed by code stops the remap, so the next key binds nothing', () => {
        ctx.toggleHelp(); // F1 opens
        ctx.startListeningMode(kbd); // Like waits for its key
        ctx.toggleHelp(); // closed from code: Restart now, or the leave prompt opening
        expect(listeners.size).toBe(0);
        expect(ctx._listeningState).toBeNull();
        expect(ctx.saveShortcut).not.toHaveBeenCalled();
    });
});
