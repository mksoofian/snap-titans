/**
 * Rig viewer (rig-test.html). URL params and window.__rig.set({...}) take the same keys:
 *   m      machine id (tremor ...)          slot   slot to fold into (default: the machine's Vanguard slot)
 *   u      fold 0..1                         cam    threeq | front | side | back | top | low
 *   turn   extra camera azimuth (degrees)    zoom   >1 moves the camera closer
 *   ghost  1: wireframe slot envelope(s)     titan  1: all five machines folded to u at their TITAN anchors
 *   glow, power, grip   0..1                 fit    union (frame vehicle + docked, steady while scrubbing) | now
 *   drive  seconds of vehicle life to step at 1/60 (with speed m/s), from the current state
 * set() renders synchronously and resolves to { calls, tris, box } (box: current bounds in root space).
 */
import * as THREE from 'three';
import { PAL, TITAN, VANGUARD, type MachineId, type Rig, type SlotId } from '../core/types';
import { createMachine } from '../machines';
import { preloadModels } from '../machines/models';

await preloadModels(); // real models first (window.__ready is set at the end of this module)

interface Params {
  m: MachineId; slot: SlotId | ''; u: number; cam: string; turn: number; zoom: number; ghost: number; titan: number;
  glow: number; power: number; grip: number; fit: string; drive: number; speed: number;
}
const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const P: Params = {
  m: (q.get('m') ?? 'tremor') as MachineId, slot: (q.get('slot') ?? '') as SlotId | '', u: num('u', 0), cam: q.get('cam') ?? 'threeq',
  turn: num('turn', 0), zoom: num('zoom', 1), ghost: num('ghost', 0), titan: num('titan', 0), glow: num('glow', 0.6),
  power: num('power', 0), grip: num('grip', 0), fit: q.get('fit') ?? 'union', drive: 0, speed: num('speed', 6),
};

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(PAL.cream);
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.5, 2000);

const hemi = new THREE.HemisphereLight(0xfff4e2, 0xa89482, 1.0);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe6c8, 2.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
sun.shadow.radius = 3;
scene.add(sun, sun.target);

// seamless studio: the floor only catches shadows over the cream background, plus a faint contact disc
const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.ShadowMaterial({ color: 0x5a4632, opacity: 0.38 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0xe6d5bd }));
disc.rotation.x = -Math.PI / 2; disc.position.y = -0.01;
scene.add(disc);

const subject = new THREE.Group();
scene.add(subject);
const ghosts = new THREE.Group();
scene.add(ghosts);

const rigs = new Map<MachineId, Rig>();
const getRig = (id: MachineId): Rig => { let r = rigs.get(id); if (!r) { r = createMachine(id); rigs.set(id, r); } return r; };
const slotOf = (id: MachineId): SlotId => VANGUARD.find((v) => v.machine === id)?.slot ?? getRig(id).slots[0];

let active: { rig: Rig; slot: SlotId }[] = [];
let driveT = 0;

function rebuild(): void {
  subject.clear();
  active = [];
  if (P.titan) {
    for (const v of VANGUARD) {
      const rig = getRig(v.machine);
      rig.root.position.copy(TITAN.anchor[v.slot]);
      subject.add(rig.root);
      active.push({ rig, slot: v.slot });
    }
  } else {
    const rig = getRig(P.m);
    rig.root.position.set(0, 0, 0);
    subject.add(rig.root);
    active.push({ rig, slot: (P.slot || slotOf(P.m)) as SlotId });
  }
}

function applyState(): void {
  for (const a of active) {
    a.rig.setFold(a.slot, P.u);
    a.rig.setGlow(P.glow);
    a.rig.setGrip(P.grip);
  }
  if (P.drive > 0) {
    const steps = Math.round(P.drive * 60);
    for (let i = 0; i < steps; i++) { driveT += 1 / 60; for (const a of active) a.rig.drive(1 / 60, P.speed, driveT); }
    P.drive = 0;
  }
  subject.updateMatrixWorld(true);
  for (const a of active) a.rig.setPower(P.power);
  ghosts.clear();
  if (P.ghost) {
    for (const a of active) {
      const [lo, hi] = TITAN.envelope[a.slot];
      const box = new THREE.Box3(lo.clone(), hi.clone()).translate(a.rig.root.position);
      const h = new THREE.Box3Helper(box, new THREE.Color(PAL.paintDark[a.rig.id]));
      ghosts.add(h);
      const anchor = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: 0x222222 }));
      anchor.position.copy(a.rig.root.position);
      ghosts.add(anchor);
    }
  }
}

const _box = new THREE.Box3();
function frameBox(): THREE.Box3 {
  const b = new THREE.Box3();
  if (P.titan) {
    b.setFromObject(subject);
  } else if (P.fit === 'union') {
    const a = active[0];
    a.rig.setFold(a.slot, 0); subject.updateMatrixWorld(true); b.setFromObject(subject);
    a.rig.setFold(a.slot, 1); subject.updateMatrixWorld(true); b.union(_box.setFromObject(subject));
    a.rig.setFold(a.slot, P.u); subject.updateMatrixWorld(true);
  } else b.setFromObject(subject);
  if (P.ghost) for (const a of active) {
    const [lo, hi] = TITAN.envelope[a.slot];
    b.union(_box.set(lo.clone(), hi.clone()).translate(a.rig.root.position));
  }
  b.min.y = Math.max(0, b.min.y);
  return b;
}

const CAMS: Record<string, [number, number, number]> = {
  threeq: [1.0, 0.5, 1.25], front: [0, 0.18, 1], side: [1, 0.14, 0], back: [-0.35, 0.35, -1], top: [0.02, 1, 0.35], low: [0.75, 0.02, 1],
};

function placeCamera(): void {
  const box = frameBox();
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.x, size.y, size.z) * 0.62 + 0.5;
  const d = new THREE.Vector3(...(CAMS[P.cam] ?? CAMS.threeq)).normalize();
  d.applyAxisAngle(new THREE.Vector3(0, 1, 0), (P.turn * Math.PI) / 180);
  const vfov = (camera.fov * Math.PI) / 180, hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  const dist = (radius / Math.sin(Math.min(vfov, hfov) / 2)) / Math.max(0.1, P.zoom);
  const target = c.clone();
  if (P.cam === 'low') target.y = c.y + size.y * 0.12;
  camera.position.copy(target).addScaledVector(d, dist);
  if (P.cam === 'low') camera.position.y = Math.max(0.6, size.y * 0.06);
  camera.lookAt(target);
  camera.near = Math.max(0.1, dist * 0.02); camera.far = dist * 10; camera.updateProjectionMatrix();
  // shadow camera around the subject; sun from front-left, low and warm
  const r = Math.max(size.x, size.y, size.z) * 0.9 + 4;
  disc.scale.setScalar(Math.max(size.x, size.z) * 0.9 + 3); disc.position.x = c.x; disc.position.z = c.z;
  sun.position.copy(c).add(new THREE.Vector3(-0.55, 0.62, 0.75).normalize().multiplyScalar(r * 2.5));
  sun.target.position.copy(c);
  const sc = sun.shadow.camera;
  sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.near = 0.5; sc.far = r * 5; sc.updateProjectionMatrix();
}

const hud = document.getElementById('hud')!;
function render(): { calls: number; tris: number; box: { min: number[]; max: number[] } } {
  renderer.render(scene, camera);
  const info = renderer.info.render;
  const b = new THREE.Box3().setFromObject(subject);
  if (!P.titan) b.translate(active[0].rig.root.position.clone().negate());
  const r = (v: THREE.Vector3) => [v.x, v.y, v.z].map((x) => Math.round(x * 100) / 100);
  hud.textContent = `${P.titan ? 'titan (all five)' : `${P.m} -> ${active[0].slot}`}   u ${P.u.toFixed(2)}   ${P.cam}${P.turn ? ` ${P.turn}deg` : ''}`;
  return { calls: info.calls, tris: info.triangles, box: { min: r(b.min), max: r(b.max) } };
}

let last = { calls: 0, tris: 0, box: { min: [0], max: [0] } };
function set(p: Partial<Params> = {}): Promise<typeof last> {
  const needRebuild = (p.m !== undefined && p.m !== P.m) || (p.titan !== undefined && p.titan !== P.titan) || (p.slot !== undefined && p.slot !== P.slot);
  Object.assign(P, p);
  if (needRebuild || !active.length) rebuild();
  applyState();
  placeCamera();
  last = render();
  return Promise.resolve(last);
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  set();
});
// keep the canvas fresh for interactive use (no simulation runs here)
renderer.setAnimationLoop(() => renderer.render(scene, camera));

camera.aspect = innerWidth / innerHeight;
set();
/** Bounds of every registered part (root space, rounded) that holds geometry: for envelope and overlap checks. */
function partBounds(id: MachineId = P.m): Record<string, { min: number[]; max: number[] }> {
  const rig = getRig(id), out: Record<string, { min: number[]; max: number[] }> = {};
  rig.root.updateMatrixWorld(true);
  const inv = rig.root.matrixWorld.clone().invert(), b = new THREE.Box3(), t = new THREE.Box3();
  const r = (v: THREE.Vector3) => [v.x, v.y, v.z].map((x) => Math.round(x * 100) / 100);
  for (const [name, o] of Object.entries(rig.parts)) {
    b.makeEmpty();
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh || !m.visible) return;
      if (c !== o && Object.values(rig.parts).includes(c) && !(o as THREE.Object3D & { isGroup?: boolean }).isGroup) return;
      m.geometry.computeBoundingBox();
      t.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
      b.union(t);
    });
    if (!b.isEmpty()) out[name] = { min: r(b.min), max: r(b.max) };
  }
  return out;
}

(window as unknown as { __rig: unknown }).__rig = { set, partBounds, THREE, get params() { return { ...P }; }, scene, renderer, camera, rigs, get last() { return last; } };
(window as unknown as { __ready: boolean }).__ready = true;
