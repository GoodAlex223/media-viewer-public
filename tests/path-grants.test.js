import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'module';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, access } from 'fs/promises';
import { tmpdir } from 'os';
import { basename, dirname, join, sep } from 'path';

const require = createRequire(import.meta.url);
const { createGrantStore, createTempDirRegistry, createMediaReadRule, GRANTS_VERSION } = require('../path-grants.js');
const { isMediaFile } = require('../media-formats.js');

let tmp;
let storePath;
beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), 'mv-grants-'));
    storePath = join(tmp, 'userData', 'folder-grants.json');
});
afterEach(async () => {
    await rm(tmp, { recursive: true, force: true });
});

async function makeDir(...parts) {
    const p = join(tmp, ...parts);
    await mkdir(p, { recursive: true });
    return p;
}

describe('createGrantStore', () => {
    it('allows a path inside a granted folder and refuses one outside it', async () => {
        const photos = await makeDir('photos');
        const other = await makeDir('other');
        const store = createGrantStore({ storePath });
        await store.load();
        await store.grant(photos);
        expect(await store.resolveAllowed(join(photos, 'a.jpg'))).not.toBeNull();
        expect(await store.resolveAllowed(join(other, 'a.jpg'))).toBeNull();
    });

    it('is boundary-aware: a sibling whose name extends the root is outside it', async () => {
        const photos = await makeDir('photos');
        const photos2 = await makeDir('photos2');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        expect(await store.resolveAllowed(join(photos2, 'a.jpg'))).toBeNull();
    });

    it('allows the granted folder itself', async () => {
        const photos = await makeDir('photos');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        expect(await store.resolveAllowed(photos)).not.toBeNull();
    });

    it('allows a not-yet-existing path under a granted folder (a folder to create, a move target)', async () => {
        const photos = await makeDir('photos');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        expect(await store.resolveAllowed(join(photos, 'new', 'deeper', 'x.jpg'))).not.toBeNull();
    });

    it('refuses a .. escape out of a granted folder', async () => {
        const photos = await makeDir('photos');
        await makeDir('outside');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        expect(await store.resolveAllowed(join(photos, '..', 'outside', 'x.jpg'))).toBeNull();
    });

    it('refuses relative, empty, non-string and NUL-containing paths', async () => {
        const photos = await makeDir('photos');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        for (const bad of ['relative/x.jpg', '', 42, null, undefined, join(photos, 'a\0b')]) {
            expect(await store.resolveAllowed(bad)).toBeNull();
        }
    });

    it('refuses a link inside a granted folder that leads outside it', async () => {
        const photos = await makeDir('photos');
        const outside = await makeDir('outside');
        await writeFile(join(outside, 'secret.txt'), 'x');
        await symlink(outside, join(photos, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        expect(await store.resolveAllowed(join(photos, 'link', 'secret.txt'))).toBeNull();
    });

    it('allows a granted folder reached through a link (checks the target)', async () => {
        const real = await makeDir('real');
        const viaLink = join(tmp, 'via-link');
        await symlink(real, viaLink, process.platform === 'win32' ? 'junction' : 'dir');
        const store = createGrantStore({ storePath });
        await store.grant(viaLink);
        expect(await store.resolveAllowed(join(viaLink, 'a.jpg'))).not.toBeNull();
        expect(await store.resolveAllowed(join(real, 'a.jpg'))).not.toBeNull();
    });

    it.runIf(process.platform === 'win32')(
        'finds a granted folder spelled in another letter case, by its name on disk',
        async () => {
            const photos = await makeDir('Photos');
            const store = createGrantStore({ storePath });
            await store.grant(photos);
            expect(await store.resolveAllowed(join(photos.toUpperCase(), 'NEW-CHILD', 'x.jpg'))).not.toBeNull();
        }
    );

    it('persists grants atomically and reloads them in a new instance', async () => {
        const photos = await makeDir('photos');
        const a = createGrantStore({ storePath });
        await a.load();
        const res = await a.grant(photos);
        expect(res.persisted).toBe(true);
        await expect(access(storePath + '.tmp')).rejects.toThrow();
        const onDisk = JSON.parse(await readFile(storePath, 'utf-8'));
        expect(onDisk.version).toBe(GRANTS_VERSION);
        expect(onDisk.roots).toHaveLength(1);

        const b = createGrantStore({ storePath });
        expect((await b.load()).ok).toBe(true);
        expect(await b.resolveAllowed(join(photos, 'a.jpg'))).not.toBeNull();
    });

    it('de-duplicates a folder granted twice', async () => {
        const photos = await makeDir('photos');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        await store.grant(join(photos, '.'));
        expect(store.list()).toHaveLength(1);
    });

    it('fails closed on a corrupt store', async () => {
        const photos = await makeDir('photos');
        await mkdir(join(tmp, 'userData'), { recursive: true });
        await writeFile(storePath, 'not json');
        const store = createGrantStore({ storePath });
        expect((await store.load()).ok).toBe(false);
        expect(await store.resolveAllowed(join(photos, 'a.jpg'))).toBeNull();
    });

    it('fails closed on an unknown store version', async () => {
        const photos = await makeDir('photos');
        await mkdir(join(tmp, 'userData'), { recursive: true });
        await writeFile(storePath, JSON.stringify({ version: 99, roots: [{ path: photos, grantedAt: 1 }] }));
        const store = createGrantStore({ storePath });
        expect((await store.load()).ok).toBe(false);
        expect(await store.resolveAllowed(join(photos, 'a.jpg'))).toBeNull();
    });

    it('keeps an in-memory grant when the store cannot be written', async () => {
        const photos = await makeDir('photos');
        const blocker = join(tmp, 'blocker');
        await writeFile(blocker, 'a file, not a directory');
        const store = createGrantStore({ storePath: join(blocker, 'folder-grants.json') });
        const res = await store.grant(photos);
        expect(res.path).not.toBeNull();
        expect(res.persisted).toBe(false);
        expect(await store.resolveAllowed(join(photos, 'a.jpg'))).not.toBeNull();
    });

    it('saves the next grant after a save that failed', async () => {
        const [a, b] = [await makeDir('a'), await makeDir('b')];
        const fsp = require('fs/promises');
        let failures = 1;
        const fs = {
            ...fsp,
            writeFile: async (...args) => {
                if (failures-- > 0) {
                    throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' });
                }
                return fsp.writeFile(...args);
            },
        };
        const store = createGrantStore({ storePath, fs });
        expect((await store.grant(a)).persisted).toBe(false);
        expect((await store.grant(b)).persisted).toBe(true);
        const reloaded = createGrantStore({ storePath });
        await reloaded.load();
        expect(reloaded.list()).toEqual(store.list()); // the first grant is in the second save
        expect(reloaded.list()).toHaveLength(2);
    });

    // The disk is in memory, so every step but the held write settles in microtasks: after one turn of the event loop a
    // second save that nothing queued is at the disk too. On a real disk the two only sometimes met.
    it('serializes concurrent grants: one save at a time, and both persist', async () => {
        const [a, b] = [join(tmp, 'a'), join(tmp, 'b')];
        const files = new Map();
        const read = async (p) => {
            if (!files.has(p)) {
                throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
            }
            return files.get(p);
        };
        let letGo;
        const held = new Promise((resolve) => (letGo = resolve));
        const started = []; // the folders each save wrote
        const fs = {
            realpath: async (p) => p,
            readFile: read,
            mkdir: async () => {},
            writeFile: async (p, text) => {
                started.push(JSON.parse(text).roots.map((r) => r.path));
                await held;
                files.set(p, text);
            },
            rename: async (from, to) => {
                files.set(to, await read(from)); // a second rename of the one tmp file fails, as on a disk
                files.delete(from);
            },
        };
        const store = createGrantStore({ storePath, fs });
        const grants = Promise.all([store.grant(a), store.grant(b)]);
        await new Promise((resolve) => setImmediate(resolve));
        expect(store.list()).toEqual([a, b]); // control: both grants reached their save
        expect(started).toHaveLength(1);
        letGo();
        expect((await grants).map((g) => g.persisted)).toEqual([true, true]);
        expect(started).toHaveLength(2);
        const reloaded = createGrantStore({ storePath, fs });
        await reloaded.load();
        expect(reloaded.list()).toEqual([a, b]);
    });
});

describe('createTempDirRegistry', () => {
    it('tracks directories it was given and their direct children only', () => {
        const reg = createTempDirRegistry();
        const dir = join(tmpdir(), 'mv-keyframes-abc');
        reg.add(dir);
        expect(reg.has(dir)).toBe(true);
        expect(reg.isChildFile(join(dir, 'frame-001.png'))).toBe(true);
        expect(reg.isChildFile(join(dir, 'sub', 'frame-001.png'))).toBe(false);
        expect(reg.isChildFile(join(dir, '..', 'x.png'))).toBe(false);
        expect(reg.has(join(tmpdir(), 'mv-keyframes-other'))).toBe(false);
        reg.delete(dir);
        expect(reg.has(dir)).toBe(false);
        expect(reg.isChildFile(join(dir, 'frame-001.png'))).toBe(false);
    });

    it('rejects non-strings', () => {
        const reg = createTempDirRegistry();
        expect(reg.has(undefined)).toBe(false);
        expect(reg.isChildFile(42)).toBe(false);
    });
});

// Final-review fixes (G1): raw dot segments and drive-root containment. Paths are built by string
// concatenation on purpose — join() would normalize the segments away before the code sees them.
describe('dot segments and roots (final review I3, I4)', () => {
    const { isInsideDir, hasDotSegment } = require('../path-grants.js');

    it('refuses a raw . or .. segment even when it would resolve inside a granted folder', async () => {
        const photos = await makeDir('photos');
        await makeDir('photos', 'sub');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        expect(await store.resolveAllowed(photos + sep + 'sub' + sep + '..' + sep + 'a.jpg')).toBeNull();
        expect(await store.resolveAllowed(photos + sep + '.' + sep + 'a.jpg')).toBeNull();
        expect(await store.resolveAllowed(photos + sep + 'a.jpg')).not.toBeNull(); // control
    });

    it('the temp registry refuses a child path with a raw .. segment', () => {
        const reg = createTempDirRegistry();
        const dir = join(tmpdir(), 'mv-keyframes-dots');
        reg.add(dir);
        expect(reg.isChildFile(dir + sep + 'x' + sep + '..' + sep + 'f.png')).toBe(false);
        expect(reg.isChildFile(dir + sep + 'f.png')).toBe(true); // control
    });

    it('hasDotSegment finds . and .. segments with either separator, and nothing else', () => {
        expect(hasDotSegment('C:\\a\\..\\b')).toBe(true);
        expect(hasDotSegment('/a/./b')).toBe(true);
        expect(hasDotSegment('/a/b..c/.d')).toBe(false);
        expect(hasDotSegment('\\\\server\\share\\x')).toBe(false);
    });

    it.runIf(process.platform === 'win32')('treats every path on a drive-root folder as inside it', () => {
        expect(isInsideDir('E:\\_Tier-1', 'E:\\')).toBe(true);
        expect(isInsideDir('E:\\_Tier-1\\a.jpg', 'E:\\')).toBe(true);
        expect(isInsideDir('F:\\_Tier-1', 'E:\\')).toBe(false);
    });

    it.runIf(process.platform !== 'win32')('treats every path under / as inside it', () => {
        expect(isInsideDir('/_Tier-1', '/')).toBe(true);
    });

    it('isInsideDir is boundary-aware and accepts the root itself', () => {
        const root = join(tmpdir(), 'photos');
        expect(isInsideDir(join(root, 'a.jpg'), root)).toBe(true);
        expect(isInsideDir(root, root)).toBe(true);
        expect(isInsideDir(join(tmpdir(), 'photos2', 'a.jpg'), root)).toBe(false);
    });
});

// Review M-a: a media file that is a link to somewhere outside every grant was refused for every
// operation, including a move, which renames the link entry and never touches its target.
// Review M-b: a granted folder whose drive is absent canonicalized to null and read as "denied",
// so the renderer asked the user to re-confirm it ("security update") on every launch.
describe('entry authorization and grant status (review M-a, M-b)', () => {
    const nodePath = require('path');

    it('resolveEntry accepts a file link inside a granted folder whose target is outside it', async (ctx) => {
        const photos = await makeDir('photos');
        const elsewhere = await makeDir('elsewhere');
        await writeFile(join(elsewhere, 'pic.png'), 'x');
        const link = join(photos, 'pic.png');
        try {
            await symlink(join(elsewhere, 'pic.png'), link, 'file');
        } catch (err) {
            if (err.code === 'EPERM') ctx.skip(); // Windows without Developer Mode
            throw err;
        }
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        expect(await store.resolveAllowed(link)).toBeNull(); // the target is outside: unchanged
        expect(await store.resolveEntry(link)).not.toBeNull();
    });

    it('resolveEntry refuses an entry whose folder is outside every grant', async () => {
        const photos = await makeDir('photos');
        const other = await makeDir('other');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        expect(await store.resolveEntry(join(other, 'a.jpg'))).toBeNull();
    });

    it('resolveEntry refuses a root, a dot segment and a relative path', async () => {
        const photos = await makeDir('photos');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        expect(await store.resolveEntry(nodePath.parse(photos).root)).toBeNull();
        expect(await store.resolveEntry(photos + nodePath.sep + '..' + nodePath.sep + 'x.jpg')).toBeNull();
        expect(await store.resolveEntry('relative/a.jpg')).toBeNull();
    });

    it('status reports granted and denied', async () => {
        const photos = await makeDir('photos');
        const other = await makeDir('other');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        expect(await store.status(join(photos, 'liked'))).toBe('granted');
        expect(await store.status(join(other, 'liked'))).toBe('denied');
    });

    it('status reports a path under a stored root that resolves nowhere (absent drive) as unreachable', async () => {
        const root = process.platform === 'win32' ? nodePath.join('Q:', nodePath.sep, 'Liked') : '/mnt/absent/Liked';
        const absentDrive = {
            readFile: async () => JSON.stringify({ version: GRANTS_VERSION, roots: [{ path: root, grantedAt: 1 }] }),
            realpath: async () => {
                const err = new Error('no such file or directory');
                err.code = 'ENOENT';
                throw err;
            },
        };
        const store = createGrantStore({ storePath, fs: absentDrive });
        await store.load();
        expect(await store.status(root)).toBe('unreachable');
        expect(await store.status(join(root, 'sub'))).toBe('unreachable');
        expect(await store.status(root + '2')).toBe('denied'); // boundary-aware, like containment
        expect(await store.resolveAllowed(root)).toBeNull(); // unreachable authorizes nothing
    });
});

// Commit security review (2026-10-11): containment compared paths after JS toLowerCase(), but NTFS
// decides name equality with its own upcase table. U+212A KELVIN SIGN lowercases to an ASCII 'k'
// in JS, yet NTFS keeps "\u212Aeys" and "keys" as two directories (measured: separate inodes), so
// a look-alike sibling of a granted folder read as inside it. Canonical paths come from native
// realpath, which returns the on-disk casing, so containment now compares them exactly.
describe('Unicode case-fold look-alikes (commit security review)', () => {
    const { isInsideDir } = require('../path-grants.js');
    const KELVIN_KEYS = '\u212Aeys'; // looks like, and JS-lowercases to, "keys"

    it('a look-alike sibling of a granted folder is outside it, whether or not it exists', async () => {
        const keys = await makeDir('keys');
        const store = createGrantStore({ storePath });
        await store.grant(keys);
        expect(await store.resolveAllowed(join(tmp, KELVIN_KEYS, 'x.png'))).toBeNull();
        await mkdir(join(tmp, KELVIN_KEYS), { recursive: true });
        expect(await store.resolveAllowed(join(tmp, KELVIN_KEYS, 'x.png'))).toBeNull();
        expect(await store.resolveAllowed(join(keys, 'x.png'))).not.toBeNull(); // control
    });

    it('isInsideDir does not equate a look-alike with the root', () => {
        expect(isInsideDir(join(tmp, KELVIN_KEYS, 'x.png'), join(tmp, 'keys'), process.platform)).toBe(false);
    });

    it('the temp-dir registry does not accept a look-alike of a tracked directory', () => {
        const reg = createTempDirRegistry();
        const tracked = join(tmp, 'mv-keyframes-abc');
        reg.add(tracked);
        const lookAlike = join(tmp, 'mv-\u212Aeyframes-abc');
        expect(reg.has(tracked)).toBe(true); // control
        expect(reg.has(lookAlike)).toBe(false);
        expect(reg.isChildFile(join(lookAlike, 'frame-001.png'))).toBe(false);
    });
});

// Deep review fix pass (Task 10): #12 case-only renames, #6 offline mapped drives, #15 two
// instances, #4 volumes where native realpath fails, #3 sequential status lookups.
describe('grant store, deep review fix pass', () => {
    const nodePath = require('path');
    const { execFileSync } = require('child_process');

    const enoent = () => {
        const err = new Error('no such file or directory');
        err.code = 'ENOENT';
        return err;
    };

    // #12: realpath now returns the new casing, and exact containment used to revoke the grant.
    it.runIf(process.platform === 'win32')(
        'keeps a grant after the folder is renamed by case only, and persists it',
        async () => {
            const photos = await makeDir('photos');
            const store = createGrantStore({ storePath });
            await store.grant(photos);
            const Photos = join(tmp, 'Photos');
            await require('fs/promises').rename(photos, Photos);
            expect(await store.resolveAllowed(join(Photos, 'x.png'))).not.toBeNull();
            const reloaded = createGrantStore({ storePath });
            await reloaded.load();
            expect(reloaded.list()).toContain(await reloaded.canonicalize(Photos)); // the new casing, persisted
        }
    );

    it('does not move a root through a junction swapped in under its name', async () => {
        const photos = await makeDir('photos');
        const elsewhere = await makeDir('elsewhere');
        const store = createGrantStore({ storePath });
        await store.grant(photos);
        await require('fs/promises').rename(photos, join(tmp, 'photos-old'));
        await symlink(elsewhere, join(tmp, 'photos'), process.platform === 'win32' ? 'junction' : 'dir');
        expect(await store.resolveAllowed(join(tmp, 'photos', 'x.png'))).toBeNull();
        expect(await store.resolveAllowed(join(elsewhere, 'x.png'))).toBeNull();
    });

    // M08 (G1: hub row 61): canonicalize fails closed on a realpath error other than a missing entry.
    it.each(['EACCES', 'ELOOP'])('refuses an entry in a granted folder whose realpath fails with %s', async (code) => {
        const fsp = require('fs/promises');
        const photos = await makeDir('photos');
        const plain = createGrantStore({ storePath });
        await plain.grant(photos);
        const root = await plain.canonicalize(photos);
        const entry = join(root, 'locked.png');
        const fs = {
            ...fsp,
            realpath: async (p) => {
                if (p === entry) {
                    throw Object.assign(new Error(code), { code });
                }
                return fsp.realpath(p);
            },
        };
        const store = createGrantStore({ storePath, fs });
        await store.load();
        expect(await store.resolveAllowed(entry)).toBeNull();
        expect(await store.resolveAllowed(join(root, 'other.png'))).not.toBeNull(); // control
    });

    // M09 (G1: hub row 61): a root's new realpath is adopted only when it differs by ASCII case. The junction test
    // above never reaches that check: its paths resolve outside the root, so the root is not re-resolved at all.
    it('does not adopt a root whose realpath now names a different folder', async () => {
        const fsp = require('fs/promises');
        const photos = await makeDir('photos');
        const elsewhere = await makeDir('elsewhere');
        await writeFile(join(photos, 'here.png'), 'x');
        const plain = createGrantStore({ storePath });
        await plain.grant(photos);
        const root = await plain.canonicalize(photos);
        const other = await plain.canonicalize(elsewhere);
        // Inside the root by ASCII fold but not exactly: the only kind of request that re-resolves a root.
        const request = join(dirname(root), basename(root).toUpperCase(), 'x.png');
        const fs = {
            ...fsp,
            realpath: async (p) => (p === request ? request : p === root ? other : fsp.realpath(p)),
        };
        const store = createGrantStore({ storePath, fs });
        await store.load();
        expect(await store.resolveAllowed(request)).toBeNull();
        expect(store.list()).toEqual([root]);
        expect(await store.resolveAllowed(join(other, 'y.png'))).toBeNull();
        expect(await store.resolveAllowed(join(root, 'here.png'))).not.toBeNull(); // control: the grant still stands
    });

    it.runIf(process.platform === 'win32')(
        'in a case-sensitive folder, a sibling differing only by case stays outside',
        async (ctx) => {
            const cs = await makeDir('cs');
            try {
                execFileSync('fsutil.exe', ['file', 'setCaseSensitiveInfo', cs, 'enable'], { stdio: 'ignore' });
            } catch {
                ctx.skip(); // needs the per-directory case-sensitivity feature
            }
            const Photos = join(cs, 'Photos');
            await mkdir(Photos);
            await mkdir(join(cs, 'photos'));
            const store = createGrantStore({ storePath });
            await store.grant(Photos);
            expect(await store.resolveAllowed(join(cs, 'photos', 'x.png'))).toBeNull();
            expect(await store.resolveAllowed(join(Photos, 'x.png'))).not.toBeNull();
        }
    );

    // #6: native realpath maps a mapped/subst drive to its target, so the stored root no longer
    // looked like the saved path once the drive was offline.
    it.runIf(process.platform === 'win32')(
        'reports a folder on an offline mapped drive as unreachable via its picked spelling',
        async () => {
            const picked = nodePath.win32.join('Z:/', 'Liked');
            const target = nodePath.win32.join('//nas/share', 'Liked');
            let online = true;
            const files = new Map();
            const fakeFs = {
                realpath: async (p) => {
                    if (online && nodePath.win32.resolve(p).toLowerCase().startsWith('z:')) {
                        return nodePath.win32.join(target, nodePath.win32.relative(picked, p));
                    }
                    throw enoent();
                },
                readFile: async (p) => {
                    if (!files.has(p)) throw enoent();
                    return files.get(p);
                },
                writeFile: async (p, d) => files.set(p, d),
                rename: async (a, b) => {
                    files.set(b, files.get(a));
                    files.delete(a);
                },
                mkdir: async () => {},
            };
            const store = createGrantStore({ storePath, fs: fakeFs });
            await store.load();
            expect((await store.grant(picked)).path).toBe(target);
            online = false;
            expect(await store.status(picked)).toBe('unreachable');
            const reloaded = createGrantStore({ storePath, fs: fakeFs });
            await reloaded.load();
            expect(await reloaded.status(picked)).toBe('unreachable'); // the alias is persisted
        }
    );

    // #15: each instance used to overwrite the store with its own in-memory roots.
    it('a save merges with grants another instance wrote in the meantime', async () => {
        const a = await makeDir('a');
        const b = await makeDir('b');
        const first = createGrantStore({ storePath });
        const second = createGrantStore({ storePath });
        await first.load();
        await second.load();
        await first.grant(a);
        await second.grant(b);
        const reloaded = createGrantStore({ storePath });
        await reloaded.load();
        expect(await reloaded.resolveAllowed(join(a, 'x.png'))).not.toBeNull();
        expect(await reloaded.resolveAllowed(join(b, 'x.png'))).not.toBeNull();
    });

    // #4: native realpath (GetFinalPathNameByHandleW) throws EISDIR / UNKNOWN on some RAM-disk and
    // WinFsp volumes; Node's JS realpath walks lstat/readlink and still resolves links.
    it.each(['EISDIR', 'UNKNOWN'])('falls back to the JS realpath when native realpath fails with %s', async (code) => {
        const photos = await makeDir('photos');
        const native = {
            ...require('fs').promises,
            realpath: async () => {
                const err = new Error(code);
                err.code = code;
                throw err;
            },
        };
        const store = createGrantStore({ storePath, fs: native });
        expect((await store.grant(photos)).path).not.toBeNull();
        expect(await store.resolveAllowed(join(photos, 'x.png'))).not.toBeNull();
    });

    // #3: get-grant-status ran native realpath for every saved folder at once; on an offline SMB
    // share each holds a libuv thread for ~21 s, stalling every other file IPC.
    it('statusMany checks one path at a time', async () => {
        let active = 0;
        let peak = 0;
        const slow = {
            ...require('fs').promises,
            realpath: async (p) => {
                active++;
                peak = Math.max(peak, active);
                await new Promise((r) => setTimeout(r, 20));
                active--;
                return require('fs').promises.realpath(p);
            },
        };
        const store = createGrantStore({ storePath, fs: slow });
        const dirs = [await makeDir('p1'), await makeDir('p2'), await makeDir('p3')];
        expect(await store.statusMany(dirs)).toEqual(['denied', 'denied', 'denied']);
        expect(peak).toBe(1);
    });
});

describe('createMediaReadRule (G1 I1, spec § 4.3)', () => {
    let media;
    let elsewhere;
    let grants;
    let resolveMediaRead;

    beforeEach(async () => {
        media = await makeDir('media');
        elsewhere = await makeDir('elsewhere');
        await writeFile(join(media, 'a.png'), 'x');
        await writeFile(join(media, 'B.PNG'), 'x');
        await writeFile(join(media, 'notes.txt'), 'x');
        await writeFile(join(elsewhere, 'real.png'), 'x');
        await writeFile(join(elsewhere, 'id_rsa'), 'x');
        grants = createGrantStore({ storePath });
        await grants.load();
        await grants.grant(media);
        resolveMediaRead = createMediaReadRule({ grants, isMediaFile });
    });

    const plant = async (ctx, target, link) => {
        try {
            await symlink(target, link, 'file');
        } catch (err) {
            if (err.code === 'EPERM') ctx.skip(); // Windows without Developer Mode
            throw err;
        }
    };

    it('returns the canonical target of a media file inside a grant, upper-case extension included', async () => {
        expect(await resolveMediaRead(join(media, 'a.png'))).toBe(await grants.canonicalize(join(media, 'a.png')));
        expect(await resolveMediaRead(join(media, 'B.PNG'))).not.toBeNull();
    });

    it('refuses media outside every grant, a non-media file inside one, and a non-clean path', async () => {
        expect(await resolveMediaRead(join(elsewhere, 'real.png'))).toBeNull();
        expect(await resolveMediaRead(join(media, 'notes.txt'))).toBeNull();
        expect(await resolveMediaRead('relative.png')).toBeNull();
        // A raw dot segment that WOULD resolve inside the grant (join() would normalize it away):
        // refused for its shape, before any lookup (final review I3).
        expect(await resolveMediaRead(`${media}${sep}sub${sep}..${sep}a.png`)).toBeNull();
    });

    it('follows a path through a junction into a granted folder', async () => {
        const via = join(tmp, 'via');
        await symlink(media, via, process.platform === 'win32' ? 'junction' : 'dir');
        expect(await resolveMediaRead(join(via, 'a.png'))).toBe(await grants.canonicalize(join(media, 'a.png')));
    });

    it('follows a link from a granted folder to media elsewhere, and returns the target', async (ctx) => {
        await plant(ctx, join(elsewhere, 'real.png'), join(media, 'linked.png'));
        expect(await resolveMediaRead(join(media, 'linked.png'))).toBe(
            await grants.canonicalize(join(elsewhere, 'real.png'))
        );
    });

    it('refuses a link from a granted folder to a non-media file elsewhere', async (ctx) => {
        await plant(ctx, join(elsewhere, 'id_rsa'), join(media, 'key.png'));
        expect(await resolveMediaRead(join(media, 'key.png'))).toBeNull();
    });

    it('refuses a media-named link to a non-media file inside the same grant (D12)', async (ctx) => {
        await plant(ctx, join(media, 'notes.txt'), join(media, 'notes-link.png'));
        expect(await resolveMediaRead(join(media, 'notes-link.png'))).toBeNull();
    });

    it('refuses everything when no isMediaFile is supplied', async () => {
        const strict = createMediaReadRule({ grants, isMediaFile: null });
        expect(await strict(join(media, 'a.png'))).toBeNull();
    });
});

// A link whose target is missing looked like a missing name, so canonicalize answered `<grant>/<name>` for it, which
// passes containment; a target that appeared before the read was then followed out of the grant.
describe('a link whose target is missing', () => {
    const DIR_LINK = process.platform === 'win32' ? 'junction' : 'dir'; // junctions work without admin
    const fsp = require('fs/promises');
    let photos;
    let outside;
    let store;

    // A link in `photos` to a folder outside every grant, whose target is then removed.
    const plantDangling = async (name) => {
        const target = join(outside, `target-of-${name}`);
        await mkdir(target);
        await symlink(target, join(photos, name), DIR_LINK);
        await rm(target, { recursive: true });
        return { link: join(photos, name), target };
    };

    beforeEach(async () => {
        photos = await makeDir('photos');
        outside = await makeDir('outside');
        store = createGrantStore({ storePath });
        await store.grant(photos);
    });

    it('is refused, and so is every name under it', async () => {
        const { link } = await plantDangling('link');
        for (const p of [link, join(link, 'a.jpg'), join(link, 'new', 'deeper', 'a.jpg')]) {
            expect(await store.canonicalize(p)).toBeNull();
            expect(await store.resolveAllowed(p)).toBeNull();
        }
    });

    it('is refused when it leads to another link whose target is missing', async () => {
        const { link } = await plantDangling('second');
        await symlink(link, join(photos, 'first'), DIR_LINK);
        expect(await store.resolveAllowed(join(photos, 'first'))).toBeNull();
        expect(await store.resolveAllowed(join(photos, 'first', 'a.jpg'))).toBeNull();
    });

    it('is refused as a media read under a media file name', async () => {
        const { link } = await plantDangling('pic.png');
        const resolveMediaRead = createMediaReadRule({ grants: store, isMediaFile });
        expect(await resolveMediaRead(link)).toBeNull();
        expect(await resolveMediaRead(join(link, 'a.png'))).toBeNull();
    });

    it('stays a movable entry of its granted folder, since a move renames the link itself', async () => {
        const { link } = await plantDangling('pic.png');
        expect(await store.resolveEntry(link)).toBe(join(await store.canonicalize(photos), 'pic.png'));
    });

    it('does not cost a missing file or folder beside it its place: those are still allowed', async () => {
        await plantDangling('link');
        const root = await store.canonicalize(photos);
        for (const parts of [['new.jpg'], ['Liked'], ['new', 'deeper', 'a.jpg']]) {
            expect(await store.resolveAllowed(join(photos, ...parts))).toBe(join(root, ...parts));
        }
    });

    it('a folder picked through a link reads unreachable while its target is gone, and granted once it is back', async () => {
        const { link, target } = await plantDangling('liked');
        await mkdir(target);
        await store.grant(link);
        expect(await store.status(link)).toBe('granted');
        await rm(target, { recursive: true });
        expect(await store.status(link)).toBe('unreachable');
        await mkdir(target);
        expect(await store.status(link)).toBe('granted');
        expect(await store.resolveAllowed(join(link, 'a.jpg'))).not.toBeNull();
    });

    // A junction can name its target by volume ID (`mklink /J` needs no admin rights for it). Node's lstat follows such a
    // junction and answers ENOENT for it, as for a missing name; only readlink shows that something is there.
    describe.runIf(process.platform === 'win32')('written by volume ID', () => {
        const { execFileSync } = require('child_process');
        const { parse } = require('path');

        // The recursive rm above misses these links, as lstat does, so each is removed by name (its target is not).
        let planted;
        beforeEach(() => {
            planted = [];
        });
        afterEach(async () => {
            for (const link of planted) {
                await fsp.rmdir(link);
            }
        });

        // `link` as a junction to `target`, or a skip where this disk has no volume ID to name.
        const plantByVolume = async (ctx, target, link) => {
            let volume;
            try {
                volume = execFileSync('mountvol.exe', [parse(target).root, '/L'], { encoding: 'utf8' }).trim();
            } catch {
                ctx.skip(); // a subst or network drive
            }
            await symlink(volume + target.slice(parse(target).root.length), link, 'junction');
            planted.push(link);
        };

        it('is refused with every name under it, and stays refused once its target appears', async (ctx) => {
            const album = join(photos, 'album');
            const target = join(outside, 'album');
            await plantByVolume(ctx, target, album);
            await expect(fsp.lstat(album)).rejects.toMatchObject({ code: 'ENOENT' }); // the kind meant here
            await expect(fsp.readlink(album)).rejects.toMatchObject({ code: 'EINVAL' });
            const resolveMediaRead = createMediaReadRule({ grants: store, isMediaFile });
            const refused = async () => {
                for (const p of [album, join(album, 'a.png'), join(album, 'new', 'a.png')]) {
                    expect(await store.resolveAllowed(p)).toBeNull();
                    expect(await resolveMediaRead(p)).toBeNull();
                }
            };
            await refused();
            expect(await store.canonicalize(join(album, 'a.png'))).toBeNull();
            await mkdir(target);
            await writeFile(join(target, 'a.png'), 'x');
            await refused();
        });

        it('reads unreachable while the target of a picked one is gone, and granted once it is back', async (ctx) => {
            const link = join(tmp, 'by-volume');
            const target = join(outside, 'liked');
            await mkdir(target);
            await plantByVolume(ctx, target, link);
            await store.grant(link);
            expect(await store.status(link)).toBe('granted');
            await rm(target, { recursive: true });
            expect(await store.status(link)).toBe('unreachable');
            await mkdir(target);
            expect(await store.status(link)).toBe('granted');
        });

        it('is refused when its target appears during the check', async (ctx) => {
            const album = join(await store.canonicalize(photos), 'album');
            const target = join(outside, 'album');
            await plantByVolume(ctx, target, album);
            const racing = await appearing(album, () => mkdir(target));
            expect(await racing.resolveAllowed(join(album, 'a.png'))).toBeNull();
            await expect(access(target)).resolves.toBeUndefined(); // control: it did appear
        });
    });

    // A store whose realpath first misses `name`, which `appear` then creates: a file or folder made during the check.
    const appearing = async (name, appear) => {
        let missed = false;
        const fs = {
            ...fsp,
            realpath: async (p) => {
                if (p === name && !missed) {
                    missed = true;
                    await expect(fsp.realpath(p)).rejects.toMatchObject({ code: 'ENOENT' });
                    await appear();
                    throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
                }
                return fsp.realpath(p);
            },
        };
        const racing = createGrantStore({ storePath, fs });
        await racing.load();
        return racing;
    };

    it('does not cost a file or folder created during the check its place', async () => {
        const root = await store.canonicalize(photos);
        const file = join(root, 'new.png');
        expect(await (await appearing(file, () => writeFile(file, 'x'))).resolveAllowed(file)).toBe(file);
        const folder = join(root, 'Liked');
        const inside = join(folder, 'a.png');
        expect(await (await appearing(folder, () => mkdir(folder))).resolveAllowed(inside)).toBe(inside);
    });

    it('a missing name that readlink cannot check is refused', async () => {
        const root = await store.canonicalize(photos);
        const locked = join(root, 'locked.png');
        const fs = {
            ...fsp,
            readlink: async (p) => {
                if (p === locked) {
                    throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
                }
                return fsp.readlink(p);
            },
        };
        const strict = createGrantStore({ storePath, fs });
        await strict.load();
        expect(await strict.resolveAllowed(locked)).toBeNull();
        expect(await strict.resolveAllowed(join(root, 'other.png'))).not.toBeNull(); // control
    });

    // An offline network share holds each call for its timeout (~21 s), so an absent drive must cost no call more.
    it('an absent drive is not asked about links: the same realpath calls as before, and no other', async () => {
        const root = process.platform === 'win32' ? 'Q:\\Liked' : '/mnt/absent/Liked';
        const missing = async (p) => {
            calls.push(p);
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        };
        const calls = [];
        const fs = {
            readFile: async () => JSON.stringify({ version: GRANTS_VERSION, roots: [{ path: root, grantedAt: 1 }] }),
            realpath: missing,
            lstat: async (p) => missing(`lstat ${p}`),
            readlink: async (p) => missing(`readlink ${p}`),
        };
        const absent = createGrantStore({ storePath, fs });
        await absent.load();
        expect(await absent.status(join(root, 'sub'))).toBe('unreachable');
        const walk = [];
        for (let p = join(root, 'sub'); walk.at(-1) !== p; p = dirname(p)) {
            walk.push(p);
        }
        expect(calls).toEqual(walk);
    });
});

// Resolving `\\server\share\…` contacts that server, which can hand it the user's NTLM hash, so a server no granted folder
// names is refused unasked (M5). Everything else keeps its realpath. The fake disk answers as Windows does (measured over
// loopback): a UNC path resolves to the server it names.
describe.runIf(process.platform === 'win32')('a path on a server no granted folder names (M5)', () => {
    const enoent = async () => {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    };
    const LEADS_TO = {
        'C:\\': 'C:\\',
        'C:\\junction\\': 'D:\\real\\',
        'S:\\': 'C:\\data\\', // a subst drive
        'Z:\\': '\\\\nas\\share\\', // a mapped drive
        '\\\\nas\\share\\': '\\\\nas\\share\\',
        '\\\\nas\\other\\': '\\\\nas\\other\\',
        '\\\\front\\link\\': '\\\\nas\\share\\', // a server that answers with another one's name
        '\\\\kelvin\\share\\': '\\\\kelvin\\share\\',
        '\\\\pc\\share\\': '\\\\PC\\share\\', // Windows answered so for this computer's own name
        '\\\\?\\C:\\': 'C:\\',
        '\\\\?\\UNC\\nas\\share\\': '\\\\nas\\share\\',
    };
    const sources = Object.keys(LEADS_TO).sort((a, b) => b.length - a.length);
    let asked; // every path realpath was given
    let fs;
    let store;

    beforeEach(async () => {
        asked = [];
        const files = new Map();
        fs = {
            realpath: async (p) => {
                asked.push(p);
                const from = sources.find((s) => p.toUpperCase().startsWith(s.toUpperCase()));
                return from ? LEADS_TO[from] + p.slice(from.length) : enoent();
            },
            readlink: enoent,
            readFile: async (p) => (files.has(p) ? files.get(p) : enoent()),
            writeFile: async (p, text) => files.set(p, text),
            rename: async (a, b) => files.set(b, files.get(a)),
            mkdir: async () => {},
        };
        store = createGrantStore({ storePath, fs });
    });

    const pick = async (...folders) => {
        for (const f of folders) {
            expect((await store.grant(f)).persisted).toBe(true);
        }
        asked.length = 0;
    };

    it.each([
        ['a UNC path', '\\\\evil\\share\\x.jpg'],
        ['forward slashes', '//evil/share/x.jpg'],
        ['mixed slashes', '/\\evil/share\\x.jpg'],
        ['a verbatim UNC path', '\\\\?\\UNC\\evil\\share\\x.jpg'],
        ['a verbatim UNC path in lower case', '\\\\?\\unc\\evil\\share\\x.jpg'],
        ['a device UNC path', '\\\\.\\UNC\\evil\\share\\x.jpg'],
        ['a verbatim path to the redirector', '\\\\?\\GLOBALROOT\\Device\\Mup\\evil\\share\\x.jpg'],
        ['a server whose name extends a granted one', '\\\\nas2\\share\\Photos\\x.jpg'],
        ['a server whose name starts a granted one', '\\\\na\\share\\Photos\\x.jpg'],
        ['a Unicode look-alike of a granted server', '\\\\\u212Aelvin\\share\\Photos\\x.jpg'],
    ])('refuses %s without asking the disk', async (_label, p) => {
        await pick('C:\\Photos', 'Z:\\Photos', '\\\\nas\\share\\Photos', '\\\\kelvin\\share\\Photos');
        const resolveMediaRead = createMediaReadRule({ grants: store, isMediaFile });
        expect(await store.resolveAllowed(p)).toBeNull();
        expect(await store.resolveEntry(p)).toBeNull();
        expect(await resolveMediaRead(p)).toBeNull();
        expect(await store.status(p)).toBe('denied');
        expect(asked).toEqual([]);
    });

    it('refuses every server while nothing is granted', async () => {
        expect(await store.status('\\\\nas\\share\\Photos')).toBe('denied');
        expect(asked).toEqual([]);
    });

    it.each([
        ['a network folder', '\\\\nas\\share\\Photos', '\\\\nas\\share\\Photos\\a.jpg'],
        ['a network folder, another letter case', '\\\\nas\\share\\Photos', '\\\\NAS\\Share\\Photos\\a.jpg'],
        ['a network folder picked in capitals', '\\\\NAS\\SHARE\\Photos', '\\\\nas\\share\\Photos\\a.jpg'],
        ['a network folder stored in capitals', '\\\\PC\\share\\Photos', '\\\\pc\\share\\Photos\\a.jpg'],
        ['a network folder, forward slashes', '\\\\nas\\share\\Photos', '//nas/share/Photos/a.jpg'],
        ['a network folder, verbatim', '\\\\nas\\share\\Photos', '\\\\?\\UNC\\nas\\share\\Photos\\a.jpg'],
        ['a network folder, verbatim in lower case', '\\\\nas\\share\\Photos', '\\\\?\\unc\\nas\\share\\Photos\\a.jpg'],
        ['a whole share', '\\\\nas\\share', '\\\\nas\\share\\Photos\\a.jpg'],
        ['a mapped drive', 'Z:\\Photos', 'Z:\\Photos\\a.jpg'],
        ['a mapped drive, by its network name', 'Z:\\Photos', '\\\\nas\\share\\Photos\\a.jpg'],
        ['a network folder, by its mapped drive', '\\\\nas\\share\\Photos', 'z:\\Photos\\a.jpg'],
        ['a server that answers with another name', '\\\\front\\link\\Photos', '\\\\front\\link\\Photos\\a.jpg'],
        ['a subst drive', 'S:\\Photos', 'S:\\Photos\\a.jpg'],
        ['a subst drive, by its target', 'S:\\Photos', 'C:\\data\\Photos\\a.jpg'],
        ['a junction', 'C:\\junction\\Photos', 'C:\\junction\\Photos\\a.jpg'],
        ['a local folder, another drive-letter case', 'C:\\Photos', 'c:\\Photos\\a.jpg'],
        ['a local folder, verbatim', 'C:\\Photos', '\\\\?\\C:\\Photos\\a.jpg'],
    ])('keeps %s working, after a restart too', async (_label, picked, used) => {
        await pick(picked);
        const reloaded = createGrantStore({ storePath, fs });
        await reloaded.load();
        for (const s of [store, reloaded]) {
            expect(await s.resolveAllowed(used)).not.toBeNull();
            expect(await s.resolveEntry(used)).not.toBeNull();
            expect(await s.status(used)).toBe('granted');
        }
    });

    it('knows the server of every granted folder, not only the first', async () => {
        await pick('\\\\nas\\share\\Photos', '\\\\kelvin\\share\\Photos', '\\\\PC\\share\\Photos');
        for (const server of ['nas', 'kelvin', 'pc']) {
            expect(await store.status(`\\\\${server}\\share\\Photos\\a.jpg`)).toBe('granted');
        }
    });

    it('a server refused before is allowed once a folder on it is picked', async () => {
        const used = '\\\\nas\\share\\Photos\\a.jpg';
        expect(await store.resolveAllowed(used)).toBeNull();
        expect(await store.status(used)).toBe('denied');
        await pick('\\\\nas\\share\\Photos');
        expect(await store.resolveAllowed(used)).not.toBeNull();
        expect(await store.status(used)).toBe('granted');
    });

    it('reads a store entry saved before picked spellings were kept', async () => {
        const roots = [{ path: '\\\\nas\\share\\Photos', grantedAt: 1 }]; // no alias
        await fs.writeFile(storePath, JSON.stringify({ version: GRANTS_VERSION, roots }));
        expect(await store.load()).toEqual({ ok: true, count: 1 });
        expect(await store.status('\\\\nas\\share\\Photos\\a.jpg')).toBe('granted');
        asked.length = 0;
        expect(await store.status('\\\\evil\\share\\x.jpg')).toBe('denied');
        expect(asked).toEqual([]);
    });

    it('keeps the older spelling of a folder picked again through its mapped drive', async () => {
        await pick('\\\\nas\\share\\Photos', 'Z:\\Photos');
        expect(store.list()).toHaveLength(1); // one folder, remembered under the newest spelling only
        expect(await store.status('\\\\nas\\share\\Photos')).toBe('granted');
        expect(await store.status('Z:\\Photos')).toBe('granted');
    });

    it('a granted server that is offline still reads unreachable, and its other folders are still denied', async () => {
        await pick('\\\\nas\\share\\Photos');
        expect(await store.status('\\\\nas\\other\\Photos')).toBe('denied');
        fs.realpath = enoent;
        expect(await store.status('\\\\nas\\share\\Photos')).toBe('unreachable');
        expect(await store.status('\\\\nas\\other\\Photos')).toBe('denied');
    });
});
