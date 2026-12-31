// Shows the logic of one function as paths through a field north of the city: every if, else, loop, try and return in it, laid where the
// code has it. Real runs were recorded for every combination of a few inputs (record_paths.py). The way this input goes is bright, with its
// gates open; ways only other inputs go are trodden earth, and ways nobody went are overgrown. Where it calls a function whose path the inputs
// change there is a doorway: Play goes in, along the path in there, and comes out again. logic.js works all of that out, trip.js goes along it,
// country.js has the countryside, and this file puts them together.
import * as THREE from 'three';
import { Runs, SIZE, same } from './logic.js';
import { Trip } from './trip.js';
import { blank, many, meadow, scenery } from './country.js';

const NOW = '#fff0bf', OTHER = '#b98f58', NEVER = '#5c8f4a', PART = '#ff2e5f';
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
    const sets = (found.sets ?? [found]).filter((one) => {
      const lost = one.maps && Object.values(one.runs).every((r) => r.trail) ? [...new Set(Object.values(one.maps).map((m) => m.module))].filter((id) => !world.byId.has(id)) : ['an older kind of recording'];
      if (lost.length) console.warn(`The recorded paths go through ${lost.join(', ')}, which this city does not have. Run record_paths.py again.`); return !lost.length;
    });
    return sets.length ? new Paths(world, sets) : null;
  }

  constructor(world, sets) {
    Object.assign(this, world);                                      // bare, for no countryside, $, el, scene, camera, home, north, byId, you, look, talk, shut, showCode, travel, busy, still, canvas
    this.sets = sets.map((one) => new Runs(one)); this.on = false; this.above = 0; this.wantAbove = false; this.trip = null; this.turnTo(0);
    this.been = new Set(); this.out = 0;                             // the calls gone into on this journey, and the seconds until it comes out of this one
    this.ground = new THREE.Group(); this.tags = []; this.old = new Map(); this.zoom = 1; this.pan = { x: 0, z: 0 };
    this.arrows = pattern((g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.strokeStyle = '#9a6a2a99'; g.lineWidth = 8; g.beginPath(); g.moveTo(20, 10); g.lineTo(40, 32); g.lineTo(20, 54); g.stroke(); });
    this.dashes = pattern((g) => { g.clearRect(0, 0, 64, 64); g.fillStyle = '#fff'; g.fillRect(0, 0, 36, 64); });
    this.calm = matchMedia('(prefers-reduced-motion: reduce)'); this.ray = new THREE.Raycaster(); this.spot = new THREE.Vector3();
    const { el, $ } = this;
    document.head.append(el('link', { rel: 'stylesheet', href: 'paths.css' }));
    this.panel = el('section', { id: 'paths', className: 'panel', hidden: true, ariaLabel: 'What if' }); this.bar = el('section', { id: 'pathbar', className: 'panel', hidden: true, ariaLabel: 'Going along the path' }); document.body.append(this.panel, this.bar);
    this.button = el('button', { onclick: () => (this.on ? this.leave() : this.begin()) }, el('b', { textContent: 'What if' }), el('small', { textContent: 'Change an input and see the path change' })); $('mExplore').prepend(this.button);
    $('bFree').before(el('button', { textContent: 'Change an input, change the path', onclick: () => this.begin() }));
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
      if (!over(e)) return; e.stopPropagation(); this.along = false;
      const metre = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * (this.reach ?? 100)) / innerHeight; this.pan.x -= dx * metre; this.pan.z -= (dy * metre) / UP.y;
    }, true);
    addEventListener('pointerup', (e) => {
      const was = held; held = null; if (!was || !mine(e)) return; if (over(e)) e.stopPropagation();
      if (was.far > 5) return;
      const hit = this.under(e.clientX, e.clientY); if (hit !== null) { e.stopPropagation(); this.tell(hit); }
    }, true);
    addEventListener('wheel', (e) => { if (!over(e)) return; e.preventDefault(); e.stopPropagation(); this.closer(Math.exp(e.deltaY * 0.0012)); }, { capture: true, passive: false });
  }
  /** The keys of the controls. Returns whether it was one of them. */
  key(code) {
    if (!this.on || !this.trip) return false;
    const press = { Comma: () => this.go('back'), Period: () => this.go('next'), KeyP: () => this.go(this.trip.moving || this.trip.playing ? 'stop' : 'play') }[code]; press?.(); return Boolean(press);
  }
  closer(by) { this.zoom = Math.min(1.6, Math.max(0.12, this.zoom * by)); }
  under(x, y) {
    this.camera.updateMatrixWorld(); this.ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), this.camera);
    const p = this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()); if (!p) return null;
    let best = null, near = 1; for (const n of this.logic.nodes) { const at = this.at(n), d = Math.max(Math.abs(p.x - at.x) / (SIZE.COL * 0.45 * this.scale), Math.abs(p.z - at.z) / (2.6 * this.scale)); if (d < near) { near = d; best = n.id; } } return best;
  }

  // ---- what is shown ----
  /** Another set of recorded runs. */
  turnTo(n) { this.runs = this.sets[n]; this.now = this.runs.first(); this.before = null; this.fn = this.runs.open; this.entry = this.base = null; this.listed = this.seen = this.origin = this.pair = this.split = null; }
  /** Which call is on the map, and the one the journey started from. Null when this input never gets there. */
  get step() { return this.entry === null ? null : this.runs.trail(this.now)[this.entry]; }
  get root() { return this.base === null ? null : this.runs.trail(this.now)[this.base]; }
  visit(step) { return `${step.fn} ${step.call}`; }
  get logic() { return this.runs.logic(this.fn); }
  at({ x, y }) { return { x: (x - this.middle) * this.scale, z: this.south - y * this.scale }; }
  name(fn) { return fn.split('::')[1]; }
  chosenText(key, from = this.now) { const a = key.split('|'), b = from.split('|'); return a.flatMap((c, n) => (c === b[n] ? [] : [`“${this.runs.label(this.runs.inputs[n].id, c)}”`])).join(' and '); }
  words(node) { const { item } = node; return item.say || (item.how === 'finish' ? 'nothing more to do' : item.text); }

  /** What to open at this module, if a function with a choice in it was recorded there. */
  within(id) {
    if (!this.first) { this.first = new Map(); this.sets.forEach((runs, set) => { for (const fn of [runs.open, ...Object.keys(runs.maps)]) { const { module } = runs.maps[fn]; if (!this.first.has(module) && runs.logic(fn).nodes.some((n) => n.item.t === 'fork')) this.first.set(module, { set, fn }); } }); }
    return this.first.get(id);
  }
  begin(to = null) {
    if (this.on) return;
    this.clear();
    for (const id of ['menu', 'talk', 'card', 'help', 'map', 'levers', 'start', 'code']) if (!this.$(id).hidden) this.shut(id);
    if (to && this.sets[to.set] !== this.runs) this.turnTo(to.set);
    this.from = { x: this.you.position.x, z: this.you.position.z }; this.on = this.wantAbove = true; this.above = 1; document.body.classList.add('whatif'); this.panel.hidden = this.bar.hidden = false; this.button.setAttribute('aria-pressed', 'true'); this.scene.add(this.ground);
    this.open(to?.fn ?? this.fn); this.panel.querySelector('button').focus({ preventScroll: true });
  }
  leave() {
    this.on = this.wantAbove = false; this.above = this.out = 0; this.trip = null; this.panel.hidden = this.bar.hidden = true; this.recentre(); this.button.setAttribute('aria-pressed', 'false'); document.body.classList.remove('overhead', 'whatif');
    this.scene.remove(this.ground); clear(this.ground); this.wipe(); if (!this.$('talk').hidden) this.shut('talk');
    if (!this.busy()) { this.you.path = null; this.you.position.set(this.from.x, 0, this.from.z); } this.$('view').firstChild.focus({ preventScroll: true });
  }
  /** Start a journey at this function. */
  open(fn) {
    this.before = this.seen = this.origin = null; this.wantAbove = true; this.been.clear(); this.fn = fn; this.entry = this.base = this.runs.trail(this.now).find((s) => s.fn === fn)?.id ?? null;
    this.lay(); this.go('play', this.calm.matches);
  }
  /** Put this function's field out, with you at the start of it. */
  lay() {
    if (!this.$('talk').hidden) this.shut('talk');
    this.zoom = innerWidth > 820 ? 1 : 0.45; this.pan = { x: 0, z: 0 }; this.along = true; this.out = 0;
    const { x0, x1 } = this.logic.bounds; this.scale = Math.min(1, WIDEST / (x1 - x0)); this.middle = (x0 + x1) / 2; this.south = this.north - 24;
    this.draw(); this.stand(); this.check();
  }
  /** Go on to another call of this journey. */
  enter(step, play = false) {
    this.been.add(this.visit(step)); this.fn = step.fn; this.entry = step.id; this.lay();
    if (!this.wantAbove && this.trip) this.put();
    if (play) this.go('play'); else this.drawBar();
  }
  /** Back to where this one was called from. */
  leaveFor(play = false) {
    const { step } = this; if (step?.above == null) return;
    const above = this.runs.trail(this.now)[step.above]; if (step.id === this.base) { this.base = above.id; this.origin = above; }
    this.enter(above); const door = this.doors.find((d) => this.visit(d) === this.visit(step)) ?? step, mark = this.stops.filter((leg) => leg <= door.at + 1).length;
    this.trip.arrive(mark); this.show(); if (!this.wantAbove) this.put(); this.drawBar();
    if (play) this.go('play');
  }
  /** The doorways where the trip stands, and the first of them it hasn't been through. */
  atDoors() { return this.trip?.atMark && this.trip.mark ? this.doors.filter((d) => d.at + 1 === this.stops[this.trip.mark - 1]) : []; }
  goIn() { const door = this.atDoors().find((d) => !this.been.has(this.visit(d))); if (door) this.enter(door, true); return Boolean(door); }
  choose(key) {
    if (key === this.now) return;
    const { step, root, runs } = this; if (step) this.seen = step; if (root) this.origin = root.fn === (this.origin ?? root).fn ? root : this.origin;
    const on = runs.follow(this.origin, this.seen, this.fn, key);
    this.before = this.now; this.now = key; this.entry = on.step?.id ?? null; this.base = on.root?.id ?? null; this.been.clear(); this.out = 0;
    this.split = root && on.root?.fn === root.fn ? runs.part(root, on.root) : null; this.start = on.root?.fn === root?.fn ? root : null;
    this.pair = { id: this.entry, was: this.split?.step.id === this.entry ? this.split.was : step };
    const going = this.trip?.playing; this.draw(); this.turnOff(); if (going) this.go('play', this.calm.matches);
  }
  /** To the gate where the two inputs part, in whichever function that is. */
  toSplit() { const { split } = this; this.pair = { id: split.step.id, was: split.was }; this.enter(split.step); this.turnOff(); this.along = true; }
  /** Compare the steps with the code this city was built from. */
  async check() {
    const { fn, runs } = this, about = runs.maps[fn]; if (this.old.has(about)) return;
    const text = await fetch(`${this.home}/src/${about.module.replaceAll('/', '__')}.txt`).then((r) => (r.ok ? r.text() : '')).catch(() => '');
    this.old.set(about, Boolean(text) && !same(about, text.split('\n'))); if (this.on && this.runs === runs && this.fn === fn && this.old.get(about)) this.drawPanel();
  }

  // ---- drawing ----
  wipe() { this.tags.forEach((t) => t.tag.remove()); this.tags = []; }
  draw() {
    clear(this.ground); this.wipe(); const { logic, runs, fn, scale } = this, { x0, x1, y1 } = logic.bounds;
    this.calls = runs.calls(this.now, fn); this.way = this.step ? runs.walk(fn, this.step.call) : null; this.doors = this.step ? runs.doors(this.step) : [];
    this.known = { roads: new Set(), nodes: new Set() }; runs.maps[fn].calls.forEach((_, i) => { const w = runs.walk(fn, i); for (const kind of ['roads', 'nodes']) w[kind].forEach((r) => this.known[kind].add(r)); });
    this.parted = this.parting();
    const flat = (mesh, x, z, y) => { mesh.rotation.x = -Math.PI / 2; mesh.position.set(x, y, z); this.ground.add(mesh); return mesh; };
    const field = { x0: -((x1 - x0) * scale) / 2 - 9, x1: ((x1 - x0) * scale) / 2 + 9, z0: this.south - y1 * scale - 9, z1: this.south + 9 }, grass = (this.bare ? blank : meadow)(field.x1 - field.x0, field.z1 - field.z0); grass.position.set(0, 0.04, (field.z0 + field.z1) / 2); this.ground.add(grass);
    const place = (points) => round(points).map(([x, y]) => { const p = this.at({ x, y }); return [p.x, p.z]; });
    this.stands = {}; const lines = [];
    for (const road of logic.roads) {
      const line = place(road.points), state = this.way?.roads.has(road.id) ? 2 : this.known.roads.has(road.id) ? 1 : 0;
      const mesh = new THREE.Mesh(strip(line, [0.9, 1.3, 2.3][state] * scale, 0.09 + state * 0.03), new THREE.MeshBasicMaterial({ color: [NEVER, OTHER, NOW][state], map: [this.dashes, null, this.arrows][state], transparent: !state, side: THREE.DoubleSide })); lines.push(line); this.ground.add(mesh);
    }
    const start = place([[0, -5], [0, 0]]); lines.push(start); this.ground.add(new THREE.Mesh(strip(start, 2.3 * scale, 0.15), new THREE.MeshBasicMaterial({ color: this.way ? NOW : NEVER, side: THREE.DoubleSide })));
    for (const node of logic.nodes) this.raise(node, flat);
    for (const at of new Set(this.doors.map((d) => d.at))) {
      const node = logic.nodes[this.way.seen[at].node], { item } = node, names = [...new Set(this.doors.filter((d) => d.at === at).map((d) => this.name(d.fn)))], y = node.y - (item.t === 'do' ? 1.6 + Math.min(3, item.lines.length) * 0.65 : 1.2), p = this.at({ x: node.x, y });
      this.build('door', p.x - 2.6 * scale, p.z, 0, 1.1 * scale); this.tag('door', { x: node.x, y, side: 0 }, 8.5, 'GOES INTO', short(names.join(', '), 60));
    }
    for (const [name, spots] of Object.entries(this.stands)) this.ground.add(many(name, spots));
    if (!this.bare) this.ground.add(scenery(field, lines, logic.nodes.map((n) => { const { x, z } = this.at(n); return [x, z, (n.item.t === 'do' ? 9 : 4.5) * scale]; }), logic.roads.length));
    // Which building this function lives in
    const m = this.byId.get(runs.maps[fn].module), a = new THREE.Vector3(m.x, m.h, m.z), b = new THREE.Vector3(start[0][0], 0.2, start[0][1]), mid = a.clone().lerp(b, 0.5).setY(m.h + 16);
    this.ground.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 40, 0.16, 6), new THREE.MeshBasicMaterial({ color: NOW })));
    this.tag('start', { x: 0, y: -5 }, 6, '', `${this.name(fn)} starts here`, runs.maps[fn].module);
    this.dot = new THREE.Group(); this.dot.add(new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.6, 16).rotateX(Math.PI).translate(0, 1.3, 0), new THREE.MeshBasicMaterial({ color: PART })), new THREE.Mesh(new THREE.SphereGeometry(1.25, 18, 12).translate(0, 3, 0), new THREE.MeshBasicMaterial({ color: PART }))); this.dot.scale.setScalar(Math.max(scale, 0.6)); this.ground.add(this.dot);
    const length = (line) => line.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0), been = new Set();
    // A loop that goes the way of an earlier round has no new gates
    this.route = this.way ? [{ road: null, node: null, way: null, line: start }, ...this.way.seen.map((s) => ({ ...s, line: place(logic.roads[s.road].points) }))].map((l) => { const again = been.has(l.road); been.add(l.road); return { ...l, again, long: length(l.line) }; }) : [];
    this.gates = this.route.flatMap((l, i) => (l.way && l.way.sign !== 'TRY' && (!l.again || (this.parted !== null && i === this.turned)) ? [i] : [])); this.stops = [...new Set([...this.gates, ...this.doors.map((d) => d.at + 1), ...(this.turned ? [this.turned] : [])])].sort((a, b) => a - b); this.pace = Math.max(24, this.route.reduce((sum, l) => sum + (l.again ? 0 : l.long), 0) / 25);
    this.trip = this.way ? new Trip(this.route, this.stops) : null; this.show();
    this.ground.traverse((o) => { if (o.material) o.material.fog = false; });      // from high up the haze would hide it
    this.drawPanel();
  }
  /** The first place where this input goes another way than the one before it. */
  parting() {
    this.turned = this.turning = null; if (!this.before || !this.way) return null;
    this.was = this.pair?.id === this.entry ? this.pair.was : this.runs.match(this.step, this.before, this.start && this.root, this.start); if (!this.was) return null;
    this.turning = this.runs.turn(this.was, this.step); if (!this.turning) return null;
    this.turned = this.turning.at + 1; return this.turning.node;
  }
  raise(node, flat) {
    if (this.parted === node.id && node.item.t !== 'fork') { const p = this.at(node); this.build('flag', p.x + 11 * this.scale, p.z, 0, 0.8 * this.scale); }
    const { item } = node, { x, z } = this.at(node), k = this.scale, state = this.way?.nodes.has(node.id) ? 2 : this.known.nodes.has(node.id) ? 1 : 0, tone = ['#6d7a5c', '#6b4d22', '#4a3410'][state], failed = this.way?.end.how === 'error' && this.way.end.node === node.id;
    if (item.t === 'do') {
      const lines = item.lines.map((l) => short(l.text, 46)), shown = lines.length > 3 ? [...lines.slice(0, 2), `and ${lines.length - 2} more`] : lines;
      flat(plate(shown, SIZE.COL * 0.85 * k, (2 + shown.length * 1.3) * k, ['#c9d8b0', '#e9d6ae', '#fff8e3'][state], tone), x, z, 0.2);
      if (failed) this.tag('end bad', node, 8, '', 'An error is raised here'); return;
    }
    if (item.t === 'end') {
      const bad = item.how === 'raise', here = this.way?.end.node === node.id, inside = item.how === 'continue' || item.how === 'break';
      if (!inside) this.build(here ? 'home' : state ? 'cottage' : 'empty', x, z - 1.2 * k, 0, 1.25 * k);
      this.tag(`end ${here ? (bad || failed ? 'bad' : 'here') : ''} ${['never', 'other', 'now'][state]}`, node, here ? 9 : inside ? 1 : 6 + state / 4, HOW[item.how], item.how === 'finish' && !item.say ? 'nothing more to do' : short(this.words(node) || '', 40)); return;
    }
    const part = this.parted === node.id; this.build(part ? 'flag' : 'post', x + 2.2 * k, z + 0.6 * k, 0, (part ? 0.8 : 1.2) * k);
    const code = item.text || (item.kind === 'try' ? 'to do this' : ''), key = item.kind === 'loop' ? (item.ways[0].sign === 'FOR EACH' ? 'FOR' : 'WHILE') : KIND[item.kind], rounds = item.kind === 'loop' && this.way ? this.way.seen.filter((s) => s.way === item.ways[0]).length : 0;
    this.tag(`fork ${['never', 'other', 'now'][state]} ${part ? 'part' : ''}`, node, 7 + state / 2 + (part ? 2 : 0), key, short(code, item.say ? 28 : 36), [item.say, rounds > 1 ? `${rounds} rounds` : ''].filter(Boolean).join(' · '));
    for (const w of item.ways) {
      const taken = this.way?.roads.has(w.road) ? 2 : this.known.roads.has(w.road) ? 1 : 0, more = w.sign === 'ELSE IF' ? short(w.text, 34) : '';
      const gate = this.at(w.at); this.build(taken === 2 ? 'open' : 'shut', gate.x, gate.z, 0, 1.25 * k);
      this.tag(`way ${['never', 'other', 'now'][taken]}`, { ...w.at, y: w.at.y + 1.6 }, 5 + taken / 2, w.sign, more);
    }
  }
  build(name, ...spot) { (this.stands[name] ??= []).push(spot); }
  tag(className, spot, rank, key, text = '', small = '') {
    const { el } = this, tag = el('span', { className: `mark ${className}` }, ...(key ? [el('b', { textContent: key })] : []), ...(text ? [el('code', { textContent: text })] : []), ...(small ? [el('small', { textContent: small })] : [])); tag.hidden = true; this.$('names').append(tag);
    this.tags.push({ tag, at: this.at(spot), rank, w: 0, h: 0, down: className.startsWith('fork') ? 10 : 0, side: spot.side ?? 0, id: spot.id, fork: className.startsWith('fork') });     // clear of the roads that leave it
  }

  drawPanel() {
    const { el, runs, fn, way } = this, about = runs.maps[fn], at = this.panel.scrollTop, had = this.panel.contains(document.activeElement) && document.activeElement.textContent, now = runs.chosen(this.now), forks = (f) => runs.logic(f).nodes.filter((n) => n.item.t === 'fork').length;
    this.listed ??= Object.keys(runs.maps).filter((f) => forks(f)).map((f) => ({ f, n: forks(f), turned: runs.inputs.some((i) => runs.matters(i.id, f)) })).sort((a, b) => b.n - a.n);
    const option = ({ f, n }) => el('option', { value: f, selected: f === fn, textContent: `${this.name(f)}, ${runs.maps[f].module} (${n} ${n === 1 ? 'gate' : 'gates'})` }), pick = el('select', { ariaLabel: 'Function', onchange: () => this.open(pick.value) }, el('optgroup', { label: 'These inputs change its path' }, ...this.listed.filter((l) => l.turned).map(option)), el('optgroup', { label: 'They make no difference here' }, ...this.listed.filter((l) => !l.turned).map(option)));
    const sets = el('select', { ariaLabel: 'What to follow', onchange: () => { this.turnTo(Number(sets.value)); this.open(this.fn); } }, ...this.sets.map((one, n) => el('option', { value: n, selected: one === runs, textContent: one.title })));
    const key = (color, text, dashed) => el('span', {}, el('i', { style: dashed ? `background:repeating-linear-gradient(90deg,${color} 0 6px,transparent 6px 10px)` : `background:${color}` }), text), under = new Set([fn]), look = (kids) => kids.forEach((k) => { under.add(k.fn); look(k.kids); }); if (this.step) look(runs.tree([this.step]));
    const quiet = runs.inputs.filter((i) => ![...under].some((f) => runs.matters(i.id, f)));
    this.panel.replaceChildren(
      el('header', {}, el('h2', { textContent: this.name(fn) }), el('button', { textContent: 'Close', onclick: () => this.leave() })),
      el('button', { className: 'file', title: 'Show the code', onclick: () => this.showCode({ module: about.module, a: about.a, b: about.b }) }, el('code', { textContent: about.module }), ` lines ${about.a} to ${about.b}`),
      ...(this.sets.length > 1 ? [el('label', { className: 'other' }, 'What to follow', sets)] : []),
      ...(fn === runs.open || about.about ? [el('p', { textContent: fn === runs.open ? runs.about : about.about.replaceAll('`', '') })] : []),
      ...(this.old.get(about) ? [el('p', { className: 'warn', textContent: 'This function has changed since the runs were recorded, so the map may be out of date. Run record_paths.py again.' })] : []),
      ...runs.inputs.filter((i) => !quiet.includes(i)).map((i) => this.choices(i, now)),
      ...(this.calls.length > 1 ? [el('div', { role: 'group', ariaLabel: 'Which call' }, el('h3', { textContent: `Called ${times(this.calls.reduce((s, c) => s + c.times, 0))}, ${this.calls.length} different ways` }), el('div', { className: 'choices' }, ...this.calls.map((c, i) => { const b = el('button', { textContent: `${i + 1}${c.times > 1 ? ` (${times(c.times)})` : ''}`, onclick: () => { this.before = null; this.enter(this.other(c.call)); } }); b.setAttribute('aria-pressed', c.call === this.step?.call); return b; })))] : []),
      el('p', { className: 'result', role: 'status' }, ...this.told()),
      ...(this.elsewhere ? [el('button', { className: 'go', textContent: `Go to where it first turns off, in ${this.name(this.split.step.fn)}`, onclick: () => this.toSplit() })] : []),
      ...this.whereItGoes(), ...this.missing(),
      el('div', { className: 'key' }, key(NOW, 'This input'), key(OTHER, 'Only other inputs'), key(NEVER, 'Never taken', true), ...(this.parted !== null ? [key(PART, 'Where it turns off')] : [])),
      el('label', { className: 'other' }, 'Another function', pick),
      ...(quiet.length ? [el('details', { open: quiet.length === runs.inputs.length }, el('summary', { textContent: `${quiet.length} ${quiet.length === 1 ? 'input makes' : 'inputs make'} no difference here` }), ...quiet.map((i) => this.choices(i, now)))] : []),
      el('p', { className: 'small', textContent: `Every path is a real run: ${Object.keys(runs.runs).length} were recorded on ${new Date(`${runs.on}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}, one for each combination of inputs.` }));
    this.drawBar(); this.panel.scrollTop = at; if (had) [...this.panel.querySelectorAll('button')].find((b) => b.textContent === had)?.focus({ preventScroll: true });
  }
  /** Another call of this function that went this way, from the same place if there is one. */
  other(call) { const all = this.runs.trail(this.now).filter((s) => s.fn === this.fn && s.call === call); return all.find((s) => s.above === this.step?.above) ?? all[0]; }
  /** The two inputs part in another function than the one on the map. */
  get elsewhere() { return Boolean(this.before && this.split && this.split.step.id !== this.entry); }
  /** What the recorder left out of a very long run. */
  missing() {
    const { el, runs } = this, left = Object.entries(runs.runs[this.now].missed ?? {}).filter(([fn]) => fn === this.fn || runs.worth.has(fn)); if (!left.length) return [];
    return [el('p', { className: 'small', textContent: `Not everything was kept of this long run. Left out: ${left.map(([fn, n]) => `${n} more ${n === 1 ? 'call' : 'calls'} of ${this.name(fn)}`).join(', ')}. A difference in those doesn’t show here.` })];
  }
  /** The functions this input goes through, each under the one that calls it. */
  whereItGoes() {
    const { el, runs, root, step } = this; if (!root) return [];
    const kids = runs.tree([root]), up = root.above === null ? null : runs.trail(this.now)[root.above]; if (step && !kids.length && !up) return [];
    const row = ({ fn, steps, kids: more }, above) => {
      const { module } = runs.maps[fn], here = steps.includes(step), parts = this.before && this.split && steps.includes(this.split.step);
      const b = el('button', { onclick: () => { if (!here) this.enter(steps[0]); } }, el('b', { textContent: this.name(fn) }), ...(module !== above ? [el('small', { textContent: module })] : []), ...(steps.length > 1 ? [el('small', { textContent: times(steps.length) })] : []), ...(parts ? [el('i', { textContent: 'turns off here' })] : []));
      if (here) b.setAttribute('aria-current', 'step'); return el('li', {}, b, ...(more.length ? [el('ul', {}, ...more.map((k) => row(k, module)))] : []));
    };
    return [el('div', { role: 'group', ariaLabel: 'Where this input goes', className: 'goes' }, el('h3', { textContent: 'Where this input goes' }), el('ul', {}, row({ fn: root.fn, steps: [root], kids }, null)),
      ...(up && step === root ? [el('button', { className: 'file', onclick: () => this.leaveFor() }, 'Called by ', el('code', { textContent: this.name(up.fn) }), ` in ${runs.maps[up.fn].module}`)] : []))];
  }
  choices(input, now) {
    const { el, runs } = this;
    return el('div', { role: 'group', ariaLabel: input.ask }, el('h3', { textContent: input.ask }), el('div', { className: 'choices' }, ...input.choices.map((c) => { const b = el('button', { textContent: c.label, onclick: () => this.choose(runs.key({ ...now, [input.id]: c.id })) }); b.setAttribute('aria-pressed', c.id === now[input.id]); return b; })));
  }
  /** What happened, in a sentence or two. */
  told() {
    const { el, way, logic } = this; if (!way) return ['With this input the program never gets to this function.'];
    const asked = this.gates.length, node = way.end.node === null ? null : logic.nodes[way.end.node], out = [];
    const why = this.before && this.parted !== null && this.turning.why, place = why && logic.nodes[this.parted].item;
    if (why) { const code = el('code', { textContent: short(place.text || place.lines?.[0].text || 'try', 60) }); out.push(...{ stops: ['It stops at ', code, ', where it went on before. '], 'goes on': ['It goes on past ', code, ', where it stopped before. '], 'no error': [`${this.turning.error} came up here before, and this time it doesn’t. `] }[why]); }
    else if (this.before && this.parted !== null) { const item = logic.nodes[this.parted].item; out.push('It turns off at ', ...(item.say ? [el('b', { textContent: `“${item.say}”` })] : [el('code', { textContent: short(item.text || 'try', 60) })]), '. '); } else if (this.before && !this.was) out.push('The input before never got here. '); else if (this.before) out.push('The same path as before', this.elsewhere ? ' in this function. ' : '. ');
    out.push(`${asked} ${asked === 1 ? 'gate' : 'gates'}, then `);
    if (way.end.how === 'error') out.push('an error is raised.'); else if (way.end.how === 'cut') out.push('the recording was cut short.'); else if (way.end.how === 'lost') out.push('the program goes on in a way this map can’t show.'); else out.push(way.end.how === 'finish' ? 'it reaches the end.' : `it ${way.end.how === 'raise' ? 'raises' : 'returns'}: `, ...(way.end.how === 'finish' || !node ? [] : [el('b', { textContent: node.item.say || short(node.item.text, 80) })]));
    return out;
  }

  // ---- going along it ----
  stand() { const p = this.at({ x: 0, y: -5 }); this.you.position.set(p.x, 0, p.z + 1); this.you.path = null; this.you.speed = 0; this.you.heading = Math.PI; this.look.yaw = 0; }
  /** play, stop, next, back or start. `hold` leaves it standing. */
  go(what, hold = false) {
    if (!this.trip || hold) return;
    if (!this.$('talk').hidden) this.shut('talk');
    this.along = true; this.you.path = null; this.out = 0; if (what === 'play' && this.goIn()) return; if (what === 'start') { this.been.clear(); for (let s = this.step; s; s = s.id === this.base || s.above === null ? null : this.runs.trail(this.now)[s.above]) this.been.add(this.visit(s)); }
    this.trip[what](); this.show(); if (!this.wantAbove) this.put(); this.drawBar();
  }
  /** After another input was chosen: wait at the gate where the way turns off. */
  turnOff() {
    const gate = this.parted === null ? -1 : this.stops.indexOf(this.turned); if (this.trip && gate >= 0) this.trip.arrive(gate + 1);
    this.show(); if (!this.wantAbove && this.trip) this.put(); this.drawBar();
  }
  /** Where on the ground the trip has got to. */
  spotOn() {
    const n = this.trip.leg(), leg = this.route[n], { line } = leg; let left = Math.min(leg.long, this.trip.s - this.trip.from[n]);
    for (let i = 1; i < line.length; i++) { const [a, b] = [line[i - 1], line[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (left <= l || i === line.length - 1) { const t = l ? Math.min(1, left / l) : 0; return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, turn: Math.atan2(b[0] - a[0], b[1] - a[1]) }; } left -= l; }
    return { x: line[0][0], z: line[0][1], turn: Math.PI };
  }
  show() { this.dot.visible = Boolean(this.trip) && this.wantAbove; if (this.trip) { const { x, z } = this.spotOn(); this.dot.position.set(x, 0.3, z); } }
  put() { const { x, z, turn } = this.spotOn(); this.left = { x, z }; this.you.position.set(x, 0, z); this.you.heading = this.trip.goal !== null && this.trip.goal <= this.trip.mark ? turn + Math.PI : turn; }
  /** On foot, the walk stops for your own steps, a click on the ground, and being taken somewhere else. */
  giveWay() {
    const { trip, you } = this; if (this.wantAbove || !trip || !(trip.moving || trip.playing || this.out)) return;
    if (this.steering() || you.path?.length || Math.hypot(you.position.x - this.left.x, you.position.z - this.left.z) > 1) { this.out = 0; trip.stop(); this.drawBar(); }
  }
  /** Leads you along the path while you are on foot. Returns whether it did. */
  lead() {
    if (!this.on || this.wantAbove || !this.trip) return false;
    this.giveWay(); if (this.trip.moving) { this.still(); this.put(); }
    return this.trip.moving || this.trip.playing || this.out > 0;
  }
  view(above) {
    if (above === this.wantAbove) return;
    this.wantAbove = above; this.show();
    if (!above) { this.look.want = 15; this.look.pitch = 0.5; this.look.yaw = 0; this.you.path = null; if (this.trip) this.put(); }
    this.drawPanel();
  }
  /** Which gate this is, what it asks, what the answer was, and where in the code. */
  here() {
    const { trip, route, gates, logic, way: walk } = this, about = this.runs.maps[this.fn], n = gates.length;
    if (trip.mark === trip.last && trip.atMark) {
      const item = logic.nodes[walk.end.node]?.item, line = item?.a ?? item?.lines?.[0].a ?? about.b;
      if (walk.end.how === 'error') return { title: 'The end', code: '', text: 'An error is raised here.', line };
      if (walk.end.how === 'lost' || walk.end.how === 'cut') return { title: 'As far as it goes', code: '', text: 'The program went on, but the map can’t show how.', line };
      return { title: 'The end', code: item.text ? short(item.how === 'return' ? `return ${item.text}` : item.text, 90) : '', text: item.say ? `${item.say[0].toUpperCase()}${item.say.slice(1)}.` : '', line };
    }
    const leg = trip.behind ? this.stops[trip.behind - 1] : 0, gate = gates.indexOf(leg) + 1, doors = this.doors.filter((d) => d.at + 1 === leg), to = [...new Set(doors.map((d) => `${this.name(d.fn)}, in ${this.runs.maps[d.fn].module}`))].join(' and ');
    if (leg && !gate && !doors.length) { const item = logic.nodes[route[leg].node ?? this.parted].item; return { title: 'Where it turns off', code: short(item.lines?.[0].text ?? item.text ?? '', 90), text: { stops: 'It stops here, where it went on before.', 'goes on': 'It stopped here before, and now it goes on.', 'no error': `${this.turning.error} came up here before, and this time it doesn’t.` }[this.turning.why] ?? '', line: item.a ?? item.lines?.[0].a ?? about.a }; }
    if (leg && !gate) { const { item } = logic.nodes[route[leg].node], line = (item.lines ?? [item]).find((l) => l.a <= doors[0].line && doors[0].line <= (l.b ?? l.a)) ?? item; return { title: `A doorway${trip.atMark ? '' : ', passed'}`, code: short(line.text ?? '', 90), text: `This goes into ${to}.`, line: doors[0].line }; }
    if (!gate) return { title: 'The start', code: this.name(this.fn), text: `${n || 'No'} ${n === 1 ? 'gate' : 'gates'} on this path.`, line: about.a };
    const { way, node } = route[leg], { item } = logic.nodes[node], yes = way.sign === 'THEN' || way.sign === 'ELSE IF';
    const code = { if: `if ${yes ? way.text : item.text}`, loop: `${item.ways[0].sign === 'FOR EACH' ? 'for' : 'while'} ${item.text}`, match: `match ${item.text}`, try: `except ${way.text}` }[item.kind];
    const text = { if: way.sign === 'THEN' ? 'Yes, so THEN.' : yes ? 'Not the ones before, but this one: ELSE IF.' : 'No, so ELSE.', loop: way.round ? 'Yes, so round it goes.' : 'No more, so it goes on.', match: `It goes to ${way.sign}.`, try: 'That error came up, and this deals with it.' }[item.kind];
    return { title: `Gate ${gate} of ${n}${trip.atMark ? '' : ', passed'}`, code: short(code, 90), text: to ? `${text} To find out, it goes into ${to}.` : text, line: way.a ?? item.a, say: yes || item.kind === 'try' ? way.say : item.say };
  }
  drawBar() {
    const { el, trip } = this, had = this.bar.contains(document.activeElement) && document.activeElement.dataset.do, { module } = this.runs.maps[this.fn];
    if (!trip) { this.bar.replaceChildren(el('p', { textContent: 'With this input the program never gets to this function, so there is no path to follow.' })); return; }
    const at = trip.mark && trip.atMark ? (trip.mark === trip.last ? this.way.end.node : this.route[this.stops[trip.mark - 1]].node) : null; for (const t of this.tags) if (t.id !== undefined) t.tag.classList.toggle('at', t.id === at);
    this.atNode = at; const now = this.here(), going = trip.moving || trip.playing || this.out > 0, inner = this.step.id !== this.base, first = !trip.mark && trip.atMark, last = trip.mark === trip.last && trip.atMark;
    const button = (id, textContent, onclick, more = {}) => { const b = el('button', { textContent, onclick, ...more }); b.dataset.do = id; return b; };
    this.bar.replaceChildren(
      el('div', { className: 'now', role: 'status' }, el('b', { textContent: now.title }), ...(now.code ? [el('code', { textContent: now.code })] : []), ...(now.say ? [el('span', { textContent: `“${now.say}”` })] : []), el('span', { textContent: now.text })),
      button('code', '', () => this.showCode({ module, a: Math.max(1, now.line - 4), b: now.line + 8 }), { className: 'file', title: 'Show the code' }),
      el('div', { className: 'row' }, button('start', 'Start again', () => this.go('start'), { disabled: first }), button('back', this.doors.length ? 'Back' : 'Last gate', () => this.go('back'), { disabled: first, title: 'Key: ,' }),
        button('play', going ? 'Stop' : 'Play', () => this.go(going ? 'stop' : 'play'), { className: 'go', title: 'Key: P' }), button('next', trip.behind >= trip.last - 1 ? 'To the end' : this.doors.length ? 'Next' : 'Next gate', () => this.go('next'), { disabled: last, title: 'Key: .' }),
        ...this.atDoors().slice(0, 3).map((d, n) => button(`in${n}`, `Go into ${this.name(d.fn)}`, () => this.enter(d))), ...(inner ? [button('out', `Back out to ${this.name(this.runs.trail(this.now)[this.step.above].fn)}`, () => this.leaveFor())] : []),
        button('view', this.wantAbove ? 'Walk it' : 'See from above', () => this.view(!this.wantAbove)), ...(this.wantAbove ? [button('closer', 'Closer', () => this.closer(0.7)), button('further', 'Further', () => this.closer(1.4))] : [])));
    this.bar.querySelector('.file').append(el('code', { textContent: module }), ` line ${now.line}`);
    if (had) { const b = [...this.bar.querySelectorAll('button')].find((x) => x.dataset.do === had); (!b || b.disabled ? this.bar.querySelector('.go') : b).focus({ preventScroll: true }); }
  }
  /** What is within reach, for the E key. */
  near() { return this.logic.nodes.filter((n) => n.item.t !== 'do').map((n) => ({ at: { ...this.at(n), label: 1.6 }, text: n.item.t === 'fork' ? 'Look at this gate' : 'Look at this ending', run: () => this.tell(n.id) })); }
  /** Who goes along here, and which input would. */
  tell(id) {
    if (this.trip?.playing) this.go('stop'); const { runs, fn, logic, way } = this, { item } = logic.nodes[id], about = runs.maps[fn], options = [], lines = item.lines ?? [{ a: item.a, b: item.b ?? item.a, text: item.text }], all = Object.keys(runs.runs).length;
    const send = (road, sign) => { const [key] = runs.through(fn, 'roads', road, this.now); if (!key || way?.roads.has(road)) return; options.push([`Go ${sign}: choose ${this.chosenText(key)}`, () => { this.choose(key); this.tell(id); }, true]); };
    let text;
    if (item.t === 'fork') {
      text = item.ways.map((w) => { const n = runs.through(fn, 'roads', w.road, this.now).length, went = way?.seen.filter((s) => s.way === w).length ?? 0; send(w.road, w.sign); return `${w.sign}${w.sign === 'ELSE IF' ? ` ${w.text}` : ''}: ${went ? `this input goes here${went > 1 ? `, ${times(went)}` : ''}` : 'not this input'}. ${n ? `${n} of ${all} runs do.` : 'No recorded run does.'}`; }).join('\n');
    } else { const n = runs.through(fn, 'nodes', id, this.now).length; text = `${lines.map((l) => l.text).filter(Boolean).join('\n')}\n${way?.nodes.has(id) ? 'This input comes here.' : 'This input does not come here.'} ${n ? `${n} of ${all} runs do.` : 'No recorded run does.'}`; if (n && !way?.nodes.has(id)) send(item.road, 'here'); }
    for (const to of new Set([...(item.calls ?? []), ...lines.flatMap((l) => l.calls ?? [])])) if (to !== fn && this.listed.some((l) => l.f === to)) { const kid = this.step?.kids.find((k) => k.fn === to && way.seen[k.at].node === id); options.push([`Go into ${this.name(to)}`, () => (kid ? this.enter(kid) : this.open(to))]); }
    const title = item.t === 'fork' ? `${KIND[item.kind].toLowerCase()} ${item.text}` : item.t === 'do' ? 'What it does here' : HOW[item.how].toLowerCase();
    this.talk({ who: item.t === 'fork' ? 'A gate' : item.t === 'do' ? 'A step' : 'The end of a path', of: `in ${this.name(fn)}, ${about.module}${lines[0].a ? `, line ${lines[0].a}` : ''}`, title: item.say || title, text: item.say && item.t === 'fork' ? `In the code: ${title}\n${text}` : text, options: [...options, ...(lines[0].a ? [['Show me the code', () => this.showCode({ module: about.module, a: Math.max(1, lines[0].a - 4), b: lines.at(-1).b + 6 })]] : []), ['Close', () => this.shut('talk')]] });
  }

  /** Before the city moves on. */
  tick(dt) {
    if (!this.on) return;
    if (this.busy()) { this.leave(); return; }
    if (!this.calm.matches) this.arrows.offset.x -= dt * 0.8;
    if (this.wantAbove && this.steering()) this.view(false);
    if (this.trip) {
      this.giveWay(); const { behind, moving, playing } = this.trip;
      if (this.out && (this.out -= dt) <= 0) { this.leaveFor(true); return; }
      if (playing && !moving && this.trip.wait <= dt && this.goIn()) return;
      const there = this.trip.tick(dt, this.wantAbove ? this.pace : 8);
      if (there && playing && this.trip.mark === this.trip.last && this.step.id !== this.base) this.out = 1.4;                       // out again, and on from there
      if (there && !this.wantAbove) this.put();
      if (there || behind !== this.trip.behind || moving !== this.trip.moving) this.drawBar();
      this.show();
    }
  }
  /** After the city's own camera has been placed. From above, the whole function is in view until you zoom in. */
  film(dt) {
    if (!this.on) return;
    const wide = innerWidth > 820, talk = this.$('talk'), low = wide ? innerHeight - (talk.hidden ? this.bar : talk).offsetTop : 0, right = wide ? -(this.panel.offsetWidth + 18) / 2 : 0, down = wide ? low / 2 : (innerHeight - this.bar.offsetTop) / 2, { view } = this.camera;
    if (!view?.enabled || view.offsetX !== right || view.offsetY !== down || view.fullWidth !== innerWidth || view.fullHeight !== innerHeight) this.camera.setViewOffset(innerWidth, innerHeight, right, down, innerWidth, innerHeight);
    this.above = this.calm.matches ? Number(this.wantAbove) : Math.max(0, Math.min(1, this.above + (this.wantAbove ? dt : -dt) / 0.9));
    const k = THREE.MathUtils.smootherstep(this.above, 0, 1); document.body.classList.toggle('overhead', k > 0.3);
    if (k > 0) {
      const { x0, x1, y1 } = this.logic.bounds, t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), tx = t * this.camera.aspect * (1 - (2 * Math.abs(right)) / innerWidth - 0.03), ty = t * (1 - (2 * down) / innerHeight - (wide ? 0.05 : 0.2));
      const w = ((x1 - x0) / 2) * this.scale + 1, h = (y1 / 2) * this.scale + 5; let far = 0;
      for (const x of [-w, w]) for (const z of [-h, h]) { const toward = z * UP.z, up = -z * UP.y; far = Math.max(far, Math.abs(x) / tx + toward, Math.abs(up) / ty + toward); }
      this.reach = far * this.zoom;
      if (this.zoom < 0.75 && this.trip && this.along) { const to = this.dot.position, by = Math.min(1, dt * 2.5); this.pan.x += (to.x - this.pan.x) * by; this.pan.z += (to.z - (this.south - h + 10) - this.pan.z) * by; }   // zoomed in, the view goes along
      const cx = this.pan.x, cz = this.south - h + 10 + this.pan.z;
      this.eye ??= new THREE.Vector3(); this.camera.position.lerp(this.eye.set(cx, this.reach * UP.y, cz + this.reach * UP.z), k); this.camera.quaternion.slerp(LEANING, k);
    }
    this.camera.updateMatrixWorld(); this.label(k > 0.5 ? 1e9 : 46);
  }
  /** A gate's sign in full, or only its first word where there is little room. */
  size(t, brief) {
    if (t.brief !== brief) { t.brief = brief; t.tag.classList.toggle('brief', brief); }
    const known = (t.sizes ??= {})[brief]; if (!known) { t.tag.hidden = false; t.sizes[brief] = [t.tag.offsetWidth, t.tag.offsetHeight]; } [t.w, t.h] = t.sizes[brief];
  }
  /** Labels over the map. Where there is no room for all of them, what matters most stays, and the rest comes back as you zoom in. */
  label(reach) {
    const taken = [], { you } = this;
    this.edge = innerWidth > 820 ? this.panel.offsetLeft + this.panel.offsetWidth : 0;
    if (this.sorted !== this.tags) { this.sorted = this.tags; this.order = [...this.tags].sort((a, b) => b.rank - a.rank); }
    const order = [...this.order.filter((t) => t.id !== undefined && t.id === this.atNode), ...this.order.filter((t) => t.id === undefined || t.id !== this.atNode)];      // where you are comes first
    for (const t of order) {
      this.spot.set(t.at.x, 0.4, t.at.z).project(this.camera); let x = ((this.spot.x + 1) / 2) * innerWidth; const y = ((1 - this.spot.y) / 2) * innerHeight + t.down;
      let show = this.spot.z < 1 && x > -60 && x < innerWidth + 60 && y > 0 && y < innerHeight && Math.hypot(t.at.x - you.position.x, t.at.z - you.position.z) < reach;
      const fits = () => !taken.some((b) => Math.abs(b.x - x) < (b.w + t.w) / 2 + 3 && Math.abs(b.y - y) < (b.h + t.h) / 2 + 1);
      if (show) { this.size(t, false); x += t.side * Math.max(0, t.w / 2 - 24); if (t.side) x = Math.max(Math.min(x, innerWidth - t.w / 2 - 4), this.edge + t.w / 2 + 4); show = fits(); if (!show && t.fork) { this.size(t, true); show = fits(); } }
      if (show) { taken.push({ x, y, w: t.w, h: t.h }); t.tag.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`; }
      if (t.tag.hidden === show) t.tag.hidden = !show;
    }
  }
}
