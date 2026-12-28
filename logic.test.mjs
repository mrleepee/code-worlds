import test from 'node:test';
import assert from 'node:assert/strict';
import { Logic, Runs, same } from './logic.js';

const does = (a, text) => ({ t: 'do', lines: [{ a, b: a, text }] }), back = (a, text, how = 'return') => ({ t: 'end', how, a, b: a, text });
const choice = (key, text, body, other = [], a = 1) => ({ t: 'if', elif: false, ways: [{ key: `m.py|${key}`, a, text, body }, { body: other }] });
const map = (steps, calls = []) => ({ module: 'm.py', fn: 'f', a: 1, b: 9, steps, calls });
const texts = (logic, walk) => walk.seen.filter((s) => s.node !== null).map((s) => s.way?.sign ?? (logic.nodes[s.node].item.lines?.[0].text ?? logic.nodes[s.node].item.how));
const go = (steps, went, more = {}) => { const logic = new Logic(map(steps)), walk = logic.walk({ went, ...more }); return { logic, walk, said: texts(logic, walk) }; };

test('an early return leaves the rest along the other road', () => {
  const steps = [choice(0, 'not x', [back(2, 'None')]), does(3, 'work()'), back(4, 'x')];
  assert.deepEqual(go(steps, [[0, 1]]).said, ['THEN', 'return']);
  assert.deepEqual(go(steps, [[0, 0]]).said, ['ELSE', 'work()', 'return']);
});
test('two roads that go on meet again', () => {
  const { said, logic } = go([choice(0, 'x', [does(2, 'a')], [does(3, 'b')]), does(4, 'c')], [[0, 0]]);
  assert.deepEqual(said, ['ELSE', 'b', 'c', 'finish']);
  assert.ok(logic.block[0].joins && logic.block[0].ways.every((w) => w.out !== undefined));
});
test('else if is asked only after the first is refused', () => {
  const steps = [{ t: 'if', elif: true, ways: [{ key: 'm.py|0', a: 1, text: 'a', body: [does(2, 'A')] }, { key: 'm.py|1', a: 3, text: 'b', body: [does(4, 'B')] }, { body: [does(5, 'C')] }] }];
  assert.deepEqual(go(steps, [[0, 0], [1, 1]]).said, ['ELSE IF', 'B', 'finish']);
  assert.deepEqual(go(steps, [[0, 0], [1, 0]]).said, ['ELSE', 'C', 'finish']);
});
test('a loop goes round, on, and out', () => {
  const steps = [{ t: 'loop', kind: 'for', key: 'm.py|0', a: 1, text: 'x in xs', body: [choice(1, 'odd', [back(2, 'continue', 'continue')]), choice(2, 'big', [back(3, 'break', 'break')])], other: [does(4, 'none was big')] }, does(5, 'after')];
  assert.deepEqual(go(steps, [[0, 1], [1, 1], [0, 1], [1, 0], [2, 1]]).said, ['FOR EACH', 'THEN', 'continue', 'FOR EACH', 'ELSE', 'THEN', 'break', 'after', 'finish']);
  assert.deepEqual(go(steps, [[0, 0]]).said, ['WHEN DONE', 'none was big', 'after', 'finish']);
});
test('an error jumps to the road that handles it, or ends the call', () => {
  const steps = [{ t: 'try', a: 1, body: [does(2, 'risky()'), choice(0, 'x', [does(3, 'more()')])], caught: [{ key: 'm.py|1', a: 4, text: 'KeyError', body: [does(5, 'mend()')] }] }, does(6, 'after')];
  assert.deepEqual(go(steps, [[0, 0]]).said, ['TRY', 'risky()', 'ELSE', 'after', 'finish']);
  assert.deepEqual(go(steps, [[0, 1], [1, 1]]).said.slice(-3), ['IF KeyError HAPPENS', 'mend()', 'after', 'finish'].slice(-3));
  assert.equal(go([does(2, 'a'), does(3, 'b')], [], { error: 3 }).walk.end.how, 'error');
});
test('match goes to its case, or past them all', () => {
  const steps = [{ t: 'match', key: 'm.py|0', a: 1, text: 'x', ways: [{ way: '1', text: '1', body: [does(2, 'one')] }] }];
  assert.deepEqual(go(steps, [[0, '1']]).said, ['CASE 1', 'one', 'finish']);
  assert.deepEqual(go(steps, []).said, ['NONE OF THESE', 'finish']);
});
test('nothing stands on anything else', () => {
  const deep = (n) => (n ? [choice(n, `c${n}`, [...deep(n - 1), does(2, 'a')], deep(n - 1)), does(3, 'b')] : [does(4, 'c')]), { nodes } = new Logic(map(deep(4)));
  for (const a of nodes) for (const b of nodes) if (a.id < b.id) assert.ok(Math.abs(a.x - b.x) > 10 || Math.abs(a.y - b.y) > 3, `${a.id} and ${b.id}`);
});
test('which inputs go where', () => {
  const runs = new Runs({ inputs: [{ id: 'a', choices: [{ id: 'x' }, { id: 'y' }] }, { id: 'b', choices: [{ id: '1' }, { id: '2' }] }], maps: { f: map([choice(0, 'q', [back(2, '1')]), back(3, '2')], [{ went: [[0, 1]] }, { went: [[0, 0]] }]) }, runs: { 'x|1': { calls: { f: [0, 0] } }, 'x|2': { calls: { f: [0, 0] } }, 'y|1': { calls: { f: [1] } }, 'y|2': { calls: { f: [1] } } } });
  assert.deepEqual([runs.matters('a', 'f'), runs.matters('b', 'f')], [true, false]);
  assert.deepEqual(runs.calls('x|1', 'f'), [{ call: 0, times: 2 }]);
  assert.deepEqual(runs.through('f', 'roads', runs.logic('f').block[0].ways[1].road, 'x|2'), ['y|2', 'y|1']);
});
test('code that has changed is noticed', () => {
  const about = { ...map([choice(0, 'not  x', [back(2, 'None')])]), a: 1, b: 3 };
  assert.ok(same(about, ['def f(x):', '  if not x:', '    return None'])); assert.ok(!same(about, ['def f(x):', '  if x:', '    return None']));
});
