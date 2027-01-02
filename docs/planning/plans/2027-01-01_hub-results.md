# Collect the AI Pro hub's results (batch/hub-results)

**Started**: 2027-01-01 (Friday), alone until Saturday Jan 2, 09:00. **Branch**: `batch/hub-results` from `main` at `fa4bfd2`.
**Order of work**: the hub's hand-off, `~/Projects/ai-pro-hub/drafts/2026-12-31-collect-results/HANDOFF.md` (the common part and the media_viewer block) and `PICKS.md` beside it. What can lose ratings or picks comes first.

## 1. The user's rules for this batch

- A test that holds goes in. A proved fault of at most 0.5 SP is repaired, test first, one commit per fault. A bigger one, or one that changes how the app looks or works for the user, is only reported.
- Each important new line is broken once, and a test must fail. Breaking happens in a throwaway copy, never in this checkout.
- Commits stay on this PC: no push, no merge into `main`.
- Copies and made-up files only. E2E windows stay hidden, one test worker.
- At most one helper at a time, up to 3 `/code-review medium`, no extra paid usage.
- WEEKLY.md's rules and BACKLOG § Process Rules hold; where the message is stricter, it wins. This batch runs outside a planned week: the plan of Dec 21–25 is still the live one.

## 2. Steps

- [x] 1. B101, lost ratings and picks (H1 to H4, M1 to M3, L1, L2)
- [x] 2. B124 and B136, 24 proved faults (C01, C15, C22 first)
- [x] 3. B102, the AI sort (H1 first)
- [x] 4. B145 with the 17 ranking tests (no row), then B105 (B66 is left, step 7)
- [x] 5. B139, six old backlog entries
- [x] 6. B163, 16 tests
- [x] 7. The rest: mutant rounds 5 to 17 (rows A88, A106, A107, A111, A116, A121, B47, B65, B88, B89, B92, B93, B135), reviews (B51, B58, B67), reports (A67, A98 with B9, B22, B23, B31 with B83, B32 with B81, B43)
- [x] 8. Backlog, closed copies in `docs/ai-pro/`, a full unit and E2E run, code review, the summary with all questions

## 3. Rulings

Repaired here (one commit each, each new line broken once and a test failed):

| Hub | What |
|---|---|
| B101 H1 | Continue after the folder was renamed, moved or opened by another spelling keeps the picks |
| C17, B93 | A failed move draws again what it tore down |
| C15, C16 | A pair counts only once both sides are on screen (picture with video, picture with JPEG XL) |
| C01 = M1 | No pick, draw or special move for a tournament pair that is not on screen yet |
| C13, C14 | A mode switch while a file loads |
| C18, C19 | Half an undone pair rating goes back to its own place |
| A107's live bug | A late Apply leaves another folder's tournament alone |
| C02 = M2 | An Apply with a locked file can be finished |
| C05 = L1 | A move that cannot be undone goes to the bottom of the history after two failures |
| C22, C21, C20 | Remove on a load-failure notice |
| C23, C24 | Next with too few scores; Next on the empty screen |
| B135's, B89's live bugs | The summary after a failed Undo; an undone bulk rating of a renamed file |
| B102 H1, C08, C09, C11 | The AI sort: missing CLIP vectors, the session's model, a reset during a sort, an empty picture |
| B92's, B65's, B47's, B88's live bugs | The sort card (twice), a stalled video, a crashed worker |
| B67's and B58's reviews | An Undo that moves a file back is a file action; Compare draws a tournament pair still loading; Start and Cancel wait for a move; one Apply at a time; a failed Apply keeps the last pick; a failed save is tried again at a close or folder switch |
| Found here | No key for the pair of an earlier Compare |
| B51's review | The video tools read only the kinds of video the app lists; every video probe has a time limit |

Reported, not repaired (too big, or it changes how the app works):

| Hub | What | Why not here | Pick |
|---|---|---|---|
| B101 H2 | A drive that stops answering empties the tournament | About 1–2 SP with a new notice and a retry | first in January's ratings group |
| B101 H3 | Save & leave drops the picks when the save fails | The prompt has to stay open: a new step | with H2 |
| B101 H4 | Two copies of the app overwrite each other's ratings | One copy only: changes how a second start works | yes, one copy only |
| B101 H1's tail | A file the listing could not stat leaves a resumed tournament for good | Needs the held-file idea of the bulk labels | with H2 |
| C04 = M3 | Like, dislike and special folders on another drive: every move fails | Copy, check, delete: about 2 SP on the user's own files | repair, as its own task |
| C03 = L2 | A special move undone under a new name leaves the tournament | The engine's history needs re-keying, about 1 SP; known entry | waits |
| C10 | CLIP off still uses stored CLIP vectors | Drops the saved models; A1 changes the same inputs | with A1 |
| C06, C07, C12 | An emptied training folder keeps the old model; a label stays with the name; unscored files are not counted | Product decisions | say so in the message; leave; count them |
| A88 live 1 | The CLIP sort's nearest-file search is not exact | An exact search may be far slower on 24,000 files | measure first |
| A88 live 2 | Reds on both sides of hue 0 read as cyan | Every stored vector would have to be computed again | with A1 |
| B88 live 2 | No file details reach the sort's vectors | Known: TODO "Close the train/score metadata gap" | A1 |

## 4. Progress log

- 2027-01-01: every hub test ran once on today's code in a copy: the 24 findings tests fail as claimed, all gap tests in `tests/` pass.
- 2027-01-01: the repairs above are committed on this PC; the last twelve are committed by a script, one after another.
- Scratch tools (this PC, this session): `scratchpad/mut.mjs` breaks lines in a copy, `scratchpad/hubmut.mjs` re-proves the hub's gap tests, `scratchpad/queue.sh` commits prepared steps.
- 2027-01-01: tests in: one for each of 83 planted bugs (rounds 5 to 18), each shown again to fail with its bug planted; 17 known answers for the ranking script; the hash worker's refused file; an end-to-end test for a renamed folder, which fails without the repair.
- 2027-01-01: full E2E run before the last two test commits, hidden, one worker: 313 passed, 8 skipped, 1 failed (`app-protocol.test.js` "F12 opens DevTools", the known flake; the file passed alone right after).
- 2027-01-01: B58 and B67 were read by a helper; what was acted on was checked first-hand. B51 was checked here (two repairs, six backlog entries); B66 was skimmed against January's plan (one point for the to-do entry). All 35 results have a closed copy now.
- 2027-01-01: first `/code-review medium` on the whole branch: five findings, all five hold. Two were faults of this batch's own repairs: an undone bulk label came back with a move that waits at the bottom of the history, and a failed Apply on a large folder froze the window (measured: 8 s for 6,000 files, growing with the square). Repaired with the two smaller ones (the summary after a failed Apply, a file CLIP cannot read); the fifth, the missing index rows, is in `docs/README.md`.
- 2027-01-01: full E2E run (hidden, one worker) at `0cfdf50`: 315 passed, 8 skipped, none failed.
- 2027-01-01: second `/code-review medium`, on the repairs of the first: four findings, all four hold, three of them in those repairs. Repaired: Escape from the summary takes it off the screen (an older fault, which a failed Apply now led to), a failed Apply reopens the summary only for its own tournament, a file CLIP could not read gets a second try and is tried again after a reset, and the cleared undo history is said. The five E2E files they touch: 29 passed.
- 2027-01-01: third and last `/code-review medium`, on the repairs of the second: five findings, all five hold, and one was serious: with the summary gone, Escape during a running Apply let the next like move another file than the one on screen. Apply is now a file action, as the moves are, so Escape, a folder change and an Undo wait for it. Also repaired: the tournament's own Undo after its special move was undone in Single mode, a notice about an undo history that held nothing, and a file CLIP could not read counts only the AI sort's own tries.
- 2027-01-01: last runs on the finished code (`0992438`): 4,218 unit tests passed, 1 skipped; full E2E, hidden, one worker: 315 passed, 8 skipped, none failed. The summary with all questions goes to the user; the branch waits on this PC for the answers.

- 2027-01-01, evening: the user's answers to § 5 (below), and ten more fixes for ratings, picks and folder safety joined (`night/exempt-fixes`, merge `a13c898`; four conflicts, both sides kept).
- 2027-01-01, evening: Apply against a close, both ways. Apply is refused while a close saves. The other way round lost picks, shown end to end: the close quit after 2 s with files half way, and Apply had dropped the save of the last picks. Repaired (`6dcf7dc`): every pick is on disk before the first file moves, and a close waits for Apply up to the 15 s cap. Continue after such a close takes the moved files out in one pass (`6c2d552`).
- 2027-01-01, evening: full E2E run on the joined branch (`6c2d552`), hidden, one worker: 317 passed, 8 skipped, none failed; the ten fixes had never had one.
- 2027-01-01, evening: fourth `/code-review medium`, on everything after `17b1cb9`: two findings, both hold. Apply moved files even when the save just before it had failed; it moves nothing then and says so. `CLAUDE.md` still described the old order; corrected.

- 2027-01-02, night: 16 commit messages were shortened before any push. No file changed; the later commits have new IDs, and the ones in this plan are the new ones.
- 2027-01-02, night: both line limits raised once, by the user's approval of the exact numbers: `media-viewer.js` 10,088, the renderer as a whole 17,596. Still no push.

## 5. Questions for the user

Collected in § 3's "Pick" column, and the line ceilings: this batch adds lines to `media-viewer.js` and to the renderer as a whole, and both ceilings are full: `media-viewer.js` 9,935 to 10,088 lines, the renderer as a whole 17,295 to 17,596 (the ten joined fixes included). A push needs both raised.

**Answered 2027-01-01**: January's first ratings group is the drives that go away, with the rating save that is not tried again after an unreachable folder; one running copy only; moves to another drive as their own task, later; the AI sort says how many files got no score and when an emptied folder keeps the old model in use, and bulk labels stay as they are; the hub's numbers for the ranking test hold, no date yet, and the saved caches may be read for it, read only. The line limits are raised once, for everything, after the user has seen the exact numbers; no push before that.

## 6. Future Improvements

None found: what was noticed went straight into `BACKLOG.md` § [2027-01-01].
