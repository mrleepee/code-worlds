import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { basis, follows, seats, span } from './elder-seats.js';
import { ELDERS } from './looks.js';
import { Nav } from './nav.js';
import { Voices, keyOf } from './voices.js';

const data = { boroughs: [{ id: 'west', signs: [[-1, -60]] }, { id: 'east', signs: [[1, -30]] }] }, ground = () => new Nav({ x0: -20, x1: 20, z0: -120, z1: 10 }), far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('the first elder sits by the entrance, and one of an area where it begins', () => {
  const [first, west] = seats([{ area: null }, { area: 'west' }], data, ground());
  assert.ok(first.z < -9 && first.z > -20); assert.ok(west.x < 0 && west.z < -60 && west.z > -75); assert.ok(Math.abs(first.x) < 7 && Math.abs(first.x) > 3);       // beside the road, not in the middle
  for (const { x, turn } of [first, west]) assert.ok(Math.sin(turn) * x < 0, 'looks across the road');
});
test('nobody sits in a wall, on somebody else, or on another elder', () => {
  const nav = ground(); nav.add([2, -30, 8, -8]); const clerk = { x: -5, z: -11 }, [a, b, c] = seats([{ area: null }, { area: 'east' }, { area: 'gone' }], data, nav, null, [clerk]);
  for (const p of [a, b, c]) { assert.equal(nav.blocked[nav.cell(p.x, p.z)], 0); assert.ok(far(p, clerk) > 3); }
  assert.ok(far(a, b) > 3 && far(a, c) > 3 && far(b, c) > 3);
});
test('where there is no avenue they sit beside the way in', () => { const start = { x: 0, z: 4 }, [p] = seats([{ area: null }], data, ground(), start); assert.ok(Math.abs(p.x) > 3 && p.z < start.z && far(p, start) < 12); });
test('a chapter says what it rests on', () => {
  const step = (on, why) => ({ on, why });
  assert.equal(span([step('2026-03-09T10:00:00+00:00')]), 'March 2026'); assert.equal(span([step('2026-05-01'), step('2026-03-09')]), 'March to May 2026'); assert.equal(span([step('2025-11-01'), step('2026-03-09')]), 'November 2025 to March 2026');
  assert.match(basis({ steps: [step('2026-03-09')] }), /^Told from 1 step in the history, March 2026\.$/); assert.match(basis({ steps: [step('2026-03-09', 'too slow'), step('2026-03-09')] }), /2 steps.*says why/);
});
test('elders are heard from their own recordings, also in a city where nobody else is recorded', async (t) => {
  const key = keyOf('elder-oak', 'Sit.'), v = new Voices('data/x'), had = globalThis.Audio; globalThis.Audio = class { play() { return Promise.resolve(); } pause() {} }; t.after(() => { globalThis.Audio = had; });
  t.mock.method(globalThis, 'fetch', async (url) => (url.includes('/elders/') ? { ok: true, json: async () => ({ [key]: 'a3' }) } : { ok: false }));
  assert.equal(await v.load(), true); assert.equal(v.say('elder-oak', 'Sit.'), true); assert.equal(v.audio.src, `data/x/elders/${key}.m4a`);
});
test('the next chapter only follows one that was heard to its end', async (t) => {
  const key = keyOf('elder-oak', 'Sit.'), v = new Voices('data/x'), had = globalThis.Audio; globalThis.Audio = class { play() { return Promise.resolve(); } pause() {} }; t.after(() => { globalThis.Audio = had; });
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ [key]: 'a3' }) })); await v.load();
  v.say('elder-oak', 'Sit.'); v.audio.onerror(); assert.equal(v.busy, false); assert.equal(follows(v), false);       // the recording is gone
  v.say('elder-oak', 'Sit.'); v.audio.onended(); assert.equal(follows(v), true); v.on = false; assert.equal(follows(v), false); v.on = true;
  v.say('elder-oak', 'Sit.'); assert.equal(follows(v), false); v.stop(); assert.equal(follows(v), false);
});
test('whoever elder.py and recite.py name is known here', () => {
  const who = [...readFileSync('elder.py', 'utf8').match(/^WHO = (.*)$/m)[1].matchAll(/\("(\w+)", "([\w-]+)"\)/g)], spoken = readFileSync('recite.py', 'utf8');
  assert.equal(who.length, 4); for (const [, look, voice] of who) { assert.ok(ELDERS[look]); assert.ok(spoken.includes(`"${voice}": (`)); }
});
