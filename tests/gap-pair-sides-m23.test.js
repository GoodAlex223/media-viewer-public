// Catches M23: the engine's left file is drawn on the left, so a pick for the left side rewards the file shown there.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';
import { TournamentEngine, SwissStrategy } from '../tournament-engine.js';

describe('a tournament pair is drawn on the sides the engine gave it', () => {
    let savedDocument;

    beforeEach(() => {
        savedDocument = globalThis.document;
        globalThis.document = { getElementById: () => ({ textContent: '', disabled: false }) };
    });
    afterEach(() => {
        globalThis.document = savedDocument;
    });

    it('the file drawn on each side is the one a pick for that side rewards', async () => {
        const fileA = { path: 'photos/a.jpg' };
        const fileB = { path: 'photos/b.jpg' };
        // The engine's left file is the second one in the list, so list order cannot pass for engine order.
        const engine = new TournamentEngine([fileA.path, fileB.path], new SwissStrategy(), {
            rounds: 1,
            round1Pairings: [[fileB.path, fileA.path]],
        });
        let drawn = null;
        const ctx = {
            isTournamentMode: true,
            isCompareMode: true,
            baseFolderPath: 'photos',
            mediaFiles: [fileA, fileB],
            mediaContainer: { classList: { add: vi.fn() } },
            leftMediaWrapper: null, // the first pair: no wrappers yet, so showCompareMedia draws it
            rightMediaWrapper: null,
            tournament: { engine, getProgressText: () => '', getTierBreakdownText: () => '' },
            getMediaIndex: extract('getMediaIndex'),
            _renderTournamentPairOnce: extract('_renderTournamentPairOnce'),
            showTournamentPairFast: extract('showTournamentPairFast'),
            showCompareMedia: vi.fn(async () => {
                drawn = ctx._restoredPairFiles;
            }),
            _tournamentPickFromSide: extract('_tournamentPickFromSide'),
            _bothSidesLoaded: () => true,
            handleTournamentPick: vi.fn(async () => {}),
        };

        await ctx._renderTournamentPairOnce();
        expect(ctx.showCompareMedia).toHaveBeenCalledTimes(1);
        expect(drawn).toEqual({ left: fileB, right: fileA });

        await ctx._tournamentPickFromSide('left');
        expect(ctx.handleTournamentPick).toHaveBeenCalledWith(drawn.left.path, drawn.right.path);
    });
});
