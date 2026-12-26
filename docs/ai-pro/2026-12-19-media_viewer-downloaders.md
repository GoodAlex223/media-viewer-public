# AI Pro request: open-source media downloaders for the Fetch module (media_viewer, Claude Duet)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2026-12-26
**For**: media_viewer
**App**: Claude Duet
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Run the downloader research for the Fetch module: the 2026-10-22 session never ran" (`docs/planning/BACKLOG.md`), which v2 P3b waited on
**Deadline**: 2026-12-24
**Uploads**: none
**Save the result as**: the Google Sheet "media_viewer — media downloaders (Duet, 2026-12-19)"
**Data check**: public sites and tools only; no site list, code or path of the user's

## Prompt

```text
Research, as of December 2026, the open-source media downloaders a Windows Electron app could drive to save media from links into a local folder. Cover at least yt-dlp and gallery-dl, plus credible alternatives you find. For each: licence, and whether an MIT-licensed app may bundle it or should only call it as a separate executable; release cadence and maintainer health during 2026; support for YouTube, TikTok, X, Instagram, Reddit and Civitai; how to drive it (CLI flags, JSON metadata output, progress reporting, Python API); cookie and login handling; rate-limit and terms-of-service risks. Add lessons from existing desktop GUIs built on these tools, and end with a ranked recommendation. Cite project repositories, licence files and official docs.

Write the result into the Google Sheet "media_viewer — media downloaders (Duet, 2026-12-19)": one row per tool with the columns Tool, Licence, Bundle or call, Last release, Cadence, YouTube, TikTok, X, Instagram, Reddit, Civitai, JSON and progress, Cookies and login, Risks, Source URLs; and a second tab named Summary with the ranking. Only read public pages: do not sign up for anything, submit any form, send any message or buy anything.
Do not open any file in Google Drive except the Doc or Sheet named here.
```

## Picked up

Kept (row 64). G3 (2026-12-26, [design](../superpowers/specs/2026-12-26-g3-ai-pro-results-design.md)) read it beside this repo's own request on the same question.

- **Held**: the same two engines as the other report, yt-dlp for video and gallery-dl for images; the licences of both; a JavaScript runtime for YouTube; Chrome's cookies failing on Windows; gallery-dl's Civitai support, with a gap the sheet does not name (a model page stops after 20 images, gallery-dl #9969).
- **Not taken**: both tools as executables the app downloads and updates. Fetch runs `media_parser`, which already has both (the user's decision, 2026-12-26).
- **Not checked, not relied on**: release counts, the per-site columns other than Civitai, the lessons from desktop apps, and the other four tools.
