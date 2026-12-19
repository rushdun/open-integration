# SPDX-License-Identifier: AGPL-3.0-or-later
# Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
#
# Step 1 of the FBX to glTF pipeline: imports a vehicle FBX in Blender,
# cleans it and writes one glb in the Drive World frame (metres, y up,
# x right, forward is -z, origin on the ground under the middle of the axles).
#
#   blender -b -P tools/fbx-to-glb/blender_import.py -- in.fbx out.glb [options]
#   python  tools/fbx-to-glb/blender_import.py -- in.fbx out.glb [options]   (bpy module)
#
# Options:
#   --scale auto|<factor>     extra scale after import (auto: fixes cm/m mix-ups)
#   --forward +x|-x|+y|-y     axis the vehicle front faces after import (default +x)
#   --deny <regex>            names to remove (case-insensitive)
#   --wheel <regex>           names of wheel objects, bones or vertex groups
#   --no-join                 keep body objects separate
#   --report <file.json>      write what was kept and removed

import json
import math
import re
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector

DEFAULT_DENY = r"badge|logo|emblem|decal|brand|plate"
DEFAULT_WHEEL = r"^(?!.*steer).*(?<![a-z])(wheel|tire|tyre|rim)"
COLLISION = re.compile(r"^(UCX|UBX|USP|UCP)_", re.I)
LOD_COPY = re.compile(r"_LOD([1-9]\d*)(\.\d+)?$", re.I)


def parse_args(argv):
    args = argv[argv.index("--") + 1:] if "--" in argv else argv[1:]
    opts = {"scale": "auto", "forward": "+x", "deny": DEFAULT_DENY, "wheel": DEFAULT_WHEEL,
            "join": True, "report": None}
    pos = []
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--no-join":
            opts["join"] = False
        elif a in ("--scale", "--forward", "--deny", "--wheel", "--report"):
            if i + 1 >= len(args):
                raise SystemExit(f"blender_import: {a} needs a value")
            opts[a[2:]] = args[i + 1]
            i += 1
        else:
            pos.append(a)
        i += 1
    if len(pos) != 2:
        raise SystemExit("usage: blender -b -P blender_import.py -- in.fbx out.glb [--scale auto|N] "
                         "[--forward +x|-x|+y|-y] [--deny REGEX] [--wheel REGEX] [--no-join] [--report FILE]")
    if opts["forward"] not in ("+x", "-x", "+y", "-y"):
        raise SystemExit("blender_import: --forward must be +x, -x, +y or -y")
    return pos[0], pos[1], opts


def log(msg):
    print(f"[blender_import] {msg}", flush=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # Some Blender 5.0 builds fail to import FBX lights: the importer writes
    # a light setting that the bundled render settings no longer define.
    # Lights are removed below anyway, so give the setting a place to go.
    try:
        cls = type(bpy.data.lights.new("probe", "POINT").cycles)
        bpy.data.lights.remove(bpy.data.lights["probe"])
        if "cast_shadow" not in cls.bl_rna.properties:
            cls.cast_shadow = bpy.props.BoolProperty(default=True)
    except Exception:  # noqa: BLE001
        pass


def meshes():
    return [o for o in bpy.data.objects if o.type == "MESH"]


def select_only(objs, active=None):
    bpy.context.view_layer.update()
    for o in bpy.data.objects:
        if o.name in bpy.context.view_layer.objects:
            o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or (objs[0] if objs else None)


def unparent_keep_world():
    for o in list(bpy.data.objects):
        if o.parent is not None:
            mw = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = mw


def delete_objects(objs):
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)


def world_bounds(objs):
    lo = np.full(3, np.inf)
    hi = np.full(3, -np.inf)
    for o in objs:
        n = len(o.data.vertices)
        if not n:
            continue
        co = np.empty(n * 3)
        o.data.vertices.foreach_get("co", co)
        co = co.reshape(n, 3)
        mw = np.array(o.matrix_world)
        p = co @ mw[:3, :3].T + mw[:3, 3]
        lo = np.minimum(lo, p.min(axis=0))
        hi = np.maximum(hi, p.max(axis=0))
    return Vector(lo), Vector(hi)


def dominant_groups(obj):
    out = []
    for v in obj.data.vertices:
        best = max(v.groups, key=lambda g: g.weight, default=None)
        out.append(best.group if best is not None and best.weight >= 0.5 else None)
    return out


def split_skinned_wheels(obj, wheel_re, report):
    """Separates the parts of a skinned mesh bound to wheel bones into their own objects."""
    names = {vg.index: vg.name for vg in obj.vertex_groups}
    wheel_groups = [i for i, n in names.items() if wheel_re.search(n)]
    if not wheel_groups:
        return []
    created = []
    dom = dominant_groups(obj)
    for gi in wheel_groups:
        if gi not in dom:
            continue
        select_only([obj])
        bpy.ops.object.mode_set(mode="EDIT")
        bm = bmesh.from_edit_mesh(obj.data)
        bm.verts.ensure_lookup_table()
        count = 0
        for f in bm.faces:
            sel = all(dom[v.index] == gi for v in f.verts)
            f.select_set(sel)
            count += sel
        bmesh.update_edit_mesh(obj.data)
        before = set(bpy.data.objects)
        if count:
            bpy.ops.mesh.separate(type="SELECTED")
        bpy.ops.object.mode_set(mode="OBJECT")
        new = [o for o in bpy.data.objects if o not in before]
        for n in new:
            n.name = f"wheel_src_{names[gi]}"
            n["dw_wheel"] = True
            created.append(n)
        # the separate call re-indexes the remaining vertices
        dom = dominant_groups(obj)
    if created:
        report["wheelsFromBones"] = [names[gi] for gi in wheel_groups]
    return created


def remove_denied_materials(obj, deny_re, report):
    mats = [(i, s.material) for i, s in enumerate(obj.material_slots) if s.material and deny_re.search(s.material.name)]
    if not mats:
        return
    idx = {i for i, _ in mats}
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    counts = {i: 0 for i in idx}
    faces = [f for f in bm.faces if f.material_index in idx]
    for f in faces:
        counts[f.material_index] += 1
    bmesh.ops.delete(bm, geom=faces, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    for i, m in sorted(mats, key=lambda t: t[0], reverse=True):
        if counts[i]:
            report["removed"].append({"name": m.name, "kind": "material", "object": obj.name, "faces": counts[i]})
        select_only([obj])
        obj.active_material_index = i
        bpy.ops.object.material_slot_remove()


def apply_transforms(objs):
    if not objs:
        return
    for o in objs:
        if o.data.users > 1:
            o.data = o.data.copy()
    select_only(objs)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def centre_origin(obj):
    lo, hi = world_bounds([obj])
    c = (lo + hi) / 2
    obj.data.transform(Matrix.Translation(-c))
    obj.matrix_world = Matrix.Translation(c)


def cluster_wheels(objs, gap):
    clusters = []
    for o in objs:
        lo, hi = world_bounds([o])
        c = (lo + hi) / 2
        for cl in clusters:
            if (cl["c"] - c).length < gap:
                cl["objs"].append(o)
                break
        else:
            clusters.append({"c": c, "objs": [o]})
    return clusters


def main():
    src, dst, opts = parse_args(sys.argv)
    deny_re = re.compile(opts["deny"], re.I) if opts["deny"] else None
    wheel_re = re.compile(opts["wheel"], re.I)
    report = {"input": src, "removed": [], "warnings": []}

    clear_scene()
    bpy.ops.import_scene.fbx(filepath=src, use_anim=False, use_custom_props=True)
    log(f"imported {len(bpy.data.objects)} objects from {src}")

    # Cameras, lights, empties, collision and LOD copies.
    unparent_keep_world()
    for o in list(bpy.data.objects):
        kind = None
        if o.type in ("CAMERA", "LIGHT", "EMPTY", "SPEAKER", "LIGHT_PROBE"):
            kind = o.type.lower()
        elif o.type == "MESH" and COLLISION.search(o.name):
            kind = "collision"
        elif o.type == "MESH" and LOD_COPY.search(o.name):
            kind = "lod"
        elif o.type not in ("MESH", "ARMATURE"):
            kind = o.type.lower()
        if kind:
            report["removed"].append({"name": o.name, "kind": kind})
            bpy.data.objects.remove(o, do_unlink=True)

    # Skinned meshes: keep the rest pose, drop the skeleton, split wheels by bone.
    wheel_objs = []
    for o in meshes():
        for m in list(o.modifiers):
            if m.type == "ARMATURE":
                o.modifiers.remove(m)
    for o in meshes():
        wheel_objs += split_skinned_wheels(o, wheel_re, report)
    for o in list(bpy.data.objects):
        if o.type == "ARMATURE":
            bpy.data.objects.remove(o, do_unlink=True)
    for o in meshes():
        o.vertex_groups.clear()
        if o.data.shape_keys:
            select_only([o])
            bpy.ops.object.shape_key_remove(all=True)

    # Badges, logos and decals, by object, mesh or material name.
    if deny_re:
        for o in meshes():
            if deny_re.search(o.name) or deny_re.search(o.data.name):
                report["removed"].append({"name": o.name, "kind": "object"})
                if o in wheel_objs:
                    wheel_objs.remove(o)
                bpy.data.objects.remove(o, do_unlink=True)
        for o in meshes():
            remove_denied_materials(o, deny_re, report)
    for o in meshes():
        if len(o.data.polygons) == 0:
            report["removed"].append({"name": o.name, "kind": "empty mesh"})
            if o in wheel_objs:
                wheel_objs.remove(o)
            bpy.data.objects.remove(o, do_unlink=True)
    for o in meshes():
        select_only([o])
        bpy.ops.object.material_slot_remove_unused()
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)

    if not meshes():
        raise SystemExit("blender_import: nothing left to export")

    # Units: FBX from Unreal is in centimetres; the importer converts using the
    # file's unit setting. Check the size and apply any extra factor.
    apply_transforms(meshes())
    lo, hi = world_bounds(meshes())
    size = max(hi - lo)
    factor = 1.0
    if opts["scale"] == "auto":
        if size > 40:
            factor = 0.01
            report["warnings"].append(f"largest size {size:.1f} looks like centimetres; scaled by 0.01")
        elif size < 0.2:
            factor = 100.0
            report["warnings"].append(f"largest size {size:.3f} looks too small; scaled by 100")
    else:
        factor = float(opts["scale"])
    # Rotate so the front faces Blender +y, which the glTF exporter writes as -z.
    turn = {"+x": math.pi / 2, "-x": -math.pi / 2, "+y": 0.0, "-y": math.pi}[opts["forward"]]
    xf = Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(factor, 4)
    for o in meshes():
        o.matrix_world = xf @ o.matrix_world
    apply_transforms(meshes())
    report["scale"] = factor
    report["forward"] = opts["forward"]

    # Wheels: from bones above, or by name, grouped by position (tyre + rim).
    for o in meshes():
        if o not in wheel_objs and (wheel_re.search(o.name) or wheel_re.search(o.data.name)):
            wheel_objs.append(o)
    lo, hi = world_bounds(meshes())
    clusters = cluster_wheels(wheel_objs, gap=max(0.15, 0.04 * (hi.y - lo.y)))
    wheels = []
    for i, cl in enumerate(clusters):
        objs = cl["objs"]
        if len(objs) > 1:
            select_only(objs)
            bpy.ops.object.join()
        w = bpy.context.view_layer.objects.active if len(objs) > 1 else objs[0]
        w.name = f"wheel_{i}"
        w.data.name = f"wheel_{i}"
        w["dw_wheel"] = True
        wheels.append(w)
    if not wheels:
        report["warnings"].append("no wheels found; origin uses the bounding box centre")

    # Body: everything else, joined into one object (one primitive per material).
    body = [o for o in meshes() if o not in wheels]
    if body and opts["join"] and len(body) > 1:
        select_only(body)
        bpy.ops.object.join()
        body = [bpy.context.view_layer.objects.active]
    if len(body) == 1:
        body[0].name = "body"
        body[0].data.name = "body"

    # Origin: on the ground, under the middle of the axles (or the body centre).
    lo, hi = world_bounds(meshes())
    if wheels:
        cs = [sum(world_bounds([w]), Vector()) / 2 for w in wheels]
        cx = (min(c.x for c in cs) + max(c.x for c in cs)) / 2
        cy = (min(c.y for c in cs) + max(c.y for c in cs)) / 2
    else:
        cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
    shift = Matrix.Translation((-cx, -cy, -lo.z))
    for o in meshes():
        o.matrix_world = shift @ o.matrix_world
    apply_transforms(meshes())
    for w in wheels:
        centre_origin(w)

    lo, hi = world_bounds(meshes())
    report["bounds"] = {"min": list(lo), "max": list(hi)}
    report["objects"] = [{"name": o.name, "wheel": bool(o.get("dw_wheel")), "triangles": sum(len(p.vertices) - 2 for p in o.data.polygons),
                          "materials": [s.material.name for s in o.material_slots if s.material]} for o in meshes()]
    for r in report["removed"]:
        log(f"removed {r['kind']}: {r['name']}" + (f" ({r['faces']} faces on {r['object']})" if "faces" in r else ""))
    for w in report["warnings"]:
        log(f"warning: {w}")

    bpy.ops.export_scene.gltf(
        filepath=dst, export_format="GLB", export_yup=True, export_apply=True,
        export_extras=True, export_animations=False, export_skins=False, export_morph=False,
        export_cameras=False, export_lights=False, export_materials="EXPORT",
        export_image_format="AUTO", use_selection=False)
    log(f"wrote {dst}")
    if opts["report"]:
        with open(opts["report"], "w", encoding="utf-8") as f:
            json.dump(report, f, indent=1)


if __name__ == "__main__":
    main()
