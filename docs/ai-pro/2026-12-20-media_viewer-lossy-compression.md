# AI Pro request: lossy compression to a target size or quality

<!-- A closed copy of a request the AI Pro hub wrote and ran for this project (its 2026-12-18 top-up).
     The hub's file is the original. Trimmed for this public repo: how the hub runs the tool. -->

**Status**: dropped 2027-01-01: no plan for it yet
**For**: media_viewer
**App**: Gemini app (Deep Research), with Search as its only source
**Owner minutes**: 5
**Runs long**: yes
**Serves**: "Add lossy compression to a target percentage, file size or resolution, per media type" (`../media_viewer/docs/planning/BACKLOG.md:192`)
**Deadline**: 2026-12-21
**Uploads**: none
**Save the result as**: Export to Docs, titled "media_viewer — lossy compression to a target (Deep Research, 2026-12-20)"
**Data check**: a general question from public sources: no project name, code, user data or person

## Prompt

```text
Research, as of December 2026, how a desktop app can shrink local images and videos to a target the user
chooses (a percentage, a file size or a resolution) while checking the quality.

1. Still images (JPEG, PNG, WebP, AVIF, JPEG XL): which encoders and settings give the best quality per byte
   today, and which methods hit a target file size (a search over the quality setting, or a perceptual
   metric target)?
2. Which perceptual quality metrics (SSIMULACRA2, Butteraugli, VMAF, SSIM and others) are validated against
   human ratings, and what are their speed, licences and "visually lossless" thresholds?
3. Video: which ffmpeg approaches (CRF, two-pass to a target size, VMAF-targeted encoding, SVT-AV1, x265,
   hardware encoders) fit a target size or resolution, with their time and quality trade-offs on a
   consumer PC?
4. How do existing tools run batch lossy compression safely (keeping the original until the result is
   checked), and what are the known failure cases (metadata, colour profiles, animated files)?

Cite codec and library documentation, peer-reviewed papers or benchmark reports, and maintainers' write-ups.
End with a decision table (media type, encoder, metric, target-size method, risks) and what to try first.
```

## Picked up

Kept (row 98 of the 2026-12-18 top-up), not read here: the 2027 plan leaves lossy compression out. The BACKLOG entry it serves points to it. Read its fact-check first (row 9).
