# AI Pro request: Downloader research for the Fetch module: bundling, licences and alternatives

<!-- A request for the owner's weekly AI Pro sitting (the hub's sitting design,
     ~/Projects/ai-pro-hub/docs/superpowers/specs/2026-11-29-ai-pro-sitting-design.md § 5). Copy it to
     docs/ai-pro/YYYY-MM-DD-<slug>.md in the requesting project and fill in every field. The hub reads
     the fields by their bold labels: keep the labels as they are. Status takes `open`,
     `done YYYY-MM-DD` or `dropped YYYY-MM-DD: <reason>`, and only the requesting project changes it.
     One request is one item of at most about 20 minutes of the owner's time; bigger work is a project
     task or a hub brief. -->

**Status**: done 2026-12-26
**App**: Gemini app (Deep Research), gemini.google.com → Deep Research
**Owner minutes**: 5
**Runs long**: yes (Deep Research)
**Serves**: `docs/planning/BACKLOG.md:135` "Run the downloader research for the Fetch module: the 2026-10-22 session never ran": the questions `media_parser` has not settled (bundling into the Electron app, licences, alternatives), for the v2 spec's Fetch charter and D14 (`docs/superpowers/specs/2026-10-22-v2-modules-design.md` § 12.5, § 17)
**Deadline**: none
**Uploads**: none
**Save the result as**: Export to Docs
**Data check**: Generic site categories only, with no URLs, site names or site lists; the app and `media_parser` are described at design level only, with no code, paths or config; nothing personal. The owner asked for this request (AI Pro hub, 2026-11-29). The report is a lead: each claim is checked at its source at pick-up.

## Prompt

```text
I am planning a "Fetch" feature for a desktop media viewer and need a cited research report to choose how it gets media from the web.

Context (settled; do not research these):
- The viewer is an Electron app for Windows. Its page (renderer) has no network access; only the Electron main process may start other programs. The app is MIT-licensed, and its source will be public on GitHub.
- A separate Python 3.11+ program by the same developer already does the downloading. It routes each URL to gallery-dl, to yt-dlp (with Node.js as yt-dlp's JavaScript runtime and ffmpeg for merging), to a direct download, or to an HTML page scan, optionally rendered in headless Chromium through Playwright. It runs gallery-dl and yt-dlp as "python -m" child processes, lets each tool read its own config file for cookies, resumes broken transfers, never overwrites files, and keeps a download archive. It is not public yet and has no licence file.
- The plan: the user pastes links or imports a list of links; the files are downloaded into one "Inbox" folder; the user then rates them in the viewer. Downloads would run as child processes started by the Electron main process.
- Site categories in scope: image boards and tag-based galleries, artist and creator gallery sites, video platforms, social-media posts, forums and threads, and ordinary web pages with images.

Questions. Answer each with sources, preferring primary sources (official documentation, licence texts, repositories, release notes), and say plainly where something is unclear or unverified.

1. Bundling. What are the practical ways to ship and run this Python-based stack (gallery-dl, yt-dlp, ffmpeg, a JavaScript runtime for yt-dlp, optionally Playwright's Chromium) with or beside a Windows Electron app?
   a. The user installs the tools (pip, winget, Scoop, or the tools' standalone .exe files) and the app points at them.
   b. The app downloads the tools' own standalone Windows builds on first use and keeps them updated.
   c. The app embeds a Python runtime (for example Python's embeddable package or python-build-standalone) with the packages installed into it.
   d. The developer's program is frozen into an executable (PyInstaller, Nuitka) and shipped with the app.
   For each option: installer and download size, first-run cost, how the tools stay up to date (yt-dlp needs frequent updates as sites change; its update command and nightly channel), antivirus false positives for frozen Python executables and how projects reduce them, code-signing needs, and how existing desktop or Electron front ends for yt-dlp or gallery-dl do it (name them, with links).
   e. What yt-dlp currently requires on Windows for a JavaScript runtime and for ffmpeg, with versions.

2. Licences. The app is MIT-licensed and its source will be public. Consider gallery-dl (GPL-2.0), yt-dlp (Unlicense, plus the licences of the dependencies it bundles or uses), ffmpeg builds (LGPL builds versus GPL builds, including the builds yt-dlp recommends), Playwright and Chromium, and Node.js or Deno.
   a. When the app (i) only runs a tool the user installed, (ii) downloads the tool at run time, or (iii) bundles the tool in its installer: is that "mere aggregation" or running a separate program, or does it make a combined or derivative work? Use the FSF's GPL FAQ on plug-ins and subprocesses and any other authoritative source.
   b. In each case, what must the app ship or show: licence texts, notices, a written offer of source, attribution?
   c. If the developer's own Python downloader imports gallery-dl or yt-dlp as libraries, or only runs them as child processes, must that program be GPL-licensed when it is shipped with the app?

3. Alternatives. Which other maintained downloaders or libraries cover the same site categories? Compare them with gallery-dl and yt-dlp on site coverage, maintenance health (release cadence, open issues, active contributors in the last 12 months), licence, Windows support, and how another program can drive them (command line with JSON output, progress reporting, library API). Include JavaScript or Node.js options that would avoid a Python dependency, and say honestly where they fall short. Include self-hosted download services (for example cobalt) and their terms of use. Include existing desktop front ends for these tools, and what they do well or badly (progress reporting, tool updates, importing browser cookies safely, the most common user complaints).

Output: one section per question; a comparison table for question 1 and one for question 3; a short recommendation for the setup described above, with its trade-offs; and a list of open risks. Cite every factual claim, and flag anything you could not verify.
```

## Picked up

G3 (2026-12-26, [design](../superpowers/specs/2026-12-26-g3-ai-pro-results-design.md), whose § 4 has each verdict with its source).

- **Held**: gallery-dl is GPL-2.0-only and has moved to Codeberg; yt-dlp's Windows `.exe` is GPLv3+ as a whole; yt-dlp needs Python 3.11+ and a JavaScript runtime for full YouTube support, with only Deno on by default; reading Chrome's cookies fails on Windows; Apache-2.0 and GPLv2 do not mix, by the FSF's reading.
- **Did not hold**: that `media_parser` runs gallery-dl only as a child process, and so can be MIT as it is. Three of its files import gallery-dl, one of them a test. The mistake is this prompt's: its context said so.
- **Not taken**: having the app download the tools, a Python runtime and ffmpeg on first use. That advice assumes a packaged app for non-technical people; this one runs from source.
- **Not checked, not relied on**: installer sizes, antivirus detections, code-signing prices, the survey of other desktop apps, and the FSF's FAQ on child processes (gnu.org did not answer on 2026-12-26).
- **Result**: Fetch runs `media_parser` as its only downloader (the user's decision, 2026-12-26).
