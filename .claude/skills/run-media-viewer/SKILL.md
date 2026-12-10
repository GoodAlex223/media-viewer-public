---
name: run-media-viewer
description: Run, start and drive the media_viewer Electron app on Windows, on a throwaway profile, and take screenshots of it. Use when asked to run or start the app, screenshot it, click through a flow in the real app, do a manual smoke test, or check that a change works in the running app rather than in the test suites.
---

Drive the real app with `.claude/skills/run-media-viewer/driver.mjs`. It launches the app the way `npm start` does, on a throwaway profile, and runs one command per stdin line. All paths below are relative to the repo root.

## Prerequisites

Windows, Node, and `npm ci` done (Playwright and Electron come from `devDependencies`). The CLIP model the AI sort uses is cached in `node_modules/@huggingface/transformers/.cache/` after its first download.

## Run (agent path)

A smoke of rating and undo in compare mode with the AI sort, as run and passed (about 15 s):

```bash
node .claude/skills/run-media-viewer/driver.mjs <<'EOF'
# Synthetic folders; never a real media folder (a rating writes the folder's own files).
fixtures
dialog {fixtures}/like
click #likeFolderBrowse
wait window.mediaViewer.customLikeFolder.endsWith('like')
dialog {fixtures}/dislike
click #dislikeFolderBrowse
wait window.mediaViewer.customDislikeFolder.endsWith('dislike')
open {fixtures}/source
expect window.mediaViewer.bulkRated.size === 3 && window.mediaViewer.bulkRated.get('s03.jpg') === 'bad'
click #modeBtnCompare
idle
click #sortPredictionBtn
wait 180000 window.mediaViewer.isSortedByPrediction && !window.mediaViewer.isPredictionSorting
idle
eval window.__pair = [window.mediaViewer.compareLeftFile.name, window.mediaViewer.compareRightFile.name]
eval window.__before = window.__pair.map((n) => window.mediaViewer.bulkRated.get(n) ?? null)
key KeyD
wait window.__pair.every((n) => window.mediaViewer.bulkRated.get(n) === 'good')
idle
ss both-good
key Control+KeyA
wait window.__pair.every((n, i) => (window.mediaViewer.bulkRated.get(n) ?? null) === window.__before[i])
idle
console
close
logs 3
EOF
```

It prints each command, then `PASS`, `ERROR:` or the value, and ends with `done: all passed`. `logs` shows the run's `ML training:`, `AI sort:` and `Quit save:` lines.

What the driver does:
- **Profile and fixtures.** A fresh empty profile in `%TEMP%\mv-run-profile-*` and a fresh `{fixtures}` folder in `%TEMP%\mv-run-fixtures-*`, both made for this run and deleted at its end, whatever happens; `--keep-profile` keeps both for inspection.
  - `--copy-real-profile` copies `%APPDATA%\media_viewer` into the temp profile first, then clears its like, dislike, special and recent folders through the app's own Clear buttons, since those name real folders. It stops if any is left.
  - `--profile <dir>` uses a folder you own, and cannot be combined with `--copy-real-profile`.
  - The real profile itself is refused in any spelling: letter case, an 8.3 short name, or a `\\?\` prefix.
- **Launch.** The project directory, as `npm start`, so the app runs as `media_viewer` and its logs go to `<profile>\logs`. No `MV_*` variable is inherited. Console errors are collected from the first window on, so the constructor's own errors count. A launch that fails stops the run, kills the app and deletes the temp folders.
- **Folder dialog.** Replaced by a queue (`dialog`, `open`). Main's own handler still grants each pick. An empty queue answers Cancel.
- **End.** On end of input it closes like the window's X, which runs the app's close flow, then prints `done: all passed` or `done: N failed`. The exit code is 1 if any `expect` failed or any command errored. If the app has already ended on its own (Restart, a crash, a script's `window.close()`), the next command errors with "the app has closed" and the end does not wait.

Screenshots land in `%TEMP%\mv-shots\` (override with `SHOT_DIR`).

| Command | What it does |
|---|---|
| `fixtures` | Writes synthetic folders under `{fixtures}`: `source` (10 images and a `.bulk_rated.json`: `s01`, `s02` good, `s03` bad), `like` (4), `dislike` (4) |
| `open <folder>` | Empties the dialog queue, queues the folder, opens it through `openFolderDialog` and waits for idle. It errors unless that folder is the one the app now shows (a refused load, say), and otherwise prints the file count |
| `dialog <folder>` | Queues a folder for the next dialog (the Settings Browse buttons, change-folder) |
| `click <css>` | DOM click (not a coordinate click). A hidden element still runs its handler; a disabled one is an error |
| `key <key>` | A key press, Playwright names: `KeyD`, `Control+KeyA`, `F1`, `Escape` |
| `idle [ms]` | Waits until no render, load or file action is in flight |
| `wait [ms] <js>` | Waits until the expression is true (30 s default) |
| `expect <js>` | Prints `PASS` or `FAIL` for the expression; a FAIL fails the run |
| `eval <js>` / `text <css>` | Prints the value as JSON / the element's text |
| `ss <name>` | Screenshot to `<SHOT_DIR>\<name>.png`. Look at it |
| `console` | Renderer errors and warnings since the last call |
| `logs [n]` | The newest session log's last n lines, and this run's perf-log lines |
| `close` | Closes like the window's X and reports the time. An unfinished tournament's "Leave tournament?" prompt is answered with Save & leave, so the close flow's saves still run; past 30 s the app is killed |
| `sleep <ms>`, `help` | |

Every page evaluation has a time limit: 30 s, or `wait`'s own. A renderer stuck in a loop gives an error rather than a hung driver. `{fixtures}` in any line expands to this run's fixtures folder with forward slashes, so it is valid inside a JS string too. To compare it with an app path, convert that path first, as in `window.mediaViewer.baseFolderPath.replaceAll(String.fromCharCode(92), '/')`; a written-out backslash would not survive the Bash tool's heredoc. Lines starting with `#` are comments.

## Run (human path)

`npm start` opens a window on your real profile. Set `MV_USER_DATA_DIR` to a copy of `%APPDATA%\media_viewer` first for anything that migrates stored state (`CLAUDE.md`).

## Test

`npm test` (unit; `tests/run-skill-driver.test.js` covers the driver's arguments, profile refusal and `{fixtures}`) and `npm run test:e2e` (Playwright, about 6–7 minutes at two workers, 12–13 at one; the count comes from free memory, `CLAUDE.md` § Build). This skill does not replace them.

## Gotchas

- **A rating writes the open folder's own files.** `.bulk_rated.json` exists nowhere else, and a profile copy does not cover media folders. Use `fixtures`; never open a real media folder, even with `--copy-real-profile`.
- **The app's CSP refuses `page.waitForFunction` with a string** (no `unsafe-eval`): it builds a function inside the page. `page.evaluate` with a string goes through CDP and works, so `wait` and `idle` poll with it. Pass a function, never a string, if you add a `waitForFunction`.
- **The compare pair is `compareLeftFile` and `compareRightFile`**, not `mediaFiles[currentIndex]` and the next one. Both good and Both bad rate those two.
- **F1 opens help with or without a folder open, and Escape closes it.** Settings controls also take a `click` without opening it.
- **The saved folders in a profile copy may be gone, and the driver clears them anyway.** On 2026-11-12 the real profile's like and dislike folders, and five of its six recent folders, no longer existed. Set the folders through `dialog` and the Browse buttons, as above.
- **Launch the project directory, not `main.js`.** `main.js` alone runs as "Electron", whose profile is `%APPDATA%\Electron`, not the app's (the E2E suite's shared profile before G1 gave each launch its own). Electron 39 also refuses Playwright's `--remote-debugging-port=0`, so the driver launches through `tests/e2e/helpers/electron-wrapper.cmd`.
- **Paths in a heredoc**: use `{fixtures}` and forward slashes. The Bash tool halves backslashes.
- **`console` reports one warning on every launch**: Electron's dev-only "Insecure Content-Security-Policy" warning. The app's `script-src` is `'self' 'wasm-unsafe-eval'` (the JXL decoder needs the latter), with no `'unsafe-eval'`, so treat that one warning as known; anything else is real.
- **The first AI sort on a fresh profile trains and loads CLIP**, 10–12 s here, so give its `wait` a long timeout (180000 above).

## Troubleshooting

- **`EvalError: Evaluating a string as JavaScript violates the following Content Security Policy directive`**: a string passed to `page.waitForFunction`. Use `wait`, or pass a function.
- **`driver failed: refusing to run on the real profile`**: `--profile` named `%APPDATA%\media_viewer`, in some spelling. Use `--copy-real-profile`.
- **`ERROR: open: the app shows …, not …`**: the load was refused (a file action, a folder load or the close save in flight) or a stale pick reached the dialog. Check `idle` first.
- **`ERROR: the app has closed`**: the app ended on its own (Restart now relaunches outside the driver). Start a new run.
- **`FAIL  <expression>  -> false`**: the expression was false; check its starting value with `eval` (for example `baseFolderPath` starts as `''`, not `null`).
