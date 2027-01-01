# AI Pro request: native JPEG XL in Chromium and Electron (Claude Duet)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: dropped 2027-01-01: no plan for it yet
**For**: media_viewer
**App**: Claude Duet
**Owner minutes**: 5
**Runs long**: yes
**Serves**: v2 P4d, the JPEG XL decode pool (`../media_viewer/docs/planning/ROADMAP.md:41`), and "Smooth animated-JXL playback via pipelined / look-ahead frame decode" (`../media_viewer/docs/planning/BACKLOG.md:386`)
**Deadline**: 2026-12-24
**Uploads**: none
**Save the result as**: the Google Sheet "media_viewer — native JPEG XL (Duet, 2026-12-19)", which Duet writes
**Data check**: a general question about public software

## Prompt

```text
Research, as of December 2026, the state of native JPEG XL support in Chromium and Electron. Cover whether Chrome decodes JPEG XL by default or behind a flag, from which version, and with which decoder (libjxl or the Rust jxl-rs); which Electron release first ships that Chromium, and whether Electron enables it; support for animated and progressive JPEG XL in img, createImageBitmap and canvas; reported performance on large animated files compared with WASM decoders such as jxl-oxide; and Windows 11's own JPEG XL codec. Also confirm whether libjxl's lossless JPEG recompression still guarantees bit-exact reconstruction with djxl. Cite Chromium's issue tracker, Chrome Platform Status, Electron release notes and libjxl's docs.

Write the result into the Google Sheet "media_viewer — native JPEG XL (Duet, 2026-12-19)": one row per component with the columns Component, Version, Status (default, flag or none), Animated, Progressive, Notes, Source URL, Date. Only read public pages: do not sign up for anything, submit any form, send any message or buy anything.
Do not open any file in Google Drive except the Doc or Sheet named here.
```

## Picked up

Kept (row 67 of the 2026-12-18 top-up), not read here: v2 P4d, the JPEG XL decode pool, is in block 4 of the 2027 plan (early August). Read it before P4d starts: by the hub's record, Electron 45 is the first stable release with a browser decoder for JPEG XL, which could make the pool unneeded.
