// A test user: someone who goes about the city as a real person would, with a Claude of their own, so that one person can try being here together.
// Claude picks where they go and what they wonder there, once, through serve.py. The walking is done here. together.js lets them join the meeting like anyone else.
const STROLL = 2.4, JOG = 5, BEHIND = 1.5, LOOK = 6, READ = 9, REST = 4;   // metres a second, metres, and seconds
export const NAMES = ['Robin', 'Sam', 'Alex', 'Kim'].map((n) => `${n} (test user)`);

export class Visitor {
  constructor({ modules, nav, at, name }) {
    Object.assign(this, { modules, nav, name, position: { x: at.x, y: 0, z: at.z }, heading: 0, thinking: false, stops: [], seen: [], now: null, path: null, wait: 3, preparing: false });
    this.claude = { position: { x: at.x + 1.2, y: 0, z: at.z + 0.6 }, heading: 0 }; this.trail = [];
  }
  /** What Claude chose for them, as { file, wonders, finds }. Those the city has no building for are left out. Returns how many are left. */
  plan(stops, idOf) { this.stops = stops.map((s) => ({ ...s, m: this.modules.find((m) => m.id === idOf(s.file)) })).filter((s) => s.m); this.round = [...this.stops]; return this.stops.length; }
  next() {
    if (!this.stops.length && this.round?.length) this.stops = [...this.round];
    while (this.stops.length) { const s = this.stops.shift(); if (!s.m.absent) return s; }
    const there = this.modules.filter((m) => !m.absent && !this.seen.includes(m)).sort((a, b) => this.far(a) - this.far(b)).slice(0, 8), m = there[Math.floor(Math.random() * there.length)];
    if (!m) { this.seen = []; return null; }
    return { m };
  }
  far(m) { return Math.hypot(m.door.x - this.position.x, m.door.z - this.position.z); }
  /** `beside` is whoever is talking to them, for whom they stand still. */
  step(dt, beside = null) {
    const p = this.position, c = this.claude;
    if (beside) { this.thinking = false; this.heading = Math.atan2(beside.x - p.x, beside.z - p.z); return; }
    if (this.path?.length) {
      let left = this.speed * dt;
      while (left > 0 && this.path.length) {
        const to = this.path[0], x = to.x - p.x, z = to.z - p.z, d = Math.hypot(x, z); if (d > 0.05) this.heading = Math.atan2(x, z);
        const by = Math.min(1, d ? left / d : 1); p.x += x * by; p.z += z * by; left -= d; if (by === 1) this.path.shift();
      }
      this.trail.push({ x: p.x, z: p.z }); this.follow();
      if (!this.path.length) { this.path = null; this.wait = LOOK + READ; c.heading = Math.atan2(p.x - c.position.x, p.z - c.position.z); this.heading = Math.PI; }
      return;
    }
    this.wait -= dt; this.thinking = this.wait > READ;
    if (this.wait > 0) return;
    this.now = this.next(); this.wait = REST; if (!this.now) return;
    this.seen.push(this.now.m); if (this.seen.length > 12) this.seen.shift();
    const { door } = this.now.m, to = this.nav.centre(this.nav.open(door.x, door.z + 1.6)); this.path = this.nav.path(p, to);
    if (this.path) this.speed = this.far(this.now.m) > 45 ? JOG : STROLL;
  }
  /** Their Claude walks where they have walked, a few steps behind, so it never goes through a wall. */
  follow() {
    const { trail } = this, c = this.claude; let gone = 0, i = trail.length - 1;
    while (i > 0 && gone < BEHIND) { gone += Math.hypot(trail[i].x - trail[i - 1].x, trail[i].z - trail[i - 1].z); i--; }
    if (gone < BEHIND) return;
    const to = trail[i], x = to.x - c.position.x, z = to.z - c.position.z, d = Math.hypot(x, z), most = 0.2;
    if (d > 0.01) c.heading = Math.atan2(x, z);
    const by = d > most ? most / d : 1; c.position.x += x * by; c.position.z += z * by; this.trail = trail.slice(i);
  }
  /** What they are up to, in a few words. */
  note(short) {
    if (!this.now) return this.preparing ? 'getting ready, Claude is reading the code' : 'looking round';
    const to = short(this.now.m.id); return `${this.path ? 'going to' : 'at'} ${to}${this.now.wonders ? `: “${this.now.wonders}”` : ''}`;
  }
}
