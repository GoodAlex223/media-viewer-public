# AI Pro request: a fifteenth-set blind mutant round on moving files and taking it back: like, dislike and special moves, the batch, undo, the tournament's picks and the quit (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "**Merge the two pair-undo branches of `handleCancel`, and the file-to-entry literals**", "Cleanup with undo risk" (`../media_viewer/docs/planning/BACKLOG.md:933` at `fa4bfd2`) and of which "The file-to-entry and batch list-entry literals at the move sites remain" (`:934`), and "**Multi-select media and batch-move to like/dislike/special (single mode only, for now)**" (`:407`), which adds a move site: both change this code, so a mutant the tests miss is a fault they can bring in unseen: a file moved to the wrong folder, an undo that puts back the wrong file or loses its entry, or a tournament's picks not saved
**Deadline**: 2026-12-29
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-29-media_viewer-mutants-16`
**Data check**: one file from `main` at `9a8d70f`, the commit of the runner's copy, unchanged at `fa4bfd2`, today's `main`, with the tests left out: `media-viewer.js` with 18 of its methods, the other lines blank so the line numbers hold, 79 KB; each line identical to its blob

## Prompt

```text
You are writing mutants for the JavaScript code in this folder: methods of the main class of an Electron desktop app that browses and rates the user's own images and videos. Rating a file moves it on disk, by window.electronAPI.moveFile in the main process, into the user's like, dislike or special folder: the one file on screen (moveCurrentFile), one file of the two on screen (moveToSpecialFolder, which serves single mode too), both files of a pair (moveComparePair), or all files that the user skipped, as one batch (dislikeSkippedFiles). moveFile never replaces a file: when the name is taken, the file lands as "name (1).ext", and the answer holds success and targetPath, or an error. Each move leaves an entry in moveHistory with what an undo needs, and handleCancel takes back the last one: a bulk rating, a batch, a special move, a pair, or one file. In tournament mode the user picks the better of two files; this.tournament.engine holds the picks and its own history, where special moves stand in order with the picks, and this.tournament saves them to the folder. _fileOpInFlight and _folderLoadInFlight let one file action or folder load run at a time. When the user quits, the app first waits for what is still to be saved. In media-viewer.js every line outside these methods is blank, so the line numbers match the real file. The constant TOURNAMENT_RESTORE_MAX_ATTEMPTS is 2. Not included, and to be taken as working: removeFileFromList (takes a file and what is cached for it out of the app), _captureUndoFields and restoreFeatureCachesFromHistory (what a removed file took with it, kept and given back), _moveBackFromHistory (moves an entry's file back and points the entry at where it landed, or throws), undoBulkRating, _undoSkipBatch, getCombinedFeatures, showMedia and the cleanup of the media on screen, the folder dialogs, CompareQueue and LikeOrSkip (places in the list), the tournament's engine and its saves, and the notices.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in rating one file, a pair or a batch, in sending a file to the special folder, in undoing each of these, in recording and undoing the tournament's picks, and in the wait before a quit would move a file to the wrong folder or lose track of it, put back the wrong file or put it in the wrong place, lose or repeat a history entry, leave the app refusing every action, or close it before the picks and ratings are saved?

Write 24 mutants, about 4 for each area below, in this order. Read each area's code before writing its mutants.

1. Rating one file: moveCurrentFile, _refuseIfFileOpInFlight, _refuseIfFolderLoadInFlight and _refuseIfNeedsRegrant (what refuses a press, which folder, a folder that is missing against one the main process refuses, the wait for a video, the fields of the entry, the path where the file landed, the cursor at the end of the list, a move that fails).
2. The special folder: moveToSpecialFolder (which file goes and which stays, its index, what the entry keeps in each mode, the tournament's engine and its save, the cursor, one file left or none).
3. Rating a pair: moveComparePair (which file goes to which folder, both folders checked before a file moves, the two entries and the tag that joins them, a second move that fails after the first, each file's features, one file left or none).
4. The batch: dislikeSkippedFiles (what refuses it, a question answered with no, the places kept for the undo, files that fail, the save of the labels, the cursor, the file on screen).
5. Undo: handleCancel, _followRestoredFile, _reinsertUndonePair and _fileFromHistory (which kind of entry is on top, when an entry leaves the history and when it goes back, one file of a pair that can't come back, places and sides, a file that came back under a new name).
6. The tournament and the quit: handleTournamentPick, handleTournamentDraw, handleTournamentUndo, _dropWedgedSpecialEntry, _pruneUnlistedEngineFiles, _saveThenAllowClose and _settleSavesForClose (which file won, when the picks are saved, an undo that another action interrupts, the way back when it does, a file that fails twice, what a quit waits for and how long).

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a file moved to the wrong folder or lost from the list, an undo that brings back the wrong file, puts it in the wrong place or loses its entry, a pick or a rating lost, saved wrongly or not saved before the app closes, or an app that refuses every action from then on.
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

Kept (row 93): 24 planted bugs, 18 caught by the unit suite. The 6 tests the hub drafted for the gaps went in as `tests/**/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted. The two bugs in today's code that came with them (an empty screen after a failed move) are repaired.
