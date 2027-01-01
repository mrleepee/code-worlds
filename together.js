// The others in the city, each with their own Claude beside them: being in a meeting, drawing who is in it, and the panel.
// Whoever opens the city is in the meeting of this computer at once, or in the one they joined with an invitation before.
// together.py is the other end. company.js knows what is said and where to draw it. Only this page's own whereabouts and what you write in the chat are sent, never code, or what you ask Claude.
import { Chat } from './chat.js';
import { ChatBox } from './chatbox.js';
import { colourOf, heard, howFar, invitation, linkTo, noteOn, readInvitation, Surroundings, viewOf, Walk } from './company.js';
import { makeClaude } from './companion.js';
import { Finder } from './finder.js';
import { lookWith, readFace } from './likeness.js';
import { ROLES, workerLook } from './looks.js';
import { answering, Replies } from './replies.js';
import { MOST, Tester } from './testers.js';
import { Double } from './visitor.js';

const EACH = 200, HIDDEN = 2000, LOST = 12000, FAR = 90, AWAY = 180000, ANSWERS = 4000;               // milliseconds between messages, and before those who aren't heard of are taken away; metres from which a name shows; milliseconds without a touch before you count as away, and in which your other window must stir
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); }), now = () => performance.now() / 1000;
/** Everyone sees the same face for the same name, in the clothes of a visitor. */
const lookOf = (name) => ({ ...workerLook(`visitor ${name}`), parts: ROLES.you.parts, wear: ROLES.you.wear, coat: ROLES.you.coat, trousers: ROLES.you.trousers });

/** One person's line to a meeting, with what they hear in the chat. The page has one for you, and one for each test user. With `kept` from an earlier line, they come back as the same person. */
class Line {
  constructor(meeting, kept = null) { this.meeting = meeting; this.me = kept?.key === meeting.key ? kept.me : null; this.chat = new Chat(); }
  send(body, more = {}) { return fetch(`${this.meeting.at}/meeting`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.meeting.key}` }, body: JSON.stringify({ me: this.me, ...body }), ...more }); }
  /** Tell how someone is, and hear about the others and what they said: `news` has the messages that are new. The status is 0 if the meeting can't be reached. */
  async exchange(said) {
    if (this.over) return { status: 0, said: null, news: [] };         // or they would come in again as someone new
    try {
      const { since } = this.chat, r = await this.send({ said, since }, { signal: AbortSignal.timeout(8000) }), told = await r.json(); let news = [];
      if (r.ok && !this.over) { if (since && told.me !== this.me) this.chat.reset(null); else news = this.chat.take(told); this.me = told.me; this.id = told.id; }      // a meeting that began again counts its messages afresh
      return { status: r.status, said: told, news };
    } catch { return { status: 0, said: null, news: [] }; }
  }
  /** Say something, or open, join or leave a room, as chat.py has it. */
  async act(wish) { if (!this.me) return { status: 0 }; try { const r = await this.send({ do: wish }, { signal: AbortSignal.timeout(8000) }); return { status: r.status, said: await r.json() }; } catch { return { status: 0 }; } }
  /** Show your own face, or get somebody else's. */
  async face(wish) { if (!this.me) return null; try { const r = await fetch(`${this.meeting.at}/face`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.meeting.key}` }, body: JSON.stringify({ me: this.me, ...wish }), signal: AbortSignal.timeout(8000) }); return r.ok ? await r.json() : null; } catch { return null; } }
  bye() { this.over = true; if (this.me) this.kept = { key: this.meeting.key, me: this.me }; if (this.me) this.send({ leave: true }, { keepalive: true }).catch(() => {}); this.me = null; }
}

export class Together {
  constructor(world) {
    Object.assign(this, world);                                       // $, el, mirror, scene, people, clawd, you, claude, ride, data, change, past, modules, travel, nav, recall, remember, camera, ground, world, open, clear, shut, short
    this.near = new Surroundings(this.data.id, this.modules); this.guests = new Map(); this.spare = []; this.testers = []; this.stopping = new AbortController(); this.meeting = null; this.trouble = ''; this.saved = `together ${this.data.id}`;
    this.mine = { view: viewOf(this.change, this.past), commit: /^[0-9a-f]{1,40}$/.test(this.data.commit ?? '') ? this.data.commit : '', world: this.world };
    this.finder = new Finder({ $: this.$, el: this.el, scene: this.scene, camera: this.camera, goTo: (id) => { const g = this.guests.get(id); if (g) this.goTo(g); } }); this.box = new ChatBox(this);
    try { this.kept = JSON.parse(sessionStorage.getItem('here')); sessionStorage.removeItem('here'); } catch { /* you come in as someone new */ }       // taken out, because a copy of this tab is someone else
    addEventListener('pagehide', () => { this.gone = true; this.run = null; this.line?.bye(); this.kept = this.line?.kept; try { if (this.kept) sessionStorage.setItem('here', JSON.stringify(this.kept)); } catch { /* as above */ } for (const t of this.testers) t.link?.bye(); }); addEventListener('hashchange', () => { if (this.invited()) this.open(); });
    addEventListener('pageshow', (e) => { this.gone = false; if (e.persisted) try { sessionStorage.removeItem('here'); } catch { /* as above */ } if (e.persisted && this.meeting) this.start(); });
    this.touched = performance.now(); for (const kind of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focus']) addEventListener(kind, () => { this.touched = performance.now(); }, { passive: true, capture: true });
    this.own = new Set(); this.windows = new BroadcastChannel('code-worlds people'); this.windows.onmessage = ({ data }) => this.fromWindow(data);
    document.addEventListener('visibilitychange', () => { if (this.meeting) this.start(); });
  }

  // ---- the meeting ----
  /** Whether the page was opened with an invitation. It is taken out of the address, and nobody joins before they press Join. */
  invited() {
    const found = location.hash.includes('together=') && readInvitation(location.href); if (!found) return false;
    history.replaceState(null, '', location.pathname + location.search); this.offered = found; return true;
  }
  /** Your name in this tab, or the last one you used, or the one git has. */
  get name() { let here = null; try { here = sessionStorage.getItem('name'); } catch { /* only the last one, then */ } return here || this.recall('name') || this.known || 'Someone'; }
  set name(to) { this.remember('name', to); try { sessionStorage.setItem('name', to); } catch { /* it is the same in every tab */ } }
  /** On opening the city: into the meeting you joined before, or else the one on this computer, unless you chose to be alone. */
  async resume() {
    let kept = {}; try { kept = JSON.parse(this.recall(this.saved)) ?? {}; } catch { /* nothing kept that can be used */ }
    if (kept.alone) return;
    const meeting = readInvitation(kept.invitation ?? ''); if (meeting) this.join(meeting); else await this.goHome(true);
  }
  /** The invitation to the meeting on this computer, from serve.py. */
  async home() {
    try { const r = await fetch('together', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }), said = r.ok ? await r.json() : null; if (said?.name) this.known = said.name; return said && readInvitation(said.invitation); } catch { return null; }
  }
  async goHome(quiet = false) {
    const meeting = await this.home(); if (this.meeting) return;
    if (meeting) { if (!quiet) this.remember(this.saved, '{}'); this.join(meeting, true); } else if (!quiet) { this.trouble = 'This only works while the city runs with the newest python3 serve.py.'; this.draw(); }
  }
  join(meeting, local = false) {
    if (this.meeting) this.leave();
    if (!local && !this.recall('name') && this.known) this.name = this.known;     // serve.py isn't asked again when you come back to a team's meeting
    Object.assign(this, { meeting, local, trouble: '', offered: null }); if (!local) this.remember(this.saved, JSON.stringify({ invitation: invitation(meeting) }));
    this.start();
  }
  leave(trouble = '') {
    this.dismiss(); this.line?.bye(); this.kept = null; this.line = this.meeting = this.run = null; this.trouble = trouble;
    for (const id of [...this.guests.keys()]) this.away(id); this.draw();
  }
  beAlone() { this.leave(); this.remember(this.saved, JSON.stringify({ alone: true })); }
  /** Tell how you are and hear about the others, again and again. Starting afresh ends an older round, which may be asleep. */
  async start() {
    if (this.gone) return;                                             // the browser may keep the page for when you come back to it
    const mine = this.run = {}; let failed = 0; if (!this.line || this.line.over || this.line.meeting !== this.meeting) { this.line = new Line(this.meeting, this.kept); this.kept = null; } this.draw();
    while (this.run === mine) {
      const began = performance.now(), { status, said, news } = await this.line.exchange(this.tell());
      if (this.run !== mine) return;
      if (status === 200 && Array.isArray(said?.others)) { failed = 0; this.trouble = ''; this.last = performance.now(); this.greetWindows(); this.take(said.others); this.tellFace(said.face ?? 0); for (const l of news) this.finder.say(l.by, l.text, now()); } else if (this.local && status !== 400) {
        failed++; this.trouble = 'I can’t reach the meeting. Is serve.py still running?';                       // it may have been started again, with a new meeting
        const now_ = await this.home(); if (this.run !== mine) return;
        if (now_ && (now_.key !== this.meeting.key || now_.at !== this.meeting.at)) { this.meeting = now_; this.line = new Line(now_); }
      } else if (status >= 400 && status < 500 || status === 503) {
        if (status === 403) this.remember(this.saved, '{}');
        this.line.me = null; this.leave(said?.text ? String(said.text).slice(0, 200) : 'The meeting turned you away.'); return;
      } else { failed++; this.trouble = 'I can’t reach the meeting. Trying again…'; }
      this.draw(); await wait(failed ? Math.min(10000, 500 * 2 ** failed) : Math.max(20, (document.hidden ? HIDDEN : EACH) - (performance.now() - began)));
    }
  }
  // ---- faces: the meeting has yours only while you show it, and each of theirs is fetched once ----
  /** Your face is another one now, or is shown to them or no longer. */
  showFace() { this.faceSent = null; this.shown = ''; this.draw(); }
  async tellFace(there) {
    const { line } = this, mine = this.mirror.shown; if ((!mine && !there) || (this.faceSent?.line === line && this.faceSent.me === line.me && (there > 0) === Boolean(mine))) return;
    if (this.faceSent?.line === line && this.faceSent.me === line.me && performance.now() - this.faceSent.at < 60000) return;      // on its way, or this meeting doesn't know about faces
    this.faceSent = { line, me: line.me, at: performance.now() }; await line.face({ show: mine });
  }
  async faceFor(g, o) {
    const { line } = this, { id, face } = o; g.face = face; const got = face ? await line.face({ of: id }) : null, said = readFace(got?.face); if (face && !got) setTimeout(() => { if (g.face === face) g.face = -1; }, 5000);       // ask again a little later
    if (this.guests.get(id) !== g || g.face !== face) return; const plain = lookOf(g.told.name); g.person.dress(said ? { ...lookWith(plain, said), parts: plain.parts } : plain);
  }
  tell() {
    const m = this.near.nearest(this.you.position), { claude } = this;
    return { name: this.name, ...this.mine, by: this.near.names.get(m), t: Math.round(performance.now()), at: this.near.tell(m, this.you), flying: this.ride.on, asleep: document.hidden, away: document.hidden || performance.now() - this.touched > AWAY, claude: claude.root.visible ? this.near.tell(m, claude) : null, thinking: Boolean(claude.mood?.thinking) };
  }
  take(others) {
    const here = new Set();
    for (const said of others.slice(0, 40)) {
      const o = heard(said); if (!o) continue;
      let g = this.guests.get(o.id); if (g && g.told.name !== o.name) { this.away(o.id); g = null; } g ??= this.welcome(o); const m = this.near.known.get(o.by), t = now(); here.add(o.id);
      Object.assign(g, { told: o, known: Boolean(m) }); if (g.face !== o.face) this.faceFor(g, o); if (!m) continue;
      if (o.world !== this.mine.world && [o.world, this.mine.world].includes('temple')) { g.double ??= new Double(this.nav, o.id); g.double.be(m, o.flying); continue; }      // the same building stands elsewhere there. A city and a circuit board have the same plots
      if (g.double) Object.assign(g, { double: null, walk: new Walk(), beside: new Walk() });
      g.walk.add(o.t, t, { ...this.near.find(m, o.at), up: o.flying });
      if (o.claude) g.beside.add(o.t, t, { ...this.near.find(m, o.claude), up: o.flying });
    }
    for (const id of [...this.guests.keys()]) if (!here.has(id)) this.away(id);
  }

  // ---- test users, who are played in this page but come in through the meeting like anyone else ----
  addTester() { if (!this.meeting || this.testers.length >= MOST) return; const t = new Tester(this, (kept) => new Line(this.meeting, kept)); this.testers.push(t); t.run(); this.draw(); }
  dismiss() { for (const t of this.testers.splice(0)) { const { id } = t; t.leave(); if (this.guests.has(id)) this.away(id); } this.stopping.abort(); this.stopping = new AbortController(); this.choosing = null; }
  /** Whoever you are chatting with stands still for you, if you are beside them. */
  company(t) {
    const g = this.guests.get(t.id), room = this.box.open && this.line?.chat?.rooms.get(this.box.room); if (!g?.known || !room || room.id === 0 || !room.members.includes(t.id)) return null;
    const { x, z } = this.you.position, p = t.body.position; return Math.hypot(x - p.x, z - p.z) < 7 ? this.you.position : null;
  }

  // ---- your own other windows, which are people in the meeting too, with nobody at them while you write here ----
  toWindows(news) { this.windows.postMessage({ key: this.meeting?.key, from: this.line?.id, ...news }); }
  /** Once for each time you come into a meeting: the windows of this browser learn which people they are. */
  greetWindows() { const { me, id } = this.line; if (this.greeted === me) return; const was = this.greetedAs; if (this.greeted) this.box.forget(); this.greeted = me; this.greetedAs = id; this.own.clear(); this.toWindows({ kind: 'here', ask: true, was }); }
  /** What another window of this browser says. No other site can say anything here. */
  fromWindow({ key, from, kind, ask, was, to, room, text, on, name }) {
    if (this.gone || !this.line?.id || key !== this.meeting?.key || from === this.line.id) return;
    if (kind === 'here') { if (was !== from) this.own.delete(was); this.own.add(from); if (ask) this.quit(from); this.shown = ''; if (ask) this.toWindows({ kind: 'here' }); }
    if (kind === 'write' && to === this.line.id) {
      this.standIn ??= new Replies({ first: `${this.name}’s Claude`, who: () => this.line?.me, body: () => ({ city: this.data.id, name: 'Claude', away: this.name, at: this.near.last?.id ?? null }), tell: (news) => this.toWindows({ kind: 'answer', name: `${this.name}’s Claude`, ...news }),
        say: async (where, words) => (await this.line?.act({ say: words.slice(0, 1500), room: where }))?.status === 200 });
      this.standIn.hear(room, text);
    }
    if (kind === 'answer') { clearTimeout(this.stirs?.get(from)); this.box.answering(from, name, { room, on, text }); }
  }
  /** They can't be writing any more. */
  quit(id) { if (this.stirs?.has(id)) { clearTimeout(this.stirs.get(id)); this.stirs.delete(id); } this.box.gone(id); }
  playable(id) { return this.own.has(id) || this.testers.some((t) => t.id === id); }

  // ---- talking ----
  /** You wrote something here: have whoever Claude plays answer it, if it is for them. */
  async call(line, id, text) {
    for (let i = 0; i < 20 && !line.chat.rooms.has(id); i++) await wait(100);       // a room that was just opened
    const room = line.chat.rooms.get(id), { x, z } = this.you.position, far = (g) => (g.at ? Math.hypot(g.at.x - x, g.at.z - z) : Infinity); if (!room || this.line !== line) return;
    const playable = [...this.guests.values()].filter((g) => this.playable(g.id)).sort((a, b) => far(a) - far(b)).map((g) => ({ id: g.id, first: g.told.name.replace(' (test user)', '') }));
    for (const { id: who, first } of answering(text, room, { playable, present: [...this.guests.values()].filter((g) => this.playable(g.id) || !g.told.away).map((g) => g.id) })) {
      const tester = this.testers.find((t) => t.id === who); if (tester) { tester.replies.hear(id, text); continue; }
      this.stirs ??= new Map(); clearTimeout(this.stirs.get(who)); this.toWindows({ kind: 'write', to: who, room: id, text });
      this.stirs.set(who, setTimeout(() => this.box.answering(who, first, { room: id, text: `${first} is your other window, and the browser has put it to sleep. Look at it once, then write again.` }), ANSWERS));
    }
  }
  /** Open the room with just the two of you. */
  async talkTo(g) {
    const { line } = this, had = line?.chat.with(g.id); this.shut('together'); if (had) { this.openChat(had.id); return; }
    const { status, said } = await line?.act({ open: '', with: [g.id], public: false }) ?? {}; if (status === 200) { this.box.coming = said.room; this.openChat(said.room); }
  }
  /** Whether the chat is open at the room with just them. */
  writingTo(g) { return this.box.open && this.box.room !== 0 && this.line?.chat.with(g.id)?.id === this.box.room; }
  openChat(room = null) { this.clear('chat'); this.box.show(room); this.draw(); }

  // ---- in the city ----
  welcome(o) {
    const g = this.spare.pop() ?? this.body(), look = lookOf(o.name); g.person.dress(look);
    Object.assign(g, { id: o.id, walk: new Walk(), beside: new Walk(), double: null, at: null, face: 0 }); g.person.tag.textContent = o.name; g.person.tag.style.background = colourOf(o.id); g.person.way = this.line.id < o.id ? 1 : -1;
    this.guests.set(o.id, g); return g;
  }
  body() {
    const person = this.people.make(ROLES.you, this.scene), claude = makeClaude(this.people, this.scene, this.clawd), carpet = this.ride.make(); this.scene.add(carpet);
    for (const p of [person, claude]) { p.root.visible = false; p.shownFrom = FAR; p.tag = this.el('span', { className: 'name guest', hidden: true }); this.$('names').append(p.tag); }
    carpet.visible = false; return { person, claude, carpet };
  }
  away(id) { const g = this.guests.get(id); this.guests.delete(id); this.quit(id); this.hide(g); this.spare.push(g); }
  hide(g) { g.person.root.visible = g.claude.root.visible = g.carpet.visible = false; g.person.tag.hidden = g.claude.tag.hidden = true; }
  get labelled() { return [...this.guests.values()].flatMap((g) => [g.person, g.claude]); }
  /** Those you can bump into. */
  get solid() { return [...this.guests.values()].filter((g) => !g.told.flying).map((g) => g.person); }
  step(dt) {
    const t = now(); if (this.guests.size && performance.now() - this.last > LOST) { for (const id of [...this.guests.keys()]) this.away(id); this.draw(); }
    for (const tester of this.testers) tester.body.step(dt, this.company(tester));
    for (const g of this.guests.values()) {
      const at = g.known && this.whereIs(g, t, dt); if (!at) { this.hide(g); continue; }
      const { told } = g, up = at.y - this.ground(at.x, at.z) > 0.02; g.at = at; this.put(g.person, at, dt, up); g.carpet.visible = up; g.carpet.position.set(at.x, at.y - 0.05, at.z); g.person.surfing = up; g.carpet.rotation.y = g.person.root.rotation.y;
      const by = told.claude && (g.double ? this.settle({ ...g.double.claude.position, heading: g.double.claude.heading }, at.high) : this.level(g.beside.at(t))); g.claude.root.visible = Boolean(by); if (!by) continue;
      this.put(g.claude, by, dt, up); g.claude.fly?.(up); if (g.claude.mood.thinking !== told.thinking) g.claude.think(told.thinking);
      g.claude.tag.textContent = `${told.name.replace(' (test user)', '')}’s Claude${told.thinking ? ', looking in the code' : ''}`;
    }
  }
  /** On the ground, unless they fly. The ground may differ a little between two versions of the code. */
  level(at) { if (!at) return null; const y = this.ground(at.x, at.z); return { ...at, y: at.up ? Math.max(y, at.y) : y }; }
  /** Between the ground and high above the roof. */
  settle(at, high = 0) { const y = this.ground(at.x, at.z); return { ...at, high, y: y + high }; }
  whereIs(g, t, dt) { if (!g.double) return this.level(g.walk.at(t)); const at = g.double.step(dt); return at && this.settle(at, at.up ? at.high * Math.max(6, at.over - this.ground(at.x, at.z)) : 0); }
  put(p, at, dt, up) {
    p.aloft = up;
    const covered = p.root.visible ? Math.hypot(at.x - p.position.x, at.z - p.position.z) : 0;
    p.root.visible = true; p.position.set(at.x, at.y, at.z); p.heading = at.heading; p.stride(up ? 0 : covered, dt);
  }
  /** Everyone who can be found in this city, for the map and the finder. */
  get found() { return [...this.guests.values()].filter((g) => g.person.root.visible).map((g) => ({ id: g.id, name: g.told.name, position: g.person.position, ground: this.ground(g.person.position.x, g.person.position.z), g })); }
  /** After the camera has moved: from above, the finder says who is where, instead of the names above their heads. */
  find(air, clear) { const { found } = this; this.finder.draw(found, this.you.position, { air, clear, now: now() }); if (air) for (const { g } of found) g.person.tag.hidden = g.claude.tag.hidden = true; }
  /** To the open ground beside them. */
  goTo(g) { const { at } = g; if (at) this.travel(this.nav.centre(this.nav.open(at.x + 1.6, at.z + 1.2))); }

  // ---- the panel ----
  show() { this.shown = ''; this.$('together').hidden = false; this.draw(); this.$('together').querySelector('.go, li button, input')?.focus({ preventScroll: true }); }
  /** Where someone is, for the list. It goes by the building they are at. */
  where(g) { return this.own.has(g.id) ? `Your other window. ${this.whereabouts(g, { ...g.told, away: false })}` : this.whereabouts(g, g.told); }
  whereabouts(g, told) {
    const note = noteOn(told, this.mine, g.known), at = g.known && g.at; if (!at) return `${note[0].toUpperCase()}${note.slice(1)}`;
    const m = this.near.known.get(g.told.by), { x, z } = this.you.position, far = howFar(Math.hypot(at.x - x, at.z - z)); if (g.double) return `${g.told.flying ? 'Flying over' : 'At the door of'} ${this.short(m.id)}, ${note}`;
    return `${g.told.flying ? 'Flying over' : 'By'} ${this.short(m.id)}, ${far}${note === 'here with you' ? '' : `; ${note}`}`;
  }
  draw() {
    const { $, el } = this, n = this.guests.size, chat = this.line?.chat; this.box.draw();                       // first, because it marks what you see as read
    const waiting = chat?.waiting ?? 0, label = JSON.stringify([n, waiting]);
    if (label !== this.label) {
      this.label = label; const b = $('bTogether'); b.replaceChildren(n ? `People ${n + 1}` : 'People', ...(waiting ? [el('i', { className: 'new', textContent: waiting })] : [])); b.setAttribute('aria-pressed', n > 0);
      if (waiting) b.setAttribute('aria-label', `People, ${n + 1} here, ${waiting} new ${waiting === 1 ? 'message' : 'messages'}`); else b.removeAttribute('aria-label');
    }
    if ($('together').hidden) return;
    const box = $('together').querySelector('div'), state = JSON.stringify([this.meeting, this.trouble, this.offered, this.testers.length, waiting, [...this.guests.values()].map((g) => [g.id, g.told.name, g.known, chat?.unread.get(chat.with(g.id)?.id)])]);
    if (state !== this.shown) { this.shown = state; this.build(box, n, waiting); }
    for (const [id, small] of this.places ?? []) { const g = this.guests.get(id), text = g && this.where(g); if (g && small.textContent !== text) small.textContent = text; }
  }
  build(box, n, waiting) {
    const { $, el } = this, chat = this.line?.chat, say = (text, props = {}) => el('p', { textContent: text, ...props }), alert_ = (text) => (text ? [say(text, { className: 'told', role: 'alert' })] : []); this.places = new Map();
    if (!this.meeting || this.offered) { this.drawDoor(box, say, alert_(this.trouble)); return; }
    const held = box.contains(document.activeElement) ? document.activeElement : null, does = held?.dataset.does, more = box.querySelector('details.invited'), about = box.querySelector('details.you'), count = this.testers.length;
    const button = (id, text, run, cls = '', news = 0) => { const b = el('button', { className: cls, onclick: run }, text, ...(news ? [' ', el('i', { className: 'new', textContent: news, title: 'New messages' })] : [])); b.dataset.does = id; return b; };
    if (!this.who) { this.who = el('input', { type: 'text', maxLength: 30, autocomplete: 'off', onchange: () => { const to = this.who.value.trim(); if (to) this.name = to; else this.who.value = this.name; } }); this.who.dataset.does = 'name'; this.who.onkeydown = (e) => { if (e.key === 'Enter') this.who.blur(); }; }
    if (held !== this.who) this.who.value = this.name;
    const link = linkTo(this.meeting, this.data.id, location.origin + location.pathname);
    const copy = button('copy', 'Copy the invitation', async () => { try { await navigator.clipboard.writeText(link); copy.textContent = 'Copied'; } catch { copy.after(el('input', { readOnly: true, value: link, ariaLabel: 'Invitation' })); } });
    const row = (g) => {
      const small = el('small'), dot = el('i', { className: 'dot' }); dot.style.background = colourOf(g.id); this.places.set(g.id, small); const words = [el('b', {}, dot, g.told.name), small], go = () => { const at = this.guests.get(g.id); $('together').hidden = true; if (at) this.goTo(at); };
      return el('li', {}, g.known ? button(`go ${g.id}`, el('span', {}, ...words), go, 'person') : el('div', {}, ...words), ...(g.known ? [button(`to ${g.id}`, 'Go to', go)] : []), button(`chat ${g.id}`, 'Chat', () => { const at = this.guests.get(g.id); if (at) this.talkTo(at); }, '', chat?.unread.get(chat.with(g.id)?.id)));
    };
    box.replaceChildren(...alert_(this.trouble), n ? el('ul', {}, ...[...this.guests.values()].map(row)) : say(count ? 'The test user is on the way in.' : 'Nobody else is here yet. Whoever opens this city is here with you at once.'),
      el('div', { className: 'row' }, ...(n ? [button('room', 'Open the chat', () => this.openChat(), 'go', waiting)] : []), ...(count < MOST ? [button('visitor', count ? 'Add another test user' : 'Add a test user', () => this.addTester(), n ? '' : 'go')] : []), ...(count ? [button('home', count > 1 ? 'Send the test users home' : 'Send the test user home', () => { this.dismiss(); this.draw(); })] : [])),
      ...(count || n ? [] : [say('A test user is a made-up colleague, played by your Claude Code. They walk about the city, and answer when you write to them.', { className: 'small' })]),
      about ?? el('details', { className: 'you' }, el('summary', { textContent: 'You and this meeting' }), el('div')), ...(this.local ? [more ?? this.drawInvited(say)] : []));
    box.querySelector('details.you > div').replaceChildren(el('label', {}, 'Your name', this.who), ...(this.local ? [] : [say('You are here every time you open this city, until you leave the meeting.', { className: 'small' })]),
      el('div', { className: 'row' }, ...(this.mine.world === 'circuit' ? [] : [button('face', this.mirror.face ? (this.mirror.shown ? 'Your face, which they see' : 'Your face, which only you see') : 'Make your own face', () => this.openFace())]), ...(this.local ? [button('alone', 'Be on my own', () => this.beAlone())] : [copy, button('leave', 'Leave this meeting', () => { this.leave(); this.goHome(); })])), say(this.told, { className: 'small' }));
    if (held) (held.isConnected && box.contains(held) ? held : box.querySelector(`[data-does="${does}"]`))?.focus({ preventScroll: true });
  }
  get told() { return 'The others see your name, where you are, which commit or pull request you are in, whether you see the code as a city, a circuit board or a temple, whether your Claude is looking something up, and whether you are away from the window. What you write in the chat goes to the people in that room, through the meeting, which forgets it when it stops. If you made your own face and let them see it, they get its shape and a small picture of your skin, until you leave. Your code, what you ask Claude and the answers stay on your computer.'; }
  /** Where to paste an invitation, for those already here. */
  drawInvited(say) {
    const { el } = this, where = el('input', { type: 'text', required: true, placeholder: 'Paste an invitation', ariaLabel: 'Invitation', autocomplete: 'off', spellcheck: false }), problem = say('', { className: 'told', role: 'alert', hidden: true });
    return el('details', { className: 'invited' }, el('summary', { textContent: 'Meet people on other computers' }), el('form', { onsubmit: (e) => { e.preventDefault(); const meeting = readInvitation(where.value); if (meeting) { this.join(meeting); return; } problem.textContent = 'That isn’t an invitation. It looks like an address with a long key at the end.'; problem.hidden = false; } },
      say('Only windows on this computer are in this meeting. One of you runs a meeting that all of you can reach, as the README describes. Join it once, and you are there whenever you open this city.', { className: 'small' }), where, problem, el('div', { className: 'row' }, el('button', { textContent: 'Join' }))));
  }
  /** Before you are in a meeting: you have an invitation, or chose to be alone, or there is no meeting to be had. */
  drawDoor(box, say, trouble) {
    const { el, offered } = this, name = el('input', { type: 'text', maxLength: 30, required: true, value: this.name, ariaLabel: 'Your name', autocomplete: 'off' });
    const form = el('form', { onsubmit: (e) => { e.preventDefault(); if (!name.value.trim()) return; this.name = name.value.trim(); if (offered) this.join(offered); else this.goHome(); } }, el('label', {}, 'Your name', name),
      el('div', { className: 'row' }, el('button', { className: 'go', textContent: offered ? 'Join' : 'Be with the others' }), ...(offered ? [el('button', { type: 'button', textContent: 'Not now', onclick: () => { this.offered = null; this.shut('together'); if (!this.meeting) this.resume(); } })] : [])));
    box.replaceChildren(...trouble, say(offered ? `You are invited to a meeting at ${offered.at}. After you join, you are there whenever you open this city, until you leave it.` : 'You are on your own in this city.'), form, say(this.told, { className: 'small' }));
  }
}
