// Your face: from one or two photos to the face of your own character. You mark the eyes, nose, mouth and jaw, likeness.js does the sums, and this is the panel for it.
// The photos never leave this page and are forgotten when the panel closes. What is kept in this browser is the shape, a small picture of the skin, and what you chose.
import * as THREE from 'three';

import { BEARD, FIRST, guess, HAIR, irisOf, lookWith, marksOf, paint, readFace, shapeFrom, unroll } from './likeness.js';
import { ROLES } from './looks.js';

const KEPT = 'face', SHOWN = 'face shown', LARGEST = 1600, NAMES = { none: 'None', crop: 'Cropped', short: 'Short', swept: 'Swept back', curls: 'Curls', bob: 'Bob', long: 'Long', bun: 'Bun', moustache: 'Moustache', beard: 'Beard' };
const LINES = { front: ['eyeOutR lidTopR eyeInR lidLowR eyeOutR', 'eyeOutL lidTopL eyeInL lidLowL eyeOutL', 'browOutR browPeakR browInR', 'browOutL browPeakL browInL', 'wingR noseBase wingL', 'mouthR lipTop mouthL lipLow mouthR', 'mouthR seam mouthL', 'templeR cheekR jawR chin jawL cheekL templeL'], side: ['hairline brow root tip noseBase lipTop', 'lipLow dip chinFront chin jaw ear'] };
const START = { front: { eyeOutR: [0.4, 0.42], eyeOutL: [0.6, 0.42], chin: [0.5, 0.7] }, side: { ear: [0.4, 0.47], eyeOut: [0.6, 0.42], tip: [0.68, 0.51], chin: [0.62, 0.68] } };
const SHORT = { eyeOutR: 'Eye', eyeOutL: 'Eye', eyeOut: 'Eye', chin: 'Chin', ear: 'Ear', tip: 'Nose' };
const ASKED = { front: 'Drag the three dots: to the outer corner of each eye, and to the lowest point of the chin.', side: 'Drag the four dots: to the opening of the ear, the outer corner of the eye, the tip of the nose, and the lowest point of the chin.' };

export class Mirror {
  /** `changed` is told when your face is another one, or is shown to the others or no longer. */
  constructor({ $, el, people, you, recall, remember, changed }) {
    Object.assign(this, { $, el, people, you, recall, remember, changed }); this.box = $('face').querySelector('div'); this.photos = {};
    try { this.face = readFace(JSON.parse(recall(KEPT))); } catch { this.face = null; }
    if (this.face) this.wear();
    // The panel is drawn over the city, which would otherwise walk away under the arrow keys.
    $('face').addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
    new MutationObserver(() => { if ($('face').hidden) this.close(); }).observe($('face'), { attributes: true, attributeFilter: ['hidden'] });
  }
  /** What the others may have: your face, if you let them. */
  get shown() { return this.face && this.recall(SHOWN) === 'yes' ? this.face : null; }
  wear() { this.you.dress(this.face ? lookWith(ROLES.you, this.face) : ROLES.you); }
  keep(face) { this.face = face; this.remember(KEPT, face ? JSON.stringify(face) : ''); this.wear(); this.changed(); }
  open() { this.trouble = ''; if (this.face) { this.draft = { ...this.face }; this.look(); } else this.ask(); }
  /** Forget the photos, and give back the camera and the graphics card. */
  close() { this.stopCamera(); this.stopPreview(); this.photos = {}; this.draft = null; this.box.replaceChildren(); }

  // ---- the photos ----
  ask() {
    this.stopPreview(); const { el } = this, say = (text, cls = 'small') => el('p', { className: cls, textContent: text });
    const row = (view, title, how) => {
      const file = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { if (file.files[0]) this.take(view, file.files[0]); } }), photo = this.photos[view], small = photo && el('canvas', { width: 72, height: 72 });
      if (small) { const { width: w, height: h } = photo.canvas, s = Math.min(w, h); small.getContext('2d').drawImage(photo.canvas, (w - s) / 2, (h - s) / 2, s, s, 0, 0, 72, 72); }
      return el('div', { className: 'photo' }, ...(small ? [small] : []), el('div', {}, el('b', { textContent: title }), say(how), el('div', { className: 'row' }, el('button', { textContent: photo ? 'Choose another' : 'Choose a photo', onclick: () => file.click() }), ...(navigator.mediaDevices?.getUserMedia ? [el('button', { textContent: 'Use the camera', onclick: () => this.film(view) })] : []), file)));
    };
    this.box.replaceChildren(...this.told(), say('Two photos put your own face on your character. Use only photos of yourself. They stay on this computer, and are forgotten when you close this.', ''),
      row('front', 'From the front', 'Look straight into the camera, mouth closed, hair off your face, no glasses. Even light, such as facing a window.'),
      row('side', 'From the side', 'Look straight ahead, with your ear showing. Either side will do. Without it your nose and chin keep an average depth.'),
      el('div', { className: 'row' }, el('button', { className: 'go', textContent: 'Mark the photos', disabled: !this.photos.front, onclick: () => this.mark('front') }), ...(this.face ? [el('button', { textContent: 'Back', onclick: () => this.open() })] : [])));
  }
  told() { return this.trouble ? [this.el('p', { className: 'told', role: 'alert', textContent: this.trouble })] : []; }
  async take(view, file) {
    this.trouble = '';
    try { const image = await createImageBitmap(file); this.add(view, image, image.width, image.height); image.close(); } catch { this.trouble = 'This browser can’t open that photo. Save it as a JPEG or PNG and choose it again.'; }
    if (!this.$('face').hidden) this.ask();
  }
  add(view, image, w, h) {
    const f = Math.min(1, LARGEST / Math.max(w, h)), canvas = this.el('canvas', { width: Math.round(w * f), height: Math.round(h * f) }), g = canvas.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(image, 0, 0, canvas.width, canvas.height);
    this.photos[view] = { canvas, placed: marksOf(view).map(() => null), rough: true, on: 0 };
    const s = Math.min(canvas.width, canvas.height); for (const [id, [x, y]] of Object.entries(START[view])) this.photos[view].placed[marksOf(view).findIndex((m) => m.id === id)] = [canvas.width / 2 + (x - 0.5) * s, canvas.height / 2 + (y - 0.5) * s];
  }
  async film(view) {
    this.trouble = ''; let stream; const { el } = this;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: 'user' } }); } catch { this.trouble = 'The camera isn’t available. Allow it in the browser, or choose a photo instead.'; if (!this.$('face').hidden) this.ask(); return; }
    this.stopCamera(); if (this.$('face').hidden) { stream.getTracks().forEach((t) => t.stop()); return; }
    this.stream = stream; const video = el('video', { srcObject: stream, autoplay: true, muted: true, playsInline: true }), count = el('p', { role: 'status', textContent: view === 'side' ? 'The photo is taken 5 seconds after you press the button, so that you can turn your head.' : 'Look into the camera, with your face filling about half the height.' });
    const take = () => { if (this.stream !== stream) return; this.add(view, video, video.videoWidth, video.videoHeight); this.stopCamera(); this.ask(); }, wait = async () => { go.disabled = true; for (let n = 5; n > 0; n--) { count.textContent = `Look straight ahead. ${n}`; await new Promise((done) => { setTimeout(done, 1000); }); } take(); };
    const go = el('button', { className: 'go', textContent: 'Take the photo', onclick: view === 'side' ? wait : take });
    this.box.replaceChildren(video, count, el('div', { className: 'row' }, go, el('button', { textContent: 'Back', onclick: () => { this.stopCamera(); this.ask(); } })));
  }
  stopCamera() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; }

  // ---- the marks ----
  mark(view) {
    this.stopPreview(); const { el } = this, photo = this.photos[view], marks = marksOf(view), canvas = el('canvas', { className: 'marking', tabIndex: 0 }), g = canvas.getContext('2d'), says = el('p', { role: 'status' });
    canvas.setAttribute('aria-label', 'Your photo with the dots. Move the chosen dot with the arrow keys.');
    const { canvas: image } = photo, wide = Math.min(this.box.clientWidth || 560, 720), room = Math.max(300, innerHeight * 0.58), ratio = Math.min(2, devicePixelRatio || 1);
    // Once the first few are placed, only the face is shown, as large as it can be.
    let cut, fit, held = false; const shownMarks = () => marks.flatMap((m, i) => (!photo.rough || FIRST[view].includes(m.id) ? [i] : [])), at = () => (photo.rough ? photo.placed : photo.at);
    const frame = () => {
      if (photo.rough) cut = [0, 0, image.width, image.height]; else { const xs = photo.at.map((p) => p[0]), ys = photo.at.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = 0.14 * (y1 - y0); cut = [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad]; }
      fit = Math.min(wide / cut[2], room / cut[3]); canvas.style.width = `${cut[2] * fit}px`; canvas.style.height = `${cut[3] * fit}px`; canvas.width = Math.round(cut[2] * fit * ratio); canvas.height = Math.round(cut[3] * fit * ratio);
    };
    const draw = () => {
      const k = fit * ratio, all = at(), on = all[photo.on]; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#26324a'; g.fillRect(0, 0, canvas.width, canvas.height); g.setTransform(k, 0, 0, k, -cut[0] * k, -cut[1] * k); g.drawImage(image, 0, 0);
      if (!photo.rough) { g.lineWidth = 1.5 / fit; g.strokeStyle = '#ffffffb0'; for (const line of LINES[view]) { g.beginPath(); for (const id of line.split(' ')) g.lineTo(...all[marks.findIndex((m) => m.id === id)]); g.stroke(); } }
      for (const i of shownMarks()) { const [x, y] = all[i], r = (i === photo.on ? 6.5 : 4.5) / fit; g.beginPath(); g.arc(x, y, r, 0, 7); g.lineWidth = 2 / fit; g.strokeStyle = '#0a377d'; g.fillStyle = i === photo.on ? '#ff2e5f' : photo.placed[i] ? '#fff' : '#9fe6f2'; g.fill(); g.stroke();
        if (photo.rough) { g.font = `700 ${15 / fit}px Ubuntu, sans-serif`; g.textAlign = 'center'; g.lineWidth = 4 / fit; g.lineJoin = 'round'; g.strokeStyle = '#fff'; g.fillStyle = '#0a377d'; const y1 = y + 23 / fit; g.strokeText(SHORT[marks[i].id], x, y1); g.fillText(SHORT[marks[i].id], x, y1); } }
      if (held) {                                                     // a closer look, away from your finger
        const size = 132 * ratio, left = (on[0] - cut[0]) * k > canvas.width / 2, x = left ? 8 : canvas.width - size - 8, near = 2.6 * k; g.setTransform(1, 0, 0, 1, 0, 0); g.save(); g.beginPath(); g.arc(x + size / 2, 8 + size / 2, size / 2, 0, 7); g.clip(); g.fillStyle = '#26324a'; g.fill();
        g.setTransform(near, 0, 0, near, x + size / 2 - on[0] * near, 8 + size / 2 - on[1] * near); g.drawImage(image, 0, 0); g.restore(); g.setTransform(1, 0, 0, 1, 0, 0); g.lineWidth = 3 * ratio; g.strokeStyle = '#fff'; g.beginPath(); g.arc(x + size / 2, 8 + size / 2, size / 2, 0, 7); g.stroke();
        g.lineWidth = 1.5 * ratio; g.strokeStyle = '#ff2e5f'; g.beginPath(); g.arc(x + size / 2, 8 + size / 2, 5 * ratio, 0, 7); g.stroke();
      }
      const which = marks[photo.on].id, side = view === 'front' && /[LR]$/.test(which) ? (which.endsWith('R') ? ' on the left of the photo' : ' on the right of the photo') : ''; says.textContent = photo.rough ? ASKED[view] : `This dot: ${marks[photo.on].says}${side}. Drag any dot that is off. The blue ones follow until you move them.`;
    };
    const move = (x, y) => { const p = [Math.max(0, Math.min(image.width - 1, x)), Math.max(0, Math.min(image.height - 1, y))]; photo.placed[photo.on] = p; if (!photo.rough) try { photo.at = guess(view, photo.placed); } catch { photo.at[photo.on] = p; } draw(); };
    const spot = (e) => { const b = canvas.getBoundingClientRect(); return [(e.clientX - b.left) / fit + cut[0], (e.clientY - b.top) / fit + cut[1]]; }; let off = [0, 0];
    canvas.onpointerdown = (e) => {
      const [x, y] = spot(e), all = at(), [i, d] = shownMarks().reduce((best, j) => { const far = Math.hypot(all[j][0] - x, all[j][1] - y); return far < best[1] ? [j, far] : best; }, [-1, Infinity]); if (d * fit > (photo.rough ? Infinity : 40)) return;
      photo.on = i; off = photo.rough ? [0, 0] : [all[i][0] - x, all[i][1] - y]; held = true; canvas.setPointerCapture(e.pointerId); move(x + off[0], y + off[1]);
    };
    canvas.onpointermove = (e) => { if (held) { const [x, y] = spot(e); move(x + off[0], y + off[1]); } }; canvas.onpointerup = canvas.onpointercancel = () => { held = false; draw(); };
    canvas.onkeydown = (e) => { const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!by) return; e.preventDefault(); const [x, y] = at()[photo.on], s = (e.shiftKey ? 8 : 1) / fit; move(x + by[0] * s, y + by[1] * s); };
    const step = () => { const list = shownMarks(); photo.on = list[(list.indexOf(photo.on) + 1) % list.length]; canvas.focus({ preventScroll: true }); draw(); };
    const next = () => {
      this.trouble = '';
      if (photo.rough) {
        const all = photo.placed, at_ = (id) => all[marks.findIndex((m) => m.id === id)], [a, b] = view === 'front' ? [at_('eyeOutR'), at_('eyeOutL')] : [at_('ear'), at_('eyeOut')], far = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (view === 'front' && a[0] > b[0]) { const [i, j] = ['eyeOutR', 'eyeOutL'].map((id) => marks.findIndex((m) => m.id === id)); [all[i], all[j]] = [all[j], all[i]]; }
        const chin = at_('chin'), tip = view === 'side' && at_('tip'); if (chin[1] <= b[1] || (tip && (b[0] - a[0]) * (tip[0] - b[0]) <= 0)) { this.trouble = 'Two dots seem to be mixed up. Each has its name beside it.'; this.mark(view); return; }
        try { if (far < 24) throw new Error('small'); photo.at = guess(view, all); } catch { this.trouble = 'The face is too small in this photo, or the dots are on top of each other.'; this.mark(view); return; }
        photo.rough = false; this.mark(view); return;
      }
      if (view === 'front' && this.photos.side) this.mark('side'); else this.make();
    };
    const back = () => { this.trouble = ''; if (!photo.rough) { photo.rough = true; photo.placed = photo.placed.map((p, i) => (FIRST[view].includes(marks[i].id) ? p ?? photo.at[i] : null)); this.mark(view); } else if (view === 'side') this.mark('front'); else this.ask(); };
    if (!shownMarks().includes(photo.on)) photo.on = shownMarks()[0];
    this.box.replaceChildren(...this.told(), says, canvas, el('div', { className: 'row' }, el('button', { className: 'go', textContent: photo.rough || (view === 'front' && this.photos.side) ? 'Next' : 'Make my face', onclick: next }), el('button', { textContent: 'Next dot', onclick: step }), el('button', { textContent: 'Back', onclick: back })));
    frame(); draw();
  }

  // ---- the face ----
  /** The photo at the size that the picture needs, so that nothing flickers and little has to be worked through. */
  small(view) {
    const { canvas, at } = this.photos[view], marks = marksOf(view), p = (id) => at[marks.findIndex((m) => m.id === id)], [a, b, want] = view === 'front' ? [p('eyeOutR'), p('eyeOutL'), 190] : [p('ear'), p('eyeOut'), 170], f = Math.min(1, want / Math.hypot(a[0] - b[0], a[1] - b[1]));
    const to = this.el('canvas', { width: Math.max(2, Math.round(canvas.width * f)), height: Math.max(2, Math.round(canvas.height * f)) }), g = to.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, to.width, to.height);
    return { image: g.getImageData(0, 0, to.width, to.height), marks: at.map(([x, y]) => [x * f, y * f]) };
  }
  make() {
    const { skin } = this.people.face, at = skin.geometry.attributes.position, ref = new Float32Array(3 * at.count); for (let i = 0; i < at.count; i++) { ref[3 * i] = at.getX(i); ref[3 * i + 1] = at.getY(i); ref[3 * i + 2] = at.getZ(i); }
    try {
      this.unrolled ??= unroll(ref, skin.geometry.index.array); const front = this.small('front'), side = this.photos.side?.at ? this.small('side') : null; this.seen = { front, side };
      const old = this.draft ?? this.face; this.draft = { hair: 'short', beard: 'none', tint: '#3a2618', female: 0.5, old: 0.2, glasses: false, ...old, shape: shapeFrom(front.marks, side?.marks), iris: irisOf(front) }; this.light = 1.1; this.colour();
    } catch (error) { this.trouble = `That didn’t work. ${error.message}`; this.mark('front'); return; }
    this.look();
  }
  colour() {
    const { front, side } = this.seen, out = paint(this.unrolled, front, side, { light: this.light, bearded: this.draft.beard === 'beard' }), c = this.el('canvas', { width: out.width, height: out.height }); c.getContext('2d').putImageData(new ImageData(out.data, out.width, out.height), 0, 0);
    Object.assign(this.draft, { skin: out.skin, picture: c.toDataURL('image/jpeg', 0.82).split(',')[1] });
  }
  look() {
    const { el, draft } = this, view = el('canvas', { className: 'head' }), again = () => { clearTimeout(this.soon); this.soon = setTimeout(() => this.draft && this.preview(view), 60); };
    const field = (label, input) => el('label', {}, label, input), pick = (key, of) => { const s = el('select', { onchange: () => { draft[key] = s.value; if (key === 'beard' && this.seen) this.colour(); again(); } }, ...Object.keys(of).map((k) => el('option', { value: k, textContent: NAMES[k] }))); s.value = draft[key]; return s; };
    const tint = (key) => { const i = el('input', { type: 'color', value: draft[key], oninput: () => { draft[key] = i.value; again(); } }); return i; }, slide = (label, low, high, value, set) => { const i = el('input', { type: 'range', min: 0, max: 1, step: 0.05, value, oninput: () => { set(Number(i.value)); again(); } }); return field(label, el('span', { className: 'slide' }, low, i, high)); };
    const glasses = el('input', { type: 'checkbox', checked: draft.glasses, onchange: () => { draft.glasses = glasses.checked; again(); } }), share = el('input', { type: 'checkbox', checked: this.recall(SHOWN) === 'yes' });
    const save = () => { this.remember(SHOWN, share.checked ? 'yes' : 'no'); this.keep(readFace(draft)); this.$('face').hidden = true; }, drop = el('button', { textContent: 'Delete my face', onclick: () => { if (drop.dataset.sure) { this.keep(null); this.remember(SHOWN, 'no'); this.$('face').hidden = true; } else { drop.dataset.sure = 1; drop.textContent = 'Really delete it?'; } } });
    this.box.replaceChildren(...this.told(), el('div', { className: 'making' }, view, el('div', { className: 'choices' }, field('Hair', pick('hair', HAIR)), field('Beard', pick('beard', BEARD)), field('Hair colour', tint('tint')), field('Eye colour', tint('iris')),
      ...(this.seen ? [slide('Skin', 'Darker', 'Lighter', (this.light - 0.7) / 0.9, (v) => { this.light = 0.7 + 0.9 * v; this.colour(); })] : []), slide('Build', 'Broad', 'Slight', draft.female, (v) => { draft.female = v; }), slide('Age', 'Young', 'Old', draft.old, (v) => { draft.old = v; }), el('label', { className: 'tick' }, glasses, 'Glasses'))),
      el('label', { className: 'tick' }, share, 'Let the people in the same meeting see my face'), el('p', { className: 'small', textContent: 'They then get the shape and the small picture of your skin, but not your photos. The meeting forgets it when you leave. Until you tick this, they see an invented face.' }),
      el('div', { className: 'row' }, el('button', { className: 'go', textContent: 'Use this face', onclick: save }), ...(this.seen && this.photos.front ? [el('button', { textContent: 'Move the dots', onclick: () => this.mark('front') })] : [el('button', { textContent: 'Use new photos', onclick: () => { this.seen = null; this.photos = {}; this.ask(); } })]), ...(this.face ? [drop] : [])));
    this.preview(view);
  }
  /** Your head on its own, turning a little, in a light that is the same in every world. */
  preview(canvas) {
    if (!canvas.isConnected) return;
    if (this.stage?.canvas !== canvas) {
      this.stopPreview(); const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(22, 0.82, 0.1, 10), sun = new THREE.DirectionalLight('#fff6ea', 1.7), stage = this.stage = { canvas, renderer, scene, turn: 0, aim: null, t: performance.now() };
      sun.position.set(-1, 1.3, 2); scene.add(sun, new THREE.HemisphereLight('#ffffff', '#b9a99a', 2)); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(canvas.clientWidth || 260, (canvas.clientWidth || 260) / 0.82, false);
      stage.person = this.people.make(lookWith(ROLES.you, this.draft), scene); this.people.all.delete(stage.person); canvas.onpointermove = (e) => { const b = canvas.getBoundingClientRect(); stage.aim = ((e.clientX - b.left) / b.width - 0.5) * 3.4; }; canvas.onpointerleave = () => { stage.aim = null; };
      const draw = (now) => {
        if (this.stage !== stage) return; requestAnimationFrame(draw); const dt = Math.min(0.1, (now - stage.t) / 1000), { person } = stage, want = stage.aim ?? 0.5 * Math.sin(now / 1900); stage.t = now; stage.turn += (want - stage.turn) * Math.min(1, dt * 5);
        person.root.rotation.y = 0; person.mixer.update(0); scene.updateMatrixWorld(true); const y = 1.665 * person.root.scale.x; camera.position.set(Math.sin(stage.turn) * 1.05, y, 0.05 + Math.cos(stage.turn) * 1.05); camera.lookAt(0, y, 0.04); camera.updateMatrixWorld(); if (person.near) person._express(dt, camera); renderer.render(scene, camera);
      }; requestAnimationFrame(draw);
    }
    const { person } = this.stage; person.dress(lookWith({ ...ROLES.you, tall: 1 }, this.draft)); person.close(true);
  }
  stopPreview() { const { stage } = this; this.stage = null; if (!stage) return; clearTimeout(this.soon); stage.person.close(false); stage.renderer.dispose(); stage.renderer.forceContextLoss(); }
}
