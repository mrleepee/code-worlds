import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { ELDERS, ROLES, workerLook } from './looks.js';
import { EXTRAS, FRAMES, HEADS, robotOf } from './robot-plan.js';

const crew = Array.from({ length: 400 }, (_, i) => robotOf(workerLook(`module ${i}`, '#c9861a'))), body = readFileSync(new URL('./robot-body.js', import.meta.url), 'utf8');
/** The names that one table in robot-body.js can build. */
const made = (table) => [...body.match(new RegExp(`\\nconst ${table} = \\{\\n([\\s\\S]*?)\\n\\};`))[1].matchAll(/^ {2}(\w+)\(m\)/gm)].map((m) => m[1]).sort();

test('every frame, head and extra that can be chosen can be built', () => {
  assert.deepEqual(made('FRAME'), [...FRAMES].sort()); assert.deepEqual(made('HEAD'), [...HEADS].sort()); assert.deepEqual(made('EXTRA'), [...EXTRAS].sort());
  for (const r of [...crew, ...Object.values(ROLES).map(robotOf), ...Object.values(ELDERS).map(robotOf), robotOf({ role: 'claude' }), robotOf({ role: 'mule' })]) { assert.ok(FRAMES.includes(r.frame)); assert.ok(HEADS.includes(r.head)); assert.ok(r.extras.every((e) => EXTRAS.includes(e))); assert.ok(r.size > 0.7 && r.size < 1.4); assert.ok(r.number >= 0 && r.number < 100); }
});

test('each job has a build of its own, in a colour of its own', () => {
  const jobs = Object.values(ROLES).map(robotOf); assert.equal(new Set(jobs.map((r) => [r.frame, r.head, r.shell, r.trim].join())).size, jobs.length);
});

test('robots differ, wear their borough’s colour, and stay the same for the same name', () => {
  assert.deepEqual(robotOf(workerLook('a.b', '#c9861a')), robotOf(workerLook('a.b', '#c9861a')));
  for (const frame of FRAMES.slice(0, FRAMES.indexOf('mule'))) assert.ok(crew.filter((r) => r.frame === frame).length > 20, `${frame} is rare`);
  assert.ok(new Set(crew.map((r) => [r.frame, r.head, r.shell, r.arms].join())).size > 200); assert.ok(crew.every((r) => r.trim === '#c9861a' && FRAMES.indexOf(r.frame) < FRAMES.indexOf('mule') && !['dial', 'bubble', 'tin'].includes(r.head)));
});

test('those who run are one family, each with a number', () => {
  const runners = Array.from({ length: 9 }, (_, i) => robotOf({ ...ROLES.courier, ...workerLook(`runner${i}`) })); assert.ok(runners.every((r) => r.frame === 'wheel')); assert.ok(new Set(runners.map((r) => r.number)).size > 6);
});
