# AI Pro request: a third-set blind mutant round on the feature-cache store and the module registry (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2026-12-22
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Move tournament mode out of the core app into an add-on/plugin" (`../media_viewer/docs/planning/BACKLOG.md:323`) and "Fetch module: paste links, and the app downloads them into an Inbox folder for rating (v2 P3b)" (`../media_viewer/docs/planning/BACKLOG.md:250`): both arrive as modules through the registry's manifest checks, and the feature cache is what the AI sort reads and writes; a mutant the tests miss is a fault they would build on
**Deadline**: 2026-12-21
**Uploads**: none: the folder `C:\ai-pro-runs\2026-12-19-media_viewer-mutants-3` is ready
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-19-media_viewer-mutants-3`
**Data check**: new files from the same commit the earlier sets used (`main` at `9a8d70f`), each whole file identical to its blob (exported with `git show`), with the tests left out: `feature-cache-store.js` and `main/module-registry.js`. Claude's scan found no personal data, credentials, private paths or URLs; nothing masked

## Prompt

```text
You are writing mutants for the JavaScript code in this folder. It is part of an Electron desktop app for browsing and rating local images and videos: the store that keeps each folder's image feature cache (read, filled, saved in batches, locked), and the main process's module registry, which validates add-on module manifests and resolves their dependencies. The folder holds those two modules at one commit and nothing else: no tests, no docs, no git history, no data and no .env. Their file and lock access goes through injected helpers that are not here.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in the feature-cache store and the module registry would lose, tear or wrongly keep cached features, save when it must not or skip a needed save, read a stale or foreign cache, accept a bad or oversized module manifest, miss a dependency cycle, or enable the wrong module?

Write 25 mutants, about 5 for each area below, in this order. Read each area's code before writing its mutants.

1. Save decisions: in feature-cache-store.js, droppedWorkMessage, count, refusalMessage, coversFolder, decideSave and round. Is a save allowed, refused or deferred for the right reason, and is each message and count right?
2. Visits, reads and new features: in feature-cache-store.js, FeatureCacheStore's constructor, isCurrent, beginVisit, endVisit, getState, needsRead, _isDirty, putFeature, putClip, markChanged, ensureRead, _read and _readFailed. Is the cache read once for the right folder, and is every new feature kept and marked for saving?
3. Saving: in feature-cache-store.js, FeatureCacheStore's requestSave, saveIfDirty, flush, finishExtractionRun, _freeze, _save, _writeBatch, _refused, _folderName, _rereadThenSave, acquireLock, startAutoSave and stopAutoSave. Is every change saved once, in whole batches, under the lock, and never over a newer cache?
4. Manifest checks: in main/module-registry.js, isPlainObject, isEmpty, stripBom, checkIdList, checkFolderFiles, checkUses, checkContributes, checkWorkers, checkLegacyKeys and validateManifest. Is every bad, oversized or unknown manifest field refused, and a good manifest accepted?
5. The registry: in main/module-registry.js, describeCycle, findCycles and createModuleRegistry. Are dependency cycles found, modules enabled and disabled in the right order, and their saved state kept?

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: cached features lost, torn or kept when they should go, a save made when it must not be or skipped when needed, a stale or foreign cache read, a bad or oversized manifest accepted, a dependency cycle missed, or the wrong module enabled or its state lost.
- Is a realistic slip: an inverted or wrong comparison, an off-by-one, the wrong variable or argument, a missing await, a wrong array index or slice, a dropped or misplaced line, an error swallowed or raised in the wrong place, a wrong default or return value, a step done in the wrong order.
- Is small: usually one to three lines, one fault per mutant. Use more than one block only when one fault really spans two places.
- Still imports and compiles: no syntax errors, no removed imports, no renamed functions that other code calls.
- Changes behaviour. Don't write a change that behaves exactly like the original, and don't change only a log message, a comment or a docstring.
- Isn't a repeat: no two of your mutants make the same fault in the same place.

Write all your mutants into one file, MUTANTS.md, in this folder, in exactly this format. The example's file and lines are made up:

## M01: the manifest check accepts one dependency past its cap
Why: a manifest listing too many dependencies would be accepted.
File: example.js
<<<<<<< ORIGINAL
    if (deps.length > MAX_DEPS) return 'too many dependencies';
=======
    if (deps.length > MAX_DEPS + 1) return 'too many dependencies';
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

Kept (row 80): 25 planted bugs, 21 caught, 4 survived. G1 (2026-12-22, `docs/planning/plans/2026-12-20_g1-security-test-gaps.md`) wrote a test for M07, which catches it, and ruled M13 equivalent in outcome: main refuses the write anyway. M09 and M19 are filed in BACKLOG 🟤 [2026-12-22], not yet ruled.
