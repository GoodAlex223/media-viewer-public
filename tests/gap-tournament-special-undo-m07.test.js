// Catches M07: a special-folder move in Tournament mode is a user action on the engine's undo stack, so the next
// Undo moves the file back from disk.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TournamentEngine, SwissStrategy } from '../tournament-engine.js';
import * as CompareQueue from '../compare-queue.js';
import { extract } from './feature-cache-harness.js';

// An extracted method runs in the global scope, so it resolves the namespace import through the global object.
globalThis.CompareQueue = CompareQueue;

const moveToSpecialFolder = extract('moveToSpecialFolder');
const handleTournamentUndo = extract('handleTournamentUndo');

describe('a special move in Tournament mode, then Undo (M07)', () => {
    let origWindow;
    let moveFile;
    beforeEach(() => {
        origWindow = globalThis.window;
        moveFile = vi.fn(async ({ targetFolder, fileName }) => ({
            success: true,
            targetPath: `${targetFolder}/${fileName}`,
        }));
        globalThis.window = {
            electronAPI: {
                path: {
                    basename: (p) => p.slice(p.lastIndexOf('/') + 1),
                    dirname: (p) => p.slice(0, p.lastIndexOf('/')),
                },
                checkFolderExists: vi.fn(async () => true),
                moveFile,
                logError: vi.fn(),
            },
        };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('Undo puts the file back on disk, in the list and in the engine', async () => {
        const mediaFiles = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].map((name) => ({
            name,
            path: `photos/${name}`,
            size: 10,
            type: 'image/jpeg',
        }));
        const engine = new TournamentEngine(
            mediaFiles.map((f) => f.path),
            new SwissStrategy(),
            { rounds: 2 }
        );
        const pair = engine.getCurrentPair();
        const moved = mediaFiles.find((f) => f.path === pair.left);
        const partner = mediaFiles.find((f) => f.path === pair.right);
        const ctx = {
            isTournamentMode: true,
            isCompareMode: true,
            isLoading: false,
            isMlEnabled: false,
            mlWorker: null,
            _fileOpInFlight: false,
            _folderLoadInFlight: false,
            _tournamentPromptOpen: () => false,
            _bothSidesLoaded: () => true,
            _tournamentRestoreFailures: new WeakMap(),
            baseFolderPath: 'photos',
            customSpecialFolder: 'special',
            mediaFiles,
            currentIndex: 0,
            compareLeftFile: moved,
            compareRightFile: partner,
            leftMedia: null,
            rightMedia: null,
            moveHistory: [],
            _orderGeneration: 0,
            mlComparePairIndex: 0,
            showRatingConfirmations: false,
            tournament: { engine, _schedulePersist: vi.fn() },
            _refuseIfNeedsRegrant: () => false,
            _refuseIfFolderLoadInFlight: () => false,
            _captureUndoFields: () => ({}),
            _followRestoredFile: extract('_followRestoredFile'),
            _fileFromHistory: extract('_fileFromHistory'),
            removeFileFromList(filePath) {
                this.mediaFiles = this.mediaFiles.filter((f) => f.path !== filePath);
            },
            restoreFeatureCachesFromHistory: vi.fn(),
            signalUserActivity: vi.fn(),
            updateFolderInfo: vi.fn(),
            showTournamentPair: vi.fn(async () => {}),
            showNotification: vi.fn(),
            showError: vi.fn(),
        };

        await moveToSpecialFolder.call(ctx, 'left');
        expect(moveFile).toHaveBeenCalledOnce();
        expect(engine.files).not.toContain(moved.path);

        await handleTournamentUndo.call(ctx);
        expect(moveFile).toHaveBeenCalledTimes(2);
        expect(moveFile).toHaveBeenLastCalledWith({
            sourcePath: `special/${moved.name}`,
            targetFolder: 'photos',
            fileName: moved.name,
        });
        expect(ctx.mediaFiles.map((f) => f.path)).toContain(moved.path);
        expect(engine.files).toContain(moved.path);
        expect(ctx.moveHistory).toEqual([]);
    });
});
