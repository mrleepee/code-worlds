// node --test company.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { colourOf, heard, howFar, linkTo, marker, noteOn, readInvitation, spread, Surroundings, viewOf, Walk } from './company.js';

const KEY = 'abcdefghijklmnopqrstuvwx', block = (id, x, z) => ({ id, x, z, w: 10, d: 10 });
test('an invitation can be pasted bare or as a link, and anything else is refused', () => {
  const meeting = { at: 'http://127.0.0.1:8768', key: KEY };
  assert.deepEqual(readInvitation(` http://127.0.0.1:8768/${KEY}\n`), meeting);
  assert.deepEqual(readInvitation(linkTo(meeting, 'my city', 'http://localhost:8767/')), meeting);
  for (const text of ['', 'hello', 'http://127.0.0.1:8768/', `javascript:${KEY}`, `file:///${KEY}`, `http://a:b@c/${KEY}`]) assert.equal(readInvitation(text), null, text);
});
test('a plan or branch is not named to the others', () => {
  assert.equal(viewOf('pr-18', false), 'pr-18'); assert.equal(viewOf('plan-20261229-secret', false), 'plan'); assert.equal(viewOf('main..secret', false), 'change'); assert.equal(viewOf(null, true), 'time'); assert.equal(viewOf(null, false), '');
});
test('people meet at the same building even if it stands elsewhere in the other city', () => {
  const mine = new Surroundings('shop', [block('pay.py', 0, 0), block('tax.py', 40, 0)]), theirs = new Surroundings('shop', [block('pay.py', 0, -30), block('tax.py', 60, -30)]);
  const m = mine.nearest({ x: 47, z: 3 }), at = mine.tell(m, { position: { x: 47, y: 0, z: 3 }, heading: 7 }), name = mine.names.get(m);
  assert.equal(m.id, 'tax.py'); assert.ok(!name.includes('tax')); const p = theirs.find(theirs.known.get(name), at);
  assert.deepEqual([p.x, p.z], [67, -27]); assert.ok(Math.abs(p.heading - (7 - 2 * Math.PI)) < 0.001);
  assert.equal(new Surroundings('other', [block('tax.py', 0, 0)]).known.get(name), undefined);
});
test('a building that is not standing is no landmark', () => { const [a, b] = [{ ...block('a', 0, 0), absent: true }, block('b', 50, 0)]; assert.equal(new Surroundings('x', [a, b]).nearest({ x: 0, z: 0 }), b); });
test('what makes no sense is ignored', () => {
  const good = { id: 1, name: 'Priya', by: 'abc', t: 5000, at: [0, 0, 0, 0], claude: null, view: '', commit: 'abc' };
  assert.equal(heard(good).t, 5); for (const bad of [{ at: [0, 0, null, 0] }, { at: [1e9, 0, 0, 0] }, { at: [0] }, { claude: ['x', 0, 0, 0] }, { name: ' ' }, { name: {} }, { t: 'x' }, { id: '1' }]) assert.equal(heard({ ...good, ...bad }), null, JSON.stringify(bad));
  assert.equal(heard(null), null);
});
test('a walk is even although the messages are not', () => {
  const w = new Walk(), at = (x) => ({ x, y: 0, z: 0, heading: 0 }), messages = []; for (let i = 0; i <= 50; i++) messages.push({ t: 100 + i * 0.2, on: i * 0.2 + 0.05 + (i % 3) * 0.05, x: i });    // 5 m/s
  let last = null; for (let now = 0; now < 10; now += 1 / 60) {
    while (messages[0]?.on <= now) { const m = messages.shift(); w.add(m.t, now, at(m.x)); }
    const p = w.at(now); if (now > 2 && last) { const v = (p.x - last.x) * 60; assert.ok(v > 4 && v < 6, `${v} at ${now}`); } last = p;
  }
});
test('a jump across the city is a jump, and a turn goes the short way', () => {
  const w = new Walk(); w.add(0, 0, { x: 0, y: 0, z: 0, heading: 3 }); w.add(1, 1, { x: 300, y: 0, z: 0, heading: 3 }); assert.equal(w.at(1.2).x, 0); assert.equal(w.at(1.5).x, 300);
  const t = new Walk(); t.add(0, 0, { x: 0, y: 0, z: 0, heading: 3 }); t.add(1, 1, { x: 1, y: 0, z: 0, heading: -3 }); assert.ok(Math.abs(t.at(0.95).heading) > 3);
});
test('the list says why someone looks different or can’t be seen', () => {
  const mine = { view: '', commit: 'abc1234' }, o = (more) => ({ view: '', commit: 'abc1234', ...more });
  assert.equal(noteOn(o(), mine, true), 'here with you'); assert.equal(noteOn(o({ commit: 'abc12345' }), mine, true), 'here with you');
  assert.match(noteOn(o({ commit: 'fff0000' }), mine, true), /fff0000, yours is abc1234/); assert.match(noteOn(o({ view: 'pr-18' }), mine, true), /^in pull request #18$/);
  assert.equal(noteOn(o({ view: 'pr-18' }), { ...mine, view: 'pr-18' }, true), 'here with you'); assert.match(noteOn(o(), { ...mine, view: 'pr-18' }, true), /city as it is/); assert.match(noteOn(o(), mine, false), /can’t see them/);
});
test('a marker is on whoever is in view, and otherwise at the edge on their side', () => {
  const screen = { width: 1000, height: 600, left: 50, right: 50, top: 100, bottom: 50 }; assert.deepEqual(marker({ x: 0, y: 0, behind: false }, screen), { x: 500, y: 300, turn: null });
  const right = marker({ x: 3, y: 0, behind: false }, screen); assert.equal(right.x, 950); assert.ok(Math.abs(right.turn) < 0.2); assert.equal(marker({ x: 0, y: 5, behind: false }, screen).y, 100); assert.equal(marker({ x: -0.5, y: 0, behind: true }, screen).x, 950);
  for (let i = 0; i < 500; i++) { const m = marker({ x: Math.random() * 8 - 4, y: Math.random() * 8 - 4, behind: i % 2 > 0 }, screen); assert.ok(m.x >= 49.9 && m.x <= 950.1 && m.y >= 99.9 && m.y <= 550.1); }
});
test('markers are moved apart, whatever the rounding', () => {
  for (let i = 0; i < 2000; i++) { const all = spread(Array.from({ length: 8 }, () => ({ x: Math.random() * 300, y: 100 + Math.random() * 90 })), 170, 38, 96, 676); for (const a of all) for (const b of all) assert.ok(a === b || Math.abs(a.x - b.x) >= 170 || Math.abs(a.y - b.y) >= 37.9); }
});
test('colours differ between people near in number, and distances are short to read', () => { assert.notEqual(colourOf(1), colourOf(2)); assert.equal(colourOf(1), colourOf(9)); assert.deepEqual([3, 42.4, 128, 1500].map(howFar), ['right here', '42 m away', '130 m away', '1.5 km away']); });
test('heights are told from the floor of the building, which may stand higher elsewhere', () => {
  const at = (y) => new Surroundings('x', [{ ...block('a', 0, 0), y }]), low = at(4), high = at(9), m = low.nearest({ x: 1, z: 1 }), told = low.tell(m, { position: { x: 1, y: 6, z: 1 }, heading: 0 });
  assert.equal(told[1], 2); assert.equal(high.find(high.nearest({ x: 0, z: 0 }), told).y, 11);
});
test('a building of several parts is as near as its nearest part', () => { const ring = { ...block('ring', 0, 0), areas: [[-50, -50, -40, 50], [40, -50, 50, 50]] }, mid = block('mid', 20, 0); assert.equal(new Surroundings('x', [ring, mid]).nearest({ x: 41, z: 0 }), ring); assert.equal(new Surroundings('x', [ring, mid]).nearest({ x: 18, z: 0 }), mid); });
test('the list says who is in another world, and nonsense counts as the city', () => {
  const said = (world) => heard({ id: 1, name: 'Ann', by: 'a', t: 1, at: [0, 0, 0, 0], view: '', commit: '', world }), mine = { view: '', commit: '', world: '' };
  assert.match(noteOn(said('temple'), mine, true), /in the temple/); assert.equal(noteOn(said(undefined), mine, true), 'here with you'); assert.equal(said('<b>').world, ''); assert.match(noteOn(said(''), { ...mine, world: 'temple' }, true), /in the city/); assert.equal(noteOn(said('temple'), { ...mine, view: 'pr-3' }, true), 'in the temple');
});
