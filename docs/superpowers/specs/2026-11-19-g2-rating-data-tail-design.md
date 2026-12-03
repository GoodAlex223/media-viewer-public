# G2: the rating-data tail

**Status**: Approved by the user 2026-11-19 ("looks right"). The behaviour of all six members was played back and confirmed in the brainstorm: member 1 on 2026-11-18 ("yes, looks right"), members 2–6 on 2026-11-19 ("looks right"). A builder check then raised three questions, and the user took all three recommendations on 2026-11-19 ("Agree with recommendations"):
- a labelled file that breaks later keeps its label (§ 3.1);
- the toast's Remove during a render is folded into member 2 (§ 3.2);
- no separate task to cut lines from `media-viewer.js`, but ask with the number if it ends over the ceiling (§ 2).

Everything else about *how* is my call, and is listed in § 5 for checking.
**Branch**: `g2-rating-data-tail`, cut from `main` at `ca28267`.
**Scheduled**: [WEEKLY.md](../../planning/WEEKLY.md) G2 (Nov 23–27, Cleanup Week #6, the week's 🏆, 7 SP). The plan is written Thu–Fri Nov 19–20 as prep.
**Origin**: six 🟤 BACKLOG entries, held back by the reviews of PR #95 (rating safety) and PR #102 (compare special move), cited by title:

| Member | BACKLOG entry (title) | Filed |
|---|---|---|
| 1 | A bulk label is erased on disk by removals that are not ratings | [2026-11-03] G3 closeout |
| 2 | A render in flight when a direct `loadFolder` swaps the list can paint a stale file | [2026-11-03] G3 closeout |
| 3 | A pair undo whose second restore fails wedges its first entry | [2026-11-03] G3 closeout |
| 4 | The single-mode pair undo groups any two `compareMode` entries, a special move's included | [2026-11-17] G2 closeout |
| 5 | `_undoSkipBatch` trusts the order generation alone | [2026-11-17] G2 closeout |
| 6 | A final tournament pick just before a folder switch never reaches disk | [2026-11-03] G3 closeout |

---

## 1. Intent

ROADMAP principle 2 is "No data loss". This app exists to keep two things: where the user's files live, and how they rated them. Bulk labels (`.bulk_rated.json`) exist nowhere else. Each member below can leave a file, a label or a pick in the wrong place, or leave the screen showing a file other than the one a key press acts on. All six were found by code reading or by injected failures in review, and none has been seen by the user. So each one is **shown failing on `main` before it is fixed** (§ 3). A member that won't reproduce is recorded with what was tried, and is not fixed blind.

**Success** is all of:

- each member's reproduction fails on `main` and passes on the branch, or is recorded as not reproduced (§ 3);
- the reproductions check **where each file is on disk and what `.bulk_rated.json` and `.tournament_state.json` hold**, not only the in-memory list;
- the unit and E2E suites pass;
- `media-viewer.js` ends no longer than its ceiling (§ 2), or the user has approved a raise first.

**Non-goals**: a new undo model; following a label to a file moved outside the app; any change to the `.bulk_rated.json` format.

**Anti-goals**:

- erasing a label for a file that is still in its folder;
- a key press that acts on a file other than the one on screen;
- a folder switch that freezes on an offline drive;
- an undo stack that can never move past an entry.

---

## 2. Constraints

- **Line ratchet.** `media-viewer.js` is at **11,569 lines, exactly its ceiling** (`scripts/renderer-line-ceiling.txt`).
  - New logic goes into the pure modules where it fits: `compare-queue.js` (pair-undo planning), `like-or-skip.js` (batch reinsertion), `tournament.js` (the engine's release).
  - The two near-identical pair-undo branches of `handleCancel` are merged.
  - **The user's ruling (2026-11-19)**: no separate task to cut unrelated code. If the measured net is still above the ceiling at the end, the user is asked with the exact number before the push. A raise is never made without that approval (WEEKLY G2 and the standing rule).
  - The builder check guessed +20 to +50 lines, unmeasured.
- **Shared files this week.** G1 changes `tests/e2e/helpers/electron-app.js` (hidden windows, then a profile per launch) and may change `CLAUDE.md`. G2 merges `main` before its last push. G3 audits `CLAUDE.md` after G1 and G2 merge.
- **Guards already in force** (see `CLAUDE.md` § Async Patterns): `_fileOpInFlight`, `_folderLoadInFlight`, and "no guarded method may call another". Each fix stays inside them and adds no new caller of one guarded method from another.
- **Review**: thorough, `xhigh`, in a separate session, asked first (WEEKLY G2).

---

## 3. Design

### 3.1 Member 1: a label stays unless the file left

**User's ruling (2026-11-18)**: a label is kept unless we know the file has left the folder.

Today two paths erase a label for a file that is still there:

- **The load prune.** Main's listing (`listMediaEntries`, `feature-cache-ledger.js`) leaves out any media name whose `stat` fails and only logs it through `onSkip`. `loadBulkRatedFile` then treats every name it doesn't find in `mediaFiles` as gone, and prunes and saves.
- **Removals that are not moves.** `removeFileFromList` deletes the label and saves it (`media-viewer.js` ~1431) for every caller. The non-move callers are:
  - the load-error toast's Remove (`_removeFailedFileByPath` → `removeFailedFile`);
  - compare mode's missing-file and decode-failure removals (~4047–4149);
  - the tournament skip (`_skipFailedTournamentFile`, ~6376).

**The rule.** Only two things remove a label:

1. **A move made by the app**, such as a rating, a special move or the skip batch. These remove the label as they do today, and undo gives it back through `bulkBucket`.
2. **A load whose listing does not contain the name at all**, meaning `readdir` didn't return it.

**How:**

- **Main** reports the names that `readdir` listed with a media extension but whose `stat` failed. The `load-folder` reply carries them, say as `statFailed: [names]`. A name whose `stat` succeeds but is not a file (a folder named `x.jpg`) counts as gone.
- **The renderer** keeps a second map of **held labels** (name → bucket) beside `bulkRated`:
  - At load, a label for a listed file goes into `bulkRated`. A label for a `statFailed` name is held. Any other label is pruned, and the file is saved as today.
  - A removal that is not a move moves the label from `bulkRated` to held. This needs **no save**, because the file's contents don't change.
  - `saveBulkRatedFile` writes `bulkRated` and held together. Held labels are reset on every folder load.
- **`removeFileFromList` keeps the label by default, and the move sites opt in to drop it.** The four move sites are `moveCurrentFile`, `moveToSpecialFolder`, `dislikeSkippedFiles` and `moveComparePair`. With this default, a removal site added later loses nothing: at worst it holds a label for a file that has left, and the next load prunes it.
- **Nothing that reads labels sees held ones.** That covers training (`getBulkRatedContext`, `_resolveBulkRatedFiles`), the compare buttons and the pair keys. Training is unchanged **within the session**: today those files lose their label and their features together. At the next load a held file whose `stat` succeeds is listed again, and its label returns to `bulkRated`.
- **Undoing a bulk rating** whose file has since been removed from the list clears or restores the held label, as it does an active one (builder check, settled by me).

**Accepted trade-offs**:

- A file that stays unreadable for good keeps its label in the file for good.
- **The user's ruling, 2026-11-19 ("Agree with recommendations"), on the builder check's first question:** a labelled file that breaks after it was rated keeps its label. From the next load on, AI training counts it as a failed row. Under the 2026-09-10 rule, any failed row keeps the model out of the cache, so every AI sort of that folder retrains until the file is fixed or deleted. G3 measured that on the user's real folders: about 86–120 s retrained, against 5.9 s for a repeat sort with the model cached.
  - **Why accept it:** a label only exists on a file that displayed when it was rated. The label can't be recreated, while the slowdown only costs time.
  - **The general fix** is BACKLOG's "Remember a stable decode failure, so an undecodable training file stops blocking the model cache". The plan adds a dated note there (§ 7).

### 3.2 Member 2: a folder switch mid-render ends on the new folder's file

**Behaviour the user confirmed**: if an image is still being drawn when the folder changes, the new folder's file ends up on screen, and no press acts on a file that isn't shown.

**Today:**

1. `showSingleMedia` picks its `file` and then awaits `decodeJxl` (frame 0 is bounded at 15 s; the file read before it is not).
2. A `loadFolder` in that window swaps `mediaFiles`. Its own `showMedia()` returns early on `isLoading`, so nothing renders the new list.
3. The old render then draws the old folder's file.
4. Once `_folderLoadInFlight` drops, a Like moves `mediaFiles[0]` of the new folder, a file the user never saw.

The same gap exists wherever a render resumes after a wait: a plain image's `load`, a video's ready event, and compare mode's per-side decodes and existence check. The JXL decode is the widest window. The tournament Apply reload reaches it through `loadFolder` (~6667).

**My call on the mechanism** (refined while planning, 2026-11-19; the behaviour is the one approved):

- **A render takes a ticket** when it starts (`showSingleMedia`, `showCompareMedia`).
- **The ticket is revoked** wherever the list can change under a render:
  - in `_onOrderChanged`, which every reassignment of `mediaFiles` calls (`tests/like-or-skip-glue.test.js` keeps that list complete);
  - at the top of `_switchToFolderNow`, before its own cleanup wait.
- **At each point where a render resumes after a wait**, a render whose ticket was revoked stops and draws nothing:
  - If no newer render has taken over, it also clears the render flags and hides the spinner, so a revoked render can never strand them.
  - If a newer render has taken over, it touches nothing.
- **`loadFolder` always draws the new list itself.** Just before its own `showMedia()`, if a revoked render is still in flight (no ticket, flags still set), it cleans up that render's element and clears the flags, then draws.

**Why not the first version.** The approved version had a stale render hand over to a fresh `showMedia()`. That cannot be ordered safely against `loadFolder`: a hand-over during the load's awaits would render before the load switches to single mode, while no hand-over at all would leave nothing drawn once the load's own `showMedia()` had returned early.

**Why not a wait.** Having `loadFolder` only wait for render idle before drawing is rejected as partial. Every other order change uses that pattern, but a render has no overall bound (the file read before a decode has none), so a capped wait still leaves a late render free to paint afterwards.

**For the plan:**

- **Phase 0 trace.** List every resume point in `showSingleMedia`, `showCompareMedia` and the tournament pass (`_renderTournamentPairOnce`, which runs under its single-flight owner and must never await a render). Then check every `this.mediaFiles =` site in the glue test's list that can run during a render.
- **Render paths without a reachable gap.** A path whose gap can't be reached gets a sentence in the plan, not a check.

**Folded in: the toast's Remove during a render.**

- **Origin:** the builder check. The user ruled on 2026-11-19 ("Agree with recommendations") to fold it in, at about 0.25 SP.
- **The gap:** `_removeFailedFileByPath` refuses during a file action or a folder load, but not while a render runs. A list change it makes doesn't bump `_orderGeneration`, so the check above can't see it.
- **Sequence:**
  1. File *i* fails to load, and its error toast stays up.
  2. Next starts rendering *i+1*.
  3. Remove on *i*'s toast splices the list. `removeFileFromList` clamps the cursor but never shifts it, so the cursor now names *i+2*.
  4. `showMedia()` returns early on `isLoading`.
  5. The old render draws *i+1*.
  6. Like moves *i+2*, a file the user never saw.
- **Fix:** Remove refuses while `isLoading || mediaNavigationInProgress`. It shows a short info notice ("wait for the file to finish loading"), and the toast stays so the user can click again.
- **Sweep:** the plan checks for any other entry point that changes the list in place during a render. One that it finds is reported, not folded in unasked.

### 3.3 Member 3: an undo keeps what came back

**Behaviour the user confirmed**: if one file of a pair comes back and the other doesn't, the one that came back is put back in the list. Only the failed one stays on the undo stack, and the message says which.

**Today:** both pair branches of `handleCancel` (compare ~5324, single ~5358) restore the first entry, then the second.

- If the second restore throws, the `catch` pushes both entries back.
- The first file is back in its folder on disk but missing from the list.
- Its entry's `newPath` no longer exists, so every later undo of that pair fails at the first restore: a wedge.

**How:**

- Try **both** restores, even when the first one fails (my call).
- A file that came back is put back in the list where the pair undo would have put it on its side (`CompareQueue.planPairUndo`'s rule, extended for a missing side). Its caches come back through `restoreFeatureCachesFromHistory`.
- A file that failed stays on the stack as a lone entry.
- When both fail, nothing has moved, and both go back as a pair (as today).
- Messages:
  - for the file that came back: "Restored A";
  - for the one that failed: an error that names B and the reason, and says Undo will try B again.

### 3.4 Member 4: a pair is recognised by a shared tag

**Behaviour the user confirmed**: undo treats two entries as a pair only when they are the two halves of one pair rating.

**Today:**

- Both pair branches group the top two entries whenever both are `compareMode`.
- In single mode, a special move's entry is `compareMode` too, so it can be grouped with a rating's second half. The BACKLOG entry's sequence: `a b c d e f g h`, rate `c|d`, Special on `e`, switch to single mode, `Ctrl+A`.
- The compare branch is shielded only because the special branch runs first.

**How:**

- `moveComparePair` gives its two entries the same tag (say `pairId`).
- Both pair branches group the top two entries only when their tags match. The predicate lives in `compare-queue.js`.
- Special entries, member 3's lone leftovers, and the orphan of a pair move whose second rename failed carry no matching partner, so they are undone alone by the single-file branch.

`moveHistory` lives in memory only for the session, so there is nothing to migrate.

### 3.5 Member 5: a batch undo puts each file back beside its neighbour

**Behaviour the user confirmed**: each file of a "dislike skipped" batch comes back beside the file that followed it. If that neighbour is gone too, the file is placed as it is today.

**Today:** while `entry.orderGeneration === _orderGeneration`, `LikeOrSkip.planUndoReinsertion` puts each file back at its recorded index. A removal that leaves no history entry shifts the list without bumping the generation, so the files land one slot off. That removal is the load-error toast's Remove, which works in single mode.

**How:**

- At batch time, each file records its **neighbour**: the path of the first file after it that is not in the batch.
- At undo, while the generation holds, each file goes in just before its neighbour if the neighbour is still listed. Batch files that share a neighbour keep their original order.
- A file whose neighbour is missing keeps today's index rule, `missing` shift included.
- When the generation has moved, files are parked at the front, as today.

The logic lives in `like-or-skip.js`, where it is unit-testable.

### 3.6 Member 6: a pick waiting to be saved is written to its own folder

**Behaviour the user confirmed**: the waiting save goes to that pick's folder before the tournament is dropped. The switch doesn't wait for it, and closing the app does.

**Today:**

1. A pick arms a 500 ms debounced write (`tournament.js` `_schedulePersist`), and the target folder is captured as `_persistFolder` at that moment.
2. `loadFolder` sets `tournament.engine = null` (~3080, ~3100).
3. When the timer fires, `_drain` finds no engine and drops the write. The pick is lost.

**How:**

- `TournamentManager` gets a release method, used by `loadFolder` wherever it nulls the engine today.
- If a write is owed, the method serializes the engine **at once** and starts the write to `_persistFolder`, without the caller awaiting it.
- That write is tracked so `flushPending()` (the quit) waits for it.
- Then the engine is dropped.
- Once a Discard has cancelled the pending write, nothing is owed, so nothing is written.
- A tournament resume in that folder waits for a release write that is still running before it reads `.tournament_state.json` (builder check, settled by me).
- Save & leave already flushes and is unchanged.

---

## 4. Phase 0: each member failing on `main`

Each reproduction is written first and must fail on `main` for the reason stated. An unexpected pass gets its cause found before anything else happens (a RED test that passes covers nothing). Delays may be injected. Failures should come from a real path where one exists, and an injected failure is labelled as such in the test.

| Member | Reproduction (suggested level) | Fails on `main` because |
|---|---|---|
| 1, removals | E2E: seed `.bulk_rated.json` with a label for a file that then fails to load or decode. Reach its removal in compare mode, in a tournament, and through the toast's Remove. Read the file on disk. | The label is gone from disk. |
| 1, load prune | E2E or unit + unit: a labelled name that `readdir` lists but `stat` can't open. Real candidates: a lone-surrogate file name (the PR #85 review's case on NTFS), or a file held open with no sharing by a helper process. Fallback: the stubbed `fs.promises.stat` already used in `tests/feature-cache-ledger.test.js`, plus a unit test of `loadBulkRatedFile` given that name. | The label is pruned and saved. |
| 2 | E2E: folder A starts with a JXL file. Hold `decodeJxl` on a test-controlled gate, `loadFolder(B)`, release the gate. Check what is on screen against `mediaFiles[currentIndex]`, then press Like and check which file moved on disk. | A's file is on screen, and B's first file moves. |
| 2, toast Remove | E2E: single mode, a file that fails to load, its toast up. Next onto a file whose render is held on a gate (a JXL decode is one way), then Remove on the old toast, then release. Press Like and check which file moved on disk. | The file after the one on screen moves. |
| 3 | E2E: rate a pair in compare mode, delete the second file from its target folder, then `Ctrl+A` twice. | After the first undo, the first file is in its source folder on disk but not in the list. The second undo fails. |
| 4 | E2E: the BACKLOG sequence (§ 3.4). | The first undo restores the special file and `d` together. |
| 5 | Unit on `planUndoReinsertion` with the list shifted by a removal that left no history. E2E optional; the setup of G2's like-or-skip E2E tests can be reused. | The files land one slot off. |
| 6 | Unit on `TournamentManager` with fake timers, plus E2E: a pick, then `loadFolder(B)` within 500 ms, then read A's `.tournament_state.json`. | The pick is missing from disk. |

Each fix's test must also fail with the fix reverted, checked in a copy of the checkout and never in the shared one.

---

## 5. My calls, for checking

1. Held labels don't feed AI training in the session they are held (§ 3.1).
2. `removeFileFromList` keeps the label by default, and the four move sites opt in to drop it (§ 3.1).
3. A listed name that isn't a file (a folder named `x.jpg`) counts as gone (§ 3.1).
4. Member 2 gives each render a ticket, revoked whenever the list changes under it, and checked wherever the render resumes after a wait. `loadFolder` cleans up after a revoked render still in flight and always draws. Two alternatives were rejected: a hand-over render from the stale one, and a capped wait in `loadFolder` (§ 3.2).
5. A pair undo tries both restores even when the first fails (§ 3.3).
6. A file that comes back alone goes where the pair undo would have put it on its side (§ 3.3).
7. Pairs are recognised by a tag both entries share, not inferred from `listIndex`/`compareSide` (§ 3.4).
8. A batch file's neighbour is the first file after it that is not in the batch, and neighbours are used only while the order generation holds (§ 3.5).
9. A folder switch doesn't wait for the tournament write, and the quit does (§ 3.6).
10. The `.bulk_rated.json` format is unchanged: held labels are ordinary entries in it (§ 3.1).

---

## 6. Left to the builder

- Names: the `statFailed` reply field, the held-labels map, the pair tag, the release method, and the `removeFileFromList` option.
- How each resume point in member 2 releases what it made, and whether the check is one helper or inline (the ratchet decides).
- The exact message wording in member 3, within § 3.3.
- Which E2E fixtures cause the load and decode failures in member 1. The committed `*-1x1.png` fixtures are malformed; whether `<img>` rejects them as well as `createImageBitmap` needs checking.
- Order of members within the group. Member 4's tag is a prerequisite for member 3's lone leftovers to undo alone, so 4 lands before or with 3.
- `CLAUDE.md` updates: the `removeFileFromList` and bulk-rated bullets (§ Cache Management), the pair-undo bullet (§ State Management) and the tournament persistence bullet. G3's audit measures the file after this merge.

---

## 7. Left alone, for the plan's Future Improvements

- **An undo entry whose restore keeps failing blocks everything beneath it**, for single files and lone pair leftovers alike. Tournament undo already discards a special entry after two failed restores. A general rule is a new undo-model decision, outside this group.
- **A file that stays unreadable for good keeps its held label for good** (accepted, § 3.1). A one-off note to the user could come later if it ever matters.
- **A labelled file that breaks after rating blocks the model cache** (accepted, § 3.1). A dated note on BACKLOG's "Remember a stable decode failure, so an undecodable training file stops blocking the model cache" records that member 1 adds this way in.
