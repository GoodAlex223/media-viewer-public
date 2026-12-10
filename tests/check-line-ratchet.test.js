import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { ZEROS, S1, S2, T, body } from './ratchet-repo-harness.js';

// The pure functions. The CLI on a real repo is in check-line-ratchet-cli-{a,b,c,d,e,f}.test.js.
const require = createRequire(import.meta.url);
// Loaded per call, so a missing module fails each row on its own instead of the whole file at collection.
const lib = () => require('../scripts/check-line-ratchet.js');

describe('countLines', () => {
    it.each([
        ['', 0],
        ['a', 0],
        ['a\n', 1],
        ['a\nb', 1],
        ['a\n\n', 2],
        [Buffer.from('a\r\nb\r\n'), 2],
        [Buffer.from(body(3)), 3],
    ])('%j → %i', (content, expected) => {
        expect(lib().countLines(content)).toBe(expected);
    });
});

describe('parseCeiling', () => {
    it.each([
        ['11529\n', 11529],
        ['# c\n\n11529\n# d\n', 11529],
        ['\uFEFF11529\n', 11529],
        ['11529\r\n', 11529],
        ['  11529  \n', 11529],
        ['  # indented\n7', 7],
        ['007\n', 7],
    ])('parses %j → %i', (text, expected) => {
        expect(lib().parseCeiling(text)).toBe(expected);
    });

    it.each([
        '',
        '\n\n',
        '# only\n',
        'abc\n',
        '1\n2\n',
        '0\n',
        '00\n',
        '-5\n',
        '+5\n',
        '5.0\n',
        '1e4\n',
        '11 529\n',
        '11,529\n',
        '9007199254740993\n',
        '11529 # note\n',
    ])('returns null for %j', (text) => {
        expect(lib().parseCeiling(text)).toBeNull();
    });

    it('the committed ceiling file parses to a positive integer', () => {
        const file = fileURLToPath(new URL('../scripts/renderer-line-ceiling.txt', import.meta.url));
        expect(lib().parseCeiling(fs.readFileSync(file, 'utf8'))).toBeGreaterThan(0);
    });

    it('the committed combined ceiling file parses to a positive integer', () => {
        const file = fileURLToPath(new URL('../scripts/renderer-core-line-ceiling.txt', import.meta.url));
        expect(lib().parseCeiling(fs.readFileSync(file, 'utf8'))).toBeGreaterThan(0);
    });
});

// G2: the combined ceiling counts media-viewer.js plus every .js file under core/, at any depth (and, since 2026-12-10,
// the root-level .js files of isCountedRootPath below). Case is folded: on
// Windows `core/Order.JS` and `Core/x.js` sit in the same folder and load the same way, and for a counter folding can
// only over-count (spec 2026-12-06-g2-push-gate-design.md § 6.1; plan call 6).
describe('isCountedCorePath', () => {
    it.each(['core/a.js', 'core/sub/b.js', 'core/Order.JS', 'Core/x.js'])('counts %s', (p) => {
        expect(lib().isCountedCorePath(p)).toBe(true);
    });

    it.each(['core/a.json', 'core/a.js.map', 'corex/a.js', 'tests/core/a.js', 'media-viewer.js', 'core'])(
        'does not count %s',
        (p) => {
            expect(lib().isCountedCorePath(p)).toBe(false);
        }
    );

    it('names the combined ceiling file', () => {
        expect(lib().COMBINED_CEILING_FILE).toBe('scripts/renderer-core-line-ceiling.txt');
    });
});

// `git ls-tree -r -z --full-tree` records: `<mode> <type> <oid>\t<path>\0`.
const entry = (mode, type, oid, p) => `${mode} ${type} ${oid}\t${p}\0`;

describe('selectCoreFiles', () => {
    it('returns the counted regular files with their oids, in listing order', () => {
        const listing =
            entry('100644', 'blob', S1, 'media-viewer.js') +
            entry('100644', 'blob', S2, 'core/a.js') +
            entry('100755', 'blob', T, 'core/sub/b.js') +
            entry('100644', 'blob', S1, 'core/notes.md');
        expect(lib().selectCoreFiles(listing)).toEqual([
            { path: 'core/a.js', oid: S2 },
            { path: 'core/sub/b.js', oid: T },
        ]);
    });

    it('returns nothing for an empty listing', () => {
        expect(lib().selectCoreFiles('')).toEqual([]);
    });

    it.each([
        ['a symlink', entry('120000', 'blob', S1, 'core/link.js'), 'core/link.js is not a regular file in the merge'],
        ['a submodule', entry('160000', 'commit', S1, 'core/vendor'), 'core/vendor is a submodule in the merge'],
        ['a core that is a link', entry('120000', 'blob', S1, 'core'), 'core is not a folder in the merge'],
    ])('throws for %s', (_name, listing, message) => {
        expect(() => lib().selectCoreFiles(listing)).toThrow(message);
    });
});

// G2 (2026-12-10): the combined ceiling also counts every root-level .js file not named in
// scripts/renderer-line-ceiling-excluded.txt (spec 2026-12-10-g2-gate-and-tooling-fixes-design.md § 3).
describe('parseExcluded', () => {
    it.each([
        ['\uFEFF# c\r\n\r\nmain.js\r\n  preload.js  \n', ['main.js', 'preload.js']],
        ['# only\n', []],
        ['Main.JS\n', ['Main.JS']],
    ])('parses %j', (text, expected) => {
        expect(lib().parseExcluded(text)).toEqual(expected);
    });

    it.each(['core/a.js\n', 'a\\b.js\n', 'two words.js\n', 'main.ts\n', 'media-viewer.js\n', 'main.js\nmain.js\n'])(
        'returns null for %j',
        (text) => {
            expect(lib().parseExcluded(text)).toBeNull();
        }
    );

    it('names the list file', () => {
        expect(lib().EXCLUDED_FILE).toBe('scripts/renderer-line-ceiling-excluded.txt');
    });

    // PR #8 review, finding 9: a bad edit of the committed list fails at commit, not first at push. Names are matched
    // against the root folder's listing, case and all, as the push matches them against git's.
    it('the committed list parses, and names only regular files at the repo root', () => {
        const root = fileURLToPath(new URL('..', import.meta.url));
        const names = lib().parseExcluded(
            fs.readFileSync(`${root}/scripts/renderer-line-ceiling-excluded.txt`, 'utf8')
        );
        expect(names).not.toBeNull();
        expect(names.length).toBeGreaterThan(0);
        const files = new Set(
            fs
                .readdirSync(root, { withFileTypes: true })
                .filter((d) => d.isFile())
                .map((d) => d.name)
        );
        for (const name of names) expect(files.has(name), name).toBe(true);
    });
});

describe('isCountedRootPath', () => {
    it.each(['zoom.js', 'Zoom.JS', 'Media-Viewer.JS'])('counts %s', (p) => {
        expect(lib().isCountedRootPath(p)).toBe(true);
    });

    it.each(['media-viewer.js', 'core/a.js', 'scripts/x.js', 'eslint.config.mjs', 'x.cjs', 'index.html'])(
        'does not count %s',
        (p) => {
            expect(lib().isCountedRootPath(p)).toBe(false);
        }
    );
});

describe('selectRootFiles', () => {
    const stale = (name) =>
        `scripts/renderer-line-ceiling-excluded.txt names ${name}, which is not a root-level .js file in the merge`;

    it('returns the unlisted root .js files with their oids, in listing order', () => {
        const listing =
            entry('100644', 'blob', S1, 'zoom.js') +
            entry('100644', 'blob', S2, 'main.js') +
            entry('100644', 'blob', T, 'core/a.js') +
            entry('100644', 'blob', S1, 'scripts/x.js') +
            entry('100644', 'blob', S2, 'a.mjs');
        expect(lib().selectRootFiles(listing, ['main.js'])).toEqual([{ path: 'zoom.js', oid: S1 }]);
    });

    it('returns nothing for an empty listing and an empty list', () => {
        expect(lib().selectRootFiles('', [])).toEqual([]);
    });

    it('throws for a listed name the merge does not hold', () => {
        expect(() => lib().selectRootFiles(entry('100644', 'blob', S1, 'zoom.js'), ['gone.js'])).toThrow(
            stale('gone.js')
        );
    });

    it('throws for a listed name in another case than the file', () => {
        expect(() => lib().selectRootFiles(entry('100644', 'blob', S1, 'main.js'), ['Main.js'])).toThrow(
            stale('Main.js')
        );
    });

    it.each([
        ['an unlisted symlink', entry('120000', 'blob', S1, 'link.js'), 'link.js is not a regular file in the merge'],
        ['an unlisted submodule', entry('160000', 'commit', S1, 'sub.js'), 'sub.js is not a regular file in the merge'],
    ])('throws for %s', (_name, listing, message) => {
        expect(() => lib().selectRootFiles(listing, [])).toThrow(message);
    });

    it('skips a listed symlink without a throw', () => {
        expect(lib().selectRootFiles(entry('120000', 'blob', S1, 'main.js'), ['main.js'])).toEqual([]);
    });
});

describe('selectUpdates', () => {
    const line = (localRef, localSha, remoteRef, remoteSha) => `${localRef} ${localSha} ${remoteRef} ${remoteSha}\n`;

    it.each([
        ['a branch update', line('refs/heads/x', S1, 'refs/heads/x', S2), 'refs/heads/x'],
        ['a new branch', line('refs/heads/x', S1, 'refs/heads/x', ZEROS), 'refs/heads/x'],
        ['HEAD to main', line('HEAD', S1, 'refs/heads/main', S2), 'refs/heads/main'],
        ['a raw sha as the local ref', line(S1, S1, 'refs/heads/x', ZEROS), 'refs/heads/x'],
        ['a 64-hex sha', line('refs/heads/x', 'a'.repeat(64), 'refs/heads/x', ZEROS), 'refs/heads/x'],
        // git writes the source expression of `git push origin '<expr>:<ref>'` verbatim as the local ref.
        ['a local ref with spaces', line('HEAD^{/fix the bug}', S1, 'refs/heads/x', ZEROS), 'refs/heads/x'],
        // check-ref-format accepts a no-break space, which `\s` and trim() would treat as a separator.
        ['a remote ref with a no-break space', line('HEAD', S1, 'refs/heads/a b', ZEROS), 'refs/heads/a b'],
    ])('selects %s', (_name, stdin, remoteRef) => {
        const updates = lib().selectUpdates(stdin);
        expect(updates).toHaveLength(1);
        expect(updates[0].remoteRef).toBe(remoteRef);
    });

    it('returns the fields of a selected line', () => {
        expect(lib().selectUpdates(line('HEAD', S1, 'refs/heads/main', S2))).toEqual([
            { localRef: 'HEAD', localSha: S1, remoteRef: 'refs/heads/main', remoteSha: S2 },
        ]);
    });

    it('keeps the spaces of a local ref in its field', () => {
        expect(lib().selectUpdates(line('HEAD^{/fix the bug}', S1, 'refs/heads/x', S2))[0].localRef).toBe(
            'HEAD^{/fix the bug}'
        );
    });

    it('selects two branches in order and drops the tag between them', () => {
        const stdin =
            line('refs/heads/a', S1, 'refs/heads/a', S2) +
            line('refs/tags/v1', S1, 'refs/tags/v1', ZEROS) +
            line('refs/heads/b', S2, 'refs/heads/b', ZEROS);
        expect(
            lib()
                .selectUpdates(stdin)
                .map((u) => u.remoteRef)
        ).toEqual(['refs/heads/a', 'refs/heads/b']);
    });

    it.each([
        ['a delete', line('(delete)', ZEROS, 'refs/heads/gone', S2)],
        ['a tag', line('refs/tags/v1', S1, 'refs/tags/v1', ZEROS)],
        ['an empty string', ''],
        ['blank lines', '\n\n'],
    ])('drops %s', (_name, stdin) => {
        expect(lib().selectUpdates(stdin)).toEqual([]);
    });

    it.each([
        ['garbage', 'garbage'],
        ['a three-field line', `refs/heads/x ${S1} refs/heads/x\n`],
        ['a five-field line', `refs/heads/x ${S1} refs/heads/x ${S2} extra\n`],
        ['a short sha', `refs/heads/x abc refs/heads/x ${S2}\n`],
    ])('throws for %s', (_name, stdin) => {
        expect(() => lib().selectUpdates(stdin)).toThrow('malformed ref line');
    });
});

describe('decide', () => {
    it.each([
        [101, 100, 'refs/heads/x', 'over'],
        [101, 100, 'refs/heads/main', 'over'],
        [99, 100, 'refs/heads/main', 'lower'],
        [99, 100, 'refs/heads/x', 'remind'],
        [99, 100, 'refs/heads/mainline', 'remind'],
        [100, 100, 'refs/heads/main', 'pass'],
        [100, 100, 'refs/heads/x', 'pass'],
    ])('(%i, %i, %s) → %s', (count, limit, remoteRef, expected) => {
        expect(lib().decide(count, limit, remoteRef)).toBe(expected);
    });
});

// `git merge-tree --write-tree --name-only --no-messages -z`: every record ends in a NUL, the tree first, and paths are
// not quoted. Without -z, git 2.38 printed a conflicted `core/é.js` as `"core/\303\251.js"` (PR #3 review #1).
describe('parseMergeTree', () => {
    it.each([
        ['a clean merge', `${T}\0`, 0, { tree: T, conflicts: [] }],
        [
            'a conflict in both files',
            `${T}\0media-viewer.js\0scripts/renderer-line-ceiling.txt\0`,
            1,
            { tree: T, conflicts: ['media-viewer.js', 'scripts/renderer-line-ceiling.txt'] },
        ],
        ['a conflict in another file', `${T}\0docs/a.md\0`, 1, { tree: T, conflicts: ['docs/a.md'] }],
        ['a 64-hex tree', `${'e'.repeat(64)}\0`, 0, { tree: 'e'.repeat(64), conflicts: [] }],
        ['a non-ASCII path, unquoted', `${T}\0core/é.js\0`, 1, { tree: T, conflicts: ['core/é.js'] }],
        ['a path with a quote and spaces', `${T}\0core/"a b ".js\0`, 1, { tree: T, conflicts: ['core/"a b ".js'] }],
    ])('accepts %s', (_name, stdout, status, expected) => {
        expect(lib().parseMergeTree(stdout, status)).toEqual(expected);
    });

    it.each([
        ["git 2.38's unresolvable ref", '', 1],
        ['an empty clean exit', '', 0],
        ['an error exit', `${T}\0`, 128],
        ['a tree that is not an oid', 'not-an-oid\0', 0],
        ['a clean exit that lists a conflict', `${T}\0media-viewer.js\0`, 0],
        ['a conflict exit that lists none', `${T}\0`, 1],
        ['newline-separated output (a call without -z)', `${T}\nmedia-viewer.js\n`, 1],
    ])('returns null for %s', (_name, stdout, status) => {
        expect(lib().parseMergeTree(stdout, status)).toBeNull();
    });
});
