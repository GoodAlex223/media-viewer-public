# AI Pro request: what causes the "Both bad" convergence plateau

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2026-12-22
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 10
**Runs long**: yes
**Serves**: "Investigate 'Both bad' convergence plateau (~15% left / ~2% right)" (`../media_viewer/docs/planning/BACKLOG.md:406`)
**Deadline**: 2026-12-21
**Uploads**: none: the folder holds `ml-model.js`, `ml-training.js`, `ml-worker.js`, three test files and three excerpts
**Save the result as**: the file `findings-gemini.md` in `C:\ai-pro-runs\2026-12-18-media_viewer-both-bad-plateau`
**Data check**: code and tests only, exported from `main` at `9a8d70f` with `git show`, never the working tree or history: 6 whole files, each identical to its blob (Claude checked the hashes), and three excerpts of whole methods and describe blocks (`media-viewer.js`, 12 ranges; `tests/ml-training.test.js` and `tests/media-viewer-utils.test.js`, each listed on the excerpt's first line; Claude checked every code line against the source). Left out the feature extractor, the rest of the renderer, the owner's ratings, labels, model caches and media. Nothing masked. Scanned clean: the owner's handle and user name, home paths, secret-shaped strings, other projects' names, gitleaks; the only hits are the project's own name.

## Prompt

```text
You are giving a second read to the learned ranking's pair selection and corrective training of an Electron
desktop app for browsing and rating local images and videos, which ranks a folder's files with a model trained
on the user's ratings. This folder holds a code-only export at one commit: code and tests only, with no docs, no
git history, no data and no .env. Nothing in this folder is masked. Files:
- ml-model.js: the online logistic regression model (class weighting, learning-rate decay, L2, seeded batch training).
- ml-worker.js: the worker that trains the model from like and dislike rows, then scores and orders files.
- ml-training.js: the training manager: collects the like-folder, dislike-folder and corrective ("Both good" / "Both bad") rows, fingerprints the training set, and caches and trains the model.
- media-viewer.excerpt.js: an excerpt of the renderer's main class (its first line gives the source line ranges, and each block is marked): the constructor's wiring of the training manager, the score-sorted pair selection and its use in showCompareMedia, the "Both good" / "Both bad" handler, the corrective-label file, the AI sort that retrains and rescores, and the score badges.
- tests/ml-model.test.js: unit tests of the model.
- tests/ml-worker.test.js: unit tests of the worker.
- tests/ml-pair-selection.test.js: unit tests of the pair selection.
- tests/ml-training.test.excerpt.js: an excerpt of the training manager's tests (whole describe blocks; its first line gives the source ranges).
- tests/media-viewer-utils.test.excerpt.js: an excerpt of the renderer's unit tests on the corrective rating and the pair list.
Code outside this folder is left out: assume it works as its name says, and say so when a point depends on it.

The question: rating hard pairs "Both bad" again and again in score-sorted compare mode makes later rankings fit the user's taste better, but the gain stops once the shown predictions settle near 15% on the left and 2% on the right; what in the pair selection or the training causes that plateau, and what test would confirm or rule out each cause?

Areas, in order. Read each area's files before moving on:
1. The model: OnlineLogisticRegression's update (the class weight, its threshold and its 0.2 to 5 cap, the adaptive learning rate driven by totalSamples, L2 on the weights but not the bias, the sigmoid clamp) and trainBatch, with the worker's epoch rule and reset in trainFromHistorical, in ml-model.js and ml-worker.js.
2. The training set: how ensureTrainedModel merges like-folder, dislike-folder and corrective rows into two flat arrays with no source or weight, what _resolveBulkRatedFiles and _collectBulkRatedVectors keep or drop, and how the 576-value vector is built (getCombinedFeatures, a missing CLIP half), in ml-training.js and media-viewer.excerpt.js.
3. Pair selection: computeAllComparePairs (the i-th highest score against the i-th lowest), computeValidComparePairs (rated pairs suppressed, with a fall-back to all), and mlComparePairIndex across showCompareMedia, nextMedia, previousMedia, applyBulkRating and applyPredictionSortResult: which files the user ever sees as a hard pair, and what a "Both bad" on such a pair teaches the model, in media-viewer.excerpt.js.
4. The feedback loop: when a "Both bad" reaches training (applyBulkRating, loadBulkRatedFile, handleSortByPrediction, the fingerprint and the model cache), how scores are produced and shown (scoreFiles, getSortedOrder, handleMlWorkerMessage, updatePredictionBadges), and whether the shown 15% and 2% are probabilities, ranks or something else, in media-viewer.excerpt.js, ml-training.js and ml-worker.js.
5. Causes and tests: rank the candidate causes found above, and for each give the smallest test (synthetic vectors are fine, in the style of the tests here) whose result would confirm or rule it out, in the test files.

Severity: High: a defect that trains the corrections wrongly (a flipped label, a row dropped or counted twice, a correction that never reaches training, or a pair choice the model can never learn from), so more ratings cannot improve the ranking. Medium: a design choice that plausibly causes the plateau (weighting, learning-rate decay, regularisation, epochs, saturation, the imbalance the corrective rows add), given with the test that would show it. Low: a small effect on ranking quality, a misleading score display, or a missing test.

For each finding give: the area, file:line, what goes wrong and the input or sequence that triggers it, the
severity, and the smallest fix. Mark "unsure" anything the code here cannot settle.

Rules:
- Read only the files in this folder. Do not open files outside it, run terminal commands or tests, browse the
  web, start subagents, or change any file except your report.
- Cite only code you have opened. Never name a function, constant or file you have not seen.
- If you cannot settle something, write it under "Open questions", take the safest assumption, and continue.

Report: create findings-gemini.md in this folder in your first few minutes, and update it after each area, so
that a stop loses nothing. First line: "Model: " and the model you run as, if you know it. End with the line
"END OF REPORT (<n> of 5 areas done)". Write no other file.
```

## Picked up

Kept (row 43): 20 findings, `findings-gemini.md`. G1 (2026-12-22, `docs/planning/plans/2026-12-20_g1-security-test-gaps.md`) filed in BACKLOG 🟤 [2026-12-22] as one entry, "The 'Both bad' plateau: Gemini's review, unchecked". No finding has been checked yet; each ranked cause names a test that would settle it.
