# AI Pro request: a fifth-set blind mutant round on the like/dislike learner's training set (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Keep improving how the AI sort ranks the user's media" (`../media_viewer/docs/planning/TODO.md:54`), which lists `ml-training.js` (`ensureTrainedModel`) among the affected files: a mutant the tests miss is the AI sort quietly training on, or serving, the wrong model
**Deadline**: 2026-12-21
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-20-media_viewer-mutants-6`
**Data check**: a new file from the same commit the earlier sets used (`main` at `9a8d70f`, unchanged on main since

## Prompt

```text
You are writing mutants for the JavaScript code in this folder. It is part of an Electron desktop app for browsing and rating local images and videos. ml-training.js manages the like/dislike learner's training set for the app's AI sort: it scans the like and dislike folders, builds a fingerprint of everything the model depends on (file names, sizes and dates, bulk-rated corrections, whether image embeddings are on, version numbers), reuses the model in memory or a saved model with that fingerprint, or else loads each folder's cached feature vectors, extracts what is missing, saves the cache, trains, and saves the model only if training was complete. All disk, worker and extraction calls are injected and not here. The folder holds that one module at one commit and nothing else: no tests, no docs, no git history, no data and no .env.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in the fingerprint, the folder vector cache, the saved-model cache, collecting training rows and the decision flow would serve a stale or degraded model, train on the wrong or one-sided rows, lose or corrupt a cache, or train after a cancel?

Write 25 mutants, about 5 for each area below, in this order. Read each area's code before writing its mutants.

1. The fingerprint: in ml-training.js, buildDescriptor, fnv1a, canonicalize, fingerprintDescriptor and seedFromFingerprint. Could two different training sets share a fingerprint, or one set get two, so a stale model is served or training stops being reproducible?
2. The folder vector cache: in ml-training.js, _loadVectorCache, _saveVectorCache, _reportRefusal and round6. Could a stale, pruned or bad entry be accepted, a small cache overwrite a large one, or a failed write report success?
3. The saved-model cache: in ml-training.js, _acquireModelCacheLock, _readCachedModel, _writeCachedModel, invalidateModelCache and _safeLoadModelState. Could a cleared, reset or mismatched model be served, or two overlapping writes lose one?
4. Collecting training rows: in ml-training.js, _collectFolderVectors, _resolveBulkRatedFiles, _collectBulkRatedVectors and _combine. Could a file be skipped, put in the wrong class, or given a missing or wrong-length embedding half without being counted, or be extracted again when it need not be?
5. The decision flow: in ml-training.js, ensureTrainedModel, _ensureTrainedModelImpl, _now, _writeTrainingPerf and formatTrainingPerfLine. Could a degraded model be cached or served (versions unsettled, a failed scan or file, embeddings missing), a one-sided set train, or a cancel fall through to training?

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a stale or degraded model served or cached, the model trained on wrong, missing or one-sided rows, a cache lost or overwritten by a smaller one, or training run after a cancel.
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

Kept (row 106 of the 2026-12-18 top-up): 25 planted bugs, 19 caught by the unit suite. The 5 tests the hub drafted for the gaps went in as `tests/**/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted. The bug in today's code that came with them (the session keeps the earlier model after an uncached run) is repaired: `tests/gap-stale-session.test.js`.
