// The donkey at a queue. It carries the work that waits: every roll of paper in its baskets is one job that nobody has taken yet.
// With nothing to carry it grazes, and when the queue is stopped it hangs its head.
import * as THREE from 'three';
import { NOISE } from './faces.js';
import { Person } from './people.js';

export const MODEL = 'assets/donkey.glb';
const WALK = 1.15, ROLLS = 48, BACK = 'Torso';            // WALK is the speed in metres a second that the clip was drawn for
const SPOTS = [[7.5, 12.8], [12.5, 14.5], [16.5, 12], [4, 16.5]];          // from the queue, and the first is where it waits with work

/** What the donkey does, from how things stand at the queue. */
export const moodOf = ({ runs, waiting }) => (!runs ? 'Droop' : waiting ? 'Wait' : 'Graze');
/** What there is to say about its load. `hands` is whether anyone is there to take it. */
export function loadOf({ runs, waiting, hands, lost }, { roll = 'roll of paper', baskets = 'baskets' } = {}) {
  if (!runs) return { title: 'The queue is stopped', text: `No work can be loaded until it runs again.${lost ? ` What was in the ${baskets} is gone, because it was only ever in memory.` : waiting ? ` ${waiting === 1 ? 'The job' : `The ${waiting} jobs`} in the ${baskets} can't be taken out either.` : ''}` };
  if (!waiting) return { title: 'Nothing is waiting', text: `The ${baskets} are empty, so every job that came in has been taken. New work is loaded here until somebody is free to do it.` };
  return { title: waiting === 1 ? '1 job is waiting' : `${waiting} jobs are waiting`, text: `Each ${roll} in the ${baskets} is a job that has come in and that nobody has started yet.${hands ? '' : ' Nobody is there to take them, so the load can only grow.'}` };
}

/** Short hair, which lies back along the body and down the legs. Blanket and baskets have none. */
function furry(material) {
  material.roughness = 0.9;
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRest; ${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
      float coat = 1. - vColor.a, leg = 1. - smoothstep(.62, .8, vRest.y), soft = 1. - smoothstep(.002, .012, length(fwidth(vRest)));
      vec3 lie = mix(vec3(330., 300., 46.), vec3(330., 42., 330.), leg);
      float hairs = n3(vRest * lie + n3(vRest * 22.) * 2.) * .6 + n3(vRest * lie * 2.1) * .4, patch_ = n3(vRest * 9.) * .6 + n3(vRest * 27.) * .4;
      diffuseColor.rgb *= 1. + coat * ((hairs - .5) * .75 * soft + (patch_ - .5) * .22);`);
  };
  material.customProgramCacheKey = () => 'fur';
  return material;
}

/** How a beast of burden behaves at a queue, whatever its body: `move` is what moves that, and `rolls` its load. */
export const hauling = (Body) => class extends Body {
  settle({ nav, x, z }) {
    this.nav = nav; this.spots = SPOTS.map(([dx, dz]) => nav.centre(nav.open(x + dx, z + dz)));
    this.position.set(this.spots[0].x, 0, this.spots[0].z); this.home = this.heading = this.root.rotation.y = -1.15; this.path = null; this.rest = 8;
    this.solid = [0.45, -0.45].map((ahead) => ({ ahead, root: this.root, position: new THREE.Vector3() }));                              // longer than it is wide
  }

  /** `state` is how things stand at the queue, `you` where you are, and `held` whether you are looking at its load. */
  step(dt, state, you, held) {
    const { position: p } = this, mood = moodOf(state), near = Math.hypot(you.x - p.x, you.z - p.z) < 4.5; this.rolls.count = Math.min(ROLLS, state.waiting);
    if (!held && !this.path?.length) {
      // With work on its back it stands where the workers come. Otherwise it goes from one place to another now and then.
      const back = mood === 'Wait' && Math.hypot(this.spots[0].x - p.x, this.spots[0].z - p.z) > 0.5;
      if (back || (mood === 'Graze' && !near && (this.rest -= dt) < 0)) { this.rest = 14 + 20 * Math.random(); const other = this.spots.filter((s) => Math.hypot(s.x - p.x, s.z - p.z) > 1); this.path = this.nav.path(p, back ? this.spots[0] : other[Math.floor(Math.random() * other.length)]); }
    }
    const off = () => Math.atan2(Math.sin(this.heading - this.root.rotation.y), Math.cos(this.heading - this.root.rotation.y));
    if (!held && !near && this.path?.length && mood !== 'Droop') {
      const go = WALK * Math.max(0.12, Math.cos(Math.min(1.5, Math.abs(off()))));                                                        // it walks round a bend, not sideways
      if (Person.prototype.follow.call(this, dt, go, true)) { this.path = null; if (mood === 'Wait') this.heading = this.home; } this.play('Walk', Math.max(0.5, go));
    } else this.play(mood === 'Graze' && (held || near) ? 'Idle' : mood);
    this.root.rotation.y += Math.max(-1.6 * dt, Math.min(1.6 * dt, off()));
    for (const s of this.solid) s.position.set(p.x + Math.sin(this.root.rotation.y) * s.ahead, 0, p.z + Math.cos(this.root.rotation.y) * s.ahead);
    const far = Math.hypot(you.x - p.x, you.z - p.z) > 130; this.root.visible = !far; if (!far) this.move(dt);
  }
};

class Animal {
  constructor(gltf, { scene, nav, x, z }) {
    this.root = gltf.scene; this.tall = 1.6; this.frame = { tall: 1.75, wide: 2.3 };
    this.mixer = new THREE.AnimationMixer(this.root); this.actions = Object.fromEntries(gltf.animations.map((c) => [c.name, this.mixer.clipAction(c)]));
    let skin; this.root.traverse((o) => { if (o.isSkinnedMesh) { skin = o; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; furry(o.material); } });
    const { bones, boneInverses } = skin.skeleton, at = bones.findIndex((b) => b.name === BACK);
    // The load hangs from the back, but is placed as if the animal stood at rest.
    const load = new THREE.Group(); load.matrixAutoUpdate = false; load.matrix.copy(boneInverses[at]).multiply(skin.bindMatrix); bones[at].add(load);
    this.rolls = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.018, 0.018, 0.3, 10), new THREE.MeshStandardMaterial({ color: '#fffdf4', roughness: 0.75 }), ROLLS);
    for (let i = 0; i < ROLLS; i++) {
      const side = i % 2 ? 1 : -1, n = Math.floor(i / 2), row = (n * 7) % 24, k = (a) => ((i * a) % 11) / 11 - 0.5;                   // spread over the basket, not filled from one end
      this.rolls.setMatrixAt(i, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.2 * k(5), 0, 0.1 * k(3))).setPosition(side * 0.335 + ((row % 4) - 1.5) * 0.034, 0.96 + 0.07 * k(7), (Math.floor(row / 4) - 2.5) * 0.054));
    }
    this.rolls.count = 0; this.rolls.castShadow = true; this.rolls.frustumCulled = false; load.add(this.rolls);
    this.settle({ nav, x, z }); this.clip = null; this.play('Graze'); this.mixer.update(Math.random() * 3); scene.add(this.root);
  }
  get position() { return this.root.position; }
  move(dt) { this.mixer.update(dt); }
  close() {}
  say() {}
  /** Between its head and its load, because you come to see both. */
  gazeFrom(at) { const r = this.root.rotation.y, { x, z } = this.position; return at.set(x + 0.3 * Math.sin(r), 1.05, z + 0.3 * Math.cos(r)); }
  play(name, speed = WALK) {
    if (name === 'Walk') this.actions.Walk.timeScale = speed / WALK;
    if (this.clip === name) return;
    const last = this.actions[this.clip]; this.actions[name].reset().setEffectiveWeight(1).fadeIn(last ? 0.45 : 0).play(); last?.fadeOut(0.45); this.clip = name;
  }
}
export const Donkey = hauling(Animal);
