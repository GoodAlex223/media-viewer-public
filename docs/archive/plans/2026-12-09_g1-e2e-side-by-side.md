# G1 E2E Side by Side - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Task Reference**: [WEEKLY.md § G1](../../planning/WEEKLY.md#g1-e2e-one-profile-per-launch-then-side-by-side-batch-----push-gate--5-sp) · BACKLOG 🟤 [2026-09-21] "E2E `launchApp()` sets no `userDataDir`…", 🟤 [2026-10-05] "Isolate E2E runs' `userData` explicitly", 🟤 [2026-12-07] "`rating-data-safety.test.js` member 7 fails in some whole-suite runs", 🟤 [2026-11-17] "Two E2E tests flaked under load on a pre-push run", 🟤 [2026-12-07] "`closeApp`'s error-box read has no time limit", 🔵 [2026-10-26] "Cut the pre-push E2E gate's cost…" (option 2)
**Created**: 2026-12-09
**Status**: ✅ Merged 2026-12-10 — public PR #5, merge `4861a54`, on the user's word, after two review rounds at `xhigh` in a separate session (4 findings → 0); closed out the same day (approved 2026-12-09, "Looks right"; executed Native)
**Last Updated**: 2026-12-10

**Goal:** The push's E2E run gets shorter with no loss of protection: every launch on its own temp profile, the load flakes shown and fixed (or recorded as not reproducing), `closeApp` bounded, and the suite side by side with a worker count sized to the memory free at each run.

**Architecture:** `launchApp()`'s per-launch temp folder (today's grants folder) becomes the launch folder and gains a `profile/` that is passed as `MV_USER_DATA_DIR`; `closeApp()` deletes it unless its test failed, and relaunch tests pass a caller-owned `profileDir`. The pure rules (`shouldKeepProfile`, `raceWithTimeout`) join `tests/e2e/helpers/launch-env.js`; the worker count is a pure `pickWorkerCount` in a new `tests/e2e/helpers/worker-count.js`, called by `playwright.config.js`, shipping with a top count of 1 until the measurements set it.

**Tech Stack:** Playwright 1.58.2 (`_electron.launch`, `test.info()`), Electron (`app.setPath('userData')`, `app.getPath('logs')`), Node `os.freemem()`, Vitest, PowerShell (memory sampling) and Node `worker_threads` (CPU load).

**Spec:** [G1 E2E side-by-side design](../../superpowers/specs/2026-12-09-g1-e2e-side-by-side-design.md), approved by the user 2026-12-09. Read it with this plan. Its decisions (§ 2) and calls (§ 10) are not repeated here.

## Global Constraints

- Windows only. This machine: 16 logical CPUs, 15.2 GB RAM; 1–1.5 GB free under the user's heavy load (spec § 2, decision 3).
- One worker always runs; extra workers only above the reserve; never above the top count; `MV_E2E_WORKERS` overrides (spec § 7.1). The reserve starts at **2.5 GiB**.
- `retries` stays 0 for local runs. No flake is fixed by a retry or by a timeout raised before its cause is shown (spec § 3, § 6).
- `media-viewer.js` and `core/` are not touched.
- Plants and mutants live in a worktree or a never-committed file; `git status --porcelain` is empty after each set. A fresh worktree needs `npm ci`; before removing one, scan it for junctions, then `Remove-Item -Force` what `git worktree remove` leaves.
- A full suite at one worker (~12 min) exceeds the tool's 10-minute foreground limit: run it in a background shell. If Claude Code stops a background shell under low memory, record it with the free memory at the time and rerun; never count it as a pass.
- During a timed run, run nothing heavy but the defined load (Task 7); edit docs only.
- The repo is public: no user file names, folder names or profile paths in committed text.
- `CLAUDE.md` is 74,627 bytes against its 85,000 warning, and G3 audits it this week: edit only the named sentences.
- Code style: ESM in `tests/` and `playwright.config.js`, CommonJS in `main.js`; Prettier tabWidth 4, singleQuote, printWidth 120, LF; unused names start with `_`.
- Commit at each task's commit step. Push only when the user says so.

## Review Focus

1. **A push from a shell that has `MV_USER_DATA_DIR` set** (the user's documented way to run on a copy of their profile): no E2E launch may touch that folder. Pinned by Task 2's `filterInheritedEnv` row and its E2E row "an inherited MV_USER_DATA_DIR does not reach the launch".
2. **A test that times out or is interrupted**: its profile is kept, like a failure; a skipped test or an expected failure (`test.fail()`) is not. Pinned by Task 2's `shouldKeepProfile` rows.
3. **`MV_E2E_WORKERS` typed as `0`, `-1`, `abc`, `2.5` or ` 3 `**: a bad value is ignored with a printed note and the formula decides; ` 3 ` means 3. Pinned by Task 6's rows.
4. **`os.freemem()` returning 0, `NaN`, or less than the reserve**: one worker. Pinned by Task 6's rows.
5. **A caller-owned `profileDir`** is never deleted by `closeApp`, failed test or not, and a relaunch on it sees what the first launch saved. Pinned by Task 2's E2E row "a profileDir survives closeApp and a relaunch sees its localStorage".

---

## 1. Task Overview

**Goal**: as above.

**Context**: the pre-push E2E run takes about 12 minutes (306 tests in 35 files at one worker) and holds up the session that pushes (spec § 1). Every launch shares `%APPDATA%\Electron` today, which leaks state between tests, runs and concurrent suites, and blocks side-by-side runs.

**Success Criteria** (spec § 3, § 5.3, § 7.4):
- [x] Every launch's `userData` and logs are inside its own temp folder; a planted leak fails on the old helper and passes on the new one (Task 2).
- [x] Member 7 and the CSP log test read their own launch's log, after a probe that fails by the same-second naming and passes with the fix (Task 1).
- [x] Flakes #2–#5 each have a shown cause and a fix, or a recorded non-reproduction (Task 5).
- [x] `closeApp` cannot hang on the error-box read (Task 4).
- [x] The worker formula is unit-tested and printed per run (Task 6).
- [x] The one-worker cost of the profile is measured against the old helper: within 5%, or the fallback tried, and over 10% after it taken to the user (Task 7).
- [x] Three green full runs in a row at the top count under load, a planted failure that fails, no orphans or leftovers; the overlap and memory-held runs recorded — or the measured reason the top count stays 1 (Task 8). _Met at two workers; the overlap run was skipped by the user's word and recorded, and the runner marker added instead._

---

## 2. Analysis

### Calls made in this plan (Claude's, for the user to check)

1. **The launch folder.** Today's per-launch grants folder (`mkdtemp` prefix `mv-e2e-grants-`) becomes the launch folder (prefix `mv-e2e-launch-`) and holds `profile/` beside `folder-grants.json`, the migration marker and the default `modules.json`. One folder per launch, one removal.
2. **How `closeApp` knows its test failed**: `test.info()`; outside a test (it throws) the profile is deleted. A kept folder's path is printed with `console.warn`.
3. **The error-box read's limit**: 3 s (`ERROR_BOX_READ_TIMEOUT_MS`), then the existing 5 s close race and kill.
4. **A bad `MV_E2E_WORKERS` value** is ignored with a printed note, not an error, so a typo cannot block a push.
5. **The top count ships as 1** (Task 6) and is raised only in Task 8, so no commit before the bar changes how a push runs.
6. **Member 7's fix reads `global.__mvLogPath`** (`main.js:432`, set for E2E launches), through a `sessionLogPath(electronApp)` helper moved from `modules.test.js` into `electron-app.js`.
7. **Flake bound**: each flake gets three attempts of `--repeat-each=10` under the CPU load at 4 workers before it is recorded as not reproducing.

### Edge cases

- `launchApp()` throwing after `mkdtemp` (Electron fails to start): the launch folder is removed before rethrowing, so a failed launch leaves nothing in `%TEMP%`.
- `closeApp` called inside a test body (relaunch tests): `test.info().status` is still `undefined` there, so the profile is deleted unless it is a caller-owned `profileDir`.
- `hash-parity.test.js` closes in `afterAll`: `test.info()` there describes the hook; a failed test in that file leaves its profile only if the hook sees a failure. Accepted: the kept profile is a debugging aid, not a gate.
- The old helper's `%APPDATA%\Electron` keeps whatever it holds today; nothing deletes it (it is not this group's to delete).

### Risks

- **The logs path may not follow `userData`.** Task 2 Step 1 measures it before anything depends on it; the fallback is in Task 2 Step 6.
- **Relaunch tests the audit misses** fail at once on the new helper (they lose their state), so the Task 2 full run finds them.
- **Measurement time**: about 10 timed full runs plus the bar's 3–6, two worktrees, all in background shells (~2–3 h).
- **Free memory during the measurements** may be lower than the reserve because of the user's own load; then extra workers never start, and the measurement is postponed, not forced.

---

## 3. Implementation Plan

### Files Affected

| File | Change |
|---|---|
| `tests/e2e/helpers/launch-env.js` | `MV_USER_DATA_DIR` joins `LAUNCH_OWNED_ENV`; `shouldKeepProfile`, `raceWithTimeout` |
| `tests/launch-env.test.js` | rows for the three |
| `tests/e2e/helpers/electron-app.js` | launch folder + `profile/`; `profileDir` option; `closeApp` keep/delete and the read limit; `sessionLogPath`; the shared-profile clears and comment removed |
| `tests/e2e/profile-isolation.test.js` | create: the profile's location, the planted leak, removal, `profileDir`, an inherited `MV_USER_DATA_DIR` |
| `tests/e2e/helpers/worker-count.js` | create: `pickWorkerCount`, `TOP_COUNT`, `PER_COPY_BYTES`, `RESERVE_BYTES`, `WORKERS_ENV` |
| `tests/worker-count.test.js` | create |
| `playwright.config.js` | `workers` from `pickWorkerCount`; one printed line |
| `tests/e2e/rating-data-safety.test.js:403-432` | member 7 reads `sessionLogPath` |
| `tests/e2e/security-render.test.js:118-132` | same |
| `tests/e2e/modules.test.js:71-73, 219-223` | `sessionLogPath` imported; the Restart click (flake #4) |
| `tests/e2e/app-protocol.test.js:231-330`, `tests/e2e/ml-retrain-skip.test.js:233-…`, `tests/e2e/similarity-sort.test.js:414-…` | `profileDir` (after the audit) |
| the per-file clears (Task 3 list) | removed where they only worked around the shared profile |
| `tests/e2e/jxl-rendering.test.js`, `tests/check-e2e-needed.test.js`, `tests/e2e/recent-folders.test.js` | only if Task 5 shows a cause |
| `main.js:106-108` | only if Task 2 Step 1 shows the logs do not follow |
| `CLAUDE.md` § Build, § Testing (E2E) | `MV_E2E_WORKERS`; the workers line; the helpers bullet |
| `.claude/skills/new-e2e-test/SKILL.md` | only where the preflight finds a shared-profile claim |
| `docs/README.md`, `docs/planning/plans/README.md` | this plan's row |

**Live-surface preflight** (plans README step 4), run in Task 9 Step 1 and recorded there: `git grep -n -i -E "workers: ?1|can't parallelize|APPDATA.?\\\\?Electron|userDataDir|shared (E2E )?profile|recentFolders.*closeApp|closeApp.*clear" -- README.md PROJECT.md CLAUDE.md docs/ARCHITECTURE.md docs/PROJECT_CONTEXT.md docs/planning/GOALS.md docs/planning/ROADMAP.md .claude/ .husky/ scripts/ package.json playwright.config.js tests/e2e/helpers/`.

### Model and Effort

Re-estimated after planning: **~5.75 SP** (WEEKLY's 5 plus the formula, which the user's decision 3 added):
- Task 1: ~0.5; Task 2: ~1.25; Task 3: ~0.5; Task 4: ~0.25; Task 5: ~1;
- Task 6: ~0.5; Tasks 7–8: ~1.5 of work plus ~2–3 h of background runs; Task 9: ~0.25.

**Execute on Sonnet · `medium`** for Tasks 2–4, 6 and 9, whose names, rows and values this plan pins, and **`high` for Tasks 1, 5, 7 and 8**, where a probe or a measurement is read and judged. These go back to the user rather than being worked around: a flake whose cause needs an app change; a profile cost still over 10% after the fallback; more than one defensible top count (Monday); any bar failure that is not about the count.

**Review at `xhigh` in a separate session**, asked first with the diff's size (WEEKLY: a push-gate change; the `REVIEW.md` trial's first vehicle, so Claude Code 2.1.333 or later first).

**Execution approach: recommended Native.** The tasks are sequential (each consumes the last one's helper), and Tasks 7–8 are long background measurements with the user in the loop.

---

### Task 0: Branch and baseline

- [ ] **Step 1:** `git switch -c g1-e2e-side-by-side` from `main` at `d08f3d7` (the spec, this plan and their `docs/README.md` rows come along uncommitted).
- [ ] **Step 2:** `npx vitest run`; record files, passed, skipped in § 4.
- [ ] **Step 3:** `npx playwright test --list | Select-Object -Last 1`; expect `Total: 306 tests in 35 files`; record what it says.
- [ ] **Step 4:** Commit the spec, this plan and both README rows: `docs(g1): E2E side-by-side spec and plan`.

### Task 1: Member 7 reads its own launch's log (flake #1)

**Files:** Modify `tests/e2e/helpers/electron-app.js`, `tests/e2e/rating-data-safety.test.js:403-432`, `tests/e2e/security-render.test.js:118-132`, `tests/e2e/modules.test.js:71-73`.

**Interfaces:** Produces `export async function sessionLogPath(electronApp): Promise<string>` in `electron-app.js` (returns `global.__mvLogPath`; throws `Error('sessionLogPath: this launch exposes no session log path')` when it is unset).

- [ ] **Step 1: The probe, on today's helper, never committed** (`tests/e2e/zz-probe-same-second.test.js`): launch two apps at once (`Promise.all([launchApp(), launchApp()])`), both logging into the shared `%APPDATA%\Electron\logs`. Keep the pair only if one app's `__mvLogPath` ends in `-2.log`; otherwise close both and retry, up to 10 tries. On the `-2` app, run member 7's rejection probe, then assert both reads:
  - the old read (`newestSessionLog`, copied verbatim from `rating-data-safety.test.js:404-408`) does **not** contain `g3-rejection-probe` — the mechanism fires;
  - `readFile(await sessionLogPath(app))` **does** — the fix discriminates.
- [ ] **Step 2:** Run it: `npx playwright test tests/e2e/zz-probe-same-second.test.js`. Expected: PASS, which means the old read failed and the new one passed. Record the try count, both log names and the result in § 4; then delete the probe file. If ten tries never land in one second, record that and go on: the fix stands on the code (`logger.js:33-36` plus the sort), and the entry gets a dated note rather than a check.
- [ ] **Step 3:** Move `sessionLogPath` from `modules.test.js:71-73` into `electron-app.js` (export it), import it in `modules.test.js`, and make member 7's two tests and `security-render.test.js`'s CSP test poll `readFile(await sessionLogPath(electronApp), 'utf-8')` instead of the newest-by-name read (remove both local `newestSessionLog`s and their now-unused imports).
- [ ] **Step 4:** `npx playwright test tests/e2e/rating-data-safety.test.js tests/e2e/security-render.test.js tests/e2e/modules.test.js`. Expected: all pass.
- [ ] **Step 5:** Commit: `test(g1): member 7 and the CSP test read their own launch's session log`.

### Task 2: One profile per launch

**Files:** Modify `tests/e2e/helpers/launch-env.js`, `tests/launch-env.test.js`, `tests/e2e/helpers/electron-app.js`, the relaunch tests the audit names; create `tests/e2e/profile-isolation.test.js`; maybe `main.js:106-108`.

**Interfaces:**
- Produces in `launch-env.js`: `export const USER_DATA_ENV = 'MV_USER_DATA_DIR'` (added to `LAUNCH_OWNED_ENV`); `export function shouldKeepProfile(info: { status?: string, expectedStatus?: string } | null): boolean`.
- Produces in `electron-app.js`: `launchApp({ …, profileDir })` — a folder the caller made and removes; `closeApp(electronApp)` unchanged in signature.

- [ ] **Step 1: Where the logs land (a measurement before any code).** A never-committed probe: launch Electron with `MV_USER_DATA_DIR` set to a fresh temp folder (through today's `launchApp({ env })`) and read `app.getPath('userData')` and `app.getPath('logs')`. Record both in § 4. If `logs` is inside the temp folder, Step 6 is skipped.
- [ ] **Step 2: Failing unit rows** in `tests/launch-env.test.js`:
  - `LAUNCH_OWNED_ENV.has('MV_USER_DATA_DIR')` is `true`; `filterInheritedEnv({ mv_user_data_dir: 'X', PATH: 'p' })` equals `{ PATH: 'p' }`.
  - `shouldKeepProfile`: `{status:'passed',expectedStatus:'passed'}` → `false`; `failed`/`passed` → `true`; `timedOut`/`passed` → `true`; `interrupted`/`passed` → `true`; `skipped`/`skipped` → `false`; `failed`/`failed` (an expected failure) → `false`; `{status: undefined, expectedStatus:'passed'}` (inside the test body) → `false`; `null` → `false`.
- [ ] **Step 3:** `npx vitest run tests/launch-env.test.js`. Expected: FAIL (missing exports).
- [ ] **Step 4:** Implement both in `launch-env.js` (it still imports nothing). Re-run Step 3. Expected: PASS.
- [ ] **Step 5: The helper.** In `launchApp`: the launch folder (`mkdtemp(join(tmpdir(), 'mv-e2e-launch-'))`) replaces `grantsDir`; `profile = profileDir ?? join(launchDir, 'profile')`, created; `[USER_DATA_ENV]: profile` is set after `...env` (with the grants, marker and state variables), so neither the shell nor a test's `env` replaces it; if `electron.launch` throws, the launch folder is removed and the error rethrown. In `closeApp`: after the close race, keep the launch folder when `shouldKeepProfile(currentTestInfo())` is true (`currentTestInfo` returns `test.info()` or `null` when it throws) and print `console.warn(\`closeApp: kept this failed test's profile at ${launchDir}\`)`; otherwise remove it. A caller's `profileDir` is outside the launch folder, so it is never removed.
- [ ] **Step 6 (only if Step 1 showed the logs outside the profile):** in `main.js:106-108`, after `app.setPath('userData', …)`, call `app.setAppLogsPath(path.join(process.env.MV_USER_DATA_DIR, 'logs'))`, with a comment that a profile-copy run's logs now stay in the copy (spec § 10, call 8). Repeat Step 1's probe; record.
- [ ] **Step 7: The E2E test**, `tests/e2e/profile-isolation.test.js` (one launch per test, `afterEach` null-guarded per `CLAUDE.md`):
  - `"a launch's userData and logs are inside its own temp folder"`: `app.getPath('userData')` and `app.getPath('logs')` both start with `os.tmpdir()` and contain `mv-e2e-launch-`.
  - `"a key written by one launch is not seen by the next"` (two tests in order; the first writes `localStorage.setItem('g1-leak-probe', 'x')` and flushes with `session.defaultSession.flushStorageData()`; the second asserts `getItem('g1-leak-probe')` is `null`).
  - `"closeApp removes a passing test's profile"`: record `userData`, `closeApp`, assert `existsSync` is `false`.
  - `"a profileDir survives closeApp and a relaunch sees its localStorage"`: launch on a `mkdtemp` folder, set and flush a key, `closeApp`, assert the folder exists, relaunch on it, assert the key; remove the folder in `finally`.
  - `"an inherited MV_USER_DATA_DIR does not reach the launch"`: set `process.env.MV_USER_DATA_DIR` to a fresh temp folder before `launchApp()`, restore it in `finally`; assert `userData` is not that folder and the folder is still empty.
- [ ] **Step 8: RED on the old helper.** In a worktree at `main` (`git worktree add ../mv-g1-old d08f3d7`, `npm ci`), copy `profile-isolation.test.js` in and run it. Expected: the leak, location, removal and inherited-variable rows FAIL. Record in § 4. Keep the worktree for Task 7.
- [ ] **Step 9:** On the branch: `npx playwright test tests/e2e/profile-isolation.test.js`. Expected: PASS.
- [ ] **Step 10: The relaunch audit.** For each test that relaunches (found 2026-12-09: `app-protocol.test.js:231` five launches, `ml-retrain-skip.test.js:233` the model cache in `userData`, `similarity-sort.test.js:414` a saved algorithm; checked and believed independent: `app-protocol.test.js:153`, `compare-mode.test.js:229`, `modules.test.js:204` (its state is in `stateDir`) and `:284`), read the test and decide whether a later launch needs the earlier one's profile. Those that do create a `profileDir` with `mkdtemp`, pass it to every launch of the test (and to the `beforeEach` launch where the test relies on it), and remove it in `finally`/`afterEach`. Record each decision in § 4.
- [ ] **Step 11:** Full suite at one worker in a background shell: `npx playwright test`. Expected: all pass (306 + the new ones). A failure is either a missed relaunch test (back to Step 10) or a flake (Task 5's method), never a retry.
- [ ] **Step 12:** Commit: `test(g1): every E2E launch runs on its own temp profile`.

### Task 3: Remove what the shared profile needed

**Files:** `tests/e2e/helpers/electron-app.js:41-45, 80-82, 123-129, 149-163`; `tests/e2e/compare-mode.test.js:23-28, 226, 615`; `tests/e2e/keyboard-shortcuts.test.js:20, 32`; `tests/e2e/rating.test.js:116-127`; `tests/e2e/clip-graceful-degradation.test.js:66`; `tests/e2e/rating-data-safety.test.js:333`; `tests/e2e/rating-safety.test.js:142`; `tests/e2e/app-protocol.test.js` (the shared-profile `finally`); `tests/e2e/similarity-sort.test.js:406`; `tests/e2e/p1b-host.test.js:219`; and the comments that describe the shared profile (`ml-retrain-skip.test.js:27-52`, the "developer's own `<userData>`", and any the Task 9 preflight finds).

- [ ] **Step 1:** For each site above, read it and classify: **leak workaround** (clears state an earlier test or run left) or **in-launch reset** (resets state between two steps of one launch). Record the table in § 4. Only leak workarounds go. The default migration marker (`electron-app.js:83-87`) stays; its comment changes to say a fresh profile has no old store and the marker only saves the work.
- [ ] **Step 2:** Remove the leak workarounds, including `closeApp`'s four-key clear (and its unbounded `win.evaluate`) and `launchApp`'s `recentFolders` clear; replace the `electron-app.js:41-45` comment with one sentence on the per-launch profile.
- [ ] **Step 3:** Full suite at one worker (background). Expected: all pass. A failure means a removal was an in-launch reset: restore it, reclassify, rerun.
- [ ] **Step 4:** Commit: `test(g1): drop the clears the shared E2E profile needed`.

### Task 4: `closeApp`'s error-box read gets a time limit

**Interfaces:** Produces in `launch-env.js`: `export function raceWithTimeout(promise: Promise<T>, ms: number, fallback: T): Promise<T>` (resolves with `fallback` after `ms` unless `promise` settles first; a rejection resolves with `fallback` too; the timer is cleared either way).

- [ ] **Step 1: Failing rows** in `tests/launch-env.test.js` (`vi.useFakeTimers()`): a never-settling promise resolves to `fallback` after 3000 ms and not at 2999; a promise resolving at 10 ms wins; a rejecting promise resolves to `fallback`; no timer is left pending after a win (`vi.getTimerCount()` is 0).
- [ ] **Step 2:** `npx vitest run tests/launch-env.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement; in `closeApp`, read the error boxes through `raceWithTimeout(electronApp.evaluate(…), ERROR_BOX_READ_TIMEOUT_MS, [])` with `ERROR_BOX_READ_TIMEOUT_MS = 3_000`. A timeout does not fail the test (spec § 8).
- [ ] **Step 4:** Step 2's command, then `npx playwright test tests/e2e/window-hidden.test.js tests/e2e/rating-data-safety.test.js`. Expected: PASS.
- [ ] **Step 5:** Commit: `test(g1): closeApp's error-box read gives up after 3 s`.

### Task 5: Flakes #2–#5 (spec § 6)

**The load**: `cpu-load.mjs` in the scratchpad (4 `worker_threads` spinning until killed), started in the background before each attempt and stopped after. An attempt is `npx playwright test <file> -g "<title>" --repeat-each=10 --workers=4` under that load. Three attempts per flake (call 7). Every attempt, result and cause goes in § 4.

- [ ] **Step 1: #4, the Restart click** (`modules.test.js:221-223`). Forced-order probe (never committed): stub main so that Restart closes the app at once (`app.quit` immediately, before the IPC reply), and run the test 10 times. Expected: the click throws `Target page… closed`. Then change the click to one that does not wait after the press: `click({ noWaitAfter: true })` if Playwright 1.58 honours it for `locator.click`, else dispatch it with `page.locator('#modulesRestartBtn').evaluate((b) => b.click())` without awaiting a page reply. Rerun the probe. Expected: passes 10/10. Remove the stub; run the real test 10 times: passes.
- [ ] **Step 2: #2, the JXL poll** (`jxl-rendering.test.js:54`). Three attempts under load. If it fails, find what the 3 s spans: log the frame schedule's timestamps (`computeJxlFrameSchedule`) and the canvas changes during a failing run, then fix the cause the log shows. A wider poll window is acceptable only if the log shows frames are late under load and the test's intent (frames change) still holds.
- [ ] **Step 3: #3, the git `beforeAll`** (`tests/check-e2e-needed.test.js:191`, Vitest). Three attempts of `npx vitest run tests/check-e2e-needed.test.js` under the load plus the E2E suite running at 4 workers (the condition it failed under: a commit during a push). If it passes the 10 s hook limit, time each git call in the setup; the entry's remedy (a `hookTimeout` for the git-repo setups) is applied only with those timings in § 4.
- [ ] **Step 4: #5, the menu click** (`recent-folders.test.js:325`, click `:337`). Three attempts under load. If it reproduces, read the trace (`--trace on`) for why `#recentFoldersBtn` was not actionable; fix that cause.
- [ ] **Step 5:** Each flake not reproduced: no change, a line in § 4 for the closeout's dated note. Each fixed one: its test passes 10/10 under the load.
- [ ] **Step 6:** Commit the fixes, one commit per flake: `test(g1): <flake> — <cause>`.

### Task 6: The worker formula

**Files:** create `tests/e2e/helpers/worker-count.js`, `tests/worker-count.test.js`; modify `playwright.config.js`.

**Interfaces:** Produces:
- `export const WORKERS_ENV = 'MV_E2E_WORKERS'`; `export const TOP_COUNT = 1`; `export const RESERVE_BYTES = 2.5 * 2 ** 30`; `export const PER_COPY_BYTES = 512 * 2 ** 20` (a placeholder until Task 7 measures it; with `TOP_COUNT = 1` it changes nothing).
- `export function pickWorkerCount({ freeBytes, override, topCount = TOP_COUNT, reserveBytes = RESERVE_BYTES, perCopyBytes = PER_COPY_BYTES }): { workers: number, reason: string }` — `override` is the raw string from the environment or `undefined`.

- [ ] **Step 1: Failing rows** in `tests/worker-count.test.js` (GiB = `2 ** 30`, per-copy 0.5 GiB, reserve 2.5 GiB, top 4 unless stated):
  - free 1.5 GiB → 1; free 2.5 GiB → 1; free 3 GiB → 2; free 3.4 GiB → 2; free 4 GiB → 4; free 6 GiB → 4 (capped); free 6 GiB with top 1 → 1.
  - free `0`, `NaN`, `undefined`, `-1` → 1.
  - override `'3'` → 3 (free 1 GiB, top 1: the override is not capped); `' 3 '` → 3; `'1'` → 1.
  - override `'0'`, `'-1'`, `'abc'`, `'2.5'`, `''` → the formula's count, and `reason` contains `ignored MV_E2E_WORKERS`.
  - `reason` for a formula result names the free memory in GiB with one decimal and the count, e.g. `free 6.0 GiB → 4 workers (top 4)`.
- [ ] **Step 2:** `npx vitest run tests/worker-count.test.js`. Expected: FAIL (no module).
- [ ] **Step 3:** Implement `worker-count.js` (imports nothing): workers = `1 + floor((free − reserve) / perCopy)`, clamped to `[1, topCount]`; a valid override (a whole number ≥ 1 after trimming) wins.
- [ ] **Step 4:** Step 2's command. Expected: PASS.
- [ ] **Step 5:** `playwright.config.js`: `const pick = pickWorkerCount({ freeBytes: os.freemem(), override: process.env[WORKERS_ENV] })`; `workers: pick.workers`; print `E2E workers: ${pick.reason}` once, only in the runner process (`process.env.TEST_WORKER_INDEX === undefined`). `fullyParallel` stays `false`.
- [ ] **Step 6:** `npx playwright test tests/e2e/app-launch.test.js` prints `E2E workers: free … → 1 workers (top 1)` once and passes; `$env:MV_E2E_WORKERS='2'; npx playwright test tests/e2e/app-launch.test.js tests/e2e/zoom.test.js; $env:MV_E2E_WORKERS=$null` reports `using 2 workers` and passes.
- [ ] **Step 7:** Commit: `test(g1): size the E2E worker count to free memory (top count 1 until measured)`.

### Task 7: Measurements and the top count (spec § 5.4, § 7.3)

**Tools (scratchpad, not committed):** `cpu-load.mjs` (Task 5); `mem-sample.ps1`, sampling every 2 s into a CSV: the summed `WorkingSet64` of processes named `electron` whose path is under the run's worktree or checkout, and `FreePhysicalMemory` from `Win32_OperatingSystem`. Check that the user's real app is not running first (it is also `electron`).

- [ ] **Step 1: What else two launches could share** (spec § 7.2). `git grep -n -E "writeFile|mkdir|cp\(|copyFile|rename" -- tests/e2e/` and read each hit's target: a `mkdtemp` folder is per test; a fixed path (`captureScreenshot`'s evidence folder, anything under the repo or `tests/e2e/fixtures/`) is checked for two workers writing the same name. Also: ports (Playwright's port 0), Alt+F4 (skipped in hidden launches), the logs folder (Task 2 Step 1). Record each place and its verdict in § 4; a real collision is fixed before Step 3.
- [ ] **Step 2:** Ask the user before starting: about 10 full runs over ~1.5–2 h in background shells, with the CPU load on; the machine will be busy. Confirm free memory is above the reserve; if it is not, postpone.
- [ ] **Step 3: Interleaved timing**, two rounds, each run a full suite with the load and the sampler on, `MV_E2E_WORKERS` forcing the count:
  - round 1: old helper ×1 (the `../mv-g1-old` worktree), new ×1, new ×2, new ×3, new ×4;
  - round 2: new ×4, new ×3, new ×2, new ×1, old ×1;
  - ×6 is added to both rounds only if the lowest free memory at ×4 stayed above the reserve plus two per-copy.
  Record each run's wall time, pass count, peak summed app memory and lowest free memory in § 4.
- [ ] **Step 4: The profile's cost** (spec § 5.4): mean new ×1 against mean old ×1. Over 5% slower: try a pre-warmed code cache (copy a `Code Cache` folder built by one launch into each new `profile/` before launch), measure ×1 twice more, interleaved with old ×1, and record. Still over 10%: ask the user. It ships either way.
- [ ] **Step 5: Per-copy memory** = the peak summed app memory of the ×1 runs, rounded up to the next 64 MiB; set `PER_COPY_BYTES`.
- [ ] **Step 6: The top count** = the smallest count whose mean time is within 15% of the best mean. Note the longest file's own time at that count (the `list` reporter's per-file times); if it is more than half the run's wall time, add one `fullyParallel: true` pair of runs and record. More than one defensible count: ask the user (WEEKLY's Monday choice).
- [ ] **Step 7:** Record the decision in § 4; do not commit `TOP_COUNT` yet (Task 8 Step 6).

### Task 8: The bar (spec § 7.4)

- [ ] **Step 1:** Three full runs in a row at the top count (`MV_E2E_WORKERS=<top>`), load on. A red run: find its cause (Task 5's method for a flake), fix, and restart the count at zero.
- [ ] **Step 2: Planted failure**, in a worktree on a throwaway branch from this branch's head (never pushed): commit `tests/e2e/zz-planted.test.js` holding one test with `expect(1).toBe(2)`. Run the hook as git would, with the top count forced, in Git Bash: `printf 'refs/heads/zz %s refs/heads/zz %s\n' "$(git rev-parse HEAD)" "$(git rev-parse origin/main)" | MV_E2E_WORKERS=<top> SKIP=ratchet sh .husky/pre-push origin x`. Expected: the gate decides RUN, the suite reports `1 failed`, and the hook exits non-zero. Delete the branch and the worktree.
- [ ] **Step 3:** After the runs: `Get-Process electron` shows no process from the runs; `Get-ChildItem $env:TEMP -Filter 'mv-e2e-*'` lists only kept failed profiles (expect none); and `%APPDATA%\Electron` has no file newer than the start of Task 8 (`Get-ChildItem -Recurse … | Where-Object LastWriteTime -gt <start>` is empty).
- [ ] **Step 4: Overlap run** (informs): the full suite from the checkout and from a second worktree started together, each left to the formula. Record both results, both printed counts and the lowest free memory.
- [ ] **Step 5: Memory-held run** (informs): hold memory with a scratchpad script until free memory is about 1.5 GiB, run the full suite with no override. Expected: it prints `→ 1 workers` and passes.
- [ ] **Step 6:** Bar passed: set `TOP_COUNT` to the top count and `PER_COPY_BYTES` to Task 7's figure; update the Task 6 rows that assume top 1 only if they read the constant (they pass `topCount` explicitly, so none should); `npx vitest run tests/worker-count.test.js`; commit `test(g1): run E2E side by side, up to <N> workers by free memory`. Bar failed on a count-related reason: one more bar at the next smaller count (call 14 of the spec); failed again or for another reason: `TOP_COUNT` stays 1, and the measured reason goes in § 4 for the closeout's note on 🔵 [2026-10-26].

### Task 9: Docs

- [ ] **Step 1:** Run the live-surface preflight (§ 3) and record its hits in § 4; each hit is corrected or named as historical.
- [ ] **Step 2:** `CLAUDE.md`: § Build — `MV_E2E_WORKERS=<n>` sets the E2E worker count for one run (one worker always; more only above 2.5 GiB free, up to the adopted top count); § Testing (E2E) — the `workers:1, fullyParallel:false (Electron can't parallelize)` line states the adopted state; the helpers bullet: each launch on its own temp profile (`MV_USER_DATA_DIR`), `launchApp({ profileDir })` for a test that relaunches on one profile, a failed test's profile kept in `%TEMP%` (`mv-e2e-launch-*`), `sessionLogPath(electronApp)`; remove "`closeApp` also clears `recentFolders`, and `launchApp` clears it at start". Measure the file's bytes after; record.
- [ ] **Step 3:** The other preflight hits (expected: `.claude/skills/new-e2e-test/SKILL.md` if it mentions the clears or the shared profile).
- [ ] **Step 4:** `node scripts/check-docs-index.js`; commit `docs(g1): E2E profile, worker count and override`.

### Task 10: Verification and the push

- [ ] **Step 1:** `npx vitest run`, `npm run lint`, `npm run format:check`. Expected: all clean; record the counts.
- [ ] **Step 2:** Ask the user before pushing; push; after the push, `git log origin/g1-e2e-side-by-side --oneline main..` lists only this branch's commits (memory: sessions sharing a checkout commit onto your branch). The push's own E2E run is the first one under the adopted formula: record its printed count and wall time.
- [ ] **Step 3:** Open the PR. Before its review: Claude Code updated to 2.1.333 or later, and the review level asked with the diff's size (WEEKLY: the `REVIEW.md` trial's first vehicle).

---

## 4. Implementation Log

### 2026-12-09 — PHASE: Planning

- Spec written and approved in chat (brainstorming, five playback rounds, a builder check of seven questions, the free-memory question back to the user → decision 3).
- Plan written from the approved spec; approved by the user ("Looks right"), execution **Native**, to start after a `/compact`.
- After approval, a side agent's note (checked against the spec, accurate): on the user's busy machine (1–1.5 GB free) the formula gives one worker, so a push there gains nothing from side by side and pays the profile's whole cost. Spec call 11 tightened as Claude's call: over 5% triggers the fallback, still over 10% after it goes to the user (Task 7 Step 4). The 2.5 GiB reserve is kept (spec § 5.4); told to the user in chat.
- Nothing committed yet: the spec, this plan and the two README rows are uncommitted on `main`'s working tree; Task 0 cuts the branch and commits them.

### 2026-12-09 — PHASE: Execution (Native, after the `/compact`)

- **Task 0.** Branch `g1-e2e-side-by-side` cut from `main` at `d08f3d7`. Baseline: Vitest 88 files, 3837 passed, 1 skipped; `npx playwright test --list` → `Total: 306 tests in 35 files` (as expected).
- **Task 1, the probe** (never committed, deleted after): two `launchApp()`s at once on today's helper landed in one second on the first try — logs `…_07-56-12-2.log` and `…_07-56-12.log`. On the `-2` app, after member 7's rejection probe: the newest-by-name read returned `…_07-56-12.log` (the other app's) and did **not** contain `g3-rejection-probe`; `readFile(sessionLogPath(app))` did. Probe PASS (1 try, 17 s): the mechanism fires and the own-path read discriminates.
- **Task 1, the fix.** `sessionLogPath(electronApp)` moved from `modules.test.js` into `electron-app.js` (exported; throws when `global.__mvLogPath` is unset). Member 7's two tests and `security-render.test.js`'s CSP test poll their own log. `rating-data-safety.test.js` + `security-render.test.js` + `modules.test.js`: 37 passed (1.4 min).
- **Task 2, Step 1 (logs probe, never committed):** with `MV_USER_DATA_DIR` set to a fresh temp folder, `app.getPath('userData')` is that folder and `app.getPath('logs')` is `<folder>\logs`; the session log is written there. The logs follow the profile, so Step 6 (`main.js`) is skipped and `main.js` is untouched.
- **Task 2, Steps 2–4:** 9 new `launch-env` rows failed on the missing exports, then passed (30/30).
- **Task 2, Step 5 (the helper), two additions to the plan's text**, both Claude's calls: (a) `closeApp` also keeps the profile when main recorded an error box, since it then fails the test with a message pointing at the session log (the plan's rule alone would have deleted that log); the message now names the folder. (b) The launch folder is removed with `rm`'s own retries (10 × 100 ms) and a failure is printed, not swallowed: Windows can hold a just-closed Chromium child's files for a moment, and a silent leftover per launch would pile up at ~300 launches a run.
- **Task 2, Step 7:** `profile-isolation.test.js` with the plan's five rows plus a sixth, "an error box in main keeps the profile, and closeApp names where", for (a). The `profileDir` row also asserts `userData` is that folder, so it discriminates on the old helper.
- **Task 2, Step 8 (RED on the old helper, worktree `../mv-g1-old` at `d08f3d7`, `npm ci`):** 6 of 7 failed — location (`startsWith(tmpdir)` false), leak (`"x"` seen by the next launch), removal (folder still there), `profileDir` (`userData` was `%APPDATA%\Electron`), inherited variable (`userData` was the shell's folder), error box (message without the folder); the leak pair's writing half passes by design. The inherited-variable row first failed by the 30 s timeout: after its assertion, `finally` retried `rm` on the folder the still-running app held. Both rows that remove a folder an app runs on now close the app first; rerun, the row fails in 1.6 s on its assertion. Side effect: the old shared `%APPDATA%\Electron` profile now holds the two probe keys (`g1-leak-probe`, `g1-profile-probe`); nothing reads them.
- **Task 2, Step 9:** on the branch 7/7 pass. Two more never-committed probes: a test failing on purpose keeps its folder (`closeApp: kept this failed test's profile at …mv-e2e-launch-…`); and five launches, each checked after `closeApp` (~0.4 s): no Electron process for that profile, and the folder still gone 4 s later. (One of the old-helper runs left a `mv-e2e-g1-shell-*` folder with files written at shutdown; the new helper's probe shows no such late writes. The probe-made folders were removed; older `mv-e2e-*` leftovers from runs before today are in `%TEMP%`, untouched.)
- **Task 2, Step 10 (relaunch audit):**
  - `app-protocol.test.js` settings migration (five launches): needs one profile → `profileDir` inside its `markerDir`; the app is closed in `finally` before `markerDir` goes.
  - `ml-retrain-skip.test.js` "a model-cache hit survives an app restart": needs the model cache its first launch wrote → every test of that describe gets a `profileDir` from `beforeEach` (the `beforeEach` launch cannot tell which test relaunches), removed in `afterEach`.
  - `similarity-sort.test.js` "an existing user's saved algorithm reaches the picker": needs the first launch's `localStorage` → `profileDir`, removed in `afterEach`.
  - Independent: `compare-mode.test.js:229` (closes the `beforeEach` app and reseeds); `modules.test.js:199` (stubs `app.relaunch`, state in `stateDir`) and `:279` (expects isolation); `app-protocol.test.js:153` and the other single-launch tests; `visual-evidence.test.js:263` (a page reload, not a relaunch; opt-in); `hash-parity.test.js` (`beforeAll` per describe, no relaunch reads). No test reads `%APPDATA%` or `userData` by path.
- **Task 2, Step 11:** full suite at one worker (background, 08:12–08:26, 1.44 GB free at the start: the user's load): **305 passed, 8 skipped, 13.5 min**, 0 failed; no `mv-e2e-launch-*` folder left in `%TEMP%`. (Not a timing comparison: Task 7 measures the profile's cost interleaved against the old helper.)
- **Task 3, Step 1 — the classification.** Every site was read; all but one are leak workarounds (state an earlier test or run left behind), so they go. A sweep (`localStorage.removeItem`, "shared", "across runs", "previous test", `resetShortcuts` across `tests/e2e/`) found two the plan did not list: `overlay-controls.test.js` and the `p1b-host.test.js` CLIP restore.

  | Site | Class | Change |
  |---|---|---|
  | `electron-app.js` `launchApp`'s `recentFolders` clear | leak (a run that crashed before `closeApp`) | removed |
  | `electron-app.js` `closeApp`'s four-key clear, with its unbounded `win.evaluate` | leak | removed |
  | `electron-app.js` migration-marker comment | comment | now: a fresh profile has no old store; the marker saves the work |
  | `compare-mode.test.js` `beforeEach` `customShortcuts` clear + shortcut reload; end-of-test clear (`:226`); `openInCompare`'s clear (`:615`) | leak | removed |
  | `keyboard-shortcuts.test.js` `beforeEach` clear + `resetShortcuts`; `afterEach` clear | leak | removed |
  | `rating.test.js` Settings-panel `beforeEach` folder-key clear and instance sync | leak | removed |
  | `clip-graceful-degradation.test.js` `enableClipFeatures` clear | leak | removed (the test now reads the real default) |
  | `rating-data-safety.test.js` member 6's four-key clear before the window closes itself | leak (`closeApp`'s clear could not reach a closed window) | removed |
  | `rating-safety.test.js` `sortAlgorithm` restore | leak | removed |
  | `overlay-controls.test.js` `resetShortcuts` in `finally` | leak | removed |
  | `p1b-host.test.js` CLIP restore in `finally`; `probeLegacyKey` removal | leak | removed |
  | `p1b-host.test.js` `setClip(true)` before the toggle | **in-launch precondition** | kept; comment now "Start from CLIP on (the default)" |
  | `app-protocol.test.js` migration: launch 1's merge-mark removal; the "leave the shared profile as it was" `finally` (and its `removeScript`, `appKeys`, `before`, `MERGED_KEY` import) | leak | removed; the close-before-remove stays |
  | `similarity-sort.test.js` P1b block: the two restores and the describe comment | leak | removed |
  | `ml-retrain-skip.test.js` shared-state comments | comment | rewritten for the per-test profile; `seedTrainingState`'s settings stay (CLIP off is not the default) |
- **Task 3, Step 3 — first full run stopped, not counted.** Started 08:28:54 with 2.35 GB free; at ~08:31 Claude Code stopped the background shell for low memory (2.56 GB free just after). 51 passed and none failed before the stop (through `hash-parity.test.js`'s first describe). The Playwright runner outlived the shell, and every later Electron launch failed to start (`0xC0000142`, STATUS_DLL_INIT_FAILED), so its "29 failed, 226 did not run" are the stop's fallout, not results. Per the harness, not restarted without the user's word.
- **Task 3, Step 3 — rerun as two foreground halves (the user's choice):** `--shard=1/2` 08:50–08:57 (1.98 GB free at start): 159 passed, 1 skipped; `--shard=2/2` 08:57–09:04 (2.2 GB free): 146 passed, 7 skipped. **305 passed, 8 skipped, 0 failed**, ~13.7 min in total. The tree also held Task 4's `closeApp` limit, so this run is Task 4's E2E check too (its two named files are in it).
- **Task 5, flake #4 (the Restart click), forced-order probe** (never committed): `main`'s window-close listeners removed and a click listener on `#modulesRestartBtn` calling `window.close()`, so the close lands while the click is in flight. Three ways of pressing, counted over runs at 1 worker (the first 20 without load, the rest under `cpu-load.mjs`, 4 threads):
  - `locator.click()` (today's): threw `locator.click: Target page, context or browser has been closed` — the flake's message — **2 of 70**;
  - `locator.click({ noWaitAfter: true })` (the plan's first remedy): threw **3 of 30** — so the close can overtake the press itself, not only the wait after it, and `noWaitAfter` only narrows the window; rejected;
  - `locator.evaluate((b) => setTimeout(() => b.click(), 0))`: **0 of 80**. The evaluate replies before the click runs, and the close's notice follows that reply on the same connection, so it cannot overtake it. (Chance of 0/80 at the click variants' pooled 5/100: about 1.6%.)
  The fix uses the third, after asserting the button visible and enabled (the checks the click made). Real test under load, `--repeat-each=10`: 10/10 passed.
- **Task 5, attempts for flakes #2, #3, #5** — at **2 workers**, not the plan's 4 (Claude's call: 2.2 GB free, and four apps would have left the user's busy machine about 0.5 GB; the flakes were all seen in one-worker pushes, so two workers plus the 4-thread CPU load is still more load than they had). None reproduced; no change to any of them:
  - **#2, the JXL poll** (`jxl-rendering.test.js` "plays an animated .jxl…"): 3 attempts × `--repeat-each=10` under the load: 30/30 passed (37–44 s an attempt).
  - **#3, the git `beforeAll`** (`tests/check-e2e-needed.test.js`): 3 whole `npx vitest run`s (the commit-time condition) under the load with an E2E shard running at 2 workers beside them: 3/3 green (89 files, 3870 passed); the gate's test file took 25.6, 24.5 and 21.7 s in total. The entry's remedy (a longer `hookTimeout`) is not applied: there are no failing timings to justify it.
  - **#5, the menu click** (`recent-folders.test.js` "while the menu is open a rating key…"): 3 attempts × 10 under the load: 30/30 passed (~29 s an attempt). Its one failure (31.1 s against the 30 s limit, on 2026-11-17) came in the pre-push run that was short of memory and took 21 minutes; that fits a starved machine better than a test fault, but it is not shown.
  - One side effect: the load-only E2E shard, killed once the attempts were done, left two `mv-e2e-launch-*` folders (killed mid-test, so no `closeApp`); removed.
- **Task 6:** `tests/worker-count.test.js` (21 rows) failed on the missing module, then passed once `tests/e2e/helpers/worker-count.js` existed (written during Task 2's background run; it is a new file nothing imported until this task). `playwright.config.js` sets `workers` from `pickWorkerCount` and prints one line from the runner only. Checked: `app-launch.test.js` → `E2E workers: free 2.0 GiB → 1 workers (top 1)`, 5 passed; `MV_E2E_WORKERS=2` with `zoom.test.js` → `E2E workers: MV_E2E_WORKERS=2 → 2 workers`, "Running 19 tests using 2 workers", 19 passed; `MV_E2E_WORKERS=abc` → `…; ignored MV_E2E_WORKERS="abc" (not a whole number ≥ 1)`.
- **Task 7, Step 1 — what else two launches could share** (spec § 7.2), every write in `tests/e2e/` read for its target: all go into a per-test `mkdtemp` folder (`createTempFixtureDir`, `mv-e2e-outside-`, `-apply-`, `-saved-`, `-recent-`, `-hashfix-`, …) or a folder the caller made (`hash-fixtures.js`). Two fixed paths, both opt-in and skipped in a normal run: `captureScreenshot`'s `docs/superpowers/specs/assets/` (the `visual-evidence.test.js` blocks need `*_EVIDENCE_STAGE`; one name per test, so never two writers) and the P1b store bench (`MV_P1B_BENCH_OUT`, a `Date.now()` name). `fixtures/generate.js` is run by hand, never by a test. Ports: `--remote-debugging-port=0`. Alt+F4: not registered in a hidden launch (G2). No test sets `showWindow: true`, touches the clipboard or registers a global shortcut. Logs and `userData`: per launch (Task 2). **No collision to fix.**
- **Task 7, Step 2 — the user's answer (2026-12-09, ~09:30, 1.9 GB free):** run the one-worker cost check now; the 2/3/4-worker timing and the bar wait until free memory is above the 2.5 GiB reserve (e.g. Monday, as WEEKLY planned). One PR after the bar.
- **Task 7, Steps 3–4 — the profile's cost at one worker** (09:36–10:28). Each run is the full suite minus `profile-isolation.test.js` (so old and new run the same 298 tests), as two foreground halves (`--shard=1/2`, `2/2`; the foreground is not stopped under low memory), `--workers=1`, under `cpu-load.mjs` (4 threads), with `mem-sample.ps1` summing the run's `electron.exe` working sets every 2 s. Old = the `../mv-g1-old` worktree at `d08f3d7`.

  | Run | Halves (s) | Total | Result | Peak app MiB | Lowest free MiB |
  |---|---|---|---|---|---|
  | round 1, old ×1 | 427 + 365 | **792 s** | 298 passed | 913 | 683 |
  | round 1, new ×1 | 417 + 359 | **776 s** | 298 passed | 763 | 1,144 |
  | round 2, new ×1 | 407 + 357 | **764 s** | 298 passed | 781 | 1,426 |
  | round 2, old ×1 | 405 + 360 | **765 s** | 297 passed, **1 failed** | 814 | 1,109 |

  Means: old 778.5 s, new 770 s — **the new helper is 1.1% faster, inside the 5% bound, so the pre-warmed code-cache fallback is not tried** (spec § 5.4). The machine carried the user's load throughout (683 MiB free at the lowest, during an old-helper run).
  The one failure, on the **old** helper: `app-protocol.test.js` "F12 opens DevTools" — DevTools opened, crashpad logged `not connected`, and the next `electronApp.evaluate` met a closed target ("Target page, context or browser has been closed"). Not in G1's flake list, and the test is the same on the branch → § 6 Future Improvements.
- **Task 7, Step 5 — per-copy memory:** the new helper's ×1 peak, 781 MiB, rounded up to **832 MiB**; set in `PER_COPY_BYTES` now (it changes nothing while `TOP_COUNT` is 1). The old helper peaked higher (913 MiB), likely the shared profile's larger stores; the formula serves the new helper, so its own peak is used (Claude's call).
- **Two side-agent notes (2026-12-09, after the cost check), both checked and accurate:** (1) the build ran on Opus 5.5, not the Sonnet this plan names under Model and Effort; not flagged at execution start (Claude's miss); recommended to the user: `/model` to Sonnet · high for what is left (Task 7's multi-worker runs, Task 8, Task 10). (2) Low memory stops long background runs: the multi-worker timing and bar runs finish under the 10-min foreground limit and run in the foreground; the exposure is **the push's own hook run** (one worker on a busy machine, ~13 min, one piece) → Task 10: recommended that the user runs `git push` from their own terminal. Disabling the low-memory stop is not recommended.
- **Task 7, Step 3 — side by side, partly measured** (the user: "try now", ~11:00; 2.24 GB free). Same harness as the ×1 runs, as whole runs (`--shard=1/1`; each under 10 min), new helper only. Claude's call: each higher count only after checking free memory, since a count that drives the machine into paging measures paging, not the count.

  | Run | Total | Result | Peak app MiB (summed) | Free at start → lowest |
  |---|---|---|---|---|
  | round 1, ×2 | **445 s** | 298 passed | 1,320 | 2.24 GB → 2,043 MiB |
  | round 1, ×3 | **347 s** | 298 passed | 1,909 | 3.55 GB → 969 MiB |
  | round 1, ×4 | not run: 3.24 GB free; a fourth app (~0.65 GB, plus its Playwright worker) would have left about nothing | | | |
  | round 2, ×2 | **481 s** | 298 passed | 1,277 | ~3.2 GB → 562 MiB (the user's load rose during it) |
  | round 2, ×3 and ×4 | not run: 2.56 GB free after round 2's ×2 | | | |

  So far: ×1 770 s (mean of two), ×2 463 s (mean of two, −40%), ×3 347 s (one run, −55%). Every run green. Per app, the summed Electron peak was ~640–660 MiB at ×2 and ×3, under the 832 MiB per-copy figure, which leaves room for each worker's own Playwright process.
- **Task 7, the rest (×3's second run, ×4's two, Steps 6–7) and Task 8: waiting** for about 4.5 GB free (×3 needs ~4 GB at its start to stay above ~1 GB; ×4 ~4.8 GB).
- **Re-aimed (the user, ~11:40): two workers on the busy machine** — spec § 2 decision 7. The user doubted that waiting for free memory is a real work scenario; Claude agreed (evidence in decision 7) and recommended the change; the user chose it. Also checked, a side agent's note (accurate): the count is chosen once at the start (spec § 7.1's known limit), and `PER_COPY_BYTES` counted only the Electron processes, not each worker's Playwright process. What changes:
  - ×3/×4 timing dropped; top count **2**.
  - The sampler also sums the run's Playwright `node.exe` processes; per-copy = the highest (Electron + Playwright) total per worker over the bar's ×2 runs, rounded up to 64 MiB.
  - Reserve **about 1 GiB** (from 2.5), set with that per-copy figure; a push then runs two workers from about reserve + per-copy free.
  - The bar (Task 8) runs at `MV_E2E_WORKERS=2` on the machine as it is, under the CPU load, foreground (each ~8 min).
  - The memory-held run checks that a starved machine (~1.5 GB free or less, by the new figures) prints one worker.
  - Docs that name 2.5 GiB change (`CLAUDE.md` § Build, `worker-count.js`).
- **Task 8 — the bar at two workers** (11:22–11:52; `ALLFILES=1`: the real suite, 313 tests; `MV_E2E_WORKERS=2`; `cpu-load.mjs` on; the sampler now also sums the run's Playwright `node.exe` processes).

  | Run | Time | Result | Peak MiB: Electron / Playwright / total | Free at start → lowest |
  |---|---|---|---|---|
  | bar 1 | 449 s | 305 passed, 8 skipped | 1,405 / 907 / 1,912 | 1,396 → 500 MiB |
  | bar 2 | 424 s | 305 passed, 8 skipped | 1,310 / 904 / 1,892 | 2,783 → 975 MiB |
  | bar 3 | 411 s | 305 passed, 8 skipped | 1,479 / 905 / 2,269 | 3,268 → 1,867 MiB |

  **Three green in a row.** Mean 428 s for the whole suite (the ×1 baseline, 770 s, ran 298 of these tests). Playwright's own processes peak near 900 MiB (the runner and two workers; the hash-parity tests build their image fixtures and a 256 MB buffer in the worker), which the Electron-only per-copy figure had missed (the side agent's point). **Per-copy = 2,269 / 2 = 1,135 → 1,152 MiB.**
  - **Planted failure** (`../mv-g1-old` switched to a throwaway branch `zz-planted` from `2356f48`, one commit adding `tests/e2e/zz-planted.test.js` with `expect(1).toBe(2)`; never pushed): `printf 'refs/heads/zz <HEAD> refs/heads/zz <origin/main>' | MV_E2E_WORKERS=2 SKIP=ratchet sh .husky/pre-push origin x` → the gate ran the suite (`E2E workers: MV_E2E_WORKERS=2 → 2 workers`), **1 failed** (the planted test), 305 passed, **hook exit 1**. Branch deleted; the worktree parked detached on the G1 head.
  - **Orphans and leftovers** (since the bar's start, 11:22:38): no `electron` process; no `mv-e2e-*` folder created in `%TEMP%`; nothing written under `%APPDATA%\Electron` (newest file 10:28, the old-helper runs).
  - **Overlap run: skipped** (the user): two suites starting together each see the same free memory and both take two workers (spec § 7.1's known limit); on this machine that is four apps on 2–3 GB free. Recorded for the 🔵 note.
  - **The reserve** (the user's choice of three, 2026-12-09): **0.5 GiB**. Shipped: `TOP_COUNT = 2`, `RESERVE_BYTES = 0.5 GiB`, `PER_COPY_BYTES = 1,152 MiB` → a second worker from 1.625 GiB (≈ 1.75 GB) free. Five new rows pin the shipped figures (free 1.0, 1.5, 1.7 GB → 1; 1.8, 3, 8 GB → 2): the two-worker rows failed with the old constants, then passed (27/27).
  - **Memory-held check** (Claude's call: on the machine's own load, not a holding script): at 1.64 GB free, `npx playwright test --list` printed `E2E workers: free 1.5 GiB → 1 workers (top 2)`; one-worker runs pass (Task 3, Task 7).
  - `CLAUDE.md` § Build now says a second worker from about 1.75 GB free (75,304 bytes).
- **Cleanup:** the `../mv-g1-old` worktree removed (junction scan: none; `git worktree remove` hit "Permission denied" as on earlier tasks, so the folder and `.git/worktrees/mv-g1-old` were removed with `Remove-Item -Force`, then `git worktree prune`). The memory-check timer cancelled.
- **Task 10, Step 1:** `npx vitest run` → 89 files, **3,876 passed**, 1 skipped (baseline 88 / 3,837 / 1); `npm run lint` → 0 errors, 2 warnings, both in files this branch does not touch (`tests/media-viewer-utils.test.js`, `tests/ml-model.test.js`); `npm run format:check` → 10 files, all in the git-ignored local `CLAUDE-SECURITY-*` scan folders; `check-docs-index` clean.
- **Task 10, Step 2 — the push** (the user: "Push from this session"; 12:42–12:49): the hook's ratchet passed (both counts at their ceilings, unchanged), the gate ran E2E, `E2E workers: free 3.0 GiB → 2 workers (top 2)`, **305 passed in 6.4 min** (the whole push 6.6 min, against ~12–13 min at one worker). `origin/g1-e2e-side-by-side` = `8ff115e`; `git log origin/main..origin/g1-e2e-side-by-side` lists exactly this branch's 15 commits, all the user's identity.
- **Task 10, Step 3:** PR **#5** opened (https://github.com/GoodAlex223/media-viewer-public/pull/5). Claude Code is 2.1.340 (≥ 2.1.333, the `REVIEW.md` trial's floor). Diff: 28 files, +1,206 / −273; code and tests alone 20 files, +572 / −267. The review level is asked next, with that size (WEEKLY: `xhigh` planned; the trial runs the review twice on one commit, in a separate session). **The user: `xhigh`.**
- **Added before the review: the runner marker** (the user's choice, after a side agent's note that two pushes starting together could each take two workers with the lower reserve — checked: true, at about 4.5 GB for four apps; the note's 1 GB reserve and 0.8 GB a worker were the older figures). New `tests/e2e/helpers/run-marker.js`: each run's runner writes `%TEMP%\mv-e2e-run-<pid>.json` and removes it on exit; a run that starts while another's process is alive takes one worker (`pickWorkerCount({ otherRuns })`); a dead run's marker is ignored and removed; `MV_E2E_WORKERS` still wins. Unit: 3 `worker-count` rows (the live-run row failed first) and 5 `run-marker` rows (failed first: no module) → 35/35. Real check: a `zoom.test.js` run started (`→ 2 workers`, its marker present), a second run during it printed `E2E workers: another E2E run is live → 1 workers (free 2.1 GiB)`, and the marker was gone after the first ended; a planted marker for a dead pid 999999 was ignored (`→ 2 workers`) and removed. Two starts within the same instant can still both take two.
- **Pushed `e6f4ca4`** to PR #5 (13:21–13:28): `E2E workers: free 1.9 GiB → 2 workers (top 2)`, 305 passed in 6.5 min; 17 commits on the branch, all the user's identity; PR body updated (through the REST API: `gh pr edit` failed on the Projects-classic GraphQL deprecation).
- **Review next, in a separate session, at `xhigh`, as the `REVIEW.md` trial's first vehicle** (BACKLOG 🟤 [2026-12-08] steps 2–6): the reviewed commit is **`e6f4ca4`**; `origin/main` has no `REVIEW.md`. This log entry stays local until the reviews are done, so the PR head does not move between them.
- **Trial review 1 (step 2, no `REVIEW.md`; review session, 2026-12-09)**: `/code-review xhigh 5` on `e6f4ca4`, forked (312k tokens, 62 tool uses, 12.9 min); `origin/main` (`d08f3d7`) has no `REVIEW.md`; Claude Code 2.1.340. **4 candidates, each checked first-hand at its coordinates: 4 confirmed, 0 refuted** (the bar's counting: an overstated severity or a wrong detail still counts as confirmed). None is fixed yet: the trial reviews one commit twice, so fixes wait for review 2.
  1. `tests/e2e/profile-isolation.test.js:125`: the error-box test pushes to `global.__mvHiddenErrorBoxes`, which main creates only for a hidden window (`main.js:47-48`; `main/window-mode.js:27,33`). Under `MV_E2E_SHOW_WINDOWS=1` it throws a TypeError, so the test fails and the push is refused. `window-hidden.test.js:19` skips for this same reason. **Confirmed.**
  2. `tests/e2e/helpers/electron-app.js:225`: on a launch with `profileDir`, closeApp's "kept this failed test's profile at …" and its error-box message ("The session log in … has the details") name `launchDir`, which holds no profile and no log there. The log is in `profileDir\logs` (`main.js:290`, `logger.init(app.getPath('logs'))`), and every caller removes `profileDir` with no check: all 5 `ml-retrain-skip` tests, the similarity relaunch test and the migration test. A failing test's log is gone, and the printed path misleads. **Confirmed**, with one wrong detail: § 5.1's keep rule covers closeApp's own profile and leaves a caller-owned one to the caller, so this is not that promise broken.
  3. `tests/e2e/ml-retrain-skip.test.js:115` (also `similarity-sort.test.js:402`, `app-protocol.test.js:313`, `profile-isolation.test.js:91,117`): `rm(profileDir, … maxRetries: 10)` throws once its retries run out, while `removeLaunchDir` warns so that "the test's own result stands". A throw fails a passing test, and in `app-protocol`'s `finally` it replaces the body's own error. **Confirmed** as the code's behaviour. Severity overstated: the trigger, a hold longer than the ~5.5 s of retries, is unmeasured, and Task 2 Step 9's probe found each folder gone after ~0.4 s. "crashpad" is a wrong detail: main starts no `crashReporter`.
  4. `tests/e2e/helpers/run-marker.js:39`: a run killed before `exit` (taskkill /F, a reboot) can leave a marker whose pid Windows gives to a long-lived process. That marker counts as a live run on every later run and is never removed; `startedAt` is written (`:55`) and never read. **Confirmed.** Severity overstated: the run fails toward one worker, prints why every time, and `MV_E2E_WORKERS` overrides it. Its hedged "also check" holds too: Playwright's UI-mode server loads the config in its own process (`node_modules/playwright/lib/runner/testServer.js:226`, `loadConfig`), so it counts as a runner and holds a marker while it is open.
  - Not a candidate (this session's own read, outside the count): `shouldKeepProfile`'s `info.status === undefined` branch never runs. Playwright 1.58.2 starts every test at `status = "passed"` (`node_modules/playwright/lib/worker/testInfo.js:71`), so the comment "Inside a test body the status is not set yet" is wrong; only a `test.fail()` test changes (its profile would be kept mid-body). Also removed a stray fragment that ended the entry above ("for free memory above the reserve (the user's answer above).").
  - Posted (the user's request) as one top-level comment on PR #5, `issuecomment-7551332793`: the 4 findings with their corrections, Held back (the two items above), the checks and their outcomes, and the run's limit (15, not hit). Reviewer session `446172775934`.
  - Reading the bar ahead: with 0 refuted here, review 2 cannot refute 4 fewer, so this vehicle cannot read `keep`. It counts toward the two-vehicle totals, as the bar says.
  - Same input for review 2: review 1's transcript shows no read of PR comments or of the plan, and the skill's prompt reads the diff with `gh pr diff 5` only. For review 2 the checkout was put back to `462ddd9`, clean (this log parked in the scratchpad), and no memory was written about the findings.
- **Trial step 3**: PR **#6** put a root `REVIEW.md` on `main` with the two rules alone (the docs' evidence rule and the reachability rule), merged by the user's go as `771ea71`. `git fetch`, and `git remote set-head origin --auto` (the local `origin/HEAD` was unset).
- **Trial review 2 (step 4, with `REVIEW.md`)**: `/code-review xhigh 5` on `e6f4ca4`, forked (356k tokens, 84 tool uses, 16.9 min). Its prompt is review 1's word for word plus one `## REVIEW.md` section that reads the file with `git show 771ea71…:REVIEW.md`, and its reply opens "Followed REVIEW.md from the default branch at 771ea71fbd61." Its transcript shows no read of PR comments; it grepped the plan in the checkout (the clean `462ddd9` copy). **2 candidates, each checked first-hand: 2 confirmed, 0 refuted.** Both repeat review 1's findings, with every cited line checked: #1 `profile-isolation.test.js:125` (also `launch-env.js:36-41`, `electron-app.js:128`, `.husky/pre-push:19`, `window-hidden.test.js:16-19`) and #4 `run-marker.js:39` (also `playwright.config.js:14,17`, `worker-count.js:51`, `run-marker.js:15-22,24-26,55`, plan line 25; its "closing its console window" is consistent with the code: `node_modules/playwright/lib`, the runner's package, has no `SIGHUP` handler; the `playwright-core` hits are browser launches, which run in the workers). Review 1's #2 (the `profileDir` log) and #3 (the caller-side `rm`) were not reported. One run cannot say whether `REVIEW.md` or run-to-run variance dropped them.
- **Trial step 5, the bar on the first vehicle**: without `REVIEW.md` 4 candidates (4 confirmed, 0 refuted); with it 2 (2 confirmed, 0 refuted); the reviews average 3 candidates, so the margins are 4. `keep` needs at least 4 fewer refuted and at most 1 fewer confirmed: here 0 fewer refuted and 2 fewer confirmed. **The bar reads "a second vehicle, no verdict yet".** Step 6: PR **#7** (`f971dbe`, a revert of `771ea71`) takes the file off `main`, opened and waiting for the user's merge go; then `git fetch`. The second vehicle is the next code PR after #5, repeating steps 2–6. The outcome lands in REVIEW-QUEUE § 5 when the trial ends.
- **Trial step 6 and the outcome (2026-12-10)**: PR #7 squash-merged as `c6a134c`; after `git fetch`, `REVIEW.md` is absent from `origin/main`, and `origin/HEAD` points at `origin/main`. **Outcome `drop`, by the user's ruling, ahead of the bar.** Read with the bar as set, this vehicle meant "a second vehicle, no verdict yet"; the ruling follows the first vehicle's numbers instead: the review with `REVIEW.md` refuted as many candidates as the one without (0 and 0), the bar's `drop` condition on both vehicles' totals, and it lost 2 confirmed findings (#2 and #3). By the reviewer session's estimate, a second vehicle would read `keep` on the totals about 1–2% of the time if the file has no effect, and about 10–15% even with a strong one; ending now saves about 330k tokens of extra review. Recorded on `main` in `13fa32b`: a REVIEW-QUEUE § 5 read-out row (the 2026-12-08 row stays frozen, as for every read-out since 2026-10) and a stocktake update (outstanding trials 2 → 1); the BACKLOG 🟤 [2026-12-08] entry checked off; WEEKLY's three "second vehicle" lines for G2 corrected.
- **PR #5's fixes** (one round, after both trial reviews; the reviewer session's own messages read too, `d48467b7…jsonl`: nothing in them beyond the comment except the trial's state, PR #7 and the trial's stop-or-continue question, both the user's). Each finding checked first-hand before fixing: 4 of 4 hold.
  1. **Shown windows** (`profile-isolation.test.js`): ran RED with `MV_E2E_SHOW_WINDOWS=1` (TypeError at `:125`); both error-box tests now skip there, as `window-hidden.test.js` does → `2 skipped` under the same variable.
  2. **A caller-owned profile's log** (`electron-app.js`): new export `removeProfileDir(dir)`: kept, with its path printed, when the test failed or main recorded an error box on a profile in it (a set filled by `closeApp`, since `closeApp`'s throw fails the test only after the caller's cleanup has run); otherwise removed. `closeApp` now removes the launch folder of a caller-owned profile (no log in it) and its error names the profile (`The session log under <profile>`). RED: a new test's `rejects.toThrow(profileDir)` failed on the old message. Callers switched: `ml-retrain-skip` and `similarity-sort` (`afterEach`), `app-protocol`'s migration test and `profile-isolation`'s tests (cleanup moved from the test body's `finally` to `afterEach`).
  3. **A throw from the caller's removal**: `removeProfileDir` removes through the helper's warn-not-throw path. Trigger measured first: a folder that is the process's working directory makes `rm(…, maxRetries: 10)` throw `EBUSY` after 5.6 s. New test: `removeProfileDir` on such a folder resolves, warns with its path, and leaves it.
  4. **A stale run marker** (`run-marker.js`): a marker older than `MAX_RUN_AGE_MS` = 30 min (more than twice the longest full run, about 13 min at one worker) is ignored and removed, live process id or not. The age is the file's own time, not `startedAt`: a marker read mid-write still has one. 3 unit rows, RED on the missing export. **UI mode not fixed** (the review's "consider"): this project runs E2E from the hooks and the CLI, the bound now caps a UI session's marker at 30 min, and `MV_E2E_WORKERS` overrides → § 6.
  - **Held back, the status comment** (`launch-env.js`): Playwright's status starts at `'passed'` (`testInfo.js:71`) and changes only once the body or a hook has thrown (`expect.js:239-242`: a hard `expect` throws, it does not set the status). The dead `status === undefined` branch and its unit row are gone; a row pins a `test.fail()` body's mid-body keep; the comment says what really happens.
  - **Found while checking that comment, fixed with the user's go (same-class neighbour, asked once)**: a close in a test body's `finally` runs while the status still reads `'passed'`, so a failed test's profile was removed. Probe (a scratch file, deleted): two deliberately failing tests; the body-`finally` close printed status `passed` and kept nothing, the `afterEach` close kept its profile. `app-protocol`'s encoded-folder test moved to `afterEach` with the migration test (`testDirs`). Not a gap: `hash-parity`'s `afterAll` closes, since Playwright runs `afterAll` inside the last test's run with its `test.info()` (`workerMain.js:279,353,377`), which reads `failed` after a failure.
  - Docs: `CLAUDE.md` helpers bullet (close and remove in `afterEach`; `removeProfileDir`), `new-e2e-test` skill, spec § 5.1 (an "added after PR #5's review" sentence).
  - Checks: unit 90 files, 3,887 passed, 1 skipped; E2E on the four changed files 35 passed; `app-protocol` alone 6 passed + "F12 opens DevTools" failed once and passed on rerun (§ 6); no `mv-e2e-launch-*`, `mv-e2e-g1-*`, `mv-e2e-migration-*` or `mv-e2e-run-*` left after the runs (the RED runs' kept folders removed by hand).
- **2026-12-10, the user's calls on the merge**: the review session checks the fix round before PR #5 merges (the range since the reviewed head, `e6f4ca4..5956669`: `462ddd9` docs, `0f7a419` fixes, `5956669` docs); PR #7 stays open for now, so `origin/main` (`771ea71`) still has `REVIEW.md` and a forked `/code-review` of this round reads it. _Superseded the same day_: PR #7 merged (`c6a134c`) and the trial ended `drop` (entry above), so this round's review runs without `REVIEW.md`.
- **Review round 2** (2026-12-10, the reviewer session's own check, no forked run): issuecomment-7571032591, "No issues found", every round-1 response accepted or resolved. Its 5 held-back notes, each checked first-hand: 4 recorded in § 6 (the "has thrown" wording, `app-protocol`'s `afterEach` without `try`/`finally`, run-marker leftovers, the "kept" message's wording), 1 already fixed in this local copy (the F12 entry's worker count). Two remarks only in its own messages (`d48467b7…jsonl`): PR #6/#7's head branches still on the remote, and an optional forked review (about 300–350k tokens), both the user's calls. Response: issuecomment-7571254582 (gated on head `5956669` and 3 comments). The PR watcher was stopped by Claude Code on low memory (nothing seen before it stopped) and is not restarted; no keep-warm timer (the user's word).
- **Task 9 (docs), done before Tasks 7–8** (Claude's call: no sentence names the top count, so none changes with the measurements). Preflight hits and what each became:
  - `CLAUDE.md:114` "workers:1, fullyParallel:false (Electron can't parallelize)" → workers from free memory, files side by side, each file's tests in order.
  - `CLAUDE.md:45` logger line "E2E (app name "Electron") → %APPDATA%\Electron\logs" → "E2E → each launch's temp profile".
  - `CLAUDE.md:118` helpers bullet: the per-launch profile, `profileDir`, a failed test's kept profile, `sessionLogPath`; "`closeApp` also clears `recentFolders`, and `launchApp` clears it at start" removed.
  - `CLAUDE.md` § Build: one `MV_E2E_WORKERS` paragraph beside `MV_USER_DATA_DIR`'s. `CLAUDE.md`: 74,627 → **75,274 bytes** (warning at 85,000).
  - `.claude/rules/modules.md` E2E bullet "the logs folder is shared with every other launch" (outside the preflight's pattern; found reading for Task 1) → read `sessionLogPath`, never the newest file, and why.
  - `.claude/skills/run-media-viewer/SKILL.md:95` "the E2E suite's `%APPDATA%\Electron`" → `%APPDATA%\Electron`, the suite's shared profile only before G1.
  - `.claude/skills/new-e2e-test/SKILL.md` checklist "Works with `workers: 1`" → runs side by side (own temp folders, no fixed path, nothing from another test); one Lifecycle bullet on the profile, `profileDir` and `sessionLogPath`.
  - The comments in `electron-app.js` and `launch-env.js` changed with their code (Tasks 2–3).
- **Task 4, Steps 1–3:** three `raceWithTimeout` rows (fake timers: the fallback at 3000 ms and not at 2999; a 10 ms win; a rejection → the fallback; no timer left) failed on the missing export, then passed (33/33). `closeApp` reads the error boxes through `raceWithTimeout(…, ERROR_BOX_READ_TIMEOUT_MS = 3_000, [])`.

---

## 5. Key Discoveries

- (2026-12-09, brainstorming) A session log started in the same second as the one before it is named `…-2.log`, which sorts before `….log`; "newest by name" then returns the earlier launch's log (`logger.js:33-36`, `rating-data-safety.test.js:404-408`).
- (2026-12-09) A shell with `MV_USER_DATA_DIR` set passes it to every E2E launch today (`launch-env.js:13` does not own it).
- (2026-12-09) Only `hash-parity.test.js` shares an app across tests (`beforeAll`); every other file launches per test.

---

## 6. Future Improvements

### Enhancement Ideas

- 🟤 **`app-protocol.test.js` "F12 opens DevTools" failed once on a one-worker run under load** (2026-12-09, Task 7 round 2, the old helper at `d08f3d7`, 1.1 GB free at the lowest): DevTools opened, crashpad logged `not connected`, and the next `electronApp.evaluate` (closing DevTools) met a closed target. Same test on the branch. Cause not shown: the app may have gone down when DevTools opened under memory pressure. Not G1's to fix (not in its flake list); file at closeout. **Second failure** (2026-12-09 17:45, the branch's helper, `app-protocol.test.js` alone: one worker, so one app at a time, since a file's tests share a worker; 2.8 GB free at start): passed on rerun; its kept profile (the keep rule's first real use) held a session log with a normal start and no error, and the run's error text was not captured, so the cause is not shown. Then 20 repeats of the test alone (`--repeat-each=20`, two workers, so two apps side by side, 2.9 GB free): 20 passed. On the branch's helper it also passed in all 6 full runs (the 3 bar runs and the 3 pushes): 1 failure in about 30 runs of it, neither low memory nor a second app needed. **The user's ruling (2026-12-09, after a side agent's note that it can still refuse a push): file it for later**; PR #5 does not wait for it.
- 🟤 **The run marker counts Playwright's UI mode as a run** (PR #5 review #4's "consider"): the UI-mode server loads the config in its own process (`node_modules/playwright/lib/runner/testServer.js:226`), with no `TEST_WORKER_INDEX`, so it writes a marker while open and other runs take one worker, for at most 30 min now (`MAX_RUN_AGE_MS`). Not fixed: this project runs E2E from the hooks and the CLI; telling a UI session apart needs a check of how it is started.
- 🟤 **Old E2E temp folders in `%TEMP%`**: 20 `mv-e2e-*` folders from 2026-11-26 to 2026-12-09 09:22, all from before this round: 12 `mv-e2e-grants-*` (the helper's grant folders before G1), 2 `mv-e2e-hashfix-*` and 6 fixture folders; the last three are from the stopped background run of 2026-12-09 morning. Not removed here: a one-time sweep, or the user's.
- 🟤 **"The status changes only once the body or a hook has thrown" misses soft failures and timeouts** (PR #5 round-2 review, held back; checked first-hand): a failed `expect.soft` sets the status mid-body without a throw (`node_modules/playwright/lib/matchers/expect.js:239-240` → `testInfo.js:295-297`, `_failWithError`), and a timeout sets `timedOut` the same way. The sentence, or its short form, is in `tests/e2e/helpers/launch-env.js:46`, `CLAUDE.md:120` ("in the body Playwright has not recorded a failure yet"), `.claude/skills/new-e2e-test/SKILL.md:65`, the spec's § 5.1, and the header comments of `tests/e2e/app-protocol.test.js:40` and `tests/e2e/profile-isolation.test.js:20`. Comment-only, and the error is toward keeping: a close after a soft failure keeps the profile, and the rule (close and remove in `afterEach`) stays right. The `CLAUDE.md` line can go with Cleanup Week #7's `CLAUDE.md` audit (WEEKLY G3).
- 🟤 **`app-protocol.test.js`'s `afterEach` has no `try`/`finally`** (PR #5 round-2 review, held back; checked first-hand, `:43-55`): when `closeApp` throws on an error box, the `testDirs` loop (new in PR #5), the `tmpFixtures` cleanup and the `electronApp = undefined` reset (both older, `d08f3d7:40-49`) are skipped, so the failing test's folders go to the next test's `afterEach`, under that test's status, or stay in `%TEMP%` after the file's last test. No log is lost: a caller-owned profile with an error box is kept through `profilesWithErrorBox`. `profile-isolation.test.js:23-35` and `similarity-sort.test.js` already use `try`/`finally`. Reached only on a failing run.
- 🟤 **Run-marker leftovers** (PR #5 round-2 review, held back; checked first-hand): `startedAt` in the marker (`tests/e2e/helpers/run-marker.js:67`) is written and never read, as it was from the start (`e6f4ca4:55`); the age comes from the file's time. `tests/run-marker.test.js:51-52` checks `MAX_RUN_AGE_MS` against its own value and tests no behaviour.
- 🟤 **`removeProfileDir`'s "kept" message calls every folder a profile** (PR #5 round-2 review, held back; checked first-hand): `tests/e2e/helpers/electron-app.js:187`; `app-protocol.test.js:160-161` passes it a media folder (the encoded-name test's). Wording only.

### Spawned Tasks

None yet.

---

## 7. Testing

### Test Plan

Unit: `tests/launch-env.test.js` (new rows), `tests/worker-count.test.js` (new). E2E: `tests/e2e/profile-isolation.test.js` (new), member 7 and the CSP test on their own log, flake fixes each 10/10 under load, three full runs in a row at the top count, a planted failure.

### Test Results

- **Unit**: 88 files, 3,837 passed, 1 skipped on `main` at `d08f3d7` → 90 files, 3,887 passed, 1 skipped at `5956669` (+50: `launch-env`, `worker-count`, `run-marker`).
- **E2E**: 306 tests in 35 files → 315 (307 passed, 8 skipped at the last push). One worker, profile's cost: new helper 770 s against the old 778.5 s, a mean of two interleaved runs each (−1.1%). Two workers: the bar's three full runs green in a row under load, 411–449 s; the pushes ran the whole suite in 6.4–6.5 min against about 12–13 min at one worker. A planted failing assertion still failed the hook at two workers.
- **Flakes**: #1 (member 7) and the CSP test read their own launch's log, after a probe showed the same-second naming fire; #4 (the Restart click) fixed after a forced-order probe (2 of 70 and 3 of 30 for the two click forms, 0 of 80 for the fix); #2, #3 and #5 did not reproduce under load (30/30, 3/3, 30/30). One flake outside the list, "F12 opens DevTools", is filed (§ 6).

---

## 8. Review

- **Round 1** (the `REVIEW.md` trial's first review, `/code-review xhigh 5` forked, on `e6f4ca4`): issuecomment-7551332793, 4 findings, each checked first-hand here: 4 hold. All fixed in `0f7a419` (shown windows; a caller-owned profile's log, through the new `removeProfileDir`; a throw from the caller's removal; a stale run marker), with the held-back status comment and a same-kind neighbour (closes in a test body's `finally`, moved to `afterEach`, the user's go). UI mode's half of #4 recorded (§ 6). Response: issuecomment-7557098051. The trial's second review of the same commit (with `REVIEW.md`) posted 2 candidates, both repeats of #1 and #4 (§ 4).
- **Round 2** (the user's call: the fixes checked before merge; the reviewer session's own read of `e6f4ca4..5956669`, no forked run): issuecomment-7571032591, "No issues found", every round-1 response accepted or resolved. Its 5 held-back notes, each checked first-hand: 4 recorded, not fixed (§ 6), and 1 (the F12 entry's worker count) already fixed in this copy. Response: issuecomment-7571254582.
- **Merged** 2026-12-10 on the user's word: `gh pr merge 5 --merge`, pinned to head `5956669` → `4861a54`. The `REVIEW.md` trial ended `drop` the same day by the user's ruling (§ 4; recorded on `main` in `13fa32b`).

---

## 9. Closeout Artifacts

Closeout on `main` after the merge `4861a54` (2026-12-10):
- **Extract**: § 6's seven 🟤 items → BACKLOG 🟤 `### [2026-12-10] From: G1 closeout` (the F12 flake, the UI-mode marker, old `%TEMP%` folders, and the four notes review round 2 held back). TODO: nothing.
- **Transition**: BACKLOG 🟤 [2026-09-21] "E2E `launchApp()` sets no `userDataDir`…", 🟤 [2026-10-05] "Isolate E2E runs' `userData` explicitly", 🟤 [2026-12-07] "`rating-data-safety.test.js` member 7…", 🟤 [2026-11-17] "Two E2E tests flaked under load…" and 🟤 [2026-12-07] "`closeApp`'s error-box read has no time limit" checked off; 🔵 [2026-10-26] "Cut the pre-push E2E gate's cost…" gets a dated note (option 2 shipped; options 3–4 stay). WEEKLY G1 `✅ 4861a54`, its four members and both Daily-Schedule rows. DONE.md entry. TODO: stamp only.
- **Archive**: this plan → `docs/archive/plans/` (`git mv`), its WEEKLY link re-pointed; `docs/README.md` (archived-plans row, the spec's row) and `docs/planning/plans/README.md` re-indexed.
- **Workspace**: `.superpowers/sdd/2026-12-09_g1-e2e-side-by-side/` deleted.
