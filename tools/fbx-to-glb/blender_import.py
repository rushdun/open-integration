# SPDX-License-Identifier: AGPL-3.0-or-later
# Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
#
# Step 1 of the model pipeline: imports a vehicle or person model (FBX,
# glTF, GLB or OBJ) in Blender, cleans it and writes one glb in the Drive
# World frame (metres, y up, x right, forward is -z, origin on the ground
# under the middle of the axles).
#
#   blender -b -P tools/fbx-to-glb/blender_import.py -- in.fbx out.glb [options]
#   python  tools/fbx-to-glb/blender_import.py -- in.glb out.glb [options]   (bpy module)
#
# Options:
#   --scale auto|<factor>     extra scale after import (auto: fixes cm/m mix-ups)
#   --forward +x|-x|+y|-y     axis the front faces after import (default +x)
#   --deny <regex>            names to remove (case-insensitive)
#   --wheel <regex>           names of wheel objects, bones or vertex groups
#   --no-join                 keep body objects separate
#   --pose <action>[@frame]   for a skinned model: bake this animation frame
#                             instead of the rest pose
#   --fit L,W,H               scale to this length, width and height in metres
#                             (body per axis; wheels stay round)
#   --length L | --height H   scale evenly to this length or height
#   --paint material:<regex>  materials that take the paint colour
#   --paint texture:auto|<#rrggbb>
#                             faces of a texture atlas painted in that colour
#                             (auto: the largest saturated colour) move to a
#                             "paint" material; their shading is kept in
#                             vertex colours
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
COLLISION = re.compile(r"^(UCX|UBX|USP|UCP|collision)_", re.I)
LOD_COPY = re.compile(r"_LOD([1-9]\d*)(\.\d+)?$", re.I)


def parse_args(argv):
    args = argv[argv.index("--") + 1:] if "--" in argv else argv[1:]
    opts = {"scale": "auto", "forward": "+x", "deny": DEFAULT_DENY, "wheel": DEFAULT_WHEEL,
            "join": True, "report": None, "pose": None, "fit": None, "length": None, "height": None,
            "paint": None}
    pos = []
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--no-join":
            opts["join"] = False
        elif a in ("--scale", "--forward", "--deny", "--wheel", "--report", "--pose", "--fit", "--length",
                   "--height", "--paint"):
            if i + 1 >= len(args):
                raise SystemExit(f"blender_import: {a} needs a value")
            opts[a[2:]] = args[i + 1]
            i += 1
        else:
            pos.append(a)
        i += 1
    if len(pos) != 2:
        raise SystemExit("usage: blender -b -P blender_import.py -- in.(fbx|glb|gltf|obj) out.glb [--scale auto|N] "
                         "[--forward +x|-x|+y|-y] [--deny REGEX] [--wheel REGEX] [--no-join] [--pose ACTION[@FRAME]] "
                         "[--fit L,W,H | --length L | --height H] [--paint material:REGEX|texture:auto|texture:#RRGGBB] "
                         "[--report FILE]")
    if opts["forward"] not in ("+x", "-x", "+y", "-y"):
        raise SystemExit("blender_import: --forward must be +x, -x, +y or -y")
    if not re.search(r"\.(fbx|glb|gltf|obj)$", pos[0], re.I):
        raise SystemExit("blender_import: the input must be .fbx, .glb, .gltf or .obj")
    if opts["fit"] is not None:
        try:
            fit = [float(v) for v in opts["fit"].split(",")]
        except ValueError:
            fit = []
        if len(fit) != 3 or min(fit) <= 0:
            raise SystemExit("blender_import: --fit needs three positive sizes in metres: length,width,height")
        opts["fit"] = fit
    for k in ("length", "height"):
        if opts[k] is not None:
            opts[k] = float(opts[k])
            if opts[k] <= 0:
                raise SystemExit(f"blender_import: --{k} must be positive")
    if sum(opts[k] is not None for k in ("fit", "length", "height")) > 1:
        raise SystemExit("blender_import: use only one of --fit, --length and --height")
    if opts["paint"] is not None and not re.match(r"^(material:.+|texture:(auto|#[0-9a-fA-F]{6}))$", opts["paint"]):
        raise SystemExit("blender_import: --paint must be material:REGEX, texture:auto or texture:#RRGGBB")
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


def remove_unused_slots(obj):
    me = obj.data
    if not len(me.materials):
        return
    idx = np.zeros(len(me.polygons), dtype=np.int32)
    me.polygons.foreach_get("material_index", idx)
    used = sorted(set(int(i) for i in idx) & set(range(len(me.materials))))
    if len(used) == len(me.materials):
        return
    keep = [me.materials[i] for i in used]
    remap = np.zeros(max(len(me.materials), 1), dtype=np.int32)
    for new, old in enumerate(used):
        remap[old] = new
    me.materials.clear()
    for m in keep:
        me.materials.append(m)
    me.polygons.foreach_set("material_index", remap[np.clip(idx, 0, len(remap) - 1)])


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


def import_model(src):
    ext = src.rsplit(".", 1)[-1].lower()
    if ext == "fbx":
        bpy.ops.import_scene.fbx(filepath=src, use_anim=False, use_custom_props=True)
    elif ext in ("glb", "gltf"):
        bpy.ops.import_scene.gltf(filepath=src)
    elif ext == "obj":
        bpy.ops.wm.obj_import(filepath=src)
    else:
        raise SystemExit(f"blender_import: cannot read .{ext} files")


def bake_pose(spec, report):
    """Applies the armature at one frame of an animation, so the mesh keeps that pose."""
    name, _, frame = spec.partition("@")
    act = bpy.data.actions.get(name)
    if act is None:
        raise SystemExit(f"blender_import: no animation named {name}; found: {', '.join(a.name for a in bpy.data.actions)}")
    frame = int(frame) if frame else int(act.frame_range[0])
    for arm in [o for o in bpy.data.objects if o.type == "ARMATURE"]:
        ad = arm.animation_data or arm.animation_data_create()
        for track in list(ad.nla_tracks):
            ad.nla_tracks.remove(track)
        ad.action = act
        if hasattr(ad, "action_slot") and getattr(act, "slots", None):
            ad.action_slot = act.slots[0]
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()
    baked = 0
    for o in meshes():
        for m in list(o.modifiers):
            if m.type == "ARMATURE" and m.object is not None:
                select_only([o])
                bpy.ops.object.modifier_apply(modifier=m.name)
                baked += 1
    report["pose"] = {"animation": name, "frame": frame, "meshes": baked}


def srgb_to_linear(c):
    c = np.asarray(c, dtype=float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def rgb_to_hsv(c):
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    mx = np.max(c[..., :3], axis=-1)
    mn = np.min(c[..., :3], axis=-1)
    d = mx - mn
    h = np.zeros_like(mx)
    nz = d > 1e-6
    rm = nz & (mx == r)
    gm = nz & (mx == g) & ~rm
    bm = nz & ~rm & ~gm
    h[rm] = ((g - b)[rm] / d[rm]) % 6
    h[gm] = (b - r)[gm] / d[gm] + 2
    h[bm] = (r - g)[bm] / d[bm] + 4
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    return h * 60, s, mx


def material_image(mat):
    if not mat or not mat.node_tree:
        return None
    for n in mat.node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image is not None and n.image.size[0] > 0:
            return n.image
    return None


def new_paint_material(colour):
    m = bpy.data.materials.new("paint")
    if m.node_tree is None:
        m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*colour, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.4
    attr = m.node_tree.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "paint_shade"
    mix = m.node_tree.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    mix.inputs[6].default_value = (*colour, 1.0)
    m.node_tree.links.new(attr.outputs["Color"], mix.inputs[7])
    m.node_tree.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    return m


def paint_by_material(pattern, report):
    rx = re.compile(pattern, re.I)
    found = []
    for m in bpy.data.materials:
        if rx.search(m.name):
            found.append(m.name)
            m.name = "paint" if not found[:-1] else f"paint.{len(found)}"
    if not found:
        raise SystemExit(f"blender_import: no material matches --paint material:{pattern}")
    report["paint"] = {"mode": "material", "materials": found}


def paint_by_texture(spec, report):
    """Moves the faces of an atlas-textured body painted in one colour to a new
    "paint" material, keeping their light-to-dark shading as vertex colours."""
    samples = []
    for o in meshes():
        uv = o.data.uv_layers.active
        if uv is None:
            continue
        for p in o.data.polygons:
            img = material_image(o.material_slots[p.material_index].material if p.material_index < len(o.material_slots) else None)
            if img is None:
                continue
            samples.append((o, p, img))
    if not samples:
        raise SystemExit("blender_import: --paint texture needs a textured model")
    cache = {}

    def pixels(img):
        if img.name not in cache:
            w, h = img.size
            cache[img.name] = np.array(img.pixels[:], dtype=float).reshape(h, w, 4)
        return cache[img.name]

    def sample(img, u, v):
        px = pixels(img)
        h, w = px.shape[:2]
        return px[min(h - 1, max(0, int((v % 1.0) * h))), min(w - 1, max(0, int((u % 1.0) * w))), :3]

    faces = []
    for o, p, img in samples:
        uv = o.data.uv_layers.active.data
        cols = np.array([sample(img, *uv[li].uv) for li in p.loop_indices])
        faces.append((o, p, cols, cols.mean(axis=0), p.area))
    mean = np.array([f[3] for f in faces])
    area = np.array([f[4] for f in faces])
    hue, sat, val = rgb_to_hsv(mean)
    if spec == "auto":
        ok = (sat > 0.25) & (val > 0.15)
        if not ok.any():
            raise SystemExit("blender_import: --paint texture:auto found no saturated colour")
        bins = np.round(hue[ok] / 20).astype(int) % 18
        best = np.bincount(bins, weights=area[ok], minlength=18).argmax()
        target_h = best * 20.0
    else:
        rgb = np.array([int(spec[i:i + 2], 16) / 255 for i in (1, 3, 5)])
        target_h = float(rgb_to_hsv(rgb[None, :])[0][0])
    dh = np.abs((hue - target_h + 180) % 360 - 180)
    match = (dh <= 15) & (sat > 0.2) & (val > 0.1)
    if not match.any():
        raise SystemExit("blender_import: no faces match the paint colour")
    lin = [srgb_to_linear(f[2]) for f, m in zip(faces, match) if m]
    lum = [c @ np.array([0.2126, 0.7152, 0.0722]) for c in lin]
    top = max(float(l.max()) for l in lum) or 1.0
    colour = srgb_to_linear((mean[match] * area[match, None]).sum(axis=0) / area[match].sum())
    ref = float(colour @ np.array([0.2126, 0.7152, 0.0722])) or 1.0
    paint = new_paint_material(tuple(float(c) for c in np.clip(colour * top / ref, 0, 1)))
    k = 0
    shade = {}
    for (o, p, cols, _m, _a), m in zip(faces, match):
        if m:
            shade[(o.name, p.index)] = lum[k] / top
            k += 1
    painted = 0
    for o in meshes():
        if not any(key[0] == o.name for key in shade):
            attr = o.data.color_attributes.get("paint_shade") or o.data.color_attributes.new("paint_shade", "FLOAT_COLOR", "CORNER")
            attr.data.foreach_set("color", np.ones(len(o.data.loops) * 4))
            o.data.color_attributes.active_color = attr
            continue
        if "paint" not in [s.material.name for s in o.material_slots if s.material]:
            o.data.materials.append(paint)
        slot = [s.material.name if s.material else "" for s in o.material_slots].index(paint.name)
        attr = o.data.color_attributes.get("paint_shade") or o.data.color_attributes.new("paint_shade", "FLOAT_COLOR", "CORNER")
        data = np.ones(len(o.data.loops) * 4)
        for p in o.data.polygons:
            s = shade.get((o.name, p.index))
            if s is None:
                continue
            p.material_index = slot
            painted += 1
            for j, li in enumerate(p.loop_indices):
                g = float(np.clip(s[j], 0.05, 1.0))
                data[li * 4:li * 4 + 3] = g
        attr.data.foreach_set("color", data)
        o.data.color_attributes.active_color = attr
    report["paint"] = {"mode": "texture", "hue": round(float(target_h), 1), "faces": painted,
                       "colour": [round(float(c), 4) for c in paint.node_tree.nodes["Mix"].inputs[6].default_value[:3]]}
    return True


def fit_size(wheels, opts, report):
    """Scales to the asked size. Bodies scale per axis; wheels keep their round shape."""
    lo, hi = world_bounds(meshes())
    size = hi - lo  # x width, y length, z height (Blender frame, front +y)
    if opts["fit"]:
        L, W, H = opts["fit"]
        sx, sy, sz = W / size.x, L / size.y, H / size.z
    else:
        k = opts["length"] / size.y if opts["length"] else opts["height"] / size.z
        sx = sy = sz = k
    body_xf = Matrix.Diagonal((sx, sy, sz, 1.0))
    for o in meshes():
        if o in wheels:
            lo_w, hi_w = world_bounds([o])
            c = (lo_w + hi_w) / 2
            o.data.transform(Matrix.Translation(-c))
            o.data.transform(Matrix.Diagonal((sx, sz, sz, 1.0)))
            o.matrix_world = Matrix.Translation((c.x * sx, c.y * sy, c.z * sz))
        else:
            o.matrix_world = body_xf @ o.matrix_world
    apply_transforms(meshes())
    lo, hi = world_bounds(meshes())
    shift = Matrix.Translation((0, 0, -lo.z))
    for o in meshes():
        o.matrix_world = shift @ o.matrix_world
    apply_transforms(meshes())
    report["fit"] = {"scale": [round(sx, 4), round(sy, 4), round(sz, 4)]}


def main():
    src, dst, opts = parse_args(sys.argv)
    deny_re = re.compile(opts["deny"], re.I) if opts["deny"] else None
    wheel_re = re.compile(opts["wheel"], re.I)
    report = {"input": src, "removed": [], "warnings": []}

    clear_scene()
    import_model(src)
    log(f"imported {len(bpy.data.objects)} objects from {src}")
    # Helper objects an importer keeps out of the scene or out of the export (bone shapes).
    for o in list(bpy.data.objects):
        hidden = o.name not in bpy.context.view_layer.objects or not o.visible_get()
        if hidden or any(c.name.startswith("glTF_not_exported") for c in o.users_collection):
            report["removed"].append({"name": o.name, "kind": "not in the scene"})
            bpy.data.objects.remove(o, do_unlink=True)
    if opts["pose"]:
        bake_pose(opts["pose"], report)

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
        remove_unused_slots(o)
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)

    if not meshes():
        raise SystemExit("blender_import: nothing left to export")
    vertex_colours = False
    if opts["paint"]:
        mode, _, arg = opts["paint"].partition(":")
        if mode == "material":
            paint_by_material(arg, report)
        else:
            vertex_colours = paint_by_texture(arg, report)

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
    if opts["fit"] or opts["length"] or opts["height"]:
        fit_size(wheels, opts, report)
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
        export_image_format="AUTO", use_selection=False,
        export_vertex_color="ACTIVE" if vertex_colours else "MATERIAL")
    log(f"wrote {dst}")
    if opts["report"]:
        with open(opts["report"], "w", encoding="utf-8") as f:
            json.dump(report, f, indent=1)


if __name__ == "__main__":
    main()
