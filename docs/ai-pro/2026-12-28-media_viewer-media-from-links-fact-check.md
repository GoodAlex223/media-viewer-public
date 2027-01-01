# AI Pro request: media_viewer — showing media from links fact-check (Claude Duet)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: dropped 2027-01-01: no plan for it yet
**For**: media_viewer
**App**: Claude Duet
**Owner minutes**: 3
**Runs long**: yes
**Serves**: "Show media from links without downloading it, or download it and delete it afterwards" (`../media_viewer/docs/planning/BACKLOG.md:168`); it checks row 32's report before the project relies on it
**Deadline**: 2026-12-31
**Uploads**: none
**Save the result as**: the Google Sheet "media_viewer — showing media from links fact-check (Duet, 2026-12-28)", which Duet writes
**Data check**: the Doc it reads is the owner's own Deep Research report built from public sources, with no personal data, credentials or code

## Prompt

```text
Fact-check a research report: the Google Doc "media_viewer — showing media from links (Deep Research, 2026-12-25)" (https://docs.google.com/document/d/1tPvp-irl1vxtUAMtiQem-jrEXCCNqSDktOGjtT8R5Z8/edit). If you cannot open it, stop and say so.

1. List the 20 to 30 claims in it that a reader would act on, chiefly which official embeds and APIs each platform offers today, what its terms say about embedding, streaming and temporary copies, what yt-dlp and gallery-dl can do without saving to disk, the URL lifetimes and anti-bot barriers, and the three blueprint rules. Prefer specific facts (numbers, prices, limits, dates, study results) to general statements.
2. Check each claim at a primary source as of December 2026: the provider's or project's own page, or the paper. Open the source the report cites first; if it is not primary, or does not say what the report says, find one that does. A community guide is secondary however popular.
3. Rate each claim: upheld (a primary source says it), overstated (partly true, or out of date), wrong (a primary source says otherwise), or unverified (no primary source found).

Write the result into the Google Sheet "media_viewer — showing media from links fact-check (Duet, 2026-12-28)" (https://docs.google.com/spreadsheets/d/1vgIe7lCHeu-4kLeYlyPNmRxX8V7T4o_bbSbbY0bJXYc/edit), which exists and is empty; do not make a new one. Tab Claims, one row per claim: Claim, Report section, Report's source, Verdict, Primary source checked (URL), Source date, What the source says. Tab Summary: the count of each verdict, every claim rated wrong or overstated with the correct fact, and which parts of the report are safe to rely on. Only read public pages and that Doc: do not sign up for anything, submit any form, send any message or buy anything.
Do not open any file in Google Drive except the Doc and the Sheet named here.
```

## Picked up

Kept (row 81), not read here: closed with the report it checks (row 32).
