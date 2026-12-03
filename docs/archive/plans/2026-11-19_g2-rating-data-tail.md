# G2 The rating-data tail — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Task Reference**: [WEEKLY.md](../../planning/WEEKLY.md) G2 (Nov 23–27, Cleanup Week #6, 🏆, 7 SP)
**Created**: 2026-11-19
**Status**: Complete — merged as PR #104 (`c1fe162`, with `--merge`, 2026-11-22) after five review rounds and an owner-ruled change; closed out the same day
**Last Updated**: 2026-11-22
**Spec**: [G2 rating-data tail design](../../superpowers/specs/2026-11-19-g2-rating-data-tail-design.md) (approved 2026-11-19). It holds the analysis, the user's rulings and my calls. This plan does not restate them; read both.
**Branch**: `g2-rating-data-tail` (spec commit `41de00b`).

**Goal:** Fix the six held-back file- and rating-safety bugs (plus the folded-in toast Remove), each shown failing on `main` first, without growing `media-viewer.js` unasked.

**Architecture:** Each member gets a reproduction committed as an expected failure, then its fix in the renderer, with planning logic in the pure modules (`compare-queue.js`, `like-or-skip.js`) and the tournament write in `tournament.js`. Main gains one reply field (`statFailed`). There is no new module.

**Tech Stack:** Electron renderer (no bundler, ES modules for the extracted managers), Node main process, Vitest 4 (unit, source extraction), Playwright 1.58 (Electron E2E).

## Global Constraints

- `media-viewer.js` starts at 11,569 lines, its ceiling. The plan merges the two pair-undo branches to pay for new lines. **No separate task cuts unrelated code (user, 2026-11-19).** If the final count is above 11,569, stop before the push and ask the user, giving the exact number. Never edit `scripts/renderer-line-ceiling.txt` upward unasked.
- Reproductions check where each file is on disk, and what `.bulk_rated.json` and `.tournament_state.json` hold, not only the list.
- No guarded method calls another (`CLAUDE.md` § Async Patterns). Nothing here adds a new holder of `_fileOpInFlight`.
- `preload.js` is not touched. `loadFolder` already passes main's whole reply through, so `statFailed` needs no bridge change.
- An undo still targets `dirname(entry.originalPath)`, never the open folder (`tests/rating-data-safety-glue.test.js` pins this).
- The `.bulk_rated.json` format is unchanged.
- A Phase 0 test that passes on `main` gets its cause found before anything else. A member that will not reproduce is recorded in the log with what was tried, its task is skipped, and the user is told.
- Mutation checks run in a copy of the checkout (`git worktree add`, then delete with the junction scan from memory), never in the shared checkout.

## Review Focus

These are the cases most likely to bite that no member's reproduction exercises. Each line names the task that adds its test.

1. **A video or plain image still loading when the folder changes** (the `loadedmetadata`/`load` handlers, not the JXL await). Expected: the same outcome as the JXL case. Test: Task 6 step 6, a unit test of `_renderLost`, plus a source check that every handler consults it.
2. **A compare-mode render in flight at a folder switch.** Expected: the new folder opens in single mode with its first file on screen. Test: Task 6 step 7 (E2E, compare mode with a gated JXL side).
3. **A held label whose file returns in the same session through a bulk-rating undo.** Expected: the label is not duplicated across the two maps, and one copy is on disk. Test: Task 5 step 7.
4. **A pair undo where both restores fail.** Expected: nothing moves, both entries go back as a pair, and the next undo retries both. Test: Task 4 step 3 (unit on the merged branch).
5. **A tournament release write that never settles (offline drive).** Expected: the folder switch is not held. The quit's existing cap bounds the wait. Test: Task 2 step 1, last case.

## Model and Effort

| | Choice | Why |
|---|---|---|
| SP | 7 → **7.5** | +0.25 for the toast Remove, and +0.25 for member 2's ticket and `loadFolder` cleanup, which are wider than the BACKLOG line. Recent weeks' 1.6–1.9× puts the real figure, review included, near 12–14. |
| Execution | **Opus · `medium`**, Native (one session) | WEEKLY's guess, confirmed. The design is settled, so `xhigh` has no further reason. Tasks 4–6 edit the same `handleCancel`/render code, and their test mocks are shared, so one session is cheaper than handing context between subagents. Sonnet · `medium` would do for Task 3 and the doc edits, but a switch costs more than it saves at this size. |
| Switch | `/effort medium` and `/compact` at the hand-off after this plan | A natural break: the plan is written. |
| Final review | `/code-review xhigh` in a **separate session**, asked first (WEEKLY: thorough, bumped one level for file moves) | The code moves files and undoes moves. |

## Files Affected

| File | Action | Purpose |
|---|---|---|
| `main.js` (`load-folder` handler, ~524–545) | Modify | Member 1: reply carries `statFailed` |
| `media-viewer.js` | Modify | Members 1–6 and the toast Remove |
| `compare-queue.js` | Modify | `isPairOnTop`, `planLoneUndo` |
| `like-or-skip.js` | Modify | `neighbourAfter`; `planUndoReinsertion` uses neighbours |
| `tournament.js` | Modify | `releaseEngine` |
| `tests/e2e/rating-data-tail.test.js` | Create | Every E2E reproduction (Task 1) |
| `tests/rating-data-tail-glue.test.js` | Create | Source-extraction tests for the renderer methods |
| `tests/compare-queue.test.js`, `tests/like-or-skip.test.js`, `tests/tournament-manager.test.js` | Modify | Pure-module cases |
| `tests/rating-data-safety-glue.test.js` | Modify | The pinned `_moveBackFromHistory` count in `handleCancel` (6 → the merged count) |
| `tests/media-viewer-utils.test.js`, `tests/like-or-skip-glue.test.js` | Modify, if needed | Mock contexts that call `handleCancel`/`removeFileFromList` |
| `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/MANUAL_TESTING.md`, `docs/planning/BACKLOG.md`, `docs/README.md` | Modify | Task 7 |

**Live-surface preflight (Task 7):**

- `CLAUDE.md`:
  - § Cache Management: the `removeFileFromList` and bulk-rated bullets;
  - § State Management: the "Compare-pair undo" bullet;
  - the tournament persistence bullet (`loadFolder` nulls the engine);
  - § Async Patterns: the file-op guard's list (the toast's Remove now refuses during a render);
  - § Active gotchas, "Tournament mode is folder-scoped".
- `docs/ARCHITECTURE.md`: grep for `removeFileFromList`, `bulk_rated` and `engine = null`.
- A comment sweep over every method touched (`CLAUDE.md` § Best Practices). Two comments are known to need it:
  - the comment above `handleCancel`'s compare-pair branch (~5330, "Both entries must be compareMode, as in the single-mode branch below");
  - `removeFileFromList`'s JSDoc.

## Dependencies

- `main` at `ca28267`. G1 changes `tests/e2e/helpers/electron-app.js` (hidden windows and a profile per launch) and merges Tuesday. **Merge `main` into this branch before its last push** and re-run the E2E suite after that merge.
- User steps:
  - review this plan;
  - rule on the line count if it ends above 11,569;
  - approve the push and the merge (per PR);
  - the review session (asked first).

---

## Tasks

### Task 1: Phase 0 — every reproduction, failing on this branch (= `main` + docs)

**Files:**
- Create: `tests/e2e/rating-data-tail.test.js`, `tests/rating-data-tail-glue.test.js`
- Modify: `tests/like-or-skip.test.js`, `tests/tournament-manager.test.js`

**Interfaces:**
- Produces: the tests below. Each is first run **unmarked** to capture its failure message in § Implementation Log. Then it is marked `test.fail()` (Playwright, the first line of the body) or `it.fails(...)` (Vitest) and committed. Each later task removes its own marker.
- A marked test passes only while it still fails, so the pre-commit `vitest` gate stays green, and a test that starts passing early is reported.

E2E file setup:
- reuse `rating-data-safety.test.js`'s `open()`/`waitForIdle` pattern and the `createTempFixtureDir` helper;
- `mediaIn(dir)` lists files on disk;
- `shown(page)` returns `{ name: mv.fileName.title, visible: count of .media-container .media-display not display:none }`;
- `gateJxl(page)` wraps `mv.decodeJxl` so that each call waits on `window.__releaseJxl()` before calling the original.

Fixture names must sort the intended file first in `readdir` order. `createTempFixtureDir` copies by fixture name, so the test renames after copying where needed (`fs/promises.rename`).

- [ ] **Step 1: Write the member 1 reproductions** (E2E). In each case, a garbage-bytes file, `broken.png` (written by the test), carries a `good` label seeded in `.bulk_rated.json` before `loadFolder`:
  - `'member 1: the toast Remove keeps the label on disk'`: single mode, `broken.png` fails, then `_removeFailedFileByPath(brokenPath)`. Expect `.bulk_rated.json` `good` to contain `broken.png`, polled for 2 s.
  - `'member 1: a compare-mode load failure keeps the label'`: `switchMode('compare')` with `broken.png` in the first pair, then Remove on its toast (`_removeFailedFileByPath(brokenPath, 'left'|'right')`). Same expectation.
  - `'member 1: a tournament skip keeps the label'`: start a tournament with `broken.png` dealt in. Wait until `mv.mediaFiles` lacks it. Same expectation.
  - `'member 1: a name the listing cannot stat keeps its label'`: write a file whose name holds a lone surrogate (`'x\uD800.png'`, written through Node `fs`). Seed `.bulk_rated.json` with `good: [<the name readdir returns>]`, read back with `readdir` first. Load the folder. Expect the name still in `good` on disk.
  - **Fallback** if Node cannot create the name on this volume: a unit test of `loadBulkRatedFile` given that name in `statFailed`. Record which case ran.
- [ ] **Step 2: Write member 2 and the toast Remove** (E2E):
  - `'member 2: a folder switch during a JXL decode ends on the new folder's file'`:
    1. Folder A holds `a.jxl` (from `static.jxl`) first; folder B holds PNGs.
    2. `gateJxl`, then render A's first file (`showMedia()`, not awaited), then `mv.loadFolder(B)` (not awaited, after `grantFolder`), then `__releaseJxl()`, then wait for idle.
    3. Expect `shown.name === mediaFiles[currentIndex].name` and `visible === 1`.
    4. Then `moveCurrentFile('like')`. Expect `mediaIn(B.likeDir)` to equal `[shown.name]`.
  - `'member 2: Remove on an old toast while the next file loads moves nothing unseen'`:
    1. Single mode with `broken.png`, `b.jxl`, `c.png`, `d.png` in that order; `broken.png` fails and its toast stays.
    2. `gateJxl`, then `nextMedia()`, then `_removeFailedFileByPath(brokenPath)`, then `__releaseJxl()`, then idle, then `moveCurrentFile('like')`.
    3. Expect the liked file to be `shown.name` (`b.jxl`).
- [ ] **Step 3: Write members 3 and 4** (E2E):
  - `'member 3: a pair undo keeps the file that came back'`:
    1. Compare mode with 4 PNGs; `moveComparePair('left', 'like', 'dislike')`.
    2. Delete the dislike-side file from `dislikeDir`, then `handleCancel()`.
    3. Expect the left file to be in `source.dir` on disk **and** in `mediaFiles`, and `moveHistory.length` to be 1.
    4. A second `handleCancel()` leaves the left file in `mediaFiles` exactly once.
  - `'member 4: a single-mode undo never pairs a special move with a rating'`:
    1. Files `a`–`h` (copies of `red-1x1.png`, `addFile`); compare mode.
    2. Set `currentIndex = 2` and `showMedia()`, then rate `c|d` (`moveComparePair('left', 'like', 'dislike')`).
    3. With `e|f` on screen, `moveToSpecialFolder('left')`.
    4. `switchMode('single')`, then `handleCancel()`.
    5. Expect `e` back in `source.dir` and `d` still in `dislikeDir`.
- [ ] **Step 4: Write member 5** (unit, `tests/like-or-skip.test.js`):
  - `it.fails('member 5: a removal with no history between batch and undo does not shift the files')`:
    - `before = [a, b, c, d, e]`; batch `b`, `d` moved; their neighbours are `c` and `e`.
    - After the batch: `[a, c, e]`. A history-free removal of `a` leaves `[c, e]`.
    - `planUndoReinsertion([c, e], [{file: b, originalIndex: 1, neighbourPath: c.path}, {file: d, originalIndex: 3, neighbourPath: e.path}], { orderUnchanged: true })` must equal `[b, c, d, e]`.
  - Also add an E2E, `'member 5: the batch undo after a toast Remove keeps the order'`:
    - in `rating-data-tail.test.js`, copy `like-or-skip.test.js`'s `enterAiOrder`/`press` helpers;
    - skip files 0 and 2, `F`, `Enter`, `_removeFailedFileByPath(<a file before the batch>)`, `Control+a`;
    - expect the list to equal the original order minus the removed file.
- [ ] **Step 5: Write member 6** (unit + E2E):
  - `it.fails('member 6: a pick pending at a folder switch is written to its folder')` in `tests/tournament-manager.test.js`:
    1. Fake timers; `handleStartClick('/A', 3)`, then `writeSpy.mockClear()`.
    2. Record a pick, which schedules a write.
    3. Do what `loadFolder` does: today `tm.engine = null`; after Task 2, `tm.releaseEngine()`. Write the test against `releaseEngine` with a `typeof` fallback to the null, so it runs on both.
    4. `vi.advanceTimersByTime(600)`, then flush microtasks.
    5. Expect `writeSpy` called with `'/A'`, and its state to hold the pick.
  - E2E: `'member 6: a pick just before a direct folder switch reaches disk'`:
    1. Tournament in A; one pick through `mv.handleTournamentPick` or the side's click handler (whichever the existing tournament E2E uses).
    2. At once, `mv.loadFolder(B)`; wait 1.5 s.
    3. Expect A's `.tournament_state.json` to record that pick: its results/history length is one more than right after Start.
- [ ] **Step 6: Run every new test unmarked; record each failure line in § 4.** Run `npx playwright test tests/e2e/rating-data-tail.test.js` and `npx vitest run tests/like-or-skip.test.js tests/tournament-manager.test.js`. Expected: each fails for the reason in spec § 4. An unexpected pass is investigated before going on. One that cannot be made to fail is recorded and its task is skipped.
- [ ] **Step 7: Add the markers, run again (all pass as expected failures), and commit.**

```bash
git add tests/e2e/rating-data-tail.test.js tests/like-or-skip.test.js tests/tournament-manager.test.js
git commit -m "test(g2): reproduce the rating-data tail on main, as expected failures"
```

### Task 2: Member 6 — `TournamentManager.releaseEngine()`

**Files:**
- Modify: `tournament.js`; `media-viewer.js` (`loadFolder` at ~3080 and ~3100; the resume read at ~5629)
- Test: `tests/tournament-manager.test.js`

**Interfaces:**
- Produces: `releaseEngine(): void` on `TournamentManager`.
  - If a write is owed (the timer is armed, or `_persistPending`), it clears the timer and serializes `this.engine` at once.
  - It then starts the write of that snapshot to `this._persistFolder`. The write is chained after any write already running and stored in `this._writeInFlight`, so `flushPending()` (the quit) awaits it.
  - It then sets `this.engine = null`. It never awaits.
  - A re-drain at the write's end follows `_drain`'s existing `finally` rule.

- [ ] **Step 1: Add the unit cases**:
  - `'releaseEngine writes nothing when nothing is owed'`, after `cancelPending()`.
  - `'releaseEngine chains after a running write; the two land in order'`.
  - `'flushPending waits for the release write'`.
  - `'releaseEngine returns at once even when the write never settles'`: a `writeTournamentState` that never resolves; `releaseEngine()` returns synchronously and `engine` is null.
- [ ] **Step 2: Run them; expect `releaseEngine is not a function`.**
- [ ] **Step 3: Implement `releaseEngine()`.** In `loadFolder`, replace both `this.tournament.engine = null;` with `this.tournament.releaseEngine();`. Before `readTournamentState` in the resume path (~5629), add `await this.tournament.flushPending();` so a resume reads after the release write.
- [ ] **Step 4: Remove member 6's markers; run `npx vitest run tests/tournament-manager.test.js` and `npx playwright test tests/e2e/rating-data-tail.test.js -g "member 6"`.** Expected: PASS.
- [ ] **Step 5: Commit** — `fix(g2): a tournament pick pending at a folder switch is written to its own folder`.

### Task 3: Member 5 — a batch undo placed by neighbour

**Files:**
- Modify: `like-or-skip.js`; `media-viewer.js` (`dislikeSkippedFiles` ~5094, `_undoSkipBatch` ~5165)
- Test: `tests/like-or-skip.test.js`

**Interfaces:**
- Produces: `neighbourAfter(filesBefore: Array<{path}>, movedPaths: Set<string>, index: number): string|null`. It returns the path of the first file after `index` in `filesBefore` that is not in `movedPaths`, or `null`.
- Changes: each item of `planUndoReinsertion`'s `restored` may carry `neighbourPath`.
  - With `orderUnchanged`, in ascending `originalIndex`:
    - a string `neighbourPath` that is listed in the result being built: insert just before it;
    - `null`: append at the end;
    - `undefined`, or a neighbour no longer listed: today's index rule, `missing` shift included.
  - Without `orderUnchanged`: unchanged (parked at the front).

- [ ] **Step 1: Add the unit cases**:
  - `neighbourAfter`: a moved run (`b`, `c` moved, neighbour `d`); the last file (`null`); a neighbour that is itself unmoved.
  - `planUndoReinsertion`:
    - two files sharing one neighbour keep their order;
    - a neighbour gone falls back to the index rule;
    - a `null` neighbour appends;
    - `orderUnchanged: false` is unchanged.
- [ ] **Step 2: Run; expect `neighbourAfter is not a function` and the member 5 expected-failure.**
- [ ] **Step 3: Implement.**
  - In `dislikeSkippedFiles`, each `moved` item gets `neighbourPath: LikeOrSkip.neighbourAfter(filesBefore, movedPaths, sub.originalIndex)`, set where the entry is pushed (`movedPaths` already exists there).
  - In `_undoSkipBatch`'s `reinsert` map, pass `neighbourPath: sub.neighbourPath`.
- [ ] **Step 4: Remove member 5's markers. Run `npx vitest run tests/like-or-skip.test.js tests/like-or-skip-glue.test.js` and the member 5 E2E.** Expected: PASS.
- [ ] **Step 5: Commit** — `fix(g2): a batch undo puts each file back beside its neighbour`.

### Task 4: Members 4 and 3 — pairs by tag, and an undo that keeps what came back

**Files:**
- Modify: `compare-queue.js`; `media-viewer.js` (`moveComparePair` ~6981; `handleCancel` ~5324–5387)
- Test: `tests/compare-queue.test.js`, `tests/rating-data-tail-glue.test.js`, `tests/rating-data-safety-glue.test.js` (the pinned count)

**Interfaces:**
- Produces:
  - **`pairOf`**: the secondary entry of `moveComparePair` carries `pairOf: primaryEntry`, an object reference. No other entry carries it.
  - **`CompareQueue.isPairOnTop(history: object[]): boolean`**: `history.length >= 2 && history.at(-1).pairOf === history.at(-2)`, with `pairOf` defined.
  - **`CompareQueue.planLoneUndo({ back, lost, first }, orderGeneration: number, length: number): { at: number, pairIndex: number|null }`**:
    - `first` is the pair's primary entry, which carries `orderGeneration`/`prevPairIndex`.
    - Exact when `first.orderGeneration === orderGeneration` and `Number.isInteger(back.listIndex)`. Then `at = clamp(back.listIndex − (Number.isInteger(lost.listIndex) && lost.listIndex < back.listIndex ? 1 : 0), 0, length)`. Otherwise `at = length`.
    - `pairIndex` follows `planPairUndo`'s rule.

- [ ] **Step 1: Add the `compare-queue.test.js` cases.**
  - `isPairOnTop`:
    - a rating's two entries → true;
    - a special entry over a rating's second → false;
    - an orphan primary (secondary never pushed) → false;
    - a lone leftover over an unrelated rating → false;
    - fewer than two entries → false.
  - `planLoneUndo`:
    - the left came back with right `listIndex` 4 and left 3 → `at` 3;
    - the right came back with left 3 and right 4 → `at` 3;
    - the right came back with right 2 and left 5 → `at` 2;
    - order changed → `at === length`;
    - clamp past the end.
- [ ] **Step 2: Add the `rating-data-tail-glue.test.js` cases for the merged `handleCancel` pair branch.** Extract `handleCancel`, with mock `moveHistory`, `_moveBackFromHistory` (per-entry success or throw), `_reinsertUndonePair`, `restoreFeatureCachesFromHistory`, `showMedia`, `showError` and `showNotification`:
  - both back → `_reinsertUndonePair` called once, the history shrinks by 2;
  - **only the first back** → that file is spliced in at `planLoneUndo`'s `at`, its caches are restored, `showError` is called with `Could not restore ${lost.fileName}: ${message}. Press Undo to try it again`, and the history ends `[..., lost]` with no `pairOf` partner below it;
  - only the second back → mirrored;
  - **both fail** → no splice, history `[..., first, second]` restored in that order, one `showError`;
  - a special entry over a rating's second in single mode → the single-file branch runs (one `_moveBackFromHistory` call).
- [ ] **Step 3: Run; expect the new cases and the member 3/4 expected-failures to fail.**
- [ ] **Step 4: Implement.**
  - In `moveComparePair`, add `pairOf: primaryEntry` to `secondaryEntry`.
  - In `handleCancel`, replace the two pair branches (compare ~5324 and single ~5358) with **one** branch under `CompareQueue.isPairOnTop(this.moveHistory)`, placed after the compare-special branch:
    1. Try both restores, sequentially and each in its own `try`.
    2. If both came back, do what today's branches do (`_reinsertUndonePair`; `_restoredPairFiles` only in compare mode).
    3. If one came back, splice it in at `planLoneUndo(...).at`, set `currentIndex` to that index, restore its caches, and set `mlComparePairIndex` from `pairIndex` when it is not null. Notify `✅ Restored ${back.fileName}`, call `showError` for the lost one, and push the lost entry back.
    4. If none came back, push both back in order and call `showError` once.
    5. Render when anything came back.
  - Update the comment above the old compare branch, and the glue test's pinned count of `this._moveBackFromHistory(` in `handleCancel` (6 → the new count, stated in the test).
- [ ] **Step 5: Remove the member 3/4 markers. Run `npx vitest run` (whole unit suite: the unit tests hold 65 references to `handleCancel`, many of them mock contexts) and the member 3/4 E2E, plus `npx playwright test tests/e2e/compare-mode.test.js tests/e2e/rating-data-safety.test.js`.** Expected: PASS.
- [ ] **Step 6: Commit** — `fix(g2): pair undo recognises its pair by tag and keeps what came back`.

### Task 5: Member 1 — a label stays unless its file left

**Files:**
- Modify: `main.js` (`load-folder`); `media-viewer.js` (constructor, `removeFileFromList` ~1415, `loadBulkRatedFile` ~9306, `saveBulkRatedFile` ~9347, `undoBulkRating` ~5129, `loadFolder` ~3115, the four move sites ~1945, ~2109, ~5086, ~7019–7020)
- Test: `tests/rating-data-tail-glue.test.js`, E2E member 1

**Interfaces:**
- **`load-folder` reply**: `{ success: true, files, statFailed: string[] }`. `statFailed` holds the names `listMediaEntries` passed to `onSkip`.
- **`MediaViewer._heldBulkRated: Map<string, 'good'|'bad'>`**: initialised in the constructor beside `bulkRated` and reset in `loadBulkRatedFile`.
- **`loadBulkRatedFile(statFailed: string[] = [])`**: called as `await this.loadBulkRatedFile(result.statFailed)`. For each name in the file:
  - listed → `bulkRated`;
  - in `statFailed` → `_heldBulkRated`;
  - else pruned (save, as today).
  - The two bucket loops may become one.
- **`removeFileFromList(filePath, { deferBulkSave = false, dropLabel = false } = {})`**:
  - Without `dropLabel`, a label moves from `bulkRated` to `_heldBulkRated`, with no save.
  - With it, the label is deleted and saved as today, unless `deferBulkSave`.
  - The four move sites pass `dropLabel: true` (the batch passes both options).
- **`saveBulkRatedFile`** writes `_heldBulkRated` and `bulkRated` together.
- **`undoBulkRating`** sets or deletes in whichever map holds the name (`_heldBulkRated` if it has it, else `bulkRated`).

- [ ] **Step 1: Add the glue cases.**
  - `removeFileFromList`:
    - default → label moved to held, `saveBulkRatedFile` not called;
    - `dropLabel` → deleted and saved;
    - `dropLabel` + `deferBulkSave` → deleted, not saved.
  - `loadBulkRatedFile(['gone-but-listed.png'])` with a file listing `good: [listed, statFailed, absent]` → active `{listed}`, held `{statFailed}`, one save (pruned `absent`).
  - `saveBulkRatedFile` → the payload holds held and active names, each once.
  - **Source control:** `removeFileFromList(` appears in `media-viewer.js` exactly at the reviewed set of sites, the five with `dropLabel: true` and the others without (count each). A new call site fails the test until it is classified.
- [ ] **Step 2: Run; expect failures on `_heldBulkRated` and the counts.**
- [ ] **Step 3: Implement main's `statFailed`** (collect in the existing `onSkip`) and the renderer interfaces above.
- [ ] **Step 4: Remove member 1's markers; run the glue tests and the member 1 E2E.** Expected: PASS.
- [ ] **Step 5: Add an E2E**, `'member 1: a kept label is back in use after a reload'`: after the toast Remove case, reload the folder. Expect `mv.bulkRated.get('broken.png') === 'good'` (stat succeeds, so the file is listed again).
- [ ] **Step 6: Add a BACKLOG note** under "Remember a stable decode failure, so an undecodable training file stops blocking the model cache":

```markdown
  ↳ **2026-11-19 (G2 plan)**: member 1 adds a way in: a labelled file that breaks after rating keeps its label (user ruling), so it counts as a failed row on every later AI sort of that folder.
```

- [ ] **Step 7: Add the Review Focus #3 glue case.** A bulk rating of `x`, then `x` removed by toast (label held), then `undoBulkRating`. Expect `x` in neither map when `previous` is undefined, and in held only when `previous` is set, never both.
- [ ] **Step 8: Run `npx vitest run`; expect PASS. Commit** — `fix(g2): a bulk label is kept unless its file left the folder`.

### Task 6: Member 2 and the toast Remove — a render whose list changed draws nothing

**Files:**
- Modify: `media-viewer.js` (`showSingleMedia` ~3763, `showCompareMedia` ~3924, `setupImageHandlers` ~4411, `setupVideoHandlers` ~4472, `setupCompareImageHandlers` ~4301, `setupCompareVideoHandlers` ~4356, `_onOrderChanged` ~1468, `_switchToFolderNow` ~3500, `loadFolder` ~3117, `_removeFailedFileByPath` ~1621)
- Test: `tests/rating-data-tail-glue.test.js`, E2E member 2

**Interfaces:**
- Produces:
  - `this._renderTicket: object|null`.
  - `_takeRenderTicket(): object`: sets and returns a fresh `{}`. It is called first thing in `showSingleMedia` and in `showCompareMedia` after its early `< 2` branch.
  - Revocation is `this._renderTicket = null`, in `_onOrderChanged` and at the top of `_switchToFolderNow` (after its refusals, before `cleanupCurrentMedia`).
  - **`_renderLost(ticket): boolean`**:
    - `false` while `ticket === this._renderTicket`.
    - When `this._renderTicket === null` (revoked, no newer render): clears `isLoading`, `mediaNavigationInProgress` and `isVideoLoading`, hides the spinner, and returns `true`.
    - When a newer ticket exists: returns `true` and touches nothing.
    - It never draws.
  - **`_settleRevokedRender(): Promise<void>`**: if `this._renderTicket === null && (this.isLoading || this.mediaNavigationInProgress)`, it awaits `cleanupCurrentMedia()` and then clears the three flags. `loadFolder` awaits it just before its `await this.showMedia()`.

**Resume points**, from the trace on 2026-11-19. Each gets `if (this._renderLost(ticket)) return;`, or `&& !this._renderLost(ticket)` folded into the handler's existing guard:
- **`showSingleMedia`**: after the 150 ms cleanup wait (~3774); after `decodeJxl` (~3787); after `startJxlAnimation` (~3795); `setupImageHandlers` `onLoad`/`onError`; `setupVideoHandlers` `onLoadedMetadata`/`onError`.
  - The handlers take the ticket as a second parameter, `setupImageHandlers(file, ticket)`.
- **`showCompareMedia`**: after `Promise.all(cleanupPromises)` (~3966); after the 50 ms wait (~3977); after the `checkFileExists` pair (~4028); after each `decodeJxl` (~4078, ~4132); `setupCompareImageHandlers`/`setupCompareVideoHandlers` `onLoad`/`onLoadedMetadata`/`onError`.
  - The ticket goes through `opts.ticket`. When it is absent (the tournament fast path), the handler does not check.
- **Out of scope, with a reason (spec § 3.2):** the tournament pass (`_buildTournamentSide`) sets no render flags. `loadFolder` exits tournament mode and `switchToSingleModeUI` removes the compare wrappers, so a late `_buildTournamentSide` inserts into a detached wrapper and nothing is shown. Step 8 checks this claim with an E2E. If it fails, the check is added to `_buildTournamentSide` after its decode, and the user is told it was added.

- [ ] **Step 1: Add the glue cases for `_renderLost`**: current → false, no side effects; revoked → true, flags cleared; newer ticket → true, flags untouched. Add one for `_settleRevokedRender` (cleans up only when revoked with flags set).
- [ ] **Step 2: Add the source check (Review Focus #1).** Each of the six handler functions and each listed await in `showSingleMedia`/`showCompareMedia` is followed by a `_renderLost(` call. Count the occurrences per method and state the expected numbers in the test.
- [ ] **Step 3: Add a glue case for the toast Remove.** With `isLoading` or `mediaNavigationInProgress` set, `_removeFailedFileByPath` calls `showNotification('Wait for the file to finish loading', 'info')` and does not call `removeFailedFile`.
- [ ] **Step 4: Run; expect the failures.**
- [ ] **Step 5: Implement the interfaces, the resume-point checks, the revocations, the `loadFolder` call, and the refusal in `_removeFailedFileByPath`** (after its two existing refusals).
- [ ] **Step 6: Remove the member 2 and toast-Remove markers. Run the glue tests, the member 2 E2E, and `npx playwright test tests/e2e/jxl-rendering.test.js tests/e2e/navigation.test.js tests/e2e/video-controls.test.js tests/e2e/recent-folders.test.js tests/e2e/compare-mode.test.js`.** Expected: PASS.
- [ ] **Step 7: Add the E2E for Review Focus #2**, `'member 2: a compare render in flight at a folder switch opens the new folder in single mode'`: compare mode with a JXL side gated, `loadFolder(B)`, release. Expect `isCompareMode === false`, `shown.name === mediaFiles[0].name` and `visible === 1`.
- [ ] **Step 8: Add the E2E for the tournament claim**, `'member 2: a tournament pair in flight at a folder switch is never shown'`: tournament with a gated JXL side, `loadFolder(B)`, release. Expect `visible === 1` and the visible file to be B's.
- [ ] **Step 9: Commit** — `fix(g2): a render whose list changed under it draws nothing; Remove waits for the render`.

### Task 7: Verify, measure, document

- [ ] **Step 1: Measure the renderer.** Run `node -e "console.log(require('fs').readFileSync('media-viewer.js','utf8').split('\n').length - 1)"` and `wc -l media-viewer.js`.
  - At or below 11,569: lower `scripts/renderer-line-ceiling.txt` to the exact count, with a dated line saying why.
  - Above it: **stop and ask the user**, giving the number and the lines each task added.
- [ ] **Step 2: Run the full gates.** `npx vitest run`, `npm run lint`, `npm run format:check`, then the full E2E suite (`npm run test:e2e`, 10–18 min). Record the counts in § 6.
- [ ] **Step 3: Run the mutation checks in a separate worktree.** For each member, revert only its fix and confirm its reproduction fails again:
  - **M1:** `dropLabel` default `true`.
  - **M2:** `_renderLost` returns `false`; and, separately, no revocation in `_onOrderChanged`.
  - **M3:** push both entries on any failure.
  - **M4:** `isPairOnTop` checks `compareMode` only.
  - **M5:** ignore `neighbourPath`.
  - **M6:** `releaseEngine` = `engine = null`.
  - **Toast Remove:** drop the refusal.
  Record each result in § 6.
- [ ] **Step 4: Edit the live surfaces** from the preflight above, and run the comment sweep.
- [ ] **Step 5: Add `docs/MANUAL_TESTING.md` scenarios**, each naming where to look:
  - remove a broken file's toast, then reopen the folder and check `.bulk_rated.json`;
  - delete a moved file from the dislike folder, then undo the pair;
  - make a tournament pick and switch folders within half a second, then check `.tournament_state.json`.
- [ ] **Step 6: Commit** — `docs(g2): rating-data tail — CLAUDE.md, architecture, manual scenarios, ceiling`.

### Task 8: PR and close-out (after the user's approval)

- [ ] **Step 1: Merge `main` (G1's helpers).** Re-run the E2E suite, and push only with the user's go-ahead. After the push, check the PR's commit list, because a shared checkout can add commits.
- [ ] **Step 2: Open the PR.** Its body names the six BACKLOG entries by title, the ceiling result, and the Phase 0 table.
- [ ] **Step 3: Review** with `/code-review xhigh` in a separate session, asked first. Each review round fixes the findings and records held-back notes here. The merge is asked for per PR.
- [ ] **Step 4: Close out after the merge**: Extract → Archive → Transition → Commit → Capture learnings, per `~/.claude/rules/planning-closeout.md`. That covers the six BACKLOG entries and WEEKLY's G2 rows.

---

## 4. Implementation Log

### 2026-11-19 — PHASE: Planning

- Branch `g2-rating-data-tail` cut from `main` at `ca28267`. The brainstorm ran (member 1 ruled 2026-11-18; members 2–6 confirmed 2026-11-19). A builder check produced three rulings, all as recommended. The spec was approved and committed as `41de00b`.
- **Trace while planning (spec § 3.2 refined, behaviour unchanged):**
  - The approved "a stale render hands over to a fresh `showMedia()`" cannot be ordered safely against `loadFolder`. A hand-over during the load's awaits renders before `switchToSingleModeUI`; no hand-over leaves nothing drawn once the load's own `showMedia()` had returned early.
  - The fix: render tickets, revoked in `_onOrderChanged` and at the top of `_switchToFolderNow`; a revoked render never draws; `loadFolder` settles a revoked render still in flight and always draws.
  - The same trace found a plain image's and a video's `load`/`loadedmetadata` handlers to be resume points as wide as the JXL await (Review Focus #1).
- `media-viewer.js` 11,569 lines at the start. Estimate by task: T2 +1, T3 +1, T4 −15 to −25 (two branches merged), T5 +6, T6 +25 to +35. The net is likely positive, so the user is asked at Task 7 step 1.

### 2026-11-19 — PHASE: Task 1, Phase 0 (every reproduction failing at `bbf6fc6`)

Each test was run unmarked first. All 12 fail for the reason spec § 4 gives:

| Test | Failure, unmarked |
|---|---|
| E2E member 1, toast Remove | `.bulk_rated.json` `good` is `[]`: expected to contain `broken.png` |
| E2E member 1, compare-mode load failure | the same |
| E2E member 1, tournament skip | the same |
| Unit member 1, a name the listing cannot stat (**fallback ran**) | the save writes `['listed.png']`, not `['listed.png', 'unstattable.png']` |
| E2E member 2, folder switch during a JXL decode | screen shows `a.jxl`; `mediaFiles[currentIndex]` is `green-1x1.png` |
| E2E member 2, toast Remove during a held decode | Like moved `d.png`; `c.jxl` was on screen |
| E2E member 3, pair undo with the second file gone | the first file is back on disk but not in `mediaFiles` (`[normal, red]`); the console shows `Failed to undo move: ENOENT` |
| E2E member 4, single-mode undo after a pair and a special move | `disliked/` is `[]`: `d.png` came back with the special file |
| Unit member 5, `planUndoReinsertion` | `[c, b, e, d]`, expected `[b, c, d, e]` |
| E2E member 5, batch undo after a toast Remove | `[c, b, e, d]`, expected `[b, c, d, e]` |
| Unit member 6, `TournamentManager` | no write: `[]`, expected `['/A']` |
| E2E member 6, a pick then `loadFolder(B)` | A's `.tournament_state.json` `gamesPlayed` stays `0` |

- **Member 1's stat case ran as the fallback unit test.** Node writes a lone surrogate in a file name as U+FFFD, and that name stats fine (probed on this volume), so no E2E can make the listing fail a `stat`.
- Fixture order: `blue-1x1.png` and `b.jxl` sort before `broken.png`. The first unmarked run timed out on those two tests, so their fixtures were renamed or swapped (`c.jxl`, `normal-320x240.png`).

### 2026-11-19 — PHASE: Tasks 2–6, the fixes

- **Task 2 (M6), `23474de`:** `releaseEngine()`. `_drain`'s cleanup now clears `_writeInFlight` only while it is still its own write; otherwise a running write's cleanup erased the chained release write, and `flushPending` skipped it. The member 6 unit test had started in `/A` while `handlePairResult` writes to the host's folder, so it now starts in the host's folder. Its Task 1 RED still held: nothing at all was written then.
- **Task 3 (M5), `99a100c`:** `LikeOrSkip.neighbourAfter` and neighbour placement.
- **Task 4 (M3+M4), `481de0d`:** `pairOf`, `isPairOnTop`, `planLoneUndo`, one pair branch. The `handleCancel` pinned count went 6 → 3. Single mode's notice is now "✅ Restored …", as compare mode's was.
- **Task 5 (M1), `c2ba24c`:** `statFailed`, `_heldBulkRated`, `dropLabel` at the five moves. `showCompareMedia`'s four missing-file removals hold the label too; the next load prunes it if the file is really gone.
- **Task 6 (M2 + toast), `efbd0e0`:** render tickets. The JXL decode **catch** paths check the ticket as well (4 checks in `showSingleMedia`, 7 in `showCompareMedia`): a decode rejecting after revocation would otherwise clear a newer render's flags, raise a toast, or remove a file from the new list. The tournament claim held, so `_buildTournamentSide` is unchanged.
- Mock contexts in `media-viewer-utils`, `like-or-skip-glue`, `recent-folders-glue` and `feature-cache-harness` gained the new members (`releaseEngine`, `flushPending`, `_heldBulkRated`, `_settleRevokedRender`, `pairOf`). The two "a removal saves by default" tests now pass `dropLabel`, since that default changed by design.

### 2026-11-19 — PHASE: Task 7, measure and verify

- **Lines:** 11,624 after Task 6 (+55: T2 +2, T3 +5, T4 −17, T5 +10, T6 +55; the estimate was +18 to +33). The user chose "trim, then raise". The trim (`a345d33`: comments, plus `_settleRevokedRender` reusing `_renderLost`) brought it to **11,613**. The user approved raising the ceiling from 11,569 to 11,613.

## 5. Key Discoveries

- Node writes a lone surrogate in a file name as U+FFFD, and that name stats fine, so an E2E cannot make `listMediaEntries` fail a `stat` on NTFS through Node.
- A render-ticket check is also needed in each decode's `catch`, not only after the await: a rejection that arrives after revocation runs that render's failure branch against the new list.
- `flush()` waits until no write is in flight, the chained release write included. A test that awaits `flush()` before releasing that write deadlocks by design.

## 6. Testing

### Test Results

- **Full gates before the trim** (2026-11-19): `npx vitest run` 3,394 passed, 1 skipped; `npm run lint` 0 errors (2 old `no-shadow` warnings in tests); `npm run format:check` fails only on the git-ignored local `CLAUDE-SECURITY-*` scan folders; `npm run test:e2e` 281 passed, 7 skipped (13.0 min).
- **After the trim:** the unit suite 3,394 and the G2 E2E file 12/12. On `main`'s ID-update push, the pre-push E2E passed 269.
- **Mutation checks**, each in a `git archive` copy of HEAD (rdp-preload pointed at the repo's `node_modules`). A baseline ran before and after (158 unit + 13 E2E, clean). Every mutant was killed:

| Mutant | Unit | E2E |
|---|---|---|
| M1: `dropLabel` defaults to `true` | 1 failed | 4 of 5 member-1 tests failed (the stat test does not go through a removal) |
| M1 main: no `statFailed.push` | — | the stat test failed |
| M2a: `_renderLost` always `false` | 3 failed | 3 failed |
| M2b: no revocation in `_onOrderChanged` | — | 2 failed |
| M3: both entries pushed back on any failure | 2 failed | member 3 failed |
| M4: `isPairOnTop` reads `compareMode` only | 4 failed | member 4 failed |
| M5: `neighbourPath` ignored | 3 failed | member 5 failed |
| M6: `releaseEngine` writes nothing | 4 failed | member 6 failed |
| Toast Remove: no refusal | 1 failed | the toast test failed |

- **History rewrite (2026-11-19):** at the user's ruling, history was rewritten and force-pushed; the IDs are remapped in `docs/archive/commit-id-map-2026-11-19.txt`. Not part of G2's scope; recorded here because it interrupted Task 7.
- **Member 1, real path:** `'member 1: a name the listing cannot stat keeps its label'` stubs main's `fs.promises.stat` (through `process.getBuiltinModule('fs')`) and asserts the stub fired. It closes the gap left by the fallback unit test (flagged by a side agent).

## 7. Future Improvements

- **An undo entry whose restore keeps failing blocks everything beneath it**, for single files and lone pair leftovers alike (spec § 7). Route: 🟤.
- **A file that stays unreadable for good keeps its held label for good** (spec § 7, accepted). Route: 🟤, low.
- **A labelled file that breaks after rating blocks the model cache** (spec § 7, accepted). Route: a dated note on the existing 🟤 entry, done in Task 5 step 6.
- **A failed `releaseEngine` write is only logged** (PR #104 review round 1, #7, recorded). `lastWriteFailed` is read only by Save & leave; every debounced pick write fails as silently. Route: 🟤, low.
- **A revoked video render leaves a hidden `<video>` playing with sound** until the next render's cleanup (round 1, #8, recorded; not a regression: on `main` it showed and played). The empty-folder branch of `loadFolder` never cleans up `currentMedia` either. Route: 🟤.
- **A pair undo still places files by `listIndex`** (PR #104 review round 2, #12, recorded): a removal that leaves no history shifts the list without bumping the generation, so `planLoneUndo` and `planPairUndo` can put a file one slot off. Order only; the cursor still shows it. Fix both with neighbours, as member 5 does for batches. Route: 🟤.
- **A cancelled render can hide a header folder switch's spinner** (round 2, #13, recorded; not a regression). An old JXL render resuming during the listing hides it, and the window looks idle. Widened in round 3 (#7): compare and tournament handlers (`videoEventListenersLeft`/`Right`) survive `_switchToFolderNow`, so a late `loadedmetadata` or `error` from compare mode hides it too, and the old compare elements are never `_releaseVideo`d, so their file stays open until garbage collection. Route: 🟤, low.
- **A failed pair move leaves both sides blank** (noticed while fixing round 2, #3; older than the PR): `moveComparePair` tears both media down before its moves, and its `catch` shows the error without a render, so the screen stays empty until the next action. Route: 🟤.
- **E2E flake: `jxl-rendering.test.js` › "plays an animated .jxl on a canvas whose frames change"** failed once in round 4's first pre-push run (its 3 s poll saw no frame change); the suite was 286 passed, 1 failed. The file then passed 3 runs of 3 alone, and it passed in the two full runs before. Round 4 touches no JXL rendering. Route: 🟤, watch (a 3 s poll on a busy machine).
- **Unit flake: `check-e2e-needed.test.js` › "CLI on a real repo"** timed out once in its 10 s `beforeAll` (a temp git repo's `init` and commits) during round 4's first commit hook; that file then passed 81/81 alone, and the retried commit's run passed. The PR touches neither the script nor its test. Route: 🟤, watch (a 10 s hook on a busy machine). Re-raised in review round 5 for want of this line.
- **E2E flake: `modules.test.js` › "a toggle is saved at once and takes effect through Restart now"** failed once in round 1's pre-push run (`locator.click: Target page, context or browser has been closed`), then passed 3 of 3 alone; the suite was 283 passed, 1 failed. The Restart path is outside this PR. Route: 🟤, watch.
- ~~**`_buildTournamentSide`'s JXL decode await has no ticket check**~~ — fixed in review round 3 (#2), which found small harms after all; not for Extract.
- **Two spellings of one folder get two tournament write chains** (round 3, held back; its tear fixed in round 3's second commit): `writeTournamentState` now goes through main's writer (a unique tmp per write), so overlapping writes each land whole, where the fixed `.tmp` let one tear the file (E2E `two overlapping saved-state writes to one folder both land, whole`, RED: the second write failed). Left: `waitForWriteTo`, Discard and Apply still miss a write under the other spelling, so a resume there can read the state before the last pick lands, which loses that pick, as on `main` before this PR. Write order too (round 4's ruling): main's writer chains by target text, so writes under two spellings don't wait for each other; each lands whole and the last rename wins. Fix: key the chains by the folder's resolved identity, which only main can compute. Route: 🟤, low.
- **The atomic writer's in-place fallback checks the target for a link, then opens it** (PR #104 review round 4, held back, recorded): a link planted between the check and the open would be followed. Before round 3's second commit the tournament state file was only ever renamed over, and a rename replaces a link. It needs the rename forced to fail and the race won, and `.bulk_rated.json` has the same window today. Fix with the writer, for every file it writes. Route: 🟤, low.
- **No feedback while Tournament entry or Start waits on a slow write** (round 3, #1's optional part, recorded): in the same folder the keys refuse silently until the write settles. A short notice after ~300 ms would say why. Route: 🟤, low.

## 8. Review

### Round 1 — `/code-review xhigh` (issuecomment-7047603936, head `bd61992`)

13 items, each checked against the code before fixing; the reviewer's session text had no remark beyond the comment. Each fix has a test that failed first (unit RED in the working tree; the two E2E tests RED in a `git archive` copy of `bd61992` with the new test file).

| # | Verdict | Fix and test |
|---|---|---|
| 1 | fixed | `showMedia` settles a revoked render before its `isLoading` return (with #10). E2E `Cancel on Tournament entry during a JXL decode draws the file under the cursor` (RED: nothing visible). |
| 2 | fixed | `showTournamentPairFast` reuses the current ticket, or takes one, and `_buildTournamentSide` passes it to both handler setups. Source test. |
| 3 | fixed | `Notifier` keeps a non-sticky notification open when its action returns `false`; `_removeFailedFileByPath` returns `false` on each refusal. Unit tests on both, E2E clicking the toast's real button (RED: the toast closed). |
| 4 | fixed | `TournamentManager.waitForWriteTo(folder)` waits only while the write in flight targets that folder; entry captures its folder and returns if another opened meanwhile. Unit tests on both. |
| 5 | fixed | The pair branch's work after the restores is in a `try`/`catch` that shows the error and does not push the entries back. Unit test. |
| 6 | fixed | In compare mode a lone undo's cursor puts the file on its own side and never past the last pair. Two unit tests. |
| 7 | recorded, not fixed | § 7. |
| 8 | recorded, not fixed | § 7. |
| 9 | fixed | The `bulkRated` comment; `CLAUDE.md`'s mock-context list gains `_heldBulkRated`. Also the render-tickets bullet, which named `loadFolder`'s settle. |
| 10 | fixed | With #1; `loadFolder`'s own call removed (source test). The tournament special undo's ticketless `isLoading` runs under a ticket from the first pair's `showCompareMedia`, so `showMedia`'s settle does not see `_renderTicket === null` there. |
| 11 | fixed | `_startWrite(folder, state)` is the one write path for `_drain` and `releaseEngine`; `_persistState` and `_logWriteFailure` are gone. Existing write-chain tests green. |
| 12 | fixed | `LikeOrSkip.neighboursAfter(filesBefore, movedPaths)`: one backward pass, an array by index. Tests moved to the new name, plus one over every index. |
| 13 | fixed | The test calls `tm.releaseEngine()` directly. |

- **Line ceiling:** 11,630 (+17), raised from 11,613 with the user's approval of 2026-11-20, asked with the number.
- **Gates:** unit 3,406 passed, 1 skipped; the G2 E2E file 15/15.

### Round 2 — `/code-review xhigh` (issuecomment-7050225663, head `9bac993`)

13 items. All of round 1's replies were accepted. The reviewer session's text adds nothing beyond the comment. Fixes in one commit; each has a test that failed first (unit RED in the working tree; the E2E in a `git archive` copy of `9bac993`).

| # | Verdict | Fix and test |
|---|---|---|
| 1 | fixed | `_tournamentEntering`, held across entry's waits and Start's `handleStartClick`, counts in `_tournamentPromptOpen()`, so file actions and keys refuse while the cursor is reset with nothing drawn. Three unit tests. |
| 2 | fixed | One write chain per folder (`_writes`: folder → its last write). Writes to different folders don't wait on each other; the quit waits on every chain; `waitForWriteTo` and Discard wait on their own folder's. Three unit tests; an older Discard test now uses one folder throughout. |
| 3 | fixed | A failed second move takes the first file off the list (`dropLabel`: it moved). E2E (RED: the file was still listed). |
| 4 | fixed | `_startWrite` calls the bridge through an async wrapper, so a synchronous throw rejects. Unit test (RED: a `ReferenceError` and a stuck write). |
| 5 | fixed | `_switchToFolderNow` exits tournament mode and releases the engine before its reset. Source-order test. |
| 6 | fixed | The two hand-over comments and `CLAUDE.md`'s Handoff sentence now say there is no task boundary before the render takes its flags. |
| 7 | fixed | `_setModeHighlight(mode)`, shared by the three sites; entry's early return restores Single. Unit test. |
| 8 | fixed | `switchToFolder`'s comment names `releaseEngine`. |
| 9 | fixed | `CLAUDE.md` and `.claude/rules/core.md` state the `false` contract. |
| 10 | fixed | `_renderLost` has no no-ticket branch; its test now pins failing closed; the other test is renamed. |
| 11 | fixed | The member-1 E2E comment. |
| 12 | recorded, not fixed | § 7. |
| 13 | recorded, not fixed | § 7. |

- **Line ceiling:** 11,645 (+15), raised from 11,630 with the user's approval of 2026-11-20, asked with the number.
- **Gates:** unit 3,414 passed, 1 skipped; the G2 E2E file 16/16.

### Round 3 — `/code-review xhigh` (issuecomment-7069149180, head `e2c7141`)

8 items, and round 2's replies accepted (#1 re-raised for its scope as issue 1). The reviewer session's text adds nothing beyond the comment. Fixes in two commits (`e991581`, then the held-back tear); each has a test that failed first, in the working tree.

| # | Verdict | Fix and test |
|---|---|---|
| 1 | fixed | `_tournamentEntering` is a token: `_closeTournamentPrompts` (loadFolder, after its refusals) clears it, and `_endTournamentEntry(token, folder)` ends each wait, going on only while the token is current and the folder unchanged. Start now has the same check after `handleStartClick`. Tests: a folder load clears the flag; the helper's four cases; Start's source. The optional notice is recorded in § 7. |
| 2 | fixed | `showTournamentPairFast` returns on `_renderLost(ticket)` after its cleanup and build awaits; `_buildTournamentSide` after its decode and in its failure. The glue count covers both methods (RED: 0). |
| 3 | fixed | A retry entry carries `placed` (the files an earlier pass brought back, with their original indices), and `planUndoReinsertion` steps back past a listed batch file that came after it. Unit and glue tests (RED: `[b, a, …]`). |
| 4 | fixed | `handleApply` waits for its folder's chain before main deletes the state file. Unit test. |
| 5 | fixed | `tournament.js`'s two comments, `CLAUDE.md`'s Tournament persistence bullet; the BACKLOG entry about `_persistState` is retitled to `_schedulePersist`, which the host calls at five sites (the same drift). |
| 6 | fixed | `_switchToFolderNow`'s comment names the refused path again. |
| 7 | recorded, not fixed | § 7's spinner line widened. |
| 8 | fixed | `releaseEngine` uses `cancelPending`. |
| Held back: two spellings of one folder | fixed (the tear); the rest recorded | A side agent flagged it as new in this PR: before round 2 the renderer never overlapped two writes. A second commit sends `writeTournamentState` through main's `atomicWriter` (unique tmp, `wx`, rename retries). E2E RED→GREEN; the security test now plants its link at the state file, since the tmp name is fresh each write. § 7 keeps the read-before-write residual. |

- **Line ceiling:** 11,665 (+20), raised from 11,645 with the user's approval of 2026-11-21, asked with the number.
- **Gates:** unit 3,419 passed, 1 skipped; the G2 E2E file 16/16.

### Round 4 — delta review of `e2c7141..4389419` (issuecomment-7069850223, head `4389419`)

A subagent reviewed the round-3 range, and the reviewer checked each reply; round 3's replies were accepted, except #3, which was re-raised for its tail case. 2 issues, 3 minor items and 1 held-back item. The reviewer session's text adds nothing beyond the comment. Each fix has a test that failed first, in the working tree.

| # | Verdict | Fix and test |
|---|---|---|
| 1 | fixed | `readTournamentState` falls back to `readRecoveryCopy` on a parse failure, as `.bulk_rated.json`'s read does (E2E, RED: `success: false`). The older gap is closed too: entry treats a failed read as unreadable, with the same notice as an invalid state, not as "no saved tournament" (glue test). `CLAUDE.md`'s "no torn file" sentence is corrected. |
| 2 | fixed | `planUndoReinsertion`'s step-back runs from the end for a file with no neighbour (unit test, RED: `[x, b, a]`). |
| 3 | fixed | `_closeTournamentPrompts` restores the Single highlight when it clears a token; `_endTournamentEntry` changes nothing for a token that isn't current. Glue tests. |
| 4 | fixed | The BACKLOG entry names the fifth site "the tournament undo, pick or special". |
| 5 | fixed | The overlap E2E sends its second write with the drive letter's case swapped. The grant check accepts it, and main's writer orders writes by target text, so the two run at once. |
| Held back: the in-place fallback's link window | recorded, not fixed | § 7. |

- **Line ceiling:** 11,668 (+3), raised from 11,665 with the user's approval of 2026-11-22, asked with the number.
- **Gates:** unit 3,422 passed, 1 skipped; the G2, IPC security, bulk-rated recovery and tournament-mode E2E files passed 60 of 60.

### Round 5 — close-out (issuecomment-7070777876, expanded in issuecomment-7070900249, head `b2a83cb`)

No code issues: every round-4 reply, and every item recorded or pushed back in rounds 1–4, was accepted with its evidence. The reviewer session's text adds nothing beyond the comments; its dropped candidate 4 (a transient failed read now says "starting fresh") is the side agent's point below.

| Item | Verdict | Change |
|---|---|---|
| Re-raised: the commit hook's `check-e2e-needed.test.js` timeout had no carrier | fixed | A § 7 watch line beside the other two flakes. |
| A side agent: a failed read still lets Start overwrite the save; the 2 s note is easy to miss | fixed, by the owner's ruling of 2026-11-22 ("Refuse; corrupt starts fresh") | `readTournamentState` returns `corrupt: true` for a file that doesn't parse and has no whole copy. Entry refuses on any other read error: it shows the error, opens no setup and returns to single mode. A corrupt file, like an invalid one, still starts fresh, with a note that stays until closed. Glue tests (RED: the config opened), an E2E for `corrupt` (RED: absent), and the G1 invalid-state test now expects the sticky note. |

- **Line ceiling:** 11,674 (+6), raised from 11,668 with the user's approval of 2026-11-22, asked with the number.
- **Gates:** unit 3,423 passed, 1 skipped.

## 9. Closeout Artifacts

| Artifact | Done / N/A + reason |
| --- | --- |
| `BACKLOG.md` — improvements extracted | Done: 🟤 [2026-11-22] "From: G2 closeout", twelve entries. They cover § 7's items, minus the struck decode-await line, the note done in Task 5, and the three flakes, plus the `.prettierignore` gap and the user's "You can file this" (the owner-ruled refusal merged unreviewed and without a full E2E run). The three flakes went as a dated note on the watch entry "Two E2E tests flaked under load on a pre-push run". The six G2 entries are resolved, and "Merge the two pair-undo branches…" got a half-done note |
| `TODO.md` — actionable items, § Spawned Tasks | Done: stamp only. G2 went from BACKLOG straight into WEEKLY, and no out-of-tree work spawned |
| `DONE.md` — entry with plan link, summary, key changes | Done, with the history rewrite |
| `WEEKLY.md` — Summary-Table Status and the Daily-Schedule entries | Done: G2 `✅ PR #104` in the table and on all four Daily-Schedule rows; the six boxes checked, the MERGED line, and the prep line answered |
| `docs/README.md` — plan under Archived Plans; spec under Design Specs | Done (plan); the spec was indexed in the PR. Active Plans is empty again |
| `docs/archive/plans/` — plan moved, original deleted | Done: `git mv`, with the one WEEKLY link re-pointed |
| Propagation check (live docs) | Done. `CLAUDE.md` was corrected round by round: render tickets, the hand-over, held labels, the Notifier contract, per-folder chains, the atomic write, the recovery read and the refusal. `docs/ARCHITECTURE.md` only names the writer. The live docs hold no stale `_persistState`, `neighbourAfter` or fixed-`.tmp` claim, and the archived plans and specs keep theirs as history |
| Memory | Done: the session note, and lessons on a regression filed as a record and a self-closing notice |
