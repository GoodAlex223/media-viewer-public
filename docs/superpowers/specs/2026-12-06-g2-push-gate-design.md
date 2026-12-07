# G2: E2E windows off the user's screen, and a line ceiling that counts `core/`

**Status**: Approved by the user, 2026-12-06 ("looks right"). Agreed in chat section by section. A builder check raised two questions and one constraint, each checked against the code and settled as my call (§ 8, calls 2, 7 and 8) before approval.
**Branch**: `g2-push-gate`, to be cut from `main` at `bcc7bc9`.
**Scheduled**: [WEEKLY.md](../../planning/WEEKLY.md) G2 (Mon Dec 7, 5 SP), "Before P1b's first push".
**Origin**: TODO 🟠 "Run the E2E suite without windows popping up on the user's screen" (← BACKLOG 🔵 [2026-11-11], re-reported as 🔵 [2026-11-18]); BACKLOG 🟤 [2026-10-30] "Extend the line ceiling to 'the renderer plus `core/*.js`' once v2 P1a creates `core/`".

---

## 1. Intent

Two independent changes to what a `git push` runs, batched because both touch the pre-push path.

**The windows.** The user works on several projects across one or two screens. The pre-push hook runs the full E2E suite (295 tests in 33 files) whenever a push changes a path the app loads, and each test launches its own Electron app through `launchApp()`. So a push opens and closes a window up to 295 times. Each one appears over whatever the user is doing, and there is no way to hide them or keep them from appearing. In the user's words, from this session: *"it just interrupts me with no ability to hide or do not show at all it on time of tests because app opened and closed every test."* Success: while the suite runs, nothing of the app appears on either screen, and the user keeps working. The user also set the other side of the balance: *"I don't want to interfere with the tests, but I also don't want to be interrupted."* So the tests must stay as honest as they are today.

**The ceiling.** GOALS G-7 sets the target "the renderer plus `core/*.js` below 11,945 lines", but the pre-push ratchet counts only `media-viewer.js`. Code moved from the renderer into `core/` therefore lowers the checked count without shrinking anything. The fix is to count `core/` too.

The week's original reason for the order ("merge before P1b's first push") no longer applies: P1b's two PRs pushed and merged first, by the user's rulings of 2026-12-04 and 2026-12-05. Both changes still stand on their own.

## 2. Decisions (the user's, 2026-12-06)

- **D1 Not shown at all.** The test window is created hidden. Showing it without focus (`showInactive()`) and placing it off-screen were options in the TODO entry; both still put something on a screen (an off-screen window can land on the second monitor), so they are dropped.
- **D2 The balance.** Tests run hidden by default. A test that is shown to need a real visible window opens visible on its own: a few windows per run instead of 295.
- **D3 The fallback is today's visible run.** If a hidden window cannot keep the tests honest, the suite stays visible and the user waits (*"Also fallback might be just usual tests with showing. Then I can just wait"*). Running the suite elsewhere (CI, a second desktop) is not this task.
- **D4 Two ceilings.** The renderer keeps its own ceiling, and a second ceiling covers the renderer plus `core/`. Both are checked on every push, with today's rules.
- **D5 The combined ceiling starts at today's count, 11,543** (`media-viewer.js` 9,911 + `core/*.js` 1,632, measured 2026-12-06 on `bcc7bc9`). The user agreed with the recommendation over G-7's 11,945: a ceiling with 402 lines of headroom is not a ratchet, and today's check already refuses a push to `main` whose ceiling sits above its count. Any later raise of either ceiling is asked first, as since 2026-11-14.

## 3. Goals, non-goals, anti-goals

**Goals**
1. A full E2E run (the pre-push hook's, or `npm run test:e2e`) puts no app window on the user's screens, takes no focus, shows nothing in the taskbar and takes none of the user's keys, apart from any test that D2 opts into a visible window.
2. The suite stays green with hidden windows and still fails when a test is broken.
3. A push is refused when the renderer plus `core/` is over its ceiling, as it is for the renderer alone today.

**Non-goals**
- The suite's length: parallel workers and fewer app launches (BACKLOG 🔵 [2026-10-26]) and the per-launch profile are in Cleanup Week #7 (Dec 14–18).
- Running E2E elsewhere (CI, a second Windows desktop).
- Any change to `npm start`: it keeps today's visible window.
- Counting `modules/`: the v2 spec's target (§ 11.1) names only the renderer plus `core/`, since modules are where code is meant to end up.
- Counting root-level manager files (`zoom.js`, `tournament.js`, `ml-training.js` and the like). Moving renderer code into a new root-level file still escapes both ceilings, as the ZoomManager extraction did. Noted for the plan's Future Improvements, not fixed here.
- The real app's system-wide Alt+F4 (`main.js:457`, § 5.1): it holds the key for every program while the app runs, not only during tests. Only the test launch changes here; the app's own behaviour goes to the plan's Future Improvements, for a BACKLOG entry.

**Anti-goals** (failure even if it technically works)
- A hidden suite that passes because something silently stopped running: animation frames that never fire, a video that never plays, a wait that times out the same way on both sides of an assertion.
- A test window that is still visible, or still flashes, on either screen.
- A combined ceiling with headroom, or a check that fails open on any input it cannot measure.

## 4. Constraints

- Windows only (the user's ruling of 2026-11-11). Two monitors are the normal case.
- The ratchet fails closed: a failed fetch or merge, an unreadable or unparsable file, a counted path that is not a regular file, or a malformed ref line refuses the push. `SKIP=ratchet` stays the one-push bypass for both ceilings.
- The ratchet needs git 2.38 or newer (`merge-tree --write-tree`), as today.
- **The visible baseline run puts windows on the user's screen for about 20 minutes.** Ask the user before starting it, so they choose when.
- The full suite takes about 18–20 minutes a run. Run it in the background. If anything else is worked on in this checkout meanwhile (G3's branch, say), the runs go in a separate worktree: a branch switch mid-run changes the files under test. On this machine `git worktree remove` leaves files behind and can follow a junction; see the memory notes before removing one.

## 5. The windows

### 5.1 Behaviour

- **A test-only switch hides the window.** `launchApp()` sets an environment variable for the launched app. When it is set, `createWindow` (`main.js:188`) creates the `BrowserWindow` with `show: false`. Nothing in the app shows, focuses or OS-full-screens the window later (checked 2026-12-06: no `show()`, `showInactive()`, `focus()`, `ready-to-show` or `setFullScreen` in `main.js`, `app-menu.js`, `storage-migration.js` or `fullscreen.js`; the app's full-screen view is drawn inside the window), so it stays hidden for the test's life.
- **The page still behaves as if it were visible.** With the same switch, the window's `webPreferences.backgroundThrottling` is `false`. As remembered from Electron's documentation, that keeps timers and animation frames at full rate and also affects the Page Visibility API, so the page reports `visible`. **The plan verifies this against Electron's own documentation for the installed version before relying on it**, and § 5.3's guard test measures it.
- **The hidden test app takes no system-wide key.** Every launch registers Alt+F4 with Electron's `globalShortcut` (`main.js:457`), which on Windows is a system-wide hotkey: while a test app runs, Alt+F4 in the user's own programs reaches the app instead, and with no focused app window its handler closes nothing. So a hidden run would swallow the user's Alt+F4 for the ~20 minutes of a push (reasoned from the code, not yet measured; § 5.3 item 5 checks it). Under the hidden switch, main skips that registration. No E2E test presses Alt+F4 (checked 2026-12-06).
- **The show/hide decision is one small pure function** in main (the switch's value → the window's `show` and `backgroundThrottling`, and whether to register Alt+F4), unit-tested for both values, so the visible branch is proven without opening a window (§ 5.3 item 4).
- **Per-test opt-in to a visible window** (D2): `launchApp()` takes an option that launches that test's app visible. Each use carries a comment naming what in the test needs a real window and the measurement that showed it.
- **A switch to show every window**: an environment variable read by `launchApp()` from the user's shell, for watching a run while debugging. It also serves D3's fallback without a code change.
- `npm start` sets neither variable and is unchanged.

### 5.2 What may break, found 2026-12-06

- `tests/e2e/like-or-skip.test.js:166` waits two animation frames, because `media-viewer.js` adds the file-info class inside a `requestAnimationFrame` (the app's only use of it; it has no `visibilitychange` or `document.hidden` reads). Chromium runs no animation frames in a hidden page, so without the throttling change this test hangs. It is the natural planted-failure target.
- `tests/e2e/app-protocol.test.js:121` seeks a video and reads `currentTime`. A hidden page may suspend media.
- Keyboard, mouse, wheel and hover input in the tests go through Playwright's protocol-level input, which does not need OS focus. The measurement confirms it.
- `page.screenshot` (`tests/e2e/helpers/electron-app.js:342`) is used only by `visual-evidence.test.js`, which is opt-in and skipped in a normal run.
- Any native OS dialog a test opens would still appear. The tests mock the folder dialog (`mockFolderDialog`); the plan greps for any other native dialog a test can reach.

### 5.3 Proof before adopting it

1. **Baseline**: the whole suite with today's visible windows, pass count and wall time (asked first, § 4).
2. **Hidden**: the whole suite with the hidden switch, pass count and wall time.
3. **Can it still fail?** The two-frame test (§ 5.2) with its assertion deliberately broken fails under the hidden switch. The plant lives in a throwaway copy, never committed.
4. **A permanent guard test** (my call): in a default launch, main reports the window not visible (`BrowserWindow.isVisible()` through `electronApp.evaluate`), the page reports `document.visibilityState === 'visible'`, and an animation frame fires. If a later Electron upgrade changes this, the test fails once, by name, instead of scattering timeouts across the suite. **The visible branch is not an E2E test**: it would flash a window on every push, which is the anti-goal. The pure decision function's unit tests (§ 5.1) cover it, along with `launchApp()`'s handling of the per-test option and the show-all variable, extracted far enough to unit-test.
5. **The user's check**: after the change, a real `git push` (or `npm run test:e2e`) with the user at their screens, who confirms nothing appeared, and that Alt+F4 still closes a window of their own program during the run. This is the acceptance that counts (Goal 1); the automated checks only make it likely.

### 5.4 Adopting, the balance, and the fallback

- **All green hidden, and the plant fails** → adopt hidden as the default.
- **A few tests fail only when hidden** → each first gets a look for a test-side fix that keeps it hidden. Those that truly need a real window opt into a visible one (D2). **My call:** more than five such tests means the hidden window is not keeping the tests honest; stop and bring the measurements to the user.
- **The plant passes hidden, or the hidden run is broadly red** → D3: the suite stays visible, and the TODO 🟠 entry goes back with the measurements. The WEEKLY overrun rule applies: if no option is green by Tuesday Dec 8, G2 ships the ceiling alone.
- **Wall time** is reported both ways. **My call:** a hidden run more than 10% slower than the visible one goes to the user before adoption. The user's priority is not being interrupted, but a much slower push is a cost they should see.

## 6. The ceiling

### 6.1 What it measures

Built on today's `scripts/check-line-ratchet.js`. All of today's behaviour is kept for the renderer ceiling. Added:

- **The combined count**: `media-viewer.js` plus every `.js` blob under `core/` in the merged tree (`git merge-tree --write-tree` of the pushed tip into a freshly fetched `origin/main`), counted as `wc -l` does. **My call:** subfolders of `core/` count too, so moving code one folder deeper cannot escape the count (today `core/` has no subfolders).
- **The combined ceiling**, committed in a file of its own beside `scripts/renderer-line-ceiling.txt`, read from the same merge, parsed by the same `parseCeiling`. A second value in today's file would break the existing unit tests that `parseCeiling('1\n2\n')` is `null` and that the committed file parses (`tests/check-line-ratchet.test.js:44` and `:59`).
- **The same four outcomes per ceiling** (`decide`): over refuses; equal passes; under passes a branch with a reminder to lower it; under refuses a push to `refs/heads/main` until the ceiling equals the count.
- **The over-ceiling-`main` note, per ceiling**: a branch whose merged count is no higher than `main`'s own count for that ceiling passes with a note when `main` is itself over that ceiling. A push to `main` never gets that pass.
- **Fails closed, widened to the new inputs**: a conflict in any counted path (`media-viewer.js`, any `.js` under `core/`) or in either ceiling's file refuses; a counted path under `core/` that is not a regular file (a symlink, a submodule) refuses; an unparsable combined ceiling refuses.
- **The transition**: while `origin/main` has no combined ceiling yet (until G2 merges), a merge without one passes the combined check with a note, as today's code does for a `main` with no renderer ceiling. Once `main` has it, a merge without it refuses.

### 6.2 Messages

Every line names its ceiling ("renderer" or "renderer + core"), the count, the ceiling and the remedy, in today's format. The over-advice names both ways out for that ceiling: shrink the counted files, or raise that ceiling (asked first).

### 6.3 The starting values

The renderer ceiling stays at 9,911 and the combined one starts at 11,543 (D5). **If either count on `main` differs from those numbers when the change is written, ask the user again with the new number before writing it** (a threshold measured at planning is re-measured at execution).

### 6.4 Tests

Each new planted case is written first and shown to fail against the unwidened check (RED), then pass:

1. A branch that keeps the renderer under its ceiling but takes the combined count over → refused.
2. A push to `main` whose combined ceiling sits above the combined count → refused.
3. A planted new `core/` file that tips the combined count over → refused.
4. A `.js` file in a `core/` subfolder is counted.
5. A conflict in a `core/` file → refused.
6. A symlink under `core/` → refused.
7. A branch over the combined ceiling on a `main` already over it, adding no lines → passes with the note; the same as a push to `main` → refused.
8. A merge with no combined ceiling while `main` has none → passes with the note; while `main` has one → refused.

Every existing ratchet test (`tests/check-line-ratchet.test.js`, `tests/check-line-ratchet-cli-{a,b,c}.test.js`, harness `tests/ratchet-repo-harness.js`) still passes unchanged, apart from message text that now names its ceiling.

## 7. Docs

- `CLAUDE.md`: the pre-push sentence (both ceilings, `core/` subfolders, the second value's file); the E2E notes (the hidden default, the per-test visible option, the show-all variable).
- `docs/planning/GOALS.md` G-7: the status line still reads "The ratchet is built … 11,674"; correct it to both ceilings and today's counts.
- The ceiling file's header comment: the combined ceiling's start (11,543, the user's ruling of 2026-12-06).
- The `new-e2e-test` skill, if it describes `launchApp()` options.
- This spec and its plan indexed in `docs/README.md` (the pre-commit docs-index check refuses otherwise).
- At closeout: TODO 🟠 and BACKLOG 🟤 [2026-10-30] checked off, and the possible-dup BACKLOG 🔵 [2026-11-18] entry ruled on; WEEKLY G2's Status and Daily-Schedule rows.

## 8. My calls (for the user to check while reading)

1. Background throttling is turned off for the hidden test window (§ 5.1), so the page behaves as visible. Without it the two-frame test hangs.
2. A permanent guard test pins the hidden-but-behaves-visible state; the visible branch is unit-tested through a pure decision function instead of an E2E launch, so no window flashes on any push (§ 5.1, § 5.3 item 4). Raised by the builder check.
3. More than five tests that need a visible window means stop and ask (§ 5.4).
4. A hidden run more than 10% slower goes to the user before adoption (§ 5.4).
5. Every `.js` file under `core/`, subfolders included, counts (§ 6.1).
6. A separate worktree only if other work shares the checkout during the suite runs (§ 4).
7. The hidden test app skips its system-wide Alt+F4 registration, and the user's check includes Alt+F4 in their own program during a run (§ 5.1, § 5.3 item 5). Raised by the builder check; in scope because the intent is that the user keeps working. The real app's own Alt+F4 grab is a non-goal, filed via the plan's Future Improvements.
8. The combined ceiling gets a file of its own, which keeps the existing ratchet tests unchanged (§ 6.1). Raised by the builder check.

## 9. Left to the builder

- The two environment variables' names, the `launchApp()` option's name and the combined ceiling file's name, following the existing `MV_E2E_*` and `scripts/*-line-ceiling.txt` patterns.
- The internal shape of the widened check: which pure functions it gains, and how the planted cases reuse the harness.

## 10. Size

5 SP as planned: the windows 3 (most of it the measurements, which run in the background), the ceiling 2. Model per WEEKLY G2: write the plan at Opus · `high`; execute at Sonnet · `medium` for the helper and script changes and `high` for the whole-suite measurements; review at `xhigh` (the hook is a safety gate), in a separate session.
