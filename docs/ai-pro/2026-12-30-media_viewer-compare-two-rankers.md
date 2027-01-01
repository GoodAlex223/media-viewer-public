# AI Pro request: media_viewer — telling two rankers apart with few ratings (Deep Research)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Gemini app (Deep Research), with Search as its only source
**Owner minutes**: 2
**Runs long**: yes
**Serves**: "Measure how well the AI sort puts would-be likes at the top, on the user's large collection" (`../media_viewer/docs/planning/TODO.md:64`), whose neutral ratings decide between two models, so "the plan sizes the sample for the difference it must detect" (`:67`); January starts from this test (`../media_viewer/docs/planning/WEEKLY.md:23`)
**Deadline**: 2027-01-04
**Uploads**: none
**Save the result as**: Export to Docs, titled "media_viewer — telling two rankers apart with few ratings (Deep Research, 2026-12-30)"
**Data check**: a general question from public sources: no project name, code, folder, file, score or person

## Prompt

```text
Research, as of December 2026, how to tell which of two rankers orders one person's files better, from as few fresh ratings as possible. The files are a personal library of images and videos. Both rankers learned from the same past likes and dislikes; the person then rates new files (like or not) in an order neither ranker chose. The result decides the test's measure, number of ratings and pass mark, which are fixed before the first rating.

1. Which measure fits (ROC AUC, average precision, lift in the top tenth, likes lost below a cut-off) when liked files are 20%, 50% or 95% of a folder? Which shows a small true difference soonest, and which mislead at such rates?
2. How is the difference tested on the same files: DeLong's test, a paired bootstrap, a permutation test? How do they behave with 100 to 500 ratings, and when bursts or near-duplicates make files dependent?
3. How many ratings show a gain of 0.02, 0.05 or 0.10 in ROC AUC at those like rates, from a starting ROC AUC of 0.70 and of 0.80, with 80% power at the 5% level, given that the two rankers' scores are correlated? How is "no worse in any folder, better in at least one" tested over two or three folders?
4. What needs fewer ratings without bias: rating only files the rankers disagree on, interleaving, stratified or weighted sampling, stopping early by a valid sequential test? What does each cost in trust, or in using the ratings again?

Cite papers and statistical software's documentation first, then dated reports. Give each figure's source, date and assumptions, or say none exists. Work one example through with numbers, so that a short Python simulation can repeat it. Leave out how to train rankers, how to certify a cut-off that keeps 99% of the likes, and online tests with many users. End with a table (method, what it measures, ratings needed, assumptions, when it fails, source), the measure, number of ratings and pass mark to use and why, what is not known and what would change that choice, and at most seven ranked steps.
```

## Picked up

Kept (row 145), read through the hub's checked summary, which repeated its figures with a script. Proposed for the ranking test's spec, not decided: one ROC AUC on one folder named beforehand, ratings in random order until likes × dislikes ÷ ratings reaches 70, and one paired DeLong test at the end. First the correlation of the two rankers' scores on folders already sorted. Recorded on TODO 🟠 "Measure how well the AI sort puts would-be likes at the top…". The 17 known-answer tests the hub wrote beside it are in `prototypes/ai-sorting/known-answers/`.
