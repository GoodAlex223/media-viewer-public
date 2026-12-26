# Goals

Project objectives and success metrics.

**Last Updated**: 2026-12-26 <!-- G3 (plan 2026-12-26_g3-ai-pro-results.md): G-4's engine is settled. A status edit: the 2-month clock still runs from 2026-12-23. --> <!-- Prior (2026-12-23): G2, close 2026 and set up 2027 (plan 2026-12-23_g2-close-2026-plan-2027.md): a refresh. Objectives 3 (the AI sort) and 4 (Telegram) are new, Objective 2 moves to mid-November 2027 and gains the new look, and three non-goals are reworded for the bot, by the user's rulings of 2026-12-23. The 2-month clock restarts here. --> <!-- Prior (2026-12-10): G2 gate and tooling fixes: a status edit only. G-7's combined count now takes the root-level renderer files (9,911 + 1,632 + 5,689 = 17,232; 17,175 until the PR #8 review counted two shared libraries), over its 11,945 target, which stays the end-of-v2 goal (G2 spec D3). -->
**Review Cycle**: Continuous — planning-session staleness check (see [README.md](README.md) § Strategic Review)

---

## Mission

Provide the most efficient desktop tool for collecting, reviewing, rating and keeping large media collections, with intelligent sorting.

---

## Current Objectives

### Objective 2: v2 — modules and redesign

**Description**: Build v2 inside the working app, one shippable phase at a time: a small core (open a folder, view, rate, compare, undo), first-party modules that can be switched on and off, a module host, and a redesigned shell ([v2 spec](../superpowers/specs/2026-10-22-v2-modules-design.md) § 2). It absorbs the v2.0 modularization release (spec D1, re-baselined 2026-10-27). v2.0 had extracted FullscreenManager, TournamentManager with TournamentEngine, `MlTrainingManager` (MLManager's training half), `FeatureCacheStore` and ZoomManager (PR #90); its remaining managers became v2 phases.

**Key Results** (the spec's goals, § 3, and the phases that deliver them, § 14):
| Key Result | Target | Current | Status |
|------------|--------|---------|--------|
| G-1 Core identity: a written, enforced line between core and modules, so new features land in modules by default | § 5's split, enforced by rules M-1 and M-2 (§ 6.2: a test and a lint, each shown able to fail by a planted violation, P1a) | Built in P1a (PR #100): M-1 and M-2 enforced by lint and a fail-closed boundary scan, each proven by planted violations; `similarity` ships as the first module since P1b (2026-12-06) | 🟡 |
| G-2 Modules the user connects: each module toggles on and off from a Modules page | P1a | Built in P1a (PR #100): F1's Modules section lists, toggles and restarts through the close flow; `similarity` is the first module it toggles (P1b, 2026-12-06) | 🟡 |
| G-3 Existing features move out unchanged: `similarity` (P1b), `ai-sort` (P4b), `tournament` (P6b) | Suites keep their assertions and stay green | `similarity` moved in P1b (public PR #2, 2026-12-06): its tests kept their assertions, both suites green; `ai-sort` and `tournament` not started | 🟡 |
| G-4 Fetch: links → an Inbox folder → rate | P3b | Not started; the engine is settled (2026-12-26): `media_parser` alone, which needs a few additions before Fetch is built | 🔴 |
| G-5 Compress: lossless JPEG XL in place, verified, revertible until Finalize | P5 | Not started | 🔴 |
| G-6 Redesign: the shell (P2), the control registry (P6a), the responsive pass (P7), and a new visual style (user, 2026-12-23), chosen with the user before P2 and carried to the older screens by the end | § 11.2, its "style unchanged" reversed 2026-12-23 (§ 21) | Not started | 🔴 |
| G-7 The renderer shrinks | Net `wc -l media-viewer.js` ≤ 0 in every phase's PR, enforced by a blocking line ratchet (user ruling 2026-10-27); the combined count below 11,945 lines (`03d25ac`): the renderer plus `core/*.js`, and since 2026-12-10 the root-level renderer files as well; `media-viewer.js` below 6,000 by the end of P7 (§ 11.1) | 17,295 lines (2026-12-23): `media-viewer.js` 9,935 + `core/*.js` 1,657 + 5,703 in the root-level `.js` files the combined count takes (every one not named in `scripts/renderer-line-ceiling-excluded.txt`), over the 11,945 target, which stays the end-of-v2 goal ([G2 spec](../superpowers/specs/2026-12-10-g2-gate-and-tooling-fixes-design.md) D3): about 4,700 of the root-level lines leave in P4–P6 (tournament, AI sort, features) or are deleted (face detection), so G-7 reads over until then. The renderer alone was 11,529 on 2026-10-27, 11,674 before P1b and 9,911 after it (2026-12-06); G4 of 2026-12-10 raised both ceilings with the user's approval. The ratchet's two ceilings are at the counts: `scripts/renderer-line-ceiling.txt` (the renderer alone) and `scripts/renderer-core-line-ceiling.txt` (the combined count), whose headers hold each change | 🟡 |
| ~~G-8 Runs on Windows and Linux~~ — **dropped 2026-11-11 (user ruling)**: v2 is Windows only; the Linux design is parked in BACKLOG 🔵 [2026-11-11] "Linux support: parked until wanted" | — | Windows only | ⛔ Dropped |

**Timeline**: P1a done 2026-11-14 (PR #100) and P1b 2026-12-06 (public PR #2), each ahead of its week; the rest follows the [2027 plan](ROADMAP.md#2027-plan)'s blocks, to mid-November 2027 (soft)
**Owner**: goodalex223

> **Why the re-baseline.** The August target, "< ~6,000 lines after the four extractions", needed ~5,400 lines out, while the renderer grew from 9,418 lines (2026-08-27) to 11,945 (2026-10-25). Four extractions of ZoomManager's size (−416 lines) could not reach it. v2's target moves whole clusters out (§ 11.1: about 5,050–5,550 lines by the end of P6) and forbids growth in any phase.

### Objective 3: An AI sort precise enough to trust

**Description**: The user wants to filter a collection of 100,000 or more files without looking at each one. A file they would have liked must not be lost on the way: losing one is "real pain" (user, 2026-12-23). So the sort needs a safe bottom as well as a strong top. It is block 1 of the [2027 plan](ROADMAP.md#2027-plan), which explains the measure.

**Key Results**:
| Key Result | Target | Current | Status |
|------------|--------|---------|--------|
| Clearance at 1%: of the files the user would not have kept, the share that can leave unseen while at most 1 in 100 would-be likes goes with them. Computed on held-out files from the folders already sorted, per taste, never pooled | At least 25% on at least one real taste (Claude's figures, open to correction) | Not measured; estimated at about 7% from today's ranking (0.724 ROC AUC on the larger taste) | 🔴 |
| The ranking test run on the user's neutral ratings | Run, with today's model as the baseline | Not started | 🔴 |
| The safe pile: files below the cut go to a holding folder | Shipped, or its wait recorded with the number | Not started | 🔴 |

**Timeline**: end of March 2027 (soft)
**Owner**: goodalex223

### Objective 4: Sort from a phone through Telegram

**Description**: Each user creates and runs their own bot, for their own data, and uses it to sort their files from a phone in the order the AI sort made (user, 2026-12-23). The PC does the work and holds the files. It is block 3 of the [2027 plan](ROADMAP.md#2027-plan).

**Key Results**:
| Key Result | Target | Current | Status |
|------------|--------|---------|--------|
| A folder sorted from a phone in AI order, with undo | Every action and undo matches what the desktop would do | Not started; needs P4b and P3a | 🔴 |
| Fetch's Inbox as a source, beside the user's folders | Works for both | Not started; needs P3b | 🔴 |
| Only the bot's owner can command it | Anyone else is refused, shown by a test | Not started; the bot's own spec settles how | 🔴 |

**Timeline**: late June 2027 (soft)
**Owner**: goodalex223

---

## Achieved Objectives

### Objective 1: 24k-Scale Responsiveness ✅ Achieved 2026-10-25

**Description**: Every core operation (open folder, sort, rate, tournament) stays responsive and honest — visible progress, working cancel — on the user's real 24,000+ file folder.

**Key Results**:
| Key Result | Target | Current | Status |
|------------|--------|---------|--------|
| Tournament mode smooth at 24k (pairing, persist, undo) | Done | Shipped (PRs #55/#59; real-24k smoke passed) | 🟢 |
| AI-sort startup: visible progress card, no silent ~40s wait | Done | Shipped (PR #64; 24k smoke passed 2026-07-20) | 🟢 |
| AI sort serves cached features (no redundant re-extraction) | Done | Shipped (PR #64) | 🟢 |
| AI sort cancelable mid-run | Done | Shipped (PR #64) | 🟢 |
| Hash/similarity sort off the renderer thread (PR2 slice) | Done | Shipped (PR #85 `3e2cfd1`, PR #87 `0993952`); the real-folder smoke passed 2026-10-25: a cold hash phase took 580 s in the background, against 1,262 s frozen before | 🟢 |

**Timeline**: Q3 2026 — met for the AI-sort scope (PR #64, 2026-07-20) and in full on 2026-10-25
**Owner**: goodalex223

> **Carried forward** (user ruling 2026-10-27): 24k speed stays a rule under v2, not an objective. A slower core at 24k is a v2 anti-goal (spec § 3), and the user runs a 24k smoke after P1b, P4b, P5 and P6b with recorded timings (§ 15). The similarity sort's graph-build phase, now the long part of a cold run, is a 🔵 BACKLOG entry ([2026-10-25] "The similarity sort's graph-build phase is now the long part of a cold run").

---

## Non-Goals

Things we explicitly are NOT trying to do:

- **Multi-user support** — Single-user desktop application. The Telegram bot keeps this: each user runs their own bot, with one owner and no other users
- **Cloud storage** — Local files only (for now). Files viewed in the Telegram bot pass through Telegram's servers; the bot is optional, and the files stay on the PC
- **A mobile app** — Desktop (Electron) only. The way to sort from a phone is the Telegram bot (Objective 4; user ruling, 2026-12-23, which replaced the non-goal "Mobile support")
- **Video editing** — View and rate only, no editing
- **Third-party modules or a module store** — v2's modules are first-party and ship in the repo (spec § 3)
- **Linux support, for v2** — dropped 2026-11-11 by user ruling (was G-8): the user develops and runs the app on Windows only, and a Linux run at every phase exit slowed every phase. Linux and macOS are untested. Parked in BACKLOG 🔵 [2026-11-11] "Linux support: parked until wanted", so it can come back
- **Embedded players or streaming remote content** — Fetch downloads first, then the viewer shows local files (spec § 3, § 9)

_v2's full non-goals list is in the [v2 spec](../superpowers/specs/2026-10-22-v2-modules-design.md) § 3._

---

## Constraints

| Constraint                         | Description                                                                                                                                          | Impact                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| No TypeScript                      | Plain JavaScript, with no type checking; the `typescript-lsp` trial was dropped on 2026-10-27 (REVIEW-QUEUE § 5)                                      | Type errors are caught by tests and review, not a compiler                    |
| No CI service                      | All gates are local Husky hooks: pre-commit (secret scan → docs-index guard → `CLAUDE.md` size warning (never blocks) → lint-staged → the full unit suite) + pre-push (the line ratchet's two ceilings, then conditional E2E with hidden windows — skipped when a push changes only paths the app never loads) | A bypassed hook has no server-side backstop; verification discipline is local |
| Large renderer file                | `media-viewer.js` is 9,935 lines (2026-12-23); v2 moves its code into `core/` and `modules/`                                             | Search before adding code; conflicts likely until v2's phases land            |
| Real-24k verification is user-side | Playwright fixtures top out at a handful of files; 24k-folder behavior cannot be E2E-fixtured                                                        | Performance work gates on manual user smokes (async, may trail the PR)        |
| Public repository                  | Anything committed is public; nothing from the user's folders (file or folder names, per-file scores, images) enters git (v2 spec § 15)              | Smokes and real-data checks record only counts, timings and overall metrics   |

---

_See [ROADMAP.md](ROADMAP.md) for the theme board and releases._
_See [MILESTONES.md](MILESTONES.md) for key dates._
_See [TODO.md](TODO.md) for tactical execution._
