# AI Pro request: a bug hunt for lost ratings, picks and files in media_viewer (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Claude API, by the hub's API runner (a bug hunt), with Claude Opus 5.6 at `high`
**Owner minutes**: 0
**Runs long**: no
**Serves**: "Always first: can lose something that cannot be rebuilt, or reach files outside the granted folders" (`../media_viewer/docs/planning/WEEKLY.md:25`): January's first bug group, ratings and picks
**Deadline**: 2027-01-01
**Uploads**: none
**Save the result as**: `drafts/2026-12-28-media_viewer-lost-ratings-hunt/REPORT.md` in the hub
**Data check**: code only, from the merged branch, after the runner's scan

## Prompt

```text
This desktop app lets one person rate, sort, move and delete their own media files. Ratings, tournament picks and the files themselves can't be rebuilt; caches can.

Question: which path through the code can lose or corrupt a rating, a pick or a media file, or apply one to the wrong file?

Look in particular at:
1. Moves, deletes, renames and their undo (main.js, main/, media-viewer.js, tournament.js, tournament-engine.js, like-or-skip.js): a target that exists, a move across drives, a file that another program holds, a failure half way, an undo after the folder changed.
2. The saved ratings and tournament files (atomic-write.js and its callers): a write that fails, a file that can't be read or is cut short, two windows or two folders at once, a name that differs only in case or in Unicode form.
3. The order of things: a folder switch, a close or a crash while a save, a move or a sort is running, and a late answer that lands in the next folder.
4. The group and duplicate features in modules/similarity: anything that marks, moves or deletes a file because of a wrong or stale match.
Five faults are known, so leave them out: a ratings save that fails while another program blocks the file, a failed tournament release write that is only logged, two spellings of one folder with two write chains, the quit's wait that misses work, and file actions during the save at quit.
```

## Picked up

Kept (row 101): 4 High, 3 Medium, 2 Low, and all nine hold. Repaired here, each test first: H1, M1, M2 and L1. Filed in BACKLOG, since they are bigger or change how the app works: H2, H3, H4, M3 and H1's second half (a file the listing could not stat). L2 was known. See `docs/planning/plans/2027-01-01_hub-results.md`.
