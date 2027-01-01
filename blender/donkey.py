"""The donkey that carries a queue's work.

    blender -b --factory-startup -P blender/donkey.py -- donkey.glb assets/donkey.glb [preview.png]

The first file is Quaternius's donkey (CC0), from his Ultimate Animated Animal Pack:
https://quaternius.com/packs/ultimateanimatedanimals.html. Its flat faces are made round, its colours
are laid on the points so that it is drawn in one go, moves that aren't used are left out, and it
gets a blanket and two baskets. Colours of fur have alpha 0, so that the page knows where to draw hair.
"""
import math
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
MOVES = {"Idle": "Idle", "Idle_2": "Wait", "Eating": "Graze", "Idle_Headlow": "Droop", "Walk": "Walk"}
FUR = {"Main": "#8b7f74", "Main_Light": "#d9cfc0", "Main_Dark": "#4a4039", "Muzzle": "#e4dccf", "Hair": "#3a322d"}
BARE = {"Hooves": "#3b332c", "Eye_Dark": "#0c0a09", "Eye_White": "#cfc8bd"}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=args[0], merge_vertices=True)
scene = bpy.context.scene
arm = next(o for o in scene.objects if o.type == "ARMATURE")
body = next(o for o in scene.objects if o.type == "MESH" and o.find_armature() == arm)
for o in [o for o in scene.objects if o not in (arm, body)]:
    bpy.data.objects.remove(o)


def linear(h):
    rgb = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]


# ---- moves ----
for track in list(arm.animation_data.nla_tracks):
    arm.animation_data.nla_tracks.remove(track)
arm.animation_data.action = None
for action in list(bpy.data.actions):
    name = next((new for old, new in MOVES.items() if action.name in (old, f"{old}_{arm.name}")), None)
    if name:
        action.name = name
        action.use_fake_user = True
    else:
        bpy.data.actions.remove(action)
assert {a.name for a in bpy.data.actions} == set(MOVES.values()), [a.name for a in bpy.data.actions]

# ---- a rounder body ----
arm.data.pose_position = "REST"
bm = bmesh.new()
bm.from_mesh(body.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
names = [m.name.split(".")[0] for m in body.data.materials]
hard = {i for i, n in enumerate(names) if n in BARE}
crease = bm.edges.layers.float.get("crease_edge") or bm.edges.layers.float.new("crease_edge")
for e in bm.edges:                                       # eyes and hooves keep their edge, fur runs into fur
    kinds = {f.material_index for f in e.link_faces}
    if len(kinds) > 1 and kinds & hard:
        e[crease] = 0.8
bm.to_mesh(body.data)
bm.free()
round_ = body.modifiers.new("round", "SUBSURF")
round_.levels = 1
bpy.context.view_layer.objects.active = body
while body.modifiers[0] != round_:
    bpy.ops.object.modifier_move_up(modifier="round")
bpy.ops.object.modifier_apply(modifier="round")
mesh = body.data
for p in mesh.polygons:
    p.use_smooth = True

# ---- colours on the points ----
around = [[] for _ in mesh.vertices]
for p in mesh.polygons:
    for v in p.vertices:
        around[v].append(names[p.material_index])
paint = mesh.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
for p in mesh.polygons:
    name = names[p.material_index]
    for loop in p.loop_indices:
        fur = [linear(FUR[n]) for n in around[mesh.loops[loop].vertex_index] if n in FUR]
        paint.data[loop].color = (*linear(BARE[name]), 1) if name in BARE else (*(sum(c) / len(fur) for c in zip(*fur)), 0)
mesh.color_attributes.active_color = paint
mesh.color_attributes.render_color_index = 0


def material(name, color=None, roughness=0.9):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = roughness
    if color:
        shader.inputs["Base Color"].default_value = (*linear(color), 1)
    return m


coat = material("coat")
mesh.materials.clear()
mesh.materials.append(coat)
mesh.polygons.foreach_set("material_index", [0] * len(mesh.polygons))
body.name = mesh.name = "donkey"

# ---- blanket and baskets, which hang from the middle of the back ----
body.data.transform(arm.matrix_world.inverted() @ body.matrix_world)
body.matrix_world = arm.matrix_world
depsgraph = bpy.context.evaluated_depsgraph_get()
depsgraph.update()
skin = bpy.data.objects.new("skin", mesh.copy())         # a still copy to feel for the surface on
scene.collection.objects.link(skin)
skin.matrix_world = Matrix()
bpy.context.view_layer.update()
CLOTH, HEM, LEATHER, CANE, CANE2 = (linear(c) for c in ("#0a377d", "#f2bd4e", "#5a3a22", "#b98a52", "#96683a"))
pieces = []


def surface(y, angle, off):
    """The point on the coat at this place along the back, seen from the middle of the trunk. 0 is up, positive is its left."""
    way, mid = Vector((math.sin(angle), 0, math.cos(angle))), Vector((0, y, 0.92))
    hit, at, normal, _ = skin.ray_cast(mid + way, -way)
    return at + way * off


def sheet(name, grid, colour, group=None, closed=False):
    """A skin over rows of points. colour is called with the row and column of a face."""
    bm = bmesh.new()
    layer = bm.loops.layers.float_color.new("Color")
    rows = [[bm.verts.new(p) for p in row] for row in grid]
    n = len(grid[0])
    for i in range(len(rows) - 1):
        for j in range(n if closed else n - 1):
            k = (j + 1) % n
            f = bm.faces.new((rows[i][j], rows[i][k], rows[i + 1][k], rows[i + 1][j]))
            f.smooth = True
            for loop in f.loops:
                loop[layer] = (*colour(i, j), 1)
    bm.normal_update()
    data = bpy.data.meshes.new(name)
    bm.to_mesh(data)
    bm.free()
    o = bpy.data.objects.new(name, data)
    scene.collection.objects.link(o)
    o.data.materials.append(coat)
    if group:
        o.vertex_groups.new(name=group).add(range(len(data.vertices)), 1, "REPLACE")
    else:                                                # bends with the coat under it
        for g in body.vertex_groups:
            o.vertex_groups.new(name=g.name)
        for v in data.vertices:
            _, _, _, face = skin.closest_point_on_mesh(v.co)
            near = min(mesh.polygons[face].vertices, key=lambda q: (mesh.vertices[q].co - v.co).length)
            for g in mesh.vertices[near].groups:
                o.vertex_groups[g.group].add([v.index], g.weight, "REPLACE")
    pieces.append(o)


def band(y0, y1, off, rows, a0, a1, columns):
    """Across the back, with its edges turned down to the coat."""
    ys = [y0] + [y0 + (y1 - y0) * i / (rows - 1) for i in range(rows)] + [y1]
    return [[surface(y, a0 + (a1 - a0) * j / (columns - 1), -0.004 if i in (0, rows + 1) else off) for j in range(columns)] for i, y in enumerate(ys)]


sheet("blanket", band(-0.3, 0.3, 0.014, 13, -1.75, 1.75, 41), lambda i, j: HEM if i < 2 or i > 11 or j < 2 or j > 37 else CLOTH)
for y in (-0.17, 0.17):
    sheet("strap", band(y - 0.022, y + 0.022, 0.024, 3, -math.pi, math.pi, 73), lambda i, j: LEATHER)

AROUND, UP = 36, 13
for side in (-1, 1):
    grid = []
    for wall in (0, 1):                                  # outside from the bottom up, then inside back down
        for i in range(UP):
            h = i / (UP - 1) if not wall else 1 - i / (UP - 1)
            row = []
            for j in range(AROUND):
                a = j / AROUND * math.tau
                weave = 0.0045 * (1 if (i + j // 2) % 2 else -1) if not wall else -0.012
                wide, long = 0.088 + 0.022 * h + weave, 0.2 + 0.04 * h + weave
                c, s = math.cos(a), math.sin(a)
                row.append(Vector((side * 0.335 + wide * math.copysign(abs(c) ** 0.6, c), long * math.copysign(abs(s) ** 0.6, s), 0.64 + 0.33 * h if h or not wall else 0.66)))
            grid.append(row)
    middle = lambda row: sum(row, Vector()) / len(row)
    grid = [[middle(grid[0])] * AROUND, *grid, [middle(grid[-1])] * AROUND]
    sheet("basket", grid, lambda i, j: LEATHER if UP - 1 <= i <= UP else CANE if (i + j // 2) % 2 else CANE2, "Torso", True)

bpy.data.objects.remove(skin)
for o in pieces:
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.parent = arm
    o.matrix_world = arm.matrix_world
bpy.ops.object.select_all(action="DESELECT")
for o in (*pieces, body):
    o.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
arm.data.pose_position = "POSE"
coat.use_backface_culling = False

bpy.ops.export_scene.gltf(filepath=args[1], export_format="GLB", export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_texcoords=False, export_animation_mode="ACTIONS", export_force_sampling=True,
                          export_frame_step=3, export_optimize_animation_size=True, export_yup=True, export_cameras=False, export_lights=False, export_def_bones=True)
print("donkey:", len(body.data.polygons), "faces,", len(bpy.data.actions), "moves")

if len(args) > 2:
    nodes, links = coat.node_tree.nodes, coat.node_tree.links
    colour = nodes.new("ShaderNodeVertexColor")
    colour.layer_name = "Color"
    links.new(colour.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"])
    arm.data.pose_position = "REST"
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.rotation_euler = 4, (0.7, 0.3, 0.5)
    eye = bpy.data.objects.new("eye", bpy.data.cameras.new("eye"))
    eye.location = (2.6, -2.6, 1.7)
    eye.rotation_euler = (Vector((0, -0.2, 0.8)) - eye.location).to_track_quat("-Z", "Y").to_euler()
    for o in (sun, eye):
        scene.collection.objects.link(o)
    scene.camera, scene.world = eye, bpy.data.worlds.new("world")
    scene.render.engine, scene.render.filepath = "BLENDER_EEVEE", args[2]
    scene.render.resolution_x, scene.render.resolution_y = 1000, 800
    bpy.ops.render.render(write_still=True)
