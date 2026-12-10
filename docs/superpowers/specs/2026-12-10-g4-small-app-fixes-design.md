# G4: five small app fixes

**Status**: Approved by the user, 2026-12-10 ("approved"). A short design (a small change, one PR). Alt+F4's approach is the user's pick of 2026-12-10 ("go with B"); fixes 1–4 had one sensible way each, stated to the user before this doc; the calls marked _my call_ are listed for the user at approval.
**Branch**: `g4-small-app-fixes`, cut from `main` at `1ddf4a9`.
**Scheduled**: [WEEKLY.md](../../planning/WEEKLY.md) G4 (Wed Dec 16, 2.5 SP), started early on Thu Dec 10.
**Origin**: BACKLOG 🟤 [2026-11-22] "A failed pair move leaves both sides blank"; 🟤 [2026-11-17] "The missing-file skip at the last pair makes a file wait a lap"; 🟤 [2026-12-06] "A notice with a long path scrolls sideways"; 🟤 [2026-12-07] "The real app registers Alt+F4 system-wide"; 🟤 [2026-11-14] "The Modules panel redraws every row on a toggle's reply".

---

## 1. Intent

Cleanup Week #7's renderer-and-main group: five small bugs from the last four closeouts, each with a known cause. None loses data. Each leaves the screen wrong for a moment or for good: blank panes, a file skipped for a whole pass, a scrollbar, a redrawn panel that drops focus. One makes the app take a key from every other program. Success: each symptom is gone, and each one a test can show is shown failing on `main` first.

## 2. Decisions

- **D1 Alt+F4: remove the registration (the user's pick of 2026-12-10, option B).** This departs from WEEKLY's "first check whether the window closes on Alt+F4 through Windows' own handling without the registration; only then remove it". That check cannot run on this machine. Another program holds Alt+F4 here: `RegisterHotKey(MOD_ALT, VK_F4)` fails with error 1409, while an Alt+F9 control registers and no Electron process is running. This was measured on 2026-12-06 (G2 plan § 4) and again on 2026-12-10. So the key never reaches the app's window, and the app's own registration has always failed here. Removing it changes nothing on this machine. The check is replaced by § 3.5's before-and-after press, and the case nobody can test here is recorded as a known gap.
- **D2 The line ceilings.** Both ceilings sit at their counts today: `media-viewer.js` at 9,911, and the combined count at 17,232. Fixes 1, 2 and 4 add lines (§ 5). The count is measured at the end. Any raise is asked for first, with the number, as WEEKLY and the owner's rule since 2026-11-14 require. _My call_: no comment or code is squeezed to fit. The only offset allowed is code these fixes leave dead.

## 3. The five fixes

### 3.1 A failed pair move leaves both sides blank

**Today.** `moveComparePair` (`media-viewer.js`) checks and creates both folders, then tears both panes down, because Windows refuses to move a file the page holds open. Only then does it move the files. A throw after the teardown lands in its `catch`, which shows the error and draws nothing. The screen stays empty until the next action.

**The fix.** Remember whether the panes were torn down. When they were, the `catch` places the cursor and awaits `showMedia()` before the `finally` releases `_fileOpInFlight`. This is the hand-off rule (CLAUDE.md § Async Patterns): the render starts with no gap in which a press could act on a file the user has not seen.
- **The first move failed:** nothing moved, and the pair is drawn again at the same cursor.
- **The second move failed:** the first file is already off the list (PR #104 round 2, #3). The cursor follows the special-move rule, `CompareQueue.cursorAfterSpecialMove(partnerIndex, length, pairIndex)`, so the file that stayed is on screen with a neighbour.
- **An AI order is on:** the pair comes from `mlComparePairIndex`, and the cursor is not read.
- **Fewer than two files are left:** `showCompareMedia`'s own `< 2` branch takes over, as now.
- **A failure before the teardown** (a refused or failed folder create) leaves the panes up, and nothing is redrawn.

**Test first.** An E2E in `tests/e2e/rating-data-tail.test.js`, next to "a pair whose second move fails…", which deletes the second file so its move fails. After the failure, a file is on screen. A second case deletes the first file, so nothing moves. Both fail on `main` with both panes empty.

### 3.2 The missing-file skip at the last pair makes a file wait a lap

**Today.** With no AI order, `showCompareMedia` shows `mediaFiles[cursor]` and `mediaFiles[cursor + 1]`. It wraps to 0 when `cursor >= length - 1`. There are three skip sites: a missing file, and an undecodable JXL on either side. Each removes the file through `removeFileFromList`, which only clamps the cursor, and then retries (`_retryCompareAfterRemoval`), so the retry wraps.

An example: the list is `a b c d e f`, `e|f` is on screen, and `f` is missing. The cursor is 4 and the length becomes 5, so the retry shows `a|b`, and `e` waits a full pass. The same happens to `f` when `e` is the missing one.

**The fix.** Before the retry, when the pair came from the cursor (no AI order), place the cursor by the queue's existing rules. Both rules start from the pair's index, taken before the removals:
- **One file gone:** `cursorAfterSpecialMove(partnerIndex, length, pairIndex)`. The partner stays on screen, with the next file, or at the end of the list with the file before it. This is the rule the backlog entry prescribes.
- **Both files gone:** `cursorAfterPairRemoval(pairIndex, length)`. The next two files slide in, and at the end of the list the cursor wraps, as after a pair rating.

In the middle of the list both rules give today's cursor, so only the end of the list changes. _My call_: one small pure helper in `compare-queue.js` combines the two rules, and the three skip sites call it.

**Test first.** A unit test of the helper in `tests/compare-queue.test.js`, with the `e|f` case and the middle-of-the-list cases unchanged. Also an E2E: a six-file folder in compare mode with the last pair on screen. Delete `f` on disk and render again; `e` is on screen. On `main` this shows `a|b`.

### 3.3 A notice with a long path scrolls sideways

**Today.** `.notification` (`styles.css`) is a flex row with `max-width: 300px` and `overflow-y: auto`. Its text is a `<span>` flex item, which cannot shrink below its longest unbreakable run. `word-wrap: break-word` does not change that minimum. So a long folder path with no break widens the span past 300 px. `overflow-y: auto` also makes the x-axis `auto`, so a horizontal scrollbar appears. One example is the similarity sort's "💾 Cache: <path> (N hashes loaded)".

**The fix.** Replace `word-wrap: break-word` with `overflow-wrap: anywhere` on `.notification`. The value is inherited by the span, and with it the minimum width counts the long run as breakable, so it wraps. Every notice gets the fix. Ordinary words still wrap at spaces. _My call_: the text stays the same, so click-to-copy still copies the full path, and `similarity-module.js` needs no change. The backlog entry listed it only as possibly affected.

**Test first.** An E2E shows a notice with a long unbroken path, waits until it has settled, and expects the notification's `scrollWidth <= clientWidth`. This fails on `main`. Then a check in the running app (the `run-media-viewer` skill): a similarity sort on a folder with a long path, with a screenshot.

### 3.4 The Modules panel redraws every row on a toggle's reply

**Today.** `_toggle` (`core/modules-panel.js`) disables the box, awaits `setModuleEnabled`, and then calls `render()`, which replaces every row. Three things go wrong:
- **A second toggle that is still saving** is redrawn from the first reply's list, which was made before the second save. Its box shows its old state, enabled, until its own reply.
- **Keyboard focus drops** to the page, because the focused checkbox was replaced.
- **A failed second toggle reverts nothing visible:** its revert lands on the detached old box.

**The fix.** Rows carry their module id. When the list has the same modules, in the same order, as the rows on screen, `render()` updates each row in place: the box's `checked` and `disabled`, the name, the description and the status. Otherwise it rebuilds the rows as it does now (the first render, or a module added or removed). A row whose toggle is still saving is left exactly as it is until its own reply. The panel tracks these rows in a set, filled before the await and cleared when the reply arrives. Main's `registry.setEnabled` is synchronous, so the replies arrive in request order.

**Test first.** In `tests/modules-panel.test.js` (its fake document): two rows; toggle both, then answer the first. The second row's box is the same element, still checked as clicked and still disabled. On `main` it is a new element. The bug shows only with two or more modules: the app has one first-party module today, and the E2E fixtures have more.

### 3.5 The real app registers Alt+F4 system-wide

**Today.** Under `WINDOW_MODE.registerAltF4`, `main.js` registers Alt+F4 with `globalShortcut` when the window is not hidden, and `will-quit` calls `globalShortcut.unregisterAll()`. On Windows that is a system-wide hotkey. It was added on 2025-12-26 (archive `2861f1d`) for the report "Alt+F4 doesn't close the application". At that time the renderer blocked nothing on Alt+F4. On this machine the registration fails (D1).

**The fix.** Remove:
- the registration;
- the `globalShortcut` import and `unregisterAll`, if nothing else uses them;
- the `registerAltF4` field of `main/window-mode.js`, with its comment bullet.

Update the tests that pin it: `tests/window-mode.test.js` checks that main registers nothing system-wide. `tests/e2e/window-hidden.test.js` asserts that Alt+F4 is not registered, which stays true. Sweep the comments and docs that name it (`main.js`'s window-mode and close-flow comments, CLAUDE.md § Testing (E2E)'s "no Alt+F4", the G2 hidden-window wording) by grep, and re-read every comment next to the changed code.

**The check.** Press Alt+F4 in the real app, in the same app state, on `main` before the change and on this branch after it. The results must match. Here the result is what the other program does with the key. The owner presses it, or Claude does by synthesized input, which that program intercepts too.

**Known gap, recorded and not checked.** On a machine where no program holds Alt+F4, Windows' own handling closes the window, but that is not measured here. Nor is it known whether two overlays stop it: the recent-folders menu and the bulk-dislike confirm both call `preventDefault` on every keydown (`swallow`). This goes to the plan's Future Improvements, then to BACKLOG at closeout.

## 4. Goals, non-goals, anti-goals

- **Goals.** The five symptoms are gone. Fixes 1–4 are each shown failing on `main` first. Fix 3 is also checked in the running app, and fix 5 by the before-and-after press.
- **Non-goals.**
  - The other renderer bugs held back in review: a revoked video render that plays hidden with sound, an undo whose restore keeps failing, and a pair undo placed by list index. They stay in BACKLOG.
  - Alt+F4 on a machine without the holding program (§ 3.5's gap).
  - Any other notification styling.
- **Anti-goals.**
  - A redraw after a failed move that moves or loses a file, or one that starts after `_fileOpInFlight` is released.
  - A cursor change for a skip in the middle of the list, where today's behaviour is right.
  - A notice that hides or shortens the path.
  - A Modules panel that shows a state main has not saved.

## 5. Constraints

- **Lines.** Fix 1 adds a few lines to `media-viewer.js`. Fix 2 adds a few there and about 15 in `compare-queue.js`. Fix 4 adds about 20 in `core/modules-panel.js`. Fix 5 removes lines from `main.js` and `main/window-mode.js`, neither of which is counted. That is a guess of roughly +10 for `media-viewer.js` and +45 combined; it is measured at the end and asked for under D2.
- **Render rules** (CLAUDE.md § Async Patterns): no guarded method calls another, and the render hand-off has no gap. Every new await or handler in a render checks `_renderLost`; fix 2 adds no await.
- **E2E conventions.** New E2E tests follow the `new-e2e-test` skill and the project's E2E conventions: their own launch, closed in `afterEach` behind a null guard, and generated fixtures only.

## 6. Approaches considered

- **Alt+F4.**
  - **A. Check Windows' own handling with the holding program paused, then remove.** Windows has no built-in way to show which program holds a hotkey, so finding it could cost more than the fix. It would test a setup this machine does not have.
  - **B. Remove it, with a before-and-after press** (picked). Nothing changes on this machine, and the case that cannot be tested here is recorded.
  - **C. Replace it with a listener on the app window only (`before-input-event`).** No overlay could block it, but it adds code for a key that never reaches the window here.
- **Fix 1: move the teardown after the moves.** Dropped: Windows refuses to move a file the page holds open, which is why the teardown comes first.
- **Fix 3: shorten the notice's text.** Dropped: the full path is useful and click-to-copy copies it, and the CSS fix covers every notice.
- **Fix 4: redraw, then restore focus.** Dropped: a row that is still saving would still flash its old state.

## 7. Left to the builder

- **Fix 2's helper:** its name and signature, and whether the skip sites call it directly or `_retryCompareAfterRemoval` does, given the pair.
- **Restored pairs:** whether a pair restored by an undo with no AI order (`_restoredPairFiles`) takes fix 2's rule. It should, since the partner is found by its path.
- **Fix 1's test seam:** the cases of § 3.1 in E2E, or in `tests/media-viewer-utils.test.js` through `extractAsyncMethod`.
- **The Alt+F4 assertion in `tests/e2e/window-hidden.test.js`:** keep it as a guard, or drop it now that no mode registers the key.
