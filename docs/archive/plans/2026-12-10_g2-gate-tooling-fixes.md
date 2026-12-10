# G2 Gate and Tooling Fixes - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Task Reference**: [WEEKLY.md § G2](../../planning/WEEKLY.md#g2-gate-and-tooling-fixes-batch---push-gate-and-tooling--3-sp) · BACKLOG 🟤 [2026-12-07] "Root-level manager files escape both line ceilings", 🟤 [2026-12-03] "Teach `check-secrets.js` the Hugging Face and Anthropic token shapes", 🟤 [2026-11-14] "`tests/format-edited-file.test.js` writes probe files into the repo root while it runs", 🟤 [2026-11-22] "`npm run format:check` fails on the git-ignored `CLAUDE-SECURITY-*` folders" and its duplicate "`npm run format:check` fails locally on git-ignored `CLAUDE-SECURITY-*/` scan output"
**Created**: 2026-12-10
**Status**: Merged 2026-12-10 via public PR #8 (merge `b80d758`, with `--merge`, pinned to head `3395253`), on the user's word, after four review rounds in a separate session (9 → 3 → 0 → 0). Executed 2026-12-10 (Native, Tasks 1–7, 8 commits `24c65fd`..`8c95242`).
**Last Updated**: 2026-12-10

**Goal:** The combined line ceiling counts every root-level `.js` file not named on a committed list of non-renderer files, re-set to 17,175; the secret scan catches Hugging Face and Anthropic tokens; the formatter test writes nothing into the checkout; `format:check` skips the scan folders.

**Architecture:** `scripts/check-line-ratchet.js` gains three pure functions (`parseExcluded`, `isCountedRootPath`, `selectRootFiles`) and reads `scripts/renderer-line-ceiling-excluded.txt` from each tree it measures, so the merged tree's list counts the merge and main's list counts main. The combined ceiling's count becomes renderer + `core/` + counted root files, from one `git ls-tree` per tree. The other three fixes are local to their files.

**Tech Stack:** Node (CJS scripts), git 2.38+ (`merge-tree --write-tree`, `fast-import` in tests), Vitest 4, Prettier 3.

**Spec:** [G2 gate and tooling fixes design](../../superpowers/specs/2026-12-10-g2-gate-and-tooling-fixes-design.md), approved by the user 2026-12-10 ("looks right"). Read it with this plan; its decisions (§ 2) and calls are not repeated here.

## Global Constraints

- **The combined ceiling becomes 17,175** (9,911 + 1,632 + 5,632, measured on `2922c0e`). If Task 3's re-measure gives any other number, stop and ask the user with it. The renderer ceiling stays **9,911**. *(Review round 1: 17,232, by the owner's ruling on finding 5; § 4.)*
- **The list file** is `scripts/renderer-line-ceiling-excluded.txt`, holding exactly these 15 names: `main.js`, `app-menu.js`, `logger.js`, `path-grants.js`, `ipc-guard.js`, `clip-image.js`, `app-protocol.js`, `storage-migration.js`, `feature-cache-ledger.js`, `atomic-write.js`, `preload.js`, `media-formats.js`, `feature-cache-transport.js`, `playwright.config.js`, `vitest.config.js`. *(Review round 1: 13 names. `media-formats.js` and `feature-cache-transport.js` are counted; § 4.)*
- **Exact messages** (tests pin them): the combined ceiling's label `media-viewer.js + core/ + root .js`; its shrink advice `shrink media-viewer.js, core/ or a root .js file`; `scripts/renderer-line-ceiling-excluded.txt is missing from the merge`; `scripts/renderer-line-ceiling-excluded.txt does not parse`; `scripts/renderer-line-ceiling-excluded.txt names <name>, which is not a root-level .js file in the merge`; the fallback note `<remoteRef>: origin/main has no scripts/renderer-line-ceiling-excluded.txt yet — counting every root-level .js file`; the join note `<remoteRef>: <name> joins scripts/renderer-line-ceiling-excluded.txt — a ceiling raise; the owner approves it first`. Not-a-regular-file and conflict messages are today's.
- **A name added to the list is a ceiling raise**: the owner is asked first, with the file and its line count, as for any raise (the side agent's note of 2026-12-10, relayed by the user). The 15 names above are approved with the spec; any other name is asked.
- **Fails closed.** Every new input refuses on doubt; the only pass without a list is when neither the merge nor main has one, and it then counts every root `.js` (the safe direction).
- **Every input from the tree being measured** (memory: a merge-aware check takes every input from the merge).
- **Secret patterns:** `{ name: 'Hugging Face token', regex: /\bhf_(?:oauth_)?[A-Za-z0-9]{30,}/ }` and `{ name: 'Anthropic key', regex: /\bsk-ant-[A-Za-z0-9_-]{32,}/ }`. Sources (read 2026-12-10): Hugging Face's security-tokens page confirms the `hf_` and `hf_oauth_` prefixes only; Anthropic's pages confirm `sk-ant-` and `sk-ant-admin…` only, and no Anthropic page states the format of `claude setup-token`'s token; gitleaks' rules give `hf_` + 34 letters and `sk-ant-api03-` + 93 + `AA`. Prefix families with a length floor cover all of these without a guessed type tag. *(Review round 1, finding 2: no `\b` before either prefix, `08d05f5`; § 4.)*
- **Copy, never link**, `node_modules/prettier` into a temp root (a junction once let `git worktree remove --force` delete the real checkout).
- `CLAUDE.md` is audited by G3 this week: edit only the two named sentences. The repo is public: no user file or folder names in committed text.
- Code style: CJS in `scripts/`, ESM in `tests/`; Prettier tabWidth 4, singleQuote, printWidth 120, LF; unused names start with `_`.
- Commit at each task's commit step. Push only when the user says so.

## Review Focus

1. **A conflict in a listed main-process file** (`main.js`, which branches touch often) must not refuse, as it does not today; a conflict in a counted root file must. Pinned by Task 2's rows 14 and 15.
2. **A rename of a root file into `core/`** (`zoom.js` → `core/zoom.js`, as v2 § 11.1 plans) leaves the combined count unchanged. Pinned by Task 2's row 4.
3. **A main over its combined ceiling** still lets a branch that adds no lines through, counting main with main's own list. Pinned by Task 2's row 10.
4. **A list saved with CRLF endings or a BOM**, or naming a file in another case (`Main.js` for `main.js`): CRLF and BOM parse; the case mismatch is a stale name and refuses. Pinned by Task 1's rows.
5. **A secret-looking identifier in code** (`hf_` followed by a snake_case name, or the prose `sk-ant-…`) is not flagged. Pinned by Task 4's near-miss rows.

---

## 1. Task Overview

**Goal**: as above.
**Context**: the spec's § 1. GOALS G-7 and the v2 anti-goal "the renderer growing during v2" rely on the ratchet; root-level files are the one place renderer code can move to without being counted (the app scheme serves page code only from the root, `core/` and `modules/`).
**Success Criteria**:
- [x] The two RED rows of Task 2 fail on today's script and pass after.
- [x] A real run of the script on this branch reads `media-viewer.js + core/ + root .js 17175 lines, ceiling 17175 — at the ceiling`.
- [x] Each new token shape is caught and its near-miss is not.
- [x] The formatter tests' probes sit outside the checkout (a RED row).
- [x] `npm run format:check` passes with the `CLAUDE-SECURITY-*` folders present.
- [x] Unit suite, lint and format checks green.

## 2. Analysis

### Calls made in this plan (Claude's, for the user to check)

1. The list is read once per pushed ref, before the combined ceiling is checked, even when main has no combined ceiling yet; an unparsable list then refuses on its own.
2. A conflict in the list refuses before the list is read; a conflict in a root path is judged against the merged list, so only counted root files refuse.
3. `parseExcluded` refuses (returns `null`) a name with `/`, `\` or whitespace, one not ending in `.js` (case folded), `media-viewer.js` (it is counted on its own), and a duplicate.
4. The fallback note prints for each ref that falls back; the noise only ever reaches test fixtures, since every branch carrying this script carries the list.
5. The formatter test keeps loading the `ignore` package through `NODE_PATH`, as the next describe block already does, instead of copying it too.
6. The join note (the user's addition of 2026-12-10) prints for each name the merged list holds and main's list does not, and never refuses: an approved addition must get through. With no list on main, it prints nothing (the first list is approved with the design).

### Edge cases

| Edge case | Handling |
|---|---|
| A root `.js` that is a symlink or a submodule, unlisted | `selectRootFiles` throws "… is not a regular file in the merge" |
| A listed name that is a symlink | Not counted; present in the listing, so not stale |
| `Media-Viewer.JS` beside `media-viewer.js` | Counted as a root file (a different git path; over-counting is the safe side) |
| `.mjs`, `.cjs`, `.html` at the root; `.js` under `scripts/`, `tests/`, `main/` | Not counted |
| The list names a file that was deleted | Refuses with the stale-name message |

### Risks

| Risk | Impact | Mitigation |
|---|---|---|
| The label change breaks cli-d's pinned strings | Low | Task 2 updates them in the same commit |
| The fallback hides a real missing list | Med | It applies only when main also lacks one; row 11 pins the refusal once main has it |
| The 8.3 MB Prettier copy slows the unit suite | Low | Once per describe block, in `beforeAll` |

## 3. Implementation Plan

### Files Affected

| File | Action | Purpose |
|---|---|---|
| `scripts/check-line-ratchet.js` | Modify | the three pure functions, the list read, the wider count, the label |
| `tests/check-line-ratchet.test.js` | Modify | unit rows for the three functions |
| `tests/ratchet-repo-harness.js` | Modify | `X` (the list's path) and `excluded(...names)` |
| `tests/check-line-ratchet-cli-e.test.js` | Create | counting rows 1–10 |
| `tests/check-line-ratchet-cli-f.test.js` | Create | refusal rows 11–17 |
| `tests/check-line-ratchet-cli-d.test.js` | Modify | the new label and shrink advice |
| `scripts/renderer-line-ceiling-excluded.txt` | Create | the 15 names |
| `scripts/renderer-core-line-ceiling.txt` | Modify | 11,543 → 17,175 and its comment |
| `scripts/renderer-line-ceiling.txt` | Modify | the companion sentence in its comment |
| `scripts/check-secrets.js`, `tests/check-secrets.test.js` | Modify | two patterns and their rows |
| `tests/format-edited-file.test.js` | Modify | the CLI block in a temp root |
| `.prettierignore` | Modify | `CLAUDE-SECURITY-*/` |
| `CLAUDE.md` | Modify | the pre-push sentence (line 33) and the `scripts/` line (line 77) |
| `PROJECT.md` | Modify | the pre-push line (line 68) |
| `.claude/rules/core.md` | Modify | the **Line ceiling** bullet (line 24) |
| `docs/planning/GOALS.md` | Modify | G-7's current count and status (spec D3) |
| `docs/superpowers/specs/2026-10-22-v2-modules-design.md` | Modify | a dated note under § 11.1's size target |

**Live-surface preflight:** every live surface that states what the combined ceiling counts — `CLAUDE.md:33`, `CLAUDE.md:77`, `PROJECT.md:68`, `.claude/rules/core.md:24`, `GOALS.md` G-7, both ceiling files' comments, `ROADMAP.md:35` (names the ratchet only, no count: unchanged) — is in the table. Found by `grep -n "check-line-ratchet\|renderer-core-line-ceiling\|renderer-line-ceiling"` over the live docs.

### Model and Effort

| | Choice | Why |
|---|---|---|
| SP | 3 → ~3.75 | the conflict order and main's own list add a little to the ratchet task; the join note (the user's addition) ~0.25 |
| Execution | Opus 5.5 · `medium` in this session; `high` for Task 2 | WEEKLY's first guess was Sonnet · `medium`; switching costs a new session's context for a ~3.5 SP batch; Task 2's refusal rows are where verification matters |
| Switch | none | the cache is warm and the plan is small |
| Final review | `/code-review` at `xhigh` in a separate session, asked first with the diff's size | the pre-push and pre-commit gates (WEEKLY G2) |

### Task 1: The ratchet's pure functions

**Files:** Modify `scripts/check-line-ratchet.js` (beside `isCountedCorePath`, and the exports); Test `tests/check-line-ratchet.test.js`.

**Interfaces:**
- Produces: `EXCLUDED_FILE = 'scripts/renderer-line-ceiling-excluded.txt'`; `parseExcluded(text: string): string[] | null`; `isCountedRootPath(path: string): boolean`; `selectRootFiles(lsTreeZ: string, excluded: string[]): Array<{path: string, oid: string}>` (listing order; same record format as `selectCoreFiles`).

- [x] **Step 1: Write the failing unit rows** (reuse the file's `entry(mode, type, oid, p)` listing helper):
  - `parseExcluded`: `'﻿# c\r\n\r\nmain.js\r\n  preload.js  \n'` → `['main.js', 'preload.js']`; `'# only\n'` → `[]`; `'Main.JS\n'` → `['Main.JS']`; `null` for each of `'core/a.js\n'`, `'a\\b.js\n'`, `'two words.js\n'`, `'main.ts\n'`, `'media-viewer.js\n'`, `'main.js\nmain.js\n'`.
  - `isCountedRootPath`: true for `zoom.js`, `Zoom.JS`, `Media-Viewer.JS`; false for `media-viewer.js`, `core/a.js`, `scripts/x.js`, `eslint.config.mjs`, `x.cjs`, `index.html`.
  - `selectRootFiles`: a listing of `zoom.js`, `main.js`, `core/a.js`, `scripts/x.js`, `a.mjs` with `['main.js']` → `[{ path: 'zoom.js', oid }]`; `[]` listing and `[]` → `[]`; throws `scripts/renderer-line-ceiling-excluded.txt names gone.js, which is not a root-level .js file in the merge` for `['gone.js']`; throws the same for `['Main.js']` when the listing holds `main.js`; throws `link.js is not a regular file in the merge` for an unlisted `120000 blob` `link.js`, and `sub.js is not a regular file in the merge` for an unlisted `160000 commit` `sub.js`; a listed `120000` `main.js` is skipped without a throw.
- [x] **Step 2: Run** `npx vitest run tests/check-line-ratchet.test.js` — expect the new rows to FAIL (`lib().parseExcluded is not a function`).
- [x] **Step 3: Implement the three functions and export them with `EXCLUDED_FILE`.** `parseExcluded` follows `parseCeiling`'s BOM, trim and `#` rules (call 3 says what it refuses). `isCountedRootPath`: no `/`, lower-cased ends in `.js`, and not exactly `RENDERER`. `selectRootFiles`: one pass over the records; a listed name is checked present at the root (any type), an unlisted counted path must be a `blob` of mode `100644`/`100755`; after the pass, the first listed name not seen throws.
- [x] **Step 4: Run** the same command — PASS.
- [x] **Step 5: Commit** `feat(ratchet): pure functions for root-level renderer files`.

### Task 2: The CLI counts root-level files

**Files:** Modify `scripts/check-line-ratchet.js` (the CLI section and its header comment), `tests/ratchet-repo-harness.js`, `tests/check-line-ratchet-cli-d.test.js`; Create `tests/check-line-ratchet-cli-e.test.js`, `tests/check-line-ratchet-cli-f.test.js`.

**Interfaces:**
- Consumes: Task 1's four exports.
- Produces (harness): `X = 'scripts/renderer-line-ceiling-excluded.txt'`; `excluded(...names) => '# not renderer code\n' + names.join('\n') + '\n'`.

- [x] **Step 1: Write the CLI rows.** Both new files define base **B3** = `{ [R]: body(100), [CORE]: body(20), 'compare-queue.js': body(30), 'main.js': body(40), [C]: ceiling(100), [K]: ceiling(150), [X]: excluded('main.js') }`, published as main unless the row says otherwise. Label below = `media-viewer.js + core/ + root .js`.
  - **cli-e** (counting):
    1. *(RED)* tip `{ 'compare-queue.js': body(31) }` → refused: `<label> 151 lines, ceiling 150 — over by 1`, `shrink media-viewer.js, core/ or a root .js file`.
    2. *(RED)* tip `{ [R]: body(90, { from: 11 }), 'helpers.js': body(10) }` → passed: `media-viewer.js 90 lines, ceiling 100 — lower the ceiling to 90 before this reaches main`, `<label> 150 lines, ceiling 150 — at the ceiling`.
    3. tip `{ 'main.js': body(140) }` → passed, `<label> 150 lines, ceiling 150 — at the ceiling`.
    4. tip `{ 'compare-queue.js': null, 'core/compare-queue.js': body(30) }` → passed at the ceiling, 150.
    5. tip `{ 'Zoom.JS': body(1) }` → refused, `<label> 151 lines`.
    6. tip `{ 'eslint.config.mjs': body(5), 'x.cjs': body(5), 'scripts/tool.js': body(5), 'index.html': body(5) }` → passed at the ceiling, 150.
    7. main = B3 + `{ 'tool.js': body(50), [X]: excluded('main.js', 'tool.js') }`; tip = B3 + `{ 'docs/a.md': 'a\n' }` → passed at the ceiling, 150 (main's list reaches the merge).
    8. tip `{ [X]: excluded('main.js', 'compare-queue.js') }` → passed, `<label> 120 lines, ceiling 150 — lower the ceiling to 120 before this reaches main`.
    9. no list anywhere: base `{ [R]: body(100), 'x.js': body(5), [C]: ceiling(100), [K]: ceiling(105) }`, tip docs → passed: `origin/main has no scripts/renderer-line-ceiling-excluded.txt yet — counting every root-level .js file`, `<label> 105 lines, ceiling 105`.
    10. main = B3 + `{ 'compare-queue.js': body(33) }`; tip = main + docs → passed: `origin/main is itself over its ceiling (153 lines, ceiling 150)`, `this push adds no lines`.
    18. tip `{ 'tool.js': body(5), [X]: excluded('main.js', 'tool.js') }` → passed at the ceiling, 150, and `refs/heads/feature: tool.js joins scripts/renderer-line-ceiling-excluded.txt — a ceiling raise; the owner approves it first`. Row 8 also expects the join note for `compare-queue.js`; rows 7 (main added the name) and 9 (no list on main) expect `not.toContain('joins')`.
  - **cli-f** (refusals):
    11. tip `{ [X]: null }` → refused, `cannot measure`, `scripts/renderer-line-ceiling-excluded.txt is missing from the merge`.
    12. tip `{ [X]: 'core/a.js\n' }` → refused, `scripts/renderer-line-ceiling-excluded.txt does not parse`.
    13. tip `{ [X]: excluded('main.js', 'gone.js') }` → refused, `names gone.js, which is not a root-level .js file in the merge`.
    14. B3 unpublished; main changes `compare-queue.js` line 10, tip changes it differently → refused, `compare-queue.js conflicts with origin/main — merge origin/main first`.
    15. the same with `main.js` → passed at the ceiling, 150; `not.toContain('main.js conflicts')`.
    16. B3 unpublished; main sets `[X]` to `'# main\nmain.js\n'`, tip to `'# tip\nmain.js\n'` → refused, `scripts/renderer-line-ceiling-excluded.txt conflicts with origin/main`.
    17. `repo.commitSymlink(B3, 'link.js', 'elsewhere.js', 'tip')` → refused, `cannot measure`, `link.js is not a regular file in the merge`.
  - **cli-d**: replace `'media-viewer.js + core/ '` with `'media-viewer.js + core/ + root .js '` and `'shrink media-viewer.js or core/'` with `'shrink media-viewer.js, core/ or a root .js file'` in its expectations.
- [x] **Step 2: Run** `npx vitest run tests/check-line-ratchet-cli-e.test.js tests/check-line-ratchet-cli-f.test.js tests/check-line-ratchet-cli-d.test.js` on today's CLI. Record in § 4 which rows fail and why: rows 1 and 2 must fail on the count, not only on the label (row 1 exits 0 today; row 2 reads 120, not 150).
- [x] **Step 3: Wire the CLI.** Per ref: refuse conflicts in `RENDERER`, both ceilings, `EXCLUDED_FILE` and counted core paths (today's message); read the list from the merged tree (missing → fallback only when main's tree has none, with the note; else throw the missing message; unparsable → throw); refuse conflicts in paths where `isCountedRootPath` holds and the list does not name them; print the join note for each merged name absent from main's list (none when main has no list; call 6); then check the ceilings. The combined ceiling's `count` takes the tree's list and adds `selectRootFiles`' blobs to the core lines, from the same `ls-tree` listing. `mainState` counts main with main's own list (an empty list when main has none). Update the header comment and the `CEILINGS` label and shrink text.
- [x] **Step 4: Run** the three CLI files and `npx vitest run tests/check-line-ratchet` — PASS, with cli-a, cli-b, cli-c unchanged.
- [x] **Step 5: Commit** `feat(ratchet): the combined ceiling counts root-level renderer files`.

### Task 3: The list, the ceiling and the docs

**Files:** Create `scripts/renderer-line-ceiling-excluded.txt`; Modify `scripts/renderer-core-line-ceiling.txt`, `scripts/renderer-line-ceiling.txt`, `CLAUDE.md`, `PROJECT.md`, `.claude/rules/core.md`, `docs/planning/GOALS.md`, the v2 spec.

- [x] **Step 1: Write the list**: a `#` header saying what it is (root-level `.js` files that are not renderer code, so the combined ceiling does not count them; adding a name takes that file's lines out of the combined count, the same as raising the ceiling, so the owner is asked first, with the file and its line count; spec link), then the 15 names of Global Constraints, grouped by comment (main process, the bridge, main-only shared, test configs).
- [x] **Step 2: Re-measure on the branch**: run `parseExcluded` on the list, `selectCoreFiles` and `selectRootFiles` on `git ls-tree -r -z --full-tree HEAD`, `countLines` on each blob and on `HEAD:media-viewer.js`. Expect `9911 1632 5632 17175`. Any other total: stop and ask the user with the number.
- [x] **Step 3: Set the combined ceiling** to 17175, with a comment: re-set 11,543 → 17,175 by G2 (2026-12-10) when the count widened to the root-level renderer files, by the user's approval of the number; the spec link. In `renderer-line-ceiling.txt`, the companion sentence names the wider count.
- [x] **Step 4: Run the script on this branch**: `printf 'refs/heads/g2-gate-tooling-fixes %s refs/heads/g2-gate-tooling-fixes %040d\n' "$(git rev-parse HEAD)" 0 | node scripts/check-line-ratchet.js` after committing Steps 1 and 3 (it measures the commit). Expect exit 0, `media-viewer.js 9911 lines, ceiling 9911 — at the ceiling` and `media-viewer.js + core/ + root .js 17175 lines, ceiling 17175 — at the ceiling`.
- [x] **Step 5: Docs.**
  - `CLAUDE.md:33`: "or `media-viewer.js` plus every `.js` under `core/` is over `scripts/renderer-core-line-ceiling.txt`" → "or `media-viewer.js` plus every `.js` under `core/` and every root-level `.js` not named in `scripts/renderer-line-ceiling-excluded.txt` is over `scripts/renderer-core-line-ceiling.txt`"; and "raising a ceiling is an explicit edit of its file" → "raising a ceiling, or adding a name to the list, is an explicit edit of its file, and the owner is asked first".
  - `CLAUDE.md:77`: the `check-line-ratchet.js` entry names the list file beside the two ceilings.
  - `PROJECT.md:68`: "or with core/ over" → "or with core/ and the root-level renderer files over".
  - `.claude/rules/core.md:24`: the combined count also takes every root-level `.js` the list does not name, so a move into a root file lowers only the first ceiling; adding a name to the list is a raise, asked first.
  - GOALS G-7: Current = 17,175 with the root-level renderer files (9,911 + 1,632 + 5,632), the 11,945 target kept as the end-of-v2 goal (spec D3), so G-7 reads over until P4–P6 move their files out; the `Last Updated` comment.
  - v2 spec § 11.1, under the size target: a dated note (2026-12-10) that the ratchet's combined count now includes root-level renderer files, with a link to the G2 spec's D3.
- [x] **Step 6: Run** `node scripts/check-docs-index.js` and `npx prettier --check scripts tests` — clean.
- [x] **Step 7: Commit** `feat(ratchet): the excluded list and the combined ceiling at 17,175` (Steps 1 and 3 may commit before Step 4; the docs in a second commit `docs(g2): what the combined ceiling counts`).

### Task 4: Two token shapes for the secret scan

**Files:** Modify `scripts/check-secrets.js` (`SECRET_PATTERNS`), `tests/check-secrets.test.js` (`SAMPLES` and the positive and negative describes).

- [x] **Step 1: Write the rows.** `SAMPLES` gains, built at runtime: `hf: 'hf_' + 'a'.repeat(34)`, `hfOauth: 'hf_' + 'oauth_' + 'B'.repeat(34)`, `anthropicApi: 'sk-ant-' + 'api03-' + 'C'.repeat(93) + 'AA'`, `anthropicAdmin: 'sk-ant-' + 'admin01-' + 'd'.repeat(93) + 'AA'`, `anthropicOther: 'sk-ant-' + 'x'.repeat(40)`. Positive: each is flagged with pattern `Hugging Face token` or `Anthropic key`. Negative (`toEqual([])`): `'hf_' + 'a'.repeat(29)`, `'hf_some_long_snake_case_identifier_name'`, `'hf_...'`, `'sk-ant-' + 'x'.repeat(31)`, the prose `'an sk-ant-… key'`.
- [x] **Step 2: Run** `npx vitest run tests/check-secrets.test.js` — the positive rows FAIL.
- [x] **Step 3: Add the two patterns** of Global Constraints to `SECRET_PATTERNS`, and add both kinds to the file's header list if it names them.
- [x] **Step 4: Run** the same — PASS.
- [x] **Step 5: Commit** `feat(secrets): Hugging Face and Anthropic token shapes`.

### Task 5: The formatter test's probes in a temp root

**Files:** Modify `tests/format-edited-file.test.js` (the "run as Claude Code runs it" describe, lines 288–345).

- [x] **Step 1: Write the RED row** first in that block: `it('writes its probes outside the checkout')` — `expect(path.relative(ROOT, probe('tests/__fmt_probe_where.js', UGLY_JS)).startsWith('..')).toBe(true)`.
- [x] **Step 2: Run** `npx vitest run tests/format-edited-file.test.js` — the new row FAILS (the probe is under the checkout).
- [x] **Step 3: Move the block to a temp root.** `beforeAll` (timeout 60 s): `mkdtempSync(os.tmpdir()/fmt-cli-)`; copy the hook to `.claude/hooks/format-edited-file.js`; copy `.prettierrc.json`, `.prettierignore`, `.gitignore` from `ROOT`; `fs.cpSync(ROOT/node_modules/prettier, <tmp>/node_modules/prettier, { recursive: true, dereference: true })`; make `tests/` and `docs/planning/`. `probe` and `runHook` use the temp root and the copied hook, with `NODE_PATH` set to `ROOT/node_modules` (call 5); `afterAll` removes the temp root. The "outside the repo" row keeps its file directly in `os.tmpdir()`, which is outside the temp root.
- [x] **Step 4: Run** the same — PASS, every row.
- [x] **Step 5: Commit** `test(format-hook): probes in a temp root, never the checkout`.

### Task 6: `.prettierignore` skips the scan folders

- [x] **Step 1: Run** `npm run format:check` — record the failures (expected: files under `CLAUDE-SECURITY-*`, and only those).
- [x] **Step 2: Add** `CLAUDE-SECURITY-*/` to `.prettierignore`.
- [x] **Step 3: Run** `npm run format:check` — "All matched files use Prettier code style!". If anything outside the scan folders fails, record it in § 6, not here.
- [x] **Step 4: Commit** `chore: Prettier skips the claude-security scan folders`.

### Task 7: Verification

- [x] `npx vitest run` — all green; the count against the baseline of 3,887 passed / 1 skipped.
- [x] `npm run lint` and `npm run format:check` — clean.
- [x] `printf 'refs/heads/g2-gate-tooling-fixes %s refs/heads/g2-gate-tooling-fixes %040d\n' "$(git rev-parse HEAD)" 0 | node scripts/check-e2e-needed.js` (a new branch, so it diffs from the merge-base with `origin/main`) — expect `SKIP` (only scripts, top-level unit tests, the harness, docs, `.claude/` and `.prettierignore` changed).
- [x] Update § 4 and § 7 with the results; then ask the user before the push and before the review (its level, with the diff's size).

## 4. Implementation Log

### 2026-12-10 — PHASE: Planning

Design approved ("looks right", 17,175 included), committed `43d4532` on `g2-gate-tooling-fixes`. Token formats read from the vendors' pages through a fetch agent (Global Constraints). The ratchet's CLI tests and harness were read to fit the new rows to `useRatchetRepo`. Plan committed `cd364ba`.

A side agent's note, relayed by the user: a name added to the excluded list takes its lines out of the count, the same as a ceiling raise, and the plan only said "reviewed like a ceiling raise". Checked first-hand and accepted: the plan and spec now say the owner is asked first (`ee11753`), Task 3 writes it into the list header, `CLAUDE.md` and `core.md`, and the memory rule on ceiling raises covers the list. The user then chose Native execution and added the push-time join note (Task 2, row 18, call 6), to start after a `/compact`.

### 2026-12-10 — PHASE: Execution (Native, Opus 5.5)

Ledger in the git-ignored `.superpowers/sdd/2026-12-10_g2-gate-tooling-fixes/progress.md`; each task's rows were run failing first.

- **Task 1** `24c65fd`: 26 unit rows, RED (the functions missing), then 111/111. The file's `entry` listing helper moved to file level so the new describes share it.
- **Task 2** `3cdf3e0`: RED on the old CLI, 26 failed / 9 passed across cli-d/e/f (cli-d's 8 on the label). Row 1 exited 0 at 120 lines; row 2 read **110**, not the plan's "120" (90 + 20: a slip in the plan's arithmetic; the point holds, it is not 150). Then 175/175 ratchet rows. Four mutants in a git-ignored copy, each killed by exactly its row: main counted with the merge's list → only 10b; a listed root conflict refused → only 15; the join note for every name → only 7; the fallback without checking main → only 11; the unmutated control 19/19.
  - *Ruling:* added **row 10b**, a tip that empties the list on an over-ceiling main, refused at 193 (main 153). Row 10 alone cannot tell main's own list from the merge's, since they are equal there, so Review Focus 3 was unpinned.
  - *Ruling:* a main list that does not parse approves no name: the join note prints for each of the merge's names, and main's state reads as unreadable (no over-ceiling pass). The plan left it open; both lean visible and closed.
  - *Ruling:* the stale-name check runs inside the combined count, so a main with no combined ceiling never checks it; nothing is counted then, so nothing is exempted.
  - Row 13 (stale `gone.js`) prints a join note for `gone.js` before refusing, from the plan's order (join notes before the count). Harmless.
- **Task 2 ran at `medium`, not the plan's `high`** (a side agent's note, relayed by the user after the fact). The executor cannot change its own effort, noted that to itself at Task 2's start, and did not ask the user to switch. What stands in for it: every Task 2 row was run failing first, four mutants were each killed by their own row, and the branch's final review runs at `xhigh` in a separate session, with Task 2's refusal paths as its first focus.
- **Task 3** `9f39d1a`, `c8c2e0f`: the re-measure with the script's own functions gave `9911 1632 5632 17175`, the approved number, so no re-ask. The script's real run on `9f39d1a` (merged into `origin/main` at `2922c0e`): both counts at the ceiling, exit 0. Docs per Step 5; the live-surface sweep found `MILESTONES.md:29`, which states § 11.1's target, kept by D3, so unchanged.
- **Task 4** `21e4099`: RED 5 failed (the positives) / 29; GREEN 34/34. One near-miss row beyond the plan, the two regex sources, pins the file's claim that it does not flag its own sources. A scan of the diff's added lines found nothing.
- **Task 5** `bd3aab7`: RED 1 failed (the probe at `tests\__fmt_probe_where.js`); GREEN 30/30, no `fmt-cli-` folder left behind.
  - *Ruling:* the RED row also counts a relative path that is absolute (another drive) as outside; `startsWith('..')` alone would fail if the temp folder were on another drive.
- **Task 6** `8c95242`: before, `format:check` exited 1 on 11 files: 10 under the five `CLAUDE-SECURITY-*` folders and 1 under `.superpowers/sdd/` (a pre-format copy I left there in Task 1, deleted; see § 6). After, exit 0.
- **Task 7**: § 7.
- **Final review**: not the in-session reviewer of the executing skill. By the user's standing rule, it is `/code-review` at `xhigh` in a separate session, asked first with the diff's size.

### 2026-12-10 — PHASE: Review round 1 (`/code-review xhigh`, separate session)

Pushed with the user's word (ratchet at both ceilings, E2E `SKIP`); [PR #8](https://github.com/GoodAlex223/media-viewer-public/pull/8), 13 commits, head `a29abef`. The review came as one PR comment: 9 findings and 3 held-back notes. The reviewing session checked every candidate first-hand; each was checked again here at its coordinates before acting.

- **Fixed**, each test run failing first:
  - **1 and 3** `b413809`. On the combined ceiling, main's count now needs main's own list, and it must parse; with no list, or one that does not parse, there is no over-main pass. The renderer ceiling never reads the list.
    - Row root 19 failed first: it exited 0 with "origin/main is itself over its ceiling (190 lines, ceiling 120)", the fail-open the reviewer reproduced.
    - Row root 20 failed first too: it was refused.
    - Only combined 7a changed: its main now holds an empty list.
    - Also: the BOM strip is written as an escape (held-back note 2).
  - **2** `08d05f5`. No `\b` before `hf_` or `sk-ant-`. Three positive rows failed first. The tracked tree has no hits without it.
  - **6–9** `0162783`:
    - CLAUDE.md's pre-push sentence names the list among what refuses.
    - Stale comments fixed: the harness, the unit file's header, and part D's header (same class).
    - A row for the committed list, planted in a copy to prove it fails: a missing name, a wrong case, an unparsable line and a folder each fail it, and both controls pass.
- **The owner's calls**, answered 2026-12-10:
  - 4: the no-list fallback is the spec's own choice. The owner kept it, as the reviewer and the executor recommended.
  - 5: "Count them". `media-formats.js` (28 lines) and `feature-cache-transport.js` (29) come off the list, and the combined ceiling goes 17,175 → 17,232. The spec gets an amendment note under D2; GOALS G-7 and the v2 spec's § 11.1 note are corrected.
    - RED on a commit object no branch points to: with the list changed and the ceiling still at 17,175, the real script printed `17232 lines, ceiling 17175 — over by 57` and exited 1.
    - GREEN at 17,232: at the ceiling, as a branch push and as a push to `main`.
  - The owner also approved the push and a delta review of the round-1 fixes, in a separate session.
- **Held back, as the reviewer held them:**
  - A list on main that is not a regular file makes `mainList()` throw outside `mainState`, so every push is refused and the message says "in the merge" about main's tree. It fails closed, and only a SKIP or web-UI commit could put such a file on main.
  - The stale-branch advice after the merge: § 6.
- **A parallel actor in the checkout.** `b413809` and `08d05f5` were committed at 06:03–06:04, while my full-suite run was going. The committer was an actor carrying this session's own `Claude-Session` trailer, working from my uncommitted edits.
  - My next commit then took the files already staged, under the findings-1/3 message.
  - The content matched what was tested, blob for blob.
  - That HEAD's message was reworded (`061482a` → `0162783`); nothing was pushed.

### 2026-12-10 — PHASE: Review round 2 (delta review, `a29abef..9cee2de`)

Round 1's fixes were pushed with the owner's word: `9cee2de`, 18 commits, with a response on the PR. Round 2 came as one PR comment from the same reviewing session. It found every round-1 response good against the code, and raised 3 nits and 3 held-back notes. The reviewing session's own messages were read too, for both rounds. Each item was checked here first-hand.

- **Fixed, wording only (no behaviour change):**
  - 1: the reason given for counting the two shared libraries. `feature-cache-transport.js` ends in an unguarded `module.exports`, so "built to load in the page" was true of `media-formats.js` only. The rule actually applied is membership in ESLint's block 3b. Corrected in the list, the spec's amendment and GOALS.
  - 2: amendment notes at the spec's D1, D3, § 3 list and § 3 *Unchanged* bullets, and CLAUDE.md's "only while main's list parses".
  - 3: the plan's secret-pattern constraint.
  - Held-back note 2's one-line rewording: the guard's comments, in the header and above `mainState`, now cover a list that does not parse as well as a missing one.
- **`feature-cache-transport.js` stays counted**, the status quo and the reviewer's recommendation. Listing it again (ceiling 17,203) is the owner's call.
- **Held back, as the reviewer held them:**
  - The plan's "the only pass without a list" is accurate: it names the fallback path, which row 9 passes.
  - The committed-list row reads the working tree, not the index. The push is the gate.
- **From the reviewer's messages:** round 1's tested patch for findings 1 and 3 has the same logic as `b413809`, keyed on the ceiling's file name rather than a flag.

### 2026-12-10 — PHASE: Review round 3 (`9cee2de..9bca6d6`)

Round 2's wording fixes were pushed (`9bca6d6`), with a response on the PR. Round 3 is the reviewing session's own first-hand check; no forked review ran, since the delta is comments and docs only. It found no issues and one held-back note: ESLint block 3b's comments (`eslint.config.mjs:20` and `:447`) describe its files as having the conditional export, and line 20's summary leaves out `feature-cache-transport.js`. Fixed here (comments only) rather than sent to BACKLOG: the excluded list now cites block 3b as its rule, so the block's own description should be accurate. `feature-cache-transport.js` stays counted (the owner's call; listed again, 17,203).

### 2026-12-10 — PHASE: Review round 4, merge, closeout

- **Round 4** (two comments, `9bca6d6..3395253`): no issues. The second comment ruled on every bullet of the round-3 response and accepted each one, including fixing block 3b's comments in this PR. It reran the full unit suite: 3,950 passed, 1 skipped.
  - Its dropped candidate was checked first-hand and holds: the new heading says block 3b is "linted for importScripts and browser <script>", but the block declares worker globals only.
  - That is not fixed on the branch, since a change there would move the head after the sign-off. Instead it is a dated note on BACKLOG 🟤 "Add `globals.browser` to ESLint block 3b for feature-extractor.js", which makes the heading true.
- **The reviewing session's own messages**, read each round: no remark beyond its comments, apart from round 1's tested patch (the same logic as `b413809`) and round 2's question to the owner about `feature-cache-transport.js` (it stays counted).
- **Merged** on the user's word, `--merge`, pinned to the reviewed head `3395253`: merge `b80d758`, 20 commits. The branch was deleted on the remote and locally, and `main` pulled. `git branch -a --no-merged origin/main` lists only the private archive remote, so the § 6 closeout note needs nothing more.
- **Closeout**:
  - This plan was archived.
  - DONE.md, WEEKLY G2 and the docs index were updated.
  - Five BACKLOG entries were checked off (the root-level files, the token shapes, the formatter probes, and the `.prettierignore` entry with its duplicate). § 6's `.superpowers/` item was filed 🟤.

## 5. Key Discoveries

- `app-protocol.js` serves page code only from the root, `core/` and a module's `ui/`/`workers/`, and the CSP forbids inline script: the root is the only uncounted home for renderer code.
- The escape was in use: three lowerings of the renderer ceiling came from code moved into `compare-queue.js`.
- Each `CLAUDE-SECURITY-*` folder is git-ignored by a `.gitignore` holding `*` inside the folder itself, not by the root `.gitignore`. Prettier reads only the root's ignore files, which is why `format:check` saw them.

## 6. Future Improvements

- **`.superpowers/` is outside Prettier's and ESLint's ignores** (🟤, S). *(Filed at closeout: BACKLOG 🟤 [2026-12-10] "From: G2 closeout".)* `.superpowers/sdd/` is git-ignored only by its own nested `.gitignore`, like the scan folders, so a `.js` or `.json` an executor leaves in a plan's workspace fails `npm run format:check`, as one did in Task 6. ESLint's flat config reads no `.gitignore`, and its global ignores (`eslint.config.mjs`) do not name the folder, so `npm run lint` would lint such a `.js` too (not seen failing: none was there during the lint run). Candidate: `.superpowers/` in `.prettierignore` and in ESLint's global ignores. Affected: `.prettierignore`, `eslint.config.mjs`.
- **Closeout note, not a BACKLOG entry: a branch cut before the merge runs its old script.** That script tells it to lower the combined ceiling to about 11,543 (PR #8 review, held-back note 3). At closeout, run `git branch -a --no-merged origin/main`. If a branch is in flight, its owner merges `main` first. When the review checked, none was. *(Closeout, after the merge: the command lists only the private archive remote's `main`, so no branch is in flight. Done.)*

## 7. Testing

### Test Plan

Tasks 1, 2, 4 and 5 each start with rows that fail on today's code; Task 3 measures the real repository; Task 7 runs everything.

### Test Results

2026-12-10, on `8c95242`:
- `npx vitest run`: 92 files, **3,944 passed, 1 skipped** (baseline 3,887 + 57: Task 1 26, Task 2 19 with row 10b, Task 4 11, Task 5 1).
- `npm run lint`: 0 errors, 2 warnings, both older and in files this branch does not touch (`tests/media-viewer-utils.test.js:3174`, `tests/ml-model.test.js:284`, `no-shadow`).
- `npm run format:check`: all files pass, the five `CLAUDE-SECURITY-*` folders present.
- `check-e2e-needed.js` for the branch: `SKIP`.
- `check-line-ratchet.js` for the branch: `media-viewer.js 9911 lines, ceiling 9911 — at the ceiling` and `media-viewer.js + core/ + root .js 17175 lines, ceiling 17175 — at the ceiling`, exit 0.
- Diff against `main` (`2922c0e`): 21 files, +975 / −60; scripts and tests alone, 13 files, +657 / −54.

Review round 1, on `0162783`:
- `npx vitest run`: 92 files, **3,950 passed, 1 skipped** (+6: rows root 19 and 20, three token rows, the committed-list row).
- ESLint on the changed files: 0 problems. `npx prettier --check .`: all files pass.
- `check-line-ratchet.js` for the branch: both counts at their ceilings (9,911 and 17,175), exit 0. `check-e2e-needed.js`: `SKIP`.
- Diff against `main`: 21 files, +1,094 / −67; `scripts/` and `tests/` alone, 12 files, +748 / −61.
