import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildWorld, connections } from './world.js';
import { People, ROLES, workerLook } from './people.js';
import { Light, MOODS } from './light.js';
import { ENDS, Sim } from './sim.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const num = (n) => n.toLocaleString('en-GB');
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const loader = new GLTFLoader();
let cities, home, data, kit, cast3d, colliders;
try {
  cities = await fetch('data/cities.json').then((r) => { if (!r.ok) throw new Error('None has been read yet. Run extract.py with a project folder.'); return r.json(); });
  const wanted = new URLSearchParams(location.search).get('city') ?? cities[0].id;
  if (!cities.some((c) => c.id === wanted)) throw new Error(`There is no city called ${wanted}. Try ${cities.map((c) => c.id).join(' or ')}.`);
  home = `data/${wanted}`;
  [data, colliders, kit, cast3d] = await Promise.all([
    fetch(`${home}/world.json`).then((r) => { if (!r.ok) throw new Error(`${home}/world.json is missing. Run extract.py again.`); return r.json(); }),
    fetch('assets/colliders.json').then((r) => r.json()), loader.loadAsync('assets/kit.glb').then((g) => g.scene), loader.loadAsync('assets/people.glb'),
    document.fonts.load('500 34px Ubuntu'), document.fonts.load('700 44px Ubuntu'),
  ]);
} catch (error) { $('load').textContent = `The city could not be built. ${error.message}`; throw error; }

// ---- stage ----
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.domElement.tabIndex = 0;
renderer.domElement.setAttribute('aria-label', 'The city. Use W, A, S and D to walk and E to talk or read.');
$('view').append(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, 1, 0.3, 1300);
const light = new Light(renderer, scene, camera);

const world = buildWorld(scene, data, kit, colliders);
const { nav, modules } = world;
const byId = new Map(modules.map((m) => [m.id, m]));
const districtOf = new Map(data.districts.map((d) => [d.id, d]));
const markOf = new Map(data.landmarks.map((l) => [l.id, l])), first = (kind) => data.landmarks.find((l) => l.kind === kind);
const people = new People(cast3d);

// ---- people ----
const you = people.make(ROLES.you, scene);
you.position.set(1, 0, -5); you.heading = Math.PI;
const cast = data.cast.map((c) => {
  const p = people.make(ROLES[c.role], scene);
  p.position.set(c.at[0], 0, c.at[1]); p.heading = 0;
  p.root.rotation.y = p.heading; p.home = p.heading;
  p.info = c; p.tag = el('span', { className: 'name', textContent: `${c.name} (${c.of})` }); $('names').append(p.tag);
  return p;
});
const courier = people.make(ROLES.courier, scene);
courier.carry(true); courier.root.visible = false;
courier.tag = el('span', { className: 'name', textContent: '' }); $('names').append(courier.tag);
const keepers = Array.from({ length: 11 }, () => { const p = people.make(workerLook('x'), scene); p.root.visible = false; return p; });
const hands = Array.from({ length: 4 }, () => { const p = people.make(workerLook('y'), scene); p.root.visible = false; return p; });
const runners = Array.from({ length: 9 }, (_, i) => { const p = people.make({ ...ROLES.courier, ...workerLook(`runner${i}`), parts: ['courier__kit', 'short__hair'] }, scene); p.carry(true); p.root.visible = false; return p; });

// ---- panels ----
const open = (id) => { $(id).hidden = false; };
const shut = (id) => { $(id).hidden = true; if (id === 'talk') { talkingTo = null; if (journey.state === 'talk') journey.state = 'paused'; } if (id === 'card') { clearLinks(); } renderer.domElement.focus({ preventScroll: true }); };
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => shut(b.dataset.close); });

const sources = new Map();
async function showCode(at) {
  const file = at.file ?? at.module.replaceAll('/', '__') + '.txt';
  if (!sources.has(file)) sources.set(file, fetch(`${home}/src/${file}`).then((r) => r.text()).then((t) => t.split('\n')));
  const lines = (await sources.get(file)).slice(at.a - 1, at.b);
  const path = at.path ?? `${data.root === "." ? "" : `${data.root}/`}${at.module}`;
  $('code').querySelector('b').textContent = `${path}:${at.a}`;
  $('code').querySelector('pre').replaceChildren(...lines.map((text, i) => el('div', {}, el('i', { textContent: at.a + i }), text || ' ')));
  $('copy').textContent = 'Copy path';
  $('copy').onclick = async () => { await navigator.clipboard.writeText(`${path}:${at.a}`); $('copy').textContent = 'Copied'; };
  open('code'); $('code').querySelector('pre').scrollTop = 0; $('code').querySelector('pre').focus();
}

let talkingTo = null;
function talk({ who, of, title, text, options, person }) {
  talkingTo = person ?? null;
  $('talk').replaceChildren(
    el('div', { className: 'who' }, el('b', { textContent: who }), el('span', { textContent: of ?? '' })), ...(title ? [el('h2', { textContent: title })] : []),
    el('p', { textContent: text }),
    el('div', { className: 'options' }, ...options.filter(Boolean).map(([name, run, go]) => el('button', { textContent: name, className: go ? 'go' : '', onclick: run }))));
  open('talk'); ($('talk').querySelector('.go') ?? $('talk').querySelector('button')).focus({ preventScroll: true });
}
function askCast(person, answer = null) {
  const { name, of, talk: lines } = person.info, off = world.levers.find((l) => l.place === person.info.id && !sim.up[l.id]);
  if (off && !answer) { tellLever(off); return; }
  talk({ who: name, of, person, title: answer?.q, text: answer?.a ?? `I look after ${of} here. What would you like to know?`, options: [
    ...lines.filter((l) => l !== answer).map((l) => [l.q, () => askCast(person, l)]),
    answer?.code && ['Show me the code', () => showCode(answer.code)], ['Goodbye', () => shut('talk')]] });
}

let links = null, linked = null;
function clearLinks() { if (links) { scene.remove(links); links.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); } links = linked = null; look.over = null; if ($('bLinks')) $('bLinks').textContent = 'Show connections'; }
function showLinks(m) { const same = linked === m; clearLinks(); if (same) return; links = connections(m, byId); linked = m; scene.add(links); look.over = m; if ($('bLinks')) $('bLinks').textContent = 'Hide connections'; }

function showModule(m) {
  if (linked && linked !== m) clearLinks();
  const go = (id) => el('button', { textContent: id.slice(0, id.lastIndexOf('.')), onclick: () => { travel(byId.get(id)); showModule(byId.get(id)); } });
  const group = (title, ids, cls) => el('div', {}, el('h3', {}, title, ' ', el('i', { textContent: ids.length })), ids.length ? el('div', { className: `list ${cls}` }, ...ids.map(go)) : el('p', { textContent: 'Nothing in this package', style: 'font-size:15px' }));
  const bLinks = el('button', { id: 'bLinks', textContent: linked === m ? 'Hide connections' : 'Show connections', onclick: () => showLinks(m) });
  $('card').replaceChildren(
    el('button', { className: 'close', textContent: 'Close', onclick: () => shut('card') }),
    el('div', { style: 'padding-right:76px' }, el('h2', { textContent: m.name }), el('div', { className: 'path', textContent: `${districtOf.get(m.district).label}: ${m.id}` })),
    el('p', { textContent: m.doc || 'This module has no description of itself yet.' }),
    el('dl', {}, ...[['Lines', m.lines], ['Functions', m.fns.filter((f) => f.k !== 'class').length], ['Changes in 90 days', m.churn], ['Test files using it', m.tests]].map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: num(v) })))),
    el('div', { className: 'row' }, bLinks, el('button', { textContent: 'Show me the way', onclick: () => { trailTo(m.door); shut('card'); } }), el('button', { textContent: 'Read the file', onclick: () => showCode({ module: m.id, a: 1, b: m.lines }) })),
    group('Used by', m.in, 'used'), group('Uses', m.out, 'uses'),
    el('div', {}, el('h3', {}, 'Inside'), el('div', { className: 'list' }, ...m.fns.map((f) => el('button', { textContent: f.k === 'class' ? `${f.w ?? 'class'} ${f.n}` : f.o ? `${f.o}.${f.n}` : f.n, title: f.d, onclick: () => showCode({ module: m.id, a: f.a, b: f.b }) })))));
  $('card').scrollTop = 0; open('card');
}

function askBench(m, bench) {
  const f = bench.fn;
  talk({ who: f.o ? `${f.o}.${f.n}` : f.n, of: `${m.id}, lines ${f.a} to ${f.b}`, text: f.d || 'There is no description of this one. You would have to read it.', options: [['Read the code', () => showCode({ module: m.id, a: f.a, b: f.b }), true], ['About this building', () => { shut('talk'); showModule(m); }], ['Leave it', () => shut('talk')]] });
}
function askKeeper(m, person) {
  const label = districtOf.get(m.district).label;
  talk({ who: `Keeper of ${m.name}`, of: label, person, text: m.doc || "Nobody has written down what we do here. That's what the scaffolding is about.", options: [
    ['Tell me more', () => { shut('talk'); showModule(m); }, true],
    m.in.length > 0 && ['Who depends on you?', () => { shut('talk'); showModule(m); if (linked !== m) showLinks(m); }], ['Goodbye', () => shut('talk')]] });
}

// ---- getting about ----
let trail = null;
function trailTo(to) {
  if (trail) { scene.remove(trail.mesh); trail = null; }
  const path = to && nav.path(you.position, to);
  if (!path) return;
  const dots = [];
  for (let i = 1; i < path.length; i++) { const d = dist(path[i - 1], path[i]); for (let s = 0; s < d; s += 1.6) dots.push([path[i - 1].x + ((path[i].x - path[i - 1].x) * s) / d, path[i - 1].z + ((path[i].z - path[i - 1].z) * s) / d]); }
  const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 14), new THREE.MeshBasicMaterial({ color: '#ff2e5f' }), dots.length);
  dots.forEach(([x, z], i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0.03, z)));
  mesh.computeBoundingSphere(); scene.add(mesh);
  trail = { mesh, to };
}
function travel(to) {
  const p = to.door ?? to;
  $('fade').style.opacity = 1;
  setTimeout(() => { journey.auto = false; you.path = null; you.position.set(p.x, 0, p.z + (to.door ? 1.6 : 0)); you.heading = Math.PI; you.root.rotation.y = Math.PI; look.yaw = 0; look.d = look.want; $('fade').style.opacity = 0; }, 230);
}

// ---- stories: someone to follow, stop by stop ----
const journey = { story: null, at: -1, state: 'off', auto: true };
const beams = [];
function placeOf(at) {
  if (at[0] === '@') { const [x, z] = markOf.get(at.slice(1)).stop; return { x, z }; }
  const m = byId.get(at); return { x: m.x, z: Math.max(m.z - m.d / 2 + 1.9, m.z + m.d / 2 - 3.6) };
}
function startJourney(story = data.stories[0]) {
  ['talk', 'card', 'help', 'map', 'levers', 'start'].forEach((id) => { $(id).hidden = true; });
  clearLinks(); trailTo(null);
  Object.assign(journey, { story, at: -1, state: 'off', auto: true });
  courier.tag.textContent = `${story.guide.name} (${story.guide.of})`;
  courier.position.set(-1.5, 0, -4); courier.root.visible = true; courier.carry(true);
  if (you.position.z < -20) { you.position.set(1, 0, -3); look.yaw = 0; }
  open('route'); nextStop();
}
function nextStop() {
  shut('talk');
  const { stops } = journey.story;
  if (journey.at >= stops.length - 1) { journey.state = 'off'; courier.carry(false); courier.play('Wave'); $('route').hidden = true; courier.face(you.position.x, you.position.z); setTimeout(() => { if (journey.state === 'off') courier.root.visible = false; }, 9000); return; }
  journey.at++; journey.state = 'walk'; journey.auto = true;
  const stop = stops[journey.at];
  courier.path = nav.path(courier.position, placeOf(stop.at));
  $('stop').textContent = stop.title; $('count').textContent = `Stop ${journey.at + 1} of ${stops.length}`;
  $('stage').textContent = stop.progress ? `${stop.stage}, ${stop.progress}%` : stop.stage;
  $('route').querySelector('i').style.width = `${stop.progress ?? (100 * journey.at) / Math.max(1, stops.length - 1)}%`;
}
function tellStop() {
  const { stops, guide } = journey.story, stop = stops[journey.at], last = journey.at === stops.length - 1;
  journey.state = 'talk';
  const off = world.levers.find((l) => !sim.up[l.id] && l.blocks.includes(stop.at));
  if (off) {
    talk({ who: guide.name, of: guide.of, person: courier, title: `${capital(off.name)} ${off.plural ? 'are' : 'is'} stopped`, text: off.stopped, options: [
      ['Start it and carry on', () => { pull(off, false); tellStop(); }, true], ...off.facts.slice(0, 2).map((f) => [f.q, () => tellLever(off, f)]), ['Carry on anyway', nextStop]] });
    return;
  }
  if (stop.out) sendBeam(courier.position, world.ships[stop.out]);
  talk({ who: guide.name, of: stop.out ? `${guide.of}, calling ${stop.out}` : guide.of, person: courier, title: stop.title, text: stop.say, options: [
    [last ? `Thank the ${guide.name.toLowerCase()}` : 'Carry on', nextStop, true], stop.code && ['Show me the code', () => showCode(stop.code)],
    stop.at[0] !== '@' && ['About this building', () => showModule(byId.get(stop.at))]] });
}
function sendBeam(from, to) {
  const a = from.clone().setY(3), mid = a.clone().lerp(to, 0.5); mid.y = 46;
  const curve = new THREE.QuadraticBezierCurve3(a, mid, to), mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), new THREE.MeshBasicMaterial({ color: '#ff2e5f', fog: false }));
  scene.add(mesh); beams.push({ curve, mesh, t: 0 });
}
function updateJourney(dt) {
  if (journey.state !== 'walk') return;
  const gap = dist(courier.position, you.position);
  if (courier.path?.length && gap > 15) { courier.play('Hold'); courier.face(you.position.x, you.position.z); courier.waiting = true; } else if (courier.path?.length && !(courier.waiting && gap > 8)) { courier.waiting = false; courier.follow(dt, 6.4); } else if (!courier.path?.length) {
    courier.play('Hold'); courier.face(you.position.x, you.position.z);
    if (gap < (journey.auto ? 3 : 5.5)) tellStop();
  }
}

// ---- levers and the traffic they interrupt ----
const sim = new Sim(data.levers.map((l) => l.id), data.traffic), leverOf = new Map(world.levers.map((l) => [l.id, l]));
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const stopped = () => world.levers.filter((l) => !sim.up[l.id]);
let touched = false;                               // the panel appears once a lever has been pulled
function pull(l, chat = true) {
  const on = !sim.up[l.id];
  touched = true; sim.set(l.id, on); world.setPower(l.id, on); drawTraffic(); drawLevers();
  if (chat) tellLever(l);
}
function startAll() { for (const l of stopped()) { sim.set(l.id, true); world.setPower(l.id, true); } drawTraffic(); drawLevers(); }
function tellLever(l, fact = null) {
  const on = sim.up[l.id];
  talk({ who: capital(l.name), of: on ? 'running' : 'stopped', title: fact?.q ?? (on ? 'Running again' : `You stopped ${l.name}`), text: fact?.a ?? (on ? l.started : l.stopped), options: [
    [on ? 'Carry on' : 'Watch what happens', () => shut('talk'), !fact], ...(on ? [] : l.facts.filter((f) => f !== fact).map((f) => [f.q, () => tellLever(l, f)])),
    fact?.code && ['Show me the code', () => showCode(fact.code)], !on && ['Start it again', () => (sim.up[l.id] ? tellLever(l) : pull(l))]] });
}
function drawLevers() {
  $('levers').querySelector('ul').replaceChildren(...world.levers.map((l) => {
    const on = sim.up[l.id];
    return el('li', { className: on ? '' : 'off' }, el('div', {}, el('b', { textContent: capital(l.name) }), el('span', { textContent: on ? l.where : 'Stopped' })),
      el('button', { textContent: on ? 'Stop' : 'Start', className: on ? '' : 'go', ariaLabel: `${on ? 'Stop' : 'Start'} ${l.name}`, onclick: () => { shut('levers'); pull(l); } }),
      el('button', { textContent: 'Go there', ariaLabel: `Go to the lever for ${l.name}`, onclick: () => { shut('levers'); travel({ x: l.position.x, z: l.position.z + 2.1 }); } }));
  }));
  $('levers').querySelector('.row').replaceChildren(...(stopped().length ? [el('button', { textContent: 'Start everything', className: 'go', onclick: startAll })] : []));
}
const ROWS = !data.traffic ? [] : [...(first('queue') ? [['waiting', 'Waiting on the belt']] : []), ['working', 'Being worked on'], ['done', 'Finished'], ['gaps', 'Finished with gaps', 1], ['failed', 'Failed', 1], ['stuck', 'Stuck halfway', 1], ['forgotten', 'Nobody working on it', 1], ['away', 'Turned away', 1]].map(([k, name, bad]) => [k, data.traffic.rows?.[k] ?? name, bad]);
let drawn = '';
function drawTraffic() {
  const t = sim.tally, off = stopped();
  world.showPapers(sim.queue, Object.fromEntries(ENDS.map((k) => [k, t[k] + (k === 'forgotten' ? t.stuck : 0)])));
  $('traffic').hidden = !touched || !$('route').hidden || !$('start').hidden;
  const head = off.length ? `${capital(off.map((l) => l.name).join(' and '))} stopped` : 'Everything is running', last = sim.log[0]?.text ?? '';
  const now = JSON.stringify([head, last, t, sim.canReprocess]);
  if (now === drawn) return;
  const had = $('traffic').contains(document.activeElement) ? document.activeElement.textContent : null;
  drawn = now;
  $('traffic').querySelector('h2').textContent = head; $('traffic').querySelector('p').textContent = last && `${last}.`;
  $('traffic').querySelector('dl').replaceChildren(...ROWS.filter(([k, , bad]) => !bad || t[k]).flatMap(([k, name, bad]) => [el('dt', { textContent: name }), el('dd', { textContent: t[k], className: bad ? 'bad' : '' })]));
  $('traffic').querySelector('.row').replaceChildren(...[
    off.length && el('button', { textContent: 'Start everything', className: 'go', onclick: startAll }),
    sim.canReprocess && el('button', { textContent: data.traffic.words?.again ?? 'Send it through again', onclick: () => { sim.reprocess(); drawTraffic(); } })].filter(Boolean));
  if (had) [...$('traffic').querySelectorAll('button')].find((b) => b.textContent === had)?.focus();
}
// People you can see: owners bringing work in, and the workers when a queue feeds them.
const owners = Array.from({ length: 6 }, (_, i) => { const p = people.make(workerLook(`owner${i}`), scene); p.root.visible = false; return p; });
const depot = first('queue'), counter = first('api');
const workers = (depot && data.traffic?.workshop ? sim.jobs : []).map((_, i) => { const p = people.make(ROLES.courier, scene); p.post = { x: depot.x - 2 + i * 4, z: depot.z + 5.6 }; p.position.set(p.post.x, 0, p.post.z); p.heading = 0; p.tag = el('span', { className: 'name', textContent: `Worker ${i + 1}` }); $('names').append(p.tag); return p; });
const [dx, dz] = counter?.counter ?? first('entrance').stop, DESK = { x: dx, z: dz }, shed = workers.length ? { ...byId.get(data.traffic.workshop).door } : null;
let trafficAt = 0;
function updateTraffic(dt) {
  sim.step(dt);
  for (const paper of sim.papers) {
    if (paper.state !== 'arriving' || paper.owner !== undefined) continue;
    const who = owners.find((o) => !o.root.visible); paper.owner = who ?? null;
    if (who) { who.paper = paper; who.root.visible = true; who.carry(true); who.position.set(3 + (paper.id % 3), 0, -2); who.path = nav.path(who.position, DESK); who.back = false; }
  }
  for (const o of owners) {
    if (!o.root.visible) continue;
    if (!o.back && o.paper.state !== 'arriving') { o.back = true; o.carry(o.paper.state === 'away'); o.path = nav.path(o.position, { x: -4, z: -2 }); }
    if (o.follow(dt, 4.4)) { if (o.back) o.root.visible = false; else o.play('Hold'); }
  }
  workers.forEach((w, i) => {
    const job = sim.jobs[i];
    if (job !== w.job) { w.job = job; w.carry(Boolean(job)); w.root.visible = true; w.path = nav.path(w.position, job ? shed : w.post); }
    w.root.visible = sim.has('workers') && !(job && !w.path?.length);          // indoors while the job runs
    if (w.follow(dt, 7) && !job) { w.play('Idle'); w.heading = 0; }
  });
  if ((trafficAt -= dt) <= 0) { trafficAt = 0.25; drawTraffic(); }
}

// ---- controls ----
const keys = new Set(), look = { over: null, rise: 0,  yaw: 0, pitch: 0.36, d: 9, want: 9, lift: 0, touched: -9 };
let clock = 0, target = null;
const typing = () => document.activeElement?.tagName === 'INPUT';
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { for (const id of ['code', 'map', 'help', 'levers', 'talk', 'card']) if (!$(id).hidden) { shut(id); break; } $('hits').hidden = true; document.activeElement?.blur?.(); return; }
  if (typing() || e.metaKey || e.ctrlKey || e.altKey || !$('start').hidden) return;
  if (e.code === 'KeyE' && !e.repeat && target && $('code').hidden) { target.run(); return; }
  if (e.code === 'KeyM') { toggleMap(); return; }
  if (e.code === 'KeyN' && !e.repeat) { changeMood(light.name === 'day' ? 'dusk' : 'day'); return; }
  if (e.code === 'KeyL' && data.levers.length) { toggleLevers(); return; }
  if (e.code === 'KeyC') { const m = inside ?? nearestModule(16); if (m) showLinks(m); return; }
  if (e.key === '/') { e.preventDefault(); $('find').querySelector('input').focus(); return; }
  if (e.code.startsWith('Arrow') && document.activeElement === renderer.domElement) e.preventDefault();
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const drag = { on: false, moved: 0, x: 0, y: 0 };
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => { Object.assign(drag, { on: true, moved: 0, x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); canvas.focus({ preventScroll: true }); });
canvas.addEventListener('pointermove', (e) => {
  if (!drag.on) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY;
  if (drag.moved > 5) { look.yaw -= dx * 0.005; look.pitch = Math.min(1.35, Math.max(0.05, look.pitch + dy * 0.004)); look.touched = clock; }
});
const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
canvas.addEventListener('pointerup', (e) => {
  drag.on = false;
  if (drag.moved > 5) return;
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
  if (p && p.distanceTo(you.position) < 90) { you.path = nav.path(you.position, { x: p.x, z: p.z }); journey.auto = false; }
});
canvas.addEventListener('wheel', (e) => { e.preventDefault(); look.want = Math.min(34, Math.max(3.5, look.want * Math.exp(e.deltaY * 0.001))); }, { passive: false });

let inside = null;
const nearestModule = (max) => { let best = null, near = max; for (const m of modules) { const d = Math.hypot(Math.max(0, Math.abs(you.position.x - m.x) - m.w / 2), Math.max(0, Math.abs(you.position.z - m.z) - m.d / 2)); if (d < near) { near = d; best = m; } } return best; };

function movePlayer(dt) {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0), s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const turn = (keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0);
  if (turn) { look.yaw += turn * dt * 1.9; look.touched = clock; }
  const p = you.position;
  if (f || s) {
    you.path = null; journey.auto = false; look.over = null;
    const a = look.yaw, x = -Math.sin(a) * f + Math.cos(a) * s, z = -Math.cos(a) * f - Math.sin(a) * s, l = Math.hypot(x, z);
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 14 : 5.6;
    you.speed += (speed - you.speed) * Math.min(1, dt * 9);
    p.x += (x / l) * you.speed * dt; p.z += (z / l) * you.speed * dt; you.heading = Math.atan2(x, z);
    nav.collide(p); you.play('Run', you.speed);
    if (!$('talk').hidden && talkingTo && journey.state !== 'talk' && dist(p, talkingTo.position) > 6) shut('talk');
    return;
  }
  you.speed = 0;
  for (const c of [courier, ...cast]) {          // keep an arm's length from people
    const d = dist(p, c.position);
    if (c.root.visible && d < 1.9 && !(journey.auto && journey.state === 'walk' && courier.path?.length)) { const x = d > 0.05 ? (p.x - c.position.x) / d : 0, z = d > 0.05 ? (p.z - c.position.z) / d : 1; p.x += x * dt * 2.4; p.z += z * dt * 2.4; nav.collide(p); }
  }
  if (journey.auto && courier.root.visible && journey.state === 'walk') {
    const gap = dist(p, courier.position);
    if (gap > 2.7) { if ((you.replan = (you.replan ?? 0) - dt) <= 0 || !you.path?.length) { you.path = nav.path(p, courier.position); you.replan = 0.35; } you.follow(dt, gap > 7 ? 9 : 6.4); easeBehind(dt); return; }
    you.path = null;
  } else if (you.path?.length) { you.follow(dt, 6.4); easeBehind(dt); return; }
  you.play('Idle');
  if (talkingTo) { you.face(talkingTo.position.x, talkingTo.position.z); easeYaw(Math.atan2(p.x - talkingTo.position.x, p.z - talkingTo.position.z) + 0.55, dt * 0.8); }
}
function easeYaw(to, dt) { if (clock - look.touched < 2.5) return; const d = Math.atan2(Math.sin(to - look.yaw), Math.cos(to - look.yaw)); look.yaw += d * Math.min(1, dt * 2.2); }
const easeBehind = (dt) => easeYaw(you.heading + Math.PI, dt);

const eye = new THREE.Vector3(), aim2 = new THREE.Vector3(), aim = new THREE.Vector3(1, 1.5, -5);
function clearDistance(from, dir, max) {
  let best = max;
  const ci = Math.floor(from.x / 8), cj = Math.floor(from.z / 8), reach = Math.ceil(max / 8);
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) for (const b of nav.near.get(`${ci + i},${cj + j}`) ?? []) {
    if (b.owner === inside && inside) continue;
    if (b.height < 3) continue;
    let near = 0, far = best;
    for (const [o, d, lo, hi] of [[from.x, dir.x, b.x0 - 0.3, b.x1 + 0.3], [from.y, dir.y, 0, b.height + 0.4], [from.z, dir.z, b.z0 - 0.3, b.z1 + 0.3]]) {
      if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) { near = 1; far = 0; break; } continue; }
      const t0 = (lo - o) / d, t1 = (hi - o) / d;
      near = Math.max(near, Math.min(t0, t1)); far = Math.min(far, Math.max(t0, t1));
    }
    if (near < far && near > 0) best = Math.min(best, near);
  }
  return best;
}
function moveCamera(dt) {
  look.lift += ((inside ? 1 : 0) - look.lift) * Math.min(1, dt * 4);
  const pitch = look.pitch + (Math.max(look.pitch, 0.98) - look.pitch) * look.lift;
  aim.lerp(eye.set(you.position.x, 1.55, you.position.z), Math.min(1, dt * 12));
  if (aim.distanceTo(eye) > 12) aim.copy(eye);
  const dir = new THREE.Vector3(Math.sin(look.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(look.yaw) * Math.cos(pitch));
  const want = Math.max(1.5, clearDistance(aim, dir, look.want) - 0.25);
  look.d += (want - look.d) * Math.min(1, dt * (want < look.d ? 18 : 3.5));
  camera.position.copy(aim).addScaledVector(dir, look.d);
  // Showing connections lifts the view until you walk again.
  look.rise += ((look.over ? 1 : 0) - look.rise) * Math.min(1, dt * 2.6);
  if (look.over) look.from = look.over;
  if (look.rise > 0.002 && look.from) {
    const m = look.from, ends = [m, ...[...m.in, ...m.out].map((id) => byId.get(id))], mid = ends.reduce((s, e) => [s[0] + e.x / ends.length, s[1] + e.z / ends.length], [0, 0]);
    const wide = Math.min(170, 34 + Math.max(...ends.map((e) => Math.hypot(e.x - mid[0], e.z - mid[1]))) * 0.9), right = new THREE.Vector3(Math.cos(look.yaw), 0, -Math.sin(look.yaw));
    const focus = new THREE.Vector3(mid[0], 0, mid[1]).addScaledVector(right, $('card').hidden ? 0 : wide * 0.24);
    camera.position.lerp(new THREE.Vector3(focus.x + Math.sin(look.yaw) * wide * 0.75, wide * 0.95, focus.z + Math.cos(look.yaw) * wide * 0.75), look.rise);
    aim2.copy(aim).lerp(focus, look.rise); camera.lookAt(aim2);
  } else camera.lookAt(aim);
  light.follow(you.position.x, you.position.z - 14); light.near(world.lamps, you.position, inside);
}

// ---- the crowd ----
let crowdAt = -1;
function updateCrowd(dt) {
  if (clock - crowdAt > 0.5) {
    crowdAt = clock;
    const near = modules.map((m) => [dist(m.door, you.position), m]).filter(([d]) => d < 48).sort((a, b) => a[0] - b[0]).slice(0, keepers.length).map(([, m]) => m);
    for (const k of keepers) if (k.module && !near.includes(k.module)) { k.module = null; k.root.visible = false; }
    for (const m of near) {
      if (keepers.some((k) => k.module === m)) continue;
      const k = keepers.find((q) => !q.module);
      k.module = m; k.dress(workerLook(m.id)); k.root.visible = true;
      k.position.set(m.x + Math.min(2.2, m.w / 2 - 0.4), 0, m.z + m.d / 2 + 0.95); k.heading = k.home = 0; k.root.rotation.y = 0;
    }
  }
  for (const k of keepers) { if (!k.module) continue; const d = dist(k.position, you.position); if (d < 5) k.face(you.position.x, you.position.z); else k.heading = k.home; k.play(talkingTo === k ? 'Talk' : 'Idle'); }
  if (inside !== updateCrowd.room) {
    updateCrowd.room = inside;
    const spots = inside ? inside.benches.filter((_, i) => i % 3 === 1) : [];
    hands.forEach((h, i) => { const b = spots[i]; h.root.visible = Boolean(b); if (!b) return; h.dress(workerLook(inside.id + i)); h.position.set(b.x + Math.sin(b.r) * 0.62, 0, b.z + Math.cos(b.r) * 0.62); h.heading = b.r + Math.PI; h.root.rotation.y = h.heading; h.play('Work'); });
  }
  for (const r of runners) {
    if (r.path?.length && dist(r.position, you.position) < 120) { r.follow(dt, 2.4); continue; }
    if ((r.rest = (r.rest ?? Math.random() * 2) - dt) > 0) { if (r.root.visible) r.play('Hold'); continue; }
    r.rest = 1.5 + Math.random() * 3;
    const from = modules.filter((m) => m.out.length && dist(m.door, you.position) < 75);      // real imports near you
    if (!from.length) { r.root.visible = false; continue; }
    const a = from[Math.floor(Math.random() * from.length)], ends = a.out.map((id) => byId.get(id)).filter((b) => dist(a.door, b.door) < 130);
    if (!ends.length) continue;
    const b = ends[Math.floor(Math.random() * ends.length)], path = nav.path(a.door, b.door);
    if (!path) continue;
    if (!r.root.visible || dist(r.position, you.position) > 60) { r.position.set(a.door.x, 0, a.door.z); r.root.visible = true; r.path = path; } else r.path = nav.path(r.position, b.door);
    r.trip = [a, b];
  }
  for (const c of cast) { const d = dist(c.position, you.position); if (d < 7) c.face(you.position.x, you.position.z); else c.heading = c.home; c.play(talkingTo === c ? 'Talk' : d < 9 && d > 6 ? 'Wave' : 'Idle'); }
  for (const p of people.all) {
    const far = p !== you && dist(p.position, you.position) > 95;
    if (p.far !== far) { p.far = far; p.root.children.forEach((c) => { c.visible = !far; }); }
    if (!far && p.root.visible) p.update(dt);
  }
}

function findTarget() {
  const p = you.position, options = [];
  const add = (d, reach, text, run, at) => { if (d < reach) options.push({ score: d / reach, text, run, at }); };
  if (journey.state === 'paused' && courier.root.visible) add(dist(p, courier.position), 6, `Carry on with the ${journey.story.guide.name.toLowerCase()}`, tellStop, courier.position);
  for (const l of world.levers) add(dist(p, l.position), 2.7, `${sim.up[l.id] ? 'Stop' : 'Start'} ${l.name}`, () => pull(l), l.position);
  for (const c of cast) add(dist(p, c.position), 4.4, `Talk to the ${c.info.name.toLowerCase()}`, () => askCast(c), c.position);
  if (inside) { for (const b of inside.benches) add(dist(p, b), 1.9, b.fn.o ? `${b.fn.o}.${b.fn.n}` : b.fn.n, () => askBench(inside, b), b); } else for (const k of keepers) if (k.module) add(dist(p, k.position), 3, `Ask about ${k.module.name}`, () => askKeeper(k.module, k), k.position);
  for (const r of runners) if (r.trip && r.root.visible) add(dist(p, r.position), 2.2, 'Ask where they are going', () => talk({ who: 'Runner', of: 'an import, on foot', person: r, text: `${r.trip[0].name} uses ${r.trip[1].name}, so I go between them all day.`, options: [[`About ${r.trip[1].name}`, () => { shut('talk'); showModule(r.trip[1]); }, true], ['Goodbye', () => shut('talk')]] }), r.position);
  options.sort((a, b) => a.score - b.score);
  target = $('talk').hidden && $('map').hidden && $('help').hidden && $('levers').hidden && $('code').hidden && $('start').hidden ? options[0] ?? null : null;
}

const v = new THREE.Vector3();
function place(tag, at, y) {
  v.set(at.x, y, at.z).project(camera);
  const show = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
  tag.hidden = !show;
  if (show) tag.style.transform = `translate(${((v.x + 1) / 2) * innerWidth}px,${((1 - v.y) / 2) * innerHeight}px) translate(-50%,-100%)`;
}
let shownPrompt = '';
function updateLabels() {
  for (const c of [...cast, courier, ...workers]) { const d = dist(c.position, you.position); if (c.root.visible && d < 34 && $('start').hidden && look.rise < 0.3 && target?.at !== c.position) place(c.tag, c.position, 2.35); else c.tag.hidden = true; }
  if (target && look.rise < 0.3) {
    if (shownPrompt !== target.text) { shownPrompt = target.text; $('prompt').replaceChildren(el('kbd', { textContent: 'E' }), target.text); }
    place($('prompt'), target.at, target.at.fn ? 1.75 : 2.4);
  } else $('prompt').hidden = true;
}
const about = (p) => p.about || data.landmarks.filter((l) => l.z < p.z0 && l.z > p.z1).map((l) => l.of).join(', ');
const PLACE_NAMES = Object.fromEntries([...data.landmarks.map((l) => [l.id, [l.title, l.of]]), ...data.plazas.map((p) => [`square ${p.id}`, [p.name, about(p)]])]), quay = first('entrance').id, gate = first('login')?.id;
let shownWhere = '';
function updateWhere() {
  const { x, z } = you.position; let a, b;
  if (inside) { a = inside.name; b = `${districtOf.get(inside.district).label}. ${num(inside.lines)} lines${inside.benches.length < inside.fns.length ? `, ${inside.benches.length} of ${inside.fns.length} functions and types on show` : ''}`; } else if (z > -22) [a, b] = PLACE_NAMES[quay]; else if (gate && z > -31) [a, b] = PLACE_NAMES[gate]; else {
    const d = data.districts.find((q) => x > q.x0 && x < q.x1 && z < q.z0 && z > q.z1), s = data.plazas.find((q) => z < q.z0 && z > q.z1);
    if (d) { a = d.label; b = `${d.modules.length} ${d.modules.length === 1 ? 'module' : 'modules'} in ${d.id.split('/')[0]}`; } else if (s) [a, b] = PLACE_NAMES[`square ${s.id}`]; else { a = 'The avenue'; b = 'Districts on both sides'; }
  }
  if (a + b !== shownWhere) { shownWhere = a + b; $('where').querySelector('b').textContent = a; $('where').querySelector('span').textContent = b; }
}

// ---- search and map ----
const input = $('find').querySelector('input');
const index = modules.flatMap((m) => [{ text: m.name, sub: districtOf.get(m.district).label, m, rank: 0 }, ...m.fns.map((f) => ({ text: f.o ? `${f.o}.${f.n}` : f.n, sub: m.id, m, f, rank: 1 }))]);
function search() {
  const q = input.value.trim().toLowerCase().replaceAll(' ', '_');
  const found = q.length < 2 ? [] : index.filter((i) => i.text.toLowerCase().includes(q)).sort((a, b) => a.rank - b.rank || a.text.length - b.text.length).slice(0, 8);
  $('hits').replaceChildren(...found.map((h) => el('button', { onclick: () => { $('hits').hidden = true; input.value = ''; input.blur(); travel(h.m); if (h.f) showCode({ module: h.m.id, a: h.f.a, b: h.f.b }); else showModule(h.m); } }, h.text, el('small', { textContent: h.sub }))));
  $('hits').hidden = !found.length;
}
input.oninput = search;
input.onkeydown = (e) => { if (e.key === 'Enter') $('hits').querySelector('button')?.click(); };

const map = $('map').querySelector('canvas'), mg = map.getContext('2d'), scale = Math.min(map.width / (62 - data.north), 4.4), full = map.width;
map.width = Math.round((62 - data.north) * scale); $('map').style.maxWidth = `${(1192 * map.width) / full}px`;   // a short city gets a narrower map
const mx = (z) => (-z + 4) * scale, my = (x) => map.height / 2 + x * scale;
function drawMap(hover) {
  mg.fillStyle = '#dde6f2'; mg.fillRect(0, 0, map.width, map.height);
  mg.fillStyle = '#f7f9fd'; mg.fillRect(0, my(-7), map.width, 14 * scale);
  mg.fillStyle = '#2f9fc0'; mg.fillRect(0, 0, mx(0), map.height);
  for (const d of data.districts) { mg.fillStyle = '#c9d7ea'; mg.fillRect(mx(d.z0), my(d.x0), (d.z0 - d.z1) * scale, (d.x1 - d.x0) * scale); }
  for (const m of modules) { mg.fillStyle = m === hover ? '#ff2e5f' : m.churn > 9 ? '#0a377d' : '#6f8ab3'; mg.fillRect(mx(m.z + m.d / 2), my(m.x - m.w / 2), m.d * scale, m.w * scale); }
  const shown = data.landmarks.filter((l) => l.map);
  for (const { x, z, map: { size } } of shown) { mg.fillStyle = '#46c3d7'; mg.beginPath(); mg.arc(mx(z), my(x), size * scale, 0, 7); mg.fill(); }
  mg.fillStyle = '#0a377d'; mg.font = '500 24px Ubuntu, sans-serif'; mg.textBaseline = 'middle';
  for (const d of data.districts) {                // names lean out from each district's outer edge
    const west = d.side === 'west';
    mg.save(); mg.translate(mx((d.z0 + d.z1) / 2), my(west ? d.x0 : d.x1) + (west ? -12 : 12)); mg.rotate(west ? -0.7 : 0.7); mg.textAlign = 'left'; mg.fillText(d.label, 0, 0); mg.restore();
  }
  mg.textAlign = 'center'; mg.font = '700 23px Ubuntu, sans-serif';
  for (const { x, z, map: { text, dy } } of shown) mg.fillText(text, mx(z), my(x) + dy);
  const dot = (p, c) => { mg.fillStyle = '#fff'; mg.beginPath(); mg.arc(mx(p.z), my(p.x), 17, 0, 7); mg.fill(); mg.fillStyle = c; mg.beginPath(); mg.arc(mx(p.z), my(p.x), 12, 0, 7); mg.fill(); };
  if (courier.root.visible) dot(courier.position, '#f2bd4e'); dot(you.position, '#ff2e5f');
}
function toggleLevers() { if ($('levers').hidden) { ['map', 'help', 'talk', 'card'].forEach((id) => { $(id).hidden = true; }); talkingTo = null; drawLevers(); open('levers'); $('levers').querySelector('li button').focus(); } else shut('levers'); }
function toggleMap() { if ($('map').hidden) { drawMap(); $('mapname').textContent = 'The harbour is on the left. You are the red dot.'; open('map'); } else shut('map'); }
function atMap(e) {
  const b = map.getBoundingClientRect(), z = -(((e.clientX - b.left) / b.width) * map.width) / scale + 4, x = (((e.clientY - b.top) / b.height) * map.height - map.height / 2) / scale;
  const m = modules.find((q) => Math.abs(q.x - x) < q.w / 2 + 0.6 && Math.abs(q.z - z) < q.d / 2 + 0.6);
  if (m) return { m, name: `${m.name}, ${districtOf.get(m.district).label}`, to: m };
  return { name: data.landmarks.find((l) => Math.hypot(l.x - x, l.z - z) < 16)?.of ?? '', to: { x, z } };
}
map.onpointermove = (e) => { const h = atMap(e); drawMap(h.m); $('mapname').textContent = h.name || 'Open ground'; };
map.onclick = (e) => { const { to } = atMap(e); const open_ = to.door ? to : nav.centre(nav.open(to.x, to.z)); shut('map'); travel(open_); };

// ---- start ----
$('bMap').onclick = toggleMap; $('bLevers').onclick = toggleLevers;
$('bHelp').onclick = () => ($('help').hidden ? open('help') : shut('help'));
for (const box of document.querySelectorAll('.stories')) box.prepend(...data.stories.map((s, i) => el('button', { textContent: s.button, className: i || box.closest('#help') ? '' : 'go', onclick: () => startJourney(s) })));
if (!data.stories.length) $('bFree').className = 'go';
$('bLevers').hidden = $('leverHelp').hidden = $('leverKey').hidden = !data.levers.length;
document.title = `${data.title} city`; $('start').querySelector('h1').textContent = `Walk through ${data.title}`;
if (data.traffic) $('traffic').ariaLabel = `${data.traffic.many} in the city`; else $('invented').remove();
$('others').replaceChildren(...cities.filter((c) => c.id !== data.id).flatMap((c, i) => [i ? ', ' : 'Other cities: ', el('a', { href: `?city=${encodeURIComponent(c.id)}`, textContent: c.title })]));
$('bFree').onclick = () => { shut('start'); open('help'); };
$('intro').textContent = `Every building is one of ${modules.length} modules, drawn from the code. ${data.invite || 'Wander about and ask the people who work here.'}`;
$('commit').textContent = `Built from ${data.commit ? `commit ${data.commit}${data.edited ? ' with uncommitted changes' : ''}` : 'files outside version control'}: ${num(modules.reduce((s, m) => s + m.lines, 0))} lines, ${num(modules.reduce((s, m) => s + m.out.length, 0))} imports between modules.`;

// ---- time of day ----
const recall = (key) => { try { return localStorage.getItem(key); } catch { return null; } };        // private windows may refuse
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* it only lasts for this visit */ } };
const press = (kind, value) => { for (const b of document.querySelectorAll(`[data-${kind}]`)) b.setAttribute('aria-pressed', b.dataset[kind] === value); };
function setMood(name) { light.set(name); world.setNight(MOODS[name].night); press('light', name); $('bLight').textContent = name === 'day' ? 'Dusk' : 'Day'; }
function changeMood(name) {
  if (name === light.name) return;
  remember('light', name); $('fade').style.opacity = 1;
  setTimeout(() => { setMood(name); $('fade').style.opacity = 0; }, 260);
}
function setQuality(name) { light.quality(name === 'best'); press('quality', name); }
$('bLight').onclick = () => changeMood(light.name === 'day' ? 'dusk' : 'day');
for (const b of document.querySelectorAll('[data-light]')) b.onclick = () => changeMood(b.dataset.light);
for (const b of document.querySelectorAll('[data-quality]')) b.onclick = () => { pace.done = true; $('slow').hidden = true; remember('quality', b.dataset.quality); setQuality(b.dataset.quality); };
// If the first seconds are slow and nobody has chosen, draw less.
const pace = { done: Boolean(recall('quality')), frames: 0, time: 0, skip: 45 };
function watchPace(ms) {
  if (pace.done || document.hidden || ms > 400) return;
  if (pace.skip > 0) { pace.skip -= 1; return; }
  pace.frames += 1; pace.time += ms;
  if (pace.time < 4000) return;
  if (pace.time / pace.frames > 30) { setQuality('faster'); $('slow').hidden = false; pace.done = true; }
  else if (!$('start').hidden) { pace.time = pace.frames = 0; } else pace.done = true;
}
setMood(MOODS[new URLSearchParams(location.search).get('light')] ? new URLSearchParams(location.search).get('light') : MOODS[recall('light')] ? recall('light') : 'day');
setQuality(recall('quality') === 'faster' ? 'faster' : 'best');

function size() { light.size(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', size); size();

function step(dt) {
  clock += dt;
  movePlayer(dt); updateJourney(dt);
  const p = you.position;
  inside = modules.find((m) => Math.abs(p.x - m.x) < m.w / 2 - 0.05 && Math.abs(p.z - m.z) < m.d / 2 - 0.05) ?? null;
  world.openRoof(inside);
  updateTraffic(dt); updateCrowd(dt); findTarget(); world.tick(clock, dt);
  if (trail && dist(p, trail.to) < 3) trailTo(null);
  for (const b of [...beams]) { b.t += dt / 3.2; b.curve.getPoint(Math.min(1, b.t), b.mesh.position); if (b.t >= 1) { scene.remove(b.mesh); beams.splice(beams.indexOf(b), 1); } }
  moveCamera(dt); updateLabels(); updateWhere();
  if (!$('start').hidden) {                      // the view from the sea, before you land
    const a = 0.5 + 0.06 * Math.sin(clock * 0.13);
    camera.position.set(-12 + 120 * Math.sin(a), 50, -40 + 120 * Math.cos(a)); camera.lookAt(-34, 6, -96);
    light.follow(0, -50);
  }
}
let last = performance.now();
renderer.setAnimationLoop((now) => { const dt = Math.min(0.05, Math.max(0, now - last) / 1000), then = last; last = now; watchPace(now - then); step(dt); light.render(dt, world.surfaces); });
window.city = { sim, pull, startAll, leverOf, toggleLevers, owners, workers, you, courier, journey, look, modules, byId, nav, renderer, scene, camera, step, travel, showModule, showLinks, startJourney, nextStop, data, placeOf, get inside() { return inside; }, get target() { return target; }, light, surfaces: world.surfaces, setMood, setQuality, render: () => light.render(0, world.surfaces) };   // for the browser test
$('load').remove(); $('tools').hidden = $('where').hidden = $('start').hidden = false; $('start').querySelector('button').focus();
