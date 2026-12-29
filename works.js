// The building work of a pull request: what is new, changed and removed, drawn over the city, and the panels that go with it.
// Routes run from roof to roof and tell themselves apart by shape as well as colour: a new one is solid with an arrow, a changed one has
// beads on it, and a removed one is only dashes. changes.js knows what they mean.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { KINDS, SUMMARY } from './changes.js';
import { count } from './jobs.js';
import { voiceOf } from './voices.js';
import { label } from './world.js';

export const TINT = { new: '#1c8a4c', gone: '#c22f4a', changed: '#d97a00', near: '#3a63c8', unread: '#7a4fa3', words: '#6b7890' };
const SIGN = { new: 'new', gone: 'removed', changed: 'changed', near: 'relies on a change', unread: 'can’t be read', words: 'only words change' }, MOST_LABELS = 24;
const paint = (color) => new THREE.MeshBasicMaterial({ color, fog: false });

/** A box between two corners. */
function bar(x0, y0, z0, x1, y1, z1) { return new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); }
/** The edges of a building as a frame around it. `broken` leaves gaps. */
function frame(m, broken) {
  const out = [], t = 0.13, x = m.w / 2 + 0.55, z = m.d / 2 + 0.55, top = m.h + 0.5;
  const edge = (axis, from, to, a, b) => {
    const step = broken ? 1.5 : to - from;
    for (let s = from; s < to - 0.05; s += step) { const e = Math.min(to, broken ? s + 0.85 : to); out.push(axis === 'x' ? bar(m.x + s, a - t, b - t, m.x + e, a + t, b + t) : axis === 'y' ? bar(a - t, s, b - t, a + t, e, b + t) : bar(a - t, b - t, m.z + s, a + t, b + t, m.z + e)); }
  };
  for (const s of [-1, 1]) { edge('x', -x, x, top, m.z + s * z); edge('z', -z, z, m.x + s * x, top); for (const q of [-1, 1]) edge('y', 0, top, m.x + s * x, m.z + q * z); }
  return out;
}
/** A coloured kerb round a building's plot. */
function kerb(m, wide) {
  const x = m.w / 2 + 0.5, z = m.d / 2 + 0.5, flat = (x0, z0, x1, z1) => bar(m.x + x0, 0.01, m.z + z0, m.x + x1, 0.07, m.z + z1);
  return [flat(-x - wide, z, x + wide, z + wide), flat(-x - wide, -z - wide, x + wide, -z), flat(-x - wide, -z, -x, z), flat(x, -z, x + wide, z)];
}

export class Works {
  constructor(world) {
    Object.assign(this, world);                                       // $, el, scene, changes, byId, jobs, talk, shut, showCode, meet, look, askClaude, recall, leave
    this.group = new THREE.Group(); this.routes = {}; this.at = -1; this.scene.add(this.group);
    this.drawBuildings(); this.drawRoutes(); this.drawPanel();
  }

  get sign() { return SIGN; }
  get waySign() { return SIGN; }

  // ---- in the city ----
  add(geometries, color) { if (!geometries.length) return null; const mesh = new THREE.Mesh(mergeGeometries(geometries.map((g) => (g.index ? g.toNonIndexed() : g))), paint(color)); this.group.add(mesh); return mesh; }
  drawBuildings() {
    const parts = {};
    for (const m of this.byId.values()) {
      const status = this.changes.status(m.id); if (!status) continue;
      (parts[status] ??= []).push(...kerb(m, status === 'near' || status === 'words' ? 0.35 : 0.7), ...(status === 'near' || status === 'words' ? [] : frame(m, status === 'gone')));
      const sign = label(this.sign[status], { size: status === 'near' || status === 'words' ? 0.95 : 1.35, color: '#ffffff', bg: TINT[status] }); sign.position.set(m.x, m.h + (status === 'near' || status === 'words' ? 3.6 : 4.4), m.z); this.group.add(sign);
      for (const b of m.benches) {                                     // who is affected, seen from inside
        const i = m.fns.indexOf(b.fn), f = this.changes.altered(m.id, i)?.status ?? (this.changes.relies(m.id, i) ? 'near' : null);
        if (f && status !== 'new' && status !== 'gone') (parts[f] ??= []).push(new THREE.CylinderGeometry(0.95, 0.95, 0.03, 24).translate(b.x, 0.05, b.z));
      }
    }
    for (const [status, all] of Object.entries(parts)) this.add(all, TINT[status]);
  }
  curve(a, b) {
    const roof = (m) => new THREE.Vector3(m.x, m.h + 2.2, m.z), from = roof(a), to = roof(b), mid = from.clone().lerp(to, 0.5), far = from.distanceTo(to);
    mid.y += 6 + far * 0.26; const side = new THREE.Vector3(to.z - from.z, 0, from.x - to.x).normalize().multiplyScalar(1.4); mid.add(side);           // there and back again don't cover each other
    return new THREE.QuadraticBezierCurve3(from, mid, to);
  }
  drawRoutes() {
    const all = this.changes.change.routes, along = new THREE.Vector3(0, 1, 0);
    for (const kind of Object.keys(KINDS)) {
      const mine = all.filter((r) => r.status === kind), group = this.routes[kind] = new THREE.Group(), parts = []; this.group.add(group);
      for (const r of mine) {
        const c = this.curve(this.byId.get(r.from), this.byId.get(r.to)), long = c.getLength(), arrow = (t) => parts.push(new THREE.ConeGeometry(0.62, 1.7, 12).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(along, c.getTangentAt(t))).translate(...c.getPointAt(t)));
        if (kind === 'gone') {
          const n = Math.max(3, Math.round(long / 2.6)), last = new THREE.Vector3(), next = new THREE.Vector3();
          for (let i = 0; i < n; i++) { c.getPointAt(i / n, last); c.getPointAt((i + 0.5) / n, next); parts.push(new THREE.TubeGeometry(new THREE.LineCurve3(last.clone(), next.clone()), 1, 0.17, 6)); }
        } else parts.push(new THREE.TubeGeometry(c, 40, kind === 'new' ? 0.26 : 0.17, 8));
        if (kind === 'changed') for (let i = 1, n = Math.max(4, Math.round(long / 3)); i < n; i++) if (Math.abs(i / n - 0.72) > 0.04) parts.push(new THREE.SphereGeometry(0.42, 12, 8).translate(...c.getPointAt(i / n)));
        arrow(0.72);
        if (all.length <= MOST_LABELS) { const sign = label(this.waySign[kind], { size: 1.15, color: TINT[kind] }); sign.position.copy(c.getPointAt(0.5)).setY(c.getPointAt(0.5).y + 1); group.add(sign); }
      }
      if (parts.length) group.add(new THREE.Mesh(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))), paint(TINT[kind])));
    }
  }

  // ---- the panel ----
  drawPanel() {
    const { el, $, changes, jobs } = this, { change } = changes, row = (color, name, note, run, shape = '') => el('button', { onclick: run }, el('i', { className: shape, style: `--tint:${color}` }), el('span', {}, name, el('small', { textContent: note })));
    const list = (title, rows, open = true, about = '') => (rows.length ? [el('details', { open }, el('summary', {}, title, ' ', el('span', { textContent: rows.length })), ...(about ? [el('p', { className: 'small', textContent: about })] : []), el('div', { className: 'list' }, ...rows))] : []);
    const stops = changes.stops, near = Object.keys(changes.touched).filter((id) => changes.status(id) === 'near'), words = changes.of('words'), lines = (id) => this.noted(this.sign[changes.status(id)], changes.modules[id]);
    const building = (id, note) => row(TINT[changes.status(id)], jobs.short(id), note, () => { this.at = stops.indexOf(id); this.meet({ kind: 'module', id }); });
    this.kinds = Object.entries(KINDS).map(([kind, name]) => { const n = change.routes.filter((r) => r.status === kind).length; return el('button', { className: 'kind', disabled: !n, ariaPressed: String(Boolean(n)), title: `Show or hide these routes`, onclick: (e) => { const on = this.routes[kind].visible = !this.routes[kind].visible; e.currentTarget.setAttribute('aria-pressed', on); } }, el('i', { className: `way ${kind}`, style: `--tint:${TINT[kind]}` }), `${name} ${n}`); });
    const body = el('details', { className: 'all', open: innerWidth > 820 }, el('summary', { textContent: 'Everything it changes' }),
      ...list('Buildings', stops.map((id) => building(id, lines(id)))),
      ...list('Routes', change.routes.map((r) => row(TINT[r.status], `${jobs.short(r.from)} to ${jobs.short(r.to)}`, this.waySign[r.status], () => this.showRoute(r), `way ${r.status}`))),
      ...list('Not changed, but affected', near.map((id) => building(id, count(changes.touched[id].length, 'part relies', 'parts rely') + ' on a change'))),
      ...list('Only words change', words.map((id) => building(id, this.size(changes.modules[id]))), false),
      ...changes.without.flatMap((g) => list(g.title, g.files.map((f) => row(TINT[f.status === 'moved' ? 'changed' : f.status], f.path, `${f.is ? `${f.is}, ` : ''}${this.noted(f.was ? `moved from ${f.was}` : this.sign[f.status], f)}`, () => (f.diff ? this.showCode({ diff: f.diff, path: f.path }) : this.tellFile(f)))), g.why !== 'plain', g.text)),
      ...list('No longer true in the project folder', change.stale.map((text) => el('p', { className: 'small', textContent: text }))));
    $('works').replaceChildren(
      el('header', {}, el('h2', { textContent: change.number ? `#${change.number} ${change.title}` : change.title }), el('button', { textContent: this.back ?? 'Leave', onclick: () => this.leave() })),
      el('p', { className: `state ${change.state}`, textContent: changes.standing }),
      el('div', { className: 'row' }, ...this.buttons()),
      el('div', { className: 'row', role: 'group', ariaLabel: 'Routes' }, ...this.kinds), body);
    $('works').hidden = false;
  }
  buttons() { const { el } = this; return [el('button', { className: 'go', textContent: 'Next stop', disabled: !this.changes.stops.length, onclick: () => this.next() }), el('button', { textContent: 'Summary', onclick: () => this.summary() }), el('button', { textContent: 'From above', onclick: () => this.above() })]; }
  /** Take the frames and routes away again. */
  drop() { this.scene.remove(this.group); this.group.traverse((o) => { if (!o.isSprite) o.geometry?.dispose(); o.material?.dispose(); }); }
  noted(text, m) { const size = this.size(m); return size ? `${text}, ${size}` : text; }
  size({ plus, minus }) { return plus === undefined ? 'no lines' : `+${plus} −${minus}`; }

  // ---- going round ----
  /** The view from over the buildings in question, until you walk. */
  above(ids = [...this.changes.stops, ...Object.keys(this.changes.touched)]) {
    const all = [...new Set(ids)]; if (!all.length) return;
    if (!this.$('talk').hidden) this.shut('talk');
    const first = this.byId.get(all[0]); this.look.over = { x: first.x, z: first.z, in: [], out: all.slice(1) };
  }
  next() { const { stops } = this.changes; this.at = (this.at + 1) % stops.length; this.meet({ kind: 'module', id: stops[this.at] }); }
  showRoute(r) {
    const { text, code } = this.changes.askRoute(r.from, r.to), q = this.changes.begins({ kind: 'run' }); this.above([r.from, r.to]); if (!this.routes[r.status].visible) this.kinds[Object.keys(KINDS).indexOf(r.status)].click();
    const go = (id) => [`Go to ${this.jobs.short(id)}`, () => this.meet({ kind: 'module', id })];
    this.talk({ who: 'Runner', voice: voiceOf({ kind: 'run' }, this.jobs), of: `between ${this.jobs.short(r.from)} and ${this.jobs.short(r.to)}`, title: q, text, about: { ref: { kind: 'run', from: r.from, to: r.to }, said: { q, text } }, options: [code && [code.diff ? 'Show me the change' : 'Show me the code', () => this.showCode(code)], go(r.from), go(r.to), ['Goodbye', () => this.shut('talk')]] });
  }
  /** What was measured, and what Claude said about it if it has read this version before. */
  summary() {
    const text = this.changes.summary(), { change } = this.changes, about = { ref: { kind: 'change' }, said: { q: SUMMARY, text } }, read = this.recall(this.kept); this.above();
    this.talk({ who: 'Claude Agent', of: read ? 'who has read it' : 'from comparing the two versions', title: change.title, text: read ?? text, about, options: [
      [this.at < 0 ? 'Show me round' : 'Next stop', () => this.next(), true], !read && ['Read it and tell me more', () => this.askClaude(about, SUMMARY)], read && ['What was measured', () => this.talk({ who: 'Claude Agent', of: 'from comparing the two versions', title: change.title, text, about, options: [['Back', () => this.summary()], ['Goodbye', () => this.shut('talk')]] })],
      ['Ask something else', () => this.askClaude(about)], change.url && ['Open it on GitHub', () => open(change.url, '_blank', 'noopener')], ['Look around', () => this.shut('talk')]] });
  }
  get kept() { const { change, world } = this.changes; return `summary ${world.id} ${change.id} ${change.base} ${change.head}`; }
}

/** The list of pull requests to choose from. The page is loaded again in the city of the one that is picked. */
export async function choosePull({ $, el, city, current, go }) {
  const box = $('pulls').querySelector('div'), say = (text) => box.replaceChildren(el('p', { textContent: text }));
  const post = async (number, title) => {
    say(`Reading both versions of #${number}, ${title}…`); $('pulls').ariaBusy = 'true';
    try {
      const r = await fetch('pulls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ city, number }) }), said = await r.json();
      if (r.ok) { go(said.id); return; } box.replaceChildren(el('p', { textContent: said.text }), el('button', { textContent: 'Back to the list', onclick: () => choosePull({ $, el, city, current, go }) }));
    } catch { say('I can’t hear anything back. Is serve.py still running?'); }
    $('pulls').ariaBusy = 'false';
  };
  say('Asking GitHub…');
  let found;
  try { const r = await fetch(`pulls?city=${encodeURIComponent(city)}`); found = r.ok || r.status === 503 ? await r.json() : { text: 'Pull requests can only be listed when the city is started with python3 serve.py.' }; } catch { found = { text: 'I can’t hear anything back. Is serve.py still running?' }; }
  if (!found.pulls) { say(found.text); return; }
  const when = (p) => `${p.state === 'merged' ? 'merged' : p.draft ? 'draft, updated' : 'updated'} ${new Date(p.on).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, by ${p.author}`;
  const part = (title, all) => (all.length ? [el('h3', { textContent: title }), ...all.map((p) => el('button', { onclick: () => post(p.number, p.title), ariaCurrent: current === `pr-${p.number}` ? 'true' : null }, el('b', { textContent: `#${p.number} ${p.title}` }), el('small', { textContent: when(p) })))] : []);
  box.replaceChildren(...part('Open', found.pulls.filter((p) => p.state === 'open')), ...part('Merged', found.pulls.filter((p) => p.state === 'merged')));
  if (!found.pulls.length) say('This repository has no pull requests yet.');
  box.querySelector('button')?.focus({ preventScroll: true });
}
