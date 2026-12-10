# G4 Small App Fixes - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Task Reference**: [WEEKLY.md § G4](../../planning/WEEKLY.md#g4-small-app-fixes-batch---renderer-and-main--25-sp) · BACKLOG 🟤 [2026-11-22] "A failed pair move leaves both sides blank", 🟤 [2026-11-17] "The missing-file skip at the last pair makes a file wait a lap", 🟤 [2026-12-06] "A notice with a long path scrolls sideways", 🟤 [2026-12-07] "The real app registers Alt+F4 system-wide", 🟤 [2026-11-14] "The Modules panel redraws every row on a toggle's reply"
**Created**: 2026-12-10
**Status**: ✅ Complete. Merged 2026-12-10 as public PR #9, merge `9a81b8e` (11 commits, head `5b8c499`), after one review round with no findings. Closed out the same day: § 6 went to BACKLOG 🟤 `### [2026-12-10] From: G4 closeout`.
**Last Updated**: 2026-12-10

**Goal:** Five fixes:
- A failed pair move draws the screen again.
- A file skipped at the last pair keeps its partner on screen.
- A notice with a long path wraps instead of scrolling sideways.
- The Modules panel updates its rows in place.
- The app no longer registers Alt+F4 system-wide.

**Architecture:** Each fix stays in its own file:
- `moveComparePair`'s `catch` draws the screen again when the panes were already torn down.
- `compare-queue.js` gains one pure helper, `cursorAfterSkip`, built from its two existing cursor rules, and `_retryCompareAfterRemoval` applies it.
- `.notification` takes `overflow-wrap: anywhere`.
- `ModulesPanel` keeps a row map and a saving set.
- `main.js` and `main/window-mode.js` lose the Alt+F4 registration.

**Tech Stack:** Electron (main + renderer, no bundler), Vitest 4, Playwright E2E, CSS.

**Spec:** [G4 small app fixes design](../../superpowers/specs/2026-12-10-g4-small-app-fixes-design.md), approved by the user 2026-12-10 ("approved"), commit `55e9414`. Read it with this plan; its decisions (§ 2), its causes (§ 3) and its approaches (§ 6) are not repeated here.

## Global Constraints

- **The line ceilings.** Both ceilings are at their counts today: `media-viewer.js` 9,911 and combined 17,232. Task 6 measures them. If either is over, stop and ask the user with the exact numbers before editing a ceiling file. No comment or code is squeezed to fit (spec D2).
- **The render hand-off** (CLAUDE.md § Async Patterns): a branch that draws starts `showMedia()` before the `finally` releases `_fileOpInFlight`. No guarded method calls another. Every new await or element handler inside a render checks `_renderLost(ticket)`; Task 2 adds none.
- **The notice text is unchanged.** Click-to-copy copies the full path.
- **Alt+F4: remove, never replace** (spec D1, the user's pick B). The close flow (`mainWindow.on('close')` → `handleAppCloseRequest`) is untouched.
- **E2E conventions.** Follow the `new-e2e-test` skill. Guard `afterEach` with `if (electronApp)`. Use only generated or committed fixtures, never the user's media. No user file or folder names in committed text: the repo is public.
- **`CLAUDE.md` is audited by G3 this week.** Edit only the three sentences Task 6 names.
- **Code style.** Prettier: tabWidth 4, singleQuote, printWidth 120, LF. Unused names start with `_`.
- **Commits and pushes.** Commit at each task's commit step. Push only when the user says so.

## Review Focus

1. **A move that fails with the file still on disk** (another program holds it open: `EBUSY`). The pair is drawn again with both files, and pressing again retries. Task 1 pins it with a stubbed `rename`, not a deleted file.
2. **A folder create that fails before the teardown.** The panes stay up and nothing is redrawn. Task 1 pins it with the third E2E case.
3. **A skip under an AI order.** The cursor is not touched: `_retryCompareAfterRemoval` gets `null`. Task 2 pins it with a unit row.
4. **An undecodable JXL at the last pair**, the skip site the missing-file case does not reach. Task 2 pins it with the second E2E case.
5. **A notice long enough to pass `max-height: 100px`.** It wraps and may scroll vertically, never sideways. Task 3 pins it with a 240-character path.

---

## 1. Task Overview

**Goal**: as above.
**Context**: the spec's § 1. These are Cleanup Week #7's renderer-and-main fixes from the last four closeouts. None loses data.
**Success Criteria**:
- [ ] Each RED test of Tasks 1–4 fails on this branch before its fix, and its failure line is recorded in § 4.
- [ ] Alt+F4 pressed in the real app gives the same result before and after Task 5.
- [ ] The real app's similarity-sort cache notice wraps a long path (a screenshot).
- [ ] The unit suite, lint, format and the full E2E suite pass.
- [ ] Both line counts are at or under their ceilings, or the raise is approved with its number.

## 2. Analysis

### Calls made in this plan (Claude's, for the user to check)

1. **Fix 1's cursor is set where the second move fails**, right after the first file's removal. The `catch` then only draws. The `catch` cannot tell which move failed; the throw site can.
2. **Fix 2's placement lives in `_retryCompareAfterRemoval`**, given `{ pairIndex, partner }` or `null`. The three skip sites build it through one local closure, so `media-viewer.js` grows by a few lines, not three blocks.
3. **Fix 2 applies whenever no AI order is on**, the restored-pair branch included (the spec left this to the builder). After an undo with no sort, the cursor is the restored pair's left index (`CompareQueue.planPairUndo`), so the same rules hold.
4. **The EBUSY stub follows the existing `stat` stub** (`tests/e2e/rating-data-tail.test.js:169`): main's `fs.promises.rename` is the object the stub patches.
5. **Fix 3's E2E gets its own file**, `tests/e2e/notice-wrap.test.js`, with one launch and no folder. No existing file's subject fits.
6. **Fix 4 keeps a `Map` of row parts** rather than `dataset` ids, so the unit test's fake document needs nothing new. A row's text is rebuilt; its checkbox is kept, and focus stays on it.
7. **The Alt+F4 assertion in `tests/e2e/window-hidden.test.js` stays** as a guard that no launch registers it. Only its comment changes (the spec left this to the builder).
8. **The Alt+F4 presses are the user's.** The run skill's `key` command goes through the page, not the operating system, so it cannot test this.

### Edge cases

| Edge case | Handling |
|---|---|
| The second move fails and fewer than 2 files are left | `showMedia` → `showCompareMedia`'s `< 2` branch (single view or empty state), as today |
| A redraw meets a file that has since gone missing | The missing-file skip, with Task 2's placement |
| Both files of the last pair missing | `cursorAfterPairRemoval`: the wrap, as after a pair rating (unchanged from today) |
| A skip in the middle of the list | Both rules give today's cursor (Task 2's unit rows prove it) |
| A module added or removed between renders | The panel rebuilds as today; main's module set is fixed for the session, so this happens only at the first render |
| A toggle that fails after another succeeded | Its revert lands on the box on screen (kept, not replaced) |

### Risks

| Risk | Impact | Mitigation |
|---|---|---|
| The line ceilings need a raise | Low | Measured in Task 6 and asked with the number (D2) |
| A source-level glue test pins `moveComparePair`'s or `showCompareMedia`'s shape | Med | Run the full unit suite after Tasks 1 and 2; `tests/media-viewer-utils.test.js:3568-3621` searches for the first `this.removeFileFromList(leftFile.path`, which Task 1 must not precede with a new call |
| The rename stub also catches an atomic write | Low | The stub matches the fixture's own file name only |

## 3. Implementation Plan

### Files Affected

| File | Action | Purpose |
|---|---|---|
| `media-viewer.js` | Modify | `moveComparePair` (Task 1); `showCompareMedia`'s three skip sites and `_retryCompareAfterRemoval` (Task 2) |
| `compare-queue.js` | Modify | `cursorAfterSkip` (Task 2) |
| `styles.css` | Modify | `.notification`'s `overflow-wrap` (Task 3) |
| `core/modules-panel.js` | Modify | rows kept and updated in place (Task 4) |
| `main.js`, `main/window-mode.js` | Modify | the Alt+F4 registration goes (Task 5) |
| `tests/e2e/rating-data-tail.test.js` | Modify | Task 1's three cases and Task 2's two |
| `tests/compare-queue.test.js` | Modify | `cursorAfterSkip` rows |
| `tests/media-viewer-utils.test.js` | Modify | `_retryCompareAfterRemoval`'s placement rows |
| `tests/e2e/notice-wrap.test.js` | Create | Task 3 |
| `tests/modules-panel.test.js` | Modify | Task 4 |
| `tests/window-mode.test.js`, `tests/e2e/window-hidden.test.js` | Modify | Task 5 |
| `CLAUDE.md` | Modify | § Index Management (one clause), § Async Patterns file-op guard (one clause), § Testing (E2E) Helpers ("no Alt+F4" goes) |
| `docs/ARCHITECTURE.md` | Modify | the "Global Shortcuts" row of the main-process table (line 50) goes |

**Live-surface preflight.** Found by `grep -rn "Alt+F4\|globalShortcut\|registerAltF4"` over the repo:
- `main.js` lines 1, 38, 252, 476–485 and 1557.
- `main/window-mode.js` lines 17 and 31.
- The two test files.
- `CLAUDE.md:120` and `docs/ARCHITECTURE.md:50`.

Left as they are, since each is still true:
- `docs/MANUAL_TESTING.md:122`, "Alt+F4 closes application", a manual check.
- The comment at `media-viewer.js:5620`, "(X / Alt+F4 / quit)": the close event still fires.

Frozen documents (specs, DONE, the archive) are not edited. Nothing in `CLAUDE.md`, `.claude/rules/*.md` or `PROJECT.md` states how notices wrap or how the panel redraws.

### Model and Effort

| | Choice | Why |
|---|---|---|
| SP | 2.5 → ~3 | five RED E2E cases and the two Alt+F4 presses add a little to the five XS fixes |
| Execution | Opus 5.5 · `medium` in this session | WEEKLY's first guess was Sonnet · `medium`; switching costs a new session's context for a ~3 SP batch, and the cache is warm |
| Final review | `/code-review` at `high` in a separate session, asked first with the diff's size | WEEKLY G4: standard review; no safety gate is touched |

### Task 1: A failed pair move draws the screen again

**Files:** Modify `media-viewer.js` (`moveComparePair`, about lines 6706–6963); Test `tests/e2e/rating-data-tail.test.js` (the describe that holds `openCompare`, about line 381).

**Interfaces:**
- Consumes: `CompareQueue.cursorAfterSpecialMove(partnerIndex, length, cursor)` (existing).
- Produces: nothing other tasks use.

- [ ] **Step 1: Write the RED cases** next to "a pair whose second move fails…", with a file-local helper `refuseRenameOnce(name)`. It patches `process.getBuiltinModule('fs').promises.rename` in main through `electronApp.evaluate`, like the `stat` stub at line 169. The first call whose source path ends with `name` throws `Object.assign(new Error('EBUSY: resource busy or locked (E2E stub)'), { code: 'EBUSY' })` and bumps `global.__mvRenameRefused`; every other call goes through. Each case opens `['red-1x1.png', 'green-1x1.png', 'blue-1x1.png', 'normal-320x240.png']` with `openCompare` and reads `pair` as the existing case does. `onScreen()` evaluates to `{ names: [mv.compareLeftFile?.name ?? null, mv.compareRightFile?.name ?? null], drawn: Boolean(mv.leftMedia?.isConnected && mv.rightMedia?.isConnected) }`.
  - `test('a pair whose first move fails is drawn again')`: `refuseRenameOnce(pair[0])`, then `moveComparePair('left', 'like', 'dislike')`, then `waitForIdle`. Expect:
    - `global.__mvRenameRefused` is 1;
    - `onScreen()` is `{ names: pair, drawn: true }`;
    - `mediaIn(source.likeDir)` and `mediaIn(source.dislikeDir)` are `[]`;
    - `moveHistory.length` is 0;
    - a `.notification` with the text `Failed to move files` is visible.
  - `test('a pair whose second move fails keeps the other file on screen')`: `refuseRenameOnce(pair[1])`, the same call. Expect:
    - `mediaIn(source.likeDir)` is `[pair[0]]`;
    - `onScreen().drawn` is `true`, and `onScreen().names[0]` is `pair[1]`, kept by the special-move rule: the list is now `pair[1]` followed by the other two files, so cursor 0.
  - `test('a pair move whose folder cannot be created keeps the pair up')` (Review Focus 2): before the move, `rm(source.dislikeDir, { recursive: true })` and write a plain file at that path, so `createFolder` fails. Expect:
    - `onScreen()` is `{ names: pair, drawn: true }`;
    - `mediaIn(source.dir)` still holds both files.

    This case may pass on `main`; it guards against a redraw where none is needed.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/rating-data-tail.test.js -g "move"`. The first two cases must FAIL on `drawn` (`false`: both panes torn down). Record the failure lines in § 4.
- [ ] **Step 3: Implement** in `moveComparePair`:
  - `let tornDown = false;` before the inner `try`, set to `true` just before the cleanup `Promise.all`.
  - Where the second move fails, read `const pairIndex = this.currentIndex` before `removeFileFromList(primaryFile.path, { dropLabel: true })`. After it, set `this.currentIndex = CompareQueue.cursorAfterSpecialMove(this.mediaFiles.findIndex((f) => f.path === secondaryFile.path), this.mediaFiles.length, pairIndex)`. Then throw as now.
  - In the `catch`, after `showError`: `if (tornDown) await this.showMedia();`.

  Add no new `this.removeFileFromList(` call before the success path's `this.removeFileFromList(leftFile.path` (the source-order tests).
- [ ] **Step 4: Run** the same three cases (PASS), then `npx vitest run` (PASS; the source-order and glue tests included).
- [ ] **Step 5: Commit** `fix(compare): a failed pair move draws the screen again`.

### Task 2: A skip at the last pair keeps its partner on screen

**Files:** Modify `compare-queue.js`, `media-viewer.js` (`_retryCompareAfterRemoval` about line 3782; `showCompareMedia`'s skip sites about lines 3970–3988, 4011–4028 and 4069–4086); Test `tests/compare-queue.test.js`, `tests/media-viewer-utils.test.js`, `tests/e2e/rating-data-tail.test.js`.

**Interfaces:**
- Produces: `export function cursorAfterSkip(pairIndex: number, partnerIndex: number, length: number): number` in `compare-queue.js`. `partnerIndex` is the remaining file's index after the removals, or `-1` when both files are gone. With `partnerIndex >= 0` it returns `cursorAfterSpecialMove(partnerIndex, length, pairIndex)`; otherwise `cursorAfterPairRemoval(pairIndex, length)`. Its JSDoc says this.
- Produces: `_retryCompareAfterRemoval(retryCount, skip = null)`. `skip` is `{ pairIndex: number, partner: object | null } | null`. After the `< 2` branch and before the cap check, when `skip` is set: `this.currentIndex = CompareQueue.cursorAfterSkip(skip.pairIndex, skip.partner ? this.mediaFiles.findIndex((f) => f.path === skip.partner.path) : -1, this.mediaFiles.length)`.

- [ ] **Step 1: Write the unit rows.** In `tests/compare-queue.test.js`, `describe('cursorAfterSkip')` with `it.each` rows `[name, pairIndex, partnerIndex, length, expected]`, each with its list in a comment, as the file does:
  - `a b c d [e f]`, f missing → `a b c d e`: `(4, 4, 5) → 3` (d|e);
  - e missing → `a b c d f`: `(4, 4, 5) → 3` (d|f);
  - `a b [c d] e f`, d missing: `(2, 2, 5) → 2`;
  - c missing: `(2, 2, 5) → 2` (today's cursor, unchanged);
  - both of `[e f]` missing: `(4, -1, 4) → 0` (the wrap);
  - both of `[c d]` missing: `(2, -1, 4) → 2`;
  - `a b c [d e]` (odd list's last pair), e missing: `(3, 3, 4) → 2`.

  In `tests/media-viewer-utils.test.js`, `describe('_retryCompareAfterRemoval places the cursor (G4)')` through `extractAsyncMethod`, with a ctx holding `mediaFiles` (five `{ path, name }` objects), `currentIndex: 4` and `showCompareMedia: vi.fn()`:
  - `_retryCompareAfterRemoval(0, { pairIndex: 4, partner: mediaFiles[4] })` → `currentIndex` 3, and `showCompareMedia` is called with 1;
  - `_retryCompareAfterRemoval(0, null)` (Review Focus 3) → `currentIndex` stays 4, and `showCompareMedia` is still called with 1.
- [ ] **Step 2: Write the RED E2E cases** in `tests/e2e/rating-data-tail.test.js`, next to Task 1's:
  - `test('a missing file at the last pair keeps its partner on screen')`: `openCompare([], s => add a.png … f.png)`. Evaluate `mv.currentIndex = 4; await mv.showMedia()`, then `waitForIdle`. `rm(join(source.dir, 'f.png'))`, `await mv.showMedia()`, `waitForIdle`. Expect `[compareLeftFile.name, compareRightFile.name]` to equal `['d.png', 'e.png']`.
  - `test('an undecodable JXL at the last pair keeps its partner on screen')` (Review Focus 4): files a.png … e.png and `f.jxl` written as `'not a jxl'` (in the `prepare` callback). Cursor 4, `showMedia`, `waitForIdle`. Expect `['d.png', 'e.png']`.
- [ ] **Step 3: Run** `npx vitest run tests/compare-queue.test.js tests/media-viewer-utils.test.js -t "cursorAfterSkip|places the cursor"`: FAIL (`cursorAfterSkip` is not a function; `currentIndex` stays 4). Then `npx playwright test tests/e2e/rating-data-tail.test.js -g "last pair"`: both FAIL with `['a.png', 'b.png']`. Record the failure lines in § 4.
- [ ] **Step 4: Implement** `cursorAfterSkip` and the new `_retryCompareAfterRemoval` signature. In `showCompareMedia`, right after the pair is chosen:
  - `const skipFrom = this.isSortedByPrediction && this.predictionScores.size >= 2 ? null : this.currentIndex;`
  - `const skipWith = (partner) => (skipFrom === null ? null : { pairIndex: skipFrom, partner });`

  The three sites pass it:
  - the missing-file site passes `skipWith(removedCount === 2 ? null : leftExists ? leftFile : rightFile)`;
  - the left JXL site passes `skipWith(rightFile)`;
  - the right JXL site passes `skipWith(leftFile)`.

  Update the comment above `_retryCompareAfterRemoval` to say what `skip` does.
- [ ] **Step 5: Run** the unit rows and the two E2E cases (PASS), then `npx vitest run` (PASS).
- [ ] **Step 6: Commit** `fix(compare): a skip at the last pair keeps its partner on screen`.

### Task 3: A long notice wraps

**Files:** Modify `styles.css` (`.notification`, about line 1579); Create `tests/e2e/notice-wrap.test.js`.

- [ ] **Step 1: Write the RED case** with the `new-e2e-test` skill: `test('a notice with a long unbroken path wraps instead of scrolling sideways')`.
  - Launch with no folder and evaluate `window.mediaViewer.showNotification('💾 Cache: C:\\' + 'x'.repeat(240) + '\\.hash_cache.json (3 hashes loaded)', 'info')` (Review Focus 5).
  - Wait until the notice's animations have finished (`el.getAnimations().every((a) => a.playState === 'finished')`).
  - Evaluate `{ scroll: el.scrollWidth, client: el.clientWidth, width: el.getBoundingClientRect().width }` on the last `.notification`. Expect `scroll <= client` and `width <= 300`.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/notice-wrap.test.js`: FAIL (`scroll` > `client`). Record it in § 4.
- [ ] **Step 3: Replace** `word-wrap: break-word;` with `overflow-wrap: anywhere;` in `.notification`.
- [ ] **Step 4: Run** the same: PASS.
- [ ] **Step 5: Check in the real app** (the `run-media-viewer` skill, on a throwaway profile). Make a temp folder whose path holds a 150-character name with no spaces, holding a few generated images. Open it, run a similarity sort, and screenshot the "💾 Cache: …" notice. Expect: wrapped, no horizontal scrollbar. Record the screenshot's path in § 4. Do not commit it.
- [ ] **Step 6: Commit** `fix(notices): a long unbroken path wraps`.

### Task 4: The Modules panel updates rows in place

**Files:** Modify `core/modules-panel.js`; Test `tests/modules-panel.test.js`.

**Interfaces:**
- Internal to `ModulesPanel`: `this._rows: Map<string, { label, box, text }>` (the rows on screen, by module id, in order) and `this._saving: Set<string>` (ids whose toggle awaits main).

- [ ] **Step 1: Write the RED case** in `describe('ModulesPanel')`, with a helper `boxes = () => listEl.children.map((label) => label.children[0])`. `it('a reply leaves a row that is still saving as it is, and keeps every row's box')`:
  - `setModuleEnabled` returns a promise per call: `a`'s is resolved by the test, `b`'s never settles.
  - Render `listOf([row('a'), row('b')])` and take `[boxA, boxB] = boxes()`.
  - Uncheck and `fire('change')` on both, then resolve `a`'s with `listOf([row('a', { enabledNext: false }), row('b')], true)`, made before `b`'s save. `vi.waitFor(() => expect(bar.hidden).toBe(false))`.
  - Expect `boxes()[0]` to be `boxA` and `boxes()[1]` to be `boxB` (`toBe`, identity). Expect `boxB` to match `{ checked: false, disabled: true }`, `boxA` to match `{ checked: false, disabled: false }`, and `listEl.text` to contain `On — restart to apply`.

  Add a control, `it('rebuilds the rows when the modules differ')`: render `[a]`, switch `getList` to `[a, b]`, render. There are 2 rows, and `b`'s box is a new element.
- [ ] **Step 2: Run** `npx vitest run tests/modules-panel.test.js`: the RED case FAILS (`boxes()[0]` is a new element). Record it in § 4.
- [ ] **Step 3: Implement.**
  - `render()`: when the model is empty, clear `_rows` as well. When the model's ids equal `[..._rows.keys()]` in order, update each row not in `_saving` in place: `box.checked`, `box.disabled` and `text.replaceChildren(...)` with the name, description and status spans. Otherwise rebuild as today and fill `_rows`.
  - `_row(r)` returns the label and records its parts.
  - `_toggle` adds `id` to `_saving` before the await and deletes it before the revert or the `render()`.
- [ ] **Step 4: Run** the same file: PASS, every existing row included.
- [ ] **Step 5: Commit** `fix(modules): a toggle's reply updates rows in place`.

### Task 5: Alt+F4 is no longer registered system-wide

**Files:** Modify `main.js`, `main/window-mode.js`, `tests/window-mode.test.js`, `tests/e2e/window-hidden.test.js`.

- [ ] **Step 1: The "before" press (the user's).** With `main.js` still unchanged, ask the user:
  > In a terminal at the repo: `npm start`. When the window is up (no folder needed), click it once, press Alt+F4, and tell me what happened: the window closed, nothing happened, or something else.

  Record the answer in § 4.
- [ ] **Step 2: Change the tests first.**
  - In `tests/window-mode.test.js`, drop `registerAltF4` from `VISIBLE` and from the `"1"` row, and drop "and leaves Alt+F4 alone" from that row's title.
  - Replace `it('registers Alt+F4 only when the mode says so, …')` with `it('registers nothing system-wide')`, expecting `main` not to match `/globalShortcut/`.
  - In the header comment and the comment above the `describe` (line 45), drop the Alt+F4 clauses.

  Run `npx vitest run tests/window-mode.test.js`: FAIL (`registerAltF4` is present; `main.js` names `globalShortcut`).
- [ ] **Step 3: Remove.**
  - `main.js`: the `globalShortcut` import on line 1, the block at 476–485, and `globalShortcut.unregisterAll();` on line 1557. In the comment at line 38, "and leaves Alt+F4 alone" goes. In the comment at 251–253, the close paths become the window "X", `app.quit()` and Alt+F4 (Windows' own close).
  - `main/window-mode.js`: the `registerAltF4` field, and the "no Alt+F4" bullet with the count "five things" → "four things".
  - `tests/e2e/window-hidden.test.js`: the comment at lines 87–90 now says main registers no system-wide key at all, and the assertion stays as a guard.
- [ ] **Step 4: Run** `npx vitest run tests/window-mode.test.js` (PASS) and `npx playwright test tests/e2e/window-hidden.test.js` (PASS).
- [ ] **Step 5: The "after" press (the user's).** The same request as Step 1, on this commit. The answer must match Step 1's. Record both in § 4. If they differ, stop and report.
- [ ] **Step 6: Commit** `fix(main): no system-wide Alt+F4`.

### Task 6: Docs, counts and verification

- [ ] **Step 1: Docs.**
  - `CLAUDE.md` § Index Management, after "A compare special move keeps the place: …": add "so does a skipped missing or undecodable file (`CompareQueue.cursorAfterSkip`)".
  - `CLAUDE.md` § Async Patterns, file-op guard bullet, after "so a refused or declined move leaves the media on screen": add ", and a move that fails after the teardown draws the screen again".
  - `CLAUDE.md:120`: "no frame rate limit, no Alt+F4, the error box recorded" → "no frame rate limit, the error box recorded".
  - `docs/ARCHITECTURE.md:50`: delete the "Global Shortcuts" row.
- [ ] **Step 2: Sweep.** `grep -rn "registerAltF4\|globalShortcut" --include=*.js --include=*.md . | grep -v node_modules | grep -v "docs/archive\|docs/superpowers\|docs/planning/DONE\|\.superpowers"` must print nothing. Re-read every comment next to the code Tasks 1–5 changed (CLAUDE.md § Best Practices).
- [ ] **Step 3: The counts.** Run `printf 'refs/heads/g4-small-app-fixes %s refs/heads/g4-small-app-fixes %040d\n' "$(git rev-parse HEAD)" 0 | node scripts/check-line-ratchet.js`. If either count is over, stop and ask the user with both numbers and the per-file growth. On approval, raise the ceiling file or files with a dated comment ("Raised … by G4, with the owner's approval of <date> (asked with the number): …"), and run the command again (exit 0).
- [ ] **Step 4: Verify.**
  - `npx vitest run`: all pass. Baseline: 3,950 passed / 1 skipped.
  - `npm run lint`: no new problems.
  - `npm run format:check`: clean.
  - `node scripts/check-docs-index.js`: clean.
  - `npx playwright test`: the full E2E suite, all pass.

  Record the counts in § 7.
- [ ] **Step 5: Commit** `docs(g4): what the fixes changed`. Then update § 4 and § 7, and ask the user before the push and before the review (its level, with the diff's size).

## 4. Implementation Log

### 2026-12-10 — PHASE: Planning

- Brainstorm: the user asked for a recommendation on Alt+F4 and picked B (remove, with a before-and-after press).
- Design approved ("approved") and committed as `55e9414` on `g4-small-app-fixes`.
- Recon for this plan:
  - Main's `move-file` ends in `fs.rename` (`main.js:577-630`), so an E2E can refuse it with `EBUSY` and leave the file in place.
  - `cleanupCompareMedia` nulls `leftMedia`/`rightMedia`, which makes `isConnected` a direct "drawn" check.
  - `registry.setEnabled` is synchronous, so toggle replies arrive in order.
  - The run skill's `key` command is a page key press, not OS input.

### 2026-12-10 — PHASE: Implementation (native, Opus 5.5 · medium)

- **Task 1, a failed pair move.** RED before the fix (`npx playwright test tests/e2e/rating-data-tail.test.js -g "move"`: 2 failed, 7 passed):
  - "a pair whose first move fails is drawn again": `rating-data-tail.test.js:480`, `toEqual` diff `- "drawn": true` / `+ "drawn": false`.
  - "a pair whose second move fails keeps the other file on screen": `:497`, `expect(screen.drawn).toBe(true)`, received `false`.
  - "a pair move whose folder cannot be created keeps the pair up" passed on the unfixed code, as planned.
  - Deviation: a plain file at the dislike path does not fail the create, since main's `check-folder-exists` is `fs.access`, so it reads as an existing folder. The case instead removes the folder and has main's `mkdir` refuse it once (`EPERM`). The stub helper became `refuseInMainOnce(app, op, name, code)`, for both `rename` and `mkdir`.
  - GREEN after the fix: 9 passed. Unit suite: 3,950 passed, 1 skipped.
- **Task 2, a skip at the last pair.** RED before the fix:
  - `npx vitest run tests/compare-queue.test.js tests/media-viewer-utils.test.js -t "cursorAfterSkip|places the cursor"`: 8 failed, 1 passed. The seven `cursorAfterSkip` rows fail with `TypeError: __vite_ssr_import_1__.cursorAfterSkip is not a function`. "keeps the partner on screen: d|e, not the wrap" fails with `expected 4 to be 3`. The no-skip row (Review Focus 3) passes, as it pins today's behaviour.
  - `npx playwright test tests/e2e/rating-data-tail.test.js -g "last pair"`: 2 failed, each at its `toEqual(['d.png', 'e.png'])` (`:540`, `:546`) with `["a.png", "b.png"]` received.
  - GREEN after the fix: the unit rows 9 passed, and the E2E cases 2 passed. Unit suite: 3,959 passed, 1 skipped. `rating-data-tail` and `compare-mode` E2E: 42 passed.
- **Task 3, a long notice.** RED before the fix (`npx playwright test tests/e2e/notice-wrap.test.js`): `:32`, `expect(box.scroll).toBeLessThanOrEqual(box.client)`, expected `<= 297`, received `1616`. GREEN after `overflow-wrap: anywhere`.
  - **The real-app check found a second fault.** A temp folder with a 150-character name was sorted by similarity on a throwaway profile. The cache notice wrapped (`scrollWidth` 282 = `clientWidth` 282, width 300), but its first line, "💾 Cache:", sat above the box. Measured at `scrollTop` 0, the text started 26 px above the notice's top. A control notice of 40 spaced words showed the same 26 px, so every notice taller than 100 px already had this. `align-items: center` centres an overflowing flex item, and its top overflow is out of the scroll's reach.
  - Fix: `align-items: safe center`, which aligns to the top only when the item overflows. A second E2E case, "a notice taller than its box shows its first line at the top of its scroll", was RED first (`:56`, expected `>= 624.6`, received `599.1`), then GREEN; both cases pass.
  - The real app again: the text's top is 13 px inside the box (the padding), and "💾 Cache:" shows. Both screenshots are kept out of the repo, since they show a local user path: `%APPDATA%\media_viewer\research\2026-12-10-g4-notice-wrap\` (`before-align-fix.png`, `after.png`).
- **Task 4, the Modules panel.** RED before the fix (`npx vitest run tests/modules-panel.test.js`: 1 failed, 20 passed): "a reply leaves a row that is still saving as it is, and keeps every row's box" fails at `:247`, `expect(boxes()[0]).toBe(boxA)` (`Object.is` equality: a new element). The control, "rebuilds the rows when the modules differ", passed.
  - GREEN after the fix: 21 passed. `tests/e2e/modules.test.js`: 9 passed.
- **Task 5, Alt+F4.**
  - The user's "before" press, `npm start` on `2bd3281` with `main.js` unchanged: "the window closed".
  - The tests changed first. `npx vitest run tests/window-mode.test.js`: 9 failed, 5 passed. The eight `readWindowMode` rows got `registerAltF4` back, and "registers nothing system-wide" failed, since `main.js` still named `globalShortcut`.
  - The registration, its import and `unregisterAll` were removed, with the comments that named them. Then `tests/window-mode.test.js` passed (14), and `tests/e2e/window-hidden.test.js` passed (1).
  - The user's "after" press, on the changed working tree: "the window closed". It matches.
- **Task 6, docs, counts and verification.**
  - Docs: `CLAUDE.md` § Index Management (a skipped file's partner, `CompareQueue.cursorAfterSkip`), § Async Patterns (a pair move that fails after the teardown draws the screen again; "a pair move", since only that one does), § Testing (E2E) ("no Alt+F4" goes). In `docs/ARCHITECTURE.md`, the "Global Shortcuts" row goes.
  - The sweep still prints, each by design or a dated record: this plan, BACKLOG's done Alt+F4 close entry and the entry G4 closes, the two guard assertions (`tests/window-mode.test.js`, `tests/e2e/window-hidden.test.js`), and an untracked, git-ignored local scan folder. A wider "Alt+F4" sweep over live files finds only still-true lines (`docs/MANUAL_TESTING.md:122`, the comment at `media-viewer.js:5632`) and dated records (TODO's done G2 entry, the G2 plan's README row).
  - Lint: Task 1's stub helper added three `no-shadow` warnings (its inner argument), fixed in `1efed4d`. The two warnings left predate G4.
  - **The counts were over both ceilings**: `media-viewer.js` 9,935 against 9,911 (+24), and the combined 17,295 against 17,232 (+63: `media-viewer.js` +24, `core/modules-panel.js` +25, `compare-queue.js` +14). The user approved both raises when asked with these numbers (2026-12-10, "Raise both"). Raised in `fbb07ed`; the ratchet then says "at the ceiling" for both, exit 0.
  - The first push (on `98ffdb6`) was refused by the pre-push E2E: 313 passed, 1 failed, 8 skipped, one worker at 0.9 GiB free. The failure was "F12 opens DevTools" (`app-protocol.test.js:196`), BACKLOG 🟤 "`app-protocol.test.js` 'F12 opens DevTools' fails about once in 30 runs", with the same signature: DevTools opened, crashpad logged `not connected`, and the next `electronApp.evaluate` met a closed target. Its session log shows a normal start and no error. G4 does not touch that path: E2E launches never registered Alt+F4, even before G4. The full suite had passed on these commits an hour earlier. To add to that BACKLOG entry at closeout: a third failure, 2026-12-10, on G4's push. The push was retried as it was.
  - A slip: a stray `git stash` in a shell command stashed the staged `CLAUDE.md` and `ARCHITECTURE.md` edits. They were restored at once from that stash (`git stash pop --index`). Nothing was lost, and the two older stashes are untouched.

### 2026-12-10 — PHASE: Review and merge

- Pushed as public PR #9 on `5b8c499`. The pre-push E2E's first attempt met the F12 flake (§ Task 6 above); the retry passed, 314 passed and 8 skipped.
- Review round 1 (`/code-review high`, a separate session, issuecomment-7587330481): no issues, five held-back notes. Each was checked first-hand at its lines. The two overlays that cancel every key were already in § 6; the other four are not bugs.
- The forked run returned `[]`, but its transcript held three candidates, each labelled `nit`, which the skill leaves out at `high` unless `--include-nits` is passed. All three were refuted first-hand: under an AI order the pair after a failed second move follows `mlComparePairIndex` (spec § 3.1's choice, as the special move's); the catch's render has no path that rejects, and the rejection listener only logs; the Modules panel's rebuild cannot run while a row is saving, since main reads its modules once per launch. Responses: issuecomment-7587624117.
- The user's rulings (2026-12-10): the neighbour bug goes to BACKLOG, not into G4; the AI-order pair choice stays, with no entry; reviews below `max` take `--include-nits` from now on. Merged with `--merge` as `9a81b8e`; both branches deleted.

## 5. Key Discoveries

- **The Alt+F4 registration probably never worked on this machine.** It came from a 2025-12-26 fix (archive `2861f1d`) for "Alt+F4 doesn't close the application". At that time the renderer blocked nothing on Alt+F4, and another program has held the key since at least 2026-12-06 (error 1409, measured again on 2026-12-10).

## 6. Future Improvements

- **Alt+F4 with no program holding the key is unmeasured** (🟤, XS; spec § 3.5's known gap). On a machine where nothing holds Alt+F4, Windows' own handling closes the window, but that is not measured here. Nor is it known whether the two overlays that cancel every keydown stop it: the recent-folders menu and the bulk-dislike confirm (`swallow`, `preventDefault` on each key). Candidate: measure on such a machine, and if an overlay blocks it, let Alt+F4 through `swallow`. Affected: `media-viewer.js` (the two `swallow` helpers). → BACKLOG 🟤 `### [2026-12-10] From: G4 closeout`, "Alt+F4 with no program holding the key is unmeasured".
- **A failed special move, and a failed single-mode move of a video, may leave the screen blank** (🟤, S; found in Task 6, from reading the code only, not reproduced). Task 1's bug has two neighbours.
  - `moveToSpecialFolder` in compare mode tears down both panes before its move, and its `catch` only shows the error. That is Task 1's blank pair, for Q/E.
  - `moveCurrentFile` and `moveToSpecialFolder` in single mode run `forceVideoCleanup` on a video, which removes it from the page, and neither `catch` draws again.

  Candidate: the same `tornDown` redraw in both methods, with E2E cases through `refuseInMainOnce` (`tests/e2e/rating-data-tail.test.js`). It adds lines to `media-viewer.js`, so its ceiling would be asked about again. Affected: `media-viewer.js` (`moveCurrentFile`, `moveToSpecialFolder`). Offered to the user with G4's results; the user sent it to BACKLOG (2026-12-10). → BACKLOG 🟤 `### [2026-12-10] From: G4 closeout`, "A failed special move in compare mode leaves both sides blank". Its single-mode video half was already filed as 🟤 [2026-10-06] "A failed single-mode video move leaves a blank view", and the new entry is tagged as its possible duplicate.

## 7. Testing

### Test Plan

Tasks 1–4 each start with rows that fail on this branch before the fix. Task 5 changes its pinning tests first, and its real check is the user's before-and-after press. Task 6 runs every suite.

### Test Results

On `1efed4d`–`fbb07ed`, 2026-12-10:

| Check | Result |
|---|---|
| `npx vitest run` | 92 files, 3,961 passed, 1 skipped (baseline 3,950 + 11 new rows) |
| `npm run lint` | 0 errors; 2 warnings, both from before G4 |
| `npm run format:check` | clean |
| `node scripts/check-docs-index.js` | clean |
| `npx playwright test` (full suite) | 322 tests on 2 workers: 314 passed, 8 skipped, 0 failed (8.5 min). The two "kept this failed test's profile" lines are `profile-isolation.test.js` planting an error box on purpose; both of those tests pass |
| Line ratchet (`check-line-ratchet.js`, merged into `origin/main`) | both "at the ceiling" after the approved raise, exit 0 |
| Alt+F4, the user's presses | before: the window closed; after: the window closed |
| The real app, the cache notice | wraps, no sideways scroll, first line shown (screenshots in `%APPDATA%\media_viewer\research\2026-12-10-g4-notice-wrap\`) |
