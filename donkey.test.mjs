import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// The page gets three.js from the web. What the donkey decides needs none of it.
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(name, context, next) { return name.startsWith('three') || ['./faces.js', './people.js'].includes(name) ? { url: 'data:text/javascript,export class Person {} export const NOISE = "";', shortCircuit: true } : next(name, context); }`)}`);
const { loadOf, moodOf } = await import('./donkey.js');
const usual = { runs: true, waiting: 0, hands: true, lost: false };

test('it grazes with nothing to carry, waits with a load, and droops when the queue is stopped', () => {
  assert.equal(moodOf(usual), 'Graze');
  assert.equal(moodOf({ ...usual, waiting: 2 }), 'Wait');
  assert.equal(moodOf({ ...usual, waiting: 2, runs: false }), 'Droop');
});

test('the load is counted in words that fit one job and several', () => {
  assert.equal(loadOf({ ...usual, waiting: 1 }).title, '1 job is waiting');
  assert.equal(loadOf({ ...usual, waiting: 7 }).title, '7 jobs are waiting');
  assert.equal(loadOf(usual).title, 'Nothing is waiting');
});

test('it says when nobody is there to take the work', () => {
  assert.match(loadOf({ ...usual, waiting: 3, hands: false }).text, /Nobody is there/);
  assert.doesNotMatch(loadOf({ ...usual, waiting: 3 }).text, /Nobody is there/);
});

test('a stopped queue keeps its jobs, unless it was only in memory', () => {
  assert.match(loadOf({ ...usual, runs: false, waiting: 4 }).text, /The 4 jobs in the baskets can't be taken out/);
  assert.match(loadOf({ ...usual, runs: false, lost: true }).text, /only ever in memory/);
  assert.doesNotMatch(loadOf({ ...usual, runs: false }).text, /baskets/);
});

test('on the circuit board the load is slips in racks', () => {
  const words = { roll: 'slip', baskets: 'racks' }; for (const state of [{ waiting: 2 }, {}, { runs: false, waiting: 4 }, { runs: false, lost: true }]) { const { text } = loadOf({ ...usual, ...state }, words); assert.match(text, /racks/); assert.doesNotMatch(text, /basket|paper|\$\{/); }
});
