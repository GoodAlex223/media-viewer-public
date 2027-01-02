# AI Pro request: a sixth-set blind mutant round on the similarity caches, the like-model and its worker (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "A1: fix the like-model learner — standardise the 576 inputs, then fit to convergence" (`../media_viewer/docs/planning/BACKLOG.md:1007`, the same item as `ROADMAP.md:90`), "The hash cache never prunes, and is keyed by name only" (`BACKLOG.md:1263`) and "`insertNewFilesInSortedOrder`'s placement scans the whole list per new file" (`:1180`): each rewrites code this round covers, so a mutant the tests miss is a guarantee the rewrite could break silently (each sample counted once, seeded determinism, the saved model's version check, never writing over an unreadable cache, placement)
**Deadline**: 2026-12-24
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-20-media_viewer-mutants-8`
**Data check**: new files from the same commit the earlier sets used (`9a8d70f`, unchanged at today's HEAD; consent 2026-12-18 in `docs/projects.md`), each whole file identical to its blob, with the tests left out: `modules/similarity/ui/caches.js`, `ml-model.js` and `ml-worker.js`

## Prompt

```text
You are writing mutants for the JavaScript code in this folder. It is part of an Electron app for working through a folder of images and videos. modules/similarity/ui/caches.js keeps two cache files in the media folder for the similarity sort: .hash_cache.json maps each file name to a perceptual hash (a string of 0s and 1s), and .sort_cache.json keeps the last order of file names for each sort algorithm. The folder is untrusted, so everything read back is checked: a file that does not parse counts as empty and is overwritten, but a file unreadable for any other reason (a link, no permission, too big) is never written over. Every read and write belongs to one visit of a folder, and nothing is loaded or written once that visit has ended. When a cached order is reused, files that are gone are dropped and each new file goes into the gap whose neighbours are most similar (Hamming distance between hashes, or cosine distance between image embeddings). These functions are methods mixed into a class and use its host (store, path, files, progress, ui) and helpers defined elsewhere. ml-model.js is the AI sort's model: a logistic regression over 576 numbers per image, trained on a like folder (label 1) and a dislike folder (label 0), with a seeded shuffle so the same data always gives the same weights, saved as JSON with a version and size check on load. ml-worker.js runs that model in a Web Worker and answers four kinds of message: init (restore or start fresh), train (always from scratch), score every file, and return file names best-first. The folder holds those three files at one commit and nothing else: no tests, no docs, no git history, no data and no .env. Helpers they use from other files are not here; assume those work as their names say.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in the hash and sort caches, placing new files into a cached order, the model's learning and saving, and the worker's replies would overwrite a folder's cache with a partial set, write over a file that must be left alone, drop or misplace files, rank the AI sort wrongly, load an incompatible model, or leave the app waiting for a reply forever?

Write 25 mutants, about 5 for each area below, in this order. Read each area's code before writing its mutants.

1. Hash cache load and merge: in modules/similarity/ui/caches.js, overwritable, isHash, isPlainObject, loadHashCache, saveHashCache and the merged-visit marker. Could a save write memory's partial set over the whole file, write over a file unreadable for a reason other than not parsing, skip the merge read, or return the wrong outcome?
2. Sort cache entries: in caches.js, loadSortCache, saveSortCache, deleteSortCache and SORT_CACHE. Could one algorithm's save drop another's entry, a malformed entry get through, full paths be stored instead of base names, or a write happen after the visit has ended?
3. Placing new files in a cached order: in caches.js, applyCachedSortOrder and both branches of insertNewFilesInSortedOrder. Could a file be dropped or duplicated, the cached, removed and added counts be off, a new file land one gap off, a file with no hash or embedding not go last, or the splice by descending index break?
4. Model learning and saving: in ml-model.js, all (update and its class weight, trainBatch and its seeded shuffle, hasEnoughSamples, sigmoid, toJSON, fromJSON, isCompatible, ML_MODEL_VERSION, DEFAULT_FEATURE_DIM). Could a fault inflate or swap the like and dislike counts, make the same data give different weights, or let an incompatible saved model load?
5. Worker protocol: in ml-worker.js, all (initializeModel and its reset flag, trainFromHistorical, scoreFiles, getSortedOrder, and the onmessage handler with its error paths). Could the sort come out lowest-first, train on top of old weights, report a reset as a restore, or answer a sort request with something other than its completion message, so the app's request never settles?

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a folder's cache overwritten with a partial set or a file written over that must be left alone, files dropped or misplaced in a reused order, the AI sort ranking wrongly, a stale or incompatible model used, or the app waiting forever for a reply.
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

Kept (row 111 of the 2026-12-18 top-up): 25 planted bugs, 20 caught by the unit suite. The 4 tests the hub drafted for the gaps went in as `tests/**/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted. Its bug in today's code is the one of row 106, repaired.
