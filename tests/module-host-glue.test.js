// v2 P1b (plan Task 5): the renderer's side of the host groups, tested by extracting MediaViewer's methods. The file
// hooks (plan D5): a move collects each module's stash before the removal and an undo hands it back before the features
// guard; every reorder and the CLIP toggle are announced; a module's sort start is refused in today's order.
import { describe, it, expect, vi } from 'vitest';
import { extract } from './feature-cache-harness.js';
import { SortState } from '../core/sorting.js';
import * as LikeOrSkip from '../like-or-skip.js';

globalThis.LikeOrSkip = LikeOrSkip;

const file = { name: 'a.jpg', path: '/f/a.jpg' };

describe('the file hooks (plan D5)', () => {
    const undoCtx = (collectStashes) => ({
        _bulkPairKeysReferencing: () => [],
        predictionScores: new Map(),
        bulkRated: new Map(),
        moduleHost: { collectStashes },
    });

    it('_captureUndoFields adds moduleStashes only when a module stashed something', () => {
        const capture = extract('_captureUndoFields');
        expect(
            capture.call(
                undoCtx(() => ({})),
                file
            )
        ).toEqual({});
        const collect = vi.fn(() => ({ sim: { hash: '01' } }));
        expect(capture.call(undoCtx(collect), file)).toEqual({ moduleStashes: { sim: { hash: '01' } } });
        expect(collect).toHaveBeenCalledWith('/f/a.jpg');
    });

    it('removeFileFromList tells the modules the file left', () => {
        const fileRemoved = vi.fn();
        const ctx = {
            mediaFiles: [{ ...file }],
            currentIndex: 0,
            predictionScores: new Map(),
            featureCache: new Map(),
            clipCache: new Map(),
            jxlFrameCache: new Map(),
            featureMetadata: new Map(),
            bulkRated: new Map(),
            _heldBulkRated: new Map(),
            bulkRatedPairs: new Set(),
            _bulkPairKeysReferencing: () => [],
            likeOrSkip: { forget: vi.fn() },
            saveBulkRatedFile: vi.fn(),
            moduleHost: { fileRemoved },
        };
        expect(extract('removeFileFromList').call(ctx, '/f/a.jpg')).toBe(0);
        expect(fileRemoved.mock.calls).toEqual([['/f/a.jpg']]);
    });

    it('restoreFeatureCachesFromHistory hands back the stashes before its features guard', () => {
        const fileRestored = vi.fn();
        const ctx = {
            bulkRatedPairs: new Set(),
            predictionScores: new Map(),
            bulkRated: new Map(),
            saveBulkRatedFile: vi.fn(),
            moduleHost: { fileRestored },
        };
        const moduleStashes = { sim: { hash: '01' } };
        // No mlFeatures: the features guard returns early, after the hand-back.
        extract('restoreFeatureCachesFromHistory').call(ctx, {
            originalPath: '/f/a.jpg',
            fileName: 'a.jpg',
            moduleStashes,
        });
        expect(fileRestored.mock.calls).toEqual([['/f/a.jpg', moduleStashes]]);
    });
});

describe('announcements', () => {
    it('_onOrderChanged tells the modules, after the generation moved', () => {
        let genAtCall = null;
        const ctx = {
            _orderGeneration: 4,
            likeOrSkip: { skippedIn: () => [], deactivate: vi.fn() },
            moveHistory: [],
            updateDislikeSkippedButton: vi.fn(),
            _updateResortChip: vi.fn(),
            showNotification: vi.fn(),
            moduleHost: {
                orderChanged: vi.fn(function () {
                    genAtCall = ctx._orderGeneration;
                }),
            },
        };
        extract('_onOrderChanged').call(ctx, 'other');
        expect(ctx.moduleHost.orderChanged.mock.calls).toEqual([['other']]);
        expect(genAtCall).toBe(5);
    });

    // Review Focus 4: the announcement comes first, with the new value already set, before the model reset's async tail.
    // The picker's revert and the CLIP sort cache's deletion are the similarity module's (P1b PR 2:
    // tests/modules/similarity/signals.test.js), so the renderer touches neither: the mock has neither.
    it('the CLIP toggle announces itself before its async work, and the renderer leaves the sort to the module', () => {
        const seq = [];
        const ctx = {
            enableClipFeatures: true,
            clipUnloadTimer: 7,
            features: {
                emitEmbeddingsToggled: vi.fn((on) => seq.push(`emit:${on}:${ctx.enableClipFeatures}`)),
            },
            resetMlModel: vi.fn(() => seq.push('reset')),
        };
        const savedStorage = globalThis.localStorage;
        const store = new Map();
        globalThis.localStorage = { setItem: (k, v) => store.set(k, v), getItem: (k) => store.get(k) ?? null };
        const cleared = vi.spyOn(globalThis, 'clearTimeout');
        // Restored in the finally (PR #2 review #8): vitest.config.js sets no restoreMocks, so a failed assertion
        // would leave the spy on clearTimeout for the rest of the file.
        try {
            extract('_onClipToggleChanged').call(ctx, false);
            expect(seq).toEqual(['emit:false:false', 'reset']);
            expect(store.get('enableClipFeatures')).toBe('false');
            expect([...store.keys()]).toEqual(['enableClipFeatures']); // no sortAlgorithm write
            expect(cleared).toHaveBeenCalledWith(7); // the pending CLIP unload goes (Group E)
            expect(ctx.clipUnloadTimer).toBeNull();
        } finally {
            globalThis.localStorage = savedStorage;
            cleared.mockRestore();
        }
    });
});

describe("a module's sort start (host.sorting.refuseStart)", () => {
    const refuse = extract('_refuseSortStart');
    const ctx = (o = {}) => ({
        isTournamentMode: false,
        sorting: new SortState(),
        showNotification: vi.fn(),
        _sortRunningNotice: extract('_sortRunningNotice'),
        ...o,
    });

    it('refuses silently in Tournament mode, before any other check', () => {
        const c = ctx({ isTournamentMode: true });
        c.sorting.begin('ai-sort', new AbortController());
        expect(refuse.call(c, 'similarity')).toBe(true);
        expect(c.showNotification).not.toHaveBeenCalled();
    });

    it("refuses while another owner's run is on, with today's notice", () => {
        const c = ctx();
        c.sorting.begin('ai-sort', new AbortController());
        expect(refuse.call(c, 'similarity')).toBe(true);
        expect(c.showNotification.mock.calls).toEqual([['⏳ Prediction sort in progress', 'info']]);
    });

    // PR #1 review #12: a run held by a module other than the similarity sort was announced as "Similarity".
    it.each([
        ['sort-probe', 'similarity', '⏳ A sort is in progress'],
        ['constructor', 'similarity', '⏳ A sort is in progress'],
        ['similarity', 'sort-probe', '⏳ Similarity sort in progress'],
    ])("names the run's owner (%s, refusing %s)", (running, owner, notice) => {
        const c = ctx();
        c.sorting.begin(running, new AbortController());
        expect(refuse.call(c, owner)).toBe(true);
        expect(c.showNotification.mock.calls).toEqual([[notice, 'info']]);
    });

    it('lets the owner through when nothing runs, or when the run is its own (its press is the Cancel)', () => {
        const c = ctx();
        expect(refuse.call(c, 'similarity')).toBe(false);
        c.sorting.begin('similarity', new AbortController());
        expect(refuse.call(c, 'similarity')).toBe(false);
        expect(c.showNotification).not.toHaveBeenCalled();
    });
});
