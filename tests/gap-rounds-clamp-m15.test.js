// Catches M15: a rounds count typed outside 1..50 is brought into that range before the tournament starts.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';

describe('the tournament config modal keeps the typed rounds in 1..50', () => {
    const showTournamentConfigModal = extract('showTournamentConfigModal');
    let savedDocument;
    let els;

    beforeEach(() => {
        savedDocument = globalThis.document;
        const el = () => ({
            style: {},
            textContent: '',
            value: '',
            disabled: false,
            onclick: null,
            querySelector: () => null,
            focus: vi.fn(),
            click: vi.fn(),
        });
        els = {};
        globalThis.document = { getElementById: (id) => (els[id] ??= el()) };
    });
    afterEach(() => {
        globalThis.document = savedDocument;
    });

    function configCtx() {
        return {
            baseFolderPath: 'photos',
            mediaFiles: ['a', 'b', 'c', 'd'].map((n) => ({ name: `${n}.jpg`, path: `photos/${n}.jpg` })),
            predictionScores: new Map(),
            sorting: { isRunning: () => false },
            isPredictionSorting: false,
            _refuseIfFileOpInFlight: () => false,
            _refuseIfFolderLoadInFlight: () => false,
            isTournamentMode: false,
            _tournamentEntering: null,
            _endTournamentEntry: extract('_endTournamentEntry'),
            restoreOriginalOrderForTournament: vi.fn(),
            showNotification: vi.fn(),
            mediaContainer: { classList: { add: vi.fn() } },
            setSortControlsVisible: vi.fn(),
            tournamentChrome: [],
            showTournamentPair: vi.fn(async () => {}),
            switchMode: vi.fn(),
            tournament: { handleStartClick: vi.fn(async () => true) },
        };
    }

    it.each([
        ['0', 1],
        ['-5', 1],
        ['99', 50],
    ])('typing %s starts a tournament of %i round(s), and the estimate says so', async (typed, rounds) => {
        const ctx = configCtx();
        showTournamentConfigModal.call(ctx);
        els.tournamentRoundsSelect.value = typed;
        els.tournamentRoundsSelect.oninput();
        expect(els.tournamentConfigEstimate.textContent).toContain(` ${rounds + 1} tier folders`);

        await els.tournamentConfigStart.onclick();
        expect(ctx.tournament.handleStartClick.mock.calls).toEqual([['photos', rounds, {}]]);
        expect(ctx.isTournamentMode).toBe(true);
    });
});
