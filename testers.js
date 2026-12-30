// Test users: each comes into the meeting on a line of their own, goes about the city, and writes back when you write to them.
// Claude plays them, through serve.py. They only answer whoever runs this page, and are only told what that person wrote.
import { ask } from './asking.js';
import { Surroundings } from './company.js';
import { Replies } from './replies.js';
import { NAMES, Visitor } from './visitor.js';

export const MOST = 3;
const EACH = 200, wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

export class Tester {
  /** `team` is the Together of this page, `line` makes a line to its meeting. */
  constructor(team, line) {
    this.team = team; this.line = line; const taken = [...team.guests.values()].map((g) => g.told.name).concat(team.testers.map((t) => t.name)), i = Math.max(0, NAMES.findIndex((n) => !taken.includes(n)));
    this.name = NAMES[i]; this.first = this.name.split(' ')[0]; this.replies = new Replies({ first: this.first, body: () => this.brief(), say: (room, text, here) => this.say(room, text, here), who: () => this.link?.me, tell: (news) => team.box.answering(this.id, this.first, news) });
    const { you: { position: { x, z } }, nav, modules, data } = team;
    this.near = new Surroundings(data.id, modules); this.body = new Visitor({ modules, nav, at: nav.centre(nav.open(x + 3 + i * 2, z - 3 - i)), name: this.name }); this.turn = i * 2;
  }
  get id() { return this.link?.id; }
  /** In the meeting for as long as they are wanted. */
  async run() {
    const { team } = this; this.go = true; this.choose();
    while (this.go && team.meeting) {
      if (team.gone) { await wait(EACH); continue; }
      if (!this.link || this.link.over || this.link.meeting !== team.meeting) this.link = this.line(this.link?.kept);
      const { body, near, link } = this, m = near.nearest(body.position), { status } = await link.exchange({ name: this.name, ...team.mine, by: near.names.get(m), t: Math.round(performance.now()), at: near.tell(m, body), flying: false, asleep: document.hidden, claude: near.tell(m, body.claude), thinking: body.thinking });
      if (!this.go) { link.bye(); return; }
      if (status === 200) this.hear();
      await wait(status === 200 ? EACH : 2000);
    }
  }
  leave() { this.go = false; this.replies.end(); this.link?.bye(); }
  /** Where Claude would go in this code, asked once for each version of it and kept in the browser. Until it is known, and without Claude, they go from door to door. */
  async choose() {
    const { team } = this, { root, id, commit } = team.data, kept = `visits ${id}`; let stops = null;
    try { const was = JSON.parse(team.recall(kept)); if (was?.commit === commit) stops = was.stops; } catch { /* ask again */ }
    if (!Array.isArray(stops)) {
      stops = await (team.choosing ??= ask1('visitor', { city: id, name: this.first }, team.stopping.signal).then((said) => { team.choosing = null; if (Array.isArray(said.stops)) team.remember(kept, JSON.stringify({ commit, stops: said.stops })); return said.stops; }));
    }
    if (!Array.isArray(stops)) return;
    const of = (file) => { const path = String(file).replace(/^\.\//, ''); return root === '.' || !root ? path : path.replace(`${root}/`, ''); };
    this.body.plan([...stops.slice(this.turn), ...stops.slice(0, this.turn)], of);
  }
  /** They speak first in a room of the two of you. */
  hear() {
    const { chat } = this.link, owner = this.team.line?.id, alone = owner && chat.with(owner);
    if (alone && !chat.said(alone.id).length && this.greeted !== alone.id) { this.greeted = alone.id; this.say(alone.id, this.hello()); }
  }
  get at() { return this.body.now?.m ?? this.near.last; }
  hello() { const { at } = this; return `Hi, I’m ${this.first}. I’m new here and finding my way round${at ? `. I’m ${this.body.path ? 'heading for' : 'over by'} ${this.team.short(at.id)}` : ''}. What are you working on?`; }
  /** What Claude is told, to answer as them. */
  brief() { const { now, path } = this.body; return { city: this.team.data.id, name: this.first, at: this.at ? `${this.at.id}${now?.wonders && !path ? `, where you wondered: ${now.wonders}` : ''}`.slice(0, 280) : null }; }
  async say(room, text, here = () => true) { for (let i = 0; i < 3 && this.go && here(); i++) { if ((await this.link.act({ say: text.slice(0, 1500), room })).status === 200) return true; await wait(1500); } return false; }
}
/** Ask serve.py for one thing and wait for how it ends. */
async function ask1(where, body, signal) { let end = {}; await ask(body, (news) => { if (news.kind === 'done' || news.kind === 'error') end = news; }, signal, (_, how) => fetch(where, how)); return end; }
