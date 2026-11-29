/**
 * play-machines.html (machines owner's viewer). No game, no post chain: the five machines (or their 35 modules) under a
 * plain moon light, for stills.
 *   ?view=row (default)   the five vehicles side by side          ?view=one&id=KITSUNE   one vehicle close
 *   ?view=parts&id=...    that machine's modules laid out apart, with wireframe piece boxes (the R2 fit check)
 *   ?cam=threeq|side|front|top   ?t=<s> drive time (wheels, rotor)   ?speed=<m/s>   ?alt=<m> Phoenix height   ?blockout=1
 * window.__fit: per module key the largest distance any vertex lies outside its piece box (rule: <= 0.10 m; the
 * Kitsune rack is checked against its own tail boxes). window.__ready once built and the real models are in.
 */
import * as THREE from 'three';
import { EventBus } from '../events';
import { createMachines } from '../machines';
import { UNIT_ORDER, type MachineId, type PlayCtx } from '../types';
import { pieceBoxes } from '../../sandbox/measure';

declare global { interface Window { __ready: boolean; __fit: Record<string, number>; __shot: (o: { cam?: string; id?: string }) => void } }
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
      else if (q.get('alt')) machines.formAnim!(id, 0, 0, 2, Number(q.get('alt')), 0);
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
  if (view === 'parts') {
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
  const shot = (o: { cam?: string; id?: string }): void => {
    const cam = o.cam ?? q.get('cam') ?? 'threeq';
    const id = (o.id ?? only) as MachineId;
    if (view === 'one') for (const u of UNIT_ORDER) machines.units[u].root.visible = u === id;
    const tgt = view === 'row' ? new THREE.Vector3(3, stand ? 5 : 3, 0) : view === 'parts' ? new THREE.Vector3(4, 1.5, 0) : machines.units[id].root.position.clone().add(new THREE.Vector3(0, stand ? 5.5 : 2.5, 0));
    const d = view === 'row' ? 66 : view === 'parts' ? 30 : stand ? 25 : 17;
    const dir = cam === 'side' ? new THREE.Vector3(1, 0.15, 0) : cam === 'front' ? new THREE.Vector3(0, 0.2, 1) : cam === 'top' ? new THREE.Vector3(0.01, 1, 0.2) : cam === 'back' ? new THREE.Vector3(-0.7, 0.45, -0.8) : new THREE.Vector3(0.75, 0.42, 0.85);
    if (view === 'parts') dir.set(0.25, 0.55, 1);
    camera.position.copy(tgt).addScaledVector(dir.normalize(), d);
    camera.lookAt(tgt);
    renderer.render(scene, camera);
  };
  window.__shot = shot;
  shot({});
  window.__ready = true;
}
boot().catch((e) => console.error('[machines viewer]', e));
