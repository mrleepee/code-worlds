// Plays back one real run. The recorded clock decides everything shown here: where it stands, who is
// being called and what the parcel holds are all worked out from the time t, so it can run, stop,
// slow down or go backwards. Only the walking is ours: the clock stands still while the courier walks.
import * as THREE from 'three';
import { compare, slowest, stateAt, stopAt, trip } from './moments.js';

const PACE = 11, WORDS = 3.4, BALLS = 40, POINTS = 28;           // metres a second, words read a second
const OUT = new THREE.Color('#ff2e5f'), BACK = new THREE.Color('#1fb5c9'), FAILED = new THREE.Color('#5b0f1f');
const seconds = (t) => `${t.toFixed(2)} s`;
export class Replay {
  constructor(world) {
    Object.assign(this, world);                                   // $, el, scene, courier, helpers, nav, placeOf, places, showCode, left, turn, fade, voice
    this.on = false; this.slow = 5; this.all = false;
    const ball = new THREE.SphereGeometry(0.42, 14, 10);
    this.balls = Array.from({ length: BALLS }, () => {
      const mesh = new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ fog: false }));
      const line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(POINTS * 3), 3)), new THREE.LineBasicMaterial({ color: '#ff2e5f', transparent: true, opacity: 0.55, fog: false }));
      mesh.visible = line.visible = false; line.frustumCulled = false; this.scene.add(mesh, line);
      return { mesh, line };
    });
    this.curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()); this.point = new THREE.Vector3();
    this.tags = this.helpers.map(() => { const tag = this.el('span', { className: 'name' }); tag.hidden = true; this.$('names').append(tag); return tag; });
    const { $ } = this, on = (id, run) => { $(id).onclick = run; };
    on('rBack', () => this.jump(this.t > this.stop.start + 0.02 && this.mode !== 'walk' ? this.i : Math.max(0, this.i - 1)));
    on('rNext', () => (this.i < this.run.stops.length - 1 ? this.go(this.i + 1) : this.jump(this.i)));
    on('rPlay', () => this.toggle());
    on('rSlowest', () => this.jump(slowest(this.run.stops)));
    on('rParcel', () => { $('parcel').hidden = !$('parcel').hidden; $('rParcel').setAttribute('aria-pressed', !$('parcel').hidden); });
    on('rCode', () => this.showCode(this.words.code));
    on('rLeave', () => this.leave());
    on('pAll', () => { this.all = !this.all; $('pAll').textContent = this.all ? 'Only what changed' : 'Show everything'; this.drawn = ''; });
    $('rSpeed').onchange = () => { this.slow = Number($('rSpeed').value); };
    $('rTime').oninput = () => this.seek(Number($('rTime').value));
  }

  get stop() { return this.run.stops[this.i]; }
  get words() { return this.story.stops[this.stop.stop]; }

  begin(story, run) {
    document.body.classList.add('replaying');
    Object.assign(this, { story, run, on: true, playing: true, drawn: '', shown: '' });
    const { $, el } = this, worst = slowest(run.stops);
    $('rTime').max = run.length;
    $('rStops').replaceChildren(...run.stops.map((s, i) => el('i', { className: i === worst ? 'worst' : '', style: `left:${(100 * s.start) / run.length}%;width:${(100 * (s.end - s.start)) / run.length}%` },
      (s.end - s.start) / run.length > 0.085 ? el('span', { textContent: story.stops[s.stop].title }) : '')));
    $('rAbout').textContent = `Recorded on ${new Date(`${run.on}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} at commit ${run.commit}${run.with ? `, with ${run.with}` : ''}. The clock stops while the ${story.guide.name.toLowerCase()} walks.${run.changed ? ` ${run.changed} of these modules have changed since.` : ''}`;
    $('replay').hidden = $('chart').hidden = false; this.layChart(); $('parcel').hidden = innerWidth < 820; $('rParcel').setAttribute('aria-pressed', !$('parcel').hidden);
    this.courier.root.visible = true; this.courier.carry(true); this.courier.tag.textContent = `${story.guide.name} (${story.guide.of})`;
    this.jump(0); $('rPlay').focus({ preventScroll: true });
  }
  leave() {
    this.on = false; this.voice.stop(); document.body.classList.remove('replaying'); this.$('replay').hidden = this.$('parcel').hidden = this.$('chart').hidden = true; this.courier.root.visible = false; this.courier.path = null;
    for (const b of this.balls) b.mesh.visible = b.line.visible = false;
    this.helpers.forEach((h, i) => { h.root.visible = false; h.path = null; this.tags[i].hidden = true; });
    this.left();
  }

  /** Walk to a stop. */
  go(i) {
    this.i = i; this.look(this.words.at); this.mode = 'walk'; this.t = this.stop.start; this.read = 0; this.playing = true; this.told = false; this.voice.stop();
    this.courier.path = this.nav.path(this.courier.position, this.placeOf(this.words.at)) ?? [];
  }
  /** Be there at once. */
  jump(i, t = null) {
    this.i = i; this.look(this.words.at); this.t = t ?? this.stop.start; this.mode = 'run'; this.read = 0; this.courier.path = null; this.tell();
    const to = this.placeOf(this.words.at), far = Math.hypot(to.x - this.courier.position.x, to.z - this.courier.position.z) > 1;
    if (far) { this.fade(); this.courier.position.set(to.x, 0, to.z); this.turn(); }
  }
  /** Say what happens at this stop, if there is a recording of it. */
  tell() { this.voice.stop(); this.told = this.playing && this.voice.say(this.words.say); }
  seek(t) {
    const i = stopAt(this.run.stops, t);
    this.playing = false; this.voice.stop();
    if (i !== this.i || this.mode === 'walk') this.jump(i, t); else this.t = t;
  }
  toggle() {
    if (!this.playing && this.t >= this.run.length - 1e-6) { this.playing = true; this.jump(0); return; }
    this.playing = !this.playing; this.voice.hold(!this.playing);
  }

  tick(dt) {
    const { courier } = this;
    if (this.playing && this.mode === 'walk') {
      if (courier.follow(dt, PACE)) { this.mode = 'run'; this.tell(); }
    } else {
      courier.play('Hold');
      if (this.playing) {
        this.read += dt; this.t = Math.min(this.stop.end, this.t + dt / this.slow);
        if (this.t >= this.stop.end) {
          if (this.i === this.run.stops.length - 1) this.playing = false;
          else if (this.told ? !this.voice.busy : this.read > this.words.say.split(' ').length / WORDS) this.go(this.i + 1);
        }
      }
    }
    this.drawHelpers(); this.drawCalls(); this.drawChart(); this.drawPanel(); this.drawParcel();
  }

  /** Lookups that ran side by side get a helper each, standing round the courier. */
  drawHelpers() {
    const c = this.courier.position, busy = this.mode === 'run' ? this.run.lanes.map((l, n) => ({ ...l, n })).filter((l) => l.start <= this.t && this.t <= l.end) : [];
    const group = busy.length ? this.run.lanes.map((l, n) => ({ ...l, n })).filter((l) => l.start < busy[0].end && busy[0].start < l.end) : [];
    this.standing = new Map();
    this.helpers.forEach((h, k) => {
      const lane = group[k], here = lane && lane.start <= this.t && this.t <= lane.end;
      h.root.visible = Boolean(here); h.trip = null;
      if (!here) return;
      const a = ((k + 0.5) / group.length) * Math.PI * 2, r = group.length > 4 ? 2.1 : 1.6;
      h.path = null; h.position.set(c.x + Math.sin(a) * r, 0, c.z + Math.cos(a) * r); h.heading = a; h.root.rotation.y = a; h.play('Hold');
      this.tags[k].textContent = `Lookup ${k + 1}`; this.standing.set(lane.n, h.position);
    });
  }
  drawCalls() {
    const least = 0.4 / this.slow, live = this.mode === 'run' ? this.run.calls.map((c) => [c, trip(c, this.t, least)]).filter(([c, s]) => s && c.start >= this.stop.start - 1e-6) : [];
    this.live = live.map(([c]) => c);
    const flying = live.filter(([c]) => this.places[c.to]).slice(-BALLS);
    this.balls.forEach(({ mesh, line }, k) => {
      const [call, at] = flying[k] ?? [];
      mesh.visible = line.visible = Boolean(call);
      if (!call) return;
      const from = this.standing.get(call.lane) ?? this.courier.position, to = this.places[call.to], { v0, v1, v2 } = this.curve;
      v0.set(from.x, 2.6, from.z); v2.copy(to); v1.copy(v0).lerp(v2, 0.5); v1.y = Math.min(46, 9 + v0.distanceTo(v2) * 0.3);
      this.curve.getPoint(at.at, mesh.position); mesh.material.color.copy(at.back ? (call.failed ? FAILED : BACK) : OUT); line.material.color.copy(mesh.material.color);
      const p = line.geometry.attributes.position;
      for (let j = 0; j < POINTS; j++) { this.curve.getPoint(j / (POINTS - 1), this.point); p.setXYZ(j, this.point.x, this.point.y, this.point.z); }
      p.needsUpdate = true;
    });
  }

  // ---- a small map: the harbour is on the left, and every dot is a call under way ----
  layChart() {
    const c = this.$('chart').querySelector('canvas'), { data, modules } = this, k = c.width / (96 - data.north), mid = c.height / 2;
    const at = (x, z) => [(66 - z) * k, mid + x * k * 1.18], back = document.createElement('canvas');
    back.width = c.width; back.height = c.height;
    const g = back.getContext('2d');
    g.fillStyle = '#e8eff9'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#a9d7e6'; g.fillRect(0, 0, at(0, 2)[0], c.height);
    g.fillStyle = '#b9cae3'; for (const m of modules) { const [x, y] = at(m.x, m.z); g.fillRect(x - (m.d * k) / 2, y - (m.w * k) / 2, m.d * k, m.w * k); }
    const ships = Object.entries(this.run.places).filter(([, p]) => p.ship);
    this.spots = Object.fromEntries(Object.entries(this.run.places).filter(([name]) => this.places[name]).map(([name, p]) => [name, p.ship ? [at(0, 38)[0], c.height * ((ships.findIndex(([n]) => n === name) + 0.4) / ships.length)] : at(this.places[name].x, this.places[name].z)]));
    this.chart = { c, g: c.getContext('2d'), back, at };
  }
  drawChart() {
    const { c, g, back, at } = this.chart, here = at(this.courier.position.x, this.courier.position.z), least = 0.4 / this.slow, count = {};
    const dot = (p, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); };
    g.drawImage(back, 0, 0);
    for (const call of this.live) {
      const to = this.spots[call.to], s = to && trip(call, this.t, least);
      if (!s) continue;
      const n = (count[call.to] = (count[call.to] ?? -1) + 1), bend = (n % 2 ? 1 : -1) * (14 + 13 * n), f = s.at;      // calls to one place fan out
      const px = (here[0] + to[0]) / 2, py = (here[1] + to[1]) / 2 + bend, colour = s.back ? (call.failed ? '#5b0f1f' : '#0f93a8') : '#ff2e5f';
      g.lineWidth = 3; g.strokeStyle = colour; g.globalAlpha = 0.45; g.beginPath(); g.moveTo(...here); g.quadraticCurveTo(px, py, ...to); g.stroke(); g.globalAlpha = 1;
      dot([0, 1].map((q) => (1 - f) ** 2 * here[q] + 2 * f * (1 - f) * [px, py][q] + f * f * to[q]), 8, colour);
    }
    g.textBaseline = 'middle'; g.textAlign = 'center';
    for (const [name, p] of Object.entries(this.spots)) {
      const on = name in count; dot(p, on ? 9 : 6, '#0a377d');
      g.font = `${on ? 700 : 500} 23px Ubuntu, sans-serif`;
      const y = p[1] + 24, x = Math.max(g.measureText(name).width / 2 + 6, p[0]);
      g.lineWidth = 6; g.strokeStyle = '#ffffffd0'; g.strokeText(name, x, y); g.fillStyle = '#0a377d'; g.fillText(name, x, y);
    }
    dot(here, 12, '#fff'); dot(here, 9, '#f2a51e');
  }

  drawPanel() {
    const top = this.$('replay').offsetTop;                       // the parcel has the room above the panel, whatever its height
    if (top !== this.fits) { this.fits = top; this.$('parcel').style.maxHeight = `${top - (innerWidth > 820 ? 74 : 70) - 10}px`; }
    const { $ } = this, { stops, length, states } = this.run, state = stateAt(states, this.t);
    $('rTime').value = this.t; $('rTime').setAttribute('aria-valuetext', `${seconds(this.t)}, ${this.words.title}`);
    $('rClock').firstChild.textContent = seconds(this.t); $('rClock').lastChild.textContent = ` of ${seconds(length)}`;
    const calls = {};
    for (const c of this.live) { calls[c.to] ??= [0, false]; calls[c.to][0]++; calls[c.to][1] ||= Boolean(c.failed); }
    const asking = Object.entries(calls).map(([name, [n, bad]]) => `${name}${n > 1 ? ` ×${n}` : ''}${bad ? ' (error)' : ''}`).join(', ');
    $('rNow').textContent = this.mode === 'walk' ? 'Walking there. The clock is stopped.' : asking ? `Calling ${asking}` : 'Working inside the program';
    const now = JSON.stringify([this.i, this.playing, state.stage, state.progress]);
    if (now === this.shown) return;
    this.shown = now; this.fits = 0;
    $('rPlay').textContent = this.playing ? 'Pause' : this.t >= length - 1e-6 ? 'Play again' : 'Play';
    $('rTitle').textContent = this.words.title; $('rCount').textContent = `Stop ${this.i + 1} of ${stops.length}, ${seconds(this.stop.end - this.stop.start)}`;
    $('rSay').textContent = this.words.say; $('rNext').disabled = this.i === stops.length - 1; $('rCode').hidden = !this.words.code;
    $('rStage').textContent = state.stage ? `The browser says ${state.stage}, ${state.progress}%` : 'The browser says nothing yet';
    [...$('rStops').children].forEach((s, i) => s.classList.toggle('on', i === this.i));
  }

  drawParcel() {
    const { $, el } = this, { states } = this.run, first = this.i === 0;
    if ($('parcel').hidden) return;
    const before = first ? null : stateAt(states, this.stop.start - 2e-6), after = stateAt(states, this.t), key = JSON.stringify([this.i, after.at, this.all]);
    if (key === this.drawn) return;
    this.drawn = key;
    const groups = compare(before?.groups, after.groups), touched = groups.map((g) => [g.title, g.rows.filter((r) => r.mark).length]).filter(([, n]) => n);
    $('pSum').textContent = touched.length ? `Changed at this stop: ${touched.map(([title, n]) => (n > 1 ? `${title} (${n})` : title)).join(', ')}.` : 'Nothing in it has changed at this stop so far.';
    const quiet = this.all ? [] : groups.filter((g) => !g.rows.some((r) => r.mark));
    $('pGroups').replaceChildren(...groups.filter((g) => !quiet.includes(g)).map((g) => {
      const rows = this.all ? g.rows : g.rows.filter((r) => r.mark), rest = g.rows.length - rows.length;
      return el('section', {}, el('h3', { textContent: g.title }), ...rows.map((r) => el('div', { className: `item ${r.mark}` },
        el('div', { className: 'top' }, r.name ? el('b', { textContent: r.name }) : '', r.mark ? el('em', { textContent: r.mark === 'new' ? 'New' : 'Changed' }) : ''),
        r.state ? el('p', { className: `state ${r.tone}` }, r.was ? el('s', { textContent: r.was }) : '', ` ${r.state}`) : '',
        r.facts.length ? el('dl', {}, ...r.facts.flatMap(([k, v, fresh]) => [el('dt', { textContent: k }), el('dd', { textContent: v, className: fresh ? 'fresh' : '' })])) : '',
        r.text ? el('details', {}, el('summary', { textContent: 'Read what it was given' }), el('pre', { textContent: r.text })) : '')),
      rest ? el('p', { className: 'rest', textContent: `${rest} more unchanged` }) : '');
    }), quiet.length ? el('p', { className: 'rest', textContent: `Also inside, unchanged: ${quiet.map((g) => (g.rows.length > 1 ? `${g.title} (${g.rows.length})` : g.title)).join(', ')}.` }) : '');
  }
}
