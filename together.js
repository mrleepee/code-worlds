// The others in the city, each with their own Claude beside them: joining a meeting, drawing who is in it, and the panel.
// together.py is the other end. company.js knows what is said and where to draw it. Only this page's own whereabouts are sent, never code, questions or answers.
import { heard, invitation, linkTo, noteOn, readInvitation, Surroundings, viewOf, Walk } from './company.js';
import { makeClaude } from './companion.js';
import { ROLES, workerLook } from './looks.js';
import { rug } from './ride.js';

const EACH = 200, HIDDEN = 2000, LOST = 12000, FAR = 90;               // milliseconds between messages, and before those who aren't heard of are taken away; metres from which a name shows
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); }), now = () => performance.now() / 1000;
/** Everyone sees the same face for the same name, in the clothes of a visitor. */
const lookOf = (name) => ({ ...workerLook(`visitor ${name}`), parts: ROLES.you.parts, coat: ROLES.you.coat, trousers: ROLES.you.trousers });

export class Together {
  constructor(world) {
    Object.assign(this, world);                                       // $, el, scene, people, clawd, you, claude, ride, data, change, past, modules, travel, nav, recall, remember, open
    this.near = new Surroundings(this.data.id, this.modules); this.guests = new Map(); this.spare = []; this.meeting = null; this.trouble = ''; this.id = 0;
    this.mine = { view: viewOf(this.change, this.past), commit: /^[0-9a-f]{1,40}$/.test(this.data.commit ?? '') ? this.data.commit : '' };
    addEventListener('pagehide', () => this.sayGoodbye()); addEventListener('hashchange', () => { if (this.invited()) this.open(); });
    document.addEventListener('visibilitychange', () => { if (this.meeting) this.start(); });
  }

  // ---- the meeting ----
  /** Whether the page was opened with an invitation. It is taken out of the address, and nobody joins before they press Join. */
  invited() {
    const found = location.hash.includes('together=') && readInvitation(location.href); if (!found) return false;
    history.replaceState(null, '', location.pathname + location.search); this.offered = found; return true;
  }
  /** Go on with the meeting this tab was in, after the page was loaded again. */
  resume() {
    let kept; try { kept = JSON.parse(sessionStorage.getItem('together')); } catch { return; }
    const meeting = kept && readInvitation(kept.invitation); if (meeting) this.join(meeting, kept.name);
  }
  join(meeting, name) {
    if (this.meeting) this.leave();
    Object.assign(this, { meeting, name, me: null, trouble: '', offered: null }); this.remember('name', name);
    try { sessionStorage.setItem('together', JSON.stringify({ invitation: invitation(meeting), name })); } catch { /* a reload leaves the meeting */ }
    this.start();
  }
  leave(trouble = '') {
    this.sayGoodbye(); this.meeting = this.run = null; this.trouble = trouble;
    try { sessionStorage.removeItem('together'); } catch { /* it wasn't kept */ }
    for (const id of [...this.guests.keys()]) this.away(id); this.draw();
  }
  send(body, more = {}) { return fetch(`${this.meeting.at}/meeting`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.meeting.key}` }, body: JSON.stringify({ me: this.me, ...body }), ...more }); }
  sayGoodbye() { if (this.meeting && this.me) this.send({ leave: true }, { keepalive: true }).catch(() => {}); this.me = null; }
  /** Tell how you are and hear about the others, again and again. Starting afresh ends an older round, which may be asleep. */
  async start() {
    const mine = this.run = {}; let failed = 0; this.draw();
    while (this.run === mine) {
      const began = performance.now(); let said = null, status = 0;
      try { const r = await this.send({ said: this.tell() }, { signal: AbortSignal.timeout(8000) }); status = r.status; said = await r.json(); } catch { /* tried again below */ }
      if (this.run !== mine) return;
      if (status === 200 && Array.isArray(said?.others)) { failed = 0; this.trouble = ''; this.last = performance.now(); this.me = said.me; this.id = said.id; this.take(said.others); } else if (status >= 400 && status < 500 || status === 503) { this.me = null; this.leave(said?.text ? String(said.text).slice(0, 200) : 'The meeting turned you away.'); return; } else {
        failed++; this.trouble = 'I can’t reach the meeting. Trying again…';
      }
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
      const g = this.guests.get(o.id) ?? this.welcome(o), m = this.near.known.get(o.by), t = now(); here.add(o.id);
      Object.assign(g, { told: o, known: Boolean(m) }); if (!m) continue;
      g.walk.add(o.t, t, { ...this.near.find(m, o.at), claude: o.claude && this.near.find(m, o.claude) });
      if (o.claude) g.beside.add(o.t, t, this.near.find(m, o.claude));
    }
    for (const id of [...this.guests.keys()]) if (!here.has(id)) this.away(id);
  }

  // ---- in the city ----
  welcome(o) {
    const g = this.spare.pop() ?? this.body(), look = lookOf(o.name); g.person.dress(look);
    Object.assign(g, { id: o.id, walk: new Walk(), beside: new Walk() }); g.person.tag.textContent = o.name; g.person.way = this.id < o.id ? 1 : -1;
    this.guests.set(o.id, g); return g;
  }
  body() {
    const person = this.people.make(ROLES.you, this.scene), claude = makeClaude(this.people, this.scene, this.clawd), carpet = rug(); this.scene.add(carpet);
    for (const p of [person, claude]) { p.root.visible = false; p.shownFrom = FAR; p.tag = this.el('span', { className: 'name guest', hidden: true }); this.$('names').append(p.tag); }
    carpet.visible = false; return { person, claude, carpet };
  }
  away(id) { const g = this.guests.get(id); this.guests.delete(id); this.hide(g); this.spare.push(g); }
  hide(g) { g.person.root.visible = g.claude.root.visible = g.carpet.visible = false; g.person.tag.hidden = g.claude.tag.hidden = true; }
  get labelled() { return [...this.guests.values()].flatMap((g) => [g.person, g.claude]); }
  /** Those you can bump into. */
  get solid() { return [...this.guests.values()].filter((g) => !g.told.flying).map((g) => g.person); }
  step(dt) {
    const t = now(); if (this.guests.size && performance.now() - this.last > LOST) { for (const id of [...this.guests.keys()]) this.away(id); this.draw(); }
    for (const g of this.guests.values()) {
      const at = g.known && g.walk.at(t); if (!at) { this.hide(g); continue; }
      const { told } = g, up = at.y > 0.02; this.put(g.person, at, dt, up); g.carpet.visible = up; g.carpet.position.set(at.x, at.y - 0.05, at.z); g.carpet.rotation.y = g.person.root.rotation.y;
      const by = told.claude && g.beside.at(t); g.claude.root.visible = Boolean(by); if (!by) continue;
      this.put(g.claude, by, dt, up); g.claude.fly?.(up); if (g.claude.mood.thinking !== told.thinking) g.claude.think(told.thinking);
      g.claude.tag.textContent = `${told.name}’s Claude${told.thinking ? ', looking in the code' : ''}`;
    }
  }
  put(p, at, dt, up) {
    const covered = p.root.visible ? Math.hypot(at.x - p.position.x, at.z - p.position.z) : 0;
    p.root.visible = true; p.position.set(at.x, at.y, at.z); p.heading = at.heading; p.stride(up ? 0 : covered, dt);
  }
  /** To the open ground beside them. */
  goTo(g) { const at = g.walk.at(now()); if (at) this.travel(this.nav.centre(this.nav.open(at.x + 1.6, at.z + 1.2))); }

  // ---- the panel ----
  show() { this.shown = ''; this.$('together').hidden = false; this.draw(); this.$('together').querySelector('input, .go')?.focus({ preventScroll: true }); }
  draw() {
    const { $, el } = this, n = this.guests.size, box = $('together').querySelector('div'); $('bTogether').textContent = this.meeting && n ? `Together ${n + 1}` : 'Together';
    $('bTogether').setAttribute('aria-pressed', Boolean(this.meeting));
    if ($('together').hidden) return;
    const rows = [...this.guests.values()].map((g) => [g.id, g.told.name, noteOn(g.told, this.mine, g.known), g.known]), state = JSON.stringify([this.meeting, this.trouble, this.offered, rows]);
    if (state === this.shown) return; this.shown = state;
    const say = (text, props = {}) => el('p', { textContent: text, ...props }), trouble = this.trouble ? [say(this.trouble, { className: 'told', role: 'alert' })] : [];
    if (!this.meeting) { this.drawDoor(box, say, trouble); return; }
    const held = box.contains(document.activeElement) ? document.activeElement.dataset.does : null;
    const button = (does, text, run, cls = '') => { const b = el('button', { textContent: text, className: cls, onclick: run }); b.dataset.does = does; return b; };
    const local = /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(this.meeting.at), page = location.origin + location.pathname;
    const copy = button('copy', 'Copy the invitation', async (e) => { const b = e.currentTarget, link = linkTo(this.meeting, this.data.id, page); try { await navigator.clipboard.writeText(link); b.textContent = 'Copied'; } catch { box.append(el('input', { readOnly: true, value: link, ariaLabel: 'Invitation' })); } }, n ? '' : 'go');
    box.replaceChildren(...trouble, say(`You are here as ${this.name}.${n ? '' : ' Nobody else is here yet.'}`),
      ...(n ? [el('ul', {}, ...rows.map(([id, name, note, known]) => el('li', {}, el('div', {}, el('b', { textContent: name }), el('small', { textContent: note })), ...(known ? [button(`go ${id}`, 'Go to them', () => { const g = this.guests.get(id); $('together').hidden = true; if (g) this.goTo(g); })] : []))))] : []),
      el('div', { className: 'row' }, copy, button('leave', 'Leave', () => this.leave())),
      say(local ? 'The invitation works in other windows on this computer. For other people, the meeting has to run where they can reach it. The README says how.' : 'Whoever you send the invitation to opens it with the city running on their own computer.', { className: 'small' }));
    if (held) box.querySelector(`[data-does="${held}"]`)?.focus({ preventScroll: true });
  }
  drawDoor(box, say, trouble) {
    const { el } = this, name = el('input', { type: 'text', maxLength: 30, required: true, value: this.name ?? this.recall('name') ?? '', placeholder: 'Your name', ariaLabel: 'Your name', autocomplete: 'off' });
    const where = el('input', { type: 'text', required: true, value: this.offered ? invitation(this.offered) : '', placeholder: 'Paste an invitation', ariaLabel: 'Invitation', autocomplete: 'off', spellcheck: false }), problem = say('', { className: 'told', role: 'alert', hidden: true });
    const complain = (text) => { problem.textContent = text; problem.hidden = false; };
    const begin = el('button', { type: 'button', textContent: 'Start a meeting on this computer', onclick: async () => {
      if (!name.reportValidity() || !name.value.trim()) return;
      begin.disabled = true;
      try { const r = await fetch('together', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }), said = r.ok ? await r.json() : null; if (said) { this.join(readInvitation(said.invitation), name.value.trim()); return; } complain('A meeting can only be started from here when the city runs with the newest python3 serve.py.'); } catch { complain('I can’t hear anything back. Is serve.py still running?'); }
      begin.disabled = false;
    } });
    const form = el('form', { onsubmit: (e) => { e.preventDefault(); const meeting = readInvitation(where.value); if (!name.value.trim()) return; if (!meeting) { complain('That isn’t an invitation. It looks like an address with a long key at the end.'); return; } this.join(meeting, name.value.trim()); } },
      name, where, problem, el('div', { className: 'row' }, el('button', { textContent: 'Join', className: this.offered ? 'go' : '' }), ...(this.offered ? [] : [begin])));
    if (!this.offered) { begin.className = 'go'; form.querySelector('.row').prepend(begin); }
    box.replaceChildren(...trouble, say(this.offered ? `You are invited to a meeting at ${this.offered.at}.` : 'See others walk through this city, each with their own Claude.'), form,
      say('The others see your name, where you are, which commit or pull request you are in, and whether your Claude is looking something up. Your code, your questions and the answers stay on your computer.', { className: 'small' }));
  }
}
