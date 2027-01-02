// Catches M02: a move refused because its folder needs a re-confirm, or is not reachable, must not leave
// _fileOpInFlight set, or every later file action is refused.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';

const moveCurrentFile = extract('moveCurrentFile');

describe('moveCurrentFile: a refused folder leaves no file action in flight (M02)', () => {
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
                path: { basename: (p) => p.split('/').pop() },
                checkFolderExists: vi.fn(async () => true),
                moveFile,
            },
        };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    function makeCtx() {
        return {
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
            folderNeedsRegrant: new Set(),
            folderUnreachable: new Set(),
            areFoldersConfigured: () => true,
            _refuseIfNeedsRegrant: extract('_refuseIfNeedsRegrant'), // the real refusal
            _regrantListText: extract('_regrantListText'),
            refreshFolderGrants: vi.fn(),
            _captureUndoFields: () => ({}),
            removeFileFromList(filePath) {
                this.mediaFiles = this.mediaFiles.filter((f) => f.path !== filePath);
            },
            updateFolderInfo: vi.fn(),
            showMedia: vi.fn(),
            showNotification: vi.fn(),
            showError: vi.fn(),
        };
    }

    it.each(['folderNeedsRegrant', 'folderUnreachable'])(
        '%s: the next press, once it is cleared, moves',
        async (mark) => {
            const ctx = makeCtx();
            ctx[mark].add('like');
            await moveCurrentFile.call(ctx, 'like');
            expect(ctx.showNotification).toHaveBeenCalledOnce(); // refused, with its notice
            expect(moveFile).not.toHaveBeenCalled();
            expect(ctx._fileOpInFlight).toBe(false);

            ctx[mark].delete('like');
            await moveCurrentFile.call(ctx, 'like');
            expect(moveFile).toHaveBeenCalledOnce();
            expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['b.jpg']);
            expect(ctx._fileOpInFlight).toBe(false);
        }
    );
});
