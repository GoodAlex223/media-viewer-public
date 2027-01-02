# AI Pro request: media_viewer — local image and video upscalers (Deep Research)

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-23 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: dropped 2027-01-01: no plan for it yet
**For**: media_viewer
**App**: Gemini app (Deep Research), with Search as its only source
**Owner minutes**: 0
**Runs long**: yes
**Serves**: "Set each file's compression from its AI score: less for files likely kept, none or even an increase for the best" (`../media_viewer/docs/planning/BACKLOG.md:154`): the increase side, which needs a new model
**Deadline**: 2026-12-28
**Uploads**: none
**Save the result as**: Export to Docs, titled "media_viewer — local image and video upscalers (Deep Research, 2026-12-25)"
**Data check**: a general question from public sources: no project name, code, user data or person

## Prompt

```text
Research, as of December 2026, image and video upscaling models that a desktop app could run locally on a consumer Windows PC.

1. Which models are current (for example Real-ESRGAN and its variants, SwinIR, HAT, waifu2x, Real-CUGAN, and video models), and which ship as ONNX, DirectML or a standalone binary that an app can bundle?
2. What are the licences of their code and of their weights, and do they allow redistribution inside an app?
3. How large are they, how fast do they run on a mid-range GPU and on CPU alone, and how much memory do they need?
4. What do independent evaluations say about their quality, and which artefacts (over-sharpening, invented detail, faces, text) do users report?

Cite model cards, repositories, papers and independent comparisons, and date each claim. End with a table (model, image or video, code licence, weights licence, size, runtime, speed, memory, quality evidence, artefacts, last release).
```

## Picked up

Kept (row 31), not read here: nothing in the 2027 plan upscales. The BACKLOG entry it serves points to it. Read its fact-check first (row 83).
