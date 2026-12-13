"""Tile renders into a labelled pick sheet: one row per style, one column per species."""
import argparse
import os
from PIL import Image, ImageDraw, ImageFont

BG = {"vinyl": "#FFF3E3", "clay": "#F4EDE4", "plush": "#F7EFE6", "faceted": "#EEF2F6"}
LABEL = {"vinyl": "A · Vinyl toy", "clay": "B · Clay", "plush": "C · Felt plush", "faceted": "D · Faceted low-poly"}

def contact_shadow(im):
    """Soft elliptical shadow under the lowest opaque pixels of a sprite."""
    from PIL import ImageFilter
    a = im.split()[3]
    bbox = a.getbbox() or (0, 0, im.width, im.height)
    w = (bbox[2] - bbox[0]) * 0.8
    cx, cy = (bbox[0] + bbox[2]) / 2, bbox[3] - 2
    sh = Image.new("RGBA", im.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse((cx - w / 2, cy - w * 0.09, cx + w / 2, cy + w * 0.09), fill=(60, 40, 25, 70))
    return sh.filter(ImageFilter.GaussianBlur(im.width / 60))


ap = argparse.ArgumentParser()
ap.add_argument("--renders", default=os.path.join(os.path.dirname(__file__), "renders"))
ap.add_argument("--styles", default="vinyl,clay,plush,faceted")
ap.add_argument("--species", default="dog,cat,goldfish")
ap.add_argument("--stage", default="grown")
ap.add_argument("--out", required=True)
ap.add_argument("--cell", type=int, default=360)
ap.add_argument("--variants", default="", help="comma list; rows become variants of the first style")
a = ap.parse_args()
styles, species, S = a.styles.split(","), a.species.split(","), a.cell
VLABEL = {"classic": "1 · Classic", "bigeyes": "2 · Big eyes", "colourway": "3 · New colourway"}
rows = [(styles[0], v) for v in a.variants.split(",")] if a.variants else [(st, "classic") for st in styles]
left, top = 250, 44
sheet = Image.new("RGB", (left + len(species) * S, top + len(rows) * S), "#FFFFFF")
d = ImageDraw.Draw(sheet)
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
for c, sp in enumerate(species):
    d.text((left + c * S + S // 2 - 40, 10), sp.capitalize(), fill="#2A2018", font=font)
for r, (st, v) in enumerate(rows):
    d.text((14, top + r * S + S // 2 - 12), VLABEL[v] if a.variants else LABEL.get(st, st), fill="#2A2018", font=font)
    for c, sp in enumerate(species):
        fn = f"{st}-{sp}-{a.stage}" + ("" if v == "classic" else f"-{v}") + ".png"
        im = Image.open(os.path.join(a.renders, fn)).convert("RGBA").resize((S, S))
        cell = Image.new("RGBA", (S, S), BG.get(st, "#FFFFFF"))
        cell.alpha_composite(contact_shadow(im))
        cell.alpha_composite(im)
        sheet.paste(cell.convert("RGB"), (left + c * S, top + r * S))
sheet.save(a.out)
print(a.out)
