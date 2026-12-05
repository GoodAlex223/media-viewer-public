// The similarity module's press, refused while another owner's run is on, and Restore Order through the press (v2 P1b
// plan Task 11; moved from tests/similarity-sort-glue.test.js, the similarity halves of "One sort at a time" and
// "Restore Order keeps every listed file"). The press reaches core's Restore Order (core/order.js) through
// host.order.restore; the AI sort's halves stay with the renderer's tests.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { similarityHarness, media, names } from './harness.js';

let h;
afterEach(() => {
    h?.restore();
    h = null;
});

// PR #1 review #1: one sort runs at a time, whichever owner holds it. A module's run (here the E2E fixture's id).
describe('One sort at a time, whichever owner holds it (PR #1 review #1)', () => {
    it("the similarity sort refuses with a notice and leaves the module's run and card alone", async () => {
        h = await similarityHarness({ files: media('a', 'b') });
        const controller = new AbortController();
        h.viewer.sorting.begin('sort-probe', controller);
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.showNotification.mock.calls).toEqual([['⏳ A sort is in progress', 'info']]);
        expect(h.groups.progress.clear).not.toHaveBeenCalled();
        expect([h.viewer.sorting.owner, h.viewer.sorting.controller, controller.signal.aborted]).toEqual([
            'sort-probe',
            controller,
            false,
        ]);
    });
});

// On screen: [c, a, d]. b was moved since the sort; d was restored by an undo and is absent from the snapshot.
const screenState = () => ({
    mediaFiles: media('c', 'a', 'd'),
    originalMediaFiles: media('a', 'b', 'c'),
    currentIndex: 5,
    mlComparePairIndex: 3,
});

describe('Restore Order keeps every listed file (spec § 7, A1)', () => {
    it('similarity Restore Order: snapshot order, moved files dropped, restored files appended', async () => {
        h = await similarityHarness({ viewer: { ...screenState(), isSortedBySimilarity: true } });
        await h.mod.handleSortBySimilarity(false);
        expect(names(h.viewer.mediaFiles)).toEqual(['a', 'c', 'd']);
        expect(h.viewer._onOrderChanged).toHaveBeenCalledWith('other');
        expect(h.viewer.currentIndex).toBe(0);
    });

    // T6: showMedia() returns early on isLoading, so a restore committed mid-render would leave the screen on
    // another file than the cursor. The press waits for render idle first, then re-checks before it commits. PR #85
    // #21: one protocol, core's restore(kind); the AI toggle-off's kind is tested with the renderer.
    describe('Restore Order waits for an in-flight render (T6)', () => {
        /** A restore-ready harness whose `_waitForRenderIdle` runs `during(viewer)`; seq records wait/commit/render. */
        async function restoreHarness(during = () => {}) {
            const seq = [];
            h = await similarityHarness({ viewer: { ...screenState(), isSortedBySimilarity: true } });
            const v = h.viewer;
            v._waitForRenderIdle = vi.fn(async () => {
                seq.push('wait');
                during(v);
                return true;
            });
            const onOrderChanged = v._onOrderChanged;
            v._onOrderChanged = vi.fn(function (kind) {
                seq.push('commit');
                return onOrderChanged.call(this, kind);
            });
            v.showMedia = vi.fn(async () => seq.push('render'));
            return { v, seq };
        }

        it('the press delegates to core Restore Order with its kind', async () => {
            await restoreHarness();
            const restore = vi.spyOn(h.groups.order, 'restore').mockResolvedValue(undefined);
            await h.mod.handleSortBySimilarity(false);
            expect(restore.mock.calls).toEqual([['similarity']]);
        });

        it('Restore Order waits for an in-flight render, then restores and renders', async () => {
            const { v, seq } = await restoreHarness();
            const invalidate = vi.spyOn(h.mod, '_invalidateSimilarityRun');
            await h.mod.handleSortBySimilarity(false);
            expect(seq).toEqual(['wait', 'commit', 'render']);
            expect(names(v.mediaFiles)).toEqual(['a', 'c', 'd']);
            expect(v.isSortedBySimilarity).toBe(false);
            expect(v.currentIndex).toBe(0);
            // The similarity kind leaves the compare pair index (the prediction kind resets it).
            expect(v.mlComparePairIndex).toBe(3);
            expect(v.showNotification.mock.calls).toEqual([['📋 Restored original order', 'success']]);
            expect(v.updateSortPredictionButton).not.toHaveBeenCalled();
            expect(h.mod.controls.label.textContent).toBe('Sort by Similarity');
            // The invalidation stays first, ahead of the wait (F2).
            expect(invalidate.mock.invocationCallOrder[0]).toBeLessThan(
                v._waitForRenderIdle.mock.invocationCallOrder[0]
            );
        });

        // PR #85 review #2: the wait is capped. A render still running at the cap (a stranded isLoading, a long
        // JXL decode) must not be restored under: showMedia() would return early, leaving the screen on one file
        // and the cursor on another.
        it('a render still running at the cap refuses with a notice and restores nothing (#2)', async () => {
            const { v } = await restoreHarness();
            v._waitForRenderIdle = vi.fn(async () => false);
            const before = v.mediaFiles;
            await h.mod.handleSortBySimilarity(false);
            expect(v.mediaFiles).toBe(before);
            expect(v.isSortedBySimilarity).toBe(true);
            expect(v._onOrderChanged).not.toHaveBeenCalled();
            expect(v.showMedia).not.toHaveBeenCalled();
            expect(v.showNotification.mock.calls).toEqual([['Wait for the file to finish loading', 'info']]);
        });

        // Each change lands during the wait.
        const changes = {
            'the path already restored': [(v) => (v.isSortedBySimilarity = false), null],
            'a forced re-sort started': [(v) => v.sorting.begin('similarity', new AbortController()), null],
            // The re-sort chip (handleSortByPrediction({ resort: true })) can start an AI sort during the wait.
            'an AI sort started': [(v) => (v.isPredictionSorting = true), null],
            'Tournament mode': [(v) => (v.isTournamentMode = true), null],
            'a file action': [(v) => (v._fileOpInFlight = true), 'Wait for the move to finish'],
            'a folder load': [(v) => (v._folderLoadInFlight = true), 'Wait for the folder to finish loading'],
            // Fix round 1: an order committed during the wait, with every flag back to clear (a folder load that
            // finished, a cache-hit similarity sort whose finally released its run).
            'an order change (every flag clear)': [(v) => v._orderGeneration++, null],
            // The reviewer's scenario: during the wait, a cache-hit similarity sort commits over the order on screen
            // and snapshots it as originalMediaFiles. Restoring to that snapshot would restore the sorted order.
            'a similarity sort committed': [
                (v) => {
                    v._orderGeneration++;
                    v.isSortedBySimilarity = true;
                    v.originalMediaFiles = [...v.mediaFiles];
                },
                null,
            ],
        };

        it.each(Object.keys(changes))('%s during the wait restores nothing and renders nothing', async (key) => {
            const [change, notice] = changes[key];
            const { v } = await restoreHarness(change);
            const before = v.mediaFiles;
            await h.mod.handleSortBySimilarity(false);
            expect(v._waitForRenderIdle).toHaveBeenCalledOnce();
            expect(v.mediaFiles).toBe(before);
            expect(v._onOrderChanged).not.toHaveBeenCalled();
            expect(v.showMedia).not.toHaveBeenCalled();
            if (notice) {
                expect(v.showNotification.mock.calls).toEqual([[notice, 'info']]);
            } else {
                expect(v.showNotification).not.toHaveBeenCalled();
            }
        });
    });
});
