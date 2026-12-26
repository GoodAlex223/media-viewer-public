# Roadmap

Long-term vision, active themes, and releases.

**Last Updated**: 2026-12-26 <!-- G3 (plan 2026-12-26_g3-ai-pro-results.md): Fetch's engine is settled, and the January stop says when a Fetch-first start would land. A status edit: the 2-month clock still runs from 2026-12-23. --> <!-- Prior (2026-12-23): G2, close 2026 and set up 2027 (plan 2026-12-23_g2-close-2026-plan-2027.md): a refresh. The 2027 plan is new, the board and the v2 phases follow its order, and v2 complete moves from about May to mid-November 2027, by the user's rulings of 2026-12-23. The 2-month clock restarts here. --> <!-- Prior (2026-12-06): G1 closeout: v2 P1b done (public PR #2, merge `fa24bad`), ahead of its Dec 7–11 week; a status edit only. -->

---

## Vision

Make Media Viewer the most efficient tool for collecting, reviewing, rating and keeping large media collections, with intelligent sorting and prediction capabilities.

---

## Current Phase

**Phase**: v2 — modules and redesign ([v2 spec](../superpowers/specs/2026-10-22-v2-modules-design.md))
**Focus**: Block 1 of the [2027 plan](#2027-plan), an AI sort to trust. v2 is still built inside the working app, one shippable phase at a time (no rewrite), with the renderer shrinking in every phase and the 24k-folder gains held
**Timeline**: Nov 2026 to about mid-November 2027 (soft). The date assumes about 6 SP a week on the plan's blocks from 2027-01-04, and estimates about 1.9× too low (§ 2027 Plan, The pace)

---

## 2027 Plan

The user's ideas lead 2027, four above all: a precise AI sort trained on the user's folders, fetching, compression and Telegram (user, 2026-12-23). They come first and the rest of v2 follows, an order the user chose over keeping v2's own and over starting with the redesign. The review of 2026 behind it is [YEAR-2026.md](YEAR-2026.md); the reasoning is in the [plan's design](../superpowers/specs/2026-12-23-g2-close-2026-plan-2027-design.md).

Every date is soft. Story points are the v2 spec's (§ 14), except those marked "guess", which nobody has estimated properly yet.

| Block | What | SP | Soft date |
| ----- | ---- | -- | --------- |
| **1. An AI sort to trust** | The ranking test (3, guess) → P4a `features`, with CLIP fp32 (15) → A1, with the metadata gap closed (3, guess) → P4b, the `ai-sort` module (12) → the safe pile (5, guess) | 38 | end of March |
| **2. Fetch** | The look of the whole app, its new visual style included, sketched with the user (2, guess) → P2, side panel and jobs tray (6) → P3a, job runner (8) → P3b, `fetch` (9) | 25 | late May (provisional) |
| **3. Telegram** | The user's own bot (13, guess) | 13 | late June |
| **4. Compression** | P4d, JPEG XL decode pool (4) → P5, `compression` (16) | 20 | early August |
| **5. Finish v2** | P4c, Group copies (4); P6a, control registry (10); P6b, the `tournament` module (10); P7, finish (13–18); the older screens restyled (8, guess) | about 47.5 | mid-November |

About 143 SP in all. Why this order:

- **A1 comes after P4a**: its recorded gate is a re-check on the fp32 vectors P4a brings (BACKLOG 🟤 [2026-11-06]). Its 3 SP is a guess, and likely low: it counts the scaling and the solver, not the metadata fix, ranking by margin, a limit on the fit's time or the re-check. A1's plan re-sizes it.
- **P4a runs before P2**: its background re-embedding shows in today's progress card, and moves to the jobs tray in P2.
- **P4b runs before P3a**, which brings the per-module app-data store: until then the AI sort's model cache keeps today's own channels, and A1's optional skip records wait. P4b's plan confirms this against the code.
- **Telegram needs P4b and P3a**: the AI sort's scores and guarded file actions, and a program with network access. Fetch comes first so that its Inbox can be one of the bot's sources.
- **Compression comes after `features` and `ai-sort` are modules**, as spec § 14 already requires.
- **The rest of the redesign comes last.** That is this order's price: the app keeps its weak look longest, and the user accepted it. Block 2's sketch limits it, since every screen built after it uses the new style.
- **Fetch's engine is settled** (user, 2026-12-26): it runs `media_parser` as its only downloader ([design](../superpowers/specs/2026-12-26-g3-ai-pro-results-design.md)). P3b keeps its place and its 9 SP. The date stays provisional: before P3b is built, `media_parser` needs the additions in the design's Appendix A, part B. Its own draft design (2026-12-27) estimates about 14 SP for items 3–6 of that list; items 7–9 are not sized yet. This plan counts none of it.

**The pace.** The dates assume about 6 SP a week on these blocks from 2027-01-04, with estimates about 1.9× too low: weeks from January 4 = SP so far × 1.9 ÷ 6. The 1.9 is the higher of the two overruns measured, in the weeks of October 12 and 19 (the other was 1.6). On top of the 6 SP come the always-first bugs of BACKLOG § Process Rules, rule 3 (8 bugs and 14 SP on 2026-12-23, at most one group a week), and small picks beside the blocks. When the plan slips, later blocks move and block 5 leaves the year first; no scope is cut to hold a date. The 2-month refresh re-dates the blocks from the pace measured since the last one.

**The safe pile (block 1).** The user wants to filter a collection of 100,000 or more files without looking at each one, and calls losing a file they would have liked "real pain". So the target is a safe bottom as well as a strong top:

- **The limit**: of the files the user would have liked, at most 1 in 100 lands in the pile they never look at.
- **The measure, clearance at 1%**: with the cut at that limit, the share of the files the user would _not_ have kept that lie below it. It is measured per taste and never pooled.
- **The target**: at least 25% on at least one real taste. Clearance has not been measured. If scores were bell-shaped, today's ranking (0.724 ROC AUC on the larger taste) would give an estimated 7%, the best variant tried so far (0.782) about 11%, and 25% would need about 0.88. The ranking test replaces these estimates with a measured baseline.
- **The pile goes to a holding folder.** Nothing is deleted by itself, and the pile stays out of training until the user confirms it. Below 25% it does not ship: the better sort does, the pile waits, and the plan moves on to Fetch.
- **Where the numbers come from**: clearance is computed on held-out files from the folders the user has already sorted, since a few hundred ratings are too few to show a limit of 1 in 100. The user's part is a few hundred neutral ratings, files rated in an order no model picked. They check the clearance and decide between models.

**A stop after the ranking test (user, 2026-12-23).** In January, once the test has measured clearance, the user sees the number before P4a starts and decides: go on with block 1, or start Fetch first. Fetch first would land about early March instead of late May, at the pace above (28 SP with the ranking test). Neither date counts the work in `media_parser`: about 14 SP by its draft design for most of it, with three smaller items not sized yet, so at least about a month more if it comes out of the same weekly pace. P4a and P4b, 27 of the block's 38 SP, are needed by Telegram and compression in any case, so what the number decides is mainly their place in the order and whether A1 and the safe pile are worth their 8 SP, both guesses.

The user asked for a strict limit; the 1 in 100 and the 25% are Claude's figures, open to correction.

**Telegram (block 3).** Each user creates and runs their own bot, for their own data, with one owner and no other users. The main use is sorting media from a phone in the order the AI sort made, from one of the user's folders or from Fetch's Inbox. Like, Dislike, Skip and Undo act on the real files on the PC, through the same guard as the desktop. The PC must be on, and every file viewed passes through Telegram's servers. The bot gets its own spec, which settles who may command it and where its token is kept. This lifts two recorded non-goals, GOALS' "Mobile support" and v2 spec § 3's Telegram bot (user, 2026-12-23). There is still no mobile app.

**What counts as v2.** _v2 complete_ is still P1a–P7, plus the new look. The ranking test, the safe pile, the sketch and Telegram run beside the phases, as A1 already does.

**What 2027 does not hold.** The largest ones, so that nobody reads "all my ideas" into the plan. Every open 🔵 entry that no block names stays in [BACKLOG.md](BACKLOG.md), and comes in only if the pace allows or as a small pick beside a block:

- text search;
- lossy compression, and compression driven by the AI score;
- modules or models kept outside this repository;
- custom rating layouts and thumbnails;
- several ranked like and dislike folders;
- saved, named models, and packaging the AI sort for other people;
- a Delete button and the storage-triage queue;
- showing media from links without downloading it;
- a faster graph-build phase in the similarity sort.

---

## Theme Board

Work flows each planning session from [BACKLOG.md](BACKLOG.md) → [WEEKLY.md](WEEKLY.md); this board is the strategic map of where the themes sit, not a duplicate task list. The v2 phase IDs (P1a, P1b, …) are the spec's § 14 rows, and the blocks are the 2027 plan's above.

### Now

**Block 1, an AI sort to trust:**

- **The ranking test**: how well the AI sort puts would-be likes at the top and unwanted files at the bottom ([TODO.md](TODO.md) 🟠). Clearance comes from the folders already sorted; the user's neutral ratings check it and decide between models. It comes first, so that every later step has a baseline, and the user decides on the rest of the block from its number.
- **v2 P4a — `features`**: CLIP in a utility process, with the fp32 file.
- **A1 — the like-model learner fix**, with the metadata gap closed (spec § 12.3), shipped only if it passes its gate.
- **v2 P4b — `ai-sort`**: the AI sort as a module, which absorbs MLManager's sort half.
- **The safe pile**: files the AI is sure the user would not keep, moved to a holding folder.

### Next

- **Block 2, Fetch**: the sketch of the whole app's look with its new visual style, then **v2 P2** (the side panel, the jobs tray, F1 tabs), **P3a** (the job runner) and **P3b** (`fetch`: links → an Inbox folder → rate). The downloader research is read (G3, 2026-12-26): P3b runs `media_parser`; the build waits for the additions `media_parser` needs, the plan does not.
- **Block 3, Telegram**: the user's own bot, to sort their files from a phone in the order the AI sort made.

### Later

- **Block 4, compression**: **v2 P4d** (the JPEG XL decode pool), then **P5** (`compression`: lossless JPEG XL in place, revertible until Finalize). It ports the user's `media_compression` idea, re-implemented in the app.
- **Block 5, finish v2**: **P4c** (Group copies); **P6a** and **P6b** (the control registry, which carries the [2026-05-25] UI-architecture overhaul, then `tournament`); **P7** (the responsive pass, UI zoom, the CompareManager core split, installing renderer-only modules from a file), with the older screens restyled. `media-viewer.js` ends below 6,000 lines.
- **v2 P8 — packaging (optional)**: an installer for Windows (Linux dropped 2026-11-11).
- **Progressive loading** — thumbnail / lowest-quality-first display while full media loads. BACKLOG [2026-04-08]. Not part of v2.

> **Drained on 2026-12-23**: v2's pilot and the small tasks beside it. **P1a**, the module host, 2026-11-14 (PR #100, merge `4008890`). **P1b**, the `similarity` module, 2026-12-06 (public PR #2, merge `fa24bad`), which absorbed the planned SortingManager extraction. The AI research harness on the user's own folders, 2026-11-06 (PR #97; its outcome was _wait_). The LICENSE file, 2026-10-30 (PR #93). The blocking line ratchet, 2026-10-30 (PR #94). A1, listed beside them, is block 1's.

> **Moved into v2 on 2026-10-27**: the _add-on / extension system_ (Later) was designed as v2 (PR #88, merge `dc92eae`), and its steps are v2's phases above. Platform integrations and link-based rating became `fetch` (P3b), and the compression port became `compression` (P5). The _UI architecture overhaul_ (Next) became P2, P6a and P7.

> **Drained on 2026-10-27**: the _24k-folder performance_ theme. The AI-sort half shipped in PR #64 (2026-07-20), and the similarity sort moved off the renderer in PR #85 and PR #87 (2026-10-25), closing GOALS Objective 1. Speed at 24k is now a v2 rule, checked by the user's smokes (spec § 15). The graph-build phase is BACKLOG 🔵 [2026-10-25].

> **Drained on 2026-10-27**: the work that shipped outside the board, Oct 12–23. The sorting-session workflow: like-or-skip (PR #79), the retrain fix (PR #80) and recently opened folders (PR #81). The security findings fix (PR #78) and page-load confinement (PR #84). The feature-cache wipe fix (PR #86). None holds a board slot. Their follow-ups (keeping the hash and AI sorts from running together, a Delete action, file-size weighting) stay in BACKLOG and come in as weekly picks beside v2 (user ruling 2026-10-27). The Sep 2 – Oct 9 work (rating and tournament UX, ML integrity) came in through BACKLOG intake, as the 2026-08-27 note below expected.

> **Drained on 2026-08-27**: the _rating & tournament UX polish_ theme is no longer a standing Now item — tournament undo reliability, the mouse-wheel guard, header auto-hide (PR #65) and bulk-rate re-pair avoidance (PR #66) all shipped. Further items of this kind re-enter through normal BACKLOG intake from 24k dogfooding rather than holding a board slot.

---

## Releases

### v1.1 — Polish Release ✅ Shipped

**Theme**: Core stability and UX refinement
**Status**: ✅ Complete (retro-declared 2026-08-27; scope long since exceeded)

Named features:

| Feature                 | Status             | Notes                                               |
| ----------------------- | ------------------ | --------------------------------------------------- |
| Video fullscreen toggle | ✅ Shipped 2026-02 | Later extracted into FullscreenManager              |
| Visual scale controls   | ✅ Shipped         | Zoom slider + popover; E2E-covered (`zoom.test.js`) |

Shipped far beyond the v1.1 scope (Feb–Aug 2026): Tournament mode (Swiss engine, persistence, session undo), JXL + animated-JXL viewer, CLIP semantic sorting + 576-dim ML pipeline, bulk-rate corrective training, an automated unit + E2E test suite (`npm test` / `npm run test:e2e` give the current counts), keyboard-shortcut customization, local quality gates (pre-commit secret scan/lint/unit; conditional pre-push E2E).

### v2 — Modules and Redesign 🔄 In Progress

**Theme**: A small core with first-party modules that can be switched on and off, a module host, and a redesigned shell, built incrementally inside the working app ([v2 spec](../superpowers/specs/2026-10-22-v2-modules-design.md) § 2)
**Status**: 🔄 In Progress — P0 (the prerequisites) done 2026-10-27; P1a done 2026-11-14 (PR #100); P1b done 2026-12-06 (public PR #2)
**Done when**: P1a–P7 meet their exit criteria (spec § 14; P8 is optional), with `media-viewer.js` below 6,000 lines, the older screens in the new look (user, 2026-12-23) and the unit and E2E suites green on Windows at every phase exit (Linux dropped 2026-11-11, user ruling).

| Phase | Scope | Status |
| ----- | ----- | ------ |
| P0 Prerequisites | G2 PR 2 merged (PR #87); the spec approved (2026-10-22, merged in PR #88); the board change and the § 19 BACKLOG entries (G5) | ✅ Done 2026-10-27 |
| P1a | Module host | ✅ Done 2026-11-14 (PR #100, merge `4008890`) |
| P1b | `similarity` (the pilot) | ✅ Done 2026-12-06 (public PR #2, merge `fa24bad`) |
| P4a | `features`, with CLIP fp32 | ⬜ Planned (block 1) |
| A1 | The like-model learner fix (outside the phases; its gate needs P4a's fp32 vectors) | ⬜ Planned (block 1) |
| P4b | `ai-sort` | ⬜ Planned (block 1) |
| P2 | Shell part 1: side panel, jobs tray, F1 tabs | ⬜ Planned (block 2) |
| P3a / P3b | Job runner and tools / `fetch` | ⬜ Planned (block 2) |
| P4d | JPEG XL decode pool | ⬜ Planned (block 4) |
| P5 | `compression` | ⬜ Planned (block 4) |
| P4c | Group copies | ⬜ Planned (block 5) |
| P6a | Control registry | ⬜ Planned (block 5) |
| P6b | `tournament` | ⬜ Planned (block 5) |
| P7 | Finish: responsive pass, UI zoom, CompareManager, install from a file; the older screens restyled in the new look | ⬜ Planned (block 5) |
| P8 | Packaging (optional) | ⬜ Optional |

The rows stand in the 2027 plan's order, not the spec's (v2 spec § 21, 2026-12-23).

**Every phase** shows net `wc -l media-viewer.js` ≤ 0 in its PR (spec § 11.1), enforced by the blocking line ratchet (in place since 2026-10-30, PR #94: a pre-push check on the merge into `origin/main`). A second ceiling counts the renderer plus `core/` (since 2026-12-06) and the root-level renderer files (since 2026-12-10). On 2026-12-23 `media-viewer.js` is 9,935 lines and the combined count 17,295 ([GOALS.md](GOALS.md) G-7); the renderer was 11,674 before P1b.

**Target**: mid-November 2027 (soft), the end of the 2027 plan's block 5, at the pace stated there.

> **Superseded 2026-12-23**: the earlier target, about May 2027, assumed v2 would take ~12 SP of each normal week (user ruling 2026-10-28). Since 2026-12-15 this is a lower-priority project, with about 6 SP a week for the 2027 plan's blocks, which hold the user's ideas outside v2 as well.

### v2.0 — Modularization ↪ Absorbed into v2 (2026-10-27)

**Theme**: Carve the monolithic renderer into manager modules (v2.0 pattern: stateful manager class + constructor-injected host callbacks)
**Status**: ↪ Absorbed into v2 on 2026-10-27 (v2 spec D1). The v2.0 pattern still applies inside v2's core (spec § 11.1).

| Module                                                                          | Outcome |
| ------------------------------------------------------------------------------- | ------- |
| FullscreenManager (`fullscreen.js`)                                             | ✅ Extracted |
| TournamentManager (`tournament.js`) + TournamentEngine (`tournament-engine.js`) | ✅ Extracted; the whole of tournament mode becomes the `tournament` module in P6b |
| MLManager                                                                       | 🟡 Training half extracted (`ml-training.js`, PR #68); the sort half becomes `ai-sort` in P4b |
| `FeatureCacheStore` (`feature-cache-store.js`)                                  | ✅ Extracted (PR #86, not in the original plan) |
| ZoomManager (`zoom.js`)                                                         | ✅ Extracted (PR #90, `48762e8`), before v2 began; P7 keeps only the CompareManager split |
| SortingManager                                                                  | ↪ Becomes the `similarity` module (P1b) |
| CompareManager                                                                  | ↪ A core split in P7 |

Originally-planned v2.0 features delivered early: automated testing (Vitest + Playwright, hook-enforced), keyboard-shortcut customization.

> **Why it was absorbed.** `media-viewer.js` went from ~7,900 lines (2026-07-12) to 9,418 (2026-08-27) and 11,945 (2026-10-25), while only `MlTrainingManager` and `FeatureCacheStore` moved out in that window. Extracting one manager at a time lost ground to feature work. v2 gives features a module boundary to land behind, and forbids renderer growth in any phase.

---

## Completed Milestones

### v1.0 — Core Features ✅

- [x] Media browsing with keyboard navigation
- [x] Rating system (like/dislike/special)
- [x] Compare mode for side-by-side viewing
- [x] Visual similarity sorting (VP-Tree, MST)
- [x] ML-based prediction sorting
- [x] Image zoom and pan
- [x] Face detection
- [x] Sorting result caching
- [x] Background feature extraction

---

## Ongoing

- Keep documentation current with codebase (planning-session staleness check — see [README.md](README.md) § Strategic Review)
- Performance monitoring for large media collections
- Security review of file operations

---

## Principles

1. **Efficiency first**: Operations should feel instant for the user
2. **No data loss**: File operations must be safe and reversible (undo)
3. **Progressive enhancement**: Advanced features (ML, similarity) enhance but don't block core workflow
4. **The core stays small**: new features land in modules by default, behind an enforced boundary (v2 spec G-1; the user's April note: don't clutter the core "with functionality the user may not even need")

---

_See [WEEKLY.md](WEEKLY.md) for the current week's plan._
_See [MILESTONES.md](MILESTONES.md) for key dates._
_See [BACKLOG.md](BACKLOG.md) for the full idea/task pool._
