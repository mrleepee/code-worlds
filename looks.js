// Who looks and sounds like what. Nothing here draws anything, so the page and the recording use the same list.
const COAT = ['#2f5fae', '#2b8aa0', '#5a6fb0', '#3d4f78', '#7d8fb3', '#23697d'], UNDER_HAT = 1.712;
// Clothes: each piece that tailor.py cut, with its colour and its fabric. These put together what goes together.
const BLACK = '#1b1d24', TAN = '#6b4226', SOLE = '#14161c', STEEL = '#b9c3d1', NAVY = '#1d2740';
const shoes = (color = BLACK, sole = SOLE, fabric = 'leather') => ({ shoes: [color, fabric], soles: [sole, 'plastic'] });
const slacks = (color, fabric = 'wool', belt = TAN) => ({ slacks: [color, fabric], belt: [belt, 'leather'], buckle: [STEEL, 'metal'] });
const shirt = (color) => ({ tucked: [color, 'cotton'], collar: [color, 'cotton'], cuffs: [color, 'cotton'] });
const jacket = (color, fabric = 'wool') => ({ jacket: [color, fabric], lapels: [color, fabric], nape: [color, fabric], flaps: [color, fabric] });
const jumper = (color, neck = 'crew') => ({ coat: [color, 'knit'], [neck]: [color, 'rib'], cuffs: [color, 'rib'], welt: [color, 'rib'] });
const hoodie = (color) => ({ coat: [color, 'cotton', 'hoodie'], pouch: [color, 'cotton'], roll: [color, 'cotton'], cuffs: [color, 'rib'], welt: [color, 'rib'] });
const trousers = (color, fabric = 'denim') => ({ trousers: [color, fabric] });

export const ROLES = {
  you: { wear: { ...hoodie('#eef1f6'), harness: ['#1b2333', 'cotton'], ...trousers('#2c4f86'), ...shoes('#f0f2f5', '#ff2e5f', 'cotton') },
    parts: ['you__kit'], coat: '#f3f6fc', trousers: '#2f5fae', skin: '#d6a184', hair: ['short'], tint: '#2b1d15', iris: '#5b3a22', body: { asian: 0.4, thin: 0.3 } },
  courier: { wear: { ...shirt('#8fb4e3'), tie: ['#16264a', 'wool'], pocket: ['#8fb4e3', 'cotton'], ...slacks(NAVY), ...shoes() },
    voice: 'bm_george', parts: ['courier__kit'], coat: '#0a377d', trousers: '#26324a', skin: '#8f5f42', hair: ['crop'], tint: '#16110f', iris: '#3a2114', body: { african: 0.8, thin: 0.5, fullLips: 0.2 }, hat: UNDER_HAT, stubble: 0.5 },
  harbour: { wear: { ...jumper('#c9b892', 'roll'), jacket: ['#1c2b45', 'wool'], lapels: ['#1c2b45', 'wool'], nape: ['#1c2b45', 'wool'], ...trousers('#26344f'), ...shoes(TAN, '#2a1d14') },
    voice: 'bm_lewis', parts: ['harbour__kit'], coat: '#1d4d6b', trousers: '#16264a', skin: '#dba488', hair: ['short', 'beard', 'moustache'], tint: '#c9c6c0', iris: '#4f7590', body: { old: 0.75, fat: 0.35, wideNose: 0.5 }, hat: UNDER_HAT },
  gate: { wear: { coat: ['#0f3a7c', 'wool', ''], stand: ['#b3213f', 'wool'], cuffs: ['#b3213f', 'wool'], welt: ['#b3213f', 'wool'], pocket: ['#0d3067', 'wool'], girdle: [BLACK, 'leather'], clasp: ['#d8b04a', 'metal'], ...trousers('#1c2438', 'wool'), ...shoes() },
    voice: 'am_fenrir', parts: ['gate__kit'], coat: '#0a377d', trousers: '#26324a', skin: '#6b432c', hair: ['crop'], tint: '#120e0d', iris: '#2c1910', body: { african: 1, square: 0.6, old: 0.15 }, hat: UNDER_HAT, stubble: 0.6 },
  desk: { wear: { ...shirt('#46b7cb'), bib: ['#f3efe4', 'cotton'], straps: ['#f3efe4', 'cotton'], apron: ['#f3efe4', 'cotton'], ...slacks('#2b3550'), ...shoes(TAN, '#2a1d14') },
    voice: 'bf_isabella', parts: ['desk__kit'], coat: '#46c3d7', trousers: '#26324a', skin: '#ecc0a6', hair: ['bun'], tint: '#8a3f1f', iris: '#5d7f4e', body: { female: 1, round: 0.3, bigEyes: 0.4 } },
  sorting: { wear: { ...shirt('#eef1f6'), garters: ['#b3213f', 'rib'], waistcoat: ['#23406f', 'wool'], tie: ['#b3213f', 'wool'], ...slacks('#2c3a57'), ...shoes() },
    voice: 'bm_fable', parts: ['sorting__kit'], coat: '#f3f6fc', trousers: '#0a377d', skin: '#d3a083', hair: ['short', 'moustache'], tint: '#77736f', iris: '#5b4a35', body: { old: 0.6, longNose: 0.5, thin: 0.6 }, hat: UNDER_HAT, stubble: 0.3 },
  clock: { wear: { ...shirt('#eef1f6'), waistcoat: ['#8c2f45', 'wool'], tie: ['#1b1d24', 'wool'], ...jacket('#2c3550'), ...slacks('#22242e'), ...shoes() },
    voice: 'bm_daniel', parts: ['clock__kit'], coat: '#3d4f78', trousers: '#111827', skin: '#e6b79c', hair: ['short'], tint: '#a5a19c', iris: '#60727c', body: { old: 0.85, hump: 0.6, thin: 0.4 }, hat: UNDER_HAT },
  records: { wear: { ...shirt('#f0e6d8'), waistcoat: ['#4f66b0', 'knit', 'waistcoat'], ...slacks('#33394d'), ...shoes(TAN, '#2a1d14') },
    voice: 'af_heart', parts: [], glasses: true, coat: '#5a6fb0', trousers: '#26324a', skin: '#74492f', hair: ['bun'], tint: '#17110f', iris: '#2e1a10', body: { female: 1, african: 0.9, wideMouth: 0.2 } },
  archive: { wear: { ...jumper('#27457f', 'roll'), girdle: ['#7a4c2c', 'leather'], clasp: ['#d8b04a', 'metal'], robe: ['#27457f', 'wool'], ...trousers('#1c2438', 'wool'), ...shoes() },
    voice: 'bf_lily', parts: ['robe__kit'], glasses: true, coat: '#0a377d', trousers: '#0a377d', skin: '#e3b594', hair: ['bun'], tint: '#a19d99', iris: '#4a3526', body: { female: 1, asian: 0.6, old: 0.8 } },
  foreman: { wear: { ...shirt('#4a75b8'), waistcoat: ['#ff6a1f', 'hivis', ''], ...slacks('#34507f', 'denim'), ...shoes('#b9803f', '#3a2a1c') },
    voice: 'am_michael', parts: ['foreman__kit'], coat: '#2f5fae', trousers: '#26324a', skin: '#ab7552', hair: ['short'], tint: '#1c1512', iris: '#3b2416', body: { asian: 0.35, african: 0.35, square: 0.4, fat: 0.25 }, hat: UNDER_HAT, stubble: 0.8 },
};
for (const [role, look] of Object.entries(ROLES)) look.role = role;
/** Elders sit in their own clothes, which blender/elder.py let fall on them. Each has a head of its own in that file, named in `body`. */
export const ELDERS = {
  elder: { role: 'elder', wear: { coat: ['#8b7f6c', 'cotton', ''], trousers: ['#3a342c', 'wool'], shoes: ['#3b2a1c', 'leather'] }, parts: ['elder__kit'], kit: { gown: '#6a5f4e', sleeve: '#6a5f4e', cloak: '#3c4a4f', hood: '#3c4a4f', rope: '#a58a55' },
    coat: '#8b7f6c', skin: '#c99a7c', hair: ['fringe', 'flowing', 'drooping', 'bushy'], tint: '#dedad2', iris: '#7d97a6', body: { elder: 1 }, age: 1, bald: true, tall: 1 },
  grandfather: { role: 'grandfather', wear: { coat: ['#b9a78c', 'cotton', ''], trousers: ['#33261f', 'wool'], shoes: ['#2c1f16', 'leather'] }, parts: ['elder__kit'], kit: { gown: '#3f3a4a', sleeve: '#3f3a4a', cloak: '#8a4f2d', hood: '#8a4f2d', rope: '#c9a24e' },
    coat: '#b9a78c', skin: '#7a4d34', hair: ['crop', 'beard', 'moustache', 'bushy'], tint: '#d8d4cd', iris: '#4a3320', body: { grandmother: 1 }, age: 1, tall: 0.97 },
  grandmother: { role: 'grandmother', wear: { coat: ['#b9a78c', 'cotton', ''], trousers: ['#33261f', 'wool'], shoes: ['#2c1f16', 'leather'] }, parts: ['elder__kit'], kit: { gown: '#4a4632', sleeve: '#4a4632', cloak: '#5b3f5e', hood: '#5b3f5e', rope: '#c9a24e' },
    coat: '#b9a78c', skin: '#7a4d34', hair: ['bun'], tint: '#d8d4cd', iris: '#4a3320', body: { grandmother: 1 }, woman: 0.45, age: 1, tall: 0.97 },
};
export const VOICES = [['bm_george', 'am_michael', 'bm_fable', 'am_fenrir', 'am_puck'], ['bf_emma', 'af_heart', 'bf_isabella', 'af_bella']];   // men, women. speak.py says how each of them sounds
const LANDS = [                                                     // skin, hair and eyes that go with each mix
  { mix: {}, skin: ['#ecc2a8', '#dfb094', '#d3a083'], tint: ['#3a2618', '#7a5230', '#a87c48', '#8a3f1f', '#1f1713'], iris: ['#4f7590', '#5d7f4e', '#5b3a22'] },
  { mix: { african: 0.95 }, skin: ['#8f5f42', '#74492f', '#5a3724'], tint: ['#120e0d', '#1d1512'], iris: ['#2c1910', '#3a2114'] },
  { mix: { asian: 0.95 }, skin: ['#e8c09c', '#d9aa84'], tint: ['#141011', '#231915'], iris: ['#2e1c12', '#3f2718'] },
  { mix: { asian: 0.45, african: 0.2 }, skin: ['#b98058', '#a26b47'], tint: ['#15100e', '#241812'], iris: ['#33200f', '#4a2f1a'] },
];
const DENIM = ['#2c4f86', '#223a63', '#3f5f8c', '#31363f'], CLOTH = ['#26324a', '#3a3f4b', '#6f6250', '#4b5568', '#8a7a5f'], SHIRTS = ['#eef1f6', '#cfe0f4', '#f0e6d8', '#dfe7dc', '#f2d9d6'], TIES = ['#8c2f45', '#1d2740', '#2f6b57', '#b07b2c'];
/** Dyed cloth is never as bright as paint. */
const dyed = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), grey = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; return `#${c.map((v) => Math.round((v * 0.76 + grey * 0.24) * 0.93).toString(16).padStart(2, '0')).join('')}`; };
/** Something to work in, with the coat's colour on whichever piece shows most. */
function workwear(bright, pick, next) {
  const coat = dyed(bright);
  const light = pick(SHIRTS), feet = pick([shoes(), shoes(TAN, '#2a1d14'), shoes('#eef0f3', '#d9dde3', 'cotton'), shoes('#4a3323', '#1c130d')]), jeans = trousers(pick(DENIM)), smart = slacks(pick(CLOTH), 'wool', pick([BLACK, TAN])), tie = next() < 0.5 ? { tie: [pick(TIES), 'wool'] } : {};
  return { ...pick([
    () => ({ ...hoodie(coat), ...jeans }), () => ({ ...jumper(coat), ...pick([jeans, trousers(pick(CLOTH), 'wool')]) }), () => ({ ...jumper(coat, 'roll'), ...jeans }),
    () => ({ ...shirt(light), waistcoat: [coat, 'wool'], ...tie, ...smart }), () => ({ ...shirt(light), ...jacket(coat), ...tie, ...smart }), () => ({ ...shirt(light), ...jacket(coat), ...smart }),
    () => ({ ...shirt(coat), pocket: [coat, 'cotton'], ...smart }), () => ({ ...shirt(coat), pocket: [coat, 'cotton'], ...slacks(pick(DENIM), 'denim') }),
  ])(), ...feet };
}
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
  const look = { name, parts: [], glasses: next() < 0.2, coat: [pick(COAT), coat].findLast(Boolean), trousers: '#26324a', skin: pick(land.skin), tint: old > 0.6 ? pick(['#a19d99', '#77736f', '#c9c6c0']) : pick(land.tint), iris: pick(land.iris), hair, body, stubble: female ? 0 : next() * 0.8, voice: VOICES[female][h % VOICES[female].length], tall: 0.95 + 0.07 * next() - 0.03 * female };
  return { ...look, wear: workwear(look.coat, pick, next) };
}
