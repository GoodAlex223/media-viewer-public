import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'module';
import { TournamentEngine, SwissStrategy } from '../tournament-engine.js';
import { MlTrainingManager } from '../ml-training.js';
import * as LikeOrSkip from '../like-or-skip.js';
import * as CompareQueue from '../compare-queue.js';
import * as SimilaritySort from '../similarity-sort.js';
import * as HashPool from '../hash-pool.js';
import { formatSortPerf } from '../core/sorting.js';
import { CoalescingSaver } from '../coalescing-saver.js';
import { fieldSortState, stubFeatureCacheStore, stubModuleHost } from './feature-cache-harness.js';
import { fakeHashPool } from './hash-pool-harness.js';
// Extracted methods resolve media-viewer.js's namespace import through the global object (G2).
globalThis.LikeOrSkip = LikeOrSkip;
globalThis.CompareQueue = CompareQueue;
globalThis.SimilaritySort = SimilaritySort;
globalThis.HashPool = HashPool;
globalThis.formatSortPerf = formatSortPerf;
const require = createRequire(import.meta.url);

// MediaViewer methods are instance methods on an ES module class.
// We test them by extracting the method source and calling with mock `this` context.
// This avoids needing DOM, Electron, or the full class constructor.

// Read the source file and extract methods for testing
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '..', 'media-viewer.js'), 'utf-8');

// Extract method bodies using regex and create callable functions
function extractMethod(methodName) {
    // Match "methodName(params) {" pattern for class methods
    const regex = new RegExp(`^\\s{4}${methodName}\\(([^)]*)\\)\\s*\\{`, 'm');
    const match = source.match(regex);
    if (!match) {
        throw new Error(`Could not find method: ${methodName}`);
    }

    const startIndex = match.index;
    // Find matching closing brace by counting braces
    let braceCount = 0;
    let methodEnd = -1;
    const searchStart = startIndex + match[0].length - 1; // position of opening {

    for (let i = searchStart; i < source.length; i++) {
        if (source[i] === '{') {
            braceCount++;
        }
        if (source[i] === '}') {
            braceCount--;
        }
        if (braceCount === 0) {
            methodEnd = i + 1;
            break;
        }
    }

    const methodBody = source.substring(searchStart + 1, methodEnd - 1);
    const params = match[1];

    // Create a function with 'this' binding support
    return new Function(params, methodBody);
}

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function extractAsyncMethod(methodName) {
    // Match "async methodName(params) {" pattern for async class methods
    // The parameter list may hold one level of parentheses (a default like `isLive = () => true`).
    const regex = new RegExp(`^\\s{4}async\\s+${methodName}\\(((?:[^()]|\\([^()]*\\))*)\\)\\s*\\{`, 'm');
    const match = source.match(regex);
    if (!match) {
        throw new Error(`Could not find async method: ${methodName}`);
    }

    const startIndex = match.index;
    let braceCount = 0;
    let methodEnd = -1;
    const searchStart = startIndex + match[0].length - 1;

    for (let i = searchStart; i < source.length; i++) {
        if (source[i] === '{') braceCount++;
        if (source[i] === '}') braceCount--;
        if (braceCount === 0) {
            methodEnd = i + 1;
            break;
        }
    }

    const methodBody = source.substring(searchStart + 1, methodEnd - 1);
    const params = match[1];

    return new AsyncFunction(params, methodBody);
}

// extractMethod/extractAsyncMethod build the function via `new Function`/`new AsyncFunction`,
// which run in the GLOBAL scope, not the lexical scope of media-viewer.js — a bare reference to
// a module-scope `const` (e.g. TOURNAMENT_RESTORE_MAX_ATTEMPTS) inside an extracted method body
// resolves through the global object, so it must be mirrored onto globalThis before the call.
// Same pattern as tests/keyboard-shortcuts.test.js's extractDefaultShortcuts(), reading from
// source instead of hardcoding the value so the two can't silently drift apart.
function extractModuleConstant(name) {
    const regex = new RegExp(`^const ${name}\\s*=\\s*([^;]+);`, 'm');
    const match = source.match(regex);
    if (!match) throw new Error(`Could not find module constant: ${name}`);
    return new Function(`return ${match[1]}`)();
}

// Guard for methodSource's naive brace counter (below). The counter is corrupted
// only by an *unbalanced* brace inside a string/template literal (e.g. `"{"`, a bare
// `}` in template text). A balanced literal (`${x}`, `"{}"`) nets to zero and is safe.
// Line/block comment CONTENTS are skipped entirely — apostrophes AND braces inside a
// comment are ignored (loadFolder has a `folder's` line comment). Because comment braces
// are skipped by the guard but still counted by methodSource's naive OUTER counter, an
// unbalanced brace inside a comment is an accepted residual alongside regex literals
// (and, obscurely, an escaped `\{` in a string) — these residuals can still corrupt the
// outer count; no product caller hits any of them, and the
// doc-warning covers them. Throws if any string/template span's brace balance is nonzero,
// or a string/template span is left unterminated. It can also FALSE-throw (loud, never a
// silent mis-slice) on constructs it doesn't model — a nested template `${`…`}` or a regex
// char-class holding a quote (`/['"]/`) — which is acceptable: no product caller hits them,
// and a loud throw prompts extending the guard rather than silently slicing wrong.
function assertLiteralBracesBalanced(methodName, body) {
    let state = 'CODE'; // CODE | SQ | DQ | TMPL | LINE_CMT | BLOCK_CMT
    let escaped = false;
    let spanBalance = 0;
    for (let i = 0; i < body.length; i++) {
        const c = body[i];
        const next = body[i + 1];
        if (state === 'CODE') {
            if (c === "'") {
                state = 'SQ';
                spanBalance = 0;
            } else if (c === '"') {
                state = 'DQ';
                spanBalance = 0;
            } else if (c === '`') {
                state = 'TMPL';
                spanBalance = 0;
            } else if (c === '/' && next === '/') {
                state = 'LINE_CMT';
                i++; // consume the second '/'
            } else if (c === '/' && next === '*') {
                state = 'BLOCK_CMT';
                i++; // consume the '*'
            }
            // A lone `/` (division or a regex literal) stays in CODE — regex spans are
            // the documented residual; a brace inside one would be miscounted.
            continue;
        }
        if (state === 'LINE_CMT') {
            if (c === '\n') state = 'CODE';
            continue;
        }
        if (state === 'BLOCK_CMT') {
            if (c === '*' && next === '/') {
                state = 'CODE';
                i++; // consume the '/'
            }
            continue;
        }
        // Inside a string/template span (SQ | DQ | TMPL).
        if (escaped) {
            escaped = false;
            continue;
        }
        if (c === '\\') {
            escaped = true;
            continue;
        }
        const closer = state === 'SQ' ? "'" : state === 'DQ' ? '"' : '`';
        if (c === closer) {
            if (spanBalance !== 0) {
                throw new Error(
                    `methodSource(${methodName}): unbalanced brace inside a string/template literal — ` +
                        `naive brace-counting is unsafe for this method; extend the extractor.`
                );
            }
            state = 'CODE';
        } else if (c === '{') {
            spanBalance++;
        } else if (c === '}') {
            spanBalance--;
        }
    }
    if (state === 'SQ' || state === 'DQ' || state === 'TMPL') {
        throw new Error(
            `methodSource(${methodName}): body ends inside an unterminated string/template literal — ` +
                `naive brace-counting truncated the method; extend the extractor.`
        );
    }
}

// Returns the raw source text of a top-level MediaViewer method body (for regression
// assertions that a call was added/removed). Handles both `name(` and `async name(`.
//
// WARNING: brace-counting is NAIVE — it counts every `{`/`}` regardless of context.
// It is only correct for method bodies whose literals contain no *unbalanced* brace.
// `assertLiteralBracesBalanced` (which skips comments and checks string/template spans)
// throws on a violating body rather than returning a silently-wrong slice; unguarded
// residuals include an unbalanced brace inside a comment or a regex literal. Only caller
// today: `loadFolder`.
// The `src` override lets the guard be unit-tested against synthetic source.
function methodSource(methodName, src = source) {
    const regex = new RegExp(`^\\s{4}(?:async\\s+)?${methodName}\\(([^)]*)\\)\\s*\\{`, 'm');
    const match = src.match(regex);
    if (!match) {
        throw new Error(`Could not find method: ${methodName}`);
    }
    const searchStart = match.index + match[0].length - 1; // position of opening {
    let braceCount = 0;
    for (let i = searchStart; i < src.length; i++) {
        if (src[i] === '{') braceCount++;
        if (src[i] === '}') braceCount--;
        if (braceCount === 0) {
            const body = src.substring(searchStart + 1, i);
            assertLiteralBracesBalanced(methodName, body);
            return body;
        }
    }
    throw new Error(`Unbalanced braces for method: ${methodName}`);
}

const buildKeyString = extractMethod('buildKeyString');
const formatElapsed = extractMethod('formatElapsed');
const formatEta = extractMethod('formatEta');
const formatTimeAgo = extractMethod('formatTimeAgo');
const removeFileFromList = extractMethod('removeFileFromList');
const getMediaIndex = extractMethod('getMediaIndex');
const areFoldersConfigured = extractMethod('areFoldersConfigured');
const computeSortProgressView = extractMethod('computeSortProgressView');
const insertNewFilesInSortedOrder = extractAsyncMethod('insertNewFilesInSortedOrder');
const applyCachedSortOrder = extractAsyncMethod('applyCachedSortOrder');

// The undo methods now reach these helpers and path.dirname. Filled in only where a context leaves them
// out, so a context that sets its own keeps it.
function withUndoHelpers(method) {
    return function (...args) {
        this._moveBackFromHistory ??= extractAsyncMethod('_moveBackFromHistory');
        this._followRestoredFile ??= extractMethod('_followRestoredFile');
        this._refuseIfFolderLoadInFlight ??= extractMethod('_refuseIfFolderLoadInFlight');
        this._fileFromHistory ??= extractMethod('_fileFromHistory');
        this._reinsertUndonePair ??= extractMethod('_reinsertUndonePair');
        const api = globalThis.window?.electronAPI;
        if (api) {
            api.path = { basename: (p) => p.slice(p.lastIndexOf('/') + 1), ...api.path };
            api.path.dirname ??= (p) => p.slice(0, p.lastIndexOf('/'));
        }
        return method.apply(this, args);
    };
}

describe('formatElapsed', () => {
    it('returns "?" for NaN', () => {
        expect(formatElapsed.call({}, NaN)).toBe('?');
    });

    it('returns "?" for Infinity', () => {
        expect(formatElapsed.call({}, Infinity)).toBe('?');
    });

    it('returns "?" for negative values', () => {
        expect(formatElapsed.call({}, -1)).toBe('?');
    });

    it('formats 0 seconds', () => {
        expect(formatElapsed.call({}, 0)).toBe('0s');
    });

    it('formats seconds only', () => {
        expect(formatElapsed.call({}, 30)).toBe('30s');
        expect(formatElapsed.call({}, 59)).toBe('59s');
    });

    it('formats exact minutes', () => {
        expect(formatElapsed.call({}, 60)).toBe('1m');
        expect(formatElapsed.call({}, 120)).toBe('2m');
    });

    it('formats minutes and seconds', () => {
        expect(formatElapsed.call({}, 61)).toBe('1m 1s');
        expect(formatElapsed.call({}, 90)).toBe('1m 30s');
    });

    it('formats exact hours', () => {
        expect(formatElapsed.call({}, 3600)).toBe('1h');
    });

    it('formats hours and minutes', () => {
        expect(formatElapsed.call({}, 3661)).toBe('1h 1m');
    });

    it('rounds 59.6 to 60 → "1m"', () => {
        expect(formatElapsed.call({}, 59.6)).toBe('1m');
    });
});

describe('formatEta', () => {
    it('prefixes with ~', () => {
        // formatEta calls this.formatElapsed, so we need both methods on the context
        const ctx = { formatElapsed };
        expect(formatEta.call(ctx, 30)).toBe('~30s');
        expect(formatEta.call(ctx, 90)).toBe('~1m 30s');
    });
});

describe('formatTimeAgo', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-03-12T12:00:00Z'));
    });

    it('returns "just now" for < 60 seconds', () => {
        const timestamp = Date.now() - 30 * 1000;
        expect(formatTimeAgo.call({}, timestamp)).toBe('just now');
    });

    it('returns singular minute', () => {
        const timestamp = Date.now() - 60 * 1000;
        expect(formatTimeAgo.call({}, timestamp)).toBe('1 minute ago');
    });

    it('returns plural minutes', () => {
        const timestamp = Date.now() - 5 * 60 * 1000;
        expect(formatTimeAgo.call({}, timestamp)).toBe('5 minutes ago');
    });

    it('returns singular hour', () => {
        const timestamp = Date.now() - 60 * 60 * 1000;
        expect(formatTimeAgo.call({}, timestamp)).toBe('1 hour ago');
    });

    it('returns plural hours', () => {
        const timestamp = Date.now() - 3 * 60 * 60 * 1000;
        expect(formatTimeAgo.call({}, timestamp)).toBe('3 hours ago');
    });

    it('returns singular day', () => {
        const timestamp = Date.now() - 24 * 60 * 60 * 1000;
        expect(formatTimeAgo.call({}, timestamp)).toBe('1 day ago');
    });

    it('returns weeks', () => {
        const timestamp = Date.now() - 14 * 24 * 60 * 60 * 1000;
        expect(formatTimeAgo.call({}, timestamp)).toBe('2 weeks ago');
    });

    afterEach(() => {
        vi.useRealTimers();
    });
});

describe('removeFileFromList', () => {
    function createContext(files, currentIndex) {
        return {
            likeOrSkip: new LikeOrSkip.SkipTracker(),
            mediaFiles: files.map((p) => ({ path: p })),
            currentIndex,
            predictionScores: new Map(),
            featureCache: new Map(),
            clipCache: new Map(),
            featureMetadata: new Map(),
            perceptualHashes: new Map(),
            jxlFrameCache: new Map(),
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            bulkRatedPairs: new Set(),
            _bulkPairKeysReferencing: extractMethod('_bulkPairKeysReferencing'),
            saveBulkRatedFile: vi.fn(),
        };
    }

    it('returns -1 for path not in list', () => {
        const ctx = createContext(['/a.jpg', '/b.jpg'], 0);
        expect(removeFileFromList.call(ctx, '/c.jpg')).toBe(-1);
        expect(ctx.mediaFiles).toHaveLength(2);
    });

    it('removes file and returns its previous index', () => {
        const ctx = createContext(['/a.jpg', '/b.jpg', '/c.jpg'], 0);
        expect(removeFileFromList.call(ctx, '/b.jpg')).toBe(1);
        expect(ctx.mediaFiles).toHaveLength(2);
        expect(ctx.mediaFiles.map((f) => f.path)).toEqual(['/a.jpg', '/c.jpg']);
    });

    it('cleans up all three caches', () => {
        const ctx = createContext(['/a.jpg'], 0);
        ctx.predictionScores.set('/a.jpg', 0.8);
        ctx.featureCache.set('/a.jpg', [1, 2, 3]);
        ctx.perceptualHashes.set('/a.jpg', 'abc');

        removeFileFromList.call(ctx, '/a.jpg');
        expect(ctx.predictionScores.has('/a.jpg')).toBe(false);
        expect(ctx.featureCache.has('/a.jpg')).toBe(false);
        expect(ctx.perceptualHashes.has('/a.jpg')).toBe(false);
    });

    it('purges the jxlFrameCache entry for the removed file', () => {
        const ctx = createContext(['/a.png.jxl', '/b.png.jxl'], 0);
        ctx.jxlFrameCache.set('/a.png.jxl', { frames: [] });
        ctx.jxlFrameCache.set('/b.png.jxl', { frames: [] });

        removeFileFromList.call(ctx, '/a.png.jxl');
        expect(ctx.jxlFrameCache.has('/a.png.jxl')).toBe(false);
        expect(ctx.jxlFrameCache.has('/b.png.jxl')).toBe(true); // untouched
    });

    it('caps currentIndex when removing last file while at end', () => {
        const ctx = createContext(['/a.jpg', '/b.jpg', '/c.jpg'], 2);
        removeFileFromList.call(ctx, '/c.jpg');
        expect(ctx.currentIndex).toBe(1); // capped to length - 1
    });

    it('clamps to 0 when removing the only file', () => {
        const ctx = createContext(['/a.jpg'], 0);
        removeFileFromList.call(ctx, '/a.jpg');
        expect(ctx.mediaFiles).toHaveLength(0);
        expect(ctx.currentIndex).toBe(0); // Math.max(0, -1)
    });

    it('does not adjust currentIndex when removing file before it (within bounds)', () => {
        const ctx = createContext(['/a.jpg', '/b.jpg', '/c.jpg'], 1);
        removeFileFromList.call(ctx, '/a.jpg');
        // currentIndex stays 1, which is still < length (2), so no adjustment
        expect(ctx.currentIndex).toBe(1);
    });
});

describe('areFoldersConfigured', () => {
    it('returns truthy when both folders are set', () => {
        const ctx = { customLikeFolder: '/likes', customDislikeFolder: '/dislikes' };
        expect(areFoldersConfigured.call(ctx)).toBeTruthy();
    });

    it('returns falsy when like folder is empty', () => {
        const ctx = { customLikeFolder: '', customDislikeFolder: '/dislikes' };
        expect(areFoldersConfigured.call(ctx)).toBeFalsy();
    });

    it('returns falsy when both folders are empty', () => {
        const ctx = { customLikeFolder: '', customDislikeFolder: '' };
        expect(areFoldersConfigured.call(ctx)).toBeFalsy();
    });

    it('returns falsy when folders are null', () => {
        const ctx = { customLikeFolder: null, customDislikeFolder: null };
        expect(areFoldersConfigured.call(ctx)).toBeFalsy();
    });
});

describe('buildKeyString — key string construction', () => {
    it('buildKeyString produces correct string for Ctrl+KeyA', () => {
        const mockEvent = {
            ctrlKey: true,
            shiftKey: false,
            altKey: false,
            metaKey: false,
            code: 'KeyA',
        };
        const result = buildKeyString.call({}, mockEvent);
        expect(result).toBe('Ctrl+KeyA');
    });

    it('buildKeyString produces correct string for plain key', () => {
        const mockEvent = {
            ctrlKey: false,
            shiftKey: false,
            altKey: false,
            metaKey: false,
            code: 'KeyQ',
        };
        const result = buildKeyString.call({}, mockEvent);
        expect(result).toBe('KeyQ');
    });
});

describe('insertNewFilesInSortedOrder (algorithm-aware)', () => {
    function makeCtx(overrides = {}) {
        return {
            mediaFiles: [],
            clipCache: new Map(),
            perceptualHashes: new Map(),
            calculateHammingDistance(h1, h2) {
                if (!h1 || !h2 || h1.length !== h2.length) return Infinity;
                let d = 0;
                for (let i = 0; i < h1.length; i++) if (h1[i] !== h2[i]) d++;
                return d;
            },
            calculateCosineDistance(v1, v2) {
                if (!v1 || !v2 || v1.length !== v2.length) return 1;
                let dot = 0;
                for (let i = 0; i < v1.length; i++) dot += v1[i] * v2[i];
                return 1 - dot;
            },
            async computePerceptualHash(_path) {
                throw new Error('computePerceptualHash should not be called in CLIP path');
            },
            // G2 PR 2 T5: the placement hashes through a pool, which hashes through computePerceptualHash.
            hashPools: [],
            _hashThroughPool: extractAsyncMethod('_hashThroughPool'),
            _createHashPool() {
                const pool = fakeHashPool((p) => this.computePerceptualHash(p));
                this.hashPools.push(pool);
                return pool;
            },
            updateProgressNotification() {},
            updateSortProgress() {},
            ...overrides,
        };
    }

    it('CLIP path: inserts new file at cosine-nearest position when vector exists', async () => {
        // Cached order: [a, c] where a~[1,0,0,0], c~[0,1,0,0]
        // New file b with vector [0.99, 0.14, 0, 0] — very close to a (cosine 0.01), far from c (0.86)
        // The algorithm picks the j with minimum score (avg distance to neighbors).
        // j=0: prev=null, next=a, score=0.01 (1 neighbor); j=1: prev=a, next=c, score=0.435; j=2: prev=c, next=null, score=0.86.
        // j=0 wins → b prepended → [b, a, c]
        const a = { path: '/a.png' };
        const b = { path: '/b.png' };
        const c = { path: '/c.png' };
        const ctx = makeCtx({
            mediaFiles: [a, c],
            clipCache: new Map([
                ['/a.png', new Float32Array([1, 0, 0, 0])],
                ['/b.png', new Float32Array([0.99, 0.14, 0, 0])],
                ['/c.png', new Float32Array([0, 1, 0, 0])],
            ]),
        });

        const listBefore = ctx.mediaFiles;
        const out = await insertNewFilesInSortedOrder.call(ctx, [a, c], [b], 'clip');

        // b ends up at index 0 (adjacent to a, prepended)
        expect(out.map((f) => f.path)).toEqual(['/b.png', '/a.png', '/c.png']);
        expect(ctx.mediaFiles).toBe(listBefore); // the order is returned, never written
    });

    it('CLIP path: appends new file at end when no CLIP vector', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const noVec = { path: '/no-vec.png' };
        const ctx = makeCtx({
            mediaFiles: [a, c],
            clipCache: new Map([
                ['/a.png', new Float32Array([1, 0, 0, 0])],
                ['/c.png', new Float32Array([0, 1, 0, 0])],
                // /no-vec.png deliberately absent
            ]),
        });

        const listBefore = ctx.mediaFiles;
        const out = await insertNewFilesInSortedOrder.call(ctx, [a, c], [noVec], 'clip');

        expect(out.map((f) => f.path)).toEqual(['/a.png', '/c.png', '/no-vec.png']);
        expect(ctx.mediaFiles).toBe(listBefore);
    });

    it('hash path: regression guard — algorithm !== "clip" still uses Hamming', async () => {
        // Cached order: [a, c] with hashes — a="0000", c="1111"
        // New file b with hash "0001" — Hamming 1 from a, Hamming 3 from c.
        // Same min-score logic: j=0 score=1, j=1 score=2, j=2 score=3. j=0 wins → [b, a, c].
        // This test passes against the CURRENT algorithm and serves as a regression guard
        // for Task 6 — the hash branch must remain unchanged.
        const a = { path: '/a.png' };
        const b = { path: '/b.png' };
        const c = { path: '/c.png' };
        const ctx = makeCtx({
            mediaFiles: [a, c],
            perceptualHashes: new Map([
                ['/a.png', '0000'],
                ['/b.png', '0001'],
                ['/c.png', '1111'],
            ]),
            // computePerceptualHash should not be called when hash already cached
        });

        const listBefore = ctx.mediaFiles;
        const out = await insertNewFilesInSortedOrder.call(ctx, [a, c], [b], 'vptree');

        expect(out.map((f) => f.path)).toEqual(['/b.png', '/a.png', '/c.png']);
        expect(ctx.mediaFiles).toBe(listBefore);
    });

    it('CLIP path: throws "Sorting cancelled by user" when sortAbortController.signal.aborted before first iteration', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        const originalMediaFiles = [a, c];
        const ctx = makeCtx({
            mediaFiles: originalMediaFiles,
            clipCache: new Map([
                ['/a.png', new Float32Array([1, 0, 0, 0])],
                ['/b.png', new Float32Array([0.99, 0.14, 0, 0])],
                ['/c.png', new Float32Array([0, 1, 0, 0])],
            ]),
            sortAbortController: { signal: { aborted: true } },
        });

        await expect(insertNewFilesInSortedOrder.call(ctx, [a, c], [b], 'clip')).rejects.toThrow(
            'Sorting cancelled by user'
        );

        // mediaFiles must remain untouched (insertNewFilesInSortedOrder never assigns this.mediaFiles: it
        // returns the order, and _applySimilarityOrder commits it)
        expect(ctx.mediaFiles).toBe(originalMediaFiles);
        expect(ctx.mediaFiles.map((f) => f.path)).toEqual(['/a.png', '/c.png']);
    });

    it('hash path: throws "Sorting cancelled by user" when sortAbortController.signal.aborted before first iteration', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        const originalMediaFiles = [a, c];
        const ctx = makeCtx({
            mediaFiles: originalMediaFiles,
            perceptualHashes: new Map([
                ['/a.png', '0000'],
                ['/b.png', '0001'],
                ['/c.png', '1111'],
            ]),
            sortAbortController: { signal: { aborted: true } },
        });

        await expect(insertNewFilesInSortedOrder.call(ctx, [a, c], [b], 'vptree')).rejects.toThrow(
            'Sorting cancelled by user'
        );

        expect(ctx.mediaFiles).toBe(originalMediaFiles);
        expect(ctx.mediaFiles.map((f) => f.path)).toEqual(['/a.png', '/c.png']);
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
        const ctx = makeCtx({ mediaFiles: [anchorA, anchorZ], perceptualHashes: hashes });
        const listBefore = ctx.mediaFiles;

        const out = await insertNewFilesInSortedOrder.call(ctx, [anchorA, anchorZ], newFiles, 'vptree');

        expect(ctx.mediaFiles).toBe(listBefore);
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
    // default reads the shared sortAbortController.
    it.each([
        ['made stale (explicit isLive)', (_ctx, live) => live.stale(), true],
        ['cancelled (default isLive)', (ctx) => ctx.sortAbortController.abort(), false],
    ])(
        'hash path: a placement %s mid-hash stores no hash and reports no progress after that point',
        async (_l, end, passIsLive) => {
            const a = { path: '/a.png' };
            const c = { path: '/c.png' };
            const b = { path: '/b.png' };
            let isLiveNow = true;
            const live = { stale: () => (isLiveNow = false) };
            let progressAtEnd = null;
            const ctx = makeCtx({
                mediaFiles: [a, b, c],
                perceptualHashes: new Map([
                    ['/a.png', '0000'],
                    ['/c.png', '1111'],
                ]),
                sortAbortController: new AbortController(),
                updateSortProgress: vi.fn(),
                computePerceptualHash: vi.fn(async () => {
                    end(ctx, live);
                    progressAtEnd = ctx.updateSortProgress.mock.calls.length;
                    return '0001';
                }),
            });
            const listBefore = ctx.mediaFiles;

            const args = passIsLive ? [() => isLiveNow] : [];
            await expect(insertNewFilesInSortedOrder.call(ctx, [a, c], [b], 'vptree', ...args)).rejects.toThrow(
                'Sorting cancelled by user'
            );

            expect(ctx.computePerceptualHash).toHaveBeenCalledOnce();
            expect(ctx.perceptualHashes.has('/b.png')).toBe(false);
            expect(ctx.updateSortProgress.mock.calls.length).toBe(progressAtEnd);
            expect(ctx.mediaFiles).toBe(listBefore);
        }
    );

    it('an explicit isLive ignores an aborted shared sortAbortController (R-T4b)', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        const foreign = new AbortController();
        foreign.abort(); // an AI sort's Cancel, unrelated to this placement
        const ctx = makeCtx({
            perceptualHashes: new Map([
                ['/a.png', '0000'],
                ['/c.png', '1111'],
            ]),
            sortAbortController: foreign,
            computePerceptualHash: vi.fn(async () => '0001'),
        });
        const out = await insertNewFilesInSortedOrder.call(ctx, [a, c], [b], 'vptree', () => true);
        expect(out.map((f) => f.path)).toEqual(['/b.png', '/a.png', '/c.png']);
        expect(ctx.perceptualHashes.get('/b.png')).toBe('0001');
    });

    it('placement hashes the missing new files through one pool before it places any', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        const d = { path: '/d.png' };
        const e = { path: '/e.png' }; // new, but already hashed
        const seq = [];
        const ctx = makeCtx({
            perceptualHashes: new Map([
                ['/a.png', '0000'],
                ['/c.png', '1111'],
                ['/e.png', '0111'],
            ]),
            computePerceptualHash: vi.fn(async (p) => {
                seq.push(`hash ${p}`);
                if (p === '/d.png') {
                    throw new Error('decode failed');
                }
                return '0001';
            }),
            updateSortProgress: vi.fn((p) => seq.push(`${p.phase} ${p.current}/${p.total}`)),
        });
        const savedWindow = globalThis.window;
        const logError = vi.fn();
        globalThis.window = { electronAPI: { logError } };
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        let out;
        try {
            out = await insertNewFilesInSortedOrder.call(ctx, [a, c], [b, d, e], 'vptree', () => true);
        } finally {
            globalThis.window = savedWindow;
            errorSpy.mockRestore();
        }
        expect(ctx.hashPools).toHaveLength(1);
        const [pool] = ctx.hashPools;
        expect(pool.checkCanary).toHaveBeenCalledOnce();
        expect(pool.hashFiles).toHaveBeenCalledOnce();
        // A direct caller passes no signal; the apply function passes its entry's (PR #87 review #10).
        expect(pool.hashFiles.mock.calls[0]).toEqual([['/b.png', '/d.png'], { signal: null }]);
        expect(pool.terminate).toHaveBeenCalledOnce();
        // The failure reaches the session log with its file and reason (PR #87 review #7), not the console alone.
        expect(logError.mock.calls).toEqual([
            [{ level: 'warn', source: 'hash-pool', message: 'Hash failed: /d.png: Error: decode failed' }],
        ]);
        expect(seq).toEqual(['hash /b.png', 'hash /d.png', 'Hashing new files 2/2', 'Placing new files 3/3']);
        expect(ctx.perceptualHashes.get('/b.png')).toBe('0001');
        expect(ctx.perceptualHashes.has('/d.png')).toBe(false);
        // A file with no hash still goes to the end.
        expect(out.map((f) => f.path)).toEqual(['/b.png', '/a.png', '/c.png', '/e.png', '/d.png']);
    });

    it('placement makes no pool when every new file is hashed', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        const ctx = makeCtx({
            perceptualHashes: new Map([
                ['/a.png', '0000'],
                ['/b.png', '0001'],
                ['/c.png', '1111'],
            ]),
        });
        await insertNewFilesInSortedOrder.call(ctx, [a, c], [b], 'vptree', () => true);
        expect(ctx.hashPools).toHaveLength(0);
    });

    // Fix round 1 (R-T5c): a placement made stale while its canary runs must not post the canary's notice into the
    // folder open now.
    it('a placement made stale during its canary check reports nothing and terminates its pool', async () => {
        const a = { path: '/a.png' };
        const c = { path: '/c.png' };
        const b = { path: '/b.png' };
        let isLiveNow = true;
        const ctx = makeCtx({
            perceptualHashes: new Map([
                ['/a.png', '0000'],
                ['/c.png', '1111'],
            ]),
            computePerceptualHash: vi.fn(async () => '0001'),
            showNotification: vi.fn(),
            _reportHashCanaryFailure: vi.fn(),
            updateSortProgress: vi.fn(),
        });
        ctx._createHashPool = function () {
            const pool = fakeHashPool((p) => this.computePerceptualHash(p), { route: 'main' });
            pool.checkCanary = vi.fn(async () => {
                isLiveNow = false; // a folder switch during the check
                return { ok: false, detail: 'pixels differ' };
            });
            this.hashPools.push(pool);
            return pool;
        };
        await expect(insertNewFilesInSortedOrder.call(ctx, [a, c], [b], 'vptree', () => isLiveNow)).rejects.toThrow(
            'Sorting cancelled by user'
        );
        const [pool] = ctx.hashPools;
        expect(ctx._reportHashCanaryFailure).not.toHaveBeenCalled();
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(pool.hashFiles).not.toHaveBeenCalled();
        expect(pool.terminate).toHaveBeenCalledOnce();
        expect(ctx.perceptualHashes.has('/b.png')).toBe(false);
        expect(ctx.updateSortProgress).not.toHaveBeenCalled();
    });
});

describe('applyCachedSortOrder (algorithm threading)', () => {
    // Regression guard for PR #33 review finding: cachedData.algorithm was undefined
    // because saveSortCache wasn't writing the field. This test verifies that the
    // algorithm threads correctly through applyCachedSortOrder → insertNewFilesInSortedOrder
    // for both code paths (explicit param + cache-entry field) so the CLIP branch is
    // reachable from the cache-hit path.

    function makeCtx(captured) {
        return {
            // The shape main's listing gives (name = the path's basename): the names come from file.name (#22).
            mediaFiles: [
                { name: 'a.png', path: '/a.png' },
                { name: 'b.png', path: '/b.png' },
            ],
            updateProgressNotification() {},
            updateSortProgress() {},
            async insertNewFilesInSortedOrder(sortedFiles, newFiles, algorithm) {
                captured.algorithm = algorithm;
                return [...sortedFiles, ...newFiles];
            },
        };
    }

    // The preload's path.basename is synchronous, so it was never a point where the user could act; the names now
    // come from file.name (PR #85 #22). The stub throws so a call is caught.
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = {
            electronAPI: {
                path: {
                    basename: () => {
                        throw new Error('applyCachedSortOrder must read file.name');
                    },
                },
            },
        };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('threads explicit algorithm parameter through to insertNewFilesInSortedOrder', async () => {
        const captured = {};
        const ctx = makeCtx(captured);
        // mediaFiles has /a.png and /b.png; cachedData has only /a.png so /b.png is "new"
        const cachedData = { sortedPaths: ['a.png'] };

        const listBefore = ctx.mediaFiles;
        const result = await applyCachedSortOrder.call(ctx, cachedData, 'clip');

        expect(result.order.map((f) => f.path)).toEqual(['/a.png', '/b.png']);
        expect(result.stats).toEqual({ cached: 1, removed: 0, added: 1 });
        expect(ctx.mediaFiles).toBe(listBefore); // the order is returned, never written

        expect(captured.algorithm).toBe('clip');
    });

    it('falls back to cachedData.algorithm when caller passes no explicit algorithm', async () => {
        const captured = {};
        const ctx = makeCtx(captured);
        const cachedData = { sortedPaths: ['a.png'], algorithm: 'mst' };

        const listBefore = ctx.mediaFiles;
        const result = await applyCachedSortOrder.call(ctx, cachedData, undefined);

        expect(result.order.map((f) => f.path)).toEqual(['/a.png', '/b.png']);
        expect(result.stats).toEqual({ cached: 1, removed: 0, added: 1 });
        expect(ctx.mediaFiles).toBe(listBefore); // the order is returned, never written

        expect(captured.algorithm).toBe('mst');
    });

    it('explicit algorithm wins over cache-entry algorithm (caller takes precedence)', async () => {
        const captured = {};
        const ctx = makeCtx(captured);
        // Cache entry says 'mst', but caller is now on 'clip' — caller wins
        const cachedData = { sortedPaths: ['a.png'], algorithm: 'mst' };

        const listBefore = ctx.mediaFiles;
        const result = await applyCachedSortOrder.call(ctx, cachedData, 'clip');

        expect(result.order.map((f) => f.path)).toEqual(['/a.png', '/b.png']);
        expect(result.stats).toEqual({ cached: 1, removed: 0, added: 1 });
        expect(ctx.mediaFiles).toBe(listBefore); // the order is returned, never written

        expect(captured.algorithm).toBe('clip');
    });

    it('passes undefined when neither source has algorithm (legacy cache + no caller arg)', async () => {
        const captured = { algorithm: 'unset' };
        const ctx = makeCtx(captured);
        // Old cache file with no algorithm field, caller also passes nothing
        const cachedData = { sortedPaths: ['a.png'] };

        const listBefore = ctx.mediaFiles;
        const result = await applyCachedSortOrder.call(ctx, cachedData, undefined);

        expect(result.order.map((f) => f.path)).toEqual(['/a.png', '/b.png']);
        expect(result.stats).toEqual({ cached: 1, removed: 0, added: 1 });
        expect(ctx.mediaFiles).toBe(listBefore); // the order is returned, never written

        // undefined → routes through Hamming else-branch in insertNewFilesInSortedOrder (safe default)
        expect(captured.algorithm).toBeUndefined();
    });

    it('with no new files it returns the cached order and writes nothing (G2 PR 1 T4)', async () => {
        const captured = {};
        const ctx = makeCtx(captured);
        const listBefore = ctx.mediaFiles;

        const result = await applyCachedSortOrder.call(ctx, { sortedPaths: ['b.png', 'gone.png', 'a.png'] }, 'vptree');

        expect(result.order.map((f) => f.path)).toEqual(['/b.png', '/a.png']);
        expect(result.stats).toEqual({ cached: 2, removed: 1, added: 0 });
        expect(captured.algorithm).toBeUndefined(); // no placement ran
        expect(ctx.mediaFiles).toBe(listBefore);
    });

    // G2 PR 1 T4 (R-T4a), rewritten for PR #85 #22: the basename call was synchronous, so the placement's real awaits
    // are the hash (the pool's canary and results, G2 PR 2) and the 25-file yield inside insertNewFilesInSortedOrder.
    // A placement made stale during either stops: no hash stored, no progress after it, no order returned, and its
    // pool is terminated.
    it.each(['the hash', 'the 25-file yield'])(
        'a placement made stale during %s stops there: no hash stored, no progress after it',
        async (during) => {
            const realInsert = extractAsyncMethod('insertNewFilesInSortedOrder');
            const yieldCase = during === 'the 25-file yield';
            const count = yieldCase ? 25 : 1;
            const newFiles = Array.from({ length: count }, (_, i) => ({ name: `n${i}.png`, path: `/n${i}.png` }));
            let isLiveNow = true;
            let progressAtStale = null;
            const ctx = {
                mediaFiles: [{ name: 'a.png', path: '/a.png' }, ...newFiles, { name: 'c.png', path: '/c.png' }],
                perceptualHashes: new Map([
                    ['/a.png', '0000'],
                    ['/c.png', '1111'],
                    // The yield case hashes nothing: every new file already has its hash.
                    ...(yieldCase ? newFiles.map((f) => [f.path, '0001']) : []),
                ]),
                clipCache: new Map(),
                calculateHammingDistance: (h1, h2) => [...h1].filter((ch, i) => ch !== h2[i]).length,
                insertNewFilesInSortedOrder: realInsert,
                hashPools: [],
                _hashThroughPool: extractAsyncMethod('_hashThroughPool'),
                _createHashPool() {
                    const pool = fakeHashPool((p) => this.computePerceptualHash(p));
                    this.hashPools.push(pool);
                    return pool;
                },
                computePerceptualHash: vi.fn(async () => {
                    isLiveNow = false; // a folder switch while n0 is hashed
                    progressAtStale = ctx.updateSortProgress.mock.calls.length;
                    return '0001';
                }),
                updateSortProgress: vi.fn((p) => {
                    // The last iteration reports, then yields: the switch lands during that yield.
                    if (yieldCase && p.current === count) {
                        setTimeout(() => {
                            isLiveNow = false;
                            progressAtStale = ctx.updateSortProgress.mock.calls.length;
                        }, 0);
                    }
                }),
            };
            const listBefore = ctx.mediaFiles;

            await expect(
                applyCachedSortOrder.call(ctx, { sortedPaths: ['a.png', 'c.png'] }, 'vptree', () => isLiveNow)
            ).rejects.toThrow('Sorting cancelled by user');

            expect(progressAtStale).not.toBeNull(); // the stale point was reached inside the await
            expect(ctx.updateSortProgress.mock.calls.length).toBe(progressAtStale);
            expect(ctx.computePerceptualHash).toHaveBeenCalledTimes(yieldCase ? 0 : 1);
            if (!yieldCase) {
                expect(ctx.perceptualHashes.has('/n0.png')).toBe(false);
                // Review Focus #4: the fake pool is the hash source, and a stale placement terminates it.
                expect(ctx.hashPools).toHaveLength(1);
                expect(ctx.hashPools[0].terminate).toHaveBeenCalled();
            }
            expect(ctx.mediaFiles).toBe(listBefore);
        }
    );

    it('passes isLive through to insertNewFilesInSortedOrder', async () => {
        const ctx = makeCtx({});
        let seen = null;
        ctx.insertNewFilesInSortedOrder = async (sortedFiles, newFiles, _algorithm, isLive) => {
            seen = isLive;
            return [...sortedFiles, ...newFiles];
        };
        const isLive = () => true;
        await applyCachedSortOrder.call(ctx, { sortedPaths: ['a.png'] }, 'vptree', isLive);
        expect(seen).toBe(isLive);
    });
});

describe('kickoffBackgroundExtractionIfEnabled', () => {
    const kickoffBackgroundExtractionIfEnabled = extractAsyncMethod('kickoffBackgroundExtractionIfEnabled');
    let originalWindow;

    beforeEach(() => {
        originalWindow = globalThis.window;
        globalThis.window = {
            electronAPI: {
                logError: vi.fn(),
            },
        };
    });

    afterEach(() => {
        globalThis.window = originalWindow;
    });

    function makeCtx(overrides = {}) {
        return {
            enableClipFeatures: true,
            mediaFiles: [{ path: 'a' }],
            featureWorkers: [],
            clipWorkerReady: false,
            clipModelDownloading: false,
            initializeFeaturePool: vi.fn(),
            initClipModel: vi.fn(() => Promise.resolve()),
            loadFeatureCache: vi.fn(() => Promise.resolve()),
            startBackgroundFeatureExtraction: vi.fn(() => Promise.resolve()),
            showNotification: vi.fn(),
            ...overrides,
        };
    }

    it('does nothing when CLIP is disabled', async () => {
        const ctx = makeCtx({ enableClipFeatures: false });
        await kickoffBackgroundExtractionIfEnabled.call(ctx);
        expect(ctx.initializeFeaturePool).not.toHaveBeenCalled();
        expect(ctx.initClipModel).not.toHaveBeenCalled();
        expect(ctx.loadFeatureCache).not.toHaveBeenCalled();
        expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();
        // Locks in the guard order: the CLIP-disabled return must precede the toast.
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    it('initializes feature pool, reloads cache, awaits CLIP model, and starts extraction on fresh state', async () => {
        const ctx = makeCtx();
        await kickoffBackgroundExtractionIfEnabled.call(ctx);
        expect(ctx.initializeFeaturePool).toHaveBeenCalledTimes(1);
        expect(ctx.loadFeatureCache).toHaveBeenCalledTimes(1);
        expect(ctx.initClipModel).toHaveBeenCalledTimes(1);
        expect(ctx.startBackgroundFeatureExtraction).toHaveBeenCalledTimes(1);
    });

    it('skips initializeFeaturePool when workers already exist', async () => {
        const ctx = makeCtx({ featureWorkers: [{}] });
        await kickoffBackgroundExtractionIfEnabled.call(ctx);
        expect(ctx.initializeFeaturePool).not.toHaveBeenCalled();
        expect(ctx.loadFeatureCache).toHaveBeenCalledTimes(1);
        expect(ctx.initClipModel).toHaveBeenCalledTimes(1);
        expect(ctx.startBackgroundFeatureExtraction).toHaveBeenCalledTimes(1);
    });

    it('skips initClipModel when CLIP is already ready', async () => {
        const ctx = makeCtx({ clipWorkerReady: true });
        await kickoffBackgroundExtractionIfEnabled.call(ctx);
        expect(ctx.initClipModel).not.toHaveBeenCalled();
        expect(ctx.startBackgroundFeatureExtraction).toHaveBeenCalledTimes(1);
    });

    it('still awaits initClipModel when a download is in progress (concurrent-safe IPC dedupes loads)', async () => {
        // Old behavior skipped initClipModel during download; that left clipWorkerReady=false
        // when extraction started, so all extractClipEmbedding calls returned null on cold start.
        // New behavior: always await initClipModel if not ready; underlying loadClipModel IPC is
        // concurrent-safe and resolves both calls on the same in-flight load.
        const ctx = makeCtx({ clipModelDownloading: true });
        await kickoffBackgroundExtractionIfEnabled.call(ctx);
        expect(ctx.initClipModel).toHaveBeenCalledTimes(1);
        expect(ctx.startBackgroundFeatureExtraction).toHaveBeenCalledTimes(1);
    });

    it('reloads feature cache before starting extraction', async () => {
        const order = [];
        const ctx = makeCtx({
            loadFeatureCache: vi.fn(() => {
                order.push('loadFeatureCache');
                return Promise.resolve();
            }),
            startBackgroundFeatureExtraction: vi.fn(() => {
                order.push('startBackgroundFeatureExtraction');
                return Promise.resolve();
            }),
        });
        await kickoffBackgroundExtractionIfEnabled.call(ctx);
        expect(order).toEqual(['loadFeatureCache', 'startBackgroundFeatureExtraction']);
    });

    it('awaits initClipModel before starting extraction (cold-start ordering)', async () => {
        const order = [];
        const ctx = makeCtx({
            initClipModel: vi.fn(
                () =>
                    new Promise((resolve) =>
                        setTimeout(() => {
                            order.push('initClipModel');
                            resolve();
                        }, 5)
                    )
            ),
            startBackgroundFeatureExtraction: vi.fn(() => {
                order.push('startBackgroundFeatureExtraction');
                return Promise.resolve();
            }),
        });
        await kickoffBackgroundExtractionIfEnabled.call(ctx);
        expect(order).toEqual(['initClipModel', 'startBackgroundFeatureExtraction']);
    });

    it('logs error via window.electronAPI.logError when extraction rejects', async () => {
        const ctx = makeCtx({
            startBackgroundFeatureExtraction: vi.fn(() => Promise.reject(new Error('boom'))),
        });
        await kickoffBackgroundExtractionIfEnabled.call(ctx);
        expect(globalThis.window.electronAPI.logError).toHaveBeenCalledTimes(1);
        const msg = globalThis.window.electronAPI.logError.mock.calls[0][0];
        expect(msg).toContain('boom');
    });

    it('logs error if loadFeatureCache rejects (try/catch covers all awaits)', async () => {
        const ctx = makeCtx({
            loadFeatureCache: vi.fn(() => Promise.reject(new Error('cache disk error'))),
        });
        await kickoffBackgroundExtractionIfEnabled.call(ctx);
        expect(globalThis.window.electronAPI.logError).toHaveBeenCalledTimes(1);
        expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();
    });

    it('shows a "starting" notification immediately when enabled with files loaded', async () => {
        const ctx = makeCtx();
        await kickoffBackgroundExtractionIfEnabled.call(ctx);
        expect(ctx.showNotification).toHaveBeenCalledTimes(1);
        expect(ctx.showNotification.mock.calls[0][0]).toContain('Starting feature extraction');
    });

    // R-F3b: the similarity sort's CLIP branch passes its run's signal.
    describe('with a signal (R-F3b)', () => {
        it('passes the signal to loadFeatureCache, and starts nothing once it was aborted there', async () => {
            const controller = new AbortController();
            const ctx = makeCtx({
                loadFeatureCache: vi.fn(async () => controller.abort()),
                cancelBackgroundExtraction: vi.fn(),
            });
            await kickoffBackgroundExtractionIfEnabled.call(ctx, { signal: controller.signal });
            expect(ctx.loadFeatureCache).toHaveBeenCalledWith({ signal: controller.signal });
            expect(ctx.initClipModel).not.toHaveBeenCalled();
            expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();
        });

        it('starts no extraction once the signal was aborted during the model load', async () => {
            const controller = new AbortController();
            const ctx = makeCtx({
                initClipModel: vi.fn(async () => controller.abort()),
                cancelBackgroundExtraction: vi.fn(),
            });
            await kickoffBackgroundExtractionIfEnabled.call(ctx, { signal: controller.signal });
            expect(ctx.initClipModel).toHaveBeenCalledOnce();
            expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();
        });

        it('cancels the extraction on an abort while it runs, and not after it settled', async () => {
            const controller = new AbortController();
            const ctx = makeCtx({ cancelBackgroundExtraction: vi.fn() });
            ctx.startBackgroundFeatureExtraction = vi.fn(async () => {
                controller.abort();
                expect(ctx.cancelBackgroundExtraction).toHaveBeenCalledOnce();
            });
            await kickoffBackgroundExtractionIfEnabled.call(ctx, { signal: controller.signal });
            expect(ctx.cancelBackgroundExtraction).toHaveBeenCalledOnce();

            // The listener is removed once the extraction settles: a later abort cancels nothing unrelated.
            const later = new AbortController();
            const ctx2 = makeCtx({ cancelBackgroundExtraction: vi.fn() });
            await kickoffBackgroundExtractionIfEnabled.call(ctx2, { signal: later.signal });
            later.abort();
            expect(ctx2.cancelBackgroundExtraction).not.toHaveBeenCalled();
        });
    });

    // R-F3b (d): with no signal the kickoff is unchanged. The F3 probe's shape: a cancelBackgroundExtraction from
    // elsewhere (e.g. a folder load) during the cache load does not stop the kickoff from starting its extraction.
    it('without a signal, a cancel during the cache load still lets the extraction start (unchanged)', async () => {
        let releaseLoad;
        const ctx = makeCtx({
            clipWorkerReady: true,
            loadFeatureCache: vi.fn(
                () =>
                    new Promise((resolve) => {
                        releaseLoad = resolve;
                    })
            ),
            cancelBackgroundExtraction: vi.fn(),
        });
        const kickoff = kickoffBackgroundExtractionIfEnabled.call(ctx);
        await Promise.resolve();
        ctx.cancelBackgroundExtraction();
        releaseLoad();
        await kickoff;
        expect(ctx.loadFeatureCache).toHaveBeenCalledOnce();
        expect(ctx.startBackgroundFeatureExtraction).toHaveBeenCalledOnce();
    });

    it('no-ops (no toast, no init) when no folder is loaded', async () => {
        const ctx = makeCtx({ mediaFiles: [] });
        await kickoffBackgroundExtractionIfEnabled.call(ctx);
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(ctx.initializeFeaturePool).not.toHaveBeenCalled();
        expect(ctx.loadFeatureCache).not.toHaveBeenCalled();
        expect(ctx.initClipModel).not.toHaveBeenCalled();
        expect(ctx.startBackgroundFeatureExtraction).not.toHaveBeenCalled();
    });
});

describe('restoreFeatureCachesFromHistory', () => {
    const restoreFeatureCachesFromHistory = extractMethod('restoreFeatureCachesFromHistory');

    function makeCtx() {
        return {
            featureCache: new Map(),
            clipCache: new Map(),
            featureMetadata: new Map(),
            featureCacheStore: { markChanged: vi.fn() },
        };
    }

    it('splits 576-dim mlFeatures into featureCache(64) + clipCache(512)', () => {
        const ctx = makeCtx();
        const mlFeatures = new Float32Array(576);
        for (let i = 0; i < 576; i++) mlFeatures[i] = i % 256;
        const entry = { originalPath: '/d/a.png', mlFeatures, fileSize: 1234 };

        restoreFeatureCachesFromHistory.call(ctx, entry);

        const f = ctx.featureCache.get('/d/a.png');
        const c = ctx.clipCache.get('/d/a.png');
        expect(f).toBeInstanceOf(Float32Array);
        expect(f.length).toBe(64);
        expect(c).toBeInstanceOf(Float32Array);
        expect(c.length).toBe(512);
        expect(f[0]).toBe(0);
        expect(f[63]).toBe(63);
        expect(c[0]).toBe(64);
        expect(c[511]).toBe((64 + 511) % 256);
    });

    // G2 final review F6 — CLAUDE.md "silent zero CLIP half": getCombinedFeatures zero-pads a missing CLIP
    // half, and a real CLIP embedding is unit-normalised, never all zero. Writing the zeros back would feed
    // them to training as if real.
    it('leaves clipCache alone when the 576-dim entry carries an all-zero CLIP half', () => {
        const ctx = makeCtx();
        const mlFeatures = new Float32Array(576);
        for (let i = 0; i < 64; i++) mlFeatures[i] = i + 1;
        const entry = { originalPath: '/d/z.png', mlFeatures: Array.from(mlFeatures), fileSize: 7 };

        restoreFeatureCachesFromHistory.call(ctx, entry);

        expect(Array.from(ctx.featureCache.get('/d/z.png'))).toEqual(Array.from(mlFeatures.slice(0, 64)));
        expect(ctx.clipCache.has('/d/z.png')).toBe(false);
        expect(ctx.featureMetadata.get('/d/z.png')).toEqual({ size: 7, mtime: 0 });
    });

    it('restores only featureCache when mlFeatures is 64-dim', () => {
        const ctx = makeCtx();
        const mlFeatures = new Float32Array(64);
        for (let i = 0; i < 64; i++) mlFeatures[i] = i;
        const entry = { originalPath: '/d/b.png', mlFeatures, fileSize: 99 };

        restoreFeatureCachesFromHistory.call(ctx, entry);

        const f = ctx.featureCache.get('/d/b.png');
        expect(f).toBeInstanceOf(Float32Array);
        expect(f.length).toBe(64);
        expect(ctx.clipCache.has('/d/b.png')).toBe(false);
    });

    it('no-ops when mlFeatures is null or entry is null', () => {
        const ctx = makeCtx();
        restoreFeatureCachesFromHistory.call(ctx, { originalPath: '/x', mlFeatures: null, fileSize: 1 });
        restoreFeatureCachesFromHistory.call(ctx, null);
        expect(ctx.featureCache.size).toBe(0);
        expect(ctx.clipCache.size).toBe(0);
        expect(ctx.featureMetadata.size).toBe(0);
    });

    it('no-ops when mlFeatures has unexpected length', () => {
        const ctx = makeCtx();
        const entry = { originalPath: '/x', mlFeatures: new Float32Array(128), fileSize: 1 };
        restoreFeatureCachesFromHistory.call(ctx, entry);
        expect(ctx.featureCache.size).toBe(0);
        expect(ctx.clipCache.size).toBe(0);
        expect(ctx.featureMetadata.size).toBe(0);
    });

    it('restores featureMetadata with mtime:0 from entry.fileSize', () => {
        const ctx = makeCtx();
        const entry = { originalPath: '/d/c.png', mlFeatures: new Float32Array(64), fileSize: 5555 };
        restoreFeatureCachesFromHistory.call(ctx, entry);
        expect(ctx.featureMetadata.get('/d/c.png')).toEqual({ size: 5555, mtime: 0 });
    });

    it('counts a restore of features as a change of the visit, and nothing else (close-out round 2, N1)', () => {
        const ctx = makeCtx();
        restoreFeatureCachesFromHistory.call(ctx, {
            originalPath: '/d/c.png',
            mlFeatures: new Float32Array(64),
            fileSize: 1,
        });
        expect(ctx.featureCacheStore.markChanged).toHaveBeenCalledTimes(1);
        restoreFeatureCachesFromHistory.call(ctx, { originalPath: '/d/e.png', mlFeatures: null, fileSize: 1 });
        restoreFeatureCachesFromHistory.call(ctx, { originalPath: '/d/f.png', mlFeatures: new Float32Array(128) });
        expect(ctx.featureCacheStore.markChanged).toHaveBeenCalledTimes(1);
    });

    it("restores featureMetadata with the file's mtime when the entry recorded it (review #6)", () => {
        // An mtime of 0 never matches a real stat, so the store's save skips the entry, and one such file kept an
        // unread visit's full-coverage save (all or nothing) from ever writing. move-file is a rename, so the
        // file comes back with the mtime it left with.
        const ctx = makeCtx();
        const entry = { originalPath: '/d/c.png', mlFeatures: new Float32Array(64), fileSize: 5555, fileMtimeMs: 7000 };
        restoreFeatureCachesFromHistory.call(ctx, entry);
        expect(ctx.featureMetadata.get('/d/c.png')).toEqual({ size: 5555, mtime: 7000 });
    });
});

describe('isJxl', () => {
    const isJxl = extractMethod('isJxl');
    it('matches .jxl including double/stacked extensions', () => {
        expect(isJxl.call({}, 'a.jxl')).toBe(true);
        expect(isJxl.call({}, 'photo.jpg.jxl')).toBe(true);
        expect(isJxl.call({}, 'loop.gif.jxl')).toBe(true);
        expect(isJxl.call({}, 'name.jpeg.jpg.jxl')).toBe(true);
        expect(isJxl.call({}, 'C:\\x\\b.png.JXL')).toBe(true); // case-insensitive
    });
    it('does not match non-jxl paths', () => {
        expect(isJxl.call({}, 'a.jpg')).toBe(false);
        expect(isJxl.call({}, 'a.jxl.png')).toBe(false);
        expect(isJxl.call({}, 'jxl')).toBe(false);
    });
});

describe('computeJxlFrameSchedule', () => {
    const fn = extractMethod('computeJxlFrameSchedule');
    it('passes through ms durations and floors zero/short frames to MIN_MS (20)', () => {
        // jxl-oxide RenderResult.duration is in MILLISECONDS already (e.g. 300, 400).
        expect(fn.call({}, [{ duration: 300 }, { duration: 400 }, { duration: 0 }])).toEqual([300, 400, 20]);
    });
    it('handles a single frame', () => {
        expect(fn.call({}, [{ duration: 0 }])).toEqual([20]);
    });
});

describe('applyPredictionSortResult', () => {
    const applyPredictionSortResult = extractMethod('applyPredictionSortResult');

    // G3 member 4: an order that lost a listed file took it out of the session's list.
    it('keeps a listed file the result omits, after the ordered ones, with no new score', () => {
        const ctx = baseCtx();
        applyPredictionSortResult.call(ctx, { sortedFilenames: ['c.png', 'a.png'], scores: { 'c.png': 0.9 } });
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['c.png', 'a.png', 'b.png']);
        expect(ctx.predictionScores.has('/d/b.png')).toBe(false);
    });

    it('a name the list does not hold changes nothing, and a result of only those is "No files to sort"', () => {
        const ctx = baseCtx();
        ctx.showNotification = vi.fn();
        expect(applyPredictionSortResult.call(ctx, { sortedFilenames: ['gone.png'] })).toBe(false);
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['a.png', 'b.png', 'c.png']);
        expect(ctx.showNotification).toHaveBeenCalledWith('No files to sort', 'warning');
    });

    function baseCtx() {
        return {
            mediaFiles: [
                { name: 'a.png', path: '/d/a.png' },
                { name: 'b.png', path: '/d/b.png' },
                { name: 'c.png', path: '/d/c.png' },
            ],
            predictionScores: new Map(),
            currentIndex: 2,
            isSortedByPrediction: false,
            showMedia: () => {},
            updateSortPredictionButton: () => {},
            showNotification: () => {},
            _onOrderChanged: vi.fn(),
            likeOrSkip: new LikeOrSkip.SkipTracker(),
            mlComparePairIndex: 3,
        };
    }

    it('a fresh sort announces ai-fresh and lands on the top file', () => {
        const ctx = baseCtx();
        applyPredictionSortResult.call(ctx, { sortedFilenames: ['c.png', 'b.png', 'a.png'] });
        expect(ctx._onOrderChanged).toHaveBeenCalledWith('ai-fresh');
        expect(ctx.currentIndex).toBe(0);
    });

    it('a re-sort parks the skips first and lands on the new best unjudged file (G2)', () => {
        const ctx = baseCtx();
        ctx.likeOrSkip.activate();
        ctx.likeOrSkip.recordSkip('/d/a.png');
        const notice = vi.fn();
        ctx.showNotification = notice;
        applyPredictionSortResult.call(ctx, { sortedFilenames: ['c.png', 'b.png', 'a.png'] }, { resort: true });
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['a.png', 'c.png', 'b.png']);
        expect(ctx.currentIndex).toBe(1);
        expect(ctx.mlComparePairIndex).toBe(0);
        expect(ctx._onOrderChanged).toHaveBeenCalledWith('ai-resort');
        expect(notice).toHaveBeenCalledWith('Re-sorted by predicted preference', 'success');
    });

    it('reorders mediaFiles and syncs predictionScores from scores', () => {
        const ctx = baseCtx();
        const applied = applyPredictionSortResult.call(ctx, {
            sortedFilenames: ['b.png', 'a.png', 'c.png'],
            scores: { 'a.png': 0.3, 'b.png': 0.95, 'c.png': 0.1 },
        });
        expect(applied).toBe(true);
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['b.png', 'a.png', 'c.png']);
        expect(ctx.predictionScores.get('/d/b.png')).toBe(0.95);
        expect(ctx.isSortedByPrediction).toBe(true);
        expect(ctx.currentIndex).toBe(0);
    });

    it('does not throw when scores is absent', () => {
        const ctx = baseCtx();
        expect(() =>
            applyPredictionSortResult.call(ctx, { sortedFilenames: ['a.png', 'b.png', 'c.png'] })
        ).not.toThrow();
        expect(ctx.isSortedByPrediction).toBe(true);
    });

    it('returns false and leaves state unsorted when sortedFilenames is null', () => {
        const ctx = baseCtx();
        const applied = applyPredictionSortResult.call(ctx, { sortedFilenames: null, reason: 'not enough ratings' });
        expect(applied).toBe(false);
        expect(ctx.isSortedByPrediction).toBe(false);
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['a.png', 'b.png', 'c.png']);
    });
});

describe('sortComplete stale-guard + runMlSort resolution', () => {
    const handleMlWorkerMessage = extractMethod('handleMlWorkerMessage');

    it('ignores a sortComplete whose sortRunId does not match the current run', () => {
        let resolved = null;
        const ctx = {
            sortRunId: 5,
            _mlSortResolve: (v) => (resolved = v),
            _mlSortReject: null,
            clearProgressNotification: () => {},
        };
        handleMlWorkerMessage.call(ctx, {
            type: 'sortComplete',
            sortRunId: 4, // stale
            sortedFilenames: ['a.png'],
        });
        expect(resolved).toBeNull(); // resolver NOT called
    });

    it('resolves the pending promise when sortRunId matches', () => {
        let resolved = null;
        const ctx = {
            sortRunId: 5,
            _mlSortResolve: (v) => (resolved = v),
            _mlSortReject: null,
            clearProgressNotification: () => {},
        };
        handleMlWorkerMessage.call(ctx, {
            type: 'sortComplete',
            sortRunId: 5,
            sortedFilenames: ['b.png', 'a.png'],
            scores: { 'a.png': 0.1, 'b.png': 0.9 },
        });
        expect(resolved).toEqual({
            sortedFilenames: ['b.png', 'a.png'],
            scores: { 'a.png': 0.1, 'b.png': 0.9 },
            reason: undefined,
        });
        expect(ctx._mlSortResolve).toBeNull(); // cleared after resolving
    });

    it('treats a sortComplete with no sortRunId (legacy) as matching', () => {
        let resolved = null;
        const ctx = {
            sortRunId: 0,
            _mlSortResolve: (v) => (resolved = v),
            _mlSortReject: null,
            clearProgressNotification: () => {},
        };
        handleMlWorkerMessage.call(ctx, { type: 'sortComplete', sortedFilenames: ['a.png'] });
        expect(resolved).not.toBeNull();
    });

    it('resolves with {sortedFilenames:null, reason} on the worker-failure path (matching sortRunId)', () => {
        let resolved = null;
        const ctx = {
            sortRunId: 3,
            _mlSortResolve: (v) => (resolved = v),
            _mlSortReject: null,
            clearProgressNotification: () => {},
        };
        handleMlWorkerMessage.call(ctx, {
            type: 'sortComplete',
            sortRunId: 3,
            sortedFilenames: null,
            reason: 'Sorting failed: boom',
        });
        expect(resolved).toEqual({
            sortedFilenames: null,
            scores: undefined,
            reason: 'Sorting failed: boom',
        });
    });

    // The ML worker answers `trainHistorical` and `sortByPrediction` with its own progress
    // messages. Routed to updateProgressNotification they rebuild the shared element as plain
    // text — killing Cancel for the tail of the training phase and the whole scoring phase,
    // which would have silently undone the G5 fix one phase later.
    it('keeps worker progress in the cancelable card while a prediction sort owns it', () => {
        const ctx = {
            isPredictionSorting: true,
            updateSortProgress: vi.fn(),
            updateProgressNotification: vi.fn(),
        };

        handleMlWorkerMessage.call(ctx, {
            type: 'progress',
            message: 'Scoring files...',
            current: 5,
            total: 100,
        });

        expect(ctx.updateSortProgress).toHaveBeenCalledWith({
            phase: 'Scoring files...',
            current: 5,
            total: 100,
        });
        expect(ctx.updateProgressNotification).not.toHaveBeenCalled();
    });

    it('keeps the plain-text notification, with counts, when no sort owns the element', () => {
        // e.g. requestPredictionScores() firing outside an active sort (handleCancel's undo
        // branches, initComplete, background extraction) — no card, no Cancel.
        const ctx = {
            isPredictionSorting: false,
            updateSortProgress: vi.fn(),
            updateProgressNotification: vi.fn(),
        };

        handleMlWorkerMessage.call(ctx, {
            type: 'progress',
            message: 'Scoring files...',
            current: 5,
            total: 100,
        });

        expect(ctx.updateProgressNotification).toHaveBeenCalledWith('Scoring files... 5/100');
        expect(ctx.updateSortProgress).not.toHaveBeenCalled();
    });

    it('leaves a similarity sort’s card alone rather than demoting it', () => {
        // requestPredictionScores() fires on its own when background extraction finishes with
        // a ready model, so worker progress can land while handleSortBySimilarity owns the
        // card. Plain-text form would destroy THAT sort's Cancel button; writing our phase
        // into it would mislabel it. Neither: the background scoring just goes unreported.
        const ctx = {
            isPredictionSorting: false,
            isComputingHashes: true,
            updateSortProgress: vi.fn(),
            updateProgressNotification: vi.fn(),
        };

        handleMlWorkerMessage.call(ctx, {
            type: 'progress',
            message: 'Scoring files...',
            current: 5,
            total: 100,
        });

        expect(ctx.updateProgressNotification).not.toHaveBeenCalled();
        expect(ctx.updateSortProgress).not.toHaveBeenCalled();
    });

    it('omits the counts suffix for a countless worker progress message', () => {
        const ctx = {
            isPredictionSorting: false,
            updateSortProgress: vi.fn(),
            updateProgressNotification: vi.fn(),
        };

        handleMlWorkerMessage.call(ctx, { type: 'progress', message: 'Training complete' });

        expect(ctx.updateProgressNotification).toHaveBeenCalledWith('Training complete');
    });
});

describe('initComplete / trainComplete — version capture + worker-promise callbacks (G1)', () => {
    const handleMlWorkerMessage = extractMethod('handleMlWorkerMessage');

    // `featureDim` was captured here and read by nothing (final whole-branch review, minor); it
    // is dropped. The `toEqual` (not `toMatchObject`) is what keeps that true: a re-added but
    // unused field fails this test rather than accumulating silently. The worker still SENDS it,
    // and OnlineLogisticRegression.isCompatible still enforces it on load.
    it('captures mlModelVersion/trainingConfigVersion from initComplete and nothing else', () => {
        const ctx = { mediaFiles: [], updateSortPredictionButton: () => {} };
        handleMlWorkerMessage.call(ctx, {
            type: 'initComplete',
            stats: { isReady: false },
            modelVersion: 3,
            featureDim: 576,
            trainingConfigVersion: 1,
        });
        expect(ctx._mlWorkerVersions).toEqual({ mlModelVersion: 3, trainingConfigVersion: 1 });
    });

    it('defaults each captured version to 0 when the worker omits it', () => {
        const ctx = { mediaFiles: [], updateSortPredictionButton: () => {} };
        handleMlWorkerMessage.call(ctx, { type: 'initComplete', stats: { isReady: false } });
        expect(ctx._mlWorkerVersions).toEqual({ mlModelVersion: 0, trainingConfigVersion: 0 });
    });

    // Decision D6 made showMlLearningIndicator the once-per-sort training report; the
    // trainComplete toast said the same two numbers moments earlier. It is removed — and the
    // removal matters beyond redundancy, because showNotification evicts the oldest element once
    // five stack and the sort progress card is itself a notification element.
    it('does not raise a training toast on trainComplete', () => {
        const showNotification = vi.fn();
        const ctx = {
            mediaFiles: [],
            showNotification,
            requestPredictionScores: vi.fn(),
            updateSortPredictionButton: () => {},
        };
        handleMlWorkerMessage.call(ctx, {
            type: 'trainComplete',
            modelState: { weights: [1] },
            stats: { isReady: true, positiveCount: 412, negativeCount: 380, totalSamples: 792 },
        });
        expect(showNotification).not.toHaveBeenCalled();
        expect(ctx.mlStats).toMatchObject({ positiveCount: 412 }); // sentinel: the case DID run
    });

    // `modelWasReset` joined the payload in the final whole-branch review (Important 2): a worker
    // that could not restore the saved model still replies here with valid-shaped all-zero stats,
    // so it is the only thing distinguishing a real load from a silently fabricated empty model.
    it('settles a pending _runWorkerInit callback with {stats, modelWasReset} and clears it', () => {
        let resolved = null;
        const ctx = {
            mediaFiles: [],
            updateSortPredictionButton: () => {},
            _initCompleteCallback: (payload) => (resolved = payload),
        };
        handleMlWorkerMessage.call(ctx, { type: 'initComplete', stats: { isReady: true, positiveCount: 3 } });
        expect(resolved).toEqual({ stats: { isReady: true, positiveCount: 3 }, modelWasReset: false });
        expect(ctx._initCompleteCallback).toBeNull();
    });

    it('does not throw when no _initCompleteCallback is pending', () => {
        const ctx = { mediaFiles: [], updateSortPredictionButton: () => {} };
        expect(() =>
            handleMlWorkerMessage.call(ctx, { type: 'initComplete', stats: { isReady: false } })
        ).not.toThrow();
    });

    it('settles a pending _runWorkerTraining callback with {stats, modelState} and clears it', () => {
        let resolved = null;
        const ctx = {
            requestPredictionScores: () => {},
            _trainingCompleteCallback: (payload) => (resolved = payload),
        };
        const stats = { isReady: true, totalSamples: 0, positiveCount: 0, negativeCount: 0 };
        const modelState = { weights: [1] };
        handleMlWorkerMessage.call(ctx, { type: 'trainComplete', stats, modelState });
        expect(resolved).toEqual({ stats, modelState });
        expect(ctx._trainingCompleteCallback).toBeNull();
    });

    it('does not throw when no _trainingCompleteCallback is pending', () => {
        const ctx = { requestPredictionScores: () => {} };
        const stats = { isReady: false, totalSamples: 0 };
        expect(() => handleMlWorkerMessage.call(ctx, { type: 'trainComplete', stats, modelState: {} })).not.toThrow();
    });
});

describe('runMlSort', () => {
    const runMlSort = extractMethod('runMlSort');

    it('posts getSortedOrder and stores the pending resolvers', () => {
        const posted = [];
        const ctx = {
            mlWorker: { postMessage: (m) => posted.push(m) },
            _mlSortResolve: null,
            _mlSortReject: null,
        };
        const p = runMlSort.call(ctx, { 'a.png': [1, 2] }, 7);
        p.catch(() => {}); // never settles in this test; avoid a dangling rejection
        expect(posted).toEqual([{ type: 'getSortedOrder', data: { allFeatures: { 'a.png': [1, 2] }, sortRunId: 7 } }]);
        expect(typeof ctx._mlSortResolve).toBe('function');
        expect(typeof ctx._mlSortReject).toBe('function');
    });

    it('rejects with "ML worker not available" when this.mlWorker is null', async () => {
        const ctx = { mlWorker: null, _mlSortResolve: null, _mlSortReject: null };
        await expect(runMlSort.call(ctx, {}, 1)).rejects.toThrow('ML worker not available');
    });

    it('rejects a superseded prior sort when called again', async () => {
        const ctx = { mlWorker: { postMessage: () => {} }, _mlSortResolve: null, _mlSortReject: null };
        const first = runMlSort.call(ctx, {}, 1);
        const second = runMlSort.call(ctx, {}, 2);
        second.catch(() => {}); // still pending; avoid a dangling rejection
        await expect(first).rejects.toThrow('superseded');
    });
});

describe('_abortInFlightPredictionSort', () => {
    const _abortInFlightPredictionSort = extractMethod('_abortInFlightPredictionSort');

    it('bumps sortRunId, aborts the controller, and settles the pending ML sort promise', () => {
        const controller = new AbortController();
        const rejectSpy = vi.fn();
        const ctx = {
            sortRunId: 5,
            sortAbortController: controller,
            _mlSortResolve: () => {},
            _mlSortReject: rejectSpy,
        };
        _abortInFlightPredictionSort.call(ctx);
        expect(ctx.sortRunId).toBe(6);
        expect(controller.signal.aborted).toBe(true);
        expect(ctx._mlSortResolve).toBeNull();
        expect(ctx._mlSortReject).toBeNull();
        expect(rejectSpy).toHaveBeenCalledTimes(1);
        const rejectedWith = rejectSpy.mock.calls[0][0];
        expect(rejectedWith).toBeInstanceOf(Error);
        expect(rejectedWith.message).toBe('folder changed');
    });

    it('does not throw when there is no pending ML sort promise', () => {
        const controller = new AbortController();
        const ctx = {
            sortRunId: 0,
            sortAbortController: controller,
            _mlSortResolve: null,
            _mlSortReject: null,
        };
        expect(() => _abortInFlightPredictionSort.call(ctx)).not.toThrow();
        expect(ctx.sortRunId).toBe(1);
        expect(controller.signal.aborted).toBe(true);
        expect(ctx._mlSortResolve).toBeNull();
        expect(ctx._mlSortReject).toBeNull();
    });
});

describe('handleSortByPrediction lifecycle', () => {
    const handleSortByPrediction = extractAsyncMethod('handleSortByPrediction');

    // Every ctx makeCtx() hands out, checked by the afterEach below. PR #69 review round 2: the
    // lease counter was scaffolded here with a rationale ("assert the release happens on every
    // exit path") that no test actually executed. Enforced as a blanket invariant rather than an
    // assertion per bail-path test, so a future exit path added to handleSortByPrediction is
    // covered by whatever test exercises it, without anyone remembering to opt in — the four
    // cancel/abort branches this reaches are exactly the ones the source-text ordering test
    // cannot see.
    const leaseCtxs = [];

    afterEach(() => {
        // Drain BEFORE asserting: a failing expect() throws out of the hook, so clearing
        // afterwards would leave the leaked ctx in the array and fail every later test's
        // afterEach too — turning one leak into sixteen failures that name the wrong tests.
        const seen = leaseCtxs.splice(0, leaseCtxs.length);
        for (const ctx of seen) {
            expect(ctx.clipLeases, 'a lease outlived the sort — the release is not on every exit path').toBe(0);
        }
    });

    function makeCtx(overrides = {}) {
        const phases = [];
        const ctx = {
            isTournamentMode: false,
            isMlEnabled: true,
            _refuseIfNeedsRegrant: () => false,
            _onOrderChanged: vi.fn(),
            isSortedByPrediction: false,
            mlWorker: {},
            featureWorkers: [{}],
            mlStats: { isReady: true },
            mediaFiles: [
                { name: 'a.png', path: '/d/a.png' },
                { name: 'b.png', path: '/d/b.png' },
            ],
            originalMediaFiles: [],
            featureCache: new Map([
                ['/d/a.png', new Float32Array(64)],
                ['/d/b.png', new Float32Array(64)],
            ]),
            get sorting() {
                return fieldSortState(this);
            },
            sortAbortController: null,
            sortRunId: 0,
            isPredictionSorting: false,
            isComputingHashes: false,
            extractionProgressSink: null,
            enableClipFeatures: false,
            // spies / stubs:
            showNotification: () => {},
            updateSortPredictionButton: () => {},
            updateSortProgress: (p) => phases.push(p.phase),
            clearProgressNotification: vi.fn(),
            loadFeatureCache: () => Promise.resolve(),
            startBackgroundFeatureExtraction: () => Promise.resolve(),
            cancelBackgroundExtraction: () => {},
            getCombinedFeatures: (_p) => new Float32Array(576),
            mlTraining: {
                ensureTrainedModel: () =>
                    Promise.resolve({ source: 'trained', stats: { isReady: true }, fingerprint: 'fp', descriptor: {} }),
            },
            showMlLearningIndicator: () => {},
            initializeMlWorker: () => {},
            initializeFeaturePool: () => {},
            initClipModel: () => {},
            // G4: the sort holds a CLIP lease for its whole body. Counted here, and checked back
            // to zero by this block's afterEach on every exit path — success, early return,
            // cancel and throw alike.
            clipLeases: 0,
            _acquireClipLease: function () {
                this.clipLeases++;
            },
            _releaseClipLease: function () {
                this.clipLeases--;
            },
            runMlSort: () => Promise.resolve({ sortedFilenames: ['b.png', 'a.png'], scores: {} }),
            applyPredictionSortResult: function (r) {
                this.mediaFiles = r.sortedFilenames.map((n) => this.mediaFiles.find((f) => f.name === n));
                this.isSortedByPrediction = true;
                return true;
            },
            showMedia: () => {},
            _logSortPerf: vi.fn(),
            moveHistory: [],
            _pendingStaleMark: null,
            _refuseIfFileOpInFlight: extractMethod('_refuseIfFileOpInFlight'),
            _refuseIfFolderLoadInFlight: extractMethod('_refuseIfFolderLoadInFlight'),
            _waitForRenderIdle: extractAsyncMethod('_waitForRenderIdle'),
            _invalidateSimilarityRun: vi.fn(),
            // The toggle-off delegates to the shared Restore Order protocol (PR #85 #21).
            _restoreOriginalOrder: extractAsyncMethod('_restoreOriginalOrder'),
            _originalOrderOverLive: extractMethod('_originalOrderOverLive'),
            ...overrides,
        };
        if (!ctx.featureCacheStore) {
            // The visit has read its cache already, so Phase 1 skips the read (spec my call 4).
            ctx.featureCacheStore = stubFeatureCacheStore(ctx);
            ctx.moduleHost = stubModuleHost();
            ctx.featureCacheStore.needsRead = vi.fn(() => false);
        }
        ctx._phases = phases;
        leaseCtxs.push(ctx);
        return ctx;
    }

    it('renders a progress card before the first await and applies the sort', async () => {
        const ctx = makeCtx();
        await handleSortByPrediction.call(ctx);
        expect(ctx._phases[0]).toMatch(/Preparing|Loading/);
        expect(ctx.isSortedByPrediction).toBe(true);
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['b.png', 'a.png']);
        expect(ctx.sortAbortController).toBeNull(); // finally cleaned up
        expect(ctx.isPredictionSorting).toBe(false);
        // ensureTrainedModel itself never tears the card down (it has no clearProgressNotification
        // dependency at all) — handleSortByPrediction's finally is the single owner, on the
        // success path too, not just on cancel.
        expect(ctx.clearProgressNotification).toHaveBeenCalled();
        // G2 PR 1 (A9, F2): an AI sort replaces any pending similarity offer and makes an in-flight Show stale.
        expect(ctx._invalidateSimilarityRun).toHaveBeenCalledOnce();
    });

    it('takes the out-of-date mark before training reads the folders, and clears the pending mark on exit (G2)', async () => {
        const earlier = { actionType: 'like' };
        let markAtTraining;
        const ctx = makeCtx({ moveHistory: [earlier] });
        ctx.mlTraining = {
            ensureTrainedModel: () => {
                markAtTraining = ctx._pendingStaleMark;
                ctx.moveHistory.push({ actionType: 'like' }); // a rating made while training runs
                return Promise.resolve({
                    source: 'trained',
                    stats: { isReady: true },
                    fingerprint: 'fp',
                    descriptor: {},
                });
            },
        };
        await handleSortByPrediction.call(ctx);
        expect(markAtTraining).toEqual([earlier]);
        expect(markAtTraining[0]).toBe(earlier);
        expect(ctx._pendingStaleMark).toBeNull();
    });

    it('bails unsorted when aborted during the load phase', async () => {
        // The visit has not read its cache, so Phase 1 calls loadFeatureCache, where the abort fires. With makeCtx's
        // needsRead() false the read never ran, and the test passed on the sort's own catch of runMlSort's throw
        // (review #11). Only an early bail leaves training uncalled and the outcome 'cancelled'.
        const ensureTrainedModel = vi.fn();
        const loadFeatureCache = vi.fn(function () {
            this.sortAbortController.abort(); // user cancels mid-load
            return Promise.resolve();
        });
        const ctx = makeCtx({
            loadFeatureCache,
            mlTraining: { ensureTrainedModel },
            runMlSort: () => {
                throw new Error('runMlSort must not be reached after cancel');
            },
        });
        ctx.featureCacheStore.needsRead = vi.fn(() => true);
        await handleSortByPrediction.call(ctx);
        expect(loadFeatureCache).toHaveBeenCalledTimes(1);
        expect(loadFeatureCache.mock.calls[0][0].signal.aborted).toBe(true); // the sort's own signal
        expect(ensureTrainedModel).not.toHaveBeenCalled();
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
        expect(ctx.isSortedByPrediction).toBe(false);
        expect(ctx.sortAbortController).toBeNull();
        expect(ctx.isPredictionSorting).toBe(false);
    });

    it('bails unsorted when cancelled during the training phase', async () => {
        const startBackgroundFeatureExtraction = vi.fn(() => Promise.resolve());
        const runMlSort = vi.fn(() => Promise.resolve({ sortedFilenames: ['b.png', 'a.png'], scores: {} }));
        const ctx = makeCtx({
            // Not ready yet, so the training branch actually runs.
            mlStats: { isReady: false, positiveCount: 0, negativeCount: 0 },
            // b.png missing from the cache, so Phase 2 would call
            // startBackgroundFeatureExtraction if execution got that far.
            // That's the proof point: Phase 2's OWN post-await abort check would otherwise
            // independently catch this same aborted signal and mask a missing training-phase
            // check — asserting only runMlSort/isSortedByPrediction/finally-cleanup would still
            // pass even with the training-phase guard deleted, since Phase 2's check downstream
            // throws 'cancelled' anyway once mlStats looks ready. Pinning on
            // startBackgroundFeatureExtraction never being called is what actually isolates the
            // training-phase guard.
            featureCache: new Map([['/d/a.png', new Float32Array(64)]]),
            mlTraining: {
                ensureTrainedModel: () => {
                    ctx.sortAbortController.abort(); // user cancels mid-training
                    // Mirrors ensureTrainedModel's own real behavior: every abort check inside
                    // it returns the {source:'skipped', stats:null} miss shape, never a trained
                    // result — an aborted call cannot also report a usable model.
                    return Promise.resolve({ source: 'skipped', stats: null, fingerprint: null, descriptor: null });
                },
            },
            startBackgroundFeatureExtraction,
            runMlSort,
        });
        await handleSortByPrediction.call(ctx);
        expect(startBackgroundFeatureExtraction).not.toHaveBeenCalled();
        expect(runMlSort).not.toHaveBeenCalled();
        expect(ctx.isSortedByPrediction).toBe(false);
        expect(ctx.sortAbortController).toBeNull();
        expect(ctx.isPredictionSorting).toBe(false);
        // ensureTrainedModel deliberately clears nothing on any path; this finally is
        // the single owner of card teardown, so the cancel path must be covered HERE or a
        // cancelled sort leaves its card on screen forever.
        expect(ctx.clearProgressNotification).toHaveBeenCalled();
    });

    it('bails unsorted when aborted during the extraction phase', async () => {
        const runMlSort = vi.fn(() => Promise.resolve({ sortedFilenames: ['b.png', 'a.png'], scores: {} }));
        const ctx = makeCtx({
            // One file missing from the cache so uncachedFiles stays non-empty: Phase 2
            // actually gets a chance to run.
            featureCache: new Map([['/d/a.png', new Float32Array(64)]]),
            startBackgroundFeatureExtraction: function () {
                this.sortAbortController.abort(); // user cancels mid-extraction
                return Promise.resolve();
            },
            runMlSort,
        });
        await handleSortByPrediction.call(ctx);
        // Phase 3 has its own (separate) abort guard, so asserting only on the final flags
        // would still pass even if the Phase-2 guard were deleted (the pipeline would just
        // run one phase further before bailing). Asserting runMlSort was never invoked pins
        // down THIS guard specifically.
        expect(runMlSort).not.toHaveBeenCalled();
        expect(ctx.isSortedByPrediction).toBe(false);
        expect(ctx.sortAbortController).toBeNull();
        expect(ctx.isPredictionSorting).toBe(false);
    });

    it('ends as cancelled when a folder switch ends Phase 2 before the listing aborts the sort (review #10)', async () => {
        // _switchToFolderNow cancels the extraction and empties the list at its reset; loadFolder aborts the sort
        // only once the new folder's listing returns. In between, the collect loop ran over the empty list and the
        // sort ended with a sticky "Could not extract features from any files".
        const showNotification = vi.fn();
        const ctx = makeCtx({
            showNotification,
            featureCache: new Map([['/d/a.png', new Float32Array(64)]]),
            startBackgroundFeatureExtraction: function () {
                this.mediaFiles = [];
                this._folderLoadInFlight = true;
                return Promise.resolve();
            },
        });
        await handleSortByPrediction.call(ctx);
        expect(showNotification).toHaveBeenCalledWith('Sorting cancelled', 'info');
        expect(showNotification).not.toHaveBeenCalledWith('Could not extract features from any files', 'error');
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
    });

    it('refuses to start while a folder is loading, instead of cancelling itself (close-out R2)', async () => {
        // loadFolder sets the new list, then awaits the bulk-rated read and the first render; the button stays
        // clickable. isLive (review #10) then cancelled the new sort about 4 ms after the click.
        const showNotification = vi.fn();
        const ctx = makeCtx({ _folderLoadInFlight: true, showNotification });
        await handleSortByPrediction.call(ctx);
        expect(showNotification).toHaveBeenCalledWith('Wait for the folder to finish loading', 'info');
        expect(showNotification).not.toHaveBeenCalledWith('Sorting cancelled', 'info');
        expect(ctx._logSortPerf).not.toHaveBeenCalled();
        expect(ctx.clipLeases).toBe(0);
    });

    it('bails unsorted when aborted during the sort phase', async () => {
        // makeCtx's defaults: the visit has read its cache (needsRead() false), so the load is
        // skipped, and both files are in the cache, so extraction is too. This reaches Phase 3,
        // where the abort fires.
        const ctx = makeCtx({
            runMlSort: function () {
                this.sortAbortController.abort(); // user cancels mid-sort
                return Promise.resolve({ sortedFilenames: ['b.png', 'a.png'], scores: {} });
            },
        });
        await handleSortByPrediction.call(ctx);
        // applyPredictionSortResult (the default mock) is what flips isSortedByPrediction to
        // true — if the post-runMlSort abort check were removed, it WOULD run and this would
        // flip true, so this assertion genuinely exercises that guard.
        expect(ctx.isSortedByPrediction).toBe(false);
        expect(ctx.sortAbortController).toBeNull();
        expect(ctx.isPredictionSorting).toBe(false);
    });

    it('skips the on-disk reload when this folder visit has already read its cache', async () => {
        // The Phase-1 gate is the visit's read, once per visit (spec my call 4): a repeat sort must
        // NOT replay the ~40s load, yet the sort still applies from the in-memory features.
        const loadFeatureCache = vi.fn(() => Promise.resolve());
        const ctx = makeCtx({ loadFeatureCache });
        await handleSortByPrediction.call(ctx);
        expect(ctx.featureCacheStore.needsRead).toHaveBeenCalled();
        expect(loadFeatureCache).not.toHaveBeenCalled();
        expect(ctx.isSortedByPrediction).toBe(true);
    });

    it('reads the cache when this visit has not, even with every file already in memory', async () => {
        // Changed on purpose (spec my call 4): it used to skip whenever every file was in memory, so a small
        // folder browsed end to end was never read and, under D2, never saved.
        const loadFeatureCache = vi.fn(() => Promise.resolve());
        const ctx = makeCtx({ loadFeatureCache });
        ctx.featureCacheStore.needsRead = vi.fn(() => true);
        expect(ctx.mediaFiles.every((f) => ctx.featureCache.has(f.path))).toBe(true);
        await handleSortByPrediction.call(ctx);
        expect(loadFeatureCache).toHaveBeenCalledTimes(1);
    });

    it('is a no-op re-entrant call while a sort is already running', async () => {
        const ctx = makeCtx({ isPredictionSorting: true });
        await handleSortByPrediction.call(ctx);
        expect(ctx._phases.length).toBe(0); // returned immediately
    });

    it('waits for the CLIP model before calling ensureTrainedModel', async () => {
        // The un-awaited initClipModel() left clipWorkerReady false for extractClipEmbedding
        // calls made while ensureTrainedModel collects the training set — those files would
        // silently get a 576-dim vector whose CLIP half (dims 64..576) was all zeros.
        const order = [];
        const ctx = makeCtx({
            mlWorker: null, // forces the lazy-init branch
            enableClipFeatures: true,
            mlStats: { isReady: false, positiveCount: 0, negativeCount: 0 },
            initializeMlWorker: function () {
                this.mlWorker = {};
            },
            initClipModel: async function () {
                order.push('clip:start');
                // Must outlast the lazy-init block's own 100ms settle sleep. Both timers are
                // registered before either fires and setTimeout preserves delay order, so this
                // is deterministic, not a race: with the call left un-awaited, `train` would be
                // reached on the 100ms timer while this one is still pending.
                await new Promise((r) => setTimeout(r, 400));
                this.clipWorkerReady = true;
                order.push('clip:done');
            },
            mlTraining: {
                ensureTrainedModel: () => {
                    order.push(`train(clipReady=${ctx.clipWorkerReady === true})`);
                    ctx.mlStats = { isReady: true };
                    return Promise.resolve({ source: 'trained', stats: ctx.mlStats });
                },
            },
        });

        await handleSortByPrediction.call(ctx);

        expect(order).toEqual(['clip:start', 'clip:done', 'train(clipReady=true)']);
        expect(ctx._phases).toContain('Loading CLIP model…');
    });

    it('awaits the CLIP model on a second sort too, not just the first lazy-init (G1 — load-bearing)', async () => {
        // initClipModel() used to sit INSIDE the lazy-init `if`, so a repeat sort within the
        // same session (mlWorker/featureWorkers already set) skipped the await entirely.
        // clipUnloadTimer nulls the CLIP model after 30s idle, so a second sort could reach
        // ensureTrainedModel (which now runs on EVERY sort) with clipWorkerReady already flipped
        // back to false — silently degrading the training set. Hoisting the await out of the
        // lazy-init `if` is what this test pins down.
        const order = [];
        const ensureTrainedModel = vi.fn(() => {
            order.push(`train(clipReady=${ctx.clipWorkerReady === true})`);
            return Promise.resolve({ source: 'trained', stats: { isReady: true } });
        });
        const ctx = makeCtx({
            mlWorker: {}, // already initialized — the lazy-init `if` must be skipped entirely
            featureWorkers: [{}],
            enableClipFeatures: true,
            clipWorkerReady: false, // e.g. clipUnloadTimer nulled it after the prior sort's idle window
            initializeMlWorker: () => {
                throw new Error('must not re-run lazy init on an already-warm session');
            },
            initClipModel: async function () {
                order.push('clip:start');
                this.clipWorkerReady = true;
                order.push('clip:done');
            },
            mlTraining: { ensureTrainedModel },
        });

        await handleSortByPrediction.call(ctx);

        expect(order).toEqual(['clip:start', 'clip:done', 'train(clipReady=true)']);
        expect(ensureTrainedModel).toHaveBeenCalledTimes(1);
    });

    it('bails after lazy-init if the ML worker never came up (G1 review round 1, Minor)', async () => {
        // initializeMlWorker()'s own catch sets isMlEnabled=false and leaves mlWorker null when
        // Worker construction throws — the top-of-method `!this.isMlEnabled` guard already
        // passed (ML was enabled when this call STARTED), so only a re-check after lazy-init
        // catches "became unavailable during THIS call." Without it, ensureTrainedModel would
        // scan and feature-extract both training folders before _runWorkerTraining discovered
        // there was no worker to post to.
        const ensureTrainedModel = vi.fn();
        const showNotification = vi.fn();
        const ctx = makeCtx({
            mlWorker: null, // forces entry into the lazy-init branch
            initializeMlWorker: function () {
                this.isMlEnabled = false;
                this.mlWorker = null;
            },
            showNotification,
            mlTraining: { ensureTrainedModel },
        });

        await handleSortByPrediction.call(ctx);

        expect(ensureTrainedModel).not.toHaveBeenCalled();
        expect(showNotification).toHaveBeenCalledWith(expect.stringContaining('unavailable'), 'warning');
        expect(ctx.isSortedByPrediction).toBe(false);
        expect(ctx.sortAbortController).toBeNull(); // finally still cleaned up
        expect(ctx.isPredictionSorting).toBe(false);
    });

    it('routes CLIP download progress into the sort card and clears the sink afterwards', async () => {
        const counted = [];
        const ctx = makeCtx({
            mlWorker: null,
            enableClipFeatures: true,
            clipProgressSink: null,
            initializeMlWorker: function () {
                this.mlWorker = {};
            },
            updateSortProgress: function (p) {
                this._phases.push(p.phase);
                if (typeof p.current === 'number') counted.push(p);
            },
            initClipModel: async function () {
                this.clipProgressSink?.(42);
                this.clipWorkerReady = true;
            },
        });

        await handleSortByPrediction.call(ctx);

        expect(counted).toContainEqual({ phase: 'Downloading CLIP model…', current: 42, total: 100 });
        expect(ctx.clipProgressSink).toBeNull(); // released, or the next sort's card is driven by a stale closure
    });

    it('skips the CLIP wait entirely when CLIP features are disabled', async () => {
        const initClipModel = vi.fn(async () => {});
        const ctx = makeCtx({
            mlWorker: null,
            enableClipFeatures: false,
            initializeMlWorker: function () {
                this.mlWorker = {};
            },
            initClipModel,
        });
        await handleSortByPrediction.call(ctx);
        expect(initClipModel).not.toHaveBeenCalled();
        expect(ctx.isSortedByPrediction).toBe(true);
    });

    it('is mutually exclusive with an in-progress similarity sort', async () => {
        // Both handlers share this.sortAbortController — if handleSortByPrediction started
        // here, it would clobber the similarity sort's controller and defeat its Cancel button.
        const ctx = makeCtx({ isComputingHashes: true });
        await handleSortByPrediction.call(ctx);
        expect(ctx._phases.length).toBe(0); // returned immediately, no progress card rendered
        expect(ctx.sortAbortController).toBeNull(); // never created — similarity sort's is untouched
        expect(ctx.isPredictionSorting).toBe(false);
        expect(ctx.isSortedByPrediction).toBe(false); // sort never applied
    });

    it('reports the training source to showMlLearningIndicator after ensureTrainedModel resolves', async () => {
        const showMlLearningIndicator = vi.fn();
        const stats = { isReady: true, positiveCount: 5, negativeCount: 5 };
        const ctx = makeCtx({
            showMlLearningIndicator,
            mlTraining: {
                ensureTrainedModel: () =>
                    Promise.resolve({ source: 'model-cache', stats, fingerprint: 'fp', descriptor: {} }),
            },
        });
        await handleSortByPrediction.call(ctx);
        expect(showMlLearningIndicator).toHaveBeenCalledWith(stats, 'model-cache');
    });

    it('does not show the learning indicator, and stops the sort, when ensureTrainedModel is skipped', async () => {
        const showMlLearningIndicator = vi.fn();
        const showNotification = vi.fn();
        const ctx = makeCtx({
            mlStats: { isReady: false, positiveCount: 0, negativeCount: 0 },
            showMlLearningIndicator,
            showNotification,
            mlTraining: {
                ensureTrainedModel: () =>
                    Promise.resolve({ source: 'skipped', stats: null, fingerprint: null, descriptor: null }),
            },
        });
        await handleSortByPrediction.call(ctx);
        expect(showMlLearningIndicator).not.toHaveBeenCalled();
        expect(ctx.isSortedByPrediction).toBe(false);
        expect(showNotification).toHaveBeenCalledWith(expect.stringContaining('Need more ratings'), 'warning');
    });

    describe('re-sort from the chip (G2)', () => {
        const resortCtx = (overrides = {}) => {
            const likeOrSkip = new LikeOrSkip.SkipTracker();
            likeOrSkip.activate();
            const original = [
                { name: 'b.png', path: '/d/b.png' },
                { name: 'a.png', path: '/d/a.png' },
            ];
            return makeCtx({
                isSortedByPrediction: true,
                likeOrSkip,
                originalMediaFiles: original,
                applyPredictionSortResult: vi.fn(() => true),
                runMlSort: vi.fn(() => Promise.resolve({ sortedFilenames: ['b.png', 'a.png'], scores: {} })),
                ...overrides,
            });
        };

        it('re-sorts instead of restoring the order, and passes resort on', async () => {
            const ctx = resortCtx();
            await handleSortByPrediction.call(ctx, { resort: true });
            expect(ctx.runMlSort).toHaveBeenCalledOnce();
            expect(ctx.applyPredictionSortResult).toHaveBeenCalledWith(expect.anything(), { resort: true });
            expect(ctx.isSortedByPrediction).toBe(true);
        });

        it('keeps the original-order snapshot, so Restore Order still returns the folder order', async () => {
            const ctx = resortCtx();
            const snapshot = ctx.originalMediaFiles;
            await handleSortByPrediction.call(ctx, { resort: true });
            expect(ctx.originalMediaFiles).toBe(snapshot);
        });

        it('does nothing when the AI order is no longer on screen', async () => {
            const ctx = resortCtx({ likeOrSkip: new LikeOrSkip.SkipTracker() });
            await handleSortByPrediction.call(ctx, { resort: true });
            expect(ctx.runMlSort).not.toHaveBeenCalled();
        });

        it('a plain click on a sorted list still restores the order', async () => {
            const ctx = resortCtx();
            await handleSortByPrediction.call(ctx);
            expect(ctx.runMlSort).not.toHaveBeenCalled();
            expect(ctx.isSortedByPrediction).toBe(false);
        });

        // G2 review R6(a): a re-sort reorders mediaFiles under a file action's snapshot.
        it('refuses while a file action is in flight', async () => {
            const ctx = resortCtx({ _fileOpInFlight: true, showNotification: vi.fn() });
            const order = ctx.mediaFiles.map((f) => f.path);
            await handleSortByPrediction.call(ctx, { resort: true });
            expect(ctx.showNotification.mock.calls).toEqual([['Wait for the move to finish', 'info']]);
            expect(ctx.runMlSort).not.toHaveBeenCalled();
            expect(ctx.isPredictionSorting).toBe(false);
            expect(ctx._phases).toEqual([]);
            expect(ctx.mediaFiles.map((f) => f.path)).toEqual(order);
        });
    });

    // G2 review R6(a): Restore Order (or a fresh sort) mid-batch left the screen and the cursor on
    // different files when the batch finished.
    describe('refuses while a file action is in flight (G2 review)', () => {
        it.each([
            ['Restore Order', true],
            ['Sort by Predicted', false],
        ])('%s', async (_label, sorted) => {
            const runMlSort = vi.fn(() => Promise.resolve({ sortedFilenames: ['b.png', 'a.png'], scores: {} }));
            const ctx = makeCtx({
                _fileOpInFlight: true,
                isSortedByPrediction: sorted,
                originalMediaFiles: [
                    { name: 'b.png', path: '/d/b.png' },
                    { name: 'a.png', path: '/d/a.png' },
                ],
                currentIndex: 1,
                showNotification: vi.fn(),
                showMedia: vi.fn(),
                runMlSort,
            });
            await handleSortByPrediction.call(ctx);
            expect(ctx.showNotification.mock.calls).toEqual([['Wait for the move to finish', 'info']]);
            expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['a.png', 'b.png']);
            expect(ctx.currentIndex).toBe(1);
            expect(ctx.isSortedByPrediction).toBe(sorted);
            expect(ctx._onOrderChanged).not.toHaveBeenCalled();
            expect(ctx.showMedia).not.toHaveBeenCalled();
            expect(runMlSort).not.toHaveBeenCalled();
            expect(ctx.isPredictionSorting).toBe(false);
        });
    });

    // G2 review R6(c), re-targeted by the final review (F10): a folder change to an EMPTY folder aborts the
    // sort. The sort's finally refreshes the button, and updateSortPredictionButton's own empty-list rule
    // keeps it (and the chip) hidden there — a click would train on an empty list.
    it('leaves the sort button hidden when the list emptied under the sort', async () => {
        const label = { textContent: '' };
        const ctx = makeCtx({
            sortPredictionBtn: { style: { display: 'none' }, disabled: false, title: '', querySelector: () => label },
            updateSortPredictionButton: extractMethod('updateSortPredictionButton'),
            _updateResortChip: vi.fn(),
            runMlSort: function () {
                this.mediaFiles = []; // loadFolder of an empty folder...
                this.sortAbortController.abort(); // ...aborts the running sort
                return Promise.resolve({ sortedFilenames: [], scores: {} });
            },
        });
        await handleSortByPrediction.call(ctx);
        expect(ctx.isPredictionSorting).toBe(false);
        expect(ctx._pendingStaleMark).toBeNull();
        expect(ctx.sortPredictionBtn.style.display).toBe('none');
        expect(ctx._updateResortChip).toHaveBeenCalled();
    });

    // G2 final review F4: showMedia() returns early on isLoading, so an order applied while a render is in
    // flight paints the old file under the new cursor; the next S then records a file never seen.
    it('waits for an in-flight render to settle before applying the order', async () => {
        let loadingAtApply = null;
        const ctx = makeCtx({
            runMlSort: function () {
                this.isLoading = true; // a render started while the sort ran
                setTimeout(() => {
                    this.isLoading = false;
                }, 60);
                return Promise.resolve({ sortedFilenames: ['b.png', 'a.png'], scores: {} });
            },
            applyPredictionSortResult: function (r) {
                loadingAtApply = this.isLoading;
                this.mediaFiles = r.sortedFilenames.map((n) => this.mediaFiles.find((f) => f.name === n));
                this.isSortedByPrediction = true;
                return true;
            },
        });
        await handleSortByPrediction.call(ctx);
        expect(loadingAtApply).toBe(false);
        expect(ctx.isSortedByPrediction).toBe(true);
    });

    it('re-checks for a cancel after the render wait, and then does not apply', async () => {
        const apply = vi.fn(() => true);
        const showNotification = vi.fn();
        const ctx = makeCtx({
            showNotification,
            applyPredictionSortResult: apply,
            runMlSort: function () {
                this.mediaNavigationInProgress = true;
                setTimeout(() => {
                    this.sortAbortController.abort(); // Cancel clicked while the render settles
                    this.mediaNavigationInProgress = false;
                }, 60);
                return Promise.resolve({ sortedFilenames: ['b.png', 'a.png'], scores: {} });
            },
        });
        await handleSortByPrediction.call(ctx);
        expect(apply).not.toHaveBeenCalled();
        expect(showNotification).toHaveBeenCalledWith('Sorting cancelled', 'info');
    });

    // G2 PR 1, Task 7: the old 2 s cap applied the order regardless, so a render over 2 s (a big JXL, a slow
    // drive) left the screen on one file while currentIndex named another, and a rating key moved that one.
    describe('never applies under a loading file (G2 PR 1, Task 7)', () => {
        it('waits up to 30 s for the render and any file action, and applies once they settle', async () => {
            const ctx = makeCtx({ _waitForRenderIdle: vi.fn(async () => true) });
            await handleSortByPrediction.call(ctx);
            expect(ctx._waitForRenderIdle.mock.calls).toEqual([[30_000, true, expect.any(Function)]]);
            expect(ctx.isSortedByPrediction).toBe(true);
            expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('done');
        });

        it('fails without applying when the wait hits its cap', async () => {
            const apply = vi.fn(() => true);
            const showNotification = vi.fn();
            const ctx = makeCtx({
                showNotification,
                applyPredictionSortResult: apply,
                _waitForRenderIdle: vi.fn(async () => false),
            });
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {}); // the catch logs the failure
            try {
                await handleSortByPrediction.call(ctx);
            } finally {
                errorSpy.mockRestore();
            }
            expect(apply).not.toHaveBeenCalled();
            expect(ctx.isSortedByPrediction).toBe(false);
            expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('failed');
            expect(showNotification).toHaveBeenCalledWith(
                'Could not sort: a file is still loading — sort again',
                'warning'
            );
            expect(ctx.clearProgressNotification).toHaveBeenCalled();
            expect(ctx.clipLeases).toBe(0);
            expect(ctx.isPredictionSorting).toBe(false);
        });

        it('a cancel during the wait still reads as cancelled, not as a loading failure', async () => {
            const showNotification = vi.fn();
            const ctx = makeCtx({ showNotification });
            ctx._waitForRenderIdle = vi.fn(async () => {
                ctx.sortAbortController.abort();
                return false;
            });
            await handleSortByPrediction.call(ctx);
            expect(showNotification).toHaveBeenCalledWith('Sorting cancelled', 'info');
            expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
        });

        // Fix round 1: the card's Cancel must end the wait at once, not when the render settles or the cap hits —
        // isPredictionSorting blocks the similarity sort, Tournament entry, Rebuild model and bulk dislike meanwhile.
        it('a Cancel during a held render ends the wait at once, as cancelled', async () => {
            vi.useFakeTimers();
            try {
                const showNotification = vi.fn();
                const apply = vi.fn(() => true);
                const ctx = makeCtx({ showNotification, applyPredictionSortResult: apply });
                ctx.runMlSort = function () {
                    this.isLoading = true; // a render held for good
                    setTimeout(() => this.sortAbortController.abort(), 100);
                    return Promise.resolve({ sortedFilenames: ['b.png', 'a.png'], scores: {} });
                };
                let done = false;
                const run = handleSortByPrediction.call(ctx).then(() => (done = true));
                await vi.advanceTimersByTimeAsync(200);
                expect(done).toBe(true);
                await run;
                expect(apply).not.toHaveBeenCalled();
                expect(showNotification).toHaveBeenCalledWith('Sorting cancelled', 'info');
                expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
            } finally {
                vi.useRealTimers();
            }
        });

        // Fix round 1: _switchToFolderNow empties mediaFiles and clears isLoading before loadFolder's listing await
        // (where the sort is aborted), so the wait released and the apply ran on an empty list.
        it('a folder load starting during the wait cancels the sort without applying', async () => {
            vi.useFakeTimers();
            try {
                const showNotification = vi.fn();
                const apply = vi.fn(() => true);
                const ctx = makeCtx({ showNotification, applyPredictionSortResult: apply });
                ctx.runMlSort = function () {
                    this.isLoading = true;
                    setTimeout(() => {
                        // _switchToFolderNow's reset, then loadFolder's flag, before its listing await
                        this.mediaFiles = [];
                        this.isLoading = false;
                        this._folderLoadInFlight = true;
                    }, 50);
                    return Promise.resolve({ sortedFilenames: ['b.png', 'a.png'], scores: {} });
                };
                const run = handleSortByPrediction.call(ctx);
                await vi.advanceTimersByTimeAsync(200);
                await run;
                expect(apply).not.toHaveBeenCalled();
                expect(showNotification).toHaveBeenCalledWith('Sorting cancelled', 'info');
                expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
            } finally {
                vi.useRealTimers();
            }
        });

        it('shows no waiting phase when nothing is in flight', async () => {
            const ctx = makeCtx({ _waitForRenderIdle: vi.fn(async () => true) });
            await handleSortByPrediction.call(ctx);
            expect(ctx._phases).not.toContain('Waiting for the file to load…');
        });

        it.each([['isLoading'], ['mediaNavigationInProgress'], ['_fileOpInFlight']])(
            'shows the waiting phase while %s is set',
            async (flag) => {
                const ctx = makeCtx({ _waitForRenderIdle: vi.fn(async () => true) });
                ctx.runMlSort = function () {
                    this[flag] = true; // set after the entry guards, as a render or a move would be
                    return Promise.resolve({ sortedFilenames: ['b.png', 'a.png'], scores: {} });
                };
                await handleSortByPrediction.call(ctx);
                expect(ctx._phases.at(-1)).toBe('Waiting for the file to load…');
                expect(ctx._phases.indexOf('Waiting for the file to load…')).toBeGreaterThan(
                    ctx._phases.indexOf('Sorting…')
                );
            }
        );
    });

    // G3 spec § 7: one perf-log record per sort, handed to _logSortPerf from the finally.
    it('logs one sort perf record on success, with the phases that ran', async () => {
        const ctx = makeCtx();
        await handleSortByPrediction.call(ctx);
        expect(ctx._logSortPerf).toHaveBeenCalledTimes(1);
        const [perf] = ctx._logSortPerf.mock.calls[0];
        expect(perf.outcome).toBe('done');
        expect(perf.phases.map(([name, , note]) => [name, note])).toEqual([
            ['training', 'trained'],
            ['sort', undefined],
        ]);
    });

    it('times the lazy init, the CLIP load, the cache load and the extraction when they run', async () => {
        const ctx = makeCtx({ mlWorker: null, enableClipFeatures: true, featureCache: new Map() });
        ctx.featureCacheStore.needsRead = vi.fn(() => true); // the visit has not read its cache yet
        ctx.initializeMlWorker = function () {
            this.mlWorker = {};
        };
        await handleSortByPrediction.call(ctx);
        const [perf] = ctx._logSortPerf.mock.calls[0];
        expect(perf.phases.map(([name]) => name)).toEqual([
            'mlInit',
            'clipLoad',
            'sourceCacheLoad',
            'training',
            'extract',
            'sort',
        ]);
    });

    it('logs outcome "stopped" when the model is not ready', async () => {
        const ctx = makeCtx();
        ctx.mlTraining = {
            ensureTrainedModel: () =>
                Promise.resolve({ source: 'trained', stats: { isReady: false }, fingerprint: 'fp', descriptor: {} }),
        };
        await handleSortByPrediction.call(ctx);
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('stopped');
    });

    it('logs outcome "cancelled" when the sort is aborted', async () => {
        const ctx = makeCtx();
        ctx.mlTraining = {
            ensureTrainedModel: () => {
                ctx.sortAbortController.abort();
                return Promise.resolve({ source: 'skipped', stats: null, fingerprint: null, descriptor: null });
            },
        };
        await handleSortByPrediction.call(ctx);
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('cancelled');
    });

    it('logs outcome "failed" when the sort throws', async () => {
        const ctx = makeCtx({ runMlSort: () => Promise.reject(new Error('worker crashed')) });
        await handleSortByPrediction.call(ctx);
        expect(ctx._logSortPerf.mock.calls[0][0].outcome).toBe('failed');
    });
});

describe('_logSortPerf (G3)', () => {
    const logSortPerf = extractMethod('_logSortPerf');
    const savedWindow = globalThis.window;
    let nowSpy;
    afterEach(() => {
        globalThis.window = savedWindow;
        nowSpy?.mockRestore();
        nowSpy = undefined;
    });

    it('writes one AI sort line: outcome, total, the phases that ran, the file count', () => {
        const logPerf = vi.fn();
        globalThis.window = { electronAPI: { logPerf } };
        nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
        logSortPerf.call(
            { mediaFiles: [{}, {}, {}] },
            {
                start: 0,
                outcome: 'done',
                phases: [
                    ['clipLoad', 2.4],
                    ['training', 812.6, 'trained'],
                    ['sort', 40],
                ],
            }
        );
        expect(logPerf.mock.calls).toEqual([
            ['AI sort: outcome=done total=1000ms | clipLoad=2ms | training=813ms (trained) | sort=40ms | files=3'],
        ]);
    });

    // G2 PR 1 (A2): the similarity sort writes through the same method under its own label, and counts
    // the snapshot it worked on, not the live list.
    it('writes the label and file count it is given', () => {
        const logPerf = vi.fn();
        globalThis.window = { electronAPI: { logPerf } };
        nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
        logSortPerf.call(
            { mediaFiles: [{}, {}, {}, {}, {}] },
            {
                label: 'Similarity sort',
                files: 2,
                start: 0,
                outcome: 'offered',
                phases: [['hash', 10, 'new 2, skipped 0']],
            }
        );
        expect(logPerf.mock.calls).toEqual([
            ['Similarity sort: outcome=offered total=1000ms | hash=10ms (new 2, skipped 0) | files=2'],
        ]);
    });

    // Ruling R1: `window = {}` (no electronAPI at all) makes `window.electronAPI.logPerf` throw a
    // TypeError, so only the method's try/catch can absorb it. `{ electronAPI: {} }` could not fail
    // under any single mutation (`logPerf?.()` on `{}` never throws).
    it('never throws when the perf log is unavailable', () => {
        globalThis.window = {};
        expect(() => logSortPerf.call({ mediaFiles: [] }, { start: 0, outcome: 'stopped', phases: [] })).not.toThrow();
    });
});

describe('_waitForRenderIdle (G2 final review F4)', () => {
    const waitForRenderIdle = extractAsyncMethod('_waitForRenderIdle');
    afterEach(() => {
        vi.useRealTimers();
    });

    it('returns at once when nothing renders', async () => {
        vi.useFakeTimers();
        let done = false;
        waitForRenderIdle.call({ isLoading: false, mediaNavigationInProgress: false }).then(() => (done = true));
        await vi.advanceTimersByTimeAsync(0);
        expect(done).toBe(true);
    });

    it('is capped: a stranded flag releases the wait after maxMs', async () => {
        vi.useFakeTimers();
        let done = false;
        waitForRenderIdle.call({ isLoading: true, mediaNavigationInProgress: false }, 200).then(() => (done = true));
        await vi.advanceTimersByTimeAsync(150);
        expect(done).toBe(false);
        await vi.advanceTimersByTimeAsync(100);
        expect(done).toBe(true);
    });

    // PR #85 review #2: the callers must know whether the render settled, or they commit under it after the cap.
    it('resolves true when the render settled and false when the cap was hit (#2)', async () => {
        vi.useFakeTimers();
        const idle = waitForRenderIdle.call({ isLoading: false, mediaNavigationInProgress: false });
        await vi.advanceTimersByTimeAsync(0);
        expect(await idle).toBe(true);

        const ctx = { isLoading: true, mediaNavigationInProgress: false };
        const settles = waitForRenderIdle.call(ctx, 200);
        await vi.advanceTimersByTimeAsync(50);
        ctx.isLoading = false; // the render finishes before the cap
        await vi.advanceTimersByTimeAsync(50);
        expect(await settles).toBe(true);

        const stranded = waitForRenderIdle.call({ isLoading: true, mediaNavigationInProgress: false }, 200);
        await vi.advanceTimersByTimeAsync(250);
        expect(await stranded).toBe(false);
    });

    // G2 PR 1, Task 7: the AI sort's apply also waits out a file action.
    it('with includeFileOp, keeps waiting while a file action runs and resolves true when it ends', async () => {
        vi.useFakeTimers();
        const ctx = { isLoading: false, mediaNavigationInProgress: false, _fileOpInFlight: true };
        let result;
        waitForRenderIdle.call(ctx, 1000, true).then((r) => (result = r));
        await vi.advanceTimersByTimeAsync(500);
        expect(result).toBeUndefined();
        ctx._fileOpInFlight = false;
        await vi.advanceTimersByTimeAsync(50);
        expect(result).toBe(true);
    });

    it('with includeFileOp, resolves false at the cap while a file action still runs', async () => {
        vi.useFakeTimers();
        let result;
        waitForRenderIdle
            .call({ isLoading: false, mediaNavigationInProgress: false, _fileOpInFlight: true }, 200, true)
            .then((r) => (result = r));
        await vi.advanceTimersByTimeAsync(150);
        expect(result).toBeUndefined();
        await vi.advanceTimersByTimeAsync(100);
        expect(result).toBe(false);
    });

    // Fix round 1: the caller's liveness check (the AI sort: not cancelled, not superseded, no folder load) ends the
    // wait early, whatever is still loading; the caller then classifies the result.
    it('resolves early once isLive turns false, with the render still running', async () => {
        vi.useFakeTimers();
        let live = true;
        let result;
        waitForRenderIdle
            .call({ isLoading: true, mediaNavigationInProgress: false }, 30_000, true, () => live)
            .then((r) => (result = r));
        await vi.advanceTimersByTimeAsync(100);
        expect(result).toBeUndefined();
        live = false;
        await vi.advanceTimersByTimeAsync(50);
        expect(result).toBe(false);
    });

    it('without includeFileOp, ignores a file action (the other callers are unchanged)', async () => {
        vi.useFakeTimers();
        let result;
        waitForRenderIdle
            .call({ isLoading: false, mediaNavigationInProgress: false, _fileOpInFlight: true }, 200)
            .then((r) => (result = r));
        await vi.advanceTimersByTimeAsync(0);
        expect(result).toBe(true);
    });
});

describe('handleCancel feature restore', () => {
    const handleCancel = withUndoHelpers(extractAsyncMethod('handleCancel'));

    function make576() {
        const v = new Float32Array(576);
        for (let i = 0; i < 576; i++) v[i] = i % 256;
        return v;
    }
    function make64() {
        const v = new Float32Array(64);
        for (let i = 0; i < 64; i++) v[i] = i;
        return v;
    }

    function commonMocks(overrides = {}) {
        return {
            isLoading: false,
            isCompareMode: false,
            mediaFiles: [],
            moveHistory: [],
            currentIndex: 0,
            baseFolderPath: '/folder',
            featureCache: new Map(),
            clipCache: new Map(),
            featureMetadata: new Map(),
            predictionScores: new Map(),
            isSortedByPrediction: false,
            isMlEnabled: true,
            mlWorker: { postMessage: vi.fn() },
            // Methods the handler calls
            signalUserActivity: () => {},
            showNotification: () => {},
            showError: () => {},
            updateFolderInfo: () => {},
            showMedia: vi.fn(async () => {}),
            requestPredictionScores: vi.fn(),
            // Helper under test — extracted as a real method so the handler can call it
            restoreFeatureCachesFromHistory: extractMethod('restoreFeatureCachesFromHistory'),
            featureCacheStore: { markChanged: vi.fn() }, // the restore counts as the visit's change
            _followRestoredFile: extractMethod('_followRestoredFile'), // PR #78 review #2
            ...overrides,
        };
    }

    function mockElectronAPI() {
        globalThis.window = {
            electronAPI: {
                moveFile: vi.fn(async ({ fileName }) => ({
                    success: true,
                    targetPath: `/folder/${fileName}`,
                })),
                path: { basename: async (p) => p.split('/').pop() },
            },
        };
    }

    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
        mockElectronAPI();
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('single-mode like-undo restores featureCache, clipCache, and featureMetadata', async () => {
        const ctx = commonMocks({
            moveHistory: [
                {
                    fileName: 'a.png',
                    originalPath: '/folder/a.png',
                    newPath: '/folder/like/a.png',
                    fileSize: 100,
                    fileType: 'image/png',
                    actionType: 'like',
                    mlFeatures: Array.from(make576()),
                },
            ],
        });

        await handleCancel.call(ctx);

        expect(ctx.featureCache.has('/folder/a.png')).toBe(true);
        expect(ctx.featureCache.get('/folder/a.png').length).toBe(64);
        expect(ctx.clipCache.has('/folder/a.png')).toBe(true);
        expect(ctx.clipCache.get('/folder/a.png').length).toBe(512);
        expect(ctx.featureMetadata.get('/folder/a.png')).toEqual({ size: 100, mtime: 0 });
        // G1: the model is no longer updated per-rating, so a like/dislike undo has nothing to
        // request new scores for — requestPredictionScores is not called on this path.
        expect(ctx.requestPredictionScores).not.toHaveBeenCalled();
    });

    it('single-mode undo puts the file back on the list with its mtime (review #6)', async () => {
        const ctx = commonMocks({
            moveHistory: [
                {
                    fileName: 'a.png',
                    originalPath: '/folder/a.png',
                    newPath: '/folder/like/a.png',
                    fileSize: 100,
                    fileMtimeMs: 7000,
                    fileType: 'image/png',
                    actionType: 'like',
                    mlFeatures: Array.from(make576()),
                },
            ],
        });
        await handleCancel.call(ctx);
        expect(ctx.mediaFiles).toEqual([
            { name: 'a.png', path: '/folder/a.png', size: 100, mtimeMs: 7000, type: 'image/png' },
        ]);
        expect(ctx.featureMetadata.get('/folder/a.png')).toEqual({ size: 100, mtime: 7000 });
    });

    it('every undo that puts a file back on the list gives it the mtime its history entry recorded (review #6)', () => {
        // Source check over the list restores (handleCancel's: the single file, the special move's file, a pair undo's
        // lone file that came back, and the pair's two through _reinsertUndonePair (G2); the tournament's one): each goes
        // through _fileFromHistory, which carries the mtimeMs.
        for (const [name, sites] of [
            ['handleCancel', 3],
            ['_reinsertUndonePair', 2],
            ['handleTournamentUndo', 1],
        ]) {
            const body = methodSource(name);
            expect([...body.matchAll(/this\._fileFromHistory\([\w.]+\)/g)], name).toHaveLength(sites);
            expect([...body.matchAll(/size: \w+\.fileSize,/g)], name).toHaveLength(0);
        }
        expect([
            ...methodSource('handleCancel').matchAll(/this\._reinsertUndonePair\(firstMove, secondMove\)/g),
        ]).toHaveLength(1); // one pair branch for both modes (G2 rating-data tail, member 4)
        expect(methodSource('_fileFromHistory')).toMatch(/size: entry\.fileSize,\s*mtimeMs: entry\.fileMtimeMs,/);
    });

    it('compare-mode pair-undo restores caches for both files', async () => {
        const ctx = commonMocks({
            isCompareMode: true,
            moveHistory: [
                {
                    fileName: 'a.png',
                    originalPath: '/folder/a.png',
                    newPath: '/folder/like/a.png',
                    fileSize: 100,
                    fileType: 'image/png',
                    actionType: 'like',
                    compareMode: true,
                    mlFeatures: Array.from(make576()),
                },
                {
                    fileName: 'b.png',
                    originalPath: '/folder/b.png',
                    newPath: '/folder/dislike/b.png',
                    fileSize: 200,
                    fileType: 'image/png',
                    actionType: 'dislike',
                    compareMode: true,
                    mlFeatures: Array.from(make64()),
                },
            ],
        });
        ctx.moveHistory[1].pairOf = ctx.moveHistory[0]; // moveComparePair's tag

        await handleCancel.call(ctx);

        // Both files: featureCache populated
        expect(ctx.featureCache.has('/folder/a.png')).toBe(true);
        expect(ctx.featureCache.has('/folder/b.png')).toBe(true);
        // Only a.png had 576-dim → clipCache should be present for it but not for b.png (64-dim only)
        expect(ctx.clipCache.has('/folder/a.png')).toBe(true);
        expect(ctx.clipCache.has('/folder/b.png')).toBe(false);
    });

    it('does NOT take the compare-pair branch when the last move lacks compareMode (leftover single move)', async () => {
        const ctx = commonMocks({
            isCompareMode: true,
            moveHistory: [
                // An older compare-pair entry (compareMode set)…
                {
                    fileName: 'old.png',
                    originalPath: '/folder/old.png',
                    newPath: '/folder/like/old.png',
                    fileSize: 50,
                    fileType: 'image/png',
                    actionType: 'like',
                    compareMode: true,
                    mlFeatures: Array.from(make64()),
                },
                // …and a leftover SINGLE-mode move on top (no compareMode flag).
                {
                    fileName: 'single.png',
                    originalPath: '/folder/single.png',
                    newPath: '/folder/dislike/single.png',
                    fileSize: 60,
                    fileType: 'image/png',
                    actionType: 'dislike',
                    mlFeatures: Array.from(make64()),
                },
            ],
        });

        await handleCancel.call(ctx);

        // The single-move (non-compare) branch pops exactly ONE entry, leaving the
        // older compare-pair entry intact. The pre-fix two-entry pop would have
        // drained the history to length 0 and restored 'old.png'.
        expect(ctx.moveHistory.length).toBe(1);
        expect(ctx.moveHistory[0].fileName).toBe('old.png');
        expect(ctx.featureCache.has('/folder/old.png')).toBe(false);
        expect(ctx.featureCache.has('/folder/single.png')).toBe(true);
    });

    it('special-move undo (compare mode) restores featureCache and calls requestPredictionScores when sorted-by-prediction', async () => {
        const ctx = commonMocks({
            isCompareMode: true,
            isSortedByPrediction: true,
            // Special-move undo in compare mode (handleCancel's compareMode && special branch)
            mediaFiles: [{ name: 'remaining.png', path: '/folder/remaining.png' }],
            _orderGeneration: 4,
            mlComparePairIndex: 0,
            moveHistory: [
                {
                    fileName: 'special.png',
                    originalPath: '/folder/special.png',
                    newPath: '/folder/special-folder/special.png',
                    fileSize: 300,
                    fileType: 'image/png',
                    actionType: 'special',
                    compareMode: true,
                    compareSide: 'right',
                    remainingFile: { name: 'remaining.png', path: '/folder/remaining.png' },
                    movedFileIndex: 1,
                    orderGeneration: 4,
                    prevPairIndex: 0,
                    mlFeatures: Array.from(make64()),
                },
            ],
        });

        await handleCancel.call(ctx);

        expect(ctx.featureCache.has('/folder/special.png')).toBe(true);
        // Special-move undo is the only handleCancel branch that requests fresh scores explicitly —
        // like/dislike undo branches don't (see the sibling test above).
        expect(ctx.requestPredictionScores).toHaveBeenCalledTimes(1);
    });

    it('bulk-rating undo returns to the rated pair and refreshes the UI immediately (G1: no deferred window)', async () => {
        const ctx = commonMocks({
            isCompareMode: true,
            isSortedByPrediction: true,
            mlComparePairIndex: 5, // set high; handleCancel restores prevPairIndex on undo
            undoBulkRating: vi.fn(async () => {}),
            moveHistory: [
                {
                    bothGood: true,
                    bothBad: false,
                    bulkFiles: [{ name: 'a.jpg' }],
                    prevPairIndex: 3,
                },
            ],
        });

        await handleCancel.call(ctx);

        expect(ctx.undoBulkRating).toHaveBeenCalledOnce();
        expect(ctx.moveHistory).toHaveLength(0); // entry popped
        expect(ctx.mlComparePairIndex).toBe(3); // returned to the bulk-rated pair
        // The model is no longer updated per-rating, so there is nothing left to defer for —
        // handleCancel always re-scores and renders in the same synchronous continuation now.
        expect(ctx.requestPredictionScores).toHaveBeenCalledOnce();
        expect(ctx.showMedia).toHaveBeenCalledOnce(); // re-render (refreshes the floating Undo button)
    });

    it('applyBulkRating records the exact pair key and re-renders in place (no advance)', async () => {
        const applyBulkRating = extractAsyncMethod('applyBulkRating');
        const bulkPairKey = extractMethod('bulkPairKey');
        const showMedia = vi.fn();
        const nextMedia = vi.fn();
        const ctx = {
            _tournamentPromptOpen: () => false,
            isSortedByPrediction: true,
            isCompareMode: true,
            compareLeftFile: { name: 'a.jpg', path: '/f/a.jpg' },
            compareRightFile: { name: 'z.jpg', path: '/f/z.jpg' },
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            bulkRatedPairs: new Set(),
            bulkPairKey,
            saveBulkRatedFile: async () => {},
            moveHistory: [],
            mlComparePairIndex: 3,
            computeValidComparePairs: () => [{}, {}, {}, {}],
            showNotification: () => {},
            showMedia,
            nextMedia,
        };
        await applyBulkRating.call(ctx, 'bad');

        expect(ctx.bulkRatedPairs.has(bulkPairKey('a.jpg', 'z.jpg'))).toBe(true);
        expect(showMedia).toHaveBeenCalledTimes(1);
        expect(nextMedia).not.toHaveBeenCalled();
        expect(ctx.moveHistory).toHaveLength(1);
        expect(ctx.moveHistory[0].prevPairIndex).toBe(3);
        expect(ctx.moveHistory[0].bothBad).toBe(true);
    });

    it('applyBulkRating renders immediately — no deferred window (G1)', async () => {
        const applyBulkRating = extractAsyncMethod('applyBulkRating');
        const bulkPairKey = extractMethod('bulkPairKey');
        const showMedia = vi.fn();
        const ctx = {
            _tournamentPromptOpen: () => false,
            isSortedByPrediction: true,
            isCompareMode: true,
            compareLeftFile: { name: 'a.jpg', path: '/f/a.jpg' },
            compareRightFile: { name: 'z.jpg', path: '/f/z.jpg' },
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            bulkRatedPairs: new Set(),
            bulkPairKey,
            saveBulkRatedFile: async () => {},
            moveHistory: [],
            mlComparePairIndex: 0,
            computeValidComparePairs: () => [{}, {}],
            showNotification: () => {},
            showMedia,
        };
        await applyBulkRating.call(ctx, 'bad');

        // The model is no longer updated per-rating, so there is no worker round trip to wait
        // for — applyBulkRating renders synchronously within the same call, every time.
        expect(showMedia).toHaveBeenCalledTimes(1);
        // bulkFiles carries the name and any earlier label — nothing computes or stores features for it
        // (getCombinedFeatures is never called from applyBulkRating any more).
        expect(ctx.moveHistory[0].bulkFiles).toEqual([{ name: 'a.jpg' }, { name: 'z.jpg' }]);
    });

    // PR #95 review 4: an undo deleted a label the file already had before this rating.
    it("applyBulkRating records each file's earlier label, and undoBulkRating gives it back", async () => {
        const undoBulkRating = extractAsyncMethod('undoBulkRating');
        const ctx = {
            _heldBulkRated: new Map(),
            bulkRated: new Map([['a.jpg', 'good']]),
            bulkRatedPairs: new Set(['a.jpg|z.jpg']),
            bulkPairKey: () => 'a.jpg|z.jpg',
            saveBulkRatedFile: vi.fn(async () => {}),
            showNotification: vi.fn(),
        };
        ctx.bulkRated.set('z.jpg', 'bad');
        ctx.bulkRated.set('a.jpg', 'bad');
        await undoBulkRating.call(ctx, { bulkFiles: [{ name: 'a.jpg', previous: 'good' }, { name: 'z.jpg' }] });
        expect([...ctx.bulkRated]).toEqual([['a.jpg', 'good']]);
        expect(ctx.saveBulkRatedFile).toHaveBeenCalledOnce();
    });

    it('applyBulkRating drops a re-entrant press while navigation is already in flight', async () => {
        const applyBulkRating = extractAsyncMethod('applyBulkRating');
        const bulkPairKey = extractMethod('bulkPairKey');
        const saveBulkRatedFile = vi.fn(async () => {});
        const showMedia = vi.fn();
        const ctx = {
            _tournamentPromptOpen: () => false,
            isSortedByPrediction: true,
            isCompareMode: true,
            mediaNavigationInProgress: true, // e.g. the previous rating's showMedia() render is still in flight
            compareLeftFile: { name: 'a.jpg', path: '/f/a.jpg' },
            compareRightFile: { name: 'z.jpg', path: '/f/z.jpg' },
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            bulkRatedPairs: new Set(),
            bulkPairKey,
            saveBulkRatedFile,
            moveHistory: [],
            mlComparePairIndex: 0,
            computeValidComparePairs: () => [{}, {}],
            showNotification: () => {},
            showMedia,
        };
        await applyBulkRating.call(ctx, 'good');

        // The whole method must be a no-op — the in-flight render from the first press owns this
        // pair until it clears mediaNavigationInProgress.
        expect(saveBulkRatedFile).not.toHaveBeenCalled();
        expect(ctx.bulkRated.size).toBe(0);
        expect(ctx.bulkRatedPairs.size).toBe(0);
        expect(ctx.moveHistory).toHaveLength(0);
        expect(showMedia).not.toHaveBeenCalled();
    });

    it('undoBulkRating deletes the exact pair key', async () => {
        const undoBulkRating = extractAsyncMethod('undoBulkRating');
        const bulkPairKey = extractMethod('bulkPairKey');
        const key = bulkPairKey('a.jpg', 'z.jpg');
        const ctx = {
            _heldBulkRated: new Map(),
            bulkRated: new Map([
                ['a.jpg', 'bad'],
                ['z.jpg', 'bad'],
            ]),
            bulkRatedPairs: new Set([key]),
            bulkPairKey,
            saveBulkRatedFile: async () => {},
            showNotification: () => {},
        };
        const lastMove = {
            bothBad: true,
            bulkFiles: [
                { name: 'a.jpg', features: null },
                { name: 'z.jpg', features: null },
            ],
        };
        await undoBulkRating.call(ctx, lastMove);

        expect(ctx.bulkRatedPairs.has(key)).toBe(false);
        expect(ctx.bulkRated.has('a.jpg')).toBe(false);
        expect(ctx.bulkRated.has('z.jpg')).toBe(false);
    });

    it('bulk-rating undo tolerates a legacy entry without prevPairIndex (no jump, still refreshes)', async () => {
        const ctx = commonMocks({
            isCompareMode: true,
            isSortedByPrediction: true,
            mlComparePairIndex: 4,
            undoBulkRating: vi.fn(async () => {}),
            moveHistory: [{ bothBad: true, bulkFiles: [{ name: 'a.jpg' }] }],
        });

        await handleCancel.call(ctx);

        expect(ctx.mlComparePairIndex).toBe(4); // unchanged when prevPairIndex is absent
        expect(ctx.showMedia).toHaveBeenCalledOnce();
    });

    it('returns early when navigation is already in flight (mediaNavigationInProgress)', async () => {
        // mediaNavigationInProgress is held for the whole of an in-flight showMedia() render.
        // Without this guard, a second Ctrl+Z landing mid-render could pop a moveHistory entry
        // and re-render on top of a render that's still in progress (FIX 1).
        const ctx = commonMocks({
            isCompareMode: true,
            isSortedByPrediction: true,
            mediaNavigationInProgress: true, // e.g. a showMedia() render is still in flight
            undoBulkRating: vi.fn(),
            moveHistory: [
                {
                    bothGood: true,
                    bothBad: false,
                    bulkFiles: [{ name: 'a.jpg' }],
                    prevPairIndex: 3,
                },
            ],
        });

        await handleCancel.call(ctx);

        expect(ctx.moveHistory).toHaveLength(1); // untouched — nothing popped
        expect(ctx.undoBulkRating).not.toHaveBeenCalled();
        expect(ctx.showMedia).not.toHaveBeenCalled();
    });
});

describe('bulk-rated persistence', () => {
    const loadBulkRatedFile = extractAsyncMethod('loadBulkRatedFile');
    const saveBulkRatedFile = extractAsyncMethod('saveBulkRatedFile');
    const writeBulkRated = extractAsyncMethod('_writeBulkRated');
    let origWindow;
    let written;

    /** The context's saver, as the constructor wires it. */
    function withSaver(ctx) {
        ctx._bulkRatedSaver = new CoalescingSaver((folder, payload) => writeBulkRated.call(ctx, folder, payload));
        return ctx;
    }

    beforeEach(() => {
        origWindow = globalThis.window;
        written = null;
        globalThis.window = {
            electronAPI: {
                readBulkRatedFile: async () => ({
                    success: true,
                    data: { version: 1, good: ['a.jpg', 'gone.jpg'], bad: ['b.jpg'] },
                }),
                writeBulkRatedFile: async (_folder, data) => {
                    written = data;
                    return { success: true };
                },
            },
        };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('hydrates the bulkRated map and prunes filenames absent from mediaFiles', async () => {
        const ctx = withSaver({
            baseFolderPath: '/folder',
            mediaFiles: [
                { name: 'a.jpg', path: '/folder/a.jpg' },
                { name: 'b.jpg', path: '/folder/b.jpg' },
            ],
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
        });
        ctx.saveBulkRatedFile = saveBulkRatedFile.bind(ctx);
        await loadBulkRatedFile.call(ctx);
        expect(ctx.bulkRated.get('a.jpg')).toBe('good');
        expect(ctx.bulkRated.get('b.jpg')).toBe('bad');
        expect(ctx.bulkRated.has('gone.jpg')).toBe(false);
        // stale 'gone.jpg' pruned -> file re-saved without it
        expect(written).toEqual({ version: 1, good: ['a.jpg'], bad: ['b.jpg'] });
    });

    it('serializes the bulkRated map back to {version, good, bad}', async () => {
        const ctx = withSaver({
            baseFolderPath: '/folder',
            _heldBulkRated: new Map(),
            bulkRated: new Map([
                ['x.png', 'good'],
                ['y.png', 'bad'],
            ]),
        });
        await saveBulkRatedFile.call(ctx);
        expect(written).toEqual({ version: 1, good: ['x.png'], bad: ['y.png'] });
    });

    // R-F8: those ratings exist nowhere else, and the atomic writer can fail where an in-place write did not.
    it('a failed save warns once per folder visit, and a folder load re-arms it', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        globalThis.window.electronAPI.writeBulkRatedFile = vi
            .fn()
            .mockResolvedValueOnce({ success: false, error: 'EPERM' })
            .mockRejectedValueOnce(new Error('IPC gone'))
            .mockResolvedValueOnce({ success: false, error: 'EBUSY' });
        const ctx = withSaver({
            baseFolderPath: '/folder',
            currentFolderPath: 'folder',
            _heldBulkRated: new Map(),
            bulkRated: new Map([['x.png', 'good']]),
            _bulkRatedSaveWarning: { warned: false },
            showNotification: vi.fn(),
        });
        await saveBulkRatedFile.call(ctx);
        await saveBulkRatedFile.call(ctx);
        expect(ctx.showNotification.mock.calls).toEqual([['⚠️ Failed to save the bulk ratings for folder', 'warning']]);
        expect(warn).toHaveBeenCalledTimes(2);
        expect(warn.mock.calls[0]).toEqual(['Failed to save .bulk_rated.json:', 'EPERM']);
        expect(warn.mock.calls[1]).toEqual(['Failed to save .bulk_rated.json:', 'IPC gone']);
        ctx._bulkRatedSaveWarning = { warned: false }; // what loadFolder does (pinned below)
        await saveBulkRatedFile.call(ctx);
        expect(ctx.showNotification).toHaveBeenCalledTimes(2);
        warn.mockRestore();
    });

    // PR #87 review #8: a save still in flight when the user switches folder fails, if it does, after the switch.
    it("a save from the folder left behind warns for that folder, and keeps the new folder's warning", async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        let failA;
        globalThis.window.electronAPI.writeBulkRatedFile = vi
            .fn()
            .mockImplementationOnce(() => new Promise((resolve) => (failA = resolve)))
            .mockResolvedValueOnce({ success: false, error: 'EPERM' });
        const ctx = withSaver({
            baseFolderPath: '/A',
            currentFolderPath: 'A',
            _heldBulkRated: new Map(),
            bulkRated: new Map([['x.png', 'good']]),
            _bulkRatedSaveWarning: { warned: false },
            showNotification: vi.fn(),
        });
        const saveA = saveBulkRatedFile.call(ctx);
        // The switch to B (loadFolder's part of it), while A's write is still in flight.
        Object.assign(ctx, { baseFolderPath: '/B', currentFolderPath: 'B', _bulkRatedSaveWarning: { warned: false } });
        failA({ success: false, error: 'EPERM' });
        await saveA;
        expect(ctx.showNotification.mock.calls).toEqual([['⚠️ Failed to save the bulk ratings for A', 'warning']]);
        // B's own first failure still warns.
        await saveBulkRatedFile.call(ctx);
        expect(ctx.showNotification.mock.calls[1]).toEqual(['⚠️ Failed to save the bulk ratings for B', 'warning']);
        warn.mockRestore();
    });

    // G3 member 2: 29 of 300 overlapping pairs left the older data on disk, on the real main.
    it('a save made while another writes reaches main after it, with the newest data', async () => {
        const finish = [];
        const calls = [];
        globalThis.window.electronAPI.writeBulkRatedFile = vi.fn((_folder, data) => {
            calls.push(data);
            return new Promise((resolve) => finish.push(() => resolve({ success: true })));
        });
        const ctx = withSaver({
            baseFolderPath: '/folder',
            currentFolderPath: 'folder',
            _heldBulkRated: new Map(),
            bulkRated: new Map([['one.png', 'good']]),
            _bulkRatedSaveWarning: { warned: false },
            showNotification: vi.fn(),
        });
        const first = saveBulkRatedFile.call(ctx);
        ctx.bulkRated.set('two.png', 'bad');
        const second = saveBulkRatedFile.call(ctx);
        ctx.bulkRated.set('three.png', 'good');
        const third = saveBulkRatedFile.call(ctx);
        expect(calls).toHaveLength(1);
        finish[0]();
        await first;
        await vi.waitFor(() => expect(calls).toHaveLength(2));
        finish[1]();
        await Promise.all([second, third]); // the promise still means "written"
        expect(calls[1]).toEqual({ version: 1, good: ['one.png', 'three.png'], bad: ['two.png'] });
        expect(calls).toHaveLength(2);
    });

    it("a queued save keeps its own folder's ratings when the folder changes before it runs", async () => {
        const finish = [];
        const calls = [];
        globalThis.window.electronAPI.writeBulkRatedFile = vi.fn((folder, data) => {
            calls.push([folder, data.good]);
            return new Promise((resolve) => finish.push(() => resolve({ success: true })));
        });
        const ctx = withSaver({
            baseFolderPath: '/A',
            currentFolderPath: 'A',
            _heldBulkRated: new Map(),
            bulkRated: new Map([['a1.png', 'good']]),
            _bulkRatedSaveWarning: { warned: false },
            showNotification: vi.fn(),
        });
        const running = saveBulkRatedFile.call(ctx);
        ctx.bulkRated.set('a2.png', 'good');
        const queued = saveBulkRatedFile.call(ctx);
        Object.assign(ctx, { baseFolderPath: '/B', currentFolderPath: 'B', bulkRated: new Map() });
        finish[0]();
        await running;
        await vi.waitFor(() => expect(calls).toHaveLength(2));
        finish[1]();
        await queued;
        expect(calls[1]).toEqual(['/A', ['a1.png', 'a2.png']]);
    });

    it('a load reads only after its own folder has no save left, and does not wait on another folder', async () => {
        const order = [];
        let finishWrite;
        globalThis.window.electronAPI.writeBulkRatedFile = vi.fn(() => {
            order.push('write');
            return new Promise((resolve) => {
                finishWrite = () => {
                    order.push('written');
                    resolve({ success: true });
                };
            });
        });
        globalThis.window.electronAPI.readBulkRatedFile = vi.fn(async (folder) => {
            order.push(`read ${folder}`);
            return { success: true, data: { version: 1, good: [], bad: [] } };
        });
        const ctx = withSaver({
            baseFolderPath: '/A',
            currentFolderPath: 'A',
            mediaFiles: [],
            _heldBulkRated: new Map(),
            bulkRated: new Map([['x.png', 'good']]),
            _bulkRatedSaveWarning: { warned: false },
            showNotification: vi.fn(),
        });
        const saving = saveBulkRatedFile.call(ctx);

        ctx.baseFolderPath = '/B';
        await loadBulkRatedFile.call(ctx); // the write on /A is still running
        expect(order).toEqual(['write', 'read /B']);

        ctx.baseFolderPath = '/A';
        const loadingA = loadBulkRatedFile.call(ctx);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(order).toEqual(['write', 'read /B']);
        finishWrite();
        await Promise.all([saving, loadingA]);
        expect(order).toEqual(['write', 'read /B', 'written', 'read /A']);
    });

    // PR #95 review 2: a failed read counted as no ratings, and the next rating replaced the whole file.
    describe('a read that failed', () => {
        const failingRead = {
            'main says no': async () => ({ success: false, error: 'EBUSY' }),
            'the call throws': async () => {
                throw new Error('IPC gone');
            },
        };

        it.each(Object.keys(failingRead))('%s: warns once, logs, and refuses every save of the visit', async (how) => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const write = vi.fn(async () => ({ success: true }));
            const logError = vi.fn();
            Object.assign(globalThis.window.electronAPI, {
                readBulkRatedFile: failingRead[how],
                writeBulkRatedFile: write,
                logError,
            });
            const ctx = withSaver({
                baseFolderPath: '/folder',
                currentFolderPath: 'folder',
                mediaFiles: [{ name: 'x.png' }],
                _heldBulkRated: new Map(),
                bulkRated: new Map(),
                _bulkRatedSaveWarning: { warned: false },
                showNotification: vi.fn(),
            });
            await loadBulkRatedFile.call(ctx);
            ctx.bulkRated.set('x.png', 'good');
            await saveBulkRatedFile.call(ctx);
            await saveBulkRatedFile.call(ctx);
            expect(write).not.toHaveBeenCalled();
            // Round 2, issue 4: these ratings vanish, so the read's warning stays up and says what actually retries...
            expect(ctx.showNotification).toHaveBeenCalledTimes(2);
            const [message, type, options] = ctx.showNotification.mock.calls[0];
            expect(message).toContain('folder');
            expect(message).toContain('open another folder and come back');
            expect(type).toBe('warning');
            expect(options).toEqual({ sticky: true });
            // ...and the first refused save says so too, once.
            expect(ctx.showNotification.mock.calls[1][0]).toContain('not saved');
            expect(logError).toHaveBeenCalledTimes(1);
            warn.mockRestore();
        });

        it('the next load that reads re-arms the saves', async () => {
            const write = vi.fn(async () => ({ success: true }));
            const read = vi
                .fn()
                .mockResolvedValueOnce({ success: false, error: 'EBUSY' })
                .mockResolvedValueOnce({ success: true, data: { version: 1, good: ['x.png'], bad: [] } });
            Object.assign(globalThis.window.electronAPI, {
                readBulkRatedFile: read,
                writeBulkRatedFile: write,
                logError: vi.fn(),
            });
            const ctx = withSaver({
                baseFolderPath: '/folder',
                currentFolderPath: 'folder',
                mediaFiles: [{ name: 'x.png' }],
                _heldBulkRated: new Map(),
                bulkRated: new Map(),
                _bulkRatedSaveWarning: { warned: false },
                showNotification: vi.fn(),
            });
            const note = { remove: vi.fn() };
            ctx.showNotification.mockReturnValueOnce(note);
            await loadBulkRatedFile.call(ctx);
            await loadBulkRatedFile.call(ctx);
            expect(note.remove).toHaveBeenCalledOnce(); // its warning does not outlive the visit
            expect(ctx.bulkRated.get('x.png')).toBe('good');
            await saveBulkRatedFile.call(ctx);
            expect(write).toHaveBeenCalledTimes(1);
        });

        it('a missing file is not a failed read: saves go on', async () => {
            const write = vi.fn(async () => ({ success: true }));
            Object.assign(globalThis.window.electronAPI, {
                readBulkRatedFile: async () => ({ success: true, data: null }),
                writeBulkRatedFile: write,
            });
            const ctx = withSaver({
                baseFolderPath: '/folder',
                currentFolderPath: 'folder',
                mediaFiles: [],
                _heldBulkRated: new Map(),
                bulkRated: new Map(),
                _bulkRatedSaveWarning: { warned: false },
                showNotification: vi.fn(),
            });
            await loadBulkRatedFile.call(ctx);
            await saveBulkRatedFile.call(ctx);
            expect(write).toHaveBeenCalledTimes(1);
            expect(ctx.showNotification).not.toHaveBeenCalled();
        });
    });

    // PR #95 review 6: the toast dies with the window at a quit, so a failed write must reach the session log too.
    it('a failed save is logged', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const logError = vi.fn();
        Object.assign(globalThis.window.electronAPI, {
            writeBulkRatedFile: async () => ({ success: false, error: 'EPERM' }),
            logError,
        });
        const ctx = withSaver({
            baseFolderPath: '/folder',
            currentFolderPath: 'folder',
            _heldBulkRated: new Map(),
            bulkRated: new Map([['x.png', 'good']]),
            _bulkRatedSaveWarning: { warned: true }, // already warned this visit: the log still gets it
            showNotification: vi.fn(),
        });
        await saveBulkRatedFile.call(ctx);
        expect(logError).toHaveBeenCalledTimes(1);
        expect(logError.mock.calls[0][0]).toContain('EPERM');
        warn.mockRestore();
    });

    it('a successful save posts nothing', async () => {
        const ctx = withSaver({
            baseFolderPath: '/folder',
            currentFolderPath: 'folder',
            _heldBulkRated: new Map(),
            bulkRated: new Map([['x.png', 'good']]),
            _bulkRatedSaveWarning: { warned: false },
            showNotification: vi.fn(),
        });
        await saveBulkRatedFile.call(ctx);
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(ctx._bulkRatedSaveWarning.warned).toBe(false);
    });
});

describe('applyBulkRating', () => {
    const applyBulkRating = extractAsyncMethod('applyBulkRating');

    function makeCtx(overrides = {}) {
        return {
            _tournamentPromptOpen: () => false,
            isSortedByPrediction: true,
            isCompareMode: true,
            compareLeftFile: { name: 'a.jpg', path: '/f/a.jpg' },
            compareRightFile: { name: 'b.jpg', path: '/f/b.jpg' },
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            moveHistory: [],
            saveBulkRatedFile: vi.fn().mockResolvedValue(undefined),
            showNotification: vi.fn(),
            nextMedia: vi.fn(),
            showMedia: vi.fn(),
            bulkRatedPairs: new Set(),
            bulkPairKey: extractMethod('bulkPairKey'),
            mlComparePairIndex: 0,
            computeValidComparePairs: () => [{ leftFile: {}, rightFile: {} }],
            ...overrides,
        };
    }

    it('records both files as good and renders immediately (G1: no deferred window)', async () => {
        const ctx = makeCtx();
        await applyBulkRating.call(ctx, 'good');
        expect(ctx.bulkRated.get('a.jpg')).toBe('good');
        expect(ctx.bulkRated.get('b.jpg')).toBe('good');
        expect(ctx.saveBulkRatedFile).toHaveBeenCalledOnce();
        expect(ctx.moveHistory).toHaveLength(1);
        expect(ctx.moveHistory[0].bothGood).toBe(true);
        expect(ctx.moveHistory[0].bulkFiles).toHaveLength(2);
        // The model is no longer updated per-rating — nothing to wait for, so the render is
        // synchronous within this same call.
        expect(ctx.showMedia).toHaveBeenCalledOnce();
    });

    it('records both files as bad for the bad bucket', async () => {
        const ctx = makeCtx();
        await applyBulkRating.call(ctx, 'bad');
        expect(ctx.bulkRated.get('a.jpg')).toBe('bad');
        expect(ctx.moveHistory[0].bothBad).toBe(true);
    });

    it('no-ops outside AI-sorted compare mode', async () => {
        const ctx = makeCtx({ isSortedByPrediction: false });
        await applyBulkRating.call(ctx, 'good');
        expect(ctx.moveHistory).toHaveLength(0);
        expect(ctx.nextMedia).not.toHaveBeenCalled();
        expect(ctx.saveBulkRatedFile).not.toHaveBeenCalled();
    });

    // PR #95 review 4: what undoBulkRating needs to give an earlier label back.
    it("records a file's earlier label, and only when it had one", async () => {
        const ctx = makeCtx();
        ctx.bulkRated.set(ctx.compareLeftFile.name, 'bad');
        await applyBulkRating.call(ctx, 'good');
        const [left, right] = ctx.moveHistory[0].bulkFiles;
        expect(left).toEqual({ name: ctx.compareLeftFile.name, previous: 'bad' });
        expect(right).toEqual({ name: ctx.compareRightFile.name });
    });

    it('no-ops when a compare file is missing', async () => {
        const ctx = makeCtx({ compareRightFile: null });
        await applyBulkRating.call(ctx, 'good');
        expect(ctx.moveHistory).toHaveLength(0);
        expect(ctx.bulkRated.size).toBe(0);
        expect(ctx.saveBulkRatedFile).not.toHaveBeenCalled();
    });

    it('clamps mlComparePairIndex into the shrunk valid list (keeps the count coherent), preserving prevPairIndex', async () => {
        // Rating the last valid pair: cursor 2, but only 2 valid pairs remain afterward.
        const ctx = makeCtx({
            mlComparePairIndex: 2,
            computeValidComparePairs: () => [
                { leftFile: {}, rightFile: {} },
                { leftFile: {}, rightFile: {} },
            ],
        });
        await applyBulkRating.call(ctx, 'bad');
        expect(ctx.moveHistory[0].prevPairIndex).toBe(2); // original index recorded for undo
        expect(ctx.mlComparePairIndex).toBe(1); // clamped to valid max (length - 1)
    });
});

describe('undoBulkRating', () => {
    const undoBulkRating = extractAsyncMethod('undoBulkRating');
    const bulkPairKey = extractMethod('bulkPairKey');

    it('clears both files from bulkRated and re-admits the pair key', async () => {
        const ctx = {
            _heldBulkRated: new Map(),
            bulkRated: new Map([
                ['a.jpg', 'good'],
                ['b.jpg', 'good'],
            ]),
            bulkRatedPairs: new Set([bulkPairKey('a.jpg', 'b.jpg')]),
            bulkPairKey,
            saveBulkRatedFile: vi.fn().mockResolvedValue(undefined),
            showNotification: vi.fn(),
        };
        const lastMove = {
            bothGood: true,
            bothBad: false,
            bulkFiles: [{ name: 'a.jpg' }, { name: 'b.jpg' }],
        };
        await undoBulkRating.call(ctx, lastMove);
        expect(ctx.showNotification).toHaveBeenCalledWith('↩️ Bulk rating undone', 'info');
        expect(ctx.bulkRated.size).toBe(0);
        expect(ctx.bulkRatedPairs.has(bulkPairKey('a.jpg', 'b.jpg'))).toBe(false);
        expect(ctx.saveBulkRatedFile).toHaveBeenCalledOnce();
    });

    it('clears bulkRated for the bad bucket too', async () => {
        const ctx = {
            _heldBulkRated: new Map(),
            bulkRated: new Map([
                ['a.jpg', 'bad'],
                ['b.jpg', 'bad'],
            ]),
            bulkRatedPairs: new Set([bulkPairKey('a.jpg', 'b.jpg')]),
            bulkPairKey,
            saveBulkRatedFile: vi.fn().mockResolvedValue(undefined),
            showNotification: vi.fn(),
        };
        const lastMove = {
            bothGood: false,
            bothBad: true,
            bulkFiles: [{ name: 'a.jpg' }, { name: 'b.jpg' }],
        };
        await undoBulkRating.call(ctx, lastMove);
        expect(ctx.bulkRated.has('a.jpg')).toBe(false);
        expect(ctx.bulkRated.has('b.jpg')).toBe(false);
        expect(ctx.bulkRatedPairs.has(bulkPairKey('a.jpg', 'b.jpg'))).toBe(false);
    });
});

describe('removeFileFromList bulk-rated purge', () => {
    const removeFileFromList = extractMethod('removeFileFromList');

    function makeCtx() {
        return {
            mediaFiles: [
                { name: 'a.jpg', path: '/f/a.jpg' },
                { name: 'b.jpg', path: '/f/b.jpg' },
            ],
            predictionScores: new Map(),
            featureCache: new Map(),
            clipCache: new Map(),
            featureMetadata: new Map(),
            perceptualHashes: new Map(),
            jxlFrameCache: new Map(),
            _heldBulkRated: new Map(),
            bulkRated: new Map([['a.jpg', 'good']]),
            bulkRatedPairs: new Set(),
            _bulkPairKeysReferencing: extractMethod('_bulkPairKeysReferencing'),
            currentIndex: 0,
            likeOrSkip: new LikeOrSkip.SkipTracker(),
            saveBulkRatedFile: vi.fn(),
        };
    }

    it('a move purges the file from bulkRated and re-saves', () => {
        const ctx = makeCtx();
        removeFileFromList.call(ctx, '/f/a.jpg', { dropLabel: true });
        expect(ctx.bulkRated.has('a.jpg')).toBe(false);
        expect(ctx.saveBulkRatedFile).toHaveBeenCalledOnce();
    });

    it('does not re-save when the removed file was not bulk-rated', () => {
        const ctx = makeCtx();
        removeFileFromList.call(ctx, '/f/b.jpg');
        expect(ctx.saveBulkRatedFile).not.toHaveBeenCalled();
    });
});

describe('valid-pairs bounds (G3 Task 3)', () => {
    it('updateNavigationInfo uses the FULL pair count as the denominator (no shrink, no jump)', () => {
        const updateNavigationInfo = extractMethod('updateNavigationInfo');
        const bulkPairKey = extractMethod('bulkPairKey');
        const mediaIndex = { textContent: '' };
        const a = { name: 'a', path: '/f/a' };
        const b = { name: 'b', path: '/f/b' };
        const c = { name: 'c', path: '/f/c' };
        const d = { name: 'd', path: '/f/d' };
        const all = [
            { leftFile: a, rightFile: d },
            { leftFile: b, rightFile: c },
        ];
        const ctx = {
            isCompareMode: true,
            isSortedByPrediction: true,
            predictionScores: new Map([
                ['/f/a', 0.9],
                ['/f/b', 0.7],
                ['/f/c', 0.3],
                ['/f/d', 0.1],
            ]),
            mediaFiles: [a, b, c, d],
            mlComparePairIndex: 0,
            mediaIndex,
            bulkPairKey,
            computeAllComparePairs: () => all,
            // (a,d) was bulk-rated, so only the second pair is valid — the pre-fix code showed
            // "Pair 1 of 1" here (denominator shrank to the valid count). updateNavigationInfo now
            // derives the valid subset itself (FIX 3b/c) instead of calling
            // computeValidComparePairs — exercise that via bulkRatedPairs directly so the real
            // filter+carry-index logic runs, not a stub standing in for it.
            bulkRatedPairs: new Set([bulkPairKey('a', 'd')]),
        };
        updateNavigationInfo.call(ctx);
        // Denominator stays at the real pair count, and the displayed pair reports its TRUE position.
        expect(mediaIndex.textContent).toBe('Pair 2 of 2');
    });

    it('updateNavigationInfo reports position 1 with nothing suppressed', () => {
        const updateNavigationInfo = extractMethod('updateNavigationInfo');
        const bulkPairKey = extractMethod('bulkPairKey');
        const mediaIndex = { textContent: '' };
        const a = { name: 'a', path: '/f/a' };
        const b = { name: 'b', path: '/f/b' };
        const c = { name: 'c', path: '/f/c' };
        const d = { name: 'd', path: '/f/d' };
        const all = [
            { leftFile: a, rightFile: d },
            { leftFile: b, rightFile: c },
        ];
        const ctx = {
            isCompareMode: true,
            isSortedByPrediction: true,
            predictionScores: new Map([
                ['/f/a', 0.9],
                ['/f/b', 0.7],
                ['/f/c', 0.3],
                ['/f/d', 0.1],
            ]),
            mediaFiles: [a, b, c, d],
            mlComparePairIndex: 0,
            mediaIndex,
            bulkPairKey,
            computeAllComparePairs: () => all,
            // Nothing suppressed — exercises the bulkRatedPairs.size===0 fast path (FIX 3b).
            bulkRatedPairs: new Set(),
        };
        updateNavigationInfo.call(ctx);
        expect(mediaIndex.textContent).toBe('Pair 1 of 2');
    });

    it('updateNavigationInfo falls through to the FULL list when every pair is suppressed (index 1)', () => {
        // With mlComparePairIndex 0 a deleted fall-through would still print "Pair 1 of 2" (empty
        // validIndexed -> idx clamps to 0 -> cursor fallback) — index 1 is what makes the mutation visible.
        const updateNavigationInfo = extractMethod('updateNavigationInfo');
        const bulkPairKey = extractMethod('bulkPairKey');
        const mediaIndex = { textContent: '' };
        const a = { name: 'a', path: '/f/a' };
        const b = { name: 'b', path: '/f/b' };
        const c = { name: 'c', path: '/f/c' };
        const d = { name: 'd', path: '/f/d' };
        const all = [
            { leftFile: a, rightFile: d },
            { leftFile: b, rightFile: c },
        ];
        const ctx = {
            isCompareMode: true,
            isSortedByPrediction: true,
            predictionScores: new Map([
                ['/f/a', 0.9],
                ['/f/b', 0.7],
                ['/f/c', 0.3],
                ['/f/d', 0.1],
            ]),
            mediaFiles: [a, b, c, d],
            mlComparePairIndex: 1,
            mediaIndex,
            bulkPairKey,
            computeAllComparePairs: () => all,
            bulkRatedPairs: new Set([bulkPairKey('a', 'd'), bulkPairKey('b', 'c')]),
        };
        updateNavigationInfo.call(ctx);
        expect(mediaIndex.textContent).toBe('Pair 2 of 2');
    });

    it('removeFileFromList prunes bulkRatedPairs keys that reference the removed file', () => {
        const bulkPairKey = extractMethod('bulkPairKey');
        const gone = { name: 'gone.jpg', path: '/f/gone.jpg' };
        const keep = { name: 'keep.jpg', path: '/f/keep.jpg' };
        const other = { name: 'other.jpg', path: '/f/other.jpg' };
        const ctx = {
            mediaFiles: [gone, keep, other],
            currentIndex: 0,
            likeOrSkip: new LikeOrSkip.SkipTracker(),
            predictionScores: new Map(),
            featureCache: new Map(),
            clipCache: new Map(),
            jxlFrameCache: new Map(),
            featureMetadata: new Map(),
            perceptualHashes: new Map(),
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            bulkRatedPairs: new Set([bulkPairKey('gone.jpg', 'keep.jpg'), bulkPairKey('keep.jpg', 'other.jpg')]),
            bulkPairKey,
            _bulkPairKeysReferencing: extractMethod('_bulkPairKeysReferencing'),
            saveBulkRatedFile: () => {},
        };
        removeFileFromList.call(ctx, '/f/gone.jpg');
        expect(ctx.bulkRatedPairs.has(bulkPairKey('gone.jpg', 'keep.jpg'))).toBe(false);
        expect(ctx.bulkRatedPairs.has(bulkPairKey('keep.jpg', 'other.jpg'))).toBe(true);
    });
});

describe('bulkRatedPairs key capture + restore across undo (G1 T3)', () => {
    const bulkPairKey = extractMethod('bulkPairKey');
    const keysReferencing = extractMethod('_bulkPairKeysReferencing');
    const restore = extractMethod('restoreFeatureCachesFromHistory'); // removeFileFromList: module-level const

    function cacheCtx(files, pairs) {
        return {
            mediaFiles: files,
            currentIndex: 0,
            predictionScores: new Map(),
            featureCache: new Map(),
            clipCache: new Map(),
            jxlFrameCache: new Map(),
            featureMetadata: new Map(),
            perceptualHashes: new Map(),
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            bulkRatedPairs: new Set(pairs),
            bulkPairKey,
            _bulkPairKeysReferencing: keysReferencing,
            _captureUndoFields: extractMethod('_captureUndoFields'),
            _tournamentPromptOpen: () => false,
            saveBulkRatedFile: () => {},
            likeOrSkip: new LikeOrSkip.SkipTracker(),
        };
    }

    function moveCtx(files, pairs, overrides = {}) {
        return {
            ...cacheCtx(files, pairs),
            isLoading: false,
            isMlEnabled: false, // skips feature extraction — not what these tests are about
            mlWorker: null,
            currentMedia: null,
            customLikeFolder: '/liked',
            customDislikeFolder: '/disliked',
            moveHistory: [],
            showRatingConfirmations: false,
            areFoldersConfigured: () => true,
            _refuseIfNeedsRegrant: () => false,
            getCombinedFeatures: () => null,
            removeFileFromList,
            updateFolderInfo: vi.fn(),
            showMedia: vi.fn(),
            showNotification: vi.fn(),
            showError: vi.fn(),
            ...overrides,
        };
    }

    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = {
            electronAPI: {
                path: { basename: (p) => p.split('/').pop() },
                checkFolderExists: vi.fn(async () => true),
                moveFile: vi.fn(async ({ fileName }) => ({ success: true, targetPath: `/liked/${fileName}` })),
            },
        };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('_bulkPairKeysReferencing returns every key naming the file on either side, nothing else', () => {
        const ctx = cacheCtx([], [bulkPairKey('a', 'f'), bulkPairKey('f', 'z'), bulkPairKey('b', 'c')]);
        expect(keysReferencing.call(ctx, 'f').sort()).toEqual([bulkPairKey('a', 'f'), bulkPairKey('f', 'z')].sort());
        expect(keysReferencing.call(ctx, 'b')).toEqual([bulkPairKey('b', 'c')]);
        expect(keysReferencing.call(ctx, 'nope')).toEqual([]);
        expect(ctx.bulkRatedPairs.size).toBe(3); // read-only
    });

    it('restoreFeatureCachesFromHistory re-adds prunedPairKeys even when the entry has no mlFeatures', () => {
        const ctx = {
            featureCache: new Map(),
            clipCache: new Map(),
            featureMetadata: new Map(),
            bulkRatedPairs: new Set(),
        };
        const key = bulkPairKey('a', 'f');
        restore.call(ctx, { originalPath: '/f/a', mlFeatures: null, prunedPairKeys: [key] });
        expect(ctx.bulkRatedPairs.has(key)).toBe(true);
        expect(ctx.featureCache.size).toBe(0);
    });

    it('tolerates entries without prunedPairKeys (legacy / nothing pruned)', () => {
        const ctx = {
            featureCache: new Map(),
            clipCache: new Map(),
            featureMetadata: new Map(),
            bulkRatedPairs: new Set(),
        };
        restore.call(ctx, { originalPath: '/f/a', mlFeatures: null });
        expect(ctx.bulkRatedPairs.size).toBe(0);
    });

    it('LIFO: rate-pair (a,f) -> move a -> move f -> undo f -> undo a restores the key exactly once, on a', () => {
        const a = { name: 'a', path: '/f/a' };
        const f = { name: 'f', path: '/f/f' };
        const key = bulkPairKey('a', 'f');
        const ctx = cacheCtx([a, f], [key]);

        // move a — capture BEFORE the prune (what the move sites do), then prune
        const entryA = { originalPath: a.path, mlFeatures: null };
        const prunedA = keysReferencing.call(ctx, a.name);
        if (prunedA.length > 0) entryA.prunedPairKeys = prunedA;
        removeFileFromList.call(ctx, a.path);
        expect(ctx.bulkRatedPairs.has(key)).toBe(false);
        expect(entryA.prunedPairKeys).toEqual([key]);

        // move f — nothing left to capture
        const entryF = { originalPath: f.path, mlFeatures: null };
        const prunedF = keysReferencing.call(ctx, f.name);
        if (prunedF.length > 0) entryF.prunedPairKeys = prunedF;
        removeFileFromList.call(ctx, f.path);
        expect(entryF.prunedPairKeys).toBeUndefined();

        // undo f, then undo a
        restore.call(ctx, entryF);
        expect(ctx.bulkRatedPairs.size).toBe(0);
        restore.call(ctx, entryA);
        expect([...ctx.bulkRatedPairs]).toEqual([key]);
    });

    it('moveCurrentFile captures the pruned keys onto its history entry (single-mode like)', async () => {
        const moveCurrentFile = extractAsyncMethod('moveCurrentFile');
        const a = { name: 'a.jpg', path: '/f/a.jpg', size: 10, type: 'image/jpeg' };
        const f = { name: 'f.jpg', path: '/f/f.jpg', size: 10, type: 'image/jpeg' };
        const key = bulkPairKey('a.jpg', 'f.jpg');
        const ctx = moveCtx([a, f], [key]);
        await moveCurrentFile.call(ctx, 'like');
        expect(ctx.moveHistory).toHaveLength(1);
        expect(ctx.moveHistory[0].prunedPairKeys).toEqual([key]);
        expect(ctx.bulkRatedPairs.has(key)).toBe(false); // pruned after capture
        expect(ctx.mediaFiles).toEqual([f]);
    });

    it('moveCurrentFile files a fallback extraction under the visit the move started in (close-out cut 8)', async () => {
        // A results' visit is the one its work started in, whatever happens across the extraction's await. Read after
        // the await, the visit was always the current one. Moves now refuse during a load; the store's rule stands.
        const moveCurrentFile = extractAsyncMethod('moveCurrentFile');
        const a = { name: 'a.jpg', path: '/f/a.jpg', size: 10, mtimeMs: 7, type: 'image/jpeg' };
        const started = Object.freeze({ id: 1, folder: '/f' });
        const store = { visit: started, putFeature: vi.fn(() => false) };
        const ctx = moveCtx([a], [], {
            isMlEnabled: true,
            mlWorker: {},
            currentMedia: {},
            featureCacheStore: store,
            extractFeaturesFromDisplayedMedia: async () => {
                store.visit = Object.freeze({ id: 2, folder: '/g' }); // the load ends the visit mid-extraction
                return new Float32Array(64);
            },
        });
        await moveCurrentFile.call(ctx, 'like');
        expect(store.putFeature).toHaveBeenCalledWith(started, '/f/a.jpg', expect.any(Float32Array));
    });

    it('no move site reads the visit after its extraction await (close-out cut 8)', () => {
        for (const name of ['moveCurrentFile', 'moveComparePair']) {
            expect(methodSource(name), name).not.toMatch(/putFeature\(\s*this\.featureCacheStore\.visit/);
        }
    });

    it("moveCurrentFile records the file's mtime on its history entry (review #6)", async () => {
        const moveCurrentFile = extractAsyncMethod('moveCurrentFile');
        const a = { name: 'a.jpg', path: '/f/a.jpg', size: 10, mtimeMs: 7000, type: 'image/jpeg' };
        const ctx = moveCtx([a], []);
        await moveCurrentFile.call(ctx, 'like');
        expect(ctx.moveHistory[0]).toMatchObject({ fileSize: 10, fileMtimeMs: 7000 });
    });

    it("moveToSpecialFolder, moveComparePair and the batch record each file's mtime beside its size (review #6)", () => {
        for (const [name, sites] of [
            ['moveToSpecialFolder', 1],
            ['moveComparePair', 2],
            ['dislikeSkippedFiles', 1],
        ]) {
            const body = methodSource(name);
            const recorded = [...body.matchAll(/fileSize: (\w+)\.size,\s*fileMtimeMs: (\w+)\.mtimeMs,/g)];
            expect(recorded, name).toHaveLength(sites);
            for (const m of recorded) expect(m[2], name).toBe(m[1]);
        }
    });

    it('moveCurrentFile omits prunedPairKeys when nothing referenced the file', async () => {
        const moveCurrentFile = extractAsyncMethod('moveCurrentFile');
        const a = { name: 'a.jpg', path: '/f/a.jpg', size: 10, type: 'image/jpeg' };
        const ctx = moveCtx([a], [bulkPairKey('x', 'y')]);
        await moveCurrentFile.call(ctx, 'like');
        expect(ctx.moveHistory).toHaveLength(1);
        expect(ctx.moveHistory[0]).not.toHaveProperty('prunedPairKeys');
        expect(ctx.bulkRatedPairs.size).toBe(1); // unrelated key untouched
    });

    // PR #85 review #4: removeFileFromList drops the file's perceptual hash and no undo put it back, so a similarity
    // sort running across a rate and its undo sorted the file last. Same pattern as prunedPairKeys.
    it('moveCurrentFile stashes the perceptual hash on its history entry, omitted when absent (#4)', async () => {
        const moveCurrentFile = extractAsyncMethod('moveCurrentFile');
        const a = { name: 'a.jpg', path: '/f/a.jpg', size: 10, type: 'image/jpeg' };
        const ctx = moveCtx([a], []);
        ctx.perceptualHashes.set('/f/a.jpg', '0101');
        await moveCurrentFile.call(ctx, 'like');
        expect(ctx.moveHistory[0].perceptualHash).toBe('0101');
        expect(ctx.perceptualHashes.has('/f/a.jpg')).toBe(false); // pruned after the stash

        const none = moveCtx([{ ...a }], []);
        await moveCurrentFile.call(none, 'like');
        expect(none.moveHistory[0]).not.toHaveProperty('perceptualHash');
    });

    it('moveToSpecialFolder and moveComparePair stash the perceptual hash before they prune (#4, source order)', () => {
        for (const [name, stashes] of [
            ['moveToSpecialFolder', 1],
            ['moveComparePair', 2],
        ]) {
            const body = methodSource(name);
            // moveComparePair's first removal is the failed second move's (PR #104 review round 2, #3), which throws
            // before the second capture: the prune that follows both captures is the pair's own.
            const prune = body.indexOf(
                name === 'moveComparePair' ? 'this.removeFileFromList(leftFile.path' : 'this.removeFileFromList('
            );
            expect(prune, name).toBeGreaterThan(-1);
            const hits = [...body.matchAll(/\.\.\.this\._captureUndoFields\(/g)].map((m) => m.index);
            expect(hits, name).toHaveLength(stashes);
            for (const idx of hits) expect(idx, name).toBeLessThan(prune);
            expect(methodSource('_captureUndoFields'), name).toContain('this.perceptualHashes.get(file.path)');
        }
    });

    it('restoreFeatureCachesFromHistory restores the perceptual hash at the restored path, even without mlFeatures (#4)', () => {
        const ctx = {
            featureCache: new Map(),
            clipCache: new Map(),
            featureMetadata: new Map(),
            bulkRatedPairs: new Set(),
            perceptualHashes: new Map(),
        };
        // An undo that landed at "a (1).jpg" re-pointed originalPath first (_followRestoredFile).
        restore.call(ctx, { originalPath: '/f/a (1).jpg', mlFeatures: null, perceptualHash: '0101' });
        expect([...ctx.perceptualHashes]).toEqual([['/f/a (1).jpg', '0101']]);
    });

    it('moveToSpecialFolder and moveComparePair capture before they prune (source order)', () => {
        // These two are DOM/dialog-heavy; assert the ordering invariant on the source instead:
        // every _captureUndoFields( capture precedes the first removeFileFromList( call,
        // and the captured keys land on the history entry as prunedPairKeys.
        for (const [name, captures] of [
            ['moveToSpecialFolder', 1],
            ['moveComparePair', 2],
        ]) {
            const body = methodSource(name);
            // moveComparePair's first removal is the failed second move's (PR #104 review round 2, #3), which throws
            // before the second capture: the prune that follows both captures is the pair's own.
            const prune = body.indexOf(
                name === 'moveComparePair' ? 'this.removeFileFromList(leftFile.path' : 'this.removeFileFromList('
            );
            expect(prune, name).toBeGreaterThan(-1);
            const hits = [...body.matchAll(/\.\.\.this\._captureUndoFields\(/g)].map((m) => m.index);
            expect(hits, name).toHaveLength(captures);
            for (const idx of hits) expect(idx, name).toBeLessThan(prune);
            expect(methodSource('_captureUndoFields'), name).toContain('prunedPairKeys');
        }
    });
});

describe('handleCancel reinstates bulkRatedPairs keys (G1 T3)', () => {
    const handleCancel = withUndoHelpers(extractAsyncMethod('handleCancel'));
    const bulkPairKey = extractMethod('bulkPairKey');
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = {
            electronAPI: {
                moveFile: vi.fn(async ({ fileName }) => ({ success: true, targetPath: `/folder/${fileName}` })),
                path: { basename: async (p) => p.split('/').pop() },
            },
        };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    const historyEntry = (name, actionType, prunedPairKeys, extra = {}) => ({
        fileName: name,
        originalPath: `/folder/${name}`,
        newPath: `/folder/${actionType}/${name}`,
        fileSize: 100,
        fileType: 'image/png',
        actionType,
        mlFeatures: null,
        prunedPairKeys,
        ...extra,
    });
    const makeCtx = (overrides) => ({
        isLoading: false,
        mediaNavigationInProgress: false,
        isCompareMode: false,
        isTournamentMode: false,
        mediaFiles: [{ name: 'f.png', path: '/folder/f.png' }],
        moveHistory: [],
        currentIndex: 0,
        baseFolderPath: '/folder',
        featureCache: new Map(),
        clipCache: new Map(),
        featureMetadata: new Map(),
        predictionScores: new Map(),
        bulkRatedPairs: new Set(),
        isSortedByPrediction: false,
        isMlEnabled: false,
        mlWorker: null,
        signalUserActivity: () => {},
        showNotification: () => {},
        showError: () => {},
        updateFolderInfo: () => {},
        showMedia: vi.fn(async () => {}),
        requestPredictionScores: vi.fn(),
        restoreFeatureCachesFromHistory: extractMethod('restoreFeatureCachesFromHistory'),
        featureCacheStore: { markChanged: vi.fn() }, // the restore counts as the visit's change
        _followRestoredFile: extractMethod('_followRestoredFile'), // PR #78 review #2
        ...overrides,
    });

    it('single-mode undo of a like restores the key pruned when the file was moved', async () => {
        const key = bulkPairKey('a.png', 'f.png');
        const ctx = makeCtx({ moveHistory: [historyEntry('a.png', 'like', [key])] });
        await handleCancel.call(ctx);
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['a.png', 'f.png']);
        expect(ctx.bulkRatedPairs.has(key)).toBe(true);
    });

    it('compare-pair undo (two entries) restores the keys captured on BOTH entries, shared key included', async () => {
        const keyAB = bulkPairKey('a.png', 'b.png');
        const keyAF = bulkPairKey('a.png', 'f.png');
        const keyBF = bulkPairKey('b.png', 'f.png');
        // moveComparePair captures both entries BEFORE either prune, so the a–b key sits on both;
        // Set.add makes the double restore idempotent.
        const ctx = makeCtx({
            isCompareMode: true,
            moveHistory: [
                historyEntry('a.png', 'like', [keyAB, keyAF], { compareMode: true }),
                historyEntry('b.png', 'dislike', [keyAB, keyBF], { compareMode: true }),
            ],
        });
        ctx.moveHistory[1].pairOf = ctx.moveHistory[0]; // moveComparePair's tag
        await handleCancel.call(ctx);
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['f.png', 'a.png', 'b.png']);
        expect([...ctx.bulkRatedPairs].sort()).toEqual([keyAB, keyAF, keyBF].sort());
        expect(ctx.moveHistory).toEqual([]);
        expect(ctx.showMedia).toHaveBeenCalledTimes(1);
    });
});

// G1: collectBulkRatedTrainingExamples, trainFromHistoricalRatings and
// trainFromHistoricalRatingsAndWait are gone — ownership moved to MlTrainingManager
// (ml-training.js). Their properties either moved with them (see tests/ml-training.test.js:
// `_collectBulkRatedVectors (direct)` for the bucket-split/full-miss/progress properties,
// `_collectFolderVectors (direct)` for the per-file likes/dislikes progress sequence, and
// `ensureTrainedModel` for the pre-abort bail and the "Checking training set…" indeterminate
// phase) or are now trivially true by construction and covered here instead: the manager has
// no `clearProgressNotification` dependency at all, so it structurally cannot tear the card
// down on any path — `handleSortByPrediction`'s `finally` owning teardown on both the success
// and cancel paths is asserted directly in the `handleSortByPrediction lifecycle` tests above.
// The one property with no surviving analog is the old "advances the count for a bulk-rated
// name whose file has left the folder" test: `_resolveBulkRatedFiles` now filters gone files
// out BEFORE the progress-reporting loop even starts, so `total` never counts them and the
// stall-short-of-100% risk that test guarded against cannot occur in the new architecture.

describe('_runWorkerTraining / _runWorkerInit (worker-promise helpers, G1)', () => {
    const _runWorkerTraining = extractMethod('_runWorkerTraining');
    const _runWorkerInit = extractMethod('_runWorkerInit');

    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('_runWorkerTraining posts trainHistorical with the given features and seed', () => {
        const postMessage = vi.fn();
        const ctx = { mlWorker: { postMessage } };
        _runWorkerTraining.call(ctx, ['liked'], ['disliked'], 42);
        expect(postMessage).toHaveBeenCalledWith({
            type: 'trainHistorical',
            data: { likedFeatures: ['liked'], dislikedFeatures: ['disliked'], seed: 42 },
        });
    });

    it('_runWorkerTraining resolves with the trainComplete payload when the worker replies', async () => {
        const ctx = { mlWorker: { postMessage: vi.fn() } };
        const promise = _runWorkerTraining.call(ctx, [], [], 1);
        expect(typeof ctx._trainingCompleteCallback).toBe('function');
        ctx._trainingCompleteCallback({ stats: { isReady: true }, modelState: { weights: [1] } });
        await expect(promise).resolves.toEqual({ stats: { isReady: true }, modelState: { weights: [1] } });
    });

    // G1 task 6 review round 1, Important 2: a hung/crashed worker must surface as a FAILURE,
    // never as a fabricated "trained successfully" result. Before this fix, the timeout resolved
    // with {stats: this.mlStats, modelState: this.mlModelState} -- indistinguishable from a
    // genuine trainComplete -- so ensureTrainedModel would cache whatever the worker's stats
    // happened to be BEFORE this call, under the NEW fingerprint, recording a model as "trained
    // on a set it never actually saw." Rejecting lets the existing call chain do the right thing:
    // ensureTrainedModel has no try/catch around trainModel, so the rejection propagates to
    // handleSortByPrediction's own catch, which reports it honestly and unwinds through finally.
    it('_runWorkerTraining REJECTS (never resolves with a fabricated payload) after 30s with no reply', async () => {
        const ctx = {
            mlWorker: { postMessage: vi.fn() },
            mlStats: { isReady: false },
            mlModelState: { weights: [0] },
        };
        const promise = _runWorkerTraining.call(ctx, [], [], 1);
        vi.advanceTimersByTime(30000);
        await expect(promise).rejects.toThrow(/did not respond to trainHistorical/);
        expect(ctx._trainingCompleteCallback).toBeNull();
    });

    // G1 task 6 review round 1, Important 1: match the pending callback by REFERENCE, not
    // truthiness. Isolates the guard itself, independent of the "clear the timer on settle" fix
    // below (which removes the timer entirely in the common case) -- if run A's OWN timer ever
    // fires while a DIFFERENT callback occupies the field (however that came to be), a
    // truthiness check ("is SOMETHING installed?") cannot tell that apart from "is MY OWN reply
    // overdue?", and would null out and silently discard the other call's callback — which is
    // exactly the A-strands-B sequence the finding describes (A's stale timer resolves A a
    // second time and wipes out B's pending callback, so B's own genuine reply later finds
    // nothing to settle and B hangs forever).
    it("_runWorkerTraining: a stale timer cannot null out a DIFFERENT call's callback (reference identity, not truthiness)", () => {
        const ctx = { mlWorker: { postMessage: vi.fn() } };
        _runWorkerTraining.call(ctx, ['A'], [], 1);
        // Stand in for "a later call has since installed its own callback" directly on ctx --
        // isPredictionSorting's re-entrancy guard makes a SECOND real _runWorkerTraining call
        // unreachable while this one is still pending, so this is the only way to construct the
        // scenario at the unit level; the guard must hold regardless of how the field came to
        // hold someone else's callback.
        const cbB = vi.fn();
        ctx._trainingCompleteCallback = cbB;

        vi.advanceTimersByTime(30000); // run A's own timer fires

        expect(ctx._trainingCompleteCallback).toBe(cbB); // untouched: not nulled, not replaced
        expect(cbB).not.toHaveBeenCalled(); // and not invoked in A's place either
    });

    it('_runWorkerTraining clears its own timer once a reply arrives, so it cannot fire later at all', () => {
        const ctx = { mlWorker: { postMessage: vi.fn() } };
        _runWorkerTraining.call(ctx, [], [], 1);
        const cb = ctx._trainingCompleteCallback;
        ctx._trainingCompleteCallback = null; // mirrors handleMlWorkerMessage: null BEFORE invoking
        cb({ stats: { isReady: true }, modelState: {} });

        // If the original timer were still armed, installing a later callback and advancing
        // past the original 30s mark would let it fire and clobber that callback too — the
        // reference guard alone (previous test) is defense in depth, not a substitute for
        // actually cancelling the timer.
        const cbLater = vi.fn();
        ctx._trainingCompleteCallback = cbLater;
        vi.advanceTimersByTime(30000);
        expect(ctx._trainingCompleteCallback).toBe(cbLater);
        expect(cbLater).not.toHaveBeenCalled();
    });

    it('_runWorkerInit posts init with the given savedModel', () => {
        const postMessage = vi.fn();
        const ctx = { mlWorker: { postMessage } };
        _runWorkerInit.call(ctx, { weights: [1] });
        expect(postMessage).toHaveBeenCalledWith({ type: 'init', data: { savedModel: { weights: [1] } } });
    });

    it('_runWorkerInit resolves with the initComplete payload when the worker replies', async () => {
        const ctx = { mlWorker: { postMessage: vi.fn() } };
        const promise = _runWorkerInit.call(ctx, { weights: [1] });
        expect(typeof ctx._initCompleteCallback).toBe('function');
        ctx._initCompleteCallback({ stats: { isReady: true } });
        await expect(promise).resolves.toEqual({ stats: { isReady: true } });
    });

    // Same reject-on-timeout treatment as _runWorkerTraining (Important 2): a hung worker must
    // surface as a failure, never a fabricated "the cached model loaded fine" result.
    // _safeLoadModelState's own catch already converts this rejection into "treat as a
    // model-cache miss, rebuild" — see ml-training.js, untouched by this task.
    it('_runWorkerInit REJECTS (never resolves with a fabricated payload) after 10s with no reply', async () => {
        const ctx = { mlWorker: { postMessage: vi.fn() }, mlStats: { isReady: false } };
        const promise = _runWorkerInit.call(ctx, { weights: [1] });
        vi.advanceTimersByTime(10000);
        await expect(promise).rejects.toThrow(/did not respond to init/);
        expect(ctx._initCompleteCallback).toBeNull();
    });

    // Same reference-identity guard as _runWorkerTraining (Important 1), and for the same
    // reason: a stale timer must not be able to null out a callback that belongs to a
    // differently-purposed later call.
    it("_runWorkerInit: a stale timer cannot null out a DIFFERENT call's callback (reference identity, not truthiness)", () => {
        const ctx = { mlWorker: { postMessage: vi.fn() } };
        _runWorkerInit.call(ctx, { weights: [1] });
        const cbB = vi.fn();
        ctx._initCompleteCallback = cbB;

        vi.advanceTimersByTime(10000);

        expect(ctx._initCompleteCallback).toBe(cbB);
        expect(cbB).not.toHaveBeenCalled();
    });

    it('_runWorkerInit clears its own timer once a reply arrives, so it cannot fire later at all', () => {
        const ctx = { mlWorker: { postMessage: vi.fn() } };
        _runWorkerInit.call(ctx, { weights: [1] });
        const cb = ctx._initCompleteCallback;
        ctx._initCompleteCallback = null;
        cb({ stats: { isReady: true } });

        const cbLater = vi.fn();
        ctx._initCompleteCallback = cbLater;
        vi.advanceTimersByTime(10000);
        expect(ctx._initCompleteCallback).toBe(cbLater);
        expect(cbLater).not.toHaveBeenCalled();
    });
});

describe('initializeFeaturePool version probe (G1)', () => {
    const initializeFeaturePool = extractMethod('initializeFeaturePool');
    // initializeFeaturePool's body calls `this._probeFeatureVersion(...)` -- the mock ctx must
    // supply a real implementation (not a stub) for these tests to exercise the actual
    // retry/error-settlement logic under test, not a no-op standing in for it.
    const _probeFeatureVersion = extractMethod('_probeFeatureVersion');
    let OrigWorker;

    class FakeWorker {
        constructor() {
            this.listeners = [];
        }
        addEventListener(type, cb) {
            this.listeners.push([type, cb]);
        }
        removeEventListener(type, cb) {
            this.listeners = this.listeners.filter(([t, c]) => !(t === type && c === cb));
        }
        postMessage(msg) {
            this.lastMessage = msg;
        }
    }

    function emit(worker, data) {
        for (const [type, cb] of worker.listeners.slice()) {
            if (type === 'message') cb({ data });
        }
    }

    function makeCtx() {
        return {
            featureWorkerCount: 1,
            featureWorkers: [],
            _featureExtractorVersion: 0,
            _probeFeatureVersion,
            shutdownFeaturePool: () => {},
            featureCacheStore: { startAutoSave: () => {}, stopAutoSave: () => {} },
            handleFeatureWorkerMessage: () => {},
            handleFeatureWorkerError: () => {},
        };
    }

    beforeEach(() => {
        OrigWorker = globalThis.Worker;
        globalThis.Worker = FakeWorker;
    });
    afterEach(() => {
        globalThis.Worker = OrigWorker;
    });

    it('posts getVersion to the first worker and captures FEATURE_VERSION from its reply', () => {
        const ctx = makeCtx();
        initializeFeaturePool.call(ctx);

        expect(ctx.featureWorkers[0].lastMessage).toEqual({ type: 'getVersion', data: {} });
        emit(ctx.featureWorkers[0], { type: 'version', version: 2, dim: 64 });
        expect(ctx._featureExtractorVersion).toBe(2);
        // One-shot: the probe's own listener is removed once it has its answer.
        expect(ctx.featureWorkers[0].listeners).toHaveLength(0);
    });

    it('ignores an unrelated message type without touching _featureExtractorVersion', () => {
        const ctx = makeCtx();
        initializeFeaturePool.call(ctx);

        emit(ctx.featureWorkers[0], { type: 'result', features: [] });
        expect(ctx._featureExtractorVersion).toBe(0);
        expect(ctx.featureWorkers[0].listeners).toHaveLength(1); // still waiting for the real reply
    });

    it('resolves the returned promise once the version reply lands', async () => {
        const ctx = makeCtx();
        const promise = initializeFeaturePool.call(ctx);
        emit(ctx.featureWorkers[0], { type: 'version', version: 2, dim: 64 });
        await expect(promise).resolves.toBeUndefined();
    });

    // Task 9 review round 2, Important: the first version of this fix only resolved on a real
    // reply or an immediate setup failure. If the probe worker raised `error` before answering
    // getVersion, nothing ever settled the promise -- handleSortByPrediction's
    // `await Promise.all([...])` hung forever, wedging isPredictionSorting so every LATER
    // AI-sort press silently no-op'd. This exercises the actual fix (a real FakeWorker.onerror
    // call reaching the real, unmocked _probeFeatureVersion), not a reasoned-about claim.
    it('resolves the returned promise when the probe worker errors before replying', async () => {
        const ctx = makeCtx();
        const promise = initializeFeaturePool.call(ctx);
        const probe = ctx.featureWorkers[0];
        expect(typeof probe.onerror).toBe('function');

        probe.onerror(new Error('probe crashed before replying'));

        await expect(promise).resolves.toBeUndefined();
    });

    it('resolves via the timeout if the probe neither replies nor errors', async () => {
        vi.useFakeTimers();
        try {
            const ctx = makeCtx();
            const promise = initializeFeaturePool.call(ctx);
            vi.advanceTimersByTime(5000);
            await expect(promise).resolves.toBeUndefined();
            expect(ctx._featureExtractorVersion).toBe(0); // never actually answered
        } finally {
            vi.useRealTimers();
        }
    });

    it('retries against the respawned worker after one error, capturing a real version if it replies', async () => {
        const respawned = new FakeWorker();
        const ctx = makeCtx();
        // Mirrors handleFeatureWorkerError's real effect (replace featureWorkers[i] in place)
        // without its unrelated respawn-loop mechanics, which this test isn't about.
        ctx.handleFeatureWorkerError = (i) => {
            ctx.featureWorkers[i] = respawned;
        };
        const promise = initializeFeaturePool.call(ctx);
        const originalProbe = ctx.featureWorkers[0];

        originalProbe.onerror(new Error('probe crashed before replying'));
        // The crash already settled the promise -- it must never hang on the retry.
        await expect(promise).resolves.toBeUndefined();

        // The retry against the respawned worker is independent of that settlement and can
        // still capture a real version, benefiting a LATER sort in this same session.
        expect(respawned.lastMessage).toEqual({ type: 'getVersion', data: {} });
        emit(respawned, { type: 'version', version: 2, dim: 64 });
        expect(ctx._featureExtractorVersion).toBe(2);
    });

    it('does not attempt a second retry if the respawned worker also errors before replying', async () => {
        const respawnedOnce = new FakeWorker();
        const respawnedTwice = new FakeWorker();
        let respawnCount = 0;
        const ctx = makeCtx();
        ctx.handleFeatureWorkerError = (i) => {
            respawnCount++;
            ctx.featureWorkers[i] = respawnCount === 1 ? respawnedOnce : respawnedTwice;
        };
        const promise = initializeFeaturePool.call(ctx);
        ctx.featureWorkers[0].onerror(new Error('first crash'));
        await expect(promise).resolves.toBeUndefined();

        respawnedOnce.onerror(new Error('second crash, on the retry target'));
        // Bounded to exactly one retry: nothing ever arms a probe against respawnedTwice, so a
        // version reply to it must be a no-op, not silently accepted.
        emit(respawnedTwice, { type: 'version', version: 9, dim: 64 });
        expect(ctx._featureExtractorVersion).toBe(0);
    });
});

// Task 9 review round 2 (folded-in minor): part (b) of the original round-1 fix (both worker
// initializers returning promises settled by their real replies, instead of a fixed sleep) had
// zero unit coverage -- exactly the gap that let the pool's hang-on-error bug through review
// once already. These pin the promise-settlement CONTRACT of initializeMlWorker directly,
// using the real handleMlWorkerMessage (not a stub) so the initComplete -> resolve wiring is
// genuinely exercised, not just asserted about.
describe('initializeMlWorker promise contract (Task 9 review round 2)', () => {
    const initializeMlWorker = extractMethod('initializeMlWorker');
    const handleMlWorkerMessage = extractMethod('handleMlWorkerMessage');
    let OrigWorker;

    class FakeMlWorker {
        constructor() {
            this.messages = [];
        }
        postMessage(msg) {
            this.messages.push(msg);
        }
        terminate() {}
    }

    function makeCtx(overrides = {}) {
        return {
            isMlEnabled: true,
            mlWorker: null,
            mlStats: null,
            _mlSortResolve: null,
            _mlSortReject: null,
            _mlWorkerInitResolve: null,
            _initCompleteCallback: null,
            mediaFiles: [],
            updateSortPredictionButton: () => {},
            handleMlWorkerMessage,
            ...overrides,
        };
    }

    beforeEach(() => {
        OrigWorker = globalThis.Worker;
        globalThis.Worker = FakeMlWorker;
    });
    afterEach(() => {
        globalThis.Worker = OrigWorker;
    });

    it('resolves immediately when ML prediction is disabled', async () => {
        const ctx = makeCtx({ isMlEnabled: false });
        await expect(initializeMlWorker.call(ctx)).resolves.toBeUndefined();
        expect(ctx.mlWorker).toBeNull();
    });

    it('resolves immediately when Worker construction throws', async () => {
        globalThis.Worker = class {
            constructor() {
                throw new Error('script fetch failed');
            }
        };
        const ctx = makeCtx();
        await expect(initializeMlWorker.call(ctx)).resolves.toBeUndefined();
        expect(ctx.isMlEnabled).toBe(false);
    });

    it('resolves once initComplete arrives, via the real handleMlWorkerMessage', async () => {
        const ctx = makeCtx();
        const promise = initializeMlWorker.call(ctx);
        expect(ctx.mlWorker.messages).toEqual([{ type: 'init', data: {} }]);

        ctx.mlWorker.onmessage({
            data: { type: 'initComplete', stats: { isReady: false }, modelVersion: 3, trainingConfigVersion: 1 },
        });

        await expect(promise).resolves.toBeUndefined();
        expect(ctx._mlWorkerInitResolve).toBeNull();
    });

    it('resolves on a hard worker error, without waiting for initComplete', async () => {
        const ctx = makeCtx();
        const promise = initializeMlWorker.call(ctx);

        ctx.mlWorker.onerror(new Error('worker crashed'));

        await expect(promise).resolves.toBeUndefined();
        expect(ctx.isMlEnabled).toBe(false);
        expect(ctx._mlWorkerInitResolve).toBeNull();
    });

    // The identity-guard fix: a second call before the first settles must not silently abandon
    // the first caller's resolver (nothing would ever have invoked it otherwise).
    it("settles an earlier call's promise instead of abandoning it when called again first", async () => {
        const ctx = makeCtx();
        const first = initializeMlWorker.call(ctx);
        const firstWorker = ctx.mlWorker;

        const second = initializeMlWorker.call(ctx); // re-entrant re-init, before `first` settled
        // The stale-resolver check settles `first` synchronously, as soon as a newer call is
        // about to take over the slot -- no message needed for this half.
        await expect(first).resolves.toBeUndefined();
        expect(firstWorker).not.toBe(ctx.mlWorker);

        ctx.mlWorker.onmessage({
            data: { type: 'initComplete', stats: { isReady: false }, modelVersion: 3, trainingConfigVersion: 1 },
        });
        await expect(second).resolves.toBeUndefined();
    });
});

// Task 9 review, Important 2: invalidateModelCache() can fail its disk write and still leave a
// stale entry being served as 'model-cache' on the next sort. Telling the user "it will rebuild"
// unconditionally is false precisely then — this is the last-resort recovery control, and a user
// told it worked has no reason to retry. These tests pin the branch that keeps the message honest.
describe('handleRebuildModelClick (Task 9 review, Important 2)', () => {
    const handleRebuildModelClick = extractAsyncMethod('handleRebuildModelClick');

    function makeCtx(invalidateResult) {
        return {
            mlTraining: { invalidateModelCache: vi.fn(async () => invalidateResult) },
            resetMlModel: vi.fn(),
            showNotification: vi.fn(),
        };
    }

    it('shows the success notification when invalidateModelCache resolves true', async () => {
        const ctx = makeCtx(true);
        await handleRebuildModelClick.call(ctx);
        expect(ctx.mlTraining.invalidateModelCache).toHaveBeenCalledTimes(1);
        expect(ctx.resetMlModel).toHaveBeenCalledTimes(1);
        expect(ctx.showNotification).toHaveBeenCalledTimes(1);
        const [message, type] = ctx.showNotification.mock.calls[0];
        expect(type).toBe('info');
        expect(message).toMatch(/cleared/i);
    });

    it('shows a warning, not the success message, when invalidateModelCache resolves false', async () => {
        const ctx = makeCtx(false);
        await handleRebuildModelClick.call(ctx);
        // The live model must still be reset either way -- a failed DISK clear does not mean the
        // in-memory session state is worth keeping.
        expect(ctx.resetMlModel).toHaveBeenCalledTimes(1);
        expect(ctx.showNotification).toHaveBeenCalledTimes(1);
        const [message, type] = ctx.showNotification.mock.calls[0];
        expect(type).toBe('warning');
        expect(message).not.toMatch(/cleared/i);
    });

    // PR #68 review, finding 1: this control was reachable during an in-flight prediction sort.
    // resetMlModel() posts {type:'reset'} to mlWorker, which zeroes the weights AND both class
    // counts -- so a click mid-sort wipes the model the sort just finished training, and the
    // scoreFiles reply that follows is `scores: null, reason: 'Need more samples (0 likes, 0
    // dislikes)'`. The sort then completes having reordered nothing, with no error shown.
    it('refuses while a prediction sort is in flight, touching neither the cache nor the model', async () => {
        const ctx = makeCtx(true);
        ctx.isPredictionSorting = true;
        await handleRebuildModelClick.call(ctx);
        expect(ctx.mlTraining.invalidateModelCache).not.toHaveBeenCalled();
        expect(ctx.resetMlModel).not.toHaveBeenCalled();
        expect(ctx.showNotification).toHaveBeenCalledTimes(1);
        const [message, type] = ctx.showNotification.mock.calls[0];
        expect(type).toBe('warning');
        expect(message).toMatch(/sort/i);
    });

    // PR #68 review round 2: the entry gate above only covers a sort already running when the
    // button is clicked. invalidateModelCache() is an IPC round trip, and a sort started INSIDE
    // it reaches the unconditional resetMlModel() below -- the identical worker-zeroing failure,
    // with the two clicks in the other order. Skipping the reset is safe as well as necessary:
    // invalidateModelCache() has already nulled the session fingerprint and cleared the store,
    // so the next ensureTrainedModel() cannot hit either warm tier and must retrain anyway.
    it('leaves a sort that started during the clear alone, instead of zeroing its worker', async () => {
        const ctx = makeCtx(true);
        ctx.isPredictionSorting = false;
        ctx.mlTraining.invalidateModelCache = vi.fn(async () => {
            ctx.isPredictionSorting = true; // a "Sort by Prediction" click lands inside the round trip
            return true;
        });

        await handleRebuildModelClick.call(ctx);

        expect(ctx.mlTraining.invalidateModelCache).toHaveBeenCalledTimes(1); // the clear still happens
        expect(ctx.resetMlModel).not.toHaveBeenCalled(); // ...but the running sort keeps its model
        const [message, type] = ctx.showNotification.mock.calls[0];
        expect(type).toBe('info');
        expect(message).toMatch(/cleared/i);
        expect(message).toMatch(/sort/i);
    });

    it('still reports a failed clear even when a sort started during it', async () => {
        const ctx = makeCtx(false);
        ctx.isPredictionSorting = false;
        ctx.mlTraining.invalidateModelCache = vi.fn(async () => {
            ctx.isPredictionSorting = true;
            return false;
        });

        await handleRebuildModelClick.call(ctx);

        expect(ctx.resetMlModel).not.toHaveBeenCalled();
        const [message, type] = ctx.showNotification.mock.calls[0];
        expect(type).toBe('warning'); // the failure is the more important of the two facts
        expect(message).not.toMatch(/cleared/i);
    });
});

// G5 item 2: initClipModel's only feedback was a toast every 10%, and handleSortByPrediction
// fired it un-awaited — so a cold sort showed a motionless card AND fed the historical
// training loop 576-dim vectors whose CLIP half was all zeros (extractClipEmbedding returns
// null while clipWorkerReady is false).
describe('initClipModel (progress sink)', () => {
    const initClipModel = extractAsyncMethod('initClipModel');
    let origWindow;

    beforeEach(() => {
        origWindow = globalThis.window;
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('feeds every download-progress event to clipProgressSink, not just multiples of ten', async () => {
        let emit;
        const removeListener = vi.fn();
        globalThis.window = {
            electronAPI: {
                onClipDownloadProgress: (cb) => {
                    emit = cb;
                    return removeListener;
                },
                loadClipModel: vi.fn(async () => {
                    emit({ progress: 3 });
                    emit({ progress: 7 });
                    emit({ progress: 10 });
                    return { success: true };
                }),
            },
        };
        const seen = [];
        const ctx = {
            enableClipFeatures: true,
            clipProgressSink: (p) => seen.push(p),
            showNotification: vi.fn(),
        };

        await initClipModel.call(ctx);

        expect(seen).toEqual([3, 7, 10]);
        expect(ctx.clipWorkerReady).toBe(true);
        expect(removeListener).toHaveBeenCalled();
    });

    it('does not throw when no sink is installed (CLIP loading outside a sort)', async () => {
        let emit;
        globalThis.window = {
            electronAPI: {
                onClipDownloadProgress: (cb) => {
                    emit = cb;
                    return () => {};
                },
                loadClipModel: vi.fn(async () => {
                    emit({ progress: 20 });
                    return { success: true };
                }),
            },
        };
        const ctx = { enableClipFeatures: true, clipProgressSink: null, showNotification: vi.fn() };

        await initClipModel.call(ctx);

        expect(ctx.clipWorkerReady).toBe(true);
        expect(ctx.showNotification).toHaveBeenCalledWith('Downloading CLIP model... 20%', 'info');
    });

    // G1 task 6 review round 1 (Minor): the CLIP-await hoist means this now runs before EVERY
    // sort, not just the first. loadClipModel() resolves {success:true} immediately when already
    // loaded, so without suppressing the toast a healthy multi-session would show "CLIP model
    // loaded" on every single sort.
    it('suppresses the "CLIP model loaded" toast when CLIP was already ready coming in', async () => {
        globalThis.window = { electronAPI: { loadClipModel: vi.fn(async () => ({ success: true })) } };
        const ctx = { enableClipFeatures: true, clipWorkerReady: true, showNotification: vi.fn() };

        await initClipModel.call(ctx);

        expect(ctx.clipWorkerReady).toBe(true);
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    it('still shows the "CLIP model loaded" toast on a genuine first load', async () => {
        globalThis.window = { electronAPI: { loadClipModel: vi.fn(async () => ({ success: true })) } };
        const ctx = { enableClipFeatures: true, clipWorkerReady: false, showNotification: vi.fn() };

        await initClipModel.call(ctx);

        expect(ctx.showNotification).toHaveBeenCalledWith('CLIP model loaded', 'success');
    });

    it('still shows the unavailable toast on failure even when CLIP was previously ready (a regression, not "still fine")', async () => {
        globalThis.window = {
            electronAPI: { loadClipModel: vi.fn(async () => ({ success: false, error: 'boom' })) },
        };
        const ctx = { enableClipFeatures: true, clipWorkerReady: true, showNotification: vi.fn() };

        await initClipModel.call(ctx);

        expect(ctx.clipWorkerReady).toBe(false);
        expect(ctx.showNotification).toHaveBeenCalledWith(
            'CLIP model unavailable — using basic features only',
            'warning'
        );
    });
});

describe('decodeJxl', () => {
    const decodeJxl = extractAsyncMethod('decodeJxl');
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = { electronAPI: { readFileBuffer: vi.fn(async () => new ArrayBuffer(8)) } };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    // Binds the real production routing (Task 1) onto the test ctx, so these tests
    // exercise actual message handling instead of a hand-mirrored stub.
    function makeJxlCtx(worker, cache = new Map()) {
        return {
            jxlFrameCache: cache,
            _jxlReqId: 0,
            _jxlPending: new Map(),
            jxlWorker: worker,
            _handleJxlWorkerMessage: extractMethod('_handleJxlWorkerMessage'),
            _rejectJxlPending: extractMethod('_rejectJxlPending'),
            ensureJxlWorker() {
                if (!this._attached) {
                    worker.addEventListener('message', (e) => this._handleJxlWorkerMessage(e.data));
                    this._attached = true;
                }
                return Promise.resolve();
            },
        };
    }

    // Mock worker that streams the new protocol for a 1-frame static image: meta -> frame -> done.
    function makeEchoWorker() {
        const listeners = {};
        const fire = (data) => (listeners.message || []).forEach((f) => f({ data }));
        return {
            addEventListener: (ev, fn) => {
                (listeners[ev] = listeners[ev] || []).push(fn);
            },
            postMessage: vi.fn((m) => {
                queueMicrotask(() => {
                    fire({ type: 'meta', id: m.id, width: 4, height: 4, animated: false, numLoops: 0, frameCount: 1 });
                    fire({ type: 'frame', id: m.id, index: 0, pngBytes: new Uint8Array([1]), duration: 0 });
                    fire({ type: 'done', id: m.id });
                });
            }),
        };
    }

    it('returns a cached entry without reading the file again', async () => {
        const cached = { frames: [], width: 1, height: 1, animated: false, numLoops: 0 };
        const ctx = {
            jxlFrameCache: new Map([['a.png.jxl', cached]]),
            ensureJxlWorker: vi.fn(),
        };
        const result = await decodeJxl.call(ctx, 'a.png.jxl');
        expect(result).toBe(cached);
        expect(globalThis.window.electronAPI.readFileBuffer).not.toHaveBeenCalled();
        expect(ctx.ensureJxlWorker).not.toHaveBeenCalled();
    });

    it('reads bytes, posts to the worker, resolves + caches decoded frames', async () => {
        const worker = makeEchoWorker();
        const ctx = makeJxlCtx(worker);
        const result = await decodeJxl.call(ctx, 'a.png.jxl');
        expect(globalThis.window.electronAPI.readFileBuffer).toHaveBeenCalledWith('a.png.jxl');
        expect(result.animated).toBe(false);
        expect(result.frameCount).toBe(1);
        expect(result.frames).toHaveLength(1);
        expect(ctx.jxlFrameCache.get('a.png.jxl')).toBe(result); // cached after decode
    });

    it('evicts the oldest entry beyond the LRU cap of 8 and keeps recently-used entries', async () => {
        const worker = makeEchoWorker();
        const jxlFrameCache = new Map();
        for (let i = 0; i < 8; i++) {
            jxlFrameCache.set(`seed-${i}.jxl`, { frames: [], width: 1, height: 1, animated: false, numLoops: 0 });
        }
        const ctx = makeJxlCtx(worker, jxlFrameCache);

        // Cache-hit on the oldest seed should move it to most-recently-used so it survives eviction.
        const survivor = await decodeJxl.call(ctx, 'seed-0.jxl');
        expect(survivor).toBe(jxlFrameCache.get('seed-0.jxl'));

        // Decode a 9th distinct path -> size stays bounded at 8, oldest-remaining seed evicted.
        await decodeJxl.call(ctx, 'new.png.jxl');
        expect(ctx.jxlFrameCache.size).toBe(8);
        // seed-1 was the oldest after seed-0 was bumped to MRU, so it is evicted.
        expect(ctx.jxlFrameCache.has('seed-1.jxl')).toBe(false);
        // seed-0 (recently used) survived; the new entry is present.
        expect(ctx.jxlFrameCache.has('seed-0.jxl')).toBe(true);
        expect(ctx.jxlFrameCache.has('new.png.jxl')).toBe(true);
    });

    it('rejects when the worker replies with an error', async () => {
        const listeners = {};
        const worker = {
            addEventListener: (ev, fn) => {
                (listeners[ev] = listeners[ev] || []).push(fn);
            },
            postMessage: vi.fn((m) => {
                queueMicrotask(() =>
                    (listeners.message || []).forEach((f) =>
                        f({ data: { type: 'error', id: m.id, message: 'bad jxl' } })
                    )
                );
            }),
        };
        const ctx = makeJxlCtx(worker);
        await expect(decodeJxl.call(ctx, 'bad.png.jxl')).rejects.toThrow('bad jxl');
    });

    it('resolves at frame 0 while later frames stream in; whenComplete delivers all frames', async () => {
        let release;
        const released = new Promise((r) => (release = r));
        const listeners = {};
        const fire = (data) => (listeners.message || []).forEach((f) => f({ data }));
        const worker = {
            addEventListener: (ev, fn) => {
                (listeners[ev] = listeners[ev] || []).push(fn);
            },
            postMessage: vi.fn((m) => {
                queueMicrotask(() => {
                    fire({ type: 'meta', id: m.id, width: 4, height: 4, animated: true, numLoops: 0, frameCount: 3 });
                    fire({ type: 'frame', id: m.id, index: 0, pngBytes: new Uint8Array([0]), duration: 100 });
                    released.then(() => {
                        fire({ type: 'frame', id: m.id, index: 1, pngBytes: new Uint8Array([1]), duration: 100 });
                        fire({ type: 'frame', id: m.id, index: 2, pngBytes: new Uint8Array([2]), duration: 100 });
                        fire({ type: 'done', id: m.id });
                    });
                });
            }),
        };
        const ctx = makeJxlCtx(worker);
        const entry = await decodeJxl.call(ctx, 'anim.gif.jxl');
        // Early resolve: only frame 0 buffered, total known from meta, not complete yet.
        expect(entry.frames).toHaveLength(1);
        expect(entry.frameCount).toBe(3);
        expect(entry.complete).toBe(false);
        expect(ctx.jxlFrameCache.get('anim.gif.jxl')).toBe(entry); // cached at frame-0 time
        release();
        await expect(entry.whenComplete).resolves.toBe(entry);
        expect(entry.frames).toHaveLength(3);
        expect(entry.complete).toBe(true);
    });

    it('mid-stream error rejects whenComplete; the frame-0 entry stays cached and usable', async () => {
        let release;
        const released = new Promise((r) => (release = r));
        const listeners = {};
        const fire = (data) => (listeners.message || []).forEach((f) => f({ data }));
        const worker = {
            addEventListener: (ev, fn) => {
                (listeners[ev] = listeners[ev] || []).push(fn);
            },
            postMessage: vi.fn((m) => {
                queueMicrotask(() => {
                    fire({ type: 'meta', id: m.id, width: 4, height: 4, animated: true, numLoops: 0, frameCount: 3 });
                    fire({ type: 'frame', id: m.id, index: 0, pngBytes: new Uint8Array([0]), duration: 100 });
                    released.then(() => fire({ type: 'error', id: m.id, message: 'truncated stream' }));
                });
            }),
        };
        const ctx = makeJxlCtx(worker);
        const entry = await decodeJxl.call(ctx, 'anim.gif.jxl');
        expect(entry.frames).toHaveLength(1);
        release();
        await expect(entry.whenComplete).rejects.toThrow('truncated stream');
        expect(entry.complete).toBe(false);
        expect(entry.frames).toHaveLength(1); // frame 0 kept — static fallback material
        expect(ctx.jxlFrameCache.get('anim.gif.jxl')).toBe(entry); // entry NOT purged
    });

    it('rejects after 15s and deletes the pending entry if frame 0 never arrives', async () => {
        vi.useFakeTimers();
        try {
            // Worker that accepts the decode message but never streams a reply.
            const silentWorker = { addEventListener: () => {}, postMessage: vi.fn() };
            const ctx = makeJxlCtx(silentWorker);
            const p = decodeJxl.call(ctx, 'hang.jxl');
            const assertion = expect(p).rejects.toThrow('JXL decode timeout');
            // Flush the pre-timer awaits (ensureJxlWorker + readFileBuffer), then trip the timeout.
            await vi.advanceTimersByTimeAsync(15000);
            await assertion;
            expect(ctx._jxlPending.size).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('_handleJxlWorkerMessage', () => {
    const handle = extractMethod('_handleJxlWorkerMessage');
    const rejectPending = extractMethod('_rejectJxlPending');

    function makePending() {
        return {
            entry: null,
            resolveFirst: vi.fn(),
            rejectFirst: vi.fn(),
            resolveComplete: null,
            rejectComplete: null,
        };
    }
    function makeCtx(pending) {
        return {
            _jxlPending: new Map([[1, pending]]),
            _rejectJxlPending: rejectPending,
        };
    }

    it('meta builds the streaming entry with whenComplete, frameCount, and empty frames', () => {
        const pending = makePending();
        const ctx = makeCtx(pending);
        handle.call(ctx, { type: 'meta', id: 1, width: 4, height: 2, animated: true, numLoops: 0, frameCount: 3 });
        expect(pending.entry).toMatchObject({
            width: 4,
            height: 2,
            animated: true,
            numLoops: 0,
            frameCount: 3,
            complete: false,
        });
        expect(pending.entry.frames).toEqual([]);
        expect(pending.entry.whenComplete).toBeInstanceOf(Promise);
        expect(typeof pending.resolveComplete).toBe('function');
        expect(typeof pending.rejectComplete).toBe('function');
        expect(pending.resolveFirst).not.toHaveBeenCalled();
    });

    it('first frame resolves decodeJxl once; later frames only accumulate', () => {
        const pending = makePending();
        const ctx = makeCtx(pending);
        handle.call(ctx, { type: 'meta', id: 1, width: 1, height: 1, animated: true, numLoops: 0, frameCount: 2 });
        handle.call(ctx, { type: 'frame', id: 1, index: 0, pngBytes: new Uint8Array([0]), duration: 100 });
        expect(pending.resolveFirst).toHaveBeenCalledTimes(1);
        expect(pending.resolveFirst).toHaveBeenCalledWith(pending.entry);
        handle.call(ctx, { type: 'frame', id: 1, index: 1, pngBytes: new Uint8Array([1]), duration: 50 });
        expect(pending.resolveFirst).toHaveBeenCalledTimes(1); // not re-resolved
        expect(pending.entry.frames).toHaveLength(2);
        expect(pending.entry.frames[1]).toEqual({ pngBytes: new Uint8Array([1]), duration: 50 });
    });

    it('done marks complete, resolves whenComplete with the entry, deletes pending', async () => {
        const pending = makePending();
        const ctx = makeCtx(pending);
        handle.call(ctx, { type: 'meta', id: 1, width: 1, height: 1, animated: true, numLoops: 0, frameCount: 1 });
        handle.call(ctx, { type: 'frame', id: 1, index: 0, pngBytes: new Uint8Array([0]), duration: 0 });
        handle.call(ctx, { type: 'done', id: 1 });
        expect(pending.entry.complete).toBe(true);
        expect(ctx._jxlPending.size).toBe(0);
        await expect(pending.entry.whenComplete).resolves.toBe(pending.entry);
    });

    it('error before any frame rejects the decodeJxl promise and deletes pending', () => {
        const pending = makePending();
        const ctx = makeCtx(pending);
        handle.call(ctx, { type: 'meta', id: 1, width: 1, height: 1, animated: true, numLoops: 0, frameCount: 3 });
        handle.call(ctx, { type: 'error', id: 1, message: 'boom' });
        expect(pending.rejectFirst).toHaveBeenCalledTimes(1);
        expect(pending.rejectFirst.mock.calls[0][0].message).toBe('boom');
        expect(ctx._jxlPending.size).toBe(0);
        return expect(pending.entry.whenComplete).rejects.toThrow('boom');
    });

    it('mid-stream error rejects whenComplete but not the already-resolved first promise', async () => {
        const pending = makePending();
        const ctx = makeCtx(pending);
        handle.call(ctx, { type: 'meta', id: 1, width: 1, height: 1, animated: true, numLoops: 0, frameCount: 3 });
        handle.call(ctx, { type: 'frame', id: 1, index: 0, pngBytes: new Uint8Array([0]), duration: 100 });
        handle.call(ctx, { type: 'error', id: 1, message: 'truncated' });
        expect(pending.rejectFirst).not.toHaveBeenCalled();
        await expect(pending.entry.whenComplete).rejects.toThrow('truncated');
        expect(pending.entry.complete).toBe(false);
        expect(pending.entry.frames).toHaveLength(1); // frame 0 kept
        expect(ctx._jxlPending.size).toBe(0);
    });

    it('done without any frames rejects the decodeJxl promise instead of hanging', () => {
        const pending = makePending();
        const ctx = makeCtx(pending);
        handle.call(ctx, { type: 'meta', id: 1, width: 1, height: 1, animated: true, numLoops: 0, frameCount: 3 });
        handle.call(ctx, { type: 'done', id: 1 });
        expect(pending.rejectFirst).toHaveBeenCalledTimes(1);
        expect(pending.rejectFirst.mock.calls[0][0].message).toBe('JXL decode finished without producing frames');
        expect(ctx._jxlPending.size).toBe(0);
        // whenComplete settles too (rejected) — guard against a forever-pending promise
        return expect(pending.entry.whenComplete).rejects.toThrow('JXL decode finished without producing frames');
    });

    it('unknown message types are ignored and leave the pending record in place', () => {
        const pending = makePending();
        const ctx = makeCtx(pending);
        handle.call(ctx, { type: 'decoded', id: 1, frames: [] }); // legacy pre-streaming type
        expect(pending.resolveFirst).not.toHaveBeenCalled();
        expect(pending.rejectFirst).not.toHaveBeenCalled();
        expect(ctx._jxlPending.size).toBe(1);
    });

    it('init-error rejects the _jxlReady init promise and nulls the resolver refs', () => {
        const rejectReady = vi.fn();
        const ctx = {
            _jxlPending: new Map(),
            _rejectJxlPending: rejectPending,
            _jxlResolveReady: vi.fn(),
            _jxlRejectReady: rejectReady,
        };
        handle.call(ctx, { type: 'init-error', message: 'wasm load failed' });
        expect(rejectReady).toHaveBeenCalledTimes(1);
        expect(rejectReady.mock.calls[0][0].message).toBe('wasm load failed');
        expect(ctx._jxlRejectReady).toBe(null);
        expect(ctx._jxlResolveReady).toBe(null);
    });
});

describe('startJxlAnimation frame-0-first', () => {
    const startJxlAnimation = extractAsyncMethod('startJxlAnimation');
    let origWindow, origDocument, origCreateImageBitmap;
    let drawCtx, canvas;

    beforeEach(() => {
        drawCtx = { clearRect: vi.fn(), drawImage: vi.fn() };
        canvas = { className: '', width: 0, height: 0, style: {}, getContext: () => drawCtx };
        origDocument = globalThis.document;
        globalThis.document = { createElement: () => canvas };
        origWindow = globalThis.window;
        globalThis.window = { electronAPI: { logError: vi.fn() } };
        origCreateImageBitmap = globalThis.createImageBitmap;
        globalThis.createImageBitmap = vi.fn(async () => ({ close: vi.fn() }));
    });
    afterEach(() => {
        globalThis.document = origDocument;
        globalThis.window = origWindow;
        globalThis.createImageBitmap = origCreateImageBitmap;
    });

    function makeCtx() {
        return {
            _jxlAnimToken: null,
            _jxlAnimTimer: null,
            currentMedia: null,
            showNotification: vi.fn(),
            computeJxlFrameSchedule: (frames) => frames.map(() => 20),
        };
    }
    const frame = (n) => ({ pngBytes: new Uint8Array([n]), duration: 100 });

    it('draws frame 0 immediately and does not start the loop while frames are still buffering', async () => {
        const ctx = makeCtx();
        const decoded = {
            frames: [frame(0)], // only frame 0 buffered so far
            width: 4,
            height: 4,
            animated: true,
            numLoops: 0,
            frameCount: 3,
            complete: false,
            whenComplete: new Promise(() => {}), // never settles
        };
        await startJxlAnimation.call(ctx, decoded);
        await vi.waitFor(() => expect(drawCtx.drawImage).toHaveBeenCalledTimes(1));
        expect(ctx.currentMedia).toBe(canvas);
        expect(ctx._jxlAnimTimer).toBeFalsy(); // loop not scheduled — still buffering
    });

    it('starts the drawNext loop once whenComplete resolves', async () => {
        const ctx = makeCtx();
        let releaseBuffer;
        const decoded = {
            frames: [frame(0)],
            width: 4,
            height: 4,
            animated: true,
            numLoops: 0,
            frameCount: 3,
            complete: false,
            whenComplete: new Promise((r) => (releaseBuffer = r)),
        };
        await startJxlAnimation.call(ctx, decoded);
        await vi.waitFor(() => expect(drawCtx.drawImage).toHaveBeenCalledTimes(1)); // frame 0
        decoded.frames.push(frame(1), frame(2));
        decoded.complete = true;
        releaseBuffer(decoded);
        // Loop's first drawNext re-draws frame 0 (visual no-op) — a second drawImage
        // call proves the loop started. Use >= 2: the 20ms frame timer may already have
        // fired again by the first waitFor poll (exact-count would flake).
        await vi.waitFor(() => expect(drawCtx.drawImage.mock.calls.length).toBeGreaterThanOrEqual(2));
        ctx._jxlAnimToken = null; // teardown: stop further scheduling
    });

    it('whenComplete rejection logs and leaves frame 0 as a static image', async () => {
        const ctx = makeCtx();
        const decoded = {
            frames: [frame(0)],
            width: 4,
            height: 4,
            animated: true,
            numLoops: 0,
            frameCount: 3,
            complete: false,
            whenComplete: Promise.reject(new Error('truncated stream')),
        };
        decoded.whenComplete.catch(() => {}); // mirror production's no-op guard
        await startJxlAnimation.call(ctx, decoded);
        await vi.waitFor(() => expect(globalThis.window.electronAPI.logError).toHaveBeenCalled());
        expect(drawCtx.drawImage).toHaveBeenCalledTimes(1); // frame 0 only, loop never ran
        expect(ctx._jxlAnimTimer).toBeFalsy();
    });

    it('does not start the loop when superseded (navigation) during buffering', async () => {
        const ctx = makeCtx();
        let releaseBuffer;
        const decoded = {
            frames: [frame(0)],
            width: 4,
            height: 4,
            animated: true,
            numLoops: 0,
            frameCount: 3,
            complete: false,
            whenComplete: new Promise((r) => (releaseBuffer = r)),
        };
        await startJxlAnimation.call(ctx, decoded);
        await vi.waitFor(() => expect(drawCtx.drawImage).toHaveBeenCalledTimes(1)); // frame 0
        ctx._jxlAnimToken = null; // stopJxlAnimation() during the buffering wait
        decoded.frames.push(frame(1), frame(2));
        decoded.complete = true;
        releaseBuffer(decoded);
        await new Promise((r) => setTimeout(r, 10)); // give a superseded loop time to (wrongly) start
        expect(drawCtx.drawImage).toHaveBeenCalledTimes(1); // no further draws
        expect(ctx._jxlAnimTimer).toBeFalsy();
    });

    it('toasts once when the entire animation is undecodable', async () => {
        const ctx = makeCtx();
        // Every frame fails to decode -> consecutiveFailures reaches frames.length -> bail.
        globalThis.createImageBitmap = vi.fn(async () => {
            throw new Error('decode fail');
        });
        const decoded = {
            frames: [frame(0), frame(1)],
            width: 4,
            height: 4,
            animated: true,
            numLoops: 0,
            frameCount: 2,
            complete: true,
        };
        // Set after construction (the literal can't self-reference `decoded`); resolved so
        // runWhenBuffered passes the buffering gate and the drawNext loop starts.
        decoded.whenComplete = Promise.resolve(decoded);
        await startJxlAnimation.call(ctx, decoded);
        await vi.waitFor(() => expect(ctx.showNotification).toHaveBeenCalledTimes(1));
        expect(ctx.showNotification.mock.calls[0][0]).toMatch(/first frame/i);
        expect(ctx.showNotification.mock.calls[0][1]).toBe('warning');
        ctx._jxlAnimToken = null; // teardown
    });
});

describe('_applyModeSwitch single-branch landing index', () => {
    const _applyModeSwitch = extractAsyncMethod('_applyModeSwitch');
    let origDocument;

    beforeEach(() => {
        origDocument = globalThis.document;
        globalThis.document = { querySelectorAll: () => [] };
    });
    afterEach(() => {
        globalThis.document = origDocument;
    });

    function makeCtx(mediaFilePaths, compareLeftFile) {
        return {
            isTournamentMode: false,
            isCompareMode: true,
            mediaFiles: mediaFilePaths.map((p) => ({ path: p })),
            compareLeftFile,
            currentIndex: 0,
            exitTournamentMode: vi.fn(),
            switchToSingleModeUI: vi.fn(),
            toggleViewMode: vi.fn(),
            enterTournamentMode: vi.fn(),
            updateCompareUndoButton: vi.fn(),
            showMedia: vi.fn(),
            _setModeHighlight: vi.fn(),
        };
    }

    it('lands on the compare-left file index', async () => {
        const files = ['/a.jpg', '/b.jpg', '/c.jpg', '/d.jpg'];
        const ctx = makeCtx(files, { path: '/c.jpg' });
        await _applyModeSwitch.call(ctx, 'single');
        expect(ctx.currentIndex).toBe(2);
        expect(ctx.showMedia).toHaveBeenCalledTimes(1);
    });

    it('falls back to 0 when compareLeftFile is null', async () => {
        const ctx = makeCtx(['/a.jpg', '/b.jpg'], null);
        await _applyModeSwitch.call(ctx, 'single');
        expect(ctx.currentIndex).toBe(0);
    });

    it('falls back to 0 when compareLeftFile is absent from mediaFiles', async () => {
        const ctx = makeCtx(['/a.jpg', '/b.jpg'], { path: '/gone.jpg' });
        await _applyModeSwitch.call(ctx, 'single');
        expect(ctx.currentIndex).toBe(0);
    });

    it('ignores a stale compareLeftFile when not in compare mode (lands on 0)', async () => {
        // Re-invoking single mode (e.g. clicking the already-active Single button, or
        // tournament→single after an earlier compare session) must not jump to a stale
        // compareLeftFile left over from a prior compare session.
        const ctx = makeCtx(['/a.jpg', '/b.jpg', '/c.jpg', '/d.jpg'], { path: '/c.jpg' });
        ctx.isCompareMode = false;
        ctx.currentIndex = 1;
        await _applyModeSwitch.call(ctx, 'single');
        expect(ctx.currentIndex).toBe(0);
        expect(ctx.switchToSingleModeUI).not.toHaveBeenCalled();
    });
});

describe('switchToSingleModeUI wrapper teardown', () => {
    const switchToSingleModeUI = extractMethod('switchToSingleModeUI');

    function makeCtx({ withWrappers }) {
        const styleStub = () => ({ display: '' });
        const classListStub = () => ({ remove: vi.fn(), add: vi.fn() });
        const ctx = {
            isCompareMode: true,
            viewModeLabel: { textContent: '' },
            controls: { style: styleStub() },
            compareControls: { style: styleStub() },
            mediaContainer: { classList: classListStub() },
            videoControls: { style: styleStub() },
            leftFileInfo: { classList: classListStub(), style: styleStub() },
            rightFileInfo: { classList: classListStub(), style: styleStub() },
            fileInfo: { style: styleStub() },
            infoToggleBtn: { style: styleStub() },
            hidePredictionBadges: vi.fn(),
            zoom: { hideAllPopovers: vi.fn() },
            fullscreen: { cleanup: vi.fn() },
            leftMediaWrapper: null,
            rightMediaWrapper: null,
        };
        if (withWrappers) {
            ctx.leftMediaWrapper = { remove: vi.fn() };
            ctx.rightMediaWrapper = { remove: vi.fn() };
        }
        return ctx;
    }

    it('removes and nulls both compare wrappers, cleaning up fullscreen', () => {
        const ctx = makeCtx({ withWrappers: true });
        const left = ctx.leftMediaWrapper;
        const right = ctx.rightMediaWrapper;

        switchToSingleModeUI.call(ctx);

        expect(ctx.fullscreen.cleanup).toHaveBeenCalledWith(left);
        expect(ctx.fullscreen.cleanup).toHaveBeenCalledWith(right);
        expect(left.remove).toHaveBeenCalledTimes(1);
        expect(right.remove).toHaveBeenCalledTimes(1);
        expect(ctx.leftMediaWrapper).toBeNull();
        expect(ctx.rightMediaWrapper).toBeNull();
        expect(ctx.zoom.hideAllPopovers).toHaveBeenCalled();
    });

    it('is a no-op for wrapper teardown when wrappers are already null', () => {
        const ctx = makeCtx({ withWrappers: false });
        expect(() => switchToSingleModeUI.call(ctx)).not.toThrow();
        expect(ctx.fullscreen.cleanup).not.toHaveBeenCalled();
        expect(ctx.leftMediaWrapper).toBeNull();
        expect(ctx.rightMediaWrapper).toBeNull();
    });
});

describe('tournament isLoading guards (Fix 2)', () => {
    const handleTournamentDraw = extractAsyncMethod('handleTournamentDraw');
    const handleTournamentPick = extractAsyncMethod('handleTournamentPick');

    function makeCtx(overrides = {}) {
        return {
            isTournamentMode: true,
            isLoading: false,
            showRatingConfirmations: false,
            signalUserActivity: vi.fn(),
            showNotification: vi.fn(),
            showTournamentPair: vi.fn(async () => {}),
            tournament: {
                engine: { getCurrentPair: () => ({ left: 'L', right: 'R' }) },
                handlePairDraw: vi.fn(async () => {}),
                handlePairResult: vi.fn(async () => {}),
            },
            ...overrides,
        };
    }

    it('handleTournamentDraw no-ops while isLoading', async () => {
        const ctx = makeCtx({ isLoading: true });
        await handleTournamentDraw.call(ctx, 'win');
        expect(ctx.tournament.handlePairDraw).not.toHaveBeenCalled();
        expect(ctx.signalUserActivity).not.toHaveBeenCalled();
        expect(ctx.showTournamentPair).not.toHaveBeenCalled(); // guard runs BEFORE any UI advance
    });

    it('handleTournamentDraw records the draw when not loading', async () => {
        const ctx = makeCtx();
        await handleTournamentDraw.call(ctx, 'win');
        expect(ctx.tournament.handlePairDraw).toHaveBeenCalledWith('L', 'R', 'win');
        expect(ctx.showTournamentPair).toHaveBeenCalledTimes(1);
    });

    it('handleTournamentDraw still advances (showTournamentPair) when the record call throws, with NO false success toast', async () => {
        // The central guarantee of the try/catch: a stale-pair throw is logged, not
        // left unhandled, and the UI still advances. (BACKLOG PR #41 root cause.)
        // PR #48 review: the success toast must NOT fire on a thrown record — that
        // would be a false confirmation. showRatingConfirmations is on here to prove
        // the toast is suppressed precisely when the draw failed.
        const ctx = makeCtx({ showRatingConfirmations: true });
        ctx.tournament.handlePairDraw = vi.fn(async () => {
            throw new Error('No active pair to record');
        });
        const origWindow = globalThis.window;
        globalThis.window = { electronAPI: { logError: vi.fn() } };
        try {
            await handleTournamentDraw.call(ctx, 'win');
            expect(globalThis.window.electronAPI.logError).toHaveBeenCalledWith(
                expect.stringContaining('Tournament draw failed')
            );
            expect(ctx.showNotification).not.toHaveBeenCalled(); // no false "recorded" toast
            expect(ctx.showTournamentPair).toHaveBeenCalledTimes(1);
        } finally {
            globalThis.window = origWindow;
        }
    });

    it('handleTournamentPick no-ops while isLoading', async () => {
        const ctx = makeCtx({ isLoading: true });
        await handleTournamentPick.call(ctx, 'L', 'R');
        expect(ctx.tournament.handlePairResult).not.toHaveBeenCalled();
        expect(ctx.showTournamentPair).not.toHaveBeenCalled();
    });

    // NOTE: the four re-entrancy cases that stood here were reverted with Task 4 on 2026-08-31, because
    // _buildTournamentSide re-entered the render from a DOM error callback outside every handler. G3
    // (2026-10-07) made the render single-flight (showTournamentPair is its owner), which removes that
    // re-entry; the handler guard itself is still BACKLOG [2026-08-31] item 2. isLoading remains the
    // only (advisory) guard; the cases above pin what it does and does not do.
});

describe('loadFolder cache reset (Fix 1)', () => {
    it('clears clipCache alongside the other per-folder caches', () => {
        // Slice the loadFolder reset block. Anchor the start INSIDE loadFolder — a
        // folder-watch callback earlier in the file also calls perceptualHashes.clear(),
        // and a bare indexOf would match that first and slice an ~820-line window.
        // End anchor is loadBulkRatedFile() (unique in the file, immediately after the reset
        // block) rather than cancelBackgroundExtraction() — that call was hoisted to run
        // BEFORE the empty/non-empty branch split (see 'loadFolder empty-folder teardown'
        // below), so it now sits before this block, not after. Anchoring on it here would
        // silently forward-match a distant, unrelated cancelBackgroundExtraction() call site
        // instead and slice thousands of lines — still "containing" every string below, but
        // no longer proving anything about this specific block.
        const start = source.indexOf('this.perceptualHashes.clear();', source.indexOf('async loadFolder('));
        const end = source.indexOf('await this.loadBulkRatedFile(result.statFailed);', start);
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const block = source.slice(start, end);
        for (const cache of [
            'this.perceptualHashes.clear();',
            'this.featureCache.clear();',
            'this.featureMetadata.clear();',
            'this.predictionScores.clear();',
            'this.clipCache.clear();',
        ]) {
            expect(block).toContain(cache);
        }
    });
});

describe('loadFolder empty-folder teardown (Fix B follow-up)', () => {
    const loadFolder = extractAsyncMethod('loadFolder');
    // _abortInFlightPredictionSort is a plain sync method with no DOM/electronAPI deps of its
    // own — wrap the REAL implementation in a vi.fn() spy so the test proves both that
    // loadFolder's empty-folder branch calls it AND that its real side effects (controller
    // aborted, pending promise rejected, fields nulled) actually happen, not just that some
    // stand-in was invoked.
    const abortInFlightPredictionSortImpl = extractMethod('_abortInFlightPredictionSort');
    let origWindow;

    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = {
            electronAPI: {
                loadFolder: vi.fn(async () => ({ success: true, files: [] })),
                path: { basename: (p) => p.split(/[\\/]/).pop() },
            },
        };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    function makeCtx() {
        const ctx = {
            _closeTournamentPrompts: vi.fn(),
            isTournamentMode: false,
            tournament: {
                engine: 'stale-engine',
                releaseEngine() {
                    this.engine = null;
                },
            },
            _onOrderChanged: vi.fn(),
            mediaFiles: [{ name: 'stale.png', path: '/old/stale.png' }],
            baseFolderPath: '/old',
            currentFolderPath: 'old',
            currentIndex: 3,
            moveHistory: [{ some: 'entry' }],
            sortRunId: 5,
            sortAbortController: new AbortController(),
            _mlSortResolve: () => {},
            _mlSortReject: vi.fn(),
            featureCache: new Map([['/old/stale.png', new Float32Array(64)]]),
            clipCache: new Map([['/old/stale.png', new Float32Array(512)]]),
            featureMetadata: new Map([['/old/stale.png', { size: 1, mtime: 1 }]]),
            showLoadingSpinner: vi.fn(),
            hideLoadingSpinner: vi.fn(),
            showDropZone: vi.fn(),
            folderNeedsRegrant: new Set(),
            folderUnreachable: new Set(),
            showError: vi.fn(),
            exitTournamentMode: vi.fn(),
            cancelBackgroundExtraction: vi.fn(),
            _invalidateSimilarityRun: vi.fn(),
            _abortInFlightPredictionSort: vi.fn(abortInFlightPredictionSortImpl),
            _refuseIfFileOpInFlight: extractMethod('_refuseIfFileOpInFlight'),
            _folderLoadInFlight: false,
            _refuseIfFolderLoadInFlight: extractMethod('_refuseIfFolderLoadInFlight'),
            _updateRecentFoldersButton: vi.fn(),
        };
        ctx.featureCacheStore = stubFeatureCacheStore(ctx);
        ctx.moduleHost = stubModuleHost();
        return ctx;
    }

    // Deep review #13: a startup grant reply computed before this folder was opened could land later
    // and re-mark a saved folder this load's grant now covers. A load now re-checks whenever a
    // folder is saved, marks or no marks, and invalidates any reply still in flight.
    it('re-checks the saved folders after a load even when nothing is marked', async () => {
        const ctx = makeCtx();
        ctx.customLikeFolder = '/new/empty-folder/liked';
        ctx._grantRefreshGen = 0;
        ctx.refreshFolderGrants = vi.fn(async () => {});
        await loadFolder.call(ctx, '/new/empty-folder');
        expect(ctx.refreshFolderGrants).toHaveBeenCalledTimes(1);
        expect(ctx._grantRefreshGen).toBe(1);
    });

    // R-F8: the once-per-visit bulk-ratings warning re-arms on every folder load, an empty folder included.
    it('a folder load re-arms the bulk-ratings save warning', async () => {
        const ctx = makeCtx();
        const previous = { warned: true };
        ctx._bulkRatedSaveWarning = previous;
        await loadFolder.call(ctx, '/new/empty-folder');
        // A new one, so a save still in flight from the old visit keeps (and spends) the old one (PR #87 review #8).
        expect(ctx._bulkRatedSaveWarning).toEqual({ warned: false });
        expect(previous.warned).toBe(true);
    });

    it('asks nothing after a load when no folder is saved', async () => {
        const ctx = makeCtx();
        ctx.customLikeFolder = '';
        ctx.customDislikeFolder = '';
        ctx.customSpecialFolder = '';
        ctx._grantRefreshGen = 0;
        ctx.refreshFolderGrants = vi.fn(async () => {});
        await loadFolder.call(ctx, '/new/empty-folder');
        expect(ctx.refreshFolderGrants).not.toHaveBeenCalled();
    });

    it('tears down an in-flight sort even when the new folder is empty', async () => {
        const ctx = makeCtx();
        const rejectSpy = ctx._mlSortReject; // capture before _abortInFlightPredictionSort nulls ctx._mlSortReject
        const mapSizes = () => [ctx.featureCache.size, ctx.clipCache.size, ctx.featureMetadata.size];
        let endSizes;
        let beginSizes;
        ctx.featureCacheStore.endVisit.mockImplementation(() => {
            endSizes = mapSizes();
            return null;
        });
        ctx.featureCacheStore.beginVisit.mockImplementation(() => {
            beginSizes = mapSizes();
        });
        await loadFolder.call(ctx, '/new/empty-folder');

        // The cleanup trio must fire on the empty-folder early-return path, not just the
        // non-empty path — this is the gap Fix B originally missed.
        expect(ctx.cancelBackgroundExtraction).toHaveBeenCalledTimes(1);
        expect(ctx._abortInFlightPredictionSort).toHaveBeenCalledTimes(1);
        // Changed on purpose (spec my call 7): the old visit ends while its maps still hold its entries (its
        // flush freezes them), the maps are then cleared, and a visit to the empty folder begins (T5).
        expect(ctx.featureCacheStore.endVisit).toHaveBeenCalledTimes(1);
        expect(endSizes).toEqual([1, 1, 1]);
        expect(ctx.featureCacheStore.beginVisit).toHaveBeenCalledWith('/new/empty-folder');
        expect(beginSizes).toEqual([0, 0, 0]);

        // Real _abortInFlightPredictionSort side effects (not just "was called"): the pending
        // runMlSort promise is actually settled, so isPredictionSorting won't be stuck true and
        // wedge both sort paths via the shared sortAbortController mutual-exclusion guard.
        expect(ctx.sortRunId).toBe(6);
        expect(ctx.sortAbortController.signal.aborted).toBe(true);
        expect(rejectSpy).toHaveBeenCalledTimes(1);
        expect(rejectSpy.mock.calls[0][0]).toBeInstanceOf(Error);
        expect(rejectSpy.mock.calls[0][0].message).toBe('folder changed');
        expect(ctx._mlSortResolve).toBeNull();
        expect(ctx._mlSortReject).toBeNull();

        // Sanity check we actually took the empty-folder branch.
        expect(ctx.mediaFiles).toEqual([]);
        expect(ctx.showError).toHaveBeenCalledWith('No media files found in the selected folder');
    });
});

describe('<2-files fallback exits tournament mode (Fix 3)', () => {
    const retryCompareAfterRemoval = extractAsyncMethod('_retryCompareAfterRemoval');
    const showCompareMedia = extractAsyncMethod('showCompareMedia');

    function baseCtx(overrides = {}) {
        return {
            isTournamentMode: true,
            mediaFiles: [{ path: '/a.png' }], // length 1 -> triggers the <2 branch
            moveHistory: [],
            leftMedia: null,
            rightMedia: null,
            currentIndex: 0,
            exitTournamentMode: vi.fn(),
            switchToSingleModeUI: vi.fn(),
            showNotification: vi.fn(),
            showMedia: vi.fn(async () => {}),
            showEmptyStateWithUndo: vi.fn(),
            showDropZone: vi.fn(),
            cleanupCompareMedia: vi.fn(async () => {}),
            ...overrides,
        };
    }

    it('_retryCompareAfterRemoval exits tournament before switching to single', async () => {
        const ctx = baseCtx();
        await retryCompareAfterRemoval.call(ctx, 0);
        expect(ctx.exitTournamentMode).toHaveBeenCalledTimes(1);
        expect(ctx.switchToSingleModeUI).toHaveBeenCalledTimes(1);
        // Order matters: tournament state must be torn down before the UI switches.
        expect(ctx.exitTournamentMode.mock.invocationCallOrder[0]).toBeLessThan(
            ctx.switchToSingleModeUI.mock.invocationCallOrder[0]
        );
    });

    it('showCompareMedia <2 branch exits tournament before switching to single', async () => {
        const ctx = baseCtx();
        await showCompareMedia.call(ctx, 0);
        expect(ctx.exitTournamentMode).toHaveBeenCalledTimes(1);
        expect(ctx.switchToSingleModeUI).toHaveBeenCalledTimes(1);
        expect(ctx.exitTournamentMode.mock.invocationCallOrder[0]).toBeLessThan(
            ctx.switchToSingleModeUI.mock.invocationCallOrder[0]
        );
    });

    it('does not call exitTournamentMode when not in tournament mode', async () => {
        const ctx = baseCtx({ isTournamentMode: false });
        await retryCompareAfterRemoval.call(ctx, 0);
        expect(ctx.exitTournamentMode).not.toHaveBeenCalled();
        expect(ctx.switchToSingleModeUI).toHaveBeenCalledTimes(1);
    });
});

describe('CLIP unload timer callback (Fix 5)', () => {
    const handleClipUnloadTimer = extractAsyncMethod('_handleClipUnloadTimer');
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    function makeCtx(overrides = {}) {
        return {
            enableClipFeatures: true,
            clipWorkerReady: true,
            clipUnloadTimer: 123,
            ...overrides,
        };
    }

    it('resets clipWorkerReady on a successful unload', async () => {
        globalThis.window = {
            electronAPI: { unloadClipModel: vi.fn(async () => ({ success: true })), logError: vi.fn() },
        };
        const ctx = makeCtx();
        await handleClipUnloadTimer.call(ctx);
        expect(globalThis.window.electronAPI.unloadClipModel).toHaveBeenCalledTimes(1);
        expect(ctx.clipWorkerReady).toBe(false);
        expect(ctx.clipUnloadTimer).toBe(null);
    });

    it('keeps clipWorkerReady true when the IPC reports loading', async () => {
        globalThis.window = {
            electronAPI: {
                unloadClipModel: vi.fn(async () => ({ success: false, reason: 'loading' })),
                logError: vi.fn(),
            },
        };
        const ctx = makeCtx();
        await handleClipUnloadTimer.call(ctx);
        expect(ctx.clipWorkerReady).toBe(true);
    });

    it('skips the unload when CLIP was disabled during the grace window', async () => {
        globalThis.window = { electronAPI: { unloadClipModel: vi.fn(), logError: vi.fn() } };
        const ctx = makeCtx({ enableClipFeatures: false });
        await handleClipUnloadTimer.call(ctx);
        expect(globalThis.window.electronAPI.unloadClipModel).not.toHaveBeenCalled();
        expect(ctx.clipUnloadTimer).toBe(null);
    });

    it('logs and does not throw when the unload IPC rejects', async () => {
        globalThis.window = {
            electronAPI: {
                unloadClipModel: vi.fn(async () => {
                    throw new Error('ipc boom');
                }),
                logError: vi.fn(),
            },
        };
        const ctx = makeCtx();
        await handleClipUnloadTimer.call(ctx);
        expect(globalThis.window.electronAPI.logError).toHaveBeenCalled();
        expect(ctx.clipWorkerReady).toBe(true); // not reset on failure
    });
});

describe('computeSortProgressView', () => {
    it('determinate: phase, clamped percent, comma-grouped counts', () => {
        const v = computeSortProgressView({ phase: 'Building graph', current: 12400, total: 24000 });
        expect(v).toEqual({
            phase: 'Building graph',
            determinate: true,
            percent: 52,
            countsText: '12,400 / 24,000',
        });
    });

    it('indeterminate when total is missing or zero', () => {
        const a = computeSortProgressView({ phase: 'Loading…', current: null, total: null });
        expect(a.determinate).toBe(false);
        expect(a.percent).toBeNull();
        expect(a.countsText).toBe('');
        const b = computeSortProgressView({ phase: 'Loading…', current: 0, total: 0 });
        expect(b.determinate).toBe(false);
    });

    it('clamps percent to 100 when current exceeds total', () => {
        expect(computeSortProgressView({ phase: 'x', current: 30, total: 24 }).percent).toBe(100);
    });
});

describe('getMediaIndex (cached path→index map)', () => {
    function ctx(paths) {
        return {
            mediaFiles: paths.map((p) => ({ path: p })),
            _mediaPathIndex: null,
            _mediaPathIndexSource: null,
        };
    }

    it('returns the index of a present path and -1 for an absent one', () => {
        const c = ctx(['a.jpg', 'b.jpg', 'c.jpg']);
        expect(getMediaIndex.call(c, 'b.jpg')).toBe(1);
        expect(getMediaIndex.call(c, 'missing.jpg')).toBe(-1);
    });

    it('rebuilds when mediaFiles is reassigned (reference change)', () => {
        const c = ctx(['a.jpg', 'b.jpg']);
        expect(getMediaIndex.call(c, 'a.jpg')).toBe(0);
        c.mediaFiles = [{ path: 'x.jpg' }, { path: 'a.jpg' }]; // new array (e.g. after a sort)
        expect(getMediaIndex.call(c, 'a.jpg')).toBe(1);
    });

    it('rebuilds when the array length changes (in-place splice)', () => {
        const c = ctx(['a.jpg', 'b.jpg', 'c.jpg']);
        expect(getMediaIndex.call(c, 'c.jpg')).toBe(2);
        c.mediaFiles.splice(0, 1); // remove a.jpg in place — same array reference
        expect(getMediaIndex.call(c, 'c.jpg')).toBe(1);
    });
});

describe('clipVectorsNeedExtraction', () => {
    const clipVectorsNeedExtraction = extractMethod('clipVectorsNeedExtraction');

    it('returns false when CLIP is disabled (even with uncached files)', () => {
        const ctx = {
            enableClipFeatures: false,
            mediaFiles: [{ path: 'a' }, { path: 'b' }],
            clipCache: new Map(),
        };
        expect(clipVectorsNeedExtraction.call(ctx)).toBe(false);
    });

    it('returns true when CLIP enabled and clipCache is empty', () => {
        const ctx = {
            enableClipFeatures: true,
            mediaFiles: [{ path: 'a' }, { path: 'b' }],
            clipCache: new Map(),
        };
        expect(clipVectorsNeedExtraction.call(ctx)).toBe(true);
    });

    it('returns true when at least one current file lacks a clip vector', () => {
        const ctx = {
            enableClipFeatures: true,
            mediaFiles: [{ path: 'a' }, { path: 'b' }],
            clipCache: new Map([['a', new Float32Array(512)]]),
        };
        expect(clipVectorsNeedExtraction.call(ctx)).toBe(true);
    });

    it('returns false when every current file already has a clip vector in memory', () => {
        const ctx = {
            enableClipFeatures: true,
            mediaFiles: [{ path: 'a' }, { path: 'b' }],
            clipCache: new Map([
                ['a', new Float32Array(512)],
                ['b', new Float32Array(512)],
            ]),
        };
        expect(clipVectorsNeedExtraction.call(ctx)).toBe(false);
    });

    it('returns false for an empty folder (nothing to extract)', () => {
        const ctx = { enableClipFeatures: true, mediaFiles: [], clipCache: new Map() };
        expect(clipVectorsNeedExtraction.call(ctx)).toBe(false);
    });
});

describe('lazy extraction wiring (Group P3)', () => {
    it('loadFolder no longer kicks off background extraction on folder open', () => {
        expect(methodSource('loadFolder')).not.toContain('kickoffBackgroundExtractionIfEnabled');
    });

    it('CLIP enable-toggle handler no longer kicks off extraction', () => {
        // The only kickoff call inside setupEventListeners was the toggle-on branch (Group C);
        // under lazy semantics toggling CLIP on just enables the capability. Extract only the
        // handler body so the assertion does not depend on the whole 500-line method.
        const anchor = "clipToggle.addEventListener('change'";
        const start = source.indexOf(anchor);
        expect(start).toBeGreaterThan(-1);
        const open = source.indexOf('{', start);
        let depth = 0;
        let end = -1;
        for (let i = open; i < source.length; i++) {
            if (source[i] === '{') depth++;
            else if (source[i] === '}') {
                depth--;
                if (depth === 0) {
                    end = i;
                    break;
                }
            }
        }
        const handlerBody = source.slice(open, end);
        expect(handlerBody).not.toContain('kickoffBackgroundExtractionIfEnabled');
    });
});

describe('methodSource — literal-brace guard', () => {
    // Wrap body lines into a minimal 4-space-indented class method so the
    // class-method regex (`^\s{4}(?:async\s+)?name\(`) matches, then feed it
    // through methodSource via the `src` override — no media-viewer.js edit needed.
    const wrap = (bodyLines) =>
        ['class X {', '    sample() {', ...bodyLines.map((l) => '        ' + l), '    }', '}'].join('\n');

    it('extracts the real loadFolder body without throwing (guard passes on live code)', () => {
        expect(() => methodSource('loadFolder')).not.toThrow();
        expect(methodSource('loadFolder')).not.toContain('kickoffBackgroundExtractionIfEnabled');
    });

    it('does not throw on a balanced template interpolation (`${x}` nets to zero)', () => {
        const src = wrap(['const s = `value ${x} end`;', 'return s;']);
        expect(() => methodSource('sample', src)).not.toThrow();
    });

    it('does not throw on a balanced brace pair inside a string ("{}" nets to zero)', () => {
        const src = wrap(['const s = "{}";', 'return s;']);
        expect(() => methodSource('sample', src)).not.toThrow();
    });

    it('throws on an unbalanced open brace inside a string ("{")', () => {
        const src = wrap(['const s = "oops {";', 'return s;']);
        expect(() => methodSource('sample', src)).toThrow('unbalanced brace inside a string/template literal');
    });

    it('throws on an unbalanced close brace in template text (`}`)', () => {
        const src = wrap(['const s = `oops }`;', 'return s;']);
        // The naive extractor stops at the `}` inside the template, truncating the body
        // mid-template → the guard throws the "unterminated" (not the "unbalanced-span") path.
        expect(() => methodSource('sample', src)).toThrow('body ends inside an unterminated string/template literal');
    });

    it('does not throw on an apostrophe inside a line comment (the loadFolder failure mode)', () => {
        // Without comment-skipping, the apostrophe in `folder's` would open a phantom
        // single-quote span that swallows code and false-throws. Comment is skipped now.
        const src = wrap(["// refresh the folder's view", 'const s = `${x}`;', 'return s;']);
        expect(() => methodSource('sample', src)).not.toThrow();
    });

    it('does not throw on a block comment (contents skipped like line comments)', () => {
        const src = wrap(["/* reset the folder's state */", 'const s = `${x}`;', 'return s;']);
        expect(() => methodSource('sample', src)).not.toThrow();
    });

    it('ACCEPTED RESIDUAL: an unbalanced brace inside a comment is not detected', () => {
        // By the approved design the guard skips comment CONTENTS, so a lone brace in a
        // comment is invisible to it even though methodSource's naive outer counter
        // miscounts it. Documented, not fixed — a comment brace is among the guard's
        // accepted residuals (see its doc-comment above). This pins current behavior so a
        // future fix (or regression) is visible.
        const src = wrap(['// legacy config { was removed', 'const x = 1;', 'return x;']);
        expect(() => methodSource('sample', src)).not.toThrow();
    });
});

describe('showTournamentLeavePrompt continuation', () => {
    const showTournamentLeavePrompt = extractMethod('showTournamentLeavePrompt');

    const makeEl = () => ({
        textContent: '',
        innerHTML: '',
        style: {},
        onclick: null,
        append: () => {},
        replaceChildren: () => {},
    });
    let elements;

    beforeEach(() => {
        elements = {
            tournamentResumeModal: makeEl(),
            tournamentResumeTitle: makeEl(),
            tournamentResumeBody: makeEl(),
            tournamentResumeAccept: makeEl(),
            tournamentResumeDiscard: makeEl(),
            tournamentResumeCancel: makeEl(),
        };
        globalThis.document = { getElementById: (id) => elements[id], createElement: () => makeEl() };
    });
    afterEach(() => {
        delete globalThis.document;
    });

    const makeCtx = () => ({
        tournament: {
            engine: { getProgress: () => ({ gamesPlayed: 1, gamesTotal: 3 }) },
            flush: vi.fn().mockResolvedValue(undefined),
            handleDiscard: vi.fn().mockResolvedValue(undefined),
        },
    });

    it('runs the continuation after Save & leave (flush + engine nulled)', async () => {
        const ctx = makeCtx();
        const onAfterLeave = vi.fn().mockResolvedValue(undefined);
        showTournamentLeavePrompt.call(ctx, onAfterLeave);
        await elements.tournamentResumeAccept.onclick();
        expect(ctx.tournament.flush).toHaveBeenCalledTimes(1);
        expect(ctx.tournament.engine).toBeNull();
        expect(onAfterLeave).toHaveBeenCalledTimes(1);
    });

    it('runs the continuation after Discard', async () => {
        const ctx = makeCtx();
        const onAfterLeave = vi.fn().mockResolvedValue(undefined);
        showTournamentLeavePrompt.call(ctx, onAfterLeave);
        await elements.tournamentResumeDiscard.onclick();
        expect(ctx.tournament.handleDiscard).toHaveBeenCalledTimes(1);
        expect(onAfterLeave).toHaveBeenCalledTimes(1);
    });

    it('does NOT run the continuation on Cancel and hides the modal', () => {
        const ctx = makeCtx();
        const onAfterLeave = vi.fn();
        showTournamentLeavePrompt.call(ctx, onAfterLeave);
        elements.tournamentResumeCancel.onclick();
        expect(onAfterLeave).not.toHaveBeenCalled();
        expect(elements.tournamentResumeModal.style.display).toBe('none');
    });

    it('still runs the continuation + hides the modal if Discard rejects (fail-safe)', async () => {
        const ctx = makeCtx();
        ctx.tournament.handleDiscard = vi.fn().mockRejectedValue(new Error('disk fail'));
        const logError = vi.fn();
        globalThis.window = { electronAPI: { logError } };
        const onAfterLeave = vi.fn().mockResolvedValue(undefined);
        try {
            showTournamentLeavePrompt.call(ctx, onAfterLeave);
            await elements.tournamentResumeDiscard.onclick();
            expect(ctx.tournament.handleDiscard).toHaveBeenCalledTimes(1);
            expect(logError).toHaveBeenCalled();
            expect(onAfterLeave).toHaveBeenCalledTimes(1);
            expect(elements.tournamentResumeModal.style.display).toBe('none');
        } finally {
            delete globalThis.window;
        }
    });
});

// .tournament_state.json travels inside the media folder, so every value read from it is
// untrusted. These modal bodies used to be assigned via innerHTML, which parsed whatever markup a
// saved value held. The stand-in throws on any innerHTML write, so a regression back to HTML parsing
// fails here instead of passing silently. The probe is inert markup: the test only needs to see
// whether it would have been parsed.
describe('tournament modals render persisted state as text, not HTML', () => {
    const showTournamentContinuePrompt = extractMethod('showTournamentContinuePrompt');
    const showTournamentLeavePrompt = extractMethod('showTournamentLeavePrompt');
    const showTournamentSummaryModal = extractMethod('showTournamentSummaryModal');
    const PAYLOAD = '<b data-probe="1">7</b>';

    function makeNode() {
        const node = {
            textContent: '',
            className: '',
            style: {},
            onclick: null,
            disabled: false,
            children: [],
            classList: { contains: () => false }, // as on a real element (the leave prompt checks F1's overlay)
            append(...kids) {
                this.children.push(...kids);
            },
            replaceChildren(...kids) {
                this.children = kids;
            },
        };
        Object.defineProperty(node, 'innerHTML', {
            get: () => '',
            set: () => {
                throw new Error('innerHTML assigned');
            },
        });
        return node;
    }
    // Text of a node and all its descendants, in order: what the user reads.
    const renderedText = (node) => node.textContent + node.children.map(renderedText).join('');

    let elements;
    beforeEach(() => {
        elements = {};
        globalThis.document = {
            getElementById: (id) => {
                if (!elements[id]) elements[id] = makeNode();
                return elements[id];
            },
            createElement: () => makeNode(),
        };
    });
    afterEach(() => {
        delete globalThis.document;
    });

    it('resume prompt shows a planted gamesPlayed as literal text', () => {
        const ctx = { tournament: { validateStateFile: () => ({ valid: true, removed: [], added: [] }) } };
        const state = {
            version: 2,
            strategy: 'swiss',
            files: ['a', 'b'],
            createdAt: Date.now(),
            gamesPlayed: PAYLOAD,
        };
        showTournamentContinuePrompt.call(ctx, state, ['a', 'b']);
        expect(renderedText(elements.tournamentResumeBody)).toContain(`${PAYLOAD}/3 games`);
    });

    it('leave prompt shows the resumed gamesPlayed as literal text', () => {
        const ctx = { tournament: { engine: { getProgress: () => ({ gamesPlayed: PAYLOAD, gamesTotal: 3 }) } } };
        showTournamentLeavePrompt.call(ctx, vi.fn());
        expect(renderedText(elements.tournamentResumeBody)).toContain(`${PAYLOAD}/3 games`);
    });

    it('summary shows a planted rounds value as literal text', () => {
        const ctx = {
            baseFolderPath: '/media',
            tournament: {
                engine: {
                    getTierBreakdown: () => ({}),
                    strategy: { options: { rounds: PAYLOAD } },
                    peekUndoKind: () => null,
                },
            },
        };
        showTournamentSummaryModal.call(ctx);
        expect(renderedText(elements.tournamentSummaryBody)).toContain(`_Tier-{0..${PAYLOAD}}/ inside /media`);
    });

    it('summary still renders one tier row per tier, highest first, with proportional bars', () => {
        const ctx = {
            baseFolderPath: '/media',
            tournament: {
                engine: {
                    getTierBreakdown: () => ({ 0: 2, 1: 1 }),
                    strategy: { options: { rounds: 1 } },
                    peekUndoKind: () => null,
                },
            },
        };
        showTournamentSummaryModal.call(ctx);
        const [top, bottom, destination] = elements.tournamentSummaryBody.children;
        expect(top.className).toBe('tier-row');
        expect(top.children[0].textContent).toBe('Tier-1');
        expect(top.children[1].className).toBe('tier-bar');
        expect(top.children[1].children[0].className).toBe('tier-bar-fill');
        expect(top.children[1].children[0].style.width).toBe('50%');
        expect(top.children[2].textContent).toBe('1 files');
        expect(bottom.children[0].textContent).toBe('Tier-0');
        expect(bottom.children[1].children[0].style.width).toBe('100%');
        expect(bottom.children[2].textContent).toBe('2 files');
        expect(destination.textContent).toBe('→ Files will move into _Tier-{0..1}/ inside /media');
    });
});

describe('handleAppCloseRequest', () => {
    const handleAppCloseRequest = extractMethod('handleAppCloseRequest');
    let allowAppClose, logError;

    // The renderer's way to close, once it decides to (its own tests: rating-data-safety-glue.test.js).
    const closing = (ctx) => Object.assign(ctx, { _saveThenAllowClose: vi.fn() });

    beforeEach(() => {
        allowAppClose = vi.fn();
        logError = vi.fn();
        globalThis.window = { electronAPI: { allowAppClose, logError } };
        // Re-entrancy guard reads the leave/resume modal's display state; default it absent
        // (no open modal) so pre-existing tests exercise the non-guarded path unchanged.
        globalThis.document = { getElementById: () => null };
    });
    afterEach(() => {
        delete globalThis.window;
        delete globalThis.document;
    });

    it('goes straight to the save-then-close when not in tournament mode', () => {
        const ctx = closing({ isTournamentMode: false, tournament: {}, showTournamentLeavePrompt: vi.fn() });
        handleAppCloseRequest.call(ctx);
        expect(ctx._saveThenAllowClose).toHaveBeenCalledTimes(1);
        expect(ctx.showTournamentLeavePrompt).not.toHaveBeenCalled();
    });

    it('goes straight to the save-then-close when the tournament is complete', () => {
        const ctx = closing({
            isTournamentMode: true,
            tournament: { engine: { isComplete: () => true } },
            showTournamentLeavePrompt: vi.fn(),
        });
        handleAppCloseRequest.call(ctx);
        expect(ctx._saveThenAllowClose).toHaveBeenCalledTimes(1);
        expect(ctx.showTournamentLeavePrompt).not.toHaveBeenCalled();
    });

    it('shows the leave prompt for an incomplete tournament; its continuation saves, then closes', () => {
        const ctx = closing({
            isTournamentMode: true,
            tournament: { engine: { isComplete: () => false } },
            showTournamentLeavePrompt: vi.fn(),
        });
        handleAppCloseRequest.call(ctx);
        expect(ctx.showTournamentLeavePrompt).toHaveBeenCalledTimes(1);
        expect(ctx._saveThenAllowClose).not.toHaveBeenCalled();
        expect(allowAppClose).not.toHaveBeenCalled();
        const continuation = ctx.showTournamentLeavePrompt.mock.calls[0][0];
        continuation();
        expect(ctx._saveThenAllowClose).toHaveBeenCalledTimes(1);
    });

    it('re-entrancy guard: no-ops when the LEAVE prompt is already open', () => {
        globalThis.document = {
            getElementById: (id) => {
                if (id === 'tournamentResumeModal') return { style: { display: 'flex' } };
                if (id === 'tournamentResumeTitle') return { textContent: 'Leave tournament?' };
                return null;
            },
        };
        const ctx = {
            isTournamentMode: true,
            tournament: { engine: { isComplete: () => false } },
            showTournamentLeavePrompt: vi.fn(),
        };
        handleAppCloseRequest.call(ctx);
        expect(ctx.showTournamentLeavePrompt).not.toHaveBeenCalled();
        expect(allowAppClose).not.toHaveBeenCalled();
    });

    it('does NOT guard when the RESUME prompt is open — window stays closable (allows close)', () => {
        // The 'Resume tournament?' prompt reuses the SAME modal but shows while isTournamentMode
        // is still false (before entering); clicking X during it must fall through to the
        // save-then-close, not be swallowed by the leave-prompt re-entrancy guard.
        globalThis.document = {
            getElementById: (id) => {
                if (id === 'tournamentResumeModal') return { style: { display: 'flex' } };
                if (id === 'tournamentResumeTitle') return { textContent: 'Resume tournament?' };
                return null;
            },
        };
        const ctx = closing({ isTournamentMode: false, tournament: {}, showTournamentLeavePrompt: vi.fn() });
        handleAppCloseRequest.call(ctx);
        expect(ctx._saveThenAllowClose).toHaveBeenCalledTimes(1);
    });

    it('a second close once the note has shown closes at once, ahead of everything else', () => {
        // The leave prompt being "open" would swallow it: the way out must not depend on that check.
        globalThis.document = {
            getElementById: (id) => {
                if (id === 'tournamentResumeModal') return { style: { display: 'flex' } };
                if (id === 'tournamentResumeTitle') return { textContent: 'Leave tournament?' };
                return null;
            },
        };
        const ctx = closing({
            _closeSaveInFlight: true,
            _closeSaveNoteShown: true,
            isTournamentMode: false,
            tournament: {},
            showTournamentLeavePrompt: vi.fn(),
        });
        handleAppCloseRequest.call(ctx);
        expect(allowAppClose).toHaveBeenCalledTimes(1);
        expect(ctx._saveThenAllowClose).not.toHaveBeenCalled();
    });

    // PR #95 review 9: the prompt's own write ran outside the cap, with every further close swallowed.
    it('a close after a choice in the leave prompt is let through', () => {
        globalThis.document = {
            getElementById: (id) => {
                if (id === 'tournamentResumeModal') return { style: { display: 'flex' } };
                if (id === 'tournamentResumeTitle') return { textContent: 'Leave tournament?' };
                return null;
            },
        };
        const ctx = closing({
            _leaveChoiceMade: true,
            isTournamentMode: true,
            tournament: { engine: { isComplete: () => false } },
            showTournamentLeavePrompt: vi.fn(),
        });
        handleAppCloseRequest.call(ctx);
        // Round 2, issue 3: through the quit's saves, with their cap and note, not straight out.
        expect(ctx._saveThenAllowClose).toHaveBeenCalledTimes(1);
        expect(allowAppClose).not.toHaveBeenCalled();
        expect(ctx.showTournamentLeavePrompt).not.toHaveBeenCalled();
    });

    // PR #95 review 10: nothing has invited a second close until the note shows, and it would drop a queued save.
    it('a second close before the note has shown is ignored', () => {
        const ctx = closing({
            _closeSaveInFlight: true,
            _closeSaveNoteShown: false,
            isTournamentMode: false,
            tournament: {},
            showTournamentLeavePrompt: vi.fn(),
        });
        handleAppCloseRequest.call(ctx);
        expect(allowAppClose).not.toHaveBeenCalled();
        expect(ctx._saveThenAllowClose).not.toHaveBeenCalled();
    });

    it('still allows close if the handler throws (fail-safe)', () => {
        const ctx = {
            get isTournamentMode() {
                throw new Error('boom');
            },
            tournament: {},
            showTournamentLeavePrompt: vi.fn(),
        };
        handleAppCloseRequest.call(ctx);
        expect(logError).toHaveBeenCalled();
        expect(allowAppClose).toHaveBeenCalledTimes(1);
    });
});

describe('extraction progress sink', () => {
    const showBackgroundExtractionProgress = extractMethod('showBackgroundExtractionProgress');

    it('routes to the sink and skips the DOM element when a sink is set', () => {
        const calls = [];
        const ctx = {
            extractionProgressSink: (c, t) => calls.push([c, t]),
            _extractionCachedCount: 0,
        };
        // document is available in the vitest jsdom-free env only if configured; guard:
        // (globalThis.document, not bare `document`, to satisfy no-undef under the node-only test globals)
        const before =
            typeof globalThis.document !== 'undefined'
                ? globalThis.document.getElementById('featureExtractionProgress')
                : null;
        showBackgroundExtractionProgress.call(ctx, 8, 24);
        expect(calls).toEqual([[8, 24]]);
        expect(before).toBeNull();
    });
});

describe('handleTournamentUndo (unified undo stack)', () => {
    const handleTournamentUndo = withUndoHelpers(extractAsyncMethod('handleTournamentUndo'));

    function makeCtx(pending, overrides = {}) {
        const engine = {
            peekUndoEntry: vi.fn(() => pending),
            undoUserAction: vi.fn(() => pending),
            dropEntry: vi.fn(() => true),
            // Default: nothing further to clear (no assertion in this suite relies on the
            // "history cleared" toast firing) — see the dedicated clearHistory tests below.
            clearHistory: vi.fn(() => 0),
        };
        return {
            isTournamentMode: true,
            isLoading: false,
            baseFolderPath: '/src',
            showRatingConfirmations: false,
            mediaFiles: [],
            moveHistory: [],
            _tournamentRestoreFailures: new WeakMap(),
            // Real implementation, not a mock: handleTournamentUndo calls this.* on itself, and
            // the drop/re-render assertions below need the actual dropEntry-call + splice logic
            // to run. Same convention as _bulkPairKeysReferencing in the removeFileFromList suite.
            _dropWedgedSpecialEntry: extractMethod('_dropWedgedSpecialEntry'),
            tournament: { engine, _schedulePersist: vi.fn() },
            showNotification: vi.fn(),
            showError: vi.fn(),
            restoreFeatureCachesFromHistory: vi.fn(),
            _followRestoredFile: extractMethod('_followRestoredFile'), // PR #78 review #2
            updateFolderInfo: vi.fn(),
            showTournamentPair: vi.fn(async () => {}),
            ...overrides,
        };
    }

    const SPECIAL_META = {
        fileName: 'c.jpg',
        originalPath: '/src/c.jpg',
        newPath: '/special/c.jpg',
        fileSize: 9,
        fileType: 'image',
        actionType: 'special',
    };

    beforeEach(() => {
        globalThis.window = {
            electronAPI: {
                moveFile: vi.fn(async () => ({ success: true })),
                // Reached only by the stack-changed rollback path; real dirname so the target
                // folder assertion is faithful rather than tautological.
                path: { dirname: (p) => path.dirname(p), basename: (p) => path.basename(p) },
                logError: vi.fn(),
            },
        };
        globalThis.TOURNAMENT_RESTORE_MAX_ATTEMPTS = extractModuleConstant('TOURNAMENT_RESTORE_MAX_ATTEMPTS');
    });

    afterEach(() => {
        delete globalThis.window;
        delete globalThis.TOURNAMENT_RESTORE_MAX_ATTEMPTS;
    });

    it('notifies and leaves the engine alone when there is nothing to undo', async () => {
        const ctx = makeCtx(null);
        await handleTournamentUndo.call(ctx);
        expect(ctx.showNotification).toHaveBeenCalledWith('Nothing to undo', 'info');
        expect(ctx.tournament.engine.undoUserAction).not.toHaveBeenCalled();
        expect(ctx.showTournamentPair).not.toHaveBeenCalled();
    });

    it('undoes a pick without touching the disk', async () => {
        const ctx = makeCtx({ kind: 'pick' });
        await handleTournamentUndo.call(ctx);
        expect(ctx.tournament.engine.undoUserAction).toHaveBeenCalledTimes(1);
        expect(globalThis.window.electronAPI.moveFile).not.toHaveBeenCalled();
        expect(ctx.tournament._schedulePersist).toHaveBeenCalledWith('/src');
        expect(ctx.showTournamentPair).toHaveBeenCalled();
    });

    it('bails while isLoading (mirrors handleTournamentPick/handleTournamentDraw)', async () => {
        const ctx = makeCtx({ kind: 'pick' }, { isLoading: true });
        await handleTournamentUndo.call(ctx);
        expect(ctx.tournament.engine.peekUndoEntry).not.toHaveBeenCalled();
        expect(ctx.tournament.engine.undoUserAction).not.toHaveBeenCalled();
    });

    it('restores the file on disk, then advances the stack, for a special entry', async () => {
        const ctx = makeCtx({ kind: 'special', meta: SPECIAL_META }, { moveHistory: [SPECIAL_META] });
        await handleTournamentUndo.call(ctx);
        expect(globalThis.window.electronAPI.moveFile).toHaveBeenCalledWith({
            sourcePath: '/special/c.jpg',
            targetFolder: '/src',
            fileName: 'c.jpg',
        });
        expect(ctx.tournament.engine.undoUserAction).toHaveBeenCalledTimes(1);
        expect(ctx.mediaFiles).toEqual([{ name: 'c.jpg', path: '/src/c.jpg', size: 9, type: 'image' }]);
        expect(ctx.restoreFeatureCachesFromHistory).toHaveBeenCalledWith(SPECIAL_META);
        expect(ctx.moveHistory).toEqual([]); // the consumed entry is removed by identity
        expect(ctx.showTournamentPair).toHaveBeenCalled();
    });

    it('leaves the stack, moveHistory and mediaFiles untouched when the disk restore fails', async () => {
        const ctx = makeCtx({ kind: 'special', meta: SPECIAL_META }, { moveHistory: [SPECIAL_META] });
        globalThis.window.electronAPI.moveFile = vi.fn(async () => ({ success: false, error: 'EPERM' }));
        await handleTournamentUndo.call(ctx);
        expect(ctx.showError).toHaveBeenCalled();
        // Twice: the initial peek, then the identity re-check that now also guards the failure
        // exit (the drop path mutates the stack, so it needs the same protection as the success
        // path). Non-mutating either way — what matters is the assertions below.
        expect(ctx.tournament.engine.peekUndoEntry).toHaveBeenCalledTimes(2);
        expect(ctx.tournament.engine.undoUserAction).not.toHaveBeenCalled();
        expect(ctx.moveHistory).toEqual([SPECIAL_META]);
        expect(ctx.mediaFiles).toEqual([]);
        expect(ctx.showTournamentPair).not.toHaveBeenCalled();
    });

    it('holds isLoading as a mutex while the disk restore is in flight, clearing it on success', async () => {
        const ctx = makeCtx({ kind: 'special', meta: SPECIAL_META }, { moveHistory: [SPECIAL_META] });
        let resolveMoveFile;
        globalThis.window.electronAPI.moveFile = vi.fn(
            () =>
                new Promise((resolve) => {
                    resolveMoveFile = resolve;
                })
        );
        const pending = handleTournamentUndo.call(ctx);
        // handleTournamentPick/handleTournamentDraw/moveToSpecialFolder all guard on isLoading — while
        // the restore is in flight it must read true, or a concurrent pick could divert the undo.
        expect(ctx.isLoading).toBe(true);
        resolveMoveFile({ success: true });
        await pending;
        expect(ctx.isLoading).toBe(false);
    });

    it('clears isLoading in finally when the disk restore fails mid-flight', async () => {
        const ctx = makeCtx({ kind: 'special', meta: SPECIAL_META }, { moveHistory: [SPECIAL_META] });
        let resolveMoveFile;
        globalThis.window.electronAPI.moveFile = vi.fn(
            () =>
                new Promise((resolve) => {
                    resolveMoveFile = resolve;
                })
        );
        const pending = handleTournamentUndo.call(ctx);
        expect(ctx.isLoading).toBe(true);
        resolveMoveFile({ success: false, error: 'EPERM' });
        await pending;
        expect(ctx.isLoading).toBe(false);
        expect(ctx.showError).toHaveBeenCalled();
    });

    it('a special move made outside the tournament cannot divert a pick undo', async () => {
        // THE REPORTED BUG. moveHistory holds a special move made in single mode; the newest
        // engine entry is a pick. Pre-G2 this peeked moveHistory and took the special branch,
        // restoring an unrelated file while the pick stood — "undo did nothing".
        const stray = { ...SPECIAL_META, fileName: 's.jpg', newPath: '/special/s.jpg' };
        const ctx = makeCtx({ kind: 'pick' }, { moveHistory: [stray] });
        await handleTournamentUndo.call(ctx);
        expect(globalThis.window.electronAPI.moveFile).not.toHaveBeenCalled();
        expect(ctx.moveHistory).toEqual([stray]);
        expect(ctx.tournament.engine.undoUserAction).toHaveBeenCalledTimes(1);
    });

    // The isLoading mutex is advisory, not owned: showTournamentPairFast never SETS isLoading, but the
    // setupCompare*Handlers it attaches CLEAR it on bothLoaded/onError. So a pair render still in flight
    // when undo starts (special-move → immediate Ctrl+A) drops the flag mid-restore and lets a pick land.
    // These two pin the identity re-check that makes correctness independent of the flag.
    it('does not reverse a different entry when the stack changes during the disk restore', async () => {
        const pending = { kind: 'special', meta: SPECIAL_META };
        const intruder = { kind: 'pick' };
        const ctx = makeCtx(pending, { moveHistory: [SPECIAL_META] });
        let peeks = 0;
        ctx.tournament.engine.peekUndoEntry = vi.fn(() => (peeks++ === 0 ? pending : intruder));

        await handleTournamentUndo.call(ctx);

        expect(ctx.tournament.engine.undoUserAction).not.toHaveBeenCalled();
        expect(ctx.showError).toHaveBeenCalled();
        expect(ctx.showTournamentPair).not.toHaveBeenCalled();
        // Nothing half-applied: the renderer-side state is exactly as it was.
        expect(ctx.moveHistory).toEqual([SPECIAL_META]);
        expect(ctx.mediaFiles).toEqual([]);
        expect(ctx.restoreFeatureCachesFromHistory).not.toHaveBeenCalled();
        // ...and the disk move is rolled back, so the whole undo is a no-op the user can retry.
        expect(globalThis.window.electronAPI.moveFile).toHaveBeenCalledTimes(2);
        expect(globalThis.window.electronAPI.moveFile).toHaveBeenLastCalledWith({
            sourcePath: '/src/c.jpg',
            targetFolder: path.dirname('/special/c.jpg'),
            fileName: 'c.jpg',
        });
    });

    // PR #78 close-out A: the entry was re-pointed at the restored path BEFORE the stack check, so an
    // interrupted undo left it re-pointed and a retry restored under the suffixed name even after the
    // original name came free. It is re-pointed only once the undo proceeds; the rollback moves the
    // file from where it actually is.
    it('an interrupted undo of a suffixed restore leaves the entry as it was and rolls back from the real path', async () => {
        const meta = { ...SPECIAL_META };
        const pending = { kind: 'special', meta };
        const ctx = makeCtx(pending, { moveHistory: [meta] });
        let peeks = 0;
        ctx.tournament.engine.peekUndoEntry = vi.fn(() => (peeks++ === 0 ? pending : { kind: 'pick' }));
        globalThis.window.electronAPI.moveFile = vi
            .fn()
            .mockResolvedValueOnce({ success: true, targetPath: '/src/c (1).jpg' })
            .mockResolvedValueOnce({ success: true, targetPath: '/special/c.jpg' });

        await handleTournamentUndo.call(ctx);

        expect(meta.originalPath).toBe(SPECIAL_META.originalPath);
        expect(meta.fileName).toBe(SPECIAL_META.fileName);
        expect(globalThis.window.electronAPI.moveFile).toHaveBeenLastCalledWith({
            sourcePath: '/src/c (1).jpg',
            targetFolder: path.dirname('/special/c.jpg'),
            fileName: 'c.jpg',
        });
    });

    it('logs when the interrupted-undo rollback itself fails', async () => {
        const pending = { kind: 'special', meta: SPECIAL_META };
        const ctx = makeCtx(pending, { moveHistory: [SPECIAL_META] });
        let peeks = 0;
        ctx.tournament.engine.peekUndoEntry = vi.fn(() => (peeks++ === 0 ? pending : { kind: 'pick' }));
        globalThis.window.electronAPI.moveFile = vi
            .fn()
            .mockResolvedValueOnce({ success: true })
            .mockResolvedValueOnce({ success: false, error: 'EBUSY' });

        await handleTournamentUndo.call(ctx);

        expect(globalThis.window.electronAPI.logError).toHaveBeenCalledWith(expect.stringContaining('EBUSY'));
        expect(ctx.tournament.engine.undoUserAction).not.toHaveBeenCalled();
        expect(ctx.showError).toHaveBeenCalled();
    });

    it('keeps the entry on the stack after ONE restore failure so the user can retry', async () => {
        const pending = { kind: 'special', meta: SPECIAL_META };
        const ctx = makeCtx(pending, { moveHistory: [SPECIAL_META] });
        globalThis.window.electronAPI.moveFile = vi.fn(async () => ({ success: false, error: 'EPERM' }));

        await handleTournamentUndo.call(ctx);

        expect(ctx.tournament.engine.dropEntry).not.toHaveBeenCalled();
        expect(ctx.moveHistory).toEqual([SPECIAL_META]); // twin preserved for the retry
        expect(ctx.tournament.engine.undoUserAction).not.toHaveBeenCalled();
        expect(ctx.showError).toHaveBeenCalledWith(expect.stringContaining('EPERM'));
        expect(ctx.showTournamentPair).not.toHaveBeenCalled();
        expect(ctx._tournamentRestoreFailures.get(pending)).toBe(1);
    });

    it('drops the entry and its moveHistory twin on the SECOND consecutive failure', async () => {
        // Otherwise the dead entry sits on top forever and every later Ctrl+A retries the same
        // absent path, with no way past it — the wedge this task exists to remove.
        const pending = { kind: 'special', meta: SPECIAL_META };
        const ctx = makeCtx(pending, { moveHistory: [SPECIAL_META] });
        globalThis.window.electronAPI.moveFile = vi.fn(async () => ({ success: false, error: 'ENOENT' }));

        await handleTournamentUndo.call(ctx);
        await handleTournamentUndo.call(ctx);

        expect(ctx.tournament.engine.dropEntry).toHaveBeenCalledWith(pending);
        // Finding 1: dropping the one entry is not enough — the rest of the stack (any entry
        // whose filesSnapshot predates this removal) must be cleared too, or a later undo can
        // resurrect this file as a phantom in engine.files. See _dropWedgedSpecialEntry.
        expect(ctx.tournament.engine.clearHistory).toHaveBeenCalledTimes(1);
        expect(ctx.moveHistory).toEqual([]);
        expect(ctx.showError).toHaveBeenLastCalledWith(expect.stringContaining('c.jpg'));
        // Finding 5: the OS error behind the permanent discard must reach the session log, not
        // just console.error (which is not forwarded).
        expect(globalThis.window.electronAPI.logError).toHaveBeenCalledWith(expect.stringContaining('ENOENT'));
        // Re-rendered so #tournamentUndoBtn re-reads peekUndoKind() and can disable.
        expect(ctx.showTournamentPair).toHaveBeenCalledTimes(1);
        // Never reversed — the engine entry is discarded, not undone.
        expect(ctx.tournament.engine.undoUserAction).not.toHaveBeenCalled();
    });

    it('tells the user their undo history was cleared, only when the clear actually dropped something', async () => {
        const pending = { kind: 'special', meta: SPECIAL_META };
        const ctx = makeCtx(pending, { moveHistory: [SPECIAL_META] });
        ctx.tournament.engine.clearHistory = vi.fn(() => 2); // two entries beneath the wedged one
        globalThis.window.electronAPI.moveFile = vi.fn(async () => ({ success: false, error: 'ENOENT' }));

        await handleTournamentUndo.call(ctx);
        await handleTournamentUndo.call(ctx);

        expect(ctx.showNotification).toHaveBeenCalledWith('Tournament undo history cleared', 'info');
    });

    it('does not claim the history was cleared when there was nothing left to clear', async () => {
        const pending = { kind: 'special', meta: SPECIAL_META };
        const ctx = makeCtx(pending, { moveHistory: [SPECIAL_META] }); // default clearHistory -> 0
        globalThis.window.electronAPI.moveFile = vi.fn(async () => ({ success: false, error: 'ENOENT' }));

        await handleTournamentUndo.call(ctx);
        await handleTournamentUndo.call(ctx);

        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    it('does not drop or clear when another action landed during the failed restore', async () => {
        // The drop path mutates the stack just as much as the success path does: dropEntry()
        // splices by identity and clearHistory() takes EVERYTHING with it — including an entry
        // that landed while the failing moveFile was in flight. Nothing serializes the tournament
        // handler family (Task 4's lock was reverted — BACKLOG [2026-08-31]) and isLoading is
        // advisory, so this is reachable; the revert widened the window rather than closing it.
        const pending = { kind: 'special', meta: SPECIAL_META };
        const ctx = makeCtx(pending, { moveHistory: [SPECIAL_META] });
        globalThis.window.electronAPI.moveFile = vi.fn(async () => ({ success: false, error: 'ENOENT' }));

        await handleTournamentUndo.call(ctx); // failure 1 — entry stays, stack unchanged
        // Second call: the entry is still on top when we peek it, but a pick lands during the
        // (also failing) restore, so the identity re-check must see a different top.
        const intruder = { kind: 'pick' };
        let peeks = 0;
        ctx.tournament.engine.peekUndoEntry = vi.fn(() => (peeks++ === 0 ? pending : intruder));

        await handleTournamentUndo.call(ctx);

        expect(ctx.tournament.engine.dropEntry).not.toHaveBeenCalled();
        expect(ctx.tournament.engine.clearHistory).not.toHaveBeenCalled();
        expect(ctx.moveHistory).toEqual([SPECIAL_META]); // twin survives alongside its entry
        expect(ctx.tournament.engine.undoUserAction).not.toHaveBeenCalled();
        expect(ctx.showError).toHaveBeenLastCalledWith(expect.stringContaining('interrupted'));
        // No rollback move: the restore FAILED, so the file never left the special folder.
        expect(globalThis.window.electronAPI.moveFile).toHaveBeenCalledTimes(2);
        // The failure count survives on the entry, so the next undo that reaches it discards it.
        expect(ctx._tournamentRestoreFailures.get(pending)).toBe(2);
    });

    it('counts failures per entry, not globally', async () => {
        // A failure against entry A must not push an unrelated entry B over the threshold.
        const first = { kind: 'special', meta: SPECIAL_META };
        const secondMeta = { ...SPECIAL_META, fileName: 'z.jpg', newPath: '/special/z.jpg' };
        const second = { kind: 'special', meta: secondMeta };
        const ctx = makeCtx(first, { moveHistory: [SPECIAL_META, secondMeta] });
        globalThis.window.electronAPI.moveFile = vi.fn(async () => ({ success: false, error: 'EPERM' }));

        await handleTournamentUndo.call(ctx);
        ctx.tournament.engine.peekUndoEntry = vi.fn(() => second);
        await handleTournamentUndo.call(ctx);

        expect(ctx.tournament.engine.dropEntry).not.toHaveBeenCalled();
        expect(ctx._tournamentRestoreFailures.get(first)).toBe(1);
        expect(ctx._tournamentRestoreFailures.get(second)).toBe(1);
    });

    it('clears isLoading before the post-failure re-render', async () => {
        // showTournamentPair must not run with the mutex still held.
        const pending = { kind: 'special', meta: SPECIAL_META };
        const ctx = makeCtx(pending, { moveHistory: [SPECIAL_META] });
        globalThis.window.electronAPI.moveFile = vi.fn(async () => ({ success: false, error: 'ENOENT' }));
        let loadingAtRender = null;
        ctx.showTournamentPair = vi.fn(async () => {
            loadingAtRender = ctx.isLoading;
        });

        await handleTournamentUndo.call(ctx);
        await handleTournamentUndo.call(ctx);

        expect(loadingAtRender).toBe(false);
        expect(ctx.isLoading).toBe(false);
    });

    it('CHARACTERIZATION: a second undo DOES re-enter mid-render — nothing guards this today', async () => {
        // Not the behaviour we want; the behaviour we have. Unlike the special branch (isLoading
        // held across the moveFile await), a 'pick'/'draw' undo sets NO isLoading anywhere in this
        // method, so a double Ctrl+A during showTournamentPair() reverses TWO entries.
        //
        // Task 4 added a lock here and was reverted on 2026-08-31: at the time _buildTournamentSide's
        // DOM error callback re-entered the render outside every handler, so any lock over this
        // family either dropped user input or wedged (measured both). G3 made the render
        // single-flight, which unblocks a real guard — BACKLOG [2026-08-31] item 2, not built yet.
        //
        // This test is the tripwire: when the real guard lands it MUST go red, and be replaced
        // with the assertion that the second undo is served rather than doubled or dropped.
        const ctx = makeCtx({ kind: 'pick' });
        let releaseRender;
        let renders = 0;
        // Only the FIRST render hangs — the one the second undo re-enters. Later calls resolve, or
        // the second undo would never settle and the timeout would mask what is being shown here.
        ctx.showTournamentPair = vi.fn(() => {
            renders += 1;
            return renders === 1 ? new Promise((resolve) => (releaseRender = resolve)) : Promise.resolve();
        });

        const first = handleTournamentUndo.call(ctx);
        // Simulate exactly what the real render does to the advisory isLoading flag mid-flight.
        ctx.isLoading = false;
        await handleTournamentUndo.call(ctx);

        // Two reversals from two presses, the first render still in flight: unguarded re-entry.
        expect(ctx.tournament.engine.undoUserAction).toHaveBeenCalledTimes(2);
        expect(ctx.showTournamentPair).toHaveBeenCalledTimes(2);

        releaseRender();
        await first;
    });
});

describe('_dropWedgedSpecialEntry clears the rest of the stack (Finding 1: no phantom on undo-past-a-drop)', () => {
    // Uses a REAL TournamentEngine + SwissStrategy (not the mocked engine used above) — the bug
    // this guards against is a genuine engine.files/strategy.files desync that only a real
    // captureUndo()/applyUndo() delta round-trip reproduces; a mocked engine can't manifest it.
    const dropWedgedSpecialEntry = extractMethod('_dropWedgedSpecialEntry');

    it('leaves peekUndoKind() null and undoUserAction() a no-op, so a later undo cannot resurrect the dropped file into engine.files', () => {
        // 6 files -> round 1 has 3 pairs, so the first pick is a non-boundary inverse-delta
        // (roundQueue.length > 1 at captureUndo time) — the case whose applyUndo never restores
        // strategy.files (see SwissStrategy.applyUndo's 'delta' branch).
        const files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'];
        const engine = new TournamentEngine(files, new SwissStrategy(), { rounds: 3 });

        const p1 = engine.getCurrentPair();
        engine.recordResult(p1.left, p1.right);
        expect(engine.history[engine.history.length - 1].undo.kind).toBe('delta');

        // A tournament-mode special move removes 'c.jpg', tracked so it is fully reversible on
        // its own (snapshot-kind undo) — exactly what a real special-folder move records.
        const move = { fileName: 'c.jpg', originalPath: '/src/c.jpg', newPath: '/special/c.jpg' };
        engine.removeFile('c.jpg', { trackUndo: true, kind: 'special', meta: move });
        const specialEntry = engine.history[engine.history.length - 1];
        expect(engine.files).not.toContain('c.jpg');
        expect(engine.strategy.files).not.toContain('c.jpg');

        // The disk restore for this entry has now permanently failed (2 attempts) — the real
        // handleTournamentUndo path this method exists for.
        const ctx = { tournament: { engine }, moveHistory: [move], showNotification: vi.fn() };
        dropWedgedSpecialEntry.call(ctx, specialEntry, move);

        expect(engine.history).not.toContain(specialEntry);
        // Nothing must remain on the stack that could reverse PAST the drop.
        expect(engine.peekUndoKind()).toBeNull();

        const filesBefore = [...engine.files];
        // A user retrying Ctrl+A (or any later undo press) must be a genuine no-op.
        expect(engine.undoUserAction()).toBeNull();
        expect(engine.files).toEqual(filesBefore);
        expect(engine.files).not.toContain('c.jpg');
        // THE invariant the bug violated: engine.files must never hold a file absent from
        // strategy.files (a "phantom"). Pairs are drawn from strategy, so a phantom is never
        // dealt into a pair — the -1 auto-prune that would otherwise clean it up never fires,
        // leaving it over-counted by getTierBreakdown() and persisted by serialize().
        expect(engine.files.every((f) => engine.strategy.files.includes(f))).toBe(true);
    });
});

describe('empty-state undo guard (canUndo predicate)', () => {
    // Replica of the media-viewer.js:2075 predicate. The source assertion below pins it.
    const canUndo = (ctx) =>
        ctx.moveHistory.length > 0 || (ctx.isTournamentMode && ctx.tournament?.engine?.peekUndoKind() != null);

    const engineWith = (kind) => ({ engine: { peekUndoKind: () => kind } });

    it('allows undo when moveHistory has an entry (pre-existing behaviour)', () => {
        expect(canUndo({ moveHistory: [{}], isTournamentMode: false, tournament: { engine: null } })).toBe(true);
    });

    it('allows undo for a tournament whose engine still holds a user entry', () => {
        // The gap: #tournamentUndoBtn reads enabled (it consults peekUndoKind) while the
        // shortcut no-ops, because moveHistory is empty. Button and shortcut disagreed.
        expect(canUndo({ moveHistory: [], isTournamentMode: true, tournament: engineWith('pick') })).toBe(true);
    });

    it('refuses undo when the engine holds nothing undoable', () => {
        expect(canUndo({ moveHistory: [], isTournamentMode: true, tournament: engineWith(null) })).toBe(false);
    });

    it('refuses undo in SINGLE mode even with a live engine history', () => {
        // Load-bearing: executeAction('undo') resolves through the mode-keyed reverse map, so in
        // single mode it calls handleCancel — which must not run against an empty moveHistory
        // just because an exit left tournament.engine non-null (the D-4b invariant hole).
        expect(canUndo({ moveHistory: [], isTournamentMode: false, tournament: engineWith('pick') })).toBe(false);
    });

    it('tolerates a null engine and a missing tournament', () => {
        expect(canUndo({ moveHistory: [], isTournamentMode: true, tournament: { engine: null } })).toBe(false);
        expect(canUndo({ moveHistory: [], isTournamentMode: true, tournament: undefined })).toBe(false);
    });

    it('the replica matches the predicate in media-viewer.js', () => {
        // Guards against the replica drifting from the source it stands in for.
        expect(source).toContain('this.isTournamentMode && this.tournament?.engine?.peekUndoKind() != null');
    });
});

describe('handleSortByPrediction delegates training to MlTrainingManager (G1)', () => {
    it('calls ensureTrainedModel instead of the removed retrain gate', () => {
        expect(source).toContain('this.mlTraining.ensureTrainedModel(');
        // The three functions the module now owns must be gone from the renderer.
        expect(source).not.toContain('async trainFromHistoricalRatings(');
        expect(source).not.toContain('async trainFromHistoricalRatingsAndWait(');
        expect(source).not.toContain('async collectBulkRatedTrainingExamples(');
    });

    it('captures the worker-reported versions in initComplete', () => {
        expect(source).toContain('trainingConfigVersion');
    });

    // G1 task 6 review round 1 (Minor): the deleted trainFromHistoricalRatings/
    // collectBulkRatedTrainingExamples describes carried `expect(updateProgressNotification)
    // .not.toHaveBeenCalled()` on every loop, pinning the CLAUDE.md-documented invariant that
    // anything reporting during a sort goes through updateSortProgress (the cancelable card),
    // never the plain-text notification (which shares one DOM element and destroys the bar +
    // Cancel button). That invariant now rests entirely on this one constructor wiring line —
    // there is no other test that would fail if onProgress were pointed at
    // updateProgressNotification (or dropped) instead.
    it("wires the manager's onProgress to updateSortProgress, never the plain-text notification", () => {
        expect(source).toContain('onProgress: (p) => this.updateSortProgress(p),');
    });
});

describe('online-update protocol removed (G1)', () => {
    it('no longer defines the online update or reverse-update helpers', () => {
        expect(source).not.toContain('updateMlModelWithFeatures(');
        expect(source).not.toContain('reverseMlModelUpdate(');
    });

    // Task 8: the per-source-folder model file these helpers used to feed is gone too — the
    // fingerprint-keyed cache in app data (ml-training.js) replaced it.
    it('no longer defines the per-source-folder model file helpers', () => {
        expect(source).not.toContain('async loadMlModel(');
        expect(source).not.toContain('async saveMlModel(');
        expect(source).not.toContain('async deleteMlModelCache(');
        expect(source).not.toContain('.ml_model.json');
    });

    it('no longer defines the deferred compare-refresh protocol', () => {
        expect(source).not.toContain('_beginDeferredCompareRefresh');
        expect(source).not.toContain('_cancelDeferredCompareRefresh');
        expect(source).not.toContain('pendingCompareUpdates');
        expect(source).not.toContain('pendingCompareRefresh');
    });

    it('keeps mlFeatures on history entries — undo restores caches from it', () => {
        expect(source).toContain('restoreFeatureCachesFromHistory');
        expect(source).toContain('mlFeatures');
    });

    it('reports the training source in the learning indicator', () => {
        expect(source).toContain('showMlLearningIndicator(stats, source');
    });
});

// Final whole-branch review, CRITICAL 1. resetMlModel() zeroes the LIVE worker's weights and both
// class counts, but before this it touched nothing on `this.mlTraining` — so the manager still
// believed the worker held a model trained on `sessionFingerprint`. ensureTrainedModel compares
// fingerprints only, so the next sort returned `source: 'session'` against an EMPTY model: the
// stale ready-looking stats were written back into mlStats, the indicator claimed
// "🧠 Model reused — N👍 M👎", the readiness gate passed, and scoreFiles then replied
// `scores: null, reason: 'Need more samples (0 likes, 0 dislikes)'`. Every later sort repeated it.
// Reachable from ordinary UI (CLIP toggle off/on, or re-picking the SAME like/dislike folder),
// and a REGRESSION: before this branch resetMlModel() nulling mlStats re-armed the
// `!this.mlStats?.isReady` retrain gate, so the reset was self-healing.
describe('resetMlModel clears the training-manager session tier (G1 final review, Critical 1)', () => {
    const makeManager = () =>
        new MlTrainingManager({
            loadFolder: vi.fn(),
            computeFeatures: vi.fn(),
            extractClipEmbedding: vi.fn(),
            trainModel: vi.fn(),
            loadModelState: vi.fn(),
            getConfig: vi.fn(() => ({})),
            getBulkRatedContext: vi.fn(() => ({})),
            cacheIo: {},
            modelCache: { read: vi.fn(), write: vi.fn() },
        });

    it('nulls sessionFingerprint and sessionStats alongside the worker reset', () => {
        const resetMlModel = extractMethod('resetMlModel');
        const mlTraining = makeManager();
        mlTraining.sessionFingerprint = 'deadbeefdeadbeefdeadbeefdeadbeef';
        mlTraining.sessionStats = { positiveCount: 412, negativeCount: 380, isReady: true, totalSamples: 792 };

        const posted = [];
        const ctx = {
            mlTraining,
            mlModelState: { weights: [1, 2, 3] },
            mlStats: { positiveCount: 412, negativeCount: 380, isReady: true },
            predictionScores: new Map([['/a.jpg', 0.9]]),
            mlWorker: { postMessage: (m) => posted.push(m) },
            updateSortPredictionButton: vi.fn(),
        };

        resetMlModel.call(ctx);

        expect(posted).toEqual([{ type: 'reset' }]);
        expect(ctx.mlStats).toBeNull();
        expect(ctx.mlModelState).toBeNull();
        expect(ctx.predictionScores.size).toBe(0);
        // The half that was missing: the worker no longer holds what this fingerprint describes.
        expect(mlTraining.sessionFingerprint).toBeNull();
        expect(mlTraining.sessionStats).toBeNull();
    });

    it('is safe when the worker was never constructed', () => {
        const resetMlModel = extractMethod('resetMlModel');
        const mlTraining = makeManager();
        mlTraining.sessionFingerprint = 'f'.repeat(32);
        mlTraining.sessionStats = { positiveCount: 3, negativeCount: 3, isReady: true };
        const ctx = { mlTraining, predictionScores: new Map(), mlWorker: null, updateSortPredictionButton: vi.fn() };

        expect(() => resetMlModel.call(ctx)).not.toThrow();
        expect(mlTraining.sessionFingerprint).toBeNull();
        expect(mlTraining.sessionStats).toBeNull();
    });
});

// Final whole-branch review, IMPORTANT 1 + 2 — the two renderer-side halves.
describe('renderer wiring for the model-cache load and training-vector isolation (G1 final review)', () => {
    // IMPORTANT 2. ml-worker.js's initializeModel replies `initComplete` with valid-shaped
    // all-zero stats whenever it could not restore the saved model, flagging `modelWasReset`.
    // _runWorkerInit's callback used to forward only `{stats}`, so ml-training.js's
    // _safeLoadModelState (whose only malformation check was `!loaded?.stats`, and an empty
    // model's stats object is truthy) accepted a never-loaded model as a 'model-cache' hit.
    it('forwards modelWasReset from initComplete to the _runWorkerInit callback', () => {
        const handleMlWorkerMessage = extractMethod('handleMlWorkerMessage');
        const received = [];
        const ctx = {
            _initCompleteCallback: (payload) => received.push(payload),
            _mlWorkerInitResolve: null,
            _mlWorkerVersions: {},
            mediaFiles: [],
            predictionScores: new Map(),
            mlModelState: { weights: [1] },
            updateSortPredictionButton: vi.fn(),
            requestPredictionScores: vi.fn(),
        };

        handleMlWorkerMessage.call(ctx, {
            type: 'initComplete',
            stats: { isReady: false, positiveCount: 0, negativeCount: 0, totalSamples: 0 },
            modelWasReset: true,
            modelVersion: 3,
            trainingConfigVersion: 1,
        });

        expect(received).toHaveLength(1);
        expect(received[0].modelWasReset).toBe(true);
        expect(received[0].stats).toMatchObject({ positiveCount: 0 });
        expect(ctx._initCompleteCallback).toBeNull();
    });

    it('reports modelWasReset false for a genuine restore', () => {
        const handleMlWorkerMessage = extractMethod('handleMlWorkerMessage');
        const received = [];
        const ctx = {
            _initCompleteCallback: (payload) => received.push(payload),
            _mlWorkerInitResolve: null,
            _mlWorkerVersions: {},
            mediaFiles: [],
            predictionScores: new Map(),
            updateSortPredictionButton: vi.fn(),
            requestPredictionScores: vi.fn(),
        };
        handleMlWorkerMessage.call(ctx, {
            type: 'initComplete',
            stats: { isReady: true, positiveCount: 12, negativeCount: 9, totalSamples: 21 },
            modelVersion: 3,
            trainingConfigVersion: 1,
        });
        expect(received[0].modelWasReset).toBe(false); // never undefined — the manager reads it
    });

    // IMPORTANT 1's production half, asserted at the source level as well as behaviourally in
    // tests/ml-training.test.js: `computeFeatures` must expose the opt-out and the manager's
    // injected callback must use it. The behavioural test binds this same line, so this pair is
    // the readable statement of intent rather than the load-bearing check.
    it('opts the training manager out of the source folder feature cache', () => {
        expect(source).toContain('async computeFeatures(filePath, fileInfo = null, { useHostCache = true } = {})');
        expect(source).toContain('this.computeFeatures(p, info, { useHostCache: false })');
    });
});

// Final whole-branch review, IMPORTANT 3. initializeFeaturePool was given a 5s backstop in an
// earlier round precisely because a non-settling initializer latches isPredictionSorting, kills
// AI sort for the rest of the session and pins the progress card — handleSortByPrediction awaits
// `Promise.all([initializeMlWorker(), initializeFeaturePool()])`, so either one hanging hangs
// both. initializeMlWorker settled only on `initComplete` or `onerror`; the earlier justification
// ("it resolves on onerror, on construction failure and when ML is disabled") enumerates settle
// PATHS rather than excluding non-settling ones — a worker that starts, parses, and then never
// replies without raising `error` is not on that list.
describe('initializeMlWorker backstop timeout (G1 final review, Important 3)', () => {
    const withFakeWorker = async (fn, WorkerImpl) => {
        const savedWorker = globalThis.Worker;
        const savedLog = console.log;
        console.log = () => {};
        globalThis.Worker =
            WorkerImpl ||
            class SilentWorker {
                postMessage() {}
                terminate() {}
            };
        vi.useFakeTimers();
        try {
            await fn();
        } finally {
            vi.useRealTimers();
            console.log = savedLog;
            if (savedWorker === undefined) delete globalThis.Worker;
            else globalThis.Worker = savedWorker;
        }
    };

    const makeCtx = () => ({
        isMlEnabled: true,
        mlWorker: null,
        _mlWorkerInitResolve: null,
        handleMlWorkerMessage: vi.fn(),
    });

    it('settles when the worker neither replies nor raises error', async () => {
        await withFakeWorker(async () => {
            const initializeMlWorker = extractMethod('initializeMlWorker');
            const ctx = makeCtx();
            let settled = false;
            initializeMlWorker.call(ctx).then(() => (settled = true));

            await vi.advanceTimersByTimeAsync(4999);
            expect(settled, 'settled before the backstop elapsed').toBe(false);
            await vi.advanceTimersByTimeAsync(2);
            expect(settled, 'still hung after the backstop should have fired').toBe(true);
        });
    });

    it('clears the backstop when initComplete arrives, leaving no dangling timer', async () => {
        await withFakeWorker(async () => {
            const initializeMlWorker = extractMethod('initializeMlWorker');
            const ctx = makeCtx();
            let settled = false;
            initializeMlWorker.call(ctx).then(() => (settled = true));

            // handleMlWorkerMessage's initComplete case invokes this slot.
            expect(typeof ctx._mlWorkerInitResolve).toBe('function');
            ctx._mlWorkerInitResolve();
            await vi.advanceTimersByTimeAsync(0);
            expect(settled).toBe(true);
            expect(vi.getTimerCount(), 'the 5s backstop was left armed').toBe(0);
        });
    });
});

// ---------------------------------------------------------------------------
// G4 — CLIP unload lease
//
// G5 closed the zero-CLIP training door at the entry point (handleSortByPrediction awaits
// initClipModel()). That fixes clipWorkerReady at the instant the sort STARTS. It does nothing
// about clipUnloadTimer, which is armed at the tail of background extraction and, when it fires,
// flips clipWorkerReady false — so extractClipEmbedding returns null for the rest of the sort and
// the training set silently gains zero CLIP halves.
//
// Two arming orders have to be covered, and the filed fix ("clear the timer in initClipModel()")
// only covers the first:
//   1. armed BEFORE the sort — an extraction that finished <30 s earlier
//   2. armed DURING the sort — an extraction that completes while the sort is running
// A lease covers both: while one is held, nothing arms and nothing fires.
// ---------------------------------------------------------------------------
describe('CLIP unload lease (G4)', () => {
    const scheduleClipUnload = extractMethod('_scheduleClipUnload');
    const acquireClipLease = extractMethod('_acquireClipLease');
    const releaseClipLease = extractMethod('_releaseClipLease');
    const handleClipUnloadTimer = extractAsyncMethod('_handleClipUnloadTimer');
    const initClipModel = extractAsyncMethod('initClipModel');

    let origWindow;

    beforeEach(() => {
        vi.useFakeTimers();
        origWindow = globalThis.window;
        globalThis.CLIP_UNLOAD_DELAY_MS = extractModuleConstant('CLIP_UNLOAD_DELAY_MS');
    });
    afterEach(() => {
        vi.useRealTimers();
        globalThis.window = origWindow;
        delete globalThis.CLIP_UNLOAD_DELAY_MS;
    });

    const baseCtx = (over = {}) => {
        const ctx = {
            enableClipFeatures: true,
            clipWorkerReady: true,
            clipUnloadTimer: null,
            clipLeases: 0,
            _handleClipUnloadTimer: vi.fn(),
            ...over,
        };
        // _releaseClipLease delegates the arming decision to _scheduleClipUnload; wire the real
        // extracted one so the pair is tested together rather than against a stub of itself.
        ctx._scheduleClipUnload = () => scheduleClipUnload.call(ctx);
        return ctx;
    };

    describe('_scheduleClipUnload', () => {
        it('arms the idle timer when no lease is held', () => {
            const ctx = baseCtx();
            scheduleClipUnload.call(ctx);
            expect(ctx.clipUnloadTimer).not.toBeNull();
            expect(vi.getTimerCount()).toBe(1);
        });

        it('does not arm while a lease is held — the armed-DURING-sort order', () => {
            const ctx = baseCtx({ clipLeases: 1 });
            scheduleClipUnload.call(ctx);
            expect(ctx.clipUnloadTimer).toBeNull();
            expect(vi.getTimerCount()).toBe(0);
        });

        it('does not arm when CLIP features are off', () => {
            const ctx = baseCtx({ enableClipFeatures: false });
            scheduleClipUnload.call(ctx);
            expect(ctx.clipUnloadTimer).toBeNull();
        });

        it('replaces an already-pending timer instead of stacking a second one', () => {
            const ctx = baseCtx();
            scheduleClipUnload.call(ctx);
            const first = ctx.clipUnloadTimer;
            scheduleClipUnload.call(ctx);
            expect(ctx.clipUnloadTimer).not.toBe(first);
            expect(vi.getTimerCount()).toBe(1);
        });
    });

    describe('_acquireClipLease / _releaseClipLease', () => {
        it('acquiring clears a pending timer — the armed-BEFORE-sort order', () => {
            const ctx = baseCtx();
            scheduleClipUnload.call(ctx);
            expect(vi.getTimerCount()).toBe(1);

            acquireClipLease.call(ctx);

            expect(ctx.clipLeases).toBe(1);
            expect(ctx.clipUnloadTimer).toBeNull();
            expect(vi.getTimerCount(), 'the pending unload survived the lease').toBe(0);
        });

        it('releasing the last lease re-arms the timer, so the model is still reclaimed', () => {
            const ctx = baseCtx();
            acquireClipLease.call(ctx);
            releaseClipLease.call(ctx);
            expect(ctx.clipLeases).toBe(0);
            expect(ctx.clipUnloadTimer).not.toBeNull();
        });

        it('nested leases only arm on the LAST release', () => {
            const ctx = baseCtx();
            acquireClipLease.call(ctx);
            acquireClipLease.call(ctx);

            releaseClipLease.call(ctx);
            expect(ctx.clipLeases).toBe(1);
            expect(ctx.clipUnloadTimer).toBeNull();

            releaseClipLease.call(ctx);
            expect(ctx.clipLeases).toBe(0);
            expect(ctx.clipUnloadTimer).not.toBeNull();
        });

        it('an unbalanced release cannot drive the count negative', () => {
            const ctx = baseCtx();
            releaseClipLease.call(ctx);
            releaseClipLease.call(ctx);
            expect(ctx.clipLeases).toBe(0);
        });
    });

    describe('_handleClipUnloadTimer', () => {
        it('does not unload while a lease is held — clipWorkerReady survives the whole sort', async () => {
            const unloadClipModel = vi.fn(async () => ({ success: true }));
            globalThis.window = { electronAPI: { unloadClipModel, logError: vi.fn() } };
            const ctx = baseCtx({ clipLeases: 1 });

            await handleClipUnloadTimer.call(ctx);

            expect(unloadClipModel).not.toHaveBeenCalled();
            expect(ctx.clipWorkerReady).toBe(true);
        });

        it('still unloads when no lease is held', async () => {
            const unloadClipModel = vi.fn(async () => ({ success: true }));
            globalThis.window = { electronAPI: { unloadClipModel, logError: vi.fn() } };
            const ctx = baseCtx();

            await handleClipUnloadTimer.call(ctx);

            expect(unloadClipModel).toHaveBeenCalledTimes(1);
            expect(ctx.clipWorkerReady).toBe(false);
        });

        it('end to end: a timer armed before the sort cannot flip clipWorkerReady during it', async () => {
            const unloadClipModel = vi.fn(async () => ({ success: true }));
            globalThis.window = { electronAPI: { unloadClipModel, logError: vi.fn() } };
            const ctx = baseCtx();
            ctx._handleClipUnloadTimer = () => handleClipUnloadTimer.call(ctx);

            scheduleClipUnload.call(ctx); // extraction finished; 30 s grace begins
            acquireClipLease.call(ctx); // a sort starts inside the grace window

            await vi.advanceTimersByTimeAsync(globalThis.CLIP_UNLOAD_DELAY_MS * 3);

            expect(unloadClipModel).not.toHaveBeenCalled();
            expect(ctx.clipWorkerReady, 'CLIP went away mid-sort').toBe(true);
        });

        it('end to end: an extraction finishing DURING the sort cannot arm a firing timer either', async () => {
            const unloadClipModel = vi.fn(async () => ({ success: true }));
            globalThis.window = { electronAPI: { unloadClipModel, logError: vi.fn() } };
            const ctx = baseCtx();
            ctx._handleClipUnloadTimer = () => handleClipUnloadTimer.call(ctx);

            acquireClipLease.call(ctx); // sort starts
            scheduleClipUnload.call(ctx); // background extraction completes mid-sort

            await vi.advanceTimersByTimeAsync(globalThis.CLIP_UNLOAD_DELAY_MS * 3);

            expect(unloadClipModel).not.toHaveBeenCalled();
            expect(ctx.clipWorkerReady).toBe(true);

            releaseClipLease.call(ctx); // sort ends — the grace window starts over
            await vi.advanceTimersByTimeAsync(globalThis.CLIP_UNLOAD_DELAY_MS);
            expect(unloadClipModel, 'the model was never reclaimed after the sort').toHaveBeenCalledTimes(1);
            expect(ctx.clipWorkerReady).toBe(false);
        });
    });

    describe('initClipModel', () => {
        it('clears a pending unload timer — the model is being demanded here', async () => {
            globalThis.window = { electronAPI: { loadClipModel: vi.fn(async () => ({ success: true })) } };
            const ctx = baseCtx({ clipWorkerReady: false, showNotification: vi.fn() });
            scheduleClipUnload.call(ctx);
            expect(vi.getTimerCount()).toBe(1);

            await initClipModel.call(ctx);

            expect(ctx.clipUnloadTimer).toBeNull();
            expect(vi.getTimerCount(), 'a stale unload outlived the model being demanded').toBe(0);
            expect(ctx.clipWorkerReady).toBe(true);
        });
    });

    // The lease is only worth anything if the production call sites actually use it. These read
    // the source rather than driving the two methods, both of which are far too DOM-heavy to
    // extract: startBackgroundFeatureExtraction owns the whole batched extraction loop and
    // handleSortByPrediction owns the three sort phases.
    describe('production wiring', () => {
        it('startBackgroundFeatureExtraction arms via _scheduleClipUnload, never a bare setTimeout', () => {
            const body = methodSource('startBackgroundFeatureExtraction');
            expect(body).toContain('this._scheduleClipUnload()');
            expect(body, 'the tail still arms the unload timer directly, bypassing the lease check').not.toMatch(
                /clipUnloadTimer\s*=\s*setTimeout/
            );
        });

        it('handleSortByPrediction takes a lease and releases it in finally', () => {
            const body = methodSource('handleSortByPrediction');
            expect(body).toContain('this._acquireClipLease()');
            const finallyBody = body.slice(body.lastIndexOf('} finally {'));
            expect(finallyBody, 'the release is not in the finally — a thrown sort leaks the lease').toContain(
                'this._releaseClipLease()'
            );
        });

        // PR #69 review residual: the lease cannot un-issue an unload already in flight, so a
        // taker is only safe if it ALSO awaits the load. That safety is currently a property of
        // this one caller's structure; pin the ordering so a reorder (or a second taker copying
        // this one) cannot silently drop it — the failure mode is a zero CLIP half, which is
        // invisible at runtime.
        it('handleSortByPrediction awaits initClipModel AFTER acquiring the lease', () => {
            const body = methodSource('handleSortByPrediction');
            const acquireAt = body.indexOf('this._acquireClipLease()');
            const initAt = body.indexOf('await this.initClipModel()');
            expect(acquireAt, 'no _acquireClipLease() call in handleSortByPrediction').toBeGreaterThan(-1);
            expect(initAt, 'the sort no longer awaits initClipModel()').toBeGreaterThan(-1);
            expect(
                acquireAt,
                'acquire must precede the awaited load — acquiring after it leaves a window where ' +
                    'an unload issued before the acquire resolves and drops the model under the lease'
            ).toBeLessThan(initAt);
        });
    });
});

describe('addMediaOverlayControls — slot targeting and button order (G2)', () => {
    let origDocument, slots, addMediaOverlayControls;

    // Minimal element stand-in: enough surface for the method under test, nothing more.
    function makeEl(tag) {
        return {
            tagName: tag.toUpperCase(),
            className: '',
            title: '',
            disabled: false,
            innerHTML: '',
            dataset: {},
            children: [],
            parentNode: null,
            appendChild(child) {
                child.parentNode = this;
                this.children.push(child);
                return child;
            },
            replaceChildren() {
                this.children = [];
            },
            addEventListener() {},
            querySelector() {
                return null;
            },
        };
    }

    beforeEach(() => {
        addMediaOverlayControls = extractMethod('addMediaOverlayControls');
        slots = {
            left: makeEl('div'),
            right: makeEl('div'),
        };
        origDocument = globalThis.document;
        globalThis.document = {
            createElement: makeEl,
            querySelector: (sel) => {
                if (sel.includes('data-side="left"')) return slots.left;
                if (sel.includes('data-side="right"')) return slots.right;
                return null;
            },
        };
    });

    afterEach(() => {
        globalThis.document = origDocument;
    });

    function ctx() {
        return {
            customSpecialFolder: 'C:/special',
            zoom: { removePopover: vi.fn(), createPopover: vi.fn() },
            handleLeftLike: vi.fn(),
            handleRightLike: vi.fn(),
            handleLeftDislike: vi.fn(),
            handleRightDislike: vi.fn(),
            moveToSpecialFolder: vi.fn(),
            // The special button's tooltip is derived (G3), so the real helper and the
            // shortcut map it reads are part of this method's required context now.
            isTournamentMode: false,
            shortcuts: { compare: { leftSpecial: 'Digit1', rightSpecial: 'Digit2' } },
            keyDisplayName: extractMethod('keyDisplayName'),
            _shortcutSuffix: extractMethod('_shortcutSuffix'),
        };
    }

    it('appends the group into the matching slot, not into a wrapper', () => {
        addMediaOverlayControls.call(ctx(), 'left');

        expect(slots.left.children).toHaveLength(1);
        expect(slots.left.children[0].className).toBe('media-overlay-controls');
        expect(slots.right.children).toHaveLength(0);
    });

    it('orders the buttons zoom, special, like, dislike — Like left of Dislike', () => {
        addMediaOverlayControls.call(ctx(), 'left');

        const classes = slots.left.children[0].children.map((c) => c.className);
        expect(classes).toEqual([
            'control-btn-wrapper',
            'overlay-btn overlay-special-btn',
            'overlay-btn overlay-like-btn',
            'overlay-btn overlay-dislike-btn',
        ]);
    });

    it('replaces a previous group instead of stacking a second one', () => {
        const c = ctx();
        addMediaOverlayControls.call(c, 'left');
        addMediaOverlayControls.call(c, 'left');

        expect(slots.left.children).toHaveLength(1);
    });

    it('no-ops when the slot is absent rather than throwing into the render path', () => {
        globalThis.document.querySelector = () => null;
        expect(() => addMediaOverlayControls.call(ctx(), 'left')).not.toThrow();
    });

    it('disables the special button when no special folder is configured', () => {
        const c = ctx();
        c.customSpecialFolder = null;
        addMediaOverlayControls.call(c, 'left');

        const special = slots.left.children[0].children[1];
        expect(special.disabled).toBe(true);
        expect(special.title).toContain('Settings');
    });

    it("drops the side's old popover before creating the new one", () => {
        const c = ctx();
        addMediaOverlayControls.call(c, 'left');

        const { removePopover, createPopover } = c.zoom;
        expect(removePopover).toHaveBeenCalledWith('left');
        expect(createPopover).toHaveBeenCalledWith('left', expect.anything(), expect.anything());
        expect(removePopover.mock.invocationCallOrder[0]).toBeLessThan(createPopover.mock.invocationCallOrder[0]);
    });
});

describe('displayPredictionBadge — container anchoring (G2)', () => {
    let origDocument, created, displayPredictionBadge;

    beforeEach(() => {
        displayPredictionBadge = extractMethod('displayPredictionBadge');
        created = [];
        origDocument = globalThis.document;
        globalThis.document = {
            getElementById: () => null,
            createElement: () => {
                const el = { id: '', className: '', textContent: '', style: {} };
                created.push(el);
                return el;
            },
            querySelector: () => {
                throw new Error('displayPredictionBadge must not query for a wrapper');
            },
        };
    });

    afterEach(() => {
        globalThis.document = origDocument;
    });

    function ctx() {
        const appended = [];
        return {
            appended,
            mlStats: { isReady: true },
            mediaContainer: { appendChild: (el) => appended.push(el) },
        };
    }

    it.each(['left', 'right', 'single'])('anchors the %s badge to the media container', (position) => {
        const c = ctx();
        displayPredictionBadge.call(c, 0.87, position);

        expect(c.appended).toHaveLength(1);
        expect(c.appended[0].id).toBe(`prediction-badge-${position}`);
    });

    it('renders the score as a whole percentage with a severity class', () => {
        const c = ctx();
        displayPredictionBadge.call(c, 0.87, 'left');

        expect(c.appended[0].textContent).toBe('87%');
        expect(c.appended[0].className).toBe('prediction-badge high');
    });
});

describe('updateSpecialButtonsState tooltips', () => {
    const updateSpecialButtonsState = extractMethod('updateSpecialButtonsState');
    const _shortcutSuffix = extractMethod('_shortcutSuffix');
    const keyDisplayName = extractMethod('keyDisplayName');

    function btn() {
        return { disabled: false, title: '' };
    }

    // Real helper wiring, not a stub: the suffix logic is what these assertions are about.
    function ctxWith({ folder, compareOverrides = {}, singleOverrides = {} } = {}) {
        return {
            customSpecialFolder: folder,
            specialBtn: btn(),
            leftSpecialBtn: btn(),
            rightSpecialBtn: btn(),
            shortcuts: {
                single: Object.assign({ like: 'KeyQ', special: 'Digit1' }, singleOverrides),
                compare: Object.assign({ leftSpecial: 'Digit1', rightSpecial: 'Digit2' }, compareOverrides),
            },
            keyDisplayName,
            _shortcutSuffix,
        };
    }

    it('shows the compare special hotkeys on the left and right buttons', () => {
        const ctx = ctxWith({ folder: 'C:/special' });
        updateSpecialButtonsState.call(ctx);
        expect(ctx.leftSpecialBtn.title).toBe('Move left to special folder (1)');
        expect(ctx.rightSpecialBtn.title).toBe('Move right to special folder (2)');
    });

    // G1 binds single-mode special to Digit1, so the single button carries a suffix too.
    // (Hand-built ctx: these two pass before Task 6 — they replace a test whose premise became
    // false; the RED evidence for the binding is the DEFAULT_SHORTCUTS tests.)
    it('shows the single-mode special hotkey on the single button', () => {
        const ctx = ctxWith({ folder: 'C:/special' });
        updateSpecialButtonsState.call(ctx);
        expect(ctx.specialBtn.title).toBe('Move to special folder (1)');
    });

    it('leaves the single-mode button bare when special is unbound', () => {
        const ctx = ctxWith({ folder: 'C:/special', singleOverrides: { special: null } });
        updateSpecialButtonsState.call(ctx);
        expect(ctx.specialBtn.title).toBe('Move to special folder');
    });

    it('tracks a remapped binding', () => {
        const ctx = ctxWith({ folder: 'C:/special', compareOverrides: { leftSpecial: 'Digit9' } });
        updateSpecialButtonsState.call(ctx);
        expect(ctx.leftSpecialBtn.title).toBe('Move left to special folder (9)');
    });

    it('appends the re-confirm suffix when the special folder is marked (G1 re-pick)', () => {
        const ctx = ctxWith({ folder: 'C:/special' });
        ctx.folderNeedsRegrant = new Set(['special']);
        updateSpecialButtonsState.call(ctx);
        expect(ctx.specialBtn.title).toBe('Move to special folder (1) — folder needs re-confirming (F1)');
        expect(ctx.leftSpecialBtn.title).toBe('Move left to special folder (1) — folder needs re-confirming (F1)');
        expect(ctx.rightSpecialBtn.title).toBe('Move right to special folder (2) — folder needs re-confirming (F1)');
        expect(ctx.specialBtn.disabled).toBe(false);
    });

    it('omits the suffix entirely when no special folder is configured', () => {
        const ctx = ctxWith({ folder: '' });
        updateSpecialButtonsState.call(ctx);
        const configure = 'Configure special folder in Settings (F1)';
        expect(ctx.specialBtn.title).toBe(configure);
        expect(ctx.leftSpecialBtn.title).toBe(configure);
        expect(ctx.rightSpecialBtn.title).toBe(configure);
        expect(ctx.leftSpecialBtn.disabled).toBe(true);
    });
});

describe('updateRatingButtonsState tooltips (G1)', () => {
    const updateRatingButtonsState = extractMethod('updateRatingButtonsState');
    const _shortcutSuffix = extractMethod('_shortcutSuffix');
    const keyDisplayName = extractMethod('keyDisplayName');
    const BUTTONS = ['likeBtn', 'dislikeBtn', 'leftLikeBtn', 'leftDislikeBtn', 'rightLikeBtn', 'rightDislikeBtn'];
    let origDocument;

    beforeEach(() => {
        origDocument = globalThis.document;
        globalThis.document = { getElementById: () => null }; // #folderConfigWarning
    });

    afterEach(() => {
        globalThis.document = origDocument;
    });

    function ctxWith({ folders = true, single = {}, compare = {} } = {}) {
        const ctx = {
            customLikeFolder: folders ? '/liked' : '',
            customDislikeFolder: folders ? '/disliked' : '',
            shortcuts: {
                single: Object.assign({ like: 'KeyQ', dislike: 'KeyW' }, single),
                compare: Object.assign(
                    { leftLike: 'KeyQ', leftDislike: 'KeyW', rightLike: 'KeyE', rightDislike: 'KeyR' },
                    compare
                ),
            },
            areFoldersConfigured,
            _shortcutSuffix,
            _folderStateSuffix: extractMethod('_folderStateSuffix'),
            keyDisplayName,
            updateDislikeSkippedButton: vi.fn(),
        };
        for (const b of BUTTONS) ctx[b] = { disabled: false, title: '' };
        return ctx;
    }

    // G2 final review F12: every refresh point of the rating buttons (init, folder browse/clear,
    // refreshFolderGrants, _refuseUngrantedFolder, the shortcut panel) reaches #dislikeSkippedBtn too.
    it('refreshes #dislikeSkippedBtn as well', () => {
        const ctx = ctxWith();
        updateRatingButtonsState.call(ctx);
        expect(ctx.updateDislikeSkippedButton).toHaveBeenCalledOnce();
    });

    it('shows the real default hotkeys (single mode read "Arrow Up"/"Arrow Down")', () => {
        const ctx = ctxWith();
        updateRatingButtonsState.call(ctx);
        expect(ctx.likeBtn.title).toBe('Like (Q)');
        expect(ctx.dislikeBtn.title).toBe('Dislike (W)');
        expect(ctx.leftLikeBtn.title).toBe('Like Left (Q)');
        expect(ctx.leftDislikeBtn.title).toBe('Dislike Left (W)');
        expect(ctx.rightLikeBtn.title).toBe('Like Right (E)');
        expect(ctx.rightDislikeBtn.title).toBe('Dislike Right (R)');
    });

    it('follows a remap in either mode', () => {
        const ctx = ctxWith({ single: { like: 'KeyT' }, compare: { rightDislike: 'Shift+KeyR' } });
        updateRatingButtonsState.call(ctx);
        expect(ctx.likeBtn.title).toBe('Like (T)');
        expect(ctx.rightDislikeBtn.title).toBe('Dislike Right (Shift+R)');
    });

    it('renders a bare label for an unbound action', () => {
        const ctx = ctxWith({ single: { dislike: null } });
        updateRatingButtonsState.call(ctx);
        expect(ctx.dislikeBtn.title).toBe('Dislike');
    });

    it('keeps the configure-folders tooltip, and disables, when folders are missing', () => {
        const ctx = ctxWith({ folders: false });
        updateRatingButtonsState.call(ctx);
        for (const b of BUTTONS) {
            expect(ctx[b].title, b).toBe('Configure like/dislike folders in Settings (F1)');
            expect(ctx[b].disabled, b).toBe(true);
        }
    });

    // G1 re-pick: a saved folder main has not granted keeps its buttons enabled (a click explains
    // the refusal) and says so in the title, on that list's buttons only.
    it('appends the re-confirm suffix to the marked list only', () => {
        const ctx = ctxWith();
        ctx.folderNeedsRegrant = new Set(['like']);
        updateRatingButtonsState.call(ctx);
        expect(ctx.likeBtn.title).toBe('Like (Q) — folder needs re-confirming (F1)');
        expect(ctx.leftLikeBtn.title).toBe('Like Left (Q) — folder needs re-confirming (F1)');
        expect(ctx.rightLikeBtn.title).toBe('Like Right (E) — folder needs re-confirming (F1)');
        expect(ctx.dislikeBtn.title).toBe('Dislike (W)');
        expect(ctx.leftDislikeBtn.title).toBe('Dislike Left (W)');
        expect(ctx.likeBtn.disabled).toBe(false);
    });

    it('says a folder on an absent drive is not reachable (review M-b)', () => {
        const ctx = ctxWith();
        ctx.folderUnreachable = new Set(['dislike']);
        updateRatingButtonsState.call(ctx);
        expect(ctx.dislikeBtn.title).toBe('Dislike (W) — folder not reachable');
        expect(ctx.likeBtn.title).toBe('Like (Q)');
    });
});

// G1 cache trace: the hash cache lives in the media folder, so its values are untrusted. They feed
// calculateHammingDistance's loop bound (hash.length) on the main thread and in the sorting
// worker: an object with a huge `length` passed its guard and spun the loop forever.
describe('loadHashCache keeps only well-formed hashes (G1)', () => {
    const loadHashCache = extractAsyncMethod('loadHashCache');
    let origWindow;

    beforeEach(() => {
        origWindow = globalThis.window;
    });

    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('drops non-string, non-binary and oversized values, keeping real hashes', async () => {
        const good = '01'.repeat(128);
        const cache = {
            'a.jpg': good,
            'b.jpg': { length: 1e300 },
            'c.jpg': 1e300,
            'd.jpg': ['0', '1'],
            'e.jpg': '<b data-probe="1">7</b>',
            'f.jpg': '0'.repeat(5000),
            'g.jpg': '',
            'h.jpg': null,
        };
        globalThis.window = {
            electronAPI: {
                readFolderCache: vi.fn(async () => JSON.stringify(cache)),
                path: { join: (a, b) => `${a}/${b}` },
            },
        };
        const ctx = { baseFolderPath: '/f', perceptualHashes: new Map() };
        const count = await loadHashCache.call(ctx);
        expect([...ctx.perceptualHashes.entries()]).toEqual([['/f/a.jpg', good]]);
        expect(count).toBe(1);
    });
});

// G2 PR 1 (spec § 6.4): the hash and sort cache I/O names its folder, so a run that outlives its folder
// can never read one folder's cache into another or write one folder's entries into another's file.
describe('folder-explicit cache I/O (G2 PR 1, T3)', () => {
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('loadHashCache loads nothing when the folder changed during the read', async () => {
        const loadHashCache = extractAsyncMethod('loadHashCache');
        const before = new Map([['/g/x.jpg', '0101']]);
        const ctx = { baseFolderPath: '/f', perceptualHashes: before };
        globalThis.window = {
            electronAPI: {
                readFolderCache: vi.fn(async () => {
                    ctx.baseFolderPath = '/g';
                    return JSON.stringify({ 'a.jpg': '0101' });
                }),
                path: { join: (a, b) => `${a}/${b}` },
            },
        };
        const count = await loadHashCache.call(ctx, '/f');
        expect(ctx.perceptualHashes).toBe(before);
        expect([...ctx.perceptualHashes.entries()]).toEqual([['/g/x.jpg', '0101']]);
        expect(count).toBe(0);
    });

    it('saveHashCache writes nothing for a folder that is no longer open', async () => {
        const saveHashCache = extractAsyncMethod('saveHashCache');
        const writeFolderCache = vi.fn(async () => ({ success: true }));
        globalThis.window = {
            electronAPI: {
                writeFolderCache,
                path: { join: (a, b) => `${a}/${b}`, basename: (p) => p.split('/').pop() },
            },
        };
        const ctx = {
            baseFolderPath: '/f',
            perceptualHashes: new Map([['/f/a.jpg', '0101']]),
            showNotification: vi.fn(),
        };
        await saveHashCache.call(ctx, '/old');
        expect(writeFolderCache).not.toHaveBeenCalled();
    });

    it('saveSortCache reads and writes the folder it was given', async () => {
        const saveSortCache = extractAsyncMethod('saveSortCache');
        const ctx = { baseFolderPath: '/f', showNotification: vi.fn() };
        const readFolderCache = vi.fn(async () => {
            ctx.baseFolderPath = '/g';
            return null;
        });
        const writeFolderCache = vi.fn(async () => ({ success: true }));
        globalThis.window = {
            electronAPI: { readFolderCache, writeFolderCache, path: { basename: (p) => p.split('/').pop() } },
        };
        await saveSortCache.call(ctx, 'vptree', ['/f/a.jpg', '/f/b.jpg'], '/f/a.jpg', '/f');
        expect(readFolderCache).toHaveBeenCalledWith('/f', 'sort');
        expect(writeFolderCache).toHaveBeenCalledOnce();
        expect(writeFolderCache.mock.calls[0][0]).toBe('/f');
    });

    // M4: loadSortCache names its folder like the others, and returns nothing once that folder is no longer open.
    it('loadSortCache reads the folder it was given and returns nothing when the folder changed during the read', async () => {
        const loadSortCache = extractAsyncMethod('loadSortCache');
        const entry = { algorithm: 'vptree', sortedPaths: ['a.jpg'] };
        const ctx = { baseFolderPath: '/f' };
        const readFolderCache = vi.fn(async () => JSON.stringify({ vptree: entry }));
        globalThis.window = { electronAPI: { readFolderCache } };

        expect(await loadSortCache.call(ctx, 'vptree', '/f')).toEqual(entry);
        expect(readFolderCache).toHaveBeenCalledWith('/f', 'sort');

        readFolderCache.mockImplementationOnce(async () => {
            ctx.baseFolderPath = '/g';
            return JSON.stringify({ vptree: entry });
        });
        expect(await loadSortCache.call(ctx, 'vptree', '/f')).toBeNull();
    });
});

// PR #85 follow-up #17: .sort_cache.json is folder content, so its JSON may parse to anything. A non-object used to
// drop the save silently ([] stringifies without the property) or throw on the assignment (null, a string).
describe('the sort cache treats a non-object file as empty (PR #85 #17)', () => {
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    function useDisk(onDisk) {
        const writeFolderCache = vi.fn(async () => ({ success: true }));
        globalThis.window = {
            electronAPI: {
                readFolderCache: vi.fn(async () => onDisk),
                writeFolderCache,
                path: { basename: (p) => p.split('/').pop() },
            },
        };
        return writeFolderCache;
    }

    it.each([['[]'], ['null'], ['"x"']])('saveSortCache over %s on disk writes { vptree: ... }', async (onDisk) => {
        const saveSortCache = extractAsyncMethod('saveSortCache');
        const writeFolderCache = useDisk(onDisk);
        const ctx = { baseFolderPath: '/f', showNotification: vi.fn() };
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            await saveSortCache.call(ctx, 'vptree', ['/f/a.jpg', '/f/b.jpg'], '/f/a.jpg', '/f');
        } finally {
            errorSpy.mockRestore();
        }
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(writeFolderCache).toHaveBeenCalledOnce();
        const written = JSON.parse(writeFolderCache.mock.calls[0][2]);
        expect(Object.keys(written)).toEqual(['vptree']);
        expect(written.vptree).toMatchObject({
            algorithm: 'vptree',
            sortedPaths: ['a.jpg', 'b.jpg'],
            startFile: 'a.jpg',
        });
    });

    it("saveSortCache keeps another algorithm's entry", async () => {
        const saveSortCache = extractAsyncMethod('saveSortCache');
        const mst = { algorithm: 'mst', sortedPaths: ['b.jpg'] };
        const writeFolderCache = useDisk(JSON.stringify({ mst }));
        const ctx = { baseFolderPath: '/f', showNotification: vi.fn() };
        await saveSortCache.call(ctx, 'vptree', ['/f/a.jpg'], null, '/f');
        expect(JSON.parse(writeFolderCache.mock.calls[0][2]).mst).toEqual(mst);
    });

    it('deleteSortCache with null on disk does not throw, warns nothing and writes nothing', async () => {
        const deleteSortCache = extractAsyncMethod('deleteSortCache');
        const writeFolderCache = useDisk('null');
        const ctx = { baseFolderPath: '/f', showNotification: vi.fn() };
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        let errors;
        try {
            await deleteSortCache.call(ctx, 'vptree', '/f');
            errors = errorSpy.mock.calls.length;
        } finally {
            errorSpy.mockRestore();
        }
        expect(errors).toBe(0);
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(writeFolderCache).not.toHaveBeenCalled();
    });
});

// F5: read-folder-cache returns null for ANY read error, so an unreadable .hash_cache.json looks missing. A save
// that wrote only the in-memory hashes would then overwrite the whole file with a partial set. saveHashCache
// merges into what the file holds (memory wins), keeping only the well-formed values loadHashCache would keep.
describe('saveHashCache merges into the file it writes (G2 PR 1, F5)', () => {
    const saveHashCache = extractAsyncMethod('saveHashCache');
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    async function save(existing, memory) {
        const readFolderCache = vi.fn(async () => existing);
        const writeFolderCache = vi.fn(async () => ({ success: true }));
        globalThis.window = {
            electronAPI: {
                readFolderCache,
                writeFolderCache,
                path: { join: (a, b) => `${a}/${b}`, basename: (p) => p.split('/').pop() },
            },
        };
        // No load marked the folder merged (#20), so the save reads and merges the file.
        const ctx = {
            baseFolderPath: '/f',
            perceptualHashes: new Map(memory),
            _hashCacheMergedFolder: null,
            showNotification: vi.fn(),
        };
        await saveHashCache.call(ctx, '/f');
        expect(readFolderCache).toHaveBeenCalledWith('/f', 'hash');
        expect(writeFolderCache).toHaveBeenCalledOnce();
        expect(writeFolderCache.mock.calls[0].slice(0, 2)).toEqual(['/f', 'hash']);
        expect(ctx.showNotification).not.toHaveBeenCalled();
        return JSON.parse(writeFolderCache.mock.calls[0][2]);
    }

    it('keeps the entries on disk, overlaid by memory', async () => {
        const written = await save(JSON.stringify({ 'x.jpg': '0001', 'y.jpg': '0010' }), [
            ['/f/y.jpg', '1110'],
            ['/f/z.jpg', '0100'],
        ]);
        expect(written).toEqual({ 'x.jpg': '0001', 'y.jpg': '1110', 'z.jpg': '0100' });
    });

    it.each([
        ['the read returns null', null],
        ['the file is not valid JSON', '{"x.jpg": "00'],
        ['the file is not an object', '["0001"]'],
    ])('writes memory only when %s', async (_l, existing) => {
        const written = await save(existing, [['/f/z.jpg', '0100']]);
        expect(written).toEqual({ 'z.jpg': '0100' });
    });

    it('drops an existing value loadHashCache would reject', async () => {
        const existing = {
            'ok.jpg': '0101',
            'two.jpg': '2',
            'long.jpg': '0'.repeat(5000),
            'obj.jpg': { length: 1e300 },
            'empty.jpg': '',
        };
        const written = await save(JSON.stringify(existing), [['/f/z.jpg', '0100']]);
        expect(written).toEqual({ 'ok.jpg': '0101', 'z.jpg': '0100' });
    });
});

// PR #85 follow-up #20: the merge re-read, re-parsed and re-merged the whole file on every save (24 saves on a cold
// 24k-file run, 88.7 MB written). It runs once per folder now, and its result stays in memory.
describe('saveHashCache merges once per folder (PR #85 #20)', () => {
    const saveHashCache = extractAsyncMethod('saveHashCache');
    const loadHashCache = extractAsyncMethod('loadHashCache');
    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    function useDisk(readImpl) {
        const api = {
            readFolderCache: vi.fn(readImpl),
            writeFolderCache: vi.fn(async () => ({ success: true })),
            path: { join: (a, b) => `${a}/${b}`, basename: (p) => p.split('/').pop() },
        };
        globalThis.window = { electronAPI: api };
        return api;
    }
    const hashCtx = (memory = []) => ({
        baseFolderPath: '/f',
        perceptualHashes: new Map(memory),
        _hashCacheMergedFolder: null,
        showNotification: vi.fn(),
    });

    it('after a successful load, two saves never read the file', async () => {
        const api = useDisk(async () => JSON.stringify({ 'x.jpg': '0001' }));
        const ctx = hashCtx();
        await loadHashCache.call(ctx, '/f');
        expect(ctx._hashCacheMergedFolder).toBe('/f');
        api.readFolderCache.mockClear();
        ctx.perceptualHashes.set('/f/y.jpg', '0010');
        await saveHashCache.call(ctx, '/f');
        await saveHashCache.call(ctx, '/f');
        expect(api.readFolderCache).not.toHaveBeenCalled();
        expect(api.writeFolderCache).toHaveBeenCalledTimes(2);
        expect(JSON.parse(api.writeFolderCache.mock.calls[1][2])).toEqual({ 'x.jpg': '0001', 'y.jpg': '0010' });
    });

    it('after a null load, the first save reads and merges into memory; the second does not read', async () => {
        const api = useDisk(async () => null);
        const ctx = hashCtx();
        await loadHashCache.call(ctx, '/f');
        expect(ctx._hashCacheMergedFolder).toBeNull();
        // The file is readable again by the first save (a transient read error at load).
        api.readFolderCache.mockReset();
        api.readFolderCache.mockImplementation(async () => JSON.stringify({ 'x.jpg': '0001', 'y.jpg': '1111' }));
        ctx.perceptualHashes.set('/f/y.jpg', '0010');
        await saveHashCache.call(ctx, '/f');
        expect(api.readFolderCache).toHaveBeenCalledOnce();
        expect(JSON.parse(api.writeFolderCache.mock.calls[0][2])).toEqual({ 'x.jpg': '0001', 'y.jpg': '0010' });
        // The disk-only entry reached memory, joined to its full path; memory won for y.
        expect([...ctx.perceptualHashes.entries()]).toEqual([
            ['/f/y.jpg', '0010'],
            ['/f/x.jpg', '0001'],
        ]);
        expect(ctx._hashCacheMergedFolder).toBe('/f');

        await saveHashCache.call(ctx, '/f');
        expect(api.readFolderCache).toHaveBeenCalledOnce();
        expect(JSON.parse(api.writeFolderCache.mock.calls[1][2])).toEqual({ 'x.jpg': '0001', 'y.jpg': '0010' });
    });

    it("a folder change during the merge's read leaves the new folder's map alone and still writes the merge", async () => {
        const ctx = hashCtx([['/f/y.jpg', '0010']]);
        const newMap = new Map([['/g/q.jpg', '0110']]);
        const api = useDisk(async () => {
            ctx.baseFolderPath = '/g'; // loadFolder for /g, during the read
            ctx.perceptualHashes = newMap;
            return JSON.stringify({ 'x.jpg': '0001' });
        });
        await saveHashCache.call(ctx, '/f');
        expect(ctx.perceptualHashes).toBe(newMap);
        expect([...newMap.entries()]).toEqual([['/g/q.jpg', '0110']]);
        expect(ctx._hashCacheMergedFolder).toBeNull();
        expect(api.writeFolderCache).toHaveBeenCalledOnce();
        expect(api.writeFolderCache.mock.calls[0][0]).toBe('/f');
        expect(JSON.parse(api.writeFolderCache.mock.calls[0][2])).toEqual({ 'x.jpg': '0001', 'y.jpg': '0010' });
    });

    it('a load that went stale leaves the marker as it was', async () => {
        const ctx = hashCtx();
        ctx._hashCacheMergedFolder = '/g';
        useDisk(async () => {
            ctx.baseFolderPath = '/g';
            return JSON.stringify({ 'x.jpg': '0001' });
        });
        await loadHashCache.call(ctx, '/f');
        expect(ctx._hashCacheMergedFolder).toBe('/g');
    });
});

describe('enterTournamentMode resume validation (G1)', () => {
    const enterTournamentMode = extractAsyncMethod('enterTournamentMode');
    let origWindow;

    beforeEach(() => {
        origWindow = globalThis.window;
    });

    afterEach(() => {
        globalThis.window = origWindow;
    });

    function ctxWith(state, loadable) {
        globalThis.window = {
            electronAPI: {
                readTournamentState: vi.fn(async () => ({ success: true, state })),
                logError: vi.fn(),
            },
        };
        return {
            restoreOriginalOrderForTournament: vi.fn(),
            tournament: { engine: null, isLoadableState: vi.fn(() => loadable), waitForWriteTo: vi.fn(async () => {}) },
            baseFolderPath: '/f',
            mediaFiles: [{ path: '/f/a.jpg' }, { path: '/f/b.jpg' }],
            _logSlowPhase: vi.fn(),
            showTournamentContinuePrompt: vi.fn(),
            showTournamentConfigModal: vi.fn(),
            showNotification: vi.fn(),
            _tournamentEntering: null,
            _setModeHighlight: vi.fn(),
            _endTournamentEntry: extractMethod('_endTournamentEntry'),
        };
    }

    it('treats a saved tournament that fails validation as absent: one notice, then a fresh start', async () => {
        const state = { version: 2, gamesPlayed: '<b data-probe="1">7</b>' };
        const ctx = ctxWith(state, false);
        await enterTournamentMode.call(ctx);
        expect(ctx.tournament.isLoadableState).toHaveBeenCalledWith(state);
        expect(ctx.showTournamentContinuePrompt).not.toHaveBeenCalled();
        expect(ctx.showTournamentConfigModal).toHaveBeenCalledTimes(1);
        // Start will overwrite it: the note stays until closed (PR #104, the owner's ruling after review round 5).
        expect(ctx.showNotification).toHaveBeenCalledWith(
            "Saved tournament couldn't be read — starting fresh",
            'info',
            {
                sticky: true,
            }
        );
    });

    it('still offers a saved tournament that validates', async () => {
        const state = { version: 2 };
        const ctx = ctxWith(state, true);
        await enterTournamentMode.call(ctx);
        expect(ctx.showTournamentContinuePrompt).toHaveBeenCalledWith(state, ['/f/a.jpg', '/f/b.jpg']);
        expect(ctx.showTournamentConfigModal).not.toHaveBeenCalled();
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });
});

describe('re-pick marks for folders saved before grants (G1)', () => {
    const refreshFolderGrants = extractAsyncMethod('refreshFolderGrants');
    const _refuseIfNeedsRegrant = extractMethod('_refuseIfNeedsRegrant');
    const _regrantListText = extractMethod('_regrantListText');
    let origWindow;

    beforeEach(() => {
        origWindow = globalThis.window;
    });

    afterEach(() => {
        globalThis.window = origWindow;
    });

    function ctxWith({
        like = '/liked',
        dislike = '/disliked',
        special = '',
        status = async (paths) => paths.map(() => false),
    } = {}) {
        const getGrantStatus = vi.fn(status);
        globalThis.window = { electronAPI: { getGrantStatus, logError: vi.fn() } };
        return {
            customLikeFolder: like,
            customDislikeFolder: dislike,
            customSpecialFolder: special,
            folderNeedsRegrant: new Set(),
            folderUnreachable: new Set(),
            _grantRefreshGen: 0,
            showNotification: vi.fn(),
            updateRatingButtonsState: vi.fn(),
            updateSpecialButtonsState: vi.fn(),
            _regrantListText,
            refreshFolderGrants, // re-asks itself after a stale reply
            getGrantStatus,
        };
    }

    it('marks only the saved folders main has not granted, and skips empty settings', async () => {
        const ctx = ctxWith({ status: async () => [false, true] });
        await refreshFolderGrants.call(ctx);
        expect(ctx.getGrantStatus).toHaveBeenCalledWith(['/liked', '/disliked']);
        expect([...ctx.folderNeedsRegrant]).toEqual(['like']);
        expect(ctx.updateRatingButtonsState).toHaveBeenCalled();
        expect(ctx.updateSpecialButtonsState).toHaveBeenCalled();
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    it('clears a mark once main grants the folder', async () => {
        const ctx = ctxWith({ status: async () => [true, true] });
        ctx.folderNeedsRegrant.add('like');
        await refreshFolderGrants.call(ctx);
        expect(ctx.folderNeedsRegrant.size).toBe(0);
    });

    it('asks nothing and clears the marks when no folder is saved', async () => {
        const ctx = ctxWith({ like: '', dislike: '' });
        ctx.folderNeedsRegrant.add('special');
        await refreshFolderGrants.call(ctx, { notify: true });
        expect(ctx.getGrantStatus).not.toHaveBeenCalled();
        expect(ctx.folderNeedsRegrant.size).toBe(0);
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    it('with notify, shows one notice naming every marked folder', async () => {
        const ctx = ctxWith({ special: '/special', status: async () => [false, false, false] });
        await refreshFolderGrants.call(ctx, { notify: true });
        expect(ctx.showNotification).toHaveBeenCalledTimes(1);
        expect(ctx.showNotification).toHaveBeenCalledWith(
            'Re-confirm your like, dislike and special folders in Settings (F1) — click Browse and pick each again (security update)',
            'warning'
        );
    });

    it('with notify, words the notice for a single folder', async () => {
        const ctx = ctxWith({ status: async () => [false, true] });
        await refreshFolderGrants.call(ctx, { notify: true });
        expect(ctx.showNotification).toHaveBeenCalledWith(
            'Re-confirm your like folder in Settings (F1) — click Browse and pick it again (security update)',
            'warning'
        );
    });

    it('with notify, stays silent when every saved folder is granted', async () => {
        const ctx = ctxWith({ status: async () => [true, true] });
        await refreshFolderGrants.call(ctx, { notify: true });
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    // Review M-c: dropping the stale reply lost the OTHER folders' marks and the startup notice for
    // the session when the first query was slow (realpath on an offline network path) and the
    // user re-picked one folder meanwhile. The reply is now replaced by a fresh query.
    it('asks again when a folder setting changed while the query was in flight', async () => {
        let release;
        const replies = [() => new Promise((r) => (release = r)), async () => [true, false]];
        const ctx = ctxWith({ status: () => replies.shift()() });
        const pending = refreshFolderGrants.call(ctx, { notify: true });
        ctx._grantRefreshGen++; // the user re-picked the like folder while the query was in flight
        release([false, false]); // describes the settings from before the re-pick
        await pending;
        expect(ctx.getGrantStatus).toHaveBeenCalledTimes(2);
        expect([...ctx.folderNeedsRegrant]).toEqual(['dislike']);
        expect(ctx.showNotification).toHaveBeenCalledTimes(1);
        expect(ctx.showNotification).toHaveBeenCalledWith(
            'Re-confirm your dislike folder in Settings (F1) — click Browse and pick it again (security update)',
            'warning'
        );
    });

    it('keeps the marks, logs, and resolves when main refuses the query', async () => {
        const ctx = ctxWith({ status: async () => null });
        ctx.folderNeedsRegrant.add('dislike');
        await expect(refreshFolderGrants.call(ctx, { notify: true })).resolves.toBeUndefined();
        expect([...ctx.folderNeedsRegrant]).toEqual(['dislike']);
        expect(globalThis.window.electronAPI.logError).toHaveBeenCalled();
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    it('resolves, keeping the marks, when the query throws', async () => {
        const ctx = ctxWith({
            status: async () => {
                throw new Error('ipc gone');
            },
        });
        ctx.folderNeedsRegrant.add('like');
        await expect(refreshFolderGrants.call(ctx)).resolves.toBeUndefined();
        expect([...ctx.folderNeedsRegrant]).toEqual(['like']);
    });

    it('refuses a move to a marked folder with the exact notice', () => {
        const ctx = { folderNeedsRegrant: new Set(['like']), showNotification: vi.fn(), _regrantListText };
        expect(_refuseIfNeedsRegrant.call(ctx, ['like'], 'move')).toBe(true);
        expect(ctx.showNotification).toHaveBeenCalledWith(
            'Re-confirm your like folder in Settings (F1) before moving files there',
            'warning'
        );
    });

    it('names only the marked folders among those asked about, in like/dislike/special order', () => {
        const ctx = {
            folderNeedsRegrant: new Set(['dislike', 'like', 'special']),
            showNotification: vi.fn(),
            _regrantListText,
        };
        expect(_refuseIfNeedsRegrant.call(ctx, ['dislike', 'like', 'dislike'], 'sort')).toBe(true);
        expect(ctx.showNotification).toHaveBeenCalledWith(
            'Re-confirm your like and dislike folders in Settings (F1) before using the AI sort',
            'warning'
        );
    });

    it('lets an unmarked folder through silently', () => {
        const ctx = { folderNeedsRegrant: new Set(['special']), showNotification: vi.fn(), _regrantListText };
        expect(_refuseIfNeedsRegrant.call(ctx, ['like', 'dislike'], 'move')).toBe(false);
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    // Review M-b: a granted folder on an absent drive is 'unreachable', not "needs re-confirming".
    it('marks an unreachable folder apart from the re-confirm marks, with no security-update notice', async () => {
        const ctx = ctxWith({ status: async () => ['unreachable', true] });
        ctx.folderUnreachable = new Set();
        await refreshFolderGrants.call(ctx, { notify: true });
        expect([...ctx.folderNeedsRegrant]).toEqual([]);
        expect([...ctx.folderUnreachable]).toEqual(['like']);
        expect(ctx.showNotification).not.toHaveBeenCalled();
    });

    it('refuses a move to an unreachable folder, and re-checks so the next press works', () => {
        const ctx = {
            folderNeedsRegrant: new Set(),
            folderUnreachable: new Set(['like']),
            showNotification: vi.fn(),
            refreshFolderGrants: vi.fn(async () => {}),
            _regrantListText,
        };
        expect(_refuseIfNeedsRegrant.call(ctx, ['like'], 'move')).toBe(true);
        expect(ctx.showNotification).toHaveBeenCalledWith(
            "Your like folder isn't reachable — check that its drive is connected",
            'warning'
        );
        expect(ctx.refreshFolderGrants).toHaveBeenCalledTimes(1);
    });

    it('words the unreachable notice for several folders', () => {
        const ctx = {
            folderNeedsRegrant: new Set(),
            folderUnreachable: new Set(['like', 'dislike']),
            showNotification: vi.fn(),
            refreshFolderGrants: vi.fn(async () => {}),
            _regrantListText,
        };
        expect(_refuseIfNeedsRegrant.call(ctx, ['like', 'dislike'], 'sort')).toBe(true);
        expect(ctx.showNotification).toHaveBeenCalledWith(
            "Your like and dislike folders aren't reachable — check that their drives are connected",
            'warning'
        );
    });
});

describe('forceVideoCleanup releases only its own video (G1 D5)', () => {
    const forceVideoCleanup = extractAsyncMethod('forceVideoCleanup');
    let origWindow;

    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = {}; // the method probes window.gc
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        globalThis.window = origWindow;
    });

    function fakeVideo() {
        return {
            tagName: 'VIDEO',
            parentNode: {},
            currentTime: 3,
            pause: vi.fn(),
            load: vi.fn(),
            removeAttribute: vi.fn(),
            removeEventListener: vi.fn(),
            remove: vi.fn(),
        };
    }

    it('nulls currentMedia when it is still the video it cleaned', async () => {
        const video = fakeVideo();
        const ctx = { currentMedia: video, videoEventListeners: [], isBeingCleaned: false };
        const done = forceVideoCleanup.call(ctx);
        await vi.advanceTimersByTimeAsync(100);
        await done;
        expect(ctx.currentMedia).toBeNull();
        expect(video.remove).toHaveBeenCalledOnce();
        expect(ctx.isBeingCleaned).toBe(false);
    });

    // The held-Like end state (spec F3): a render installs the next media during the 100 ms wait.
    it('leaves alone a currentMedia that a render installed during its wait', async () => {
        const video = fakeVideo();
        const next = { tagName: 'IMG' };
        const ctx = { currentMedia: video, videoEventListeners: [], isBeingCleaned: false };
        const done = forceVideoCleanup.call(ctx);
        ctx.currentMedia = next;
        await vi.advanceTimersByTimeAsync(100);
        await done;
        expect(ctx.currentMedia).toBe(next);
        expect(video.remove).toHaveBeenCalledOnce();
    });
});

// checkFolderExists / moveFile park on a gate, so a test can start a second call while the first
// is mid-await — the exact window a held key or a double-tap used to hit. drain() keeps opening the
// gate (each awaited IPC step parks on a fresh waiter; some methods also sleep between steps) until
// every given call has settled.
function gatedApi({ moveResult } = {}) {
    const waiters = [];
    const gate = () => new Promise((resolve) => waiters.push(resolve));
    const api = {
        path: { basename: (p) => p.split('/').pop() },
        checkFolderExists: vi.fn(async () => {
            await gate();
            return true;
        }),
        moveFile: vi.fn(async ({ targetFolder, fileName }) => {
            await gate();
            return moveResult ?? { success: true, targetPath: `${targetFolder}/${fileName}` };
        }),
    };
    const drain = async (...calls) => {
        let settled = false;
        Promise.allSettled(calls).then(() => {
            settled = true;
        });
        for (let i = 0; i < 400 && !settled; i++) {
            waiters.splice(0).forEach((resolve) => resolve());
            await new Promise((r) => setTimeout(r, 5));
        }
        return Promise.all(calls);
    };
    return { api, drain };
}

const IN_FLIGHT_NOTICE = 'A move is still in progress — press Undo again in a moment';

describe('_fileOpInFlight — one file action at a time (G1)', () => {
    const moveCurrentFile = extractAsyncMethod('moveCurrentFile');
    const moveToSpecialFolder = extractAsyncMethod('moveToSpecialFolder');
    const handleCancel = withUndoHelpers(extractAsyncMethod('handleCancel'));
    const nextMedia = extractMethod('nextMedia');
    const previousMedia = extractMethod('previousMedia');

    const previousLike = () => ({
        fileName: 'z.jpg',
        originalPath: '/f/z.jpg',
        newPath: '/liked/z.jpg',
        fileSize: 10,
        fileType: 'image/jpeg',
        actionType: 'like',
        mlFeatures: null,
    });

    function guardCtx(overrides = {}) {
        return {
            likeOrSkip: new LikeOrSkip.SkipTracker(),
            _fileOpInFlight: false,
            isLoading: false,
            mediaNavigationInProgress: false,
            isCompareMode: false,
            isTournamentMode: false,
            isSortedByPrediction: false,
            isMlEnabled: false,
            mlWorker: null,
            currentMedia: null,
            mediaFiles: [
                { name: 'a.jpg', path: '/f/a.jpg', size: 10, type: 'image/jpeg' },
                { name: 'b.jpg', path: '/f/b.jpg', size: 10, type: 'image/jpeg' },
                { name: 'c.jpg', path: '/f/c.jpg', size: 10, type: 'image/jpeg' },
            ],
            currentIndex: 0,
            moveHistory: [],
            baseFolderPath: '/f',
            customLikeFolder: '/liked',
            customDislikeFolder: '/disliked',
            customSpecialFolder: '/special',
            showRatingConfirmations: false,
            featureCache: new Map(),
            areFoldersConfigured: () => true,
            _refuseIfNeedsRegrant: () => false,
            _followRestoredFile: extractMethod('_followRestoredFile'), // PR #78 review #2
            getCombinedFeatures: () => null,
            _bulkPairKeysReferencing: () => [],
            _captureUndoFields: extractMethod('_captureUndoFields'),
            _tournamentPromptOpen: () => false,
            perceptualHashes: new Map(), // the move sites stash a hash from it (PR #85 review #4)
            predictionScores: new Map(), // and a score and a label (G3 member 3)
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            removeFileFromList: vi.fn(function (p) {
                this.mediaFiles = this.mediaFiles.filter((f) => f.path !== p);
            }),
            restoreFeatureCachesFromHistory: vi.fn(),
            requestPredictionScores: vi.fn(),
            signalUserActivity: vi.fn(),
            updateFolderInfo: vi.fn(),
            showMedia: vi.fn(async () => {}),
            showNotification: vi.fn(),
            showError: vi.fn(),
            showFolderCreationDialog: vi.fn(async () => false),
            showEmptyStateWithUndo: vi.fn(),
            showDropZone: vi.fn(),
            ...overrides,
        };
    }

    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('moveCurrentFile holds the flag from before its first await until it settles', async () => {
        const { api, drain } = gatedApi();
        globalThis.window = { electronAPI: api };
        const ctx = guardCtx();
        const like = moveCurrentFile.call(ctx, 'like');
        expect(ctx._fileOpInFlight).toBe(true);
        await drain(like);
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it("a second moveCurrentFile during the first one's awaits never reaches moveFile", async () => {
        const { api, drain } = gatedApi();
        globalThis.window = { electronAPI: api };
        const ctx = guardCtx();
        const first = moveCurrentFile.call(ctx, 'like');
        const second = moveCurrentFile.call(ctx, 'like');
        await drain(first, second);
        expect(api.moveFile).toHaveBeenCalledTimes(1);
        expect(ctx.moveHistory).toHaveLength(1);
        expect(ctx.showError).not.toHaveBeenCalled();
    });

    it('moveCurrentFile releases the flag after a failed move', async () => {
        const { api, drain } = gatedApi({ moveResult: { success: false, error: 'ENOENT' } });
        globalThis.window = { electronAPI: api };
        const ctx = guardCtx();
        await drain(moveCurrentFile.call(ctx, 'like'));
        expect(ctx.showError).toHaveBeenCalledWith('Failed to move file: ENOENT');
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it('moveCurrentFile releases the flag after an early return inside the guarded section', async () => {
        const { api, drain } = gatedApi();
        api.checkFolderExists = vi.fn(async () => false); // → creation dialog, declined
        globalThis.window = { electronAPI: api };
        const ctx = guardCtx();
        await drain(moveCurrentFile.call(ctx, 'like'));
        expect(ctx.showFolderCreationDialog).toHaveBeenCalledOnce();
        expect(api.moveFile).not.toHaveBeenCalled();
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it("a second single-mode moveToSpecialFolder during the first one's awaits never reaches moveFile", async () => {
        const { api, drain } = gatedApi();
        globalThis.window = { electronAPI: api };
        const ctx = guardCtx();
        const first = moveToSpecialFolder.call(ctx);
        const second = moveToSpecialFolder.call(ctx);
        await drain(first, second);
        expect(api.moveFile).toHaveBeenCalledTimes(1);
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it('moveToSpecialFolder is refused while a like is in flight', async () => {
        const { api, drain } = gatedApi();
        globalThis.window = { electronAPI: api };
        const ctx = guardCtx();
        const like = moveCurrentFile.call(ctx, 'like');
        const special = moveToSpecialFolder.call(ctx);
        await drain(like, special);
        expect(api.moveFile).toHaveBeenCalledTimes(1);
        expect(api.moveFile.mock.calls[0][0].targetFolder).toBe('/liked');
    });

    it('handleCancel refuses with a notice while a move is in flight — even with an empty history', async () => {
        const { api } = gatedApi();
        globalThis.window = { electronAPI: api };
        const ctx = guardCtx({ _fileOpInFlight: true });
        await handleCancel.call(ctx);
        expect(ctx.showNotification).toHaveBeenCalledWith(IN_FLIGHT_NOTICE, 'info');
        expect(ctx.showNotification).not.toHaveBeenCalledWith('No moves to undo', 'error');
        expect(api.moveFile).not.toHaveBeenCalled();
    });

    it('an undo pressed during a like does not reverse the previous move', async () => {
        const { api, drain } = gatedApi();
        globalThis.window = { electronAPI: api };
        const ctx = guardCtx({ moveHistory: [previousLike()] });
        const like = moveCurrentFile.call(ctx, 'like');
        const undo = handleCancel.call(ctx);
        await drain(like, undo);
        expect(api.moveFile).toHaveBeenCalledTimes(1); // the like only
        expect(ctx.moveHistory.map((m) => m.fileName)).toEqual(['z.jpg', 'a.jpg']);
        expect(ctx.showNotification).toHaveBeenCalledWith(IN_FLIGHT_NOTICE, 'info');
    });

    it('handleCancel holds the flag during its own restore, so a like pressed then is refused', async () => {
        const { api, drain } = gatedApi();
        globalThis.window = { electronAPI: api };
        const ctx = guardCtx({ moveHistory: [previousLike()] });
        const undo = handleCancel.call(ctx);
        expect(ctx._fileOpInFlight).toBe(true);
        const like = moveCurrentFile.call(ctx, 'like');
        await drain(undo, like);
        expect(api.moveFile).toHaveBeenCalledTimes(1); // the restore only
        expect(api.moveFile.mock.calls[0][0].sourcePath).toBe('/liked/z.jpg');
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it('handleCancel releases the flag after a failed restore', async () => {
        const { api, drain } = gatedApi({ moveResult: { success: false, error: 'EBUSY' } });
        globalThis.window = { electronAPI: api };
        const ctx = guardCtx({ moveHistory: [previousLike()] });
        await drain(handleCancel.call(ctx));
        expect(ctx.showError).toHaveBeenCalledWith('Failed to undo move: EBUSY');
        expect(ctx.moveHistory).toHaveLength(1); // pushed back
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it('nextMedia and previousMedia do not move while a file action is in flight', () => {
        const ctx = guardCtx({ _fileOpInFlight: true, currentIndex: 1 });
        nextMedia.call(ctx);
        previousMedia.call(ctx);
        expect(ctx.currentIndex).toBe(1);
        expect(ctx.showMedia).not.toHaveBeenCalled();
    });
});

describe('_fileOpInFlight — compare pair moves and bulk rating (G1)', () => {
    const moveComparePair = extractAsyncMethod('moveComparePair');
    const applyBulkRating = extractAsyncMethod('applyBulkRating');
    const bulkPairKey = extractMethod('bulkPairKey');

    function pairCtx(overrides = {}) {
        const files = ['a', 'b', 'c', 'd'].map((n) => ({
            name: `${n}.jpg`,
            path: `/f/${n}.jpg`,
            size: 10,
            type: 'image/jpeg',
        }));
        return {
            _fileOpInFlight: false,
            isLoading: false,
            mediaNavigationInProgress: false,
            isCompareMode: true,
            isTournamentMode: false,
            isSortedByPrediction: false,
            isMlEnabled: false,
            mlWorker: null,
            leftMedia: null,
            rightMedia: null,
            mediaFiles: files,
            compareLeftFile: files[0],
            compareRightFile: files[1],
            currentIndex: 0,
            mlComparePairIndex: 0,
            moveHistory: [],
            customLikeFolder: '/liked',
            customDislikeFolder: '/disliked',
            showRatingConfirmations: false,
            areFoldersConfigured: () => true,
            _refuseIfNeedsRegrant: () => false,
            _bulkPairKeysReferencing: () => [],
            _captureUndoFields: extractMethod('_captureUndoFields'),
            _tournamentPromptOpen: () => false,
            perceptualHashes: new Map(), // the move sites stash a hash from it (PR #85 review #4)
            predictionScores: new Map(), // and a score and a label (G3 member 3)
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            removeFileFromList: vi.fn(function (p) {
                this.mediaFiles = this.mediaFiles.filter((f) => f.path !== p);
            }),
            cleanupCompareMedia: vi.fn(async () => {}),
            updateFolderInfo: vi.fn(),
            showMedia: vi.fn(async () => {}),
            showNotification: vi.fn(),
            showError: vi.fn(),
            showFolderCreationDialog: vi.fn(async () => false),
            switchToSingleModeUI: vi.fn(),
            hideLoadingSpinner: vi.fn(),
            showEmptyStateWithUndo: vi.fn(),
            ...overrides,
        };
    }

    let origWindow;
    beforeEach(() => {
        origWindow = globalThis.window;
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    // Spec F5: Q then E used to run two pair moves on the same compare files.
    it('a second pair move during the first never reaches moveFile (Q then E)', async () => {
        const { api, drain } = gatedApi();
        globalThis.window = { electronAPI: api };
        const ctx = pairCtx();
        const q = moveComparePair.call(ctx, 'left', 'like', 'dislike');
        const e = moveComparePair.call(ctx, 'right', 'like', 'dislike');
        await drain(q, e);
        expect(api.moveFile.mock.calls.map(([arg]) => `${arg.fileName}->${arg.targetFolder}`)).toEqual([
            'a.jpg->/liked',
            'b.jpg->/disliked',
        ]);
        expect(ctx.mediaFiles.map((f) => f.name)).toEqual(['c.jpg', 'd.jpg']);
        expect(ctx.moveHistory).toHaveLength(2);
        expect(ctx.showError).not.toHaveBeenCalled();
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it('moveComparePair releases the flag after a failed move', async () => {
        const { api, drain } = gatedApi({ moveResult: { success: false, error: 'ENOENT' } });
        globalThis.window = { electronAPI: api };
        const ctx = pairCtx();
        await drain(moveComparePair.call(ctx, 'left', 'like', 'dislike'));
        expect(ctx.showError).toHaveBeenCalledWith('Failed to move files: ENOENT');
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it('a pair move is refused while another file action is in flight', async () => {
        const { api, drain } = gatedApi();
        globalThis.window = { electronAPI: api };
        const ctx = pairCtx({ _fileOpInFlight: true });
        await drain(moveComparePair.call(ctx, 'left', 'like', 'dislike'));
        expect(api.checkFolderExists).not.toHaveBeenCalled();
        expect(api.moveFile).not.toHaveBeenCalled();
    });

    function bulkCtx(overrides = {}) {
        const saves = [];
        const ctx = pairCtx({
            isSortedByPrediction: true,
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            bulkRatedPairs: new Set(),
            bulkPairKey,
            saveBulkRatedFile: vi.fn(() => new Promise((resolve) => saves.push(resolve))),
            computeValidComparePairs: () => [{}, {}],
            ...overrides,
        });
        return { ctx, releaseSaves: () => saves.splice(0).forEach((resolve) => resolve()) };
    }

    it("a second bulk rating during the first one's save is refused", async () => {
        const { ctx, releaseSaves } = bulkCtx();
        const first = applyBulkRating.call(ctx, 'good');
        const second = applyBulkRating.call(ctx, 'good');
        releaseSaves();
        await Promise.all([first, second]);
        expect(ctx.saveBulkRatedFile).toHaveBeenCalledOnce();
        expect(ctx.moveHistory).toHaveLength(1);
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it('a bulk rating is refused while a pair move is in flight', async () => {
        const { ctx } = bulkCtx({ _fileOpInFlight: true });
        await applyBulkRating.call(ctx, 'bad');
        expect(ctx.saveBulkRatedFile).not.toHaveBeenCalled();
        expect(ctx.bulkRated.size).toBe(0);
        expect(ctx.moveHistory).toHaveLength(0);
    });
});

describe('G3 tournament render owner (showTournamentPair: single-flight, coalescing)', () => {
    let origWindow;

    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = { electronAPI: { logError: vi.fn() } };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    // Each pass is a deferred the test releases: releases[i]() settles the i-th deferred pass.
    // Methods are extracted inside makeCtx so a missing method fails the test, not the file.
    function makeCtx() {
        const releases = [];
        const ctx = {
            _tournamentRenderDirty: false,
            _tournamentRenderLoop: null,
            showTournamentPair: extractMethod('showTournamentPair'),
            _runTournamentRenderLoop: vi.fn(extractAsyncMethod('_runTournamentRenderLoop')),
            _renderTournamentPairOnce: vi.fn(() => new Promise((resolve) => releases.push(resolve))),
        };
        return { ctx, releases };
    }
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('coalesces requests made during a pass into exactly one extra pass', async () => {
        const { ctx, releases } = makeCtx();
        const first = ctx.showTournamentPair();
        await flush();
        expect(ctx._renderTournamentPairOnce).toHaveBeenCalledTimes(1);

        expect(ctx.showTournamentPair()).toBe(first);
        expect(ctx.showTournamentPair()).toBe(first);
        expect(ctx.showTournamentPair()).toBe(first);
        let settled = false;
        first.then(() => (settled = true));

        releases[0]();
        await flush();
        expect(ctx._renderTournamentPairOnce).toHaveBeenCalledTimes(2);
        expect(settled).toBe(false); // nobody resolves before the pass that covers their request

        releases[1]();
        await first;
        expect(ctx._renderTournamentPairOnce).toHaveBeenCalledTimes(2);
        expect(ctx._runTournamentRenderLoop).toHaveBeenCalledTimes(1);
        expect(ctx._tournamentRenderLoop).toBeNull();
    });

    it('a request made synchronously inside the first pass joins the running loop', async () => {
        const { ctx, releases } = makeCtx();
        ctx._renderTournamentPairOnce.mockImplementationOnce(function () {
            this.showTournamentPair(); // e.g. a failure reported before the pass's first await
            return Promise.resolve();
        });
        const done = ctx.showTournamentPair();
        await flush();
        expect(ctx._runTournamentRenderLoop).toHaveBeenCalledTimes(1); // no second loop
        expect(ctx._renderTournamentPairOnce).toHaveBeenCalledTimes(2);
        releases[0]();
        await Promise.race([
            done,
            new Promise((_resolve, reject) => setTimeout(() => reject(new Error('render loop hung')), 1000)),
        ]);
    });

    it('a request landing just as the last pass finishes is still served', async () => {
        const { ctx, releases } = makeCtx();
        const first = ctx.showTournamentPair();
        await flush();
        let second;
        releases[0]();
        queueMicrotask(() => (second = ctx.showTournamentPair()));
        await first;
        await flush();
        expect(ctx._renderTournamentPairOnce).toHaveBeenCalledTimes(2);
        releases[1]();
        await second;
        expect(ctx._tournamentRenderLoop).toBeNull();
    });

    it('a pass that throws is logged, a request queued behind it still runs, and the promise resolves', async () => {
        const { ctx, releases } = makeCtx();
        ctx._renderTournamentPairOnce.mockImplementationOnce(function () {
            this.showTournamentPair();
            return Promise.reject(new Error('boom'));
        });
        const done = ctx.showTournamentPair();
        await flush();
        expect(globalThis.window.electronAPI.logError).toHaveBeenCalledWith('Tournament render failed: boom');
        expect(ctx._renderTournamentPairOnce).toHaveBeenCalledTimes(2);
        releases[0]();
        await expect(done).resolves.toBeUndefined();
        expect(ctx._tournamentRenderLoop).toBeNull();
    });
});

describe('G3 _renderTournamentPairOnce -1 capture net (bounded retry, D7)', () => {
    let origWindow, origDocument;

    beforeEach(() => {
        origWindow = globalThis.window;
        origDocument = globalThis.document;
        globalThis.window = { electronAPI: { logError: vi.fn() } };
        globalThis.document = { getElementById: () => ({ textContent: '', disabled: false }) };
    });
    afterEach(() => {
        globalThis.window = origWindow;
        globalThis.document = origDocument;
    });

    it('terminates at the summary within the depth cap, recursing into itself and never the owner', async () => {
        const ctx = {
            isTournamentMode: true,
            mediaFiles: [{ path: '/a.png' }, { path: '/b.png' }],
            isSortedByPrediction: false,
            isSortedBySimilarity: false,
            baseFolderPath: '/dir',
            tournament: {
                engine: {
                    files: ['/x.png', '/y.png'],
                    isComplete: () => false,
                    getCurrentPair: () => ({ left: '/x.png', right: '/y.png' }),
                    peekUndoKind: () => null,
                    removeFile: vi.fn(),
                },
                getProgressText: () => '',
                getTierBreakdownText: () => '',
                _schedulePersist: vi.fn(),
            },
            getMediaIndex: () => -1, // every engine pair is absent: the net never resolves a pair
            showNotification: vi.fn(),
            showTournamentSummaryModal: vi.fn(),
            showTournamentPair: vi.fn(), // the owner: must never be called from inside a pass
        };
        ctx._renderTournamentPairOnce = vi.fn(extractAsyncMethod('_renderTournamentPairOnce'));

        await ctx._renderTournamentPairOnce();

        expect(ctx.showTournamentSummaryModal).toHaveBeenCalledTimes(1);
        expect(ctx.showTournamentPair).not.toHaveBeenCalled();
        // Cap is `_pruneDepth > mediaFiles.length + 1`: depths 0..4 run, depth 4 falls to the summary.
        expect(ctx._renderTournamentPairOnce).toHaveBeenCalledTimes(ctx.mediaFiles.length + 3);
        expect(ctx.tournament.engine.removeFile).toHaveBeenCalledWith('/x.png', { trackUndo: true });
    });
});

describe('G3 _skipFailedTournamentFile — the one tournament failure path', () => {
    let origWindow;

    beforeEach(() => {
        origWindow = globalThis.window;
        globalThis.window = { electronAPI: { logError: vi.fn() } };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    const FILE = { name: 'tiny.mp4', path: '/dir/tiny.mp4' };
    function makeCtx(overrides = {}) {
        const media = { tagName: 'VIDEO' };
        const ctx = {
            isTournamentMode: true,
            baseFolderPath: '/dir',
            mediaFiles: [{ name: 'a.png', path: '/dir/a.png' }, { ...FILE }],
            leftMedia: { tagName: 'IMG' },
            rightMedia: media,
            isLoading: true,
            mediaNavigationInProgress: true,
            tournament: {
                engine: { files: ['/dir/a.png', '/dir/tiny.mp4'], removeFile: vi.fn() },
                _schedulePersist: vi.fn(),
            },
            removeFileFromList: vi.fn(),
            updateFolderInfo: vi.fn(),
            showNotification: vi.fn(),
            hideLoadingSpinner: vi.fn(),
            showTournamentPair: vi.fn(() => new Promise(() => {})), // never settles: must not be awaited
            ...overrides,
        };
        return { ctx, media };
    }
    const skip = () => extractMethod('_skipFailedTournamentFile');

    it('drops the file from both lists as a tracked prune, then requests a render without awaiting it', () => {
        const { ctx, media } = makeCtx();
        const ret = skip().call(ctx, FILE, { side: 'right', media, reason: 'load' });

        expect(ret).toBeUndefined(); // not the owner's promise — a caller inside a pass must not await it
        expect(ctx.removeFileFromList).toHaveBeenCalledWith('/dir/tiny.mp4');
        expect(ctx.updateFolderInfo).toHaveBeenCalled();
        expect(ctx.tournament.engine.removeFile).toHaveBeenCalledWith('/dir/tiny.mp4', { trackUndo: true });
        expect(ctx.tournament._schedulePersist).toHaveBeenCalledWith('/dir');
        expect(ctx.showNotification).toHaveBeenCalledTimes(1);
        expect(ctx.showNotification).toHaveBeenCalledWith("Skipping tiny.mp4 — couldn't be loaded", 'warning');
        expect(globalThis.window.electronAPI.logError).toHaveBeenCalledWith(
            'Tournament file skipped (load): /dir/tiny.mp4'
        );
        expect(ctx.isLoading).toBe(false);
        expect(ctx.mediaNavigationInProgress).toBe(false);
        expect(ctx.hideLoadingSpinner).toHaveBeenCalled();
        expect(ctx.showTournamentPair).toHaveBeenCalledTimes(1);
        // The engine is pruned BEFORE the request, or the next pass falls into the -1 capture net
        // instead of rendering the engine's new pair.
        expect(ctx.tournament.engine.removeFile.mock.invocationCallOrder[0]).toBeLessThan(
            ctx.showTournamentPair.mock.invocationCallOrder[0]
        );
    });

    it('skips a file with no media element (missing on disk, undecodable)', () => {
        const { ctx } = makeCtx();
        skip().call(ctx, FILE, { reason: 'missing' });
        expect(ctx.tournament.engine.removeFile).toHaveBeenCalledWith('/dir/tiny.mp4', { trackUndo: true });
        expect(globalThis.window.electronAPI.logError).toHaveBeenCalledWith(
            'Tournament file skipped (missing): /dir/tiny.mp4'
        );
        expect(ctx.showTournamentPair).toHaveBeenCalledTimes(1);
    });

    it('ignores a failure from an element that is no longer on screen (Review Focus 5)', () => {
        const { ctx } = makeCtx();
        skip().call(ctx, FILE, { side: 'right', media: { tagName: 'VIDEO' } }); // a torn-down element
        expect(ctx.removeFileFromList).not.toHaveBeenCalled();
        expect(ctx.tournament.engine.removeFile).not.toHaveBeenCalled();
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(ctx.showTournamentPair).not.toHaveBeenCalled();
    });

    it('is a no-op for a file already gone from both lists', () => {
        const { ctx, media } = makeCtx({ mediaFiles: [{ name: 'a.png', path: '/dir/a.png' }] });
        ctx.tournament.engine.files = ['/dir/a.png'];
        skip().call(ctx, FILE, { side: 'right', media });
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(ctx.showTournamentPair).not.toHaveBeenCalled();
    });

    it('does nothing once tournament mode has been left (Review Focus 5)', () => {
        const { ctx, media } = makeCtx({ isTournamentMode: false });
        skip().call(ctx, FILE, { side: 'right', media });
        expect(ctx.removeFileFromList).not.toHaveBeenCalled();
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(ctx.showTournamentPair).not.toHaveBeenCalled();
    });

    it('does nothing when the engine is gone — folder switched or Apply (Review Focus 5)', () => {
        const { ctx, media } = makeCtx();
        ctx.tournament.engine = null;
        skip().call(ctx, FILE, { side: 'right', media });
        expect(ctx.removeFileFromList).not.toHaveBeenCalled();
        expect(ctx.showNotification).not.toHaveBeenCalled();
        expect(ctx.showTournamentPair).not.toHaveBeenCalled();
    });
});

describe('G3 _attachTournamentFailureListener', () => {
    it("registers on the side's tracked list, so cleanupCompareMedia removes it with the others", () => {
        const attach = extractMethod('_attachTournamentFailureListener');
        const media = { addEventListener: vi.fn() };
        const file = { name: 'tiny.mp4', path: '/dir/tiny.mp4' };
        const ctx = { videoEventListenersLeft: [], videoEventListenersRight: [], _skipFailedTournamentFile: vi.fn() };

        attach.call(ctx, media, 'right', file);

        expect(ctx.videoEventListenersLeft).toHaveLength(0);
        expect(ctx.videoEventListenersRight).toHaveLength(1);
        const { event, handler } = ctx.videoEventListenersRight[0];
        expect(event).toBe('error');
        expect(media.addEventListener).toHaveBeenCalledWith('error', handler, { once: true });
        handler();
        expect(ctx._skipFailedTournamentFile).toHaveBeenCalledWith(file, { side: 'right', media, reason: 'load' });
    });
});

describe('G3 final review: no skipped file reaches the summary (Apply never tiers it)', () => {
    let origWindow, origDocument;

    beforeEach(() => {
        origWindow = globalThis.window;
        origDocument = globalThis.document;
        globalThis.window = { electronAPI: { logError: vi.fn() } };
        globalThis.document = { getElementById: () => ({ textContent: '', disabled: false }) };
    });
    afterEach(() => {
        globalThis.window = origWindow;
        globalThis.document = origDocument;
    });

    // An undo that absorbed a skip's prune puts the skipped file back in engine.files but not in
    // mediaFiles; if it then only ever draws byes, the -1 net never sees it, and handleApply would
    // tier it — moving an undecodable file into _Tier-N, or failing Apply on a missing one.
    function makeCtx({ complete }) {
        const files = ['/dir/a.png', '/dir/b.png', '/dir/skipped.mp4'];
        const engine = {
            files: [...files],
            isComplete: () => complete,
            getCurrentPair: () => null,
            removeFile: vi.fn((p) => {
                engine.files = engine.files.filter((f) => f !== p);
            }),
        };
        const listed = new Set(['/dir/a.png', '/dir/b.png']);
        return {
            isTournamentMode: true,
            baseFolderPath: '/dir',
            mediaFiles: [{ path: '/dir/a.png' }, { path: '/dir/b.png' }],
            tournament: { engine, _schedulePersist: vi.fn() },
            getMediaIndex: (p) => (listed.has(p) ? 0 : -1),
            showTournamentSummaryModal: vi.fn(),
            _pruneUnlistedEngineFiles: extractMethod('_pruneUnlistedEngineFiles'),
        };
    }

    for (const complete of [true, false]) {
        it(`prunes engine files absent from mediaFiles before the summary (${complete ? 'complete' : 'no pair left'})`, async () => {
            const ctx = makeCtx({ complete });
            const renderOnce = extractAsyncMethod('_renderTournamentPairOnce');
            await renderOnce.call(ctx);

            expect(ctx.tournament.engine.removeFile).toHaveBeenCalledWith('/dir/skipped.mp4', { trackUndo: true });
            expect(ctx.tournament.engine.files).toEqual(['/dir/a.png', '/dir/b.png']);
            expect(ctx.tournament._schedulePersist).toHaveBeenCalledWith('/dir');
            expect(ctx.showTournamentSummaryModal).toHaveBeenCalledTimes(1);
            expect(ctx.tournament.engine.removeFile.mock.invocationCallOrder[0]).toBeLessThan(
                ctx.showTournamentSummaryModal.mock.invocationCallOrder[0]
            );
        });
    }
});

// Deep review #7: main now refuses a folder check on an ungranted folder with null, distinct
// from false = missing. A refusal must never become a create-folder prompt (or the pair move's
// silent create), and the folder checks run BEFORE any media teardown, so a refused or declined
// move leaves the media on screen and moves nothing.
describe('a refused folder check is not "missing" (deep review #7)', () => {
    const moveCurrentFile = extractAsyncMethod('moveCurrentFile');
    const moveToSpecialFolder = extractAsyncMethod('moveToSpecialFolder');
    const moveComparePair = extractAsyncMethod('moveComparePair');
    let origWindow;

    beforeEach(() => {
        origWindow = globalThis.window;
    });

    afterEach(() => {
        globalThis.window = origWindow;
    });

    function useApi(exists) {
        const api = {
            checkFolderExists: vi.fn(async (f) => exists(f)),
            createFolder: vi.fn(async () => ({ success: true })),
            moveFile: vi.fn(async ({ targetFolder, fileName }) => ({
                success: true,
                targetPath: `${targetFolder}/${fileName}`,
            })),
            path: { basename: (p) => p.split('/').pop() },
        };
        globalThis.window = { electronAPI: api };
        return api;
    }

    function baseCtx(overrides = {}) {
        return {
            _fileOpInFlight: false,
            isLoading: false,
            mediaNavigationInProgress: false,
            isTournamentMode: false,
            isSortedByPrediction: false,
            isMlEnabled: false,
            mlWorker: null,
            moveHistory: [],
            currentIndex: 0,
            customLikeFolder: '/liked',
            customDislikeFolder: '/disliked',
            customSpecialFolder: '/special',
            showRatingConfirmations: false,
            featureCache: new Map(),
            areFoldersConfigured: () => true,
            _refuseIfNeedsRegrant: () => false,
            _refuseUngrantedFolder: vi.fn(() => true),
            getCombinedFeatures: () => null,
            _bulkPairKeysReferencing: () => [],
            _captureUndoFields: extractMethod('_captureUndoFields'),
            _tournamentPromptOpen: () => false,
            perceptualHashes: new Map(), // the move sites stash a hash from it (PR #85 review #4)
            predictionScores: new Map(), // and a score and a label (G3 member 3)
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            removeFileFromList: vi.fn(function (p) {
                this.mediaFiles = this.mediaFiles.filter((f) => f.path !== p);
            }),
            signalUserActivity: vi.fn(),
            updateFolderInfo: vi.fn(),
            forceVideoCleanup: vi.fn(async () => {}),
            cleanupCompareMedia: vi.fn(async () => {}),
            showMedia: vi.fn(async () => {}),
            showNotification: vi.fn(),
            showError: vi.fn(),
            showFolderCreationDialog: vi.fn(async () => false),
            switchToSingleModeUI: vi.fn(),
            showEmptyStateWithUndo: vi.fn(),
            hideLoadingSpinner: vi.fn(),
            ...overrides,
        };
    }

    const videos = () => [
        { name: 'a.mp4', path: '/f/a.mp4', size: 1, type: 'video/mp4' },
        { name: 'b.mp4', path: '/f/b.mp4', size: 1, type: 'video/mp4' },
    ];

    function singleCtx(overrides = {}) {
        return baseCtx({ currentMedia: { tagName: 'VIDEO' }, mediaFiles: videos(), ...overrides });
    }

    function pairCtx(overrides = {}) {
        const files = ['a', 'b', 'c'].map((n) => ({
            name: `${n}.jpg`,
            path: `/f/${n}.jpg`,
            size: 1,
            type: 'image/jpeg',
        }));
        return baseCtx({
            isCompareMode: true,
            leftMedia: { tagName: 'IMG' },
            rightMedia: { tagName: 'IMG' },
            mediaFiles: files,
            compareLeftFile: files[0],
            compareRightFile: files[1],
            mlComparePairIndex: 0,
            ...overrides,
        });
    }

    it('moveCurrentFile: a refused check asks for re-confirmation, with no prompt, no move and no teardown', async () => {
        const api = useApi(() => null);
        const ctx = singleCtx();
        await moveCurrentFile.call(ctx, 'like');
        expect(ctx._refuseUngrantedFolder).toHaveBeenCalledWith('like');
        expect(ctx.showFolderCreationDialog).not.toHaveBeenCalled();
        expect(api.moveFile).not.toHaveBeenCalled();
        expect(ctx.forceVideoCleanup).not.toHaveBeenCalled();
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it('moveCurrentFile: a declined create prompt leaves the video in place', async () => {
        const api = useApi(() => false);
        const ctx = singleCtx();
        await moveCurrentFile.call(ctx, 'like');
        expect(ctx.showFolderCreationDialog).toHaveBeenCalledTimes(1);
        expect(ctx.forceVideoCleanup).not.toHaveBeenCalled();
        expect(api.moveFile).not.toHaveBeenCalled();
    });

    it('moveCurrentFile: control — an existing folder still tears the video down and moves', async () => {
        const api = useApi(() => true);
        const ctx = singleCtx();
        await moveCurrentFile.call(ctx, 'like');
        expect(ctx.forceVideoCleanup).toHaveBeenCalledTimes(1);
        expect(api.moveFile).toHaveBeenCalledTimes(1);
    });

    it('moveToSpecialFolder: a refused check asks for re-confirmation and tears nothing down', async () => {
        const api = useApi(() => null);
        const ctx = singleCtx();
        await moveToSpecialFolder.call(ctx);
        expect(ctx._refuseUngrantedFolder).toHaveBeenCalledWith('special');
        expect(ctx.showFolderCreationDialog).not.toHaveBeenCalled();
        expect(api.moveFile).not.toHaveBeenCalled();
        expect(ctx.forceVideoCleanup).not.toHaveBeenCalled();
    });

    it('moveComparePair: a refused second folder moves neither file and tears nothing down', async () => {
        const api = useApi((f) => (f === '/disliked' ? null : true));
        const ctx = pairCtx();
        await moveComparePair.call(ctx, 'left', 'like', 'dislike');
        expect(ctx._refuseUngrantedFolder).toHaveBeenCalledWith('dislike');
        expect(api.moveFile).not.toHaveBeenCalled();
        expect(api.createFolder).not.toHaveBeenCalled();
        expect(ctx.cleanupCompareMedia).not.toHaveBeenCalled();
        expect(ctx.moveHistory).toEqual([]);
        expect(ctx._fileOpInFlight).toBe(false);
    });

    it('moveComparePair: control — both folders present still moves both files', async () => {
        const api = useApi(() => true);
        const ctx = pairCtx();
        await moveComparePair.call(ctx, 'left', 'like', 'dislike');
        expect(api.moveFile).toHaveBeenCalledTimes(2);
    });

    it('_refuseUngrantedFolder marks the folder, refreshes the titles, re-checks, and refuses with the notice', () => {
        const _refuseUngrantedFolder = extractMethod('_refuseUngrantedFolder');
        const ctx = {
            folderNeedsRegrant: new Set(),
            updateRatingButtonsState: vi.fn(),
            updateSpecialButtonsState: vi.fn(),
            refreshFolderGrants: vi.fn(async () => {}),
            _refuseIfNeedsRegrant: vi.fn(() => true),
        };
        expect(_refuseUngrantedFolder.call(ctx, 'dislike')).toBe(true);
        expect([...ctx.folderNeedsRegrant]).toEqual(['dislike']);
        expect(ctx.updateRatingButtonsState).toHaveBeenCalled();
        expect(ctx.refreshFolderGrants).toHaveBeenCalledTimes(1);
        expect(ctx._refuseIfNeedsRegrant).toHaveBeenCalledWith(['dislike'], 'move');
    });
});

// Deep review #3: every refused 'unreachable' press, every folder load and startup each started
// their own grant query, so several realpaths on an offline share piled up. One at a time now:
// a call during a query shares it and queues ONE more (notify OR-ed in).
describe('grant refresh is single-flight (deep review #3)', () => {
    const refreshFolderGrants = extractAsyncMethod('refreshFolderGrants');
    const _regrantListText = extractMethod('_regrantListText');
    let origWindow;

    beforeEach(() => {
        origWindow = globalThis.window;
    });

    afterEach(() => {
        globalThis.window = origWindow;
    });

    it('calls during a query share it, and one trailing query runs on the latest settings', async () => {
        const releases = [];
        const getGrantStatus = vi.fn(() => new Promise((r) => releases.push(r)));
        globalThis.window = { electronAPI: { getGrantStatus, logError: vi.fn() } };
        const ctx = {
            customLikeFolder: '/liked',
            customDislikeFolder: '/disliked',
            customSpecialFolder: '',
            folderNeedsRegrant: new Set(),
            folderUnreachable: new Set(),
            _grantRefreshGen: 0,
            showNotification: vi.fn(),
            updateRatingButtonsState: vi.fn(),
            updateSpecialButtonsState: vi.fn(),
            _regrantListText,
        };
        const a = refreshFolderGrants.call(ctx);
        const b = refreshFolderGrants.call(ctx);
        const c = refreshFolderGrants.call(ctx, { notify: true });
        expect(getGrantStatus).toHaveBeenCalledTimes(1);
        releases[0]([false, false]);
        await new Promise((r) => setTimeout(r, 0));
        expect(getGrantStatus).toHaveBeenCalledTimes(2);
        releases[1]([true, false]);
        await Promise.all([a, b, c]);
        expect(getGrantStatus).toHaveBeenCalledTimes(2);
        expect([...ctx.folderNeedsRegrant]).toEqual(['dislike']);
        expect(ctx.showNotification).toHaveBeenCalledTimes(1); // the queued notify, on the fresh reply
    });
});

// PR #78 review #2: move-file never replaces an entry, so when a same-named file appeared in the
// source folder after a move, undo restores to "name (n).ext". The restore legs rebuilt the list
// entry (and the feature caches) from the OLD name, pointing at the other file.
describe('undo follows where a file was actually put back (PR #78 review #2)', () => {
    const handleCancel = withUndoHelpers(extractAsyncMethod('handleCancel'));
    const _followRestoredFile = extractMethod('_followRestoredFile');
    let origWindow;

    beforeEach(() => {
        origWindow = globalThis.window;
    });

    afterEach(() => {
        globalThis.window = origWindow;
    });

    function useMoveResult(targetPath) {
        globalThis.window = {
            electronAPI: {
                moveFile: vi.fn(async () => ({ success: true, targetPath })),
                path: { basename: (p) => p.split('/').pop() },
            },
        };
    }

    function singleCtx() {
        return {
            _fileOpInFlight: false,
            isLoading: false,
            mediaNavigationInProgress: false,
            isCompareMode: false,
            isTournamentMode: false,
            isSortedByPrediction: false,
            baseFolderPath: '/f',
            currentIndex: 0,
            mediaFiles: [{ name: 'b.jpg', path: '/f/b.jpg', size: 1, type: 'image/jpeg' }],
            moveHistory: [
                {
                    fileName: 'a.jpg',
                    originalPath: '/f/a.jpg',
                    newPath: '/liked/a.jpg',
                    fileSize: 10,
                    fileType: 'image/jpeg',
                    actionType: 'like',
                    mlFeatures: null,
                },
            ],
            _followRestoredFile,
            restoreFeatureCachesFromHistory: vi.fn(),
            requestPredictionScores: vi.fn(),
            signalUserActivity: vi.fn(),
            showNotification: vi.fn(),
            showError: vi.fn(),
            updateFolderInfo: vi.fn(),
            showMedia: vi.fn(async () => {}),
        };
    }

    it('rebuilds the list entry and restores the caches under the name the file was restored to', async () => {
        useMoveResult('/f/a (1).jpg');
        const ctx = singleCtx();
        await handleCancel.call(ctx);
        expect(ctx.mediaFiles[0]).toMatchObject({ name: 'a (1).jpg', path: '/f/a (1).jpg' });
        expect(ctx.mediaFiles[1].path).toBe('/f/b.jpg'); // the other file keeps its own entry
        expect(ctx.restoreFeatureCachesFromHistory).toHaveBeenCalledWith(
            expect.objectContaining({ originalPath: '/f/a (1).jpg', fileName: 'a (1).jpg' })
        );
    });

    it('control: a file restored under its own name keeps its entry', async () => {
        useMoveResult('/f/a.jpg');
        const ctx = singleCtx();
        await handleCancel.call(ctx);
        expect(ctx.mediaFiles[0]).toMatchObject({ name: 'a.jpg', path: '/f/a.jpg' });
    });
});

// G2 (2026-11-16, plan docs/planning/plans/2026-11-16_g2-compare-special-move-place.md): compare mode keeps the
// queue's place after a special move of one file of the pair, its undo brings the pair back in its order and on
// its sides, and Next/Previous with no sort show every file of an odd-length list. A fake disk records where each
// file is, so the tests check the folders as well as the list and the cursor.
describe('compare special move keeps its place (G2)', () => {
    const moveToSpecialFolder = extractAsyncMethod('moveToSpecialFolder');
    const handleCancel = withUndoHelpers(extractAsyncMethod('handleCancel'));
    const nextMedia = extractMethod('nextMedia');
    const previousMedia = extractMethod('previousMedia');
    const moveComparePair = extractAsyncMethod('moveComparePair');

    const file = (n) => ({ name: `${n}.jpg`, path: `/src/${n}.jpg`, size: 10, mtimeMs: 1, type: 'image/jpeg' });
    const order = (ctx) => ctx.mediaFiles.map((f) => f.name.slice(0, -4)).join(' ');

    let origWindow;
    let disk;
    beforeEach(() => {
        origWindow = globalThis.window;
        disk = new Set();
        globalThis.window = {
            electronAPI: {
                path: { basename: (p) => p.slice(p.lastIndexOf('/') + 1) },
                checkFolderExists: vi.fn(async () => true),
                moveFile: vi.fn(async ({ sourcePath, targetFolder, fileName }) => {
                    if (!disk.has(sourcePath)) return { success: false, error: 'ENOENT' };
                    disk.delete(sourcePath);
                    disk.add(`${targetFolder}/${fileName}`);
                    return { success: true, targetPath: `${targetFolder}/${fileName}` };
                }),
            },
        };
    });
    afterEach(() => {
        globalThis.window = origWindow;
    });

    /** Compare mode with no sort, the pair at `cursor` on screen, every file in /src on the fake disk. */
    function compareCtx(names, cursor, overrides = {}) {
        const mediaFiles = names.split(' ').map(file);
        mediaFiles.forEach((f) => disk.add(f.path));
        return {
            customSpecialFolder: '/special',
            isLoading: false,
            mediaNavigationInProgress: false,
            _fileOpInFlight: false,
            _folderLoadInFlight: false,
            isPredictionSorting: false,
            isComputingHashes: false,
            isCompareMode: true,
            isTournamentMode: false,
            isSortedByPrediction: false,
            isMlEnabled: false,
            mlWorker: null,
            mediaFiles,
            currentIndex: cursor,
            compareLeftFile: mediaFiles[cursor],
            compareRightFile: mediaFiles[cursor + 1],
            leftMedia: null,
            rightMedia: null,
            currentMedia: null,
            moveHistory: [],
            showRatingConfirmations: false,
            _orderGeneration: 0,
            mlComparePairIndex: 0,
            _restoredPairFiles: null,
            perceptualHashes: new Map(),
            predictionScores: new Map(),
            _heldBulkRated: new Map(),
            bulkRated: new Map(),
            _bulkPairKeysReferencing: () => [],
            _captureUndoFields: extractMethod('_captureUndoFields'),
            _tournamentPromptOpen: () => false,
            _refuseIfNeedsRegrant: () => false,
            // The real method's list effects: splice, then clamp the cursor (it never shifts it).
            removeFileFromList(p) {
                this.mediaFiles.splice(
                    this.mediaFiles.findIndex((f) => f.path === p),
                    1
                );
                if (this.currentIndex >= this.mediaFiles.length) {
                    this.currentIndex = Math.max(0, this.mediaFiles.length - 1);
                }
            },
            restoreFeatureCachesFromHistory: vi.fn(),
            requestPredictionScores: vi.fn(),
            signalUserActivity: vi.fn(),
            updateFolderInfo: vi.fn(),
            showMedia: vi.fn(async () => {}),
            showNotification: vi.fn(),
            showError: vi.fn(),
            showDropZone: vi.fn(),
            showEmptyStateWithUndo: vi.fn(),
            switchToSingleModeUI: vi.fn(),
            // moveComparePair's own needs (the pair rating, PR #102 review)
            customLikeFolder: '/liked',
            customDislikeFolder: '/disliked',
            areFoldersConfigured: () => true,
            cleanupCompareMedia: vi.fn(async () => {}),
            hideLoadingSpinner: vi.fn(),
            ...overrides,
        };
    }

    /** The pair at the cursor in the list, which a render that does not navigate shows. */
    const listPair = (ctx) => `${ctx.mediaFiles[ctx.currentIndex]?.name}|${ctx.mediaFiles[ctx.currentIndex + 1]?.name}`;

    /** The render the showMedia stub skips: the pair on screen becomes the one at the cursor. */
    const render = (ctx) => {
        ctx.compareLeftFile = ctx.mediaFiles[ctx.currentIndex];
        ctx.compareRightFile = ctx.mediaFiles[ctx.currentIndex + 1];
    };

    it('a special move of the left file mid-queue keeps the place: the partner and the next file are the pair', async () => {
        const ctx = compareCtx('a b c d e f', 2); // pair c|d
        await moveToSpecialFolder.call(ctx, 'left');
        expect(ctx.showError).not.toHaveBeenCalled();
        expect(disk.has('/special/c.jpg')).toBe(true);
        expect(disk.has('/src/c.jpg')).toBe(false);
        expect(order(ctx)).toBe('a b d e f');
        expect(ctx.currentIndex).toBe(2); // pair d|e
    });

    it('undoing a special move of the right file brings the pair back in its order and on its sides', async () => {
        const ctx = compareCtx('a b c d e f', 2); // pair c|d
        await moveToSpecialFolder.call(ctx, 'right');
        await handleCancel.call(ctx);
        expect(ctx.showError).not.toHaveBeenCalled();
        expect(disk.has('/src/d.jpg')).toBe(true);
        expect(disk.has('/special/d.jpg')).toBe(false);
        expect(order(ctx)).toBe('a b c d e f');
        expect(ctx._restoredPairFiles).toMatchObject({ left: { name: 'c.jpg' }, right: { name: 'd.jpg' } });
        expect(ctx.currentIndex).toBe(2);
    });

    it('Next with no sort shows the last file of an odd-length list before it wraps', () => {
        const ctx = compareCtx('a b c d e', 2); // pair c|d
        nextMedia.call(ctx);
        expect(ctx.currentIndex).toBe(3); // pair d|e
    });

    it('Previous with no sort shows the first pair before it wraps when the cursor is odd', () => {
        const ctx = compareCtx('a b c d e', 1); // pair b|c
        previousMedia.call(ctx);
        expect(ctx.currentIndex).toBe(0); // pair a|b
    });

    it('a special move of the right file mid-queue keeps the place: the partner stays left, the next file joins', async () => {
        const ctx = compareCtx('a b c d e f', 2); // pair c|d
        await moveToSpecialFolder.call(ctx, 'right');
        expect(disk.has('/special/d.jpg')).toBe(true);
        expect(disk.has('/src/d.jpg')).toBe(false);
        expect(order(ctx)).toBe('a b c e f');
        expect(ctx.currentIndex).toBe(2); // pair c|e
    });

    it('undoing a special move of the left file brings the pair back in its order and on its sides', async () => {
        const ctx = compareCtx('a b c d e f', 2); // pair c|d
        await moveToSpecialFolder.call(ctx, 'left');
        await handleCancel.call(ctx);
        expect(disk.has('/src/c.jpg')).toBe(true);
        expect(disk.has('/special/c.jpg')).toBe(false);
        expect(order(ctx)).toBe('a b c d e f');
        expect(ctx._restoredPairFiles).toMatchObject({ left: { name: 'c.jpg' }, right: { name: 'd.jpg' } });
        expect(ctx.currentIndex).toBe(2);
        expect(ctx.moveHistory).toHaveLength(0);
    });

    it('a special move in the last pair pairs the partner with the file before it, not with pair 1', async () => {
        const ctx = compareCtx('a b c d e', 3); // pair d|e
        await moveToSpecialFolder.call(ctx, 'left');
        expect(order(ctx)).toBe('a b c e');
        expect(ctx.currentIndex).toBe(2); // pair c|e
    });

    it('AI-sorted compare keeps its pair number after a special move, and the undo returns to it', async () => {
        const ctx = compareCtx('a b c d e f', 0, { isSortedByPrediction: true, mlComparePairIndex: 2 });
        ctx.compareLeftFile = ctx.mediaFiles[1]; // the AI pair b|e: not neighbours in the list
        ctx.compareRightFile = ctx.mediaFiles[4];
        await moveToSpecialFolder.call(ctx, 'left');
        expect(order(ctx)).toBe('a c d e f');
        expect(ctx.mlComparePairIndex).toBe(2);
        ctx.mlComparePairIndex = 0; // the user navigates away before the undo
        await handleCancel.call(ctx);
        expect(disk.has('/src/b.jpg')).toBe(true);
        expect(order(ctx)).toBe('a b c d e f');
        expect(ctx._restoredPairFiles).toMatchObject({ left: { name: 'b.jpg' }, right: { name: 'e.jpg' } });
        expect(ctx.mlComparePairIndex).toBe(2);
    });

    it('after a re-sort, the undo puts the file beside its partner on its old side and leaves the pair number', async () => {
        const ctx = compareCtx('a b c d e f', 2); // pair c|d
        await moveToSpecialFolder.call(ctx, 'right');
        const byName = (n) => ctx.mediaFiles.find((f) => f.name === `${n}.jpg`);
        ctx.mediaFiles = ['e', 'c', 'a', 'b', 'f'].map(byName); // a re-sort: a new order, announced
        ctx._orderGeneration++;
        ctx.mlComparePairIndex = 3;
        await handleCancel.call(ctx);
        expect(disk.has('/src/d.jpg')).toBe(true);
        expect(order(ctx)).toBe('e c d a b f');
        expect(ctx._restoredPairFiles).toMatchObject({ left: { name: 'c.jpg' }, right: { name: 'd.jpg' } });
        expect(ctx.currentIndex).toBe(1);
        expect(ctx.mlComparePairIndex).toBe(3);
    });

    // PR #102 review #1: the partner can move with no new order announced. Then the recorded index is stale, and
    // the undo must go beside the partner, or the list pair at the cursor stops matching the pair on screen.
    it('undoing a special move after a pair rating and its undo keeps the list pair at the cursor the restored pair', async () => {
        const ctx = compareCtx('a b c d e f g h', 2); // pair c|d
        await moveToSpecialFolder.call(ctx, 'left'); // → a b d e f g h, pair d|e
        render(ctx);
        await moveComparePair.call(ctx, 'left', 'like', 'dislike'); // d liked, e disliked → a b f g h
        render(ctx);
        await handleCancel.call(ctx); // the pair undo: d and e back in their place (since the pair-undo fix)
        await handleCancel.call(ctx); // the special undo
        expect(ctx.showError).not.toHaveBeenCalled();
        expect(['/src/c.jpg', '/src/d.jpg', '/src/e.jpg'].every((p) => disk.has(p))).toBe(true);
        expect(ctx._restoredPairFiles).toMatchObject({ left: { name: 'c.jpg' }, right: { name: 'd.jpg' } });
        expect(listPair(ctx)).toBe('c.jpg|d.jpg');
        expect(order(ctx)).toBe('a b c d e f g h');
    });

    it('undoing a special move after a file left the list with no history keeps the list pair at the cursor the restored pair', async () => {
        const ctx = compareCtx('a b c d e f', 2); // pair c|d
        await moveToSpecialFolder.call(ctx, 'left'); // → a b d e f, pair d|e
        previousMedia.call(ctx); // pair a|b
        ctx.removeFileFromList('/src/a.jpg'); // showCompareMedia's missing-file skip: no history, no new order
        await handleCancel.call(ctx);
        expect(ctx._restoredPairFiles).toMatchObject({ left: { name: 'c.jpg' }, right: { name: 'd.jpg' } });
        expect(listPair(ctx)).toBe('c.jpg|d.jpg');
        expect(order(ctx)).toBe('b c d e f');
    });

    // PR #102 review #2: a pair rating wrapped before the last file of an odd-length list.
    it('a pair rating in an odd-length list pairs the last file with the one before it before the wrap', async () => {
        const ctx = compareCtx('a b c d e', 2); // pair c|d
        await moveComparePair.call(ctx, 'left', 'like', 'dislike');
        expect(order(ctx)).toBe('a b e');
        expect(ctx.currentIndex).toBe(1); // pair b|e
    });

    it('a pair rating of the last pair of an even-length list wraps to the first pair, not back one', async () => {
        const ctx = compareCtx('a b c d e f', 4); // pair e|f
        await moveComparePair.call(ctx, 'left', 'like', 'dislike');
        expect(order(ctx)).toBe('a b c d');
        expect(ctx.currentIndex).toBe(0); // a|b, not a replay of c|d
    });

    // The user, 2026-11-17: undoing a pair rating lost the place too (both files went to the end, and the next Next
    // wrapped to pair 1), and a pair rated from the right side came back with its sides swapped.
    it('undoing a pair rating puts the pair back in its place, and Next goes on from there', async () => {
        const ctx = compareCtx('a b c d e f g h', 2); // pair c|d
        await moveComparePair.call(ctx, 'left', 'like', 'dislike');
        await handleCancel.call(ctx);
        expect(['/src/c.jpg', '/src/d.jpg'].every((p) => disk.has(p))).toBe(true);
        expect(order(ctx)).toBe('a b c d e f g h');
        expect(ctx.currentIndex).toBe(2);
        expect(ctx._restoredPairFiles).toMatchObject({ left: { name: 'c.jpg' }, right: { name: 'd.jpg' } });
        nextMedia.call(ctx);
        expect(listPair(ctx)).toBe('e.jpg|f.jpg');
    });

    it('undoing a pair rated from the right side brings it back on its sides', async () => {
        const ctx = compareCtx('a b c d e f g h', 2); // pair c|d
        await moveComparePair.call(ctx, 'right', 'like', 'dislike'); // d's entry first, then c's
        await handleCancel.call(ctx);
        expect(ctx._restoredPairFiles).toMatchObject({ left: { name: 'c.jpg' }, right: { name: 'd.jpg' } });
        expect(listPair(ctx)).toBe('c.jpg|d.jpg');
    });

    it('undoing a pair rating after a switch to single mode puts both files back in their place', async () => {
        const ctx = compareCtx('a b c d e f g h', 2); // pair c|d
        await moveComparePair.call(ctx, 'left', 'like', 'dislike');
        ctx.isCompareMode = false; // the user switched to single mode
        await handleCancel.call(ctx);
        expect(order(ctx)).toBe('a b c d e f g h');
        expect(ctx.currentIndex).toBe(2); // c, then d with Next
    });

    it('undoing an AI-sorted pair rating puts the files back and returns to the pair number', async () => {
        const ctx = compareCtx('a b c d e f g h', 0, { isSortedByPrediction: true, mlComparePairIndex: 3 });
        ctx.compareLeftFile = ctx.mediaFiles[1]; // the AI pair b|g: not neighbours in the list
        ctx.compareRightFile = ctx.mediaFiles[6];
        await moveComparePair.call(ctx, 'left', 'like', 'dislike');
        expect(ctx.mlComparePairIndex).toBe(0); // a rating goes to the top pair, on purpose
        await handleCancel.call(ctx);
        expect(order(ctx)).toBe('a b c d e f g h');
        expect(ctx._restoredPairFiles).toMatchObject({ left: { name: 'b.jpg' }, right: { name: 'g.jpg' } });
        expect(ctx.mlComparePairIndex).toBe(3);
    });

    it('a pair rating mid-list keeps the place: the next two files slide in', async () => {
        const ctx = compareCtx('a b c d e f g h', 2); // pair c|d
        await moveComparePair.call(ctx, 'left', 'like', 'dislike');
        expect(order(ctx)).toBe('a b e f g h');
        expect(ctx.currentIndex).toBe(2); // e|f
    });
});
