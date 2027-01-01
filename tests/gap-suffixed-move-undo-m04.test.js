// Catches M04: when main moves a file to a suffixed name (its own was taken in the target folder), the history
// entry must name the file that was really written, or undo moves the other file back.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';

const moveCurrentFile = extract('moveCurrentFile');
const moveBackFromHistory = extract('_moveBackFromHistory');

describe('moveCurrentFile: the history follows a suffixed move (M04)', () => {
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('undo takes back the suffixed file, not the one that already had the name', async () => {
        const moveFile = vi
            .fn()
            .mockResolvedValueOnce({ success: true, targetPath: 'liked/a (1).jpg' }) // the name was taken
            .mockResolvedValueOnce({ success: true, targetPath: 'photos/a.jpg' }); // the undo
        globalThis.window = {
            electronAPI: {
                path: {
                    basename: (p) => p.slice(p.lastIndexOf('/') + 1),
                    dirname: (p) => p.slice(0, p.lastIndexOf('/')),
                },
                checkFolderExists: vi.fn(async () => true),
                moveFile,
            },
        };
        const ctx = {
            _fileOpInFlight: false,
            _folderLoadInFlight: false,
            _tournamentPromptOpen: () => false,
            isLoading: false,
            isMlEnabled: false,
            mlWorker: null,
            currentMedia: null,
            mediaFiles: ['a.jpg', 'b.jpg'].map((name) => ({
                name,
                path: `photos/${name}`,
                size: 10,
                type: 'image/jpeg',
            })),
            currentIndex: 0,
            moveHistory: [],
            customLikeFolder: 'liked',
            customDislikeFolder: 'disliked',
            showRatingConfirmations: false,
            areFoldersConfigured: () => true,
            _refuseIfNeedsRegrant: () => false,
            _captureUndoFields: () => ({}),
            _followRestoredFile: extract('_followRestoredFile'),
            removeFileFromList(filePath) {
                this.mediaFiles = this.mediaFiles.filter((f) => f.path !== filePath);
            },
            updateFolderInfo: vi.fn(),
            showMedia: vi.fn(),
            showNotification: vi.fn(),
            showError: vi.fn(),
        };

        await moveCurrentFile.call(ctx, 'like');
        expect(ctx.moveHistory).toHaveLength(1);
        await moveBackFromHistory.call(ctx, ctx.moveHistory[0]);
        expect(moveFile).toHaveBeenCalledTimes(2);
        expect(moveFile).toHaveBeenLastCalledWith({
            sourcePath: 'liked/a (1).jpg',
            targetFolder: 'photos',
            fileName: 'a.jpg',
        });
    });
});
