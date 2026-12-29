import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Jobs } from './jobs.js';
import { Nav } from './nav.js';
import { HISTORY, Moment, Timeline } from './timeline.js';

const life = (at, status, lines, more = {}) => ({ at, status, lines, w: 5, d: 4, h: 4, ...more }), step = (commit, number, title, on, more) => ({ commit, number, title, on: `2026-01-0${on}T10:00:00Z`, state: number ? 'merged' : 'committed', new: 0, changed: 0, gone: 0, ...more });
const module = () => ({ fns: [], district: 'd', lines: 20, doc: '', in: [], out: [], libs: [] });
const world = {
  root: 'shop', landmarks: [], stories: [], boroughs: [{ id: 'b', name: 'Shop', of: '', about: '', districts: ['d'], uses: [] }], districts: [{ id: 'd', label: 'Shop', borough: 'b', modules: ['pay.py', 'old.py', 'far.py'] }],
  cast: [{ id: 'boss', name: 'Boss', of: 'Shop', borough: 'b', leads: true, serves: [], talk: [], with: [] }], modules: { 'pay.py': module(), 'old.py': module(), 'far.py': module() },
  timeline: {
    steps: [step('aaaaaaaaaa', null, 'Begin', 1, { new: 1 }), step('bbbbbbbbbb', 1, 'Tax', 2, { changed: 1, gone: 1 }), step('cccccccccc', 2, 'Words', 3), step('dddddddddd', 3, 'Again', 4, { new: 1, changed: 1 })],
    lives: { 'pay.py': [life(0, 'new', 10, { plus: 10, minus: 0, diff: 'a-0.json' }), life(1, 'changed', 14, { plus: 5, minus: 1, diff: 'b-0.json' }), life(2, 'words', 14), life(3, 'changed', 1200, { plus: 1186, minus: 0, diff: 'd-0.json' })], 'old.py': [life(-1, 'stood', 8), life(1, 'gone', 8), life(3, 'new', 3)], 'far.py': [life(3, 'new', 3)] },
  },
};
const line = new Timeline(world), jobs = new Jobs(world), at = (i, modules = {}, touched = {}) => new Moment(line, jobs, i, { title: line.steps[i].title, state: 'merged', on: line.steps[i].on, body: '', done: ['One', 'Two'], modules, touched, routes: [], elsewhere: [] });
const says = (m, id) => m.ask({ kind: 'module', id }).text;

test('what stands at each step', () => {
  assert.deepEqual([0, 1, 2, 3].map((i) => line.then('old.py', i)?.status ?? null), ['stood', 'gone', null, 'new']);
  assert.deepEqual([0, 1, 2, 3].map((i) => line.then('pay.py', i).now), [true, true, true, true]);
  assert.equal(line.then('far.py', 2), null);
  assert.deepEqual([line.nearest('far.py', 0), line.nearest('old.py', 2), line.nearest('pay.py', 2)], [3, 3, 2]);
});
test('a step is found by its commit, and the latest if it is not there', () => assert.deepEqual([line.find('bbbbbbb'), line.find(''), line.find(null), line.find('eee')], [1, 3, 3, 3]));
test('a merge in a few words', () => assert.deepEqual([0, 1, 2].map((i) => line.sum(i)), ['built 1 building', 'changed 1 and took down 1 building', 'changed no building']));
test('people tell what happened up to then, and nothing later', () => {
  assert.equal(says(at(0, { 'pay.py': { status: 'new', fns: [], plus: 10, minus: 0 } }), 'pay.py'), 'This merge builds me, with 10 lines.');
  assert.equal(says(at(1, { 'pay.py': { status: 'changed', fns: [], plus: 5, minus: 1 } }), 'pay.py'), 'This merge changes me, with 5 lines put in and 1 taken out. I was built in commit aaaaaaa, on 1 January 2026. Nothing had changed me before. I had 10 lines then, and have 14 now.');
  assert.equal(says(at(2, { 'pay.py': { status: 'words', fns: [] } }), 'pay.py'), 'This merge changes only words in here: comments, descriptions or layout. I was built in commit aaaaaaa, on 1 January 2026. Since then, 1 merge has changed me. I had 10 lines then, and have 14 now.');
  assert.match(says(at(3, { 'pay.py': { status: 'changed', fns: [], plus: 1186, minus: 0 } }), 'pay.py'), /Before this, 1 merge has changed me\. I had 10 lines then, and have 1,200 now\.$/);
});
test('a building that could not be read is seen to go', () => assert.equal(at(1).status('old.py'), 'gone'));
test('buildings that were taken down', () => {
  assert.equal(says(at(1, { 'old.py': { status: 'gone', fns: [], now: 'pay.py' } }), 'old.py'), 'This merge takes me down. What was in here goes to pay. I was here before this timeline begins.');
  assert.equal(says(at(2), 'old.py'), 'This building was taken down in #1.');
  assert.equal(says(at(2), 'far.py'), 'This building isn’t there yet.');
  assert.match(says(at(3, { 'old.py': { status: 'new', fns: [] } }), 'old.py'), /builds me, with 3 lines\. A building of this name stood here earlier/);
});
test('the merges of a building can be gone to, latest first, each with its lines', () => {
  const { q, groups: [{ people }] } = at(3).ask({ kind: 'module', id: 'pay.py' });
  assert.equal(q, HISTORY);
  assert.deepEqual(people.map((p) => [p.ref.at, p.name, p.code.diff]), [[3, '#3 Again', 'd-0.json'], [1, '#1 Tax', 'b-0.json'], [0, 'commit aaaaaaa Begin', 'a-0.json']]);
  assert.equal(people[1].why, 'changed me on 2 January 2026, +5 −1'); assert.equal(people[0].code.path, 'shop/pay.py');
});
test('a lead counts what stands then', () => {
  assert.equal(at(1, { 'pay.py': { status: 'changed', fns: [] }, 'old.py': { status: 'gone', fns: [] } }).ask({ kind: 'cast', id: 'boss' }).text, 'We have 1 building now, and there were some before this timeline begins. Here this merge changes 1 and takes down 1.');
});
test('the summary lists what was in it when its author wrote nothing else', () => assert.match(at(1).summary(), /\nIn it: “One”, “Two”\.\n/));
test('walls go when their building does, and what was there before stays', () => {
  const nav = new Nav({ x0: 0, x1: 20, z0: 0, z1: 20 }), sum = () => nav.blocked.reduce((s, x) => s + x, 0);
  nav.add([1, 1, 3, 3]); nav.keep(); const before = sum();
  nav.add([1, 1, 12, 12]); assert.ok(sum() > before && nav.near.size > 1);
  nav.back(); assert.deepEqual([sum(), nav.boxes.length, nav.near.size, nav.near.get('0,0').length], [before, 1, 1, 1]);
});
