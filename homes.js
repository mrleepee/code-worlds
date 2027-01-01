// Where the elders live: an old wooden house that has sunk and leaned for years, and on the circuit board a shed knocked together from scrap.
// Nothing here is a model file. Every board, slate and sheet is laid one by one and a little wrong, and then the whole is bent. elder-seats.js says how much room each takes.
// A home stands round 0, 0 and its front looks along +z.
import * as THREE from 'three';
import { Outlines } from './copper.js';
import { NOISE } from './faces.js';
import { dice } from './robot-plan.js';
import { signBoards } from './world.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Lays boards. `bend` moves every corner at the end, `rough` is how badly they were laid. */
class Yard {
  constructor(seed, bend = (p) => p) { Object.assign(this, { bend, next: dice(seed), p: [], c: [], g: [], lit: { p: [], c: [] }, lines: [], tone: new THREE.Color() }); }
  /** Somewhere between -1 and 1, or that many times as much. */
  off(by = 1) { return (2 * this.next() - 1) * by; }
  pick(list) { return list[Math.floor(this.next() * list.length)]; }
  face(corners, color, grain, lit) {
    const to = lit ? this.lit : this, shade = lit ? 1 : 1 + this.off(0.05);
    this.tone.set(color).multiplyScalar(shade); for (const i of [0, 1, 2, 0, 2, 3]) { to.p.push(...corners[i].toArray()); to.c.push(this.tone.r, this.tone.g, this.tone.b); if (!lit) this.g.push(...grain[i]); }
  }
  /** Eight corners: four round one end, and the same four round the other. */
  solid(a, b, color, { lit = false, line = false } = {}) {
    const all = [...a, ...b].map((p) => this.bend(p.clone())), n = a.length, seed = 40 * this.next(), long = a[0].distanceTo(b[0]), mid = all.reduce((s, p) => s.add(p), V(0, 0, 0)).divideScalar(2 * n);
    let round = 0; const quad = (ids, grain) => { const q = ids.map((i) => all[i]), out = q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])).dot(q[0].clone().add(q[2]).multiplyScalar(0.5).sub(mid)) > 0; this.face(out ? q : [...q].reverse(), color, out ? grain : [...grain].reverse(), lit); };
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, wide = a[i].distanceTo(a[j]); quad([i, j, n + j, n + i], [[0, seed + round], [0, seed + round + wide], [long, seed + round + wide], [long, seed + round]]); round += wide; }
    for (const at of [0, n]) for (let i = 1; i + 1 < n; i += 2) quad([at, at + i, at + i + 1, at + ((i + 2) % n)], [[0, seed], [0, seed + 0.1], [0.02, seed + 0.1], [0.02, seed]]);
    if (line) for (let i = 0; i < n; i++) { const j = (i + 1) % n; for (const [s, e] of [[i, j], [n + i, n + j], [i, n + i]]) this.lines.push(...all[s].toArray(), ...all[e].toArray()); }
    return this;
  }
  /** A board from `a` to `b`, `wide` across and `thick` towards `out`. */
  board(a, b, wide, thick, out, color, { rough = 0, parts = 1, end = 1, ...more } = {}) {
    const way = b.clone().sub(a).normalize(), up = out.clone().addScaledVector(way, -out.dot(way)).normalize(), side = way.clone().cross(up), at = (p, k, w) => [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([s, t]) => p.clone().addScaledVector(side, (s * w) / 2 + k).addScaledVector(up, t * thick));
    const lift = this.off(rough * 0.3), ka = this.off(rough), kb = this.off(rough); up.addScaledVector(side, lift);
    for (let i = 0; i < parts; i++) { const s = i / parts, e = (i + 1) / parts; this.solid(at(a.clone().lerp(b, s), ka + (kb - ka) * s, wide * (1 + (end - 1) * s)), at(a.clone().lerp(b, e), ka + (kb - ka) * e, wide * (1 + (end - 1) * e)), color, more); }
    return this;
  }
  /** Something round from `a` to `b`. */
  pole(a, b, r, color, { end = r, n = 8, ...more } = {}) {
    const way = b.clone().sub(a).normalize(), x = Math.abs(way.y) > 0.9 ? V(1, 0, 0) : UP.clone().cross(way).normalize(), y = way.clone().cross(x), at = (p, q) => Array.from({ length: n }, (_, i) => p.clone().addScaledVector(x, q * Math.cos((2 * Math.PI * i) / n)).addScaledVector(y, q * Math.sin((2 * Math.PI * i) / n)));
    return this.solid(at(a, r), at(b, end), color, more);
  }
  /** A block that stands on `at`. */
  block(at, w, h, d, color, { turn = 0, ...more } = {}) { const x = V(Math.cos(turn), 0, -Math.sin(turn)).multiplyScalar(w / 2), z = V(Math.sin(turn), 0, Math.cos(turn)).multiplyScalar(d / 2), ring = (y) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => at.clone().addScaledVector(x, s).addScaledVector(z, t).addScaledVector(UP, y)); return this.solid(ring(0), ring(h), color, more); }
  geometry(from = this) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(from.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(from.c, 3)); if (from === this) g.setAttribute('grain', new THREE.Float32BufferAttribute(this.g, 2));
    g.setIndex(Array.from({ length: from.p.length / 3 }, (_, i) => i)); g.computeVertexNormals(); return g;
  }
}

/** Old wood: streaks along each board, darker low down where the damp gets in. */
function timber() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 grain; varying vec2 vGrain; varying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrain = grain; vAt = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vGrain; varying vec3 vAt; ${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
      { float near_ = 1. - smoothstep(.004, .03, length(fwidth(vAt))), streak = n3(vec3(vGrain.x * 2.2, vGrain.y * 46., 1.)), crack = smoothstep(.70, .76, n3(vec3(vGrain.x * 1.3, vGrain.y * 30., 7.))), blot = n3(vAt * 1.7);
        diffuseColor.rgb *= (.74 + .44 * mix(.5, streak, near_)) * (.82 + .36 * blot) * (1. - .55 * crack * near_); diffuseColor.rgb *= mix(.62, 1., smoothstep(0., .9, vAt.y)); }`);
  };
  m.customProgramCacheKey = () => 'timber'; return m;
}
/** What gives light, in its own colours. */
function glowing(yard, power) { const m = new THREE.MeshBasicMaterial({ vertexColors: true }); m.color.setScalar(power); return new THREE.Mesh(yard.geometry(yard.lit), m); }

const WOOD = ['#8d7559', '#7d6850', '#98805f', '#75624d', '#86745f', '#6c5a48'], BEAM = '#4c3a2b', SLATE = ['#5d5a58', '#4f5254', '#6b6058', '#57504a', '#63675f'], MOSS = ['#565c40', '#616546'], STONE = ['#8f8a80', '#7b766d', '#a19a8c', '#6e6a64'], INSIDE = '#1d1511', GLOW = ['#ffc76a', '#ffb54d'];
const BODY = { x: 1.85, back: -2.95, front: 0.95, high: 2.5 }, LOFT = { x: 2.12, back: -3.05, front: 1.3, low: 2.45, high: 4.05 }, ROOF = { x: 2.62, back: -3.35, front: 1.72, low: 3.85, high: 6.75 }, DECK = 0.2;

/** An old house with a porch, where an elder sits. */
export function house(seed = 1) {
  const sag = (p) => { const z = (p.z - (ROOF.back + ROOF.front) / 2) / 2.6, lean = p.z > BODY.front + 0.5 && p.y < 2.9 ? 0.45 : 1; p.y -= 0.34 * ease(4.2, 6.7, p.y) * Math.max(0, 1 - z * z) + 0.10 * ease(0.3, 2.5, p.y) * ease(-0.5, 2.2, p.x); const a = 0.075 * ease(2.2, 6.5, p.y), c = Math.cos(a), s = Math.sin(a), { x } = p; p.x = x * c + p.z * s; p.z = p.z * c - x * s;
    p.x += lean * (0.075 * p.y + 0.13 * Math.sin(p.y * 0.95)) - 0.05 * p.y * ease(4, 7, p.y); p.z += lean * 0.035 * p.y + 0.03 * Math.sin(p.x * 2.1 + p.y * 1.3) * ease(0.3, 1.5, p.y); return p; };
  const y = new Yard(seed, sag), wood = () => y.pick(WOOD);
  // Dark boxes stand inside the boards, so that you look into the dark between them.
  y.block(V(0, 0.05, (BODY.back + BODY.front) / 2), 2 * BODY.x - 0.1, BODY.high, BODY.front - BODY.back - 0.1, INSIDE); y.block(V(0, LOFT.low, (LOFT.back + LOFT.front) / 2), 2 * LOFT.x - 0.1, LOFT.high - LOFT.low + 0.1, LOFT.front - LOFT.back - 0.1, INSIDE);
  const wall = (from, to, low, high, out, top = () => 0) => { const long = from.distanceTo(to), way = to.clone().sub(from).normalize(); for (let at = 0; at < long - 0.05;) { const w = Math.min(0.2 + 0.17 * y.next(), long - at), p = from.clone().addScaledVector(way, at + w / 2); at += w; if (y.next() < 0.035) continue; y.board(p.clone().setY(low + y.off(0.04)), p.clone().setY(high + top(p) - 0.02 + y.off(0.045)), w - 0.022, 0.05 + 0.02 * y.next(), out, wood(), { rough: 0.016, parts: 2 }); } };
  for (const [b, low, high, gable] of [[BODY, 0.02, BODY.high, 0], [LOFT, LOFT.low - 0.05, LOFT.high, 1]]) {
    const slope = (p) => (gable ? Math.max(0, (ROOF.high - ROOF.low) * (1 - Math.abs(p.x) / ROOF.x) - 0.3) : 0);
    wall(V(-b.x, 0, b.front), V(b.x, 0, b.front), low, high, V(0, 0, 1), slope); wall(V(-b.x, 0, b.back), V(b.x, 0, b.back), low, high, V(0, 0, -1), slope); for (const s of [-1, 1]) wall(V(s * b.x, 0, b.back), V(s * b.x, 0, b.front), low, high, V(s, 0, 0));
    for (const s of [-1, 1]) for (const z of [b.back, b.front]) y.board(V(s * (b.x + 0.02), low, z), V(s * (b.x + 0.02), high + 0.05, z), 0.2, 0.17, V(0, 0, Math.sign(z)), BEAM, { rough: 0.02, parts: 2 });
  }
  y.solid(...[LOFT.front - 0.08, LOFT.back + 0.08].map((z) => [V(-LOFT.x, LOFT.high - 0.1, z), V(LOFT.x, LOFT.high - 0.1, z), V(0.06, ROOF.high - 0.28, z), V(-0.06, ROOF.high - 0.28, z)]), INSIDE);
  for (const z of [LOFT.front + 0.05, LOFT.back - 0.05]) y.board(V(-LOFT.x - 0.14, LOFT.low, z), V(LOFT.x + 0.14, LOFT.low, z), 0.2, 0.14, V(0, 0, Math.sign(z)), BEAM, { parts: 4 });
  for (const s of [-1, 1]) y.board(V(s * LOFT.x, LOFT.low, LOFT.back), V(s * LOFT.x, LOFT.low, LOFT.front), 0.2, 0.12, V(s, 0, 0), BEAM, { parts: 4 });
  for (const x of [-1.5, -0.5, 0.5, 1.5]) y.board(V(x, LOFT.low - 0.13, BODY.front - 0.2), V(x, LOFT.low - 0.13, LOFT.front + 0.24), 0.13, 0.13, UP, BEAM);

  // ---- the roof: slates in rows, some slipped, some gone, one or two replaced with whatever there was ----
  const down = V(ROOF.x, ROOF.low - ROOF.high, 0), steep = down.length(), rows = 9;
  for (const s of [-1, 1]) {
    const way = V(s * ROOF.x, ROOF.low - ROOF.high, 0).normalize(), out = V(s * (ROOF.high - ROOF.low), ROOF.x, 0).normalize();
    for (let i = 0; i < 6; i++) { const a = ROOF.back + ((ROOF.front - ROOF.back) * i) / 6, b = a + (ROOF.front - ROOF.back) / 6; y.solid([V(0, ROOF.high, a), V(0, ROOF.high, b), V(0, ROOF.high - 0.1, b), V(0, ROOF.high - 0.1, a)], [V(s * ROOF.x, ROOF.low, a), V(s * ROOF.x, ROOF.low, b), V(s * (ROOF.x - 0.05), ROOF.low - 0.1, b), V(s * (ROOF.x - 0.05), ROOF.low - 0.1, a)], '#2f251d'); }
    for (let r = rows - 1; r >= 0; r--) for (let z = ROOF.back - 0.06 + 0.12 * (r % 2); z < ROOF.front;) {
      const w = 0.26 + 0.2 * y.next(), at = z + w / 2; z += w; if (y.next() < 0.045) continue;
      const from = (r / rows) * steep - 0.04, slip = y.next() < 0.07 ? 0.14 : 0, long = steep / rows + 0.13 + 0.05 * y.next(), a = V(0, ROOF.high, at).addScaledVector(way, from + slip).addScaledVector(out, 0.02), b = V(0, ROOF.high, at + y.off(slip ? 0.09 : 0.02)).addScaledVector(way, from + slip + long).addScaledVector(out, 0.085 + 0.03 * y.next());
      y.board(a, b, w - 0.015, 0.035, out, y.next() < 0.02 ? '#9a4b35' : y.next() < 0.10 + 0.3 * (r / rows) ** 2 ? y.pick(MOSS) : y.pick(SLATE), { rough: 0.012 });
    }
    for (const z of [ROOF.front + 0.02, ROOF.back - 0.02]) y.board(V(-s * 0.16, ROOF.high + 0.18, z), V(s * (ROOF.x + 0.1), ROOF.low - 0.11, z), 0.2, 0.07, V(0, 0, Math.sign(z)), BEAM, { parts: 4 });
  }
  for (let i = 0; i < 9; i++) { const a = ROOF.back - 0.05 + ((ROOF.front - ROOF.back + 0.1) * i) / 9; y.board(V(y.off(0.03), ROOF.high + 0.04, a), V(y.off(0.03), ROOF.high + 0.05, a + 0.62), 0.3, 0.07, UP, y.pick(SLATE), { rough: 0.02 }); }

  // ---- windows, the door, and repairs ----
  const window_ = (at, out, w, h, shutters = true, glow = y.pick(GLOW)) => {
    const side = UP.clone().cross(out), tilt = y.off(0.04), put = (a, b) => at.clone().addScaledVector(side, a + b * tilt).addScaledVector(UP, b - a * tilt), on = (p, by) => p.addScaledVector(out, by);
    y.solid([put(-w / 2, 0), put(w / 2, 0), put(w / 2, h), put(-w / 2, h)].map((p) => on(p, 0.06)), [put(-w / 2, 0), put(w / 2, 0), put(w / 2, h), put(-w / 2, h)].map((p) => on(p, 0.10)), glow, { lit: true });
    for (const [a, b] of [[put(-w / 2 - 0.1, 0), put(w / 2 + 0.12, 0)], [put(-w / 2 - 0.08, h), put(w / 2 + 0.08, h)], [put(-w / 2, -0.03), put(-w / 2, h + 0.03)], [put(w / 2, -0.03), put(w / 2, h + 0.03)]]) y.board(on(a, 0.05), on(b, 0.05), 0.1, 0.12, out, BEAM);
    for (const [a, b] of [[put(0, 0), put(0, h)], [put(-w / 2, h * 0.52), put(w / 2, h * 0.52)]]) y.board(on(a, 0.09), on(b, 0.09), 0.04, 0.03, out, BEAM);
    if (shutters) for (const s of [-1, 1]) { const hang = s > 0 ? 0.13 : -0.02, x = s * (w / 2 + 0.08 + w * 0.28); for (const k of [-1, 0, 1]) y.board(on(put(x + k * w * 0.18 + hang * 0.4, -0.06 - Math.abs(hang)), 0.09), on(put(x + k * w * 0.18 - hang * 0.4, h + 0.04 - Math.abs(hang)), 0.09), w * 0.17, 0.03, out, '#4f6a66', { rough: 0.006 }); for (const b of [0.2, 0.75]) y.board(on(put(x - w * 0.27, h * b - hang), 0.115), on(put(x + w * 0.27, h * b - hang * 0.4), 0.115), 0.07, 0.03, out, '#3f5552'); }
  };
  window_(V(-1.25, 1.12, BODY.front), V(0, 0, 1), 0.62, 0.72, false, '#a8752f'); window_(V(0, 3.0, LOFT.front), V(0, 0, 1), 0.72, 0.85); window_(V(0, 4.95, LOFT.front - 0.03), V(0, 0, 1), 0.36, 0.4, false);
  for (const s of [-1, 1]) { window_(V(s * BODY.x, 1.1, -1.0 - 0.3 * s), V(s, 0, 0), 0.6, 0.72); window_(V(s * LOFT.x, 2.95, -0.1 - 0.9 * s), V(s, 0, 0), 0.55, 0.7, s < 0); } window_(V(0.5, 2.98, LOFT.back), V(0, 0, -1), 0.6, 0.7);
  for (let i = 0; i < 4; i++) y.board(V(0.55 + i * 0.245, DECK, BODY.front + 0.06), V(0.58 + i * 0.245, 2.02 + y.off(0.02), BODY.front + 0.06), 0.235, 0.05, V(0, 0, 1), '#5d3a2c', { rough: 0.008 });
  for (const h of [0.5, 1.72]) y.board(V(0.45, h, BODY.front + 0.11), V(1.4, h + y.off(0.06), BODY.front + 0.11), 0.13, 0.03, V(0, 0, 1), '#43291f'); y.board(V(0.55, 0.55, BODY.front + 0.11), V(1.3, 1.68, BODY.front + 0.11), 0.11, 0.025, V(0, 0, 1), '#43291f'); y.pole(V(1.27, 1.08, BODY.front + 0.1), V(1.27, 1.08, BODY.front + 0.22), 0.035, '#a58a45');
  for (const [a, b] of [[V(0.38, 0.1, 0), V(0.4, 2.12, 0)], [V(1.47, 0.1, 0), V(1.46, 2.12, 0)], [V(0.26, 2.1, 0), V(1.62, 2.14, 0)]]) y.board(a.setZ(BODY.front + 0.05), b.setZ(BODY.front + 0.05), 0.13, 0.12, V(0, 0, 1), BEAM);
  for (const [a, b, out] of [[V(-1.7, 3.0, LOFT.front + 0.07), V(-0.75, 3.55, LOFT.front + 0.07), V(0, 0, 1)], [V(BODY.x + 0.07, 1.7, 0.2), V(BODY.x + 0.07, 2.15, -0.75), V(1, 0, 0)], [V(-BODY.x - 0.07, 0.6, 0.6), V(-BODY.x - 0.07, 0.95, -0.2), V(-1, 0, 0)], [V(-LOFT.x - 0.07, 3.3, 0.9), V(-LOFT.x - 0.07, 3.05, -0.05), V(-1, 0, 0)], [V(-1.2, 1.3, BODY.back - 0.07), V(0.2, 1.75, BODY.back - 0.07), V(0, 0, -1)]]) y.board(a, b, 0.24, 0.04, out, '#b39a70', { rough: 0.02 });
  // Two timbers keep it from going any further over.
  for (const z of [-2.1, -0.3]) y.board(V(BODY.x + 0.5, 0, z), V(BODY.x + 0.02, 2.3, z + 0.1), 0.16, 0.14, V(1, 0, 0), '#6a543d', { parts: 2 });

  // ---- a stack of stones for a chimney ----
  let top = V(-1.25, 4.6, -1.75); for (let i = 0; i < 11; i++) { const h = 0.24 + 0.07 * y.next(), w = 0.66 - 0.012 * i; y.block(top, w + y.off(0.05), h - 0.02, w + y.off(0.05), y.pick(STONE), { turn: y.off(0.13) }); top = top.clone().add(V(-0.034 + y.off(0.03), h, y.off(0.03))); }
  y.block(top, 0.82, 0.12, 0.8, STONE[3], { turn: 0.1 }); for (const s of [-1, 1]) y.pole(top.clone().add(V(s * 0.17, 0.1, 0)), top.clone().add(V(s * 0.2, 0.55 + 0.12 * s, 0)), 0.13, '#8d4a33', { end: 0.115, n: 10 });
  const smoke = y.bend(top.clone().add(V(0.2, 0.7, 0)));

  // ---- the porch ----
  for (let i = 0; i < 9; i++) y.board(V(-2.15, DECK - 0.06, BODY.front + 0.16 + i * 0.235), V(2.15 + y.off(0.05), DECK - 0.06, BODY.front + 0.16 + i * 0.235), 0.222, 0.055, UP, wood(), { rough: 0.006, parts: 2 });
  y.block(V(0, 0, 2.0), 4.15, DECK - 0.06, 2.0, INSIDE); y.board(V(-2.16, 0.07, 3.02), V(2.16, 0.07, 3.02), 0.16, 0.05, V(0, 0, 1), BEAM, { parts: 2 }); y.block(V(0.95, 0, 3.0), 1.15, 0.1, 0.34, '#7b6a55', { turn: 0.05 });
  const post = [[-2.02, 2.9, 0.06], [0.2, 2.92, -0.05], [2.04, 2.88, 0.09]]; for (const [x, z, t] of post) { y.board(V(x, 0.1, z), V(x + t, 2.16, z), 0.13, 0.13, V(0, 0, 1), BEAM, { parts: 3 }); y.board(V(x + t * 0.8, 1.72, z + 0.05), V(x + t + 0.34, 2.12, z + 0.05), 0.08, 0.07, V(0, 0, 1), BEAM); }
  y.board(V(-2.3, 2.16, 2.97), V(2.34, 2.2, 2.97), 0.16, 0.14, V(0, 0, 1), BEAM, { parts: 4 });
  for (let i = 0; i < 15; i++) { if (i === 11) continue; const x = -2.28 + i * 0.325; y.board(V(x, 2.56, 1.0), V(x + y.off(0.03), 2.26 + y.off(0.02), 3.22 + y.off(0.09)), 0.315, 0.04, UP, y.pick(i % 6 === 4 ? MOSS : WOOD), { rough: 0.012, parts: 2 }); }
  for (const [a, b] of [[-1.98, 0.2], [1.5, 2.06]]) { y.board(V(a, 0.92, 2.95), V(b, 0.86 + y.off(0.05), 2.95), 0.09, 0.07, V(0, 0, 1), '#6a543d', { parts: 2 }); } for (let x = 1.62; x < 2; x += 0.19) y.board(V(x, 0.18, 2.97), V(x + y.off(0.04), 0.88, 2.97), 0.05, 0.05, V(0, 0, 1), wood());
  for (const x of [-1.78, -0.05]) y.board(V(x, 0.18, 2.97), V(x + y.off(0.05), 0.9, 2.97), 0.05, 0.05, V(0, 0, 1), wood());

  // ---- a lantern, firewood, a barrel and a bucket ----
  const lantern = V(0.28, 1.72, 2.72); y.pole(lantern.clone().add(V(0, 0.2, 0)), lantern.clone().add(V(0.02, 0.52, 0)), 0.008, '#2a2622', { n: 5 }); y.block(lantern.clone().add(V(0, 0.15, 0)), 0.17, 0.05, 0.17, '#2a2622'); y.block(lantern, 0.1, 0.15, 0.1, '#ffb347', { lit: true }); y.block(lantern.clone().add(V(0, -0.03, 0)), 0.15, 0.03, 0.15, '#2a2622');
  for (let r = 0; r < 3; r++) for (let i = 0; i < 5 - r; i++) y.pole(V(-2.28, 0.1 + r * 0.16, -2.5 + i * 0.19 + r * 0.09), V(-1.98, 0.1 + r * 0.16, -2.5 + i * 0.19 + r * 0.09 + y.off(0.02)), 0.088, '#6b4e35', { n: 7 });
  const barrel = V(1.72, DECK, 1.42); for (const [a, b, r, q] of [[0, 0.22, 0.2, 0.26], [0.22, 0.48, 0.26, 0.26], [0.48, 0.7, 0.26, 0.2]]) y.pole(barrel.clone().add(V(0, a, 0)), barrel.clone().add(V(0, b, 0)), r, '#7a5a3c', { end: q, n: 12 }); for (const h of [0.16, 0.5]) y.pole(barrel.clone().add(V(0, h, 0)), barrel.clone().add(V(0, h + 0.045, 0)), 0.262, '#4b4640', { n: 12 });
  y.pole(V(1.72, 0, 3.05).add(V(0.35, 0, -0.1)), V(2.1, 0.27, 2.95), 0.11, '#6d7478', { end: 0.15, n: 10 });
  for (let i = 0; i < 26; i++) { const s = y.next() < 0.5 ? -1 : 1, side = y.next() < 0.6, a = side ? V(s * (BODY.x + 0.2 + 0.2 * y.next()), 0, BODY.back + 4 * y.next()) : V(y.off(1.9), 0, BODY.back - 0.12 - 0.1 * y.next()); for (let k = 0; k < 3; k++) y.pole(a.clone().add(V(y.off(0.06), 0, y.off(0.06))), a.clone().add(V(y.off(0.16), 0.18 + 0.22 * y.next(), y.off(0.16))), 0.022, y.pick(['#6f8a3f', '#87994c', '#5d7a3b']), { end: 0.003, n: 3 }); }

  const group = new THREE.Group(), frame = new THREE.Mesh(y.geometry(), timber()), lights = glowing(y, 1.15); frame.castShadow = frame.receiveShadow = true; group.add(frame, lights);
  const puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }), 6), at = new THREE.Matrix4(); puffs.frustumCulled = false; group.add(puffs);
  const step = (t) => { for (let k = 0; k < 6; k++) { const s = (t * 0.13 + k / 6) % 1, size = 0.7 * (0.3 + 1.3 * s) * (1 - s ** 4); puffs.setMatrixAt(k, at.makeScale(size, size, size).setPosition(smoke.x + 1.3 * s * s, smoke.y + 3 * s, smoke.z + 0.2 * Math.sin(5 * s + k))); } puffs.instanceMatrix.needsUpdate = true; }; step(0);
  return { group, step, lamp: y.bend(lantern.clone()).add(V(0.5, 0.6, 1.7)) };          // its light comes from a little way off, or it would blind whoever sits beside it
}

const TIN = ['#39424c', '#414a52', '#333b45', '#4a4540'], RUST = ['#6b4028', '#7c4a2a', '#56382a'], AMBER = '#ffa83d', GREEN = '#58ff9c';
/** A shed of old tin and parts that nobody else wanted. Its front is open, and an old robot stands in it. */
export function shed(seed = 1, name = 'The elder') {
  const bend = (p) => { p.x += 0.045 * p.y + 0.02 * Math.sin(p.z * 2); p.z -= 0.02 * p.y; p.y -= 0.07 * ease(0.5, 2, p.y) * ease(0, 2.2, p.x); return p; }, y = new Yard(seed, bend), edge = { line: true };
  const X = 2.05, BACK = -1.95, FRONT = 0.95, top = (z) => 2.35 + 0.19 * (z - BACK);            // the roof rises to the front
  /** Corrugated sheet between two edges: `a` to `b` along the top of one end, and the same at the other. */
  const sheet = (a, b, c, d, out, color, waves) => { const at = (s, t) => a.clone().lerp(b, s).lerp(d.clone().lerp(c, s), t), n = waves * 4, off = (i) => 0.035 * Math.sin((i * Math.PI) / 2); for (let i = 0; i < n; i++) { const [s, e] = [i / n, (i + 1) / n], [p, q] = [off(i), off(i + 1)], put = (k, t, by) => at(k, t).addScaledVector(out, by); y.solid([put(s, 0, p), put(e, 0, q), put(e, 0, q - 0.015), put(s, 0, p - 0.015)], [put(s, 1, p), put(e, 1, q), put(e, 1, q - 0.015), put(s, 1, p - 0.015)], color); }
    const all = [a, b, c, d].map((p) => bend(p.clone().addScaledVector(out, 0.04))); all.forEach((p, i) => y.lines.push(...p.toArray(), ...all[(i + 1) % 4].toArray())); };
  y.block(V(0, 0, -0.45), 2 * X + 0.1, 0.05, 3.1, '#1b232c', edge);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const a = BACK + ((FRONT - BACK) * i) / 3, b = a + (FRONT - BACK) / 3 + 0.05, dip = y.off(0.05); sheet(V(s * X, 0.03, a), V(s * X, 0.03, b), V(s * X, top(b) + dip, b), V(s * X, top(a) + dip, a), V(s, 0, 0), y.next() < 0.4 ? y.pick(RUST) : y.pick(TIN), 5); }
  for (let i = 0; i < 4; i++) { const a = -X + i * X * 0.5, b = a + X * 0.5 + 0.05, h = top(BACK) + y.off(0.05); sheet(V(a, 0.03, BACK), V(b, 0.03, BACK), V(b, h, BACK), V(a, h, BACK), V(0, 0, -1), i === 1 ? RUST[0] : y.pick(TIN), 5); }
  for (let i = 0; i < 4; i++) { const a = -X - 0.22 + i * (X * 0.5 + 0.11), b = a + X * 0.5 + 0.16, curl = i === 3 ? 0.24 : 0.02 * i, over = FRONT + 0.55 + y.off(0.07), up = V(0, 0.03 * (i % 2), 0); sheet(V(a, top(BACK - 0.2) + 0.06, BACK - 0.2).add(up), V(b, top(BACK - 0.2) + 0.06, BACK - 0.2).add(up), V(b, top(over) + 0.06 + curl, over).add(up), V(a, top(over) + 0.06, over).add(up), UP, i % 2 ? y.pick(TIN) : y.pick(RUST), 5); }
  // Its posts are old resistors, with their bands.
  for (const [x, bands] of [[-X, ['#c0392b', '#d98d2b', '#3f6fb0', '#c9a24e']], [X, ['#3c8f5a', '#7d4f2a', '#c0392b', '#c9a24e']]]) { y.pole(V(x, 0, FRONT + 0.1), V(x, top(FRONT) + 0.02, FRONT + 0.1), 0.045, '#9aa3ab', { n: 8 }); y.pole(V(x, 0.45, FRONT + 0.1), V(x, 1.95, FRONT + 0.1), 0.13, '#8d7c5c', { n: 10 }); bands.forEach((color, i) => y.pole(V(x, 0.68 + i * 0.3, FRONT + 0.1), V(x, 0.78 + i * 0.3, FRONT + 0.1), 0.138, color, { n: 10 })); }
  y.board(V(-X - 0.1, top(FRONT) - 0.06, FRONT + 0.1), V(X + 0.1, top(FRONT) - 0.06, FRONT + 0.1), 0.14, 0.12, V(0, 0, 1), '#2a333d', edge);
  // Plates where the rain came in, and a chip nailed up over the way in.
  for (const [a, b, out] of [[V(X + 0.05, 1.0, -0.9), V(X + 0.05, 1.35, 0.1), V(1, 0, 0)], [V(-X - 0.05, 0.5, -1.4), V(-X - 0.05, 0.7, -0.5), V(-1, 0, 0)], [V(-0.9, 1.3, BACK - 0.05), V(0.3, 1.1, BACK - 0.05), V(0, 0, -1)]]) y.board(a, b, 0.46, 0.03, out, y.pick(RUST), edge);
  y.board(V(-0.52, top(FRONT) - 0.02, FRONT + 0.24), V(0.56, top(FRONT) + 0.04, FRONT + 0.24), 0.36, 0.1, V(0, 0, 1), '#10161d', edge); for (let i = 0; i < 7; i++) for (const s of [-1, 1]) y.board(V(-0.42 + i * 0.15, top(FRONT) + 0.01 + s * 0.17, FRONT + 0.28), V(-0.42 + i * 0.15, top(FRONT) + 0.01 + s * 0.26, FRONT + 0.3), 0.05, 0.02, V(0, 0, 1), '#a9b3ba');
  // ---- inside: a bench with an old tube on it that still draws its wave, and shelves of spares ----
  y.board(V(-1.75, 0.78, -1.46), V(1.75, 0.78, -1.46), 0.68, 0.06, UP, '#4b3a2c', edge); for (const x of [-1.65, 1.65]) y.block(V(x, 0.05, -1.5), 0.08, 0.74, 0.6, '#2a333d');
  y.block(V(-0.95, 0.84, -1.5), 0.78, 0.62, 0.52, '#2d3a3a', edge); y.board(V(-1.25, 1.17, -1.235), V(-0.75, 1.17, -1.235), 0.44, 0.015, V(0, 0, 1), '#06140d'); for (const h of [1.03, 1.15, 1.27]) y.pole(V(-0.63, h, -1.24), V(-0.63, h, -1.2), 0.03, '#a9b3ba');
  for (let i = 0; i < 22; i++) { const f = (k) => V(-1.22 + k * 0.0205, 1.17 + 0.15 * Math.sin(k * 0.75) * Math.sin(k * 0.143), -1.212); y.board(f(i), f(i + 1), 0.016, 0.004, V(0, 0, 1), GREEN, { lit: true }); }
  for (const h of [1.55, 1.95]) y.board(V(-0.2, h, -1.66), V(1.8, h - 0.05, -1.66), 0.34, 0.035, UP, '#6a543d'); for (let i = 0; i < 13; i++) { const x = -0.05 + 0.29 * (i % 7), h = i < 7 ? 1.57 : 1.97, k = y.next(); if (k < 0.5) y.pole(V(x, h - 0.03, -1.66), V(x, h + 0.12 + 0.1 * y.next(), -1.66), 0.06, y.pick(['#3f6fb0', '#8d7c5c', '#59626d', '#7c4a2a']), { n: 9 }); else y.block(V(x, h - 0.03, -1.66), 0.18, 0.08 + 0.1 * y.next(), 0.2, y.pick(['#10161d', '#2d4a3a', '#59626d']), { turn: y.off(0.3) }); }
  y.block(V(0.75, 0.84, -1.45), 0.5, 0.13, 0.4, '#5a636c', { turn: 0.3, ...edge }); y.pole(V(1.35, 0.84, -1.5), V(1.35, 0.95, -1.5), 0.1, '#7a4a2a', { n: 10 });
  // ---- on the roof: two valves that still glow, a loop aerial, and a cable down to the board ----
  const glass = [], valve = (x, z, size) => { const h = top(z) + 0.08, at = (k) => V(x, h + k * size, z); y.pole(at(0), at(0.16), 0.15 * size, '#14181d', { n: 12 }); y.pole(at(0.16), at(0.2), 0.16 * size, '#a9b3ba', { n: 12 }); y.pole(at(0.2), at(0.66), 0.02 * size, '#4b535b', { n: 6 }); for (const s of [-1, 1]) y.pole(at(0.2).add(V(s * 0.1 * size, 0, 0)), at(0.66).add(V(s * 0.05 * size, 0, 0)), 0.024 * size, '#ff8a2a', { n: 5, lit: true }); y.pole(at(0.66), at(0.7), 0.1 * size, '#a9b3ba', { n: 10 }); glass.push([y.bend(at(0.2)), size]); };
  valve(-1.3, -0.9, 1.15); valve(-0.72, -1.2, 0.85); const mast = V(1.35, top(-1) + 0.05, -1.0); y.pole(mast, mast.clone().add(V(0.1, 1.5, 0)), 0.028, '#9aa3ab', { n: 6 }); for (let i = 0; i < 16; i++) { const f = (k) => mast.clone().add(V(0.1 + 0.34 * Math.sin((k * Math.PI) / 8), 1.1 - 0.34 * Math.cos((k * Math.PI) / 8), 0)); y.pole(f(i), f(i + 1), 0.016, AMBER, { n: 4, lit: true }); }
  const wire = new THREE.CatmullRomCurve3([V(0.9, top(-1.6) + 0.1, -1.66), V(1.7, top(-1.9) + 0.15, -2.1), V(2.25, 1.6, -2.15), V(2.3, 0.3, -2.0), V(2.3, 0.04, -1.2)]).getPoints(18); for (let i = 0; i < 18; i++) y.pole(wire[i], wire[i + 1], 0.03, '#14181d', { n: 6 });
  // ---- a lamp on a flex over whoever stands here, and what is left by the door ----
  const lamp = V(0.35, top(0.5) - 0.5, 0.55); y.pole(lamp.clone().add(V(0, 0.1, 0)), lamp.clone().setY(top(0.5)), 0.01, '#14181d', { n: 5 }); y.pole(lamp.clone().add(V(0, -0.02, 0)), lamp.clone().add(V(0, 0.12, 0)), 0.16, '#5a3a26', { end: 0.04, n: 12 }); y.pole(lamp.clone().add(V(0, -0.08, 0)), lamp, 0.05, '#ffd9a0', { n: 8, lit: true });
  y.pole(V(-1.75, 0, 1.35), V(-1.75, 0.62, 1.35), 0.2, '#2f4f7a', { n: 14, ...{} }); y.pole(V(-1.75, 0.5, 1.35), V(-1.75, 0.56, 1.35), 0.206, '#c9d2da', { n: 14 }); y.pole(V(1.72, 0.17, 1.15), V(1.72, 0.17, 1.6), 0.17, '#7c4a2a', { n: 12 }); for (const z of [1.13, 1.58]) y.pole(V(1.72, 0.17, z), V(1.72, 0.17, z + 0.05), 0.24, '#8d7c5c', { n: 14 });

  const group = new THREE.Group(), tin = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide }); new Outlines(group, [{ shape: { solid: y.geometry(), edges: Float32Array.from(y.lines) }, at: new THREE.Matrix4(), color: new THREE.Color(AMBER), dim: 0.55 }], tin); group.add(glowing(y, 1.3));
  for (const [at, size] of glass) { const bulb = new THREE.Mesh(new THREE.LatheGeometry([[0.14, 0], [0.17, 0.12], [0.17, 0.42], [0.11, 0.56], [0.03, 0.62], [0, 0.66]].map(([r, h]) => new THREE.Vector2(r * size, h * size)), 20), new THREE.MeshStandardMaterial({ color: '#ffce9a', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide })); bulb.position.copy(at); group.add(bulb); }
  const h = top(FRONT) + 0.01, plate = signBoards([{ text: name, x: 0, y: 0, z: 0, w: 1.0, h: 0.26 }], { cols: 1, cw: 400, ch: 104, font: 62, bg: '#10161d', fg: '#ffc27a' }); plate.position.copy(y.bend(V(0.02, h - 0.13, FRONT + 0.36))); plate.rotation.z = 0.055; plate.material.emissiveIntensity = 0.5; group.add(plate);
  const light = new THREE.PointLight('#ffb35c', 5, 6, 1.6); light.position.copy(y.bend(lamp.clone())).add(V(0, -0.15, 0.1)); group.add(light);
  return { group, step: (t) => { light.intensity = 5 * (Math.sin(t * 7.3) * Math.sin(t * 2.1) > 0.93 ? 0.45 : 1); }, lamp: null };
}
export const BUILD = { house, shed };
