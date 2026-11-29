/**
 * Boot: renderer, scene, the optional modules (stubs when missing), the five machines, HUD, input, the loop and the
 * dev API window.__snap. URL: ?manual=1 (no animation-frame loop; tests step it), ?w=&h=&dpr= (fixed canvas),
 * ?free=1 (SNAP meter full), ?cam=chase|low|high, ?lead=1..5, ?stubs=all|world,audio,fx,camera,titan (force stubs).
 */
import * as THREE from 'three';
import { MACHINES, type MachineId, type Rig } from './core/types';
import { Input } from './core/input';
import { createMachine } from './machines';
import { preloadModels } from './machines/models';
import { loadModules } from './game/modules';
import { StubGiant, StubWorld, stubAudio, stubFxApi } from './game/stubs';
import { Game, STEP } from './game/game';
import { Hud } from './ui/hud';
import { showStart } from './ui/start';
import { installRecorder } from './titan/record';

declare global {
  interface Window { __snap: SnapApi; __ready: boolean }
}
export interface SnapApi {
  ready: Promise<void>;
  advance(seconds: number): Record<string, unknown>;
  readonly state: Record<string, unknown>;
  startAssembly(): void;
  setCamera(name: string): boolean;
  /** Test hook: hold keys, e.g. keys({ w: true, j: true }); keys({}) releases all. */
  keys(k: Record<string, boolean>): void;
  /** Test hook: one key press delivered on the next tick ('enter', 'c', '2' ...). */
  tap(k: string): void;
  game: Game;
  hud: Hud;
  cues(): { t: number; cue: string }[];
  info(): { calls: number; tris: number };
}

/** Shadow casters per machine: its largest parts by bounding radius (see the frame budget in ARCHITECTURE.md). */
const SHADOW_CASTERS_PER_RIG = 9;

const q = new URLSearchParams(location.search);
const manual = q.get('manual') === '1';
const fixedW = q.has('w') ? Number(q.get('w')) : 0;
const fixedH = q.has('h') ? Number(q.get('h')) : 0;
const dpr = q.has('dpr') ? Number(q.get('dpr')) : Math.min(devicePixelRatio, 2);

let resolveReady!: () => void;
const ready = new Promise<void>((r) => (resolveReady = r));
window.__ready = false;

async function boot(): Promise<void> {
  const modelsReady = preloadModels(); // real machine models (never rejects; falls back to block-outs)
  const app = document.getElementById('app')!;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }) // the fx post chain has its own MSAA;
  renderer.setPixelRatio(dpr);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  app.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd9a7a0);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);

  const mods = await loadModules(new Set((q.get('stubs') ?? '').split(',').filter(Boolean)));
  let world, giant;
  try {
    if (!mods.world) throw 0;
    ({ world, giant } = mods.world.createWorld(scene, renderer));
  } catch (e) {
    if (e !== 0) console.warn('game: createWorld threw; using the stub world', e);
    world = new StubWorld(scene); giant = new StubGiant();
  }
  if (!world.group.parent) scene.add(world.group);
  if (!giant.group.parent) scene.add(giant.group);
  const audio = (() => { try { return mods.audio ? mods.audio.createAudio() : stubAudio(); } catch (e) { console.warn('game: createAudio threw', e); return stubAudio(); } })();
  const fxApi = (() => { try { return mods.fx ? mods.fx.createFx(scene, renderer, camera) : stubFxApi(scene, renderer, camera); } catch (e) { console.warn('game: createFx threw', e); return stubFxApi(scene, renderer, camera); } })();
  const director = (() => { try { return mods.camera ? mods.camera.createDirector(camera) : null; } catch (e) { console.warn('game: createDirector threw', e); return null; } })();

  await modelsReady; // before any rig is built: a machine picks its model (or block-out) in its constructor
  const rigs = {} as Record<MachineId, Rig>;
  for (const id of MACHINES) {
    rigs[id] = createMachine(id);
    // every part receives shadows, but only the biggest parts of each machine cast them: the shadow pass draws each
    // caster again, and bolts, rams, fingers and rotors add draw calls without a shadow anyone can see
    const meshes: { m: THREE.Mesh; r: number }[] = [];
    rigs[id].root.updateWorldMatrix(true, true);
    rigs[id].root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.receiveShadow = true; m.castShadow = false;
      // only meshes that draw: a hidden part (or one under a hidden group, such as the code-built parts a real model
      // replaces) must not take a caster slot from the parts that are on screen
      if (!drawn(m)) return;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const sc = m.getWorldScale(new THREE.Vector3());
      meshes.push({ m, r: (m.geometry.boundingSphere?.radius ?? 0) * Math.max(sc.x, sc.y, sc.z) });
    });
    meshes.sort((a, b) => b.r - a.r);
    meshes.slice(0, SHADOW_CASTERS_PER_RIG).forEach((e) => { if (e.r >= 1) e.m.castShadow = true; });
    scene.add(rigs[id].root);
  }

  const hud = new Hud(app);
  const input = new Input();
  const game = new Game({ scene, renderer, camera, world, giant, audio, fxApi, director, titan: mods.titan, rigs, hud, input });
  if (q.get('free') === '1') game.snap = 1;
  if (q.has('cam')) game.chase.set(q.get('cam')!);
  if (q.has('lead')) game.switchTo(Number(q.get('lead')) - 1);

  const resize = () => {
    const w = fixedW || innerWidth, h = fixedH || innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    fxApi.resize(w, h);
    hud.resize(w, h);
  };
  resize();
  addEventListener('resize', resize);

  // settle one tick so the first frame is framed
  game.tick(STEP);
  game.render(STEP);
  prewarm(scene, () => fxApi.render(0));
  game.render(STEP);

  window.__snap = {
    ready,
    advance(seconds: number) {
      const n = Math.max(1, Math.round(seconds / STEP));
      for (let i = 0; i < n; i++) game.tick(STEP);
      game.render(STEP);
      return game.state();
    },
    get state() { return game.state(); },
    startAssembly: () => game.startAssembly(),
    setCamera: (name: string) => game.chase.set(name),
    keys: (k) => input.setVirtual(k),
    tap: (k) => input.tap(k),
    game, hud,
    cues: () => game.cueLog.slice(),
    info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles }),
  };

  // video capture of the assembly (src/titan/record.ts): __snap.record({ name }) or ?record=<name>
  installRecorder(window.__snap as unknown as Record<string, unknown>, game, hud, audio);

  if (!manual) {
    input.enabled = false;
    let last = -1, acc = 0;
    const frame = (now: number) => {
      requestAnimationFrame(frame);
      const dt = last < 0 ? STEP : Math.min(0.1, (now - last) / 1000); // real time only paces the fixed steps
      last = now;
      acc += dt;
      let n = 0;
      while (acc >= STEP && n < 5) { game.tick(STEP); acc -= STEP; n++; }
      if (n === 5) acc = 0;
      game.render(dt);
    };
    requestAnimationFrame(frame);
    showStart().then(() => { audio.unlock(); input.enabled = true; hud.setMode('none'); hud.setMode('drive'); /* restart the objective line */ });
  }

  window.__ready = true;
  resolveReady();
}

/** The mesh and all its ancestors are visible and its material draws. */
function drawn(m: THREE.Mesh): boolean {
  for (let o: THREE.Object3D | null = m; o; o = o.parent) if (!o.visible) return false;
  const mat = m.material as THREE.Material | THREE.Material[];
  return Array.isArray(mat) ? mat.some((x) => x.visible) : mat.visible;
}

/**
 * Compile every material in the scene up front, hidden effect meshes included (the pose burst, jets, flames start
 * hidden, and a shader compiled on first use stalls that frame by 30+ ms). Visibility is restored at once; nothing in
 * the simulation changes, so determinism is untouched.
 */
function prewarm(scene: THREE.Scene, drawFrame: () => void): void {
  // a real frame through the post chain, not renderer.compile: the effects draw into a linear HDR target, and a
  // program compiled for the canvas would not match
  const hidden: THREE.Object3D[] = [];
  scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  try { drawFrame(); } finally { for (const o of hidden) o.visible = false; }
}

boot().catch((e) => { console.error('boot failed', e); });
