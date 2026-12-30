// The map of the temple, or of all the islands, seen from straight above with the way you arrive at the bottom. temple-isles.js says where everything is.
import { area, STAIR } from './temple-plan.js';

const COURTS = ['#efe5cd', '#e8dabb', '#e0ceaa', '#d8c197'], LAND = '#dfe6cf', STONE = '#efe3c8';

export class TempleMap {
  /** `colourOf` gives a module's colour. The canvas is made as narrow as the world is, or as low, if that is very wide. */
  constructor(canvas, { modules, isles, roads, lake: [w, n, e], bank, inside }, colourOf) {
    Object.assign(this, { canvas, modules, isles, roads, bank, inside, colourOf });
    const gap = isles.length > 1 ? 6 : 34;                                          // of the water round a temple that stands alone, only a little is shown
    Object.assign(this, { x0: w + gap, z0: n + gap, x1: e - gap, z1: bank + 20 });
    this.scale = Math.min(canvas.height / (this.z1 - this.z0), canvas.width / (this.x1 - this.x0)); canvas.width = Math.round((this.x1 - this.x0) * this.scale); canvas.height = Math.round((this.z1 - this.z0) * this.scale); this.g = canvas.getContext('2d');
  }
  /** Where a place is on the map, and the other way round. */
  to({ x, z }) { return [(x - this.x0) * this.scale, (z - this.z0) * this.scale]; }
  from(px, py) { return { x: px / this.scale + this.x0, z: py / this.scale + this.z0 }; }
  box([x0, z0, x1, z1], colour) { const [a, b] = this.to({ x: x0, z: z0 }); this.g.fillStyle = colour; this.g.fillRect(a, b, (x1 - x0) * this.scale, (z1 - z0) * this.scale); }
  draw(hover) {
    const { g, x0, x1, z0, z1, bank, isles } = this, wide = STAIR + 0.5, front = isles.find((i) => i.front), one = isles.length === 1;
    this.box([x0, z0, x1, z1], '#8fbcc0'); this.box([x0, bank, x1, z1], LAND);
    for (const { x, z, size, levels, ways } of isles) {
      const put = ([a, b, c, d], colour) => this.box([a + x, b + z, c + x, d + z], colour), square = (half, colour) => put([-half, -half, half, half], colour);
      square(size.shore, LAND); for (const { q, half } of ways) put(area(q, -half - 1.1, half + 1.1, size.shore - 4, size.shore), STONE); square(size.wall, '#e8edda');
      levels.forEach((R, i) => { square(R.p, COURTS[i]); for (let q = 0; q < 4; q++) put(area(q, -wide, wide, R.p, R.p + R.run), '#fffaf0'); });
    }
    this.box([-5.5, front.size.shore, 5.5, bank + 4], STONE); for (const { box } of this.roads) this.box(box, STONE);
    for (const m of this.modules) for (const a of m.areas) this.box(a, m === hover ? '#ff2e5f' : this.colourOf(m));
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 7; g.strokeStyle = '#ffffffd0'; g.lineJoin = 'round';
    const write = (text, x, z, size = 25) => { const [a, b] = this.to({ x, z }); g.font = `700 ${size}px Ubuntu, sans-serif`; g.fillStyle = '#0a377d'; g.strokeText(text, a, b); g.fillText(text, a, b); };
    if (one) {
      const names = ['Outer gallery', 'Middle gallery', 'Inner gallery']; front.levels.forEach((R, i) => write(R.h ? names[i] : 'Summit', 0, R.h ? -R.h : 0));
      const gate = this.modules.find((m) => m.place.kind === 'gate' && m.place.first); if (gate) write(gate.name, gate.x, gate.z);
    } else for (const { name, x, z, size } of isles) {                         // a long name takes several lines
      const lines = []; g.font = '700 25px Ubuntu, sans-serif';
      for (const word of name.split(' ')) { const next = lines.length ? `${lines.at(-1)} ${word}` : word; if (lines.length && g.measureText(next).width <= size.shore * 2.1 * this.scale) lines[lines.length - 1] = next; else lines.push(word); }
      lines.forEach((line, i) => write(line, x, z + ((i - (lines.length - 1) / 2) * 28) / this.scale));
    }
    write('You arrive here', 0, bank + 12);
  }
  /** The module at a point of the map, or null. */
  at(px, py) { const p = this.from(px, py); return { p, m: this.inside(p, null) }; }
}
