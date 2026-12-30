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
const tried = (body, handler, after) => [{ t: 'try', a: 1, body, caught: [{ key: 'm.py|9', a: 5, text: 'KeyError', body: handler }] }, ...after];
test('an error in a call jumps to the road that catches it, also when only the other road goes on', () => {
  const steps = tried([does(2, 'risky()'), does(3, 'more()')], [back(6, '-1')], [back(7, 'y')]);
  assert.deepEqual(go(steps, []).said, ['TRY', 'risky()', 'more()', 'return']);
  const { said, walk, logic } = go(steps, [[9, 1, 2]]);
  assert.deepEqual(said, ['TRY', 'risky()', 'IF KeyError HAPPENS', 'return']); assert.equal(logic.nodes[walk.end.node].item.text, '-1');
});
test('a raise is caught, and the loop goes on', () => {
  const steps = [{ t: 'loop', kind: 'for', key: 'm.py|0', a: 1, text: 'x in xs', body: tried([choice(1, 'bad', [back(3, 'raise KeyError', 'raise')], [], 2)], [does(6, 'mend()')], []), other: [] }];
  assert.deepEqual(go(steps, [[0, 1], [1, 1], [9, 1, 3], [0, 1], [1, 0], [0, 0]]).said, ['FOR EACH', 'TRY', 'THEN', 'raise', 'IF KeyError HAPPENS', 'mend()', 'FOR EACH', 'TRY', 'ELSE', 'WHEN DONE', 'finish']);
});
test('an error nobody here catches stops where it is raised', () => {
  const steps = [does(2, 'a'), choice(0, 'x', [does(4, 'b')], [], 3), does(5, 'c')];
  const { walk, logic } = go(steps, [[0, 0]], { error: 5 }); assert.deepEqual([walk.end.how, logic.nodes[walk.end.node].item.lines[0].a], ['error', 5]);
  assert.equal(go(steps, [[-1, 1, 2], [0, 1]], { error: 2 }).walk.end.how, 'error');      // a finally asked something on the way out
  assert.equal(go(steps, [[-1, 1, 2], [0, 1]]).walk.end.how, 'lost');                      // a with dealt with it, and the map has no road for that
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
// f asks something, goes round twice calling g, and h calls g in the end. Only the second round is different for the other input.
const called = (more) => ({ f: [0], g: [0, more], h: [0], trail: [['f', 0, null, 0, 0], ['g', 0, 0, 1, 3], ['g', more, 0, 2, 3], ['h', 0, 0, 3, 5], ['g', 0, 3, 0, 1]] });
const journey = (more = {}) => new Runs({ inputs: [{ id: 'a', choices: [{ id: 'x' }, { id: 'y' }] }], open: 'f', maps: {
  f: map([{ t: 'loop', kind: 'for', key: 'm.py|0', a: 2, text: 'x in xs', body: [does(3, 'g(x)')], other: [] }, does(5, 'h()')], [{ went: [[0, 1], [0, 1], [0, 0]] }]),
  g: map([choice(1, 'q', [back(2, '1')]), back(3, '2')], [{ went: [[1, 0]] }, { went: [[1, 1]] }]), h: map([choice(2, 'g()', [back(2, '1')]), back(3, '2')], [{ went: [[2, 0]] }]) },
  runs: { x: { calls: { f: [0], g: [0, 0, 0], h: [0] }, trail: called(0).trail }, y: { calls: { f: [0], g: [0, 1, 0], h: [0] }, trail: called(1).trail } }, ...more });
test('a run is followed from function to function', () => {
  const runs = journey(), [f, g, second, h, last] = runs.trail('x'), { seen } = runs.walk('f', 0), what = (s) => runs.logic('f').nodes[seen[s.at].node].item.lines[0].text;
  assert.deepEqual([...runs.worth].sort(), ['f', 'g', 'h']);
  assert.deepEqual([g, second, h].map(what), ['g(x)', 'g(x)', 'h()']); assert.ok(g.at < second.at);     // each on its own round
  assert.equal(runs.walk('h', 0).seen[last.at].way.sign, 'ELSE');                                        // asked for in the condition, so it stands at that gate
  assert.deepEqual([runs.doors(runs.trail('x')[0]).length, runs.doors(runs.trail('y')[0]).length], [2, 3]);     // the same way again is not a second doorway
  assert.deepEqual(runs.tree([f]).map((t) => [t.fn, t.steps.length, t.kids.map((k) => k.fn)]), [['g', 2, []], ['h', 1, ['g']]]);
  assert.equal(runs.match(last, 'y'), runs.trail('y')[4]);
});
test('two inputs part in the function where it is decided', () => {
  const runs = journey(), found = runs.part(runs.trail('x')[0], runs.trail('y')[0]);
  assert.equal(found.step, runs.trail('y')[2]); assert.equal(runs.walk('g', 1).seen[found.at].way.sign, 'THEN'); assert.equal(runs.part(runs.trail('x')[0], runs.trail('x')[0]), null);
});
const alone = (steps, ...calls) => { const runs = new Runs({ inputs: [{ id: 'a', choices: calls.map((_, i) => ({ id: `${i}` })) }], open: 'f', maps: { f: map(steps, calls) }, runs: Object.fromEntries(calls.map((_, i) => [`${i}`, { calls: { f: [i] }, trail: [['f', i, null, 0, 0]] }])) }); return (a, b) => { const t = runs.part(runs.trail(`${a}`)[0], runs.trail(`${b}`)[0]), { item } = runs.logic('f').nodes[t.node]; return [t.why, item.lines?.[0].text ?? item.kind]; }; };
test('inputs also part where an error comes up or stays away', () => {
  const caught = alone(tried([does(2, 'risky()')], [does(6, 'mend()')], [back(7, 'y')]), { went: [[9, 1, 2]] }, { went: [] });
  assert.deepEqual([caught(0, 1), caught(1, 0)], [['no error', 'try'], [null, 'try']]);
  const loose = alone([does(2, 'risky()'), choice(0, 'x', [back(4, '1')], [], 3)], { went: [], error: 2 }, { went: [[0, 1]] });
  assert.deepEqual([loose(0, 1), loose(1, 0)], [['goes on', 'risky()'], ['stops', 'risky()']]);
});
test('with another input, the function and the start of the journey stay together', () => {
  const steps = (...list) => ({ calls: {}, trail: list }), call = (fn, above) => [fn, 0, above, 0, 5], one = map([choice(0, 'q', [back(2, '1')], [], 5)], [{ went: [[0, 0]] }]);
  const runs = new Runs({ inputs: [], open: 'f', maps: { f: one, g: one, h: one }, runs: { x: steps(call('h', null), call('f', 0), call('g', 1)), skips: steps(call('h', null), call('f', 0)), other: steps(call('h', null), call('g', 0)), late: steps(call('h', null), call('g', 0), call('f', 0), call('g', 2)) } });
  const [, f, g] = runs.trail('x'), at = (key) => { const { step, root } = runs.follow(f, g, 'g', key); return [step?.id, root?.id]; };
  assert.deepEqual([at('skips'), at('other'), at('late')], [[undefined, 1], [1, 1], [3, 2]]);
});
test('helpers set aside are not gone into', () => {
  const runs = journey({ aside: ['g'] }); assert.deepEqual([[...runs.worth], runs.doors(runs.trail('y')[0])], [[], []]);
});
test('code that has changed is noticed', () => {
  const about = { ...map([choice(0, 'not  x', [back(2, 'None')])]), a: 1, b: 3 };
  assert.ok(same(about, ['def f(x):', '  if not x:', '    return None'])); assert.ok(!same(about, ['def f(x):', '  if x:', '    return None']));
});
