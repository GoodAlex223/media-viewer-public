// A bulk-rated file is moved, and the undo of the move puts it back as "a (1).jpg" because its name was taken meanwhile.
// Its label follows it to the new name; undoing the bulk rating used to look for the old name only.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract, stubModuleHost } from './feature-cache-harness.js';
import * as CompareQueue from '../compare-queue.js';

const image = (name) => ({ name, path: `photos/${name}`, type: 'image/jpeg' });

describe('undo of a bulk rating after its file came back under another name', () => {
    let savedWindow;
    beforeEach(() => {
        savedWindow = globalThis.window;
        globalThis.CompareQueue = CompareQueue; // media-viewer.js imports it as a namespace
        globalThis.window = {
            electronAPI: {
                path: {
                    basename: (p) => p.slice(p.lastIndexOf('/') + 1),
                    dirname: (p) => p.slice(0, p.lastIndexOf('/')),
                },
                // main's answer when the name is taken: the next free "name (n).ext"
                moveFile: vi.fn(async () => ({ success: true, targetPath: 'photos/a (1).jpg' })),
                logError: vi.fn(),
            },
        };
    });
    afterEach(() => {
        globalThis.window = savedWindow;
        delete globalThis.CompareQueue;
    });

    /** a and z were marked bad together, then a was liked, and that move has just been undone. */
    async function afterTheMoveWasUndone() {
        const a = image('a.jpg');
        const viewer = {
            baseFolderPath: 'photos',
            currentFolderPath: 'photos',
            mediaFiles: [a, image('z.jpg')],
            currentIndex: 0,
            mlComparePairIndex: 0,
            isLoading: false,
            mediaNavigationInProgress: false,
            isCompareMode: false,
            isSortedByPrediction: false,
            isPredictionSorting: false,
            _fileOpInFlight: false,
            _orderGeneration: 0,
            predictionScores: new Map(),
            featureCache: new Map(),
            clipCache: new Map(),
            jxlFrameCache: new Map(),
            featureMetadata: new Map(),
            bulkRated: new Map([
                ['a.jpg', 'bad'],
                ['z.jpg', 'bad'],
            ]),
            _heldBulkRated: new Map(),
            bulkRatedPairs: new Set(),
            moveHistory: [
                {
                    bothGood: false,
                    bothBad: true,
                    bulkFiles: [{ name: 'a.jpg' }, { name: 'z.jpg' }],
                    prevPairIndex: 0,
                },
            ],
            _bulkRatedUnread: false,
            _bulkRatedSaveWarning: { warned: false },
            _bulkRatedSaver: { request: vi.fn(async () => {}) },
            likeOrSkip: { forget: vi.fn() },
            moduleHost: stubModuleHost(),
            _refuseIfFolderLoadInFlight: () => false,
            signalUserActivity: vi.fn(),
            showNotification: vi.fn(),
            showError: vi.fn(),
            showMedia: vi.fn(async () => {}),
            updateFolderInfo: vi.fn(),
        };
        for (const name of [
            'bulkPairKey',
            '_bulkPairKeysReferencing',
            '_captureUndoFields',
            'removeFileFromList',
            'saveBulkRatedFile',
            'undoBulkRating',
            '_moveBackFromHistory',
            '_followRestoredFile',
            '_parkFailedUndo',
            '_fileFromHistory',
            'restoreFeatureCachesFromHistory',
            'handleCancel',
        ]) {
            viewer[name] = extract(name);
        }
        // What moveCurrentFile records and does once the file has moved.
        viewer.moveHistory.push({
            fileName: a.name,
            originalPath: a.path,
            newPath: 'liked/a.jpg',
            fileType: a.type,
            actionType: 'like',
            mlFeatures: null,
            ...viewer._captureUndoFields(a),
        });
        viewer.removeFileFromList(a.path, { dropLabel: true });
        await viewer.handleCancel();
        return viewer;
    }

    it('the undone move brings the file and its label back under the new name', async () => {
        const viewer = await afterTheMoveWasUndone();
        expect(viewer.showError).not.toHaveBeenCalled();
        expect(viewer.mediaFiles.map((f) => f.name)).toEqual(['a (1).jpg', 'z.jpg']);
        expect(viewer.bulkRated.get('a (1).jpg')).toBe('bad');
        expect(viewer.moveHistory).toHaveLength(1);
    });

    it('undoing the bulk rating then removes both labels', async () => {
        const viewer = await afterTheMoveWasUndone();
        await viewer.handleCancel();
        expect(viewer._bulkRatedSaver.request.mock.lastCall[1].data).toEqual({ version: 1, good: [], bad: [] });
    });
});
