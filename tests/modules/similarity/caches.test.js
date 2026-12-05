// The similarity module's two folder caches over the module's folder-file store (v2 P1b plan Tasks 10–11). Moved from
// tests/media-viewer-utils.test.js ("loadHashCache keeps only well-formed hashes", "folder-explicit cache I/O", "the sort
// cache treats a non-object file as empty", "saveHashCache merges into the file it writes", "saveHashCache merges once
// per folder"), the folder now a visit and the file main's store; and Task 10 Step 1's read rules (design § 5.2): a file
// that does not parse is recomputed and overwritten, any other unreadable read is never saved over and the run's save
// warns once, and a read whose visit ended loads nothing.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { similarityHarness, runHarness as makeRunHarness, media, FOLDER } from './harness.js';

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

const HASH = '.hash_cache.json';
const SORT = '.sort_cache.json';

async function cacheHarness() {
    h = await similarityHarness({ files: media('a.jpg', 'b.jpg') });
    return h;
}
/** The next read of `name` answers `reply`. */
const readOnce = (name, reply) =>
    h.store.read.mockImplementationOnce(async (owner, folder, n) => {
        expect(n).toBe(name);
        return typeof reply === 'function' ? reply(owner, folder, n) : reply;
    });
const writesOf = (name) => h.store.write.mock.calls.filter((c) => c[2] === name);
const notices = () => h.viewer.showNotification.mock.calls;

describe('loadHashCache keeps only well-formed hashes (G1)', () => {
    it('drops non-string, non-binary and oversized values, keeping real hashes', async () => {
        await cacheHarness();
        const good = '01'.repeat(128);
        h.store.set(FOLDER, HASH, {
            'a.jpg': good,
            'b.jpg': { length: 1e300 },
            'c.jpg': 1e300,
            'd.jpg': ['0', '1'],
            'e.jpg': '<b data-probe="1">7</b>',
            'f.jpg': '0'.repeat(5000),
            'g.jpg': '',
            'h.jpg': null,
        });
        const count = await h.mod.loadHashCache(h.visit);
        expect([...h.mod.perceptualHashes.entries()]).toEqual([['/f/a.jpg', good]]);
        expect(count).toBe(1);
    });
});

// G2 PR 1 (spec § 6.4): the hash and sort cache I/O names its visit, so a run that outlives its folder can never read
// one folder's cache into another or write one folder's entries into another's file.
describe('visit-explicit cache I/O (G2 PR 1, T3)', () => {
    it('loadHashCache loads nothing when the visit ended during the read', async () => {
        await cacheHarness();
        const visit = h.visit;
        let before;
        readOnce(HASH, () => {
            h.host.beginVisit('/g'); // loadFolder for /g, during the read
            before = new Map([['/g/x.jpg', '0101']]);
            h.mod.perceptualHashes = before; // the new folder's hashes
            return { status: 'ok', value: { 'a.jpg': '0101' }, recovered: false };
        });
        const count = await h.mod.loadHashCache(visit);
        expect(h.mod.perceptualHashes).toBe(before);
        expect([...h.mod.perceptualHashes.entries()]).toEqual([['/g/x.jpg', '0101']]);
        expect(count).toBe(0);
    });

    it('saveHashCache writes nothing for a visit that has ended', async () => {
        await cacheHarness();
        const old = h.visit;
        h.host.beginVisit('/g');
        h.mod.perceptualHashes = new Map([['/g/a.jpg', '0101']]);
        expect(await h.mod.saveHashCache(old)).toBeNull();
        expect(h.store.read).not.toHaveBeenCalled();
        expect(h.store.write).not.toHaveBeenCalled();
    });

    it('saveSortCache reads and writes the folder of the visit it was given', async () => {
        await cacheHarness();
        await h.mod.saveSortCache('vptree', ['/f/a.jpg', '/f/b.jpg'], '/f/a.jpg', h.visit);
        expect(h.store.read).toHaveBeenCalledWith('similarity', '/f', SORT);
        expect(writesOf(SORT)).toHaveLength(1);
        expect(writesOf(SORT)[0][1]).toBe('/f');
    });

    // C9 (Task 9 ruling): the store refuses a write after its visit, so a save whose visit ended during its read
    // writes nothing (before v2 it wrote to the folder just left) and warns nothing in the folder open now.
    it('saveSortCache whose visit ended during its read writes nothing and warns nothing', async () => {
        await cacheHarness();
        const visit = h.visit;
        readOnce(SORT, () => {
            h.host.beginVisit('/g');
            return { status: 'absent' };
        });
        await h.mod.saveSortCache('vptree', ['/f/a.jpg'], '/f/a.jpg', visit);
        expect(h.store.write).not.toHaveBeenCalled();
        expect(notices()).toEqual([]);
    });

    // M4: loadSortCache names its visit like the others, and returns nothing once that visit has ended.
    it('loadSortCache reads the folder it was given and returns nothing when the visit ended during the read', async () => {
        await cacheHarness();
        const entry = { algorithm: 'vptree', sortedPaths: ['a.jpg'] };
        h.store.set(FOLDER, SORT, { vptree: entry });
        expect(await h.mod.loadSortCache('vptree', h.visit)).toEqual(entry);
        expect(h.store.read).toHaveBeenCalledWith('similarity', '/f', SORT);

        const visit = h.visit;
        readOnce(SORT, () => {
            h.host.beginVisit('/g');
            return { status: 'ok', value: { vptree: entry }, recovered: false };
        });
        expect(await h.mod.loadSortCache('vptree', visit)).toBeNull();
    });
});

// PR #85 follow-up #17: .sort_cache.json is folder content, so its JSON may parse to anything. A non-object used to
// drop the save silently ([] stringifies without the property) or throw on the assignment (null, a string).
describe('the sort cache treats a non-object file as empty (PR #85 #17)', () => {
    it.each([[[]], [null], ['x']])('saveSortCache over %j on disk writes { vptree: ... }', async (onDisk) => {
        await cacheHarness();
        h.store.set(FOLDER, SORT, onDisk);
        await h.mod.saveSortCache('vptree', ['/f/a.jpg', '/f/b.jpg'], '/f/a.jpg', h.visit);
        expect(notices()).toEqual([]);
        expect(writesOf(SORT)).toHaveLength(1);
        const written = writesOf(SORT)[0][3];
        expect(Object.keys(written)).toEqual(['vptree']);
        expect(written.vptree).toMatchObject({
            algorithm: 'vptree',
            sortedPaths: ['a.jpg', 'b.jpg'],
            startFile: 'a.jpg',
        });
    });

    // PR #2 review #3 (on main too): an entry whose sortedPaths was truthy but not an array passed the load and threw
    // "not iterable" in the cached apply, failing every sort with that algorithm until a Shift+click re-sort.
    it.each([[{ length: 3 }], ['ab'], [7], [true]])(
        'loadSortCache gives no entry when sortedPaths is %j, not an array',
        async (sortedPaths) => {
            await cacheHarness();
            h.store.set(FOLDER, SORT, { vptree: { algorithm: 'vptree', sortedPaths } });
            expect(await h.mod.loadSortCache('vptree', h.visit)).toBeNull();
        }
    );

    it('loadSortCache keeps only the string names of sortedPaths', async () => {
        await cacheHarness();
        h.store.set(FOLDER, SORT, {
            vptree: { algorithm: 'vptree', sortedPaths: ['a.jpg', 7, null, { n: 1 }, 'b.jpg'], timestamp: 5 },
        });
        expect(await h.mod.loadSortCache('vptree', h.visit)).toEqual({
            algorithm: 'vptree',
            sortedPaths: ['a.jpg', 'b.jpg'],
            timestamp: 5,
        });
    });

    it("saveSortCache keeps another algorithm's entry", async () => {
        await cacheHarness();
        const mst = { algorithm: 'mst', sortedPaths: ['b.jpg'] };
        h.store.set(FOLDER, SORT, { mst });
        await h.mod.saveSortCache('vptree', ['/f/a.jpg'], null, h.visit);
        expect(writesOf(SORT)[0][3].mst).toEqual(mst);
    });

    it('deleteSortCache with null on disk does not throw, warns nothing and writes nothing', async () => {
        await cacheHarness();
        h.store.set(FOLDER, SORT, null);
        await h.mod.deleteSortCache('vptree', h.visit);
        expect(errorSpy).not.toHaveBeenCalled();
        expect(notices()).toEqual([]);
        expect(h.store.write).not.toHaveBeenCalled();
    });
});

// F5: a save that wrote only the in-memory hashes would overwrite the whole file with a partial set. saveHashCache
// merges into what the file holds (memory wins), keeping only the well-formed values loadHashCache would keep.
describe('saveHashCache merges into the file it writes (G2 PR 1, F5)', () => {
    /** One save with `onDisk` set up (a value, or a read reply), memory `memory`; returns what it wrote. */
    async function save(onDisk, memory) {
        await cacheHarness();
        if (onDisk && onDisk.status) {
            readOnce(HASH, onDisk);
        } else if (onDisk !== undefined) {
            h.store.set(FOLDER, HASH, onDisk);
        }
        // No load marked the visit merged (#20), so the save reads and merges the file.
        h.mod.perceptualHashes = new Map(memory);
        expect(await h.mod.saveHashCache(h.visit)).toBe(true);
        expect(h.store.read).toHaveBeenCalledWith('similarity', '/f', HASH);
        expect(writesOf(HASH)).toHaveLength(1);
        expect(writesOf(HASH)[0].slice(0, 3)).toEqual(['similarity', '/f', HASH]);
        expect(notices()).toEqual([]);
        return writesOf(HASH)[0][3];
    }

    it('keeps the entries on disk, overlaid by memory', async () => {
        const written = await save({ 'x.jpg': '0001', 'y.jpg': '0010' }, [
            ['/f/y.jpg', '1110'],
            ['/f/z.jpg', '0100'],
        ]);
        expect(written).toEqual({ 'x.jpg': '0001', 'y.jpg': '1110', 'z.jpg': '0100' });
    });

    it.each([
        ['there is no file', undefined],
        // Design § 5.2: a corrupt cache stays recomputable, as before v2: written over.
        ['the file does not parse', { status: 'unreadable', reason: 'does not parse' }],
        ['the file is not an object', ['0001']],
    ])('writes memory only when %s', async (_l, onDisk) => {
        const written = await save(onDisk, [['/f/z.jpg', '0100']]);
        expect(written).toEqual({ 'z.jpg': '0100' });
    });

    it('drops an existing value loadHashCache would reject', async () => {
        const written = await save(
            {
                'ok.jpg': '0101',
                'two.jpg': '2',
                'long.jpg': '0'.repeat(5000),
                'obj.jpg': { length: 1e300 },
                'empty.jpg': '',
            },
            [['/f/z.jpg', '0100']]
        );
        expect(written).toEqual({ 'ok.jpg': '0101', 'z.jpg': '0100' });
    });
});

// PR #85 follow-up #20: the merge re-read, re-parsed and re-merged the whole file on every save (24 saves on a cold
// 24k-file run, 88.7 MB written). It runs once per visit now, and its result stays in memory.
describe('saveHashCache merges once per visit (PR #85 #20)', () => {
    it('after a successful load, two saves never read the file', async () => {
        await cacheHarness();
        h.store.set(FOLDER, HASH, { 'x.jpg': '0001' });
        await h.mod.loadHashCache(h.visit);
        expect(h.mod._hashCacheMergedVisit).toBe(h.visit);
        h.store.read.mockClear();
        h.mod.perceptualHashes.set('/f/y.jpg', '0010');
        await h.mod.saveHashCache(h.visit);
        await h.mod.saveHashCache(h.visit);
        expect(h.store.read).not.toHaveBeenCalled();
        expect(writesOf(HASH)).toHaveLength(2);
        expect(writesOf(HASH)[1][3]).toEqual({ 'x.jpg': '0001', 'y.jpg': '0010' });
    });

    // PR #2 review #1: a load that found no file counts as the merge, since memory then holds all there is, so a save
    // asked for in onVisitEnd (the quit) is written at the call. A file another app window writes meanwhile is written
    // over, as after any merge.
    it('after a load that found no file, saves write memory without reading', async () => {
        await cacheHarness();
        await h.mod.loadHashCache(h.visit);
        expect(h.mod._hashCacheMergedVisit).toBe(h.visit);
        h.store.read.mockClear();
        h.mod.perceptualHashes.set('/f/y.jpg', '0010');
        expect(await h.mod.saveHashCache(h.visit)).toBe(true);
        expect(h.store.read).not.toHaveBeenCalled();
        expect(writesOf(HASH)[0][3]).toEqual({ 'y.jpg': '0010' });
    });

    it('with no load in the visit, the first save reads and merges into memory; the second does not read', async () => {
        await cacheHarness();
        h.store.set(FOLDER, HASH, { 'x.jpg': '0001', 'y.jpg': '1111' });
        h.mod.perceptualHashes.set('/f/y.jpg', '0010');
        await h.mod.saveHashCache(h.visit);
        expect(h.store.read).toHaveBeenCalledOnce();
        expect(writesOf(HASH)[0][3]).toEqual({ 'x.jpg': '0001', 'y.jpg': '0010' });
        // The disk-only entry reached memory, joined to its full path; memory won for y.
        expect([...h.mod.perceptualHashes.entries()]).toEqual([
            ['/f/y.jpg', '0010'],
            ['/f/x.jpg', '0001'],
        ]);
        expect(h.mod._hashCacheMergedVisit).toBe(h.visit);

        await h.mod.saveHashCache(h.visit);
        expect(h.store.read).toHaveBeenCalledOnce();
        expect(writesOf(HASH)[1][3]).toEqual({ 'x.jpg': '0001', 'y.jpg': '0010' });
    });

    // C9 (Task 9 ruling): before v2 the merge was still written to the folder just left; the store refuses a write
    // after its visit, so nothing is written, and the new folder's map is left alone as before.
    it("a folder change during the merge's read leaves the new folder's map alone and writes nothing", async () => {
        await cacheHarness();
        const visit = h.visit;
        h.mod.perceptualHashes = new Map([['/f/y.jpg', '0010']]);
        const newMap = new Map([['/g/q.jpg', '0110']]);
        readOnce(HASH, () => {
            h.host.beginVisit('/g'); // loadFolder for /g, during the read
            h.mod.perceptualHashes = newMap;
            return { status: 'ok', value: { 'x.jpg': '0001' }, recovered: false };
        });
        expect(await h.mod.saveHashCache(visit)).toBeNull();
        expect(h.mod.perceptualHashes).toBe(newMap);
        expect([...newMap.entries()]).toEqual([['/g/q.jpg', '0110']]);
        expect(h.mod._hashCacheMergedVisit).toBeNull();
        expect(h.store.write).not.toHaveBeenCalled();
    });

    it('a load that went stale leaves the marker as it was', async () => {
        await cacheHarness();
        const visit = h.visit;
        readOnce(HASH, () => {
            h.host.beginVisit('/g');
            h.mod._hashCacheMergedVisit = h.visit; // the new folder's own load merged meanwhile
            return { status: 'ok', value: { 'x.jpg': '0001' }, recovered: false };
        });
        await h.mod.loadHashCache(visit);
        expect(h.mod._hashCacheMergedVisit).toBe(h.visit);
        expect(h.mod._hashCacheMergedVisit).not.toBe(visit);
    });
});

// Task 10 Step 1 (design § 5.2): the read rules of the module's two cache files.
describe('the read rules (design § 5.2)', () => {
    const corrupt = { status: 'unreadable', reason: 'does not parse' };

    // It counts as the merge (PR #2 review #1): the next save writes over it without reading.
    it('a hash cache that does not parse loads as empty and is overwritten by the next save', async () => {
        await cacheHarness();
        readOnce(HASH, corrupt);
        expect(await h.mod.loadHashCache(h.visit)).toBe(0);
        expect(h.mod._hashCacheMergedVisit).toBe(h.visit);
        h.store.read.mockClear();
        h.mod.perceptualHashes.set('/f/a.jpg', '0101');
        expect(await h.mod.saveHashCache(h.visit)).toBe(true);
        expect(h.store.read).not.toHaveBeenCalled();
        expect(writesOf(HASH).map((c) => c[3])).toEqual([{ 'a.jpg': '0101' }]);
    });

    it('a sort cache that does not parse is overwritten by the next save', async () => {
        await cacheHarness();
        readOnce(SORT, corrupt);
        await h.mod.saveSortCache('vptree', ['/f/a.jpg'], '/f/a.jpg', h.visit);
        expect(writesOf(SORT)).toHaveLength(1);
        expect(Object.keys(writesOf(SORT)[0][3])).toEqual(['vptree']);
        expect(notices()).toEqual([]);
    });

    const unreadable = ['Not permitted', 'too large', '.hash_cache.json is a link'];

    it.each(unreadable)(
        'a hash cache unreadable (%s) loads as empty, is not merged and is not saved over',
        async (reason) => {
            await cacheHarness();
            readOnce(HASH, { status: 'unreadable', reason });
            expect(await h.mod.loadHashCache(h.visit)).toBe(0);
            expect(h.mod._hashCacheMergedVisit).toBeNull();
            h.mod.perceptualHashes.set('/f/a.jpg', '0101');
            readOnce(HASH, { status: 'unreadable', reason });
            expect(await h.mod.saveHashCache(h.visit)).toBe(false);
            expect(h.store.write).not.toHaveBeenCalled();
            expect(h.mod._hashCacheMergedVisit).toBeNull(); // the next save reads again
        }
    );

    it.each(unreadable)('a sort cache unreadable (%s) is not saved over, and the save warns', async (reason) => {
        await cacheHarness();
        readOnce(SORT, { status: 'unreadable', reason });
        await h.mod.saveSortCache('vptree', ['/f/a.jpg'], '/f/a.jpg', h.visit);
        expect(h.store.write).not.toHaveBeenCalled();
        expect(notices()).toEqual([['⚠️ Failed to save sort cache', 'warning', { sticky: false }]]);
    });

    it.each(unreadable)(
        'deleteSortCache over a sort cache unreadable (%s) writes nothing and warns nothing',
        async (reason) => {
            await cacheHarness();
            readOnce(SORT, { status: 'unreadable', reason });
            await h.mod.deleteSortCache('clip', h.visit);
            expect(h.store.write).not.toHaveBeenCalled();
            expect(notices()).toEqual([]);
        }
    );

    // The run treats such a hash cache as empty and hashes everything; its saves are refused, so it warns once.
    it('a run over an unreadable hash cache hashes everything, writes no hash cache and warns once', async () => {
        const many = Array.from({ length: 2500 }, (_, i) => `f${i}`);
        h = await makeRunHarness({ files: media(...many) });
        delete h.mod.saveHashCache;
        delete h.mod.loadHashCache;
        h.store.read.mockImplementation(async (_o, _f, name) =>
            name === HASH ? { status: 'unreadable', reason: 'Not permitted' } : { status: 'absent' }
        );
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.computePerceptualHash).toHaveBeenCalledTimes(2500);
        expect(writesOf(HASH)).toEqual([]);
        expect(notices().filter((c) => c[0] === '⚠️ Failed to save hash cache')).toEqual([
            ['⚠️ Failed to save hash cache', 'warning', { sticky: false }],
        ]);
        expect(h.lastPerf().outcome).toBe('done');
    });

    it('a run over a hash cache that does not parse hashes everything and overwrites it', async () => {
        h = await makeRunHarness();
        delete h.mod.saveHashCache;
        delete h.mod.loadHashCache;
        h.store.read.mockImplementation(async (_o, _f, name) =>
            name === HASH ? { status: 'unreadable', reason: 'does not parse' } : { status: 'absent' }
        );
        await h.mod.handleSortBySimilarity(false);
        expect(h.mod.computePerceptualHash).toHaveBeenCalledTimes(3);
        expect(writesOf(HASH).map((c) => c[3])).toEqual([{ a: '0101', b: '0101', c: '0101' }]);
        expect(notices().filter((c) => c[0] === '⚠️ Failed to save hash cache')).toEqual([]);
    });
});
