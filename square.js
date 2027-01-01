// What moves and turns in the squares, whichever world they are in: the job slips on the belt, the tables where every piece of work
// ends up, and the records of an archive with how they are joined. The traffic they show is made up; the kinds of records are the code's own.
import * as THREE from 'three';
import { label } from './world.js';

const matrix = (x, y, z, r = 0) => new THREE.Matrix4().makeRotationY(r).setPosition(x, y, z);

/** The belt and the tables. Returns the function that puts numbers on them. */
/** `carriers` carry the slips where there is no belt: a shape, a material, and how high they stand and their beds are. */
export function papers({ scene, kit, data, nav, ticks, runs, shade, carriers = null }) {
  // Job slips on the first queue's belt. Every slip on the belt is a job waiting in the queue; when the belt is full they pile up in front.
  const all = (kind) => data.landmarks.filter((l) => l.kind === kind), [post] = all('queue'), SLOTS = 32, HEAP = 150, loop = 34 + Math.PI * 4.8, onBelt = Array(SLOTS).fill(null);
  const paperBox = new THREE.BoxGeometry(0.62, 0.1, 0.42), white = new THREE.MeshStandardMaterial({ color: '#fffdf4', roughness: 0.7 }), none = new THREE.Matrix4().makeScale(0, 0, 0);
  const slips = new THREE.InstancedMesh(paperBox, white, SLOTS + HEAP);
  slips.castShadow = true; slips.frustumCulled = false; if (post) scene.add(slips);
  const crew = carriers && new THREE.InstancedMesh(carriers.geometry, carriers.material, SLOTS); if (crew && post) { crew.castShadow = crew.receiveShadow = true; crew.frustumCulled = false; scene.add(crew); }
  let belt = 0;
  ticks.push((t, dt) => {
    if (!post) return;
    if (runs(post)) belt += dt * 1.1;
    for (let i = 0; i < SLOTS; i++) {
      if (!onBelt[i]) { slips.setMatrixAt(i, none); crew?.setMatrixAt(i, none); continue; }
      let s = (belt + (((i * 11) % SLOTS) * loop) / SLOTS) % loop, x, y, r;
      if (s < 17) { x = -8.5 + s; y = -1.2; r = 0; } else if ((s -= 17) < Math.PI * 2.4) { const a = s / 2.4 - Math.PI / 2; x = 8.5 + 2.4 * Math.cos(a); y = 1.2 + 2.4 * Math.sin(a); r = a + Math.PI / 2; }
      else if ((s -= Math.PI * 2.4) < 17) { x = 8.5 - s; y = 3.6; r = Math.PI; } else { const a = (s - 17) / 2.4 + Math.PI / 2; x = -8.5 + 2.4 * Math.cos(a); y = 1.2 + 2.4 * Math.sin(a); r = a + Math.PI / 2; }
      slips.setMatrixAt(i, matrix(post.x + x, carriers ? carriers.high : 1.02, post.z - y, r)); crew?.setMatrixAt(i, matrix(post.x + x, carriers.low, post.z - y, r + Math.PI / 2));
    }
    slips.instanceMatrix.needsUpdate = true; if (crew) crew.instanceMatrix.needsUpdate = true;
  });

  // ---- the tables in the square, where every piece of work ends up ----
  const TABLES = { done: ['Finished', '#0a377d'], gaps: ['Finished with gaps', '#8a5a00'], failed: ['Failed, and says so', '#b8143f'], forgotten: ['Nobody is working on it', '#b8143f'], away: ['Turned away', '#4a5670'] };
  const heaps = {};
  const [desk] = all('api'), hall = data.plazas.find((p) => desk && desk.z < p.z0 && desk.z > p.z1) ?? data.plazas[0];
  if (data.traffic && hall) Object.entries(TABLES).filter(([id]) => data.traffic.tables?.[id] !== '').forEach(([id, [name, color]], i, { length }) => {
    const text = data.traffic.tables?.[id] ?? name, x = (i - (length - 1) / 2) * 5.4, z = (hall.z0 + hall.z1) / 2 - 12, table = kit.getObjectByName('table').clone(true), sign = label(text, { size: 0.5, color: '#ffffff', bg: color });
    table.position.set(x, 0, z); shade(table); sign.position.set(x, 2.65, z); scene.add(table, sign);
    nav.add([x - 1.25, z - 0.65, x + 1.25, z + 0.65], 1);
    const mesh = new THREE.InstancedMesh(paperBox, white, 160); mesh.count = 0; mesh.castShadow = true; mesh.frustumCulled = false; scene.add(mesh);
    heaps[id] = { mesh, x, z };
  });
  /** Put real numbers on the belt and the tables. waiting is a list of papers, ends counts by table. */
  function showPapers(waiting, ends) {
    const there = new Set(waiting);
    for (let i = 0; i < SLOTS; i++) { if (there.has(onBelt[i])) there.delete(onBelt[i]); else onBelt[i] = null; }
    const rest = [...there];
    for (let i = 0; i < SLOTS && rest.length; i++) if (!onBelt[i]) onBelt[i] = rest.shift();
    if (post) for (let i = 0; i < HEAP; i++) slips.setMatrixAt(SLOTS + i, i < rest.length ? matrix(post.x - 7 + (i % 10) * 0.8, 0.17 + 0.11 * Math.floor(i / 10), post.z + 4.6, ((i * 7) % 5) * 0.09 - 0.18) : none);
    for (const [id, { mesh, x, z }] of Object.entries(heaps)) {
      const n = Math.min(160, ends[id]);
      if (n === mesh.count) continue;
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, matrix(x - 0.75 + (i % 3) * 0.75, 0.97 + 0.1 * Math.floor(i / 6), z - 0.28 + (Math.floor(i / 3) % 2) * 0.55, ((i * 5) % 7) * 0.05 - 0.15));
      mesh.count = n; mesh.instanceMatrix.needsUpdate = true;
    }
  }
  return showPapers;
}

/** The records of each archive, by landmark. `up` lifts them off the ground. */
export function records({ scene, data, ticks, runs, tower, up = 0 }) {
  // ---- the records in an archive, and how they are joined ----
  const models = new Map();
  for (const mark of data.landmarks.filter((l) => l.kind === 'database' && l.records)) {
    const { centre, main, links } = mark.records;
    const model = new THREE.Group(), spots = {}, kinds = [...new Set(links.flatMap(([a, , b]) => [a, b]))];
    const outer = kinds.filter((k) => k !== centre);
    spots[centre] = new THREE.Vector3(0, 8.6, 0);
    outer.forEach((k, i) => { const a = (i / outer.length) * Math.PI * 2; spots[k] = new THREE.Vector3(8.6 * Math.cos(a), 5.6 + 2.6 * (i % 3) - (k === main[0] ? 0 : 0.5), 8.6 * Math.sin(a)); });
    const tone = { ...Object.fromEntries(main.map((k) => [k, '#46c3d7'])), [centre]: '#ff2e5f' };
    for (const k of kinds) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(k === centre ? 1 : tone[k] ? 0.75 : 0.5, 32, 20), new THREE.MeshStandardMaterial({ color: tone[k] ?? '#f2bd4e', roughness: 0.3, emissive: tone[k] ?? '#f2bd4e', emissiveIntensity: 0.25 }));
      ball.position.copy(spots[k]); ball.castShadow = true;
      const tag = label(k, { size: 0.72 }); tag.position.copy(spots[k]).add(new THREE.Vector3(0, k === centre ? 1.6 : 1.2, 0));
      model.add(ball, tag);
    }
    for (const [a, link, b] of links) {
      const p = spots[a], q = spots[b], self = a === b;
      const curve = self ? new THREE.CatmullRomCurve3([p, p.clone().add(new THREE.Vector3(1.2, -1.6, 0.6)), p.clone().add(new THREE.Vector3(-0.9, -1.9, -0.7)), p]) : new THREE.LineCurve3(p, q);
      model.add(new THREE.Mesh(new THREE.TubeGeometry(curve, self ? 30 : 1, 0.07, 8), new THREE.MeshStandardMaterial({ color: '#0a377d', roughness: 0.5 })));
      const tag = label(link, { size: 0.36, color: '#ffffff', bg: '#0a377d' }); tag.position.copy(self ? p.clone().add(new THREE.Vector3(0, -2, 0)) : p.clone().lerp(q, 0.55)); model.add(tag);
    }
    model.position.set(mark.x, up, mark.z); scene.add(model); tower(mark.x - 9.5, mark.z - 9.5, mark.x + 9.5, mark.z + 9.5, up + 11); models.set(mark.id, model);
    ticks.push((t, dt) => { if (runs(mark)) model.rotation.y += dt * 0.06; });
  }
  return models;
}
