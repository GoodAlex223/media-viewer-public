// The undo key, leaving a folder, the modes and the file on screen: what planted faults slipped through at fa4bfd2.
// M.. and H.. name the planted fault that a test catches (the AI Pro hub's round 18, 2026-12-31).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FakeMain, makeHost, makeFiles, openFolder, extract, resetHarness, settle } from './feature-cache-harness.js';
import { SkipTracker } from '../like-or-skip.js';
import * as CompareQueue from '../compare-queue.js';
import * as RecentFolders from '../recent-folders.js';

// media-viewer.js imports both as namespaces; an extracted method finds them through the global object.
globalThis.CompareQueue = CompareQueue;
globalThis.RecentFolders = RecentFolders;

afterEach(() => {
    resetHarness();
    vi.restoreAllMocks();
});

describe('the undo key', () => {
    const press = (isTournamentMode) => {
        const ctx = { isTournamentMode, handleTournamentUndo: vi.fn(), handleCancel: vi.fn() };
        extract('executeAction').call(ctx, 'undo');
        return ctx;
    };

    it('M23: in a tournament it takes back the last pick, and never moves a rated file back', () => {
        const ctx = press(true);
        expect(ctx.handleTournamentUndo).toHaveBeenCalledOnce();
        expect(ctx.handleCancel).not.toHaveBeenCalled();
    });

    it('outside a tournament it undoes the last file move', () => {
        const ctx = press(false);
        expect(ctx.handleCancel).toHaveBeenCalledOnce();
        expect(ctx.handleTournamentUndo).not.toHaveBeenCalled();
    });
});

describe('leaving a folder', () => {
    let main;
    let host;

    beforeEach(async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        main = new FakeMain();
        host = makeHost(main);
        main.list('/B', makeFiles('/B', 'b', 3));
        await openFolder(main, host, '/A', makeFiles('/A', 'a', 2));
    });

    it('M04: Next in the new folder marks no file for "Dislike all skipped"', async () => {
        Object.assign(host, {
            likeOrSkip: new SkipTracker(),
            _onOrderChanged: extract('_onOrderChanged'),
            nextMedia: extract('nextMedia'),
            signalUserActivity: () => {},
            updateDislikeSkippedButton: () => {},
            _updateResortChip: () => {},
        });
        const skipped = () => host.likeOrSkip.skippedIn(host.mediaFiles).map((f) => f.name);
        host._onOrderChanged('ai-fresh'); // the AI sort: only on its order does Next mark what it passes
        host.nextMedia();
        expect(skipped()).toEqual(['a0.jpg']);

        await host.switchToFolder('/B');
        host.nextMedia();
        expect(skipped()).toEqual([]);
    });

    it.each([
        ['H1', 'a folder with files', '/B'],
        ['H2', 'an empty folder', '/E'],
    ])('%s: %s opens without the tournament of the folder before it', async (_fault, _kind, folder) => {
        main.list('/E', []);
        host.tournament.engine = { of: '/A' };
        await host.loadFolder(folder);
        expect(host.tournament.engine).toBeNull();
    });

    it('H3: the new folder starts with nothing to undo, so no old file can come back into its list', async () => {
        host.moveHistory.push({ originalPath: '/A/liked.jpg', newPath: '/liked/liked.jpg' });
        await host.loadFolder('/B');
        expect(host.moveHistory).toEqual([]);
    });

    // The store writes such a copy only when it covers every file of the folder, so it needs the old folder's list.
    it.each([
        ['H4', 'switchToFolder'],
        ['H5', 'loadFolder'],
    ])('%s: %s first saves the features of the old folder, whose cache could not be read', async (_fault, open) => {
        main.api.featureCacheOpen = async () => ({ success: false, unreadable: true, error: 'EACCES' });
        await host.loadFeatureCache();
        const store = host.featureCacheStore;
        for (const { path } of host.mediaFiles) {
            store.putFeature(store.visit, path, new Float32Array(64).fill(0.1));
            store.putClip(store.visit, path, new Float32Array(512).fill(0.01));
        }
        await host[open]('/B');
        await settle();
        expect([...(main.entriesOf('/A')?.keys() ?? [])]).toEqual(['a0.jpg', 'a1.jpg']);
    });

    it('H6: a file of the old folder that is still loading is not drawn after the switch', async () => {
        const ticket = (host._renderTicket = {}); // the render that is still running
        let stopped;
        host.loadFolder = async () => (stopped = extract('_renderLost').call(host, ticket));
        await host.switchToFolder('/B');
        expect(stopped).toBe(true);
    });

    it('M03: a folder opened from the start screen stops a similarity sort of the old one', async () => {
        const sort = new AbortController();
        host.willChangeListener = () => sort.abort(); // the similarity module's answer to the signal
        await host.loadFolder('/B');
        expect(sort.signal.aborted).toBe(true);
    });
});

describe('the mode and the file on screen', () => {
    it('H7: after the last file is rated, the empty screen offers Undo, not the start screen', async () => {
        const ctx = {
            mediaFiles: [],
            moveHistory: [{ fileName: 'last.jpg' }],
            updateCompareUndoButton: () => {},
            updateBulkRateButtonsVisibility: () => {},
            updateDislikeSkippedButton: () => {},
            _updateResortChip: () => {},
            showEmptyStateWithUndo: vi.fn(),
            showDropZone: vi.fn(),
        };
        await extract('showMedia').call(ctx);
        expect(ctx.showEmptyStateWithUndo).toHaveBeenCalledOnce();
        expect(ctx.showDropZone).not.toHaveBeenCalled();
    });

    it('M19: Compare, chosen in a tournament, leaves the tournament', async () => {
        const ctx = {
            isTournamentMode: true,
            isCompareMode: true, // a tournament draws its pairs as Compare does
            exitTournamentMode: vi.fn(),
            _bothSidesLoaded: () => true,
            _setModeHighlight: () => {},
            updateCompareUndoButton: () => {},
        };
        await extract('_applyModeSwitch').call(ctx, 'compare');
        expect(ctx.exitTournamentMode).toHaveBeenCalledOnce();
    });

    /** Compare after a render took missing files out of the list; `files` are left, the pair stood at `pairIndex`. */
    async function retryCompare(files, currentIndex, skip) {
        const ctx = {
            mediaFiles: files.map((path) => ({ path })),
            currentIndex,
            moveHistory: [],
            isTournamentMode: false,
            switchToSingleModeUI: vi.fn(),
            showDropZone: vi.fn(),
            showCompareMedia: vi.fn(async () => {}),
        };
        await extract('_retryCompareAfterRemoval').call(ctx, 0, skip);
        return ctx;
    }

    it('M18: with two files left, Compare shows them as a pair', async () => {
        const ctx = await retryCompare(['/a', '/b'], 0, { pairIndex: 0, partner: { path: '/a' } });
        expect(ctx.showCompareMedia).toHaveBeenCalledOnce();
        expect(ctx.showDropZone).not.toHaveBeenCalled();
    });

    it('H8: with both files of the last pair missing, Compare goes on to the first pair, not back one', async () => {
        // e|f stood at 4; taking them out clamped the cursor to d, the last file left.
        const ctx = await retryCompare(['/a', '/b', '/c', '/d'], 3, { pairIndex: 4, partner: null });
        expect(ctx.currentIndex).toBe(0);
    });

    it('H9: Previous on the first file shows the last one', () => {
        const ctx = {
            mediaFiles: [{ path: '/a' }, { path: '/b' }, { path: '/c' }],
            currentIndex: 0,
            signalUserActivity: () => {},
            showMedia: vi.fn(),
        };
        extract('previousMedia').call(ctx);
        expect(ctx.currentIndex).toBe(2);
        expect(ctx.showMedia).toHaveBeenCalledOnce();
    });
});

it('M12: a recent folder no longer reads "Checking…" once its check is over', async () => {
    globalThis.window = { electronAPI: { getGrantStatus: async () => ['unreachable'] } };
    let checking = 'never drawn';
    const ctx = {
        recentFolders: [{ path: '/gone' }],
        _recentOpenInFlight: null,
        _refuseIfFileOpInFlight: () => false,
        _refuseIfFolderLoadInFlight: () => false,
        _markRecentFolderBusy: () => {},
        closeRecentFoldersMenu: () => {},
        showNotification: () => {},
        // The real one draws "Checking…" on the row of this folder.
        renderRecentFolders: () => (checking = ctx._recentOpenInFlight),
    };
    await extract('openRecentFolder').call(ctx, '/gone', 'drop');
    expect(checking).toBeNull();
});
