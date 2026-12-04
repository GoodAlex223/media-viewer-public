# v2 P1b: the `similarity` module (design)

**Date**: 2026-12-04 · **Status**: draft for the user's approval · **Phase**: v2 P1b, WEEKLY G1 (Dec 7–11)
**Parent spec**: [v2 modules](2026-10-22-v2-modules-design.md), § 12.1 (the charter) and § 14 (the P1b row and every
phase's duties). This document does not restate the parent spec's host API. It records what the 2026-12-04
brainstorm decided, what today's code looks like at `8fa0586`, and what the plan must settle.

Marks: **(U)** the user decided it in the brainstorm; **(C)** Claude's call, open to the user's correction while
reading; **(S)** already decided by the parent spec.

---

## 1. Intent

The similarity sort leaves `media-viewer.js` and becomes the first real module, `modules/similarity/`, running on
the module host P1a built (PR #100, `4008890` in the archive repository). **Nothing changes for the user.** This is
the pilot's proof: P1a built a host with nothing in it, and every later extraction (`ai-sort`, `tournament`)
copies what P1b settles about how a feature crosses that boundary.

**How the user uses it today (U).** They pick an algorithm by how long they can wait, start the sort, and wait,
often scrolling through media while it runs. So browsing during a sort, and the sticky "Show" offer that a run
gives instead of jumping when the user has moved since the press, are the behaviour that matters most.

## 2. Goals, non-goals, anti-goals

**Goals**
- The four sorters (vptree, mst, simple, clip) are registered with core by the `similarity` module (S), and the
  module runs them itself (U, § 5).
- The user notices nothing (U): the same controls in the same place with the same element IDs
  (`#sortSimilarityBtn`, `#sortAlgorithmSelect`, `#sortSettings`, `#sortKValue`); the same orders; the same
  offer/Show flow; the same caches with the same names and formats; their saved algorithm and K value kept.
- The timings stay within the bar in § 7 (U).
- `media-viewer.js` loses the similarity clusters (S).

**Non-goals** (each has its own phase or task)
- The unified Sort ▾ menu (P6a). The CLIP sorter as default and Group copies (P4c).
- A faster graph build or a capped K: BACKLOG 🔵 [2026-10-25] "The similarity sort's graph-build phase is now the
  long part of a cold run" is a plan input, not scope (S).
- **The keyboard-shortcut group (§ 7.8) and BACKLOG "Extract ShortcutManager module" move to P4b (U, 2026-12-04).**
  No shortcut triggers a similarity sort today (`DEFAULT_SHORTCUTS`, `media-viewer.js:19`, has no sort action), and
  the parent spec itself ties the registry's move to "when modules register actions". The AI sort owns real
  shortcuts (single mode's `F`, "dislike skipped"), so P4b builds the group against a consumer. Moving the shortcut
  code now would risk the one place where a mistake moves files (a remap repointed by a new default), inside a PR
  that is meant to touch only sorting.
- Fixing bugs the move uncovers: each is reported, the behaviour is kept, and the fix ships in its own change
  (parent spec § 15).

**Anti-goals** (a failure even if it works)
- `media-viewer.js` ends longer than it started, or the two PRs together leave the renderer-plus-`core/` count
  higher than before PR 1.
- A test passes because its assertion was weakened.
- A file or folder name from the user's media reaches git. Timing runs record counts and timings only (§ 7).

## 3. Constraints

- **G2 merges first (WEEKLY).** Its widened ceiling (renderer plus `core/*.js`) and hidden E2E windows are in place
  before P1b's first push; P1b's branch merges `main` after it.
- **The line ceiling (U).** PR 1 may need a temporary raise of the widened ceiling, which PR 2 pays back. The exact
  number is asked of the user when PR 1 is measured, as every raise is. PR 2 must end with the combined count at or
  below its value before PR 1. `modules/**` is not counted.
- **Every phase's duties (S, parent § 14):** net `wc -l media-viewer.js` ≤ 0 in each PR; the plan names each test
  file it rewires; a sweep of tests, comments and `CLAUDE.md` for every moved symbol; the similarity rules move into
  `.claude/rules/similarity.md` with the rule-loss check and a planted deletion; `docs/ARCHITECTURE.md` kept
  current; spec and plan indexed in `docs/README.md`; closed BACKLOG entries checked off at closeout.
- **Windows only** (parent § 21, 2026-11-11). No Linux runs.
- **Module rules M-1 and M-2** (`.claude/rules/modules.md`): module code reaches the app only through `host`.
- **Each phase that adds IPC runs a `/claude-security` scan** (parent § 15). P1b is expected to add none: the caches
  move onto P1a's `folder-file-*` channels. If the plan finds it must add IPC, the scan applies.

## 4. Today's code (measured at `8fa0586`, 2026-12-04)

The parent spec's line numbers date from `b175216`, before the hash pool merged. Today:

**The renderer block**: `media-viewer.js:7219–8805`, about 1,587 lines, from `_isStaleSimilarityRun` through
`insertNewFilesInSortedOrder`. `handleSortBySimilarity` alone is 589 lines (7261–7849). It holds the run tokens,
the run itself, `_applySimilarityOrder`, the offer and Show, the hash route glue (`computePerceptualHash`,
`_decodeJxlForHash`, `_createHashPool`, `_hashThroughPool`, `_runHashParity`, the canary report),
`calculateHammingDistance`, the renderer's `calculateCosineDistance`, `runSortingWorker`, and the hash- and
sort-cache IO.

**Outside the block, but similarity's**: the state fields (`media-viewer.js:160–180`), the control lookups and
K initialisation (538–575, `updateSortSettingsVisibility`), the click and change handlers (≈2390–2425).

**The self-contained files** (2,344 lines): `similarity-sort.js` (67), `sorting-worker.js` (794), `hash-pool.js`
(754), `hash-worker.js` (194), `main-thread-hash.js` (205), `perceptual-hash.js` (53), `hash-parity.js` (277). No
production file outside the similarity code imports them (only `media-viewer.js`; `tournament-engine.js` names
`sorting-worker.js` in a comment).

**What core and the AI sort share with it** (the hard seam; these become core's, not the module's):

| Shared piece | Where today | Who else uses it |
|---|---|---|
| The saved original order and Restore Order | `originalMediaFiles`; `_restoreOriginalOrder(kind)` (5597), `restoreOriginalOrderForTournament` (5653) | the AI sort's toggle-off (9816), folder load (3117, 3547), Tournament entry |
| "A sort is running" | `isComputingHashes`, `isPredictionSorting`, `sortAbortController` (shared mutual exclusion, comment at 3070–3080) | refusals at 5039, 5307, 5525, 5615–5622; tournament at 5996, 6166; the ML worker's progress routing (8995); the AI sort (9804, 9826–9831) |
| Invalidating a pending similarity run | `_invalidateSimilarityRun()` | folder load (3080), the reset before cleanup (3527), both Restore Order paths (5602, 5656), the AI sort's start (9827) |
| The progress card | `updateSortProgress`, `computeSortProgressView` (1680–1760) | the AI sort and ML training (`onProgress`, 292) |
| The sort perf-log line | `_logSortPerf` (10026) | the AI sort |
| The sort controls' visibility | `setSortControlsVisible` (5671) | tournament mode (6058, 6196, 6797) |
| Per-file purge and undo restore | `perceptualHashes` purged in `removeFileFromList` (1412, 1432), stashed by `_captureUndoFields`, restored by `restoreFeatureCachesFromHistory` (1561, 1583) | every move and undo |
| The CLIP toggle's ordered reset | ≈2520–2550: reverts `sortAlgorithm` and the picker to vptree synchronously, then `deleteSortCache('clip')` | core's Settings |
| The JPEG XL decoder | `_hashJxlTail` queue (186) on the one display worker | display and feature extraction |

**Settings**: `localStorage` keys `sortAlgorithm` (default `'vptree'`) and `sortKValue` (default 500, minimum 10).

**Cache IO**: `read-folder-cache` / `write-folder-cache` with `'hash'` and `'sort'` (`main.js:878–907`). The
renderer parses and stringifies (`JSON.stringify(cache, null, 2)`, the same layout `folder-files.js` writes). A read
of any failure returns `null`, read as empty, so a corrupt cache file is recomputed and overwritten.
`loadHashCache` awaits one `path.join` IPC per entry. `.hash_cache.json` and `.sort_cache.json` are in
`CORE_RESERVED_FOLDER_FILES` until this phase.

**The host today** (`core/host-api.js`, `core/module-host.js`): `module`, `log`, `settings`, `ui.notify`,
`folder` (`current`, `onLoaded`, `onVisitEnd`), `files.list`, `store.folderFile`, and a module's `testApi`
attached for E2E. Everything P1b needs beyond that is new. The manifest validator refuses `uses`, `provides`,
`contributes`, `workers`, `styles` and `legacySettingsKeys` until a phase widens it (P1a C6).

**Tests that touch moved code**: 28 files. The heavy ones:
- `tests/similarity-sort-glue.test.js` (3,318 lines) extracts 36 renderer methods by their source into mock
  contexts.
- `tests/like-or-skip-glue.test.js` (41 references; extracts `handleSortBySimilarity` and the run-state methods).
- `tests/media-viewer-utils.test.js` (146 references; extracts the cache IO, `_hashThroughPool`,
  `insertNewFilesInSortedOrder`).
- `tests/integration/cached-sort-path.test.js` (22; `applyCachedSortOrder`, `insertNewFilesInSortedOrder`).
- `tests/perceptual-hash.test.js` reads the renderer and scans the root `.js` files (S: rewired to the module's
  files).
- The unit tests that import the moved files directly: `similarity-sort.test.js`, `sorting-worker.test.js`,
  `hash-pool.test.js` and `hash-pool-harness.js`, `hash-worker.test.js`, `main-thread-hash.test.js`,
  `hash-parity.test.js`, `feature-cache-harness.js`.
- End-to-end: `similarity-sort.test.js`, `hash-parity.test.js`, and one reference each in `rating-safety`,
  `sort-progress` and `security-csp-walk` (S: same assertions, access paths through § 7.13).
- Smaller hits the plan must read: `lint-guard`, `media-url`, `check-e2e-needed`, `keyboard-shortcuts`, `logger`,
  `ml-worker`, `video-release`, `rating-data-safety-glue`, `rating-data-tail-glue`, `recent-folders-glue`.

**Baseline timings**: `media-viewer-perf.log` holds two similarity runs, both cold (943 s on 14,201 files,
2026-10-25; 485 s on 13,549, 2026-11-01), and no startup or navigation timings. There is no baseline to compare
against yet (§ 7).

## 5. The shape: two PRs (U)

One PR would put the host and the move in one review; P1a alone took five rounds. Two PRs, each reviewable on its
own. PR 1 is expected to land in the Dec 7–11 week and PR 2 to lead the next plan (WEEKLY allows this).

**The module keeps its own run (U, 2026-12-04, after the builder check).** The parent spec's § 7.6 sketches core
running every sort, with a sorter supplying `prepare`, `sort` and a synchronous `placeNew`. Today's run does not
have that shape: one hash phase serves three sorters; the placement hashes new files through the pool and saves as
it goes; a cache hit renders before it saves; the Sort button itself becomes Cancel, and `_similarityRunCommitted`
stops a late one; Shift+click forces a re-sort; a confirm guards folders over 1,000 files; parity mode is a run that
is no sorter; and Show re-runs the placement, then saves both caches (`media-viewer.js:7261–7849`, 7938–8047).
Reshaping all that into hooks would rewrite the run's logic inside a move meant to change nothing, and would put
several hundred more lines into counted `core/` during PR 1. So:
- **The module owns the run**: press to commit, its hashing, the placement, the caches, Cancel on its own button, the
  confirm, Shift+click, parity mode, and the sticky "Show" offer with its re-run.
- **Core owns only what both sorts share** (§ 5.1): "a sort is running" and its mutual exclusion, the progress card,
  the order's commit with its checks, Restore Order and the original-order snapshot, the perf-log line, and the
  signal that core itself changed the order.
- **The four sorters register with core by id and label** (`host.sorting.registerSorter`), so the Sort ▾ menu of
  P6a can list them and an unknown id is an error. Registration does not hand core the run. When P6a builds the
  menu, it calls into the module's run.
- **This departs from the parent spec's § 7.6 sketch**, and the parent's § 21 records it (§ 5.2, Docs). P4b and P6b
  may still adopt core-run sorters or scorers if their own code fits that shape; P1b does not decide it for them.

### 5.1 PR 1: the host

**Nothing changes on screen, and every existing test passes unchanged except where a moved shared piece changes an
access path.** PR 1 adds to `core/` the host groups P1b's row lists, minus shortcuts:

| Group | What it wraps today | Notes |
|---|---|---|
| `host.sorting.registerSorter({ id, label })` | — (new) | names only, for P6a's menu; an unknown id is an error (S, § 7.6). Core does not run the sorter (U, § 5) |
| a run's start and end, `host.sorting.isRunning()` | `isComputingHashes`, `isPredictionSorting` and the shared `sortAbortController` exclusion (comment at 3070–3080) | a second sort refuses to start, as today; the refusals in § 4's table read `isRunning()` |
| `host.order.apply(paths, { policy: 'offer', mark, isLive })` | the commit half of `_applySimilarityOrder` (7857–7913): the render-idle wait, then the stale, tournament, file-action, folder-load, empty and "user acted" checks, the original-order snapshot, `alignToLive`, `_onOrderChanged` | returns applied, or declined with its reason (`busy`, `acted`, …); **the module turns a decline into its offer (C)**, so the parent's `'offered'` result is the module's, not core's. The placement before it (`applyCachedSortOrder`) stays the module's. `wait-then-fail` stays the AI sort's own code until P4b (S, § 7.14) |
| `host.order.mark()` | `SimilaritySort.takeUserMark(this)` | the mark reads core state (cursor, history, mode), so core takes it; the module keeps it with its run |
| `host.order.restore()` | `_restoreOriginalOrder`, `restoreOriginalOrderForTournament` | shared with the AI sort's toggle-off |
| an order-change signal (for example `host.order.onWillChange(fn)`) | `_invalidateSimilarityRun()`'s callers: folder load (3080), `_switchToFolderNow` before its `cleanupCurrentMedia` await (3527), both Restore Order paths (5602, 5656), Tournament entry, the AI sort's start and toggle-off (9827) | **pulled forward from P4b's `files.onOrderChanged` (C)**: fired synchronously at each of those points, before any await, so the module stales its run and dismisses its offer as today. Visit tokens alone cover none of these, and `_switchToFolderNow` fires earlier than the visit ends |
| `host.actions.isBusy()` | `_fileOpInFlight` | Restore Order and Show refuse during a file action, as today |
| `host.progress.start(label, { cancel })` | the sort-progress card and its Cancel | one surface; the AI sort keeps using the card through core |
| `host.ui.sortMenu` (a header slot) | the controls in `index.html` and their visibility | the module renders today's controls with today's IDs; tournament mode still hides them through core |
| `host.media.decodeJxl(path, { purpose: 'hash', signal })` | `_decodeJxlForHash` and its one-at-a-time queue (G2 spec § 17 B11) | the queue stays in core (S, § 7.1) |
| `host.services.use(name)` and core-provided `features` | the CLIP vectors in `clipCache`, `clipVectorsNeedExtraction`, the on-demand extraction trigger | P4a swaps the provider without the module changing (S, § 7.11) |
| `features`' `embeddingsToggled(enabled)` event | the CLIP toggle's ordered reset | **pulled forward from P4a (C)**: the picker and the `'clip'` sort cache become the module's, so core can no longer reset them itself. Subscribers are called synchronously, before any async work (S, § 7.11) |
| `host.files.onFileRemoved` / `onFileRestored`, stashes on history entries per module id | `perceptualHashes`' purge, `_captureUndoFields`, `restoreFeatureCachesFromHistory` | moved here from P1a (P1a C1); a throwing hook never blocks a move (S, § 6.3) |
| visit tokens on sort runs | `_similarityRunGen`, `_assertSimilarityRunLive` | a run that sees its visit end writes nothing (S) |
| manifest validator widened | P1a C6 | for the keys P1b uses: at least `uses`, `contributes` (the sort slot), `workers`, `legacySettingsKeys` |

**The shared pieces in § 4's table move into core in PR 1**, and both sorts use them from there: the original
order and Restore Order, "a sort is running", the progress card, the perf-log line, the controls' visibility. The
similarity code itself stays in the renderer in PR 1 and calls those core pieces directly. **(C)** The alternative,
rerouting the renderer's similarity code through `host` in PR 1, would rewrite the glue tests twice.

**Tests in PR 1 (S, § 15):** each new group has contract tests against a fake app state, with adversarial cases for
the concurrency rules (an `order.apply` during a render, a save after `onVisitEnd`, a cancel that must settle every
promise). A test module in `tests/e2e/fixtures/modules/` (P1a C5) registers a sorter and uses each group once,
proving the wiring end to end.

### 5.2 PR 2: the move

- `modules/similarity/` gets the manifest, `ui/index.js` (activate), the run and its helpers as module code with
  `host` injected (the manager pattern of `.claude/rules/core.md`), the offer and Show, the pure helpers, and the two
  workers. The run moves nearly as it is, its core calls swapped for `host` ones (§ 5). The layout inside is the
  builder's (§ 9).
- The renderer block (§ 4) and the similarity state, lookups and handlers leave `media-viewer.js`; the root files
  move into the module.
- **Caches**: `.hash_cache.json` and `.sort_cache.json` are declared as the module's `cache`-kind folder files and
  leave `CORE_RESERVED_FOLDER_FILES`; `'hash'`/`'sort'` leave `read-folder-cache`/`write-folder-cache` (the channels
  stay for nothing else, so the plan decides whether they go). Names and formats are unchanged (S, § 13). **These are
  the folder-file service's first production callers** (P1a C2), so the store's cost at this size is measured (§ 7).
- **A corrupt cache stays recomputable (C).** Today any failed read is treated as empty and overwritten. Under the
  store, a read that does not parse is `unreadable`, and the module rule says never save over `unreadable`. That
  rule protects user data; for a `cache`-kind file it would make every later sort in that folder cold, a behaviour
  change. The module keeps today's behaviour for its two caches (recompute and overwrite after `does not parse`),
  and a test pins it. Other `unreadable` reasons (not permitted, a link, over the cap) are refused by main's write
  too, so they stay as today: the sort runs, and the save warns.
- **Settings keep their keys (S, § 13):** the manifest declares `legacySettingsKeys: ["sortAlgorithm",
  "sortKValue"]`, so the user's choice carries over with no migration. *(This replaces the brainstorm's "the module
  reads them once", which the parent spec already settles.)*
- **Default on.** `defaultEnabled: true`. With the module off or failed, the sort controls are absent and the rest
  of the app works; the AI sort does not depend on it.
- **Hash parity mode** (`MV_HASH_PARITY=1`, today read from `location.search` in the renderer) reaches the module
  through the host or a documented read; the builder picks one that passes M-2.
- **Tests**: rewired as § 6 lists.
- **Rules**: the similarity bullets of `CLAUDE.md` (§ Detected Patterns "Similarity sort", the sort-cache and
  hash-cache bullets, the hash-route parity gotcha, and any other bullet the sweep finds) move to
  `.claude/rules/similarity.md`, scoped to `modules/similarity/**`, with the rule-loss check and a planted deletion
  (S). Caller-facing rules stay where their callers load them.
- **Docs**: `docs/ARCHITECTURE.md` (the file tree and the module), `docs/README.md` (this spec and the plan), the
  parent spec's § 21 (one row for this document's changes: the shortcut group to P4b; the module keeping its own
  run, with sorters registered by name and `order.apply` returning its decline reason; `embeddingsToggled` and an
  order-change signal pulled forward; the cache-recompute call).

## 6. Test rewiring (the biggest single cost)

- **End-to-end tests keep their assertions** and change only how they reach moved state:
  `window.mediaViewer.<x>` → `window.mediaViewer.modules.similarity.<x>` through the module's `testApi` (S, § 7.13).
  The IDs the tests click do not change.
- **Unit tests of moved pure files** change only their import paths.
- **The glue tests** (`similarity-sort-glue`, the similarity parts of `like-or-skip-glue`, `media-viewer-utils` and
  `cached-sort-path`) stop extracting renderer source. They test the module's code against a fake host, built once
  in PR 1 for the contract tests. Each existing case keeps the behaviour it asserts; where a case's setup can no
  longer express a state (for example a mock `this` holding renderer-only fields), the plan names the case and
  what replaces it. No case is dropped silently.
- **Cases that test core's side** (`removeFileFromList`, the refusals, Restore Order, the tournament hooks) stay on
  the renderer or move to the core piece's tests in PR 1.
- **BACKLOG "Extract `extractAsyncMethod` helper to `tests/helpers/extract-method.js` on third use"** falls due in
  the rewiring (P1a C11) if any renderer extraction remains; if none does, the plan says so and the entry closes
  with that reason.
- **One real wiring test** connects the real host to the real module (S, § 15).
- **Scans**: `tests/perceptual-hash.test.js` reads the module's files (S). Any scan the move widens or adds gets a
  planted violation that must fail.

## 7. Verification

**Behaviour.** The unit and end-to-end suites stay green with no assertion weakened (S). In addition, **the same
input gives the same order (C)**: for vptree, mst and clip, the new build's order on a real folder equals the old
build's for the same algorithm, K and start file (compared through `.sort_cache.json`'s `sortedPaths`, whose
format does not change). `simple` samples at random above its comparison cap (`sorting-worker.js:336–341`), so it
is compared only on a folder under that cap. **The CLIP comparison runs on a copy (C)**: extraction writes
`.feature_cache.json` into the folder it sorts (`kickoffBackgroundExtractionIfEnabled`, called from the CLIP branch
at 7579–7581), which the user's folders must not get. So one small folder is copied into the session's scratch
folder, compared there, and the copy deleted afterwards.

**Timings (U).** The bar and how it is measured, agreed 2026-12-04:
- **Baseline first**, on today's `main`, before PR 1 changes anything, with no code change: startup and navigation
  have no perf-log lines, so they are timed from outside by driving the app the way the E2E helpers do.
- **On a 6,745-file folder, alternating old and new builds** (old, new, old, new, at least three pairs):
  startup to the first picture; stepping to the next file; a forced re-sort with the hashes saved (Shift+click, so
  it sorts instead of reusing the saved order); reopening the saved order.
- **On a 31,913-file folder, one cold sort per build**, deleting between them only the two cache files the first run
  created. The closest to the parent spec's "24k smoke". Expected to take 40 minutes or more per run (guessed from
  the 14,201-file run's 943 s), so it runs in the background.
- **The store's cost** at 31,913 entries: the hash cache's load and save through the folder-file service against
  today's text channels (the P1a plan's § 6 row "Store cost at P1b's 24k-entry cache", unverified until now).
- **Stepping through files while a sort runs** (added 2026-12-04, from a side agent's note the user relayed): during
  each build's cold run on the 31,913-file folder, the harness steps to the next file every few seconds and records
  each step's time (median, 95th percentile, longest). This is how the user uses the sort (§ 1), and the move puts
  the hash cache's whole-file parse and serialise, and a full walk of its contents on every save, into the main
  process, which also serves every picture shown (`main.js:394`, `main/folder-files.js` `read`/`write`). The P1a
  review guessed about 50 ms per save at 24k entries, unmeasured. Median and 95th percentile must meet the bar; the
  longest step is reported to the user.
- **The bar**: each measure's new median within about 10% of the old. If old-versus-old runs vary more than that,
  the bar widens to the measured noise and the user is told why. Anything past the bar is investigated before the
  merge, not shipped to see.
- **Where**: on a copy of the user's profile (`MV_USER_DATA_DIR`), so their settings and recent-folder list are
  untouched. Runs may rewrite the folder's two similarity cache files and nothing else; the plan confirms before the
  first run that loading a folder writes no other file there (for example no `.feature_cache.json` from background
  extraction).
- **What is recorded**: counts and timings only, in the plan, with each folder named by its file count (U: "do not
  commit them or their files"). Never a file or folder name, or a path.
- **The user's own use after PR 2** is ordinary use, not a timed smoke (C).

## 8. Risks

1. **Size.** ~10 SP is the parent spec's nominal figure; ZoomManager moved 416 lines and ran ~8 SP against 5. P1b
   moves about 1,600 renderer lines and 2,344 file lines, adds about ten host groups, and rewires about 5,000 lines
   of glue tests. Two PRs bound each review; PR 2 likely runs into the next week. Keeping the run in the module
   (§ 5) keeps PR 1 to the shared pieces.
2. **The store at scale.** The folder-file service parses in main and clones the object graph; P1a's review guessed
   3.7–4.8× today's text channels and ~50 ms main-thread stalls per save at 24k entries (unverified). If the
   timing bar fails here, the fix belongs in the store (a streaming or text variant), and the plan says how it is
   chosen.
3. **The AI sort's coupling.** "A sort is running", Restore Order and the progress card are shared; a mistake in
   PR 1's core pieces breaks the AI sort, which stays in the renderer until P4b. The AI sort's E2E and glue tests
   are PR 1's guard.
4. **Prose that outlives the move.** Comments across the renderer name the similarity methods (for example 3070–3080,
   9400, 10020). The symbol sweep is necessary but not sufficient (CLAUDE.md § Best Practices): re-read every
   comment attached to changed code.
5. **A module that fails to activate** loses the sort for that launch (by design, S § 6.5). The plan checks that a
   failed `similarity` leaves no half-rendered controls and no core code waiting on it.

## 9. Left to the builder

- Names and argument shapes within the parent spec's § 7 groups and § 7.12's rules; where each shared piece lives
  in `core/` (for example `core/order.js`, `core/sorting.js`).
- The module's internal layout (`ui/*.js`, `workers/*.js`) and test layout under `tests/modules/similarity/`.
- Whether `read-folder-cache`/`write-folder-cache` are deleted once nothing uses them.
- How hash parity mode reaches the module (§ 5.2).
- The order of tasks inside each PR, and the exact manifest keys the validator admits for P1b.
- Which `CLAUDE.md` bullets move (the sweep decides; § 5.2 names the known ones).

## 10. BACKLOG entries

| Entry | Outcome |
|---|---|
| 🟤 "Event-based cache invalidation" | closed by `onFileRemoved`/`onFileRestored` (parent § 14), confirmed against the code by the plan |
| 🟤 "Extract `extractAsyncMethod` helper …" | closed by the rewiring, or closed with its reason (§ 6) |
| 🟤 "Migrate path-conditional CLAUDE.md content to path-scoped rules" | stays open; P1b is its first module (parent § 14) |
| 🟤 "Extract ShortcutManager module" | moves to P4b (U, 2026-12-04) |
| 🟤 "Extend the size warning to `.claude/rules/*.md` …" | stays with the audit in Cleanup Week #7 (WEEKLY Notes → Carry-forward) |
| 🟤 [2026-11-14] "Measure the module store's cost at P1b's scale", "P1a cleanups the review left unverified"; 🔵 [2026-10-25] graph build | plan inputs; the store cost is measured in § 7 |
