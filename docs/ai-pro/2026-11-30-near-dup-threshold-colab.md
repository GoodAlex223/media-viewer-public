# AI Pro request: Tune the near-duplicate threshold and compare DINOv2's fp32 and bnb4 files on a public benchmark

<!-- A request for the owner's weekly AI Pro sitting (the hub's sitting design,
     ~/Projects/ai-pro-hub/docs/superpowers/specs/2026-11-29-ai-pro-sitting-design.md § 5). Copy it to
     docs/ai-pro/YYYY-MM-DD-<slug>.md in the requesting project and fill in every field. The hub reads
     the fields by their bold labels: keep the labels as they are. Status takes `open`,
     `done YYYY-MM-DD` or `dropped YYYY-MM-DD: <reason>`, and only the requesting project changes it.
     One request is one item of at most about 20 minutes of the owner's time; bigger work is a project
     task or a hub brief. -->

**Status**: done 2026-12-26
**App**: Colab, colab.research.google.com → File → Upload notebook, then Runtime → Change runtime type → T4 GPU
**Owner minutes**: 8
**Runs long**: yes (a Colab run of about 40-60 minutes; keep the tab open)
**Serves**: `docs/research/2026-10-22-ai-sorting.md:112` (Recommendation step 2: "Tune the threshold on real folders") and `:388` (§ 5: "Any model change must ship fp32 (or fp16 on a GPU) or bnb4 files and check fidelity first"; DINOv2 has no bnb4 measurement), for `docs/planning/BACKLOG.md:833` 🟤 [2026-10-27] "Group copies: find near-duplicates with DINOv2-small fp32, as a `similarity` grouper (v2 P4c)"
**Deadline**: none
**Uploads**: `prototypes/ai-sorting/colab/near-dup-threshold.ipynb`
**Save the result as**: the Colab download `media-viewer-near-dup-2026-11-30.zip` (about 90 MB, into the Downloads folder; not into `docs/ai-pro/`)
**Data check**: Public datasets (Oxford Flowers 102, and the texture classes of DTD that do not show people) and public model files (`facebook/dinov2-with-registers-small`, Apache-2.0) only; none of the owner's media and no faces; the notebook is new code written for this request, with no app code, paths or data in it, sent with the owner's OK (AI Pro hub, 2026-11-29); its result file holds no images.

## Prompt

```text
1. In Colab: File > Upload notebook, and choose near-dup-threshold.ipynb.
2. Runtime > Change runtime type > T4 GPU > Save.
3. Runtime > Run all. If Colab warns that the notebook was not written by Google, choose "Run anyway".
4. Leave the tab open for about 40-60 minutes. The last cell prints a report and downloads
   media-viewer-near-dup-2026-11-30.zip. If no download starts, open the Files pane (folder icon on the left),
   right-click that file and choose Download.
5. If a cell fails, copy its error text into the sitting record; the project fixes the notebook and files a new request.
```

## How the notebook works (for the pick-up)

Written by the project and checked end to end on a CPU in its smoke mode (`MV_NEAR_DUP_SMOKE=1`, generated
pictures, transformers 5.24.1, torch 2.15, onnxruntime 1.32) before filing; that run's numbers mean nothing. Its
first cells fix the rules before any real number. One rule changed after that smoke run: the bnb4 bar was first
median >= 0.98 and minimum >= 0.90, the smoke run scored a median of 0.958, and the bar was set to the research's
precedent; the owner kept the change (2026-11-30) and the notebook records it. The rules: thresholds from one half of the images, results on the other; the
suggested threshold at a false-pair rate of 1e-6 (about 200 false pairs in a 20,000-file folder); and the bnb4
pass rule (median cosine >= 0.95 and minimum >= 0.85 against PyTorch fp32, and copy recall at 1e-5 at most 0.01
below the fp32 ONNX file's). It exports `model.onnx` (fp32) and `model_bnb4.onnx` (NF4, block 64) with fixed
224 x 224 position embeddings, and fetches the community files the research used, for a fidelity check only.

## Picked up

G3 (2026-12-26, [design](../superpowers/specs/2026-12-26-g3-ai-pro-results-design.md) § 5). The full run: 12,269 images, 1,521 seconds.

- **Held, with a limit**: the bnb4 file fails the rule fixed before the run. Its median (0.954) and minimum (0.853) cosine pass, but at a false-pair rate of 1e-5 it finds 4.2 points fewer copies than fp32 (0.598 against 0.640), and the rule allowed 1. About 47 top pairs of a 3,060-image subset decide that gap, and they likely hold duplicates too (the run lists none for the subset); at 1e-4 the gap is 0.4 points (0.9132 against 0.9090), inside the rule. fp32 stays as the safe choice.
- **Did not hold**: the suggested threshold, 0.9752 at 1e-6, and the 48% of copies found there. The datasets hold duplicates of their own, which the run counts as false pairs. Its top 50 "false" pairs are 31 distinct pairs of photos; all 31 were viewed, and every one is the same picture or the same subject shot moments apart.
- **Useful for P4c**: a rate of 1 in 1,000, where the research measured 99.6%, would give about 188,000 false pairs in a 20,000-file folder (this run's estimate), so P4c needs a far stricter rate. A benchmark for it must first be cleared of its own duplicates.
- **Result**: no threshold taken; P4c tunes on a real folder, as the spec already said. The exported model files are not used.
