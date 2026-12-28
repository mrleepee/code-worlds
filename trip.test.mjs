import test from 'node:test';
import assert from 'node:assert/strict';
import { Trip } from './trip.js';

const trip = () => new Trip([{ long: 4 }, { long: 10 }, { long: 6 }, { long: 10, again: true }], [1, 3]), run = (t, seconds) => { for (let i = 0; i < seconds * 20; i++) t.tick(0.05, 10); return [t.mark, Math.round(t.s)]; };
test('next stops at each gate, and at the end', () => {
  const t = trip(), seen = []; for (let i = 0; i < 5; i++) { t.next(); seen.push(run(t, 3)); }
  assert.deepEqual(seen, [[1, 4], [2, 20], [3, 30], [3, 30], [3, 30]]); assert.ok(!t.moving && t.atMark);
});
test('back goes to the gate just passed, then to the one before', () => {
  const t = trip(); t.next(); run(t, 3); t.next(); run(t, 0.5); t.stop(); assert.deepEqual([t.mark, t.atMark], [1, false]);
  t.back(); assert.deepEqual(run(t, 2), [1, 4]); t.back(); assert.deepEqual(run(t, 2), [0, 0]); t.back(); assert.ok(!t.moving);
});
test('playing looks at each gate, stops when told, and carries on from there', () => {
  const t = trip(); t.play(); run(t, 0.8); assert.deepEqual([t.mark, t.moving, t.playing], [1, false, true]);
  run(t, 1); t.stop(); const at = t.s; run(t, 5); assert.equal(t.s, at);
  t.play(); assert.deepEqual(run(t, 12), [3, 30]); assert.ok(!t.playing); t.play(); assert.equal(t.s, 0);
});
test('pressed again on the way, it is there at once', () => { const t = trip(); t.next(); t.tick(0.05, 10); t.next(); assert.equal(t.s, 4); t.next(); t.tick(0.05, 10); t.back(); t.back(); assert.equal(t.s, 4); });
test('at a gate the leg is the one leading on', () => { const t = trip(); t.next(); run(t, 3); assert.equal(t.leg(), 1); });
test('turning round on the way back goes to the gate just left behind', () => { const t = trip(); t.next(); run(t, 3); t.next(); run(t, 3); t.back(); t.tick(0.05, 10); t.next(); assert.deepEqual(run(t, 3), [2, 20]); });
test('on the way back from the end, the gate behind is never the end', () => {
  const t = trip(); t.play(); run(t, 20); assert.equal(t.behind, 3); t.back(); assert.equal(t.behind, 2); t.tick(0.05, 10); assert.equal(t.behind, 2); run(t, 3); assert.equal(t.behind, 2); t.back(); t.tick(0.05, 10); assert.equal(t.behind, 1);
  const none = new Trip([{ long: 4 }], []); none.next(); run(none, 2); assert.equal(none.behind, 1); none.back(); assert.equal(none.behind, 0);
});
