/**
 * World viewer (world-test.html). URL params and window.__world.set({...}) take the same keys:
 *   cam    street | chase | high | giant | ref | town | sea | back     fov   override the preset's fov
 *   t      absolute time: the world is stepped at 1/60 up to t (never backwards)
 *   mood   0..1 assembly sky                ref    1: a 30 m reference box on the road beside the giant
 *   rigs   1: the five machines in vehicle mode on the road (loads src/machines on demand)
 *   health giant health 0..1 (0: it slumps; step a few seconds to see the fall)
 *   look   'x,z' point for giant.lookAt      ring  1: start ringBells() now
 *   hit    n: land n hits on the giant now   slam  power: world.slam() on the road ahead of the street cam
 * set() steps, renders and resolves to { calls, tris, worldCalls, worldTris }.
 */
import * as THREE from 'three';
import { createWorld } from '../world';
import type { Rig, MachineId, SlotId } from '../core/types';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
interface Params { cam: string; fov: number; t: number; mood: number; ref: number; rigs: number; health: number; look: string; ring: number; hit: number; slam: number }
const P: Params = {
  cam: q.get('cam') ?? 'street', fov: num('fov', 0), t: num('t', 2), mood: num('mood', 0), ref: num('ref', 0), rigs: num('rigs', 0),
  health: num('health', 1), look: q.get('look') ?? '', ring: num('ring', 0), hit: num('hit', 0), slam: num('slam', 0),
};

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.5, 2500);
const { world, giant } = createWorld(scene, renderer);

// 30 m reference box
const refBox = new THREE.Group();
{
  const m = new THREE.Mesh(new THREE.BoxGeometry(6, 30, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false }));
  m.position.y = 15;
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0xffffff }));
  e.position.y = 15;
  refBox.add(m, e);
  for (let y = 5; y < 30; y += 5) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.25, 6.2), new THREE.MeshBasicMaterial({ color: y % 10 ? 0xffb347 : 0xff5a3a }));
    b.position.y = y; refBox.add(b);
  }
  refBox.position.set(-12, 0, 282);
  refBox.visible = false;
  scene.add(refBox);
}

const CAMS: Record<string, { pos: [number, number, number]; target: [number, number, number]; fov: number }> = {
  street: { pos: [2, 2.0, 196], target: [5, 12.5, 300], fov: 52 },
  chase: { pos: [0, 10, 160], target: [2, 7, 240], fov: 55 },
  high: { pos: [-78, 82, 178], target: [6, 6, 300], fov: 46 },
  giant: { pos: [-8, 12.5, 262], target: [6, 18, 300], fov: 42 },
  ref: { pos: [44, 10, 232], target: [-2, 14, 290], fov: 46 },
  town: { pos: [10, 3, 118], target: [-30, 11, 170], fov: 55 },
  sea: { pos: [-6, 7, 150], target: [60, 6, 215], fov: 55 },
  back: { pos: [30, 14, 345], target: [6, 16, 300], fov: 46 },
};

let rigs: Rig[] = [];
async function loadRigs(): Promise<void> {
  if (rigs.length) return;
  const mod = await import('../machines');
  await (await import('../machines/models')).preloadModels();
  const plan: [MachineId, SlotId, number, number][] = [['tremor', 'legs', 0, 214], ['torrent', 'core', -9, 200], ['gantry', 'armR', 9, 199], ['fathom', 'armL', -12, 184], ['darter', 'crest', 10, 182]];
  for (const [id, slot, x, z] of plan) {
    const r = mod.createMachine(id);
    r.setFold(slot, 0);
    r.root.position.set(x, 0, z);
    scene.add(r.root);
    rigs.push(r);
  }
}

let simT = 0;
const focus = new THREE.Vector3();
const _v = new THREE.Vector3();
function step(toT: number): void {
  const dt = 1 / 60;
  if (toT <= simT) { world.update(0, simT, focus); giant.update(0, simT); return; }
  while (simT + 1e-9 < toT) {
    const h = Math.min(dt, toT - simT);
    simT += h;
    world.update(h, simT, focus);
    giant.update(h, simT);
    for (const r of rigs) r.drive(h, 0, simT);
  }
}

function placeCamera(): void {
  const c = CAMS[P.cam] ?? CAMS.street;
  camera.position.set(...c.pos);
  camera.fov = P.fov || c.fov;
  camera.aspect = innerWidth / innerHeight;
  camera.lookAt(_v.set(...c.target));
  camera.updateProjectionMatrix();
  // shadow focus: between camera and target, biased toward the target
  focus.set(...c.target).lerp(camera.position, 0.35);
  focus.y = 0;
}

const hud = document.getElementById('hud')!;
function render() {
  renderer.render(scene, camera);
  const calls = renderer.info.render.calls, tris = renderer.info.render.triangles;
  // world alone (no giant, no rigs, no ref)
  const vis = [giant.group.visible, refBox.visible];
  giant.group.visible = false; refBox.visible = false; for (const r of rigs) r.root.visible = false;
  renderer.render(scene, camera);
  const worldCalls = renderer.info.render.calls, worldTris = renderer.info.render.triangles;
  giant.group.visible = vis[0]; refBox.visible = vis[1]; for (const r of rigs) r.root.visible = true;
  // main pass only (shadow map not redrawn)
  renderer.shadowMap.autoUpdate = false;
  renderer.render(scene, camera);
  const mainCalls = renderer.info.render.calls, mainTris = renderer.info.render.triangles;
  renderer.shadowMap.autoUpdate = true;
  renderer.render(scene, camera);
  hud.textContent = `${P.cam}  t ${simT.toFixed(2)}  mood ${P.mood}  calls ${calls} (world ${worldCalls})  tris ${(tris / 1000).toFixed(0)}k (world ${(worldTris / 1000).toFixed(0)}k)`;
  return { calls, tris, worldCalls, worldTris, mainCalls, mainTris };
}

async function set(p: Partial<Params> = {}) {
  Object.assign(P, p);
  if (P.rigs) await loadRigs();
  world.setMood(P.mood);
  refBox.visible = !!P.ref;
  if (p.health !== undefined || (simT === 0 && q.has('health'))) giant.health01 = P.health;
  if (P.look) { const [x, z] = P.look.split(',').map(Number); giant.lookAt(_v.set(x, 0, z)); }
  if (p.ring || (p.ring === undefined && P.ring && simT === 0)) giant.ringBells(1.4);
  placeCamera();
  if (P.slam) { world.slam(_v.set(0, 0, 214), P.slam); P.slam = 0; }
  for (let i = 0; i < P.hit; i++) { giant.aimPoint(_v); _v.x += (i % 3 - 1) * 3; _v.y += ((i * 7) % 5 - 2); giant.hit(0.02, _v); }
  P.hit = 0;
  step(P.t);
  return render();
}

addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); set(); });
renderer.setAnimationLoop(() => renderer.render(scene, camera));

(window as unknown as { __world: unknown }).__world = {
  set, world, giant, scene, renderer, camera, THREE,
  get t() { return simT; },
  /** advance the simulation by s seconds and render */
  advance: (s: number) => { P.t = simT + s; step(P.t); return render(); },
};
set().then(() => { (window as unknown as { __ready: boolean }).__ready = true; });
