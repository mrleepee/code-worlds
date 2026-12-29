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
    const far = (m) => Math.hypot(Math.max(0, Math.abs(p.x - m.x) - m.w / 2), Math.max(0, Math.abs(p.z - m.z) - m.d / 2)); let best = null, near = Infinity;
    for (const m of this.modules) { if (m.absent) continue; const d = far(m); if (d < near) { near = d; best = m; } }
    if (this.last && !this.last.absent && far(this.last) < near + 2) return this.last;
    return (this.last = best);
  }
  tell(m, { position: p, heading }) { return [p.x - m.x, p.y, p.z - m.z, Math.atan2(Math.sin(heading), Math.cos(heading))].map((v) => Math.round(v * 1000) / 1000); }
  find(m, [x, y, z, heading]) { return { x: m.x + x, y, z: m.z + z, heading }; }
}

const fine = (at) => Array.isArray(at) && at.length === 4 && at.every((v) => Number.isFinite(v) && Math.abs(v) <= 5000);
/** Someone, as the meeting tells it, or null if it makes no sense. The meeting may be run by anyone, so nothing it says is taken on trust. */
export function heard(o) {
  if (!Number.isSafeInteger(o?.id) || typeof o.name !== 'string' || !o.name.trim() || typeof o.by !== 'string' || !Number.isFinite(o.t) || !fine(o.at) || (o.claude && !fine(o.claude))) return null;
  const text = (v) => (typeof v === 'string' ? v : '');
  return { id: o.id, name: o.name.slice(0, 30), by: o.by, t: o.t / 1000, at: o.at, claude: o.claude || null, flying: o.flying === true, asleep: o.asleep === true, thinking: o.thinking === true, view: text(o.view).slice(0, 20), commit: text(o.commit).slice(0, 40) };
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
    return { x: mix(a.at.x, b.at.x), y: mix(a.at.y, b.at.y), z: mix(a.at.z, b.at.z), heading: a.at.heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * k };
  }
}

/** What the list says about someone. */
export function noteOn(other, mine, known) {
  const [, kind, what] = other.view.match(/^(pr|merge)-(\w+)$/) ?? [], there = kind === 'pr' ? `in pull request #${what}` : kind === 'merge' ? `in the merge ${what.slice(0, 7)}` : { plan: 'in a plan of their own', change: 'in a comparison of two versions', time: 'in the timeline' }[other.view];
  const same = other.view === mine.view, long = Math.min(other.commit.length, mine.commit.length), parts = [];
  if (other.asleep) parts.push('has the window hidden');
  if (!known) parts.push('in another city, or at a building yours doesn’t have, so you can’t see them');
  if (there && !(same && kind)) parts.push(there); else if (!there && mine.view) parts.push('in the city as it is');
  if (same && !['time', 'change', 'plan'].includes(mine.view) && !kind && long && other.commit.slice(0, long) !== mine.commit.slice(0, long)) parts.push(`has the city of commit ${other.commit}, yours is ${mine.commit}`);
  return parts.join('; ') || 'here with you';
}
