// The countryside of the What if view: a field with a hedge round it, gates across its paths, cottages where they end, trees, flowers and sheep.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const WOOD = '#8a6239', PALE = '#d9bd8d', LEAF = '#4f8a45', LIGHT = '#74a94f';
const paint = (geometry, color) => {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, c = new THREE.Color(color), n = g.attributes.position.count, colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3)); g.deleteAttribute('uv'); return g;
};
const box = (w, h, d, x, y, z, color) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const ball = (r, x, y, z, color, sy = 1) => paint(new THREE.IcosahedronGeometry(r, 1).scale(1, sy, 1).translate(x, y, z), color);

/** A field gate, 3.4 m wide. Open, it stands swung back along the path. */
function gate(open) {
  const wood = open ? PALE : WOOD, leaf = mergeGeometries([...[0.35, 0.65, 0.95, 1.25].map((y) => box(3, 0.13, 0.08, 1.5, y, 0, wood)), box(0.14, 1.2, 0.1, 0.07, 0.8, 0, wood), box(0.14, 1.2, 0.1, 2.93, 0.8, 0, wood), paint(new THREE.BoxGeometry(3.05, 0.12, 0.07).rotateZ(0.3).translate(1.5, 0.8, 0.02), wood)]);
  if (open) leaf.rotateY(1.35);
  return mergeGeometries([leaf.translate(-1.5, 0, 0), box(0.26, 1.7, 0.26, -1.7, 0.85, 0, WOOD), box(0.26, 1.7, 0.26, 1.7, 0.85, 0, WOOD)]);
}
function cottage(wall, roof, window) {
  const top = new THREE.CylinderGeometry(0.01, 2.75, 1.9, 4, 1).rotateY(Math.PI / 4).scale(1.05, 1, 0.8).translate(0, 2.75, 0);
  return mergeGeometries([box(3.4, 1.9, 2.5, 0, 0.95, 0, wall), paint(top, roof), box(0.45, 1.3, 0.45, 1, 3.1, -0.2, '#a8927c'), box(0.7, 1.3, 0.08, 0, 0.65, 1.27, WOOD), box(0.6, 0.55, 0.08, -1.1, 1.1, 1.27, window), box(0.6, 0.55, 0.08, 1.1, 1.1, 1.27, window)]);
}
const MODELS = {
  open: () => gate(true), shut: () => gate(false),
  home: () => cottage('#fff6e2', '#b5532a', '#ffd76a'), cottage: () => cottage('#e6dcc8', '#a68c5b', '#7f8c8d'), empty: () => cottage('#c9ccc0', '#8f9686', '#7f8c8d'),
  post: () => mergeGeometries([box(0.2, 2.3, 0.2, 0, 1.15, 0, WOOD), box(1.5, 0.36, 0.1, 0.55, 1.95, 0, PALE), box(1.5, 0.36, 0.1, -0.55, 1.5, 0, PALE)]),
  flag: () => mergeGeometries([box(0.12, 3.6, 0.12, 0, 1.8, 0, '#ffffff'), box(1.6, 0.9, 0.06, 0.85, 3.1, 0, '#ff2e5f')]),
  door: () => mergeGeometries([box(0.4, 2.9, 0.5, -1, 1.45, 0, '#f4ead2'), box(0.4, 2.9, 0.5, 1, 1.45, 0, '#f4ead2'), box(2.8, 0.45, 0.6, 0, 3.05, 0, '#2f6f9f'), box(1.6, 2.7, 0.08, 0, 1.35, -0.1, '#2b3d4a')]),
  tree: () => mergeGeometries([box(0.5, 2.2, 0.5, 0, 1.1, 0, WOOD), ball(1.9, 0, 3.4, 0, LEAF), ball(1.4, 1.1, 2.9, 0.5, LIGHT), ball(1.3, -1, 3, -0.4, '#5d9a4c')]),
  hedge: () => ball(1, 0, 0.6, 0, LEAF, 0.85),
  sheep: () => mergeGeometries([ball(0.75, 0, 0.95, 0, '#fffdf4', 0.8), ball(0.6, 0, 1, -0.55, '#fffdf4', 0.85), box(0.4, 0.45, 0.5, 0, 1.15, 0.85, '#4a4038'), ...[[-0.3, 0.4], [0.3, 0.4], [-0.3, -0.6], [0.3, -0.6]].map(([x, z]) => box(0.14, 0.6, 0.14, x, 0.3, z, '#4a4038'))]),
  bale: () => paint(new THREE.CylinderGeometry(0.9, 0.9, 1.5, 14).rotateZ(Math.PI / 2).translate(0, 0.9, 0), '#e2c265'),
  poppy: () => ball(0.2, 0, 0.35, 0, '#e8472f'), daisy: () => ball(0.2, 0, 0.35, 0, '#fffbe8'), cornflower: () => ball(0.18, 0, 0.35, 0, '#5a78d8'),
};
/** The same thing in many places: [x, z, turn, size]. */
export function many(name, spots) {
  const mesh = new THREE.InstancedMesh(MODELS[name](), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }), spots.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  spots.forEach(([x, z, turn = 0, size = 1], i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0.08, z), q.setFromAxisAngle(up, turn), new THREE.Vector3(size, size, size))));
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; return mesh;
}
/** On the circuit board the field is a bare piece of board: dark, with a grid. */
export function blank(w, d) {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 256; g.fillStyle = '#0b1826'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#1b3a52'; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256);
  g.fillStyle = '#24475f'; for (let x = 32; x < 256; x += 64) for (let y = 32; y < 256; y += 64) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
  const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(w / 16, d / 16); map.anisotropy = 8; map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map }));
}
/** Mown stripes, with the odd darker tuft. */
export function meadow(w, d) {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 256; const random = chance(7);
  g.fillStyle = '#86bd68'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#8fc571'; g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 900; i++) { g.fillStyle = ['#7ab25e', '#99cd79', '#a5d283'][i % 3]; g.fillRect(random() * 256, random() * 256, 1.6, 4); }
  const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(w / 16, d / 16); map.anisotropy = 8; map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: 1 })); mesh.receiveShadow = true; return mesh;
}
/** The same numbers every time, so a field looks as it did on the last visit. */
const chance = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** Everything that only makes it a pleasant place. `lines` are the paths and `keep` the spots to leave free, so nothing grows on them. */
export function scenery({ x0, x1, z0, z1 }, lines, keep, seed) {
  const random = chance(1 + seed), busy = new Set(), cell = (x, z) => `${Math.floor(x / 3)},${Math.floor(z / 3)}`, group = new THREE.Group(), of = {};
  const fill = (x, z, r) => { for (let i = -r; i <= r; i += 1.5) for (let j = -r; j <= r; j += 1.5) busy.add(cell(x + i, z + j)); };
  for (const line of lines) for (let i = 1; i < line.length; i++) { const [a, b] = [line[i - 1], line[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2) || 1; for (let k = 0; k <= n; k++) fill(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, 2.5); }
  for (const [x, z, r] of keep) fill(x, z, r);
  const put = (name, x, z, size, turn = random() * 6.3) => (of[name] ??= []).push([x, z, turn, size]), area = (x1 - x0) * (z1 - z0);
  const sow = (name, count, room, size, together = 1, spread = 6) => { for (let i = 0; i < count; i++) { const cx = x0 + 4 + random() * (x1 - x0 - 8), cz = z0 + 4 + random() * (z1 - z0 - 8); for (let k = 0; k < together; k++) { const x = cx + (random() - 0.5) * spread, z = cz + (random() - 0.5) * spread; if (x < x0 + 2 || x > x1 - 2 || z < z0 + 2 || z > z1 - 2 || busy.has(cell(x, z))) continue; put(name, x, z, size * (0.8 + random() * 0.4)); if (room) fill(x, z, room); } } };
  sow('tree', area / 420, 3, 1.15); sow('sheep', area / 1500, 1.5, 1.25, 5, 13); sow('bale', area / 1800, 1.5, 1.1, 2, 7);
  for (const flower of ['poppy', 'daisy', 'cornflower']) sow(flower, area / 900, 0, 1.3, 9, 7);
  for (let x = x0; x <= x1; x += 1.5) for (const z of [z0, z1]) if (z === z0 || Math.abs(x) > 4) put('hedge', x, z, 0.95 + random() * 0.35);
  for (let z = z0; z <= z1; z += 1.5) for (const x of [x0, x1]) put('hedge', x, z, 0.95 + random() * 0.35);
  for (const [name, spots] of Object.entries(of)) group.add(many(name, spots));
  return group;
}
