/**
 * WEAPONS AND IMPACTS (round 2: R5, R14; used by R7, R9, R11, R12). Self-contained: not wired into the game loop yet.
 *
 *   import { createWeapons, emberTarget } from '../weapons';
 *   const weapons = createWeapons({ scene, groundY: (x, z) => level.groundY(x, z), targets: [emberTarget(ctx.ember)],
 *                                   fx: ctx.fx, events: ctx.events, listener: ctx.camera });
 *   const id = weapons.fire('mortar', muzzleWorld, { point: aim.point, dir: aim.dir }, 'BEHEMOTH');
 *   weapons.update(STEP * k);          // every tick, after the game moved the machines (hit-stop k freezes it too)
 *   // rendering: nothing to do; the module uploads its instances from scene.onBeforeRender (or call prepare(camera))
 *
 * API
 *   createWeapons(deps: WeaponsDeps): Weapons
 *     deps.scene            THREE.Scene (solid meshes go here)
 *     deps.groundY(x, z)    the level's ground height
 *     deps.targets          WeaponTarget[] or () => WeaponTarget[] (see ./target.ts: createBoxTarget, emberTarget)
 *     deps.solids?(a, b, outPoint, outNormal) -> fraction 0..1 or -1   props / wrecks / machines (what = 'prop')
 *     deps.fx?              the shared Fx: transparent effects join its overlay group (drawn after the ink) and blast
 *                           light flashes use its light pool. Without it they go in the scene and there are no lights.
 *     deps.events?          the play EventBus: weapon.fire, weapon.hit, weapon.hook, weapon.drones, cam.shake, cam.hitstop
 *     deps.onHit?(hit)      same payload as 'weapon.hit' (reused object: copy what you keep)
 *     deps.listener?        Object3D (the camera): shake requests are scaled by distance to it
 *     deps.seed?            Rng seed (default 'weapons'); deps.autoPrepare? (default true)
 *   weapons.fire(kind, muzzle, aim, owner, opts?) -> shot id (> 0) or 0 when refused
 *     kind   WeaponKind: autocannon | rocket | salvo | mortar | ram | crusher | hook | chin | drones | bowcannon | drum
 *            | gunpod | lance   (CHIMERA uses gunpod, mortar, salvo, lance)
 *     muzzle world point (copied). For ram: the blade front; crusher: the claw; drones: Phoenix.
 *     aim    a unit world DIRECTION (THREE.Vector3), or { dir?, point? } (the controls' aim state). With a point,
 *            tracers / beams / rockets fly at it, mortar and drum solve the arc that lands on it (mortar high arc,
 *            drum low arc; out of range = the 45 degree throw), the bow cannon and hook compensate their drop. With a
 *            direction only, everything leaves along it (the player owns the drop).
 *     owner  a MachineId, 'CHIMERA' or any id string (comes back in every event)
 *     opts   { lock?: WeaponTarget | Vector3  (rockets/salvo steer only with a lock; without, they fly straight),
 *              anchor?: Object3D | () => Vector3  (hook: the cable's owner end, follows it; drones: home),
 *              rack?: Vector3[]  (salvo: world launch points, up to 9), up?: Vector3 (rack up),
 *              damage?, spread?, scale? (CHIMERA 1.4), reach? (hook cable / ram / crusher), hold? (crusher clamp s) }
 *   weapons.release(hookId, snap = false)      let the harpoon go (snap: the cable parts with a whip of sparks)
 *   weapons.hookInfo(hookId, out?) -> HookInfo | null   { state flying|lodged|retract, point, anchor, length, target }
 *   weapons.update(dt)   fixed 1/60 steps inside (deterministic: own Rng, no clock); weapons.prepare(camera)
 *   weapons.reset(), weapons.dispose(), weapons.stats (live counts, drawCalls and triangles this frame)
 *   helpers (./specs): WEAPON_SPECS, MUZZLE_SPEED, SQUAD_RATES, predictArc(kind, muzzle, dir, groundY, out?, points?),
 *            predictLobAt(kind, muzzle, groundPoint, groundY, outDir, out?, points?), solveLob(...)
 * HIT RESULT ('weapon.hit' / onHit): { kind, owner, at, normal, what core|plate|body|ground|prop|nothing, target id|null,
 *   damage (final: core x1.5, lance on core x2, plate x0.5, splash falls to 30 % at the blast edge), impulse (world N*s),
 *   explosive, radius, cue }. The game applies damage; the module never touches gameplay state.
 * LOOK RULES: fire colours only in explosions and muzzle flashes; tracers, trails and beams are white, blue, gold, grey;
 *   molten orange glow only on Ember wounds and the slag on a lodged cable.
 */
import * as THREE from 'three';
import { TEEN } from '../cast';
import type { Fx } from '../../fx';
import { Particles, STREAK, GLOW, STAR, PUFF, type Proto } from '../../fx/particles';
import { Rings, Debris } from '../../fx/rings';
import { RibbonBuffer } from '../../fx/ribbons';
import { Rng } from '../../core/rng';
import type { EventBus, PlayEvents } from '../events';
import type { WeaponHitWhat, WeaponKind } from '../types';
import { WEAPON_SPECS, W_STEP, HIGH_ARC, solveLob, soundCue, stepBallistic } from './specs';
import type { TargetHitInfo, WeaponTarget } from './target';
import { createWeaponMeshes } from './meshes';

export * from './specs';
export * from './target';

export type AimInput = THREE.Vector3 | { dir?: THREE.Vector3 | null; point?: THREE.Vector3 | null };
type PointSrc = THREE.Object3D | (() => THREE.Vector3);
export interface FireOpts {
  lock?: WeaponTarget | THREE.Vector3 | null;
  anchor?: PointSrc;
  rack?: THREE.Vector3[];
  up?: THREE.Vector3;
  damage?: number; spread?: number; scale?: number; reach?: number; hold?: number;
  /** R20: hit-stop frames for a claw contact (default its spec's): CHIMERA's mashed claws use a short one */
  hitStop?: number;
}
export interface WeaponsDeps {
  scene: THREE.Scene;
  groundY(x: number, z: number): number;
  targets: readonly WeaponTarget[] | (() => readonly WeaponTarget[]);
  solids?(a: THREE.Vector3, b: THREE.Vector3, outPoint: THREE.Vector3, outNormal: THREE.Vector3): number;
  fx?: Fx;
  events?: EventBus;
  onHit?(hit: WeaponHit): void;
  listener?: THREE.Object3D;
  seed?: string;
  autoPrepare?: boolean;
}
export type WeaponHit = PlayEvents['weapon.hit'];
export interface HookInfo { state: 'flying' | 'lodged' | 'retract'; point: THREE.Vector3; anchor: THREE.Vector3; length: number; target: string | null; what: WeaponHitWhat }
export interface WeaponStats {
  projectiles: number; perKind: Record<string, number>; fireballs: number; wounds: number; decals: number;
  glow: number; puffs: number; rings: number; debris: number; hooks: number;
  /** this frame's draw calls and triangles of the module (from instance counts, written by prepare) */
  drawCalls: number; triangles: number;
}
export interface Weapons {
  fire(kind: WeaponKind, muzzle: THREE.Vector3, aim: AimInput, owner: string, opts?: FireOpts): number;
  release(hookId: number, snap?: boolean): void;
  hookInfo(hookId: number, out?: HookInfo): HookInfo | null;
  update(dt: number): void;
  prepare(camera: THREE.Camera): void;
  reset(): void;
  dispose(): void;
  /** horde owner: drop every wound on target id (its slot is about to be reused) */
  clearWounds?(id: string): void;
  readonly stats: WeaponStats;
  /** every mesh the module draws (dev and budget tools) */
  readonly meshes: THREE.Object3D[];
}

// ------------------------------------------------------------------------------------------------ colours
const C = {
  blueWhite: 0xcfe2ff, kitBlue: 0x5a8cff, gold: 0xffd640, goldWhite: 0xfff1b8, white: 0xffffff, steel: 0xcfe4ff,
  smokeWhite: 0xd9dbe0, smokeGrey: 0x8e8e96, smokeBlack: 0x1e1d22, dirt: 0x5a4c40, dust: 0x8d8b92, slag: 0x2a2630,
  fireHot: 0xffe2a0, fire: 0xff9a30, molten: 0xff7418,
};
const TRACER_RGB: Partial<Record<WeaponKind, [number, number, number, number, number]>> = {
  // r, g, b (HDR), width, length
  autocannon: [2.0, 2.7, 4.2, 0.3, 12], chin: [4.2, 3.2, 0.9, 0.22, 18], gunpod: [3.6, 3.7, 4.0, 0.4, 14],
  // R13: the sniper tail is a long wide ice streak; the shotgun pellets short white-hot slugs
  tailshot: [2.6, 3.6, 6.0, 0.55, 40], shotgun: [4.0, 3.8, 3.2, 0.32, 5],
};
const WOUND_KINDS: Partial<Record<WeaponKind, number>> = {
  // wound size per kind (m); rapid guns build one wound by re-heating it
  tailshot: 1.3, shotgun: 0.9, rubble: 2.0, mine: 1.8, claw: 1.7,
  autocannon: 1.0, chin: 0.8, gunpod: 1.2, rocket: 1.4, salvo: 1.4, mortar: 2.0, bowcannon: 2.8, drum: 1.8, hook: 1.3, crusher: 1.6, lance: 1.5, ram: 1.6,
};

interface Proj {
  on: boolean; id: number; kind: WeaponKind; owner: string;
  pos: THREE.Vector3; vel: THREE.Vector3; prev: THREE.Vector3; dir: THREE.Vector3; aimDir: THREE.Vector3;
  age: number; life: number; delay: number; damage: number; scale: number; spin: number; spinAx: THREE.Vector3;
  lock: WeaponTarget | null; lockPt: THREE.Vector3; hasLockPt: boolean; lockOff: THREE.Vector3;
  bounced: boolean; fuse: number; emitAcc: number; histAcc: number;
  hist: Float32Array; hn: number; hh: number;
  // hook
  state: 0 | 1 | 2; anchor: PointSrc | null; anchorPos: THREE.Vector3; reach: number;
  lodgeFrame: THREE.Object3D | null; lodgeLocal: THREE.Vector3; lodgeDirLocal: THREE.Vector3; lodgeTarget: string | null; lodgeWhat: WeaponHitWhat; woundIdx: number;
  // drones
  phase: number; phaseT: number; orbitA: number; home: THREE.Vector3; goal: THREE.Vector3;
}
const HN = 22;

export function createWeapons(deps: WeaponsDeps): Weapons {
  const rng = new Rng(deps.seed ?? 'weapons');
  const scene = deps.scene;
  const overlay: THREE.Object3D = deps.fx ? deps.fx.group : scene;
  const targets = (): readonly WeaponTarget[] => (typeof deps.targets === 'function' ? deps.targets() : deps.targets);

  // ---------------------------------------------------------------------------------------------- systems
  const glow = new Particles(2400, false);
  const puffs = new Particles(1500, true);
  const rings = new Rings(48);
  const debris = new Debris(140);
  debris.mesh.castShadow = false;
  const ribbons = new RibbonBuffer(6000);
  glow.mesh.name = 'wpn.glow'; puffs.mesh.name = 'wpn.puffs'; rings.mesh.name = 'wpn.rings'; debris.mesh.name = 'wpn.debris'; ribbons.mesh.name = 'wpn.ribbons';
  const CAP = { fireball: 96, wound: 28, decal: 64, tracer: 140, rocket: 40, shell: 24, drum: 18, harpoon: 6, drone: 8, cable: 6 };
  const M = createWeaponMeshes(CAP);
  overlay.add(M.fireball, glow.mesh, puffs.mesh, rings.mesh, ribbons.mesh, M.tracer);
  scene.add(debris.mesh, M.wound, M.decal, M.rocket, M.shell, M.drum, M.harpoon, M.drone, M.cable);
  const meshes: THREE.Object3D[] = [glow.mesh, puffs.mesh, rings.mesh, ribbons.mesh, debris.mesh, ...M.all];
  const TRIS = new Map<THREE.Object3D, number>();
  for (const m of M.all) { const g = m.geometry; TRIS.set(m, (g.index ? g.index.count : g.getAttribute('position').count) / 3); }
  TRIS.set(debris.mesh, 20);

  // ---------------------------------------------------------------------------------------------- scratch
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), v5 = new THREE.Vector3();
  const u1 = new THREE.Vector3(), u2 = new THREE.Vector3(), cw = new THREE.Vector3();
  const impAt = new THREE.Vector3(), impN = new THREE.Vector3(), wv1 = new THREE.Vector3(), wv2 = new THREE.Vector3(), lgAt = new THREE.Vector3(), lgN = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0), ZP = new THREE.Vector3(0, 0, 1), XP = new THREE.Vector3(1, 0, 0), YP = UP;
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m4 = new THREE.Matrix4(), m5 = new THREE.Matrix4(), s3 = new THREE.Vector3(), col = new THREE.Color();
  const hitInfo: TargetHitInfo = { point: new THREE.Vector3(), normal: new THREE.Vector3(), part: 'body' };
  const bestInfo: TargetHitInfo = { point: new THREE.Vector3(), normal: new THREE.Vector3(), part: 'body' };
  const ribPts = new Float32Array(3 * 24), ribW = new Float32Array(24), ribC = new Float32Array(4 * 24);
  const hitEv: WeaponHit = { kind: 'autocannon', owner: '', at: new THREE.Vector3(), normal: new THREE.Vector3(), what: 'nothing', target: null, damage: 0, impulse: new THREE.Vector3(), explosive: false, radius: 0, cue: '' };
  const fireEv: PlayEvents['weapon.fire'] = { kind: 'autocannon', owner: '', at: new THREE.Vector3(), dir: new THREE.Vector3(), recoil: 0, cue: '' };
  const hookEv: PlayEvents['weapon.hook'] = { owner: '', id: 0, state: 'lodged', at: new THREE.Vector3(), what: 'nothing', target: null };
  const droneEv: PlayEvents['weapon.drones'] = { owner: '', state: 'arrive', at: new THREE.Vector3() };
  const shakeEv: PlayEvents['cam.shake'] = { amount: 0, at: new THREE.Vector3(), distance: 0 };
  const stopEv: PlayEvents['cam.hitstop'] = { frames: 0, at: new THREE.Vector3() };
  const hookOut: HookInfo = { state: 'flying', point: new THREE.Vector3(), anchor: new THREE.Vector3(), length: 0, target: null, what: 'nothing' };

  // ---------------------------------------------------------------------------------------------- pools
  const pool: Proj[] = [];
  for (let i = 0; i < 180; i++) {
    pool.push({
      on: false, id: 0, kind: 'autocannon', owner: '', pos: new THREE.Vector3(), vel: new THREE.Vector3(), prev: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, 1), aimDir: new THREE.Vector3(),
      age: 0, life: 0, delay: 0, damage: 0, scale: 1, spin: 0, spinAx: new THREE.Vector3(1, 0, 0), lock: null, lockPt: new THREE.Vector3(), hasLockPt: false, lockOff: new THREE.Vector3(),
      bounced: false, fuse: 0, emitAcc: 0, histAcc: 0, hist: new Float32Array(HN * 3), hn: 0, hh: 0,
      state: 0, anchor: null, anchorPos: new THREE.Vector3(), reach: 0, lodgeFrame: null, lodgeLocal: new THREE.Vector3(), lodgeDirLocal: new THREE.Vector3(), lodgeTarget: null, lodgeWhat: 'nothing', woundIdx: -1,
      phase: 0, phaseT: 0, orbitA: 0, home: new THREE.Vector3(), goal: new THREE.Vector3(),
    });
  }
  let nextId = 1;
  const kindCount: Record<string, number> = {};
  function alloc(kind: WeaponKind): Proj {
    const cap = WEAPON_SPECS[kind].cap;
    let oldest: Proj | null = null, free: Proj | null = null;
    let n = 0;
    for (const p of pool) {
      if (p.on) { if (p.kind === kind) { n++; if (!oldest || p.id < oldest.id) oldest = p; } }
      else if (!free) free = p;
    }
    let p: Proj;
    if (n >= cap && oldest) { p = oldest; if (p.kind === 'hook' && p.state === 1) freeWound(p.woundIdx); }
    else if (free) p = free;
    else { p = pool[0]; for (const c of pool) if (c.id < p.id) p = c; }
    p.on = true; p.id = nextId++; p.kind = kind; p.age = 0; p.delay = 0; p.hn = 0; p.hh = 0; p.emitAcc = 0; p.histAcc = 0;
    p.bounced = false; p.fuse = -1; p.lock = null; p.hasLockPt = false; p.state = 0; p.anchor = null; p.lodgeFrame = null; p.woundIdx = -1;
    p.lodgeTarget = null; p.lodgeWhat = 'nothing'; p.phase = 0; p.phaseT = 0; p.scale = 1; p.spin = 0;
    return p;
  }

  // fireball lobes
  const FB = CAP.fireball;
  const fbPos = new Float32Array(FB * 3), fbVel = new Float32Array(FB * 3), fbAge = new Float32Array(FB), fbLife = new Float32Array(FB);
  const fbS0 = new Float32Array(FB), fbS1 = new Float32Array(FB), fbSeed = new Float32Array(FB), fbHeat = new Float32Array(FB);
  let fbN = 0, blastLoad = 0;
  // decals (scorch)
  const DC = 40;
  const dcPos = new Float32Array(DC * 3), dcSize = new Float32Array(DC), dcAge = new Float32Array(DC), dcRot = new Float32Array(DC), dcSeed = new Float32Array(DC);
  let dcN = 0, dcNext = 0;
  const DC_LIFE = 150;
  // wounds
  const WN = CAP.wound, W_SOFT = 24;
  const wFrame: (THREE.Object3D | null)[] = new Array(WN).fill(null);
  const wTarget: (string | null)[] = new Array(WN).fill(null);
  const wPos = new Float32Array(WN * 3), wQuat = new Float32Array(WN * 4), wNrm = new Float32Array(WN * 3);
  const wSize = new Float32Array(WN), wHeat = new Float32Array(WN), wAge = new Float32Array(WN), wSeed = new Float32Array(WN), wFade = new Float32Array(WN), wHot = new Float32Array(WN);
  const wDrip = new Float32Array(WN), wSpurt = new Float32Array(WN), wBorn = new Float32Array(WN), wLodged = new Uint8Array(WN);
  let simT = 0;
  // crusher clamps
  interface Clamp { on: boolean; frame: THREE.Object3D | null; local: THREE.Vector3; world: THREE.Vector3; left: number; tick: number; owner: string }
  const clamps: Clamp[] = [];
  for (let i = 0; i < 4; i++) clamps.push({ on: false, frame: null, local: new THREE.Vector3(), world: new THREE.Vector3(), left: 0, tick: 0, owner: '' });
  // lance beams
  interface Beam { on: boolean; a: THREE.Vector3; b: THREE.Vector3; age: number; life: number; w: number }
  const beams: Beam[] = [];
  for (let i = 0; i < 6; i++) beams.push({ on: false, a: new THREE.Vector3(), b: new THREE.Vector3(), age: 0, life: 0.4, w: 1 });

  // ---------------------------------------------------------------------------------------------- particle helpers
  function setCol(P: Proto, hex: number, k: number, which: 0 | 1): void {
    col.set(hex);
    if (which === 0) { P.r0 = col.r * k; P.g0 = col.g * k; P.b0 = col.b * k; } else { P.r1 = col.r * k; P.g1 = col.g * k; P.b1 = col.b * k; }
  }
  function coneDir(dir: THREE.Vector3, spread: number, out: THREE.Vector3): THREE.Vector3 {
    const d = cw.copy(dir);
    if (d.lengthSq() < 1e-8) d.set(0, 1, 0); else d.normalize();
    u1.set(0, 1, 0); if (Math.abs(d.y) > 0.9) u1.set(1, 0, 0);
    u2.crossVectors(d, u1).normalize(); u1.crossVectors(u2, d);
    const cosMax = Math.cos(Math.min(Math.PI, spread * Math.PI * 0.5));
    const z = cosMax + (1 - cosMax) * rng.next(), phi = rng.next() * Math.PI * 2, s = Math.sqrt(Math.max(0, 1 - z * z));
    return out.copy(d).multiplyScalar(z).addScaledVector(u1, Math.cos(phi) * s).addScaledVector(u2, Math.sin(phi) * s);
  }
  function sparks(at: THREE.Vector3, dir: THREE.Vector3, n: number, speed: number, c0: number, c1: number, size: number, life: number, spread: number, grav = 22): void {
    const P = glow.proto;
    P.kind = STREAK; P.drag = 1.6; P.grav = grav; P.bounce = 0.3; P.lift = 0; P.fadeIn = 0; P.fadePow = 2.2; P.alpha = 1; P.bias = 0.6; P.spin = 0; P.rot = 0; P.sizePow = 1;
    for (let i = 0; i < n; i++) {
      coneDir(dir, spread, v5);
      const s = speed * (0.35 + 0.65 * Math.pow(rng.next(), 0.6));
      setCol(P, c0, rng.range(1.6, 2.8), 0); setCol(P, c1, 1.1, 1);
      P.life = life * rng.range(0.45, 1.15); P.size0 = size * rng.range(0.6, 1.3); P.size1 = P.size0 * 0.4; P.stretch = rng.range(0.04, 0.08); P.seed = rng.next();
      glow.emit(at.x, at.y, at.z, v5.x * s, v5.y * s, v5.z * s);
    }
  }
  function glint(at: THREE.Vector3, size: number, hex: number, k: number, life: number): void {
    const P = glow.proto;
    P.kind = STAR; P.drag = 0; P.grav = 0; P.bounce = 0; P.lift = 0; P.fadeIn = 0.05; P.fadePow = 1.6; P.alpha = 1; P.bias = 2.5;
    P.size0 = size * 0.5; P.size1 = size * 1.1; P.sizePow = 0.5; P.stretch = 6; P.rot = 0; P.spin = 0; P.life = life; P.seed = rng.next();
    setCol(P, hex, k, 0); setCol(P, hex, k * 0.4, 1);
    glow.emit(at.x, at.y, at.z, 0, 0, 0);
  }
  function ball(x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, c0: number, k0: number, c1: number, k1: number, life: number, grav = 0, drag = 0, bias = 0.5): void {
    const P = glow.proto;
    P.kind = GLOW; P.drag = drag; P.grav = grav; P.bounce = 0; P.lift = 0; P.fadeIn = 0; P.fadePow = 1.6; P.alpha = 1; P.bias = bias; P.stretch = 0; P.sizePow = 1;
    P.size0 = s0; P.size1 = s1; P.life = life; P.seed = rng.next();
    setCol(P, c0, k0, 0); setCol(P, c1, k1, 1);
    glow.emit(x, y, z, vx, vy, vz);
  }
  function puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, hex: number, life: number, lift: number, drag: number, fadeIn = 0.03, alpha = 1, hex1 = hex): void {
    const P = puffs.proto;
    P.kind = PUFF; P.drag = drag; P.grav = 0; P.bounce = -1; P.lift = lift; P.fadeIn = fadeIn; P.fadePow = 2.4; P.alpha = alpha; P.bias = 0.2; P.sizePow = 2.2; P.stretch = 0;
    setCol(P, hex, rng.range(0.9, 1.08), 0); setCol(P, hex1, 0.9, 1);
    P.life = life * rng.range(0.8, 1.2); P.size0 = s0; P.size1 = s1; P.rot = rng.range(0, 6.28); P.spin = rng.range(-0.6, 0.6); P.seed = rng.next();
    // R17 (kid-friendly owner, TEEN): every smoke and dust puff is brief and see-through in the sunny harbour
    if (TEEN) { P.life = Math.min(P.life * 0.55, 1.4); P.alpha = Math.min(alpha * 0.6, 0.45); P.size1 = s0 + (s1 - s0) * 0.75; }
    puffs.emit(x, y, z, vx, vy, vz);
  }
  function ring(at: THREE.Vector3, radius: number, hex: number, life: number, width: number, ground: boolean, k: number, normal?: THREE.Vector3): void {
    rings.add(at, { radius, color: hex, life, width, ground, intensity: k, seed: rng.next(), normal, pow: 3 });
  }
  function chunks(at: THREE.Vector3, n: number, speed: number, size: number, hex: number, life = 1.8, up = 0.75): void {
    for (let i = 0; i < n; i++) {
      coneDir(v5.set(0, 1, 0), up, v5);
      const s = speed * rng.range(0.4, 1.1);
      debris.emit(at.x + rng.range(-0.8, 0.8), Math.max(at.y, deps.groundY(at.x, at.z) + 0.3), at.z + rng.range(-0.8, 0.8), v5.x * s, v5.y * s * 1.2 + 4, v5.z * s,
        size * rng.range(0.4, 1.3), life * rng.range(0.7, 1.2), rng.range(4, 12) * rng.sign(), hex, rng.range(0, 6), rng.range(0, 6));
    }
  }
  function light(at: THREE.Vector3, hex: number, intensity: number, range: number, life: number): void {
    deps.fx?.light(at, { color: hex, intensity, range, life });
  }

  // ---------------------------------------------------------------------------------------------- events
  function emitFire(kind: WeaponKind, owner: string, at: THREE.Vector3, dir: THREE.Vector3): void {
    fireEv.kind = kind; fireEv.owner = owner; fireEv.at.copy(at); fireEv.dir.copy(dir); fireEv.recoil = WEAPON_SPECS[kind].recoil; fireEv.cue = soundCue(kind, 'fire');
    deps.events?.emit('weapon.fire', fireEv);
  }
  function emitHit(kind: WeaponKind, owner: string, at: THREE.Vector3, normal: THREE.Vector3, what: WeaponHitWhat, target: string | null, damage: number, impDir: THREE.Vector3, explosive: boolean, radius: number): void {
    hitEv.kind = kind; hitEv.owner = owner; hitEv.at.copy(at); hitEv.normal.copy(normal); hitEv.what = what; hitEv.target = target;
    hitEv.damage = damage; hitEv.explosive = explosive; hitEv.radius = radius; hitEv.cue = soundCue(kind, 'hit');
    hitEv.impulse.copy(impDir);
    const l = hitEv.impulse.length();
    if (l > 1e-6) hitEv.impulse.multiplyScalar((WEAPON_SPECS[kind].impulse * Math.max(1, damage)) / l);
    deps.events?.emit('weapon.hit', hitEv);
    deps.onHit?.(hitEv);
  }
  function shake(amount: number, at: THREE.Vector3): void {
    if (amount <= 0) return;
    let d = 0, k = 1;
    if (deps.listener) { deps.listener.getWorldPosition(v5); d = v5.distanceTo(at); k = Math.max(0, Math.min(1, 1.25 - d / 200)); }
    if (k <= 0) return;
    shakeEv.amount = amount * k; shakeEv.at.copy(at); shakeEv.distance = d;
    deps.events?.emit('cam.shake', shakeEv);
  }
  function hitStop(frames: number, at: THREE.Vector3): void {
    if (frames <= 0) return;
    stopEv.frames = frames; stopEv.at.copy(at);
    deps.events?.emit('cam.hitstop', stopEv);
  }

  // ---------------------------------------------------------------------------------------------- aim helpers
  function aimOf(aim: AimInput, from: THREE.Vector3, outDir: THREE.Vector3, outPoint: THREE.Vector3): boolean {
    if ((aim as THREE.Vector3).isVector3) { outDir.copy(aim as THREE.Vector3).normalize(); return false; }
    const a = aim as { dir?: THREE.Vector3 | null; point?: THREE.Vector3 | null };
    if (a.point) {
      outPoint.copy(a.point);
      outDir.subVectors(a.point, from);
      if (outDir.lengthSq() < 1e-6) outDir.copy(a.dir ?? ZP); outDir.normalize();
      return true;
    }
    outDir.copy(a.dir ?? ZP).normalize();
    return false;
  }
  function jitter(dir: THREE.Vector3, spread: number): void {
    if (spread <= 0) return;
    u1.set(0, 1, 0); if (Math.abs(dir.y) > 0.9) u1.set(1, 0, 0);
    u2.crossVectors(dir, u1).normalize(); u1.crossVectors(u2, dir);
    dir.addScaledVector(u1, rng.gauss() * spread * 0.5).addScaledVector(u2, rng.gauss() * spread * 0.5).normalize();
  }
  function readSrc(src: PointSrc, out: THREE.Vector3): THREE.Vector3 {
    if (typeof src === 'function') return out.copy(src());
    src.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(src.matrixWorld);
  }

  // ---------------------------------------------------------------------------------------------- muzzle flashes
  function muzzleFlash(kind: WeaponKind, at: THREE.Vector3, dir: THREE.Vector3, s: number): void {
    switch (kind) {
      case 'autocannon':
        glint(at, 1.8 * s, C.blueWhite, 3, 0.06);
        sparks(at, dir, 4, 30, C.fireHot, C.fire, 0.16 * s, 0.09, 0.25, 0);
        ball(at.x, at.y, at.z, 0, 0, 0, 0.9 * s, 1.4 * s, C.fireHot, 2.5, C.fire, 0.6, 0.06);
        if (rng.chance(0.4)) puff(at.x, at.y, at.z, dir.x * 3, dir.y * 3 + 0.5, dir.z * 3, 0.3, 1.2, C.smokeGrey, 0.6, 0.8, 2.5);
        break;
      case 'chin':
        glint(at, 1.6 * s, C.goldWhite, 3, 0.05);
        sparks(at, dir, 3, 30, C.fireHot, C.gold, 0.14 * s, 0.08, 0.25, 0);
        ball(at.x, at.y, at.z, 0, 0, 0, 0.8 * s, 1.2 * s, C.fireHot, 2.4, C.fire, 0.5, 0.05);
        break;
      case 'gunpod':
        glint(at, 3 * s, C.white, 3.5, 0.07);
        sparks(at, dir, 7, 36, C.fireHot, C.fire, 0.24 * s, 0.1, 0.3, 0);
        ball(at.x, at.y, at.z, dir.x * 6, dir.y * 6, dir.z * 6, 1.6 * s, 2.4 * s, C.fireHot, 2.8, C.fire, 0.6, 0.08);
        puff(at.x, at.y, at.z, dir.x * 5, dir.y * 5 + 0.5, dir.z * 5, 0.6 * s, 2.2 * s, C.smokeGrey, 0.9, 0.8, 2.5);
        break;
      case 'rocket': case 'salvo':
        ball(at.x, at.y, at.z, 0, 0, 0, 1.6 * s, 2.6 * s, C.fireHot, 3, C.fire, 0.8, 0.12);
        for (let i = 0; i < 4; i++) puff(at.x, at.y, at.z, -dir.x * rng.range(4, 9) + rng.range(-2, 2), -dir.y * 5 + rng.range(0, 2), -dir.z * rng.range(4, 9) + rng.range(-2, 2), 0.6, 2.6, C.smokeWhite, 1.4, 0.6, 2.2);
        break;
      case 'mortar': {
        glint(at, 4 * s, C.fireHot, 3, 0.1);
        sparks(at, dir, 12, 30, C.fireHot, C.fire, 0.3 * s, 0.18, 0.35, 4);
        ball(at.x, at.y, at.z, dir.x * 8, dir.y * 8, dir.z * 8, 2.2 * s, 3.6 * s, C.fireHot, 3, C.fire, 0.7, 0.14);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          puff(at.x, at.y, at.z, Math.cos(a) * 5 + dir.x * 6, dir.y * 6 + rng.range(0, 2), Math.sin(a) * 5 + dir.z * 6, 1.0 * s, 3.6 * s, C.smokeGrey, 2.2, 0.8, 1.8);
        }
        ring(at, 4 * s, C.fireHot, 0.25, 1.2 * s, false, 2.5, dir);
        light(at, 0xffb060, 70, 22, 0.14);
        break;
      }
      case 'bowcannon': {
        glint(at, 8 * s, C.fireHot, 4, 0.14);
        sparks(at, dir, 30, 60, C.fireHot, C.fire, 0.4 * s, 0.22, 0.25, 2);
        for (let i = 0; i < 5; i++) { const f = i * 2.2; ball(at.x + dir.x * f, at.y + dir.y * f, at.z + dir.z * f, dir.x * 14, dir.y * 14, dir.z * 14, (4 - i * 0.5) * s, (6 - i * 0.6) * s, C.fireHot, 3.4, C.fire, 0.8, 0.18 + i * 0.02, 0, 3); }
        ring(at, 9 * s, 0xffe8c8, 0.28, 1.6 * s, false, 1.5, dir);
        ring(v1.copy(at).addScaledVector(dir, 3), 5 * s, C.fireHot, 0.22, 1.2 * s, false, 1.6, dir);
        // smoke doughnut round the bore and a dust skirt under the hull
        u1.set(0, 1, 0); if (Math.abs(dir.y) > 0.9) u1.set(1, 0, 0);
        u2.crossVectors(dir, u1).normalize(); u1.crossVectors(u2, dir);
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
          v2.copy(u1).multiplyScalar(ca).addScaledVector(u2, sa);
          puff(at.x + dir.x * 2, at.y + dir.y * 2, at.z + dir.z * 2, v2.x * 9 + dir.x * 10, v2.y * 9 + dir.y * 10, v2.z * 9 + dir.z * 10, 1.4 * s, 5 * s, C.smokeGrey, 2.6, 0.5, 2.0);
        }
        const gy = deps.groundY(at.x, at.z);
        v3.set(at.x, gy, at.z);
        ring(v3, 14 * s, 0xc8c2b8, 0.6, 2.5 * s, true, 1.4);
        for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; puff(at.x, gy + 0.6, at.z, Math.cos(a) * 12, 1, Math.sin(a) * 12, 1.4, 4.5, C.dust, 1.8, 0.5, 2.4); }
        light(v1.copy(at).addScaledVector(dir, 4), 0xffb060, 160, 40, 0.2);
        break;
      }
      case 'drum':
        ball(at.x, at.y, at.z, 0, 0, 0, 1.6 * s, 2.4 * s, C.fireHot, 2.6, C.fire, 0.6, 0.1);
        for (let i = 0; i < 4; i++) puff(at.x, at.y, at.z, dir.x * 5 + rng.range(-2, 2), dir.y * 5 + 1, dir.z * 5 + rng.range(-2, 2), 0.7, 2.6, C.smokeGrey, 1.4, 0.7, 2.2);
        break;
      case 'hook':
        glint(at, 2 * s, C.white, 2.5, 0.07);
        for (let i = 0; i < 6; i++) puff(at.x, at.y, at.z, dir.x * 8 + rng.range(-3, 3), dir.y * 8 + rng.range(-1, 2), dir.z * 8 + rng.range(-3, 3), 0.4, 1.8, 0xeef2f8, 0.7, 1.2, 3);
        break;
      case 'tailshot':
        glint(at, 3 * s, C.blueWhite, 4, 0.09);
        sparks(at, dir, 6, 40, C.white, C.kitBlue, 0.18 * s, 0.12, 0.2, 0);
        ball(at.x, at.y, at.z, dir.x * 4, dir.y * 4, dir.z * 4, 1.2 * s, 2.2 * s, C.fireHot, 2.6, C.fire, 0.6, 0.07);
        for (let i = 0; i < 3; i++) puff(at.x, at.y, at.z, -dir.x * 3 + rng.range(-1, 1), rng.range(0, 1.5), -dir.z * 3 + rng.range(-1, 1), 0.4, 2.0, C.smokeWhite, 1.0, 0.6, 2.4);
        break;
      case 'shotgun': {
        glint(at, 6 * s, C.fireHot, 3.5, 0.1);
        sparks(at, dir, 26, 50, C.fireHot, C.fire, 0.3 * s, 0.14, 0.5, 4);
        for (let i = 0; i < 3; i++) { const f = i * 1.4; ball(at.x + dir.x * f, at.y + dir.y * f, at.z + dir.z * f, dir.x * 12, dir.y * 12, dir.z * 12, (2.6 - i * 0.5) * s, (4 - i * 0.6) * s, C.fireHot, 3.2, C.fire, 0.7, 0.14); }
        for (let i = 0; i < 8; i++) puff(at.x, at.y, at.z, dir.x * 10 + rng.range(-4, 4), dir.y * 10 + rng.range(0, 3), dir.z * 10 + rng.range(-4, 4), 1.0 * s, 4 * s, C.smokeGrey, 1.8, 0.8, 2.2);
        ring(at, 5 * s, C.fireHot, 0.22, 1.2 * s, false, 2.4, dir);
        light(at, 0xffb060, 90, 26, 0.14);
        break;
      }
      case 'rubble': case 'mine':
        for (let i = 0; i < 6; i++) puff(at.x, at.y, at.z, dir.x * 4 + rng.range(-2, 2), rng.range(0.5, 2.5), dir.z * 4 + rng.range(-2, 2), 0.8, 3.0, C.dust, 1.4, 0.5, 2.4);
        chunks(at, 3, 6, 0.3, 0x4a4038, 1.0, 0.6);
        break;
      case 'lance':
        glint(at, 5 * s, C.gold, 4, 0.2);
        ball(at.x, at.y, at.z, 0, 0, 0, 2.5 * s, 3.5 * s, C.goldWhite, 3.5, C.gold, 1, 0.25);
        break;
      default: break;
    }
  }

  // ---------------------------------------------------------------------------------------------- fire
  const fDir = new THREE.Vector3(), fPt = new THREE.Vector3(), fRight = new THREE.Vector3();
  function fire(kind: WeaponKind, muzzle: THREE.Vector3, aim: AimInput, owner: string, opts: FireOpts = {}): number {
    const sp = WEAPON_SPECS[kind];
    const s = opts.scale ?? (owner === 'CHIMERA' ? 1.4 : 1);
    const hasPt = aimOf(aim, muzzle, fDir, fPt);
    const dmg = opts.damage ?? sp.damage;
    switch (kind) {
      case 'shotgun': {
        // a cone of pellets from both stacks, one flash
        let first = 0;
        const base = v5.copy(fDir);
        for (let i = 0; i < 9; i++) {
          fDir.copy(base); jitter(fDir, opts.spread ?? sp.spread);
          const p = alloc('shotgun');
          if (!first) first = p.id;
          p.owner = owner; p.damage = dmg; p.scale = s; p.life = sp.life * rng.range(0.85, 1.15);
          p.pos.copy(muzzle); p.prev.copy(muzzle); p.vel.copy(fDir).multiplyScalar(sp.speed * rng.range(0.9, 1.08)); p.dir.copy(fDir);
        }
        muzzleFlash('shotgun', muzzle, base, s);
        emitFire('shotgun', owner, muzzle, base);
        shake(sp.shake * 0.6, muzzle);
        return first;
      }
      case 'claw': return fireClaw(muzzle, fDir, owner, dmg, s, opts.reach ?? sp.reach, opts.hitStop);
      case 'autocannon': case 'chin': case 'gunpod': case 'tailshot': {
        jitter(fDir, opts.spread ?? sp.spread);
        const p = alloc(kind);
        p.owner = owner; p.damage = dmg; p.scale = s; p.life = sp.life;
        p.pos.copy(muzzle); p.prev.copy(muzzle); p.vel.copy(fDir).multiplyScalar(sp.speed); p.dir.copy(fDir);
        muzzleFlash(kind, muzzle, fDir, s);
        emitFire(kind, owner, muzzle, fDir);
        return p.id;
      }
      case 'rocket': case 'salvo': {
        const n = kind === 'salvo' ? 9 : 1;
        const up = v4.copy(opts.up ?? UP).normalize();
        fRight.crossVectors(fDir, up); if (fRight.lengthSq() < 1e-6) fRight.set(1, 0, 0); fRight.normalize();
        let first = 0;
        for (let i = 0; i < n; i++) {
          const p = alloc('rocket');
          if (!first) first = p.id;
          p.owner = owner; p.damage = dmg; p.scale = s * 1.5; p.life = sp.life;
          const fan = n > 1 ? (i - (n - 1) / 2) / ((n - 1) / 2) : 0;
          if (opts.rack && opts.rack.length) p.pos.copy(opts.rack[i % opts.rack.length]);
          else p.pos.copy(muzzle).addScaledVector(fRight, fan * 1.6 * s).addScaledVector(up, (i % 3) * 0.35 * s);
          p.prev.copy(p.pos);
          // leave the rack fanned out and up, then curve in (lock) or straighten onto the aim (no lock)
          p.dir.copy(fDir).multiplyScalar(0.55).addScaledVector(up, n > 1 ? 0.5 : 0.18).addScaledVector(fRight, fan * 0.75).normalize();
          p.vel.copy(p.dir).multiplyScalar(sp.speed);
          p.delay = i * 0.11;
          p.aimDir.copy(fDir);
          if (hasPt) { p.lockPt.copy(fPt); }
          const lk = opts.lock;
          if (lk && (lk as THREE.Vector3).isVector3) { p.hasLockPt = true; p.lockPt.copy(lk as THREE.Vector3); }
          else if (lk) { p.lock = lk as WeaponTarget; }
          p.lockOff.set(rng.range(-3.5, 3.5), rng.range(-2, 2.5), rng.range(-5, 5));
          if (!p.lock && !p.hasLockPt && hasPt) { p.aimDir.subVectors(fPt, p.pos).normalize(); }
          p.spin = rng.range(-8, 8);
        }
        return first;
      }
      case 'mortar': case 'drum': case 'bowcannon': case 'hook': case 'rubble': case 'mine': {
        const p = alloc(kind);
        p.owner = owner; p.damage = dmg; p.scale = s; p.life = sp.life; p.reach = opts.reach ?? sp.reach;
        p.pos.copy(muzzle); p.prev.copy(muzzle);
        if (hasPt) solveLob(muzzle, fPt, sp.speed, sp.gravity, HIGH_ARC[kind] ?? true, fDir);
        jitter(fDir, opts.spread ?? sp.spread);
        p.dir.copy(fDir); p.vel.copy(fDir).multiplyScalar(sp.speed);
        p.spinAx.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize();
        p.spin = kind === 'drum' || kind === 'mine' ? rng.range(6, 10) : kind === 'mortar' ? 9 : kind === 'rubble' ? rng.range(3, 6) : 0;
        if (kind === 'hook') {
          p.anchor = opts.anchor ?? null; p.anchorPos.copy(muzzle); p.state = 0;
        }
        muzzleFlash(kind, muzzle, fDir, s);
        emitFire(kind, owner, muzzle, fDir);
        if (kind === 'bowcannon') shake(sp.shake * 0.5, muzzle);
        return p.id;
      }
      case 'drones': {
        let first = 0;
        const goal = hasPt ? fPt : v4.copy(muzzle).addScaledVector(fDir, 30);
        for (let i = 0; i < 4; i++) {
          const p = alloc('drones');
          if (!first) first = p.id;
          p.owner = owner; p.damage = 0; p.scale = 1; p.life = 30; p.phase = 0; p.phaseT = -i * 0.12;
          p.pos.copy(muzzle).add(v3.set(rng.range(-1, 1), rng.range(0, 1), rng.range(-1, 1)));
          p.prev.copy(p.pos); p.vel.set(rng.range(-4, 4), 6, rng.range(-4, 4));
          p.goal.copy(goal); p.home.copy(muzzle); p.anchor = opts.anchor ?? null; p.orbitA = (i / 4) * Math.PI * 2;
        }
        emitFire(kind, owner, muzzle, fDir);
        return first;
      }
      case 'lance': return fireLance(muzzle, fDir, owner, dmg, s, opts.reach ?? sp.reach);
      case 'ram': return fireRam(muzzle, fDir, owner, dmg, s, opts.reach ?? sp.reach);
      case 'crusher': return fireCrusher(muzzle, fDir, owner, dmg, s, opts.reach ?? sp.reach, opts.hold ?? 0.9);
    }
    return 0;
  }

  // ---------------------------------------------------------------------------------------------- hit testing
  let bestTarget: WeaponTarget | null = null;
  /** first thing along a -> b. Returns fraction or -1; fills bestInfo, bestTarget, and returns the what in lastWhat */
  let lastWhat: WeaponHitWhat = 'nothing';
  function sweep(a: THREE.Vector3, b: THREE.Vector3, ground = true): number {
    let best = 2; bestTarget = null; lastWhat = 'nothing';
    const T = targets();
    for (let i = 0; i < T.length; i++) {
      const t = T[i];
      const f = t.raycast(a, b, hitInfo);
      if (f >= 0 && f < best) { best = f; bestTarget = t; lastWhat = hitInfo.part; bestInfo.point.copy(hitInfo.point); bestInfo.normal.copy(hitInfo.normal); bestInfo.part = hitInfo.part; }
    }
    if (deps.solids) {
      const f = deps.solids(a, b, v3, v4);
      if (f >= 0 && f < best) { best = f; bestTarget = null; lastWhat = 'prop'; bestInfo.point.copy(v3); bestInfo.normal.copy(v4); }
    }
    if (ground) {
      const gb = deps.groundY(b.x, b.z);
      if (b.y < gb) {
        const ga = deps.groundY(a.x, a.z);
        const da = a.y - ga, db = b.y - gb;
        const f = da <= 0 ? 0 : da / (da - db);
        if (f < best) { best = f; bestTarget = null; lastWhat = 'ground'; bestInfo.point.lerpVectors(a, b, f); bestInfo.point.y = deps.groundY(bestInfo.point.x, bestInfo.point.z); bestInfo.normal.set(0, 1, 0); }
      }
    }
    return best <= 1 ? best : -1;
  }
  function partMul(kind: WeaponKind, what: WeaponHitWhat): number {
    if (what === 'core') return kind === 'lance' ? 2 : 1.5;
    if (what === 'plate') return 0.5;
    if (what === 'ground' || what === 'prop' || what === 'nothing') return 0;
    return 1;
  }

  // ---------------------------------------------------------------------------------------------- impacts
  function impact(p: Proj, at0: THREE.Vector3, normal0: THREE.Vector3, what: WeaponHitWhat, target: WeaponTarget | null): void {
    const at = impAt.copy(at0), normal = impN.copy(normal0);
    const kind = p.kind, sp = WEAPON_SPECS[kind];
    const dmg = p.damage * partMul(kind, what);
    v2.copy(p.vel).normalize();
    if (sp.explosive) {
      const R = sp.radius * (p.scale > 1.45 ? p.scale / 1.5 : p.scale);
      blast(kind, at, normal, R, p.scale, what);
      emitHit(kind, p.owner, at, normal, what, target ? target.id : null, dmg, v2, true, R);
      // splash on everything else in reach
      const T = targets();
      for (let i = 0; i < T.length; i++) {
        const t = T[i];
        if (t === target || !t.alive()) continue;
        const d = t.closest(at, v3);
        if (d >= R) continue;
        const k = 1 - 0.7 * (d / R);
        v4.subVectors(v3, at); if (v4.lengthSq() < 1e-6) v4.copy(UP);
        emitHit(kind, p.owner, v3, v4.normalize().negate(), 'body', t.id, p.damage * k, v4.negate(), true, R);
      }
      if (target && (what === 'body' || what === 'core')) addWound(target, at, normal, WOUND_KINDS[kind] ?? 1.5, 1);
    } else if (kind === 'rubble') {
      // a crushing thud: no fire; a dust burst, a ground ring, the block breaks into chunks; splash on what is near
      const R = sp.radius;
      const gy = deps.groundY(at.x, at.z);
      thud('gunpod', at, normal, what, 1.6, v2);
      ring(v3.set(at.x, gy, at.z), R * 2, 0xd8cfc0, 0.5, R * 0.3, true, 2);
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; puff(at.x, Math.max(gy, at.y - 1) + 0.5, at.z, Math.cos(a) * R * 2, rng.range(1, 4), Math.sin(a) * R * 2, R * 0.3, R * 0.8, C.dust, 2.0, 0.8, 2.4); }
      chunks(at, 12, 12, 0.6, 0x4a4038, 2.0, 0.8);
      emitHit(kind, p.owner, at, normal, what, target ? target.id : null, dmg, v2, false, R);
      if (target && (what === 'body' || what === 'core')) addWound(target, at, normal, WOUND_KINDS.rubble!, 0.8);
      if (target && what !== 'ground') hitStop(sp.hitStop, at);
      shake(sp.shake, at);
    } else {
      thud(kind, at, normal, what, p.scale, v2);
      emitHit(kind, p.owner, at, normal, what, target ? target.id : null, dmg, v2, false, 0);
      if (target && (what === 'body' || what === 'core')) addWound(target, at, normal, WOUND_KINDS[kind] ?? 1, kind === 'autocannon' || kind === 'chin' ? 0.35 : 0.7);
      if (target && what !== 'ground') hitStop(sp.hitStop, at);
    }
  }

  function blast(kind: WeaponKind, at: THREE.Vector3, normal: THREE.Vector3, R: number, s: number, what: WeaponHitWhat): void {
    const gy = deps.groundY(at.x, at.z);
    const onGround = at.y - gy < R * 0.6;
    // R17 (TEEN): a short fireball (about 1-1.3 s) so the fight is never hidden behind it
    const life = TEEN ? 0.85 + R * 0.04 : 1.7 + R * 0.12;
    // fireball lobes: a hot heart, lobes thrown up and out, they rise as they cool into black smoke
    // horde owner (A3): several blasts at once must not white out the frame: each blast adds to a decaying load and
    // the flash, glow and light of the next ones are scaled down by it (fireballs keep their shape, lose glare)
    blastLoad += 1;
    const kk = 1 / (1 + 0.8 * Math.max(0, blastLoad - 1));
    // chimera owner 29 Nov: a blast near the camera (CHIMERA's mortars on a Ridgeback at its jaw, the bite range) must
    // not bury the target: within ~40 m the fireball shrinks and thins and the smoke is fewer, smaller and fainter;
    // overlapping blasts cap the smoke's alpha through the same load
    let near = 0;
    if (deps.listener) { deps.listener.getWorldPosition(v4); near = Math.max(0, Math.min(1, (40 - v4.distanceTo(at)) / 28)); }
    const fbK = 1 - 0.55 * near, smK = 1 - 0.55 * near, smA = (1 - 0.55 * near) / (1 + 0.45 * Math.max(0, blastLoad - 1));
    const lobes = Math.max(3, Math.round(Math.min(16, Math.round(4 + R * 0.75)) * (1 - 0.5 * near)));
    for (let i = 0; i < lobes; i++) {
      if (fbN >= FB) recycleFireball();
      const j = fbN++;
      coneDir(onGround ? UP : normal, 0.85, v3);
      const off = i === 0 ? 0 : rng.range(0.15, 0.45) * R;
      fbPos[j * 3] = at.x + v3.x * off; fbPos[j * 3 + 1] = Math.max(gy + R * 0.2, at.y + v3.y * off); fbPos[j * 3 + 2] = at.z + v3.z * off;
      const sp = R * rng.range(0.5, 1.1) * (i === 0 ? 0.3 : 1);
      fbVel[j * 3] = v3.x * sp; fbVel[j * 3 + 1] = v3.y * sp + R * 0.5; fbVel[j * 3 + 2] = v3.z * sp;
      fbAge[j] = -i * 0.012; fbLife[j] = life * rng.range(0.8, 1.15);
      fbS0[j] = R * (i === 0 ? 0.6 : rng.range(0.32, 0.5)) * (0.65 + 0.35 * kk) * fbK; fbS1[j] = fbS0[j] * (TEEN ? rng.range(1.35, 1.6) : rng.range(2.0, 2.6)) * (1 - 0.2 * near);
      fbSeed[j] = rng.next(); fbHeat[j] = (i === 0 ? 1.1 : rng.range(0.7, 0.95)) * (0.45 + 0.55 * kk);
    }
    // flash, glow and fire streaks
    glint(at, R * 1.4, C.fireHot, 2.2 * kk, 0.12);
    ball(at.x, at.y + R * 0.2, at.z, 0, 0, 0, R * 0.9, R * 1.6, C.fireHot, 1.6 * kk, C.fire, 0.4, 0.15, 0, 0, R * 0.6);
    sparks(at, onGround ? UP : normal, Math.round(12 + R * 2), R * 4.5, C.fireHot, C.fire, 0.3 + R * 0.03, 0.9, 1.3, 18);
    light(v3.set(at.x, at.y + R * 0.6, at.z), 0xffa860, (60 + R * 14) * kk, R * 5, 0.32);
    // ground shock ring, dust roll, dirt and debris, scorch
    if (onGround) {
      v3.set(at.x, gy, at.z);
      ring(v3, R * 2.6, 0xe8dcc8, 0.6, R * 0.35, true, 2.2);
      ring(v3, R * 1.5, C.fireHot, 0.3, R * 0.2, true, 2.6);
      const n = Math.round(10 + R);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rng.range(-0.2, 0.2), sp2 = R * rng.range(1.6, 2.6);
        puff(at.x + Math.cos(a) * R * 0.3, gy + R * 0.15, at.z + Math.sin(a) * R * 0.3, Math.cos(a) * sp2, rng.range(0.5, 2), Math.sin(a) * sp2, R * 0.3, R * 0.75, kind === 'mortar' ? C.dirt : C.dust, 2.0, 1.0, 2.6);
      }
      if (kind === 'mortar' || kind === 'drum' || kind === 'bowcannon') {
        // a dirt column thrown up
        for (let i = 0; i < 8; i++) puff(at.x + rng.range(-1, 1) * R * 0.2, gy + R * 0.3, at.z + rng.range(-1, 1) * R * 0.2, rng.range(-1, 1) * R * 0.4, R * rng.range(1.6, 2.8), rng.range(-1, 1) * R * 0.4, R * 0.25, R * 0.55, C.dirt, 1.6, 0.2, 1.4);
      }
      chunks(at, Math.round(6 + R * 1.2), 8 + R * 1.4, 0.35 + R * 0.06, what === 'ground' ? 0x4a4038 : C.slag, 2.2);
      addScorch(at.x, gy, at.z, R * 1.15);
    } else {
      chunks(at, Math.round(4 + R), 8 + R, 0.3 + R * 0.05, C.slag, 2);
      ring(at, R * 1.8, 0xffe8c8, 0.35, R * 0.25, false, 2.4);
    }
    // black smoke that takes over as the fire dies
    const sm = Math.max(2, Math.round((6 + R * 0.7) * (1 - 0.6 * near) * (TEEN ? 0.5 : 1)));
    for (let i = 0; i < sm; i++) {
      coneDir(UP, 0.7, v3);
      // R17 (TEEN): a light grey wisp that rises fast and is gone in about a second, not a black cloud
      if (TEEN) { puff(at.x + v3.x * R * 0.4, Math.max(gy + R * 0.3, at.y) + v3.y * R * 0.3, at.z + v3.z * R * 0.4, v3.x * R * 0.3, R * rng.range(0.9, 1.4), v3.z * R * 0.3, R * 0.4 * smK, R * rng.range(0.8, 1.0) * smK, 0xdedcd8, 2.0, 2.4, 1.4, 0.08, 0.7 * smA, 0xf2f1ee); continue; }
      puff(at.x + v3.x * R * 0.4, Math.max(gy + R * 0.3, at.y) + v3.y * R * 0.3, at.z + v3.z * R * 0.4, v3.x * R * 0.35, R * rng.range(0.25, 0.6), v3.z * R * 0.35, R * 0.5 * smK, R * rng.range(1.2, 1.7) * smK, C.smokeBlack, (4.5 + R * 0.15) * (1 - 0.35 * near), 1.6, 1.0, 0.16, 0.95 * smA, 0x34323a);
    }
    shake(WEAPON_SPECS[kind].shake, at);
    if (kind === 'bowcannon' && (what === 'body' || what === 'core' || what === 'plate')) hitStop(WEAPON_SPECS[kind].hitStop, at);
    void s;
  }

  function thud(kind: WeaponKind, at: THREE.Vector3, normal: THREE.Vector3, what: WeaponHitWhat, s: number, dir: THREE.Vector3): void {
    const c0 = kind === 'chin' || kind === 'lance' ? C.goldWhite : kind === 'autocannon' || kind === 'tailshot' ? C.blueWhite : C.white;
    const c1 = kind === 'chin' || kind === 'lance' ? C.gold : kind === 'autocannon' || kind === 'tailshot' ? C.kitBlue : 0x8fa8c8;
    const heavy = kind === 'gunpod' || kind === 'lance' || kind === 'hook' || kind === 'tailshot';
    v3.copy(normal).multiplyScalar(0.7).addScaledVector(dir, -0.3).normalize();
    if (what === 'ground') {
      // a ground hit kicks a spray of dust and bright chips: a strafing run reads as a line of these
      sparks(at, v3, heavy ? 10 : 7, 18, c0, c1, 0.16 * s, 0.45, 0.9);
      glint(at, 1.6 * s, c0, 2.4, 0.08);
      puff(at.x, at.y + 0.3, at.z, rng.range(-1, 1), rng.range(3, 6), rng.range(-1, 1), 0.7 * s, 2.8 * s, C.dust, 1.3, 0.6, 2.4);
      puff(at.x, at.y + 0.2, at.z, rng.range(-2, 2), rng.range(1, 2), rng.range(-2, 2), 0.5 * s, 2.0 * s, 0x6e655e, 1.0, 0.4, 2.8);
      if (heavy || rng.chance(0.4)) chunks(at, 1, 6, 0.2, 0x4a4038, 0.9, 0.5);
      return;
    }
    sparks(at, v3, heavy ? 16 : 7, heavy ? 22 : 18, c0, c1, (heavy ? 0.18 : 0.13) * s, 0.45, 1.0);
    glint(at, (heavy ? 2.6 : 1.4) * s, c0, 2.6, 0.08);
    if (what === 'plate') { sparks(at, v3, 6, 26, C.white, 0x9fb4d0, 0.12, 0.35, 0.8); chunks(at, heavy ? 2 : 1, 7, 0.28, 0x3a3640, 1.2, 0.6); }
    else chunks(at, heavy ? 2 : rng.chance(0.4) ? 1 : 0, 6, 0.22, C.slag, 1.0, 0.6);
    // dust jumps off the hide
    if (heavy || rng.chance(0.35)) puff(at.x + normal.x * 0.5, at.y + normal.y * 0.5, at.z + normal.z * 0.5, normal.x * 3, normal.y * 3 + 1, normal.z * 3, 0.5 * s, 2.2 * s, 0x6a6560, 0.9, 0.6, 2.6);
  }

  function addScorch(x: number, y: number, z: number, size: number): void {
    const j = dcN < DC ? dcN++ : (dcNext++ % DC);
    dcPos[j * 3] = x; dcPos[j * 3 + 1] = y + 0.04 + (j % 8) * 0.004; dcPos[j * 3 + 2] = z;
    dcSize[j] = size; dcAge[j] = 0; dcRot[j] = rng.range(0, 6.28); dcSeed[j] = rng.next();
  }
  function recycleFireball(): void {
    // drop the oldest lobe
    let o = 0, best = -1;
    for (let i = 0; i < fbN; i++) { const t = fbAge[i] / fbLife[i]; if (t > best) { best = t; o = i; } }
    killFireball(o);
  }
  function killFireball(i: number): void {
    const j = --fbN;
    if (i === j) return;
    fbPos.copyWithin(i * 3, j * 3, j * 3 + 3); fbVel.copyWithin(i * 3, j * 3, j * 3 + 3);
    fbAge[i] = fbAge[j]; fbLife[i] = fbLife[j]; fbS0[i] = fbS0[j]; fbS1[i] = fbS1[j]; fbSeed[i] = fbSeed[j]; fbHeat[i] = fbHeat[j];
  }

  // ---------------------------------------------------------------------------------------------- wounds
  function addWound(target: WeaponTarget, at: THREE.Vector3, normal: THREE.Vector3, size: number, heat: number, lodged = false): number {
    if (target.solid) return -1; // horde owner: a cold wreck is cover, it does not bleed
    const f = target.frame;
    f.updateWorldMatrix(true, false);
    m5.copy(f.matrixWorld).invert();
    wv1.copy(at).applyMatrix4(m5);
    f.getWorldQuaternion(q2); q2.invert();
    wv2.copy(normal).applyQuaternion(q2).normalize();
    // merge into a wound close by (rapid fire re-heats and grows one wound)
    if (!lodged) {
      for (let i = 0; i < WN; i++) {
        if (wFrame[i] !== f || wFade[i] >= 0) continue;
        const dx = wPos[i * 3] - wv1.x, dy = wPos[i * 3 + 1] - wv1.y, dz = wPos[i * 3 + 2] - wv1.z;
        if (dx * dx + dy * dy + dz * dz < Math.pow(Math.max(wSize[i], size) * 0.9, 2)) {
          wHeat[i] = Math.min(1, Math.max(wHeat[i], heat) + heat * 0.25); wHot[i] = 3.5;
          wSize[i] = Math.min(3.2, wSize[i] + size * 0.15);
          return i;
        }
      }
    }
    let live = 0, slot = -1, oldest = -1;
    for (let i = 0; i < WN; i++) {
      if (wFrame[i]) { live++; if (wFade[i] < 0 && !wLodged[i] && (oldest < 0 || wBorn[i] < wBorn[oldest])) oldest = i; }
      else if (slot < 0) slot = i;
    }
    if (live >= W_SOFT && oldest >= 0) wFade[oldest] = 1.5;   // oldest fades out
    if (slot < 0) { slot = oldest >= 0 ? oldest : 0; }
    const i = slot;
    wFrame[i] = f; wTarget[i] = target.id;
    wPos[i * 3] = wv1.x + wv2.x * 0.05; wPos[i * 3 + 1] = wv1.y + wv2.y * 0.05; wPos[i * 3 + 2] = wv1.z + wv2.z * 0.05;
    q1.setFromUnitVectors(ZP, wv2);
    wQuat[i * 4] = q1.x; wQuat[i * 4 + 1] = q1.y; wQuat[i * 4 + 2] = q1.z; wQuat[i * 4 + 3] = q1.w;
    wNrm[i * 3] = wv2.x; wNrm[i * 3 + 1] = wv2.y; wNrm[i * 3 + 2] = wv2.z;
    wSize[i] = size; wHeat[i] = heat; wHot[i] = 3.5 + heat; wAge[i] = 0; wSeed[i] = rng.next(); wFade[i] = -1;
    wDrip[i] = 0; wSpurt[i] = rng.range(0.1, 0.4); wBorn[i] = simT; wLodged[i] = lodged ? 1 : 0;
    // the first spurt
    woundWorld(i, wv1, wv2);
    sparks(wv1, wv2, 10, 9, C.molten, 0xff3a08, 0.22, 0.9, 0.55, 20);
    return i;
  }
  /** horde owner: a dead Ember's slot is reused: its wounds go with it */
  function clearWounds(id: string): void { for (let i = 0; i < WN; i++) if (wTarget[i] === id) { wFrame[i] = null; wTarget[i] = null; wLodged[i] = 0; } }
  function freeWound(i: number): void { if (i >= 0 && i < WN) wLodged[i] = 0; }
  /** world position and normal of wound i */
  function woundWorld(i: number, outP: THREE.Vector3, outN: THREE.Vector3): void {
    const f = wFrame[i]!;
    outP.set(wPos[i * 3], wPos[i * 3 + 1], wPos[i * 3 + 2]).applyMatrix4(f.matrixWorld);
    f.getWorldQuaternion(q2);
    outN.set(wNrm[i * 3], wNrm[i * 3 + 1], wNrm[i * 3 + 2]).applyQuaternion(q2);
  }
  function updateWounds(dt: number): void {
    for (let i = 0; i < WN; i++) {
      const f = wFrame[i];
      if (!f) continue;
      wAge[i] += dt;
      if (wFade[i] >= 0) { wFade[i] -= dt; if (wFade[i] <= 0) { wFrame[i] = null; wTarget[i] = null; wLodged[i] = 0; continue; } }
      wHot[i] -= dt;
      const floor = wLodged[i] ? 0.55 : 0.12;
      if (wHot[i] <= 0) wHeat[i] = Math.max(floor, wHeat[i] - dt * 0.35);
      if (wHeat[i] < 0.3 && !wLodged[i]) continue;
      f.updateWorldMatrix(true, false);
      // drips run and fall off; spurts of slag every so often while hot
      wDrip[i] -= dt;
      if (wDrip[i] <= 0) {
        wDrip[i] = 0.09 + (1 - wHeat[i]) * 0.2;
        woundWorld(i, v3, v4);
        const r = wSize[i] * 0.4;
        ball(v3.x + rng.range(-r, r) * 0.6, v3.y - r * 0.3, v3.z + rng.range(-r, r) * 0.6, v4.x * 1.5, v4.y * 1.5 - 1, v4.z * 1.5, 0.35, 0.12, C.molten, 2.6 * wHeat[i] + 0.4, 0xff3a08, 0.8, rng.range(0.6, 1.1), 16, 0.5, 0.3);
      }
      wSpurt[i] -= dt;
      if (wSpurt[i] <= 0 && wHeat[i] > 0.5) {
        wSpurt[i] = rng.range(0.5, 1.0);
        woundWorld(i, v3, v4);
        sparks(v3, v4, Math.round(5 + 6 * wHeat[i]), 7 + 5 * wHeat[i], C.molten, 0xff3a08, 0.2, 0.9, 0.45, 18);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------- melee and beam
  function fireLance(from: THREE.Vector3, dir: THREE.Vector3, owner: string, dmg: number, s: number, reach: number): number {
    v1.copy(from).addScaledVector(dir, reach);
    // march so the ground test sees hills
    let f = -1;
    const steps = 12;
    v4.copy(from);
    for (let i = 1; i <= steps && f < 0; i++) {
      v5.copy(from).addScaledVector(dir, (reach * i) / steps);
      const ff = sweep(v4, v5);
      if (ff >= 0) f = ff;
      v4.copy(v5);
    }
    const what: WeaponHitWhat = f >= 0 ? lastWhat : 'nothing';
    const tgt = f >= 0 ? bestTarget : null;
    const end = f >= 0 ? v1.copy(bestInfo.point) : v1;
    const b = beams.find((x) => !x.on) ?? beams[0];
    b.on = true; b.a.copy(from); b.b.copy(end); b.age = 0; b.life = 0.42; b.w = 0.9 * s;
    muzzleFlash('lance', from, dir, s);
    emitFire('lance', owner, from, dir);
    if (f >= 0) {
      const n = v2.copy(bestInfo.normal);
      sparks(end, n, 24, 24, C.goldWhite, C.gold, 0.2 * s, 0.6, 1.1);
      glint(end, 5 * s, C.gold, 4, 0.2);
      ring(end, 4 * s, C.gold, 0.3, 0.8, false, 2.6, n);
      if (what !== 'ground') thud('lance', end, n, what, s, dir);
      else { puff(end.x, end.y + 0.4, end.z, 0, 3, 0, 0.8, 3, C.dust, 1.2, 0.6, 2.4); addScorch(end.x, end.y, end.z, 1.6); }
      emitHit('lance', owner, end, n, what, tgt ? tgt.id : null, dmg * partMul('lance', what), dir, false, 0);
      if (tgt && (what === 'body' || what === 'core')) { addWound(tgt, end, n, WOUND_KINDS.lance!, 1); hitStop(WEAPON_SPECS.lance.hitStop, end); }
      shake(WEAPON_SPECS.lance.shake, end);
    } else emitHit('lance', owner, end, UP, 'nothing', null, 0, dir, false, 0);
    return nextId++;
  }
  function fireRam(at: THREE.Vector3, dir: THREE.Vector3, owner: string, dmg: number, s: number, reach: number): number {
    v1.copy(dir); v1.y = 0; if (v1.lengthSq() < 1e-6) v1.set(0, 0, 1); v1.normalize();
    const gy = deps.groundY(at.x, at.z);
    // dust wedge thrown ahead and to the sides of the blade
    for (let i = 0; i < 34; i++) {
      // half ahead of the blade, half thrown out to the sides and back (it reads round the target)
      const a = i % 2 ? rng.range(-0.8, 0.8) : rng.sign() * rng.range(1.2, 2.4), ca = Math.cos(a), sa = Math.sin(a);
      const dx = v1.x * ca - v1.z * sa, dz = v1.x * sa + v1.z * ca, sp = rng.range(10, 26) * s;
      puff(at.x + dx * 1.5, gy + 0.8, at.z + dz * 1.5, dx * sp, rng.range(2, 6), dz * sp, 1.3 * s, 5.2 * s, i % 3 ? C.dirt : C.dust, 1.9, 0.5, 2.0);
    }
    v3.set(at.x + v1.x * 2, gy, at.z + v1.z * 2);
    ring(v3, 9 * s, 0xe8dcc8, 0.5, 1.6, true, 2);
    chunks(v3, 6, 9, 0.4, 0x4a4038, 1.4, 0.6);
    // contact: the nearest target within reach of the blade front
    v4.copy(at).addScaledVector(v1, reach * 0.5);
    let best: WeaponTarget | null = null, bd = Infinity;
    for (const t of targets()) { if (!t.alive()) continue; const d = t.closest(v4, v5); if (d < bd) { bd = d; best = t; v2.copy(v5); } }
    emitFire('ram', owner, at, v1);
    if (best && bd <= reach * 0.5 + 1) {
      v3.subVectors(at, v2); if (v3.lengthSq() < 1e-6) v3.copy(v1).negate(); v3.normalize();
      sparks(v2, v3, 40, 26, C.white, 0x8fa8c8, 0.24, 0.7, 1.2);
      glint(v2, 6, C.white, 3.5, 0.14);
      ring(v2, 8, C.white, 0.35, 1.4, false, 2.6, v1);
      for (let i = 0; i < 8; i++) puff(v2.x, v2.y, v2.z, v3.x * 6 + rng.range(-3, 3), rng.range(1, 5), v3.z * 6 + rng.range(-3, 3), 1, 3.5, 0x6a6560, 1.4, 0.5, 2.2);
      chunks(v2, 5, 10, 0.4, C.slag, 1.5, 0.7);
      emitHit('ram', owner, v2, v3, 'body', best.id, dmg, v1, false, 0);
      hitStop(WEAPON_SPECS.ram.hitStop, v2);
      shake(WEAPON_SPECS.ram.shake, v2);
    } else {
      emitHit('ram', owner, v4, UP, 'nothing', null, 0, v1, false, 0);
      shake(WEAPON_SPECS.ram.shake * 0.4, at);
    }
    return nextId++;
  }
  function fireCrusher(at: THREE.Vector3, dir: THREE.Vector3, owner: string, dmg: number, s: number, reach: number, hold: number): number {
    let best: WeaponTarget | null = null, bd = Infinity;
    for (const t of targets()) { if (!t.alive()) continue; const d = t.closest(at, v5); if (d < bd) { bd = d; best = t; v2.copy(v5); } }
    emitFire('crusher', owner, at, dir);
    if (best && bd <= reach) {
      const c = clamps.find((x) => !x.on) ?? clamps[0];
      c.on = true; c.frame = best.frame; c.left = hold; c.tick = 0; c.owner = owner;
      best.frame.updateWorldMatrix(true, false);
      c.local.copy(v2).applyMatrix4(m5.copy(best.frame.matrixWorld).invert());
      c.world.copy(v2);
      v3.subVectors(at, v2); if (v3.lengthSq() < 1e-6) v3.copy(dir).negate(); v3.normalize();
      sparks(v2, v3, 30, 20, C.white, 0x8fa8c8, 0.18, 0.6, 1.3);
      glint(v2, 4, C.white, 3, 0.12);
      chunks(v2, 6, 8, 0.4, C.slag, 1.6, 0.8);
      // a plate up high, else flesh (the clamp tears in)
      best.raycast(v4.copy(at).addScaledVector(v3, 2), v5.copy(v2).addScaledVector(v3, -1), hitInfo);
      const what: WeaponHitWhat = hitInfo.part === 'core' ? 'body' : hitInfo.part;
      emitHit('crusher', owner, v2, v3, what, best.id, dmg * partMul('crusher', what), dir, false, 0);
      if (what === 'body') addWound(best, v2, v3, WOUND_KINDS.crusher!, 1);
      hitStop(WEAPON_SPECS.crusher.hitStop, v2);
      shake(WEAPON_SPECS.crusher.shake, v2);
    } else {
      sparks(at, dir, 5, 8, C.white, 0x8fa8c8, 0.1, 0.25, 1.4);
      emitHit('crusher', owner, at, UP, 'nothing', null, 0, dir, false, 0);
    }
    void s;
    return nextId++;
  }

  /** R13 mine: rolls along the ground (slows), arms after 0.5 s, bursts near an Ember or when the fuse runs out */
  function stepMine(p: Proj, dt: number): void {
    p.age += dt; p.prev.copy(p.pos);
    const k = Math.exp(-dt * 0.55);
    p.vel.x *= k; p.vel.z *= k;
    p.pos.x += p.vel.x * dt; p.pos.z += p.vel.z * dt;
    p.pos.y = deps.groundY(p.pos.x, p.pos.z) + 0.9;
    p.dir.set(p.vel.x, 0, p.vel.z); if (p.dir.lengthSq() < 1e-6) p.dir.set(0, 0, 1); p.dir.normalize();
    p.emitAcc += dt;
    if (p.emitAcc >= 0.12 && p.vel.lengthSq() > 4) { p.emitAcc = 0; puff(p.pos.x, p.pos.y - 0.7, p.pos.z, 0, 0.8, 0, 0.4, 1.6, C.dust, 0.8, 0.3, 2.4, 0.02, 0.7); }
    // a blinking cold lamp so the player sees it lying there
    if (Math.floor(p.age * 3) !== Math.floor((p.age - dt) * 3)) glint(v1.set(p.pos.x, p.pos.y + 1.0, p.pos.z), 1.2, C.kitBlue, 3, 0.12);
    p.fuse -= dt;
    let near: WeaponTarget | null = null;
    if (p.age > 0.5) for (const t of targets()) { if (!t.alive() || (t as WeaponTarget & { solid?: boolean }).solid) continue; if (t.closest(p.pos, v2) < 6) { near = t; break; } }
    // a solid (prop, wreck) in the way stops it
    if (sweep(p.prev, p.pos, false) >= 0 && !near) { p.vel.multiplyScalar(-0.2); p.pos.copy(p.prev); }
    if (near || p.fuse <= 0 || p.age >= p.life) {
      impact(p, v3.copy(p.pos), UP, near ? 'body' : 'ground', near);
      kill(p);
    }
  }
  /** R13 melee contact (claws, horns, blades, a kick, the shell): the target nearest `at` within reach is struck:
   *  sparks, chips and slag, a slash ring, a wound, hit-stop. Misses whoosh. No projectile. */
  function fireClaw(at: THREE.Vector3, dir: THREE.Vector3, owner: string, dmg: number, s: number, reach: number, stop?: number): number {
    let best: WeaponTarget | null = null, bd = Infinity;
    for (const t of targets()) { if (!t.alive()) continue; const d = t.closest(at, v5); if (d < bd) { bd = d; best = t; v2.copy(v5); } }
    emitFire('claw', owner, at, dir);
    if (best && bd <= reach) {
      v3.subVectors(at, v2); if (v3.lengthSq() < 1e-6) v3.copy(dir).negate(); v3.normalize();
      best.raycast(v4.copy(v2).addScaledVector(v3, 3), v5.copy(v2).addScaledVector(v3, -2), hitInfo);
      const what: WeaponHitWhat = hitInfo.part === 'core' ? 'core' : hitInfo.part;
      sparks(v2, v3, Math.round(34 * s), 26, C.white, 0x8fa8c8, 0.22 * s, 0.6, 1.4);
      glint(v2, 5 * s, C.white, 3.5, 0.12);
      ring(v2, 6 * s, C.white, 0.3, 1.2, false, 2.6, dir);
      chunks(v2, Math.round(6 * s), 11, 0.42, what === 'plate' ? 0x3a3640 : C.slag, 1.6, 0.8);
      for (let i = 0; i < 6; i++) puff(v2.x, v2.y, v2.z, v3.x * 5 + rng.range(-3, 3), rng.range(1, 4), v3.z * 5 + rng.range(-3, 3), 0.8, 3.2, 0x6a6560, 1.2, 0.5, 2.2);
      // molten slag spurts from flesh (the Ember's own glow)
      if (what !== 'plate') sparks(v2, v3, 14, 12, C.molten, 0x7a2a08, 0.26, 0.9, 0.9, 20);
      emitHit('claw', owner, v2, v3, what, best.id, dmg * partMul('claw', what), dir, false, 0);
      if (what !== 'plate') addWound(best, v2, v3, WOUND_KINDS.claw! * s, 1);
      hitStop(stop ?? WEAPON_SPECS.claw.hitStop, v2);
      shake(WEAPON_SPECS.claw.shake * s, v2);
    } else {
      sparks(at, dir, 4, 10, C.white, 0x8fa8c8, 0.1, 0.25, 1.4);
      for (let i = 0; i < 3; i++) puff(at.x, at.y, at.z, dir.x * 8 + rng.range(-2, 2), rng.range(0, 2), dir.z * 8 + rng.range(-2, 2), 0.5, 2.4, C.dust, 0.6, 0.6, 2.6);
      emitHit('claw', owner, at, UP, 'nothing', null, 0, dir, false, 0);
    }
    return nextId++;
  }

  // ---------------------------------------------------------------------------------------------- the step
  function pushHist(p: Proj): void {
    const w = (p.hh + p.hn) % HN;
    if (p.hn === HN) { p.hh = (p.hh + 1) % HN; p.hn--; }
    p.hist[w * 3] = p.pos.x; p.hist[w * 3 + 1] = p.pos.y; p.hist[w * 3 + 2] = p.pos.z; p.hn++;
  }
  function kill(p: Proj): void { p.on = false; if (p.woundIdx >= 0) freeWound(p.woundIdx); p.woundIdx = -1; }

  function stepProj(p: Proj, dt: number): void {
    const sp = WEAPON_SPECS[p.kind];
    if (p.delay > 0) {
      p.delay -= dt;
      if (p.delay > 0) return;
      // a delayed rocket leaves the rack now
      muzzleFlash('rocket', p.pos, p.dir, p.scale / 1.5);
      emitFire('rocket', p.owner, p.pos, p.dir);
    }
    p.age += dt;
    p.prev.copy(p.pos);
    switch (p.kind) {
      case 'rocket': case 'salvo': {
        let speed = p.vel.length();
        speed = Math.min(sp.maxSpeed, speed + sp.accel * dt);
        p.dir.copy(p.vel).divideScalar(Math.max(1e-3, p.vel.length()));
        if (p.age > 0.18) {
          let turn: number;
          if (p.lock && p.lock.alive()) { p.lock.aimPoint(v1).add(p.lockOff); v1.sub(p.pos).normalize(); turn = 1.6 + 7 * Math.min(1, (p.age - 0.18) / 0.7); }
          else if (p.hasLockPt) { v1.copy(p.lockPt).add(p.lockOff).sub(p.pos).normalize(); turn = 1.6 + 7 * Math.min(1, (p.age - 0.18) / 0.7); }
          else { v1.copy(p.aimDir); turn = 5; }
          p.dir.lerp(v1, Math.min(1, turn * dt)).normalize();
        }
        p.vel.copy(p.dir).multiplyScalar(speed);
        p.vel.y -= 1.5 * dt;
        p.pos.addScaledVector(p.vel, dt);
        // smoke trail: white puffs that hang and widen
        p.emitAcc += dt;
        while (p.emitAcc >= 0.024) {
          p.emitAcc -= 0.024;
          v3.copy(p.pos).addScaledVector(p.dir, -1.3 * p.scale);
          puff(v3.x, v3.y, v3.z, -p.dir.x * 3 + rng.range(-0.6, 0.6), -p.dir.y * 3 + rng.range(-0.3, 0.8), -p.dir.z * 3 + rng.range(-0.6, 0.6), 0.45 * p.scale, 2.6 * p.scale, C.smokeWhite, 2.2, 0.5, 1.4, 0.02, 0.9, 0xb9bcc4);
        }
        v3.copy(p.pos).addScaledVector(p.dir, -1.25 * p.scale);
        ball(v3.x, v3.y, v3.z, -p.dir.x * 8, -p.dir.y * 8, -p.dir.z * 8, 1.1 * p.scale, 0.3, C.goldWhite, 3.5, C.gold, 1.2, 0.06);
        p.histAcc += dt; if (p.histAcc >= 1 / 30) { p.histAcc = 0; pushHist(p); }
        break;
      }
      case 'mine': if (p.bounced) { stepMine(p, dt); return; } // falls through while airborne
      // eslint-disable-next-line no-fallthrough
      case 'rubble':
      case 'mortar': case 'bowcannon': case 'drum': case 'hook': {
        if (p.kind === 'hook' && p.state !== 0) { stepHook(p, dt); return; }
        stepBallistic(p.pos, p.vel, sp.gravity, dt);
        if (p.kind === 'rubble') {
          // a dust trail and bits falling off the block
          p.emitAcc += dt;
          while (p.emitAcc >= 0.06) { p.emitAcc -= 0.06; puff(p.pos.x, p.pos.y, p.pos.z, rng.range(-0.6, 0.6), rng.range(-0.5, 0.4), rng.range(-0.6, 0.6), 0.6, 2.4, C.dust, 1.1, 0.2, 1.6, 0.02, 0.8); if (rng.chance(0.3)) chunks(p.pos, 1, 2, 0.22, 0x4a4038, 0.9, 0.2); }
        }
        p.dir.copy(p.vel).normalize();
        p.emitAcc += dt;
        const every = p.kind === 'bowcannon' ? 0.03 : p.kind === 'mortar' ? 0.045 : 0.07;
        while (p.emitAcc >= every) {
          p.emitAcc -= every;
          if (p.kind === 'bowcannon') puff(p.pos.x, p.pos.y, p.pos.z, rng.range(-0.5, 0.5), rng.range(0, 0.6), rng.range(-0.5, 0.5), 0.8, 3.6, C.smokeGrey, 2.0, 0.4, 1.2, 0.02, 0.85);
          else if (p.kind === 'mortar') puff(p.pos.x, p.pos.y, p.pos.z, rng.range(-0.4, 0.4), rng.range(0, 0.4), rng.range(-0.4, 0.4), 0.4, 1.8, C.smokeGrey, 1.3, 0.3, 1.2, 0.02, 0.7);
          else if (p.kind === 'drum') puff(p.pos.x, p.pos.y, p.pos.z, 0, 0.3, 0, 0.3, 1.2, C.smokeGrey, 0.8, 0.3, 1.5, 0.02, 0.6);
        }
        if (p.kind === 'bowcannon') ball(p.pos.x, p.pos.y, p.pos.z, 0, 0, 0, 2.4, 1.2, C.white, 2.4, C.steel, 0.8, 0.05);
        if (p.kind === 'mortar') ball(p.pos.x, p.pos.y, p.pos.z, 0, 0, 0, 2.2, 1.2, C.white, 1.8, C.steel, 0.6, 0.05);
        p.histAcc += dt; if (p.histAcc >= (p.kind === 'mortar' ? 1 / 12 : 1 / 30)) { p.histAcc = 0; pushHist(p); }
        if (p.kind === 'hook') {
          // out of cable: the line goes slack and reels the harpoon back
          if (p.anchor) readSrc(p.anchor, p.anchorPos);
          if (p.anchorPos.distanceTo(p.pos) > p.reach) { p.state = 2; hookEvent(p, 'missed', p.pos, 'nothing', null); return; }
        }
        if (p.kind === 'drum' && p.bounced) {
          p.fuse -= dt;
          if (p.fuse <= 0) { impact(p, v3.copy(p.pos), UP, 'ground', null); kill(p); return; }
        }
        break;
      }
      case 'drones': stepDrone(p, dt); return;
      default: {
        stepBallistic(p.pos, p.vel, sp.gravity, dt);
        p.dir.copy(p.vel).normalize();
      }
    }
    // hit test along this step
    const f = sweep(p.prev, p.pos);
    if (f >= 0) {
      const what = lastWhat, tgt = bestTarget;
      v3.copy(bestInfo.point); v4.copy(bestInfo.normal);
      if (p.kind === 'mine' && (what === 'ground' || what === 'prop') && !p.bounced) {
        // lands and starts to roll along the ground
        p.bounced = true; p.fuse = 8; p.pos.copy(v3); p.pos.y = deps.groundY(v3.x, v3.z) + 0.9;
        p.vel.y = 0; v1.set(p.vel.x, 0, p.vel.z); const hs = v1.length(); if (hs > 1e-3) p.vel.multiplyScalar(Math.max(14, hs) / hs);
        puff(v3.x, v3.y + 0.3, v3.z, 0, 2, 0, 0.8, 2.8, C.dust, 1.0, 0.5, 2.5);
        ring(v3, 3, 0xd8d0c4, 0.3, 0.6, true, 1.4);
        return;
      }
      if (p.kind === 'drum' && what === 'ground' && !p.bounced) {
        // bounce once, then burst
        p.bounced = true; p.fuse = 0.42;
        p.pos.copy(v3); p.pos.y += 0.6;
        p.vel.y = Math.abs(p.vel.y) * 0.42; p.vel.x *= 0.55; p.vel.z *= 0.55;
        puff(v3.x, v3.y + 0.3, v3.z, 0, 2, 0, 0.8, 2.8, C.dust, 1.0, 0.5, 2.5);
        chunks(v3, 2, 5, 0.25, 0x4a4038, 1, 0.5);
        ring(v3, 3, 0xd8d0c4, 0.3, 0.6, true, 1.4);
        return;
      }
      if (p.kind === 'hook') { lodge(p, tgt, v3, v4, what); return; }
      impact(p, v3, v4, what, tgt);
      kill(p);
      return;
    }
    if (p.age >= p.life) { if (p.kind === 'hook') { p.state = 2; hookEvent(p, 'missed', p.pos, 'nothing', null); } else kill(p); }
  }

  function hookEvent(p: Proj, state: PlayEvents['weapon.hook']['state'], at: THREE.Vector3, what: WeaponHitWhat, target: string | null): void {
    hookEv.owner = p.owner; hookEv.id = p.id; hookEv.state = state; hookEv.at.copy(at); hookEv.what = what; hookEv.target = target;
    deps.events?.emit('weapon.hook', hookEv);
  }
  function lodge(p: Proj, tgt: WeaponTarget | null, at0: THREE.Vector3, n0: THREE.Vector3, what: WeaponHitWhat): void {
    const at = lgAt.copy(at0), n = lgN.copy(n0);
    p.state = 1; p.lodgeTarget = tgt ? tgt.id : null; p.lodgeWhat = what;
    p.dir.copy(p.vel).normalize();
    // bury the head about 0.9 m
    p.pos.copy(at).addScaledVector(p.dir, 0.9);
    if (tgt) {
      const f = tgt.frame;
      f.updateWorldMatrix(true, false);
      m5.copy(f.matrixWorld).invert();
      p.lodgeFrame = f; p.lodgeLocal.copy(p.pos).applyMatrix4(m5);
      f.getWorldQuaternion(q2); q2.invert();
      p.lodgeDirLocal.copy(p.dir).applyQuaternion(q2);
      if (what === 'body' || what === 'core') p.woundIdx = addWound(tgt, at, n, WOUND_KINDS.hook!, 1, true);
      sparks(at, n, 22, 18, C.white, 0x8fa8c8, 0.16, 0.5, 1.1);
      chunks(at, 4, 7, 0.3, C.slag, 1.4, 0.7);
    } else {
      p.lodgeFrame = null; p.lodgeLocal.copy(p.pos); p.lodgeDirLocal.copy(p.dir);
      puff(at.x, at.y + 0.4, at.z, 0, 2.5, 0, 0.8, 3, C.dust, 1.2, 0.6, 2.4);
      chunks(at, 4, 6, 0.3, 0x4a4038, 1.2, 0.6);
    }
    glint(at, 3, C.white, 3, 0.1);
    emitHit('hook', p.owner, at, n, what, p.lodgeTarget, p.damage * partMul('hook', what), p.dir, false, 0);
    if (tgt) hitStop(WEAPON_SPECS.hook.hitStop, at);
    shake(WEAPON_SPECS.hook.shake, at);
    hookEvent(p, 'lodged', at, what, p.lodgeTarget);
  }
  function stepHook(p: Proj, dt: number): void {
    if (p.anchor) readSrc(p.anchor, p.anchorPos);
    if (p.state === 1) {
      if (p.lodgeFrame) {
        p.lodgeFrame.updateWorldMatrix(true, false);
        p.pos.copy(p.lodgeLocal).applyMatrix4(p.lodgeFrame.matrixWorld);
        p.lodgeFrame.getWorldQuaternion(q2);
        p.dir.copy(p.lodgeDirLocal).applyQuaternion(q2);
        // slag runs down the cable toward the owner, some of it drips off
        if (p.lodgeWhat === 'body' || p.lodgeWhat === 'core') {
          p.emitAcc += dt;
          v1.subVectors(p.anchorPos, p.pos); const L = v1.length(); v1.divideScalar(Math.max(1e-3, L));
          while (p.emitAcc >= 0.07) {
            p.emitAcc -= 0.07;
            const sp = rng.range(3, 6), life = Math.min(2.2, (L * rng.range(0.25, 0.7)) / sp);
            v3.copy(p.pos).addScaledVector(p.dir, -1.6);
            ball(v3.x, v3.y, v3.z, v1.x * sp, v1.y * sp, v1.z * sp, 0.5, 0.3, C.molten, 2.8, 0xff3a08, 1.0, life, 0, 0, 0.3);
            if (rng.chance(0.35)) { const f = rng.range(0.05, 0.5) * L; ball(v3.x + v1.x * f, v3.y + v1.y * f, v3.z + v1.z * f, 0, -1, 0, 0.26, 0.1, C.molten, 2.4, 0xff3a08, 0.6, 0.7, 18, 0, 0.3); }
          }
          if (p.woundIdx >= 0) { wHeat[p.woundIdx] = Math.max(wHeat[p.woundIdx], 0.6); }
        }
      }
      if (p.anchorPos.distanceTo(p.pos) > p.reach * 1.25) { snap(p); }
      return;
    }
    // retract: reel back to the anchor
    v1.subVectors(p.anchorPos, p.pos); const L = v1.length();
    if (L < 2.5) { hookEvent(p, 'released', p.pos, 'nothing', null); kill(p); return; }
    p.dir.copy(v1).divideScalar(L).negate();
    p.pos.addScaledVector(v1, Math.min(1, (70 * dt) / L));
  }
  function snap(p: Proj): void {
    sparks(p.pos, UP, 24, 20, C.white, 0x8fa8c8, 0.16, 0.6, 1.6);
    v1.lerpVectors(p.pos, p.anchorPos, 0.5);
    sparks(v1, UP, 14, 16, C.white, 0x8fa8c8, 0.14, 0.5, 2);
    hookEvent(p, 'snapped', p.pos, p.lodgeWhat, p.lodgeTarget);
    shake(0.3, p.pos);
    kill(p);
  }
  function stepDrone(p: Proj, dt: number): void {
    p.phaseT += dt;
    if (p.phaseT < 0) return;
    if (p.anchor) readSrc(p.anchor, p.home);
    const want = v1;
    if (p.phase === 0) { want.copy(p.goal); want.y += 4; }
    else if (p.phase === 1) { p.orbitA += dt * 2.6; want.set(p.goal.x + Math.cos(p.orbitA) * 4.5, p.goal.y + 3 + Math.sin(p.orbitA * 2) * 0.8, p.goal.z + Math.sin(p.orbitA) * 4.5); }
    else { want.copy(p.home); want.y += 1.5; }
    v2.subVectors(want, p.pos);
    const d = v2.length();
    const maxS = WEAPON_SPECS.drones.speed * (p.phase === 1 ? 0.6 : 1);
    v2.multiplyScalar(Math.min(maxS, d * 2.2) / Math.max(1e-3, d));
    p.vel.lerp(v2, 1 - Math.exp(-dt * 4));
    p.pos.addScaledVector(p.vel, dt);
    p.dir.copy(p.vel).normalize();
    if (p.phase === 0 && d < 3) { p.phase = 1; p.phaseT = 0; droneEv.owner = p.owner; droneEv.state = 'arrive'; droneEv.at.copy(p.goal); deps.events?.emit('weapon.drones', droneEv); }
    else if (p.phase === 1) { if (rng.chance(dt * 6)) glint(p.pos, 1.2, C.gold, 2.5, 0.3); if (p.phaseT > 1.8) { p.phase = 2; p.phaseT = 0; } }
    else if (p.phase === 2 && d < 2.5) { droneEv.owner = p.owner; droneEv.state = 'home'; droneEv.at.copy(p.home); deps.events?.emit('weapon.drones', droneEv); kill(p); }
    if (rng.chance(dt * 10)) ball(p.pos.x, p.pos.y - 0.2, p.pos.z, 0, -1, 0, 0.5, 0.2, C.gold, 2, C.gold, 0.6, 0.25);
    if (p.age > p.life) kill(p);
    p.age += dt;
  }

  function step(dt: number): void {
    simT += dt;
    M.woundTime.value = simT;
    for (let i = 0; i < pool.length; i++) { const p = pool[i]; if (p.on) stepProj(p, dt); }
    // fireballs: rise, slow, swell
    for (let i = 0; i < fbN; i++) {
      fbAge[i] += dt;
      if (fbAge[i] >= fbLife[i]) { killFireball(i); i--; continue; }
      if (fbAge[i] < 0) continue;
      const t = fbAge[i] / fbLife[i], d = Math.exp(-2.6 * dt);
      fbVel[i * 3] *= d; fbVel[i * 3 + 2] *= d; fbVel[i * 3 + 1] = fbVel[i * 3 + 1] * d + (3 + 12 * t) * dt;
      fbPos[i * 3] += fbVel[i * 3] * dt; fbPos[i * 3 + 1] += fbVel[i * 3 + 1] * dt; fbPos[i * 3 + 2] += fbVel[i * 3 + 2] * dt;
    }
    for (let i = 0; i < dcN; i++) dcAge[i] += dt;
    updateWounds(dt);
    for (const c of clamps) {
      if (!c.on) continue;
      c.left -= dt; c.tick -= dt;
      if (c.frame) { c.frame.updateWorldMatrix(true, false); c.world.copy(c.local).applyMatrix4(c.frame.matrixWorld); }
      if (c.tick <= 0) {
        c.tick = 0.07;
        v1.set(rng.range(-1, 1), rng.range(0, 1), rng.range(-1, 1));
        sparks(c.world, v1, 6, 14, C.white, 0x8fa8c8, 0.14, 0.4, 0.9);
        if (rng.chance(0.4)) chunks(c.world, 1, 5, 0.25, C.slag, 1.0, 0.7);
        if (rng.chance(0.3)) glint(c.world, 2, C.white, 2.4, 0.06);
      }
      if (c.left <= 0) c.on = false;
    }
    for (const b of beams) { if (b.on) { b.age += dt; if (b.age >= b.life) b.on = false; } }
    glow.update(dt); puffs.update(dt); rings.update(dt); debris.update(dt);
  }

  let acc = 0;
  function update(dt: number): void {
    blastLoad *= Math.exp(-dt * 3);
    if (!(dt > 0)) return;
    acc += dt;
    let n = 0;
    while (acc >= W_STEP - 1e-9 && n < 8) { acc -= W_STEP; step(W_STEP); n++; }
    if (n === 8) acc = 0;
    dirty = true;
  }

  // ---------------------------------------------------------------------------------------------- upload
  let dirty = true;
  const stats: WeaponStats = { projectiles: 0, perKind: kindCount, fireballs: 0, wounds: 0, decals: 0, glow: 0, puffs: 0, rings: 0, debris: 0, hooks: 0, drawCalls: 0, triangles: 0 };
  function strip(n: number): void { if (n >= 2) ribbons.strip(ribPts, n, ribW, ribC); }
  function prepare(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    glow.write(camera); puffs.write(camera); rings.write(camera); debris.write();
    ribbons.begin(camera);
    let nt = 0, nr = 0, ns = 0, nd = 0, nh = 0, ndr = 0, nc = 0, nsh = 0;
    for (const k in kindCount) kindCount[k] = 0;
    let live = 0, hooks = 0;
    const DA = M.decalAttr.array as Float32Array;
    // decals first (scorch), shadows appended after
    for (let i = 0; i < dcN; i++) {
      const t = dcAge[i] / DC_LIFE;
      const a = t > 0.8 ? 1 - (t - 0.8) / 0.2 : 1;
      if (a <= 0) continue;
      q1.setFromAxisAngle(UP, dcRot[i]);
      m4.compose(v1.set(dcPos[i * 3], dcPos[i * 3 + 1], dcPos[i * 3 + 2]), q1, s3.set(dcSize[i], 1, dcSize[i]));
      M.decal.setMatrixAt(nsh, m4);
      DA[nsh * 4] = a; DA[nsh * 4 + 1] = dcSeed[i]; DA[nsh * 4 + 2] = 0; DA[nsh * 4 + 3] = Math.max(0, 1 - dcAge[i] / 2.5);
      nsh++;
    }
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.on) continue;
      live++; kindCount[p.kind] = (kindCount[p.kind] ?? 0) + 1;
      if (p.delay > 0) continue;
      const k = p.kind;
      const tr = TRACER_RGB[k];
      if (tr) {
        if (nt >= CAP.tracer) continue;
        const len = tr[4] * p.scale, w = tr[3] * p.scale;
        const trav = p.pos.distanceTo(p.prev);
        const L = Math.min(len, Math.max(1.5, p.age * WEAPON_SPECS[k].speed));
        q1.setFromUnitVectors(ZP, p.dir);
        v1.copy(p.pos).addScaledVector(p.dir, -L * 0.5);
        m4.compose(v1, q1, s3.set(w, w, L));
        M.tracer.setMatrixAt(nt, m4);
        col.setRGB(tr[0], tr[1], tr[2]);
        M.tracer.setColorAt(nt, col);
        nt++;
        void trav;
        continue;
      }
      q1.setFromUnitVectors(ZP, p.dir);
      if (k === 'rocket') {
        if (nr >= CAP.rocket) continue;
        q2.setFromAxisAngle(ZP, p.age * p.spin); q1.multiply(q2);
        m4.compose(p.pos, q1, s3.setScalar(p.scale));
        M.rocket.setMatrixAt(nr++, m4);
        // bright hot streak just behind the head
        let n = 0;
        ribPts[0] = p.pos.x - p.dir.x * 1.2 * p.scale; ribPts[1] = p.pos.y - p.dir.y * 1.2 * p.scale; ribPts[2] = p.pos.z - p.dir.z * 1.2 * p.scale;
        ribW[0] = 0.7 * p.scale; ribC[0] = 3.2; ribC[1] = 3.0; ribC[2] = 2.4; ribC[3] = 1; n = 1;
        for (let j = p.hn - 1; j >= 0 && n < 8; j--) {
          const s = (p.hh + j) % HN, f = n / 8;
          ribPts[n * 3] = p.hist[s * 3]; ribPts[n * 3 + 1] = p.hist[s * 3 + 1]; ribPts[n * 3 + 2] = p.hist[s * 3 + 2];
          ribW[n] = 0.7 * p.scale * (1 - f); ribC[n * 4] = 2.6 * (1 - f); ribC[n * 4 + 1] = 2.5 * (1 - f); ribC[n * 4 + 2] = 2.3 * (1 - f); ribC[n * 4 + 3] = 1; n++;
        }
        strip(n);
      } else if (k === 'mortar' || k === 'bowcannon') {
        if (ns >= CAP.shell) continue;
        const sc = k === 'mortar' ? 3.0 * p.scale : 3.6 * p.scale;
        if (k === 'mortar') { q2.setFromAxisAngle(ZP, p.age * p.spin); q1.multiply(q2); }
        m4.compose(p.pos, q1, s3.set(sc, sc, sc * (k === 'bowcannon' ? 1.15 : 1)));
        M.shell.setMatrixAt(ns, m4);
        M.shell.setColorAt(ns, col.set(k === 'mortar' ? 0x7a8068 : 0x9aa0a8));
        ns++;
        // a long pale trail (grey-white) behind the shell
        let n = 0;
        const maxN = k === 'mortar' ? 22 : 14, wid = k === 'mortar' ? 0.55 : 1.3, kk = k === 'mortar' ? 0.7 : 1.6;
        ribPts[0] = p.pos.x; ribPts[1] = p.pos.y; ribPts[2] = p.pos.z; ribW[0] = wid; ribC[0] = kk; ribC[1] = kk; ribC[2] = kk * 1.08; ribC[3] = 1; n = 1;
        for (let j = p.hn - 1; j >= 0 && n < maxN; j--) {
          const s = (p.hh + j) % HN, f = n / maxN;
          ribPts[n * 3] = p.hist[s * 3]; ribPts[n * 3 + 1] = p.hist[s * 3 + 1]; ribPts[n * 3 + 2] = p.hist[s * 3 + 2];
          ribW[n] = wid * (1 - f * 0.6); ribC[n * 4] = kk * (1 - f); ribC[n * 4 + 1] = kk * (1 - f); ribC[n * 4 + 2] = kk * 1.08 * (1 - f); ribC[n * 4 + 3] = 1; n++;
        }
        strip(n);
        if (k === 'mortar') nsh = shadow(p, nsh, 2.2 * p.scale);
      } else if (k === 'drum' || k === 'mine' || k === 'rubble') {
        if (nd >= CAP.drum) continue;
        if (k === 'mine' && p.bounced) { q1.setFromUnitVectors(ZP, p.dir); q2.setFromAxisAngle(XP, -p.age * 4); q1.multiply(q2); q2.setFromAxisAngle(YP, Math.PI / 2); q1.multiply(q2); }
        else q1.setFromAxisAngle(p.spinAx, p.age * p.spin);
        if (k === 'rubble') m4.compose(p.pos, q1, s3.set(3.0, 2.2, 3.6)); else
        m4.compose(p.pos, q1, s3.setScalar((k === 'mine' ? 2.0 : 1.8) * p.scale));
        M.drum.setMatrixAt(nd++, m4);
        nsh = shadow(p, nsh, 1.8 * p.scale);
      } else if (k === 'hook') {
        hooks++;
        if (nh >= CAP.harpoon) continue;
        m4.compose(p.pos, q1, s3.setScalar(1.6 * p.scale));
        M.harpoon.setMatrixAt(nh++, m4);
        // the cable: harpoon eye to the owner, a taut line
        v1.copy(p.pos).addScaledVector(p.dir, -2.0 * p.scale);
        v2.subVectors(p.anchorPos, v1);
        const L = v2.length();
        if (L > 0.3 && nc < CAP.cable) {
          q2.setFromUnitVectors(ZP, v2.divideScalar(L));
          v3.copy(v1).addScaledVector(v2, L * 0.5);
          m4.compose(v3, q2, s3.set(0.2, 0.2, L));
          M.cable.setMatrixAt(nc++, m4);
          // a thin cold glint along it so it reads from 80 m (taut: bright; reeling: dim)
          const kk = p.state === 1 ? 0.9 : 0.5;
          ribPts[0] = v1.x; ribPts[1] = v1.y; ribPts[2] = v1.z; ribPts[3] = p.anchorPos.x; ribPts[4] = p.anchorPos.y; ribPts[5] = p.anchorPos.z;
          ribW[0] = ribW[1] = 0.5; for (let j = 0; j < 2; j++) { ribC[j * 4] = kk * 1.1; ribC[j * 4 + 1] = kk * 1.2; ribC[j * 4 + 2] = kk * 1.35; ribC[j * 4 + 3] = 1; }
          strip(2);
        }
      } else if (k === 'drones') {
        if (ndr >= CAP.drone || p.phaseT < 0 && p.phase === 0) continue;
        q2.setFromAxisAngle(UP, Math.atan2(p.dir.x, p.dir.z));
        m4.compose(p.pos, q2, s3.setScalar(2));
        M.drone.setMatrixAt(ndr++, m4);
      }
    }
    // wounds
    const WA = M.woundAttr.array as Float32Array;
    let nw = 0;
    for (let i = 0; i < WN; i++) {
      const f = wFrame[i];
      if (!f) continue;
      f.updateWorldMatrix(true, false);
      q1.set(wQuat[i * 4], wQuat[i * 4 + 1], wQuat[i * 4 + 2], wQuat[i * 4 + 3]);
      const grow = Math.min(1, wAge[i] / 0.25);
      const fade = wFade[i] >= 0 ? wFade[i] / 1.5 : 1;
      const sz = wSize[i] * (0.4 + 0.6 * grow) * fade;
      m4.compose(v1.set(wPos[i * 3], wPos[i * 3 + 1], wPos[i * 3 + 2]), q1, s3.setScalar(Math.max(0.01, sz)));
      m5.multiplyMatrices(f.matrixWorld, m4);
      M.wound.setMatrixAt(nw, m5);
      WA[nw * 4] = wHeat[i] * fade; WA[nw * 4 + 1] = wSeed[i]; WA[nw * 4 + 2] = wSeed[i]; WA[nw * 4 + 3] = 1;
      nw++;
    }
    // fireballs
    const FA = M.fbAttr.array as Float32Array;
    let nf = 0;
    for (let i = 0; i < fbN; i++) {
      if (fbAge[i] < 0) continue;
      const t = fbAge[i] / fbLife[i];
      const g = 1 - Math.pow(1 - Math.min(1, t / 0.14), 3);
      const sz = fbS0[i] * (0.25 + 0.75 * g) + (fbS1[i] - fbS0[i]) * t;
      q1.setFromAxisAngle(v1.set(fbSeed[i] - 0.5, 1, 0.3).normalize(), fbSeed[i] * 6 + t * 0.8);
      m4.compose(v2.set(fbPos[i * 3], fbPos[i * 3 + 1], fbPos[i * 3 + 2]), q1, s3.setScalar(sz));
      M.fireball.setMatrixAt(nf, m4);
      FA[nf * 4] = t; FA[nf * 4 + 1] = fbSeed[i]; FA[nf * 4 + 2] = fbHeat[i]; FA[nf * 4 + 3] = 0;
      nf++;
    }
    // lance beams: gold core, white heart
    for (const b of beams) {
      if (!b.on) continue;
      const t = b.age / b.life, k = (1 - t) * (1 - t);
      const n = 8;
      for (let j = 0; j < n; j++) {
        const f = j / (n - 1);
        v1.lerpVectors(b.a, b.b, f);
        ribPts[j * 3] = v1.x; ribPts[j * 3 + 1] = v1.y; ribPts[j * 3 + 2] = v1.z;
        ribW[j] = b.w * (1.2 - 0.5 * t) * (0.8 + 0.2 * Math.sin(f * 30 + b.age * 60));
        ribC[j * 4] = 4.2 * k; ribC[j * 4 + 1] = 3.2 * k; ribC[j * 4 + 2] = 0.9 * k; ribC[j * 4 + 3] = 1;
      }
      strip(n);
    }
    ribbons.end();
    const setN = (m: THREE.InstancedMesh, n: number): void => { m.count = n; m.instanceMatrix.needsUpdate = n > 0; if (m.instanceColor && n > 0) m.instanceColor.needsUpdate = true; };
    setN(M.tracer, nt); setN(M.rocket, nr); setN(M.shell, ns); setN(M.drum, nd); setN(M.harpoon, nh); setN(M.drone, ndr); setN(M.cable, nc);
    setN(M.wound, nw); M.woundAttr.needsUpdate = nw > 0;
    setN(M.fireball, nf); M.fbAttr.needsUpdate = nf > 0;
    setN(M.decal, nsh); M.decalAttr.needsUpdate = nsh > 0;
    // stats
    stats.projectiles = live; stats.fireballs = nf; stats.wounds = nw; stats.decals = nsh; stats.hooks = hooks;
    stats.glow = glow.count; stats.puffs = puffs.count; stats.rings = rings.live; stats.debris = debris.count;
    let calls = 0, tris = 0;
    for (const m of M.all) if (m.count > 0) { calls++; tris += m.count * (TRIS.get(m) ?? 0); }
    if (glow.count) { calls++; tris += glow.count * 2; }
    if (puffs.count) { calls++; tris += puffs.count * 2; }
    if (rings.live) { calls++; tris += rings.live * 2; }
    if (debris.count) { calls++; tris += debris.count * 20; }
    const rib = (ribbons.mesh.geometry as THREE.BufferGeometry).drawRange.count;
    if (rib > 0) { calls++; tris += rib / 3; }
    stats.drawCalls = calls; stats.triangles = Math.round(tris);
    dirty = false;
  }
  function shadow(p: Proj, n: number, size: number): number {
    if (n >= CAP.decal) return n;
    const gy = deps.groundY(p.pos.x, p.pos.z), h = Math.max(0, p.pos.y - gy);
    const a = Math.max(0, 1 - h / 90);
    if (a <= 0) return n;
    const sz = size * (1 + h / 25);
    m4.compose(v1.set(p.pos.x, gy + 0.07, p.pos.z), q1.identity(), s3.set(sz, 1, sz));
    M.decal.setMatrixAt(n, m4);
    const DA = M.decalAttr.array as Float32Array;
    DA[n * 4] = a; DA[n * 4 + 1] = 0; DA[n * 4 + 2] = 1; DA[n * 4 + 3] = 0;
    return n + 1;
  }

  // auto upload right before the scene renders (chained, once per frame)
  const prevBefore = scene.onBeforeRender;
  let lastFrame = -1;
  if (deps.autoPrepare !== false) {
    scene.onBeforeRender = function (renderer, sc, camera, ...rest) {
      (prevBefore as (...a: unknown[]) => void).call(this, renderer, sc, camera, ...rest);
      const f = renderer.info.render.frame;
      if (f !== lastFrame || dirty) { lastFrame = f; prepare(camera); }
    };
  }

  // ---------------------------------------------------------------------------------------------- hooks api
  function findHook(id: number): Proj | null { for (const p of pool) if (p.on && p.kind === 'hook' && p.id === id) return p; return null; }

  const api: Weapons = {
    fire,
    release(id, snapIt = false) {
      const p = findHook(id);
      if (!p) return;
      if (snapIt && p.state === 1) { snap(p); return; }
      if (p.woundIdx >= 0) freeWound(p.woundIdx);
      p.woundIdx = -1; p.state = 2; p.lodgeFrame = null;
    },
    hookInfo(id, out = hookOut) {
      const p = findHook(id);
      if (!p) return null;
      if (p.anchor) readSrc(p.anchor, p.anchorPos);
      out.state = p.state === 0 ? 'flying' : p.state === 1 ? 'lodged' : 'retract';
      out.point.copy(p.pos); out.anchor.copy(p.anchorPos); out.length = p.pos.distanceTo(p.anchorPos);
      out.target = p.lodgeTarget; out.what = p.lodgeWhat;
      return out;
    },
    update,
    clearWounds,
    prepare,
    reset() {
      for (const p of pool) p.on = false;
      fbN = 0; dcN = 0; dcNext = 0;
      for (let i = 0; i < WN; i++) { wFrame[i] = null; wTarget[i] = null; wLodged[i] = 0; }
      for (const c of clamps) c.on = false;
      for (const b of beams) b.on = false;
      glow.clear(); puffs.clear(); rings.clear(); debris.clear();
      acc = 0; simT = 0; dirty = true;
    },
    dispose() {
      if (deps.autoPrepare !== false) scene.onBeforeRender = prevBefore;
      for (const m of meshes) {
        m.removeFromParent();
        const mm = m as THREE.Mesh;
        mm.geometry?.dispose();
        const mat = mm.material as THREE.Material;
        if (mat && (mat as THREE.ShaderMaterial).isShaderMaterial) mat.dispose();
      }
    },
    stats,
    meshes,
  };
  return api;
}
