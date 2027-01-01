// The recorded voices: which line belongs to whom, and playing it. speak.py makes the recordings from script().
import { Changes } from './changes.js';
import { JOB, nameOf } from './jobs.js';
import { ROLES, VOICES, workerLook } from './looks.js';
import { Plan } from './plans.js';

export const NARRATOR = 'bf_emma', EACH = 40, AGAIN = 3000, PATIENCE = 20;                       // reads what a lever did; mouth shapes a second
/** The name of a recording. It changes with the words, so an old recording is never played over new text. */
export function keyOf(voice, text) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of `${voice}|${text}`) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
/** The voice of someone you talk to. A visitor or a runner can be a man or a woman, so there it depends on who is standing there. */
export function voiceOf(ref, jobs, look = null) {
  if (ref.kind === 'module') return workerLook(ref.id).voice;
  if (ref.kind === 'fn') return workerLook(ref.id + nameOf(jobs.modules[ref.id].fns[ref.fn])).voice;
  if (ref.kind === 'cast') { const { role } = jobs.cast.get(ref.id); return (ROLES[role] ?? workerLook(ref.id)).voice; }
  if (ref.kind === 'guide' || (ref.kind === 'crew' && ref.id === 'worker')) return ROLES.courier.voice;
  return VOICES[look?.body.female ?? 0][0];
}
/** Every line to record: all that was written by hand, and every answer of everyone you can meet. In a pull request or a plan that includes what it changes for them.
 * `turn` is lower for what you hear sooner: 0 and 1 for what a pull request or a plan changes, 2 for how someone else begins, 3 for the rest. */
export function script(jobs) {
  const { world } = jobs, changes = world.change ? new (world.change.plan ? Plan : Changes)(world, jobs) : null, lines = new Map(), add = (voice, text, turn = 2) => { const key = keyOf(voice, text), had = lines.get(key); if (text && !(had?.turn <= turn)) lines.set(key, { voice, text, turn }); };
  const ask = (ref, voice = voiceOf(ref, jobs)) => { for (const q of changes ? changes.questions(ref, jobs.questions(ref)) : jobs.questions(ref)) { if (q === changes?.begins(ref)) add(voice, changes.ask(ref).text, ref.kind === 'module' || ref.kind === 'cast' ? 0 : 1); else add(voice, jobs.ask(ref, q).text, q === JOB && !changes ? 2 : 3); } };
  const either = (ref) => { for (const female of [0, 1]) ask(ref, voiceOf(ref, jobs, { body: { female } })); };
  for (const s of world.stories) { for (const stop of s.stops) add(ROLES.courier.voice, stop.say); ask({ kind: 'guide', id: s.id }); }
  for (const l of world.levers) { for (const text of [l.stopped, l.started, ...l.facts.map((f) => f.a)]) add(NARRATOR, text); if (world.stories.length) add(ROLES.courier.voice, l.stopped); }
  for (const c of world.cast) ask({ kind: 'cast', id: c.id });
  if (world.traffic) { ask({ kind: 'crew', id: 'worker' }); either({ kind: 'crew', id: 'visitor' }); }
  for (const id of Object.keys(world.modules)) ask({ kind: 'module', id });
  for (const [id, m] of Object.entries(world.modules)) for (const to of changes ? changes.out(id) : m.out) either({ kind: 'run', from: id, to });
  for (const { from, to, status } of world.change?.routes ?? []) if (status === 'gone') ask({ kind: 'run', from, to });   // nobody runs there any more, but the panel can still be asked
  for (const id of Object.keys(world.modules)) for (const { i } of jobs.front(id)) ask({ kind: 'fn', id, fn: i });
  return [...lines].map(([key, line]) => ({ key, ...line }));
}

/** One voice at a time. shape() is the sound being made now, so the mouth can follow it. */
export class Voices {
  constructor(home) { this.home = home; this.on = true; this.busy = false; this.ended = false; this.lines = null; this.old = null; this.audio = null; this.waiting = null; }
  async load() {
    const [r, old] = await Promise.all(['voices', 'elders'].map((name) => fetch(`${this.home}/${name}/index.json`).catch(() => null)));
    if (!r?.ok && !old?.ok) return false;                             // a city without recordings is only silent
    this.lines = r?.ok ? await r.json() : {}; this.old = old?.ok ? await old.json() : null;       // the elders are recorded on their own, by recite.py
    this.audio = new Audio(); this.audio.preload = 'auto';
    this.audio.onended = () => { this.busy = false; this.ended = true; }; this.audio.onerror = () => { this.busy = false; };
    return true;
  }
  /** Start a line. False if there is no recording of it. With `late`, look again for a while, because it may be being made, and call that if it starts. */
  say(voice, text, late = null) {
    this.stop(); this.ended = false;                                  // true once it has been heard to its end
    const key = this.lines && this.on && voice ? keyOf(voice, text) : null, marks = key && (this.lines[key] ?? this.old?.[key]);
    if (!marks) { if (key && late) this._wait(voice, text, late); return false; }
    this.marks = []; for (const [, sound, n] of marks.matchAll(/(\D)(\d*)/g)) for (let i = 0; i < Number(n || 1); i++) this.marks.push(sound);
    this.busy = true; this.audio.src = `${this.home}/${this.lines[key] ? 'voices' : 'elders'}/${key}.m4a`; this._play();
    return true;
  }
  _play() { this.audio.play().catch((e) => { if (e.name !== 'AbortError') this.busy = false; }); }
  async _wait(voice, text, late) {
    const mine = this.waiting = {};
    for (let n = 0; n < PATIENCE && this.waiting === mine; n++) {
      const now = await fetch(`${this.home}/voices/index.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (now) this.lines = now;
      if (this.waiting !== mine) return;
      if (this.lines[keyOf(voice, text)]) { if (this.say(voice, text)) late(); return; }
      await new Promise((done) => { setTimeout(done, AGAIN); });
    }
    if (this.waiting === mine) this.waiting = null;
  }
  stop() { this.waiting = null; if (!this.busy) return; this.busy = false; this.audio.pause(); }
  hold(on) { if (!this.busy) return; if (on) this.audio.pause(); else this._play(); }
  shape() { return this.busy ? (this.audio.paused ? '-' : this.marks[Math.floor(this.audio.currentTime * EACH)] ?? '-') : null; }
}
