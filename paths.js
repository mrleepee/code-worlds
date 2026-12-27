// Shows how a change of input changes the way a program goes. Real runs were recorded for every combination of a few inputs
// (record_paths.py); forks.js compares them. Here the way is a line on the ground, from building to building, and each decision that
// an input can turn is a gate standing in it, with the door the run went through open.
import * as THREE from 'three';
import { Forks, stillThere } from './forks.js';

const SAME = '#0a5fb4', CHANGED = '#ff2e5f', BEFORE = '#8791a3', DOOR = 2.15, GATE = 5.2, HIGH = 3;
const WORDS = { yes: 'Yes', no: 'No' };
const OPEN = 2.4;                                                   // seconds to look at a step before walking on

const plain = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
/** A strip on the ground along these points, with its texture running the way it goes. */
function strip(points, width, y) {
  let line = points.map(([x, z]) => [x, z]);
  for (let round = 0; round < 2; round++) {                         // take the corners off
    line = [line[0], ...line.slice(0, -1).flatMap(([x, z], i) => { const [u, w] = line[i + 1]; return [[x * 0.8 + u * 0.2, z * 0.8 + w * 0.2], [x * 0.2 + u * 0.8, z * 0.2 + w * 0.8]]; }), line.at(-1)];
  }
  line = line.filter(([x, z], i) => !i || Math.hypot(x - line[i - 1][0], z - line[i - 1][1]) > 0.01);
  const position = [], uv = [], index = []; let run = 0;
  line.forEach(([x, z], i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / l) * width / 2, nz = ((b[0] - a[0]) / l) * width / 2;
    if (i) run += Math.hypot(x - line[i - 1][0], z - line[i - 1][1]);
    position.push(x + nx, y, z + nz, x - nx, y, z - nz); uv.push(run / 1.6, 0, run / 1.6, 1);
    if (i) { const k = i * 2; index.push(k - 2, k - 1, k, k, k - 1, k + 1); }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geometry.setIndex(index);
  return geometry;
}
function arrows() {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 64;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.strokeStyle = '#0006'; g.lineWidth = 9; g.beginPath(); g.moveTo(18, 6); g.lineTo(42, 32); g.lineTo(18, 58); g.stroke();
  const map = new THREE.CanvasTexture(c); map.wrapS = THREE.RepeatWrapping; map.anisotropy = 8; return map;
}
/** A board with words on it, readable from both sides. */
function board(text, w, h, bg, fg = '#ffffff') {
  const c = document.createElement('canvas'), g = c.getContext('2d'), k = 110; c.width = w * k; c.height = h * k;
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = h * k * 0.62; do g.font = `700 ${size--}px Ubuntu, sans-serif`; while (g.measureText(text).width > c.width - 24 && size > 10);
  g.fillText(text, c.width / 2, c.height / 2 + 2);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map })), back = front.clone(); back.rotation.y = Math.PI; back.position.z = -0.16;
  return new THREE.Group().add(front, back);
}
function clear(group) { group.traverse((o) => { o.geometry?.dispose(); if (o.material) { if (o.material.map && !o.material.map.keep) o.material.map.dispose(); o.material.dispose(); } }); group.clear(); }

export class Paths {
  /** Null if nothing has been recorded for this city. */
  static async load(world) {
    const found = await fetch(`${world.home}/paths.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!found) return null;
    const lost = [...new Set(Object.values(found.gates).map((g) => g.module))].filter((id) => !world.byId.has(id));
    if (lost.length) { console.warn(`The recorded paths go through ${lost.join(', ')}, which this city does not have. Run record_paths.py again.`); return null; }
    return new Paths(world, found);
  }

  constructor(world, recording) {
    Object.assign(this, world);                                      // $, el, scene, camera, home, nav, byId, you, look, talk, shut, showCode, travel, place, busy, still
    this.forks = new Forks(recording); this.about = recording;
    this.on = false; this.above = 0; this.wantAbove = false; this.now = this.forks.first(); this.before = null; this.at = -1; this.walking = null;
    this.ground = new THREE.Group(); this.standing = new THREE.Group(); this.tags = []; this.lanes = new Map(); this.arrows = arrows(); this.arrows.keep = true;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    const { el, $ } = this;
    document.head.append(el('link', { rel: 'stylesheet', href: 'paths.css' }));
    this.panel = el('section', { id: 'paths', className: 'panel', hidden: true, ariaLabel: recording.title }); this.desk = el('section', { id: 'inputs', className: 'panel', hidden: true, ariaLabel: 'What goes in' }); document.body.append(this.panel, this.desk);
    this.button = el('button', { textContent: 'What if', onclick: () => (this.on ? this.leave() : this.begin()) }); $('bMap').before(this.button);
    for (const box of document.querySelectorAll('.stories')) (box.querySelector('#bFree, [data-close]') ?? box.lastChild).before(el('button', { textContent: 'Change an input, change the path', onclick: () => this.begin() }));
    this.settle();
  }

  // ---- where things stand ----
  front(id) { const m = this.byId.get(id); return { x: m.x, z: m.z + m.d / 2 }; }
  /** Gates stand in front of their building, side by side in the order they are first come to. */
  settle() {
    const row = new Map(); this.spots = new Map();
    for (const key of Object.keys(this.forks.runs)) for (const s of this.forks.story(key)) if (s.kind === 'gate') { const list = row.get(s.module) ?? row.set(s.module, []).get(s.module); if (!list.includes(s.id)) list.push(s.id); }
    for (const [id, list] of row) { const { x, z } = this.front(id); list.forEach((gate, i) => this.spots.set(gate, { x: x + (i - (list.length - 1) / 2) * GATE, z: z + 3.1, label: 1.1 })); }
    this.row = row;
  }
  point(stop) {
    if (stop.gate) { const { x, z } = this.spots.get(stop.gate), doors = this.forks.doors(stop.gate); return { x: x + (doors.indexOf(stop.door) - (doors.length - 1) / 2) * DOOR, z }; }
    const { x, z } = this.front(stop.module);
    if (stop.end) return { x: x + ((this.row.get(stop.module)?.length ?? 0) / 2) * GATE + 3.4, z: z + 3.1 };
    return stop.id === 'start' ? { x: x - ((this.row.get(stop.module)?.length ?? 0) / 2) * GATE - 1.5, z: z + 3.1 } : { x, z: z + 1.5 };
  }
  /** The way from one stop to the next: out into the street, along it, and in again. Two stops always share the same lane. */
  leg(a, b) {
    const p = this.point(a), q = this.point(b), pair = `${a.id} > ${b.id}`;
    if (!this.lanes.has(pair)) this.lanes.set(pair, this.lanes.size % 5);
    const lane = 4.7 + this.lanes.get(pair) * 0.42, out = [[p.x, p.z]];
    if (a.gate) out.push([p.x, p.z - 1.1]);                         // through the door, then round to the street again
    const side = a.gate ? (q.x >= p.x ? 1 : -1) : 0, zp = this.front(a.module).z + lane, zq = this.front(b.module).z + lane;
    if (a.gate) { const edge = this.spots.get(a.gate).x + side * (GATE / 2); out.push([edge, p.z - 1.1], [edge, zp]); } else out.push([p.x, zp]);
    const near = Math.abs(zp - zq) < 0.5, along = near ? [] : (this.nav.path({ x: out.at(-1)[0], z: zp }, { x: q.x, z: zq }) ?? []).slice(0, -1).map((k) => [k.x, k.z]);
    return { pair, points: [...out, ...along, [q.x, zq], [q.x, q.z]].filter(([x, z], i, all) => !i || Math.hypot(x - all[i - 1][0], z - all[i - 1][1]) > 0.05) };
  }
  legs(key) { const stops = this.forks.stops(key); return stops.slice(1).map((s, i) => ({ ...this.leg(stops[i], s), to: s })); }

  // ---- opening, choosing, leaving ----
  begin() {
    if (this.on) return;
    this.land();
    for (const id of ['talk', 'card', 'help', 'map', 'levers', 'start']) if (!this.$(id).hidden) this.shut(id);
    this.on = this.wantAbove = true; document.body.classList.add('whatif'); this.panel.hidden = this.desk.hidden = false; this.button.setAttribute('aria-pressed', 'true'); this.scene.add(this.ground, this.standing);
    this.before = null; this.draw(); this.stand(this.forks.stops(this.now)[0]); this.above = 1; this.desk.querySelector('button').focus({ preventScroll: true });
    this.check();
  }
  leave() {
    this.on = this.wantAbove = false; this.above = 0; this.walking = null; this.at = -1; this.panel.hidden = this.desk.hidden = true; this.camera.clearViewOffset(); this.button.setAttribute('aria-pressed', 'false'); document.body.classList.remove('overhead', 'whatif');
    this.scene.remove(this.ground, this.standing); clear(this.ground); clear(this.standing); this.tags.forEach((t) => t.tag.remove()); this.tags = []; this.$('view').firstChild.focus({ preventScroll: true });
  }
  choose(key) {
    if (key === this.now) return;
    this.before = this.now; this.now = key; this.walking = null; this.you.path = null; this.at = -1; this.draw();
  }
  /** Compare the gates with the code this city was built from. */
  async check() {
    if (this.checked) return; this.checked = true;
    const old = new Set(), files = new Map();
    for (const gate of Object.values(this.forks.gates)) {
      if (!files.has(gate.module)) files.set(gate.module, await fetch(`${this.home}/src/${gate.module.replaceAll('/', '__')}.txt`).then((r) => r.text()).then((t) => t.split('\n')));
      if (!stillThere(gate, files.get(gate.module))) old.add(gate.module);
    }
    this.old = [...old]; if (this.on && old.size) this.drawPanel();
  }

  // ---- drawing ----
  draw() {
    clear(this.ground); clear(this.standing); this.tags.forEach((t) => t.tag.remove()); this.tags = [];
    this.change = this.forks.compare(this.before, this.now); this.steps = this.forks.story(this.now); this.route = this.legs(this.now);
    const was = this.before ? this.legs(this.before) : [], had = new Set(was.map((l) => l.pair)), has = new Set(this.route.map((l) => l.pair));
    const lay = (leg, color, width, y, map) => { const mesh = new THREE.Mesh(strip(leg.points, width, y), new THREE.MeshBasicMaterial({ color, map, side: THREE.DoubleSide })); mesh.receiveShadow = false; this.ground.add(mesh); };
    for (const leg of was) if (!has.has(leg.pair)) lay(leg, BEFORE, 0.5, 0.03, null);
    this.route.forEach((leg, i) => lay(leg, this.before && !had.has(leg.pair) ? CHANGED : SAME, 0.7, 0.045 + i * 0.004, this.arrows));
    for (const [gate, spot] of this.spots) this.raise(gate, spot);
    this.finish(); this.drawTags(); this.drawPanel();
    const at = [...this.spots.values(), ...Object.keys(this.forks.runs).flatMap((key) => this.forks.stops(key).map((s) => this.point(s)))], xs = at.map((p) => p.x), zs = at.map((p) => p.z);
    this.frame ??= { x0: Math.min(...xs) - 5, x1: Math.max(...xs) + 6, z0: Math.min(...zs) - 14, z1: Math.max(...zs) + 5 };
  }
  raise(id, { x, z }) {
    const { forks } = this, gate = forks.gates[id], went = forks.went(this.now, id), doors = forks.doors(id), wide = doors.length * DOOR, fresh = this.change.marks.has(id);
    const group = new THREE.Group(), tone = !went ? '#9aa3b2' : fresh ? CHANGED : SAME, frame = plain(went ? '#0a377d' : '#9aa3b2');
    const add = (w, h, d, px, py, pz, material) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); m.position.set(px, py, pz); m.castShadow = true; group.add(m); };
    for (let i = 0; i <= doors.length; i++) add(0.16, HIGH, 0.22, -wide / 2 + i * DOOR, HIGH / 2, 0, frame);
    add(wide + 0.16, 0.14, 0.24, 0, HIGH, 0, frame);
    const head = board(gate.ask, wide + 0.5, 0.62, went ? '#0a377d' : '#7d8798'); head.position.set(0, HIGH + 0.4, 0.09); group.add(head);
    doors.forEach((door, i) => {
      const dx = (i - (doors.length - 1) / 2) * DOOR, open = Boolean(went?.[door]), sign = board(WORDS[door] ?? door, DOOR - 0.3, 0.42, open ? tone : '#e3e8f0', open ? '#ffffff' : '#5a6780'); sign.position.set(dx, HIGH - 0.32, 0.09); group.add(sign);
      if (open) return;
      const bar = plain(went ? '#c3ccda' : '#b4bcc9'); for (const y of [0.45, 1.05, 1.65]) add(DOOR - 0.2, 0.16, 0.08, dx, y, 0, bar);
    });
    group.position.set(x, 0, z); this.standing.add(group);
  }
  /** A flag where the run finished, or a barrier where it stopped. */
  finish() {
    const step = this.steps.at(-1), { x, z } = this.point(this.route.at(-1).to), good = step.end.how === 'finished', color = good ? '#17805a' : '#b8143f', group = new THREE.Group();
    const add = (w, h, d, px, py, material) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); m.position.set(px, py, 0); m.castShadow = true; group.add(m); };
    add(0.14, HIGH, 0.14, 0.9, HIGH / 2, plain('#0a377d')); const sign = board({ finished: 'Finished', stopped: 'Stopped', failed: 'Failed' }[step.end.how], 1.9, 0.6, color); sign.position.set(good ? 1.9 : 0.9, HIGH - 0.3, 0.09); group.add(sign);
    if (!good) for (const y of [0.6, 1.2]) add(2.2, 0.28, 0.12, 0, y, plain(color));
    group.position.set(x, 0, z - 0.5); this.standing.add(group);
  }
  /** Numbers over the city, the same as in the list. A building that is called on carries its name too. */
  drawTags() {
    const { el, $ } = this, seen = new Map();
    this.steps.forEach((s, i) => {
      const spot = s.kind === 'gate' ? this.spots.get(s.id) : s.kind === 'end' ? this.point(this.route.at(-1).to) : null, m = this.byId.get(s.module), number = el('i', { className: `num ${this.change.marks.has(s.id) ? 'fresh' : ''}`, textContent: i + 1, style: 'font-style:normal' });
      if (!spot && seen.has(s.module)) { seen.get(s.module).prepend(number); return; }
      const tag = el('span', { className: 'name step' }, number, s.kind === 'end' ? { finished: 'Finished', stopped: 'Stopped', failed: 'Failed' }[s.end.how] : spot ? '' : m.name); tag.hidden = true; $('names').append(tag);
      if (!spot) seen.set(s.module, tag);
      this.tags.push({ tag, at: spot ?? { x: m.x, z: m.z }, y: spot ? 4.6 : m.h + 2.4 });
    });
    const start = this.byId.get(this.about.start);
    if (!seen.has(start.id)) { const tag = el('span', { className: 'name step', style: 'padding-left:9px', textContent: `Start: ${start.name}` }); tag.hidden = true; $('names').append(tag); this.tags.push({ tag, at: { x: start.x, z: start.z }, y: start.h + 5 }); }
  }
  short(id) { return this.byId.get(id).name; }
  /** How often a gate was asked, and what it said. */
  tally(step) {
    const told = Object.entries(step.went), say = (way) => WORDS[way] ?? way;
    if (told.length > 1) return `${told.map(([way, n]) => `${say(way)} ${n === 1 ? 'once' : `${n} times`}`).join(', ')}.`;
    const [way, n] = told[0]; return `${say(way)}${step.about[way] ? `. ${step.about[way]}` : ''}.${n > 1 ? ` Asked ${n} times.` : ''}`;
  }
  describe(step) {
    if (step.kind === 'gate') return [step.about.ask, this.tally(step)];
    if (step.kind === 'call') return [`${this.short(step.from)} calls on ${this.short(step.to)}`, step.why || `The first thing it asks for is ${step.fn}.`];
    return [{ finished: 'It finishes', stopped: 'It stops and says why', failed: 'It fails' }[step.end.how], step.end.text || (step.printed[0] ? `It prints: ${step.printed[0]}` : '')];
  }
  turnButton(id, className = 'turn') {
    const [turn] = this.forks.turners(this.now, id);
    return turn && this.el('button', { className, textContent: `Choose “${turn.change.map((c) => c.label).join('” and “')}” to turn it`, onclick: () => { this.choose(turn.key); this.at = this.steps.findIndex((s) => s.id === id); this.drawPanel(); } });
  }
  drawPanel() {
    const { el, forks, change, about } = this, at = this.panel.scrollTop, focus = [this.panel, this.desk].find((p) => p.contains(document.activeElement)), had = focus && document.activeElement.textContent, now = forks.chosen(this.now);
    const skipped = forks.told.filter((g) => !forks.went(this.now, g)), quiet = forks.turning.filter((g) => !forks.gates[g].ask), key = (color, text) => el('span', {}, el('i', { style: `background:${color}` }), text);
    this.desk.replaceChildren(
      ...forks.inputs.map((i) => el('div', { role: 'group', ariaLabel: i.ask }, el('h3', { textContent: i.ask }), el('div', { className: 'choices' }, ...i.choices.map((c) => { const b = el('button', { textContent: c.label, onclick: () => this.choose(forks.key({ ...now, [i.id]: c.id })) }); b.setAttribute('aria-pressed', c.id === now[i.id]); return b; })))),
      el('div', { className: 'row' }, el('button', { className: 'go', textContent: this.walking ? 'Stop walking' : 'Walk this path', onclick: () => (this.walking ? this.stop() : this.walk()) }), ...(this.wantAbove ? [] : [el('button', { textContent: 'See it from above', onclick: () => { this.stop(); this.at = -1; this.wantAbove = true; this.drawPanel(); } })])));
    const total = Object.keys(forks.gates).length, runs = Object.keys(forks.runs).length;
    this.panel.replaceChildren(
      el('header', {}, el('h2', { textContent: about.title }), el('button', { textContent: 'Close', onclick: () => this.leave() })),
      el('p', { textContent: about.about }),
      ...(this.old?.length ? [el('p', { textContent: `The code of ${this.old.map((m) => this.short(m)).join(', ')} has changed since these runs were recorded, so they may be out of date. Run record_paths.py again.`, style: 'color:var(--coral-ink);font-weight:500' })] : []),
      el('div', { className: 'key' }, key(SAME, this.before ? 'As before' : 'The way it went'), ...(this.before ? [key(CHANGED, 'Changed'), key(BEFORE, 'Where it went before')] : [])),
      el('ol', { ariaLabel: 'What happened, in order' }, ...this.steps.map((s, i) => {
        const [title, text] = this.describe(s), mark = change.marks.get(s.id);
        return el('li', { className: `${mark ?? ''} ${i === this.at ? 'on' : ''}` }, el('span', { className: 'num', textContent: i + 1 }), el('button', { className: 'to', textContent: title, onclick: () => this.visit(i) }),
          el('p', {}, mark ? el('em', { textContent: mark === 'new' ? 'New. ' : 'Changed. ' }) : '', text), (s.kind === 'gate' && this.turnButton(s.id)) || '');
      })),
      ...(change.gone.length || skipped.length ? [el('div', { className: 'gone' }, ...change.gone.map((s) => el('p', {}, 'No longer happens: ', el('s', { textContent: this.describe(s)[0] }))),
        ...skipped.filter((g) => !change.gone.some((s) => s.id === g)).map((g) => el('p', { textContent: `Not asked this time: ${forks.gates[g].ask}${forks.gates[g].skipped ? ` ${forks.gates[g].skipped}` : ''}` })))] : []),
      el('details', {}, el('summary', { textContent: change.quiet ? `${change.quiet} smaller decisions changed too` : `${quiet.length} smaller decisions also depend on these inputs` }),
        el('ul', {}, ...quiet.map((g) => { const { module, line, text } = forks.gates[g], way = forks.way(forks.went(this.now, g)); return el('li', {}, el('code', { textContent: text }), ` in ${this.short(module)}, line ${line}: ${way === null ? 'not asked' : way}`); }))),
      el('p', { style: 'color:var(--soft)', textContent: `Every path here is a real run: ${runs} were recorded on ${new Date(`${about.on}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}, one for each combination. ${total} decisions were reached, and ${total - forks.turning.length} went the same way whenever they were asked. ${about.never} more in the same functions were never reached, so nothing is known about them.` }));
    this.panel.scrollTop = at; if (focus) [...focus.querySelectorAll('button')].find((b) => b.textContent === had)?.focus({ preventScroll: true });
  }

  // ---- walking it ----
  stand(stop) { const p = this.point(stop), z = this.front(stop.module).z + 5; this.you.position.set(p.x, 0, z); this.you.path = null; this.you.heading = Math.PI; this.look.yaw = 0; }
  visit(i) {
    this.walking = null; this.you.path = null; this.at = i; this.wantAbove = false; const s = this.steps[i], leg = this.route.findLast((l) => l.to.step === s.id), p = this.point(leg.to);
    this.look.want = 11; this.look.pitch = 0.3; this.travel({ x: p.x, z: this.front(s.module).z + 5.2 }); this.drawPanel();
  }
  walk() {
    this.wantAbove = false; this.look.want = 12; this.look.pitch = 0.36; this.stand(this.forks.stops(this.now)[0]);
    this.walking = { leg: -1, wait: 0 }; this.at = -1; this.drawPanel(); this.nextLeg();
  }
  nextLeg() {
    const w = this.walking; w.leg += 1;
    if (w.leg >= this.route.length) { this.stop(); return; }
    const { points, to } = this.route[w.leg]; this.you.path = points.slice(w.leg ? 1 : 0).map(([x, z]) => ({ x, z })); w.wait = OPEN;
    w.step = this.steps.findIndex((s) => s.id === to.step);
  }
  stop() { if (!this.walking) return; this.walking = null; this.you.path = null; this.drawPanel(); }
  /** The gate within reach, for the E key. */
  near() { return [...this.spots].map(([id, at]) => ({ at, text: 'Look at this gate', run: () => this.tell(id) })); }
  tell(id) {
    const gate = this.forks.gates[id], step = this.steps.find((s) => s.id === id), [turn] = this.forks.turners(this.now, id);
    this.talk({ who: 'A gate', of: `in ${this.short(gate.module)}, ${gate.fn}, line ${gate.line}`, title: gate.ask, text: `${step ? this.tally(step) : `Not asked this time.${gate.skipped ? ` ${gate.skipped}` : ''}`}\nIn the code: ${gate.kind === 'if' ? 'if ' : ''}${gate.text}`, options: [
      turn && [`Choose “${turn.change.map((c) => c.label).join('” and “')}” to turn it`, () => { this.choose(turn.key); this.tell(id); }, true], ['Show me the code', () => this.showCode({ module: gate.module, a: Math.max(1, gate.line - 4), b: gate.line + 8 })], ['Goodbye', () => this.shut('talk')]] });
  }

  /** Before the city moves on. */
  tick(dt) {
    if (!this.on) return;
    if (this.busy()) { this.leave(); return; }
    if (!this.calm.matches) this.arrows.offset.x -= dt * 0.9;
    const w = this.walking, { you } = this;
    if (w) {
      this.still();
      if (you.path === null) this.stop();                            // they took over with the keys
      else if (you.path.length) { if (you.path.reduce((s, p, i) => s + Math.hypot(p.x - (you.path[i - 1] ?? you.position).x, p.z - (you.path[i - 1] ?? you.position).z), 0) > 14) you.follow(dt, 9, true); }
      else { if (this.at !== w.step) { this.at = w.step; this.drawPanel(); this.panel.querySelector('li.on')?.scrollIntoView({ block: 'nearest' }); } if ((w.wait -= dt) <= 0) this.nextLeg(); }
    }
  }
  /** After the city's own camera has been placed. From above, all the buildings on any path are in view. */
  film(dt) {
    if (!this.on) return;
    if (this.wantAbove && !this.walking && this.you.speed > 0) { this.wantAbove = false; this.drawPanel(); }
    // The panels cover the right and the bottom, so what matters goes in the middle of what is left.
    const side = innerWidth > 820, right = side ? this.panel.offsetWidth / 2 + 10 : 0, down = side ? this.desk.offsetHeight / 2 + 8 : (innerHeight - this.desk.offsetTop) / 2, { view } = this.camera;
    if (!view?.enabled || view.offsetX !== right || view.offsetY !== down || view.fullWidth !== innerWidth || view.fullHeight !== innerHeight) this.camera.setViewOffset(innerWidth, innerHeight, right, down, innerWidth, innerHeight);
    this.above = this.calm.matches ? Number(this.wantAbove) : Math.max(0, Math.min(1, this.above + (this.wantAbove ? dt : -dt) / 0.9));
    const k = THREE.MathUtils.smootherstep(this.above, 0, 1); document.body.classList.toggle('overhead', k > 0.3);
    if (k > 0) {
      const { x0, x1, z0, z1 } = this.frame, t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), room = [1 - (2 * right) / innerWidth, 1 - (2 * down) / innerHeight - 0.12];
      const far = 1.1 * Math.max((x1 - x0) / (2 * t * this.camera.aspect * room[0]), (z1 - z0) / (2 * t * room[1])), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      this.eye ??= new THREE.Vector3(); this.turn ??= new THREE.Quaternion();
      this.camera.position.lerp(this.eye.set(cx, far * 0.8, cz + far * 0.6), k);
      this.camera.quaternion.slerp(this.turn.setFromEuler(new THREE.Euler(-Math.atan2(0.8, 0.6), 0, 0)), k); this.camera.updateMatrixWorld();
    }
    for (const { tag, at, y } of this.tags) this.place(tag, at, y);
  }
}
