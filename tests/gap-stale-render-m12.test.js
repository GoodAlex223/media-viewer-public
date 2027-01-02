// Catches M12: a new order revokes the render in flight, so a file of the old order is never drawn under the new cursor.
import { describe, it, expect, vi } from 'vitest';
import { extract, stubModuleHost } from './feature-cache-harness.js';
import { OrderController } from '../core/order.js';

const image = (name) => ({ name, path: `photos/${name}`, type: 'image/jpeg' });

/** A viewer on an AI order (c, a) of the folder order (a, c), with the render of c waiting for its image to load. */
function viewerWithRenderInFlight() {
    const c = image('c.jpg');
    const a = image('a.jpg');
    const listeners = {};
    const viewer = {
        mediaFiles: [c, a],
        originalMediaFiles: [a, c],
        currentIndex: 0,
        mlComparePairIndex: 0,
        isSortedBySimilarity: false,
        isSortedByPrediction: true,
        moveHistory: [],
        _orderGeneration: 0,
        _renderTicket: null,
        isLoading: true,
        mediaNavigationInProgress: true,
        isVideoLoading: false,
        isBeingCleaned: false,
        videoEventListeners: [],
        currentMedia: {
            tagName: 'IMG',
            style: { display: 'none' },
            addEventListener: (event, handler) => {
                listeners[event] = handler;
            },
        },
        likeOrSkip: { skippedIn: () => [], activate: vi.fn(), deactivate: vi.fn() },
        moduleHost: stubModuleHost(),
        zoom: { attachToMedia: vi.fn() },
        showNotification: vi.fn(),
        showError: vi.fn(),
        updateDislikeSkippedButton: vi.fn(),
        _updateResortChip: vi.fn(),
        hideLoadingSpinner: vi.fn(),
        fitMediaToScreen: vi.fn(),
        updateFileInfoWithDimensions: vi.fn(),
        updatePredictionBadges: vi.fn(),
        _onOrderChanged: extract('_onOrderChanged'),
        _takeRenderTicket: extract('_takeRenderTicket'),
        _renderLost: extract('_renderLost'),
        setupImageHandlers: extract('setupImageHandlers'),
    };
    // What showSingleMedia does for c: take the ticket, then hand it to the image's handlers.
    viewer.setupImageHandlers(c, viewer._takeRenderTicket());
    return { viewer, imageLoads: () => listeners.load() };
}

describe('M12: a new order while a file is still loading', () => {
    it('the file of the old order is not drawn when its image loads, and the loading flags are released', () => {
        // With no new order, the same load draws the file.
        const undisturbed = viewerWithRenderInFlight();
        undisturbed.imageLoads();
        expect(undisturbed.viewer.currentMedia.style.display).toBe('block');

        // Tournament entry puts the folder order back without waiting for the render.
        const { viewer, imageLoads } = viewerWithRenderInFlight();
        new OrderController(viewer).restoreForTournament();
        expect(viewer.mediaFiles[viewer.currentIndex].name).toBe('a.jpg');

        imageLoads(); // c's image arrives, with the cursor on a
        expect(viewer.currentMedia.style.display).toBe('none');
        expect(viewer.updateFileInfoWithDimensions).not.toHaveBeenCalled();
        expect([viewer.isLoading, viewer.mediaNavigationInProgress]).toEqual([false, false]);
    });
});
