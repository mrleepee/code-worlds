// Shows the logic of one function as roads on the meadow north of the city: every if, else, loop, try and return in it, drawn where the
// code has it. Real runs were recorded for every combination of a few inputs (record_paths.py). The way this input goes is bright, the ways
// only other inputs go are pale, and the ways nobody went are dashed. logic.js works all of that out; this file draws it.
import * as THREE from 'three';
import { Runs, SIZE, same } from './logic.js';

const NOW = '#0a5fb4', OTHER = '#8fb0dd', NEVER = '#a9b1bf', PART = '#ff2e5f';
const KIND = { if: 'IF', loop: 'LOOP', try: 'TRY', match: 'MATCH' }, HOW = { return: 'RETURN', raise: 'RAISE', continue: 'NEXT ROUND', break: 'LEAVE THE LOOP', finish: 'END' };
const UP = new THREE.Vector3(0, Math.sin(1.25), Math.cos(1.25)), LEANING = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.25, 0, 0));      // how the view from above looks down
const WIDEST = 330;                                                 // metres of meadow
const short = (text, n) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** The same road with its corners rounded. */
function round(points) {
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]], la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]), r = Math.min(1.6, la / 2, lc / 2);
    const p = [b[0] + ((a[0] - b[0]) / la) * r, b[1] + ((a[1] - b[1]) / la) * r], q = [b[0] + ((c[0] - b[0]) / lc) * r, b[1] + ((c[1] - b[1]) / lc) * r];
    for (const t of [0, 0.25, 0.5, 0.75, 1]) out.push([0, 1].map((k) => (1 - t) ** 2 * p[k] + 2 * t * (1 - t) * b[k] + t * t * q[k]));
  }
  return [...out, points.at(-1)];
}
/** A strip on the ground along these points, with its texture running the way it goes. */
function strip(line, width, y) {
  const position = [], uv = [], index = []; let run = 0;
  line.forEach(([x, z], i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / l) * width / 2, nz = ((b[0] - a[0]) / l) * width / 2;
    if (i) run += Math.hypot(x - line[i - 1][0], z - line[i - 1][1]);
    position.push(x + nx, y, z + nz, x - nx, y, z - nz); uv.push(run / 2.4, 0, run / 2.4, 1);
    if (i) { const k = i * 2; index.push(k - 2, k - 1, k, k, k - 1, k + 1); }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geometry.setIndex(index);
  return geometry;
}
function pattern(draw) {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 64; draw(g);
  const map = new THREE.CanvasTexture(c); map.wrapS = THREE.RepeatWrapping; map.anisotropy = 8; map.colorSpace = THREE.SRGBColorSpace; map.keep = true; return map;
}
/** Lines of code on a plate, as large as they fit. */
function plate(lines, w, h, bg, fg) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), k = 64; c.width = w * k; c.height = h * k;
  g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, c.width, c.height, 26); g.fill(); g.fillStyle = fg; g.textBaseline = 'middle'; g.textAlign = 'center';
  const row = (c.height - 24) / lines.length; let size = Math.min(row * 0.8, 74);
  do g.font = `500 ${size--}px "Ubuntu Mono", monospace`; while (size > 24 && lines.some((t) => g.measureText(t).width > c.width - 40));
  lines.forEach((t, i) => g.fillText(t, c.width / 2, 12 + row * (i + 0.5), c.width - 40));
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true }));
}
function clear(group) { group.traverse((o) => { o.geometry?.dispose(); if (o.material) { if (o.material.map && !o.material.map.keep) o.material.map.dispose(); o.material.dispose(); } }); group.clear(); }

export class Paths {
  /** Null if nothing has been recorded for this city. */
  static async load(world) {
    const found = await fetch(`${world.home}/paths.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!found) return null;
    const lost = found.maps ? [...new Set(Object.values(found.maps).map((m) => m.module))].filter((id) => !world.byId.has(id)) : ['an older kind of recording'];
    if (lost.length) { console.warn(`The recorded paths go through ${lost.join(', ')}, which this city does not have. Run record_paths.py again.`); return null; }
    return new Paths(world, found);
  }

  constructor(world, recording) {
    Object.assign(this, world);                                      // $, el, scene, camera, home, north, byId, you, look, talk, shut, showCode, travel, busy, still, canvas
    this.runs = new Runs(recording); this.on = false; this.above = 0; this.wantAbove = false; this.now = this.runs.first(); this.before = null; this.fn = recording.open; this.pick = 0; this.walking = null;
    this.ground = new THREE.Group(); this.tags = []; this.old = new Map(); this.zoom = 1; this.pan = { x: 0, z: 0 };
    this.arrows = pattern((g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.strokeStyle = '#0005'; g.lineWidth = 8; g.beginPath(); g.moveTo(20, 10); g.lineTo(40, 32); g.lineTo(20, 54); g.stroke(); });
    this.dashes = pattern((g) => { g.clearRect(0, 0, 64, 64); g.fillStyle = '#fff'; g.fillRect(0, 0, 36, 64); });
    this.calm = matchMedia('(prefers-reduced-motion: reduce)'); this.ray = new THREE.Raycaster(); this.spot = new THREE.Vector3();
    const { el, $ } = this;
    document.head.append(el('link', { rel: 'stylesheet', href: 'paths.css' }));
    this.panel = el('section', { id: 'paths', className: 'panel', hidden: true, ariaLabel: recording.title }); document.body.append(this.panel);
    this.button = el('button', { textContent: 'What if', onclick: () => (this.on ? this.leave() : this.begin()) }); $('bMap').before(this.button);
    for (const box of document.querySelectorAll('.stories')) (box.querySelector('#bFree, [data-close]') ?? box.lastChild).before(el('button', { textContent: 'Change an input, change the path', onclick: () => this.begin() }));
    this.listen();
  }
  /** From above, dragging moves the map, the wheel zooms, and a click opens what is under it. On foot the mouse works as it does in the city. */
  listen() {
    let held = null;
    const mine = (e) => this.on && e.target === this.canvas, over = (e) => mine(e) && this.wantAbove;
    addEventListener('pointerdown', (e) => { if (!mine(e)) return; held = { x: e.clientX, y: e.clientY, far: 0 }; if (over(e)) { e.stopPropagation(); this.canvas.setPointerCapture(e.pointerId); this.canvas.focus({ preventScroll: true }); } }, true);
    addEventListener('pointermove', (e) => {
      if (!held || !mine(e)) return;
      const dx = e.clientX - held.x, dy = e.clientY - held.y; Object.assign(held, { x: e.clientX, y: e.clientY, far: held.far + Math.abs(dx) + Math.abs(dy) });
      if (!over(e)) return; e.stopPropagation();
      const metre = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * (this.reach ?? 100)) / innerHeight; this.pan.x -= dx * metre; this.pan.z -= (dy * metre) / UP.y;
    }, true);
    addEventListener('pointerup', (e) => {
      const was = held; held = null; if (!was || !mine(e)) return; if (over(e)) e.stopPropagation();
      if (was.far > 5) return;
      const hit = this.under(e.clientX, e.clientY); if (hit !== null) { e.stopPropagation(); this.tell(hit); }
    }, true);
    addEventListener('wheel', (e) => { if (!over(e)) return; e.preventDefault(); e.stopPropagation(); this.closer(Math.exp(e.deltaY * 0.0012)); }, { capture: true, passive: false });
  }
  closer(by) { this.zoom = Math.min(1.6, Math.max(0.12, this.zoom * by)); }
  under(x, y) {
    this.camera.updateMatrixWorld(); this.ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), this.camera);
    const p = this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()); if (!p) return null;
    let best = null, near = 1; for (const n of this.logic.nodes) { const at = this.at(n), d = Math.max(Math.abs(p.x - at.x) / (SIZE.COL * 0.45 * this.scale), Math.abs(p.z - at.z) / (2.6 * this.scale)); if (d < near) { near = d; best = n.id; } } return best;
  }

  // ---- what is shown ----
  get logic() { return this.runs.logic(this.fn); }
  at({ x, y }) { return { x: (x - this.middle) * this.scale, z: this.south - y * this.scale }; }
  name(fn) { return fn.split('::')[1]; }
  chosenText(key, from = this.now) { const a = key.split('|'), b = from.split('|'); return a.flatMap((c, n) => (c === b[n] ? [] : [`“${this.runs.label(this.runs.inputs[n].id, c)}”`])).join(' and '); }
  words(node) { const { item } = node; return item.say || (item.how === 'finish' ? 'nothing more to do' : item.text); }

  begin() {
    if (this.on) return;
    this.clear();
    for (const id of ['talk', 'card', 'help', 'map', 'levers', 'start', 'code']) if (!this.$(id).hidden) this.shut(id);
    this.from = { x: this.you.position.x, z: this.you.position.z }; this.on = this.wantAbove = true; this.above = 1; document.body.classList.add('whatif'); this.panel.hidden = false; this.button.setAttribute('aria-pressed', 'true'); this.scene.add(this.ground);
    this.before = null; this.open(this.fn); this.panel.querySelector('button').focus({ preventScroll: true });
  }
  leave() {
    this.on = this.wantAbove = false; this.above = 0; this.walking = null; this.panel.hidden = true; this.recentre(); this.button.setAttribute('aria-pressed', 'false'); document.body.classList.remove('overhead', 'whatif');
    this.scene.remove(this.ground); clear(this.ground); this.wipe(); if (!this.$('talk').hidden) this.shut('talk');
    if (!this.busy()) { this.you.path = null; this.you.position.set(this.from.x, 0, this.from.z); } this.$('view').firstChild.focus({ preventScroll: true });
  }
  open(fn) {
    if (!this.$('talk').hidden) this.shut('talk');
    this.fn = fn; this.before = null; this.pick = 0; this.zoom = 1; this.pan = { x: 0, z: 0 }; this.walking = null; this.wantAbove = true;
    const { x0, x1 } = this.logic.bounds; this.scale = Math.min(1, WIDEST / (x1 - x0)); this.middle = (x0 + x1) / 2; this.south = this.north - 24;
    this.draw(); this.stand(); this.check();
  }
  choose(key) {
    if (key === this.now) return;
    this.before = this.now; this.now = key; this.pick = 0; this.stop(); this.draw();
  }
  /** Compare the steps with the code this city was built from. */
  async check() {
    const { fn } = this, about = this.runs.maps[fn]; if (this.old.has(fn)) return;
    const text = await fetch(`${this.home}/src/${about.module.replaceAll('/', '__')}.txt`).then((r) => (r.ok ? r.text() : '')).catch(() => '');
    this.old.set(fn, Boolean(text) && !same(about, text.split('\n'))); if (this.on && this.fn === fn && this.old.get(fn)) this.drawPanel();
  }

  // ---- drawing ----
  wipe() { this.tags.forEach((t) => t.tag.remove()); this.tags = []; }
  draw() {
    clear(this.ground); this.wipe(); const { logic, runs, fn, scale } = this, { x0, x1, y1 } = logic.bounds;
    this.calls = runs.calls(this.now, fn); this.way = this.calls.length ? runs.walk(fn, this.calls[Math.min(this.pick, this.calls.length - 1)].call) : null;
    this.known = { roads: new Set(), nodes: new Set() }; runs.maps[fn].calls.forEach((_, i) => { const w = runs.walk(fn, i); for (const kind of ['roads', 'nodes']) w[kind].forEach((r) => this.known[kind].add(r)); });
    this.parted = this.parting();
    const flat = (mesh, x, z, y) => { mesh.rotation.x = -Math.PI / 2; mesh.position.set(x, y, z); this.ground.add(mesh); return mesh; };
    const slab = flat(new THREE.Mesh(new THREE.PlaneGeometry((x1 - x0) * scale + 8, y1 * scale + 16), new THREE.MeshStandardMaterial({ color: '#eef1f6', roughness: 0.95 })), 0, this.south - (y1 * scale) / 2, 0.06); slab.receiveShadow = true;
    const place = (points) => round(points).map(([x, y]) => { const p = this.at({ x, y }); return [p.x, p.z]; });
    for (const road of logic.roads) {
      const state = this.way?.roads.has(road.id) ? 2 : this.known.roads.has(road.id) ? 1 : 0;
      const mesh = new THREE.Mesh(strip(place(road.points), [0.55, 1.1, 1.7][state] * scale, 0.09 + state * 0.03), new THREE.MeshBasicMaterial({ color: [NEVER, OTHER, NOW][state], map: [this.dashes, null, this.arrows][state], transparent: !state, side: THREE.DoubleSide })); this.ground.add(mesh);
    }
    const start = place([[0, -5], [0, 0]]); this.ground.add(new THREE.Mesh(strip(start, 1.7 * scale, 0.15), new THREE.MeshBasicMaterial({ color: this.way ? NOW : NEVER, side: THREE.DoubleSide })));
    for (const node of logic.nodes) this.raise(node, flat);
    // Which building this function lives in
    const m = this.byId.get(runs.maps[fn].module), a = new THREE.Vector3(m.x, m.h, m.z), b = new THREE.Vector3(start[0][0], 0.2, start[0][1]), mid = a.clone().lerp(b, 0.5).setY(m.h + 16);
    this.ground.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 40, 0.16, 6), new THREE.MeshBasicMaterial({ color: NOW })));
    this.tag('start', { x: 0, y: -5 }, 6, '', `${this.name(fn)} starts here`);
    this.dot = new THREE.Mesh(new THREE.SphereGeometry(1.1 * Math.max(scale, 0.6), 18, 12), new THREE.MeshBasicMaterial({ color: PART })); this.dot.visible = false; this.ground.add(this.dot);
    this.route = this.way ? this.way.seen.map((s) => { const line = place(logic.roads[s.road].points); return { ...s, line, long: line.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0) }; }) : []; this.leg = 0; this.gone = 0;
    this.drawPanel();
  }
  /** The first decision where this input goes another way than the one before it. */
  parting() {
    if (!this.before || !this.way) return null;
    const [was] = this.runs.calls(this.before, this.fn); if (!was) return null;
    const then = this.runs.walk(this.fn, was.call).seen, at = this.way.seen.findIndex((s, i) => s.road !== then[i]?.road); return at < 0 ? null : this.way.seen[at].node;
  }
  raise(node, flat) {
    const { item } = node, { x, z } = this.at(node), k = this.scale, state = this.way?.nodes.has(node.id) ? 2 : this.known.nodes.has(node.id) ? 1 : 0, tone = ['#7d8798', '#3d5f92', '#0a377d'][state], failed = this.way?.end.how === 'error' && this.way.end.node === node.id;
    if (item.t === 'do') {
      const lines = item.lines.map((l) => short(l.text, 46)), shown = lines.length > 3 ? [...lines.slice(0, 2), `and ${lines.length - 2} more`] : lines;
      flat(plate(shown, SIZE.COL * 0.85 * k, (2 + shown.length * 1.3) * k, ['#dfe3ea', '#d3e0f3', '#ffffff'][state], tone), x, z, 0.2);
      if (failed) this.tag('end bad', node, 8, '', 'An error is raised here'); return;
    }
    if (item.t === 'end') {
      const bad = item.how === 'raise', here = this.way?.end.node === node.id, inside = item.how === 'continue' || item.how === 'break';
      if (!inside) { const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.9 * k, 1.9 * k, 0.4, 28), new THREE.MeshStandardMaterial({ color: here ? (bad || failed ? '#b8143f' : '#17805a') : ['#c3c9d3', '#8fb0dd', '#8fb0dd'][state] })); disc.position.set(x, 0.3, z); this.ground.add(disc); }
      this.tag(`end ${here ? (bad || failed ? 'bad' : 'here') : ''} ${['never', 'other', 'now'][state]}`, node, here ? 9 : inside ? 1 : 6 + state / 4, HOW[item.how], item.how === 'finish' && !item.say ? 'nothing more to do' : short(this.words(node) || '', 40)); return;
    }
    const part = this.parted === node.id, diamond = new THREE.Mesh(new THREE.CylinderGeometry(2.1 * k, 2.1 * k, 0.4, 4), new THREE.MeshStandardMaterial({ color: part ? PART : ['#c3c9d3', '#8fb0dd', '#0a377d'][state] })); diamond.position.set(x, 0.3, z); this.ground.add(diamond);
    const code = item.text || (item.kind === 'try' ? 'to do this' : ''), key = item.kind === 'loop' ? (item.ways[0].sign === 'FOR EACH' ? 'FOR' : 'WHILE') : KIND[item.kind], rounds = item.kind === 'loop' && this.way ? this.way.seen.filter((s) => s.way === item.ways[0]).length : 0;
    this.tag(`fork ${['never', 'other', 'now'][state]} ${part ? 'part' : ''}`, node, 7 + state / 2 + (part ? 2 : 0), key, short(code, item.say ? 28 : 36), [item.say, rounds > 1 ? `${rounds} rounds` : ''].filter(Boolean).join(' · '));
    for (const w of item.ways) {
      const taken = this.way?.roads.has(w.road) ? 2 : this.known.roads.has(w.road) ? 1 : 0, more = w.sign === 'ELSE IF' ? short(w.text, 34) : '';
      this.tag(`way ${['never', 'other', 'now'][taken]}`, w.at, 5 + taken / 2, w.sign, more);
    }
  }
  tag(className, spot, rank, key, text = '', small = '') {
    const { el } = this, tag = el('span', { className: `mark ${className}` }, ...(key ? [el('b', { textContent: key })] : []), ...(text ? [el('code', { textContent: text })] : []), ...(small ? [el('small', { textContent: small })] : [])); tag.hidden = true; this.$('names').append(tag);
    this.tags.push({ tag, at: this.at(spot), rank, w: 0, h: 0, down: className.startsWith('fork') ? 10 : 0, side: spot.side ?? 0 });     // clear of the roads that leave it
  }

  drawPanel() {
    const { el, runs, fn, way } = this, about = runs.maps[fn], at = this.panel.scrollTop, had = this.panel.contains(document.activeElement) && document.activeElement.textContent, now = runs.chosen(this.now), forks = (f) => runs.logic(f).nodes.filter((n) => n.item.t === 'fork').length;
    this.listed ??= Object.keys(runs.maps).filter((f) => forks(f)).map((f) => ({ f, n: forks(f), turned: runs.inputs.some((i) => runs.matters(i.id, f)) })).sort((a, b) => b.n - a.n);
    const option = ({ f, n }) => el('option', { value: f, selected: f === fn, textContent: `${this.name(f)} (${n} ${n === 1 ? 'decision' : 'decisions'})` }), pick = el('select', { ariaLabel: 'Function', onchange: () => this.open(pick.value) }, el('optgroup', { label: 'These inputs change its path' }, ...this.listed.filter((l) => l.turned).map(option)), el('optgroup', { label: 'They make no difference here' }, ...this.listed.filter((l) => !l.turned).map(option)));
    const key = (color, text, dashed) => el('span', {}, el('i', { style: dashed ? `background:repeating-linear-gradient(90deg,${color} 0 6px,transparent 6px 10px)` : `background:${color}` }), text), quiet = runs.inputs.filter((i) => !runs.matters(i.id, fn));
    this.panel.replaceChildren(
      el('header', {}, el('h2', { textContent: this.name(fn) }), el('button', { textContent: 'Close', onclick: () => this.leave() })),
      el('p', { textContent: fn === runs.open ? runs.about : about.about?.replaceAll('`', '') || `In ${about.module}, lines ${about.a} to ${about.b}.` }),
      ...(this.old.get(fn) ? [el('p', { className: 'warn', textContent: 'This function has changed since the runs were recorded, so the map may be out of date. Run record_paths.py again.' })] : []),
      ...runs.inputs.filter((i) => !quiet.includes(i)).map((i) => this.choices(i, now)),
      ...(this.calls.length > 1 ? [el('div', { role: 'group', ariaLabel: 'Which call' }, el('h3', { textContent: `Called ${times(this.calls.reduce((s, c) => s + c.times, 0))}, ${this.calls.length} different ways` }), el('div', { className: 'choices' }, ...this.calls.map((c, i) => { const b = el('button', { textContent: `${i + 1}${c.times > 1 ? ` (${times(c.times)})` : ''}`, onclick: () => { this.stop(); this.pick = i; this.before = null; this.draw(); } }); b.setAttribute('aria-pressed', i === this.pick); return b; })))] : []),
      el('p', { className: 'result', role: 'status' }, ...this.told()),
      el('div', { className: 'row' }, ...(way ? [el('button', { className: 'go', textContent: this.walking ? 'Stop walking' : 'Walk this path', onclick: () => (this.walking ? this.stop() : this.walk()) })] : []), ...(this.wantAbove ? [['Closer', 0.7], ['Further', 1.4]].map(([textContent, by]) => el('button', { textContent, onclick: () => this.closer(by) })) : [el('button', { textContent: 'See it from above', onclick: () => { this.stop(); this.wantAbove = true; this.drawPanel(); } })])),
      el('div', { className: 'key' }, key(NOW, 'This input'), key(OTHER, 'Only other inputs'), key(NEVER, 'Never taken', true), ...(this.parted !== null ? [key(PART, 'Where it turns off')] : [])),
      el('label', { className: 'other' }, 'Another function', pick),
      ...(quiet.length ? [el('details', { open: quiet.length === runs.inputs.length }, el('summary', { textContent: `${quiet.length} ${quiet.length === 1 ? 'input makes' : 'inputs make'} no difference here` }), ...quiet.map((i) => this.choices(i, now)))] : []),
      el('p', { className: 'small', textContent: `Every path is a real run: ${Object.keys(runs.runs).length} were recorded on ${new Date(`${runs.on}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}, one for each combination of inputs.` }));
    this.panel.scrollTop = at; if (had) [...this.panel.querySelectorAll('button')].find((b) => b.textContent === had)?.focus({ preventScroll: true });
  }
  choices(input, now) {
    const { el, runs } = this;
    return el('div', { role: 'group', ariaLabel: input.ask }, el('h3', { textContent: input.ask }), el('div', { className: 'choices' }, ...input.choices.map((c) => { const b = el('button', { textContent: c.label, onclick: () => this.choose(runs.key({ ...now, [input.id]: c.id })) }); b.setAttribute('aria-pressed', c.id === now[input.id]); return b; })));
  }
  /** What happened, in a sentence or two. */
  told() {
    const { el, way, logic } = this; if (!way) return ['With this input the program never gets to this function.'];
    const asked = way.seen.filter((s) => s.way && s.way.sign !== 'TRY').length, node = way.end.node === null ? null : logic.nodes[way.end.node], out = [];
    if (this.before && this.parted !== null) { const item = logic.nodes[this.parted].item; out.push(`It turns off at `, el('code', { textContent: short(item.text || 'try', 60) }), '. '); } else if (this.before) out.push('The same path as before. ');
    out.push(`${asked} ${asked === 1 ? 'decision' : 'decisions'}, then `);
    if (way.end.how === 'error') out.push('an error is raised.'); else if (way.end.how === 'cut') out.push('the recording was cut short.'); else if (way.end.how === 'lost') out.push('the program goes on in a way this map can’t show.'); else out.push(way.end.how === 'finish' ? 'it reaches the end.' : `it ${way.end.how === 'raise' ? 'raises' : 'returns'}: `, ...(way.end.how === 'finish' || !node ? [] : [el('b', { textContent: node.item.say || short(node.item.text, 80) })]));
    return out;
  }

  // ---- on foot ----
  stand() { const p = this.at({ x: 0, y: -5 }); this.you.position.set(p.x, 0, p.z + 1); this.you.path = null; this.you.speed = 0; this.you.heading = Math.PI; this.look.yaw = 0; }
  walk() {
    this.wantAbove = false; this.look.want = 15; this.look.pitch = 0.5; this.stand(); this.walking = { leg: -1, wait: 0, been: new Set() }; if (!this.$('talk').hidden) this.shut('talk'); this.drawPanel(); this.nextLeg();
  }
  nextLeg() {
    const w = this.walking; w.leg += 1; const leg = this.route[w.leg]; if (!leg) { this.stop(); return; }
    w.again = w.been.has(leg.road); w.been.add(leg.road); w.wait = w.again || leg.node === null ? 0 : 0.7; this.you.path = leg.line.map(([x, z]) => ({ x, z }));
  }
  stop() { if (!this.walking) return; this.walking = null; this.you.path = null; this.drawPanel(); }
  /** What is within reach, for the E key. */
  near() { return this.logic.nodes.filter((n) => n.item.t !== 'do').map((n) => ({ at: { ...this.at(n), label: 1.6 }, text: n.item.t === 'fork' ? 'Look at this decision' : 'Look at this ending', run: () => this.tell(n.id) })); }
  /** Who goes along here, and which input would. */
  tell(id) {
    this.stop(); const { runs, fn, logic, way } = this, { item } = logic.nodes[id], about = runs.maps[fn], options = [], lines = item.lines ?? [{ a: item.a, b: item.b ?? item.a, text: item.text }], all = Object.keys(runs.runs).length;
    const send = (road, sign) => { const [key] = runs.through(fn, 'roads', road, this.now); if (!key || way?.roads.has(road)) return; options.push([`Go ${sign}: choose ${this.chosenText(key)}`, () => { this.choose(key); this.tell(id); }, true]); };
    let text;
    if (item.t === 'fork') {
      text = item.ways.map((w) => { const n = runs.through(fn, 'roads', w.road, this.now).length, went = way?.seen.filter((s) => s.way === w).length ?? 0; send(w.road, w.sign); return `${w.sign}${w.sign === 'ELSE IF' ? ` ${w.text}` : ''}: ${went ? `this input goes here${went > 1 ? `, ${times(went)}` : ''}` : 'not this input'}. ${n ? `${n} of ${all} runs do.` : 'No recorded run does.'}`; }).join('\n');
    } else { const n = runs.through(fn, 'nodes', id, this.now).length; text = `${lines.map((l) => l.text).filter(Boolean).join('\n')}\n${way?.nodes.has(id) ? 'This input comes here.' : 'This input does not come here.'} ${n ? `${n} of ${all} runs do.` : 'No recorded run does.'}`; if (n && !way?.nodes.has(id)) send(item.road, 'here'); }
    for (const to of new Set([...(item.calls ?? []), ...lines.flatMap((l) => l.calls ?? [])])) if (to !== fn && this.listed.some((l) => l.f === to)) options.push([`Go into ${this.name(to)}`, () => this.open(to)]);
    const title = item.t === 'fork' ? `${KIND[item.kind].toLowerCase()} ${item.text}` : item.t === 'do' ? 'What it does here' : HOW[item.how].toLowerCase();
    this.talk({ who: item.t === 'fork' ? 'A decision' : item.t === 'do' ? 'A step' : 'The end of a path', of: `in ${this.name(fn)}, ${about.module}${lines[0].a ? `, line ${lines[0].a}` : ''}`, title: item.say || title, text: item.say && item.t === 'fork' ? `In the code: ${title}\n${text}` : text, options: [...options, ...(lines[0].a ? [['Show me the code', () => this.showCode({ module: about.module, a: Math.max(1, lines[0].a - 4), b: lines.at(-1).b + 6 })]] : []), ['Close', () => this.shut('talk')]] });
  }

  /** Before the city moves on. */
  tick(dt) {
    if (!this.on) return;
    if (this.busy()) { this.leave(); return; }
    if (!this.calm.matches) this.arrows.offset.x -= dt * 0.8;
    const w = this.walking, { you } = this;
    if (w) {
      this.still();
      if (you.path === null) this.stop();                            // they took over with the keys
      else if (you.path.length) you.follow(dt, w.again ? 60 : 8, true);        // the city's own walking adds to this
      else if ((w.wait -= dt) <= 0) this.nextLeg();
    } else if (this.wantAbove && you.speed > 0) { this.wantAbove = false; this.look.want = 15; this.look.pitch = 0.5; this.drawPanel(); }
    this.roll(dt);
  }
  /** From above, a ball runs along the path again and again, in the order the code ran. */
  roll(dt) {
    this.dot.visible = Boolean(this.route.length) && !this.walking && !this.calm.matches; if (!this.dot.visible) return;
    this.gone += dt * 26; let leg = this.route[this.leg];
    while (this.gone > leg.long) { this.gone -= leg.long; this.leg += 1; if (this.leg >= this.route.length) { this.leg = 0; this.gone = 0; } leg = this.route[this.leg]; }
    let left = this.gone; for (let i = 1; i < leg.line.length; i++) { const [a, b] = [leg.line[i - 1], leg.line[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (left <= l || i === leg.line.length - 1) { const t = l ? Math.min(1, left / l) : 0; this.dot.position.set(a[0] + (b[0] - a[0]) * t, 1, a[1] + (b[1] - a[1]) * t); break; } left -= l; }
  }
  /** After the city's own camera has been placed. From above, the whole function is in view until you zoom in. */
  film(dt) {
    if (!this.on) return;
    const wide = innerWidth > 820, talk = this.$('talk'), low = wide && !talk.hidden ? innerHeight - talk.offsetTop : 0, right = wide ? -(this.panel.offsetWidth + 18) / 2 : 0, down = wide ? low / 2 : (innerHeight - this.panel.offsetTop) / 2, { view } = this.camera;
    if (!view?.enabled || view.offsetX !== right || view.offsetY !== down || view.fullWidth !== innerWidth || view.fullHeight !== innerHeight) this.camera.setViewOffset(innerWidth, innerHeight, right, down, innerWidth, innerHeight);
    this.above = this.calm.matches ? Number(this.wantAbove) : Math.max(0, Math.min(1, this.above + (this.wantAbove ? dt : -dt) / 0.9));
    const k = THREE.MathUtils.smootherstep(this.above, 0, 1); document.body.classList.toggle('overhead', k > 0.3);
    if (k > 0) {
      const { x0, x1, y1 } = this.logic.bounds, t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), tx = t * this.camera.aspect * (1 - (2 * Math.abs(right)) / innerWidth - 0.03), ty = t * (1 - (2 * down) / innerHeight - (wide ? 0.05 : 0.2));
      const w = ((x1 - x0) / 2) * this.scale + 1, h = (y1 / 2) * this.scale + 5; let far = 0;
      for (const x of [-w, w]) for (const z of [-h, h]) { const toward = z * UP.z, up = -z * UP.y; far = Math.max(far, Math.abs(x) / tx + toward, Math.abs(up) / ty + toward); }
      this.reach = far * this.zoom; const cx = this.pan.x, cz = this.south - h + 10 + this.pan.z;
      this.eye ??= new THREE.Vector3(); this.camera.position.lerp(this.eye.set(cx, this.reach * UP.y, cz + this.reach * UP.z), k); this.camera.quaternion.slerp(LEANING, k);
    }
    this.camera.updateMatrixWorld(); this.label(k > 0.5 ? 1e9 : 46);
  }
  /** Labels over the map. Where there is no room for all of them, what matters most stays, and the rest comes back as you zoom in. */
  label(reach) {
    const taken = [], { you } = this;
    this.edge = innerWidth > 820 ? this.panel.offsetLeft + this.panel.offsetWidth : 0;
    if (this.sorted !== this.tags) { this.sorted = this.tags; this.order = [...this.tags].sort((a, b) => b.rank - a.rank); }
    for (const t of this.order) {
      this.spot.set(t.at.x, 0.4, t.at.z).project(this.camera); let x = ((this.spot.x + 1) / 2) * innerWidth; const y = ((1 - this.spot.y) / 2) * innerHeight + t.down;
      let show = this.spot.z < 1 && x > -60 && x < innerWidth + 60 && y > 0 && y < innerHeight && Math.hypot(t.at.x - you.position.x, t.at.z - you.position.z) < reach;
      if (show) { if (!t.w) { t.tag.hidden = false; t.w = t.tag.offsetWidth; t.h = t.tag.offsetHeight; } x += t.side * Math.max(0, t.w / 2 - 24); if (t.side) x = Math.max(Math.min(x, innerWidth - t.w / 2 - 4), this.edge + t.w / 2 + 4); show = !taken.some((b) => Math.abs(b.x - x) < (b.w + t.w) / 2 + 3 && Math.abs(b.y - y) < (b.h + t.h) / 2 + 1); }
      if (show) { taken.push({ x, y, w: t.w, h: t.h }); t.tag.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`; }
      if (t.tag.hidden === show) t.tag.hidden = !show;
    }
  }
}
