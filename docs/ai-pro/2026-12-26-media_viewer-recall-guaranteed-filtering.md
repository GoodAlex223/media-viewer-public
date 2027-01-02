# AI Pro request: media_viewer — a cut-off that keeps 99% of likes (Deep Research)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: done 2027-01-01
**For**: media_viewer
**App**: Gemini app (Deep Research), with Search as its only source
**Owner minutes**: 1
**Runs long**: yes
**Serves**: "Measure how well the AI sort puts would-be likes at the top, on the user's large collection" (`../media_viewer/docs/planning/TODO.md:64`), whose note sets its measure, clearance at 1% (`:69`)
**Deadline**: 2026-12-28
**Uploads**: none
**Save the result as**: Export to Docs, titled "media_viewer — a cut-off that keeps 99% of likes (Deep Research, 2026-12-26)"
**Data check**: a general question from public sources: no project name, code, user data or person

## Prompt

```text
Research, as of December 2026, how to set a cut-off on a ranker's scores so that at most 1% of the items a person would keep fall below it, and how to certify that with few labels, for a personal library of more than 100,000 image and video files ranked by a preference model.

1. How do technology-assisted review in e-discovery and screening for systematic reviews certify a recall target (stopping rules, quality-control samples)?
2. How can conformal prediction, selective classification or Neyman-Pearson classification place a threshold with a guaranteed miss rate, and what assumptions do they need?
3. How many labelled positives are needed to certify a 1% miss rate with 95% confidence, and how much do sequential or stratified sampling reduce that?
4. What is reported about personal preference rankers built on frozen image embeddings (for example classifiers on CLIP embeddings trained on one person's likes): their typical accuracy and how they are evaluated?

Cite papers and practitioners' guides with dates. End with a table (method, guarantee, labels needed, assumptions, fit for one person's library) and a recommended procedure.
```

## Picked up

Kept (row 43), read through its fact-check (row 105), as the hub advises. What the safe pile may use, and what not, is on TODO 🟠 "Measure how well the AI sort puts would-be likes at the top…".
