# Weekly Plan

**Week**: Monday December 21 – Friday December 25, 2026
**Created**: 2026-12-20
**Sources**: MILESTONES.md, ROADMAP.md and GOALS.md (`Last Updated` 2026-12-06, 2026-12-06 and 2026-12-10; the 2-month clock from 2026-10-27 falls due about 2026-12-27, so G2 carries the refresh), BACKLOG.md (📌 Process Rules, **rewritten this pass** with the user's idea-first work format; before this pass's four reaps 62 🔵, 5 🟡 and 430 🟤 entries are open), TODO.md (five open 🟠: the two from the 2026-12-20 intake, "Review 2026 and plan 2027" and "Change how lower-priority projects are run…", and the three AI-sort entries; § Spawned Tasks), git log (`9a81b8e` and its closeout `9a8d70f` on 12-10, then no commit until the 12-20 intake `1fe11f2`), previous WEEKLY.md (Dec 14–18, Cleanup Week #7: three of five groups merged Dec 9–10, archived below), REVIEW-QUEUE.md (§§1–5; last run 2026-12-08; one trial outstanding, the bloat pass), `docs/ai-pro/` (two requests, both kept at the 2026-12-14 sitting) and the AI Pro hub's first top-up (`~/Projects/ai-pro-hub/sittings/2026-12-18-top-up.md`: media_viewer rows 42, 43, 49, 61, 76, 80 and 87 kept, 64, 67, 88 and 98 pending). Live-config drift check: N/A — this repo keeps no live-config sync. OWNER-QUEUE.md: absent.
**Cleanup Week?**: **No — retired for this repository** by the new work format (BACKLOG § Process Rules, rule 2; user rulings 2026-12-15 and 12-20): no Cleanup Weeks, on cadence or on 🟤 size. The old cadence would have put #8 at about Jan 4–8, and the 🟤-size trigger (430 open) fires every week.
**Context**: Roadmap phase _v2 — modules and redesign_; the next milestone is _v2 complete_, about May 2027 (soft). The agreed theme is **"Close 2026, set up 2027"**: first the security and data-loss test gaps the AI Pro hub's planted-bug rounds found (🏆 G1, exempt under rule 3), then the 2026 review and the 2027 plan with the strategic-doc refresh (G2), our own AI Pro results for Fetch and group copies (G3), and v2 P2 if there is room (G4). **Sized by priority, not capacity** (user ruling 2026-12-20): as much as fits, re-planned on Sunday Dec 27. Written Sunday 2026-12-20, the day before the header Monday.

---

## Parallel Work

- **Auto-deploy: no** (Electron desktop app; a single `main` trunk with no production branch; no `.github/` directory and no deploy step — GOALS § Constraints "No CI service"). No Deploy Window group.
- **Order on the shared files**: G1 changes unit tests and BACKLOG; G2 the strategic docs and DONE.md; G3 BACKLOG entries and `docs/ai-pro/`; G4 the renderer and `core/`. No two groups change the same code. G2 and G3 both touch BACKLOG lines only through dated notes. G4 ends under both line ceilings (`media-viewer.js` 9,935; combined 17,295), or each raise is asked first, with the number.
- **The hub's runner**: G1 proves each new test against its planted bug with the hub's runner (`C:\ai-pro-runs\mutants\run_hub_mutants.py`; its README gives the commands), which applies the mutant to a throwaway copy outside this checkout. Never apply a mutant in this checkout. The hub ran only the unit suite (`npx vitest run`, two tooling test files excluded); an E2E run with a mutant applied is new, and runs in the same throwaway copy.
- **AI Pro pick-up of hub-written requests**: the `ai-pro` skill's step for results the hub wrote itself (a closed copy of the hub's request in this repo's `docs/ai-pro/`) is in the hub's 2026-12-20 hand-off to `claude-code-universal-config`, not yet in the live skill. If it is live when G1 closes, G1 writes the copies for rows 42, 43, 49, 61, 76, 80 and 87. If not, the BACKLOG entries G1 files cite the hub's request files, and the copies wait for the skill. **Done by G1 (2026-12-22)**: the step went live that day, and the seven copies are in `docs/ai-pro/`. Never edit anything in `~/Projects/ai-pro-hub`.
- **Still running at the hub** (picked up when kept, at a later planning or when you say the results are in): a fifth planted-bug round (row 88), the downloaders and native-JXL reports (rows 64 and 67, Claude Duet) and the lossy-compression research (row 98, Deep Research).
- **Weekly Reviews: not this week** (rule 6: monthly, in the first planned week of each month). The next run, about January 4–8, 2027, takes Dec 14–18's undelivered run and the 🟤 § 5 Policy line.
- **User-in-the-loop steps** (part of their groups; listed here so they are visible in one place):
  - **G1**: a stop-and-ask if any survivor is a bug in today's code rather than a missing test; the review level, asked with the diff's size.
  - **G2**: the year review and the 2027 plan are yours to steer: where the review lives, what 2027 aims at, and the v2 date under a lower-priority budget.
  - **G4**: its plan's approval; any line-ceiling raise, asked with the number.
  - **Sunday Dec 27**: the re-plan (rule 7). **From G1** (2026-12-22): rank the 16 tagged exempt entries (14 live bugs, 2 missing tests; 15 SP sized, 5 entries unsized) from the report in the [G1 plan § 5](../archive/plans/2026-12-20_g1-security-test-gaps.md#5-key-discoveries), which also lists the unverified entries to check first and **six open entries already fixed**, for closing. Pick up the hub's later planted-bug rounds, kept since this plan was written: rows 88, 106, 107 and 111.

---

## Task Groups

### G1. Security and data-loss test gaps `[batch]` 🟤 🏆 — main process and caches — 7 SP

> **Mon–Tue Dec 21–22, first: rule 3 schedules data loss and security first in any week, outside the 🟤 caps** (BACKLOG § Process Rules; your ruling of 2026-12-20 that verified missing tests on security and data-loss checks count). The hub's top-up ran four blind planted-bug rounds on `main` at `9a8d70f` (no `.js` file has changed since): Gemini wrote each fault, and the hub's runner applied it to a throwaway copy and ran this repo's unit suite. 15 of 99 survived; 7 sit on security or data-loss checks. **These are missing tests, not open holes**: today's code makes each check, and a survivor shows where a later slip would ship unnoticed. **Method, per survivor**: read the mutant against today's code and its tests; rule it a real gap or equivalent to the original (an equivalent one is recorded with the reason, not tested); for a real gap, write the test that fails with the mutant applied and passes without it, and show both with the runner. Nothing closes on the hub's first read alone. **M18 first**: by reading (2026-12-20), `tests/e2e/security-ipc.test.js:197` should already catch it, since the `move-file` handler (`main.js:565–620`) re-checks no grant, so with the mutant the move would go through; one run of that file with M18 applied settles it, and a unit test of `shape` with an async kind goes in either way, because the unit suite is what runs at every commit. **Then** read the hub's file-reads review (row 49), written for two exempt entries, and file what holds; add the other 8 survivors and the compare-mode and both-bad-plateau reviews (rows 42 and 43) to BACKLOG as 🟤 entries, unverified, each citing its hub file (rule 2: ordinary debt that waits). **Then the sweep** (your addition, 2026-12-20): tag the open BACKLOG entries that rule 3 makes exempt, so the re-plan can rank them. **If a survivor is a bug in today's code**, not only a missing test, stop and ask before fixing it: the scope and the review depth change.
> **Model:** start Opus · `medium` (the 5–7 SP row; each survivor's ruling is a judgment against the code); `high` to write the plan (edge cases likely: a mutant's harm path through an async guard) → execute Opus · `medium` for the rulings and tests, `high` for proving each test against its mutant (verification matters); review thorough (`high`), not bumped while only tests change; a fix to `ipc-guard.js`, `path-grants.js` or `atomic-write.js` would bump it to `xhigh` — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [x] **The IPC check's gaps (round 1: M18, M19)** — M18: `shape` checks each field without `await`, so every async kind passes (`move-file`'s folder checks, `main.js:567`), and the only `shape` test uses sync kinds; M19: the argument loop bounded by the call's arguments lets a call that omits one skip its check. `tests/ipc-guard.test.js`, one E2E run with M18 applied (1.5) — hub row 61, `C:\ai-pro-runs\2026-12-19-media_viewer-mutants\results.md`
- [x] **The folder checks' gaps (round 1: M08, M09)** — M08: `canonicalize` walks up on realpath errors other than a missing file (EACCES, ELOOP) instead of failing closed; M09: `refreshRootsFor` adopts any new realpath, not only an ASCII-case-only change (case-sensitive folders). `tests/path-grants.test.js` (1.5) — hub row 61
- [x] **The safe writer's chain (round 1: M05)** — the chain entry deleted without the tail check: three overlapping writes, where the test makes two. `tests/atomic-write.test.js` (0.5) — hub row 61
- [x] **The feature cache (round 3: M13, M07)** — M13: a failed batch write not thrown lets a part-written cache replace the good one; M07: `putClip` not marking a change loses CLIP vectors added to cached files. `tests/feature-cache-store.test.js` (1) — hub row 80, `C:\ai-pro-runs\2026-12-19-media_viewer-mutants-3\results.md`
- [x] **The file-reads review, and the filing** — read row 49's findings (`C:\ai-pro-runs\2026-12-18-media_viewer-file-reads\findings-gemini.md`), check those that touch 🟤 "The atomic writer's in-place fallback checks the target for a link, then opens it" and 🟤 "`readBulkRatedFile` and its recovery read have no size cap", and record what holds on each; file the 8 other survivors (round 2: M02, M05, M21; round 3: M09, M19; round 4: M01, M08, M17) and rows 42 and 43 as 🟤 entries. `docs/planning/BACKLOG.md` (1.5) — hub rows 42, 43, 49, 76, 80, 87
- [x] **Tag the open data-loss and security entries** — added by user ruling 2026-12-20. Read every open BACKLOG entry a search for the class turns up (in all three sections; the wording varies, so search by subject as well as by word: grants, links, IPC, preload, ratings, caches, writes, moves, undo) and tag each one that is truly in it, after its title, `[exempt: data-loss]` or `[exempt: security]` (the tags rule 3 names). Report the count and the SP they carry, split into live bugs (first, uncapped) and missing tests (capped at one group and ~25% a week), for the Sunday Dec 27 re-plan to rank. No fixes. `docs/planning/BACKLOG.md` (1) — Process Rules rule 3

### G2. Close 2026, set up 2027 `[batch]` 🔵 🟡 — strategy and planning — 5 SP

> **Wed–Thu Dec 23–24.** Your TODO 🟠 "Review 2026 and plan 2027" with the 🟡 strategic-doc refresh, in one group because both edit MILESTONES, ROADMAP and GOALS. The refresh falls due about 2026-12-27 (README.md § Strategic Review; the 2-month clock from 2026-10-27). **The year review**: what 2026 delivered and what slipped, from DONE.md, the archived plans and this file's Previous Week Summary; this project only (your ruling of 2026-12-20). **The 2027 plan**: sized to the new work format (ideas first, debt waits, data loss and security exempt), with v2's phases P2–P6, P3b gated on G3's Fetch research (placed provisionally if G3 has not read it yet), the three 🟠 AI-sort entries placed, and the _v2 complete_ date (about May 2027, soft) re-checked: it assumed about 12 SP of each normal week's 🔵 share, before media_viewer became a lower-priority project. Where the review lives (a section of ROADMAP.md, or a doc of its own indexed in `docs/README.md`) is the group's first question to you. Brainstormed with you, as strategic planning.
> **Model:** Opus · `xhigh` (the Strategic planning row: deeper reasoning), in one session that also makes the edits; review standard (`high`) for the docs PR — first guess; the planning session confirms or revises it (WORKFLOW.md § 1.0)

- [ ] **Review 2026 and plan 2027** — per TODO 🟠 "Review 2026 and plan 2027". `docs/planning/ROADMAP.md`, `docs/planning/GOALS.md`, `docs/planning/MILESTONES.md`, `docs/planning/DONE.md` (3) — 🔵 TODO 🟠 [2026-12-20], the user
- [ ] **The strategic-doc refresh** — the 2-month staleness check (README.md § Strategic Review): statuses after P1b and the Dec 9–10 merges, and GOALS G-7's counts (ceilings `media-viewer.js` 9,935, combined 17,295). Same files (2) — 🟡 the 2-month clock

### G3. Our own AI Pro results: Fetch and group copies `[batch]` 🔵 — research pick-up — 3.5 SP

> **Thu–Fri Dec 24–25.** This repo's two AI Pro requests, kept at the 2026-12-14 sitting. Gemini's output is a lead, not a fact: check the claims the project will act on, at their source. **The Fetch downloader research** (`docs/ai-pro/2026-11-30-fetch-downloader-research.md`; a Google Doc, read through the Docs connector, or downloaded outside `docs/ai-pro/` if the connector fails) closes 🔵 [2026-11-10] "Run the downloader research for the Fetch module…" if it answers that entry's questions, and its findings confirm or move P3b in G2's 2027 plan. **The near-duplicate threshold run** (`docs/ai-pro/2026-11-30-near-dup-threshold-colab.md`; the result zip in Downloads, 93 MB, is untrusted: unpacked into its own empty folder and read with `python -I`) is recorded on 🟤 [2026-10-27] "Group copies…" (v2 P4c, a Claude idea you adopted on 2026-10-25, so it counts 🔵 under rule 1); the sitting's note reads "suggested threshold 0.9752 at 1e-6; bnb4 fails on copy recall". No code. Each request's Status → `done <date>`, with a note of what held and what did not.
> **Model:** start Opus · `medium` (the 3–4 SP row, Opus by design uncertainty: checking a report's claims at their sources is judgment, and the Fetch reading gates P3b) → execute Sonnet · `medium` for the filing, `high` for checking the claims (verification matters); review standard (`high`) — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [ ] **The Fetch downloader research** — per 🔵 [2026-11-10] "Run the downloader research for the Fetch module: the 2026-10-22 session never ran". `docs/ai-pro/2026-11-30-fetch-downloader-research.md`, `docs/planning/BACKLOG.md` (2) — 🔵 [2026-11-10] manual testing, the user
- [ ] **The near-duplicate threshold run** — per 🟤 [2026-10-27] "Group copies: find near-duplicates with DINOv2-small fp32, as a `similarity` grouper (v2 P4c)". `docs/ai-pro/2026-11-30-near-dup-threshold-colab.md`, `docs/planning/BACKLOG.md` (1.5) — 🟤 [2026-10-27], adopted by the user 2026-10-25 (🔵 under rule 1)

### G4. v2 P2, shell part 1 🔵 — renderer shell — 6 SP

> **Fri Dec 25, only if there is room; otherwise the Sunday re-plan carries it.** The next v2 phase (ROADMAP "v2 P2 — shell part 1"): the side panel, the jobs tray (the progress card moves into it), and F1 tabs, straight from the v2 spec into this group, as P1a and P1b were. It is the first phase planned under a lower-priority budget, so its plan re-checks its ~6 SP. Both line ceilings stand (`media-viewer.js` 9,935; combined 17,295): a raise is asked first, with the number.
> **Model:** start Opus · `medium` (the 5–7 SP row: real design in the shell's layout); `high` to write the spec and plan (edge cases likely: the progress card's owners move) → execute Sonnet · `medium` if the plan carries the design, `high` where verification matters; review thorough (`high`) — first guess; the plan confirms or revises it (WORKFLOW.md § 1.0)

- [ ] **v2 P2, shell part 1** — per ROADMAP "v2 P2 — shell part 1" and the v2 spec. `media-viewer.js`, `core/`, `index.html`, `styles.css` (6) — 🔵 the v2 roadmap (user-adopted, PR #88)

---

## Daily Schedule

### Monday, December 21 — Security test gaps

> G1 first: rule 3 puts data loss and security ahead of every other group.

- **[G1](#g1-security-and-data-loss-test-gaps-batch----main-process-and-caches--7-sp)** 🟤 🏆 ✅ `bb3be1b` — the IPC check (M18, with its E2E run, and M19), the folder checks (M08, M09), the safe writer (M05), then the feature cache (M13, M07): each ruled, tested and shown failing against its mutant (part 1 of 2).

**Daily total**: ~4.5 SP

### Tuesday, December 22 — The filing and the merge

- **[G1](#g1-security-and-data-loss-test-gaps-batch----main-process-and-caches--7-sp)** 🟤 🏆 ✅ `bb3be1b` — the file-reads review; the 8 other survivors and rows 42 and 43 to BACKLOG; the sweep that tags the open data-loss and security entries; the review; merge (part 2 of 2).

**Daily total**: ~2.5 SP + review

### Wednesday, December 23 — The year review

- **[G2](#g2-close-2026-set-up-2027-batch----strategy-and-planning--5-sp)** 🔵 🟡 — the 2026 review and the 2027 plan, brainstormed with you (part 1 of 2).

**Daily total**: ~3 SP

### Thursday, December 24 — The refresh, then Fetch

- **[G2](#g2-close-2026-set-up-2027-batch----strategy-and-planning--5-sp)** 🔵 🟡 — the strategic-doc refresh; the docs PR (part 2 of 2).
- **[G3](#g3-our-own-ai-pro-results-fetch-and-group-copies-batch---research-pick-up--35-sp)** 🔵 — the Fetch downloader research (part 1 of 2).

**Daily total**: ~4 SP

### Friday, December 25 — Group copies, then P2 if there is room

- **[G3](#g3-our-own-ai-pro-results-fetch-and-group-copies-batch---research-pick-up--35-sp)** 🔵 — the near-duplicate threshold run; the PR (part 2 of 2).
- **[G4](#g4-v2-p2-shell-part-1---renderer-shell--6-sp)** 🔵 — v2 P2's spec and plan, if there is room; otherwise the Sunday re-plan carries it.
- Closeout per group, **after its merge**: Summary-Table Status → `✅ <merge-SHA>`, the group's Daily-Schedule rows, and every BACKLOG/TODO entry it closed — in the closeout commit.

**Daily total**: ~1.5 SP + G4 as far as it goes

---

## Summary Table

| ID  | Group                                                  | Domain                  | Source                      | Tasks  | Total SP | Day                 | Status    |
| --- | ------------------------------------------------------ | ----------------------- | --------------------------- | ------ | -------- | ------------------- | --------- |
| G1  | Security and data-loss test gaps `[batch]` 🏆           | Main process and caches | 🟤 Auto (exempt, rule 3)    | 6      | 7        | Mon–Tue             | ✅ `bb3be1b` |
| G2  | Close 2026, set up 2027 `[batch]`                      | Strategy and planning   | 🔵 User 3 · 🟡 Ops 2        | 2      | 5        | Wed–Thu             | ☐ Planned |
| G3  | Our own AI Pro results: Fetch and group copies `[batch]` | Research pick-up      | 🔵 User                     | 2      | 3.5      | Thu–Fri             | ☐ Planned |
| G4  | v2 P2, shell part 1 (if there is room)                 | Renderer shell          | 🔵 User                     | 1      | 6        | Fri → Sunday re-plan | ☐ Planned |
|     | **Total, G1–G3**                                       |                         |                             | **10** | **15.5** |                     |           |
|     | **Total, with G4**                                     |                         |                             | **11** | **21.5** |                     |           |

_Source legend: 🔵 User · 🟡 Ops · 🟤 Auto · ⚪ Overhead (exempt from the quota denominator; none this week). "Exempt, rule 3": data loss and security, outside the 🟤 caps (BACKLOG § Process Rules)._
_Status cell on completion: `✅ <merge-SHA>`, the merge commit on `main` — never a bare `✅`, and no longer "PR #N": the public repository restarted PR numbers, which collide with the archive's #1–#104 ([PROJECT.md § Repository](../../PROJECT.md#repository)). Flip it in the closeout commit, which runs after the merge, together with the group's Daily-Schedule rows and every BACKLOG/TODO entry the group closed._

---

## Notes

- **Theme (user, 2026-12-20): "Close 2026, set up 2027"**, the recommended one of the three proposed.
- **Dates.** The header is next week, Dec 21–25. The pass ran on Sunday 2026-12-20; the current week (Dec 14–20) was planned (Dec 14–18), so the rule plans the next one. The plan is late (the last plan named Thu–Fri Dec 17–18) but lands before its Monday.
- **The work format (user, 2026-12-15 and 2026-12-20).** The seven rules approved in the brainstorm replace BACKLOG § Process Rules' quota block in this pass; the TODO 🟠 entry moves to DONE.md, and its cross-project half stays in TODO § Spawned Tasks (the row filed at the 2026-12-20 intake). This is the first plan under them.
- **Exempt test gaps (user, 2026-12-20).** Verified missing tests on security and data-loss checks count under rule 3 and go first (G1). The other 8 survivors and the two other reviews are ordinary 🟤 debt that waits (rule 2), filed by G1.
- **Sizing (user, 2026-12-20): priority order**, as much as fits, re-planned on Sunday Dec 27 (rule 7), over the old practice of sizing to the measured pace. Measured: about 4 SP a day on Dec 4–8, and 10.5 SP in two days on Dec 9–10, then eight days with no commit.
- **Christmas (user, 2026-12-20).** Thursday Dec 24 and Friday Dec 25 are working days.
- **The side agent's note (2026-12-20), checked before ranking.** It said the Dec 19 round's 5 unnoticed bugs "hint at a possible security test gap", that it was unclear whether the path checks were in the app or a helper script, and that the hub should hand the results over before Monday. Checked against the hub's sitting file and the runner's `results.md`: all five are in main-process app code (`path-grants.js`, `ipc-guard.js`, `atomic-write.js`); they are missing tests, not open holes; the runner ran only the unit suite, and by reading the E2E suite likely catches M18; and nothing needs handing over, since the results are on this machine. The hub ran three more kept rounds and three kept reviews for this repo besides, which G1 takes as above.
- **Dropped from Dec 14–18 by the new rules**, not carried: its G3, the `CLAUDE.md` audit, waits for its quarterly date, about 2027-01-17 (the last audit merged 2026-10-17, PR #82), or the 85,000-byte warning (74,627 bytes on 2026-12-09), with the bloat-pass trial and the rules-file size warning (rule 5); its G5, Weekly Reviews, moves to January's first planned week (rule 6).
- **Rule 3's existing entries are not swept yet.** The open BACKLOG entries in the data-loss and security class have not been tagged: a keyword search finds few, and the wording varies (🟤 "The atomic writer's in-place fallback checks the target for a link, then opens it" matches none of the obvious words). Two of them are G1's, through the file-reads review. **Added to G1 by your ruling of 2026-12-20**: a sweep that tags the rest (1 SP), so the Sunday re-plan can rank them.
- **Rule 3 split (user, 2026-12-20, after a side agent's note that exempt work could crowd out ideas).** Live data-loss and security bugs stay first and uncapped; verified missing tests on such checks are capped at one group and ~25% of a week, from the Sunday Dec 27 re-plan, and what does not fit waits its turn, never reaped. This week's G1 stays as approved (7 of 15.5 SP, over that cap) and is the Weekly Challenge. Fewer planted-bug rounds for this repo is yours to raise in a hub session, if wanted.
- **Overrun rule.** What slips first: G4 (to the Sunday re-plan), then G3's near-duplicate half. **Never trade away** G1's bar (each new test shown failing against its mutant, not only passing) to land it sooner, nor the refresh's date (about Dec 27).
- **Risks.** (1) A survivor may be a bug in today's code, not only a missing test: G1 then grows, and a fix in `ipc-guard.js`, `path-grants.js` or `atomic-write.js` needs an `xhigh` review; G1 stops and asks first. (2) Gemini over-rates and can misquote code, and the hub's readings are first reads: each is checked before it is relied on. (3) G2 is a strategic pass; the last refresh took three review rounds (PR #91). (4) Two working days fall on Christmas Eve and Day; the Sunday re-plan absorbs a slower end of week.
- **Not scheduled from TODO**: the three 🟠 AI-sort entries; G2's 2027 plan places them.
- **Branch / PR shape.** G1, G2 and G3 each through a PR on `GoodAlex223/media-viewer-public`; G4 with its own spec and plan when it starts. A merged PR is cited by its merge commit.
- **Strategic docs.** No edits this pass; G2 runs the refresh, due about 2026-12-27.
- **Reaps — nominated in the brainstorm, user-approved and executed 2026-12-20** (entry bodies deleted, tombstone rows in Rejected Ideas):
    1. 🟤 [2026-03-27] _"E2E test userData isolation"_ — delivered: since the Dec 14–18 G1 (merge `4861a54`) every E2E launch runs on its own temp profile (`tests/e2e/helpers/electron-app.js:56`, `:70`, `MV_USER_DATA_DIR`), and G1 already closed the two entries it duplicates.
    2. 🟤 [2026-03-20] _"Investigate transient Vitest 'No test suite found' failures"_ — the same failure as 🟡 [2026-07-02], fixed on 2026-09-02 by `pool: 'threads'` (`vitest.config.js:16`); none logged since.
    3. 🟤 [2026-07-21] _"E2E (Playwright) suite is load-flaky under back-to-back full runs"_ — both named flakes fixed (`c407b29`; the leave-prompt test in PR #94, `2b4f5e8`), and the Dec 14–18 G1 reproduced and fixed the load flakes and runs two workers.
    4. 🟤 [2026-06-16] _"Continue the BACKLOG stale-checkbox sweep on the remaining ~153 🟤 items"_ — its vehicle, a future Cleanup Week, is gone (rule 2); rule 4's reaping at each planning and the closeouts' check-offs do the sweep.
- **Considered, not reaped** (each still holds in today's code): 🟤 [2026-03] the three feature-worker-count entries (auto-detect, show the count, reinitialize the pool: the setting is still at `media-viewer.js:325`); 🟤 "Extract shared MST helper between `sortMediaBySimilarityMST` and `sortMediaBySimilarityClip`" (both still in `modules/similarity/workers/sorting-worker.js`, `:437` and `:591`); the path-scoped rules migration (partly done); 🟤 "Trial: an agent-instruction-bloat pass…" (re-vehicled to the January audit); 🟤 "§ 5 Policy: a trial's bar states its chance figures…" (with January's Weekly Reviews); 🟤 "Nothing catches stale local branches…" (its Cleanup Week checklist option is gone, its script option stands).
- _Brainstorm sanity-checks (user-in-the-loop, 2026-12-20): week dates confirmed as Mon Dec 21 – Fri Dec 25, 2026, against the clock (Sun 12-20) and git (last commit `1fe11f2`, 12-20); the previous plan (Dec 14–18) delivered **three of five groups, all before its header Monday** (G1, G2 and G4 merged Thu 12-10), and G3 and G5 never started (no commit Dec 11–19); no spillover line (nothing in flight), and no week went unplanned; velocity about 4 SP a day (Dec 4–8), 10.5 SP on Dec 9–10, then eight idle days → sized by priority, by user ruling; Cleanup Week not due by the old cadence (~Jan 4–8) and retired by the new rule 2; quotas satisfiable only with G4 or with G1 outside the denominator (Quota Check); four reap nominations put in-dialogue, all approved and executed; owner queue N/A (no OWNER-QUEUE.md); night runs N/A (no night runner); AI Pro pick-up: two own requests kept (G3) and seven hub rows kept (G1). The classification (bounded) was stated in the first message._

### Quota Check

- 🔵 **User-Flagged SP**: 6.5 / 15.5 (**42%**) for G1–G3; 12.5 / 21.5 (**58%**) with G4. ⚠️ **Below the ≥50% floor unless G4 starts**: G1, exempt under rule 3, goes first and counts in the denominator. With G1 left out of it, 6.5 / 8.5 (76%). _Corrected at writing_: the approval message gave 8 of 16 (50%) and 14 of 22 (64%), a mis-sum (G1–G3 were 14.5); the sweep added to G1 afterwards (user, 2026-12-20) makes 15.5.
- 🟡 **Operational SP**: 2 / 15.5 (**13%**); 2 / 21.5 (9%) with G4 — ✅ ≤25% (G2's refresh).
- 🟤 **Auto-Generated SP**: 7 / 15.5 (**45%**) in **1 group**, all of it G1, which rule 3 puts outside the 🟤 caps (data loss and security). Capped 🟤 work: **0** — ✅ (rule 2: no debt rides along this week). Rule 3's cap on missing tests (one group, ~25%) starts at the Dec 27 re-plan; this week's G1 predates it.
- **Minimum group size**: ✅ every group is ≥2 SP.
- **Daily capacity**: ~4–5 SP a day measured; 15.5 SP for G1–G3 over five days fits, 21.5 with G4 at the high end; G4 is what spills (rule 7).
- **Cleanup Week status**: normal — Cleanup Weeks are retired for this repository (rule 2).
- **Last Cleanup Week**: December 14–18, 2026 (the 7th; three of five groups, all merged Dec 9–10). No next one under rule 2.
- **Weekly Reviews**: not this week (rule 6); next about January 4–8, 2027.
- **Compliance**: ⚠️ deviation — 🔵 is 42% without G4, because rule 3 schedules the exempt G1 first; the floor is met once G4 starts. The planning prompt's every-week Weekly Reviews and its Cleanup-Week cadence are replaced for this repository by rules 6 and 2 (user rulings 2026-12-15 and 12-20).
- _Denominator note_: Y = 15.5 SP (G1–G3), or 21.5 with G4; no ⚪ Overhead this week. No Deploy Window (auto-deploy: no). No owner queue (no OWNER-QUEUE.md). No night runner.

---

## Weekly Challenge 🏆

**The security and data-loss test gaps** (Group G1, Mon–Tue).

**Why this one**: rule 3 makes it the week's first group, and it is the riskiest: these are the checks that keep file access inside the folders you picked, keep a bad IPC call from reaching its handler, and keep ratings and caches whole. The stretch is the bar, not the size: every new test is shown failing against its planted bug with the hub's runner, not just passing, and nothing is closed on the hub's first read alone. A deviation from the prompt's default, a 🔵 challenge (🟤 correctness only in Cleanup Weeks), by your approval of 2026-12-20.

---

## Previous Week Summary

### Week: December 14 – December 18, 2026 — 🧹 Cleanup Week (7th) — ⚠️ Three of five groups delivered, all early (Dec 9–10); two never started

**Early**: G1 (E2E side by side) started early by user ruling and merged on Thursday 2026-12-10 (`4861a54`), with G2 (`b80d758`) and G4 (`9a81b8e`) the same day, all **before** the header Monday. **Not delivered**: G3 (the `CLAUDE.md` audit, 4.5 SP) and G5 (Weekly Reviews, 5 SP) never started; there is no commit between the G4 closeout `9a8d70f` (12-10) and the 12-20 intake `1fe11f2`. No `**Spillover**` line, since nothing was in flight. Neither group carries: the new work format (2026-12-20) moves the audit to its quarterly date (about 2027-01-17) and Weekly Reviews to monthly, from January's first planned week. No week went unplanned; this plan was written on Sunday 12-20, later than the Thu–Fri the last plan named. Archived under its **true** header week.

**Result**: 15 SP quota-counted planned + 5 overhead; 10.5 quota-counted SP delivered. **G1 🏆** E2E side by side (public PR #5 `4861a54`; review rounds of 4, then 0): each launch runs on its own temp profile, the load flakes reproduced and fixed, `closeApp`'s error-box read time-limited, and a second worker from free memory; the `REVIEW.md` trial ended `drop` on its first vehicle (user ruling). **G2** gate and tooling fixes (public PR #8 `b80d758`; 9, 3, 0, then 0): root-level renderer files count under the combined ceiling (17,232), the secret scan knows two more token shapes, the formatter test writes no probe files, and `npm run format:check` ignores the security-scan folders. **G4** small app fixes (public PR #9 `9a81b8e`; 0 findings): five fixes, with both ceilings raised by your approval (9,935 and 17,295). Test deltas in [DONE.md](DONE.md), not restated here.

**Velocity learning**: 10.5 SP in two days (Dec 9–10), then eight days with no commit. Process learning: the second Cleanup Week in a row (#6 and #7) whose `CLAUDE.md` audit and Weekly Reviews never started; the new work format runs maintenance when its trigger fires (rule 5) and Weekly Reviews monthly (rule 6), instead of on a cadence.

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
