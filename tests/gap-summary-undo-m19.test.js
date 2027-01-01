// Catches M19: the summary's Undo button is enabled when there is a pick to undo, and disabled when there is none.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';
import { TournamentEngine, SwissStrategy } from '../tournament-engine.js';

describe('the tournament summary enables Undo only for a user action', () => {
    const showTournamentSummaryModal = extract('showTournamentSummaryModal');
    let savedDocument;
    let els;

    beforeEach(() => {
        savedDocument = globalThis.document;
        els = {
            tournamentSummaryModal: { style: { display: 'none' } },
            tournamentSummaryBody: { replaceChildren: vi.fn() },
            tournamentSummaryApply: { onclick: null },
            tournamentSummaryDiscard: { onclick: null },
            tournamentSummaryUndo: { onclick: null, disabled: null },
        };
        globalThis.document = {
            getElementById: (id) => els[id] ?? null,
            createElement: () => ({ style: {}, append: () => {} }),
        };
    });
    afterEach(() => {
        globalThis.document = savedDocument;
    });

    const newEngine = () => new TournamentEngine(['photos/a.jpg', 'photos/b.jpg'], new SwissStrategy(), { rounds: 1 });
    const summaryCtx = (engine) => ({
        baseFolderPath: 'photos',
        tournament: { engine },
        handleTournamentUndo: vi.fn(async () => {}),
    });

    it('after the final pick, Undo is enabled and undoes', async () => {
        const engine = newEngine();
        const pair = engine.getCurrentPair();
        engine.recordResult(pair.left, pair.right);
        expect(engine.isComplete()).toBe(true);

        const ctx = summaryCtx(engine);
        showTournamentSummaryModal.call(ctx);
        expect(els.tournamentSummaryUndo.disabled).toBe(false);
        await els.tournamentSummaryUndo.onclick();
        expect(ctx.handleTournamentUndo).toHaveBeenCalledTimes(1);
    });

    it('with only a system prune on the stack, Undo is disabled', () => {
        const engine = newEngine();
        engine.removeFile('photos/b.jpg', { trackUndo: true });
        expect(engine.isComplete()).toBe(true);

        showTournamentSummaryModal.call(summaryCtx(engine));
        expect(els.tournamentSummaryUndo.disabled).toBe(true);
    });
});
