// node --test likeness.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { bender, facing, FIRST, FRONT, guess, irisOf, laidOn, lookWith, marksOf, onPhoto, paint, readFace, shapeFrom, SIDE, TALL, through, unroll, unrolled, WIDE } from './likeness.js';

const near = (a, b, within, says) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= within, `${says ?? ''} ${a} is not ${b}`));
/** A photo of a head whose marks are moved by `by`: scaled, turned a little and put somewhere. */
const shot = (view, by = () => [0, 0, 0], { size = 3000, turn = 0.05, right = 1 } = {}) => marksOf(view).map((m) => {
  const d = by(m), p = m.at.map((v, k) => v + d[k]), [x, y] = view === 'side' ? [p[2] * right, -p[1]] : [p[0], -p[1]]; return [size * (x * Math.cos(turn) - y * Math.sin(turn)) + 900, size * (x * Math.sin(turn) + y * Math.cos(turn)) + 5400];
});
const same = (list) => Object.fromEntries(list.map((m, i) => [m.id, i]));

test('each mark has a twin on the other side', () => {
  for (const [i, m] of FRONT.entries()) { const t = FRONT[m.twin]; assert.equal(t.twin, i); near([-m.at[0], m.at[1], m.at[2]], t.at, 1e-9); assert.equal(m.says, t.says); }
  for (const view of ['front', 'side']) for (const id of FIRST[view]) assert.ok(marksOf(view).some((m) => m.id === id));
});
test('points are laid on others that were turned, scaled and moved', () => {
  const from = [[0, 0], [1, 0], [0, 2], [3, 1]], to = from.map(([x, y]) => [5 - 2 * y, 7 + 2 * x]); from.forEach((p, i) => near(laidOn(from, to)(p), to[i], 1e-9));
  assert.throws(() => laidOn([[1, 1], [1, 1]], [[0, 0], [1, 1]]));
});
test('a smooth function goes through its values', () => { const at = FRONT.map((m) => m.at), is = at.map((p) => [p[0] * 3, p[1] ** 2]), f = through(at, is, 0); at.forEach((p, i) => near(f(p), is[i], 1e-7)); });

test('an average head in a tilted photo has the average shape', () => {
  const { front, side } = shapeFrom(shot('front'), shot('side'));
  FRONT.forEach((m, i) => near(front[i], [m.at[0] * 1e4, m.at[1] * 1e4], 1, m.id)); SIDE.forEach((m, i) => near(side[i], [m.at[2] * 1e4, m.at[1] * 1e4], 1, m.id));
  const move = bender({ front, side }); for (const m of [...FRONT, ...SIDE]) near(move(m.at), [0, 0, 0], 1e-4, m.id);
});
test('a wide mouth and a long nose come through, whichever way the side photo looks', () => {
  const at = same(FRONT), beside = same(SIDE), wide = (m) => (m.id.startsWith('mouth') ? [Math.sign(m.at[0]) * 0.006, 0, 0] : [0, 0, 0]), nose = (m) => (m.id === 'tip' ? [0, 0, 0.008] : [0, 0, 0]);
  for (const right of [1, -1]) {
    const side = shot('side', nose, { right, turn: -0.04 }); assert.equal(facing(side), right);
    const shape = shapeFrom(shot('front', wide), side), move = bender(shape); assert.ok(shape.front[at.mouthL][0] > 245 + 40 && shape.front[at.mouthR][0] < -245 - 40);
    assert.ok(move(SIDE[beside.tip].at)[2] > 0.005); assert.ok(move(FRONT[at.mouthL].at)[0] > 0.004); assert.ok(Math.abs(move(FRONT[at.eyeOutL].at)[2]) < 0.003);
  }
});
test('hair and neck stay where they are, and no mark can pull the head apart', () => {
  const shape = shapeFrom(shot('front', (m) => (m.id === 'chin' ? [0, -0.5, 0] : [0, 0, 0])), null), move = bender(shape);
  near(move([0, 1.775, 0.05]), [0, 0, 0], 0.003); near(move([0, 1.45, 0.05]), [0, 0, 0], 1e-9); for (const [i, m] of FRONT.entries()) near(shape.front[i], [m.at[0] * 1e4, m.at[1] * 1e4], 301, m.id);
});
test('the other marks are put near where they belong from the first few', () => {
  for (const [view, right] of [['front', 1], ['side', 1], ['side', -1]]) { const real = shot(view, undefined, { right }), marks = marksOf(view), all = guess(view, marks.map((m, i) => (FIRST[view].includes(m.id) ? real[i] : undefined))); all.forEach((p, i) => near(p, real[i], view === 'front' ? 1 : 60, `${view} ${marks[i].id}`)); }
});

/** A tin round the head, with a photo in which the left half is darker. */
const tin = () => { const ref = [], index = [], A = 60, Y = 40; for (let j = 0; j <= Y; j++) for (let i = 0; i <= A; i++) { const a = -1.7 + (3.4 * i) / A; ref.push(Math.sin(a) * 0.08, 1.5 + (0.27 * j) / Y, 0.045 + Math.cos(a) * 0.1); if (i < A && j < Y) { const k = j * (A + 1) + i; index.push(k, k + 1, k + A + 1, k + 1, k + A + 2, k + A + 1); } } return { ref: Float32Array.from(ref), index }; };
const photo = (view, colour) => { const width = 700, height = 800, data = new Uint8ClampedArray(4 * width * height); const marks = shot(view, undefined, { turn: 0 }).map(([x, y]) => [x - 550, y - 100]); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...colour(x, y), 255], 4 * (y * width + x)); return { image: { data, width, height }, marks }; };
test('the photo ends up where the marks are', () => {
  const at = same(FRONT), front = photo('front', () => [200, 150, 120]), [x, y] = front.marks[at.lipTop]; for (let j = -9; j <= 9; j++) for (let i = -9; i <= 9; i++) front.image.data.set([10, 10, 240], 4 * ((Math.round(y) + j) * 700 + Math.round(x) + i));
  near(onPhoto('front', front.marks)(FRONT[at.lipTop].at), [x, y], 1); const { ref, index } = tin(), out = paint(unroll(ref, index), front), pixel = (id) => { const [u, v] = unrolled(FRONT[at[id]].at), k = 4 * (Math.floor((1 - v) * TALL) * WIDE + Math.floor(u * WIDE)); return [...out.data.slice(k, k + 3)]; };
  assert.ok(pixel('lipTop')[2] > 150, 'the blue spot is on the lip'); near(pixel('noseBase'), [200, 150, 120], 3); assert.equal(out.skin, '#c89678');
});
test('light from one side is evened out, and the rest has the colour of the cheeks', () => {
  const { ref, index } = tin(), out = paint(unroll(ref, index), photo('front', (x) => (x < 350 ? [120, 90, 72] : [200, 150, 120])), photo('side', () => [100, 75, 60])), px = (u, v) => out.data[4 * (Math.floor(v * TALL) * WIDE + Math.floor(u * WIDE))];
  assert.ok(Math.abs(px(0.36, 0.5) - px(0.64, 0.5)) < 30); near([px(0.02, 0.5)], [parseInt(out.skin.slice(1, 3), 16)], 2); assert.ok(Math.abs(px(0.8, 0.5) - px(0.7, 0.5)) < 25, 'the side photo has the colour of the other');
});
test('the colour of the eyes is read beside the pupil', () => { const brown = [90, 60, 30]; assert.equal(irisOf(photo('front', () => brown)), '#5a3c1e'); });

test('a face from somebody else is only taken if everything in it is as it should be', () => {
  const face = { shape: shapeFrom(shot('front')), skin: '#c89678', tint: '#221100', iris: '#5a3c1e', hair: 'short', beard: 'none', picture: '/9j/4AAQ', female: 0, old: 0.3, glasses: true };
  assert.deepEqual(readFace({ ...face, more: 'x' }), face); assert.deepEqual(readFace(JSON.parse(JSON.stringify(face))), face);
  for (const bad of [{ skin: 'red' }, { hair: 'constructor' }, { hair: 'mohican' }, { beard: 3 }, { female: 2 }, { old: '1' }, { picture: 'https://example.com/a.jpg' }, { picture: `/9j/${'A'.repeat(120000)}` }, { shape: null }, { shape: { front: face.shape.front.slice(1), side: null } }, { shape: { front: face.shape.front, side: [[1, 2]] } }]) assert.equal(readFace({ ...face, ...bad }), null, JSON.stringify(bad).slice(0, 60));
  assert.equal(readFace(null), null); const look = lookWith({ coat: '#fff', parts: ['you__kit'], hair: ['short'] }, { ...face, beard: 'beard' }); assert.deepEqual(look.hair, ['short', 'beard', 'moustache']); assert.equal(look.coat, '#fff'); assert.equal(look.face.picture, face.picture);
});
