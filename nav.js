// Walls you cannot walk through, and routes around them.
/** Where to stand at the door of a building. A world may say so; in the city every door is on the south side. */
export const atDoor = ({ door }) => door.visit ?? { x: door.x, z: door.z + 1.6 };

const CELL = 1, MARGIN = 0.42;

export class Nav {
  constructor({ x0, x1, z0, z1 }) {           // z0 is the north end
    Object.assign(this, { x0, z0, w: Math.ceil((x1 - x0) / CELL), h: Math.ceil((z1 - z0) / CELL) });
    this.blocked = new Uint8Array(this.w * this.h);
    this.boxes = [];
    this.near = new Map();                     // 8 m squares, for collisions
  }

  add([x0, z0, x1, z1], height = 3.2, owner = null) {
    const box = { x0, z0, x1, z1, height, owner };
    this.boxes.push(box);
    for (let i = Math.floor(x0 / 8); i <= Math.floor(x1 / 8); i++) {
      for (let j = Math.floor(z0 / 8); j <= Math.floor(z1 / 8); j++) {
        const key = `${i},${j}`;
        if (!this.near.has(key)) this.near.set(key, []);
        this.near.get(key).push(box);
      }
    }
    for (let c = 0; c < this.w; c++) {
      const x = this.x0 + (c + 0.5) * CELL;
      if (x < x0 - MARGIN) continue;
      if (x > x1 + MARGIN) break;
      const from = Math.max(0, Math.floor((z0 - MARGIN - this.z0) / CELL)), to = Math.min(this.h - 1, Math.ceil((z1 + MARGIN - this.z0) / CELL));
      for (let r = from; r <= to; r++) {
        const z = this.z0 + (r + 0.5) * CELL;
        if (z >= z0 - MARGIN && z <= z1 + MARGIN) this.blocked[r * this.w + c] = 1;
      }
    }
  }

  /** Shut every place that can't be walked to from here, such as the far side of a moat, so that nobody is sent there. */
  within(x, z) {
    const seen = new Uint8Array(this.blocked.length), todo = [this.cell(x, z)]; seen[todo[0]] = 1;
    while (todo.length) {
      const i = todo.pop(), c = i % this.w;
      for (const [j, ok] of [[i - 1, c > 0], [i + 1, c < this.w - 1], [i - this.w, i >= this.w], [i + this.w, i + this.w < seen.length]]) if (ok && !seen[j] && !this.blocked[j]) { seen[j] = 1; todo.push(j); }
    }
    for (let i = 0; i < seen.length; i++) if (!seen[i]) this.blocked[i] = 1;
  }

  /** Remember what is here now. back() clears away whatever is added after this. */
  keep() { this.kept = { blocked: this.blocked.slice(), boxes: this.boxes.length, near: new Map([...this.near].map(([key, list]) => [key, list.length])) }; }
  back() {
    this.blocked.set(this.kept.blocked); this.boxes.length = this.kept.boxes;
    for (const [key, list] of this.near) { const n = this.kept.near.get(key); if (n) list.length = n; else this.near.delete(key); }
  }

  /** Someone who stands here for good: routes go round them, unless that would shut a way through. */
  stand(x, z, radius = 0.95) {
    const cells = [];
    for (let r = Math.floor((z - radius - this.z0) / CELL); r <= (z + radius - this.z0) / CELL; r++) for (let c = Math.floor((x - radius - this.x0) / CELL); c <= (x + radius - this.x0) / CELL; c++) {
      const i = r * this.w + c, p = this.centre(i);
      if (c >= 0 && r >= 0 && c < this.w && r < this.h && !this.blocked[i] && Math.hypot(p.x - x, p.z - z) < radius) cells.push(i);
    }
    const west = this.open(x - 2, z), others = [this.open(x + 2, z), this.open(x, z - 2), this.open(x, z + 2)].map((i) => this.centre(i)), from = this.centre(west);
    const before = others.map((p) => Boolean(this.path(from, p)));
    for (const i of cells) this.blocked[i] = 1;
    if (others.some((p, k) => before[k] && !this.path(from, p))) for (const i of cells) this.blocked[i] = 0;
  }

  cell(x, z) {
    const c = Math.min(this.w - 1, Math.max(0, Math.floor((x - this.x0) / CELL))), r = Math.min(this.h - 1, Math.max(0, Math.floor((z - this.z0) / CELL)));
    return r * this.w + c;
  }

  centre(i) { return { x: this.x0 + ((i % this.w) + 0.5) * CELL, z: this.z0 + (Math.floor(i / this.w) + 0.5) * CELL }; }

  /** The closest open cell to a point. */
  open(x, z) {
    const start = this.cell(x, z);
    if (!this.blocked[start]) return start;
    const c0 = start % this.w, r0 = Math.floor(start / this.w);
    for (let ring = 1; ring < 12; ring++) {
      let best = -1, near = Infinity;
      for (let r = r0 - ring; r <= r0 + ring; r++) for (let c = c0 - ring; c <= c0 + ring; c++) {
        if (r < 0 || c < 0 || r >= this.h || c >= this.w || this.blocked[r * this.w + c]) continue;
        const p = this.centre(r * this.w + c), d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < near) { near = d; best = r * this.w + c; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** A* over the grid, then straightened. Returns points ending at the goal, or null. */
  path(from, to) {
    const start = this.open(from.x, from.z), goal = this.open(to.x, to.z);
    if (start < 0 || goal < 0) return null;
    const { w, h, blocked } = this, n = w * h;
    const cost = this._cost ??= new Float32Array(n), came = this._came ??= new Int32Array(n);
    cost.fill(Infinity); came.fill(-1);
    const gc = goal % w, gr = Math.floor(goal / w);
    const guess = (i) => { const a = Math.abs((i % w) - gc), b = Math.abs(Math.floor(i / w) - gr); return Math.max(a, b) + 0.4142 * Math.min(a, b); };
    const heap = [], rank = [];
    const push = (i, f) => {
      let k = heap.length; heap.push(i); rank.push(f);
      while (k) { const up = (k - 1) >> 1; if (rank[up] <= f) break; heap[k] = heap[up]; rank[k] = rank[up]; k = up; }
      heap[k] = i; rank[k] = f;
    };
    const pop = () => {
      const top = heap[0], i = heap.pop(), f = rank.pop();
      if (heap.length) {
        let k = 0;
        for (;;) {
          let kid = 2 * k + 1;
          if (kid >= heap.length) break;
          if (kid + 1 < heap.length && rank[kid + 1] < rank[kid]) kid++;
          if (rank[kid] >= f) break;
          heap[k] = heap[kid]; rank[k] = rank[kid]; k = kid;
        }
        heap[k] = i; rank[k] = f;
      }
      return top;
    };
    cost[start] = 0; push(start, guess(start));
    while (heap.length) {
      const i = pop();
      if (i === goal) break;
      const c = i % w, r = Math.floor(i / w);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const c2 = c + dc, r2 = r + dr;
        if (c2 < 0 || r2 < 0 || c2 >= w || r2 >= h) continue;
        const j = r2 * w + c2;
        if (blocked[j] || (dr && dc && (blocked[r * w + c2] || blocked[r2 * w + c]))) continue;
        const g = cost[i] + (dr && dc ? 1.4142 : 1);
        if (g < cost[j] - 1e-4) { cost[j] = g; came[j] = i; push(j, g + guess(j)); }
      }
    }
    if (came[goal] < 0 && goal !== start) return null;
    const cells = [];
    for (let i = goal; i >= 0; i = came[i]) cells.push(i);
    const points = cells.reverse().map((i) => this.centre(i));
    if (start === this.cell(from.x, from.z)) points[0] = { x: from.x, z: from.z };      // set off from here, not from the middle of the square
    const straight = [points[0]];
    for (let i = 0; i < points.length - 1;) {
      let j = Math.min(points.length - 1, i + 60);
      while (j > i + 1 && !this.clear(points[i], points[j])) j--;
      straight.push(points[j]); i = j;
    }
    if (!this.blocked[this.cell(to.x, to.z)]) straight[straight.length - 1] = { x: to.x, z: to.z };
    return straight;
  }

  clear(a, b) {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.3);
    for (let i = 0; i <= steps; i++) if (this.blocked[this.cell(a.x + ((b.x - a.x) * i) / steps, a.z + ((b.z - a.z) * i) / steps)]) return false;
    return true;
  }

  /** Push a round body out of any wall it overlaps. */
  collide(p, radius = 0.36) {
    for (let pass = 0; pass < 2; pass++) {
      for (const b of this.near.get(`${Math.floor(p.x / 8)},${Math.floor(p.z / 8)}`) ?? []) this._out(b, p, radius);
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${Math.floor((p.x + i * radius) / 8)},${Math.floor((p.z + j * radius) / 8)}`;
        for (const b of this.near.get(key) ?? []) this._out(b, p, radius);
      }
    }
  }

  _out(b, p, radius) {
    const cx = Math.max(b.x0, Math.min(p.x, b.x1)), cz = Math.max(b.z0, Math.min(p.z, b.z1));
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= radius * radius) return;
    if (d2 > 1e-9) { const d = Math.sqrt(d2); p.x = cx + (dx / d) * radius; p.z = cz + (dz / d) * radius; return; }
    const out = [[p.x - b.x0, -1, 0], [b.x1 - p.x, 1, 0], [p.z - b.z0, 0, -1], [b.z1 - p.z, 0, 1]].sort((m, n) => m[0] - n[0])[0];
    p.x += out[1] * (out[0] + radius); p.z += out[2] * (out[0] + radius);
  }
}
