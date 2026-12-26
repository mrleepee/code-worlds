"""People for the city: one skeleton, one body that can take many shapes, a costume per job.

    blender -b --factory-startup -P blender/people.py -- human.npz assets/people.glb [preview.png]

human.npz comes from human.py. people.js mixes the body's shapes into a person and grows the hair.
Each costume part belongs to one bone and is named role__part; the page shows the ones for the role it needs.
Figures face -Y here, which is +Z in the GLB.
"""
import math
import sys

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

COLORS = {
    "skin": "#e0a583", "coat": "#2f5fae", "trousers": "#26324a", "shoe": "#1c2231", "hair": "#3a2a22", "accent": "#ff2e5f",
    "white": "#f6f8fc", "metal": "#b9c3d1", "dark": "#111827", "leather": "#8a5a3c", "paper": "#fffdf4", "glass": "#46c3d7",
    "eye": "#ffffff", "teeth": "#efe6d8", "tongue": "#b5524f", "lash": "#1a1512",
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

# ---- skeleton, where human.py put it ----
human = np.load(args[0])
at = {n: (p[0], -p[2], p[1]) for n, p in zip(human["joints"], human["skeleton"])}       # figures there face +Z with Y up
hip = (0, at["l-upper-leg"][1], at["l-upper-leg"][2])
crown = human["head|v"][:, 1].max()
BONES = {"hips": (hip, at["waist"], None), "spine": (at["waist"], at["neck"], "hips"), "head": (at["neck"], (0, at["neck"][1], crown), "spine")}
for s, side in (("l", "L"), ("r", "R")):
    foot = at[f"{s}-ankle"]
    BONES |= {f"arm_{side}": (at[f"{s}-shoulder"], at[f"{s}-elbow"], "spine"), f"fore_{side}": (at[f"{s}-elbow"], at[f"{s}-hand"], f"arm_{side}"),
              f"leg_{side}": (at[f"{s}-upper-leg"], at[f"{s}-knee"], "hips"), f"shin_{side}": (at[f"{s}-knee"], foot, f"leg_{side}")}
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


def finish(obj, group, bone, mat, rot=(0, 0, 0), at=(0, 0, 0), fit=True):
    obj.data.transform(Matrix.Translation(at) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4())
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat])
    for poly in obj.data.polygons:
        poly.use_smooth = True
    if fit:
        fitted(obj, bone)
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


# ---- the body ----
def shaped(name, group, mats):
    """A mesh from human.py, with its weights and its other shapes."""
    get = lambda k: human[f"{name}|{k}"]
    turn = lambda v: v[:, [0, 2, 1]] * [1, -1, 1]
    data = bpy.data.meshes.new(name)
    data.from_pydata(turn(get("v")).tolist(), [], get("t").tolist())
    for m in mats:
        data.materials.append(MATS[m])
    if f"{name}|m" in human:
        data.polygons.foreach_set("material_index", get("m").astype("i"))
    data.polygons.foreach_set("use_smooth", [True] * len(data.polygons))
    if f"{name}|c" in human:
        data.color_attributes.new("mask", "FLOAT_COLOR", "POINT").data.foreach_set("color", get("c").astype("f").ravel())
    obj = bpy.data.objects.new(group, data)
    scene.collection.objects.link(obj)
    for b, bone in enumerate(["hips", "spine", "head", "arm_L", "fore_L", "arm_R", "fore_R", "leg_L", "shin_L", "leg_R", "shin_R"]):
        g = obj.vertex_groups.new(name=bone)
        for i, w in enumerate(get("w")[:, b]):
            if w > 0.004:
                g.add([i], float(w), "REPLACE")
    obj.shape_key_add(name="Basis")
    for key in human["keys"]:
        if f"{name}|key:{key}" in human:
            block = obj.shape_key_add(name=str(key), from_mix=False)
            block.data.foreach_set("co", turn(get("v") + get(f"key:{key}")).astype("f").ravel())
            block.value = 0
    obj.parent = arm
    obj.modifiers.new("rig", "ARMATURE").object = arm
    BODY.append(obj)


BODY = []
shaped("face", "face", ["skin", "eye", "teeth", "tongue", "lash"])
shaped("head", "head", ["skin"])
shaped("hands", "hands", ["skin"])
shaped("coat", "coat", ["coat"])
shaped("trousers", "trousers", ["trousers"])
shaped("shoes", "shoes", ["shoe"])
shaped("vest", "foreman__kit_vest", ["accent"])
shaped("vest", "gate__kit_plate", ["metal"])
shaped("bib", "desk__kit_bib", ["white"])
shaped("apron", "desk__kit_apron", ["white"])
shaped("robe", "robe__kit_skirt", ["coat"])

# ---- costumes, drawn for the old round-headed figure and fitted to this one ----
skull = human["head|v"][human["head|v"][:, 1] > at["neck"][2] + 0.14]
chest = human["coat|v"][(human["coat|v"][:, 1] > 1.05) & (abs(human["coat|v"][:, 0]) < 0.14)]
SPACE = {  # bone: old middle, old half size, new middle, new half size
    "head": ((0, 0, 1.6), (0.155, 0.155, 0.155), (0, -(skull[:, 2].max() + skull[:, 2].min()) / 2 + 0.008, crown - 0.112), (0.083, (skull[:, 2].max() - skull[:, 2].min()) / 2, 0.112)),
    "spine": ((0, 0, 1.15), (0.18, 0.115, 0.23), (0, -(chest[:, 2].max() + chest[:, 2].min()) / 2, 1.24), (0.18, (chest[:, 2].max() - chest[:, 2].min()) / 2, 0.23)),
}


def fitted(obj, bone):
    if bone in SPACE:
        a, r, b, q = SPACE[bone]
        for v in obj.data.vertices:
            v.co = Vector(b[k] + (v.co[k] - a[k]) * q[k] / r[k] for k in range(3))


def strap(group, mat, middle, up, wide, a0=0, a1=360, steps=48):
    """A band lying on the coat, found by looking out from inside the chest. up is its highest direction."""
    coat = bpy.data.objects["coat"].data
    tree = BVHTree.FromPolygons([v.co for v in coat.vertices], [p.vertices for p in coat.polygons])
    core, front, up = Vector((middle[0], SPACE["spine"][2][1], middle[1])), Vector((0, -1, 0)), Vector(up).normalized()
    side, verts = front.cross(up), []
    for i in range(steps + 1):
        a = math.radians(a0 + (a1 - a0) * i / steps)
        ray = front * math.cos(a) + up * math.sin(a)
        for k, lift in ((-0.5, 0.002), (-0.42, 0.012), (0.42, 0.012), (0.5, 0.002)):
            start = core + side * wide * k
            hits, p = None, start + ray * 0.6
            hit = tree.ray_cast(p, -ray, 0.6)[0]
            verts.append((hit or start + ray * 0.12) + ray * lift)
    faces = [(4 * i + k, 4 * i + k + 1, 4 * i + k + 5, 4 * i + k + 4) for i in range(steps) for k in range(3)]
    data = bpy.data.meshes.new(group)
    data.from_pydata(verts, [], faces)
    data.update()
    outward = sum((p.normal.dot(p.center - core) for p in data.polygons))
    if outward < 0:
        data.flip_normals()
    obj = bpy.data.objects.new(group, data)
    scene.collection.objects.link(obj)
    return finish(obj, group, "spine", mat, fit=False)


# you: hood and backpack
ring("you__kit", "spine", "coat", (0, 0.05, 1.38), 0.105, 0.048, rot=(14, 0, 0))
box("you__kit", "spine", "accent", (0, 0.185, 1.17), (0.29, 0.16, 0.36), taper=(0.85, 0.8), bevel=0.06)
box("you__kit", "spine", "dark", (0, 0.268, 1.11), (0.2, 0.05, 0.15), bevel=0.02)
for s in (1, -1):
    strap("you__kit", "dark", (0.1 * s, 1.24), (0, 0, 1), 0.042, -40, 215)
# courier: cap, satchel and strap
rod("courier__kit", "head", "accent", (0, 0.01, 1.735), 0.165, 0.15, 0.1)
box("courier__kit", "head", "accent", (0, -0.17, 1.695), (0.22, 0.15, 0.025), bevel=0.012, rot=(10, 0, 0))
box("courier__kit", "hips", "leather", (0.24, 0.02, 0.88), (0.1, 0.27, 0.22), bevel=0.03)
strap("courier__kit", "leather", (0, 1.2), (0.55, 0, 0.83), 0.05)
# gate: helmet, key
ball("gate__kit", "head", "metal", (0, 0.015, 1.665), (0.37, 0.37, 0.4), cut=0.0)
ring("gate__kit", "head", "metal", (0, 0.015, 1.667), 0.185, 0.02)
box("gate__kit", "head", "accent", (0, 0.03, 1.9), (0.04, 0.26, 0.11), bevel=0.018)
ring("gate__kit", "hips", "metal", (-0.19, -0.05, 0.84), 0.05, 0.011, rot=(0, 90, 0))
# desk: apron, visor, badge
ring("desk__kit", "head", "accent", (0, 0.004, 1.7), 0.152, 0.01)
box("desk__kit", "head", "accent", (0, -0.185, 1.695), (0.21, 0.12, 0.01), bevel=0.005, rot=(12, 0, 0))
# sorting: peaked cap, sleeve garters
rod("sorting__kit", "head", "trousers", (0, -0.004, 1.722), 0.163, 0.195, 0.1, rot=(-6, 0, 0))
box("sorting__kit", "head", "dark", (0, -0.185, 1.682), (0.2, 0.1, 0.012), bevel=0.006, rot=(14, 0, 0))
for s in (1, -1):
    ring("sorting__kit", f"arm_{'L' if s > 0 else 'R'}", "accent", (0.235 * s, 0, 1.15), 0.064, 0.012)
# clock: top hat, pocket watch
rod("clock__kit", "head", "dark", (0, -0.004, 1.785), 0.16, 0.166, 0.25)
rod("clock__kit", "head", "dark", (0, -0.004, 1.665), 0.24, 0.24, 0.018)
rod("clock__kit", "head", "accent", (0, -0.004, 1.7), 0.17, 0.17, 0.045)
rod("clock__kit", "spine", "metal", (0.09, -0.12, 1.06), 0.04, 0.04, 0.02, rot=(90, 0, 0))
# records and archive: spectacles, a long robe
# foreman: hard hat, waistcoat
ball("foreman__kit", "head", "accent", (0, 0.005, 1.64), (0.38, 0.4, 0.4), cut=0.02)
rod("foreman__kit", "head", "accent", (0, -0.01, 1.652), 0.215, 0.215, 0.018)
# harbour: beanie
ball("harbour__kit", "head", "trousers", (0, 0.02, 1.64), (0.36, 0.36, 0.36), cut=0.02, rot=(-10, 0, 0))
ring("harbour__kit", "head", "trousers", (0, 0.02, 1.65), 0.168, 0.028, rot=(-10, 0, 0))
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


def work(p):
    pose = idle(p)
    pose["spine"], pose["head"] = (0.2, 0, 0.05 * S(p)), (0.22, 0, 0)
    for s, side in ((1, "L"), (-1, "R")):
        pose[f"arm_{side}"] = (-0.62 - 0.03 * S(2 * p + s), 0, 0)
        pose[f"fore_{side}"] = (-0.85 - 0.05 * C(2 * p + s), 0, -0.2 * s)
    return pose


CLIPS = {
    "Idle": (96, idle), "Walk": (30, walk), "Run": (20, lambda p: walk(p, 0.92, 1.75, 0.95, 0.09, 0.16)),
    "Carry": (30, lambda p: hold(walk(p))), "CarryRun": (20, lambda p: hold(walk(p, 0.85, 1.6, 0, 0.07, 0.1))), "Hold": (96, lambda p: hold(idle(p))), "Work": (120, work),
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

if len(args) > 2:  # contact sheet of poses, for checking by eye
    shots = [("Walk", 7), ("Run", 5), ("Carry", 22), ("Hold", 20), ("Idle", 10), ("Work", 10)]
    outfits = [("you__kit",), ("courier__kit",), ("gate__kit",), ("desk__kit",), ("harbour__kit",), ("foreman__kit",)]
    copies = []
    for i, ((clip, frame), kit) in enumerate(zip(shots, outfits)):
        arm.animation_data.action = bpy.data.actions[clip]
        scene.frame_set(frame)
        deps = bpy.context.evaluated_depsgraph_get()
        extra = {"foreman__kit": ["foreman__kit_vest"], "gate__kit": ["gate__kit_plate"], "desk__kit": ["desk__kit_bib", "desk__kit_apron"], "archive": ["robe__kit_skirt"]}.get(kit[0], [])
        for group in ("head", "hands", "coat", "trousers", "shoes", *kit, *extra, *(("paper__kit",) if clip == "Carry" else ())):
            mesh = bpy.data.meshes.new_from_object(bpy.data.objects[group].evaluated_get(deps))
            still = bpy.data.objects.new(f"still{i}{group}", mesh)
            still.location, still.rotation_euler = (i * 0.95, 0, 0), (0, 0, 0.6)
            scene.collection.objects.link(still)
            copies.append(still)
    for obj in arm.children:
        obj.hide_render = True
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
    scene.render.filepath = args[2]
    bpy.ops.render.render(write_still=True)
    for still in copies:
        bpy.data.objects.remove(still)
    for obj in (cam, sun):
        bpy.data.objects.remove(obj)
    for obj in arm.children:
        obj.hide_render = False

bpy.ops.export_scene.gltf(filepath=args[1], export_format="GLB", export_morph=True, export_morph_normal=False, export_try_sparse_sk=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_texcoords=False, export_animation_mode="ACTIONS", export_force_sampling=True,
                          export_yup=True, export_apply=False, export_cameras=False, export_lights=False)
print("people:", len(PARTS), "costumes,", sum(len(o.data.polygons) for o in arm.children), "faces")
