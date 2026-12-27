import assert from 'node:assert/strict';
import test from 'node:test';
import { firstSteps, pieces, Progress } from './steps.js';

const steps = firstSteps({ person: 'surveyor', example: 'extract' });

test('steps can be done in any order, and the first one left is shown', () => {
  const p = new Progress(steps);
  assert.equal(p.now.id, 'walk');
  assert.equal(p.did('find'), true); assert.equal(p.did('find'), false); assert.equal(p.did('nothing'), false);
  assert.equal(p.now.id, 'walk');
  p.did('walk'); p.did('talk');
  assert.equal(p.now.id, 'links');
});
test('progress is kept between visits, and finished steps do not come back', () => {
  const p = new Progress(steps); p.did('walk'); p.did('talk');
  const later = new Progress(steps, p.keep);
  assert.equal(later.now.id, 'find');
  for (const s of steps) later.did(s.id);
  assert.equal(later.finished, true); assert.equal(later.keep, 'over');
  const last = new Progress(steps, later.keep);
  assert.equal(last.now, null); assert.equal(last.finished, false); assert.equal(last.did('walk'), false);
  last.again(); assert.equal(last.now.id, 'walk');
});
test('steps saved for one city do no harm in another', () => {
  const plain = firstSteps({});
  assert.ok(!plain.some((s) => s.id === 'links'));
  assert.deepEqual([...new Progress(plain, 'walk,links').done], ['walk']);
});
test('keys are told apart from words', () => {
  assert.deepEqual(pieces('Press [/], then [E].'), [['Press ', false], ['/', true], [', then ', false], ['E', true], ['.', false]]);
});
