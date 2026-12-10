import { describe, it, expect } from 'vitest';
import { R, C, K, X, CORE, body, ceiling, excluded, useRatchetRepo } from './ratchet-repo-harness.js';

// The CLI on a real repo with a local origin, part E: the combined ceiling also counts every root-level .js file that
// scripts/renderer-line-ceiling-excluded.txt does not name, read from the merge (G2 2026-12-10, spec
// 2026-12-10-g2-gate-and-tooling-fixes-design.md § 3). Rows 1 and 2 fail on the script from before. Refusals of the
// list itself are in part F. See ratchet-repo-harness.js.
describe(
    'CLI on a real repo with a local origin (E): root-level files in the combined count',
    { timeout: 120_000 },
    () => {
        const repo = useRatchetRepo();
        const LABEL = 'media-viewer.js + core/ + root .js';
        const JOINS = (name) =>
            `refs/heads/feature: ${name} joins scripts/renderer-line-ceiling-excluded.txt — a ceiling raise; ` +
            'the owner approves it first';

        // B3: the renderer at its ceiling of 100, a 20-line core file, a 30-line root renderer file, a 40-line main-process
        // file on the list, and a combined ceiling of 150 (100 + 20 + 30).
        const b3 = () =>
            repo.commit(
                null,
                {
                    [R]: body(100),
                    [CORE]: body(20),
                    'compare-queue.js': body(30),
                    'main.js': body(40),
                    [C]: ceiling(100),
                    [K]: ceiling(150),
                    [X]: excluded('main.js'),
                },
                'B3'
            );
        const publishB3 = () => {
            const b = b3();
            repo.publishMain(b);
            return b;
        };

        it('root 1: refuses a push that grows a root-level renderer file over the combined ceiling', () => {
            const tip = repo.commit(publishB3(), { 'compare-queue.js': body(31) }, 'tip');
            repo.expectRefused(
                repo.run([repo.branch(tip)]),
                `${LABEL} 151 lines, ceiling 150 — over by 1`,
                'shrink media-viewer.js, core/ or a root .js file'
            );
        });

        it('root 2: a move from the renderer into a new root file leaves the combined count at its ceiling', () => {
            const tip = repo.commit(publishB3(), { [R]: body(90, { from: 11 }), 'helpers.js': body(10) }, 'tip');
            repo.expectPassed(
                repo.run([repo.branch(tip)]),
                'media-viewer.js 90 lines, ceiling 100 — lower the ceiling to 90 before this reaches main',
                `${LABEL} 150 lines, ceiling 150 — at the ceiling`
            );
        });

        it('root 3: does not count a file on the list', () => {
            const tip = repo.commit(publishB3(), { 'main.js': body(140) }, 'tip');
            repo.expectPassed(repo.run([repo.branch(tip)]), `${LABEL} 150 lines, ceiling 150 — at the ceiling`);
        });

        it('root 4: a root file renamed into core/ leaves the combined count unchanged', () => {
            const tip = repo.commit(
                publishB3(),
                { 'compare-queue.js': null, 'core/compare-queue.js': body(30) },
                'tip'
            );
            repo.expectPassed(repo.run([repo.branch(tip)]), `${LABEL} 150 lines, ceiling 150 — at the ceiling`);
        });

        it('root 5: counts a root .js file whatever the case of its name', () => {
            const tip = repo.commit(publishB3(), { 'Zoom.JS': body(1) }, 'tip');
            repo.expectRefused(repo.run([repo.branch(tip)]), `${LABEL} 151 lines, ceiling 150 — over by 1`);
        });

        it('root 6: does not count .mjs, .cjs, .html at the root or a .js below it', () => {
            const tip = repo.commit(
                publishB3(),
                { 'eslint.config.mjs': body(5), 'x.cjs': body(5), 'scripts/tool.js': body(5), 'index.html': body(5) },
                'tip'
            );
            repo.expectPassed(repo.run([repo.branch(tip)]), `${LABEL} 150 lines, ceiling 150 — at the ceiling`);
        });

        it("root 7: a branch cut before main listed a new file is measured with main's list", () => {
            const main = repo.commit(
                b3(),
                { 'tool.js': body(50), [X]: excluded('main.js', 'tool.js') },
                'main lists tool.js'
            );
            repo.publishMain(main);
            const tip = repo.commit(b3(), { 'docs/a.md': 'a\n' }, 'tip from before');
            const r = repo.run([repo.branch(tip)]);
            repo.expectPassed(r, `${LABEL} 150 lines, ceiling 150 — at the ceiling`);
            expect(r.stderr).not.toContain('joins');
        });

        it('root 8: a name the branch adds to the list leaves the count, with the join note', () => {
            const tip = repo.commit(publishB3(), { [X]: excluded('main.js', 'compare-queue.js') }, 'tip');
            repo.expectPassed(
                repo.run([repo.branch(tip)]),
                `${LABEL} 120 lines, ceiling 150 — lower the ceiling to 120 before this reaches main`,
                JOINS('compare-queue.js')
            );
        });

        it('root 18: an approved name added with its file passes, with the join note', () => {
            const tip = repo.commit(publishB3(), { 'tool.js': body(5), [X]: excluded('main.js', 'tool.js') }, 'tip');
            repo.expectPassed(
                repo.run([repo.branch(tip)]),
                `${LABEL} 150 lines, ceiling 150 — at the ceiling`,
                JOINS('tool.js')
            );
        });

        it('root 9: with no list on main or in the merge, counts every root .js file, saying so', () => {
            const b = repo.commit(
                null,
                { [R]: body(100), 'x.js': body(5), [C]: ceiling(100), [K]: ceiling(105) },
                'no list'
            );
            repo.publishMain(b);
            const tip = repo.commit(b, { 'docs/a.md': 'a\n' }, 'tip');
            const r = repo.run([repo.branch(tip)]);
            repo.expectPassed(
                r,
                'refs/heads/feature: origin/main has no scripts/renderer-line-ceiling-excluded.txt yet — counting every ' +
                    'root-level .js file',
                `${LABEL} 105 lines, ceiling 105 — at the ceiling`
            );
            expect(r.stderr).not.toContain('joins');
        });

        // Review Focus 3: main is counted with main's own list. Counted with the merge's list, main would read 193 like the
        // merge and the branch would pass as adding no lines.
        it("root 10b: refuses a branch that takes a name off the list of a main over its ceiling, by main's own list", () => {
            const main = repo.commit(b3(), { 'compare-queue.js': body(33) }, 'main grows');
            repo.publishMain(main);
            const tip = repo.commit(main, { [X]: excluded() }, 'tip empties the list');
            const r = repo.run([repo.branch(tip)]);
            repo.expectRefused(
                r,
                `${LABEL} 193 lines, ceiling 150 — over by 43`,
                'origin/main is itself over its ceiling (153 lines, ceiling 150)'
            );
            expect(r.stderr).not.toContain('adds no lines');
        });

        it('root 10: passes a branch that adds no lines to a main over its combined ceiling', () => {
            const main = repo.commit(b3(), { 'compare-queue.js': body(33) }, 'main grows');
            repo.publishMain(main);
            const tip = repo.commit(main, { 'docs/a.md': 'a\n' }, 'tip');
            repo.expectPassed(
                repo.run([repo.branch(tip)]),
                `${LABEL} 153 lines, ceiling 150 — over by 3`,
                'origin/main is itself over its ceiling (153 lines, ceiling 150)',
                'this push adds no lines'
            );
        });
    }
);
