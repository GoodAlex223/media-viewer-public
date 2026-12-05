// core/order.js (v2 P1b plan Task 3): the one commit a module's order goes through, Restore Order, and the
// will-change signal. alignToLive and the user mark moved here from tests/similarity-sort.test.js unchanged (D3).
// The Restore Order cases that run through a sort's handler live beside it, each against a real OrderController: the
// AI sort's in tests/sort-glue.test.js, the similarity module's in tests/modules/similarity/restore.test.js.
import { describe, it, expect, vi } from 'vitest';
import * as Order from '../core/order.js';
import { SortState } from '../core/sorting.js';

const f = (...names) => names.map((n) => ({ name: n, path: `/f/${n}` }));
const paths = (files) => files.map((x) => x.path);
const names = (files) => files.map((x) => x.name);

describe('alignToLive', () => {
    it('keeps the order for files still listed and drops the rest', () => {
        expect(paths(Order.alignToLive(['/f/c', '/f/b', '/f/a'], f('a', 'c')))).toEqual(['/f/c', '/f/a']);
    });
    it('appends listed files the order lacks, in list order', () => {
        expect(paths(Order.alignToLive(['/f/b'], f('a', 'b', 'c')))).toEqual(['/f/b', '/f/a', '/f/c']);
    });
    it('returns the live objects', () => {
        const live = f('a', 'b');
        expect(Order.alignToLive(['/f/b', '/f/a'], live)[0]).toBe(live[1]);
    });
    it('lists a repeated path once', () => {
        expect(paths(Order.alignToLive(['/f/a', '/f/a'], f('a', 'b')))).toEqual(['/f/a', '/f/b']);
    });
    it('an empty order gives the live list; an empty live list gives []', () => {
        const live = f('a', 'b');
        const out = Order.alignToLive([], live);
        expect(paths(out)).toEqual(['/f/a', '/f/b']);
        expect(out).not.toBe(live);
        expect(Order.alignToLive(['/f/a'], [])).toEqual([]);
    });
});

describe('takeUserMark / userActedSince', () => {
    const viewer = (o = {}) => ({
        mediaFiles: f('a', 'b', 'c'),
        currentIndex: 0,
        mlComparePairIndex: 0,
        moveHistory: [],
        isCompareMode: false,
        isTournamentMode: false,
        ...o,
    });
    const acted = (before, after) => Order.userActedSince(Order.takeUserMark(before), Order.takeUserMark(after));

    it('an unchanged viewer has not acted', () => {
        expect(acted(viewer(), viewer())).toBe(false);
    });
    it.each([
        ['navigated', { currentIndex: 1 }],
        ['the file under the cursor changed', { mediaFiles: f('b', 'c') }],
        ['moved a file', { moveHistory: [{}] }],
        ['switched to compare', { isCompareMode: true }],
        ['moved through AI compare pairs', { mlComparePairIndex: 2 }],
    ])('%s → acted', (_label, change) => {
        expect(acted(viewer(), viewer(change))).toBe(true);
    });
    it('a different entry at the same history depth has acted', () => {
        expect(acted(viewer({ moveHistory: [{ id: 1 }] }), viewer({ moveHistory: [{ id: 2 }] }))).toBe(true);
    });
    it('the same history entry object has not acted', () => {
        const e = {};
        expect(acted(viewer({ moveHistory: [e] }), viewer({ moveHistory: [e] }))).toBe(false);
    });

    // PR #1 review #5: a module keeps its mark (host.order.mark()), and undo reads the history entry, so a mark holds a
    // stand-in for the entry, never the entry, and cannot be changed.
    it('a mark is frozen and holds no history entry, while identity still decides', () => {
        const e = { originalPath: '/f/x', moduleStashes: {} };
        const v = viewer({ moveHistory: [e] });
        const mark = Order.takeUserMark(v);
        expect(Object.isFrozen(mark)).toBe(true);
        expect(mark.historyTop).not.toBe(e);
        expect(Object.values(mark)).not.toContain(e);
        expect(Order.userActedSince(mark, Order.takeUserMark(v))).toBe(false);
        expect(Order.userActedSince(mark, Order.takeUserMark(viewer({ moveHistory: [{ ...e }] })))).toBe(true);
        expect(Order.takeUserMark(viewer()).historyTop).toBe(null);
    });
});

/** A viewer with what OrderController reads and calls; every await-free check passes by default. */
function fakeViewer(o = {}) {
    const label = { textContent: '' };
    return {
        mediaFiles: f('a', 'b', 'c'),
        originalMediaFiles: [],
        currentIndex: 2,
        mlComparePairIndex: 3,
        moveHistory: [],
        isCompareMode: false,
        isTournamentMode: false,
        isSortedBySimilarity: false,
        isSortedByPrediction: false,
        sorting: new SortState(), // the one sort run, any owner's (core/sorting.js)
        isPredictionSorting: false,
        _fileOpInFlight: false,
        _folderLoadInFlight: false,
        _orderGeneration: 0,
        _waitForRenderIdle: vi.fn(async () => true),
        _onOrderChanged: vi.fn(function () {
            this._orderGeneration++;
        }),
        _refuseIfFileOpInFlight: vi.fn(function () {
            return this._fileOpInFlight;
        }),
        _refuseIfFolderLoadInFlight: vi.fn(function () {
            return this._folderLoadInFlight;
        }),
        showMedia: vi.fn(async () => {}),
        showNotification: vi.fn(),
        updateSortPredictionButton: vi.fn(),
        sortSimilarityBtn: { querySelector: () => label },
        label,
        ...o,
    };
}

const live = () => true;

describe('OrderController.commit', () => {
    it('applies: the order over the live list, the snapshot, the flag, one announcement, the cursor at 0', async () => {
        const v = fakeViewer();
        const before = v.mediaFiles;
        const out = await new Order.OrderController(v).commit(['/f/c', '/f/a', '/f/b'], {
            kind: 'similarity',
            isLive: live,
        });
        expect(out).toEqual({ applied: true, committedPaths: ['/f/c', '/f/a', '/f/b'] });
        expect(names(v.mediaFiles)).toEqual(['c', 'a', 'b']);
        expect(v.mediaFiles[0]).toBe(before[2]); // the live objects
        expect(v.originalMediaFiles).toEqual(before);
        expect(v.originalMediaFiles).not.toBe(before);
        expect(v.isSortedBySimilarity).toBe(true);
        expect(v._onOrderChanged.mock.calls).toEqual([['other']]);
        expect(v.currentIndex).toBe(0);
    });

    it('a file moved since is dropped and a file the order lacks is appended', async () => {
        const v = fakeViewer({ mediaFiles: f('a', 'c', 'd') });
        const out = await new Order.OrderController(v).commit(['/f/c', '/f/b', '/f/a'], {
            kind: 'similarity',
            isLive: live,
        });
        expect(out.committedPaths).toEqual(['/f/c', '/f/a', '/f/d']);
    });

    it('keeps an existing snapshot when the list is already sorted (a forced re-sort)', async () => {
        const original = f('a', 'b', 'c');
        const v = fakeViewer({
            isSortedBySimilarity: true,
            originalMediaFiles: original,
            mediaFiles: f('b', 'a', 'c'),
        });
        await new Order.OrderController(v).commit(['/f/c', '/f/b', '/f/a'], { kind: 'similarity', isLive: live });
        expect(v.originalMediaFiles).toBe(original);
    });

    // Each decline writes nothing: not the list, the snapshot, the flag, the cursor, nor an announcement.
    function expectNothingWritten(v, before) {
        expect(v.mediaFiles).toBe(before);
        expect(v.originalMediaFiles).toEqual([]);
        expect(v.isSortedBySimilarity).toBe(false);
        expect(v.currentIndex).toBe(2);
        expect(v._onOrderChanged).not.toHaveBeenCalled();
    }

    it.each([
        ['stale: isLive turned false during the wait', 'stale', {}, (v, s) => (s.live = false)],
        ['tournament', 'tournament', { isTournamentMode: true }],
        ['a file action', 'busy', { _fileOpInFlight: true }],
        ['a folder load', 'busy', { _folderLoadInFlight: true }],
        ['an empty list', 'empty', { mediaFiles: [] }],
    ])('declines on %s', async (_label, reason, overrides, during = () => {}) => {
        const state = { live: true };
        const v = fakeViewer(overrides);
        v._waitForRenderIdle = vi.fn(async () => {
            during(v, state);
            return true;
        });
        const before = v.mediaFiles;
        const out = await new Order.OrderController(v).commit(['/f/c'], {
            kind: 'similarity',
            isLive: () => state.live,
        });
        expect(out).toEqual({ applied: false, reason });
        if (reason === 'empty') {
            expect(v.mediaFiles).toBe(before);
            expect(v._onOrderChanged).not.toHaveBeenCalled();
        } else {
            expectNothingWritten(v, before);
        }
    });

    it("declines 'acted' when the user moved since the mark", async () => {
        const v = fakeViewer();
        const mark = Order.takeUserMark(v);
        v._waitForRenderIdle = vi.fn(async () => {
            v.currentIndex = 1; // navigated during the wait
            return true;
        });
        const before = v.mediaFiles;
        const out = await new Order.OrderController(v).commit(['/f/c'], { kind: 'similarity', mark, isLive: live });
        expect(out).toEqual({ applied: false, reason: 'acted' });
        expect(v.mediaFiles).toBe(before);
        expect(v._onOrderChanged).not.toHaveBeenCalled();
    });

    it("declines 'busy' when the render did not settle within the wait's cap", async () => {
        const v = fakeViewer({ _waitForRenderIdle: vi.fn(async () => false) });
        const before = v.mediaFiles;
        expect(await new Order.OrderController(v).commit(['/f/c'], { kind: 'similarity', isLive: live })).toEqual({
            applied: false,
            reason: 'busy',
        });
        expectNothingWritten(v, before);
    });

    // PR #1 review #9: a missing isLive once failed only after the render-idle wait, as "isLive is not a function".
    it.each([[undefined], ['yes']])('refuses isLive %o at the call, before the wait', async (isLive) => {
        const v = fakeViewer();
        await expect(new Order.OrderController(v).commit(['/f/c'], { kind: 'similarity', isLive })).rejects.toThrow(
            'order.commit: isLive must be a function'
        );
        expect(v._waitForRenderIdle).not.toHaveBeenCalled();
    });

    // PR #1 review #4: a module's files.onOrderChanged listener reads host.files.current(), so the cursor is final
    // when the order is announced.
    it('the cursor is at 0 when the order is announced', async () => {
        const v = fakeViewer();
        const seen = [];
        v._onOrderChanged = vi.fn(() => seen.push(v.currentIndex));
        await new Order.OrderController(v).commit(['/f/c', '/f/a', '/f/b'], { kind: 'similarity', isLive: live });
        expect(seen).toEqual([0]);
    });

    // Today's order of checks: stale first; an emptied list ends quietly before 'acted' (F1); 'acted' before an
    // unsettled render.
    it('checks stale before anything else, empty before acted, and acted before an unsettled render', async () => {
        const stale = fakeViewer({ isTournamentMode: true, _fileOpInFlight: true });
        expect(
            (await new Order.OrderController(stale).commit([], { kind: 'similarity', isLive: () => false })).reason
        ).toBe('stale');
        const emptied = fakeViewer({ mediaFiles: [] });
        const mark = Order.takeUserMark(fakeViewer());
        expect(
            (await new Order.OrderController(emptied).commit([], { kind: 'similarity', mark, isLive: live })).reason
        ).toBe('empty');
        const both = fakeViewer({ _waitForRenderIdle: vi.fn(async () => false) });
        const mark2 = Order.takeUserMark(fakeViewer({ currentIndex: 0 }));
        expect(
            (await new Order.OrderController(both).commit([], { kind: 'similarity', mark: mark2, isLive: live })).reason
        ).toBe('acted');
    });

    // No await from the end of the wait to the end of the commit: a change queued right behind the wait's own
    // resumption must land after the commit, never between a check and the write it guards.
    it('runs from the wait to the commit with no await in between', async () => {
        const v = fakeViewer();
        v._waitForRenderIdle = vi.fn(async () => {
            queueMicrotask(() => queueMicrotask(() => (v.isTournamentMode = true)));
            return true;
        });
        const out = await new Order.OrderController(v).commit(['/f/c', '/f/b', '/f/a'], {
            kind: 'similarity',
            isLive: live,
        });
        expect(out.applied).toBe(true);
        expect(v.isTournamentMode).toBe(true); // the change did land, after the commit
    });
});

describe('OrderController will-change signal', () => {
    it('calls every listener synchronously, in order, with the reason', () => {
        const order = new Order.OrderController(fakeViewer());
        const seen = [];
        order.onWillChange((r) => seen.push(['first', r]));
        order.onWillChange((r) => seen.push(['second', r]));
        order.willChange('folder');
        expect(seen).toEqual([
            ['first', 'folder'],
            ['second', 'folder'],
        ]);
    });

    it('a throwing listener is logged and the next one still runs', () => {
        const order = new Order.OrderController(fakeViewer());
        const seen = [];
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            order.onWillChange(() => {
                throw new Error('boom');
            });
            order.onWillChange((r) => seen.push(r));
            order.willChange('restore');
            expect(seen).toEqual(['restore']);
            expect(errorSpy).toHaveBeenCalledOnce();
        } finally {
            errorSpy.mockRestore();
        }
    });

    it('the disposer removes its listener', () => {
        const order = new Order.OrderController(fakeViewer());
        const fn = vi.fn();
        const dispose = order.onWillChange(fn);
        dispose();
        order.willChange('ai-sort');
        expect(fn).not.toHaveBeenCalled();
    });
});

describe('OrderController.current and originalOverLive', () => {
    it.each([
        [{}, 'folder'],
        [{ isSortedBySimilarity: true }, 'similarity'],
        [{ isSortedByPrediction: true }, 'prediction'],
    ])('%o → %s', (flags, kind) => {
        expect(new Order.OrderController(fakeViewer(flags)).current()).toBe(kind);
    });

    it('the snapshot order over the files still listed, then files restored since', () => {
        const v = fakeViewer({ mediaFiles: f('c', 'a', 'd'), originalMediaFiles: f('a', 'b', 'c') });
        expect(names(new Order.OrderController(v).originalOverLive())).toEqual(['a', 'c', 'd']);
    });
});

describe('OrderController.restore', () => {
    it.each([
        ['similarity', 'isSortedBySimilarity', ['📋 Restored original order', 'success'], 3],
        ['prediction', 'isSortedByPrediction', ['Restored original order', 'info'], 0],
    ])(
        '%s: will-change before the wait, then the commit, the render and its notice',
        async (kind, flag, notice, pair) => {
            const v = fakeViewer({ mediaFiles: f('c', 'a', 'd'), originalMediaFiles: f('a', 'b', 'c'), [flag]: true });
            const seq = [];
            v._waitForRenderIdle = vi.fn(async () => {
                seq.push('wait');
                return true;
            });
            v._onOrderChanged = vi.fn(() => seq.push('commit'));
            v.showMedia = vi.fn(async () => seq.push('render'));
            const order = new Order.OrderController(v);
            order.onWillChange((r) => seq.push(`willChange:${r}`));
            await order.restore(kind);
            expect(seq).toEqual(['willChange:restore', 'wait', 'commit', 'render']);
            expect(names(v.mediaFiles)).toEqual(['a', 'c', 'd']);
            expect(v[flag]).toBe(false);
            expect(v.currentIndex).toBe(0);
            expect(v.mlComparePairIndex).toBe(pair);
            expect(v.showNotification.mock.calls).toEqual([notice]);
            expect(v.updateSortPredictionButton).toHaveBeenCalledTimes(kind === 'prediction' ? 1 : 0);
            // Core writes no label: the similarity module's follows _onOrderChanged (v2 P1b PR 2).
            expect(v.label.textContent).toBe('');
        }
    );

    // The kinds core knows (v2 P1b): a module's order is 'similarity' (commit refuses any other), the AI sort's is
    // 'prediction'. An unknown kind must not be read as one of them.
    it('refuses a kind it does not know, before signalling or waiting', async () => {
        const v = fakeViewer({ isSortedBySimilarity: true });
        const order = new Order.OrderController(v);
        const heard = vi.fn();
        order.onWillChange(heard);
        await expect(order.restore('sort-probe')).rejects.toThrow('order.restore: unknown kind sort-probe');
        expect(heard).not.toHaveBeenCalled();
        expect(v._waitForRenderIdle).not.toHaveBeenCalled();
    });

    it.each([
        ['similarity', 3],
        ['prediction', 0],
    ])('%s: the cursor and the pair are final when the order is announced (PR #1 review #4)', async (kind, pair) => {
        const flag = kind === 'similarity' ? 'isSortedBySimilarity' : 'isSortedByPrediction';
        const v = fakeViewer({ mediaFiles: f('c', 'a'), originalMediaFiles: f('a', 'c'), [flag]: true });
        const seen = [];
        v._onOrderChanged = vi.fn(() => seen.push([v.currentIndex, v.mlComparePairIndex]));
        await new Order.OrderController(v).restore(kind);
        expect(seen).toEqual([[0, pair]]);
    });

    // PR #1 review round 2: the re-check after the wait read only the similarity sort's flag, so a module's run that
    // began during the wait let the restore commit under it. It reads any owner's run.
    it.each(['similarity', 'prediction'])(
        "%s: restores nothing when a module's run began during the wait",
        async (kind) => {
            const flag = kind === 'similarity' ? 'isSortedBySimilarity' : 'isSortedByPrediction';
            const v = fakeViewer({ mediaFiles: f('c', 'a'), originalMediaFiles: f('a', 'c'), [flag]: true });
            v._waitForRenderIdle = vi.fn(async () => {
                v.sorting.begin('sort-probe', new AbortController());
                return true;
            });
            const before = v.mediaFiles;
            await new Order.OrderController(v).restore(kind);
            expect(v.mediaFiles).toBe(before);
            expect(v[flag]).toBe(true);
            expect(v._onOrderChanged).not.toHaveBeenCalled();
            expect(v.showMedia).not.toHaveBeenCalled();
        }
    );

    it('restores nothing when another order committed during the wait', async () => {
        const v = fakeViewer({ mediaFiles: f('c', 'a'), originalMediaFiles: f('a', 'c'), isSortedBySimilarity: true });
        v._waitForRenderIdle = vi.fn(async () => {
            v._orderGeneration++;
            return true;
        });
        const before = v.mediaFiles;
        await new Order.OrderController(v).restore('similarity');
        expect(v.mediaFiles).toBe(before);
        expect(v.showMedia).not.toHaveBeenCalled();
    });
});

describe('OrderController.restoreForTournament', () => {
    it('will-change first, then the folder order, both flags off, one announcement, cursor and pair at 0', () => {
        const v = fakeViewer({
            mediaFiles: f('c', 'a', 'd'),
            originalMediaFiles: f('a', 'b', 'c'),
            isSortedByPrediction: true,
        });
        const order = new Order.OrderController(v);
        const seq = [];
        order.onWillChange((r) => seq.push(`willChange:${r}`));
        v._onOrderChanged = vi.fn(() => seq.push('commit'));
        order.restoreForTournament();
        expect(seq).toEqual(['willChange:tournament', 'commit']);
        expect(names(v.mediaFiles)).toEqual(['a', 'c', 'd']);
        expect([v.isSortedBySimilarity, v.isSortedByPrediction]).toEqual([false, false]);
        expect([v.currentIndex, v.mlComparePairIndex]).toEqual([0, 0]);
        // Core writes no label: the similarity module's follows _onOrderChanged (v2 P1b PR 2).
        expect(v.label.textContent).toBe('');
    });

    it('the cursor and the pair are at 0 when the order is announced (PR #1 review #4)', () => {
        const v = fakeViewer({ mediaFiles: f('c', 'a'), originalMediaFiles: f('a', 'c'), isSortedBySimilarity: true });
        const seen = [];
        v._onOrderChanged = vi.fn(() => seen.push([v.currentIndex, v.mlComparePairIndex]));
        new Order.OrderController(v).restoreForTournament();
        expect(seen).toEqual([[0, 0]]);
    });

    it('leaves an unsorted list as it is', () => {
        const v = fakeViewer();
        const before = v.mediaFiles;
        new Order.OrderController(v).restoreForTournament();
        expect(v.mediaFiles).toBe(before);
    });
});
