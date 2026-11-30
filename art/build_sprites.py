"""Layered sprite renders for the Pip component (Clay, big eyes).

For each species × stage this renders, from one fixed camera, a set of
transparent PNG layers that stack back into the full character:

  primary    – coat parts in neutral clay; the component tints them (colourway)
  secondary  – ears / spot / stripes / fins in neutral clay; tinted too
  fixed      – parts that keep their colour (muzzle, nose, collar, blush …)
  tail       – the tail alone, so the component can wag it around a pivot
  tongue     – (dog) the tongue alone, panted around its root
  whiskerL/R – (cat) each whisker pair, twitched around its root
  (goldfish) back – gravel and plant;  glass – the bowl glass, drawn on top

Every layer is rendered with all other objects set to holdout (animated
parts — tail, tongue, whiskers — are hidden instead of held out for the
layers behind them), so each pixel
belongs to exactly one layer and the stack reproduces the full render.
Eyes are not rendered: their centres and radii are projected to 2D and saved
in anchors.json so the component can draw live eyes (tracking, blinks).

    ~/.blender-venv/bin/python build_sprites.py [--size 512] [--samples 96]
"""
import argparse
import json
import math
import os

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

import build_characters as bc

NEUTRAL = "#F3EFEA"
# Layers the component moves at runtime. They are hidden (not held out) when the
# layers behind them render, so a wag / pant / twitch never uncovers a hole.
ANIMATED = {"tail", "tongue", "whiskerL", "whiskerR"}

PRIMARY_MATS = {"fur", "scales"}
SECONDARY_MATS = {"patch", "stripe", "fin"}


def classify(obj, species):
    n = obj.name
    if n.startswith("eye") or n.startswith("feye"):
        return "eye"
    if species == "goldfish":
        if n in ("water",):
            return "skip"
        if n == "bowl":
            return "glass"
        if n.startswith("pebble") or n.startswith("stem") or n.startswith("bubble"):
            return "back"
    if n == "tail":
        return "tail"
    if n == "tongue":
        return "tongue"
    if n.startswith("wh-"):
        return "whiskerL"
    if n.startswith("wh"):
        return "whiskerR"
    mats = {m.name.split(".")[0] for m in getattr(obj.data, "materials", []) if m}
    if mats & PRIMARY_MATS:
        return "primary"
    if mats & SECONDARY_MATS:
        return "secondary"
    return "fixed"


def project(cam, scene, world_co):
    v = world_to_camera_view(scene, cam, Vector(world_co))
    return (v.x, 1.0 - v.y)  # 0..1, origin top-left


def render_species(species, stage, out, size, samples, pose="awake"):
    bc.reset()
    style = dict(bc.STYLES["clay"])
    bc.TWEAK["eye"] = bc.VARIANTS["bigeyes"]["eye"]
    bc.FLAT["on"] = False
    root = bc.BUILDERS[species](style, stage)
    root.rotation_euler = (0, 0, math.radians(22))
    if species == "goldfish":
        # Profile view for the sprite: the component flips it to swim both ways
        fish = bpy.data.objects["fish"]
        fish.rotation_euler = (0, 0, math.radians(-22))
    if pose == "sleep" and species != "goldfish":
        # Lying down: legs tucked away, body settles onto the ground
        for o in list(bpy.data.objects):
            if o.name.startswith(("leg", "paw", "haunch")):
                o.hide_render = True
                o.hide_set(True)
        root.location.z -= 0.12
        root.scale = (1.04, 1.04, 0.9)
    bc.stage_scene(style, species, size, samples, True)
    scene = bpy.context.scene
    cam = scene.camera
    bpy.context.view_layer.update()

    # Neutral clay on tintable materials
    for m in bpy.data.materials:
        if m.name.split(".")[0] in PRIMARY_MATS | SECONDARY_MATS:
            m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = bc.hex_rgba(NEUTRAL)

    objs = [o for o in scene.objects if o.type in ("MESH", "CURVE") and not o.hide_get()]
    layers = {}
    for o in objs:
        layers.setdefault(classify(o, species), []).append(o)

    # Anchors: eyes, tail pivot, feet, head top
    anchors = {"size": size, "eyes": []}
    for o in layers.get("eye", []):
        if o.name.endswith(("_hl1", "_hl2")):
            continue
        c = o.matrix_world.translation
        r = max(o.matrix_world.to_scale())  # world radius (approx.)
        cam_right = cam.matrix_world.to_quaternion() @ Vector((1, 0, 0))
        p0 = project(cam, scene, c)
        p1 = project(cam, scene, c + cam_right * r)
        to_cam = (cam.matrix_world.translation - c).normalized()
        # Only eyes facing the camera are drawn
        normal = (c - o.parent.matrix_world.translation).normalized() if o.parent else to_cam
        anchors["eyes"].append({"name": o.name, "x": p0[0], "y": p0[1], "r": abs(p1[0] - p0[0]) * 0.75, "facing": normal.dot(to_cam)})
    if species != "goldfish":
        tail = bpy.data.objects.get("tail")
        if tail:
            pivot = tail.matrix_world @ tail.data.splines[0].bezier_points[0].co
            anchors["tailPivot"] = project(cam, scene, pivot)
        tongue = bpy.data.objects.get("tongue")
        if tongue and not tongue.hide_get():
            # Tongue root: top centre of the tongue (where it leaves the mouth)
            pts = [tongue.matrix_world @ Vector(c) for c in tongue.bound_box]
            top = Vector((sum(p.x for p in pts) / 8, sum(p.y for p in pts) / 8, max(p.z for p in pts)))
            anchors["tongueRoot"] = project(cam, scene, top)
        for side, prefix in (("whiskerL", "wh-"), ("whiskerR", "wh1")):
            roots = [o.matrix_world @ o.data.splines[0].bezier_points[0].co for o in bpy.data.objects if o.name.startswith(prefix) and o.type == "CURVE"]
            if roots:
                anchors[side + "Root"] = project(cam, scene, sum(roots, Vector()) / len(roots))
    else:
        fishobj = bpy.data.objects["fish"]
        anchors["fishCenter"] = project(cam, scene, fishobj.matrix_world.translation)
        fm = bpy.data.objects.get("fmouth")
        if fm:
            anchors["mouth"] = project(cam, scene, fm.matrix_world @ fm.data.splines[0].bezier_points[1].co)
        bowl = bpy.data.objects["bowl"]
        bp = [project(cam, scene, bowl.matrix_world @ Vector(c)) for c in bowl.bound_box]
        anchors["bowl"] = [min(p[0] for p in bp), min(p[1] for p in bp), max(p[0] for p in bp), max(p[1] for p in bp)]
        # Water surface height (z = 0.62 + bowl centre offset) projected at the bowl centre
        anchors["waterY"] = project(cam, scene, root.matrix_world @ Vector((0, 0, 2.07)))[1]
    # Bounding box of all visible geometry (for ground line / bubble placement)
    pts = []
    for o in objs:
        if classify(o, species) in ("eye", "skip"):
            continue
        for corner in o.bound_box:
            pts.append(project(cam, scene, o.matrix_world @ Vector(corner)))
    anchors["bbox"] = [min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)]

    # Render each layer with everything else as holdout; eyes hidden
    os.makedirs(out, exist_ok=True)
    files = {}
    for name, members in layers.items():
        if name in ("eye", "skip"):
            continue
        for o in objs:
            cls = classify(o, species)
            if name == "glass":
                # Glass alone: nothing behind it is cut out
                o.hide_render = o not in members
                o.is_holdout = False
            else:
                # Glass never occludes the fish or habitat (it is drawn on top)
                o.hide_render = cls in ("eye", "skip", "glass") or (name not in ANIMATED and cls in ANIMATED)
                o.is_holdout = o not in members
        fn = f"{stage}-{pose}-{name}.png"
        scene.render.filepath = os.path.join(out, fn)
        bpy.ops.render.render(write_still=True)
        files[name] = fn
    anchors["layers"] = files
    return anchors


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--species", default="dog,cat,goldfish")
    ap.add_argument("--stages", default="baby,kid,grown")
    ap.add_argument("--size", type=int, default=512)
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "sprites"))
    a = ap.parse_args()
    for sp in a.species.split(","):
        meta = {}
        for st in a.stages.split(","):
            for pose in (("awake",) if sp == "goldfish" else ("awake", "sleep")):
                meta[f"{st}-{pose}"] = render_species(sp, st, os.path.join(a.out, sp), a.size, a.samples, pose)
                print("sprites", sp, st, pose, list(meta[f"{st}-{pose}"]["layers"]))
        with open(os.path.join(a.out, sp, "anchors.json"), "w") as f:
            json.dump(meta, f, indent=1)
