// What stands where on the circuit board. The plots are the city's own, so everything is where it is there; here is which electronic part goes on each.
// Nothing here draws anything.

/** The parts for modules: what they are called, and words in the name of a district that they suit. */
export const KINDS = {
  ms1_toggle: ['toggle switch', 'auth login pass gate permission access guard'], udb05: ['buzzer', 'signal alert event alarm log monitor notice'], tvgp01: ['push button', 'api route endpoint handler request server rest'],
  pico: ['controller board', 'app main root engine kernel runtime'], byj48: ['stepper motor', 'work worker task job step pipeline process'], pb22e60l: ['cut-off button', 'cancel stop error exception fault'],
  picam3: ['camera', 'read reader parse parser scan image extract lexer'], esp32_wroom32e: ['radio module', 'llm model client http remote agent'], de550: ['panel meter', 'check valid test stat metric measure'],
  la401vn: ['number display', 'score count rank result report'], kc_rj45: ['network socket', 'reference link net web url'], hcsr04: ['echo sensor', 'search find detect probe query'],
  mpj8004_3p: ['microphone socket', 'author voice audio user people'], cr2032: ['coin cell', 'config env secret key'], rs2688: ['selector switch', 'topic select setting option choice'],
  matrix8x8: ['dot matrix', 'graph matrix grid node geometry map'], edlc1f: ['backup capacitor', 'store repo persist cache save state'], ws2812b: ['LED', 'light color colour theme style render'],
  usba5075: ['USB socket', 'import importer ingest load plugin input'], ecap_zlh_16x25: ['large capacitor', 'backup archive dump storage database db'], ss12d01g4: ['slide switch', 'migration convert transform upgrade'],
  kc_mkds3: ['screw terminal', 'interface adapter connector bridge resolver port'], abs648: ['tuning knob', 'resolution match tune parameter'], fa130: ['motor', 'build builder index run compile exec blender'],
  kc_idc10: ['ribbon socket', 'feed stream queue bus message'], kc_srd: ['relay', 'release deploy switch trigger'], kc_b3386w: ['trimmer', 'eval bench adjust'], kc_dip16: ['chip', 'tool util common lib helper shared core'],
  eds104: ['DIP switch', 'command cli script arg'], sc1602b: ['text display', 'ui page front display screen template view'],
};
const POOL = Object.keys(KINDS), hash = (text) => { let h = 5381; for (const c of text) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0; return h; };

/** What a module is to the others. With few districts, these have parts of their own as well. */
export const ROLES = { start: 'nothing else imports it', shared: 'four or more others import it', data: 'it has no functions', plain: 'one to three others import it' };
export const roleOf = (m) => (!m.fns?.length && !m.count ? 'data' : m.in.length >= 4 ? 'shared' : m.in.length ? 'plain' : 'start');
const FEW = 8;

/** The part of every module, as { id: part }. Each district has its own for as long as there are enough, and one that its name suits if that is free. */
export function partsOf({ districts, modules }) {
  const byRole = districts.length < FEW, taken = new Set(), out = {}, chosen = new Map();
  const words = (d) => `${d.id} ${d.label ?? ''}`.toLowerCase().split(/[^a-z]+/).filter(Boolean), suits = (part, d) => words(d).some((w) => KINDS[part][1].split(' ').some((k) => w === k || w === `${k}s`));
  const wants = [...districts].sort((a, b) => (a.id < b.id ? -1 : 1)).flatMap((d) => (byRole ? Object.keys(ROLES) : ['']).map((role) => ({ d, role, key: `${d.id}|${role}` })));
  const take = (want, part) => { taken.add(part); chosen.set(want.key, part); };
  for (const want of wants) { const part = POOL.find((p) => !taken.has(p) && suits(p, want.d)); if (part && (!byRole || want.role === 'start')) take(want, part); }
  for (const want of wants) {
    if (chosen.has(want.key)) continue;
    if (taken.size === POOL.length) taken.clear();
    let i = hash(want.key) % POOL.length; while (taken.has(POOL[i])) i = (i + 1) % POOL.length; take(want, POOL[i]);
  }
  for (const [id, m] of Object.entries(modules)) out[id] = chosen.get(`${m.district}|${byRole ? roleOf(m) : ''}`);
  return out;
}

/** How large a part is on a plot: { s: metres for its longest side, turned, w, d, h }. It is turned a quarter if that makes it a good deal larger. */
export function fit([x, y, z], w, d, high) {
  const straight = Math.min(w / x, d / z), aside = Math.min(w / z, d / x), turned = aside > straight * 1.15, s = Math.min(turned ? aside : straight, high / y);
  return { s, turned, w: (turned ? z : x) * s, d: (turned ? x : z) * s, h: y * s };
}

const BOARD = 1.6, LOW = 0.6;
/** How far a part is raised so that its top is as high as the building of the same module: { lift: metres, boards: how many are stacked under it }. Its own shape hides its size otherwise. */
export function raise(high, partHigh) { const lift = high - partHigh; return lift < LOW ? { lift: 0, boards: 1 } : { lift, boards: Math.max(1, Math.round(lift / BOARD)) }; }

/** What stands for a landmark. `parts` are [part, x, z, wide, deep, high] from the middle of its place, clear of whoever works there, and `solid` is what else can't be walked through, with how high it is. */
export const MARKS = {
  entrance: { name: 'USB-C socket', parts: [['usbc5077', 0, 8.5, 9, 9, 8]] },
  login: { name: 'pair of push buttons', parts: [['las216h', -10.2, 0, 5.4, 5.4, 9], ['las216h', 10.2, 0, 5.4, 5.4, 9]], solid: [[7.1, -3.1, 13.3, 3.1, 0.3], [-13.3, -3.1, -7.1, 3.1, 0.3], [13.3, -0.8, 111, 0.8, 0.9], [-111, -0.8, -13.3, 0.8, 0.9], [4.8, 3.9, 6.4, 4.9, 0.9]] },
  api: { name: 'controller board', parts: [['pico', 0, -7.4, 17, 6.8, 5]] },
  queue: { name: 'row of capacitors', parts: [-6, -2, 2, 6].map((x) => ['ecap_px_6r3x11', x, -1.2, 2.8, 2.8, 6]), solid: [[-11.6, -4.3, 11.6, 1.9, 0.95]] },
  scheduler: { name: 'rotary encoder', parts: [['re111f', 0, 0, 6.4, 6.4, 7]] },
  database: { name: 'heat sink', parts: [['hs30pc030', 0, -6.4, 10, 10, 9]] },
  service: { name: 'memory card slot', parts: [['kc_dm3at', 0, -9, 12, 12, 6]] },
};
export const OTHER = { name: 'small controller board', parts: [['xiao_rp2040', 0, -8, 12, 10, 6]] };
/** Outside services plug in at the edge of the board. */
export const PLUGS = ['kc_hdmi_a', 'usbb5075', 'dcjack18742', 'kc_xt60m'], PLUG = { z: 6.5, size: 8 };

/** Imports whose track is drawn wide, like a power rail: those of the module that most others import, if that is a good part of them. */
export function railOf(modules) {
  const [top] = Object.entries(modules).sort(([, a], [, b]) => b.in.length - a.in.length);
  return top && top[1].in.length >= Math.max(10, Object.keys(modules).length * 0.15) ? top[0] : null;
}

/** The way along the tracks from an importer to what it imports: points from one part to the other. `net` holds the tracks to one module, as the router lays them. */
export function wayAlong(net, from) {
  const first = net?.findIndex((t) => t.from === from) ?? -1; if (first < 0) return null;
  const out = [], legs = [];
  for (let k = first, x = null, z = null; k >= 0; k = net[k].joins) {
    const p = net[k].points; let at = 0;
    if (x !== null) {                                                  // where on this track the last one ended
      let near = Infinity;
      for (let i = 0; i < p.length - 2; i += 2) {
        const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], q = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz || 1))), off = Math.hypot(p[i] + dx * q - x, p[i + 1] + dz * q - z);
        if (off < near - 1e-6) { near = off; at = i / 2 + q; }
      }
    }
    legs.push({ k, at });
    for (let i = Math.ceil(at + (x === null ? 0 : 1e-6)); i < p.length / 2; i++) out.push({ x: p[2 * i], z: p[2 * i + 1] });
    x = p.at(-2); z = p.at(-1);
  }
  return { points: out, legs };
}
