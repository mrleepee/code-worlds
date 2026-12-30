// The temple: another world for the same code. temple-plan.js says where everything stands, and this builds it in stone.
// It answers to the same names as buildWorld in world.js, so that the page can load either.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float } from './light.js';
import { Nav } from './nav.js';
import { boroughsOf, isles } from './temple-isles.js';
import { area, BANK, facing, ISLAND, lawnsOf } from './temple-plan.js';
import { lightSigns, ripples, signBoards } from './world.js';

const C = (c) => new THREE.Color(c), V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion();
const SAND = C('#b9a37c'), SANDL = C('#d2bd93'), LATER = C('#a8694a'), LATERL = C('#c48a62'), ROOF = C('#8d8468'), ROOFPY = C('#8b5a44'), DARK = C('#3d3528'), PAVING = C('#a8946c');
const tone = (id) => (id.endsWith('.py') ? [LATER, LATERL, ROOFPY] : [SAND, SANDL, ROOF]);

/** Stone: courses, joints and stains worked out from where the point is, so nothing needs a texture. */
function stone(courses = true) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 wq = vec4(position, 1.);\n#ifdef USE_INSTANCING\nwq = instanceMatrix * wq;\n#endif\nvW = wq.xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float nn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { vec3 nw = abs(normalize(cross(dFdx(vW), dFdy(vW)))); vec2 q = nw.y > .75 ? vW.xz : vec2(nw.x > nw.z ? vW.z : vW.x, vW.y);
        diffuseColor.rgb *= .74 + .42 * (nn(q * .22) * .6 + nn(q * .9) * .4);
        ${courses ? `float ro = floor(q.y / .62); vec2 b = vec2(q.x / 1.5 + mod(ro, 2.) * .5, q.y / .62), e = abs(fract(b) - .5); float w = fwidth(b.y), near = 1. - smoothstep(.06, .34, w);
        diffuseColor.rgb *= 1. - .36 * max(smoothstep(.45 - w, .49, e.y), smoothstep(.475 - w * .5, .495, e.x)) * near; diffuseColor.rgb *= 1. + (hh(floor(b)) - .5) * .2 * near;` : ''}
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.72, .86, .66), smoothstep(.62, .9, nn(q * .13 + 7.)) * .55); }`);
  };
  m.customProgramCacheKey = () => `stone${courses}`; return m;
}

/** Collects coloured solids into one geometry. */
class Pile {
  constructor() { this.parts = []; }
  add(geo, color, at = [0, 0, 0], turn = 0, frame = null) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(); for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(turn).setPosition(...at)); if (frame) g.applyMatrix4(frame);
    const n = g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) color.toArray(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); this.parts.push(g); return this;
  }
  box(w, h, d, color, at, frame = null) { return this.add(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), color, at, 0, frame); }
  geometry() { const g = mergeGeometries(this.parts); g.computeVertexNormals(); return g; }
}
const frameAt = (x, y, z, turn) => new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z), side = (q) => new THREE.Matrix4().makeRotationY(facing(q)), sideOf = ({ x, z }, q) => side(q).setPosition(x, 0, z);        // side q of a square around the middle of the world, and of an island

/** A corbelled roof: curved shoulders and a sharp ridge. */
function vault(length, half, rise) {
  const s = new THREE.Shape([[1, 0], [1, 0.12], [0.9, 0.4], [0.7, 0.66], [0.42, 0.85], [0.13, 0.94], [0.09, 1.08], [-0.09, 1.08], [-0.13, 0.94], [-0.42, 0.85], [-0.7, 0.66], [-0.9, 0.4], [-1, 0.12], [-1, 0]].map(([x, y]) => new THREE.Vector2(x * half, y * rise)));
  return new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false }).translate(0, 0, -length / 2).rotateY(Math.PI / 2);
}
function pediment(w, h, t = 0.5) {
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.quadraticCurveTo(-w * 0.52, h * 0.5, -w * 0.22, h * 0.62); s.quadraticCurveTo(-w * 0.08, h * 0.7, 0, h * 1.08); s.quadraticCurveTo(w * 0.08, h * 0.7, w * 0.22, h * 0.62); s.quadraticCurveTo(w * 0.52, h * 0.5, w / 2, 0);
  return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 5 });
}
const REDENT = [0, 1, 2, 3].flatMap((k) => [[1, -0.42], [1, 0.42], [0.88, 0.42], [0.88, 0.66], [0.78, 0.66], [0.78, 0.78], [0.66, 0.78], [0.66, 0.88], [0.42, 0.88]].map(([x, z]) => { const c = [1, 0, -1, 0][k], s = [0, 1, 0, -1][k]; return [x * c - z * s, x * s + z * c]; }));
/** A tower: tiers that step in along a bud, and a lantern where the point would be. Returns how high the lantern is. */
function tower(pile, x, y, z, R, H, wall, trim, tiers = 8) {
  const at = (t) => R * (1 + 0.13 * Math.sin(Math.PI * t * 1.15)) * (1 - t ** 2.3) ** 0.72, rings = [], top = H * 0.9, pos = [], n = REDENT.length;
  for (let i = 0; i < tiers; i++) { const r = at(i / tiers), y0 = top * (1 - (1 - i / tiers) ** 1.12), d = top * (1 - (1 - (i + 1) / tiers) ** 1.12) - y0; rings.push([y0, r * 0.95], [y0 + d * 0.6, r * 0.95], [y0 + d * 0.66, r * 1.05], [y0 + d * 0.84, r * 1.07], [y0 + d, r * 0.98]); }
  const pt = (k, j) => { const [yy, r] = rings[k], [a, b] = REDENT[j % n]; return [a * r, yy, b * r]; };
  for (let k = 0; k < rings.length - 1; k++) for (let j = 0; j < n; j++) { const a = pt(k, j), b = pt(k, j + 1), c = pt(k + 1, j + 1), d = pt(k + 1, j); pos.push(...a, ...c, ...b, ...a, ...d, ...c); }
  const g = new THREE.BufferGeometry(), c = R * 0.26; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); pile.add(g, wall, [x, y, z]);
  pile.add(new THREE.CylinderGeometry(c * 1.15, c * 1.7, H * 0.05, 8), trim, [x, y + top, z]).add(new THREE.CylinderGeometry(c * 0.25, c * 1.25, H * 0.05, 8), trim, [x, y + top + H * 0.105, z]);
  return y + top + H * 0.055;
}

/** One straight stretch of gallery, wall at the back and open to the front. `G` is the side it stands on. */
function wing(pile, id, G, from, to, out, y) {
  const [wall, light, roof] = tone(id), L = to - from, F = G.clone().multiply(frameAt((from + to) / 2, y, out, 0));
  pile.box(L, 0.12, 7, light, [0, 0, 0], F).box(L, 5, 0.7, wall, [0, 0.1, -2.6], F).box(L, 0.35, 0.9, light, [0, 3.9, -2.55], F).box(L, 0.4, 0.95, light, [0, 0.1, -2.55], F);
  pile.box(L, 0.75, 1, light, [0, 4.45, 2.5], F).box(L, 0.22, 7.2, light, [0, 5.2, 0], F).add(vault(L, 3.5, 3), roof, [0, 5.4, 0], 0, F);
  for (const s of [-1, 1]) pile.box(0.55, 5, 1.3, light, [s * (L / 2 - 0.28), 0.1, -2], F).add(pediment(7.6, 3.9, 0.5).rotateY(Math.PI / 2), light, [s * (L / 2 - 0.28) - 0.25, 5.4, 0], 0, F);     // where one module ends and the next begins
}

const shape = (build) => { const p = new Pile(); build(p); return p.geometry(); };
const pillar = () => shape((p) => p.box(0.72, 0.35, 0.72, SANDL, [0, 0, 0]).box(0.46, 3.6, 0.46, SANDL, [0, 0.35, 0]).box(0.62, 0.18, 0.62, SANDL, [0, 3.8, 0]).box(0.8, 0.5, 0.8, SANDL, [0, 3.98, 0]));
/** Roots over the eaves, a pale trunk and a high crown. */
const strangler = () => shape((p) => {
  const bark = C('#b9b49c'), leaf = [C('#5f7d3a'), C('#77934a'), C('#4d6b35')];
  const tube = (pts, r0, r1) => { const c = new THREE.CatmullRomCurve3(pts.map((a) => V(...a))), n = 7, g = new THREE.TubeGeometry(c, n, 1, 5, false), a = g.attributes.position; for (let i = 0; i <= n; i++) { const o = c.getPointAt(i / n), r = r0 + ((r1 - r0) * i) / n; for (let j = 0; j <= 5; j++) { const k = i * 6 + j; a.setXYZ(k, o.x + (a.getX(k) - o.x) * r, o.y + (a.getY(k) - o.y) * r, o.z + (a.getZ(k) - o.z) * r); } } p.add(g, bark); };
  tube([[0, 0, 0], [0.4, 5, 0.1], [-0.2, 10, 0.3], [0.5, 15, 0]], 1.05, 0.4); tube([[0, 9, 0.2], [2, 12, 0.6], [4.6, 14.5, 1]], 0.4, 0.15); tube([[0, 10, 0.2], [-2.4, 12.6, -0.6], [-4.4, 15, -1]], 0.4, 0.15);
  for (const [x, w] of [[-2.6, 0.5], [1.6, -0.6]]) tube([[0, 1.4, 0], [x * 0.4, 0.8, -1.6], [x * 0.8, -1.8, -3.4], [x + w, -7, -3.7]], 0.5, 0.2);        // down the back, clear of the pillars
  for (const [i, [x, y, z, r]] of [[0.4, 17, 0, 3.6], [4.8, 15.6, 1.2, 2.7], [-4.6, 16.2, -1, 2.9], [2.2, 18.6, -1.8, 2.5], [-1.8, 19, 1.4, 2.6], [1, 16.2, 3, 2.3]].entries()) p.add(new THREE.IcosahedronGeometry(r, 1).scale(1, 0.62, 1), leaf[i % 3], [x, y, z]);
});
const palm = () => shape((p) => { p.add(new THREE.CylinderGeometry(0.3, 0.5, 17, 6).translate(0, 8.5, 0), C('#8a7858')); for (let i = 0; i < 26; i++) p.add(new THREE.ConeGeometry(1.25, 3.4, 5).scale(1, 1, 0.24).translate(0, 2.6, 0).rotateZ(-Math.PI / 2 + (i / 26) * 2.1 - 0.75).rotateY(i * 2.4), i % 3 ? C('#587640') : C('#7b9450'), [0, 17, 0]); });
const bush = () => shape((p) => { for (const [x, y, z, r, c] of [[0, 5, 0, 5.4, '#54703a'], [4, 3.6, 2, 4, '#64803f'], [-4.4, 4, -1, 4.4, '#4a6636']]) p.add(new THREE.IcosahedronGeometry(r, 1), C(c), [x, y, z]); });

export function buildTemple(scene, data) {
  const laid = isles(data.modules, boroughsOf(data)), { places, lake } = laid, several = laid.isles.length > 1, home = new Map(laid.isles.flatMap((i) => [...i.places.keys()].map((id) => [id, i]))), nav = new Nav(laid.bounds), hard = stone(), soft = stone(false);
  for (const { box, height, y } of laid.walls) nav.add(box, y + height);
  // What the view must not go through or be stopped behind: thick things, and roofs, which begin above your head.
  const solids = [], solid = ([x0, z0, x1, z1], base, height) => solids.push({ x0, z0, x1, z1, base, height });
  for (const { box, y, height } of laid.walls) if (height >= 3 && Math.min(box[2] - box[0], box[3] - box[1]) >= 1) solid(box, y, y + height);
  const tall = [], over = (x, z, half, height, soft = false) => tall.push({ x0: x - half, z0: z - half, x1: x + half, z1: z + half, height, soft });         // what the carpet flies over
  const random = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(4711), signs = [], lanterns = [], trees = [], posts = new Map();
  const put = (pile, material = hard, shadow = true) => { const m = new THREE.Mesh(pile.geometry(), material); m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m; };
  const many = (geometry, material, list, place, shadow = true) => { const m = new THREE.InstancedMesh(geometry, material, list.length); list.forEach((p, i) => m.setMatrixAt(i, place(p))); m.castShadow = shadow; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); return m; };
  const styles = new Map(data.districts.map((d) => [d.id, { borough: d.borough, roof: d.color, wall: d.wall, shape: d.shape }]));
  const modules = Object.entries(data.modules).map(([id, m]) => { const file = id.split('/').pop(); return Object.assign(m, { id, name: m.name ?? file.slice(0, file.lastIndexOf('.')), ...styles.get(m.district) }); });

  // ---- what each module is ----
  for (const m of modules) {
    const isle = home.get(m.id), { wall: WALL } = isle.size, land = (...a) => { const [x0, z0, x1, z1] = area(...a); return [x0 + isle.x, z0 + isle.z, x1 + isle.x, z1 + isle.z]; }, on = (q) => sideOf(isle, q), at = places.get(m.id), pile = new Pile(), [wall, light, roof] = tone(m.id), { x, z } = at.middle, y = at.y, sign = (q, along, out, high, w) => { const p = new THREE.Vector3(along, 0, out).applyMatrix4(on(q)); signs.push({ text: m.name, x: p.x, y: high, z: p.z, w, h: w * 0.13, r: facing(q), bg: m.roof }); };
    if (at.kind === 'gallery') {
      for (const s of at.stretches) { solid(land(s.q, s.from, s.to, s.out - 2.9, s.out + 2.8), y, y + 8.4); wing(pile, m.id, on(s.q), s.from, s.to, s.out, y); if (s === at.main || s.to - s.from > 6) sign(s.q, (s.from + s.to) / 2, s.out + 3.04, y + 4.4, Math.min(6.2, s.to - s.from - 0.6)); }
      if (!m.tests) { const { q, from, to, out } = at.main; for (let k = 0, n = Math.max(1, Math.round((to - from) / 26)); k < n; k++) { const p = V(from + ((k + 0.5) / n) * (to - from), 0, out - 0.6).applyMatrix4(on(q)); trees.push([p.x, y + 7.4, p.z, facing(q)]); } }
    } else if (at.kind === 'summit') {
      const { half, first } = at, R = first ? 5 : 3.3, base = first ? 8 : 5, ps = first ? 1.05 : 0.9, F = frameAt(x, y, z, 0), high = 0.12 + 4.5 * ps;
      pile.box(half * 2 + 0.8, 0.12, half * 2 + 0.8, light, [0, 0, 0], F).box(half * 2 - 1.8, high, half * 2 - 1.8, wall, [0, 0, 0], F).box(half * 2 + 1, 0.5, half * 2 + 1, light, [0, high, 0], F).box(R * 1.8, base, R * 1.8, wall, [0, high, 0], F);
      for (let q = 0; q < 4; q++) { const G = F.clone().multiply(side(q)); pile.add(vault(half * 2, 1.5, 1.6), roof, [0, high + 0.5, half - 1.6], 0, G).add(pediment(R * 1.5, first ? 4.8 : 3.4), light, [0, high + 0.5, half - 0.4], 0, G).box(R * 0.62, 3.2, 0.2, DARK, [0, 0.1, half - 0.95], G); }
      lanterns.push([x, tower(pile, x, y + high + base - 1, z, R, first ? 26 : 18, wall, light, first ? 10 : 8), z, first ? 1.3 : 0.8]);
      for (const q of new Set(at.posts.map((p) => [0, 1, 2, 3].find((k) => facing(k) === p.r)))) { const p = V(0, 0, half + 0.56).applyMatrix4(side(q)); signs.push({ text: m.name, x: x + p.x, y: y + high - 0.2, z: z + p.z, w: 4.4, h: 0.58, r: facing(q), bg: m.roof }); }
      if (!m.tests) trees.push([x + 1.6, y + high + 1.4, z - 2, Math.PI]);
    } else if (at.kind === 'gate') {
      const { q, mid, first, wings } = at, F = on(q).multiply(frameAt(mid, y, WALL, 0));
      for (const [a, b] of wings) { wing(pile, m.id, on(q), a, b, WALL, y); solid(land(q, a, b, WALL - 2.9, WALL + 2.8), y, y + 8.4); }
      solid(land(q, mid - 4.7, mid + 4.7, WALL - 4.7, WALL + 4.7), y + 6.2, y + 24);
      for (const s of [-1, 1]) pile.box(1.8, 6.4, 5.5, light, [s * 3.7, 0, -1.75], F).box(0.8, 6.4, 0.8, light, [s * 4, 0, 4], F);
      pile.box(9.4, 1, 9.4, light, [0, 6.2, 0], F).box(7.4, 2, 7.4, wall, [0, 7.2, 0], F).add(pediment(10.5, 5.6, 0.7), light, [0, 6.8, 4.2], 0, F).add(pediment(10.5, 5.6, 0.7), light, [0, 6.8, -4.9], 0, F);
      lanterns.push([x, tower(pile, x, y + 9, z, first ? 5 : 3.4, first ? 14 : 8, wall, light, first ? 7 : 5), z, 0.8]); sign(q, mid, WALL + 4.95, y + 6.35, 6.2);
      if (!m.tests) for (const s of [-1, 1]) { const p = V(mid + (s * at.long) / 3.2, 0, WALL - 0.6).applyMatrix4(on(q)); trees.push([p.x, y + 7.4, p.z, facing(q)]); }
    } else if (at.kind === 'test') {
      const { high } = at, F = frameAt(x, y, z, 0);
      pile.box(4, high, 4, LATERL, [0, 0, 0], F).box(4.8, 0.5, 4.8, SANDL, [0, high, 0], F).add(new THREE.ConeGeometry(3.6, 2.4, 4).rotateY(Math.PI / 4), ROOFPY, [0, high + 4, 0], 0, F).box(1.5, 2.6, 0.2, DARK, [0, 0, 2], F.clone().multiply(new THREE.Matrix4().makeRotationY(at.door.turn)));
      for (const a of [-1.6, 1.6]) for (const b of [-1.6, 1.6]) pile.box(0.5, 2.4, 0.5, SANDL, [a, high + 0.5, b], F);
      lanterns.push([x, y + high + 1.5, z, 0.5]); const p = V(0, 0, 2.12).applyAxisAngle(UP, at.door.turn); signs.push({ text: m.name, x: x + p.x, y: y + 3, z: z + p.z, w: 3.8, h: 0.5, r: at.door.turn, bg: m.roof });
    } else {
      const { half, deep, q } = at, F = frameAt(x, y, z, facing(q));
      pile.box(half * 2 + 3, 0.1, deep * 2 + 3, light, [0, 0, 0], F).box(half * 2 - 2.4, 4.9, deep * 2 - 2.6, wall, [0, 0, 0], F).box(half * 2 + 0.9, 0.6, deep * 2 + 0.9, light, [0, 4.5, 0], F).add(vault(half * 2 + 0.4, deep + 0.2, 3.1), roof, [0, 5.1, 0], 0, F).box(1.8, 3, 0.2, DARK, [0, 0.1, deep - 1.28], F);
      for (const s of [-1, 1]) pile.add(pediment(deep * 2.4, 4).rotateY(Math.PI / 2), light, [s * (half + 0.1) - 0.25, 5.1, 0], 0, F);
      const p = V(0, 0, deep + 0.5).applyAxisAngle(UP, facing(q)); signs.push({ text: m.name, x: x + p.x, y: y + 4.5, z: z + p.z, w: Math.min(5, half * 2), h: 0.6, r: facing(q), bg: m.roof });
      solid(land(q, at.along - half - 0.5, at.along + half + 0.5, at.out - deep - 0.5, at.out + deep + 0.5), y + 4.5, y + 8.5);
      if (!m.tests) trees.push([x, y + 6.6, z, facing(q)]);
    }
    put(pile);
    // The nearest things to a building's walls, for what is drawn from roof to roof and for how near you are.
    const box = at.areas.reduce((best, a) => ((a[2] - a[0]) * (a[3] - a[1]) > (best[2] - best[0]) * (best[3] - best[1]) ? a : best));
    Object.assign(m, { x, z, y, w: box[2] - box[0], d: box[3] - box[1], h: at.roof, place: at, areas: at.areas, door: at.door, benches: at.posts.map((p) => ({ x: p.x, z: p.z, r: p.r, fn: m.fns[p.fn] })) });
    if (at.kind !== 'test') for (const p of at.posts) { p.tall = at.kind === 'summit' ? 0.96 : 1; (posts.get(isle) ?? posts.set(isle, []).get(isle)).push(p); }
  }
  const column = pillar(); for (const list of posts.values()) many(column, soft, list, (p) => M4.compose(V(p.x, p.y, p.z), Q.setFromAxisAngle(UP, p.r), V(p.size, p.tall, p.size)));
  for (const [x, y, z] of trees) over(x, z, 5.5, y + 23, true);
  if (trees.length) many(strangler(), soft, trees, ([x, y, z, turn]) => M4.compose(V(x, y, z), Q.setFromAxisAngle(UP, turn), V(0.9, 0.86 + random() * 0.25, 0.9)));

  // ---- what no module owns: platforms, stairs, the gates between galleries, corner towers and the outer wall ----
  /** A causeway from `from` to `to` metres along a side, `half` wide on each side of its middle. */
  const bridge = (pile, F, half, from, to) => {
    pile.box(half * 2 + 3.2, 4.6, to - from + 1, SAND, [0, -2.45, (from + to) / 2], F).box(half * 2 + 1.6, 0.1, to - from + 1, PAVING, [0, 2.15, (from + to) / 2], F);
    for (const s of [-1, 1]) for (let z = from; z < to; z += 3.2) pile.box(0.4, 0.8, 0.4, SANDL, [s * (half + 0.6), 2.2, z], F).box(0.42, 0.34, Math.min(3.3, to - z + 0.5), SAND, [s * (half + 0.6), 2.95, z + Math.min(3, to - z) / 2], F);
  };
  const earth = new Pile(), palms = [], bushes = [];
  for (const isle of laid.isles) {
    const plain = new Pile(), { levels, open, size, ways } = isle, { wall: WALL, shore: SHORE } = size, on = (q) => sideOf(isle, q), mid = frameAt(isle.x, 0, isle.z, 0), foot = levels.length ? levels[0].p + levels[0].run : 0;
    const land = (...a) => { const [x0, z0, x1, z1] = area(...a); return [x0 + isle.x, z0 + isle.z, x1 + isle.x, z1 + isle.z]; };
    for (const R of levels) {
      const H = R.y - R.from, step = H / 3, rise = Math.round(H / 0.42);
      for (let i = 0; i < 3; i++) { const p = (R.p - (i - 2) * 0.35) * 2 - 0.4; plain.box(p + 0.5, step * 0.22, p + 0.5, SANDL, [0, R.from + step * (i + 0.78) - (i === 2 ? 0.01 : 0), 0], mid).box(p, step * 0.8, p, SAND, [0, R.from + step * i, 0], mid); }
      for (let q = 0; q < 4; q++) {
        const F = on(q);
        for (let i = 0; i < rise; i++) plain.box(7, (H * (i + 1)) / rise, R.run / rise + 0.02, SANDL, [0, R.from, R.p + R.run - ((i + 0.5) * R.run) / rise], F);
        for (const s of [-1, 1]) plain.box(1, H * 0.62, R.run * 0.7, SAND, [s * 4, R.from, R.p + R.run * 0.32], F).box(1.4, 0.4, 1.4, SANDL, [s * 4, R.from + H * 0.62, R.p + R.run * 0.55], F).box(R.p - 4.3, 0.7, 0.4, SANDL, [(s * (R.p + 3.9)) / 2, R.y, R.p - 0.05], F);
        if (!R.h) continue;
        const G = on(q).multiply(frameAt(0, R.y, R.h, 0)), k = on(q).multiply(frameAt(R.h, R.y, R.h, 0)), corner = V(R.h, 0, R.h).applyMatrix4(on(q));
        for (const s of [-1, 1]) plain.box(1.3, 5.6, 4.6, SANDL, [s * 3.35, 0, -1.8], G).box(0.7, 5.6, 0.7, SANDL, [s * 3.05, 0, 3.75], G);
        plain.box(8, 0.9, 8.6, SANDL, [0, 5.4, 0], G).add(vault(8.6, 4, 3.2), ROOF, [0, 6.3, 0], Math.PI / 2, G).add(pediment(9.2, 5, 0.6), SANDL, [0, 6, 4.1], 0, G).add(pediment(9.2, 5, 0.6), SANDL, [0, 6, -4.7], 0, G);
        solid(land(q, -4.3, 4.3, R.h - 4.7, R.h + 4.7), R.y + 5.4, R.y + 10.5); plain.box(6.4, 6, 6.4, SAND, [0, 0, 0], k); tower(plain, corner.x, R.y + 5.8, corner.z, 3.3, 6.5, SAND, SANDL, 4);
        lanterns.push([...V(0, R.y + 4.4, R.h).applyMatrix4(on(q)).toArray(), 0.35]);
      }
    }
    for (const { q, from, to } of open) { const L = to - from, at = [(from + to) / 2, ISLAND, WALL]; plain.box(L, 5.4, 1.6, LATER, at, on(q)).box(L, 0.6, 2.3, SANDL, [at[0], ISLAND + 5.4, WALL], on(q)).box(L, 0.7, 0.64, LATERL, [at[0], ISLAND + 6, WALL], on(q)); }
    // the shore, the paths, and the stairs up to the causeways
    for (let i = 0; i < 3; i++) for (let q = 0; q < 4; q++) plain.box((SHORE + 1.2 * i) * 2, 0.62, 1.3, SAND, [0, 0.88 - 0.62 * i, SHORE + 1.2 * i], on(q));
    const path = Math.max(foot - 0.5, 0); if (WALL - path > 12) plain.box(9, 0.04, WALL + 12.5 - path, PAVING, [0, ISLAND, (WALL + 12.5 + path) / 2], on(0));
    if (several) for (let q = 0; q < 4; q++) plain.box((WALL + 11) * 2, 0.03 - (q % 2) * 0.005, 5, PAVING, [0, ISLAND, WALL + 8.5], on(q)); else plain.box(60, 0.03, 10, PAVING, [0, ISLAND, WALL + 11]);
    for (const { q, half } of ways) for (let i = 0; i < 8; i++) plain.box(half * 2 + 0.8, 0.4, 0.52, SANDL, [0, ISLAND + ((i + 1) / 8) * 0.75 - 0.4, SHORE - 4 + (i + 0.5) / 2], on(q));
    // Whose temple it is, on a stone where each causeway comes in.
    if (several) for (const { q, half } of ways) { const at = [half + 5.4, ISLAND, SHORE - 1], p = V(at[0], 0, SHORE - 0.6).applyMatrix4(on(q)); plain.box(8, 3.4, 0.7, SANDL, at, on(q)).box(8.8, 0.4, 1.1, SAND, [at[0], ISLAND + 3.4, at[2]], on(q)); signs.push({ text: isle.name, x: p.x, y: ISLAND + 2.3, z: p.z, w: 7.4, h: 0.95, r: facing(q), bg: '#0a377d' }); }
    put(plain); earth.box(SHORE * 2, 8, SHORE * 2, C('#7d8a4a'), [isle.x, ISLAND - 8, isle.z]);
    // Palms stand in the corners and, on an island that is made to measure, where a shrine could have stood.
    const free = several || size.wall !== 128 ? lawnsOf(size).slice(isle.who.park.length).filter((_, i) => i % 3 === 0).map(([q, a, out]) => { const p = V(a, 0, out).applyMatrix4(side(q)); return [p.x, p.z]; }).concat([-1, 1].flatMap((s) => [-1, 1].map((k) => [s * (WALL - 10), k * (WALL - 10)])))
      : [-1, 1].flatMap((s) => [[14, 121], [36, 87], [61, 87], [88, 112], [112, 112], [112, 60], [112, 0], [112, -60], [88, -112], [36, -87]].map(([x, z]) => [s * x, z]));
    for (const [dx, dz] of free) { const x = isle.x + dx, z = isle.z + dz; palms.push([x, ISLAND, z, 0.6 + random() * 0.25]); nav.add([x - 0.4, z - 0.4, x + 0.4, z + 0.4], 0.5); }
  }
  // The causeways, the bank and the forest round the water.
  const between = new Pile(), [w, n0, e, s0] = lake, cx = (w + e) / 2, cz = (n0 + s0) / 2, wide = e - w, deep = s0 - n0, front = laid.isles.find((i) => i.front), shore = front.size.shore, O = new THREE.Matrix4();
  bridge(between, O, 4.4, shore, laid.bank); for (const r of laid.roads) { const A = laid.isles.find((i) => i.id === r.from); bridge(between, sideOf(A, r.q), r.half, A.size.shore, A.size.shore + r.length); }
  for (let i = 0; i < 8; i++) between.box(9.6, 0.4, 0.52, SANDL, [0, 1.85 - (i / 8) * 1.05, laid.bank + (i + 0.5) / 2]);
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) between.box(wide - 2.4 * i, 0.62, 1.3, SAND, [cx, 0.78 - 0.62 * i, cz + s * (deep / 2 - 1.2 * i)]).box(1.3, 0.62, deep - 2.4 * i, SAND, [cx + s * (wide / 2 - 1.2 * i), 0.78 - 0.62 * i, cz]);
  put(between); scene.add(signBoards(signs, { cols: signs.length > 480 ? 8 : 4, cw: 512, ch: 66 }));
  const rect = (x, y) => [[-x, -y], [x, -y], [x, y], [-x, y]].map(([a, b]) => new THREE.Vector2(a + cx, b - cz)), far = new THREE.Shape(rect(wide / 2 + 370, deep / 2 + 370)); far.holes.push(new THREE.Path(rect(wide / 2, deep / 2).reverse()));
  earth.add(new THREE.ShapeGeometry(far).rotateX(-Math.PI / 2), C('#6f7c43'), [0, 1.2, 0]).box(16, 0.05, 17, PAVING, [0, 1.17, laid.bank + 9]);
  const ground = put(earth, soft, false);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(wide, deep), float(new THREE.MeshStandardMaterial({ color: '#3f6558', roughness: 0.16 }), ripples())); sea.rotation.x = -Math.PI / 2; sea.position.set(cx, -1.1, cz); scene.add(sea);
  /** Somewhere in the forest, `off` metres from the water. */
  const forest = (off) => { const u = random() * 2 * (wide + deep), s = random() < 0.5 ? -1 : 1; return u < 2 * wide ? [cx + (random() - 0.5) * (wide + 2 * off), cz + s * (deep / 2 + off)] : [cx + s * (wide / 2 + off), cz + (random() - 0.5) * (deep + 2 * off)]; }, clear = (x, z) => z > s0 - 10 && Math.abs(x) < 60, times = Math.min(4, (wide + deep) / (4 * BANK));
  for (let i = 0; i < 80 * times; i++) { const [x, z] = forest(18 + random() * 110); if (!clear(x, z)) palms.push([x, 1.2, z, 0.7 + random() * 0.5]); }
  for (let i = 0; i < 330 * times; i++) { const [x, z] = forest(24 + random() ** 1.6 * 200); if (!clear(x, z)) bushes.push([x, 0.6, z, 0.9 + random() * 1.5]); }
  for (const [x, y, z, s] of palms) over(x, z, 4 * s, y + 21 * s, true);
  for (const [x, y, z, s] of bushes) if (x > w - 34 && x < e + 34 && z > n0 - 34 && z < s0 + 34) over(x, z, 7 * s, y + 10.5 * s, true);
  nav.within(laid.start.x, laid.start.z);
  const plant = ([x, y, z, s]) => M4.compose(V(x, y, z), Q.setFromAxisAngle(UP, x * 7), V(s, s, s)); many(palm(), soft, palms, plant); many(bush(), soft, bushes, plant, false);
  const flame = new THREE.MeshStandardMaterial({ color: '#ffcf86', emissive: '#ffa23d', emissiveIntensity: 0.3, roughness: 0.5 }); many(new THREE.IcosahedronGeometry(1, 2), flame, lanterns, ([x, y, z, r]) => M4.compose(V(x, y, z), Q.identity(), V(r, r, r)), false);

  // ---- those who lead part of the code wait inside the front gate. Everyone else is at their module's door ----
  const { x: gx, z: gz } = { x: 0, z: front.size.wall - 12 }; let n = 0;
  for (const c of data.cast) { const m = c.module && data.modules[c.module]; if (m) { const { door } = m, s = Math.sin(door.turn), k = Math.cos(door.turn); c.at = [door.keeper.x - k * 3.2, door.keeper.z + s * 3.2]; c.turn = door.turn; } else { c.at = [gx + (n % 2 ? 6 : -6), gz - Math.floor(n / 2) * 4]; c.turn = n % 2 ? -Math.PI / 2 : Math.PI / 2; n++; } }

  const deepness = ({ depth }) => `${depth} ${depth === 1 ? 'import' : 'imports'} deep`, KIND = { gate: () => `A gate: nothing ${several ? 'in this temple' : 'here'} imports it`, gallery: (p) => `${['Outer', 'Middle', 'Inner'][p.gallery - 1]} gallery, ${deepness(p)}`, summit: (p) => `The summit, ${deepness(p)}`, park: () => 'In the park: no import joins it to the rest', test: () => 'A watch post: it holds tests' };
  for (const [x, y, z, r] of lanterns) if (y > 20 || r >= 0.8) over(x, z, r > 1 ? 5.6 : 4, y + 3);
  for (const { x0, z0, x1, z1, height } of solids) tall.push({ x0, z0, x1, z1, height });
  for (const m of modules) if (m.place.kind === 'test') over(m.x, m.z, 2.4, m.h);
  const holds = ([x0, z0, x1, z1], { x, z }, by) => x > x0 - by && x < x1 + by && z > z0 - by && z < z1 + by;
  /** How far you are from the middle of an island, and the island you are on. */
  const off = (i, { x, z }) => Math.max(Math.abs(x - i.x), Math.abs(z - i.z)), isleAt = (p) => laid.isles.find((i) => off(i, p) <= i.size.shore) ?? null, called = new Map(laid.isles.map((i) => [i.id, i.name]));
  return {
    name: 'temple', solids, nav, tall, air: { x0: w, x1: e, z0: n0, z1: s0 + 18 }, isles: laid.isles, roads: laid.roads, lake, bank: laid.bank, modules, ground: laid.ground, start: laid.start, landmarks: {}, ships: {}, levers: [], ghosts: new THREE.Group(), lamps: lanterns.filter(([, y]) => y < 25).map(([x, y, z]) => [x, z, laid.ground(x, z)]),
    surfaces: { ground, sea, byWater: (p) => { const i = isleAt(p); return !i || off(i, p) > i.size.wall - 16 || p.y > 22; } },
    tick() {}, setPower() {}, showPapers() {}, openRoof() {}, stand() {}, wardAt: () => null,
    setNight(k) { flame.emissiveIntensity = 0.3 + 3.2 * k; lightSigns(k); },
    /** The module whose ground you are on. One you are already with is only left a little further off. */
    inside: (p, now) => (now && now.areas.some((a) => holds(a, p, 1.4)) && !modules.some((m) => m !== now && m.areas.some((a) => holds(a, p, -0.4))) ? now : modules.find((m) => m.areas.some((a) => holds(a, p, 0))) ?? modules.find((m) => m.areas.some((a) => holds(a, p, 1.2))) ?? null),
    /** What to call the place you are at: a name, more about it, and a colour. */
    where({ x, z }, m) {
      const isle = isleAt({ x, z }), of = several && isle ? ` of ${isle.name}` : '';
      if (m) return [m.name, `${of && `${isle.name}. `}${KIND[m.place.kind](m.place)}`, m.roof];
      const road = laid.roads.find(({ box: [a, b, c, d] }) => x > a - 4 && x < c + 4 && z > b - 4 && z < d + 4);
      if (road) return [`From ${called.get(road.from)} to ${called.get(road.to)}`, road.n ? `${road.n} ${road.n === 1 ? 'import takes' : 'imports take'} this causeway` : 'No import takes this causeway. It is here so that you can walk on', ''];
      if (!isle || off(isle, { x, z }) > isle.size.shore - 3) return [z > shore - 3 && Math.abs(x) < 40 ? 'The causeway' : x < w || x > e || z < n0 || z > s0 ? 'The forest' : several ? 'The water' : 'The moat', `${data.title}, seen from outside`, '']; const a = off(isle, { x, z }), { levels } = isle; if (a > isle.size.wall) return [`Outside the wall${of}`, `The gates are the modules that nothing ${several ? 'else in the borough ' : ''}imports`, ''];
      const k = levels.filter((R) => a <= R.p).length; return k ? [!levels[k - 1].h ? `The summit${of}` : `The ${['outer', 'middle', 'inner'][k - 1]} court${of}`, 'Further in is what more of the code rests on', ''] : [`The park${of}`, 'Watch posts on the wall are test files. Shrines on the grass are modules on their own', ''];
    },
    view(t) { const a = 0.35 + 0.08 * Math.sin(t * 0.1), r = several ? shore + 130 : 230; return { from: V(r * Math.sin(a), several ? 110 : 74, r * Math.cos(a)), to: V(-24, 10, several ? -60 : 0) }; },
  };
}
