"""People for the city: one skeleton, one body, a costume per job.

    blender -b --factory-startup -P blender/people.py -- assets/people.glb [preview.png]

Every part belongs to exactly one bone, like a jointed wooden figure. Costume parts are
named role__part; the page shows the ones for the role it needs. Figures face -Y here,
which is +Z in the GLB.
"""
import math
import sys

import bpy
from mathutils import Euler, Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

COLORS = {
    "skin": "#e0a583", "coat": "#2f5fae", "trousers": "#26324a", "shoe": "#1c2231", "hair": "#3a2a22", "accent": "#ff2e5f",
    "white": "#f6f8fc", "metal": "#b9c3d1", "dark": "#111827", "leather": "#8a5a3c", "paper": "#fffdf4", "glass": "#46c3d7",
}


def linear(hex_color):
    rgb = [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb] + [1]


MATS = {}
for name, color in COLORS.items():
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = linear(color)
    shader.inputs["Roughness"].default_value = 0.35 if name in ("metal", "glass", "shoe") else 0.75
    MATS[name] = m

# ---- skeleton ----
BONES = {
    "hips": ((0, 0, 0.84), (0, 0, 0.98), None), "spine": ((0, 0, 0.98), (0, 0, 1.36), "hips"), "head": ((0, 0, 1.38), (0, 0, 1.72), "spine"),
    "arm_L": ((0.235, 0, 1.31), (0.235, 0, 1.06), "spine"), "fore_L": ((0.235, 0, 1.06), (0.235, 0, 0.8), "arm_L"),
    "arm_R": ((-0.235, 0, 1.31), (-0.235, 0, 1.06), "spine"), "fore_R": ((-0.235, 0, 1.06), (-0.235, 0, 0.8), "arm_R"),
    "leg_L": ((0.1, 0, 0.86), (0.1, 0, 0.47), "hips"), "shin_L": ((0.1, 0, 0.47), (0.1, 0, 0.06), "leg_L"),
    "leg_R": ((-0.1, 0, 0.86), (-0.1, 0, 0.47), "hips"), "shin_R": ((-0.1, 0, 0.47), (-0.1, 0, 0.06), "leg_R"),
}
arm = bpy.data.objects.new("person", bpy.data.armatures.new("person"))
scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
for name, (head, tail, parent) in BONES.items():
    bone = arm.data.edit_bones.new(name)
    bone.head, bone.tail = head, tail
    if parent:
        bone.parent = arm.data.edit_bones[parent]
bpy.ops.object.mode_set(mode="OBJECT")

# ---- parts ----
PARTS = {}


def finish(obj, group, bone, mat, rot=(0, 0, 0), at=(0, 0, 0)):
    obj.data.transform(Matrix.Translation(at) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4())
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat])
    for poly in obj.data.polygons:
        poly.use_smooth = True
    obj.vertex_groups.new(name=bone).add(range(len(obj.data.vertices)), 1.0, "REPLACE")
    PARTS.setdefault(group, []).append(obj)
    return obj


def apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def box(group, bone, mat, at, size, taper=(1, 1), bevel=0.05, rot=(0, 0, 0)):
    """A rounded box; ``taper`` scales its top."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.object
    for v in obj.data.vertices:
        top = v.co.z > 0
        v.co = Vector((v.co.x * size[0] * (taper[0] if top else 1), v.co.y * size[1] * (taper[1] if top else 1), v.co.z * size[2]))
    mod = obj.modifiers.new("b", "BEVEL")
    mod.width, mod.segments, mod.limit_method = min(bevel, min(size) * 0.48), 3, "NONE"
    apply_modifiers(obj)
    return finish(obj, group, bone, mat, rot, at)


def ball(group, bone, mat, at, size, rot=(0, 0, 0), cut=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.5)
    obj = bpy.context.object
    if cut is not None:  # keep only what is above ``cut`` (a fraction of the height), closed underneath
        for v in obj.data.vertices:
            v.co.z = max(v.co.z, cut)
    for v in obj.data.vertices:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    return finish(obj, group, bone, mat, rot, at)


def rod(group, bone, mat, at, r0, r1, length, rot=(0, 0, 0), sides=16):
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=r0, radius2=r1, depth=length)
    obj = bpy.context.object
    mod = obj.modifiers.new("b", "BEVEL")
    mod.width, mod.segments, mod.limit_method = min(r0, r1, length) * 0.4, 2, "ANGLE"
    apply_modifiers(obj)
    return finish(obj, group, bone, mat, rot, at)


def ring(group, bone, mat, at, r, thick, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=thick, major_segments=24, minor_segments=8)
    return finish(bpy.context.object, group, bone, mat, rot, at)


# body
box("base", "hips", "trousers", (0, 0, 0.9), (0.31, 0.21, 0.2), bevel=0.07)
box("base", "spine", "coat", (0, 0, 1.15), (0.36, 0.23, 0.46), taper=(1.1, 0.95), bevel=0.09)
rod("base", "spine", "skin", (0, 0, 1.4), 0.055, 0.055, 0.12)
ball("base", "head", "skin", (0, 0, 1.58), (0.31, 0.31, 0.35))
ball("base", "head", "skin", (0, -0.155, 1.555), (0.05, 0.05, 0.05))
for s in (1, -1):
    ball("base", "head", "dark", (0.058 * s, -0.139, 1.6), (0.034, 0.02, 0.045))
    ball("base", "head", "skin", (0.155 * s, 0, 1.575), (0.04, 0.06, 0.08))
    side = "L" if s > 0 else "R"
    x = 0.235 * s
    ball("base", f"arm_{side}", "coat", (x, 0, 1.3), (0.15, 0.16, 0.16))
    rod("base", f"arm_{side}", "coat", (x, 0, 1.18), 0.055, 0.064, 0.27)
    ball("base", f"fore_{side}", "coat", (x, 0, 1.06), (0.115, 0.115, 0.115))
    rod("base", f"fore_{side}", "coat", (x, 0, 0.955), 0.052, 0.056, 0.2)
    ball("base", f"fore_{side}", "skin", (x, 0, 0.815), (0.095, 0.105, 0.12))
    x = 0.1 * s
    rod("base", f"leg_{side}", "trousers", (x, 0, 0.665), 0.068, 0.084, 0.42)
    ball("base", f"shin_{side}", "trousers", (x, 0, 0.47), (0.135, 0.135, 0.135))
    rod("base", f"shin_{side}", "trousers", (x, 0, 0.28), 0.06, 0.066, 0.4)
    box("base", f"shin_{side}", "shoe", (x, -0.045, 0.055), (0.125, 0.27, 0.11), taper=(0.85, 0.75), bevel=0.045)

# hair
ball("short__hair", "head", "hair", (0, 0.022, 1.615), (0.345, 0.335, 0.345), rot=(-24, 0, 0), cut=0.03)
ball("bun__hair", "head", "hair", (0, 0.022, 1.612), (0.35, 0.34, 0.35), rot=(-26, 0, 0), cut=0.0)
ball("bun__hair", "head", "hair", (0, 0.13, 1.76), (0.16, 0.16, 0.15))
# you: hood and backpack
ring("you__kit", "spine", "coat", (0, 0.05, 1.38), 0.105, 0.048, rot=(14, 0, 0))
box("you__kit", "spine", "accent", (0, 0.185, 1.17), (0.29, 0.16, 0.36), taper=(0.85, 0.8), bevel=0.06)
box("you__kit", "spine", "dark", (0, 0.268, 1.11), (0.2, 0.05, 0.15), bevel=0.02)
for s in (1, -1):
    box("you__kit", "spine", "dark", (0.12 * s, -0.112, 1.2), (0.04, 0.025, 0.3), bevel=0.01)
# courier: cap, satchel and strap
rod("courier__kit", "head", "accent", (0, 0.01, 1.735), 0.165, 0.15, 0.1)
box("courier__kit", "head", "accent", (0, -0.17, 1.695), (0.22, 0.15, 0.025), bevel=0.012, rot=(10, 0, 0))
box("courier__kit", "hips", "leather", (0.24, 0.02, 0.88), (0.1, 0.27, 0.22), bevel=0.03)
box("courier__kit", "spine", "leather", (0.02, -0.122, 1.14), (0.045, 0.02, 0.56), bevel=0.008, rot=(0, 38, 0))
box("courier__kit", "spine", "leather", (0.02, 0.122, 1.14), (0.045, 0.02, 0.56), bevel=0.008, rot=(0, 38, 0))
# gate: helmet, breastplate, key
ball("gate__kit", "head", "metal", (0, 0.015, 1.665), (0.37, 0.37, 0.4), cut=0.0)
ring("gate__kit", "head", "metal", (0, 0.015, 1.667), 0.185, 0.02)
box("gate__kit", "head", "accent", (0, 0.03, 1.9), (0.04, 0.26, 0.11), bevel=0.018)
box("gate__kit", "spine", "metal", (0, -0.025, 1.2), (0.38, 0.24, 0.3), taper=(1.08, 0.95), bevel=0.08)
ring("gate__kit", "hips", "metal", (-0.19, -0.05, 0.84), 0.05, 0.011, rot=(0, 90, 0))
# desk: apron, visor, badge
box("desk__kit", "spine", "white", (0, -0.112, 1.13), (0.26, 0.03, 0.34), bevel=0.012)
box("desk__kit", "hips", "white", (0, -0.112, 0.86), (0.29, 0.025, 0.24), bevel=0.01)
ring("desk__kit", "head", "accent", (0, 0, 1.655), 0.162, 0.015)
box("desk__kit", "head", "accent", (0, -0.185, 1.655), (0.22, 0.13, 0.016), bevel=0.008, rot=(12, 0, 0))
# sorting: peaked cap, sleeve garters
rod("sorting__kit", "head", "trousers", (0, 0.0, 1.745), 0.15, 0.2, 0.1, rot=(-6, 0, 0))
box("sorting__kit", "head", "dark", (0, -0.17, 1.7), (0.2, 0.1, 0.02), bevel=0.01, rot=(14, 0, 0))
for s in (1, -1):
    ring("sorting__kit", f"arm_{'L' if s > 0 else 'R'}", "accent", (0.235 * s, 0, 1.15), 0.064, 0.012)
# clock: top hat, pocket watch
rod("clock__kit", "head", "dark", (0, 0.01, 1.84), 0.14, 0.15, 0.25)
rod("clock__kit", "head", "dark", (0, 0.01, 1.72), 0.23, 0.23, 0.025)
rod("clock__kit", "head", "accent", (0, 0.01, 1.755), 0.146, 0.146, 0.045)
rod("clock__kit", "spine", "metal", (0.09, -0.12, 1.06), 0.04, 0.04, 0.02, rot=(90, 0, 0))
# records and archive: spectacles, a long robe
for s in (1, -1):
    ring("glasses__kit", "head", "dark", (0.06 * s, -0.163, 1.6), 0.042, 0.007, rot=(90, 0, 0))
box("glasses__kit", "head", "dark", (0, -0.168, 1.605), (0.04, 0.01, 0.01), bevel=0.003)
rod("robe__kit", "hips", "coat", (0, 0, 0.62), 0.26, 0.18, 0.62)
box("robe__kit", "spine", "accent", (0, -0.12, 1.16), (0.07, 0.02, 0.44), bevel=0.008)
# foreman: hard hat, waistcoat
ball("foreman__kit", "head", "accent", (0, 0.005, 1.64), (0.38, 0.4, 0.4), cut=0.02)
rod("foreman__kit", "head", "accent", (0, -0.01, 1.652), 0.215, 0.215, 0.018)
box("foreman__kit", "spine", "accent", (0, 0, 1.17), (0.385, 0.25, 0.34), taper=(1.08, 0.95), bevel=0.08)
# harbour: beanie, beard
ball("harbour__kit", "head", "trousers", (0, 0.02, 1.64), (0.36, 0.36, 0.36), cut=0.02, rot=(-10, 0, 0))
ring("harbour__kit", "head", "trousers", (0, 0.02, 1.65), 0.168, 0.028, rot=(-10, 0, 0))
ball("harbour__kit", "head", "white", (0, -0.075, 1.475), (0.26, 0.2, 0.2))
# the manuscript, held between the hands
box("paper__kit", "spine", "paper", (0, -0.42, 1.1), (0.27, 0.36, 0.05), bevel=0.008, rot=(-14, 0, 0))
box("paper__kit", "spine", "accent", (0, -0.42, 1.1), (0.045, 0.37, 0.058), bevel=0.006, rot=(-14, 0, 0))

for group, objects in PARTS.items():
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    body = objects[0]
    body.name = body.data.name = group
    body.parent = arm
    body.modifiers.new("rig", "ARMATURE").object = arm

# ---- movement: each clip is a function of its phase, sampled into keys ----
S, C = math.sin, math.cos
TAU = math.tau


def walk(p, stride=0.52, bend=0.95, swing=0.5, lift=0.028, lean=0.04):
    pose = {"spine": (lean, 0, 0.07 * S(p)), "hips": (0, 0, -0.06 * S(p)), "head": (-lean * 0.6, 0, -0.04 * S(p))}
    for side, q in (("L", p), ("R", p + math.pi)):
        pose[f"leg_{side}"] = (-stride * S(q), 0, 0)
        pose[f"shin_{side}"] = (0.08 + bend * max(0, C(q)) ** 1.4 * 0.8, 0, 0)
        pose[f"arm_{side}"] = (swing * S(q), 0, 0)
        pose[f"fore_{side}"] = (-0.28 - 0.25 * max(0, -S(q)), 0, 0)
    pose["_up"] = lift * (C(2 * p) - 1) / 2 - 0.012
    return pose


def hold(pose, amount=1.0):
    for s, side in ((1, "L"), (-1, "R")):
        pose[f"arm_{side}"] = (-0.42 * amount, 0, 0)
        pose[f"fore_{side}"] = (-1.12 * amount, 0, -0.34 * s)
    return pose


def idle(p):
    b = S(p)
    return {"spine": (0.012 * b, 0, 0), "head": (-0.015 * b, 0, 0.1 * S(p * 1 + 0.8)), "arm_L": (0.03 * b, 0.06, 0), "arm_R": (0.03 * b, -0.06, 0),
            "fore_L": (-0.16, 0, 0), "fore_R": (-0.16, 0, 0), "_up": 0.004 * b - 0.004}


def talk(p):
    pose = idle(p)
    pose["arm_R"] = (-0.5 - 0.18 * S(2 * p), -0.12, 0)
    pose["fore_R"] = (-1.25 - 0.35 * S(3 * p), 0, 0.25 * S(2 * p))
    pose["arm_L"] = (-0.15 - 0.12 * max(0, S(p)), 0.08, 0)
    pose["fore_L"] = (-0.7 - 0.5 * max(0, S(p)), 0, 0)
    pose["head"] = (0.07 * S(2 * p), 0, 0.12 * S(p))
    return pose


def work(p):
    pose = idle(p)
    pose["spine"], pose["head"] = (0.2, 0, 0.05 * S(p)), (0.22, 0, 0)
    for s, side in ((1, "L"), (-1, "R")):
        pose[f"arm_{side}"] = (-0.62 - 0.12 * S(2 * p + s), 0, 0)
        pose[f"fore_{side}"] = (-0.85 - 0.22 * C(2 * p + s), 0, -0.2 * s)
    return pose


def wave(p):
    pose = idle(p)
    pose["arm_R"] = (-0.25, 2.5, 0)
    pose["fore_R"] = (0, 0.35 + 0.35 * S(3 * p), 0)
    return pose


CLIPS = {
    "Idle": (96, idle), "Walk": (30, walk), "Run": (20, lambda p: walk(p, 0.92, 1.75, 0.95, 0.09, 0.16)),
    "Carry": (30, lambda p: hold(walk(p))), "CarryRun": (20, lambda p: hold(walk(p, 0.85, 1.6, 0, 0.07, 0.1))), "Hold": (96, lambda p: hold(idle(p))), "Talk": (120, talk), "Work": (60, work), "Wave": (48, wave),
}
rest = {b.name: b.matrix_local.to_3x3() for b in arm.data.bones}
for bone in arm.pose.bones:
    bone.rotation_mode = "QUATERNION"
arm.animation_data_create()
for name, (frames, pose_at) in CLIPS.items():
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    arm.animation_data.action = action
    last = {}
    for frame in range(0, frames + 1, 2):
        pose = pose_at(TAU * frame / frames)
        for bone in arm.pose.bones:
            turn = Euler(pose.get(bone.name, (0, 0, 0))).to_matrix()  # about the figure's own left-right, front-back and up axes
            q = (rest[bone.name].inverted() @ turn @ rest[bone.name]).to_quaternion()
            if bone.name in last:
                q.make_compatible(last[bone.name])
            last[bone.name] = q.copy()
            bone.rotation_quaternion = q
            bone.keyframe_insert("rotation_quaternion", frame=frame)
        hips = arm.pose.bones["hips"]
        hips.location = rest["hips"].inverted() @ Vector((0, 0, pose.get("_up", 0)))
        hips.keyframe_insert("location", frame=frame)

if len(args) > 1:  # contact sheet of poses, for checking by eye
    shots = [("Walk", 7), ("Run", 5), ("Carry", 22), ("Talk", 20), ("Wave", 10), ("Work", 10)]
    outfits = [("you__kit", "short__hair"), ("courier__kit", "short__hair"), ("gate__kit",), ("desk__kit", "bun__hair"), ("harbour__kit",), ("foreman__kit",)]
    copies = []
    for i, ((clip, frame), kit) in enumerate(zip(shots, outfits)):
        arm.animation_data.action = bpy.data.actions[clip]
        scene.frame_set(frame)
        deps = bpy.context.evaluated_depsgraph_get()
        for group in ("base", *kit, *(("paper__kit",) if clip == "Carry" else ())):
            mesh = bpy.data.meshes.new_from_object(bpy.data.objects[group].evaluated_get(deps))
            still = bpy.data.objects.new(f"still{i}{group}", mesh)
            still.location, still.rotation_euler = (i * 0.95, 0, 0), (0, 0, 0.6)
            scene.collection.objects.link(still)
            copies.append(still)
    for group in PARTS:
        bpy.data.objects[group].hide_render = True
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens, cam.location, cam.rotation_euler = 45, (2.4, -7.2, 1.9), (math.radians(82), 0, 0)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle, sun.rotation_euler = 3.2, 0.2, (0.8, 0.3, 0.4)
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.84, 1, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.7
    scene.world, scene.camera = world, cam
    scene.collection.objects.link(cam)
    scene.collection.objects.link(sun)
    scene.render.resolution_x, scene.render.resolution_y = 1300, 560
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.view_settings.view_transform = "Standard"
    scene.render.filepath = args[1]
    bpy.ops.render.render(write_still=True)
    for still in copies:
        bpy.data.objects.remove(still)
    for obj in (cam, sun):
        bpy.data.objects.remove(obj)
    for group in PARTS:
        bpy.data.objects[group].hide_render = False

bpy.ops.export_scene.gltf(filepath=args[0], export_format="GLB", export_animation_mode="ACTIONS", export_force_sampling=True,
                          export_yup=True, export_apply=False, export_cameras=False, export_lights=False)
print("people:", len(PARTS), "parts groups,", sum(len(bpy.data.objects[g].data.polygons) for g in PARTS), "faces")
