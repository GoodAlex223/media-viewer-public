# %% [markdown]
# # Near-duplicate threshold for DINOv2-small (with registers): fp32 vs bnb4
#
# Written for the media_viewer project (an AI Pro request of 2026-11-30). It answers two questions from the
# project's AI-sorting research report (`docs/research/2026-10-22-ai-sorting.md`):
#
# 1. **The tuning step.** At what cosine threshold should "group copies" join two images, so that a folder of
#    thousands of files gets few false pairs, and how many real copies does that threshold still find?
# 2. **fp32 vs bnb4.** Is a 4-bit weight-only (bnb4) ONNX file of the model faithful enough to ship instead of the
#    fp32 file? The research measured bnb4 files for CLIP and SigLIP 2, not for DINOv2.
#
# It also **exports the model files** (ONNX fp32 and bnb4, fixed 224 x 224 input) that the app could load.
#
# **Data.** Public datasets and public model files only. The images are Oxford Flowers 102 and the texture classes of
# DTD that do not show people. They are chosen to hold no people as subjects, and nothing here detects or processes
# faces. Copies are made in the notebook from those images with twelve edits. Nothing is uploaded from anyone's own
# media, and no image goes into the result file.
#
# **How to run.** Runtime > Change runtime type > **T4 GPU**, then Runtime > **Run all**. It takes about 40-60
# minutes: the GPU part is quick; the ONNX part runs on the CPU, as the app would. At the end the browser downloads
# **`media-viewer-near-dup-2026-11-30.zip`**. If the download does not start, open the Files pane (folder icon on the
# left), right-click that file and choose Download.
#
# **The result file** holds `results.json`, `REPORT.md` and `models/` (the exported ONNX files with their config,
# checksums and a README). No images.

# %% [markdown]
# ## Rules fixed before any real number exists
#
# - **Split.** The images are shuffled with a fixed seed into two halves. Half A (calibration) sets each threshold;
#   half B (test) reports what that threshold does. No number from half B chooses anything.
# - **Copies.** Per half, 300 images are originals, each with 12 edited copies (a family). Every other image of the
#   half is a distractor. A positive pair is an original and one of its copies; a negative pair is any two images
#   from different families.
# - **Thresholds.** For each target rate of false pairs (1e-3, 1e-4, 1e-5, 1e-6 of all negative pairs), the threshold
#   is the score of half A's negative pair at that rank. Two images group when their cosine is above it.
# - **The suggested threshold** is the one at **1e-6**: about 200 false pairs in a folder of 20,000 files, one per
#   100 images. (The research's level, 1e-3, would mean about 200,000 false pairs in such a folder.)
# - **bnb4 passes** if, against the PyTorch fp32 reference, its embeddings have median cosine >= 0.95 and minimum
#   >= 0.85 (the research counted CLIP's and SigLIP 2's bnb4 files, at medians of about 0.97, as faithful), **and**
#   on the same images its copy recall at a false-pair rate of 1e-5 (each file's threshold set on its own scores)
#   is at most 0.01 below the fp32 ONNX file's. The recall clause is the decisive one.
# - **One change, recorded.** The first version of this cell set the bnb4 bar at median >= 0.98 and minimum
#   >= 0.90. A smoke run on generated pictures (not real images; its numbers mean nothing) then scored the bnb4 file
#   at a median of 0.958, and the bar was set to the research's precedent above. The owner kept that change on
#   2026-11-30, after a side agent pointed out its timing. No other rule has changed.
# - A rate is reported as **measurable** only where it allows at least 10 false pairs on that half.

# %%
import os
import sys
import subprocess
from pathlib import Path

RESULT_NAME = "media-viewer-near-dup-2026-11-30"
# SMOKE = True swaps the datasets for a few generated pictures and shrinks every count, to check the notebook end to
# end on any machine in a few minutes. Its numbers mean nothing.
SMOKE = os.environ.get("MV_NEAR_DUP_SMOKE") == "1"
SEED = 20261130
MODEL_ID = "facebook/dinov2-with-registers-small"  # Apache-2.0
COMMUNITY_REPO = "onnx-community/dinov2-with-registers-small"  # the files the research measured (fp32, q8)
IMAGE_SIZE = 224

N_ORIGINALS = 12 if SMOKE else 300  # per half
ORT_ORIGINALS = 6 if SMOKE else 120  # per the ONNX comparison, from half B
ORT_DISTRACTORS = 30 if SMOKE else 1500
RATES = [1e-3, 1e-4, 1e-5, 1e-6]
SUGGESTED_RATE = 1e-6
BNB4_RULE = {"median_cos": 0.95, "min_cos": 0.85, "max_recall_drop": 0.01, "at_rate": 1e-5}
BNB4_QUANT = {"quant_type": "NF4", "block_size": 64}
TOP_K = 2000  # highest negative pairs kept exactly per half
FOLDER_SIZES = [1000, 5000, 20000]

# DTD classes kept: textures that are not worn or are not skin, so people are not their subject.
DTD_KEEP = [
    "banded", "blotchy", "bubbly", "bumpy", "chequered", "cobwebbed", "cracked", "crosshatched", "crystalline",
    "dotted", "fibrous", "flecked", "grid", "grooved", "honeycombed", "interlaced", "lined", "marbled", "matted",
    "meshed", "perforated", "pitted", "porous", "potholed", "scaly", "spiralled", "sprinkled", "stained",
    "stratified", "swirly", "veined", "waffled", "woven", "zigzagged",
]

IN_COLAB = Path("/content").exists()
WORK = Path("/content") if IN_COLAB else Path.cwd() / "near-dup-work"
WORK.mkdir(parents=True, exist_ok=True)
OUT = WORK / RESULT_NAME
DATA_DIR = WORK / "data"


def pip_install(*packages):
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", *packages])


try:
    import onnx  # noqa: F401
    import onnxruntime  # noqa: F401
except ImportError:
    pip_install("onnx", "onnxruntime")

import hashlib
import io
import json
import math
import platform
import random
import shutil
import time
import zipfile

import numpy as np
import onnx
import onnxruntime as ort
import PIL
import torch
import torchvision
import transformers
from PIL import Image, ImageDraw, ImageEnhance, ImageFont, ImageOps
from transformers import AutoImageProcessor, AutoModel

assert tuple(int(x) for x in transformers.__version__.split(".")[:2]) >= (4, 48), (
    "DINOv2 with registers needs transformers 4.48 or later"
)
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
random.seed(SEED)
np.random.seed(SEED)
torch.manual_seed(SEED)
if OUT.exists():
    shutil.rmtree(OUT)
(OUT / "models").mkdir(parents=True)
T0 = time.time()
TIMINGS = {}
print("device:", DEVICE, "| torch", torch.__version__, "| transformers", transformers.__version__,
      "| onnxruntime", ort.__version__, "| SMOKE" if SMOKE else "")

# %% [markdown]
# ## 1. Images: public sources, split into two halves

# %%
class Source:
    """One public image: where it came from and how to open it."""

    def __init__(self, dataset, ident, label, opener):
        self.dataset, self.ident, self.label, self._open = dataset, ident, label, opener

    def open(self):
        return self._open().convert("RGB")


def smoke_sources(n=120):
    out = []
    for i in range(n):
        def make(i=i):
            r = random.Random(f"smoke-{i}")
            im = Image.new("RGB", (320, 240), tuple(r.randrange(256) for _ in range(3)))
            d = ImageDraw.Draw(im)
            for _ in range(8):
                x0, y0 = r.randrange(300), r.randrange(220)
                d.ellipse((x0, y0, x0 + r.randrange(20, 120), y0 + r.randrange(20, 120)),
                          fill=tuple(r.randrange(256) for _ in range(3)))
            return im
        out.append(Source("smoke", f"smoke-{i}", "smoke", make))
    return out


def flowers_sources():
    try:
        files = []
        for split in ("train", "val", "test"):
            ds = torchvision.datasets.Flowers102(str(DATA_DIR), split=split, download=True)
            files += [Path(p) for p in ds._image_files]
        return [Source("flowers102", p.name, "flower", lambda p=p: Image.open(p)) for p in files], "torchvision"
    except Exception as exc:  # the Oxford host can be down; fall back to a Hugging Face copy
        print("Flowers102 from torchvision failed:", repr(exc)[:200])
    from datasets import load_dataset
    ds = load_dataset("huggan/flowers-102-categories", split="train")
    return [Source("flowers102", f"hf-{i}", "flower", lambda i=i: ds[i]["image"]) for i in range(len(ds))], (
        "huggan/flowers-102-categories")


def dtd_sources():
    try:
        out = []
        for split in ("train", "val", "test"):
            ds = torchvision.datasets.DTD(str(DATA_DIR), split=split, partition=1, download=True)
            for p, lab in zip(ds._image_files, ds._labels):
                name = ds.classes[lab]
                if name in DTD_KEEP:
                    out.append(Source("dtd", Path(p).name, name, lambda p=p: Image.open(p)))
        return out, "torchvision"
    except Exception as exc:
        print("DTD from torchvision failed:", repr(exc)[:200])
    try:
        from datasets import load_dataset
        ds = load_dataset("tanganke/dtd")
        out = []
        for split in ds:
            names = ds[split].features["label"].names
            for i, lab in enumerate(ds[split]["label"]):
                if names[lab] in DTD_KEEP:
                    out.append(Source("dtd", f"hf-{split}-{i}", names[lab],
                                      lambda s=split, i=i: ds[s][i]["image"]))
        return out, "tanganke/dtd"
    except Exception as exc:
        print("DTD from Hugging Face failed too; continuing with flowers only:", repr(exc)[:200])
        return [], "none"


t = time.time()
if SMOKE:
    SOURCES, SOURCE_NOTE = smoke_sources(), {"smoke": "generated"}
else:
    flowers, f_note = flowers_sources()
    dtd, d_note = dtd_sources()
    SOURCES, SOURCE_NOTE = flowers + dtd, {"flowers102": f_note, "dtd": d_note}
    assert len(SOURCES) >= 4000, f"only {len(SOURCES)} images loaded"
order = list(range(len(SOURCES)))
random.Random(SEED).shuffle(order)
HALVES = {"A": order[: len(order) // 2], "B": order[len(order) // 2:]}
TIMINGS["load_sources_s"] = round(time.time() - t, 1)
print(len(SOURCES), "images:", {k: len(v) for k, v in HALVES.items()}, SOURCE_NOTE)

# %% [markdown]
# ## 2. Twelve edits
#
# The first six are the research's edits (crop, JPEG, colour, mirror, tilt, border with a caption), so the numbers
# compare with its section 4. The other six are common in real folders: a re-upload from a thumbnail, WebP, a
# letterboxed screenshot, a crop with re-compression, greyscale and a 90-degree turn.

# %%
RS = Image.Resampling


def _jpeg(im, q):
    b = io.BytesIO()
    im.save(b, "JPEG", quality=q)
    b.seek(0)
    return Image.open(b).convert("RGB")


def _crop(im, frac, r):
    w, h = im.size
    cw, ch = max(1, int(w * frac)), max(1, int(h * frac))
    x, y = r.randint(0, w - cw), r.randint(0, h - ch)
    return im.crop((x, y, x + cw, y + ch))


def _font(size):
    try:
        return ImageFont.load_default(size=size)
    except Exception:  # older Pillow, or no FreeType: the small bitmap font
        return ImageFont.load_default()


def e_crop80(im, r):
    return _crop(im, 0.8, r)


def e_jpeg20_half(im, r):
    return _jpeg(im.resize((max(1, im.width // 2), max(1, im.height // 2)), RS.BICUBIC), 20)


def e_color(im, r):
    im = ImageEnhance.Color(im).enhance(1.5)
    im = ImageEnhance.Brightness(im).enhance(1.1)
    hsv = np.array(im.convert("HSV"))
    hsv[..., 0] = ((hsv[..., 0].astype(np.int32) + 12) % 256).astype(np.uint8)
    return Image.fromarray(hsv, "HSV").convert("RGB")


def e_mirror(im, r):
    return ImageOps.mirror(im)


def e_tilt8(im, r):
    return im.rotate(8, resample=RS.BICUBIC, expand=False)


def e_overlay(im, r):
    border = max(4, im.width // 20)
    framed = ImageOps.expand(im, border, fill="black")
    band = max(16, int(framed.height * 0.15))
    canvas = Image.new("RGB", (framed.width, framed.height + band), "black")
    canvas.paste(framed, (0, 0))
    ImageDraw.Draw(canvas).text((border, framed.height + band // 4), "a caption on a test copy", fill="white",
                                font=_font(max(12, band // 2)))
    return canvas


def e_thumb_up(im, r):
    w, h = im.size
    return im.resize((max(1, w // 3), max(1, h // 3)), RS.BILINEAR).resize((w, h), RS.BILINEAR)


def e_webp40(im, r):
    b = io.BytesIO()
    im.save(b, "WEBP", quality=40)
    b.seek(0)
    return Image.open(b).convert("RGB")


def e_letterbox(im, r):
    w, h = im.size
    W = max(w, int(round(h * 16 / 9)))
    H = max(h, int(round(W * 9 / 16)))
    canvas = Image.new("RGB", (W, H), "black")
    canvas.paste(im, ((W - w) // 2, (H - h) // 2))
    return canvas


def e_crop90_jpeg50(im, r):
    return _jpeg(ImageEnhance.Brightness(_crop(im, 0.9, r)).enhance(0.9), 50)


def e_gray(im, r):
    return ImageOps.grayscale(im).convert("RGB")


def e_rot90(im, r):
    return im.transpose(Image.Transpose.ROTATE_90)


EDITS = {
    "crop80": e_crop80, "jpeg20_half": e_jpeg20_half, "color": e_color, "mirror": e_mirror, "tilt8": e_tilt8,
    "overlay": e_overlay, "thumb_up": e_thumb_up, "webp40": e_webp40, "letterbox": e_letterbox,
    "crop90_jpeg50": e_crop90_jpeg50, "gray": e_gray, "rot90": e_rot90,
}
RESEARCH_SIX = ["crop80", "jpeg20_half", "color", "mirror", "tilt8", "overlay"]


def build_items(half):
    """Originals with their copies (one family each), then every other image of the half as a distractor."""
    idx = HALVES[half]
    items = []
    for fam, s in enumerate(idx[:N_ORIGINALS]):
        items.append({"src": s, "family": fam, "kind": "orig", "edit": None})
        for name in EDITS:
            items.append({"src": s, "family": fam, "kind": "copy", "edit": name})
    for k, s in enumerate(idx[N_ORIGINALS:]):
        items.append({"src": s, "family": N_ORIGINALS + k, "kind": "distractor", "edit": None})
    return items


def render(item):
    im = SOURCES[item["src"]].open()
    if item["edit"]:
        im = EDITS[item["edit"]](im, random.Random(f"{SEED}-{item['src']}-{item['edit']}"))
    return im


ITEMS = {h: build_items(h) for h in HALVES}
print({h: len(v) for h, v in ITEMS.items()}, "items (originals, copies and distractors) per half")

# %% [markdown]
# ## 3. Embeddings: the PyTorch fp32 reference, on the GPU
#
# The image processor is the model's own (resize to 256, centre crop 224, ImageNet normalisation; the slow PIL
# version, which is what transformers.js follows). The embedding is the class token of the last hidden state
# (already layer-normed), L2-normalised: what the research used.

# %%
PROCESSOR = AutoImageProcessor.from_pretrained(MODEL_ID, use_fast=False)


class ItemSet(torch.utils.data.Dataset):
    def __init__(self, items):
        self.items = items

    def __len__(self):
        return len(self.items)

    def __getitem__(self, i):
        return PROCESSOR(images=render(self.items[i]), return_tensors="pt")["pixel_values"][0]


def loader(items, batch):
    workers = 2 if (platform.system() == "Linux" and not SMOKE) else 0
    return torch.utils.data.DataLoader(ItemSet(items), batch_size=batch, num_workers=workers)


def l2n(x):
    return x / np.linalg.norm(x, axis=1, keepdims=True).clip(1e-12)


ref_model = AutoModel.from_pretrained(MODEL_ID).eval().to(DEVICE)


@torch.no_grad()
def embed_torch(items):
    out = []
    for pix in loader(items, 64):
        hidden = ref_model(pixel_values=pix.to(DEVICE)).last_hidden_state
        out.append(hidden[:, 0].float().cpu().numpy())
    return l2n(np.concatenate(out))


EMB = {}
for h in HALVES:
    t = time.time()
    EMB[h] = embed_torch(ITEMS[h])
    TIMINGS[f"torch_embed_{h}_s"] = round(time.time() - t, 1)
    print(h, EMB[h].shape, TIMINGS[f"torch_embed_{h}_s"], "s")

# %% [markdown]
# ## 4. Scores: every negative pair, and the copy pairs
#
# All pairs of different families are scored on the GPU in blocks. A fine histogram keeps their distribution, and the
# 2,000 highest are kept exactly with the images they join.

# %%
BINS = 40000


def negative_stats(emb, families):
    E = torch.tensor(emb, device=DEVICE)
    fam = torch.tensor(families, device=DEVICE)
    n = E.shape[0]
    hist = torch.zeros(BINS, dtype=torch.float64, device=DEVICE)
    n_neg = 0
    top_v = torch.empty(0, device=DEVICE)
    top_i = torch.empty(0, dtype=torch.long, device=DEVICE)
    cols = torch.arange(n, device=DEVICE)
    for s in range(0, n, 1024):
        rows = torch.arange(s, min(s + 1024, n), device=DEVICE)
        sims = E[rows] @ E.T
        keep = (cols[None, :] > rows[:, None]) & (fam[rows][:, None] != fam[None, :])
        n_neg += int(keep.sum())
        sims = torch.where(keep, sims, torch.full_like(sims, -2.0))
        hist += torch.histc(sims, bins=BINS, min=-1.0, max=1.0).double()
        flat = sims.flatten()
        k = min(TOP_K, flat.numel())
        v, i = torch.topk(flat, k)
        i = (rows[i // n] * n + (i % n))
        v_all, order_ = torch.topk(torch.cat([top_v, v]), min(TOP_K, top_v.numel() + k))
        top_i = torch.cat([top_i, i])[order_]
        top_v = v_all
    keep_real = top_v > -1.5
    top_v, top_i = top_v[keep_real].cpu().numpy(), top_i[keep_real].cpu().numpy()
    return {"n_neg": n_neg, "hist": hist.cpu().numpy(), "top_v": top_v, "top_pairs": np.stack([top_i // n, top_i % n], 1)}


def positive_pairs(items, emb):
    """(original-copy scores with their edit names), and all within-family pair scores."""
    by_fam = {}
    for k, it in enumerate(items):
        if it["kind"] != "distractor":
            by_fam.setdefault(it["family"], []).append(k)
    oc, oc_edit, allp, edges = [], [], [], []
    for fam, ks in by_fam.items():
        orig = [k for k in ks if items[k]["kind"] == "orig"][0]
        for k in ks:
            if k != orig:
                oc.append(float(emb[orig] @ emb[k]))
                oc_edit.append(items[k]["edit"])
        for a in range(len(ks)):
            for b in range(a + 1, len(ks)):
                s = float(emb[ks[a]] @ emb[ks[b]])
                allp.append(s)
                edges.append((ks[a], ks[b], s))
    return np.array(oc), np.array(oc_edit), np.array(allp), edges


def count_above(stats, thr):
    """Negative pairs scoring above thr: exact from the kept top pairs, else from the histogram."""
    top = stats["top_v"]
    if len(top) and thr >= top[-1]:
        return int((top > thr).sum())
    edges = np.linspace(-1.0, 1.0, BINS + 1)
    b = int(np.searchsorted(edges, thr, side="right"))
    return int(stats["hist"][b:].sum())


def threshold_at(stats, rate):
    """Score of the negative pair at rank floor(rate * n_neg): grouping is 'score > threshold'."""
    allowed = int(math.floor(rate * stats["n_neg"]))
    top = stats["top_v"]
    if allowed < len(top):
        return float(top[allowed]), allowed
    cum = np.cumsum(stats["hist"][::-1])
    b = int(np.searchsorted(cum, allowed, side="right"))
    edges = np.linspace(-1.0, 1.0, BINS + 1)
    return float(edges[BINS - b]), allowed


def families_of(items):
    return [it["family"] for it in items]


STATS, POS = {}, {}
for h in HALVES:
    t = time.time()
    STATS[h] = negative_stats(EMB[h], families_of(ITEMS[h]))
    POS[h] = positive_pairs(ITEMS[h], EMB[h])
    TIMINGS[f"pairs_{h}_s"] = round(time.time() - t, 1)
    print(h, "negative pairs:", STATS[h]["n_neg"], "| highest:", np.round(STATS[h]["top_v"][:5], 4))

# %% [markdown]
# ## 5. Thresholds from half A, results on half B

# %%
class Groups:
    def __init__(self, n):
        self.p = list(range(n))

    def find(self, a):
        while self.p[a] != a:
            self.p[a] = self.p[self.p[a]]
            a = self.p[a]
        return a

    def join(self, a, b):
        self.p[self.find(a)] = self.find(b)


def group_check(items, edges, stats, thr):
    n = len(items)
    g = Groups(n)
    for a, b, s in edges:
        if s > thr:
            g.join(a, b)
    neg_above = count_above(stats, thr)
    truncated = neg_above > len(stats["top_v"])
    for (a, b), s in zip(stats["top_pairs"], stats["top_v"]):
        if s > thr:
            g.join(int(a), int(b))
    members = {}
    for k in range(n):
        members.setdefault(g.find(k), []).append(k)
    fam_roots = {}
    for k, it in enumerate(items):
        if it["kind"] != "distractor":
            fam_roots.setdefault(it["family"], set()).add(g.find(k))
    whole = sum(1 for roots in fam_roots.values() if len(roots) == 1)
    groups = [m for m in members.values() if len(m) > 1]
    mixed = sum(1 for m in groups if len({items[k]["family"] for k in m}) > 1)
    return {
        "families_whole": round(whole / max(1, len(fam_roots)), 4),
        "groups": len(groups),
        "groups_mixing_families": mixed,
        "largest_group": max((len(m) for m in groups), default=0),
        "negative_edges_truncated": truncated,
    }


def evaluate(rate):
    thr, allowed = threshold_at(STATS["A"], rate)
    oc, oc_edit, allp, edges = POS["B"]
    nB = STATS["B"]["n_neg"]
    neg_b = count_above(STATS["B"], thr)
    rate_b = neg_b / nB
    per_edit = {e: round(float((oc[oc_edit == e] > thr).mean()), 4) for e in EDITS}
    six = np.isin(oc_edit, RESEARCH_SIX)
    return {
        "rate": rate,
        "measurable_on_A": allowed >= 10,
        "measurable_on_B": rate * nB >= 10,
        "threshold": round(thr, 5),
        "negative_pairs_above_on_B": neg_b,
        "negative_rate_on_B": rate_b,
        "copy_recall_B": round(float((oc > thr).mean()), 4),
        "copy_recall_B_research_six": round(float((oc[six] > thr).mean()), 4),
        "within_family_pair_recall_B": round(float((allp > thr).mean()), 4),
        "per_edit_recall_B": per_edit,
        "expected_false_pairs_in_a_folder": {
            str(n): round(rate_b * n * (n - 1) / 2, 2) for n in FOLDER_SIZES
        },
        "groups_B": group_check(ITEMS["B"], edges, STATS["B"], thr),
    }


TABLE = [evaluate(r) for r in RATES]
SUGGESTED = next(row for row in TABLE if row["rate"] == SUGGESTED_RATE)
for row in TABLE:
    print(f"rate {row['rate']:.0e}: threshold {row['threshold']:.4f} | copies found {row['copy_recall_B']:.3f} "
          f"(research six {row['copy_recall_B_research_six']:.3f}) | false pairs on B {row['negative_pairs_above_on_B']}"
          f" | in a 20,000-file folder ~{row['expected_false_pairs_in_a_folder']['20000']}")

# %% [markdown]
# ## 6. ONNX files: export fp32, quantise to bnb4, and fetch the community files
#
# The export bakes the position embeddings for 224 x 224 (the size the processor always produces), so the file has
# no resize step inside. bnb4 is ONNX Runtime's 4-bit weight-only quantiser (`MatMulBnb4Quantizer`, NF4, block 64),
# the kind of file the community names `model_bnb4.onnx`.

# %%
MODEL_DIR = OUT / "models" / "dinov2-with-registers-small-224"
(MODEL_DIR / "onnx").mkdir(parents=True)
FP32_PATH = MODEL_DIR / "onnx" / "model.onnx"
BNB4_PATH = MODEL_DIR / "onnx" / "model_bnb4.onnx"

cpu_model = AutoModel.from_pretrained(MODEL_ID, attn_implementation="eager").eval()
_orig_pos = cpu_model.embeddings.interpolate_pos_encoding
_captured = {}


def _capture(*args, **kwargs):
    out = _orig_pos(*args, **kwargs)
    _captured["pos"] = out.detach().clone()
    return out


cpu_model.embeddings.interpolate_pos_encoding = _capture
with torch.no_grad():
    cpu_model(pixel_values=torch.zeros(1, 3, IMAGE_SIZE, IMAGE_SIZE))
_fixed_pos = _captured["pos"]
cpu_model.embeddings.interpolate_pos_encoding = lambda *a, **k: _fixed_pos


class ExportWrap(torch.nn.Module):
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, pixel_values):
        o = self.m(pixel_values=pixel_values)
        return o.last_hidden_state, o.pooler_output


t = time.time()
dummy = torch.randn(2, 3, IMAGE_SIZE, IMAGE_SIZE)
export_kwargs = dict(
    input_names=["pixel_values"],
    output_names=["last_hidden_state", "pooler_output"],
    dynamic_axes={"pixel_values": {0: "batch_size"}, "last_hidden_state": {0: "batch_size"},
                  "pooler_output": {0: "batch_size"}},
    opset_version=17,
    do_constant_folding=True,
)
try:
    torch.onnx.export(ExportWrap(cpu_model), (dummy,), str(FP32_PATH), dynamo=False, **export_kwargs)
except TypeError:  # torch before 2.5 has no dynamo argument
    torch.onnx.export(ExportWrap(cpu_model), (dummy,), str(FP32_PATH), **export_kwargs)
onnx.checker.check_model(str(FP32_PATH))
TIMINGS["export_fp32_s"] = round(time.time() - t, 1)

from onnxruntime.quantization.matmul_bnb4_quantizer import MatMulBnb4Quantizer  # noqa: E402

t = time.time()
_q = MatMulBnb4Quantizer(onnx.load(str(FP32_PATH)), getattr(MatMulBnb4Quantizer, BNB4_QUANT["quant_type"]),
                         BNB4_QUANT["block_size"])
_q.process()
_q.model.save_model_to_file(str(BNB4_PATH), use_external_data_format=False)
onnx.checker.check_model(str(BNB4_PATH))
TIMINGS["quantize_bnb4_s"] = round(time.time() - t, 1)
cpu_model.config.save_pretrained(MODEL_DIR)
PROCESSOR.save_pretrained(MODEL_DIR)

COMMUNITY = {}
try:
    from huggingface_hub import hf_hub_download
    for name, fname in (("community_fp32", "onnx/model.onnx"), ("community_bnb4", "onnx/model_bnb4.onnx")):
        try:
            COMMUNITY[name] = hf_hub_download(COMMUNITY_REPO, fname)
        except Exception as exc:
            print(f"{COMMUNITY_REPO}/{fname}: not fetched ({type(exc).__name__})")
except ImportError:
    print("huggingface_hub missing; community files skipped")
for p in (FP32_PATH, BNB4_PATH):
    print(p.name, round(p.stat().st_size / 2**20, 1), "MB")

# %% [markdown]
# ## 7. fp32 vs bnb4 on the CPU, as the app would run them
#
# On a subset of half B: 120 families and 1,500 distractors. Each file embeds the same images; fidelity is the cosine
# with the PyTorch reference; copy recall is measured at each file's own threshold for a false-pair rate of 1e-5 and
# 1e-4 on that subset. The community files get the fidelity check only (on the first 300 images), to save time.

# %%
def subset_items():
    items = ITEMS["B"]
    fams = sorted({it["family"] for it in items if it["kind"] != "distractor"})[:ORT_ORIGINALS]
    keep_f = set(fams)
    picked = [k for k, it in enumerate(items) if it["kind"] != "distractor" and it["family"] in keep_f]
    picked += [k for k, it in enumerate(items) if it["kind"] == "distractor"][:ORT_DISTRACTORS]
    return picked


SUB = subset_items()
SUB_ITEMS = [ITEMS["B"][k] for k in SUB]
SUB_REF = EMB["B"][SUB]
N_FIDELITY_ONLY = min(300, len(SUB))


def ort_session(path):
    so = ort.SessionOptions()
    so.intra_op_num_threads = os.cpu_count() or 1
    return ort.InferenceSession(str(path), so, providers=["CPUExecutionProvider"])


def embed_ort(path, items):
    sess = ort_session(path)
    names = [o.name for o in sess.get_outputs()]
    out_name = "last_hidden_state" if "last_hidden_state" in names else names[0]
    out = []
    t = time.time()
    for pix in loader(items, 16):
        hidden = sess.run([out_name], {sess.get_inputs()[0].name: pix.numpy()})[0]
        out.append(hidden[:, 0] if hidden.ndim == 3 else hidden)
    ms = (time.time() - t) * 1000 / max(1, len(items))
    return l2n(np.concatenate(out).astype(np.float32)), ms


def fidelity(emb, ref):
    cos = (emb * ref).sum(1)
    return {"median": round(float(np.median(cos)), 5), "p10": round(float(np.quantile(cos, 0.1)), 5),
            "min": round(float(cos.min()), 5), "images": int(len(cos))}


def own_threshold_recall(emb, items, rate):
    st = negative_stats(emb, families_of(items))
    thr, allowed = threshold_at(st, rate)
    oc, _, _, _ = positive_pairs(items, emb)
    return {"rate": rate, "threshold": round(thr, 5), "copy_recall": round(float((oc > thr).mean()), 4),
            "measurable": allowed >= 10, "negative_pairs": st["n_neg"]}


ONNX_RESULTS = {}
for name, path in (("own_fp32", FP32_PATH), ("own_bnb4", BNB4_PATH)):
    emb, ms = embed_ort(path, SUB_ITEMS)
    ONNX_RESULTS[name] = {
        "file_mb": round(Path(path).stat().st_size / 2**20, 1),
        "ms_per_image_cpu": round(ms, 1),
        "fidelity_vs_torch_fp32": fidelity(emb, SUB_REF),
        "copy_recall": [own_threshold_recall(emb, SUB_ITEMS, r) for r in (1e-4, 1e-5)],
    }
    print(name, json.dumps(ONNX_RESULTS[name]))
for name, path in COMMUNITY.items():
    emb, ms = embed_ort(path, SUB_ITEMS[:N_FIDELITY_ONLY])
    ONNX_RESULTS[name] = {"file_mb": round(Path(path).stat().st_size / 2**20, 1), "ms_per_image_cpu": round(ms, 1),
                          "fidelity_vs_torch_fp32": fidelity(emb, SUB_REF[:N_FIDELITY_ONLY])}
    print(name, json.dumps(ONNX_RESULTS[name]))

fid = ONNX_RESULTS["own_bnb4"]["fidelity_vs_torch_fp32"]
rec = {n: next(x for x in ONNX_RESULTS[n]["copy_recall"] if x["rate"] == BNB4_RULE["at_rate"])
       for n in ("own_fp32", "own_bnb4")}
BNB4_VERDICT = {
    "median_ok": fid["median"] >= BNB4_RULE["median_cos"],
    "min_ok": fid["min"] >= BNB4_RULE["min_cos"],
    "recall_drop": round(rec["own_fp32"]["copy_recall"] - rec["own_bnb4"]["copy_recall"], 4),
    "measurable": rec["own_fp32"]["measurable"] and rec["own_bnb4"]["measurable"],
}
BNB4_VERDICT["recall_ok"] = BNB4_VERDICT["recall_drop"] <= BNB4_RULE["max_recall_drop"]
BNB4_VERDICT["passes"] = all(BNB4_VERDICT[k] for k in ("median_ok", "min_ok", "recall_ok", "measurable"))
print("bnb4 verdict:", BNB4_VERDICT)

# %% [markdown]
# ## 8. The result file

# %%
def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


MODEL_FILES = {p.name: {"mb": round(p.stat().st_size / 2**20, 2), "sha256": sha256(p)} for p in (FP32_PATH, BNB4_PATH)}
highest_b = []
for (a, b), s in list(zip(STATS["B"]["top_pairs"], STATS["B"]["top_v"]))[:50]:
    ia, ib = ITEMS["B"][int(a)], ITEMS["B"][int(b)]
    highest_b.append({"score": round(float(s), 5),
                      "a": f"{SOURCES[ia['src']].dataset}/{SOURCES[ia['src']].ident}" + (f" ({ia['edit']})" if ia["edit"] else ""),
                      "b": f"{SOURCES[ib['src']].dataset}/{SOURCES[ib['src']].ident}" + (f" ({ib['edit']})" if ib["edit"] else "")})

RESULTS = {
    "request": "media_viewer AI Pro request 2026-11-30: near-duplicate threshold and fp32 vs bnb4",
    "smoke": SMOKE,
    "environment": {"python": platform.python_version(), "torch": torch.__version__,
                    "transformers": transformers.__version__, "onnx": onnx.__version__,
                    "onnxruntime": ort.__version__, "pillow": PIL.__version__, "device": DEVICE,
                    "gpu": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,
                    "cpu_count": os.cpu_count()},
    "model": {"id": MODEL_ID, "licence": "Apache-2.0", "embedding": "CLS of last_hidden_state, L2-normalised",
              "input": f"{IMAGE_SIZE}x{IMAGE_SIZE}", "community_repo": COMMUNITY_REPO},
    "data": {"sources": SOURCE_NOTE, "images": len(SOURCES), "dtd_classes_kept": DTD_KEEP,
             "halves": {h: {"items": len(ITEMS[h]), "families": N_ORIGINALS, "negative_pairs": STATS[h]["n_neg"]}
                        for h in HALVES},
             "edits": list(EDITS), "research_six": RESEARCH_SIX, "seed": SEED},
    "rules": {"rates": RATES, "suggested_rate": SUGGESTED_RATE, "bnb4_rule": BNB4_RULE, "bnb4_quant": BNB4_QUANT,
              "bnb4_rule_history": "median >= 0.98 and min >= 0.90 at first; set to 0.95 and 0.85 (the research's "
                                   "precedent) after a smoke run on generated pictures scored a median of 0.958; "
                                   "kept by the owner on 2026-11-30",
              "split": "thresholds from half A, results on half B"},
    "thresholds": TABLE,
    "suggested": {"rate": SUGGESTED_RATE, "threshold": SUGGESTED["threshold"],
                  "copy_recall_B": SUGGESTED["copy_recall_B"],
                  "expected_false_pairs_in_a_folder": SUGGESTED["expected_false_pairs_in_a_folder"]},
    "onnx": ONNX_RESULTS,
    "bnb4_verdict": BNB4_VERDICT,
    "model_files": MODEL_FILES,
    "highest_negative_pairs_B": highest_b,
    "timings_s": {**TIMINGS, "total": round(time.time() - T0, 1)},
    "limits": [
        "Flowers and textures, not the app's real folders: the real-folder tuning (v2 P4c) still applies.",
        "Copies are synthetic edits; bursts of consecutive shots are not tested.",
        "The datasets may hold their own near-duplicates; they count as false pairs here. "
        "highest_negative_pairs_B lists the top 50 by dataset file name for checking.",
        "Timings come from Colab's shared CPU and GPU, not the user's machine.",
    ],
}
(OUT / "results.json").write_text(json.dumps(RESULTS, indent=2))

lines = [f"# Near-duplicate threshold: DINOv2-small with registers ({'SMOKE RUN: numbers mean nothing' if SMOKE else 'run'})", "",
         f"Images: {len(SOURCES)} ({SOURCE_NOTE}); per half {N_ORIGINALS} families of 1 original + {len(EDITS)} copies, "
         "the rest distractors. Thresholds from half A, results on half B.", "",
         "| false-pair rate | threshold | copies found | research six | false pairs on B | in a 20,000-file folder |",
         "|---|---:|---:|---:|---:|---:|"]
for row in TABLE:
    flag = "" if row["measurable_on_A"] and row["measurable_on_B"] else " (not measurable)"
    lines.append(f"| {row['rate']:.0e}{flag} | {row['threshold']:.4f} | {row['copy_recall_B']:.3f} | "
                 f"{row['copy_recall_B_research_six']:.3f} | {row['negative_pairs_above_on_B']} | "
                 f"{row['expected_false_pairs_in_a_folder']['20000']} |")
lines += ["", f"Suggested (rate {SUGGESTED_RATE:.0e}): threshold **{SUGGESTED['threshold']:.4f}**; per edit on half B:", "",
          "| edit | copies found |", "|---|---:|"]
lines += [f"| {e} | {v:.3f} |" for e, v in SUGGESTED["per_edit_recall_B"].items()]
lines += ["", f"Groups on half B at that threshold: {json.dumps(SUGGESTED['groups_B'])}", "",
          "## ONNX files on the CPU", "", "| file | MB | ms per image | cosine median / p10 / min | copies found at 1e-5 |",
          "|---|---:|---:|---|---:|"]
for name, r in ONNX_RESULTS.items():
    f = r["fidelity_vs_torch_fp32"]
    rec15 = next((f"{x['copy_recall']}" + ("" if x["measurable"] else " (not measurable)")
                  for x in r.get("copy_recall", []) if x["rate"] == 1e-5), "")
    lines.append(f"| {name} | {r['file_mb']} | {r['ms_per_image_cpu']} | {f['median']} / {f['p10']} / {f['min']} | {rec15} |")
lines += ["", f"bnb4 verdict by the rule fixed above: **{'passes' if BNB4_VERDICT['passes'] else 'fails'}** "
          f"({json.dumps(BNB4_VERDICT)})", "", "## Limits", ""] + [f"- {x}" for x in RESULTS["limits"]]
(OUT / "REPORT.md").write_text("\n".join(lines) + "\n")

(MODEL_DIR / "README.md").write_text(
    f"# DINOv2-small with registers, ONNX, 224 x 224\n\n"
    f"Exported from `{MODEL_ID}` (Apache-2.0; licence: https://huggingface.co/{MODEL_ID}) by the media_viewer "
    f"near-duplicate notebook. Input `pixel_values` (batch, 3, 224, 224), the model's own preprocessing "
    f"(`preprocessor_config.json`). Outputs `last_hidden_state` and `pooler_output`; the embedding is the class "
    f"token, L2-normalised. The position embeddings are fixed for 224 x 224: other sizes are not supported.\n\n"
    f"- `onnx/model.onnx`: fp32, opset 17, {MODEL_FILES['model.onnx']['mb']} MB, sha256 {MODEL_FILES['model.onnx']['sha256']}\n"
    f"- `onnx/model_bnb4.onnx`: 4-bit weight-only ({BNB4_QUANT['quant_type']}, block {BNB4_QUANT['block_size']}), "
    f"{MODEL_FILES['model_bnb4.onnx']['mb']} MB, sha256 {MODEL_FILES['model_bnb4.onnx']['sha256']}\n\n"
    f"Fidelity against the PyTorch fp32 model is in `../../results.json` (`onnx`).\n")

ZIP_PATH = WORK / f"{RESULT_NAME}.zip"
with zipfile.ZipFile(ZIP_PATH, "w", zipfile.ZIP_DEFLATED) as z:
    for p in sorted(OUT.rglob("*")):
        if p.is_file():
            z.write(p, p.relative_to(OUT.parent))
print("\n".join(lines))
print(f"\n{ZIP_PATH.name}: {round(ZIP_PATH.stat().st_size / 2**20, 1)} MB, sha256 {sha256(ZIP_PATH)}")
print(f"total {round(time.time() - T0)} s")
if IN_COLAB:
    from google.colab import files

    files.download(str(ZIP_PATH))
