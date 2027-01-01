"""Sew clothes for the bodies that human.py makes, and let their hands hang.

    uv run --no-project --with numpy blender/tailor.py human.npz dressed.npz

Every piece is cut from the plain coat, trousers or shoes: a part of that surface, lifted off it. A cut is a rule about
places on the first body, in metres with Y up and the front at +Z. As a new point is always a mix of old ones, each piece
fits all the bodies, and everyone in between, without being made again.
"""
import sys

import numpy as np

human = dict(np.load(sys.argv[1]))
BONES = ["hips", "spine", "head", "arm_L", "fore_L", "arm_R", "fore_R", "leg_L", "shin_L", "leg_R", "shin_R"]
BODIES = [str(k) for k in human["keys"] if "coat|key:" + str(k) in human]
AT = dict(zip((str(j) for j in human["joints"]), human["skeleton"]))


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def normals(v, t):
    n = np.zeros_like(v)
    f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for k in range(3):
        np.add.at(n, t[:, k], f)
    return n / np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]


def edges_of(t):
    """Each edge once, and how many triangles share it."""
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), axis=1)
    return np.unique(e, axis=0, return_inverse=True, return_counts=True)


class Cloth:
    """A surface to cut from. mix says how much of each point of the plain garment goes into each point here."""

    def __init__(self, name, finer=0):
        self.name, self.t, self.mix = name, human[f"{name}|t"], np.eye(len(human[f"{name}|v"]))
        for _ in range(finer):
            self._finer()
        self.place = self.mix @ human[f"{name}|v"]
        self.arm = self.mix @ human[f"{name}|w"][:, [3, 4, 5, 6]].sum(1)
        self.shapes = {None: self.place, **{k: self.mix @ (human[f"{name}|v"] + human[f"{name}|key:{k}"]) for k in BODIES}}
        self.out = {k: normals(v, self.t) for k, v in self.shapes.items()}

    def _finer(self):
        """Four triangles for each, rounded as they are split. Edges of the garment stay where they are."""
        e, back, many = edges_of(self.t)
        n, m = len(self.mix), len(self.t)
        a, b, c = back[:m], back[m:2 * m], back[2 * m:]
        half = (self.mix[e[:, 0]] + self.mix[e[:, 1]]) / 2
        far = np.zeros_like(half)
        for side, tip in ((a, 2), (b, 0), (c, 1)):
            np.add.at(far, side, self.mix[self.t[:, tip]])
        inner = many == 2
        half[inner] = half[inner] * 0.75 + far[inner] * 0.125
        near, count = np.zeros_like(self.mix), np.zeros(n)
        for i, j in ((0, 1), (1, 0)):
            np.add.at(near, e[:, i], self.mix[e[:, j]]); np.add.at(count, e[:, i], 1)
        old = self.mix * 0.625 + near / count[:, None] * 0.375
        rim = np.unique(e[many == 1])
        old[rim] = self.mix[rim]
        x, y, z = self.t.T
        self.mix = np.concatenate([old, half])
        self.t = np.concatenate([np.stack(q, 1) for q in ((x, a + n, c + n), (a + n, y, b + n), (c + n, b + n, z), (a + n, b + n, c + n))])

    def cut(self, *rules):
        """What is left where every rule is above zero: triangles, and for each point the two it lies between."""
        t, a, b, u = self.t, np.arange(len(self.mix)), np.arange(len(self.mix)), np.zeros(len(self.mix))
        mix = np.eye(len(self.mix))
        place, arm = self.place, self.arm
        for rule in rules:
            f = rule(*place.T, arm)
            made, left, fresh = {}, [], []

            def between(i, j):
                key = (min(i, j), max(i, j))
                if key not in made:
                    made[key] = len(mix) + len(fresh)
                    s = f[i] / (f[i] - f[j])
                    fresh.append(mix[i] * (1 - s) + mix[j] * s)
                return made[key]
            for tri in t:
                keep = []
                for i, j in zip(tri, np.roll(tri, -1)):
                    if f[i] >= 0:
                        keep.append(i)
                    if (f[i] >= 0) != (f[j] >= 0):
                        keep.append(between(i, j))
                left += [[keep[0], keep[k], keep[k + 1]] for k in range(1, len(keep) - 1)]
            t = np.array(left).reshape(-1, 3)
            if fresh:
                mix = np.concatenate([mix, fresh])
            place, arm = mix @ self.place, mix @ self.arm
        kept = np.unique(t)
        where = np.full(len(mix), -1); where[kept] = np.arange(len(kept))
        return where[t], mix[kept]


def save(name, t, points, weights):
    base = points(None)
    human.update({f"{name}|v": base, f"{name}|t": t, f"{name}|w": weights, **{f"{name}|key:{k}": points(k) - base for k in BODIES}})
    print(name, len(base), "points", len(t), "triangles")


def sew(name, cloth, rules, lift, edge=0.004, move=None):
    """A piece that lies `lift` above the cloth, with its edges turned in so that it looks thick. `move` shifts points of it."""
    t, mix = cloth.cut(*rules)
    place, arm = mix @ cloth.place, mix @ cloth.arm
    high = lift(*place.T, arm) if callable(lift) else np.full(len(place), lift)
    by = np.stack(move(*place.T, arm), 1) if move else 0
    e, back, many = edges_of(t)
    m, rim, strips = len(t), [], []
    for k in range(3):                                   # edges in the direction their triangle goes round
        alone = many[back[k * m:(k + 1) * m]] == 1
        rim += t[alone][:, [k, (k + 1) % 3]].tolist()
    ids = np.unique(rim)
    inner = {p: len(mix) + i for i, p in enumerate(ids)}
    for a, b in rim:
        strips += [[b, a, inner[a]], [b, inner[a], inner[b]]]

    def points(k):
        n = mix @ cloth.out[k]
        n /= np.linalg.norm(n, axis=1)[:, None]
        v = mix @ cloth.shapes[k] + n * high[:, None] + by
        return np.concatenate([v, v[ids] - n[ids] * (high[ids] + edge)[:, None]])
    w = mix @ cloth.mix @ human[f"{cloth.name}|w"]
    save(name, np.concatenate([t, np.array(strips)]), points, np.concatenate([w, w[ids]]))


def loop_at(cloth, near):
    """The open edge of the cloth that passes closest to a place, in order."""
    e, _, many = edges_of(cloth.t)
    follow = {}
    for a, b in e[many == 1]:
        follow.setdefault(a, []).append(b); follow.setdefault(b, []).append(a)
    first = min(follow, key=lambda i: np.linalg.norm(cloth.place[i] - near))
    ring, last = [first], None
    while True:
        on = [q for q in follow[ring[-1]] if q != last]
        last = ring[-1]
        if on[0] == first or len(ring) > len(follow):
            return np.array(ring)
        ring.append(on[0])


def band(name, cloth, ring, rows, finer=1, where=None, lies=()):
    """Rings of cloth above an open edge. A row is (up, out): how far above the edge and how far away from the middle, or a rule that says so for each place.
    The last rows lie on the cloth, at least so far above it as `lies` says."""
    mix = np.eye(len(cloth.mix))[ring]
    mix = np.concatenate([mix * (1 - k / finer) + np.roll(mix, -1, 0) * k / finer for k in range(finer)], 1).reshape(-1, mix.shape[1])
    n, place = len(mix), mix @ cloth.place
    for _ in range(3):
        place = place * 0.5 + (np.roll(place, 1, 0) + np.roll(place, -1, 0)) * 0.25
    there = where(*place.T) if where else np.ones(n, bool)
    rows = [[np.broadcast_to(q, n)[:, None] for q in (row(*place.T) if callable(row) else row)] for row in rows]
    t = np.array([q for r in range(len(rows) - 1) for i in range(n) if there[i] and there[(i + 1) % n] for a, b, c, d in [(r * n + i, r * n + (i + 1) % n, (r + 1) * n + (i + 1) % n, (r + 1) * n + i)] for q in ((a, b, c), (a, c, d))])

    def points(k):
        v = mix @ cloth.shapes[k]
        for _ in range(3 * finer):
            v = v * 0.5 + (np.roll(v, 1, 0) + np.roll(v, -1, 0)) * 0.25
        out = (v - v.mean(0)) * [1, 0, 1]
        out /= np.linalg.norm(out, axis=1)[:, None]
        made = [v + out * o + up * [0, 1, 0] + np.maximum(up, 0) * [0, 0, 0.4] for up, o in rows]
        for r, clear in zip(range(len(rows) - len(lies), len(rows)), lies):
            for _ in range(2):
                near = np.linalg.norm(made[r][:, None] - ground.shapes[k][None], axis=2).argmin(1)
                n_ = ground.out[k][near]
                made[r] = made[r] + n_ * np.maximum(0, clear - ((made[r] - ground.shapes[k][near]) * n_).sum(1))[:, None]
        return np.concatenate(made)
    base = points(None)
    middle = base.mean(0)
    f = np.cross(base[t[:, 1]] - base[t[:, 0]], base[t[:, 2]] - base[t[:, 0]])
    outer = slice(len(t) * 2 // 3 if lies else 0, None if lies else len(t) // 3)        # a fold turns the cloth round, and its fall is what shows
    if ((base[t[outer, 0]] - middle) * f[outer]).sum() < 0:
        t = t[:, ::-1]
    save(name, t, points, np.tile(mix @ cloth.mix @ human[f"{cloth.name}|w"], (len(rows), 1)))


# ---- what the cuts go by ----
def loosen(name, rule):
    """Let a garment out, for every body."""
    plain = Cloth(name)
    give = rule(*plain.place.T, plain.arm)[:, None]
    new = {k: v + plain.out[k] * give for k, v in plain.shapes.items()}
    human[f"{name}|v"] = new[None]
    human.update({f"{name}|key:{k}": new[k] - new[None] for k in BODIES})


loosen("coat", lambda x, y, z, a: a * (0.004 + 0.004 * step(1.3, 1.15, y) + 0.005 * step(0.97, 0.9, y)))
loosen("trousers", lambda x, y, z, a: 0.007 * step(0.85, 0.5, y))
coat, fine, trousers, shoes = Cloth("coat"), Cloth("coat", 1), Cloth("trousers"), Cloth("shoes", 1)
neck = loop_at(coat, AT["neck"])
NECK = np.mean(coat.place[neck] @ [0, 1, 0.3])
CUFF, HEM = min(coat.place[coat.arm > 0.9][:, 1]), min(coat.place[coat.arm < 0.2][:, 1])
print("neck", round(NECK, 3), "cuff", round(CUFF, 3), "hem", round(HEM, 3))
down = lambda y, z: NECK - y - 0.3 * z                   # how far below the edge of the neck
FRONT = 0.03
ground = fine                                            # what collars lie on
above, under = (lambda h: lambda x, y, z, a: y - h), (lambda h: lambda x, y, z, a: h - y)
right, left = (lambda w: lambda x, y, z, a: x - w), (lambda w: lambda x, y, z, a: w - x)        # of the one who looks at them
ahead = lambda x, y, z, a: np.where(z > FRONT, 1, -1)
slit = lambda half: lambda x, y, z, a: np.where(z > FRONT, np.abs(x) - half(y), 0.2)      # open down the front, so wide to each side
body = lambda x, y, z, a: 0.5 - a

# ---- shirts and jumpers ----
band("roll", coat, neck, [(-0.012, 0.004), (0.004, 0.011), (0.022, 0.011), (0.036, 0.005), (0.038, -0.002), (0.02, -0.005)])
band("crew", coat, neck, [(-0.014, 0.003), (-0.004, 0.006), (0.006, 0.005), (0.01, 0.0), (0.0, -0.004)])
band("stand", coat, neck, [(-0.004, 0.0075), (0.012, 0.0072), (0.026, 0.0035), (0.0275, 0.0005), (0.01, -0.002)])


def leaf(x, y, z):
    """How far a shirt collar falls: a finger's width behind, more towards the two points, and nothing where it opens."""
    front = step(0.0, 0.085, z)
    return (0.035 + 0.027 * front) * np.where(z > 0, step(0.0, 0.03, np.abs(x)), 1)


band("collar", coat, neck, [(-0.006, 0.004), (0.016, -0.003), (0.027, -0.007), (0.029, -0.005), (0.026, 0.0), *(lambda x, y, z, k=k, o=o: (0.026 - k * leaf(x, y, z), 0.002 + o * leaf(x, y, z)) for k, o in ((0.35, 0.16), (0.7, 0.3), (1, 0.4), (0.98, 0.34)))], finer=3, lies=(0.011, 0.011, 0.0125, 0.008))
sew("cuffs", coat, [lambda x, y, z, a: np.where(a > 0.5, CUFF + 0.05 - y, -1)], 0.0035, 0.002)
sew("welt", coat, [lambda x, y, z, a: np.where(a < 0.5, HEM + 0.05 - y, -1)], 0.004, 0.003)
sew("pocket", fine, [ahead, right(0.041), left(0.109), under(1.34), lambda x, y, z, a: y - 1.255 - 0.25 * np.abs(x - 0.075)], 0.003, 0.002)
sew("pouch", fine, [lambda x, y, z, a: np.where(z > FRONT, 0.115 - np.abs(x), -1), lambda x, y, z, a: 1.075 - y, lambda x, y, z, a: y - 0.935, lambda x, y, z, a: 0.19 - np.abs(x) - 0.75 * (y - 0.96)], 0.007, 0.004)
sew("garters", fine, [lambda x, y, z, a: a - 0.5, above(1.234), under(1.256)], 0.005, 0.003)

sew("bib", fine, [body, ahead, right(-0.115), left(0.115), above(0.99), under(1.35)], 0.008, 0.003)
sew("straps", fine, [body, lambda x, y, z, a: np.abs(x) - 0.074, lambda x, y, z, a: 0.1 - np.abs(x), above(1.08), lambda x, y, z, a: np.where(z > FRONT, y - 1.335, 1)], 0.0085, 0.003)

curve = lambda y, z: 0.088 + np.where(z > FRONT - 0.01, 0.085 * step(1.3, 1.06, y) ** 1.4, 0)
sew("harness", fine, [body, lambda x, y, z, a: np.abs(x) - curve(y, z) + 0.02, lambda x, y, z, a: curve(y, z) + 0.02 - np.abs(x), above(1.06)], 0.0095, 0.004)

# ---- tucked in, with a belt ----
WAIST = 1.092
sew("tucked", coat, [lambda x, y, z, a: np.maximum(y - WAIST + 0.017, a - 0.5)], lambda x, y, z, a: np.where(a < 0.5, -0.019 * (1 - step(WAIST - 0.017, WAIST + 0.035, y)), 0), 0.001)
sew("slacks", trousers, [lambda x, y, z, a: WAIST - y], 0.002, 0.002)
pleats = Cloth("trousers", 1)
sew("belt", trousers, [above(WAIST - 0.034), under(WAIST)], 0.0095, 0.003)
sew("buckle", pleats, [ahead, right(-0.022), left(0.022), above(WAIST - 0.038), under(WAIST + 0.004)], 0.013, 0.003)

# ---- over them ----
BUTTON = 1.13
opening = lambda y: 0.003 + 0.062 * step(BUTTON, 1.5, y) ** 0.8 + 0.055 * step(BUTTON - 0.06, 0.88, y) ** 1.5
hang = lambda x, y, z, a: (0 * x, -0.045 * step(1.02, 0.89, y) * (a < 0.5), 0 * x)
loose = lambda x, y, z, a: np.where(a > 0.5, 0.0065, 0.011 + 0.008 * step(1.1, 0.9, y))
sleeve = lambda x, y, z, a: np.where(a > 0.5, y - CUFF - 0.014, 1)
sew("jacket", coat, [slit(opening), sleeve], loose, 0.004, hang)
wide = lambda y: 0.05 * step(BUTTON - 0.005, 1.34, y) ** 0.8 - 0.012 * step(1.4, 1.5, y)
notch = lambda x, y, z, a: 1 - 200 * np.maximum(0, 0.006 - np.abs(y - 1.405 + 0.25 * (np.abs(x) - 0.07))) * (np.abs(x) > opening(y) + 0.5 * wide(y))
sew("lapels", fine, [slit(lambda y: opening(y) - 0.002), lambda x, y, z, a: np.where(z > FRONT, opening(y) + wide(y) - np.abs(x), -1), lambda x, y, z, a: y - BUTTON + 0.004, notch], lambda x, y, z, a: 0.0165 + 0 * x, 0.003)
ends = lambda x, y, z: 1 - 0.75 * step(0.03, 0.075, z)
band("nape", coat, neck, [(-0.012, 0.014), (0.008, 0.0165), (0.0165, 0.018), (0.0175, 0.021), lambda x, y, z: (0.012, 0.024), *(lambda x, y, z, k=k: (0.014 - k * ends(x, y, z), 0.027 + 0.2 * k) for k in (0.02, 0.04, 0.05, 0.048))], finer=3, where=lambda x, y, z: np.where(z > 0, np.abs(x) > 0.05, True), lies=(0.02, 0.02, 0.021, 0.012))
sew("flaps", fine, [lambda x, y, z, a: np.where(z > FRONT, 0.045 - np.abs(np.abs(x) - 0.125), -1), body, lambda x, y, z, a: 1.035 - y, lambda x, y, z, a: y - 0.99], 0.0185, 0.004)
vee = lambda y: 0.002 + 0.055 * step(1.24, 1.5, y) + 0.06 * step(1.02, 0.95, y)
sew("waistcoat", coat, [slit(vee), lambda x, y, z, a: 0.42 - a - 1.2 * step(1.3, 1.45, y) * step(0.12, 0.2, np.abs(x)), lambda x, y, z, a: y - 0.965 - 0.05 * (z < FRONT)], 0.0065, 0.003)
knot = lambda y: np.where(y > 1.432, 0.0135 + 0.18 * np.maximum(0, y - 1.44), np.where(y > 1.1, 0.011 + 0.075 * np.maximum(0, 1.43 - y), 0.036 - 0.9 * (1.1 - y)))
sew("tie", fine, [lambda x, y, z, a: np.where(z > FRONT, knot(y) - np.abs(x), -1), lambda x, y, z, a: down(y, z) + 0.002], lambda x, y, z, a: 0.0085 + 0.006 * step(1.425, 1.436, y), 0.003, lambda x, y, z, a: (0 * x, 0.022 * step(1.46, 1.5, y), 0.008 * step(1.46, 1.5, y)))
sew("girdle", coat, [body, above(1.049), under(1.091)], 0.013, 0.006)
sew("clasp", fine, [ahead, right(-0.026), left(0.026), above(1.045), under(1.095)], 0.0175, 0.004)
sew("soles", shoes, [lambda x, y, z, a: 0.032 + 0.012 * step(-0.02, -0.06, z) - y], 0.0045, 0.002)

# ---- a neck that stays inside the clothes ----
for part in ("head", "face"):
    def slim(v):
        return v + ([0, 0, 0.01] - v) * [1, 0, 1] * (0.4 * step(1.495, 1.44, v[:, 1]))[:, None]
    base = human[f"{part}|v"]
    for k in [k for k in human if k.startswith(f"{part}|key:")]:
        human[k] = slim(base + human[k]) - slim(base)
    human[f"{part}|v"] = slim(base)

# ---- hands that hang ----
v, t = human["hands|v"], human["hands|t"]
t = t[(v[t][:, :, 1] > 0.65).all(1)]                     # some points of the legs came along
keep = np.unique(t)
where = np.full(len(v), -1); where[keep] = np.arange(len(keep))
human["hands|t"] = where[t]
for k in [k for k in human if k.startswith("hands|") and k != "hands|t"]:
    human[k] = human[k][keep]
KNUCKLES, FINGERS = 0.803, np.array([[0.018, -0.003, 0.038], [0.035, 0.020, 0.076], [0.055, 0.053, 0.085], [0.080, 0.094, 0.065]])      # depth at the knuckle and at the tip, and length: little finger first
CURL = np.array([0.75, 0.7, 0.6, 0.45])                 # how far each turns in, in radians
first = np.abs(human["hands|v"][:, :1]) * [1, 0, 0] + human["hands|v"] * [0, 1, 1]
below = np.maximum(0, KNUCKLES - first[:, 1])
lines = FINGERS[:, 0] + (FINGERS[:, 1] - FINGERS[:, 0]) * np.minimum(1.1, below[:, None] / FINGERS[:, 2])
finger = np.abs(first[:, 2:] - lines).argmin(1)
ROOT, TIP, REST = np.array([0.208, 0.878, 0.082]), np.array([0.138, 0.822, 0.114]), np.array([0.172, 0.802, 0.098])      # the thumb, now and at rest
u = (TIP - ROOT) / np.linalg.norm(TIP - ROOT)
along = (first - ROOT) @ u
thumb = step(0, 0.035, along) * (1 - step(0.02, 0.032, np.linalg.norm(first - ROOT - np.outer(along, u), axis=1))) * (first[:, 1] > KNUCKLES)


def relaxed(v):
    """A hand at rest: fingers together and curled towards the leg, the thumb beside them."""
    side = np.where(v[:, 0] > 0, 1, -1)
    p = v * np.stack([side, side * side, side * side], 1)
    w = (REST - ROOT) / np.linalg.norm(REST - ROOT)
    axis, c = np.cross(u, w), u @ w
    k = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
    turned = (p - ROOT) @ (np.eye(3) + k + k @ k / (1 + c)).T + ROOT
    p = p + (turned - p) * thumb[:, None]
    thin = (0.24 * step(0.885, 0.93, p[:, 1]))[:, None]
    p = p + ([0.226, 0, 0.043] - p) * [1, 0, 1] * thin              # the wrist goes up the sleeve
    s = np.where(thumb > 0, 0, np.maximum(0, KNUCKLES - p[:, 1]))
    p[:, 2] -= 0.75 * (FINGERS[finger, 1] - FINGERS[finger, 0] - (FINGERS[finger, 0] - 0.05) * -0.25) * np.minimum(1.1, s / FINGERS[finger, 2])
    bend = CURL[finger] / FINGERS[finger, 2]
    a, off, on = bend * s, p[:, 0] - 0.225, s > 0
    p[on, 0] = (0.225 - (1 - np.cos(a)) / bend + off * np.cos(a))[on]
    p[on, 1] = (KNUCKLES - np.sin(a) / bend - off * np.sin(a))[on]
    return p * np.stack([side, side * side, side * side], 1)


base = human["hands|v"]
for k in BODIES:
    human[f"hands|key:{k}"] = relaxed(base + human[f"hands|key:{k}"]) - relaxed(base)
human["hands|v"] = relaxed(base)
print("hands", len(base), "points")

np.savez_compressed(sys.argv[2], **human)
