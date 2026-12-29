import assert from 'node:assert/strict';
import { test } from 'node:test';
import { briefing, subjectOf } from './asking.js';
import { JOB, Jobs } from './jobs.js';
import { blocks, Plan, spans, WOULD } from './plans.js';
import { keyOf, script, voiceOf } from './voices.js';

const fn = (n, a, b, more = {}) => ({ n, k: 'function', a, b, d: '', ...more });
const module = (fns, more = {}) => ({ fns, district: 'd', lines: 20, doc: '', in: [], out: [], libs: [], ...more });
const world = {
  title: 'Shop', root: 'shop', landmarks: [], stories: [], levers: [], boroughs: [{ id: 'b', name: 'Shop', of: '', about: '', districts: ['d'], uses: [] }], districts: [{ id: 'd', label: 'Shop', borough: 'b', modules: ['pay.py', 'order.py', 'old.py', 'tax.py', 'post.py', 'kept.py'] }],
  cast: [{ id: 'boss', name: 'Boss', of: 'Shop', borough: 'b', leads: true, serves: [], talk: [], with: [] }],
  modules: {
    'pay.py': module([fn('total', 3, 6), fn('round', 0, 0, { planned: true, d: 'Rounds it.' })], { in: ['order.py'] }), 'order.py': module([fn('order', 3, 4, { uses: [['pay.py', 0]] })], { out: ['pay.py'] }),
    'old.py': module([fn('stamp', 1, 2)], { in: ['post.py'] }), 'post.py': module([fn('send', 1, 2, { uses: [['old.py', 0]] })], { out: ['old.py'] }), 'tax.py': module([fn('of', 5, 6, { d: 'Works out the tax' })], { doc: 'Knows the rates' }), 'kept.py': module([fn('alone', 1, 2)]),
  },
  change: {
    id: 'plan-1', title: 'Tax', state: 'planned', body: '', elsewhere: [{ path: 'readme.md', status: 'changed', said: 'Tells of tax.', is: 'document', why: 'plain' }],
    modules: { 'pay.py': { status: 'changed', why: 'Adds the tax', fns: [{ i: 0, status: 'changed', why: 'Adds tax to the sum.' }, { i: 1, status: 'new', why: 'Rounds it.' }] }, 'old.py': { status: 'gone', why: 'Nobody needs it.', fns: [] }, 'tax.py': { status: 'new', why: 'Knows the rates', fns: [] } },
    routes: [{ from: 'order.py', to: 'pay.py', status: 'changed', why: '', answers: ['total'], found: true }, { from: 'pay.py', to: 'tax.py', status: 'new', why: 'For the rate.', answers: [] }, { from: 'post.py', to: 'old.py', status: 'gone', why: '', answers: [], found: true }],
    touched: { 'order.py': [{ fn: 0, steps: 2, by: ['pay.py', 0], end: ['pay.py', 0] }], 'post.py': [{ fn: 0, steps: 1, lost: 'stamp' }] },
    plan: { version: 2, asks: ['Add tax', 'Round it'], summary: 'Tax is added.', questions: [{ question: 'Which rate?', assumed: '20%', options: ['20%', '21%'] }], mended: [] },
  },
};
const jobs = new Jobs(world), plan = new Plan(world, jobs), says = (ref) => plan.ask(ref).text;

test('everyone in a plan is heard, those who are only planned too', () => {
  const keys = new Set(script(jobs).map((l) => l.key)), refs = [{ kind: 'cast', id: 'boss' }, ...world.change.routes.map((r) => ({ kind: 'run', from: r.from, to: r.to })), ...Object.entries(world.modules).flatMap(([id, m]) => [{ kind: 'module', id }, ...m.fns.map((_, i) => ({ kind: 'fn', id, fn: i }))])];
  for (const ref of refs) for (const q of plan.questions(ref, jobs.questions(ref))) assert.ok(keys.has(keyOf(voiceOf(ref, jobs), (q === WOULD ? plan.ask(ref) : jobs.ask(ref, q)).text)), `${JSON.stringify(ref)} ${q}`);
  for (const r of world.change.routes) assert.ok(keys.has(keyOf(voiceOf({ kind: 'run' }, jobs), plan.askRoute(r.from, r.to).text)));
});
test('what is planned never sounds as if it were there', () => {
  assert.match(plan.standing, /version 2\. None of this is built/);
  assert.equal(says({ kind: 'module', id: 'tax.py' }), 'I am only planned. Nothing stands here yet. Knows the rates. pay would use me.');
  assert.equal(says({ kind: 'module', id: 'pay.py' }), 'Adds the tax. I would start using tax.');
  assert.match(says({ kind: 'module', id: 'old.py' }), /takes my building down\. Nobody needs it\. post uses me today/);
  assert.equal(says({ kind: 'fn', id: 'pay.py', fn: 1 }), 'I am only planned. Rounds it.');
});
test('only those who are there today know about today, or have code to show', () => {
  const usual = [JOB];
  assert.deepEqual(plan.questions({ kind: 'module', id: 'tax.py' }, usual), [WOULD]); assert.deepEqual(plan.questions({ kind: 'fn', id: 'pay.py', fn: 1 }, usual), [WOULD]);
  assert.deepEqual(plan.questions({ kind: 'run', from: 'pay.py', to: 'tax.py' }, usual), [WOULD]); assert.deepEqual(plan.questions({ kind: 'module', id: 'old.py' }, usual), [WOULD, JOB]);
  assert.equal(plan.ask({ kind: 'module', id: 'tax.py' }).code, null); assert.deepEqual(plan.ask({ kind: 'fn', id: 'pay.py', fn: 0 }).code, { module: 'pay.py', a: 3, b: 6 });
});
test('those the plan reaches say so, and those it forgets say that', () => {
  assert.equal(says({ kind: 'module', id: 'order.py' }), 'The plan leaves my own code as it is, but it reaches me. Today order calls total, which would change.');
  assert.equal(says({ kind: 'module', id: 'post.py' }), 'The plan says nothing about me, and it should. Today send still calls stamp, which the plan takes away.');
  assert.match(says({ kind: 'module', id: 'kept.py' }), /^Nothing\./);
  assert.deepEqual(plan.forgotten, ['post.py']); assert.match(plan.summary(), /Look out: post still uses something that the plan takes away/);
});
test('a route says what is so today and what is planned', () => {
  assert.match(says({ kind: 'run', from: 'pay.py', to: 'tax.py' }), /only planned.*would start using/); assert.match(says({ kind: 'run', from: 'post.py', to: 'old.py' }), /uses old today, and would stop/);
  assert.match(says({ kind: 'run', from: 'order.py', to: 'pay.py' }), /uses total, which would change/);
});
test('Claude is told the plan, and that none of it is there', () => {
  const text = briefing(subjectOf({ kind: 'change' }, jobs), null, world, plan.told());
  for (const part of [/None of it is built/, /Add tax Then: Round it/, /tax\.py, to build/, /readme\.md/, /Which rate\?/]) assert.match(text, part);
  assert.doesNotMatch(text, /pull request|\.code-worlds/);
});
test('a specification is read as headings, lists, tables and code', () => {
  assert.deepEqual(blocks('# One\nA line\ngoes on\n\n- a\n  - b\n1. c\n- [ ] d\n\n| x | y |\n|---|---|\n| 1 | 2 |\n```js\n# not a title\n```').map((b) => [b.kind, b.text ?? b.cells, b.mark, b.deep].filter((v) => v !== undefined)),
    [['h1', 'One'], ['p', 'A line goes on'], ['li', 'a', '•', 0], ['li', 'b', '•', 1], ['li', 'c', '1.', 0], ['li', 'd', '☐', 0], ['row', ['x', 'y']], ['row', ['1', '2']], ['pre', '# not a title']]);
  assert.deepEqual(spans('Use `a*b` and **that** <b>'), [['plain', 'Use '], ['code', 'a*b'], ['plain', ' and '], ['strong', 'that'], ['plain', ' <b>']]);
});
