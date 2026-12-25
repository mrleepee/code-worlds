"""Landmarks and props for the city.

    blender -b --factory-startup -P blender/kit.py -- assets/kit.glb assets/colliders.json [preview.png]

Each landmark is one mesh, in metres, standing on z=0 with its front facing -Y (south,
+Z in the GLB). ``solid=True`` also records a box the player cannot walk through.
"""
import json
import math
import random
import sys

import bpy
from mathutils import Euler, Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
random.seed(4)

COLORS = {
    "wall": "#f3f6fc", "trim": "#d3deef", "navy": "#0a377d", "deep": "#16264a", "teal": "#46c3d7", "coral": "#ff2e5f", "wood": "#b07a4a",
    "darkwood": "#7a5133", "stone": "#bcc7d8", "leaf": "#4e9f83", "leaf2": "#6bb796", "gold": "#f2bd4e", "metal": "#8d99ab", "paper": "#fffdf4", "glow": "#ffe3a1",
}


def linear(h):
    rgb = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb] + [1]


MATS = {}
for name, color in COLORS.items():
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = linear(color)
    shader.inputs["Roughness"].default_value = 0.4 if name in ("metal", "teal", "gold") else 0.8
    if name == "glow":
        shader.inputs["Emission Color"].default_value = linear(color)
        shader.inputs["Emission Strength"].default_value = 1.4
    MATS[name] = m

ITEMS, SOLID, NOW = {}, {}, "?"


def begin(name):
    global NOW
    NOW = name
    ITEMS[name], SOLID[name] = [], []


def keep(obj, mat, at, rot, solid, smooth=False):
    obj.data.transform(Matrix.Translation(at) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4())
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat])
    if smooth:
        for poly in obj.data.polygons:
            poly.use_smooth = True
    ITEMS[NOW].append(obj)
    if solid:
        xs, ys = [v.co.x for v in obj.data.vertices], [v.co.y for v in obj.data.vertices]
        SOLID[NOW].append([round(min(xs), 2), round(-max(ys), 2), round(max(xs), 2), round(-min(ys), 2)])
    return obj


def bake(obj):
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def box(mat, x, y, z, w, d, h, bevel=0.04, rot=(0, 0, 0), solid=False, taper=(1, 1)):
    """A box centred on x, y with its base at z."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.object
    for v in obj.data.vertices:
        t = taper if v.co.z > 0 else (1, 1)
        v.co = Vector((v.co.x * w * t[0], v.co.y * d * t[1], v.co.z * h))
    if bevel:
        mod = obj.modifiers.new("b", "BEVEL")
        mod.width, mod.segments = min(bevel, w * 0.45, d * 0.45, h * 0.45), 2
        bake(obj)
    return keep(obj, mat, (x, y, z + h / 2), rot, solid)


def post(mat, x, y, z, r0, r1, h, sides=20, rot=(0, 0, 0), solid=False, smooth=True, bevel=0.03):
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=r0, radius2=r1, depth=h)
    obj = bpy.context.object
    if bevel and r1 > 0:
        mod = obj.modifiers.new("b", "BEVEL")
        mod.width, mod.segments, mod.limit_method = min(bevel, r1 * 0.4, h * 0.4), 2, "ANGLE"
        bake(obj)
    keep(obj, mat, (x, y, z + h / 2), rot, solid, False)
    if smooth and sides > 8:
        for poly in obj.data.polygons:
            poly.use_smooth = abs(poly.normal.z) < 0.9
    return obj


def ball(mat, x, y, z, w, d, h, detail=2):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=0.5)
    obj = bpy.context.object
    for v in obj.data.vertices:
        v.co = Vector((v.co.x * w, v.co.y * d, v.co.z * h))
    return keep(obj, mat, (x, y, z), (0, 0, 0), False, detail > 2)


def ring(mat, x, y, z, r, thick, rot=(0, 0, 0), segments=48, squash=1.0):
    bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=thick, major_segments=segments, minor_segments=8)
    obj = bpy.context.object
    for v in obj.data.vertices:
        v.co.z *= squash
    return keep(obj, mat, (x, y, z), rot, False, True)


def strip(mat, points, r, closed=False):
    """A tube along points."""
    curve = bpy.data.curves.new("c", "CURVE")
    curve.dimensions, curve.bevel_depth, curve.bevel_resolution = "3D", r, 2
    line = curve.splines.new("POLY")
    line.points.add(len(points) - 1)
    for p, q in zip(line.points, points):
        p.co = (*q, 1)
    line.use_cyclic_u = closed
    obj = bpy.data.objects.new("c", curve)
    scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    return keep(bpy.context.object, mat, (0, 0, 0), (0, 0, 0), False, True)


def arch(mat, x, y, z, width, depth, height, spring, thick):
    """A wall with a round-headed opening, facing front."""
    outline = [(-width / 2 - thick, 0), (-width / 2 - thick, height), (width / 2 + thick, height), (width / 2 + thick, 0), (width / 2, 0), (width / 2, spring)]
    outline += [(width / 2 * math.cos(a), spring + (height - thick - spring) * math.sin(a)) for a in [math.pi * i / 20 for i in range(1, 20)]]
    outline += [(-width / 2, spring), (-width / 2, 0)]
    mesh = bpy.data.meshes.new("arch")
    mesh.from_pydata([(px, 0, pz) for px, pz in outline], [], [range(len(outline))])
    obj = bpy.data.objects.new("arch", mesh)
    scene.collection.objects.link(obj)
    mod = obj.modifiers.new("s", "SOLIDIFY")
    mod.thickness, mod.offset = depth, 0
    bake(obj)
    return keep(obj, mat, (x, y, z), (0, 0, 0), False)


def hip_roof(mat, x, y, z, w, d, h, ridge=0.5):
    return box(mat, x, y, z, w, d, h, bevel=0, taper=(ridge, 0.02))


# ============ landmarks ============
begin("gate")
for s in (1, -1):
    box("stone", 10.2 * s, 0, 0, 6.2, 6.2, 1.0, solid=True)
    box("wall", 10.2 * s, 0, 1.0, 5.6, 5.6, 9.2)
    box("trim", 10.2 * s, 0, 9.6, 6.4, 6.4, 0.7)
    post("navy", 10.2 * s, 0, 10.3, 4.7, 0, 4.6, sides=4, rot=(0, 0, 45), smooth=False)
    ball("gold", 10.2 * s, 0, 15.0, 0.5, 0.5, 0.5, 3)
    for h in (3.2, 6.6):
        box("deep", 10.2 * s, -2.82, h, 0.7, 0.1, 1.5, bevel=0.03)
    box("coral", 6.0 * s, -1.75, 4.6, 1.5, 0.08, 4.0, bevel=0.02)
    box("paper", 6.0 * s, -1.8, 6.6, 0.8, 0.05, 0.8, bevel=0.02)
    # town wall
    box("wall", 62 * s, 0, 0, 98, 2.0, 3.6, solid=True)
    box("trim", 62 * s, 0, 3.6, 98, 2.4, 0.3)
    for i in range(33):
        box("wall", (15 + 3 * i) * s, 0, 3.9, 1.5, 2.0, 0.8, bevel=0.03)
arch("wall", 0, 0, 0, 13.4, 3.0, 8.8, 4.2, 0.8)
box("trim", 0, 0, 8.8, 15.4, 3.6, 0.5)
hip_roof("navy", 0, 0, 9.3, 15.4, 3.6, 1.6, 0.9)
for i in range(-6, 7):  # portcullis, raised
    top = 4.2 + 3.7 * math.sqrt(max(0, 1 - (i / 6.7) ** 2))
    box("metal", i, 0.3, 5.4, 0.12, 0.12, max(0.2, top - 5.4), bevel=0)
box("metal", 0, 0.3, 5.7, 12.6, 0.1, 0.14, bevel=0)
box("wood", 5.6, -4.4, 0, 1.6, 1.0, 1.1, solid=True)  # the pass desk
box("teal", 5.6, -4.55, 1.1, 0.7, 0.5, 0.08)

begin("harbour")
box("stone", 0, -1.2, -2.4, 220, 3.0, 2.6, bevel=0.1)
for i in range(-9, 10):
    if abs(i) > 0:
        post("deep", i * 11, -2.0, 0.2, 0.32, 0.26, 0.7)
for s in (1, -1):  # two jetties
    box("wood", 24 * s, -18, -0.25, 5, 32, 0.4, bevel=0.06)
    for i in range(6):
        for e in (2.2, -2.2):
            post("darkwood", 24 * s + e, -5 - 5.5 * i, -3, 0.24, 0.24, 3.9)
# customs shed
box("wall", -46, 9, 0, 17, 8, 5.4, solid=True)
hip_roof("navy", -46, 9, 5.4, 18.6, 9.6, 3.2, 0.72)
for i in range(4):
    box("deep", -52 + 4 * i, 4.95, 1.4, 1.7, 0.14, 2.2)
    box("trim", -52 + 4 * i, 4.9, 3.6, 2.1, 0.2, 0.25)
# crane
box("stone", 41, 4, 0, 4.4, 4.4, 0.6, solid=True)
for sx in (1, -1):
    for sy in (1, -1):
        strip("coral", [(41 + 1.7 * sx, 4 + 1.7 * sy, 0.6), (41 + 0.9 * sx, 4 + 0.9 * sy, 11)], 0.16)
for h in (3, 5.6, 8.2):
    ring("coral", 41, 4, h, 1.95 - h * 0.07, 0.09, segments=4, rot=(0, 0, 45))
box("navy", 41, 4, 11, 3.0, 3.0, 2.0)
box("glow", 41, 2.46, 11.7, 1.9, 0.08, 0.8)
box("coral", 41, -5.5, 13, 0.7, 23, 0.7)
box("deep", 41, 7.4, 12.4, 1.8, 2.0, 1.6)
strip("deep", [(41, -14, 13), (41, -14, 5.4)], 0.05)
box("teal", 41, -14, 3.4, 4.4, 2.0, 2.0)
for i, (x, y, z, c) in enumerate([(33, 7, 0, "teal"), (33, 9.4, 0, "navy"), (33.2, 8, 2, "coral"), (48, 8, 0, "navy"), (48, 10.3, 0, "wall"), (-34, 5, 0, "teal"), (-34, 7.4, 0, "coral")]):
    box(c, x, y, z, 4.8, 2.1, 2.0, bevel=0.06, solid=z == 0)

begin("ship")
hull = box("navy", 0, 0, -1.0, 5.4, 19, 3.0, bevel=0.1, taper=(1.22, 1.08))
for v in hull.data.vertices:  # draw the bow in
    if v.co.y > 5:
        v.co.x *= max(0.05, 1 - ((v.co.y - 5) / 5.6) ** 1.5)
box("coral", 0, -1.4, 0.55, 6.3, 13, 0.28, bevel=0.05)
box("wood", 0, -1.6, 2.0, 5.6, 14, 0.14)
box("wall", 0, -7, 2.1, 4.4, 3.6, 3.4)
box("deep", 0, -5.15, 4.0, 3.8, 0.12, 0.9)
box("trim", 0, -7, 5.5, 5.0, 4.0, 0.25)
post("coral", 0, -7.6, 5.7, 0.7, 0.62, 2.0)
for i, c in enumerate(["teal", "wall", "coral", "navy", "teal", "gold"]):
    box(c, 1.25 * (1 if i % 2 else -1), -2.8 + 2.4 * (i // 2), 2.1, 2.3, 2.2, 1.7, bevel=0.05)
post("darkwood", 0, 5.4, 2.0, 0.16, 0.1, 9)

begin("desk")
box("trim", 0, 0, 0, 30, 17, 0.12, bevel=0.03)
box("wall", 0, 8, 0, 30, 0.8, 7.2, solid=True)
for s in (1, -1):
    box("wall", 14.6 * s, 1.5, 0, 0.8, 13.6, 7.2, solid=True)
for i in range(6):
    x = -13.5 + 5.4 * i
    post("wall", x, -7.4, 0.12, 0.62, 0.52, 7.0, solid=True)
    box("trim", x, -7.4, 0.1, 1.6, 1.6, 0.4)
    box("trim", x, -7.4, 6.8, 1.6, 1.6, 0.4)
box("trim", 0, 0.2, 7.2, 31, 17.4, 0.9)
hip_roof("navy", 0, 0.2, 8.1, 32, 18.4, 4.4, 0.6)
box("coral", 0, -8.62, 7.35, 11, 0.14, 0.62, bevel=0.02)
for i in range(5):  # one counter per kind of request
    x = -11 + 5.5 * i
    box("wood", x, 1.2, 0.1, 4.4, 1.2, 1.1, solid=True)
    box("darkwood", x, 1.2, 1.2, 4.7, 1.5, 0.12)
    box("teal" if i != 2 else "coral", x, 0.56, 0.45, 3.4, 0.08, 0.35)
    for e in (-2.2, 2.2):
        box("wood", x + e, 1.2, 1.3, 0.12, 1.0, 1.7)
    box("navy", x, 1.2, 2.9, 4.6, 0.5, 0.6)
for i in range(9):
    for j in range(3):
        box("trim", -12.8 + 3.2 * i, 7.5, 1.0 + 1.7 * j, 2.6, 0.5, 1.3, bevel=0.03)
        for k in range(4):
            box(random.choice(["coral", "teal", "navy", "paper", "paper"]), -13.6 + 3.2 * i + 0.52 * k, 7.35, 1.1 + 1.7 * j, 0.34, 0.5, random.uniform(0.7, 1.05), bevel=0.02)
for x in (-8, 0, 8):
    strip("deep", [(x, -2, 7.2), (x, -2, 5.4)], 0.03)
    ball("glow", x, -2, 5.1, 0.8, 0.8, 0.8, 3)

begin("sorting")
box("trim", 0, 0, 0, 30, 17, 0.12, bevel=0.03)
box("wall", 0, 8, 0, 30, 0.8, 6.0, solid=True)
for s in (1, -1):
    box("wall", 14.6 * s, 2.5, 0, 0.8, 11.6, 6.0, solid=True)
    post("coral", 14.4 * s, -7.0, 0.1, 0.3, 0.3, 5.9, solid=True)
post("coral", 0, -7.0, 0.1, 0.3, 0.3, 5.9, solid=True)
for i in range(5):  # saw-tooth roof
    x = -12.2 + 6.1 * i
    mesh = bpy.data.meshes.new("tooth")
    y0, y1 = -8.4, 8.6
    a, b = -3.05, 3.05
    mesh.from_pydata([(a, y0, 0), (b, y0, 0), (a, y0, 2.6), (a, y1, 0), (b, y1, 0), (a, y1, 2.6)], [], [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (0, 2, 5, 3)])
    tooth = bpy.data.objects.new("tooth", mesh)
    scene.collection.objects.link(tooth)
    keep(tooth, "navy", (x, 0, 6.0), (0, 0, 0), False)
    box("glow", x - 3.06, 0, 6.5, 0.06, 14, 1.4, bevel=0)
for i in range(12):  # pigeonholes
    for j in range(5):
        box("wood", -11.55 + 2.1 * i, 7.3, 0.4 + 0.95 * j, 2.0, 0.7, 0.85, bevel=0.02)
        box("darkwood", -11.55 + 2.1 * i, 6.94, 0.5 + 0.95 * j, 1.75, 0.04, 0.65, bevel=0)
        if random.random() < 0.55:
            box(random.choice(["paper", "paper", "coral", "teal"]), -11.55 + 2.1 * i + random.uniform(-0.4, 0.4), 6.9, 0.52 + 0.95 * j, 0.7, 0.1, 0.45, bevel=0.01)
loop = [(8.5 * math.copysign(1, math.cos(a)) + 2.4 * math.cos(a), 1.2 + 2.4 * math.sin(a)) for a in [math.tau * i / 48 for i in range(48)]]
for r, z in ((0.09, 1.02),):  # the belt: an oval the page moves slips around
    for grow in (0.62, -0.62):
        pts = [(x + grow * math.cos(math.tau * i / 48), y + grow * math.sin(math.tau * i / 48), z) for i, (x, y) in enumerate(loop)]
        strip("metal", pts, r, True)
for i, (x, y) in enumerate(loop):
    if i % 4 == 0:
        box("metal", x, y, 0.1, 0.2, 0.2, 0.8, bevel=0)
for x in range(-8, 9):
    for y in (3.6, -1.2):
        box("deep", x, y, 0.86, 0.96, 1.16, 0.08, bevel=0)
for s in (1, -1):
    for i in range(9):
        a = math.pi * (i + 0.5) / 9 - math.pi / 2
        box("deep", s * (8.5 + 2.4 * math.cos(a)), 1.2 + 2.4 * math.sin(a), 0.86, 0.9, 1.16, 0.08, bevel=0, rot=(0, 0, math.degrees(a * s) + 90))
SOLID[NOW].append([-11.6, -4.3, 11.6, 1.9])

begin("clock")
box("stone", 0, 0, 0, 6.4, 6.4, 1.0, solid=True)
box("wall", 0, 0, 1.0, 5.0, 5.0, 14.5, taper=(0.9, 0.9))
box("trim", 0, 0, 15.3, 5.6, 5.6, 0.5)
box("wall", 0, 0, 15.8, 5.0, 5.0, 4.6)
box("trim", 0, 0, 20.4, 5.8, 5.8, 0.5)
post("navy", 0, 0, 20.9, 4.1, 0, 5.4, sides=4, rot=(0, 0, 45), smooth=False)
ball("gold", 0, 0, 26.4, 0.6, 0.6, 0.6, 3)
for k in range(4):
    a = math.radians(90 * k)
    x, y = math.sin(a), -math.cos(a)
    post("paper", 2.52 * x, 2.52 * y, 18.1 - 0.08, 1.9, 1.9, 0.16, sides=40, rot=(90, 0, 90 * k))
    ring("gold", 2.6 * x, 2.6 * y, 18.1, 1.9, 0.12, rot=(90, 0, 90 * k))
    for h in range(12):
        t = math.tau * h / 12
        off = 1.55 * math.sin(t)
        box("deep", 2.63 * x + off * math.cos(a), 2.63 * y + off * math.sin(a), 18.1 + 1.55 * math.cos(t) - 0.12, 0.12, 0.12, 0.24, bevel=0)
    for h in (4, 8, 12):
        box("deep", 2.42 * x, 2.42 * y, h, 0.8 if abs(y) > 0.5 else 0.12, 0.12 if abs(y) > 0.5 else 0.8, 1.6, bevel=0.02)
begin("hand_hour")
box("deep", 0, 0, 0, 0.17, 0.05, 1.05, bevel=0.02)
begin("hand_minute")
box("coral", 0, 0, 0, 0.11, 0.05, 1.55, bevel=0.02)

begin("archive")
post("trim", 0, 0, 0, 20, 19.6, 0.14, sides=64)
post("stone", 0, 0, 0.13, 13.5, 13.4, 0.05, sides=64)
for i in range(24):
    a = math.tau * (i + 0.5) / 24
    x, y = 17.2 * math.sin(a), 17.2 * math.cos(a)
    if abs(x) < 4.5:  # the avenue runs straight through
        continue
    box("trim", x, y, 0.1, 1.9, 1.9, 0.5, solid=True)
    post("wall", x, y, 0.6, 0.72, 0.6, 9.0)
    box("trim", x, y, 9.5, 1.8, 1.8, 0.4)
for z, r, t, c in ((10.2, 17.2, 0.85, "wall"), (11.0, 17.2, 0.5, "trim")):
    ring(c, 0, 0, z, r, t, segments=72, squash=0.7)
for i in range(16):  # open dome
    a = math.tau * i / 16
    pts = [(17 * math.cos(t) * math.sin(a), 17 * math.cos(t) * math.cos(a), 11.2 + 11.5 * math.sin(t)) for t in [math.pi / 2 * k / 14 for k in range(14)]]
    strip("navy", pts, 0.22)
for t in (0.45, 0.85, 1.2):
    ring("navy", 0, 0, 11.2 + 11.5 * math.sin(t), 17 * math.cos(t), 0.14)
ring("gold", 0, 0, 22.6, 2.0, 0.4)
post("gold", 0, 0, 22.6, 0.25, 0, 4.0)

begin("records")
box("trim", 0, 0, 0, 30, 17, 0.12, bevel=0.03)
box("wall", 0, 8, 0, 30, 0.8, 8.4, solid=True)
for s in (1, -1):
    box("wall", 14.6 * s, 1.5, 0, 0.8, 13.6, 8.4, solid=True)
    box("wall", 11.4 * s, -7.2, 0, 7.2, 0.8, 8.4, solid=True)
    box("deep", 11.4 * s, -7.62, 2, 3.0, 0.12, 4.0)
arch("wall", 0, -7.2, 0, 14.4, 0.8, 8.4, 3.4, 0.7)
box("trim", 0, 0.2, 8.4, 31, 17.4, 0.7)
hip_roof("navy", 0, 0.2, 9.1, 32, 18.4, 3.8, 0.75)
for i in range(13):  # card drawers
    box("wood", -13 + 2.15 * i, 7.0, 0.1, 2.1, 1.2, 6.6, bevel=0.03)
    for j in range(8):
        for k in (-0.5, 0.5):
            box("darkwood", -13 + 2.15 * i + k, 6.38, 0.3 + 0.8 * j, 0.92, 0.06, 0.68, bevel=0.01)
            box("gold", -13 + 2.15 * i + k, 6.33, 0.6 + 0.8 * j, 0.24, 0.05, 0.08, bevel=0)
SOLID[NOW].append([-14, -7.8, 14, -6.3])
for e in (-0.35, 0.35):
    strip("coral", [(4 + e, 4.6, 0.1), (4 + e, 6.2, 6.9)], 0.06)
for i in range(14):
    t = i / 14
    strip("coral", [(3.65, 4.6 + 1.6 * t, 0.4 + 6.6 * t), (4.35, 4.6 + 1.6 * t, 0.4 + 6.6 * t)], 0.04)
box("wood", 0, 0.6, 0.1, 11, 1.3, 1.1, solid=True)
box("darkwood", 0, 0.6, 1.2, 11.4, 1.6, 0.12)
for i in range(6):
    box("paper", -4.6 + 1.7 * i, 0.5, 1.32, 0.5, 0.65, random.uniform(0.06, 0.3), bevel=0.01, rot=(0, 0, random.uniform(-14, 14)))
for x in (-8, 8):
    strip("deep", [(x, -2, 8.4), (x, -2, 6)], 0.03)
    ball("glow", x, -2, 5.7, 0.9, 0.9, 0.9, 3)

# ============ props ============
begin("bench")
box("wood", 0, 0, 0.78, 1.25, 0.62, 0.08, bevel=0.02)
for sx in (1, -1):
    for sy in (1, -1):
        box("darkwood", 0.54 * sx, 0.24 * sy, 0, 0.08, 0.08, 0.78, bevel=0)
box("deep", 0, 0.16, 0.9, 0.66, 0.05, 0.42, bevel=0.02, rot=(-8, 0, 0))
box("teal", 0, 0.128, 0.935, 0.58, 0.02, 0.34, bevel=0, rot=(-8, 0, 0))
box("paper", -0.42, -0.08, 0.86, 0.24, 0.32, 0.02, bevel=0, rot=(0, 0, 9))
begin("lamp")
post("deep", 0, 0, 0, 0.2, 0.13, 0.4, sides=10)
post("deep", 0, 0, 0.3, 0.06, 0.05, 3.5, sides=10)
box("deep", 0, 0, 3.75, 0.5, 0.5, 0.08, bevel=0.02)
box("glow", 0, 0, 3.83, 0.34, 0.34, 0.5, bevel=0.04)
post("deep", 0, 0, 4.33, 0.42, 0.04, 0.3, sides=4, rot=(0, 0, 45), smooth=False)
begin("tree")
post("darkwood", 0, 0, 0, 0.2, 0.13, 2.2, sides=9)
ball("leaf", 0, 0, 3.5, 2.7, 2.7, 2.9)
ball("leaf2", 0.7, -0.4, 2.8, 1.7, 1.7, 1.5)
ball("leaf2", -0.65, 0.35, 3.0, 1.6, 1.6, 1.6)
begin("scaffold")
for x in (-1.5, 1.5):
    for y in (-0.45, 0.45):
        strip("metal", [(x, y, 0), (x, y, 4.4)], 0.045)
for z in (1.9, 3.8):
    box("wood", 0, 0, z, 3.4, 1.0, 0.07, bevel=0)
    for y in (-0.45, 0.45):
        strip("coral", [(-1.6, y, z + 0.5), (1.6, y, z + 0.5)], 0.035)
strip("metal", [(-1.5, -0.45, 0), (1.5, -0.45, 1.9)], 0.03)
strip("metal", [(1.5, -0.45, 1.9), (-1.5, -0.45, 3.8)], 0.03)
begin("flag")
post("metal", 0, 0, 0, 0.05, 0.04, 2.6, sides=8)
box("teal", 0.55, 0, 1.75, 1.05, 0.03, 0.62, bevel=0)
begin("chimney")
box("trim", 0, 0, 0, 0.8, 0.8, 1.5, bevel=0.03)
box("deep", 0, 0, 1.5, 0.95, 0.95, 0.2, bevel=0.02)

# ============ levers and outages ============
begin("lever")  # the arm is separate and turns about x at 0.95 m
box("stone", 0, 0, 0, 1.5, 1.1, 0.22, solid=True)
box("navy", 0, 0.12, 0.22, 1.1, 0.6, 0.62)
for s in (1, -1):
    box("metal", 0.17 * s, -0.05, 0.8, 0.1, 0.42, 0.34, bevel=0.03)
post("metal", 0, -0.05, 0.87, 0.07, 0.07, 0.5, sides=12, rot=(0, 90, 0), bevel=0)
box("trim", 0, 0.5, 0.22, 2.3, 0.12, 2.5, bevel=0.03)
box("navy", 0, 0.42, 1.95, 2.1, 0.06, 0.6, bevel=0.02)
begin("lever_arm")
box("metal", 0, 0, 0, 0.12, 0.12, 1.0, bevel=0.03)
post("coral", 0, 0, 0.9, 0.1, 0.1, 0.42, sides=16)
ball("coral", 0, 0, 1.38, 0.3, 0.3, 0.3, 3)
begin("barrier")
for s in (1, -1):
    box("stone", 1.7 * s, 0, 0, 0.5, 0.7, 0.18)
    box("deep", 1.7 * s, 0, 0.18, 0.12, 0.12, 1.1, bevel=0.02)
for z in (0.55, 1.0):
    for i in range(8):
        box("coral" if i % 2 else "paper", -1.66 + 0.475 * i, -0.09, z, 0.475, 0.06, 0.26, bevel=0)
begin("table")
box("wood", 0, 0, 0.82, 2.5, 1.3, 0.1, solid=True)
for x in (-1.1, 1.1):
    for y in (-0.5, 0.5):
        box("darkwood", x, y, 0, 0.13, 0.13, 0.82, bevel=0.02)
box("darkwood", 0, 0, 0.3, 2.2, 0.9, 0.06, bevel=0.02)

report = {}
for name, objects in ITEMS.items():
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    objects[0].name = objects[0].data.name = name
    report[name] = len(objects[0].data.polygons)
with open(args[1], "w") as f:
    json.dump({k: v for k, v in SOLID.items() if v}, f)
bpy.ops.export_scene.gltf(filepath=args[0], export_format="GLB", export_yup=True, export_apply=True, export_animations=False)

if len(args) > 2:
    spots = {"gate": (0, 40), "harbour": (0, -25), "ship": (0, -62), "desk": (-26, 8), "sorting": (20, 8), "clock": (-2, 14), "archive": (-30, 95), "records": (22, 75)}
    for name, obj in [(n, bpy.data.objects[n]) for n in ITEMS]:
        if name in spots:
            obj.location = (*spots[name], 0)
        else:
            obj.location = (-14 + 3 * list(ITEMS).index(name) - 20, -10, 0)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 40
    cam.location = (0, -92, 62)
    cam.rotation_euler = (math.radians(58), 0, 0)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.rotation_euler = 3, (0.7, 0.35, 0)
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.84, 1, 1)
    scene.world, scene.camera = world, cam
    scene.collection.objects.link(cam)
    scene.collection.objects.link(sun)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 20
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 1500, 1000
    scene.render.filepath = args[2]
    bpy.ops.render.render(write_still=True)
print("KIT", report)
