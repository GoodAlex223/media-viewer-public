# AI Pro request: media_viewer — multilingual image-text search models (Claude Duet)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: dropped 2027-01-01: no plan for it yet
**For**: media_viewer
**App**: Claude Duet
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Add a text search module: type a query, get the saved media that match it best" (`../media_viewer/docs/planning/BACKLOG.md:101`): the non-English queries its research left open
**Deadline**: 2026-12-31
**Uploads**: none
**Save the result as**: the Google Sheet "media_viewer — multilingual image-text search models (Duet, 2026-12-24)", which Duet writes
**Data check**: a general question about public rules, laws and products

## Prompt

```text
Research, as of December 2026, image-text embedding models that can run locally on a consumer Windows PC (exportable to ONNX) and handle search queries in Ukrainian and Russian as well as English: SigLIP 2, multilingual CLIP variants (for example from OpenCLIP or M-CLIP), and others. For each give the languages it supports, published retrieval scores per language and their source, the size of its text and image encoders, the licence of its code and weights, whether an ONNX export exists, its CPU speed, and which local photo managers use it. Also say how existing local photo managers (for example Immich or PhotoPrism) handle non-English and video search. Cite model cards, papers and project documentation, and date each claim.

Write the result into the Google Sheet "media_viewer — multilingual image-text search models (Duet, 2026-12-24)": one row per model with the columns Model, Languages, Retrieval score per language and source, Text and image encoder size, Licence, ONNX available, CPU speed, Apps using it, Source URL, Date. Only read public pages: do not sign up for anything, submit any form, send any message or buy anything.
Do not open any file in Google Drive except the Doc or Sheet named here.
```

## Picked up

Kept (row 22), not read here: the 2027 plan leaves text search out. The BACKLOG entry it serves points to it.
