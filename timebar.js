// Moving through the history of the city: the bar with a mark for each merge, and what is drawn over the city for the one you are at.
// timeline.js knows what happened. works.js draws the frames, routes and lists, as for a pull request.
import { SUMMARY } from './changes.js';
import { count } from './jobs.js';
import { Moment, Timeline } from './timeline.js';
import { TINT, Works } from './works.js';

const PACE = 2800, KINDS = ['gone', 'changed', 'new'];                 // milliseconds for each merge while it plays

/** The building work of one merge. */
class Now extends Works {
  buttons() {
    const { el } = this;
    return [el('button', { className: 'go', textContent: 'Walk through it', onclick: () => this.bar.walk() }), el('button', { textContent: 'Summary', onclick: () => { this.bar.stop(); this.summary(); } }),
      el('button', { textContent: 'Closer', title: 'Look at what this merge changes', disabled: !this.changes.stops.length, onclick: () => { this.bar.stop(); this.above(); } })];
  }
  /** What was measured. Reading the change itself is for the city of this merge alone, where Claude has the code as it was. */
  summary() {
    const text = this.changes.summary(), { change } = this.changes, { url } = change, about = { ref: { kind: 'change' }, said: { q: SUMMARY, text } };
    this.talk({ who: 'Claude Agent', of: 'from comparing the two versions', title: change.title, text, about, options: [['Walk through it', () => this.bar.walk(), true], ['Ask Claude', () => this.askClaude(about)], url && ['Open it on GitHub', () => open(url, '_blank', 'noopener')], ['Look around', () => this.shut('talk')]] });
  }
}

export class TimeBar {
  constructor(world) {
    Object.assign(this, world);                                        // everything Works needs but the changes, and home, data, stand, moved, go, calm, city
    this.timeline = new Timeline(this.data); this.at = -1; this.wanted = -1; this.playing = false; this.works = null; this.read = new Map(); this.draw();
  }

  // ---- what happened, a step at a time ----
  load(at) {
    if (!this.read.has(at)) {
      const { commit } = this.timeline.steps[at], file = `${this.home}/steps/${commit}.json`;
      this.read.set(at, fetch(file).then((r) => { if (!r.ok) throw new Error(`${file} is missing.`); return r.json(); }).catch((e) => { this.read.delete(at); throw e; }));
    }
    return this.read.get(at);
  }
  /** Go to a step. If another is asked for before this one is there, only the last is shown. */
  async show(at, still = this.calm.matches) {
    at = Math.max(0, Math.min(this.timeline.last, at)); this.wanted = at; this.$('tTime').value = at; if (at === this.at) return true;
    let step; try { step = await this.load(at); } catch { if (this.wanted === at) { this.stop(); this.$('tSay').textContent = 'I couldn’t read that step. Close the timeline and open it again.'; } return false; }
    if (this.wanted !== at) return false;
    if (at < this.timeline.last) this.load(at + 1).catch(() => {});
    const { timeline: t } = this; const view = this.at < 0 || this.look.over === this.all ? 'all' : this.look.over ? 'close' : ''; this.at = at; if (!this.$('talk').hidden) this.shut('talk'); if (!this.$('card').hidden) this.shut('card');
    this.stand((id) => t.then(id, at), still);
    const users = new Map(); for (const [id, m] of Object.entries(step.now)) for (const to of m.out) users.set(to, [...(users.get(to) ?? []), id]);
    for (const [id, m] of this.byId) { const now = step.now[id] ?? step.was[id]; Object.assign(m, { lines: now?.lines ?? t.then(id, at)?.lines ?? 0, doc: now?.doc ?? '', count: now?.fns ?? 0, out: step.now[id]?.out ?? [], in: users.get(id) ?? [] }); }
    this.works?.drop();
    this.changes = new Moment(t, this.jobs, at, step.change); this.works = new Now({ ...this, bar: this, look: this.look, changes: this.changes, leave: () => this.go({}) });
    this.moved(this); if (view === 'all') this.above(); else if (view) this.works.above();
    this.tell(); return true;
  }
  /** The whole city from above, the same for every step, so that what moves is what changes. */
  above() { const ids = [...this.byId.keys()], first = this.byId.get(ids[0]); this.all = this.look.over = { x: first.x, z: first.z, in: [], out: ids.slice(1) }; }

  /** How far off to look from, so that these buildings fill what the panels leave free: { mid, wide, left, down }, as moveCamera in main.js uses them. */
  frame(all, camera) {
    const xs = all.flatMap((m) => [m.x - (m.w ?? 0) / 2, m.x + (m.w ?? 0) / 2]), zs = all.map((m) => m.z), [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const high = 2 * Math.tan((camera.fov * Math.PI) / 360) * 1.21, across = high * camera.aspect, side = innerWidth > 820 ? 376 : 0, below = innerHeight - Math.min(...['time', 'talk'].filter((id) => !this.$(id).hidden).map((id) => this.$(id).getBoundingClientRect().top || innerHeight), innerHeight), above = side ? 76 : this.$('works').getBoundingClientRect().bottom;
    const wide = Math.min(320, Math.max(42, ((x1 - x0 + 14) * 1.3) / (across * Math.max(0.3, 1 - (side + 18) / innerWidth)), ((z1 - z0 + 24) * 0.78 * 1.1) / (high * Math.max(0.25, 1 - (below + above) / innerHeight))));
    return { mid: [(x0 + x1) / 2, (z0 + z1) / 2], wide, left: (side / 2 / innerWidth) * across, down: ((below - above) / 2 / innerHeight) * high / 0.78 };
  }

  // ---- playing it ----
  async play() {
    if (this.playing) { this.stop(); return; }
    const mine = this.playing = {}, wait = (ms) => new Promise((done) => { setTimeout(done, ms); }); this.tell();
    if (!this.$('talk').hidden) this.shut('talk'); this.above();
    if (this.at === this.timeline.last) { await this.show(0); await wait(PACE); }
    while (this.playing === mine && this.at < this.timeline.last) { if (!await this.show(this.at + 1)) break; await wait(PACE); }
    if (this.playing === mine) this.stop();
  }
  stop() { if (!this.playing) return; this.playing = false; this.tell(); }
  /** By hand, which ends the playing. */
  to(at) { this.stop(); return this.show(at); }
  key(code) { const go = { Comma: () => this.to(this.wanted - 1), Period: () => this.to(this.wanted + 1), KeyP: () => this.play() }[code]; if (go) go(); return Boolean(go); }

  /** The city of this merge alone, with everything that everyone there can say about it. */
  async walk() {
    this.stop(); const { commit } = this.timeline.steps[this.at], at = this.at, say = (text) => { this.$('tSay').textContent = text; };
    if (this.walking) return; this.walking = true; if (!this.$('talk').hidden) this.shut('talk');
    say(`Reading the code before and after ${this.timeline.name(at)}…`);
    try {
      const r = await fetch('timeline', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ city: this.data.id, commit }) }), said = r.ok || r.status === 503 ? await r.json() : { text: 'A merge can only be walked through when the city is started with python3 serve.py.' };
      if (r.ok) { this.go({ change: said.id, time: commit }); return; } say(said.text);
    } catch { say('I can’t hear anything back. Is serve.py still running?'); }
    this.walking = false;
  }

  // ---- the bar ----
  draw() {
    const { $, el, timeline: t } = this, most = Math.max(1, ...t.steps.map((s) => Math.sqrt(s.new + s.changed + s.gone)));
    $('tMarks').replaceChildren(...t.steps.map((s) => { const all = s.new + s.changed + s.gone; return el('i', {}, ...(all ? KINDS.filter((k) => s[k]).map((k) => el('b', { style: `height:${((Math.sqrt(all) / most) * 100 * s[k]) / all}%;background:${TINT[k]}` })) : [el('b', { className: 'none' })])); }));
    const range = $('tTime'); $('time').style.setProperty('--n', t.steps.length); range.max = t.last; range.oninput = () => this.to(Number(range.value));
    $('tFirst').textContent = `${t.older ? 'Older merges left out. ' : ''}${t.day(0)}`; $('tLast').textContent = t.day(t.last);
    $('tBack').onclick = () => this.to(this.wanted - 1); $('tNext').onclick = () => this.to(this.wanted + 1); $('tPlay').onclick = () => this.play(); $('tAll').onclick = () => { if (!$('talk').hidden) this.shut('talk'); this.above(); };
    $('time').hidden = false;
  }
  tell() {
    const { $, timeline: t, at } = this, s = t.steps[at]; if (!s) return;
    $('tTitle').textContent = `${s.number ? `#${s.number} ` : ''}${s.title}`; $('tCount').textContent = `Merge ${at + 1} of ${t.steps.length}, ${t.day(at)}`;
    $('tSay').textContent = `It ${t.sum(at)}. The city then has ${count(s.buildings, 'building')} and ${count(s.lines, 'line')} of code.`;
    $('tTime').setAttribute('aria-valuetext', `${$('tCount').textContent}: ${$('tTitle').textContent}`);
    $('tPlay').textContent = this.playing ? 'Stop' : 'Play'; $('tBack').disabled = !at; $('tNext').disabled = at === t.last;
    [...$('tMarks').children].forEach((mark, i) => mark.classList.toggle('on', i === at));
  }
}

/** Have the history read, and say how far it is. Calls go() when it is ready. */
export async function openTimeline({ $, el, city, go }) {
  const box = $('history').querySelector('div'), say = (text) => box.replaceChildren(el('p', { textContent: text }));
  if (openTimeline.busy) return;
  openTimeline.busy = true; say('Looking for new merges…');
  try {
    let r = await fetch('timeline', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ city }) });
    if (!r.ok && r.status !== 503) { say('The history can only be read when the city is started with python3 serve.py.'); return; }
    let news = await r.json(); const bar = el('progress', { max: 1, value: 0, ariaLabel: 'Merges read' }), words = el('p');
    while (news.state === 'reading') {
      if (news.of) { bar.max = news.of; bar.value = news.done; words.textContent = `Reading the code as it was after each merge: ${news.done} of ${news.of}. This is only slow the first time.`; if (!bar.isConnected) box.replaceChildren(words, bar); }
      await new Promise((done) => { setTimeout(done, 700); });
      if ($('history').hidden) return;                                 // it goes on by itself, and is found again next time
      r = await fetch(`timeline?city=${encodeURIComponent(city)}`); news = await r.json();
    }
    if (news.state === 'ready') go(); else say(news.text ?? 'The reading stopped. Try again.');
  } catch { say('I can’t hear anything back. Is serve.py still running?'); } finally { openTimeline.busy = false; }
}
