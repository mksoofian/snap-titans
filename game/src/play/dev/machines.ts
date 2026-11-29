/**
 * play-machines.html (machines owner's viewer). No game, no post chain: the five machines (or their 35 modules) under a
 * plain moon light, for stills.
 *   ?view=row (default)   the five vehicles side by side          ?view=one&id=KITSUNE   one vehicle close
 *   ?view=parts&id=...    that machine's modules laid out apart, with wireframe piece boxes (the R2 fit check)
 *   ?cam=threeq|side|front|top   ?t=<s> drive time (wheels, rotor)   ?speed=<m/s>   ?alt=<m> Phoenix height   ?blockout=1
 * Teen robots (TEEN cast, the default): ?form=stand shows each machine's teen robot (with melee=<u>, alt=<u>,
 * walk=<rad>); window.__teen.pose({id, melee|alt|walk}) re-poses, __teen.clash(id) runs the self-intersection check
 * over idle, a walk cycle, the alternate attack and the melee (pairs whose crossings grew over the bind pose).
 * window.__fit: per module key the largest distance any vertex lies outside its piece box (rule: <= 0.10 m; the
 * Kitsune rack is checked against its own tail boxes). window.__ready once built and the real models are in.
 */
import * as THREE from 'three';
import { EventBus } from '../events';
import { createMachines } from '../machines';
import { UNIT_ORDER, type MachineId, type PlayCtx } from '../types';
import { pieceBoxes } from '../../sandbox/measure';
import { grown, pairCounts } from './teenclash';
import { TEEN } from '../cast';

declare global { interface Window { __ready: boolean; __fit: Record<string, number>; __shot: (o: { cam?: string; id?: string; cams?: string[]; d?: number; tgt?: number[] }) => void } }
window.__ready = false;
const q = new URLSearchParams(location.search);
const W = Number(q.get('w') ?? 960), H = Number(q.get('h') ?? 540);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1); renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1d2430);
scene.fog = new THREE.Fog(0x1d2430, 60, 160);
const camera = new THREE.PerspectiveCamera(40, W / H, 0.1, 500);
scene.add(new THREE.HemisphereLight(0xb8c8e8, 0x2a2620, 1.4));
const sun = new THREE.DirectionalLight(0xdfe8ff, 2.2);
sun.position.set(-30, 40, 25); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 150 });
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: 0x3a3c3a }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

async function boot(): Promise<void> {
  let manifest = {};
  try { const r = await fetch('assets/play/manifest.json'); if (r.ok && (r.headers.get('content-type') ?? '').includes('json')) manifest = await r.json(); } catch { /* none */ }
  const ctx = { scene, events: new EventBus(), flags: q, manifest } as unknown as PlayCtx;
  const machines = createMachines(ctx);
  await machines.modelsReady;
  const view = q.get('view') ?? 'row';
  const only = (q.get('id') ?? 'KITSUNE') as MachineId;
  const X: Record<MachineId, number> = { KITSUNE: -28, BEHEMOTH: -13, LADON: 2, PHOENIX: 16, ASPIDOCHELONE: 32 };
  for (const id of UNIT_ORDER) {
    const u = machines.units[id];
    u.root.position.set(view === 'row' ? X[id] : 0, id === 'PHOENIX' ? Number(q.get('alt') ?? 0) : 0, 0);
    u.root.visible = view === 'row' || id === only;
  }
  // R13: ?form=stand shows the standing forms; ?form=0.5 a mid-change frame (s of the change, toward standing);
  // ?melee=<u> the melee pose at u, ?walk=<phase rad> a walk pose
  const form = q.get('form');
  const stand = form === 'stand' || (form !== null && Number(form) > 0);
  if (form === 'stand') for (const id of UNIT_ORDER) machines.snapForm!(id, true);
  else if (form !== null && Number(form) > 0) {
    for (const id of UNIT_ORDER) machines.setForm!(id, true);
    for (let i = 0; i < Math.round(Number(form) * 60); i++) machines.update(1 / 60, i / 60);
  }
  if (stand && (q.get('melee') || q.get('walk') || q.get('alt'))) {
    for (const id of UNIT_ORDER) {
      if (q.get('melee')) machines.formAnim!(id, 0, 0, 0, Number(q.get('melee')), 0);
      else if (q.get('alt')) { machines.formAnim!(id, 0, 0, 2, Number(q.get('alt')), 0); for (let i = 0; i < 10; i++) machines.update(1 / 60, 0); }
      else machines.formAnim!(id, Number(q.get('walk')), 1, -1, 0, 0);
    }
    machines.update(1 / 60, 0);
  }
  const t = Number(q.get('t') ?? 0), speed = Number(q.get('speed') ?? 0);
  for (let i = 0; i < Math.round(t * 60); i++) for (const id of UNIT_ORDER) machines.units[id].drive(1 / 60, speed, i / 60);
  // fit check
  scene.updateMatrixWorld(true);
  const fit: Record<string, number> = {};
  const inv = new THREE.Matrix4(), v = new THREE.Vector3(), m = new THREE.Matrix4();
  for (const key in machines.modules) {
    const mod = machines.modules[key];
    inv.copy(mod.obj.matrixWorld).invert();
    const boxes = pieceBoxes(mod.piece);
    let worst = 0;
    mod.obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || mesh.name.endsWith(':extra')) return;
      let p: THREE.Object3D | null = mesh; let vis = true;
      while (p && p !== mod.obj) { if (!p.visible) vis = false; p = p.parent; }
      if (!vis && !/wheels\d/.test(mesh.name)) return;
      m.multiplyMatrices(inv, mesh.matrixWorld);
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        let best = Infinity;
        for (const b of boxes) {
          const M = new THREE.Matrix3().set(b.m[0], b.m[1], b.m[2], b.m[3], b.m[4], b.m[5], b.m[6], b.m[7], b.m[8]);
          const l = v.clone().sub(new THREE.Vector3(b.c[0], b.c[1], b.c[2])).applyMatrix3(M.transpose());
          const o = Math.max(Math.abs(l.x) - b.s[0] / 2, Math.abs(l.y) - b.s[1] / 2, Math.abs(l.z) - b.s[2] / 2, 0);
          best = Math.min(best, o);
        }
        worst = Math.max(worst, best);
      }
    });
    fit[key] = Math.round(worst * 1000) / 1000;
  }
  window.__fit = fit;
  // parts view: lay the chosen machine's modules out apart, each with a wireframe box
  // round 4: the code-built modules are never shown in the teen cast (the parts view is a military-cast tool)
  if (view === 'parts' && TEEN) console.info('machines viewer: view=parts shows the code-built modules: cast=mil only');
  if (view === 'parts' && !TEEN) {
    const u = machines.units[only];
    let x = -10;
    for (const key in machines.modules) {
      const mod = machines.modules[key];
      if (mod.unit !== only) continue;
      const g = new THREE.Group(); scene.add(g);
      machines.takeModule(key, g);
      const s = mod.piece.size;
      const w = Math.max(s[0], 2);
      g.position.set(x + w / 2, 0, 0);
      mod.obj.position.set(0, s[1] / 2 + 0.05, 0); mod.obj.quaternion.identity();
      for (const b of pieceBoxes(mod.piece)) {
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(b.s[0], b.s[1], b.s[2])), new THREE.LineBasicMaterial({ color: 0x9fe0ff }));
        e.position.set(b.c[0], b.c[1], b.c[2]);
        const M = new THREE.Matrix4().set(b.m[0], b.m[1], b.m[2], 0, b.m[3], b.m[4], b.m[5], 0, b.m[6], b.m[7], b.m[8], 0, 0, 0, 0, 1);
        e.quaternion.setFromRotationMatrix(M);
        mod.obj.add(e);
      }
      x += w + 1.2;
    }
    u.root.visible = false;
  }
  const info = document.getElementById('info')!;
  const bad = Object.entries(fit).filter(([, d]) => d > 0.1);
  const st = (window as unknown as { __machines: { stats: { tris: number; meshes: number; glb: Record<string, string>; whole: Record<string, string>; wholeTris: number } } }).__machines.stats;
  info.textContent = `tris ${st.tris}  meshes ${st.meshes}  glb ${JSON.stringify(st.glb)}\nwhole (R4, ?whole=0 hides) ${st.wholeTris} tris ${JSON.stringify(st.whole)}\nfit > 0.10 m: ${bad.length ? bad.map(([k, d]) => `${k} ${d}`).join(', ') : 'none'}`;
  const shot = (o: { cam?: string; id?: string; cams?: string[]; d?: number; tgt?: number[] }): void => {
    if (o.cams) { // several views side by side (teen robot stills: front / side / back in one picture)
      const n = o.cams.length, w = Math.floor(W / n);
      renderer.setScissorTest(true);
      camera.aspect = w / H; camera.updateProjectionMatrix();
      o.cams.forEach((c, i) => { renderer.setViewport(i * w, 0, w, H); renderer.setScissor(i * w, 0, w, H); shot({ cam: c, id: o.id, d: o.d, tgt: o.tgt }); });
      renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H); camera.aspect = W / H; camera.updateProjectionMatrix();
      return;
    }
    const cam = o.cam ?? q.get('cam') ?? 'threeq';
    const id = (o.id ?? only) as MachineId;
    if (view === 'one') for (const u of UNIT_ORDER) machines.units[u].root.visible = u === id;
    const tgt = view === 'row' ? new THREE.Vector3(3, stand ? 5 : 3, 0) : view === 'parts' ? new THREE.Vector3(4, 1.5, 0) : machines.units[id].root.position.clone().add(new THREE.Vector3(0, stand ? 5.5 : 2.5, 0));
    if (o.tgt) tgt.set(o.tgt[0], o.tgt[1], o.tgt[2]);
    const d = o.d ?? (view === 'row' ? 66 : view === 'parts' ? 30 : stand ? 25 : 17);
    const dir = cam === 'side' ? new THREE.Vector3(1, 0.15, 0) : cam === 'sideR' ? new THREE.Vector3(-1, 0.15, 0) : cam === 'backflat' ? new THREE.Vector3(0, 0.15, -1) : cam === 'front' ? new THREE.Vector3(0, 0.2, 1) : cam === 'top' ? new THREE.Vector3(0.01, 1, 0.2) : cam === 'back' ? new THREE.Vector3(-0.7, 0.45, -0.8) : cam === 'frontR' ? new THREE.Vector3(-0.8, 0.3, 0.6) : cam === 'top' ? new THREE.Vector3(0.01, 1, 0.2) : cam === 'topR' ? new THREE.Vector3(-0.5, 1, 0.3) : new THREE.Vector3(0.75, 0.42, 0.85);
    if (view === 'parts') dir.set(0.25, 0.55, 1);
    camera.position.copy(tgt).addScaledVector(dir.normalize(), d);
    camera.lookAt(tgt);
    renderer.render(scene, camera);
  };
  window.__shot = shot;
  // ---- teen robots (dev): pose and self-intersection checks
  type Life = { teen: { mesh: THREE.SkinnedMesh; root: THREE.Group; last: Record<string, number>; tris: number } | null; teenOn: boolean };
  const life = (window as unknown as { __machines: { life: Record<MachineId, Life> } }).__machines.life;
  const poseOne = (id: MachineId, o: { melee?: number; alt?: number; walk?: number }): void => {
    if (o.melee !== undefined) machines.formAnim!(id, 0, 0, 0, o.melee, 0);
    else if (o.alt !== undefined) { machines.formAnim!(id, 0, 0, 2, o.alt, 0); for (let i = 0; i < 10; i++) machines.update(1 / 60, 0); } // the alt pose eases in
    else if (o.walk !== undefined) machines.formAnim!(id, o.walk, 1, -1, 0, 0);
    else machines.formAnim!(id, 0, 0, -1, 0, 0);
    machines.update(1 / 60, 0);
  };
  (window as unknown as { __teen: unknown }).__teen = {
    life,
    pose(o: { id?: MachineId; melee?: number; alt?: number; walk?: number }) { poseOne((o.id ?? only) as MachineId, o); shot({}); return life[(o.id ?? only) as MachineId].teen?.last; },
    size(id: MachineId) { const L = life[id]; if (!L.teen) return null; const b = new THREE.Box3().setFromObject(L.teen.mesh, true); return { min: b.min.toArray(), max: b.max.toArray() }; },
    /** several panels side by side, each its own pose and camera: [{cam, melee|alt|walk}] (stills) */
    panels(id: MachineId, list: { cam: string; melee?: number; alt?: number; walk?: number }[], d = 27) {
      const n = list.length, w = Math.floor(W / n);
      for (const u of UNIT_ORDER) machines.units[u].root.visible = u === id;
      renderer.setScissorTest(true);
      camera.aspect = w / H; camera.updateProjectionMatrix();
      list.forEach((o, i) => { poseOne(id, o); renderer.setViewport(i * w, 0, w, H); renderer.setScissor(i * w, 0, w, H); shot({ cam: o.cam, id, d }); });
      renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H); camera.aspect = W / H; camera.updateProjectionMatrix();
    },
    /** crossing counts for the pairs whose names contain `has` in the current pose, with dev channels `over` */
    counts(id: MachineId, over: Record<string, number>, has = '') {
      const R = life[id].teen as unknown as { mesh: THREE.SkinnedMesh; over: Record<string, number> } | null; if (!R) return null;
      for (const k in R.over) delete R.over[k];
      Object.assign(R.over, over); poseOne(id, {});
      const c = pairCounts(R.mesh, (a, b) => !has || (a + '|' + b).includes(has));
      for (const k in R.over) delete R.over[k];
      return c;
    },
    clash(id: MachineId, step = 0.04) {
      const R = life[id].teen; if (!R) return 'no teen robot';
      const sk = R.mesh.skeleton;
      const holder = { p: R.mesh.position.clone(), r: R.mesh.rotation.clone() };
      sk.pose(); R.mesh.position.set(0, 0, 0); R.mesh.rotation.set(0, 0, 0);
      const rest = pairCounts(R.mesh);
      R.mesh.position.copy(holder.p); R.mesh.rotation.copy(holder.r);
      const out: Record<string, Record<string, [number, number]>> = {};
      const run = (name: string, o: { melee?: number; alt?: number; walk?: number }): void => { poseOne(id, o); const g = grown(pairCounts(R.mesh), rest); if (Object.keys(g).length) out[name] = g; };
      run('idle', {});
      for (let k = 0; k < 8; k++) run(`walk${k}`, { walk: k * Math.PI / 4 });
      for (let u = 0.04; u < 1; u += 0.08) run(`alt${u.toFixed(2)}`, { alt: u });
      for (let u = 0; u <= 1.0001; u += step) run(`melee${u.toFixed(2)}`, { melee: u });
      poseOne(id, {});
      return { restPairs: Object.keys(rest).length, bad: out };
    },
  };
  shot({});
  window.__ready = true;
}
boot().catch((e) => console.error('[machines viewer]', e));
