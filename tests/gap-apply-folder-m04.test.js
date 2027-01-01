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
            applyTournamentResults: vi.fn().mockResolvedValue({ success: true, moved: 2, failed: [] }),
        },
    };
});
afterEach(() => {
    globalThis.window = origWindow;
});

describe('TournamentManager.handleApply and a folder change', () => {
    // Catches M04: Apply acts on the folder it was pressed in, whatever opens while it waits for a running write.
    it('applies to the folder it was pressed in when another opens during its wait', async () => {
        const host = makeHost(['a.jpg', 'b.jpg'], 'folder-a');
        const tm = new TournamentManager(host);
        await tm.handleStartClick('folder-a', 1);
        let finish;
        globalThis.window.electronAPI.writeTournamentState = vi.fn(
            () => new Promise((resolve) => (finish = () => resolve({ success: true })))
        );
        const pair = tm.engine.getCurrentPair();
        await tm.handlePairResult(pair.left, pair.right);
        const draining = tm._drain(); // the final pick's write, held
        const applying = tm.handleApply();
        await new Promise((resolve) => setTimeout(resolve, 0));
        const apply = globalThis.window.electronAPI.applyTournamentResults;
        expect(apply).not.toHaveBeenCalled(); // still waiting for the write

        host.baseFolderPath = 'folder-b';
        finish();
        await Promise.all([draining, applying]);

        expect(apply.mock.calls.map(([folder]) => folder)).toEqual(['folder-a']);
    });
});
