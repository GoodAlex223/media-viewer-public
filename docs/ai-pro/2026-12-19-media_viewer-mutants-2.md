# AI Pro request: a second blind mutant round on the tournament, the compare queue, skips and stored lists (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2026-12-22
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Move tournament mode out of the core app into an add-on/plugin" (`../media_viewer/docs/planning/BACKLOG.md:323`) and "Track skips on non-AI orders too, so \"Dislike N skipped\" works during and after a VP-Tree sort" (`../media_viewer/docs/planning/BACKLOG.md:171`): moving the tournament and widening skip tracking both lean on these modules' tests, and a mutant the tests miss is a fault the move would carry
**Deadline**: 2026-12-21
**Uploads**: none: the folder `C:\ai-pro-runs\2026-12-19-media_viewer-mutants-2` is ready
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-19-media_viewer-mutants-2`
**Data check**: new files from the same commit the first set's row 61 used (`main` at `9a8d70f`), each whole file identical to its blob (exported with `git show`), with the tests left out: `tournament-engine.js`, `compare-queue.js`, `like-or-skip.js`, `coalescing-saver.js`, `storage-migration.js` and `recent-folders.js`. Claude's scan found no personal data, credentials, private paths or URLs; nothing masked

## Prompt

```text
You are writing mutants for the JavaScript code in this folder. It is part of an Electron desktop app for browsing and rating local images and videos: its Swiss tournament engine, the compare-mode queue, the like-or-skip flow, a coalescing saver, a one-time storage migration and the recent-folders list. The folder holds those six modules at one commit and nothing else: no tests, no docs, no git history, no data and no .env. They are pure logic or close to it, used by the app's renderer.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in the tournament, the compare queue, the skip tracking, the saver, the migration and the recent-folders list would pair, rank or tier files wrongly, show the wrong pair, lose an undo or apply it twice, lose or miscount a skip or a rating, drop or corrupt saved state, or keep a bad entry?

Write 24 mutants, about 6 for each area below, in this order. Read each area's code before writing its mutants.

1. The Swiss strategy: in tournament-engine.js, UNDO_HISTORY_CAP, MAX_ROUNDS, InvalidTournamentStateError, the validators from isPlainObject to validateTournamentState, and SwissStrategy, all its methods. Are pairs built without repeats, results and draws scored right, removed files handled, tiers and progress right, and a bad saved state refused?
2. The tournament engine: in tournament-engine.js, TournamentEngine, all its methods. Is the current pair right, is every result and undo applied once and in order, and is the history kept within its cap?
3. The compare queue and skips: compare-queue.js and like-or-skip.js, all of each. Does the cursor land on the right pair after a move, skip, removal or undo, and is every skip tracked, counted and weighted right?
4. Saving and stored lists: coalescing-saver.js, storage-migration.js and recent-folders.js, all of each. Is every save request saved with the latest data and none lost, is stored data migrated without loss or overflow, and is the recent-folders list bounded, valid and in order?

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: files paired, ranked or tiered wrongly, the wrong pair shown, an undo lost or applied twice, a skip or rating lost or miscounted, saved state dropped, torn or over its bounds, or a bad or extra recent-folder entry kept.
- Is a realistic slip: an inverted or wrong comparison, an off-by-one, the wrong variable or argument, a missing await, a wrong array index or slice, a dropped or misplaced line, an error swallowed or raised in the wrong place, a wrong default or return value, a step done in the wrong order.
- Is small: usually one to three lines, one fault per mutant. Use more than one block only when one fault really spans two places.
- Still imports and compiles: no syntax errors, no removed imports, no renamed functions that other code calls.
- Changes behaviour. Don't write a change that behaves exactly like the original, and don't change only a log message, a comment or a docstring.
- Isn't a repeat: no two of your mutants make the same fault in the same place.

Write all your mutants into one file, MUTANTS.md, in this folder, in exactly this format. The example's file and lines are made up:

## M01: the recent-folders list keeps one entry past its cap
Why: the stored list would grow past its bound and show a stale folder.
File: example.js
<<<<<<< ORIGINAL
    return list.slice(0, MAX_ENTRIES);
=======
    return list.slice(0, MAX_ENTRIES + 1);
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

Kept (row 76): 24 planted bugs, 21 caught, 3 survived (M02, M05, M21). G1 (2026-12-22, `docs/planning/plans/2026-12-20_g1-security-test-gaps.md`) filed in BACKLOG 🟤 [2026-12-22], one entry each, not yet ruled real or equivalent.
