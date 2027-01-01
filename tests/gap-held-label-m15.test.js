// Catches M15: undoing a bulk rating also reverts the label of a file that has left the list, where it is held.
import { describe, it, expect, vi } from 'vitest';
import { extract, stubModuleHost } from './feature-cache-harness.js';

const image = (name) => ({ name, path: `photos/${name}`, type: 'image/jpeg' });

describe('M15: undo of a bulk rating whose files left the list', () => {
    it('saves the labels as they were before the rating, and makes no held label active', async () => {
        const request = vi.fn(async () => {});
        const viewer = {
            baseFolderPath: 'photos',
            currentFolderPath: 'photos',
            mediaFiles: ['a.jpg', 'b.jpg', 'c.jpg'].map(image),
            currentIndex: 0,
            predictionScores: new Map(),
            featureCache: new Map(),
            clipCache: new Map(),
            jxlFrameCache: new Map(),
            featureMetadata: new Map(),
            // a and b were just marked good together; b was bad before that.
            bulkRated: new Map([
                ['a.jpg', 'good'],
                ['b.jpg', 'good'],
            ]),
            _heldBulkRated: new Map(),
            bulkRatedPairs: new Set(),
            moveHistory: [],
            _bulkRatedUnread: false,
            _bulkRatedSaveWarning: { warned: false },
            _bulkRatedSaver: { request },
            likeOrSkip: { forget: vi.fn() },
            moduleHost: stubModuleHost(),
            showNotification: vi.fn(),
            bulkPairKey: extract('bulkPairKey'),
            _bulkPairKeysReferencing: extract('_bulkPairKeysReferencing'),
            removeFileFromList: extract('removeFileFromList'),
            saveBulkRatedFile: extract('saveBulkRatedFile'),
            undoBulkRating: extract('undoBulkRating'),
        };

        // Both leave the list without a move (the load-error toast's Remove): their labels are held.
        viewer.removeFileFromList('photos/a.jpg');
        viewer.removeFileFromList('photos/b.jpg');
        expect(request).not.toHaveBeenCalled();

        await viewer.undoBulkRating({
            bothGood: true,
            bothBad: false,
            bulkFiles: [{ name: 'a.jpg' }, { name: 'b.jpg', previous: 'bad' }],
        });

        expect(request).toHaveBeenCalledOnce();
        expect(request.mock.calls[0][1].data).toEqual({ version: 1, good: [], bad: ['b.jpg'] });
        expect(viewer.bulkRated.size).toBe(0); // only a listed file's label is trained on
    });
});
