// Where the elders sit, and what is said about where their story comes from. elders.js puts them there.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const month = (on) => `${MONTHS[Number(on.slice(5, 7)) - 1]} ${on.slice(0, 4)}`;

/** When the steps a chapter rests on were taken. */
export function span(steps) { const on = steps.map((s) => s.on).sort(), a = month(on[0]), b = month(on.at(-1)); return a === b ? a : a.slice(-4) === b.slice(-4) ? `${a.slice(0, -5)} to ${b}` : `${a} to ${b}`; }
/** What the page says under a chapter about where it comes from. */
export const basis = ({ steps }) => `Told from ${steps.length} ${steps.length === 1 ? 'step' : 'steps'} in the history, ${span(steps)}. ${steps.some((s) => s.why) ? 'How do you know? shows where it says why.' : ''}`.trim();

/** Where each elder sits: the first beside the road where you come in, the others where their area begins. They look across the road, a little towards whoever comes up it. */
export function seats(elders, data, nav, start = null, taken = []) {
  const used = [...taken], clear = (x, z) => used.every((p) => Math.hypot(p.x - x, p.z - z) > 3.4) && [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].every(([a, b]) => !nav.blocked[nav.cell(x + a, z + b)]);
  return elders.map((elder) => {
    const area = data.boroughs.find((b) => b.id === elder.area), sign = area?.signs?.[0], tries = [];
    if (start) for (let on = 0; on < 40; on++) for (const s of [1, -1]) for (const side of [4.4, 3.4, 5.6]) tries.push([start.x + s * side, start.z - 3 - on]);      // no avenue to sit by, so beside the way in
    else for (let on = 0; on < 60; on++) for (const s of sign ? [sign[0]] : [1, -1]) for (const x of [5.2, 4.4]) tries.push([s * x, (sign ? sign[1] - 9 : -11) - on]);
    const [x, z] = tries.find(([a, b]) => clear(a, b)) ?? tries[0], at = { x, z, turn: start ? Math.atan2(start.x - x, start.z - z) : x > 0 ? -0.95 : 0.95 };
    used.push(at); return at;
  });
}

/** Whether the next chapter may follow by itself: only when this one was heard to its end. Muted, or with a recording that can't be played, you read at your own pace. */
export const follows = (voices) => voices.on && voices.ended;
