// Claude, who walks beside you. The body and the walk are everyone's. The head is its own: a lantern with a dark glass face.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Person } from './people.js';

export const LOOK = { parts: [], coat: '#f3f6fc', trousers: '#3d4f78', skin: '#46505f', hair: [], tint: '#33405a', iris: '#46c3d7', body: { thin: 0.35 }, tall: 0.94 };
const GLOW = '#8fe9f5', dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), seen = new THREE.Vector3();

export class Companion extends Person {
  dress(look) {
    super.dress(look);
    this.headMesh.visible = this.hair.visible = this.glasses.visible = false; this.eyes.forEach((e) => { e.visible = false; });
    if (this.lantern) return;
    const [a, b] = this.set.eyes, shell = new THREE.MeshPhysicalMaterial({ color: '#eef3fa', roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.25 }), trim = new THREE.MeshStandardMaterial({ color: '#2f5fae', roughness: 0.5 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#0d1b33', roughness: 0.12, clearcoat: 1 }), lit = new THREE.MeshBasicMaterial({ color: GLOW, toneMapped: false });
    const head = this.lantern = new THREE.Group(), add = (geometry, material, x, y, z, to = head) => { const o = new THREE.Mesh(geometry, material); o.position.set(x, y, z); o.castShadow = o.receiveShadow = material !== lit; o.frustumCulled = false; to.add(o); return o; };
    head.position.set(0, (a.at.y + b.at.y) / 2 + 0.01, a.at.z - 0.075);
    add(new RoundedBoxGeometry(0.27, 0.25, 0.235, 8, 0.095), shell, 0, 0.012, 0);
    add(new RoundedBoxGeometry(0.212, 0.158, 0.06, 6, 0.029), glass, 0, 0.004, 0.0965);
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.036, 0.04, 0.026, 28).rotateZ(Math.PI / 2), trim, s * 0.142, 0.004, 0);
    add(new THREE.CylinderGeometry(0.04, 0.043, 0.17, 28), trim, 0, -0.165, -0.03);                                      // the neck
    add(new THREE.TorusGeometry(0.03, 0.008, 10, 28), trim, 0, 0.158, 0);                                                   // the lantern's handle
    this.screen = new THREE.Group(); this.screen.position.z = 0.1275; head.add(this.screen);
    this.lamps = [-1, 1].map((s) => add(new THREE.CapsuleGeometry(0.0125, 0.017, 6, 14).scale(1, 1, 0.22), lit, s * 0.044, 0.018, 0, this.screen));
    this.mouth = add(new THREE.TorusGeometry(0.034, 0.0042, 8, 24, 1.7).rotateZ(-Math.PI / 2 - 0.85).translate(0, 0.034, 0).scale(1, 1, 0.4), lit, 0, -0.046, 0, this.screen);
    this.skull.add(head); this.mood = { t: 0, blink: 2, talk: 0, open: 0, beat: 0, want: 0, turn: 0, nod: 0, thinking: false, near: false };
  }
  detail(on) { super.detail(on); this.eyes.forEach((e) => { e.visible = false; }); }
  close(on) { if (this.mood) this.mood.near = on; }                          // this face is fine enough from any distance
  say(text) { this.mood.talk = Math.min(9, 0.5 + text.length * 0.05); }
  /** Looking something up: the eyes move from side to side. */
  think(on) { this.mood.thinking = on; if (on) this.mood.talk = 0; }

  update(dt) {
    super.update(dt);
    const m = this.mood; m.t += dt; m.talk = Math.max(0, m.talk - dt);
    if (m.near) { this._skull(); seen.copy(this.people.camera.position); this.skull.worldToLocal(seen); }
    const yaw = m.near ? Math.max(-0.5, Math.min(0.5, Math.atan2(seen.x, seen.z - this.lantern.position.z))) : 0;
    m.turn += (yaw - m.turn) * Math.min(1, dt * 4);
    m.nod += ((m.talk ? 0.04 * Math.sin(m.t * 3.1) : m.thinking ? -0.09 : 0.012 * Math.sin(m.t * 0.9)) - m.nod) * Math.min(1, dt * 4);
    this.lantern.rotation.set(m.nod, m.turn, m.thinking ? 0.06 * Math.sin(m.t * 1.3) : 0);
    if ((m.blink -= dt) < -0.14) m.blink = 1.8 + 3.5 * Math.random();
    const shut = m.blink < 0 ? 1 - 0.92 * Math.sin((-m.blink / 0.14) * Math.PI) : 1;
    for (const l of this.lamps) l.scale.y = Math.max(0.08, shut);
    this.screen.position.x += ((m.thinking ? 0.02 * Math.sin(m.t * 2.4) : 0) - this.screen.position.x) * Math.min(1, dt * 6);
    if (m.talk) { if ((m.beat -= dt) <= 0) { m.beat = 0.07 + 0.08 * Math.random(); m.want = Math.random() < 0.18 ? 0 : 0.25 + 0.75 * Math.random(); } } else m.want = 0;
    m.open += (m.want - m.open) * Math.min(1, dt * 18);
    this.mouth.scale.set(1 - 0.3 * m.open, 1 + 1.3 * m.open, 1);
  }

  /** Keep beside someone, on the right of the view, so as never to stand between them and the camera. */
  walkBeside(you, yaw, nav, dt) {
    const p = this.position, gap = dist(p, you.position);
    if (gap > 24) { this.join(you, yaw, nav); return; }
    this.wait = (this.wait ?? 0) - dt;
    if (this.wait <= 0) {
      this.wait = 0.3;
      const spot = this._beside(you, yaw, nav), off = dist(p, spot);
      if (off > (this.path?.length ? 0.35 : 1.7)) this.path = nav.clear(p, spot) ? [spot] : nav.path(p, spot); else this.path = null;
    }
    if (!this.path?.length) { this.play('Idle'); if (gap < 6) this.face(you.position.x, you.position.z); this.haste = 0; return; }
    let left = 0, at = p; for (const q of this.path) { left += dist(at, q); at = q; }
    this.haste = (this.haste ?? 0) + (Math.min(15, Math.max(1.5, left * 2.6)) - (this.haste ?? 0)) * Math.min(1, dt * 7);
    this.follow(dt, Math.max(0.8, this.haste));
  }
  _beside(you, yaw, nav) {
    const { x, z } = you.position, c = Math.cos(yaw), s = Math.sin(yaw);
    for (const [right, ahead] of [[1.45, 0.35], [-1.45, 0.35], [1, 1], [-1, 1]]) {
      const spot = { x: x + c * right - s * ahead, z: z - s * right - c * ahead };
      if (!nav.blocked[nav.cell(spot.x, spot.z)] && nav.clear(you.position, spot)) return spot;
    }
    return nav.centre(nav.open(x, z));
  }
  /** Be there at once, after a jump across the city. */
  join(you, yaw, nav) { const s = this._beside(you, yaw, nav); this.position.set(s.x, 0, s.z); this.path = null; this.wait = 0; this.face(you.position.x, you.position.z); this.root.rotation.y = this.heading; }
}
