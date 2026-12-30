// Finding people from the air: a pillar of light in someone's colour where they are, and their name, which stays at the edge of the screen when they are out of view.
// What someone has just said shows above them for a moment. together.js knows who is here.
import * as THREE from 'three';
import { colourOf, howFar, marker, spread } from './company.js';

const TALL = 70, SAID = 8, HEARD = 60;                                // metres a pillar is high, seconds words stay, and metres from which they show
const EDGE = { left: 70, right: 70, top: 96, bottom: 84 };

export class Finder {
  constructor({ $, el, scene, camera, goTo }) {
    Object.assign(this, { $, el, scene, camera, goTo }); this.shape = new THREE.CylinderGeometry(1, 1, TALL, 12, 1, true).translate(0, TALL / 2, 0); this.v = new THREE.Vector3(); this.marks = new Map();
  }
  mark(id) {
    const { el } = this, colour = colourOf(id), pillar = new THREE.Mesh(this.shape, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.42, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    pillar.frustumCulled = false; this.scene.add(pillar);
    const arrow = el('i'), text = el('span'), button = el('button', { tabIndex: -1, onclick: () => this.goTo(id) }, arrow, text), said = el('p', { hidden: true }); button.style.background = colour; said.style.borderColor = colour;
    this.$('finder').append(said, button); const m = { pillar, button, arrow, text, said, until: 0 }; this.marks.set(id, m); return m;
  }
  /** Show what someone said, above them. */
  say(id, text, now) { const m = this.marks.get(id) ?? this.mark(id); m.said.textContent = text.length > 110 ? `${text.slice(0, 108).trimEnd()}…` : text; m.until = now + SAID; }
  /** `people` are { id, name, position, ground }, `air` whether you see the city from above, and `clear` whether nothing else is on show. */
  draw(people, you, { air, clear, now }) {
    for (const [id, m] of this.marks) if (!people.some((p) => p.id === id)) { this.scene.remove(m.pillar); m.pillar.material.dispose(); m.button.remove(); m.said.remove(); this.marks.delete(id); }
    const { camera, v } = this, shown = [], width = innerWidth, height = innerHeight, top = width > 820 ? EDGE.top : 140;      // the bar takes two rows on a phone
    for (const p of people) {
      const m = this.marks.get(p.id) ?? this.mark(p.id), away = Math.hypot(p.position.x - you.x, p.position.z - you.z), at = p.position;
      m.pillar.visible = air && clear && away > 4; m.button.hidden = !(air && clear);
      if (m.pillar.visible) { const wide = Math.max(0.35, camera.position.distanceTo(at) * 0.004); m.pillar.position.set(at.x, p.ground ?? 0, at.z); m.pillar.scale.set(wide, 1, wide); }
      if (!m.button.hidden) {
        const behind = v.set(at.x, at.y + 3, at.z).applyMatrix4(camera.matrixWorldInverse).z > -0.1, side = v.x, high = v.y; if (behind) v.set(-side, -high, 0).normalize(); else v.applyMatrix4(camera.projectionMatrix);
        const to = marker({ x: v.x, y: v.y, behind }, { width, height, ...EDGE, top }); shown.push(Object.assign(to, { m, text: `${p.name}, ${howFar(away)}` }));
      }
      const talks = m.until > now && clear && away < HEARD; m.said.hidden = !talks;
      if (talks) { v.set(at.x, at.y + 2.8, at.z).project(camera); if (v.z >= 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) m.said.hidden = true; else m.said.style.transform = `translate(${((v.x + 1) / 2) * width}px,${((1 - v.y) / 2) * height}px) translate(-50%,-100%)`; }
    }
    for (const { m, text, x, y, turn } of spread(shown, 240, 38, top, height - EDGE.bottom)) {
      if (m.shown !== text) m.text.textContent = m.shown = text;
      m.arrow.hidden = turn === null; if (turn !== null) m.arrow.style.transform = `rotate(${turn}rad)`;
      const half = m.button.offsetWidth / 2; m.button.style.transform = `translate(${Math.min(width - half - 8, Math.max(half + 8, x)) - half}px,${y - 18}px)`;
    }
  }
}
