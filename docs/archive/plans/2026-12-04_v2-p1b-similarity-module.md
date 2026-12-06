# v2 P1b: the `similarity` module - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Task Reference**: [WEEKLY.md](../../planning/WEEKLY.md) G1 (Dec 7–11, 🏆)
**Created**: 2026-12-04
**Status**: ✅ Done 2026-12-06: PR 1 merged `bbb91f4`, PR 2 merged `fa24bad` (public PR #2, 2026-12-06), closed out the same day
**Last Updated**: 2026-12-06
**Branches**: PR 1 `g1-v2-p1b-host` (from `main` at `8fa0586`; pushed before G2 by the user's ruling of 2026-12-04, § 4; merged as `bbb91f4`), PR 2 `g1-v2-p1b-similarity` (from `main` at `bbb91f4`)

**Goal:** the similarity sort runs as the first real module, `modules/similarity/`, and the user notices nothing.

**Architecture:** two PRs. PR 1 moves what the similarity sort shares with core and the AI sort into `core/` (sort-run state, the progress card, Restore Order and the order commit, the hash JPEG XL queue, the perf line) and adds the host groups a module needs to reach them; the similarity code itself stays in the renderer and calls the moved pieces. PR 2 moves the similarity code and its seven files into the module, which keeps its own run (design § 5) and reaches the app only through `host`.

**Tech Stack:** Electron 39, plain JavaScript (CommonJS in main, native ES modules in the renderer, no bundler), Vitest 4, Playwright, ESLint 9 flat config.

**Spec:** [P1b design](../../superpowers/specs/2026-12-04-v2-p1b-similarity-module-design.md) (approved 2026-12-04), which narrows the [v2 spec](../../superpowers/specs/2026-10-22-v2-modules-design.md) §§ 7, 12.1, 14 and 15. Builders read the design first; this plan records the names, signatures and tests.

---

## Global Constraints

- **Nothing changes for the user** (design § 2): same controls, same element IDs (`#sortSimilarityBtn`, `#sortAlgorithmSelect`, `#sortSettings`, `#sortKValue`), same orders, same offer/Show flow, same notices, same cache names and formats, same `localStorage` keys and values. The one new visible thing is F1's Modules section listing "Similarity" where it read "No modules yet".
- **Lines.** Each PR shows a net `wc -l media-viewer.js` ≤ 0. After G2, `scripts/renderer-line-ceiling.txt` counts the renderer plus `core/*.js` (12,383 on 2026-12-03, before G2's ruling). PR 1 may need a temporary raise of that ceiling: **ask the user with the measured number before raising it.** _(2026-12-04, the user: PR 1 pushes before G2, under the renderer-only ceiling, which it lowers to 11,524; G2's starting value is asked with the count measured that day. § 4, "Task 7".)_ PR 2 ends with the combined count at or below its value before PR 1. `modules/**` is not counted.
- **Module rules** (`.claude/rules/modules.md`): M-1, M-2, strict manifests (C6), "a failed read is never absent", visits checked at the call (C9).
- **Perf-log lines keep today's text.** `Similarity sort: outcome=… | load=… | …` is read by the timing harness (Task 0, Task 13) and by humans across builds.
- **Folder content is untrusted**: hash-cache values must be `0`/`1` strings of at most 4,096 characters, as today (`loadHashCache`).
- **Nothing from the user's folders enters git.** Timing runs record counts and timings only, each folder named by its file count. Harness and raw results live in `%APPDATA%\media_viewer\research\2026-12-0x-p1b-timing\`, never in the repo (memory: timing folders).
- **No new IPC and no `preload.js` change** is expected. If a task finds it needs either, stop: `preload.js` is Tier 1 and a new channel needs a `/claude-security` scan (v2 spec § 15).
- Unit runs use the capital-C path `C:/Users/<user>/Projects/media_viewer`, and each run's reported test count is checked.

## Review Focus

1. **Browsing during a sort, then "Show".** A user who navigates while a run hashes gets the sticky "Similarity order ready — Show" instead of a jump; Show applies it; a folder switch, Restore Order, the AI sort's start or Tournament entry dismisses it and makes an in-flight Show commit nothing. Tests: Task 3 (core commit and `willChange`), Task 11 (the module's offer cases), the existing E2E `similarity-sort.test.js` unchanged.
2. **Cancel belongs to the run that owns it.** The Sort button's Cancel and the progress card's Cancel stop a similarity run and keep what it hashed; neither ever cancels an AI sort, and the AI sort's Cancel never ends a Show. Tests: Task 1 (`SortState` owner checks), Task 11.
3. **A corrupt cache file is recomputed and overwritten** (design § 5.2), while an `unreadable` for any other reason is never saved over by a read-modify-write and the save warns once per run. Tests: Task 10.
4. **Switching CLIP off with the CLIP algorithm selected** reverts the picker and `sortAlgorithm` synchronously, then deletes the `'clip'` sort cache, as today; with the module off or failed, the toggle still works and throws nothing. Tests: Task 5 (`embeddingsToggled` sync order), Task 11, Task 12 E2E.
5. **An existing user's settings carry over.** `sortAlgorithm` (`'vptree'|'mst'|'simple'|'clip'`) and `sortKValue` (a decimal string, minimum 10) are read and written raw under their own keys, so the next launch, and an older build, read them unchanged. Tests: Task 5 (legacy keys), Task 12 E2E (a seeded `sortAlgorithm: 'mst'` reaches the picker).

---

## 1. Task Overview

**Goal**: design § 2. **Exit criteria** (v2 spec § 12.1, narrowed by the design): the four sorters are registered by the module and run by it; `media-viewer.js` loses the similarity clusters; the similarity E2E tests pass with the same assertions, reaching moved state through `window.mediaViewer.modules.similarity`; `tests/perceptual-hash.test.js` reads the module's files; the orders and timings match (design § 7).

**Context**: the pilot's second half. P1a built the host (archive PR #100, `4008890`). Every later extraction copies what P1b settles.

**Success Criteria**:
- [x] Task 0's baseline recorded (the pinned build `8fa0586`; the 31,913-file stepping run after Task 1's commit, on that same build)
- [x] PR 1 merged: the shared pieces in `core/`, the host groups with contract tests and a fixture module, all suites green, no behaviour change (`bbb91f4`, 2026-12-04)
- [x] PR 2 merged: the module, the renderer clusters gone, tests rewired with no assertion weakened, rules moved with the rule-loss check (`fa24bad`, 2026-12-06)
- [x] Same orders for vptree, mst and clip (and simple below its cap); timings within the bar (design § 7), except the cache-hit apply (+31%), which the user accepted on 2026-12-05 (§ 4, Task 13)
- [x] Combined line count at or below its pre-PR-1 value (11,543 against 12,383)

## 2. Analysis

### Builder calls (Claude's, for the user to check)

The design's calls (its § 5 and § 7) stand. These settle what the design left to the builder (its § 9).

| # | Call | Why |
|---|---|---|
| D1 | **Five core files**: `core/sorting.js` (run state, perf line), `core/progress.js` (the card), `core/order.js` (commit, restore, mark, the will-change signal), `core/media.js` (the hash JPEG XL queue, `toUrl`, `isJxl`, `releaseVideo`), `core/features-service.js` (core's `features`) | One responsibility each, the manager pattern of `.claude/rules/core.md`. They pay for PR 1's wiring under `media-viewer.js`'s net ≤ 0 |
| D2 | **`MediaViewer` keeps one-line delegates** for the moved methods that many sites and tests call: `updateSortProgress`, `updateProgressNotification`, `clearProgressNotification`, `_restoreOriginalOrder`, `restoreOriginalOrderForTournament` | As `showNotification` did in P1a (C3): 30+ call sites and the E2E wrappers stay unchanged |
| D3 | **`takeUserMark`, `userActedSince` and `alignToLive` move from `similarity-sort.js` to `core/order.js`** in PR 1 | They read core state (cursor, history, mode, the live list), and a module may not import core. `similarity-sort.js` keeps `HASH_SAVE_EVERY`, `HASH_SAVE_INTERVAL_MS` and `isHashSaveDue` |
| D4 | **Two order signals**: `order.onWillChange(reason)` fires synchronously before any await at the five points that call `_invalidateSimilarityRun()` today; `files.onOrderChanged(kind)` fires from `_onOrderChanged` after every reorder | The first stales a run and dismisses an offer before a wait (as today); the second lets the module refresh its button label after a restore it did not make (today core writes the label at 5649 and 5666) |
| D5 | **`onFileRemoved` is called twice for a move, and must be idempotent**: once from `_captureUndoFields` (its stash goes on the history entry as `moduleStashes[id]`), once from `removeFileFromList` (result discarded) | The move sites capture after the disk move and before the removal (`media-viewer.js:1922–1958`); a load-failure removal has no entry. A second call finds nothing to stash |
| D6 | **The sort controls render into a slot** `#sortSlot`, a `<span style="display: contents">` in `index.html` where today's three controls are. Core shows and hides the slot; the module builds the button, select and K input with today's attributes, classes and IDs | `display: contents` keeps the header's flex layout. M-2 bars a module from looking up `document` |
| D7 | **The perf line stays core's**: `host.sorting.logRun(perf)` formats it exactly as `_logSortPerf` does today. Hash parity's lines go through `host.log.perf` | The sort line is shared with the AI sort and read by the harness. A parity line is diagnostic; Task 11 checks that `hash-parity.test.js` still reads it |
| D8 | **Folder-file caps**: `.hash_cache.json` 128 MiB, `.sort_cache.json` 64 MiB | Today's reads have no cap. A 31,913-entry hash cache is about 11 MB pretty-printed; the caps leave about 10× room, so no real cache meets them |
| D9 | **`main-thread-hash.js` takes `toMediaUrl` as an option** instead of importing `media-url.js` | `mv/module-imports` allows only the module's own files. `tests/media-url.test.js` keeps proving the URL comes from the one function |
| D10 | **`sorting-worker.js` stays a classic worker**, started with `new Worker(new URL('../workers/sorting-worker.js', import.meta.url))`; its lint block moves with it | Its tests rely on the conditional CJS export (CLAUDE.md § Best Practices). Converting it is a change, not a move |
| D11 | **`formatTimeAgo` is copied into the module** (`ui/format.js`), not exposed by the host | 15 lines of pure code against a new host group; the renderer copy stays for tournament |
| D12 | **The extractor helper** (BACKLOG "Extract `extractAsyncMethod` helper…", P1a C11): PR 2 creates `tests/helpers/extract-method.js` if any rewired test still extracts renderer source; otherwise the entry closes with that reason | Decided by Task 11's rewiring, not ahead of it |
| D14 | **Hash parity mode stays the module's own read**: `HashParity.readParityFlag(globalThis.location?.search ?? '')`, moved as it is (175–176) | M-2 does not bar `location`; a host group for one diagnostic flag would be API with one reader. `.claude/rules/similarity.md` records the read |
| D15 | **`isComputingHashes` and `sortAbortController` become getters onto `SortState` in PR 1**; only their writes change. PR 2 replaces core's remaining reads with `sorting.isRunning('similarity')` / `sorting.controller` and drops the getters | The E2E reads both names and the glue mocks set them as plain fields: getters keep both unchanged until PR 2 rewires them once. A getter with no setter makes a missed write throw (strict mode), so Task 1 greps every write |
| D13 | **Timing harness outside git**, built on the E2E helpers, driving two checkouts: the baseline in a worktree pinned at Task 0's commit (`npm ci`, no junctions), the candidate in the main checkout | Alternation needs both builds at once (design § 7). The worktree is removed at closeout by the junction scan, then `Remove-Item -Force` (memory: read-only folders) |

### Edge cases

| Edge case | Handling |
|---|---|
| The similarity module is off or failed | `#sortSlot` stays empty; the AI sort, Tournament, Restore Order for the AI order and the CLIP toggle work; `willChange` and the file events have no listener |
| A run in flight when the app closes | The quit's `deactivateAll` calls the module's `deactivate`, which aborts its run; the hash saves the run asked for while its visit was live finish (C9) |
| Folder load during a placement | `willChange('folder')` fires before `loadFolder`'s first await (3080) and before `_switchToFolderNow`'s `cleanupCurrentMedia` (3527): the run goes stale and writes nothing |
| `unreadable` hash cache, reason "does not parse" | The run treats it as empty, recomputes, and its save overwrites it (design § 5.2) |
| `unreadable` for any other reason (not permitted, a link, over the cap) | Treated as empty for the run; the merge-on-save does not merge it, and main refuses the write, so the save warns once, as a failed write does today |
| A `.sort_cache.json` whose `'clip'` order exists while CLIP is off | Unchanged: the CLIP toggle deleted it when switched off; an old file is read as today |
| Two quick Sort presses | The second press is the run's Cancel, as today; after the commit it says "Wait for the sort to finish" |
| E2E tests that set `isComputingHashes` or call `handleSortBySimilarity` | Rewired to `modules.similarity` (Task 12); the assertions stay |

### Risks

| Risk | Impact | Mitigation |
|---|---|---|
| The folder-file store is slower than today's text channel at 32k entries, and its whole-file parse and serialise in main pause the picture loads main also serves, while the user scrolls during a sort | High (timing bar; how the user sorts) | Measured early, in PR 1's fixture E2E (Task 6: the store's times and an image load during a write), and again in Task 13 (stepping during a cold run). If it fails the bar, a text variant of `folderFile` is its own change before PR 2 merges |
| PR 1 breaks the AI sort through the shared run state or Restore Order | High | The AI sort's glue and E2E tests run unchanged in PR 1; Task 1 and Task 3 carry its cases |
| ~12 SP against the week's 10 | Med | PR 2 leads the next plan (WEEKLY allows it). The overrun rule's `**Spillover**` line goes in on Sunday Dec 13 if PR 1 has not merged |
| Prose comments naming moved methods survive the move | Med | Task 14's sweep re-reads every comment attached to changed code, not only symbol hits |
| The baseline worktree's `node_modules` copy | Low | `npm ci` in the worktree; never a junction |

---

## 3. Implementation Plan

### 3.1 The host API, P1b part

Every group below is frozen like P1a's, refuses with no effect once its module is disposed, and logs a throwing callback with the module id (v2 spec § 6.3). Names are final unless a task's review changes them; `core/host-api.js` documents each as JSDoc.

```js
host.sorting.registerSorter({ id, label })        // id: lowercase, unique across modules, else throws
host.sorting.refuseStart()                         // → boolean; true = refused: tournament (silent) or another owner's run ('⏳ Prediction sort in progress')
host.sorting.beginRun(controller)                  // owner = module id; throws if any run is active
host.sorting.endRun(controller)                    // no-op unless controller is the active run's
host.sorting.isRunning()                           // → boolean, any owner
host.sorting.logRun(perf)                          // perf: { label, start, outcome, files, phases: [name, ms, note?][] }
host.order.apply(paths, { kind, mark, isLive })    // kind: 'similarity'; → { applied: true, committedPaths } | { applied: false, reason: 'stale'|'tournament'|'busy'|'empty'|'acted' }
host.order.restore()                               // Restore Order for this module's kind; the caller passed its own refusals
host.order.mark()                                  // → UserMark (core/order.js)
host.order.current()                               // → 'folder' | 'similarity' | 'prediction'
host.order.onWillChange((reason) => …)             // reason: 'folder' | 'restore' | 'tournament' | 'ai-sort'; → disposer
host.files.current()                               // → { path, index } | null
host.files.count()                                 // → number (no snapshot)
host.files.onOrderChanged((kind) => …)             // after every reorder; → disposer
host.files.onFileRemoved((path) => stash | undefined)   // must be idempotent (D5)
host.files.onFileRestored((path, stash) => …)
host.actions.isBusy()                              // a file action or a folder load in flight
host.actions.refuseIfBusy({ folderLoad = false })  // → boolean; posts today's notice ("Wait for the move to finish", the folder-load one)
host.progress.update({ phase, current, total })    // the sort card; its Cancel aborts the active run's controller
host.progress.clear()
host.progress.clearIfOrphaned()                    // clears a sort card when no sort runs (Show's finally, 8037–8043)
host.render.show()                                 // → Promise<void>: showMedia(), for code outside a render pass
host.ui.sortSlot()                                 // → the #sortSlot element (D6)
host.ui.icons(root)                                // createIcons({ root }) over the vendored Lucide
host.ui.confirm(message)                           // → boolean (window.confirm)
host.media.decodeJxl(path, { purpose: 'hash', signal })   // the one-at-a-time hash queue (B11), bounded by MAIN_ROUTE_TIMEOUT_MS
host.media.toUrl(path) / host.media.isJxl(path) / host.media.releaseVideo(video)
host.path.join(...parts) / host.path.basename(p)   // window.electronAPI.path, same strings as today
host.services.use(name)                            // only names in the manifest's uses; 'features' is core's in P1b
host.settings.get/set                              // a key in legacySettingsKeys reads and writes localStorage[key] raw (string), no prefix, no JSON
```

Core's `features` service (`core/features-service.js`):

```js
{ enabled() → boolean,                       // enableClipFeatures
  clipVector(path) → Float32Array | undefined,
  needsExtraction() → boolean,               // clipVectorsNeedExtraction()
  extract({ signal }) → Promise<void>,       // kickoffBackgroundExtractionIfEnabled({ signal })
  onEmbeddingsToggled((enabled) => …) → disposer }   // called synchronously, before the toggle's async work
```

The manifest (`modules/similarity/module.json`, PR 2):

```json
{ "id": "similarity", "name": "Similarity sort", "version": "1.0.0", "apiVersion": 1,
  "description": "Sort a folder so that similar images sit together.", "entry": "ui/index.js",
  "defaultEnabled": true, "requires": [], "optional": [],
  "uses": [{ "name": "features", "optional": false }],
  "contributes": { "sortSlot": true },
  "folderFiles": [ { "name": ".hash_cache.json", "kind": "cache", "maxBytes": 134217728 },
                   { "name": ".sort_cache.json", "kind": "cache", "maxBytes": 67108864 } ],
  "workers": ["workers/sorting-worker.js", "workers/hash-worker.js"],
  "legacySettingsKeys": ["sortAlgorithm", "sortKValue"] }
```

### Files Affected

| File | Action | Purpose |
|---|---|---|
| `core/sorting.js`, `core/progress.js`, `core/order.js`, `core/media.js`, `core/features-service.js` | Create (PR 1) | D1 |
| `core/module-host.js`, `core/host-api.js` | Modify (PR 1) | § 3.1 groups |
| `main/module-registry.js` | Modify (PR 1, PR 2) | validator widened (PR 1); `.hash_cache.json`/`.sort_cache.json` leave `CORE_RESERVED_FOLDER_FILES` (PR 2) |
| `media-viewer.js` | Modify (both) | PR 1: shared pieces out, delegates, host deps, signals; PR 2: similarity block, fields, lookups and handlers out |
| `index.html`, `styles.css` | Modify (PR 2) | `#sortSlot` (D6); the three controls' markup leaves `index.html` |
| `similarity-sort.js`, `sorting-worker.js`, `hash-pool.js`, `hash-worker.js`, `main-thread-hash.js`, `perceptual-hash.js`, `hash-parity.js` | Move (PR 2) | into `modules/similarity/ui/` and `workers/` |
| `modules/similarity/module.json`, `ui/index.js`, `ui/similarity-module.js`, `ui/caches.js`, `ui/controls.js`, `ui/format.js` | Create (PR 2) | the module |
| `main.js` | Modify (PR 2) | `'hash'`/`'sort'` leave `read-folder-cache`/`write-folder-cache`; the channels go if nothing else uses them |
| `eslint.config.mjs` | Modify (PR 2) | the moved files leave blocks 2c/3a/3a-jxl; the module blocks cover them |
| `scripts/check-e2e-needed.js` | Modify (PR 2) | path list, if it names a moved file |
| Tests | Create / Modify | Task lists below; § 4 names every rewired file |
| `scripts/renderer-line-ceiling.txt` | Modify | the user's ruling (PR 1), then the payback (PR 2) |
| `CLAUDE.md`, `.claude/rules/similarity.md`, `.claude/rules/core.md`, `.claude/rules/modules.md` | Modify / Create | Task 14 |
| `docs/ARCHITECTURE.md`, `PROJECT.md`, `docs/README.md`, the v2 spec § 21, the P1b design | Modify | Task 7 (PR 1), Task 14 (PR 2) |

**Live-surface preflight**: `CLAUDE.md` (Architecture tree; § State Management "Similarity sort" bullets; § Cache Management sort-cache and hash-cache bullets; § Async Patterns "Similarity sort"; § Active gotchas: hash-route parity, sort-progress card; § Testing (E2E): the `*-1x1.png` hash-route note), `PROJECT.md` (structure table, renderer count), `docs/ARCHITECTURE.md`, `.claude/agents/regression-checker.md` (grep `isComputingHashes`, `sortAbortController`, `handleSortBySimilarity`), `.claude/skills/run-media-viewer/` (grep the sort button), `README.md` (grep "similarity").

### Dependencies

- G2 merges before PR 1's first push; PR 1's branch merges `main` after it, and PR 2's merges PR 1.
- The user approves this plan. The ceiling raise for PR 1 is asked with its measured number (Task 7).
- Task 0 runs on `main` before PR 1's first commit.

### Model and Effort

| | Choice | Why |
|---|---|---|
| SP | 10 → **~12** (PR 1 ~5, PR 2 ~7) | The spec's 10 had no test-rewiring line; about 5,000 lines of glue tests move to a fake host. At the measured 1.6–1.9× slip, 19–23 is possible |
| Execution | Opus · `medium`; Sonnet · `medium` for Tasks 8 and 12 (moves and access paths) | The design is settled here. Subagent shells are not covered by the `preload.js` hook, but no task touches it |
| Switch | `/effort medium` and a `/compact` before Task 0 | Natural break: plan approved |
| Final review | Per PR, in a **separate chat** (ask first): PR 1 `/code-review xhigh`, PR 2 `/code-review max` or `xhigh` (the user's call, WEEKLY) | PR 2 is the 8+ SP row with the moved run and the caches |

---

### Task 0: Baseline (before any change)

Design § 7. On `main` after G2's merge (or today's `main` if G2 slips; the log says which).

- [x] **Step 0: Branch and record.** Create `g1-v2-p1b-host` from that `main`; commit the design and this plan, each linked from `docs/README.md` (the pre-commit index check refuses an unlinked spec): `docs(plan): v2 P1b design and plan`.
- [x] **Step 1: Pin the baseline build.** `git worktree add ..\mv-baseline <sha>` (copy, no junctions), `npm ci` there. Record `<sha>` in the log.
- [x] **Step 2: Profile copy.** Copy `%APPDATA%\media_viewer` to the research folder; every run sets `MV_USER_DATA_DIR` to a fresh copy of it.
- [x] **Step 3: Write the harness** in the research folder (not the repo): it launches a checkout's Electron through one shared launcher, a frozen copy of the baseline's `tests/e2e/helpers/` launch code with the checkout as a parameter (G2 changes the repo's copy, which would launch the two builds differently; each run samples the real window from main (minimised, visible, focused) at launch, after every step and at close, since Playwright keeps the page itself reading 'visible'; Task 13 compares only runs whose window was never minimised or hidden), grants and loads a folder, accepts the >1,000-file `confirm`, and reports, per run: launch → first media element loaded (ms); 20 Next steps (median ms from keypress to the new media's `load`); a forced re-sort (Shift+click on `#sortSimilarityBtn`) read from the run's `Similarity sort:` perf line; after a relaunch, a plain press on a folder with a saved order (the cache-hit apply) from the same line. It acts through the UI only (clicks and keys), so the same harness drives both builds.
- [x] **Step 4: Check what a load writes.** List the 6,745-file folder's dot-files before and after one launch with no sort. Expected: no new file. If `.feature_cache.json` appears, stop and tell the user.
- [x] **Step 5: Noise floor.** Three baseline-vs-baseline pairs on the 6,745-file folder. Record each measure's spread; the bar is the larger of 10% and that spread (design § 7).
- [x] **Step 6: The orders.** On the 6,745-file folder, one sort each for vptree and mst; copy `.sort_cache.json` out after each. On a copy of a 128-file folder in the scratchpad: simple (below its K cap), and clip with CLIP on. Keep the four `sortedPaths` lists in the research folder.
- [x] **Step 7: Cold scale run, stepping while it runs.** One cold vptree sort on the 31,913-file folder; during its hash phase the harness presses Next every 3 s and records each step's ms (median, 95th percentile, longest, and the steps that overlapped a hash-cache save, from the session log's timestamps). Record the run's perf line; delete only the two cache files it created.
- [x] **Step 8: Log** counts and timings only in § 4, each folder by its file count.

---

## PR 1: the host

### Task 1: `core/sorting.js`, the shared sort-run state and perf line

**Files:**
- Create: `core/sorting.js`
- Modify: `media-viewer.js` (fields 165–166, `_beginSimilarityRunState`/`_endSimilarityRunState` 8163–8181, `runSortingWorker` 8252, the AI sort's 9804 and 9826–9831 and 10008, the readers at 1758, 1765, 5039, 5307, 5525, 5615–5622, 5928, 5996, 6166, 8995, 9526; `_logSortPerf` 10026)
- Test: `tests/sorting-state.test.js`; modify `tests/similarity-sort-glue.test.js`, `tests/like-or-skip-glue.test.js`, `tests/media-viewer-utils.test.js` mock contexts that set `isComputingHashes`/`sortAbortController`

**Interfaces:**
- Produces:
  ```js
  export class SortState {
      begin(owner, controller)      // owner: 'similarity' | 'ai-sort'; throws Error('a sort is already running') if active
      end(controller)               // clears only when controller is the active one
      isRunning(owner = undefined)  // any owner, or that owner
      get owner()                   // string | null
      get controller()              // AbortController | null
      abort()                       // the progress card's Cancel: aborts the active controller
  }
  export function formatSortPerf(perf, liveCount)   // → the exact text _logSortPerf passes to logPerf today
  ```
- `MediaViewer`: `this.sorting = new SortState()`; `get isComputingHashes()` → `this.sorting.isRunning('similarity')` and `get sortAbortController()` → `this.sorting.controller` (D15). Every **write** of either (`grep -n "isComputingHashes =\|sortAbortController =" media-viewer.js`) becomes `begin`/`end`. `isPredictionSorting` stays the AI sort's own re-entrancy flag (338), and the AI sort calls `begin('ai-sort', controller)` where it assigns `sortAbortController` today. `_logSortPerf(perf)` becomes a one-line call of `formatSortPerf` + `logPerf`.

- [x] **Step 1: Write the failing tests** — `begin` twice throws; `end` with a stale controller leaves the active run; `isRunning('similarity')` false while `'ai-sort'` runs; `abort()` aborts only the active controller; `formatSortPerf` gives byte-identical text to today's for a cache-hit perf and a cold-run perf (expected strings copied from the two lines in today's perf log, folder-free).
- [x] **Step 2: Run, see them fail.** `npx vitest run tests/sorting-state.test.js`. Expected: FAIL (module not found).
- [x] **Step 3: Implement** `core/sorting.js`, the getters, and the writes. Glue mocks of `_beginSimilarityRunState`/`_endSimilarityRunState` and the AI sort's start gain a `sorting` fake; mocks that set the two names as plain fields stay as they are. No assertion changes.
- [x] **Step 4: Run the whole unit suite.** `npx vitest run`. Expected: PASS, count noted.
- [x] **Step 5: Commit** `refactor(core): the shared sort-run state moves to core/sorting.js`

### Task 2: `core/progress.js`, the progress card

**Files:**
- Create: `core/progress.js`
- Modify: `media-viewer.js:1680–1790` (`computeSortProgressView`, `updateProgressNotification`, `clearProgressNotification`, `updateSortProgress`), the Show `finally` (8037–8043)
- Test: `tests/progress-card.test.js` (jsdom); the cases for `computeSortProgressView` and `updateSortProgress` move here from `tests/media-viewer-utils.test.js` and `tests/similarity-sort-glue.test.js`

**Interfaces:**
- Produces:
  ```js
  export function computeSortProgressView({ phase, current, total })   // unchanged
  export class ProgressCard {
      constructor({ container, sorting })   // sorting: SortState (Cancel → sorting.abort(); Cancel hidden unless sorting.isRunning())
      updateText(message)                   // was updateProgressNotification
      updateSort({ phase, current, total }) // was updateSortProgress
      clear()                               // was clearProgressNotification
      clearIfOrphaned()                     // a 'notification-progress' card while no sort runs
      get element()                         // was this.progressNotification
  }
  ```
- `MediaViewer` keeps `updateSortProgress`, `updateProgressNotification`, `clearProgressNotification` as one-line delegates (D2), and `progressNotification` as a getter onto `progressCard.element`.

- [x] **Step 1: Move the existing cases** to `tests/progress-card.test.js` against `ProgressCard`, assertions unchanged; add: `clearIfOrphaned` keeps a card while a sort runs, keeps a text-form card, and clears a sort card with nothing running. Run; FAIL.
- [x] **Step 2: Implement; run the whole unit suite.** Expected: PASS.
- [x] **Step 3: Commit** `refactor(core): the progress card moves to core/progress.js`

### Task 3: `core/order.js`, the commit, Restore Order and the order signals

**Files:**
- Create: `core/order.js`
- Modify: `media-viewer.js` (`_restoreOriginalOrder` 5597–5651, `restoreOriginalOrderForTournament` 5653–5667, `_originalOrderOverLive`, the five `_invalidateSimilarityRun()` callers 3080, 3527, 5602, 5656, 9827, `_onOrderChanged`), `similarity-sort.js` (D3)
- Test: `tests/order.test.js`; `tests/similarity-sort.test.js` loses the three moved functions' cases (they move to `tests/order.test.js` unchanged)

**Interfaces:**
- Produces:
  ```js
  export function alignToLive(orderedPaths, liveFiles)   // moved, unchanged
  export function takeUserMark(viewer); export function userActedSince(before, after)   // moved, unchanged
  export class OrderController {
      constructor(viewer)        // reads/writes viewer.mediaFiles, currentIndex, originalMediaFiles, isSortedBySimilarity,
                                 // isSortedByPrediction, isTournamentMode, mlComparePairIndex, _orderGeneration, _fileOpInFlight,
                                 // _folderLoadInFlight, sorting; calls viewer._onOrderChanged, _waitForRenderIdle, showMedia,
                                 // showNotification, _refuseIfFileOpInFlight, _refuseIfFolderLoadInFlight, updateSortPredictionButton
      async commit(paths, { kind, mark, isLive })  // → { applied: true, committedPaths } | { applied: false, reason }
      async restore(kind)        // was _restoreOriginalOrder; 'similarity' | 'prediction'
      restoreForTournament()     // was restoreOriginalOrderForTournament
      originalOverLive()         // was _originalOrderOverLive
      current()                  // 'similarity' | 'prediction' | 'folder'
      onWillChange(fn) / willChange(reason)   // synchronous; a throwing listener is logged and skipped
  }
  ```
- `commit` is lines 7857–7913 of `_applySimilarityOrder` (the render-idle wait, then stale via `isLive()`, tournament, file action, folder load, empty, acted, render-settled, the snapshot, `alignToLive`, the flag, `_onOrderChanged('other')`, `currentIndex = 0`), in today's order. `_applySimilarityOrder` keeps its placement and calls `commit` (its signature and its glue cases stay until PR 2).
- `restore` and `restoreForTournament` call `willChange('restore')` / `willChange('tournament')` where they call `_invalidateSimilarityRun()` today; `loadFolder` and `_switchToFolderNow` call `willChange('folder')`; the AI sort's start calls `willChange('ai-sort')`. The renderer subscribes once: `this.order.onWillChange(() => this._invalidateSimilarityRun())`. The label writes in `restore`/`restoreForTournament` (5649, 5666) stay for now (PR 2 moves them to the module's `onOrderChanged`).
- **The list-assignment scan follows the code** (v2 spec § 15: "only `core/order.js` assigns the list"). `tests/like-or-skip-glue.test.js` fails on a new `this.mediaFiles =` outside its reviewed lists, in `media-viewer.js` only; the assignments that move to `core/order.js` would leave it unwatched. Widen it to scan `core/*.js` for `.mediaFiles =` too, with `core/order.js`'s assignments as the reviewed list, and plant one in another core file to see it fail.

- [x] **Step 1: Write the failing tests** — the widened scan, with its planted violation; the moved `alignToLive`/mark cases; `commit` against a fake viewer: declines `stale` when `isLive()` turns false during the wait, `busy` for a file action, a folder load or an unsettled render, `tournament`, `empty`, `acted` when the mark moved; on apply it snapshots `originalMediaFiles` only when not already sorted, sets the flag, calls `_onOrderChanged('other')` once, sets `currentIndex = 0`, and returns `committedPaths`; nothing in it awaits after the wait (a spy on `_onOrderChanged` runs in the same task as the checks). `willChange` calls listeners synchronously in order and survives a throwing one. The `restore` cases ported from `tests/similarity-sort-glue.test.js` (`_restoreOriginalOrder`, `restoreOriginalOrderForTournament`, `_originalOrderOverLive`) keep their assertions.
- [x] **Step 2: Run, see them fail.** `npx vitest run tests/order.test.js`. Expected: FAIL.
- [x] **Step 3: Implement**, wire `this.order = new OrderController(this)`, add the delegates (D2), and replace the five callers.
- [x] **Step 4: Whole unit suite, then the E2E files** `tests/e2e/similarity-sort.test.js`, `tests/e2e/sort-progress.test.js`, `tests/e2e/rating-safety.test.js`. Expected: PASS, unchanged.
- [x] **Step 5: Commit** `refactor(core): order commit, Restore Order and the will-change signal move to core/order.js`

### Task 4: `core/media.js`, the hash JPEG XL queue

**Files:**
- Create: `core/media.js`
- Modify: `media-viewer.js` (`_decodeJxlForHash` 8062–8093, `_hashJxlTail` 186, its two callers 8051 and 8192)
- Test: `tests/media-service.test.js`; the `_decodeJxlForHash` cases in `tests/similarity-sort-glue.test.js` move here

**Interfaces:**
- Produces:
  ```js
  export class MediaService {
      constructor({ decodeJxl, isJxl, releaseVideo, toMediaUrl, timeoutMs = MAIN_ROUTE_TIMEOUT_MS })
      decodeJxlForHash(path, { signal })   // today's queue: one at a time, each turn bounded, the tail waits for whenComplete; a turn whose signal is aborted throws 'Stopped'
      toUrl(path); isJxl(path); releaseVideo(video)
  }
  ```
- The renderer's two callers pass a signal built from today's `isStopped` (an `AbortSignal` the caller aborts when `isStopped()` would return true); the module in PR 2 passes its run's signal.

- [x] **Step 1: Move the cases; add**: two decodes run one after the other; an aborted signal skips its turn without blocking the next; a decode that never settles frees the queue after the timeout (fake timers). FAIL.
- [x] **Step 2: Implement; whole unit suite; `tests/e2e/hash-parity.test.js`.** Expected: PASS.
- [x] **Step 3: Commit** `refactor(core): the hash JPEG XL queue moves to core/media.js`

### Task 5: The host groups, core's `features` and the manifest validator

**Files:**
- Create: `core/features-service.js`
- Modify: `core/module-host.js`, `core/host-api.js`, `main/module-registry.js` (validator; list rows carry `uses`, `contributes`, `workers`, `legacySettingsKeys`), `media-viewer.js` (the host's new deps; the CLIP toggle emits `embeddingsToggled` first, 2521–2550; `_captureUndoFields`, `removeFileFromList`, `restoreFeatureCachesFromHistory` call the file hooks (D5); `_onOrderChanged` fires `onOrderChanged`)
- Test: `tests/module-host.test.js`, `tests/module-registry.test.js`, `tests/features-service.test.js`; `tests/rating-data-tail-glue.test.js` (its `_captureUndoFields` pin gains `moduleStashes`)

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: § 3.1. `ModuleHost`'s constructor gains `{ sorting, order, progress, media, features, render, ui, path, actions }`, each an object of plain functions MediaViewer supplies. `ModuleHost` gains `collectStashes(path) → { [id]: stash }`, `fileRemoved(path)`, `fileRestored(path, stashes)`, `orderChanged(kind)`.
- Validator (C6 widened): `uses` = `[{ name, optional }]`, each name a known provider (core provides `['features']`); `contributes` = an object whose only known key is `sortSlot: true`, and at most one module may claim it; `workers` = paths under `workers/` ending `.js`, existing, no dot segment; `legacySettingsKeys` = strings matching `/^[A-Za-z][A-Za-z0-9]{0,63}$/`, unique across modules, never a key core uses (`enableClipFeatures`, `customShortcuts`, …: the list is `CORE_SETTINGS_KEYS` in the registry). `provides`, `appData`, `styles`, `jobs`, `tools`, `permissions` stay later keys.

- [x] **Step 1: Write the failing tests**
  - Registry: each new key accepted in its valid shape and refused in each invalid one (planted: an unknown service, a second `sortSlot` claimant, `workers/../x.js`, a legacy key core owns, a duplicate legacy key across two modules → both invalid, C15).
  - Host: every § 3.1 call maps to its dep; `refuseStart` order (tournament silent, then the other owner's notice); `beginRun` uses the module id as owner; `apply` passes `kind` and returns the dep's result; legacy settings read and write raw strings (`get('sortKValue')` → `'500'` stored as `'500'`, not `'"500"'`), a non-legacy key keeps the `module.<id>.` JSON form; `services.use('features')` returns core's service only when declared, else throws; `collectStashes` returns only defined stashes per id and logs a throwing hook; `fileRestored` hands each module only its own stash; `onWillChange` and `onOrderChanged` listeners of a disposed module are dropped.
  - `features`: `onEmbeddingsToggled` listeners run synchronously inside `emit`, before the emitter's next statement.
  - Glue: `_captureUndoFields` includes `moduleStashes` when a module stashed something; `restoreFeatureCachesFromHistory` calls `fileRestored(entry.originalPath, entry.moduleStashes)` before its features guard; the CLIP toggle's handler emits before `resetMlModel()`'s async tail and before `deleteSortCache('clip')`.
- [x] **Step 2: Run, see them fail.**
- [x] **Step 3: Implement.** In PR 1 the renderer's own similarity code still keeps `perceptualHashes`, the `perceptualHash` undo field and its CLIP revert; the hooks serve modules only (removed in PR 2).
- [x] **Step 4: Whole unit suite.** Expected: PASS.
- [x] **Step 5: Commit** `feat(core): host groups for P1b - sorting, order, files events, progress, media, services`

### Task 6: A fixture module that uses every group, and the store at scale

**Files:**
- Create: `tests/e2e/fixtures/modules/sort-probe/` (`module.json`, `ui/index.js`), `tests/e2e/p1b-host.test.js`
- Modify: `index.html` (`#sortSlot` added after today's `#sortSettings`, empty, `style="display: none"`); `media-viewer.js` (the show and hide sites, 3204–3211, 3237–3245 and `setSortControlsVisible` 5671–5686, also set the slot's display: `contents` shown, `none` hidden)

- [x] **Step 1: Write the E2E** (`launchApp({ moduleRoot, modulesEnabled: ['sort-probe'] })`, `tests/e2e/helpers`): the probe renders a button into `host.ui.sortSlot()`, which is visible with a folder loaded and hidden at the drop zone and in Tournament mode; the probe registers a sorter, calls `beginRun`, reports progress, applies a reversed order through `order.apply`, and the cursor and screen show the reversed list's first file; Restore Order through `order.restore()` brings the folder order back; a folder switch fires `onWillChange('folder')` before the probe's pending apply commits (it returns `stale`); a move of the current file calls `onFileRemoved` and an undo calls `onFileRestored` with the probe's stash; `media.decodeJxl` decodes `static.jxl`; `services.use('features').enabled()` mirrors the CLIP toggle, and toggling CLIP off fires `onEmbeddingsToggled(false)`.
- [x] **Step 2: The store at scale (measured, not asserted).** The probe declares `.probe_cache.json` (cap 128 MiB), writes a synthetic 31,913-entry hash-cache-shaped object, reads it back; log write and read ms beside today's `writeFolderCache`/`readFolderCache` on the same object as text (5 interleaved pairs). During each write, load a fixture image through the app scheme and time it, against the same load with no write running: that is the pause a user stepping through files would feel. Record in § 4. If the store is more than 10% slower on either side, or the image load during a write is, stop and bring the numbers to the user (Risks row 1).
- [x] **Step 3: Run** `npx playwright test tests/e2e/p1b-host.test.js`. Expected: PASS.
- [x] **Step 4: Commit** `test(e2e): a fixture module exercises every P1b host group`

### Task 7: PR 1 — verify, measure, document, PR

- [x] **Step 1: Suites.** `npx vitest run` and `npm run test:e2e`; counts in § 4.
- [x] **Step 2: Lines.** `wc -l media-viewer.js` ≤ its value at the branch point; the combined count (renderer + `core/*.js`) measured. **Ask the user** for the ceiling with that number; edit `scripts/renderer-line-ceiling.txt` only after the answer. _(2026-12-04: the user chose to push before G2, so the renderer-only ceiling was lowered to 11,524 and no raise was needed; § 4.)_
- [x] **Step 3: Docs.** `.claude/rules/core.md` (the five files, one line each, and the delegates); `docs/ARCHITECTURE.md` (core files); `CLAUDE.md`'s Architecture tree; the comment sweep for every moved method name (§ Best Practices).
- [x] **Step 4: Push, PR** on `GoodAlex223/media-viewer-public`; ask the user before the review session (`/code-review xhigh`, separate chat).
- [x] **Step 5: Review rounds, merge** (the user's consent per PR), then PR 2's branch from the merge.

---

## PR 2: the move

### Task 8: Move the seven files into the module

**Files:**
- Move (`git mv`): `similarity-sort.js`, `hash-pool.js`, `main-thread-hash.js`, `perceptual-hash.js`, `hash-parity.js` → `modules/similarity/ui/`; `sorting-worker.js`, `hash-worker.js` → `modules/similarity/workers/`
- Modify: their relative imports (`hash-parity.js` imports `../workers/hash-worker.js`; `main-thread-hash.js` takes `toMediaUrl` as an option, D9); `eslint.config.mjs`; `scripts/check-e2e-needed.js`; `media-viewer.js` imports (temporarily from the module path until Task 10 deletes them)
- Test: import paths in `tests/sorting-worker.test.js`, `tests/hash-pool.test.js`, `tests/hash-pool-harness.js`, `tests/hash-worker.test.js`, `tests/main-thread-hash.test.js`, `tests/hash-parity.test.js`, `tests/similarity-sort.test.js`, `tests/feature-cache-harness.js`; `tests/perceptual-hash.test.js` scans `modules/similarity/**` instead of the root and the renderer (design § 6); `tests/lint-guard.test.js` and `tests/media-url.test.js` (their globs reach the module)

- [x] **Step 1: Move and fix imports**; `npm run lint`; `npx vitest run`. Expected: PASS with no assertion changes.
- [x] **Step 2: Plant**: a root-file import in a moved file fails `mv/module-imports`; a `file:` URL in `modules/similarity/ui/` fails `tests/media-url.test.js`; revert both.
- [x] **Step 3: Commit** `refactor(similarity): move the hash and sort files into modules/similarity`

### Task 9: The module

**Files:**
- Create: `modules/similarity/module.json` (§ 3.1), `ui/index.js`, `ui/similarity-module.js`, `ui/caches.js`, `ui/controls.js`, `ui/format.js` (D11)
- Modify: `main/module-registry.js` (the two names leave `CORE_RESERVED_FOLDER_FILES`)
- Test: `tests/modules/similarity/` (Task 11 fills it); one wiring test here

**Interfaces:**
- `ui/index.js`: `export function activate(host)` builds `SimilarityModule`, registers the four sorters (`vptree` 'VP-Tree (Fastest)', `mst` 'MST (Best Quality)', `simple` 'Simple (Limited)', `clip` 'CLIP (Semantic)'), renders the controls, subscribes `order.onWillChange`, `files.onOrderChanged`, `files.onFileRemoved/Restored`, `folder.onLoaded/onVisitEnd`, `features.onEmbeddingsToggled`; returns `{ deactivate, testApi }`.
- `testApi` (what the E2E reads, design § 6): `{ get isComputingHashes, get perceptualHashes, get sortAlgorithm, get hashParityMode, get lastHashParityReport, handleSortBySimilarity(force), _createHashPool(), computePerceptualHash(path), runSortingWorker(data) }` — exactly the names the E2E files use today, so their assertions stay.
- `SimilarityModule` (`ui/similarity-module.js`): today's methods 7219–8323 as members, each `this.<renderer member>` replaced by its § 3.1 call: `showNotification` → `host.ui.notify` (the offer: `{ sticky: true, action: { label: 'Show', run } }`, dismissed by `.close()`); `mediaFiles` reads → `host.files.list()` (the snapshot at the press) and `host.files.count()`; `currentIndex` → `host.files.current()`; `isSortedBySimilarity` → `host.order.current() === 'similarity'`; `_applySimilarityOrder` → placement here, then `host.order.apply(paths, { kind: 'similarity', mark, isLive })`; `_restoreOriginalOrder('similarity')` → `host.order.restore()`; `_refuseIfFileOpInFlight`/`_refuseIfFolderLoadInFlight` → `host.actions.refuseIfBusy({ folderLoad })`; `showMedia` → `host.render.show()`; `updateSortProgress`/`clearProgressNotification` → `host.progress`; `sortAbortController` → its own run controller, registered with `host.sorting.beginRun`; `_logSortPerf` → `host.sorting.logRun`; `clipCache`, `enableClipFeatures`, `clipVectorsNeedExtraction`, `kickoffBackgroundExtractionIfEnabled` → the `features` service; `window.electronAPI.path` → `host.path`; `localStorage` K and algorithm → `host.settings` legacy keys; `confirm` → `host.ui.confirm`; `this.isJxl`, `_releaseVideo`, `MediaUrl.toMediaUrl`, `_decodeJxlForHash` → `host.media`. The run's control flow, notices and comments move unchanged.
- `ui/caches.js`: `loadHashCache`, `saveHashCache`, `loadSortCache`, `saveSortCache`, `deleteSortCache`, `applyCachedSortOrder`, `insertNewFilesInSortedOrder` (8329–8805) over `host.store.folderFile`, with the visit from `folder.onLoaded`. A read `{ status: 'unreadable', reason: 'does not parse' }` counts as empty and may be overwritten; any other `unreadable` counts as empty and is not merged; `absent` is empty.
- `ui/controls.js`: renders into `host.ui.sortSlot()` the button (class `sort-similarity-btn`, the title with "Shift+click to force re-sort (ignores cache).", the `shuffle` icon via `host.ui.icons`, label span `.btn-label`), the select (four options, today's text), and `#sortSettings` with `#sortKValue` (`min="10"`, `step="10"`, default `500`), each with today's attributes; the change handlers write the legacy keys as today (`< 10` resets to `'10'`).
- `onOrderChanged` and `onWillChange` handlers: the label from `host.order.current()` and the run state; `_invalidateSimilarityRun` as today.
- `onEmbeddingsToggled(false)`: if `sortAlgorithm === 'clip'`, set it to `'vptree'` in the setting and the select, synchronously; then `deleteSortCache('clip')` (best effort, as today).

- [x] **Step 1: The wiring test** (`tests/modules/similarity/wiring.test.js`): the real `ModuleHost` over fakes of its deps, the real module: activation registers four sorters and renders four controls with today's IDs into the slot; a press with a cached order applies through `order.apply` and saves through `folderFile`; `deactivate` aborts a run. FAIL.
- [x] **Step 2: Implement** the module files.
- [x] **Step 3: Run** the wiring test. Expected: PASS.
- [x] **Step 4: Commit** `feat(similarity): the similarity module`

### Task 10: The renderer lets go

**Files:**
- Modify: `media-viewer.js` (delete 7219–8805 except what core still needs; the state fields 160–177 and 179–180; the lookups 538–554 and `updateSortSettingsVisibility`; the handlers 2390–2425; the CLIP revert at 2533–2549; the `perceptualHashes` lines in `removeFileFromList`, `_captureUndoFields`, `restoreFeatureCachesFromHistory`, folder load 3119/3548; the label writes in core's restore paths; the renderer's `_invalidateSimilarityRun` subscription; the imports of moved files; the show and hide sites stop touching the three controls and toggle only `#sortSlot`, and `updateSortSettingsVisibility` goes, since the module owns K's visibility and a hidden slot hides it in Tournament mode; core's reads of `isComputingHashes`/`sortAbortController` become `sorting.isRunning('similarity')`/`sorting.controller` and the getters go, D15), `index.html` (the three controls' markup goes; `#sortSlot` stays), `core/order.js` (`restore` stops writing the module's label), `main.js` (`'hash'`/`'sort'` channels)
- Test: `tests/caches.test.js` in `tests/modules/similarity/` for the read rules above

- [x] **Step 1: Write the cache-read tests**: `does not parse` → empty and the next save writes; `unreadable: not permitted` → empty, not merged, the save's failure warns once per run; values that are not `0`/`1` strings or longer than 4,096 are dropped; a read whose visit ended loads nothing. FAIL.
- [x] **Step 2: Delete and rewire**; `npm run lint`; `npx vitest run`. Expected: only the glue tests Task 11 rewires fail. **PR #1 review #1 (carried here):** core's "a sort is running" refusals read `this.sorting.isRunning()`, any owner, not `isRunning('similarity')`, per design § 4's table: the bulk dislike (`dislikeSkippedFiles`), its undo (`handleCancel`'s `skipBatch` branch), `switchMode`'s Tournament entry, and the Tournament prompt's Accept and Start; and, from PR #1's review round 2, the ML worker's `progress` router (`} else if (!this.isComputingHashes)`: with another owner's card on screen, a worker progress with no AI sort running rebuilds that card as text, destroying its bar and Cancel) and `OrderController.restore`'s re-check after its render-idle wait (`v.isComputingHashes || v.isPredictionSorting`: a module run that begins during the wait lets the restore commit under it; read `v.sorting.isRunning()`). PR 1 fixed only the two sort starts, where another owner's run made `sorting.begin` throw. Add one glue test per site with a module-owned run.
- [x] **Step 3: Measure** `wc -l media-viewer.js` and the combined count; log both.
- [x] **Step 4: Commit** `refactor(renderer): the similarity sort leaves media-viewer.js`

### Task 11: Rewire the glue tests to the module

**Files** (every file named; § 4 records each case's fate):
- Move/rewrite into `tests/modules/similarity/`: the similarity cases of `tests/similarity-sort-glue.test.js` (all 36 extractions; the file goes when empty), `tests/like-or-skip-glue.test.js` ("a failed similarity sort leaves the list and the skips as they are", and the `handleSortBySimilarity` describe), `tests/media-viewer-utils.test.js` (`loadHashCache`, `saveHashCache`, `saveSortCache`, `insertNewFilesInSortedOrder`, `_hashThroughPool`), `tests/integration/cached-sort-path.test.js`
- Keep on core: the cases that test core's side (`removeFileFromList`, the refusals, `restoreOriginalOrderForTournament`, the tournament prompts, `handleSortByPrediction`'s invalidation) move to `tests/order.test.js`/stay in their files with a fake module listener in place of `_invalidateSimilarityRun`
- Check, fix access only: `tests/keyboard-shortcuts.test.js`, `tests/logger.test.js`, `tests/ml-worker.test.js`, `tests/video-release.test.js`, `tests/rating-data-safety-glue.test.js`, `tests/rating-data-tail-glue.test.js`, `tests/recent-folders-glue.test.js`, `tests/check-e2e-needed.test.js`
- Create: `tests/modules/similarity/fake-host.js` (built from Task 5's contract-test fakes)

- [x] **Step 1: Rewrite each case** against `SimilarityModule` and the fake host. Each keeps its assertions; a case whose setup cannot be expressed is listed in § 4 with what replaces it (none dropped silently).
- [x] **Step 2: D12** — create `tests/helpers/extract-method.js` if any renderer extraction remains in 3+ files, else note the reason for the BACKLOG closeout. Not needed: the one module test that extracts renderer source uses `tests/feature-cache-harness.js`'s `extract` (§ 4, ledger ruling).
- [x] **Step 3: Review Focus tests** owned here: the offer appears after a navigation during the hash phase and Show applies it; a `willChange` during Show's apply makes it commit nothing; the card's Cancel aborts the module's run, never an `'ai-sort'` run; `onEmbeddingsToggled(false)` reverts the select before the `deleteSortCache` promise starts.
- [x] **Step 4: Run** `npx vitest run`. Expected: PASS; count ≥ the pre-PR-2 count minus the deleted renderer extractions, each accounted for in § 4.
- [x] **Step 5: Commit** `test(similarity): rewire the glue tests to the module and a fake host`

### Task 12: E2E access paths

**Files:** `tests/e2e/similarity-sort.test.js`, `tests/e2e/hash-parity.test.js`, `tests/e2e/sort-progress.test.js`, `tests/e2e/security-csp-walk.test.js`, `tests/e2e/rating-safety.test.js` (its one similarity reference), plus a new case in `tests/e2e/similarity-sort.test.js`

- [x] **Step 1: Access paths only.** `mediaViewer.handleSortBySimilarity` → `mediaViewer.modules.similarity.handleSortBySimilarity`, and the same for `isComputingHashes`, `_createHashPool`, `computePerceptualHash`, `runSortingWorker`, `hashParityMode`, `lastHashParityReport`, `sortAlgorithm` (testApi, Task 9). `isSortedBySimilarity` stays on `mediaViewer` (core's flag). `sortAbortController` → `mediaViewer.sorting.controller`. `updateSortProgress` stays (delegate). No assertion changes; the diff shows only access paths.
- [x] **Step 2: New cases** (Review Focus 4–5): with `sortAlgorithm: 'mst'` seeded, the select shows `mst` on launch; with CLIP on and `clip` selected, unchecking CLIP shows `vptree` in the select; with the module disabled (`modulesEnabled: []` over the real module root), the slot is empty and an AI-sort Restore Order still works.
- [x] **Step 3: Run** `npm run test:e2e`. Expected: PASS; count logged.
- [x] **Step 4: Commit** `test(e2e): similarity tests reach moved state through modules.similarity`

### Task 13: Verify behaviour and timings

- [x] **Step 1: Header unchanged.** Screenshot the header with a folder loaded on the baseline worktree and on the branch (same window size), and compare pixels; any difference is fixed or shown to the user.
- [x] **Step 2: Same orders.** Re-run Task 0 Step 6 on the branch; each `sortedPaths` equals the baseline's (simple only below its cap).
- [x] **Step 3: Timings.** Alternate baseline and branch, three pairs per measure (Task 0 Step 3), then one cold run on the 31,913-file folder with the stepping of Task 0 Step 7; the store's load and save at that size. Each median within the bar, and the stepping's 95th percentile too; the longest step goes to the user beside the baseline's. Record in § 4. Past the bar: investigate before the merge (design § 7).
- [x] **Step 4: Manual smoke** on the profile copy: sort, navigate during the hash phase, Show; Restore Order; Shift+click; switch CLIP off with CLIP selected; turn the module off in F1, restart, sort controls gone, AI sort works; on again.

### Task 14: Rules, docs, PR

- [x] **Step 1: Rules move.** Create `.claude/rules/similarity.md` scoped to `modules/similarity/**`; move the bullets named in the live-surface preflight. Rule-loss check: list every rule sentence before and after, plant one deletion and see the check catch it (G5 audit spec :100, :140). Caller-facing rules stay in `CLAUDE.md` (memory: a path-scoped rule follows its readers).
- [x] **Step 2: Sweep** every moved symbol across tests, comments, `CLAUDE.md`, `.claude/`, `docs/` (not archives or frozen specs); re-read every comment attached to changed code.
- [x] **Step 3: Docs.** `docs/ARCHITECTURE.md` (the module, the file tree); `PROJECT.md` (structure, renderer count); `docs/README.md` (the design and this plan); the v2 spec § 21 row (design § 5.2 "Docs"); the parent § 14 table: "Extract ShortcutManager module" moves to P4b.
- [x] **Step 4: Lines.** Combined count at or below its pre-PR-1 value; lower `scripts/renderer-line-ceiling.txt` to the final count.
- [x] **Step 5: Push, PR, review** (ask the depth first), rounds, merge with the user's consent; then closeout per WEEKLY (Status `✅ <merge-SHA>`, BACKLOG per design § 10, the baseline worktree removed).

---

## 4. Implementation Log

### 2026-12-04 — PHASE: Planning

Brainstorm, design and builder check in one session (design approved "Looks right"). The plan was written at Opus · `xhigh` from today's code at `8fa0586`.

### 2026-12-04 — PHASE: Execution starts (Task 0)

The user approved the plan ("Looks right") and chose native execution. G2 has not merged; WEEKLY allows G1's first phase locally with no push before it. Task 0 therefore runs on today's `main` (`8fa0586`). G2 changes only the push checks and the E2E window options, not the app, so the baseline build is the one PR 1 starts from. `g1-v2-p1b-host` merges `main` after G2, before its first push.

### 2026-12-04 — Task 0: the baseline (build `8fa0586`, pinned worktree)

Harness, raw results and the folders' names live in `%APPDATA%\media_viewer\research\2026-12-04-p1b-timing\`, outside git. Every run used a fresh copy of the user's profile (`MV_USER_DATA_DIR`), which carries the user's own sort settings: vptree, K = 45,710.

- **Launch.** Both builds start through one frozen copy of the baseline's E2E launch code, with the checkout as a parameter. G2 changes the repo's copy, and a side agent noted that the two builds would otherwise be launched, and possibly throttled, differently. Every run recorded `visibilityState` and `hasFocus()` at launch and after the load, all `visible` and focused. A second side-agent note (a covered or minimised window may be throttled) led to main-side window samples at every step, after these runs; the page cannot tell, since Playwright keeps it reading 'visible'. Measured: a minimised window under this launch is not throttled (in 2 s, 122 frames against 114 shown, and unclamped 10 ms timers). Task 13 re-runs the baseline side with the samples.
- **Writes.** Loading the 6,745-file folder wrote no file. A sort writes only `.hash_cache.json` and `.sort_cache.json`. Feature extraction starts only from a CLIP sort or the AI sort.
- **Noise floor** (Step 5): three baseline-vs-baseline pairs on the 6,745-file folder.

  | Measure | Median | Largest in-pair spread | Bar |
  |---|---|---|---|
  | Launch to renderer ready | 1,125 ms | 11.1% | 11.1% |
  | Folder load to first media loaded | 1,788 ms | 19.9% | 19.9% |
  | Next, keypress to media loaded (median of 20) | 177 ms | 2.4% | 10% |
  | Forced re-sort, total | 69,888 ms | 4.3% | 10% |
  | Cache-hit apply, total | 122 ms | 26.2% | 26.2% |

  The forced re-sort is almost all the sort phase (about 70 s at K = 45,710). The cold vptree sort of the same folder took 207 s (hash 124 s, sort 83 s); it overlapped a unit run, so it is not a comparison number.
- **Orders** (Step 6): vptree and mst on the 6,745-file folder (6,743 media files), simple and CLIP on a 128-file copy. vptree is deterministic: a second baseline run gave the same 6,743 paths in the same order.
- **Cold scale run, stepping** (Step 7): one cold vptree sort of the 31,913-file folder (31,910 media files), Next every 3 s from the press to the perf line. Total 1,150 s: hash 238 s, save 3 s, sort 909 s, outcome `offered` (the stepping counts as acting). The hash cache came to 10.8 MB, the sort cache 2.6 MB.

  | Steps | Count | Median | 95th pct | Longest |
  |---|---|---|---|---|
  | All | 382 | 171 ms | 217 ms | 273 ms |
  | During hashing | 80 | 159 ms | 228 ms | 273 ms |
  | During the sort | 302 | 173 ms | 210 ms | 237 ms |

  Main's write of a hash-cache save (its tmp's first event to the rename, from a folder watcher) took 5 ms median, 42 ms at most.

### 2026-12-04 — PR 1, Tasks 1–6

Committed `2ee7940` (sorting), `a4eafd3` (progress card), `d58ad3b` (order), `e453766` (media), `896f826` (host groups), `f167721` (the fixture module). Unit 3,589 passed + 1 skipped. `media-viewer.js` 11,674 → 11,521; with `core/*.js`, 12,383 → about 13,060. Each task's rulings are in the execution ledger and go into § 5 at Task 7.

**Task 6 Step 2, the store at scale: the stop condition was hit** (Risks row 1). A synthetic 31,913-entry hash-cache-shaped object (about 10 MB pretty-printed), 5 interleaved pairs, medians:

| | Module store | Today's text channel |
|---|---|---|
| Write | 181 ms | 88 ms |
| Read | 125 ms | 64 ms |
| An image load during a write (idle: 3.5 ms) | 153 ms | 60 ms |

Where the time goes (Node, the same object): the IPC copy 35 ms each way, the `firstNonJson` walk 18 ms, the pretty stringify 34 ms, the disk write 6 ms; for a read, the file read 18 ms, the parse 24 ms, the copy back 56 ms. The store moves the serialise, parse and copy work from the renderer onto main, which also serves every picture load. Brought to the user before PR 2.

**The user's ruling (2026-12-04): keep the store.** PR 2 builds on the module store as designed. Task 13's stepping check on the 31,913-file cold run decides, against the baseline's median 171 ms, 95th percentile 217 ms and longest 273 ms. If it misses the bar, a text variant of the store (the module hands main ready-made text, as today) is added before PR 2 merges. That changes the folder-file IPC, so it needs a `/claude-security` scan first. Four steps overlapped one: 159, 236, 171 and 188 ms. The two cache files the run created were deleted afterwards, after a check that both postdated its start.

### 2026-12-04 — PR 1, Task 7

Suites at `9a0fe92`: unit 3,589 passed + 1 skipped; full E2E 294 passed, 8 skipped, 0 failed (11.7 min). Docs `9a0fe92`. Lines: `media-viewer.js` 11,674 → 11,524 (−150); with `core/*.js` 12,383 → 13,063 (+680, the host groups PR 2 builds on; PR 2 moves about 1,600 lines out).

**The user's ruling (2026-12-04): push PR 1 now, before G2**, one PR at a time (push, review in a separate chat, merge), instead of WEEKLY's "G2 merges before P1b's first push". What that order protected, and what it costs to skip it for PR 1: (1) the push runs the E2E suite with visible windows; (2) the push check counts only `media-viewer.js`, so PR 1's +680 in `core/` is not checked by it. The PR body states the combined count instead, and G2's starting value is still the user's ruling, asked with the count that day (13,063 if PR 1 has merged), so PR 1 needs no raise. The ceiling file is lowered to 11,524. PR 2 continues this plan (Tasks 8–14) with no new design; the closeout runs once, after PR 2 merges.

### 2026-12-04 — PR 1: review and merge

[PR #1](https://github.com/GoodAlex223/media-viewer-public/pull/1) on the public repository (10 commits, all this plan's), pushed at `1d5586c`, reviewed at `/code-review xhigh` in a separate chat over three rounds: 12 findings, then 2, then none. Each finding was checked first-hand before it was fixed (`ddf8159`, `7521794`). Round 1 raised the ceiling 11,524 → 11,531 with the user's approval, asked with the number: the similarity sort refuses another module's run, and a refused press names the run's owner. Its finding #1 had five more refusal sites, and round 2 added two readers; all seven are carried to Task 10 Step 2. Every push ran the full E2E suite (294 passed, 8 skipped). **Merged with the user's consent as `bbb91f4`** (2026-12-04, a merge commit). `media-viewer.js` 11,531, at its ceiling; with `core/*.js`, 13,171. PR 2 must bring the combined count to 12,383 or below, at least 788 lines out.

### 2026-12-05 — PR 2 starts (Tasks 8–14)

Branch `g1-v2-p1b-similarity` from `main` at `bbb91f4`, in a fresh session; the execution ledger carries every ruling so far.

### 2026-12-05 — PR 2, Tasks 8–12

Committed `238b162` (Task 8, the seven files into `modules/similarity/`), `a9fcfa4` (Task 9, the module), `990a6d0` … `f908358` (Task 11, six parts), `6827a28` (Task 10, the renderer's similarity code deleted), `e91a81d` (Task 12, the E2E access paths).

- **Order: Task 11 ran before Task 10.** Task 10's commit would otherwise carry failing glue tests, and the pre-commit hook runs Vitest. Task 11 added the module's own tests (`tests/modules/similarity/`, 14 files, 236 cases) beside the old renderer-extraction cases; Task 10 then deleted the renderer code together with the cases it made unrunnable. Per-case fates are in the execution ledger's workspace.
- **Suites.** Unit 3,613 → 3,752 passed + 1 skipped (85 files). Full E2E at `e91a81d`: 297 passed, 8 skipped, 0 failed (11.6 min), three new cases included (a saved algorithm reaches the picker at launch; CLIP off with CLIP selected puts the picker back on vptree; with the module off the slot is empty and the AI sort's Restore Order works).
- **Lines.** `media-viewer.js` 11,531 → 9,911 (−1,620; the ledger's 9,912 was one off); with `core/*.js` 13,171 → 11,543, below the pre-PR-1 12,383 by 840.
- **Rulings with an effect a user or a later phase may see** (the full list is in the final message):
  - `read-folder-cache` and `write-folder-cache` stay in main and the preload bridge, with no caller. `tests/bridge-surface.test.js` pins every bridged channel to a main handler, so removing them is a `preload.js` change, which this plan stops on (§ 6).
  - The module's `testApi` is its instance, so the E2E stands in for its hash pool, main-thread route and sort worker by assigning them on it.
  - `host.log` gains `warn`: the hash pool's per-file notes were warn-level, and `error` would turn up to 20 a run into ERROR lines.
  - A cache read that is `unreadable` for a reason other than "does not parse" is never saved over by the module itself; a save whose visit ended during its own read writes nothing (before v2 it wrote to the folder just left; both caches are recomputable).
  - At a visit's end (the quit), a live run saves its unsaved hashes first, as the run's Cancel did before v2.
  - The button's label follows `host.order.current()` on each order change. In one hidden state (the drop zone after a failed folder switch) it may differ from before until the next load.
  - The sort-probe fixture no longer claims the sort slot: two claimants are both invalid (C15), and the app root now always holds the similarity module.
  - D12: no shared extract helper in this PR; about ten core-side test files keep their own copies (§ 6).

### 2026-12-05 — Task 13: behaviour and timings against the baseline (`8fa0586`)

Branch at `e91a81d` plus docs; the same harness and frozen launcher as Task 0, every window visible throughout.

- **Header** (Step 1): pixel-identical, 0 differing pixels at two instants a second apart. The first capture could not tell: the header fades in on hover over the media, and two captures of the branch alone differed by 132,043 pixels. The shot now pins it shown with no transitions; within one run, the two shots still differ by 29,462 pixels (the media behind the translucent header), the same count on both builds.
- **Orders** (Step 2): vptree and mst on the 6,745-file folder (6,743 paths each), simple and CLIP on the 128-file copy: every `sortedPaths` and `startFile` equals the baseline's.
- **Timings** (Step 3), three interleaved pairs on the 6,745-file folder:

  | Measure | Baseline (median) | Branch (median) | Change | Bar |
  |---|---|---|---|---|
  | Launch to renderer ready | 963, 925, 927 (927 ms) | 934, 935, 947 (935 ms) | +1.0% | 11.1% |
  | Folder load to first media loaded | 1,676, 1,765, 1,669 (1,676 ms) | 1,691, 1,746, 1,709 (1,709 ms) | +1.9% | 19.9% |
  | Next (median of 20) | 182, 170, 169 (170 ms) | 175, 169, 170 (170 ms) | +0.1% | 10% |
  | Forced re-sort, total | 63,837, 63,842, 63,918 (63,842 ms) | 63,886, 63,944, 63,917 (63,917 ms) | +0.1% | 10% |
  | **Cache-hit apply, total** | 109, 142, 107 (109 ms) | 143, 161, 131 (143 ms) | **+31.2%** | 26.2% |

  **The cache-hit apply is past its bar.** Investigated: the gap is in its `load` phase (baseline 87, 125, 84 ms; branch 116, 134, 117 ms), the reads of the sort cache (1.0 MB) and the hash cache (2.2 MB) through the module store; `apply` is unchanged (21, 16, 21 against 25, 25, 13 ms). It is the store's read cost Task 6 measured (main parses, checks and copies the value instead of passing text). The forced re-sort shows the same cost in its `load` (about +15 ms) and `save` (about +17 ms), hidden by its 63 s sort. Brought to the user before the merge (design § 7). **The user's ruling (2026-12-05): accept the +34 ms** as a known cost of the store; no text variant. Stepping, the measure the store ruling hinged on, passes.
- **Cold scale run, stepping** (31,913-file folder, Next every 3 s from the press to the perf line): total 1,094 s (hash 178 s, save 4.6 s, sort 912 s, outcome `offered`) against 1,150 s (238 s, 3.1 s, 909 s). One run each, a day apart, so the hash phase is not compared.

  | Steps | Baseline | Branch |
  |---|---|---|
  | Count | 382 | 363 |
  | Median | 171 ms | 168 ms |
  | 95th percentile | 217 ms | 218 ms |
  | Longest | 273 ms | 327 ms |
  | 250 ms or more | 2 | 7 |
  | Overlapping a cache save | 159, 236, 171, 188 ms | 160, 157, 165 ms |

  Median and 95th percentile are within the bar. Both runs' longest step is the first, 3 s in, while the hash pool starts; the branch's second-longest (310 ms) falls in the sort phase, which writes no cache. Main's write of a hash-cache save: 5 ms median, 37 ms at most (baseline 5 and 42). The run's two cache files have the baseline's sizes (10,801,828 and 2,633,083 bytes) and were deleted afterwards, after a check that both postdated its start. The store-at-scale ruling (2026-12-04) is met: no text variant is needed for stepping.
- **Manual smoke** (Step 4), `run-media-viewer` on a copy of the user's profile and an 800-image synthetic folder (hash phase 2.8 s): sort, Next during hashing, the "Show" offer (list and cursor unchanged until Show), Show, Restore Order, Shift+click (a forced re-sort applied at once), CLIP off with CLIP selected (picker, setting and module back on vptree), the module off in F1; then a relaunch on that profile (slot empty, the AI sort trains and sorts, its toggle-off restores the folder order), the module on again; a third launch has the controls and sorts. All passed, no console errors. The relaunch was a close and a launch, not Restart now, which the driver cannot follow; `tests/e2e/modules.test.js` covers that button.

### 2026-12-05 — Task 14 Step 1: the rules move (disposition)

`.claude/rules/similarity.md` (scoped to `modules/similarity/**` and `tests/modules/similarity/**`) takes the module's own rules; caller-facing rules stay in `CLAUDE.md`, which goes from 76,279 to 73,998 bytes.

| Old rule (`CLAUDE.md` unless named) | Disposition |
|---|---|
| Architecture tree: the seven moved files | One `modules/` line names `similarity/`; the files' blurbs move to the rules file's Layout bullet |
| Testing: the worker abort flag; the classic- and module-worker export patterns | Stay (their readers are `tests/`), with the new paths |
| Testing (E2E): the `*-1x1.png` hash-route note | Stays (E2E readers) |
| Data Structures (MinHeap, VPTree, blockhash, cosine, the renderer's `calculateCosineDistance`) | Rules file; a pointer stays |
| State: the CLIP-disable order | Core's half reworded (the toggle announces itself first, then the model reset; the unload timer); the revert, the cache deletion and the order's reason move to the rules file |
| `removeFileFromList`, `_captureUndoFields`, `restoreFeatureCachesFromHistory`: the perceptual hash | Reworded: each module's state through `moduleHost.fileRemoved` / `collectStashes` / `fileRestored` |
| Cache Management: the sort-cache bullet | Rules file (sort cache, hash cache, placement); a pointer stays. Its reason "since `read-folder-cache` returns `null` for an unreadable file" is dropped: the store separates `absent` from `unreadable` |
| Bulk-rated bullet: the hash-cache value rule; `write-folder-cache` | The value rule to the rules file (pointer); `write-folder-cache` stays, marked as having no caller |
| Event Listener Lifecycle: `sortAbortController` | Reworded: `sorting.controller` |
| Async Patterns: the six "Similarity sort" bullets | The run, the apply, the staleness token, the hash pool and the gen bump to the rules file; one bullet keeps what callers need (one sort run, the order commit and its render-idle reason, Restore Order, `willChange`) |
| Active gotchas: the progress card's routing | Reworded for a run's owner; the card's Cancel follows `sorting.isRunning()` |
| Active gotchas: the hash route's parity recipe | Rules file; "never transfer a `jxlFrameCache` buffer to a worker" stays |
| `core.md`: the D15 getters | Removed (the getters are gone); the line says core reads `sorting` directly |
| `core.md`: `stoppedSignal`, `_decodeJxlForHash`; the CLIP toggle | Reworded (`host.media.decodeJxl`, the module's `stoppedSignal`; the module's handler) |
| `modules.md`: "today's five per-folder files are reserved for core" | Reworded: three, since the hash and sort caches are the module's |

**Rule-loss check** (G5 spec § 7): a fresh agent on the session's model got every removed or rewritten line as it read before (29 lines) and the four new files, with one more rule quietly deleted from the rules file's copy (the hash-cache value rule). It flagged the planted deletion, so the check can fail. Its other findings: the CLIP order's reason was lost (restored), the `read-folder-cache` reason (dropped on purpose, above), three symbols no longer named (`deleteSortCache`, `_similarityRunGen`, `_decodeJxlForHash`: named again), and the tree blurbs (restored to the Layout bullet). It also found a stale comment in `ui/similarity-sort.js` (fixed).

### 2026-12-05 — PR 2 pushed

[PR #2](https://github.com/GoodAlex223/media-viewer-public/pull/2) on the public repository (14 commits, all this plan's), pushed at `8212e65`. The pre-push hook's line check read 9,911, at the ceiling, and its full E2E run passed (297 passed, 8 skipped, 11.2 min). The review runs at `/code-review xhigh` in a separate chat (the user's choice, 2026-12-05); the merge waits for the user's consent.

### 2026-12-06 — PR 2 review round 1

The xhigh review ([comment](https://github.com/GoodAlex223/media-viewer-public/pull/2#issuecomment-7446392708), reviewer session `485ef1bf`) found 8 issues and held none back. Each was checked first-hand at its coordinates, and all 8 hold; each fix has a test that failed first (13 failing cases, all for the expected reason).
- **#1 (important): a quit during a folder's first sort saved nothing.** `saveHashCache` read before writing unless the visit was marked merged, and only a parsed load marked it, so the quit's save, issued in `onVisitEnd`, came back to an ended visit. A load now counts as the merge unless the file is unreadable for a reason other than not parsing. **Withdrawn**: PR #85 #20's "a load that found no file leaves the first save to read" (its test is rewritten): a file another app window writes between that load and the first save is now written over, as it already was after any merge (the app has no single-instance lock). Both costs are recomputable hashes.
- **#2 (important): a bulk dislike with failed moves dropped those files' hashes.** Collecting a module's stash takes it; the batch collected every file's before any rename. It now collects each file's undo fields once its rename succeeded, as the single moves do.
- **#3 (on main too): a `sortedPaths` that is not an array** passed `loadSortCache` and threw "not iterable" in the cached apply, failing every sort with that algorithm. The entry now counts only with an array, keeping its string names.
- **#4–#8 (nits), all fixed:** the visit's end resets the label to "Sort by Similarity"; a quit ends a live run as `cancelled` again (the visit-based staleness made it `stale`; `run.closed`); a saved `'clip'` with CLIP off reverts to vptree at the module's start; `tests/media-service.test.js` pins `HASH_JXL_TURN_TIMEOUT_MS` to `MAIN_ROUTE_TIMEOUT_MS`; the `clearTimeout` spy restores in `finally`.

Unit 3,752 → 3,765 passed, 1 skipped. `media-viewer.js` stays at 9,911 (the batch's comment was shortened to fit). Pushed at `326b2b5`: the pre-push E2E passed (297 passed, 8 skipped, 13.2 min); the line check read 9,911, at the ceiling.

### 2026-12-06 — PR 2 review round 2

[Round 2](https://github.com/GoodAlex223/media-viewer-public/pull/2#issuecomment-7446870611) (the reviewer's own check of `326b2b5`, not a forked run): **no issues found**. It accepted all 8 responses, including the three disclosed leftovers (#1's withdrawn PR #85 #20 property, #5's post-commit `cancelled`, #6's open-folder `'clip'` entry). Its three held-back notes, each ruled on here: all recorded, none fixed.
- **The label during the close's save** reads "Sort by Similarity" over a similarity order (`_onVisitEnd`). Recorded, not fixed: the app is closing.
- **A quit during a cache hit's post-commit render, or its hash save, loses that run's `.sort_cache.json` update.** Checked first-hand: `endIfStale()` throws before `saveSortCache` once the visit has ended (C9). The hashes are saved at the visit's end, so the next press re-places only the added files. Recorded, not fixed (§ 6): a save there would read before writing, so it would end with the visit, the same shape as round 1's #1.
- **A quit after a commit logs `cancelled`** and shows "❌ Sorting cancelled": disclosed under #5. Recorded, not fixed.

## 5. Key Discoveries

- **The module store is about 2× slower than the text channel at 31,913 entries**, and a picture load during a save waits about 2.5× longer: the store moves the JSON work onto main, which serves the pictures (§ 4, Task 6). The user ruled to keep it; Task 13 decides with the real stepping run.
- **An E2E launch helper is part of what a timing compares.** G2 changes the repo's copy, so the harness starts both builds through one frozen copy and records each window's visibility and focus (a side agent's note).
- **D15's getters made a silent loss visible**: `tests/e2e/sort-progress.test.js` assigned both names as fields, which a getter-only accessor drops without an error in a page script. Its setup now begins a run.
- **The store's read cost shows on a cache hit**: +34 ms median (109 → 143 ms) for the two cache files' 3.2 MB, past that measure's bar; the user accepted it (2026-12-05). Stepping during a cold run is unchanged.
- **A capture of the header needs its fade pinned**: it fades in on hover over the media, so two plain captures of one build differed by 132,043 pixels.
- **The baseline is deterministic for vptree** (two runs, the same 6,743 paths), so Task 13 can compare orders exactly.
- **The user's K is 45,710**, so the sort phase dominates every run on these folders (about 70 s at 6,743 files, 909 s at 31,910); the hash phase is 124 s and 238 s cold.

## 6. Future Improvements

- **Remove `read-folder-cache` and `write-folder-cache`** (main's handlers, the preload bridge, `tests/bridge-surface.test.js`'s pins). No caller since PR 2; the removal is a `preload.js` change, so it goes with a preload review (Tier 1). Route: 🟤 BACKLOG at closeout.
- **BACKLOG "Extract `extractAsyncMethod` helper to `tests/helpers/extract-method.js` on third use"** stays open (D12): PR 2 added no copy (the one module test that extracts renderer source uses `tests/feature-cache-harness.js`'s `extract`), and about ten core-side test files keep their own copies. Route: update the entry's count at closeout.
- **BACKLOG "Extend the size warning to `.claude/rules/*.md` …"** is due: `.claude/rules/` now holds three files, `similarity.md` the largest at 8.9 KB, and none is measured. Route: note on the entry at closeout.
- **BACKLOG "Move the parity glue out of the renderer" is resolved by P1b**: `_runHashParity` left `media-viewer.js` with the module (`modules/similarity/ui/similarity-module.js`), which was the entry's reason (81 renderer lines). Route: close it at closeout; moving it on into `hash-parity.js` is a module-internal choice, not filed.
- **A notice with a long path scrolls sideways**: "💾 Cache: <path> (N hashes loaded)" shows a horizontal scrollbar when the folder path is long and unbroken (seen in the Task 13 smoke). The text and the element are the baseline's, so it predates P1b. Route: 🟤 BACKLOG at closeout.
- **The Sort button's label in one hidden state** (the drop zone after a failed folder switch) may differ from before until the next load (Task 9 ruling). Resolved by review round 1's #4: the visit's end resets the label. Nothing to file.
- **A quit during a cache hit's post-commit render loses that run's `.sort_cache.json` update** (PR 2 review round 2, held back). The next press re-places only the added files, from saved hashes. A fix needs the sort cache's write issued at the visit's end with no read first. Route: 🟤 BACKLOG at closeout, low.

## 7. Testing

See Tasks 0–14 and § 4.
- **Unit**: 3,589 passed, 1 skipped at PR 1's push. 3,613 → 3,752 in PR 2's tasks, then 3,765 after review round 1 (85 files). `tests/modules/similarity/` runs the real module on the real module host.
- **E2E**: 294 passed, 8 skipped at PR 1. 297 passed, 8 skipped at PR 2's push and again on round 1's (`326b2b5`, 13.2 min).
- **Against the baseline `8fa0586`** (§ 4, Task 13):
  - The header is pixel-identical, and the orders are equal.
  - Every timing is within its bar, except the cache-hit apply, 109 → 143 ms, which the user accepted on 2026-12-05.
  - The manual smoke passed.
- **Checks proven able to fire**, each by a planted mutant in a copy (§ 4): the cache overwrite rule, the module's signal handlers, the restore re-check, and the seven core refusals.

## 8. Review

Both PRs were reviewed in a separate session. Each finding was checked first-hand before its fix, and each fix has a test that failed first.
- **PR 1** (#1, merged `bbb91f4`): three rounds at `/code-review xhigh`, with 12 findings, then 2, then none (§ 4, "PR 1: review and merge").
- **PR 2** (#2, merged `fa24bad`):
  - Round 1, `/code-review xhigh` at `e44020b`: 8 findings, all fixed in `326b2b5`.
  - Round 2, the reviewer's own check of the delta: no issues. Its three held-back notes are recorded (§ 4, § 6).

## 9. Closeout Artifacts

- **Merge**: `fa24bad` (2026-12-06), a merge commit, with the user's consent.
- **DONE.md**: the G1 entry.
- **WEEKLY.md**: G1 to `✅ fa24bad`, its box and Daily-Schedule lines checked.
- **ROADMAP, GOALS, MILESTONES**: P1b done. GOALS G-3 is 🟡 (similarity moved). G-7's combined count is 11,543, under its 11,945 target. The milestone's "the user's 24k smoke after P1b" box: the user ruled on 2026-12-06 that Task 13's 31,913-file run counts, so the v2 pilot milestone is complete. The merged branch was deleted on GitHub with the user's consent.
- **BACKLOG**, by design § 10 and § 6:
  - Closed: "Event-based cache invalidation" (`removeFileFromList` calls `moduleHost.fileRemoved`, and the module subscribes through `host.files.onFileRemoved`); "Move the parity glue out of the renderer".
  - Dated notes: "Measure the module store's cost at P1b's scale" (its first item was measured in Task 6 and Task 13; the other three were not, so it stays open), "Extract ShortcutManager module" (to P4b), "Migrate path-conditional CLAUDE.md content…" (the first module's rules), "Extend the size warning to `.claude/rules/*.md`…", "Extract `extractAsyncMethod` helper…", and 🔵 the graph-build entry (the module owns it).
  - New 🟤 [2026-12-06] entries: remove the two unused cache channels (a preload review); the long-path notice; the quit during a cache hit's post-commit render.
  - BACKLOG's 22 open entries that name a moved file use its bare name (for example `hash-pool.js`). Each name is unique in the tree, so they are left as is.
- **Archive**: this plan moves to `docs/archive/plans/`, indexed in `docs/README.md`; `core.md` and `similarity.md` point at its new home.
- **Worktree**: `../mv-baseline` (`8fa0586`) removed after a junction scan.
