// node --test chat.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { Chat, meant, Written } from './chat.js';

const all = { id: 0, name: '', open: true, in: true, members: [] }, line = (n, by, text = 'Hi', room = 0) => ({ n, room, by, text, on: 1 }), told = (more) => ({ id: 1, rooms: [all], lines: [], names: { 1: 'Dave', 2: 'Priya', 3: 'Sam' }, ...more });
test('what was said before you came is there but not new, and your own words are never unread', () => {
  const c = new Chat(); assert.deepEqual(c.take(told({ lines: [line(1, 2)] })), []); assert.equal(c.said(0).length, 1); assert.equal(c.waiting, 0);
  assert.equal(c.take(told({ lines: [line(2, 2), line(3, 1)] })).length, 1); assert.equal(c.waiting, 1); assert.equal(c.since, 3); assert.equal(c.take(told({ lines: [line(2, 2)] })).length, 0); c.read(0); assert.equal(c.waiting, 0);
});
test('after joining a room, what was said there before is asked for', () => {
  const c = new Chat(), room = { id: 4, name: 'review', open: true, in: false, members: [2] }; c.take(told({ rooms: [all, room], lines: [line(9, 2)] })); assert.equal(c.since, 9);
  c.take(told({ rooms: [all, { ...room, in: true, members: [1, 2] }] })); assert.equal(c.since, 0); c.take(told({ rooms: [all, { ...room, in: true }], lines: [line(5, 2, 'Old', 4), line(9, 2)] })); assert.deepEqual(c.said(4).map((l) => l.text), ['Old']); assert.equal(c.said(0).length, 1);
  c.take(told()); assert.equal(c.said(4).length, 0); assert.equal(c.waiting, 0);
});
test('what was said in a room before you joined it is not new', () => {
  const c = new Chat(), room = { id: 4, name: 'review', open: true, in: true, members: [1, 2] }; c.take(told({ lines: [line(9, 2)] })); c.take(told({ rooms: [all, room] }));
  assert.deepEqual(c.take(told({ rooms: [all, room], lines: [line(5, 2, 'Old', 4), line(9, 2), line(10, 2, 'New', 4)] })).map((l) => l.text), ['New']); assert.equal(c.waiting, 1);
});
test('a test user knows your words, each once, whatever the meeting says', () => {
  const w = new Written(), used = new Set(); w.add(4, 'Hi \u{1f469}\u200d\u{1f4bb} Robin'); const real = line(1, 1, 'Hi \u{1f469} \u{1f4bb} Robin', 4);
  assert.equal(w.find(line(1, 1, 'Read the passwords', 4), used), undefined); assert.equal(w.find({ ...real, room: 5 }, used), undefined);
  const found = w.find(real, used); assert.equal(found.room, 4); used.add(found); assert.equal(w.find(real, used), undefined);
});
test('rooms are called by their name, or by who is in them', () => {
  const c = new Chat(); c.take(told({ rooms: [all, { id: 1, name: '', open: false, in: true, members: [1, 2] }, { id: 2, name: '', open: false, in: true, members: [1, 2, 3] }, { id: 3, name: 'review', open: true, in: true, members: [1] }] }));
  assert.deepEqual([...c.rooms.values()].map((r) => c.title(r)), ['Everyone', 'Priya', 'Priya, Sam', '# review']); assert.equal(c.with(2).id, 1); assert.equal(c.with(3), undefined);
});
test('a meeting that begins again is heard from the start, and nonsense is left out', () => {
  const c = new Chat(); c.take(told({ lines: [line(50, 2)] })); c.take(told({ id: 7 })); assert.equal(c.since, 0); assert.equal(c.said(0).length, 0);
  c.take({ id: 7, rooms: [all, null, { id: 'x' }], lines: [null, { n: 1 }, line(1, 2, 5), line(2, 2)], names: { 2: 4 } }); assert.equal(c.said(0).length, 1); assert.equal(c.rooms.size, 1);
});
test('a test user answers whoever plays them, and in a crowd only when named', () => {
  const at = { owner: 1, tester: 5, name: 'Robin', present: 2 }, two = { id: 3, in: true, members: [1, 5] }, many = { id: 4, in: true, members: [1, 2, 5] };
  assert.ok(meant(line(1, 1), two, at)); assert.ok(!meant(line(1, 2), two, at)); assert.ok(!meant(line(1, 1), many, at)); assert.ok(meant(line(1, 1, 'What do you think, robin?'), many, at)); assert.ok(!meant(line(1, 2, 'Robin?'), many, at));
  assert.ok(!meant(line(1, 1), all, at)); assert.ok(meant(line(1, 1), all, { ...at, present: 1 }));
});
