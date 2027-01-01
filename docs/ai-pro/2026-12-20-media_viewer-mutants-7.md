# AI Pro request: a fifth-set blind mutant round on tournament sessions, the on-screen order and the one-sort rule (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Move tournament mode out of the core app into an add-on/plugin" (`../media_viewer/docs/planning/BACKLOG.md:350`), which names `tournament.js`, and "Hash sort + AI sort are not mutually exclusive — separate undo for each is confusing" (`:459`), which rests on `core/order.js` and `core/sorting.js`: a mutant the tests miss is a fault either change would carry
**Deadline**: 2026-12-21
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-20-media_viewer-mutants-7`
**Data check**: new files from the same commit the earlier sets used (`main` at `9a8d70f`, unchanged on main since

## Prompt

```text
You are writing mutants for the JavaScript code in this folder. It is part of an Electron desktop app for browsing and rating local images and videos. tournament.js runs Tournament mode's session: start, picks and draws, apply, discard, resume a save, and drop files that left the folder, with saves delayed briefly so a burst of picks becomes one write and each folder having its own write queue. core/order.js is the one place the on-screen file order changes: it lays a computed order over the live list, refuses when the run is stale or the user moved since, and does Restore Order. core/sorting.js makes sure only one sort runs at a time and formats the sort's timing line. Their file moves, saves and the app's state are injected and not here. The folder holds those three modules at one commit and nothing else: no tests, no docs, no git history, no data and no .env.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in the tournament's lifecycle, its save queue, resuming a save, applying an order, Restore Order and the one-sort rule would lose or misplace a tournament's progress, apply an unfinished tournament, drop or duplicate a file in the order, apply an order when it should refuse, or let two sorts run at once?

Write 25 mutants, about 5 for each area below, in this order. Read each area's code before writing its mutants.

1. The tournament's lifecycle: in tournament.js, handleStartClick, handlePairResult, handlePairDraw, handleApply, handleDiscard, getProgressText and getTierBreakdownText. Could start, apply or discard act on the wrong folder, apply an unfinished tournament, or a queued write bring back a discarded save?
2. The tournament's save queue: in tournament.js, _schedulePersist, _drain, _startWrite, waitForWriteTo, releaseEngine, flush, flushPending and cancelPending. Could a pick be lost, written to the wrong folder or twice at once, or a quit finish before every write lands?
3. Resuming and reconciling: in tournament.js, isLoadableState, validateStateFile, reconcileWithFiles and handleResumeReconciled. Could a valid save be refused or a bad one accepted, or a file that left the folder stay in the tournament?
4. Applying an order: in core/order.js, alignToLive, entryToken, takeUserMark, userActedSince, OrderController.commit, onWillChange, willChange and current. Could an order drop or duplicate a file, or be applied when it should be refused?
5. Restore Order and the one-sort rule: in core/order.js, originalOverLive, restore and restoreForTournament; in core/sorting.js, SortState (begin, end, isRunning, owner, controller, abort) and formatSortPerf. Could Restore Order restore the wrong order or run during a sort, two sorts run at once, or a late end clear a newer run?

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a tournament's progress lost, misplaced or brought back after a discard, an unfinished tournament applied, a file dropped or duplicated in the on-screen order, an order applied when it should be refused, the wrong order restored, or two sorts running at once.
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

Kept (row 107 of the 2026-12-18 top-up): 25 planted bugs, 19 caught by the unit suite. The 5 tests the hub drafted for the gaps went in as `tests/**/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted. The bug in today's code that came with them (a late Apply drops the next folder's tournament) is repaired, with its second half in the renderer: `tests/tournament-summary.test.js`.
