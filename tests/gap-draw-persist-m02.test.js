import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TournamentManager } from '../tournament.js';

function makeHost(mediaFiles, baseFolderPath) {
    return {
        mediaFiles: mediaFiles.map((p) => ({ path: p })),
        showNotification: vi.fn(),
        baseFolderPath,
    };
}

let origWindow;
beforeEach(() => {
    origWindow = globalThis.window;
    globalThis.window = {
        electronAPI: {
            writeTournamentState: vi.fn().mockResolvedValue({ success: true }),
        },
    };
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
    globalThis.window = origWindow;
});

describe('TournamentManager.handlePairDraw persistence', () => {
    // Catches M02: a draw queues its own save, with no flush() and no later pick to write it.
    it('a draw is written to the folder once the debounce passes', async () => {
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], 'folder-a'));
        await tm.handleStartClick('folder-a', 3);
        const writeSpy = globalThis.window.electronAPI.writeTournamentState;
        writeSpy.mockClear();

        const pair = tm.engine.getCurrentPair();
        await tm.handlePairDraw(pair.left, pair.right, 'win');
        await vi.advanceTimersByTimeAsync(600);

        expect(writeSpy.mock.calls.map(([folder, state]) => [folder, state.gamesPlayed])).toEqual([['folder-a', 1]]);
    });
});
