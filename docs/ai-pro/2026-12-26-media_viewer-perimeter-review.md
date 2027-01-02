# AI Pro request: a second read of the main process's security perimeter and its outside tools (media_viewer)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Antigravity, on its Gemini meter, with Gemini 4 Neon at the highest level offered
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Content reads: hand the canonical target to the handler" (`../media_viewer/docs/planning/BACKLOG.md:1349`), "Deny device permission requests by default" (`:1537`) and "Audit all preload.js `ipcRenderer.on()` for listener accumulation" (`:2456`), under the ongoing "Security review of file operations" (`../media_viewer/docs/planning/ROADMAP.md:206`): the parts of `main.js` that the file-reads review (row 49 of the 2026-12-18 top-up) left out, with the preload bridge
**Deadline**: 2026-12-28
**Uploads**: none
**Save the result as**: the file `findings-gemini.md` in `C:\ai-pro-runs\2026-12-26-media_viewer-perimeter-review`
**Data check**: code only, exported from `main` at `2d9067e` (no source file has changed since `9a8d70f`) with `git show`: `main.js` whole, `preload.js`, `clip-image.js`, `main/window-mode.js`, `app-menu.js` and `media-formats.js`, with `ipc-guard.js` and `path-grants.js` as reviewed context, and ten unit and end-to-end tests, 19 files, 190 KB. Nothing masked: the scan found no personal data, credentials, private paths or Cyrillic (loopback test URLs, the public model id and the app's own scheme stay)

## Prompt

```text
You are reviewing the main process of an Electron desktop app that views and sorts the user's own media folders. It decodes files from those folders, which may be hostile. The main process sets the window's web preferences and content security policy, locks navigation and window.open, blocks network egress from the renderer, controls DevTools, decides when a page may close or restart the window, and answers the renderer over IPC: among others it runs ffprobe and ffmpeg on paths the renderer names, removes temporary folders it made, and loads a CLIP model.

This folder holds a code-only export:
- main.js, whole. Lines 1-36, 55-61, 316-414 and 476-1151 were reviewed before (the file reads): read them as
  context and spend your effort on the rest;
- preload.js: the bridge the renderer sees;
- clip-image.js, main/window-mode.js, app-menu.js, media-formats.js;
- ipc-guard.js and path-grants.js: context, reviewed before (the IPC argument checks and the path grants);
- tests/: the unit tests main-hardening, bridge-surface, window-mode and launch-env, and the end-to-end tests
  under tests/e2e/: read them to see what is pinned.
Nothing in the export is masked.

Rules for this task:
- Read only the files in this folder. Do not open files outside this folder, run terminal commands, browse the web,
  or change the files.
- You have an export, not the repository. When a point depends on code you cannot see, say so.

Write your answer to a new file in this folder named findings-gemini.md:
1. First line: "Model: " followed by the model you run as, if you know it.
2. One section per question below, in order, each answer with file:line evidence. Say plainly when the code
   already handles the case.
   a. How far do the window's web preferences (sandbox, context isolation, node integration) and the preload limit what a renderer compromised by a crafted media file could do? What would you change, and what would it cost?
   b. Can anything get past the will-navigate and window.open lock: a redirect, a query or fragment, an iframe, executeJavaScript on a page loaded from file://, or DevTools opening in a packaged build? Which of the handlers a hardened Electron app sets does it have, and which not?
   c. Network egress: which ways out of the app remain open, from the renderer (DNS prefetch, file:// and other schemes, WebRTC) and from the main process (the model download included), and how is what is downloaded checked?
   d. The ffprobe and keyframe handlers: could a path be read as an option, could an input reach another protocol, are the bounds complete, does every call have a timeout, and can the file change between its check and its read?
   e. Can the recursive removal of keyframe folders ever reach anything but a folder the main process made (case or normalisation tricks, a link inside, a temporary folder that is itself a link)? Do temporary folders leak after a crash or a quit?
   f. The CLIP handlers: does every path decode within clip-image's bounds? Is every binary argument capped in size? Are loading, unloading and the polling loop safe against races?
   g. Close and restart trust: could a page trap, force-close or relaunch the window? Are the renderer's error logs sanitised like its performance logs?
   h. Does every preload method match the main process's argument checks, with no listener left without its clean-up?
3. Other real problems you notice on the way (wrong logic, unhandled failures, security holes, tests that cannot
   fail), each with file:line, how it fails, and the smallest fix.
4. Mark every finding high, medium or low, say how sure you are, and name the test that would pin it.
Skip style and wording preferences. Write no other file.
```

## Picked up

Kept (row 51): 35 findings. The ones a planted folder or an ordinary use can reach were checked in the code, one of them by a probe on made-up files. Repaired: the video tools are held to the containers of the videos the app lists, and every probe has a time limit. In BACKLOG: six entries, three of them security, kept short there. Known already: device permissions. Not taken: those that need hostile code already running in the page and that the app's design accepts (the sandbox, the close handshake), other systems than Windows, and two that an earlier check had disproved (the name check of Apply, the folding of extensions). The rest was read, not checked.
