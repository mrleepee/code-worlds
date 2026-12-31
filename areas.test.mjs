import assert from 'node:assert/strict';
import test from 'node:test';
import { areasOf, hang, uncrowd } from './areas.js';

const data = {
  modules: { a: { district: 'x', h: 12 }, b: { district: 'x', h: 5 }, c: { district: 'y', h: 4 } }, plazas: [{ id: 'sq', name: 'Market', z0: -10, z1: -30 }],
  boroughs: [{ id: 'one', name: 'Harbour', of: 'nginx', color: '#111111', areas: [[0, -10, 10, 0], [0, -50, 100, -10]] }, { id: 'two', name: 'Same', of: '', color: '#222222', areas: [[-100, -50, 0, 0]] }],
  districts: [{ id: 'x', label: 'Docks', borough: 'one', x0: 0, x1: 100, z0: -10, z1: -50, color: '#333333' }, { id: 'y', label: 'Same', borough: 'two', x0: -100, x1: 0, z0: 0, z1: -50, color: '#444444' }],
};

test('every part has a name over its middle, clear of the roofs, and none is said twice', () => {
  const areas = areasOf(data), by = Object.fromEntries(areas.map((a) => [a.text, a]));
  assert.deepEqual(areas.map((a) => a.text), ['Harbour', 'Same', 'Docks', 'Market']);
  assert.deepEqual([by.Harbour.x, by.Harbour.z, by.Harbour.sub], [50, -30, 'nginx'], 'a borough in pieces has its name over the largest');
  assert.deepEqual([by.Docks.x, by.Docks.z, by.Docks.color], [50, -30, '#111111']);
  assert.ok(by.Docks.y > 12 && by.Harbour.y > by.Docks.y);
});

test('names that would cover each other give way, the larger and the nearer first', () => {
  const box = (id, x, far, more = {}) => ({ id, x, y: 0, w: 100, h: 20, far, big: false, on: false, ...more });
  assert.deepEqual([...uncrowd([box('far', 0, 90), box('near', 50, 10), box('aside', 300, 500)])], ['near', 'aside']);
  assert.deepEqual([...uncrowd([box('near', 50, 10), box('borough', 0, 900, { big: true })])], ['borough']);
});

test('one that shows stays until it is really in the way', () => {
  const pair = (on) => uncrowd([{ id: 'a', x: 0, y: 0, w: 100, h: 20, far: 1, big: false, on: true }, { id: 'b', x: 97, y: 0, w: 100, h: 20, far: 2, big: false, on }]);
  assert.ok(pair(true).has('b')); assert.ok(!pair(false).has('b'));
});

test('a name comes down for someone low, but never into the roofs', () => {
  const harbour = areasOf(data).find((a) => a.text === 'Harbour');
  assert.equal(harbour.low, 20);
  assert.equal(hang(harbour, 5, 30), 20);
  assert.ok(Math.abs(hang(harbour, 24, 200) - 26) < 1e-9);
  assert.equal(hang(harbour, 300, 200), 38);
  assert.equal(hang({ y: 9 }, 2, 10), 9);
});
