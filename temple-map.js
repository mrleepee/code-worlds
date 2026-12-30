// The map of the temple, seen from straight above with the front gate at the bottom. temple-plan.js says where everything is.
import { area, BANK, GALLERIES, SHORE, STAIR, WALL } from './temple-plan.js';

const REACH = SHORE + 6, SOUTH = BANK + 20;                             // metres from the middle to the edge, and to where you arrive

export class TempleMap {
  /** `colourOf` gives a module's colour. The canvas is made as narrow as the temple is. */
  constructor(canvas, { modules, levels, inside }, colourOf) {
    Object.assign(this, { canvas, modules, levels, inside, colourOf }); this.scale = canvas.height / (REACH + SOUTH); canvas.width = Math.round(2 * REACH * this.scale); this.g = canvas.getContext('2d');
  }
  /** Where a place in the temple is on the map, and the other way round. */
  to({ x, z }) { return [(x + REACH) * this.scale, (z + REACH) * this.scale]; }
  from(px, py) { return { x: px / this.scale - REACH, z: py / this.scale - REACH }; }
  box([x0, z0, x1, z1], colour) { const [a, b] = this.to({ x: x0, z: z0 }); this.g.fillStyle = colour; this.g.fillRect(a, b, (x1 - x0) * this.scale, (z1 - z0) * this.scale); }
  square(half, colour) { this.box([-half, -half, half, half], colour); }
  draw(hover) {
    const { g } = this, stairs = '#fffaf0', wide = STAIR + 0.5;
    this.box([-REACH, -REACH, REACH, SOUTH], '#8fbcc0'); this.box([-REACH, BANK, REACH, SOUTH], '#dfe6cf'); this.square(SHORE, '#dfe6cf'); this.box([-5.5, SHORE - 4, 5.5, BANK + 4], '#efe3c8'); this.square(WALL, '#e8edda');
    this.levels.forEach((R, i) => { this.square(R.p, ['#efe5cd', '#e8dabb', '#e0ceaa', '#d8c197'][i] ?? '#d8c197'); for (let q = 0; q < 4; q++) this.box(area(q, -wide, wide, R.p, R.p + R.run), stairs); });
    for (const m of this.modules) for (const a of m.areas) this.box(a, m === hover ? '#ff2e5f' : this.colourOf(m));
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 25px Ubuntu, sans-serif'; g.lineWidth = 7; g.strokeStyle = '#ffffffd0'; g.fillStyle = '#0a377d';
    const write = (text, x, z) => { const [a, b] = this.to({ x, z }); g.strokeText(text, a, b); g.fillText(text, a, b); }, names = ['Outer gallery', 'Middle gallery', 'Inner gallery'];
    this.levels.forEach((R) => { const i = GALLERIES.indexOf(R); write(i < 0 ? 'Summit' : names[i], 0, i < 0 ? 0 : -R.h); });
    const front = this.modules.find((m) => m.place.kind === 'gate' && m.place.first); if (front) write(front.name, front.x, front.z);
    write('You arrive here', 0, BANK + 12);
  }
  /** The module at a point of the map, or null. */
  at(px, py) { const p = this.from(px, py); return { p, m: this.inside(p, null) }; }
}
