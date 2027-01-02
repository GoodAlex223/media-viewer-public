// Catches M22: when one file of the current pair has left the list, it is pruned and the next valid pair is drawn.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';
import { TournamentEngine, SwissStrategy } from '../tournament-engine.js';

describe('a tournament pair with one missing file is never drawn', () => {
    let savedWindow;
    let savedDocument;

    beforeEach(() => {
        savedWindow = globalThis.window;
        savedDocument = globalThis.document;
        globalThis.window = { electronAPI: { logError: vi.fn() } };
        globalThis.document = { getElementById: () => ({ textContent: '', disabled: false }) };
    });
    afterEach(() => {
        globalThis.window = savedWindow;
        globalThis.document = savedDocument;
    });

    const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((n) => `photos/${n}.jpg`);

    /** Round 1 is dealt as A-B, then C-D; `missing` is in the engine but not in mediaFiles. */
    function renderCtx(missing) {
        const engine = new TournamentEngine([A, B, C, D], new SwissStrategy(), {
            rounds: 2,
            round1Pairings: [
                [A, B],
                [C, D],
            ],
        });
        return {
            isTournamentMode: true,
            isCompareMode: true,
            baseFolderPath: 'photos',
            mediaFiles: [A, B, C, D].filter((p) => p !== missing).map((p) => ({ path: p })),
            mediaContainer: { classList: { add: vi.fn() } },
            tournament: {
                engine,
                getProgressText: () => '',
                getTierBreakdownText: () => '',
                _schedulePersist: vi.fn(),
            },
            getMediaIndex: extract('getMediaIndex'),
            _renderTournamentPairOnce: extract('_renderTournamentPairOnce'),
            _pruneUnlistedEngineFiles: vi.fn(),
            showNotification: vi.fn(),
            showTournamentSummaryModal: vi.fn(),
            showTournamentPairFast: vi.fn(async () => {}),
        };
    }

    it.each([
        ['left', A, [B, C, D]],
        ['right', B, [A, C, D]],
    ])('the %s file missing: it leaves the tournament and the next pair is drawn', async (_side, missing, kept) => {
        const ctx = renderCtx(missing);
        await ctx._renderTournamentPairOnce();

        expect(ctx.showTournamentPairFast.mock.calls).toEqual([[{ path: C }, { path: D }]]);
        expect(ctx.tournament.engine.files).toEqual(kept);
        expect(ctx.tournament._schedulePersist).toHaveBeenCalledWith('photos');
    });
});
