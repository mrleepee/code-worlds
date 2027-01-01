import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { ROLES, workerLook } from './looks.js';

const file = readFileSync(new URL('./assets/people.glb', import.meta.url)), names = new Set(JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12))).meshes.map((m) => m.name));
const list = (name) => [...readFileSync(new URL('./faces.js', import.meta.url), 'utf8').match(new RegExp(`export const ${name} = \\[(.*?)\\]`))[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
const fabrics = list('FABRICS'), drawn = list('DRAWN'), crew = Array.from({ length: 300 }, (_, i) => workerLook(`worker ${i}`, '#c9861a'));

test('every outfit is made of pieces that were cut, in a fabric that can be drawn', () => {
  for (const [who, look] of [...Object.entries(ROLES), ...crew.map((l, i) => [`worker ${i}`, l])]) for (const [piece, [color, fabric, on = '']] of Object.entries(look.wear)) {
    assert.ok(names.has(piece), `${who} wears ${piece}`); assert.match(color, /^#[0-9a-f]{6}$/, `${who}: ${piece}`); assert.ok(fabrics.includes(fabric), `${who}: ${fabric}`); assert.ok(drawn.includes(on), `${who}: ${on}`);
  }
});

test('everybody has something on top, something on their legs, and shoes', () => {
  for (const { wear } of [...Object.values(ROLES), ...crew]) { assert.ok(wear.coat || wear.tucked); assert.ok(wear.trousers || wear.slacks); assert.ok(wear.shoes && wear.soles); assert.ok(!(wear.tucked && wear.trousers), 'a shirt tucked in leaves a gap above plain trousers'); }
});

test('workers differ, and the same one always looks the same', () => {
  assert.deepEqual(workerLook('a.b', '#c9861a'), workerLook('a.b', '#c9861a'));
  assert.ok(new Set(crew.map((l) => Object.keys(l.wear).sort().join())).size >= 7);
});
