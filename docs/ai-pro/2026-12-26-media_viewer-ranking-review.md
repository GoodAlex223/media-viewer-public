# AI Pro request: a second read of the AI sort's real-folder measuring script (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Measure how well the AI sort puts would-be likes at the top, on the user's large collection" (`../media_viewer/docs/planning/TODO.md:64`), whose driver is `prototypes/ai-sorting/real-folders.js` and its self-test (`:65`, `:68`), and "The ranking test" (`../media_viewer/docs/planning/WEEKLY.md:67`), the first item of January's block 1 (`../media_viewer/docs/planning/ROADMAP.md:31`): the owner decides about P4a from its number, so a leak between training and held-out files, or a wrong tie rule, would set the plan on a false measurement. Nothing under `prototypes/` has gone to an outside model
**Deadline**: 2026-12-29
**Uploads**: none
**Save the result as**: the file `findings-gemini.md` in `C:\ai-pro-runs\2026-12-26-media_viewer-ranking-review`
**Data check**: code only, exported from `main` at `2d9067e` (these files unchanged since `238b162`) with `git show`: `real-folders.js`, its self-test, `common.js` and the learners of `bench.js` (its other lines blank, so the line numbers hold), 4 files, 90 KB; the app modules it requires (already sent in earlier reviews), the research data and results left out

## Prompt

```text
You are reviewing a Node.js research script from an Electron desktop app for browsing and rating local images and videos. real-folders.js reads the app's cached feature vectors for pairs of like and dislike folders (64 hand-made image features plus a 512-value CLIP embedding per file), groups near-duplicate files so they share a fold, cross-validates several logistic-regression learners, and reports ROC AUC, likes among the first 60 and dislikes among the last 60, with a pass or fail verdict fixed in advance; it writes numbers only and refuses an output folder inside a git repository. Its result decides whether the app's AI sort is good enough to build on, so a measurement error changes the plan.

This folder holds a code-only export:
- prototypes/ai-sorting/real-folders.js: the driver;
- prototypes/ai-sorting/real-folders.selftest.js: its node:test suite on synthetic data;
- prototypes/ai-sorting/common.js: seeded random numbers, shuffle, ROC AUC;
- prototypes/ai-sorting/bench.js: only the requires (lines 1-20), the learners (243-494) and the exports (976);
  every other line is blank, so the line numbers match the real file.
The app modules it requires (feature-cache-ledger.js, feature-extractor.js, media-formats.js, ml-model.js) are
not included: assume they do what their names say.
Nothing in the export is masked; bench.js is cut to its learners as said above.

Rules for this task:
- Read only the files in this folder. Do not open files outside this folder, run terminal commands, browse the web,
  or change the files.
- You have an export, not the repository. When a point depends on code you cannot see, say so.

Write your answer to a new file in this folder named findings-gemini.md:
1. First line: "Model: " followed by the model you run as, if you know it.
2. One section per question below, in order, each answer with file:line evidence. Say plainly when the code
   already handles the case.
   a. groupNearDuplicates treats the dot product of the CLIP halves as cosine similarity. What happens with vectors that are not unit length, zero or NaN? Does the 0.95/0.97/0.99 ladder with its 5% cap behave sensibly when every level is over the cap, and can union-find chaining join unrelated files or still let near-copies straddle folds?
   b. assignFolds: can greedy balancing (largest groups first, then the emptiest fold) produce a fold with no likes or no dislikes? Follow the resulting NaN AUCs through pairedStats, tCritical (n of 0 or 1, all values equal), summarise's index-paired deltas and verdict.
   c. lbfgsLogistic and convergedFit, with bench.js's standardiser: check the stopping rule, the line search, the regularised bias, overflow in the log-loss at large margins, constant (zero-variance) columns, and whether converged can be reported wrongly.
   d. evaluateContext: does any information from held-out files reach training? Check the standardiser's input, the learning curve's reuse of foldSets[0] with t % folds, seed reuse across repeats, trials and controls, the shuffled-label control's tolerance formula, and the plain-fold control.
   e. rankOrder, likesInFirst, dislikesInLast and common.js rocAuc: how do they handle ties, NaN scores in the sort comparator, and test folds smaller than 60? Are first-60 and last-60 counts comparable across folds of different size and like share? For a planned cut that lets at most 1 in 100 held-out likes fall below it, which tie and small-count problems would these functions let through?
   f. verdict, verdictInput and measurePair: the best candidate is picked by its mean before its interval is checked. Is the precedence of void, no verdict, mixed and wait right, and how are unreadable and too-small contexts told apart? Which inputs make verdict throw or return a wrong outcome (a missing deltaVsToday, NaN means)?
   g. The privacy and I/O guards: insideGitRepo, underGitRepo and realPathAsFarAsItExists with relative paths, UNC paths, a .git file instead of a folder, and a link in the part of the path that does not exist yet; parseArgs with repeated flags and values that start with --; loadTrainingFolder's filters (mtime precision, duplicate names, a missing cache file). Can any file or folder name reach stdout, the JSON or the Markdown, including through error text or renderMarkdown?
   h. real-folders.selftest.js: which tests would still pass if the function they cover were wrong (fixtures too small or too symmetric, assertions on shape only)? Which branches have no test, such as main's partial-file handling, renderMarkdown and the kNN control?
3. Other real problems you notice on the way (wrong logic, unhandled failures, security holes, tests that cannot
   fail), each with file:line, how it fails, and the smallest fix.
4. Mark every finding high, medium or low, say how sure you are, and name the test that would pin it.
Skip style and wording preferences. Write no other file.
```

## Picked up

Kept (row 66), skimmed against January's plan. Holds: a score that is not a number gives an AUC of 0 instead of an error (tried here); recorded on TODO 🟠 "Measure how well the AI sort puts would-be likes at the top…". Does not hold: the doubt about the square picture, since the app's own background extraction squares it too (`loadMediaAsImageData`). Most others concern the old pass mark and its intervals over folds, which the plan replaces; they were not checked.
