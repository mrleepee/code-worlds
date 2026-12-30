// Where everything stands when a codebase is too big for one temple: every borough has a temple on an island of its own, and causeways join them. It draws nothing.
// Inside a temple the rule of temple-plan.js holds. Imports between boroughs go over the causeways, and the more of them take one, the wider it is.
import { area, arrival, BANK, gatesOn, GREAT, ISLAND, LEAST, lay, plan, SHORE, sort, STAIR } from './temple-plan.js';

const RISES = [[2.5, 4], [5, 7], [6, 6]], WATER = 44, DECK = 2.25, RAMP = 4, ARRIVE = 4.4;      // how high each gallery stands above the one outside it, and how long its stairs are; metres of water between islands; how high the causeways are
const sum = (list) => list.reduce((a, b) => a + b, 0);

/** The boroughs of a codebase, as { id, name, modules: [ids] }. */
export function boroughsOf({ modules, districts = [], boroughs = [] }) {
  const of = new Map(districts.map((d) => [d.id, d.borough])), groups = new Map(boroughs.map((b) => [b.id, { id: b.id, name: b.name ?? b.id, modules: [] }]));
  for (const [id, m] of Object.entries(modules)) { const b = of.get(m.district) ?? ''; if (!groups.has(b)) groups.set(b, { id: b, name: b || 'Elsewhere', modules: [] }); groups.get(b).modules.push(id); }
  return [...groups.values()].filter((g) => g.modules.length);
}

/** How big a temple has to be for what is in it, made like GREAT. It is worked out from the middle to the shore. */
export function measure(who, modules) {
  const last = who.galleries.findLastIndex((g) => g.length), rings = [], top = who.summit.length;
  let foot = top ? (top > 1 ? 20 : 12) + 7 : 0;
  for (let i = last; i >= 0; i--) {
    const ids = who.galleries[i], need = Math.max(ids.length * LEAST * 1.1, sum(ids.map((id) => Math.max(LEAST, Math.min(30, modules[id].fns.length * 0.6))))) / 8 + 7.6;
    const h = Math.ceil(Math.max(foot ? foot + 5 : 14, need)); rings[i] = { h, p: h + 5, run: RISES[i][1] }; foot = h + 5 + RISES[i][1];
  }
  let y = ISLAND; rings.forEach((R, i) => { R.from = y; R.y = y += RISES[i][0]; });
  const summit = { y: y + (top > 1 ? 9 : 6), p: top > 1 ? 20 : 12, run: 7, from: y };
  const rows = (out) => { const all = []; for (let yard = out; yard >= Math.max(foot + 10, 32); yard -= 14) { const shrines = []; for (let a = 15; a <= yard - 17; a += 26) shrines.push(a); all.push({ yard, shrines }); } return all; };
  const room = (out) => sum(rows(out).map((r) => r.shrines.length * 8)); let least = foot + 10; while (room(least) < who.park.length) least++;
  let wall = Math.max(24, who.park.length ? least + 14 : foot + 14);
  const long = () => 8 * (wall - 10) - sum(gatesOn(who.gates, modules, wall).gates.map((g) => g.long + 6));
  while (gatesOn(who.gates, modules, wall).tight || long() < who.tests.length * 8) wall += 2;
  const yard = Math.max(least, Math.min(wall - 14, (foot + wall) / 2));
  return { galleries: rings, summit, wall, shore: wall + 14, park: rows(yard) };
}

/** Where the islands lie: on a grid, the one that imports most from the others in the middle of the front, and those that import each other close together. */
function settle(isles, links) {
  const n = isles.length, columns = Math.ceil(Math.sqrt(n * 1.3)), rows = Math.ceil(n / columns), middle = Math.floor((columns - 1) / 2);
  const near = Array.from({ length: columns }, (_, c) => c).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle) || a - b), cells = [];
  for (let r = 0; r < rows; r++) for (const c of near) if (cells.length < n) cells.push([c, r]);                    // the last row, at the back, fills from the middle
  const give = isles.map(() => 0); for (const { a, b, n: k } of links) { give[a] += k; give[b] -= k; }
  const order = isles.map((_, i) => i).sort((a, b) => isles[b].size.shore - isles[a].size.shore || (isles[a].id < isles[b].id ? -1 : 1));
  const front = order.reduce((best, i) => (give[i] > give[best] ? i : best), order[0]), at = [front, ...order.filter((i) => i !== front)];           // which island is in each cell
  const lines = () => {
    const wide = Array(columns).fill(0), deep = Array(rows).fill(0); at.forEach((i, k) => { const [c, r] = cells[k], { shore } = isles[i].size; wide[c] = Math.max(wide[c], shore); deep[r] = Math.max(deep[r], shore); });
    const run = (list) => { let u = 0; return list.map((s, k) => (u += k ? list[k - 1] + s + WATER : 0)); }; return { x: run(wide), z: run(deep).map((v) => -v) };
  };
  const total = sum(links.map((l) => l.n)) || 1, x = [], z = [];
  const cost = () => { const to = lines(); at.forEach((i, k) => { x[i] = to.x[cells[k][0]]; z[i] = to.z[cells[k][1]]; }); return sum(links.map(({ a, b, n: k }) => k * (Math.abs(x[a] - x[b]) + Math.abs(z[a] - z[b])))) / total + 0.3 * (to.x.at(-1) - to.z.at(-1)); };
  let best = cost();
  for (let pass = 0, better = true; better && pass < 12; pass++) {
    better = false;
    for (let i = 1; i < n; i++) for (let j = i + 1; j < n; j++) { [at[i], at[j]] = [at[j], at[i]]; const now = cost(); if (now < best - 1e-6) { best = now; better = true; } else [at[i], at[j]] = [at[j], at[i]]; }
  }
  cost(); const [ox, oz] = [x[front], z[front]]; at.forEach((i, k) => Object.assign(isles[i], { x: x[i] - ox || 0, z: z[i] - oz || 0, cell: cells[k] }));
  return front;
}

/** The causeways between neighbouring islands. Imports take the shortest way, and a causeway that none take is left out, unless an island would be cut off. */
function join(isles, links) {
  const roads = [], from = isles.map(() => []);
  isles.forEach((A, a) => isles.forEach((B, b) => {
    const q = B.cell[1] === A.cell[1] && B.cell[0] === A.cell[0] + 1 ? 1 : B.cell[0] === A.cell[0] && B.cell[1] === A.cell[1] + 1 ? 2 : -1; if (q < 0) return;
    const road = { a, b, q, n: 0, long: Math.abs(A.x - B.x) + Math.abs(A.z - B.z) }; roads.push(road); from[a].push([road, b]); from[b].push([road, a]);
  }));
  const ways = isles.map((_, start) => {                                          // the shortest ways from every island
    const far = isles.map(() => Infinity), by = [], open = new Set(isles.keys()); far[start] = 0;
    while (open.size) { let i = -1; for (const k of open) if (i < 0 || far[k] < far[i]) i = k; open.delete(i); for (const [road, to] of from[i]) if (far[i] + road.long < far[to] - 1e-6) { far[to] = far[i] + road.long; by[to] = [road, i]; } }
    return by;
  });
  for (const { a, b, n } of links) for (let i = b; i !== a; ) { const [road, back] = ways[a][i]; road.n += n; i = back; }
  const root = isles.map((_, i) => i), find = (i) => { while (root[i] !== i) i = root[i]; return i; };
  const kept = [...roads].sort((p, r) => r.n - p.n || p.long - r.long || p.a - r.a || p.b - r.b).filter((road) => { const [a, b] = [find(road.a), find(road.b)]; if (!road.n && a === b) return false; root[a] = b; return true; });
  const most = Math.max(1, ...kept.map((r) => r.n));
  return kept.map((r) => ({ ...r, half: Math.round((3 + 5 * Math.sqrt(r.n / most)) * 10) / 10 }));
}

/** How high the ground of one temple is, seen from its middle. */
function groundOn({ levels, size, ways }, x, z) {
  const a = Math.max(Math.abs(x), Math.abs(z)), b = Math.min(Math.abs(x), Math.abs(z)); let y = ISLAND;
  if (a > size.shore - RAMP) { for (const { q, half } of ways) { const c = [1, 0, -1, 0][q], s = [0, 1, 0, -1][q], out = x * s + z * c; if (out > size.shore - RAMP && Math.abs(x * c - z * s) < half + 1.6) return ISLAND + Math.min(1, (out - size.shore + RAMP) / RAMP) * (DECK - ISLAND); } return ISLAND; }
  for (const R of levels) { if (a <= R.p) y = R.y; else if (b < STAIR + 0.1 && a < R.p + R.run) y = R.from + (R.y - R.from) * (1 - (a - R.p) / R.run); else break; }
  return y;
}

/** Move what `lay` made from the middle of the world to its island. */
function moved(place, dx, dz) {
  const p = (at) => ({ ...at, x: at.x + dx, z: at.z + dz }), box = ([a, b, c, d]) => [a + dx, b + dz, c + dx, d + dz];
  return { ...place, posts: place.posts.map(p), areas: place.areas.map(box), middle: p(place.middle), door: { ...p(place.door), visit: p(place.door.visit), keeper: p(place.door.keeper) } };
}

/**
 * Where everything is, whatever the size of the codebase. What fits in one temple gets exactly the temple of temple-plan.js. `groups` is what boroughsOf gives.
 * Each of `isles` has its own places, seen from its middle at x, z. `places` and `walls` are the same things in the world.
 */
export function isles(modules, groups = []) {
  if (!sort(modules).why) {
    const laid = plan(modules);
    return { ...laid, isles: [{ ...laid, id: '', name: '', x: 0, z: 0, front: true }], roads: [], lake: [-BANK, -BANK, BANK, BANK], bank: BANK };
  }
  const own = groups.length > 1 ? groups : [{ id: groups[0]?.id ?? '', name: groups[0]?.name ?? '', modules: Object.keys(modules) }], home = new Map(own.flatMap((g, i) => g.modules.map((id) => [id, i]))), pairs = new Map();
  for (const [id, m] of Object.entries(modules)) for (const to of m.out) { const a = home.get(id), b = home.get(to); if (b === undefined || a === b) continue; const key = `${a} ${b}`; pairs.set(key, { a, b, n: (pairs.get(key)?.n ?? 0) + 1 }); }
  const links = [...pairs.values()], all = own.map(({ id, name, modules: ids }) => {
    const inside = new Set(ids), mine = Object.fromEntries(ids.map((k) => [k, { ...modules[k], out: modules[k].out.filter((to) => inside.has(to)) }])), who = sort(mine, true);
    return { id, name, mine, who, size: measure(who, mine) };
  });
  const front = settle(all, links), roads = join(all, links), places = new Map(), walls = [], block = (box, y, height) => walls.push({ box, y, height });
  const done = all.map(({ mine, who, size, ...isle }, i) => {
    const ways = roads.flatMap((r) => (r.a === i ? [{ q: r.q, half: r.half }] : r.b === i ? [{ q: (r.q + 2) % 4, half: r.half }] : [])); if (i === front) ways.push({ q: 0, half: ARRIVE });
    const laid = lay(mine, who, size, ways);
    for (const [id, place] of laid.places) places.set(id, { ...moved(place, isle.x, isle.z), isle: isle.id });
    for (const { box: [a, b, c, d], y, height } of laid.walls) block([a + isle.x, b + isle.z, c + isle.x, d + isle.z], y, height);
    return { ...isle, ...laid, front: i === front };
  });
  const edge = (f) => Math.max(...done.map(f)), bank = edge((i) => i.z + i.size.shore) + BANK - SHORE, first = done[front].size.shore;
  const lake = [-edge((i) => i.size.shore - i.x) - BANK + SHORE, -edge((i) => i.size.shore - i.z) - BANK + SHORE, edge((i) => i.x + i.size.shore) + BANK - SHORE, bank];
  arrival(block, first, bank);
  for (const r of roads) {
    const A = done[r.a], B = done[r.b], long = r.long - A.size.shore - B.size.shore, put = (a0, a1, o0, o1) => { const [x0, z0, x1, z1] = area(r.q, a0, a1, A.size.shore + o0, A.size.shore + o1); return [x0 + A.x, z0 + A.z, x1 + A.x, z1 + A.z]; };
    Object.assign(r, { from: A.id, to: B.id, box: put(-r.half, r.half, 0, long), length: long });
    for (const s of [-1, 1]) block(put(...[s * r.half, s * (r.half + 1.2)].sort((m, n) => m - n), -2, long + 2), 2, 1);
  }
  const ground = (x, z) => {
    for (const i of done) if (Math.abs(x - i.x) <= i.size.shore && Math.abs(z - i.z) <= i.size.shore) return groundOn(i, x - i.x, z - i.z);
    for (const { box: [a, b, c, d] } of roads) if (x > a - 1.6 && x < c + 1.6 && z > b - 1.6 && z < d + 1.6) return DECK;
    if (Math.abs(x) < 6 && z > first && z < bank + RAMP) return z > bank ? DECK - ((z - bank) / RAMP) * 1.05 : DECK;
    return x < lake[0] - RAMP || x > lake[2] + RAMP || z < lake[1] - RAMP || z > bank + RAMP ? 1.2 : ISLAND;
  };
  return { isles: done, roads, places, walls, ground, lake, bank, start: { x: 0, z: Math.min(first + 26, bank - 6) }, bounds: { x0: lake[0], x1: lake[2], z0: lake[1], z1: bank + 20 } };
}
