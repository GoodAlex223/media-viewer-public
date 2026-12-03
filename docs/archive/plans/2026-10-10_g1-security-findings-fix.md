# G1. High Security Findings Fix — Plan (public stub)

**Task Reference**: [WEEKLY.md](../../planning/WEEKLY.md) § G1 (🟤, 5 SP → ~6.5 SP); [TODO.md](../../planning/TODO.md) 🔴 [2026-10-08] "Fix the High security findings from the `claude-security` scan"; [BACKLOG.md](../../planning/BACKLOG.md) 🟤 `[2026-10-08] From: G4 trial batch` (three High stubs, one Medium, one Low)
**Created**: 2026-10-10
**Status**: **Complete**: merged 2026-10-11 via [PR #78](https://github.com/GoodAlex223/media-viewer/pull/78) (merge `a7b402a`)
**Branch**: `g1-security-findings-fix` (from `main` @ `61e7870`); deleted remote and local after the merge

> **Disclosure.** This repo is public and the findings are unfixed, so this plan stays at stub level: finding IDs, components, vulnerability classes. The design spec and the detailed implementation plan are kept **local** until merge, in the self-ignored scan report folder (user decision 2026-10-10). At the post-merge closeout the spec moves to `docs/superpowers/specs/` and is indexed in `docs/README.md`.
>
> **Published 2026-10-11, after the merge:** the full write-up is on [PR #78](https://github.com/GoodAlex223/media-viewer/pull/78#issuecomment-6111546302), the spec is at [`docs/superpowers/specs/2026-10-10-g1-security-findings-fix-design.md`](../../superpowers/specs/2026-10-10-g1-security-findings-fix-design.md), and the execution rulings are below. The one open residual (I1) stays at stub level.

## Goal

Close the 2026-10-08 scan's three High findings (F1/F3, F4: renderer, CWE-79; F2: main-process file IPC, CWE-862), its Medium (F5: renderer, CWE-79) and its Low (F6/F7: tournament apply, CWE-22). Acceptance:

- each confirmed finding has a test that fails on `main` first
- `/claude-security` _Scan changes_ on the fix diff comes back clean for these sites (trial leg 2, started by the user)

## Approach

- The renderer builds the affected UI from DOM nodes instead of parsing HTML.
- The main process authorizes every path its file IPC acts on, against folders the user picked in its own dialog.
- Tournament-apply destinations are confined to the folder.
- Defense in depth: a Content-Security-Policy, a navigation lock, a sender-frame check on IPC, and a lint guard against interpolated HTML.
- Folders saved before the fix are re-confirmed once through the existing folder pickers.

**Route change (2026-10-10, user decision):** writing the detailed implementation plan in-session was stopped by the session's safety filter. Patches were drafted with `/claude-security` → suggest patches instead. It produced patches for F1, F4, F5, F6 and F7 and declined F2 and F3. F1 supersedes F4, F5 and F3, and F7 is chosen over its duplicate F6. F2 is built from the parts of the local plan that survived.

## Tasks

- [x] **A. Renderer sink set (F1/F3, F4, F5)** — `claude-security` patch F1, with its test probe made inert. `7f2b90c`
- [x] **B. Tournament-apply input check (F6/F7)** — `claude-security` patch F7. `3d98c20`
- [x] **1. Folder grant store** (new main-process module, unit-tested). `f46104a`
- [x] **2. IPC registration guard** (new main-process module, unit-tested). `d944c7c`
- [x] **3. E2E grant plumbing + RED tests** for the findings, committed under `test.fail` markers. `0297c3b`
- [x] **4. File IPC authorization (F2)** — `main.js`, `preload.js` (security review applies), renderer callers. `0b0fc85`
- [x] **5. Tournament-apply confinement, completed (F6/F7)**, including a link check found by the patch review. `516840e`
- [x] **9. Re-pick flow** for like/dislike/special folders saved before the fix:
  - checked against main at startup, with one notice and a hint in the button tooltips
  - moves and the AI sort refused up front, before any media is torn down
  - re-confirmed through the existing Settings → Browse buttons
- [x] **6. Saved-state validation:**
  - A saved tournament that fails validation is treated as absent: a notice, then a fresh start.
  - Legacy saves still resume.
- [x] **7. Remaining renderer sinks + lint guard:**
  - The last UI built from HTML strings (one dialog, three internal-value sites) no longer parses any value.
  - A lint rule bans built strings reaching the HTML parser in renderer code.
  - A second lint rule bans IPC registration in the main process that bypasses the guard.
  - A test proves both rules fire.
- [x] **8. Content-Security-Policy, navigation lock, media-tool protocol pin:**
  - **Policy:** each directive was measured by an E2E walk of the main flows, which asserts zero violations and that each flow actually ran.
  - **Violation logging:** every violation reaches the session log.
  - **Navigation:** the window can't navigate away or open new windows.
  - **ffmpeg/ffprobe:** restricted to local files.
- [x] **Fresh whole-branch review:**
  - Verdict "with fixes": no Critical findings, one Important.
  - **Fix pass 2:** a test for the real grant site, the re-check race, and the residual note.
  - **Fix pass 3 (the user has both setups):** symlinked media keeps working, and a folder on an absent drive reads as unreachable, not as needing re-confirmation.
  - Each fix has a test that failed first.
- [x] **Commit security review (background):** two path-authorization findings on the newest commit.
  - Investigated by measurement. One was real and predates that commit: a case-handling mismatch in containment.
  - It's fixed at every site, with tests that failed first.
- [x] **User's _Scan changes_ (trial leg 2):**
  - It covered the branch through its first 15 commits: no findings, verified, run at `high` because `max` is retired.
  - The three later commits weren't covered.
  - A path-authorization issue found and fixed afterwards lay inside its range. That's recorded for the trial's evaluation.
- [x] **Deep review (user's whole-branch `/code-review`):** 15 findings. The user chose to fix all of them in G1, including two pre-existing ones. The scope is now ~2.7× the estimate, which the user accepted.
- [x] **10. Deep-review fix pass**, in three code commits plus docs:
  - **Main-process checks:** grant handling, move safety, the tier-folder check.
  - **Renderer:** re-confirm flow and move ordering.
  - **Tournament state:** checks at the load boundary only, plus membership checks.
  - Each fix has a test that failed first.
- [x] **Manual real-folder session (user, 2026-10-11):** passed.
- [x] **_Scan changes_ re-run at the frozen head:** covered all 24 commits through the final code commit. No findings, verified. A clean pass, not a clearance: the first run's range held a path-authorization issue that was found and fixed afterwards.
- [x] **PR #78:**
  - **Body:** stub level.
  - **Round 1:** 6 issues, all below 80, posted because they were confirmed real. Fixed in `a45e14b`.
  - **Close-out round 1:** 2 minor follow-ups, fixed in `8b2fe64`. The guard was tightened rather than the comment reworded.
  - **Final close-out:** no issues found.
  - **Merged:** 2026-10-11, `a7b402a`, as a merge commit.

## Progress Log

- **2026-10-10** — Branch created. Design brainstormed and the spec approved section by section (kept local). Writing the detailed plan was interrupted after Task 5; the route changed to `claude-security` patch mode (above). Patch review: apply F1 and F7, skip F4, F5 and F6 as superseded, and build F2 from the local plan's Tasks 1–5.
- **2026-10-10** — Patches F1 and F7 applied, and Tasks 1–5 executed inline (TDD).
  - **Failing-first evidence:**
    - F1's unit tests fail 4/4 on the unfixed renderer.
    - Every finding-level E2E fails at its own assertion before its fix: checked on marker-stripped copies, or by reverting the fix.
    - A link-check E2E, added during Task 5, failed before the check existed.
  - **Results:** unit 998/998. Full E2E 107 passed / 4 skipped (the opt-in visual-evidence tests), with the IPC guard live.
  - **Known gap until the re-pick task lands:** like/dislike/special folders saved before this branch aren't granted. They work again after one re-pick through Settings → Browse.
  - **Closeout note:** removing the generic bridge passthrough closes two older BACKLOG entries about it.
  - **Next:** a fresh-context review of the branch so far.
- **2026-10-11** — The fresh-context review (range `61e7870..516840e`) returned **No**: 1 Critical, 4 Important, 7 Minor.
  - **Critical, held for the re-pick task:** the missing re-pick flow. It blocks merge; the re-pick task must refuse before any media teardown.
  - **The 4 Important findings,** all in the new authorization layer, are fixed in `e5e65c0`, each with a test that failed first.
  - **The Minor findings** are deferred to the closeout extract.
  - **After the fix pass:** unit 1006 passed, 1 skipped (a POSIX-only case). Full E2E 111 passed / 4 skipped.
- **2026-10-11** — Task 9 (re-pick flow) done. This closes the review's Critical finding and the known gap above.
  - **Failing-first evidence:**
    - 8 new E2E tests failed at their own assertions on the unfixed renderer.
    - The new unit tests failed first.
    - A mutation that moved the check after the media teardown made the two "nothing torn down" assertions fail.
  - **Beyond the spec:** saved folders are re-checked after each folder load, because a folder's grant also covers any saved folder inside it.
  - **Results:** unit 1021 passed, 1 skipped. Full E2E 119 passed / 4 skipped.
- **2026-10-11** — Task 6 (saved-state validation) done.
  - **Failing-first evidence:**
    - The new unit tests failed first.
    - A validator that accepts everything makes every reject case fail.
  - **Property test:** every state reached in seeded random tournaments validates.
  - **Compatibility:** the version-1 save format was checked against the last commit that wrote it.
  - **Results:** unit 1071 passed, 1 skipped. Tournament and security E2E 36/36.
  - **Cache trace (spec):** the three per-folder caches were followed from read to every consumer.
    - No HTML or path exposure.
    - One cache's values are now checked at load. A malformed entry is recomputed (test failed first).
    - Two defense-in-depth residuals go to the closeout extract.
- **2026-10-11** — Task 7 (remaining sinks + lint guard) done.
  - **Failing-first evidence:** the lint test failed on every case it must flag, while its allow cases passed.
  - **Conversion:** ESLint then flagged exactly the remaining sites, and 0 after the conversion.
  - **Results:** unit 1149 passed, 1 skipped. Full E2E 118 passed, 4 skipped, 1 known flake (an existing tournament test passed 8/8 on repeat; filed for the extract).
- **2026-10-11** — Task 8 (CSP, navigation lock, media-tool pin) done.
  - **Failing-first evidence:** each new test failed first.
  - **Policy measurement:** directives were removed one at a time and the walk caught each one that mattered. Two directives the draft carried proved unnecessary and were dropped.
  - **Remaining markers:** none of the RED-until-fixed markers remain.
- **2026-10-11** — Task 10 (deep-review fix pass) done.
  - **Commits:** groups A (`22d9380`), B (`7257eb0`), C and D.
  - **Failing-first evidence:** the new tests failed first, including end-to-end ones in a real case-sensitive folder.
  - **Property test:** it now also checks the new membership rules on every reachable tournament state.
  - **Results:** unit 1215 passed, 1 skipped. Full E2E 131 passed, 4 skipped (before group C); tournament E2E 24/24.

## Key Discoveries

- **JS `toLowerCase()` is not NTFS's name equality.**
  - U+212A KELVIN SIGN lowercases to `k`, yet NTFS keeps `\u212Aeys` and `keys` as separate folders (measured).
  - A case-folded containment check therefore admitted a look-alike sibling.
  - Compare `realpath` outputs exactly; where a fold is needed, fold ASCII only.
- **In a `file://` Electron page, CSP `'self'` matches every `file:` URL.** `script-src` and `connect-src` don't confine the page to the app folder or to granted folders (residual I1).
- **Chromium's frame URL and Node's `pathToFileURL` disagree on `~ [ ] %`.** Comparing them as text refused every IPC from an app path such as the checkout's 8.3 alias. Compare decoded paths.
- **Native `realpath` has quirks.** It resolves a mapped or subst drive to its target, and fails with EISDIR or UNKNOWN on some virtual volumes. Grant status therefore keeps the spelling each folder was picked under, and canonicalization falls back to Node's JS `realpath`.
- **A clean `claude-security` Scan changes is not a clearance.** The first run's range held the case-fold bypass above and reported nothing.

- Drag-and-drop folder loading has been dead since Electron 32: the renderer reads `File.path`, which Electron removed in favour of `webUtils.getPathForFile`. The installed version is 39.1.2. To be filed in BACKLOG 🟤 at closeout.

## Future Improvements

- Revive drag-and-drop folder loading through `webUtils.getPathForFile` in the preload, granting the dropped folder in main. Never trust a path the renderer supplies.
- A grant-store eviction policy and a "forget folder" action (relevant to WEEKLY G4, recently opened folders).

## Residuals (extracted 2026-10-11: BACKLOG 🟤 `[2026-10-11] From: G1 closeout`; I1 to TODO)

Recorded 2026-10-11 from the whole-branch review and the task ledger. Details are in the local spec § 10/§ 12 and the ledger; they go public after merge.

- **Page-side file loads are not yet confined to granted folders** (review I1, Important; not a regression). Closing this needs a protocol-level design. **User decision 2026-10-11:** a follow-up task before G4 builds on the grant model. The design must also decide the symlinked-media question for page-side loads (see the M-a fix).
- The lint guard should gain three more HTML-parsing APIs (review M-e). None is used today.
- CSP violations raised in the page head before the renderer loads aren't logged in production (review M-f). The walk catches them in tests.
- Deny device permission requests by default (review, declined-to-judge). Measure clipboard use first.
- Per-folder cache reads have no size cap (cache trace).
- Tournament engine re-key (PR #78 close-out A). Undoing a tournament special move under a suffixed name, because a same-named file appeared in the source folder mid-tournament, puts the file back in the list, but the engine keeps the old name, so the file doesn't rejoin the tournament.
- The move handler should get the spec's one-line containment re-check on the joined target, as defense in depth (review M-g). It's redundant today: the file-name check already refuses separators and dot segments.
- Flaky tests: the secret-scan test's 5 s timeout under load; the tournament undo E2E when the undecodable test video lands in the first pair.
- **Deep-review low items** (one group), all low severity:
  - the re-confirm hint on the overlay-bar buttons
  - the E2E helper's localStorage clear outside its close race
  - an optional argument's null default
  - CLAUDE.md's Lucide recipe vs the CSP pin
  - an E2E helper duplication
  - a temp file left by a failed grant save
  - grants never shrink
  - a slow synchronous check at very large folders
  - a double path lookup for linked media
  - copy-pasted re-pick handlers
  - leftover cache-write blocks
  - an unreachable loop
  - stale ESLint file lists

## Rulings made during execution (published after merge)

The executor's ledger (`.superpowers/sdd/…/progress.md`, git-ignored) recorded every ruling with the cost if it was wrong. The consequential ones:

- **Re-pick.**
  - The startup notice is a 5 s `warning`, not a 2 s `info`; a startup toast is missed otherwise.
  - Saved folders are re-checked after each folder load, which the spec didn't ask for: a folder's grant also covers saved folders inside it.
  - Marked buttons stay enabled, and a click explains the refusal.
- **Saved-state validation.**
  - `createdAt`, the top-level `options` and `playedPairs` are validated too.
  - `isLoadableState` lets any error other than a validation failure propagate. Otherwise a validator bug could silently discard a legitimate save, which the next persist would then overwrite.
  - *Cost if wrong:* a hand-edited save starts fresh.
- **Sinks.** Static templates plus `textContent`, rather than full `createElement` rebuilds. Same safety property, unchanged markup.
- **Lint guard.** Applied to renderer blocks 2a, 2b, 2c and 3b. The bare-`ipcMain` rule lives in its own `main.js`-only object, so `ipc-guard.js` can still register handlers.
- **CSP.** The final policy is the draft minus `worker-src blob:` and `connect-src file:`, both measured unnecessary by the walk. In a `file://` page, `'self'` matches every `file:` URL, which is the open residual I1.
- **ffmpeg/ffprobe.** `-protocol_whitelist file` is pinned by source text (one wrapper, no bypassing call). No behavioural test can tell it apart, because the build's nested default already refuses `http`.
- **Hash-cache hang.** Fixed in G1, although the spec's rule fixes only HTML sinks and paths. It's the same untrusted-folder-file class, and a one-line fix.
- **Containment.**
  - Exact comparison of canonical paths.
  - Roots are re-resolved on a miss (#12). A new spelling is adopted only if it is the old one up to ASCII case, so a junction swap or a look-alike can't move a root.
  - *Cost if wrong:* a non-ASCII case rename, e.g. `Ä` → `ä`, still revokes a grant until the folder is re-picked.
- **Symlinked media (M-a, user: fix before merge).**
  - Entry operations are authorized by the folder that holds the entry.
  - Content reads follow a link only to a media file.
  - Content reads inside a grant need a media file name too (PR #78 close-out B).
  - *Cost if wrong:* a future content-read caller of a non-media file is refused (fails closed).
- **Absent drives (M-b, #6).** `status()` reports `unreachable` from the canonical root or the spelling it was picked under. A refused press re-checks in the background.
- **Move ordering (#7).** Every move checks its folders before any media is torn down, so a refused or declined move leaves the media on screen. The pair move checks both folders before either file moves.
- **Same-folder moves (PR #78 review).** Identity is the real parent folder plus device and inode (bigint), not a name comparison.
- **Undo after a suffixed restore.** The history entry follows the file. The tournament leg re-points it only after the stack check. The engine re-key is a residual.
- **Tests.** Comment-only fixes carry no test. Two old contracts were updated: decoded-path URL identity, and the batch kind.

## Deferred minors from the first whole-branch review (extracted at closeout)

- **M1.** The grant store overwrites a newer-version or unreadable store; logs its load reason at `info`; never retries a rename on EPERM/EBUSY.
- **M3.** `write-folder-cache` is a plain write, not atomic, which preserves the old behaviour.
- **M4.** Weak tests: the concurrent-grant serialization test, and the folder-argument contract of the feature-cache open calls.
- **M5.** `realpath` runs on any absolute string from the renderer before containment. A UNC path means outbound SMB. Defense in depth.
- **M7.** `isPlainBasename` refuses a backslash on every platform, so a Linux or macOS name containing `\` can't be moved.
- **Not carried:** M2 (a failed grant looked like Cancel) is fixed by #4's message box, and M6 (records lagging) is done.
