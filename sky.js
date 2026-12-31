// Names projected into the sky, each on a beam of light from the part of the world it names. areas.js says which and where.
import * as THREE from 'three';
import { hang, uncrowd } from './areas.js';

const FONT = 'Ubuntu, sans-serif', CELL = [1000, 150], COLS = 2, END = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const SIZE = { true: { h: 11, least: 34, most: 74 }, false: { h: 6.5, least: 24, most: 44 } };        // metres high, and the fewest and most dots on the screen
const smooth = (k) => k * k * (3 - 2 * k);

export class SkyNames {
  /** `glow` turns a colour into the one that shines, in a dark world. Without it, white letters edged in the colour are read against a bright sky and bright roofs. */
  constructor(scene, areas, { calm, ground = () => 0, glow = null }) {
    Object.assign(this, { areas: areas.map((a, id) => ({ ...a, id, foot: ground(a.x, a.z), show: 0, on: false })), calm, on: false, up: 0, clock: { value: 0 } });
    const n = this.areas.length, canvas = document.createElement('canvas'), g = canvas.getContext('2d'), deep = Math.ceil(n / COLS) || 1, [cw, ch] = CELL, k = Math.min(1, 8000 / (deep * ch));
    canvas.width = Math.ceil(COLS * cw * k); canvas.height = Math.ceil(deep * ch * k); g.scale(k, k); g.textBaseline = 'alphabetic'; g.textAlign = 'center'; g.lineJoin = 'round';
    const at = new Float32Array(n * 4), tint = new Float32Array(n * 3), tone = new THREE.Color();
    this.areas.forEach((a, i) => {
      const x = (i % COLS) * cw, y = Math.floor(i / COLS) * ch, light = glow ? `#${glow(a.color).getHexString()}` : '#ffffff', edge = glow ? '#02060d' : `#${tone.set(a.color).multiplyScalar(0.4).getHexString()}`, name = a.sub ? 82 : 100;
      const write = (text, px, line) => { let s = px; do g.font = `700 ${s--}px ${FONT}`; while (g.measureText(text).width > cw - 60 && s > 20); g.lineWidth = px * 0.3; g.strokeStyle = edge; g.fillStyle = light; g.strokeText(text, x + cw / 2, y + line); g.fillText(text, x + cw / 2, y + line); return g.measureText(text).width; };
      const wide = Math.min(cw, Math.max(write(a.text, name, a.sub ? 82 : 110), a.sub ? write(a.sub, 42, 132) : 0) + 50);
      a.aspect = wide / ch; at.set([(x + (cw - wide) / 2) / (COLS * cw), 1 - (y + ch) / (deep * ch), wide / (COLS * cw), 1 / deep], i * 4);
      tone.set(glow ? glow(a.color) : a.color).toArray(tint, i * 3);
    });
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.shape = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);       // where, and how strong. How wide and high, where the beam starts, and how far it is up
    for (const a of [this.place, this.shape]) a.setUsage(THREE.DynamicDrawUsage);
    const quad = new THREE.PlaneGeometry(1, 1), form = new THREE.InstancedBufferGeometry(); form.index = quad.index; form.setAttribute('position', quad.attributes.position); form.setAttribute('uv', quad.attributes.uv); form.instanceCount = n;
    form.setAttribute('place', this.place); form.setAttribute('shape', this.shape); form.setAttribute('cell', new THREE.InstancedBufferAttribute(at, 4)); form.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 3));
    const HEAD = 'attribute vec4 place, shape, cell; attribute vec3 tint; varying vec2 vUv; varying float vShow; varying vec3 vTint;';
    const ghost = { value: 0 }; this.ghost = ghost;
    const word = (behind) => new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, clock: this.clock, strong: behind ? ghost : { value: 1 } }, transparent: true, depthWrite: false, depthFunc: behind ? THREE.GreaterDepth : THREE.LessEqualDepth,
      vertexShader: `${HEAD} varying float vRow; void main(){ vUv = cell.xy + uv * cell.zw; vRow = uv.y; vShow = place.w; vTint = tint; vec4 c = modelViewMatrix * vec4(place.xyz, 1.); c.xy += position.xy * shape.xy; gl_Position = projectionMatrix * c; }`,
      fragmentShader: `varying vec2 vUv; varying float vShow, vRow; varying vec3 vTint; uniform sampler2D map; uniform float clock, strong;
        void main(){ vec4 c = texture2D(map, vUv); float lines = .5 + .5 * sin(vRow * 120. - clock * 5.), sweep = smoothstep(.12, 0., abs(fract(clock * .16) * 1.6 - .3 - vRow));
          gl_FragColor = vec4(c.rgb * (.88 + .12 * lines + .3 * sweep) + vTint * .12 * sweep, c.a * vShow * strong * (.9 + .1 * lines)); if (gl_FragColor.a < .004) discard; ${END} }`,
    });
    const beam = new THREE.ShaderMaterial({
      uniforms: { clock: this.clock }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      // It widens from a point on the ground to the width of the name.
      vertexShader: `${HEAD} void main(){ vUv = uv; vShow = place.w; vTint = tint; vec3 across = normalize(vec3(viewMatrix[0][0], 0., viewMatrix[2][0]));
        vec3 p = vec3(place.x, mix(shape.z, place.y - shape.y * .5, uv.y), place.z) + across * position.x * mix(.5, shape.x * .8, uv.y); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
      fragmentShader: `varying vec2 vUv; varying float vShow; varying vec3 vTint; uniform float clock;
        void main(){ float side = 1. - abs(vUv.x - .5) * 2.; gl_FragColor = vec4(vTint * 1.2, vShow * smoothstep(0., .5, side) * mix(.42, .1, vUv.y) * (.85 + .15 * sin(vUv.y * 60. - clock * 6.))); ${END} }`,
    });
    this.group = new THREE.Group(); this.group.visible = false; scene.add(this.group);
    [beam, word(true), word(false)].forEach((m, i) => { const mesh = new THREE.Mesh(form, m); mesh.frustumCulled = false; mesh.renderOrder = 20 + i; this.group.add(mesh); });
  }

  /** `hush` hides them for as long as something else needs the view, such as a face close by. */
  tick(dt, camera, hush = false) {
    const still = this.calm.matches, want = this.on && !hush ? 1 : 0;
    this.up = still ? want : Math.max(0, Math.min(1, this.up + (want ? dt / 0.9 : -dt / 0.35)));
    this.group.visible = this.up > 0; if (!this.group.visible) return;
    if (!still) this.clock.value += dt;
    this.ghost.value = 0.3 * Math.min(1, Math.max(0, (camera.position.y - 12) / 20));         // from the air they are also seen through what stands in front; down in the street that would be a jumble
    camera.updateMatrixWorld(); const high = innerHeight, dot = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / high, p = new THREE.Vector3(), boxes = [], rise = smooth(this.up);
    for (const a of this.areas) {
      a.top = a.foot + 1 + (hang(a, camera.position.y - a.foot, Math.hypot(a.x - camera.position.x, a.z - camera.position.z)) - 1) * rise; p.set(a.x, a.top, a.z); a.far = p.distanceTo(camera.position); p.applyMatrix4(camera.matrixWorldInverse); const deep = -p.z, s = SIZE[a.big];
      a.h = Math.max(s.least, Math.min(s.most, s.h / (dot * Math.max(1, deep)))) * dot * Math.max(1, deep); a.w = a.h * a.aspect;
      a.seen = deep > 6; if (!a.seen) continue;
      p.applyMatrix4(camera.projectionMatrix); boxes.push({ id: a.id, x: p.x * innerWidth / 2, y: p.y * high / 2, w: a.w / (dot * deep), h: a.h / (dot * deep), far: a.far, big: a.big, on: a.on });
    }
    const kept = uncrowd(boxes.filter((b) => Math.abs(b.x) < (innerWidth + b.w) / 2 && Math.abs(b.y) < (high + b.h) / 2));
    this.areas.forEach((a, i) => {
      a.on = kept.has(a.id); const to = a.on ? 1 : 0; a.show = still || !a.seen ? to : a.show + (to - a.show) * Math.min(1, dt * 7);
      this.place.setXYZW(i, a.x, a.top, a.z, a.seen ? a.show * rise * Math.min(1, Math.max(0, (a.far - 9) / 14)) : 0); this.shape.setXYZW(i, a.w, a.h, a.foot, rise);
    });
    this.place.needsUpdate = this.shape.needsUpdate = true;
  }
}
