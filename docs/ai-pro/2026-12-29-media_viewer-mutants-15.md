# AI Pro request: a fifteenth-set blind mutant round on the app's side of the AI sort's learner: its worker, its answers, the scores on screen (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "P4b, the `ai-sort` module (12)" in block 1 of the 2027 plan (`../media_viewer/docs/planning/ROADMAP.md:31` at `fa4bfd2`), which moves "the ML worker glue (9069–9423) and `ml-training.js`" and "badges, the re-sort chip, "Rebuild model"" out of the big file (`../media_viewer/docs/superpowers/specs/2026-10-22-v2-modules-design.md:1328` and `:1329`): a mutant the tests miss is a fault the move can bring in unseen: a sort that waits for a worker that is gone, an emptied model trusted as the saved one, or scores shown on the wrong files
**Deadline**: 2026-12-29
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-29-media_viewer-mutants-15`
**Data check**: one file from `main` at `9a8d70f`, the commit of the runner's copy, unchanged at `fa4bfd2`, today's `main`, with the tests left out: `media-viewer.js` with 16 of its methods, the other lines blank so the line numbers hold, 40 KB; each line identical to its blob

## Prompt

```text
You are writing mutants for the JavaScript code in this folder: methods of the main class of an Electron desktop app that browses and rates the user's own images and videos. The AI sort learns what the user likes: a web worker (mlWorker) trains a small model on the files in the user's like and dislike folders and scores the files of the open folder from 0 to 1. These methods are the app's side of that worker. They start it and wait for its first answer, take every message it sends (initComplete, trainComplete, scoreComplete, sortComplete, progress, error) and settle the promises that wait for them, and keep what the messages bring: mlStats (the counts of likes and dislikes, and isReady), mlModelState, _mlWorkerVersions and predictionScores (by path). They throw the model away when the user asks for that, and show the result: a percentage badge on a file, the sort button's label, and a chip that says how many ratings are newer than the AI order. sortRunId numbers the runs, so a late answer of an older run can be told apart. prioritizeDisplayedFilesExtraction computes the image features of the files on screen first and puts them in the cache of the folder visit they belong to. In media-viewer.js every line outside these methods is blank, so the line numbers match the real file. Not included, and to be taken as working: getCombinedFeatures (a file's 576 values, or null), loadMediaAsImageData, enqueueFeatureExtraction, extractFeatures, resetMlModel (empties the model in the app and in the worker), mlTraining.invalidateModelCache (clears the saved model and answers whether that worked), featureCacheStore (one folder visit at a time), LikeOrSkip, sorting (one run at a time, with its owner's name), formatSortPerf, the progress card and the notices.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in starting the worker, taking its answers, settling what waits for them, throwing the model away, showing the scores and computing the features of the files on screen would leave a sort waiting for ever, accept an older run's answer, trust a model that is empty or reset, give a score to the wrong file, tell the user something false, or save features for another file or folder?

Write 24 mutants, about 4 for each area below, in this order. Read each area's code before writing its mutants.

1. Starting the worker: initializeMlWorker (the AI switched off, an older worker still running, an older wait still open, a worker that never answers, one that crashes, one that can't be made, which call owns the wait, when the promise settles and the timer ends).
2. The model's answers: in handleMlWorkerMessage, the cases initComplete, trainComplete and error (the stats and the versions kept, which waiting callback gets what and only once, a model that was reset, when new scores are asked for).
3. The scores' answers: in handleMlWorkerMessage, the cases scoreComplete, sortComplete and progress (names against paths, a file that is no longer listed, an older run's answer, the waiting promise settled and cleared, whose progress card is on screen).
4. Refusing, rebuilding and logging: handleRebuildModelClick, _refuseSortStart, _sortRunningNotice and _logSortPerf (a sort that runs before the wait or starts during it, a saved model that couldn't be cleared, what each notice says, another owner's run, tournament mode, the file count).
5. What the user sees: updateSortPredictionButton, _updateResortChip and displayPredictionBadge (shown or hidden, the label for each state, how many ratings are still needed, a score of 0, the limits of high, medium and low, no score, a model that isn't ready).
6. The files on screen: prioritizeDisplayedFilesExtraction, loadFeatureCache and saveFeatureCache (compare mode against single mode, files already cached, media that isn't ready yet, the right picture for each file, a folder change during a wait, an error on one file, the priority).
To read, not to change: requestPredictionScores, updatePredictionBadges, hidePredictionBadges and extractFeaturesFromMediaElement.

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a sort that never ends or ends on another run's answer, a model trusted that is empty, reset or gone, a score missing or given to the wrong file, a button, chip, badge or notice that says something false, or a file's features saved for another file or folder.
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

Kept (row 92): 24 planted bugs, 13 caught by the unit suite. The 11 tests the hub drafted for the gaps went in as `tests/**/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted. The bug in today's code that came with them (background scoring removed the sort's card) is repaired.
