// Lays the tracks of the circuit board: for every import a line of copper from the part that imports to the part that is imported.
// All the importers of one module share its track, so each joins the nearest piece that already leads there. Tracks turn by 45 degrees,
// and lie on two layers that may cross each other. Nothing here draws anything, so that a worker or a test can run it.

const CELL = 0.5, MARGIN = 1, BEND = 0.7, SHARE = 5, MOST = 24;            // metres; then what a bend and each track already in a cell cost, in cells
const HASTE = 1.25, PATIENCE = 2e5, HURRY = 2e4;                      // how much further than the shortest way a track may go, for being found sooner; and on a crowded board, after how many steps it hurries, and how soon it hurries twice as much
const DX = [0, 1, 1, 1, 0, -1, -1, -1], DZ = [-1, -1, 0, 1, 1, 1, 0, -1], LONG = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2], LAYER = [0, 0, 1, 0, 0, 0, 1, 0];

export class Router {
  /** blocks are the parts, as { id: { x, z, w, d } }, and bounds the edges of the board. */
  constructor(blocks, { x0, x1, z0, z1 }) {
    Object.assign(this, { x0, z0, w: Math.ceil((x1 - x0) / CELL) + 1, h: Math.ceil((z1 - z0) / CELL) + 1 });
    const n = this.w * this.h; this.wall = new Uint8Array(n); this.used = [new Uint8Array(n), new Uint8Array(n)];
    this.cost = new Float32Array(n * 8); this.seen = new Uint32Array(n * 8); this.from = new Int32Array(n * 8); this.round = 0; this.heap = []; this.rank = [];
    this.plots = new Map(Object.entries(blocks).map(([id, b]) => [id, [this.col(b.x - b.w / 2 - MARGIN), this.row(b.z - b.d / 2 - MARGIN), this.col(b.x + b.w / 2 + MARGIN), this.row(b.z + b.d / 2 + MARGIN)]]));
    for (const [a, b, c, d] of this.plots.values()) for (let r = b + 1; r < d; r++) for (let q = a + 1; q < c; q++) this.wall[r * this.w + q] = 1;
    this.nets = new Map();                                             // by the module that is imported: { key, tracks }
  }

  col(x) { return Math.max(1, Math.min(this.w - 2, Math.round((x - this.x0) / CELL))); }
  row(z) { return Math.max(1, Math.min(this.h - 2, Math.round((z - this.z0) / CELL))); }

  /** Where tracks may touch a part, each with the direction that leads straight away from it. */
  pads(id) {
    const [a, b, c, d] = this.plots.get(id), out = [];
    for (let q = a + 1; q < c; q++) out.push([b * this.w + q, 0], [d * this.w + q, 4]);
    for (let r = b + 1; r < d; r++) out.push([r * this.w + a, 6], [r * this.w + c, 2]);
    return out.filter(([i]) => !this.wall[i]);
  }

  push(state, f) {
    const { heap, rank } = this; let k = heap.length; heap.push(state); rank.push(f);
    while (k) { const up = (k - 1) >> 1; if (rank[up] <= f) break; heap[k] = heap[up]; rank[k] = rank[up]; k = up; }
    heap[k] = state; rank[k] = f;
  }
  pop() {
    const { heap, rank } = this, top = heap[0], state = heap.pop(), f = rank.pop();
    if (heap.length) {
      let k = 0;
      for (;;) { let kid = 2 * k + 1; if (kid >= heap.length) break; if (kid + 1 < heap.length && rank[kid + 1] < rank[kid]) kid++; if (rank[kid] >= f) break; heap[k] = heap[kid]; rank[k] = rank[kid]; k = kid; }
      heap[k] = state; rank[k] = f;
    }
    return top;
  }

  /** The cells from a part to any of the goals, which lie round the part `to` or on a track that leads there. */
  find(id, to, goals) {
    const { w, h, wall, used, cost, seen, from } = this, [a, b, c, d] = this.plots.get(to), round = ++this.round; let steps = 0; this.heap.length = this.rank.length = 0;
    const guess = (i) => { const q = i % w, r = (i / w) | 0, x = Math.max(a - q, 0, q - c), z = Math.max(b - r, 0, r - d); return HASTE * (1 + Math.max(0, steps - PATIENCE) / HURRY) * (Math.max(x, z) + 0.4142 * Math.min(x, z)); };
    for (const [i, way] of this.pads(id)) { const s = i * 8 + way; cost[s] = 0; seen[s] = round; from[s] = -1; this.push(s, guess(i)); }
    while (this.heap.length) {
      const s = this.pop(), i = s >> 3, way = s & 7; steps++;
      if (goals.has(i)) { const cells = []; for (let q = s; q >= 0; q = from[q]) cells.push(q >> 3); return cells.reverse(); }
      for (const turn of [0, -1, 1]) {
        const next = (way + turn + 8) & 7, q = (i % w) + DX[next], r = ((i / w) | 0) + DZ[next], j = r * w + q;
        if (q < 1 || r < 1 || q >= w - 1 || r >= h - 1 || wall[j]) continue;
        const g = cost[s] + LONG[next] * (1 + Math.min(MOST, SHARE * used[LAYER[next]][j])) + (turn ? BEND : 0), t = j * 8 + next;
        if (seen[t] !== round || g < cost[t] - 1e-3) { cost[t] = g; seen[t] = round; from[t] = s; this.push(t, g + guess(j)); }
      }
    }
    return null;
  }

  mark(cells, by) {
    const here = [new Set(), new Set()];
    for (let k = 1; k < cells.length; k++) here[Math.abs(cells[k] - cells[k - 1]) === 1 ? 1 : 0].add(cells[k - 1]).add(cells[k]);
    here.forEach((all, layer) => { for (const i of all) this.used[layer][i] = Math.max(0, Math.min(255, this.used[layer][i] + by)); });
  }
  points(cells) {
    const out = [];
    cells.forEach((i, k) => { if (k && k < cells.length - 1 && cells[k + 1] - i === i - cells[k - 1]) return; out.push(this.x0 + (i % this.w) * CELL, this.z0 + ((i / this.w) | 0) * CELL); });
    return out;
  }

  /** Take the tracks to a module away. */
  drop(to) { for (const t of this.nets.get(to)?.tracks ?? []) this.mark(t.cells, -1); this.nets.delete(to); }
  /** Lay the tracks to `to` from everything that imports it, the nearest first. A track is { from, to, joins, points }: joins is the place in this list of the track it ends at, or -1 where it reaches the part. */
  lay(to, importers) {
    this.drop(to); const [a, b, c, d] = this.plots.get(to), far = (id) => { const [e, f, g, k] = this.plots.get(id); return Math.hypot(a + c - e - g, b + d - f - k); };
    const goals = new Map(this.pads(to).map(([i]) => [i, -1])), tracks = [];
    for (const from of [...importers].sort((p, q) => far(p) - far(q))) {
      const cells = this.find(from, to, goals); if (!cells) continue;
      const joins = goals.get(cells.at(-1)); for (const i of cells) if (!goals.has(i)) goals.set(i, tracks.length);
      this.mark(cells, 1); tracks.push({ from, to, joins, points: this.points(cells), cells });
    }
    this.nets.set(to, { key: [...importers].sort().join('\n'), tracks }); return tracks;
  }

  /** The nets that these imports ask for and that aren't laid yet, the shortest first so that long ones go round them. Those no longer asked for are dropped and named. */
  ask(imports) {
    const want = new Map(); for (const [from, to] of imports) if (from !== to && this.plots.has(from) && this.plots.has(to)) want.set(to, (want.get(to) ?? new Set()).add(from));
    const gone = [...this.nets.keys()].filter((to) => this.nets.get(to).key !== [...(want.get(to) ?? [])].sort().join('\n')); for (const to of gone) this.drop(to);
    const at = (id) => { const [a, b, c, d] = this.plots.get(id); return [a + c, b + d]; }, long = ([to, all]) => Math.max(...[...all].map((id) => Math.hypot(at(id)[0] - at(to)[0], at(id)[1] - at(to)[1])));
    return { gone, todo: [...want].filter(([to]) => !this.nets.has(to)).map((net) => [long(net), net]).sort((p, q) => p[0] - q[0]).map(([, [to, all]]) => [to, [...all]]) };
  }
}
