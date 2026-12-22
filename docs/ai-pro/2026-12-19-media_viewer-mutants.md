# AI Pro request: a blind mutant round on the main process's file writer, grants, scheme, IPC guard and readers (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2026-12-22
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "`readBulkRatedFile` and its recovery read have no size cap" (`../media_viewer/docs/planning/BACKLOG.md:733`) and "The atomic writer's in-place fallback checks the target for a link, then opens it" (:683), the items behind the 2026-12-18 top-up's row 49, from the other side: a mutant the tests miss is a fault in the main process's file handling they would let ship
**Deadline**: 2026-12-21
**Uploads**: none: the folder `C:\ai-pro-runs\2026-12-19-media_viewer-mutants` is ready
**Save the result as**: the file `MUTANTS.md` in `C:\ai-pro-runs\2026-12-19-media_viewer-mutants`
**Data check**: the same code the 2026-12-18 top-up's row 49 sent (`main` at `9a8d70f`, checked then by Claude, each whole file identical to its blob), with the tests left out: six whole modules to mutate, plus `main.excerpt.js` and `main/module-ipc.js` for context only. Nothing masked. No new content

## Prompt

```text
You are writing mutants for the JavaScript code in this folder. It is part of the main process of an Electron desktop app for browsing and rating local images and videos: its atomic file writer, its granted-folder checks, its own URL scheme, its IPC guard, and its file and feature-cache readers. The folder holds that code at one commit and nothing else: no tests, no docs, no git history, no data and no .env. main.excerpt.js and main/module-ipc.js are there for context only: no mutant may change them.

A mutant is one small, deliberate fault: a mistake a developer could plausibly make and a quick review could miss. Each of your mutants will later be applied on its own to the real code, and the project's tests run against it. A mutant the tests don't catch shows a gap in the tests. You can't see the tests and don't need to. Write the faults that would hurt someone if they shipped, not faults picked to slip past tests.

Question: which realistic faults in the atomic writer, the folder grants, the app scheme, the IPC guard and the file readers would lose or tear saved ratings, read or write outside the granted folders, serve the wrong file or bytes, let a bad IPC call through, or read without a bound?

Write 25 mutants, about 5 for each area below, in this order. Read each area's code before writing its mutants.

1. The atomic writer: atomic-write.js, all of it. Is a write whole or not at all, is the right tmp file recovered, and is no other file touched?
2. Folder grants: path-grants.js, all of it. Is every path checked inside a granted folder, in canonical form, before it is used?
3. The app scheme: app-protocol.js, all of it. Does it serve only the app's own files and granted media, with the byte range asked, and block what it should?
4. The IPC guard: ipc-guard.js, all of it. Does a handler run only for the right page and only with arguments of the declared kind?
5. The readers: feature-cache-ledger.js and main/folder-files.js, all of each. Is every read bounded, is a damaged cache refused, and does a write keep its data?

You may read any file in this folder to understand the code. Each mutant changes only the files of its own area, only inside the functions named there (a whole file where the area says "all"), and only .js files.

A good mutant:
- Breaks behaviour that matters. Its Why line names the harm: saved ratings lost or torn, a read or write outside the granted folders, a wrong file or byte range served, a bad IPC call reaching its handler, a damaged cache taken as good, or a read with no bound.
- Is a realistic slip: an inverted or wrong comparison, an off-by-one, the wrong variable or argument, a missing await, a check made on one path and used on another, a dropped or misplaced line, an error swallowed or raised in the wrong place, a wrong default or return value, a step done in the wrong order.
- Is small: usually one to three lines, one fault per mutant. Use more than one block only when one fault really spans two places.
- Still loads: no syntax errors, no removed imports, no renamed functions that other code calls.
- Changes behaviour. Don't write a change that behaves exactly like the original, and don't change only a log message, a comment or a docstring.
- Isn't a repeat: no two of your mutants make the same fault in the same place.

Write all your mutants into one file, MUTANTS.md, in this folder, in exactly this format. The example's file and lines are made up:

## M01: the writer renames before the data is flushed
Why: a crash at that moment would leave a torn ratings file.
File: example.js
<<<<<<< ORIGINAL
  await handle.sync();
  await fs.rename(tmp, target);
=======
  await fs.rename(tmp, target);
  await handle.sync();
>>>>>>> MUTANT

Format rules:
- Number the mutants M01, M02, ... in order. Each heading is "## M<number>: <the fault in one line>", then the Why line, the File line and the block.
- The File line gives the path from this folder's root, with forward slashes.
- The ORIGINAL block is copied character for character from the file: whole lines, with the same indentation, quotes and spacing. Include enough lines that the block occurs exactly once in the file; a single short line such as "return true" often occurs more than once. Copy it from the file as you read it, never from memory.
- The MUTANT block is the full replacement for those lines. To delete lines, leave it empty.
- The marker lines are exactly "<<<<<<< ORIGINAL", "=======" and ">>>>>>> MUTANT", each on a line of its own. Don't wrap the blocks in code fences.
- Before writing each mutant, re-open its file and check that the ORIGINAL block is there exactly once.

Rules:
- Edit, create or delete no file except MUTANTS.md in this folder.
- Do not start subagents. Do all the work in this conversation yourself.
- Run nothing, install nothing, and make no network requests. Do not use the browser. Stay inside this folder, and use file reads and searches only.
- Don't look for tests, docs or anything outside this folder. They are not here, on purpose.
- If you cannot settle something, take the safest reading, note it under "Open questions", and continue. Do not stop to ask me.

Create MUTANTS.md in your first few minutes and add each area's mutants as soon as they are written, so that a stop loses nothing. After the last mutant, add a section "## Open questions" (or the word "none"), then a section "## Not reached" naming any function from the areas you did not read, and finally, as the file's last line: END OF MUTANTS (<number> written). Then stop.
```

## Picked up

Kept (row 61): 25 planted bugs, 20 caught, 5 survived. G1 (2026-12-22, `docs/planning/plans/2026-12-20_g1-security-test-gaps.md`) ruled all five real gaps and wrote a test for each (M05, M08, M09, M18, M19); each test catches its planted bug. M18 was already caught by one end-to-end test.
