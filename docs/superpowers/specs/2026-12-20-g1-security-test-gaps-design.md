# G1: security and data-loss test gaps

**Status**: Approved by the user, 2026-12-20 ("looks right"). A short design (a small change: tests and BACKLOG only, one PR). The method and scope are WEEKLY's, approved 2026-12-20; the two choices below are the user's picks of 2026-12-20 ("Agree with your pick", twice). The calls marked _my call_ are listed for the user at approval.
**Branch**: `g1-security-test-gaps`, to be cut from `main` at `c71c66e`.
**Scheduled**: [WEEKLY.md](../../planning/WEEKLY.md) G1 (Mon–Tue Dec 21–22, 7 SP, the week's 🏆).
**Origin**: the AI Pro hub's planted-bug rounds on `main` at `9a8d70f` (no `.js` file has changed since): row 61 (`C:\ai-pro-runs\2026-12-19-media_viewer-mutants\`), row 80 (`…-mutants-3\`), rows 76 and 87 (`…-mutants-2\`, `2026-12-20-media_viewer-mutants-4\`), and the reviews in rows 42, 43 and 49; BACKLOG § Process Rules, rule 3.

---

## 1. Intent

Gemini planted 99 bugs in this repo's code, one at a time, and the hub's runner ran the unit suite against each. 15 got through. Seven sit on checks that keep file access inside the folders the user picked, keep a bad IPC call from reaching its handler, and keep ratings and caches whole. Today's code makes each check, so **these are missing tests, not open holes**: a later slip in one of these checks would ship without any test noticing. Rule 3 schedules data-loss and security work first.

**Success**: each real gap has a test that fails with its planted bug and passes without it, shown by the runner's own output; each planted bug that behaves like the original is recorded with the reason; the other survivors and two reviews are filed; the open data-loss and security entries are tagged and counted for the Dec 27 re-plan.

## 2. Goals, non-goals, anti-goals

- **Goals**: the seven survivors in § 4 ruled and, where real, tested; the file-reads review (row 49) checked against the two 🟤 entries it was written for; the 8 other survivors and rows 42 and 43 filed as 🟤, unverified; the open BACKLOG entries in the data-loss and security class tagged, with a count and SP split into live bugs and missing tests.
- **Non-goals**: no change to product code. No fixes from the sweep. The hub's later rounds (5–7: the similarity sort, the feature extractor, `ml-training.js`, `tournament.js`) are not picked up here: they go to the Dec 27 re-plan. Nothing in `~/Projects/ai-pro-hub` or in the hub's clone (`C:\ai-pro-runs\mutants\media_viewer\clone`) is changed.
- **Anti-goals**: a test that passes with its bug planted (zero coverage, however green); a ruling taken from the hub's first read alone; a planted bug applied in this checkout; a test that exercises a stub rather than the code (M08 and M09 swap in a fake `realpath`, but must drive the real `canonicalize` and `refreshRootsFor`).

## 3. Approaches

- **D1 Where M18's E2E check runs: our own throwaway copy (the user's pick, option A).** The hub's clone has no Electron binary (`node_modules/electron` has no `dist/`), so WEEKLY's "the same throwaway copy" cannot run an E2E file as it stands. Rejected: B, installing Electron in the hub's clone (about 100 MB, and it changes a folder the hub's baselines assume); C, skipping the run (the unit test goes in either way, but whether the push gate catches M18 would rest on a reading).
- **D2 When each test is proven: as soon as it is written (the user's pick, option 1).** After each test, its file is copied into the copy and the runner runs that one planted bug. The runner runs the unchanged tests first, so one run shows both halves. Rejected: 2, writing all seven and proving them in one batch (fewer runs, but a test that misses its bug is found last, after others may have copied its mistake).
- **Dropped before the choice**: planting each bug by hand without the runner. It loses the runner's output, which WEEKLY names as the evidence, and its check that every planted file is restored.

## 4. The seven survivors

Each is ruled first: read the planted bug against today's code and its tests, and decide real gap or equivalent. The first reads below are mine, from 2026-12-20; none is a ruling yet.

| Bug | The check today | Test file | What the test does | First read |
| --- | --- | --- | --- | --- |
| M18 | `shape` awaits each field's kind (`ipc-guard.js:106`) | `tests/ipc-guard.test.js` | A `shape` with an async kind that resolves `false` returns `false`; a channel declared with it refuses the call and never runs its handler | Real gap in the unit suite. The only `shape` test uses sync kinds. The E2E `security-ipc.test.js:197` should catch it, since `move-file`'s handler (`main.js:563`) checks no grant itself; D1's run settles that. The unit test goes in either way: the unit suite is what runs at every commit |
| M19 | `check` runs every declared kind, not only the ones the call passed (`ipc-guard.js:125`) | `tests/ipc-guard.test.js` | A channel declaring two required kinds, called with one argument, is refused and its handler never runs | Real gap |
| M08 | `canonicalize` fails closed on a `realpath` error other than a missing entry (`path-grants.js:90`) | `tests/path-grants.test.js` | Through the store's injected `fs`, `realpath` throws `EACCES`, then `ELOOP`, for an entry inside a granted folder: the path is refused, not passed as the parent plus the name | Real gap |
| M09 | `refreshRootsFor` adopts a root's new spelling only when it differs by ASCII case (`path-grants.js:174`) | `tests/path-grants.test.js` | Through the injected `fs`, a granted root's `realpath` turns into a different folder (a junction swapped in under the name): the root does not move, and a path in the other folder stays refused | Real gap; the existing test (`:365`) covers only the case-only change |
| M05 | `writeFileAtomic` drops a target's chain entry only while it is still the tail (`atomic-write.js:152`) | `tests/atomic-write.test.js` | Three overlapping writes to one target through a gated `fs`: the third does not start before the second finishes, and the last call's data lands | Real gap; the existing test (`:119`) overlaps only two |
| M13 | `_writeBatch` throws when `writeChunk` reports failure (`feature-cache-store.js:563`) | `tests/feature-cache-store.test.js` | If real: a `writeChunk` that returns `{ success: false }` stops the save before `writeClose`, and the visit reports the save failed | **Possibly equivalent.** Main's write-close already refuses a write whose stream failed (`endWriteStream`, `feature-cache-ledger.js:220`, rejects on an errored stream) and deletes the temp file, so the hub's "torn cache" story does not hold for a disk error. The ruling checks the paths where a chunk fails while the stream is healthy (main's "no open writer"; a chunk whose names were added before `JSON.stringify` threw) before deciding |
| M07 | `putClip` counts as a change to the visit (`feature-cache-store.js:207`) | `tests/feature-cache-store.test.js` | A visit that has read its cache gets a CLIP vector for an already-cached file through `putClip`, then saves: the save runs and the written entry carries the vector | Real gap |

**If a survivor is a bug in today's code**, not only a missing test: stop and ask before fixing it. The scope changes, and a fix to `ipc-guard.js`, `path-grants.js` or `atomic-write.js` takes an `xhigh` review.

## 5. The throwaway copy and the runner (_my calls_)

- **The copy**: the tracked files at the branch's head (`git archive`), plus `node_modules` copied, never linked (`robocopy /E /XJ`: a junction followed on removal once deleted 1.3 GB of a real checkout). About 1.3 GB, in the session's scratchpad. Removed at the end, after a scan for junctions.
- **The planted bugs**: a seven-entry `MUTANTS.md` in the scratchpad, each block copied as written from the hub's round 1 and round 3 files. The hub's files are only read: `--export` points at the hub's export folders. `--allow` names only the target file.
- **The runs**: one per survivor, `--test` naming its unit test file. M18 adds a run with `--test 'npx playwright test tests/e2e/security-ipc.test.js'` (one file runs on one worker).
- **The evidence**: the copy is throwaway, so each run's counts, the unchanged-code pass and each bug's line from `results.md` go into the plan's progress log when the run finishes.

## 6. The filing and the sweep

As WEEKLY gives them:

- **The file-reads review (row 49)**: read `findings-gemini.md`. Check each finding that touches 🟤 "The atomic writer's in-place fallback checks the target for a link, then opens it" and 🟤 "`readBulkRatedFile` and its recovery read have no size cap" against today's code, and add a dated note to each entry saying what holds.
- **The filing**: round 2's M02, M05 and M21, round 3's M09 and M19, round 4's M01, M08 and M17, and rows 42 and 43, each as a 🟤 entry marked unverified and citing its hub file. These are ordinary debt that waits (rule 2).
- **The sweep**: search every open entry, in all three sections, by subject as well as by word (grants, links, IPC, preload, ratings, caches, writes, moves, undo). Tag each entry truly in the class, after its title, `[exempt: data-loss]` or `[exempt: security]`. Report the count and SP, split into live bugs and missing tests. No fixes.
- **AI Pro copies**: if the `ai-pro` skill's step for hub-written results is live when G1 closes, write the `docs/ai-pro/` copies for rows 42, 43, 49, 61, 76, 80 and 87. If not, the filed entries cite the hub's files.

## 7. Constraints

- Tests and `BACKLOG.md` only, so neither line ceiling moves. The pre-push gate will likely print `SKIP`: unit tests and docs are on its list of paths the app never loads.
- Review: thorough (`high`), with the level asked with the diff's size; `xhigh` only if § 4's stop turns into a fix.

## 8. Left to the builder

Test names and fixture shapes; whether M09 also gets a real-junction test next to the injected one; the runner's `--timeout`; the order of M13's ruling checks.
