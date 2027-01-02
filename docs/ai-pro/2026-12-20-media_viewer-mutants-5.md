# AI Pro request: a fourth-set blind mutant round on the similarity sort's algorithms and the tested image features (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Neighbor-graph build parallelization (workstream #7)" (`../media_viewer/docs/planning/BACKLOG.md:2077`), which names the graph build in `sorting-worker.js`, under "Keep improving how the AI sort ranks the user's media" (`../media_viewer/docs/planning/TODO.md:54`): a mutant the tests miss is a fault the faster build would carry. The round covers only code with tests; the untested functions (in `feature-extractor.js`, `extractFeatures` and eight helpers; in `sorting-worker.js`, the simple and VP-tree sorts and the message handler) go to the project as a list instead
**Deadline**: 2026-12-21
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-20-media_viewer-mutants-5`
**Data check**: new files from the same commit the earlier sets used (`main` at `9a8d70f`, consent 2026-12-18 in `docs/projects.md`), each whole file identical to its blob (exported with `git show`), with the tests left out: `modules/similarity/workers/sorting-worker.js` and `feature-extractor.js`

## Prompt

```text
You are writing mutants for the JavaScript code in this folder. It is part of an Electron desktop app for browsing and rating local images and videos. modules/similarity/workers/sorting-worker.js orders files so similar pictures sit together, using perceptual-hash strings or image-embedding vectors: a heap, a vantage-point tree, a nearest-neighbour graph, a minimum spanning tree and its walk. feature-extractor.js turns a small picture into the numbers a like/dislike model reads; this round covers only its colour, histogram and quality helpers. The folder holds those two modules at one commit and nothing else: no tests, no docs, no git history, no data and no .env.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in the heap, the vantage-point tree, the distances, the spanning-tree and embedding sorts and the image helpers would drop, duplicate or misplace a file in the similarity order, start it away from the file on screen, or put a wrong value in a feature?

Write 20 mutants, about 7 for each area below, in this order. Read each area's code before writing its mutants.

1. Heap and vantage-point tree: in modules/similarity/workers/sorting-worker.js, MinHeap (push, pop, bubbleUp, bubbleDown, size, isEmpty) and VPTree (buildTree, partition, quickSelect, findNearest, findKNearest). Could pop return something other than the minimum, or pruning skip the true nearest neighbour when files are excluded or distances tie?
2. Distances and the spanning-tree and embedding sorts: in sorting-worker.js, calculateHammingDistance, calculateCosineDistance, sortMediaBySimilarityMST and sortMediaBySimilarityClip. Could the order drop or duplicate a file, start away from the file on screen, or put files without a hash or vector anywhere but last?
3. Image helpers: in feature-extractor.js, rgbToHsl, computeHistogram, mean, stdDev, computeSharpness, computeSymmetry, computeVisualBalance, computeColorHarmony and computeNoiseLevel only. Could hue wrap-around, a bin edge or a normalisation slip put a value in the wrong place or outside its range?

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: similar pictures placed apart, a file dropped or duplicated in the order, the order starting away from the file on screen, files without a fingerprint misplaced, or a wrong number fed to the like model.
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

Kept (row 88 of the 2026-12-18 top-up): 20 planted bugs, 11 caught by the unit suite. The 9 tests the hub drafted for the gaps went in as `tests/**/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted. Two bugs in today's code came with them, both true by reading and both in BACKLOG, not repaired: the CLIP sort's nearest-file search is not exact, and reds on both sides of hue 0 read as cyan.
