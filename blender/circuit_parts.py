"""Make the electronic parts of the circuit board: assets/parts.json, small meshes with colours, and the edges that glow.

    git clone https://github.com/sin1n24/electronic-parts-3d
    uv run --no-project --with numpy --with fast-simplification python blender/circuit_parts.py electronic-parts-3d

The models are the Electronic Parts 3D Library by sin1's studio (https://sin1.studio/electronic-parts-3d/en/), CC BY 4.0. Those whose
names start with kc_ come from KiCad's library, CC BY-SA 4.0 with its design exception, as converted there. They are thinned out here.

Each part is { size, pal, p, c, i, e }: its width, height and depth as a share of the longest, its colours, and then points,
the colour of each point, triangles and glowing edges, in base64. Points are in 30,000ths of the longest side, with y up and the front to the south.
"""
import base64
import json
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree

import fast_simplification
import numpy as np

CORE = "{http://schemas.microsoft.com/3dmanufacturing/core/2015/02}"
PARTS = """ms1_toggle udb05 tvgp01 pico byj48 pb22e60l picam3 esp32_wroom32e de550 la401vn kc_rj45 hcsr04 mpj8004_3p cr2032 rs2688 matrix8x8
    edlc1f ws2812b usba5075 ecap_zlh_16x25 ss12d01g4 kc_mkds3 abs648 fa130 kc_idc10 kc_srd kc_b3386w kc_dip16 eds104 sc1602b usbc5077 las216h
    xiao_rp2040 ecap_px_6r3x11 re111f kc_dm3at hs30pc030 kc_hdmi_a usbb5075 kc_xt60m dcjack18742""".split()
LIFT = {"las216h", "rs2688", "mpj8004_3p", "cr2032", "fa130", "de550", "byj48"}     # reach below the board, so they are raised until they don't
STAND = {"la401vn", "matrix8x8", "de550", "sc1602b", "picam3", "ws2812b", "cr2032"}     # flat faces, stood up to look at you
LOOSE = {"hs30pc030", "kc_srd"}                # meshes whose faces don't share their edges
BACK = {"kc_rj45", "kc_hdmi_a"}                # face the other way
MOST_TRIANGLES, MOST_EDGES, UNIT = 3000, 900, 30000


def placed(text):
    """A 3MF transform as a matrix."""
    out = np.eye(4)
    if text:
        v = np.array([float(n) for n in text.split()]).reshape(4, 3)
        out[:3, :3], out[:3, 3] = v[:3].T, v[3]
    return out


def read(path):
    """The pieces of a 3MF file, as (colour, points, triangles)."""
    with zipfile.ZipFile(path) as z:
        root = ElementTree.fromstring(z.read(next(n for n in z.namelist() if n.endswith(".model"))))
    colours = {b.get("id"): [c.get("displaycolor")[:7] for c in b] for b in root.iter(CORE + "basematerials")}
    objects, out = {o.get("id"): o for o in root.iter(CORE + "object")}, []

    def walk(o, at):
        mesh = o.find(CORE + "mesh")
        if mesh is not None:
            points = np.array([[float(v.get(k)) for k in "xyz"] for v in mesh.find(CORE + "vertices")]) @ at[:3, :3].T + at[:3, 3]
            groups = {}
            for t in mesh.find(CORE + "triangles"):
                group, index = (t.get("pid"), t.get("p1")) if t.get("pid") else (o.get("pid"), o.get("pindex"))
                groups.setdefault(colours[group][int(index or 0)], []).append([int(t.get(k)) for k in ("v1", "v2", "v3")])
            out.extend((colour, points, np.array(t)) for colour, t in groups.items())
        for c in o.iter(CORE + "component"):
            walk(objects[c.get("objectid")], at @ placed(c.get("transform")))

    for item in root.iter(CORE + "item"):
        walk(objects[item.get("objectid")], placed(item.get("transform")))
    return out


def weld(points, triangles):
    """Join points that lie on each other, so that neighbours share them."""
    points, to = np.unique(np.round(points, 3), axis=0, return_inverse=True)
    t = to.reshape(-1)[triangles]
    return points, t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]


def edges(points, triangles, size, loose):
    """Where the surface turns sharply, as (length of the outline it belongs to, from, to)."""
    normal = np.cross(points[triangles[:, 1]] - points[triangles[:, 0]], points[triangles[:, 2]] - points[triangles[:, 0]])
    long = np.linalg.norm(normal, axis=1)
    triangles, normal = triangles[long > 1e-9], normal[long > 1e-9] / long[long > 1e-9, None]
    faces = {}
    for i, t in enumerate(triangles):
        for a, b in ((0, 1), (1, 2), (2, 0)):
            faces.setdefault((min(t[a], t[b]), max(t[a], t[b])), []).append(i)
    turn = 0.94 if loose else 0.75
    sharp = [e for e, f in faces.items() if (len(f) == 2 and normal[f[0]] @ normal[f[1]] < turn) or (loose and len(f) != 2)]
    above = {}

    def top(a):
        while above.setdefault(a, a) != a:
            above[a] = above[above[a]]
            a = above[a]
        return a

    for a, b in sharp:
        above[top(a)] = top(b)
    outline = {}
    for a, b in sharp:
        outline[top(a)] = outline.get(top(a), 0) + np.linalg.norm(points[a] - points[b])
    return [(outline[top(a)], points[a], points[b]) for a, b in sharp if outline[top(a)] > 0.3 * size and np.linalg.norm(points[a] - points[b]) > 0.004 * size]


def thinned(points, triangles, most):
    """No more than about this many triangles. Models of many small pieces only give way when pressed harder."""
    if len(triangles) <= most:
        return points, triangles
    for press in (3, 5, 7, 9, 12):
        p, t = fast_simplification.simplify(points.astype(np.float32), triangles.astype(np.int32), target_reduction=1 - most / len(triangles), agg=press)
        if len(t) <= most * 1.2:
            break
    return p.astype(float), t


def make(name, source):
    pieces = read(source / ("KiCad/3MF" if name.startswith("kc_") else "3MF") / f"{name}.3mf")
    if name in STAND:
        base = min(p[t.reshape(-1)][:, 2].min() for _, p, t in pieces) if name in LIFT else 0
        pieces = [(c, np.maximum(p - [0, 0, base], [-1e9, -1e9, 0]), t[p[t][:, :, 2].max(1) > base + 1e-3]) for c, p, t in pieces]
        pieces = [(c, np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1), t) for c, p, t in pieces if len(t)]
        low = min(p[t.reshape(-1)][:, 2].min() for _, p, t in pieces)
        pieces = [(c, p - [0, 0, low], t) for c, p, t in pieces]
    every = np.concatenate([p[t.reshape(-1)] for _, p, t in pieces])
    base = every[:, 2].min() if name in LIFT and name not in STAND else 0
    kept = every[every[:, 2] > base - 1e-6]
    low, high = kept.min(0), kept.max(0)
    centre, box, size = np.array([(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, base]), high - low, np.linalg.norm(high - low)
    if name in BACK:
        pieces, centre = [(c, p * [-1, -1, 1], t) for c, p, t in pieces], centre * [-1, -1, 1]
    total, points, colour, triangles, palette, glowing = sum(len(t) for _, _, t in pieces), [], [], [], [], []
    for c, p, t in pieces:
        p, t = weld(p - centre, t)
        t = t[p[t][:, :, 2].max(1) > 1e-3]                       # what is under the board isn't seen
        if not len(t):
            continue
        p[:, 2] = np.maximum(p[:, 2], 0)
        glowing += edges(p, t, size, name in LOOSE)
        used, to = np.unique(t, return_inverse=True)
        p, t = thinned(p[used], to.reshape(-1, 3), max(40, int(len(t) * MOST_TRIANGLES / total)) if total > MOST_TRIANGLES else len(t))
        if c not in palette:
            palette.append(c)
        triangles.append(t + sum(len(q) for q in points))
        points.append(p)
        colour += [palette.index(c)] * len(p)
    glowing = sorted(glowing, key=lambda e: -e[0])[:1500 if name in LOOSE else MOST_EDGES]
    points, triangles = np.concatenate(points), np.concatenate(triangles)
    assert len(points) < 65536 and all(re.fullmatch("#[0-9A-Fa-f]{6}", c) for c in palette), name

    def packed(array, kind):
        return base64.b64encode(np.ascontiguousarray(array).astype(kind).tobytes()).decode()

    def turned(p):
        return np.clip(np.round(np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1) / max(box) * UNIT), -32767, 32767)

    print(f"{name:16}{total:7} triangles, {len(triangles)} kept, {len(glowing)} edges")
    return {"size": [round(float(s / max(box)), 4) for s in (box[0], box[2], box[1])], "pal": palette, "p": packed(turned(points), "<i2"), "c": packed(np.array(colour), "u1"),
            "i": packed(triangles, "<u2"), "e": packed(turned(np.array([[a, b] for _, a, b in glowing]).reshape(-1, 3)), "<i2")}


if __name__ == "__main__":
    parts = {name: make(name, Path(sys.argv[1])) for name in PARTS}
    out = Path(__file__).resolve().parent.parent / "assets" / "parts.json"
    out.write_text(json.dumps(parts, separators=(",", ":")))
    print(f"{out.stat().st_size / 1e6:.1f} MB")
