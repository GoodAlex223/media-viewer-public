# AI Pro request: a security read of the main process's file reads and writes

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2026-12-22
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 10
**Runs long**: yes
**Serves**: "`readBulkRatedFile` and its recovery read have no size cap" (`../media_viewer/docs/planning/BACKLOG.md:733`) and "The atomic writer's in-place fallback checks the target for a link, then opens it" (:683, held back from PR #104)
**Deadline**: 2026-12-21
**Uploads**: none: the folder holds an excerpt of `main.js`, seven whole main-process modules and four test files
**Save the result as**: the file `findings-gemini.md` in `C:\ai-pro-runs\2026-12-18-media_viewer-file-reads`
**Data check**: code and tests only, exported from `main` at `9a8d70f` with `git show`, never the working tree or history: 11 whole files, each identical to its blob (Claude checked the hashes), and `main.excerpt.js` (whole functions from `main.js` lines 1–36, 55–61, 316–414, 476–1151; Claude checked every code line against the source). Left out `main/module-registry.js`, two modules' tests, settings, ratings and media. Nothing masked. Scanned clean: the owner's handle and user name, secret-shaped strings, other projects' names, gitleaks; the paths and URLs left are made-up test fixtures (`C:\Users\a\x.jpg`, `C:\Photos`, `http://x/`) and the project's own name.

## Prompt

```text
You are giving a second read to the main process's file reads and writes of an Electron desktop app for browsing
and rating local images and videos. This folder holds a code-only export at one commit: code and tests only,
with no docs, no git history, no data and no .env. Nothing in this folder is masked. Files:
- main.excerpt.js: an excerpt of the main-process entry file (its first line gives the source line ranges, and each block is marked): the link and grant checks (refuseLink, assertFixedPath), the writer setup, and the IPC handlers that read, write, move and delete files in the user's folders and the app's data folder.
- atomic-write.js: the atomic writer (unique tmp, fsync, rename, an in-place fallback when the target is held open) and readRecoveryCopy, which reads the last whole tmp beside a torn file.
- main/folder-files.js: the per-folder file service for modules, with the size-capped reader readBounded.
- main/module-ipc.js: the IPC channels that call that service.
- feature-cache-ledger.js: the streamed feature-cache reader and writer helpers, the folder listing, and the retry helper the writer uses.
- path-grants.js: the granted-folder store, path canonicalisation, containment checks and the media-read rule.
- ipc-guard.js: the IPC wrapper that checks the sender and each argument's declared kind before a handler runs.
- app-protocol.js: the app's own URL scheme, which serves app files and media from granted folders, with byte ranges.
- tests/atomic-write.test.js: unit tests of the atomic writer and the recovery read.
- tests/folder-files.test.js: unit tests of the folder-file service.
- tests/app-protocol.test.js: unit tests of the app scheme.
- tests/e2e/bulk-rated-recovery.test.js: an end-to-end test of loading a torn ratings file from its tmp.
Code outside this folder is left out: assume it works as its name says, and say so when a point depends on it.

The question: what can a hostile or broken file in a folder the user opened, a link planted there, or another program racing the app make the main process read, write, delete or spend, and where does a check fail to cover the file that is then used?

Areas, in order. Read each area's files before moving on:
1. Unbounded reads: every read of a file a folder can hold, with its size, its type (a directory, a FIFO, a link) and its parse cost; the ratings file's read and its recovery read set beside readBounded's cap; the saved tournament state, the hash and sort caches, the streamed feature cache, the model cache and read-file-buffer, in main.excerpt.js, atomic-write.js, feature-cache-ledger.js and main/folder-files.js.
2. The atomic writer: the tmp's 'wx' open, the rename, the in-place fallback that checks the target for a link and then opens it, the orphan sweep, and the recovery read's choice of tmp, in atomic-write.js and its callers in main.excerpt.js and main/folder-files.js.
3. Check, then use: every place a path is checked (assertFixedPath, refuseLink, resolveAllowed, resolveEntry, the media-read rule) and later opened, renamed, created or deleted under the same string, and what can change in between, in main.excerpt.js, path-grants.js and ipc-guard.js.
4. Writes and moves outside the atomic writer: move-file, applyTournamentResults, create-folder, deleteTournamentState, write-ml-model-cache and the feature-cache write channels with their fixed tmp names, in main.excerpt.js and feature-cache-ledger.js.
5. The app scheme: serveAppFile and serveMedia, parseRange, the gap between stat and stream, and the media-read rule, in app-protocol.js and path-grants.js.
6. Tests: which risks found above the tests here pin, and the smallest test that would pin each one they miss, in the four test files.

Severity: High: a file or link in a user's folder makes main read or write outside the granted folders, overwrite or delete a file the user did not choose, lose saved ratings, or crash main when the folder opens. Medium: the same, but only after winning a race or forcing an unusual state (a held-open file, a failed rename); or a read whose memory or time has no bound. Low: a hardening gap with no shown effect, a wrong error kind, or a missing test.

For each finding give: the area, file:line, what goes wrong and the input or sequence that triggers it, the
severity, and the smallest fix. Mark "unsure" anything the code here cannot settle.

Rules:
- Read only the files in this folder. Do not open files outside it, run terminal commands or tests, browse the
  web, start subagents, or change any file except your report.
- Cite only code you have opened. Never name a function, constant or file you have not seen.
- If you cannot settle something, write it under "Open questions", take the safest assumption, and continue.

Report: create findings-gemini.md in this folder in your first few minutes, and update it after each area, so
that a stop loses nothing. First line: "Model: " and the model you run as, if you know it. End with the line
"END OF REPORT (<n> of 6 areas done)". Write no other file.
```

## Picked up

Kept (row 49): 30 findings, `findings-gemini.md`. G1 (2026-12-22, `docs/planning/plans/2026-12-20_g1-security-test-gaps.md`) checked those on the two entries it serves. **Held**: both entries, and both are wider than written (dated notes there). **Did not hold on Windows**: two claims rated High outside them. **Hold by reading, not tried**: two more missing size limits it rates High (A1-2, and A1-4 under a condition), now on the tagged BACKLOG entry "Size cap on per-folder cache reads". The rest is unchecked, filed in BACKLOG 🟤 [2026-12-22] as one entry.
