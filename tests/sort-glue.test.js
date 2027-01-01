// The renderer's side of sorting after v2 P1b moved the similarity sort into its module (the module's own cases are in
// tests/modules/similarity/): the AI sort against another owner's run, its Restore Order and Tournament's, the kickoff
// that a CLIP sort's signal reaches, the sticky notification and Tournament's re-check of a running sort, tested by
// extracting their source. A module's will-change listener is the mock's `willChangeListener` (viewerOrder).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'module';
import { fieldSortState, viewerOrder } from './feature-cache-harness.js';
import { SortState } from '../core/sorting.js';
import { Notifier } from '../core/notifications.js';

const require = createRequire(import.meta.url);
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '..', 'media-viewer.js'), 'utf-8');

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

/** A MediaViewer method as a callable (the technique of media-viewer-utils.test.js, sync or async). */
function extract(name) {
    // The parameter list may hold one level of parentheses (a default like `isLive = () => true`).
    const match = source.match(new RegExp(`^ {4}(async\\s+)?${name}\\(((?:[^()]|\\([^()]*\\))*)\\)\\s*\\{`, 'm'));
    if (!match) {
        throw new Error(`Could not find method: ${name}`);
    }
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') {
            depth++;
        } else if (source[i] === '}' && --depth === 0) {
            const Ctor = match[1] ? AsyncFunction : Function;
            return new Ctor(match[2], source.slice(open + 1, i));
        }
    }
    throw new Error(`Unbalanced braces in: ${name}`);
}

/** 'settled' if the promise settles (either way) within `ms`, else 'pending'. */
function settledWithin(promise, ms) {
    return Promise.race([
        promise.then(
            () => 'settled',
            () => 'settled'
        ),
        new Promise((resolve) => setTimeout(() => resolve('pending'), ms)),
    ]);
}

const media = (...names) => names.map((n) => ({ name: n, path: `/f/${n}`, size: 10, type: 'image/jpeg' }));
const names = (files) => files.map((f) => f.name);

/** A mock `this` for the AI sort's entry point and the order paths, past every guard; override per test. */
function similarityCtx(overrides = {}) {
    return {
        get sorting() {
            return fieldSortState(this);
        },
        get order() {
            return (this.__order ??= viewerOrder(this));
        },
        isTournamentMode: false,
        isPredictionSorting: false,
        isComputingHashes: false,
        isMlEnabled: true,
        isSortedBySimilarity: false,
        isSortedByPrediction: false,
        sortAbortController: null,
        mediaFiles: [],
        originalMediaFiles: [],
        currentIndex: 5,
        mlComparePairIndex: 3,
        _refuseIfFileOpInFlight: vi.fn(() => false),
        _refuseIfFolderLoadInFlight: vi.fn(() => false),
        _waitForRenderIdle: vi.fn(async () => true),
        _onOrderChanged: vi.fn(),
        // A module's will-change listener (the similarity module's run and offer), through viewerOrder.
        willChangeListener: vi.fn(),
        _sortRunningNotice: extract('_sortRunningNotice'),
        // The AI toggle-off delegates to the shared protocol (PR #85 #21): the real one, by default.
        _restoreOriginalOrder: extract('_restoreOriginalOrder'),
        showMedia: vi.fn(async () => {}),
        showNotification: vi.fn(),
        updateSortPredictionButton: vi.fn(),
        ...overrides,
    };
}

// PR #1 review #1: one sort runs at a time, whichever owner holds it. A module's run (here the E2E fixture's id) made
// SortState.begin throw inside the AI sort's start: its flag stayed set for the session. (The similarity module's
// half: tests/modules/similarity/restore.test.js.)
describe('One sort at a time, whichever owner holds it (PR #1 review #1)', () => {
    const moduleRun = () => {
        const sorting = new SortState();
        const controller = new AbortController();
        sorting.begin('sort-probe', controller);
        return { sorting, controller };
    };

    it("the AI sort refuses with a notice, sets no flag and leaves the module's run alone", async () => {
        const { sorting, controller } = moduleRun();
        const ctx = similarityCtx({ sorting, mediaFiles: media('a', 'b'), _refuseIfNeedsRegrant: vi.fn(() => false) });
        await extract('handleSortByPrediction').call(ctx);
        expect(ctx.showNotification.mock.calls).toEqual([['⏳ A sort is in progress', 'info']]);
        expect(ctx.isPredictionSorting).toBe(false);
        expect(ctx.willChangeListener).not.toHaveBeenCalled();
        expect([sorting.owner, sorting.controller, controller.signal.aborted]).toEqual([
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
});

// The similarity kind, through the module's press: tests/modules/similarity/restore.test.js.
describe('Restore Order keeps every listed file (spec § 7, A1)', () => {
    it('AI toggle-off: snapshot order, moved files dropped, restored files appended', async () => {
        const ctx = similarityCtx({ ...screenState(), isSortedByPrediction: true });
        await extract('handleSortByPrediction').call(ctx);
        expect(names(ctx.mediaFiles)).toEqual(['a', 'c', 'd']);
        expect(ctx._onOrderChanged).toHaveBeenCalledWith('other');
        // F2: an order change makes a similarity order in flight (Show's apply) stale: the module hears will-change.
        expect(ctx.willChangeListener.mock.calls).toEqual([['restore']]);
    });

    it('Tournament entry: the same rule', () => {
        const ctx = similarityCtx({ ...screenState(), isSortedBySimilarity: true });
        extract('restoreOriginalOrderForTournament').call(ctx);
        expect(names(ctx.mediaFiles)).toEqual(['a', 'c', 'd']);
        expect(ctx.willChangeListener.mock.calls).toEqual([['tournament']]);
    });

    // T6: showMedia() returns early on isLoading, so a restore committed mid-render would leave the screen on
    // another file than the cursor. The AI toggle-off waits for render idle first, then re-checks before it commits.
    // PR #85 #21: one protocol, _restoreOriginalOrder(kind).
    describe('Restore Order waits for an in-flight render (T6)', () => {
        /** A restore-ready ctx whose `_waitForRenderIdle` runs `during(ctx)`; seq records wait/commit/render. */
        function restoreCtx(during = () => {}) {
            const seq = [];
            const ctx = similarityCtx({
                ...screenState(),
                isSortedByPrediction: true,
                _fileOpInFlight: false,
                _folderLoadInFlight: false,
                _orderGeneration: 0,
                _refuseIfFileOpInFlight: extract('_refuseIfFileOpInFlight'),
                _refuseIfFolderLoadInFlight: extract('_refuseIfFolderLoadInFlight'),
            });
            ctx._waitForRenderIdle = vi.fn(async () => {
                seq.push('wait');
                during(ctx);
                return true;
            });
            ctx._onOrderChanged = vi.fn(() => seq.push('commit'));
            ctx.showMedia = vi.fn(async () => seq.push('render'));
            return { ctx, seq };
        }

        const run = (ctx) => extract('handleSortByPrediction').call(ctx);

        it('prediction: the handler delegates to _restoreOriginalOrder with its kind', async () => {
            const { ctx } = restoreCtx();
            ctx._restoreOriginalOrder = vi.fn(async () => {});
            await run(ctx);
            expect(ctx._restoreOriginalOrder.mock.calls).toEqual([['prediction']]);
        });

        it('prediction: Restore Order waits for an in-flight render, then restores and renders', async () => {
            const { ctx, seq } = restoreCtx();
            await run(ctx);
            expect(seq).toEqual(['wait', 'commit', 'render']);
            expect(names(ctx.mediaFiles)).toEqual(['a', 'c', 'd']);
            expect(ctx.isSortedByPrediction).toBe(false);
            expect(ctx.currentIndex).toBe(0);
            // The prediction kind also resets the compare pair index.
            expect(ctx.mlComparePairIndex).toBe(0);
            expect(ctx.showNotification.mock.calls).toEqual([['Restored original order', 'info']]);
            expect(ctx.updateSortPredictionButton).toHaveBeenCalledTimes(1);
            // The will-change signal stays first, ahead of the wait (F2).
            expect(ctx.willChangeListener.mock.invocationCallOrder[0]).toBeLessThan(
                ctx._waitForRenderIdle.mock.invocationCallOrder[0]
            );
        });

        // PR #85 review #2: the wait is capped. A render still running at the cap (a stranded isLoading, a long
        // JXL decode) must not be restored under: showMedia() would return early, leaving the screen on one file
        // and the cursor on another.
        it('prediction: a render still running at the cap refuses with a notice and restores nothing (#2)', async () => {
            const { ctx } = restoreCtx();
            ctx._waitForRenderIdle = vi.fn(async () => false);
            const before = ctx.mediaFiles;
            await run(ctx);
            expect(ctx.mediaFiles).toBe(before);
            expect(ctx.isSortedByPrediction).toBe(true);
            expect(ctx._onOrderChanged).not.toHaveBeenCalled();
            expect(ctx.showMedia).not.toHaveBeenCalled();
            expect(ctx.showNotification.mock.calls).toEqual([['Wait for the file to finish loading', 'info']]);
        });

        // Each change lands during the wait.
        const changes = {
            'the path already restored': [(ctx) => (ctx.isSortedByPrediction = false), null],
            // A module's run (the similarity module's forced re-sort): core reads any owner's run (PR #1 review #2).
            'a forced re-sort started': [(ctx) => (ctx.isComputingHashes = true), null],
            // The re-sort chip (handleSortByPrediction({ resort: true })) can start an AI sort during the wait.
            'an AI sort started': [(ctx) => (ctx.isPredictionSorting = true), null],
            'Tournament mode': [(ctx) => (ctx.isTournamentMode = true), null],
            'a file action': [(ctx) => (ctx._fileOpInFlight = true), 'Wait for the move to finish'],
            'a folder load': [(ctx) => (ctx._folderLoadInFlight = true), 'Wait for the folder to finish loading'],
            // Fix round 1: an order committed during the wait, with every flag back to clear (a folder load that
            // finished, a cache-hit similarity sort whose finally released its run).
            'an order change (every flag clear)': [(ctx) => ctx._orderGeneration++, null],
            // The reviewer's scenario: during the wait, a cache-hit similarity sort commits over the order on screen
            // and snapshots it as originalMediaFiles. Restoring to that snapshot would restore the sorted order.
            'a similarity sort committed': [
                (ctx) => {
                    ctx._orderGeneration++;
                    ctx.isSortedBySimilarity = true;
                    ctx.originalMediaFiles = [...ctx.mediaFiles];
                },
                null,
            ],
        };

        it.each(Object.keys(changes))(
            'prediction: %s during the wait restores nothing and renders nothing',
            async (key) => {
                const [change, notice] = changes[key];
                const { ctx } = restoreCtx(change);
                const before = ctx.mediaFiles;
                await run(ctx);
                expect(ctx._waitForRenderIdle).toHaveBeenCalledOnce();
                expect(ctx.mediaFiles).toBe(before);
                expect(ctx._onOrderChanged).not.toHaveBeenCalled();
                expect(ctx.showMedia).not.toHaveBeenCalled();
                if (notice) {
                    expect(ctx.showNotification.mock.calls).toEqual([[notice, 'info']]);
                } else {
                    expect(ctx.showNotification).not.toHaveBeenCalled();
                }
            }
        );
    });
});

// R-F3b: a CLIP sort's Cancel reaches core's extraction (the kickoff, which runs for minutes on a folder without
// vectors) through the signal the run hands it (features.extract; the module's side: tests/modules/similarity/
// run.test.js). These run the real kickoff with a signal, against stubbed cache, model and extraction.
describe("an abort reaches the kickoff's extraction (R-F3b)", () => {
    const kickoff = extract('kickoffBackgroundExtractionIfEnabled');

    function realKickoffCtx(overrides = {}) {
        return {
            enableClipFeatures: true,
            mediaFiles: media('a', 'b', 'c'),
            featureWorkers: [{}],
            clipWorkerReady: true,
            showNotification: vi.fn(),
            initClipModel: vi.fn(async () => {}),
            loadFeatureCache: vi.fn(async () => {}),
            clipVectorsNeedExtraction: () => false,
            startBackgroundFeatureExtraction: vi.fn(async () => {}),
            cancelBackgroundExtraction: vi.fn(),
            _scheduleClipUnload: vi.fn(),
            ...overrides,
        };
    }

    it('(a) an abort during the cache load starts no extraction', async () => {
        const controller = new AbortController();
        const ctx = realKickoffCtx({
            loadFeatureCache: vi.fn(async () => {
                controller.abort(); // the Sort button's Cancel press
            }),
        });
        await kickoff.call(ctx, { signal: controller.signal });
        expect(ctx.loadFeatureCache).toHaveBeenCalledWith({ signal: controller.signal });
        expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();
    });

    it('(b) an abort during the extraction cancels it at once', async () => {
        const controller = new AbortController();
        let finishExtraction;
        const ctx = realKickoffCtx({
            clipVectorsNeedExtraction: () => false,
            startBackgroundFeatureExtraction: vi.fn(() => {
                const extraction = new Promise((resolve) => {
                    finishExtraction = resolve;
                });
                controller.abort();
                return extraction;
            }),
        });
        // cancelBackgroundExtraction stops the loop: the extraction then settles.
        ctx.cancelBackgroundExtraction = vi.fn(() => finishExtraction());
        const done = kickoff.call(ctx, { signal: controller.signal });
        const settled = await settledWithin(done, 200);
        finishExtraction(); // lets an unfixed kickoff finish, so a RED run does not leak
        await done;
        expect(settled).toBe('settled');
        expect(ctx.cancelBackgroundExtraction).toHaveBeenCalledOnce();
    });

    it('(c) a run made stale during the kickoff (its signal aborted by the will-change) starts no extraction and says nothing', async () => {
        const controller = new AbortController();
        const ctx = realKickoffCtx({
            loadFeatureCache: vi.fn(async () => {
                controller.abort(); // loadFolder: the module's will-change listener aborts the computing run
            }),
        });
        await kickoff.call(ctx, { signal: controller.signal });
        expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();
        expect(ctx.showNotification.mock.calls.filter((c) => /cancelled|Error/.test(c[0]))).toEqual([]);
    });
});

describe('showNotification: sticky (spec D3)', () => {
    // Vitest runs in node: this block stands up the few DOM pieces the notifier touches. Since v2 P1a the body is
    // core/notifications.js's Notifier.show, and MediaViewer.showNotification delegates to it.
    let savedDocument;
    let savedSetTimeout;
    let timers;

    function el(tag) {
        const listeners = {};
        const node = {
            tag,
            className: '',
            textContent: '',
            title: '',
            style: {},
            children: [],
            parentNode: null,
            appendChild(child) {
                child.parentNode = node;
                node.children.push(child);
                return child;
            },
            remove() {
                if (node.parentNode) {
                    node.parentNode.children = node.parentNode.children.filter((c) => c !== node);
                    node.parentNode = null;
                }
            },
            addEventListener(type, fn) {
                (listeners[type] ??= []).push(fn);
            },
            click() {
                for (const fn of listeners.click ?? []) {
                    fn({ stopPropagation() {} });
                }
            },
        };
        return node;
    }

    function container() {
        const c = el('div');
        const classes = (n) => n.className.split(' ');
        c.querySelectorAll = (selector) => {
            const all = c.children;
            if (selector === '.notification:not(.sticky)') {
                return all.filter((n) => !classes(n).includes('sticky'));
            }
            if (selector === '.notification.info:not(.sticky)') {
                return all.filter((n) => !classes(n).includes('sticky') && classes(n).includes('info'));
            }
            if (selector === '.notification') {
                return all;
            }
            if (selector === '.notification.info') {
                return all.filter((n) => classes(n).includes('info'));
            }
            throw new Error(`unexpected selector ${selector}`);
        };
        return c;
    }

    beforeEach(() => {
        savedDocument = globalThis.document;
        savedSetTimeout = globalThis.setTimeout;
        timers = [];
        globalThis.document = { createElement: (tag) => el(tag) };
        globalThis.setTimeout = (fn, ms) => {
            timers.push({ fn, ms });
            return timers.length;
        };
    });
    afterEach(() => {
        globalThis.document = savedDocument;
        globalThis.setTimeout = savedSetTimeout;
    });

    const notifierOn = (c, autoCloseErrors = true) =>
        new Notifier({ container: c, autoCloseErrors: () => autoCloseErrors });

    it('returns its element; a sticky one has the class, no auto-close, and survives both prunes', () => {
        const notifier = notifierOn(container());
        const callback = vi.fn();
        const sticky = notifier.show('Similarity order ready', 'success', {
            sticky: true,
            actionButton: 'Show',
            actionCallback: callback,
        });
        expect(sticky.className).toBe('notification success sticky');
        expect(timers).toEqual([]); // no auto-close
        for (let i = 0; i < 6; i++) {
            notifier.show(`info ${i}`, 'info');
        }
        for (let i = 0; i < 6; i++) {
            notifier.show(`ok ${i}`, 'success');
        }
        expect(notifier.container.children).toContain(sticky);

        // The action button runs the callback and leaves the notification open.
        timers = [];
        const actionBtn = sticky.children.find((c) => c.className === 'notification-action');
        actionBtn.click();
        expect(callback).toHaveBeenCalledOnce();
        expect(timers).toEqual([]);

        // × still closes it.
        const closeBtn = sticky.children.find((c) => c.className === 'notification-close');
        closeBtn.click();
        const close = timers.find((t) => t.ms === 300);
        expect(close).toBeDefined();
        close.fn();
        expect(notifier.container.children).not.toContain(sticky);
    });

    // PR #104 review round 1, #3: a refused Remove closed the load-error toast the spec keeps for another click.
    it('a non-sticky notification stays when its action returns false, and closes otherwise', () => {
        const actionOf = (n) => n.children.find((c) => c.className === 'notification-action');
        const refused = notifierOn(container(), false).show('Failed to load image: a.png', 'error', {
            actionButton: 'Remove',
            actionCallback: () => false,
        });
        actionOf(refused).click();
        expect(timers).toEqual([]);
        const done = notifierOn(container(), false).show('Failed to load image: b.png', 'error', {
            actionButton: 'Remove',
            actionCallback: () => undefined,
        });
        actionOf(done).click();
        expect(timers.map((t) => t.ms)).toEqual([300]);
    });

    it('a non-sticky notification is returned too and still auto-closes', () => {
        const n = notifierOn(container()).show('hello', 'success');
        expect(n.className).toBe('notification success');
        expect(timers.map((t) => t.ms)).toEqual([2000]);
    });

    it('reads the auto-close-errors setting at each show, not once', () => {
        let autoClose = false;
        const notifier = new Notifier({ container: container(), autoCloseErrors: () => autoClose });
        notifier.show('kept', 'error');
        expect(timers).toEqual([]);
        autoClose = true;
        notifier.show('closes', 'error');
        expect(timers.map((t) => t.ms)).toEqual([8000]);
    });

    it('MediaViewer.showNotification hands every call to the notifier and returns its element', () => {
        const element = {};
        const ctx = { notifier: { show: vi.fn(() => element) } };
        const options = { sticky: true };
        expect(extract('showNotification').call(ctx, 'm', 'warning', options)).toBe(element);
        expect(ctx.notifier.show).toHaveBeenCalledWith('m', 'warning', options);
    });
});

// PR #85 review #10: the kickoff's early return after the model load skipped the extraction, whose tail holds
// this path's only _scheduleClipUnload(). initClipModel had cleared any pending unload and the similarity run holds
// no lease, so a Cancel or folder switch during the load pinned the model for the session.
describe('kickoff: an abort during the model load re-arms the CLIP unload (#10)', () => {
    const kickoff = extract('kickoffBackgroundExtractionIfEnabled');

    function kickoffCtx(overrides = {}) {
        return {
            enableClipFeatures: true,
            mediaFiles: media('a'),
            featureWorkers: [{}],
            clipWorkerReady: false,
            showNotification: vi.fn(),
            loadFeatureCache: vi.fn(async () => {}),
            initClipModel: vi.fn(async () => {}),
            clipVectorsNeedExtraction: () => false,
            startBackgroundFeatureExtraction: vi.fn(async () => {}),
            cancelBackgroundExtraction: vi.fn(),
            _scheduleClipUnload: vi.fn(),
            ...overrides,
        };
    }

    it('an abort during initClipModel schedules the unload and starts no extraction', async () => {
        const controller = new AbortController();
        const ctx = kickoffCtx({ initClipModel: vi.fn(async () => controller.abort()) });
        await kickoff.call(ctx, { signal: controller.signal });
        expect(ctx._scheduleClipUnload).toHaveBeenCalledOnce();
        expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();

        // Without an abort, unchanged: the extraction runs, and its own tail arms the unload.
        const live = kickoffCtx();
        await kickoff.call(live, { signal: new AbortController().signal });
        expect(live.startBackgroundFeatureExtraction).toHaveBeenCalledOnce();
        expect(live._scheduleClipUnload).not.toHaveBeenCalled();

        // The return after the cache load cleared no timer: it schedules nothing.
        const early = new AbortController();
        const cacheAbort = kickoffCtx({ loadFeatureCache: vi.fn(async () => early.abort()) });
        await kickoff.call(cacheAbort, { signal: early.signal });
        expect(cacheAbort.initClipModel).not.toHaveBeenCalled();
        expect(cacheAbort._scheduleClipUnload).not.toHaveBeenCalled();
    });
});

// PR #85 review #7: switchMode refuses a running sort only before enterTournamentMode's state-read await. Start and
// Continue re-check it, and restore the folder order again, since an order may have committed while the modal was
// open (the engine would otherwise be built from a sorted list).
describe('Tournament Start and Continue re-check the sort (#7)', () => {
    const showConfig = extract('showTournamentConfigModal');
    const showContinue = extract('showTournamentContinuePrompt');
    const restoreForTournament = extract('restoreOriginalOrderForTournament');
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
            replaceChildren: vi.fn(),
            append: vi.fn(),
            focus: vi.fn(),
            click: vi.fn(),
        });
        els = {};
        globalThis.document = { getElementById: (id) => (els[id] ??= el()), createElement: () => el() };
    });
    afterEach(() => {
        globalThis.document = savedDocument;
    });

    /** On screen: [c, a, d] sorted; the folder order restores to [a, c, d]. `seen` records the list at build. */
    function tournamentCtx(overrides = {}) {
        const seen = [];
        const ctx = similarityCtx({
            ...screenState(),
            baseFolderPath: '/f',
            predictionScores: new Map(),
            restoreOriginalOrderForTournament: restoreForTournament,
            mediaContainer: { classList: { add: vi.fn() } },
            setSortControlsVisible: vi.fn(),
            tournamentChrome: [],
            showTournamentPair: vi.fn(async () => {}),
            _enterResumedTournamentUI: vi.fn(async () => {}),
            switchMode: vi.fn(),
            _applyModeSwitch: vi.fn(async () => {}),
            _tournamentEntering: null,
            _setModeHighlight: vi.fn(),
            _endTournamentEntry: extract('_endTournamentEntry'),
            ...overrides,
        });
        ctx.tournament = {
            handleStartClick: vi.fn(async () => {
                seen.push(names(ctx.mediaFiles));
                return true;
            }),
            handleResumeReconciled: vi.fn(async () => {
                seen.push(names(ctx.mediaFiles));
                return { ok: true, removedCount: 0 };
            }),
            validateStateFile: () => ({ valid: true, removed: [], added: [] }),
            handleDiscard: vi.fn(async () => {}),
        };
        return { ctx, seen };
    }

    const state = { createdAt: Date.now(), gamesPlayed: 0, files: ['/f/a', '/f/c'], options: { rounds: 3 } };
    const paths = {
        Start: {
            open: (ctx) => showConfig.call(ctx),
            press: () => els.tournamentConfigStart.onclick(),
            modal: 'tournamentConfigModal',
            build: (ctx) => ctx.tournament.handleStartClick,
        },
        Continue: {
            open: (ctx) => showContinue.call(ctx, state, state.files),
            press: () => els.tournamentResumeAccept.onclick(),
            modal: 'tournamentResumeModal',
            build: (ctx) => ctx.tournament.handleResumeReconciled,
        },
    };

    it.each([
        ['Start', 'isComputingHashes'],
        ['Start', 'isPredictionSorting'],
        ['Continue', 'isComputingHashes'],
        ['Continue', 'isPredictionSorting'],
    ])('%s while a sort runs (%s) says wait, leaves the modal open and starts no tournament', async (which, flag) => {
        const { ctx } = tournamentCtx();
        paths[which].open(ctx);
        ctx[flag] = true; // a sort started while the modal was open (Tab, Tab, Enter on the Sort button)
        await paths[which].press();
        expect(ctx.showNotification.mock.calls).toEqual([['Wait for the sort to finish', 'info']]);
        expect(paths[which].build(ctx)).not.toHaveBeenCalled();
        expect(els[paths[which].modal].style.display).toBe('flex');
        expect(ctx.isTournamentMode).toBe(false);
    });

    // PR #1 review #1: another module's run counts too.
    it.each(['Start', 'Continue'])(
        "%s while another module's run is on says wait and starts no tournament",
        async (which) => {
            const { ctx } = tournamentCtx();
            paths[which].open(ctx);
            const sorting = new SortState();
            sorting.begin('sort-probe', new AbortController());
            Object.defineProperty(ctx, 'sorting', { value: sorting });
            await paths[which].press();
            expect(ctx.showNotification.mock.calls).toEqual([['Wait for the sort to finish', 'info']]);
            expect(paths[which].build(ctx)).not.toHaveBeenCalled();
            expect(els[paths[which].modal].style.display).toBe('flex');
        }
    );

    it.each(['Start', 'Continue'])(
        '%s after an order committed behind the modal builds the tournament from the folder order',
        async (which) => {
            const { ctx, seen } = tournamentCtx();
            paths[which].open(ctx);
            ctx.isSortedBySimilarity = true; // a similarity run committed while the modal was open
            await paths[which].press();
            expect(seen).toEqual([['a', 'c', 'd']]);
            expect(ctx.isSortedBySimilarity).toBe(false);
        }
    );
});
