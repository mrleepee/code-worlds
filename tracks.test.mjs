import assert from 'node:assert/strict';
import test from 'node:test';
import { wayAlong } from './circuit-plan.js';
import { Router } from './tracks.js';

const part = (x, z, size = 8) => ({ x, z, w: size, d: size }), EDGES = { x0: -60, x1: 60, z0: -80, z1: 10 };
const BOARD = { a: part(-30, -10), b: part(0, -10), c: part(30, -10), d: part(-30, -40), e: part(0, -40), f: part(30, -40) };
const layAll = (router, imports) => { const { gone, todo } = router.ask(imports); return { gone, nets: new Map(todo.map(([to, all]) => [to, router.lay(to, all)])) }; };
const inside = (b, x, z) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2, beside = (b, x, z) => Math.abs(x - b.x) <= b.w / 2 + 2 && Math.abs(z - b.z) <= b.d / 2 + 2;

test('every import gets a track, turning by 45 degrees and never crossing a part', () => {
  const imports = [['a', 'f'], ['b', 'f'], ['c', 'd'], ['e', 'a'], ['d', 'f']], { nets } = layAll(new Router(BOARD, EDGES), imports);
  assert.equal([...nets.values()].flat().length, imports.length);
  for (const { from, points: p } of [...nets.values()].flat()) {
    assert.ok(beside(BOARD[from], p[0], p[1]), `${from} starts at its own part`);
    let last = null;
    for (let i = 0; i < p.length - 2; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], way = Math.atan2(dz, dx) / (Math.PI / 4), n = Math.ceil(Math.hypot(dx, dz) * 4);
      assert.ok(Math.abs(way - Math.round(way)) < 1e-6);
      if (last !== null) assert.equal(Math.min((way - last + 8) % 8, (last - way + 8) % 8).toFixed(3), '1.000');
      last = way;
      for (let k = 0; k <= n; k++) for (const b of Object.values(BOARD)) assert.ok(!inside(b, p[i] + dx * k / n, p[i + 1] + dz * k / n));
    }
  }
});

test('importers of the same module share its track, and the way along it leads there', () => {
  const { nets } = layAll(new Router(BOARD, EDGES), [['a', 'f'], ['d', 'f'], ['e', 'f'], ['b', 'f']]), net = nets.get('f');
  assert.ok(net.some((t) => t.joins >= 0));
  net.forEach((t, k) => assert.ok(t.joins < k, 'a track joins an earlier one'));
  for (const from of ['a', 'b', 'd', 'e']) {
    const way = wayAlong(net, from).points;
    assert.ok(beside(BOARD[from], way[0].x, way[0].z)); assert.ok(beside(BOARD.f, way.at(-1).x, way.at(-1).z));
  }
  assert.equal(wayAlong(net, 'c'), null); assert.equal(wayAlong(undefined, 'a'), null);
});

test('asking again lays only what changed', () => {
  const router = new Router(BOARD, EDGES); layAll(router, [['a', 'f'], ['b', 'd']]);
  const again = router.ask([['a', 'f'], ['b', 'd'], ['c', 'd']]); assert.deepEqual(again.gone, ['d']); assert.deepEqual(again.todo, [['d', ['b', 'c']]]);
  router.lay('d', ['b', 'c']); assert.deepEqual(router.ask([['c', 'd'], ['b', 'd'], ['a', 'f']]), { gone: [], todo: [] });
  assert.deepEqual(router.ask([]).gone.sort(), ['d', 'f']); assert.ok(router.used.every((layer) => layer.every((n) => n === 0)), 'nothing is left behind');
});

test('imports of itself and of what has no part are left out', () => assert.deepEqual(new Router(BOARD, EDGES).ask([['a', 'a'], ['a', 'gone'], ['gone', 'a']]), { gone: [], todo: [] }));
