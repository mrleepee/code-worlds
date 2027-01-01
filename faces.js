// Faces and hair. A head is a mix of twelve measured heads (see blender/human.py); skin, brows, eyes and hair are drawn here.
// Everything is placed on the first of those heads: each point remembers where it sat there (ref), so paint follows any mix.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { AXIS, HIGH, LOW, ROUND } from './likeness.js';

const EYE = new THREE.Vector3(0.0294, 1.667, 0.13), BASE = 'caucasian-male-young';
/** A soft light from over your shoulder while you talk to someone, as a photographer would add. */
export const portrait = { value: 0 };
const KEYLIGHT = `{ vec3 key = normalize(vec3(-.55, .5, .7)); reflectedLight.directDiffuse += diffuseColor.rgb * portrait * vec3(1., .93, .84) * .3183 * pow(max(0., dot(normal, key) * .8 + .2), 1.4);
        vec3 half1 = normalize(key + normalize(vViewPosition)); reflectedLight.directSpecular += portrait * .05 * pow(max(0., dot(normal, half1)), 28.) * vec3(1., .95, .9); }`;
export const EXPRESSIONS = ['blink', 'wide', 'open', 'smile', 'pucker', 'stretch', 'browsUp', 'browsDown'];

/** How much of each measured body goes into a person. */
export function recipe({ female = 0, old = 0, african = 0, asian = 0, ...features }) {
  const parts = {};
  for (const [race, r] of [['caucasian', 1 - african - asian], ['african', african], ['asian', asian]]) for (const [sex, s] of [['male', 1 - female], ['female', female]]) for (const [age, a] of [['young', 1 - old], ['old', old]]) {
    const part = r * s * a, key = `${race}-${sex}-${age}`;
    if (part > 0.001 && key !== BASE) parts[key] = part;
  }
  return Object.assign(parts, features);
}

/** One person's version of a mesh from the file. `bend` moves each point on from there, for a head that is shaped after a photo. */
export function mould(mesh, parts, expressions = false, bend = null) {
  const from = mesh.geometry, names = mesh.morphTargetDictionary ?? {}, base = from.attributes.position, n = base.count;
  const at = new Float32Array(n * 3); for (let i = 0; i < n; i++) { at[3 * i] = base.getX(i); at[3 * i + 1] = base.getY(i); at[3 * i + 2] = base.getZ(i); }
  const ref = at.slice(), shape = (name) => from.morphAttributes.position?.[names[name]];
  for (const [name, amount] of Object.entries(parts)) {
    const d = shape(name); if (!d) continue;
    for (let i = 0; i < n; i++) { at[3 * i] += d.getX(i) * amount; at[3 * i + 1] += d.getY(i) * amount; at[3 * i + 2] += d.getZ(i) * amount; }
  }
  if (bend) { const p = [0, 0, 0], by = [0, 0, 0]; for (let i = 0; i < n; i++) { p[0] = at[3 * i]; p[1] = at[3 * i + 1]; p[2] = at[3 * i + 2]; bend(p, by); for (let k = 0; k < 3; k++) at[3 * i + k] += by[k]; } }
  const g = new THREE.BufferGeometry(); g.setIndex(from.index);
  g.setAttribute('position', new THREE.BufferAttribute(at, 3)); g.setAttribute('ref', new THREE.BufferAttribute(ref, 3));
  for (const k of ['skinIndex', 'skinWeight']) g.setAttribute(k, from.attributes[k]);
  if (from.attributes.color) g.setAttribute('mask', from.attributes.color);
  g.computeVertexNormals();
  if (expressions) {
    g.morphTargetsRelative = true; g.morphAttributes.position = []; g.morphAttributes.normal = [];
    const normal = g.attributes.normal.array, probe = new THREE.BufferGeometry(); probe.setIndex(from.index);
    for (const name of EXPRESSIONS) {
      const d = shape(name), by = new Float32Array(n * 3), there = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { by[3 * i] = d.getX(i); by[3 * i + 1] = d.getY(i); by[3 * i + 2] = d.getZ(i); }
      for (let i = 0; i < 3 * n; i++) there[i] = at[i] + by[i];
      probe.setAttribute('position', new THREE.BufferAttribute(there, 3)); probe.deleteAttribute('normal'); probe.computeVertexNormals();
      const turn = Float32Array.from(probe.attributes.normal.array, (v, i) => v - normal[i]);
      g.morphAttributes.position.push(new THREE.BufferAttribute(by, 3)); g.morphAttributes.normal.push(new THREE.BufferAttribute(turn, 3));
    }
  }
  return g;
}

export const NOISE = `
  float r3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(mix(r3(i), r3(i + vec3(1,0,0)), f.x), mix(r3(i + vec3(0,1,0)), r3(i + vec3(1,1,0)), f.x), f.y), mix(mix(r3(i + vec3(0,0,1)), r3(i + vec3(1,0,1)), f.x), mix(r3(i + vec3(0,1,1)), r3(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
/** Where hair starts: the lowest height above the eyes at each depth, front to back. The same line is used to paint and to plant. */
const LINE = [[0.2, 0.064], [0.112, 0.064], [0.09, 0.042], [0.08, -0.008], [0.072, 0.018], [0.03, 0.02], [0.012, -0.055], [-0.2, -0.062]];
const hairline = (z) => { for (let i = 1; i < LINE.length; i++) if (z >= LINE[i][0]) { const [a, b] = [LINE[i - 1], LINE[i]]; return b[1] + ((a[1] - b[1]) * (z - b[0])) / (a[0] - b[0]); } return LINE.at(-1)[1]; };
const lineGlsl = `float hairline(float z){ ${LINE.slice(1).map(([z, h], i) => `if (z >= ${z.toFixed(4)}) return mix(${h.toFixed(4)}, ${LINE[i][1].toFixed(4)}, (z - (${z.toFixed(4)})) / ${(LINE[i][0] - z).toFixed(4)});`).join(' ')} return ${LINE.at(-1)[1].toFixed(4)}; }`;
const beardline = (z) => -0.058 + 0.036 * THREE.MathUtils.smoothstep(0.155 - z, 0, 0.075);

export function skinMaterial(look) {
  const m = new THREE.MeshStandardMaterial({ color: look.skin, roughness: 0.52 }), hair = new THREE.Color(look.hair ?? '#3a2a22');
  const u = { hairColor: { value: hair }, scalp: { value: look.bald ? 0 : 1 }, brow: { value: look.female > 0.5 ? 0.75 : 1.1 }, stubble: { value: look.stubble ?? 0 }, rouge: { value: look.female > 0.5 ? 1 : 0 }, old: { value: look.old ?? 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { portrait }, look.picture ? { picture: { value: look.picture } } : {}); if (look.picture) s.defines = { ...s.defines, PICTURE: '' };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 ref; attribute vec4 mask; varying vec3 vRef; varying vec3 vMask;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRef = ref; vMask = mask.xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRef, vMask; uniform vec3 hairColor; uniform float scalp, brow, stubble, rouge, old, portrait; float lipsAt = 0., hairAt = 0.; ${NOISE} ${lineGlsl}
      #ifdef PICTURE
        uniform sampler2D picture;
      #endif
      vec3 dent(vec3 at, vec3 n, float h){ vec3 dx = dFdx(at), dy = dFdy(at), r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1); return normalize(abs(det) * n - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fine = length(fwidth(vRef)), h = vRef.y - ${EYE.y}, ax = abs(vRef.x); vec3 tone = diffuseColor.rgb;
        float depth = 1. - smoothstep(.1, .5, dot(tone, vec3(.33)));                       // darker skin shows less red
        tone *= .93 + .14 * n3(vRef * 55.) + .05 * (n3(vRef * 420.) - .5);
        tone = mix(tone, tone * vec3(1.06, .74, .68), vMask.y * mix(.45, .2, depth));
        tone *= mix(vec3(1.), vec3(.8, .66, .66), (1. - smoothstep(.007, .021, length(vec2((ax - ${EYE.x}) * .8, h + .003)))) * step(.1, vRef.z) * .6);
        tone = mix(tone, tone * vec3(.75, .62, .55), old * smoothstep(.62, .85, n3(vRef.yzx * 210. + vRef * 90. + 3. * n3(vRef * 300.))) * .3);
        lipsAt = vMask.x; tone = mix(tone, mix(tone * vec3(.88, .5, .5), vec3(.52, .1, .12), rouge * .35), lipsAt * .82);
        float grain = n3(vec3(vRef.x * 260., vRef.y * 900. + ax * 900., vRef.z * 260.));
        float along = (ax - .011) / .043, arch = .0165 + .0085 * sin(clamp(along, 0., 1.) * 2.5) - .002 * along, wide = mix(.0048, .0017, smoothstep(.25, 1., along)) * brow;
        float browAt = smoothstep(0., .1, along) * (1. - smoothstep(.86, 1.02, along)) * (1. - smoothstep(wide * .45, wide * 1.15, abs(h - arch) + (grain - .5) * .0022)) * step(.08, vRef.z);
        #ifdef PICTURE                                                                       // the photo has its own brows, lips, stubble and shades of skin
          vec2 spot = vec2(.5 + atan(vRef.x, vRef.z - ${AXIS}) / ${(2 * ROUND).toFixed(4)}, (vRef.y - ${LOW}) / ${(HIGH - LOW).toFixed(4)}); vec3 shown = texture2D(picture, spot).rgb;
          tone = (spot.y > .01 && spot.y < .99 && abs(spot.x - .5) < .495 ? shown : diffuseColor.rgb) * (.97 + .06 * n3(vRef * 420.)); browAt = 0.;
        #endif
        float jaw = (1. - smoothstep(-.006, .006, h - (-.058 + .036 * smoothstep(0., .075, .155 - vRef.z)))) * smoothstep(-.125, -.105, h) * smoothstep(.055, .085, vRef.z) * (1. - lipsAt);
        float up = h - hairline(vRef.z); hairAt = scalp * smoothstep(-.016, .005, up + (n3(vec3(vRef.x * 1300., vRef.y * 260., vRef.z * 500.)) - .5) * .016) * (1. - vMask.z * step(vRef.z, .085) * step(h, .03));
        tone = mix(tone, tone * .55 + hairColor * .2, jaw * stubble * (.45 + .55 * n3(vRef * 1500.)));
        tone = mix(tone, hairColor * .75, max(browAt * (.7 + .3 * grain), hairAt * .94));
        diffuseColor.rgb = tone;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor - .07 * step(.13, vRef.z), .36, lipsAt), .85, max(hairAt, browAt)) + .08 * (n3(vRef * 900.) - .5);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float close = 1. - smoothstep(.00025, .0012, fine);
        if (close > 0.) { float pores = n3(vRef * 1500.) * .00011 + n3(vRef * 700.) * .00012 + lipsAt * n3(vec3(vRef.x * 1400., vRef.y * 160., 0.)) * .00022 + old * n3(vec3(vRef.x * 60., vRef.y * 420., vRef.z * 60.)) * .0003; normal = dent(-vViewPosition, normal, pores * close); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          float edge = dot(normal, directionalLights[0].direction);                           // light that has been through skin comes out red at the edge of the shade
          reflectedLight.directDiffuse += diffuseColor.rgb * directLight.color * vec3(.07, .018, .01) * smoothstep(-.45, .02, edge) * (1. - smoothstep(.02, .45, edge)) * (1. - hairAt);
        #endif
        ${KEYLIGHT}`);
  };
  m.customProgramCacheKey = () => (look.picture ? 'skin from a photo' : 'skin');
  return m;
}

export function eyeMaterial(iris) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.03 }), u = { iris: { value: new THREE.Color(iris) } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 facing; varying vec3 vFacing;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacing = facing;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vFacing; uniform vec3 iris; ${NOISE}`).replace('#include <color_fragment>', `
      vec3 d = normalize(vFacing); float r = length(d.xy) + step(d.z, 0.) * 2., a = atan(d.y, d.x), px = fwidth(r) + .004;
      float ray = n3(vec3(cos(a) * 9., sin(a) * 9., r * 3.)) * .6 + n3(vec3(cos(a) * 26., sin(a) * 26., r * 5.)) * .6;
      vec3 white = mix(vec3(.83, .8, .77), vec3(.72, .42, .37), smoothstep(.55, 1., r) * .55), ring = iris * (.35 + 1.25 * ray) * mix(1.15, .6, smoothstep(.2, .43, r));
      vec3 c = mix(ring, iris * .1, smoothstep(.37, .445, r)); c = mix(c, white, smoothstep(.435 - px, .465 + px, r)); c = mix(vec3(.004), c, smoothstep(.17 - px, .185 + px, r));
      diffuseColor.rgb = c * mix(1., .42, smoothstep(.05, .5, d.y));`);                           // the lid shades the top
  };
  m.customProgramCacheKey = () => 'eye';
  return m;
}

export function lashMaterial(thick) {
  const m = new THREE.MeshStandardMaterial({ color: '#120d0b', roughness: 0.7, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  m.onBeforeCompile = (s) => {
    s.uniforms.thick = { value: thick };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 ref; varying vec3 vRef;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRef = ref;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRef; uniform float thick;').replace('#include <color_fragment>', `
      vec2 e = vec2(abs(vRef.x) - ${EYE.x}, vRef.y - ${EYE.y}); float out1 = smoothstep(.1375, .1505, vRef.z + abs(e.x) * .28), at = abs(fract(e.x * 1100.) - .5) * 2.;
      diffuseColor.a = thick * (e.y > -.001 ? 1. : .3) * mix(1., .55 * smoothstep(1., .2, at), smoothstep(.1, .5, out1)) * (1. - smoothstep(.75, 1., out1));`);
  };
  m.customProgramCacheKey = () => 'lash';
  return m;
}

/** Teeth and tongue: darker the further back they are, as lips and cheeks keep the light out. */
export function mouthMaterial(name) {
  const m = new THREE.MeshStandardMaterial({ color: name === 'teeth' ? '#d9cfbf' : '#a8524e', roughness: 0.3 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 ref; varying vec3 vRef;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRef = ref;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRef;').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      float inFront = smoothstep(.1, .15, vRef.z); reflectedLight.directDiffuse *= inFront * .5; reflectedLight.indirectDiffuse = diffuseColor.rgb * clamp(dot(reflectedLight.indirectDiffuse, vec3(.5)), .16, .4) * inFront; reflectedLight.directSpecular *= inFront; reflectedLight.indirectSpecular *= inFront * .4;`);
  };
  m.customProgramCacheKey = () => 'mouth';
  return m;
}

export const eyeball = (detail) => { const g = new THREE.SphereGeometry(1, detail, detail >> 1).rotateX(Math.PI / 2); g.setAttribute('facing', g.attributes.position.clone()); return g; };

/** Eye centres and size in a mixed head. */
export function eyesOf(g) {
  const p = g.attributes.position, left = new THREE.Box3(), right = new THREE.Box3(), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); (v.x > 0 ? left : right).expandByPoint(v); }
  const size = left.getSize(new THREE.Vector3()), r = Math.max(size.x, size.y) / 2;
  return [left, right].map((b) => { const c = b.getCenter(new THREE.Vector3()); c.z = b.max.z - r; return { at: c, r }; });
}

/** Round wire glasses, made to fit one pair of eyes. */
export function spectacles(eyes, head) {
  const at = eyes[0].at, z = Math.max(eyes[0].at.z + eyes[0].r + 0.012, at.z + 0.028), R = head.attributes.ref, P = head.attributes.position, wire = 0.0011, r = 0.0215;
  let wide = 0.07; for (let i = 0; i < P.count; i++) if (Math.abs(R.getY(i) - EYE.y) < 0.02 && R.getZ(i) > 0.085 && R.getZ(i) < 0.11) wide = Math.max(wide, Math.abs(P.getX(i)));
  const bar = (...points) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 10, wire, 6), y = at.y - 0.002, c = Math.max(at.x, r + 0.006), out = wide + 0.002, parts = [bar([-(c - r), y + 0.004, z], [0, y + 0.008, z + 0.002], [c - r, y + 0.004, z])];
  for (const s of [1, -1]) parts.push(new THREE.TorusGeometry(r, wire * 1.15, 8, 40).translate(s * c, y, z), bar([s * (c + r), y + 0.004, z], [s * out, y + 0.004, z - 0.012], [s * out, y + 0.003, z - 0.05], [s * (out - 0.002), y, 0.03]));
  return mergeGeometries(parts);
}

// ---- hair: planted on the head, then grown a step at a time ----
export function hairMaterial(color) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.62, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.portrait = portrait;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 along; attribute vec3 strand; varying vec3 vAlong, vAcross, vStrand;')
      .replace('#include <project_vertex>', `vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.); vAlong = normalize(mat3(modelViewMatrix) * along);
        vAcross = normalize(cross(vAlong, normalize(mvPosition.xyz))); mvPosition.xyz += vAcross * strand.x * length(modelViewMatrix[0].xyz); vStrand = vec3(sign(strand.x), strand.yz); gl_Position = projectionMatrix * mvPosition;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAlong, vAcross, vStrand; uniform float portrait;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= (.55 + .75 * vStrand.y) * mix(.45, 1.1, smoothstep(0., .5, vStrand.z));')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal + vAcross * vStrand.x * .55); normal = normalize(normal - vAlong * dot(normal, vAlong) * .8);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          float across = dot(vAlong, normalize(directionalLights[0].direction + normalize(vViewPosition)));
          reflectedLight.directSpecular += (reflectedLight.directDiffuse * 2.2 + .02 * reflectedLight.directDiffuse / max(diffuseColor.rgb, .02)) * pow(max(0., 1. - across * across), 40.) * vStrand.y;
        #endif
        ${KEYLIGHT}`);
  };
  m.customProgramCacheKey = () => 'hair';
  return m;
}

const STYLES = {
  short: { long: 0.04, lift: 0.3, fall: 0.35, puff: 0.012 }, crop: { long: 0.016, lift: 0.75, fall: 0, puff: 0.004 }, swept: { long: 0.075, lift: 0.1, fall: 0, puff: 0.016, back: 1 },
  bob: { long: 0.21, lift: 0.12, fall: 2, puff: 0.012 }, long: { long: 0.31, lift: 0.12, fall: 2, puff: 0.014 }, bun: { long: 0.15, lift: 0.12, fall: 0, puff: 0.006, bun: 1 }, curls: { long: 0.05, lift: 1.1, fall: 0, puff: 0.03, curl: 0.007 },
  beard: { long: 0.045, lift: 0.5, fall: 0.8, puff: 0.004, beard: 1 }, moustache: { long: 0.02, lift: 0.35, fall: 0.6, puff: 0, beard: 2 },
  flowing: { long: 0.27, lift: 0.5, fall: 0.3, puff: 0.004, beard: 1, hang: 1 }, drooping: { long: 0.085, lift: 0.3, fall: 0.5, puff: 0, beard: 2, hang: 1 }, fringe: { long: 0.2, lift: 0.12, fall: 2, puff: 0.012, bald: 1 }, bushy: { long: 0.02, lift: 0.9, fall: 0.5, puff: 0, brow: 1 },
};
const MID = new THREE.Vector3(0, 1.69, 0.045), HALF = new THREE.Vector3(0.079, 0.086, 0.103), KNOT = new THREE.Vector3(0, 1.735, -0.085);

/** Ribbons for one style. Many thin ones for a close look, a few broad ones from further off. */
export function growHair(head, { hair: styles = [], hat = Infinity, seed = 1 }, { count, width, steps }) {
  let s = seed * 7919 + 13; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const P = head.attributes.position, R = head.attributes.ref, N = head.attributes.normal, M = head.attributes.mask, ix = head.index.array;
  const pos = [], nor = [], tan = [], str = [], idx = [], v = [0, 1, 2].map(() => new THREE.Vector3()), at = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  const ribbon = (points, root, tone, broad) => {
    const first = pos.length / 3;
    points.forEach((p, i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], t = i / (points.length - 1), w = broad * (1 - 0.75 * t ** 3) * 0.5;
      for (const side of [-1, 1]) { pos.push(p.x, p.y, p.z); nor.push(root.x, root.y, root.z); tan.push(b.x - a.x, b.y - a.y, b.z - a.z); str.push(side * w, tone, t); }
      if (i) { const k = first + 2 * i; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    });
  };
  const inside = (p) => { e.copy(p).sub(MID); if (e.y < 0) e.y *= 0.3; return Math.hypot(e.x / HALF.x, e.y / HALF.y, e.z / HALF.z); };
  for (const name of styles) {
    const S = STYLES[name], faces = [], fits = [];
    let area = 0;
    for (let i = 0; i < ix.length; i += 3) {
      const [x, y, z] = [0, 1, 2].map((k) => (R.array[3 * ix[i] + k] + R.array[3 * ix[i + 1] + k] + R.array[3 * ix[i + 2] + k]) / 3), up = y - EYE.y;
      const ear = M.getZ(ix[i]) > 0.4 && z < 0.085 && up < 0.03, lip = M.getX(ix[i]) > 0.3;
      const ok = S.brow ? Math.abs(up - 0.0185 + 0.05 * Math.max(0, Math.abs(x) - 0.036)) < 0.0042 && Math.abs(x) > 0.011 && Math.abs(x) < 0.05 && z > 0.08 : S.bald ? up > hairline(z) + 0.002 && up < 0.05 && z < 0.075 && !ear : S.beard ? up < beardline(z) && up > -0.112 && z > 0.07 && !lip && (S.beard === 1 || (up > -0.075 && Math.abs(x) < 0.03 && z > 0.14)) : up > hairline(z) + 0.002 && !ear;
      if (!ok) continue;
      v.forEach((q, k) => q.fromBufferAttribute(P, ix[i + k]));
      area += d.copy(v[1]).sub(v[0]).cross(e.copy(v[2]).sub(v[0])).length(); faces.push(i); fits.push(area);
    }
    const rough = steps < 8, many = Math.round(count * (S.brow ? 0.045 : S.bald ? (rough ? 1.5 : 1.1) : S.hang ? (rough ? 1.3 : 0.5) : S.beard ? (rough ? 0.8 : 0.22) : 1)), broad = width * (S.beard || S.brow || S.bald ? (rough ? 0.34 : 0.8) : 1);          // from further off a beard needs more and finer strands than hair does
    for (let k = 0; k < many; k++) {
      const pick = rnd() * area; let lo = 0, hi = fits.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (fits[m] < pick) lo = m + 1; else hi = m; }
      const i = faces[lo]; let a = rnd(), b = rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
      const mix = (A, to) => to.set(0, 0, 0).addScaledVector(v[0].fromBufferAttribute(A, ix[i]), 1 - a - b).addScaledVector(v[1].fromBufferAttribute(A, ix[i + 1]), a).addScaledVector(v[2].fromBufferAttribute(A, ix[i + 2]), b);
      mix(P, at); mix(N, n).normalize();
      if (at.y > hat && !S.beard && !S.brow) continue;
      const root = n.clone(), clump = Math.sin(Math.floor(at.x * 90) * 12.9 + Math.floor(at.y * 70) * 78.2 + Math.floor(at.z * 90) * 37.7) * 0.5, tone = 0.35 + 0.65 * rnd(), reach = Math.max(inside(at), 0.93), phase = rnd() * 6.28;
      const top = THREE.MathUtils.smoothstep(at.y, EYE.y + 0.04, EYE.y + 0.09), side = at.x + 0.02 > 0 ? 1 : -1, front = THREE.MathUtils.smoothstep(at.z, 0.075, 0.11), length = S.long * (0.75 + 0.4 * rnd()) * (S.bald ? 0.45 + 0.6 * rnd() : S.hang ? (S.beard === 1 ? 1.1 - 9 * Math.abs(at.x) : 1) : S.beard || S.brow || S.fall > 1 ? 1 : 0.55 + 0.45 * top), step = length / steps, points = [at.clone()];
      if (S.beard) d.set(at.x * 4, -1, 0.35); else if (S.bun) d.copy(KNOT).sub(at); else if (S.back) d.set(side * 0.25, 0.25 * top - 0.4 * (1 - top), -1);
      else if (S.fall > 1) d.set(side * (0.9 * top + 0.12), -0.35 - (1 - top), -0.35 * top - 0.12 - 1.6 * front); else d.set(0.8 * top + 0.1 * side * (1 - top), -0.9 * (1 - top), 0.4 * top - 0.45 * (1 - top));
      if (S.beard === 2) d.set(Math.sign(at.x) * 0.9, -0.7, 0); if (S.brow) d.set(side * 0.9, 0.25 - 12 * Math.max(0, Math.abs(at.x) - 0.03), 0.35);
      d.normalize(); d.x += clump * 0.3 + (rnd() - 0.5) * 0.22; d.y += (rnd() - 0.5) * 0.2; d.z += (rnd() - 0.5) * 0.22;
      d.addScaledVector(root, S.lift - Math.max(0, d.dot(root)));
      for (let j = 1; j <= steps; j++) {
        d.normalize(); if (S.fall > 1) d.lerp(e.set(side * (at.y > EYE.y + 0.06 ? 0.03 + 0.45 * front : 0.03), -1, 0), j === 1 ? 0.1 - 0.07 * front : at.z > 0.08 ? 0.22 : 0.42).normalize(); at.addScaledVector(d, step); if (S.hang) { const in1 = S.beard === 1 ? -at.x * 2.2 : side * 0.12; d.lerp(e.set(in1 + 0.16 * Math.sin(phase * 0.3 + j * 0.9), -1, S.beard === 1 ? 0.05 : 0.02), 0.3); } else if (S.fall <= 1) d.y -= S.fall * step * 9;
        if (S.bun) { d.lerp(e.copy(KNOT).sub(at).normalize(), 0.35); if (at.distanceTo(KNOT) < 0.02) break; }
        const t = j / steps, floor = reach + (S.puff * (0.35 + 0.65 * tone) * Math.min(1, t * 3)) / 0.09;
        if (!S.beard && !S.brow) { const q = inside(at); if (q < floor) { const y = at.y; at.sub(MID).multiplyScalar(floor / q).add(MID); if (y < MID.y) at.y = y; } }
        if (S.fall > 1 && at.z > 0.055 && at.y < EYE.y + 0.05) { at.x += (side * Math.max(Math.abs(at.x), 0.074 + 0.012 * tone) - at.x) * 0.5; at.z += (0.055 + 0.03 * tone - at.z) * 0.4; }   // hold it off the face
        if (S.fall > 1 && at.y < 1.6) { const r = Math.hypot(at.x, at.z - 0.01), keep = 0.074 + 0.012 * tone; if (r < keep) { at.x *= keep / r; at.z = 0.01 + ((at.z - 0.01) * keep) / r; } }
        const p = at.clone(); if (S.bald) p.x += 0.006 * t * Math.sin(phase * 0.5 + t * 7); if (S.curl) { const c = phase + t * 9; p.x += Math.cos(c) * S.curl * t; p.y += Math.sin(c) * S.curl * t; p.z += Math.sin(c + 1) * S.curl * t; }
        points.push(p);
      }
      if (points.length > 1) ribbon(points, root, tone, broad * (S.curl ? 1.3 : 1));
    }
    if (S.bun) for (let k = 0; k < many * 0.16; k++) {                       // wound round into a knot
      const tilt = (rnd() - 0.5) * 2.2, from = rnd() * 6.28, r = 0.034 * (0.88 + 0.14 * rnd()), points = [];
      for (let j = 0; j <= steps; j++) { const a = from + (j / steps) * 2.4; points.push(new THREE.Vector3(Math.cos(a) * Math.cos(tilt) * r, Math.sin(a) * Math.cos(tilt) * r, Math.sin(tilt) * r * 0.85).add(KNOT)); }
      ribbon(points, points[steps >> 1].clone().sub(KNOT).normalize(), 0.35 + 0.65 * rnd(), broad * 1.2);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, list] of [['position', pos], ['normal', nor], ['along', tan], ['strand', str]]) g.setAttribute(k, new THREE.Float32BufferAttribute(list, 3));
  g.setIndex(idx); g.boundingSphere = new THREE.Sphere(MID.clone(), 0.4);
  return g;
}

// ---- clothes ----
/** What things are made of. The shader below knows them by their place in this list. */
export const FABRICS = ['cotton', 'wool', 'knit', 'rib', 'denim', 'leather', 'metal', 'plastic', 'hivis'];
/** What is drawn on a piece, as well as the cloth itself. */
export const DRAWN = ['', 'shirt', 'trousers', 'jacket', 'shoe', 'waistcoat', 'hoodie'];

/** One material for all clothes. Each point says its colour, its fabric, what is drawn there and how much it belongs to an arm. Folds come where the body bends; seams, buttons, laces and the weave show as you get closer. */
export function clothMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 ref, cloth; varying vec3 vRef; varying float vArm; flat varying vec2 vCloth;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRef = ref; vCloth = cloth.xy; vArm = cloth.z;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRef; varying float vArm; flat varying vec2 vCloth; float high = 0., rough = .88, shine = 0., fuzz = 0.; ${NOISE}
      vec3 dent(vec3 at, vec3 n, float h){ vec3 dx = dFdx(at), dy = dFdy(at), r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1); return normalize(abs(det) * n - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2)); }
      float line(float d, float wide, float px){ return 1. - smoothstep(wide, wide + max(px, .0004), abs(d)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        int made = int(vCloth.x + .5), drawn = int(vCloth.y + .5); vec3 tone = diffuseColor.rgb; float fine = length(fwidth(vRef)), ax = abs(vRef.x), y = vRef.y, px = fine * .7;
        float near = 1. - smoothstep(.0005, .0018, fine), mid = 1. - smoothstep(.003, .012, fine), front = step(.03, vRef.z), light1 = dot(tone, vec3(.33));
        bool leg = y < .98 && vArm < .5; vec3 hub = vArm > .5 ? vec3(mix(.226, .195, clamp((y - .93) / .47, 0., 1.)), 0., .025) : leg ? vec3(.104, 0., -.002) : y > 1.5 ? vec3(0., 0., .045) : vec3(0., 0., .02);
        float round1 = atan((vArm > .5 || leg ? ax : vRef.x) - hub.x, vRef.z - hub.z) * (vArm > .5 ? .045 : leg ? .075 : y > 1.5 ? .095 : .15);      // how far round the limb or body
        // folds
        float bend = exp(-pow((y - 1.17) / .09, 2.)) * smoothstep(.3, .7, vArm) * 1.2 + exp(-pow((y - 1.02) / .1, 2.)) * (1. - vArm) + .9 * exp(-pow((y - .53) / .1, 2.)) + 1.1 * exp(-pow((y - .14) / .07, 2.)) + .9 * exp(-pow((y - 1.4) / .07, 2.)) * smoothstep(.1, .17, ax) + .3;
        if (made >= 5) bend *= .12; if (drawn == 4) bend = 0.;
        float fold = n3(vec3(vRef.x * 11. + y * 8., y * 30. + n3(vRef * 7.) * 9., vRef.z * 11.)) * .7 + n3(vec3(vRef.x * 26., y * 52. + 4. * n3(vRef * 12.), vRef.z * 26.)) * .3;
        high += fold * .0125 * bend * (1. - smoothstep(.01, .04, fine));
        tone *= mix(1., .7 + .6 * fold, min(1., bend) * .55) * (.95 + .1 * n3(vRef * 16.));
        float stitch = smoothstep(.25, .5, abs(fract((y + round1) * 330.) - .5));
        if (made == 0) { tone *= 1. + .1 * near * (n3(vec3(vRef.x * 1500., y * 420., vRef.z * 1500.)) - .5); high += sin(round1 * 5200.) * sin(y * 5200.) * .00006 * (1. - smoothstep(.0002, .0006, fine)); }
        else if (made == 1) { float fleck = n3(vRef * 900.) * near + n3(vRef * 260.) * mid; tone *= 1. + .32 * (fleck - .5 * near - .5 * mid); tone += (tone * .8 + .004) * smoothstep(.72, .9, n3(vRef * 620.)) * near; high += fleck * .00018 * near; rough = .95; fuzz = .5; }
        else if (made == 2) { float u = round1 / .0068, v = y / .0062 + abs(fract(u) - .5) * 1.3, loop = sin(fract(u) * 3.1416) * (.62 + .38 * abs(sin(v * 3.1416))), show = 1. - smoothstep(.0012, .0035, fine); tone *= mix(1., .68 + .46 * loop, show); high += loop * .0011 * show; rough = .96; fuzz = .8; }
        else if (made == 3) { float rib = abs(sin(round1 / .0068 * 1.5708)), show = 1. - smoothstep(.0012, .004, fine); tone *= mix(1., .62 + .5 * rib, show); high += rib * .0016 * show; rough = .96; fuzz = .7; }
        else if (made == 4) { float twill = sin((round1 + y) * 5200.) * (1. - smoothstep(.0002, .0007, fine)); tone = mix(tone, tone * .8 + vec3(.07, .085, .11), smoothstep(.3, .8, n3(vRef * vec3(24., 9., 24.))) * .5 + .6 * exp(-pow((y - .62) / .15, 2.)) * smoothstep(.02, .07, vRef.z)); tone *= 1. + .12 * twill + .22 * near * (n3(vec3(round1 * 900., y * 120., 0.)) - .5); rough = .9; }
        else if (made == 5) { float grain = n3(vRef * 420.) * .6 + n3(vRef * 980.) * .4; tone *= mix(1., .8 + .35 * grain, mid); high += grain * .0003 * near; rough = .44; }
        else if (made == 6) { rough = .3 + .14 * n3(vRef * 90.); shine = .85; tone *= .85 + .25 * n3(vRef * 45.); }
        else if (made == 7) { rough = .38; }
        else if (made == 8) { rough = .7; float band = max(max(line(y - 1.04, .019, px), line(y - 1.17, .019, px)), line(ax - .1, .016, px) * step(1.17, y)), mesh1 = sin(round1 * 3000.) * sin(y * 3000.) * near; tone = mix(tone * (1. + .12 * mesh1), vec3(.66, .69, .7) * (.9 + .2 * mesh1), band); rough = mix(rough, .28, band); }
        // what is sewn on
        float seam = 0., button = 0.; vec2 b = vec2(9.);
        if (drawn == 1 && front > 0. && vArm < .5) { seam = line(ax - .0155, .0005, px) * .6 + line(vRef.x - .0155, .001, px) * .4; b = vec2(vRef.x, mod(y - 1.465, .083) - .0415) / .0054; }
        if (drawn == 5 && front > 0. && vArm < .5) { seam = line(vRef.x - .012, .0007, px); b = vec2(vRef.x + .004, mod(y - .99, .062) - .031) / .0068; if (y > 1.24) b = vec2(9.); seam = max(seam, line(y - 1.07 - .1 * (ax - .09), .0012, px) * step(.055, ax) * step(ax, .135)); }
        if (drawn == 3) {
          if (front > 0. && vArm < .5) { b = vec2(vRef.x + .006, abs(y - 1.06) - .045) / .0098; seam = line(y - 1.305 - .12 * (vRef.x - .085), .0045, px) * step(abs(vRef.x - .088), .032) * .7; }
          if (vArm > .6 && vRef.z < .005) { b = vec2(ax - .236, mod(y - .922, .017) - .0085) / .0058; if (y > .973 || y < .922) b = vec2(9.); }
        }
        if (drawn == 2) { float side = line(vRef.z + .002, .0007, px) * step(.125, ax), slant = line(vRef.z - .062 + .42 * (y - .99), .001, px) * step(.12, ax) * step(.95, y) * step(y, 1.07), fly = line(vRef.x - .016, .0006, px) * front * step(.95, y); seam = max(max(side, slant), fly * .7);
          if (made == 4) { float gold = max(max(line(vRef.z - .003, .0006, px) * step(.125, ax), line(y - .112, .0008, px)), max(line(vRef.z - .058 + .42 * (y - .99), .0007, px) * step(.12, ax) * step(.95, y) * step(y, 1.07), line(vRef.x - .019, .0006, px) * front * step(.95, y))); tone = mix(tone, vec3(.62, .33, .1), gold * stitch * mid); }
          else high += line(ax - .104, .0004, px) * front * .0012 * step(y, .9); }
        if (drawn == 4) { float along = vRef.z, over = ax - .105 - .012 * smoothstep(.05, .15, along), laces = step(.028, along) * step(along, .1) * step(abs(over), .021) * step(.05, y), k = fract(along / .0125 + abs(over) * 9.); seam = max(line(along - .125 + 6. * over * over, .0008, px), line(abs(over) - .025, .0008, px) * step(along, .1) * step(.02, along)) * .7; float cord = laces * smoothstep(.28, .38, k) * (1. - smoothstep(.62, .72, k)); tone = mix(tone, light1 > .3 ? vec3(.3, .36, .5) : tone * 2.2 + .03, cord * mid); high += cord * .0016; }
        if (drawn == 6 && front > 0. && vArm < .5) { float cord = line(ax - .032 - .004 * sin(y * 40.), .0026, px) * step(1.3, y); float tip = cord * step(y, 1.318); tone = mix(tone, mix(vec3(.9), vec3(.35), tip), cord); high += cord * .002; }
        tone *= 1. - .62 * seam * mid; high -= seam * .0012 * mid;
        float r = length(b); button = (1. - smoothstep(1. - 30. * px, 1., r)) * mid;
        if (button > 0.) { float holes = 1. - smoothstep(.1, .17, length(abs(b) - .24)); vec3 horn = light1 > .35 && drawn != 3 ? vec3(.72, .7, .66) : mix(tone * .35, vec3(.05, .035, .028), .6); tone = mix(tone, horn * (1. + .5 * smoothstep(.62, .8, r)) * (1. - .8 * holes), button); rough = mix(rough, .3, button); high += button * (.0012 + .0005 * smoothstep(.62, .85, r)); }
        else if (r < 1.5) tone *= mix(1., .72, mid * (1.5 - r) * 2. * step(1., r));
        if (drawn == 2) tone *= 1. - .3 * smoothstep(.07, .02, ax) * smoothstep(.5, .85, y);          // less light gets between the legs
        if (vArm < .5 && y > 1.) tone *= 1. - .3 * smoothstep(.13, .18, ax) * (1. - smoothstep(1.3, 1.4, y));          // or under the arms
        diffuseColor.rgb = tone;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = shine;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = dent(-vViewPosition, normal, high);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { float rim = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.); reflectedLight.indirectDiffuse *= 1. + fuzz * 1.6 * rim; reflectedLight.directDiffuse *= 1. + fuzz * rim; }`);
  };
  m.customProgramCacheKey = () => 'cloth';
  return m;
}
