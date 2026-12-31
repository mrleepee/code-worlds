// The names that hang in the sky, one over each part of a world, and which of them there is room for. sky.js draws them.
const middle = ([x0, z0, x1, z1]) => [(x0 + x1) / 2, (z0 + z1) / 2], room = ([x0, z0, x1, z1]) => (x1 - x0) * (z1 - z0);

/** Every borough, district and square of a city: { text, sub, color, x, y, z, big, low }. Boroughs are large and hang above the rest. `low` is how far down one may come and still clear the roofs. */
export function areasOf(data) {
  const areas = [], tall = Object.values(data.modules).reduce((by, m) => by.set(m.district, Math.max(by.get(m.district) ?? 0, m.h)), new Map());
  const wards = new Map(data.boroughs.map((b) => [b.id, b]));
  for (const b of data.boroughs) if (b.areas.length) {
    const [x, z] = middle(b.areas.reduce((a, c) => (room(c) > room(a) ? c : a)));
    areas.push({ text: b.name, sub: b.of ?? '', color: b.color, x, y: 38, z, big: true, low: Math.min(38, 8 + Math.max(4, ...data.districts.filter((d) => d.borough === b.id).map((d) => tall.get(d.id) ?? 4))) });
  }
  for (const d of data.districts) {
    const ward = wards.get(d.borough); if (ward?.name === d.label) continue;                // it would say the same twice
    const [x, z] = middle([d.x0, d.z1, d.x1, d.z0]);
    areas.push({ text: d.label, sub: '', color: ward?.color ?? d.color, x, y: (tall.get(d.id) ?? 4) + 8, z, big: false });
  }
  for (const p of data.plazas) areas.push({ text: p.name, sub: '', color: '#4a5670', x: 0, y: 18, z: (p.z0 + p.z1) / 2, big: false });
  return areas;
}

/** How high a name hangs for someone whose eye is at `eye`, `far` metres off: as high as it goes from the air, and lower for someone low down, who would otherwise have it above the top of the screen. */
export const hang = ({ y, low = y }, eye, far) => Math.max(low, Math.min(y, eye + far * 0.01));

/** Which of these there is room for on the screen: the boroughs first, then what is nearest. One that shows already gives way a little later, so that nothing flickers. */
export function uncrowd(boxes) {
  const kept = [];
  for (const b of [...boxes].sort((a, c) => c.big - a.big || a.far - c.far)) {
    const give = b.on ? 0.86 : 1.06, w = b.w * give, h = b.h * give;
    if (!kept.some((k) => Math.abs(k.x - b.x) < (k.w + w) / 2 && Math.abs(k.y - b.y) < (k.h + h) / 2)) kept.push(b);
  }
  return new Set(kept.map((b) => b.id));
}
