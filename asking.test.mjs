import assert from 'node:assert/strict';
import test from 'node:test';
import { ask, briefing, placesIn, subjectOf } from './asking.js';
import { Jobs } from './jobs.js';

const fn = (n, a, b, more = {}) => ({ n, k: 'function', o: '', a, b, d: '', ...more });
const mod = (district, fns) => ({ district, lines: 40, doc: '', fns, in: [], out: [], took: {}, libs: [], tests: 0 });
const world = {
  title: 'Shop', root: 'src', commit: 'abc1234', edited: false, stories: [], traffic: null,
  districts: [{ id: 'api', label: 'Handlers', borough: 'desk', modules: ['api.py', 'pay/card.py'] }],
  boroughs: [{ id: 'desk', name: 'Front', of: 'FastAPI', districts: ['api'] }],
  cast: [{ id: 'clerk', name: 'Clerk', of: 'the API', borough: 'desk', leads: true, serves: [], talk: [], with: [] }],
  modules: { 'api.py': mod('api', [fn('Desk', 1, 30, { k: 'class' }), fn('upload', 5, 12, { o: 'Desk' })]), 'pay/card.py': mod('api', []) },
};
const jobs = new Jobs(world);
const reply = (lines, cut = 7) => { const all = new TextEncoder().encode(lines.map((l) => `${JSON.stringify(l)}\n`).join('')); return new Response(new ReadableStream({ start(c) { for (let i = 0; i < all.length; i += cut) c.enqueue(all.slice(i, i + cut)); c.close(); } })); };
const heard = async (get, signal) => { const out = []; await ask({}, (n) => out.push(n), signal, get); return out; };

test('Claude is told which code each person or place stands for', () => {
  assert.match(subjectOf({ kind: 'module', id: 'pay/card.py' }, jobs).about, /src\/pay\/card\.py/);
  assert.match(subjectOf({ kind: 'fn', id: 'api.py', fn: 1 }, jobs).about, /Desk\.upload in src\/api\.py, lines 5 to 12/);
  assert.match(subjectOf({ kind: 'district', id: 'api' }, jobs).about, /src\/api\.py, src\/pay\/card\.py/);
  assert.match(subjectOf({ kind: 'cast', id: 'clerk' }, jobs).about, /Clerk.*Front.*src\/api\.py/);
  assert.match(subjectOf({ kind: 'city' }, jobs).about, /Shop as a whole/);
});
test('a question carries what was already said, and which commit the city shows', () => {
  const text = briefing(subjectOf({ kind: 'module', id: 'api.py' }, jobs), { q: 'How does it work?', text: 'It takes uploads.' }, world);
  assert.match(text, /It takes uploads/); assert.match(text, /abc1234/);
});
test('places in an answer open the function they are in, once, and only if the city has them', () => {
  assert.deepEqual(placesIn('See src/api.py:7 and src/api.py:8, or src/gone.py:3 and src/api.py:900.', world), [{ module: 'api.py', a: 5, b: 12, name: 'api.py:7' }]);
  assert.deepEqual(placesIn('src/pay/card.py:3-9.', world), [{ module: 'pay/card.py', a: 3, b: 9, name: 'card.py:3' }]);
});
test('an answer grows as it arrives, and starts again after something is looked up', async () => {
  const out = await heard(async () => reply([{ kind: 'text', text: 'Hm' }, { kind: 'looking', text: 'Reading é.py' }, { kind: 'again' }, { kind: 'text', text: 'It ' }, { kind: 'text', text: 'pays.' }, { kind: 'done', text: 'It pays.', session: 's' }]));
  assert.deepEqual(out.map((n) => n.text), ['Hm', 'Reading é.py', 'It ', 'It pays.', 'It pays.']);
  assert.equal(out.at(-1).session, 's');
});
test('what goes wrong is said in words', async () => {
  assert.match((await heard(async () => new Response('', { status: 404 })))[0].text, /serve\.py/);
  assert.equal((await heard(async () => new Response('{"text":"No Claude Code"}', { status: 503 })))[0].text, 'No Claude Code');
  assert.match((await heard(async () => { throw new TypeError('down'); }))[0].text, /still running/);
  assert.match((await heard(async () => reply([{ kind: 'text', text: 'It' }]))).at(-1).text, /half way/);
});
test('nothing is reported once the question is dropped', async () => {
  const drop = new AbortController();
  assert.deepEqual(await heard(async () => { drop.abort(); throw new DOMException('', 'AbortError'); }, drop.signal), []);
});
