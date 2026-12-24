// Main's folder-file writer (G2 PR 2, B2): .hash_cache.json, .sort_cache.json and .bulk_rated.json. A truncating
// writeFile left a torn file when the app quit mid-save, and .bulk_rated.json holds ratings that exist nowhere else.
// Each write goes to a tmp with a fresh name, is fsynced, then renamed over the target; writes to one target run one
// at a time, in call order. When another program holds the target open, the target is written in place instead, and
// the tmp stays until that write is complete, so a torn target still has a whole copy (readRecoveryCopy). An orphaned
// tmp is swept after a later session's first successful write to that target, once it is TMP_SWEEP_MIN_AGE_MS old.
const crypto = require('crypto');
const path = require('path');

// Old enough that no live write still owns it: a write holds its tmp for seconds, not minutes.
const TMP_SWEEP_MIN_AGE_MS = 600_000;

// A rename that still fails with one of these after its retries meets a target another program holds open: Windows
// refuses to replace an open file, even one shared for delete (PR #87 review #2, measured). The write then goes in
// place, as every write did before this writer.
const HELD_OPEN_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

function tmpPathFor(targetPath, id) {
    return path.join(path.dirname(targetPath), `${path.basename(targetPath)}.${id}.tmp`);
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The names tmpPathFor gives `targetPath`'s tmps, and nothing else in its folder.
const tmpPattern = (targetPath) => new RegExp(`^${escapeRegExp(path.basename(targetPath))}\\.[0-9a-f]{12}\\.tmp$`);

// targetPath's tmps that are plain files, newest first.
async function listTmps(fs, targetPath) {
    const dir = path.dirname(targetPath);
    const pattern = tmpPattern(targetPath);
    let names;
    try {
        names = await fs.readdir(dir);
    } catch (_err) {
        return [];
    }
    const tmps = [];
    for (const name of names.filter((n) => pattern.test(n))) {
        const p = path.join(dir, name);
        try {
            const st = await fs.lstat(p);
            if (st.isFile()) {
                tmps.push({ path: p, mtimeMs: st.mtimeMs });
            }
        } catch (_err) {
            // gone meanwhile
        }
    }
    return tmps.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

class TooLargeError extends Error {}

/**
 * A file's text, read through one handle and one buffer, and never past maxBytes + 1 bytes: a file that grows after its
 * size check, or a drive that answers with a few bytes at a time, costs main no more memory than the cap. Throws
 * TooLargeError over the cap; a caller must not take that for a missing or torn file.
 * @param {typeof import('fs').promises} fs
 * @param {string} filePath
 * @param {number} maxBytes
 */
async function readBounded(fs, filePath, maxBytes) {
    const fh = await fs.open(filePath, 'r');
    try {
        const st = await fh.stat();
        if (!st.isFile()) {
            throw new Error('not a file');
        }
        if (st.size > maxBytes) {
            throw new TooLargeError('too large');
        }
        let buf = Buffer.alloc(st.size + 1); // the extra byte finds the end, or that the file grew
        let total = 0;
        for (;;) {
            const { bytesRead } = await fh.read(buf, total, buf.length - total, total);
            if (bytesRead === 0) {
                return buf.toString('utf8', 0, total);
            }
            total += bytesRead;
            if (total > maxBytes) {
                throw new TooLargeError('too large'); // it grew since the check
            }
            if (total === buf.length) {
                buf = Buffer.concat([buf], Math.min(2 * total, maxBytes + 1));
            }
        }
    } finally {
        await fh.close();
    }
}

/**
 * The last whole copy of a target that does not parse (the user's ruling on PR #87 review #2, 2026-10-24): an in-place
 * write of a held-open target that a crash cut short leaves it torn, with the writer's fsynced tmp still beside it.
 * Returns the first tmp, newest first, that `parse` accepts, or null. Each is checked with `assertPath` before it is
 * read; a torn, refused or vanished one, or one that holds only null, is skipped.
 *
 * The two limits are for a caller that takes null for "could not read", never for "nothing to lose": with them, null
 * can also mean that a whole copy was not read. `maxCopies` tries only the newest ones. A copy over `maxBytes` ends the
 * search: an older one would bring back older data, and the save after it sweeps the newer copy away.
 * @param {string} targetPath
 * @param {{ fs: typeof import('fs').promises, assertPath: (p: string) => Promise<void>, parse: (text: string) => any,
 *     maxBytes?: number, maxCopies?: number }} deps
 */
async function readRecoveryCopy(targetPath, { fs, assertPath, parse, maxBytes, maxCopies }) {
    for (const tmp of (await listTmps(fs, targetPath)).slice(0, maxCopies)) {
        try {
            await assertPath(tmp.path);
            const text =
                maxBytes === undefined
                    ? await fs.readFile(tmp.path, 'utf8')
                    : await readBounded(fs, tmp.path, maxBytes);
            const value = parse(text);
            if (value !== null) {
                return value;
            }
        } catch (err) {
            if (maxBytes !== undefined && err instanceof TooLargeError) {
                return null;
            }
            // the next one
        }
    }
    return null;
}

// Runs `write`, then closes `fh`. A failed write's own error is the one reported, whatever the close does; after a good
// write, a failed close is a failed write, since the data may not have reached the disk.
async function writeThenClose(fh, write) {
    try {
        await write();
    } catch (err) {
        await fh.close().catch(() => {});
        throw err;
    }
    await fh.close();
}

/**
 * @param {object} deps
 * @param {typeof import('fs').promises} deps.fs
 * @param {(p: string) => Promise<void>} deps.assertPath main's assertFixedPath (throws for a link or an ungranted
 *     path), or refuseLink (a link only) for a file outside the grants, such as the module registry's modules.json
 * @param {(fn: () => Promise<any>) => Promise<any>} deps.withRetries feature-cache-ledger's withReadRetries (injected,
 *     so the rename shares write-close's lock-retry loop rather than a third copy of it)
 */
function createAtomicWriter({
    fs,
    assertPath,
    withRetries,
    makeId = () => crypto.randomBytes(6).toString('hex'),
    now = Date.now,
}) {
    const chains = new Map(); // target → the tail of its write queue (never rejects)
    const swept = new Set(); // targets whose directory this writer has swept

    async function sweepOrphans(targetPath) {
        const cutoff = now() - TMP_SWEEP_MIN_AGE_MS;
        for (const tmp of await listTmps(fs, targetPath)) {
            if (tmp.mtimeMs < cutoff) {
                // best effort: an orphan left now is swept by a later session
                await fs.unlink(tmp.path).catch(() => {});
            }
        }
    }

    async function writeOnce(targetPath, data) {
        const tmp = tmpPathFor(targetPath, makeId());
        await assertPath(tmp);
        await assertPath(targetPath);
        let tmpIsTheWholeCopy = false;
        // 'wx': an entry already at this name (planted, or another writer's) is refused, and never unlinked below.
        const fh = await fs.open(tmp, 'wx');
        try {
            await writeThenClose(fh, async () => {
                await fh.writeFile(data, 'utf8');
                // Best effort: some volumes refuse a flush (libuv reports ERROR_INVALID_FUNCTION as EISDIR), and the
                // writes before this writer had none. The data is written either way; the flush adds power-loss safety.
                await fh.sync().catch(() => {});
            });
            try {
                await withRetries(() => fs.rename(tmp, targetPath));
            } catch (err) {
                if (!HELD_OPEN_CODES.has(err && err.code)) {
                    throw err;
                }
                // Checked again: the target is opened, not replaced, so a link planted since the first check would be
                // followed out of the folder.
                await assertPath(targetPath);
                // 'w' truncates as it opens, so from a successful open until the write completes the target is torn and
                // the tmp is the whole copy readRecoveryCopy reads. An open that fails (a read-only file, a reader that
                // refuses write sharing) leaves the target as it was, and the tmp goes as on any failure (round 2 #1).
                const out = await fs.open(targetPath, 'w');
                tmpIsTheWholeCopy = true;
                await writeThenClose(out, async () => {
                    await out.writeFile(data, 'utf8');
                    // Flushed before the tmp, the only flushed copy, is removed (round 2 #4). Best effort, as above.
                    await out.sync().catch(() => {});
                });
                await fs.unlink(tmp).catch(() => {});
            }
        } catch (err) {
            if (!tmpIsTheWholeCopy) {
                await fs.unlink(tmp).catch(() => {});
            }
            throw err;
        }
        // After a successful write, never before one: a sweep first could remove the only whole copy of a torn target.
        if (!swept.has(targetPath)) {
            swept.add(targetPath);
            await sweepOrphans(targetPath);
        }
    }

    function writeFileAtomic(targetPath, data) {
        const prev = chains.get(targetPath) || Promise.resolve();
        const run = prev.then(() => writeOnce(targetPath, data));
        const tail = run.catch(() => {}); // a failed write does not stop the next one
        chains.set(targetPath, tail);
        tail.then(() => {
            if (chains.get(targetPath) === tail) {
                chains.delete(targetPath);
            }
        });
        return run;
    }

    return { writeFileAtomic };
}

module.exports = { createAtomicWriter, readBounded, readRecoveryCopy, tmpPathFor, TMP_SWEEP_MIN_AGE_MS };
