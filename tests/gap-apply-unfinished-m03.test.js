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

describe('TournamentManager.handleApply on an unfinished tournament', () => {
    // Catches M03: Apply after an undo reopened the last game moves nothing and keeps the tournament.
    it('refuses once an undo has made the tournament incomplete again', async () => {
        const tm = new TournamentManager(makeHost(['a.jpg', 'b.jpg'], 'folder-a'));
        await tm.handleStartClick('folder-a', 1);
        const engine = tm.engine;
        const pair = engine.getCurrentPair();
        engine.recordResult(pair.left, pair.right);
        expect(engine.isComplete()).toBe(true);
        engine.undoUserAction();
        expect(engine.isComplete()).toBe(false);

        const result = await tm.handleApply();

        expect(result.success).toBe(false);
        expect(globalThis.window.electronAPI.applyTournamentResults).not.toHaveBeenCalled();
        expect(tm.engine).toBe(engine);
    });
});
