// The tournament's prompts while a file action runs behind them: a button stays reachable with Tab, and a window close
// opens the leave prompt whatever runs. From the AI Pro hub's reviews of Tournament mode (2026-12-26).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from './feature-cache-harness.js';

let els;
let savedDocument;
beforeEach(() => {
    savedDocument = globalThis.document;
    els = {};
    const el = () => ({
        style: {},
        textContent: '',
        value: '3',
        classList: { contains: () => false },
        append: () => {},
        replaceChildren: () => {},
        querySelector: () => null,
        focus: () => {},
        click: () => {},
    });
    globalThis.document = { getElementById: (id) => (els[id] ??= el()), createElement: el };
});
afterEach(() => {
    globalThis.document = savedDocument;
});

/** A viewer with an undo or a move running behind the prompt, until `settle`. */
function viewer() {
    const ctx = {
        _fileOpInFlight: true,
        _folderLoadInFlight: false,
        isPredictionSorting: false,
        sorting: { isRunning: () => false },
        baseFolderPath: '/open',
        mediaFiles: ['a', 'b', 'c', 'd'].map((n) => ({ name: `${n}.jpg`, path: `/open/${n}.jpg` })),
        predictionScores: new Map(),
        tournamentChrome: [],
        mediaContainer: { classList: { add: () => {} } },
        tournament: {
            engine: { getProgress: () => ({ gamesPlayed: 1, gamesTotal: 4 }) },
            lastWriteFailed: false,
            flush: vi.fn(async () => {}),
            handleDiscard: vi.fn(async () => {}),
            handleStartClick: vi.fn(async () => true),
        },
        _refuseIfFileOpInFlight: extract('_refuseIfFileOpInFlight'),
        _refuseIfFolderLoadInFlight: extract('_refuseIfFolderLoadInFlight'),
        _endTournamentEntry: extract('_endTournamentEntry'),
        restoreOriginalOrderForTournament: vi.fn(),
        setSortControlsVisible: vi.fn(),
        showTournamentPair: vi.fn(async () => {}),
        showNotification: vi.fn(),
        switchMode: vi.fn(),
    };
    return ctx;
}
const notes = (ctx) => ctx.showNotification.mock.calls.map(([text]) => text);

describe('the leave prompt', () => {
    it.each([
        ['Save & leave', 'tournamentResumeAccept', 'flush'],
        ['Discard', 'tournamentResumeDiscard', 'handleDiscard'],
    ])('%s waits for a file that is being moved back, and works after it', async (_name, button, action) => {
        const ctx = viewer();
        const leave = vi.fn(async () => {});
        extract('showTournamentLeavePrompt').call(ctx, leave);
        await els[button].onclick();
        expect(notes(ctx)).toEqual(['Wait for the move to finish']);
        expect(ctx.tournament[action]).not.toHaveBeenCalled();
        expect(els.tournamentResumeModal.style.display).toBe('flex');

        ctx._fileOpInFlight = false;
        await els[button].onclick();
        expect(ctx.tournament[action]).toHaveBeenCalledOnce();
        expect(leave).toHaveBeenCalledOnce();
    });
});

describe('the config prompt', () => {
    it.each([
        ['a move runs', { _fileOpInFlight: true }, 'Wait for the move to finish'],
        [
            'a folder opens',
            { _fileOpInFlight: false, _folderLoadInFlight: true },
            'Wait for the folder to finish loading',
        ],
    ])('Start and Cancel wait while %s, and the prompt stays', async (_name, busy, note) => {
        const ctx = Object.assign(viewer(), busy);
        extract('showTournamentConfigModal').call(ctx);
        await els.tournamentConfigStart.onclick();
        els.tournamentConfigCancel.onclick();
        expect(notes(ctx)).toEqual([note, note]);
        expect(ctx.tournament.handleStartClick).not.toHaveBeenCalled();
        expect(ctx.switchMode).not.toHaveBeenCalled();
        expect(els.tournamentConfigModal.style.display).toBe('flex');
    });

    it('control: with nothing running Start starts, and Cancel leaves', async () => {
        const ctx = Object.assign(viewer(), { _fileOpInFlight: false });
        extract('showTournamentConfigModal').call(ctx);
        const cancel = els.tournamentConfigCancel.onclick;
        await els.tournamentConfigStart.onclick();
        expect(ctx.tournament.handleStartClick).toHaveBeenCalledOnce();
        cancel();
        expect(ctx.switchMode).toHaveBeenCalledWith('single');
    });
});
