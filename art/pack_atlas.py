"""Pack rendered sprite layers into one WebP atlas per species × stage and write
a manifest (cell positions + anchors) for the component.

    python3 pack_atlas.py            → atlas/<species>-<stage>.webp + atlas/manifest.json
"""
import json
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SPRITES = os.path.join(HERE, "sprites")
OUT = os.path.join(HERE, "atlas")
ORDER = ["back", "tail", "primary", "secondary", "fixed", "tongue", "whiskerL", "whiskerR", "glass"]
CELL = 512
QUALITY = 88


def r4(v):
    return round(v, 4)


def main():
    os.makedirs(OUT, exist_ok=True)
    manifest = {"cell": CELL, "species": {}}
    for species in ("dog", "cat", "goldfish"):
        meta = json.load(open(os.path.join(SPRITES, species, "anchors.json")))
        sp = manifest["species"][species] = {}
        for stage in ("baby", "kid", "grown"):
            poses = [p for p in ("awake", "sleep") if f"{stage}-{p}" in meta]
            cols = max(len(meta[f"{stage}-{p}"]["layers"]) for p in poses)
            atlas = Image.new("RGBA", (cols * CELL, len(poses) * CELL), (0, 0, 0, 0))
            entry = {"file": f"{species}-{stage}.webp", "cols": cols, "rows": len(poses), "poses": {}}
            for row, pose in enumerate(poses):
                m = meta[f"{stage}-{pose}"]
                layers = [l for l in ORDER if l in m["layers"]]
                cells = {}
                union = None  # pixel bounds of the pet itself (not bowl or habitat)
                glass_box = None
                for col, layer in enumerate(layers):
                    im = Image.open(os.path.join(SPRITES, species, m["layers"][layer])).convert("RGBA")
                    if im.size != (CELL, CELL):
                        im = im.resize((CELL, CELL), Image.LANCZOS)
                    atlas.paste(im, (col * CELL, row * CELL))
                    cells[layer] = [col, row]
                    box = im.split()[3].point(lambda v: 255 if v > 24 else 0).getbbox()
                    if not box:
                        continue
                    if layer == "glass":
                        glass_box = box
                    elif layer != "back":
                        union = box if union is None else (min(union[0], box[0]), min(union[1], box[1]), max(union[2], box[2]), max(union[3], box[3]))
                pe = {
                    "cells": cells,
                    "order": layers,
                    "eyes": [{"x": r4(e["x"]), "y": r4(e["y"]), "r": r4(e["r"])} for e in m["eyes"] if e["facing"] >= 0.3],
                    # Measured from rendered pixels: projected 3D boxes overestimate in perspective
                    "bbox": [r4(v / CELL) for v in union] if union else [r4(v) for v in m["bbox"]],
                }
                if "tailPivot" in m:
                    pe["tail"] = [r4(v) for v in m["tailPivot"]]
                for key, out_key in (("tongueRoot", "tongue"), ("whiskerLRoot", "whiskerL"), ("whiskerRRoot", "whiskerR"), ("mouth", "mouth")):
                    if key in m:
                        pe[out_key] = [r4(v) for v in m[key]]
                if "fishCenter" in m:
                    pe["fish"] = [r4(v) for v in m["fishCenter"]]
                    pe["bowl"] = [r4(v / CELL) for v in glass_box] if glass_box else [r4(v) for v in m["bowl"]]
                    pe["waterY"] = r4(m["waterY"])
                entry["poses"][pose] = pe
            path = os.path.join(OUT, entry["file"])
            atlas.save(path, "WEBP", quality=QUALITY, method=6)
            entry["bytes"] = os.path.getsize(path)
            sp[stage] = entry
            print(entry["file"], entry["bytes"] // 1024, "KB")
    json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
