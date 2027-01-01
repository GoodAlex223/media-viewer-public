import { describe, it, expect, vi } from 'vitest';
import { TournamentManager } from '../tournament.js';

function makeHost() {
    return {
        mediaFiles: [],
        showNotification: vi.fn(),
        baseFolderPath: 'folder-a',
    };
}

// Catches M12: a saved state whose files changed in one direction only is still reported as changed.
describe('TournamentManager.validateStateFile with a one-sided change', () => {
    const state = { files: ['a.jpg', 'b.jpg', 'c.jpg'] };

    it('is not valid when files were only removed', () => {
        const tm = new TournamentManager(makeHost());
        expect(tm.validateStateFile(state, ['a.jpg', 'b.jpg'])).toEqual({
            valid: false,
            removed: ['c.jpg'],
            added: [],
        });
    });

    it('is not valid when files were only added', () => {
        const tm = new TournamentManager(makeHost());
        expect(tm.validateStateFile(state, ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'])).toEqual({
            valid: false,
            removed: [],
            added: ['d.jpg'],
        });
    });
});
