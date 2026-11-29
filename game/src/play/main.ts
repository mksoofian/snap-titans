/**
 * play.html boot (level 1, "Rubble Slope"): renderer, scene, src/fx, src/camera, src/audio, input, the event bus, the
 * baked combine plan, every folder's factory (in the order of src/play/types.ts), the fixed-step loop and the test API
 * window.__play. URL flags: see the doc's Contracts section (manual, w, h, dpr, phase, bot, seed, fx).
 */
import * as THREE from 'three';
import { createFx } from '../fx';
import { createDirector } from '../camera';
import { createAudio } from '../audio';
import { Input } from '../core/input';
import { Rng } from '../core/rng';
import { EventBus } from './events';
import { STEP, type BakedPlan, type BakedPlanHeader, type GotoName, type PlanInfo, type PlayCtx, type PlayState } from './types';
import { createLevel } from './level';
import { createMachines } from './machines';
import { createEmbers } from './ember';
import { createChimera } from './chimera';
import { createCombine } from './combine';
import { createHud } from './ui';
import { createFxCam } from './fxcam';
import { createGame } from './game';
import { createControls, createAimState } from './input';

export interface PlayApi {
  ready: Promise<void>;
  /** step the simulation `seconds` at 1/60, render once, return a copy of the state */
  advance(seconds: number): PlayState;
  readonly state: PlayState;
  keys(k: Record<string, boolean>): void;
  tap(key: string): void;
  goto(phase: GotoName): PlayState;
  bot(on: boolean): void;
  info(): { calls: number; tris: number; geometries: number; textures: number };
  /** last emitted events (name, sim time) */
  events(n?: number): { t: number; name: string }[];
  /** advance until pred(state) is true or `max` seconds passed (steps of `chunk` s); returns the state */
  until(pred: (s: PlayState) => boolean, max?: number, chunk?: number): PlayState;
  /** (28 Nov, pass-through tests) advance `seconds` in steps of 1/hz (default 120) and return a JSON string:
   *  { hz, fields, samples: [{ t, phase, m: [[key, px, py, pz, qx, qy, qz, qw, knee, sx, sy, sz], ...] }] } with every
   *  module's WORLD pose (piece frame: box centre, Piece.size axes), knee (deg) and piece size, one row per module that is
   *  visible in the scene. Renders once at the end. */
  record(seconds: number, hz?: number): string;
  ctx: PlayCtx;
}
declare global { interface Window { __play: PlayApi; __ready: boolean } }

const flags = new URLSearchParams(location.search);
const manual = flags.get('manual') === '1';
const fixedW = Number(flags.get('w') ?? 0), fixedH = Number(flags.get('h') ?? 0);
const dpr = flags.has('dpr') ? Number(flags.get('dpr')) : Math.min(devicePixelRatio, 2);
window.__ready = false;
let resolveReady!: () => void;
const ready = new Promise<void>((r) => (resolveReady = r));

async function loadPlan(): Promise<BakedPlan | null> {
  try {
    const [hr, br] = await Promise.all([fetch('assets/play/chimera-plan.json'), fetch('assets/play/chimera-plan.bin')]);
    if (!hr.ok || !br.ok || !(hr.headers.get('content-type') ?? '').includes('json')) return null;
    const header = (await hr.json()) as BakedPlanHeader;
    const buf = await br.arrayBuffer();
    const data = new Float32Array(buf);
    if (data.length !== header.frames * header.keys.length * header.stride) { console.warn('[play] chimera-plan.bin size mismatch'); return null; }
    return { header, data };
  } catch (e) { console.warn('[play] no baked plan', e); return null; }
}
/** the plan header facts every owner reads (ctx.planInfo); safe defaults when there is no plan */
export function planInfoOf(plan: BakedPlan | null): PlanInfo {
  const H = plan?.header;
  if (!H) return { duration: 1, beats: [], locks: [], site: { centre: [0, 0, 0], radius: 40 }, gunKeys: [], launchAt: {}, lockAt: {} };
  const duration = H.duration ?? H.total;
  const locks = H.stageLocks ?? H.stages.map((stage) => {
    const keys = H.keys.filter((k) => H.stage[k] === stage);
    return { stage, t: Math.max(0, ...keys.map((k) => H.lockAt[k] ?? 0)), keys };
  }).filter((l) => l.keys.length).sort((a, b) => a.t - b.t);
  const launchAt: Record<string, number> = {}, lockAt: Record<string, number> = {};
  for (const k of H.keys) {
    launchAt[k] = H.modules?.[k]?.launch ?? H.leaveAt[k] ?? 0;
    lockAt[k] = H.modules?.[k]?.lock ?? H.lockAt[k] ?? duration;
  }
  return {
    duration,
    beats: H.beats.map((b) => ({ name: b.name, t: b.start })),
    locks,
    site: { centre: H.site?.centre ?? [0, 0, 0], radius: H.site_radius ?? 40 },
    gunKeys: H.gunKeys ?? ['asp.gun#0', 'asp.gun#1', 'beh.mortar#0', 'beh.mortar#1', 'phx.gun#0', 'kit.mask#0', 'kit.tail#0'].filter((k) => H.keys.includes(k)),
    launchAt, lockAt,
  };
}

async function loadManifest(): Promise<PlayCtx['manifest']> {
  try {
    const r = await fetch('assets/play/manifest.json');
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return {};
    return (await r.json()) as PlayCtx['manifest'];
  } catch { return {}; }
}

async function boot(): Promise<void> {
  const app = document.getElementById('app')!;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(dpr);
  app.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 2000);
  const { fx, render, resize } = createFx(scene, renderer, camera);
  const director = createDirector(camera);
  const audio = createAudio();
  const input = new Input(window);
  const events = new EventBus();
  const [plan, manifest] = await Promise.all([loadPlan(), loadManifest()]);

  const ctx = {
    scene, renderer, camera, fx, director, audio, cue: audio.cue, rng: new Rng(flags.get('seed') ?? 'rubble-slope'),
    input, events, flags, plan, manifest, time: 0, planInfo: planInfoOf(plan),
  } as PlayCtx;
  // round 2 (R6, R11): the unified action state and the aim, before any factory
  ctx.aim = createAimState();
  ctx.controls = createControls(ctx);
  ctx.level = createLevel(ctx);
  ctx.machines = createMachines(ctx);
  // horde owner (R15): several Ridgebacks; ctx.ember is the player's FOCUS (HUD panel, lock-on, markers), always an
  // object; ctx.embers / ctx.horde hold them all
  const horde = createEmbers(ctx);
  ctx.horde = horde; ctx.embers = horde.list; ctx.swarm = horde.swarm;
  Object.defineProperty(ctx, 'ember', { get: () => horde.focus, configurable: true });
  ctx.chimera = createChimera(ctx);
  ctx.combine = createCombine(ctx);
  ctx.hud = createHud(ctx);
  ctx.fxcam = createFxCam(ctx);
  ctx.game = createGame(ctx);

  const unlock = (): void => audio.unlock();
  addEventListener('keydown', unlock);
  addEventListener('pointerdown', unlock);

  function size(): void {
    const w = fixedW || innerWidth, h = fixedH || innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    resize(w, h);
  }
  size();
  addEventListener('resize', size);

  // fight integrator (R14): hit-stop freezes the sim for WHOLE ticks (deterministic): a 'cam.hitstop' request of n
  // frames skips the next n game / fx updates (camera, HUD and render go on); held input is kept for the next live tick
  let freeze = 0;
  events.on('cam.hitstop', (e) => { freeze = Math.min(6, Math.max(freeze, Math.round(e.frames))); });
  function tick(step: number = STEP): void {
    // R16 (cutscene owner): while a transformation cutscene plays the world stands still inside game.update (only the
    // cutscene advances); here it runs at full speed: no slow-mo time scale and no pending hit-stop
    const frozen = !!ctx.game.frozen;
    if (frozen) freeze = 0;
    if (freeze > 0 && step === STEP) {
      freeze--;
      ctx.hud.update(0);
      ctx.fxcam.update(step);
      ctx.hud.late?.(0);
      audio.update(step);
      return;
    }
    const k = director.update(step);
    const dt = frozen ? step : step * k;
    ctx.time += dt;
    events.now = ctx.time;
    ctx.game.update(dt);
    ctx.hud.update(step);
    ctx.fxcam.update(step);
    ctx.hud.late?.(step);
    fx.update(dt);
    audio.update(step);
    input.endTick(step);
    ctx.controls?.endTick(step);
  }
  renderer.info.autoReset = false; // the post chain renders several passes; count the whole frame
  function draw(dt: number): void { renderer.info.reset(); render(dt); }

  const start = (flags.get('phase') ?? (Number(flags.get('wave') ?? 1) > 1 ? 'fight' : null)) as GotoName | null;
  ctx.game.goto(start ?? 'start');
  if (flags.get('bot') === '1') ctx.game.bot(true);
  tick();
  draw(STEP);

  const copy = (): PlayState => JSON.parse(JSON.stringify(ctx.game.state)) as PlayState;
  window.__play = {
    ready,
    advance(seconds) {
      const n = Math.max(1, Math.round(seconds / STEP));
      for (let i = 0; i < n; i++) tick();
      draw(STEP);
      return copy();
    },
    get state() { return copy(); },
    keys(k) { input.setVirtual(k); },
    tap(key) { input.tap(key); },
    goto(phase) { ctx.game.goto(phase); tick(); draw(STEP); return copy(); },
    bot(on) { ctx.game.bot(on); },
    info() { const i = renderer.info; return { calls: i.render.calls, tris: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures }; },
    events(n = 40) { return events.log.slice(-n); },
    until(pred, max = 600, chunk = 0.5) {
      let s = copy(), t = 0;
      const steps = Math.max(1, Math.round(chunk / STEP));
      while (!pred(s) && t < max) { for (let i = 0; i < steps; i++) tick(); t += steps * STEP; s = ctx.game.state; }
      draw(STEP);
      return copy();
    },
    record(seconds, hz = 120) {
      const step = 1 / hz, n = Math.max(1, Math.round(seconds * hz));
      const wp = new THREE.Vector3(), wq = new THREE.Quaternion();
      const samples: { t: number; phase: string; m: (string | number)[][] }[] = [];
      const r = (x: number): number => Math.round(x * 1e4) / 1e4;
      const visible = (o: THREE.Object3D): boolean => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true; };
      for (let i = 0; i < n; i++) {
        tick(step);
        scene.updateMatrixWorld();
        const m: (string | number)[][] = [];
        for (const key in ctx.machines.modules) {
          const mod = ctx.machines.modules[key];
          if (!visible(mod.obj)) continue;
          mod.obj.getWorldPosition(wp); mod.obj.getWorldQuaternion(wq);
          const sz = mod.piece.size;
          m.push([key, r(wp.x), r(wp.y), r(wp.z), r(wq.x), r(wq.y), r(wq.z), r(wq.w), r(mod.knee), sz[0], sz[1], sz[2]]);
        }
        samples.push({ t: r(ctx.time), phase: ctx.game.phase, m });
      }
      draw(STEP);
      return JSON.stringify({ hz, fields: ['key', 'px', 'py', 'pz', 'qx', 'qy', 'qz', 'qw', 'knee', 'sx', 'sy', 'sz'], samples });
    },
    ctx,
  };

  if (!manual) {
    let last = performance.now(), acc = 0;
    const loop = (now: number): void => {
      acc = Math.min(0.25, acc + (now - last) / 1000);
      last = now;
      while (acc >= STEP) { tick(); acc -= STEP; }
      draw(STEP);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  window.__ready = true;
  resolveReady();
}

boot().catch((e) => { console.error('[play] boot failed', e); });
