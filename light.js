// The sky, the sun, and the picture as it leaves the camera.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const color = (c) => new THREE.Color(c);

/** What each time of day looks like. night runs from 0 to 1 and lights windows, lamps and signs; wet does the paving. */
export const MOODS = {
  day: {
    low: color('#cfe3f5'), top: color('#2f80dc'), bounce: color('#d8cbb0'), glow: color('#fff0cf'), cloud: color('#ffffff'), shade: color('#b9cbe4'),
    sun: new THREE.Vector3(46, 62, 54).normalize(), sunColor: '#ffe9c8', sunPower: 3.6, sky: 0.9, exposure: 1.0,
    clouds: 0.85, disc: 14, halo: 0.25, stars: 0, fog: [170, 720], night: 0, wet: 0, bloom: 0.16, threshold: 1.25, tint: color('#ffffff'),
  },
  dusk: {
    low: color('#9a8fb4'), top: color('#14306f'), bounce: color('#33405f'), glow: color('#ff9a52'), cloud: color('#ff9f7a'), shade: color('#46568c'),
    sun: new THREE.Vector3(-34, 21, 84).normalize(), sunColor: '#ffa566', sunPower: 1.45, sky: 0.95, exposure: 1.0,
    clouds: 0.9, disc: 10, halo: 0.8, stars: 0.35, fog: [120, 640], night: 1, wet: 1, bloom: 0.42, threshold: 1.0, tint: color('#fffaf4'),
  },
};

const NOISE = `
  float rnd(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(rnd(i), rnd(i + vec2(1, 0)), f.x), mix(rnd(i + vec2(0, 1)), rnd(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return s; }`;

function skyMaterial() {
  const value = (v) => ({ value: v });
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { low: value(color(0)), top: value(color(0)), under: value(color(0)), glow: value(color(0)), cloud: value(color(0)), shade: value(color(0)), sun: value(new THREE.Vector3(0, 1, 0)), clouds: value(0), disc: value(0), halo: value(0), stars: value(0), time: value(0) },
    vertexShader: 'varying vec3 way; void main(){ way = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 way; uniform vec3 low, top, under, glow, cloud, shade, sun; uniform float clouds, disc, halo, stars, time; ${NOISE}
      void main(){
        vec3 d = normalize(way); float h = d.y, s = max(dot(d, sun), 0.);
        vec3 c = mix(low, top, pow(smoothstep(0., .8, h), .62));
        c += glow * halo * (.55 * pow(s, 5.) + .5 * pow(s, 40.)) * smoothstep(-.1, .05, h);
        if (h > .01) {
          vec2 star = floor(d.xz / (h + .4) * 260.); c += stars * step(.9975, rnd(star)) * smoothstep(.3, .7, h) * rnd(star + 3.);
          vec2 p = d.xz / (h + .16) * 1.25 + time * .004;
          float f = smoothstep(.46, .78, fbm(p)) * smoothstep(.015, .2, h) * clouds, thick = fbm(p * 1.9 + sun.xz * .35);
          c = mix(c, mix(cloud, shade, smoothstep(.35, .75, thick)) + glow * halo * pow(s, 8.) * .5, f);
          c += glow * disc * smoothstep(.99965, .99985, s) * (1. - f);
        }
        c = mix(c, under, smoothstep(.0, -.12, h));
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** What the paving and the sea read: how wet it is, the time, and the scene seen from below their surface. */
export const surface = {
  wet: { value: 0 }, night: { value: 0 }, time: { value: 0 }, mirror: { value: null }, mirrorAt: { value: new THREE.Matrix4() }, mirrorGround: { value: 0 }, mirrorSea: { value: 0 },
};

/** Paving: slabs, and after rain a dark sheen with puddles that hold the scene above them. */
export function pave(material, { avenue, north }) {
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { wet: surface.wet, mirror: surface.mirror, mirrorAt: surface.mirrorAt, mirrorOn: surface.mirrorGround });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAt; uniform float wet, mirrorOn; uniform sampler2D mirror; uniform mat4 mirrorAt; float puddle = 0., town = 0.; ${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        town = step(abs(vAt.x), 114.) * step(vAt.z, .0) * step(${north.toFixed(1)}, vAt.z);
        float road = step(abs(vAt.x), ${(avenue / 2).toFixed(1)});
        vec2 slab = vAt.xz / mix(vec2(.9, .9), vec2(1.4, 1.05), road); slab.x += .5 * mod(floor(slab.y), 2.);
        vec2 wide = fwidth(vAt.xz) * 1.1 + 1e-4, gap = abs(fract(slab) - .5);
        float seen = town * (1. - smoothstep(.25, .8, max(wide.x, wide.y)));
        vec2 joint = smoothstep(.5 - .014 - wide, .5 - .014 + wide * .4, gap);
        diffuseColor.rgb *= 1. + seen * ((rnd(floor(slab)) - .5) * .09 - .15 * max(joint.x, joint.y));
        diffuseColor.rgb *= 1. + (fbm(vAt.xz * .09) - .47) * .22;
        puddle = wet * town * smoothstep(.5, .57, fbm(vAt.xz * vec2(.16, .1) + 7.));
        diffuseColor.rgb *= mix(1., mix(.5, mix(.44, .26, mirrorOn), puddle), wet * mix(.55, 1., town));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, mix(.62, mix(.3, .55, mirrorOn), puddle), wet * town);`)
      .replace('#include <opaque_fragment>', `
        if (wet * town * mirrorOn > .01) {
          vec4 m = mirrorAt * vec4(vAt, 1.); vec2 at = m.xy / m.w;
          at += (vec2(noise(vAt.xz * 9.), noise(vAt.xz * 9. + 40.)) - .5) * mix(.022, .003, puddle);
          float soft = mix(3.2, .4, puddle), run = mix(.02, .002, puddle); vec3 seenIn = vec3(0.);
          for (int i = -2; i <= 2; i++) seenIn += texture2D(mirror, at + vec2(0., float(i) * run), soft).rgb * .2;
          float graze = pow(1. - max(dot(normalize(vViewPosition), normal), 0.), 3.2);
          outgoingLight = mix(outgoingLight, min(seenIn, vec3(3.)), town * wet * mix(.1 + .5 * graze, .3 + .66 * graze, puddle));
        }
        #include <opaque_fragment>`);
  };
  return material;
}

/** Water: two sizes of ripple crossing each other. */
export function float(material, ripples) {
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { ripples: { value: ripples }, time: surface.time, mirror: surface.mirror, mirrorAt: surface.mirrorAt, mirrorOn: surface.mirrorSea });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt; uniform float time, mirrorOn; uniform sampler2D ripples, mirror; uniform mat4 mirrorAt; vec2 slope;')
      .replace('#include <normal_fragment_maps>', `
        vec2 q = vAt.xz;
        slope = texture2D(ripples, q * .061 + time * vec2(.011, .017)).xy + texture2D(ripples, q.yx * .023 - time * vec2(.007, .004)).xy + texture2D(ripples, q * .19 + time * vec2(-.03, .02)).xy - 1.5;
        slope *= .3 / (1. + vViewPosition.z * .012);
        normal = normalize((viewMatrix * vec4(slope.x, 1., slope.y, 0.)).xyz);`)
      .replace('#include <opaque_fragment>', `
        if (mirrorOn > .01) {
          vec4 m = mirrorAt * vec4(vAt, 1.); vec3 seenIn = texture2D(mirror, m.xy / m.w + slope * .12, 1.2).rgb;
          float graze = pow(1. - max(dot(normalize(vViewPosition), normal), 0.), 3.);
          outgoingLight = mix(outgoingLight, min(seenIn, vec3(3.)), .12 + .7 * graze);
        }
        #include <opaque_fragment>`);
  };
  return material;
}

/** Walls and windows. The glow attribute says how much a face shines after dark, and how much it is glass.
    rooms lists the plots (x0, z0, x1, z1) whose lights are out. */
export function glaze(material, rooms = null) {
  material.onBeforeCompile = (s) => {
    s.uniforms.night = surface.night; s.uniforms.rooms = { value: rooms };
    const out = rooms ? `uniform vec4 rooms[${rooms.length}];` : '', check = rooms ? `for (int i = 0; i < ${rooms.length}; i++) if (all(greaterThan(position.xz, rooms[i].xy)) && all(lessThan(position.xz, rooms[i].zw))) vGlow.x = 0.;` : '';
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 glow; varying vec2 vGlow; ${out}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvGlow = glow; ${check}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vGlow; uniform float night;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .12, vGlow.y);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, .45, vGlow.y);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow.x * night;');
  };
  return material;
}

/** The scene drawn from below a flat surface, for that surface to reflect. */
class Mirror {
  constructor() {
    this.camera = new THREE.PerspectiveCamera();
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.plane = new THREE.Plane(); this.turn = new THREE.Matrix4();
  }
  render(renderer, scene, camera, height, hide) {
    const cam = this.camera, up = new THREE.Vector3(0, 1, 0), ahead = new THREE.Vector3(0, 0, -1);
    this.turn.extractRotation(camera.matrixWorld);
    up.applyMatrix4(this.turn); ahead.applyMatrix4(this.turn);
    cam.position.set(camera.position.x, 2 * height - camera.position.y, camera.position.z);
    cam.up.set(up.x, -up.y, up.z);
    cam.lookAt(cam.position.x + ahead.x, cam.position.y - ahead.y, cam.position.z + ahead.z);
    cam.far = camera.far; cam.near = camera.near; cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    surface.mirrorAt.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // Cut away what is under the surface: the near plane is tilted to lie on it (Lengyel, oblique view frustum).
    this.plane.set(new THREE.Vector3(0, 1, 0), -height).applyMatrix4(cam.matrixWorldInverse);
    const e = cam.projectionMatrix.elements, c = new THREE.Vector4(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(q)); e[2] = c.x; e[6] = c.y; e[10] = c.z + 1 - 0.003; e[14] = c.w;
    const was = hide.map((o) => o.visible), auto = renderer.shadowMap.autoUpdate;
    hide.forEach((o) => { o.visible = false; }); renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target); renderer.clear(); renderer.render(scene, cam);
    renderer.shadowMap.autoUpdate = auto; hide.forEach((o, i) => { o.visible = was[i]; });
    surface.mirror.value = this.target.texture;
  }
}

const pass = (uniforms, fragmentShader) => new FullScreenQuad(new THREE.ShaderMaterial({
  uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }])), depthTest: false, depthWrite: false,
  vertexShader: 'varying vec2 at; void main(){ at = uv; gl_Position = vec4(position.xy, 1., 1.); }', fragmentShader,
}));
const draw = (quad, renderer, target, values) => { for (const [k, v] of Object.entries(values)) quad.material.uniforms[k].value = v; renderer.setRenderTarget(target); quad.render(renderer); };

export class Light {
  constructor(renderer, scene, camera, moods = MOODS) {
    Object.assign(this, { renderer, scene, camera, moods, best: true, clock: 0, wide: 1 });
    camera.layers.enable(1);
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.info.autoReset = false;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), skyMaterial()); this.sky.frustumCulled = false; this.sky.scale.setScalar(4);       // further off than anything can be seen from the highest flight
    this.sun = new THREE.DirectionalLight(); this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.05; this.sun.shadow.radius = 2;
    Object.assign(this.sun.shadow.camera, { left: -62, right: 62, top: 62, bottom: -62, near: 1, far: 230 });
    this.sun.shadow.mapSize.set(4096, 4096);
    scene.fog = new THREE.Fog('#ffffff', 1, 2);
    // Real light from the lamps near you and in the room you are in. The other lamps only paint a pool on the ground.
    this.lamps = Array.from({ length: 5 }, () => new THREE.PointLight('#ffb563', 0, 17, 1.6));
    this.room = new THREE.PointLight('#ffe2b4', 0, 16, 1.4);
    scene.add(this.sky, this.sun, this.sun.target, this.room, ...this.lamps);

    this.around = {};                                            // the sky as seen by shiny things, one for each mood
    this.mirror = new Mirror();
    this.frame = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) });
    const half = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.shut = half(); this.shut2 = half(); this.mixed = half();
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.2, 0.65, 1);
    this.corners = pass({ depth: null, near: camera.near, far: camera.far, lens: new THREE.Vector2(), texel: new THREE.Vector2() }, `
      #include <packing>
      varying vec2 at; uniform sampler2D depth; uniform float near, far; uniform vec2 lens, texel;
      const float R = 1.5;
      vec3 place(vec2 uv){ float z = perspectiveDepthToViewZ(texture2D(depth, uv).x, near, far); return vec3((uv * 2. - 1.) * lens * -z, z); }
      void main(){
        vec3 p = place(at); float far_ = smoothstep(70., 130., -p.z);
        if (far_ >= 1.) { gl_FragColor = vec4(1., p.z, 0., 1.); return; }
        vec3 r = place(at + vec2(texel.x, 0.)) - p, l = p - place(at - vec2(texel.x, 0.)), u = place(at + vec2(0., texel.y)) - p, d = p - place(at - vec2(0., texel.y));
        vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
        vec2 reach = min(vec2(.16), R / (2. * lens * -p.z)); float turn = 6.2832 * fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))), sum = 0.;
        for (int i = 0; i < 14; i++) {
          float k = (float(i) + .5) / 14., a = turn + k * 6.2832 * 5.;
          vec3 v = place(at + vec2(cos(a), sin(a)) * reach * k) - p; float vv = dot(v, v), f = max(R * R - vv, 0.) / (R * R);
          sum += f * f * f * max((dot(v, n) + p.z * .0025 - .015) / (vv + .06), 0.) * R;
        }
        gl_FragColor = vec4(mix(max(0., 1. - sum * 1.5 / 14.), 1., far_), p.z, 0., 1.);
      }`);
    this.smooth = pass({ from: null, way: new THREE.Vector2() }, `
      varying vec2 at; uniform sampler2D from; uniform vec2 way;
      void main(){ vec2 c = texture2D(from, at).xy; float s = c.x, w = 1.;
        for (int i = -4; i <= 4; i++) { if (i == 0) continue; vec2 q = texture2D(from, at + way * float(i)).xy; float k = max(0., 1. - abs(q.y - c.y) / (.12 - c.y * .012)) * (1. - abs(float(i)) * .16); s += q.x * k; w += k; }
        gl_FragColor = vec4(s / w, c.y, 0., 1.); }`);
    this.mix = pass({ from: null, shut: null }, `
      varying vec2 at; uniform sampler2D from, shut;
      void main(){ vec3 c = texture2D(from, at).rgb; float dim = texture2D(shut, at).x, l = dot(c, vec3(.2126, .7152, .0722));
        gl_FragColor = vec4(c * mix(mix(vec3(.16, .18, .3), vec3(1.), dim), vec3(1.), smoothstep(1.1, 2.2, l)), 1.); }`);
    this.print = pass({ from: null, tint: color('#ffffff'), time: 0 }, `
      varying vec2 at; uniform sampler2D from; uniform vec3 tint; uniform float time;
      void main(){ vec3 c = texture2D(from, at).rgb * tint; float l = dot(c, vec3(.2126, .7152, .0722));
        c = max(mix(vec3(l), c, 1.1), 0.); vec2 e = at - .5; c *= 1. - .2 * smoothstep(.2, .85, dot(e, e) * 1.7);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(52.9829 * fract(dot(gl_FragCoord.xy + time, vec2(.06711, .00584)))) - .5) / 255.; }`);
  }

  set(name) {
    const m = this.moods[name]; this.mood = m; this.name = name;
    const paint = (u, under, disc) => { for (const k of ['low', 'top', 'glow', 'cloud', 'shade', 'sun']) u[k].value.copy(m[k]); for (const k of ['clouds', 'halo', 'stars']) u[k].value = m[k]; u.under.value.copy(under); u.disc.value = disc; };
    paint(this.sky.material.uniforms, m.low, m.disc);
    if (!this.around[name]) {
      const dome = new THREE.Mesh(this.sky.geometry, skyMaterial()), room = new THREE.Scene(), oven = new THREE.PMREMGenerator(this.renderer);
      paint(dome.material.uniforms, m.bounce, 0); dome.material.uniforms.stars.value = 0;
      dome.material.uniforms.top.value.lerp(m.low, m.night ? 0.25 : 0.5);         // haze, so that shade is not pure sky blue
      room.add(dome);
      if (m.strips) for (const [c, k, x, y, z, w, h, d] of [['#9fe6ff', 9, 0, 9, 0, 16, 0.2, 1.2], ['#bcd2ff', 7, -9, 5, 2, 0.2, 1, 14], ['#ffd9b0', 5, 9, 4, -3, 0.2, 0.8, 12], ['#7fd8ff', 4, 0, 3, 10, 12, 0.6, 0.2]]) { const strip = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: color(c).multiplyScalar(k) })); strip.position.set(x, y, z); room.add(strip); }      // lights overhead, for metal to reflect
      this.around[name] = oven.fromScene(room, 0, 1, 1000).texture; oven.dispose(); dome.material.dispose();
    }
    this.scene.environment = this.around[name]; this.scene.environmentIntensity = m.sky;
    this.scene.fog.color.copy(m.low); [this.scene.fog.near, this.scene.fog.far] = m.fog;
    this.sun.color.set(m.sunColor); this.sun.intensity = m.sunPower;
    this.renderer.toneMappingExposure = m.exposure;
    this.bloom.strength = m.bloom; this.bloom.threshold = m.threshold; this.bloom.radius = m.spread ?? 0.65;
    for (const l of this.lamps) l.visible = m.night > 0;
    surface.night.value = m.night; surface.wet.value = m.wet;
  }

  /** From high up you see further through the haze, shadows are drawn over more ground, and nothing is near the eye. That keeps far surfaces apart that lie close together. */
  rise(high) {
    const far = 1 + Math.max(0, high - 30) / (this.mood.fog[1] < 400 ? 26 : 130), wide = high > 320 ? 8 : high > 160 ? 4 : high > 80 ? 2 : 1, near = Math.max(0.3, Math.min(2.5, (high - 20) / 40));
    [this.scene.fog.near, this.scene.fog.far] = this.mood.fog.map((d) => d * far);
    if (Math.abs(near - this.camera.near) > 0.02) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    if (wide === this.wide) return;
    this.wide = wide; const { shadow } = this.sun, side = 62 * wide; Object.assign(shadow.camera, { left: -side, right: side, top: side, bottom: -side, far: 230 * wide }); shadow.camera.updateProjectionMatrix(); shadow.normalBias = 0.05 * wide;
  }

  /** Keep the sun's shadows around this place, moving in whole steps so their edges stay still. */
  follow(x, z) {
    const step = ((124 * this.wide) / this.sun.shadow.mapSize.x) * 16, sx = Math.round(x / step) * step, sz = Math.round(z / step) * step;
    this.sun.target.position.set(sx, 0, sz); this.sun.position.copy(this.sun.target.position).addScaledVector(this.mood.sun, 105 * this.wide);
    this.sky.position.copy(this.camera.position);
  }

  /** The nearest lamps give real light. */
  near(spots, you, room) {
    if (this.mood.night) {
      const close = spots.map(([x, z, y = 0]) => [Math.hypot(x - you.x, z - you.z), x, z, y]).sort((a, b) => a[0] - b[0]);
      this.lamps.forEach((l, i) => { const s = close[i]; l.intensity = s ? 15 * this.mood.night * Math.max(0, 1 - (s[0] / 38) ** 2) : 0; if (s) l.position.set(s[1], s[3] + 3.3, s[2]); });
    }
    this.room.intensity += ((room ? (this.mood.night ? 13 : 7) : 0) - this.room.intensity) * 0.15;
    if (room) this.room.position.set(room.x, 3, room.z);
  }

  size(w, h) {
    // A big, sharp screen has more dots than the effects need, so there is a ceiling on them.
    const dots = this.best ? 4.6e6 : 1.7e6, ratio = Math.min(devicePixelRatio, this.best ? 2 : 1.25, Math.sqrt(dots / (w * h)));
    this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h, false);
    const x = Math.max(2, Math.floor(w * ratio)), y = Math.max(2, Math.floor(h * ratio)), hx = x >> 1, hy = y >> 1;
    if (!this.best) return;
    this.frame.setSize(x, y); this.mixed.setSize(x, y); this.shut.setSize(hx, hy); this.shut2.setSize(hx, hy); this.bloom.setSize(x, y); this.mirror.target.setSize(hx, hy);
    this.half = [hx, hy];
  }

  quality(best) {
    if (best === this.best) return;
    this.best = best;
    const side = best ? 4096 : 2048, shadow = this.sun.shadow;
    shadow.mapSize.set(side, side); shadow.map?.dispose(); shadow.map = null;
    this.size(innerWidth, innerHeight);
  }

  /** surfaces holds the ground and the sea, if there is one, and what lies flat on them. `byWater` says whether the water is in view, where that isn't a matter of being by the harbour. */
  render(dt, { ground, sea, flat = [], byWater = null }) {
    const { renderer, scene, camera } = this;
    this.clock += dt; surface.time.value = this.sky.material.uniforms.time.value = this.clock;
    renderer.info.reset(); scene.updateMatrixWorld(); camera.updateMatrixWorld();
    if (!this.best) { surface.mirrorGround.value = surface.mirrorSea.value = 0; renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
    // One reflection a frame: the wet ground, or the sea when you are beside it or above it.
    const south = camera.matrixWorld.elements[10] < 0, near = camera.position.z > -45;
    const water = Boolean(sea) && (byWater ? byWater(camera.position) : camera.position.z > 24 || (near && (south || !this.mood.wet))), wet = this.mood.wet && !byWater;
    surface.mirrorSea.value = water && this.mirror.target.texture === surface.mirror.value ? 1 : 0; surface.mirrorGround.value = !water && wet && surface.mirror.value ? 1 : 0;
    const lit = this.sun.shadow.map;                                // the first frame has no shadows to reflect yet
    if (lit && (water || wet)) this.mirror.render(renderer, scene, camera, water ? -1.1 : -0.03, [ground, sea, ...flat].filter(Boolean));
    renderer.setRenderTarget(this.frame); renderer.clear(); renderer.render(scene, camera);
    const tall = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), [hx, hy] = this.half;
    this.corners.material.uniforms.lens.value.set(tall * camera.aspect, tall); this.corners.material.uniforms.texel.value.set(1 / hx, 1 / hy);
    draw(this.corners, renderer, this.shut, { depth: this.frame.depthTexture, near: camera.near, far: camera.far });
    this.smooth.material.uniforms.way.value.set(1 / hx, 0); draw(this.smooth, renderer, this.shut2, { from: this.shut.texture });
    this.smooth.material.uniforms.way.value.set(0, 1 / hy); draw(this.smooth, renderer, this.shut, { from: this.shut2.texture });
    draw(this.mix, renderer, this.mixed, { from: this.frame.texture, shut: this.shut.texture });
    this.bloom.render(renderer, null, this.mixed, dt, false);
    draw(this.print, renderer, null, { from: this.mixed.texture, tint: this.mood.tint, time: this.clock % 7 });
  }
}
