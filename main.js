import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildWorld, connections, flow } from './world.js';
import { buildTemple, sort } from './temple.js';
import { TempleMap } from './temple-map.js';
import { areasOf } from './areas.js';
import { BOARD, buildCircuit, neon } from './circuit.js';
import { ROLES, workerLook } from './looks.js';
import { People } from './people.js';
import { NARRATOR, Voices, voiceOf } from './voices.js';
import { Light } from './light.js';
import { Mule, Robots } from './robots.js';
import { portrait } from './faces.js';
import { ENDS, Sim } from './sim.js';
import { JOB, Jobs, WHO, nameOf } from './jobs.js';
import { Replay } from './replay.js';
import { ask, briefing, placesIn, subjectOf } from './asking.js';
import { MODEL, makeClaude } from './companion.js';
import { Ride } from './ride.js';
import { hoverboard } from './board.js';
import { SkyNames } from './sky.js';
import { firstSteps, pieces, Progress } from './steps.js';
import { Paths } from './paths.js';
import { CHANGE, Changes, SUMMARY, rowsOf } from './changes.js';
import { choosePull, TINT, Works } from './works.js';
import { openPlans, Planned } from './planning.js';
import { Plan } from './plans.js';
import { openTimeline, TimeBar } from './timebar.js';
import { colourOf as hueOf } from './company.js';
import { atDoor } from './nav.js';
import { Mirror } from './mirror.js';
import { Together } from './together.js';
import { Elders } from './elders.js';
import { Donkey, MODEL as DONKEY, loadOf } from './donkey.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const num = (n) => n.toLocaleString('en-GB');
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const loader = new GLTFLoader();
const wantedChange = new URLSearchParams(location.search).get('change'), wantedTime = new URLSearchParams(location.search).get('time'), past = wantedTime !== null && !wantedChange;
// The same code can stand as a city, as a temple, or as a circuit board on the city's own plots.
const TEMPLE = 'temple', CIRCUIT = 'circuit', wantedWorld = new URLSearchParams(location.search).get('world'), circuit = wantedWorld === CIRCUIT;
let cities, home, data, kit, cast3d, colliders, clawd, parts;
try {
  cities = await fetch('data/cities.json').then((r) => { if (!r.ok) throw new Error('None has been read yet. Run extract.py with a project folder.'); return r.json(); });
  const wanted = new URLSearchParams(location.search).get('city') ?? cities[0].id;
  if (!cities.some((c) => c.id === wanted)) throw new Error(`There is no city called ${wanted}. Try ${cities.map((c) => c.id).join(' or ')}.`);
  if (wantedChange && !/^\w[\w.-]*$/.test(wantedChange)) throw new Error('There is no such change.');
  home = `data/${wanted}${wantedChange ? `/changes/${wantedChange}` : past ? '/timeline' : ''}`;
  [data, colliders, kit, cast3d, clawd, parts] = await Promise.all([
    fetch(`${home}/world.json`).then((r) => { if (!r.ok) throw new Error(`${home}/world.json is missing. Run ${wantedChange ? (wantedChange.startsWith('plan-') ? 'plan.py' : 'compare.py') : past ? 'timeline.py' : 'extract.py'} again.`); return r.json(); }),
    fetch('assets/colliders.json').then((r) => r.json()), loader.loadAsync('assets/kit.glb').then((g) => g.scene), circuit ? null : loader.loadAsync('assets/people.glb'),
    loader.loadAsync(MODEL).then((g) => g.scene, () => null),                // only some people have it
    circuit ? fetch('assets/parts.json').then((r) => r.json()) : null, document.fonts.load('500 34px Ubuntu'), document.fonts.load('700 44px Ubuntu'),
  ]);
  // Nobody in the past or in a change has lived through it yet, so the elders only live in the city of today.
  data.elders = wantedChange || past ? [] : await fetch(`${home}/elders.json`).then((r) => (r.ok ? r.json() : null)).then((told) => told?.elders ?? [], () => []);
} catch (error) { $('load').textContent = `The city could not be built. ${error.message}`; throw error; }

// ---- stage ----
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.domElement.tabIndex = 0;
renderer.domElement.setAttribute('aria-label', 'The city. Use W, A, S and D to walk and E to talk or read.');
$('view').append(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, 1, 0.3, 4000);
const light = new Light(renderer, scene, camera, circuit ? BOARD : undefined), calm = matchMedia('(prefers-reduced-motion: reduce)');

// What compares versions is not drawn in the temple so far.
const noTemple = data.change || past ? 'versions' : sort(data.modules).why;
const temple = wantedWorld === TEMPLE && !noTemple, world = temple ? buildTemple(scene, data) : circuit ? buildCircuit(scene, data, kit, parts, { camera, calm }) : buildWorld(scene, data, kit, colliders), groundAt = world.ground ?? (() => 0);
const { nav, modules } = world;
const byId = new Map(modules.map((m) => [m.id, m]));
const districtOf = new Map(data.districts.map((d) => [d.id, d]));
const markOf = new Map(data.landmarks.map((l) => [l.id, l])), first = (kind) => data.landmarks.find((l) => l.kind === kind);
const people = circuit ? new Robots() : new People(cast3d);                        // on the circuit board, everyone is a robot
people.camera = camera;
let changes = null;                                                   // what a pull request changes, or the merge that the timeline is at
const jobs = new Jobs(data); if (data.change) changes = new (data.change.plan ? Plan : Changes)(data, jobs);
if (data.change && !data.change.plan) listen();
/** What people say in a pull request is written while you look round it, which can take minutes, so ask for it now and then during the first half hour. */
async function listen(built = null) {
  for (let n = 0; n < 40; n++) {
    const r = await fetch(`${home}/world.json`, { method: n ? 'HEAD' : 'GET' }).catch(() => null), now = r?.ok ? r.headers.get('last-modified') : null;
    if (now && now !== built) { const world = n ? await fetch(`${home}/world.json`).then((q) => (q.ok ? q.json() : null)).catch(() => null) : await r.json().catch(() => null); if (world?.change.head === data.change.head) { built = now; jobs.hear(world.modules); } }
    await new Promise((done) => { setTimeout(done, Math.min(60, 15 + 3 * n) * 1000); });
  }
}
const colourOf = (m) => jobs.ward(m.id).color;

// ---- people ----
const you = people.make(ROLES.you, scene);
you.position.set(world.start?.x ?? 1, 0, world.start?.z ?? -5); you.heading = Math.PI;
const cast = data.cast.map((c) => {
  const p = people.make(ROLES[c.role] ?? workerLook(c.id, jobs.boroughs.get(c.borough).color), scene);
  p.position.set(c.at[0], 0, c.at[1]); p.heading = c.turn ?? 0;
  p.root.rotation.y = p.heading; p.home = p.heading;
  nav.stand(...c.at);
  p.info = c; p.tag = el('span', { className: 'name', textContent: `${c.name} (${c.of})` }); $('names').append(p.tag);
  return p;
});
const courier = people.make(ROLES.courier, scene);
courier.carry(true); courier.root.visible = false;
courier.tag = el('span', { className: 'name', textContent: '' }); $('names').append(courier.tag);
const keepers = Array.from({ length: 11 }, () => { const p = people.make(workerLook('x'), scene); p.root.visible = false; return p; });
const hands = Array.from({ length: 6 }, () => { const p = people.make(workerLook('y'), scene); p.root.visible = false; return p; });
const runners = Array.from({ length: 9 }, (_, i) => { const p = people.make({ ...ROLES.courier, ...workerLook(`runner${i}`), wear: ROLES.courier.wear, parts: ['courier__kit'], hat: ROLES.courier.hat }, scene); p.carry(true); p.root.visible = false; return p; });

const claude = makeClaude(people, scene, clawd);
claude.position.set(you.position.x + 1.4, 0, you.position.z); claude.root.visible = false;
claude.tag = el('span', { className: 'name', textContent: 'Claude Agent (Q to ask)' }); $('names').append(claude.tag);

const ride = new Ride(scene, world.tall, world.air ?? { x0: -112, x1: 112, z0: data.north - 6, z1: 44 }, calm, groundAt, circuit ? hoverboard : null);

// ---- panels ----
const open = (id) => { $('menu').hidden = id !== 'menu'; $(id).hidden = false; };          // the menu makes way for whatever is opened
const shut = (id) => { $(id).hidden = true; if (id === 'talk') { if (shown) clearLinks(); question?.abort(); talkingTo = topic = null; if (journey.state === 'talk') journey.state = 'paused'; } if (id === 'card') { clearLinks(); } renderer.domElement.focus({ preventScroll: true }); };
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => shut(b.dataset.close); });

const sources = new Map();
async function showCode(at) {
  if (at.diff) { await showDifference(at); return; }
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

/** What a pull request changes in a file, or in one function of it. */
async function showDifference(at) {
  if (!sources.has(at.diff)) sources.set(at.diff, fetch(`${home}/diff/${at.diff}`).then((r) => r.json()));
  const { rows, more } = await sources.get(at.diff), line = at.a ?? rows.find(([sign]) => sign === '+')?.[2] ?? 1, shown = rowsOf(rows, at), cells = (n) => el('i', { textContent: n ?? '' });
  $('code').querySelector('b').textContent = `${at.path}: what changes`;
  $('code').querySelector('pre').replaceChildren(...shown.map(([sign, old, now, text]) => (sign === '@' ? el('div', { className: 'skipped', textContent: `Line ${now}` }) : el('div', { className: { '+': 'in', '-': 'out' }[sign] ?? '' }, cells(old), cells(now), `${sign} ${text}`))),
    ...(more && at.a === undefined ? [el('div', { textContent: `and ${num(more)} more lines` })] : []), ...(shown.length ? [] : [el('div', { textContent: '  There are no lines to show. The file may be empty, only renamed, or not text.' })]));
  $('copy').textContent = 'Copy path';
  $('copy').onclick = async () => { await navigator.clipboard.writeText(`${at.path}:${line}`); $('copy').textContent = 'Copied'; };
  open('code'); $('code').querySelector('pre').scrollTop = 0; $('code').querySelector('pre').focus();
}

const voices = new Voices(`data/${data.id}`);                         // a pull request's lines are recorded with those of its city
let talkingTo = null;
let topic = null;                                                     // what the open conversation is about, as { ref, said }
function talk({ who, of, title, text, options, person, voice, groups = [], form = null, about = null, note = '', below = null, wide = false, above = false }) {
  question?.abort(); talkingTo = person ?? null; topic = about;
  if (person && !above) { if (shot.who !== person || !person.near) { shot.who?.close(false); shot.who = person; shot.side = null; person.close(true); person.gazeFrom(shot.head); shot.fresh = shot.at < 0.01; } }        // a keeper may have been dressed as someone else since, which puts the face away
  const heard = voices.say(voice, text, () => person?.say(text, voices)); person?.say(text, heard ? voices : null);
  $('talk').replaceChildren(
    el('div', { className: 'who' }, el('b', { textContent: who }), el('span', { textContent: of ?? '' }), ...(voice && voices.lines ? [el('button', { className: 'hush', textContent: voices.on ? 'Mute' : 'Unmute', onclick: () => chooseSound(!voices.on) })] : [])), ...(title ? [el('h2', { textContent: title })] : []),
    el('p', { textContent: text }), ...(note ? [el('p', { className: 'note', textContent: note })] : []), ...(below ? [below] : []), ...(form ? [form] : []), ...(groups.length ? [el('div', { className: 'groups' }, ...groups.map(drawGroup))] : []),
    el('div', { className: 'options' }, ...options.filter(Boolean).map(([name, run, go, kind]) => el('button', { textContent: name, className: kind ?? (go ? 'go' : ''), onclick: run }))));
  $('talk').classList.toggle('wide', (wide || groups.length > 0) && !above); $('talk').classList.toggle('aside', above); $('talk').scrollTop = 0;
  open('talk'); ($('talk').querySelector('.go') ?? $('talk').querySelector('.options button')).focus({ preventScroll: true });
  form?.querySelector('input').focus({ preventScroll: true });
}
/** Colleagues, each a button that takes you to them. */
function drawGroup({ title, people: known, more, all }) {
  return el('section', {}, el('h3', { textContent: title }), ...known.map((p) => el('div', { className: 'mate' },
    el('button', { onclick: () => meet(p.ref) }, el('b', { textContent: p.name }), p.at ? ` ${p.at}` : '', ...(p.why ? [el('small', { textContent: p.why })] : [])),
    ...(p.code ? [el('button', { className: 'proof', textContent: p.code.diff ? 'Change' : 'Code', ariaLabel: p.code.diff ? `What changes in ${p.name}` : `The code that joins you to ${p.name}`, onclick: () => showCode(p.code) })] : []))),
  ...(more ? [all ? el('button', { className: 'more', textContent: `See the other ${more}`, onclick: () => { shut('talk'); showModule(byId.get(all)); } }) : el('p', { className: 'more', textContent: `and ${more} more` })] : []));
}
/** Anyone can be asked what they are responsible for and who they work with. The answers come from jobs.js. */
let cameFrom = null;
function converse(ref, person = null, q = changes?.begins(ref) ?? JOB) {
  const { who, of } = jobs.who(ref), a = q === changes?.begins(ref) ? changes.ask(ref) : jobs.ask(ref, q), all = changes ? changes.questions(ref, jobs.questions(ref)) : jobs.questions(ref), m = ref.kind === 'module' || ref.kind === 'fn' ? byId.get(ref.id) : null, back = cameFrom && same(cameFrom.to, ref) ? cameFrom.from : null;
  asked = ref; if (person) did('talk');
  const seen = q === WHO && overview(ref, person, a.groups); if (!seen && shown) clearLinks();
  const about = { ref, person, said: { q: a.q, text: a.text } };
  talk({ who, about, above: Boolean(seen), of: person || ref.kind !== 'fn' ? of : `${of}. Not at the bench, but there is a note`, person, voice: person && voiceOf(ref, jobs, person.look), title: a.q, text: a.text, note: a.note, groups: a.groups, options: [
    changes && works && ref.kind === 'module' && works.at >= 0 && changes.stops[works.at] === ref.id && works.at < changes.stops.length - 1 && ['Next stop', () => works.next(), true],
    ...all.filter((o) => o !== q).map((o) => [o, () => converse(ref, person, o)]),
    a.code && [a.code.diff ? 'Show me the change' : 'Show me the code', () => showCode(a.code)], m && ['About this unit', () => { shut('talk'); showModule(m); }], ['Ask Claude', () => askClaude(about)],
    ref.kind === 'guide' && ['Back to the story', tellStop, true], back && [`Back to ${jobs.who(back).who}`, () => meet(back)], ['Goodbye', () => shut('talk')]] });
}
let asked = null;

// ---- Claude, who looks in the code when nobody here can say more ----
let question = null, session = null;                                 // the question being answered, and the conversation it belongs to
/** What you are standing in: a building, a district, or else the city. */
function around() {
  if (inside) return { kind: 'module', id: inside.id };
  if (temple) return { kind: 'city' };                               // districts are only laid out in the city
  const { x, z } = you.position, d = data.districts.find((q) => x > q.x0 && x < q.x1 && z < q.z0 && z > q.z1);
  return d ? { kind: 'district', id: d.id } : { kind: 'city' };
}
const showClaude = (on) => { claude.away = !on; remember('claude', on ? 'here' : 'away'); };
/** The panel for asking. With `last`, it shows what was just answered and leaves room for the next question. */
function askClaude(about = topic ?? { ref: around() }, last = null) {
  if (replay.on) return;
  did('ask');
  for (const id of ['card', 'map', 'help', 'levers', 'together']) if (!$(id).hidden) shut(id);
  showClaude(true); if (dist(claude.position, you.position) > 3.5 || !claude.root.visible) { claude.root.visible = true; if (!ride.on) claude.join(you, look.yaw, nav); }
  const { name } = subjectOf(about.ref, jobs), send = (q) => putToClaude(about, q);
  const input = el('input', { type: 'text', maxLength: 1000, placeholder: last ? 'Ask something else' : `Ask about ${name}`, ariaLabel: `Your question about ${name}`, autocomplete: 'off' });
  const form = el('form', { className: 'ask', onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) send(input.value.trim()); } }, input, el('button', { textContent: 'Ask', className: 'go' }));
  talk({ who: 'Claude Agent', of: `about ${name}, using your own Claude Code`, about, person: claude, title: last?.q ?? `What would you like to know about ${name}?`, text: last?.text ?? 'I’ll look in the code itself and tell you what I find.', form, options: [
    ...placesIn(last?.text ?? '', data).map((at) => [at.name, () => showCode(at)]),
    ...(last ? [] : ['What does this do, and why?', 'What should I know before changing it?', 'What could go wrong here?'].map((q) => [q, () => send(q)])),
    last && !last.failed && works?.takeIn && ['Put this in the plan', () => works.takeIn(last)], last?.failed && ['Try again', () => send(last.q)], about.person && about.ref.kind !== 'guide' && [`Back to ${jobs.who(about.ref).who}`, () => converse(about.ref, about.person)],
    journey.state === 'paused' && ['Back to the story', tellStop], ['Walk on my own', () => { shut('talk'); showClaude(false); }], ['Goodbye', () => shut('talk')]] });
}
async function putToClaude(about, q) {
  look.over = null;
  talk({ who: 'Claude Agent', of: `about ${subjectOf(about.ref, jobs).name}`, about, person: claude, title: q, text: 'Let me look.', options: [['Stop', () => askClaude(about)]] });
  const mine = question = new AbortController(), words = $('talk').querySelector('p'); let heard = 0;
  $('talk').ariaBusy = 'true'; claude.think(true);
  await ask({ city: data.id, change: data.change?.id, question: q, about: briefing(subjectOf(about.ref, jobs), about.said, data, changes?.told?.()), session }, (news) => {
    if (mine.signal.aborted) return;
    if (news.kind === 'looking') { claude.think(true); words.textContent = `${news.text}…`; heard = 0; return; }
    claude.think(false);
    if (news.kind === 'text') { words.textContent = news.text; claude.say(news.text.slice(heard)); heard = news.text.length; return; }
    session = news.kind === 'done' ? news.session : null;                 // after a failure, start afresh: the old conversation may be what failed
    if (news.kind === 'done' && q === SUMMARY && changes) remember(works.kept, news.text);
    $('talk').ariaBusy = 'false'; askClaude(about, { q, text: news.text, failed: news.kind === 'error' });
  }, mine.signal);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const castOf = (id) => cast.find((c) => c.info.id === id);
/** Go to someone and start talking. */
function meet(to) {
  if (to.kind === 'step') { timebar.to(to.at); return; }
  const ref = to.kind === 'borough' ? { kind: 'cast', id: jobs.lead(to.id).id } : to, from = asked;
  shut('talk'); cameFrom = from && !same(from, ref) && ['module', 'fn', 'cast'].includes(from.kind) ? { from, to: ref } : null;
  if (ref.kind === 'cast') { const c = castOf(ref.id); const { turn = 0 } = c.info; travel({ ...nav.centre(nav.open(c.position.x + Math.sin(turn) * 2, c.position.z + Math.cos(turn) * 2)), turn }, () => askCast(c)); return; }
  const m = byId.get(ref.id), f = m.fns[ref.fn];
  if (f && !m.benches.some((b) => b.fn === f)) m.benches[m.benches.length - 1] = { ...m.benches.at(-1), fn: f };      // too many for the room, so the smallest makes way
  const bench = f && m.benches.find((b) => b.fn === f);
  if (!bench) { travel(m, () => { crowdAt = -9; updateCrowd(0); converse(ref, ref.kind === 'module' ? keepers.find((k) => k.module === m) : null); }); return; }
  const x = bench.x + Math.sin(bench.r) * 2.1, z = bench.z + Math.cos(bench.r) * 2.1, within = (at, mid, size) => (temple ? at : Math.max(mid - size / 2 + 0.7, Math.min(mid + size / 2 - 0.7, at)));
  travel({ x: within(x, m.x, m.w), z: within(z, m.z, m.d), turn: temple ? bench.r : 0 }, () => { inside = m; wanted = bench; updateCrowd.room = null; updateCrowd(0); askBench(m, bench); });
}
function askCast(person) {
  const off = world.levers.find((l) => l.place === person.info.id && !sim.up[l.id]);
  if (off) tellLever(off); else converse({ kind: 'cast', id: person.info.id }, person);
}

let links = null, linked = null, works = null, timebar = null, shown = null;      // shown: whose colleagues are being shown from above while they talk
/** Fly up over someone's colleagues, with a line to each. Light runs along it the way the calls go. False if there is nobody to draw a line to. */
function overview(ref, person, groups) {
  const own = byId.get(ref.kind === 'cast' ? person?.info.module : ref.id), ends = new Map(), start = own ? own : person && { x: person.position.x, z: person.position.z, h: person.position.y + 2.4 }; if (!start || replay.on) return false;
  const at = (to) => { if (to.kind === 'module' || to.kind === 'fn') return to.id === own?.id ? null : to.id; const c = castOf(to.kind === 'borough' ? jobs.lead(to.id)?.id : to.id); if (!c || c === person) return null; ends.set(c, { x: c.position.x, z: c.position.z, h: c.position.y + 2.4 }); return c; };
  const to = (way) => [...new Set(groups.filter((g) => g.way === way).flatMap((g) => g.ends.map(at)).filter((id) => id && !byId.get(id)?.absent))], node = { ...start, id: own?.id ?? null, in: to('in'), out: to('out') };
  if (!node.in.length && !node.out.length) return false;
  clearLinks(); did('links'); if (works) works.group.visible = false;
  const whole = { get: (id) => byId.get(id) ?? ends.get(id) }; node.ends = [node, ...[...node.in, ...node.out].map(whole.get)];
  links = own && world.trace ? world.trace(node) : connections(node, whole); scene.add(links); shown = look.over = node; return true;
}
function clearLinks() { shown = null; if (works) works.group.visible = true; world.trace?.(null); if (links) { scene.remove(links); links.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); } links = linked = null; look.over = null; if ($('bLinks')) $('bLinks').textContent = 'Show connections'; }
function showLinks(m) { const same = linked === m; clearLinks(); if (same) return; if (m.in.length + m.out.length) did('links'); if (works) works.group.visible = false; links = world.trace ? world.trace(m) : connections(m, byId); linked = m; scene.add(links); look.over = m; if ($('bLinks')) $('bLinks').textContent = 'Hide connections'; }

/** A building that is only planned has no code to tell anything from. */
function showPlanned(m) {
  const to = (r, id) => el('button', { textContent: jobs.short(id), title: r.why, onclick: () => { travel(byId.get(id)); showModule(byId.get(id)); } }), ways = changes.change.routes.filter((r) => r.status !== 'gone');
  const group = (title, all, cls) => (all.length ? [el('div', {}, el('h3', { textContent: title }), el('div', { className: `list ${cls}` }, ...all))] : []);
  $('card').replaceChildren(
    el('button', { className: 'close', textContent: 'Close', onclick: () => shut('card') }),
    el('div', { style: 'padding-right:76px' }, el('h2', { textContent: m.name }), el('div', { className: 'path', textContent: m.id }), el('div', { className: 'ward' }, el('i', { style: `background:${colourOf(m)}` }), `${jobs.ward(m.id).name}, ${districtOf.get(m.district).label}`)),
    el('p', { className: 'altered', style: `border-color:${TINT.new}`, textContent: `Only planned. Nothing stands here yet. Its size is a guess, about ${num(m.lines)} lines.` }), el('p', { textContent: m.doc }),
    el('div', { className: 'row' }, el('button', { textContent: 'Meet the keeper', onclick: () => { shut('card'); asked = null; meet({ kind: 'module', id: m.id }); } }), el('button', { textContent: 'Show me the way', onclick: () => { trailTo(m.door); shut('card'); } })),
    ...group('Would be used by', ways.filter((r) => r.to === m.id).map((r) => to(r, r.from)), 'used'), ...group('Would use', ways.filter((r) => r.from === m.id).map((r) => to(r, r.to)), 'uses'),
    ...group('Planned inside', m.fns.map((f, i) => el('button', { textContent: nameOf(f), title: f.d, onclick: () => { shut('card'); meet({ kind: 'fn', id: m.id, fn: i }); } })), ''));
  $('card').scrollTop = 0; open('card');
}
function showModule(m) {
  if (linked && linked !== m) clearLinks();
  const go = (id) => el('button', { textContent: id.slice(0, id.lastIndexOf('.')), onclick: () => { const to = byId.get(id); if (!glideTo(m, to)) travel(to); showModule(to); } });
  if (changes?.unbuilt?.(m.id)) { showPlanned(m); return; }
  const facts = timebar ? [['Lines', m.lines], ['Functions and classes', m.count]] : [['Lines', m.lines], ['Functions', m.fns.filter((f) => f.k !== 'class').length], ['Changes in 90 days', m.churn], ['Test files using it', m.tests]];
  const group = (title, ids, cls) => el('div', {}, el('h3', {}, title, ' ', el('i', { textContent: ids.length })), ids.length ? el('div', { className: `list ${cls}` }, ...ids.map(go)) : el('p', { textContent: 'Nothing in this package', style: 'font-size:15px' }));
  const bLinks = el('button', { id: 'bLinks', textContent: linked === m ? 'Hide connections' : 'Show connections', onclick: () => showLinks(m) });
  $('card').replaceChildren(
    el('button', { className: 'close', textContent: 'Close', onclick: () => shut('card') }),
    el('div', { style: 'padding-right:76px' }, el('h2', { textContent: m.name }), el('div', { className: 'path', textContent: m.id }), el('div', { className: 'ward' }, el('i', { style: `background:${colourOf(m)}` }), `${jobs.ward(m.id).name}, ${districtOf.get(m.district).label}${world.partOf ? `. ${capital(world.partOf(m))} on the board` : ''}`)),
    ...(changes?.status(m.id) ? [el('p', { className: 'altered', style: `border-color:${TINT[changes.status(m.id)]}`, textContent: changes.ask({ kind: 'module', id: m.id }).text })] : []),
    el('p', { textContent: m.doc || m.job?.a || 'This module has no description of itself yet.' }),
    el('dl', {}, ...facts.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: num(v) })))),
    el('div', { className: 'row' }, el('button', { textContent: 'Meet the keeper', onclick: () => { shut('card'); asked = null; meet({ kind: 'module', id: m.id }); } }), bLinks, el('button', { textContent: 'Show me the way', onclick: () => { trailTo(m.door); shut('card'); } }), ...(timebar ? [] : [el('button', { textContent: 'Read the file', onclick: () => showCode({ module: m.id, a: 1, b: m.lines }) })])),
    group('Used by', m.in, 'used'), group('Uses', m.out, 'uses'),
    ...(timebar ? [] : [el('div', {}, el('h3', {}, 'Inside'), el('div', { className: 'list' }, ...m.fns.map((f) => el('button', { textContent: f.k === 'class' ? `${f.w ?? 'class'} ${f.n}` : f.o ? `${f.o}.${f.n}` : f.n, title: f.d, onclick: () => (f.planned ? meet({ kind: 'fn', id: m.id, fn: m.fns.indexOf(f) }) : showCode({ module: m.id, a: f.a, b: f.b })) }))))]));
  $('card').scrollTop = 0; open('card');
}

const askBench = (m, bench) => converse({ kind: 'fn', id: m.id, fn: m.fns.indexOf(bench.fn) }, hands.find((h) => h.root.visible && h.bench === bench) ?? null);
const askKeeper = (m, person) => converse({ kind: 'module', id: m.id }, person);

const elders = new Elders({ scene, data, nav, people, el, talk, shut, travel, askClaude, voices, robots: circuit, start: temple ? world.start : null, ground: groundAt, lamps: temple || circuit ? null : world.lamps, tall: world.tall, homes: world.homes, home: temple ? null : circuit ? 'shed' : 'house' });
elders.load(loader).then((found) => { $('bElder').hidden = !found; }, (e) => console.warn('The elders could not be loaded.', e));

// ---- getting about ----
let trail = null;
function trailTo(to) {
  if (trail) { scene.remove(trail.mesh); trail = null; }
  const path = to && nav.path(you.position, to);
  if (!path) return;
  const dots = [];
  for (let i = 1; i < path.length; i++) { const d = dist(path[i - 1], path[i]); for (let s = 0; s < d; s += 1.6) dots.push([path[i - 1].x + ((path[i].x - path[i - 1].x) * s) / d, path[i - 1].z + ((path[i].z - path[i - 1].z) * s) / d]); }
  const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 14), new THREE.MeshBasicMaterial({ color: '#ff2e5f' }), dots.length);
  dots.forEach(([x, z], i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, groundAt(x, z) + 0.03, z)));
  mesh.computeBoundingSphere(); scene.add(mesh);
  trail = { mesh, to };
}
function travel(to, then = null) {
  if (replay.on) replay.leave();
  if (!linked) look.over = null;
  const p = to.door?.visit ?? to.door ?? to, turn = to.door?.turn ?? to.turn ?? 0, on = to.door && !to.door.visit ? 1.6 : 0;
  if (ride.on && !then) { flyTo({ x: p.x, z: p.z + on }, true); return; }
  $('fade').style.opacity = 1;
  setTimeout(() => { hopOff(); journey.auto = false; you.path = null; surf.turn = 0; you.position.set(p.x, groundAt(p.x, p.z + on), p.z + on); you.heading = you.root.rotation.y = Math.PI + turn; look.yaw = turn; look.d = look.want; $('fade').style.opacity = 0; then?.(); }, 230);
}

// ---- along the tracks of the circuit board ----
/** From one part to another by the track between them, with a walk to it and from it. Null if there is none, as in the other worlds. */
function byTrack(a, b, from = a.door) {
  const there = world.route?.(a, b), way = there ?? world.route?.(b, a)?.reverse(); if (!way?.length) return null;
  const on = nav.path(from, way[0]), off = nav.path(way.at(-1), atDoor(b)); return on && off && [...on, ...way.slice(1), ...off.slice(1)];
}
/** Glide along the track, standing on a disc of light. Your own steps, or going anywhere else, end it. */
const surf = { on: false, disc: null };
function glideTo(a, b) {
  const path = !ride.on && !replay.on && !calm.matches && dist(you.position, a.door) < 16 && byTrack(a, b, you.position); if (!path) return false;
  if (!linked) look.over = null; trailTo(null); journey.auto = false; you.path = path; surf.on = true; surf.path = path;
  if (!surf.disc) { surf.disc = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.035, 8, 40).rotateX(Math.PI / 2).translate(0, 0.07, 0), new THREE.MeshBasicMaterial({ color: '#b9f4ff' })); scene.add(surf.disc); }
  return true;
}

// ---- the flying carpet, or the hoverboard ----
function flyTo(to, land = false) { look.over = null; journey.auto = false; ride.flight.go(to, land); }
function hopOff() { if (!ride.on) return; ride.stop(you, claude); drawRide(); }
/** On from anywhere. Off at the door of the building below, or on the nearest open ground. */
function toggleRide() {
  if (replay.on) return;
  for (const id of ['talk', 'map', 'help', 'levers']) if (!$(id).hidden) shut(id);
  if (!ride.on) { trailTo(null); you.path = null; surf.on = false; surf.turn = 0; if (surf.disc) surf.disc.visible = false; you.trailing = journey.auto = false; ride.start(you); drawRide(); return; }
  const { x, z } = you.position, m = temple ? world.inside(you.position, null) : modules.find((q) => Math.abs(x - q.x) < q.w / 2 && Math.abs(z - q.z) < q.d / 2), door = m && atDoor(m);
  ride.flight.land(m ? ride.flight.clearing(door.x, door.z, nav) : ride.flight.clearing(x, z, nav));
}
function drawRide() { $('riding').hidden = !ride.on; $('bRide').textContent = ride.on ? 'Land' : 'Fly'; $('bRide').setAttribute('aria-pressed', ride.on); }
function steerRide(dt) {
  const held = (...codes) => (codes.some((c) => keys.has(c)) ? 1 : 0);
  const forward = held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown'), up = held('Space') - held('KeyX'), turn = held('KeyA', 'ArrowLeft') - held('KeyD', 'ArrowRight');
  if ((forward || up || turn) && !$('talk').hidden) shut('talk');
  if (talkingTo && ride.flight.mode !== 'land') ride.flight.to = null;       // wait in the air to talk, but finish a landing
  if (forward || up || turn) look.over = null;
  ride.turn = (ride.turn ?? 0) + (turn * 1.75 - (ride.turn ?? 0)) * Math.min(1, dt * 7);
  look.yaw += ride.turn * dt;
  if (turn) ride.flight.to = ride.flight.mode === 'land' ? ride.flight.to : null;
  if (ride.step(dt, you, { forward, up, fast: held('ShiftLeft', 'ShiftRight') === 1, steer: look.yaw + Math.PI })) hopOff(); else if (ride.flight.to) easeBehind(dt);
}

// ---- stories: someone to follow, stop by stop ----
const journey = { story: null, at: -1, state: 'off', auto: true };
const beams = [];
function placeOf(at) {
  if (at[0] === '@') { const [x, z] = markOf.get(at.slice(1)).stop; return { x, z }; }
  const m = byId.get(at); return { x: m.x, z: Math.max(m.z - m.d / 2 + 1.9, m.z + m.d / 2 - 3.6) };
}
function startJourney(story = data.stories[0]) {
  if (replay.on) replay.leave();
  hopOff();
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
  if (journey.at >= stops.length - 1) { journey.state = 'off'; courier.carry(false); courier.play('Idle'); $('route').hidden = true; courier.face(you.position.x, you.position.z); setTimeout(() => { if (journey.state === 'off') courier.root.visible = false; }, 9000); return; }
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
    talk({ who: guide.name, of: guide.of, person: courier, voice: ROLES.courier.voice, title: `${capital(off.name)} ${off.plural ? 'are' : 'is'} stopped`, text: off.stopped, options: [
      ['Start it and carry on', () => { pull(off, false); tellStop(); }, true], ...off.facts.slice(0, 2).map((f) => [f.q, () => tellLever(off, f)]), ['Carry on anyway', nextStop]] });
    return;
  }
  for (const name of stop.out ?? []) sendBeam(courier.position, world.ships[name]);
  talk({ who: guide.name, of: stop.out?.length ? `${guide.of}, calling ${stop.out.join(' and ')}` : guide.of, person: courier, voice: ROLES.courier.voice, about: { ref: stop.at[0] !== '@' ? { kind: 'module', id: stop.at } : castOf(stop.at.slice(1)) ? { kind: 'cast', id: stop.at.slice(1) } : { kind: 'city' }, said: { q: stop.title, text: stop.say } }, title: stop.title, text: stop.say, options: [
    [last ? `Thank the ${guide.name.toLowerCase()}` : 'Carry on', nextStop, true], stop.code && ['Show me the code', () => showCode(stop.code)],
    stop.at[0] !== '@' && ['About this unit', () => showModule(byId.get(stop.at))], [JOB, () => converse({ kind: 'guide', id: journey.story.id }, courier)]] });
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
    if (gap < (journey.auto ? 3 : 5.5) && !ride.on) tellStop();
  }
}

/** Come out of a ride, a replay or a walk with a guide. A guide who is talking waits for you; one on the way goes home. */
function clearTheWay() {
  hopOff();
  if (replay.on) replay.leave();
  if (journey.state === 'walk') { journey.state = 'off'; courier.path = null; courier.root.visible = false; $('route').hidden = true; }
  journey.auto = you.trailing = false;
}

// ---- a real run, played back ----
const replay = new Replay({ $, el, scene, data, modules, courier, helpers: runners, nav, placeOf, showCode, places: {}, voice: { say: (text) => voices.say(ROLES.courier.voice, text), stop: () => voices.stop(), hold: (on) => voices.hold(on), get busy() { return voices.busy; } },
  fade() { $('fade').style.opacity = 1; setTimeout(() => { $('fade').style.opacity = 0; }, 120); },
  turn() { you.position.copy(courier.position); aim.set(you.position.x, 1.55, you.position.z); },
  look(at) { const close = at.startsWith('@'); if (close !== this.close) { this.close = close; look.want = close ? 9 : 17; look.pitch = close ? 0.3 : 0.5; } },
  left() { this.close = null; $('bRide').hidden = false; $('bLevers').hidden = !data.levers.length; you.root.visible = true; you.path = null; look.want = 9; look.pitch = 0.36; const p = nav.centre(nav.open(courier.position.x, courier.position.z + 1.6)); you.position.set(p.x, 0, p.z); renderer.domElement.focus({ preventScroll: true }); } });
async function startReplay(story) {
  const run = await fetch(`${home}/${story.replay.file}`).then((r) => { if (!r.ok) throw new Error(`${story.replay.file} is missing. Run extract.py again.`); return r.json(); });
  ['talk', 'card', 'help', 'map', 'levers', 'start', 'route', 'code'].forEach((id) => { $(id).hidden = true; });
  hopOff(); $('bRide').hidden = $('bLevers').hidden = true; clearLinks(); trailTo(null); startAll(); talkingTo = null; Object.assign(journey, { state: 'off', auto: false }); inside = null;
  for (const [name, p] of Object.entries(run.places)) { const m = p.at && markOf.get(p.at.slice(1)); replay.places[name] = p.ship ? world.ships[p.ship] : m ? new THREE.Vector3(m.x, 5, m.z) : null; }
  for (const p of [...owners, ...workers]) p.root.visible = false;           // the everyday traffic is invented, and this is not
  replay.begin(story, run); $('traffic').hidden = true;
}

// ---- how the way through the code changes with the input ----
let paths = null;

// ---- levers and the traffic they interrupt ----
const sim = new Sim(data.levers.map((l) => l.id), data.traffic), leverOf = new Map(world.levers.map((l) => [l.id, l]));
const capital = (text) => text.slice(0, 1).toUpperCase() + text.slice(1);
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
  talk({ who: capital(l.name), of: on ? 'running' : 'stopped', voice: NARRATOR, title: fact?.q ?? (on ? 'Running again' : `You stopped ${l.name}`), text: fact?.a ?? (on ? l.started : l.stopped), options: [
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
  const loaded = Boolean(donkey) && talkingTo === donkey; if (loaded) tellLoad();
  $('traffic').hidden = replay.on || !touched || loaded || !$('route').hidden || !$('start').hidden;       // the donkey tells the same, and the box would cover its head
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
const workers = (depot && data.traffic?.workshop && !temple ? sim.jobs : []).map((_, i) => { const p = people.make(circuit ? { ...ROLES.courier, name: `worker ${i}` } : ROLES.courier, scene); p.post = { x: depot.x - 2 + i * 4, z: depot.z + 5.6 }; p.position.set(p.post.x, 0, p.post.z); p.heading = 0; p.tag = el('span', { className: 'name', textContent: `Worker ${i + 1}` }); $('names').append(p.tag); return p; });
// The queue's donkey carries what waits. Nothing waits for it, so it may come a moment later than the city.
const queueNow = () => ({ runs: sim.has(data.traffic.queueInMemory ? sim.hands : 'queue'), waiting: sim.queue.length, hands: sim.has(sim.hands), lost: Boolean(data.traffic.queueInMemory) });
let donkey = depot && data.traffic && circuit ? new Mule(people, { scene, nav, x: depot.x, z: depot.z }) : null; if (depot && data.traffic && !temple && !circuit) loader.loadAsync(DONKEY).then((g) => { donkey = new Donkey(g, { scene, nav, x: depot.x, z: depot.z }); }, (e) => console.warn('The donkey could not be loaded.', e));
const LOADED = circuit ? { roll: 'slip', baskets: 'racks' } : undefined;
function lookAtDonkey() {
  const keeper = cast.find((c) => c.info.id === depot.id), { title, text } = loadOf(queueNow(), LOADED);
  talk({ who: circuit ? 'The pack robot' : 'The donkey', of: `carries the queue${keeper ? `, which is ${keeper.info.of}` : ''}`, title, text, person: donkey, options: [['Carry on', () => shut('talk'), true], keeper && [`Ask the ${keeper.info.name.toLowerCase()}`, () => meet({ kind: 'cast', id: keeper.info.id })]] });
}
/** More may come in, or be taken, while you look. */
function tellLoad() { const now = loadOf(queueNow(), LOADED); for (const [tag, text] of [['h2', now.title], ['p', now.text]]) { const at = $('talk').querySelector(tag); if (at && at.textContent !== text) at.textContent = text; } }
const [dx, dz] = counter?.counter ?? first('entrance').stop, DESK = { x: dx, z: dz }, shed = workers.length ? { ...byId.get(data.traffic.workshop).door } : null;
let trafficAt = 0;
/** Someone on the move stops while you talk to them. */
function chatting(p) { if (talkingTo !== p) return false; p.play('Hold'); p.face(you.position.x, you.position.z); return true; }
function updateTraffic(dt) {
  if (replay.on || temple) return;
  sim.step(dt);
  for (const paper of sim.papers) {
    if (paper.state !== 'arriving' || paper.owner !== undefined) continue;
    const who = owners.find((o) => !o.root.visible); paper.owner = who ?? null;
    if (who) { who.paper = paper; who.root.visible = true; who.carry(true); who.position.set(3 + (paper.id % 3), 0, -2); who.path = nav.path(who.position, DESK); who.back = false; }
  }
  for (const o of owners) {
    if (!o.root.visible || chatting(o)) continue;
    if (!o.back && o.paper.state !== 'arriving') { o.back = true; o.carry(o.paper.state === 'away'); o.path = nav.path(o.position, { x: -4, z: -2 }); }
    if (o.follow(dt, 4.4)) { if (o.back) o.root.visible = false; else o.play('Hold'); }
  }
  workers.forEach((w, i) => {
    if (chatting(w)) return;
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
const typing = () => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && typing()) { $('hits').hidden = true; document.activeElement.blur(); return; }
  if (e.key === 'Escape') { for (const id of ['face', 'menu', 'code', 'spec', 'map', 'help', 'levers', 'history', 'pulls', 'plans', 'together', 'talk', 'card', 'chat']) if (!$(id).hidden) { shut(id); document.activeElement?.blur?.(); return; }
    if (replay.on) replay.leave();
    $('hits').hidden = true; document.activeElement?.blur?.(); return; }
  if (replay.on && e.code === 'Space' && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); replay.toggle(); return; }
  if (typing() || e.metaKey || e.ctrlKey || e.altKey || !$('start').hidden) return;
  if (!e.repeat && $('code').hidden && (paths?.key(e.code) || timebar?.key(e.code))) return;
  if (e.code === 'KeyE' && !e.repeat && target && $('code').hidden) { target.run(); return; }
  if (e.code === 'KeyQ' && !e.repeat && $('code').hidden) { e.preventDefault(); askClaude(); return; }
  if (e.code === 'KeyF' && !e.repeat && $('code').hidden) { toggleRide(); return; }
  if (e.code === 'KeyT' && !e.repeat && $('code').hidden) { e.preventDefault(); together.openChat(); return; }
  if (e.code === 'KeyM') { toggleMap(); return; }
  if (e.code === 'KeyH' && !e.repeat) { nameSky(!sky.on); return; }
  if (e.code === 'KeyN' && !e.repeat && moody) { changeMood(light.name === 'day' ? 'dusk' : 'day'); return; }
  if (e.code === 'KeyV' && !e.repeat && voices.lines) { chooseSound(!voices.on); return; }
  if (e.code === 'KeyL' && world.levers.length) { toggleLevers(); return; }
  if (e.code === 'KeyC') { const m = inside ?? nearestModule(16); if (m) showLinks(m); return; }
  if (e.key === '/') { e.preventDefault(); $('find').querySelector('input').focus(); return; }
  if (e.code === 'Space' && document.activeElement?.tagName === 'BUTTON') return;                 // it presses the button
  if ((e.code.startsWith('Arrow') || e.code === 'Space') && document.activeElement === renderer.domElement) e.preventDefault();
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
$('prompt').onclick = () => target?.run();
const drag = { on: false, moved: 0, x: 0, y: 0 };
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => { $('menu').hidden = true; Object.assign(drag, { on: true, moved: 0, x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); canvas.focus({ preventScroll: true }); });
canvas.addEventListener('pointermove', (e) => {
  if (!drag.on) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY;
  if (drag.moved > 5) { look.yaw -= dx * 0.005; look.pitch = Math.min(1.35, Math.max(0.05, look.pitch + dy * 0.004)); look.touched = clock; }
});
/** Where a line of sight meets ground that goes up and down. */
function onGround({ origin, direction }) { const p = new THREE.Vector3(); for (let t = 1, by = 0.4; t < 3000; t += by, by = t < 120 ? 0.4 : t * 0.01) if (p.copy(origin).addScaledVector(direction, t).y <= groundAt(p.x, p.z)) return p; return null; }
const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
canvas.addEventListener('pointerup', (e) => {
  drag.on = false;
  if (drag.moved > 5) return;
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  const p = temple ? onGround(ray.ray) : ray.ray.intersectPlane(plane, new THREE.Vector3());
  if (p && !replay.on && ride.on && p.distanceTo(you.position) < 3000) { if (talkingTo) shut('talk'); flyTo(p); } else if (p && !replay.on && p.distanceTo(you.position) < 90) { you.path = nav.path(you.position, { x: p.x, z: p.z }); journey.auto = false; }
});
canvas.addEventListener('wheel', (e) => { e.preventDefault(); look.want = Math.min(34, Math.max(3.5, look.want * Math.exp(e.deltaY * 0.001))); }, { passive: false });

let inside = null;
const nearestModule = (max) => { if (temple) return inside; let best = null, near = max; for (const m of modules) { const d = Math.hypot(Math.max(0, Math.abs(you.position.x - m.x) - m.w / 2), Math.max(0, Math.abs(you.position.z - m.z) - m.d / 2)); if (d < near) { near = d; best = m; } } return best; };

// People are solid: you slide round them, and step back if one walks into you.
const ROOM = 0.95;
function standClear(p, dt) {
  for (const list of [cast, elders.all, keepers, hands, [courier], together.solid, donkey?.solid ?? []]) for (const c of list) {
    if (!c.root.visible) continue;
    const x = p.x - c.position.x, z = p.z - c.position.z, d = Math.hypot(x, z);
    if (d >= ROOM || (c === courier && journey.state === 'walk' && c.path?.length)) continue;
    const by = (ROOM - d) * Math.min(1, dt * 14);
    p.x += (d > 0.01 ? x / d : 0) * by; p.z += (d > 0.01 ? z / d : c.way ?? 1) * by;
  }
}
/** Go where the guide went, step for step, slowing down as you catch up. */
const crumb = { x: 0, z: 0 };
function trailGuide(dt) {
  const p = you.position, g = courier.position;
  if (!you.trailing || !you.path || dist(crumb, g) > 8) { you.path = nav.path(p, g) ?? []; you.trailing = true; Object.assign(crumb, { x: g.x, z: g.z }); }
  if (dist(crumb, g) > 0.5) { Object.assign(crumb, { x: g.x, z: g.z }); you.path.push({ x: g.x, z: g.z }); }
  let left = 0, at = p;
  for (const q of you.path) { left += dist(at, q); at = q; }
  left += dist(at, g);
  const start = courier.path?.length ? 3.4 : 2.8, want = left > (you.speed > 0.3 ? 2.4 : start) ? Math.min(10, (left - 2.4) * 2.4 + 0.4) : 0;
  you.speed += (want - you.speed) * Math.min(1, dt * 8);
  if (you.speed > 0.3) { you.follow(dt, you.speed, true); easeBehind(dt); }
}

function movePlayer(dt) {
  if (replay.on) {                                 // you watch from behind the courier
    replay.tick(dt); you.position.copy(courier.position); you.root.visible = false; you.path = null;
    if (replay.mode === 'walk' && courier.path?.length) easeYaw(courier.heading + Math.PI, dt);
    return;
  }
  if (ride.on) { steerRide(dt); return; }
  if (paths?.on) { const { x, z } = you.position; if (paths.lead()) { you.stride(Math.hypot(you.position.x - x, you.position.z - z), dt); return; } }
  const p = you.position, x0 = p.x, z0 = p.z;
  walkPlayer(dt);
  if (!you.path?.length) { standClear(p, dt); nav.collide(p); }        // a planned route is already clear, and being pushed off it is what made you shake
  const covered = Math.hypot(p.x - x0, p.z - z0);
  if (surf.disc) { surf.disc.visible = surf.on; surf.disc.position.copy(p); }
  you.stride(surf.on ? 0 : covered, dt);
}
function walkPlayer(dt) {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0), s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const turn = (keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0);
  if (turn) { look.yaw += turn * dt * 1.9; look.touched = clock; }
  const p = you.position;
  if (f || s) {
    you.path = null; surf.on = false; surf.turn = 0; you.trailing = false; journey.auto = false; look.over = null;
    const a = look.yaw, x = -Math.sin(a) * f + Math.cos(a) * s, z = -Math.cos(a) * f - Math.sin(a) * s, l = Math.hypot(x, z);
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 14 : 5.6;
    you.speed += (speed - you.speed) * Math.min(1, dt * 9);
    p.x += (x / l) * you.speed * dt; p.z += (z / l) * you.speed * dt; you.heading = Math.atan2(x, z);
    if (!$('talk').hidden && talkingTo && journey.state !== 'talk' && dist(p, talkingTo.position) > 6) shut('talk');
    return;
  }
  if (journey.auto && courier.root.visible && journey.state === 'walk') { trailGuide(dt); return; }
  if (you.trailing) { you.trailing = false; you.path = null; }
  if (surf.on && (you.path !== surf.path || !you.path.length)) { surf.on = false; surf.turn = you.path === surf.path ? 1.6 : 0; }
  if (surf.turn > 0 && !you.path?.length) { surf.turn -= dt; you.heading = Math.PI; easeYaw(0, dt, 1.5); }          // there, you face the part
  if (surf.on) { you.speed += (30 - you.speed) * Math.min(1, dt * 1.6); you.follow(dt, you.speed, true); easeBehind(dt); return; }
  if (you.path?.length) { you.speed += (6.4 - you.speed) * Math.min(1, dt * 9); you.follow(dt, you.speed, true); easeBehind(dt); return; }
  you.speed = 0;
  if (talkingTo) { you.face(talkingTo.position.x, talkingTo.position.z); easeYaw(Math.atan2(p.x - talkingTo.position.x, p.z - talkingTo.position.z) + 0.55, dt, 0.8); }
}
const swing = { v: 0, at: 0 };
/** Turn the view towards an angle, starting and stopping gently. */
function easeYaw(to, dt, pace = 1) {
  if (clock - look.touched < 2.5) { swing.v = 0; return; }
  const d = Math.atan2(Math.sin(to - look.yaw), Math.cos(to - look.yaw));
  if (clock - swing.at > 0.1) swing.v = 0;
  swing.at = clock; swing.v += (Math.max(-1.9, Math.min(1.9, d * 1.8)) * pace - swing.v) * Math.min(1, dt * 4.5);
  look.yaw += swing.v * dt;
}
const easeBehind = (dt) => easeYaw(you.heading + Math.PI, dt);

const eye = new THREE.Vector3(), aim2 = new THREE.Vector3(), aim = new THREE.Vector3(1, 1.5, -5);
function clearDistance(from, dir, max, more = null) {
  let best = max;
  const meets = (b) => {
    let near = 0, far = best;
    for (const [o, d, lo, hi] of [[from.x, dir.x, b.x0 - 0.3, b.x1 + 0.3], [from.y, dir.y, b.base ?? 0, b.height + 0.4], [from.z, dir.z, b.z0 - 0.3, b.z1 + 0.3]]) {
      if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) return; continue; }
      const t0 = (lo - o) / d, t1 = (hi - o) / d;
      near = Math.max(near, Math.min(t0, t1)); far = Math.min(far, Math.max(t0, t1));
    }
    if (near < far && near > 0) best = Math.min(best, near);
  };
  for (const b of more ?? []) meets(b);
  for (const b of world.solids ?? []) meets(b);
  if (world.solids) return best;
  const ci = Math.floor(from.x / 8), cj = Math.floor(from.z / 8), reach = Math.ceil(max / 8);
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) for (const b of nav.near.get(`${ci + i},${cj + j}`) ?? []) {
    if (b.owner === inside && inside) continue;
    if (more ? b.height < 0.6 : b.height < 3 || Math.min(b.x1 - b.x0, b.z1 - b.z0) < 1) continue;            // low things and posts are not worth moving for
    meets(b);
  }
  return best;
}
/** Ease towards a value with no jolt at either end. */
function glide(s, to, time, dt) {
  const w = 2 / time, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), gap = s.at - to, t = (s.v + w * gap) * dt;
  s.v = (s.v - w * t) * e; s.at = to + (gap + t) * e;
  return s.at;
}
/** While you talk, the view comes in on the other person's face. at runs from 0, your own view, to 1. */
const shot = { at: 0, t: 0, v: 0, who: null, head: new THREE.Vector3(), rel: new THREE.Vector3(), from: 0, fresh: true, top: 0.08 }, WIDE = camera.fov, CLOSE = 27;
const upright = (x, z, wide, deep, height, base = 0) => ({ x0: x - wide, x1: x + wide, z0: z - deep, z1: z + deep, base, height: base + height });
const slim = world.lamps.map(([x, z, y]) => upright(x, z, 0.1, 0.1, 3.5, y));       // too slim to matter until the view is as narrow as this
const spot = new THREE.Vector3(), level = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
let zoom = 0;                                                         // the view widens with speed
function closeUp(dt) {
  zoom += (ride.rush * 13 - zoom) * Math.min(1, dt * 3);
  const lens = WIDE + zoom + (CLOSE - WIDE - zoom) * shot.at;
  if (Math.abs(camera.fov - lens) > 0.01) { camera.fov = lens; camera.updateProjectionMatrix(); }
  if (!shot.who) return;
  const on = talkingTo === shot.who && !shown && !$('talk').hidden && $('card').hidden && $('levers').hidden && $('map').hidden;
  shot.v += ((on ? 1 : -1) - shot.v) * Math.min(1, dt * 5);                              // turns round gently if you leave half way in
  shot.t = calm.matches ? Number(on) : Math.max(0, Math.min(1, shot.t + (dt * shot.v) / 1.05)); shot.at = THREE.MathUtils.smootherstep(shot.t, 0, 1);
  if (!shot.t) { if (talkingTo !== shot.who) { shot.who.close(false); shot.who = null; } }
  portrait.value = shot.at * (inside || light.mood.night ? 2.1 : shot.who?.shaded ? 1.3 : 0.6);
  you.root.visible = shot.at < 0.35;
  if (!shot.who || !shot.at) return;
  const p = shot.who; p.gazeFrom(spot); shot.head.lerp(spot, Math.min(1, dt * 5));
  // The panel covers the bottom, so the face goes in the middle of what is left.
  const tall = Math.tan(THREE.MathUtils.degToRad(CLOSE / 2)), free = on ? (shot.free = Math.max(0.3, $('talk').getBoundingClientRect().top / innerHeight)) : shot.free;
  const top = on ? (shot.top = p.frame && innerWidth <= 820 ? Math.min(free - 0.2, Math.max(0.08, $('where').getBoundingClientRect().bottom / innerHeight)) : 0.08) : shot.top, room = free - top;       // in a narrow window the boxes at the top reach across
  shot.room = shot.room && shot.at > 0.05 ? shot.room + (room - shot.room) * Math.min(1, dt * 5) : room;
  const { tall: high, wide } = p.frame ?? { tall: 0.4, wide: 0.3 }, far = Math.max(0.95, high / (shot.room * 2 * tall), wide / (2 * tall * camera.aspect)), low = (1 - 2 * (top + shot.room * 0.52)) * tall * far;
  // From just beside you, or from the nearest side where nothing comes between.
  const yours = Math.atan2(you.position.x - p.position.x, you.position.z - p.position.z), open = (side) => clearDistance(shot.head, eye.set(Math.sin(yours + side), 0, Math.cos(yours + side)), far + 0.3, slim);
  if (on) shot.side ??= [0.32, -0.32, 0.7, -0.7, 1.1, -1.1].reduce((best, side) => (open(side) > open(best) + 0.01 ? side : best));
  const to = yours + (shot.side ?? 0.32);
  if (on) shot.from += shot.fresh ? to - shot.from : Math.atan2(Math.sin(to - shot.from), Math.cos(to - shot.from)) * Math.min(1, dt * 6);
  // Kept as a distance from you, so that walking off, or meeting someone else, never makes the view jump.
  spot.set(shot.head.x + Math.sin(shot.from) * far, shot.head.y - low, shot.head.z + Math.cos(shot.from) * far).sub(you.position);
  if (on) shot.rel.lerp(spot, shot.fresh ? 1 : Math.min(1, dt * 8));
  shot.fresh = false;
  camera.position.lerp(spot.copy(you.position).add(shot.rel), shot.at);
  camera.quaternion.slerp(level.setFromAxisAngle(UP, shot.from), shot.at);
}
/** How steeply to look down so that the ground behind you, as on the way down some stairs, doesn't hide you. */
function overGround(pitch) {
  const { x, y, z } = you.position, s = Math.sin(look.yaw), c = Math.cos(look.yaw); let up = Math.tan(pitch);
  for (let t = 1; t <= Math.min(9, look.want); t++) up = Math.max(up, (groundAt(x + s * t, z + c * t) - y - 0.2) / t - 0.1);
  return Math.min(1.25, Math.atan(up));
}
const above = { at: 0.36, v: 0 };
const reach = { at: 9, v: 0, held: 0, near: 9 }, lift = { at: 0, v: 0 }, rise = { at: 0, v: 0 };
/** How steeply to look down from high up: at the middle of the world if it is ahead, and otherwise at what is below, so that you never fly over an empty view. */
function overMiddle() {
  const { x0, x1, z0, z1 } = ride.flight.bounds, ahead = (you.position.x - (x0 + x1) / 2) * Math.sin(look.yaw) + (you.position.z - (z0 + z1) / 2) * Math.cos(look.yaw);
  return Math.max(0.8, Math.atan2(ride.up, Math.max(0, ahead)));
}
function moveCamera(dt) {
  // The replay's panel covers the bottom, so the courier goes in the middle of what is left.
  const down = replay.on ? $('replay').offsetHeight / 2 : 0;
  if (down !== moveCamera.down) { moveCamera.down = down; if (down) camera.setViewOffset(innerWidth, innerHeight, 0, down, innerWidth, innerHeight); else camera.clearViewOffset(); }
  look.lift = glide(lift, inside && !temple ? 1 : 0, 0.55, dt);
  const low = look.pitch + (Math.max(look.pitch, 0.98) - look.pitch) * look.lift, flat = Math.min(1.45, low + (ride.on ? (overMiddle() + look.pitch - 0.36 - low) * THREE.MathUtils.smoothstep(ride.up, 40, 420) : 0));
  aim.lerp(eye.set(you.position.x, you.position.y + 1.55, you.position.z), Math.min(1, dt * 12));
  if (aim.distanceTo(eye) > 12) aim.copy(eye);
  const pitch = temple ? glide(above, overGround(flat), 0.5, dt) : flat, dir = new THREE.Vector3(Math.sin(look.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(look.yaw) * Math.cos(pitch));
  // Come in quickly for a wall, and stay in for a moment, so that passing a row of buildings does not pump the view.
  const want = Math.max(1.5, clearDistance(eye, dir, look.want + (ride.on ? 3 + Math.min(20, ride.up * 0.04) : 0) + ride.rush * 3) - 0.25);
  if (want <= reach.near + 0.05 || (reach.held -= dt) <= 0) { if (want <= reach.near + 0.05) reach.held = 0.45; reach.near = want; }
  look.d = glide(reach, reach.near, reach.near < reach.at ? 0.24 + 0.05 * (reach.at - reach.near) : 0.8, dt);
  camera.position.copy(aim).addScaledVector(dir, look.d);
  if (temple) camera.position.y = Math.max(camera.position.y, groundAt(camera.position.x, camera.position.z) + 1);       // going down the stairs, it stays above them
  // Showing connections lifts the view until you walk again.
  if (shown && look.over !== shown) clearLinks();                     // you walked, or went elsewhere
  look.rise = glide(rise, look.over ? 1 : 0, shown ? 1.4 : 0.8, dt);
  if (look.over) look.from = look.over;
  if (look.rise > 0.002 && look.from) {
    const m = look.from, ends = m.ends ?? [m, ...[...m.in, ...m.out].map((id) => byId.get(id))], frame = timebar && !m.id ? timebar.frame(ends, camera) : null, mid = frame?.mid ?? ends.reduce((s, e) => [s[0] + e.x / ends.length, s[1] + e.z / ends.length], [0, 0]);
    const wide = frame?.wide ?? Math.min(300, 34 + Math.max(...ends.map((e) => Math.hypot(e.x - mid[0], e.z - mid[1]))) * 0.9), right = new THREE.Vector3(Math.cos(look.yaw), 0, -Math.sin(look.yaw));
    const focus = new THREE.Vector3(mid[0], temple ? groundAt(...mid) : 0, mid[1]).addScaledVector(right, $('card').hidden && !(shown && innerWidth > 820) ? 0 : wide * 0.24);
    if (frame) focus.addScaledVector(right, -wide * frame.left).add(new THREE.Vector3(Math.sin(look.yaw), 0, Math.cos(look.yaw)).multiplyScalar(wide * frame.down)); else if (works && innerWidth > 820) { focus.addScaledVector(right, -wide * 0.2); if (!$('talk').hidden && !shown) focus.add(new THREE.Vector3(Math.sin(look.yaw), 0, Math.cos(look.yaw)).multiplyScalar(wide * 0.28)); } else if (shown && innerWidth <= 820) focus.add(new THREE.Vector3(Math.sin(look.yaw), 0, Math.cos(look.yaw)).multiplyScalar(wide * 0.24));      // its panel is on the left, and what is said is below
    camera.position.lerp(new THREE.Vector3(focus.x + Math.sin(look.yaw) * wide * 0.75, focus.y + wide * 0.95, focus.z + Math.cos(look.yaw) * wide * 0.75), look.rise);
    aim2.copy(aim).lerp(focus, look.rise); camera.lookAt(aim2);
  } else camera.lookAt(aim);
  if ((voices.busy || voices.waiting) && !replay.on && $('talk').hidden) voices.stop();            // nobody goes on talking once you have left
  closeUp(dt);
  light.rise(camera.position.y); light.follow(you.position.x, you.position.z - 14); light.near(world.lamps, you.position, temple ? null : inside);
}

// ---- the crowd ----
let crowdAt = -1, wanted = null;
const seen = new THREE.Frustum(), sight = new THREE.Matrix4(), body = new THREE.Sphere(new THREE.Vector3(), 2);
function updateCrowd(dt) {
  if (clock - crowdAt > 0.5 && ride.speed < 14) {                              // dressing people takes time, and at speed they are only specks
    crowdAt = clock;
    const near = modules.map((m) => [dist(m.door, you.position), m]).filter(([d]) => d < 48).sort((a, b) => a[0] - b[0]).slice(0, keepers.length).map(([, m]) => m);
    for (const k of keepers) if (k.module && !near.includes(k.module)) { k.module = null; k.root.visible = false; }
    for (const m of near) {
      if (keepers.some((k) => k.module === m)) continue;
      const k = keepers.find((q) => !q.module);
      k.module = m; k.dress(workerLook(m.id, colourOf(m))); k.root.visible = true;
      const { keeper: at, turn = 0 } = m.door; k.position.set(at?.x ?? m.x + Math.min(2.2, m.w / 2 - 0.4), 0, at?.z ?? m.z + m.d / 2 + 0.95); k.heading = k.home = k.root.rotation.y = turn;
    }
  }
  for (const k of keepers) { if (!k.module) continue; const d = dist(k.position, you.position); if (d < 5) k.face(you.position.x, you.position.z); else k.heading = k.home; k.play('Idle'); }
  if (inside !== updateCrowd.room) {
    updateCrowd.room = inside;
    // At work are the functions other buildings come for, and whoever you came to see.
    const affected = changes && inside ? inside.benches.filter((b) => b.fn.k !== 'class' && (changes.altered(inside.id, inside.fns.indexOf(b.fn)) || changes.relies(inside.id, inside.fns.indexOf(b.fn)))) : [];      // in a pull request, those it concerns come first
    const at = inside ? [...affected, ...jobs.front(inside.id).map((r) => inside.benches.find((b) => b.fn === r.f && r.f.k !== 'class')).filter(Boolean)] : [], here = wanted && inside?.benches.includes(wanted) ? [wanted] : [];
    const spots = [...new Set([...here, ...at])]; wanted = null;
    hands.forEach((h, i) => { const b = h.bench = spots[i]; h.root.visible = Boolean(b); if (!b) return; h.dress(workerLook(inside.id + nameOf(b.fn), colourOf(inside))); h.position.set(b.x + Math.sin(b.r) * 0.62, 0, b.z + Math.cos(b.r) * 0.62); h.home = h.heading = b.r + Math.PI; h.root.rotation.y = h.heading; });
  }
  for (const h of hands) if (h.root.visible) { if (talkingTo === h) { h.face(you.position.x, you.position.z); h.play('Idle'); } else { h.heading = h.home; h.play('Work'); } }
  for (const r of replay.on ? [] : runners) {
    if (chatting(r)) continue;
    if (r.path?.length && dist(r.position, you.position) < 120) { r.follow(dt, 2.4); continue; }
    if ((r.rest = (r.rest ?? Math.random() * 2) - dt) > 0) { if (r.root.visible) r.play('Hold'); continue; }
    r.rest = 1.5 + Math.random() * 3;
    const outOf = (m) => (changes ? changes.out(m.id) : m.out), from = modules.filter((m) => outOf(m).length && dist(m.door, you.position) < 75);      // real imports near you
    if (!from.length) { r.root.visible = false; continue; }
    const a = from[Math.floor(Math.random() * from.length)], ends = outOf(a).map((id) => byId.get(id)).filter((b) => dist(a.door, b.door) < 130);
    if (!ends.length) continue;
    const b = ends[Math.floor(Math.random() * ends.length)], path = byTrack(a, b) ?? nav.path(a.door, b.door);
    if (!path) continue;
    if (!r.root.visible || dist(r.position, you.position) > 60) { r.position.set(a.door.x, 0, a.door.z); r.root.visible = true; r.path = path; } else r.path = dist(r.position, a.door) < 3 ? path : nav.path(r.position, b.door);
    r.trip = [a, b];
  }
  for (const c of cast) { const d = dist(c.position, you.position); if (d < 7) c.face(you.position.x, you.position.z); else c.heading = c.home; c.play('Idle'); }
  seen.setFromProjectionMatrix(sight.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const p of people.all) {
    if (temple && !p.aloft && !(ride.on && (p === you || p === claude))) p.position.y = groundAt(p.position.x, p.position.z);
    const d = dist(p.position, you.position); body.center.copy(p.position).setY(p.position.y + 1.2);
    const far = p !== you && (d > 95 || (d > 14 && !seen.intersectsSphere(body)));       // those near you still cast a shadow into view
    p.detail(d < 30);
    if (p.far !== far) { p.far = far; p.root.children.forEach((c) => { c.visible = !far; }); }
    if (!far && p.root.visible) p.update(dt);
  }
}

/** Claude keeps beside you, and stands still while anyone is talking. */
function updateClaude(dt) {
  const here = !claude.away && !replay.on;
  if (here && !claude.root.visible && !ride.on) claude.join(you, look.yaw, nav);
  claude.root.visible = here && !(donkey && talkingTo === donkey && shot.at > 0.35);       // it would stand in front of the load
  if (!here) return;
  if (ride.on) { ride.escort(dt, you, claude, talkingTo === claude); return; }
  if (talkingTo) { claude.path = null; claude.play('Idle'); const at = talkingTo === claude ? you : talkingTo; claude.face(at.position.x, at.position.z); } else claude.walkBeside(you, look.yaw, nav, dt);
}

function findTarget() {
  const p = you.position, options = [];
  if (replay.on || ride.on) { target = null; return; }
  const add = (d, reach, text, run, at) => { if (d < reach) options.push({ score: d / reach, text, run, at }); };
  if (journey.state === 'paused' && courier.root.visible) add(dist(p, courier.position), 6, `Carry on with the ${journey.story.guide.name.toLowerCase()}`, tellStop, courier.position);
  for (const l of world.levers) add(dist(p, l.position), 2.7, `${sim.up[l.id] ? 'Stop' : 'Start'} ${l.name}`, () => pull(l), l.position);
  for (const c of cast) if (c.root.visible) add(dist(p, c.position), 4.4, `Talk to the ${c.info.name.toLowerCase()}`, () => askCast(c), c.position);
  for (const { name, position, g } of together.found) if (!g.person.aloft && !together.writingTo(g)) add(dist(p, position), 4, `Talk to ${name.replace(' (test user)', '')}`, () => together.talkTo(g), position);
  if (paths?.on) for (const g of paths.near()) add(dist(p, g.at), 3.4, g.text, g.run, g.at);
  if (inside) { for (const b of inside.benches) add(dist(p, b), 1.9, hands.some((h) => h.bench === b) ? `Talk to ${nameOf(b.fn)}` : nameOf(b.fn), () => askBench(inside, b), b); }
  if (!inside || temple) for (const k of keepers) if (k.module) add(dist(p, k.position), 3, `Talk to the keeper of ${k.module.name}`, () => askKeeper(k.module, k), k.position);
  for (const r of runners) if (r.trip && r.root.visible) add(dist(p, r.position), 2.2, 'Talk to the runner', () => converse({ kind: 'run', from: r.trip[0].id, to: r.trip[1].id }, r), r.position);
  for (const [id, list] of [['worker', workers], ['visitor', owners]]) for (const c of list) if (c.root.visible) add(dist(p, c.position), 2.4, `Talk to the ${jobs.person({ kind: 'crew', id }).name.toLowerCase()}`, () => converse({ kind: 'crew', id }, c), c.position);
  elders.offer(add, p);
  if (donkey) add(dist(p, donkey.position), 3, circuit ? 'Look at the pack robot\'s load' : 'Look at the donkey\'s load', lookAtDonkey, donkey.position);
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
  for (const c of [...cast, ...elders.all, courier, claude, ...workers, ...together.labelled]) { const d = dist(c.position, you.position); if (c.root.visible && d < (c.shownFrom ?? 34) && Math.abs(c.position.y - you.position.y) < 60 && $('start').hidden && look.rise < 0.3 && shot.at < 0.2 && target?.at !== c.position) place(c.tag, c.position, c.position.y + (c.tall ? c.tall + 0.4 : 2.35)); else c.tag.hidden = true; }
  if (replay.on) runners.forEach((r, i) => { if (r.root.visible) place(replay.tags[i], r.position, r.tall ? r.tall + 0.4 : 2.25); else replay.tags[i].hidden = true; });
  if (target && look.rise < 0.3 && shot.at < 0.2) {
    if (shownPrompt !== target.text) { shownPrompt = target.text; $('prompt').replaceChildren(el('kbd', { textContent: 'E' }), target.text); }
    place($('prompt'), target.at, (target.at.label ?? (target.at.fn ? 1.75 : 2.4)) + (temple ? groundAt(target.at.x, target.at.z) : 0));
  } else $('prompt').hidden = true;
}
const about = (p) => p.about || data.landmarks.filter((l) => l.z < p.z0 && l.z > p.z1).map((l) => l.of).join(', ');
const PLACE_NAMES = Object.fromEntries([...data.landmarks.map((l) => [l.id, [l.title, l.of]]), ...data.plazas.map((p) => [`square ${p.id}`, [p.name, about(p)]])]), quay = first('entrance').id, gate = first('login')?.id;
let shownWhere = '';
function updateWhere() {
  if (temple) { const [a, b, color] = world.where(you.position, inside); if (a + b !== shownWhere) { shownWhere = a + b; $('where').querySelector('b').textContent = a; $('where').querySelector('span').textContent = b; $('where').style.borderLeft = color ? `8px solid ${color}` : ''; } return; }
  const { x, z } = you.position; let a, b; const ward = inside ? jobs.ward(inside.id) : world.wardAt(x, z), sides = [-12, 12].map((s) => world.wardAt(s, z));
  if (inside) { a = inside.name; b = `${districtOf.get(inside.district).label}, ${ward.name}. ${num(inside.lines)} lines${inside.benches.length < inside.fns.length ? `, ${inside.benches.length} of ${inside.fns.length} functions and types on show` : ''}`; } else if (z > -22) [a, b] = PLACE_NAMES[quay]; else if (gate && z > -31) [a, b] = PLACE_NAMES[gate]; else {
    const d = data.districts.find((q) => x > q.x0 && x < q.x1 && z < q.z0 && z > q.z1), s = data.plazas.find((q) => z < q.z0 && z > q.z1);
    if (d) { a = ward?.name ?? d.label; const n = d.modules.filter((id) => !byId.get(id).absent).length; b = `${ward?.of ? `${capital(ward.of)}. ` : ""}${d.label}, ${n} ${n === 1 ? 'unit' : 'units'}`; } else if (s) [a, b] = PLACE_NAMES[`square ${s.id}`]; else { a = 'The avenue'; b = sides[0] && sides[1] && sides[0] !== sides[1] ? `${sides[0].name} to the west, ${sides[1].name} to the east` : (sides[0] ?? sides[1])?.name ?? ''; }
  }
  if (a + b !== shownWhere) { shownWhere = a + b; $('where').querySelector('b').textContent = a; $('where').querySelector('span').textContent = b; $('where').style.borderLeft = ward ? `8px solid ${ward.color}` : ''; }
}

/** What you can do with the building you are at, at the bottom of the screen. It stays a little longer than it takes to appear, so it doesn't flicker. */
const touch = matchMedia('(hover: none)');                             // no E key there, and on a narrow screen the person may be out of the picture
let hereAt = null, shownHere = '';
function updateHere() {
  const standing = (m) => (m && !m.absent ? m : null), close = inside ?? standing(nearestModule(4)); hereAt = close ?? (standing(nearestModule(7)) === hereAt ? hereAt : null);
  const m = hereAt ?? linked, over = look.over && look.over !== linked;       // while connections show, they can be hidden from anywhere
  const show = m && !over && !ride.on && !replay.on && !paths?.on && ['start', 'talk', 'card', 'code', 'map', 'levers', 'help'].every((id) => $(id).hidden), fn = show && paths?.within(m.id), asks = show && touch.matches && target?.text, state = show ? JSON.stringify([m.id, linked === m, fn, asks]) : '';
  if (state === shownHere) return;
  const box = $('here'), had = [...box.querySelectorAll('button')].indexOf(document.activeElement); shownHere = state; box.hidden = !show; if (!show) { if (had >= 0) canvas.focus({ preventScroll: true }); return; }
  const does = (text, run, key) => el('button', { onclick: (e) => { if (e.detail) canvas.focus({ preventScroll: true }); run(); } }, text, ...(key ? [el('kbd', { textContent: key })] : []));       // after a click, the keys walk again
  box.querySelector('b').textContent = m.name;
  box.querySelector('.row').replaceChildren(...(asks ? [does(asks, () => target?.run())] : []), does('About it', () => showModule(m)), does(linked === m ? 'Hide connections' : 'Connections', () => showLinks(m), 'C'), does('Ask Claude', () => askClaude({ ref: { kind: 'module', id: m.id } })), ...(fn ? [does('What if', () => paths.begin(fn))] : []));
  if (had >= 0) (box.querySelectorAll('button')[had] ?? box.querySelector('button')).focus({ preventScroll: true });
}

// ---- search and map ----
const input = $('find').querySelector('input');
const index = modules.flatMap((m) => [{ text: m.name, sub: districtOf.get(m.district).label, m, rank: 0 }, ...m.fns.map((f) => ({ text: f.o ? `${f.o}.${f.n}` : f.n, sub: m.id, m, f, rank: 1 }))]);
function search() {
  const q = input.value.trim().toLowerCase().replaceAll(' ', '_');
  const found = q.length < 2 ? [] : index.filter((i) => i.text.toLowerCase().includes(q)).sort((a, b) => a.rank - b.rank || a.text.length - b.text.length).slice(0, 8);
  $('hits').replaceChildren(...found.map((h) => el('button', { onclick: async () => { $('hits').hidden = true; input.value = ''; input.blur(); did('find'); if (h.m.absent) await timebar.to(timebar.timeline.nearest(h.m.id, timebar.at)); if (h.m.absent) return; if (h.f?.planned) { meet({ kind: 'fn', id: h.m.id, fn: h.m.fns.indexOf(h.f) }); return; } travel(h.m); if (h.f) showCode({ module: h.m.id, a: h.f.a, b: h.f.b }); else showModule(h.m); } }, h.text, el('small', { textContent: h.m.absent ? `${h.sub}, not standing now` : h.sub }))));
  $('hits').hidden = !found.length;
}
input.oninput = search;
input.onkeydown = (e) => { if (e.key === 'Enter') $('hits').querySelector('button')?.click(); };

const map = $('map').querySelector('canvas'), mg = map.getContext('2d'), scale = Math.min(map.width / (62 - data.north), 4.4), full = map.width;
map.width = Math.round((62 - data.north) * scale); const chart = temple ? new TempleMap(map, world, colourOf) : null; $('map').style.maxWidth = `${(1192 * map.width) / full}px`;   // a short city gets a narrower map
const mx = (z) => (-z + 4) * scale, my = (x) => map.height / 2 + x * scale;
/** Where someone goes on the map. */
const onMap = (p) => (chart ? chart.to(p) : [mx(p.z), my(p.x)]);
function drawMap(hover) {
  if (chart) chart.draw(hover); else drawStreets(hover);
  const dot = (p, c) => { const [x, y] = onMap(p); mg.fillStyle = '#fff'; mg.beginPath(); mg.arc(x, y, 17, 0, 7); mg.fill(); mg.fillStyle = c; mg.beginPath(); mg.arc(x, y, 12, 0, 7); mg.fill(); };
  for (const p of elders.all) dot(p.position, '#7a5a34');
  if (courier.root.visible) dot(courier.position, '#f2bd4e'); dot(you.position, '#ff2e5f');
  mg.textAlign = 'left'; mg.textBaseline = 'middle'; mg.font = '700 23px Ubuntu, sans-serif'; for (const { id, name, position: p } of together.found) { const colour = hueOf(id), [x, y] = onMap(p); dot(p, colour); mg.lineWidth = 6; mg.strokeStyle = '#fff'; mg.strokeText(name, x + 24, y); mg.fillStyle = colour; mg.fillText(name, x + 24, y); }
}
function drawStreets(hover) {
  const [land, road, sea, plot, still, ink] = circuit ? ['#08121d', '#0d1a28', '#03070d', '#ffffff0d', '#2b3d50', '#cfe6f7'] : ['#dde6f2', '#f7f9fd', '#2f9fc0', '#ffffff88', '#c3ccd9', '#0a377d'], tint = (color) => (circuit ? `#${neon(color).getHexString()}` : color);
  mg.fillStyle = land; mg.fillRect(0, 0, map.width, map.height);
  mg.fillStyle = road; mg.fillRect(0, my(-7), map.width, 14 * scale);
  mg.fillStyle = sea; mg.fillRect(0, 0, mx(0), map.height);
  for (const b of data.boroughs) { mg.globalAlpha = 0.2; mg.fillStyle = tint(b.color); for (const [x0, z0, x1, z1] of b.areas) mg.fillRect(mx(z1), my(x0), (z1 - z0) * scale, (x1 - x0) * scale); mg.globalAlpha = 1; }
  for (const d of data.districts) { mg.fillStyle = plot; mg.fillRect(mx(d.z0), my(d.x0), (d.z0 - d.z1) * scale, (d.x1 - d.x0) * scale); }
  for (const m of modules) { mg.fillStyle = m === hover ? '#ff2e5f' : changes ? TINT[changes.status(m.id)] ?? still : tint(colourOf(m)); mg.fillRect(mx(m.z + m.d / 2), my(m.x - m.w / 2), m.d * scale, m.w * scale); }
  const shown = data.landmarks.filter((l) => l.map);
  for (const { x, z, map: { size } } of shown) { mg.fillStyle = '#46c3d7'; mg.beginPath(); mg.arc(mx(z), my(x), size * scale, 0, 7); mg.fill(); }
  mg.fillStyle = ink; mg.font = '500 24px Ubuntu, sans-serif'; mg.textBaseline = 'middle';
  for (const b of data.boroughs) {                // names stand beyond each borough's outer edge
    const side = b.signs[0]?.[0] ?? 1, zs = b.areas.flatMap(([, z0, , z1]) => [z0, z1]), edge = side * Math.max(...b.areas.flatMap(([x0, , x1]) => [Math.abs(x0), Math.abs(x1)])), wide = Math.max(130, (Math.max(...zs) - Math.min(...zs)) * scale - 10);
    mg.textAlign = 'center'; mg.fillStyle = tint(b.color); mg.font = '700 29px Ubuntu, sans-serif';
    if (!b.districts.length) { mg.save(); mg.translate(mx((Math.max(...zs) + Math.min(...zs)) / 2), my(-60)); mg.rotate(-Math.PI / 2); mg.fillText(b.name, 0, 0); mg.restore(); continue; }
    const lines = [], mid = mx((Math.max(...zs) + Math.min(...zs)) / 2);
    for (const word of b.name.split(' ')) { const next = lines.length ? `${lines.at(-1)} ${word}` : word; if (lines.length && mg.measureText(next).width <= wide) lines[lines.length - 1] = next; else lines.push(word); }
    lines.forEach((line, i) => mg.fillText(line, mid, my(edge) + (side < 0 ? -20 - (lines.length - 1 - i) * 32 : 26 + i * 32)));
  }
  mg.fillStyle = ink;
  mg.textAlign = 'center'; mg.font = '700 23px Ubuntu, sans-serif';
  for (const { x, z, map: { text, dy } } of shown) mg.fillText(text, mx(z), my(x) + dy);
}
function toggleLevers() { if ($('levers').hidden) { ['map', 'help', 'talk', 'card'].forEach((id) => { $(id).hidden = true; }); talkingTo = null; drawLevers(); open('levers'); $('levers').querySelector('li button').focus(); } else shut('levers'); }
/** Load the page again: this city, a change in it, or its timeline at a commit ('' for the latest). */
const goTo = ({ change = null, time = null } = {}) => { const to = new URLSearchParams(location.search); to.set('city', data.id); for (const [key, value] of [['change', change], ['time', time]]) if (value === null) to.delete(key); else to.set(key, value); location.search = to; };
function toggleHistory() {
  if (!$('history').hidden) { shut('history'); return; }
  if (replay.on) replay.leave(); for (const id of ['map', 'help', 'talk', 'card', 'levers', 'pulls', 'plans', 'together']) if (!$(id).hidden) shut(id);
  open('history'); openTimeline({ $, el, city: data.id, go: () => goTo({ time: '' }) });
}
/** The panel to ask for a change in. With an id, to alter that plan. */
function showPlans(more = {}) {
  if (replay.on) replay.leave(); for (const id of ['map', 'help', 'talk', 'card', 'levers', 'history', 'pulls', 'spec', 'together']) if (!$(id).hidden) shut(id);
  open('plans'); openPlans({ $, el, city: data.id, current: data.change?.id, ...more, go: (change) => { if (change === wantedChange) location.reload(); else goTo({ change }); } });
}
function togglePulls() { if (!$('pulls').hidden) { shut('pulls'); return; } if (replay.on) replay.leave(); for (const id of ['map', 'help', 'talk', 'card', 'levers', 'history', 'plans', 'together']) if (!$(id).hidden) shut(id); open('pulls'); choosePull({ $, el, city: data.id, current: data.change?.id, go: (change) => goTo({ change }) }); }
function toggleMap() { if ($('map').hidden) { drawMap(); $('mapname').textContent = `${temple ? 'The front gate is at the bottom.' : circuit ? 'The edge with the sockets is on the left.' : 'The harbour is on the left.'} You are the red dot.`; open('map'); } else shut('map'); }
function atMap(e) {
  const b = map.getBoundingClientRect();
  if (chart) { const { p, m } = chart.at(((e.clientX - b.left) / b.width) * map.width, ((e.clientY - b.top) / b.height) * map.height), [name, more] = world.where(p, m); return { m, name: `${name}. ${more}`, to: m ?? p }; }
  const z = -(((e.clientX - b.left) / b.width) * map.width) / scale + 4, x = (((e.clientY - b.top) / b.height) * map.height - map.height / 2) / scale;
  const m = modules.find((q) => Math.abs(q.x - x) < q.w / 2 + 0.6 && Math.abs(q.z - z) < q.d / 2 + 0.6);
  if (m) return { m, name: `${m.name}. ${districtOf.get(m.district).label}, ${jobs.ward(m.id).name}`, to: m };
  const d = data.districts.find((q) => x > q.x0 && x < q.x1 && z < q.z0 && z > q.z1), ward = world.wardAt(x, z), l = data.landmarks.find((q) => Math.hypot(q.x - x, q.z - z) < 16);
  return { name: [l?.of, ward && `${ward.name} (${ward.of})`, !l && d?.label].filter(Boolean).join('. '), to: { x, z } };
}
map.onpointermove = (e) => { const h = atMap(e); drawMap(h.m); $('mapname').textContent = h.name || 'Open ground'; };
map.onclick = (e) => { const { to } = atMap(e); const open_ = to.door ? to : nav.centre(nav.open(to.x, to.z)); shut('map'); did('find'); travel(open_); };

// ---- others in the city ----
const recall = (key) => { try { return localStorage.getItem(key); } catch { return null; } };        // private windows may refuse
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* it only lasts for this visit */ } };
const mirror = new Mirror({ $, el, people, you, recall, remember, changed: () => together.showFace() });
const together = new Together({ $, el, mirror, scene, people, clawd, you, claude, ride, data, change: wantedChange, past, modules, travel, nav, recall, remember, camera, ground: groundAt, world: temple ? TEMPLE : circuit ? CIRCUIT : '', open: () => showTogether(), openFace: () => showFace(), clear: clearFor, shut, short: (id) => jobs.short(id) }), invited = together.invited();
function clearFor(what) { if (replay.on) replay.leave(); for (const id of ['menu', 'map', 'help', 'talk', 'card', 'levers', 'history', 'pulls', 'plans', 'spec', 'start', 'together', 'chat', 'face']) if (id !== what && !$(id).hidden) shut(id); }
function showTogether() { clearFor('together'); together.show(); }
function showFace() { clearFor('face'); open('face'); mirror.open(); }

// ---- start ----
$('bElder').onclick = () => { shut('menu'); elders.visit(); }; $('bFace').hidden = circuit; $('bFace').onclick = showFace; $('bPulls').onclick = togglePulls; $('bPlan').onclick = () => ($('plans').hidden ? showPlans() : shut('plans')); $('bTime').onclick = toggleHistory; $('bTogether').onclick = () => ($('together').hidden ? showTogether() : shut('together')); $('bAsk').onclick = () => askClaude(); $('bMap').onclick = toggleMap; $('bRide').onclick = () => { toggleRide(); renderer.domElement.focus({ preventScroll: true }); }; $('bLevers').onclick = toggleLevers;
$('bHelp').onclick = () => open('help');
// The menu goes away when something is chosen from it, but stays for the settings, and for a look at another panel from the bar.
$('bMenu').onclick = () => {
  if (!$('menu').hidden) { shut('menu'); return; }
  for (const id of ['map', 'help', 'levers', 'history', 'pulls', 'plans', 'spec', 'together']) if (!$(id).hidden) shut(id);
  open('menu'); $('menu').scrollTop = 0; $(temple ? 'bHelp' : 'bPlan').focus({ preventScroll: true });
};
$('menu').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.closest('.pick')) shut('menu'); }, true);
$('tools').addEventListener('click', (e) => { if (!e.target.closest('#bMenu')) $('menu').hidden = true; }, true);
new MutationObserver(() => $('bMenu').setAttribute('aria-expanded', !$('menu').hidden)).observe($('menu'), { attributeFilter: ['hidden'] });
for (const box of document.querySelectorAll('.stories')) box.prepend(...data.stories.map((s, i) => el('button', { textContent: s.button, className: i || box.closest('#menu') ? '' : 'go', onclick: () => startJourney(s) })),
  ...data.stories.filter((s) => s.replay).map((s) => el('button', { textContent: s.replay.button, onclick: () => startReplay(s) })));
$('bFree').before(el('button', { textContent: 'Walk through a pull request', hidden: Boolean(changes), onclick: () => { $('start').hidden = true; togglePulls(); } }));
$('bFree').before(el('button', { textContent: 'Plan a change with Claude', hidden: Boolean(changes), onclick: () => { $('start').hidden = true; showPlans(); } }));
$('bFree').before(el('button', { textContent: 'Watch the city grow, merge by merge', hidden: Boolean(changes), onclick: () => { $('start').hidden = true; toggleHistory(); } }));
if (!data.stories.length) $('bFree').className = 'go';
$('bLevers').hidden = $('leverHelp').hidden = $('leverKey').hidden = !data.levers.length;
document.title = `${data.title} city`; $('mCity').querySelector('p').textContent = `You are in ${data.title}.`; $('start').querySelector('h1').textContent = `Walk through ${data.title}`;
if (data.traffic) $('traffic').ariaLabel = `${data.traffic.many} in the city`; else $('invented').remove();
for (const p of document.querySelectorAll('.others')) p.replaceChildren(...cities.filter((c) => c.id !== data.id).flatMap((c, i) => [i ? ', ' : 'Other cities: ', el('a', { href: `?city=${encodeURIComponent(c.id)}`, textContent: c.title })]));
if (!data.stories.length) $('bFree').textContent = 'Start exploring';
// ---- which world the code stands in ----
for (const box of document.querySelectorAll('.worlds')) {
  box.replaceChildren(...[['', 'City'], [CIRCUIT, 'Circuit'], [TEMPLE, 'Temple']].map(([id, name]) => { const here = id === (world.name ?? ''); return el('button', { textContent: name, ariaPressed: String(here), disabled: id === TEMPLE && Boolean(noTemple), onclick: () => { if (here) return; const to = new URLSearchParams(location.search); if (id) to.set('world', id); else to.delete('world'); location.search = to; } }); }));
  if (noTemple) box.after(el('p', { className: 'small', textContent: noTemple === 'versions' ? 'Pull requests, plans and the timeline aren’t drawn in the temple yet.' : `This code doesn’t fit in the temple yet: ${noTemple}.` }));
}
if (temple) {
  $('bLevers').hidden = true;
  for (const b of document.querySelectorAll('.stories button:not(#bFree):not(#stepsAgain)')) b.hidden = true;         // those lead to what is only in the city
  document.body.classList.add('temple'); document.title = `${data.title} temple`; $('mCity').querySelector('p').textContent = `You are in ${data.title}, as a temple.`;
  $('intro').textContent = `The same ${modules.length} modules, standing as a temple. The gates are what nothing else imports. No import ever leads outwards, so what lies deepest is at the summit. Each pillar is a function, and a tree grows where no test reaches. Ask the people at the doors, as in the city.`;
}
if (circuit) { document.body.classList.add('circuit'); document.title = `${data.title} circuit`; $('mCity').querySelector('p').textContent = `You are in ${data.title}, as a circuit board.`; document.querySelector('.folk').textContent = 'robot'; document.querySelector('.mount').textContent = 'hoverboard'; }
const scenery = circuit ? 'board' : 'city', folk = circuit ? 'robots' : 'people';
$('bFree').onclick = () => { shut('start'); works?.summary(); };
if (!temple) $('intro').textContent = data.change?.plan ? `This is the ${scenery} with a plan in it: ${data.change.title}. None of it is built. ${circuit ? 'What would stay the same is dim, new parts are only outlines, and what would change or go shines.' : 'What would stay the same is nearly white, new buildings are see-through, and what would change or go stands out.'} Ask the ${folk} there what it would change for them.` : data.change ? `This is the ${scenery} with ${data.change.number ? `pull request #${data.change.number}` : 'a change'} in it: ${data.change.title}. ${circuit ? 'What stays the same is dim, and what is new, changed or removed shines.' : 'What stays the same is nearly white, and what is new, changed or removed stands out.'} Ask the ${folk} there what it changes for them.` : `${circuit ? `Every part on this board is one of ${modules.length} modules, in the place where its building stands in the city. The tracks are the imports, and walking into a part shows its functions.` : `Every building is one of ${modules.length} modules, drawn from the code and grouped into ${data.boroughs.length} ${data.boroughs.length === 1 ? 'borough' : 'boroughs'}.`} Ask the ${folk} at the doors what their code does, who uses it and what breaks without it. ${(data.invite ?? '').replace('the people', `the ${folk}`)}`;
$('commit').textContent = `Built from ${data.commit ? `commit ${data.commit}${data.edited ? ' with uncommitted changes' : ''}` : 'files outside version control'}: ${num(modules.reduce((s, m) => s + m.lines, 0))} lines, ${num(modules.reduce((s, m) => s + m.out.length, 0))} imports between modules.`;

// ---- names in the sky ----
const sky = new SkyNames(scene, world.areas ?? areasOf(data), { calm, ground: groundAt, glow: circuit ? neon : null });
function nameSky(on) { sky.on = on; $('bSky').setAttribute('aria-pressed', on); remember('sky', on ? 'on' : 'off'); }
$('bSky').onclick = () => nameSky(!sky.on); nameSky(recall('sky') === 'on');

// ---- time of day ----
const moody = Object.keys(light.moods).length > 1;                    // a circuit board has no evening
for (const e of document.querySelectorAll('.moody')) e.hidden = !moody;
const press = (kind, value) => { for (const b of document.querySelectorAll(`[data-${kind}]`)) b.setAttribute('aria-pressed', b.dataset[kind] === value); };
function setMood(name) { light.set(name); world.setNight(light.mood.night); press('light', name); }
function changeMood(name) {
  if (name === light.name) return;
  remember('light', name); $('fade').style.opacity = 1;
  setTimeout(() => { setMood(name); $('fade').style.opacity = 0; }, 260);
}
function setQuality(name) { light.quality(name === 'best'); press('quality', name); }
function setSound(on) { voices.on = on; if (!on) voices.stop(); press('sound', on ? 'on' : 'off'); const hush = $('talk').querySelector('.hush'); if (hush) hush.textContent = on ? 'Mute' : 'Unmute'; }
function chooseSound(on) { setSound(on); remember('sound', on ? 'on' : 'off'); }
for (const b of document.querySelectorAll('[data-sound]')) b.onclick = () => chooseSound(b.dataset.sound === 'on');
setSound(recall('sound') !== 'off'); voices.load().then((found) => { $('voicing').hidden = $('soundKey').hidden = $('soundHelp').hidden = !found; });
for (const b of document.querySelectorAll('[data-light]')) b.onclick = () => changeMood(b.dataset.light);
for (const b of document.querySelectorAll('[data-quality]')) b.onclick = () => { pace.done = true; $('slow').hidden = true; remember('quality', b.dataset.quality); setQuality(b.dataset.quality); };
// The best picture is what you get until you choose. If it is slow, the Menu says what would help.
const pace = { done: Boolean(recall('quality')), frames: 0, time: 0, skip: 45 };
function watchPace(ms) {
  if (pace.done || document.hidden || ms > 400) return;
  if (pace.skip > 0) { pace.skip -= 1; return; }
  pace.frames += 1; pace.time += ms;
  if (pace.time < 4000) return;
  if (pace.time / pace.frames > 30) { $('slow').hidden = false; pace.done = true; }
  else if (!$('start').hidden) { pace.time = pace.frames = 0; } else pace.done = true;
}
setMood(light.moods[new URLSearchParams(location.search).get('light')] ? new URLSearchParams(location.search).get('light') : light.moods[recall('light')] ? recall('light') : 'day');
setQuality(recall('quality') === 'faster' ? 'faster' : 'best');
claude.away = recall('claude') === 'away';

// ---- first steps ----
// Nothing opens by itself after the first time. The start screen is for the first visit to each city, and the first steps
// for the first visit to any. Their progress lasts as long as the tab, so a reload carries on.
const visited = `visited ${data.id}`, known = Boolean(recall(visited));
const thisTime = { get() { try { return sessionStorage.getItem('steps'); } catch { return null; } }, set(value) { try { sessionStorage.setItem('steps', value); } catch { /* nor does this */ } } };
let entered = known;
function enter() { if (entered || !$('start').hidden) return; entered = true; remember(visited, 'yes'); thisTime.set(progress.keep); remember('steps', 'over'); }
const busiest = modules.reduce((best, m) => (m.in.length + m.out.length > (best ? best.in.length + best.out.length : 0) ? m : best), null);
const greeter = cast.reduce((best, c) => (!best || dist(c.position, you.position) < dist(best.position, you.position) ? c : best), null);
const progress = new Progress(firstSteps({ person: greeter?.info.name.toLowerCase(), example: busiest?.name }), thisTime.get() ?? recall('steps'));
let walked = 0, shownSteps = '', dotted = null, insisted = false;       // dotted: the trail to the greeter, while it is there. insisted: asked for in the middle of a story
function did(id) { if (progress.did(id)) thisTime.set(progress.keep); }
/** Your own steps count. Jumps, and being led by a guide, don't. */
function countWalk(from) { if (!ride.on && !you.trailing && (keys.size || you.path?.length)) walked += Math.min(1, dist(from, you.position)); if (walked > 4) did('walk'); }
function updateSteps() {
  enter();
  if ($('route').hidden) insisted = false;
  // Whoever is with a guide needs nothing else yet. The guide waits at 15, so further off than 20 you have gone your own way.
  const now = progress.now, led = !$('route').hidden && !insisted && (journey.auto || dist(courier.position, you.position) < 20);
  const shown = !replay.on && $('start').hidden && !led && (Boolean(now) || progress.finished);
  const lead = shown && now?.id === 'talk' && greeter && !ride.on;
  if (lead && !trail && !dotted) { trailTo(nav.centre(nav.open(greeter.position.x, greeter.position.z + 2))); dotted = trail; }
  if (!lead && dotted) { if (trail === dotted) trailTo(null); dotted = null; }
  const state = JSON.stringify([shown, now?.id, [...progress.done]]);
  if (state === shownSteps) return;
  shownSteps = state; $('steps').hidden = !shown;
  $('steps').querySelector('ol').replaceChildren(...progress.steps.map((s) => el('li', { className: s === now ? 'now' : progress.done.has(s.id) ? 'done' : '' },
    el('b', { textContent: s.title }), ...(progress.done.has(s.id) ? [el('span', { className: 'unseen', textContent: ' (done)' })] : []), ...(s === now ? [el('p', {}, ...pieces(s.how).map(([text, key]) => (key ? el('kbd', { textContent: text }) : text)))] : []))));
  $('steps').querySelector(':scope > p').hidden = !progress.finished; $('stepsClose').textContent = progress.finished ? 'Close' : 'Skip';
}
$('stepsClose').onclick = () => { progress.close(); thisTime.set(progress.keep); renderer.domElement.focus({ preventScroll: true }); };
$('stepsAgain').onclick = () => { progress.again(); walked = 0; insisted = true; thisTime.set(progress.keep); };

function size() { moveCamera.down = -1; light.size(innerWidth, innerHeight); if (world.screen) renderer.getDrawingBufferSize(world.screen.value); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); flow.dot.value = Math.tan(THREE.MathUtils.degToRad(WIDE / 2)) * 2 / innerHeight; }
addEventListener('resize', size); size();

function step(dt) {
  clock += dt; if (!calm.matches) flow.clock.value += dt; paths?.tick(dt);
  const { x, z } = you.position; movePlayer(dt); countWalk({ x, z }); updateJourney(dt);
  const p = you.position;
  const within = (m, by) => Math.abs(p.x - m.x) < m.w / 2 + by && Math.abs(p.z - m.z) < m.d / 2 + by;
  if (ride.on && (p.y > (inside?.h ?? 0) + 2 || !inside)) inside = null;                        // the roof shuts once you are out through it
  else if (temple) inside = world.inside(p, inside);
  else if (!inside || !within(inside, 0.3)) inside = modules.find((m) => within(m, -0.05)) ?? null;        // the doorstep counts as whichever side you came from
  world.openRoof(inside);
  updateTraffic(dt); donkey?.step(dt, queueNow(), you.position, talkingTo === donkey); updateClaude(dt); elders.step(dt, $('talk').hidden ? null : talkingTo); together.step(dt); updateCrowd(dt); ride.draw(dt, you); findTarget(); world.tick(clock, dt);
  if (trail && dist(p, trail.to) < 3) trailTo(null);
  for (const b of [...beams]) { b.t += dt / 3.2; b.curve.getPoint(Math.min(1, b.t), b.mesh.position); if (b.t >= 1) { scene.remove(b.mesh); beams.splice(beams.indexOf(b), 1); } }
  if (temple && !ride.on) you.position.y += (groundAt(you.position.x, you.position.z) - you.position.y) * Math.min(1, dt * 14);
  moveCamera(dt); sky.tick(dt, camera, replay.on || Boolean(paths?.on) || shot.at > 0.05); works?.tick?.(); paths?.film(dt); updateLabels(); together.find(ride.on || look.rise > 0.3, $('start').hidden && !replay.on && shot.at < 0.2 && $('map').hidden); updateWhere(); updateHere(); updateSteps();
  if (!$('start').hidden) {                      // the view from the sea, before you land
    const a = 0.5 + 0.06 * Math.sin(clock * 0.13);
    if (temple) { const { from, to } = world.view(clock); camera.position.copy(from); camera.lookAt(to); light.follow(0, 120); } else {
      camera.position.set(-12 + 120 * Math.sin(a), 50, -40 + 120 * Math.cos(a)); camera.lookAt(-34, 6, -96);
      light.follow(0, -50);
    }
  }
}
if (changes) works = new (data.change.plan ? Planned : Works)({ city: data.id, ghosts: world.ghosts, plans: showPlans, $, el, scene, changes, byId, jobs, talk, shut, showCode, look, recall, meet: (ref) => { asked = null; meet(ref); }, askClaude: (about, q) => (q ? (showClaude(true), putToClaude(about, q)) : askClaude(about)), back: wantedTime !== null ? 'Back to the timeline' : 'Leave', leave: () => goTo({ time: wantedTime }) });
if (!temple) Paths.load({ bare: circuit, $, el, scene, camera, canvas, home, north: data.north, byId, you, look, talk, shut, showCode, clear: clearTheWay, recentre: () => { moveCamera.down = -1; }, busy: () => replay.on || ride.on || journey.state === 'walk' || journey.state === 'talk', still: () => { look.touched = clock; }, steering: () => ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown'].some((k) => keys.has(k)) }).then((found) => { paths = found; });
let last = performance.now();
renderer.setAnimationLoop((now) => { const dt = Math.min(0.05, Math.max(0, now - last) / 1000), then = last; last = now; watchPace(now - then); step(dt); light.render(dt, world.surfaces); });
window.city = { world, elders, voices, together, mirror, get changes() { return changes; }, get timebar() { return timebar; }, get works() { return works; }, get paths() { return paths; }, ride, toggleRide, flyTo, claude, askClaude, replay, startReplay, cast, keepers, askCast, askKeeper, askBench, converse, meet, jobs, hands, runners, shot, light, sim, pull, startAll, leverOf, toggleLevers, owners, workers, get donkey() { return donkey; }, you, courier, journey, look, modules, byId, nav, renderer, scene, camera, step, travel, showModule, showLinks, startJourney, nextStop, data, placeOf, get inside() { return inside; }, get target() { return target; }, light, surfaces: world.surfaces, setMood, setQuality, render: () => light.render(0, world.surfaces) };   // for the browser test
if (past) {
  nav.keep();                                                          // what is always there. The buildings come and go
  timebar = new TimeBar({ $, el, scene, data, home, byId, jobs, talk, shut, showCode, look, recall, calm, stand: world.stand, meet: (ref) => { asked = null; meet(ref); }, askClaude, go: goTo, moved: (bar) => {
    changes = bar.changes; works = bar.works; clearLinks(); trailTo(null); inside = null; crowdAt = -9; for (const k of keepers) { k.module = null; k.root.visible = false; } for (const r of runners) { r.path = r.trip = null; r.root.visible = false; }
    for (const c of cast) if (c.info.module) c.root.visible = !byId.get(c.info.module).absent;
    if (!ride.on) { const p = nav.centre(nav.open(you.position.x, you.position.z)); if (nav.blocked[nav.cell(you.position.x, you.position.z)]) you.position.set(p.x, 0, p.z); you.path = null; }
    data.moment = `${bar.changes.change.title}. ${bar.changes.summary()}`;
    const { commit } = bar.timeline.steps[bar.at], to = new URLSearchParams(location.search); to.set('time', commit); history.replaceState(null, '', `?${to}`);   // a reload, or coming back, finds the same merge
  } });
  await timebar.show(timebar.timeline.find(wantedTime), true);
}
$('load').remove(); $('tools').hidden = $('where').hidden = false; $('start').hidden = known || past || invited;
if (known && !past) works?.summary();
if (invited) showTogether(); else together.resume();
(known || past ? renderer.domElement : $('start').querySelector('.stories button:not([hidden])')).focus({ preventScroll: true });
