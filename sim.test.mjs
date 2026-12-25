// node --test sim.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { Sim } from './sim.js';

const run = (sim, seconds) => { for (let i = 0; i < seconds * 30; i++) { sim.step(1 / 30); const t = sim.tally; assert.equal(t.working, sim.jobs.filter(Boolean).length); assert.equal(t.waiting, sim.queue.length); } return sim.tally; };
// The engine on its own, with a made-up project: no queue, no login, no clock, no workers.
const plain = { item: 'Order', roles: { front: 'web', store: 'db' }, rules: { workers: 3 }, storeDown: { arriving: null },
  arrive: [{ needs: 'model', end: 'away', why: 'was refused' }], steps: [{ at: 0.5, needs: 'mail', gap: 'no receipt sent' }] };
const small = () => { const s = new Sim(['web', 'db', 'model', 'mail'], plain); run(s, 40); return s; };
test('without a queue, work goes straight through', () => { const t = run(small(), 300); assert.ok(t.done > 25); assert.equal(t.gaps + t.failed + t.stuck + t.away, 0); });
test('without workers, stopping the front cuts work off for good', () => {
  const s = small(); while (!s.jobs[0]) s.step(1 / 30);
  const p = s.jobs[0]; s.set('web', false); assert.equal(p.state, 'stuck'); s.set('web', true); run(s, 200); assert.equal(p.state, 'stuck');
  s.reprocess(); run(s, 60); assert.equal(p.state, 'done');
});
test('each project says what a missing database, step or arrival check does', () => {
  let s = small(); s.set('db', false); assert.ok(run(s, 60).failed >= 5); assert.equal(s.tally.away, 0);
  s = small(); s.set('mail', false); assert.ok(run(s, 60).gaps >= 4);
  s = small(); s.set('model', false); assert.ok(run(s, 60).away >= 4);
});
test('a project with no traffic stays quiet', () => { const s = new Sim(['web']); s.set('web', false); assert.equal(run(s, 60).arriving, 0); assert.equal(s.canReprocess, false); });
test('something needed all the way leaves one gap, not one for every frame', () => {
  const s = new Sim(['web', 'db', 'model', 'mail'], { ...plain, steps: [{ until: 0.9, needs: 'mail', gap: 'no receipt sent' }] }); run(s, 40); while (!s.jobs[0]) s.step(1 / 30);
  const p = s.jobs[0]; s.set('mail', false); run(s, 3); s.set('mail', true); run(s, 15); assert.deepEqual([p.state, p.gaps], ['gaps', ['no receipt sent']]);
});

// A made-up project whose workers take from a queue.
const print = { item: 'Print', roles: { front: 'web', store: 'db', queue: 'queue', workers: 'press' }, storeDown: { arriving: null } };
const printing = (more) => { const s = new Sim(['web', 'db', 'queue', 'press'], { ...print, ...more }); run(s, 60); return s; };
test('with a queue and everything running, all work finishes', () => { const t = run(printing(), 600); assert.ok(t.done > 50); assert.equal(t.gaps + t.failed + t.forgotten + t.away + t.stuck, 0); });
test('no workers: the queue grows, loses nothing and drains again', () => {
  const s = printing(); s.set('press', false); const t = run(s, 100); assert.ok(t.waiting >= 10); assert.equal(t.forgotten + t.failed + t.away, 0);
  s.set('press', true); assert.ok(run(s, 400).waiting < t.waiting);
});
test('a queue held in memory is lost with the program that owns it', () => {
  const s = new Sim(['program', 'db'], { item: 'Batch', roles: { front: 'program', store: 'db' }, queueInMemory: true, storeDown: { arriving: null } }); run(s, 60);
  s.queue.push(...[1, 2].map((id) => { const p = { id: `x${id}`, state: 'waiting', born: 0 }; s.papers.push(p); return p; }));
  s.set('program', false); assert.equal(s.queue.length, 0); assert.equal(s.tally.forgotten, 2);
});
