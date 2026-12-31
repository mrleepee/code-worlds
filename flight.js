// How the carpet flies: speed, turning, keeping above the roofs, and finding somewhere to land. It draws nothing, so it can be tested on its own.
export const CRUISE = 22, SPRINT = 48, LOW = 1.2, HIGH = 600;
const BACK = 8, CLIMB = 16, LOOK = 1.15, WIDE = 3.2, CLEAR = 1.7, STEEP = 1.5;        // LOOK is how many seconds ahead it watches, WIDE leaves room for whoever flies beside you
/** How much faster everything goes up here, where the ground is far away: nothing changes near the roofs, and four times as fast from 400 m. */
export const airy = (up) => 1 + 3 * Math.min(1, Math.max(0, up - 40) / 360);
const toward = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from)), clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export class Flight {
  /** `tall` lists what stands in the way, as { x0, z0, x1, z1, height }, `soft` if one can come down through it. `bounds` is how far out you may fly, and `ground` how high the ground is. */
  constructor(tall, bounds, ground = () => 0) { Object.assign(this, { tall, bounds, ground, mode: 'off', x: 0, y: 0, z: 0, yaw: 0, v: 0, rise: 0, bank: 0, height: 10, to: null }); }
  get on() { return this.mode !== 'off'; }

  /** The height of the ground, or of the tallest thing within `reach` of a point. */
  top(x, z, reach = 0) { return Math.max(this.ground(x, z), this.over(x, z, reach)); }
  /** The height of the tallest thing that stands there, or 0. */
  over(x, z, reach = 0, hard = false) {
    let best = 0;
    for (const b of this.tall) if (!(hard && b.soft) && b.height > best && x > b.x0 - reach && x < b.x1 + reach && z > b.z0 - reach && z < b.z1 + reach) best = b.height;
    return best;
  }

  start(x, z, yaw) { const y = this.ground(x, z); Object.assign(this, { mode: 'rise', x, y, z, yaw, v: 0, rise: 0, bank: 0, height: y + 10, to: null }); }
  stop() { Object.assign(this, { mode: 'off', v: 0, rise: 0, bank: 0, to: null, y: this.ground(this.x, this.z) }); }
  /** Fly to a point by itself, and land there or wait above it. */
  go(to, land = false) { const { x0, x1, z0, z1 } = this.bounds; this.to = { x: clamp(to.x, x0, x1), z: clamp(to.z, z0, z1), land }; if (this.mode === 'land') this.mode = 'fly'; this.height = Math.max(this.height, 10); }
  land(to) { this.to = { x: to.x, z: to.z, land: true }; }

  /** `steer` is the way the rider looks. forward runs from -1 to 1, up from -1 to 1. Returns true on touching the ground. */
  step(dt, { steer = this.yaw, forward = 0, up = 0, fast = false } = {}) {
    if (!this.on || !dt) return false;
    if ((forward || up) && this.to) { this.to = null; if (this.mode === 'land') this.mode = 'fly'; }
    if (this.mode === 'land' && !this.to) this.mode = 'fly';                 // called off: wait here
    const low = this.ground(this.x, this.z) + LOW;
    const over = Math.max(0, this.y - low);
    // The higher, the faster it climbs and drops, so the top is a few seconds away. Let go, and it soon settles.
    if (up) this.height = clamp((up > 0 ? Math.max(this.height, this.y) : Math.min(this.height, Math.max(this.y, low))) + up * (CLIMB + 0.4 * Math.max(0, over - 10)) * dt, low, HIGH);
    else if (this.climbing) this.height = clamp(this.height, Math.min(this.y - 13, this.y + this.rise * 0.4), Math.max(this.y + 13, this.y + this.rise * 0.4));
    this.climbing = up !== 0;
    const far = this.to ? Math.hypot(this.to.x - this.x, this.to.z - this.z) : 0;
    const quick = airy(over); let want = (forward > 0 ? (fast ? SPRINT : CRUISE) : forward < 0 ? -BACK : 0) * quick, turn = toward(this.yaw, steer);
    if (this.to) { turn = far > 1 ? toward(this.yaw, Math.atan2(this.to.x - this.x, this.to.z - this.z)) : 0; want = Math.min(SPRINT * quick, far * 1.5 + 0.6) * Math.max(0, Math.cos(turn)) ** 2; }
    if (this.mode === 'rise') want = 0;
    const turned = clamp(turn * 5, -2.4, 2.4) * dt;
    this.yaw += turned;
    this.v += (want - this.v) * Math.min(1, dt * (Math.abs(want) > Math.abs(this.v) ? 1.7 : 2.6));
    if (!want && Math.abs(this.v) < 0.05) this.v = 0;
    this.bank += (clamp((turned / dt) * this.v * 0.016, -0.6, 0.6) - this.bank) * Math.min(1, dt * 5);

    if (this.mode === 'land') {                                        // straight down on the spot
      const k = Math.min(1, dt * 5); this.x += (this.to.x - this.x) * k; this.z += (this.to.z - this.z) * k; this.v = 0;
      const high = Math.max(0, this.y - this.ground(this.x, this.z)), by = Math.min(high, clamp(high * 2.6, 1.6, Math.max(20, high * 0.9)) * dt); this.y -= by; this.rise = 0;
      if (high - by > 0.02) return false;
      this.stop(); return true;
    }
    this.v = this._pace(this.v); let go = this.v * dt;
    if (this.to && go > far) go = far;
    const { x0, x1, z0, z1 } = this.bounds, wasX = this.x, wasZ = this.z;
    this.x = clamp(this.x + Math.sin(this.yaw) * go, x0, x1); this.z = clamp(this.z + Math.cos(this.yaw) * go, z0, z1);
    if (this.top(this.x, this.z, 0.6) + 0.5 > this.y + STEEP && this.top(wasX, wasZ, 0.6) + 0.5 <= this.y + STEEP) { this.x = wasX; this.z = wasZ; }      // a turn brought it to a wall: wait here until it is high enough
    const covered = Math.hypot(this.x - wasX, this.z - wasZ);
    if (covered < Math.abs(go) / 2) this.v = (Math.sign(go) * covered) / dt;      // up against the edge of the city; at a slant it slides along
    // Watch the way ahead, and be above the next roof before reaching it.
    const reach = Math.max(Math.abs(this.v), Math.abs(want)) * LOOK, way = Math.sign(this.v || want), sx = Math.sin(this.yaw) * way, sz = Math.cos(this.yaw) * way;
    let roof = this.top(this.x, this.z, WIDE);
    for (let s = 2; s <= reach; s += 2) roof = Math.max(roof, this.top(this.x + sx * s, this.z + sz * s, WIDE));
    const level = Math.max(this.height, roof ? roof + CLEAR : 0), time = level > this.y ? 0.48 : 0.8, w = 2 / time;
    this.rise += (w * w * (level - this.y) - 2 * w * this.rise) * Math.min(dt, 0.05); this.y += this.rise * dt;
    if (this.mode === 'rise') { const flat = this.ground(this.x, this.z); if (this.y > Math.min(level - 0.6, (roof > flat ? roof : flat + 3) + 1)) this.mode = 'fly'; return false; }
    const floor = this.top(this.x, this.z, 0.6) + 0.5;                  // whatever happens, never inside a roof
    if (this.y < floor) { this.y = floor; this.rise = Math.max(0, this.rise); }
    if (this.to && far < 0.8 && Math.abs(this.v) < 3) { if (this.to.land) this.mode = 'land'; else { this.to = null; this.v = 0; } }
    return false;
  }

  /** How fast it can go this way and still be above what is ahead by the time it gets there. A steep climb needs a slower approach. */
  _pace(v) {
    if (Math.abs(v) < 0.3 || this.mode === 'land') return v;
    const way = Math.sign(v), sx = Math.sin(this.yaw) * way, sz = Math.cos(this.yaw) * way, far = Math.max(6, Math.abs(v) * LOOK), w = 2 / 0.48, at = [];
    let most = Math.max(this.height, this.top(this.x, this.z, WIDE) + CLEAR);
    for (let s = 1; s <= far; s += 1) { const x = this.x + sx * s, z = this.z + sz * s, need = this.top(x, z, 0.6) + 0.5; most = Math.max(most, this.top(x, z, WIDE) + CLEAR); if (need > this.y) at.push([s, need]); }
    const high = (t) => { const x = this.y - most; return most + (x + (this.rise + w * x) * t) * Math.exp(-w * t); };          // where the climb in step() has it by then
    let pace = Math.abs(v); for (const [s, need] of at) while (pace > 0.3 && high(Math.max(0, s - 1) / pace) < need - 0.4) pace *= 0.93;
    return pace <= 0.3 ? 0 : pace * way;
  }

  /** The nearest open ground to a point that has nothing hanging over it. `nav` knows where one can stand. */
  clearing(x, z, nav) {
    if (!nav.blocked[nav.cell(x, z)] && !this.over(x, z, 0.8, true)) return { x, z };
    for (let ring = 0; ring < 90; ring++) {
      let best = null, near = Infinity;
      for (let k = 0; k < Math.max(1, ring * 6); k++) {
        const a = (k / Math.max(1, ring * 6)) * Math.PI * 2, i = nav.cell(x + Math.cos(a) * ring, z + Math.sin(a) * ring), p = nav.centre(i), d = Math.hypot(p.x - x, p.z - z);
        if (!nav.blocked[i] && d < near && !this.over(p.x, p.z, 0.8, true)) { near = d; best = p; }
      }
      if (best) return best;
    }
    return nav.centre(nav.open(x, z));
  }
}
