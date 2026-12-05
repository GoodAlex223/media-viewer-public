# Weekly Plan

**Week**: Monday December 7 – Friday December 11, 2026
**Created**: 2026-12-03
**Sources**: MILESTONES.md, ROADMAP.md and GOALS.md (`Last Updated` 2026-11-18, 11-14 and 11-14 before this pass; each gets a status edit in it, see Notes → Strategic docs; all three inside the 2-month clock that runs from 2026-10-27), BACKLOG.md (📌 Process Rules; the 🔵 pool with the 2026-11-30 and 2026-12-03 intakes; 🟡, the owed `CLAUDE.md` audit; 🟤 through [2026-12-03]; before this pass's three reaps 62 🔵, 5 🟡 and 435 🟤 entries are open), TODO.md (four open 🟠: the E2E windows, and the three AI-sort entries of 2026-11-30; § Spawned Tasks, four open rows), git log (this repository starts at `5b677c93`, 2026-12-03; the weeks before it were read from the archive repository: the rating-data tail's merge `c1fe162` and closeout `a3f6492`, the intakes `16d77f3` and `402dce1`, the AI Pro requests `4a87e6a`, and the public-repo plan through `61f46a3`), previous WEEKLY.md (Nov 23–27, one of four groups delivered, archived below), REVIEW-QUEUE.md (§§1–5; last run 2026-11-17; two trials pending), `docs/ai-pro/` (two requests open; no sitting has run). Live-config drift check: N/A — this repo keeps no live-config sync. OWNER-QUEUE.md: absent.
**Cleanup Week?**: **No — a normal week.** Cleanup Week #6 was Nov 23–27 (its lead group delivered, the rest carried), and #7 falls due Dec 14–18 by the ~3-week cadence. The 🟤-size trigger fires as it has for months (435 open, measured 2026-12-03), so the cadence governs.
**Context**: Roadmap phase _v2 — modules and redesign_; next milestone _v2 pilot (P1a + P1b)_, early January 2027 (soft), with P1a done and P1b a week behind its Nov 30 slot. This week's agreed theme is **"the pilot's second half"**: P1b moves the similarity sort out of the renderer into the first real module, with no change in behaviour, and is the challenge (🏆 G1); two things land before its first push, the E2E windows leaving your screen and the line ceiling counting `core/` (G2); Weekly Reviews, not run since 2026-11-17, close the week (G3). **Sized to the recent pace** (user-confirmed): 15 quota-counted SP, 20 with overhead. **Written Thursday 2026-12-03 for next week**; Fri–Sun Dec 4–6 go to P1b's plan, which is prep, not delivery.

---

## Parallel Work

- **Auto-deploy: no** (Electron desktop app; a single `main` trunk with no production branch; no `.github/` directory and no deploy step — GOALS § Constraints "No CI service"). No Deploy Window group.
- **Pre-week prep (Fri–Sun Dec 4–6)**: G1's plan (Opus · `xhigh`), from the spec's § 12.1 and § 14. It names every test file the move rewires and decides whether P1b is one PR or two. Nothing merges before the header Monday.
- **Order on the shared files**: G2 runs in its own worktree, because its measurements take the whole suite several times (18.2 min a run under load at 276 tests on 2026-11-17; the suite is 295 tests now) while P1b is built in the main checkout. A fresh worktree needs `npm ci` before its first commit, and on this machine `git worktree remove` leaves files behind (scan for junctions, then delete the rest). **G2 merges before P1b's first push**, so that push runs hidden and is counted with `core/`; P1b's branch merges `main` before it. _Changed for P1b's PR 1 (user, 2026-12-04): it pushes before G2 (Notes → Order change)._ Both groups edit `CLAUDE.md` (G2: the E2E notes and the pre-push sentence; G1: the similarity rules move out).
- **User-in-the-loop steps** (part of their groups; listed here so they are visible in one place):
  - **G2 (before its plan)**: the combined ceiling's starting value, asked with the number measured that day (11,674 + 709 = 12,383 on 2026-12-03; 11,524 + 1,539 = 13,063 with P1b's PR 1, 2026-12-04). Any later raise is asked first.
  - **G2 (Mon)**: which window option to adopt, if the measurements leave more than one green.
  - **G1 (Sun–Mon)**: the plan's approval. **(Thu)**: the review's depth, `max` or `xhigh`, asked before the review session starts. **(before the merge)**: baseline timings on today's `main` for startup, navigation and a similarity sort, wherever `media-viewer-perf.log` does not already hold them. **(after the merge)**: your 24k smoke, recorded against that baseline as counts and timings only (spec § 15).
  - **G3 (Fri)**: the run's rulings, as every week; `/skill-doctor` is interactive (it opens the `/plugin` Stats tab), so the trial runs with you in the session.
- **AI Pro requests**: two are open in `docs/ai-pro/`, the Fetch downloader research (a Gemini Deep Research report) and the near-duplicate threshold notebook (Colab). No sitting has run: the hub's `sittings/` folder held only its templates on 2026-12-03. A kept result is picked up at the next planning pass or when its task starts, and each claim is checked at its source first. Neither blocks this week: Fetch's research gates P3b's plan, and the notebook serves P4c.
- **Next week (Dec 14–18)**: Cleanup Week #7, due by cadence. Its carried candidates are the `CLAUDE.md` audit group (🟡 3 + 🟤 1.5) and the per-launch E2E profile with the parallel-workers spike (🟤 1.5 + 🔵 1.5), beside the 🟤 pool; its plan is written Thu–Fri Dec 10–11. The first normal week after it has two candidate leads, the AI-sort chain (TODO 🟠, starting with the ranking test on neutral ratings) and v2 P2; that pass decides.
- **User-side 24k smokes (optional, not gates)**: re-smoke round 2 for the bulk-rate re-pair fix (the archive's PR #66), still never run.

---

## Task Groups

### G1. v2 P1b, the `similarity` module `[solo]` 🔵 🏆 — v2 pilot — 10 SP

> **Fri–Sun Dec 4–6 for the plan (prep), Mon–Thu to build, Thu–Fri for review and merge.** The pilot's second half ([v2 spec](../superpowers/specs/2026-10-22-v2-modules-design.md) § 12.1 and § 14's P1b row): the similarity sort leaves the renderer and runs as the first real module, **with no change in behaviour**. **Moves in**: `handleSortBySimilarity` with its offer and Show path, the hashing glue still in the renderer, the sort worker and its cache IO, `similarity-sort.js`, and the sort button, algorithm picker and K setting, which keep their IDs in the host's header slot. **The host gains** the groups § 12.1 and § 14 list for P1b: sorting, `order.apply` (`offer`) and `restore`, `sorting.isRunning()`, `actions.isBusy()`, progress, shortcuts, `ui.sortMenu`, `media.decodeJxl`, and services with `uses`, with a thin core-provided `features` service so the CLIP sorter works from day one. **Done when** (§ 12.1): the four sorters run as registered sorters; `media-viewer.js` loses those clusters; the similarity tests keep their assertions and reach moved state through § 7.13; `tests/perceptual-hash.test.js` is rewired to the module's files; and your 24k smoke matches today's timings (§ 15). **Every phase's duties apply** (§ 14): net `wc -l media-viewer.js` ≤ 0 in the PR, under the ratchet G2 widens; the plan names each test file it rewires; a sweep of tests, comments and `CLAUDE.md` for every moved symbol; the similarity rules move from `CLAUDE.md` into `.claude/rules/similarity.md`, with the rule-loss check and a planted deletion; `docs/ARCHITECTURE.md` kept current; the spec and plan indexed in `docs/README.md`; and the BACKLOG entries it closes checked off at its closeout (§ 14's table names "Event-based cache invalidation" and "Extract ShortcutManager module", and gives "Migrate path-conditional CLAUDE.md content to path-scoped rules" its first module; the plan confirms each against today's code). **Plan inputs, read but not taken on as scope**: 🟤 [2026-11-14] "Measure the module store's cost at P1b's scale" and "P1a cleanups the review left unverified", and 🔵 [2026-10-25] "The similarity sort's graph-build phase is now the long part of a cold run", which the module owns once it lands. **Size**: ~10 SP is the spec's nominal figure and the week's weakest number (Notes → Risks). If the plan finds two PRs, the first lands this week and the second leads the next plan.
> **Model:** start Opus · `high` (the 8+ SP row: edge cases likely across many files); `xhigh` to write the plan (deeper reasoning) → execute Opus · `medium`, Sonnet · `medium` for the steps the plan spells out; review deep (`max`, or `xhigh` if the week is tight: your call, asked before the review session starts), in a separate session — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [ ] **v2 P1b: the similarity sort runs as the `similarity` module, with no change in behaviour** — per the v2 spec § 12.1 and § 14. `media-viewer.js` (the similarity clusters), a new `modules/similarity/` (taking `similarity-sort.js`, the sort worker, and the hash pool and workers), `core/` (the host groups), the similarity unit and E2E tests, `.claude/rules/`, `CLAUDE.md`, `docs/ARCHITECTURE.md` (10) — v2 spec § 14 ← 🔵 [2026-10-22] v2 modules brainstorm; ROADMAP "Next"

### G2. Before P1b's first push `[batch]` 🔵 🟤 — push gate — 5 SP

> **Monday, in its own worktree; it merges before P1b's first push.** Both members change what a `git push` runs, and P1b will push many times. **The windows leave your screen** — the TODO 🟠 item you reported on 2026-11-11 and again on 2026-11-17, carried from Cleanup Week #6. Measure before choosing: run the whole suite (295 tests in 33 files) under each option the item lists — a test-only env var that creates the window hidden (`show: false`), and `showInactive()` or an off-screen window — and record pass counts and wall time against today's visible run. A hidden window throttles timers and may pause video, so the chosen option must keep the suite green **and still able to fail**: plant a failing assertion in one visibility-sensitive test under it and see it fail. `npm start` keeps today's visible window; only `launchApp()` sets the variable. **The ceiling counts `core/` too** — 🟤 [2026-10-30]: GOALS G-7's target is the renderer plus `core/*.js`, but the ratchet counts only `media-viewer.js`, so code moved into `core/` leaves the count without shrinking anything. P1b is the first PR that can do that, hence the order. **Its starting value is your ruling, asked before the group's plan with the number measured that day**: 11,674 + 709 = 12,383 on 2026-12-03, 438 over G-7's soft 11,945. Any later raise is asked first, as since 2026-11-14. The pre-push hook is a safety gate, so the widened count ships with tests that show both refusals firing (a branch over the ceiling, and a push to `main` under it) and a planted over-ceiling `core/` file. **Not in this group**: the per-launch profile and the parallel-workers spike, which move to Cleanup Week #7 (Notes → Carry-forward).
> **Model:** start Opus · `medium` (the 5–7 SP row: real design uncertainty in which window option holds the suite green; both members change a push gate, which is safety-critical); `high` to write the plan → execute Sonnet · `medium` for the helper and script changes, `high` for the whole-suite measurements (verification matters); review thorough (`high`), bumped one level for the hook → `xhigh` — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [ ] **Run the E2E suite without windows popping up on the user's screen** — per TODO 🟠 [2026-11-18]: the chosen option, measured against the whole suite, with a planted failure showing the suite can still fail under it. `main.js:~188-203` (`createWindow`), `tests/e2e/helpers/electron-app.js:~66-103` (`launchApp`), `CLAUDE.md` (the E2E notes) (3) — TODO 🟠 ← 🔵 [2026-11-11] manual testing
- [ ] **Extend the line ceiling to "the renderer plus `core/*.js`"** — per 🟤 [2026-10-30]: the count, the ceiling file's starting value (your ruling) and tests for both refusals. `scripts/check-line-ratchet.js`, `scripts/renderer-line-ceiling.txt`, `tests/check-line-ratchet*.test.js`, `CLAUDE.md` (the pre-push sentence), `docs/planning/GOALS.md` (2) — 🟤 [2026-10-30] G2 closeout

### G3. Weekly Reviews `[batch]` ⚪ Overhead — research / process — 5 SP

> Read [REVIEW-QUEUE.md](REVIEW-QUEUE.md) first. **Window ≈ 3.5 weeks** (last run 2026-11-17; the Nov 23–27 run never happened). **Order**: § 5 first — the recurring plugin context-cost read-out, due in each Cleanup Week and missed with #6's run (last 2026-11-06), with its built-in-plugins line for the first time, and the `/skill-doctor` trial beside it (🟤 [2026-11-17]; its trial row's steps, starting with a verbatim re-read of the skills doc's § _Find unused skills_). The run also records two changed vehicles in § 5's Trial log, as new dated rows: `/skill-doctor` runs here, not in Cleanup Week #6, and the instruction-bloat pass moves with the audit to Cleanup Week #7. Then §§1–4; §1 diffs plugin names from the baselines the 2026-11-17 run recorded. Through a PR, as the last runs were.
> **Model:** Opus · `medium`, named directly because ⚪ overhead fits no row of the § 1.0 table: research and verdicts, with each claim checked against its primary source; Sonnet · `medium` is enough for the routine sourcing searches.

- [ ] **Recurring read-out + the `/skill-doctor` trial** — per REVIEW-QUEUE § 5 and 🟤 [2026-11-17] "Trial: `/skill-doctor` beside the recurring read-out, in Cleanup Week #6"; the trial's read-out row goes in § 5's Trial log. (inside the 5)
- [ ] **Plugins (2 SP)** — two independent tops: official catalog + wider internet, each with `source:`.
- [ ] **Claude best-practices (1 SP)** — a fresh check against the parked list.
- [ ] **Non-Claude AI best-practices (1 SP)** — the same, for AI models and tools other than Claude.
- [ ] **Cross-project propagation (1 SP)** — outbound: what shipped since 2026-11-17 (the rating-data tail, merge `c1fe162`; the public-repo move; this week's merged groups) and the memory files changed since then, at the high bar. **Two hand-off candidates found at this planning pass**, both for `claude-code-universal-config`: (1) its weekly-planning prompt tells the run to "announce the classification first" and calls a weekly plan "bounded", but the installed brainstorming skill (superpowers 7.0.0) has no classification step: it opens with a skip offer and one open question, then picks a size (a side agent's note, 2026-12-03); (2) `~/.claude/WORKFLOW.md` § 1.0's lineup block (verified 2026-10-08) names Fable 5.1, while the 2026-12-03 planning session ran on Fable 5.2 by its harness, which is that block's own revisit trigger. Inbound: new sibling rows naming this repo; and the status of the four open TODO § Spawned Tasks rows (the three hand-offs of 2026-11-17, the Telegram review for `media_parser`).

---

## Daily Schedule

### Before the week: Friday–Sunday, December 4–6 — P1b's plan (prep, not delivery)

- **[G1](#g1-v2-p1b-the-similarity-module-solo----v2-pilot--10-sp)** 🔵 🏆 — the plan (Opus · `xhigh`): the phases, each test file the move rewires, and one PR or two.

### Monday, December 7 — The push gate first; P1b starts

> G2 first: every push after it merges runs hidden and is counted with `core/`.

- **[G2](#g2-before-p1bs-first-push-batch----push-gate--5-sp)** 🔵 🟤 — the window options measured against the whole suite (the runs go in the background, in its worktree), the planted failure, the widened ceiling; review; merge (it may run into Tuesday morning).
- **[G1](#g1-v2-p1b-the-similarity-module-solo----v2-pilot--10-sp)** 🔵 🏆 — the plan's first phase, locally, with no push before G2 merges (part 1 of 4).

**Daily total**: ~6.5 SP (G2's suite runs are background time)

### Tuesday, December 8 — The move

- **[G1](#g1-v2-p1b-the-similarity-module-solo----v2-pilot--10-sp)** 🔵 🏆 — the host groups and the move itself (part 2 of 4).

**Daily total**: ~3 SP

### Wednesday, December 9 — The move, and the tests it rewires

- **[G1](#g1-v2-p1b-the-similarity-module-solo----v2-pilot--10-sp)** 🔵 🏆 — the rest of the move; the similarity tests reach moved state through § 7.13 with their assertions unchanged (part 3 of 4).

**Daily total**: ~3 SP

### Thursday, December 10 — The rules move; the review opens

- **[G1](#g1-v2-p1b-the-similarity-module-solo----v2-pilot--10-sp)** 🔵 🏆 — the similarity rules into `.claude/rules/similarity.md` with the rule-loss check, the docs, the first push; the review opens in a separate session, asked first (part 4 of 4).
- The planning pass for Dec 14–18 (Cleanup Week #7) is due Thursday or Friday, outside this week's SP.

**Daily total**: ~2.5 SP + review

### Friday, December 11 — Weekly Reviews; P1b lands

- **[G3](#g3-weekly-reviews-batch--overhead--research--process--5-sp)** ⚪ — § 5's read-out and the `/skill-doctor` trial, then §§1–4; the PR.
- **[G1](#g1-v2-p1b-the-similarity-module-solo----v2-pilot--10-sp)** 🔵 🏆 — review rounds; merge; your 24k smoke after it.
- Buffer for review rounds. Closeout per group, **after its merge**: Summary-Table Status → `✅ <merge-SHA>`, the group's Daily-Schedule rows, and every BACKLOG/TODO entry it closed — in the closeout commit.

**Daily total**: ~5 overhead + review rounds

---

## Summary Table

| ID  | Group                                         | Domain             | Source                  | Tasks | Total SP | Day                      | Status     |
| --- | --------------------------------------------- | ------------------ | ----------------------- | ----- | -------- | ------------------------ | ---------- |
| G1  | v2 P1b, the `similarity` module `[solo]` 🏆   | v2 pilot           | 🔵 User                 | 1     | 10       | Mon–Thu (review Thu–Fri) | ◐ PR 1 merged `bbb91f4`; PR 2 in progress |
| G2  | Before P1b's first push `[batch]`             | Push gate          | 🔵 User 3 · 🟤 Auto 2   | 2     | 5        | Mon                      | ☐ Planned  |
| G3  | Weekly Reviews `[batch]`                      | Research / process | ⚪ Overhead             | 5     | 5        | Fri                      | ☐ Planned  |
|     | **Total (quota-counted)**                     |                    |                         | **3** | **15**   |                          |            |
|     | **Total (incl. ⚪ overhead)**                 |                    |                         | **8** | **20**   |                          |            |

_Source legend: 🔵 User · 🟡 Ops · 🟤 Auto · ⚪ Overhead (exempt from the quota denominator)._
_Status cell on completion: `✅ <merge-SHA>`, the merge commit on `main` — never a bare `✅`, and no longer "PR #N": the public repository restarted PR numbers, which collide with the archive's #1–#104 ([PROJECT.md § Repository](../../PROJECT.md#repository)). Flip it in the closeout commit, which runs after the merge, together with the group's Daily-Schedule rows and every BACKLOG/TODO entry the group closed._

---

## Notes

- **Theme (user, 2026-12-03): A, "the pilot's second half"**, as recommended, over B, "a measurably better AI sort" (the three TODO 🟠 entries of 2026-11-30: the ranking test on neutral ratings, then A1 with the 14 metadata dims left out of training, shipped only if it passes), and C, "clear the decks" (Cleanup Week #6's three undelivered groups as planned, the ceiling, and one small 🔵 fix). A matches the 2026-10-28 ruling on a normal week's 🔵 share: about 12 SP for v2 (P1b's 10, with the ratchet's 2-SP 🟤 extension beside it) and about 5 outside it (the windows, 3). B's chain is a candidate lead for the first normal week after Cleanup Week #7; that pass decides.
- **Dates (user, 2026-12-03).** The header is next week, Dec 7–11, written Thursday 2026-12-03: the dates were left blank, and from Thursday on the rule plans the next week. Fri–Sun Dec 4–6 go to P1b's plan (prep).
- **Sizing (user-confirmed, 2026-12-03): to the recent pace.** 15 quota-counted SP + 5 overhead, ~3–4 SP a day. Measured: Nov 11–22 delivered about 26 SP of planned scope and 5 of overhead over ten working days (P1a 9, the compare move ~5, Weekly Reviews 5, the data tail 7 as planned and larger by its five review rounds). From Nov 23 to Dec 3 the only delivery was the off-plan public-repo move.
- **Carry-forward (user-approved, 2026-12-03).** Cleanup Week #6 left three groups undelivered. **In this week**: the hidden windows (G2; the first part of its G1) and Weekly Reviews (G3). **Moved to Cleanup Week #7 (Dec 14–18)**, a deviation from the carry-forward-first rule, each with its reason: (1) the per-launch profile and the parallel-workers spike (3 SP), because the spike's bar of three green full runs per worker count can run long, and it edits the E2E helpers that P1b's test rewiring touches; (2) the audit group (4.5 SP), because P1b moves the similarity rules out of `CLAUDE.md` first, and an audit before it would trim bullets about to move. The bloat-pass trial and the rules-file size warning go with the audit; the warning stays there although spec § 14 lists it under P1b, because both change `scripts/check-claude-md-size.js`. `CLAUDE.md` is 76,132 bytes (2026-12-03), 8,868 under its 85,000 warning.
- **Not scheduled from TODO**: the three 🟠 AI-sort entries (theme B above). Each has a dated note there.
- **Overrun rule.** If P1b has not merged by Sunday Dec 13, the end of the grace, add the `**Spillover**` line then, not later; its tail leads the next plan, and Cleanup Week #7 is planned around it, not skipped. **Never trade away** P1b's exit bar to land it sooner: the same assertions, a renderer no longer than it started, and the smoke's timings. If no window option keeps the suite green by Tuesday, G2 ships the ceiling alone, and the windows item returns to TODO with its measurements.
- **Risks.** (1) P1b's ~10 SP: the ZoomManager extraction moved 416 lines and ran ~8 SP against 5, with four review rounds; P1b moves roughly 1,500 lines by the spec's ranges and adds host API groups. (2) The early-January pilot date now rests on P1b running near its estimate, with Cleanup Week #7 due in between (MILESTONES → Risks). (3) A hidden window can change visibility- or focus-dependent tests; G2's planted failure is the gate on whichever option it picks. (4) The widened ceiling changes a safety gate days before the PR that most depends on it; its tests must show both refusals firing. (5) P1a's review took five rounds, so P1b's may run past Friday.
- **Order change (user, 2026-12-04).** P1b's PR 1 (the host: five `core/` files and the host groups) pushes now, before G2, as the usual cycle: push, review in a separate chat, merge. The plan ran ahead of the week, so this also lands before the header Monday. Skipping G2 for PR 1 costs two things: its push runs the E2E suite with visible windows, and the push check counts only `media-viewer.js` (11,674 → 11,524), not `core/` (combined 12,383 → 13,063, stated in the PR). G2 is unchanged, its own task with its own plan, and its starting value is still asked with that day's count. PR 2 (the move) continues P1b's plan with no new design, and G1 closes out once, after PR 2 merges.
- **Branch / PR shape.** Three branches (G1–G3), each through a PR on `GoodAlex223/media-viewer-public`; G2's in its own worktree. A merged PR is cited by its merge commit.
- **Strategic docs.** Status edits in this pass, not a refresh. MILESTONES: P1b's schedule, and the Health Summary, which listed the pilot as not started while its status read In Progress. GOALS: G-7's current count (11,674 lines, and 12,383 with `core/*.js`, 438 over the 11,945 target) and the constraint row. ROADMAP: P1b's schedule, the renderer count, and the small-tasks list (the research harness ran on 2026-11-06 with the outcome _wait_; A1 is now a chain in TODO). PROJECT.md: its renderer count read 11,544. The 2-month clock runs from 2026-10-27, so a refresh is due around 2026-12-27; the plan for the week that holds that date carries it.
- **Reaps — nominated in the brainstorm, user-approved and executed 2026-12-03** (entry bodies deleted, tombstone rows in Rejected Ideas):
    1. 🔵 [2026-10-30] _"Remove the local profile path from the repo's git history"_ (user-relayed) — its premise is gone: the public repository starts at a commit with no earlier history, the old one is private for good, and no tracked file holds the path (`git grep` for its path forms: 0 files).
    2. 🟤 [2026-10-27] _"Remove the user's local profile paths and real folder names from the live docs, and add a check that stops new ones"_ — delivered or carried: the paths went on 2026-10-30 and 2026-12-03 and the folder names on 2026-12-03 (the public-repo plan's record; the names are written nowhere to grep for). Its check lives on as 🟤 [2026-10-30] "Flag profile paths in staged text at pre-commit", which now holds its design notes and the 2026-10-30 ruling on redacting frozen docs.
    3. 🟤 [2026-11-03] _"A refused toast Remove still closes the toast"_ — delivered by the rating-data tail's first review round (`e467f1e`) and never checked off: a refused Remove returns `false` and the toast stays.
- **Considered, not reaped**: 🟤 "Three atomic-write IPC handlers share one fixed `.tmp` path" (the tournament writer is fixed, and the entry already says so; the model-cache and feature-cache writers still use a fixed `.tmp`); 🟤 "`docs/ARCHITECTURE.md` names two things the code no longer has" (still true, lines 67 and 218); 🟡 "Add a pre-commit secret guard (or gitleaks)…" (its gitleaks tier is open by design). Not re-nominated: 🟤 "Check for git 2.38 or newer…" (declined 2026-11-18; no new evidence).
- _Brainstorm sanity-checks (user-in-the-loop, 2026-12-03): week dates confirmed as Mon Dec 7 – Fri Dec 11, 2026, written Thursday 12-03 by the clock (git: last commit `dee0ff7` today; the dates were blank, so Thursday plans the next week); the previous plan (Nov 23–27) delivered **one of four groups**: G2 merged Sun 11-22, **before** its header Monday, and G1, G3 and G4 never started (carried, not spilled); **Nov 30 – Dec 4 went unplanned** (recorded in the archive below); fell due meanwhile: P1b's start, the `core/` ceiling and two Weekly Reviews runs; velocity ~3 SP a day on working days (Nov 11–22) and 7 planned SP in the two weeks since → 15 + 5, agreed; Cleanup Week #7 **not due** (Dec 14–18 by cadence); quotas satisfiable (🔵 87%); three reap nominations put in-dialogue, all approved and executed; owner queue N/A (no OWNER-QUEUE.md); AI Pro pick-up: nothing to collect (no sitting has run)._

### Quota Check

- 🔵 **User-Flagged SP**: 13 / 15 (**87%**) — ✅ ≥50% (G1's 10: v2 P1b, scheduled straight from the user-approved spec, as P1a was; G2's windows, 3: a TODO 🟠 carry-forward counted against its origin section, 🔵).
- 🟡 **Operational SP**: 0 / 15 (**0%**) — ✅ ≤25% (the audit moved to Cleanup Week #7).
- 🟤 **Auto-Generated SP**: 2 / 15 (**13%**), in **1 group** (G2's ceiling member) — ✅ ≤25% and ≤1 group.
- **Minimum group size**: ✅ every group is ≥2 SP, and there is no solo 2-SP group (the 2-SP ceiling is batched into G2).
- **Daily capacity**: ~2.5–6.5 SP a day; Monday's 6.5 holds G2's background suite runs.
- **Cleanup Week status**: **normal** (the 7th falls due Dec 14–18).
- **Last Cleanup Week**: November 23–27, 2026 (the 6th; one group of four delivered, the rest carried).
- **Compliance**: ✅ all quotas met. ⚠️ One deviation outside the quotas: two carried groups move to Cleanup Week #7 instead of leading this week (Notes → Carry-forward; user-approved).
- _Denominator note_: Y = total quota-counted SP (15) — the exempt ⚪ Overhead Weekly Reviews batch (G3, 5 SP) is excluded; 20 incl. overhead. No Deploy Window (auto-deploy: no). No owner queue (no OWNER-QUEUE.md).

---

## Weekly Challenge 🏆

**v2 P1b, the `similarity` module** (Group G1, Mon–Fri, with its plan written Dec 4–6).

**Why this one**: it is the user-flagged lead and the pilot's proof. P1a built a module host with nothing in it; P1b is the first real feature to cross that boundary, and every later extraction (`ai-sort`, `tournament`) copies what it settles. The stretch is the bar, not the size: the similarity tests keep their assertions, the renderer ends shorter than it started under a ratchet that now counts `core/` too, and the sort's timings on your real folder match today's.

---

## Previous Week Summary

### Week: November 23 – November 27, 2026 — 🧹 Cleanup Week (6th) — ⚠️ One of four groups delivered; three carried

**Early**: G2 (the rating-data tail) merged on 2026-11-22, a Sunday, **before** the header Monday: the plan was written on Wednesday 11-18, and its Thu–Fri prep days became the build (Nov 19–22). **Not delivered**: G1 (E2E off your screen, then side by side, 6 SP), G3 (the `CLAUDE.md` audit and the rules files' size warning, 4.5 SP) and G4 (Weekly Reviews, 5 SP) never started; the archive holds no commit between 2026-11-22 and 2026-11-30. No `**Spillover**` line was recorded, since nothing was in flight to spill: the groups are carried into the Dec 7–11 plan and Cleanup Week #7 instead. **Not planned**: Nov 30 – Dec 4 — no plan; it held two manual-testing intakes (`16d77f3` on 11-30, `402dce1` on 12-03), two AI Pro requests (`4a87e6a`) and the off-plan move to a public repository without history (2026-12-03, no PR, public root `5b677c93`). P1b, slated for that week, did not start. Archived under its **true** header week.

**Result**: 17.5 SP quota-counted planned + 5 overhead; 7 planned SP delivered. **G2 🏆** the rating-data tail (the archive's PR #104, merge `c1fe162`): six held-back file- and rating-safety bugs, each RED on `main` first; five review rounds (13, 13, 8, 5, then 0 items) and an owner-ruled refusal after the close-out; `media-viewer.js` 11,569 → 11,674 in six approved raises. A history rewrite ran in the middle (2026-11-19), and on 2026-12-03 work moved to the public repository `media-viewer-public`, which starts from one commit. Test deltas in [DONE.md](DONE.md), not restated here.

**Velocity learning**: the lead ran in the prep days (four days, five review rounds, on a 7-SP estimate), and the header week itself had no commits: a week sized 17.5 + 5 delivered 7. Process learning: groups that never start leave no trace of their own (no commit, so no gate fires), so the next planning pass is the only place the miss is recorded; two Weekly Reviews runs and the recurring context-cost read-out fell out with them.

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
