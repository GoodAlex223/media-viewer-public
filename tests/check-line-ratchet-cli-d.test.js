import { describe, it, expect } from 'vitest';
import { R, C, K, X, CORE, body, ceiling, excluded, useRatchetRepo } from './ratchet-repo-harness.js';

// The CLI on a real repo with a local origin, part D: the combined ceiling (G2), media-viewer.js plus every .js file
// under core/ against scripts/renderer-core-line-ceiling.txt, measured on the same merge as the renderer's own ceiling
// (spec 2026-12-06-g2-push-gate-design.md § 6). The root-level .js files it also counts since 2026-12-10 are in parts E
// and F. See ratchet-repo-harness.js.
describe('CLI on a real repo with a local origin (D): the combined ceiling', { timeout: 120_000 }, () => {
    const repo = useRatchetRepo();

    // B2: a 100-line renderer at its ceiling of 100, a 20-line core file, and a combined ceiling of 120.
    const b2 = () =>
        repo.commit(null, { [R]: body(100), [CORE]: body(20), [C]: ceiling(100), [K]: ceiling(120) }, 'B2');
    const publishB2 = () => {
        const b = b2();
        repo.publishMain(b);
        return b;
    };
    const toMain = (tip, main) => `HEAD ${tip} refs/heads/main ${main}`;

    it('combined 1: refuses a branch whose renderer fits but whose combined count is over', () => {
        const tip = repo.commit(publishB2(), { [CORE]: body(21) }, 'tip');
        const r = repo.run([repo.branch(tip)]);
        repo.expectRefused(
            r,
            'media-viewer.js 100 lines, ceiling 100',
            'media-viewer.js + core/ + root .js 121 lines, ceiling 120 — over by 1',
            'shrink media-viewer.js, core/ or a root .js file',
            'raise the ceiling in scripts/renderer-core-line-ceiling.txt'
        );
        expect(r.stderr).not.toContain('raise the ceiling in scripts/renderer-line-ceiling.txt');
    });

    describe('a combined ceiling above the count', () => {
        const setup = () => {
            const l = repo.commit(b2(), { [K]: ceiling(125) }, 'L');
            repo.publishMain(l);
            return { l, tip: repo.commit(l, { 'docs/a.md': 'a\n' }, 'tip') };
        };

        it('combined 2a: refuses a push to main while the combined ceiling is above the count', () => {
            const { l, tip } = setup();
            const r = repo.run([toMain(tip, l)]);
            repo.expectRefused(
                r,
                'media-viewer.js + core/ + root .js 120 lines, ceiling 125',
                'lower the ceiling to 120 in scripts/renderer-core-line-ceiling.txt'
            );
            expect(r.stderr).not.toContain('shrink');
            expect(r.stderr).not.toContain('raise');
        });

        it('combined 2b: passes the same tip on a branch, with the reminder', () => {
            const { tip } = setup();
            repo.expectPassed(repo.run([repo.branch(tip)]), 'lower the ceiling to 120');
        });
    });

    it('combined 3: refuses a planted new core/ file that tips the count over', () => {
        const tip = repo.commit(publishB2(), { 'core/new.js': body(1) }, 'tip');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'media-viewer.js + core/ + root .js 121 lines, ceiling 120',
            'over by 1'
        );
    });

    it('combined 4a: counts a .js file in a core/ subfolder', () => {
        const tip = repo.commit(publishB2(), { 'core/sub/deep.js': body(1) }, 'tip');
        repo.expectRefused(repo.run([repo.branch(tip)]), 'media-viewer.js + core/ + root .js 121 lines, ceiling 120');
    });

    it('combined 4b: does not count a non-JS file under core/', () => {
        const tip = repo.commit(publishB2(), { 'core/notes.md': body(50) }, 'tip');
        repo.expectPassed(
            repo.run([repo.branch(tip)]),
            'media-viewer.js + core/ + root .js 120 lines, ceiling 120 — at the ceiling'
        );
    });

    it('combined 5: refuses when a core/ file conflicts', () => {
        const b = b2();
        const withLine10 = (text) => body(9) + `${text}\n` + body(10, { from: 11 });
        repo.publishMain(repo.commit(b, { [CORE]: withLine10('main 10') }, 'main changes line 10'));
        const tip = repo.commit(b, { [CORE]: withLine10('branch 10') }, 'tip changes line 10');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'core/a.js conflicts with origin/main — merge origin/main first'
        );
    });

    it('combined 6a: refuses a symlink under core/', () => {
        const tip = repo.commitSymlink(publishB2(), 'core/link.js', 'elsewhere.js', 'tip');
        repo.expectRefused(repo.run([repo.branch(tip)]), 'cannot measure', 'core/link.js is not a regular file');
    });

    it('combined 6b: refuses a core that is not a folder', () => {
        const tip = repo.commit(publishB2(), { [CORE]: null, core: { link: 'elsewhere' } }, 'tip');
        repo.expectRefused(repo.run([repo.branch(tip)]), 'cannot measure', 'core is not a folder');
    });

    describe('a main over its combined ceiling', () => {
        // Main holds a list (empty): a main without one gets no over-main pass on this ceiling (part F, root 19).
        const setup = () => {
            const m = repo.commit(b2(), { [CORE]: body(23), [X]: excluded() }, 'M');
            repo.publishMain(m);
            return { m, tip: repo.commit(m, { 'docs/a.md': 'a\n' }, 'tip') };
        };

        it('combined 7a: passes a branch that adds no lines to a main over its combined ceiling', () => {
            const { tip } = setup();
            repo.expectPassed(
                repo.run([repo.branch(tip)]),
                'media-viewer.js + core/ + root .js 123 lines, ceiling 120',
                'over by 3',
                'origin/main is itself over its ceiling (123 lines, ceiling 120)',
                'adds no lines'
            );
        });

        it('combined 7b: refuses the same tip pushed to main', () => {
            const { m, tip } = setup();
            const r = repo.run([toMain(tip, m)]);
            repo.expectRefused(
                r,
                'refs/heads/main: media-viewer.js + core/ + root .js 123 lines, ceiling 120 — over by 3',
                'shrink media-viewer.js, core/ or a root .js file'
            );
            expect(r.stderr).not.toContain('adds no lines');
        });
    });

    it('combined 8a: passes, saying so, when origin/main has no combined ceiling yet', () => {
        const b = repo.commit(null, { [R]: body(100), [C]: ceiling(100) }, 'before G2');
        repo.publishMain(b);
        const tip = repo.commit(b, { 'docs/a.md': 'a\n' }, 'tip');
        const r = repo.run([repo.branch(tip)]);
        repo.expectPassed(r, 'origin/main has no scripts/renderer-core-line-ceiling.txt yet');
        expect(r.stderr).not.toContain('cannot measure');
    });

    it('combined 8b: refuses when the merge has no combined ceiling but main has one', () => {
        const tip = repo.commit(publishB2(), { [K]: null }, 'tip');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'cannot measure',
            'scripts/renderer-core-line-ceiling.txt is missing'
        );
    });

    it('combined 9: refuses a combined ceiling that does not parse', () => {
        const tip = repo.commit(publishB2(), { [K]: 'abc\n' }, 'tip');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'cannot measure',
            'scripts/renderer-core-line-ceiling.txt does not parse'
        );
    });

    it('combined 10: refuses when the combined ceiling conflicts', () => {
        const b = b2();
        repo.publishMain(repo.commit(b, { [K]: ceiling(118) }, 'main lowers'));
        const tip = repo.commit(b, { [K]: ceiling(125) }, 'tip raises');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'scripts/renderer-core-line-ceiling.txt conflicts with origin/main — merge origin/main first'
        );
    });

    // PR #3 review #1: without -z, merge-tree quoted this path ("core/\303\251.js"), the conflict check never matched
    // it, and the merged blob, conflict markers and all, was counted instead.
    it('combined 12: refuses when a core/ file with a non-ASCII name conflicts', () => {
        const file = 'core/é.js';
        const withLine10 = (text) => body(9) + `${text}\n` + body(10, { from: 11 });
        const b = repo.commit(null, { [R]: body(100), [file]: body(20), [C]: ceiling(100), [K]: ceiling(120) }, 'E');
        repo.publishMain(repo.commit(b, { [file]: withLine10('main 10') }, 'main changes line 10'));
        const tip = repo.commit(b, { [file]: withLine10('branch 10') }, 'tip changes line 10');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'core/é.js conflicts with origin/main — merge origin/main first'
        );
    });

    // Review Focus 4: a branch cut before G2 merges has no combined ceiling, but the merge takes main's.
    it('combined 11: measures a branch cut before the combined ceiling existed', () => {
        const p = repo.commit(null, { [R]: body(100), [CORE]: body(20), [C]: ceiling(100) }, 'P');
        repo.publishMain(repo.commit(p, { [K]: ceiling(120) }, 'G2 merges'));
        const tip = repo.commit(p, { [CORE]: body(21) }, 'tip from before G2');
        repo.expectRefused(repo.run([repo.branch(tip)]), 'media-viewer.js + core/ + root .js 121 lines, ceiling 120');
    });
});
