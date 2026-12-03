"""Convert a '# %%'-marked script into a Colab notebook (no outputs). Usage: python to-ipynb.py near-dup-threshold.py near-dup-threshold.ipynb"""
import json
import sys

src, dest = sys.argv[1], sys.argv[2]
text = open(src, encoding="utf-8").read()
cells, kind, buf = [], None, []


def flush():
    if kind is None:
        return
    lines = list(buf)
    while lines and not lines[-1].strip():
        lines.pop()
    if kind == "markdown":
        lines = [ln[2:] if ln.startswith("# ") else ln.lstrip("#") for ln in lines]
    source = [ln + "\n" for ln in lines]
    if source:
        source[-1] = source[-1].rstrip("\n")
    cell = {"cell_type": kind, "metadata": {}, "source": source}
    if kind == "code":
        cell.update({"execution_count": None, "outputs": []})
    cells.append(cell)


for line in text.split("\n"):
    if line.startswith("# %% [markdown]"):
        flush()
        kind, buf = "markdown", []
    elif line.startswith("# %%"):
        flush()
        kind, buf = "code", []
    else:
        buf.append(line)
flush()

nb = {
    "nbformat": 4,
    "nbformat_minor": 5,
    "metadata": {
        "accelerator": "GPU",
        "colab": {"provenance": [], "gpuType": "T4"},
        "kernelspec": {"name": "python3", "display_name": "Python 3"},
        "language_info": {"name": "python"},
    },
    "cells": cells,
}
for i, c in enumerate(nb["cells"]):
    c["id"] = f"cell-{i:02d}"
with open(dest, "w", encoding="utf-8", newline="\n") as f:
    json.dump(nb, f, indent=1, ensure_ascii=False)
    f.write("\n")
print(len(cells), "cells ->", dest)
