// What glows on the circuit board: the edges of the parts, the tracks between them, and what is printed on it. circuit.js says where it all goes.
import * as THREE from 'three';

/** How thick the darkness is, and how many dots the picture has. */
export const haze = { value: 0.0062 }, screen = { value: new THREE.Vector2(1, 1) };
const END = '#include <tonemapping_fragment>\n#include <colorspace_fragment>', ADD = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending };

/** A line is a strip that faces you and never gets thinner than a dot, but paler instead. */
function wire(edges) {
  const n = edges.length / 6, p = new Float32Array(n * 12), other = new Float32Array(n * 12), side = new Float32Array(n * 4), index = new Uint32Array(n * 6);
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
    const mine = i * 6 + (k > 1 ? 3 : 0), its = i * 6 + (k > 1 ? 0 : 3), to = (i * 4 + k) * 3;
    for (let q = 0; q < 3; q++) { p[to + q] = edges[mine + q]; other[to + q] = edges[its + q]; }
    side[i * 4 + k] = k % 2 ? 1 : -1; if (k === 3) index.set([0, 1, 2, 1, 3, 2].map((v) => v + i * 4), i * 6);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('other', new THREE.BufferAttribute(other, 3)); g.setAttribute('side', new THREE.BufferAttribute(side, 1)); g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}
const lineMaterial = () => new THREE.ShaderMaterial({
  ...ADD, uniforms: { screen, haze },
  vertexShader: `#include <batching_pars_vertex>
    attribute vec3 other; attribute float side; uniform vec2 screen; uniform float haze; varying vec3 vC; varying float vA, vS;
    void main(){
      float me = getIndirectIndex(gl_DrawID); mat4 at = modelViewMatrix * getBatchingMatrix(me); vec4 v = at * vec4(position, 1.), w = at * vec4(other, 1.); float far = length(v.xyz);
      if (v.z > -.25 && w.z > -.25) { gl_Position = vec4(2., 2., 2., 1.); return; }
      if (v.z > -.25) v = mix(v, w, (v.z + .25) / (v.z - w.z)); if (w.z > -.25) w = mix(w, v, (w.z + .25) / (w.z - v.z));
      vec4 c = projectionMatrix * v, d = projectionMatrix * w; vec2 s = (d.xy / d.w - c.xy / c.w) * screen; s = length(s) < 1e-4 ? vec2(1., 0.) : normalize(s);
      float raw = .055 * projectionMatrix[1][1] * screen.y * .5 / c.w, px = clamp(raw, 1.15, 5.);
      // The other end sees the line the other way round, so what is left there is right here, and the strip doesn't cross itself.
      float turn = gl_VertexID % 4 > 1 ? -1. : 1.; c.xy += vec2(-s.y, s.x) * side * turn * (px + 1.) / screen * c.w; c.z -= .0004 * c.w; gl_Position = c; vS = side;
      vA = exp(-haze * haze * far * far) * mix(.16, 1., clamp(raw / 1.1, 0., 1.)); vC = getBatchingColor(me).rgb;
    }`,
  fragmentShader: `varying vec3 vC; varying float vA, vS; void main(){ gl_FragColor = vec4(vC * .8, vA * smoothstep(1., .55, abs(vS)));
    ${END} }`,
});

/** Everything that stands on the board: its surfaces in one batch and their edges in another. Each of `all` is { shape: { solid, edges }, at, color, dim }. */
export class Outlines {
  constructor(parent, all, material) {
    const shapes = [...new Set(all.map((one) => one.shape))], room = (list) => [list.reduce((n, g) => n + g.attributes.position.count, 0), list.reduce((n, g) => n + g.index.count, 0)];
    const batch = (key, skin) => {
      const made = new Map(shapes.filter((s) => (key === 'edges' ? s.edges.length : s.solid)).map((s) => [s, key === 'edges' ? wire(s.edges) : s.solid])); if (!skin || !made.size) return null;
      const mesh = new THREE.BatchedMesh(all.length, ...room([...made.values()]), skin), ids = new Map([...made].map(([s, g]) => [s, mesh.addGeometry(g)]));
      for (const one of all) if (ids.has(one.shape)) { one[key] = mesh.addInstance(ids.get(one.shape)); mesh.setMatrixAt(one[key], one.at); }
      parent.add(mesh); return mesh;
    };
    this.solids = batch('solid', material); this.lines = batch('edges', lineMaterial()); if (this.lines) this.lines.renderOrder = 4;
    if (this.solids) this.solids.castShadow = this.solids.receiveShadow = false;
    const tone = new THREE.Color(), white = new THREE.Color('#ffffff');
    for (const one of all) { one.owner = this; this.paint(one, tone.copy(one.color).multiplyScalar(one.dim ?? 1)); this.solid(one, white); }
  }
  paint(one, color) { if (one.edges !== undefined) this.lines.setColorAt(one.edges, color); }
  solid(one, color) { if (one.solid !== undefined && this.solids) this.solids.setColorAt(one.solid, color); }
  move(one, at) { if (one.edges !== undefined) this.lines.setMatrixAt(one.edges, at); if (one.solid !== undefined && this.solids) this.solids.setMatrixAt(one.solid, at); }
  show(one, on) { if (one.edges !== undefined) this.lines.setVisibleAt(one.edges, on); if (one.solid !== undefined && this.solids) this.solids.setVisibleAt(one.solid, on); }
}

const ACROSS = 512, HALF = 0.15;
/** The tracks. Now and then something runs along each, and those that are lit carry a steady stream, from the importer to what it imports. */
export class Copper {
  constructor(scene, calm) {
    Object.assign(this, { scene, calm, all: [], points: 0, corners: 0, clock: { value: 0 }, dimmed: { value: 1 }, state: { value: null } });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      ...ADD, uniforms: { haze, screen, clock: this.clock, dimmed: this.dimmed, state: this.state },
      vertexShader: `attribute vec4 info; attribute vec3 tint, across; uniform sampler2D state; uniform vec2 screen; uniform float haze; varying vec3 vC; varying float vD, vS, vA, vN; flat varying vec4 vG;
        void main(){
          int n = int(info.y + .5); vG = texelFetch(state, ivec2(n % ${ACROSS}, n / ${ACROSS}), 0); vD = info.x; vS = info.z; vC = tint; vN = info.y;
          float far = length((modelViewMatrix * vec4(position, 1.)).xyz), dots = projectionMatrix[1][1] * screen.y * .5 / max(far, .1), raw = ${HALF} * info.w * dots, wide = ${HALF} * info.w * max(1., .75 / raw);
          vA = exp(-haze * haze * far * far) * mix(.3, 1., clamp(raw / .75, 0., 1.));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position + across * wide, 1.); }`,
      fragmentShader: `varying vec3 vC; varying float vD, vS, vA, vN; flat varying vec4 vG; uniform float clock, dimmed;
        void main(){
          float on = vG.x * step(vG.y - .3, vD), s = fract((vD - clock * 20.) / 26.), beat = smoothstep(0., .12, s) * smoothstep(.34, .12, s);
          float run = fract((vD - clock * 9.) / 420. + vN * .381966), now = smoothstep(.988, .996, run) * smoothstep(1., .998, run) * step(.001, clock);
          vec3 c = vC * (.46 * dimmed * vG.z + on * (.7 + 1.4 * beat) + now * 1.6 * dimmed) + vec3(1.) * (on * beat * .4 + now * .35 * dimmed);
          gl_FragColor = vec4(c, vA * smoothstep(1., .5, abs(vS)) * (.55 + .45 * step(.01, on + now)));
          ${END} }`,
    }));
    this.mesh.renderOrder = 2; this.mesh.frustumCulled = false; scene.add(this.mesh);
    this.joins = new THREE.InstancedMesh(new THREE.RingGeometry(0.13, 0.34, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false }), 1); this.joins.count = 0; this.joins.renderOrder = 2; this.joins.frustumCulled = false; scene.add(this.joins);
    this.grow(4096, 4096, 512);
  }
  get count() { return this.all.length; }

  /** Room for so many points, corners and tracks. */
  grow(points, corners, tracks) {
    const g = new THREE.BufferGeometry(), old = this.mesh.geometry; this.most = { points, corners, tracks };
    for (const [name, size] of [['position', 3], ['across', 3], ['info', 4], ['tint', 3]]) { const a = new Float32Array(points * size); if (old.attributes[name]) a.set(old.attributes[name].array.subarray(0, this.points * size)); g.setAttribute(name, new THREE.BufferAttribute(a, size)); }
    const index = new Uint32Array(corners); if (old.index) index.set(old.index.array.subarray(0, this.corners)); g.setIndex(new THREE.BufferAttribute(index, 1)); g.setDrawRange(0, this.corners); old.dispose(); this.mesh.geometry = g;
    const state = new Float32Array(ACROSS * Math.ceil(tracks / ACROSS) * 4); if (this.glow) state.set(this.glow); this.state.value?.dispose(); this.glow = state;
    this.state.value = new THREE.DataTexture(state, ACROSS, state.length / 4 / ACROSS, THREE.RGBAFormat, THREE.FloatType); this.state.value.needsUpdate = true;
    const rings = new THREE.InstancedBufferAttribute(new Float32Array(tracks * 16), 16), tones = new THREE.InstancedBufferAttribute(new Float32Array(tracks * 3), 3); rings.array.set(this.joins.instanceMatrix.array.subarray(0, this.joins.count * 16)); if (this.joins.instanceColor) tones.array.set(this.joins.instanceColor.array.subarray(0, this.joins.count * 3));
    this.joins.instanceMatrix = rings; this.joins.instanceColor = tones; this.joins.material.needsUpdate = true;
  }

  /** Draw these too: { points: [x, z, …], joins, color, wide, dim }. Each gets `at`, how far along each point lies, and `n`, its place here. */
  add(tracks) {
    const more = tracks.reduce((n, t) => n + t.points.length, 0), { most } = this;
    if (this.points + more > most.points || this.corners + 3 * more > most.corners || this.all.length + tracks.length > most.tracks) this.grow(Math.max(most.points, 2 * (this.points + more)), Math.max(most.corners, 6 * (this.points + more)), Math.max(most.tracks, 2 * (this.all.length + tracks.length)));
    const { geometry: g } = this.mesh, { position, across, info, tint } = g.attributes, ring = new THREE.Matrix4(), from = this.points, corner = this.corners;
    for (const t of tracks) {
      const p = t.points, m = p.length / 2, dir = (k) => { const x = p[2 * k + 2] - p[2 * k], z = p[2 * k + 3] - p[2 * k + 1], l = Math.hypot(x, z) || 1; return [x / l, z / l]; }, base = this.points; t.n = this.all.length; t.at = [0]; this.all.push(t);
      for (let i = 0; i < m; i++) {
        if (i) t.at.push(t.at[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]));
        const a = m > 1 ? dir(Math.max(0, i - 1)) : [1, 0], b = m > 1 ? dir(Math.min(m - 2, i)) : a, x = -(a[1] + b[1]), z = a[0] + b[0], l = (x * x + z * z) / 2 || 1;
        for (const s of [-1, 1]) { const k = this.points++; position.setXYZ(k, p[2 * i], 0.005, p[2 * i + 1]); across.setXYZ(k, (s * x) / l, 0, (s * z) / l); info.setXYZW(k, t.at[i], t.n, s, t.wide); tint.setXYZ(k, t.color.r, t.color.g, t.color.b); }
        if (i) { const k = base + 2 * i; for (const v of [k - 2, k, k - 1, k, k + 1, k - 1]) g.index.array[this.corners++] = v; }
      }
      this.glow.set([0, 0, t.dim, 0], t.n * 4);
      if (t.joins >= 0) { const k = this.joins.count++; this.joins.setMatrixAt(k, ring.makeTranslation(p.at(-2), 0.012, p.at(-1))); this.joins.setColorAt(k, new THREE.Color(t.color).multiplyScalar(t.dim)); }
    }
    for (const [name, size] of [['position', 3], ['across', 3], ['info', 4], ['tint', 3]]) { const a = g.attributes[name]; a.addUpdateRange(from * size, (this.points - from) * size); a.needsUpdate = true; }
    g.index.addUpdateRange(corner, this.corners - corner); g.index.needsUpdate = true; g.setDrawRange(0, this.corners); this.state.value.needsUpdate = true; this.joins.instanceMatrix.needsUpdate = this.joins.instanceColor.needsUpdate = true;
  }
  /** Only keep those that pass. */
  keep(passes) { const left = this.all.filter(passes); this.all = []; this.points = this.corners = this.joins.count = 0; this.mesh.geometry.setDrawRange(0, 0); if (left.length) this.add(left); }
  /** Light these up, each from so far along, and turn the rest down. With null, all shine as usual. */
  light(which) {
    this.all.forEach((t, n) => { const from = which?.get(t); this.glow.set([from === undefined ? 0 : 1, from ?? 0, t.dim, 0], n * 4); });
    this.bright = which ? 2.6 / Math.sqrt(Math.max(7, which.size)) : 1; if (which) for (const t of which.keys()) this.glow[t.n * 4] = this.bright;
    this.dimmed.value = which ? 0.35 : 1; this.state.value.needsUpdate = true;
  }
  tick(dt) { if (!this.calm.matches) this.clock.value += dt; }
}

const FONT = 'Ubuntu, sans-serif';
/** Names printed flat on the board, to be read from the south: { text, color, h, x, z, a }, where a is 0 to start at x and 1 to end there. `most` is how wide it may get. All are one picture and one mesh, four points each. */
export function printed(rows, { cw, ch, cols }) {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d'), deep = Math.max(1, Math.ceil(rows.length / cols)), k = Math.min(1, 8000 / (deep * ch)); canvas.width = Math.ceil(cols * cw * k); canvas.height = Math.ceil(deep * ch * k); g.scale(k, k); g.textBaseline = 'middle';
  const p = [], uv = [], index = [];
  rows.forEach((r, i) => {
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch; let size = ch * 0.74; do g.font = `500 ${size--}px ${FONT}`; while (g.measureText(r.text).width > cw - 8 && size > 8);
    g.fillStyle = r.color; g.fillText(r.text, x + 4, y + ch / 2 + 2, cw - 8);
    const used = Math.min(cw, g.measureText(r.text).width + 8), full = (used / ch) * r.h, w = Math.min(full, r.most ?? full), x0 = r.x - w * r.a, h = (r.h * w) / full, at = p.length / 3, u = [x / (cols * cw), (x + used) / (cols * cw)], v = [1 - y / (deep * ch), 1 - (y + ch) / (deep * ch)];
    p.push(x0, 0.015, r.z, x0 + w, 0.015, r.z, x0 + w, 0.015, r.z - h, x0, 0.015, r.z - h); uv.push(u[0], v[1], u[1], v[1], u[1], v[0], u[0], v[0]); index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  });
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false })); mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); mesh.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); mesh.geometry.setIndex(index); mesh.renderOrder = 3; mesh.frustumCulled = false;
  return mesh;
}
