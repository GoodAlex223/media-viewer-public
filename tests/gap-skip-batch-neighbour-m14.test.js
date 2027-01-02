// Catches M14: undoing a batch dislike puts a file from the middle of the list back where it was, also when the files
// before it were not in the batch.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as LikeOrSkip from '../like-or-skip.js';
import { SortState } from '../core/sorting.js';
import { extract } from './feature-cache-harness.js';

// An extracted method runs in the global scope, so it resolves the namespace import through the global object.
globalThis.LikeOrSkip = LikeOrSkip;

const dislikeSkippedFiles = extract('dislikeSkippedFiles');
const undoSkipBatch = extract('_undoSkipBatch');

describe('a batch dislike and its undo keep the list order (M14)', () => {
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = {
            electronAPI: {
                path: {
                    basename: (p) => p.slice(p.lastIndexOf('/') + 1),
                    dirname: (p) => p.slice(0, p.lastIndexOf('/')),
                },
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

    it('a skipped file with unskipped files before it goes back to its own place', async () => {
        const likeOrSkip = new LikeOrSkip.SkipTracker();
        likeOrSkip.activate();
        likeOrSkip.recordSkip('photos/c.jpg'); // a and b, before it, are not skipped
        const ctx = {
            _fileOpInFlight: false,
            _folderLoadInFlight: false,
            _tournamentPromptOpen: () => false,
            isLoading: false,
            isCompareMode: false,
            isTournamentMode: false,
            isPredictionSorting: false,
            sorting: new SortState(), // no sort runs
            likeOrSkip,
            mediaFiles: ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].map((name) => ({
                name,
                path: `photos/${name}`,
                size: 10,
                type: 'image/jpeg',
            })),
            currentIndex: 3,
            currentMedia: { tagName: 'IMG' },
            customDislikeFolder: 'disliked',
            moveHistory: [],
            _orderGeneration: 7,
            featureCache: new Map(),
            getCombinedFeatures: () => null,
            _refuseIfNeedsRegrant: () => false,
            _captureUndoFields: () => ({}),
            _moveBackFromHistory: extract('_moveBackFromHistory'),
            _followRestoredFile: extract('_followRestoredFile'),
            removeFileFromList(filePath) {
                this.mediaFiles = this.mediaFiles.filter((f) => f.path !== filePath);
            },
            restoreFeatureCachesFromHistory: vi.fn(),
            saveBulkRatedFile: vi.fn(async () => {}),
            showBulkDislikeConfirm: vi.fn(async () => true),
            signalUserActivity: vi.fn(),
            showNotification: vi.fn(),
            showError: vi.fn(),
            showMedia: vi.fn(async () => {}),
            updateFolderInfo: vi.fn(),
            updateNavigationInfo: vi.fn(),
            updateDislikeSkippedButton: vi.fn(),
            _updateResortChip: vi.fn(),
        };

        await dislikeSkippedFiles.call(ctx);
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['a.jpg', 'b.jpg', 'd.jpg']);
        expect(ctx.moveHistory).toHaveLength(1);

        await undoSkipBatch.call(ctx, ctx.moveHistory.pop());
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
        expect(ctx.mediaFiles[ctx.currentIndex].name).toBe('d.jpg'); // still the file on screen
    });
});
