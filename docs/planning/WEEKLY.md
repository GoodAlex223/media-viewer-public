# Weekly Plan

**Week**: Monday November 23 – Friday November 27, 2026
**Created**: 2026-11-18
**Sources**: MILESTONES.md (`Last Updated` 2026-11-11, stale on P1a; this pass makes a status edit, see Notes → Strategic docs), ROADMAP.md and GOALS.md (`Last Updated` 2026-11-14 by G1's closeout; all three inside the 2-month clock that runs from 2026-10-27), BACKLOG.md (📌 Process Rules; the 🔵 pool with the 2026-11-18 intake; 🟡, the `CLAUDE.md` audit; the 🟤 sections filed since Cleanup Week #5, [2026-10-30] → [2026-11-17]; before this pass's two reaps 56 🔵, 6 🟡 and 431 🟤 entries are open), TODO.md (the 🟠 E2E-windows item promoted 2026-11-18; § Spawned Tasks, four open rows), git log (last 2 weeks: the merges `4008890`, `d9c0781`, `302b28e`, `6a1685a` and their closeouts through `36fa5fb`; intakes `6dee30b`, `c7861df`, `ec17adc`), previous WEEKLY.md (Nov 16–20, finished early, archived below), REVIEW-QUEUE.md (§§1–5; last run 2026-11-17; two trials vehicled to this week). Live-config drift check: N/A — this repo keeps no live-config sync. OWNER-QUEUE.md: absent.
**Cleanup Week?**: **Yes — 🧹 CLEANUP WEEK #6.** The quota **inverts**: 🟤 Auto-Generated is the majority, the ≤1-group and ≤25% 🟤 caps are suspended, 🟡 stays ≤25%, and 🔵 is limited to one sanctioned exception (G1's 🔵 part, 4.5 SP: the TODO 🟠 promoted 2026-11-18 and the parallel-workers spike). #6 fell due Nov 16–20 by cadence and was **deferred one week by user ruling** (2026-11-11) so that v2 P1a could start: deferred, not skipped. The 🟤-size trigger fires too: 431 🟤 entries are open (measured 2026-11-18, before this pass's two reaps).
**Context**: Roadmap phase _v2 — modules and redesign_; next milestone _v2 pilot (P1a + P1b)_, early January 2027 (soft), with P1a done (PR #100) and P1b next, from Monday Nov 30. This week's agreed theme is **"the rating-data tail"**: the bugs the rating-safety (PR #95) and compare-move (PR #102) reviews held back, some of which can leave a file or a label in the wrong place, lead and are the challenge (🏆 G2); the E2E windows leave your screen first, then the suite tries running side by side to shorten the push wait (G1, the 🔵 exception); the owed `CLAUDE.md` audit and the rules files' size warning follow (G3); Weekly Reviews close the week (G4). **Sized to the recent pace** (user-confirmed): 17.5 quota-counted SP, 22.5 with overhead, after the same-day revision (Notes → Revised). **Written Wednesday 2026-11-18 for next week**; Thu–Fri Nov 19–20 go to G2's plan, which is prep, not delivery.

---

## Parallel Work

- **Auto-deploy: no** (Electron desktop app; a single `main` trunk with no production branch; no `.github/` directory and no deploy step — GOALS § Constraints "No CI service"). No Deploy Window group.
- **Pre-week prep (Thu–Fri Nov 19–20)**: G2's plan (Opus · `xhigh`), with a reproduction for each bug before its fix. Nothing merges before the header Monday.
- **Order on the shared files**: G1 runs in its own worktree, because its measurements take the whole suite several times (10–18 min a run on one worker) while G2 is edited in the main checkout; a fresh worktree needs `npm ci` before its first commit, and on this machine `git worktree remove` leaves files behind (scan for junctions, then delete the rest). G1, G2 and G3 each may edit `CLAUDE.md` (G1: the E2E notes, including "Electron can't parallelize"): G1 merges Tuesday, G2 Wednesday, and G3's audit measures the file after both. A branch that starts before its predecessor merges merges `main` before its last push.
- **User-in-the-loop steps** (part of their groups; listed here so they are visible in one place):
  - **G2 (Thu–Fri prep)**: any ruling the plan's reproductions call for, such as how to tell a failed `stat` from a file that really left (the bulk-label item). ✅ **Answered**: main's listing names the files it could not stat, and their labels are held, not pruned (spec § 3.1); the user also folded in the toast Remove's refusal, chose "trim, then raise" for the ceiling, and after review round 5 ruled that entry refuses on a saved-state read error.
  - **G1 (Tue)**: whether to adopt parallel workers, on the spike's measured numbers (wall time and flake count across the repeated runs), or record why not and stay on one worker.
  - **G4 (Fri)**: the run's rulings, as every week; `/skill-doctor` is interactive (it opens the `/plugin` Stats tab), so the trial runs with you in the session.
- **Next week (Nov 30 – Dec 4)**: v2 P1b, the `similarity` module, and beside it the line ceiling's extension to `core/` (🟤 [2026-10-30], 2 SP, moved out of this week by the same-day revision; it merges before P1b's PR, and its starting value is your ruling, asked before its plan). P1b's plan (Opus · `xhigh`) can be written Fri Nov 27 or over the weekend, as prep for that week, outside this week's SP.
- **Unpushed**: `ec17adc` (the 2026-11-18 intake) and this week's planning commits stay local until you say to push.
- **User-side 24k smokes (optional, not gates)**: PR #66 re-smoke round 2, still never run.

---

## Task Groups

### G1. E2E off your screen, then side by side `[batch]` 🔵 🟤 — E2E harness — 6 SP

> **Mon–Tue**, in its own worktree. **Part 1, hidden windows (Mon)** — the TODO 🟠 item (promoted 2026-11-18 from BACKLOG 🔵 [2026-11-11]; the same day you re-reported it, filed as 🔵 [2026-11-18]). Measure before choosing: run the whole suite (276 tests in 32 files) under each option the item lists — a test-only env var that creates the window hidden (`show: false`), and `showInactive()` or an off-screen window — and record pass counts and wall time against today's visible run. A hidden window throttles timers and may pause video, so the chosen option must keep the suite green **and still able to fail**: plant a failing assertion in one visibility-sensitive test under it and see it fail. `npm start` keeps today's visible window; only `launchApp()` sets the variable. **Part 2, side by side (Tue), a spike** — option 2 of 🔵 [2026-10-26] "Cut the pre-push E2E gate's cost…". First give each launch its own profile, a temp `MV_USER_DATA_DIR` removed in `closeApp()` (🟤 "E2E `launchApp()` sets no `userDataDir`…"), and drop the per-file `localStorage` clears it makes redundant; check where the session logs land under a moved profile. Then raise `workers` above 1. **Adoption bar**: three full-suite runs in a row green at the chosen worker count, each with its wall time, against part 1's one-worker run. More load raised the flake rate on 2026-11-17 (two tests at 18.2 min), so a test that fails only in parallel is fixed if it shares state, and otherwise recorded; if the bar is not met, `workers` stays 1, the per-launch profile still ships, and the 🔵 entry gets the measured reason. Out of scope: options 3–4 (fewer launches, CI), which stay in BACKLOG.
> **Model:** start Opus · `medium` (the 5–7 SP row: real design uncertainty in which window option holds the suite green and whether parallel runs stay stable; the test gate is safety-critical); `high` to write the plan → execute Sonnet · `medium` for the helper changes, `high` for the whole-suite measurements; review thorough (`high`) — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [ ] **Run the E2E suite without windows popping up on the user's screen** — per TODO 🟠 [2026-11-18]: the chosen option, measured against the whole suite, with a planted failure showing the suite can still fail under it. `main.js:~188-203` (`createWindow`), `tests/e2e/helpers/electron-app.js:~66-103` (`launchApp`), `CLAUDE.md` (the E2E notes) (3) — TODO 🟠 ← 🔵 [2026-11-11] manual testing
- [ ] **E2E `launchApp()` sets no `userDataDir`, so localStorage persists across tests AND across whole runs in the real app profile** — per 🟤 [2026-09-21]: a temp profile per launch, removed in `closeApp()`, and the per-file clears it makes redundant dropped. `tests/e2e/helpers/electron-app.js` (`launchApp`/`closeApp`), `tests/e2e/compare-mode.test.js`, `tests/e2e/rating.test.js` (1.5) — 🟤 [2026-09-21] G3 closeout
- [ ] **Parallel workers, a spike** — per 🔵 [2026-10-26] option 2: `workers` above 1 on the per-launch profile, against the adoption bar above; adopted or recorded. `playwright.config.js` (`workers`, `fullyParallel`), `CLAUDE.md` (§ Testing (E2E): "workers:1, fullyParallel:false (Electron can't parallelize)") (1.5) — 🔵 [2026-10-26] G4 session (PR #89)

### G2. The rating-data tail `[batch]` 🟤 🏆 — file and rating safety — 7 SP

> **Mon–Wed.** The bugs the rating-safety (PR #95) and compare-move (PR #102) reviews held back, picked by what they can leave in the wrong place. Each entry names its mechanism from a code reading (one reviewer reached the bulk-label one only through an injected failure), so **Phase 0 shows each on `main` before its fix, as a RED test**. An entry that does not reproduce is recorded as such, with what was tried, and is not fixed blind. File moves are involved, so the tests check where each file is on disk and what `.bulk_rated.json` holds, not only the list. **Line ratchet**: `media-viewer.js` must not grow (ceiling 11,569); new logic goes into the pure modules (`compare-queue.js`, `like-or-skip.js`) where it fits, and any raise is asked of you first. The bulk-label item needs a short design first (telling a failed `stat` from a file that really left); if that design outgrows its 2 SP, it splits back out as its own entry with a dated note, and the rest ships. The plan is written Thu–Fri Nov 19–20 (prep). G1 changes the E2E helpers, so G2's branch merges `main` before its last push.
> **Model:** start Opus · `high` (the 5–7 SP row, stepped up: the code moves files, so it is safety-critical); `xhigh` to write the plan → execute Opus · `medium`, Sonnet · `medium` for the steps the plan spells out; review thorough (`high`), bumped one level for file moves → `xhigh`, in a separate session, asked first — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [x] **A render in flight when a direct `loadFolder` swaps the list can paint a stale file** — per 🟤 [2026-11-03]: a JXL decode still running at a folder switch, or the tournament Apply reload, paints over the new folder's file, so a rating moves a file no longer shown; re-check after the decode's `await` that the render is still current. `media-viewer.js` (`showMedia`, the JXL render path) (2) — 🟤 [2026-11-03] G3 closeout
- [x] **A bulk label is erased on disk by removals that are not ratings** — per 🟤 [2026-11-03]: a tournament skip and the load prune delete and save a label that exists nowhere else; tell a failed `stat` from a file that really left. `media-viewer.js` (`removeFileFromList`, the load prune) (2) — 🟤 [2026-11-03] G3 closeout
- [x] **A pair undo whose second restore fails wedges its first entry** — per 🟤 [2026-11-03]: both entries are pushed back, and the first can never move again because its `newPath` is gone. `media-viewer.js` (`handleCancel`'s pair branches) (1) — 🟤 [2026-11-03] G3 closeout
- [x] **The single-mode pair undo groups any two `compareMode` entries, a special move's included** — per 🟤 [2026-11-17]: recognise a rating's pair by its entries' `listIndex`/`compareSide`, or require `actionType !== 'special'` on both. `media-viewer.js` (`handleCancel`'s single-mode pair branch) (0.5) — 🟤 [2026-11-17] G2 closeout
- [x] **`_undoSkipBatch` trusts the order generation alone** — per 🟤 [2026-11-17]: a removal with no history between the batch and its undo puts the files back one slot off; record and check a neighbour, as the compare special move checks its partner. `media-viewer.js` (`_undoSkipBatch`), `like-or-skip.js` (1) — 🟤 [2026-11-17] G2 closeout
- [x] **A final tournament pick just before a folder switch never reaches disk** — per 🟤 [2026-11-03]: `loadFolder` nulls the engine without a flush, so a pick under 500 ms before the switch is lost. `media-viewer.js`, `tournament.js` (0.5) — 🟤 [2026-11-03] G3 closeout
- [x] ✅ **MERGED 2026-11-22 via PR #104 (merge `c1fe162`)**, run Nov 19–22 in the main checkout, ahead of the header week. Phase 0 showed each of the six RED on `main` first. Five review rounds in a separate session (13, 13, 8, 5, then 0 items) and an owner-ruled change after the close-out (entry refuses on a read error, pushed with `SKIP=e2e` at the user's no-E2E instruction; filed 🟤 for a full run and a review). The line ceiling went 11,569 → 11,674 in six raises, each asked with the number. A history rewrite ran in the middle (2026-11-19). Plan [archived](../archive/plans/2026-11-19_g2-rating-data-tail.md).

### G3. `CLAUDE.md` audit and the rules files' size warning `[batch]` 🟡 🟤 — project instructions — 4.5 SP

> **Wed–Thu**, after G1 and G2 merge (each may change `CLAUDE.md`; the audit measures the file after them). The owed audit, per 🟡 [2026-11-06]: `CLAUDE.md` is 73,397 bytes (2026-11-18), past its 69,000 trigger since 2026-11-02. Use the size-audit spec's passes and its rule-loss check with a planted control, move rules for code v2 has moved into `.claude/rules/` where the audit finds them (spec D24), then re-set `BYTE_TRIGGER` from the trimmed size with the measured rate. **The trial rides as one added pass** (🟤 [2026-11-17]): turn rules into checks where a check can hold them, then delete what the current model no longer needs; its trial question and incumbent are in REVIEW-QUEUE § 5, where its read-out goes. **The size warning extends to `.claude/rules/*.md`** (🟤 [2026-10-17]; due since P1a created `core.md` and `modules.md`, 1,417 and 5,893 bytes). Both the audit and the warning change `scripts/check-claude-md-size.js`, hence one group.
> **Model:** start Opus · `medium` (4.5 SP, read on the 5–7 SP row: judgement-heavy prose with a rule-loss check); `high` to write the plan → execute Opus · `medium` (the trims are the design), Sonnet · `medium` for the script and its tests; review standard (`high`) — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [ ] **Audit `CLAUDE.md`: it passed its 69,000-byte trigger on 2026-11-02, and the re-set to 85,000 was not an audit** — per 🟡 [2026-11-06]. `CLAUDE.md`, `.claude/rules/`, `scripts/check-claude-md-size.js` (`BYTE_TRIGGER` and its comment) (3) — 🟡 [2026-11-06] G5 closeout
- [ ] **Trial: an agent-instruction-bloat pass in the `CLAUDE.md` audit** — per 🟤 [2026-11-17] and its REVIEW-QUEUE § 5 trial row; the read-out is recorded there. (0.5) — 🟤 [2026-11-17] Weekly Reviews
- [ ] **Extend the size warning to `.claude/rules/*.md` once the path-scoped migration creates them** — per 🟤 [2026-10-17]. `scripts/check-claude-md-size.js` and its tests (1) — 🟤 [2026-10-17] G5 closeout

### G4. Weekly Reviews `[batch]` ⚪ Overhead — research / process — 5 SP

> Read [REVIEW-QUEUE.md](REVIEW-QUEUE.md) first. **Window ≈ 10 days** (last run 2026-11-17, two days early). **Order**: § 5 first — the recurring plugin context-cost read-out, due in each Cleanup Week (last 2026-11-06), with its built-in-plugins line for the first time, and the `/skill-doctor` trial beside it (🟤 [2026-11-17]; its trial row's steps, starting with a verbatim re-read of the skills doc's § _Find unused skills_). Then §§1–4; §1 diffs plugin names from the baselines the 2026-11-17 run recorded. Through a PR, as the last runs were.
> **Model:** Opus · `medium`, named directly because ⚪ overhead fits no row of the § 1.0 table: research and verdicts, with each claim checked against its primary source; Sonnet · `medium` is enough for the routine sourcing searches.

- [ ] **Recurring read-out + the `/skill-doctor` trial** — per REVIEW-QUEUE § 5 and 🟤 [2026-11-17] "Trial: `/skill-doctor` beside the recurring read-out, in Cleanup Week #6"; the trial's read-out row goes in § 5's Trial log. (inside the 5)
- [ ] **Plugins (2 SP)** — two independent tops: official catalog + wider internet, each with `source:`.
- [ ] **Claude best-practices (1 SP)** — a fresh check against the parked list.
- [ ] **Non-Claude AI best-practices (1 SP)** — the same, for AI models and tools other than Claude.
- [ ] **Cross-project propagation (1 SP)** — outbound: this week's shipped work (G1–G3) and the memory files changed since 2026-11-17, at the high bar; inbound: new sibling rows naming this repo; and the status of the four open TODO § Spawned Tasks rows (the three hand-offs of 2026-11-17, the Telegram review for `media_parser`).

---

## Daily Schedule

### Before the week: Thursday–Friday, November 19–20 — G2's plan (prep, not delivery)

- **[G2](#g2-the-rating-data-tail-batch----file-and-rating-safety--7-sp)** 🟤 🏆 — the plan, with a reproduction designed for each bug. ✅ PR #104

### Monday, November 23 — The windows leave your screen; the data tail's reproductions

> G1 first: every push after it merges runs hidden.

- **[G1](#g1-e2e-off-your-screen-then-side-by-side-batch----e2e-harness--6-sp)** 🔵 🟤 — part 1: measure the window options against the whole suite; the planted failure (part 1 of 2).
- **[G2](#g2-the-rating-data-tail-batch----file-and-rating-safety--7-sp)** 🟤 🏆 — Phase 0: each bug RED on `main` (part 1 of 3). ✅ PR #104

**Daily total**: ~5 SP (G1's suite runs go in the background, in its worktree, while Phase 0 is written)

### Tuesday, November 24 — Side by side; the data tail's fixes

- **[G1](#g1-e2e-off-your-screen-then-side-by-side-batch----e2e-harness--6-sp)** 🔵 🟤 — part 2: a profile per launch, then the parallel spike against its adoption bar; your call on adopting it; review; merge (part 2 of 2).
- **[G2](#g2-the-rating-data-tail-batch----file-and-rating-safety--7-sp)** 🟤 🏆 — the fixes, the bulk-label design first (part 2 of 3). ✅ PR #104

**Daily total**: ~5.5 SP

### Wednesday, November 25 — The data tail lands; the audit starts

- **[G2](#g2-the-rating-data-tail-batch----file-and-rating-safety--7-sp)** 🟤 🏆 — review in a separate session; merge (part 3 of 3; review rounds may run into Thursday). ✅ PR #104
- **[G3](#g3-claudemd-audit-and-the-rules-files-size-warning-batch----project-instructions--45-sp)** 🟡 🟤 — the audit's passes and its rule-loss check (part 1 of 2).

**Daily total**: ~4.5 SP

### Thursday, November 26 — The audit lands

- **[G3](#g3-claudemd-audit-and-the-rules-files-size-warning-batch----project-instructions--45-sp)** 🟡 🟤 — the bloat-trial pass, the rules-file warning, `BYTE_TRIGGER`; review; merge (part 2 of 2).
- Buffer for G1's and G2's review rounds.

**Daily total**: ~2.5 SP + buffer

### Friday, November 27 — Weekly Reviews

- **[G4](#g4-weekly-reviews-batch--overhead--research--process--5-sp)** ⚪ — § 5's read-out and the `/skill-doctor` trial, then §§1–4; the PR.
- Buffer for review rounds. Closeout per group, **after its merge**: Summary-Table Status → `✅ PR #N`, the group's Daily-Schedule rows, and every BACKLOG/TODO entry it closed — in the closeout commit.

**Daily total**: ~5 overhead + buffer

---

## Summary Table

| ID  | Group                                                        | Domain                 | Source                   | Tasks  | Total SP | Day     | Status |
| --- | ------------------------------------------------------------ | ---------------------- | ------------------------ | ------ | -------- | ------- | ------ |
| G1  | E2E off your screen, then side by side `[batch]`             | E2E harness            | 🔵 User 4.5 · 🟤 Auto 1.5 | 3      | 6        | Mon–Tue |        |
| G2  | The rating-data tail `[batch]` 🏆                            | File and rating safety | 🟤 Auto                  | 6      | 7        | Mon–Wed | ✅ PR #104 |
| G3  | `CLAUDE.md` audit and the rules files' size warning `[batch]` | Project instructions   | 🟡 Ops 3 · 🟤 Auto 1.5   | 3      | 4.5      | Wed–Thu |        |
| G4  | Weekly Reviews `[batch]`                                     | Research / process     | ⚪ Overhead              | 5      | 5        | Fri     |        |
|     | **Total (quota-counted)**                                    |                        |                          | **12** | **17.5** |         |        |
|     | **Total (incl. ⚪ overhead)**                                |                        |                          | **17** | **22.5** |         |        |

_Source legend: 🔵 User · 🟡 Ops · 🟤 Auto · ⚪ Overhead (exempt from the quota denominator)._
_Status cell on completion: `✅ PR #N` where a PR was opened (every group since 2026-09-10 has been), else `✅ <merge-SHA>` — never a bare `✅`. Flip it in the closeout commit, which runs after the merge, together with the group's Daily-Schedule rows and every BACKLOG/TODO entry the group closed._

---

## Notes

- **Revised 2026-11-18, after the first commit `d09619d` (user ruling).** A side agent pointed out that G1 hid the windows but left the push wait as long: 10–12 min at 231 tests in October, 18.2 min under load on 2026-11-17, and 276 tests now. Your 2026-11-17 note named both the flashing and the length. Changes: G1 gains option 2 of 🔵 [2026-10-26], parallel workers, as a spike behind the hidden-window fix (hidden windows are what make several at once bearable), with 🟤 "E2E `launchApp()` sets no `userDataDir`…", whose per-launch profile is the spike's first step: G1 3 → 6 SP. The line ceiling's extension to `core/` (the first commit's G4, 2 SP) moves to P1b's week, Nov 30 – Dec 4, to merge before P1b's PR, the first that could move code into `core/`. Weekly Reviews becomes G4. 16.5 → 17.5 quota-counted SP. Options 3–4 of the 🔵 entry (fewer launches, CI) stay in BACKLOG; CI would reverse GOALS' "No CI service" constraint and wants its own discussion. `**Created**` is unchanged.
- **Theme (user, 2026-11-18): A, "the rating-data tail"**, as recommended, over B, "quiet, reliable pushes" (the pre-push gate fixes: force RUN when the gate itself changes, name the path that forced RUN, add never-loaded files to the SKIP list, the two E2E tests that flaked under load), of which the E2E-windows fix and, after the revision, the parallel spike ride as the 🔵 exception; and C, "rules and budgets before P1b" (the `readBulkRatedFile` size cap, P1a's unverified cleanups, the `regression-checker` audit), which stays in BACKLOG. Both remain candidates for later weeks.
- **Dates (user, 2026-11-18).** The header is next week, Nov 23–27, written Wednesday 2026-11-18: the current week (Nov 16–20) is planned and finished early. Thu–Fri Nov 19–20 go to G2's plan (prep). Not chosen for the prep days: P1b's plan, which can be written Fri Nov 27 or over the weekend.
- **Sizing (user-confirmed, 2026-11-18): to the recent pace.** 17.5 quota-counted SP + 5 overhead after the revision (16.5 as first agreed), ~3–5 SP a day. Measured: Nov 11–17 delivered P1a (9 SP planned), G2 (3 planned, ~5 by feel after your two additions) and Weekly Reviews (5 overhead) over six working days, about 3–4 SP a day; the last Cleanup Week, at 19 + 5, spilled a full week behind an 8-SP data-safety batch, the same shape as G2.
- **Exceptions.** G1's 🔵 part (4.5 SP: the item you reported on 2026-11-11 and again on 2026-11-17, and the parallel spike its second half asks for) is the week's one 🔵 exception, in one group; Cleanup Week #4's exception was 7 SP, #5's 3. G1's 🟤 member is counted apart (1.5 SP) because it closes its own entry, the per-launch profile, whether or not the spike is adopted.
- **Not picked from the same tail** (they stay in BACKLOG 🟤 [2026-11-03] and [2026-11-17]): the quit's wait reading `_fileOpInFlight` (plausible, not reproduced), a `.bulk_rated.json` with a UTF-8 BOM (refused with a warning, never wiped), the missing-file skip at the last pair (a file waits a lap), and the rest of the G3 review's held-back items, which are cosmetic or need a stalled write to reach.
- **Overrun rule.** If any group has not merged by Sunday Nov 29, the end of the close-out gate's grace, add the `**Spillover**` line then, not later. **Never drop** G2's Phase 0: a fix without its RED test is not accepted. If G2 runs long, G3 does not wait past Thursday: it branches from `main` and merges `main` before its last push. If G1's spike runs long, part 1 (hidden windows) and the per-launch profile ship on their own, and the spike's state goes on the 🔵 entry.
- **Risks.** (1) G2 grows once its bugs are reproduced, as Cleanup Week #5's G3 did (8 SP, three review rounds, a week's spill). (2) The bulk-label design may outgrow its slot; the split rule in G2's note applies. (3) A hidden window can change visibility- or focus-dependent tests; G1's planted failure is the gate on whichever option it picks. (4) Parallel runs add load, and load raised the flake rate on 2026-11-17; the adoption bar (three green runs in a row) is the gate, and failing it leaves `workers: 1`.
- **Branch / PR shape.** Three branches (G1–G3), each through a PR, as every group since 2026-09-10 has been; G1's in its own worktree. G4 through a PR as well.
- **Strategic docs.** MILESTONES gets a status edit in this pass: P1a is done (PR #100, 2026-11-14), so the pilot's status moves to 🟡 In Progress and P1a's Definition-of-Done box is ticked. ROADMAP and GOALS were flipped at G1's closeout (2026-11-14) and stay as they are. The 2-month clock runs from 2026-10-27, so a refresh is due around 2026-12-27.
- **Reaps — nominated in the brainstorm, user-approved and executed 2026-11-18** (entry bodies deleted, tombstone rows in Rejected Ideas). Both lost their premise when Linux was dropped from v2 (user ruling 2026-11-11), and both are now named in 🔵 [2026-11-11] "Linux support: parked until wanted", so they come back with it:
    1. 🟤 [2026-03-13] TASK-014 _"Test E2E suite on Unix/macOS"_ — the E2E helpers' Unix branches were never run off Windows; v2 is Windows only.
    2. 🟤 [2026-10-11] G1 _"`isPlainBasename` refuses `\` on every platform"_ (M7) — still true in code (`ipc-guard.js:35` refuses a backslash everywhere), but the harm needs a file name containing `\`, which Windows cannot hold.
- **Considered, not reaped**: 🟤 "Check for git 2.38 or newer when the line ratchet starts…" — its Linux reason is gone, but this machine runs exactly git 2.38.0, the floor, so a fresh setup can still meet it.
- _Brainstorm sanity-checks (user-in-the-loop, 2026-11-18): week dates confirmed as Mon Nov 23 – Fri Nov 27, 2026, written Wednesday 11-18 (git: last commit `ec17adc` today); the previous plan (Nov 16–20) **finished early**: G2 and G3 merged Tue 11-17 inside the week, and G1 (P1a) merged Sat 11-14, **before** its header Monday; no spillover; no week since the Nov 16–20 header went unplanned (Nov 9–13 was recorded at the last pass); velocity ~19 SP + 5 overhead over Nov 11–17 (~3–4 SP a day) → 16.5 + 5, agreed, then 17.5 + 5 after the same-day revision; Cleanup Week #6 **active**, deferred one week by user ruling and not overdue; quotas satisfiable in the inverted form; two reap nominations put in-dialogue, both approved and executed; owner queue N/A (no OWNER-QUEUE.md)._

### Quota Check

- 🔵 **User-Flagged SP**: 4.5 / 17.5 (**26%**) — ⚠️ **below the normal ≥50% floor BY DESIGN** — inverted-quota Cleanup Week; G1's 🔵 part is the sanctioned exception: a TODO 🟠 carry-forward counted against its origin section (🔵, the user's manual testing of 2026-11-11) and option 2 of 🔵 [2026-10-26].
- 🟡 **Operational SP**: 3 / 17.5 (**17%**) — ✅ ≤25% (G3's audit).
- 🟤 **Auto-Generated SP**: 10 / 17.5 (**57%**), in **3 groups** (G2, and the 🟤 members of G1 and G3) — **inverted**: multiple 🟤 groups are expected in a Cleanup Week (the ≤1-group / ≤25% caps are suspended); 🟤 is the majority of scheduled work.
- **Minimum group size**: ✅ every group is ≥2 SP.
- **Daily capacity**: ~3–5.5 SP a day, below the nominal 5–8 by the velocity adjustment (Notes → Sizing).
- **Cleanup Week status**: **ACTIVE** (6th; fell due Nov 16–20 and deferred one week by user ruling, 2026-11-11).
- **Last Cleanup Week**: October 26–30, 2026 (the 5th; delivered through 2026-11-06). Next expected ~3 weeks after this one (~December 14–18, 2026).
- **Compliance**: ✅ Cleanup-Week quotas met — 🟤 is the majority of quota-counted work, 🟡 ≤25%, 🔵 limited to the sanctioned exception. ⚠️ The deviation from _normal-week_ quotas (🔵 < 50%) is the rule-defined shape of a Cleanup Week, not a violation.
- _Denominator note_: Y = total quota-counted SP (17.5) — the exempt ⚪ Overhead Weekly Reviews batch (G4, 5 SP) is excluded; 22.5 incl. overhead. No Deploy Window (auto-deploy: no). No owner queue (no OWNER-QUEUE.md).

---

## Weekly Challenge 🏆

**The rating-data tail** (Group G2, Mon–Wed).

**Why this one**: in a Cleanup Week an auto-generated correctness item may be the challenge, and these are the open bugs that can leave a file or a label in the wrong place, which is the class to rate by what it can corrupt, not by how narrow its repro is. The stretch is the proof, not the size: each bug shown RED on `main` before its fix, on-disk assertions for every file and label, and a renderer no longer than it started, under the ratchet.

---

## Previous Week Summary

### Week: November 16 – November 20, 2026 — 🟢 Normal week ("start the v2 pilot") — ✅ Complete, early (all three groups merged by Tuesday Nov 17)

**Early**: G1 (v2 P1a) merged on 2026-11-14, a Saturday, **before** the header Monday: the plan was written on Wednesday 11-11, its Thu–Fri prep days became the build (Nov 11–12), and the review ran Nov 12–14. G2 and G3 merged on Tuesday 11-17, G3 two days ahead of its Thursday slot. One off-plan PR ran beside it: the `run-media-viewer` skill (PR #101 `d9c0781`, 11-15). No spillover; Wed–Fri Nov 18–20 held only the 11-18 manual-testing intake (`ec17adc`) and the planning pass for Nov 23–27. No week went unplanned (Nov 9–13 was recorded at the last pass). Archived under its **true** header week.

**Result**: 12 SP quota-counted planned + 5 overhead, all three groups merged. **G1 🏆** v2 P1a, the module host (PR #100 `4008890`): manifests, registry and loader; failure isolation and cascade; F1's Modules section; checks M-1 and M-2, each proven by planted violations; five review rounds (16 findings, then 2, 1, 1, 0); the Codex CLI trial on the same commit found no confirmed defect the review missed; `media-viewer.js` 11,597 → 11,584. **G2** compare special move keeps its place (PR #102 `302b28e`; ~3 → ~5 SP by feel, after your two additions): the queue keeps its place, its undo keeps the pair's sides, an odd list's last file shows, and the pair undo keeps its place; the index math moved to `compare-queue.js`, and the renderer went 11,584 → 11,569. **G3** Weekly Reviews (PR #103 `6a1685a`): the Codex trial read out `drop (free tier)`; two trials vehicled to Cleanup Week #6; three hand-offs. Test deltas in [DONE.md](DONE.md), not restated here.

**Velocity learning**: about 19 SP of scope (P1a at its 9-SP estimate, not re-measured; G2 at ~5) + 5 overhead over six working days (Nov 11–17), about 3–4 SP a day. A week sized to the measured pace, with a Wednesday plan whose prep days could start the lead, finished three days early, after five normal weeks in a row that finished after their Friday. Process learning: P1a's review rounds grew the renderer by 40 lines through three unasked ceiling raises (the owner kept 11,584 and now rules on every raise).

### Week: October 26 – October 30, 2026 — 🧹 Cleanup Week (5th, overdue) — ✅ Complete, but **spilled to 2026-11-06** (all six groups merged)

**Spillover**: through 2026-11-06, six days past the Friday. The plan was written on Wednesday 10-28 and ran two days late by design (Wed Oct 28 – Sun Nov 1); its `**Spillover**` line was recorded on 2026-11-02 by G3's plan. G1 and G2 merged on 2026-10-30, G3 on 11-03, and G4, G5 and G6 on 11-06. A follow-up PR beside G3 removed the menu's reload roles (PR #96 `fe53dd0`, 11-05). The week of Nov 2–6 carried this spillover, so P1a, slated for it at the earliest, did not start. **Not planned**: Nov 9–13 — no plan; only two manual-testing intake commits (`6dee30b` on 11-10, `c7861df` on 11-11) and the 2026-11-11 planning pass. Cleanup Week #6, due Nov 16–20, was deferred one week by user ruling. Archived under its **true** header week.

**Result**: 19 SP quota-counted planned + 5 overhead, all six groups merged. **G1** repo chores (PR #93 `49c29c1`): a push that changes only paths the app never loads skips the E2E run, Context7 retired, an MIT LICENSE. **G2** pre-push gate (PR #94 `2b4f5e8`, ~4.25 SP): the blocking renderer line ratchet (`scripts/check-line-ratchet.js`, measured on a `git merge-tree` merge with `origin/main`), and the flaky tournament E2E fixed. **G3 🏆** rating data that can't go wrong (PR #95 `2249918`): seven fixes, each behind a reproduction — undo returns a file to the folder it came from, bulk-rated saves coalesce, undo restores the bulk label and score, the AI sort's apply keeps every file, resume reconciles at the press, the quit saves, and main logs a crash. **G4** AI research loose ends (PR #97 `8781989`): the research merged; the harness on two real tastes read _wait_, the train/score metadata gap being the larger loss; the parked branch deleted. **G5** `CLAUDE.md` byte trigger (PR #98 `de44585`): `BYTE_TRIGGER` 85,000; the file had already passed 69,000, so the owed audit is filed 🟡. **G6** Weekly Reviews (PR #99 `b6dd320`): the context-cost read-out, a Codex CLI review trial adopted, three propagations handed over. Test deltas in [DONE.md](DONE.md), not restated here.

**Velocity learning**: 24 SP over eight working days (Oct 28 – Nov 6), about 3 SP a day. Cleanup Weeks #3 and #4 finished inside their header weeks; this one spilled a full week, its tail again review rounds (G1, G2, G4 and G6 three each) behind an 8-SP data-safety batch. Process learning: a Cleanup Week that runs late pushes the next normal week's lead (P1a) out by as much, and the week after it went unplanned until a planning pass ran; the G3 closeout alone filed 32 BACKLOG entries.

### Week: October 19 – October 23, 2026 — 🟢 Normal week ("stop the renderer's growth") — ✅ Complete, but **spilled to 2026-10-27** (all six groups merged)

**Spillover**: through 2026-10-27, four days past the Friday, recorded in the plan's header on 2026-10-25. G1 merged on its Monday (2026-10-19) after a Sunday build, G2 PR 1 on 10-20, G2 PR 2 on 10-25, G4 and G3 on 10-26, and G5 and G6 on 10-27. Two off-plan PRs ran inside it: the feature-cache wipe fix (PR #86 `e1a73ea`, 10-22, put in G2's order by user ruling) and the v2 modules spec (PR #88 `dc92eae`, 10-25). Cleanup Week #5 (Oct 26–30) fell due inside the spillover, so it was planned late, on 2026-10-28, and runs in its own header week. No week went unplanned. Archived under its **true** header week.

**Result**: 23 SP quota-counted planned + 5 overhead; about 36.5 SP of actual scope after the re-estimates, all six groups merged. **G1** page-load confinement (PR #84 `9cf89bf`, ~7 SP): the window is served from `app://media-viewer/`, page-side media loads go through main's read rule, and the CSP became a response header. **G2 🏆** hash and similarity sort off the renderer thread (PR #85 `3e2cfd1` and PR #87 `0993952`, ~14.5 SP): the end-of-sort fixes, then a per-run pool of hash workers behind a pixel-exact canary; on the user's real folder a cold hash phase took 580 s in the background against 1,262 s frozen, which closed TODO 🔴 "Speed up AI / similarity sorting…" and GOALS Objective 1. **G3** ZoomManager extraction (PR #90 `48762e8`, ~8 SP): `zoom.js`, −416 renderer lines, pixel-identical screenshots, and four older zoom bugs fixed. **G4** formatter hook per-edit cost (PR #89 `dca218e`, ~2 SP): medians 1,384 → 65 ms and 229 → 83 ms. **G5** strategic-doc refresh (PR #91 `3fd3e8f`, ~5 SP): v2 on the board, Objective 1 achieved, and the blocking line-ratchet ruling. **G6** Weekly Reviews (PR #92 `99dfe2d`): `onFailure` keep, `typescript-lsp` drop; 1 adopt / 3 pass. Test deltas in [DONE.md](DONE.md), not restated here.

**Velocity learning**: planned SP ran ~1.6× low (23 → ~36.5), and the tail was review rounds again (G2 PR 2 five, G3 four, G5 three). The theme held only in part: the renderer went 11,451 → 11,945 (after PR #85–#87) → 11,529 lines, +78 net over the week, which is why v2 forbids growth in any phase and G5 ruled a blocking ratchet. Process learning: 174 🟤 entries are open in sections dated 2026-10-11 → 2026-10-27 (measured 2026-10-28).

### Week: October 12 – October 16, 2026 — 🟢 Normal week ("make the real sorting session work") — ✅ Complete; finished 2026-10-18, two days past its Friday

**Early and late**: G1 merged on 2026-10-11, the Sunday **before** the header Monday. G5 merged on 2026-10-17 and G6 on 2026-10-18, inside the close-out gate's 2-day grace, so no `**Spillover**` line was needed. No week went unplanned (Oct 5–9, Oct 12–16, Oct 19–23). Archived under its **true** header week.

**Result**: 22 SP quota-counted planned + 5 overhead, all six groups merged; about 41.5 SP of actual scope after the re-estimates. **G1** High security findings fix (PR #78 `a7b402a`, ~13.5 SP): every privileged IPC channel registers through `ipc-guard.js`, file paths must lie inside user-picked folders (`path-grants.js`), the renderer sinks build DOM nodes, saved tournament state is validated, and a CSP plus a navigation lock add depth; one residual, I1, went to TODO 🔴. **G2 🏆** like-or-skip flow (PR #79 `890061c`, ~13 SP): skips tracked on the AI order, "Dislike N skipped" as one guarded batch with one undo, and the "↻ Re-sort · N new" chip. **G3** stop the retrain on every AI sort (PR #80 `26cc398`, ~5 SP, re-scoped after the before run disproved its premise): `_releaseVideo` and a bounded lenient CLIP decode made the model cacheable — a repeat sort went from 119.8 s to 5.9 s. **G4** recently opened folders (PR #81 `923dc2d`, ~5 SP): a drop-zone list and a header ▾ menu, and `loadFolder` single-flight after the review found a cross-folder ratings write. **G5** `CLAUDE.md` size audit (PR #82 `98ea951`, ~5 SP): 64,203 → 58,582 bytes with no rule lost, and a never-blocking byte-trigger warning. **G6** Weekly Reviews (PR #83 `b5789e2`): 1 adopt / 3 pass; *You should know* → `keep`; `typescript-lsp` re-vehicled once. Test deltas in [DONE.md](DONE.md), not restated here.

**Velocity learning**: planned SP ran ~1.9× low (22 → ~41.5) — G1 grew 2.7× and G2 1.6×, mostly in their deep reviews — yet every group shipped within two days of the Friday. Process learning: the week's closeouts filed **66** new 🟤 entries (measured 2026-10-18), and the renderer grew 9,989 → 11,451 lines, which made the next week an extraction week.

### Week: October 5 – October 9, 2026 — 🧹 Cleanup Week (4th, overdue) — ✅ Complete, on time (all five groups merged inside the header week)

**Not planned**: Sep 28 – Oct 2 — no plan and no commits (2026-09-25 → 2026-10-03); the Sep 7–11 plan's spillover ended 2026-09-24 and the Oct 5 planning pass did not record the gap. Recorded here, at the next planning pass.

**Result**: 23 SP quota-counted + 5 overhead, each group merged in a single day — four of the five a day ahead of the schedule. **G2** hooks and logs that actually fire (PR #73 `de5200b`, Mon): `.claude/settings.json` versioned, the dead `preload.js`/`.env` guard replaced by `permissions.ask` rules plus a shell hook, the Prettier hook formats only the edited file, a `SKIP=<check>` bypass, and session logs kept across a clean quit (newest 10). **G1 🏆** single-mode rating safety (PR #74 `e05c5cc`, Tue): Phase 0 reproduced the held-Like freeze (a stale `forceVideoCleanup` nulled the next render's media); fixed with a repeat filter, the `_fileOpInFlight` guard over all five file-acting methods and the narrowed cleanup, plus the single-mode `1` hotkey, derived tooltips and a text-field shortcut guard. **G3** tournament render re-entry (PR #75 `5cc254a`, Wed): one render owner and one failure path; the five-run acceptance bar passed on unfixed `main`, so acceptance moved to RED-first E2E. **G4** `claude-security` trial (PR #76 `75b5008`, Thu): leg 1 read out `keep`; five distinct findings re-derived, the Highs filed as public stubs plus a TODO 🔴. **G5** Weekly Reviews (PR #77 `4cb1205`, Fri). Test deltas in [DONE.md](DONE.md), not restated here.

**Velocity learning**: 28 SP inside five days — scoped fixes with ready repros run fast. Process learning: the Cleanup Week's own closeouts and reviews filed **38** new 🟤 entries (measured 2026-10-10), the inflow pattern Cleanup Week #3 recorded; and an acceptance bar written at planning (G3's five-run bar) had to be re-founded at execution, because it passed on unfixed code.

### Week: September 7 – September 11, 2026 — 🟢 Normal week (ML training pipeline lead) — ✅ Complete, but **spilled to 2026-09-24** (all 5 groups shipped)

**Spillover**: through 2026-09-24 — G1 and G4 merged 2026-09-12 and G2 2026-09-13, one to two days past the Friday; G3 followed 2026-09-21 and Weekly Reviews 2026-09-24. The `**Spillover**` line was added only on 2026-09-24, though the slip was plain by 09-12. Cleanup Week #4 (~Sep 21–25) fell due inside it, which is why the Oct 5–9 week is one. Archived under its **true** header week.

**Result**: 22 SP quota-counted (21 planned; G2 grew 5 → 6 when the F4 zoom regression was found during scoping and folded in) + 5 overhead, all delivered. **G1 🏆** ML training pipeline (PR #68 `83327c4`): the model is keyed on a training-set fingerprint in the new `MlTrainingManager` (`ml-training.js`), with per-training-folder vector caches and a model cache in app data; online per-rating updates were dropped, and the deferred-compare-refresh protocol was deleted with them. **G4** ML pipeline integrity (PR #69 `03004da`): a CLIP **lease** closes the unload-timer door, the worker's dead abort protocol was deleted rather than pinned, and the worker harness was extended. **G2** reachable overlay controls (PR #70 `314c562`): the per-media buttons and the badge moved out of the content-sized wrapper into a container-anchored `#compareOverlayBar`, and Like sits left of Dislike everywhere — the first UI change shipped with committed visual evidence, which caught a grid defect no automated check saw. **G3** compare special hotkeys (PR #71 `587446b`): compare `1`/`2` plus derived tooltips; round 1 of review found the new defaults shadowing a pre-existing user remap and **moving a file**, fixed structurally with `_mergeModeShortcuts`. **G5** Weekly Reviews (PR #72 `12dc36a`): the context-cost audit kept as a practice (eight synced plugins disabled, `dead-rules-audit` uninstalled), `claude-security` and `settings.json` versioning adopted, both project hooks found dead, and four propagations applied live. Test deltas in [DONE.md](DONE.md), not restated here.

**Velocity learning**: ~19 SP merged by the weekend after the Friday; the tail was review rounds (G3 three, G5 three plus a close-out ruling), not implementation. Process learning: three of the week's four code groups found their BACKLOG premise had moved before they started (G3's migration, G4's harness and "un-awaited caller", G1's root cause) — measure the entry's mechanism at planning, and again at execution.

### Week: August 31 – September 4, 2026 — 🧹 Cleanup Week (3rd ever, overdue) — ✅ Complete, on time (all six groups merged by Sep 3)

**Result**: 23 SP quota-counted + 5 overhead, all delivered inside the header week — no spillover line needed. **G1 🏆** bulk-rate follow-ups (`b6bf0b7`, Aug 29 — a day _early_): the deferred-refresh protocol got real E2E coverage with the **real** `ml-worker.js` (lazy init was the cause, not a harness limit), `loadFolder` cancels the window twice, single-move undo restores pruned pair keys. **G2** tournament undo hardening (`3d74fdf`, 3 of 4): reconcile drops the session undo stack O(1), a failed special-restore no longer wedges the stack, the empty-state guard consults `engine.history`; Task 4's re-entrancy lock **reverted as unsound** (`_buildTournamentSide` re-enters the render from DOM callbacks) and re-filed. **G3** docs & process guardrails (`a8053f7`): `scripts/check-docs-index.js` pre-commit guard (both directions, reads the git index) + 24-row backfill, `.vscode` Markdown format-on-save off, closeout conventions, `pool:'threads'` after the flake failed to reproduce. **G4** adopt-queue trial batch (`9fe7c93` + read-out via PR #67): policy **b+**, cadence weekly; `pr-review-toolkit` → keep (8 items beyond baseline, 4 with wrong reachability stories); `dead-rules-audit` → **drop** (its judge scores compliant edits as violations). **G5** AI-sort training-phase progress polish (`28ae140`, the 🔵 exception): the card survives every phase, and a **real correctness bug** surfaced behind the UI item — the un-awaited `initClipModel()` trained on all-zero CLIP halves. **G6** Weekly Reviews (PR #67 → `2e8ffe6`, Sep 3): 2 pass / 2 adopt / 1 propagate, both § 5 trials read out as failures, three review rounds all on stale counts in live docs. Unit tests 513 → **613**; E2E 55 → **56**. Renderer 9,418 → 9,642.

**Velocity learning**: mechanical 🟤 work ran at 23 SP in four days; the week's two "beyond the brief" fixes (G5) and one revert (G2) all came from measuring an entry's stated mechanism against the code. Process learning: the Cleanup Week **filed 32 🟤 items while closing 24** — closeouts and reviews are the inflow, and a written convention (derived counts) was broken four times by the branch after it was written.

### Week: July 13 – July 17, 2026 — 🟢 Normal week (24k AI-sort UX lead) — ✅ Complete, but **spilled to 2026-08-27** (all 5 groups shipped)

**Spillover**: through 2026-08-27 — G1 and G2 landed 2–4 days late (PR #64 Jul 20, PR #65 Jul 21), then a ~5-week availability gap, then G3 (PR #66, Aug 24 — merged on user direction, re-smoke round 2 not run), G4 (`5f17b88`, Aug 27, no PR) and G5 (`702b0c0`, Aug 27, no PR, a catch-up run) closed the plan 6 weeks after its Friday. No `**Spillover**` line was recorded at the time; archived here under its **true** header week. The Cleanup Week that fell due (~July 27–31) during this spillover is the reason the August 31 week was one.

**Result**: 21 SP quota-counted + 5 overhead, all delivered. **G1 🏆** AI-sort startup UX & incremental cache-load (PR #64 `d1b6cc5`) — determinate progress card, cached features served, real cancel; **real-24k smoke PASSED 2026-07-20** on a 20,929-file folder after a smoke-triggered **data-loss incident** (a 126 MB feature cache overwritten with 32 entries; restored from the user's `.bak`) was root-caused and fixed pre-merge (`6d97c55`, `7d279ff`). **G2** tournament-mode bug fixes (PR #65 `6a23f4d`) — the intermittent undo failure was `handleTournamentUndo` peeking `moveHistory` instead of `engine.history`; mouse-wheel guard; header auto-hide; 6-point user smoke PASSED. **G3** bulk-rate re-pair avoidance (PR #66 `592ba21`) — exact-pair suppression + fall-through; round-1 smoke found 2 real defects both fixed. **G4** strategic-doc refresh (`5f17b88`). **G5** Weekly Reviews catch-up (`702b0c0`) — 3 adopt / 1 pass / 1 propagate, REVIEW-QUEUE §4 created. Unit tests 434 → **513**; E2E 52 → **55**. Closed the _24k AI-sort smooth_ milestone (2026-07-20); v2.0 modularization promoted to the roadmap's Now column.

**Velocity learning**: 14 SP (G1+G2, design-heavy + real-24k smokes) in ~7 working days; the tail was availability, not effort. A plan whose delivery outruns its header by weeks silently skips the cadence-driven work that fell due in between — record the `**Spillover**` line as soon as the slip is known.

### Week: July 6 – July 10, 2026 — 🧹 Cleanup Week (2nd ever) — ✅ Complete (all 5 groups merged)

**Result**: The 2nd Cleanup Week (inverted quota; 21 SP quota-counted + 4 overhead). All five groups shipped, merging across PRs #59–#63. **CW-T** tournament correctness & hardening (PR #59 `7767092`; real-24k smoke PASSED). **CW-D** docs & CLAUDE.md hygiene (PR #60 `2bde549`). **CW-V** test & tooling backfill (PR #61 `4ba865a`). **CW-P** process & DX guardrails — automated pre-push E2E gate + Weekly-Reviews methodology (PR #63 `5e9acf4`). **WR** Weekly Reviews 2nd run (PR #62 `5a7e3e6`). Unit tests 411 → **434**; E2E 52/52 green.

**Velocity learning**: the ~8 SP non-mechanical tournament core ran below its nominal, while the ~13 SP mechanical 🟤 moved at cleanup speed.

### Week: June 22 – June 26, 2026 — 🟢 Normal perf week — ✅ Mostly complete (spilled to June 30)

**Result**: A 19 SP (quota-counted) performance push. Four of five groups shipped, spilling ~4 days past Friday: **P2** tournament large-folder perf (PR #55, June 25), **P3** feature-extraction timing → pure-lazy (PR #56, June 26), **WR** Weekly Reviews first run (PR #57, June 29), **T1** tournament exit affordances (PR #58, June 30). Unit tests 381 → **389**. **Group P1 (sort-perf PR2 + PR3) did NOT ship** — PR3 shipped in July (PR #64), PR2 remains open.

**Velocity learning**: ~14 SP quota-counted actually shipped in-window; design-heavy work runs below the nominal once diagnosis + review + real-folder-smoke overhead is counted.

### Week: June 15 – June 19, 2026 — 🧹 Cleanup Week (1st ever) — ✅ Complete (shipped on time)

**Result**: All five groups (CW-1…CW-5) delivered at the 24 SP target, on schedule. Six PRs merged (#47–#52). Unit 310 → **345**; E2E returned to green (42/43 → 48/48).

### Week: June 1 – June 5, 2026 — ✅ Complete (ran long: finished 2026-06-11)

All 5 groups delivered (30 SP planned; consumed 9 working days). Seven PRs merged (#40–#46). Unit 244 → 297.

### Week: May 11 – May 15, 2026 — ✅ Complete

All 6 groups delivered (25 SP). Tournament Mode (Groups E + F) shipped 2026-05-25 with a polish pass 2026-05-26.

### Week: April 13 – April 17, 2026 — ✅ Complete

All 6 groups delivered, 25 SP. See `docs/archive/plans/` and `docs/planning/DONE.md`.
