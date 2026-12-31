// Being in the city with others: what is told about you, where to draw them, and how they move in between. Nothing here draws anything.
// together.py passes the messages on, and together.js draws the people.
import { keyOf } from './voices.js';

const LATE = 0.45, KEEP = 12, JUMP = 90;                              // seconds the others are shown behind, moments kept, and metres a second that nobody can go

/** An invitation is the address of a meeting and its key. It may also come as a link to the city, with the invitation after the #. */
export function readInvitation(text) {
  try {
    let url = new URL(text.trim());
    const within = new URLSearchParams(url.hash.slice(1)).get('together'); if (within) url = new URL(within);
    const key = url.pathname.slice(1);
    return /^https?:$/.test(url.protocol) && !url.username && /^[\w-]{20,60}$/.test(key) ? { at: url.origin, key } : null;
  } catch { return null; }
}
export const invitation = ({ at, key }) => `${at}/${key}`;
/** The invitation as a link to this city, on the computer of whoever opens it. */
export function linkTo(meeting, city, page) { return `${page}?city=${encodeURIComponent(city)}#${new URLSearchParams({ together: invitation(meeting) })}`; }

/** What the others are told you are looking at. The names of plans and branches are left out. */
export function viewOf(change, past) { return /^(pr-\d{1,6}|merge-[0-9a-f]{12})$/.test(change ?? '') ? change : change?.startsWith('plan-') ? 'plan' : change ? 'change' : past ? 'time' : ''; }

/** Places are told from the nearest building, so people still meet when their cities differ a little. The building goes by a scrambled number. */
export class Surroundings {
  constructor(city, modules) { this.modules = modules; this.names = new Map(modules.map((m) => [m, keyOf(city, m.id)])); this.known = new Map([...this.names].map(([m, name]) => [name, m])); }
  /** Standing buildings only. A building keeps its place while it is about as near as any, so walking down a street doesn't flit between two. */
  nearest(p) {
    const out = (x0, z0, x1, z1) => Math.hypot(Math.max(0, x0 - p.x, p.x - x1), Math.max(0, z0 - p.z, p.z - z1)), far = (m) => (m.areas ? Math.min(...m.areas.map((a) => out(...a))) : out(m.x - m.w / 2, m.z - m.d / 2, m.x + m.w / 2, m.z + m.d / 2)); let best = null, near = Infinity;
    for (const m of this.modules) { if (m.absent) continue; const d = far(m); if (d < near) { near = d; best = m; } }
    if (this.last && !this.last.absent && far(this.last) < near + 2) return this.last;
    return (this.last = best);
  }
  /** Metres from the middle of the building, and up from its floor. */
  tell(m, { position: p, heading }) { return [p.x - m.x, p.y - (m.y ?? 0), p.z - m.z, Math.atan2(Math.sin(heading), Math.cos(heading))].map((v) => Math.round(v * 1000) / 1000); }
  find(m, [x, y, z, heading]) { return { x: m.x + x, y: (m.y ?? 0) + y, z: m.z + z, heading }; }
}

const fine = (at) => Array.isArray(at) && at.length === 4 && at.every((v) => Number.isFinite(v) && Math.abs(v) <= 5000);
/** Someone, as the meeting tells it, or null if it makes no sense. The meeting may be run by anyone, so nothing it says is taken on trust. */
export function heard(o) {
  if (!Number.isSafeInteger(o?.id) || typeof o.name !== 'string' || !o.name.trim() || typeof o.by !== 'string' || !Number.isFinite(o.t) || !fine(o.at) || (o.claude && !fine(o.claude))) return null;
  const text = (v) => (typeof v === 'string' ? v : '');
  return { id: o.id, name: o.name.slice(0, 30), by: o.by, t: o.t / 1000, at: o.at, claude: o.claude || null, flying: o.flying === true, asleep: o.asleep === true, away: o.away === true || o.asleep === true, thinking: o.thinking === true, view: text(o.view).slice(0, 20), commit: text(o.commit).slice(0, 40), world: /^[a-z]{1,12}$/.test(o.world) ? o.world : '', face: Number.isSafeInteger(o.face) && o.face > 0 ? o.face : 0 };
}

/** Moments of someone's walk. They arrive a few times a second and unevenly, so they are shown a little late, evenly, by the clock of whoever sent them. */
export class Walk {
  constructor() { this.moments = []; this.behind = Infinity; }
  add(t, now, at) {
    const last = this.moments.at(-1); if (last && t < last.t - 5) { this.moments = []; this.behind = Infinity; } else if (last && t <= last.t) return;
    if (now - t > this.behind + 3) this.behind = Infinity;             // their computer slept
    this.behind = Math.min(this.behind, now - t); this.moments.push({ t, at }); if (this.moments.length > KEEP) this.moments.shift();
  }
  /** Where they are to be shown, and whether they got there by a jump. */
  at(now) {
    const { moments: all } = this, t = now - this.behind - LATE; if (!all.length) return null;
    const i = all.findIndex((m) => m.t > t), a = all[i - 1], b = all[i]; if (i < 0) return all.at(-1).at; if (i === 0) return b.at;
    const far = Math.hypot(b.at.x - a.at.x, b.at.z - a.at.z); if (far > 3 && far / (b.t - a.t) > JUMP) return a.at;
    const k = (t - a.t) / (b.t - a.t), mix = (from, to) => from + (to - from) * k, turn = b.at.heading - a.at.heading;
    return { x: mix(a.at.x, b.at.x), y: mix(a.at.y, b.at.y), z: mix(a.at.z, b.at.z), heading: a.at.heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * k, up: Boolean(a.at.up || b.at.up) };
  }
}

/** What the list says about someone. */
export function noteOn(other, mine, known) {
  const [, kind, what] = other.view.match(/^(pr|merge)-(\w+)$/) ?? [], there = kind === 'pr' ? `in pull request #${what}` : kind === 'merge' ? `in the merge ${what.slice(0, 7)}` : { plan: 'in a plan of their own', change: 'in a comparison of two versions', time: 'in the timeline' }[other.view];
  const same = other.view === mine.view, long = Math.min(other.commit.length, mine.commit.length), parts = [];
  if (other.away) parts.push('away from the window');
  if (!known) parts.push('in other code, or at a unit yours doesn’t have, so you can’t see them');
  const apart = (other.world ?? '') !== (mine.world ?? ''); if (apart) parts.push(`in the ${other.world || 'city'}`);
  if (there && !(same && kind)) parts.push(there); else if (!there && mine.view && !apart) parts.push('in the city as it is');
  if (same && !['time', 'change', 'plan'].includes(mine.view) && !kind && long && other.commit.slice(0, long) !== mine.commit.slice(0, long)) parts.push(`has the city of commit ${other.commit}, yours is ${mine.commit}`);
  return parts.join('; ') || 'here with you';
}

const COLOURS = ['#146f82', '#b8143f', '#6a3fb5', '#8a5a00', '#17694a', '#a03a8c', '#2457c5', '#a8431c'];
/** Someone's colour in the list, on the map, in the chat and in the air. White can be read on each. */
export const colourOf = (id) => COLOURS[(id - 1) % COLOURS.length];
export const howFar = (metres) => (metres < 6 ? 'right here' : metres < 995 ? `${metres < 100 ? Math.round(metres) : Math.round(metres / 10) * 10} m away` : `${(metres / 1000).toFixed(1)} km away`);

/** Where a marker goes for a point as the camera projects it (x and y from -1 to 1, `behind` the camera or not): on the point, or at the edge nearest to it, with the way to point in radians. */
export function marker({ x, y, behind }, { width, height, left = 0, right = 0, top = 0, bottom = 0 }) {
  if (behind) { x = -x; y = -y; }
  const px = ((x + 1) / 2) * width, py = ((1 - y) / 2) * height, x1 = width - right, y1 = height - bottom;
  if (!behind && px >= left && px <= x1 && py >= top && py <= y1) return { x: px, y: py, turn: null };
  const cx = (left + x1) / 2, cy = (top + y1) / 2; let dx = px - cx, dy = py - cy; if (behind && Math.hypot(dx, dy) < 1) dy = 1;
  const k = Math.min(dx ? (x1 - left) / 2 / Math.abs(dx) : Infinity, dy ? (y1 - top) / 2 / Math.abs(dy) : Infinity);
  return { x: cx + dx * k, y: cy + dy * k, turn: Math.atan2(dy, dx) };
}
/** Move markers that would cover each other apart, each up or down as little as it takes, within the screen. */
export function spread(markers, wide, high, top, bottom) {
  const done = [];
  for (const m of [...markers].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const meets = (y) => done.find((d) => Math.abs(d.x - m.x) < wide && Math.abs(d.y - y) < high); let down = m.y, up = m.y, hit;
    while ((hit = meets(down))) down = hit.y + high + 0.5;       // a little more, or rounding could make them meet for ever
    while ((hit = meets(up))) up = hit.y - high - 0.5;
    m.y = down <= bottom && (down - m.y <= m.y - up || up < top) ? down : up; done.push(m);
  }
  return markers;
}
