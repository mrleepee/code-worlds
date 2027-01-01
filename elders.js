// The elders, who remember how the codebase came to be. elder.py writes what they tell, recite.py records it, and blender/elder.py makes them and what they sit on.
import * as THREE from 'three';
import { basis, follows, month, seats } from './elder-seats.js';
import { ELDERS, workerLook } from './looks.js';
import { People } from './people.js';

export const MODEL = 'assets/elder.glb', REST = 1.3;                  // seconds between two chapters

/** Everyone who tells the story of this city, in their places. */
export class Elders {
  constructor({ scene, data, nav, people, el, talk, shut, travel, askClaude, voices, robots = false, start = null, ground = () => 0, lamps = null }) {
    Object.assign(this, { scene, data, nav, people, el, talk, shut, travel, askClaude, voices, robots, start, ground, lamps }); this.all = []; this.telling = null;
  }
  /** False if nobody has written a story for this city yet. */
  async load(loader) {
    const r = await fetch(`data/${this.data.id}/elders.json`).catch(() => null), told = r?.ok ? await r.json().catch(() => null) : null;
    if (!told?.elders?.length) return false;
    const taken = [...this.people.all].filter((p) => p.root.visible).map((p) => p.position), places = seats(told.elders, this.data, this.nav, this.start, taken); let people = this.people, things = [];
    if (!this.robots) {
      const model = await loader.loadAsync(MODEL); model.scene.updateMatrixWorld(true);
      model.scene.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) things.push(o); });
      for (const o of things) { o.removeFromParent(); o.matrixWorld.decompose(o.position, o.quaternion, o.scale); o.castShadow = o.receiveShadow = true; }        // the stump, the staff and its lamp don't move with anyone
      people = new People(model); people.camera = this.people.camera;
    }
    told.elders.forEach((story, i) => {
      const look = this.robots ? workerLook(`elder ${i}`) : ELDERS[story.look] ?? ELDERS.elder, p = people.make(look, this.scene), { x, z, turn } = places[i], y = this.ground(x, z);
      p.position.set(x, y, z); p.heading = p.home = p.root.rotation.y = turn; p.story = story; this.people.all.add(p);
      if (!this.robots) { p.tall = 1.45; p.position.label = 1.85; const seat = new THREE.Group(); for (const o of things) seat.add(o.clone()); seat.position.copy(p.position); seat.rotation.y = turn; seat.scale.copy(p.root.scale); this.scene.add(seat); p.seat = seat;
        const lamp = things.find((o) => o.name.startsWith('lamp')); if (lamp && this.lamps) { const at = new THREE.Box3().setFromObject(seat.children[things.indexOf(lamp)]).getCenter(new THREE.Vector3()); this.lamps.push([at.x, at.z, at.y - 3.3]); } }
      p.tag = this.el('span', { className: 'name', textContent: story.name }); document.getElementById('names').append(p.tag);
      this.nav.stand(x, z, 1.25); this.all.push(p);
    });
    return true;
  }

  /** Go and sit with one of them. */
  visit(p = this.all[0]) {
    this.shut('talk'); const { x, z } = p.position, at = this.nav.centre(this.nav.open(x + Math.sin(p.home) * 2.3, z + Math.cos(p.home) * 2.3));
    this.travel({ ...at, turn: Math.atan2(at.x - x, at.z - z) }, () => this.greet(p));
  }
  greet(p) {
    const { story } = p; this.telling = null;
    this.talk({ who: story.name, of: p === this.all[0] ? `remembers all of ${this.data.title}` : 'remembers this area', person: p, voice: story.voice, title: 'What do you remember?', text: story.greeting, about: { ref: { kind: 'city' } }, options: [
      ['Tell me the whole story', () => this.tell(p, 0, true), true], ...story.chapters.map((c, i) => [c.title, () => this.tell(p, i)]),
      ...this.all.filter((o) => o !== p).map((o) => [`Take me to ${o.story.name.replace('The', 'the')}`, () => this.visit(o)]), ['Goodbye', () => this.shut('talk')]] });
  }
  /** One chapter. With `on`, the next follows by itself when it has been heard. */
  tell(p, i, on = false) {
    const { story } = p, c = story.chapters[i], next = story.chapters[i + 1];
    this.talk({ who: story.name, of: `${i + 1} of ${story.chapters.length}`, person: p, voice: story.voice, title: c.title, text: c.text, note: basis(c), wide: true, about: { ref: { kind: 'city' }, said: { q: c.title, text: c.text } }, options: [
      next && [`Next: ${next.title}`, () => this.tell(p, i + 1, on), true], ['How do you know?', () => this.prove(p, i, on)], ['Ask Claude', () => this.askClaude({ ref: { kind: 'city' }, said: { q: c.title, text: c.text } })], ['Something else', () => this.greet(p)], ['Goodbye', () => this.shut('talk')]] });
    this.telling = { p, i, on: on && Boolean(next) && this.voices.busy, wait: REST };
  }
  /** What a chapter rests on, in the words of the history itself. */
  prove(p, i, on) {
    const c = p.story.chapters[i], { el } = this; this.telling = null;
    const steps = [...c.steps].sort((a, b) => a.on.localeCompare(b.on)).map((s) => el('li', {}, el('small', { textContent: `${Number(s.on.slice(8, 10))} ${month(s.on)}` }), /^https:\/\//.test(s.url) ? el('a', { href: s.url, target: '_blank', rel: 'noopener', textContent: s.title }) : el('b', { textContent: s.title }), ...(s.why ? [el('q', { textContent: s.why })] : [])));
    this.talk({ who: p.story.name, of: c.title, person: p, title: 'How do you know?', text: 'It was written down when it was done. This is what I go by.', wide: true, below: el('ul', { className: 'steps' }, ...steps), options: [['Back to the story', () => this.tell(p, i, on), true], ['Goodbye', () => this.shut('talk')]] });
  }
  /** `talking` is whoever the conversation is with now. */
  step(dt, talking) {
    for (const p of this.all) { const speaks = talking === p && this.voices.busy; p.heading = p.home; p.play(!p.seat ? 'Idle' : speaks ? 'Tell' : 'Idle'); }
    const t = this.telling; if (!t) return;
    if (talking !== t.p) { this.telling = null; return; }
    if (!t.on || this.voices.busy) return;
    if (!follows(this.voices)) { t.on = false; return; }       // muted in the middle, or it couldn't be played: then you read, at your own pace
    if ((t.wait -= dt) <= 0) this.tell(t.p, t.i + 1, true);
  }
  /** What you can do here, for main.js to offer. */
  offer(add, from) { for (const p of this.all) add(Math.hypot(p.position.x - from.x, p.position.z - from.z), 5, `Listen to ${p.story.name.replace('The', 'the')}`, () => this.greet(p), p.position); }
}
