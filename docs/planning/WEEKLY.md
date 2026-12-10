# Weekly Plan

**Week**: Monday December 14 – Friday December 18, 2026
**Created**: 2026-12-09
**Sources**: MILESTONES.md, ROADMAP.md and GOALS.md (`Last Updated` 2026-12-06 by P1b's closeout, after the v2 pilot completed; current, so this pass makes no status edit; the 2-month clock that runs from 2026-10-27 falls due about 2026-12-27, see Notes → Strategic docs), BACKLOG.md (📌 Process Rules; 🟤 through [2026-12-08]; 🟡, the owed `CLAUDE.md` audit; 🔵 [2026-10-26]'s parallel-workers option; before this pass's three reaps 60 🔵, 5 🟡 and 438 🟤 entries are open), TODO.md (three open 🟠, the AI-sort chain, not scheduled; § Spawned Tasks, five open rows), git log (this repository from `5b677c93`: the merges `bbb91f4`, `fa24bad`, `6cb8182` and `c0dcf5b`, and their closeouts through `8dadc68`; the archive repository's last commits, through `61f46a3`, were read at the previous pass), previous WEEKLY.md (Dec 7–11, all three groups merged by Tuesday Dec 8, archived below), REVIEW-QUEUE.md (§§1–5; last run 2026-12-08; two trials outstanding, both vehicled to this week), `docs/ai-pro/` (two requests open; no sitting has run). Live-config drift check: N/A — this repo keeps no live-config sync. OWNER-QUEUE.md: absent.
**Cleanup Week?**: **Yes — 🧹 CLEANUP WEEK #7.** The quota **inverts**: 🟤 Auto-Generated is the majority, the ≤1-group and ≤25% 🟤 caps are suspended, 🟡 stays ≤25%, and 🔵 is limited to one sanctioned exception (G1's parallel-workers spike, 1.5 SP). #7 falls due by the ~3-week cadence (#6 was Nov 23–27). The 🟤-size trigger fires too: 438 🟤 entries are open (measured 2026-12-09, before this pass's reaps).
**Context**: Roadmap phase _v2 — modules and redesign_; the v2 pilot is complete (2026-12-06), and the next milestone is _v2 complete_, about May 2027 (soft). This week's agreed theme is **"a faster, steadier push"**: the E2E suite gets one profile per launch and the fixes for the flakes that load trips, then tries running side by side, so the ~12-minute push wait shrinks (🏆 G1, started early on Dec 9–11); the push gate's and the tooling's small fixes follow (G2), then small app fixes (G4, the first to drop), the owed `CLAUDE.md` audit (G3) and Weekly Reviews (G5). **Sized to the measured pace** (user-confirmed): 15 quota-counted SP, 20 with overhead. **Written Wednesday 2026-12-09 for next week**; Wed–Fri Dec 9–11 start G1 early (user ruling).

---

## Parallel Work

- **Auto-deploy: no** (Electron desktop app; a single `main` trunk with no production branch; no `.github/` directory and no deploy step — GOALS § Constraints "No CI service"). No Deploy Window group.
- **Early start (Wed–Fri Dec 9–11, user ruling 2026-12-09)**: G1's plan, its per-launch profile and the flakes, before the header Monday, as the prep days of the last three plans became their leads' build (P1a, the rating-data tail, P1b). Delivery before Monday is recorded as early, not as another week's.
- **Order on the shared files**: G1 and G2 both change what a push runs (G1 the E2E helpers and `playwright.config.js`; G2 the line ratchet and the secret scan), so G2's branch merges `main` after G1 merges. G1, G2 and G3 all edit `CLAUDE.md`; G3 runs after the other two merge, so the audit trims the final text. G4 edits `media-viewer.js`: net lines ≤ 0 under both ceilings, and any raise is asked first, with the number.
- **Worktrees**: a whole-suite run takes about 12 minutes at one worker (306 tests in 35 files, `npx playwright test --list`, 2026-12-09). Run G1's measurements in a worktree when another group is built in the main checkout at the same time. A fresh worktree needs `npm ci` before its first commit, and on this machine `git worktree remove` leaves files behind (scan for junctions, then delete the rest).
- **The `REVIEW.md` trial (user ruling 2026-12-09: run it)**: G1's PR is its first vehicle, one commit reviewed twice at the same level below `max` (BACKLOG 🟤 [2026-12-08], steps 1–6). Before the first review, Claude Code is updated to 2.1.333 or later on the host that runs both reviews; the version pinned for rating_bot's unattended night runs is not raised (the entry's constraint). A second vehicle, if the bar calls for one, is the next code PR (G2). The trial never shares a session with G3's bloat-pass trial. **Ended 2026-12-10: `drop`** (user ruling, ahead of the bar; [REVIEW-QUEUE.md](REVIEW-QUEUE.md) § 5, row of 2026-12-10): PR #7 (`c6a134c`) took the file off `main`, so there is no second vehicle.
- **User-in-the-loop steps** (part of their groups; listed here so they are visible in one place):
  - **G1 (Dec 9–11)**: the plan's approval. **(before its review)**: Claude Code updated; the review's level (`xhigh` as planned, or lower), asked with the diff's size, since the `REVIEW.md` trial runs one extra review at that level. **(Mon)**: the worker count to adopt, if more than one passes the bar.
  - **G2**: the rule for root-level renderer files (count them by name, or require new renderer code to land in `core/` or `modules/`), asked before the plan; any ceiling change, asked first.
  - **G4**: any line-ceiling raise, asked with the number.
  - **G3**: your sign-off on each rule the bloat pass would delete (its class d); the re-set `BYTE_TRIGGER`.
  - **G5 (Fri)**: the run's rulings, as every week.
- **AI Pro requests**: two are open in `docs/ai-pro/`, the Fetch downloader research (a Gemini Deep Research report) and the near-duplicate threshold notebook (Colab). No sitting has run (`sittings/` held only its templates at the last pass). Neither blocks this week: Fetch's research gates P3b's plan, and the notebook serves P4c.
- **Next week (Dec 21–25)**: a normal week, with Christmas in it. Its plan is written Thu–Fri Dec 17–18 and carries the strategic-doc refresh (Notes → Strategic docs). Its candidate leads are the AI-sort chain (TODO 🟠, starting with the ranking test on neutral ratings) and v2 P2; that pass decides.
- **User-side 24k smokes (optional, not gates)**: re-smoke round 2 for the bulk-rate re-pair fix (the archive's PR #66), still never run.

---

## Task Groups

### G1. E2E: one profile per launch, then side by side `[batch]` 🟤 🔵 🏆 — push gate — 5 SP

> **Wed–Fri Dec 9–11 early (the plan, the per-launch profile, the flakes), Mon Dec 14 for the spike's runs, then review and merge, which may run into Tuesday morning.** The pre-push E2E run takes about 12 minutes on every push that touches app code (your report of 2026-10-26, re-reported 2026-11-18 as "so long"); the windows already left your screen (Dec 7–11's G2). **First, one profile per launch**: `launchApp()` gives each launch its own temp `MV_USER_DATA_DIR`, removed in `closeApp()`, so localStorage and session logs stop leaking between tests and between runs. It ships whether or not the spike is adopted, and the per-file clears it makes redundant go only once the suite passes without them. Check where `app.getPath('logs')` lands under a moved profile: member 7's probe reads the newest session log in a folder every launch shares. **Then the flakes that load trips**, each reproduced first, or its non-reproduction recorded, never fixed blind; `closeApp`'s error-box read gets a time limit. **Then the spike**: `workers: N` in `playwright.config.js` (16 cores here), with wall time at each count tried against today's one-worker run. **Adoption bar** (the 2026-11-18 ruling, unchanged): three full-suite runs in a row green at the chosen count, and a planted failing assertion still fails under it; failing the bar leaves `workers: 1`, and the measured reason goes in the 🔵 entry. **Not in this group**: options 3–4 of that entry (fewer launches; CI).
> **Model:** start Opus · `medium` (the 5–7 SP row: real design uncertainty in whether the suite holds side by side); `high` to write the plan (edge cases likely: state shared across launches) → execute Sonnet · `medium` for the helper changes, `high` for the whole-suite measurements (verification matters); review thorough (`high`), bumped one level for the push gate → `xhigh`, run twice on one commit for the `REVIEW.md` trial — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [x] **One temp profile per E2E launch** — per 🟤 [2026-09-21] "E2E `launchApp()` sets no `userDataDir`, so localStorage persists across tests AND across whole runs in the real app profile", which also closes 🟤 [2026-10-05] "Isolate E2E runs' `userData` explicitly" (checked at the closeout). `tests/e2e/helpers/electron-app.js` (`launchApp`, `closeApp`), `tests/e2e/compare-mode.test.js`, `tests/e2e/rating.test.js`, `CLAUDE.md` (§ Testing (E2E)) (1.5) — 🟤 [2026-09-21] G3 closeout
- [x] **The load flakes** — per 🟤 [2026-12-07] "`rating-data-safety.test.js` member 7 fails in some whole-suite runs" and 🟤 [2026-11-17] "Two E2E tests flaked under load on a pre-push run" (the JXL animated-canvas poll, `check-e2e-needed.test.js`'s git `beforeAll`, and `modules.test.js`'s Restart toggle from its 2026-11-22 note). `tests/e2e/rating-data-safety.test.js`, `tests/e2e/jxl-rendering.test.js`, `tests/check-e2e-needed.test.js`, `tests/e2e/modules.test.js`, `logger.js` (1.75) — 🟤 [2026-12-07] G2 closeout, [2026-11-17] G2 closeout
- [x] **`closeApp`'s error-box read gets a time limit** — per 🟤 [2026-12-07] "`closeApp`'s error-box read has no time limit". `tests/e2e/helpers/electron-app.js` (`closeApp`) (0.25) — 🟤 [2026-12-07] G2 closeout
- [x] **The parallel-workers spike** — per 🔵 [2026-10-26] "Cut the pre-push E2E gate's cost: 10–12 min on every push that touches a non-docs file", option 2, under the adoption bar above. `playwright.config.js`, `tests/e2e/helpers/electron-app.js`, `CLAUDE.md` (§ Testing (E2E): "workers:1, fullyParallel:false (Electron can't parallelize)"; § Build) (1.5) — 🔵 [2026-10-26] G4 session (PR #89), the user

### G2. Gate and tooling fixes `[batch]` 🟤 — push gate and tooling — 3 SP

> **Tuesday, after G1 merges** (both change what a push runs). It is not a `REVIEW.md` trial vehicle: the trial ended `drop` on 2026-12-10. **Root-level renderer files**: GOALS G-7's two counts drop, with nothing shrunk, when renderer code moves into a new root-level file (`zoom.js`, `tournament.js` and the like), as the ZoomManager extraction showed; the entry offers counting them by name or requiring new renderer code in `core/` or `modules/`, and your ruling, asked before the plan, picks one. The ratchet is a safety gate: the change ships with tests that show each refusal firing, and any ceiling change is asked first. The secret scan's new shapes get tests that build their tokens at runtime, as the existing ones do.
> **Model:** start Opus · `medium` (the 3–4 SP row; Opus for the ratchet's design decision, on a safety gate) → execute Sonnet · `medium`, `high` for the ratchet's refusal tests (verification matters); review standard (`high`), bumped one level for the pre-push and pre-commit gates → `xhigh` — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [x] **Root-level manager files escape both line ceilings** — per 🟤 [2026-12-07]. `scripts/check-line-ratchet.js`, `scripts/renderer-core-line-ceiling.txt`, `tests/check-line-ratchet*.test.js`, `docs/planning/GOALS.md` (G-7), `CLAUDE.md` (the pre-push sentence) (1.75) — 🟤 [2026-12-07] G2 closeout
- [x] **Teach `check-secrets.js` the Hugging Face and Anthropic token shapes** — per 🟤 [2026-12-03]. `scripts/check-secrets.js`, `tests/check-secrets.test.js` (0.5) — 🟤 [2026-12-03] public-repo plan closeout
- [x] **`tests/format-edited-file.test.js` stops writing probe files into the repo root** — per 🟤 [2026-11-14]. `tests/format-edited-file.test.js` (0.5) — 🟤 [2026-11-14] G1 closeout
- [x] **`npm run format:check` ignores the git-ignored `CLAUDE-SECURITY-*` folders** — per 🟤 [2026-11-22]. `.prettierignore` (0.25) — 🟤 [2026-11-22] G2 closeout

### G3. The `CLAUDE.md` audit `[batch]` 🟡 🟤 — instructions — 4.5 SP

> **Thursday, after G1 and G2 merge**, so the audit trims the final text; P1b already moved the similarity rules into `.claude/rules/similarity.md`. `CLAUDE.md` is 74,627 bytes (2026-12-09), under its 85,000-byte warning; the audit has been owed since the file passed 69,000 on 2026-11-02. **Method**: the size-audit spec's passes; the bloat-pass trial as one added pass (each rule tagged a–d, the count and bytes per class, a class-d rule deleted only with your sign-off on that rule); then the rule-loss check with a planted control, by a fresh agent reading only the old and trimmed files; then `BYTE_TRIGGER` re-set from the size after the trim, with the measured growth rate. The size warning extends to `.claude/rules/*.md` (`core.md` 3,863, `modules.md` 6,526 and `similarity.md` 9,595 bytes on 2026-12-09). Not in the same session as the `REVIEW.md` trial; `/doctor`'s `CLAUDE.md` checks stay parked (REVIEW-QUEUE §2 Next-up). **An input found at this planning**: `CLAUDE.md` § Best Practices names `ml-worker.js` and `feature-worker.js` among the classic workers that "require the conditional CJS pattern so tests can import them", and neither has it (`module.exports` appears only at `modules/similarity/workers/sorting-worker.js:744`): read what the rule means and correct it.
> **Model:** start Opus · `medium` (the 5–7 SP row: a judgment on every rule of the file every session loads); `high` to write the plan (edge cases likely: a rule lost in a trim) → execute Opus · `medium` (each rule's tag is a judgment, not a mechanical step), the rule-loss check by a fresh agent; review thorough (`high`) — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [ ] **Audit `CLAUDE.md`** — per 🟡 [2026-11-06] "Audit `CLAUDE.md`: it passed its 69,000-byte trigger on 2026-11-02, and the re-set to 85,000 was not an audit". `CLAUDE.md`, `scripts/check-claude-md-size.js` (`BYTE_TRIGGER` and its comment) (3) — 🟡 [2026-11-06] G5 closeout
- [ ] **The bloat-pass trial** — per 🟤 [2026-11-17] "Trial: an agent-instruction-bloat pass in the `CLAUDE.md` audit…", re-vehicled to this audit on 2026-12-08; its read-out goes in REVIEW-QUEUE § 5's Trial log (inside the audit's 3) — 🟤 [2026-11-17] Weekly Reviews
- [ ] **Extend the size warning to `.claude/rules/*.md`** — per 🟤 [2026-10-17] "Extend the size warning to `.claude/rules/*.md` once the path-scoped migration creates them". `scripts/check-claude-md-size.js` and its tests (1.5) — 🟤 [2026-10-17] G5 closeout

### G4. Small app fixes `[batch]` 🟤 — renderer and main — 2.5 SP

> **Wednesday. The first group to drop** if G1's spike runs long: it then goes back to BACKLOG with a dated note, and nothing else moves for it. Five small fixes from the last four closeouts. Each is shown failing first where a test can show it (the blank pair after a failed move, the file that waits a lap), and checked in the running app where it is visual (the long-path notice). Alt+F4: first check whether the window closes on Alt+F4 through Windows' own handling without the registration; only then remove it. `media-viewer.js` ends no longer than it starts under both ceilings, or the raise is asked first, with the number.
> **Model:** start Sonnet · `medium` (the 3–4 SP row at the total; small, clear fixes with no design uncertainty) → execute Sonnet · `medium`, same session; review standard (`high`) — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [x] **A failed pair move leaves both sides blank** — per 🟤 [2026-11-22]. `media-viewer.js` (`moveComparePair`) (0.5) — 🟤 [2026-11-22] G2 closeout
- [x] **The missing-file skip at the last pair makes a file wait a lap** — per 🟤 [2026-11-17]. `media-viewer.js` (`showCompareMedia`, `_retryCompareAfterRemoval`), `compare-queue.js` (0.5) — 🟤 [2026-11-17] G2 closeout
- [x] **A notice with a long path scrolls sideways** — per 🟤 [2026-12-06]. `styles.css`, `modules/similarity/ui/similarity-module.js` (0.5) — 🟤 [2026-12-06] G1 closeout
- [x] **The real app registers Alt+F4 system-wide** — per 🟤 [2026-12-07]. `main.js` (the Alt+F4 block in `app.whenReady`), `main/window-mode.js`, `tests/window-mode.test.js` (0.5) — 🟤 [2026-12-07] G2 closeout
- [x] **The Modules panel redraws every row on a toggle's reply** — per 🟤 [2026-11-14]. `core/modules-panel.js` (0.5) — 🟤 [2026-11-14] G1 closeout

### G5. Weekly Reviews `[batch]` ⚪ Overhead — research / process — 5 SP

> Read [REVIEW-QUEUE.md](REVIEW-QUEUE.md) first. **Window**: 2026-12-08 to 12-18, ten days. **§ 5 first**: the recurring context-cost read-out does not re-run, since the 2026-12-08 read-out counts as Cleanup Week #7's (user ruling 2026-12-09), unless a claude.ai sync has added plugins since then, which the run checks first. Read out any trial whose vehicle ran this week (the bloat pass from G3; the `REVIEW.md` trial if its bar has been read), and add the Policy line on a trial bar's chance figures. Then §§1–4; §1 diffs plugin names from the baselines the 2026-12-08 run recorded. Through a PR, as the last runs were.
> **Model:** Opus · `medium`, named directly because ⚪ overhead fits no row of the § 1.0 table: research and verdicts, with each claim checked against its primary source; Sonnet · `medium` is enough for the routine sourcing searches.

- [ ] **§ 5: trial read-outs and the Policy line on a trial bar's chance figures** — per REVIEW-QUEUE § 5 and 🟤 [2026-12-08] "§ 5 Policy: a trial's bar states its chance figures, set before any run". (inside the 5)
- [ ] **Plugins (2 SP)** — two independent tops: official catalog + wider internet, each with `source:`.
- [ ] **Claude best-practices (1 SP)** — a fresh check against the parked list.
- [ ] **Non-Claude AI best-practices (1 SP)** — the same, for AI models and tools other than Claude.
- [ ] **Cross-project propagation (1 SP)** — outbound: what shipped since 2026-12-08 (this week's merged groups) and the memory files changed since then, at the high bar. Inbound: new sibling rows naming this repo, and the status of the five open TODO § Spawned Tasks rows (the Telegram review for `media_parser`, and the four hand-offs of 2026-12-08).

---

## Daily Schedule

### Before the week: Wednesday–Friday, December 9–11 — G1 starts early (user ruling)

- **[G1](#g1-e2e-one-profile-per-launch-then-side-by-side-batch-----push-gate--5-sp)** 🟤 🔵 🏆 — the plan; one profile per launch; the load flakes, reproduced on it; `closeApp`'s time limit (part 1 of 2). ✅ `4861a54` (public PR #5, 2026-12-10)

### Monday, December 14 — The spike

> G1 first: every push after it merges runs on its profile, and side by side if the spike is adopted.

- **[G1](#g1-e2e-one-profile-per-launch-then-side-by-side-batch-----push-gate--5-sp)** 🟤 🔵 🏆 — the parallel-workers runs (in the background, three in a row at each count tried), the planted failure; Claude Code updated; the review, twice on one commit for the `REVIEW.md` trial, with the small PR that puts `REVIEW.md` on `main` between the two; merge (part 2 of 2; it may run into Tuesday morning). ✅ `4861a54` (public PR #5, 2026-12-10: run Dec 9–10, ahead of Monday)

**Daily total**: ~2.5 SP + review (the suite runs are background time)

### Tuesday, December 15 — The gate's small fixes

- **[G2](#g2-gate-and-tooling-fixes-batch---push-gate-and-tooling--3-sp)** 🟤 — after G1 merges; the root-level rule as you ruled it; no trial vehicle (the `REVIEW.md` trial ended `drop`, 2026-12-10). ✅ `b80d758` (public PR #8, 2026-12-10; run early, on Dec 10)

**Daily total**: ~3 SP

### Wednesday, December 16 — Small app fixes

- **[G4](#g4-small-app-fixes-batch---renderer-and-main--25-sp)** 🟤 — the first group to drop if G1 runs long. ✅ `9a81b8e` (public PR #9, 2026-12-10; run early, on Dec 10)

**Daily total**: ~2.5 SP

### Thursday, December 17 — The audit

- **[G3](#g3-the-claudemd-audit-batch----instructions--45-sp)** 🟡 🟤 — after G1 and G2 merge; the bloat-pass trial inside it.
- The planning pass for Dec 21–25 is due Thursday or Friday, outside this week's SP; it carries the strategic-doc refresh.

**Daily total**: ~4.5 SP

### Friday, December 18 — Weekly Reviews

- **[G5](#g5-weekly-reviews-batch--overhead--research--process--5-sp)** ⚪ — § 5's trial read-outs and Policy line, then §§1–4; the PR.
- Buffer for review rounds. Closeout per group, **after its merge**: Summary-Table Status → `✅ <merge-SHA>`, the group's Daily-Schedule rows, and every BACKLOG/TODO entry it closed — in the closeout commit.

**Daily total**: ~5 overhead + review rounds

---

## Summary Table

| ID  | Group                                                      | Domain                 | Source                     | Tasks  | Total SP | Day                | Status     |
| --- | ---------------------------------------------------------- | ---------------------- | -------------------------- | ------ | -------- | ------------------ | ---------- |
| G1  | E2E: one profile per launch, then side by side `[batch]` 🏆 | Push gate              | 🟤 Auto 3.5 · 🔵 User 1.5  | 4      | 5        | Dec 9–11 + Mon     | ✅ 4861a54 |
| G2  | Gate and tooling fixes `[batch]`                           | Push gate and tooling  | 🟤 Auto                    | 4      | 3        | Tue                | ✅ b80d758 |
| G3  | The `CLAUDE.md` audit `[batch]`                            | Instructions           | 🟡 Ops 3 · 🟤 Auto 1.5     | 3      | 4.5      | Thu                | ☐ Planned  |
| G4  | Small app fixes `[batch]`                                  | Renderer and main      | 🟤 Auto                    | 5      | 2.5      | Wed                | ✅ 9a81b8e |
| G5  | Weekly Reviews `[batch]`                                   | Research / process     | ⚪ Overhead                | 5      | 5        | Fri                | ☐ Planned  |
|     | **Total (quota-counted)**                                  |                        |                            | **16** | **15**   |                    |            |
|     | **Total (incl. ⚪ overhead)**                              |                        |                            | **21** | **20**   |                    |            |

_Source legend: 🔵 User · 🟡 Ops · 🟤 Auto · ⚪ Overhead (exempt from the quota denominator)._
_Status cell on completion: `✅ <merge-SHA>`, the merge commit on `main` — never a bare `✅`, and no longer "PR #N": the public repository restarted PR numbers, which collide with the archive's #1–#104 ([PROJECT.md § Repository](../../PROJECT.md#repository)). Flip it in the closeout commit, which runs after the merge, together with the group's Daily-Schedule rows and every BACKLOG/TODO entry the group closed._

---

## Notes

- **Theme (user, 2026-12-09): 1, "a faster, steadier push"**, as recommended, over 2, "the rating and render tail" (the renderer bugs the review rounds held back: a revoked video render that plays hidden with sound, a failed pair move's blank sides, an undo whose restore keeps failing, a pair undo placed by list index), and 3, "harden main before P2" (a size cap on `.bulk_rated.json`'s reads, the atomic writer's link-check window, the unused folder-cache channels with a `preload.js` review, the secret scan's token shapes). From those two, G4 takes the blank pair and G2 the token shapes; the rest stays in BACKLOG for a later Cleanup Week.
- **Dates.** The header is next week, Dec 14–18. The pass began on Tuesday 2026-12-08 and was written Wednesday 2026-12-09; the current week, Dec 7–11, is already planned and delivered, so the rule plans the next one.
- **Early start (user, 2026-12-09).** G1 starts Wed–Fri Dec 9–11, on purpose this time: the last three plans' prep days became their leads' build. Delivery before the header Monday is recorded as early.
- **Sizing (user-confirmed, 2026-12-09): to the measured pace.** 15 quota-counted SP + 5 overhead, ~2.5–4.5 SP a day. Measured: Dec 4–8 delivered 15 quota-counted SP and 5 overhead in five days, a weekend included (about 4 SP a day); Nov 11–17 ran at about the same. Cleanup Week #6's 7 of 17.5 SP was a stall, not a pace.
- **The `REVIEW.md` trial (user, 2026-12-09): run it**, as recommended, on G1's PR. Its cost: two reviews per vehicle at the PR's review level, which this plan sets at **`xhigh`** for G1 and G2 (bumped one level for the push gate); the one without `REVIEW.md` is the PR's own review, so the trial adds **one review per vehicle**, two `xhigh` reviews if the likely second vehicle (G2's PR) runs; plus up to four small PRs that put the file on `main` and take it off unless it reads `keep`. Claude Code 2.1.333 or later is needed first. _Corrected 2026-12-09 (a side agent's note)_: the approval pitch said these reviews would cost "much less" than PR #104's full-PR `xhigh` runs (about 333–349k tokens each), on a lower level than the plan then wrote. G1's diff should be smaller than PR #104's, but no one has measured it, so the level is asked before G1's review, with the diff's size.
- **Weekly Reviews (user, 2026-12-09).** G5 runs the full batch, and the 2026-12-08 read-out counts as Cleanup Week #7's, unless a claude.ai sync has added plugins since.
- **Overrun rule.** What slips first: G4 (back to BACKLOG with a dated note), then G2 (to the next plan). **Never trade away** G1's adoption bar (three green full runs in a row, and a planted failure that still fails) to land it sooner, nor the audit's rule-loss check. If G1 runs past Friday Dec 18 by more than two days, add the `**Spillover**` line then, not later.
- **Risks.** (1) Cleanup Week #6 delivered one group of four, and the audit has slipped twice; G3 runs Thursday, after the code groups, so it is the group most exposed to a late week. (2) The spike's bar can run long: three runs of about 12 minutes each at one worker, per count tried, and the known load flakes can fail any of them, hence the flakes before the spike. (3) Parallel launches may share state beyond the profile: temp fixture folders, the logs folder, ports. (4) G1 and G2 change two safety gates in two days; each ships with tests or a planted failure that shows its refusals still fire. (5) G4's renderer fixes may need ceiling raises, each asked first.
- **Not scheduled from TODO**: the three 🟠 AI-sort entries; a candidate lead for the next normal week (Dec 21–25), with v2 P2.
- **Branch / PR shape.** Four branches (G1–G4) plus G5's, each through a PR on `GoodAlex223/media-viewer-public`; the `REVIEW.md` trial adds its own small PRs. A merged PR is cited by its merge commit.
- **Strategic docs.** No edits this pass: all three read `Last Updated` 2026-12-06, after the pilot completed. The 2-month clock runs from 2026-10-27, so a refresh falls due about 2026-12-27, a Sunday inside the Mon–Sun week of Dec 21–27; the plan for Dec 21–25 carries it.
- **Reaps — nominated in the brainstorm, user-approved and executed 2026-12-09** (entry bodies deleted, tombstone rows in Rejected Ideas):
    1. 🟤 [2026-06-25] _"Extract the lazy gate-and-extract trigger into a shared helper when a 3rd AI consumer appears"_ — superseded: P1b's `features` service (`core/features-service.js`, wired at `media-viewer.js:177`) carries the trigger (`needsExtraction`, then `extract`) for the similarity module; `handleSortBySimilarity`, the site the entry names, no longer exists; and v2 P4a's `features` module takes over the AI sort's half.
    2. 🟤 [2026-10-22] _"`preload.js:17-18` still lists `'feature'` as a `read-folder-cache` name"_ — superseded by 🟤 [2026-12-06] "Remove the unused `read-folder-cache` and `write-folder-cache` channels", which removes those lines with both channels under the same `preload.js` review; that entry now carries a note saying so.
    3. 🔵 [2026-04-08] _"Move all sorting options to add-ons"_ (user-raised) — delivered for the similarity sort (the `similarity` module, P1b, merge `fa24bad`), and the AI sort is v2 P4b's `ai-sort` module on the roadmap, as the entry's own note said.
- **Considered, not reaped** (each still holds in today's code): 🟤 "CLIP success notification shows wrong file count" (`modules/similarity/ui/similarity-module.js:598` still sets `sortedCount = vectorCount`); 🟤 "Claude Code's per-project state is split by drive-letter casing on Windows" (`~/.claude.json` still holds both keys); 🟤 "Stale prose from the `file://` era" (`tests/e2e/security-csp-walk.test.js:122`, `ipc-guard.js:20`); 🟤 "Move sorting-worker.js to ESLint block 3b…" (block 3a still gives `module` to `ml-worker.js` and `feature-worker.js`, which have no export); 🟡 "Update `regression-checker.md` line-count…" (it reads ~9,900 now, still a number that drifts); 🟤 "A sort with exactly one file left still reports an error" (`similarity-module.js:644`); 🟤 "Turning CLIP off during a CLIP run, or with a CLIP offer pending" (the toggle handler resets the picker and drops the cache, not the run); 🟤 "`K_NEIGHBORS` local variable uses UPPER_SNAKE_CASE…" (`sorting-worker.js:457`, `:611`); 🟤 "Add globalThis.self teardown in sorting-worker.test.js" (no `afterAll` yet).
- _Brainstorm sanity-checks (user-in-the-loop, 2026-12-08 to 12-09): week dates confirmed as Mon Dec 14 – Fri Dec 18, 2026, against the clock (Tue 12-08 at the start, Wed 12-09 at writing) and git (last commit `8dadc68`, 12-08); the previous plan (Dec 7–11) delivered **all three groups by Tuesday Dec 8**: G1 merged Sun 12-06, **before** its header Monday (PR 1 on Fri 12-04), G2 Mon 12-07, G3 Tue 12-08, three days early; no spillover, and no week went unplanned since the last pass; Wed–Fri Dec 9–11 were free, and G1 of this plan starts in them (user ruling); velocity about 4 SP a day (Dec 4–8 and Nov 11–17) → 15 + 5, agreed; Cleanup Week #7 **due** (not overdue); quotas satisfiable (438 🟤, the 🟡 audit, one 🔵 exception); three reap nominations put in-dialogue, all approved and executed; owner queue N/A (no OWNER-QUEUE.md); AI Pro pick-up: nothing to collect (no sitting has run). The brainstorming skill (superpowers 7.0.0) has no classification step, so the classification (bounded) was stated in the first message, as the prompt asks (the hand-off of 2026-12-08, TODO § Spawned Tasks)._

### Quota Check

- 🔵 **User-Flagged SP**: 1.5 / 15 (**10%**) — ⚠️ **below the normal ≥50% floor BY DESIGN**: an inverted-quota Cleanup Week; G1's spike is the sanctioned exception (🔵 [2026-10-26], option 2, your report).
- 🟡 **Operational SP**: 3 / 15 (**20%**) — ✅ ≤25% (G3's audit).
- 🟤 **Auto-Generated SP**: 10.5 / 15 (**70%**), in **4 groups** (G1's 🟤 members, G2, G3's size warning, G4) — **inverted**: several 🟤 groups are expected in a Cleanup Week (the ≤1-group and ≤25% caps are suspended); 🟤 is the majority of scheduled work.
- **Minimum group size**: ✅ every group is ≥2 SP.
- **Daily capacity**: ~2.5–4.5 SP a day, below the nominal 5–8 by the velocity adjustment (Notes → Sizing).
- **Cleanup Week status**: **ACTIVE** (7th; due by cadence).
- **Last Cleanup Week**: November 23–27, 2026 (the 6th; one group of four delivered, the rest carried). Next expected about three weeks after this one (~January 4–8, 2027).
- **Compliance**: ✅ Cleanup-Week quotas met — 🟤 is the majority of quota-counted work, 🟡 ≤25%, 🔵 limited to the sanctioned exception. ⚠️ The deviation from _normal-week_ quotas (🔵 < 50%) is the rule-defined shape of a Cleanup Week, not a violation.
- _Denominator note_: Y = total quota-counted SP (15) — the exempt ⚪ Overhead Weekly Reviews batch (G5, 5 SP) is excluded; 20 incl. overhead. No Deploy Window (auto-deploy: no). No owner queue (no OWNER-QUEUE.md).

---

## Weekly Challenge 🏆

**The E2E suite side by side** (Group G1, with its first part on Dec 9–11).

**Why this one**: you raised the push wait twice (2026-10-26 and 2026-11-18), and every later push pays it: about 12 minutes at one worker, on every push that touches app code. Its 🔵 member is the week's sanctioned exception. The stretch is the bar, not the size: three full-suite runs in a row green at the chosen worker count, a planted failure that still fails, and the flakes that load trips reproduced and fixed first rather than retried past.

---

## Previous Week Summary

### Week: December 7 – December 11, 2026 — 🟢 Normal week ("the pilot's second half") — ✅ Complete, early (all three groups merged by Tuesday Dec 8)

**Early**: G1 (v2 P1b) merged on 2026-12-06, a Sunday, **before** the header Monday: the plan was written on Thursday 12-03, and its Fri–Sun prep days became the build (PR 1 `bbb91f4` on Friday 12-04, PR 2 `fa24bad` on Sunday 12-06). G2 merged on Monday 12-07, and G3 on Tuesday 12-08, three days ahead of its Friday slot. No spillover; Wed–Fri Dec 9–11 held the planning pass for Dec 14–18 and that plan's G1, started early by user ruling. No week went unplanned since the last pass. Archived under its **true** header week.

**Result**: 15 SP quota-counted planned + 5 overhead, all three groups merged. **G1 🏆** v2 P1b, the `similarity` module, in two PRs (public PR #1 `bbb91f4`, the host groups, review rounds of 12, 2, then 0 findings; public PR #2 `fa24bad`, the move, 8 then 0): the similarity sort runs as the first module with the same orders; `media-viewer.js` 11,674 → 9,911, and with `core/*.js` 12,383 → 11,543; every timing within its bar except the cache-hit apply (+34 ms, accepted); the v2 pilot milestone complete by your ruling on the 24k smoke (2026-12-06). **G2** the push gate (public PR #3 `6cb8182`; 8, 1, then 0): E2E launches are hidden by default, and a second line ceiling counts the renderer plus `core/`, starting at 11,543. **G3** Weekly Reviews (public PR #4 `c0dcf5b`; 5, 2, then 0): `/skill-doctor` reads out `keep`; the `REVIEW.md` trial filed for Cleanup Week #7; three hand-offs closed. Test deltas in [DONE.md](DONE.md), not restated here.

**Velocity learning**: 15 SP + 5 overhead in five days (Fri Dec 4 – Tue Dec 8, a weekend included), about 4 SP a day: the second week in a row sized to the measured pace that finished early. P1b ran on its 10-SP estimate (not re-measured) in two PRs and five review rounds over three days. Process learning: when a Thursday plan's prep days start its lead, the header week's last days end up free; this pass schedules that on purpose (Dec 14–18's G1 starts on Wednesday Dec 9).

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
