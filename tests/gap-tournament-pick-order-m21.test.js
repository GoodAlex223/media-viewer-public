// Catches M21: a tournament pick gives the win to the file the user picked, not to the other one.
import { describe, it, expect, vi } from 'vitest';
import { TournamentEngine, SwissStrategy } from '../tournament-engine.js';
import { extract } from './feature-cache-harness.js';

const handleTournamentPick = extract('handleTournamentPick');

describe('handleTournamentPick records the pick the right way round (M21)', () => {
    it.each([
        ['left', 'right'],
        ['right', 'left'],
    ])('picking the %s file gives it the win', async (winnerSide, loserSide) => {
        const files = ['photos/a.jpg', 'photos/b.jpg', 'photos/c.jpg', 'photos/d.jpg'];
        const engine = new TournamentEngine(files, new SwissStrategy(), { rounds: 2 });
        const pair = engine.getCurrentPair();
        const winner = pair[winnerSide];
        const loser = pair[loserSide];
        const ctx = {
            isTournamentMode: true,
            isLoading: false,
            signalUserActivity: vi.fn(),
            showTournamentPair: vi.fn(async () => {}),
            tournament: {
                engine,
                // As TournamentManager.handlePairResult, without its write to disk.
                handlePairResult: vi.fn(async (won, lost) => {
                    engine.recordResult(won, lost);
                    return true;
                }),
            },
        };

        await handleTournamentPick.call(ctx, winner, loser);
        expect(engine.getTier(winner)).toBe(1);
        expect(engine.getTier(loser)).toBe(0);
        expect(engine.peekUndoEntry()).toMatchObject({ kind: 'pick', winner, loser });
        expect(ctx.showTournamentPair).toHaveBeenCalledOnce();
    });
});
