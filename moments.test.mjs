import assert from 'node:assert/strict';
import test from 'node:test';
import { compare, slowest, stateAt, stopAt, trip } from './moments.js';

const row = (key, state, facts = []) => ({ key, name: key, state, facts });

test('a parcel says what is new, what changed and what it was before', () => {
  const [group] = compare([{ title: 'References', rows: [row('1', 'Not checked yet'), row('2', 'Not checked yet')] }],
    [{ title: 'References', rows: [row('1', 'Matched', [['Year', '1998']]), row('2', 'Not checked yet'), row('3', 'Not checked yet')] }]);
  assert.deepEqual(group.rows.map((r) => r.mark), ['changed', '', 'new']);
  assert.equal(group.rows[0].was, 'Not checked yet');
  assert.deepEqual(group.rows[0].facts, [['Year', '1998', true]]);
});
test('the state at a moment is the last one that had happened, whichever way the clock moves', () => {
  const states = [{ at: 0 }, { at: 1.2 }, { at: 3 }];
  assert.deepEqual([3, 2.9, 1.2, 1.1, 0].map((t) => stateAt(states, t).at), [3, 1.2, 1.2, 0, 0]);
});
test('a moment belongs to the stop that had started', () => {
  const stops = [{ start: 0, end: 1 }, { start: 1, end: 4 }, { start: 4, end: 5 }];
  assert.deepEqual([0, 0.99, 1, 4, 9].map((t) => stopAt(stops, t)), [0, 0, 1, 2, 2]);
  assert.equal(slowest(stops), 1);
});
test('a call goes out for half its time and comes back for the other half', () => {
  const call = { start: 1, end: 3 };
  assert.equal(trip(call, 0.9, 0), null);
  assert.deepEqual(trip(call, 1.5, 0), { at: 0.5, back: false });
  assert.deepEqual(trip(call, 2.5, 0), { at: 0.5, back: true });
  assert.equal(trip(call, 3.1, 0), null);
});
test('a call too short to see is held on screen for the least time asked for', () => {
  assert.ok(trip({ start: 1, end: 1.001 }, 1.05, 0.1));
});
