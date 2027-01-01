// Which robot somebody is on the circuit board, where nobody is a person. Nothing here draws anything: robot-body.js builds what this describes.
// A robot is a frame that gets it about, a head, arms, colours and a few things bolted on. The same name always gives the same robot.

/** How each frame gets about. The first eight are for anyone, the mule only carries the queue, and the last two are as robots were on television around 1960: only elders are that old. */
export const FRAMES = ['barrel', 'wheel', 'crate', 'probe', 'tracks', 'stick', 'spider', 'bell', 'mule', 'boiler', 'tinman'];
export const HEADS = ['dome', 'saucer', 'visor', 'twin', 'lens', 'turret', 'dial', 'bubble', 'tin'];
export const EXTRAS = ['whip', 'dish', 'pack', 'satchel', 'beacon', 'lamp', 'plates', 'pipes'];
const SHELLS = ['#d8d4c8', '#c4beb0', '#8b939c', '#b39b73', '#59626d', '#8e967f', '#e2dfd6', '#7d6350', '#a9b3ba'], AMBER = '#ffb347', ICE = '#9fe8ff';

// The jobs that every project can have, each with a build that suits it.
const JOBS = {
  you: { frame: 'stick', head: 'visor', shell: '#e6e3da', trim: '#ff2e5f', light: ICE, arms: 2, extras: ['whip', 'pack'], number: 1 },
  claude: { frame: 'probe', head: 'visor', shell: '#efe9df', trim: '#d97757', light: '#ffd9b8', arms: 2, extras: ['whip'], number: 5, size: 0.8 },
  courier: { frame: 'wheel', head: 'twin', shell: '#d8d4c8', trim: '#2f7fe0', light: ICE, arms: 2, extras: ['satchel', 'whip'] },
  harbour: { frame: 'bell', head: 'lens', shell: '#b9b2a0', trim: '#1d6f8f', light: AMBER, arms: 2, extras: ['beacon', 'plates'], number: 12 },
  gate: { frame: 'tracks', head: 'turret', shell: '#59626d', trim: '#c22c46', light: '#ff6a5a', arms: 2, extras: ['plates', 'lamp', 'whip'], number: 77, size: 1.25 },
  desk: { frame: 'bell', head: 'saucer', shell: '#e2dfd6', trim: '#35b6cb', light: ICE, arms: 4, extras: ['dish'], number: 4 },
  sorting: { frame: 'spider', head: 'twin', shell: '#c4beb0', trim: '#c22c46', light: AMBER, arms: 2, extras: ['lamp'], number: 32, size: 1.3 },
  clock: { frame: 'barrel', head: 'dial', shell: '#a88a52', trim: '#5b2f3c', light: '#ffe2a0', arms: 1, extras: ['pipes'], number: 60, size: 1.1 },
  records: { frame: 'crate', head: 'visor', shell: '#8b939c', trim: '#5b79d6', light: '#a8c4ff', arms: 2, extras: ['pipes', 'lamp'], number: 8 },
  archive: { frame: 'stick', head: 'dome', shell: '#9c7b4a', trim: '#27457f', light: '#ffd27a', arms: 2, extras: ['plates', 'pipes'], number: 0, size: 1.08 },
  foreman: { frame: 'tracks', head: 'lens', shell: '#d7a23a', trim: '#2b3038', light: AMBER, arms: 2, extras: ['beacon', 'lamp', 'pipes'], number: 21, size: 1.1 },
  elder: { frame: 'boiler', head: 'bubble', shell: '#8d979c', trim: '#a8432f', light: '#ffb347', arms: 2, extras: [], number: 1, size: 1.3 },
  grandfather: { frame: 'tinman', head: 'tin', shell: '#7f9a94', trim: '#c9963a', light: '#ffd27a', arms: 2, extras: [], number: 2, size: 1.24 },
  grandmother: { frame: 'boiler', head: 'tin', shell: '#b59a7a', trim: '#4f6f8c', light: '#9fe8ff', arms: 2, extras: [], number: 3, size: 1.2 },
  mule: { frame: 'mule', head: 'lens', shell: '#b39b73', trim: '#7a5330', light: AMBER, arms: 0, extras: ['whip'], number: 48 },
};
// Heads that suit a frame. A dial is only for who keeps the time.
const SUITS = { barrel: ['turret', 'saucer', 'lens', 'twin'], wheel: ['twin', 'dome', 'visor', 'lens'], crate: ['turret', 'twin', 'visor', 'lens'], probe: ['dome', 'lens', 'visor', 'saucer'], tracks: ['twin', 'lens', 'turret', 'visor'], stick: ['saucer', 'visor', 'dome', 'lens'], spider: ['dome', 'turret', 'twin', 'saucer'], bell: ['dome', 'saucer', 'visor', 'twin'] };
const ARMS = { barrel: [0, 1], wheel: [2], crate: [0, 2], probe: [2, 3], tracks: [1, 2], stick: [2], spider: [0, 2], bell: [2, 2, 4] };

const hashed = (text) => { let h = 7; for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
/** Numbers from 0 to 1 that always come in the same order for the same start. */
export function dice(seed) { let h = seed >>> 0; const next = () => { h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return h / 4294967296; }; next(); return next; }

/** The robot for a look from looks.js: one of the jobs above, or one made up from the name, trimmed in the borough's colour. */
export function robotOf({ role = null, name = '', coat = '#2f7fe0' } = {}) {
  const job = JOBS[role], seed = hashed(`${role ?? ''} ${name}`), next = dice(seed), pick = (list) => list[Math.floor(next() * list.length)];
  const frame = job?.frame ?? FRAMES[Math.floor(next() * FRAMES.indexOf('mule'))], shell = pick(SHELLS), head = pick(SUITS[frame] ?? HEADS), arms = pick(ARMS[frame] ?? [0]), size = 0.86 + 0.26 * next(), number = Math.floor(next() * 100);
  const spare = [...EXTRAS].filter((e) => e !== 'satchel' && e !== 'beacon'), extras = []; for (let n = 1 + Math.floor(next() * 3); n > 0; n--) extras.push(...spare.splice(Math.floor(next() * spare.length), 1));
  const plan = { frame, head, shell, trim: coat, light: null, arms, size, number, extras, two: next() < 0.45, ...job };
  if (role === 'courier' && name) Object.assign(plan, { shell, number, size: 0.9 + 0.15 * next() });                   // those who run are a family, but no two are the same
  return { ...plan, size: plan.size ?? 1, seed };
}
