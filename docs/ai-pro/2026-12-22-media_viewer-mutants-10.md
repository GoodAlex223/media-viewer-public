# AI Pro request: an eighth-set blind mutant round on the similarity sort's run, its saves and its Show offer (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "A quit during a cache hit's post-commit render loses that run's `.sort_cache.json` update" (`../media_viewer/docs/planning/BACKLOG.md:712`) and "A degraded order is saved as the sort cache" (`:1267`), both in the cache-hit tail of `similarity-module.js`, and "Turning CLIP off during a CLIP run, or with a CLIP offer pending" (`:1295`): a mutant the tests miss is a stale run writing to a folder, a saved order overwritten or deleted, or an order applied under a user who has already acted
**Deadline**: 2026-12-25
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-22-media_viewer-mutants-10`
**Data check**: new files from the same commit the earlier sets used (`9a8d70f`, unchanged at today's HEAD; consent 2026-12-18 in `docs/projects.md`), each whole file identical to its blob, with the tests left out: `modules/similarity/ui/similarity-module.js`, `modules/similarity/ui/format.js` and `modules/similarity/ui/similarity-sort.js`

## Prompt

```text
You are writing mutants for the JavaScript code in this folder. It is the similarity sort of an Electron app for working through a folder of images and videos, packaged as a module that reaches the app only through a host object. When the user presses Sort, SimilarityModule.handleSortBySimilarity captures the file list, algorithm and K setting. It then either reuses a saved order from the folder's .sort_cache.json or computes perceptual hashes (saving them to .hash_cache.json as it goes) and sorts them in a Web Worker. It applies the result only if the run is still current and the user has not acted since the press; otherwise it offers a sticky "Show" notice. A newer run, a folder switch or the quit makes a run stale, and a stale run must write nothing. format.js holds formatTimeAgo, marksDiffer ("did the user act since the press") and stoppedSignal; similarity-sort.js holds the hash cache's save rhythm. The files import from outside the set: caches.js (cacheMethods mixed into the class: loadSortCache, saveSortCache, deleteSortCache, loadHashCache, saveHashCache, applyCachedSortOrder; HASH_CACHE), hash-pool.js, main-thread-hash.js, hash-parity.js, controls.js, the host API (files, order with apply, restore, mark, current and onWillChange, sorting, progress, ui, settings, render, actions.refuseIfBusy, media, path, log, services, folder.onLoaded and onVisitEnd; a visit has isLive()), and two workers; assume these work as their names say.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in a run's staleness and lifetime, saving hashes during a run, committing an order and its sort cache, the Show offer, and the press's routing, settings, file hooks and sorting worker would let a stale run write hashes, a sort cache, a card or a notice, lose or double-save hashes, write the wrong order, algorithm, start file or folder to the sort cache or delete it, apply an order over a user who acted, or sort when it should cancel or restore?

Write 25 mutants, about 5 for each area below, in this order. Read each area's code before writing its mutants.

1. Staleness and the run's lifetime: in modules/similarity/ui/similarity-module.js, _isStaleSimilarityRun, _assertSimilarityRunLive, endIfStale, _bumpSimilarityRunGen, _similarityGenAbort, _invalidateSimilarityRun, deactivate, _onVisitEnd, the run's onVisitEnd and closed, the catch's stale() and its outcome, _beginSimilarityRunState, _endSimilarityRunState, and _runHashParity's checks. Could a run made stale by a folder switch or a same-folder reopen still write hashes, a sort cache, a card or a notice, or a quit's live run lose hashes it should have saved?
2. Saving hashes during a run: in similarity-module.js, saveHashes, onHashResult, newSinceSave, lastSaveAt, the run's hashSaveWarned, endQuietly, offerAfterDecline, the end-of-phase save and the catch's save; in modules/similarity/ui/similarity-sort.js, all (isHashSaveDue, HASH_SAVE_EVERY, HASH_SAVE_INTERVAL_MS). Could an off-by-one or a misplaced reset lose hashes on Cancel, failure or quit, save the same hashes twice, write when nothing is new, or warn more than once or after the run went stale?
3. Committing an order and its sort cache: in similarity-module.js, the cache-hit branch (the sortedPaths length, result.applied, stats.added, renderPending, _similarityRunCommitted, its saveSortCache call), forceResort and deleteSortCache, the computed branch's saveSortCache call and nameByPath, the marksDiffer gate, and _applySimilarityOrder (isLive, the abort signals, the applied, busy and acted results). Could the sort cache get the wrong order, algorithm, start file or folder, be deleted without a forced re-sort, or an order be applied over a user who acted, or rendered after the saves so the screen and the cursor disagree?
4. The Show offer: in similarity-module.js, _offerSimilarityOrder, _dismissSimilarityOffer, _similarityOffer and _onSimilarityShow (its refusal order, the stale check, refuseIfBusy with folderLoad, the saves after apply to the entry's visit, the busy re-offer, clearIfOrphaned). Could Show apply a stale folder's order, apply during a file move or folder load, save to the wrong visit or algorithm, or re-offer after its entry went stale?
5. The press, settings, file hooks and the worker: in similarity-module.js, handleSortBySimilarity's guards in order (refuseStart, the Cancel branch, refuseIfBusy, the count checks and the large-folder confirm, a sorted folder without forceResort restoring), the constructor's CLIP-off fallback, _onAlgorithmChange, _onKChange, _onEmbeddingsToggled, _onFileRemoved, _onFileRestored, _onOrderChanged, _setLabelFromOrder, runSortingWorker (its abort handling and worker identity check), calculateHammingDistance and calculateCosineDistance; in modules/similarity/ui/format.js, all (formatTimeAgo, marksDiffer, stoppedSignal). Leave every loop's bounds finite. Could a press restore when it should sort or sort when it should cancel, CLIP stay selected with CLIP off, a moved file's hash be lost on undo, or an aborted worker's late message resolve or redraw the run?

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a stale run writing hashes, a sort cache, a card or a notice, hashes lost or saved twice, the wrong order, algorithm, start file or folder saved as the sort cache or the cache deleted, an order applied over a user who acted, or a press that sorts when it should cancel or restore.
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

Kept (row 121 of the 2026-12-18 top-up): 25 planted bugs, 23 caught by the unit suite. The 2 tests the hub drafted for the gaps went in as `tests/**/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted.
