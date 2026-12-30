// node --test replies.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { answering, Replies } from './replies.js';

const robin = { id: 5, first: 'Robin' }, sam = { id: 6, first: 'Sam' }, froggy = { id: 7, first: 'Froggy (home)' }, who = (text, room, playable, present) => answering(text, room, { playable, present }).map((p) => p.id), all = { id: 0, members: [] };
test('a hello is answered when nobody real is there to do it', () => {
  assert.deepEqual(who('Hello', { id: 3, members: [1, 5] }, [robin], [5, 6]), [5]); assert.deepEqual(who('Hello', all, [sam, robin], [5, 6]), [6]); assert.deepEqual(who('Hello', all, [robin], []), []);
  assert.deepEqual(who('Hello', { id: 3, members: [1, 5, 9] }, [robin], [5]), [5]);      // 9 has left
});
test('real people are left to answer for themselves, unless someone else is named', () => {
  assert.deepEqual(who('Hello', all, [robin], [2, 5]), []); assert.deepEqual(who('Hi Priya', { id: 3, members: [1, 2] }, [robin], [2, 5]), []); assert.deepEqual(who('robin, are you there?', all, [robin, sam], [2, 5, 6]), [5]); assert.deepEqual(who('Robin and Sam?', all, [robin, sam], [2, 5, 6]), [5, 6]);
  assert.deepEqual(who('The same samples', all, [robin, sam], [2, 5, 6]), []); assert.deepEqual(who('Hi Froggy (home)!', all, [froggy], [2, 7]), [7]); assert.deepEqual(who('Froggy (home)?', all, [froggy, { ...froggy, id: 8 }], [2, 7, 8]), [7]);
});
/** Stand in for serve.py: `answers` are what it says, one after another. */
function talk(answers, more = {}) {
  const sent = [], said = [], told = []; globalThis.fetch = async (_, how) => { sent.push(JSON.parse(how.body)); return new Response(`${JSON.stringify(answers.shift())}\n`); };
  const r = new Replies({ first: 'Robin', body: () => ({ city: 'shop' }), say: async (room, text) => { said.push([room, text]); return true; }, tell: (t) => told.push(t), who: () => 'me', ...more });
  return { r, sent, said, told, done: async () => { while (r.busy) await new Promise((go) => { setTimeout(go, 5); }); } };
}
test('each room has a conversation of its own, and writing is shown until it is answered', async () => {
  const t = talk([{ kind: 'done', text: 'Hi', session: 'a' }, { kind: 'done', text: 'Yes', session: 'b' }, { kind: 'done', text: 'Fine', session: 'a' }]); t.r.hear(1, 'Hello'); t.r.hear(2, 'Hello?'); await t.done(); t.r.hear(1, 'How are you?'); await t.done();
  assert.deepEqual(t.sent.map((s) => s.session), [null, null, 'a']); assert.deepEqual(t.said, [[1, 'Hi'], [2, 'Yes'], [1, 'Fine']]); assert.deepEqual(t.told.filter((x) => x.room === 1).map((x) => x.on), [true, true, false, true, true, false]);
});
test('a failure is told, and the next message starts afresh', async () => {
  const t = talk([{ kind: 'done', text: 'Hi', session: 'a' }, { kind: 'error', text: 'Sign in first.' }, { kind: 'done', text: 'Hi', session: 'c' }]); for (const line of ['1', '2', '3']) { t.r.hear(1, line); await t.done(); }
  assert.ok(t.told.some((x) => x.text?.includes('Sign in first.'))); assert.deepEqual(t.sent.map((s) => s.session), [null, 'a', null]); assert.equal(t.told.at(-1).on, false);
});
test('an answer stays in the meeting it was asked in, and so does the conversation', async () => {
  let me = 'home'; const t = talk([{ kind: 'done', text: 'Private', session: 'a' }, { kind: 'done', text: 'Hi', session: 'b' }, { kind: 'done', text: 'Late', session: 'c' }], { who: () => me });
  t.r.hear(0, 'Hello'); await t.done(); me = 'team'; t.r.hear(0, 'Hello'); await t.done(); assert.deepEqual(t.sent.map((s) => s.session), [null, null]);
  t.r.hear(0, 'Quick'); me = 'elsewhere'; await t.done(); assert.deepEqual(t.said.map(([, text]) => text), ['Private', 'Hi']);
});
test('whoever is sent home while writing stops writing', async () => { const t = talk([{ kind: 'done', text: 'Hi', session: 'a' }]); t.r.hear(1, 'Hello'); t.r.hear(2, 'Hello'); t.r.end(); await new Promise((go) => { setTimeout(go, 20); }); assert.deepEqual(t.said, []); for (const room of [1, 2]) assert.equal(t.told.filter((x) => x.room === room).at(-1).on, false); });
