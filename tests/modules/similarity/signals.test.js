// The similarity module's side of core's signals and the plan's Review Focus (v2 P1b plan Task 11 Step 3): the offer
// after a navigation during the hash phase and its Show; the card's Cancel and another owner's run; the CLIP toggle's
// synchronous revert; the label that follows the order; the file hooks (D5); the visit's end (C9); the controls.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { similarityHarness, runHarness, media, names } from './harness.js';

let h;
let errorSpy;
beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    h?.restore();
    h = null;
    errorSpy.mockRestore();
});

const NOTIFY = { sticky: false };

describe('Review Focus 1: browsing during a sort, then Show', () => {
    it('a navigation during the hash phase gets the sticky offer instead of a jump, and Show applies it', async () => {
        h = await runHarness();
        // The real apply and offer (the run's harness stubs them).
        delete h.mod._applySimilarityOrder;
        delete h.mod._offerSimilarityOrder;
        delete h.mod._dismissSimilarityOffer;
        h.mod.computePerceptualHash.mockImplementationOnce(async () => {
            h.viewer.currentIndex = 1; // Next, while a is hashed
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.lastPerf().outcome).toBe('offered');
        expect(names(h.viewer.mediaFiles)).toEqual(['a', 'b', 'c']); // no jump
        expect(h.viewer.currentIndex).toBe(1);
        const offer = h.viewer.showNotification.mock.calls.find((c) => c[0] === 'Similarity order ready');
        expect(offer[2]).toMatchObject({ sticky: true, actionButton: 'Show' });

        // Show, the offer's button.
        offer[2].actionCallback();
        await vi.waitFor(() => expect(h.viewer.isSortedBySimilarity).toBe(true));
        await vi.waitFor(() => expect(h.viewer.showMedia).toHaveBeenCalled());
        expect(names(h.viewer.mediaFiles)).toEqual(['c', 'b', 'a']);
        expect(h.viewer.currentIndex).toBe(0);
        expect(h.viewer.showNotification).toHaveBeenCalledWith(
            '✅ Sorted 3 files with VP-Tree (fastest)!',
            'success',
            NOTIFY
        );
        expect(h.mod._similarityOffer).toBeNull();
    });
});

describe('Review Focus 2: Cancel belongs to the run that owns it', () => {
    it("the progress card's Cancel (core's sorting.abort) ends the module's run as cancelled", async () => {
        h = await runHarness();
        h.mod.computePerceptualHash.mockImplementationOnce(async () => {
            h.viewer.sorting.abort(); // the card's Cancel while the similarity run hashes
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.lastPerf().outcome).toBe('cancelled');
        expect(h.viewer.showNotification).toHaveBeenCalledWith('❌ Sorting cancelled', 'info', NOTIFY);
    });

    it("an AI sort's run is never aborted by the module: its press is refused, its invalidation leaves it", async () => {
        h = await similarityHarness({ files: media('a', 'b') });
        const ai = new AbortController();
        h.viewer.sorting.begin('ai-sort', ai);
        await h.mod.handleSortBySimilarity(false);
        expect(h.viewer.showNotification.mock.calls).toEqual([['⏳ Prediction sort in progress', 'info']]);
        h.viewer.order.willChange('ai-sort');
        h.mod.deactivate();
        expect(ai.signal.aborted).toBe(false);
        expect(h.groups.progress.clear).not.toHaveBeenCalled();
    });
});

describe('Review Focus 4: switching CLIP off with the CLIP algorithm selected', () => {
    it('reverts the picker and the setting synchronously, before the CLIP sort cache deletion starts', async () => {
        h = await similarityHarness({ files: media('a', 'b'), settings: { sortAlgorithm: 'clip' } });
        expect(h.mod.controls.select.value).toBe('clip');
        h.store.set('/f', '.sort_cache.json', { clip: { sortedPaths: ['a'] }, mst: { sortedPaths: ['b'] } });
        const atRead = [];
        const read = h.store.read.getMockImplementation();
        h.store.read.mockImplementation(async (...args) => {
            atRead.push([h.mod.controls.select.value, h.storage.getItem('sortAlgorithm')]);
            return read(...args);
        });
        h.toggleClip(false); // core's announcement; the host's fan-out does not wait for the deletion
        // Synchronously, before the deletion's first await.
        expect([h.mod.sortAlgorithm, h.mod.controls.select.value, h.storage.getItem('sortAlgorithm')]).toEqual([
            'vptree',
            'vptree',
            'vptree',
        ]);
        await vi.waitFor(() => expect(h.store.get('/f', '.sort_cache.json')).toEqual({ mst: { sortedPaths: ['b'] } }));
        expect(atRead).toEqual([['vptree', 'vptree']]);
    });

    it('another algorithm stays selected; switching CLIP on changes nothing', async () => {
        h = await similarityHarness({ files: media('a', 'b'), settings: { sortAlgorithm: 'mst' } });
        h.toggleClip(true);
        h.toggleClip(false);
        expect([h.mod.sortAlgorithm, h.mod.controls.select.value, h.storage.getItem('sortAlgorithm')]).toEqual([
            'mst',
            'mst',
            'mst',
        ]);
    });

    // PR #2 review #6: CLIP switched off while the module was off reached no listener, so a saved 'clip' came back
    // with the module, and every Sort press failed with "CLIP features are disabled".
    it('a module that starts with CLIP off and CLIP saved starts on vptree, and saves it', async () => {
        h = await similarityHarness({
            files: media('a', 'b'),
            settings: { sortAlgorithm: 'clip' },
            clipEnabled: false,
        });
        expect([h.mod.sortAlgorithm, h.mod.controls.select.value, h.storage.getItem('sortAlgorithm')]).toEqual([
            'vptree',
            'vptree',
            'vptree',
        ]);
    });

    it('with CLIP on, a saved clip stays selected at the start', async () => {
        h = await similarityHarness({ files: media('a', 'b'), settings: { sortAlgorithm: 'clip' } });
        expect([h.mod.sortAlgorithm, h.mod.controls.select.value, h.storage.getItem('sortAlgorithm')]).toEqual([
            'clip',
            'clip',
            'clip',
        ]);
    });
});

describe("Review Focus 5: an existing user's settings carry over", () => {
    it('reads the raw legacy keys (sortAlgorithm, sortKValue) and writes them back raw', async () => {
        h = await similarityHarness({
            files: media('a', 'b'),
            settings: { sortAlgorithm: 'simple', sortKValue: '120' },
        });
        const c = h.mod.controls;
        expect([c.select.value, c.kInput.value, c.settings.style.display]).toEqual(['simple', '120', 'inline-flex']);
        c.select.value = 'mst';
        c.select.dispatch('change');
        expect([h.storage.getItem('sortAlgorithm'), c.settings.style.display]).toEqual(['mst', 'none']);
        c.kInput.value = '250';
        c.kInput.dispatch('change');
        expect(h.storage.getItem('sortKValue')).toBe('250');
        // Below the minimum: back to 10, as before v2.
        c.kInput.value = '3';
        c.kInput.dispatch('change');
        expect([c.kInput.value, h.storage.getItem('sortKValue')]).toEqual([10, '10']);
        expect([...h.storage.map.keys()].filter((k) => k.startsWith('module.'))).toEqual([]);
    });

    it('with no saved settings the picker shows vptree and K 500', async () => {
        h = await similarityHarness({ files: media('a', 'b') });
        expect([h.mod.sortAlgorithm, h.mod.controls.select.value, h.mod.controls.kInput.value]).toEqual([
            'vptree',
            'vptree',
            '500',
        ]);
    });
});

describe('the label follows the order on screen (plan D4)', () => {
    it("reads Restore Order under the module's order and Sort by Similarity under any other", async () => {
        h = await similarityHarness({ files: media('a', 'b'), viewer: { isSortedBySimilarity: true } });
        h.viewer._onOrderChanged('other');
        expect(h.mod.controls.label.textContent).toBe('Restore Order');
        h.viewer.isSortedBySimilarity = false;
        h.viewer.isSortedByPrediction = true;
        h.viewer._onOrderChanged('ai-fresh');
        expect(h.mod.controls.label.textContent).toBe('Sort by Similarity');
    });

    it("a run owns its label, except under a folder's order (the run is stale by then)", async () => {
        h = await similarityHarness({ files: media('a', 'b') });
        h.mod._beginSimilarityRunState({ controller: new AbortController() });
        h.viewer.isSortedBySimilarity = true;
        h.viewer._onOrderChanged('other');
        expect(h.mod.controls.label.textContent).toBe('Cancel');
        h.viewer.isSortedBySimilarity = false;
        h.viewer._onOrderChanged('folder');
        expect(h.mod.controls.label.textContent).toBe('Sort by Similarity');
    });
});

describe('the file hooks (plan D5)', () => {
    it("a move stashes the file's hash and drops it; the second call finds nothing; the undo gives it back", async () => {
        h = await similarityHarness({ files: media('a', 'b') });
        h.mod.perceptualHashes = new Map([
            ['/f/a', '0101'],
            ['/f/b', '0011'],
        ]);
        const stashes = h.host.collectStashes('/f/a'); // _captureUndoFields
        expect({ ...stashes }).toEqual({ similarity: '0101' });
        h.host.fileRemoved('/f/a'); // removeFileFromList: idempotent
        expect(h.host.collectStashes('/f/a')).toEqual({});
        expect([...h.mod.perceptualHashes.keys()]).toEqual(['/f/b']);
        h.host.fileRestored('/f/a (1)', stashes); // the undo, at the path the file came back to
        expect(h.mod.perceptualHashes.get('/f/a (1)')).toBe('0101');
        h.host.fileRestored('/f/c', {}); // no stash: nothing
        expect(h.mod.perceptualHashes.has('/f/c')).toBe(false);
    });
});

describe("the visit's end (C9)", () => {
    it("the quit asks a live run for its unsaved hashes while the visit is live, then clears the folder's", async () => {
        h = await runHarness();
        delete h.mod.saveHashCache; // the real one, over the module's folder file
        // A merged visit (a load parsed the file), so the save's write is issued at the call.
        h.mod._hashCacheMergedVisit = h.visit;
        let ended;
        h.mod.computePerceptualHash.mockImplementation(async (p) => {
            if (p === '/f/b') {
                // The quit's close flow (_settleSavesForClose): the modules' visit ends, then the sort run is aborted.
                h.host.endVisit();
                ended = [...h.store.write.mock.calls];
                h.viewer.sorting.abort();
            }
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(ended).toHaveLength(1);
        expect(ended[0].slice(0, 3)).toEqual(['similarity', '/f', '.hash_cache.json']);
        expect(ended[0][3]).toEqual({ a: '0101' });
        expect(h.mod.perceptualHashes.size).toBe(0);
        expect(h.mod._visit).toBeNull();
        // A quit ends the run as cancelled, as before v2 (PR #2 review #5), not as a folder load's stale run; it
        // writes nothing more.
        expect(h.lastPerf().outcome).toBe('cancelled');
        expect(h.store.write).toHaveBeenCalledOnce();
    });

    // PR #2 review #1: a folder's first sort, with no hash cache yet (or one that does not parse), saved nothing at the
    // quit: the save read the file first, and the visit had ended by the time the read returned.
    it.each([
        ['there is no hash cache yet', { status: 'absent' }],
        ['the hash cache does not parse', { status: 'unreadable', reason: 'does not parse' }],
    ])("the quit saves a first sort's unsaved hashes when %s", async (_l, reply) => {
        h = await runHarness();
        delete h.mod.saveHashCache; // the real ones, over the module's folder file
        delete h.mod.loadHashCache;
        h.store.read.mockImplementation(async () => reply);
        let ended;
        h.mod.computePerceptualHash.mockImplementation(async (p) => {
            if (p === '/f/b') {
                h.host.endVisit();
                ended = [...h.store.write.mock.calls];
                h.viewer.sorting.abort();
            }
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(ended).toHaveLength(1);
        expect(ended[0].slice(0, 3)).toEqual(['similarity', '/f', '.hash_cache.json']);
        expect(ended[0][3]).toEqual({ a: '0101' });
        expect(h.lastPerf().outcome).toBe('cancelled');
    });

    it('a folder load saves nothing for the run it made stale', async () => {
        h = await runHarness();
        delete h.mod.saveHashCache;
        h.mod._hashCacheMergedVisit = h.visit;
        h.mod.computePerceptualHash.mockImplementation(async (p) => {
            if (p === '/f/b') {
                h.viewer.order.willChange('folder'); // loadFolder signals first
                h.host.beginVisit('/g'); // then ends the visit and begins the next
            }
            return '0101';
        });
        await h.mod.handleSortBySimilarity(false);
        expect(h.store.write).not.toHaveBeenCalled();
        expect(h.lastPerf().outcome).toBe('stale');
        expect(h.mod._visit.folder).toBe('/g');
    });

    // PR #2 review #4: a header folder switch ends the visit at its reset and lists the new folder after; the label
    // said "Restore Order" over the emptied list until loadFolder announced the new folder's order.
    it("the folder's end resets the label: the sorted order was the folder's just left", async () => {
        h = await similarityHarness({ files: media('a', 'b') });
        h.viewer.isSortedBySimilarity = true;
        h.viewer._onOrderChanged('other');
        expect(h.mod.controls.label.textContent).toBe('Restore Order');
        h.host.endVisit();
        expect(h.mod.controls.label.textContent).toBe('Sort by Similarity');
    });
});
