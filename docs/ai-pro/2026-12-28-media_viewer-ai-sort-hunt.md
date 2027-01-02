# AI Pro request: a bug hunt in media_viewer's AI sort (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Claude API, by the hub's API runner (a bug hunt), with Claude Opus 5.6 at `high`
**Owner minutes**: 0
**Runs long**: no
**Serves**: "Keep improving how the AI sort ranks the user's media" (`../media_viewer/docs/planning/TODO.md:43`). The mutant round of the same day found the tests weakest here: 7 real gaps in the background extraction (row 88 of `sittings/2026-12-23-top-up.md`)
**Deadline**: 2027-01-01
**Uploads**: none
**Save the result as**: `drafts/2026-12-28-media_viewer-ai-sort-hunt/REPORT.md` in the hub
**Data check**: code only, from the merged branch, after the runner's scan

## Prompt

```text
This desktop app sorts one person's own media files by how much they will probably like each one. A small model learns from the files in their "liked" and "disliked" folders, on 64 hand-made numbers and a 512-number CLIP vector per file, and then scores the files of the open folder.

Question: which fault makes the sort rank files by wrong or stale data, or leaves it hanging, without the person noticing?

Look in particular at:
1. The vectors (feature-extractor.js, feature-worker.js, clip-image.js, media-viewer.js): a number out of its range or not a number, a video or a rare format read as something else, a vector of the wrong length or of an older version, a missing half filled in silently.
2. The caches (feature-cache-store.js, feature-cache-ledger.js, feature-cache-transport.js): a vector kept for a file that has changed or been replaced under the same name, one folder's data written into another's, a version change that keeps old data, a save cut short.
3. The learning (ml-training.js, ml-model.js, ml-worker.js): which files count as liked and disliked, the balance between them, labels taken from bulk ratings, a training run on too few files, a model saved or reused after its folders changed, a different order or scale of the numbers between learning and scoring.
4. The sort itself (core/sorting.js, core/order.js, modules/similarity, media-viewer.js): files with no score, equal scores, a file added, moved or rated while the sort runs, a cancel, a second sort, a folder switch.
Four faults are known, so leave them out: the scored files' vectors lack the file metadata the training vectors have, a feature worker that crashes loses the file it holds, a training crash waits for the full timeout, and undoing a bulk rating misses a file that came back under a new name.
```

## Picked up

Kept (row 102): 1 High, 3 Medium, 4 Low, and all eight hold. Repaired here, each test first: H1, M2, L2 and L3. Filed in BACKLOG: M1, L1 and L4. M3 was known. See `docs/planning/plans/2027-01-01_hub-results.md`.
