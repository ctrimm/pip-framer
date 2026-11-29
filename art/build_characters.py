"""Pip character exploration — procedural Blender models, rendered with Cycles.

Run with the bpy Python module (Blender 5.x as a library):
    python build_characters.py [--styles vinyl,clay,plush] [--species dog,cat,goldfish] [--out renders] [--size 640] [--samples 64]

Every character is built from primitives in code (no downloaded assets), so a
style or proportion change is a parameter change, not a remodel.
"""
import argparse
import math
import os

import bpy
from mathutils import Vector

# ─────────────────────────────────────────────────────────────────────────────
# Palettes and style directions
# ─────────────────────────────────────────────────────────────────────────────

STYLES = {
    # Glossy designer-toy vinyl: saturated, clear-coated, crisp highlights.
    "vinyl": dict(rough=0.32, coat=0.9, coat_rough=0.08, sss=0.0, sheen=0.0, bump=0.0, bump_scale=0.0,
                  palette=dict(dog=("#E89B4E", "#8A4F28"), cat=("#F2A65A", "#C4622D"), goldfish=("#FF7A2F", "#FFB347")),
                  bg="#FFF3E3"),
    # Matte modelling clay: soft, slightly translucent, fingerprinted surface.
    "clay": dict(rough=0.74, coat=0.0, coat_rough=0.3, sss=0.25, sheen=0.0, bump=0.5, bump_scale=14.0,
                 palette=dict(dog=("#E2B07A", "#9C6B47"), cat=("#C9C2B8", "#7E766C"), goldfish=("#F08A4B", "#F5C16C")),
                 bg="#F4EDE4"),
    # Felt plush: fuzzy sheen, very matte, stitched-toy proportions.
    "plush": dict(rough=1.0, coat=0.0, coat_rough=0.3, sss=0.05, sheen=1.0, bump=0.45, bump_scale=700.0,
                  palette=dict(dog=("#F1C27D", "#B0784A"), cat=("#E8D9C5", "#B59A80"), goldfish=("#FF9466", "#FFD08A")),
                  bg="#F7EFE6"),
    # Faceted low-poly: flat-shaded planes, bright pastel, papercraft feel.
    "faceted": dict(rough=0.55, coat=0.0, coat_rough=0.3, sss=0.0, sheen=0.0, bump=0.0, bump_scale=0.0, flat=True,
                    palette=dict(dog=("#F0A35E", "#7C4A2B"), cat=("#7F8FA6", "#4A566B"), goldfish=("#FF8A3D", "#FFC15E")),
                    bg="#EEF2F6"),
}

FLAT = {"on": False}

# Round-2 variants within the chosen Clay direction
TWEAK = {"eye": 1.0}
VARIANTS = {
    "classic": dict(eye=1.0, palette=None),
    "bigeyes": dict(eye=1.3, palette=None),
    "colourway": dict(eye=1.15, palette=dict(dog=("#F3E4CF", "#A8693E"), cat=("#EE9F57", "#C4652C"), goldfish=("#E8452F", "#FFF4E8"))),
}

INK = "#1E1612"
BLUSH = "#F59A9A"


def hex_rgba(h, a=1.0):
    h = h.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    # sRGB → linear for Blender colour sockets
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), a)


# ─────────────────────────────────────────────────────────────────────────────
# Scene helpers
# ─────────────────────────────────────────────────────────────────────────────

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def bsdf_input(node, *names):
    for n in names:
        if n in node.inputs:
            return node.inputs[n]
    return None


def make_mat(name, color, style, rough=None, coat=None, metallic=0.0, emission=None, sss=None, sheen=None, bump=None, transmission=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = hex_rgba(color)
    p.inputs["Roughness"].default_value = style["rough"] if rough is None else rough
    p.inputs["Metallic"].default_value = metallic
    c = bsdf_input(p, "Coat Weight", "Clearcoat")
    if c:
        c.default_value = style["coat"] if coat is None else coat
    cr = bsdf_input(p, "Coat Roughness", "Clearcoat Roughness")
    if cr:
        cr.default_value = style["coat_rough"]
    s = bsdf_input(p, "Subsurface Weight", "Subsurface")
    if s:
        s.default_value = style["sss"] if sss is None else sss
    sr = bsdf_input(p, "Subsurface Radius")
    if sr:
        sr.default_value = (0.4, 0.2, 0.12)
    sh = bsdf_input(p, "Sheen Weight", "Sheen")
    if sh:
        sh.default_value = style["sheen"] if sheen is None else sheen
    shr = bsdf_input(p, "Sheen Roughness")
    if shr:
        shr.default_value = 0.5
    tw = bsdf_input(p, "Transmission Weight", "Transmission")
    if tw:
        tw.default_value = transmission
    if emission:
        e = bsdf_input(p, "Emission Color", "Emission")
        e.default_value = hex_rgba(emission)
        es = bsdf_input(p, "Emission Strength")
        if es:
            es.default_value = 3.0
    if alpha < 1.0:
        p.inputs["Alpha"].default_value = alpha
    b = style["bump"] if bump is None else bump
    if b > 0:
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = style["bump_scale"]
        noise.inputs["Detail"].default_value = 8.0
        bumpn = nt.nodes.new("ShaderNodeBump")
        bumpn.inputs["Strength"].default_value = b
        nt.links.new(noise.outputs["Fac"], bumpn.inputs["Height"])
        nt.links.new(bumpn.outputs["Normal"], p.inputs["Normal"])
    return m


def smooth(obj, levels=2):
    if FLAT["on"]:
        for poly in obj.data.polygons:
            poly.use_smooth = False
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True
    if levels:
        mod = obj.modifiers.new("subsurf", "SUBSURF")
        mod.levels = levels
        mod.render_levels = levels


def sphere(name, loc, scale, mat, rot=(0, 0, 0), parent=None, levels=2):
    seg, ring = (12, 7) if FLAT["on"] else (32, 16)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=ring, radius=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    smooth(o, levels)
    if parent:
        o.parent = parent
    return o


def cone(name, loc, r1, r2, depth, mat, rot=(0, 0, 0), parent=None):
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(mat)
    smooth(o, 2)
    if parent:
        o.parent = parent
    return o


def torus(name, loc, major, minor, mat, rot=(0, 0, 0), scale=(1, 1, 1), parent=None):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, location=loc, rotation=rot, major_segments=48, minor_segments=16)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    smooth(o, 1)
    if parent:
        o.parent = parent
    return o


def tube(name, points, radius, mat, taper=None, parent=None):
    """A bevelled bezier tube through points (tails, whiskers, plant stems)."""
    cd = bpy.data.curves.new(name, "CURVE")
    cd.dimensions = "3D"
    cd.bevel_depth = radius
    cd.bevel_resolution = 6
    cd.use_fill_caps = True
    sp = cd.splines.new("BEZIER")
    sp.bezier_points.add(len(points) - 1)
    for bp, p in zip(sp.bezier_points, points):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    if taper:
        for bp, r in zip(sp.bezier_points, taper):
            bp.radius = r
    o = bpy.data.objects.new(name, cd)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o


def eye(name, loc, r, style, parent, look=(0.0, -1.0, 0.0)):
    """Glossy ink eye with two catch-lights."""
    r *= TWEAK["eye"]
    ink = make_mat(name + "_ink", INK, style, rough=0.08, coat=1.0, sss=0.0, sheen=0.0, bump=0.0)
    white = make_mat(name + "_hl", "#FFFFFF", style, rough=0.2, coat=0.0, sss=0.0, sheen=0.0, bump=0.0, emission="#FFFFFF")
    e = sphere(name, loc, (r, r * 0.7, r * 1.12), ink, parent=parent)
    lv = Vector(look).normalized()
    hl = Vector(loc) + lv * r * 0.62 + Vector((r * 0.32, 0, r * 0.38))
    sphere(name + "_hl1", hl, (r * 0.26,) * 3, white, parent=parent, levels=1)
    hl2 = Vector(loc) + lv * r * 0.6 + Vector((-r * 0.28, 0, -r * 0.34))
    sphere(name + "_hl2", hl2, (r * 0.12,) * 3, white, parent=parent, levels=1)
    return e


def empty(name, loc=(0, 0, 0), rot=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    o.location = loc
    o.rotation_euler = rot
    bpy.context.collection.objects.link(o)
    return o


# ─────────────────────────────────────────────────────────────────────────────
# Characters (z up, facing −Y). Chibi proportions: head ≈ body.
# ─────────────────────────────────────────────────────────────────────────────

def build_dog(style, stage="grown"):
    main, sec = style["palette"]["dog"]
    root = empty("dog")
    fur = make_mat("fur", main, style)
    patch = make_mat("patch", sec, style)
    cream = make_mat("muzzle", "#FFF1DC", style)
    blush = make_mat("blush", BLUSH, style, rough=0.6, coat=0.0)
    nose = make_mat("nose", INK, style, rough=0.15, coat=1.0, bump=0.0, sheen=0.0, sss=0.0)
    red = make_mat("collar", "#D9473F", style, rough=0.35, coat=0.6, bump=0.0, sheen=0.0)
    gold = make_mat("tag", "#F2C14E", style, rough=0.25, metallic=1.0, coat=0.0, bump=0.0, sheen=0.0)
    tongue = make_mat("tongue", "#F07A8A", style, rough=0.4, coat=0.4, bump=0.0, sheen=0.0)

    # Body + legs
    sphere("body", (0, 0.1, 0.72), (0.78, 0.92, 0.62), fur, parent=root)
    for i, (x, y) in enumerate([(-0.42, -0.42), (0.42, -0.42), (-0.4, 0.55), (0.4, 0.55)]):
        sphere(f"leg{i}", (x, y, 0.22), (0.22, 0.24, 0.24), fur, parent=root)
        sphere(f"paw{i}", (x, y - 0.06, 0.08), (0.2, 0.24, 0.1), cream, parent=root)
    sphere("spot", (0.52, 0.28, 0.98), (0.34, 0.36, 0.26), patch, rot=(0, 0.6, 0), parent=root)
    tube("tail", [(0, 0.92, 0.9), (0.05, 1.18, 1.18), (0.18, 1.2, 1.48)], 0.09, fur, taper=[1.0, 0.85, 0.55], parent=root)

    # Head
    hz = 1.78
    sphere("head", (0, -0.12, hz), (0.86, 0.8, 0.78), fur, parent=root)
    sphere("muzzle", (0, -0.74, hz - 0.2), (0.42, 0.3, 0.3), cream, parent=root)
    sphere("nose", (0, -1.0, hz - 0.08), (0.13, 0.09, 0.1), nose, parent=root)
    tube("mouth", [(-0.12, -1.0, hz - 0.3), (0, -1.03, hz - 0.36), (0.12, -1.0, hz - 0.3)], 0.018, nose, parent=root)
    sphere("tongue", (0.0, -0.96, hz - 0.43), (0.1, 0.05, 0.12), tongue, parent=root)
    for sx in (-1, 1):
        eye(f"eye{sx}", (sx * 0.34, -0.72, hz + 0.1), 0.16, style, root)
        sphere(f"blush{sx}", (sx * 0.56, -0.62, hz - 0.18), (0.13, 0.04, 0.08), blush, rot=(0, 0, sx * -0.6), parent=root)
        # Floppy ears hang from the top-sides of the head
        sphere(f"ear{sx}", (sx * 0.8, 0.0, hz - 0.05), (0.16, 0.28, 0.48), patch, rot=(0.1, sx * -0.3, 0), parent=root)
    if stage != "baby":
        torus("collar", (0, -0.12, hz - 0.68), 0.6, 0.07, red, rot=(0.25, 0, 0), scale=(1, 0.95, 1), parent=root)
        sphere("tag", (0, -0.7, hz - 0.84), (0.09, 0.03, 0.09), gold, parent=root)
    return root


def build_cat(style, stage="grown"):
    main, sec = style["palette"]["cat"]
    root = empty("cat")
    fur = make_mat("fur", main, style)
    stripe = make_mat("stripe", sec, style)
    cream = make_mat("muzzle", "#FFF6EA", style)
    inner = make_mat("inner_ear", "#F4A6A6", style, rough=0.6, coat=0.0)
    blush = make_mat("blush", BLUSH, style, rough=0.6, coat=0.0)
    nose = make_mat("nose", "#E7798A", style, rough=0.3, coat=0.6, bump=0.0, sheen=0.0)
    ink = make_mat("whisker", INK, style, rough=0.3, coat=0.0, bump=0.0, sheen=0.0)

    # Loaf-ish sitting body
    sphere("body", (0, 0.15, 0.7), (0.72, 0.8, 0.68), fur, parent=root)
    sphere("chest", (0, -0.42, 0.78), (0.42, 0.3, 0.46), cream, parent=root)
    for i, x in enumerate((-0.3, 0.3)):
        sphere(f"paw{i}", (x, -0.48, 0.14), (0.19, 0.24, 0.13), cream, parent=root)
    for i, x in enumerate((-0.55, 0.55)):
        sphere(f"haunch{i}", (x, 0.35, 0.36), (0.3, 0.42, 0.34), fur, parent=root)
    # Stripes on the back
    for i, y in enumerate((0.05, 0.3, 0.55)):
        sphere(f"stripe{i}", (0, y, 1.3 - i * 0.12), (0.5, 0.07, 0.1), stripe, rot=(0.4 + i * 0.2, 0, 0), parent=root)
    tube("tail", [(0.4, 0.75, 0.25), (1.0, 0.6, 0.35), (1.15, 0.2, 0.9), (0.95, -0.05, 1.35)], 0.11, fur, taper=[1, 1, 0.9, 0.7], parent=root)

    hz = 1.72
    sphere("head", (0, -0.05, hz), (0.9, 0.78, 0.72), fur, parent=root)
    sphere("muzzle", (0, -0.68, hz - 0.2), (0.3, 0.2, 0.18), cream, parent=root)
    cone("nose", (0, -0.86, hz - 0.08), 0.07, 0.0, 0.08, nose, rot=(math.radians(-100), 0, 0), parent=root)
    tube("mouthL", [(-0.13, -0.85, hz - 0.18), (-0.065, -0.87, hz - 0.25), (0, -0.87, hz - 0.18)], 0.016, ink, parent=root)
    tube("mouthR", [(0, -0.87, hz - 0.18), (0.065, -0.87, hz - 0.25), (0.13, -0.85, hz - 0.18)], 0.016, ink, parent=root)
    ear_s = 1.35 if stage == "baby" else 1.0
    for sx in (-1, 1):
        eye(f"eye{sx}", (sx * 0.34, -0.63, hz + 0.08), 0.16, style, root)
        sphere(f"blush{sx}", (sx * 0.56, -0.55, hz - 0.16), (0.12, 0.04, 0.07), blush, rot=(0, 0, sx * -0.6), parent=root)
        rot = (math.radians(-8), sx * math.radians(18), 0)
        cone(f"ear{sx}", (sx * 0.52, -0.05, hz + 0.62 * ear_s), 0.3 * ear_s, 0.02, 0.62 * ear_s, fur, rot=rot, parent=root)
        cone(f"earin{sx}", (sx * 0.5, -0.16, hz + 0.58 * ear_s), 0.18 * ear_s, 0.01, 0.44 * ear_s, inner, rot=rot, parent=root)
        for k, dz in enumerate((0.0, -0.08)):
            tube(f"wh{sx}{k}", [(sx * 0.22, -0.84, hz - 0.12 + dz), (sx * 0.62, -0.82, hz - 0.08 + dz * 1.6), (sx * 0.95, -0.7, hz - 0.02 + dz * 2.4)], 0.008, ink, parent=root)
    if stage == "grown":
        for k in range(5):
            a = -0.5 + k * 0.25
            sphere(f"ruff{k}", (math.sin(a) * 0.38, -0.58 + abs(a) * 0.1, hz - 0.62 - abs(a) * 0.1), (0.13, 0.1, 0.16), cream, parent=root)
    return root


def build_goldfish(style, stage="grown"):
    main, sec = style["palette"]["goldfish"]
    root = empty("goldfish")
    scales = make_mat("scales", main, style)
    fin = make_mat("fin", sec, style, alpha=1.0, sss=0.3)
    belly = make_mat("belly", "#FFE3C2", style)
    blush = make_mat("blush", BLUSH, style, rough=0.6, coat=0.0)
    ink = make_mat("mouth", INK, style, rough=0.2, coat=0.6, bump=0.0, sheen=0.0)
    glass = make_mat("glass", "#FFFFFF", style, rough=0.0, coat=0.0, sss=0.0, sheen=0.0, bump=0.0, transmission=1.0)
    water = make_mat("water", "#BFE8FF", style, rough=0.25, coat=0.0, sss=0.0, sheen=0.0, bump=0.0, transmission=0.0, alpha=0.28)
    for m_, ior in ((glass, 1.08), (water, 1.04)):
        m_.node_tree.nodes["Principled BSDF"].inputs["IOR"].default_value = ior
    gravel = [make_mat(f"gravel{i}", c, style, rough=0.7, coat=0.0, sheen=0.0) for i, c in enumerate(("#D9C6A5", "#B39A7A", "#EFE2C8", "#9DB4C0"))]
    leaf = make_mat("plant", "#4FA36A", style, rough=0.5, coat=0.2, sheen=0.0)

    # Bowl: open glass sphere, water to ~70 %
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=1.55, location=(0, 0, 1.45))
    bowl = bpy.context.object
    bowl.name = "bowl"
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    for v in bowl.data.vertices:
        v.select = v.co.z > 1.15
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.delete(type="VERT")
    bpy.ops.object.mode_set(mode="OBJECT")
    bowl.modifiers.new("solid", "SOLIDIFY").thickness = 0.04
    smooth(bowl, 1)
    bowl.data.materials.append(glass)
    bowl.parent = root
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=1.5, location=(0, 0, 1.45))
    w = bpy.context.object
    w.name = "water"
    for v in w.data.vertices:
        v.select = v.co.z > 0.62
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    for v in w.data.vertices:
        v.select = v.co.z > 0.62
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.delete(type="VERT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.edge_face_add()
    bpy.ops.object.mode_set(mode="OBJECT")
    smooth(w, 1)
    w.data.materials.append(water)
    w.parent = root
    import random
    rnd = random.Random(4)
    for i in range(38):
        a = rnd.random() * math.tau
        r = rnd.random() ** 0.5 * 0.68
        sphere(f"pebble{i}", (math.cos(a) * r, math.sin(a) * r, 0.24 + rnd.random() * 0.1 - r * 0.12), (0.12 + rnd.random() * 0.06, 0.1, 0.07), gravel[i % 4], rot=(0, 0, a), parent=root, levels=1)
    tube("stem1", [(-0.75, 0.45, 0.3), (-0.95, 0.5, 0.9), (-0.8, 0.55, 1.45), (-0.95, 0.5, 1.85)], 0.06, leaf, taper=[1, 0.9, 0.7, 0.4], parent=root)
    tube("stem2", [(-0.6, 0.6, 0.3), (-0.45, 0.65, 0.8), (-0.6, 0.65, 1.25)], 0.05, leaf, taper=[1, 0.8, 0.4], parent=root)

    # Fish, swimming left-to-right, three-quarter toward camera
    fs = {"baby": 0.75, "kid": 1.0, "grown": 1.25}[stage]
    f = empty("fish", loc=(0.1, -0.35, 1.3), rot=(0, 0, math.radians(-62)))
    f.parent = root
    f.scale = (fs, fs, fs)
    sphere("fbody", (0, 0, 0), (0.62, 0.42, 0.5), scales, parent=f)
    sphere("fbelly", (0.05, -0.18, -0.16), (0.42, 0.26, 0.3), belly, parent=f)
    sphere("ftail1", (-0.72, 0, 0.18), (0.36, 0.05, 0.3), fin, rot=(0, math.radians(-35), 0), parent=f)
    sphere("ftail2", (-0.72, 0, -0.18), (0.36, 0.05, 0.3), fin, rot=(0, math.radians(35), 0), parent=f)
    if stage == "grown":
        sphere("ftail3", (-0.95, 0, 0.32), (0.32, 0.04, 0.22), fin, rot=(0, math.radians(-55), 0), parent=f)
        sphere("ftail4", (-0.95, 0, -0.32), (0.32, 0.04, 0.22), fin, rot=(0, math.radians(55), 0), parent=f)
    sphere("fdorsal", (-0.05, 0, 0.5), (0.3, 0.04, 0.2), fin, rot=(0, math.radians(15), 0), parent=f)
    fl = 0.28 if stage != "baby" else 0.18
    sphere("fpec", (0.18, -0.38, -0.12), (fl, 0.03, 0.12), fin, rot=(math.radians(20), math.radians(-30), math.radians(25)), parent=f)
    for sx, y in ((1, -0.33), (-1, 0.33)):
        eye(f"feye{sx}", (0.36, y, 0.12), 0.14, style, f, look=(0.3, -1.0 if sx > 0 else 1.0, 0))
    sphere("fblush", (0.42, -0.33, -0.06), (0.08, 0.03, 0.05), blush, parent=f)
    tube("fmouth", [(0.6, -0.08, -0.05), (0.63, -0.02, -0.08), (0.6, 0.04, -0.05)], 0.02, ink, parent=f)
    # A couple of bubbles
    bub = make_mat("bubble", "#FFFFFF", style, rough=0.0, coat=0.0, sss=0.0, sheen=0.0, bump=0.0, transmission=1.0)
    for i, (x, z, r) in enumerate(((0.95, 1.9, 0.07), (1.05, 2.25, 0.05), (0.9, 2.55, 0.035))):
        sphere(f"bubble{i}", (x, -0.2, z), (r, r, r), bub, parent=root, levels=1)
    return root


BUILDERS = {"dog": build_dog, "cat": build_cat, "goldfish": build_goldfish}


# ─────────────────────────────────────────────────────────────────────────────
# Lighting, camera, render
# ─────────────────────────────────────────────────────────────────────────────

def stage_scene(style, species, size, samples, transparent):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.render.resolution_x = s.render.resolution_y = size
    s.render.film_transparent = transparent
    # Glass stays alpha-transparent, so the bowl shows the real page behind it
    s.cycles.film_transparent_glass = transparent
    s.cycles.film_transparent_roughness = 0.1
    for vt in ("Khronos PBR Neutral", "AgX"):
        try:
            s.view_settings.view_transform = vt
            break
        except TypeError:
            continue
    s.cycles.max_bounces = 16
    s.cycles.transmission_bounces = 16
    s.cycles.transparent_max_bounces = 16
    s.cycles.glossy_bounces = 8


    world = bpy.data.worlds.new("w")
    s.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = hex_rgba(style["bg"])
    bg.inputs["Strength"].default_value = 0.35

    # No ground plane: sprites stay clean; a soft contact shadow is added at
    # composite time (contact_sheet.py) or by the component itself.

    def light(name, kind, loc, energy, size_, color="#FFFFFF"):
        bpy.ops.object.light_add(type=kind, location=loc)
        l = bpy.context.object
        l.name = name
        l.data.energy = energy
        l.data.color = hex_rgba(color)[:3]
        if kind == "AREA":
            l.data.size = size_
        d = Vector((0, 0, 1.2)) - l.location
        l.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

    light("key", "AREA", (3.5, -4.5, 5.5), 620, 9.0, "#FFF4E6")
    light("fill", "AREA", (-5, -3, 3.5), 220, 12.0, "#E6F0FF")
    light("rim", "AREA", (-1.5, 5, 4.5), 420, 3.0, "#FFFFFF")

    target = Vector((0, 0, 1.3 if species != "goldfish" else 1.25))
    cam_loc = Vector((2.9, -7.2, 3.2)) if species != "goldfish" else Vector((2.6, -7.6, 3.4))
    bpy.ops.object.camera_add(location=cam_loc)
    cam = bpy.context.object
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 74
    s.camera = cam


def render(style_name, species, out, size=640, samples=64, stage="grown", transparent=True, yaw_deg=22, variant="classic"):
    reset()
    style = dict(STYLES[style_name])
    v = VARIANTS[variant]
    TWEAK["eye"] = v["eye"]
    if v["palette"]:
        style["palette"] = v["palette"]
    FLAT["on"] = bool(style.get("flat"))
    root = BUILDERS[species](style, stage)
    root.rotation_euler = (0, 0, math.radians(yaw_deg))
    stage_scene(style, species, size, samples, transparent)
    os.makedirs(out, exist_ok=True)
    name = f"{style_name}-{species}-{stage}" + ("" if variant == "classic" else f"-{variant}")
    path = os.path.join(out, name + ".png")
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--styles", default="vinyl,clay,plush,faceted")
    ap.add_argument("--species", default="dog,cat,goldfish")
    ap.add_argument("--stages", default="grown")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "renders"))
    ap.add_argument("--size", type=int, default=640)
    ap.add_argument("--samples", type=int, default=64)
    ap.add_argument("--variants", default="classic")
    a = ap.parse_args()
    for st in a.styles.split(","):
        for sp in a.species.split(","):
            for stage in a.stages.split(","):
                for v in a.variants.split(","):
                    print("rendered", render(st, sp, a.out, a.size, a.samples, stage, variant=v))
