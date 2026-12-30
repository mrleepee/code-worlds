// node --test temple-isles.test.mjs: where the islands of a big codebase lie, and whether one can walk to every door on them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { boroughsOf, isles } from './temple-isles.js';
import { Nav } from './nav.js';
import { plan } from './temple-plan.js';

/** A made-up codebase: `sizes` says how many modules each borough has. Every third import or so goes to another borough. The same every time. */
function town(sizes, loose = 0) {
  let seed = 7; const dice = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const modules = {}, districts = [], boroughs = sizes.map((_, b) => ({ id: `b${b}`, name: `Borough ${b}`, districts: [`d${b}`] }));
  sizes.forEach((n, b) => {
    districts.push({ id: `d${b}`, borough: `b${b}` });
    for (let i = 0; i < n; i++) {
      const out = new Set(); for (let k = 0; k < 3; k++) { const c = dice(3) ? b : dice(sizes.length), j = c === b ? i + 1 + dice(8) : dice(sizes[c]); if (j < sizes[c]) out.add(`b${c}/m${j}.py`); }
      modules[`b${b}/m${i}.py`] = { district: `d${b}`, out: [...out], lines: 40 + dice(900), fns: Array.from({ length: dice(24) }, (_, k) => ({ n: `f${k}`, k: 'function', a: k, b: k })) };
    }
    for (let i = 0; i < loose; i++) modules[`b${b}/loose${i}.py`] = { district: `d${b}`, out: [], lines: 90, fns: [] };
    modules[`b${b}/test_all.py`] = { district: `d${b}`, out: [`b${b}/m0.py`], lines: 100, fns: [] };
  });
  return { modules, districts, boroughs };
}
const laid = (data) => isles(data.modules, boroughsOf(data)), big = town([60, 43, 42, 41, 21, 18, 13, 13, 7, 5, 3], 1), lots = laid(big);
function reach(p, modules) {
  const nav = new Nav(p.bounds); for (const { box, height } of p.walls) nav.add(box, height);
  assert.deepEqual([...p.places.keys()].sort(), Object.keys(modules).sort());
  for (const { id, door, posts } of p.places.values()) {
    assert.equal(posts.length, modules[id].fns.length, id);
    const way = nav.path(p.start, door.visit); assert.ok(way, `no way to ${id}`);
    assert.ok(Math.hypot(way.at(-1).x - door.visit.x, way.at(-1).z - door.visit.z) < 1.2, `${id} is out of reach`);
    let y = p.ground(p.start.x, p.start.z);
    for (let i = 1; i < way.length; i++) { const [a, b] = [way[i - 1], way[i]], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1); for (let k = 1; k <= n; k++) { const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n, to = p.ground(x, z); assert.ok(Math.abs(to - y) < 0.5, `a step of ${(to - y).toFixed(2)} at ${x.toFixed(1)}, ${z.toFixed(1)} to ${id}`); y = to; } }
  }
}

test('a codebase that fits in one temple keeps the temple it had', () => {
  const data = town([14, 12]), one = plan(data.modules), p = laid(data);
  assert.equal(p.isles.length, 1); assert.equal(p.roads.length, 0);
  assert.deepEqual([...p.places], [...one.places]); assert.deepEqual(p.walls, one.walls); assert.deepEqual([p.start, p.bounds], [one.start, one.bounds]);
});
test('every borough of a big codebase has an island, and none touch', () => {
  assert.deepEqual(lots.isles.map((i) => i.name).sort(), big.boroughs.map((b) => b.name).sort());
  for (const a of lots.isles) for (const b of lots.isles) if (a !== b) assert.ok(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) >= a.size.shore + b.size.shore + 40, `${a.name} and ${b.name}`);
  for (const { id, isle } of lots.places.values()) assert.equal(isle, id.split('/')[0]);
});
test('you can walk over the causeways to every door, and never up a step higher than a stair', () => reach(lots, big.modules));
test('a big codebase in one borough, and boroughs of loose or no modules, can be walked too', () => {
  const one = town([150], 30); assert.equal(laid(one).isles.length, 1); reach(laid(one), one.modules);
  const odd = town([1, 0, 2, 90], 9); assert.equal(laid(odd).isles.length, 4); reach(laid(odd), odd.modules);
});
test('modules that import each other in a circle stand in a gallery, and there is still a way in', () => {
  const data = town([30, 90]); for (let i = 0; i < 30; i++) data.modules[`b0/m${i}.py`].out = [`b0/m${(i + 1) % 30}.py`];
  const p = laid(data), isle = p.isles.find((i) => i.id === 'b0'); assert.equal(isle.who.gates.length, 0); assert.equal(isle.who.galleries[0].length, 30); reach(p, data.modules);
});
test('inside a temple an import never leads outwards', () => {
  const rank = ({ kind, gallery }) => ({ gate: 0, gallery, summit: 4 })[kind];
  for (const [id, p] of lots.places) if (rank(p) >= 0) for (const to of big.modules[id].out) { const r = lots.places.get(to); if (r.isle === p.isle) assert.ok(rank(r) >= rank(p), `${id} to ${to}`); }
});
test('nothing in a temple stands where something else does', () => {
  const apart = ([a, b, c, d], [e, f, g, h]) => c <= e + 0.01 || g <= a + 0.01 || d <= f + 0.01 || h <= b + 0.01, all = [...lots.places.values()].filter((p) => p.kind !== 'test');
  for (const p of all) for (const q of all) if (p !== q && p.isle === q.isle) for (const a of p.areas) for (const b of q.areas) assert.ok(apart(a, b), `${p.id} and ${q.id}`);
});
test('causeways that carry more imports are wider, and every island can be reached', () => {
  const by = [...lots.roads].sort((a, b) => a.n - b.n); for (let i = 1; i < by.length; i++) assert.ok(by[i].half >= by[i - 1].half);
  const seen = new Set([lots.isles.find((i) => i.front).id]); for (let more = true; more; ) { more = false; for (const { from, to } of lots.roads) if (seen.has(from) !== seen.has(to)) { seen.add(from).add(to); more = true; } }
  assert.equal(seen.size, lots.isles.length);
});
test('the same codebase always gets the same islands', () => assert.deepEqual(JSON.stringify([...laid(town([60, 43, 42, 41, 21, 18, 13, 13, 7, 5, 3], 1)).places]), JSON.stringify([...lots.places])));
