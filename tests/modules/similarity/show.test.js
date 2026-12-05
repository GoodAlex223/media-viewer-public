// The sticky "Show" offer (spec D3, my call 2, A7) on the module (v2 P1b plan Task 11; moved from
// tests/similarity-sort-glue.test.js, "the offer and Show"). The offer is a host.ui.notify handle; Show applies through
// the module's own _applySimilarityOrder. Each case keeps its assertions; a notice the module posts through
// host.ui.notify carries the host's options argument ({ sticky: false }), the refusals core posts do not.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extract } from '../../feature-cache-harness.js';
import { similarityHarness, media, names } from './harness.js';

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
const notices = () => h.viewer.showNotification.mock.calls;
const posted = (message) => notices().filter((c) => c[0] === message);

const sortEntry = (overrides = {}) => ({
    gen: 1,
    visit: h.visit,
    algorithm: 'vptree',
    sortedPaths: ['c', 'a', 'b', 'e'],
    doneMessage: '✅ Sorted 4 files with VP-Tree (fastest)!',
    ...overrides,
});

/** An offer waiting on Show, past every guard; its apply stubbed (applied, no new files). */
async function showHarness({ viewer = {}, files = media('a', 'b', 'c') } = {}) {
    h = await similarityHarness({ files, viewer });
    const m = h.mod;
    m._similarityRunGen = 1;
    const entry = sortEntry();
    m._similarityOffer = { entry, handle: { close: vi.fn() } };
    m._offerSimilarityOrder = vi.fn();
    m._applySimilarityOrder = vi.fn(async () => ({
        applied: true,
        stats: { cached: 4, added: 0, removed: 0 },
        committedPaths: [],
    }));
    return { entry };
}

// The real apply over the live list reversed (the old cases' applyCachedSortOrder stand-in).
function realApplyReversed() {
    delete h.mod._applySimilarityOrder;
    h.mod.applyCachedSortOrder = vi.fn(async () => ({
        order: [...h.viewer.mediaFiles].reverse(),
        stats: { cached: 3, added: 0, removed: 0 },
    }));
}

describe('the offer and Show (spec D3, my call 2, A7)', () => {
    it('a new offer replaces an earlier one', async () => {
        h = await similarityHarness({ files: media('a', 'b') });
        const first = { remove: vi.fn() };
        const second = { remove: vi.fn() };
        h.viewer.showNotification.mockReturnValueOnce(first).mockReturnValueOnce(second);
        const show = vi.spyOn(h.mod, '_onSimilarityShow').mockResolvedValue(undefined);
        const e1 = sortEntry();
        const e2 = sortEntry({ gen: 2 });
        h.mod._offerSimilarityOrder(e1);
        h.mod._offerSimilarityOrder(e2);
        expect(first.remove).toHaveBeenCalledOnce();
        expect(second.remove).not.toHaveBeenCalled();
        expect(h.mod._similarityOffer.entry).toBe(e2);
        h.mod._similarityOffer.handle.close(); // the offer's handle is the second notification's
        expect(second.remove).toHaveBeenCalledOnce();
        expect(h.viewer.showNotification).toHaveBeenCalledWith(
            'Similarity order ready',
            'success',
            expect.objectContaining({ sticky: true, actionButton: 'Show' })
        );
        h.viewer.showNotification.mock.calls[1][2].actionCallback();
        expect(show).toHaveBeenCalledOnce();
    });

    it.each([
        ['in Tournament mode', (v) => (v.isTournamentMode = true), []],
        ['during a file action', (v) => (v._fileOpInFlight = true), [['Wait for the move to finish', 'info']]],
        [
            'during a folder load',
            (v) => (v._folderLoadInFlight = true),
            [['Wait for the folder to finish loading', 'info']],
        ],
        [
            'while a sort runs',
            () => h.mod._beginSimilarityRunState({ controller: new AbortController() }),
            [['Wait for the sort to finish', 'info', NOTIFY]],
        ],
    ])('Show refuses %s and keeps the offer', async (_l, state, expected) => {
        await showHarness();
        state(h.viewer);
        await h.mod._onSimilarityShow();
        expect(h.mod._applySimilarityOrder).not.toHaveBeenCalled();
        expect(h.mod._similarityOffer).not.toBeNull();
        expect(notices()).toEqual(expected);
    });

    it('Show on a stale offer dismisses it and applies nothing', async () => {
        await showHarness();
        h.mod._similarityRunGen = 2;
        const { handle } = h.mod._similarityOffer;
        await h.mod._onSimilarityShow();
        expect(handle.close).toHaveBeenCalledOnce();
        expect(h.mod._similarityOffer).toBeNull();
        expect(h.mod._applySimilarityOrder).not.toHaveBeenCalled();
        expect(h.viewer.showNotification).not.toHaveBeenCalled();
    });

    it('Show whose apply meets a new AI sort writes nothing and does not re-offer (R-T4b, A9)', async () => {
        const { entry } = await showHarness();
        realApplyReversed();
        const v = h.viewer;
        v._waitForRenderIdle = vi.fn(async () => {
            // An AI sort pressed while Show applies: its start sets the flag, then signals will-change (F2, PR #85 #23).
            v.isPredictionSorting = true;
            v.order.willChange('ai-sort');
            return true;
        });
        const listBefore = v.mediaFiles;
        await h.mod._onSimilarityShow();
        expect(v.mediaFiles).toBe(listBefore);
        expect(v._onOrderChanged).not.toHaveBeenCalled();
        expect(h.mod._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(h.mod._similarityOffer).toBeNull();
        expect(posted(entry.doneMessage)).toEqual([]);
    });

    it('Show applies the offered order and reports it', async () => {
        const { entry } = await showHarness();
        await h.mod._onSimilarityShow();
        expect(h.mod._applySimilarityOrder).toHaveBeenCalledWith(entry);
        expect(h.viewer.showNotification).toHaveBeenCalledWith(entry.doneMessage, 'success', NOTIFY);
        expect(h.mod._similarityOffer).toBeNull();
        // M6: Show renders and sets the label itself, right after its apply succeeds.
        expect(h.viewer.showMedia).toHaveBeenCalledOnce();
        expect(h.mod.controls.label.textContent).toBe('Restore Order');
    });

    it('a render failure after Show applied is a warning', async () => {
        const { entry } = await showHarness({
            viewer: {
                showMedia: vi.fn(async () => {
                    throw new Error('decode');
                }),
            },
        });
        await h.mod._onSimilarityShow();
        expect(notices()).toEqual([
            ['⚠️ Sorted successfully but failed to load media', 'warning', NOTIFY],
            [entry.doneMessage, 'success', NOTIFY],
        ]);
    });

    it('a busy commit puts the offer back', async () => {
        const { entry } = await showHarness();
        h.mod._applySimilarityOrder = vi.fn(async () => ({ applied: false, reason: 'busy' }));
        await h.mod._onSimilarityShow();
        expect(h.mod._offerSimilarityOrder).toHaveBeenCalledWith(entry);
        expect(h.viewer.showNotification).not.toHaveBeenCalled();
    });

    // PR #85 review #6 (follow-up): a busy Show still placed the files added since; their hashes are kept, the order
    // (not committed) is not.
    it('a busy Show that placed new files saves its hashes, not the order, and puts the offer back (#6)', async () => {
        const { entry } = await showHarness();
        h.mod._applySimilarityOrder = vi.fn(async () => ({
            applied: false,
            reason: 'busy',
            stats: { cached: 2, added: 1, removed: 0 },
        }));
        h.mod.saveHashCache = vi.fn(async () => {});
        h.mod.saveSortCache = vi.fn(async () => {});
        await h.mod._onSimilarityShow();
        expect(h.mod.saveHashCache).toHaveBeenCalledWith(h.visit);
        expect(h.mod.saveSortCache).not.toHaveBeenCalled();
        expect(h.mod._offerSimilarityOrder).toHaveBeenCalledWith(entry);
        expect(h.mod.saveHashCache.mock.invocationCallOrder[0]).toBeLessThan(
            h.mod._offerSimilarityOrder.mock.invocationCallOrder[0]
        );
    });

    // Re-review: the save awaits. A folder switch, Restore Order, an AI sort's start or Tournament entry during it
    // makes the entry stale, and a re-offer would post a sticky Show into the new state (spec § 6.4, F2).
    it('a busy Show whose entry goes stale during its hash save does not re-offer', async () => {
        await showHarness();
        h.mod._applySimilarityOrder = vi.fn(async () => ({
            applied: false,
            reason: 'busy',
            stats: { cached: 2, added: 1, removed: 0 },
        }));
        h.mod.saveSortCache = vi.fn(async () => {});
        h.mod.saveHashCache = vi.fn(async () => {
            h.mod._similarityRunGen++; // _invalidateSimilarityRun, during the save
        });
        await h.mod._onSimilarityShow();
        expect(h.mod.saveHashCache).toHaveBeenCalledOnce();
        expect(h.mod._offerSimilarityOrder).not.toHaveBeenCalled();
        expect(h.viewer.showNotification).not.toHaveBeenCalled();
    });

    it('a failed apply reports the error', async () => {
        await showHarness();
        h.mod._applySimilarityOrder = vi.fn(async () => {
            throw new Error('boom');
        });
        await h.mod._onSimilarityShow();
        expect(notices()).toEqual([['❌ Error: boom', 'error', NOTIFY]]);
    });

    // R-T4a: a folder switch during Show's apply makes the entry stale; its placement throws, silently.
    it('a throw on an entry gone stale during the apply shows no notice', async () => {
        await showHarness();
        h.mod._applySimilarityOrder = vi.fn(async () => {
            h.mod._similarityRunGen++;
            throw new Error('Sorting cancelled by user');
        });
        await h.mod._onSimilarityShow();
        expect(h.viewer.showNotification).not.toHaveBeenCalled();
    });

    // P1: Show runs outside any run; after its apply it asks the card to clear an orphaned sort card. Which card that is
    // (not while a sort runs, never a text-form card, a card its placement re-created after scoring's clear, #14, M8)
    // is the card's rule since v2 P1b: tests/progress-card.test.js, clearIfOrphaned.
    it.each([
        ['after an applied order', async () => ({ applied: true, stats: {}, committedPaths: [] })],
        [
            'after a throw',
            async () => {
                throw new Error('boom');
            },
        ],
    ])('Show clears an orphaned card %s', async (_l, applyImpl) => {
        await showHarness();
        const seq = [];
        h.mod._applySimilarityOrder = vi.fn(async (...args) => {
            seq.push('apply');
            return applyImpl(...args);
        });
        h.groups.progress.clearIfOrphaned = vi.fn(() => seq.push('clearIfOrphaned'));
        await h.mod._onSimilarityShow();
        expect(seq).toEqual(['apply', 'clearIfOrphaned']);
    });

    // PR #85 review #13: a folder switch during the render throws in the old folder; its warning must not land in
    // the new one (spec § 6.4: no message).
    it('a render that throws after the entry went stale posts no warning (#13)', async () => {
        await showHarness();
        h.viewer.showMedia = vi.fn(async () => {
            h.mod._similarityRunGen++; // loadFolder for another folder during showSingleMedia's cleanup wait
            throw new Error('cleanup wait');
        });
        await h.mod._onSimilarityShow();
        expect(h.viewer.showMedia).toHaveBeenCalledOnce();
        expect(h.viewer.showNotification).not.toHaveBeenCalled();
    });

    // PR #85 review #6: Show's placement hashes files added since the order was computed. Saved after the render,
    // to the entry's own visit, as the run's cache hit does; otherwise every later Sort hashes them again.
    it('Show that placed new files saves both caches to its folder after its render (#6)', async () => {
        await showHarness();
        const seq = [];
        const committedPaths = ['/f/c', '/f/a', '/f/d'];
        h.mod._applySimilarityOrder = vi.fn(async () => ({
            applied: true,
            stats: { cached: 2, added: 1, removed: 0 },
            committedPaths,
        }));
        h.viewer.showMedia = vi.fn(async () => seq.push('render'));
        h.mod.saveHashCache = vi.fn(async () => seq.push('hash'));
        h.mod.saveSortCache = vi.fn(async () => seq.push('sort'));
        await h.mod._onSimilarityShow();
        expect(seq).toEqual(['render', 'hash', 'sort']);
        expect(h.mod.saveHashCache).toHaveBeenCalledWith(h.visit);
        expect(h.mod.saveSortCache).toHaveBeenCalledWith('vptree', committedPaths, '/f/c', h.visit);
        expect(h.visit.folder).toBe('/f');
    });

    it('a failed save after Show is a console warning, never a Show error (#6)', async () => {
        const { entry } = await showHarness();
        h.mod._applySimilarityOrder = vi.fn(async () => ({
            applied: true,
            stats: { cached: 2, added: 1, removed: 0 },
            committedPaths: ['/f/c'],
        }));
        h.mod.saveHashCache = vi.fn(async () => {
            throw new Error('disk full');
        });
        h.mod.saveSortCache = vi.fn(async () => {});
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        let warned;
        try {
            await h.mod._onSimilarityShow();
            warned = warnSpy.mock.calls.length;
        } finally {
            warnSpy.mockRestore();
        }
        expect(h.mod.saveHashCache).toHaveBeenCalledOnce();
        expect(warned).toBe(1);
        expect(notices().filter((c) => /❌/.test(c[0]))).toEqual([]);
        expect(h.viewer.showNotification).toHaveBeenCalledWith(entry.doneMessage, 'success', NOTIFY);
    });

    // PR #85 #18: saveHashCache reports a failed write by returning false; the caller posts the warning, once.
    it.each([
        ['applied', { applied: true, stats: { cached: 2, added: 1, removed: 0 }, committedPaths: ['/f/c'] }],
        ['busy', { applied: false, reason: 'busy', stats: { cached: 2, added: 1, removed: 0 } }],
    ])('a Show (%s) whose hash save fails posts one warning', async (_l, result) => {
        await showHarness();
        h.mod._applySimilarityOrder = vi.fn(async () => result);
        h.mod.saveHashCache = vi.fn(async () => false);
        h.mod.saveSortCache = vi.fn(async () => {});
        await h.mod._onSimilarityShow();
        expect(h.mod.saveHashCache).toHaveBeenCalledOnce();
        expect(posted('⚠️ Failed to save hash cache')).toEqual([['⚠️ Failed to save hash cache', 'warning', NOTIFY]]);
    });

    // Spec § 6.4: an entry gone stale during its failing save shows nothing, on either save path.
    it.each([
        ['applied', { applied: true, stats: { cached: 2, added: 1, removed: 0 }, committedPaths: ['/f/c'] }],
        ['busy', { applied: false, reason: 'busy', stats: { cached: 2, added: 1, removed: 0 } }],
    ])('a Show (%s) whose hash save fails after the entry went stale posts no warning', async (_l, result) => {
        await showHarness();
        h.mod._applySimilarityOrder = vi.fn(async () => result);
        h.mod.saveSortCache = vi.fn(async () => {});
        h.mod.saveHashCache = vi.fn(async () => {
            h.mod._similarityRunGen++; // a folder switch during the failing save
            return false;
        });
        await h.mod._onSimilarityShow();
        expect(h.mod.saveHashCache).toHaveBeenCalledOnce();
        expect(posted('⚠️ Failed to save hash cache')).toEqual([]);
    });

    // PR #85 review #2: a render still running at the cap is not committed under; the offer comes back.
    it('Show re-offers when the render did not settle within the cap (#2)', async () => {
        const { entry } = await showHarness({ viewer: { _waitForRenderIdle: vi.fn(async () => false) } });
        realApplyReversed();
        const listBefore = h.viewer.mediaFiles;
        await h.mod._onSimilarityShow();
        expect(h.viewer.mediaFiles).toBe(listBefore);
        expect(h.viewer._onOrderChanged).not.toHaveBeenCalled();
        expect(h.viewer.showMedia).not.toHaveBeenCalled();
        expect(h.mod._offerSimilarityOrder).toHaveBeenCalledWith(entry);
    });

    // M2: a folder switch during Show's render makes the entry stale: no success notice for an order that is gone.
    it('Show reports nothing when its entry went stale during the render', async () => {
        const { entry } = await showHarness();
        realApplyReversed();
        h.viewer.showMedia = vi.fn(async () => {
            h.mod._similarityRunGen++; // loadFolder for another folder while the pair renders
        });
        await h.mod._onSimilarityShow();
        expect(h.viewer.showMedia).toHaveBeenCalledOnce();
        expect(posted(entry.doneMessage)).toEqual([]);
    });

    // F2: Show holds no run, so an order change during its apply must make its entry stale. Each case runs the real
    // order-changing code inside Show's render-idle wait, with the real apply.
    describe('a later order change cancels an in-flight Show (F2)', () => {
        async function inFlightShow(during, viewer = {}) {
            const { entry } = await showHarness({ viewer });
            realApplyReversed();
            const results = [];
            const apply = h.mod._applySimilarityOrder.bind(h.mod);
            h.mod._applySimilarityOrder = vi.fn(async (...args) => {
                const r = await apply(...args);
                results.push(r);
                return r;
            });
            let ran = false;
            h.viewer._waitForRenderIdle = vi.fn(async () => {
                if (!ran) {
                    ran = true; // the AI sort waits for render idle too: run the change once
                    await during(h.viewer);
                }
                return true;
            });
            return { entry, results };
        }

        const expectStale = ({ entry, results }, originalBefore) => {
            expect(results).toEqual([{ applied: false, reason: 'stale' }]);
            expect(h.viewer.originalMediaFiles).toBe(originalBefore);
            expect(posted(entry.doneMessage)).toEqual([]);
            expect(notices().filter((c) => /✅/.test(c[0]))).toEqual([]);
        };

        it('(a) a Restore Order press', async () => {
            const original = media('a', 'b', 'c');
            const show = await inFlightShow(() => h.mod.handleSortBySimilarity(false), {
                isSortedBySimilarity: true,
                originalMediaFiles: original,
            });
            await h.mod._onSimilarityShow();
            expect(h.viewer.isSortedBySimilarity).toBe(false); // the Restore Order press itself ran
            expectStale(show, original);
        });

        it('(b) Tournament entry (the config modal opens before isTournamentMode is set)', async () => {
            const original = [];
            const show = await inFlightShow((v) => v.order.restoreForTournament(), { originalMediaFiles: original });
            await h.mod._onSimilarityShow();
            expectStale(show, original);
        });

        // The AI sort is the renderer's (until P4b): its real start, on the harness's viewer.
        it('(c) an AI sort that starts and finishes during the apply', async () => {
            const handleSortByPrediction = extract('handleSortByPrediction');
            let aiSnapshot = null;
            const show = await inFlightShow(
                async (v) => {
                    await handleSortByPrediction.call(v);
                    aiSnapshot = v.originalMediaFiles; // the folder-order snapshot the AI sort took
                },
                {
                    isMlEnabled: true,
                    _refuseIfNeedsRegrant: () => false,
                    sortRunId: 0,
                    mlWorker: {},
                    featureWorkers: [{}],
                    enableClipFeatures: false,
                    featureCache: new Map(['a', 'b', 'c'].map((n) => [`/f/${n}`, new Float32Array(64)])),
                    featureCacheStore: { needsRead: () => false }, // this visit has read its cache
                    mlStats: { isReady: true },
                    mlTraining: { ensureTrainedModel: async () => ({ source: 'session', stats: { isReady: true } }) },
                    showMlLearningIndicator: () => {},
                    getCombinedFeatures: () => new Float32Array(576),
                    runMlSort: async () => ({ sortedFilenames: ['b', 'c', 'a'], scores: {} }),
                    applyPredictionSortResult: function (r) {
                        this.mediaFiles = r.sortedFilenames.map((n) => this.mediaFiles.find((f) => f.name === n));
                        this.isSortedByPrediction = true;
                    },
                    cancelBackgroundExtraction: () => {},
                    loadFeatureCache: async () => {},
                    startBackgroundFeatureExtraction: async () => {},
                    updateSortProgress: vi.fn(),
                    clearProgressNotification: vi.fn(),
                    _acquireClipLease: () => {},
                    _releaseClipLease: () => {},
                    _logSortPerf: vi.fn(),
                }
            );
            await h.mod._onSimilarityShow();
            expect(h.viewer.isSortedByPrediction).toBe(true); // the AI sort ran and applied
            expect(names(h.viewer.mediaFiles)).toEqual(['b', 'c', 'a']);
            expectStale(show, aiSnapshot);
        });
    });
});
