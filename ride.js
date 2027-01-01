// The flying carpet, or the board in its place (board.js), whoever stands on it, and Claude on jets beside it. flight.js decides where it goes.
import * as THREE from 'three';
import { Flight, SPRINT } from './flight.js';

const LONG = 2.7, BROAD = 1.75, UP = new THREE.Vector3(0, 1, 0), BACKPACK = [[-0.12, 1.2, -0.2], [0.12, 1.2, -0.2]];      // where the jets sit if a companion doesn't say
const ease = (dt, pace) => 1 - Math.exp(-dt * pace);

/** A woven pattern in the city's colours. */
function weave() {
  const c = document.createElement('canvas'), w = c.width = 512, h = c.height = 790, g = c.getContext('2d');
  const frame = (by, color) => { g.fillStyle = color; g.fillRect(by, by, w - 2 * by, h - 2 * by); };
  const diamond = (x, y, a, b, color) => { g.fillStyle = color; g.beginPath(); g.moveTo(x, y - b); g.lineTo(x + a, y); g.lineTo(x, y + b); g.lineTo(x - a, y); g.fill(); };
  frame(0, '#f2bd4e'); frame(14, '#0a377d'); frame(70, '#f2bd4e'); frame(80, '#b8143f');
  for (let x = 42; x < w; x += 42.8) for (const y of [42, h - 42]) { diamond(x, y, 15, 19, '#46c3d7'); diamond(x, y, 6, 8, '#fff4d9'); }
  for (let y = 84.8; y < h - 60; y += 44.3) for (const x of [42, w - 42]) { diamond(x, y, 19, 15, '#46c3d7'); diamond(x, y, 8, 6, '#fff4d9'); }
  for (const [a, b, color] of [[150, 255, '#f2bd4e'], [138, 238, '#0a377d'], [98, 170, '#46c3d7'], [84, 148, '#fff4d9'], [56, 98, '#b8143f'], [24, 42, '#f2bd4e']]) diamond(w / 2, h / 2, a, b, color);
  for (const [x, y] of [[126, 132], [w - 126, 132], [126, h - 132], [w - 126, h - 132]]) { diamond(x, y, 34, 44, '#f2bd4e'); diamond(x, y, 20, 26, '#0a377d'); }
  g.globalAlpha = 0.07; g.fillStyle = '#000000'; for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1.6);        // threads
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return map;
}

let pattern = null;
/** The carpet lying flat, for someone else to ride on. */
export function rug() { const mesh = new THREE.Mesh(new THREE.PlaneGeometry(BROAD, LONG).rotateX(-Math.PI / 2).rotateY(Math.PI), new THREE.MeshStandardMaterial({ map: pattern ??= weave(), roughness: 0.95, side: THREE.DoubleSide })); mesh.castShadow = true; return mesh; }

export class Ride {
  constructor(scene, tall, bounds, calm, ground = () => 0, board = null) {
    Object.assign(this, { flight: new Flight(tall, bounds, ground), ground, calm, t: 0, open: 0, lean: 0, aboard: false, posed: new Map(), beside: null, burn: 0 });
    this.carpet = new THREE.Group(); this.carpet.rotation.order = 'YXZ'; this.carpet.visible = false; scene.add(this.carpet);
    const cloth = new THREE.PlaneGeometry(BROAD, LONG, 14, 26).rotateX(-Math.PI / 2).rotateY(Math.PI); this.rest = cloth.attributes.position.array.slice();
    this.cloth = new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ map: pattern ??= weave(), roughness: 0.95, side: THREE.DoubleSide })); this.cloth.castShadow = this.cloth.receiveShadow = true; this.cloth.frustumCulled = false;
    const n = 23; this.tassels = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.008, 0.024, 0.2, 6).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f2bd4e', roughness: 0.9 }), n * 2);
    this.fringe = Array.from({ length: n * 2 }, (_, i) => ({ x: ((i % n) / (n - 1) - 0.5) * (BROAD - 0.05), z: (i < n ? 1 : -1) * LONG / 2, end: i < n ? 1 : -1 })); this.tassels.castShadow = true; this.tassels.frustumCulled = false;
    this.wind = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, 0.014, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, fog: false }), 34); this.wind.frustumCulled = false;
    this.gusts = Array.from({ length: 34 }, () => { const a = Math.random() * Math.PI * 2, r = 2.6 + Math.random() * 4.5; return { x: Math.cos(a) * r, y: 1 + Math.sin(a) * r * 0.7, z: Math.random() * 30 - 15, long: 1.2 + Math.random() * 2.2 }; });
    this.make = board ?? rug; this.board = board?.() ?? null;
    if (this.board) this.carpet.add(this.board, this.wind); else this.carpet.add(this.cloth, this.tassels, this.wind);
    // The jets: a casing, and a flame in a flame.
    this.jets = new THREE.Group(); this.jets.visible = false;
    const casing = new THREE.MeshStandardMaterial({ color: '#2f5fae', roughness: 0.4, metalness: 0.4 }), fire = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, fog: false });
    const shell = new THREE.CylinderGeometry(0.055, 0.075, 0.24, 20), cone = new THREE.ConeGeometry(1, 1, 18, 1, true).rotateX(Math.PI).translate(0, -0.5, 0), outer = fire('#ff7a1a', 0.62), inner = fire('#fff1b8', 0.95);
    this.jet = () => { const j = new THREE.Group(), body = new THREE.Mesh(shell, casing), a = new THREE.Mesh(cone, outer), b = new THREE.Mesh(cone, inner); body.castShadow = true; a.position.y = b.position.y = -0.11; j.add(body, a, b); j.flames = [a, b]; this.jets.add(j); };
  }
  get on() { return this.aboard; }
  get speed() { return this.on ? Math.abs(this.flight.v) : 0; }
  /** How far above the ground. */
  get up() { const f = this.flight; return Math.max(0, f.y - this.ground(f.x, f.z)); }
  /** How high what you stand on is. A board hangs over the ground, and folds away under you as you land. */
  get deck() { return this.flight.y - 0.05 + (this.board ? 0.2 * this.clear : 0); }
  get clear() { return Math.min(1, this.up / 0.6); }
  /** From 0 to 1, for widening the view. */
  get rush() { return this.calm.matches ? 0 : Math.min(1, Math.max(0, (this.speed - 16) / (SPRINT - 16))); }

  start(you) { this.aboard = true; this.flight.start(you.position.x, you.position.z, you.heading); this.turned = this.flight.yaw; this.beside = null; this.carpet.visible = true; }
  /** Off at once: you are going somewhere else, or have landed. */
  stop(you, companion) {
    this._relax(); this.aboard = false; this.flight.stop();
    you.position.y = this.ground(you.position.x, you.position.z); you.root.rotation.x = you.root.rotation.z = 0; you.pace = 0; you.surfing = false;
    companion.position.y = this.ground(companion.position.x, companion.position.z); companion.root.rotation.x = companion.root.rotation.z = 0;
    if (this.beside) { companion.fly?.(false); companion.path = null; this.beside = null; }
    this.jets.removeFromParent();                                       // whoever comes back into view has everything they carry shown
  }

  /** Move the carpet with its rider. Returns true on landing. */
  step(dt, you, controls) {
    this._relax();
    const f = this.flight, down = f.step(dt, controls);
    if (!down) { you.position.set(f.x, f.y, f.z); you.heading = f.yaw; you.play('Idle'); }
    this.lean += (Math.min(0.2, Math.max(-0.12, f.v * 0.0045 - f.rise * 0.012)) - this.lean) * ease(dt, 4);
    return down;
  }

  /** Claude keeps level with you on the right, swinging wide in a turn, and faces you to talk. */
  escort(dt, you, companion, talking) {
    const f = this.flight, p = companion.position;
    companion.root.rotation.order = 'YXZ';
    if (!this.beside || this.jets.parent !== companion.root) { companion.root.add(this.jets); companion.fly?.(true); companion.path = null; }
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    if (!this.beside) { const x = p.x - f.x, z = p.z - f.z; this.beside = new THREE.Vector3(x * c - z * s, p.y - f.y, x * s + z * c); if (this.beside.length() > 12) this.beside.set(-2, -1, 0); }       // set off from where Claude stands
    const bob = Math.sin(this.t * 2.1) * 0.12, swing = Math.sin(this.t * 0.9) * 0.18, grounded = f.mode === 'land' || f.mode === 'rise';
    const want = new THREE.Vector3(-2.15 + swing + f.bank * 0.9, (grounded ? 0.05 : 0.25) + bob - f.rise * 0.03, 0.55 - Math.min(1, f.v * 0.02) + Math.cos(this.t * 0.7) * 0.15);
    this.beside.lerp(want, ease(dt, talking ? 2 : 3.2));
    const { x, y, z } = this.beside; p.set(f.x + x * c + z * s, 0, f.z - x * s + z * c); p.y = Math.max(this.ground(p.x, p.z), f.y + y);
    companion.play('Idle');
    if (talking) companion.face(you.position.x, you.position.z); else companion.heading = f.yaw;
    const tilt = talking ? 0 : 1;
    companion.root.rotation.x += (tilt * Math.min(0.62, Math.max(-0.2, f.v * 0.014)) - companion.root.rotation.x) * ease(dt, 4);
    companion.root.rotation.z += (tilt * -f.bank * 0.9 - companion.root.rotation.z) * ease(dt, 4);
    this._burn(dt, companion);
  }
  _burn(dt, companion) {
    const at = companion.jetsAt?.length ? companion.jetsAt : BACKPACK, f = this.flight, high = companion.position.y - this.ground(companion.position.x, companion.position.z) > 0.06;
    while (this.jets.children.length < at.length) this.jet();
    this.burn += (0.32 + this.speed * 0.011 + Math.max(0, f.rise) * 0.035 - this.burn) * ease(dt, 6); this.jets.visible = high;
    this.jets.children.forEach((j, i) => {
      j.visible = i < at.length; if (!j.visible) return;
      j.position.set(...at[i]); if (at !== BACKPACK) j.position.y -= 0.04;                      // under the soles
      const flick = 1 + 0.16 * Math.sin(this.t * 47 + i * 2) + 0.1 * Math.sin(this.t * 71 + i);
      j.flames[0].scale.set(0.07, this.burn * flick, 0.07); j.flames[1].scale.set(0.04, this.burn * 0.55 * flick, 0.04);
    });
  }

  /** Draw it. Call this after the people have been posed for the frame. */
  draw(dt, you) {
    this.t += dt; const f = this.flight, on = this.on, { carpet } = this;
    this.open += ((on ? 1 : 0) - this.open) * ease(dt, on ? 7 : 5);
    carpet.visible = on || this.open > 0.03;
    if (!carpet.visible) return;
    if (on) { carpet.position.set(f.x, this.deck, f.z); carpet.rotation.set(this.lean, f.yaw, -f.bank * (this.board ? 1.15 : 1)); } else { carpet.position.y = this.ground(carpet.position.x, carpet.position.z) + 0.04; carpet.rotation.x *= 0.8; carpet.rotation.z *= 0.8; }
    carpet.scale.set(Math.min(1, this.open * 1.6), 1, Math.max(0.02, this.open));                     // it rolls out and in
    if (this.board) { const k = Math.max(0.02, Math.min(this.open, on ? this.clear : this.open * 0.3)); this.board.scale.set(1, k, k); this.board.draw(this.t, this.speed); } else this._wave();
    const m = new THREE.Matrix4();
    this.wind.material.opacity = 0.42 * this.rush; this.wind.visible = this.rush > 0.02;
    if (this.wind.visible) { this.gusts.forEach((g, i) => { g.z -= this.speed * dt * 0.9; if (g.z < -15) g.z += 30; this.wind.setMatrixAt(i, m.makeScale(1, 1, g.long).setPosition(g.x, g.y, g.z)); }); this.wind.instanceMatrix.needsUpdate = true; }
    if (on) this._stand(you);
  }
  /** Ripple the cloth and the fringe. */
  _wave() {
    const at = this.cloth.geometry.attributes.position, high = Math.min(1, this.up / 1.5), pace = 3.2 + this.speed * 0.16, size = (0.05 + Math.min(0.05, this.speed * 0.0012)) * high;
    const wave = (x, z) => { const edge = Math.min(1, Math.hypot(x / (BROAD / 2), z / (LONG / 2))) ** 2; return size * (0.15 + edge) * (Math.sin(z * 2.7 + this.t * pace) + 0.45 * Math.sin(x * 3.6 - this.t * pace * 0.7)) + high * 0.2 * Math.max(0, z / (LONG / 2) - 0.55) ** 1.5; };
    for (let i = 0; i < at.count; i++) at.setY(i, wave(this.rest[i * 3], this.rest[i * 3 + 2]));
    at.needsUpdate = true; this.cloth.geometry.computeVertexNormals();
    const m = new THREE.Matrix4(); this.fringe.forEach((t, i) => this.tassels.setMatrixAt(i, m.makeRotationY(t.end > 0 ? Math.PI : 0).setPosition(t.x, wave(t.x, t.z), t.z + t.end * 0.1))); this.tassels.instanceMatrix.needsUpdate = true;
  }
  /** Give the bones back as the clip left them. The clip only writes those that move, so a turn left in place would add up. */
  _relax() { for (const [b, was] of this.posed) b.quaternion.copy(was); this.posed.clear(); }
  /** Standing side-on like a surfer, knees bent, arms out. The clip has just posed the bones; this turns them from there. */
  _stand(you) {
    const { root } = you, k = Math.min(1, this.up / 1.5), f = this.flight;
    root.rotation.order = 'YXZ';
    root.quaternion.copy(this.carpet.quaternion).multiply(side.setFromAxisAngle(UP, (this.board ? -1.2 : -0.95) * k));
    if (!you.headMesh) { you.surfing = true; root.position.y = this.deck; return; }                        // a robot keeps its own balance
    you.bones ??= Object.fromEntries(you.headMesh.skeleton.bones.map((b) => [b.name, b]));
    root.updateMatrixWorld(true);
    const w = Math.sin(this.t * 1.7) * 0.05, reach = f.bank * 0.5, low = k * (0.32 + 0.25 * this.rush);
    const turn = (name, x, y, z) => { const b = you.bones[name]; if (!b) return; if (!this.posed.has(b)) this.posed.set(b, b.quaternion.clone()); root.getWorldQuaternion(whole); b.parent.getWorldQuaternion(above); above.premultiply(whole.invert()); b.quaternion.premultiply(above.clone().invert().multiply(side.setFromEuler(euler.set(x, y, z))).multiply(above)); b.updateMatrixWorld(true); };
    turn('leg_L', -low * 0.9, 0, k * 0.34); turn('shin_L', low * 1.7, 0, 0); turn('leg_R', -low * 0.9, 0, -k * 0.34); turn('shin_R', low * 1.7, 0, 0);
    turn('arm_L', 0, 0, k * (1.05 + w + reach)); turn('fore_L', 0, 0, k * 0.15); turn('arm_R', 0, 0, -k * (1.05 - w - reach)); turn('fore_R', 0, 0, -k * 0.15);
    turn('head', 0, k * 0.8, 0);
    root.position.y = f.y - 0.05 - 0.5 * (1 - Math.cos(low * 0.9)) - 0.04 * k;
  }
}
const side = new THREE.Quaternion(), above = new THREE.Quaternion(), whole = new THREE.Quaternion(), euler = new THREE.Euler();
