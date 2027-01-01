// Builds the robots that robot-plan.js describes, out of turned, boxed and bent parts. There is no model file: everything is made here, in metres, facing +z.
// Each part belongs to one bone and never bends, so a whole robot is a single mesh. robots.js moves the bones and paints the surfaces.
import * as THREE from 'three';
import { dice } from './robot-plan.js';

/** What a surface is made of, as robots.js paints it. */
export const PAINT = 0, METAL = 1, RUBBER = 2, GLASS = 3, LIGHT = 4, VOICE = 5, TREAD = 6, JET = 7;
const PI = Math.PI, v3 = (a) => new THREE.Vector3(...a), ALONG = [PI / 2, 0, 0], DARK = ['#23272e', METAL], STEEL = ['#98a1ab', METAL], TYRE = ['#15171b', RUBBER], LENS = ['#05070b', GLASS];

// ---- shapes ----
/** The profile of something turned, with its corners bevelled: [radius, height, normal out, normal up, how far along]. */
function outline(points, round) {
  const legs = points.slice(1).map(([r, y], i) => { const dr = r - points[i][0], dy = y - points[i][1], l = Math.hypot(dr, dy) || 1e-6; return { d: [dr / l, dy / l], n: [dy / l, -dr / l], l }; }), out = [];
  const put = (r, y, n) => { const last = out.at(-1), l = Math.hypot(...n) || 1; out.push([Math.max(0, r), y, n[0] / l, n[1] / l, last ? last[4] + Math.hypot(r - last[0], y - last[1]) : 0]); };
  put(...points[0], legs[0].n);
  for (let i = 1; i < points.length - 1; i++) {
    const [r, y] = points[i], a = legs[i - 1], b = legs[i], mid = [a.n[0] + b.n[0], a.n[1] + b.n[1]];
    if (a.n[0] * b.n[0] + a.n[1] * b.n[1] > 0.84) { put(r, y, mid); continue; }                                          // part of a curve
    const c = Math.min(round, a.l * 0.4, b.l * 0.4);
    put(r - a.d[0] * c, y - a.d[1] * c, a.n); put(r + (b.d[0] - a.d[0]) * c * 0.293, y + (b.d[1] - a.d[1]) * c * 0.293, mid); put(r + b.d[0] * c, y + b.d[1] * c, b.n);
  }
  put(...points.at(-1), legs.at(-1).n); return out;
}
/** Something turned on a lathe, or with `sides`, planed to that many. The profile runs from the bottom to the top. */
export function turned(points, { n = 26, sides = 0, round = 0.008 } = {}) {
  const line = outline(points, round), most = Math.max(...points.map(([r]) => r)), ring = [];
  if (!sides) for (let i = 0; i <= n; i++) { const a = (2 * PI * i) / n; ring.push([Math.sin(a), Math.cos(a), Math.sin(a), Math.cos(a), a]); }
  else {
    for (let i = 0; i < sides; i++) { const at = (k) => [Math.sin((2 * PI * k) / sides), Math.cos((2 * PI * k) / sides)], [a, b, c] = [at(i - 0.5), at(i + 0.5), at(i)]; for (const t of [0.05, 0.95]) ring.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, ...c, (2 * PI * (i - 0.5 + t)) / sides]); }
    ring.push([...ring[0].slice(0, 4), ring[0][4] + 2 * PI]);
  }
  const p = [], q = [], s = [], index = [], m = line.length;
  for (const [x, z, nx, nz, a] of ring) for (const [r, y, out, up, along] of line) { p.push(x * r, y, z * r); q.push(nx * out, up, nz * out); s.push(a * most, along); }
  for (let i = 0; i < ring.length - 1; i++) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = a + m; index.push(a, b, b + 1, a, b + 1, a + 1); }
  return { p, q, s, index };
}
const arc = (r, from, to, n = 7, y = 0, flat = 1) => Array.from({ length: n + 1 }, (_, i) => { const a = from + ((to - from) * i) / n; return [Math.max(0, r * Math.cos(a)), y + r * Math.sin(a) * flat]; });
const ball = (r, n = 18) => turned(arc(r, -PI / 2, PI / 2, 9), { n });
const drum = (r, h, more) => turned([[0, -h / 2], [r, -h / 2], [r, h / 2], [0, h / 2]], more);
/** A box with its edges taken off. `top` is how much narrower it is at the top, across and along. */
export function box(w, h, d, edge = 0.012, top = [1, 1]) {
  const half = [w / 2, h / 2, d / 2], e = Math.min(edge, ...half.map((k) => k * 0.8)), p = [], q = [], s = [], index = [], id = (c, k) => c * 3 + k, sign = (c, k) => ((c >> k) & 1 ? 1 : -1);
  for (let c = 0; c < 8; c++) for (let k = 0; k < 3; k++) {
    const at = [0, 1, 2].map((i) => sign(c, i) * (half[i] - (i === k ? 0 : e))), t = at[1] / h + 0.5; at[0] *= 1 + (top[0] - 1) * t; at[2] *= 1 + (top[1] - 1) * t;
    p.push(...at); q.push(...[0, 1, 2].map((i) => (i === k ? sign(c, k) : 0))); s.push(...(k === 0 ? [at[2], at[1]] : k === 1 ? [at[0], at[2]] : [at[0], at[1]]));
  }
  const at = (i) => v3(p.slice(3 * i, 3 * i + 3)), face = (ids) => { const [a, b, c] = ids.map(at), out = ids.reduce((sum, i) => sum.add(v3(q.slice(3 * i, 3 * i + 3))), new THREE.Vector3()), right = b.sub(a).cross(c.sub(a)).dot(out) > 0, l = right ? ids : [...ids].reverse(); for (let i = 1; i < l.length - 1; i++) index.push(l[0], l[i], l[i + 1]); };
  for (let k = 0; k < 3; k++) { const a = 1 << ((k + 1) % 3), b = 1 << ((k + 2) % 3); for (const on of [0, 1 << k]) face([on, on | a, on | a | b, on | b].map((c) => id(c, k))); for (const c of [0, a, b, a | b]) face([id(c, (k + 1) % 3), id(c | (1 << k), (k + 1) % 3), id(c | (1 << k), (k + 2) % 3), id(c, (k + 2) % 3)]); }
  for (let c = 0; c < 8; c++) face([0, 1, 2].map((k) => id(c, k)));
  return { p, q, s, index };
}
const from3 = (g, long = 1) => { const { position, normal, uv } = g.attributes, s = Array.from(uv.array); for (let i = 0; i < s.length; i += 2) s[i] *= long; return { p: Array.from(position.array), q: Array.from(normal.array), s, index: Array.from(g.index.array) }; };
const hoop = (r, thick, n = 30) => from3(new THREE.TorusGeometry(r, thick, 8, n), 2 * PI * r);
const hose = (points, r = 0.011) => { const line = new THREE.CatmullRomCurve3(points.map(v3)); return from3(new THREE.TubeGeometry(line, 5 * (points.length - 1), r, 7), line.getLength()); };
/** The belt of a track: long, high and wide, lying along z. */
function belt(l, h, w) {
  const r = h / 2, run = l / 2 - r, line = [], p = [], q = [], s = [], index = [];
  for (let i = 0; i <= 10; i++) { const a = PI / 2 - (PI * i) / 10; line.push([run + r * Math.cos(a), r * Math.sin(a), Math.cos(a), Math.sin(a)]); }
  for (let i = 0; i <= 10; i++) { const a = -PI / 2 - (PI * i) / 10; line.push([-run + r * Math.cos(a), r * Math.sin(a), Math.cos(a), Math.sin(a)]); } line.push(line[0]);
  let along = 0; line.forEach(([z, y, nz, ny], i) => { if (i) along += Math.hypot(z - line[i - 1][0], y - line[i - 1][1]); for (const x of [-1, 1]) { p.push((x * w) / 2, y, z); q.push(0, ny, nz); s.push(x, along); } });
  for (let i = 0; i < line.length - 1; i++) { const a = 2 * i; index.push(a, a + 3, a + 1, a, a + 2, a + 3); }
  for (const x of [-1, 1]) { const mid = p.length / 3; p.push((x * w) / 2, 0, 0); q.push(x, 0, 0); s.push(0, 0); for (const [z, y] of line) { p.push((x * w) / 2, y, z); q.push(x, 0, 0); s.push(0, 0); } for (let i = 1; i < line.length; i++) index.push(mid, mid + (x > 0 ? i + 1 : i), mid + (x > 0 ? i : i + 1)); }
  return { p, q, s, index };
}

// ---- putting one together ----
class Maker {
  constructor(plan) { this.plan = plan; this.next = dice(plan.seed + 11); this.bones = [{ name: 'base', parent: null, at: [0, 0, 0] }]; this.parts = []; this.limbs = []; this.wheels = []; this.eyes = []; this.on = 'base'; Object.assign(this, { hover: 0, load: [0, 0.4, 0.35], tall: 1, lean: [0, 0] }); this.shell = [plan.shell, PAINT]; this.trim = [plan.trim, PAINT]; this.glow = [plan.light, LIGHT]; }
  bone(name, parent, at) { this.bones.push({ name, parent, at }); this.on = name; return name; }
  add(shape, [color, kind], at = [0, 0, 0], turn = [0, 0, 0], size = 1, on = this.on) { this.parts.push({ shape, color, kind, on, m: new THREE.Matrix4().compose(v3(at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), typeof size === 'number' ? new THREE.Vector3(size, size, size) : v3(size)) }); return this; }
  /** A round bar between two points. */
  bar(a, b, r, look, { end = r, n = 10, sides = 0 } = {}) { const d = v3(b).sub(v3(a)), l = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); this.parts.push({ shape: turned([[0, 0], [r, 0], [end, l], [0, l]], { n, sides, round: 0.003 }), color: look[0], kind: look[1], on: this.on, m: new THREE.Matrix4().compose(v3(a), q, new THREE.Vector3(1, 1, 1)) }); return this; }
  both(make) { for (const s of [-1, 1]) make(s); }

  /** An eye that looks along +z: a housing, a dark lens, and a light in it on a bone of its own, so that it can blink and look about. */
  eye([x, y, z], r, { deep = 0.03, housing = DARK } = {}) {
    const on = this.on; this.add(turned([[0, 0], [r * 1.3, 0], [r * 1.3, deep], [r * 1.12, deep * 1.2], [r, deep * 0.75], [0, deep * 0.75]], { n: 22, round: r * 0.08 }), housing, [x, y, z], ALONG);
    this.add(turned([[r * 0.99, 0], ...arc(r, 0.3, PI / 2, 5, 0, 0.3)], { n: 22 }), LENS, [x, y, z + deep * 0.72], ALONG);
    const iris = this.bone(`iris${this.eyes.length}`, on, [x, y, z + deep * 0.72 + r * 0.2]); this.add(turned([[0, 0], [r * 0.56, 0], [r * 0.5, r * 0.13], [r * 0.3, r * 0.15], [r * 0.24, r * 0.1], [0, r * 0.1]], { n: 18, round: 0.001 }), this.glow, [0, 0, 0], ALONG);
    this.add(drum(r * 0.1, 0.002, { n: 8 }), ['#ffffff', LIGHT], [r * 0.3, r * 0.32, r * 0.1], ALONG);
    this.eyes.push({ name: iris, r, at: [x, y, z + deep], on }); this.on = on; return this;
  }
  /** Five little bars that light up with the voice. */
  voice([x, y, z], wide = 0.07, high = 0.022, turn = [0, 0, 0]) { this.add(box(wide * 1.25, high * 1.7, 0.012, 0.004), DARK, [x, y, z], turn); const q = new THREE.Euler(...turn); for (let i = 0; i < 5; i++) { const at = new THREE.Vector3(((i - 2) * wide) / 5, 0, 0.0065).applyEuler(q); this.add(box(wide * 0.11, high, 0.004, 0.001), [this.plan.light, VOICE], [x + at.x, y + at.y, z + at.z], turn); } return this; }
  /** Something on the outside of the body, `out` from its middle towards `a`. */
  fit(kind, a, y, out, w = 0.1, h = 0.08) {
    const s = Math.sin(a), c = Math.cos(a), at = (x, up, by) => [s * (out + by) + c * x, y + up, c * (out + by) - s * x], turn = [0, a, 0], face = [PI / 2, 0, 0], q = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...face)))), flat = [q.x, q.y, q.z];
    if (kind === 'vent') { this.add(box(w, h, 0.02, 0.006), DARK, at(0, 0, 0), turn); const n = Math.max(3, Math.round(h / 0.02)); for (let i = 0; i < n; i++) this.add(box(w * 0.86, (h / n) * 0.42, 0.014, 0.002), STEEL, at(0, ((i + 0.5) / n - 0.5) * h * 0.9, 0.008), [0.45, a, 0]); } else if (kind === 'hatch') { this.add(box(w, h, 0.016, 0.005), this.trim, at(0, 0, 0), turn); this.add(box(w * 0.28, 0.009, 0.012, 0.003), STEEL, at(w * 0.24, 0, 0.011), turn); } else if (kind === 'plate') this.add(box(w, h, 0.014, 0.005), this.shell, at(0, 0, 0), turn);
    else if (kind === 'port') { this.add(turned([[0, 0], [h * 0.5, 0], [h * 0.5, 0.018], [h * 0.36, 0.018], [h * 0.34, 0.006], [0, 0.006]], { n: 16, round: 0.002 }), STEEL, at(0, 0, -0.004), flat); this.add(drum(h * 0.14, 0.01, { n: 10 }), DARK, at(0, 0, 0.006), flat); } else if (kind === 'lamps') { this.add(box(w, 0.03, 0.014, 0.004), DARK, at(0, 0, 0), turn); ['#ff5a4a', '#ffc04a', '#63f0a0'].forEach((color, i) => this.add(drum(0.0075, 0.008, { n: 10 }), [color, LIGHT], at((i - 1) * w * 0.3, 0, 0.009), flat)); }
    return this;
  }
  /** A number painted on, as on any machine that is one of many. */
  paint(number, [x, y, z], high, a = 0) {
    const on = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'], w = high * 0.5, t = high * 0.14, c = Math.cos(a), s = Math.sin(a), segs = { a: [0, 1, 1], b: [1, 0.5, 0], c: [1, -0.5, 0], d: [0, -1, 1], e: [-1, -0.5, 0], f: [-1, 0.5, 0], g: [0, 0, 1] };
    String(number).padStart(2, '0').split('').forEach((digit, i) => { for (const k of on[digit]) { const [dx, dy, flat] = segs[k], across = (i - 0.5) * high * 0.78 + (dx * w) / 2; this.add(box(flat ? w + t : t, flat ? t : high / 2, 0.003, 0.0006), this.trim, [x + across * c, y + (dy * high) / 2, z - across * s], [0, a, 0]); } }); return this;
  }

  /** An arm or a leg of two parts. robots.js puts its end where it has to be and bends it on the way. */
  limb(key, { on = 'body', at, upper, lower, pole, rest, kind, thick = 0.022, end, phase = 0, side = 1, bellows = false }) {
    const was = this.on;
    if (bellows) {                                                       // rubber rings round a rod, as arms were once made
      const rings = (long, from, to) => { const n = Math.round(long / 0.034); for (let i = 0; i < n; i++) this.add(hoop(thick * (from + ((to - from) * i) / n), thick * 0.42, 18), i % 2 ? TYRE : ['#2b2e33', RUBBER], [0, -((i + 0.5) * long) / n, 0], ALONG); this.bar([0, 0, 0], [0, -long, 0], thick * 0.9, TYRE); };
      this.bone(`${key}1`, null, at); this.add(ball(thick * 1.9, 16), this.trim); rings(upper, 1.45, 1.3); this.bone(`${key}2`, null, at); this.add(ball(thick * 1.5, 14), TYRE); rings(lower * 0.72, 1.3, 1.1); this.add(turned([[0, -lower], [thick * 1.5, -lower], [thick * 1.9, -lower * 0.72], [0, -lower * 0.7]], { n: 18, round: 0.004 }), this.shell);
      this.bone(`${key}3`, null, at); end?.(); this.limbs.push({ key, on, at, upper, lower, pole, rest, kind, phase, side }); this.on = was; return this;
    }
    this.bone(`${key}1`, null, at); this.add(ball(thick * 1.7, 14), DARK); this.bar([0, -thick, 0], [0, -upper, 0], thick * 0.72, STEEL); this.add(box(thick * 2.1, upper * 0.62, thick * 2.3, thick * 0.5, [1.15, 1.15]), this.shell, [0, -upper * 0.5, 0]); this.bar([0, -upper * 0.15, -thick * 1.5], [0, -upper * 0.92, -thick * 1.1], thick * 0.3, DARK, { n: 7 });
    this.bone(`${key}2`, null, at); this.add(drum(thick * 1.35, thick * 2.7, { n: 16, round: 0.003 }), DARK, [0, 0, 0], [0, 0, PI / 2]); this.add(drum(thick * 0.7, thick * 3.1, { n: 12, round: 0.002 }), this.trim, [0, 0, 0], [0, 0, PI / 2]); this.bar([0, 0, 0], [0, -lower, 0], thick * 0.62, STEEL); this.add(box(thick * 1.7, lower * 0.5, thick * 1.9, thick * 0.4, [1.2, 1.2]), kind === 'leg' ? this.shell : this.trim, [0, -lower * 0.48, 0]);
    this.bone(`${key}3`, null, at); end?.(); this.limbs.push({ key, on, at, upper, lower, pole, rest, kind, phase, side }); this.on = was; return this;
  }
  /** Two fingers and a thumb at the end of an arm, or a tool with a light at its tip. */
  hand(tool) {
    this.add(drum(0.026, 0.03, { n: 14, round: 0.004 }), DARK);
    if (tool) { this.bar([0, -0.01, 0], [0, -0.07, 0], 0.013, STEEL, { end: 0.005 }); this.add(ball(0.006, 8), this.glow, [0, -0.074, 0]); return; }
    for (const a of [0, 2.1, -2.1]) { const s = Math.sin(a), c = Math.cos(a); this.bar([s * 0.018, -0.012, c * 0.018], [s * 0.036, -0.045, c * 0.036], 0.0075, STEEL, { n: 7 }); this.bar([s * 0.036, -0.043, c * 0.036], [s * 0.017, -0.085, c * 0.017], 0.007, DARK, { end: 0.004, n: 7 }); }
  }
  arms(list, { upper, lower, thick = 0.018, low = 0.26, old = false }) {
    list.slice(0, this.plan.arms).forEach(([x, y, z], i) => { const side = Math.sign(x) || 1, tool = i === 1 || i === 2; this.limb(`arm${i}`, { at: [x, y, z], upper, lower, thick, kind: 'arm', side, pole: [side * 0.55, -0.3, -1], rest: [x + side * 0.05, y - low - 0.05 * (i > 1), z + 0.16 + 0.06 * (i > 1)], phase: i * 0.37, bellows: old, end: () => (old ? this.claw() : this.hand(tool)) }); });
  }
  /** A pincer, red inside, that could pick up an egg or a boulder. */
  claw() { this.add(drum(0.04, 0.03, { n: 18, round: 0.005 }), STEEL); this.both((s) => { for (const [a, b, r] of [[[s * 0.02, -0.01, 0], [s * 0.062, -0.05, 0], 0.014], [[s * 0.062, -0.045, 0], [s * 0.052, -0.1, 0], 0.014], [[s * 0.052, -0.095, 0], [s * 0.012, -0.135, 0], 0.013]]) this.bar(a, b, r, this.trim, { n: 8 }); this.add(ball(0.016, 10), DARK, [s * 0.062, -0.048, 0]); }); }
  /** A reel of tape behind a window. What an old machine remembers is on it. */
  reel(name, [x, y, z], r) { const on = this.on; this.bone(name, on, [x, y, z]); this.add(drum(r * 0.72, 0.006, { n: 28 }), ['#3b2a20', RUBBER], [0, 0, 0], ALONG); this.add(hoop(r, r * 0.07, 32), STEEL, [0, 0, 0.004]); this.add(drum(r * 0.24, 0.014, { n: 18 }), this.trim, [0, 0, 0.004], ALONG); for (let i = 0; i < 3; i++) { const a = (i * 2 * PI) / 3; this.bar([Math.sin(a) * r * 0.2, Math.cos(a) * r * 0.2, 0.006], [Math.sin(a) * r, Math.cos(a) * r, 0.006], r * 0.09, STEEL, { n: 6 }); } this.on = on; return this; }
  /** What a robot without arms carries things on. */
  fork(y, z) { this.both((s) => { this.bar([s * 0.08, y, z - 0.1], [s * 0.08, y, z + 0.14], 0.011, STEEL); this.add(box(0.03, 0.012, 0.2, 0.004), DARK, [s * 0.08, y + 0.012, z + 0.06]); }); }
  /** The jet that holds up what doesn't touch the ground. */
  jet(y, r) { this.add(turned([[r * 0.5, 0], [r, -0.05], [r * 0.9, -0.055], [r * 0.45, -0.01]], { n: 24, round: 0.003 }), DARK, [0, y, 0]); this.add(drum(r * 0.72, 0.006, { n: 24 }), [this.plan.light, JET], [0, y - 0.022, 0]); return this; }
}

// ---- heads: each sits on its neck and says where its eyes are ----
const HEAD = {
  dome(m) {
    m.add(turned([[0, -0.03], [0.16, -0.03], [0.16, 0], [0.19, 0], [0.195, 0.045], [0.185, 0.05], ...arc(0.185, 0.02, PI / 2, 9, 0.05, 0.92)], { n: 32 }), m.shell); m.add(hoop(0.193, 0.006, 36), DARK, [0, 0.048, 0], ALONG);
    m.add(turned(arc(0.19, 1.02, PI / 2, 4, 0.05, 0.92), { n: 26 }), m.trim); m.add(box(0.1, 0.11, 0.09, 0.02), m.trim, [0, 0.115, 0.135], [-0.12, 0, 0]);
    m.eye([0, 0.118, 0.172], 0.038); m.add(drum(0.014, 0.02, { n: 12 }), DARK, [0.095, 0.09, 0.158], [PI / 2, 0.5, 0]); m.add(drum(0.008, 0.024, { n: 10 }), m.glow, [0.095, 0.09, 0.158], [PI / 2, 0.5, 0]);
    m.voice([0, 0.022, 0.193], 0.075, 0.018); return { eye: [0, 0.11, 0.15], top: 0.23, tall: 0.36, wide: 0.46 };
  },
  saucer(m) {
    m.add(turned([[0, -0.03], [0.06, -0.03], [0.06, 0], [0.095, 0.01], [0.095, 0.115], [0, 0.115]], { n: 26 }), m.trim); m.add(turned([[0, 0.1], [0.215, 0.108], [0.235, 0.118], [0.235, 0.13], [0.14, 0.165], [0.06, 0.182], [0, 0.184]], { n: 36, round: 0.005 }), m.shell);
    m.add(hoop(0.234, 0.007, 40), STEEL, [0, 0.124, 0], ALONG); m.add(turned([[0, 0.18], [0.035, 0.18], [0.03, 0.2], [0, 0.205]], { n: 16 }), DARK); m.eye([0, 0.062, 0.085], 0.034); m.voice([0, 0.016, 0.097], 0.055, 0.014); return { eye: [0, 0.07, 0.1], top: 0.2, tall: 0.34, wide: 0.52 };
  },
  visor(m) {
    m.add(turned([[0, -0.03], [0.055, -0.03], [0.05, 0.03], [0, 0.03]], { n: 18 }), DARK); m.add(box(0.29, 0.2, 0.22, 0.034, [0.9, 0.9]), m.shell, [0, 0.115, 0]); m.add(box(0.245, 0.1, 0.03, 0.014), LENS, [0, 0.128, 0.098], [-0.05, 0, 0]);
    m.add(box(0.27, 0.014, 0.06, 0.005), m.trim, [0, 0.186, 0.082]); m.both((s) => { m.add(turned([[0, 0], [0.05, 0], [0.045, 0.022], [0.02, 0.028], [0, 0.028]], { n: 20, round: 0.004 }), m.trim, [s * 0.138, 0.12, 0], [0, 0, (-s * PI) / 2]); const on = m.on, name = m.bone(`iris${m.eyes.length}`, on, [s * 0.055, 0.13, 0.1145]); m.add(box(0.034, 0.05, 0.005, 0.002), m.glow); m.eyes.push({ name, r: 0.03, at: [s * 0.055, 0.13, 0.11], on }); m.on = on; });
    m.voice([0, 0.045, 0.108], 0.085, 0.018); return { eye: [0, 0.12, 0.11], top: 0.215, tall: 0.34, wide: 0.42 };
  },
  twin(m) {
    m.add(turned([[0, -0.03], [0.045, -0.03], [0.035, 0.05], [0, 0.05]], { n: 16 }), DARK); m.add(box(0.1, 0.06, 0.1, 0.014), m.trim, [0, 0.085, 0]);
    m.both((s) => { m.add(turned([[0, -0.08], [0.05, -0.08], [0.064, -0.05], [0.064, 0.055], [0, 0.055]], { n: 24, round: 0.006 }), m.shell, [s * 0.078, 0.105, 0.01], ALONG); m.add(hoop(0.065, 0.005, 26), m.trim, [s * 0.078, 0.105, 0.03]); m.eye([s * 0.078, 0.105, 0.062], 0.043, { deep: 0.034 }); m.add(box(0.09, 0.008, 0.05, 0.003), STEEL, [s * 0.078, 0.165, 0.085], [0.12, 0, s * 0.12]); });
    m.voice([0, 0.058, 0.053], 0.05, 0.014); return { eye: [0, 0.1, 0.1], top: 0.18, tall: 0.3, wide: 0.4 };
  },
  lens(m) {
    m.add(turned([[0, -0.03], [0.05, -0.03], [0.045, 0.03], [0, 0.03]], { n: 16 }), DARK); m.add(turned([[0, -0.13], [0.06, -0.13], [0.095, -0.1], [0.095, 0.02], [0.105, 0.03], [0.105, 0.085], [0, 0.085]], { n: 28, round: 0.007 }), m.shell, [0, 0.115, 0], ALONG);
    m.add(turned([[0.096, -0.03], [0.1, -0.03], [0.1, 0], [0.096, 0]], { n: 28, round: 0.002 }), m.trim, [0, 0.115, 0], ALONG); m.eye([0, 0.115, 0.082], 0.062, { deep: 0.036 }); m.both((s) => m.add(box(0.018, 0.07, 0.12, 0.006), DARK, [s * 0.106, 0.115, -0.03])); m.add(box(0.13, 0.016, 0.08, 0.006), m.trim, [0, 0.222, 0.06], [0.1, 0, 0]);
    m.add(box(0.1, 0.045, 0.09, 0.01), m.trim, [0, 0.018, 0.045]); m.voice([0, 0.018, 0.092], 0.06, 0.015); return { eye: [0, 0.105, 0.11], top: 0.23, tall: 0.34, wide: 0.38 };
  },
  turret(m) {
    m.add(turned([[0, -0.03], [0.13, -0.03], [0.13, 0], [0, 0]], { n: 24 }), DARK); m.add(turned([[0, 0], [0.185, 0], [0.19, 0.1], [0.15, 0.15], [0, 0.155]], { sides: 8, round: 0.01 }), m.shell); m.add(turned([[0, 0.15], [0.09, 0.15], [0.085, 0.172], [0, 0.175]], { sides: 8, round: 0.005 }), m.trim);
    m.add(box(0.135, 0.06, 0.02, 0.008), DARK, [0, 0.07, 0.172]); m.both((s) => m.eye([s * 0.04, 0.072, 0.168], 0.024, { deep: 0.024 })); m.add(drum(0.008, 0.01, { n: 10 }), ['#ff5a4a', LIGHT], [0, 0.072, 0.182], ALONG); m.both((s) => m.fit('vent', s * 1.571, 0.055, 0.172, 0.08, 0.05)); m.voice([0, 0.022, 0.177], 0.085, 0.014); return { eye: [0, 0.07, 0.16], top: 0.17, tall: 0.32, wide: 0.44 };
  },
  dial(m) {
    m.add(turned([[0, -0.03], [0.05, -0.03], [0.04, 0.04], [0, 0.04]], { n: 16 }), DARK); m.add(turned([[0, -0.05], [0.17, -0.05], [0.19, -0.03], [0.19, 0.03], [0.172, 0.045], [0.165, 0.03], [0, 0.03]], { n: 40 }), m.shell, [0, 0.215, 0], ALONG); m.add(drum(0.166, 0.006, { n: 40 }), LENS, [0, 0.215, 0.032], ALONG);
    for (let i = 0; i < 12; i++) { const a = (i * PI) / 6; m.add(box(0.007, i % 3 ? 0.014 : 0.026, 0.003, 0.001), m.glow, [Math.sin(a) * 0.143, 0.215 + Math.cos(a) * 0.143, 0.037], [0, 0, -a]); }
    const on = m.on; m.both((s) => { m.on = on; m.eye([s * 0.055, 0.245, 0.028], 0.026, { deep: 0.018 }); }); m.bone('hour', on, [0, 0.215, 0.05]); m.add(box(0.012, 0.075, 0.004, 0.001), m.trim, [0, 0.03, 0]); m.bone('minute', on, [0, 0.215, 0.056]); m.add(box(0.008, 0.115, 0.004, 0.001), ['#f4efe2', PAINT], [0, 0.048, 0]); m.add(drum(0.011, 0.008, { n: 12 }), STEEL, [0, 0, 0], ALONG); m.on = on;
    m.voice([0, 0.14, 0.036], 0.07, 0.016); m.both((s) => m.add(ball(0.05, 16), m.trim, [s * 0.1, 0.405, -0.01], [0, 0, 0], [1, 0.62, 1])); m.bar([0, 0.4, -0.01], [0, 0.45, -0.01], 0.01, STEEL); return { eye: [0, 0.2, 0.06], top: 0.45, tall: 0.58, wide: 0.5 };
  },
  bubble(m) {
    m.add(turned([[0, -0.05], [0.13, -0.05], [0.19, -0.03], [0.2, 0], [0.2, 0.03], [0.17, 0.045], [0, 0.045]], { n: 34, round: 0.006 }), m.trim); m.add(hoop(0.196, 0.009, 36), STEEL, [0, 0.035, 0], ALONG); for (let i = 0; i < 12; i++) { const a = (i * PI) / 6 + 0.26; m.add(ball(0.009, 8), STEEL, [Math.sin(a) * 0.2, 0.008, Math.cos(a) * 0.2]); }
    m.add(turned([[0, 0.04], [0.07, 0.04], [0.055, 0.1], [0.05, 0.12], [0, 0.12]], { n: 20 }), DARK); m.add(box(0.2, 0.075, 0.085, 0.02, [0.92, 0.9]), m.shell, [0, 0.15, 0.03]); m.both((s) => { m.eye([s * 0.05, 0.155, 0.068], 0.034, { deep: 0.03, housing: STEEL }); m.add(box(0.075, 0.016, 0.03, 0.005), ['#b4b1a9', RUBBER], [s * 0.052, 0.208, 0.088], [0.1, 0, -s * 0.22]); });
    for (const [x, y, z, r, color] of [[-0.06, 0.235, -0.02, 0.022, '#ff7a4a'], [0.06, 0.235, -0.02, 0.022, '#ff7a4a'], [0, 0.25, -0.035, 0.028, '#ffd27a'], [-0.1, 0.16, -0.05, 0.016, '#63f0a0'], [0.1, 0.16, -0.05, 0.016, '#63f0a0']]) { m.bar([x * 0.6, 0.11, z], [x, y - r, z], 0.006, STEEL, { n: 6 }); m.add(ball(r, 14), [color, LIGHT], [x, y, z]); }
    const on = m.on; m.bone('spinner', on, [0, 0.315, 0]); m.add(hoop(0.06, 0.005, 26), m.trim, [0, 0, 0], [0.5, 0, 0]); m.add(hoop(0.045, 0.004, 24), STEEL, [0, 0, 0], [PI / 2, 0.6, 0]); m.add(ball(0.014, 10), m.glow); m.on = on;
    // The beard is white flex, let down over the front.
    for (let i = 0; i < 25; i++) { const a = -0.95 + (1.9 * i) / 24, side = Math.sin(a), out = 0.185 + 0.02 * m.next(), long = 0.43 * (1 - 0.62 * Math.abs(a / 0.95) ** 1.5) * (0.85 + 0.3 * m.next()), sway = 0.02 * (m.next() - 0.5); m.add(hose([[side * 0.185, 0.012, Math.cos(a) * 0.185], [side * out * 1.08, -0.05, Math.cos(a) * out * 1.14], [side * out * 0.8 + sway, -0.05 - long * 0.55, Math.cos(a) * 0.06 + 0.185], [side * out * 0.42 + sway, -0.05 - long, Math.cos(a) * 0.05 + 0.16]], 0.0085), [i % 3 ? '#b4b1a9' : '#96938c', RUBBER]); }
    m.voice([0, 0.088, 0.062], 0.08, 0.018); m.add(box(0.05, 0.03, 0.04, 0.006), DARK, [0, 0.09, 0.04]); m.glass = [{ r: 0.187, at: [0, 0.13, 0], low: -0.09 }]; m.bar([0, 0.3, 0], [0, 0.345, 0], 0.012, STEEL);
    return { eye: [0, 0.14, 0.1], top: 0.35, tall: 0.5, wide: 0.5 };
  },
  tin(m) {
    m.add(turned([[0, -0.06], [0.075, -0.06], [0.075, 0], [0, 0]], { n: 22 }), TYRE); m.add(box(0.33, 0.27, 0.26, 0.022), m.shell, [0, 0.14, 0]); m.add(box(0.345, 0.025, 0.275, 0.008), m.trim, [0, 0.27, 0]); m.add(box(0.345, 0.025, 0.275, 0.008), m.trim, [0, 0.015, 0]); for (const x of [-0.145, 0.145]) for (const y of [0.05, 0.235]) m.add(ball(0.009, 8), STEEL, [x, y, 0.13]);
    m.both((s) => { m.add(turned([[0, 0], [0.066, 0], [0.066, 0.012], [0.052, 0.02], [0, 0.02]], { n: 26, round: 0.004 }), m.trim, [s * 0.075, 0.172, 0.126], ALONG); m.eye([s * 0.075, 0.172, 0.14], 0.04, { deep: 0.018, housing: STEEL }); m.add(box(0.11, 0.02, 0.035, 0.006), ['#b4b1a9', RUBBER], [s * 0.08, 0.236, 0.148], [0.15, 0, -s * 0.2]);
      m.add(turned([[0, 0], [0.055, 0], [0.05, 0.03], [0.03, 0.045], [0, 0.045]], { n: 20, round: 0.004 }), m.trim, [s * 0.165, 0.15, 0], [0, 0, (-s * PI) / 2]); m.add(hose(Array.from({ length: 22 }, (_, i) => [s * (0.215 + 0.013 * Math.cos(i * 1.3)), 0.155 + i * 0.009, 0.013 * Math.sin(i * 1.3)]), 0.0042), STEEL); m.add(ball(0.019, 12), m.glow, [s * 0.215, 0.36, 0]); });
    m.add(box(0.19, 0.055, 0.014, 0.005), DARK, [0, 0.07, 0.128]); m.voice([0, 0.07, 0.136], 0.15, 0.032); m.add(turned([[0, 0], [0.01, 0], [0.032, 0.03], [0, 0.034]], { n: 12 }), m.trim, [0, 0.12, 0.13], ALONG);
    m.add(turned([[0, 0.28], [0.07, 0.28], [0.06, 0.3], [0, 0.3]], { n: 22 }), DARK); m.add(turned([[0, 0.3], [0.04, 0.3], [0.048, 0.33], [0.03, 0.365], [0, 0.375]], { n: 18 }), m.glow); return { eye: [0, 0.15, 0.13], top: 0.38, tall: 0.5, wide: 0.56 };
  },
};

// ---- frames: each says where the head, arms and load go ----
const leg = (m, key, x, z, h, more = {}) => m.limb(key, { kind: 'leg', at: [x, 0, z], upper: h * 0.56, lower: h * 0.56, thick: 0.028, pole: [0, 0, 1], rest: [x * 1.15, 0.05, z], side: Math.sign(x), end: () => { m.add(box(0.12, 0.045, 0.2, 0.014, [0.82, 0.82]), m.trim, [0, -0.024, 0.03]); m.add(box(0.126, 0.014, 0.21, 0.004), TYRE, [0, -0.043, 0.03]); m.add(ball(0.03, 12), DARK); }, ...more });
const FRAME = {
  barrel(m) {
    m.bone('body', 'base', [0, 0.17, 0]); const sides = m.plan.two ? 10 : 0; m.add(turned([[0, 0], [0.15, 0], [0.205, 0.05], [0.205, 0.17], [0.198, 0.176], [0.198, 0.19], [0.205, 0.196], [0.205, 0.43], [0.17, 0.46], [0, 0.46]], { n: 32, sides }), m.shell); m.add(turned([[0.206, 0.34], [0.211, 0.345], [0.211, 0.395], [0.206, 0.4]], { n: 32, sides, round: 0.002 }), m.trim);
    m.fit('vent', -0.35, 0.265, 0.2, 0.1, 0.1).fit('hatch', 0.38, 0.27, 0.2, 0.1, 0.11).fit('lamps', 0, 0.11, 0.2, 0.09).fit('port', -0.8, 0.11, 0.198, 0.1, 0.07).fit('vent', PI, 0.24, 0.2, 0.16, 0.16).fit('port', 2.3, 0.3, 0.2, 0.1, 0.06); m.paint(m.plan.number, [0.137, 0.3, 0.16], 0.05, 0.72);
    m.on = 'base'; m.both((s) => { m.add(turned([[0, 0], [0.085, 0], [0.085, 0.05], [0.06, 0.07], [0, 0.07]], { n: 24 }), m.trim, [s * 0.205, 0.5, 0], [0, 0, (-s * PI) / 2]); m.add(box(0.062, 0.36, 0.1, 0.016, [1, 1.25]), m.shell, [s * 0.255, 0.31, 0]); m.add(box(0.03, 0.2, 0.05, 0.008), m.trim, [s * 0.282, 0.32, 0]); m.add(box(0.1, 0.085, 0.27, 0.022, [0.75, 0.7]), m.shell, [s * 0.255, 0.085, 0.01]); m.add(hose([[s * 0.29, 0.2, 0.05], [s * 0.305, 0.15, 0.08], [s * 0.28, 0.1, 0.1]], 0.008), DARK); });
    for (const [x, z] of [[-0.255, 0.085], [-0.255, -0.07], [0.255, 0.085], [0.255, -0.07], [0, 0.15]]) { m.bone(`wheel${m.wheels.length}`, 'base', [x, 0.045, z]); m.add(drum(0.045, 0.06, { n: 18 }), TYRE, [0, 0, 0], [0, 0, PI / 2]); m.add(drum(0.02, 0.066, { n: 6 }), STEEL, [0, 0, 0], [0, 0, PI / 2]); m.wheels.push({ name: m.on, r: 0.045 }); }
    m.on = 'body'; m.bar([0, 0.02, 0.06], [0, -0.1, 0.15], 0.03, DARK); m.arms([[0.13, 0.33, 0.15]], { upper: 0.17, lower: 0.17, low: 0.06 }); if (!m.plan.arms) m.fork(0.22, 0.25); m.load = m.plan.arms ? [0.05, 0.27, 0.36] : [0, 0.25, 0.32]; m.head = [0, 0.49, 0]; m.back = [0, 0.3, -0.2]; m.lean = [-0.16, 0];
  },
  wheel(m) {
    const r = 0.26; m.bone('wheel0', 'base', [0, r, 0]); m.add(turned([[0.17, -0.055], [0.235, -0.06], [0.258, -0.03], [0.26, 0], [0.258, 0.03], [0.235, 0.06], [0.17, 0.055]], { n: 40, round: 0.006 }), TYRE, [0, 0, 0], [0, 0, PI / 2]); for (let i = 0; i < 26; i++) { const a = (i * 2 * PI) / 26; m.add(box(0.1, 0.012, 0.022, 0.003), TYRE, [0, Math.cos(a) * 0.259, Math.sin(a) * 0.259], [a, 0, 0]); }
    m.both((s) => { m.add(turned([[0, 0.02], [0.1, 0.03], [0.17, 0.045], [0.185, 0.05], [0.185, 0.04], [0.17, 0.02]], { n: 30, round: 0.004 }), m.shell, [0, 0, 0], [0, 0, (-s * PI) / 2]); m.add(hoop(0.145, 0.006, 30), m.glow, [s * 0.046, 0, 0], [0, PI / 2, 0]); for (let i = 0; i < 5; i++) { const a = (i * 2 * PI) / 5; m.add(drum(0.016, 0.01, { n: 10 }), DARK, [s * 0.038, Math.cos(a) * 0.09, Math.sin(a) * 0.09], [0, 0, PI / 2]); } }); m.wheels.push({ name: 'wheel0', r });
    m.bone('body', 'base', [0, r, 0]); m.both((s) => { m.add(drum(0.05, 0.03, { n: 20 }), m.trim, [s * 0.085, 0, 0], [0, 0, PI / 2]); m.add(box(0.034, 0.36, 0.07, 0.012, [1, 1.4]), m.trim, [s * 0.088, 0.17, -0.01]); m.bar([s * 0.088, 0.02, -0.06], [s * 0.088, 0.3, -0.085], 0.011, STEEL); });
    m.add(box(0.21, 0.045, 0.34, 0.016, [0.9, 0.8]), m.shell, [0, 0.305, -0.01]); m.add(box(0.31, 0.26, 0.25, 0.04, [0.88, 0.88]), m.shell, [0, 0.45, 0]); m.add(box(0.315, 0.045, 0.255, 0.014, [0.99, 0.99]), m.trim, [0, 0.395, 0]); m.fit('vent', -0.45, 0.48, 0.142, 0.08, 0.07).fit('lamps', 0.45, 0.515, 0.14, 0.07).fit('vent', PI, 0.46, 0.122, 0.16, 0.12); m.paint(m.plan.number, [0.05, 0.455, 0.121], 0.045);
    m.add(turned([[0, 0.57], [0.07, 0.57], [0.06, 0.6], [0, 0.6]], { n: 18 }), DARK); m.arms([[-0.175, 0.5, 0.01], [0.175, 0.5, 0.01]], { upper: 0.19, lower: 0.19 }); m.load = [0, 0.36, 0.31]; m.head = [0, 0.63, 0.02]; m.back = [0, 0.46, -0.13]; m.lean = [0.22, 1]; m.side = [0.17, 0.3, -0.04];
  },
  crate(m) {
    const h = 0.34; m.bone('body', 'base', [0, h, 0]); m.add(box(0.42, 0.44, 0.34, 0.03, [0.94, 0.94]), m.shell, [0, 0.24, 0]); m.add(box(0.43, 0.06, 0.35, 0.016), m.trim, [0, 0.05, 0]); m.add(box(0.425, 0.03, 0.345, 0.01, [0.99, 0.99]), DARK, [0, 0.36, 0]); m.add(box(0.26, 0.05, 0.2, 0.014), DARK, [0, 0, 0]);
    m.fit('vent', 0, 0.16, 0.168, 0.24, 0.1).fit('lamps', -0.5, 0.27, 0.182, 0.08).fit('vent', PI / 2, 0.2, 0.205, 0.18, 0.14).fit('vent', -PI / 2, 0.2, 0.205, 0.18, 0.14).fit('hatch', PI, 0.24, 0.165, 0.2, 0.2); m.paint(m.plan.number, [0.09, 0.28, 0.164], 0.06); m.both((s) => m.add(hose([[s * 0.15, 0.06, -0.17], [s * 0.19, 0.02, -0.23], [s * 0.19, 0.25, -0.235], [s * 0.13, 0.31, -0.165]], 0.012), DARK));
    m.both((s) => leg(m, s < 0 ? 'legL' : 'legR', s * 0.115, 0, h, { thick: 0.034, phase: s < 0 ? 0 : 0.5 })); m.arms([[-0.235, 0.33, 0.04], [0.235, 0.33, 0.04]], { upper: 0.17, lower: 0.17 }); if (!m.plan.arms) m.fork(0.1, 0.22); m.load = [0, m.plan.arms ? 0.22 : 0.125, 0.32]; m.head = [0, 0.49, 0.02]; m.back = [0, 0.3, -0.17]; m.sway = 0.1; m.stride = 0.5;
  },
  probe(m) {
    m.bone('body', 'base', [0, 1, 0]); m.hover = 0.05; m.add(turned([[0, -0.2], ...arc(0.23, -1.0, 0, 8)], { n: 32 }), m.shell); m.add(turned([[0.2, 0], [0.235, 0], [0.245, 0.012], [0.245, 0.045], [0.2, 0.06], [0, 0.06]], { n: 36, round: 0.005 }), m.trim); m.jet(-0.19, 0.11); for (let i = 0; i < 8; i++) { const a = (i * PI) / 4 + 0.39; m.add(box(0.05, 0.022, 0.016, 0.004), i % 2 ? DARK : STEEL, [Math.sin(a) * 0.244, 0.028, Math.cos(a) * 0.244], [0, a, 0]); }
    m.fit('port', 0.9, -0.07, 0.213, 0.1, 0.06).fit('vent', PI, -0.06, 0.215, 0.13, 0.07).fit('port', -0.9, -0.07, 0.213, 0.1, 0.06); m.paint(m.plan.number, [0, -0.055, 0.226], 0.05); m.arms([[-0.13, -0.13, 0.07], [0.13, -0.13, 0.07], [0, -0.15, -0.12]], { upper: 0.2, lower: 0.22, low: 0.33, thick: 0.014 }); m.load = [0, -0.3, 0.26]; m.head = [0, 0.09, 0]; m.back = [0, 0.02, -0.23]; m.lean = [0.3, 1];
  },
  tracks(m) {
    m.both((s) => { m.on = 'base'; m.add(belt(0.56, 0.2, 0.11), ['#1a1c20', TREAD], [s * 0.2, 0.1, 0]); m.add(box(0.035, 0.1, 0.4, 0.016), m.shell, [s * 0.262, 0.115, 0]); m.add(box(0.14, 0.02, 0.5, 0.008), m.trim, [s * 0.2, 0.215, 0]); for (const z of [-0.18, -0.06, 0.06, 0.18]) { m.bone(`wheel${m.wheels.length}`, 'base', [s * 0.268, 0.075, z]); m.add(drum(0.046, 0.03, { n: 18 }), DARK, [0, 0, 0], [0, 0, PI / 2]); m.add(drum(0.02, 0.036, { n: 6 }), STEEL, [0, 0, 0], [0, 0, PI / 2]); m.wheels.push({ name: m.on, r: 0.046 }); } });
    m.bone('body', 'base', [0, 0.16, 0]); m.add(box(0.28, 0.1, 0.4, 0.02), DARK, [0, 0.03, 0]); m.add(box(0.36, 0.28, 0.36, 0.034, [0.84, 0.74]), m.shell, [0, 0.23, -0.01]); m.add(box(0.365, 0.05, 0.37, 0.014, [0.98, 0.98]), m.trim, [0, 0.145, -0.01]); m.fit('vent', 0, 0.2, 0.158, 0.16, 0.07).fit('lamps', 0, 0.285, 0.148, 0.09).fit('hatch', PI / 2, 0.24, 0.162, 0.16, 0.12).fit('hatch', -PI / 2, 0.24, 0.162, 0.16, 0.12).fit('vent', PI, 0.24, 0.165, 0.2, 0.13); m.paint(m.plan.number, [0.169, 0.26, 0.07], 0.05, PI / 2);
    m.add(drum(0.055, 0.05, { n: 20 }), DARK, [0, 0.385, -0.02]); m.bar([0, 0.38, -0.02], [0, 0.58, 0.04], 0.026, STEEL); m.add(hose([[0.05, 0.37, -0.06], [0.07, 0.47, -0.07], [0.03, 0.57, 0]], 0.009), DARK); m.add(hose([[-0.05, 0.37, -0.06], [-0.07, 0.46, -0.08], [-0.03, 0.57, 0]], 0.009), DARK);
    m.arms([[-0.19, 0.31, 0.03], [0.19, 0.31, 0.03]], { upper: 0.2, lower: 0.2, thick: 0.02 }); m.load = [0, 0.22, 0.34]; m.head = [0, 0.61, 0.045]; m.back = [0, 0.26, -0.17]; m.lean = [0.03, 0]; m.shake = 1;
  },
  stick(m) {
    const h = 0.68; m.bone('body', 'base', [0, h, 0]); m.add(box(0.17, 0.08, 0.12, 0.022), m.trim, [0, 0.02, 0]); m.bar([0, 0.04, 0], [0, 0.16, 0], 0.035, DARK, { n: 14 }); for (const y of [0.075, 0.1, 0.125]) m.add(hoop(0.037, 0.007, 20), STEEL, [0, y, 0], ALONG);
    m.add(box(0.27, 0.25, 0.18, 0.04, [1.16, 1.05]), m.shell, [0, 0.275, 0]); m.add(box(0.16, 0.13, 0.02, 0.008), m.trim, [0, 0.3, 0.09]); m.fit('vent', 0, 0.195, 0.091, 0.12, 0.05); m.add(drum(0.026, 0.012, { n: 18 }), DARK, [-0.04, 0.32, 0.1], ALONG); m.add(drum(0.017, 0.016, { n: 16 }), m.glow, [-0.04, 0.32, 0.1], ALONG); m.fit('vent', PI, 0.28, 0.092, 0.17, 0.14); m.bar([0, 0.39, 0], [0, 0.46, 0], 0.03, DARK, { n: 14 }); const was = m.trim; m.trim = m.shell; m.paint(m.plan.number, [0.035, 0.305, 0.1015], 0.04); m.trim = was;
    m.both((s) => { m.add(ball(0.05, 18), m.trim, [s * 0.18, 0.36, 0]); leg(m, s < 0 ? 'legL' : 'legR', s * 0.075, 0, h, { thick: 0.024, phase: s < 0 ? 0 : 0.5 }); }); m.arms([[-0.2, 0.355, 0], [0.2, 0.355, 0]], { upper: 0.24, lower: 0.23, low: 0.4 }); m.load = [0, 0.16, 0.3]; m.head = [0, 0.49, 0.01]; m.back = [0, 0.28, -0.095]; m.sway = 0.03; m.stride = 1.05; m.lean = [0.14, 0]; m.side = [0.15, 0.03, 0];
  },
  spider(m) {
    const h = 0.38; m.bone('body', 'base', [0, h, 0]); m.add(turned([[0, -0.05], [0.12, -0.05], [0.22, 0.01], [0.235, 0.04], [0.225, 0.08], [0.16, 0.12], [0, 0.125]], { n: 32, sides: m.plan.two ? 6 : 0 }), m.shell); m.add(turned([[0, -0.075], [0.09, -0.075], [0.12, -0.045], [0, -0.045]], { n: 24 }), DARK); m.add(hoop(0.234, 0.008, 36), m.trim, [0, 0.042, 0], ALONG); m.add(drum(0.05, 0.008, { n: 20 }), m.glow, [0, -0.077, 0]);
    m.fit('vent', PI, 0.045, 0.224, 0.12, 0.05).fit('lamps', 0.5, 0.045, 0.228, 0.07); m.paint(m.plan.number, [-0.1, 0.045, 0.214], 0.045, -0.45); const list = [0.62, 1.57, 2.52];
    m.both((s) => list.forEach((a, i) => { const x = Math.sin(a) * s, z = Math.cos(a); m.limb(`leg${s < 0 ? 'L' : 'R'}${i}`, { kind: 'leg', at: [x * 0.2, 0.02, z * 0.2], upper: 0.24, lower: 0.42, thick: 0.02, pole: [x * 0.5, 1, z * 0.5], rest: [x * 0.47, 0.012, z * 0.47], side: s, phase: (i + (s > 0 ? 1 : 0)) % 2 ? 0.5 : 0, end: () => { m.add(ball(0.02, 12), TYRE, [0, 0.006, 0]); } }); }));
    m.arms([[-0.1, 0.04, 0.2], [0.1, 0.04, 0.2]], { upper: 0.14, lower: 0.15, thick: 0.013, low: 0.05 }); if (!m.plan.arms) m.fork(0, 0.28); m.load = [0, m.plan.arms ? 0.07 : 0.03, 0.37]; m.head = [0, 0.155, 0.02]; m.back = [0, 0.12, -0.13]; m.stride = 0.42; m.up = true;
  },
  bell(m) {
    m.bone('body', 'base', [0, 0.1, 0]); m.hover = 0.02; const sides = m.plan.two ? 12 : 0; m.add(turned([[0, 0], [0.25, 0], [0.285, 0.02], [0.285, 0.07], [0.27, 0.08], [0.215, 0.33], [0.2, 0.345], [0.175, 0.36], [0.165, 0.5], [0.16, 0.62], [0.12, 0.66], [0, 0.66]], { n: 36, sides }), m.shell); m.add(turned([[0.28, 0.02], [0.292, 0.026], [0.292, 0.062], [0.28, 0.068]], { n: 36, sides, round: 0.003 }), m.trim); m.add(turned([[0.17, 0.345], [0.19, 0.352], [0.19, 0.385], [0.166, 0.392]], { n: 32, sides, round: 0.003 }), m.trim); m.jet(0.005, 0.22);
    for (let i = 0; i < 8; i++) { const a = (i * PI) / 4 + PI / 8, out = (r, y) => [Math.sin(a) * r, y, Math.cos(a) * r]; m.bar(out(0.27, 0.09), out(0.214, 0.325), 0.012, i % 2 ? STEEL : m.trim, { end: 0.008, n: 8 }); } m.add(hoop(0.244, 0.006, 40), m.glow, [0, 0.2, 0], ALONG);
    m.fit('vent', 0, 0.45, 0.168, 0.1, 0.07).fit('lamps', 0, 0.545, 0.162, 0.08).fit('hatch', PI, 0.47, 0.166, 0.14, 0.13); m.paint(m.plan.number, [0.1, 0.52, 0.132], 0.045, 0.65); m.both((s) => m.add(ball(0.045, 16), m.trim, [s * 0.165, 0.56, 0.02]));
    m.arms([[-0.19, 0.56, 0.02], [0.19, 0.56, 0.02], [-0.17, 0.43, 0.06], [0.17, 0.43, 0.06]], { upper: 0.19, lower: 0.2 }); m.load = [0, 0.42, 0.34]; m.head = [0, 0.69, 0]; m.back = [0, 0.48, -0.165]; m.lean = [0.14, 1]; m.side = [0.2, 0.33, 0];
  },
  mule(m) {
    const h = 0.62; m.bone('body', 'base', [0, h, 0]); m.add(box(0.3, 0.2, 0.86, 0.04, [0.86, 0.96]), m.shell, [0, 0.08, 0]); m.add(box(0.305, 0.04, 0.865, 0.012), m.trim, [0, 0.03, 0]); m.add(box(0.2, 0.05, 0.7, 0.014), DARK, [0, -0.035, 0]); m.add(box(0.2, 0.03, 0.5, 0.01), m.trim, [0, 0.19, -0.04]); m.fit('vent', PI, 0.09, 0.425, 0.17, 0.1).fit('lamps', PI, 0.165, 0.42, 0.1); m.paint(m.plan.number, [0.149, 0.09, 0.33], 0.07, PI / 2);
    m.both((s) => { m.add(box(0.02, 0.03, 0.54, 0.006), STEEL, [s * 0.18, 0.15, -0.04]); m.add(box(0.2, 0.02, 0.52, 0.006), DARK, [s * 0.29, -0.16, -0.04]); for (const z of [-0.29, -0.124, 0.043, 0.21]) { m.add(box(0.016, 0.36, 0.014, 0.004), m.trim, [s * 0.392, 0.01, z]); m.add(box(0.016, 0.32, 0.014, 0.004), DARK, [s * 0.192, 0, z]); m.add(box(0.21, 0.016, 0.014, 0.004), m.trim, [s * 0.29, 0.185, z]); } for (const y of [-0.08, 0.05, 0.18]) m.add(box(0.014, 0.014, 0.52, 0.004), STEEL, [s * 0.392, y, -0.04]); });
    for (const [z, name, phase] of [[0.33, 'F', 0], [-0.33, 'B', 0.5]]) m.both((s) => leg(m, `leg${name}${s < 0 ? 'L' : 'R'}`, s * 0.12, z, h, { thick: 0.034, pole: [0, 0, z > 0 ? -1 : 1], rest: [s * 0.15, 0.05, z], phase: (phase + (s < 0 ? 0 : 0.5)) % 1 }));
    m.bone('neck', 'body', [0, 0.1, 0.42]); m.add(ball(0.06, 16), DARK); m.bar([0, 0, 0], [0, 0.24, 0.2], 0.036, STEEL, { n: 14 }); for (const k of [0.25, 0.45, 0.65, 0.85]) m.add(hoop(0.04, 0.009, 20), m.trim, [0, 0.24 * k, 0.2 * k], [PI / 2 - 0.7, 0, 0]); m.headOn = 'neck'; m.head = [0, 0.27, 0.21]; m.back = [0, 0.2, -0.3]; m.sway = 0.02; m.stride = 0.9;
  },
  boiler(m) {
    m.both((s) => { m.on = 'base'; m.add(belt(0.5, 0.17, 0.13), ['#1a1c20', TREAD], [s * 0.15, 0.085, 0]); m.add(box(0.016, 0.08, 0.36, 0.008), m.trim, [s * 0.222, 0.09, 0]); for (const z of [-0.14, 0, 0.14]) { m.bone(`wheel${m.wheels.length}`, 'base', [s * 0.226, 0.07, z]); m.add(drum(0.042, 0.02, { n: 16 }), STEEL, [0, 0, 0], [0, 0, PI / 2]); m.wheels.push({ name: m.on, r: 0.042 }); } });
    m.on = 'base'; m.add(box(0.42, 0.07, 0.4, 0.02, [0.9, 0.88]), m.shell, [0, 0.2, 0]); for (let i = 0; i < 9; i++) m.add(hoop(0.172 - 0.052 * Math.sin((i / 8) * PI * 0.72), 0.021, 30), i % 2 ? TYRE : ['#2b2e33', RUBBER], [0, 0.25 + i * 0.034, 0], ALONG); m.add(drum(0.12, 0.3, { n: 20 }), TYRE, [0, 0.38, 0]);
    m.bone('body', 'base', [0, 0.54, 0]); m.add(turned([[0, 0], [0.14, 0], [0.2, 0.03], [0.235, 0.1], [0.245, 0.2], [0.235, 0.32], [0.2, 0.39], [0.15, 0.42], [0, 0.42]], { n: 40, round: 0.006 }), m.shell); for (const [y, r] of [[0.065, 0.222], [0.35, 0.226]]) m.add(hoop(r, 0.009, 40), m.trim, [0, y, 0], ALONG); for (let i = 0; i < 16; i++) { const a = (i * PI) / 8 + 0.2; m.add(ball(0.0085, 8), STEEL, [Math.sin(a) * 0.236, 0.325, Math.cos(a) * 0.236]); }
    m.add(box(0.3, 0.16, 0.05, 0.016), m.trim, [0, 0.165, 0.222]); m.add(box(0.27, 0.13, 0.012, 0.006), LENS, [0, 0.165, 0.246]); m.both((s) => m.reel(s < 0 ? 'reel0' : 'reel1', [s * 0.066, 0.168, 0.256], 0.052)); m.bar([-0.066, 0.113, 0.256], [0.066, 0.113, 0.256], 0.0025, ['#6b4a2c', RUBBER], { n: 5 });
    ['#ff5a4a', '#ffc04a', '#63f0a0', '#6ab8ff', '#ffc04a'].forEach((color, i) => m.add(drum(0.011, 0.016, { n: 12 }), [color, i % 2 ? JET : LIGHT], [(i - 2) * 0.046, 0.055, 0.226 - 0.006 * Math.abs(i - 2)], [PI / 2 + 0.35, 0, 0])); m.fit('vent', PI, 0.2, 0.236, 0.2, 0.16).fit('port', 1.35, 0.13, 0.232, 0.1, 0.06).fit('port', -1.35, 0.13, 0.232, 0.1, 0.06); m.both((s) => m.add(hose([[s * 0.1, 0.34, -0.19], [s * 0.17, 0.36, -0.27], [s * 0.2, 0.16, -0.28], [s * 0.14, 0.04, -0.17]], 0.017), ['#a8703c', METAL]));
    m.both((s) => m.add(ball(0.066, 18), m.trim, [s * 0.235, 0.305, 0.01])); m.arms([[-0.255, 0.3, 0.02], [0.255, 0.3, 0.02]], { upper: 0.24, lower: 0.25, thick: 0.03, low: 0.34, old: true }); m.add(turned([[0, 0.41], [0.13, 0.41], [0.12, 0.45], [0, 0.45]], { n: 26 }), DARK); m.load = [0, 0.02, 0.38]; m.head = [0, 0.49, 0]; m.back = [0, 0.25, -0.24]; m.shake = 0.6; m.lean = [0.02, 0];
  },
  tinman(m) {
    const h = 0.56; m.bone('body', 'base', [0, h, 0]); m.add(box(0.27, 0.09, 0.2, 0.016), m.trim, [0, 0.01, 0]); m.add(box(0.4, 0.44, 0.28, 0.02, [1.12, 1.05]), m.shell, [0, 0.27, 0]); m.add(box(0.455, 0.028, 0.305, 0.008), m.trim, [0, 0.485, 0]); m.add(box(0.41, 0.028, 0.29, 0.008), m.trim, [0, 0.06, 0]); for (const s of [-1, 1]) for (const y of [0.1, 0.19, 0.28, 0.37, 0.45]) m.add(ball(0.0085, 8), STEEL, [s * (0.187 + 0.05 * y), y, 0.143 + 0.016 * y]);
    m.add(turned([[0, 0], [0.085, 0], [0.085, 0.014], [0.072, 0.024], [0.068, 0.014], [0, 0.014]], { n: 32, round: 0.003 }), m.trim, [-0.08, 0.35, 0.143], ALONG); m.add(drum(0.068, 0.006, { n: 28 }), ['#efe6cf', PAINT], [-0.08, 0.35, 0.158], ALONG); for (let i = 0; i < 9; i++) { const a = -2.1 + (i * 4.2) / 8; m.add(box(0.005, 0.014, 0.002, 0.0005), i > 6 ? ['#c0392b', PAINT] : DARK, [-0.08 + Math.sin(a) * 0.056, 0.35 + Math.cos(a) * 0.056, 0.162], [0, 0, -a]); } m.bone('needle', 'body', [-0.08, 0.35, 0.165]); m.add(box(0.006, 0.056, 0.003, 0.0008), ['#c0392b', PAINT], [0, 0.022, 0]); m.add(drum(0.009, 0.008, { n: 10 }), DARK, [0, 0, 0], ALONG); m.on = 'body';
    m.reel('reel0', [0.1, 0.385, 0.165], 0.05); m.reel('reel1', [0.1, 0.27, 0.16], 0.05); m.add(box(0.13, 0.24, 0.012, 0.006), LENS, [0.1, 0.328, 0.15]); ['#ff5a4a', '#ffc04a', '#63f0a0'].forEach((color, i) => m.add(drum(0.013, 0.016, { n: 12 }), [color, i === 1 ? JET : LIGHT], [-0.13 + i * 0.05, 0.215, 0.15], ALONG)); for (const [x, a] of [[-0.12, 0.4], [-0.04, -0.7]]) { m.add(drum(0.022, 0.024, { n: 14, round: 0.003 }), DARK, [x, 0.14, 0.152], ALONG); m.add(box(0.005, 0.024, 0.004, 0.001), ['#efe6cf', PAINT], [x, 0.14, 0.166], [0, 0, a]); }
    m.fit('vent', PI, 0.3, 0.146, 0.24, 0.2); m.add(turned([[0, 0], [0.02, 0], [0.02, 0.03], [0, 0.03]], { n: 14 }), STEEL, [0.08, 0.14, -0.145], [-PI / 2, 0, 0]); m.add(box(0.1, 0.035, 0.012, 0.005), m.trim, [0.08, 0.14, -0.185]); m.both((s) => { m.add(drum(0.06, 0.05, { n: 22, round: 0.006 }), m.trim, [s * 0.235, 0.4, 0], [0, 0, PI / 2]); leg(m, s < 0 ? 'legL' : 'legR', s * 0.095, 0, h, { thick: 0.042, bellows: true, phase: s < 0 ? 0 : 0.5, end: () => { m.add(box(0.15, 0.09, 0.25, 0.018, [0.84, 0.7]), m.trim, [0, 0, 0.03]); m.add(box(0.158, 0.018, 0.26, 0.004), TYRE, [0, -0.043, 0.03]); } }); });
    m.arms([[-0.265, 0.4, 0], [0.265, 0.4, 0]], { upper: 0.24, lower: 0.25, thick: 0.03, low: 0.42, old: true }); m.add(drum(0.075, 0.04, { n: 22 }), DARK, [0, 0.505, 0]); m.load = [0, 0.14, 0.36]; m.head = [0, 0.57, 0]; m.back = [0, 0.3, -0.15]; m.sway = 0.07; m.stride = 0.6;
  },
};

// ---- what is bolted on ----
const EXTRA = {
  whip(m) { const [x, y, z] = m.back; m.bone('whip', 'body', [x - 0.09, y, z]); m.add(drum(0.014, 0.03, { n: 10 }), DARK); m.bar([0, 0, 0], [0, 0.46, -0.03], 0.0042, STEEL, { end: 0.002, n: 6 }); m.add(ball(0.0085, 8), m.glow, [0, 0.465, -0.03]); },
  dish(m) { const [x, y, z] = m.back; m.on = 'body'; m.bar([x + 0.09, y, z + 0.01], [x + 0.11, y + 0.2, z - 0.04], 0.009, STEEL); m.bone('dish', 'body', [x + 0.11, y + 0.21, z - 0.04]); m.add(turned([[0, 0], [0.03, 0.006], [0.06, 0.022], [0.082, 0.045], [0.08, 0.05], [0.055, 0.03], [0.028, 0.014], [0, 0.009]], { n: 24, round: 0.001 }), m.shell, [0, 0, 0], [1.1, 0, 0]); m.bar([0, 0, 0], [0, 0.028, 0.055], 0.004, DARK, { n: 6 }); m.add(ball(0.009, 8), m.glow, [0, 0.03, 0.058]); },
  pack(m) { const [x, y, z] = m.back; m.on = 'body'; m.add(box(0.19, 0.2, 0.09, 0.02, [0.92, 0.85]), m.trim, [x, y, z - 0.045]); m.both((s) => { m.add(turned([[0, -0.1], [0.022, -0.1], [0.034, -0.08], [0.034, 0.08], [0.022, 0.1], [0, 0.1]], { n: 16 }), STEEL, [x + s * 0.06, y - 0.01, z - 0.105]); m.add(hoop(0.035, 0.004, 18), DARK, [x + s * 0.06, y + 0.04, z - 0.105], ALONG); }); },
  satchel(m) { const [x, y, z] = m.side ?? [0.2, 0.2, 0]; m.on = 'body'; m.add(box(0.07, 0.15, 0.2, 0.016), ['#6b4a2c', RUBBER], [x, y, z]); m.add(box(0.078, 0.075, 0.206, 0.014), ['#7d5936', RUBBER], [x + 0.002, y + 0.042, z]); m.both((s) => m.add(box(0.006, 0.03, 0.018, 0.003), STEEL, [x + 0.042, y + 0.006, z + s * 0.06])); },
  beacon(m) { m.on = 'head'; const y = m.top; m.add(drum(0.03, 0.016, { n: 18 }), DARK, [0, y, -0.02]); m.bone('beacon', 'head', [0, y + 0.03, -0.02]); m.add(turned([[0, -0.02], [0.022, -0.02], [0.022, 0.012], [0.012, 0.024], [0, 0.026]], { n: 16 }), ['#ff9a2e', JET]); m.add(box(0.012, 0.03, 0.03, 0.002), DARK, [0, 0, -0.015]); },
  lamp(m) { const [x, y] = m.back; m.on = 'body'; const s = m.plan.two ? 1 : -1, at = [x + s * 0.15, y + 0.13, 0.05]; m.add(turned([[0, -0.05], [0.02, -0.05], [0.036, 0], [0.036, 0.02], [0, 0.02]], { n: 20, round: 0.003 }), m.trim, at, ALONG); m.add(drum(0.029, 0.006, { n: 20 }), ['#fff1cf', LIGHT], [at[0], at[1], at[2] + 0.021], ALONG); m.bar([at[0], at[1] - 0.03, at[2] - 0.01], [x + s * 0.11, y - 0.02, 0.02], 0.009, DARK); },
  plates(m) { const list = m.limbs.filter((l) => l.kind === 'arm').slice(0, 2); for (const { at: [x, y, z] } of list) { m.on = 'body'; const s = Math.sign(x) || 1; m.add(box(0.11, 0.035, 0.17, 0.014, [0.8, 0.85]), m.trim, [x + s * 0.012, y + 0.042, z], [0, 0, -s * 0.3]); m.add(box(0.085, 0.006, 0.02, 0.002), m.shell, [x + s * 0.018, y + 0.061, z], [0, 0, -s * 0.3]); } },
  pipes(m) { const [x, y, z] = m.back; m.on = 'body'; for (const [dx, r] of [[-0.05, 0.013], [0, 0.016], [0.05, 0.013]]) { m.add(hose([[x + dx, y - 0.1, z + 0.02], [x + dx * 1.2, y - 0.07, z - 0.05], [x + dx * 1.2, y + 0.06, z - 0.055], [x + dx, y + 0.1, z + 0.02]], r), dx ? ['#a8703c', METAL] : STEEL); m.add(hoop(r + 0.003, 0.004, 14), DARK, [x + dx * 1.2, y, z - 0.053], ALONG); } },
};

/** Everything robots.js needs to stand one up. */
export function build(plan) {
  const m = new Maker(plan); FRAME[plan.frame](m);
  m.bone('head', m.headOn ?? 'body', m.head); const face = HEAD[plan.head](m); m.top = face.top;
  for (const extra of plan.extras) EXTRA[extra](m);
  m.bone('load', 'body', m.load); if (plan.frame !== 'mule') { m.add(box(0.3, 0.07, 0.2, 0.006), ['#c9ced2', RUBBER]); m.add(box(0.304, 0.012, 0.204, 0.003), ['#9fb4c8', RUBBER]); }
  const at = (name) => { const sum = [0, 0, 0]; for (let b = m.bones.find((q) => q.name === name); b; b = m.bones.find((q) => q.name === b.parent)) b.at.forEach((v, i) => { sum[i] += v; }); return sum; };
  const head = at('head');
  return { geometry: weld(m), bones: m.bones, limbs: m.limbs, wheels: m.wheels, eyes: m.eyes, hover: m.hover, lean: m.lean, sway: m.sway ?? 0, stride: m.stride ?? 0.6, shake: m.shake ?? 0, up: Boolean(m.up), glass: m.glass ?? [], load: m.load, face, tall: (head[1] + face.top) * plan.size, frame: { tall: face.tall * plan.size * 1.25, wide: face.wide * plan.size * 1.2 } };
}
/** All the parts as one mesh. Points are kept as each bone sees them. */
function weld(m, flat = false) {
  const many = m.parts.reduce((n, { shape }) => n + shape.p.length / 3, 0), corners = m.parts.reduce((n, { shape }) => n + shape.index.length, 0), bones = m.bones.map((b) => b.name);
  const p = new Float32Array(3 * many), q = new Float32Array(3 * many), c = new Float32Array(3 * many), sheet = new Float32Array(3 * many), made = new Float32Array(many), skin = new Uint8Array(4 * many), weight = new Float32Array(4 * many), index = new (many > 65535 ? Uint32Array : Uint16Array)(corners), v = new THREE.Vector3(), n3 = new THREE.Matrix3(), color = new THREE.Color();
  let k = 0, i = 0, piece = 0;
  for (const { shape, m: place, color: hex, kind, on } of m.parts) {
    color.set(hex); n3.getNormalMatrix(place); const bone = bones.indexOf(on), first = k; piece += 1;
    for (let j = 0; j < shape.p.length / 3; j++, k++) {
      v.fromArray(shape.p, 3 * j).applyMatrix4(place).toArray(p, 3 * k); v.fromArray(shape.q, 3 * j).applyMatrix3(n3).normalize().toArray(q, 3 * k);
      color.toArray(c, 3 * k); sheet[3 * k] = shape.s[2 * j]; sheet[3 * k + 1] = shape.s[2 * j + 1]; sheet[3 * k + 2] = piece; made[k] = kind; skin[4 * k] = bone; weight[4 * k] = 1;
    }
    for (const j of shape.index) index[i++] = first + j;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(q, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('sheet', new THREE.BufferAttribute(sheet, 3)); g.setAttribute('made', new THREE.BufferAttribute(made, 1));
  if (!flat) { g.setAttribute('skinIndex', new THREE.BufferAttribute(skin, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4)); } g.setIndex(new THREE.BufferAttribute(index, 1)); return g;
}

/** The low crawler that carries one waiting job round the queue. Its bed is at HIGH. */
export const HIGH = 0.3;
export function crawler(light) {
  const m = new Maker({ seed: 5, shell: '#3a4048', trim: '#d8d4c8', light, number: 0, arms: 0, extras: [] });
  m.add(box(0.46, 0.17, 0.66, 0.03, [0.84, 0.8]), m.shell, [0, 0.145, 0]); m.add(box(0.4, 0.025, 0.56, 0.01), DARK, [0, 0.245, -0.02]); m.add(box(0.47, 0.035, 0.67, 0.012), m.trim, [0, 0.085, 0]); m.both((s) => { m.add(box(0.03, 0.04, 0.5, 0.01), m.trim, [s * 0.19, 0.265, -0.02]); for (const z of [-0.2, 0, 0.2]) m.add(drum(0.055, 0.06, { n: 16 }), TYRE, [s * 0.21, 0.055, z], [0, 0, PI / 2]); m.add(drum(0.026, 0.02, { n: 14 }), m.glow, [s * 0.11, 0.16, 0.312], [PI / 2 - 0.2, 0, 0]); });
  m.add(box(0.16, 0.03, 0.02, 0.006), DARK, [0, 0.16, 0.308], [-0.2, 0, 0]); m.add(box(0.3, 0.012, 0.012, 0.003), ['#ff5a4a', LIGHT], [0, 0.14, -0.322]); m.bar([-0.15, 0.25, -0.27], [-0.17, 0.52, -0.3], 0.004, STEEL, { n: 6 }); m.add(ball(0.01, 8), m.glow, [-0.17, 0.525, -0.3]);
  return weld(m, true);
}

/** A board that is pointed at both ends and turns up there. Its top is at 0 in the middle. */
function plank(long, wide, thick, rise) {
  const p = [], s = [], index = [], rows = 40, round = [[1, 0], [0.97, 0.3], [0.9, 0.44], [0.8, 0.5], [0, 0.5], [-0.8, 0.5], [-0.9, 0.44], [-0.97, 0.3], [-1, 0], [-0.97, -0.3], [-0.86, -0.5], [0, -0.5], [0.86, -0.5], [0.97, -0.3]], m = round.length;
  for (let i = 0; i <= rows; i++) { const t = -Math.cos((PI * i) / rows), w = (wide / 2) * Math.max(0.001, 1 - Math.abs(t) ** 2.6) ** 0.62, up = rise * Math.max(0, Math.abs(t) - 0.55) ** 1.6 * 3.6, thin = thick * (1 - 0.45 * t * t); for (const [x, y] of round) { p.push(x * w, up + y * thin - thick / 2, (t * long) / 2); s.push(x * w, (t * long) / 2); } }
  for (let i = 0; i < rows; i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + ((j + 1) % m); index.push(a, b, b + m, a, b + m, a + m); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(index); g.computeVertexNormals(); return { p, q: Array.from(g.attributes.normal.array), s, index };
}
/** The hoverboard: a dark deck with a lit edge, grips where the feet go, two lifters underneath and two thrusters at the tail. It points along z. */
export const TAIL = [0.11, -0.055, -0.83];
export function board(light) {
  const m = new Maker({ seed: 9, shell: '#39434f', trim: '#c9324a', light, number: 0, arms: 0, extras: [] }), edge = Array.from({ length: 49 }, (_, i) => { const a = (2 * PI * i) / 48, t = Math.sin(a), w = 0.262 * Math.max(0.001, 1 - Math.abs(t) ** 2.6) ** 0.62; return [Math.sign(Math.cos(a) || 1) * w, 0.1 * Math.max(0, Math.abs(t) - 0.55) ** 1.6 * 3.6 - 0.036, t * 0.955]; });
  m.add(plank(1.9, 0.52, 0.072, 0.1), ['#3a4656', METAL]); m.add(hose(edge, 0.0085), m.glow);
  for (const z of [-0.34, 0.34]) { m.add(box(0.36, 0.014, 0.25, 0.006), TYRE, [0, 0.003, z]); m.add(box(0.37, 0.01, 0.02, 0.003), m.trim, [0, 0.004, z + Math.sign(z) * 0.15]); m.add(turned([[0, -0.05], [0.13, -0.05], [0.165, -0.02], [0.165, 0.01], [0, 0.01]], { n: 30 }), DARK, [0, -0.078, z]); m.add(hoop(0.125, 0.013, 32), m.glow, [0, -0.128, z], ALONG); m.add(drum(0.05, 0.012, { n: 20 }), m.glow, [0, -0.128, z]); }
  m.add(box(0.05, 0.008, 0.3, 0.003), m.trim, [0, 0.002, 0]); m.add(box(0.012, 0.01, 0.24, 0.002), m.glow, [0, 0.003, 0]);
  m.both((s) => { const [x, y, z] = TAIL; m.add(turned([[0, 0], [0.035, 0], [0.05, 0.07], [0.05, 0.2], [0.03, 0.26], [0, 0.26]], { n: 22 }), STEEL, [s * x, y - 0.02, z], [PI / 2, 0, 0]); m.add(hoop(0.037, 0.006, 20), m.glow, [s * x, y - 0.02, z]); m.add(box(0.014, 0.12, 0.2, 0.005, [1, 0.5]), m.trim, [s * 0.19, 0.05, -0.68], [-0.25, 0, -s * 0.25]); });
  return weld(m, true);
}
