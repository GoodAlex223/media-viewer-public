// Catches M08: a compare-mode special move that leaves exactly two files shows them as the next pair, and does not
// leave compare mode with "All files rated".
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as CompareQueue from '../compare-queue.js';
import { extract } from './feature-cache-harness.js';

// An extracted method runs in the global scope, so it resolves the namespace import through the global object.
globalThis.CompareQueue = CompareQueue;

const moveToSpecialFolder = extract('moveToSpecialFolder');

describe('moveToSpecialFolder in compare mode with two files left (M08)', () => {
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = {
            electronAPI: {
                path: { basename: (p) => p.split('/').pop() },
                checkFolderExists: vi.fn(async () => true),
                moveFile: vi.fn(async ({ targetFolder, fileName }) => ({
                    success: true,
                    targetPath: `${targetFolder}/${fileName}`,
                })),
            },
        };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('stays in compare mode and shows the remaining pair', async () => {
        const mediaFiles = ['a.jpg', 'b.jpg', 'c.jpg'].map((name) => ({
            name,
            path: `photos/${name}`,
            size: 10,
            type: 'image/jpeg',
        }));
        const ctx = {
            isTournamentMode: false,
            isCompareMode: true,
            isLoading: false,
            isMlEnabled: false,
            mlWorker: null,
            _fileOpInFlight: false,
            _folderLoadInFlight: false,
            _tournamentPromptOpen: () => false,
            customSpecialFolder: 'special',
            mediaFiles,
            currentIndex: 0,
            compareLeftFile: mediaFiles[0],
            compareRightFile: mediaFiles[1],
            leftMedia: null,
            rightMedia: null,
            moveHistory: [],
            _orderGeneration: 0,
            mlComparePairIndex: 0,
            showRatingConfirmations: false,
            _refuseIfNeedsRegrant: () => false,
            _captureUndoFields: () => ({}),
            removeFileFromList(filePath) {
                this.mediaFiles = this.mediaFiles.filter((f) => f.path !== filePath);
            },
            signalUserActivity: vi.fn(),
            updateFolderInfo: vi.fn(),
            switchToSingleModeUI: vi.fn(),
            showEmptyStateWithUndo: vi.fn(),
            showDropZone: vi.fn(),
            showMedia: vi.fn(async () => {}),
            showNotification: vi.fn(),
            showError: vi.fn(),
        };

        await moveToSpecialFolder.call(ctx, 'left');
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['b.jpg', 'c.jpg']);
        expect(ctx.currentIndex).toBe(0);
        expect(ctx.showMedia).toHaveBeenCalledOnce();
        expect(ctx.switchToSingleModeUI).not.toHaveBeenCalled();
        expect(ctx.showEmptyStateWithUndo).not.toHaveBeenCalled();
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(ctx.showError).not.toHaveBeenCalled();
    });
});
