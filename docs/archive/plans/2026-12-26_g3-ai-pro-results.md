# G3 Our Own AI Pro Results - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Task Reference**: [WEEKLY.md § G3](../../planning/WEEKLY.md)
**Created**: 2026-12-26
**Status**: ✅ Complete. MERGED 2026-12-27 via public PR #12 (squash commit `21ff84f`), after three review rounds (17 → 1 → 0). Native execution. Archived at the closeout the same day.
**Last Updated**: 2026-12-27

**Goal:** The v2 spec, BACKLOG and ROADMAP say what Fetch runs and why, both AI Pro requests are closed with what held, and `media_parser` has its hand-off.

**Architecture:** Docs only, one branch (`docs/g3-ai-pro-results`) and one PR. The v2 spec gets one § 21 row and dated pointers; its body is not rewritten. BACKLOG, ROADMAP, GOALS, MILESTONES and TODO get dated notes.

**Tech Stack:** Markdown, Git Bash, `scripts/check-docs-index.js`.

**Spec:** [G3: our own AI Pro results](../../superpowers/specs/2026-12-26-g3-ai-pro-results-design.md). Read it with this plan: its verdict table (§ 4), the Group copies reading (§ 5) and the file table (§ 6) are not repeated here.

## Global Constraints

- **Docs only.** No code here, nothing written in `media_parser` or in `~/Projects/ai-pro-hub`.
- **Fetch's engine**: `media_parser` alone (user, 2026-12-26). The app never downloads or updates a tool. The Fetch panel is the UI.
- **P3b**: block 2, about 9 SP, late May (soft). The work in `media_parser` is not in it (about 14 SP by its own draft design of 2026-12-27 for items 3–6 of Appendix A; items 7–9 not sized).
- **Unchanged rules named as unchanged**: D34's scratch folder and promotion; no shell; no personal tool config.
- **Public repository**: no site names from the user's lists, nothing from `media_parser`'s private files beyond a pointer to its own rule.
- **Marks**: (U) only for what the user said; Claude's calls are (C).
- **Commits**: `git commit -- <paths>`; other sessions share this checkout. Push, PR and merge only on the user's word.

## Review Focus

1. **A live line that still says gallery-dl and yt-dlp are Fetch's engines**, so P3b is planned on the old design. Task 4, Step 1.
2. **The 48% read as a forecast** for the user's folders. Task 1 decides the wording; Task 4, Step 2 checks it beside every figure.
3. **An entry closed before the merge.** 🔵 [2026-11-10] stays open until the closeout. Task 4, Step 3.
4. **A private detail in a public doc.** Task 4, Step 4.
5. **"January can start Fetch first" read as "Fetch in January".** Its date is stated wherever that is offered. Task 2, Step 3.

---

## 1. Tasks

### Task 1: Look at the run's "false" pairs

**Files:** none in the repo; the images stay in the session scratchpad.

- [x] **Step 1:** Fetch only the images named in `highest_negative_pairs_B`, from the two public datasets.
- [x] **Step 2:** View each distinct pair and sort it: the same picture, the same scene or object, or unrelated. Record the counts in § 2.
- [x] **Step 3:** Fix spec § 5's wording if the counts disagree with it.

### Task 2: The v2 spec and the 2027 plan

**Files:** `docs/superpowers/specs/2026-10-22-v2-modules-design.md`, `docs/planning/ROADMAP.md`, `docs/planning/GOALS.md`, `docs/planning/MILESTONES.md`

- [x] **Step 1:** Add the § 21 row: engine, install, UI, page scans, the cookies-file copy (§ 9), what does not change, the 99.6% note and bnb4 (§ 12.1).
- [x] **Step 2:** Add `_Changed 2026-12-26, § 21._` at each place it governs: § 5.2's `fetch` row, § 6.1's example, § 6.2's programs row, § 8.4, § 8.5, § 8.6, § 9's secrets row, § 12.1's Group copies, § 12.5, D14, D34.
- [x] **Step 3:** ROADMAP: the Fetch lines say what was settled. Where the January stop offers Fetch first, add that it then lands about early March (25 SP × 1.9 ÷ 6 from 2027-01-04; 28 with the ranking test).
- [x] **Step 4:** GOALS G-4's status and MILESTONES' Fetch block, if they still wait for the research.
- [x] **Step 5:** Commit.

### Task 3: Requests, BACKLOG and the hand-off row

**Files:** `docs/ai-pro/` (two edited, one new: `2026-12-19-media_viewer-downloaders.md`), `docs/planning/BACKLOG.md`, `docs/planning/TODO.md`

- [x] **Step 1:** Both own requests: Status `done 2026-12-26`, and a "Picked up" section with what held and what did not.
- [x] **Step 2:** The closed copy of the hub's request, in the form of `2026-12-20-media_viewer-mutants-4.md`, with its own "Picked up".
- [x] **Step 3:** BACKLOG: a dated `↳` line on 🔵 [2026-11-10] (answered; closes at the closeout), 🔵 [2026-10-22] Fetch module, 🔵 [2026-11-30] "Show media from links…", 🔵 [2026-04-08] platform add-ons, and 🟤 [2026-10-27] Group copies.
- [x] **Step 4:** TODO § Spawned Tasks: one row for `media_parser`, pointing at the spec's Appendix A.
- [x] **Step 5:** Commit.

### Task 4: Checks

- [x] **Step 1:** `grep -n 'gallery-dl\|yt-dlp'` over the v2 spec, ROADMAP, GOALS, MILESTONES and open BACKLOG entries: every hit that names them as Fetch's engines carries the note or is history.
- [x] **Step 2:** `grep -n '48%\|99.6'`: each figure has its limit beside it.
- [x] **Step 3:** 🔵 [2026-11-10] still reads `- [ ]`.
- [x] **Step 4:** The branch's diff holds no user path, no site from the user's lists, no credential or its commit.
- [x] **Step 5:** `node scripts/check-docs-index.js` passes.
- [x] **Step 6:** Hand the branch to the user for the push and the review level.

## 2. Log

- **2026-12-26**: spec approved. A side agent's note, given by the user, said a January start puts Fetch at about early March. Checked: 25 SP gives 2027-02-28, 28 SP (with the ranking test) 2027-03-07. It holds, and the design's § 3 did not say it. Added in Task 2.
- **2026-12-26, Task 1**: 31 distinct pairs behind the top 50, all viewed (contact sheets; the images came from Hugging Face mirrors, and all 25 that Oxford's slow server had also sent were byte-identical). None is unrelated, so the suggested threshold and its 48% are dropped, not only hedged. Spec § 5 rewritten.
- **2026-12-26, deviation**: Tasks 2 and 3 were committed together, with the near-duplicate half after Task 1, since the notes cite each other.
- **2026-12-27, PR #12 review round 1** (17 findings, none held back): all 17 checked first-hand and fixed. #2 is confirmed by `media_parser`'s own test, not only by reading. The sweep in Task 4, Step 1 had been read by eye over cut-off lines, which is how six lines got through.
- **2026-12-27, review round 2** (1 finding, 2 held back; all 17 answers accepted): the 14 SP covers items 3–6 only, now said wherever it is quoted.
- **2026-12-27, review round 3**: no issues, one held back (ROADMAP called items 7–9 "smaller" though nobody sized them; dropped at the closeout).
- **2026-12-27, merged on the user's word, as a squash**: this repo's PRs normally get a merge commit. The first version of the hand-off described `media_parser`'s private files in more detail than a public repo needs, and a squash keeps that text out of `main`. The user confirmed with the merge that the hand-off went out without a window.
- **Done at the closeout**: the "Last Updated" dates of ROADMAP, BACKLOG, MILESTONES and GOALS read 12-26 for edits made on 12-27, so restamp them. WEEKLY's January line gets the same date as ROADMAP (#13); § 3's items go to BACKLOG.

## 3. Future Improvements

- **`tests/check-e2e-needed.test.js` failed once in its `beforeAll` during a commit** (2026-12-26, about 1.1 GB free), and passed alone and in the retry. It looks like the same kind of load flake as `lint-guard`'s (BACKLOG 🟤); add it to that entry at the closeout. _Added._
- **`scripts/check-docs-index.js` does not cover `docs/ai-pro/`**, so a file there without a README row passes (PR #12, #6). It could check that folder as it does the specs. _Filed: BACKLOG 🟤 [2026-12-27]._
- **P3b's plan should read `media_parser`'s own notes for Fetch** (its draft design of 2026-12-27, "For Fetch's own plan": end the whole process tree on cancel, allow long silences before an idle timeout, pass `APPDATA` and `LOCALAPPDATA`). At the closeout, add this line to the Fetch module entry (PR #12, held back in round 2). _Added._

## 4. Key Discoveries

- **A benchmark's "false" pairs need looking at before its threshold is used.** The run's suggested threshold was set by duplicates inside its own datasets; viewing 31 pairs of photos settled in minutes what the figures could not.
- **A report repeats its prompt's mistakes.** The licence claim was wrong because our prompt said `media_parser` only runs the tools as child processes. The prompt's own context is checked too, not only the answer.
- **Naming the engine is not listing what it must do.** The hand-off left out four things the v2 spec asks of the program Fetch runs; reading the spec's sections on tools, jobs and promotion against it, line by line, would have found them.
