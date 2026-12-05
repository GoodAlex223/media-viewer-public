// The placement over a cached order (insertNewFilesInSortedOrder, applyCachedSortOrder) on the module (v2 P1b plan
// Task 11; moved from tests/media-viewer-utils.test.js: "insertNewFilesInSortedOrder (algorithm-aware)" and
// "applyCachedSortOrder (algorithm threading)"). The list is the viewer's (the placement only reads it, through
// host.files.list), CLIP vectors come from core's features service, and the default liveness is the module's own run
// where it was the shared sortAbortController. Each case keeps its assertions.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fakeHashPool } from '../../hash-pool-harness.js';
import { similarityHarness } from './harness.js';

let h;
afterEach(() => {
    h?.restore();
    h = null;
});

/** A module whose placement hashes through a recorded fake pool over its own computePerceptualHash. */
async function placementHarness({ files = [], hashes = new Map(), clip = new Map() } = {}) {
    h = await similarityHarness({ files, viewer: { clipCache: clip } });
    const m = h.mod;
    m.perceptualHashes = hashes;
    m.computePerceptualHash = async () => {
        throw new Error('computePerceptualHash should not be called in CLIP path');
    };
    m.hashPools = [];
    m._createHashPool = function () {
        const pool = fakeHashPool((p) => this.computePerceptualHash(p));
        this.hashPools.push(pool);
        return pool;
    };
    return h;
}

describe('insertNewFilesInSortedOrder (algorithm-aware)', () => {
    it('CLIP path: inserts new file at cosine-nearest position when vector exists', async () => {
        // Cached order: [a, c] where a~[1,0,0,0], c~[0,1,0,0]
        // New file b with vector [0.99, 0.14, 0, 0] — very close to a (cosine 0.01), far from c (0.86)
        // The algorithm picks the j with minimum score (avg distance to neighbors).
        // j=0: prev=null, next=a, score=0.01 (1 neighbor); j=1: prev=a, next=c, score=0.435; j=2: prev=c, next=null, score=0.86.
        // j=0 wins → b prepended → [b, a, c]
        const a = { path: '/a.png' };
        const b = { path: '/b.png' };
        const c = { path: '/c.png' };
        await placementHarness({
            files: [a, c],
            clip: new Map([
                ['/a.png', new Float32Array([1, 0, 0, 0])],
                ['/b.png', new Float32Array([0.99, 0.14, 0, 0])],
                ['/c.png', new Float32Array([0, 1, 0, 0])],
            ]),
        });

        const listBefore = h.viewer.mediaFiles;
        const out = await h.mod.insertNewFilesInSortedOrder([a, c], [b], 'clip');

        // b ends up at index 0 (adjacent to a, prepended)
        expect(out.map((f) => f.path)).toEqual(['/b.png', '/a.png', '/c.png']);
        expect(h.viewer.mediaFiles).toBe(listBefore); // the order is returned, never written
    });

    it('CLIP path: appends new file at end when no CLIP vector', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const noVec = { path: '/no-vec.png' };
        await placementHarness({
            files: [a, c],
            clip: new Map([
                ['/a.png', new Float32Array([1, 0, 0, 0])],
                ['/c.png', new Float32Array([0, 1, 0, 0])],
                // /no-vec.png deliberately absent
            ]),
        });

        const listBefore = h.viewer.mediaFiles;
        const out = await h.mod.insertNewFilesInSortedOrder([a, c], [noVec], 'clip');

        expect(out.map((f) => f.path)).toEqual(['/a.png', '/c.png', '/no-vec.png']);
        expect(h.viewer.mediaFiles).toBe(listBefore);
    });

    it('hash path: regression guard — algorithm !== "clip" still uses Hamming', async () => {
        // Cached order: [a, c] with hashes — a="0000", c="1111"
        // New file b with hash "0001" — Hamming 1 from a, Hamming 3 from c.
        // Same min-score logic: j=0 score=1, j=1 score=2, j=2 score=3. j=0 wins → [b, a, c].
        const a = { path: '/a.png' };
        const b = { path: '/b.png' };
        const c = { path: '/c.png' };
        await placementHarness({
            files: [a, c],
            hashes: new Map([
                ['/a.png', '0000'],
                ['/b.png', '0001'],
                ['/c.png', '1111'],
            ]),
            // computePerceptualHash should not be called when hash already cached
        });

        const listBefore = h.viewer.mediaFiles;
        const out = await h.mod.insertNewFilesInSortedOrder([a, c], [b], 'vptree');

        expect(out.map((f) => f.path)).toEqual(['/b.png', '/a.png', '/c.png']);
        expect(h.viewer.mediaFiles).toBe(listBefore);
    });

    it('CLIP path: throws "Sorting cancelled by user" when the module\'s run is aborted before first iteration', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        await placementHarness({
            files: [a, c],
            clip: new Map([
                ['/a.png', new Float32Array([1, 0, 0, 0])],
                ['/b.png', new Float32Array([0.99, 0.14, 0, 0])],
                ['/c.png', new Float32Array([0, 1, 0, 0])],
            ]),
        });
        h.mod._runController = { signal: { aborted: true } };
        const originalMediaFiles = h.viewer.mediaFiles;

        await expect(h.mod.insertNewFilesInSortedOrder([a, c], [b], 'clip')).rejects.toThrow(
            'Sorting cancelled by user'
        );

        // The list must remain untouched (the placement never assigns it: it returns the order, and
        // _applySimilarityOrder commits it)
        expect(h.viewer.mediaFiles).toBe(originalMediaFiles);
        expect(h.viewer.mediaFiles.map((f) => f.path)).toEqual(['/a.png', '/c.png']);
    });

    it('hash path: throws "Sorting cancelled by user" when the module\'s run is aborted before first iteration', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        await placementHarness({
            files: [a, c],
            hashes: new Map([
                ['/a.png', '0000'],
                ['/b.png', '0001'],
                ['/c.png', '1111'],
            ]),
        });
        h.mod._runController = { signal: { aborted: true } };
        const originalMediaFiles = h.viewer.mediaFiles;

        await expect(h.mod.insertNewFilesInSortedOrder([a, c], [b], 'vptree')).rejects.toThrow(
            'Sorting cancelled by user'
        );

        expect(h.viewer.mediaFiles).toBe(originalMediaFiles);
        expect(h.viewer.mediaFiles.map((f) => f.path)).toEqual(['/a.png', '/c.png']);
    });

    it('hash path: yields without changing output for a batch larger than the yield interval', async () => {
        // 30 new files (> the 25-iteration yield boundary) inserted into a 2-file cached order.
        // Pure scheduling change must not alter the result: all files present exactly once,
        // cached anchors retained, and every new file placed.
        const anchorA = { path: '/a.png' };
        const anchorZ = { path: '/z.png' };
        const hashes = new Map([
            ['/a.png', '0000'],
            ['/z.png', '1111'],
        ]);
        const newFiles = [];
        for (let i = 0; i < 30; i++) {
            const p = `/n${i}.png`;
            newFiles.push({ path: p });
            // Distinct-ish 4-bit hashes so each has a defined Hamming distance.
            hashes.set(p, ((i % 16) + 16).toString(2).slice(1));
        }
        await placementHarness({ files: [anchorA, anchorZ], hashes });
        const listBefore = h.viewer.mediaFiles;

        const out = await h.mod.insertNewFilesInSortedOrder([anchorA, anchorZ], newFiles, 'vptree');

        expect(h.viewer.mediaFiles).toBe(listBefore);
        const paths = out.map((f) => f.path);
        expect(paths).toHaveLength(32);
        expect(new Set(paths).size).toBe(32); // no duplicates
        expect(paths).toContain('/a.png');
        expect(paths).toContain('/z.png');
        for (let i = 0; i < 30; i++) expect(paths).toContain(`/n${i}.png`);
    });

    // G2 PR 1 T4 (R-T4a): the top-of-iteration check alone let the last iteration's await resolve into a
    // hash write and a progress call that revives a cleared card. A stale apply would put the old folder's
    // hashes into the new folder's map (spec A6). R-T4b: an explicit isLive is the only check; with none, the
    // default reads the module's own run.
    it.each([
        ['made stale (explicit isLive)', (live) => live.stale(), true],
        ['cancelled (default isLive)', () => h.mod._runController.abort(), false],
    ])(
        'hash path: a placement %s mid-hash stores no hash and reports no progress after that point',
        async (_l, end, passIsLive) => {
            const a = { path: '/a.png' };
            const c = { path: '/c.png' };
            const b = { path: '/b.png' };
            let isLiveNow = true;
            const live = { stale: () => (isLiveNow = false) };
            let progressAtEnd = null;
            await placementHarness({
                files: [a, b, c],
                hashes: new Map([
                    ['/a.png', '0000'],
                    ['/c.png', '1111'],
                ]),
            });
            h.mod._runController = new AbortController();
            h.mod.computePerceptualHash = vi.fn(async () => {
                end(live);
                progressAtEnd = h.groups.progress.update.mock.calls.length;
                return '0001';
            });
            const listBefore = h.viewer.mediaFiles;

            const args = passIsLive ? [() => isLiveNow] : [];
            await expect(h.mod.insertNewFilesInSortedOrder([a, c], [b], 'vptree', ...args)).rejects.toThrow(
                'Sorting cancelled by user'
            );

            expect(h.mod.computePerceptualHash).toHaveBeenCalledOnce();
            expect(h.mod.perceptualHashes.has('/b.png')).toBe(false);
            expect(h.groups.progress.update.mock.calls.length).toBe(progressAtEnd);
            expect(h.viewer.mediaFiles).toBe(listBefore);
        }
    );

    it("an explicit isLive ignores an aborted run of the module's own (R-T4b)", async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        await placementHarness({
            hashes: new Map([
                ['/a.png', '0000'],
                ['/c.png', '1111'],
            ]),
        });
        const foreign = new AbortController();
        foreign.abort(); // what the default would read, unrelated to this placement
        h.mod._runController = foreign;
        h.mod.computePerceptualHash = vi.fn(async () => '0001');
        const out = await h.mod.insertNewFilesInSortedOrder([a, c], [b], 'vptree', () => true);
        expect(out.map((f) => f.path)).toEqual(['/b.png', '/a.png', '/c.png']);
        expect(h.mod.perceptualHashes.get('/b.png')).toBe('0001');
    });

    it('placement hashes the missing new files through one pool before it places any', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        const d = { path: '/d.png' };
        const e = { path: '/e.png' }; // new, but already hashed
        const seq = [];
        await placementHarness({
            hashes: new Map([
                ['/a.png', '0000'],
                ['/c.png', '1111'],
                ['/e.png', '0111'],
            ]),
        });
        h.mod.computePerceptualHash = vi.fn(async (p) => {
            seq.push(`hash ${p}`);
            if (p === '/d.png') {
                throw new Error('decode failed');
            }
            return '0001';
        });
        h.groups.progress.update.mockImplementation((p) => seq.push(`${p.phase} ${p.current}/${p.total}`));
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        let out;
        try {
            out = await h.mod.insertNewFilesInSortedOrder([a, c], [b, d, e], 'vptree', () => true);
        } finally {
            errorSpy.mockRestore();
        }
        expect(h.mod.hashPools).toHaveLength(1);
        const [pool] = h.mod.hashPools;
        expect(pool.checkCanary).toHaveBeenCalledOnce();
        expect(pool.hashFiles).toHaveBeenCalledOnce();
        // A direct caller passes no signal; the apply function passes its entry's (PR #87 review #10).
        expect(pool.hashFiles.mock.calls[0]).toEqual([['/b.png', '/d.png'], { signal: null }]);
        expect(pool.terminate).toHaveBeenCalledOnce();
        // The failure reaches the session log with its file and reason (PR #87 review #7), not the console alone:
        // through host.log.warn, under the module's source.
        expect(h.api.logError.mock.calls).toEqual([
            [{ level: 'warn', source: 'module:similarity', message: 'Hash failed: /d.png: Error: decode failed' }],
        ]);
        expect(seq).toEqual(['hash /b.png', 'hash /d.png', 'Hashing new files 2/2', 'Placing new files 3/3']);
        expect(h.mod.perceptualHashes.get('/b.png')).toBe('0001');
        expect(h.mod.perceptualHashes.has('/d.png')).toBe(false);
        // A file with no hash still goes to the end.
        expect(out.map((f) => f.path)).toEqual(['/b.png', '/a.png', '/c.png', '/e.png', '/d.png']);
    });

    it('placement makes no pool when every new file is hashed', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        await placementHarness({
            hashes: new Map([
                ['/a.png', '0000'],
                ['/b.png', '0001'],
                ['/c.png', '1111'],
            ]),
        });
        await h.mod.insertNewFilesInSortedOrder([a, c], [b], 'vptree', () => true);
        expect(h.mod.hashPools).toHaveLength(0);
    });

    // Fix round 1 (R-T5c): a placement made stale while its canary runs must not post the canary's notice into the
    // folder open now.
    it('a placement made stale during its canary check reports nothing and terminates its pool', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        let isLiveNow = true;
        await placementHarness({
            hashes: new Map([
                ['/a.png', '0000'],
                ['/c.png', '1111'],
            ]),
        });
        h.mod.computePerceptualHash = vi.fn(async () => '0001');
        h.mod._reportHashCanaryFailure = vi.fn();
        h.mod._createHashPool = function () {
            const pool = fakeHashPool((p) => this.computePerceptualHash(p), { route: 'main' });
            pool.checkCanary = vi.fn(async () => {
                isLiveNow = false; // a folder switch during the check
                return { ok: false, detail: 'pixels differ' };
            });
            this.hashPools.push(pool);
            return pool;
        };
        await expect(h.mod.insertNewFilesInSortedOrder([a, c], [b], 'vptree', () => isLiveNow)).rejects.toThrow(
            'Sorting cancelled by user'
        );
        const [pool] = h.mod.hashPools;
        expect(h.mod._reportHashCanaryFailure).not.toHaveBeenCalled();
        expect(h.viewer.showNotification).not.toHaveBeenCalled();
        expect(pool.hashFiles).not.toHaveBeenCalled();
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(h.mod.perceptualHashes.has('/b.png')).toBe(false);
        expect(h.groups.progress.update).not.toHaveBeenCalled();
    });
});

describe('applyCachedSortOrder (algorithm threading)', () => {
    // Regression guard for PR #33 review finding: cachedData.algorithm was undefined
    // because saveSortCache wasn't writing the field. This test verifies that the
    // algorithm threads correctly through applyCachedSortOrder → insertNewFilesInSortedOrder
    // for both code paths (explicit param + cache-entry field) so the CLIP branch is
    // reachable from the cache-hit path.

    // The shape main's listing gives (name = the path's basename): the names come from file.name (#22). The host's
    // path.basename throws, so a call is caught.
    async function threadingHarness(captured) {
        h = await similarityHarness({
            files: [
                { name: 'a.png', path: '/a.png' },
                { name: 'b.png', path: '/b.png' },
            ],
        });
        h.groups.path.basename = () => {
            throw new Error('applyCachedSortOrder must read file.name');
        };
        h.mod.insertNewFilesInSortedOrder = async (sortedFiles, newFiles, algorithm) => {
            captured.algorithm = algorithm;
            return [...sortedFiles, ...newFiles];
        };
        return h;
    }

    it('threads explicit algorithm parameter through to insertNewFilesInSortedOrder', async () => {
        const captured = {};
        await threadingHarness(captured);
        // The list has /a.png and /b.png; cachedData has only /a.png so /b.png is "new"
        const cachedData = { sortedPaths: ['a.png'] };

        const listBefore = h.viewer.mediaFiles;
        const result = await h.mod.applyCachedSortOrder(cachedData, 'clip');

        expect(result.order.map((f) => f.path)).toEqual(['/a.png', '/b.png']);
        expect(result.stats).toEqual({ cached: 1, removed: 0, added: 1 });
        expect(h.viewer.mediaFiles).toBe(listBefore); // the order is returned, never written

        expect(captured.algorithm).toBe('clip');
    });

    it('falls back to cachedData.algorithm when caller passes no explicit algorithm', async () => {
        const captured = {};
        await threadingHarness(captured);
        const cachedData = { sortedPaths: ['a.png'], algorithm: 'mst' };

        const listBefore = h.viewer.mediaFiles;
        const result = await h.mod.applyCachedSortOrder(cachedData, undefined);

        expect(result.order.map((f) => f.path)).toEqual(['/a.png', '/b.png']);
        expect(result.stats).toEqual({ cached: 1, removed: 0, added: 1 });
        expect(h.viewer.mediaFiles).toBe(listBefore); // the order is returned, never written

        expect(captured.algorithm).toBe('mst');
    });

    it('explicit algorithm wins over cache-entry algorithm (caller takes precedence)', async () => {
        const captured = {};
        await threadingHarness(captured);
        // Cache entry says 'mst', but caller is now on 'clip' — caller wins
        const cachedData = { sortedPaths: ['a.png'], algorithm: 'mst' };

        const listBefore = h.viewer.mediaFiles;
        const result = await h.mod.applyCachedSortOrder(cachedData, 'clip');

        expect(result.order.map((f) => f.path)).toEqual(['/a.png', '/b.png']);
        expect(result.stats).toEqual({ cached: 1, removed: 0, added: 1 });
        expect(h.viewer.mediaFiles).toBe(listBefore); // the order is returned, never written

        expect(captured.algorithm).toBe('clip');
    });

    it('passes undefined when neither source has algorithm (legacy cache + no caller arg)', async () => {
        const captured = { algorithm: 'unset' };
        await threadingHarness(captured);
        // Old cache file with no algorithm field, caller also passes nothing
        const cachedData = { sortedPaths: ['a.png'] };

        const listBefore = h.viewer.mediaFiles;
        const result = await h.mod.applyCachedSortOrder(cachedData, undefined);

        expect(result.order.map((f) => f.path)).toEqual(['/a.png', '/b.png']);
        expect(result.stats).toEqual({ cached: 1, removed: 0, added: 1 });
        expect(h.viewer.mediaFiles).toBe(listBefore); // the order is returned, never written

        // undefined → routes through Hamming else-branch in insertNewFilesInSortedOrder (safe default)
        expect(captured.algorithm).toBeUndefined();
    });

    it('with no new files it returns the cached order and writes nothing (G2 PR 1 T4)', async () => {
        const captured = {};
        await threadingHarness(captured);
        const listBefore = h.viewer.mediaFiles;

        const result = await h.mod.applyCachedSortOrder({ sortedPaths: ['b.png', 'gone.png', 'a.png'] }, 'vptree');

        expect(result.order.map((f) => f.path)).toEqual(['/b.png', '/a.png']);
        expect(result.stats).toEqual({ cached: 2, removed: 1, added: 0 });
        expect(captured.algorithm).toBeUndefined(); // no placement ran
        expect(h.viewer.mediaFiles).toBe(listBefore);
    });

    // G2 PR 1 T4 (R-T4a), rewritten for PR #85 #22: the basename call was synchronous, so the placement's real awaits
    // are the hash (the pool's canary and results, G2 PR 2) and the 25-file yield inside insertNewFilesInSortedOrder.
    // A placement made stale during either stops: no hash stored, no progress after it, no order returned, and its
    // pool is terminated.
    it.each(['the hash', 'the 25-file yield'])(
        'a placement made stale during %s stops there: no hash stored, no progress after it',
        async (during) => {
            const yieldCase = during === 'the 25-file yield';
            const count = yieldCase ? 25 : 1;
            const newFiles = Array.from({ length: count }, (_, i) => ({ name: `n${i}.png`, path: `/n${i}.png` }));
            let isLiveNow = true;
            let progressAtStale = null;
            await placementHarness({
                files: [{ name: 'a.png', path: '/a.png' }, ...newFiles, { name: 'c.png', path: '/c.png' }],
                hashes: new Map([
                    ['/a.png', '0000'],
                    ['/c.png', '1111'],
                    // The yield case hashes nothing: every new file already has its hash.
                    ...(yieldCase ? newFiles.map((f) => [f.path, '0001']) : []),
                ]),
            });
            const progress = h.groups.progress.update;
            h.mod.computePerceptualHash = vi.fn(async () => {
                isLiveNow = false; // a folder switch while n0 is hashed
                progressAtStale = progress.mock.calls.length;
                return '0001';
            });
            progress.mockImplementation((p) => {
                // The last iteration reports, then yields: the switch lands during that yield.
                if (yieldCase && p.current === count) {
                    setTimeout(() => {
                        isLiveNow = false;
                        progressAtStale = progress.mock.calls.length;
                    }, 0);
                }
            });
            const listBefore = h.viewer.mediaFiles;

            await expect(
                h.mod.applyCachedSortOrder({ sortedPaths: ['a.png', 'c.png'] }, 'vptree', () => isLiveNow)
            ).rejects.toThrow('Sorting cancelled by user');

            expect(progressAtStale).not.toBeNull(); // the stale point was reached inside the await
            expect(progress.mock.calls.length).toBe(progressAtStale);
            expect(h.mod.computePerceptualHash).toHaveBeenCalledTimes(yieldCase ? 0 : 1);
            if (!yieldCase) {
                expect(h.mod.perceptualHashes.has('/n0.png')).toBe(false);
                // Review Focus #4: the fake pool is the hash source, and a stale placement terminates it.
                expect(h.mod.hashPools).toHaveLength(1);
                expect(h.mod.hashPools[0].terminate).toHaveBeenCalled();
            }
            expect(h.viewer.mediaFiles).toBe(listBefore);
        }
    );

    it('passes isLive through to insertNewFilesInSortedOrder', async () => {
        await threadingHarness({});
        let seen = null;
        h.mod.insertNewFilesInSortedOrder = async (sortedFiles, newFiles, _algorithm, isLive) => {
            seen = isLive;
            return [...sortedFiles, ...newFiles];
        };
        const isLive = () => true;
        await h.mod.applyCachedSortOrder({ sortedPaths: ['a.png'] }, 'vptree', isLive);
        expect(seen).toBe(isLive);
    });
});
