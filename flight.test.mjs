import assert from 'node:assert/strict';
import test from 'node:test';
import { airy, CRUISE, Flight, HIGH, LOW, SPRINT } from './flight.js';
import { Nav } from './nav.js';

const DT = 1 / 60, bounds = { x0: -200, x1: 200, z0: -200, z1: 200 };
const block = (x, z, height, half = 4) => ({ x0: x - half, x1: x + half, z0: z - half, z1: z + half, height });
const aloft = (tall = [], yaw = 0) => { const f = new Flight(tall, bounds); f.start(0, 0, yaw); for (let i = 0; i < 180; i++) f.step(DT); assert.equal(f.mode, 'fly'); return f; };

test('taking off rises to a steady height, and stays put', () => {
  const f = aloft(); assert.ok(Math.abs(f.y - 10) < 0.3); assert.equal(f.x, 0); assert.equal(f.z, 0);
});

test('climbing hard from the ground does not stop you setting off', () => {
  const f = new Flight([], bounds); f.start(0, 0, 0);
  for (let i = 0; i < 90; i++) f.step(DT, { up: 1, forward: 1 });
  assert.equal(f.mode, 'fly'); assert.ok(f.z > 3);
});

test('at full speed it is above a tower before reaching it, at any frame rate', () => {
  for (const dt of [1 / 120, 1 / 60, 1 / 30, 0.05]) {
    const f = aloft([block(0, 120, 25)]);
    for (let t = 0; t < 4; t += dt) { f.step(dt, { forward: 1, fast: true }); if (f.z > 115.4 && f.z < 124.6) assert.ok(f.y > 25.5, `${f.y} at ${f.z}, ${dt}`); }
    assert.ok(f.v > SPRINT * 0.9); assert.ok(f.z > 130);
  }
});

test('its height stays between the lowest and the highest, and it comes back down after a roof', () => {
  const f = aloft([block(0, 60, 25)]);
  for (let i = 0; i < 200; i++) f.step(DT, { up: -1 });
  assert.ok(Math.abs(f.y - LOW) < 0.2);
  for (let i = 0; i < 360; i++) f.step(DT, { forward: 1 });
  assert.ok(Math.abs(f.y - LOW) < 0.5);
  for (let i = 0; i < 900; i++) f.step(DT, { up: 1 });
  assert.ok(f.y <= HIGH + 0.1 && f.y > HIGH - 1);
});

test('far up it is quick: up in seconds, on at a pace that suits the height, and down again', () => {
  const f = aloft(); let t = 0; while (f.y < HIGH - 5 && t < 20) { f.step(DT, { up: 1 }); t += DT; }
  assert.ok(HIGH >= 500 && t < 10, `${t} s to the top`);
  for (let i = 0; i < 120; i++) f.step(DT, { forward: 1 });
  assert.ok(f.v > CRUISE * 3 && airy(30) === 1);
  const g = aloft(); g.go({ x: 0, z: 0 }, true); g.y = g.height = HIGH; let down = false; for (t = 0; !down && t < 20; t += DT) down = g.step(DT);
  assert.ok(down && t < 9, `${t} s to land`);
});

test('let go of the climb and it soon stays where it is', () => {
  const f = aloft(); while (f.y < 200) f.step(DT, { up: 1 });
  const at = f.y; for (let i = 0; i < 300; i++) f.step(DT);
  const rest = f.y; assert.ok(rest - at < 45, `${at} to ${rest}`); for (let i = 0; i < 120; i++) f.step(DT); assert.ok(Math.abs(f.y - rest) < 0.1);
});

test('it cannot leave the city', () => {
  const f = aloft(); for (let i = 0; i < 1200; i++) f.step(DT, { forward: 1, fast: true });
  assert.equal(f.z, 200); assert.equal(f.v, 0);
  for (let i = 0; i < 120; i++) f.step(DT, { forward: 1, steer: 0.9 });
  assert.ok(f.x > 15, 'it slides along the edge at a slant');
});

test('sent beyond the edge, it stops at the edge', () => {
  const f = aloft(); f.go({ x: 30, z: 900 });
  for (let i = 0; i < 1200; i++) f.step(DT);
  assert.equal(f.to, null); assert.equal(f.v, 0); assert.ok(Math.hypot(f.x - 30, f.z - 200) < 1);
});

test('a landing that is called off waits in the air', () => {
  const f = aloft(); f.go({ x: 0, z: 1 }, true);
  for (let i = 0; i < 60 && f.mode !== 'land'; i++) f.step(DT);
  assert.equal(f.mode, 'land'); f.to = null;
  for (let i = 0; i < 180; i++) assert.equal(f.step(DT), false);
  assert.equal(f.mode, 'fly'); assert.ok(f.y > 9);
});

test('sent somewhere, it flies there over the roofs and lands on the spot', () => {
  for (const [x, z] of [[90, -120], [-30, 4], [0.5, 0.2]]) {
    const f = aloft([block(45, -60, 18)]); f.go({ x, z }, true);
    let down = false;
    for (let i = 0; i < 1200 && !down; i++) { down = f.step(DT); if (!down && f.mode !== 'land') assert.ok(f.y > f.top(f.x, f.z)); }
    assert.ok(down); assert.equal(f.on, false); assert.ok(Math.hypot(f.x - x, f.z - z) < 0.3, `${f.x}, ${f.z}`);
  }
});

test('steering takes over from flying by itself, even while landing', () => {
  const f = aloft(); f.go({ x: 0, z: 1 }, true);
  for (let i = 0; i < 60 && f.mode !== 'land'; i++) f.step(DT);
  assert.equal(f.mode, 'land');
  f.step(DT, { forward: 1 });
  assert.equal(f.mode, 'fly'); assert.equal(f.to, null);
});

test('it lands on open ground, not on a wall or under a roof', () => {
  const nav = new Nav({ x0: -50, x1: 50, z0: -50, z1: 50 }); nav.add([-6, -6, 6, -5]);
  const f = new Flight([{ x0: -6, z0: -6, x1: 6, z1: 6, height: 8 }], bounds), p = f.clearing(1, 0, nav);
  assert.ok(!nav.blocked[nav.cell(p.x, p.z)]); assert.equal(f.top(p.x, p.z), 0); assert.ok(Math.hypot(p.x - 1, p.z) < 9);
});
test('over ground that rises it keeps clear of it, and lands on it', () => {
  const hill = (x, z) => (Math.abs(z - 60) < 20 ? 24 : 1.5), f = new Flight([], bounds, hill); f.start(0, 0, 0); assert.equal(f.y, 1.5);
  for (let i = 0; i < 180; i++) f.step(DT); assert.ok(Math.abs(f.y - 11.5) < 0.3);
  f.go({ x: 0, z: 60 }, true); let down = false; for (let i = 0; i < 1200 && !down; i++) { down = f.step(DT); if (f.on) assert.ok(f.y >= hill(f.x, f.z) - 0.01); }
  assert.ok(down); assert.equal(f.y, 24);
});
test('it comes down through leaves, but never through a roof', () => {
  const nav = new Nav(bounds), f = new Flight([{ ...block(0, 0, 20), soft: true }], bounds); assert.deepEqual(f.clearing(0, 0, nav), { x: 0, z: 0 });
  f.tall.push(block(0, 0, 8, 2)); const p = f.clearing(0, 0, nav); assert.ok(Math.max(Math.abs(p.x), Math.abs(p.z)) >= 2.8);
});
test('taking off right below something tall, or meeting it on the way up a slope, it never jumps', () => {
  for (const base of [0, 15]) for (const fast of [false, true]) for (const near of [3, 8, 14, 25]) for (const dt of [1 / 60, 1 / 30]) {
    const f = new Flight([block(0, near + 6, base + 34, 6)], bounds, (x, z) => base + (z > near - 2 ? 6 : 0)); f.start(0, 0, 0); let was = f.y;
    for (let t = 0; t < 9; t += dt) { f.step(dt, { forward: 1, fast }); assert.ok(f.y - was < (dt > 0.02 ? 2 : 1), `${was} to ${f.y} at ${t.toFixed(2)}, ${base}, ${near}, ${fast}`); was = f.y; }
    assert.ok(f.z > near + 20, `held up at ${f.z}`);
  }
});
test('turning sharply into something tall, it waits to climb instead of jumping', () => {
  const f = new Flight([block(-26, 40, 40, 6)], bounds); f.start(0, 0, 0); let was = f.y;
  for (let i = 0; i < 300; i++) { f.step(1 / 30, { forward: 1, fast: true, steer: f.z > 28 ? -1.57 : 0 }); assert.ok(f.y - was < 2, `${was} to ${f.y}`); was = f.y; }
  assert.ok(f.x < -40, 'and then it goes over');
});
