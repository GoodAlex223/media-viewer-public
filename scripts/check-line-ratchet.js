// Pre-push line ratchet: two ceilings.
//
// Reads git's pre-push stdin (one `<local_ref> <local_sha> <remote_ref> <remote_sha>` line per pushed
// ref) and, for each branch being pushed, measures on the merge of that tip into `origin/main`
// (`git merge-tree --write-tree`, so the count is what the PR would land, not what the branch carries):
// - `media-viewer.js` against the ceiling committed in `scripts/renderer-line-ceiling.txt`;
// - `media-viewer.js` plus every `.js` file under `core/` (any depth, case folded: on Windows `Core/x.JS` loads
//   from the same folder) against `scripts/renderer-core-line-ceiling.txt` (G2, spec
//   docs/superpowers/specs/2026-12-06-g2-push-gate-design.md § 6), so moving renderer code into `core/` no longer
//   lowers the checked count without shrinking anything; since G2 of 2026-12-10 (spec
//   docs/superpowers/specs/2026-12-10-g2-gate-and-tooling-fixes-design.md § 3) the same count also takes every
//   root-level `.js` file (case folded) not named in `scripts/renderer-line-ceiling-excluded.txt`, the committed
//   list of root files that are not renderer code, so a move into a root file does not lower it either.
// Each ceiling, and the list, is read from the same merge. Over a ceiling refuses the push. Under it passes with a
// reminder to lower that ceiling, except on `refs/heads/main`, where it refuses until the ceiling equals the count.
// A name the merge's list holds and main's does not is printed as a ceiling raise, which the owner approves first;
// it never refuses. A merge with no list counts every root-level `.js` file, with a note, while main has none either.
//
// A main that is itself over a ceiling (two PRs that each fitted the slack, a SKIP, a web-UI commit)
// does not blame a branch that adds no lines to it: that branch passes with a note naming main's overage.
// A branch that adds lines, and any push to main itself, still refuse, and say whose overage it is. On the
// combined ceiling only a main whose list parses gets that comparison. With no list, main's ceiling was set for
// a count without root files, so every root `.js` counted against it would always read as main's overage; a
// list that does not parse says nothing of what main excludes. A main with no file for a ceiling yet (before
// this check reaches it) passes that ceiling with a note.
//
// Fails closed: a failed fetch or merge, an unreadable or unparsable file, a counted file, ceiling file or list
// that is not a regular file (or a `core` that is not a folder), a list missing from the merge while main has
// one, a list naming a file that is not a root-level `.js` in the merge, or a malformed ref line refuses the push
// (`SKIP=ratchet git push` is the bypass for both ceilings, which the hook names). A conflict in any counted
// file, either ceiling file or the list refuses too, since the merge's blob then carries conflict markers; a
// conflict elsewhere, a listed root file included, does not matter here and is measured past. It never writes a
// ceiling. Exit 0 passes and exit 1 refuses; every message goes to stderr.
//
// Needs git 2.38 or newer (`merge-tree --write-tree`). The fetch goes to a private ref,
// `refs/ratchet/origin-main`, so it never moves the user's own `origin/main` (the implicit lease of a
// later `--force-with-lease`) or `FETCH_HEAD`.
//
// `countLines`, `parseCeiling`, `selectUpdates`, `parseMergeTree`, `decide`, `isCountedCorePath`, `selectCoreFiles`,
// `isCountedRootPath`, `parseExcluded` and `selectRootFiles` are pure and unit-tested; the CLI section is a thin
// git wrapper.

const { spawnSync } = require('child_process');
const fs = require('fs');

const RENDERER = 'media-viewer.js';
const CEILING_FILE = 'scripts/renderer-line-ceiling.txt';
const COMBINED_CEILING_FILE = 'scripts/renderer-core-line-ceiling.txt';
const EXCLUDED_FILE = 'scripts/renderer-line-ceiling-excluded.txt';
const MAIN_REF = 'refs/heads/main';
const FETCHED_MAIN = 'refs/ratchet/origin-main';
const PREFIX = 'pre-push ratchet: ';
// The default 1 MiB would truncate the renderer (over 500 kB today, and growing with the ceiling).
const MAX_BUFFER = 64 * 1024 * 1024;

const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const ZERO_SHA = /^0+$/;

/**
 * The number of `\n` bytes, which is what `wc -l` counts.
 * @param {Buffer|string} content
 * @returns {number}
 */
function countLines(content) {
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    let count = 0;
    for (let at = buf.indexOf(10); at !== -1; at = buf.indexOf(10, at + 1)) count++;
    return count;
}

/**
 * The ceiling file's value: after a leading BOM, trimmed blank lines and `#` lines are skipped, and
 * exactly one line must remain, all digits, a safe integer of at least 1. Anything else is `null`.
 * @param {string} text
 * @returns {number|null}
 */
function parseCeiling(text) {
    const lines = text
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'));
    if (lines.length !== 1 || !/^[0-9]+$/.test(lines[0])) return null;
    const value = Number(lines[0]);
    return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

/**
 * The branch updates in git's pre-push stdin, keyed on the remote ref. Deletes (a zero local sha) and
 * every ref outside `refs/heads/` are dropped. A non-blank line that is not a local ref, two valid shas
 * and a remote ref throws: the ratchet cannot tell what such a push carries.
 *
 * Fields split on ASCII spaces only, taken from the right. The local ref is the source expression of
 * `git push origin '<expr>:<ref>'`, written verbatim, so it can hold spaces (`HEAD^{/fix the bug}`); `\s`
 * and `trim()` would also split a ref name on a no-break space, which `check-ref-format` accepts.
 * @param {string} stdin
 * @returns {Array<{localRef:string, localSha:string, remoteRef:string, remoteSha:string}>}
 */
function selectUpdates(stdin) {
    const updates = [];
    for (const raw of stdin.split('\n')) {
        const line = raw.replace(/\r$/, '');
        if (!line.trim()) continue;
        const fields = line.split(' ');
        const remoteSha = fields.pop();
        const remoteRef = fields.pop();
        const localSha = fields.pop();
        const localRef = fields.join(' ');
        if (!localRef || !remoteRef || !SHA.test(localSha) || !SHA.test(remoteSha)) {
            throw new Error(`malformed ref line: ${JSON.stringify(line)}`);
        }
        if (ZERO_SHA.test(localSha) || !remoteRef.startsWith('refs/heads/')) continue;
        updates.push({ localRef, localSha, remoteRef, remoteSha });
    }
    return updates;
}

/**
 * `git merge-tree --write-tree --name-only --no-messages -z` output: NUL-terminated records, the merged
 * tree first, then the conflicted paths, unquoted. Without `-z` git quotes a path with a non-ASCII or
 * special character (`"core/\303\251.js"`), and the conflict check would never match it (PR #3 review #1).
 * Exit 0 is clean and exit 1 is conflicted; any other status, or an exit 1 without a tree (git 2.38's
 * answer to a ref it cannot resolve), means git did not merge → `null`.
 * @param {string} stdout
 * @param {number} status
 * @returns {{tree:string, conflicts:string[]}|null}
 */
function parseMergeTree(stdout, status) {
    if (status !== 0 && status !== 1) return null;
    const [tree, ...rest] = stdout.split('\0');
    if (!SHA.test(tree)) return null;
    // A path is taken as git wrote it: it may start or end with a space.
    const conflicts = rest.filter((path) => path !== '');
    // A clean merge lists no path, and a conflicted one always lists one.
    if ((status === 0) !== (conflicts.length === 0)) return null;
    return { tree, conflicts };
}

/**
 * @param {number} count the merged renderer's lines
 * @param {number} ceiling the merged ceiling
 * @param {string} remoteRef the ref being pushed to
 * @returns {'pass'|'remind'|'over'|'lower'} `lower` refuses a push to main whose ceiling is above its
 *   count; `remind` passes a branch with the same gap.
 */
function decide(count, ceiling, remoteRef) {
    if (count > ceiling) return 'over';
    if (count === ceiling) return 'pass';
    return remoteRef === MAIN_REF ? 'lower' : 'remind';
}

/**
 * Whether the combined ceiling counts `path`: after lower-casing, under `core/` at any depth and ending in `.js`.
 * Folding case can only over-count, the safe direction for a counter.
 * @param {string} path
 * @returns {boolean}
 */
function isCountedCorePath(path) {
    const lower = path.toLowerCase();
    return lower.startsWith('core/') && lower.endsWith('.js');
}

/**
 * The counted core files in `git ls-tree -r -z --full-tree` output (`<mode> <type> <oid>\t<path>\0` records),
 * in listing order. Throws for anything the count cannot read as a file: a counted path that is not a regular
 * blob (a symlink would count as its link text), a submodule under `core/`, or an entry at `core` itself (with
 * `-r` a folder is never listed, so `core` there is a file, a link or a submodule), or a record with no path.
 * @param {string} lsTreeZ
 * @returns {Array<{path:string, oid:string}>}
 */
function selectCoreFiles(lsTreeZ) {
    const files = [];
    for (const record of lsTreeZ.split('\0')) {
        if (!record) continue;
        const tab = record.indexOf('\t');
        if (tab === -1) throw new Error(`cannot read the merge's file list (${JSON.stringify(record)})`);
        const [mode, type, oid] = record.slice(0, tab).split(' ');
        const path = record.slice(tab + 1);
        const lower = path.toLowerCase();
        if (lower === 'core') throw new Error('core is not a folder in the merge');
        if (type === 'commit' && lower.startsWith('core/')) throw new Error(`${path} is a submodule in the merge`);
        if (!isCountedCorePath(path)) continue;
        if (type !== 'blob' || (mode !== '100644' && mode !== '100755')) {
            throw new Error(`${path} is not a regular file in the merge`);
        }
        files.push({ path, oid });
    }
    return files;
}

/**
 * Whether the combined ceiling counts `path` as a root-level renderer file (when the list does not name it): at
 * the repo root, ending in `.js` after lower-casing, and not the renderer itself (counted once, on its own). Folding
 * case can only over-count; `.mjs`/`.cjs` are not counted, since the app scheme serves page code only as `.js`.
 * @param {string} path
 * @returns {boolean}
 */
function isCountedRootPath(path) {
    return !path.includes('/') && path.toLowerCase().endsWith('.js') && path !== RENDERER;
}

/**
 * The excluded list's names: root-level `.js` files that are not renderer code (G2, spec
 * docs/superpowers/specs/2026-12-10-g2-gate-and-tooling-fixes-design.md § 3). After a leading BOM, trimmed blank
 * lines and `#` lines are skipped, as in `parseCeiling`; every other line is one exact file name. `null` when a
 * name holds `/`, `\` or whitespace, does not end in `.js` (case folded), is the renderer, or repeats: the list
 * then cannot say which files it exempts.
 * @param {string} text
 * @returns {string[]|null}
 */
function parseExcluded(text) {
    const names = text
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'));
    const seen = new Set();
    for (const name of names) {
        if (/[/\\\s]/.test(name) || !name.toLowerCase().endsWith('.js') || name === RENDERER || seen.has(name)) {
            return null;
        }
        seen.add(name);
    }
    return names;
}

/**
 * The counted root-level files in `git ls-tree -r -z --full-tree` output, in listing order, as `selectCoreFiles`
 * returns them: every root path `isCountedRootPath` holds that `excluded` does not name. Throws for an unlisted
 * counted path that is not a regular blob (a symlink would count as its link text, a submodule as nothing), for a
 * record with no path, and for a listed name the listing does not hold at the root, exactly (a stale name could
 * later exempt a new renderer file of the same name). A listed name may be any kind of entry: it is not counted.
 * @param {string} lsTreeZ
 * @param {string[]} excluded
 * @returns {Array<{path:string, oid:string}>}
 */
function selectRootFiles(lsTreeZ, excluded) {
    const listed = new Set(excluded);
    const seen = new Set();
    const files = [];
    for (const record of lsTreeZ.split('\0')) {
        if (!record) continue;
        const tab = record.indexOf('\t');
        if (tab === -1) throw new Error(`cannot read the merge's file list (${JSON.stringify(record)})`);
        const [mode, type, oid] = record.slice(0, tab).split(' ');
        const path = record.slice(tab + 1);
        if (listed.has(path)) {
            seen.add(path);
            continue;
        }
        if (!isCountedRootPath(path)) continue;
        if (type !== 'blob' || (mode !== '100644' && mode !== '100755')) {
            throw new Error(`${path} is not a regular file in the merge`);
        }
        files.push({ path, oid });
    }
    const missing = excluded.find((name) => !seen.has(name));
    if (missing !== undefined) {
        throw new Error(`${EXCLUDED_FILE} names ${missing}, which is not a root-level .js file in the merge`);
    }
    return files;
}

if (require.main === module) {
    const say = (text) => process.stderr.write(`${PREFIX}${text}\n`);

    // spawnSync, since exit 1 must not throw (merge-tree) and a missing path is an answer, not a failure.
    const git = (args, options = {}) => {
        const result = spawnSync('git', args, { maxBuffer: MAX_BUFFER, ...options });
        if (result.error) throw new Error(`git ${args[0]} failed: ${result.error.message}`);
        return result;
    };
    const text = (result) => result.stdout.toString('utf8').trim();

    // The blob at `file` in `tree`: a Buffer, or null when the tree has no such path. A path that is not a
    // regular file (a symlink would count as its link text, 0 lines) throws.
    const readBlob = (tree, file) => {
        const listed = git(['ls-tree', '-z', '--full-tree', tree, '--', file]);
        if (listed.status !== 0) throw new Error(`cannot read ${file} from the merge`);
        const entry = listed.stdout.toString('utf8').split('\0')[0];
        if (!entry) return null;
        const [mode, type, oid] = entry.split('\t')[0].split(' ');
        if (type !== 'blob' || (mode !== '100644' && mode !== '100755')) {
            throw new Error(`${file} is not a regular file in the merge`);
        }
        const blob = git(['cat-file', 'blob', oid]);
        if (blob.status !== 0) throw new Error(`cannot read ${file} from the merge`);
        return blob.stdout;
    };

    // The lines of every counted core file (`selectCoreFiles`) and every counted root-level file
    // (`selectRootFiles`, the names in `excluded` left out) in `tree`, each blob read as `readBlob` reads one.
    // One listing of the whole tree for both, so a `Core/` spelled in another case is seen too.
    const outsideLines = (tree, excluded) => {
        const listed = git(['ls-tree', '-r', '-z', '--full-tree', tree]);
        if (listed.status !== 0) throw new Error('cannot list the files of the merge');
        const listing = listed.stdout.toString('utf8');
        let total = 0;
        for (const { path, oid } of [...selectCoreFiles(listing), ...selectRootFiles(listing, excluded)]) {
            const blob = git(['cat-file', 'blob', oid]);
            if (blob.status !== 0) throw new Error(`cannot read ${path} from the merge`);
            total += countLines(blob.stdout);
        }
        return total;
    };

    // The excluded list in `tree`: null when the tree has none, else `{ names }`, where `names` is null when the
    // list does not parse (`parseExcluded`).
    const readExcluded = (tree) => {
        const blob = readBlob(tree, EXCLUDED_FILE);
        return blob === null ? null : { names: parseExcluded(blob.toString('utf8')) };
    };

    // The two ceilings, checked in this order: what each counts in a tree (given the renderer's lines and the
    // tree's excluded list), whether that count reads the list, how its messages name the count, and what its
    // over-advice says to shrink.
    const CEILINGS = [
        { file: CEILING_FILE, what: RENDERER, shrink: RENDERER, count: (_tree, renderer) => renderer },
        {
            file: COMBINED_CEILING_FILE,
            what: `${RENDERER} + core/ + root .js`,
            shrink: `${RENDERER}, core/ or a root .js file`,
            usesList: true,
            count: (tree, renderer, excluded) => renderer + outsideLines(tree, excluded),
        },
    ];

    const measure = () => {
        const updates = selectUpdates(fs.readFileSync(0, 'utf8'));
        if (updates.length === 0) return null;

        // Into a private ref: `--refmap=` stops git from also updating `origin/main` (a fetch with an explicit
        // refspec still does, opportunistically) and `--no-write-fetch-head` leaves FETCH_HEAD alone, so a later
        // `--force-with-lease` keeps the lease the user earned. `--no-auto-maintenance` keeps a gc out of the
        // 60 s the fetch is allowed.
        const fetched = git(
            [
                'fetch',
                '--quiet',
                '--no-tags',
                '--no-write-fetch-head',
                '--no-auto-maintenance',
                '--refmap=',
                'origin',
                `+refs/heads/main:${FETCHED_MAIN}`,
            ],
            { timeout: 60_000, encoding: 'utf8' }
        );
        if (fetched.status !== 0) {
            const detail = (fetched.stderr || '').trim().split('\n')[0];
            throw new Error(`could not fetch main from origin${detail ? ` (${detail})` : ''}`);
        }
        const originMain = git(['rev-parse', '--verify', '--quiet', `${FETCHED_MAIN}^{commit}`]);
        if (originMain.status !== 0) throw new Error('cannot resolve origin/main');
        const mainTree = git(['rev-parse', '--verify', '--quiet', `${FETCHED_MAIN}^{tree}`]);
        if (mainTree.status !== 0) throw new Error('cannot resolve the tree of origin/main');

        // origin/main's own list, read once: null when main has none (see `readExcluded`).
        let mainListRead = false;
        let mainListValue = null;
        const mainList = () => {
            if (!mainListRead) {
                mainListValue = readExcluded(text(mainTree));
                mainListRead = true;
            }
            return mainListValue;
        };

        // origin/main's own count and ceiling for `ceil`, read when the merge alone would mislead; null if unreadable,
        // and then no ceiling gets the over-main pass. A count that reads the list uses main's own, and is null while
        // main has none that parses, since main's count cannot then be taken as the merge's is. With no list, main's
        // ceiling was set for a count without root files, so counting every root `.js` against it made main read as
        // over and passed a branch over the ceiling it set (PR #8 review); a list that does not parse says nothing of
        // what main excludes. The renderer's ceiling never reads the list, so main's list never costs it the pass.
        const mainState = (ceil) => {
            try {
                const tree = text(mainTree);
                let excluded = [];
                if (ceil.usesList) {
                    const list = mainList();
                    if (list === null || list.names === null) return null;
                    excluded = list.names;
                }
                const renderer = readBlob(tree, RENDERER);
                const ceilingBlob = readBlob(tree, ceil.file);
                const ceiling = ceilingBlob && parseCeiling(ceilingBlob.toString('utf8'));
                return renderer && ceiling
                    ? { count: ceil.count(tree, countLines(renderer), excluded), ceiling }
                    : null;
            } catch (_err) {
                return null;
            }
        };

        // `overAdvice` holds each ceiling a ref was over, for the closing advice.
        const outcome = { refused: false, overAdvice: new Set() };

        // One ceiling on one merged tree: today's four outcomes, the over-ceiling-main pass, and the note for a
        // main that has no file for this ceiling yet.
        const checkCeiling = (ceil, tree, rendererLines, excluded, remoteRef) => {
            const ceilingBlob = readBlob(tree, ceil.file);
            if (!ceilingBlob) {
                // A merge that lacks the ceiling file is only a problem once main has one: before this check
                // reaches main, a branch cut without it has nothing to be measured against.
                if (readBlob(text(mainTree), ceil.file) === null) {
                    say(`${remoteRef}: origin/main has no ${ceil.file} yet — nothing to measure against, not measured`);
                    return;
                }
                throw new Error(`${ceil.file} is missing from the merge`);
            }
            const ceiling = parseCeiling(ceilingBlob.toString('utf8'));
            if (ceiling === null) throw new Error(`${ceil.file} does not parse`);

            const count = ceil.count(tree, rendererLines, excluded);
            const head = `${remoteRef}: ${ceil.what} ${count} lines, ceiling ${ceiling}`;
            switch (decide(count, ceiling, remoteRef)) {
                case 'over': {
                    const main = mainState(ceil);
                    const over = `${head} — over by ${count - ceiling}`;
                    if (main && main.count > main.ceiling) {
                        const itself = `origin/main is itself over its ceiling (${main.count} lines, ceiling ${main.ceiling})`;
                        // Only a branch gets the pass. The push to main is the backstop that forces an over-ceiling
                        // main back under, and its pusher is the one landing on main, so refusing there blames no one else.
                        if (count <= main.count && remoteRef !== MAIN_REF) {
                            say(`${over}, but ${itself} and this push adds no lines. Fix main.`);
                            break;
                        }
                        say(`${over}. ${itself}.`);
                    } else {
                        say(over);
                    }
                    outcome.refused = true;
                    outcome.overAdvice.add(ceil);
                    break;
                }
                case 'lower':
                    // Shrinking or raising would widen the gap, so only the one remedy is named.
                    say(`${head} — lower the ceiling to ${count} in ${ceil.file}`);
                    outcome.refused = true;
                    break;
                case 'remind':
                    say(`${head} — lower the ceiling to ${count} before this reaches main`);
                    break;
                default:
                    say(`${head} — at the ceiling`);
            }
        };

        for (const { localSha, remoteRef } of updates) {
            const tip = git(['rev-parse', '--verify', '--quiet', `${localSha}^{commit}`]);
            if (tip.status !== 0) throw new Error(`cannot resolve ${localSha}`);

            const merge = git(
                [
                    'merge-tree',
                    '--write-tree',
                    '--name-only',
                    '--no-messages',
                    '-z',
                    '--allow-unrelated-histories',
                    text(originMain),
                    text(tip),
                ],
                { encoding: 'utf8' }
            );
            const merged = parseMergeTree(merge.stdout, merge.status);
            if (!merged) {
                const detail = (merge.stderr || '').trim().split('\n')[0];
                throw new Error(
                    `git could not merge ${localSha} into origin/main${detail ? ` (${detail})` : ''}; ` +
                        'this check needs git 2.38 or newer'
                );
            }

            // A conflicted file's merged blob carries conflict markers. Refused for the conflicts in `files`, if any.
            const refuseConflicts = (files) => {
                for (const file of files)
                    say(`${remoteRef}: ${file} conflicts with origin/main — merge origin/main first`);
                if (files.length > 0) outcome.refused = true;
                return files.length > 0;
            };

            // Either ceiling file, the list, the renderer, or any counted core file. A conflict in the list refuses
            // here, before it is read: the conflicts in root files below are judged against it.
            const conflicted = [
                ...new Set([
                    ...[RENDERER, CEILING_FILE, COMBINED_CEILING_FILE, EXCLUDED_FILE].filter((file) =>
                        merged.conflicts.includes(file)
                    ),
                    ...merged.conflicts.filter(isCountedCorePath),
                ]),
            ];
            if (refuseConflicts(conflicted)) continue;

            // The merge's list. Without one, every root `.js` counts, but only while main has no list either: once it
            // has, a merge without one means the branch deleted it.
            const list = readExcluded(merged.tree);
            let excluded;
            if (list === null) {
                if (mainList() !== null) throw new Error(`${EXCLUDED_FILE} is missing from the merge`);
                say(`${remoteRef}: origin/main has no ${EXCLUDED_FILE} yet — counting every root-level .js file`);
                excluded = [];
            } else if (list.names === null) {
                throw new Error(`${EXCLUDED_FILE} does not parse`);
            } else {
                excluded = list.names;
            }

            // Every counted root file, judged against the merge's list: a conflict in a listed one is measured past.
            if (refuseConflicts(merged.conflicts.filter((p) => isCountedRootPath(p) && !excluded.includes(p)))) {
                continue;
            }

            // A name added to the list takes its file's lines out of the count, the same as raising the ceiling: say
            // so, so the owner sees it. It never refuses (an approved name must get through). While main has no list,
            // nothing is noted: the first list came with the design that approved it (G2). A main list that does not
            // parse approves no name, so each of the merge's names is noted.
            const onMain = mainList();
            if (onMain !== null) {
                for (const name of excluded) {
                    if (!(onMain.names || []).includes(name)) {
                        say(
                            `${remoteRef}: ${name} joins ${EXCLUDED_FILE} — a ceiling raise; the owner approves it first`
                        );
                    }
                }
            }

            const renderer = readBlob(merged.tree, RENDERER);
            if (!renderer) throw new Error(`${RENDERER} is missing from the merge`);
            const rendererLines = countLines(renderer);
            for (const ceil of CEILINGS) checkCeiling(ceil, merged.tree, rendererLines, excluded, remoteRef);
        }
        return outcome;
    };

    try {
        const outcome = measure();
        if (outcome && outcome.refused) {
            // The hook names the SKIP token (check_failed), so only the remedy for being over is named here.
            for (const ceil of CEILINGS) {
                if (outcome.overAdvice.has(ceil))
                    say(`to get under the ceiling: shrink ${ceil.shrink}, or raise the ceiling in ${ceil.file}.`);
            }
            process.exit(1);
        }
    } catch (err) {
        say(`cannot measure — ${err.message}. Refusing the push.`);
        process.exit(1);
    }
}

module.exports = {
    RENDERER,
    CEILING_FILE,
    COMBINED_CEILING_FILE,
    EXCLUDED_FILE,
    countLines,
    parseCeiling,
    selectUpdates,
    parseMergeTree,
    decide,
    isCountedCorePath,
    selectCoreFiles,
    isCountedRootPath,
    parseExcluded,
    selectRootFiles,
};
