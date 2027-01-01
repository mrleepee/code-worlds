// Where the elders live and sit, and what is said about where their story comes from. elders.js puts them there.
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

/** How much room a home takes round its own middle, with its front along +z, and where its elder is in it. homes.js builds them. `walls` are [x0, z0, x1, z1, height]. */
export const HOMES = {
  house: { half: 2.5, back: -3.2, front: 3.2, seat: [-0.95, 0.2, 2.05], high: 7.6, walls: [[-2.1, -3.1, 2.4, 1, 6.5], [-2.3, 1, 2.3, 3.15, 0.5]] },
  shed: { half: 2.3, back: -2.2, front: 1.75, seat: [-0.3, 0.05, 1.0], high: 4, walls: [[-2.15, -2.05, 2.15, 0.1, 2.6], [-2.15, 0.1, 2.15, 1.65, 0.5]] },
};
/** A place in a home as a place in the city. */
export const inHome = ({ x, z, turn }, a, b) => { const c = Math.round(Math.cos(turn)), s = Math.round(Math.sin(turn)); return [x + a * c + b * s, z - a * s + b * c]; };
/** The ground under a part of a home, whichever way it is turned. */
export const under = (home, [x0, z0, x1, z1]) => { const [a, b] = inHome(home, x0, z0), [c, d] = inHome(home, x1, z1); return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)]; };

const NEAR = 48, DOORS = 2.4, SIGNS = 4.5;
/** Free ground for the home of each elder: near where you come in, or near where their area begins. There is room to walk all round, and no door gets a wall in front of it. `over` lists what it may not stand under or on, as { x0, z0, x1, z1 }. An elder that no home fits for gets null. */
export function homes(elders, data, nav, kind, taken = [], over = []) {
  const { half, back, front } = HOMES[kind], used = [], road = data.avenue / 2, doors = Object.values(data.modules ?? {}).map((m) => m.door ?? { x: m.x, z: m.z + m.d / 2 + 1.2 });
  const posts = data.boroughs.flatMap((b) => (b.signs ?? []).map(([s, at]) => ({ x: s * (road + 0.7), z: at - 0.4 })));          // of the big signs, which would stand in the view
  const within = ([x0, z0, x1, z1], p, by) => p.x > x0 - by && p.x < x1 + by && p.z > z0 - by && p.z < z1 + by;
  // Ground that is marked out, whose edge is better not built over.
  const plots = [...data.boroughs.flatMap((b) => b.areas ?? []), ...(data.districts ?? []).map((d) => [d.x0, Math.min(d.z0, d.z1), d.x1, Math.max(d.z0, d.z1)])], ground = (at) => under(at, [-half, back, half, front]), meets = ([x0, z0, x1, z1], [a, b, c, d]) => x0 < c && x1 > a && z0 < d && z1 > b;
  const edges = (box) => plots.filter((p) => meets(box, p) && !(box[0] >= p[0] && box[1] >= p[1] && box[2] <= p[2] && box[3] <= p[3])).length;
  const free = (at) => {
    const box = ground(at), [x0, z0, x1, z1] = box; if (x0 < road + 0.5 && x1 > -road - 0.5) return false;
    if (x0 < nav.x0 + 3 || x1 > nav.x0 + nav.w - 3 || z0 < nav.z0 + 3 || z1 > nav.z0 + nav.h - 3) return false;
    for (let x = x0 - 1; x <= x1 + 1; x += 0.5) for (let z = z0 - 1; z <= z1 + 1; z += 0.5) if (nav.blocked[nav.cell(x, z)]) return false;
    if (over.some((o) => meets(box, [o.x0, o.z0, o.x1, o.z1]))) return false;
    return !taken.some((p) => within(box, p, 1)) && !doors.some((p) => within(box, p, DOORS)) && !posts.some((p) => within(box, p, SIGNS)) && !used.some((o) => within(ground(o), { x: (x0 + x1) / 2, z: (z0 + z1) / 2 }, 6));
  };
  return elders.map((elder) => {
    const area = data.boroughs.find((b) => b.id === elder.area), sign = area?.signs?.[0], from = { x: (sign ? sign[0] : 1) * (road + 4.5), z: sign ? sign[1] - 5 : -18 }, tries = [];
    for (let i = -NEAR; i <= NEAR; i++) for (let j = -NEAR; j <= NEAR; j++) for (const turn of [0, 1]) {
      const x = from.x + i, z = from.z + j, off = area?.areas && !area.areas.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
      const at = { x, z, turn: turn ? 0 : (x > 0 ? -Math.PI : Math.PI) / 2 }; tries.push({ ...at, far: Math.hypot(i, j) + 3 * turn + (off ? 12 : 0) + 8 * Math.min(2, edges(ground(at))) });       // it looks at the avenue, or else at whoever comes up it
    }
    const at = tries.sort((a, b) => a.far - b.far).find((t) => t.far < NEAR && free(t)); if (!at) return null; used.push(at); return at;
  });
}

/** Whether there is anything to pause in a telling: a voice that is heard, or a next chapter that is about to follow. */
export const holds = (telling, voices) => voices.busy || (telling.on && follows(voices));

/** Whether the next chapter may follow by itself: only when this one was heard to its end. Muted, or with a recording that can't be played, you read at your own pace. */
export const follows = (voices) => voices.on && voices.ended;
