# G2 Compare Special Move Keeps Its Place - Implementation Plan

**Task Reference**: WEEKLY.md Nov 16–20 § G2 (🔵 🟤, 3 SP) ← TODO 🟠 [2026-11-11] "Keep the place in the queue when compare mode sends one file of a pair to the special folder" + BACKLOG 🟤 [2026-11-11] "Undoing a compare-mode special move of the later file of the pair puts it back before its partner"
**Created**: 2026-11-16
**Status**: Complete — merged as PR #102 (`302b28e`, with `--merge`, 2026-11-17) after four review rounds and a close-out; closed out the same day
**Last Updated**: 2026-11-17
**Branch**: `g2-compare-special-move-place` (from `main` @ `3b68d43`; one PR). P1a already merged (PR #100), so no separate worktree is needed.
**Design**: no spec. A small change; the user approved the description in chat on 2026-11-16 (brainstorming). The user's answers are in § 2 *Decisions*. My calls are listed separately so they can be checked.

---

## 1. Task Overview

**Goal**: In compare mode, a special move of one file of a pair keeps the user's place in the queue, and its undo restores the pair in its original order and on its original sides.

**Context**: Manual testing, 2026-11-11. The user was checking 13,000 files in compare mode with no sort and had reached about 8,000. They moved one file to the special folder and the queue went back to pair 1, so they worked backwards to avoid scrolling. By reading the code, `moveToSpecialFolder`'s compare branch pushes the partner to the end of the list and sets `currentIndex = 0` (since `2bb63e4`, 2026-01-07). Separately, the undo of a move of the *later* file of the pair puts it back ahead of its partner and on the left (BACKLOG 🟤), because `remainingFileOriginalIndex` is then the partner's own index and `_restoredPairFiles` always puts the restored file on the left.

**Success Criteria**:
- [x] Compare mode, no sort: after a special move of either file of the pair at cursor `c`, the moved file is out of the list, nothing moves to the end, `currentIndex` stays `c`, and the screen shows the partner on the left and the next file on the right.
- [x] When the moved file was in the last pair (no file after the partner), the partner pairs with the file before it instead of the queue wrapping to pair 1.
- [x] AI-sorted compare: the pair number (`mlComparePairIndex`) is kept, as today.
- [x] Undo restores the moved file to its exact list position, the pair on its original sides, the cursor on the pair, and, in AI-sorted mode, the pair number from the time of the move.
- [x] If the order changed between the move and the undo (a re-sort), the undo puts the file next to its partner on its original side.
- [x] Both bugs are shown first by unit tests that fail on today's code (Phase 0), with the failure output recorded in § 4.
- [x] An E2E test on real files checks the screen pair and where each file is on disk after the move and after the undo, for a left and a right move.
- [x] Compare mode, no sort, odd-length list: Next shows every file going forward. A step past the end first shows the last pair (`length - 2`, `length - 1`) and wraps to 0 on the next press. Previous from cursor 1 shows pair (0, 1) before it wraps to the end. (Added by the user 2026-11-16.)
- [x] Tournament and single mode behave as before.
- [x] `wc -l media-viewer.js` ≤ 11,584 (the ceiling in `scripts/renderer-line-ceiling.txt`), with no raise.

---

## 2. Analysis

### Problem Restatement

Compare mode with no sort shows `mediaFiles[currentIndex]` and `mediaFiles[currentIndex + 1]` (`showCompareMedia`, regular branch). Next and Previous step the cursor by 2. A pair rating (`moveComparePair`) removes both files and leaves the cursor, so the next two files slide into place. A special move removes one file, then moves the partner to the end and resets the cursor to 0. That is the jump to pair 1. Nothing in its commit message explains the reset.

AI-sorted compare picks pairs by `mlComparePairIndex` from `computeValidComparePairs()` (highest i-th vs lowest i-th by score). `moveToSpecialFolder` never touches that index, so AI-sorted compare already keeps its place. The partner pairs with the next file in score order and keeps its side (left = higher score). The TODO's second "To decide" point assumed it reset. It does not, and the user ruled to keep it so.

Undo (`handleCancel`'s compare special branch) splices the partner out of the end, inserts it at `remainingFileOriginalIndex`, inserts the restored file at the same index, and shows `{ left: restored, right: partner }`. That is correct when the left file was moved and wrong when the right file was.

### Decisions (the user's, 2026-11-16)

1. **The partner stays on screen.** The pair number stays, the partner is one of the two files shown, and the other slot is filled by the next file.
2. **The partner slides to the left** when the left file was moved, so the list order and the screen agree: the partner, then the next file.
3. **AI-sorted compare keeps its place** after a special move (unchanged behaviour), rather than jumping to the top pair the way a pair rating does.
4. **Undo** restores the pair on its original sides and the cursor on it (approved with the full description).
5. **The odd-count skip is fixed in this PR** (asked after the plan was written, 2026-11-16). With an odd number of files, Next wraps before the last file. Found while planning and first filed under § 6; the user folded it in.
6. **The pair-undo jump is fixed in this PR** (2026-11-17, after review round 1 held it back as older than the PR). Undoing a pair rating pushed both files to the end, so the next Next went to pair 1.

### My calls (approved with the description; listed so they can be checked)

- **Last pair**: when no file follows the partner, the cursor steps back one (`c - 1`), so the partner pairs with the file before it (and shows on the right).
- **Undo after a re-sort**: the history entry records `_orderGeneration` at the move. When it still matches at the undo, the file goes back at its recorded index (exact). When it doesn't, the file goes next to its partner, before it if it was the left file, after if it was the right. With the partner gone too, it goes at its recorded index, clamped. This is the same rule `_undoSkipBatch` follows.
- **AI-sorted undo** restores `mlComparePairIndex` from the entry (`prevPairIndex`), as the bulk-rating undo does.
- **The backward mirror of the odd-count skip.** Previous from cursor 1 goes to `max(0, length - 2)` and never shows pair (0, 1). Same bug class, same fix: a step that would pass either end lands on the pair at that end first, and only the next press wraps.
- **The pair undo restores the sides and the AI pair number too** (with decision 6). The pair undo also put the rating's first file on the left, which swapped the pair when it was rated from the right (`E`/`R`). It is the same code and the same class as the special move's side swap. A rating now records each file's `compareSide` and `listIndex` and the first entry's `orderGeneration` and `prevPairIndex`. The undo (`_reinsertUndonePair` → `CompareQueue.planPairUndo`) puts each file back at its own index, the lower first, while the order generation is unchanged, else at the end as before; the cursor goes on the pair, and AI-sorted compare returns to the pair number of the rating. Both pair-undo branches use it (compare mode, and single mode after a mode switch). Unlike the special move, the two files go back together, so a list change with no new order shifts them both and the list pair at the cursor stays the restored pair; the generation alone is enough here.
- **Module location**: a new top-level pure ESM module `compare-queue.js` (renamed from `compare-special.js` once the navigation joined), imported as a namespace (`CompareQueue`), following the `like-or-skip.js` / `recent-folders.js` pattern WEEKLY names. Not `core/`, whose pattern is a constructor-injected manager class (`.claude/rules/core.md`).
- **The partner's cursor rule applies in AI-sorted mode too.** There the cursor does not choose the pair, so it is harmless, and one code path stays simpler than two.

### Approaches Considered

| Approach | Pros | Cons |
|----------|------|------|
| A. Partner stays in place, cursor kept (the user's choice) | Place kept; partner judged again with a fresh neighbour; nothing piles up at the end of a long queue; no reordering, so the undo is a plain insert | Every later pair shifts by one file (harmless with no sort) |
| B. Partner to the end, cursor kept | The following pairs stay exactly as before | Partners pile up at the end of a 13,000-file queue and are rarely reached; the undo must move the partner back |
| C. Partner in place, cursor skips past it | No reordering; the next two unseen files come next | The partner leaves the screen without a second look; the user asked for it to stay |

### Selected Approach

A, as the user decided. The index math (the cursor after the move, the insertion index and the sides on undo, and the cursor after Next and Previous with no sort) goes in `compare-queue.js` as pure functions with their own unit tests. `media-viewer.js` calls them, and the move branch's partner-to-end block and the undo's two splices are removed, so the renderer shrinks.

### Assumptions

- `moveHistory` is session-only, never persisted, and cleared on folder change, so dropping `remainingFileOriginalIndex` needs no migration. **Verify** in Phase 2 (grep for a reader outside `handleCancel`).
- Tournament mode does not depend on `mediaFiles` order or `currentIndex` (pairs come from the engine via path lookups). **Verify** in Phase 2: `showTournamentPair` maps engine paths with `getMediaIndex`, and leaving tournament mode does not read `currentIndex` as a position the old reset set.
- In compare mode with no sort, the two shown files are adjacent at `currentIndex` and `currentIndex + 1`. The planner uses the partner's index after removal rather than assuming adjacency, so a pair shown via `_restoredPairFiles` is still handled.

### Edge Cases

| Edge Case | Handling |
|-----------|----------|
| Left file moved, mid-list | Partner slides to index `c`; cursor `c`; screen (partner, next) |
| Right file moved, mid-list | Partner stays at `c`; cursor `c`; screen (partner, next) |
| Moved file in the last pair (no file after the partner) | Cursor `partnerIndex - 1`; screen (previous, partner) |
| One file left after the move | Unchanged: switch to single view (existing branch) |
| No files left | Unchanged: empty state with undo |
| AI-sorted compare | `mlComparePairIndex` kept; the render clamps it to the shrunken pair list (existing `Math.min`) |
| Undo, order unchanged | Insert at the recorded index; sides from the recorded side; cursor = the left file's index |
| Undo after a re-sort (`_orderGeneration` moved) | Insert next to the partner on the recorded side |
| Undo with the partner absent from the list | Insert at the recorded index, clamped; cursor on the restored file, clamped so a pair exists; no `_restoredPairFiles` (as today) |
| Undo's disk restore fails | Unchanged: entry pushed back, error shown, list untouched (the list is changed only after `_moveBackFromHistory` succeeds) |
| Restore lands at `name (n).ext` | Unchanged: `_followRestoredFile` re-points the entry before `_fileFromHistory` reads it |
| Odd-length list (after a move or from the folder) | Next from `c` with `c + 2 > length - 2`: to `length - 2` if the current pair does not already end on the last file, else wrap to 0. Previous from `c` with `c - 2 < 0`: to 0 if `c > 0`, else wrap to `max(0, length - 2)` |
| Even-length list, aligned cursor | Next and Previous unchanged: every step is ±2 and the wraps happen where they did |
| Tournament mode special move | The engine still drops the file and re-renders via `showTournamentPair`; the list is no longer reordered, which the engine never read |

### Risks

| Risk | Impact | Mitigation |
|------|--------|------------|
| Undo inserts at a stale index after something shifted the list without bumping `_orderGeneration` (e.g. a missing file pruned by compare validation) | Low: the pair still renders correctly via `_restoredPairFiles`; the list order is off by one | Recorded as a known limit; same rule as `_undoSkipBatch` |
| The renderer grows past the ceiling | Med: pre-push refuses | Math in the new module; measure after Phase 2; a raise only with the user's approval |
| A test or comment still describes the old behaviour (partner to the end, cursor 0) | Low | Grep for `remainingFileOriginalIndex`, "end of the list", `currentIndex = 0` near the special move, and re-read the comments on the changed code (CLAUDE.md § Best Practices) |

---

## 3. Implementation Plan

### Files Affected

| File | Action | Purpose |
|------|--------|---------|
| `compare-queue.js` | Create | Pure ESM: `cursorAfterSpecialMove`, `planSpecialUndo` (insertion index, sides, cursor), `nextPairCursor`, `previousPairCursor` |
| `tests/compare-queue.test.js` | Create | Unit tests for the planner |
| `media-viewer.js` | Modify | `moveToSpecialFolder` compare branch (history fields, cursor; drop the partner-to-end block); `handleCancel`'s compare special branch; `nextMedia`/`previousMedia` unsorted compare steps; the import |
| `tests/media-viewer-utils.test.js` | Modify | Phase 0 RED tests (move then undo through the extracted methods); update the special-undo test that builds `remainingFileOriginalIndex` |
| `tests/e2e/compare-mode.test.js` | Modify | Real-file tests: left and right special move, then undo; screen pair and disk location; Next through an odd-length folder shows the last file |
| `eslint.config.mjs` | Modify | Add `compare-queue.js` to block 2c |
| `tests/media-url.test.js` | Modify | Add `compare-queue.js` to `NAMED_FILES` (its completeness test requires every file the page loads) |
| `tests/lint-guard.test.js` | Modify if required | Only if a completeness check there requires every renderer module |
| `CLAUDE.md` | Modify | Architecture tree line for `compare-queue.js`; § Index Management: a compare special move keeps the pair's place |
| `docs/ARCHITECTURE.md` | Modify | File tree entry |

**Live-surface preflight:** `CLAUDE.md` § Index Management says what resets the cursor to 0, and does not name the special move. It gains one clause. `docs/ARCHITECTURE.md` lists the modules, and gains one entry. No live doc asserts the partner-to-end behaviour (grep for "end of the list" and "special" in `CLAUDE.md`, `docs/ARCHITECTURE.md`, `PROJECT.md` and `docs/PROJECT_CONTEXT.md` in Phase 4).

### Dependencies

- None external. `npm ci` was already run in this checkout.

### Model and Effort

| | Choice | Why |
|---|---|---|
| SP | 3 → 3.5 | The index math is small and fully specified; the odd-count fix adds ~0.5 (two pure functions, their tests, one E2E). The E2E is the largest part |
| Execution | Opus 5.5 · `medium`, in this session | WEEKLY's first guess was Sonnet · `medium` (the bug row). This session already holds the code reading, and the undo's AI-sorted and re-sort cases are where a slip would hide. Staying avoids a cold start for a 3-SP task |
| Switch | none | The context is already loaded; a new session would re-read the same code |
| Final review | `/code-review high`, in a separate session, asked first | Standard for a 3-SP renderer change that moves files on disk (WEEKLY: review standard) |

### Phases

#### Phase 0: Show both bugs on today's code (RED)
- [x] 0.1 Unit test, queue reset: six files `a…f`, compare mode, no sort, `currentIndex = 2` (pair `c|d`); `moveToSpecialFolder('left')` through `extractAsyncMethod`, with a fake disk (a `Set` of paths `moveFile` updates). Expect list `a b d e f` and `currentIndex` 2. Today: `a b e f d`, 0.
- [x] 0.2 Unit test, side swap: the same setup, `moveToSpecialFolder('right')`, then `handleCancel`. Expect list `a b c d e f`, `_restoredPairFiles` `{ left: c, right: d }`, `currentIndex` 2. Today: `a b d c e f`, `{ left: d, right: c }`.
- [x] 0.3 Unit test, odd-count skip: five files, compare mode, no sort, `currentIndex = 2`; `nextMedia` → expect 3 (pair `d|e`). Today: 0. And `previousMedia` from 1 → expect 0. Today: 3.
- [x] 0.4 Run all three and record the failure output in § 4. The special-move tests exercise the real methods end to end, so they hold against the new history fields unchanged.

#### Phase 1: The planner (TDD)
- [x] 1.1 `tests/compare-queue.test.js`: `cursorAfterSpecialMove(partnerIndex, length, cursor)` covers mid-list, last pair and a two-file list. `planSpecialUndo(...)` covers both sides with the order unchanged, the order changed with the partner present, and the partner absent, with a clamped index. `nextPairCursor` / `previousPairCursor` cover even and odd lengths at both ends, a two-file and a three-file list, and an out-of-range cursor.
- [x] 1.2 Implement `compare-queue.js`; register it in `eslint.config.mjs` 2c and `tests/media-url.test.js`.

#### Phase 2: Wire it in
- [x] 2.1 `moveToSpecialFolder`: record `compareSide`, `movedFileIndex`, `orderGeneration` and `prevPairIndex`. Drop `remainingFileOriginalIndex` and the partner-to-end block. Set the cursor from `CompareQueue.cursorAfterSpecialMove`. Update the comments.
- [x] 2.2 `handleCancel` compare special branch: one insert from `planSpecialUndo`, sides from the plan, cursor from the plan, and `mlComparePairIndex = prevPairIndex` when the order is unchanged (a re-sort leaves the pair number alone; deviation from "when sorted by prediction", § 4).
- [x] 2.3a `nextMedia`/`previousMedia`: the unsorted compare step uses `CompareQueue.nextPairCursor` / `previousPairCursor`.
- [x] 2.3 Update the existing special-undo unit test (`remainingFileOriginalIndex` fixture). Phase 0's tests go GREEN.
- [x] 2.4 Verify the two Assumptions (history not persisted; tournament independent of the list order).
- [x] 2.5 `wc -l media-viewer.js` ≤ 11,584.

#### Phase 3: E2E on real files
- [x] 3.1 In `tests/e2e/compare-mode.test.js`, with six fixture files and the special folder seeded: go to pair 2 and press the left special key. Check the moved file is in the special folder and gone from the source, the screen shows (partner, next) and the counter reads the same pair. Undo, then check the file is back in the source and gone from the special folder, the pair is back on its original sides, and the cursor is on it.
- [x] 3.2 The same for the right file (the side-swap case).
- [x] 3.3 Five files: Next from pair 1 shows pair 3–4, then 4–5 (the last file), then wraps to 1–2.

#### Phase 4: Docs, full verification
- [x] 4.1 `CLAUDE.md` tree line and § Index Management clause; `docs/ARCHITECTURE.md` entry.
- [x] 4.2 Stale-text sweep: `remainingFileOriginalIndex`, "end of the list", "Reset current index", across code, tests and comments.
- [x] 4.3 `npm run lint`, `npm test`, `npm run test:e2e`.
- [x] 4.4 Manual check in the running app (`run-media-viewer` skill, a throwaway profile): the move and its undo in compare mode with no sort.

#### Phase 5: PR and review
- [x] 5.1 Merge `main`, push, open the PR.
- [x] 5.2 Ask before running `/code-review high` in a separate session. Fix the findings, record what is held back, and ask before merging.

---

## 4. Implementation Log

### 2026-11-16 — PHASE: Planning
- Goal understood: keep the place after a compare-mode special move; restore the pair exactly on undo.
- The user's decisions: the partner stays and slides left; AI-sorted compare keeps its place (it already does); undo restores the original sides.
- Premise check: the TODO's second "To decide" point assumed AI-sorted compare resets after a special move. By reading, it does not (`moveToSpecialFolder` never touches `mlComparePairIndex`), and the user confirmed it should keep its place.
- The renderer is at its ceiling (11,584 of 11,584), so the math goes in a new pure module.
- Risks identified: a stale insertion index after an unannounced list change (accepted, as `_undoSkipBatch`); stale comments and tests describing the old behaviour.
- The user folded the odd-count skip into this PR after the plan was written; the backward mirror (Previous from cursor 1) is fixed with it (my call, § 2).

### 2026-11-16 — PHASE: Phase 0 (RED on today's code)
- New describe block `compare special move keeps its place (G2)` at the end of `tests/media-viewer-utils.test.js`. It runs the real `moveToSpecialFolder`, `handleCancel`, `nextMedia` and `previousMedia` against a fake disk (a `Set` of paths that `moveFile` updates).
- `npx vitest run tests/media-viewer-utils.test.js -t "compare special move keeps its place"`: **4 failed**, each for the predicted reason:
  - left move at pair `c|d` of `a…f`: `expected 'a b e f d' to be 'a b d e f'` (the partner went to the end; the cursor assertion is after it)
  - right move, then undo: `expected 'a b d c e f' to be 'a b c d e f'` (the restored file went in ahead of its partner)
  - Next from cursor 2 of five files: `expected +0 to be 3` (wrapped before the last file)
  - Previous from cursor 1 of five files: `expected 3 to be +0` (wrapped past the first pair)
- The disk assertions ahead of the order assertions passed in both special-move tests, so the fake disk does record the move and the restore.

---

### 2026-11-16 — PHASE: Phases 1–3 (implementation)
- **Phase 1**: `tests/compare-queue.test.js`, 32 table cases with hand-worked values, all failing against a stub that exported empty functions (32 failed), then passing against `compare-queue.js` (32 passed). Mutation check by hand: each realistic mutant is caught except `>=` → `>` in `planSpecialUndo`'s partner shift, which is equivalent (equal indices give the same `min`).
- **Phase 2**: wired into `nextMedia`, `previousMedia`, `moveToSpecialFolder` and `handleCancel`. Phase 0's four tests went GREEN. `media-viewer.js` 11,584 → **11,571** (−13).
  - **Deviation**: 2.2 planned to restore `mlComparePairIndex` "when sorted by prediction". It is restored when the order is unchanged instead. After a re-sort the old pair number names a different pair, and in unsorted mode the restore is a no-op (Next/Previous never touch it).
  - **Found**: the old special-undo fixture (`handleCancel feature restore`) still passed with no `movedFileIndex`, because `Math.max(0, undefined)` is `NaN` and `splice(NaN, …)` reads it as 0. Its fixture now carries the new fields.
  - Five more glue tests (the right move's place, the left undo, the last pair, AI-sorted pair number kept and restored, the undo after a re-sort), written after the code. Each was proven able to fail by a mutant of `media-viewer.js`, applied and restored in one command (`cmp` identical after each): M1 no pair-number restore → AI test fails; M2 restore even after a re-sort → re-sort test fails; M3 order always "unchanged" → re-sort test fails; M4 sides ignore `compareSide` → both right-side undo tests fail; M5 no cursor after the move → last-pair test fails.
  - Assumptions verified: `moveHistory` is never persisted (the only `moveHistory` hit near JSON/save is a comment, `media-viewer.js:~9938`); tournament pairs are looked up by path (`getMediaIndex`, `:~6212`), so the list order is never read there.
- **Phase 3**: three E2E tests in `tests/e2e/compare-mode.test.js` (`Compare mode keeps its place (G2)`): real key presses (`S`, `1`, `2`, `Ctrl+A`), the pair on screen, the counter, and both folders on disk. 3 passed. Against `main`'s `media-viewer.js` (swapped in from `git show`, restored, `cmp` identical) all three fail, each at the predicted step: after the left move (`:642`), after the right move (`:664`), at the second Next (`:685`). Setup passed every time, so the failures are not setup failures.
- **Phase 4**: `CLAUDE.md` (tree line; § Index Management clause), `docs/ARCHITECTURE.md` (renderer list). Stale sweep: no hit outside frozen copies under `.superpowers/sdd/` (untracked working copies from G1) and the TODO/BACKLOG entries this task closes.

### 2026-11-16 — PHASE: Phase 5 (PR)
- The user approved commit, push and PR. `main` had not moved (`3b68d43`), so no merge was needed. Commits `7528134` (fix, tests, docs), `0188e04` (plan).
- First push: ratchet passed (`media-viewer.js` 11,571 ≤ 11,584) with a note to lower the ceiling before `main`; E2E gate RUN, **267 passed**, 7 skipped (11.5 min).
- `9c63dc2` lowers `scripts/renderer-line-ceiling.txt` to 11,571 (the ratchet's own rule; a lowering needs no approval). Second push: "at the ceiling"; E2E gate SKIP (only `scripts/`).
- PR #102 opened; its commit list is exactly `7528134`, `0188e04`, `9c63dc2`.

## 5. Key Discoveries

- AI-sorted compare already keeps its place after a special move; only the unsorted path resets.

---

## 6. Future Improvements

- ~~Unsorted compare skips the last file of an odd-length list going forward~~ — folded into this PR by the user (§ 2 *Decisions* 5).
- ~~**The compare pair undo loses the queue's place**~~ — folded into this PR by the user (§ 2 *Decisions* 6). (PR #102 review round 1, held back.) `handleCancel`'s compare-pair branch pushes both restored files to the end of `mediaFiles` and sets the cursor to `length - 2`, so the next Next wraps to pair 1: the same jump this PR removed for the special move. Older than this PR. It is also why a special move's undo after a pair undo now lands beside its partner at the end (§ 8 round 1, #1). Fix: put both files back at their own indices while the order is unchanged (record them at the move, as the special move now does), cursor on the pair. `media-viewer.js` (`moveComparePair`, `handleCancel`'s compare-pair branch), `compare-queue.js`.
- **The missing-file skip at the last pair still makes a file wait a lap** (PR #102 review round 2, held back; → BACKLOG 🟤 at closeout). `a b c d e f` with the last pair `e|f` on screen and `f` missing: `showCompareMedia`'s skip leaves the cursor at 4 (`length - 1`), its own wrap (`currentIndex >= length - 1` → 0) shows `a|b`, and `e` waits a lap. Older than this PR; the screen and the list agree. Fix: the skip's retry pairs the lone last file with the one before it (`CompareQueue.cursorAfterSpecialMove`'s last-pair rule). `media-viewer.js` (`showCompareMedia`, `_retryCompareAfterRemoval`).
- **`_undoSkipBatch` trusts the order generation alone** (PR #102 review round 2, held back; → BACKLOG 🟤 at closeout). The batch undo puts each file back at its recorded index while `_orderGeneration` is unchanged, but a removal with no history in between (the load-error toast's Remove works in single mode) shifts the list, so the files land one slot off. Older than this PR; single mode has no pair sides and its cursor maps by path, so the cost is the order only. Fix, if wanted: record and check a neighbour, as the special move now checks its partner. `media-viewer.js` (`_undoSkipBatch`), `like-or-skip.js`.
- **The single-mode pair undo groups any two `compareMode` entries, a special move's included** (PR #102 review round 3, held back; → BACKLOG 🟤 at closeout). `a b c d e f g h`: rate `c|d`, Special on `e` (both in compare mode), switch to single mode, `Ctrl+A`. The first undo takes the special entry and the rating's second entry (`d`) as one pair, and the next brings `c` back alone. All three files are restored on disk; the list order and the grouping are off. Older than this PR (`main`'s branch has the same condition); in compare mode the special branch catches a special entry first, so only single mode (and the orphan case) reach it. Fix: recognise a rating's pair by its entries' `listIndex`/`compareSide` (only rating entries carry them since G2), or require `actionType !== 'special'` on both. `media-viewer.js` (`handleCancel`'s single-mode pair branch).
- **Two E2E tests flaked under load on round 3's pre-push run** (→ BACKLOG 🟤 at closeout). The push of `9200ee0` (comment-only since `c29b37a`, which had passed 269/269) was refused with 2 failed, 267 passed, in 18.2 min:
  - `jxl-rendering.test.js:54` "plays an animated .jxl on a canvas whose frames change": the canvas did not change within its 3 s poll (`:83`).
  - `recent-folders.test.js:322` (Review Focus 5): "Target page, context or browser has been closed" at `:334` after 31.1 s, where it normally takes 3.1 s.
  - Both passed 3/3 in isolation right after (`--repeat-each=3`). The machine was short of memory all session (Claude Code reaped a background watcher for it), and the E2E runs grew from 10.9 to 21.2 min. Worth a look: the 3 s animation window under load, and why the app closed mid-test. The failure text is saved in the session scratchpad (`e2e-flake-r3/failures.txt`), not in the repo.
- **The `run-media-viewer` driver's `idle` passes before a mode switch's render starts** (found in Phase 4's manual check; → BACKLOG 🟤 at closeout). `click #modeBtnCompare` then `idle` returned while the app was still in single mode, so the keys that followed acted in single mode (on synthetic fixtures; no harm). `switchMode` renders asynchronously and `idle` reads the in-flight flags before they are set. The rerun waited for `isCompareMode` and the exact pair. The skill's documented recipe uses the same `click` then `idle` (it only works there because the next line is a long `wait`). Fix: make `idle` (or `click`) wait out a mode switch, or document "wait for the state, not `idle`, after a mode click". `.claude/skills/run-media-viewer/driver.mjs`, `SKILL.md`.
- **Previous is not the inverse of Next at the end of an odd list** (PR #102 review round 1, held back; a UX note, not a defect; → BACKLOG 🟤 at closeout). In five files Next goes 2 → 3 (`c|d` → `d|e`) and Previous goes 3 → 1 (`d|e` → `b|c`), so `c|d` is not revisited going back. Every file still shows going back. Follows the plan's ±2 rule; worth revisiting only if the user finds it odd in use. `compare-queue.js` (`previousPairCursor`).

---

## 7. Testing

### Test Results

- `npx vitest run`: **65 files, 3,258 passed**, 1 skipped (was 3,253 + the 5 later glue tests).
- `npm run lint`: 0 errors, 2 warnings, both in lines this task did not touch (`tests/media-viewer-utils.test.js` `removeFileFromList` shadow in the bulk-rated purge block; `tests/ml-model.test.js:284`).
- `npx prettier --check .`: the only flagged files are the git-ignored `CLAUDE-SECURITY-*` report folders.
- `npx playwright test tests/e2e/compare-mode.test.js -g "keeps its place"`: 3 passed (and 3 failed against `main`'s renderer, at the predicted lines).
- Review round 1: `npx vitest run` **65 files, 3,340 passed**, 1 skipped (`tests/compare-queue.test.js` 39; the G2 glue block 14; `tests/lint-guard.test.js` 554, +70 for the five modules, 14 cases each; measured at closeout). `npm run lint` 0 errors.
- Full E2E (`npm run test:e2e`): **267 passed, 7 skipped, 0 failed** (10.9 min), including the tournament and single-mode suites (the "unchanged" criterion).
- **Manual check** (`run-media-viewer` driver, throwaway profile, synthetic fixtures `s01…s10.jpg`, special folder = the fixtures root), all PASS:
  - pair 2 `s03|s04` (3-4 of 10) → `1` → `s04|s05`, 3-4 of 9; `s03.jpg` in the special folder and gone from the source
  - `Ctrl+A` → `s03|s04`, 3-4 of 10; `s03.jpg` back in the source, gone from the special folder
  - `2` → `s03|s05`, 3-4 of 9 → `Ctrl+A` → `s03|s04`: `s04` back on the right (screenshot checked by eye: warm left, cool right)
  - with 9 files: Next → 5-6, 7-8, **8-9 of 9** (`s09|s10`, the last file), then 1-2
  - console: only Electron's known dev-only CSP warning; clean quit
  - A first run failed at its first check: `idle` passed before the async compare render had started, so the keys that followed were single-mode actions on a temp fixture. The rerun waits for each exact pair. A driver-script slip, not an app defect; the temp profile and fixtures were deleted with the run.

---

## 8. Review

### Round 1 — `/code-review high`, separate session `59b0517d`, at `e7a12db` ([comment](https://github.com/GoodAlex223/media-viewer/pull/102#issuecomment-6930737884))

Three findings and five held-back notes. The reviewer session's visible messages (7 text blocks) add nothing beyond the comment. Each finding re-checked first-hand, RED first:

1. **The undo trusted the order generation alone** (a pair undo, or a missing-file / undecodable-JXL skip, moves the partner with no new order). **Fixed.** Two glue tests run the real `moveToSpecialFolder`, `moveComparePair`, `handleCancel` and `previousMedia`; both failed on `e7a12db` with the reviewer's numbers (list pair `c.jpg|f.jpg`, and `d.jpg|c.jpg`). The move now records `partnerIndexAfterMove`, and the undo goes back at the recorded index only when the generation matches **and** the partner is still at that index, else beside the partner (`planSpecialUndo`'s input renamed `listUnchanged`). Both tests pass: the list pair at the cursor is the restored pair. One difference from the proposal: the AI-sorted pair-number restore stays on the generation alone, because AI pairs are built from scores and membership (`computeAllComparePairs`), not list positions, so a partner pushed to the end does not change which pair a pair number names. Not the adjacency check, as the reviewer warned. Mutant M6 (generation only) fails both tests.
2. **A pair rating wrapped before an odd list's last file.** **Fixed differently.** The proposed rule ("`currentIndex === length - 1` → `length - 2`; wrap only at `>= length`") replays `c|d` after the true last pair of an even list. `removeFileFromList` clamps the cursor to `length - 1` after each removal, so `a b c d [e f]` ends at cursor 3, not 4. `moveComparePair` now keeps the pair's index from before the removals and calls `CompareQueue.cursorAfterPairRemoval(pairIndex, length)`. RED: `a b c d e` with pair `c|d` → cursor 0 on `e7a12db`, 1 now. The even-list and mid-list cases are pinned too; mutant M7 (the clamped cursor, i.e. the proposed rule) fails the even-list test.
3. **`compare-queue.js` was missing from `tests/lint-guard.test.js`.** **Fixed**, with the four older block-2c modules the reviewer named (`like-or-skip.js`, `tournament-engine.js`, `media-url.js`, `coalescing-saver.js`). Removing `compare-queue.js` from ESLint block 2c fails its 10 planted-sink cases (restored, `cmp` identical).

Held back:
- The compare pair undo's push to the end: **recorded, not fixed** (§ 6, → 🟤 at closeout).
- Previous is not the inverse of Next at an odd end: **recorded, not fixed** (§ 6, a UX note).
- A tournament special entry reaching `handleCancel` after leaving tournament mode: the reviewer refuted it as new to this PR; agreed on reading main's L2083–L2091. **Recorded, not fixed.**
- `showCompareMedia`'s own wrap (`currentIndex >= length - 1` → 0) as a safety net: after #2 it fires only when another removal leaves the cursor at `length - 1`. **Recorded, not fixed**; it predates the PR, and the screen and list still agree there.
- "#1's fix corrected from the review's own suggestion (adjacency)": followed; see #1.
- "Checks: the full suites not rerun": rerun for this round (§ 7).

Line count (round 1): the round's code added 3 lines; the comments were tightened, and one 121-character line restructured (Prettier would have wrapped it), so `media-viewer.js` is 11,570, and the ceiling is lowered to 11,570 (a push to `main` refuses a ceiling above the count).

---

### Round 2 — at `10e1248` ([comment](https://github.com/GoodAlex223/media-viewer/pull/102#issuecomment-6931639764))

**No issues found.** The reviewer re-ran its probes against `10e1248` and confirmed #1 (with a right-side variant) and #3. It accepted the different fix for #2 and said its own rule was wrong, and it accepted every held-back verdict. The reviewer session's text blocks 8–11 add nothing beyond the comment. Two new held-back notes:
- The missing-file skip at the last pair makes a file wait a lap: **recorded, not fixed** (§ 6 line added, as the reviewer noted only § 6 feeds Extract).
- `_undoSkipBatch` trusts the generation alone: **recorded, not fixed** (§ 6 line added).

**The user's addition with this round (2026-11-17): fix the pair-undo jump in this PR** (§ 2 *Decisions* 6 and *My calls*). Test-first:
- `tests/compare-queue.test.js` `planPairUndo`: 7 cases (left- and right-rated, AI pairs either way round, order changed, indices past the end, no recorded place), all failing against an empty stub, then passing.
- Four glue tests running the real `moveComparePair`, `handleCancel` and `nextMedia`. All failed on `10e1248`: the pair went to the end (`a b e f g h c d`), the right-rated pair came back as `d|c`, single mode went to the end, and AI-sorted went to the end. All pass now. Next after the undo shows `e|f`.
- Mutants, each applied and restored in one command (`cmp` identical): M8 (append, the old jump) fails all four and the round-1 path-A test; M9 (no `compareSide` on the primary entry) fails the right-rated test; M10 (no pair-number restore) fails the AI test.
- The round-1 path-A test now ends exact (`a b c d e f g h`, cursor 2), since the pair undo no longer pushes `d e` to the end.
- The mtime source check counts `handleCancel` 2 and `_reinsertUndonePair` 2 (with dotted arguments), and asserts both pair branches call the helper.
- Two E2E tests (`Q`, and `E` for the right side): rating, `Ctrl+A`, then `S`. Both pass; on `10e1248`'s renderer `Q` fails at the order check (`:698`) and `E` at the pair wait (`:697`, the swapped sides).
- **Manual check** (the `run-media-viewer` driver, synthetic fixtures): pair `s03|s04`, `E` (right like) → `s05|s06`, `s04.jpg` in the like folder; `Ctrl+A` → `s03|s04`, 3-4 of 10, both back in the source (screenshot checked: warm `s03` left, cool `s04` right); `S` → `s05|s06`, 5-6 of 10, not pair 1; `Q` then `Ctrl+A` → `s05|s06`, 5-6 of 10. All PASS; console: only Electron's known dev-only CSP warning.
- Unit, round 2: **65 files, 3,351 passed**, 1 skipped; lint 0 errors.
- Line count: the first cut was 11,583 (+1 from a Prettier wrap). Moving the side and pair-number logic into `planPairUndo`, recording the fields inline, and dropping two comments that restated the next line in the rewritten block (`// Restore first file`, `// Restore second file`) brought it to **11,569**; the ceiling is lowered to 11,569.

### Round 3 — at `c29b37a` ([comment](https://github.com/GoodAlex223/media-viewer/pull/102#issuecomment-6933825627))

One low-severity finding. The reviewer re-ran 12 probe cases and confirmed the pair-undo fix from both sides, in single mode, in AI-sorted mode, after a re-sort, and with a removal with no history. Text blocks 12–18 add nothing beyond the comment.
1. **Stale comments: two code comments and one test comment still named "a pair undo's push to the end" as a way the partner moves with no new order.** **Fixed.** Since `520d66c` a pair undo goes back in place while the generation holds, and it goes to the end only after a re-sort, which bumps the generation. The `planSpecialUndo` doc and `handleCancel`'s special-branch comment now name the remaining cause, a removal with no history (the missing-file or undecodable-JXL skip, the load-error toast's Remove). The test case says its input is the shape the old pair undo left. A sweep for the fact, not only the phrase, found no other live hit; the plan's round-1 log entry is history and stays. `media-viewer.js` stays at 11,569.

Held back:
- The single-mode pair undo groups a special entry with a rating's: **recorded, not fixed** (§ 6 line, → 🟤 at closeout; older than this PR).

### Round 4 — at `7018de2` ([comment](https://github.com/GoodAlex223/media-viewer/pull/102#issuecomment-6934923070))

**No issues found.** The reviewer confirmed the comment-only fix (a diff of `c29b37a..7018de2` filtered to non-comment lines is empty), accepted the round-3 held-back item, and accepted the two E2E failures as flakes after running both in isolation (2 passed). One held-back nit: this plan's `Last Updated` still read 2026-11-16, **recorded, not fixed** then and fixed at this closeout. No response comment: nothing to fix, and a docs-only push would only start another round.

### Close-out — at `7018de2` ([comment](https://github.com/GoodAlex223/media-viewer/pull/102#issuecomment-6935472466))

**No issues found.** A ruling on every bullet of the three response comments, all **Confirmed** or **Accepted**, none re-raised. First-hand, on a `git archive` copy of `7018de2`: unit 3,351 passed; lint 0 errors; E2E 269 passed, 7 skipped, 0 failed (14.2 min); a 15-case probe of the real methods; and mutants M6–M11, each failing at least one test. M6 now fails one test, not two: since `520d66c` the pair-undo path comes back exact under either rule, so only the missing-file test tells them apart. The reviewer disclosed writing its probe file into the shared checkout in rounds 1–3; checked here: no probe file in the PR's commits, and the checkout was clean.

Merged on the user's yes (2026-11-17) as `302b28e`, with `--merge`; the branch was deleted on the remote and locally.

## 9. Closeout Artifacts

| Artifact | Done / N/A + reason |
| --- | --- |
| `BACKLOG.md` — improvements extracted | Done: 🟤 [2026-11-17] "From: G2 closeout", six entries from § 6 (the struck odd-count and pair-undo items shipped in this PR, so they are not extracted); the 🟤 [2026-11-11] side-swap entry checked off; dated notes on 🔵 "Cut the pre-push E2E gate's cost…" (its flakiness watch fired) and 🟤 "Merge the two pair-undo branches of `handleCancel`…" (the reinsertion is now shared) |
| `TODO.md` — actionable items, § Spawned Tasks | Done: the 🟠 queue item ticked in place, ✅ DONE. No out-of-tree work, so no Spawned Tasks row |
| `DONE.md` — entry with plan link, summary, key changes | Done |
| `WEEKLY.md` — Summary-Table Status and the Daily-Schedule entries | Done: G2 `✅ PR #102` in the table and on Mon and Tue; both boxes checked, the MERGED line, and the user-in-the-loop To-decide line answered |
| `docs/README.md` — plan under Archived Plans; spec under Design Specs | Done (plan). N/A (spec): a small change, no spec; the description was approved in chat |
| `docs/archive/plans/` — plan moved, original deleted | Done: `git mv` |
| Propagation check (live docs) | Done: `CLAUDE.md` (the tree line and § Index Management) and `docs/ARCHITECTURE.md` were updated in the PR, and the review rounds' later changes (the pair undo, the pair rating's cursor) reached `CLAUDE.md` in `520d66c` and `7bbda62`. No live doc names `remainingFileOriginalIndex` or the partner-to-end move |
| Memory | Done: the session file, and the review-proposed-fix lesson extended with this PR's #2 |
