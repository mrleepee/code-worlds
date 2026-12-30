import assert from 'node:assert/strict';
import test from 'node:test';
import { CHANGE, Changes } from './changes.js';
import { JOB, Jobs } from './jobs.js';
import { ROLES, VOICES } from './looks.js';
import { Voices, keyOf, script, voiceOf } from './voices.js';

const fn = (n, more = {}) => ({ n, k: 'function', o: '', a: 1, b: 9, d: '', ...more });
const mod = (fns, doc) => ({ district: 'd', lines: 9, doc, fns, in: [], out: [], took: {}, libs: [], tests: 0 });
const world = {
  districts: [{ id: 'd', label: 'Yard', borough: 'b', modules: ['a.py'] }], boroughs: [{ id: 'b', name: 'North', of: 'Python', about: 'All of it.', districts: ['d'], uses: [] }],
  cast: [{ id: 'desk', name: 'Clerk', of: 'the API', role: 'desk', borough: 'b', leads: true, serves: [], talk: [{ q: JOB, a: 'I take requests.' }], with: [] }],
  levers: [{ id: 'x', stopped: 'It stopped.', started: 'It runs.', facts: [{ q: 'Why?', a: 'Because.' }] }],
  stories: [{ id: 's', guide: { name: 'Courier', of: 'a job', talk: [], with: [] }, stops: [{ say: 'Off we go.' }] }],
  traffic: { crew: { visitor: { name: 'Visitor', of: 'a person', talk: [{ q: JOB, a: 'I only know my file.' }], with: [] } } },
  modules: { 'a.py': mod([fn('go', { d: 'Goes.' }), fn('Thing', { k: 'class' })], 'Makes things.') },
};
const jobs = new Jobs(world), lines = script(jobs), of = (text) => lines.filter((l) => l.text === text).map((l) => l.voice);

test('what is recorded is what the page will ask for', () => {
  const keys = new Set(lines.map((l) => l.key)), refs = [{ kind: 'cast', id: 'desk' }, { kind: 'module', id: 'a.py' }, { kind: 'guide', id: 's' }, { kind: 'crew', id: 'worker' }];
  for (const ref of refs) for (const q of jobs.questions(ref)) assert.ok(keys.has(keyOf(voiceOf(ref, jobs), jobs.ask(ref, q).text)), `${ref.kind}: ${q}`);
  assert.deepEqual(of('I am responsible for go. I take nothing.'), [voiceOf({ kind: 'fn', id: 'a.py', fn: 0 }, jobs)]);
  assert.deepEqual(of('Off we go.'), [ROLES.courier.voice]); assert.equal(of('Because.').length, 1);
});
test('everyone at a bench and every runner is heard, whatever they are asked, and in a pull request too', () => {
  const data = structuredClone(world); data.modules['b.py'] = mod(Array.from({ length: 9 }, (_, i) => fn(`f${i}`))); data.modules['a.py'].out = ['b.py']; data.districts[0].modules.push('b.py');
  const change = { modules: { 'b.py': { status: 'changed', diff: '0.json', fns: [{ i: 7, status: 'changed' }] } }, touched: {}, routes: [{ from: 'a.py', to: 'b.py', status: 'new', new: [], gone: [], takes: ['f7'], drops: [], asked: [], answers: [] }] };
  for (const city of [data, { ...data, change }]) {
    const all = new Jobs(city), changes = city.change && new Changes(city, all), keys = new Set(script(all).map((l) => l.key));
    const refs = [...data.modules['b.py'].fns.map((_, i) => ({ kind: 'fn', id: 'b.py', fn: i })), { kind: 'fn', id: 'a.py', fn: 1 }, { kind: 'module', id: 'b.py' }, { kind: 'cast', id: 'desk' }, { kind: 'run', from: 'a.py', to: 'b.py' }];
    for (const ref of refs) for (const female of [0, 1]) for (const q of changes ? changes.questions(ref, all.questions(ref)) : all.questions(ref))
      assert.ok(keys.has(keyOf(voiceOf(ref, all, { body: { female } }), (q === CHANGE ? changes.ask(ref) : all.ask(ref, q)).text)), `${JSON.stringify(ref)} ${q}`);
  }
});
test('a route in the panel is heard, also one that is taken away', () => {
  const data = structuredClone(world); data.modules['b.py'] = mod([fn('f')]); data.districts[0].modules.push('b.py');
  data.change = { modules: {}, touched: {}, routes: [{ from: 'a.py', to: 'b.py', status: 'gone', new: [], gone: [], takes: [], drops: [], asked: [], answers: [] }] };
  const all = new Jobs(data), voice = voiceOf({ kind: 'run' }, all);
  assert.ok(script(all).some((l) => l.key === keyOf(voice, new Changes(data, all).askRoute('a.py', 'b.py').text)));
});
test('a visitor sounds like whoever is standing there', () => {
  assert.deepEqual(of('I only know my file.'), [VOICES[0][0], VOICES[1][0]]);
  assert.equal(voiceOf({ kind: 'crew', id: 'visitor' }, jobs, { body: { female: 1 } }), VOICES[1][0]);
});
test('new words or another voice need a new recording', () => { assert.equal(new Set([keyOf('a', 'x'), keyOf('a', 'y'), keyOf('b', 'x'), keyOf('a', 'x')]).size, 3); });
test('what you hear first is recorded first: what a pull request changes, then how everyone else begins', () => {
  const change = { modules: {}, touched: {}, routes: [] }, turns = (city) => new Map(script(new Jobs(city)).map((l) => [l.text, l.turn])), pull = turns({ ...world, change });
  assert.equal(pull.get('Nothing. My code stays the same, and so does everything I call, as far as the code shows.'), 0);
  assert.equal(pull.get('Nothing. My code stays the same, and so does everyone I call, as far as the code shows.'), 1);
  const first = 'I am responsible for go. I take nothing.'; assert.equal(pull.get(first), 3); assert.equal(turns(world).get(first), 2);
});
test('a line that is being recorded starts when it is ready, unless you have left', async (t) => {
  const v = new Voices('data/x'), key = keyOf('a', 'Hi'); let ready = false, late = 0; v.lines = {}; v.audio = { paused: false, currentTime: 0, play: async () => {}, pause() {} };
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => (ready ? { [key]: 'a3' } : {}) })); t.mock.timers.enable({ apis: ['setTimeout'] });
  const settle = () => new Promise((done) => { setImmediate(done); }), start = () => v.say('a', 'Hi', () => { late++; });
  assert.equal(start(), false); await settle(); assert.equal(late, 0); ready = true; t.mock.timers.tick(3000); await settle(); assert.equal(late, 1); assert.equal(v.busy, true);
  v.lines = {}; ready = false; start(); await settle(); v.stop(); ready = true; t.mock.timers.tick(3000); await settle(); assert.equal(late, 1); assert.equal(v.busy, false);
});
test('the mouth follows the clock of the recording, and shuts when it stops', () => {
  const v = new Voices('data/x'); v.audio = { paused: false, currentTime: 0, play: async () => {}, pause() { this.paused = true; } };
  v.lines = { [keyOf('a', 'Hi')]: '-2a3m' };
  assert.equal(v.say('a', 'Not recorded'), false); assert.equal(v.shape(), null);
  assert.equal(v.say('a', 'Hi'), true); assert.equal(v.shape(), '-');
  v.audio.currentTime = 0.06; assert.equal(v.shape(), 'a'); v.audio.currentTime = 0.13; assert.equal(v.shape(), 'm'); v.audio.currentTime = 9; assert.equal(v.shape(), '-');
  v.hold(true); assert.equal(v.shape(), '-'); assert.equal(v.busy, true); v.stop(); assert.equal(v.shape(), null);
  v.on = false; assert.equal(v.say('a', 'Hi'), false);
});
