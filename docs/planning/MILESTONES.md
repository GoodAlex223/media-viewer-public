# Milestones

Key targets with dates.

**Last Updated**: 2026-12-26 <!-- G3 (plan 2026-12-26_g3-ai-pro-results.md): the Fetch block's dependency and risk. A status edit: the 2-month clock still runs from 2026-12-23. --> <!-- Prior (2026-12-23): G2, close 2026 and set up 2027 (plan 2026-12-23_g2-close-2026-plan-2027.md): a refresh. Five milestones, one for each block of the 2027 plan; v2 complete moves from about May to mid-November 2027, by the user's rulings of 2026-12-23. The 2-month clock restarts here. --> <!-- Prior (2026-12-06): G1 closeout: P1b done (public PR #2, merge `fa24bad`), ahead of its Dec 7–11 week. The v2 pilot is complete: the user ruled the same day that P1b's Task 13 run counts as the 24k smoke, and the section moved to Completed Milestones. -->

---

## Overview

Milestones are significant checkpoints. They should be:

- **Specific** — Clear definition of "done"
- **Measurable** — Objectively verifiable
- **Time-bound** — Has a target date

---

## Upcoming Milestones

One milestone for each block of the [2027 plan](ROADMAP.md#2027-plan). Every date is soft: it assumes about 6 SP a week on the blocks from 2027-01-04, with estimates about 1.9× too low. When one slips, the ones after it move.

### 🎯 An AI sort to trust (block 1)

**Target Date**: end of March 2027 (soft)
**Status**: ⬜ Not started — the ranking test opens it

**Definition of Done**:

- [ ] Clearance at 1% is measured before and after: of the files the user would not have kept, the share that can leave unseen while at most 1 in 100 would-be likes goes with them
- [ ] The user's neutral ratings are collected
- [ ] After the ranking test, before P4a starts, the user has seen the measured clearance and decided whether to go on or start Fetch first (user, 2026-12-23). Fetch first would land about early March, the work in `media_parser` not counted
- [ ] The combined learner change (A1 with the metadata gap closed) has shipped, or its gate has ruled it out
- [ ] P4a and P4b meet spec § 14
- [ ] The safe pile has shipped, or its wait is recorded with the number

**Dependencies**: a few hundred neutral ratings from the user; P4a before A1's gate

**Risks**:

- **Clearance may not reach the 25% target.** It has not been measured. The estimates are about 7% today and 11% for the best variant tried so far, and what the fp32 file adds on the user's folders is unknown. Then the better sort ships, the safe pile waits, and the plan moves on to Fetch
- **The block waits on the user's ratings.** Without them the ranking test cannot decide between models
- **The January stop can reorder the plan.** If the user starts Fetch first, this date and the ones after it are re-dated then
- 11 of its 38 SP are guesses (the ranking test, A1 and the safe pile). A1's 3 is likely low: it counts the scaling and the solver, not the metadata fix, ranking by margin, a limit on the ~50 s fit or the gate's re-check. A1's plan re-sizes it

### 🎯 Fetch (block 2)

**Target Date**: late May 2027 (soft, provisional)
**Status**: ⬜ Not started

**Definition of Done**:

- [ ] P2, P3a and P3b meet spec § 14: links → Inbox → rate

**Dependencies**: the look of the whole app, sketched with the user before P2; the additions `media_parser`, Fetch's only downloader, needs before P3b is built ([design](../superpowers/specs/2026-12-26-g3-ai-pro-results-design.md), Appendix A, part B)

**Risks**:

- The work in `media_parser` is not in the block's SP: about 14 SP by its own draft design (2026-12-27), with items 7–9 of Appendix A not sized yet. P3b's plan re-sizes the module

### 🎯 Telegram (block 3)

**Target Date**: late June 2027 (soft)
**Status**: ⬜ Not started

**Definition of Done**:

- [ ] From a phone, the user sorts one of their folders in AI order, and every action and undo matches what the desktop would do
- [ ] Fetch's Inbox works as a source, beside the user's folders
- [ ] Anyone but the bot's owner is refused, shown by a test

**Dependencies**: P4b (scores, guarded file actions) and P3a (programs with network access); Fetch, for the Inbox as a source

**Risks**:

- 13 SP is a guess until the bot has its own spec
- Every file viewed passes through Telegram's servers, and a large video needs a smaller preview
- The bot is a new way into the user's files: who may command it and where its token is kept are settled before any code

### 🎯 Compression (block 4)

**Target Date**: early August 2027 (soft)
**Status**: ⬜ Not started

**Definition of Done**:

- [ ] P4d and P5 meet spec § 14

**Dependencies**: `features` and `ai-sort` as modules (P4a, P4b), P3a's job runner

**Risks**:

- It replaces files in place, so its recovery from a stop at any step is tested before the user's folders see it

### 🎯 v2 complete (block 5)

**Target Date**: mid-November 2027 (soft)
**Status**: 🟡 In Progress — P0 done 2026-10-27, P1a 2026-11-14, P1b 2026-12-06

**Definition of Done**:

- [ ] P1a–P7 meet their exit criteria (spec § 14); P8 packaging is optional
- [ ] `media-viewer.js` below 6,000 lines by the end of P7, and the combined count (the renderer, `core/*.js` and the root-level renderer files, 17,295 on 2026-12-23) below 11,945 lines (§ 11.1; GOALS G-7)
- [ ] Unit and E2E suites green on Windows at every phase exit (Linux, G-8, dropped 2026-11-11 by user ruling)
- [ ] `CLAUDE.md` rules for moved code live in path-scoped `.claude/rules/` files (§ 14, D24)
- [ ] The older screens carry the new look

**Dependencies**: blocks 1, 2 and 4; the look chosen in block 2

**Risks**:

- It is last, so it takes every earlier slip, and it is the first to leave the year
- About 47.5 SP, of which the restyle (8) is a guess

---

## Milestone Timeline

```
2026                      2027
Q3            Q4          Q1            Q2                Q3             Q4
 │             │           │             │                 │              │
 ▼             ▼           ▼             ▼                 ▼              ▼
[24k AI-sort] [v2 pilot]  [AI sort      [Fetch] [Telegram] [Compression] [v2 complete]
 ✅ 07-20      ✅ 12-06     to trust]     late    late       early         mid-
                           end of        May     June       August        November
                           March
```

| Milestone                     | Target Date                      | Status                   |
| ----------------------------- | -------------------------------- | ------------------------ |
| 24k AI-sort smooth end-to-end | July 2026                        | ✅ Complete (2026-07-20) |
| v2 pilot (P1a + P1b)          | early January 2027 (soft)        | ✅ Complete (2026-12-06) |
| An AI sort to trust           | end of March 2027 (soft)         | ⬜ Not started           |
| Fetch                         | late May 2027 (soft, provisional) | ⬜ Not started          |
| Telegram                      | late June 2027 (soft)            | ⬜ Not started           |
| Compression                   | early August 2027 (soft)         | ⬜ Not started           |
| v2 complete                   | mid-November 2027 (soft)         | 🟡 In Progress           |
| v2.0 modularization complete  | Q4 2026 (soft)                   | ↪ Retired 2026-10-27     |

---

## Completed Milestones

### ✅ v2 pilot: the module host and the `similarity` module (P1a + P1b)

**Completed**: 2026-12-06 (target was early January 2027, soft — met early)
**Result**: Ahead of schedule

**What was delivered** (against the [v2 spec](../superpowers/specs/2026-10-22-v2-modules-design.md) § 14 exit criteria):

- [x] An empty module loads, fails safely, cascades and toggles from the Modules tab (P1a) — ✅ 2026-11-14, PR #100 (merge `4008890`)
- ~~Today's app and both suites run on Linux as well as Windows (P1a)~~ — dropped 2026-11-11 (user ruling: v2 is Windows only)
- [x] The similarity sort runs as the `similarity` module with no change in behaviour, its tests keeping their assertions (P1b, § 12.1) — ✅ 2026-12-06, public PR #2 (merge `fa24bad`)
- [x] The user's 24k smoke after P1b, with startup, navigation and sort timings recorded against today's (§ 15) — ✅ 2026-12-06, by the user's ruling: P1b's Task 13 run counts. On the 31,913-file folder, one cold sort per build with Next pressed every 3 s against the pre-P1b build: sort 912 s against 909 s, Next's median 168 ms (171), its 95th percentile 218 ms (217). Launch (+1.0%) and folder load (+1.9%) were timed on a 6,745-file folder ([P1b plan](../archive/plans/2026-12-04_v2-p1b-similarity-module.md) § 4, Task 13)
- [x] Net `wc -l media-viewer.js` ≤ 0 in each phase's PR, under the blocking line ratchet — P1a ended at 11,561, under its starting 11,597; P1b's PR 1 11,674 → 11,531 and its PR 2 → 9,911

P1b, estimated at ~10 SP for Dec 7–11, ran Dec 4–6 in two PRs.

### ✅ 24k AI-sort smooth end-to-end

**Completed**: 2026-07-20 (target was July 2026 — met)
**Result**: On Time

**What was delivered** (against the original Definition of Done):

- [x] Sort-by-Predicted shows a determinate progress card immediately (no silent ~40s wait)
- [x] Cached features are served — no redundant re-extraction on a warm cache
- [x] Cancel aborts the AI-sort path mid-run
- [x] Verified by a manual smoke on the real 24,000+ file folder — all 5 checks passed on a **20,929-file** folder

Shipped via PR #64 (merge `d1b6cc5`). Two defects were found and fixed **before** merge rather than deferred: an external-review data-loss regression (`1538421`) and a smoke-triggered cache-corruption route (`6d97c55` + `7d279ff`).

> **Scope note**: this milestone covered the _AI-sort_ path only. The separate PR2 slice — hash/similarity sort off the renderer thread — shipped on 2026-10-25 (PR #85 and PR #87) and closed [GOALS.md](GOALS.md) Objective 1; it was a Key Result there, never part of this milestone.

### ✅ v1.1 Polish Release

**Completed**: retro-declared 2026-08-27 (named features shipped 2026-02)
**Result**: Scope exceeded many times over

**What was delivered** (against the original Definition of Done):

- [x] Video fullscreen toggle — shipped 2026-02-05, later extracted into FullscreenManager
- [x] Visual scale controls — zoom slider + popover, E2E-covered (`zoom.test.js`)
- [x] "Manual testing checklist passed" — superseded: hook-enforced unit + E2E suites (`npm test` / `npm run test:e2e` give the current counts), plus per-PR manual smokes
- [x] "All documentation up to date" — satisfied by the 2026-08-27 strategic-doc refresh

Beyond scope: Tournament mode, JXL viewer, CLIP semantic sorting, bulk-rate training, automated test suite, shortcut customization, local quality gates.

### ✅ v1.0 Core Features

**Completed**: 2025-12
**Result**: On Time

**What was delivered**:

- Media browsing with keyboard navigation
- Rating system (like/dislike/special)
- Compare mode for side-by-side viewing
- Visual similarity sorting (VP-Tree, MST)
- ML-based prediction sorting
- Image zoom and pan
- Face detection
- Sorting result caching
- Background feature extraction

---

## Retired Milestones

### ↪ v2.0 modularization complete

**Retired**: 2026-10-27 — absorbed into v2 ([v2 spec](../superpowers/specs/2026-10-22-v2-modules-design.md) D1; see [ROADMAP.md](ROADMAP.md) § Releases for what it extracted)
**Original target**: Q4 2026 (soft)

Its Definition of Done named four extractions. ZoomManager shipped (PR #90, 2026-10-26). SortingManager becomes the `similarity` module (P1b), MLManager's sort half becomes `ai-sort` (P4b), and CompareManager becomes a core split (P7). Its line target, "< ~6,000 after the four extractions", was re-baselined to v2's (GOALS Objective 2, G-7).

---

## Health Summary

| Status         | Milestones                                                  |
| -------------- | ----------------------------------------------------------- |
| ✅ Complete    | v1.0 Core Features, v1.1 Polish, 24k AI-sort smooth, v2 pilot |
| 🟡 In Progress | v2 complete                                                 |
| ⬜ Not started | An AI sort to trust, Fetch, Telegram, Compression           |
| ↪ Retired      | v2.0 modularization complete                                |

---

_See [ROADMAP.md](ROADMAP.md) for release context and the theme board._
_See [TODO.md](TODO.md) for tactical tasks toward milestones._
