// Everyone on the circuit board is a robot. They stand in for people.js there: made, dressed, walked and talked to in the same way, so the rest of the page needn't know.
// robot-plan.js says which robot somebody is, and robot-body.js builds it. This file paints them and moves them: rolling wheels, legs that find the ground, hands that reach what they hold.
import * as THREE from 'three';
import { beside } from './companion.js';
import { hauling } from './donkey.js';
import { NOISE, portrait } from './faces.js';
import { Person } from './people.js';
import { build, crawler } from './robot-body.js';
import { robotOf } from './robot-plan.js';

const clock = { value: 0 }, LOUD = { '-': 0.06, m: 0.2, f: 0.3, a: 1, o: 0.85, u: 0.6, i: 0.7, e: 0.8 };   // how bright each sound is. speak.py says which letter is which
const GLASS = new THREE.MeshStandardMaterial({ color: '#cfe9ff', transparent: true, opacity: 0.17, roughness: 0.04, metalness: 0.3, depthWrite: false });
const WALKS = ['Walk', 'Run', 'Carry', 'CarryRun'], QUICKEST = 3.2;       // steps a second. Faster than that, only the steps get longer

/** Painted plates, worn at the edges and grimy low down, bare metal, rubber, glass and lights, all in one material. Each robot has its own, for its voice and its tracks. */
export function shell() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 }), own = m.userData.own = { talk: { value: 0 }, roll: { value: 0 }, power: { value: 1 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own, { clock, portrait });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 sheet; attribute float made; varying vec3 vSheet, vRest; varying float vMade;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSheet = sheet; vMade = made; vRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vSheet, vRest; varying float vMade; uniform float talk, roll, power, clock, portrait; float rough_ = .5, metal_ = 0., lit_ = 0.; ${NOISE}
      float r1(float x){ return fract(sin(x * 91.7) * 43758.5); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        int is = int(vMade + .5); float fine = length(fwidth(vRest)), near_ = 1. - smoothstep(.002, .009, fine), part = floor(vSheet.z + .5); vec3 base = diffuseColor.rgb;
        float blot = n3(vRest * 9. + part) * .6 + n3(vRest * 31. + part) * .4, speck = n3(vRest * 190. + part);
        float bend = length(fwidth(normalize(vNormal))) / max(fine, 1e-5);                                    // how sharply the surface turns: edges lose their paint first
        if (is == 0) {
          vec2 q = vSheet.xy / vec2(.13, .1); q.x += r1(floor(q.y) + part) * .7; vec2 cell = floor(q), f = abs(fract(q) - .5) * vec2(.13, .1), w = fwidth(vSheet.xy); float tint = r1(cell.x * 3.1 + cell.y * 17.3 + part);
          vec2 gap = vec2(.065, .05) - f; float line = (1. - smoothstep(.0008, .0016 + w.x, gap.x)) * step(.45, r1(cell.y + part * 2.)) + (1. - smoothstep(.0008, .0016 + w.y, gap.y)); line = min(line, 1.) * near_ * step(length(w), fine * 3.);
          float rivet = (1. - smoothstep(.0022, .003, length(gap - .009))) * near_ * step(.5, tint);
          base *= .93 + .13 * tint; base *= .8 + .3 * blot; base = mix(base, base * .3, line * .75); base = mix(base, base * 1.25, rivet * .5);
          float streak = n3(vec3(vRest.x * 60., vRest.y * 5., vRest.z * 60.) + part), low = smoothstep(.1, -.25, vRest.y); base *= 1. - (.16 + .2 * low) * smoothstep(.45, .85, streak); base = mix(base, vec3(.11, .085, .06), .28 * low * blot);
          float worn = smoothstep(18., 70., bend) * smoothstep(.34, .6, blot + .25 * speck) + smoothstep(.79, .81, n3(vRest * 62. + part * 3.) * .75 + blot * .25); worn = clamp(worn, 0., 1.);
          base = mix(base * .74, vec3(.36, .37, .39), worn); rough_ = mix(.46 + .25 * blot, .36, worn); metal_ = .55 * worn;
        } else if (is == 1) { base *= .78 + .4 * blot; rough_ = .28 + .3 * blot; metal_ = .9; }
        else if (is == 2) { base *= .8 + .5 * speck * near_ + .3 * blot; rough_ = .85; }
        else if (is == 3) { rough_ = .06; metal_ = .1; }
        else if (is == 4) lit_ = 1.5;
        else if (is == 5) lit_ = .1 + 1.9 * talk * (.35 + .65 * n3(vec3(vRest.x * 150., clock * 11., 3.)));
        else if (is == 6) { float pad = smoothstep(.34, .42, abs(fract((vSheet.y + roll) / .05) - .5)); base *= mix(1.5, .35, pad) * (.8 + .4 * blot); rough_ = .8; }
        else lit_ = .9 + .35 * sin(clock * 9. + part) * n3(vec3(clock * 5., part, 1.));
        diffuseColor.rgb = lit_ > 0. ? vec3(.02) : base; lit_ *= power;
      }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough_;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal_;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * lit_;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec3 key = normalize(vec3(-.55, .5, .7)), half_ = normalize(key + normalize(vViewPosition)); float rim = pow(1. - max(0., dot(normal, normalize(vViewPosition))), 3.);
        reflectedLight.directDiffuse += diffuseColor.rgb * (1. - metal_ * .6) * (portrait * .2 * max(0., dot(normal, key) * .8 + .2) + .1) + vec3(.1, .2, .3) * rim * .22;
        reflectedLight.directSpecular += (portrait + .2) * .16 * pow(max(0., dot(normal, half_)), mix(90., 8., rough_)) * vec3(1., .97, .92); }`);
  };
  m.customProgramCacheKey = () => 'robot'; return m;
}
/** A light in the colour of a borough: the same hue, but bright and a little pale. */
const shine = (color) => { const c = new THREE.Color(color), h = c.getHSL({}); return `#${c.setHSL(h.h, Math.min(1, 0.3 + h.s), 0.72).getHexString()}`; };

export class Robots {
  constructor() { this.all = new Set(); this.shapes = new Map(); this.Claude = Claude; }
  plan(look) { const plan = robotOf(look); return { ...plan, light: plan.light ?? shine(plan.trim) }; }
  /** The body for a plan, kept while it is likely to be needed again. */
  shape(plan) {
    const key = JSON.stringify(plan), had = this.shapes.get(key); if (had) { this.shapes.delete(key); this.shapes.set(key, had); return had; }
    const made = build(plan); this.shapes.set(key, made);
    if (this.shapes.size > 70) for (const [k, old] of this.shapes) { if ([...this.all].some((r) => r.body === old)) continue; old.geometry.dispose(); this.shapes.delete(k); break; }
    return made;
  }
  make(look, scene, Kind = Robot) { const robot = new Kind(this); robot.dress(look); scene.add(robot.root); this.all.add(robot); return robot; }
}

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), HIP = new THREE.Vector3(), END = new THREE.Vector3(), KNEE = new THREE.Vector3(), WAY = new THREE.Vector3(), POLE = new THREE.Vector3(), SEEN = new THREE.Vector3(), BASIS = new THREE.Matrix4();
/** Stand a bone so that it points from `a` to `b`, with its front towards `pole`. */
function point(bone, a, b, pole) { Y.copy(a).sub(b).normalize(); Z.copy(pole).addScaledVector(Y, -pole.dot(Y)).normalize(); X.crossVectors(Y, Z); bone.position.copy(a); bone.quaternion.setFromRotationMatrix(BASIS.makeBasis(X, Y, Z)); }
const soft = (x) => x * x * (3 - 2 * x), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), near0 = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Robot {
  constructor(robots) {
    this.people = robots; this.root = new THREE.Group(); this.mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), shell()); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.root.add(this.mesh);
    this.own = this.mesh.material.userData.own; this.heading = 0; this.path = null; this.clip = 'Idle'; this.speed = 0; this.near = null; this.carrying = false;
    this.mood = { t: 100 * Math.random(), step: Math.random(), going: 0, v: 0, push: 0, spin: 0, yaw: 0, pitch: 0, toTilt: 0, toYaw: 0, toPitch: 0, tilt: 0, wait: 0, blink: 2, talk: 0, beat: 0, loud: 0, want: 0, hold: 0, work: 0, tell: 0, reel: 0, low: 0, long: 0.5, x: 0, z: 0, yawed: 0, braced: 0, voice: null };
  }
  get position() { return this.root.position; }

  dress(look) {
    this.look = look; const plan = this.plan = this.people.plan(look), body = this.body = this.people.shape(plan); this.near = null;
    for (const b of Object.values(this.bones ?? {})) if (!b.parent?.isBone) b.removeFromParent();
    const bones = this.bones = Object.fromEntries(body.bones.map(({ name, at }) => { const b = new THREE.Bone(); b.name = name; b.position.fromArray(at); return [name, b]; }));
    for (const { name, parent } of body.bones) (parent ? bones[parent] : this.root).add(bones[name]);
    this.stood = Object.fromEntries(body.bones.map(({ name, at }) => [name, at])); this.mesh.geometry = body.geometry; this.mesh.skeleton?.dispose();
    this.mesh.bind(new THREE.Skeleton(Object.values(bones), Object.values(bones).map(() => new THREE.Matrix4())), new THREE.Matrix4());          // each point is kept as its bone sees it
    for (const { r, at, low } of body.glass) { const bubble = new THREE.Mesh(new THREE.SphereGeometry(r, 36, 20, 0, 2 * Math.PI, 0, Math.acos(low / r)), GLASS); bubble.position.fromArray(at); bones.head.add(bubble); }
    this.root.scale.setScalar(plan.size); this.tall = body.tall; this.frame = body.frame; this.position.label = this.tall + 0.5; this.carry(this.carrying); this.pose(0);
  }

  carry(on) { this.carrying = on; }
  play(name, speed = 0) { this.clip = name; this.speed = speed; }
  detail(on) { this.mesh.castShadow = on; }
  /** Whether you are talking to it. It is the same robot from close by, but it looks at you. */
  close(on) { this.near = on ? {} : null; if (!on) { this.mood.talk = 0; this.mood.voice = null; } }
  /** Light up the voice with a recording, or without one for about as long as it takes to say this. */
  say(text, voice = null) { this.mood.talk = voice ? 0 : Math.min(14, 0.6 + text.length * 0.055); this.mood.voice = voice; }
  gazeFrom(to) { const { head } = this.bones; head.updateWorldMatrix(true, false); return to.fromArray(this.body.face.eye).applyMatrix4(head.matrixWorld); }

  update(dt) { this.root.rotation.y += near0(this.heading - this.root.rotation.y) * Math.min(1, dt * 11); this.move(dt); }

  /** Everything that moves in a robot, from how far it really went since the last time. */
  move(dt) {
    const m = this.mood, { position: p, plan, body } = this, size = plan.size, ease = (rate) => Math.min(1, dt * rate), to = (key, want, rate) => { m[key] += (want - m[key]) * ease(rate); };
    clock.value = performance.now() / 1000; m.t += dt; const dx = p.x - m.x, dz = p.z - m.z, yaw = this.root.rotation.y, along = dx * Math.sin(yaw) + dz * Math.cos(yaw), far = Math.hypot(dx, dz), walks = WALKS.includes(this.clip), gone = walks && far < 2 + 30 * dt ? Math.sign(along || 1) * far : 0, spun = near0(yaw - m.yawed); m.x = p.x; m.z = p.z; m.yawed = yaw;
    const was = m.v; to('v', dt > 0 ? gone / dt : 0, 12); to('push', dt > 0 ? clamp((m.v - was) / dt / 12, -1, 1) : 0, 6); to('spin', dt > 0 ? clamp(spun / dt, -4, 4) : 0, 8); to('going', Math.min(1, Math.abs(m.v) * 1.6 + Math.abs(m.spin) * 0.35), 9);
    const feet = (Math.abs(gone) + Math.abs(spun) * 0.22) / size; m.long = body.stride * (1 + Math.min(0.9, Math.abs(m.v) / 5)); m.step = (m.step + Math.min(feet / m.long, QUICKEST * dt)) % 1; this.own.roll.value = (this.own.roll.value + gone / size) % 10;
    for (const { name, r } of body.wheels) this.bones[name].rotation.x = (this.bones[name].rotation.x + gone / size / r) % (2 * Math.PI);
    to('hold', this.carrying ? 1 : 0, 7); to('work', this.clip === 'Work' ? 1 : 0, 5); to('tell', this.clip === 'Tell' ? 1 : 0, 3); m.reel = (m.reel + dt * (0.5 + 3.5 * m.tell)) % 1000; to('low', this.clip === 'Graze' ? 0.55 : this.clip === 'Droop' ? 1 : 0, 3); to('braced', this.surfing ? 1 : 0, 5); this.own.power.value = 1 - 0.75 * (this.clip === 'Droop' ? m.low : 0);
    this._speak(dt, m, to); this._look(dt, m, to); this.pose(dt);
  }

  _speak(dt, m, to) {
    const sound = m.voice?.shape() ?? null; m.talk = Math.max(0, m.talk - dt); m.talking = sound !== null || m.talk > 0;
    if (sound !== null) m.want = LOUD[sound] ?? 0.4; else if (!m.talk) m.want = 0; else if ((m.beat -= dt) <= 0) { m.beat = 0.06 + 0.1 * Math.random(); m.want = Math.random() < 0.18 ? 0 : 0.3 + 0.7 * Math.random(); }
    to('loud', m.want, 24); this.own.talk.value = m.loud;
  }
  /** Heads turn in quick, stopped moves: at you if you talk to it, and otherwise at whatever there is. */
  _look(dt, m, to) {
    if (this.near) {
      this.gazeFrom(SEEN); const c = this.people.camera.position; m.toYaw = clamp(near0(Math.atan2(c.x - SEEN.x, c.z - SEEN.z) - this.root.rotation.y), -0.9, 0.9); m.toPitch = clamp(-Math.atan2(c.y - SEEN.y, Math.hypot(c.x - SEEN.x, c.z - SEEN.z)), -0.5, 0.4);
      if ((m.wait -= dt) < 0) { m.wait = 0.8 + 1.8 * Math.random(); m.toTilt = m.talking ? 0.3 * (Math.random() - 0.5) : Math.random() < 0.4 ? 0.22 * (Math.random() - 0.5) : 0; }
    } else if (m.thinking) { m.toYaw = 0.5 * Math.sign(Math.sin(m.t * 1.7)); m.toPitch = -0.2; m.toTilt = 0.1; } else if (this.clip === 'Work') { m.toYaw = 0.18 * Math.sin(m.t * 0.9); m.toPitch = 0.32; m.toTilt = 0; }
    else if (m.going > 0.3) { m.toYaw = clamp(m.spin * 0.25, -0.6, 0.6); m.toPitch = 0; m.toTilt = 0; }
    else if ((m.wait -= dt) < 0) { m.wait = 1.2 + 4 * Math.random(); const still = Math.random() < 0.4; m.toYaw = still ? 0 : 1.5 * (Math.random() - 0.5); m.toPitch = still ? 0 : 0.35 * (Math.random() - 0.5); m.toTilt = Math.random() < 0.25 ? 0.3 * (Math.random() - 0.5) : 0; }
    if (this.surfing && !this.near) { m.toYaw = 1; m.toPitch = 0; }                       // side-on, looking where it is going
    to('yaw', m.toYaw, 8); to('pitch', m.toPitch, 8); to('tilt', m.toTilt, 7); if ((m.blink -= dt) < -0.16) m.blink = Math.random() < 0.2 ? 0.1 : 2 + 4.5 * Math.random();
  }

  /** Put every bone where the mood says. */
  pose() {
    const m = this.mood, { bones, stood, body } = this, size = this.plan.size, wave = Math.PI * 2 * m.step, go = m.going, [lean, bank] = body.lean, v = clamp(m.v / 5, -1, 1), trunk = bones.body;
    const bob = body.hover ? body.hover * Math.sin(m.t * 1.9) : body.sway || body.limbs.some((l) => l.kind === 'leg') ? 0.018 * go * Math.cos(2 * wave) - 0.01 * go : body.shake * 0.003 * go * Math.sin(m.t * 47), sink = body.hover ? 0 : 0.085 * m.braced * (body.up ? 1 : 2) + (body.sway ? 0.012 * (1 + Math.sin(m.t * 1.6)) : 0);
    trunk.position.fromArray(stood.body); trunk.position.y += bob - sink; trunk.rotation.set(lean * v + 0.14 * m.push + (this.plan.frame === 'wheel' ? 0.035 * Math.sin(m.t * 2.3) * (1 - Math.abs(v)) : 0) + 0.03 * m.loud * Math.sin(m.t * 3), 0, body.sway * Math.sin(wave) * go - bank * clamp(m.spin * v * 0.3, -0.35, 0.35) + (body.hover ? 0.02 * Math.sin(m.t * 1.3) : 0));
    bones.head.rotation.set(m.pitch - lean * v * 0.7 + (m.talking ? 0.05 * m.loud : 0) + (bones.neck ? 0.5 * m.low : 0.35 * m.low), m.yaw, m.tilt, 'YXZ'); if (bones.neck) bones.neck.rotation.set(1.25 * m.low + 0.05 * Math.sin(m.t * 1.1) + 0.06 * go * Math.sin(2 * wave), m.yaw * 0.3, 0);
    const shut = m.blink < 0 ? 1 - 0.92 * Math.sin(Math.min(1, -m.blink / 0.16) * Math.PI) : 1; body.eyes.forEach(({ name, r }, i) => { const b = bones[name], [x, y, z] = stood[name]; b.scale.y = Math.max(0.08, shut); b.position.set(x + clamp(m.toYaw - m.yaw, -0.5, 0.5) * r * 0.4, y - clamp(m.toPitch - m.pitch, -0.5, 0.5) * r * 0.4, z); });
    if (bones.whip) bones.whip.rotation.set(-0.25 * m.push - 0.12 * v + 0.03 * Math.sin(m.t * 7) * go, 0, 0.1 * clamp(m.spin ?? 0, -2, 2) + 0.012 * Math.sin(m.t * 2)); if (bones.dish) bones.dish.rotation.y = 0.9 * Math.sin(m.t * 0.35); if (bones.beacon) bones.beacon.rotation.y = m.t * 3.4;
    if (bones.reel0) { bones.reel0.rotation.z = bones.reel1.rotation.z = -m.reel; } if (bones.spinner) bones.spinner.rotation.y = 1.4 * m.reel; if (bones.needle) bones.needle.rotation.z = 1.3 - 2.2 * m.loud - 0.08 * Math.sin(m.t * 3.1);
    if (bones.hour) { const now = new Date(), min = now.getMinutes() + now.getSeconds() / 60; bones.minute.rotation.z = (-min * Math.PI) / 30; bones.hour.rotation.z = (-(now.getHours() % 12) - min / 60) * (Math.PI / 6); }
    bones.load.scale.setScalar(this.carrying ? 1 : 0.0001); bones.load.rotation.x = -trunk.rotation.x; trunk.updateMatrix(); for (const limb of body.limbs) this._reach(limb, m, go, size);
  }
  /** Put the end of an arm or leg where it belongs, and bend it on the way there. */
  _reach(limb, m, go) {
    const { bones, body } = this, { key, at, upper, lower, pole, rest, kind, phase, side } = limb, end = bones[`${key}3`]; HIP.fromArray(at).applyMatrix4(bones.body.matrix); let lift = 0;
    if (kind === 'leg') {
      const q = (m.step + phase) % 1, ahead = q < 0.5 ? 0.25 - q : -0.25 + 0.5 * soft((q - 0.5) * 2), step = m.v < 0 ? -1 : 1, round = clamp(m.spin * 0.25, -1, 1) * clamp(1 - Math.abs(m.v), 0, 1), way = m.long; lift = q < 0.5 ? 0 : Math.sin((q - 0.5) * 2 * Math.PI);
      const straight = clamp(Math.abs(m.v) * 2, 0, 1); END.set(rest[0] + round * ahead * way * rest[2] * 3, rest[1] + lift * 0.085 * go, rest[2] + step * ahead * way * go * straight - round * ahead * way * rest[0] * 3); END.x += Math.sign(rest[0]) * 0.15 * m.braced; POLE.fromArray(pole);
    } else {
      const t = m.t + phase * 9, [lx, ly, lz] = body.load, busy = m.work * (0.6 + 0.4 * Math.sin(t * 0.7)); END.fromArray(rest); END.x += side * 0.13 * m.braced; END.y += 0.12 * m.braced + 0.012 * Math.sin(t * 1.3); END.z += 0.03 * Math.sin(m.step * 2 * Math.PI + (side > 0 ? Math.PI : 0)) * go - 0.05 * clamp(m.v / 5, -1, 1);
      if (busy) { KNEE.set(at[0] * 0.5 + side * 0.03 + 0.06 * Math.sin(t * 2.1), at[1] - 0.12 + 0.045 * Math.abs(Math.sin(t * 5.3)), at[2] + (upper + lower) * 0.8 + 0.04 * Math.sin(t * 1.7)); END.lerp(KNEE, clamp(busy, 0, 1)); }
      if (m.tell > 0.01) { const up = 0.5 + 0.5 * Math.sin(t * 1.5); END.x += m.tell * side * 0.05 * Math.sin(t * 2.3); END.y += m.tell * (side > 0 ? 0.26 : 0.1) * up; END.z += m.tell * (side > 0 ? 0.14 : 0.07) * (0.4 + 0.6 * up); }          // an old robot tells a story with its claws
      const one = this.plan.arms === 1; if (m.hold > 0.01 && (one || phase < 0.5)) { KNEE.set(one ? lx : lx + side * 0.15, ly + (one ? 0.07 : 0.045), lz - 0.02); END.lerp(KNEE, soft(m.hold)); }
      END.applyMatrix4(bones.body.matrix); POLE.fromArray(pole);
    }
    WAY.copy(END).sub(HIP); const far = WAY.length(), long = clamp(far, Math.abs(upper - lower) + 0.01, upper + lower - 0.002); WAY.divideScalar(far || 1); const a = (upper * upper - lower * lower + long * long) / (2 * long), out = Math.sqrt(Math.max(0, upper * upper - a * a));
    KNEE.copy(POLE).addScaledVector(WAY, -POLE.dot(WAY)).normalize().multiplyScalar(out).addScaledVector(WAY, a).add(HIP); END.copy(HIP).addScaledVector(WAY, long); point(bones[`${key}1`], HIP, KNEE, POLE); point(bones[`${key}2`], KNEE, END, POLE);
    if (kind === 'leg') { end.position.copy(END); end.rotation.set(0.35 * lift * go * clamp(Math.abs(m.v), 0, 1), 0, 0); } else { end.position.copy(END); end.quaternion.copy(bones[`${key}2`].quaternion); }
  }
}
for (const name of ['face', 'follow', 'stride']) Robot.prototype[name] = Person.prototype[name];

/** Claude, where its own model isn't here: a small robot that hovers beside you. */
class Claude extends beside(Robot) {
  think(on) { this.mood.thinking = on; if (on) this.mood.talk = 0; }
}

const RACK = 48, SLIP = [0.17, 0.03, 0.115];
/** What carries the queue here, where a donkey would be out of place. It does all that the donkey does. */
export class Mule extends hauling(Robot) {
  constructor(robots, { scene, nav, x, z }) {
    super(robots); this.dress({ role: 'mule' }); this.rolls = new THREE.InstancedMesh(new THREE.BoxGeometry(...SLIP), new THREE.MeshStandardMaterial({ color: '#fffdf4', roughness: 0.7 }), RACK); const at = new THREE.Matrix4();
    for (let i = 0; i < RACK; i++) { const side = i % 2 ? 1 : -1, n = Math.floor(i / 2); this.rolls.setMatrixAt(i, at.makeRotationY(0.07 * (((i * 7) % 5) / 5 - 0.4)).setPosition(side * 0.29, -0.133 + Math.floor(n / 3) * 0.036, -0.207 + (n % 3) * 0.167)); }
    this.rolls.count = 0; this.rolls.castShadow = true; this.rolls.frustumCulled = false; this.bones.body.add(this.rolls); this.frame = { tall: 1.35, wide: 1.9 }; this.settle({ nav, x, z }); scene.add(this.root);
  }
  /** Between its head and its load, because you come to see both. */
  gazeFrom(at) { const r = this.root.rotation.y, { x, z } = this.position; return at.set(x + 0.2 * Math.sin(r), 0.68, z + 0.2 * Math.cos(r)); }
}

/** The crawlers that carry the jobs round the queue, as many as there are places: a shape and a material for square.js. */
export const crawlers = () => ({ geometry: crawler('#9fe8ff'), material: shell() });
