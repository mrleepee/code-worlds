// Who looks and sounds like what. Nothing here draws anything, so the page and the recording use the same list.
const COAT = ['#2f5fae', '#2b8aa0', '#5a6fb0', '#3d4f78', '#7d8fb3', '#23697d'], UNDER_HAT = 1.712;
export const ROLES = {
  you: { parts: ['you__kit'], coat: '#f3f6fc', trousers: '#2f5fae', skin: '#d6a184', hair: ['short'], tint: '#2b1d15', iris: '#5b3a22', body: { asian: 0.4, thin: 0.3 } },
  courier: { voice: 'bm_george', parts: ['courier__kit'], coat: '#0a377d', trousers: '#26324a', skin: '#8f5f42', hair: ['crop'], tint: '#16110f', iris: '#3a2114', body: { african: 0.8, thin: 0.5, fullLips: 0.2 }, hat: UNDER_HAT, stubble: 0.5 },
  harbour: { voice: 'bm_lewis', parts: ['harbour__kit'], coat: '#1d4d6b', trousers: '#16264a', skin: '#dba488', hair: ['short', 'beard', 'moustache'], tint: '#c9c6c0', iris: '#4f7590', body: { old: 0.75, fat: 0.35, wideNose: 0.5 }, hat: UNDER_HAT },
  gate: { voice: 'am_fenrir', parts: ['gate__kit'], coat: '#0a377d', trousers: '#26324a', skin: '#6b432c', hair: ['crop'], tint: '#120e0d', iris: '#2c1910', body: { african: 1, square: 0.6, old: 0.15 }, hat: UNDER_HAT, stubble: 0.6 },
  desk: { voice: 'bf_isabella', parts: ['desk__kit'], coat: '#46c3d7', trousers: '#26324a', skin: '#ecc0a6', hair: ['bun'], tint: '#8a3f1f', iris: '#5d7f4e', body: { female: 1, round: 0.3, bigEyes: 0.4 } },
  sorting: { voice: 'bm_fable', parts: ['sorting__kit'], coat: '#f3f6fc', trousers: '#0a377d', skin: '#d3a083', hair: ['short', 'moustache'], tint: '#77736f', iris: '#5b4a35', body: { old: 0.6, longNose: 0.5, thin: 0.6 }, hat: UNDER_HAT, stubble: 0.3 },
  clock: { voice: 'bm_daniel', parts: ['clock__kit'], coat: '#3d4f78', trousers: '#111827', skin: '#e6b79c', hair: ['short'], tint: '#a5a19c', iris: '#60727c', body: { old: 0.85, hump: 0.6, thin: 0.4 }, hat: UNDER_HAT },
  records: { voice: 'af_heart', parts: [], glasses: true, coat: '#5a6fb0', trousers: '#26324a', skin: '#74492f', hair: ['bun'], tint: '#17110f', iris: '#2e1a10', body: { female: 1, african: 0.9, wideMouth: 0.2 } },
  archive: { voice: 'bf_lily', parts: ['robe__kit'], glasses: true, coat: '#0a377d', trousers: '#0a377d', skin: '#e3b594', hair: ['bun'], tint: '#a19d99', iris: '#4a3526', body: { female: 1, asian: 0.6, old: 0.8 } },
  foreman: { voice: 'am_michael', parts: ['foreman__kit'], coat: '#2f5fae', trousers: '#26324a', skin: '#ab7552', hair: ['short'], tint: '#1c1512', iris: '#3b2416', body: { asian: 0.35, african: 0.35, square: 0.4, fat: 0.25 }, hat: UNDER_HAT, stubble: 0.8 },
};
export const VOICES = [['bm_george', 'am_michael', 'bm_fable', 'am_fenrir', 'am_puck'], ['bf_emma', 'af_heart', 'bf_isabella', 'af_bella']];   // men, women. speak.py says how each of them sounds
const LANDS = [                                                     // skin, hair and eyes that go with each mix
  { mix: {}, skin: ['#ecc2a8', '#dfb094', '#d3a083'], tint: ['#3a2618', '#7a5230', '#a87c48', '#8a3f1f', '#1f1713'], iris: ['#4f7590', '#5d7f4e', '#5b3a22'] },
  { mix: { african: 0.95 }, skin: ['#8f5f42', '#74492f', '#5a3724'], tint: ['#120e0d', '#1d1512'], iris: ['#2c1910', '#3a2114'] },
  { mix: { asian: 0.95 }, skin: ['#e8c09c', '#d9aa84'], tint: ['#141011', '#231915'], iris: ['#2e1c12', '#3f2718'] },
  { mix: { asian: 0.45, african: 0.2 }, skin: ['#b98058', '#a26b47'], tint: ['#15100e', '#241812'], iris: ['#33200f', '#4a2f1a'] },
];
/** A worker of a workshop, always the same one for the same name. The coat can be the colour of their borough. */
export function workerLook(name, coat = null) {
  let h = 7;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const next = () => { h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return h / 4294967296; }, pick = (list) => list[Math.floor(next() * list.length)];
  next();
  const land = pick(LANDS), female = next() < 0.5 ? 1 : 0, old = next() < 0.3 ? 0.4 + 0.6 * next() : 0.25 * next(), curly = Boolean(land.mix.african > 0.5);
  const hair = female ? [pick(curly ? ['curls', 'bun', 'curls'] : ['bob', 'long', 'bun', 'swept'])] : [pick(curly ? ['crop', 'crop', 'curls'] : ['short', 'swept', 'crop', 'short'])];
  if (!female && next() < 0.22) hair.push('beard', 'moustache');
  const body = { ...land.mix, female, old };
  for (const f of ['fat', 'thin', 'square', 'round', 'wideNose', 'longNose', 'hump', 'snub', 'wideMouth', 'fullLips', 'bigEyes']) if (next() < 0.35) body[f] = 0.15 + 0.55 * next();
  return { parts: [], glasses: next() < 0.2, coat: [pick(COAT), coat].findLast(Boolean), trousers: '#26324a', skin: pick(land.skin), tint: old > 0.6 ? pick(['#a19d99', '#77736f', '#c9c6c0']) : pick(land.tint), iris: pick(land.iris), hair, body, stubble: female ? 0 : next() * 0.8, voice: VOICES[female][h % VOICES[female].length], tall: 0.95 + 0.07 * next() - 0.03 * female };
}
