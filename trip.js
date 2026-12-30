// Going along a recorded path: on, stop, back to the last gate and on to the next. It only keeps the distance; paths.js puts it on the map.
const NEAR = 0.01, LOOK = 1.1;                                      // seconds to look at a gate before going on

export class Trip {
  /** `legs` have a length and say whether that road was gone before. `gates` are the legs that start at a gate, in order. */
  constructor(legs, gates) {
    this.from = []; this.total = 0; for (const l of legs) { this.from.push(this.total); this.total += l.long; }
    this.legs = legs; this.gates = gates; this.marks = [0, ...gates.map((leg) => this.from[leg]), this.total];
    this.s = 0; this.mark = 0; this.goal = null; this.playing = false; this.wait = 0;
  }
  get moving() { return this.goal !== null; }
  /** 0 is the start, then the gates, and after them the end. */
  get atMark() { return this.goal === null && Math.abs(this.s - this.marks[this.mark]) < NEAR; }
  /** The last gate passed, whichever way it is going. On the way back from the end it is a gate or the start, never the end. */
  get behind() { if (this.atMark) return this.mark; let n = this.last - 1; while (n > 0 && this.marks[n] > this.s + NEAR) n -= 1; return n; }
  get last() { return this.marks.length - 1; }
  play() { this.settle(); if (this.mark === this.last && this.atMark) { this.s = 0; this.mark = 0; } this.playing = true; this.wait = 0; this.aim(this.mark + 1); }
  stop() { this.playing = false; this.goal = null; this.settle(); }
  /** After turning round on the way, the gate behind is an earlier one. */
  settle() { while (this.s < this.marks[this.mark] - NEAR) this.mark -= 1; }
  next() { this.playing = false; this.settle(); if (this.goal !== null && this.goal > this.mark) this.arrive(this.goal); else this.aim(this.mark + 1); }
  /** To the gate behind, or to the one just passed when on the way from it. Pressed again on the way, it is there at once. */
  back() { this.playing = false; if (this.goal !== null && this.goal <= this.mark) { this.arrive(this.goal); return; } this.aim(this.s > this.marks[this.mark] + NEAR ? this.mark : this.mark - 1); }
  start() { this.stop(); this.arrive(0); }
  aim(mark) { this.goal = mark < 0 || mark > this.last ? null : mark; if (this.goal === null) this.playing = false; }
  arrive(mark) { this.mark = mark; this.s = this.marks[mark]; this.goal = null; }
  /** Metres a second, more on a road that was gone before. Returns whether a gate or an end was reached. */
  tick(dt, speed) {
    if (this.goal === null) { if (!this.playing) return false; if ((this.wait -= dt) <= 0) this.aim(this.mark + 1); return false; }
    const to = this.marks[this.goal], on = this.goal > this.mark, leg = this.legs[this.leg()], step = speed * dt * (leg?.again ? 10 : on ? 1 : 3);
    if (Math.abs(to - this.s) > step) { this.s += on ? step : -step; return false; }
    this.arrive(this.goal); this.wait = LOOK; if (this.mark === this.last) this.playing = false; return true;
  }
  /** The leg this is on. At a gate it is the one that leads away from it. */
  leg() { let n = 0; while (n < this.legs.length - 1 && this.from[n + 1] <= this.s + NEAR) n += 1; return n; }
}
