// node --test temple-plan.test.mjs: what goes where in the temple, and whether one can walk to it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Nav } from './nav.js';
import { depths, folding, plan, sort } from './temple-plan.js';

/** Modules from { name: [imports] }. */
const code = (graph, lines = 120, fns = 8) => Object.fromEntries(Object.entries(graph).map(([id, out], i) => [id, { out, lines: lines + ((i * 97) % 400), fns: Array.from({ length: fns }, (_, k) => ({ n: `f${k}`, k: 'function', a: k * 9, b: k * 9 + 5 })) }]));
const chain = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`m${i}.py`, i < n - 1 ? [`m${i + 1}.py`] : []]));
const mixed = () => {
  const graph = { 'main.py': ['a0.py', 'a1.py', 'a2.py'], 'serve.py': ['a0.py'], 'cli.py': ['a3.py'], 'alone.py': [], 'other.py': [], 'main_test.py': ['main.py'], 'tests/a.py': ['a0.py'] };
  for (let i = 0; i < 9; i++) graph[`a${i}.py`] = [`b${i % 7}.py`];
  for (let i = 0; i < 7; i++) graph[`b${i}.py`] = [`c${i % 5}.py`];
  for (let i = 0; i < 5; i++) graph[`c${i}.py`] = ['d0.py', 'd1.py', 'd2.py'];
  graph['a8.py'].push('c4.py'); Object.assign(graph, { 'd0.py': ['e.py'], 'd1.py': ['e.py'], 'd2.py': [], 'e.py': [] });
  graph['main.py'].push('a4.py', 'a5.py', 'a6.py', 'a7.py', 'a8.py'); return code(graph);
};
const laid = (modules) => { const p = plan(modules), nav = new Nav(p.bounds); for (const { box, height } of p.walls) nav.add(box, height); return { p, nav }; };

test('a module lies as deep as the longest way to it', () => {
  assert.deepEqual([...depths(code({ a: ['b', 'c'], b: ['c'], c: [], z: ['c'] })).values()], [0, 1, 2, 0]);
});
test('modules that import each other lie equally deep, and a long chain is no trouble', () => {
  const d = depths(code({ a: ['b'], b: ['c'], c: ['b', 'd'], d: [] })); assert.deepEqual([d.get('a'), d.get('b'), d.get('c'), d.get('d')], [0, 1, 1, 2]);
  assert.equal(depths(code(chain(20000), 100, 0)).get('m19999.py'), 19999);
});
test('deep code is folded in order, with five at most on the summit', () => {
  assert.deepEqual(folding([4, 9, 12, 5]), [0, 1, 2, 3]);
  assert.deepEqual(folding([4, 9, 12, 5, 3, 2]), [0, 1, 2, 3, 4, 4]);
  assert.deepEqual(folding([4, 9, 12, 5, 7, 1, 1]), [0, 1, 2, 3, 3, 4, 4]);
  for (const counts of [[1, 40, 3, 3, 9], [2, 1, 1, 1, 1, 1, 60], [55, 14, 9, 24, 14, 3, 3, 103, 5, 3, 2]]) {
    const level = folding(counts);
    assert.ok(level.every((l, d) => !d || (l >= level[d - 1] && l >= 1)), String(level));
    assert.ok(counts.reduce((n, c, d) => n + (level[d] === 4 ? c : 0), 0) <= 5);
  }
});
test('an import never leads outwards', () => {
  const modules = mixed(), { places } = plan(modules), rank = (id) => { const { kind, gallery } = places.get(id); return { gate: 0, gallery, summit: 4 }[kind]; };
  for (const [id, m] of Object.entries(modules)) if (['gate', 'gallery', 'summit'].includes(places.get(id).kind)) for (const to of m.out) assert.ok(rank(to) >= rank(id), `${id} to ${to}`);
});
test('everything has a place of its own, and every function a pillar', () => {
  const modules = mixed(), { places } = plan(modules);
  assert.deepEqual([...places.keys()].sort(), Object.keys(modules).sort());
  for (const [id, p] of places) assert.equal(p.posts.length, modules[id].fns.length, id);
  const all = [...places.values()], apart = ([a, b, c, d], [e, f, g, h]) => c <= e + 0.01 || g <= a + 0.01 || d <= f + 0.01 || h <= b + 0.01;
  for (const p of all) for (const q of all) if (p !== q && p.kind === q.kind && p.kind !== 'test') for (const a of p.areas) for (const b of q.areas) assert.ok(apart(a, b), `${p.id} and ${q.id}`);
});
test('you can walk from the bank to every door, and never up a step higher than a stair', () => {
  const { p, nav } = laid(mixed());
  for (const { id, door } of p.places.values()) {
    const way = nav.path(p.start, door.visit); assert.ok(way, `no way to ${id}`);
    assert.ok(Math.hypot(way.at(-1).x - door.visit.x, way.at(-1).z - door.visit.z) < 1.2, `${id} is out of reach`);
    let y = p.ground(p.start.x, p.start.z);
    for (let i = 1; i < way.length; i++) { const [a, b] = [way[i - 1], way[i]], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1); for (let k = 1; k <= n; k++) { const to = p.ground(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n); assert.ok(Math.abs(to - y) < 0.5, `a step of ${(to - y).toFixed(1)} on the way to ${id}`); y = to; } }
  }
});
test('it says so when a codebase does not fit', () => {
  assert.match(sort(code(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`m${i}.py`, []])))).why, /alone/);
  assert.throws(() => plan(code(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`m${i}.py`, []])))), /doesn’t fit/);
  assert.equal(sort(mixed()).why, '');
});
test('nothing at all, and one module, are fine', () => { assert.equal(plan({}).places.size, 0); assert.equal(plan(code({ 'a.py': [] })).places.get('a.py').kind, 'park'); });
