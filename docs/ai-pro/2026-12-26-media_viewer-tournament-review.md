# AI Pro request: a second read of the tournament and order core (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "No test that a pair already played is recognized in either order" (`../media_viewer/docs/planning/BACKLOG.md:670`) and "No test that the lone opponent of a removed file gets its bye win" (`:671`), and P6b, the `tournament` module, planned for block 5 (`../media_viewer/docs/planning/ROADMAP.md:153`): tournament Apply moves a whole folder of the user's files into tier folders in one call, and this code has had mutant rounds but no review
**Deadline**: 2026-12-29
**Uploads**: none
**Save the result as**: the file `findings-gemini.md` in `C:\ai-pro-runs\2026-12-26-media_viewer-tournament-review`
**Data check**: code only, exported from `main` at `2d9067e` (all four source files unchanged since `9a8d70f`) with `git show`: `tournament-engine.js`, `tournament.js`, `core/order.js`, `core/sorting.js` and their seven unit, integration and end-to-end tests, 11 files, 223 KB; `compare-queue.js` (reviewed in row 42 of the first top-up) and the e2e helper left out

## Prompt

```text
You are reviewing the tournament mode of an Electron desktop app that sorts the user's own media folders. The engine runs Swiss-style rounds of pairwise picks over a folder's files, keeps an undo history, saves its state beside the media folder and reads it back as untrusted input; Apply then moves every file into tier folders in one call, so a pairing, pruning or undo bug misplaces a whole folder at once. core/order.js is the only place the on-screen list is assigned, and a wrong commit there puts a different file under the cursor.

This folder holds a code-only export:
- tournament-engine.js: the engine, the Swiss strategy, undo and the saved state;
- tournament.js: the renderer-side manager (resume, persistence, Apply);
- core/order.js and core/sorting.js: the on-screen order;
- tests/: the unit, integration and end-to-end tests for these. The e2e test imports ./helpers/electron-app.js,
  which is not included.
Nothing in the export is masked.

Rules for this task:
- Read only the files in this folder. Do not open files outside this folder, run terminal commands, browse the web,
  or change the files.
- You have an export, not the repository. When a point depends on code you cannot see, say so.

Write your answer to a new file in this folder named findings-gemini.md:
1. First line: "Model: " followed by the model you run as, if you know it.
2. One section per question below, in order, each answer with file:line evidence. Say plainly when the code
   already handles the case.
   a. Swiss pairing across odd counts, byes, draws, avoiding repeat pairs and the first round's seeding: can a file be dealt twice in a round, never dealt, paired with itself, or gain more than one win per round? Does every round's pairing finish?
   b. Removing a file in the middle of a round (prune, skip, special move, reconcile): what happens to its opponent, the queued pairs, byes, win counts and the round's completion? Can isComplete() be wrong either way?
   c. Undo across the shared stack (picks, draws, round-boundary snapshots, tracked removals, the 100-entry cap, clearHistory, dropEntry): does each undo restore exactly the earlier engine and strategy state, and what changes at the cap?
   d. Saved state: is the serialize-deserialize round trip exact? Do validateTournamentState and validateStrategyState accept a hand-edited or foreign state that later throws, loops, puts files in the wrong tier or grows without bound?
   e. Resume (isLoadableState, validateStateFile, reconcileWithFiles, handleResumeReconciled): how are added, removed or renamed files handled, and does the engine stay consistent afterwards?
   f. Apply: does the assignment map always match the summary (getTierBreakdown) and cover every file exactly once? What does the renderer do with a partial failure?
   g. Persistence (the debounce, the per-folder write chain, flush, flushPending, releaseEngine, cancelPending): across picks, folder switches and quitting, can the engine and the file on disk disagree?
   h. core/order.js and core/sorting.js: can alignToLive, commit, restore or restoreForTournament drop, duplicate or reorder a file, or commit over something the user did during a sort? Can an old run's end() or abort() affect a newer run? Which of these do the tests pin, and which tests cannot fail?
3. Other real problems you notice on the way (wrong logic, unhandled failures, security holes, tests that cannot
   fail), each with file:line, how it fails, and the smallest fix.
4. Mark every finding high, medium or low, say how sure you are, and name the test that would pin it.
Skip style and wording preferences. Write no other file.
```

## Picked up

Kept (row 58). Read by a helper against the code, and every finding acted on was checked again. Most of its High ones are stopped by a guard the review could not see, or need a hand-edited save. Repaired: a failed last save is tried again, and a failed Apply no longer drops the last pick. In BACKLOG: free wins after many files leave, the second bye, the folder order lost under a similarity sort, two tests that cannot fail. See `docs/planning/plans/2027-01-01_hub-results.md`.
