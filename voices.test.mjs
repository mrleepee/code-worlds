import assert from 'node:assert/strict';
import test from 'node:test';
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
  traffic: { crew: { visitor: { name: 'Visitor', of: 'a person', talk: [{ q: JOB, a: 'Only my file.' }], with: [] } } },
  modules: { 'a.py': mod([fn('go', { d: 'Goes.' }), fn('Thing', { k: 'class' })], 'Makes things.') },
};
const jobs = new Jobs(world), lines = script(jobs), of = (text) => lines.filter((l) => l.text === text).map((l) => l.voice);

test('what is recorded is what the page will ask for', () => {
  const keys = new Set(lines.map((l) => l.key)), refs = [{ kind: 'cast', id: 'desk' }, { kind: 'module', id: 'a.py' }, { kind: 'guide', id: 's' }, { kind: 'crew', id: 'worker' }];
  for (const ref of refs) for (const q of jobs.questions(ref)) assert.ok(keys.has(keyOf(voiceOf(ref, jobs), jobs.ask(ref, q).text)), `${ref.kind}: ${q}`);
  assert.deepEqual(of('Goes.'), [voiceOf({ kind: 'fn', id: 'a.py', fn: 0 }, jobs)]);
  assert.deepEqual(of('Off we go.'), [ROLES.courier.voice]); assert.equal(of('Because.').length, 1);
});
test('a visitor sounds like whoever is standing there', () => {
  assert.deepEqual(of('Only my file.'), [VOICES[0][0], VOICES[1][0]]);
  assert.equal(voiceOf({ kind: 'crew', id: 'visitor' }, jobs, { body: { female: 1 } }), VOICES[1][0]);
});
test('new words or another voice need a new recording', () => { assert.equal(new Set([keyOf('a', 'x'), keyOf('a', 'y'), keyOf('b', 'x'), keyOf('a', 'x')]).size, 3); });
test('the mouth follows the clock of the recording, and shuts when it stops', () => {
  const v = new Voices('data/x'); v.audio = { paused: false, currentTime: 0, play: async () => {}, pause() { this.paused = true; } };
  v.lines = { [keyOf('a', 'Hi')]: '-2a3m' };
  assert.equal(v.say('a', 'Not recorded'), false); assert.equal(v.shape(), null);
  assert.equal(v.say('a', 'Hi'), true); assert.equal(v.shape(), '-');
  v.audio.currentTime = 0.06; assert.equal(v.shape(), 'a'); v.audio.currentTime = 0.13; assert.equal(v.shape(), 'm'); v.audio.currentTime = 9; assert.equal(v.shape(), '-');
  v.hold(true); assert.equal(v.shape(), '-'); assert.equal(v.busy, true); v.stop(); assert.equal(v.shape(), null);
  v.on = false; assert.equal(v.say('a', 'Hi'), false);
});
