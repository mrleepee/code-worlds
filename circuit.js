// The same code as a circuit board. A module is an electronic part on the plot its building has in the city, an import is a track, and a function a gold pad.
// It answers to the same names as buildWorld in world.js, and because everything stands where it does there, what is drawn over the city works here too.
// circuit-plan.js picks the parts, tracks.js lays the tracks, and copper.js draws what glows.
import * as THREE from 'three';
import { MARKS, OTHER, PLUG, PLUGS, KINDS, fit, partsOf, raise, railOf, wayAlong } from './circuit-plan.js';
import { Copper, Outlines, haze, screen, printed } from './copper.js';
import { HOMES, homes, under } from './elder-seats.js';
import { surface } from './light.js';
import { Nav } from './nav.js';
import { HIGH } from './robot-body.js';
import { crawlers } from './robots.js';
import { papers, records } from './square.js';
import { connections, furnish, label, lightSigns, signBoards, walls } from './world.js';

const EDGE = { x: 114, z: 2 }, KERB = 0.32, RINGS = 36, LIFT = 0.45, RISE = 1.1, STACKED = 0.55;
const NEW = '#36f08c', GONE = '#ff4466', CHANGED = '#ffb02e', STATUS = { new: NEW, gone: GONE, changed: CHANGED }, OFF = new THREE.Color('#ff2e5f').multiplyScalar(0.5);
const DARK = '#0c1420', WARM = new THREE.Color('#ff7a2a');

/** How the board looks. It has no time of day: it shines by its own light. */
const board = {
  low: '#03060c', top: '#060d1c', bounce: '#0a1422', glow: '#000000', cloud: '#000000', shade: '#000000', sun: new THREE.Vector3(-34, 76, 50).normalize(),
  clouds: 0, disc: 0, halo: 0, fog: [60, 330], wet: 1, tint: '#ffffff', exposure: 1, strips: true, spread: 0.35,
};
const mood = (more) => { const m = { ...board, ...more }; for (const k of ['low', 'top', 'bounce', 'glow', 'cloud', 'shade', 'tint']) m[k] = new THREE.Color(m[k]); return m; };
export const BOARD = {
  day: mood({ low: '#0a1626', top: '#12294a', sunColor: '#e4efff', sunPower: 3, sky: 1.5, stars: 0.2, night: 0.45, bloom: 0.2, threshold: 0.9 }),
};

/** A colour of the city as it would shine: the same hue, bright. */
export function neon(color) { const c = new THREE.Color(color), h = c.getHSL({}); return c.setHSL(h.h, Math.min(1, 0.35 + h.s * 0.9), h.s < 0.12 ? 0.78 : 0.62); }

const decode = (text, Type) => { const raw = atob(text), bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i); return new Type(bytes.buffer); };
/** The surface of a part, with its own colours a little darker, and its glowing edges as [from, to, …] triples. */
function partOf({ pal, p, c, i, e }) {
  const points = Float32Array.from(decode(p, Int16Array), (v) => v / 30000), which = decode(c, Uint8Array), colors = new Float32Array(points.length), tone = new THREE.Color();
  const tones = pal.map((hex) => { tone.set(hex); return tone.multiplyScalar(Math.max(tone.r, tone.g, tone.b) > 0.4 ? 0.62 : 0.95).addScalar(0.012).toArray(); });
  which.forEach((k, at) => colors.set(tones[k], 3 * at));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(points, 3)); g.setAttribute('color', new THREE.BufferAttribute(colors, 3)); g.setIndex(new THREE.BufferAttribute(Uint32Array.from(decode(i, Uint16Array)), 1));
  return { solid: g, edges: Float32Array.from(decode(e, Int16Array), (v) => v / 30000) };
}
/** Boxes as one surface, each [x0, y0, z0, x1, y1, z1, colour]. */
function boxes(list) {
  const p = [], c = [], index = [], tone = new THREE.Color();
  for (const [x0, y0, z0, x1, y1, z1, color] of list) {
    const at = p.length / 3; tone.set(color);
    for (const [x, y, z] of [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]) { p.push(x, y, z); c.push(tone.r, tone.g, tone.b); }
    for (const q of [[0, 1, 2, 3], [7, 6, 5, 4], [3, 2, 6, 7], [1, 0, 4, 5], [2, 1, 5, 6], [0, 3, 7, 4]]) index.push(at + q[0], at + q[1], at + q[2], at + q[0], at + q[2], at + q[3]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(new THREE.Uint32BufferAttribute(index, 1)); return g;
}
/** The top edges of a box, as lines. */
const rim = ([x0, z0, x1, z1], y) => [x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0];
/** The socket of a module, round its own middle: a kerb with a way in on the south side. */
function socket(m, color, warmth) {
  const x = m.w / 2, z = m.d / 2, own = walls({ ...m, x: 0, z: 0 }), floor = new THREE.Color(DARK).lerp(color, 0.07).lerp(WARM, Math.min(0.3, warmth / 90)), y = KERB;
  const edge = [[-1.25, z], [-x, z], [-x, -z], [x, -z], [x, z], [1.25, z]];
  return { solid: boxes([...own.map(([a, b, c, d]) => [a, 0, b, c, y, d, '#111c2a']), [-x, 0, -z, x, 0.025, z, floor]]),
    edges: Float32Array.from([...edge.slice(1).flatMap(([a, b], i) => [edge[i][0], y, edge[i][1], a, y, b]), ...[-1.25, 1.25].flatMap((a) => [a, 0.02, z, a, y, z])]) };
}

export function buildCircuit(scene, data, kit, library, { camera, calm }) {
  const ticks = [], up = Object.fromEntries(data.levers.map((l) => [l.id, true])), runs = (mark) => data.levers.every((l) => l.place !== mark.id || up[l.id]);
  const nav = new Nav({ x0: -116, x1: 116, z0: data.north - 8, z1: 2 }), tall = [], tower = (x0, z0, x1, z1, height) => tall.push({ x0, z0, x1, z1, height });
  const north = data.north - 6, around = (x, z, w, d, by = 0) => [x - w / 2 - by, z - d / 2 - by, x + w / 2 + by, z + d / 2 + by];
  const boroughs = new Map(data.boroughs.map((b) => [b.id, { ...b, neon: neon(b.color) }])), districts = new Map(data.districts.map((d) => [d.id, d])), white = new THREE.Color('#dcefff');
  const planned = (m) => Boolean(data.change?.plan) && data.change.modules[m.id]?.status === 'new';
  const flat = [];                                                     // what lies on the board, and isn't reflected in it
  const put = (o) => { scene.add(o); return o; };
  const spot = new THREE.Vector3(), way = new THREE.Quaternion(), size3 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const place = (x, y, z, turned, sx, sy = sx, sz = sx) => new THREE.Matrix4().compose(spot.set(x, y, z), way.setFromAxisAngle(UP, turned ? Math.PI / 2 : 0), size3.set(sx, sy, sz));

  // ---- the board ----
  const ground = put(new THREE.Mesh(new THREE.PlaneGeometry(2 * EDGE.x, EDGE.z - north).rotateX(-Math.PI / 2).translate(0, -0.03, (EDGE.z + north) / 2), new THREE.ShaderMaterial({
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 12,          // so that what lies flat on the board doesn't flicker from high up
    uniforms: { haze, eye: { value: camera.position }, mirror: surface.mirror, mirrorAt: surface.mirrorAt, mirrorOn: surface.mirrorGround, fogged: { value: scene.fog?.color ?? new THREE.Color() } },
    vertexShader: 'varying vec3 at; void main(){ at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 at; uniform float haze, mirrorOn; uniform vec3 eye, fogged; uniform sampler2D mirror; uniform mat4 mirrorAt;
      void main(){
        float wide = fwidth(at.x) + fwidth(at.z), hole = smoothstep(.05 + wide * .5, .05, length(abs(fract(at.xz * .5) - .5) * 2.)) * smoothstep(.5, .1, wide);
        vec2 e = abs(fract(at.xz * .05) - .5) * 20.; float line = (1. - smoothstep(0., .06 + wide, min(e.x, e.y))) * smoothstep(1.6, .2, wide);
        vec3 c = vec3(.010, .021, .033) + hole * vec3(.045, .085, .11) + line * vec3(.006, .02, .03), v = eye - at; float far = length(v), fog = exp(-haze * haze * far * far);
        if (mirrorOn > .01) { vec4 m = mirrorAt * vec4(at, 1.); c += min(texture2D(mirror, m.xy / m.w, 1.2).rgb, vec3(2.)) * (.10 + .55 * pow(1. - max(v.y / far, 0.), 3.)); }
        gl_FragColor = vec4(mix(fogged, c, fog), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` })));
  put(new THREE.Mesh(new THREE.BoxGeometry(2 * EDGE.x, 1.5, EDGE.z - north).translate(0, -0.82, (EDGE.z + north) / 2), new THREE.MeshBasicMaterial({ color: '#04080f', polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 80 })));

  // ---- what stands on it ----
  // Surfaces and their edges go in pairs, so that whatever moves or changes colour does so in both.
  const shapes = new Map(), stands = [], shape = (key, make) => { if (!shapes.has(key)) shapes.set(key, make()); return shapes.get(key); };
  const stand = (key, make, at, color, dim = 1) => { const one = { shape: shape(key, make), at, color: new THREE.Color(color), dim }; stands.push(one); return one; };
  const piece = (id, at, color, dim) => stand(id, () => partOf(library[id]), at, color, dim), block = (list, color, line = list.map(([x0, , z0, x1, y1, z1]) => rim([x0, z0, x1, z1], y1)).flat()) => stand({}, () => ({ solid: boxes(list), edges: Float32Array.from(line) }), new THREE.Matrix4(), color);

  const landmarks = {}, ships = {}, named = [];
  for (const mark of data.landmarks) {
    const how = MARKS[mark.kind] ?? OTHER, tone = boroughs.get(data.boroughs.find((b) => b.landmarks?.includes(mark.id))?.id)?.neon ?? white, mine = landmarks[mark.id] = { pieces: [], name: how.name };
    let top = 1;
    for (const [part, x, z, wide, deep, high] of how.parts) {
      const f = fit(library[part].size, wide, deep, high), solid = around(mark.x + x, mark.z + z, f.w, f.d); top = Math.max(top, f.h);
      mine.pieces.push(piece(part, place(mark.x + x, 0.02, mark.z + z, f.turned, f.s), tone)); nav.add(solid, f.h, mark.id); tower(...around(mark.x + x, mark.z + z, f.w, f.d, 0.4), f.h + 0.3);
    }
    for (const [a, b, c, d, high] of how.solid ?? []) { const box = [a + mark.x, b + mark.z, c + mark.x, d + mark.z]; nav.add(box, high, mark.id); if (high > 0.4) mine.pieces.push(block([[box[0], 0, box[1], box[2], high, box[3], DARK]], tone)); }
    mine.high = top; mark.height = top; named.push([mark.of ?? mark.title, how.name, tone, mark.x + (how.parts.length === 1 ? how.parts[0][1] : 0), top, mark.z + (how.parts.length === 1 ? how.parts[0][2] : 0)]);
  }
  nav.add([-116, -0.6, 116, 3], 0.1);                                   // keep off the edge
  const plugs = {};
  data.ships.forEach(({ name, x }, i) => {
    const part = PLUGS[i % PLUGS.length], f = fit(library[part].size, PLUG.size, PLUG.size, 7); ships[name] = new THREE.Vector3(x, f.h * 0.6, PLUG.z);
    plugs[name] = { pieces: [piece(part, place(x, 0.02, PLUG.z, f.turned, f.s), white)], high: f.h }; tower(...around(x, PLUG.z, f.w, f.d, 0.4), f.h + 0.3); named.push([name, 'outside service', white, x, f.h, PLUG.z]);
  });
  const shade = () => {};
  // Jobs that wait go round on the backs of crawlers, along a track of their own, on the block under the capacitors.
  const BED = MARKS.queue.solid[0][4];
  const post = data.landmarks.find((l) => l.kind === 'queue'), lane = post && landmarks[post.id];
  if (post) {
    const oval = (r) => { const s = new THREE.Shape(); s.absarc(8.5, 0, r, -Math.PI / 2, Math.PI / 2); s.absarc(-8.5, 0, r, Math.PI / 2, (3 * Math.PI) / 2); s.closePath(); return s; }, ring = (out, within, y, material) => { const s = oval(out); s.holes.push(oval(within)); const o = put(new THREE.Mesh(new THREE.ShapeGeometry(s, 24).rotateX(-Math.PI / 2), material)); o.position.set(post.x, BED + y, post.z - 1.2); return o; };
    ring(2.78, 2.02, 0.012, new THREE.MeshStandardMaterial({ color: '#0d1926', roughness: 0.45, metalness: 0.5 })); const lit = new THREE.MeshBasicMaterial({ color: lane.pieces[0]?.color ?? white }); for (const r of [2.76, 2.06]) ring(r + 0.02, r - 0.02, 0.016, lit); ticks.push(() => { lit.color.copy(runs(post) ? lane.pieces[0]?.color ?? white : OFF).multiplyScalar(0.9); });
  }
  const showPapers = papers({ scene, kit, data, nav, ticks, runs, shade, carriers: { ...crawlers(), low: BED + 0.016, high: BED + 0.03 + HIGH } }), models = records({ scene, data, ticks, runs, tower, up: 9 });

  // ---- one part per module ----
  const kinds = partsOf(data), rail = railOf(data.modules), tests = [];
  const modules = Object.entries(data.modules).map(([id, m]) => {
    const { borough, color, shape: roof } = districts.get(m.district), file = id.split('/').pop();
    return Object.assign(m, { id, name: m.name ?? file.slice(0, file.lastIndexOf('.')), borough, roof: color, shape: roof, neon: boroughs.get(borough)?.neon ?? neon(color) });
  });
  const every = [...modules], plots = Object.fromEntries(every.map((m) => [m.id, { x: m.x, z: m.z, w: m.w, d: m.d }])), fronts = new Map(every.map((m) => [m, m.z + m.d / 2])), drafts = [];
  /** How bright a module's lines are, and in what colour. In a pull request, and in the timeline, what stays the same steps back. */
  const looks = (m, status = data.change?.modules[m.id]?.status) => (status && STATUS[status] ? [new THREE.Color(STATUS[status]), 1.15] : [m.neon, data.change ? (data.change.touched[m.id] ? 0.62 : 0.26) : data.timeline ? 0.5 : 1]);
  const sized = (m, w, d, high) => fit(library[kinds[m.id]].size, w - 1.1, d - 1.1, Math.max(2, high));
  /** The boards under a part, `by` metres above where they belong. */
  const stackAt = (m, by = 0, at = 1) => place(m.x, 0.03 + by, m.z, false, m.w - 1.1, Math.max(0.01, m.lift * at), m.d - 1.1);
  for (const m of every) {
    const f = sized(m, m.w, m.d, m.h); m.part = kinds[m.id]; m.fitted = f; m.raised = 0; const under = raise(m.h, f.h); m.lift = under.lift;
    if (!data.timeline) { m.h = Math.max(1.2, m.lift + f.h); for (const box of walls(m)) nav.add(box, m.h, m); tower(...around(m.x, m.z, m.w, m.d, 0.4), m.h + 0.3); }
    furnish(m, data); const [color, dim] = looks(m), list = planned(m) ? drafts : stands, from = stands.length;
    m.body = piece(m.part, place(m.x, 0.03 + m.lift, m.z, f.turned, f.s), color, dim);
    m.stack = stand(`stack ${under.boards}`, () => ({ solid: boxes([[-0.5, 0, -0.5, 0.5, 1, 0.5, '#0f1a29']]), edges: Float32Array.from(Array.from({ length: under.boards }, (_, i) => rim([-0.5, -0.5, 0.5, 0.5], (i + 1) / under.boards)).flat()) }), stackAt(m), color, dim * STACKED);
    m.socket = stand({}, () => socket(m, m.neon, data.change || data.timeline ? 0 : m.churn ?? 0), place(m.x, 0, m.z, false, 1), color, dim * (data.change || data.timeline || m.in.length || m.exported ? 0.75 : 0.28));
    if (list === drafts) drafts.push(...stands.splice(from));
    if (m.tests) tests.push(m);
  }

  // The city's own levers, tables and barriers, dark, with their edges lit.
  const dark = new THREE.MeshStandardMaterial({ color: '#0d1522', roughness: 0.4, metalness: 0.5 }), lines = new Map();
  /** Give something from the kit the look of the board. Its edges are drawn as one line each, and don't move with it. */
  function plate(o, color) {
    o.updateMatrixWorld(true); const all = [];
    o.traverse((n) => { if (!n.isMesh) return; n.material = dark; if (!lines.has(n.geometry)) lines.set(n.geometry, new THREE.EdgesGeometry(n.geometry, 32).attributes.position.array); const from = lines.get(n.geometry); for (let i = 0; i < from.length; i += 3) { spot.fromArray(from, i).applyMatrix4(n.matrixWorld); all.push(spot.x, spot.y, spot.z); } });
    return stand({}, () => ({ solid: null, edges: Float32Array.from(all) }), new THREE.Matrix4(), color, 0.6);
  }
  scene.traverse((o) => { if (o.name.startsWith('table') && !o.parent?.name.startsWith('table')) plate(o, '#5fe3ff'); });

  // ---- levers ----
  const marks = new Map(data.landmarks.map((l) => [l.id, l]));
  const levers = data.levers.map((l) => {
    const [x, z] = l.at, base = kit.getObjectByName('lever').clone(true), arm = kit.getObjectByName('lever_arm').clone(true), m = data.modules[l.place], ship = l.place.startsWith('ship:') ? l.place.slice(5) : null;
    base.position.set(x, 0, z); arm.position.set(x, 0.95, z + 0.05); arm.rotation.x = -0.5; put(base); put(arm); plate(base, '#5fe3ff'); arm.traverse((n) => { if (n.isMesh) n.material = new THREE.MeshStandardMaterial({ color: '#8fb4cc', roughness: 0.3, metalness: 0.7 }); });
    const lamp = put(new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14), new THREE.MeshBasicMaterial({ color: '#46c3d7' }))); lamp.position.set(x, 2.86, z - 0.5);
    nav.add([x - 0.75, z - 0.6, x + 0.75, z + 0.6], 2);
    const thing = m ? { pieces: [m.body, m.stack, m.socket] } : ship ? plugs[ship] : landmarks[l.place], at = m ? [m.x, m.z, m.h] : ship ? [ships[ship].x, ships[ship].z, plugs[ship].high] : [marks.get(l.place).x, marks.get(l.place).z, landmarks[l.place].high];
    const beam = put(new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 70, 20, 1, true), new THREE.MeshBasicMaterial({ color: '#ff2e5f', transparent: true, opacity: 0.38, depthWrite: false, fog: false, side: THREE.DoubleSide }))); beam.position.set(at[0], at[2] + 35, at[1]); beam.visible = false;
    return Object.assign(l, { position: new THREE.Vector3(x, 0, z), arm, lamp, beam, thing, module: m, swing: 0 });
  });
  if (levers.length) put(signBoards(levers.map((l) => ({ text: l.name[0].toUpperCase() + l.name.slice(1), x: l.at[0], y: 1.98, z: l.at[1] - 0.38, w: 2.0, h: 0.52 })), { cols: 2, cw: 384, ch: 100, font: 58, bg: '#071019', fg: '#bfeaff' }));
  ticks.push((t, dt) => { for (const l of levers) { l.swing += ((up[l.id] ? 0 : 1) - l.swing) * Math.min(1, dt * 9); l.arm.rotation.x = -0.5 + 1.25 * l.swing; } });

  // ---- the avenue: lamps, and names over the road ----
  const lamps = [], half = data.avenue / 2, posts = [], bars = [], wardAt = (x, z) => data.boroughs.find((b) => b.areas.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1));
  for (const s of [-1, 1]) for (let z = -8; z > data.north; z -= 14) if (!data.plazas.some((p) => z < p.z0 && z > p.z1) && !data.boroughs.some((b) => b.signs.some(([side, at]) => side === s && Math.abs(at - z) < 1.5))) lamps.push([s * (half + 0.9), z]);
  for (const p of data.plazas) for (const s of [-1, 1]) for (const z of [-0.25, 0.25]) lamps.push([s * 9.4, (p.z0 + p.z1) / 2 + (p.z0 - p.z1) * z]);
  for (const [x, z] of lamps) { nav.add([x - 0.22, z - 0.22, x + 0.22, z + 0.22], 0.5); tower(x - 0.4, z - 0.4, x + 0.4, z + 0.4, 3.6); stand('lamp', () => ({ solid: boxes([[-0.09, 0, -0.09, 0.09, 3.1, 0.09, '#1a2838'], [-0.2, 3.1, -0.2, 0.2, 3.5, 0.2, '#dff4ff']]), edges: Float32Array.from([...rim([-0.2, -0.2, 0.2, 0.2], 3.1), ...rim([-0.2, -0.2, 0.2, 0.2], 3.5), 0, 0, 0, 0, 3.1, 0]) }), place(x, 0, z, false, 1), neon(wardAt(x + Math.sign(x), z)?.color ?? '#46c3d7')); }
  for (const b of data.boroughs) for (const [s, at] of b.signs) {
    const foot = s * (half + 0.7), z = at - 0.4, mid = s * 3.75, tone = boroughs.get(b.id).neon, frame = [mid - 3.2, 5.75, mid + 3.2, 7.55];
    posts.push({ text: b.name, sub: b.of, x: mid, y: 5.8, z: z + 0.1, w: 6.3, h: 1.7, r: 0, bg: '#070d16' }, { text: b.name, sub: b.of, x: mid, y: 5.8, z: z - 0.1, w: 6.3, h: 1.7, r: Math.PI, bg: '#070d16' });
    bars.push([[foot - 0.14, 0, z - 0.14, foot + 0.14, 7.75, z + 0.14, '#141f2e'], tone], [[Math.min(foot, s * 0.4), 7.55, z - 0.1, Math.max(foot, s * 0.4), 7.75, z + 0.1, '#141f2e'], tone]);
    const [x0, y0, x1, y1] = frame; block([[x0, y0, z - 0.07, x1, y1, z + 0.07, '#070d16']], tone, [x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z, foot, 0, z, foot, 7.6, z]);
    tower(Math.min(foot, s * 0.4), z - 0.3, Math.max(foot, s * 0.4), z + 0.3, 7.8); nav.add([foot - 0.2, z - 0.2, foot + 0.2, z + 0.2], 2);
  }
  if (bars.length) block(bars.map(([box]) => box), '#ffffff', []);
  if (posts.length) put(signBoards(posts, { cols: 2, cw: 890, ch: 240, font: 104, fg: '#eaf6ff' }));

  // ---- outlines printed on the board ----
  for (const b of boroughs.values()) for (const [x0, z0, x1, z1] of b.areas) stand({}, () => ({ solid: null, edges: Float32Array.from(rim([x0 + 0.3, z0 + 0.3, x1 - 0.3, z1 - 0.3], 0.02)) }), new THREE.Matrix4(), b.neon, 0.5);
  if (data.timeline) for (const m of every) { const p = plots[m.id]; stand({}, () => ({ solid: null, edges: Float32Array.from(rim(around(p.x, p.z, p.w, p.d), 0.02)) }), new THREE.Matrix4(), m.neon, 0.16); }      // an empty place for whatever stands there at some time
  const solids = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.42, metalness: 0.35, side: THREE.DoubleSide });
  const outlines = new Outlines(scene, stands, solids), ghosts = new THREE.Group(), sketches = drafts.length ? new Outlines(ghosts, drafts, null) : null; if (sketches) scene.add(ghosts);
  const tone = new THREE.Color(), shine = (one, by = 1, color = one.color) => one.owner.paint(one, tone.copy(color).multiplyScalar(one.dim * by), by);
  if (data.change) for (const m of every) if (!planned(m)) for (const one of [m.body, m.stack]) one.owner.solid(one, new THREE.Color().setScalar(looks(m)[1] < 1 ? 0.4 : 1));

  for (const m of every) m.stack.owner.show(m.stack, m.lift > 0);

  // ---- names ----
  const inFront = (m) => ({ text: m.name, color: data.change && looks(m)[1] < 0.6 ? '#7f93a8' : '#e6f4ff', h: 1.05, most: m.w + 1, x: m.x - m.w / 2, a: 0, z: fronts.get(m) + 2.05 });
  const names = put(printed(every.map(inFront), { cw: 400, ch: 44, cols: 5 }));
  const areas = put(printed(data.districts.map((d) => ({ text: d.label, color: `#${neon(boroughs.get(d.borough)?.color ?? d.color).getHexString()}`, h: 2.6, x: d.x0 < 0 ? d.x1 - 1 : d.x0 + 1, a: d.x0 < 0 ? 1 : 0, z: d.z0 - 0.35 })), { cw: 700, ch: 76, cols: 2 })); flat.push(names, areas);
  for (const [name, sub, color, x, high, z] of named) { const sign = label(name, { size: 1.15, color: '#eaf8ff', bg: '#0a1420' }), small = label(sub, { size: 0.7, color: `#${color.getHexString()}`, bg: '#0a1420' }); sign.position.set(x, high + 2.4, z); small.position.set(x, high + 1.45, z); scene.add(sign, small); }

  // ---- gold pads for functions, all round the part, and a green ring for every test file ----
  const mat4 = new THREE.Matrix4(), instanced = (geometry, material, most) => { const mesh = put(new THREE.InstancedMesh(geometry, material, Math.max(1, most))); mesh.count = 0; mesh.frustumCulled = false; flat.push(mesh); return mesh; };
  const gold = new THREE.MeshStandardMaterial({ color: '#c8923a', metalness: 0.9, roughness: 0.3, emissive: '#6b4510', emissiveIntensity: 0.6 });
  const pads = instanced(new THREE.BoxGeometry(1, 0.06, 1), gold, every.reduce((n, m) => n + Math.max(m.fns.length, data.timeline ? 60 : 0), 0));
  function gild() {
    let n = 0; const most = pads.instanceMatrix.count;
    for (const m of modules) {
      const w = m.w + 0.7, d = m.d + 0.7, round = 2 * (w + d), many = data.timeline ? m.count ?? 0 : m.fns.length, gap = round / Math.max(many, 1), wide = Math.min(0.34, gap * 0.62);
      for (let k = 0; k < many && n < most; k++) {
        let at = (k + 0.5) * gap; const [x, z, side] = at < w ? [at - w / 2, d / 2, 0] : (at -= w) < d ? [w / 2, d / 2 - at, 1] : (at -= d) < w ? [w / 2 - at, -d / 2, 0] : [-w / 2, at - w - d / 2, 1];
        pads.setMatrixAt(n++, mat4.makeScale(side ? 0.5 : wide, 1, side ? wide : 0.5).setPosition(m.x + x, 0.02, m.z + z));
      }
    }
    pads.count = n; pads.instanceMatrix.needsUpdate = true;
  }
  gild();
  const rings = instanced(new THREE.RingGeometry(0.075, 0.16, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#5fd39c' }), tests.length * RINGS);
  for (const m of tests) { const row = Math.max(6, Math.floor(m.w / 0.46)); for (let k = 0; k < Math.min(m.tests, RINGS); k++) rings.setMatrixAt(rings.count++, mat4.makeTranslation(m.x - m.w / 2 + 0.2 + (k % row) * 0.46, 0.03, fronts.get(m) + 2.4 + Math.floor(k / row) * 0.46)); }

  // ---- inside a part: it lifts off, and its functions are at the pads underneath ----
  const benchTop = new THREE.InstancedMesh(boxes([[-0.55, 0, -0.26, 0.55, 0.42, 0.26, '#1a2737'], [-0.6, 0.42, -0.3, 0.6, 0.5, 0.3, '#d9a144']]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.5 }), 80); benchTop.count = 0; benchTop.frustumCulled = false; put(benchTop);
  let opened = null;
  function setBody(m) {
    const f = m.fitted, k = m.raised * m.raised * (3 - 2 * m.raised), at = m.sunk ?? 1, shown = k < 0.999 && at > 0.001 && !m.absent;
    const by = k * (f.h * 0.5 + 6);
    m.body.owner.show(m.body, shown); if (shown) m.body.owner.move(m.body, place(m.x, 0.03 + m.lift * at + by, m.z, f.turned, f.s, f.s * at));
    m.stack.owner.show(m.stack, shown && m.lift > 0); if (shown && m.lift) m.stack.owner.move(m.stack, stackAt(m, by, at));
    for (const one of [m.body, m.stack]) shine(one, (1 - k) * (m.off ? 0.5 : 1), m.off ? OFF : one.color);
  }
  function openRoof(m) {
    if (opened === m) return; opened = m; benchTop.count = 0;
    for (const b of (m?.benches ?? []).slice(0, 80)) benchTop.setMatrixAt(benchTop.count++, new THREE.Matrix4().makeRotationY(b.r).setPosition(b.x, 0.02, b.z)); benchTop.instanceMatrix.needsUpdate = true;
  }
  ticks.push((t, dt) => { for (const m of every) { const to = m === opened ? 1 : 0; if (m.raised === to) continue; m.raised = calm.matches ? to : Math.max(0, Math.min(1, m.raised + (to ? dt : -dt) / LIFT)); setBody(m); } });

  // The elders' sheds get their places first, so that the tracks go round them. They don't stand on the name of a district.
  const sheds = homes(data.elders ?? [], data, nav, 'shed', data.cast.map(({ at: [x, z] }) => ({ x, z })), [...tall, ...data.districts.map((d) => ({ x0: d.x0 < 0 ? d.x1 - 16 : d.x0, x1: d.x0 < 0 ? d.x1 : d.x0 + 16, z0: d.z0 - 3.2, z1: d.z0 + 0.2 }))]);

  // ---- the tracks ----
  const copper = new Copper(scene, calm), nets = new Map(), routes = new Map((data.change?.routes ?? []).map((r) => [`${r.from}\n${r.to}`, r.status])), byId = new Map(every.map((m) => [m.id, m])); flat.push(copper.mesh, copper.joins);
  const tracks = { busy: true, count: 0, asked: 0 }; let worker = null, stale = true, traced = null;
  try {
    const shedAt = (at, i) => { const { half, back, front } = HOMES.shed, [x0, z0, x1, z1] = under(at, [-half, back, half, front]); return [`@shed ${i}`, { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 }]; };
    worker = new Worker(new URL('./tracks-worker.js', import.meta.url), { type: 'module' });
    worker.postMessage({ blocks: { ...plots, ...Object.fromEntries(sheds.flatMap((at, i) => (at ? [shedAt(at, i)] : []))), ...Object.fromEntries(data.landmarks.flatMap((l) => [...(MARKS[l.kind] ?? OTHER).parts.map(([part, x, z, wide, deep, high], i) => { const f = fit(library[part].size, wide, deep, high); return [`@${l.id} ${i}`, { x: l.x + x, z: l.z + z, w: f.w, d: f.d }]; }), ...((MARKS[l.kind] ?? OTHER).solid ?? []).filter(([a, , c]) => c - a < 30).map(([a, b, c, d], i) => [`@${l.id} s${i}`, { x: l.x + (a + c) / 2, z: l.z + (b + d) / 2, w: c - a, d: d - b }])])) }, bounds: { x0: -EDGE.x, x1: EDGE.x, z0: north, z1: 0 } });
    worker.onmessage = ({ data: said }) => {
      if (said.gone?.length) { for (const to of said.gone) nets.delete(to); copper.keep((t) => !said.gone.includes(t.to)); }
      if (said.tracks?.length) {
        for (const t of said.tracks) { const m = byId.get(t.to), status = routes.get(`${t.from}\n${t.to}`); if (!nets.has(t.to)) nets.set(t.to, []); nets.get(t.to).push(t); t.color = status && STATUS[status] ? new THREE.Color(STATUS[status]) : t.to === rail ? new THREE.Color('#ffc04a') : m.neon; t.wide = t.to === rail ? 1.5 : 1; t.dim = status ? 1.6 : data.change ? 0.35 : data.timeline ? 0.6 : 1; }
        copper.add(said.tracks);
      }
      tracks.count = copper.count; if (said.done && said.ask === tracks.asked) tracks.busy = false; if (traced) trace(traced);
    };
    worker.onerror = () => { tracks.busy = false; };
  } catch { tracks.busy = false; }                                      // without them, connections are drawn through the air as in the city
  ticks.push(() => { if (!stale) return; stale = false; if (data.timeline) gild(); if (!worker) return; tracks.busy = true; const here = new Set(modules.map((m) => m.id)); worker.postMessage({ ask: ++tracks.asked, imports: modules.flatMap((m) => m.out.filter((id) => here.has(id)).map((id) => [m.id, id])) }); });
  const laid = (from, to) => { const net = nets.get(to), found = wayAlong(net, from); return found && { net, ...found }; };
  /** Light up the tracks to and from a module, and draw what has no track yet through the air. Without one, all go back to how they were. */
  function trace(m) {
    if (traced && traced !== m) for (const id of [traced.id, ...traced.in, ...traced.out]) { const o = byId.get(id); if (o) { shine(o.socket); setBody(o); } }
    traced = m; if (!m) { copper.light(null); return null; }
    const lit = new Map(), rest = { ...m, in: [], out: [] };
    for (const [list, from, to] of [[m.out, () => m.id, (id) => id], [m.in, (id) => id, () => m.id]]) for (const id of list) { const found = laid(from(id), to(id)); if (!found) rest[list === m.out ? 'out' : 'in'].push(id); else for (const { k, at } of found.legs) { const t = found.net[k], far = t.at[Math.floor(at)] + (at % 1) * ((t.at[Math.floor(at) + 1] ?? 0) - t.at[Math.floor(at)] || 0); lit.set(t, Math.min(lit.get(t) ?? Infinity, far)); } }
    copper.light(lit); for (const id of [m.id, ...m.in, ...m.out]) { const o = byId.get(id); if (o) { shine(o.body, 1.6); shine(o.stack, 1.6); shine(o.socket, 2); } }
    return connections(rest, byId);
  }
  /** The way along the track from one part to the other. */
  function route(from, to) { const found = laid(from.id, to.id); return found && found.points; }

  // ---- power, and the time of day ----
  function setNight(k) { lightSigns(0.5 + 0.5 * k); }
  function setPower(id, on) {
    up[id] = on; const l = levers.find((q) => q.id === id); l.beam.visible = !on; l.lamp.material.color.set(on ? '#46c3d7' : '#ff2e5f');
    for (const one of l.thing.pieces) { one.owner.solid(one, new THREE.Color().setScalar(on ? 1 : 0.3)); shine(one, on ? 1 : 0.5, on ? one.color : OFF); } if (l.module) l.module.off = !on;
    models.get(l.place)?.traverse((o) => { if (o.isMesh) o.material.emissiveIntensity = on ? 0.25 : 0; });
  }

  // ---- the timeline: which parts are on the board, and how large they are ----
  const low = tall.length, where = names.geometry.attributes.position, printedAt = where.array.slice(), moves = new Map(every.map((m) => [m, { from: [m.w, 0, m.d, m.h], to: [m.w, 0, m.d, m.h], t: 1 }])), whole = new Map(every.map((m) => [m, [m.w, m.d]]));
  function shapeOf(m, [w, high, d, tall]) {
    m.fitted = sized(m, Math.max(1.6, w), Math.max(1.6, d), tall); m.lift = raise(tall, m.fitted.h).lift; m.sunk = high; const z = fronts.get(m) - d / 2, [fullW, fullD] = whole.get(m), there = high > 0.001 && w > 0.1, keep = [m.z, m.w, m.d]; Object.assign(m, { z, w: Math.max(1.6, w), d: Math.max(1.6, d) }); setBody(m); [m.z, m.w, m.d] = keep;
    m.socket.owner.show(m.socket, there); if (there) m.socket.owner.move(m.socket, place(m.x, 0, z, false, w / fullW, high, d / fullD));
    for (let k = every.indexOf(m) * 4, end = k + 4; k < end; k++) where.setXYZ(k, there ? printedAt[k * 3] : 0, there ? printedAt[k * 3 + 1] : -5, there ? printedAt[k * 3 + 2] : 0); where.needsUpdate = true;
  }
  /** Show a moment. `at(id)` says how a module is then, as { w, d, h, status, now }, or null if it isn't there. */
  function standAt(at, still = false) {
    nav.back(); tall.length = low; modules.length = 0; stale = true;
    for (const m of every) {
      const then = at(m.id), s = moves.get(m), k = 1 - (1 - s.t) ** 3; s.from = s.from.map((a, i) => a + (s.to[i] - a) * k); m.absent = !then;
      if (then) {
        const f = sized(m, then.w, then.d, then.h); Object.assign(m, { w: then.w, d: then.d, z: fronts.get(m) - then.d / 2, h: Math.max(1.2, raise(then.h, f.h).lift + f.h) }); s.to = [m.w, 1, m.d, then.h]; if (s.from[1] < 0.001) s.from = [m.w, 0, m.d, then.h];
        for (const box of walls(m)) nav.add(box, m.h, m); tower(...around(m.x, m.z, m.w, m.d, 0.4), m.h + 0.3); modules.push(m);
        const [color, dim] = looks(m, then.now && then.status); for (const [one, share] of [[m.body, 1], [m.stack, STACKED], [m.socket, 0.75]]) { one.color.copy(color); one.dim = dim * share; } for (const one of [m.body, m.stack]) one.owner.solid(one, new THREE.Color().setScalar(dim < 1 ? 0.5 : 1)); shine(m.socket);
      } else s.to = [s.from[0], 0, s.from[2], s.from[3]];
      s.t = still ? 1 : 0; if (still) shapeOf(m, s.to);
    }
  }
  if (data.timeline) ticks.push((t, dt) => { for (const m of every) { const s = moves.get(m); if (s.t >= 1) continue; s.t = Math.min(1, s.t + dt / RISE); const k = 1 - (1 - s.t) ** 3; shapeOf(m, s.from.map((a, i) => a + (s.to[i] - a) * k)); } });

  // From high up you see further.
  ticks.push((t, dt) => { const k = 1 + Math.max(0, camera.position.y - 10) / 26; haze.value = 0.0062 / k; copper.tick(dt); });
  return {
    name: 'circuit', homes: sheds, stand: standAt, ghosts, nav, tall, modules, landmarks, ships, levers, setPower, setNight, lamps, surfaces: { ground, sea: null, flat }, showPapers, wardAt, openRoof, trace, route, tracks, screen,
    partOf: (m) => `${/^(LED|echo)/.test(KINDS[m.part][0]) ? 'an' : 'a'} ${KINDS[m.part][0]}`, tick: (t, dt) => ticks.forEach((f) => f(t, dt)),
  };
}
