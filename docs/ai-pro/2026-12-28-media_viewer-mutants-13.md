# AI Pro request: a fourteenth-set blind mutant round on the glue between the app and its image features: CLIP, the worker pool and the background extraction (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "**Move CLIP inference into a `utilityProcess` and switch CLIP to its fp32 file (v2 P4a)**" (`../media_viewer/docs/planning/BACKLOG.md:1083` at `fa4bfd2`), whose affected files name "`media-viewer.js` (the CLIP glue)" (`:1091`), and block 1 of the 2027 plan (`../media_viewer/docs/planning/ROADMAP.md:31`), where P4a `features` follows January's ranking test: the move takes this code out of the big file, so a mutant the tests miss is a fault the move can bring in unseen: a model unloaded in the middle of a sort, vectors without their CLIP half, a folder's features saved for another folder, or an extraction that never ends
**Deadline**: 2026-12-29
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-28-media_viewer-mutants-13`
**Data check**: one file from `main` at `9a8d70f`, the commit of the runner's copy, unchanged at `fa4bfd2`, today's `main`, with the tests left out: `media-viewer.js` with 30 of its methods, the other lines blank so the line numbers hold, 69 KB; each line identical to its blob

## Prompt

```text
You are writing mutants for the JavaScript code in this folder: methods of the main class of an Electron desktop app that browses and rates the user's own images and videos. The app describes each file by 64 hand-made image features, computed in web workers (featureWorkers), and by a 512-value CLIP vector, computed by a model in the main process (window.electronAPI). An AI sort trains on both. The model takes 200-400 MB, so it is loaded when needed and unloaded after 30 s without use; a counted lease keeps it while a sort runs. featureCache, clipCache and featureMetadata are maps from a file's path to what is known of it, and featureCacheStore saves them per folder visit. A background run computes what is missing for the open folder, in batches of ten, nearest to the current file first, and can be paused, cancelled or replaced by a newer run (extractionRunId). In media-viewer.js every line outside these methods is blank, so the line numbers match the real file. The constant CLIP_UNLOAD_DELAY_MS (30 s) and the functions extractFeatures (makes the 64 features) and MediaUrl.toMediaUrl (a file's address in the app) come from elsewhere; assume they work as their names say.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in computing a file's features, starting the workers, loading, keeping and unloading the model, starting a background extraction, running it, and showing its progress would leave the AI sort with missing, wrong or stale vectors, unload the model while it is needed or keep it for good, mix up two folders or two runs, or leave the app waiting for ever?

Write 24 mutants, about 4 for each area below, in this order. Read each area's code before writing its mutants.

1. One file's features: computeFeatures and clipVectorsNeedExtraction (the cache and useHostCache, the metadata, the kinds of file, the timeout and its cleanup, when a video is released, which errors reject, which files still need a vector).
2. The worker pool: initializeFeaturePool and _probeFeatureVersion (the promise that must always settle, the timeout, the version, a worker that fails, the one retry, the listeners).
3. The model: initClipModel, _onClipToggleChanged, _scheduleClipUnload, _acquireClipLease, _releaseClipLease and _handleClipUnloadTimer (the pending unload, already loaded against newly loaded, a failed load, the order of the steps when the user turns CLIP on or off, the count of the leases, which reply means that the model is gone).
4. The queue: enqueueFeatureExtraction, dispatchNextFeatureTask, handleFeatureWorkerMessage, calculateFeaturePriority and cancelPendingFeatureExtractions (which task goes first, a free worker, the visit a result belongs to, a failed result, what a cancel settles).
5. Starting a background run: kickoffBackgroundExtractionIfEnabled, and startBackgroundFeatureExtraction up to its first batch (the order of the awaits, a cancel at each of them, which files are missing what, their order, the counts, nothing to do).
6. Running, stopping and showing it: startBackgroundFeatureExtraction from its first batch on, awaitExtractionGate, cancelBackgroundExtraction and showBackgroundExtractionProgress (the run's id and its folder visit, a file that fails, the end of a batch, the pause state, what is saved and scheduled at the end, the counts and the percentage, who shows the progress).
To read, not to change: getCombinedFeatures, extractClipEmbedding, extractClipFromVideo, shutdownFeaturePool, handleFeatureWorkerError, loadMediaAsImageData, signalUserActivity, resumeExtraction, recordExtractionCompletion and hideBackgroundExtractionProgress.

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: missing, wrong or stale features or vectors, a model unloaded while it is needed or kept in memory for good, features of one folder or run taken for another's, wrong progress shown, or an extraction or a sort that never ends.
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

Kept (row 88): 24 planted bugs, 15 caught by the unit suite. The 7 tests the hub drafted for the gaps went in as `tests/**/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted. Of the two bugs in today's code that came with them, the crashed worker's lost file is repaired; the missing file details at scoring were known (TODO 🟠 "Close the train/score metadata gap…").
