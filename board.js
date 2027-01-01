// The hoverboard, which the circuit board has in place of the carpet. ride.js says where it is; this file is how it looks.
import * as THREE from 'three';
import { board, TAIL } from './robot-body.js';
import { shell } from './robots.js';

const LIGHT = '#6fe6ff';
let shape = null, soft = null;
/** A soft round spot, for light that falls off. */
function spot() { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 4, 64, 64, 64); r.addColorStop(0, '#ffffff'); r.addColorStop(0.35, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); }

/** A board whose deck is at 0. draw() lights it for how fast it goes. */
export function hoverboard() {
  const root = new THREE.Group(), deck = new THREE.Mesh(shape ??= board(LIGHT), shell()), glow = (color, opacity, more) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, ...more });
  deck.castShadow = true; const under = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.7).rotateX(-Math.PI / 2), glow(LIGHT, 0.5, { map: soft ??= spot() })); under.position.y = -0.2;
  const cone = new THREE.ConeGeometry(1, 1, 18, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5), wake = new THREE.PlaneGeometry(0.05, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5); wake.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: 4 }, (_, i) => Array(3).fill(wake.attributes.position.getZ(i) < -0.5 ? 0 : 1)).flat(), 3));
  const flames = [], wakes = [], outer = glow(LIGHT, 0.55), inner = glow('#ffffff', 0.9), streak = glow(LIGHT, 0.5, { vertexColors: true });
  for (const s of [-1, 1]) { const at = [s * TAIL[0], TAIL[1] - 0.02, TAIL[2]], a = new THREE.Mesh(cone, outer), b = new THREE.Mesh(cone, inner), w = new THREE.Mesh(wake, streak); for (const q of [a, b, w]) { q.position.set(...at); q.frustumCulled = false; root.add(q); } flames.push([a, b]); wakes.push(w); }
  root.add(deck, under);
  root.draw = (t, speed = 0) => {
    flames.forEach(([a, b], i) => { const long = (0.16 + speed * 0.016) * (1 + 0.14 * Math.sin(t * 51 + i * 2) + 0.08 * Math.sin(t * 83 + i)); a.scale.set(0.042, 0.042, long); b.scale.set(0.022, 0.022, long * 0.55); });
    for (const w of wakes) { w.visible = speed > 2; w.scale.z = Math.min(9, speed * 0.16); } streak.opacity = Math.min(0.5, speed * 0.02); under.material.opacity = 0.28 + 0.06 * Math.sin(t * 5);
  };
  root.draw(0); return root;
}
