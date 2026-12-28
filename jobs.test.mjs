import assert from 'node:assert/strict';
import test from 'node:test';
import { HOW, JOB, Jobs, PLACE, WHO, WITHOUT, opening, some } from './jobs.js';

const fn = (n, more = {}) => ({ n, k: 'function', o: '', a: 1, b: 9, d: '', ...more });
const mod = (district, fns, more = {}) => ({ district, lines: 40, doc: '', fns, in: [], out: [], took: {}, libs: [], tests: 0, ...more });
const world = {
  districts: [{ id: 'api', label: 'Handlers', borough: 'desk', modules: ['api.py'] }, { id: 'work', label: 'Crew', borough: 'yard', modules: ['tasks.py', 'store.py', 'lone.py'] }],
  boroughs: [{ id: 'desk', name: 'Front', of: 'FastAPI', about: 'Requests.', districts: ['api'], uses: [] }, { id: 'yard', name: 'Yard', of: 'Redis', about: 'Slow work.', districts: ['work'], uses: [['redis', 1]] }],
  cast: [{ id: 'post', name: 'Postmaster', of: 'Redis', borough: 'yard', leads: true, serves: ['redis'], talk: [{ q: JOB, a: 'I hold the slips.', code: null }], with: [{ kind: 'module', id: 'tasks.py', why: 'It takes them.', code: null }] },
    { id: 'lead desk', name: 'Clerk', of: 'FastAPI', borough: 'desk', leads: true, serves: [], talk: [], with: [] }],
  stories: [], traffic: null,
  modules: {
    'api.py': mod('api', [fn('upload', { via: "@post('/up')", uses: [['tasks.py', 0]] })], { doc: 'Takes uploads', out: ['tasks.py'] }),
    'tasks.py': mod('work', [fn('queue', { uses: [['tasks.py', 1]] }), fn('run', { d: 'Do the job', p: ['id'], r: 'str', uses: [['store.py', 1], ['store.py', 0], ['store.py', 1]] })], { in: ['api.py'], out: ['store.py'], libs: ['redis'], tests: 2 }),
    'store.py': mod('work', [fn('Store', { k: 'class' }), fn('save', { o: 'Store' })], { in: ['tasks.py'], job: { a: 'Keeping things.', code: null } }),
    'lone.py': mod('work', []),
  },
};
const jobs = new Jobs(world), at = (id, f) => (f === undefined ? { kind: 'module', id } : { kind: 'fn', id, fn: f }), names = (a, title) => a.groups.find((g) => g.title === title)?.people.map((p) => p.name);

test('a building says what its own description says, then what a person wrote, then only what can be counted', () => {
  assert.equal(jobs.ask(at('api.py'), JOB).text, 'Takes uploads.');
  assert.equal(jobs.ask(at('store.py'), JOB).text, 'Keeping things.');
  assert.match(jobs.ask(at('tasks.py'), JOB).text, /^Nobody has written that down.*2 functions and classes/);
});
test('colleagues are those joined by a real import, with the call that joins them', () => {
  const a = jobs.ask(at('tasks.py'), WHO);
  assert.deepEqual(names(a, 'They call on me'), ['api']);
  assert.equal(a.groups[0].people[0].why, 'upload calls queue');
  assert.deepEqual(names(a, 'I call on them'), ['store']);
  assert.deepEqual(names(a, 'Keepers I deal with'), ['Postmaster']);
});
test('what a function calls is told in the order it is written, each once', () => {
  assert.deepEqual(names(jobs.ask(at('tasks.py', 1), WHO), 'I call on them'), ['Store.save', 'Store']);
  assert.match(jobs.ask(at('tasks.py', 1), HOW).text, /^I take id, and give back str\. Reading down the code, I call save\./);
});
test('what breaks is followed back through every caller to the way in from outside', () => {
  assert.equal(jobs.ask(at('store.py', 1), WITHOUT).text, "3 functions need me, directly or through others, in 2 other buildings. From outside you would notice it at @post('/up').");
  assert.match(jobs.ask(at('store.py'), WITHOUT).text, /^tasks would break first.* 2 of the 4 buildings\./);
});
test('someone with no known caller says so, and does not claim to be unused', () => {
  assert.match(jobs.ask(at('lone.py'), WITHOUT).text, /may still be run directly/);
  assert.match(jobs.ask(at('api.py', 0), WITHOUT).text, /^@post\('\/up'\) would stop working/);
});
test('a lead answers for the borough and names the boroughs it is joined to', () => {
  assert.equal(jobs.ask({ kind: 'cast', id: 'lead desk' }, JOB).text, 'Front. Requests. That is 1 building in 1 district: Handlers.');
  assert.deepEqual(names(jobs.ask({ kind: 'cast', id: 'lead desk' }, WHO), 'Boroughs we depend on'), ['Yard']);
  assert.deepEqual(jobs.questions({ kind: 'cast', id: 'post' }), [JOB, PLACE, WHO]);
});
test('nobody says it was never written down whom they work with', () => {
  const data = structuredClone(world); data.modules['api.py'].out = []; data.modules['tasks.py'].in = [];
  data.cast.push({ id: 'extra', name: 'Surveyor', of: 'tasks.py', borough: 'yard', module: 'tasks.py', leads: false, serves: [], talk: [], with: [] });
  const all = new Jobs(data), lead = all.ask({ kind: 'cast', id: 'lead desk' }, WHO), beside = all.ask({ kind: 'cast', id: 'extra' }, WHO);
  assert.equal(lead.text, 'No other borough imports anything of ours, and we import nothing of theirs. I work with the keepers in my own borough.');
  assert.deepEqual(names(lead, 'In my borough'), ['api']);
  assert.match(beside.text, /^I work at tasks/); assert.deepEqual(names(beside, 'In this building'), ['tasks']); assert.deepEqual(names(beside, 'This building calls on them'), ['store']);
  assert.match(all.ask({ kind: 'crew', id: 'worker' }, WHO).text, /^I can't name anyone in particular/);
});
test('everyone answers every question they offer, and every colleague they name can be met', () => {
  const refs = [...Object.entries(world.modules).flatMap(([id, m]) => [at(id), ...m.fns.map((_, i) => at(id, i))]), ...world.cast.map((c) => ({ kind: 'cast', id: c.id })), { kind: 'run', from: 'api.py', to: 'tasks.py' }, { kind: 'crew', id: 'worker' }, { kind: 'crew', id: 'visitor' }];
  for (const ref of refs) for (const q of jobs.questions(ref)) {
    const a = jobs.ask(ref, q);
    assert.ok(a.text && !/undefined|NaN|\[object/.test(a.text), `${JSON.stringify(ref)} ${q}: ${a.text}`);
    for (const p of (a.groups ?? []).flatMap((g) => g.people)) assert.ok(p.name && p.ref && jobs.who(p.ref).who);
  }
});
test('long descriptions stop at the end of a sentence, and long lists say how much is left out', () => {
  assert.equal(opening(`${'Word '.repeat(20)}end. ${'more '.repeat(80)}`), `${'Word '.repeat(20)}end.`);
  assert.equal(some(['a', 'b', 'c', 'd'], 2), 'a, b and 2 more');
  assert.equal(some(['a', 'b', 'c'], 3), 'a, b and c');
});
test('someone who leads a borough of landmarks alone is only asked what can be answered', () => {
  const data = structuredClone(world);
  data.boroughs.push({ id: 'vault', name: 'Vault', of: 'Neo4j', about: 'Records.', districts: [], uses: [] });
  data.cast.push({ id: 'archive', name: 'Archivist', of: 'Neo4j', borough: 'vault', leads: true, serves: [], talk: [], with: [] });
  const all = new Jobs(data), ref = { kind: 'cast', id: 'archive' };
  assert.deepEqual(all.questions(ref), [JOB, WHO]);
  for (const q of all.questions(ref)) assert.ok(all.ask(ref, q).text);
});
