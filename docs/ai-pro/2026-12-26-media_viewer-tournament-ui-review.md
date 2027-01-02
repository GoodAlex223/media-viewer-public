# AI Pro request: a second read of tournament mode in the renderer and the app-close save (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Always first" (`../media_viewer/docs/planning/WEEKLY.md:25`), whose _Ratings and picks_ group (ratings and picks first, `:27`) holds "The quit's wait reads `_fileOpInFlight`, which misses work and over-reports" (`../media_viewer/docs/planning/BACKLOG.md:907`), sized for the Dec 27 re-plan to cover a tournament undo (`:908`): the close path and the tournament undo are about to change, and the renderer side of tournament mode has had no outside read (row 58 read the engine and manager)
**Deadline**: 2026-12-29
**Uploads**: none
**Save the result as**: the file `findings-gemini.md` in `C:\ai-pro-runs\2026-12-26-media_viewer-tournament-ui-review`
**Data check**: code only, exported from `main` at `2d9067e` (unchanged since `9a8d70f`) with `git show`, as two excerpts whose other lines are blank so the line numbers hold: `media-viewer.js` lines 1-18, 104-140, 312-317, 380-384 and 5400-6616 (the whole Tournament Mode section), and `tests/media-viewer-utils.test.js`'s harness and the describe blocks that exercise those methods, 2 files, 166 KB with the blank lines

## Prompt

```text
You are reviewing an excerpt of the main renderer class of an Electron desktop app for browsing and rating local images and videos: its tournament mode, which ranks a folder's files through pairwise picks and then moves them into tier folders. It covers entering and resuming a tournament from a saved state file, the leave, continue and summary prompts, the coalescing render loop for the current pair, picks, draws, special moves and their shared undo, and the handshake that saves outstanding work before the window closes or restarts. A bug here can move a file to the wrong folder, lose a pick, or close the app before its work is saved.

This folder holds a code-only export:
- media-viewer.excerpt.js: media-viewer.js with only lines 1-18, 104-140, 312-317, 380-384 (constructor context)
  and 5400-6616 (Tournament Mode) kept; every other line is blank, so the line numbers match the real file;
- tests/media-viewer-utils.test.excerpt.js: the Vitest harness (lines 1-245) and the describe blocks that exercise
  these methods, padded the same way.
The engine and manager it calls (this.tournament) are not included: assume they work as their names say.
Nothing in the export is masked; both files are excerpts, as said above.

Rules for this task:
- Read only the files in this folder. Do not open files outside this folder, run terminal commands, browse the web,
  or change the files.
- You have an export, not the repository. When a point depends on code you cannot see, say so.

Write your answer to a new file in this folder named findings-gemini.md:
1. First line: "Model: " followed by the model you run as, if you know it.
2. One section per question below, in order, each answer with file:line evidence. Say plainly when the code
   already handles the case.
   a. enterTournamentMode, _endTournamentEntry, switchMode and _applyModeSwitch: the entry token is held across waitForWriteTo and readTournamentState. Can a folder change, a second entry or a mode switch during those awaits leave the screen, the mode highlight and isTournamentMode disagreeing, or open a prompt for a folder that is no longer current? Are the failed, corrupt and invalid read outcomes classified correctly?
   b. The saved state travels with the folder, so it is untrusted input. What do showTournamentContinuePrompt, _enterResumedTournamentUI and showTournamentSummaryModal compute or build from it (for example rounds, which drives a loop, and the tier breakdown), before and after isLoadableState? How does Continue reconcile the saved file set with the current list when files were removed, added or appear twice?
   c. showTournamentLeavePrompt and _escapeLeavePrompt: onclick handlers are reassigned on one modal that two prompts share. With _leaveChoiceMade and _cancelLeavePrompt, can an earlier prompt's handler fire? Can a continuation (mode switch, folder switch, close, restart) run twice or never?
   d. handleAppCloseRequest, _requestRestart and _saveThenAllowClose: treat _closeSaveInFlight, _closeRestarts, _closeSaveNoteShown and _leaveChoiceMade as a state machine. For each order of close, restart, Cancel and a second close (before and after the 300 ms note), which of allowAppClose and restartApp is called, and how many times? Does any order call neither or both?
   e. The render owner (showTournamentPair, _runTournamentRenderLoop, _renderTournamentPairOnce with _pruneDepth, showTournamentPairFast, _buildTournamentSide): is coalescing correct when a request arrives during an await? Can the loop spin without progress? Can a render for a pair that is no longer current draw or attach listeners? Is the missing-file recursion bounded? Can the pair handleTournamentPick or handleTournamentDraw acts on differ from what is on screen?
   f. Failures in the middle of a tournament (_skipFailedTournamentFile, _attachTournamentFailureListener, _pruneUnlistedEngineFiles): is the engine updated exactly once, is the save scheduled for the right folder, and can a late error event from an old element remove a file from the current pair?
   g. handleTournamentUndo, _dropWedgedSpecialEntry and handleTournamentSpecial, with the _tournamentRestoreFailures WeakMap: the engine's undo entries and moveHistory form one undo stack. Does it stay consistent when a restore fails, when a file has changed outside the app, or when the two stacks disagree? Can clearHistory or the lastIndexOf and splice drop the wrong entry, and is the two-failure bound counted as the comments say?
   h. The tests: which cases copy the code instead of running it (replicas, source-text checks through methodSource) or are mocked so far that they cannot fail? Which branches of the methods above have no test?
3. Other real problems you notice on the way (wrong logic, unhandled failures, security holes, tests that cannot
   fail), each with file:line, how it fails, and the smallest fix.
4. Mark every finding high, medium or low, say how sure you are, and name the test that would pin it.
Skip style and wording preferences. Write no other file.
```

## Picked up

Kept (row 67). Read by a helper against the code, and every finding acted on was checked again. Repaired: an Undo that moves a file back is a file action, Compare draws a tournament pair that was still loading, Start and Cancel wait for a running move, one Apply at a time, and a failed Apply leaves the summary on screen. Its main finding, a pick for a pair not on screen, is the hub's C01, repaired. See `docs/planning/plans/2027-01-01_hub-results.md`.
