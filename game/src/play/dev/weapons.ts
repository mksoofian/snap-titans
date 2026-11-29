/**
 * play-weapons.html (weapons owner's viewer). The five shooters as marker posts at the start line, a dummy target block
 * the size of the Ridgeback (35 x 12 x 15 m, broadside) 80 m ahead, a ground plane, the level's night light and the
 * game's post (bloom, ink). Manual stepping only (no animation loop), like play.html?manual=1.
 *   window.__weapons.fire(kind, o?)    o: { at?: 'core'|'plate'|'body'|'ground'|'miss', lock?: bool, dir?: bool }
 *   window.__weapons.advance(s)        steps 1/60, renders once; returns a status line
 *   window.__weapons.cam(name)         chase (behind the shooter of the last kind) | side | impact | wide | target
 *   window.__weapons.move(vx, vz)      slide the target block (m/s); __weapons.drive(id, vz) moves a shooter
 *   window.__weapons.stress(seconds)   every weapon at the squad's real rates; returns draw calls / tris / update ms
 *   window.__weapons.release()         let the last harpoon go
 * window.__ready once built.
 */
import * as THREE from 'three';
import { createFx } from '../../fx';
import { cel } from '../../gfx/materials';
import { EventBus } from '../events';
import type { WeaponKind } from '../types';
import { createWeapons, createBoxTarget, SQUAD_RATES, WEAPON_SPECS, predictLobAt } from '../weapons';

declare global { interface Window { __weapons: unknown; __ready: boolean } }
window.__ready = false;
const q = new URLSearchParams(location.search);
const W = Number(q.get('w') ?? 960), H = Number(q.get('h') ?? 540);
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setPixelRatio(1); renderer.setSize(W, H);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const FOG = 0x1a2438;
scene.background = new THREE.Color(FOG);
scene.fog = new THREE.Fog(FOG, 70, 720);
const camera = new THREE.PerspectiveCamera(50, W / H, 0.5, 1500);
const { fx, render, resize } = createFx(scene, renderer, camera);
resize(W, H);
fx.post.ink(true, 0x0a0c12); fx.post.bloomLevel(0.6, 1.15, 0.5); fx.post.tint(0x7d9cc9, 0.14, true); fx.post.saturation(0.88); fx.post.vignette(0.18);
renderer.info.autoReset = false;

// night light like the level
scene.add(new THREE.HemisphereLight(0x6a7ca3, 0x1d2026, 1.35));
const moon = new THREE.DirectionalLight(0xbfd0ee, 2.7);
moon.position.set(-60, 90, 20); moon.target.position.set(0, 0, 50); moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 10, far: 300 });
scene.add(moon, moon.target);
const groundMat = new THREE.MeshLambertMaterial({ color: 0x34363a });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), groundMat);
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
// faint 10 m grid for scale
const grid = new THREE.GridHelper(400, 40, 0x48505c, 0x3c424c); grid.position.set(0, 0.02, 60); scene.add(grid);

// the target: a 35 m long, 12 m wide, 15 m high block, broadside, 80 m out; a core disc on its front top
const frame = new THREE.Group(); frame.position.set(0, 0, 80); frame.rotation.y = -Math.PI / 2; scene.add(frame);
const block = new THREE.Mesh(new THREE.BoxGeometry(12, 15, 35), cel(0x3b3940));
block.position.y = 7.5; block.castShadow = true; block.receiveShadow = true; frame.add(block);
const ridge = new THREE.Mesh(new THREE.BoxGeometry(4, 2.5, 30), cel(0x2a2830)); ridge.position.y = 15.5; frame.add(ridge);
const coreLocal = new THREE.Vector3(0, 9.5, 12);
const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(1.8, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.8, 0.14) }));
coreMesh.position.set(-6.2, 9.5, 12); frame.add(coreMesh);
const target = createBoxTarget({
  id: 'dummy', frame, size: [12, 15, 35], plateAbove: 11,
  core: { local: new THREE.Vector3(-6.2, 9.5, 12), radius: 2.4, open: () => true },
});
void coreLocal;

// shooters: marker posts with their muzzle points (the integrator uses the real machines' muzzles)
type Shooter = { id: string; obj: THREE.Group; muzzle: THREE.Vector3 };
const SH: Record<string, Shooter> = {};
function shooter(id: string, x: number, y: number, z: number, color: number, h: number): void {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const post = new THREE.Mesh(new THREE.BoxGeometry(3, h, 5), cel(color)); post.position.y = h / 2; post.castShadow = true; g.add(post);
  SH[id] = { id, obj: g, muzzle: new THREE.Vector3(0, y, 2.6) };
}
shooter('KITSUNE', -14, 2.6, -2, 0x3b4a66, 2.2);
shooter('BEHEMOTH', -6, 4.2, -6, 0x5a3a40, 3.6);
shooter('LADON', 4, 3.4, -2, 0x355a48, 3.0);
shooter('PHOENIX', 12, 14, -8, 0x6a5a30, 1.2);
SH.PHOENIX.obj.children[0].position.y = 13;
shooter('ASPIDOCHELONE', 22, 4.0, -4, 0x4a3f66, 3.6);
shooter('CHIMERA', 0, 11, -20, 0x505860, 10);
const OWNER: Record<WeaponKind, string> = {
  autocannon: 'KITSUNE', rocket: 'KITSUNE', salvo: 'KITSUNE', mortar: 'BEHEMOTH', ram: 'BEHEMOTH', crusher: 'LADON', hook: 'LADON',
  chin: 'PHOENIX', drones: 'PHOENIX', bowcannon: 'ASPIDOCHELONE', drum: 'ASPIDOCHELONE', gunpod: 'CHIMERA', lance: 'CHIMERA',
  tailshot: 'KITSUNE', shotgun: 'BEHEMOTH', rubble: 'LADON', mine: 'ASPIDOCHELONE', claw: 'KITSUNE',
};
const muzzleOf = (id: string, out: THREE.Vector3): THREE.Vector3 => { const s = SH[id]; s.obj.updateMatrixWorld(); return out.copy(s.muzzle).applyMatrix4(s.obj.matrixWorld); };

const events = new EventBus();
const log: string[] = [];
const counts: Record<string, number> = {};
for (const n of ['weapon.fire', 'weapon.hit', 'weapon.hook', 'weapon.drones', 'cam.shake', 'cam.hitstop'] as const) {
  events.on(n, (e: unknown) => {
    counts[n] = (counts[n] ?? 0) + 1;
    if (n === 'weapon.hit') { const h = e as { kind: string; what: string; damage: number }; log.push(`${h.kind}:${h.what}:${h.damage.toFixed(1)}`); }
    else if (n === 'weapon.hook') { const h = e as { state: string }; log.push(`hook:${h.state}`); }
    else if (n === 'cam.hitstop') { const h = e as { frames: number }; log.push(`hitstop:${h.frames}`); }
    if (log.length > 40) log.shift();
  });
}
const weapons = createWeapons({ scene, groundY: () => 0, targets: [target], fx, events, listener: camera, seed: 'weapons-dev' });

// ------------------------------------------------------------------------------------------------ aim points
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), aimPt = new THREE.Vector3();
function aimAt(kind: WeaponKind, at: string, out: THREE.Vector3): THREE.Vector3 {
  frame.updateMatrixWorld();
  switch (at) {
    case 'core': return out.set(-6.2, 9.5, 12).applyMatrix4(frame.matrixWorld);
    case 'plate': return out.set(-1, 16.5, -4).applyMatrix4(frame.matrixWorld);
    case 'ground': return out.set(-14, 0, 2).applyMatrix4(frame.matrixWorld);
    case 'miss': return out.set(0, 6, 60).applyMatrix4(frame.matrixWorld);
    default: return out.set(-6, kind === 'mortar' || kind === 'drum' ? 15 : 6.5, kind === 'drum' ? -6 : 2).applyMatrix4(frame.matrixWorld);
  }
}
let lastKind: WeaponKind = 'autocannon', lastHook = 0, lastAt = 'body';
function fire(kind: WeaponKind, o: { at?: string; lock?: boolean; dir?: boolean; owner?: string; point?: number[] } = {}): number {
  const owner = o.owner ?? OWNER[kind];
  lastKind = kind; lastAt = o.at ?? 'body';
  const m = muzzleOf(owner, tmp);
  aimAt(kind, lastAt, aimPt);
  if (o.point) aimPt.fromArray(o.point);
  if (kind === 'ram' || kind === 'crusher') {
    // melee: the dev page puts the blade / claw at the block's near face
    frame.updateMatrixWorld();
    const p = tmp2.set(-8.5, kind === 'ram' ? 1.5 : 7, 0).applyMatrix4(frame.matrixWorld);
    return weapons.fire(kind, p, tmp.set(0, 0, 1), owner);
  }
  const aim = o.dir ? tmp2.subVectors(aimPt, m).normalize() : { point: aimPt };
  const id = weapons.fire(kind, m, aim, owner, {
    lock: o.lock === false ? null : (kind === 'salvo' || kind === 'rocket') ? target : null,
    anchor: kind === 'hook' ? (() => muzzleOf('LADON', anchorV)) : kind === 'drones' ? SH.PHOENIX.obj : undefined,
  });
  if (kind === 'hook') lastHook = id;
  return id;
}
const anchorV = new THREE.Vector3();

// ------------------------------------------------------------------------------------------------ cameras
let camName = 'chase';
const look = new THREE.Vector3();
function placeCam(): void {
  const owner = OWNER[lastKind];
  const m = muzzleOf(owner, tmp);
  aimAt(lastKind, lastAt, aimPt);
  switch (camName) {
    case 'side': camera.position.set(-70, 22, 40); look.set(0, 8, 45); break;
    case 'impact': camera.position.copy(aimPt).add(tmp2.set(-26, 8, -34)); look.copy(aimPt); break;
    case 'target': camera.position.set(-40, 18, 40); look.set(0, 8, 80); break;
    case 'wide': camera.position.set(-55, 45, -40); look.set(0, 0, 50); break;
    case 'close': camera.position.copy(aimPt).add(tmp2.set(-9, 3, -14)); look.copy(aimPt); break;
    default: {
      // over the shoulder: behind, raised and to one side of the muzzle, looking down the line of fire
      tmp2.subVectors(aimPt, m).setY(0).normalize();
      camera.position.copy(m).addScaledVector(tmp2, -16).add(look.set(-tmp2.z * 5, 5.5, tmp2.x * 5));
      if (owner === 'PHOENIX') camera.position.y += 3;
      if (owner === 'CHIMERA') camera.position.addScaledVector(tmp2, -8).y += 4;
      look.copy(m).lerp(aimPt, 0.55); look.y = Math.max(look.y, 6);
    }
  }
  camera.lookAt(look);
}

// ------------------------------------------------------------------------------------------------ stepping
const hud = document.getElementById('hud')!;
let moveV = new THREE.Vector3();
const driveV: Record<string, number> = {};
let simT = 0;
function step(dt: number): void {
  simT += dt;
  if (moveV.lengthSq() > 0) frame.position.addScaledVector(moveV, dt);
  for (const id in driveV) SH[id].obj.position.z += driveV[id] * dt;
  weapons.update(dt);
  fx.update(dt);
}
function draw(): string {
  placeCam();
  renderer.info.reset();
  render(1 / 60);
  const i = renderer.info.render;
  const s = weapons.stats;
  const line = `t ${simT.toFixed(2)}  frame calls ${i.calls} tris ${i.triangles}  weapons calls ${s.drawCalls} tris ${s.triangles}  proj ${s.projectiles} fb ${s.fireballs} wounds ${s.wounds} glow ${s.glow} puffs ${s.puffs}\n${log.slice(-6).join('  ')}`;
  hud.textContent = line;
  return line;
}
function advance(sec: number): string {
  const n = Math.max(1, Math.round(sec * 60));
  for (let k = 0; k < n; k++) step(1 / 60);
  return draw();
}

// ------------------------------------------------------------------------------------------------ budget run
function stress(seconds = 12): string {
  weapons.reset(); fx.reset('fx'); log.length = 0;
  frame.position.set(0, 0, 80);
  const next = SQUAD_RATES.map((r, i) => i * 0.05);
  let maxPrep = 0, sumPrep = 0, nPrep = 0, maxMs = 0, sumMs = 0, nMs = 0, maxCalls = 0, maxTris = 0, maxCallsSelf = 0, maxTrisSelf = 0, hookId = 0, hookT = 0;
  const vis = weapons.meshes;
  const deltas: number[] = [];
  const n = Math.round(seconds * 60);
  for (let k = 0; k < n; k++) {
    const t = k / 60;
    SQUAD_RATES.forEach((r, i) => {
      if (t < next[i]) return;
      next[i] += r.gap;
      const at = ['body', 'core', 'body', 'ground', 'plate'][(k + i) % 5];
      if (r.kind === 'hook') { if (hookId) weapons.release(hookId); hookId = fire('hook', { at: 'body' }); hookT = t; return; }
      fire(r.kind, { at });
    });
    if (hookId && t - hookT > 7) { weapons.release(hookId); hookId = 0; }
    const t0 = performance.now();
    weapons.update(1 / 60);
    const ms = performance.now() - t0;
    fx.update(1 / 60);
    if (k > 30) { maxMs = Math.max(maxMs, ms); sumMs += ms; nMs++; }
    if (k % 15 === 0 && k > 0) {
      // measure the module's own draw calls: render with and without its meshes
      lastKind = 'mortar'; camName = 'wide'; placeCam();
      const p0 = performance.now();
      weapons.prepare(camera);
      const pm = performance.now() - p0;
      maxPrep = Math.max(maxPrep, pm); sumPrep += pm; nPrep++;
      renderer.info.reset();
      render(1 / 60);
      const withC = renderer.info.render.calls, withT = renderer.info.render.triangles;
      for (const m of vis) m.visible = false;
      renderer.info.reset();
      render(1 / 60);
      const offC = renderer.info.render.calls, offT = renderer.info.render.triangles;
      for (const m of vis) m.visible = true;
      maxCalls = Math.max(maxCalls, withC - offC); maxTris = Math.max(maxTris, withT - offT);
      maxCallsSelf = Math.max(maxCallsSelf, weapons.stats.drawCalls); maxTrisSelf = Math.max(maxTrisSelf, weapons.stats.triangles);
      deltas.push(withC - offC);
    }
  }
  const r = { seconds, updateMsAvg: +(sumMs / Math.max(1, nMs)).toFixed(3), updateMsMax: +maxMs.toFixed(3), prepareMsAvg: +(sumPrep / Math.max(1, nPrep)).toFixed(3), prepareMsMax: +maxPrep.toFixed(3), drawCallsMax: maxCalls, trianglesMax: maxTris, selfCallsMax: maxCallsSelf, selfTrisMax: maxTrisSelf, fireCount: counts['weapon.fire'] ?? 0, hitCount: counts['weapon.hit'] ?? 0, stats: { ...weapons.stats, perKind: { ...weapons.stats.perKind } } };
  draw();
  return JSON.stringify(r);
}

// ------------------------------------------------------------------------------------------------ test object
const lob = new THREE.Vector3();
window.__weapons = {
  fire, advance, stress, weapons, target, events, log, counts, specs: WEAPON_SPECS,
  cam(name: string) { camName = name; return draw(); },
  move(vx: number, vz: number) { moveV = new THREE.Vector3(vx, 0, vz); },
  drive(id: string, vz: number) { driveV[id] = vz; },
  release(snap = false) { weapons.release(lastHook, snap); },
  reset() { weapons.reset(); fx.reset('fx'); log.length = 0; frame.position.set(0, 0, 80); moveV.set(0, 0, 0); for (const k in driveV) delete driveV[k]; return draw(); },
  /** the sight helper: landing point and flight time of a mortar / drum aimed at a ground point */
  predict(kind: WeaponKind, x: number, z: number) {
    const m = muzzleOf(OWNER[kind], tmp);
    const r = predictLobAt(kind, m, tmp2.set(x, 0, z), () => 0, lob);
    return JSON.stringify({ point: r.point.toArray().map((v) => +v.toFixed(2)), time: +r.time.toFixed(3), apexY: +r.apex.y.toFixed(1), landed: r.landed });
  },
};
draw();
window.__ready = true;
