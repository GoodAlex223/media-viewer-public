# AI Pro request: a fact-check of the Deep Research report "media_viewer — lossy compression to a target (Deep Research, 2026-12-20)" (Claude Duet)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: dropped 2027-01-01: no plan for it yet
**For**: media_viewer
**App**: Claude Duet
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Add lossy compression to a target percentage, file size or resolution, per media type" (`../media_viewer/docs/planning/BACKLOG.md:223`), still open; it stood at `:192` when row 98 was filed; it checks the 2026-12-18 top-up's row 98 before the project relies on it
**Deadline**: 2026-12-31
**Uploads**: none
**Save the result as**: the Google Sheet "media_viewer — lossy compression to a target fact-check (Duet, 2026-12-23)", which Duet writes
**Data check**: the Doc it reads is the owner's own Deep Research report built from public sources, with no personal data, credentials or code

## Prompt

```text
Fact-check a research report. Open the Google Doc "media_viewer — lossy compression to a target (Deep Research, 2026-12-20)"
(https://docs.google.com/document/d/1hBYmjM3PI5P5_mWiTiJAPxDjov_UY24cQp7B8ZpXgcM/edit). If you cannot open it, stop and say so.

1. List the 20 to 30 claims in it that a reader would act on, chiefly the still-image encoder settings and target-size methods it gives, the perceptual metrics with their human validation, speed, licences and thresholds, ffmpeg's approaches to a target size or resolution and their trade-offs on a consumer PC, and the failure cases of batch compression it names. Prefer specific facts
   (numbers, prices, limits, dates, rules, legal statements, product features) to general statements.
2. Check each claim at a primary source as of December 2026: the provider's, regulator's, court's or
   project's own page, the law's text, or the paper. Open the source the report cites first; if it is not
   primary, or does not say what the report says, find one that does. A provider's own documentation, help
   pages and release notes count as primary; a community guide is secondary however popular.
3. Rate each claim: upheld (a primary source says it), overstated (partly true, or out of date), wrong
   (a primary source says otherwise), or unverified (no primary source found).

Write the result into the Google Sheet "media_viewer — lossy compression to a target fact-check (Duet, 2026-12-23)": a tab Claims with one row per claim and the columns
Claim, Report section, Report's source, Verdict, Primary source checked (URL), Source date, What the source
says; and a tab Summary with the count of each verdict, every claim rated wrong or overstated with the
correct fact, and a short note on which parts of the report are safe to rely on. Only read public pages and
that Doc: do not sign up for anything, submit any form, send any message or buy anything.
Do not open any file in Google Drive except the Doc or Sheet named here.
```

## Picked up

Kept (row 9), not read here: closed with the report it checks (row 98).
