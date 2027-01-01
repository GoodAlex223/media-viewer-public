# AI Pro request: a fourteenth-set blind mutant round on the AI sort's run and the pair ratings it learns from (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "P4b, the `ai-sort` module (12)" in block 1 of the 2027 plan (`../media_viewer/docs/planning/ROADMAP.md:31` at `fa4bfd2`), which takes the AI sort and the "bulk rate (`applyBulkRating`, `undoBulkRating`, `.bulk_rated.json`)" out of the big file (`../media_viewer/docs/superpowers/specs/2026-10-22-v2-modules-design.md:1331`): a mutant the tests miss is a fault the move can bring in unseen, and these ratings exist nowhere else: a rating lost or put on another file, an undo that brings back the wrong one, or an order applied to a folder it was not made for
**Deadline**: 2026-12-29
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-28-media_viewer-mutants-14`
**Data check**: one file from `main` at `9a8d70f`, the commit of the runner's copy, unchanged at `fa4bfd2`, today's `main`, with the tests left out: `media-viewer.js` with 23 of its methods, the other lines blank so the line numbers hold, 57 KB; each line identical to its blob

## Prompt

```text
You are writing mutants for the JavaScript code in this folder: methods of the main class of an Electron desktop app that browses and rates the user's own images and videos. The AI sort trains a small model on the user's like and dislike folders in a web worker (mlWorker), scores every file of the open folder (predictionScores, by path) and puts the list (mediaFiles) in order; it can be cancelled, and it must never apply its result to another folder or under a file that is still loading. In an AI-sorted compare view the app shows two files at a time, the best against the worst, and the user can mark both good or both bad: bulkRated holds each file's label by name, _heldBulkRated the labels of files that are not listed now, and bulkRatedPairs the pairs already judged in this session. The labels are saved in one file per folder and feed the next training; they exist nowhere else. moveHistory holds what an undo needs. In media-viewer.js every line outside these methods is blank, so the line numbers match the real file. Not included, and to be taken as working: Order (alignToLive puts a list of paths in order over the live files), LikeOrSkip and likeOrSkip (the skipped files), sorting (one run at a time), moduleHost, features, the notices, and _bulkRatedSaver (one write at a time per folder).

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in running the AI sort, talking to its worker, applying its order, choosing the pairs, rating them, undoing a rating or a batch, and loading and saving the labels would lose a rating or give it to the wrong file, bring back the wrong state, show a judged pair again, apply an order to the wrong list, or leave the sort waiting for ever?

Write 24 mutants, about 4 for each area below, in this order. Read each area's code before writing its mutants.

1. The run: handleSortByPrediction and _waitForRenderIdle (what refuses a start, the order of the phases, the checks after each wait, the snapshot for Restore Order, a cancel against a failure, what the end always puts back).
2. The worker and the result: runMlSort, _abortInFlightPredictionSort, _runWorkerTraining, _runWorkerInit, resetMlModel and applyPredictionSortResult (which promise settles and when, the timeouts, a newer run, scores by path, files the result leaves out, the cursor after a first sort and after a re-sort).
3. The pairs: bulkPairKey, computeAllComparePairs, computeValidComparePairs, _bulkPairKeysReferencing and _onOrderChanged (best against worst, an odd count, a file with no score, pairs already judged, all of them judged, what a new order resets).
4. Rating a pair and taking it back: applyBulkRating and undoBulkRating (what refuses a press, the label each file had before, the saved labels, the pair's key, the cursor in the shorter list, the history entry).
5. The labels' file: loadBulkRatedFile, saveBulkRatedFile and _writeBulkRated (a file that can't be read, names no longer in the folder, files that couldn't be checked, labels held back, when it saves, the one warning per visit, the folder a save belongs to).
6. Leaving and coming back: removeFileFromList, _captureUndoFields, restoreFeatureCachesFromHistory, _moveBackFromHistory and _undoSkipBatch (what a removed file takes with it, a label kept or dropped, the caches, a missing CLIP half, a batch that comes back in part, places in the list, the file on screen).

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a rating lost, saved for another folder or given to another file, an undo that brings back the wrong state, a pair shown again or never, an order applied to the wrong list or under a file still loading, or a sort that never ends.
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

Kept (row 89): 24 planted bugs, 22 caught by the unit suite. The 2 tests the hub drafted for the gaps went in as `tests/**/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted. The bug in today's code that came with them (an undone bulk rating misses a renamed file) is repaired.
