"""Composite layered sprites with colourway tints + drawn eyes (mirrors what the
component does at runtime with an SVG multiply filter) into a preview sheet."""
import argparse
import json
import os

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

COLOURWAYS = {
    "dog": [("Golden", "#E2B07A", "#9C6B47"), ("Cream", "#F3E4CF", "#A8693E"), ("Chocolate", "#8B5A3C", "#5A3825"), ("Black & tan", "#3A302B", "#C68A55"), ("Snow", "#F7F4F0", "#D9CFC4"), ("All black", "#2B2624", "#1F1B19"), ("Red", "#B5532E", "#7A3420")],
    "cat": [("Grey", "#C9C2B8", "#7E766C"), ("Ginger", "#EE9F57", "#C4652C"), ("Black", "#3B3633", "#2A2523"), ("Cream", "#F2E6D6", "#D4B896"), ("Blue", "#8C96A8", "#5F6A7D"), ("Lilac", "#B8A9B5", "#8A7A88")],
    "goldfish": [("Orange", "#F08A4B", "#F5C16C"), ("Red & white", "#E8452F", "#FFF4E8"), ("Gold", "#F2B33D", "#FFE08A"), ("Black moor", "#3A3A42", "#6A6A78"), ("Sky", "#5DA9E9", "#BDE3FF"), ("Pearl", "#F6EFE8", "#F28C38")],
}
ORDER = {"dog": ["tail", "primary", "secondary", "fixed"], "cat": ["tail", "primary", "secondary", "fixed"], "goldfish": ["back", "primary", "secondary", "fixed", "glass"]}
INK = (30, 22, 18, 255)


def tint(layer, hexcol):
    """Multiply the neutral clay layer by the colour, keeping its alpha."""
    h = hexcol.lstrip("#")
    col = Image.new("RGBA", layer.size, (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255))
    rgb = ImageChops.multiply(layer.convert("RGB"), col.convert("RGB"))
    # Neutral is #F3EFEA, not white: lift slightly so the tint lands on the swatch
    rgb = rgb.point(lambda v: min(255, int(v * 1.06)))
    out = rgb.convert("RGBA")
    out.putalpha(layer.split()[3])
    return out


def draw_eyes(img, eyes, scale):
    s = 4  # supersample
    big = Image.new("RGBA", (img.width * s, img.height * s), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    W = img.width * s
    for e in eyes:
        if e["facing"] < 0.3:
            continue
        x, y, r = e["x"] * W, e["y"] * W, e["r"] * W
        d.ellipse((x - r, y - r * 1.12, x + r, y + r * 1.12), fill=INK)
        hr = r * 0.32
        d.ellipse((x + r * 0.3 - hr, y - r * 0.42 - hr, x + r * 0.3 + hr, y - r * 0.42 + hr), fill=(255, 255, 255, 255))
        hr2 = r * 0.14
        d.ellipse((x - r * 0.32 - hr2, y + r * 0.34 - hr2, x - r * 0.32 + hr2, y + r * 0.34 + hr2), fill=(255, 255, 255, 230))
    big = big.resize(img.size, Image.LANCZOS)
    img.alpha_composite(big)


def compose(sprite_dir, species, stage, primary, secondary):
    allm = json.load(open(os.path.join(sprite_dir, species, "anchors.json")))
    meta = allm.get(f"{stage}-awake") or allm[stage]
    base = None
    for name in ORDER[species]:
        if name not in meta["layers"]:
            continue
        layer = Image.open(os.path.join(sprite_dir, species, meta["layers"][name])).convert("RGBA")
        if name in ("primary", "tail"):
            layer = tint(layer, primary)
        elif name == "secondary":
            layer = tint(layer, secondary)
        if base is None:
            base = Image.new("RGBA", layer.size, (0, 0, 0, 0))
        base.alpha_composite(layer)
        if species == "goldfish" and name == "fixed":
            draw_eyes(base, meta["eyes"], 1)
    if species != "goldfish":
        draw_eyes(base, meta["eyes"], 1)
    return base


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--sprites", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "sprites"))
    ap.add_argument("--species", default="dog,cat,goldfish")
    ap.add_argument("--stage", default="grown")
    ap.add_argument("--cell", type=int, default=240)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    species = a.species.split(",")
    S, left, top = a.cell, 150, 10
    sheet = Image.new("RGB", (left + 7 * S, top + len(species) * (S + 34)), "#FFFFFF")
    d = ImageDraw.Draw(sheet)
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 20)
    small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 16)
    for r, sp in enumerate(species):
        y0 = top + r * (S + 34)
        d.text((14, y0 + S // 2 - 10), sp.capitalize(), fill="#2A2018", font=font)
        for c, (name, p, s2) in enumerate(COLOURWAYS[sp]):
            im = compose(a.sprites, sp, a.stage, p, s2).resize((S, S), Image.LANCZOS)
            cell = Image.new("RGBA", (S, S), "#F4EDE4")
            sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
            bb = im.split()[3].getbbox()
            w = (bb[2] - bb[0]) * 0.75
            cx, cy = (bb[0] + bb[2]) / 2, bb[3] - 2
            ImageDraw.Draw(sh).ellipse((cx - w / 2, cy - w * 0.08, cx + w / 2, cy + w * 0.08), fill=(60, 40, 25, 60))
            cell.alpha_composite(sh.filter(ImageFilter.GaussianBlur(S / 60)))
            cell.alpha_composite(im)
            sheet.paste(cell.convert("RGB"), (left + c * S, y0))
            d.text((left + c * S + 10, y0 + S + 6), name, fill="#5C4A3A", font=small)
    sheet.save(a.out)
    print(a.out)
