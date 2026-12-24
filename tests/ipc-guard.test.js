import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';
import { join } from 'path';
import { tmpdir } from 'os';

const require = createRequire(import.meta.url);
const { createIpcGuard, isPlainBasename, DEFAULT_REJECT } = require('../ipc-guard.js');
const { createTempDirRegistry } = require('../path-grants.js');

const APP_URL = 'app://media-viewer/index.html';
const GRANTED = join(tmpdir(), 'granted');

function makeIpcMain() {
    return {
        handlers: new Map(),
        listeners: new Map(),
        handle(channel, fn) {
            this.handlers.set(channel, fn);
        },
        on(channel, fn) {
            this.listeners.set(channel, fn);
        },
    };
}

function makeGuard(overrides = {}) {
    const ipcMain = makeIpcMain();
    const logger = { warn: vi.fn() };
    const tempDirs = createTempDirRegistry();
    const grants = {
        resolveAllowed: vi.fn(async (p) =>
            typeof p === 'string' && (p === GRANTED || p.startsWith(GRANTED + require('path').sep)) ? p : null
        ),
        resolveEntry: vi.fn(async () => null), // the store's full read interface (no links here)
        canonicalize: vi.fn(async (p) => p),
    };
    const guard = createIpcGuard({ ipcMain, grants, tempDirs, expectedUrl: APP_URL, logger, ...overrides });
    return { guard, ipcMain, logger, tempDirs, grants };
}

const trusted = (url = APP_URL) => ({ senderFrame: { url, parent: null } });

describe('createIpcGuard sender check', () => {
    it('runs the handler for the app index.html top frame', async () => {
        const { guard, ipcMain } = makeGuard();
        const fn = vi.fn(async () => 'ok');
        guard.handle('ch', [], fn);
        expect(await ipcMain.handlers.get('ch')(trusted())).toBe('ok');
    });

    it('ignores query and fragment on the sender URL', async () => {
        const { guard, ipcMain } = makeGuard();
        guard.handle('ch', [], async () => 'ok');
        expect(await ipcMain.handlers.get('ch')(trusted(APP_URL + '?x=1#y'))).toBe('ok');
    });

    it.each([
        ['another page on the app origin', { senderFrame: { url: 'app://media-viewer/other.html', parent: null } }],
        ['another host', { senderFrame: { url: 'app://other/index.html', parent: null } }],
        ['the same page under file:', { senderFrame: { url: 'file:///C:/app/index.html', parent: null } }],
        ['a sub-frame', { senderFrame: { url: APP_URL, parent: {} } }],
        ['a null frame', { senderFrame: null }],
        ['a remote page', { senderFrame: { url: 'https://example.com/', parent: null } }],
    ])('refuses %s with the default reject value and logs it', async (_label, event) => {
        const { guard, ipcMain, logger } = makeGuard();
        const fn = vi.fn();
        guard.handle('ch', [], fn);
        expect(await ipcMain.handlers.get('ch')(event)).toEqual(DEFAULT_REJECT);
        expect(fn).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalledWith('ipc-guard', expect.stringContaining('Refused ch'));
    });

    it('refuses to be built for a file: URL', () => {
        expect(() => makeGuard({ expectedUrl: 'file:///C:/app/index.html' })).toThrow(
            'ipc-guard: expectedUrl must be an app: URL'
        );
    });

    it('drops an on() message from an untrusted sender', () => {
        const { guard, ipcMain } = makeGuard();
        const fn = vi.fn();
        guard.on('evt', fn);
        ipcMain.listeners.get('evt')({ senderFrame: null }, 'x');
        expect(fn).not.toHaveBeenCalled();
        ipcMain.listeners.get('evt')(trusted(), 'x');
        expect(fn).toHaveBeenCalledWith(trusted(), 'x');
    });
});

describe('createIpcGuard argument kinds', () => {
    it('passes the ORIGINAL argument string to the handler', async () => {
        const { guard, ipcMain, grants } = makeGuard();
        grants.resolveAllowed.mockImplementation(async () => 'C:\\CANONICAL\\different');
        const fn = vi.fn(async (_e, p) => p);
        guard.handle('ch', [guard.kinds.grantedPath], fn);
        const original = join(GRANTED, 'a.jpg');
        expect(await ipcMain.handlers.get('ch')(trusted(), original)).toBe(original);
    });

    it('refuses a path outside every grant, and a relative one', async () => {
        const { guard, ipcMain } = makeGuard();
        guard.handle('ch', [guard.kinds.grantedPath], async () => 'ok');
        const h = ipcMain.handlers.get('ch');
        expect(await h(trusted(), join(tmpdir(), 'elsewhere', 'a.jpg'))).toEqual(DEFAULT_REJECT);
        expect(await h(trusted(), 'relative/a.jpg')).toEqual(DEFAULT_REJECT);
        expect(await h(trusted(), 42)).toEqual(DEFAULT_REJECT);
    });

    it('refuses more arguments than the channel declares', async () => {
        const { guard, ipcMain } = makeGuard();
        guard.handle('ch', [guard.kinds.string], async () => 'ok');
        expect(await ipcMain.handlers.get('ch')(trusted(), 'a', 'b')).toEqual(DEFAULT_REJECT);
    });

    it('returns a per-channel reject value (value or factory)', async () => {
        const { guard, ipcMain } = makeGuard();
        guard.handle('a', [guard.kinds.grantedPath], async () => true, { rejectValue: false });
        guard.handle('b', [guard.kinds.grantedPath], async () => 'x', { rejectValue: null });
        guard.handle('c', [guard.kinds.grantedPath], async () => 'x', { rejectValue: () => ({ entries: [] }) });
        expect(await ipcMain.handlers.get('a')(trusted(), 'rel')).toBe(false);
        expect(await ipcMain.handlers.get('b')(trusted(), 'rel')).toBeNull();
        expect(await ipcMain.handlers.get('c')(trusted(), 'rel')).toEqual({ entries: [] });
    });

    it('validates trackedTempDir and grantedOrTempMediaRead against the registry', async () => {
        // Media reads need isMediaFile since PR #78's close-out (B).
        const { guard, ipcMain, tempDirs } = makeGuard({ isMediaFile: (ext) => ['.png', '.jpg'].includes(ext) });
        const dir = join(tmpdir(), 'mv-keyframes-1');
        tempDirs.add(dir);
        guard.handle('rm', [guard.kinds.trackedTempDir], async () => 'ok');
        guard.handle('clip', [guard.arrayOf(guard.kinds.grantedOrTempMediaRead, 3)], async () => 'ok');
        expect(await ipcMain.handlers.get('rm')(trusted(), dir)).toBe('ok');
        expect(await ipcMain.handlers.get('rm')(trusted(), join(tmpdir(), 'mv-keyframes-2'))).toEqual(DEFAULT_REJECT);
        expect(await ipcMain.handlers.get('clip')(trusted(), [join(dir, 'f.png'), join(GRANTED, 'a.jpg')])).toBe('ok');
        expect(await ipcMain.handlers.get('clip')(trusted(), [join(dir, 'sub', 'f.png')])).toEqual(DEFAULT_REJECT);
        expect(
            await ipcMain.handlers.get('clip')(
                trusted(),
                ['a', 'b', 'c', 'd'].map((n) => join(dir, n))
            )
        ).toEqual(DEFAULT_REJECT);
    });

    it('int, optional, oneOf, shape and binary behave as declared', async () => {
        const { guard } = makeGuard();
        const i = guard.int(1, 100);
        expect([i(1), i(100), i(0), i(101), i(1.5), i('5')]).toEqual([true, true, false, false, false, false]);
        const o = guard.optional(i);
        expect([o(undefined), o(null), o(5), o(0)]).toEqual([true, true, true, false]);
        const one = guard.oneOf('hash', 'sort');
        expect([one('hash'), one('feature'), one(undefined)]).toEqual([true, false, false]);
        const s = guard.shape({ a: guard.kinds.string, b: guard.kinds.basename });
        expect(await s({ a: 'x', b: 'y.jpg' })).toBe(true);
        expect(await s({ a: 'x', b: '../y.jpg' })).toBe(false);
        expect(await s(null)).toBe(false);
        expect(await s(['x'])).toBe(false);
        expect(guard.kinds.binary(new ArrayBuffer(4))).toBe(true);
        expect(guard.kinds.binary(new Uint8Array(4))).toBe(true);
        expect(guard.kinds.binary('bytes')).toBe(false);
    });
});

describe('async kinds and missing arguments (G1: hub row 61, M18 and M19)', () => {
    it('shape awaits an async field kind: a field that resolves false refuses the call', async () => {
        const { guard, ipcMain } = makeGuard();
        const s = guard.shape({ folder: guard.kinds.grantedPath });
        const outside = join(tmpdir(), 'elsewhere');
        expect(await s({ folder: outside })).toBe(false);
        expect(await s({ folder: join(GRANTED, 'a') })).toBe(true); // control
        const handler = vi.fn(async () => 'ok');
        guard.handle('ch', [s], handler);
        expect(await ipcMain.handlers.get('ch')(trusted(), { folder: outside })).toEqual(DEFAULT_REJECT);
        expect(handler).not.toHaveBeenCalled();
    });

    it('a call that leaves out a declared argument is refused before its handler runs', async () => {
        const { guard, ipcMain } = makeGuard();
        const handler = vi.fn(async () => 'ok');
        guard.handle('ch', [guard.kinds.string, guard.kinds.string], handler);
        expect(await ipcMain.handlers.get('ch')(trusted(), 'a')).toEqual(DEFAULT_REJECT);
        expect(await ipcMain.handlers.get('ch')(trusted())).toEqual(DEFAULT_REJECT);
        expect(handler).not.toHaveBeenCalled();
        expect(await ipcMain.handlers.get('ch')(trusted(), 'a', 'b')).toBe('ok'); // control
    });
});

describe('isPlainBasename', () => {
    it.each([
        ['a.jpg', 'linux', true],
        ['a b (1).jpg', 'win32', true],
        ['', 'linux', false],
        ['.', 'linux', false],
        ['..', 'linux', false],
        ['a/b.jpg', 'linux', false],
        ['a\\b.jpg', 'linux', false],
        ['a\0b', 'linux', false],
        ['a.jpg:stream', 'win32', false],
        ['a.jpg:stream', 'linux', true],
        ['x'.repeat(256), 'linux', false],
    ])('%j on %s → %s', (name, platform, expected) => {
        expect(isPlainBasename(name, platform)).toBe(expected);
    });
});

describe('tierAssignmentsKind', () => {
    const { tierAssignmentsKind } = require('../ipc-guard.js');
    const { isMediaFile } = require('../media-formats.js');
    const folder = join(tmpdir(), 'media');
    const kind = tierAssignmentsKind({ isMediaFile });
    const check = (assignments, f = folder) => kind(assignments, [f, assignments]);

    it('accepts integer tiers for media files directly in the folder', () => {
        expect(check({ [join(folder, 'a.jpg')]: 0, [join(folder, 'b.png')]: 3 })).toBe(true);
        expect(check({})).toBe(true);
    });

    it.each([
        ['a string tier', { [join(folder, 'a.jpg')]: 'x' }],
        ['a fractional tier', { [join(folder, 'a.jpg')]: 1.5 }],
        ['a negative tier', { [join(folder, 'a.jpg')]: -1 }],
        ['a tier above the cap', { [join(folder, 'a.jpg')]: 101 }],
        ['a file in a subfolder', { [join(folder, 'sub', 'a.jpg')]: 1 }],
        ['a file in a sibling folder', { [join(tmpdir(), 'other', 'a.jpg')]: 1 }],
        ['a .. key', { [join(folder, '..', 'a.jpg')]: 1 }],
        ['a relative key', { 'a.jpg': 1 }],
        ['a non-media file', { [join(folder, 'notes.txt')]: 1 }],
    ])('refuses %s', (_label, assignments) => {
        expect(check(assignments)).toBe(false);
    });

    it('refuses non-object payloads and a relative folder', () => {
        expect(check(null)).toBe(false);
        expect(check([])).toBe(false);
        expect(check('x')).toBe(false);
        expect(check({ [join(folder, 'a.jpg')]: 1 }, 'relative')).toBe(false);
    });
});

describe('tierAssignmentsKind dot segments (final review I3)', () => {
    const { tierAssignmentsKind } = require('../ipc-guard.js');
    const { isMediaFile } = require('../media-formats.js');
    const sep = require('path').sep;
    const folder = join(tmpdir(), 'media');
    const kind = tierAssignmentsKind({ isMediaFile });

    it('refuses a key with a raw .. segment even when it resolves to a direct child', () => {
        const key = folder + sep + 'sub' + sep + '..' + sep + 'a.jpg';
        expect(kind({ [key]: 1 }, [folder])).toBe(false);
        expect(kind({ [folder + sep + 'a.jpg']: 1 }, [folder])).toBe(true); // control
    });
});

describe('sender identity (final review I1)', () => {
    it('on() accepts a per-channel sender check in place of the URL check', () => {
        const { guard, ipcMain } = makeGuard();
        const win = {};
        const fn = vi.fn();
        guard.on('close-ok', fn, { isTrusted: (event) => event.sender === win });
        // A frame URL the default check would refuse, from the app's own window: accepted.
        ipcMain.listeners.get('close-ok')({
            sender: win,
            senderFrame: { url: 'file:///elsewhere.html', parent: null },
        });
        expect(fn).toHaveBeenCalledTimes(1);
        // Another sender: refused.
        ipcMain.listeners.get('close-ok')({ sender: {}, senderFrame: { url: APP_URL, parent: null } });
        expect(fn).toHaveBeenCalledTimes(1);
    });

    // Source-text wiring check (main.js needs Electron, so it is not unit-loadable): the window is
    // loaded from, the IPC guard trusts, and the navigation lock allows the same INDEX_URL constant.
    it('main.js loads, authorizes and allows navigation to the same INDEX_URL constant', () => {
        const fs = require('fs');
        const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
        expect(src).toContain('const INDEX_URL = `${APP_ORIGIN}/index.html`;');
        // G2 PR 2 T6: the parity flag rides on the same constant as a query, which pageId drops (F15).
        expect(src).toContain(
            "await win.loadURL(process.env.MV_HASH_PARITY === '1' ? `${INDEX_URL}?hashParity=1` : INDEX_URL);"
        );
        expect(src).toContain('expectedUrl: INDEX_URL,');
        expect(src).toContain('if (url === INDEX_URL) {');
        expect(src).not.toContain('INDEX_HTML');
        expect(src).not.toContain('normalizeFileUrl');
        expect(src).not.toContain('pathToFileURL');
    });
});

// Review M-a: entry operations (a move renames the link itself, an existence check) are
// authorized by the entry's folder; content reads follow a link out of a granted folder only to a
// media file, so a planted link to a key file or a document is still refused.
describe('entry and linked-media kinds (review M-a)', () => {
    const LINK = join(GRANTED, 'pic.png');
    const MEDIA_TARGET = join(tmpdir(), 'elsewhere', 'real.png');
    const SECRET_TARGET = join(tmpdir(), 'elsewhere', 'id_rsa');
    const isMediaFile = (ext) => ['.png', '.jpg', '.mp4', '.jxl'].includes(ext);

    function guardWith(target, { media = isMediaFile } = {}) {
        const grants = {
            resolveAllowed: vi.fn(async () => null), // the link's target is outside every grant
            resolveEntry: vi.fn(async (x) => (x === LINK ? x : null)), // the entry itself is inside
            canonicalize: vi.fn(async () => target),
        };
        return makeGuard({ grants, isMediaFile: media });
    }

    async function verdict(guard, ipcMain, kind, arg) {
        guard.handle('ch', [kind], async () => 'ok');
        return ipcMain.handlers.get('ch')(trusted(), arg);
    }

    it('grantedEntry accepts a link entry in a granted folder, where grantedPath refuses it', async () => {
        const a = guardWith(MEDIA_TARGET);
        expect(await verdict(a.guard, a.ipcMain, a.guard.kinds.grantedEntry, LINK)).toBe('ok');
        const b = guardWith(MEDIA_TARGET);
        expect(await verdict(b.guard, b.ipcMain, b.guard.kinds.grantedPath, LINK)).toEqual(DEFAULT_REJECT);
    });

    it('grantedEntry refuses an entry whose folder is not granted', async () => {
        const { guard, ipcMain } = guardWith(MEDIA_TARGET);
        const outside = join(tmpdir(), 'x', 'pic.png');
        expect(await verdict(guard, ipcMain, guard.kinds.grantedEntry, outside)).toEqual(DEFAULT_REJECT);
    });

    // PR #78 close-out B: the in-grant branch read ANY file inside a granted folder; only the link
    // branch checked for media. Every content-read caller (JXL decode, video probe, keyframes, CLIP)
    // reads media, so the in-grant branch now requires a media file name too.
    it('grantedMediaRead refuses a non-media file inside a grant, and accepts a media one', async () => {
        const grants = {
            resolveAllowed: vi.fn(async (x) => x),
            resolveEntry: vi.fn(async (x) => x),
            canonicalize: vi.fn(async (x) => x),
        };
        const a = makeGuard({ grants, isMediaFile });
        expect(await verdict(a.guard, a.ipcMain, a.guard.kinds.grantedMediaRead, join(GRANTED, 'notes.txt'))).toEqual(
            DEFAULT_REJECT
        );
        const b = makeGuard({ grants, isMediaFile });
        expect(await verdict(b.guard, b.ipcMain, b.guard.kinds.grantedMediaRead, join(GRANTED, 'a.jxl'))).toBe('ok');
    });

    it('grantedMediaRead follows a link out of a granted folder to a media file', async () => {
        const { guard, ipcMain } = guardWith(MEDIA_TARGET);
        expect(await verdict(guard, ipcMain, guard.kinds.grantedMediaRead, LINK)).toBe('ok');
    });

    it('grantedMediaRead refuses a link whose real target is not a media file', async () => {
        const { guard, ipcMain } = guardWith(SECRET_TARGET);
        expect(await verdict(guard, ipcMain, guard.kinds.grantedMediaRead, LINK)).toEqual(DEFAULT_REJECT);
    });

    it('grantedMediaRead refuses an entry whose folder is not granted, whatever it links to', async () => {
        const { guard, ipcMain } = guardWith(MEDIA_TARGET);
        const outside = join(tmpdir(), 'x', 'pic.png');
        expect(await verdict(guard, ipcMain, guard.kinds.grantedMediaRead, outside)).toEqual(DEFAULT_REJECT);
    });

    it('grantedMediaRead stays strict when the guard has no isMediaFile', async () => {
        const { guard, ipcMain } = guardWith(MEDIA_TARGET, { media: null }); // null: an undefined would take the default;
        expect(await verdict(guard, ipcMain, guard.kinds.grantedMediaRead, LINK)).toEqual(DEFAULT_REJECT);
    });

    it('grantedOrTempMediaRead accepts a tracked temp file and a linked media file', async () => {
        const { guard, ipcMain, tempDirs } = guardWith(MEDIA_TARGET);
        const tmpDir = join(tmpdir(), 'mv-keyframes-x');
        tempDirs.add(tmpDir);
        guard.handle('batch', [guard.kinds.grantedOrTempMediaRead], async () => 'ok');
        const h = ipcMain.handlers.get('batch');
        expect(await h(trusted(), join(tmpDir, 'frame-001.png'))).toBe('ok');
        expect(await h(trusted(), LINK)).toBe('ok');
    });

    // G1 I1 (spec D12): the in-grant branch checked only the REQUESTED name. A link named pic.png in a
    // granted folder that resolves to a document in the same folder passed as media. The rule now
    // also checks the file the path resolves to.
    it('grantedMediaRead refuses a media-named path whose resolved target is not media', async () => {
        const grants = {
            resolveAllowed: vi.fn(async () => join(GRANTED, 'notes.txt')), // inside the grant, not media
            resolveEntry: vi.fn(async (x) => x),
            canonicalize: vi.fn(async () => join(GRANTED, 'notes.txt')),
        };
        const { guard, ipcMain } = makeGuard({ grants, isMediaFile });
        expect(await verdict(guard, ipcMain, guard.kinds.grantedMediaRead, join(GRANTED, 'pic.png'))).toEqual(
            DEFAULT_REJECT
        );
    });

    it('grantedOrTempMediaRead refuses the same path', async () => {
        const grants = {
            resolveAllowed: vi.fn(async () => join(GRANTED, 'notes.txt')),
            resolveEntry: vi.fn(async (x) => x),
            canonicalize: vi.fn(async () => join(GRANTED, 'notes.txt')),
        };
        const { guard, ipcMain } = makeGuard({ grants, isMediaFile });
        expect(await verdict(guard, ipcMain, guard.kinds.grantedOrTempMediaRead, join(GRANTED, 'pic.png'))).toEqual(
            DEFAULT_REJECT
        );
    });
});

// A content read acts on the file the rule approved, not on the page's own string (BACKLOG "Content reads: hand the
// canonical target to the handler"): a link pointed at another file after the check is then not followed. Every other
// kind still passes the argument as the page wrote it (see "passes the ORIGINAL argument string to the handler").
describe('a content read hands its handler the file the rule resolved', () => {
    const LINK = join(GRANTED, 'pic.png');
    const TARGET = join(tmpdir(), 'elsewhere', 'real.png');
    const PLAIN = join(GRANTED, 'plain.jpg');
    const isMediaFile = (ext) => ['.png', '.jpg', '.mp4', '.jxl'].includes(ext);

    /** The arguments the handler receives for `args`, or null when the call is refused. */
    async function received(kindsOf, args) {
        const grants = {
            resolveAllowed: vi.fn(async (p) => (p === PLAIN || p === GRANTED ? p : null)),
            resolveEntry: vi.fn(async (p) => (p === LINK || p === PLAIN ? p : null)),
            canonicalize: vi.fn(async (p) => (p === LINK ? TARGET : p)),
        };
        const g = makeGuard({ grants, isMediaFile });
        const keyframes = join(tmpdir(), 'mv-keyframes-y');
        g.tempDirs.add(keyframes);
        let seen = null;
        g.guard.handle('ch', kindsOf(g.guard), async (_event, ...rest) => {
            seen = rest;
        });
        await g.ipcMain.handlers.get('ch')(trusted(), ...args);
        return seen;
    }

    it('for a single argument, with the arguments after it as they were', async () => {
        const kindsOf = (guard) => [guard.kinds.grantedMediaRead, guard.optional(guard.int(1, 100))];
        expect(await received(kindsOf, [LINK, 7])).toEqual([TARGET, 7]);
        // The handler's own default applies to an argument left out, so none is added.
        expect(await received(kindsOf, [LINK])).toEqual([TARGET]);
        expect(await received(kindsOf, [PLAIN, 7])).toEqual([PLAIN, 7]); // control: no link, nothing to resolve
    });

    it('for an optional argument', async () => {
        const kindsOf = (guard) => [guard.kinds.string, guard.optional(guard.kinds.grantedMediaRead)];
        expect(await received(kindsOf, ['x', LINK])).toEqual(['x', TARGET]);
        expect(await received(kindsOf, ['x', null])).toEqual(['x', null]);
    });

    it("inside an array, in order, and a keyframe from the app's temp folder comes through as it is", async () => {
        const kindsOf = (guard) => [guard.arrayOf(guard.kinds.grantedOrTempMediaRead, 100)];
        const frame = join(tmpdir(), 'mv-keyframes-y', 'frame-001.png');
        const sent = [frame, LINK, PLAIN];
        expect(await received(kindsOf, [sent])).toEqual([[frame, TARGET, PLAIN]]);
        expect(sent).toEqual([frame, LINK, PLAIN]); // the caller's array is not rewritten
    });

    it('inside a shape', async () => {
        const kindsOf = (guard) => [guard.shape({ file: guard.kinds.grantedMediaRead, note: guard.kinds.string })];
        expect(await received(kindsOf, [{ file: LINK, note: 'n' }])).toEqual([{ file: TARGET, note: 'n' }]);
    });

    it('for every resolved field of a shape, and for shapes inside an array', async () => {
        const pair = (guard) =>
            guard.shape({ left: guard.kinds.grantedMediaRead, right: guard.kinds.grantedMediaRead });
        const [sent, resolved] = [
            { left: LINK, right: LINK },
            { left: TARGET, right: TARGET },
        ];
        expect(await received((guard) => [pair(guard)], [sent])).toEqual([resolved]);
        const plain = { left: PLAIN, right: LINK };
        expect(await received((guard) => [guard.arrayOf(pair(guard), 5)], [[sent, plain]])).toEqual([
            [resolved, { left: PLAIN, right: TARGET }],
        ]);
        expect(sent).toEqual({ left: LINK, right: LINK }); // the caller's object is not rewritten
    });

    // A move or a folder reached through a junction must keep the page's spelling: every path-keyed store matches on it.
    it('but a move and an existence check keep every path as the page wrote it', async () => {
        const grants = {
            resolveAllowed: vi.fn(async () => join(tmpdir(), 'real-folder')),
            resolveEntry: vi.fn(async () => join(tmpdir(), 'real-folder', 'pic.png')),
            canonicalize: vi.fn(async () => TARGET),
        };
        const { guard, ipcMain } = makeGuard({ grants, isMediaFile });
        const { kinds, shape } = guard;
        const handler = vi.fn(async () => 'ok');
        guard.handle(
            'move',
            [shape({ sourcePath: kinds.mediaEntry, targetFolder: kinds.grantedPath, fileName: kinds.mediaBasename })],
            handler
        );
        guard.handle('exists', [kinds.grantedEntry], handler);
        const move = { sourcePath: LINK, targetFolder: GRANTED, fileName: 'pic.png' };
        await ipcMain.handlers.get('move')(trusted(), { ...move });
        await ipcMain.handlers.get('exists')(trusted(), LINK);
        expect(handler.mock.calls.map(([, arg]) => arg)).toEqual([move, LINK]);
    });

    it('and an array with one refused file refuses the call', async () => {
        const kindsOf = (guard) => [guard.arrayOf(guard.kinds.grantedOrTempMediaRead, 100)];
        const outside = join(tmpdir(), 'x', 'pic.png');
        expect(await received(kindsOf, [[LINK, outside]])).toBeNull();
        expect(await received(kindsOf, [[outside, LINK]])).toBeNull();
    });
});

// Commit security review (2026-10-11): the direct-child check folded with JS toLowerCase(), which
// equates names NTFS keeps distinct (U+212A KELVIN SIGN vs 'k'), so a file in a look-alike sibling
// passed as a child of the folder being applied.
describe('tierAssignmentsKind and Unicode look-alikes (commit security review)', () => {
    const { tierAssignmentsKind } = require('../ipc-guard.js');

    it('refuses a key in a look-alike sibling of the folder', () => {
        const kind = tierAssignmentsKind({ isMediaFile: () => true, platform: process.platform });
        const folder = join(tmpdir(), 'keys');
        const lookAlike = join(tmpdir(), '\u212Aeys', 'a.png');
        expect(kind({ [join(folder, 'a.png')]: 1 }, [folder])).toBe(true); // control
        expect(kind({ [lookAlike]: 1 }, [folder])).toBe(false);
    });
});

// Deep review #9 and #8: entry operations are authorized by the entry's own folder only, and a
// move may only carry a media file under a media file name, so a cache file of chosen text can
// no longer be renamed to an arbitrary name (desktop.ini, run.bat, x.url) under a grant.
describe('move kinds (deep review #8, #9)', () => {
    const IN = join(GRANTED, 'a.png');
    const isMediaFile = (ext) => ['.png', '.jpg', '.mp4', '.jxl'].includes(ext);

    function guardWith({ entryInside = true, targetInside = true, media = isMediaFile } = {}) {
        const grants = {
            resolveAllowed: vi.fn(async (x) => (targetInside ? x : null)),
            resolveEntry: vi.fn(async (x) => (entryInside ? x : null)),
            canonicalize: vi.fn(async (x) => x),
        };
        return makeGuard({ grants, isMediaFile: media });
    }

    async function verdict(g, kind, arg) {
        g.guard.handle('ch', [kind], async () => 'ok');
        return g.ipcMain.handlers.get('ch')(trusted(), arg);
    }

    it('grantedEntry refuses an entry outside every grant even when it resolves into one', async () => {
        const g = guardWith({ entryInside: false, targetInside: true });
        expect(await verdict(g, g.guard.kinds.grantedEntry, join(tmpdir(), 'x', 'link.png'))).toEqual(DEFAULT_REJECT);
    });

    it('mediaEntry accepts a media file entry in a granted folder', async () => {
        const g = guardWith();
        expect(await verdict(g, g.guard.kinds.mediaEntry, IN)).toBe('ok');
    });

    it.each(['.hash_cache.json', '.sort_cache.json', 'notes.txt'])(
        'mediaEntry refuses the non-media source %s',
        async (name) => {
            const g = guardWith();
            expect(await verdict(g, g.guard.kinds.mediaEntry, join(GRANTED, name))).toEqual(DEFAULT_REJECT);
        }
    );

    it('mediaBasename accepts a media file name', async () => {
        const g = guardWith();
        expect(await verdict(g, g.guard.kinds.mediaBasename, 'IMG_0001 (1).jpg')).toBe('ok');
    });

    it.each(['desktop.ini', 'run.bat', 'x.url', 'a.png.lnk', 'a.png/x', ''])(
        'mediaBasename refuses %j',
        async (name) => {
            const g = guardWith();
            expect(await verdict(g, g.guard.kinds.mediaBasename, name)).toEqual(DEFAULT_REJECT);
        }
    );

    it('both media kinds refuse everything when the guard has no isMediaFile', async () => {
        const g = guardWith({ media: null });
        expect(await verdict(g, g.guard.kinds.mediaEntry, IN)).toEqual(DEFAULT_REJECT);
        const h = guardWith({ media: null });
        expect(await verdict(h, h.guard.kinds.mediaBasename, 'a.png')).toEqual(DEFAULT_REJECT);
    });
});

// Deep review #5: the _Tier-N link check folded the WHOLE realpath, so in a case-sensitive tree a
// junction into a sibling differing only by case passed. Only the tier folder's own name may differ
// (by ASCII case); its parent must be exactly the real folder.
describe('tierDirMatches (deep review #5)', () => {
    const { tierDirMatches } = require('../ipc-guard.js');
    const root = join(tmpdir(), 'Photos');

    it('accepts the tier folder directly inside the real folder, in any ASCII case', () => {
        expect(tierDirMatches(join(root, '_Tier-1'), root, '_Tier-1')).toBe(true);
        expect(tierDirMatches(join(root, '_tier-1'), root, '_Tier-1')).toBe(true);
    });

    it('refuses a parent that differs only by case (a sibling in a case-sensitive tree)', () => {
        expect(tierDirMatches(join(tmpdir(), 'photos', '_Tier-1'), root, '_Tier-1')).toBe(false);
    });

    it('refuses a Unicode look-alike name, another tier, and a deeper path', () => {
        const k = String.fromCharCode(0x212a);
        expect(tierDirMatches(join(root, '_Tier-1' + k), root, '_Tier-1')).toBe(false);
        expect(tierDirMatches(join(root, '_Tier-2'), root, '_Tier-1')).toBe(false);
        expect(tierDirMatches(join(root, 'x', '_Tier-1'), root, '_Tier-1')).toBe(false);
    });
});

// Windows' MAX_PATH counts the end mark, so 259 characters is the longest path the bundled ffprobe opens (measured,
// 4.0.2; tests/main-hardening.test.js runs it). A content read's resolved path can be longer than the one the page sent.
describe('externalToolPath', () => {
    const { externalToolPath } = require('../ipc-guard.js');
    const ofLength = (root, length) => root + 'f'.repeat(length - root.length - 4) + '.mp4';

    it('passes a path of up to 259 characters as it is', () => {
        for (const p of ['C:\\v\\a.mp4', '\\\\server\\share\\a.mp4', ofLength('C:\\v\\', 259)]) {
            expect(externalToolPath(p, 'win32')).toBe(p);
        }
    });

    it('gives a path of 260 characters or more the prefix that lifts the limit', () => {
        const local = ofLength('C:\\v\\', 260);
        expect(externalToolPath(local, 'win32')).toBe('\\\\?\\' + local);
        const share = ofLength('\\\\server\\share\\', 300);
        expect(externalToolPath(share, 'win32')).toBe('\\\\?\\UNC\\' + share.slice(2));
        const prefixed = '\\\\?\\' + local;
        expect(externalToolPath(prefixed, 'win32')).toBe(prefixed);
    });

    it('changes nothing off Windows', () => {
        const p = '/v/' + 'f'.repeat(300) + '.mp4';
        expect(externalToolPath(p, 'linux')).toBe(p);
    });
});
