# AI Pro request: a bug hunt over compare mode's moves, renders and undo

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2026-12-22
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 10
**Runs long**: yes
**Serves**: "A failed special move in compare mode leaves both sides blank" (`../media_viewer/docs/planning/BACKLOG.md:602`, "found … from reading the code, not reproduced"), "A revoked video render leaves a hidden `<video>` playing with sound" (:677) and "A cancelled render can hide a header folder switch's spinner" (:679)
**Deadline**: 2026-12-21
**Uploads**: none: the folder holds excerpts of `media-viewer.js` and its unit tests, `compare-queue.js` and three test files
**Save the result as**: the file `findings-gemini.md` in `C:\ai-pro-runs\2026-12-18-media_viewer-compare-mode`
**Data check**: code and tests only, exported from `main` at `9a8d70f` with `git show`, never the working tree or history: 4 whole files, each identical to its blob (Claude checked the hashes), and two excerpts of whole methods and describe blocks (`media-viewer.js`, 19 ranges; `tests/media-viewer-utils.test.js`, 6 ranges, each listed on the excerpt's first line; Claude checked every code line against the source). Left out the rest of the renderer, the compare-mode end-to-end test of successful moves, settings, ratings and media. Nothing masked. Scanned clean: the owner's handle and user name, home paths, secret-shaped strings, other projects' names, gitleaks; the only hits are the project's own name.

## Prompt

```text
You are giving a second read to compare mode's moves and rendering of an Electron desktop app for browsing and
rating local images and videos. This folder holds a code-only export at one commit: code and tests only, with no
docs, no git history, no data and no .env. Nothing in this folder is masked. Files:
- media-viewer.excerpt.js: an excerpt of the renderer's main class (its first line gives the source line ranges, and each block is marked): the constructor, the single and compare renders with their render tickets, the media handlers and cleanup, the like, dislike, pair and special-folder moves, undo, the folder switch and the folder load.
- compare-queue.js: pure functions for compare mode's cursor after a move, a skip or an undo, and the undo plans.
- tests/compare-queue.test.js: unit tests of compare-queue.js.
- tests/media-viewer-utils.test.excerpt.js: an excerpt of the renderer's unit tests (whole describe blocks; its first line gives the source ranges), which run methods cut from the renderer's source against stub objects.
- tests/rating-data-tail-glue.test.js: unit tests of render tickets, kept rating labels and pair undo.
- tests/e2e/rating-data-tail.test.js: end-to-end tests, including pair moves forced to fail in the main process and renders in flight at a folder switch.
Code outside this folder is left out: assume it works as its name says, and say so when a point depends on it.

The question: where can a compare-mode move, an undo, a folder switch or a late media event leave the screen, the list, the cursor or the history out of step, and why does a failed special move in compare mode leave both sides blank?

Areas, in order. Read each area's files before moving on:
1. Special moves: moveToSpecialFolder in compare mode, from the folder check through the teardown of both sides, the move, the catch and the redraw, set beside moveComparePair's tornDown redraw and moveCurrentFile's single-mode path, in media-viewer.excerpt.js and compare-queue.js.
2. Pair moves: moveComparePair's folder checks, teardown, first and second move failures, history entries and cursor, in media-viewer.excerpt.js and compare-queue.js.
3. Render cancellation: _takeRenderTicket, _renderLost and _settleRevokedRender, and every await and event handler in showMedia, showSingleMedia and showCompareMedia: a revoked render that still appends or plays a video, a late loadedmetadata or error that hides another render's spinner, and loadFolder's empty-folder branch, in media-viewer.excerpt.js.
4. Cleanup and release: cleanupCompareMedia, cleanupCurrentMedia, forceVideoCleanup, _releaseVideo, switchToSingleModeUI and toggleViewMode, and the listener lists videoEventListeners, videoEventListenersLeft and videoEventListenersRight: what survives a folder switch or a mode change, and which video elements are never released, in media-viewer.excerpt.js.
5. Guards and list changes: the _fileOpInFlight, _folderLoadInFlight, isLoading and mediaNavigationInProgress guards across _switchToFolderNow, loadFolder, _onOrderChanged, removeFileFromList, removeFailedFile, _removeFailedFileByPath, nextMedia and previousMedia, in media-viewer.excerpt.js.
6. Undo after compare moves: handleCancel's compare branches and the undo plans, in media-viewer.excerpt.js and compare-queue.js.
7. Tests: which failures found above the tests here cover, and the smallest test for each one they miss, in the four test files.

Severity: High: a move, rating or undo acts on a file the user did not see, loses or misplaces a file or its history entry, or leaves input refused until restart. Medium: after a failure or a race, the screen stays blank, shows the wrong file, keeps a spinner or plays hidden media until the user acts, or a file handle stays open long enough to make a later move fail. Low: a glitch the next render clears, a leak with no visible effect, or a missing test.

For each finding give: the area, file:line, what goes wrong and the input or sequence that triggers it, the
severity, and the smallest fix. Mark "unsure" anything the code here cannot settle.

Rules:
- Read only the files in this folder. Do not open files outside it, run terminal commands or tests, browse the
  web, start subagents, or change any file except your report.
- Cite only code you have opened. Never name a function, constant or file you have not seen.
- If you cannot settle something, write it under "Open questions", take the safest assumption, and continue.

Report: create findings-gemini.md in this folder in your first few minutes, and update it after each area, so
that a stop loses nothing. First line: "Model: " and the model you run as, if you know it. End with the line
"END OF REPORT (<n> of 7 areas done)". Write no other file.
```

## Picked up

Kept (row 42): 29 findings, 8 rated High, `findings-gemini.md`. G1 (2026-12-22, `docs/planning/plans/2026-12-20_g1-security-test-gaps.md`) filed in BACKLOG 🟤 [2026-12-22] as one entry, "Compare mode moves and rendering: Gemini's review, unchecked". No finding has been checked against the code yet, so none is recorded as holding.
