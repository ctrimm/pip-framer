# Pip character art (Blender)

Characters are modelled procedurally in `build_characters.py` (primitives,
subdivision, Principled BSDF materials) and rendered with Cycles. No downloaded
assets: a style or proportion change is a parameter change.

```sh
python3 -m venv ~/.blender-venv && ~/.blender-venv/bin/pip install bpy==5.3.0
~/.blender-venv/bin/python build_characters.py --size 640 --samples 64     # → renders/
python3 contact_sheet.py --out pick-sheet-round1.png                      # labelled pick sheet
```

Round 1 explores four material directions × three species, grown stage:
A Vinyl toy · B Clay · C Felt plush · D Faceted low-poly.
