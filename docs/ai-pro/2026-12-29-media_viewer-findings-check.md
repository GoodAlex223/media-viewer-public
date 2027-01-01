# AI Pro request: twelve unverified findings of Claude's bug hunts, each put to a failing test by Gemini (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Always first: can lose something that cannot be rebuilt", January's first bug group with the ratings and picks (`../media_viewer/docs/planning/WEEKLY.md:25` at `fa4bfd2`), for C01 to C05; and "Keep improving how the AI sort ranks the user's media" (`../media_viewer/docs/planning/TODO.md:43`), for C06 to C12: five of these seven say that the sort learns from or ranks by wrong data. A finding proved by a failing test can go straight into a bug group with its test, and one whose test passes needs no more of the project's time
**Deadline**: 2026-12-29
**Uploads**: none
**Save the result as**: up to twelve test files, `c01.test.js` to `c12.test.js`, and `RESULTS.md` in `C:\ai-pro-runs\2026-12-29-media_viewer-findings-check\tests\new`
**Data check**: code and tests only, from `main` at `fa4bfd2`, the commit that both reports read and still today's `main`, with `git show`: 13 files, 196 KB, with `FINDINGS.md` and `PROMPT.md` 217 KB. Parts of ten source files (174 KB): the methods that the findings touch and their callers

## Prompt

```text
You are testing twelve claims about the JavaScript code of an Electron desktop app in which one person browses and rates their own images and videos. FINDINGS.md lists them, C01 to C12. Another reader made them from reading the code; nobody has run or checked them, and some may be wrong, in whole or in part. For each claim, write one small Vitest file that states what should happen. If the claim is true, its test fails on the code as it is today, on its own assertion. If the claim is wrong, the test passes. Either result is worth the same: what counts is that the test shows what this code really does.

Nobody will repair your tests. Another program will run each file on the real code, more than once. A test that fails for another reason than its assertion (an import, a missing stub, a TypeError, a timeout), or whose control fails, or that does not give the same result each time, is thrown away. You can't run anything yourself, so what counts is how carefully you read the code.

What the app does. Rating a file moves it on disk into the user's like, dislike or special folder; an undo moves it back. In Tournament mode the user picks the better of two files, round after round, and at the end Apply moves the files into folders by their number of wins. The AI sort trains a small model on the files of the like and the dislike folder and on files marked "Both good" or "Both bad", and then orders the open folder by predicted preference. Each file has 64 numbers taken from its picture and, when CLIP is on, a CLIP vector of 512 numbers.

What is in this folder:
- FINDINGS.md: each claim with its lines, its sequence, and what should happen. Read it first.
- media-viewer.js: the main class, in parts: moves and undo, Tournament mode, the drawing of a pair, the AI sort, the extraction of features.
- tournament.js and tournament-engine.js: the tournament's saves, and its pairs, wins and undo history.
- ml-training.js, ml-worker.js, ml-model.js: the training set and its fingerprint, the worker that trains and scores, the model.
- feature-cache-store.js, core/order.js, compare-queue.js: the stored numbers of the open folder, and two small helpers.
- main.js: three handlers of the main process: the listing of a folder, the move of one file, and Apply.
- tests/: parts of the project's own tests, as the pattern. tests/feature-cache-harness.js has extract(name), which takes a method's source out of media-viewer.js and returns it as a function to call on a made-up "this", and ready stand-ins (stubFeatureCacheStore, fieldSortState, viewerOrder, stubModuleHost, deferred, settle). tests/media-viewer-utils.test.js shows a made-up "this" for handleSortByPrediction, and tests/ml-training.test.js a training manager with stubs.
The line numbers are the project's own: a blank stretch is code or a comment that was left out. The project holds more than this folder. A module, function or method that is used here but not shown does exist; never guess what it takes or returns.

These methods of media-viewer.js are shown only in part, so don't take them out of the source for a test: the constructor, setupFolderSettings, setupEventListeners, decodeJxl, showMlLearningIndicator, loadFolder, _switchToFolderNow, showSingleMedia, showCompareMedia, computeAllComparePairs, addMediaOverlayControls, setupCompareImageHandlers, handleMlWorkerMessage, handleRebuildModelClick, _updateResortChip, extractClipEmbedding, loadMediaAsImageData, executeAction. Every other method shown there is shown with all its code.

Facts about how this runs:
- Windows, Electron 39, one user, one window. Folders can be on different drives, and fs.rename from one drive to another fails with the code EXDEV.
- window.electronAPI.<name> calls the main process and returns its answer. moveFile answers { success: true, targetPath } or { success: false, error }.
- The lines left out of Apply in main.js check the tier folders and create them, before the first file moves.
- An <img> with no src has complete === true and naturalWidth 0.
- The tournament's pairs are shuffled with Math.random. Pass round1Pairings to the engine, or ask getCurrentPair() which files are on, so that a test never depends on the order.

Write these files and no others:
- tests/new/c01.test.js to tests/new/c12.test.js, one per claim;
- tests/new/RESULTS.md, described below.

Each test file:
1. Holds exactly two tests at the top level, with these starts of their names: it('C01: <what should happen>') and it('control: <the ordinary case>'). The control calls the same code on the same stand-ins in the case next to it that works today (a press after the pair is drawn, an Apply in which every file moves, an undo when the name is free), so it passes today. It shows that the stand-ins are complete and that the first test fails because of the code.
2. Runs the project's own code: a method taken out with extract from '../feature-cache-harness.js', or a class or function imported from '../../tournament.js', '../../tournament-engine.js', '../../ml-training.js', '../../feature-cache-store.js', '../../core/order.js' or '../../compare-queue.js'. Use the real engine, tournament manager and training manager, not copies. For C04 only: read main.js as text with readFileSync, cut out the async function given to guard.handle for 'move-file', and build it with the AsyncFunction constructor, as tests/feature-cache-harness.js does for a method, with a stub "fs", and with posix from 'node:path' as its "path": on Windows the plain path.join turns /like/a.png into \like\a.png.
3. Asserts on what the app does or stores: a file list, a history, wins, what a model was given, which files were sent to moveFile, a message to the user. It never asserts on source text, on a line of the log, or on the name of a fix. More than one fix must be able to turn it green.
4. Has a stub for every member of "this" and every global that the code reaches on the path. An extracted method runs in the global scope: put what it uses from the top of its module (LikeOrSkip, CompareQueue, Order, MediaUrl, TOURNAMENT_RESTORE_MAX_ATTEMPTS, REPEATABLE_ACTIONS, extractFeatures) and window, document and localStorage on globalThis, and take them off again in afterEach. Set a constant by its value, as the source shows it. Don't use eval or the Function constructor. Go through the method line by line, and list every this.<name> and every global before you write the stubs.
5. Uses stubs that can't cause the failure: a stub answers as the real one would. Where the claim is about files on disk, let the electronAPI stub keep a small made-up disk (a Set of paths) and answer from it, for a repeated call too.
6. Has made-up paths with forward slashes and no drive letter, such as /open/a.png, /like, /dislike, /special, and neutral names.
7. Uses no real file, folder, program, network, worker or environment variable. The one exception is C04's readFileSync. Write a stub as a property (rename: vi.fn(async () => {})), never as a method, and call nothing named rm, unlink, rmdir, rename, exec, spawn or fetch yourself.
8. Ends by itself: no while loop, no setInterval, no wait over one second in all. For the order of two events use a promise that the test resolves itself (deferred), or vi.useFakeTimers(), not a long sleep.
9. Is small: about 80 lines at most.

Then check each test by hand against the code as it is, twice: follow your own data line by line through the source, opened again for this, never from memory. Write the result into tests/new/RESULTS.md, one section per claim, in this form. The example is made up:

## C99
Test: tests/new/c99.test.js
Trace:
1. The user presses X: example.js:120 calls save() and does not wait for it.
2. example.js:131 returns early only when busy is set. It is not set here, because example.js:98 clears it first.
3. example.js:140 adds the item a second time.
Claim: true, but for one part: the message does name the file (example.js:150).
On the code as it is: the list is [a, a]; the assert compares it with [a]. FAIL at "expect(list).toEqual(['a'])"
Control: the list is [a]. PASS
Stubs that matter: save answers as example.js:60 does.
Sure: yes

- "Trace" is the claim's sequence, step by step through the real code, each step with file:line. At every guard, flag, await and early return on the way, say whether it stops the sequence.
- "Claim" says true, wrong, or true in part, for each statement that the claim makes. For what is wrong, name the line that prevents it.
- "Sure" takes yes, or no with the reason. An honest "no" is worth more than a guess.
- If what matters can't be shown by a unit test (it depends on the browser, on Windows, or on code that isn't here), write no file for it. Give the trace, and one line: "Can't be shown by a unit test, because ...". No test is better than one that proves a stub. If a part of the claim can be shown, test that part and say which one.
- If a check shows that a test is wrong, correct it, check it again, and keep only the last check.

Do not agree with a claim because it is written down, and do not reject one because it is unlikely. If a comment in the code says that the behaviour is meant, quote it in the trace and still write the test.

Work in this order: C08, C10, C07, C03, C01, C06, C11, C02, C05, C09, C12, C04. For each claim read the code, write the test, check it and add its section to RESULTS.md before you start the next, so that a stop loses nothing.

Rules:
- Create files only in tests/new/. Edit, create or delete nothing else.
- Do not start subagents. Do all the work in this conversation yourself.
- Do not write a plan or any other document for me to approve. Start with the first claim.
- Run nothing, not even the tests, install nothing, and make no network requests. Do not use the browser. Stay inside this folder, and use file reads and searches only.
- Report no other faults. No ratings, no table, no advice on style.
- If you cannot settle something, take the safest reading, note it in that claim's section, and go on. Do not stop to ask me.

End RESULTS.md with this as the file's last line: END OF RESULTS (<number> tests written, <number> claims without a test). Then stop.
```

## Picked up

Kept (row 124): all twelve tests failed on `fa4bfd2` as claimed, and all controls passed. Repaired: C01, C02, C05, C08, C09 and C11. The others are in BACKLOG: C03 and C06 were known, C04, C07, C10 and C12 are new. Tests were rewritten for this repo; C01 also covers pictures, which its own test left open. See `docs/planning/plans/2027-01-01_hub-results.md`.
