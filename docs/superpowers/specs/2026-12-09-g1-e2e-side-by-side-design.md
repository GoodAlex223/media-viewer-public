# G1: E2E on one profile per launch, then side by side

**Status**: Draft, 2026-12-09. Agreed in chat section by section ("looks right" to each). A builder check raised seven questions, each checked against the code and the records: six are settled as my calls (§ 10, calls 1, 5 and 11–14), and two leads in § 6 were corrected. The seventh, a free-memory floor, went back to the user. Their answer (1–1.5 GB free under heavy load, below any fixed floor) led to decision 3: the count is sized to the memory free at each push. **Approved by the user, 2026-12-09** ("looks right"), with the calls in § 10 for them to check while reading.
**Branch**: `g1-e2e-side-by-side`, to be cut from `main` at `d08f3d7`.
**Scheduled**: [WEEKLY.md](../../planning/WEEKLY.md) G1 (Cleanup Week #7, 5 SP; started early Wed–Fri Dec 9–11 by user ruling, the spike's runs Mon Dec 14). The week's challenge.
**Origin**: BACKLOG 🟤 [2026-09-21] "E2E `launchApp()` sets no `userDataDir`…" and its twin 🟤 [2026-10-05] "Isolate E2E runs' `userData` explicitly"; 🟤 [2026-12-07] "`rating-data-safety.test.js` member 7 fails in some whole-suite runs"; 🟤 [2026-11-17] "Two E2E tests flaked under load on a pre-push run" (with its 2026-11-17 and 2026-11-22 notes); 🟤 [2026-12-07] "`closeApp`'s error-box read has no time limit"; 🔵 [2026-10-26] "Cut the pre-push E2E gate's cost…", option 2.

---

## 1. Intent

The pre-push E2E run takes about 12 minutes (306 tests in 35 files at one worker, 2026-12-09) on every push that touches app code. The user, asked what the wait gets in the way of: "that many tests and time in tests may prevent Claude from working". A session that pushes sits on the push until the suite ends. The windows were the other half of the complaint, and G2 (public PR #3, merge `6cb8182`) hid them, so this group is about time only.

The test count is not the problem and is not to be cut: it grows with the app, and each test guards something (the user agreed, 2026-12-09). The cost is per test: each one launches its own app, about 2–3 s. So the wait grows in step with the count, and running tests side by side attacks exactly that.

"Steadier" is part of "faster": a test that fails for no real reason costs the whole run again. So the flakes that load trips are fixed (or shown not to reproduce) before tests run side by side, and side by side adds load.

## 2. Decisions (the user's)

In chat, 2026-12-09:
1. **The goal is a shorter push with no loss of protection**: the same tests run, and a real failure still stops the push.
2. **The machine is usually busy while a push runs** ("usually yes": the user's own heavy work, or other Claude sessions). So the worker count is chosen for a busy machine, not for the fastest time the machine allows, and the adoption runs are measured under load.
3. **The count is sized to the memory free at each push** ("looks right", on the proposal). Under heavy load the machine has only 1–1.5 GB free (the user), below any fixed floor, even at today's one worker, so no fixed count suits both a busy and a calm machine (§ 7.1).

Earlier rulings this design keeps:
4. **The adoption bar** (2026-11-18, restated in WEEKLY G1): three full-suite runs in a row green at the chosen count, and a planted failing assertion still fails under it. Failing the bar leaves `workers: 1`, and the measured reason goes in the 🔵 entry.
5. **The per-launch profile ships whether or not side by side is adopted** (WEEKLY G1, approved at the 2026-12-09 planning pass).
6. **Fewer tests, one app shared across tests (option 3) and CI (option 4) are not this group** (WEEKLY G1).

Added during execution, 2026-12-09:
7. **Aim at two workers on the busy machine** (the user, on Claude's recommendation, after the first timing runs: "I am not sure that waiting on free memory is a real work scenario"). Evidence: one-worker runs alone fell to 683 MB free on the user's load; two workers ran green twice under that load (445 s and 481 s against 770 s, lowest 562 MB free); and the 2.5 GB reserve came from Claude Code stopping a *background* shell, while the push runs from the user's own terminal, where nothing stops it. So the reserve is lowered (to about 1 GB, after the per-worker cost is measured with each worker's test-runner process included), only a starved machine drops to one worker, the top count is 2 for now, and the bar runs at two workers on the machine as it is. Three or more workers are not pursued in G1: they only help a calm machine. **Then measured and set** (the user's choices, 2026-12-09): one worker costs up to 1.13 GiB with its Playwright process, so per-copy is 1,152 MiB; the reserve is **0.5 GiB** (offered 0.25, 0.5 or 1 GiB with the free memory each implies), so a push takes its second worker from about 1.75 GB free; the overlap run (§ 7.4 item 4) is skipped on this machine and its limit recorded.

## 3. Goals, non-goals, anti-goals

**Goals**
- Every E2E launch runs on its own temp profile, so no localStorage, grant, log or Chromium state passes between tests, between runs, or between two suites running at once (two sessions pushing at the same time).
- The four load flakes, and the fifth from the same entry, are each reproduced and fixed, or their non-reproduction is recorded.
- `closeApp` can no longer hang on a main that does not answer.
- The full suite runs at more than one worker, if a count passes the bar, and the push's wall time drops accordingly.

**Non-goals**
- Cutting, merging or skipping tests; sharing one app across tests (option 3); CI (option 4).
- Changing what the pre-push gate decides to run (`scripts/check-e2e-needed.js`).
- Speeding up a single test's launch.

**Anti-goals** (failure even if it "works")
- A faster suite that fails at random now and then. That is worse than today: every random failure costs a rerun and teaches everyone to shrug at red.
- A flake "fixed" by a retry, or by a timeout raised without first seeing why it fails. `retries` stays 0 for local runs.
- A worker count that makes the machine sluggish for the user's own work during a push.
- A test that passes because the profile change removed the state it was checking.

## 4. Constraints

- Windows only (user ruling 2026-11-11). Measured 2026-12-09: 16 logical CPUs, 15.2 GB RAM, 5.9 GB free at the time. **Memory, not cores, is the likely limit**: one past flake run was short of memory and took 21 min instead of 11 (🟤 [2026-11-17]).
- Playwright `^1.58.2` with the Electron 30+ wrapper (`electron-wrapper.cmd`, `rdp-preload.cjs`); `--remote-debugging-port=0` picks a free port per launch.
- `main.js:106-108` already honours `MV_USER_DATA_DIR` (set before `ready`, so Chromium's storage follows it).
- The pre-push hook runs `npx playwright test` (`.husky/pre-push:19`); the pre-commit hook runs Vitest. `SKIP=e2e` already skips the suite for one push.
- Safety: the suite is a gate. Every change ships with evidence that a real failure still fails (the planted assertion, § 7.4).
- Mutations and planted failures happen in a copy or a worktree, never in the shared checkout. A fresh worktree needs `npm ci` before its first commit, and `git worktree remove` on this machine leaves files behind: scan for junctions, then delete the rest.
- No user file names or real media anywhere (fixtures are generated).
- `media-viewer.js` and `core/` are not touched, so the line ceilings do not apply.

## 5. One profile per launch

### 5.1 Behaviour

- `launchApp()` creates a fresh temp folder per launch and passes it as `MV_USER_DATA_DIR`. It is set **after** the test's `env` and is added to `LAUNCH_OWNED_ENV` (`tests/e2e/helpers/launch-env.js`), so neither the shell nor a test's `env` can replace it.
  - Found 2026-12-09: today a shell with `MV_USER_DATA_DIR` set (the documented way to run the real app on a copy of the user's profile) passes it to every E2E launch, so a push from that shell would run the suite on the profile copy. This change closes that too.
- **Relaunch tests own their profile.** `launchApp({ profileDir })` uses a folder the caller made. The caller removes it and can launch again on it, as `stateDir` works today. Every test whose later launch must see what an earlier launch wrote uses it. The settings-migration test in `app-protocol.test.js` (five launches on one profile) is one; the builder audits all 13 files that launch more than once (§ 9).
- **`closeApp()` removes the launch's own profile**, except when the test that used it failed: then it stays, and its path is printed, so the session log can be read. A caller-owned `profileDir` is never removed by `closeApp`. Added after PR #5's review: the caller removes it with `removeProfileDir`, which keeps it by the same rule (and after an error box on it), and a close or removal that must keep a failed test's folder runs in `afterEach`, since inside the test body Playwright has not recorded the failure yet.
- **The session log moves with the profile, or the change says why not.** Whether `app.getPath('logs')` lands inside a moved `userData` on Windows is measured on a real launch, not assumed (Electron computes the logs path lazily, which suggests it follows). If it does not follow, main's `MV_USER_DATA_DIR` block also sets the logs path inside the profile. That changes where a manual profile-copy run writes its logs (into the copy), which is where they belong (§ 10, call 8).

### 5.2 What the profile makes redundant

These exist only because every launch shared `%APPDATA%\Electron`:
- `closeApp`'s localStorage clear of the four keys (`electron-app.js:149-163`), and `launchApp`'s `recentFolders` clear (`:123-129`);
- the per-file clears named in 🟤 [2026-09-21] (`compare-mode.test.js` `customShortcuts`, `rating.test.js:121-123` folder keys) and the others the same grep finds (`keyboard-shortcuts.test.js`, `clip-graceful-degradation.test.js`, and more);
- `app-protocol.test.js`'s "leave the shared profile as it was" `finally` block;
- the comment at `electron-app.js:41-45` (the "Electron" app name as the only separation from the real profile).

They go **only once the suite passes without them**. Each removal is judged one by one: a clear that resets state between two steps of one launch is not a leak workaround and stays. The default migration marker stays: a fresh profile has no old store, but the marker also saves each launch the migration's work.

### 5.3 Proof

- A planted leak: a test writes a localStorage key, and the next test (another launch) must not see it. Run on the old helper it fails, and on the new one it passes.
- After a full run: no `mv-e2e-*` temp folders are left except a failed test's kept profile, and nothing new is under `%APPDATA%\Electron`.

### 5.4 What it costs

A fresh profile per launch starts Chromium cold: no V8 code cache (the app scheme turns code caching on, `main.js:97`; `%APPDATA%\Electron\Code Cache` holds it today), and a new profile built and deleted about 300 times a run. If side by side then fails the bar, the push could end up slower than today, against § 1.
- **Measure it alone**: one-worker full runs on the old helper and on the new one, interleaved (§ 7.3), before any side-by-side run. That old-helper run is also the baseline.
- **Bound**: more than 5% slower at one worker (about what two interleaved runs can resolve) triggers one fallback that keeps the isolation, such as copying a pre-warmed code-cache folder into each new profile, measured again. Still more than 10% slower after it goes to the user. The profile ships either way, for the isolation (a correctness fix: leaks between tests and between runs, and the flake in § 6 #1), and the measured cost is recorded (§ 10, call 11).
- **Why the bound is tight (2026-12-09, after approval, from a side agent's note):** on the user's usual busy machine (1–1.5 GB free) the formula gives one worker, so those pushes get no side-by-side gain. Any cost of the profile is then paid in full on exactly the pushes the user sees most. The reserve is not lowered to compensate: below it, a busy machine runs into the memory pressure behind the 21-minute flake run and the stopped background run. A real gain on a busy machine needs fewer launches or CI (options 3–4), which stay out of scope (decision 6).

## 6. The flakes

**Method, for each one.** Show the cause before changing anything, in one of two ways:
- **under load**: a load script, or the parallel runs themselves, with `--repeat-each` and a bounded number of tries;
- **by forcing the order** the lead names (a delay, a stub, two launches in one second), provided the probe **discriminates**: it must fail by the named mechanism and pass with that mechanism removed, so it cannot pass for some other reason (§ 10, call 12).

If the cause is shown, fix that cause. If neither way shows it within the bound, record what was tried and leave the test unchanged; never fix blind. The plan sets the bound.

| # | Test | Seen | Lead |
|---|------|------|------|
| 1 | `rating-data-safety.test.js` member 7 ("an unhandled rejection reaches the session log") | every whole-suite run on 2026-12-06 (four, hidden and visible; [G2 plan](../../archive/plans/2026-12-06_g2-push-gate.md) Task 5) and passed in every narrower one (alone, its block, its file, its group's preceding file); then passed in the three full runs of 2026-12-07 | `newestSessionLog` (`:404-408`) takes the **last name in sort order** among the session logs in the logs folder. **Lead (found 2026-12-09)**: a launch that starts in the same second as the one before it is named `…_HH-MM-SS-2.log` (`logger.js:33-36`), and `-` sorts before `.`, so the earlier launch's `…_HH-MM-SS.log` sorts last and the read returns the wrong log. Whether two launches fall in one second depends on timing, which fits a failure that comes and goes with the run's shape. **Proof**: on the old helper, two launches forced into one second make member 7 fail, and the same probe passes once the test reads its own launch's log. **Fix**: the test reads the log of its own launch (by path, not "newest"); the per-launch profile alone is not enough, since a relaunch test's `profileDir` holds several logs. `security-render.test.js:119-131` reads logs the same way and gets the same fix. The first guess (another suite running at the same time) does not fit a failure in every whole-suite run of one day and is dropped. |
| 2 | `jxl-rendering.test.js:54` (the animated canvas must change within its 3 s poll, `:83`) | twice under load (2026-11-17, 11-22) | the 3 s window under load |
| 3 | `tests/check-e2e-needed.test.js` › "CLI on a real repo", its git `beforeAll` (`:191`), 10 s hook timeout (Vitest, at commit, not at push) | twice under load | the entry's own remedy: a longer `hookTimeout` for git-repo setups, once the load is shown to be the cause |
| 4 | `modules.test.js` › "a toggle is saved at once and takes effect through Restart now" (`locator.click: Target page… closed`) | once (2026-11-22) | **The click races the close it causes.** `#modulesRestartBtn` closes the app (`:221-223`: `waitForEvent('close')`, the click, `await closed`), so the app closing is expected; what fails is the click's own wait after the press, when the close comes first. A forced-order probe (main closing at once on Restart) can show it; the fix is a click that does not wait after the press. |
| 5 | `recent-folders.test.js` › "while the menu is open a rating key moves nothing…" (`:325` today, `:322` at the failing commit `9200ee0`; its `#recentFoldersBtn` click `:337` today, `:334` then) | once (2026-11-17) | It failed at 31.1 s against the 30 s test limit (`playwright.config.js:5`), so "Target page… closed" is the teardown after the time limit. The question is why the button never became clickable in 30 s, when the test normally takes 3 s. In the same BACKLOG entry, so in scope (§ 10, call 6). |

## 7. Side by side

### 7.1 The setting

- **The count is decided at the start of each run, from the memory free right then** (decision 3), in `playwright.config.js`:
  - one worker always runs, as today, so a busy machine is never worse off than now;
  - each extra worker is added only while the free memory left after it stays above a **reserve**: workers = 1 + ⌊(free − reserve) / per-copy⌋, never above the **top count** that passed the bar, never below 1;
  - "free" is what Node's `os.freemem()` reports (on Windows, the physical memory available to programs); "per-copy" is the measured peak of one E2E app (§ 7.3); the reserve starts at about 2.5 GB, just above the 2.4 GB at which Claude Code stopped a background run in G2, and is tuned from the measurements (§ 10, call 1); **superseded by decision 7**: 0.5 GiB, with per-copy (1,152 MiB) including each worker's test-runner process;
  - under the user's heavy load (1–1.5 GB free) this gives one worker; with 5–6 GB free, three or four, if per-copy memory is a few hundred MB.
- The count and the free memory it was based on are printed at the start of the run, so a slow push can be explained afterwards.
- A unit test covers the formula with stubbed memory figures: short memory gives 1, plenty gives the top count, and a bad or missing figure gives 1.
- `MV_E2E_WORKERS` (a whole number ≥ 1) overrides the formula for one run. `MV_E2E_WORKERS=1 git push` runs one push at one worker; it is documented next to `SKIP=` in `CLAUDE.md` § Build.
- **Known limit**: two suites that start at the same moment both see the same free memory, and both may take the higher count. The overlap run (§ 7.4, item 4) measures what that costs; nothing in this design coordinates two runs. **Narrowed 2026-12-09** (the user, after a side agent's note on decision 7's lower reserve): each run leaves a marker in the temp folder while it runs, and a run that starts while another one is live takes one worker; only two starts within the same instant remain.
- `fullyParallel` stays `false` to start with: **files** run side by side, and the tests inside one file keep the order they were written and run in. Only `hash-parity.test.js` shares one app across its tests (`beforeAll`, `:54-58`); every other file launches per test, so in-file order is kept for safety, not because tests share an app. **Check**: the longest file's own time at the top count. If it, not the total, sets the run's wall time, try `fullyParallel: true` as one more arm, after checking that each file's tests do not depend on the order they run in.

### 7.2 What else might be shared

Before the timed runs, check each place two launches could still meet, and settle it with evidence: temp fixture folders (`mkdtemp`, unique), the logs folder (§ 5.1), ports (port 0), `captureScreenshot`'s committed evidence folder (fixed names, one per test), `tests/e2e/fixtures/hash-fixtures.js` (copies fixtures into a caller's folder), anything else that writes under the repo, and system-wide state (Alt+F4 is already skipped in E2E).

### 7.3 Measuring

- **Baseline**: the full run at one worker, on the old helper and on the new one (§ 5.4). Measured, not quoted.
- **Each count tried** (suggested 2, 3, 4, then 6 only if memory allows): wall time, plus peak memory of the E2E apps (the summed working set of the Electron processes, sampled through the run) and the machine's lowest free memory.
- **Interleaved, two rounds**: the counts run in one order, then in reverse (for example 1, 2, 3, 4, then 4, 3, 2, 1), and each count's time is the mean of its two runs. A run's time floor drifts about 20% within minutes on this machine, so one run per count, or all of one count's runs back to back, would choose on noise (§ 10, call 13).
- **Under load**: every timed run and every bar run happens with the same synthetic CPU load, a script that keeps 4 cores busy, on top of whatever the machine is running at the time. Memory is not added synthetically: the machine's real free memory is measured instead, since it already carries the user's load (5.9 GB free of 15.2 GB when measured on 2026-12-09) (§ 10, call 2). The script and its numbers go in the plan.
- **Choosing the top count**: the smallest count whose time is within about 15% of the best measured (§ 10, call 1). Memory is handled per run by the formula (§ 7.1), not by the top count: the timed runs measure per-copy memory, which sets the formula's divisor, and the machine's lowest free memory, which shows whether the reserve holds. The reserve matters because Claude Code stopped a background whole-suite run under low memory, at 2.4 GB free, during G2 ([G2 plan](../../archive/plans/2026-12-06_g2-push-gate.md) Task 5), and a push whose suite is killed partway is worse than a slow one. If more than one top count is defensible and the choice is not obvious, the user picks on Monday (WEEKLY).
- **A side effect worth checking**: a suite that finishes within 10 minutes can run in a session's foreground shell (the tool's limit), where a low-memory stop of background shells does not reach it.

### 7.4 The bar, at the top count, under load

The bar runs at the top count (forced with `MV_E2E_WORKERS`), since every run the formula allows uses that many workers or fewer.

1. Three full-suite runs in a row, all green. A red run restarts the count after its cause is found; a cause that is a new flake goes through § 6's method.
2. A planted failing assertion, in a worktree and never committed, makes the run fail and the push refuse.
3. After the runs: no orphan Electron processes and no leftover temp folders (§ 5.3).
4. **One overlap run, which informs but is not part of the bar**: two full suites started together from two worktrees, each left to the formula, as two sessions pushing at once. Both green, or every failure explained, and the machine's lowest free memory recorded (§ 10, call 9).
5. **One run with memory held**, which informs but is not part of the bar: with a script holding memory so that free memory is about 1.5 GB (the user's heavy load), the run prints one worker and passes.

**Failing the bar.** If the top count fails for a reason that a smaller count would remove (memory, or load on the machine), the bar runs once more at the next smaller count, which becomes the top count if it passes. If that fails too, or the reason is not about the count, the top count is 1 and every run uses one worker, as today (§ 10, call 14). Either way, the measured reason goes in the 🔵 [2026-10-26] entry, and everything else ships: the profile, the flake fixes, the `closeApp` limit and the `MV_E2E_WORKERS` setting.

## 8. `closeApp`'s time limit

The error-box read (`electron-app.js:146-148`) races a short timer (a few seconds). If the timer wins, `closeApp` treats it as "could not read", as it treats an error today, and goes on to the close race and the process-tree kill. A timeout does not fail the test by itself: failing on a timer under load would add a flake, and a main that does not answer is killed either way (§ 10, call 7). The localStorage clear's own unbounded `evaluate` goes with § 5.2.

## 9. Docs

- `CLAUDE.md` § Testing (E2E): the `workers`/`fullyParallel` line (today "workers:1, fullyParallel:false (Electron can't parallelize)") states the adopted state; the helpers sentence adds the per-launch profile, `profileDir`, and a failed test's kept profile; the shared-profile wording goes. § Build: `MV_E2E_WORKERS`. Kept short: G3's audit trims this file later in the week.
- The comments in `electron-app.js` and `launch-env.js` that describe the shared profile.
- BACKLOG at closeout: the five 🟤 entries above checked off, or given a dated note for a non-reproduction; a dated note on 🔵 [2026-10-26] with the measured outcome (options 3–4 stay open).

## 10. My calls (for the user to check while reading)

1. **The numbers in the per-run formula**: the reserve of about 2.5 GB to start with (tuned from the measurements; 0.5 GiB by decision 7), and "within about 15% of the best time" as the rule for the top count. The formula itself is the user's decision 3; one worker always runs.
2. **A synthetic CPU load (4 busy cores) for every timed and bar run**, on top of the machine's real state, so a pass can be repeated; memory is measured, not simulated.
3. **`MV_E2E_WORKERS`** as the one-run override of the formula, named like the other `MV_E2E_*` variables.
4. **A failed test's profile is kept**, so its session log can be read; it is left in `%TEMP%` until deleted by hand.
5. **Files side by side, tests inside a file in order** (`fullyParallel: false`) to start with, and `true` tried only if the longest file sets the wall time.
6. **`recent-folders.test.js:322` is in scope**, though WEEKLY's line names four flakes: it is in the BACKLOG entry G1 closes.
7. **`closeApp`'s timeout does not fail the test.**
8. **If the logs do not follow the profile, main moves them** inside `MV_USER_DATA_DIR`, which also moves a manual profile-copy run's logs into the copy.
9. **One two-suite overlap run**, informing the choice but outside the bar.
10. **Relaunch tests opt in to a shared profile (`profileDir`)**, rather than every launch keeping its profile by default.
11. **The per-launch profile's cost at one worker**: over 5% triggers one fallback that keeps the isolation, and over 10% after it goes to the user; it ships either way (§ 5.4). Tightened from "up to 10% accepted" on 2026-12-09, after approval: busy-machine pushes run at one worker, so they pay the whole cost.
12. **A forced-order probe counts as reproducing a flake** when it discriminates: it fails by the named mechanism and passes with that mechanism removed (§ 6).
13. **Two interleaved timing rounds per count**, not one run each (§ 7.3).
14. **One step down before giving up**: a bar that fails on a count-related reason is run once more at the next smaller count (§ 7.4).

## 11. Left to the builder

- Where the per-launch folder sits and whether the profile and the grants folder share one root.
- How `closeApp` learns that its test failed (for example `test.info()`), including in `afterAll`.
- Which tests need `profileDir`, from the audit of the 13 files that launch more than once.
- Which per-file clears go (§ 5.2), each listed in the plan with its reason.
- The load script, the memory sampling and the reproduction bound.
- Each flake's fix, once its cause is seen.
- The counts tried after 2–4.

## 12. Size

5 SP, as WEEKLY estimates: profile 1.5, flakes 1.75, `closeApp` 0.25, spike 1.5. The risks are the spike's time and a flake that only shows up side by side. At about 12 minutes a run at one worker and less at higher counts, the timing rounds (two per count, plus the one-worker baselines) and the bar's three runs (six if it steps down once) are about 2–3 hours of background runs. The overrun rule is WEEKLY's: G4 drops first, and the bar is never traded away.
