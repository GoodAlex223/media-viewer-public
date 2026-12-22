# AI Pro request: a fourth-set blind mutant round on the module host and the similarity hash pool (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2026-12-22
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Measure the module store's cost at P1b's scale" (`../media_viewer/docs/planning/BACKLOG.md:761`), which names `core/module-host.js`, and "The similarity perf line's `fallback` count includes videos" (`:1145`), whose counter is in `hash-pool.js`: a mutant the tests miss is a fault either change would build on
**Deadline**: 2026-12-21
**Uploads**: none: the folder `C:\ai-pro-runs\2026-12-20-media_viewer-mutants-4` is ready
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-20-media_viewer-mutants-4`
**Data check**: new files from the same commit the earlier sets used (`main` at `9a8d70f`), each whole file identical to its blob (exported with `git show`), with the tests left out: `core/module-host.js` and `modules/similarity/ui/hash-pool.js`. Claude's scan found only the app's own name, and no personal data, credentials, private paths or URLs; nothing masked

## Prompt

```text
You are writing mutants for the JavaScript code in this folder. It is part of an Electron desktop app for browsing and rating local images and videos. core/module-host.js starts the app's optional feature modules in dependency order with a time limit, gives each a frozen host object (its own settings, notifications, a per-folder file store, sorting and order access), switches off a module that crashes or is too slow, and stops them in reverse order on quit. modules/similarity/ui/hash-pool.js computes image fingerprints on a few background workers, with a main-thread lane for videos and failures, a retry for a crashed worker, a canary check before workers are trusted, and Cancel. The folder holds those two modules at one commit and nothing else: no tests, no docs, no git history, no data and no .env. Their workers, storage and main-process bridge are injected and not here.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in activating modules, the per-folder visits and file store, the host's other services, the hash pool's dispatch and its canary would start a failed module or its dependents, send a save to the wrong folder or lose it, let one module act for another, lose, double or misroute a hash, or ignore Cancel?

Write 25 mutants, about 5 for each area below, in this order. Read each area's code before writing its mutants.

1. Activation: in core/module-host.js, the ModuleHost constructor, start, _run, _activate, outcome and list. Could a module that throws, has no activate or runs past the time limit still be marked active, or a dependent of a failed module start?
2. Visits and the folder-file store: in module-host.js, beginVisit, endVisit, _snapshot and fileEntry, and inside _newRecord the refusal, issue, writeReply, folderFile (read, write, delete) and folder.current parts, plus deactivateAll's wait for writes in flight. Could a write after its visit ended, or from a failed module, still go through, land in the wrong folder, or a failed read come back as absent?
3. The host's other services and teardown: in module-host.js, _newRecord's settings, ui, live, on, sorting, order, services and media parts, _fanOut, _handlers, _callHandler, collectStashes, fileRemoved, fileRestored, orderChanged, _dropContributions, deactivateAll and sorters. Could a disposed module still act, a module get another's setting or stash, or one throwing handler stop the rest?
4. Pool dispatch: in modules/similarity/ui/hash-pool.js, the HashPool constructor, hashFiles, _pump, _runWorkerTask, _attemptOnWorker, _runMainTask, _ensureWorker, _failSlot, _post, _freeSlot, _stopRun, _notify, terminate, TaskQueue and isVideoPath. Could a crashed file be retried twice or lost, two main-lane files run at once, or a stopped run keep dispatching?
5. The canary and the sort's wrapper: in hash-pool.js, checkCanary, _runCanary, _compareCanaryImages, _withCanaryTimeout, _takeSlot, _canaryImage, comparePixels, hashThroughPool, untilAborted, newHashStats and withWorkerErrors. Could a one-byte difference or a hung lane pass the canary, or the wrapper store a stale hash, miscount worker against fallback, or log too much?

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a failed module or its dependents started, a crash in one module taking others down, a save sent to the wrong folder or lost on quit, one module reading or changing another's state, a hash lost, doubled or wrong, a bad worker trusted, or a run that ignores Cancel.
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

Kept (row 87): 25 planted bugs, 22 caught, 3 survived (M01, M08, M17). G1 (2026-12-22, `docs/planning/plans/2026-12-20_g1-security-test-gaps.md`) filed in BACKLOG 🟤 [2026-12-22], one entry each, not yet ruled real or equivalent.
