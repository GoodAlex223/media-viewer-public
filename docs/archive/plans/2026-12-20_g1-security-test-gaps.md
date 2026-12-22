# G1 Security and Data-Loss Test Gaps - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Task Reference**: [WEEKLY.md § G1](../../planning/WEEKLY.md#g1-security-and-data-loss-test-gaps-batch----main-process-and-caches--7-sp) · BACKLOG § Process Rules, rule 3 · 🟤 "The atomic writer's in-place fallback checks the target for a link, then opens it" · 🟤 "`readBulkRatedFile` and its recovery read have no size cap"
**Created**: 2026-12-20
**Status**: ✅ Complete. Merged 2026-12-22 as public PR #10, merge `bb3be1b` (12 commits, head `a0378bc`), after four review rounds (7 → 1 → 1 → 0). Execution: Native (the user, 2026-12-22). Closed out the same day: § 6 says where each item went. One step was not done: Task 7, Step 2, the removal of the throwaway copy.
**Last Updated**: 2026-12-22

**Goal:** Tests for the planted bugs that got past the unit suite on security and data-loss checks, each shown failing with its bug planted and passing without; then the hub's other results filed and the open data-loss and security entries tagged.

**Architecture:** Tests only, each in the existing test file of the module it guards. Each test is proven with the AI Pro hub's runner (`C:\ai-pro-runs\mutants\run_hub_mutants.py`) against one throwaway copy of this checkout, one planted bug per run, as soon as the test is written (spec D2). BACKLOG gets dated notes, a new 🟤 group, and exempt tags.

**Tech Stack:** Vitest 4, Playwright (one E2E file, run in the copy only), the hub's Python runner (run with `python -I`), Git Bash.

**Spec:** [G1 security test gaps design](../../superpowers/specs/2026-12-20-g1-security-test-gaps-design.md), approved by the user 2026-12-20 ("looks right"). Read it with this plan; its intent (§ 1), approaches (§ 3) and first reads (§ 4) are not repeated here.

## Global Constraints

- **No product code changes.** Only `tests/*.test.js`, `docs/planning/BACKLOG.md`, this plan, and (if the skill step is live) `docs/ai-pro/` copies. If a ruling finds a live bug in today's code, stop and ask before fixing anything (spec § 4).
- **Never plant a bug in this checkout.** Bugs are planted only by the runner, only in the copy (`$S/g1-copy`). Never edit anything under `~/Projects/ai-pro-hub` or `C:\ai-pro-runs`: read the hub's files and run its script, nothing else. The runner writes only to `--out` and the copy, and restores every file it patched.
- **`$S` is the executing session's scratchpad** in Git Bash form (`S="$(cygpath -u '<scratchpad path>')"`). Never write its literal path, or any path under the user's profile, into a committed file.
- **The public repository.** No user file names or profile paths in committed text. If a review finding (row 49) is a live High or Critical hole, BACKLOG gets a stub only (component, vulnerability class, severity), with no exploit path, field names or line numbers; stop and ask first (it is a live bug).
- **A test counts only when the runner shows it.** The proof is the runner's `results.md`: the run completed, so the baseline on unchanged code passed, and this bug's row reads `killed`. A test that passes in the checkout but leaves its bug `survived` is zero coverage: find why, rework it, run again.
- **Each test carries a positive control** (a granted path still accepted, a full call still handled, a healthy save still written), so a stub that refuses everything cannot pass it.
- **Windows paths in tests**: compare against `store.canonicalize(...)` results taken before any stub is switched on, never against a raw `join(tmpdir(), …)` (`%TEMP%` may be an 8.3 short name).
- **Code style**: Prettier (tabWidth 4, singleQuote, printWidth 120, LF). Unused names start with `_`.
- **Commits and pushes**: commit at each task's last step, with `git commit -- <paths>` (other sessions can share this checkout). Push only when the user says so.

## Review Focus

1. **A test that passes for the wrong reason** — a stubbed `fs` or IPC reply that refuses everything. Each test asserts its positive control next to the refusal (Global Constraints); Tasks 1–4 include it.
2. **The runner refusing to plant a bug** (`masked`, `no-apply`) because a target file changed since the hub's export at `9a8d70f`. Task 1, Step 1 checks the four target files are unchanged before anything else.
3. **The copy following a link**: a junction copied or followed out of the copy, or 1.3 GB left behind. Task 1 copies with `/XJ` and counts reparse points; Task 7 removes the copy after the same count.
4. **M05's timing assertion under load.** The "still waiting at 200 ms" check can only fail if the third write finishes while the second is held, which today's code forbids; a slower machine makes it hold more surely, not less. Task 3 keeps the gate closed across the whole check. _(Corrected in review round 1: true of false failures only. A third write that wrongly started and was itself slow also read as waiting, so the test now counts write starts instead of timing the third.)_
5. **Disclosure in public text**: a row-49 finding, or a filed survivor, written with exploit-level detail. Task 5's last step greps the staged BACKLOG diff before its commit.

---

## 1. Task Overview

**Goal**: as above.
**Context**: spec § 1. 15 of 99 planted bugs survived the unit suite; 7 sit on security or data-loss checks. They are missing tests, not open holes.
**Success Criteria**:
- [x] Each of M18, M19, M08, M09, M05, M07 is ruled; each real gap has a test whose runner run reads `killed`, recorded in § 4.
- [x] M13 is ruled by § 2's criterion and recorded; tested only if real.
- [x] M18's E2E run in the copy is recorded (`killed` or `survived`).
- [x] Row 49's findings are checked against the two named entries, with a dated note on each.
- [x] The 8 other survivors and rows 42 and 43 are filed as 🟤, unverified.
- [x] The open data-loss and security entries are tagged; count and SP reported, split into live bugs and missing tests.
- [ ] The unit suite, lint and format check pass; the copy is removed. _(The checks pass; the copy is not removed, § 6.)_

## 2. Analysis

### Calls made in this plan (Claude's, for the user to check)

1. **One mutant file per survivor**, cut verbatim from the hub's `MUTANTS.md` with `sed`, so each runner run plants exactly one bug (D2). The hub's IDs are kept (M18, not renumbered).
2. **M09's test stubs `realpath` rather than swapping a real junction.** The existing junction test (`tests/path-grants.test.js`, "does not move a root through a junction swapped in under its name") never reaches the line M09 changes: its paths resolve into `elsewhere`, which does not fold inside the root, so `refreshRootsFor` skips that root before any `realpath`. That is why M09 survived beside it. To reach the adopt branch, a request must fold inside the root without being exactly inside it, while the root's own `realpath` now names another folder; a stub makes that deterministic. (On real disks: a case-sensitive folder holding `Photos` beside a granted `photos` that was swapped for a junction.)
3. **M13's criterion for "equivalent"**: equivalent only if every non-success reply real main's `feature-cache-write-chunk` can give (`main.js:1072-1096`: "no open writer"; the `catch`, from `writeWithBackpressure` or `JSON.stringify`), and the guard's refusal for that channel (`DEFAULT_REJECT`), is either unreachable from the store or followed by a `feature-cache-write-close` that refuses or fails without renaming. Each path is recorded with its evidence. Otherwise it is a real gap and gets Task 4's test. If ruled equivalent, the comment at `feature-cache-store.js:574-575` ("closing after a failed chunk would commit a truncated file") overstates today's main; that goes to § 6, not into the code (no product changes).
4. **M13's test, if written, saves through `putFeature`, not `putClip`**, so it does not depend on the line M07 guards.
5. **Filed survivors are not tagged exempt.** Rule 3 exempts a *verified* missing test; Task 5 files them unverified. Task 6's report lists those in the class as "in the class, unverified" for the re-plan to decide.
6. **Model and effort revised from WEEKLY's first guess**: Tasks 1–4 at Opus · `high` throughout, since D2 makes each ruling, test and proof one loop and the proof is the verification-heavy part; Tasks 5–7 at Opus · `medium`. Review thorough (`high`), unchanged.

### Edge cases

| Edge case | Handling |
|---|---|
| A runner baseline fails in the copy | The runner stops before planting anything. Fix the copy (a stale test file, a missing `node_modules` part), never the test, and run again |
| A test leaves its bug `survived` | Find why first (the stub never reached the line, the assertion reads a value the bug does not change); rework; run again. After three attempts, the stuck protocol |
| M18's E2E run reads `survived` | Record it: the push gate does not catch M18 either, which makes the unit test the only guard. No E2E change (out of scope) |
| A row-49 finding is a live hole | Stop and ask (Global Constraints); stub-only filing if the user agrees to file before a fix |
| The `ai-pro` skill has no step for hub-written results at Task 5 | The filed entries cite the hub's files; no `docs/ai-pro/` copies |

### Risks

| Risk | Impact | Mitigation |
|---|---|---|
| A survivor is a live bug | High (scope, `xhigh` review) | The stop in spec § 4 |
| The copy's E2E cannot launch Electron | Med | Task 1 checks `node_modules/electron/dist` in the copy before the E2E run |
| The sweep's search misses entries worded differently | Med | Search by subject as well as by word (Task 6's list); read each hit |

## 3. Implementation Plan

### Files Affected

| File | Action | Purpose |
|---|---|---|
| `tests/ipc-guard.test.js` | Modify | M18, M19 (Task 1) |
| `tests/path-grants.test.js` | Modify | M08, M09 (Task 2) |
| `tests/atomic-write.test.js` | Modify | M05 (Task 3) |
| `tests/feature-cache-store.test.js` | Modify | M07, and M13 if real (Task 4) |
| `docs/planning/BACKLOG.md` | Modify | Notes, filing (Task 5); tags (Task 6) |
| `docs/planning/plans/2026-12-20_g1-security-test-gaps.md` | Modify | Rulings and runner results, every task |

### The proof loop (used by Tasks 1–4)

For bug `<M>` with target file `<file>`, test file `<test>` and hub export `<round>` (`2026-12-19-media_viewer-mutants` for round 1, `2026-12-19-media_viewer-mutants-3` for round 3):

```bash
cp <test> "$S/g1-copy/<test>"
cd /c/ai-pro-runs/mutants && python -I run_hub_mutants.py --clone "$S/g1-copy" \
  --export /c/ai-pro-runs/<round> --mutants "$S/g1-mutants/<M>.md" --allow <file> \
  --test 'npx vitest run <test>' --timeout 300 --out "$S/g1-runs/<M>"
cat "$S/g1-runs/<M>/results.md"
```

Expected: the run completes (so the baseline on unchanged code passed), `Counts: killed 1`, and `<M>`'s row reads `killed`. Then copy the counts and `<M>`'s row into § 4.

---

### Task 1: The IPC check (M18, M19), and the copy

**Files:**
- Modify: `tests/ipc-guard.test.js` (a new `describe` after "createIpcGuard argument kinds")
- Test: same

**Interfaces:**
- Consumes: `makeGuard()`, `trusted()`, `GRANTED`, `DEFAULT_REJECT` (already in the file); `guard.shape`, `guard.handle`, `guard.kinds`.
- Produces: `$S/g1-copy` (the copy), `$S/g1-mutants/<M>.md` for all seven, `$S/g1-runs/` — used by Tasks 2–4 and removed by Task 7.

- [x] **Step 1: Check the targets are unchanged since the hub's export**

Run: `git diff --quiet 9a8d70f HEAD -- ipc-guard.js path-grants.js atomic-write.js feature-cache-store.js && echo SAME`
Expected: `SAME`. Anything else: stop; the runner would refuse the bugs as `masked`.

- [x] **Step 2: Make the copy**

```bash
mkdir -p "$S/g1-copy" "$S/g1-mutants" "$S/g1-runs"
git archive HEAD | tar -x -C "$S/g1-copy"
```
Then in PowerShell: `robocopy node_modules "<scratchpad>\g1-copy\node_modules" /E /XJ /NFL /NDL /NP /NJH /NJS` (an exit code below 8 is success), and
`(Get-ChildItem "<scratchpad>\g1-copy" -Recurse -Force -Attributes ReparsePoint | Measure-Object).Count`
Expected: `0`, and `ls "$S/g1-copy/node_modules/electron/dist/electron.exe"` exists.

- [x] **Step 3: Cut the seven mutant files**

```bash
R=/c/ai-pro-runs
for m in M05 M08 M09 M18 M19; do sed -n "/^## $m:/,/^>>>>>>> MUTANT/p" $R/2026-12-19-media_viewer-mutants/MUTANTS.md > "$S/g1-mutants/$m.md"; done
for m in M07 M13; do sed -n "/^## $m:/,/^>>>>>>> MUTANT/p" $R/2026-12-19-media_viewer-mutants-3/MUTANTS.md > "$S/g1-mutants/$m.md"; done
grep -c '^File:' "$S"/g1-mutants/*.md
```
Expected: each file counts `1`, and each block matches the diff in its round's `results.md`.

- [x] **Step 4: M18's E2E run** (spec D1)

Run the proof loop for M18 with `--allow ipc-guard.js`, `--test 'npx playwright test tests/e2e/security-ipc.test.js'`, `--timeout 900`, `--out "$S/g1-runs/M18-e2e"`.
Expected: completes; record M18's row (`killed` expected: `move-file`'s handler checks no grant itself, so the move at `security-ipc.test.js:197` succeeds with the bug planted).

- [x] **Step 5: Rule M18 and M19; record both rulings in § 4**

Read each planted bug against `ipc-guard.js:106-131` and the tests. Expected: both real gaps (spec § 4).

- [x] **Step 6: Write the tests**

```js
describe('async kinds and missing arguments (G1: hub row 61, M18 and M19)', () => {
    it('shape awaits an async field kind: a field that resolves false refuses the call', async () => {
        const { guard, ipcMain } = makeGuard();
        const s = guard.shape({ folder: guard.kinds.grantedPath });
        const outside = join(tmpdir(), 'elsewhere');
        expect(await s({ folder: outside })).toBe(false);
        expect(await s({ folder: join(GRANTED, 'a') })).toBe(true); // control
        const handler = vi.fn(async () => 'ok');
        guard.handle('ch', [s], handler);
        expect(await ipcMain.handlers.get('ch')(trusted(), { folder: outside })).toEqual(DEFAULT_REJECT);
        expect(handler).not.toHaveBeenCalled();
    });

    it('a call that leaves out a declared argument is refused before its handler runs', async () => {
        const { guard, ipcMain } = makeGuard();
        const handler = vi.fn(async () => 'ok');
        guard.handle('ch', [guard.kinds.string, guard.kinds.string], handler);
        expect(await ipcMain.handlers.get('ch')(trusted(), 'a')).toEqual(DEFAULT_REJECT);
        expect(await ipcMain.handlers.get('ch')(trusted())).toEqual(DEFAULT_REJECT);
        expect(handler).not.toHaveBeenCalled();
        expect(await ipcMain.handlers.get('ch')(trusted(), 'a', 'b')).toBe('ok'); // control
    });
});
```

- [x] **Step 7: Run them on unchanged code**

Run: `npx vitest run tests/ipc-guard.test.js`
Expected: PASS, the two new tests included.

- [x] **Step 8: Prove each against its bug**

The proof loop for M18 and for M19 (`--allow ipc-guard.js`, `<test>` = `tests/ipc-guard.test.js`, round 1).
Expected: `killed` in both; record in § 4.

- [x] **Step 9: Commit**

```bash
git add tests/ipc-guard.test.js docs/planning/plans/2026-12-20_g1-security-test-gaps.md
git commit -m "test(g1): shape awaits async kinds; a call missing an argument is refused (M18, M19)" -- tests/ipc-guard.test.js docs/planning/plans/2026-12-20_g1-security-test-gaps.md
```

---

### Task 2: The folder checks (M08, M09)

**Files:**
- Modify: `tests/path-grants.test.js` (inside `describe('grant store, deep review fix pass')`, after the junction test)
- Test: same

**Interfaces:**
- Consumes: `createGrantStore({ storePath, fs })`, `store.grant`, `store.load`, `store.canonicalize`, `store.resolveAllowed`, `store.list`; `makeDir`, `storePath`, `tmp` from the file; Task 1's copy and mutant files.
- Produces: nothing later tasks use.

- [x] **Step 1: Rule M08 and M09; record both in § 4.** Expected: both real gaps; for M09, record why the existing junction test does not reach the line (§ 2, call 2).

- [x] **Step 2: Write the tests**

```js
// M08 (G1: hub row 61): canonicalize fails closed on a realpath error other than a missing entry.
for (const code of ['EACCES', 'ELOOP']) {
    it(`refuses an entry in a granted folder whose realpath fails with ${code}`, async () => {
        const fsp = require('fs/promises');
        const photos = await makeDir('photos');
        const plain = createGrantStore({ storePath });
        await plain.grant(photos);
        const root = await plain.canonicalize(photos);
        const entry = join(root, 'locked.png');
        const fs = {
            ...fsp,
            realpath: async (p) => {
                if (p === entry) {
                    throw Object.assign(new Error(code), { code });
                }
                return fsp.realpath(p);
            },
        };
        const store = createGrantStore({ storePath, fs });
        await store.load();
        expect(await store.resolveAllowed(entry)).toBeNull();
        expect(await store.resolveAllowed(join(root, 'other.png'))).not.toBeNull(); // control
    });
}

// M09 (G1: hub row 61): a root's new realpath is adopted only when it differs by ASCII case.
it('does not adopt a root whose realpath now names a different folder', async () => {
    const fsp = require('fs/promises');
    const photos = await makeDir('photos');
    const elsewhere = await makeDir('elsewhere');
    const plain = createGrantStore({ storePath });
    await plain.grant(photos);
    const root = await plain.canonicalize(photos);
    const other = await plain.canonicalize(elsewhere);
    expect(await plain.resolveAllowed(join(root, 'x.png'))).not.toBeNull(); // control
    // Folds inside the root without being exactly inside it: the only request refreshRootsFor re-resolves for.
    const request = join(dirname(root), basename(root).toUpperCase(), 'x.png');
    const fs = {
        ...fsp,
        realpath: async (p) => (p === request ? request : p === root ? other : fsp.realpath(p)),
    };
    const store = createGrantStore({ storePath, fs });
    await store.load();
    expect(await store.resolveAllowed(request)).toBeNull();
    expect(store.list()).toEqual([root]);
    expect(await store.resolveAllowed(join(other, 'y.png'))).toBeNull();
});
```
Add `dirname` and `basename` to the file's `import { join, sep } from 'path'` (line 5).

- [x] **Step 3: Run them on unchanged code**

Run: `npx vitest run tests/path-grants.test.js`
Expected: PASS.

- [x] **Step 4: Prove each against its bug** — the proof loop for M08 and M09 (`--allow path-grants.js`, `tests/path-grants.test.js`, round 1). Expected: `killed` in both; record in § 4.

- [x] **Step 5: Commit** — `test(g1): canonicalize fails closed; a root never moves to another folder (M08, M09)`, with `-- tests/path-grants.test.js <this plan>`.

---

### Task 3: The safe writer's chain (M05)

**Files:**
- Modify: `tests/atomic-write.test.js` (after "two overlapping writes to one target land in call order")
- Test: same

**Interfaces:**
- Consumes: `makeWriter`, `fsWithHandles`, `readTarget`, `delay`, `target` from the file; Task 1's copy.
- Produces: nothing later tasks use.

- [x] **Step 1: Rule M05; record in § 4.** Expected: real gap. The chain entry matters only for a call made after an earlier write finished while a later one still runs.

- [x] **Step 2: Write the test**

```js
it('a write called after the first of two queued writes finished still waits for the second (G1: hub row 61, M05)', async () => {
    let release;
    const gate = new Promise((resolve) => {
        release = resolve;
    });
    const fs = fsWithHandles((real) => ({
        writeFile: async (d, enc) => {
            if (d === 'second') {
                await gate;
            }
            return real.writeFile(d, enc);
        },
    }));
    const writer = makeWriter({ fs });
    const first = writer.writeFileAtomic(target, 'first');
    const second = writer.writeFileAtomic(target, 'second');
    await first;
    await delay(0); // the first write's chain clean-up has run
    const third = writer.writeFileAtomic(target, 'third');
    const state = await Promise.race([third.then(() => 'done'), delay(200).then(() => 'waiting')]);
    expect(state).toBe('waiting'); // held behind the second
    release();
    await Promise.all([second, third]);
    expect(await readTarget()).toBe('third'); // the last call's data lands
});
```

- [x] **Step 3: Run it on unchanged code** — `npx vitest run tests/atomic-write.test.js`. Expected: PASS.

- [x] **Step 4: Prove it against its bug** — the proof loop for M05 (`--allow atomic-write.js`, `tests/atomic-write.test.js`, round 1). Expected: `killed`; record in § 4.

- [x] **Step 5: Commit** — `test(g1): a third write waits for the second after the first finishes (M05)`, with `-- tests/atomic-write.test.js <this plan>`.

---

### Task 4: The feature cache (M07, M13)

**Files:**
- Modify: `tests/feature-cache-store.test.js` (a new `describe` at the end)
- Test: same

**Interfaces:**
- Consumes: `makeStore`, `makeFiles`, `vec`, `clipVec`, `main` (`FakeMain`: `seed`, `writesTo`, `entriesOf`, `api`); `store.beginVisit`, `store.ensureRead`, `store.putClip`, `store.putFeature`, `store.getState().dirty`, `store.flush`; Task 1's copy.
- Produces: nothing later tasks use.

- [x] **Step 1: Rule M07; record in § 4.** Expected: real gap.

- [x] **Step 2: Rule M13 by § 2's criterion (call 3); record each path with its evidence in § 4.** If real, Step 3 includes its test; if equivalent, add § 6's comment note and skip M13 in Steps 3–5.

- [x] **Step 3: Write the tests**

```js
describe('saves a planted bug got past (G1: hub row 80)', () => {
    it('a CLIP vector added to a cached file counts as a change, and the save writes it (M07)', async () => {
        const files = makeFiles('/A', 'a', 3);
        main.seed('/A', files);
        const { store } = makeStore(main, { files });
        const v = store.beginVisit('/A');
        await store.ensureRead();
        expect(store.getState().dirty).toBe(false);
        const before = main.writesTo('/A').length;
        expect(store.putClip(v, files[0].path, clipVec())).toBe(true);
        expect(store.getState().dirty).toBe(true);
        await store.flush();
        expect(main.writesTo('/A')).toHaveLength(before + 1);
        expect(main.entriesOf('/A').get(files[0].name).clipVector).toHaveLength(512);
    });

    // Only if Step 2 ruled M13 a real gap.
    it('a failed write-chunk stops the save before write-close (M13)', async () => {
        const files = makeFiles('/A', 'a', 3);
        main.seed('/A', files);
        const { store } = makeStore(main, { files });
        const v = store.beginVisit('/A');
        await store.ensureRead();
        store.putFeature(v, files[0].path, vec(0.9));
        main.api.featureCacheWriteChunk = async () => ({ success: false, error: 'disk full' });
        const close = vi.spyOn(main.api, 'featureCacheWriteClose');
        await store.flush();
        expect(close).not.toHaveBeenCalled();
        expect(main.entriesOf('/A').size).toBe(3); // the cache file is as it was
    });
});
```
The positive control for both is M07's test: a healthy save writes.

- [x] **Step 4: Run them on unchanged code** — `npx vitest run tests/feature-cache-store.test.js`. Expected: PASS.

- [x] **Step 5: Prove each against its bug** — the proof loop for M07 (and M13 if tested): `--allow feature-cache-store.js`, `tests/feature-cache-store.test.js`, round 3. Expected: `killed`; record in § 4.

- [x] **Step 6: Commit** — `test(g1): a CLIP vector on a cached file is saved (M07)` (plus `; a failed chunk stops the save (M13)` if tested), with `-- tests/feature-cache-store.test.js <this plan>`.

---

### Task 5: The file-reads review, and the filing

**Files:**
- Modify: `docs/planning/BACKLOG.md`

**Interfaces:**
- Consumes: `C:\ai-pro-runs\2026-12-18-media_viewer-file-reads\findings-gemini.md`; the rounds' `results.md` (round 1 `2026-12-19-media_viewer-mutants`, round 2 `…-mutants-2`, round 3 `…-mutants-3`, round 4 `2026-12-20-media_viewer-mutants-4`); `C:\ai-pro-runs\2026-12-18-media_viewer-compare-mode\findings-gemini.md` (row 42), `…-both-bad-plateau\findings-gemini.md` (row 43).
- Produces: the new 🟤 group, which Task 6's report lists.

- [x] **Step 1: Check row 49 against the two entries.** For each finding that touches 🟤 "The atomic writer's in-place fallback checks the target for a link, then opens it" or 🟤 "`readBulkRatedFile` and its recovery read have no size cap", read the code it cites and decide: holds, partly holds, or does not hold, with the evidence. A finding that is a live High or Critical hole: stop and ask (Global Constraints).

- [x] **Step 2: Add a dated note to each of the two entries**: `↳ **<date> (G1)**: the hub's file-reads review (row 49) checked against today's code: <what holds, what does not>.` Stub level if the disclosure rule applies.

- [x] **Step 3: File the group** at the top of 🟤:

```markdown
### [<date>] From: G1 (the AI Pro hub's planted-bug rounds 1–4 and reviews, rows 42, 43, 76, 80, 87)

**Origin**: survivors of the hub's runner on `main` at `9a8d70f` that sit outside rule 3's class or are not yet verified, and two Gemini reviews. Unverified: each is the hub's first read. Ordinary debt that waits (rule 2).
```
One entry each for round 2's M02, M05, M21; round 3's M09, M19; round 4's M01, M08, M17: `- [ ] **<the gap, as a missing test>** — unverified. The hub's runner planted "<fault>" and the unit suite passed. <What a test would pin.> Source: \`<results.md path>\` (<M>). Affected: <file>, <test file>.` One entry each for rows 42 and 43: `- [ ] **<the review's subject>: Gemini's review, unchecked** — <count of findings, their headline>. Source: \`<findings-gemini.md path>\`. Affected: <files>.`

- [x] **Step 4: AI Pro copies.** If `~/.claude/skills/ai-pro/SKILL.md` has the step for results the hub wrote itself, write the `docs/ai-pro/` copies it describes for rows 42, 43, 49, 61, 76, 80 and 87. If not, record "skill step not live" in § 4.

- [x] **Step 5: Disclosure check.** Run: `git diff c71c66e HEAD | grep -n -i -E 'C:[\\/]+Users|AppData|payload|onerror'`. Expected: only the made-up fixture path in the file-reads copy, and this plan's own lines about the pattern. _(Corrected in review round 1: the first pattern could not match a Windows path, and read only BACKLOG.md.)_ Re-read each new line against the stub rule.

- [x] **Step 6: Commit** — `docs(g1): the file-reads review checked; the hub's other survivors and two reviews filed`, with `-- docs/planning/BACKLOG.md <this plan>` (and any `docs/ai-pro/` copies).

---

### Task 6: Tag the open data-loss and security entries

**Files:**
- Modify: `docs/planning/BACKLOG.md`

**Interfaces:**
- Consumes: BACKLOG § Process Rules, rule 3 (the tags `[exempt: data-loss]`, `[exempt: security]`).
- Produces: § 5's report, for the Dec 27 re-plan.

- [x] **Step 1: Search** every open (`- [ ]`) entry in 🔵, 🟡 and 🟤 by word and by subject: grant, link, junction, symlink, realpath, IPC, preload, guard, sender, CSP, path, ratings, bulk, `.bulk_rated`, cache, write, atomic, tmp, torn, move, rename, undo, lost, wipe, overwrite, delete. Read each hit.

- [x] **Step 2: Tag each entry truly in the class**, right after its bold title: `**<title>** [exempt: data-loss] — …` or `[exempt: security]`. In the class means: a live bug that can lose user data or open a hole, or a verified missing test on such a check (rule 3). Not tagged: the unverified entries Task 5 filed (§ 2, call 5).

- [x] **Step 3: Write § 5's report**: a table of every tagged entry (title, section, tag, live bug or missing test, SP from its Effort line: S = 1, M = 3, L = 5, or "unsized"), the totals split into live bugs and missing tests, and the "in the class, unverified" list.

- [x] **Step 4: Check the tags count**: `grep -c '\[exempt: ' docs/planning/BACKLOG.md` equals the table's rows plus rule 3's own mentions (count those first, before tagging).

- [x] **Step 5: Commit** — `docs(g1): tag the open data-loss and security entries`, with `-- docs/planning/BACKLOG.md <this plan>`.

---

### Task 7: Verification, clean-up, hand-off

**Files:**
- Modify: this plan (§ 4, § 6, § 7, Status)

- [x] **Step 1: Run the checks.** `npx vitest run`, `npm run lint`, `npm run format:check`. Expected: all pass; record the unit count in § 7.

- [ ] **Step 2: Remove the copy.** Count reparse points as in Task 1, Step 2 (expected `0`), then in PowerShell `Remove-Item -Recurse -Force "<scratchpad>\g1-copy", "<scratchpad>\g1-mutants", "<scratchpad>\g1-runs"`. Expected: gone. Every runner result is already in § 4.

- [x] **Step 3: Fill § 6** (Future Improvements: items, or "None found") and § 7; set Status.

- [x] **Step 4: Commit** — `docs(g1): verification and hand-off`, with `-- <this plan>`.

- [x] **Step 5: Hand off.** Tell the user the diff's size and ask for the review level (thorough `high` by default; `xhigh` only if a fix was added), and whether to push and open the PR on `GoodAlex223/media-viewer-public`. Run no review in this chat unless asked.

---

## 4. Implementation Log

### 2026-12-20 — PHASE: Planning

- Brainstormed with the user: D1 (M18's E2E in our own copy, option A) and D2 (prove each test as written, option 1), both "Agree with your pick". The short design approved ("looks right").
- Found while planning: the hub's clone has no Electron binary; the hub has run rounds 5–7 since WEEKLY was written (left for the Dec 27 re-plan); the existing junction test never reaches M09's line (§ 2, call 2); `node_modules` is 1.3 GB, longest relative path 139 characters, so the copy fits under the scratchpad.

### 2026-12-22 — PHASE: Implementation, Tasks 1–4

The user chose Native ("Lets start, Native"), at Opus · `high`. The four target files are unchanged since `9a8d70f`; the copy has 0 reparse points and its own `electron.exe`; each cut mutant file holds one planted bug.

| Bug | Ruling | Why it got past | Proof (runner, one bug per run, baseline passed first) |
|---|---|---|---|
| M18 | Real gap (unit) | The only `shape` test used synchronous kinds, so a missing `await` changed nothing | `killed` by the new `shape` test alone (1 failed, 69 passed) |
| M19 | Real gap | No test left out a declared argument; only extra ones were tested | `killed` by the new missing-argument test alone (1 failed, 69 passed) |
| M08 | Real gap | No test made `realpath` fail with anything but a missing entry on an entry inside a grant | `killed` by both new cases, `EACCES` and `ELOOP` (2 failed, 46 passed, 1 skipped) |
| M09 | Real gap | The junction test beside it resolves outside the root, so the root is never re-resolved (§ 2, call 2) | `killed` by the new test alone (1 failed, 47 passed, 1 skipped): `list()` held a second root |
| M05 | Real gap | The overlap test has two writes; the chain entry matters only for a third call made after the first finished | `killed` by the new test alone (1 failed, 24 passed): the third write was `done` while the second was held |
| M07 | Real gap | No test looked at `dirty` or the disk after a `putClip` on an already-cached file | `killed` by the new test alone (1 failed, 90 passed) |
| M13 | **Equivalent in outcome** (§ 2, call 3): no test | See below | Not run |

**M18's E2E run** (spec D1), `tests/e2e/security-ipc.test.js` in the copy: `killed`, by exactly "moving a file into a folder that was never granted is refused" (1 failed, 22 passed). So the push gate caught M18 before this task; the unit test now catches it at commit.

**M13, each non-success reply of `feature-cache-write-chunk`:**
- *"no open writer"*: unreachable from the store. The source and training saves share one IO lock (`FeatureCacheStore.acquireLock`; `ml-training.js` takes the same one), so nothing opens or closes the writer between a save's own calls; and with no writer, write-close refuses with the same words.
- *The `catch`, from `writeWithBackpressure`*: reachable (a full disk). It rejects only when the stream has failed or closed, and `endWriteStream` then rejects before the rename, so write-close deletes the tmp and answers `success: false`. Measured on the real stream functions with a write failing `ENOSPC` at the 1st, 2nd, 3rd and 4th file write: the close rejected every time, and resolved in the control run with no failure.
- *The `catch`, from `JSON.stringify`*: unreachable. The store sends strings, finite-length number arrays and numbers, in batches far below the string limit.
- *The guard's refusal* (`DEFAULT_REJECT`): unreachable alone. The argument's kind is `any`, and a refused sender is refused on write-close too (same frame, same check).

With the bug planted the store therefore still ends in the same `throw`, from write-close instead of the chunk, and the cache file is untouched. The code's comment overstates today's main: § 6.

**Changes from the plan's test code:** M09's control reads a real file in the root through the *stubbed* store, after the refusals (stronger than one through the plain store); M05 opens its gate before asserting, so a failure leaves no open handle in the temp folder; M08 uses `it.each`.

### 2026-12-22 — PHASE: Implementation, Task 5

- **Row 49 against the two entries**: both hold as written; each has a dated note in BACKLOG. Added by measurement on the real writer: a hard link at the target's name passes the link check, so an in-place write (target held open by a program that does not share delete) also changes the file's other name. With the rename succeeding, it does not. The ratings entry is wider than it says: the number of recovery tmps is uncapped too, and `readTournamentState` has the same two reads. No finding on the two entries is a live High or Critical hole: the in-place case needs a hard link planted on the same volume and a held-open target, and the size case is a crash that changes nothing on disk.
- **Two High claims outside the two entries probed**, since a live one would stop the task: the tournament apply's collision check (`fs.access`) does see a file denied to everyone, a dangling symlink and a dangling junction on Windows, so it does not overwrite them; `.svg` is not in `media-formats.js`. Neither holds. _(Review round 1: two more High claims, both missing size limits, were left unchecked and the entry did not say so. Both hold by reading: now on the tagged "Size cap on per-folder cache reads", graded Medium.)_
- **Filed**: 11 entries, not the plan's 10: the 8 survivors, rows 42 and 43, and one for the rest of row 49, whose other findings had no home.
- **AI Pro copies**: at Task 5 the skill's step was not live. It went live later the same day, before this group closed, so the seven copies (rows 42, 43, 49, 61, 76, 80, 87) were written then, trimmed of how the hub runs the tool because this repo is public.
- **Disclosure check**: the check as first written could not match a Windows path (review round 1). Corrected and run over the whole branch diff, with a planted path as the control: only the made-up fixture path in the file-reads copy and this plan's own lines about the pattern. The new lines name classes and components, no steps.

### 2026-12-22 — PHASE: Review, round 1 (PR #10, `/code-review high`)

Seven findings, all nits, each checked first-hand; all seven fixed.

- **Two more tests, for the same slip in two sibling queues** (finding 3): `ipc-guard.js`'s `inArrivalOrder` (`tests/module-ipc.test.js`) and `main/folder-files.js`'s `inOrder` (`tests/folder-files.test.js`). A call made after the first of two finished must stay behind the second.
- **M05's test no longer times the third write** (finding 5): it counts write starts while the second is held.
- **Proof**, in a fresh throwaway copy (`git archive`, inside the git-ignored plan workspace, removed after): with each queue's "still the tail" check dropped, one at a time, exactly the matching new test fails (1 of 138). With M05 planted and only the third write slowed by 600 ms, the old test passes and the new one fails.
- Records corrected: findings 1, 2, 4, 6 and 7, in this plan, BACKLOG and two `docs/ai-pro/` copies.

### 2026-12-22 — PHASE: Review, round 2 (PR #10, the reviewer's own read of the round 1 changes)

Round 1's answers all accepted; one new finding, a nit, fixed. The folder-files queue test held the second *call* to `rename`, so a brief lock on the first write's rename, which the writer retries, hung the test. It now counts finished renames. Proof in a throwaway copy: with one `EPERM` on the first rename, the round 1 version times out and the new one passes; with the queue's check dropped, it still fails.

### 2026-12-22 — PHASE: Review, round 3 (PR #10, the reviewer's own read of round 2's fix)

One finding, a nit, fixed: counting finished renames still hung when a lock outlasts all five of the writer's attempts, since the first write then goes in place with no finished rename. The test now tells the two writes apart by their tmp name, which a write keeps through its retries. Proof in a throwaway copy: with five `EPERM`s on the first write, the round 2 version times out; the new one passes with 0, 1 or 5 on the first write, 5 on the second, and 5 on both, and still fails with the queue's check dropped.

### 2026-12-22 — PHASE: Review, round 4, and the merge

No issues found, nothing held back; every response of round 3 confirmed or accepted. Merged with `--merge` as `bb3be1b` on the user's word; the branch is deleted, local and remote.

## 5. Key Discoveries

### Task 6's report: open entries exempt under rule 3 (2026-12-22)

All 504 open entries were read by title, and about 95 in full. **Tagged: 16** (14 live bugs, 2 verified missing tests).

| Entry | Section | Tag | Kind | SP | Note |
|---|---|---|---|---|---|
| The atomic writer's in-place fallback checks the target for a link, then opens it | 🟤 [2026-11-22] | security | live bug | unsized | Low; the hard-link case added today |
| `readBulkRatedFile` and its recovery read have no size cap | 🟤 [2026-11-14] | security | live bug | 1 | Medium; wider than first filed |
| Content reads: hand the canonical target to the handler | 🟤 [2026-10-19] | security | live bug | 1 | the accepted check-then-read race |
| `canonicalize`: refuse a dangling link leaf | 🟤 [2026-10-19] | security | live bug | 1 |  |
| Deny device permission requests by default | 🟤 [2026-10-11] | security | live bug | 1 | needs code already running in the page |
| Size cap on per-folder cache reads | 🟤 [2026-10-11] | security | live bug | 3 | widened in review round 1 to the feature-cache and raw media reads; its ratings half is the ratings-read entry above: size them together |
| Don't `realpath` an arbitrary renderer string before containment | 🟤 [2026-10-11] | security | live bug | 1 | needs code already running in the page |
| A failed `releaseEngine` write is only logged | 🟤 [2026-11-22] | data-loss | live bug | unsized | tournament picks |
| Two spellings of one folder get two tournament write chains | 🟤 [2026-11-22] | data-loss | live bug | unsized | the last tournament pick |
| The quit's wait reads `_fileOpInFlight`, which misses work and over-reports | 🟤 [2026-11-03] | data-loss | live bug | unsized | rating labels; the unheld flag confirmed in the code, the loss not reproduced |
| File actions are not refused during the save at quit | 🟤 [2026-11-03] | data-loss | live bug | unsized | a rating made while the app closes; confirmed by reading |
| A ratings save fails while another program blocks writing to `.bulk_rated.json` | 🟤 [2026-10-25] | data-loss | live bug | 1 | ratings; 1 for the retry, 3 for the fallback copy |
| A `stale` refusal of a flush on leave is logged only, and so is an explained refusal right before a folder switch | 🟤 [2026-10-22] | data-loss | live bug | 3 | cached features, which can be rebuilt |
| Training writes send no basis, so main does not check them for staleness | 🟤 [2026-10-22] | data-loss | live bug | 1 | cached features, which can be rebuilt |
| Strengthen weak grant and cache tests | 🟤 [2026-10-11] | security | missing test | 1 | verified today: grant saves with no queue pass the tests, 3 runs of 3 |
| `atomic-write.js`'s sweep and close paths are unpinned | 🟤 [2026-10-25] | data-loss | missing test | 1 | XS; verified today: two planted faults in the sweep pass all 25 tests; a control fails 19 |

SP comes from each entry's Effort line (S = 1, M = 3, L = 5; XS counted as 1).

| | Entries | Sized SP | Unsized |
|---|---|---|---|
| Live bugs, security | 7 | 8 | 1 |
| Live bugs, data loss | 7 | 5 | 4 |
| Missing tests | 2 | 2 | 0 |
| **Total** | **16** | **15** | **5** |

_Sized later (2026-12-22, after the closeout): the five unsized entries come to 11 SP, so the total is 26 SP; see the dated notes on them in BACKLOG, and WEEKLY.md's re-plan bullet._

None is graded High by G1; the hub's review rates the missing size limits High. Most of the others need another program holding a file, a planted link, or a close at the wrong moment.

**In the class if real, but unverified, so not tagged:**
- 🟤 [2026-12-22] "No test that a module's write for an ended visit is refused while another visit is live" (data loss)
- 🟤 [2026-12-22] "No test that a cached entry is stale when only its size or only its mtime differs" (data loss: stale features)
- 🟤 [2026-12-22] "No test that the migration dump's size cap counts all entries together" (security)
- 🟤 [2026-12-22] "No test that the module manifest's cap counts bytes, not characters" (security)
- 🟤 [2026-12-22] "Main's file reads and writes: the rest of Gemini's review, unchecked" (both)
- 🟤 [2026-12-22] "Compare mode moves and rendering: Gemini's review, unchecked" (data loss; 8 findings rated High, among them a move or rating acting on a file not yet shown)
- "An OS shutdown (`session-end`) was not checked against the quit's saves" (data loss, unmeasured)
- "The write inversion's root is main's guard order" (data loss, latent in other callers)

**Close calls, left untagged:**
- "An undo entry whose restore keeps failing blocks everything beneath it": undo is lost, but the files stay where they were moved.
- "Grant store robustness": an unreadable store is overwritten on the next grant. The cost is picking the folders again.
- "Persist the like-or-skip set per folder…": skips are session-only by design, so this is a feature.
- "Tournament engine re-key after a suffixed special-move undo": the file leaves the tournament, but is not lost.
- "`ml-training.js` still reads a chunk without the binary buffers…": reachable only if two of the app's own files disagree.
- The two `preload.js` guard gaps, the secret-scan and profile-path checks, and the lint-guard additions: they guard the development process, not the app's users.
- "The owner-ruled refusal (`956388d`) merged without the reviewer's check…": an owed review, not a known bug.

**Already fixed, still open in BACKLOG (reap or check off at the re-plan):**
- "A failed secondary move in `moveComparePair` leaves the primary as a phantom": the first file now leaves the list with its undo entry.
- "`removeFailedFile(index)` is unguarded and index-based": the toast now goes through `_removeFailedFileByPath`.
- "Loading another folder while a file op holds the flag": `loadFolder` refuses.
- "Handle partial failure in compare-pair undo": each file of a pair is restored on its own (`CompareQueue.planLoneUndo`).
- "`handleCancel` Branch 3 (single-mode compare-pair undo) has no dedicated unit test": `tests/media-viewer-utils.test.js` has one.
- "Broaden check-secrets unit coverage…": the match, multi-file and binary cases all have tests.

## 6. Future Improvements

_Extracted at the closeout, 2026-12-22; each item ends with where it went._

- **Two comments overstate what main does after a failed chunk** (found by M13's ruling). `feature-cache-store.js` (`_save`, above `writeClose`) and `ml-training.js` (the vector-cache save) say that closing after a failed `write-chunk` would commit a truncated file. Main's write-close refuses a failed stream and deletes the tmp, so it would not. Throwing early is still right; only the stated reason is stale. Comment-only. → BACKLOG 🟤 `### [2026-12-22] From: G1 closeout`.
- **Housekeeping**: the untracked `docs/planning/plans/2026-12-09_g1-e2e-side-by-side.md` differs from its archived copy, and the local branch `g1-e2e-side-by-side` still exists after its merge. Left untouched; the user decides. → Not filed: it is on one machine, not in the repository. Raised with the user at the closeout.
- **Later hub rounds are waiting**: rows 88, 106, 107 and 111 (planted-bug rounds 5–8) are kept in the hub's 2026-12-18 top-up and not picked up here (a non-goal of the design). For the Dec 27 re-plan. → WEEKLY.md, § Parallel Work, the Dec 27 re-plan bullet, with § 5's report.
- **Remove the throwaway test copy** (Task 7, Step 2; about 1.3 GB). `g1-copy`, `g1-mutants`, `g1-runs` and `probe` are still in that session's scratch folder under the system Temp folder. Count its junctions first (`Get-ChildItem <folder> -Recurse -Force -Attributes ReparsePoint`, expected 0), since a recursive delete can follow one into the real checkout. → Not filed: it is on one machine, not in the repository. Raised with the user at the closeout.

## 7. Testing

### Test Plan

Each new test: passes on unchanged code (`npx vitest run <test>`), and its runner run reads `killed`. Then the full unit suite, lint and the format check. E2E: only M18's run in the copy; the push gate is expected to print `SKIP` (tests and docs only).

### Test Results

2026-12-22, on `0644be3`:

- Unit suite: 92 files, 3,968 passed, 1 skipped. Lint: 0 errors, 2 warnings, none in a file this branch changes. Format check: clean.
- Runner: M18, M19, M08, M09, M05 and M07 each caught by their new test and by nothing else in the unit suite; M13 ruled equivalent (§ 4).
- E2E: one run in the copy with M18 planted (1 failed, 22 passed: the catch). Not run on the branch: no app file changed, and the push gate prints `SKIP` for the range.
- Clean-up: the kept E2E test profile is removed. **Not removed**: the throwaway copy and its runner folders, because the session's scratch folder was closed to further use before this step. They sit in the system Temp folder.

Review round 1 (2026-12-22): 92 files, 3,970 passed, 1 skipped (+2 tests); lint, format and docs-index checks as above. E2E again not run: no app file changed.
