// Where everything stands in the temple. It draws nothing, so it can be tested on its own. temple.js builds it.
// The rule: a module lies as deep as the longest chain of imports that leads to it from one that nothing imports, so an import never leads outwards.
export const GALLERIES = [{ h: 67, y: 4, p: 72, run: 4, from: 1.5 }, { h: 47, y: 9, p: 52, run: 7, from: 4 }, { h: 31, y: 15, p: 36, run: 6, from: 9 }];     // h: how far out it stands, p: its platform, run: the length of its stairs
export const SUMMIT = { y: 24, p: 20, run: 7, from: 15 }, ISLAND = 1.5, WALL = 128, SHORE = 150, BANK = 190, STAIR = 3.5, YARD = 101;
export const GAP = 4, CORNER = 3.6;                                    // left free in a gallery for its gates and corner towers
/** The size of a temple that stands alone: its levels, how far out its wall and shore are, and the rows of shrines in its park. temple-isles.js makes others. */
export const GREAT = { galleries: GALLERIES, summit: SUMMIT, wall: WALL, shore: SHORE, park: [{ yard: YARD, shrines: [22, 48, 74] }] };
export const LEAST = 5.5;
const TOWERS = 5, SHRINES = GREAT.park[0].shrines, POSTS = 30;      // LEAST is the shortest stretch of gallery a module can have. POSTS is how many watch posts fit on a side of the wall
const TEST = /(^|[/_.])tests?([/_.]|$)/i;
export const isTest = (id) => TEST.test(id);

/** How deep each module lies. Modules that import each other in a circle lie equally deep. With `inner`, a circle that nothing else imports lies one deep, so that it doesn’t become a crowd of gates. */
export function depths(modules, inner = false) {
  const ids = Object.keys(modules), known = new Set(ids), out = new Map(ids.map((id) => [id, modules[id].out.filter((to) => to !== id && known.has(to))]));
  // Tarjan's circles, without recursion: a chain of imports can be longer than the stack.
  const at = new Map(), low = new Map(), stack = [], on = new Set(), ring = new Map(), rings = [];
  for (const root of ids) {
    if (at.has(root)) continue;
    const work = [[root, 0]];
    while (work.length) {
      const top = work.at(-1), [id] = top;
      if (!top[1]) { at.set(id, at.size); low.set(id, at.get(id)); stack.push(id); on.add(id); }
      const to = out.get(id)[top[1]++];
      if (to !== undefined) { if (!at.has(to)) work.push([to, 0]); else if (on.has(to)) low.set(id, Math.min(low.get(id), at.get(to))); continue; }
      work.pop(); const up = work.at(-1)?.[0]; if (up !== undefined) low.set(up, Math.min(low.get(up), low.get(id)));
      if (low.get(id) !== at.get(id)) continue;
      const mine = []; let one; do { one = stack.pop(); on.delete(one); mine.push(one); ring.set(one, rings.length); } while (one !== id);
      rings.push(mine);
    }
  }
  const deep = rings.map((ids) => (inner && ids.length > 1 ? 1 : 0));                                       // circles come out with what they import first, so going backwards every importer is settled in time
  for (let i = rings.length - 1; i >= 0; i--) for (const id of rings[i]) for (const to of out.get(id)) if (ring.get(to) !== i) deep[ring.get(to)] = Math.max(deep[ring.get(to)], deep[i] + 1);
  return new Map(ids.map((id) => [id, deep[ring.get(id)]]));
}

/** Which level a depth belongs to: 1 to 3 are the galleries, 4 the summit. Deep code is folded into the galleries, in order, so that five at most stand on the summit. With `tower`, shallow code has a summit too, if few enough modules lie deepest. */
export function folding(counts, tower = false) {
  const last = counts.length - 1;
  let top = last + 1; if (tower && last > 0 && last < 4 && counts[last] <= TOWERS) top = last; else for (let sum = 0; top > 4 && sum + counts[top - 1] <= TOWERS; top--) sum += counts[top - 1];
  const all = counts.slice(1, top).reduce((a, b) => a + b, 0), level = counts.map(() => 0);
  let before = 0;
  for (let d = 1; d <= last; d++) {
    if (d >= top) { level[d] = 4; continue; }
    level[d] = top <= 4 ? d : Math.max(level[d - 1] || 1, Math.min(3, 1 + Math.floor(((before + counts[d] / 2) / all) * 3))); before += counts[d];
  }
  return level;
}

const byLines = (modules) => (a, b) => modules[b].lines - modules[a].lines || (a < b ? -1 : 1);
/** A point on side q of a square around the middle, `along` it and `out` from the middle. The front gate is on side 0, to the south. */
export const spot = (q, along, out) => { const c = [1, 0, -1, 0][q], s = [0, 1, 0, -1][q]; return { x: along * c + out * s, z: out * c - along * s }; };
export const facing = (q) => [0, Math.PI / 2, Math.PI, -Math.PI / 2][q];
/** The ground between two points along a side and two distances out, as [x0, z0, x1, z1]. */
export function area(q, a0, a1, o0, o1) { const p = spot(q, a0, o0), r = spot(q, a1, o1); return [Math.min(p.x, r.x), Math.min(p.z, r.z), Math.max(p.x, r.x), Math.max(p.z, r.z)]; }

/** Who belongs where: gates, galleries, summit, park and watch posts. `why` says what there is no room for in a temple that stands alone. `own` is for the temples of temple-isles.js, which are made to measure. */
export function sort(modules, own = false) {
  const code = Object.fromEntries(Object.entries(modules).filter(([id]) => !isTest(id))), deep = depths(code, own), order = byLines(modules), imported = new Set(Object.values(code).flatMap((m) => m.out));
  const alone = Object.keys(code).filter((id) => !imported.has(id) && !code[id].out.some((to) => code[to])), left = Object.keys(code).filter((id) => !alone.includes(id)), counts = [];
  for (const id of left) counts[deep.get(id)] = (counts[deep.get(id)] ?? 0) + 1;
  const level = folding([...counts].map((n) => n ?? 0), own), at = (k) => left.filter((id) => level[deep.get(id)] === k).sort(order);
  const found = { deep, gates: at(0), galleries: [at(1), at(2), at(3)], summit: at(4).sort((a, b) => deep.get(b) - deep.get(a) || order(a, b)), park: alone.sort(order), tests: Object.keys(modules).filter(isTest).sort() };
  const room = GALLERIES.map(({ h }) => Math.floor((8 * (h - GAP - CORNER)) / LEAST)), full = found.galleries.findIndex((ids, i) => ids.length > room[i]);
  found.why = found.gates.length > 12 ? 'it has too many entry points' : full >= 0 ? 'it has too many modules' : found.park.length > SHRINES.length * 8 ? 'too many of its modules stand alone' : found.tests.length > POSTS * 4 ? 'it has too many test files' : '';
  return found;
}

/** The gates along the outer wall: the longest in the middle of the front, the others beside it and then on the other sides. `tight` if there is no room for them all. */
export function gatesOn(ids, modules, wall) {
  const used = [0, 1, 2, 3].map(() => [0, 0]); let next = 1, tight = false;
  const gates = ids.map((id, i) => {
    const long = Math.min(72, Math.max(18, modules[id].lines * 0.075)); let q = 0, mid = 0;
    if (i) { for (; q < 4; q++) { const [l, r] = used[q]; if (!l && !r) break; const s = r <= l ? 1 : -1, far = Math.min(l, r) + 6 + long / 2; if (far + long / 2 < wall - 8) { mid = s * far; break; } } if (q === 4) { q = 1 + (next++ % 3); mid = 0; tight = true; } }
    if (!mid && long / 2 > wall - 8) tight = true;
    used[q] = [Math.max(used[q][0], long / 2 - mid), Math.max(used[q][1], long / 2 + mid)]; return { id, q, mid, long };
  });
  return { gates, tight };
}

/** What stands along the causeway from the shore to the bank where you arrive, and round the bank. */
export function arrival(block, shore, bank) {
  for (const s of [-1, 1]) { block(area(0, ...[s * 4.4, s * 5.6].sort((a, b) => a - b), shore - 2, bank + 2), 2, 1); block(area(0, ...[s * 5.6, s * 40].sort((a, b) => a - b), bank - 2, bank + 1), 1, 1); block(area(0, ...[s * 30, s * 31].sort((a, b) => a - b), bank, bank + 20), 1, 1); }
  block(area(0, -31, 31, bank + 16, bank + 18), 1, 1);
}

/** The whole temple: where each module is, how high the ground is, and what stands in the way. */
export function plan(modules) {
  const who = sort(modules); if (who.why) throw new Error(`This codebase doesn’t fit in the temple yet: ${who.why}.`);
  const laid = lay(modules, who, GREAT, [{ q: 0, half: 4.4 }]), block = (box, y, height) => laid.walls.push({ box, y, height });
  arrival(block, SHORE, BANK);
  return { ...laid, start: { x: 0, z: 176 }, ground: (x, z) => groundAt(laid.levels, x, z), bounds: { x0: -SHORE - 4, x1: SHORE + 4, z0: -SHORE - 4, z1: BANK + 20 } };
}

/** Where shrines can stand in the park, in the order in which they are used: [side, along, out]. */
export const lawnsOf = ({ park }) => park.flatMap(({ yard, shrines }) => [0, 1, 3, 2].flatMap((q) => shrines.flatMap((a) => [[q, -a, yard], [q, a, yard]])));

/** One temple on its island, around the middle. `size` is made like GREAT, and `ways` lists the sides that a causeway comes in on, each with half its width. */
export function lay(modules, who, size, ways) {
  const { wall: WALL, shore: SHORE } = size, places = new Map(), walls = [], doors = [[], [], [], []], cut = [[], [], [], []];
  const levels = size.galleries.filter((_, i) => who.galleries[i].length || who.galleries.slice(i).some((g) => g.length) || who.summit.length); if (who.summit.length) levels.push(size.summit);
  const block = (box, y, height) => walls.push({ box, y, height });
  /** `front` lists the lines the functions stand along: [side, from, to, out]. */
  const settle = (id, kind, y, roof, front, areas, door, more = {}) => {
    const { fns } = modules[id], long = front.reduce((sum, [, a, b]) => sum + b - a, 0), posts = [], size = Math.max(0.3, Math.min(1, long / Math.max(1, fns.length) / 0.95));
    fns.forEach((_, i) => { let u = ((i + 0.5) / fns.length) * long; for (const [q, a, b, out, cx = 0, cz = 0] of front) { if (u > b - a) { u -= b - a; continue; } const p = spot(q, a + u, out); posts.push({ x: p.x + cx, z: p.z + cz, y, r: facing(q), size, fn: i }); break; } });
    places.set(id, { id, kind, depth: who.deep.get(id) ?? 0, y, roof, posts, areas, door, ...more });
  };
  const doorAt = (q, along, out, step, cx = 0, cz = 0) => { const to = (a, o) => { const p = spot(q, a, o); return { x: p.x + cx, z: p.z + cz }; }; return { ...to(along, out), visit: to(along, out + step), keeper: to(along + 1.5, out + 0.35), turn: facing(q) }; };

  // The galleries: walk round from the front gate, giving each module its share of the length.
  levels.forEach((R, k) => {
    for (let q = 0; q < 4; q++) {
      for (const s of [-1, 1]) {
        const span = (from, to) => [Math.min(s * from, s * to), Math.max(s * from, s * to)];
        block(area(q, ...span(STAIR, R.p), R.p - 0.3, R.p + 0.2), R.from, R.y - R.from + 0.4);                         // nobody falls off
        block(area(q, ...span(STAIR, STAIR + 1), R.p, R.p + R.run), R.from, (R.y - R.from) * 0.7);                       // beside the stairs
        if (!R.h) continue;
        block(area(q, ...span(GAP, R.h), R.h - 2.95, R.h - 2.25), R.y, 5.5);                                           // the back wall
        block(area(q, ...span(2.7, GAP), R.h - 4.1, R.h + 0.5), R.y, 6); block(area(q, ...span(2.7, 3.4), R.h + 3.4, R.h + 4.1), R.y, 6);
        if (s > 0) block(area(q, R.h - 3.2, R.h + 3.2, R.h - 3.2, R.h + 3.2), R.y, 14);
      }
    }
    if (!R.h) return;
    const own = who.galleries[k], half = R.h - GAP - CORNER, ways = [], room = 8 * half; for (let i = 0; i < 4; i++) { const q = (4 - i) % 4; ways.push([q, -1], [(q + 3) % 4, 1]); }        // clockwise from the front gate: out to a corner, and on to the next gate
    const lines = own.reduce((n, id) => n + modules[id].lines, 0) || 1, wish = own.map((id) => Math.max(LEAST, (modules[id].lines / lines) * room)), spare = room - LEAST * own.length, over = wish.reduce((n, w) => n + w - LEAST, 0) || 1; let u = 0;
    own.forEach((id, i) => {
      const from = u, to = (u += LEAST + ((wish[i] - LEAST) * spare) / over), front = [], stretches = [];
      ways.forEach(([q, s], w) => { const a = Math.max(from, w * half), b = Math.min(to, (w + 1) * half); if (b - a < 0.4) return; const at = (v) => (s < 0 ? -(GAP + v - w * half) : GAP + half - (v - w * half)), [x0, x1] = [at(a), at(b)].sort((m, n) => m - n); front.push([q, x0, x1, R.h + 2.5]); stretches.push({ q, from: x0, to: x1, out: R.h }); });
      const main = stretches.reduce((best, s) => (s.to - s.from > best.to - best.from ? s : best)), mid = (main.from + main.to) / 2;
      settle(id, 'gallery', R.y, R.y + 8.4, front, stretches.map((s) => area(s.q, s.from, s.to, s.out - 2.6, s.out + 4.7)), doorAt(main.q, mid, R.h + 2.8, 1.1), { gallery: k + 1, stretches, main, middle: spot(main.q, mid, R.h) });
    });
  });

  // The summit: what lies deepest, the deepest of all in the middle.
  who.summit.forEach((id, i) => {
    const [cx, cz] = [[0, 0], [-14.2, 14.2], [14.2, 14.2], [-14.2, -14.2], [14.2, -14.2]][i], half = i ? 4.6 : 7.2, sides = i ? [cx < 0 ? 1 : 3, cz > 0 ? 2 : 0] : [0, 1, 2, 3], { y } = size.summit;       // the corner towers show their functions to the middle
    block([cx - half + 0.9, cz - half + 0.9, cx + half - 0.9, cz + half - 0.9], y, 14);
    settle(id, 'summit', y, y + 16, sides.map((q) => [q, -half + 0.5, half - 0.5, half, cx, cz]), [[cx - half - 1.2, cz - half - 1.2, cx + half + 1.2, cz + half + 1.2]], doorAt(sides[0], 0, half + 0.5, 1, cx, cz), { half, first: !i, middle: { x: cx, z: cz } });
  });

  // The gates, in the outer wall. Without any, there is a plain way in at the front.
  if (!who.gates.length) { cut[0].push([-4, 4]); doors[0].push(0); }
  gatesOn(who.gates, modules, WALL).gates.forEach(({ id, q, mid, long }, i) => {
    doors[q].push(mid); cut[q].push([mid - long / 2, mid + long / 2]);
    for (const s of [-1, 1]) block(area(q, ...[mid + s * 2.8, mid + s * long / 2].sort((a, b) => a - b), WALL - 2.95, WALL - 1.6), ISLAND, 6);
    const wings = [[mid - long / 2, mid - 4.6], [mid + 4.6, mid + long / 2]];
    for (const s of [-1, 1]) block(area(q, ...[mid + s * 2.8, mid + s * 4.6].sort((a, b) => a - b), WALL - 4.5, WALL + 1), ISLAND, 8);
    settle(id, 'gate', ISLAND, ISLAND + (i ? 20 : 26), wings.map(([a, b]) => [q, a, b, WALL + 2.5]), [area(q, mid - long / 2, mid + long / 2, WALL - 2.6, WALL + 7)], doorAt(q, mid + 2.2, WALL + 4.6, 1.8), { q, mid, long, wings, first: !i, middle: spot(q, mid, WALL) });
  });

  // The rest of the outer wall, with a watch post for every test file.
  const open = [], TW = WALL - 6;
  cut.forEach((gone, q) => { let at = -WALL; for (const [a, b] of [...gone.sort((m, n) => m[0] - n[0]), [WALL, WALL]]) { if (a - at > 0.5) { block(area(q, at, a, WALL - 0.8, WALL + 0.8), ISLAND, 6); open.push({ q, from: at, to: a }); } at = b; } });
  const free = open.map(({ q, from, to }) => ({ q, from: Math.max(-TW, from + 3), to: Math.min(TW, to - 3) })).filter((o) => o.to - o.from > 3), length = free.reduce((n, o) => n + o.to - o.from, 0);
  who.tests.forEach((id, i) => {
    let u = ((i + 0.5) / who.tests.length) * length, o; for (o of free) { if (u <= o.to - o.from) break; u -= o.to - o.from; }
    const along = o.from + u, back = (o.q + 2) % 4, high = 6 + Math.min(12, modules[id].lines / 60), p = spot(o.q, along, WALL), door = spot(o.q, along, WALL - 2.7), to = spot(o.q, along, WALL - 4.4), beside = spot(o.q, along + 1.5, WALL - 3);
    block([p.x - 2, p.z - 2, p.x + 2, p.z + 2], ISLAND, high);
    settle(id, 'test', ISLAND, ISLAND + high + 5, [[back, -1.6, 1.6, 2.1, p.x, p.z]], [area(o.q, along - 2.4, along + 2.4, WALL - 5, WALL + 2)], { ...door, visit: to, keeper: beside, turn: facing(back) }, { high, q: o.q, middle: p });
  });

  // The park: what nothing imports and which imports nothing.
  const lawns = lawnsOf(size);
  who.park.forEach((id, i) => {
    const [q, along, YARD] = lawns[i], half = Math.min(9.5, 3 + Math.sqrt(modules[id].lines) * 0.33), p = spot(q, along, YARD), deep = 3.2, turned = (k) => (q + k) % 4;
    block(area(q, along - half + 1.2, along + half - 1.2, YARD - deep + 1.3, YARD + deep - 1.3), ISLAND, 6);
    settle(id, 'park', ISLAND, ISLAND + 9, [[turned(0), -half, half, deep, p.x, p.z], [turned(1), -deep, deep, half, p.x, p.z], [turned(2), -half, half, deep, p.x, p.z], [turned(3), -deep, deep, half, p.x, p.z]], [area(q, along - half - 2, along + half + 2, YARD - deep - 2, YARD + deep + 2)], doorAt(q, along, YARD + deep + 0.5, 1.2), { q, along, out: YARD, half, deep, middle: p });
  });

  // The shore, open where a causeway comes in.
  for (let q = 0; q < 4; q++) { const way = ways.find((w) => w.q === q); for (const s of way ? [-1, 1] : [0]) block(s ? area(q, ...[s * way.half, s * SHORE].sort((a, b) => a - b), SHORE - 2, SHORE) : area(q, -SHORE, SHORE, SHORE - 2, SHORE), ISLAND, 0.8); }
  return { who, places, walls, levels, doors, open, size, ways };
}

/** How high the ground is, with stairs only where stairs are. */
export function groundAt(levels, x, z) {
  const a = Math.max(Math.abs(x), Math.abs(z)), b = Math.min(Math.abs(x), Math.abs(z));
  if (a > BANK + 4) return 1.2;
  if (a > SHORE - 4) return Math.abs(x) < 6 && z > 0 ? (a > BANK ? 2.25 - ((a - BANK) / 4) * 1.05 : a < SHORE ? ISLAND + ((a - SHORE + 4) / 4) * 0.75 : 2.25) : ISLAND;
  let y = ISLAND;
  for (const R of levels) { if (a <= R.p) y = R.y; else if (b < STAIR + 0.1 && a < R.p + R.run) y = R.from + (R.y - R.from) * (1 - (a - R.p) / R.run); else break; }
  return y;
}
