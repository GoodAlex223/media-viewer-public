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

describe('TournamentManager debounce after its first save', () => {
    // Catches M06: once a debounced save has fired, the next pick arms a new one.
    it('a pick made after a debounced save is saved too', async () => {
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], 'folder-a'));
        await tm.handleStartClick('folder-a', 3);
        const writeSpy = globalThis.window.electronAPI.writeTournamentState;
        writeSpy.mockClear();

        const first = tm.engine.getCurrentPair();
        await tm.handlePairResult(first.left, first.right);
        await vi.advanceTimersByTimeAsync(600);
        expect(writeSpy.mock.calls.map(([, state]) => state.gamesPlayed)).toEqual([1]);

        const second = tm.engine.getCurrentPair();
        await tm.handlePairResult(second.left, second.right);
        await vi.advanceTimersByTimeAsync(600);
        expect(writeSpy.mock.calls.map(([, state]) => state.gamesPlayed)).toEqual([1, 2]);
    });
});
