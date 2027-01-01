// Claude, who walks beside you. There are two bodies. Clawd is used when its model is in the clawd folder, which is not shared with the code.
// Otherwise Claude has everyone's body and walk, with a head of its own: a lantern with a dark glass face.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Person } from './people.js';

export const MODEL = 'clawd/assets/Clawd.glb';
export const LOOK = { role: 'claude', parts: [], coat: '#f3f6fc', trousers: '#3d4f78', skin: '#46505f', hair: [], tint: '#33405a', iris: '#46c3d7', body: { thin: 0.35 }, tall: 0.94 };
const GLOW = '#8fe9f5', dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), seen = new THREE.Vector3();

/** How Claude keeps you company, in either body. */
export const beside = (Body) => class extends Body {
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
    this.haste = (this.haste ?? 0) + (Math.min(16, Math.max(1.5, (you.speed ?? 0) + left * 2)) - (this.haste ?? 0)) * Math.min(1, dt * 7);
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
};

class Lantern extends beside(Person) {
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
}

const PARTS = ['Shell', 'Arm_L', 'Arm_R', 'Eye_L', 'Eye_R', 'Foot_Inner_L', 'Foot_Inner_R', 'Foot_Outer_L', 'Foot_Outer_R'], SIZE = 1.1, STRIDE = 1.5;   // STRIDE is metres for one full step cycle
const SINK = 0.06, TUCK = 0.55, LEAN = 0.16;   // how far limbs reach into the shell, and how far feet and body tilt in flight
/** Clawd is small and has no skeleton, so the parts are moved here. Walking along a path and turning are the same as for everyone. */
class Clawd extends beside(Object) {
  constructor(model) {
    super();
    this.root = new THREE.Group(); this.body = model; model.scale.setScalar(SIZE); this.root.add(model);
    this.parts = Object.fromEntries(PARTS.map((n) => [n, model.getObjectByName(n)]));
    this.rest = Object.fromEntries(PARTS.map((n) => [n, { at: this.parts[n].position.clone(), size: this.parts[n].scale.clone() }]));
    model.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    this.tall = 0.8 * SIZE; this.frame = { tall: 1, wide: 1.45 };                   // what the view has to fit in when you talk
    this.heading = 0; this.path = null; this.clip = 'Idle'; this.speed = 0;
    this.mood = { t: 0, blink: 2, talk: 0, lively: 0, step: 0, going: 0, turn: 0, tilt: 0, look: 0, flying: 0, up: false, thinking: false, near: false };
    model.updateMatrixWorld(true);
    // Limbs only just touch the shell, so a swing would open a gap. Reach each one further in, its far end staying where it is.
    const box = new THREE.Box3(), feet = PARTS.slice(5), tips = {};
    for (const n of ['Arm_L', 'Arm_R', ...feet]) {
      const p = this.parts[n], at = p.getWorldPosition(new THREE.Vector3()), axis = n.startsWith('Arm') ? 'x' : 'y'; box.setFromObject(p);
      const out = Math.abs(box.max[axis] - at[axis]) > Math.abs(box.min[axis] - at[axis]) ? box.max[axis] - at[axis] : box.min[axis] - at[axis], long = Math.abs(out) / SIZE; tips[n] = out / SIZE / p.scale[axis];
      p.position[axis] -= Math.sign(out) * SINK; p.scale[axis] *= (long + SINK) / long;
    }
    // Where the soles are while flying, measured from the root: that is where flames belong.
    this.body.rotation.x = LEAN; for (const n of feet) this.parts[n].rotation.x = TUCK;
    model.updateMatrixWorld(true);
    this.jetsAt = feet.map((n) => { const p = this.parts[n]; return this.root.worldToLocal(p.localToWorld(new THREE.Vector3(0, tips[n], 0))).toArray(); });
    this.body.rotation.x = 0; for (const n of feet) this.parts[n].rotation.x = 0;
  }
  get position() { return this.root.position; }
  play(name, speed = 0) { this.clip = name; this.speed = speed; }
  detail() {}
  close(on) { this.mood.near = on; }
  say(text) { this.mood.talk = Math.min(9, 0.5 + text.length * 0.05); }
  think(on) { this.mood.thinking = on; if (on) this.mood.talk = 0; }
  /** Feet tucked back and arms out, for when jets hold it up. */
  fly(on) { this.mood.up = on; }
  gazeFrom(to) { return to.set(this.position.x, this.position.y + this.tall * 0.58, this.position.z); }

  update(dt) {
    const m = this.mood, { parts, rest } = this, ease = (rate) => Math.min(1, dt * rate), to = (key, want, rate) => { m[key] += (want - m[key]) * ease(rate); };
    const turn = this.heading - this.root.rotation.y; this.root.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * ease(11);
    m.t += dt; m.talk = Math.max(0, m.talk - dt);
    const moving = this.clip === 'Walk' || this.clip === 'Run';
    to('going', moving && !m.up ? 1 : 0, 9); to('flying', m.up ? 1 : 0, 5); to('lively', m.talk ? 1 : 0, 8);
    m.step = (m.step + (Math.min(this.speed, 7) * dt * Math.PI * 2) / STRIDE) % (Math.PI * 2);
    let yaw = 0;
    if (m.near) { const c = this.people.camera.position; yaw = Math.atan2(c.x - this.position.x, c.z - this.position.z) - this.root.rotation.y; yaw = Math.max(-0.5, Math.min(0.5, Math.atan2(Math.sin(yaw), Math.cos(yaw)))); }
    to('turn', yaw, 4); to('tilt', m.thinking ? 0.07 : 0, 4); to('look', m.thinking ? Math.sin(m.t * 2.4) : 0, 7);
    const swing = Math.sin(m.step) * 0.62 * m.going, hop = Math.abs(Math.cos(m.step)) * 0.045 * m.going, beat = Math.sin(m.t * 9) * m.lively;
    parts.Foot_Inner_L.rotation.x = parts.Foot_Outer_R.rotation.x = swing + TUCK * m.flying; parts.Foot_Inner_R.rotation.x = parts.Foot_Outer_L.rotation.x = -swing + TUCK * m.flying;
    // Breathing and talking squash the shell a little, never so far that the feet leave the ground.
    this.body.scale.set(SIZE * (1 - 0.012 * beat), SIZE * (1 + 0.008 * Math.sin(m.t * 2) + 0.022 * beat), SIZE); this.body.position.y = hop;
    this.body.rotation.set(0.05 * m.going + LEAN * m.flying, m.turn, m.tilt * Math.sin(m.t * 1.3) + 0.035 * Math.sin(m.step) * m.going);
    const wave = 0.18 * Math.sin(m.t * 6.3) * m.lively, idle = 0.05 * Math.sin(m.t * 2);
    parts.Arm_L.rotation.set(0, -0.35 * swing, idle + wave + 0.12 * m.lively + 0.22 * m.flying); parts.Arm_R.rotation.set(0, -0.35 * swing, -idle + 0.18 * Math.sin(m.t * 5.1 + 1) * m.lively - 0.12 * m.lively - 0.22 * m.flying);
    if ((m.blink -= dt) < -0.14) m.blink = 1.8 + 3.5 * Math.random();
    const open = m.blink < 0 ? Math.max(0.08, 1 - 0.92 * Math.sin((-m.blink / 0.14) * Math.PI)) : 1;
    for (const n of ['Eye_L', 'Eye_R']) { parts[n].scale.y = rest[n].size.y * open; parts[n].position.x = rest[n].at.x + 0.035 * m.look; }
  }
}
Clawd.prototype.face = Person.prototype.face; Clawd.prototype.follow = Person.prototype.follow; Clawd.prototype.stride = Person.prototype.stride;

/** Claude, as Clawd if the model is here and has the parts this file moves. Each gets a copy, because everyone in a meeting has a Claude. */
export function makeClaude(people, scene, model) {
  if (!model || PARTS.some((n) => !model.getObjectByName(n))) return people.make(LOOK, scene, people.Claude ?? Lantern);
  const claude = new Clawd(model.clone(true)); claude.people = people; scene.add(claude.root); people.all.add(claude);
  return claude;
}
