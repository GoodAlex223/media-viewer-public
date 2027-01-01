# AI Pro request: a ninth-set blind mutant round on the similarity sort's perceptual-hash routes (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "`main-thread-hash.js`'s test gaps" (`../media_viewer/docs/planning/BACKLOG.md:1227`) and "`hash-worker.js`'s test gaps" (`:1237`), with "A malformed message to the hash worker throws outside its `try`" (`:1236`): a mutant the tests miss is a hash that drifts between the two routes and splits the folder's hash cache, or a parity check that passes a defect
**Deadline**: 2026-12-28
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-26-media_viewer-mutants-11`
**Data check**: four new files from the same commit the earlier sets used (`main` at `9a8d70f`

## Prompt

```text
You are writing mutants for the JavaScript code in this folder: the perceptual-hash routes of an Electron app's similarity sort, which groups a folder's images by how they look. modules/similarity/ui/perceptual-hash.js holds the one blockhash both routes share: 256x256 RGBA pixels become 16x16 block means, then a 256-character string of 0s and 1s that is cached per folder, so any drift between the routes splits the cache. modules/similarity/workers/hash-worker.js is a module Web Worker: it sniffs the image type from the first bytes, decodes through ImageDecoder or createImageBitmap onto a fresh OffscreenCanvas, and its message handler, installed only when the file runs as a worker, fetches the app URL it is given or takes posted bytes. modules/similarity/ui/main-thread-hash.js is the page's fallback and reference route: it draws an image, a video frame at 0.1 s or a JPEG XL's first frame on a fresh canvas under a 30-second timeout, and paints the two canary images the worker pool checks a worker against. modules/similarity/ui/hash-parity.js is a diagnostic mode that hashes every image through both routes, classifies the differences (a rounding of one colour step on JPEG or lossy WebP is the one accepted exception) and writes a report, without sorting or writing a cache. The files import isVideoPath, ABORTED and untilAborted from hash-pool.js, and injected host functions (isJxl, decodeJxl, releaseVideo, toMediaUrl); assume these work as their names say. Write at most two mutants in handleMessage.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in the shared blockhash, the worker's decoding and messages, its container walk, the main-thread route and the canaries, and the parity diagnostic would make the two routes give different hashes for the same image, accept a file that is not an image or misroute a type, leak a timer, a video or an object URL, or let a failed, cancelled or defective run pass?

Write 25 mutants, about 5 for each area below, in this order. Read each area's code before writing its mutants.

1. The one blockhash: in modules/similarity/ui/perceptual-hash.js, all (HASH_CANVAS_SIZE, HASH_BITS, countDifferences, blockhash). Could the block size, the grey weights, the median index or the > comparison drift, or a length mismatch be miscounted?
2. Worker decoding: in modules/similarity/workers/hash-worker.js, sniffImageType, isYuvFormat and hashBytes. Could a type be misrouted, a file that is not an image be accepted, the order of closing the frame, decoder and bitmap break, or the draw size go wrong?
3. Worker messages and the container walk: in hash-worker.js, handleMessage (at most two mutants: its type filter, res.ok, the byteOffset slice, the transfer list and the error reply's id) and hasIccProfile (the JPEG, PNG and WebP walks with their fill-byte, SOS, length and padding rules).
4. The main-thread route and the canaries: in modules/similarity/ui/main-thread-hash.js, all (MAIN_ROUTE_TIMEOUT_MS, hashDrawn, hashImageUrl, hashFile's video, JXL and image branches, the clean-up, releaseVideo, the order of revoking the object URL, the reject messages; makeCanaryImages, paintCanary, makeCanaryBlob). Could a timer leak, a video stay unreleased, a URL be revoked too early, or a canary change?
5. The parity diagnostic: in modules/similarity/ui/hash-parity.js, all (readParityFlag, classifyParity's counts and verdict, formatParityLines' cap and canary line, runHashParity's video count, canary-first order, two passes, cancellation, leaveUnmeasured). Could a failed or cancelled run pass, or a defect be accepted as the rounding exception?

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a hash that differs between the two routes for the same image (a split cache and a wrong grouping), a file that is not an image accepted or a type misrouted, a leaked timer, video or object URL, or a failed, cancelled or defective parity run reported as passing.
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

Kept (row 47): 25 planted bugs, 15 caught by the unit suite. The 9 tests the hub drafted for the gaps went in as `tests/**/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted. The tenth gap, which the hub's checker could not run (a refused file in the hash worker), got a test here: `tests/gap-hash-worker-refused-file.test.js`. The bug in today's code that came with them (a stalled video kept its address) is repaired.
