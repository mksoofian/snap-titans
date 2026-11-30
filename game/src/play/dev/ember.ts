/**
 * play-ember.html (ember owner's viewer): the Ridgeback alone on a night ground with the game's post (bloom), posed
 * through the ember's dev hook. window.__view.set({ state, t, cam, core, heat, side, stagger, pin, feed, walk, dead, trail })
 * cam: threeq | side | front | top | core | low | far. ?ember=code forces the code body. window.__ready when loaded.
 * Round 6: ?kind=dasher|stomper|spitter|boss shows that monster kind (cast teen; the camera scales with its size);
 * ?day=1 lights it like the teen game's daytime (sky, sun) instead of the night ground. set({ kind }) switches it.
 */
import * as THREE from 'three';
import { createFx } from '../../fx';
import { Rng } from '../../core/rng';
import { EventBus } from '../events';
import { UNIT_ORDER, type EmberState, type PlayCtx } from '../types';
import { createEmber } from '../ember';

declare global { interface Window { __view: unknown; __ready: boolean } }
const q = new URLSearchParams(location.search);
const W = Number(q.get('w') ?? 960), H = Number(q.get('h') ?? 540);
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setPixelRatio(1); renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const DAY = q.get('day') === '1';
scene.background = new THREE.Color(DAY ? '#8fc4ec' : '#121a24');
scene.fog = new THREE.Fog(DAY ? '#8fc4ec' : '#121a24', DAY ? 160 : 60, DAY ? 500 : 260);
const camera = new THREE.PerspectiveCamera(40, W / H, 0.5, 1000);
const { render, resize } = createFx(scene, renderer, camera);
resize(W, H);
scene.add(DAY ? new THREE.HemisphereLight('#dcecff', '#6a6250', 1.6) : new THREE.HemisphereLight('#7f93b0', '#1a1612', 0.9));
const moon = DAY ? new THREE.DirectionalLight('#fff4e0', 3.2) : new THREE.DirectionalLight('#b9c9e6', 2.0); moon.position.set(-40, 60, 30); moon.castShadow = true;
moon.shadow.camera.left = -80; moon.shadow.camera.right = 80; moon.shadow.camera.top = 80; moon.shadow.camera.bottom = -80; moon.shadow.mapSize.set(2048, 2048);
scene.add(moon);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshLambertMaterial({ color: DAY ? '#9a9478' : '#2a2b2c' }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
// a 35 m ruler and a person-size post for scale
const ruler = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 35), new THREE.MeshBasicMaterial({ color: '#7fa3c8' })); ruler.position.set(10, 0.03, 0); scene.add(ruler);
const man = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.8, 0.4), new THREE.MeshLambertMaterial({ color: '#8899aa' })); man.position.set(9, 0.9, 14); scene.add(man);

const units = {} as Record<string, unknown>;
for (const id of UNIT_ORDER) units[id] = { id, root: Object.assign(new THREE.Group(), {}), disabled: false, inVehicle: true };
for (const id of UNIT_ORDER) (units[id] as { root: THREE.Group }).root.position.set(500, 0, 500);
const ctx = {
  scene, renderer, camera, rng: new Rng('ember-view'), events: new EventBus(), flags: q, plan: null, manifest: {}, time: 0,
  planInfo: { duration: 10.17, beats: [], locks: [], site: { centre: [0, 0, 0], radius: 46.8 }, gunKeys: [], launchAt: {}, lockAt: {} },
  level: { groundY: () => 0, isHard: () => false, clampToArena: (p: THREE.Vector3) => p, wagons: [], trench: [], trenchDone: 0 },
  machines: { units },
  chimera: { active: false, pos: new THREE.Vector3(999, 0, 999), headPos: (o: THREE.Vector3) => o.set(999, 0, 999) },
} as unknown as PlayCtx;
const ember = createEmber(ctx);
const dbg = (ember as unknown as { debug: { force: (s: EmberState, t: number, o?: object) => void; trail: (n: number) => void; step: (dt: number, n: number) => void; tris: number } }).debug;
ember.pos.set(0, 0, 0); ember.yaw = 0;

const CAMS: Record<string, [number, number, number, number, number, number]> = {
  threeq: [34, 17, 34, 0, 5, 0], side: [52, 8, 0, 0, 6, 0], front: [0, 9, 48, 0, 6, 0], top: [0, 70, 2, 0, 0, 0],
  core: [10, 18, 22, 0, 8, 7], low: [22, 3, 26, 0, 6, 2], far: [70, 30, 70, 0, 4, 0], back: [-30, 16, -34, 0, 6, 0],
};
const hud = document.getElementById('hud')!;
let kindNow = q.get('kind') ?? '';
function set(o: { kind?: string; state?: EmberState; t?: number; cam?: string; core?: number; heat?: number; side?: number; stagger?: number; pin?: number; feed?: number; walk?: number; dead?: number; trail?: number; after?: number }): string {
  ember.reset(); ember.pos.set(0, 0, 0); ember.yaw = 0;
  if (o.kind !== undefined) kindNow = o.kind;
  if (kindNow) { ember.spawn?.(new THREE.Vector3(0, 0, 0), 1000, { speed: 1, tells: 1, damage: 1, heat: 0 }, kindNow); ember.pos.set(0, 0, 0); ember.yaw = 0; }
  if (o.trail) { ember.pos.set(0, 0, -30); dbg.trail(o.trail); dbg.force('burrow', 0); }
  else if (o.dead !== undefined) { dbg.force('surface', 1); ember.kill(); dbg.step(1 / 60, Math.round(o.dead * 60)); }
  else dbg.force(o.state ?? 'surface', o.t ?? 1, o);
  const c = CAMS[o.cam ?? 'threeq'] ?? CAMS.threeq;
  const k = ember.size ?? 1;
  camera.position.set(c[0] * k, c[1] * k, c[2] * k); camera.lookAt(c[3] * k, c[4] * k, c[5] * k);
  render(1 / 60);
  const i = renderer.info;
  const s = `${ember.kindName ?? ''} state ${ember.state}  tris(rig) ${dbg.tris}  frame calls ${i.render.calls} tris ${i.render.triangles}`;
  hud.textContent = s;
  return s;
}
renderer.info.autoReset = true;
window.__view = { set, ember, ctx };
set({});
window.__ready = true;
