import assert from 'node:assert/strict';
import test from 'node:test';
import { Nav } from './nav.js';

const yard = () => new Nav({ x0: -20, x1: 20, z0: -20, z1: 20 });
const length = (path) => path.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - path[i].x, p.z - path[i].z), 0);

test('a route sets off from where you stand, not from the middle of your square', () => {
  const from = { x: 1.93, z: 2.08 }, path = yard().path(from, { x: 9, z: 9 });
  assert.deepEqual(path[0], from);
  assert.ok(length(path) < Math.hypot(9 - from.x, 9 - from.z) + 0.3);
});

test('routes go round someone who stands still', () => {
  const nav = yard(); nav.stand(0, 0);
  const path = nav.path({ x: -6, z: 0 }, { x: 6, z: 0 });
  for (let i = 1; i < path.length; i++) for (let k = 0; k <= 50; k++) {
    const x = path[i - 1].x + ((path[i].x - path[i - 1].x) * k) / 50, z = path[i - 1].z + ((path[i].z - path[i - 1].z) * k) / 50;
    assert.ok(Math.hypot(x, z) > 0.45, `${x}, ${z} walks through them`);
  }
});

test('someone standing in the only doorway does not shut it', () => {
  const nav = yard(); nav.add([-20, -0.5, -1, 0.5]); nav.add([1, -0.5, 20, 0.5]);
  nav.stand(0, 0);
  assert.ok(nav.path({ x: 0, z: -6 }, { x: 0, z: 6 }));
});
test('what can’t be walked to is shut', () => {
  const nav = new Nav({ x0: -20, x1: 20, z0: -20, z1: 20 }); nav.add([4, -20, 5, 20]); nav.within(-10, 0);
  assert.equal(nav.blocked[nav.cell(-10, 5)], 0); assert.equal(nav.blocked[nav.cell(12, 5)], 1); assert.ok(nav.centre(nav.open(12, 5)).x < 4);
});
