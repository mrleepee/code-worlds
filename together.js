// The others in the city, each with their own Claude beside them: being in a meeting, drawing who is in it, and the panel.
// Whoever opens the city is in the meeting of this computer at once, or in the one they joined with an invitation before.
// together.py is the other end. company.js knows what is said and where to draw it. Only this page's own whereabouts are sent, never code, questions or answers.
import { heard, invitation, linkTo, noteOn, readInvitation, Surroundings, viewOf, Walk } from './company.js';
import { ask } from './asking.js';
import { makeClaude } from './companion.js';
import { ROLES, workerLook } from './looks.js';
import { rug } from './ride.js';
import { NAMES, Visitor } from './visitor.js';

const EACH = 200, HIDDEN = 2000, LOST = 12000, FAR = 90;               // milliseconds between messages, and before those who aren't heard of are taken away; metres from which a name shows
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); }), now = () => performance.now() / 1000;
/** Everyone sees the same face for the same name, in the clothes of a visitor. */
const lookOf = (name) => ({ ...workerLook(`visitor ${name}`), parts: ROLES.you.parts, coat: ROLES.you.coat, trousers: ROLES.you.trousers });

/** One person's line to a meeting. The page has one for you, and another for a test user. */
class Line {
  constructor(meeting) { this.meeting = meeting; this.me = null; }
  send(body, more = {}) { return fetch(`${this.meeting.at}/meeting`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.meeting.key}` }, body: JSON.stringify({ me: this.me, ...body }), ...more }); }
  /** Tell how someone is, and hear about the others. The status is 0 if the meeting can't be reached. */
  async exchange(said) {
    if (this.over) return { status: 0, said: null };                   // or they would come in again as someone new
    try { const r = await this.send({ said }, { signal: AbortSignal.timeout(8000) }), told = await r.json(); if (r.ok && !this.over) { this.me = told.me; this.id = told.id; } return { status: r.status, said: told }; } catch { return { status: 0, said: null }; }
  }
  bye() { this.over = true; if (this.me) this.send({ leave: true }, { keepalive: true }).catch(() => {}); this.me = null; }
}

export class Together {
  constructor(world) {
    Object.assign(this, world);                                       // $, el, scene, people, clawd, you, claude, ride, data, change, past, modules, travel, nav, recall, remember, open, talk, shut, talkingTo, showModule, short
    this.near = new Surroundings(this.data.id, this.modules); this.guests = new Map(); this.spare = []; this.meeting = null; this.trouble = ''; this.saved = `together ${this.data.id}`;
    this.mine = { view: viewOf(this.change, this.past), commit: /^[0-9a-f]{1,40}$/.test(this.data.commit ?? '') ? this.data.commit : '' };
    addEventListener('pagehide', () => { this.gone = true; this.run = null; this.line?.bye(); this.visitor?.line?.bye(); }); addEventListener('hashchange', () => { if (this.invited()) this.open(); });
    addEventListener('pageshow', (e) => { this.gone = false; if (e.persisted && this.meeting) this.start(); });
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
    this.dismiss(); this.line?.bye(); this.line = this.meeting = this.run = null; this.trouble = trouble;
    for (const id of [...this.guests.keys()]) this.away(id); this.draw();
  }
  beAlone() { this.leave(); this.remember(this.saved, JSON.stringify({ alone: true })); }
  /** Tell how you are and hear about the others, again and again. Starting afresh ends an older round, which may be asleep. */
  async start() {
    if (this.gone) return;                                             // the browser may keep the page for when you come back to it
    const mine = this.run = {}; let failed = 0; if (!this.line || this.line.over || this.line.meeting !== this.meeting) this.line = new Line(this.meeting); this.draw();
    while (this.run === mine) {
      const began = performance.now(), { status, said } = await this.line.exchange(this.tell());
      if (this.run !== mine) return;
      if (status === 200 && Array.isArray(said?.others)) { failed = 0; this.trouble = ''; this.last = performance.now(); this.take(said.others); } else if (this.local && status !== 400) {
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
  tell() {
    const m = this.near.nearest(this.you.position), { claude } = this;
    return { name: this.name, ...this.mine, by: this.near.names.get(m), t: Math.round(performance.now()), at: this.near.tell(m, this.you), flying: this.ride.on, asleep: document.hidden, claude: claude.root.visible ? this.near.tell(m, claude) : null, thinking: Boolean(claude.mood?.thinking) };
  }
  take(others) {
    const here = new Set();
    for (const said of others.slice(0, 40)) {
      const o = heard(said); if (!o) continue;
      let g = this.guests.get(o.id); if (g && g.told.name !== o.name) { this.away(o.id); g = null; } g ??= this.welcome(o); const m = this.near.known.get(o.by), t = now(); here.add(o.id);
      Object.assign(g, { told: o, known: Boolean(m) }); if (!m) continue;
      g.walk.add(o.t, t, { ...this.near.find(m, o.at), claude: o.claude && this.near.find(m, o.claude) });
      if (o.claude) g.beside.add(o.t, t, this.near.find(m, o.claude));
    }
    for (const id of [...this.guests.keys()]) if (!here.has(id)) this.away(id);
  }

  // ---- a test user, who is played in this page but comes in through the meeting like anyone else ----
  async addVisitor() {
    if (this.visitor || !this.meeting) return;
    const taken = [...this.guests.values()].map((g) => g.told.name), name = NAMES.find((n) => !taken.includes(n)) ?? NAMES[0], { x, z } = this.you.position;
    const v = this.visitor = new Visitor({ modules: this.modules, nav: this.nav, at: this.nav.centre(this.nav.open(x + 3, z - 3)), name }), near = new Surroundings(this.data.id, this.modules), stop = v.stop = new AbortController();
    this.draw(); this.prepare(v, stop.signal);
    while (this.visitor === v && this.meeting) {
      if (this.gone) { await wait(EACH); continue; }
      if (!v.line || v.line.over || v.line.meeting !== this.meeting) v.line = new Line(this.meeting);
      const m = near.nearest(v.position), { status } = await v.line.exchange({ name, ...this.mine, by: near.names.get(m), t: Math.round(performance.now()), at: near.tell(m, v), flying: false, asleep: document.hidden, claude: near.tell(m, v.claude), thinking: v.thinking });
      if (this.visitor !== v) { v.line.bye(); return; }
      await wait(status === 200 ? EACH : 2000);
    }
  }
  /** Claude picks where they go, once. Until then, or without Claude Code, they go from building to building. */
  async prepare(v, signal) {
    const { root, id } = this.data, of = (file) => { const path = file.replace(/^\.\//, ''); return root === '.' || !root ? path : path.replace(`${root}/`, ''); };
    v.preparing = true;
    await ask({ city: id, name: v.name.split(' ')[0] }, (news) => {
      if (news.kind === 'looking' || signal.aborted) return;
      const n = news.kind === 'done' && Array.isArray(news.stops) ? v.plan(news.stops, of) : 0; v.trouble = n ? '' : news.kind === 'error' ? news.text : 'Claude chose places that this city has no building for.';
    }, signal, (_, how) => fetch('visitor', how));
    v.preparing = false; this.draw();
  }
  dismiss() { const v = this.visitor; if (!v) return; this.visitor = null; v.stop.abort(); v.line?.bye(); if (v.line?.id) { const g = this.guests.get(v.line.id); if (g) this.away(g.id); } this.draw(); }
  /** The test user as this page sees them, once they have come in. */
  get visiting() { const g = this.visitor && this.guests.get(this.visitor.line?.id); return g?.person.root.visible ? g : null; }
  talkToVisitor() {
    const g = this.visiting, v = this.visitor; if (!g) return;
    const { now: at } = v, name = v.name.split(' ')[0], hello = `Hi, I’m ${name}, a test user. I go round this city as someone from your team would, with a Claude of my own.`;
    const text = at?.wonders ? v.path ? `I’m on my way to ${this.short(at.m.id)}. I want to know: ${at.wonders}` : `I asked my Claude: ${at.wonders} It told me: ${at.finds}` : `${hello} ${v.preparing ? 'My Claude is still reading the code, so for now I’m just looking round.' : v.trouble ? `I only walk about, because my Claude couldn’t help: ${v.trouble}` : ''}`;
    this.talk({ who: v.name, of: 'played by Claude', person: g.person, title: at?.wonders ? `What brings you ${v.path ? 'out' : 'here'}?` : 'Who are you?', text, options: [at && [`About ${this.short(at.m.id)}`, () => { this.shut('talk'); this.showModule(at.m); }], ['Goodbye', () => this.shut('talk')]] });
  }

  // ---- in the city ----
  welcome(o) {
    const g = this.spare.pop() ?? this.body(), look = lookOf(o.name); g.person.dress(look);
    Object.assign(g, { id: o.id, walk: new Walk(), beside: new Walk() }); g.person.tag.textContent = o.name; g.person.way = this.line.id < o.id ? 1 : -1;
    this.guests.set(o.id, g); return g;
  }
  body() {
    const person = this.people.make(ROLES.you, this.scene), claude = makeClaude(this.people, this.scene, this.clawd), carpet = rug(); this.scene.add(carpet);
    for (const p of [person, claude]) { p.root.visible = false; p.shownFrom = FAR; p.tag = this.el('span', { className: 'name guest', hidden: true }); this.$('names').append(p.tag); }
    carpet.visible = false; return { person, claude, carpet };
  }
  away(id) { const g = this.guests.get(id); if (this.talkingTo() === g.person) this.shut('talk'); this.guests.delete(id); this.hide(g); this.spare.push(g); }
  hide(g) { g.person.root.visible = g.claude.root.visible = g.carpet.visible = false; g.person.tag.hidden = g.claude.tag.hidden = true; }
  get labelled() { return [...this.guests.values()].flatMap((g) => [g.person, g.claude]); }
  /** Those you can bump into. */
  get solid() { return [...this.guests.values()].filter((g) => !g.told.flying).map((g) => g.person); }
  step(dt) {
    const t = now(); if (this.guests.size && performance.now() - this.last > LOST) { for (const id of [...this.guests.keys()]) this.away(id); this.draw(); }
    if (this.visitor) this.visitor.step(dt, this.visiting && this.talkingTo() === this.visiting.person ? this.you.position : null);
    for (const g of this.guests.values()) {
      const at = g.known && g.walk.at(t); if (!at) { this.hide(g); continue; }
      const { told } = g, up = at.y > 0.02; this.put(g.person, at, dt, up); g.carpet.visible = up; g.carpet.position.set(at.x, at.y - 0.05, at.z); g.carpet.rotation.y = g.person.root.rotation.y;
      const by = told.claude && g.beside.at(t); g.claude.root.visible = Boolean(by); if (!by) continue;
      this.put(g.claude, by, dt, up); g.claude.fly?.(up); if (g.claude.mood.thinking !== told.thinking) g.claude.think(told.thinking);
      g.claude.tag.textContent = `${told.name.replace(' (test user)', '')}’s Claude${told.thinking ? ', looking in the code' : ''}`;
    }
  }
  put(p, at, dt, up) {
    const covered = p.root.visible ? Math.hypot(at.x - p.position.x, at.z - p.position.z) : 0;
    p.root.visible = true; p.position.set(at.x, at.y, at.z); p.heading = at.heading; p.stride(up ? 0 : covered, dt);
  }
  /** To the open ground beside them. */
  goTo(g) { const at = g.walk.at(now()); if (at) this.travel(this.nav.centre(this.nav.open(at.x + 1.6, at.z + 1.2))); }

  // ---- the panel ----
  show() { this.shown = ''; this.$('together').hidden = false; this.draw(); this.$('together').querySelector('.go, input')?.focus({ preventScroll: true }); }
  draw() {
    const { $, el } = this, n = this.guests.size, box = $('together').querySelector('div'); $('bTogether').textContent = n ? `Together ${n + 1}` : 'Together'; $('bTogether').setAttribute('aria-pressed', n > 0);
    if ($('together').hidden) return;
    const v = this.visitor, played = v?.line?.id, rows = [...this.guests.values()].map((g) => [g.id, g.told.name, g.id === played ? v.note(this.short) : noteOn(g.told, this.mine, g.known), g.known]);
    const state = JSON.stringify([this.meeting, this.trouble, this.offered, Boolean(v), v?.trouble, rows]);
    if (state === this.shown) return; this.shown = state;
    const say = (text, props = {}) => el('p', { textContent: text, ...props }), alert_ = (text) => (text ? [say(text, { className: 'told', role: 'alert' })] : []);
    if (!this.meeting || this.offered) { this.drawDoor(box, say, alert_(this.trouble)); return; }
    const held = box.contains(document.activeElement) ? document.activeElement : null, does = held?.dataset.does, more = box.querySelector('details');
    const button = (id, text, run, cls = '') => { const b = el('button', { textContent: text, className: cls, onclick: run }); b.dataset.does = id; return b; };
    if (!this.who) { this.who = el('input', { type: 'text', maxLength: 30, autocomplete: 'off', onchange: () => { const to = this.who.value.trim(); if (to) this.name = to; else this.who.value = this.name; } }); this.who.dataset.does = 'name'; this.who.onkeydown = (e) => { if (e.key === 'Enter') this.who.blur(); }; }
    if (held !== this.who) this.who.value = this.name;
    const link = linkTo(this.meeting, this.data.id, location.origin + location.pathname);
    const copy = button('copy', 'Copy the invitation', async () => { try { await navigator.clipboard.writeText(link); copy.textContent = 'Copied'; } catch { copy.after(el('input', { readOnly: true, value: link, ariaLabel: 'Invitation' })); } });
    box.replaceChildren(...alert_(this.trouble), el('label', {}, 'Your name', this.who),
      ...(n ? [el('ul', {}, ...rows.map(([id, name, note, known]) => el('li', {}, el('div', {}, el('b', { textContent: name }), el('small', { textContent: note })), ...(known ? [button(`go ${id}`, 'Go to them', () => { const g = this.guests.get(id); $('together').hidden = true; if (g) this.goTo(g); })] : []))))] : [say(v ? 'The test user is on the way in.' : 'Nobody else is here yet. Whoever opens this city is here with you at once.')]),
      ...alert_(v?.trouble && `The test user only walks about. ${v.trouble}`),
      el('div', { className: 'row' }, v ? button('visitor', 'Send the test user home', () => this.dismiss()) : button('visitor', 'Add a test user', () => this.addVisitor(), n ? '' : 'go'), ...(this.local ? [button('alone', 'Be on my own', () => this.beAlone())] : [copy, button('leave', 'Leave this meeting', () => { this.leave(); this.goHome(); })])),
      ...(v ? [] : [say('A test user is a made-up colleague with a Claude of their own. Your Claude Code reads the code once to decide where they go. Walk up and press E to talk to them.', { className: 'small' })]),
      ...(this.local ? [more ?? this.drawInvited(say)] : [say('You are here every time you open this city, until you leave the meeting.', { className: 'small' })]));
    if (held) (held.isConnected && box.contains(held) ? held : box.querySelector(`[data-does="${does}"]`))?.focus({ preventScroll: true });
  }
  get told() { return 'The others see your name, where you are, which commit or pull request you are in, and whether your Claude is looking something up. Your code, your questions and the answers stay on your computer.'; }
  /** Where to paste an invitation, for those already here. */
  drawInvited(say) {
    const { el } = this, where = el('input', { type: 'text', required: true, placeholder: 'Paste an invitation', ariaLabel: 'Invitation', autocomplete: 'off', spellcheck: false }), problem = say('', { className: 'told', role: 'alert', hidden: true });
    return el('details', {}, el('summary', { textContent: 'Meet people on other computers' }), el('form', { onsubmit: (e) => { e.preventDefault(); const meeting = readInvitation(where.value); if (meeting) { this.join(meeting); return; } problem.textContent = 'That isn’t an invitation. It looks like an address with a long key at the end.'; problem.hidden = false; } },
      say('Only windows on this computer are in this meeting. One of you runs a meeting that all of you can reach, as the README describes. Join it once, and you are there whenever you open this city.', { className: 'small' }), where, problem, el('div', { className: 'row' }, el('button', { textContent: 'Join' })), say(this.told, { className: 'small' })));
  }
  /** Before you are in a meeting: you have an invitation, or chose to be alone, or there is no meeting to be had. */
  drawDoor(box, say, trouble) {
    const { el, offered } = this, name = el('input', { type: 'text', maxLength: 30, required: true, value: this.name, ariaLabel: 'Your name', autocomplete: 'off' });
    const form = el('form', { onsubmit: (e) => { e.preventDefault(); if (!name.value.trim()) return; this.name = name.value.trim(); if (offered) this.join(offered); else this.goHome(); } }, el('label', {}, 'Your name', name),
      el('div', { className: 'row' }, el('button', { className: 'go', textContent: offered ? 'Join' : 'Be with the others' }), ...(offered ? [el('button', { type: 'button', textContent: 'Not now', onclick: () => { this.offered = null; this.shut('together'); if (!this.meeting) this.resume(); } })] : [])));
    box.replaceChildren(...trouble, say(offered ? `You are invited to a meeting at ${offered.at}. After you join, you are there whenever you open this city, until you leave it.` : 'You are on your own in this city.'), form, say(this.told, { className: 'small' }));
  }
}
