# AI Pro request: a blind mutant round on opening and leaving a folder, the file on screen, the modes, the close and the keys (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "**File actions are not refused during the save at quit** [exempt: data-loss]" (`../media_viewer/docs/planning/BACKLOG.md:924`) and "**A failed `releaseEngine` write is only logged** [exempt: data-loss]" (`:773`), two of the bugs that January takes first ("the ranking test, beside rule 3's first bug group", `../media_viewer/docs/planning/WEEKLY.md:23`): both repairs change what a folder switch and a close do here. After them "**Jump to any file or pair by number, or scroll through the queue, in single and compare modes**" (`BACKLOG.md:216`), which changes how the app moves through the list, and "**Add a Delete button in all modes + `Delete` hotkey (system trash or "bucket" folder)**" (`:400`), which adds a key to these tables. A mutant the tests miss is a fault that such a change can bring in unseen: a file moved by the wrong key, a file rated that isn't on screen, a pick or a label of the old folder lost
**Deadline**: 2027-01-05
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-31-media_viewer-mutants-18`
**Data check**: code only, one file from `main` at `fa4bfd2` with `git show`, the tests left out: `media-viewer.js` with 32 of its methods and the three tables of keys at its top, the other lines blank so the line numbers hold (58 KB, 889 lines of 9,936), each line identical to its blob

## Prompt

```text
You are writing mutants for the JavaScript code in this folder: a part of an Electron desktop app that browses and rates the user's own images and videos. A rating moves a file: Like and Dislike move it to the user's like or dislike folder, and Special to a third one. So a key that does the wrong thing, or a press that acts on a file which isn't the one on screen, puts a file in the wrong folder. media-viewer.js holds methods of the app's main class, in four parts. Opening a folder replaces the list of files, and what belongs to the old folder (its undo history, its tournament, its labels, scores and caches) must be saved for that folder and must not reach the new one. The next part decides which file or pair is on screen: Next and Previous, a file that can't be loaded, and a drawing that is still running when the list changes. The third changes the mode (Single, Compare, Tournament) and closes the app. The last holds the keys: the defaults, the user's own keys from the browser's storage, and the action that a key starts.

Every line outside these parts is blank, so the line numbers match the real file. The parts are at 20-88 (the default keys, the names of the actions, the actions that a held key repeats), 1545-1556, 1672-1690, 1739-1796, 2872-2892, 2910-3050, 3370-3513, 3620-3678, 3778-3809, 5359-5391, 5400-5427, 5443-5469, 5632-5685, 9515-9737 and 9855-9869.

Not included, and to be taken as working:
- window.electronAPI, the bridge to the main process: loadFolder lists a folder (its answer has success, error, files, and statFailed, the names it couldn't check), getGrantStatus and checkFolderExists answer about a folder, openFolderDialog gives back the picked folder or nothing, and allowAppClose and restartApp end the app.
- _refuseIfFileOpInFlight and _refuseIfFolderLoadInFlight: true, with a notice, while a file is being moved or a folder is loading.
- this.tournament: engine holds the picks; releaseEngine writes a pick that still waits to be saved to the folder it was made in, and drops the engine. exitTournamentMode only leaves the mode and keeps the engine. showTournamentLeavePrompt asks Save, Discard or Cancel, and after Save or Discard runs the function it was given.
- this.featureCacheStore and this.moduleHost: beginVisit and endVisit mark a folder's visit; endVisit takes the copy to be saved, and reads mediaFiles for it. this.order.willChange makes a running sort stale. _onOrderChanged resets what belonged to the old order. loadBulkRatedFile reads the folder's labels and drops the names that are no longer listed, but not those it was told could not be checked.
- moveHistory: one entry for each moved file, for Undo, which puts the file back into the folder and the list.
- RecentFolders.classifyRecentFolder: 'open', 'missing', 'regrant' (the user must confirm the folder in the dialog), 'unreachable' or an error.
- CompareQueue: nextPairCursor and previousPairCursor give the place of the next and the previous pair, and cursorAfterSkip the place after a file has left a pair: from the pair's place, the place of its other file now (-1 when both are gone) and the length of the list.
- this.likeOrSkip.recordSkip(path): on the AI order, a file that is left with Next counts as skipped, and "Dislike all skipped" later moves every such file to the dislike folder.
- showSingleMedia and showCompareMedia (they draw), removeFailedFile (takes a file out of the list by its place and draws again), showEmptyStateWithUndo and showDropZone (the empty screens with and without Undo), toggleViewMode, enterTournamentMode, _setModeHighlight, _saveThenAllowClose (saves what is still to be saved, and then closes the app or starts it again), the handlers of the actions, and the notices.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in opening and leaving a folder, choosing the file on screen, changing the mode, closing the app and reading the keys would move a file that the user didn't mean, lose a pick, a label or the way back, carry something of one folder into another, or show a file that the app is not on?

Write 24 mutants, as many for each area below as its line says, in this order. Read each area's code before writing its mutants.

1. Opening a folder (7 mutants, at least five of them in loadFolder): openFolderDialog and loadFolder (what refuses it, what is held until it ends and on which paths, a listing that fails or throws, an empty folder against one with files, what ends for the old folder before the new list is in place and in which order, the folder that a visit begins for, the names that couldn't be checked, what is awaited before the first file is drawn, what is emptied, what is put on the list of recent folders).
2. Changing the folder (6 mutants): switchToFolder, _switchToFolderNow, openRecentFolder and _openRecentFolderOn (the same folder again, a tournament that isn't finished, what is let go before the list is emptied, a drawing that still runs, a folder that the user took off the list or replaced by another during the check, the folder that was picked against the one that was asked for, a file action that started meanwhile, which of the two ways opens it, what the end always puts back).
3. The file on screen (5 mutants): getMediaIndex, _removeFailedFileByPath, nextMedia, previousMedia, _renderLost, _settleRevokedRender, showMedia and _retryCompareAfterRemoval (a place that is remembered from an older list, a file that is no longer listed, what refuses a press, the file that counts as skipped, the ends of the list, the AI order's pairs against the plain ones, an old drawing against a newer one, whose flags are given back, an empty list with and without a way back, the partner of a file that left, one file left or none).
4. The mode and the close (3 mutants): switchMode, _applyModeSwitch, switchToSingleModeUI, handleAppCloseRequest and _requestRestart (a sort that is running, a tournament that isn't finished, the file that Single lands on and where it comes from, what is left of the pair, a second close during a save or behind the prompt, a restart against a close, an error on the way).
5. The keys (3 mutants): loadShortcuts, _persistableBindings, _reportShortcutCollisions, _mergeModeShortcuts, _isSuppressedRepeat, _isTextEntryTarget, buildKeyString, buildReverseMap, executeAction, checkShortcutConflict, saveShortcut, resetShortcuts (a damaged or an old saved list, a key of the user's own against a new default, an action without a key, the mode a key belongs to, the side and the handler of an action, a held key, a key typed into a field, two actions on one key, what is saved, what a reset leaves behind).

You may read the whole of media-viewer.js to understand the code. Each mutant changes only this file, and only inside the functions named in its own area. The tables at 20-88 stay as they are.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a file moved to the wrong folder or moved unasked, a rating of a file that isn't on screen, a pick, a label or the undo history lost, something of the old folder used or saved in the new one, a saved key lost or a key that does something else, a screen that stays empty or refuses everything, or an app that doesn't close or closes before it has saved.
- Is a realistic slip: an inverted or wrong comparison, an off-by-one, the wrong variable, argument, side or mode, a missing await, a dropped or misplaced line, a step done too early or too late, an error swallowed or raised in the wrong place, a wrong default or return value, something kept from the folder or the pair before.
- Can't run for ever. Leave the check of retryCount and retryCount + 1 in _retryCompareAfterRemoval as they are, and add no loop and no call of a function to itself.
- Is safe to run: it starts no program, writes or deletes no file, and opens no network connection.
- Is small: usually one to three lines, one fault per mutant. Use more than one block only when one fault really spans two places.
- Still imports and compiles: no syntax errors, no removed imports, no renamed functions that other code calls.
- Changes behaviour. Don't write a change that behaves exactly like the original, and don't change only a log message, the text of a notice, a comment or a docstring.
- Isn't a repeat: no two of your mutants make the same fault in the same place. These faults have been tried already, so leave them out:
  in loadFolder, tournament mode not left after the listing, releaseEngine left out for an empty folder or for one with files, the wrong folder given to beginVisit, loadBulkRatedFile without its await or without statFailed, the undo history or the scores of the old folder kept, the new list in place before the old visit ends;
  in _switchToFolderNow, releaseEngine left out, the list emptied before the visit ends, the running drawing not stopped;
  the check of isComplete turned round in switchToFolder; in openRecentFolder, the asked folder opened in place of the picked one, and a folder chosen meanwhile replaced;
  the size of the list not compared in getMediaIndex; the next file counted as skipped in nextMedia; no step from the first file to the last in previousMedia; the cursor used in place of the pair's place in _retryCompareAfterRemoval; the start screen for an empty list with a way back in showMedia; the file that is no longer listed removed all the same in _removeFailedFileByPath;
  only one of the two sorts holding Tournament back in switchMode; the right file, or an old pair's, for Single in _applyModeSwitch; one frame of the pair left in switchToSingleModeUI; in handleAppCloseRequest, the restart lost behind the prompt, and no close after an error;
  the keys of Compare read for Tournament in loadShortcuts; the user's key lost to a new default in _mergeModeShortcuts; a like for the right dislike in executeAction; the check of the action turned round in checkShortcutConflict; the saved keys kept in resetShortcuts.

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
- The File line gives the path from this folder's root, with forward slashes. A mutant with two blocks repeats the File line above the second one.
- The ORIGINAL block is copied character for character from the file: whole lines, with the same indentation, quotes and spacing. Include enough lines that the block occurs exactly once in the file; a single short line such as "return true" often occurs more than once. Copy it from the file as you read it, never from memory.
- The MUTANT block is the full replacement for those lines. To delete lines, leave it empty.
- The marker lines are exactly "<<<<<<< ORIGINAL", "=======" and ">>>>>>> MUTANT", each on a line of its own. Don't wrap the blocks in code fences.
- Before writing each mutant, re-open its file and check that the ORIGINAL block is there exactly once. Many lines of loadFolder stand there twice, once for an empty folder and once for one with files, and some a third time in _switchToFolderNow: take enough lines around them.

Rules:
- Edit, create or delete no file except MUTANTS.md in this folder.
- Do not write a plan or any other document for me to approve. Start with the first area.
- Do not start subagents. Do all the work in this conversation yourself.
- Run nothing, install nothing, and make no network requests. Do not use the browser. Stay inside this folder, and use file reads only. Open only media-viewer.js and your own MUTANTS.md, never a folder: one refused action ends the run.
- Don't look for tests, docs or anything outside this folder. They are not here, on purpose.
- If you cannot settle something, take the safest reading, note it under "Open questions", and continue. Do not stop to ask me.

Create MUTANTS.md in your first few minutes and add each area's mutants as soon as they are written, so that a stop loses nothing. After the last mutant, add a section "## Open questions" (or the word "none"), then a section "## Not reached" naming any function from the areas you did not read, and finally, as the file's last line: END OF MUTANTS (<number> written). Then stop.
```

## Picked up

Kept (row 163). Its 16 tests went in as one file, `tests/folder-and-mode-gaps.test.js`; each of the 15 faults was planted again on this branch and failed its own test. No bug in today's code.
