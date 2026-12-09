---
paths:
  - "modules/**"
  - "main/**"
  - "main.js"
  - "media-viewer.js"
  - "eslint.config.mjs"
  - "core/module-host.js"
  - "core/host-api.js"
  - "core/modules-panel.js"
  - "tests/e2e/fixtures/modules/**"
---

# Modules (v2)

Spec: [v2 modules](../../docs/superpowers/specs/2026-10-22-v2-modules-design.md). P1a built the host, plan [v2 P1a](../../docs/archive/plans/2026-11-11_v2-p1a-module-host.md), builder calls C1–C15; its § 8 records the review round that hardened the rules below.

- **M-1: main never requires a module's code.** It reads `module.json` as data. Lint bans a computed `require()`/`import()`, and `require` used as a value (an alias, an argument, `module.require`, `require.call`), in every main-process file (`DYNAMIC_LOAD_BAN`: blocks 1, 1c, 1d for `main/**` and `modules/*/main/**`, and 3b, whose `media-formats.js` and `feature-cache-transport.js` main also loads). `tests/module-boundary.test.js` follows main's literal require graph from `main.js`: every file in it must get M-1 (ESLint's own computed config says so), and none may name module code but `main/adapters/index.js` (a later phase). Both halves fail closed: a require that resolves to no file, or a folder that cannot be read, fails the test.
- **M-2: module code reaches the app only through `host`.** In `modules/*/ui/**` and `modules/*/workers/**`, lint bans `window`/`globalThis`/`self` `.mediaViewer`/`.electronAPI`/`.document`, any computed key on those or on `document`, destructuring or aliasing them, `ownerDocument`/`defaultView`, and document-wide lookups (`querySelector*`, `getElementBy*`, `body`, `head`, `documentElement`); module UI code may not name `top`, `parent`, `frames` or `opener`. `mv/module-imports` allows imports only of the module's own files and `core/host-api.js`, judged from the repo root (not ESLint's cwd), and refuses a computed `import()` and a specifier holding `%` or `\`. `tests/lint-guard.test.js` plants each. Lint guards first-party modules against mistakes; it is not a sandbox.
- **Strict manifests (C6).** Unknown keys are refused. Keys whose meaning arrives later (`provides`, `appData`, `styles`, `jobs`, `tools`, `permissions`) must be absent or empty. A later phase widens `validateManifest` and its tests together, as P1b did for `uses` (core's services: `features`), `contributes` (`sortSlot`, one claimant), `workers` (files under `workers/`, not links) and `legacySettingsKeys` (bare `localStorage` keys, never one of `CORE_SETTINGS_KEYS`, one owner each; two claimants of a slot or a key are both invalid, C15). Folder-file names are lower-case ASCII (NTFS folds case), and the per-folder files core still owns are reserved for it (`CORE_RESERVED_FOLDER_FILES`: three since P1b gave the hash and sort caches to the similarity module) until the phase that moves each one. `entry` is a string with no segment starting with a dot (the app scheme serves none), and not a link.
- **Duplicates and cycles invalidate everything involved (C15)**: a duplicate id, a folder file two modules declare, or a dependency cycle. Nothing depends on read order.
- **A failed folder-file read is never `absent`.** Main's refusals give `unreadable` ("Not permitted"), and so do over the cap, a link, a folder, an IPC rejection and a reply of unknown shape (write and delete map one to "no reply" too). Treat `unreadable` as never read, and never save over it. Reads stop at `maxBytes + 1` bytes, and so does the recovery read.
- **Store calls keep their order, and take plain JSON.** One owner's calls on one file name run in arrival order in main, reads included and whatever spelling of the folder they name: the guard orders them ahead of its async checks (`orderKey` in `main/module-ipc.js`), and a turn over 30 s lets the next one start. A write refuses a value JSON would not give back: a Map, a Set, a typed array, a Date, NaN, Infinity or an undefined property.
- **Visits are checked at the call (C9).** A store call while its visit is live, including inside `onVisitEnd`, issues its IPC at once into that visit's folder. A call after the visit ends is refused with no IPC. A module freezes its state in `onVisitEnd`, synchronously. The quit waits for those calls (`deactivateAll`).
- **Activation and deactivation.** One 5 s race covers import plus `activate`. A throw, a missing `activate` or the timeout makes the module `failed`, disposes its host and blocks its dependents. A late result is ignored. `deactivate` is called as a method of the object `activate` returned, newest module first, each under the same 5 s bound; a timeout is logged with the module's id.
- **Restart only through the close flow (C8).** Restart now closes F1 (it stacks above the leave prompt and the save note), then runs the close flow; `restart-app` is sent at the end of `_saveThenAllowClose(true)`, or by `handleAppCloseRequest`'s fail-safe catch with no saves. A Cancel on the leave prompt arms nothing, and Escape on it is that Cancel, or nothing while a choice's write runs (`_escapeLeavePrompt`; never a second `switchMode`, which would re-bind the prompt to a mode switch). Escape closes F1 first, and the leave prompt closes F1 when it opens. A close request during a restart's save always turns the relaunch off, and closes at once only once the save note shows. `loadFolder` and `_switchToFolderNow` (before its reset) refuse while the close flow saves. Main ignores `restart-app` once `isQuitting` is set.
- **The registry uses Node's JS realpath** (`promisify(fs.realpath)`), the one `app-protocol.js` compares module files against. The native one resolves a subst or mapped drive and would refuse every module file.
- **E2E.**
  - Every launch keeps `modules.json` in its own `MV_E2E_STATE_DIR`.
  - The fixture root `tests/e2e/fixtures/modules/` (`MODULE_FIXTURES_DIR`) is read only when `MV_E2E_MODULE_ROOT` is also set.
  - `launchApp({ stateDir, moduleRoot, modulesEnabled })`. An inherited value of either variable is dropped.
  - F1 and Escape open and close the overlay with or without a folder open, so the tests press them.
  - A launch's own session log is `sessionLogPath(electronApp)` (`global.__mvLogPath`); never the newest file in a logs folder: a launch in the same second as the one before it is named `…-2.log`, which sorts first (G1).
  - `launchApp()` returns before the module host has activated the modules (`moduleHost.start()` is not awaited; `loadFolder` waits for `moduleHost.ready`). A read of `window.mediaViewer.modules.<id>` straight after launch waits for it first: three hash-parity tests read it too early in G2's first hidden run.
