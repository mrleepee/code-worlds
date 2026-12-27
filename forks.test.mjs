import assert from 'node:assert/strict';
import test from 'node:test';
import { Forks, stillThere } from './forks.js';

const gate = (module, ask, more = {}) => ({ module, fn: 'f', line: 2, kind: 'if', text: 'x', ...(ask ? { ask } : {}), ...more });
const run = (steps, how = 'finished', at = null) => ({ steps: steps.map((s) => (s.length === 3 ? { from: s[0], to: s[1], fn: s[2] } : { gate: s[0], went: s[1] })), end: { how, text: '', at }, printed: [] });
const forks = new Forks({
  start: 'a.py', never: 0, calls: { 'a.py > c.py': 'From a table.' },
  inputs: [{ id: 'kind', ask: '?', choices: [{ id: 'b', label: 'B' }, { id: 'c', label: 'C' }] }, { id: 'ok', ask: '?', choices: [{ id: 'yes', label: 'Fine' }, { id: 'no', label: 'Broken' }] }],
  gates: { open: gate('a.py', 'Is it open?'), stop: gate('a.py', 'Stop?'), quiet: gate('b.py'), always: gate('a.py'), loop: gate('c.py', 'More?'), pick: gate('c.py', null, { kind: 'match' }) },
  runs: {
    'b|yes': run([['always', { yes: 1 }], ['a.py', 'b.py', 'go'], ['quiet', { yes: 1 }], ['stop', { no: 1 }]]),
    'b|no': run([['always', { yes: 1 }], ['a.py', 'b.py', 'go'], ['quiet', { no: 2 }], ['stop', { yes: 1 }]], 'stopped', { module: 'a.py', line: 9 }),
    'c|yes': run([['always', { yes: 1 }], ['a.py', 'c.py', 'go'], ['loop', { yes: 3, no: 1 }], ['pick', { one: 1 }], ['stop', { no: 1 }]]),
    'c|no': run([['always', { yes: 1 }], ['a.py', 'c.py', 'go'], ['loop', { no: 1 }], ['pick', { two: 1 }], ['stop', { yes: 1 }]], 'failed', { module: 'c.py', line: 3 }),
  },
});

test('a gate counts as turning only if an input sends it another way', () => {
  assert.deepEqual(forks.turning.sort(), ['loop', 'pick', 'quiet', 'stop']);
  assert.equal(forks.first(), 'b|yes');
});
test('the story has the calls, the gates someone described, and the end', () => {
  assert.deepEqual(forks.story('b|yes').map((s) => s.id), ['a.py > b.py', 'stop', 'end']);
  assert.equal(forks.story('c|yes')[0].why, 'From a table.');
  assert.equal(forks.story('c|no').at(-1).module, 'c.py');
  assert.equal(forks.story('c|yes')[1].way, 'both');
});
test('a change of input marks what turned, what is new and what is gone', () => {
  const broke = forks.compare('b|yes', 'b|no');
  assert.deepEqual([...broke.marks], [['stop', 'turned'], ['end', 'turned']]);
  assert.equal(broke.quiet, 1);
  const moved = forks.compare('b|yes', 'c|yes');
  assert.deepEqual([...moved.marks], [['a.py > c.py', 'new'], ['loop', 'new']]);
  assert.deepEqual(moved.gone.map((s) => s.id), ['a.py > b.py']);
  assert.equal(forks.compare(null, 'b|yes').marks.size, 0);
});
test('turning a gate asks for as few changes as it can', () => {
  assert.deepEqual(forks.turners('b|yes', 'stop').map((t) => t.key), ['b|no']);
  assert.deepEqual(forks.turners('b|yes', 'always'), []);
  assert.deepEqual(forks.turners('b|yes', 'loop').map((t) => t.key), ['c|yes', 'c|no'].slice(0, 1));   // not asked here: only the nearest run that asks it
});
test('the line goes through every door that was used', () => {
  assert.deepEqual(forks.stops('c|yes').map((s) => s.id), ['start', 'at c.py', 'loop yes', 'loop no', 'stop no', 'end a.py finished']);
  assert.deepEqual(forks.doors('pick'), ['one', 'two']);
});
test('code that has moved is noticed', () => {
  const lines = ['def f():', '    if (one and', '        two):', '        pass'];
  assert.ok(stillThere({ line: 2, kind: 'if', text: 'one and two' }, lines));
  assert.ok(!stillThere({ line: 2, kind: 'if', text: 'three' }, lines));
  assert.ok(stillThere({ line: 1, kind: 'match', text: 'match x' }, ['match x:']));
});
