# AI Pro request: a seventh-set blind mutant round on the logger, the zoom engine and the modules panel with its IPC (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Bound `media-viewer-perf.log`" (`../media_viewer/docs/planning/BACKLOG.md:1598`) and "Session-log retention in released builds" (`:1601`), which change `logger.js`'s retention, "Renderer string `logError` calls all log at ERROR" (`:1566`), its renderer normaliser, and "Double-click should zoom in fullscreen too, as it does everywhere else" (`:237`) and "A click in a zoomed fullscreen pane should exit, as it does at 100%" (`:247`), which change `zoom.js`: a mutant the tests miss is a regression those changes could ship
**Deadline**: 2026-12-24
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-21-media_viewer-mutants-9`
**Data check**: new files from the same commit the earlier sets used (`9a8d70f`, unchanged at today's HEAD; consent 2026-12-18 in `docs/projects.md`), each whole file identical to its blob, with the tests left out: `logger.js`, `zoom.js`, `core/modules-panel.js` and `main/module-ipc.js`

## Prompt

```text
You are writing mutants for the JavaScript code in this folder. It is part of an Electron app for working through a folder of images and videos. logger.js writes one session log per launch (a file named by date and time, opened so it never reuses an existing file; a launch in the same second gets a -2, -3 suffix), keeps only the newest ten session logs (by modification time, with guards for times in the future and for the current file), keeps a separate append-only performance log, and cleans text sent from the page before it is logged, so a file name cannot forge a log line. zoom.js is the zoom and pan engine for the single view and for the two panes of compare mode: wheel zoom around the cursor, click steps, drag panning kept within bounds, and a slider popover. core/modules-panel.js builds the Modules list in the help overlay: it describes each module's state (on, off, or changed and waiting for a restart), saves each switch through the app's API, and undoes the checkbox if saving fails. main/module-ipc.js registers the main process's channels that let modules list themselves, switch on or off, and read, write or delete small per-folder files; every call is checked (owner, granted folder, declared file name) and runs in order per owner and file, and a refused read answers 'unreadable', never 'absent'. The folder holds those four files at one commit and nothing else: no tests, no docs, no git history, no data and no .env. They import little from outside (the IPC guard's default rejection; the rest is passed in); assume those work as their names say.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in keeping and naming session logs, the performance log and cleaning page text, the zoom and pan maths, and the modules panel and its IPC checks would delete the newest or current log or keep too many, reuse or truncate an earlier log, let page text forge a log line, leave an image stuck off-screen or zoom the wrong way, show a module in the wrong state, or let a module read, write or delete a file it may not, or treat a refused read as an absent file?

Write 25 mutants, about 5 for each area below, in this order. Read each area's code before writing its mutants.

1. Keeping session logs: in logger.js, SESSION_LOGS_KEPT, SESSION_LOG_PATTERN, MAX_SAME_SECOND_SESSIONS, FUTURE_MTIME_SLACK_MS and pruneSessionLogs (the current file left out, the sort by time, the future-time rule, the tie-breaks, the slice). Could the newest or the current session log be deleted, too many be kept, or a non-session file be deleted?
2. Naming and writing logs: in logger.js, pad, formatLocalDate, buildSessionLogName, openSessionLog, init, cleanup, getLogPath, logPerf, writeEntry and formatTimestamp. Could a launch reuse or truncate an earlier session's file, the performance log be lost or overwritten, or a date or suffix be wrong?
3. Cleaning page text: in logger.js, RENDERER_MESSAGE_MAX, RENDERER_SOURCE, LOG_LINE_BREAKS, LOG_CONTROLS, sanitizeLogText, normalizeRendererLogEntry and installCrashLogging. Could a file name forge a log line, a control character get through, an oversized message pass, or a warning be logged as an error?
4. Zoom and pan maths: in zoom.js, all (sliderToScale, scaleToSlider, setZoom and its snap to rest, reset, zoomAtPoint and its pan bounds, pictureSize, cycleStep, handleWheel, minZoom, maxZoom, zoomFactor). Could the zoom drift, an image end up stuck off-screen, or the wheel zoom when it should move to the next file, or the other way round?
5. The modules panel and its IPC: in core/modules-panel.js, all (statusOf, describeModuleRows and its restart rule, ModulesPanel's toggle with its rollback and in-flight guard, render); in main/module-ipc.js, all (registerModuleIpc, the owner and declared-name checks, the per-file order, the refused-read answer, the guard on set-module-enabled). Could a module show as on when it is off, a toggle be dropped or applied twice, a refused read look like an absent file (so a module saves over data it never read), or a check be skipped on a file channel?

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: the newest or current session log deleted or too many kept, an earlier log reused or truncated, page text forging a log line, an image stuck off-screen or zooming the wrong way, a module shown in the wrong state, or a module reading, writing or deleting a file it may not, or saving over data it never read.
- Is a realistic slip: an inverted or wrong comparison, an off-by-one, the wrong variable or argument, a missing await, a wrong array index or slice, a dropped or misplaced line, an error swallowed or raised in the wrong place, a wrong default or return value, a step done in the wrong order.
- Is small: usually one to three lines, one fault per mutant. Use more than one block only when one fault really spans two places.
- Still imports and compiles: no syntax errors, no removed imports, no renamed functions that other code calls.
- Changes behaviour. Don't write a change that behaves exactly like the original, and don't change only a log message, a comment or a docstring.
- Isn't a repeat: no two of your mutants make the same fault in the same place.

Write all your mutants into one file, MUTANTS.md, in this folder, in exactly this format. The example's file and lines are made up:

## M01: the size check accepts one item past its cap
Why: a list one item too long would be accepted.
File: example.js
<<<<<<< ORIGINAL
    if (items.length > MAX_ITEMS) return 'too many items';
=======
    if (items.length > MAX_ITEMS + 1) return 'too many items';
>>>>>>> MUTANT

Format rules:
- Number the mutants M01, M02, ... in order. Each heading is "## M<number>: <the fault in one line>", then the Why line, the File line and the block.
- The File line gives the path from this folder's root, with forward slashes.
- The ORIGINAL block is copied character for character from the file: whole lines, with the same indentation, quotes and spacing. Include enough lines that the block occurs exactly once in the file; a single short line such as "return true" often occurs more than once. Copy it from the file as you read it, never from memory.
- The MUTANT block is the full replacement for those lines. To delete lines, leave it empty.
- The marker lines are exactly "<<<<<<< ORIGINAL", "=======" and ">>>>>>> MUTANT", each on a line of its own. Don't wrap the blocks in code fences.
- Before writing each mutant, re-open its file and check that the ORIGINAL block is there exactly once.

Rules:
- Edit, create or delete no file except MUTANTS.md in this folder.
- Do not start subagents. Do all the work in this conversation yourself.
- Run nothing, install nothing, and make no network requests. Do not use the browser. Stay inside this folder, and use file reads and searches only.
- Don't look for tests, docs or anything outside this folder. They are not here, on purpose.
- If you cannot settle something, take the safest reading, note it under "Open questions", and continue. Do not stop to ask me.

Create MUTANTS.md in your first few minutes and add each area's mutants as soon as they are written, so that a stop loses nothing. After the last mutant, add a section "## Open questions" (or the word "none"), then a section "## Not reached" naming any function from the areas you did not read, and finally, as the file's last line: END OF MUTANTS (<number> written). Then stop.
```

## Picked up

Kept (row 116 of the 2026-12-18 top-up): 25 planted bugs, 24 caught by the unit suite. The test the hub drafted for the gap went in as `tests/**/gap-*-mNN.test.js`, it shown again on this branch to fail with its bug planted.
