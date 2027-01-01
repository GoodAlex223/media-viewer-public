# AI Pro request: media_viewer — a cut-off that keeps 99% of likes fact-check (Claude Duet)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Claude Duet
**Owner minutes**: 3
**Runs long**: yes
**Serves**: "Measure how well the AI sort puts would-be likes at the top, on the user's large collection" (`../media_viewer/docs/planning/TODO.md:64`), whose note sets its measure, clearance at 1% (`:69`); it checks row 43's report before the project relies on it
**Deadline**: 2026-12-31
**Uploads**: none
**Save the result as**: the Google Sheet "media_viewer — a cut-off that keeps 99% of likes fact-check (Duet, 2026-12-29)", which Duet writes
**Data check**: the Doc it reads is the owner's own Deep Research report built from public sources, with no personal data, credentials or code

## Prompt

```text
Fact-check a research report: the Google Doc "media_viewer — a cut-off that keeps 99% of likes (Deep Research, 2026-12-26)" (https://docs.google.com/document/d/1dWzS4dRnZYFV227QAUIDwP9DGCYwwjaZk2w1vS2UGmE/edit). If you cannot open it, stop and say so.

1. List the 20 to 30 claims in it that a reader would act on, in this order. First, what the guarantee rests on: the Neyman-Pearson umbrella algorithm and what separates it from split conformal prediction and conformal risk control; the assumptions in section 2 (calibration items drawn at random from the library being filtered, so that past favorites break the guarantee unless corrected for; the ranker frozen first; near-duplicates grouped); and the July 2026 result that labels from above the cut-off alone cannot certify the misses. Second, the label savings that a named study reports (Spertus et al., ATLAS, Fogliato et al., arXiv:2612.26192). Third, the 2026 papers on personal rankers built on frozen image embeddings (Ryu and Yanaka; Dursun et al.; Bai et al.; Li et al., arXiv:2611.22564; arXiv:2612.39597; arXiv:2609.35470): that each exists as the report describes it, and its accuracy figures. Last, which stopping rules the January 2026 comparison (Repke et al.) found to stop too early. Leave out the plain sample sizes (299, 473, 628 and the finite-library ones): they have been recomputed and are right. Leave out also every figure whose only source is number 2 in the works cited ("unknown_url"): those are the report's own calculations, with no study to find. Prefer specific facts (numbers, prices, limits, dates, study results) to general statements.
2. Check each claim at a primary source as of December 2026: the provider's or project's own page, or the paper. Open the source the report cites first; if it is not primary, or does not say what the report says, find one that does. A community guide is secondary however popular.
3. Rate each claim: upheld (a primary source says it), overstated (partly true, or out of date), wrong (a primary source says otherwise), or unverified (no primary source found).

Write the result into the Google Sheet "media_viewer — a cut-off that keeps 99% of likes fact-check (Duet, 2026-12-29)" (https://docs.google.com/spreadsheets/d/1y21vvjDpmtoLTHcXpTyUbQ93kME7XLQcjkkz-dWIkjs/edit), which exists and is empty; do not make a new one. Tab Claims, one row per claim: Claim, Report section, Report's source, Verdict, Primary source checked (URL), Source date, What the source says. Tab Summary: the count of each verdict, every claim rated wrong or overstated with the correct fact, and which parts of the report are safe to rely on. Only read public pages and that Doc: do not sign up for anything, submit any form, send any message or buy anything.
Do not open any file in Google Drive except the Doc and the Sheet named here.
```

## Picked up

Kept (row 105): 30 claims, 16 upheld, 11 overstated, 3 wrong. Used: the exact binomial rule with a fresh random sample (299 likes with none below the cut, 473 with one, 628 with two), the ranker frozen first, bursts counted as one, and part of the sample taken below the cut. Not used: any saving of labels, and "10 to 40 ratings are enough". Recorded on TODO 🟠 "Measure how well the AI sort puts would-be likes at the top…".
