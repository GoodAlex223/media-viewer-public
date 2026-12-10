import { describe, it, expect } from 'vitest';
import { R, C, K, X, CORE, body, ceiling, excluded, useRatchetRepo } from './ratchet-repo-harness.js';

// The CLI on a real repo with a local origin, part F: what refuses once the combined ceiling counts root-level .js
// files (G2 2026-12-10, spec 2026-12-10-g2-gate-and-tooling-fixes-design.md § 3): a missing, unparsable or stale
// list, a conflict in a counted root file or in the list, and a root link. See ratchet-repo-harness.js.
describe('CLI on a real repo with a local origin (F): root-level refusals', { timeout: 120_000 }, () => {
    const repo = useRatchetRepo();
    const LABEL = 'media-viewer.js + core/ + root .js';

    // B3, as in part E: the combined count is 100 + 20 + 30 = 150 at its ceiling; main.js is on the list.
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
    // `n` lines with line 10 replaced, for two sides that conflict there.
    const withLine10 = (n, text) => body(9) + `${text}\n` + body(n - 10, { from: 11 });

    it('root 11: refuses a merge without the list once main has one', () => {
        const tip = repo.commit(publishB3(), { [X]: null }, 'tip');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'cannot measure',
            'scripts/renderer-line-ceiling-excluded.txt is missing from the merge'
        );
    });

    it('root 12: refuses a list that does not parse', () => {
        const tip = repo.commit(publishB3(), { [X]: 'core/a.js\n' }, 'tip');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'cannot measure',
            'scripts/renderer-line-ceiling-excluded.txt does not parse'
        );
    });

    it('root 13: refuses a list that names a file the merge does not hold', () => {
        const tip = repo.commit(publishB3(), { [X]: excluded('main.js', 'gone.js') }, 'tip');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'cannot measure',
            'scripts/renderer-line-ceiling-excluded.txt names gone.js, which is not a root-level .js file in the merge'
        );
    });

    it('root 14: refuses when a counted root file conflicts', () => {
        const b = b3();
        repo.publishMain(repo.commit(b, { 'compare-queue.js': withLine10(30, 'main 10') }, 'main changes line 10'));
        const tip = repo.commit(b, { 'compare-queue.js': withLine10(30, 'branch 10') }, 'tip changes line 10');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'compare-queue.js conflicts with origin/main — merge origin/main first'
        );
    });

    it('root 15: measures past a conflict in a file on the list', () => {
        const b = b3();
        repo.publishMain(repo.commit(b, { 'main.js': withLine10(40, 'main 10') }, 'main changes line 10'));
        const tip = repo.commit(b, { 'main.js': withLine10(40, 'branch 10') }, 'tip changes line 10');
        const r = repo.run([repo.branch(tip)]);
        repo.expectPassed(r, `${LABEL} 150 lines, ceiling 150 — at the ceiling`);
        expect(r.stderr).not.toContain('main.js conflicts');
    });

    it('root 16: refuses when the list conflicts', () => {
        const b = b3();
        repo.publishMain(repo.commit(b, { [X]: '# main\nmain.js\n' }, 'main rewords the list'));
        const tip = repo.commit(b, { [X]: '# tip\nmain.js\n' }, 'tip rewords the list');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'scripts/renderer-line-ceiling-excluded.txt conflicts with origin/main — merge origin/main first'
        );
    });

    it('root 17: refuses a symlink at the root that the list does not name', () => {
        const tip = repo.commitSymlink(publishB3(), 'link.js', 'elsewhere.js', 'tip');
        repo.expectRefused(
            repo.run([repo.branch(tip)]),
            'cannot measure',
            'link.js is not a regular file in the merge'
        );
    });
});
