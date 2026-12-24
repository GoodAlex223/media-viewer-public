// ipc-guard.js
// Registration wrapper for every privileged ipcMain channel (G1). A `handle` call reaches its
// handler only after two checks: the sender is the app's own top-level index.html, and every
// argument passes the kind its channel declared (`any` checks nothing; it marks an argument the
// handler validates itself or treats as opaque data). An `on` channel may replace the URL check
// with its own sender test (app-close-allow checks the sender's identity). A refused call returns
// that channel's own failure value (the renderer's existing error branches already handle it) and
// is logged; it never throws. Pure CommonJS with no Electron import, so Vitest can load it.

const path = require('path');
const { isCleanAbsolute, asciiFold, createMediaReadRule } = require('./path-grants');
const { APP_SCHEME } = require('./app-protocol');

const DEFAULT_REJECT = Object.freeze({ success: false, error: 'Not permitted' });

// A kind's answer that passes the argument with `value` in place of what the page sent: a content read's handler gets
// the file the rule approved. Any other truthy answer passes the argument as the page wrote it.
class Resolved {
    constructor(value) {
        this.value = value;
    }
}

// How long one call may hold its order key before the next call with that key starts (see handle's orderKey).
const ORDER_TURN_MS = 30000;

// The page a sender frame shows: scheme, host and path of its URL, without query or fragment
// (G1 I1). The app page is served from its own scheme, where a URL has one spelling, so it is
// compared as text. A file: URL has no host and identifies nothing.
function pageId(raw) {
    let u;
    try {
        u = new URL(raw);
    } catch (_err) {
        return null;
    }
    return u.host ? `${u.protocol}//${u.host}${u.pathname}` : null;
}

function isPlainBasename(v, platform = process.platform) {
    if (typeof v !== 'string' || v.length === 0 || v.length > 255) {
        return false;
    }
    if (v === '.' || v === '..' || /[\\/\0]/.test(v)) {
        return false;
    }
    return !(platform === 'win32' && v.includes(':'));
}

function describe(v) {
    if (typeof v === 'string') {
        return JSON.stringify(v.length > 200 ? v.slice(0, 200) + '…' : v);
    }
    return Array.isArray(v) ? `array(${v.length})` : typeof v;
}

function createIpcGuard({ ipcMain, grants, tempDirs, expectedUrl, logger, isMediaFile, platform = process.platform }) {
    const expected = pageId(expectedUrl);
    if (!expected || !expected.startsWith(`${APP_SCHEME}://`)) {
        throw new Error('ipc-guard: expectedUrl must be an app: URL');
    }

    const isTrustedSender = (event) => {
        const frame = event?.senderFrame;
        if (!frame || frame.parent) {
            return false;
        }
        return pageId(frame.url) === expected;
    };

    const isString = (v) => typeof v === 'string';
    // Content reads (JXL decode, video probe, keyframes, CLIP) go through the one media-read rule
    // the app scheme's media door also uses (path-grants.js). Without isMediaFile it refuses all.
    // The handler gets the file the rule resolved, as the media door does: opening the page's own
    // string would follow a link pointed elsewhere after the check. A plain file swapped for a link
    // in that moment is still followed (the accepted check-then-read race, I1 spec § 11).
    const resolveMediaRead = createMediaReadRule({ grants, isMediaFile });
    const mediaRead = async (v) => {
        const target = isString(v) ? await resolveMediaRead(v) : null;
        return target !== null && new Resolved(target);
    };
    const isMediaName = (v) => typeof isMediaFile === 'function' && isMediaFile(path.extname(v).toLowerCase());
    const grantedEntry = async (v) => isString(v) && (await grants.resolveEntry(v)) !== null;
    const kinds = {
        any: () => true,
        string: isString,
        grantedPath: async (v) => isString(v) && (await grants.resolveAllowed(v)) !== null,
        basename: (v) => isPlainBasename(v, platform),
        trackedTempDir: (v) => isString(v) && tempDirs.has(v),
        // An operation on a directory entry (rename, existence): authorized by the folder that
        // HOLDS it, which must be granted; the entry itself may be a link that points anywhere
        // (review M-a). Only that: following the entry (deep review #9) also accepted a link
        // outside every grant that points into one, and a granted root itself.
        grantedEntry,
        // move-file's source and new name (deep review #8): a media file under a media file name.
        // A move could otherwise rename a cache file of chosen text to any name under a grant.
        mediaEntry: async (v) => isString(v) && isMediaName(v) && (await grantedEntry(v)),
        mediaBasename: (v) => isPlainBasename(v, platform) && isMediaName(v),
        // A read of a media file's content: see mediaRead above.
        grantedMediaRead: mediaRead,
        grantedOrTempMediaRead: async (v) => isString(v) && (tempDirs.isChildFile(v) || (await mediaRead(v))),
        binary: (v) => v instanceof ArrayBuffer || ArrayBuffer.isView(v),
    };
    const int = (min, max) => (v) => Number.isSafeInteger(v) && v >= min && v <= max;
    const optional = (kind) => (v, args) => v === undefined || v === null || kind(v, args);
    const oneOf =
        (...values) =>
        (v) =>
            values.includes(v);
    const arrayOf = (kind, maxLength) => async (v, args) => {
        if (!Array.isArray(v) || v.length > maxLength) {
            return false;
        }
        let resolved = null;
        for (const [i, item] of v.entries()) {
            const verdict = await kind(item, args);
            if (!verdict) {
                return false;
            }
            if (verdict instanceof Resolved) {
                resolved ??= [...v];
                resolved[i] = verdict.value;
            }
        }
        return resolved === null || new Resolved(resolved);
    };
    const shape = (spec) => async (v, args) => {
        if (v === null || typeof v !== 'object' || Array.isArray(v)) {
            return false;
        }
        let resolved = null;
        for (const [key, kind] of Object.entries(spec)) {
            const verdict = await kind(v[key], args);
            if (!verdict) {
                return false;
            }
            if (verdict instanceof Resolved) {
                resolved = { ...(resolved ?? v), [key]: verdict.value };
            }
        }
        return resolved === null || new Resolved(resolved);
    };

    // `reason` says why the call is refused, or is null, and then `passed` holds the handler's arguments.
    async function check(event, argKinds, args) {
        if (!isTrustedSender(event)) {
            return { reason: 'untrusted sender' };
        }
        if (args.length > argKinds.length) {
            return { reason: `expected at most ${argKinds.length} argument(s), got ${args.length}` };
        }
        const passed = [...args];
        for (let i = 0; i < argKinds.length; i++) {
            const verdict = await argKinds[i](args[i], args);
            if (!verdict) {
                return { reason: `argument ${i} rejected (${describe(args[i])})` };
            }
            if (verdict instanceof Resolved) {
                passed[i] = verdict.value;
            }
        }
        return { reason: null, passed };
    }

    const rejectWith = (rejectValue) => {
        if (typeof rejectValue === 'function') {
            return rejectValue();
        }
        return rejectValue !== null && typeof rejectValue === 'object' ? { ...rejectValue } : rejectValue;
    };

    // Calls that share an order key run one at a time, in arrival order, their checks included. ipcMain starts each
    // handler as its message arrives, but an async check (a granted path's realpath) can finish a later call's checks
    // first: without this, a delete asked for after a write could run before it (PR #100 review #1). A turn that runs
    // longer than ORDER_TURN_MS lets the next one start, so one hung call cannot stall its key for good.
    const orderTails = new Map();
    function inArrivalOrder(key, run) {
        const prev = orderTails.get(key) || Promise.resolve();
        let release;
        const tail = new Promise((resolve) => (release = resolve));
        orderTails.set(key, tail);
        tail.then(() => {
            if (orderTails.get(key) === tail) {
                orderTails.delete(key);
            }
        });
        return prev.then(() => {
            const timer = setTimeout(release, ORDER_TURN_MS);
            const done = () => {
                clearTimeout(timer);
                release();
            };
            const result = Promise.resolve().then(run);
            result.then(done, done);
            return result;
        });
    }

    // `orderKey(args)`: calls with the same non-null key run in arrival order (above). It sees the raw, unchecked
    // arguments, so it must only read them, never trust them.
    function handle(channel, argKinds, fn, { rejectValue = DEFAULT_REJECT, orderKey = null } = {}) {
        const guarded = async (event, args) => {
            const { reason, passed } = await check(event, argKinds, args);
            if (reason !== null) {
                logger.warn('ipc-guard', `Refused ${channel}: ${reason}`);
                return rejectWith(rejectValue);
            }
            return fn(event, ...passed);
        };
        ipcMain.handle(channel, (event, ...args) => {
            const key = orderKey ? orderKey(args) : null;
            return key === null ? guarded(event, args) : inArrivalOrder(key, () => guarded(event, args));
        });
    }

    // `isTrusted` replaces the URL check for a channel that must work even if the URL check ever
    // fails — closing the window (final review I1: a refused app-close-allow trapped the app).
    function on(channel, fn, { isTrusted = isTrustedSender } = {}) {
        ipcMain.on(channel, (event, ...args) => {
            if (!isTrusted(event)) {
                logger.warn('ipc-guard', `Refused ${channel}: untrusted sender`);
                return;
            }
            fn(event, ...args);
        });
    }

    return { handle, on, kinds, int, optional, oneOf, arrayOf, shape, isTrustedSender };
}

// The tier map applyTournamentResults receives: every key a media file DIRECTLY inside the
// folder (args[0], itself checked by grantedPath), every value a small non-negative integer —
// integer-ness is what keeps `_Tier-${tier}` a plain folder name (G1, F6/F7). All or nothing:
// one bad entry refuses the whole call before any mkdir or rename runs.
function tierAssignmentsKind({ isMediaFile, maxTier = 100, maxEntries = 100000 }) {
    // Exact comparison, not case-folded (commit security review): JS toLowerCase() equates names
    // NTFS keeps distinct (U+212A KELVIN SIGN vs 'k'). Every key load-folder produced starts with
    // this exact folder string, so a legitimate call is unaffected.
    return (assignments, args) => {
        const folderPath = args?.[0];
        if (!isCleanAbsolute(folderPath)) {
            return false;
        }
        if (assignments === null || typeof assignments !== 'object' || Array.isArray(assignments)) {
            return false;
        }
        const entries = Object.entries(assignments);
        if (entries.length > maxEntries) {
            return false;
        }
        const folder = path.resolve(folderPath);
        for (const [src, tier] of entries) {
            if (!Number.isSafeInteger(tier) || tier < 0 || tier > maxTier) {
                return false;
            }
            if (!isCleanAbsolute(src) || path.dirname(path.resolve(src)) !== folder) {
                return false;
            }
            if (!isMediaFile(path.extname(src).toLowerCase())) {
                return false;
            }
        }
        return true;
    };
}

// applyTournamentResults' link check for one tier folder (deep review #5): the realpath of
// `<folder>/_Tier-N` must sit DIRECTLY in the folder's own realpath, compared exactly, and only the
// tier folder's name may differ, by ASCII case (a user-made `_tier-3`). Folding the whole path
// let a junction into a sibling differing only by case (a case-sensitive tree) pass.
function tierDirMatches(realTier, realRoot, tierName) {
    return path.dirname(realTier) === realRoot && asciiFold(path.basename(realTier)) === asciiFold(tierName);
}

// Windows' MAX_PATH counts the end mark: a program that keeps to it opens 259 characters at most.
const WINDOWS_MAX_PATH = 260;

// `p` as the bundled ffprobe can open it. Version 4.0.2 answers "No such file or directory" for a path of 260
// characters or more unless it carries the \\?\ prefix (measured, on a drive and on a \\server\share path). A content
// read gets its file's real path, which can be that long though the path the page sent was not: a folder opened through
// a junction, a subst drive or a mapped one. A shorter path is passed as it is.
function externalToolPath(p, platform = process.platform) {
    return platform === 'win32' && p.length >= WINDOWS_MAX_PATH ? path.win32.toNamespacedPath(p) : p;
}

module.exports = {
    createIpcGuard,
    externalToolPath,
    isPlainBasename,
    tierAssignmentsKind,
    tierDirMatches,
    DEFAULT_REJECT,
    ORDER_TURN_MS,
};
