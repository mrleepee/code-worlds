// Turns world.json into ground, buildings and landmarks. One building is one module.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, glaze, pave } from './light.js';
import { Nav } from './nav.js';

const WALL = 3.2, T = 0.22, DOOR = 2.5;

const hash = (text) => { let h = 5381; for (const c of text) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0; return h; };

/** Collects flat coloured faces into one geometry. */
class Faces {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; this.g = []; this.color = new THREE.Color(); }
  /** glow is how much the face shines after dark, glass how much it is a window. */
  quad(a, b, c, d, color, glow = 0, glass = 0) {
    const at = this.p.length / 3, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (Math.hypot(...n) < 1e-6) n = [w[1] * v[2] - w[2] * v[1], w[2] * v[0] - w[0] * v[2], w[0] * v[1] - w[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    this.color.set(color);
    for (const q of [a, b, c, d]) { this.p.push(...q); this.n.push(n[0] / l, n[1] / l, n[2] / l); this.c.push(this.color.r, this.color.g, this.color.b); this.g.push(glow, glass); }
    this.i.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  box(x0, y0, z0, x1, y1, z1, color, top = color) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(this.g, 2));
    g.setIndex(this.i);
    return g;
  }
}

/** One colour on its way to another. */
const mix = (from, to, k) => new THREE.Color(from).lerp(new THREE.Color(to), k);

/** Roofs differ by borough. Each fits on top of the walls, whose half sizes are x and z. Chimneys stand on them at the height given in STACK. */
const STACK = { hip: 1, gable: 1, flat: 0.2, saw: 0.35 };
const ROOF = {
  hip(f, x, z, y, r, color) {
    const rx = x * 0.45;
    f.quad([-x, y, z], [x, y, z], [rx, r, 0], [-rx, r, 0], color);
    f.quad([x, y, -z], [-x, y, -z], [-rx, r, 0], [rx, r, 0], color);
    f.quad([x, y, z], [x, y, -z], [rx, r, 0], [rx, r, 0], color);
    f.quad([-x, y, -z], [-x, y, z], [-rx, r, 0], [-rx, r, 0], color);
  },
  gable(f, x, z, y, r, color, wall) {
    f.quad([-x, y, z], [x, y, z], [x, r, 0], [-x, r, 0], color);
    f.quad([x, y, -z], [-x, y, -z], [-x, r, 0], [x, r, 0], color);
    for (const s of [-1, 1]) { const e = s * (x - 0.3); f.quad([e, y, s * z], [e, y, -s * z], [e, r - 0.1, 0], [e, r - 0.1, 0], wall); f.quad([s * x, y, -s * z], [s * x, y, s * z], [s * x, r, 0], [s * x, r, 0], color); }
  },
  flat(f, x, z, y, r, color) {
    const h = 0.75, t = 0.32;
    f.quad([-x, y + 0.02, z], [x, y + 0.02, z], [x, y + 0.02, -z], [-x, y + 0.02, -z], mix(color, '#ffffff', 0.55));
    f.box(-x, y, z - t, x, y + h, z, color); f.box(-x, y, -z, x, y + h, -z + t, color);
    f.box(-x, y, -z + t, -x + t, y + h, z - t, color); f.box(x - t, y, -z + t, x, y + h, z - t, color);
  },
  saw(f, x, z, y, r, color, wall, pane) {
    const n = Math.max(2, Math.round(x / 1.7)), w = (2 * x) / n, h = Math.min(1.7, w * 0.6);
    for (let i = 0; i < n; i++) {
      const a = -x + i * w, b = a + w;
      f.quad([a, y, z], [b, y, z], [b, y + h, z], [b, y + h, z], color);
      f.quad([a, y, z], [b, y + h, z], [b, y + h, -z], [a, y, -z], color);
      f.quad([b, y, -z], [a, y, -z], [b, y + h, -z], [b, y + h, -z], color);
      f.quad([b, y, z], [b, y, -z], [b, y + h, -z], [b, y + h, z], ...pane);
    }
  },
};

const inUse = (m) => m.in.length > 0 || Boolean(m.exported);

/** In the timeline every building is nearly white, and is tinted by what a merge does to it. */
const past = ({ wall, roof }) => ({ wall: `#${mix(wall, '#f1f3f6', 0.8).getHexString()}`, roof: `#${mix(roof, '#d5dbe3', 0.55).getHexString()}` });
const BUILT = { new: '#8fdcab', gone: '#ef8a98', changed: '#ffd08a' };

/** In the city of a pull request, what stays the same is nearly white, so that what changes stands out. */
function proposed(id, { wall, roof }, change) {
  const status = change.modules[id]?.status, pale = (k) => ({ wall: `#${mix(wall, '#f1f3f6', k).getHexString()}`, roof: `#${mix(roof, '#d5dbe3', k).getHexString()}` });
  if (change.plan && status === 'gone') return pale(0.6);                // it still stands today, and its frame says the rest
  return { new: { wall: '#dcf2e1', roof: '#2c9457' }, gone: { wall: '#f4d8dc', roof: '#b9475a' }, changed: {}, unread: pale(0.3), words: pale(0.6) }[status] ?? pale(change.touched[id] ? 0.6 : 0.88);
}

/** Everything above the ground floor. Lit windows mean something in the package imports this module. */
function upperStoreys(m) {
  const f = new Faces(), x = m.w / 2, z = m.d / 2, top = m.h, lit = inUse(m);
  const { wall, roof } = m;
  f.box(-x, WALL, -z, x, top, z, wall);
  f.box(-x - 0.18, WALL - 0.1, -z - 0.18, x + 0.18, WALL + 0.14, z + 0.18, '#cfdcef');
  f.box(-x - 0.28, top, -z - 0.28, x + 0.28, top + 0.22, z + 0.28, '#cfdcef');
  const storeys = Math.floor((top - WALL - 0.5) / 2.3);
  for (let s = 0; s < storeys; s++) {
    const y = WALL + 0.75 + s * 2.3, across = Math.max(2, Math.round(m.w / 1.9)), deep = Math.max(1, Math.round(m.d / 2.2));
    const pane = (k) => (lit ? ((hash(m.id + s + k) % 5) < 3 ? ['#ffdf94', 1.1 + (hash(m.id + k + s) % 9) / 9, 0.35] : ['#7fa9d6', 0, 1]) : ['#39465c', 0, 1]);
    for (let k = 0; k < across; k++) {
      const c = -x + (m.w * (k + 0.5)) / across;
      f.quad([c - 0.4, y, z + 0.03], [c + 0.4, y, z + 0.03], [c + 0.4, y + 1.2, z + 0.03], [c - 0.4, y + 1.2, z + 0.03], ...pane(k));
      f.quad([c + 0.4, y, -z - 0.03], [c - 0.4, y, -z - 0.03], [c - 0.4, y + 1.2, -z - 0.03], [c + 0.4, y + 1.2, -z - 0.03], ...pane(k + 20));
    }
    for (let k = 0; k < deep; k++) {
      const c = -z + (m.d * (k + 0.5)) / deep;
      f.quad([x + 0.03, y, c + 0.4], [x + 0.03, y, c - 0.4], [x + 0.03, y + 1.2, c - 0.4], [x + 0.03, y + 1.2, c + 0.4], ...pane(k + 40));
      f.quad([-x - 0.03, y, c - 0.4], [-x - 0.03, y, c + 0.4], [-x - 0.03, y + 1.2, c + 0.4], [-x - 0.03, y + 1.2, c - 0.4], ...pane(k + 60));
    }
  }
  const e = 0.42, y = top + 0.22;
  ROOF[m.shape](f, x + e, z + e, y, y + Math.min(3, m.d * 0.3), roof, wall, lit ? ['#ffdf94', 0.8, 0.5] : ['#39465c', 0, 1]);
  return f.geometry();
}

function groundFloor(f, m) {
  const x0 = m.x - m.w / 2, x1 = m.x + m.w / 2, z0 = m.z - m.d / 2, z1 = m.z + m.d / 2, { wall } = m, inner = '#dfe8f5', lamp = inUse(m) ? 1 : 0;
  const a = m.x - DOOR / 2, b = m.x + DOOR / 2;
  f.box(x0, 0, z0, x1, WALL, z0 + T, wall, inner);
  f.box(x0, 0, z0, x0 + T, WALL, z1, wall, inner);
  f.box(x1 - T, 0, z0, x1, WALL, z1, wall, inner);
  f.box(x0, 0, z1 - T, a, WALL, z1, wall, inner);
  f.box(b, 0, z1 - T, x1, WALL, z1, wall, inner);
  f.box(a, 2.45, z1 - T, b, WALL, z1, wall, inner);
  const trim = m.roof;
  f.box(a - 0.16, 0, z1 - 0.02, a, 2.6, z1 + 0.09, trim);
  f.box(b, 0, z1 - 0.02, b + 0.16, 2.6, z1 + 0.09, trim);
  f.box(a - 0.16, 2.45, z1 - 0.02, b + 0.16, 2.62, z1 + 0.09, trim);
  f.quad([x0 + T, 0.03, z1], [x1 - T, 0.03, z1], [x1 - T, 0.03, z0 + T], [x0 + T, 0.03, z0 + T], '#d9b48c', 0.35 * lamp);
  // lamplight on the inside walls, so an open door shows a lit room
  const e = 0.012, wl = x0 + T + e, wr = x1 - T - e, back = z0 + T + e, front = z1 - T;
  f.quad([wl, 0.03, back], [wr, 0.03, back], [wr, WALL, back], [wl, WALL, back], '#f6e3bd', 0.75 * lamp);
  f.quad([wl, 0.03, front], [wl, 0.03, back], [wl, WALL, back], [wl, WALL, front], '#f3e2c4', 0.55 * lamp);
  f.quad([wr, 0.03, back], [wr, 0.03, front], [wr, WALL, front], [wr, WALL, back], '#f3e2c4', 0.55 * lamp);
  f.box(x0 - 0.08, 0, z0 - 0.08, x0 + T, 0.35, z1 + 0.08, '#b9c8df');
  f.box(x1 - T, 0, z0 - 0.08, x1 + 0.08, 0.35, z1 + 0.08, '#b9c8df');
  return [[x0, z0, x1, z0 + T], [x0, z0, x0 + T, z1], [x1 - T, z0, x1, z1], [x0, z1 - T, a, z1], [b, z1 - T, x1, z1]];
}

/** Where the benches go: along the back wall, then the sides. */
export function benchSpots(m) {
  const spots = [], x0 = m.x - m.w / 2, x1 = m.x + m.w / 2, z0 = m.z - m.d / 2, z1 = m.z + m.d / 2;
  const back = Math.floor((m.w - 0.9) / 1.5), side = Math.max(0, Math.floor((m.d - 3.2) / 1.6));
  for (let k = 0; k < back; k++) spots.push({ x: m.x + (k - (back - 1) / 2) * 1.5, z: z0 + 0.62, r: 0 });
  for (let k = 0; k < side; k++) for (const s of [-1, 1]) spots.push({ x: s < 0 ? x0 + 0.62 : x1 - 0.62, z: z0 + 2.1 + k * 1.6, r: s < 0 ? Math.PI / 2 : -Math.PI / 2 });
  if (m.w > 9) for (let k = 0; k < Math.floor((m.w - 5) / 2.4); k++) spots.push({ x: m.x + (k - (Math.floor((m.w - 5) / 2.4) - 1) / 2) * 2.4, z: m.z - 0.4, r: 0 });
  return spots;
}

/** Signs and labels, which have to stay readable after dark. */
const shining = { signs: [], labels: [] };

/** Signs and labels by day (0) and after dark (1). */
export function lightSigns(k) { for (const m of shining.signs) m.emissiveIntensity = 0.5 * k; for (const m of shining.labels) m.color.setScalar(1 - 0.22 * k); }

/** One texture holding many signs, and the quads that show them. A sign can have its own colour, and a second line in sub. */
export function signBoards(entries, { cols = 4, cw = 512, ch = 64, bg = '#0a377d', fg = '#ffffff', font = 34 } = {}) {
  const canvas = document.createElement('canvas'), rows = Math.ceil(entries.length / cols);
  canvas.width = cols * cw; canvas.height = rows * ch;
  const g = canvas.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  const p = [], uv = [], n = [], idx = [];
  entries.forEach((e, i) => {
    const cx = (i % cols) * cw, cy = Math.floor(i / cols) * ch, share = Math.min(1, (e.w / e.h) / (cw / ch));
    if (e.bg) { g.fillStyle = e.bg; g.fillRect(cx, cy, cw, ch); g.fillStyle = fg; }
    const write = (text, size, weight, y) => { do g.font = `${weight} ${size--}px Ubuntu, sans-serif`; while (g.measureText(text).width > cw * share - 26 && size > 12); g.fillText(text, cx + cw / 2, cy + y); };
    if (e.sub) { write(e.text, font, 700, ch * 0.36); write(e.sub, font * 0.62, 500, ch * 0.74); } else write(e.text, font, 500, ch / 2 + 2);
    const u0 = (cx + (cw * (1 - share)) / 2) / canvas.width, u1 = (cx + (cw * (1 + share)) / 2) / canvas.width, v1 = 1 - cy / canvas.height, v0 = 1 - (cy + ch) / canvas.height;
    const at = p.length / 3, c = Math.cos(e.r ?? 0), s = Math.sin(e.r ?? 0);
    for (const [q, y, u, v] of [[-e.w / 2, 0, u0, v0], [e.w / 2, 0, u1, v0], [e.w / 2, e.h, u1, v1], [-e.w / 2, e.h, u0, v1]]) { p.push(e.x + q * c, e.y + y, e.z - q * s); n.push(s, 0, c); uv.push(u, v); }
    idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, roughness: 0.7, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0 }));
  shining.signs.push(mesh.material);
  return mesh;
}

export function label(text, { size = 1, color = '#0a377d', bg = '#ffffff' } = {}) {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d');
  g.font = '700 44px Ubuntu, sans-serif';
  canvas.width = g.measureText(text).width + 44; canvas.height = 68;
  g.font = '700 44px Ubuntu, sans-serif';
  g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, canvas.width, 68, 14); g.fill();
  g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(text, 22, 37);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, fog: false, depthWrite: false }));
  sprite.layers.set(1);                                          // the camera sees layer 1, reflections do not
  shining.labels.push(sprite.material); sprite.material.addEventListener('dispose', () => { map.dispose(); shining.labels = shining.labels.filter((m) => m !== sprite.material); });
  sprite.scale.set((canvas.width / 68) * size, size, 1);
  return sprite;
}

/** The pattern of small waves that the water uses. */
export function ripples() {
  const waves = document.createElement('canvas'); waves.width = waves.height = 256;
  const wg = waves.getContext('2d'), img = wg.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const a = (x / 256) * Math.PI * 2, b = (y / 256) * Math.PI * 2, i = (y * 256 + x) * 4;
    img.data[i] = 128 + 34 * (Math.sin(3 * a + 2 * b) + 0.6 * Math.sin(7 * a - 5 * b)); img.data[i + 1] = 128 + 34 * (Math.cos(4 * b - 2 * a) + 0.6 * Math.cos(9 * b + 4 * a)); img.data[i + 2] = 235; img.data[i + 3] = 255;
  }
  wg.putImageData(img, 0, 0);
  const ripple = new THREE.CanvasTexture(waves); ripple.wrapS = ripple.wrapT = THREE.RepeatWrapping; ripple.anisotropy = 8;
  return ripple;
}

export function buildWorld(scene, data, kit, colliders) {
  const ticks = [], up = Object.fromEntries(data.levers.map((l) => [l.id, true]));
  const marks = new Map(data.landmarks.map((l) => [l.id, l])), all = (kind) => data.landmarks.filter((l) => l.kind === kind);
  const runs = (mark) => data.levers.every((l) => l.place !== mark.id || up[l.id]);     // nobody has stopped it
  const nav = new Nav({ x0: -116, x1: 116, z0: data.north - 8, z1: 2 });
  // What stands in the way of anyone flying, with its full height.
  const tall = [], box3 = new THREE.Box3(), tower = (x0, z0, x1, z1, height) => tall.push({ x0, z0, x1, z1, height });
  /** A big model is mostly gaps, so its height is taken for each 2 m square, and equal neighbours are joined. */
  const stands = (o) => {
    const high = new Map(), corner = new THREE.Vector3(); o.updateMatrixWorld(true);
    o.traverse((n) => {
      if (!n.isMesh) return;
      const { position } = n.geometry.attributes, { index } = n.geometry;
      for (let i = 0; i < (index?.count ?? position.count); i += 3) {
        box3.makeEmpty(); for (let k = 0; k < 3; k++) box3.expandByPoint(corner.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(n.matrixWorld));
        if (box3.max.y < 1) continue;
        for (let a = Math.floor(box3.min.x / 2); a <= box3.max.x / 2; a++) for (let b = Math.floor(box3.min.z / 2); b <= box3.max.z / 2; b++) high.set(`${a},${b}`, Math.max(high.get(`${a},${b}`) ?? 0, Math.ceil(box3.max.y)));
      }
    });
    for (const [key, height] of high) {
      const [a, b] = key.split(',').map(Number); if (high.get(`${a - 1},${b}`) === height) continue;
      let to = a + 1; while (high.get(`${to},${b}`) === height) to++;
      tower(a * 2, b * 2, to * 2, b * 2 + 2, height);
    }
  };
  const shade = (o) => o.traverse((n) => { if (n.isMesh) { n.castShadow = n.receiveShadow = true; } });
  const matrix = (x, y, z, r = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r), new THREE.Vector3(s, s, s));
  const scatter = (name, matrices, shadow = true) => {
    if (!matrices.length) return [];
    const out = [];
    kit.getObjectByName(name).traverse((n) => {
      if (!n.isMesh) return;
      const mesh = new THREE.InstancedMesh(n.geometry, n.material, matrices.length);
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.castShadow = shadow; mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      scene.add(mesh); out.push(mesh);
    });
    return out;
  };

  // ---- ground and sea ----
  const land = new Faces(), n = data.north - 14;
  land.quad([-600, -0.12, 0], [600, -0.12, 0], [600, -0.12, n - 400], [-600, -0.12, n - 400], '#7cc296');
  land.quad([-114, -0.06, 0], [114, -0.06, 0], [114, -0.06, n], [-114, -0.06, n], '#e6dcc6');
  land.quad([-data.avenue / 2, -0.02, 0], [data.avenue / 2, -0.02, 0], [data.avenue / 2, -0.02, n], [-data.avenue / 2, -0.02, n], '#f7ecd6');
  for (const b of data.boroughs) for (const [x0, z0, x1, z1] of b.areas) {
    const tint = mix('#e0d8c6', b.color, 0.16), edge = mix('#e0d8c6', b.color, 0.75), k = 0.5;
    land.quad([x0, -0.048, z1], [x1, -0.048, z1], [x1, -0.048, z0], [x0, -0.048, z0], tint);
    for (const [a, c, e, g] of [[x0, z0, x1, z0 + k], [x0, z1 - k, x1, z1], [x0, z0, x0 + k, z1], [x1 - k, z0, x1, z1]]) land.quad([a, -0.028, g], [e, -0.028, g], [e, -0.028, c], [a, -0.028, c], edge);
  }
  for (const d of data.districts) land.quad([d.x0, -0.037, d.z0], [d.x1, -0.037, d.z0], [d.x1, -0.037, d.z1], [d.x0, -0.037, d.z1], mix('#d9d3c4', d.color, 0.24));
  const ground = new THREE.Mesh(land.geometry(), pave(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { avenue: data.avenue, north: n }));
  ground.receiveShadow = true;
  scene.add(ground);

  const ripple = ripples();
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1400, 900), float(new THREE.MeshStandardMaterial({ color: '#17698a', roughness: 0.14 }), ripple));
  sea.rotation.x = -Math.PI / 2; sea.position.set(0, -1.1, 450); sea.receiveShadow = true;
  scene.add(sea);

  // ---- landmarks ----
  const landmarks = {};
  for (const { id, model, height, x, z } of data.landmarks) {
    const o = kit.getObjectByName(model).clone(true);
    o.position.set(x, 0, z); shade(o); scene.add(o); stands(o);
    landmarks[id] = o;
    for (const [a, b, c, d] of colliders[model] ?? []) nav.add([a + x, b + z, c + x, d + z], height, id);
  }
  nav.add([-116, -0.6, 116, 3], 0.1);                                     // keep to the quay
  const ships = {}, hulls = {};
  data.ships.forEach(({ name, x }, i) => {
    const ship = kit.getObjectByName('ship').clone(true), board = label(name, { size: 1.9 });
    ship.position.set(x, -0.4, 19); ship.rotation.y = x < 0 ? Math.PI : Math.PI; shade(ship);
    board.position.set(x, 13.2, 14); scene.add(ship, board); stands(ship);
    ships[name] = new THREE.Vector3(x, 8, 19); hulls[name] = ship;
    ticks.push((t) => { ship.position.y = -0.4 + 0.12 * Math.sin(t * 0.9 + i); ship.rotation.z = 0.016 * Math.sin(t * 0.7 + i * 2); });
  });

  for (const mark of all('scheduler')) {
    const hands = [];
    for (let k = 0; k < 4; k++) {
      const face = new THREE.Group();
      face.position.set(mark.x, 18.1, mark.z); face.rotation.y = (k * Math.PI) / 2;
      for (const [name, z] of [['hand_hour', 2.72], ['hand_minute', 2.78]]) { const h = kit.getObjectByName(name).clone(true); h.position.set(0, 0, z); face.add(h); hands.push([name, h]); }
      scene.add(face);
    }
    ticks.push(() => { if (!runs(mark)) return; const now = new Date(), min = now.getUTCMinutes() + now.getUTCSeconds() / 60, hour = (now.getUTCHours() % 12) + min / 60; for (const [name, h] of hands) h.rotation.z = -2 * Math.PI * (name === 'hand_hour' ? hour / 12 : min / 60); });
  }

  // Job slips on the first queue's belt. Every slip on the belt is a job waiting in the queue; when the belt is full they pile up in front.
  const [post] = all('queue'), SLOTS = 32, HEAP = 150, loop = 34 + Math.PI * 4.8, onBelt = Array(SLOTS).fill(null);
  const paperBox = new THREE.BoxGeometry(0.62, 0.1, 0.42), white = new THREE.MeshStandardMaterial({ color: '#fffdf4', roughness: 0.7 }), none = new THREE.Matrix4().makeScale(0, 0, 0);
  const slips = new THREE.InstancedMesh(paperBox, white, SLOTS + HEAP);
  slips.castShadow = true; slips.frustumCulled = false; if (post) scene.add(slips);
  let belt = 0;
  ticks.push((t, dt) => {
    if (!post) return;
    if (runs(post)) belt += dt * 1.1;
    for (let i = 0; i < SLOTS; i++) {
      if (!onBelt[i]) { slips.setMatrixAt(i, none); continue; }
      let s = (belt + (((i * 11) % SLOTS) * loop) / SLOTS) % loop, x, y, r;
      if (s < 17) { x = -8.5 + s; y = -1.2; r = 0; } else if ((s -= 17) < Math.PI * 2.4) { const a = s / 2.4 - Math.PI / 2; x = 8.5 + 2.4 * Math.cos(a); y = 1.2 + 2.4 * Math.sin(a); r = a + Math.PI / 2; }
      else if ((s -= Math.PI * 2.4) < 17) { x = 8.5 - s; y = 3.6; r = Math.PI; } else { const a = (s - 17) / 2.4 + Math.PI / 2; x = -8.5 + 2.4 * Math.cos(a); y = 1.2 + 2.4 * Math.sin(a); r = a + Math.PI / 2; }
      slips.setMatrixAt(i, matrix(post.x + x, 1.02, post.z - y, r));
    }
    slips.instanceMatrix.needsUpdate = true;
  });

  // ---- the tables in the square, where every piece of work ends up ----
  const TABLES = { done: ['Finished', '#0a377d'], gaps: ['Finished with gaps', '#8a5a00'], failed: ['Failed, and says so', '#b8143f'], forgotten: ['Nobody is working on it', '#b8143f'], away: ['Turned away', '#4a5670'] };
  const heaps = {};
  const [desk] = all('api'), hall = data.plazas.find((p) => desk && desk.z < p.z0 && desk.z > p.z1) ?? data.plazas[0];
  if (data.traffic && hall) Object.entries(TABLES).filter(([id]) => data.traffic.tables?.[id] !== '').forEach(([id, [name, color]], i, { length }) => {
    const text = data.traffic.tables?.[id] ?? name, x = (i - (length - 1) / 2) * 5.4, z = (hall.z0 + hall.z1) / 2 - 12, table = kit.getObjectByName('table').clone(true), sign = label(text, { size: 0.5, color: '#ffffff', bg: color });
    table.position.set(x, 0, z); shade(table); sign.position.set(x, 2.65, z); scene.add(table, sign);
    nav.add([x - 1.25, z - 0.65, x + 1.25, z + 0.65], 1);
    const mesh = new THREE.InstancedMesh(paperBox, white, 160); mesh.count = 0; mesh.castShadow = true; mesh.frustumCulled = false; scene.add(mesh);
    heaps[id] = { mesh, x, z };
  });
  /** Put real numbers on the belt and the tables. waiting is a list of papers, ends counts by table. */
  function showPapers(waiting, ends) {
    const there = new Set(waiting);
    for (let i = 0; i < SLOTS; i++) { if (there.has(onBelt[i])) there.delete(onBelt[i]); else onBelt[i] = null; }
    const rest = [...there];
    for (let i = 0; i < SLOTS && rest.length; i++) if (!onBelt[i]) onBelt[i] = rest.shift();
    if (post) for (let i = 0; i < HEAP; i++) slips.setMatrixAt(SLOTS + i, i < rest.length ? matrix(post.x - 7 + (i % 10) * 0.8, 0.17 + 0.11 * Math.floor(i / 10), post.z + 4.6, ((i * 7) % 5) * 0.09 - 0.18) : none);
    for (const [id, { mesh, x, z }] of Object.entries(heaps)) {
      const n = Math.min(160, ends[id]);
      if (n === mesh.count) continue;
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, matrix(x - 0.75 + (i % 3) * 0.75, 0.97 + 0.1 * Math.floor(i / 6), z - 0.28 + (Math.floor(i / 3) % 2) * 0.55, ((i * 5) % 7) * 0.05 - 0.15));
      mesh.count = n; mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // ---- the records in an archive, and how they are joined ----
  const models = new Map();
  for (const mark of all('database').filter((l) => l.records)) {
    const { centre, main, links } = mark.records;
    const model = new THREE.Group(), spots = {}, kinds = [...new Set(links.flatMap(([a, , b]) => [a, b]))];
    const outer = kinds.filter((k) => k !== centre);
    spots[centre] = new THREE.Vector3(0, 8.6, 0);
    outer.forEach((k, i) => { const a = (i / outer.length) * Math.PI * 2; spots[k] = new THREE.Vector3(8.6 * Math.cos(a), 5.6 + 2.6 * (i % 3) - (k === main[0] ? 0 : 0.5), 8.6 * Math.sin(a)); });
    const tone = { ...Object.fromEntries(main.map((k) => [k, '#46c3d7'])), [centre]: '#ff2e5f' };
    for (const k of kinds) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(k === centre ? 1 : tone[k] ? 0.75 : 0.5, 32, 20), new THREE.MeshStandardMaterial({ color: tone[k] ?? '#f2bd4e', roughness: 0.3, emissive: tone[k] ?? '#f2bd4e', emissiveIntensity: 0.25 }));
      ball.position.copy(spots[k]); ball.castShadow = true;
      const tag = label(k, { size: 0.72 }); tag.position.copy(spots[k]).add(new THREE.Vector3(0, k === centre ? 1.6 : 1.2, 0));
      model.add(ball, tag);
    }
    for (const [a, link, b] of links) {
      const p = spots[a], q = spots[b], self = a === b;
      const curve = self ? new THREE.CatmullRomCurve3([p, p.clone().add(new THREE.Vector3(1.2, -1.6, 0.6)), p.clone().add(new THREE.Vector3(-0.9, -1.9, -0.7)), p]) : new THREE.LineCurve3(p, q);
      model.add(new THREE.Mesh(new THREE.TubeGeometry(curve, self ? 30 : 1, 0.07, 8), new THREE.MeshStandardMaterial({ color: '#0a377d', roughness: 0.5 })));
      const tag = label(link, { size: 0.36, color: '#ffffff', bg: '#0a377d' }); tag.position.copy(self ? p.clone().add(new THREE.Vector3(0, -2, 0)) : p.clone().lerp(q, 0.55)); model.add(tag);
    }
    model.position.set(mark.x, 0, mark.z); scene.add(model); tower(mark.x - 9.5, mark.z - 9.5, mark.x + 9.5, mark.z + 9.5, 11); models.set(mark.id, model);
    ticks.push((t, dt) => { if (runs(mark)) model.rotation.y += dt * 0.06; });
  }

  // ---- one building per module ----
  const styles = new Map(data.districts.map((d) => [d.id, { borough: d.borough, roof: d.color, wall: d.wall, shape: d.shape }]));
  const modules = Object.entries(data.modules).map(([id, m]) => { const file = id.split('/').pop(); return Object.assign(m, { id, name: m.name ?? file.slice(0, file.lastIndexOf('.')), ...styles.get(m.district) }, data.change && proposed(id, styles.get(m.district), data.change), data.timeline && past(styles.get(m.district))); });
  const unlit = Array.from({ length: Math.max(1, data.levers.length) }, () => new THREE.Vector4());   // plots of stopped buildings
  const floor = new Faces(), uppers = modules.map(upperStoreys), ghosts = new THREE.Group(), airy = new Faces(), planned = (m) => Boolean(data.change?.plan) && data.change.modules[m.id]?.status === 'new';   // what is only planned can be seen through
  // In the timeline buildings come, grow and go, so there the ground floors are pieces of their own too.
  const lowers = data.timeline ? modules.map((m) => { const f = new Faces(); groundFloor(f, { ...m, x: 0, z: 0 }); return f.geometry(); }) : [], pieces = [...uppers, ...lowers];
  const batch = new THREE.BatchedMesh(pieces.length, pieces.reduce((s, g) => s + g.attributes.position.count, 0), pieces.reduce((s, g) => s + g.index.count, 0), glaze(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })));
  const mist = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide });
  const benches = [], signs = [], drafts = [], flags = [], scaffolds = [], chimneys = [], smoky = [];
  modules.forEach((m, i) => {
    m.upper = batch.addInstance(batch.addGeometry(uppers[i]));
    batch.setMatrixAt(m.upper, matrix(m.x, 0, m.z));
    if (data.timeline) m.lower = batch.addInstance(batch.addGeometry(lowers[i])); else for (const box of groundFloor(planned(m) ? airy : floor, m)) nav.add(box, m.h, m);
    if (planned(m)) { batch.setVisibleAt(m.upper, false); m.draft = new THREE.Mesh(uppers[i], mist); m.draft.position.set(m.x, 0, m.z); ghosts.add(m.draft); }
    if (!data.timeline) tower(m.x - m.w / 2 - 0.5, m.z - m.d / 2 - 0.5, m.x + m.w / 2 + 0.5, m.z + m.d / 2 + 0.5, m.h + (m.churn ? 3.4 : 0.3 + Math.min(3, m.d * 0.3)));
    m.door = { x: m.x, z: m.z + m.d / 2 + 1.2 };
    m.inside = { x: m.x, z: m.z + m.d / 2 - 1.7 };
    const altered = new Set((data.change?.modules[m.id]?.fns ?? []).filter((f) => f.status !== 'words').map((f) => m.fns[f.i])), size = (fn) => fn.b - fn.a + (altered.has(fn) ? 1e6 : 0), list = m.fns.filter((fn) => fn.k !== 'class' || !m.fns.some((o) => o.o === fn.n));
    const spotsHere = benchSpots(m);
    m.benches = [...list].sort((a, b) => size(b) - size(a)).slice(0, spotsHere.length).map((fn, k) => ({ ...spotsHere[k], fn }));
    if (!planned(m)) for (const b of m.benches) benches.push(matrix(b.x, 0.03, b.z, b.r));
    (planned(m) ? drafts : signs).push({ text: m.name, x: m.x, y: WALL - 0.52, z: m.z + m.d / 2 + 0.2, w: Math.min(5.2, m.w - 0.4), h: 0.62, bg: m.roof });
    if (m.tests) flags.push(matrix(m.x + m.w / 2 - 0.2, WALL, m.z + m.d / 2 + 0.3));
    if (!m.doc && !data.change && !data.timeline) scaffolds.push(matrix(m.x - m.w / 2 + 1.7, 0, m.z + m.d / 2 + 0.75, 0, Math.min(1, (m.w / 2 - DOOR / 2 + 0.4) / 3.2)));
    if (m.churn && !data.change) {                                 // building work means something else there
      const at = [m.x + m.w * 0.2, m.h + STACK[m.shape], m.z - m.d * 0.18];
      chimneys.push(matrix(...at));
      for (let k = 0; k < Math.min(7, Math.ceil(m.churn / 5)); k++) smoky.push([at, k, Math.min(1.5, 0.5 + m.churn / 30)]);
    }
  });
  batch.castShadow = batch.receiveShadow = true; scene.add(batch);
  const ground1 = new THREE.Mesh(data.timeline ? new THREE.BufferGeometry() : floor.geometry(), glaze(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), unlit));
  ground1.castShadow = ground1.receiveShadow = true; if (!data.timeline) scene.add(ground1);
  const nameplates = signBoards(signs); scene.add(nameplates);
  if (drafts.length) { ghosts.add(new THREE.Mesh(airy.geometry(), mist), signBoards(drafts)); scene.add(ghosts); }
  scatter('bench', benches, false); scatter('flag', flags); scatter('scaffold', scaffolds); scatter('chimney', chimneys);

  const smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false }), Math.max(1, smoky.length));
  smoke.frustumCulled = false; scene.add(smoke);
  ticks.push((t) => {
    smoky.forEach(([at, k, big], i) => { const s = (t * 0.16 + k / 7 + (i % 13) * 0.07) % 1; smoke.setMatrixAt(i, matrix(at[0] + s * 2.2, at[1] + 1.7 + s * 5, at[2] - s * 0.8, i, big * (0.35 + 1.5 * s) * (1 - s ** 4))); });
    smoke.instanceMatrix.needsUpdate = true;
  });

  // ---- avenue: district boards, trees, lamps ----
  const boards = [], posts = new Faces(), trees = [], lamps = [];
  for (const d of data.districts) {
    const s = d.side === 'west' ? -1 : 1, x = s * (data.avenue / 2 + 2.6), z = d.z0 - 0.5;
    posts.box(x - 2.4, 2.2, z - 0.09, x + 2.4, 3.3, z + 0.09, d.color);
    for (const e of [-2.1, 2.1]) { posts.box(x + e - 0.08, 0, z - 0.07, x + e + 0.08, 2.3, z + 0.07, '#16264a'); nav.add([x + e - 0.1, z - 0.1, x + e + 0.1, z + 0.1], 2); }
    for (const r of [0, Math.PI]) boards.push({ text: d.label, x, y: 2.25, z: z + (r ? -0.11 : 0.11), w: 4.7, h: 1.0, r, bg: d.color });
  }
  // The name of each borough hangs over its side of the avenue where it begins.
  const gantries = [];
  for (const b of data.boroughs) for (const [s, at] of b.signs) {
    const foot = s * (data.avenue / 2 + 0.7), z = at - 0.4, mid = s * 3.75;
    posts.box(foot - 0.16, 0, z - 0.16, foot + 0.16, 7.75, z + 0.16, '#16264a');
    posts.box(Math.min(foot, s * 0.4), 7.55, z - 0.12, Math.max(foot, s * 0.4), 7.75, z + 0.12, '#16264a');
    posts.box(mid - 3.2, 5.75, z - 0.08, mid + 3.2, 7.55, z + 0.08, b.color);
    tower(Math.min(foot, s * 0.4), z - 0.3, Math.max(foot, s * 0.4), z + 0.3, 7.8);
    nav.add([foot - 0.2, z - 0.2, foot + 0.2, z + 0.2], 2);
    for (const r of [0, Math.PI]) gantries.push({ text: b.name, sub: b.of, x: mid, y: 5.8, z: z + (r ? -0.1 : 0.1), w: 6.3, h: 1.7, r, bg: b.color });
  }
  const wardAt = (x, z) => data.boroughs.find((b) => b.areas.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1));
  const postMesh = new THREE.Mesh(posts.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true })); postMesh.castShadow = true; scene.add(postMesh);
  scene.add(signBoards(boards, { cols: 4, cw: 512, ch: 110, font: 60 }));
  if (gantries.length) scene.add(signBoards(gantries, { cols: 2, cw: 890, ch: 240, font: 104 }));
  let turn = 0;
  for (const m of modules) {
    if (Math.abs(m.x) - m.w / 2 > data.avenue / 2 + 9) continue;   // not the first plot from the avenue
    const x = Math.sign(m.x) * (data.avenue / 2 + 0.9);
    (turn++ % 3 === 2 ? lamps : trees).push([x, m.z]);
  }
  for (const s of [-1, 1]) { for (let z = -8; z > -22; z -= 6) lamps.push([s * 8, z]); }
  for (const p of data.plazas) {
    const mid = (p.z0 + p.z1) / 2, spots = p.z0 - p.z1 < 60 ? [[9.4, 19], [9.4, 9], [9.4, -17]] : [[26, 28], [22, -25], [38, 27], [60, 25], [30, -25], [48, -27], [70, 9], [70, -14]];
    for (const s of [-1, 1]) for (const [x, z] of spots) trees.push([s * x, mid + z]);
  }
  for (let i = 0; i < 220; i++) { const s = i % 2 ? 1 : -1, r = hash(`tree${i}`); trees.push([s * (119 + (r % 90)), -4 - ((r >> 8) % Math.round(-n))]); }
  for (const [x, z] of [...trees, ...lamps]) if (Math.abs(x) < 114) nav.add([x - 0.22, z - 0.22, x + 0.22, z + 0.22], 0.5);
  const grown = (x, z) => 0.85 + (hash(`${x}${z}`) % 40) / 100;
  scatter('tree', trees.map(([x, z]) => matrix(x, -0.05, z, x * 7 + z, grown(x, z))));
  scatter('lamp', lamps.map(([x, z]) => matrix(x, 0, z)));
  for (const [name, spots, size] of [['tree', trees, grown], ['lamp', lamps, () => 1]]) {
    box3.setFromObject(kit.getObjectByName(name)); const wide = (box3.max.x - box3.min.x) / 2, high = box3.max.y - box3.min.y;
    for (const [x, z] of spots) { const k = size(x, z); tower(x - wide * k, z - wide * k, x + wide * k, z + wide * k, high * k); }
  }
  const cloth = new THREE.InstancedMesh(new THREE.BoxGeometry(0.72, 1.5, 0.05), new THREE.MeshStandardMaterial({ roughness: 0.9 }), lamps.length);     // banners in the borough's colour
  lamps.forEach(([x, z], i) => { cloth.setMatrixAt(i, matrix(x + Math.sign(x) * 0.5, 2.85, z)); cloth.setColorAt(i, new THREE.Color(wardAt(x + Math.sign(x), z)?.color ?? '#0a377d')); });
  cloth.castShadow = true; cloth.computeBoundingSphere(); scene.add(cloth);

  // ---- pools of light under the lamps and in front of the doors that are lit ----
  const spot = document.createElement('canvas'); spot.width = spot.height = 128;
  const sg = spot.getContext('2d'), fade = sg.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, a] of [[0, 1], [0.25, 0.62], [0.55, 0.2], [1, 0]]) fade.addColorStop(at, `rgba(255,255,255,${a})`);
  sg.fillStyle = fade; sg.fillRect(0, 0, 128, 128);
  const doors = data.timeline ? [] : modules.filter(inUse), pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(spot), color: '#ff9f45', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), lamps.length + doors.length);
  lamps.forEach(([x, z], i) => pools.setMatrixAt(i, matrix(x, 0.012, z, 0, 11)));
  doors.forEach((m, i) => pools.setMatrixAt(lamps.length + i, matrix(m.x, 0.02, m.door.z - 0.2, 0, 4.6)));
  pools.frustumCulled = false; pools.visible = false; scene.add(pools);

  // ---- levers ----
  const levers = data.levers.map((l) => {
    const [x, z] = l.at, base = kit.getObjectByName('lever').clone(true), arm = kit.getObjectByName('lever_arm').clone(true);
    base.position.set(x, 0, z); arm.position.set(x, 0.95, z + 0.05); arm.rotation.x = -0.5; shade(base); shade(arm);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14), new THREE.MeshBasicMaterial({ color: '#46c3d7' })); lamp.position.set(x, 2.86, z - 0.5);
    scene.add(base, arm, lamp);
    nav.add([x - 0.75, z - 0.6, x + 0.75, z + 0.6], 2);
    // what goes dark when it is pulled
    const m = data.modules[l.place], ship = l.place.startsWith('ship:') ? hulls[l.place.slice(5)] : null, thing = m ? null : ship ?? landmarks[l.place];
    const paints = [];
    thing?.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); paints.push([o.material, o.material.color.clone(), o.material.emissiveIntensity]); } });
    const at = m ? [m.x, m.z, m.h] : ship ? [ship.position.x, ship.position.z, 12] : [marks.get(l.place).x, marks.get(l.place).z, marks.get(l.place).height];
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 70, 20, 1, true), new THREE.MeshBasicMaterial({ color: '#ff2e5f', transparent: true, opacity: 0.38, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    beam.position.set(at[0], at[2] + 35, at[1]); beam.visible = false; scene.add(beam);
    const barrier = kit.getObjectByName('barrier').clone(true); shade(barrier); barrier.visible = false;
    barrier.position.set(x + (x > at[0] ? -3.6 : 3.6), 0, z); if (!ship) scene.add(barrier);
    return Object.assign(l, { position: new THREE.Vector3(x, 0, z), arm, lamp, beam, barrier, paints, module: m, swing: 0 });
  });
  if (levers.length) scene.add(signBoards(levers.map((l) => ({ text: l.name[0].toUpperCase() + l.name.slice(1), x: l.at[0], y: 1.98, z: l.at[1] - 0.38, w: 2.0, h: 0.52 })), { cols: 2, cw: 384, ch: 100, font: 58 }));
  // Whatever shines in the models shines harder after dark, unless its service is stopped.
  const shiny = new Map(); let night = 0;
  kit.traverse((o) => { if (o.isMesh && o.material.emissiveIntensity > 0 && o.material.emissive.getHex()) shiny.set(o.material, o.material.emissiveIntensity); });
  const glowing = (base) => base * (0.55 + 2.2 * night);
  function setNight(k) {
    night = k; pools.visible = k > 0; pools.material.color.set('#ff9f45').multiplyScalar(0.55 * k);
    for (const [material, base] of shiny) material.emissiveIntensity = glowing(base);
    for (const l of levers) for (const [material, , base] of l.paints) material.emissiveIntensity = up[l.id] ? glowing(base) : 0;
    lightSigns(k);
  }
  const dark = new THREE.Color('#4c5566'), lit = new THREE.Color('#ffffff');
  function setPower(id, on) {
    up[id] = on;
    const l = levers.find((q) => q.id === id);
    l.beam.visible = l.barrier.visible = !on; l.lamp.material.color.set(on ? '#46c3d7' : '#ff2e5f');
    for (const [material, color, glow] of l.paints) { material.color.copy(color); material.emissiveIntensity = on ? glowing(glow) : 0; if (!on) material.color.lerp(dark, 0.72); }
    if (l.module) {
      const m = l.module, door = doors.indexOf(m), plot = unlit[levers.indexOf(l)];
      batch.setColorAt(m.upper, on ? lit : dark);
      if (on) plot.set(0, 0, 0, 0); else plot.set(m.x - m.w / 2, m.z - m.d / 2, m.x + m.w / 2, m.z + m.d / 2);
      if (door >= 0) { pools.setMatrixAt(lamps.length + door, matrix(m.x, 0.02, m.door.z - 0.2, 0, on ? 4.6 : 0)); pools.instanceMatrix.needsUpdate = true; }
    }
    models.get(l.place)?.traverse((o) => { if (o.isMesh) o.material.emissiveIntensity = on ? 0.25 : 0; o.visible = true; });
  }
  ticks.push((t, dt) => { for (const l of levers) { l.swing += ((up[l.id] ? 0 : 1) - l.swing) * Math.min(1, dt * 9); l.arm.rotation.x = -0.5 + 1.25 * l.swing; } });

  // ---- the timeline: which buildings stand, and how large they are ----
  const every = [...modules], fronts = new Map(modules.map((m) => [m, m.z + m.d / 2])), full = new Map(modules.map((m) => [m, { w: m.w, d: m.d, h: m.h }])), size = new Map(modules.map((m) => [m, { from: [1, 0, 1], to: [1, 0, 1], t: 1 }]));
  const plates = nameplates.geometry.attributes.position, was = plates.array.slice(), RISE = 1.1;
  if (data.timeline) nameplates.frustumCulled = false;
  function shape(m, [w, h, d]) {
    const { d: deep } = full.get(m), front = fronts.get(m), there = h > 0.001, at = new THREE.Matrix4().compose(new THREE.Vector3(m.x, 0, front - (deep * d) / 2), new THREE.Quaternion(), new THREE.Vector3(w, Math.max(h, 0.001), d));
    for (const piece of [m.upper, m.lower]) { batch.setVisibleAt(piece, there && !(piece === m.upper && city.open === m)); batch.setMatrixAt(piece, at); }
    for (let k = every.indexOf(m) * 4, end = k + 4; k < end; k++) plates.setXYZ(k, m.x + (was[k * 3] - m.x) * (there ? w : 0), was[k * 3 + 1] * h, was[k * 3 + 2]);
    plates.needsUpdate = true;
  }
  /** Show a moment. `at(id)` says how a building is then, as { w, d, h, status, now }, or null if it doesn't stand. */
  function stand(at, still = false) {
    nav.back(); tall.length = low; modules.length = 0;
    for (const m of every) {
      const then = at(m.id), whole = full.get(m), s = size.get(m), k = 1 - (1 - s.t) ** 3;
      s.from = s.from.map((a, i) => a + (s.to[i] - a) * k); m.absent = !then;
      if (then) {
        Object.assign(m, { w: then.w, d: then.d, h: then.h, z: fronts.get(m) - then.d / 2 }); s.to = [m.w / whole.w, m.h / whole.h, m.d / whole.d];
        if (s.from[1] < 0.001) s.from = [s.to[0], 0, s.to[2]];                   // up from the ground
        for (const box of groundFloor(new Faces(), m)) nav.add(box, m.h, m);
        tower(m.x - m.w / 2 - 0.5, m.z - m.d / 2 - 0.5, m.x + m.w / 2 + 0.5, m.z + m.d / 2 + 0.5, m.h + 0.3 + Math.min(3, m.d * 0.3)); modules.push(m);
        for (const piece of [m.upper, m.lower]) batch.setColorAt(piece, tone.set((then.now && BUILT[then.status]) || '#ffffff'));
      } else s.to = [s.from[0], 0, s.from[2]];
      s.t = still ? 1 : 0; if (still) shape(m, s.to);
    }
  }
  const tone = new THREE.Color(), low = tall.length;
  if (data.timeline) ticks.push((t, dt) => { for (const m of every) { const s = size.get(m); if (s.t >= 1) continue; s.t = Math.min(1, s.t + dt / RISE); const k = 1 - (1 - s.t) ** 3; shape(m, s.from.map((a, i) => a + (s.to[i] - a) * k)); } });

  const city = {
    stand, ghosts, nav, tall, modules, landmarks, ships, tick: (t, dt) => ticks.forEach((f) => f(t, dt)), levers, setPower, setNight, lamps, surfaces: { ground, sea, flat: [pools] }, showPapers, wardAt,
    openRoof(m) { if (this.open === m) return; for (const [one, on] of [[this.open, true], [m, false]]) if (one?.draft) one.draft.visible = on; else if (one) batch.setVisibleAt(one.upper, on); this.open = m; },
  };
  return city;
}

/** Curves from a module's roof to everything it uses and everything that uses it. */
export function connections(m, byId) {
  const group = new THREE.Group(), roof = (k) => new THREE.Vector3(k.x, k.h + 1.5, k.z), from = roof(m);
  for (const [ids, color] of [[m.out, '#1ba7bf'], [m.in, '#ff2e5f']]) {
    const tubes = ids.map((id) => {
      const to = roof(byId.get(id)), mid = from.clone().lerp(to, 0.5);
      mid.y += 5 + from.distanceTo(to) * 0.22;
      return new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, to), 28, 0.16, 6);
    });
    if (tubes.length) group.add(new THREE.Mesh(mergeGeometries(tubes), new THREE.MeshBasicMaterial({ color, fog: false })));
  }
  return group;
}
