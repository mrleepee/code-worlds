// What a recorded run looked like at time t. Nothing here draws anything.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** What happened to a parcel between two moments. Rows keep their place; each says if it is new or changed. */
export function compare(before, after) {
  const old = new Map((before ?? []).map((g) => [g.title, new Map(g.rows.map((r) => [r.key, r]))]));
  return after.map((g) => ({ title: g.title, rows: g.rows.map((r) => {
    const was = old.get(g.title)?.get(r.key);
    if (!was) return { ...r, mark: 'new' };
    if (same(was, r)) return { ...r, mark: '' };
    const facts = r.facts.map(([k, v]) => [k, v, was.facts.find(([q]) => q === k)?.[1] !== v]);
    return { ...r, facts, mark: 'changed', was: was.state !== r.state ? was.state : undefined };
  }) }));
}
/** The last state at or before t. */
export const stateAt = (states, t) => { let found = states[0]; for (const s of states) { if (s.at > t + 1e-6) break; found = s; } return found; };
export const stopAt = (stops, t) => { let i = 0; while (i < stops.length - 1 && stops[i + 1].start <= t + 1e-6) i++; return i; };
export const slowest = (stops) => stops.reduce((best, s, i) => (s.end - s.start > stops[best].end - stops[best].start ? i : best), 0);
/** Where a call is at time t: 0 with us, 1 at the far end, and whether it is on the way back. Null when it is not under way. */
export function trip(call, t, least) {
  const long = Math.max(call.end - call.start, least), f = (t - call.start) / long;
  return f < 0 || f > 1 ? null : { at: f < 0.5 ? 2 * f : 2 - 2 * f, back: f >= 0.5 };
}
