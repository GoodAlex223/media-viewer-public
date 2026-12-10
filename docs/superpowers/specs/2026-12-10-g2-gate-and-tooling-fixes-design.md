# G2: root-level renderer files under the line ceiling, and three tooling fixes

**Status**: Approved by the user, 2026-12-10 ("looks right"), the combined ceiling's 17,175 included. A short design (a small change, one PR): the ratchet's approach is the user's pick of 2026-12-10 ("Agree with recommendation"); the calls marked _my call_ were listed for the user at approval.
**Branch**: `g2-gate-tooling-fixes`, to be cut from `main` at `2922c0e`.
**Scheduled**: [WEEKLY.md](../../planning/WEEKLY.md) G2 (Tue Dec 15, 3 SP), started early on Thu Dec 10.
**Origin**: BACKLOG 🟤 [2026-12-07] "Root-level manager files escape both line ceilings"; 🟤 [2026-12-03] "Teach `check-secrets.js` the Hugging Face and Anthropic token shapes"; 🟤 [2026-11-14] "`tests/format-edited-file.test.js` writes probe files into the repo root while it runs"; 🟤 [2026-11-22] "`npm run format:check` fails on the git-ignored `CLAUDE-SECURITY-*` folders" and its duplicate, 🟤 "`npm run format:check` fails locally on git-ignored `CLAUDE-SECURITY-*/` scan output" (both close).

---

## 1. Intent

**The ceiling.** GOALS G-7 and the v2 spec's anti-goal "the renderer growing during v2" are enforced by the pre-push ratchet's two ceilings: `media-viewer.js` alone (9,911), and `media-viewer.js` plus every `.js` under `core/` (11,543). Code moved from `media-viewer.js` into a root-level file lowers both counts without shrinking anything. That happened with ZoomManager (a new file, `zoom.js`), and three times since through a file that already existed: the ceiling file records lowerings of 13, 1 and 1 lines for code that moved into `compare-queue.js` (the November compare-move fix and its PR #102 follow-ups). Success: moving renderer code anywhere it can still run leaves the combined count unchanged, so the combined count only falls when code really shrinks, moves into a module, or is deleted.

**Why the root folder is the only gap.** `app-protocol.js` serves page code from three places only: top-level `.html`/`.css`/`.js` files, `core/`, and a module's `ui/` and `workers/` (plus the vendored trees). The CSP's `script-src 'self'` rules out inline script in `index.html`. `modules/` is uncounted on purpose: it is where v2 wants code to go.

**The three tooling fixes** are independent and small, batched because they touch the same gates: the secret scan misses two token families this project handles; a test writes probe files into the checkout while it runs; and `npm run format:check` fails on git-ignored scan folders.

## 2. Decisions (the user's, 2026-12-10)

- **D1 Count by default.** The combined ceiling counts every root-level `.js` file except those on a committed, named list of files that are not renderer code (main process, the preload bridge, main-only shared files, test configs). A new root-level file is counted automatically; only a visible edit to that list excludes one. Adding a name takes its lines out of the count, the same as raising the ceiling, so it is asked first like any raise (a side agent's note, relayed by the user on 2026-12-10); the list's 15 names (§ 3) are approved with this design. *(Amended in review: 13 names; see the note under D2.)*
- **D2 The combined ceiling is re-set to the wider count**, asked with the exact number before it is written (any ceiling change is the user's call, since 2026-11-14). Measured today on `2922c0e`: 11,543 + 5,632 (17 files) = **17,175**. The renderer-alone ceiling (9,911) does not change.
- *Amended 2026-12-10 (PR #8 review, finding 5; the owner's ruling):* `media-formats.js` and `feature-cache-transport.js` are counted, not listed. The rule applied: a root file ESLint lints as a shared browser/worker library (block 3b) is counted, even while only main loads it. `media-formats.js` guards its export so a page or a worker can load it; `feature-cache-transport.js` has no such guard and would need one first (round 2 corrected round 1's "both are built to load in the page"). So the list holds 13 names, and the combined ceiling is **17,232** (5,689 lines in 19 root files).
- **D3 G-7 keeps its 11,945 target as the end-of-v2 goal**, and reads "over" until later phases move their files out: about 4,700 of the 5,632 lines *(5,689 since the amendment under D2; the 57 added lines are shared libraries, which stay)* are code that v2 moves into modules (tournament, AI sort, features) or deletes (face detection, spec § 5.3), and the spec already planned for `zoom.js` to be counted once it moves into `core/` (§ 11.1, P7).

## 3. The ratchet change

- **What is counted.** `media-viewer.js` (once), every `.js` under `core/` (today's rule), and every tracked file at the repo root whose name ends in `.js` (case folded, as for `core/`: folding can only over-count) and is not on the list. `.mjs`/`.cjs` at the root are not counted: the app scheme does not serve them.
- **The list.** A committed text file, `scripts/renderer-line-ceiling-excluded.txt` (_my call_ on the name), one file name per line, `#` comments, an exact-name match. Today's 15: `main.js`, `app-menu.js`, `logger.js`, `path-grants.js`, `ipc-guard.js`, `clip-image.js`, `app-protocol.js`, `storage-migration.js`, `feature-cache-ledger.js`, `atomic-write.js` (ESLint's main-process block), `preload.js` (the bridge; its growth is governed by its own review rule), `media-formats.js` and `feature-cache-transport.js` (shared files only main loads), `playwright.config.js`, `vitest.config.js`. *(Amended in review: `media-formats.js` and `feature-cache-transport.js` are counted, so 13 names; see the note under D2.)*
- **Every input from the merge.** The list is read from the same merged tree as the files and the ceiling, and main's own state (the over-ceiling-main pass) uses main's own list. Otherwise a branch cut before main excluded a new main-process file would be refused for main's change.
- **Fails closed, as today.** A list that is missing from the merge (once main has one), does not parse, or names a file that is not a root-level `.js` in the merge refuses the push (_my call_: a stale name could later exempt a new renderer file of the same name). A counted root file that is not a regular file refuses. A conflict in any counted root file or in the list refuses.
- **Unchanged.** The two ceilings, their order, the four outcomes (`over`, `lower`, `remind`, `pass`), the over-ceiling-main pass *(amended in review, PR #8 findings 1 and 3: on the combined ceiling the pass needs main's own list, and it must parse, so a main with none, or with one that does not parse, gives no pass; the renderer-alone ceiling keeps it whatever main's list is)*, `SKIP=ratchet`, and the renderer-alone ceiling's meaning. The combined ceiling keeps its file name (`scripts/renderer-core-line-ceiling.txt`); its comment and the messages name what it now counts (_my call_: renaming the file would trip the bootstrap rule for a missing ceiling).

## 4. The three tooling fixes

- **Secret shapes.** `scripts/check-secrets.js` gains a Hugging Face token (`hf_` and a long body) and the Anthropic `sk-ant-` family. _My call_: match the whole `sk-ant-` family (API keys, admin keys, and Claude Code's OAuth tokens if Anthropic's pages confirm the prefix), not one key type, since a pre-commit guard should prefer a false alarm (bypassable with `SKIP=secrets`) to a miss. The exact shapes come from the vendors' own pages at build time, not from memory. Tests build each token at runtime, as the existing ones do, with a near-miss that must not match.
- **The formatter test's probes.** The "run as Claude Code runs it" block runs a copy of the hook from a temp root, as the next block already does. The hook treats its own grandparent folder as the project, so the temp root holds `.claude/hooks/format-edited-file.js`, the repo's `.prettierrc.json`, `.prettierignore` and `.gitignore`, a `docs/planning` folder for the subdirectory cwd, and a **copy** of `node_modules/prettier` (8.3 MB, no dependencies). Never a link: `git worktree remove --force` once followed a Windows junction into the real checkout. Made once per block, removed after it. Nothing is written into the checkout.
- **`.prettierignore`** gains `CLAUDE-SECURITY-*/`.

## 5. Goals, non-goals, anti-goals

- **Goals**: § 1's success test, shown by planted cases that fail before the change; the three fixes.
- **Non-goals**: counting `modules/` (by design); counting the vendored trees; a ceiling for main-process code; refusing new root-level files outright (option 2, § 6); the import-graph count (§ 6).
- **Anti-goals**: a ratchet that refuses a branch for main's change; any path by which the list or the count fails open; a test that writes into the checkout.

## 6. Approaches considered

1. **Count a named list of renderer files.** Moves into existing files would count, but a new file nobody adds to the list escapes. A rule kept by remembering to update a list. Dropped.
2. **Refuse new root-level files** (new renderer code only in `core/` or `modules/`). The counts stay as they are, but moving code into an existing root file stays open, the route already used three times. Dropped.
3. **Count every root-level `.js` by default, minus a named list of non-renderer files.** Closes both routes; costs a one-time re-set of the combined ceiling and G-7's status. **Chosen** (D1).
4. _Not offered_: count what `index.html` and the renderer's imports, `new Worker()` and `importScripts()` reach. Exact, but parsing JS in the hook fails open on any computed path.

## 7. Verification

- Unit tests for the pure parts (the list's parse, which root paths count, the list's names checked against the merge's files).
- CLI tests in temp repositories, each refusal shown firing: a new root file pushes the count over; moving lines from `media-viewer.js` into a new root file leaves the combined count unchanged (no "lower" reminder); a list edit excludes a file only from the merge; a missing, unparsable or stale list refuses; a conflict in a counted root file or the list refuses; a link at the root refuses; `Zoom.JS` is counted; `media-viewer.js` is counted once; a branch cut before main excluded a file still passes.
- Shown failing first, on today's script: a push that adds lines to an existing root renderer file (`compare-queue.js`) over the combined ceiling passes, and a move of lines from `media-viewer.js` into a new root file passes with a "lower the ceiling" reminder. After the change the first refuses and the second reads "at the ceiling".
- The other three: each new token shape caught and its near-miss not; the formatter block leaves `git status` of the checkout unchanged; `npm run format:check` passes with the scan folders present.

## 8. Docs touched

`CLAUDE.md` (the pre-push sentence), `docs/planning/GOALS.md` (G-7's current count and status, D3), both ceiling files' comments, BACKLOG (five entries closed at the closeout). The v2 spec's § 11.1 size target is frozen and gets a dated note pointing at D3.
