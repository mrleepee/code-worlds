// A test user: someone who goes about the city as a real person would, with a Claude of their own, so that one person can try being here together.
// Claude picks where they go and what they wonder there, once, through serve.py. The walking is done here. together.js lets them join the meeting like anyone else.
import { atDoor } from './nav.js';

const STROLL = 2.4, JOG = 5, BEHIND = 1.5, LOOK = 6, READ = 9, REST = 4, FLY = 48, SETTLED = 1;   // metres a second, metres, and seconds
export const NAMES = ['Robin', 'Sam', 'Alex', 'Kim'].map((n) => `${n} (test user)`);

/** Someone on foot, with their Claude a few steps behind. */
class Stroller {
  constructor({ x, z }) { Object.assign(this, { position: { x, y: 0, z }, heading: 0, claude: { position: { x: x + 1.2, y: 0, z: z + 0.6 }, heading: 0 }, trail: [], path: null, speed: STROLL }); }
  /** A step along the path. */
  walk(dt) {
    const p = this.position; let left = this.speed * dt;
    while (left > 0 && this.path.length) {
      const to = this.path[0], x = to.x - p.x, z = to.z - p.z, d = Math.hypot(x, z); if (d > 0.05) this.heading = Math.atan2(x, z);
      const by = Math.min(1, d ? left / d : 1); p.x += x * by; p.z += z * by; left -= d; if (by === 1) this.path.shift();
    }
    this.trail.push({ x: p.x, z: p.z }); this.follow(dt); if (!this.path.length) this.path = null;
  }
  /** Their Claude walks where they have walked, a few steps behind, so it never goes through a wall. */
  follow(dt) {
    const { trail } = this, c = this.claude; let gone = 0, i = trail.length - 1;
    while (i > 0 && gone < BEHIND) { gone += Math.hypot(trail[i].x - trail[i - 1].x, trail[i].z - trail[i - 1].z); i--; }
    if (gone < BEHIND) return;
    const to = trail[i], x = to.x - c.position.x, z = to.z - c.position.z, d = Math.hypot(x, z), most = this.speed * dt * 1.2;
    if (d > 0.01) c.heading = Math.atan2(x, z);
    const by = d > most ? most / d : 1; c.position.x += x * by; c.position.z += z * by; this.trail = trail.slice(i);
  }
}

/** Someone who has the same code open in another world, where metres mean nothing here. They stand at the door of the building they are at there, and go to the next one when they do. */
export class Double extends Stroller {
  constructor(nav, id) { super({ x: 0, z: 0 }); Object.assign(this, { nav, turn: id * 2.4, m: null, next: null, high: 0, up: false }); }
  /** They are at this building, or flying near it. */
  be(m, flying) { if (this.next?.m !== m || this.next.flying !== flying) this.next = { m, flying, for: 0 }; }
  step(dt) {
    const { next, position: p, nav } = this;
    if (next && ((next.for += dt) > SETTLED || next.flying || !this.m) && (this.m !== next.m || this.flying !== next.flying)) {
      const at = atDoor(next.m), to = nav.centre(nav.open(at.x + Math.cos(this.turn) * 1.3, at.z + Math.sin(this.turn) * 1.3)), far = Math.hypot(to.x - p.x, to.z - p.z), fresh = !this.m;
      Object.assign(this, { m: next.m, flying: next.flying, to, path: null }); if (fresh) this.high = next.flying ? 1 : 0;
      if (!this.up && !this.flying && !fresh && far < 250) this.path = nav.path(p, to);
      if (fresh || (!this.path && !this.flying && !this.up)) this.appear(); else this.speed = Math.max(STROLL, Math.min(14, far / 5));
    }
    if (!this.m) return null;
    if (this.flying || this.up) {                                      // straight over the roofs, and down at the end
      const x = this.to.x - p.x, z = this.to.z - p.z, d = Math.hypot(x, z), by = Math.min(d, FLY * dt); if (d > 0.5) this.heading = Math.atan2(x, z);
      if (d) { p.x += (x / d) * by; p.z += (z / d) * by; } const want = this.flying || d > 1 ? 1 : 0; this.high += Math.max(-dt, Math.min(dt, want - this.high)); this.up = this.high > 0;
      Object.assign(this.claude, { heading: this.heading }); Object.assign(this.claude.position, { x: p.x - Math.cos(this.heading) * 2, z: p.z + Math.sin(this.heading) * 2 }); this.trail = [];
    } else if (this.path?.length) this.walk(dt); else this.heading = Math.PI + (this.m.door.turn ?? 0);
    return { x: p.x, z: p.z, high: this.high, over: this.m.h + 3, heading: this.heading, up: this.up };
  }
  appear() { Object.assign(this.position, this.to); Object.assign(this.claude.position, this.nav.centre(this.nav.open(this.to.x + 1.2, this.to.z + 0.6))); this.trail = []; }
}

export class Visitor extends Stroller {
  constructor({ modules, nav, at, name }) {
    super(at); Object.assign(this, { modules, nav, name, thinking: false, stops: [], seen: [], now: null, wait: 3 });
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
      this.walk(dt);
      if (!this.path) { this.wait = LOOK + READ; c.heading = Math.atan2(p.x - c.position.x, p.z - c.position.z); this.heading = Math.PI + (this.now?.m.door.turn ?? 0); }
      return;
    }
    this.wait -= dt; this.thinking = this.wait > READ;
    if (this.wait > 0) return;
    this.now = this.next(); this.wait = REST; if (!this.now) return;
    this.seen.push(this.now.m); if (this.seen.length > 12) this.seen.shift();
    const at = atDoor(this.now.m), to = this.nav.centre(this.nav.open(at.x, at.z)); this.path = this.nav.path(p, to);
    if (this.path) this.speed = this.far(this.now.m) > 45 ? JOG : STROLL;
  }
}
