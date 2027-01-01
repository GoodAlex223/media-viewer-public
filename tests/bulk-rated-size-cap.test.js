// BACKLOG "`readBulkRatedFile` and its recovery read have no size cap": main reads .bulk_rated.json, and the writer's
// tmps beside a torn one, up to a cap. The ratings exist nowhere else, so a file main refuses to read must come back as
// "could not read", never as "no ratings": the page saves over a file it believes empty. main.js needs Electron, so
// its two handlers run here from their own source text, with the page's own load and save methods and real files.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'module';
import { CoalescingSaver } from '../coalescing-saver.js';
const require = createRequire(import.meta.url);
const fsp = require('fs').promises;
const fsSync = require('fs');
const os = require('os');
const path = require('path');
const atomicWrite = require('../atomic-write.js');
const { withReadRetries } = require('../feature-cache-ledger');

const main = fsSync.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf-8');
const page = fsSync.readFileSync(path.join(__dirname, '..', 'media-viewer.js'), 'utf-8');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const CAP = 400; // stands in for main's BULK_RATED_MAX_BYTES, so no test writes 64 MB
const NAME = '.bulk_rated.json';

let dir;
let target;
let warnings;
let origWindow;

beforeEach(async () => {
    dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'mv-bulk-cap-'));
    target = path.join(dir, NAME);
    warnings = [];
    origWindow = globalThis.window;
});

afterEach(async () => {
    globalThis.window = origWindow;
    vi.restoreAllMocks();
    await fsp.rm(dir, { recursive: true, force: true });
});

/** One of main.js's handlers, run from its shipped source. */
function mainHandler(channel) {
    const from = main.indexOf(`guard.handle('${channel}',`);
    const to = main.indexOf('\n    guard.handle(', from + 1);
    expect(from).toBeGreaterThan(-1);
    expect(to).toBeGreaterThan(from);
    let handler;
    const scope = {
        guard: { handle: (_channel, _kinds, fn) => (handler = fn) },
        kinds: {},
        path,
        fs: fsp,
        assertFixedPath: async () => {},
        logger: { warn: (_source, message) => warnings.push(message) },
        atomicWriter: atomicWrite.createAtomicWriter({
            fs: fsp,
            assertPath: async () => {},
            withRetries: (fn) => withReadRetries(fn, { sleep: async () => {} }),
        }),
        readRecoveryCopy: atomicWrite.readRecoveryCopy,
        readBounded: atomicWrite.readBounded,
        BULK_RATED_MAX_BYTES: CAP,
    };
    new Function(...Object.keys(scope), main.slice(from, to))(...Object.values(scope));
    return (...args) => handler({}, ...args);
}

/** A MediaViewer method from its shipped source. */
function pageMethod(name) {
    const match = page.match(new RegExp(`^ {4}async ${name}\\((.*)\\) \\{\\n([\\s\\S]*?)\\n {4}\\}\\n`, 'm'));
    expect(match).not.toBeNull();
    return new AsyncFunction(match[1], match[2]);
}

/** Opens `dir` in the page, rates x.png there and saves, as a user would. */
async function openRateAndSave() {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    globalThis.window = {
        electronAPI: {
            readBulkRatedFile: mainHandler('readBulkRatedFile'),
            writeBulkRatedFile: mainHandler('writeBulkRatedFile'),
            logError: vi.fn(),
        },
    };
    const viewer = {
        baseFolderPath: dir,
        currentFolderPath: 'folder',
        mediaFiles: [{ name: 'x.png' }, { name: 'old.png' }],
        _bulkRatedSaveWarning: { warned: false },
        showNotification: vi.fn(),
        saveBulkRatedFile: pageMethod('saveBulkRatedFile'),
        _writeBulkRated: pageMethod('_writeBulkRated'),
    };
    viewer._bulkRatedSaver = new CoalescingSaver((folder, payload) => viewer._writeBulkRated(folder, payload));
    await pageMethod('loadBulkRatedFile').call(viewer);
    viewer.bulkRated.set('x.png', 'good');
    await viewer.saveBulkRatedFile();
    return viewer;
}

const ratings = (padBytes = 0) => JSON.stringify({ version: 1, good: ['old.png'], bad: [] }) + ' '.repeat(padBytes);
const TORN = '{"version":1,"good":["ol';
/** One of the writer's tmps beside the ratings file, `age` seconds old. */
function plantCopy(digit, text, age) {
    const p = path.join(dir, `${NAME}.${digit.repeat(12)}.tmp`);
    fsSync.writeFileSync(p, text);
    const t = Date.now() / 1000 - age;
    fsSync.utimesSync(p, t, t);
}
const folderContents = () =>
    Object.fromEntries(
        fsSync.readdirSync(dir).map((name) => [name, fsSync.readFileSync(path.join(dir, name), 'utf8')])
    );

describe('a ratings file over the cap', () => {
    it('reads as "too large", never as no ratings, and starts no recovery search', async () => {
        await fsp.writeFile(target, ratings(CAP));
        plantCopy('a', ratings(), 100);
        expect(await mainHandler('readBulkRatedFile')(dir)).toEqual({ success: false, error: 'too large' });
        expect(warnings).toEqual([]);
    });

    it('is never overwritten: a rating given in that folder leaves the file as it was', async () => {
        await fsp.writeFile(target, ratings(CAP));
        const before = folderContents();
        const viewer = await openRateAndSave();
        expect(viewer._bulkRatedUnread).toBe(true);
        expect(viewer.showNotification.mock.calls[0][0]).toContain('Could not read the bulk ratings');
        expect(folderContents()).toEqual(before);
    });

    it('control: the same steps on a file under the cap save the new rating beside the old one', async () => {
        await fsp.writeFile(target, ratings());
        await openRateAndSave();
        expect(JSON.parse(await fsp.readFile(target, 'utf8'))).toEqual({
            version: 1,
            good: ['old.png', 'x.png'],
            bad: [],
        });
    });
});

describe('the recovery read beside a torn ratings file', () => {
    // An older copy would bring back older ratings, and the save that follows sweeps the newer copy away.
    it('stops at a copy over the cap: nothing is recovered from an older one, and nothing is overwritten', async () => {
        await fsp.writeFile(target, TORN);
        plantCopy('a', ratings(CAP), 1000);
        plantCopy('b', ratings(), 2000);
        const before = folderContents();
        const viewer = await openRateAndSave();
        expect(viewer._bulkRatedUnread).toBe(true);
        expect(folderContents()).toEqual(before);
    });

    it('tries the 10 newest copies and no more, and nothing is overwritten when none is whole', async () => {
        await fsp.writeFile(target, TORN);
        for (let i = 0; i < 9; i++) {
            plantCopy(String(i), TORN, 100 + i);
        }
        plantCopy('a', ratings(), 200); // the tenth
        expect(await mainHandler('readBulkRatedFile')(dir)).toMatchObject({ success: true, recovered: true });
        plantCopy('9', TORN, 150); // now the eleventh
        const before = folderContents();
        const viewer = await openRateAndSave();
        expect(viewer._bulkRatedUnread).toBe(true);
        expect(folderContents()).toEqual(before);
    });
});

describe("main's cap for the ratings file", () => {
    // Too low, and a real folder's ratings could no longer be read. A name is at most 255 UTF-16 units, 3 bytes each in
    // UTF-8, and the file spends 8 more on each: quotes, comma, indent, line end.
    it('has room for 80,000 rated files with the longest names Windows allows', () => {
        const declared = main.match(/^const BULK_RATED_MAX_BYTES = (\d+) \* 1024 \* 1024;/m);
        expect(declared).not.toBeNull();
        expect(Number(declared[1]) * 1024 * 1024).toBeGreaterThan(80_000 * (255 * 3 + 8));
    });
});
