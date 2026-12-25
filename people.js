// Everyone in the city shares one skeleton. A role picks the costume, colours pick the person.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const SKIN = ['#f1c7a5', '#d99b75', '#a9714c', '#7a4d33', '#e8b48f'];
const HAIR = ['#2b211c', '#5b3a24', '#8d8f96', '#a8552e', '#16171c'];
const COAT = ['#2f5fae', '#2b8aa0', '#5a6fb0', '#3d4f78', '#7d8fb3', '#23697d'];
export const ROLES = {
  you: { parts: ['you__kit', 'short__hair'], coat: '#f3f6fc', trousers: '#2f5fae', skin: '#d99b75', hair: '#2b211c' },
  courier: { parts: ['courier__kit', 'short__hair'], coat: '#0a377d', trousers: '#26324a', skin: '#a9714c', hair: '#16171c' },
  harbour: { parts: ['harbour__kit'], coat: '#1d4d6b', trousers: '#16264a', skin: '#e8b48f' },
  gate: { parts: ['gate__kit'], coat: '#0a377d', trousers: '#26324a', skin: '#7a4d33' },
  desk: { parts: ['desk__kit', 'bun__hair'], coat: '#46c3d7', trousers: '#26324a', skin: '#f1c7a5', hair: '#a8552e' },
  sorting: { parts: ['sorting__kit', 'short__hair'], coat: '#f3f6fc', trousers: '#0a377d', skin: '#d99b75', hair: '#8d8f96' },
  clock: { parts: ['clock__kit', 'short__hair'], coat: '#3d4f78', trousers: '#111827', skin: '#f1c7a5', hair: '#8d8f96' },
  records: { parts: ['glasses__kit', 'bun__hair'], coat: '#5a6fb0', trousers: '#26324a', skin: '#7a4d33', hair: '#16171c' },
  archive: { parts: ['robe__kit', 'glasses__kit', 'bun__hair'], coat: '#0a377d', trousers: '#0a377d', skin: '#e8b48f', hair: '#8d8f96' },
  foreman: { parts: ['foreman__kit'], coat: '#2f5fae', trousers: '#26324a', skin: '#a9714c' },
};
/** A worker of a workshop, always the same one for the same name. */
export function workerLook(name) {
  let h = 7;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pick = (list, salt) => list[Math.floor(h / salt) % list.length];
  return { parts: [h % 2 ? 'bun__hair' : 'short__hair', ...(h % 5 === 0 ? ['glasses__kit'] : [])], coat: pick(COAT, 3), trousers: '#26324a', skin: pick(SKIN, 11), hair: pick(HAIR, 29) };
}

const SPEED = { Walk: 1.7, Run: 4.1, Carry: 1.7, CarryRun: 3.8 };   // metres per second the clip was drawn for

export class People {
  constructor(gltf) { this.gltf = gltf; this.materials = new Map(); this.all = new Set(); }

  _material(source, color) {
    const key = source.name + color;
    if (!this.materials.has(key)) { const m = source.clone(); m.color.set(color); this.materials.set(key, m); }
    return this.materials.get(key);
  }

  make(look, scene) {
    const person = new Person(SkeletonUtils.clone(this.gltf.scene), this);
    person.dress(look);
    scene.add(person.root);
    this.all.add(person);
    return person;
  }
}

class Person {
  constructor(root, people) {
    this.root = root; this.people = people;
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = Object.fromEntries(people.gltf.animations.map((c) => [c.name, this.mixer.clipAction(c)]));
    this.clip = null; this.heading = 0; this.path = null; this.speed = 0;
    root.scale.setScalar(1.04);
    root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; o.userData.first = o.material; } });
    this.play('Idle');
    this.mixer.update(Math.random() * 3);
  }

  get position() { return this.root.position; }

  dress(look) {
    this.look = look;
    const show = new Set(['base', ...look.parts]);
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      const group = [...(this._groups ??= new Set(['base', ...['bun__hair', 'short__hair', 'clock__kit', 'courier__kit', 'desk__kit', 'foreman__kit', 'gate__kit', 'glasses__kit', 'harbour__kit', 'paper__kit', 'robe__kit', 'sorting__kit', 'you__kit']]))]
        .find((g) => o.name === g || o.name.startsWith(g + '_') || o.parent?.name === g);
      o.userData.group = group;
      o.visible = show.has(group);
      const name = o.userData.first.name;
      o.material = look[name] ? this.people._material(o.userData.first, look[name]) : o.userData.first;
    });
  }

  carry(on) { this.root.traverse((o) => { if (o.isMesh && o.userData.group === 'paper__kit') o.visible = on; }); this.carrying = on; }

  play(name, speed) {
    const next = this.actions[name];
    if (speed !== undefined && SPEED[name]) next.timeScale = speed / SPEED[name];
    if (this.clip === name) return;
    const last = this.actions[this.clip];
    next.reset().setEffectiveWeight(1).fadeIn(last ? 0.18 : 0).play();
    last?.fadeOut(0.18);
    this.clip = name;
  }

  face(x, z) { this.heading = Math.atan2(x - this.position.x, z - this.position.z); }

  /** Walk along points. Returns true once there. */
  follow(dt, speed) {
    if (!this.path?.length) return true;
    let left = speed * dt;
    const p = this.position;
    while (left > 0 && this.path.length) {
      const to = this.path[0], dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz);
      if (d > 0.05) this.heading = Math.atan2(dx, dz);
      if (d <= left) { p.x = to.x; p.z = to.z; left -= d; this.path.shift(); } else { p.x += (dx / d) * left; p.z += (dz / d) * left; left = 0; }
    }
    const fast = speed > 2.6;
    this.play(this.carrying ? (fast ? 'CarryRun' : 'Carry') : fast ? 'Run' : 'Walk', speed);
    return !this.path.length;
  }

  update(dt) {
    let turn = this.heading - this.root.rotation.y;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.root.rotation.y += turn * Math.min(1, dt * 11);
    this.mixer.update(dt);
  }
}
