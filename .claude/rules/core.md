---
paths:
  - "core/**"
---

# Core renderer code (`core/`)

v2 moves core renderer code out of `media-viewer.js` into `core/` (spec § 5.1). Plan: [v2 P1a](../../docs/archive/plans/2026-11-11_v2-p1a-module-host.md).

- **The pattern.** A core file is an ES module with a class whose dependencies come through its constructor (the v2.0 manager pattern: `FullscreenManager`, `ZoomManager`). `MediaViewer` builds it and delegates to it. `showNotification` is a one-line call into `this.notifier.show(…)`.
- **Notifications** (`core/notifications.js`, `Notifier.show`; `MediaViewer.showNotification` delegates):
  - `show` returns the notification element.
  - `{ sticky: true }` stays until closed, is exempt from the 5-notification and info prunes, and leaves its action button's closing to the caller. The sort progress card carries the class too, so no notice takes it and its Cancel away.
  - A non-sticky notification closes after its action unless the callback returns `false`, a refusal: it stays for another click. Return `false` for nothing else.
  - `autoCloseErrors` is a getter, read at each show (the Settings toggle changes it).
  - `host.ui.notify` wraps it for modules.
- **P1b's five files** (plan [v2 P1b](../../docs/archive/plans/2026-12-04_v2-p1b-similarity-module.md) D1–D2). MediaViewer keeps one-line delegates where many sites and tests call the old name.
  - `sorting.js`: `SortState`, the one sort run, owned by `'similarity'`/`'ai-sort'` (a module's id). Core reads it directly (`sorting.isRunning()`, `sorting.controller`); PR 2 removed the renderer's `isComputingHashes`/`sortAbortController` getters (the similarity module's own `isComputingHashes` reads its run). `formatSortPerf` is the perf line, whose text the timing harness reads: keep it.
  - `progress.js`: `ProgressCard`, the one element the sort card and the progress text share. Cancel shows while `sorting.isRunning()`. `clearIfOrphaned` clears a sort card with no sort running. Delegates: `updateSortProgress`, `updateProgressNotification`, `clearProgressNotification`, the `progressNotification` getter.
  - `order.js`: `OrderController`. `commit` waits for render idle, then checks and writes with no await between, or declines (`stale`, `tournament`, `busy`, `empty`, `acted`). Only it, `restore` and `restoreForTournament` assign the list in `core/` (`tests/like-or-skip-glue.test.js`). `willChange(reason)` is sent synchronously before the change's first await, from `loadFolder`, `_switchToFolderNow`, both restores and the AI sort's start. `alignToLive`, `takeUserMark`, `userActedSince` live here. Delegates: `_restoreOriginalOrder`, `restoreOriginalOrderForTournament`.
  - `media.js`: `MediaService`, the one-at-a-time hash JXL queue. A turn skips when its signal is aborted, read when the turn comes up. Modules reach it as `host.media.decodeJxl(path, { purpose: 'hash', signal })`; the similarity module passes a signal-like view over its pool's `isStopped` (`stoppedSignal`, its `ui/format.js`).
  - `features-service.js`: core's `features` for modules until P4a. The CLIP toggle (`_onClipToggleChanged`) announces itself first, before the model reset, so a module's handler reverts synchronously (the similarity module's picker and its CLIP sort cache).
- **Lint.** `core/**` is linted as a browser ES module with the HTML sink guard (`eslint.config.mjs` block 2d). Core is the page's own code, so it may look up the document, and M-2 does not apply. A new core file joins `tests/lint-guard.test.js` and `tests/media-url.test.js` by glob, so it needs no list edit.
- **Line ceiling.** Since G2 the ratchet has two ceilings: `media-viewer.js` alone (`scripts/renderer-line-ceiling.txt`) and `media-viewer.js` plus every `.js` under `core/`, at any depth, plus every root-level `.js` not named in `scripts/renderer-line-ceiling-excluded.txt` (`scripts/renderer-core-line-ceiling.txt`, since G2 of 2026-12-10). Moving code from the renderer into `core/` or into a root-level file lowers only the first; the combined count drops only when code leaves all three, for a module or for good. Adding a name to the list takes that file out of the count, a ceiling raise: the owner is asked first.
