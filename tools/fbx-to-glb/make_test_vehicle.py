# SPDX-License-Identifier: AGPL-3.0-or-later
# Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
#
# Writes a synthetic test vehicle FBX laid out like an Unreal export:
# centimetres, z up, front facing +x. It has a box body with a cab, four
# wheels, a badge object, a decal material, a collision mesh (UCX_body), an
# LOD copy, a camera and a light, so every cleaning step has something to do.
#
#   blender -b -P tools/fbx-to-glb/make_test_vehicle.py -- out.fbx [--skinned]
#   python  tools/fbx-to-glb/make_test_vehicle.py -- out.fbx [--skinned]   (bpy module)
#
# --skinned binds everything to one mesh on a skeleton with wheel bones
# (Wheel_Front_Left, ...), the way vehicle skeletal meshes are built.

import sys

import bpy
import bmesh
import numpy as np


def args():
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    out = [x for x in a if not x.startswith("--")]
    if len(out) != 1:
        raise SystemExit("usage: make_test_vehicle.py -- out.fbx [--skinned]")
    return out[0], "--skinned" in a


def material(name, colour, image=None):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*colour, 1)
    if image is not None:
        tex = m.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        m.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def checker(name, size):
    img = bpy.data.images.new(name, size, size, alpha=False)
    y, x = np.mgrid[0:size, 0:size]
    c = (((x // 64) + (y // 64)) % 2).astype(np.float32)
    px = np.empty((size, size, 4), np.float32)
    px[..., 0] = 0.2 + 0.6 * c
    px[..., 1] = 0.3 + 0.3 * (x / size)
    px[..., 2] = 0.5 + 0.3 * (y / size)
    px[..., 3] = 1
    img.pixels.foreach_set(px.ravel())
    img.file_format = "PNG"
    img.pack()
    return img


def planar_uvs(bm, scale=1000.0):
    # Box projection by face normal, so each side keeps shared vertices.
    # Coordinates stay within +-500 cm, so the UVs stay within 0..1.
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        n = [abs(c) for c in f.normal]
        axis = n.index(max(n))
        a, b = [(1, 2), (0, 2), (0, 1)][axis]
        for loop in f.loops:
            loop[uv].uv = (0.5 + loop.vert.co[a] / scale, 0.5 + loop.vert.co[b] / scale)


def box(name, size, at, mat, cuts=0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    if cuts:
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    for v in bm.verts:
        v.co.x = v.co.x * size[0] + at[0]
        v.co.y = v.co.y * size[1] + at[1]
        v.co.z = v.co.z * size[2] + at[2]
    bm.normal_update()
    planar_uvs(bm)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def wheel(name, r, width, at, mats, segments=96):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=r, radius2=r, depth=width)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 1e-6], cuts=6)
    for v in bm.verts:
        x, y, z = v.co
        v.co = (x + at[0], z + at[1], y + at[2])  # axle along y
    bm.normal_update()
    planar_uvs(bm)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def main():
    out, skinned = args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 0.01  # numbers below are centimetres

    paint = material("Body_Paint", (0.8, 0.8, 0.85), checker("body_paint", 2048))
    glass = material("Glass", (0.1, 0.15, 0.2))
    tyre = material("Tyre", (0.05, 0.05, 0.05))
    rim = material("Rim", (0.6, 0.6, 0.6))
    decal = material("Side_Decal", (1, 0, 0))
    badge_metal = material("Badge_Metal", (1, 0.8, 0))

    # Length 760 cm along x (front +x), width 250 cm along y, height to 330 cm.
    cargo = box("Cargo", (480, 250, 240), (-120, 0, 210), paint, cuts=40)
    cab = box("Cab", (200, 240, 230), (240, 0, 205), paint, cuts=24)
    windscreen = box("Windscreen", (4, 200, 90), (341, 0, 250), glass, cuts=4)
    # A decal on the cargo side, as faces with their own material.
    side = box("SidePanel", (300, 2, 100), (-120, 126, 210), decal, cuts=6)
    badge = box("Badge_Front", (2, 40, 20), (343, 0, 170), badge_metal, cuts=2)
    chassis = box("Chassis", (720, 120, 30), (0, 0, 75), paint, cuts=8)
    wheels = []
    for name, x, y in (("Wheel_FL", 250, 105), ("Wheel_FR", 250, -105), ("Wheel_RL", -250, 105), ("Wheel_RR", -250, -105)):
        wheels.append(wheel(name, 50, 32, (x, y, 50), [tyre, rim]))
    ucx = box("UCX_body", (760, 250, 280), (0, 0, 190), None)
    lod = box("Cargo_LOD1", (480, 250, 240), (-120, 0, 210), paint)
    cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    scene.collection.objects.link(cam)
    lamp = bpy.data.objects.new("Light", bpy.data.lights.new("Light", "POINT"))
    scene.collection.objects.link(lamp)

    if skinned:
        # One mesh on a skeleton; wheels bound to their own bones.
        arm_data = bpy.data.armatures.new("Vehicle_Skeleton")
        arm = bpy.data.objects.new("Vehicle_Skeleton", arm_data)
        scene.collection.objects.link(arm)
        bpy.context.view_layer.objects.active = arm
        bpy.ops.object.mode_set(mode="EDIT")
        root = arm_data.edit_bones.new("VehicleBase")
        root.head, root.tail = (0, 0, 0), (0, 0, 50)
        bones = {}
        for w, bone in zip(wheels, ("Wheel_Front_Left", "Wheel_Front_Right", "Wheel_Rear_Left", "Wheel_Rear_Right")):
            b = arm_data.edit_bones.new(bone)
            c = sum((v.co for v in w.data.vertices), w.data.vertices[0].co * 0) / len(w.data.vertices)
            b.head, b.tail = c, (c.x, c.y, c.z + 30)
            b.parent = root
            bones[w.name] = bone
        bpy.ops.object.mode_set(mode="OBJECT")
        parts = [cargo, cab, windscreen, side, badge, chassis] + wheels
        for p in parts:
            g = p.vertex_groups.new(name=bones.get(p.name, "VehicleBase"))
            g.add(range(len(p.data.vertices)), 1.0, "REPLACE")
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        for p in parts:
            p.select_set(True)
        bpy.context.view_layer.objects.active = cargo
        bpy.ops.object.join()
        body = bpy.context.view_layer.objects.active
        body.name = "SK_TestTruck"
        body.parent = arm
        mod = body.modifiers.new("Armature", "ARMATURE")
        mod.object = arm

    bpy.ops.export_scene.fbx(
        filepath=out, apply_scale_options="FBX_SCALE_NONE", apply_unit_scale=True,
        axis_forward="Y", axis_up="Z", use_mesh_modifiers=False, add_leaf_bones=False,
        path_mode="COPY", embed_textures=True, mesh_smooth_type="FACE",
        object_types={"MESH", "ARMATURE", "CAMERA", "LIGHT", "EMPTY"})
    print(f"[make_test_vehicle] wrote {out}{' (skinned)' if skinned else ''}")


if __name__ == "__main__":
    main()
