# AI Pro request: a blind mutant round on the tournament: dealing the rounds, wins, undo, the saved state, its dialogs and the pair on screen (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "P6b, the `tournament` module (10)" in block 5 of the 2027 plan (`../media_viewer/docs/planning/ROADMAP.md:35` at `fa4bfd2`), which moves all of this code, with "Suites keep their assertions and stay green" as its measure (`../media_viewer/docs/planning/GOALS.md:27`), and "**Tournament engine re-key after a suffixed special-move undo**" (`../media_viewer/docs/planning/BACKLOG.md:1536`), which changes the engine: a mutant the tests miss is a fault that such a change can bring in unseen, a pick lost or a file in the wrong folder at the end
**Deadline**: 2027-01-05
**Uploads**: none
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-30-media_viewer-mutants-17`
**Data check**: two files from `main` at `9a8d70f`, the commit of the runner's copy, both unchanged at `fa4bfd2`, today's `main`, with the tests left out: `tournament-engine.js` whole (26 KB) and `media-viewer.js` with 13 of its methods, the other lines blank so the line numbers hold (41 KB)

## Prompt

```text
You are writing mutants for the JavaScript code in this folder: the tournament of an Electron desktop app that browses and rates the user's own images and videos. In Tournament mode the user picks the better of two files, pair after pair, for a set number of rounds. In the end Apply moves every file into a folder named after its number of wins, so a pick that is lost, counted for the wrong file or taken back wrongly puts files in the wrong folder. tournament-engine.js holds the picks. SwissStrategy deals each round's pairs among files with the same number of wins, and avoids two files that have met. A file left over is carried down to the next group, and the last one gets a bye, which counts as a win. A draw gives both files a win, or neither. When a file leaves in the middle of a round, its opponent is paired with another freed one or gets a bye. TournamentEngine wraps the strategy. It keeps the history for undo, at most 100 entries: the user's picks, the user's moves to the special folder (kind 'special'), and files that the app took out by itself (kind 'prune'), which the next undo takes back along with the user's own last action. It also makes the saved state, and checks one before it is used, because the file travels with the folder. media-viewer.js holds the app's side, methods of its main class: the dialogs that start, resume, leave and finish a tournament, and the drawing of the pair on screen. There every line outside these methods is blank, so the line numbers match the real file; the methods are at 3052-3068, 5429-5437, 5495-5630, 5748-5836, 5889-6023, 6036-6068, 6082-6163, 6271-6298 and 6511-6599. Not included, and to be taken as working: the manager this.tournament (engine, handleStartClick, handleResumeReconciled, validateStateFile, isLoadableState, handleApply, handleDiscard; flush writes what is still to be saved, and lastWriteFailed then says whether that failed; _schedulePersist saves soon; waitForWriteTo waits for a folder's running write), showTournamentPairFast (draws two files), removeFileFromList, getMediaIndex (a file's place in the list, or -1), _pruneUnlistedEngineFiles, buildAiSeedingPairings, _enterResumedTournamentUI, the change of mode, the notices, and handleTournamentUndo.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in dealing the rounds, counting wins and byes, taking a file out, undoing, saving and checking the state, starting, resuming, leaving and finishing a tournament, and drawing its pair would lose a pick or give it to the wrong file, let two files meet again needlessly or a file sit out twice, put a file in the wrong folder at the end, bring a tournament back wrongly or throw a saved one away, or show a pair that the tournament is not on?

Write 24 mutants, about 4 for each area below, in this order. Read each area's code before writing its mutants.

1. Dealing a round: in tournament-engine.js, SwissStrategy's init, _pairKey, _shuffle and _buildRoundPairings (seeded pairs and the files they leave out, the groups by wins and their order, the file carried down and whom it meets, a rematch only when nothing else is left, who gets the bye and what it counts).
2. Counting wins, and a file that leaves: in tournament-engine.js, SwissStrategy's recordResult, recordDraw, removeFile, captureUndo, applyUndo, getTier and getProgress (whose win, a pair given in the other order, a pair that isn't the current one, the freed opponents and their byes, what a removed file leaves behind, a snapshot against the short form of an undo, the numbers shown).
3. The history and the saved state: in tournament-engine.js, TournamentEngine's constructor, getCurrentPair, recordResult, recordDraw, undo, _isUserEntry, peekUndoEntry, peekUndoKind, undoUserAction, removeFile, clearHistory, dropEntry, getTierBreakdown, serialize and deserialize, SwissStrategy's serialize and deserialize, and validateStrategyState and validateTournamentState (what an entry must hold, prunes among the user's entries, which entry is dropped, the files of the engine against those of the strategy, copies against shared lists, each check of a saved state, an old version, what a resumed tournament starts with).
4. Starting and resuming: in media-viewer.js, enterTournamentMode, _endTournamentEntry, _tournamentPromptOpen, _closeTournamentPrompts, showTournamentConfigModal and showTournamentContinuePrompt (a save that can't be read against none and against a broken one, another folder opened during a wait, a sort that is running, the rounds as typed, the seeding, what Start, Continue, Start over and Cancel do and in which order, a start that fails).
5. Leaving and finishing: in media-viewer.js, showTournamentLeavePrompt, _escapeLeavePrompt and showTournamentSummaryModal (saved before it is left, a save that failed, Discard, Cancel and Escape, what comes after the choice, the tiers and their bars, when Undo is offered, an Apply that fails or is refused).
6. Drawing the pair: in media-viewer.js, showTournamentPair, _runTournamentRenderLoop, _renderTournamentPairOnce and _skipFailedTournamentFile (a request that comes during a drawing, the end of the tournament, a file that has left the list, left against right, the first pair after Single mode, a file that can't be loaded, a late event of an old element, what an undo needs).

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: a pick lost, or counted for the wrong file, a file that ends in the wrong folder, a needless rematch or a second bye, an undo that brings back the wrong state or loses the user's entry, a good save refused or thrown away or a bad one accepted, or a pair on screen that the tournament is not on.
- Is a realistic slip: an inverted or wrong comparison, an off-by-one, the wrong variable or argument, a missing await, a wrong array index or slice, a dropped or misplaced line, an error swallowed or raised in the wrong place, a wrong default or return value, a step done in the wrong order.
- Can't run for ever. This code has loops, and the program that tries your mutants asks it for pair after pair, so a fault that keeps a loop from ending would only hang the test. Leave these as they are, and where they are: getNextPair and isComplete; in _buildRoundPairings every "while" line and the lines with consumed[...] = true, remaining--, remaining -= 2 and head++; this.roundQueue.shift() in recordResult and recordDraw; the "while" line and the two orphans.shift() in removeFile; this.history.pop() in undo; the whole "while" loop of undoUserAction; the "while" line of _runTournamentRenderLoop, with this._tournamentRenderDirty = false after it; the i++, i--, j++ and k++ of every "for"; in _renderTournamentPairOnce the call of engine.removeFile, the check of _pruneDepth and _pruneDepth + 1; in _skipFailedTournamentFile the two lines that take the file out of the list and of the engine. A fault may never put back what a pass of a loop has just taken.
- Is safe to run: it starts no program, writes or deletes no file, and opens no network connection.
- Is small: usually one to three lines, one fault per mutant. Use more than one block only when one fault really spans two places.
- Still imports and compiles: no syntax errors, no removed imports, no renamed functions that other code calls.
- Changes behaviour. Don't write a change that behaves exactly like the original, and don't change only a log message, a comment or a docstring.
- Isn't a repeat: no two of your mutants make the same fault in the same place. An earlier round has made these faults, so leave them out: a queued pair of a saved state checked for one of its two files only; _pairKey without the sort; one round too many; a 'win' draw that reads the wrong file's wins; no win for the bye of a freed opponent; a snapshot only when the queue is empty already; left and right swapped in getCurrentPair; the history not cut at 100 in recordResult; no outcome on a draw's undo; the oldest entry undone instead of the newest; undoUserAction without its check for a history of prunes only; removeFile's snapshot taken after the removal; and two more: a carried-down file that prefers an opponent it has met; "Save & leave" without the await on flush.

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
- The ORIGINAL block is copied character for character from the file: whole lines, with the same indentation, quotes and spacing. Include enough lines that the block occurs exactly once in the file; a single short line such as "return true" often occurs more than once. Copy it from the file as you read it, never from memory. Lines 5566-5567, 5764-5766 and 6522-6523 of media-viewer.js are comments left out: no block may span them.
- The MUTANT block is the full replacement for those lines. To delete lines, leave it empty.
- The marker lines are exactly "<<<<<<< ORIGINAL", "=======" and ">>>>>>> MUTANT", each on a line of its own. Don't wrap the blocks in code fences.
- Before writing each mutant, re-open its file and check that the ORIGINAL block is there exactly once.

Rules:
- Edit, create or delete no file except MUTANTS.md in this folder.
- Do not write a plan or any other document for me to approve. Start with the first area.
- Do not start subagents. Do all the work in this conversation yourself.
- Run nothing, install nothing, and make no network requests. Do not use the browser. Stay inside this folder, and use file reads only.
- Don't look for tests, docs or anything outside this folder. They are not here, on purpose.
- If you cannot settle something, take the safest reading, note it under "Open questions", and continue. Do not stop to ask me.

Create MUTANTS.md in your first few minutes and add each area's mutants as soon as they are written, so that a stop loses nothing. After the last mutant, add a section "## Open questions" (or the word "none"), then a section "## Not reached" naming any function from the areas you did not read, and finally, as the file's last line: END OF MUTANTS (<number> written). Then stop.
```

## Picked up

Kept (row 135). The 4 tests the hub drafted for the gaps went in as `tests/gap-*-mNN.test.js`, each shown again on this branch to fail with its bug planted. The bug in today's code that came with them (a failed Undo closed the tournament's summary) is repaired.
