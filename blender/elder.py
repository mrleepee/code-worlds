"""An elder, who sits and remembers: an old face with every wrinkle modelled, a cloak that was let fall, a staff and a stump to sit on.

    blender -b --factory-startup -P blender/elder.py -- assets/people.glb assets/elder.glb [a folder]

The cloth takes some minutes. With a folder, what has fallen is kept there, and only falls again when its shape or what is under it changes.

The body comes from people.glb, so an elder has the same skeleton, skin, eyes and hair as everyone. Here the head is aged past the
oldest one in that file, its skin divided finer and creased; the figure is sat down and both hands are closed round something; and the
skirt and the cloak are dropped on it with Blender's cloth. They are then stored as if the figure stood at rest, as all clothes are, and
elders.js plays the one sitting clip that puts them back. Figures face -Y here, which is +Z in the GLB.
"""
import hashlib
import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

SOURCE, OUT, *ROOM = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SOURCE)
scene = bpy.context.scene
scene.render.fps = 30
MESH = {o.name: o for o in bpy.data.objects if o.type == "MESH"}
ARM = next(o for o in bpy.data.objects if o.type == "ARMATURE")
BONES = ["hips", "spine", "head", "arm_L", "fore_L", "arm_R", "fore_R", "leg_L", "shin_L", "leg_R", "shin_R"]
HEADS = {b.name: np.array(b.head_local) for b in ARM.data.bones}
TAILS = {b.name: np.array(b.tail_local) for b in ARM.data.bones}
PARENT = {b.name: b.parent.name if b.parent else None for b in ARM.data.bones}
rng = np.random.default_rng(7)


# ---- reading what is there ----
def points(obj, key=None):
    blocks = obj.data.shape_keys.key_blocks if obj.data.shape_keys else None
    source = blocks[key].data if blocks and key else obj.data.vertices
    out = np.empty(len(source) * 3)
    source.foreach_get("co", out)
    return out.reshape(-1, 3)


def shape(obj, parts):
    base = points(obj)
    return base + sum((points(obj, k) - base) * amount for k, amount in parts.items() if k in obj.data.shape_keys.key_blocks)


def triangles(obj):
    obj.data.calc_loop_triangles()
    return np.array([t.vertices[:] for t in obj.data.loop_triangles]), np.array([t.material_index for t in obj.data.loop_triangles])


def weights(obj):
    out, names = np.zeros((len(obj.data.vertices), len(BONES))), [g.name for g in obj.vertex_groups]
    for v in obj.data.vertices:
        for g in v.groups:
            if names[g.group] in BONES:
                out[v.index, BONES.index(names[g.group])] = g.weight
    return out / out.sum(1, keepdims=True)


def normals(v, t):
    n, f = np.zeros_like(v), np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for k in range(3):
        np.add.at(n, t[:, k], f)
    return n / np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bump(x, y, at, wide):
    return np.exp(-((x - at[0]) / wide[0]) ** 2 - ((y - at[1]) / wide[1]) ** 2)


def noise(p, scale, seed=0):
    """Smooth noise between -1 and 1."""
    p = np.asarray(p) * scale + seed * 17.3
    i, f = np.floor(p).astype(np.int64), p - np.floor(p)
    f = f * f * (3 - 2 * f)
    total = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = (i[:, 0] + dx) * 374761393 + (i[:, 1] + dy) * 668265263 + (i[:, 2] + dz) * 2147483647 + seed
                h = (h ^ (h >> 13)) * 1274126177 & 0x7FFFFFFF
                w = np.where(dx, f[:, 0], 1 - f[:, 0]) * np.where(dy, f[:, 1], 1 - f[:, 1]) * np.where(dz, f[:, 2], 1 - f[:, 2])
                total = total + w * ((h ^ (h >> 16)) % 65536 / 32767.5 - 1)
    return total


# ---- the head ----
def finer(t, arrays):
    """Four triangles for each, rounded as they are split. Open edges stay where they are."""
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), axis=1)
    e, back, many = np.unique(e, axis=0, return_inverse=True, return_counts=True)
    back, n, m, out = back.ravel(), len(arrays[0]), len(t), []
    a, b, c = back[:m], back[m:2 * m], back[2 * m:]
    for v in arrays:
        half, far = (v[e[:, 0]] + v[e[:, 1]]) / 2, np.zeros((len(e), v.shape[1]))
        for side, tip in ((a, 2), (b, 0), (c, 1)):
            np.add.at(far, side, v[t[:, tip]])
        inner = many == 2
        half[inner] = half[inner] * 0.75 + far[inner] * 0.125
        near, count = np.zeros_like(v), np.zeros(n)
        for i, j in ((0, 1), (1, 0)):
            np.add.at(near, e[:, i], v[e[:, j]])
            np.add.at(count, e[:, i], 1)
        old = v * 0.625 + near / np.maximum(count, 1)[:, None] * 0.375
        rim = np.unique(e[many == 1])
        old[rim] = v[rim]
        out.append(np.concatenate([old, half]))
    x, y, z = t.T
    return np.concatenate([np.stack(q, 1) for q in ((x, a + n, c + n), (a + n, y, b + n), (c + n, b + n, z), (a + n, b + n, c + n))]), out


HEADS_OF = {  # the page paints skin by where a point sat on the first head, so an old head is a shape to add, not the head itself
    "elder": {"caucasian-male-old": 1.3, "thin": 0.75, "longNose": 0.75, "hump": 0.7, "wideNose": 0.25},
    "grandmother": {"african-female-old": 0.95, "asian-female-old": 0.35, "thin": 0.7, "longNose": 0.3, "hump": 0.35},
}
EXPRESSIONS = ["blink", "wide", "open", "smile", "pucker", "stretch", "browsUp", "browsDown"]
EYE = np.array([0.0294, 1.667])

# Each crease: how deep, how wide, and the places it runs through on the first head, as (x, height above the eyes). One for each side unless it crosses the middle.
CREASES = [
    *[(0.0019 - 0.0002 * i, 0.0023, [(-0.045 + 0.004 * i, h - 0.004), (-0.026, h + 0.002), (-0.009, h - 0.001 - 0.001 * (i % 2)), (0.008, h), (0.027, h + 0.0025), (0.046 - 0.003 * i, h - 0.003)], False) for i, h in enumerate((0.0335, 0.0415, 0.0495, 0.0575))],
    (0.0016, 0.0021, [(0.0068, 0.006), (0.0058, 0.016), (0.0072, 0.029)], True),
    (0.0009, 0.0018, [(0.0125, 0.012), (0.0118, 0.021), (0.0135, 0.028)], True),
    (0.0011, 0.0018, [(-0.012, 0.0035), (0, 0.0015), (0.012, 0.0035)], False), (0.0008, 0.0016, [(-0.010, -0.0035), (0, -0.005), (0.010, -0.0035)], False),
    (0.0016, 0.0022, [(0.0135, -0.0095), (0.021, -0.0165), (0.031, -0.0185), (0.042, -0.0145), (0.049, -0.007)], True),
    (0.0015, 0.0026, [(0.0155, -0.0165), (0.023, -0.0255), (0.034, -0.0285), (0.046, -0.0225)], True),
    (0.0009, 0.0018, [(0.03, -0.0235), (0.04, -0.0225), (0.05, -0.0155)], True),
    (0.0014, 0.0016, [(0.047, 0.0005), (0.0535, 0.0035), (0.0605, 0.009)], True), (0.0014, 0.0016, [(0.0475, -0.0025), (0.055, -0.003), (0.0625, -0.001)], True),
    (0.0013, 0.0016, [(0.047, -0.0055), (0.0545, -0.010), (0.062, -0.013)], True), (0.0010, 0.0016, [(0.046, -0.0095), (0.0525, -0.017), (0.059, -0.0235)], True),
    (0.0030, 0.0034, [(0.0165, -0.0335), (0.0225, -0.0425), (0.0295, -0.055), (0.0345, -0.070), (0.0355, -0.084)], True),
    (0.0016, 0.0026, [(0.031, -0.034), (0.0385, -0.048), (0.0435, -0.063), (0.0445, -0.078)], True),
    (0.0012, 0.0024, [(0.042, -0.032), (0.0495, -0.047), (0.0535, -0.063), (0.0530, -0.077)], True),
    (0.0009, 0.0022, [(0.052, -0.030), (0.0585, -0.046), (0.0610, -0.062)], True),
    (0.0017, 0.0026, [(0.0265, -0.0745), (0.0285, -0.086), (0.0275, -0.099)], True),
]


def to_line(v, line):
    """How far each point is from a line of places on the skin, and how far along it is, 0 to 1."""
    best, where, last = np.full(len(v), 9.0), np.zeros(len(v)), len(line) - 1
    for i, (a, b) in enumerate(zip(line, line[1:])):
        t = np.clip((v - a) @ (b - a) / max((b - a) @ (b - a), 1e-12), 0, 1)
        d = np.linalg.norm(v - a - np.outer(t, b - a), axis=1)
        nearer = d < best
        best[nearer], where[nearer] = d[nearer], (i + t[nearer]) / last
    return best, where


def curved(line, parts=6):
    """More places on a smooth way through these."""
    p, out = [np.array(q, float) for q in line], []
    p = [2 * p[0] - p[1], *p, 2 * p[-1] - p[-2]]
    for i in range(1, len(p) - 2):
        for k in range(parts):
            t = k / parts
            out.append(0.5 * (2 * p[i] + (p[i + 1] - p[i - 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t * t + (3 * p[i] - p[i - 1] - 3 * p[i + 1] + p[i + 2]) * t ** 3))
    return [*out, p[-2]]


def wrinkled(ref, now, t, mask):
    """The aged head with its creases pressed in. ref is where each point sat on the first head, whose places the creases are given in."""
    x, up, front = ref[:, 0], ref[:, 2] - EYE[1], -ref[:, 1]
    face = step(0.06, 0.09, front)
    high = np.zeros(len(ref))
    for depth, wide, line, both in CREASES:
        for side in (1, -1) if both else (1,):
            way = []
            for a, h in curved([(side * (px + 0.0007 * rng.normal()), py + 0.0006 * rng.normal()) for px, py in line]):
                near = np.argsort((x - a) ** 2 + (up - h) ** 2 + np.where(front < 0.05, 1, 0))[:4]
                way.append(ref[near].mean(0))
            d, along = to_line(ref, way)
            fade = np.sin(np.clip(along, 0, 1) * math.pi) ** 0.45 * 0.92 + 0.08
            high += depth * fade * (-np.exp(-(d / wide) ** 2) + 0.42 * np.exp(-((d - 1.9 * wide) / (1.3 * wide)) ** 2))
    ax = np.abs(x)
    skin = face * (1 - np.clip(mask[:, 0] * 1.5, 0, 1))
    high *= skin
    high -= 0.0052 * bump(ax, up, (0.047, -0.052), (0.014, 0.022)) * face                    # hollow cheeks
    high -= 0.0030 * bump(ax, front, (0.064, 0.105), (0.02, 0.018)) * step(0.0, 0.012, up) * (1 - step(0.035, 0.055, up))                  # and temples
    high += 0.0024 * bump(ax, up, (0.031, -0.0125), (0.011, 0.0045)) * face                      # bags under the eyes
    high += 0.0030 * bump(ax, up, (0.047, -0.027), (0.011, 0.008)) * face                       # cheekbones
    high += 0.0036 * bump(ax, up, (0.030, 0.0195), (0.016, 0.0055)) * face                       # a heavy brow
    fine = noise(ref * [1, 0.6, 3.2], 210, 3) * 0.00016 + noise(ref * [2.6, 1, 0.8], 260, 5) * 0.00010
    high += fine * skin * (1 - bump(ax, up, (EYE[0], 0), (0.018, 0.009)))
    eyelid = bump(ax, up, (EYE[0], 0), (0.0165, 0.0075)) * face
    out = now + normals(now, t) * (high * (1 - eyelid * 0.85))[:, None]
    out[:, 2] -= 0.0030 * bump(ax, up, (0.039, 0.0125), (0.016, 0.007)) * face              # the brow has come down over the outer corner
    nose = bump(ax, up, (0, -0.036), (0.019, 0.014)) * step(0.135, 0.165, front)                      # ears and noses never stop growing
    out += nose[:, None] * (out - [0, -0.145, EYE[1] - 0.028]) * [0.16, 0.12, 0.10]
    out[:, 2] -= 0.0035 * nose
    ear = mask[:, 2] * step(0.055, 0.07, ax) * (1 - step(0.095, 0.11, front))
    middle = np.stack([np.sign(x) * 0.07, np.full(len(x), -0.03), np.full(len(x), EYE[1] - 0.012)], 1)
    out += ear[:, None] * (out - middle) * [0.30, 0.20, 0.24]
    return out


def made(name, v, t, w, mats, index=None, keys=None, color=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(v.tolist(), [], t.tolist())
    for m in mats:
        data.materials.append(m)
    if index is not None:
        data.polygons.foreach_set("material_index", index.astype("i"))
    data.polygons.foreach_set("use_smooth", [True] * len(data.polygons))
    if color is not None:
        data.color_attributes.new("Color", "FLOAT_COLOR", "POINT").data.foreach_set("color", color.astype("f").ravel())
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    if w is not None:
        for b, bone in enumerate(BONES):
            g = obj.vertex_groups.new(name=bone)
            for i in np.flatnonzero(w[:, b] > 0.004):
                g.add([int(i)], float(w[i, b]), "REPLACE")
        obj.parent = ARM
        obj.modifiers.new("rig", "ARMATURE").object = ARM
    if keys:
        obj.shape_key_add(name="Basis")
        for key, moved in keys.items():
            block = obj.shape_key_add(name=key, from_mix=False)
            block.data.foreach_set("co", moved.astype("f").ravel())
            block.value = 0
    KEPT.append(obj)
    return obj


def colors(obj):
    """The mask of human.py: where lips, flushed skin and ears are. It is kept by corner once a file has been read."""
    layer = obj.data.color_attributes[0]
    out, corner = np.empty(len(layer.data) * 4, "f"), np.empty(len(obj.data.loops), "i")
    layer.data.foreach_get("color", out)
    out = out.reshape(-1, 4).astype(float)
    if layer.domain == "POINT":
        return out
    obj.data.loops.foreach_get("vertex_index", corner)
    there = np.ones((len(obj.data.vertices), 4))
    there[corner] = out
    return there


KEPT = []
face = MESH["face"]
t, kind = triangles(face)
ref, aged, w, mask = points(face), [shape(face, parts) for parts in HEADS_OF.values()], weights(face), colors(face)
moves = [points(face, k) - ref for k in EXPRESSIONS]
ids = np.unique(t[kind == 0])
at = np.full(len(ref), -1)
at[ids] = np.arange(len(ids))
skin_t, (s_ref, s_w, s_mask, *more) = finer(at[t[kind == 0]], [q[ids] for q in (ref, w, mask, *aged, *moves)])
s_aged, s_moves = more[: len(aged)], more[len(aged) :]
rest_ids = np.unique(t[kind != 0])
at[:] = -1
at[rest_ids] = np.arange(len(rest_ids)) + len(s_ref)
join = lambda a, b: np.concatenate([a, b[rest_ids]])
ref2 = join(s_ref, ref)
keys = {**{k: join(wrinkled(s_ref, a, skin_t, s_mask), b) for k, a, b in zip(HEADS_OF, s_aged, aged)}, **{k: ref2 + join(a, b) for k, a, b in zip(EXPRESSIONS, s_moves, moves)}}
made("face2", ref2, np.concatenate([skin_t, at[t[kind != 0]]]), join(s_w, w), list(face.data.materials), np.concatenate([np.zeros(len(skin_t), int), kind[kind != 0]]), keys, join(s_mask, mask))
head = MESH["head"]
t, _ = triangles(head)
made("head2", points(head), t, weights(head), list(head.data.materials), None, {k: wrinkled(points(head), shape(head, parts), t, colors(head)) for k, parts in HEADS_OF.items()}, colors(head))

# ---- how an elder sits ----
def turned(x=0, y=0, z=0):
    return np.array(Euler((x, y, z)).to_matrix())


SEAT = -0.425  # how far the hips come down
SIT = {"hips": (-0.06, 0, 0.03), "spine": (0.46, 0.03, -0.05), "head": (-0.30, -0.04, 0.04),
       "leg_L": (-1.42, -0.17, 0), "shin_L": (1.40, 0.05, 0), "leg_R": (-1.34, 0.20, 0), "shin_R": (1.56, -0.05, 0)}


def placed(pose, up=SEAT):
    """Where every bone is in a pose: its turn and where its own beginning is."""
    out = {}
    for name in BONES:
        r, parent = turned(*pose.get(name, (0, 0, 0))), PARENT[name]
        if parent:
            pr, pp = out[parent]
            out[name] = (pr @ r, pp + pr @ (HEADS[name] - HEADS[parent]))
        else:
            out[name] = (r, HEADS[name] + [0, 0, up])
    return out


def reach(side, hand, palm, elbow, grip):
    """The turns of an arm that bring the middle of the hand somewhere with its palm facing a way, as near as can be. elbow is a place it would like to be near."""
    inward = np.array([-1.0 if side == "L" else 1.0, 0, 0])

    def miss(q):
        b = placed({**SIT, f"arm_{side}": q[:3], f"fore_{side}": q[3:]})
        r, p = b[f"fore_{side}"]
        return np.concatenate([(p + r @ (grip - HEADS[f"fore_{side}"]) - hand) * 12, (r @ inward - palm) * 0.9, (p - elbow) * 2.0, q * [0.03, 0.05, 0.22, 0.03, 0.05, 0.22], [max(0, q[3] - 0.0) * 3, max(0, abs(q[4]) - 0.5) * 3]])
    q = np.array([-0.5, 0, 0, -0.9, 0, 0.0])
    for _ in range(200):
        f = miss(q)
        jac = np.stack([(miss(q + e) - f) / 1e-5 for e in np.eye(6) * 1e-5], 1)
        q = q - np.linalg.solve(jac.T @ jac + np.eye(6) * 0.02, jac.T @ f)
    b = placed({**SIT, f"arm_{side}": q[:3], f"fore_{side}": q[3:]})[f"fore_{side}"]
    print(side, "hand misses by", np.linalg.norm(b[1] + b[0] @ (grip - HEADS[f"fore_{side}"]) - hand).round(4), "palm", (b[0] @ inward).round(2), q.round(2))
    return {f"arm_{side}": tuple(q[:3]), f"fore_{side}": tuple(q[3:])}


hands = MESH["hands"]
HAND = shape(hands, {"caucasian-male-old": 1.35})
side_of = HAND[:, 0] > 0
KNUCKLE = 0.838
STAFF, ROUND = np.array([-0.345, -0.43]), 0.0165


def closed(v, sign, r, limit):
    """Bend the fingers of a hand round something of radius r that lies against the palm. Fingers hang down and the palm faces the body."""
    v = v.copy()
    palm = np.percentile(v[(v[:, 2] < KNUCKLE + 0.03) & (v[:, 2] > KNUCKLE - 0.01), 0] * sign, 12)     # the side of the hand nearest the body
    r_, below = r + 0.001, KNUCKLE - v[:, 2]
    a = np.clip(below / (r_ + 0.008), 0, limit)
    over = np.maximum(0, below - limit * (r_ + 0.008))
    thick = v[:, 0] * sign - palm
    c = np.where(below > 0)[0]
    far = r_ + thick[c]
    v[c, 0] = sign * (palm - r_ + far * np.cos(a[c]) - over[c] * np.sin(a[c]))
    v[c, 2] = KNUCKLE - far * np.sin(a[c]) - over[c] * np.cos(a[c])
    return v, np.array([sign * (palm - r_), v[:, 1].mean(), KNUCKLE])


left, _ = closed(HAND[side_of], 1, 0.075, 0.95)
right, hold_r = closed(HAND[~side_of], -1, ROUND, 3.5)
HAND[side_of], HAND[~side_of] = left, right
palm_l = np.array([HAND[side_of][:, 0].min() + 0.01, HAND[side_of][:, 1].mean(), KNUCKLE + 0.01])
SIT |= reach("R", np.array([*STAFF, 0.93]), np.array([0.96, 0.25, 0.0]), np.array([-0.36, -0.10, 0.70]), hold_r)
knee = placed(SIT)["shin_L"][1]
SIT |= reach("L", knee + [0.005, 0.03, 0.098], np.array([0.05, 0.12, -1.0]), np.array([0.34, -0.10, 0.72]), palm_l)


def skinned(v, w, pose=SIT, back=False, up=SEAT):
    """Take points from rest to a pose, or back again."""
    b = placed(pose, up)
    m = np.zeros((len(v), 3, 4))
    for i, name in enumerate(BONES):
        r, p = b[name]
        m += w[:, i, None, None] * np.concatenate([r, (p - r @ HEADS[name])[:, None]], 1)
    if back:
        return np.stack([np.linalg.solve(q[:, :3], x - q[:, 3]) for q, x in zip(m, v)])
    return np.einsum("nij,nj->ni", m[:, :, :3], v) + m[:, :, 3]


made("hands2", points(hands), triangles(hands)[0], weights(hands), [face.data.materials[0]], None, dict.fromkeys(HEADS_OF, HAND))
WORN = {}
for name in ("coat", "trousers", "shoes"):
    obj = MESH[name]
    first, v, (t, _), w = points(obj), shape(obj, {"caucasian-male-old": 1.0}), triangles(obj), weights(obj)
    WORN[name] = (v, t, w)
    if name == "trousers":
        keep = v[t].max(1)[:, 2] < 0.75                                   # the rest is under the skirt
        ids = np.unique(t[keep]); at = np.full(len(v), -1); at[ids] = np.arange(len(ids))
        first, v, t, w = first[ids], v[ids], at[t[keep]], w[ids]
    made(name + "2", first, t, w, [bpy.data.materials.new(name)], None, dict.fromkeys(HEADS_OF, v))

# ---- what stands on the ground: a stump and a staff ----
def material(name, color, rough=0.8, glow=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    s = m.node_tree.nodes["Principled BSDF"]
    s.inputs["Base Color"].default_value = (*color, 1)
    s.inputs["Roughness"].default_value = rough
    if glow:
        s.inputs["Emission Color"].default_value = (*glow, 1)
        s.inputs["Emission Strength"].default_value = 1.0
    return m


def painted(name):
    """A material that takes its colour from the points."""
    m = material(name, (1, 1, 1), 0.92)
    node = m.node_tree.nodes.new("ShaderNodeVertexColor")
    node.layer_name = "Color"
    m.node_tree.links.new(node.outputs["Color"], m.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
    return m


def sheet(rows, n, wrap=True):
    """Triangles between rows of n points."""
    i = np.arange(n if wrap else n - 1)
    j = (i + 1) % n
    return np.concatenate([q for r in range(rows - 1) for q in (np.stack([r * n + i, r * n + j, (r + 1) * n + j], 1), np.stack([r * n + i, (r + 1) * n + j, (r + 1) * n + i], 1))])


TOP, MID = 0.437, np.array([0.0, 0.03])
n, a = 150, np.linspace(0, math.tau, 150, endpoint=False)
roots = sum(np.exp(-((np.angle(np.exp(1j * (a - c)))) / 0.17) ** 2) * q for c, q in ((0.3, 0.9), (1.25, 1.0), (2.3, 0.75), (3.35, 1.0), (4.1, 0.6), (5.35, 0.8)))
rows, tint = [], []
bark, moss, pale, dark = np.array([0.105, 0.070, 0.045]), np.array([0.085, 0.125, 0.035]), np.array([0.38, 0.27, 0.16]), np.array([0.03, 0.02, 0.014])
for h in [*np.linspace(-0.02, TOP - 0.02, 34), TOP - 0.006, TOP]:
    f = 1 - np.clip(h / TOP, 0, 1)
    ring = np.stack([np.cos(a), np.sin(a), np.full(n, h)], 1)
    ridge = noise(ring * [3.4, 3.4, 1.1], 4.4, 1) * 0.5 + np.abs(noise(ring * [3.2, 3.2, 0.8], 9, 2))
    r = 0.262 + 0.02 * np.cos(2 * a + 1) + 0.03 * f + roots * 0.30 * f ** 2.6 + 0.020 * (ridge - 0.4) - 0.016 * (h > TOP - 0.01)
    rows.append(np.stack([MID[0] + r * np.cos(a), MID[1] + r * np.sin(a), np.full(n, h)], 1))
    grown = np.clip(noise(ring, 2.3, 4) * 1.6 + f * 0.9 - 0.35 + 0.5 * (np.sin(a) > 0.2), 0, 1)[:, None]
    c = bark * (0.45 + 1.1 * np.clip(ridge, 0, 1))[:, None]
    tint.append(c * (1 - grown * 0.75) + moss * (0.7 + 0.6 * np.clip(ridge, 0, 1))[:, None] * grown * 0.75)
for k, s in enumerate(np.linspace(0.97, 0.02, 26)):                                    # the cut top, with its years
    ring = rows[35] * [1, 1, 0]
    spot = np.stack([MID[0] + (ring[:, 0] - MID[0]) * s, MID[1] + (ring[:, 1] - MID[1]) * s, np.zeros(n)], 1)
    rows.append(spot + [0, 0, TOP] + np.stack([0 * a, 0 * a, 0.0035 * noise(spot, 22, 6) + 0.0012 * (k % 2)], 1))
    tint.append(pale * (0.75 + 0.35 * (k % 2) + 0.2 * noise(spot, 30, 7))[:, None])
stump = made("stump", np.concatenate(rows), sheet(len(rows), n), None, [painted("bark")], None, None, np.concatenate([np.concatenate(tint).clip(0, 1), np.ones((len(rows) * n, 1))], 1))


def tube(way, radius, n=20, rough=0.0, seed=0, squash=None):
    """A branch along a way, with knots in it."""
    way = np.array(way)
    along = np.gradient(way, axis=0)
    along /= np.linalg.norm(along, axis=1)[:, None]
    side, out = np.array([1.0, 0, 0]), []
    for p, d, r in zip(way, along, radius):
        side = side - d * (side @ d)
        side /= np.linalg.norm(side)
        other, q = np.cross(d, side), np.linspace(0, math.tau, n, endpoint=False)
        out.append(p + (np.cos(q)[:, None] * side + np.sin(q)[:, None] * other) * r)
    v = np.concatenate(out)
    if rough:
        mid = np.repeat(way, n, 0)
        v = mid + (v - mid) * (1 + rough * (noise(v * [1, 1, 0.35], 46, seed) + 0.5 * noise(v * [1, 1, 0.3], 110, seed + 1)))[:, None]
    return v, sheet(len(way), n)


h = np.linspace(0, 1, 90)
way = np.stack([STAFF[0] + 0.010 * np.sin(h * 7) * (1 - np.abs(h - 0.55)) + 0.02 * (h - 0.55), STAFF[1] + 0.012 * np.sin(h * 5 + 1) * np.abs(h - 0.55) * 2, h * 1.62], 1)
way[:, :2] += STAFF - way[np.argmin(abs(way[:, 2] - 0.93)), :2]
turn = np.linspace(0, 4.5, 46)[1:]                                                 # the crook at the top
spiral = 0.095 * (1 - turn / 6.6)
crook = way[-1] + np.stack([0.0 * turn, 0.095 - spiral * np.cos(turn), spiral * np.sin(turn) * 1.15], 1) * [1, -1, 1]
full = np.concatenate([way, crook])
radius = np.concatenate([0.0135 + 0.006 * h + 0.004 * np.exp(-((h - 0.34) / 0.02) ** 2) + 0.005 * np.exp(-((h - 0.79) / 0.025) ** 2), np.linspace(0.0195, 0.006, len(turn))])
v, t = tube(full, radius, 22, 0.16, 11)
worn = np.exp(-((v[:, 2] - 0.93) / 0.09) ** 2)[:, None]                             # where a hand has held it for years
wood = np.array([0.125, 0.075, 0.040]) * (0.75 + 0.5 * noise(v * [1, 1, 0.12], 120, 9))[:, None]
staff = made("staff", v, t, None, [painted("bark")], None, None, np.concatenate([(wood * (1 - worn) + np.array([0.23, 0.14, 0.075]) * worn).clip(0.01, 1), np.ones((len(v), 1))], 1))
tip = crook[-16]
hang = np.array([tip[0], crook[np.argmin(crook[:, 1]), 1] + 0.055, crook[:, 2].min() - 0.035])


def lathe(profile, centre, n=28):
    """A shape turned round an upright line: (radius, height) from bottom to top."""
    q = np.linspace(0, math.tau, n, endpoint=False)
    return np.concatenate([np.stack([centre[0] + r * np.cos(q), centre[1] + r * np.sin(q), np.full(n, centre[2] + z)], 1) for r, z in profile]), sheet(len(profile), n)


# a small lamp, so that an elder can be found at dusk
low = crook[np.argmin(np.abs(crook[:, 1] - crook[:, 1].min()) + np.maximum(0, -(crook[:, 2] - crook[:, 2].mean())) * 0)]
LAMP = np.array([low[0], low[1], low[2] - 0.135])
metal = material("brass", (0.28, 0.17, 0.055), 0.38)
metal.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 0.85
parts = [lathe([(0.001, -0.036), (0.030, -0.036), (0.031, -0.028), (0.024, -0.024), (0.001, -0.024)], LAMP), lathe([(0.027, 0.030), (0.031, 0.033), (0.030, 0.038), (0.014, 0.053), (0.006, 0.056), (0.005, 0.064), (0.001, 0.065)], LAMP)]
for k in range(4):
    c = math.tau * k / 4 + 0.4
    foot = LAMP + [0.0265 * math.cos(c), 0.0265 * math.sin(c), 0]
    parts.append(tube([foot + [0, 0, z] for z in np.linspace(-0.028, 0.034, 4)], [0.0018] * 4, 8))
ring_ = np.linspace(0, math.tau, 25)
parts.append(tube([LAMP + [0.012 * math.cos(c), 0, 0.075 + 0.012 * math.sin(c)] for c in ring_], [0.0014] * 25, 8))
parts.append(tube([LAMP + [0, 0, z] for z in np.linspace(0.086, 0.132, 4)], [0.0012] * 4, 8))
v, t, n0 = [], [], 0
for pv, pt in parts:
    v.append(pv); t.append(pt + n0); n0 += len(pv)
made("lamp", np.concatenate(v), np.concatenate(t), None, [metal])
v, t = lathe([(0.001, -0.022), (0.014, -0.020), (0.0195, -0.006), (0.0195, 0.008), (0.012, 0.022), (0.001, 0.026)], LAMP)
made("flame", v, t, None, [material("flame", (1.0, 0.62, 0.22), 0.5, (1.0, 0.55, 0.16))])

# ---- clothes that were let fall ----
def solid(name, v, t):
    data = bpy.data.meshes.new(name)
    data.from_pydata(v.tolist(), [], t.tolist())
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    c = obj.modifiers.new("solid", "COLLISION")
    obj.collision.thickness_outer, obj.collision.cloth_friction = 0.004, 12
    return obj


SOLIDS = [solid(name + "_solid", skinned(v, w), t) for name, (v, t, w) in WORN.items()]
sv, st = points(stump), triangles(stump)[0]
SOLIDS.append(solid("stump_solid", sv, st))
SOLIDS.append(solid("ground_solid", np.array([[-3, -3, 0], [3, -3, 0], [3, 3, 0], [-3, 3, 0.0]]), np.array([[0, 1, 2], [0, 2, 3]])))


def drop(name, v, t, pinned, frames=90, stiff=8.0, heavy=0.35, quality=8, own=True):
    under = [points(o).round(4).tobytes() for o in SOLIDS]
    known = Path(ROOM[0]) / f"{name}-{hashlib.sha1(b''.join([v.round(4).tobytes(), repr((frames, stiff, heavy, quality, own)).encode(), *under])).hexdigest()[:12]}.npy" if ROOM else None
    if known and known.exists():
        return np.load(known)
    began = time.time()
    data = bpy.data.meshes.new(name)
    data.from_pydata(v.tolist(), [], t.tolist())
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.vertex_groups.new(name="pin").add([int(i) for i in np.flatnonzero(pinned)], 1.0, "REPLACE")
    c = obj.modifiers.new("cloth", "CLOTH")
    s = c.settings
    s.quality, s.mass, s.vertex_group_mass = quality, heavy, "pin"
    s.tension_stiffness = s.compression_stiffness = 20
    s.shear_stiffness, s.bending_stiffness = 8, stiff
    s.tension_damping = s.compression_damping = 12
    s.air_damping = 3
    c.collision_settings.distance_min, c.collision_settings.collision_quality = 0.005, 4
    c.collision_settings.use_self_collision, c.collision_settings.self_distance_min = own, 0.004
    c.point_cache.frame_start, c.point_cache.frame_end = 1, frames
    scene.frame_start, scene.frame_end = 1, frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    shown = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    out = np.empty(len(v) * 3)
    shown.vertices.foreach_get("co", out)
    out = out.reshape(-1, 3)
    print(name, "fell", np.linalg.norm(out - v, axis=1).mean().round(3), "lowest", out[:, 2].min().round(3))
    bpy.data.objects.remove(obj)
    scene.frame_set(1)
    print(f"{time.time() - began:.0f} s", flush=True)
    if known:
        np.save(known, out)
    return out


def hull(p):
    """The corners round some places, seen from above."""
    p = p[np.lexsort((p[:, 1], p[:, 0]))]
    cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    out = []
    for points_ in (p, p[::-1]):
        half = []
        for q in points_:
            while len(half) > 1 and cross(half[-2], half[-1], q) <= 0:
                half.pop()
            half.append(q)
        out += half[:-1]
    return np.array(out)


def round_hull(p, centre, angles, more):
    """How far out the hull is at each angle from a centre, and a little further."""
    c = hull(p) - centre
    a, b = c, np.roll(c, -1, 0)
    out = []
    for q in angles:
        d = np.array([math.cos(q), math.sin(q)])
        den = d[0] * (b - a)[:, 1] - d[1] * (b - a)[:, 0]
        r = (a[:, 0] * (b - a)[:, 1] - a[:, 1] * (b - a)[:, 0]) / np.where(abs(den) < 1e-12, 1e-12, den)
        s = (a[:, 0] * d[1] - a[:, 1] * d[0]) / np.where(abs(den) < 1e-12, 1e-12, den)
        out.append(r[(r > 0) & (s > -1e-9) & (s < 1 + 1e-9)].max(initial=0.05) + more)
    return np.array(out)


body = np.concatenate([points(o) for o in SOLIDS[:2]])
posed_coat = skinned(WORN["coat"][0], WORN["coat"][2])
trunk = WORN["coat"][2][:, [3, 4, 5, 6]].sum(1) < 0.3
legs = points(SOLIDS[1])
LAP = legs[(legs[:, 1] < -0.1)][:, 2].max()
n, q = 132, np.linspace(0, math.tau, 132, endpoint=False)
waist_z = LAP + 0.075
near = posed_coat[trunk & (abs(posed_coat[:, 2] - waist_z) < 0.035)][:, :2]
wc = (near.min(0) + near.max(0)) / 2
lap_c = np.array([0.0, -0.20])
waist_r = round_hull(near, wc, q, 0.014)
waist = np.stack([wc[0] + waist_r * np.cos(q), wc[1] + waist_r * np.sin(q)], 1)
around = np.concatenate([legs[legs[:, 2] > 0.25][:, :2], sv[sv[:, 2] > 0.3][:, :2], near])
edge_r = round_hull(around, lap_c, q, 0.035)
edge = np.stack([lap_c[0] + edge_r * np.cos(q), lap_c[1] + edge_r * np.sin(q)], 1)
start = []
for s in np.linspace(0, 1, 20):
    start.append(np.concatenate([waist * (1 - s) + edge * s, np.full((n, 1), waist_z * (1 - s) ** 2 + (LAP + 0.03) * (1 - (1 - s) ** 2))], 1))
for s in np.linspace(0, 1, 30)[1:]:
    wide = 1 + 0.13 * s + 0.045 * s * np.cos(q * 11 + 1.3 * np.sin(q * 3))
    start.append(np.concatenate([lap_c + (edge - lap_c) * wide[:, None], np.full((n, 1), (LAP + 0.03) * (1 - s) + 0.03 * s)], 1))
v, t = np.concatenate(start), sheet(len(start), n)[:, ::-1]                       # seen from outside
skirt = drop("skirt", v, t, np.arange(len(v)) < n, 80, 3.0)
only = lambda bone: np.eye(len(BONES))[BONES.index(bone)]
SOLIDS.append(solid("skirt_solid", skirt, t))
CLOTH = [("gown", skirt, t, np.tile(only("hips"), (len(skirt), 1)))]

# wide sleeves, each hanging from its forearm
for side, sign in (("L", 1), ("R", -1)):
    b = placed(SIT)
    r, p = b[f"fore_{side}"]
    hand = p + r @ (TAILS[f"fore_{side}"] - HEADS[f"fore_{side}"])
    bend_way = p + (hand - p) * np.linspace(0.02, 0.92, 26)[:, None]                  # from the elbow, so that it moves with one bone
    along = np.linspace(0, 1, 26)
    bend_way[:, 2] -= 0.030 * step(0.35, 1, along)                          # the wide end hangs below the arm
    fell, t_ = tube(bend_way, 0.050 + 0.046 * along ** 1.3, 44)
    mid, low = np.repeat(bend_way, 44, 0), np.repeat(along, 44)
    below = np.clip((mid - fell)[:, 2] / 0.1, 0, 1)
    fell = mid + (fell - mid) * (1 + 0.10 * noise(fell * [1, 1, 1.0], 17, 31) + 0.07 * noise(fell, 38, 32) + 0.05 * low * np.sin(np.tile(np.arange(44), 26) * math.tau * 6 / 44))[:, None]
    fell[:, 2] -= 0.055 * below * low ** 2
    CLOTH.append((f"sleeve_{side}", fell, t_, np.tile(only(f"fore_{side}"), (len(fell), 1))))

# the cloak, open in front
neck = placed(SIT)["head"][1]
n, rows = 120, 58
q = np.linspace(math.radians(-90 + 40), math.radians(270 - 40), n)                      # the front is at -90 degrees
arms = posed_coat[posed_coat[:, 2] > 0.55][:, :2]
seat = np.concatenate([arms, sv[sv[:, 2] > 0.25][:, :2], skirt[skirt[:, 1] > -0.16][:, :2]])
cc = np.array([0.0, 0.0])
neck_c = neck[:2] + [0, 0.02]
back = (1 + np.sin(q)) / 2
neck_r = 0.088 + 0.018 * np.abs(np.cos(q)) + 0.022 * back                                 # the edge is hidden in the roll of the hood
inner = np.stack([neck_c[0] + neck_r * np.cos(q), neck_c[1] + neck_r * np.sin(q)], 1)
outer_r = round_hull(seat, cc, q, 0.06)
outer = np.stack([cc[0] + outer_r * np.cos(q), cc[1] + outer_r * np.sin(q)], 1)
start = []
for s in np.linspace(0, 1, 24):                                                   # out over the shoulders
    start.append(np.concatenate([inner * (1 - s) + outer * s, ((neck[2] + 0.02 + 0.030 * back - 0.035 * (1 - back)) * (1 - s) + (neck[2] - 0.005) * s)[:, None]], 1))
for s in np.linspace(0, 1, rows - 23)[1:]:                                            # and down
    wide = 1 + 0.16 * s + 0.03 * s * np.cos(q * 9 + np.sin(q * 4))
    start.append(np.concatenate([outer * wide[:, None], np.full((n, 1), (neck[2] - 0.005) * (1 - s) + 0.06 * s)], 1))
v, t = np.concatenate(start), sheet(len(start), n, False)[:, ::-1]
for side in "LR":
    SOLIDS.append(solid(f"sleeve_{side}_solid", next(c[1] for c in CLOTH if c[0] == f"sleeve_{side}"), t_))
cloak = drop("cloak", v, t, np.arange(len(v)) < n, 80, 4.0, 0.4, 5, False)
grid = cloak.reshape(-1, n, 3)
for _ in range(3):                                                                # ironed a little
    grid[1:-1, 1:-1] = grid[1:-1, 1:-1] * 0.5 + (grid[:-2, 1:-1] + grid[2:, 1:-1] + grid[1:-1, :-2] + grid[1:-1, 2:]) * 0.125
cloak = grid.reshape(-1, 3)
s = step(0.55, 0.95, cloak[:, 2])[:, None]
CLOTH.append(("cloak", cloak, t, only("hips") * (1 - s) + only("spine") * s))

# a hood lying on the shoulders
q2 = np.linspace(0, math.tau, 96, endpoint=False)
back = (1 + np.sin(q2)) / 2
roll = []
for k in np.linspace(0, math.tau, 17)[:-1]:
    thick = 0.022 + 0.030 * back + 0.004 * np.sin(q2 * 7 + 2 * math.sin(k))
    r = 0.088 + 0.018 * np.abs(np.cos(q2)) + 0.022 * back + thick * math.cos(k) * 0.9
    roll.append(np.stack([neck_c[0] + r * np.cos(q2), neck_c[1] - 0.006 + r * np.sin(q2), neck[2] + 0.02 + 0.030 * back - 0.035 * (1 - back) + thick * math.sin(k) * (0.85 + 0.1 * np.sin(q2 * 5))], 1))
v = np.stack(roll, 0)
v = np.concatenate([v, v[:1]]).reshape(-1, 3)
v += normals(v, sheet(17, 96)) * (0.006 * noise(v, 26, 21) + 0.0035 * noise(v * [1, 1, 2.5], 60, 22))[:, None]
CLOTH.append(("hood", v, sheet(17, 96), np.tile(only("spine"), (len(v), 1))))
# a rope round the waist
q = np.linspace(0, math.tau, 132, endpoint=False)
wide = waist_r + 0.008 - 0.022 * step(0.1, 0.6, np.sin(q))                                  # the cloak hides it behind
way = np.stack([wc[0] + wide * np.cos(q), wc[1] + wide * np.sin(q), waist_z + 0.004 * np.sin(q * 2)], 1)
way = np.concatenate([way, way[:2]])
v, t = tube(way, [0.0095] * len(way), 12)
CLOTH.append(("rope", v, t, np.tile(only("hips") * 0.6 + only("spine") * 0.4, (len(v), 1))))

COLOR = {"gown": (0.20, 0.17, 0.13), "sleeve_L": (0.20, 0.17, 0.13), "sleeve_R": (0.20, 0.17, 0.13), "cloak": (0.06, 0.08, 0.10), "hood": (0.06, 0.08, 0.10), "rope": (0.35, 0.25, 0.12)}
kit = []
for name, v, t, w in CLOTH:
    obj = made(f"{name}_worn", skinned(v, w, back=True), t, w, [material(name.split("_")[0], COLOR[name])])
    kit.append(obj)
    KEPT.remove(obj)
bpy.ops.object.select_all(action="DESELECT")
for obj in kit:
    obj.select_set(True)
bpy.context.view_layer.objects.active = kit[0]
bpy.ops.object.join()
kit[0].name = kit[0].data.name = "elder__kit"
KEPT.append(kit[0])

# ---- away with everything else, and the names that people.js looks for ----
for obj in list(bpy.data.objects):
    if obj not in KEPT and obj is not ARM:
        bpy.data.objects.remove(obj)
for obj in KEPT:
    if obj.name.endswith("2"):
        obj.name = obj.data.name = obj.name[:-1]
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)

# ---- sitting still, and telling ----
S, C, TAU = math.sin, math.cos, math.tau


def sit(p):
    """Breathing, with a slow sway. The hand on the staff stays where it is, because the arm gives way as the back moves."""
    b, pose = S(p * 2), {k: list(v) for k, v in SIT.items()}
    pose["spine"][0] += 0.010 * b
    pose["head"][0] += -0.012 * b + 0.02 * S(p)
    pose["head"][2] += 0.05 * S(p + 0.6)
    for side in "LR":
        pose[f"arm_{side}"][0] -= 0.010 * b
    return pose


def tell(p):
    """The hand leaves the knee and shapes what is being told."""
    pose, up = sit(p), 0.5 + 0.5 * S(p - 1.2)
    lift = 0.55 + 0.45 * up
    pose["arm_L"] = [pose["arm_L"][0] - 0.06 * lift, pose["arm_L"][1] + 0.22 * lift + 0.04 * S(2 * p), pose["arm_L"][2]]
    pose["fore_L"] = [pose["fore_L"][0] - 0.62 * lift - 0.10 * S(3 * p), pose["fore_L"][1] + 0.30 * lift + 0.10 * S(2 * p + 1), pose["fore_L"][2] + 0.10 * S(3 * p + 0.5)]
    pose["spine"][0] += 0.03 * up
    pose["spine"][2] += 0.03 * S(p)
    pose["head"][0] -= 0.03 * up
    return pose


rest = {b.name: b.matrix_local.to_3x3() for b in ARM.data.bones}
for bone in ARM.pose.bones:
    bone.rotation_mode = "QUATERNION"
ARM.animation_data_clear()
ARM.animation_data_create()
for name, frames, pose_at in (("Idle", 240, sit), ("Tell", 180, tell)):
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    ARM.animation_data.action = action
    last = {}
    for frame in range(0, frames + 1, 4):
        pose = pose_at(TAU * frame / frames)
        for bone in ARM.pose.bones:
            turn_ = Euler(pose.get(bone.name, (0, 0, 0))).to_matrix()
            quat = (rest[bone.name].inverted() @ turn_ @ rest[bone.name]).to_quaternion()
            if bone.name in last:
                quat.make_compatible(last[bone.name])
            last[bone.name] = quat.copy()
            bone.rotation_quaternion = quat
            bone.keyframe_insert("rotation_quaternion", frame=frame)
        hips = ARM.pose.bones["hips"]
        hips.location = rest["hips"].inverted() @ Vector((0, 0, SEAT))
        hips.keyframe_insert("location", frame=frame)

bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_morph=True, export_morph_normal=False, export_try_sparse_sk=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_texcoords=False, export_animation_mode="ACTIONS",
                          export_force_sampling=True, export_yup=True, export_apply=False, export_cameras=False, export_lights=False)
print("elder:", {o.name: len(o.data.polygons) for o in KEPT})
