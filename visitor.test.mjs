// node --test visitor.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { Visitor } from './visitor.js';

const nav = { open: (x, z) => ({ x, z }), centre: (c) => c, path: (a, b) => [{ x: a.x, z: b.z }, b] }, block = (id, x, z) => ({ id, door: { x, z } });
const make = () => new Visitor({ modules: [block('a.py', 0, -20), block('b.py', 30, -20), block('c.py', 60, -90)], nav, at: { x: 0, z: 0 }, name: 'Robin' });
const run = (v, seconds, look = () => {}) => { for (let i = 0; i < seconds * 30; i++) { v.step(1 / 30); look(); } };
test('a test user goes where Claude chose, in that order, and round again', () => {
  const v = make(), been = []; assert.equal(v.plan([{ file: 'src/b.py', wonders: 'How?', finds: 'So.' }, { file: 'src/gone.py' }, { file: 'src/a.py' }], (f) => f.replace('src/', '')), 2);
  run(v, 120, () => { if (v.now && !v.path && been.at(-1) !== v.now.m.id) { been.push(v.now.m.id); assert.ok(v.far(v.now.m) < 2); } });
  assert.deepEqual(been.slice(0, 3), ['b.py', 'a.py', 'b.py']);
});
test('without Claude they still go from building to building', () => { const v = make(), been = new Set(); run(v, 240, () => { if (v.now) been.add(v.now.m.id); }); assert.equal(been.size, 3); });
test('their Claude keeps close behind, without jumping', () => {
  const v = make(); let last = { ...v.claude.position }; run(v, 90, () => { const p = v.claude.position; assert.ok(Math.hypot(p.x - last.x, p.z - last.z) < 0.25); assert.ok(Math.hypot(p.x - v.position.x, p.z - v.position.z) < 4); last = { ...p }; });
});
test('they stand still and turn to whoever talks to them, and then go on', () => {
  const v = make(); run(v, 5); const at = { ...v.position }; for (let i = 0; i < 60; i++) v.step(1 / 30, { x: at.x + 1, z: at.z }); assert.deepEqual(v.position, at); assert.ok(Math.abs(v.heading - Math.PI / 2) < 0.001); run(v, 5); assert.notDeepEqual(v.position, at);
});
test('a building that is not standing is passed over', () => { const v = make(); v.modules[1].absent = true; v.plan([{ file: 'b.py' }, { file: 'a.py' }], (f) => f); assert.equal(v.next().m.id, 'a.py'); });
