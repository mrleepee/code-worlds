// Everyone in the city shares one skeleton. A role picks the costume; body, skin, hair and eyes make the person.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

import { DRAWN, EXPRESSIONS, FABRICS, clothMaterial, eyeMaterial, eyeball, eyesOf, growHair, hairMaterial, lashMaterial, mould, mouthMaterial, recipe, skinMaterial, spectacles } from './faces.js';
import { bender } from './likeness.js';

const SPEED = { Walk: 1.7, Run: 4.1, Carry: 1.7, CarryRun: 3.8 };   // metres per second the clip was drawn for

const KITS = ['clock__kit', 'courier__kit', 'desk__kit', 'elder__kit', 'foreman__kit', 'gate__kit', 'harbour__kit', 'paper__kit', 'robe__kit', 'sorting__kit', 'you__kit'];
const BODY = ['head', 'hands'], FAR = { count: 230, width: 0.012, steps: 5 }, NEAR = { count: 7500, width: 0.0013, steps: 10 };
// What is drawn on a piece of clothing, and what a job's own things are made of when their colour does not say.
const SEWN = { coat: 'shirt', tucked: 'shirt', trousers: 'trousers', slacks: 'trousers', jacket: 'jacket', shoes: 'shoe', waistcoat: 'waistcoat' }, KIT = { harbour__kit: 'knit', clock__kit: 'wool', courier__kit: 'wool', sorting__kit: 'wool', foreman__kit: 'plastic', desk__kit: 'plastic', gate__kit: 'plastic' };
const PLAIN = (look) => ({ coat: [look.coat, 'cotton'], trousers: [look.trousers, 'cotton'], shoes: ['#1c2231', 'leather'], soles: ['#0d1017', 'plastic'] });
const groupOf = (o) => ['face', ...BODY, ...KITS].find((g) => o.name === g || o.name.startsWith(g + '_') || o.parent?.name === g) ?? 'clothes';

export class People {
  constructor(gltf) {
    this.gltf = gltf; this.materials = new Map(); this.shapes = new Map(); this.all = new Set(); this.ball = eyeball(12);
    this.face = {}; const spare = [];
    gltf.scene.traverse((o) => { if (o.isMesh) { o.userData.group = groupOf(o); if (o.userData.group === 'face') { this.face[o.material.name] = o; spare.push(o); } } });
    this.moulds = new Map(); this.kits = new Map();
    gltf.scene.traverse((o) => {
      if (!o.isMesh || o.userData.group === 'face') return; const { group } = o.userData;
      if (o.morphTargetDictionary) this.moulds.set(BODY.includes(group) ? group : o.name, o); else if (group !== 'paper__kit') this.kits.set(group, [...(this.kits.get(group) ?? []), o]);
      if (group === 'clothes' ? o.name !== 'coat' : group.endsWith('__kit') && group !== 'paper__kit') spare.push(o);                       // one mesh is left, to hold whatever somebody wears
    });
    for (const o of spare) o.removeFromParent();                       // the full face is only built for someone you talk to
  }

  _once(store, key, make) { if (!store.has(key)) store.set(key, make()); return store.get(key); }

  _material(source, color) { return this._once(this.materials, source.name + color, () => { const m = source.clone(); m.color.set(color); return m; }); }

  /** Everything about a look that takes time to make, kept while it is likely to be needed again. */
  shape(look) {
    const key = JSON.stringify(look), had = this.shapes.get(key);
    if (had) { this.shapes.delete(key); this.shapes.set(key, had); return had; }
    const parts = recipe(look.body), sex = { female: look.woman ?? look.body.female ?? 0, old: look.age ?? look.body.old ?? 0 }, set = { key, parts, meshes: new Map() };
    if (look.face) { set.bend = this._bend(look.face.shape, parts); set.picture = this._picture(look.face.picture); }
    set.skin = skinMaterial({ ...look, hair: look.tint, ...sex, picture: set.picture });
    set.hairs = hairMaterial(look.tint); set.eye = this._once(this.materials, 'eye' + look.iris, () => eyeMaterial(look.iris));
    set.head = mould(this.moulds.get('head'), parts, false, set.bend); set.meshes.set('head', set.head);
    set.seed = [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 100003, 7);
    set.hair = growHair(set.head, { hair: look.hair, hat: look.hat, seed: set.seed }, FAR);
    set.eyes = eyesOf(mould(this.face.eye, parts, false, set.bend));
    if (look.glasses) set.glasses = spectacles(set.eyes, set.head);
    this.shapes.set(key, set);
    if (this.shapes.size > 70) for (const [k, old] of this.shapes) {
      if ([...this.all].some((p) => p.set === old)) continue;
      for (const g of [...old.meshes.values(), old.hair, old.glasses]) g?.dispose(); old.picture?.dispose(); old.skin.dispose(); old.hairs.dispose(); this.shapes.delete(k); break;
    }
    return set;
  }
  /** What bends a head of these parts to the shape of somebody's own. */
  _bend(shape, parts) {
    const { skin } = this.face, base = skin.geometry.attributes.position, mixed = mould(skin, parts).attributes.position, at = (p) => {          // where the mark is on the mixed head
      let best = 0, least = Infinity; for (let i = 0; i < base.count; i++) { const d = (base.getX(i) - p[0]) ** 2 + (base.getY(i) - p[1]) ** 2 + (base.getZ(i) - p[2]) ** 2; if (d < least) { least = d; best = i; } }
      return [p[0] + mixed.getX(best) - base.getX(best), p[1] + mixed.getY(best) - base.getY(best), p[2] + mixed.getZ(best) - base.getZ(best)];
    };
    return bender(shape, at);
  }
  _picture(jpeg) {
    const image = new Image(), t = new THREE.Texture(image); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; image.onload = () => { t.needsUpdate = true; }; image.src = `data:image/jpeg;base64,${jpeg}`; return t;
  }
  mesh(set, name) { return this._once(set.meshes, name, () => mould(this.moulds.get(name), set.parts)); }
  /** Everything somebody wears, sewn into one mesh: the pieces named in the look, in their colours and fabrics, and the things that go with the job. */
  outfit(set, look) {
    return this._once(set.meshes, 'clothes', () => {
      const all = Object.entries(look.wear ?? PLAIN(look)).map(([name, [color, fabric, drawn]]) => { const mould1 = this.moulds.get(name); return { g: mould(mould1, set.parts), color, fabric, drawn: drawn ?? (['knit', 'rib'].includes(fabric) ? '' : SEWN[name]) ?? '', done: true }; });
      for (const kit of look.parts) for (const o of this.kits.get(kit) ?? []) { const { name } = o.material; all.push({ g: o.geometry, color: look.kit?.[name] ?? look[name] ?? `#${o.material.color.getHexString()}`, fabric: FABRICS.includes(name) ? name : KIT[kit] ?? 'cotton', drawn: '' }); }
      const many = all.reduce((n, { g }) => n + g.attributes.position.count, 0), corners = all.reduce((n, { g }) => n + g.index.count, 0), g = new THREE.BufferGeometry(), c = new THREE.Color(), index = new Uint16Array(corners);
      const out = { position: new Float32Array(many * 3), normal: new Float32Array(many * 3), ref: new Float32Array(many * 3), color: new Float32Array(many * 3), cloth: new Float32Array(many * 3), skinIndex: new Uint8Array(many * 4), skinWeight: new Float32Array(many * 4) };
      const arms = this.moulds.get('coat').skeleton.bones.map((b) => /^(arm|fore)/.test(b.name)); let at = 0, corner = 0;
      for (const { g: from, color, fabric, drawn } of all) {
        const { position, normal, ref = position, skinIndex, skinWeight } = from.attributes, kind = FABRICS.indexOf(fabric), sewn = DRAWN.indexOf(drawn); c.set(color);
        for (let i = 0; i < position.count; i++) {
          const k = at + i; let arm = 0;
          for (let j = 0; j < 4; j++) { const bone = skinIndex.getComponent(i, j), w = skinWeight.getComponent(i, j); out.skinIndex[4 * k + j] = bone; out.skinWeight[4 * k + j] = w; if (arms[bone]) arm += w; }
          for (let j = 0; j < 3; j++) { out.position[3 * k + j] = position.getComponent(i, j); out.normal[3 * k + j] = normal.getComponent(i, j); out.ref[3 * k + j] = ref.getComponent(i, j); }
          out.color.set([c.r, c.g, c.b], 3 * k); out.cloth.set([kind, sewn, arm], 3 * k);
        }
        for (let i = 0; i < from.index.count; i++) index[corner++] = at + from.index.getX(i);
        at += position.count;
      }
      for (const [name, a] of Object.entries(out)) g.setAttribute(name, name === 'skinIndex' ? new THREE.Uint8BufferAttribute(a, 4) : new THREE.BufferAttribute(a, name === 'skinWeight' ? 4 : 3));
      g.setIndex(new THREE.BufferAttribute(index, 1)); return g;
    });
  }

  make(look, scene, Kind = Person) {
    const person = new Kind(SkeletonUtils.clone(this.gltf.scene), this);
    person.dress(look);
    scene.add(person.root);
    this.all.add(person);
    return person;
  }
}

// How the mouth stands for each kind of sound. speak.py says which letter is which.
const SOUNDS = { '-': {}, m: { pucker: 0.08 }, f: { open: 0.03, stretch: 0.2 }, a: { open: 0.42, stretch: 0.1 }, o: { open: 0.28, pucker: 0.4 }, u: { open: 0.1, pucker: 0.6 }, i: { open: 0.1, stretch: 0.5 }, e: { open: 0.16, stretch: 0.2 } };
const turned = new THREE.Vector3(), AHEAD = new THREE.Vector3(0, 0, 1);
export class Person {
  constructor(root, people) {
    this.root = root; this.people = people;
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = Object.fromEntries(people.gltf.animations.map((c) => [c.name, this.mixer.clipAction(c)]));
    this.clip = null; this.heading = 0; this.path = null; this.speed = 0;
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.userData.group !== 'hands'; o.receiveShadow = true; o.frustumCulled = false; o.userData.first = o.material;
      if (o.userData.group === 'head') this.headMesh = o;
    });
    // Eyes and hair hang from the head bone, but are placed as if the figure stood at rest.
    const { skeleton } = this.headMesh, at = skeleton.bones.findIndex((b) => b.name.startsWith('head'));
    this.neck = skeleton.bones[at]; this.skull = new THREE.Group(); this.skull.matrixAutoUpdate = false; this.skull.matrix.copy(skeleton.boneInverses[at]);
    this.neck.add(this.skull);
    this.eyes = [0, 1].map(() => new THREE.Mesh(people.ball)); this.hair = new THREE.Mesh(); this.hair.frustumCulled = false;
    this.glasses = new THREE.Mesh(undefined, this.people._once(people.materials, 'wire', () => new THREE.MeshStandardMaterial({ color: '#2a2320', metalness: 0.6, roughness: 0.35 })));
    this.skull.add(...this.eyes, this.hair, this.glasses);
    this.play('Idle');
    this.mixer.update(Math.random() * 3);
  }

  get position() { return this.root.position; }

  dress(look) {
    this.close(false);
    this.look = look; const set = this.set = this.people.shape(look), show = new Set([...BODY, 'clothes', ...look.parts]), { moulds } = this.people;
    this.root.scale.setScalar(look.tall ?? 0.99);
    this.root.traverse((o) => {
      if (!o.isMesh || !o.userData.first) return;
      const first = o.userData.first, { name } = first, { group } = o.userData;
      o.visible = show.has(group);
      if (group === 'clothes') { o.geometry = this.people.outfit(set, look); o.material = this.people._once(this.people.materials, 'cloth', clothMaterial); return; }
      if (moulds.has(group)) o.geometry = this.people.mesh(set, group);
      o.material = name === 'skin' ? set.skin : look[name] && typeof look[name] === 'string' ? this.people._material(first, look[name]) : first;
    });
    this.hair.geometry = set.hair; this.hair.material = set.hairs;
    this.glasses.visible = Boolean(set.glasses); if (set.glasses) this.glasses.geometry = set.glasses;
    this.eyes.forEach((e, i) => { e.material = set.eye; e.position.copy(set.eyes[i].at); e.scale.setScalar(set.eyes[i].r); e.quaternion.identity(); });
  }

  /** From further off, eyes, fingers and shoes' shadows are too small to see. */
  detail(on) {
    if (this.fine === on) return;
    this.fine = on; this.eyes.forEach((e) => { e.visible = on; });
    this.root.traverse((o) => { if (o.userData.first) o.castShadow = on ? o.userData.group !== 'hands' : o.userData.group === 'clothes'; });
  }

  /** Swap in the full face, with every hair, or put it away again. It is the same head, so the change does not show. */
  close(on) {
    if (on === Boolean(this.near)) return;
    if (!on) {
      for (const o of this.near.made) { o.removeFromParent(); o.geometry.dispose(); if (o.userData.own) o.material.dispose(); }
      this.near = null; this.headMesh.visible = this.hair.visible = true; this.eyes.forEach((e) => { e.geometry = this.people.ball; e.quaternion.identity(); });
      return;
    }
    const { face } = this.people, { set, look, headMesh } = this, made = [], parts = {};
    for (const [name, source] of Object.entries(face)) {
      if (name === 'eye') continue;
      const o = new THREE.SkinnedMesh(mould(source, set.parts, true, set.bend), name === 'skin' ? set.skin : name === 'lash' ? lashMaterial(look.body.female ? 1 : 0.62) : mouthMaterial(name));
      if (name === 'teeth') { const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 0.9, p.getY(i) - (source.geometry.attributes.position.getY(i) > 1.6 ? 0.003 : 0.0045), p.getZ(i) - 0.003); }
      o.userData.own = name !== 'skin'; o.frustumCulled = false; o.receiveShadow = true; o.castShadow = name === 'skin';
      o.bind(headMesh.skeleton, headMesh.bindMatrix); headMesh.parent.add(o); made.push(o); parts[name] = o;
    }
    const hair = new THREE.Mesh(growHair(parts.skin.geometry, { hair: look.hair, hat: look.hat, seed: set.seed }, NEAR), set.hairs);
    hair.frustumCulled = false; this.skull.add(hair); made.push(hair);
    this.people.fineBall ??= eyeball(48); this.eyes.forEach((e) => { e.geometry = this.people.fineBall; });
    headMesh.visible = this.hair.visible = false;
    this.near = { made, rest: look.body.bigEyes ? 0.12 : 0.05, faces: Object.values(parts), now: Object.fromEntries(EXPRESSIONS.map((k) => [k, 0])), blink: 1.5, t: 0, talk: 0, beat: 0, shape: {}, voice: null, gaze: new THREE.Vector2(), drift: new THREE.Vector2(), wait: 0 };
  }

  /** Move the mouth with a recorded voice, or without one for about as long as it takes to say this. */
  say(text, voice = null) { if (this.near) { this.near.talk = voice ? 0 : Math.min(14, 0.6 + text.length * 0.055); this.near.voice = voice; } }

  _express(dt, camera) {
    const f = this.near, want = Object.fromEntries(EXPRESSIONS.map((k) => [k, 0]));
    f.t += dt; f.talk = Math.max(0, f.talk - dt);
    const sound = f.voice?.shape() ?? null, talking = f.talk > 0 || sound !== null;
    if (sound !== null) {
      Object.assign(want, SOUNDS[sound]); want.smile = 0.1;
      if ((f.beat -= dt) <= 0) { f.beat = 0.5 + Math.random(); f.lift = Math.random() < 0.5 ? 0.4 * Math.random() : 0; }
      want.browsUp = f.lift ?? 0;
    } else if (f.talk > 0) {
      if ((f.beat -= dt) <= 0) {                                            // a new mouth shape for each sound, with pauses for breath
        const r = Math.random(); f.beat = 0.07 + 0.09 * Math.random();
        f.shape = r < 0.14 ? {} : r < 0.5 ? { open: 0.16 + 0.24 * Math.random() } : r < 0.72 ? { open: 0.1, stretch: 0.45 } : r < 0.88 ? { open: 0.1, pucker: 0.5 } : { open: 0.05, smile: 0.3 };
        if (Math.random() < 0.03) f.beat = 0.35, f.shape = {};
        if (Math.random() < 0.12) f.lift = Math.random() < 0.7 ? 0.45 * Math.random() : 0;
      }
      Object.assign(want, f.shape); want.browsUp = f.lift ?? 0; want.smile = Math.max(want.smile, 0.1);
    } else { want.smile = 0.24 + 0.05 * Math.sin(f.t * 0.7); want.browsUp = 0.08; }
    for (const k of EXPRESSIONS) if (k !== 'blink') f.now[k] += (want[k] - f.now[k]) * Math.min(1, dt * (k === 'browsUp' || k === 'smile' ? 6 : sound === null ? 17 : 26));
    if ((f.blink -= dt) < -0.17) f.blink = Math.random() < 0.15 ? 0.12 : 1.6 + 3.6 * Math.random();
    f.now.blink = f.blink < 0 ? Math.sin(Math.min(1, -f.blink / 0.17) * Math.PI) ** 0.7 : 0; f.now.blink = Math.max(f.now.blink, f.rest);
    for (const o of f.faces) EXPRESSIONS.forEach((k, i) => { o.morphTargetInfluences[i] = f.now[k]; });
    // Eyes hold yours, with the small jumps real eyes make.
    if ((f.wait -= dt) <= 0) { f.wait = 0.4 + 1.6 * Math.random(); const far = talking && Math.random() < 0.25 ? 0.22 : 0.025; f.drift.set((Math.random() - 0.5) * far * 2, (Math.random() - 0.5) * far); }
    this._skull();
    turned.copy(camera.position); this.skull.worldToLocal(turned); turned.sub(this.set.eyes[0].at).setX(turned.x + this.set.eyes[0].at.x);
    const yaw = Math.atan2(turned.x, turned.z), pitch = Math.atan2(turned.y, Math.hypot(turned.x, turned.z));
    f.turn = (f.turn ?? 0) + (Math.max(-0.5, Math.min(0.5, yaw * 0.7 + (f.turn ?? 0) * 0.7)) - (f.turn ?? 0)) * Math.min(1, dt * 3);
    f.nod = (f.nod ?? 0) + ((talking ? 0.025 * Math.sin(f.t * 2.3) + 0.02 * Math.sin(f.t * 3.7) : 0) - (f.nod ?? 0)) * Math.min(1, dt * 4);
    f.gaze.lerp(turned.set(Math.max(-0.5, Math.min(0.5, yaw + f.drift.x)), Math.max(-0.35, Math.min(0.35, pitch + f.drift.y)), 0), Math.min(1, dt * 30));
    turned.set(Math.sin(f.gaze.x) * Math.cos(f.gaze.y), Math.sin(f.gaze.y), Math.cos(f.gaze.x) * Math.cos(f.gaze.y));
    this.eyes.forEach((e) => e.quaternion.setFromUnitVectors(AHEAD, turned));
  }

  _skull() { this.neck.updateWorldMatrix(true, false); this.skull.matrixWorld.multiplyMatrices(this.neck.matrixWorld, this.skull.matrix); }
  /** The point between the eyes, in the world. */
  gazeFrom(to) { this._skull(); const [a, b] = this.set.eyes; return to.copy(a.at).add(b.at).multiplyScalar(0.5).applyMatrix4(this.skull.matrixWorld); }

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

  /** Walk along points. Returns true once there. A quiet walk leaves the choice of clip to stride(). */
  follow(dt, speed, quiet = false) {
    if (!this.path?.length) return true;
    let left = speed * dt;
    const p = this.position;
    while (left > 0 && this.path.length) {
      const to = this.path[0], dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz);
      if (d > 0.05) this.heading = Math.atan2(dx, dz);
      if (d <= left) { p.x = to.x; p.z = to.z; left -= d; this.path.shift(); } else { p.x += (dx / d) * left; p.z += (dz / d) * left; left = 0; }
    }
    const fast = speed > 2.6;
    if (!quiet) this.play(this.carrying ? (fast ? 'CarryRun' : 'Carry') : fast ? 'Run' : 'Walk', speed);
    return !this.path.length;
  }

  /** Pick the clip from the ground really covered, so nobody runs on the spot against a wall. */
  stride(covered, dt) {
    const v = dt > 0 ? covered / dt : 0;
    this.pace = (this.pace ?? 0) + ((v > 25 ? 0 : v) - (this.pace ?? 0)) * Math.min(1, dt * 14);
    this.moving = this.pace > (this.moving ? 0.4 : 0.9);
    this.fast = this.pace > (this.fast ? 2.3 : 3);
    this.play(!this.moving ? 'Idle' : this.fast ? 'Run' : 'Walk', Math.max(1, this.pace));
  }

  update(dt) {
    let turn = this.heading - this.root.rotation.y;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.root.rotation.y += turn * Math.min(1, dt * 11);
    this.mixer.update(dt);
    if (this.near) { this.neck.rotateY(this.near.turn ?? 0); this.neck.rotateX(this.near.nod ?? 0); this._express(dt, this.people.camera); }
  }
}
