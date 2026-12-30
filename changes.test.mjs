import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Changes, rowsOf } from './changes.js';
import { Jobs } from './jobs.js';

const fn = (n, a, b, more = {}) => ({ n, k: 'function', a, b, d: '', ...more });
const module = (fns, more = {}) => ({ fns, district: 'd', lines: 20, doc: '', in: [], out: [], libs: [], ...more });
const world = {
  root: 'shop', landmarks: [], stories: [], boroughs: [{ id: 'b', name: 'Shop', of: '', about: '', districts: ['d'], uses: [] }], districts: [{ id: 'd', label: 'Shop', borough: 'b', modules: ['pay.py', 'order.py', 'old.py', 'label.py', 'kept.py', 'desk.py'] }],
  cast: [{ id: 'boss', name: 'Boss', of: 'Shop', borough: 'b', leads: true, serves: [], talk: [], with: [] }],
  modules: {
    'pay.py': module([fn('total', 3, 6, { p: ['prices', 'tax'] }), fn('round', 8, 9)], { in: ['order.py'] }),
    'order.py': module([fn('order', 3, 4, { uses: [['pay.py', 0]] }), fn('quote', 6, 7, { uses: [['order.py', 0]] })], { out: ['pay.py'], in: [] }),
    'old.py': module([fn('stamp', 1, 2)]), 'label.py': module([fn('make', 1, 2, { d: 'Make a label.' })], { doc: 'Labels', says: ['I keep the labels.', 'code'] }), 'kept.py': module([fn('alone', 1, 2)], { out: ['pay.py'] }), 'desk.py': module([fn('back', 1, 2)]),
  },
  change: {
    id: 'pr-7', number: 7, title: 'Tax', author: 'ann', state: 'open', on: '2026-01-02T00:00:00Z', body: '<!-- hidden -->\n_Requested by **Ann**_\n\n## Why\n\nAdds `tax` to [totals](https://example.com).\n\nMore.', elsewhere: [{ path: 'readme.md', plus: 1, minus: 1, is: 'document', why: 'plain' }],
    modules: { 'pay.py': { status: 'changed', top: 'changed', sets: ['RATE'], plus: 2, minus: 1, diff: '0.json', fns: [{ i: 0, status: 'changed', was: [3, 5], took: ['prices'] }, { name: 'refund', status: 'gone', was: [8, 9] }] }, 'old.py': { status: 'gone', fns: [], plus: 0, minus: 2, diff: '1.json' }, 'label.py': { status: 'new', fns: [], plus: 9, minus: 0, diff: '2.json' } },
    routes: [{ from: 'order.py', to: 'pay.py', status: 'changed', new: [], gone: [], asked: [], answers: ['total'], takes: [], drops: [] }, { from: 'desk.py', to: 'old.py', status: 'gone', new: [], gone: [['back', 'stamp']], asked: [], answers: [], takes: [], drops: [] }],
    touched: { 'order.py': [{ fn: 0, steps: 1, by: ['pay.py', 0], end: ['pay.py', 0] }, { fn: 1, steps: 2, by: ['order.py', 0], end: ['pay.py', 0] }], 'desk.py': [{ fn: 0, steps: 1, lost: 'stamp' }], 'pay.py': [{ fn: 1, steps: 1, on: 'RATE', end: ['pay.py', -1] }] },
  },
};
const changes = new Changes(world, new Jobs(world)), says = (ref) => changes.ask(ref).text;

test('each building has a status, and the ones others rely on come first', () => {
  assert.deepEqual(['pay.py', 'old.py', 'label.py', 'order.py', 'kept.py'].map((id) => changes.status(id)), ['changed', 'gone', 'new', 'near', null]);
  assert.deepEqual(changes.stops, ['pay.py', 'label.py', 'old.py']);
});
test('people whose own code changes say how', () => {
  assert.equal(says({ kind: 'module', id: 'pay.py' }), '1 function changes in here: total. 1 is taken out: refund. Outside my functions, RATE is set to something else. 1 more keeps its code but relies on something that changes.');
  assert.equal(says({ kind: 'fn', id: 'pay.py', fn: 0 }), 'My code changes. I am now given tax too.');
  assert.match(says({ kind: 'module', id: 'label.py' }), /^I am new\. Nothing stood here before\. I keep the labels\. No other/);
  assert.equal(says({ kind: 'fn', id: 'label.py', fn: 0 }), 'I am new. I am responsible for make. I take nothing.');
  assert.equal(says({ kind: 'module', id: 'old.py' }), 'This pull request takes my building down. Until now desk called on me.');
});
test('people whose code stays the same say whom they rely on', () => {
  assert.match(says({ kind: 'module', id: 'order.py' }), /^My own code stays the same, but order calls total, which changes\. 1 more function in here is affected too\.$/);
  assert.equal(says({ kind: 'fn', id: 'order.py', fn: 1 }), 'My own code stays the same, but I call order, which calls total, which changes.');
  assert.match(says({ kind: 'module', id: 'desk.py' }), /back still calls stamp, which is taken away\. That needs a look\.$/);
  assert.match(says({ kind: 'module', id: 'kept.py' }), /^Nothing that I can find\. pay, which I use, changes, but/);
  assert.equal(says({ kind: 'fn', id: 'pay.py', fn: 1 }), 'My own code stays the same, but I use RATE, which changes.');
  assert.match(says({ kind: 'cast', id: 'boss' }), /^3 of our 6 buildings are part of this\. 2 more rely/);
});
test('routes that are changed, removed or left alone', () => {
  assert.match(says({ kind: 'run', from: 'order.py', to: 'pay.py' }), /still joins order to pay, .* total does its work differently\.$/);
  assert.match(says({ kind: 'run', from: 'desk.py', to: 'old.py' }), /^This route is removed\. .* Until now back called stamp\.$/);
  assert.match(says({ kind: 'run', from: 'kept.py', to: 'pay.py' }), /stays as it is/);
  assert.deepEqual(changes.questions({ kind: 'run', from: 'desk.py', to: 'old.py' }, ['a', 'b']), ['What does this change for you?']);
});
test('the summary says what it is, what was measured and where to look', () => {
  const text = changes.summary();
  assert.match(text, /^By ann\. A proposal, not merged\. The author says: “Adds tax to totals\.”/);
  assert.match(text, /1 new \(label\), 1 changed \(pay\) and 1 taken down \(old\)/); assert.match(text, /1 removed and 1 changed/); assert.match(text, /Not code, so without a building: 1 document\./); assert.match(text, /look first at pay, because 2 functions/);
});
test('files without a building say why, code first', () => {
  const file = (path, is, why, plus = 1) => ({ path, is, why, plus, minus: 0 }), elsewhere = [file('a.md', 'document', 'plain'), file('b.md', 'document', 'plain', 5), file('look.css', 'style sheet', 'plain'), file('x.go', 'Go', 'unknown'), file('y.go', 'Go', 'unknown', 9), file('old', undefined, undefined)];
  const found = new Changes({ ...world, change: { ...world.change, elsewhere } }, new Jobs(world));
  assert.deepEqual(found.without.map((g) => [g.why, g.files.map((f) => f.path)]), [['unknown', ['y.go', 'x.go']], ['plain', ['b.md', 'a.md', 'look.css', 'old']]]);
  assert.match(found.summary(), /Not code, so without a building: 2 documents, 1 style sheet and 1 other file\.\nCode the city can’t read yet: 2 in Go, such as y\.go\. The city has no reader/);
});
test('the changed lines of one function', () => {
  const rows = [['@', 1, 1, ''], [' ', 2, 2, 'x'], ['-', 3, null, 'old'], ['+', null, 3, 'new'], [' ', 9, 9, 'y']];
  assert.deepEqual(rowsOf(rows, { a: 3, b: 6, was: [3, 5] }).map((r) => r[3]), ['old', 'new']);
  assert.deepEqual(rowsOf(rows, { was: [3, 5] }).map((r) => r[3]), ['old']);
  assert.equal(rowsOf(rows, {}).length, 5);
});
test('nothing is claimed about a version that cannot be read', () => {
  const change = { ...world.change, routes: [], touched: {}, modules: { 'pay.py': { status: 'unread', fns: [], diff: '0.json' } }, unsure: { 'order.py': ['pay.py'] } }, half = new Changes({ ...world, change }, new Jobs(world));
  assert.match(half.ask({ kind: 'module', id: 'pay.py' }).text, /new version of my code can’t be read/); assert.match(half.ask({ kind: 'fn', id: 'pay.py', fn: 0 }).text, /can’t be read/);
  assert.match(half.ask({ kind: 'module', id: 'order.py' }).text, /I can’t say what that changes for me/); assert.match(half.ask({ kind: 'fn', id: 'order.py', fn: 0 }).text, /I can’t say whether/);
  assert.match(half.summary(), /1 that can’t be read in the new version \(pay\)/);
});
