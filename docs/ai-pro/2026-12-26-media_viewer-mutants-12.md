# AI Pro request: an eleventh-set blind mutant round on the renderer's small core services (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: P4a, the `features` module, in block 1 of the 2027 plan (`../media_viewer/docs/planning/ROADMAP.md:31`, after January's ranking test), which moves `feature-cache-transport.js` and the features service (`../media_viewer/docs/planning/BACKLOG.md:1078`), and "`tests/media-url.test.js`: check the value, not the variable name" (`:1361`) and the progress card rows (`:1339`, `:1341`): a mutant the tests miss is a CLIP vector packed into the wrong slot, a JXL decode queue that stalls or lets decodes time each other out, a progress card or notice that disappears or stays wrongly, or a media URL that does not round-trip
**Deadline**: 2026-12-29
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-26-media_viewer-mutants-12`
**Data check**: six files from `main` at `2d9067e`, unchanged since `9a8d70f`, the commit of the runner's copy, each whole file identical to its blob, with the tests left out: `core/media.js`, `core/progress.js`, `core/notifications.js`, `core/features-service.js`, `feature-cache-transport.js` and `media-url.js`, 19 KB. None starts or stops a program, deletes a file or uses the network

## Prompt

```text
You are writing mutants for the JavaScript code in this folder: small services of an Electron desktop app that browses and rates the user's own images and videos. core/media.js is a queue that lets one JPEG XL decode run at a time for the image-hash sort, each turn bounded by a timeout and skipped when its abort signal fired, and waits for an animated file's stream to complete before the next turn. core/progress.js is the progress card: a pure view-model (computeSortProgressView) and one element that serves two forms, the sort card (phase, bar, counts, Cancel) and a plain-text notice. core/notifications.js shows the bottom-right notices: at most five, at most two info notices, sticky ones exempt from both limits, an optional action button, click to copy, automatic closing by type. core/features-service.js is what a module reads of the image features (enabled, a file's CLIP vector, extraction) and announces the CLIP toggle synchronously to its listeners. feature-cache-transport.js packs a slice of cached feature entries into typed-array buffers (64 features and 512 CLIP values per file, with a has-CLIP flag) for transfer between processes. media-url.js builds the app-scheme URL a media file is loaded by, the whole path in one encoded segment.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in the JPEG XL decode queue, the progress card, the notices, the features service, the feature packing and the media URL would stall or reorder the decode queue, leak a timer, show the wrong progress or drop a card another task owns, lose or keep notices wrongly, deliver the CLIP toggle late or to the wrong listeners, pack a vector into the wrong slot or mark it present when it is not, or build a URL that does not round-trip?

Write 16 mutants, about 4 for each area below, in this order. Read each area's code before writing its mutants.

1. The decode queue: in core/media.js, all (HASH_JXL_TURN_TIMEOUT_MS, the constructor's defaults, toUrl, isJxl, releaseVideo, decodeJxlForHash: the bound and its timer, the abort check, the tail chaining and its whenComplete wait).
2. The progress card: in core/progress.js, all (computeSortProgressView's count check, grouping and percentage; ProgressCard's updateText, clear, clearIfOrphaned and updateSort, and which form each leaves the element in).
3. The notices: in core/notifications.js, all (the five-notice and two-info limits, sticky handling, the action button and who closes it, click to copy, the close button, the automatic closing by type and the autoCloseErrors setting).
4. Features, packing and URLs: core/features-service.js (each pass-through, onEmbeddingsToggled, emitEmbeddingsToggled and its listener order), feature-cache-transport.js (packFeatureChunk: the offsets, the has-CLIP flag, sizes and mtimes) and media-url.js (MEDIA_URL_PREFIX, toMediaUrl).

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a decode queue that stalls, reorders or lets decodes time each other out, a leaked timer, wrong progress shown or a card another task owns removed, notices lost or kept wrongly, the CLIP toggle delivered late or to the wrong listeners, a feature vector in the wrong slot or marked present when absent, or a media URL that does not round-trip.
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

Kept (row 65): 16 planted bugs, 13 caught by the unit suite. The 3 tests the hub drafted for the gaps went in as `tests/**/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted. The bug in today's code that came with them (a second notice removed the sort's card) is repaired.
