"""Turn MakeHuman's CC0 body into the parts people.py rigs: one mesh, many faces.

    uv run --no-project --with numpy --with meshoptimizer blender/human.py <makehuman/data> human.npz

Twelve bodies (three ancestries, two sexes, two ages) are fitted to one skeleton, so any mix of them can wear
the same clothes and use the same movements. Figures face +Z, Y is up, in metres.
"""
import sys

import meshoptimizer
import numpy as np

DATA, OUT = sys.argv[1].rstrip("/") + "/", sys.argv[2]
IDS = [f"{race}-{sex}-{age}" for race in ("caucasian", "african", "asian") for sex in ("male", "female") for age in ("young", "old")]
FEATURES = {
    "fat": ["head/head-fat-incr"], "thin": ["head/head-fat-decr"], "square": ["head/head-square"], "round": ["head/head-round"],
    "wideNose": ["nose/nose-scale-horiz-incr"], "longNose": ["nose/nose-scale-vert-incr"], "hump": ["nose/nose-hump-incr"], "snub": ["nose/nose-point-up"],
    "wideMouth": ["mouth/mouth-scale-horiz-incr"], "fullLips": ["mouth/mouth-lowerlip-volume-incr", "mouth/mouth-upperlip-volume-incr"],
    "bigEyes": ["eyes/l-eye-scale-incr", "eyes/r-eye-scale-incr"],
}
UNIT = "expression/units/caucasian/"
FACES = {
    "blink": ["eye-left-closure", "eye-right-closure"], "wide": ["eye-left-opened-up", "eye-right-opened-up"], "open": ["mouth-open"], "smile": ["mouth-corner-puller"],
    "pucker": ["mouth-pursing"], "stretch": ["mouth-retraction"], "browsUp": ["eyebrows-left-up", "eyebrows-right-up", "eyebrows-left-inner-up", "eyebrows-right-inner-up"],
    "browsDown": ["eyebrows-left-down", "eyebrows-right-down"],
}
BONES = ["hips", "spine", "head", "arm_L", "fore_L", "arm_R", "fore_R", "leg_L", "shin_L", "leg_R", "shin_R", "foot_L", "foot_R"]


def read_mesh():
    v, groups, name = [], {}, None
    for line in open(DATA + "3dobjs/base.obj"):
        p = line.split()
        if not p:
            continue
        if p[0] == "v":
            v.append([float(x) for x in p[1:4]])
        elif p[0] == "g":
            name = p[1]
        elif p[0] == "f":
            groups.setdefault(name, []).append([int(x.split("/")[0]) - 1 for x in p[1:]])
    return np.array(v), groups


def target(name):
    d = np.zeros_like(BASE)
    for line in open(f"{DATA}targets/{name}.target"):
        if line[0] != "#" and line.strip():
            i, x, y, z = line.split()
            d[int(i)] = float(x), float(y), float(z)
    return d


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


BASE, GROUPS = read_mesh()
used = {k: np.unique(np.concatenate(f)) for k, f in GROUPS.items()}
shapes = {}
for name in IDS:
    _, sex, age = name.split("-")
    shapes[name] = BASE + target(f"macrodetails/{name}") + target(f"macrodetails/universal-{sex}-{age}-averagemuscle-averageweight")
FIRST = shapes[IDS[0]]


def joints(v):
    at = lambda n: v[used["joint-" + n]].mean(0)
    j = {"neck": at("neck"), "waist": at("spine-3"), "pelvis": at("pelvis")}
    for s in "lr":
        for n in ("shoulder", "elbow", "hand", "upper-leg", "knee", "ankle"):
            j[f"{s}-{n}"] = at(f"{s}-{n}")
    return j


def from_line(p, a, b):
    t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(p - a - np.outer(t, b - a), axis=1)


# ---- which bone each point follows ----
J = joints(FIRST)
x, y, z = FIRST.T
W = {b: np.zeros(len(FIRST)) for b in BONES}
w_head = smooth(J["neck"][1] - 0.05, J["neck"][1] + 0.75, y + 0.5 * (z - J["neck"][2]))
w_spine = smooth(J["waist"][1] - 0.7, J["waist"][1] + 0.6, y)
rest = np.ones(len(FIRST))
for s, side, sign in (("l", "L", 1), ("r", "R", -1)):
    a, b, c = (J[f"{s}-{n}"] for n in ("shoulder", "elbow", "hand"))
    u = (b - a) / np.linalg.norm(b - a)
    along = (FIRST - a) @ u
    off = np.minimum(from_line(FIRST, a, b), from_line(FIRST, b, b + (c - b) * 2))
    off = np.where((sign * x > b[0] * sign - 0.4) & (y > 0), 0, off)              # past the elbow it is all arm, thumbs too
    arm = smooth(-0.6, 0.55, along) * (1 - smooth(0.75, 1.25, off)) * (sign * x > 0)
    f = (c - b) / np.linalg.norm(c - b)
    fore = smooth(-0.3, 0.3, (FIRST - b) @ (u + f) / np.linalg.norm(u + f))
    W[f"arm_{side}"], W[f"fore_{side}"] = arm * (1 - fore), arm * fore
    hip, knee, ankle = (J[f"{s}-{n}"] for n in ("upper-leg", "knee", "ankle"))
    leg = (1 - smooth(hip[1] - 0.9, hip[1] + 0.7, y)) * smooth(-0.3, 0.3, sign * x) * (1 - arm)      # fingers hang beside the hips
    shin, foot = 1 - smooth(knee[1] - 0.4, knee[1] + 0.4, y), 1 - smooth(ankle[1] - 0.1, ankle[1] + 0.35, y)
    W[f"leg_{side}"], W[f"shin_{side}"], W[f"foot_{side}"] = leg * (1 - shin), leg * shin * (1 - foot), leg * shin * foot
    rest = rest - arm - leg
rest = np.clip(rest, 0, 1)
W["head"], W["spine"], W["hips"] = rest * w_head, rest * (1 - w_head) * w_spine, rest * (1 - w_head) * (1 - w_spine)
total = sum(W.values())
W = {b: w / total for b, w in W.items()}

# ---- one skeleton, arms down ----
length = lambda a, b: np.linalg.norm(J[a] - J[b])
SK = {"neck": J["neck"] * [0, 1, 1], "waist": J["waist"] * [0, 1, 1]}
for s, side, sign in (("l", "L", 1), ("r", "R", -1)):
    unit = lambda *d: np.array(d) / np.linalg.norm(d)
    SK[f"{s}-shoulder"] = J["l-shoulder"] * [sign, 1, 1]
    SK[f"{s}-elbow"] = SK[f"{s}-shoulder"] + unit(sign * 0.13, -1, -0.02) * length("l-shoulder", "l-elbow")
    SK[f"{s}-hand"] = SK[f"{s}-elbow"] + unit(sign * 0.03, -1, 0.1) * length("l-elbow", "l-hand")
    SK[f"{s}-upper-leg"] = J["l-upper-leg"] * [sign * 0.92, 1, 1]
    SK[f"{s}-knee"] = SK[f"{s}-upper-leg"] + unit(sign * 0.01, -1, 0) * length("l-upper-leg", "l-knee")
    SK[f"{s}-ankle"] = SK[f"{s}-knee"] + unit(0, -1, -0.04) * length("l-knee", "l-ankle")


def turn(a, b):
    """The smallest rotation that takes direction a to b."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), a @ b
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def fit(shape):
    """Move a body from its own joints to the shared skeleton."""
    j, out = joints(shape), np.zeros_like(shape)

    def limb(bone, a, b):
        nonlocal out
        d, e = j[b] - j[a], SK[b] - SK[a]
        u = d / np.linalg.norm(d)
        stretch = np.eye(3) + (np.linalg.norm(e) / np.linalg.norm(d) - 1) * np.outer(u, u)
        out += W[bone][:, None] * ((shape - j[a]) @ (turn(d, e) @ stretch).T + SK[a])
    for s, side in (("l", "L"), ("r", "R")):
        limb(f"arm_{side}", f"{s}-shoulder", f"{s}-elbow"); limb(f"fore_{side}", f"{s}-elbow", f"{s}-hand")
        limb(f"leg_{side}", f"{s}-upper-leg", f"{s}-knee"); limb(f"shin_{side}", f"{s}-knee", f"{s}-ankle")
        out += W[f"foot_{side}"][:, None] * (shape - j[f"{s}-ankle"] + SK[f"{s}-ankle"])
    limb("spine", "waist", "neck")
    hip, HIP = (j["l-upper-leg"] + j["r-upper-leg"]) / 2, (SK["l-upper-leg"] + SK["r-upper-leg"]) / 2
    tall = (SK["waist"][1] - HIP[1]) / (j["waist"][1] - hip[1])
    out += W["hips"][:, None] * ((shape - hip) * [1, tall, 1] + HIP)
    out += W["head"][:, None] * (shape - j["neck"] + SK["neck"])
    return out


posed = {k: fit(s) for k, s in shapes.items()}
floor = posed[IDS[0]][used["helper-tights"]][:, 1].min() - 0.16           # the soles
P0 = posed[IDS[0]]
print("height", (P0[used["body"]][:, 1].max() - floor) / 10)
metres = lambda v: (v - [0, floor, 0]) / 10


def normals(v, tris):
    n = np.zeros_like(v)
    f = np.cross(v[tris[:, 1]] - v[tris[:, 0]], v[tris[:, 2]] - v[tris[:, 0]])
    for k in range(3):
        np.add.at(n, tris[:, k], f)
    return n / np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]


def triangles(quads):
    return np.array([t for q in quads for t in ([q[:3], [q[0], q[2], q[3]]] if len(q) == 4 else [q])])


def simplify(v, tris, count, error=0.05):
    out = np.zeros(tris.size, np.uint32)
    n = meshoptimizer.simplify(out, tris.astype(np.uint32).ravel().copy(), v.astype(np.float32).copy(), target_index_count=count * 3, target_error=error)
    return out[:n].reshape(-1, 3).astype(int)


meshes = {}


def save(name, ids, tris, points, extra=None, material=None, color=None):
    """points(k) gives every vertex of body k; only the ones in use are kept."""
    keep = np.unique(tris)
    at = np.full(tris.max() + 1, -1); at[keep] = np.arange(len(keep))
    base = metres(points(IDS[0]))[keep]
    m = {"v": base, "t": at[tris], "w": np.stack([W[b][ids[keep]] for b in BONES], 1)}
    m["w"][:, BONES.index("shin_L")] += m["w"][:, BONES.index("foot_L")]; m["w"][:, BONES.index("shin_R")] += m["w"][:, BONES.index("foot_R")]
    m["w"] = m["w"][:, :11]
    for k in IDS[1:]:
        m["key:" + k] = metres(points(k))[keep] - base
    for k, d in (extra or {}).items():
        m["key:" + k] = d[ids[keep]] / 10
    if material is not None:
        m["m"] = material
    if color is not None:
        m["c"] = color[ids[keep]]
    meshes.update({f"{name}|{k}": a for k, a in m.items()})
    print(name, len(keep), "points", len(tris), "triangles", len([k for k in m if k.startswith("key:")]), "shapes")


# ---- head and hands ----
everyone = np.arange(len(BASE))
size = lambda names: np.linalg.norm(sum(target(n) for n in names), axis=1)
grade = lambda d, lo, hi: smooth(lo, hi, d / d.max())
lips = grade(size(["mouth/mouth-lowerlip-volume-incr", "mouth/mouth-upperlip-volume-incr"]), 0.12, 0.5)
ears = (np.abs(FIRST[:, 0]) > 0.68) * (np.abs(FIRST[:, 2] - J["neck"][2] - 0.2) < 0.75) * grade(size(["ears/l-ear-scale-incr", "ears/r-ear-scale-incr"]), 0.05, 0.3)
flush = np.maximum.reduce([grade(size(["cheek/l-cheek-volume-incr", "cheek/r-cheek-volume-incr"]), 0.1, 0.9) * 0.8, grade(size(["nose/nose-volume-incr"]), 0.1, 0.8), ears])
color = np.stack([lips, flush, ears, np.ones_like(lips)], 1)

face_of = {"body": 0, "helper-l-eye": 1, "helper-r-eye": 1, "helper-upper-teeth": 2, "helper-lower-teeth": 2, "helper-tongue": 3,
           **{f"helper-{s}-eyelashes-{i}": 4 for s in "lr" for i in (1, 2)}}
neck_line = J["neck"][1] - 1.15
quads, kind = [], []
for group, m in face_of.items():
    for q in GROUPS[group]:
        if m or (min(FIRST[i][1] for i in q) > neck_line and max(abs(FIRST[i][0]) for i in q) < 1.0):
            quads.append(q); kind.append(m)
head = triangles(quads); kind = np.repeat(kind, [len(q) - 2 for q in quads])
extra = {k: sum(target(n) for n in names) for k, names in FEATURES.items()}
extra.update({k: sum(target(UNIT + n) for n in names) for k, names in FACES.items()})
save("face", everyone, head, lambda k: posed[k], extra, kind, color)
skin = simplify(P0, head[kind == 0], 1500)
save("head", everyone, skin, lambda k: posed[k], {k: extra[k] for k in FEATURES}, None, color)

hands = []
for q in GROUPS["body"]:
    for s in "lr":
        a, b = J[f"{s}-elbow"], J[f"{s}-hand"]
        if FIRST[q[0]][0] * (1 if s == "l" else -1) > 2 and min((FIRST[i] - a) @ (b - a) / ((b - a) @ (b - a)) for i in q) > 0.86:
            hands.append(q)
save("hands", everyone, simplify(P0, triangles(hands), 2600, 0.01), lambda k: posed[k])

# ---- clothes: the tights, let out and ironed ----
tights = [q for q in GROUPS["helper-tights"]]
ty = lambda q: np.mean([FIRST[i][1] for i in q])
is_arm = W["arm_L"] + W["fore_L"] + W["arm_R"] + W["fore_R"]
arm_of = lambda q: np.mean([is_arm[i] for i in q])
hem, belt, cuff = J["pelvis"][1] - 0.2, J["waist"][1] + 0.1, J["l-ankle"][1] + 0.25


def garment(name, quads, ease, count, irons=10, lip=0.12):
    tris = triangles(quads)
    ids = np.unique(tris)
    local = np.full(len(BASE), -1); local[ids] = np.arange(len(ids))
    t = local[tris]
    edges = {}
    for q in quads:
        for a, b in zip(q, q[1:] + q[:1]):
            edges[(local[a], local[b])] = 1
    rim = [(a, b) for a, b in edges if (b, a) not in edges]
    rim_points = np.unique(rim) if rim else np.zeros(0, int)
    links = np.array(list(edges)); links = np.unique(np.concatenate([links, links[:, ::-1]]), axis=0)
    degree = np.bincount(links[:, 0], minlength=len(ids))[:, None]
    ring = np.array([p for p in links if p[0] in set(rim_points) and p[1] in set(rim_points)]).reshape(-1, 2)
    inner = {p: len(ids) + i for i, p in enumerate(rim_points)}            # a turned-in edge, so cloth has thickness
    turned = np.array([[t for t in tri] for a, b in rim for tri in ((b, a, inner[a]), (b, inner[a], inner[b]))]).reshape(-1, 3)
    give = ease(FIRST[ids])[:, None]

    def points(k):
        v = posed[k][ids]
        n = normals(v, t)
        v = v + n * give
        for _ in range(irons):
            mean = np.zeros_like(v); np.add.at(mean, links[:, 0], v[links[:, 1]]); mean /= degree
            if len(ring):
                edge, many = np.zeros_like(v), np.bincount(ring[:, 0], minlength=len(ids))[:, None]
                np.add.at(edge, ring[:, 0], v[ring[:, 1]])
                mean = np.where(many > 0, edge / np.maximum(many, 1), mean)
            v = v * 0.5 + mean * 0.5
        return np.concatenate([v, v[rim_points] - n[rim_points] * lip])
    if name in ("coat", "vest", "bib", "apron"):                           # these hang from the hips, and follow a leg only a little
        for b in ("leg_L", "leg_R"):
            W["hips"][ids] += W[b][ids] * 0.6; W[b][ids] *= 0.4
    save(name, np.concatenate([ids, ids[rim_points]]), np.concatenate([simplify(points(IDS[0]), t, count), turned]), points)


drop = lambda p, a, b: 1 - smooth(a, b, p[:, 1])
garment("shoes", [q for q in tights if ty(q) < cuff and arm_of(q) < 0.5], lambda p: 0.1 + 0 * p[:, 1], 700, 5, 0.05)
garment("trousers", [q for q in tights if ty(q) < belt and ty(q) > cuff - 0.45 and arm_of(q) < 0.5], lambda p: 0.08 + 0.16 * drop(p, J["l-knee"][1] - 1, hem), 1300, 12)
collar = lambda q: np.mean([FIRST[i][1] + 0.3 * FIRST[i][2] for i in q]) < J["neck"][1] - 0.12
garment("coat", [q for q in tights if (ty(q) > hem or arm_of(q) > 0.5) and collar(q)], lambda p: 0.2 + 0.14 * drop(p, hem, belt + 0.8), 1900, 22)
across = lambda q: np.mean([abs(FIRST[i][0]) for i in q])
front = lambda q: np.mean([FIRST[i][2] for i in q]) > 0.35
garment("vest", [q for q in tights if belt - 0.9 < ty(q) and arm_of(q) < 0.35 and collar(q)], lambda p: 0.36 + 0 * p[:, 0], 900, 22, 0.16)
garment("bib", [q for q in tights if belt - 1.4 < ty(q) < J["neck"][1] - 1.6 and arm_of(q) < 0.2 and front(q) and across(q) < 1.05], lambda p: 0.42 + 0 * p[:, 0], 400, 14, 0.1)
skirt = GROUPS["helper-skirt"]
garment("apron", [q for q in skirt if ty(q) > -1.9 and front(q)], lambda p: 0.36 + 0 * p[:, 0], 400, 12, 0.1)
garment("robe", skirt, lambda p: 0.36 + 0.25 * drop(p, -7, 1), 900, 12, 0.12)

np.savez_compressed(OUT, skeleton=np.array([list(metres(SK[k])) for k in sorted(SK)]), joints=np.array(sorted(SK)), keys=np.array(IDS[1:] + list(FEATURES) + list(FACES)), **meshes)
