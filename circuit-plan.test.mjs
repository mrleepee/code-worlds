import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { KINDS, MARKS, OTHER, PLUGS, fit, partsOf, railOf, raise, roleOf } from './circuit-plan.js';

const parts = JSON.parse(readFileSync(new URL('./assets/parts.json', import.meta.url), 'utf8'));
const city = (n, each = 2) => ({ districts: Array.from({ length: n }, (_, i) => ({ id: `d${i}` })), modules: Object.fromEntries(Array.from({ length: n * each }, (_, i) => [`m${i}.py`, { district: `d${i % n}`, in: [], out: [], fns: [{}] }])) });

test('every part that the plan names has a model', () => {
  const named = [...Object.keys(KINDS), ...Object.values(MARKS).flatMap((m) => m.parts.map(([part]) => part)), ...OTHER.parts.map(([part]) => part), ...PLUGS], have = Object.keys(parts.parts ?? parts);
  assert.deepEqual(named.filter((part) => !have.includes(part)), []);
});

test('with many districts, each has one part of its own', () => {
  const data = city(20), out = partsOf(data), by = {};
  for (const [id, m] of Object.entries(data.modules)) (by[m.district] ??= new Set()).add(out[id]);
  assert.ok(Object.values(by).every((all) => all.size === 1)); assert.equal(new Set(Object.values(out)).size, 20);
});

test('with few districts, what a module is to the others also decides', () => {
  const data = city(2, 4); data.modules['m0.py'].in = ['a', 'b', 'c', 'd']; data.modules['m2.py'].in = ['a']; data.modules['m4.py'].fns = [];
  assert.deepEqual(['m0.py', 'm2.py', 'm4.py', 'm6.py'].map((id) => roleOf(data.modules[id])), ['shared', 'plain', 'data', 'start']);
  assert.equal(new Set(Object.values(partsOf(data))).size, 5);
});

test('more districts than parts still gives every module a part, the same each time', () => {
  const data = city(90), out = partsOf(data); assert.ok(Object.values(out).every((part) => part in KINDS));
  assert.deepEqual(partsOf({ ...data, districts: [...data.districts].reverse() }), out);
});

test('a district whose name suits a part gets it', () => {
  const data = city(9); data.districts[3] = { id: 'd3', label: 'Search' }; assert.equal(KINDS[partsOf(data)['m3.py']][0], 'echo sensor');
});

test('a part fits its plot, turned if that helps', () => {
  assert.deepEqual(fit([1, 1, 1], 8, 6, 20), { s: 6, turned: false, w: 6, d: 6, h: 6 });
  const long = fit([1, 0.2, 0.25], 5, 12, 20); assert.ok(long.turned && long.w <= 5 && long.d <= 12); assert.equal(fit([1, 2, 1], 8, 8, 6).h, 6);
});

test('a flat part is raised until its top is as high as its building', () => {
  for (const high of [3.8, 9, 15]) { const { lift, boards } = raise(high, 0.5); assert.equal(lift + 0.5, high); assert.ok(lift / boards > 0.8 && lift / boards < 2.4); }
  assert.deepEqual([raise(8, 8), raise(8, 7.6), raise(2, 3)].map((r) => r.lift), [0, 0, 0]);
});

test('only a module that a good part of the code imports is a power rail', () => {
  const data = city(10, 4), all = Object.keys(data.modules); assert.equal(railOf(data.modules), null);
  data.modules['m7.py'].in = all.slice(10, 22); assert.equal(railOf(data.modules), 'm7.py'); assert.equal(railOf({}), null);
});
