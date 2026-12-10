# Active Plans

Implementation plans for tasks currently in progress.

---

## Creating a Plan

1. Use template: `.claude/TEMPLATES/plan.md`
2. Save as: `YYYY-MM-DD_task-name.md`
3. Fill in all required sections before starting work
4. **Live-surface preflight** — list every live surface that asserts the claims this task
   corrects (`CLAUDE.md`, `PROJECT.md`, the various `README`s, prompts, templates), then diff
   that list against the plan's own "Files Affected". A spec's file list can silently narrow
   the governing propagation rule: G4's enumerated five files and omitted `PROJECT.md`, which
   carried the exact claims the refresh existed to kill — and which the global Knowledge
   Sources order reads *before* `docs/`. Caught by review, not by the plan.

---

## During Execution

- Mark completed steps with `[x]`
- Add implementation log entries with timestamps
- Document discoveries and deviations
- Update "Files Affected" as changes are made

---

## After Completion

Move to archive when ALL are true:

- [ ] All steps marked `[x]` complete
- [ ] **All in-plan checkboxes flipped to `[x]`; plan header `Status: Complete`**
- [ ] Tests passing
- [ ] "Key Discoveries" filled in
- [ ] "Future Improvements" lists every item noticed outside the task's scope, or says "None found"
- [ ] **Improvements extracted to BACKLOG.md** (categorized appropriately)
- [ ] **Cited commit SHAs verified as ancestors of `main`** (`git merge-base --is-ancestor <sha> main`)
- [ ] Summary added to `../DONE.md`
- [ ] **Indexed in `docs/README.md` — plan under Archived Plans AND spec under Design Specs**
      (`scripts/check-docs-index.js` in pre-commit checks that a link to each file exists
      *somewhere* in `docs/README.md` and resolves; it is section-agnostic, so putting the row
      in the right table is still on you)

### Closeout artifacts

Derive this list from the global `CLAUDE.md` § Task Completion rule, **not** from the plan's
own Outputs section. A hand-written Outputs list gets executed _instead of_ the rule it
implements, and its omissions read as completeness — they never reach the deviations ledger,
because a ledger records _chosen_ departures. Mark each **done** or **N/A with a reason**: an
explicit N/A is auditable, an omission is not.

| Artifact                                                                                                                                 | Done / N/A + reason |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `BACKLOG.md` — improvements extracted, or "None found" (routed by source: 🔵 user / 🟤 Claude / 🟡 ops)                                   |                     |
| `TODO.md` — actionable items, plus any § Spawned Tasks rows for out-of-tree work                                                          |                     |
| `DONE.md` — entry with plan link, summary, key changes                                                                                   |                     |
| `WEEKLY.md` — Summary-Table Status **and** the Daily-Schedule entry, each an identifier (`✅ <merge-SHA>`), never a bare ✅                 |                     |
| `docs/README.md` — plan under Archived Plans, spec under Design Specs                                                                    |                     |
| `docs/archive/plans/` — plan moved here, original deleted                                                                                |                     |

Two detection heuristics worth applying at review time: a "closeout" commit that touches
fewer artifacts than the rule names, and a deviations ledger with no entry for a skipped step.

**See [../../archive/plans/README.md](../../archive/plans/README.md) for complete step-by-step archive process.**

Quick reference:

```bash
mv docs/planning/plans/YYYY-MM-DD_task.md docs/archive/plans/
```

---

## Current Plans

| Plan | Group | Status |
| --- | --- | --- |

<!-- 2026-12-10 (Group G1 closeout, E2E side by side): 2026-12-09_g1-e2e-side-by-side.md left this table on archive.
     Merged `4861a54` via public PR #5, moved to docs/archive/plans/ with `git mv`, and indexed in docs/README.md as
     "G1 E2E Side by Side Plan" in the same commit. -->

<!-- 2026-12-07 (Group G2 closeout, the push gate): 2026-12-06_g2-push-gate.md left this table on archive. Merged
     `6cb8182` via public PR #3, moved to docs/archive/plans/ with `git mv`, and indexed in docs/README.md as
     "G2 Push Gate Plan" in the same commit. -->

<!-- 2026-12-06 (Group G1 closeout, v2 P1b): 2026-12-04_v2-p1b-similarity-module.md never sat in this table (it was
     indexed in docs/README.md's Active Plans only). Merged `fa24bad` via public PR #2 (PR 1 `bbb91f4`), moved to
     docs/archive/plans/ with `git mv`, and indexed in docs/README.md as "v2 P1b Similarity Module Plan" in the same
     commit. -->

<!-- 2026-12-03 (public-repo plan closeout, no PR): 2026-12-03_public-repo-without-history.md left this table on
     archive. Done without a PR (public root `5b677c93`), moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "Public Repo Without History Plan" in the same commit. No spec: the plan carried the design. -->

<!-- 2026-11-17 (Group G2 closeout): 2026-11-16_g2-compare-special-move-place.md never sat in this table (it ran
     in one short session). Merged `302b28e` via PR #102, moved to docs/archive/plans/ with `git mv`, and indexed
     in docs/README.md as "G2 Compare Special Move Place Plan" in the same commit. No spec: a small change. -->

<!-- 2026-11-14 (Group G1 closeout, v2 P1a): 2026-11-11_v2-p1a-module-host.md left this table on archive.
     Merged `4008890` via PR #100, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "v2 P1a Module Host Plan" in the same commit. -->

<!-- 2026-11-06 (Group G5 closeout, Cleanup Week #5): 2026-11-06_g5-claude-md-byte-trigger.md left this table on archive.
     Merged `de44585` via PR #98, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "G5 CLAUDE.md Byte-Trigger Re-set Plan" in the same commit. No spec: a 1-SP small change. -->

<!-- 2026-10-30 (Group G2 closeout, Cleanup Week #5): 2026-10-30_g2-pre-push-gate.md left this table on archive.
     Merged `2b4f5e8` via PR #94, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "G2 Pre-Push Gate Plan" in the same commit. Spec: 2026-10-30-g2-pre-push-gate-design.md. -->

<!-- 2026-10-30 (Group G1 closeout, Cleanup Week #5): 2026-10-28_g1-repo-chores.md left this table on archive.
     Merged `49c29c1` via PR #93, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "G1 Repo Chores Plan" in the same commit. No spec: a 3-SP small change. -->

<!-- 2026-10-26 (Group G3 closeout): 2026-10-26_g3-zoom-manager-extraction.md left this table on archive.
     Merged `48762e8` via PR #90, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "G3 ZoomManager Extraction Plan" in the same commit. Spec: 2026-10-26-g3-zoom-manager-extraction-design.md. -->

<!-- 2026-10-26 (Group G4 closeout): 2026-10-26_g4-formatter-hook-cost.md left this table on archive.
     Merged `dca218e` via PR #89, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "G4 Formatter Hook Cost Plan" in the same commit. No spec: a 2-SP task. -->

<!-- 2026-10-25 (Group G2 PR 2 closeout): 2026-10-22_g2-hash-sort-pr2-background-hashing.md left this table on
     archive. Merged `0993952` via PR #87, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "G2 PR 2 Background Hashing Plan" in the same commit. G2 is complete. -->

<!-- 2026-10-21 (Group G2 PR 1 closeout): 2026-10-19_g2-hash-sort-pr1-end-of-sort-fixes.md left this table on
     archive. Merged `3e2cfd1` via PR #85, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "G2 PR 1 End-of-Sort Fixes Plan" in the same commit. G2 stays open: PR 2 (the
     background hashing route) gets its own plan. -->

<!-- 2026-10-19 (Group G1 I1 closeout): 2026-10-18_g1-confine-page-file-loads.md left this table on
     archive. Merged `9cf89bf` via PR #84, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "G1 Page-Load Confinement Plan" in the same commit. Its spec, local until the
     merge, was published to docs/superpowers/specs/ and indexed as "G1 I1 Page-Load Confinement". -->

<!-- 2026-10-17 (Group G5 closeout): 2026-10-17_g5-claude-md-size-audit.md left this table on
     archive. Merged `98ea951` via PR #82, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "G5 CLAUDE.md Size Audit Plan" in the same commit. Its spec row under Design
     Specs now records the implementation, the § 6.2 amendments and the post-implementation note. -->

<!-- 2026-10-16 (Group G4 closeout): 2026-10-16_g4-recently-opened-folders.md left this table on
     archive. Merged `923dc2d` via PR #81, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "G4 Recently Opened Folders Plan" in the same commit. Its spec row under Design
     Specs now records the implementation, the PR-review amendments and the post-implementation note. -->

<!-- 2026-10-12 (Group G2 closeout): 2026-10-12_g2-like-or-skip-flow.md left this table on
     archive. Merged `890061c` via PR #79, moved to docs/archive/plans/ with `git mv`, and indexed in
     docs/README.md as "G2 Like-or-Skip Flow Plan" in the same commit. Its spec row under Design Specs
     now records the implementation and the post-implementation note. -->

<!-- 2026-10-11 (Group G1 closeout): 2026-10-10_g1-security-findings-fix.md left this table on
     archive — merged `a7b402a` via PR #78, moved to docs/archive/plans/ with `git mv` and indexed in
     docs/README.md as "G1 Security Findings Fix Plan" in the same commit; its spec was published to
     docs/superpowers/specs/ (local until merge, user decision D1). -->

<!-- 2026-10-08 (Group G3 closeout): 2026-10-07_g3-tournament-render-reentry.md left this table on
     archive — merged `5cc254a` via PR #75, moved to docs/archive/plans/ with `git mv` and indexed in
     docs/README.md as "G3 Tournament Render Re-entry Plan" in the same commit. -->

<!-- 2026-10-06 (Group G1 closeout): 2026-10-06_g1-single-mode-rating-safety.md left this table on
     archive — merged `e05c5cc` via PR #74, moved to docs/archive/plans/ with `git mv` and indexed in
     docs/README.md as "G1 Single-Mode Rating Safety Plan" in the same commit. -->

<!-- 2026-09-12 (Group G4 closeout): 2026-09-12_g4-ml-pipeline-integrity.md left this table on
     archive — merged `03004da` via PR #69, moved to docs/archive/plans/ with `git mv` and indexed
     in docs/README.md as "G4 ML Pipeline Integrity Plan" in the same commit. Recorded because the
     note below documents this row going stale the last two times a plan archived. -->


<!-- 2026-09-10 (Group G1 closeout): the previous row here, 2026-09-02_g3-docs-process-guardrails.md,
     was stale — that plan was archived on 2026-09-02 (see docs/README.md's "G3 Docs & Process
     Guardrails Plan" row) and no longer exists in this directory. This table was not updated when
     it archived. G1's own plan (2026-09-10_ml-training-pipeline.md) was executed via a controller
     ledger rather than being tracked here, then archived directly — see docs/README.md's
     "G1 ML Training Pipeline Plan" row. -->

---

_Template: [../../../.claude/TEMPLATES/plan.md](../../../.claude/TEMPLATES/plan.md)_
_Archive: [../../archive/plans/](../../archive/plans/)_
