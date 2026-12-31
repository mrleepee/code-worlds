// Your own face on your character: from marks on one or two photos to a head of the same shape, and a picture that is wrapped round it.
// Nothing here looks at a photo by itself. You say where the eyes, nose, mouth and jaw are, and the rest is arithmetic, so it runs in any browser and nothing is sent anywhere.
// Every place is given on the first of the measured heads, in metres, as in faces.js: x to the head's own left, y up, z to the front.

const PAIRS = [                                                       // on the head's left. The right is the same with x turned round
  ['eyeOut', 0.0445, 1.6641, 0.1372, 'outer corner of the eye'], ['eyeIn', 0.0178, 1.6599, 0.1443, 'inner corner of the eye'], ['lidTop', 0.0298, 1.6707, 0.1479, 'middle of the upper eyelid’s edge'], ['lidLow', 0.0303, 1.659, 0.1463, 'middle of the lower eyelid’s edge'],
  ['browIn', 0.0135, 1.6835, 0.156, 'inner end of the eyebrow'], ['browPeak', 0.0385, 1.691, 0.1485, 'highest point of the eyebrow'], ['browOut', 0.0545, 1.686, 0.133, 'outer end of the eyebrow'],
  ['wing', 0.0161, 1.6282, 0.1549, 'outer edge of the nostril'], ['mouth', 0.0245, 1.5942, 0.1458, 'corner of the mouth'], ['jaw', 0.0501, 1.575, 0.0924, 'edge of the jaw, level with the lower lip'], ['cheek', 0.066, 1.6235, 0.078, 'edge of the cheek, level with the nostrils'], ['temple', 0.069, 1.688, 0.078, 'edge of the head, level with the eyebrows'],
];
const MIDDLE = [['noseBase', 0, 1.6162, 0.1628, 'where the nose meets the upper lip'], ['lipTop', 0, 1.6032, 0.1639, 'top of the upper lip'], ['seam', 0, 1.5963, 0.1571, 'where the lips meet'], ['lipLow', 0, 1.5859, 0.158, 'bottom of the lower lip'], ['chin', 0, 1.552, 0.1425, 'lowest point of the chin'], ['hairline', 0, 1.731, 0.1461, 'middle of the hairline, or where it was']];
const mark = ([id, x, y, z, says]) => ({ id, at: [x, y, z], says });
/** What to mark on a photo from the front, from the viewer's left to right for the pairs. `twin` is the same mark on the other side. */
export const FRONT = [...PAIRS.flatMap(([id, x, y, z, says]) => [mark([`${id}R`, -x, y, z, says]), mark([`${id}L`, x, y, z, says])]), ...MIDDLE.map(mark)].map((m, i) => ({ ...m, twin: i < 2 * PAIRS.length ? i ^ 1 : i }));
/** What to mark on a photo from the side. */
export const SIDE = [
  ['hairline', 0, 1.731, 0.1461, 'front of the hairline'], ['brow', 0, 1.6844, 0.1567, 'most forward point above the eyes'], ['root', 0, 1.6671, 0.1536, 'deepest point between forehead and nose'], ['tip', 0, 1.6285, 0.176, 'tip of the nose'], ['noseBase', 0, 1.6162, 0.1628, 'where the nose meets the upper lip'],
  ['lipTop', 0, 1.6025, 0.1642, 'most forward point of the upper lip'], ['lipLow', 0, 1.5889, 0.1587, 'most forward point of the lower lip'], ['dip', 0, 1.5789, 0.1525, 'dip between lip and chin'], ['chinFront', 0, 1.5666, 0.155, 'most forward point of the chin'], ['chin', 0, 1.552, 0.1425, 'lowest point of the chin'],
  ['eyeOut', 0.0445, 1.6641, 0.1372, 'outer corner of the eye'], ['mouth', 0.0245, 1.5942, 0.1458, 'corner of the mouth'], ['jaw', 0.0467, 1.5701, 0.0781, 'corner of the jaw below the ear'], ['ear', 0.0731, 1.6419, 0.0572, 'opening of the ear'],
].map(mark);
/** The few to place first. The others are put near where they belong from these. */
export const FIRST = { front: ['eyeOutR', 'eyeOutL', 'chin'], side: ['ear', 'eyeOut', 'tip', 'chin'] };
export const marksOf = (view) => (view === 'side' ? SIDE : FRONT);

// These stay where they are, so that hair, neck and clothes still fit.
const STILL = [[0, 1.775, 0.05], [0, 1.755, 0.128], [0.066, 1.735, 0.05], [-0.066, 1.735, 0.05], [0, 1.7, -0.044], [0.05, 1.68, -0.02], [-0.05, 1.68, -0.02], [0, 1.62, -0.018], [0.058, 1.54, 0.01], [-0.058, 1.54, 0.01], [0.05, 1.53, 0.06], [-0.05, 1.53, 0.06], [0, 1.53, 0.093]];
const FURTHEST = 0.03, UNIT = 1e4;                                     // no mark moves the head further than this, in metres; shapes are kept in tenths of a millimetre
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), smooth = (lo, hi, v) => { const t = clamp((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };

/** Solve A x = B for several columns at once. A and B are changed. */
export function solve(A, B) {
  const n = A.length, m = B[0].length;
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) throw new Error('These marks lie on top of each other.');
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; if (!f) continue; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; for (let k = 0; k < m; k++) B[r][k] -= f * B[c][k]; }
  }
  for (let c = n - 1; c >= 0; c--) for (let k = 0; k < m; k++) { for (let r = c + 1; r < n; r++) B[c][k] -= A[c][r] * B[r][k]; B[c][k] /= A[c][c]; }
  return B;
}

/** A smooth function of a place on the head that has the given values at the given places. `slack` lets it miss them a little, for marks that are never quite right. */
export function through(places, values, slack = 0.0008) {
  const n = places.length, m = values[0].length, A = places.map((p, i) => [...places.map((q, j) => -near(p, q) + (i === j ? slack : 0)), 1]);
  A.push([...places.map(() => 1), 0]);
  const W = solve(A, [...values.map((v) => [...v]), Array(m).fill(0)]);
  return (p, out = Array(m)) => { for (let k = 0; k < m; k++) out[k] = W[n][k]; for (let i = 0; i < n; i++) { const r = near(p, places[i]); for (let k = 0; k < m; k++) out[k] -= r * W[i][k]; } return out; };
}

/** Turn, scale and move flat points so that they lie on others as well as they can: x' = a x - b y + e, y' = b x + a y + f. */
export function laidOn(from, to) {
  const n = from.length, mean = (list, k) => list.reduce((s, p) => s + p[k], 0) / n, [fx, fy, tx, ty] = [mean(from, 0), mean(from, 1), mean(to, 0), mean(to, 1)];
  let size = 0, a = 0, b = 0;
  for (let i = 0; i < n; i++) { const x = from[i][0] - fx, y = from[i][1] - fy, u = to[i][0] - tx, v = to[i][1] - ty; size += x * x + y * y; a += x * u + y * v; b += x * v - y * u; }
  if (size < 1e-12) throw new Error('These marks lie on top of each other.');
  a /= size; b /= size;
  return ([x, y]) => [a * (x - fx) - b * (y - fy) + tx, b * (x - fx) + a * (y - fy) + ty];
}

/** On which side of the photo the nose is: 1 for the right. */
export const facing = (marks) => (marks[SIDE.findIndex((m) => m.id === 'tip')][0] >= marks[SIDE.findIndex((m) => m.id === 'ear')][0] ? 1 : -1);
const flat = (view, m) => (view === 'side' ? [m.at[2], m.at[1]] : [m.at[0], m.at[1]]);

/** Where all the marks of a view go, in pixels, once some are placed. `placed` has a place for each mark that somebody put there, and nothing for the others. */
export function guess(view, placed) {
  const marks = marksOf(view), known = marks.flatMap((m, i) => (placed[i] ? [i] : [])), turn = view === 'side' && facing(marks.map((_, i) => placed[i] ?? [0, 0])) < 0 ? -1 : 1;
  const over = laidOn(known.map((i) => { const [x, y] = flat(view, marks[i]); return [x * turn, -y]; }), known.map((i) => placed[i])), rough = marks.map((m) => { const [x, y] = flat(view, m); return over([x * turn, -y]); });
  const off = through(known.map((i) => marks[i].at), known.map((i) => [placed[i][0] - rough[i][0], placed[i][1] - rough[i][1]]), 0);
  return marks.map((m, i) => { if (placed[i]) return [...placed[i]]; const [x, y] = off(m.at); return [rough[i][0] + x, rough[i][1] + y]; });
}

/** The shape of a head, from the marks on its photos in pixels: where each mark is on the head, as whole numbers that are easy to keep and to send. */
export function shapeFrom(front, side = null) {
  const up = (list, turn = 1) => list.map(([x, y]) => [x * turn, -y]), put = (at, home) => at.map((v, k) => Math.round(clamp(v, home[k] - FURTHEST, home[k] + FURTHEST) * UNIT) + 0);          // + 0, because there is a -0
  const home = FRONT.map((m) => flat('front', m)), pixels = up(front), at = pixels.map(laidOn(pixels, home));
  // A head is never held quite straight, so most of what differs between left and right is the photo's doing.
  const even = at.map(([x, y], i) => { const [u, v] = at[FRONT[i].twin]; return [x - 0.35 * (x + u), y + 0.35 * (v - y)]; });
  const shape = { front: even.map((p, i) => put(p, home[i])), side: null };
  if (side) {
    const raised = new Map(FRONT.map((m, i) => [m.id.replace(/[LR]$/, ''), even[i][1] - home[i][1]])), sides = SIDE.map((m) => flat('side', m)), wanted = SIDE.map((m, i) => [sides[i][0], sides[i][1] + (raised.get(m.id) ?? 0)]), seen = up(side, facing(side));
    shape.side = seen.map(laidOn(seen, wanted)).map((p, i) => put(p, sides[i]));
  }
  return shape;
}

/** How far a point of a head moves to have this shape. `markAt` says where a place of the first head is on the head that is bent. */
export function bender({ front, side }, markAt = (p) => p) {
  const still = STILL.map(markAt), places = [...still], moves = still.map(() => [0, 0]), deep = [...still], dz = still.map(() => [0]), own = new Set(FRONT.map((m) => m.id.replace(/[LR]$/, '')));
  FRONT.forEach((m, i) => { const p = markAt(m.at); places.push(p); moves.push([front[i][0] / UNIT - p[0], front[i][1] / UNIT - p[1]]); });
  if (side) SIDE.forEach((m, i) => {
    const p = markAt(m.at), [z, y] = side[i].map((v) => v / UNIT);
    if (!own.has(m.id) && !m.at[0]) { places.push(p); moves.push([0, y - p[1]]); }                   // the tip of the nose and the front of the chin are only seen from here
    for (const s of m.at[0] ? [1, -1] : [1]) { deep.push([p[0] * s, p[1], p[2]]); dz.push([z - p[2]]); }
  });
  const over = through(places, moves), out = side ? through(deep, dz) : null, two = [0, 0], one = [0];
  return (p, to = [0, 0, 0]) => { const w = smooth(1.505, 1.545, p[1]); over(p, two); to[0] = two[0] * w; to[1] = two[1] * w; to[2] = out ? out(p, one)[0] * w : 0; return to; };
}

// ---- the picture: the face unrolled, as if the head were a tin ----
export const AXIS = 0.045, ROUND = 1.75, LOW = 1.53, HIGH = 1.755, WIDE = 512, TALL = 400;      // the tin's middle; how far round to each side, in radians; its bottom and top; the size of the picture
/** Where a place on the head is in the picture, from 0 to 1. */
export const unrolled = ([x, y, z]) => [0.5 + Math.atan2(x, z - AXIS) / (2 * ROUND), (y - LOW) / (HIGH - LOW)];

/** From a place on the head to the pixel of a photo that shows it. */
export function onPhoto(view, marks) {
  const list = marksOf(view), turn = view === 'side' ? facing(marks) : 1, lie = (p) => (view === 'side' ? [p[2] * turn, -p[1]] : [p[0], -p[1]]), over = laidOn(list.map((m) => lie(m.at)), marks), rough = list.map((m) => over(lie(m.at)));
  const off = through(list.map((m) => m.at), marks.map((p, i) => [p[0] - rough[i][0], p[1] - rough[i][1]]), 0.0003);
  return (p) => { const q = view === 'side' ? [Math.abs(p[0]), p[1], p[2]] : p, [x, y] = over(lie(q)), [u, v] = off(q); return [x + u, y + v]; };
}

const sample = ({ data, width, height }, x, y, out) => {
  x = clamp(x, 0, width - 1.001); y = clamp(y, 0, height - 1.001); const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, a = 4 * (j * width + i), b = a + 4 * width;
  for (let k = 0; k < 3; k++) out[k] = (data[a + k] * (1 - fx) + data[a + 4 + k] * fx) * (1 - fy) + (data[b + k] * (1 - fx) + data[b + 4 + k] * fx) * fy;
};
const bright = (c, i = 0) => 0.3 * c[i] + 0.59 * c[i + 1] + 0.11 * c[i + 2];
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s[s.length >> 1] ?? 0; };

/** For each spot of the picture, the triangle of the head that is outermost there: one round of drawing, shared by all photos. */
export function unroll(ref, index) {
  const n = ref.length / 3, uv = new Float32Array(2 * n), far = new Float32Array(n), depth = new Float32Array(WIDE * TALL).fill(-1), from = new Int32Array(WIDE * TALL).fill(-1), part = new Float32Array(2 * WIDE * TALL);
  for (let i = 0; i < n; i++) { const p = [ref[3 * i], ref[3 * i + 1], ref[3 * i + 2]], [u, v] = unrolled(p); uv[2 * i] = u * WIDE; uv[2 * i + 1] = (1 - v) * TALL; far[i] = Math.hypot(p[0], p[2] - AXIS); }
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]], [ax, ay, bx, by, cx, cy] = [uv[2 * a], uv[2 * a + 1], uv[2 * b], uv[2 * b + 1], uv[2 * c], uv[2 * c + 1]], area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-9 || Math.max(ax, bx, cx) - Math.min(ax, bx, cx) > WIDE / 2) continue;                       // seen edge-on, or across the back of the head
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)); y <= Math.min(TALL - 1, Math.floor(Math.max(ay, by, cy) - 0.5)); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)); x <= Math.min(WIDE - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)); x++) {
      const px = x + 0.5, py = y + 0.5, wb = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / area, wc = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / area; if (wb < -1e-6 || wc < -1e-6 || wb + wc > 1 + 1e-6) continue;
      const r = far[a] * (1 - wb - wc) + far[b] * wb + far[c] * wc, k = y * WIDE + x; if (r > depth[k]) { depth[k] = r; from[k] = t; part[2 * k] = wb; part[2 * k + 1] = wc; }
    }
  }
  return { ref, index, from, part };
}

/** Even out the light in the photo: broad patches are made as bright as the average of themselves and their mirror image, and all of them a little more alike, because the world adds light and shade of its own. */
export function evened(pixels, seen, amount = 0.8) {
  const S = 16, w = WIDE / S, h = TALL / S, sum = new Float32Array(w * h), many = new Float32Array(w * h);
  for (let k = 0; k < WIDE * TALL; k++) if (seen[k] > 0.5) { const i = Math.floor((k % WIDE) / S) + w * Math.floor(Math.floor(k / WIDE) / S); sum[i] += bright(pixels, 3 * k); many[i]++; }
  const soft = (list) => { let from = list; for (let round = 0; round < 3; round++) { const to = new Float32Array(from.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const a = x + i, b = y + j; if (a >= 0 && a < w && b >= 0 && b < h) s += from[b * w + a]; } to[y * w + x] = s; } from = to; } return from; };
  const S1 = soft(sum), M1 = soft(many), all = S1.reduce((a, b) => a + b, 0) / Math.max(1, M1.reduce((a, b) => a + b, 0)), gain = new Float32Array(w * h).fill(1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, j = y * w + w - 1 - x; if (M1[i] < 1 || M1[j] < 1) continue; const own = S1[i] / M1[i], other = S1[j] / M1[j]; const mid = (own + other) / 2; gain[i] = clamp((mid / Math.max(own, 4)) ** amount * (all / Math.max(mid, 4)) ** 0.35, 0.6, 1.7); }
  for (let k = 0; k < WIDE * TALL; k++) {
    const x = clamp(((k % WIDE) + 0.5) / S - 0.5, 0, w - 1.001), y = clamp((Math.floor(k / WIDE) + 0.5) / S - 0.5, 0, h - 1.001), i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, a = j * w + i;
    const g = (gain[a] * (1 - fx) + gain[a + 1] * fx) * (1 - fy) + (gain[a + w] * (1 - fx) + gain[a + w + 1] * fx) * fy; for (let c = 0; c < 3; c++) pixels[3 * k + c] *= g;
  }
}

/** Take out what isn't skin at the sides, such as hair over the ears or the wall behind: whatever has another colour than the cheeks, with a soft edge. */
function onlySkin(layer, weight, skin, bearded) {
  const keep = new Float32Array(weight.length).fill(1), own = Math.max(bright(skin), 8);
  for (let k = 0; k < weight.length; k++) {
    const round = Math.abs((((k % WIDE) + 0.5) / WIDE - 0.5) * 2 * ROUND), y = HIGH - ((Math.floor(k / WIDE) + 0.5) / TALL) * (HIGH - LOW); if (!weight[k] || round < 0.6 || (bearded && y < 1.615)) continue;
    const here = Math.max(bright(layer, 3 * k), 4), tint = [0, 1, 2].reduce((s, i) => s + Math.abs(layer[3 * k + i] / here - skin[i] / own), 0), much = Math.abs(Math.log(here / own));
    keep[k] = 1 - smooth(0.6, 0.72, round) * Math.max(smooth(0.16, 0.3, tint), smooth(0.4, 0.75, much));
  }
  for (const [step, last, many, next] of [[1, WIDE, TALL, WIDE], [WIDE, TALL, WIDE, 1]]) for (let line = 0; line < many; line++) {                 // the least of what is near, then smoothed
    const at = (i) => line * next + clamp(i, 0, last - 1) * step, was = Float32Array.from({ length: last }, (_, i) => keep[at(i)]), least = was.map((_, i) => { let m = 1; for (let d = -3; d <= 3; d++) m = Math.min(m, was[clamp(i + d, 0, last - 1)]); return m; });
    for (let i = 0; i < last; i++) { let s = 0; for (let d = -4; d <= 4; d++) s += least[clamp(i + d, 0, last - 1)]; keep[at(i)] = s / 9; }
  }
  for (let k = 0; k < weight.length; k++) weight[k] *= keep[k];
}

/** The photo shows open eyes, but this skin is only seen when they close: there the lids get plain skin instead of white and iris. */
function lids(out, k, skin) {
  const a = (((k % WIDE) + 0.5) / WIDE - 0.5) * 2 * ROUND, y = HIGH - ((Math.floor(k / WIDE) + 0.5) / TALL) * (HIGH - LOW), x = Math.abs(a) - 0.297, w = 1 - smooth(0.75, 1.05, Math.hypot(x / 0.15, (y - 1.6645) / 0.0062)); if (!w) return;
  for (let i = 0; i < 3; i++) out[4 * k + i] = out[4 * k + i] * (1 - w) + skin[i] * 0.86 * w;
}

/** The picture for a head, from one photo or two, each { image: { data, width, height }, marks }. Where no photo shows the skin it has the colour of the cheeks. */
export function paint({ ref, index, from, part }, front, side = null, { light = 1, bearded = false } = {}) {
  const n = ref.length / 3, seenAt = (view, photo) => { const to = onPhoto(view, photo.marks), out = new Float32Array(2 * n); for (let i = 0; i < n; i++) { if (ref[3 * i + 1] < LOW - 0.03) continue; const [x, y] = to([ref[3 * i], ref[3 * i + 1], ref[3 * i + 2]]); out[2 * i] = x; out[2 * i + 1] = y; } return out; };
  const at = [seenAt('front', front), side && seenAt('side', side)], size = WIDE * TALL, layers = [new Float32Array(3 * size), side && new Float32Array(3 * size)], weights = [new Float32Array(size), new Float32Array(size)], c = [0, 0, 0];
  for (let k = 0; k < size; k++) {
    if (from[k] < 0) continue;
    const [a, b, d] = [index[from[k]], index[from[k] + 1], index[from[k] + 2]], wb = part[2 * k], wd = part[2 * k + 1], wa = 1 - wb - wd, round = Math.abs((((k % WIDE) + 0.5) / WIDE - 0.5) * 2 * ROUND), y = HIGH - ((Math.floor(k / WIDE) + 0.5) / TALL) * (HIGH - LOW);
    const inside = smooth(1.546, 1.556, y + 0.006 * round) * (1 - smooth(1.722, 1.731, y));
    [front, side].forEach((photo, v) => {
      if (!photo) return;
      const x = at[v][2 * a] * wa + at[v][2 * b] * wb + at[v][2 * d] * wd, h = at[v][2 * a + 1] * wa + at[v][2 * b + 1] * wb + at[v][2 * d + 1] * wd, { width, height } = photo.image; if (x < 0 || h < 0 || x > width - 1 || h > height - 1) return;
      sample(photo.image, x, h, c); layers[v].set(c, 3 * k); weights[v][k] = inside * (v ? smooth(0.7, 1, round) * (1 - smooth(1.3, 1.5, round)) : 1 - smooth(0.82, 1.05, round));
    });
  }
  const cheeks = (layer, weight, lo, hi) => { const got = [[], [], []]; for (let k = 0; k < size; k += 3) { const r = Math.abs((((k % WIDE) + 0.5) / WIDE - 0.5) * 2 * ROUND), y = HIGH - ((Math.floor(k / WIDE) + 0.5) / TALL) * (HIGH - LOW); if (weight[k] > 0.05 && r > lo && r < hi && y > 1.612 && y < 1.645) got.forEach((g, i) => g.push(layer[3 * k + i])); } return got.map(median); };
  evened(layers[0], weights[0]);
  let skin = cheeks(layers[0], weights[0], 0.3, 0.8);
  if (side) { const own = cheeks(layers[1], weights[1], 0.72, 1), same = cheeks(layers[0], weights[0], 0.72, 1); for (let k = 0; k < size; k++) for (let i = 0; i < 3; i++) layers[1][3 * k + i] *= clamp((same[i] || skin[i]) / Math.max(own[i], 4), 0.4, 2.5); }
  layers.forEach((layer, v) => { if (layer) onlySkin(layer, weights[v], skin, bearded); });
  const out = new Uint8ClampedArray(4 * size); skin = skin.map((v) => clamp(v * light, 0, 255));
  for (let k = 0; k < size; k++) {
    const [f, s] = [weights[0][k], weights[1][k]], sum = f + s, cover = Math.min(1, sum);
    for (let i = 0; i < 3; i++) { const shown = sum > 0 ? ((f * layers[0][3 * k + i] + (side ? s * layers[1][3 * k + i] : 0)) / sum) * light : 0; out[4 * k + i] = shown * cover + skin[i] * (1 - cover); }
    lids(out, k, skin);
    out[4 * k + 3] = 255;
  }
  return { data: out, width: WIDE, height: TALL, skin: `#${skin.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}` };
}

/** The colour of the eyes: the iris round the pupil, without the white and the dark of the lashes. */
export function irisOf({ image, marks }) {
  const at = (id) => marks[FRONT.findIndex((m) => m.id === id)], got = [[], [], []], c = [0, 0, 0];
  for (const s of 'LR') {
    const [a, b, t, l] = ['eyeOut', 'eyeIn', 'lidTop', 'lidLow'].map((k) => at(k + s)), x = (t[0] + l[0]) / 2, y = (t[1] + l[1]) / 2, r = Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.17;
    for (let i = 0; i < 48; i++) { const turn = (i / 48) * 2 * Math.PI; if (Math.abs(Math.sin(turn)) > 0.75) continue; for (const f of [0.6, 0.8]) { sample(image, x + Math.cos(turn) * r * f, y + Math.sin(turn) * r * f, c); got.forEach((g, k) => g.push(c[k])); } }
  }
  return `#${got.map((g) => Math.round(clamp(median(g), 20, 190)).toString(16).padStart(2, '0')).join('')}`;
}

// ---- a face as it is kept and sent ----
export const HAIR = { none: [], crop: ['crop'], short: ['short'], swept: ['swept'], curls: ['curls'], bob: ['bob'], long: ['long'], bun: ['bun'] }, BEARD = { none: [], moustache: ['moustache'], beard: ['beard', 'moustache'] };
const colour = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v), whole = (list, marks) => Array.isArray(list) && list.length === marks.length && list.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isInteger(v) && Math.abs(v) < 20000));
/** A face from storage or from somebody else, or null if anything about it is odd. */
export function readFace(f) {
  if (!f || typeof f !== 'object' || !f.shape || !whole(f.shape.front, FRONT) || (f.shape.side !== null && !whole(f.shape.side, SIDE)) || ![f.skin, f.tint, f.iris].every(colour) || !Object.hasOwn(HAIR, f.hair) || !Object.hasOwn(BEARD, f.beard)) return null;
  if (typeof f.picture !== 'string' || f.picture.length > 110000 || !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(f.picture) || ![f.female, f.old].every((v) => typeof v === 'number' && v >= 0 && v <= 1)) return null;
  const { shape: { front, side }, skin, tint, iris, hair, beard, picture, female, old } = f; return { shape: { front, side }, skin, tint, iris, hair, beard, picture, female, old, glasses: f.glasses === true };
}
/** How someone with this face looks, in the clothes of `dressed`. */
export const lookWith = (dressed, f) => ({ ...dressed, skin: f.skin, tint: f.tint, iris: f.iris, glasses: f.glasses, hair: [...HAIR[f.hair], ...BEARD[f.beard]], stubble: 0, body: { female: f.female, old: f.old }, face: { shape: f.shape, picture: f.picture } });
