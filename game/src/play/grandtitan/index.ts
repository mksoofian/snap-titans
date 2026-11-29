/**
 * GRAND TITAN: the teen cast's combined standing giant (Kitsune head + torso, Ladon crane arm + dragon head,
 * Aspidochelone shield arm, Behemoth legs, Phoenix wing blades). Self-contained: three.js only, no game imports.
 *
 * Model: `assets/play/teen/grand-titan.glb` + `grand-titan.model.json` (cast.ts GRAND_TITAN_URL), made by
 * tools/blender/grand_titan.py. 26 m tall, faces +z, +x its own left, soles at y = 0; one mesh per group in root
 * space; the json gives each group's parent and pivot. Here the groups are merged into ONE SkinnedMesh (one draw call)
 * with one bone per group at its pivot (identity at rest = the model as authored).
 *
 * USE
 *   const titan = new GrandTitan({ url: GRAND_TITAN_URL });  scene.add(titan.group);
 *   await titan.ready;                       // true = loaded, false = missing / broken (never rejects)
 *   every frame: titan.update(dt)            // own locomotion: setMove() / heading
 *            or: titan.update(dt, at, yaw, move)   // driven: follow an outside pose (the game hook, below)
 *
 * MOVEMENT     setMove(vx, vz)   wanted ground velocity, world m/s (clamped to WALK.speed); it turns toward it
 *              heading           radians, 0 = facing +z (read / write);  position = group.position
 *              aimAt(p | null)   head (and a little torso) track the point; the ranged move fires at it
 * ACTIONS      play('punch' | 'bash' | 'slash' | 'ranged' | 'finisher') -> false when busy / cooling down
 *              guard(on)         SHIELD GUARD hold (blends in 0.28 s); guarding is true once it is up
 *              damageScale(from) multiplier for a hit coming from a world point: GUARD_BLOCK (0.15) when the guard is up
 *                                and the point is within GUARD_ARC (75 deg) of the facing, else 1
 *              busy, action, actionT, cooldowns
 * EVENTS       on(type, cb) -> unsubscribe.  type:
 *              'footfall'  { foot: 'L' | 'R', at }                 every heavy step (dust, shake, sound)
 *              'hit'       { move, at, radius, power, stagger, shape, dir }   the hit moment of a move (punch, bash,
 *                          slash ring, finisher quake). The game decides what is in reach and the damage.
 *              'fire'      { move, from, to, dir, power }           each dragon bolt (ranged): spawn the projectile
 *              'action'    { move, phase: 'start' | 'end' }
 *              'guard'     { on }
 * TIMINGS      moves.ts MOVES (dur, hits[t], keys). punch 1.5 s hit 0.62 | bash 1.3 s hit 0.55 | slash 1.9 s hit 1.0
 *              (ring 17 m) | ranged 1.7 s bolts 0.72 / 0.9 / 1.08 | finisher 3.4 s quake 2.25 (24 m).
 * SOCKETS      point(name, out) world position: eyes, dragonMouth, claw, shieldFace, wingTipL, wingTipR, soleL, soleR,
 *              head, chest, root
 *
 * GAME HOOK (game/titan.ts GrandTitanLike, matched structurally):  present, root (= group), ready,
 *   transform(k, at, yaw)  frozen cutscene, k 0..1: hidden below k 0.45, appears folded and crouched under the flash,
 *                          rises 0.5..0.85, hero pose (crane fist up, shield out, wings spread) by k = 1
 *   begin(at, yaw)         live at that pose, eases from the hero pose to idle
 *   update(dt, at, yaw, move)  per tick, following the outside pose (move 0..1 = walk amount; the stride comes from
 *                          how far `at` moved)
 *   end()                  hidden, actions cleared
 * Ground: flat at group.position.y (the feet do not follow terrain).
 *
 * R21 (Grand Titan fighting, 30 Nov): athletic movement and hand-to-hand moves.
 *   setMove(vx, vz, cap?, accel?)  wanted velocity (cap default WALK.speed 15 m/s run, accel 52 m/s^2: full speed in
 *                          about 0.3 s); the giant turns at WALK.turn (720 deg/s) toward the stick, or toward
 *   setFace(yaw | null)    a held facing (strafe while facing the monster); walk -> run blend with arm drive and lean
 *   dash(vx, vz, hold)     set the velocity at once and keep it `hold` s (side-step dash, lunges), then it eases back
 *   setAir(h, vy, flying, lean, bank)  per tick from the game: height over the ground (the game owns group.position.y),
 *                          vertical speed, flight on (the wing blades swing up into a rotor over the head and spin),
 *                          body lean / bank in degrees
 *   setStance(name|null)   weapon stance blended over idle / walk / run (moves.ts STANCES)
 *   setRotor(on)           ROTOR BLADES: both wings leave the back and spin as a disc on the right forearm
 *   throwWing(pos|null, spin) / throwShield(pos|null, spin)   the rotor disc / the shield flying free (world pos)
 *   extra                  channels the game adds this tick (charge glow etc.)
 *   play(name, force)      force: cancel the current move first (combos);  cancel()
 * Sockets added: 'front' (11 m ahead of the move's facing at 12 m), 'kneeL' / 'kneeR', 'rotor' (the disc's hub).
 */
import * as THREE from 'three';
import { teenHas } from '../optional';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CelUniforms } from '../../gfx/materials';
import { ModelMaterial } from '../../gfx/modelMaterial';
import { FLY_POSE, FOLD_POSE, GUARD_ARC, GUARD_BLOCK, GUARD_IN, GUARD_OUT, GUARD_POSE, HERO_POSE, JUMP_POSE, MOVES, STANCES, type Ch, type HitShape, type Key, type MoveName, type StanceName } from './moves';

export { MOVES, GUARD_POSE, HERO_POSE, STANCES, type MoveName, type StanceName } from './moves';

/** moves that turn the whole giant ('spin' channel): the facing is restored at their end */
const SPIN_MOVES = new Set<MoveName>((Object.keys(MOVES) as MoveName[]).filter((n) => MOVES[n].keys.some(([, k]) => 'spin' in k)));

const DEG = Math.PI / 180;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

/** walk numbers */
export const WALK = {
  /** m/s top speed (R21: a run; was 5.5 walking) */ speed: 15,
  /** m/s^2 (R21: full speed in about 0.3 s; was 3.5) */ accel: 52,
  /** deg/s turn rate (R21: a half turn in 0.25 s; was 55) */ turn: 720,
  /** m/s the walk gait is tuned for; above it the run gait blends in (R21) */ walkSpeed: 5.5,
  /** m: the foot's travel relative to the hips per step at full stride */ stride: 7.0,
  /** fraction of a cycle each foot is down (> 0.5 = double support: heavy) */ stance: 0.62,
  /** m the swinging foot lifts */ lift: 2.0,
  /** m the hips sit lower when walking (bent knees) */ sit: 0.9,
  /** m the hips bob */ bob: 0.35,
  /** m the hips sway over the planted foot */ sway: 0.45,
  // R21 run gait (at WALK.speed): shorter ground contact (both feet off for a moment), higher knees, lower hips, lean
  runStride: 7.5, runStance: 0.42, runLift: 3.4, runSit: 1.5, runBob: 0.7, /** deg forward lean */ runLean: 9,
};

interface GroupJson { parent: string | null; pivot: [number, number, number]; bbox_min: number[]; bbox_max: number[] }
interface ModelJson { groups: Record<string, GroupJson>; sockets?: Record<string, [number, number, number]>; height_m?: number }

export type TitanEvent =
  | { type: 'footfall'; foot: 'L' | 'R'; at: THREE.Vector3 }
  | { type: 'hit'; move: MoveName; at: THREE.Vector3; radius: number; power: number; stagger: number; shape: HitShape; dir: THREE.Vector3; tag?: string }
  | { type: 'fire'; move: MoveName; from: THREE.Vector3; to: THREE.Vector3; dir: THREE.Vector3; power: number }
  | { type: 'action'; move: MoveName; phase: 'start' | 'end' }
  | { type: 'guard'; on: boolean };
type Ev<T extends TitanEvent['type']> = Extract<TitanEvent, { type: T }>;

export interface GrandTitanOptions {
  /** the GLB (the json is the same name with .model.json) */ url: string;
  /** the game's shared cel uniforms (glow / power / rim); a private set is made when missing */ cel?: CelUniforms;
  /** start hidden (the game hook shows it in the cutscene) */ hidden?: boolean;
}

/** socket name -> the group it rides on */
const SOCKET_GROUP: Record<string, string> = {
  eyes: 'head', dragonMouth: 'dragon', claw: 'handR', shieldFace: 'shield', wingTipL: 'wingL', wingTipR: 'wingR',
  soleL: 'footL', soleR: 'footR',
};

function defaultCel(): CelUniforms {
  return { glow: { value: 1 }, powerY: { value: -1e4 }, powerOn: { value: 0 }, powerColor: { value: new THREE.Color('#5fe8ff') },
    rim: { value: 0.5 }, rimColor: { value: new THREE.Color('#ffffff') } };
}

function samplePose(keys: Key[], t: number, out: Ch, w = 1): void {
  if (!keys.length || w <= 0) return;
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const [t0, a] = keys[i], [t1, b] = keys[Math.min(i + 1, keys.length - 1)];
  const u = t1 > t0 ? smooth((t - t0) / (t1 - t0)) : 1;
  const names = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const n of names) out[n] = (out[n] ?? 0) + w * ((a[n] ?? 0) + ((b[n] ?? 0) - (a[n] ?? 0)) * u);
}
function addPose(src: Ch, out: Ch, w: number): void { if (w > 0) for (const n in src) out[n] = (out[n] ?? 0) + src[n] * w; }

interface Leg { side: 'L' | 'R'; thigh: string; shin: string; foot: string; l1: number; l2: number; a1: number; a2: number;
  kneeSign: number; sole: THREE.Vector3; ankleUp: THREE.Vector3; hip: THREE.Vector3; down: boolean; lat0: number }

/** R21: the wing blades as a rotor. Hubs in model space (rest), the blade scale there */
const ROTOR_ARM = { hub: new THREE.Vector3(-10.4, 14.9, 1.3), scale: 0.42, rps: 5 };
const ROTOR_HEAD = { hub: new THREE.Vector3(0.3, 28.8, -2.2), scale: 0.85, rps: 3.2 };
const ROTOR_THROWN = { scale: 0.55 };
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3(), _s1 = new THREE.Vector3(), _s2 = new THREE.Vector3(), _v = new THREE.Vector3();
const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);

export class GrandTitan {
  /** add this to the scene; its position / rotation.y are the giant's ground pose */
  readonly group = new THREE.Group();
  readonly ready: Promise<boolean>;
  mesh: THREE.SkinnedMesh | null = null;
  /** a light skinned version of the mesh (vertex clusters of 0.45 m, same bones) for the game's shadow pass */
  shadowGeo: THREE.BufferGeometry | null = null;
  bones: Record<string, THREE.Bone> = {};
  pivots: Record<string, THREE.Vector3> = {};
  tris = 0;
  height = 26;
  /** dev / stills: channels added on top of every pose */
  over: Ch = {};
  /** the last pose's channels */
  last: Ch = {};

  private present_ = false;
  private cel: CelUniforms;
  private listeners = new Map<string, Set<(e: TitanEvent) => void>>();
  private sockets: Record<string, THREE.Vector3> = {};
  private legs: Leg[] = [];
  private hipsRest = new THREE.Vector3();
  // locomotion
  private want = new THREE.Vector2();
  private speed = 0;
  private yaw = 0;
  private phase = 0;
  private walkAmt = 0;
  private driven = false;
  private lastAt = new THREE.Vector3();
  private hasLastAt = false;
  // look
  private aim: THREE.Vector3 | null = null;
  private lookY = 0; private lookP = 0;
  // actions
  private act: { name: MoveName; t: number; fired: number } | null = null;
  private cool: Partial<Record<MoveName, number>> = {};
  private guardWant = false;
  private guardK = 0;
  private guardUp = false;
  private clock = 0;
  // cutscene / entrance
  private cut = -1;            // transform k while in the cutscene, else -1
  private heroK = 0;           // hero pose weight easing out after begin()
  private spinBase = 0;
  // R21: athletic locomotion, air, stances, rotor / thrown parts
  private vel = new THREE.Vector2();
  private faceYaw: number | null = null;
  private dashT = 0;
  private capNow = WALK.speed;
  private accNow = WALK.accel;
  private runK = 0;
  private dirL = new THREE.Vector2(0, 1);   // local direction of travel (x its left, y forward)
  private gait = { stride: WALK.stride, stance: WALK.stance, lift: WALK.lift, sit: WALK.sit, bob: WALK.bob };
  private airH = 0; private vy = 0; private flying = false; private airK = 0; private flyK = 0;
  private leanW = 0; private bankW = 0; private leanS = 0; private bankS = 0;
  private stanceW: Partial<Record<StanceName, number>> = {};
  private stanceWant: StanceName | null = null;
  private rigRotor = false; private rotorK = 0; private armSpin = 0; private headSpin = 0;
  private thrownW: { pos: THREE.Vector3; spin: number } | null = null;
  private thrownS: { pos: THREE.Vector3; spin: number } | null = null;
  private restPos: Record<string, THREE.Vector3> = {};
  private bladeDir: Record<string, THREE.Vector3> = {};
  private shieldC = new THREE.Vector3();
  private rotorHubW = new THREE.Vector3();
  private rotorOn = false;
  private disc: THREE.Mesh | null = null;
  /** channels the game adds on top this tick (cleared by the game) */
  extra: Ch = {};

  constructor(opts: GrandTitanOptions) {
    this.group.name = 'grand-titan';
    this.group.visible = !opts.hidden;
    this.cel = opts.cel ?? defaultCel();
    this.ready = this.load(opts.url).catch((e) => { console.warn('[grand-titan] not loaded', e); return false; });
  }

  // ------------------------------------------------------------------ game hook (GrandTitanLike)
  get present(): boolean { return this.present_; }
  get root(): THREE.Group { return this.group; }
  transform(k: number, at: THREE.Vector3, yaw: number): void {
    if (!this.present_) return;
    this.cut = clamp(k, 0, 1);
    this.group.visible = k >= 0.45;
    this.group.position.copy(at); this.yaw = yaw; this.group.rotation.set(0, yaw, 0);
    this.speed = 0; this.walkAmt = 0; this.act = null; this.guardWant = false; this.guardK = 0;
    this.pose(0);
  }
  begin(at: THREE.Vector3, yaw: number): void {
    this.cut = -1; this.heroK = 1; this.group.visible = this.present_;
    this.group.position.copy(at); this.yaw = yaw; this.lastAt.copy(at); this.hasLastAt = true;
    for (const l of this.legs) l.down = true;
    this.placeFeet();
  }
  end(): void {
    this.cut = -1; this.group.visible = false; this.act = null; this.guardWant = false; this.guardK = 0; this.heroK = 0;
    this.hasLastAt = false; this.speed = 0; this.walkAmt = 0;
    this.clearR21();
  }
  private clearR21(): void {
    this.vel.set(0, 0); this.faceYaw = null; this.dashT = 0; this.runK = 0; this.airH = 0; this.vy = 0; this.flying = false;
    this.airK = 0; this.flyK = 0; this.leanW = this.bankW = this.leanS = this.bankS = 0; this.stanceW = {}; this.stanceWant = null;
    this.rigRotor = false; this.rotorK = 0; this.thrownW = null; this.thrownS = null; this.extra = {}; this.rotorOn = false;
    if (this.disc) this.disc.visible = false;
  }

  /** back to a standing idle at the current spot: no action, guard, cooldowns, walk or entrance pose */
  reset(): void {
    this.cut = -1; this.act = null; this.cool = {}; this.guardWant = false; this.guardK = 0; this.guardUp = false;
    this.heroK = 0; this.speed = 0; this.walkAmt = 0; this.phase = 0; this.want.set(0, 0); this.hasLastAt = false;
    this.lookY = 0; this.lookP = 0; this.over = {};
    this.clearR21();
    for (const l of this.legs) l.down = true;
    this.pose(0);
  }

  // ------------------------------------------------------------------ controls
  get heading(): number { return this.yaw; }
  set heading(v: number) { this.yaw = v; }
  setMove(vx: number, vz: number, cap = WALK.speed, accel = WALK.accel): void { this.want.set(vx, vz); this.driven = false; this.capNow = cap; this.accNow = accel; }
  /** R21: hold this facing (radians) while moving in any direction (strafe); null = turn toward the stick */
  setFace(yaw: number | null): void { this.faceYaw = yaw; }
  /** R21: set the ground velocity at once and hold it for `hold` s (dash, lunge), then the normal acceleration */
  dash(vx: number, vz: number, hold: number): void { this.vel.set(vx, vz); this.dashT = hold; }
  get velocity(): THREE.Vector2 { return this.vel; }
  /** R21: from the game each tick: height over the ground, vertical speed, flying, lean / bank (deg) */
  setAir(h: number, vy: number, flying: boolean, lean = 0, bank = 0): void { this.airH = h; this.vy = vy; this.flying = flying; this.leanW = lean; this.bankW = bank; }
  setStance(name: StanceName | null): void { this.stanceWant = name; }
  /** R21 ROTOR BLADES: the wing blades leave the back and spin as a disc on the right forearm */
  setRotor(on: boolean): void { this.rigRotor = on; }
  get rotorReady(): boolean { return this.rotorK > 0.85 && !this.thrownW; }
  get flightRotor(): number { return this.flyK; }
  throwWing(pos: THREE.Vector3 | null, spin = 0): void { if (!pos) this.thrownW = null; else { (this.thrownW ??= { pos: new THREE.Vector3(), spin: 0 }).pos.copy(pos); this.thrownW.spin = spin; } }
  throwShield(pos: THREE.Vector3 | null, spin = 0): void { if (!pos) this.thrownS = null; else { (this.thrownS ??= { pos: new THREE.Vector3(), spin: 0 }).pos.copy(pos); this.thrownS.spin = spin; } }
  get runAmount(): number { return this.runK; }
  aimAt(p: THREE.Vector3 | null): void { if (!p) this.aim = null; else (this.aim ??= new THREE.Vector3()).copy(p); }
  get busy(): boolean { return !!this.act; }
  get action(): MoveName | null { return this.act?.name ?? null; }
  get actionT(): number { return this.act?.t ?? 0; }
  get cooldowns(): Partial<Record<MoveName, number>> { return { ...this.cool }; }
  get guarding(): boolean { return this.guardUp; }
  get walkAmount(): number { return this.walkAmt; }
  get groundSpeed(): number { return this.speed; }

  play(name: MoveName, force = false): boolean {
    if (force && this.act) this.cancel();
    if (!this.present_ || this.act || this.cut >= 0 || (this.cool[name] ?? 0) > 0) return false;
    this.act = { name, t: 0, fired: 0 };
    this.spinBase = this.yaw;
    this.emit({ type: 'action', move: name, phase: 'start' });
    return true;
  }
  /** R21: stop the current move now (no cooldown): combos, a dive kick's impact */
  cancel(): void {
    if (!this.act) return;
    const n = this.act.name;
    if (SPIN_MOVES.has(n)) this.yaw = this.spinBase;
    this.act = null;
    this.emit({ type: 'action', move: n, phase: 'end' });
  }
  guard(on: boolean): void { this.guardWant = on; }
  damageScale(from: THREE.Vector3): number {
    if (!this.guardUp) return 1;
    const dx = from.x - this.group.position.x, dz = from.z - this.group.position.z;
    let d = Math.atan2(dx, dz) - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    return Math.abs(d) <= GUARD_ARC * DEG ? GUARD_BLOCK : 1;
  }

  on<T extends TitanEvent['type']>(type: T, cb: (e: Ev<T>) => void): () => void {
    let s = this.listeners.get(type); if (!s) this.listeners.set(type, s = new Set());
    const f = cb as (e: TitanEvent) => void; s.add(f);
    return () => { s!.delete(f); };
  }
  private emit(e: TitanEvent): void { const s = this.listeners.get(e.type); if (s) for (const f of s) f(e); }

  /** round 5 integrator (TEEN first-person view, fxcam/fpview.ts): the eye point in the world, measured with the head at
   *  full size; hide = shrink the head bone to nothing afterwards (the camera sits inside it); false = full size again */
  fpEye(out: THREE.Vector3, hide: boolean): THREE.Vector3 {
    const b = this.bones.head;
    if (!b || !this.mesh) return this.point('root', out);
    b.scale.setScalar(1);
    if (this.sockets.eyes) this.point('eyes', out); else this.point('head', out);
    if (hide) b.scale.setScalar(0.001);
    return out;
  }

  /** a named point in WORLD space (sockets from model.json ride their group's bone) */
  point(name: string, out = new THREE.Vector3()): THREE.Vector3 {
    this.group.updateWorldMatrix(true, true);
    if (name === 'root' || !this.mesh) return this.group.getWorldPosition(out);
    if (name === 'head') return this.bones.head.localToWorld(out.set(0, 2, 0.5));
    if (name === 'chest') return this.bones.torso.localToWorld(out.set(0, 2.5, 1.5));
    if (name === 'front') {
      const y0 = this.act && SPIN_MOVES.has(this.act.name) ? this.spinBase : this.yaw, p = this.group.position;
      return out.set(p.x + Math.sin(y0) * 11, p.y + 12 + (this.last.rise ?? 0), p.z + Math.cos(y0) * 11);
    }
    if (name === 'kneeL' || name === 'kneeR') return this.bones[name === 'kneeL' ? 'shinL' : 'shinR'].localToWorld(out.set(0, 0.2, 1.4));
    if (name === 'rotor') return this.rotorOn ? out.copy(this.rotorHubW) : this.point('claw', out);
    const s = this.sockets[name], g = SOCKET_GROUP[name];
    if (!s || !g) return this.group.getWorldPosition(out);
    out.copy(s).sub(this.pivots[g]);
    return this.bones[g].localToWorld(out);
  }

  // ------------------------------------------------------------------ per frame
  update(dt: number, at?: THREE.Vector3, yaw?: number, move?: number): void {
    if (!this.present_) return;
    dt = Math.min(dt, 0.1);
    this.clock += dt;
    if (this.cut >= 0) { this.pose(dt); return; }
    for (const k in this.cool) this.cool[k as MoveName] = Math.max(0, (this.cool[k as MoveName] ?? 0) - dt);
    const spec = this.act ? MOVES[this.act.name] : null;
    const walkCap = spec ? spec.walk : this.guardK > 0.5 ? 0.3 : 1;
    let dist = 0;
    if (at) {
      // driven by the game: follow the outside pose
      this.driven = true;
      if (this.hasLastAt) dist = Math.hypot(at.x - this.lastAt.x, at.z - this.lastAt.z);
      this.lastAt.copy(at); this.hasLastAt = true;
      this.group.position.copy(at);
      if (yaw !== undefined) this.yaw = yaw;
      this.speed = dt > 0 ? dist / dt : 0;
      const m = move ?? clamp(this.speed / WALK.speed, 0, 1);
      this.walkAmt += (clamp(Math.max(m, this.speed / WALK.speed), 0, 1) - this.walkAmt) * Math.min(1, dt * 4);
    } else {
      // R21: a velocity vector (strafing allowed), quick acceleration, quick turns toward the stick or a held facing
      let wx = this.want.x, wz = this.want.y;
      const wl0 = Math.hypot(wx, wz), cap = this.capNow;
      if (wl0 > cap) { wx *= cap / wl0; wz *= cap / wl0; }
      wx *= walkCap; wz *= walkCap;
      const locked = !!spec && (spec.lockYaw || SPIN_MOVES.has(spec.name));
      const target = this.faceYaw !== null ? this.faceYaw : wl0 > 0.5 ? Math.atan2(wx, wz) : null;
      if (target !== null && !locked) {
        const d = Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw));
        const step = WALK.turn * DEG * dt;
        this.yaw += clamp(d, -step, step);
      }
      if (this.dashT > 0) this.dashT -= dt;
      else {
        const dvx = wx - this.vel.x, dvz = wz - this.vel.y, dl = Math.hypot(dvx, dvz);
        const a = this.accNow * dt * (Math.hypot(wx, wz) < this.vel.length() ? 1.3 : 1);
        if (dl > a) { this.vel.x += dvx / dl * a; this.vel.y += dvz / dl * a; } else this.vel.set(wx, wz);
      }
      this.group.position.x += this.vel.x * dt;
      this.group.position.z += this.vel.y * dt;
      this.speed = this.vel.length();
      dist = this.speed * dt;
      const air = this.airK > 0.5;
      this.walkAmt += ((air ? 0 : clamp(this.speed / (WALK.walkSpeed * 0.6), 0, 1)) - this.walkAmt) * Math.min(1, dt * 6);
      this.runK += ((air ? 0 : clamp((this.speed - WALK.walkSpeed) / (WALK.speed - WALK.walkSpeed), 0, 1)) - this.runK) * Math.min(1, dt * 5);
      if (this.speed > 0.4) {
        const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
        const lx = (this.vel.x * c - this.vel.y * sn) / this.speed, lz = (this.vel.x * sn + this.vel.y * c) / this.speed;
        const k = Math.min(1, dt * 10);
        this.dirL.x += (lx - this.dirL.x) * k; this.dirL.y += (lz - this.dirL.y) * k;
        const l = this.dirL.length() || 1; this.dirL.divideScalar(l);
      }
    }
    // R21 air: the game owns the height; the pose follows (tuck / hang, the flight rotor)
    this.airK = clamp(this.airK + (this.airH > 0.3 || this.flying ? dt / 0.1 : -dt / 0.08), 0, 1);
    this.flyK = clamp(this.flyK + (this.flying && this.act?.name !== 'divekick' ? dt / 0.45 : -dt / 0.3), 0, 1);
    this.leanS += (this.leanW - this.leanS) * Math.min(1, dt * 6); this.bankS += (this.bankW - this.bankS) * Math.min(1, dt * 6);
    for (const n of Object.keys(STANCES) as StanceName[]) {
      const w = this.stanceW[n] ?? 0, want = this.stanceWant === n ? 1 : 0;
      this.stanceW[n] = clamp(w + (want > w ? dt / 0.25 : -dt / 0.25), 0, 1);
    }
    const rotWant = this.rigRotor && this.flyK < 0.05 && !this.flying && this.act?.name !== 'slash' ? 1 : 0;
    this.rotorK = clamp(this.rotorK + (rotWant ? dt / 0.35 : -dt / 0.3), 0, 1);
    this.armSpin = (this.armSpin + dt * ROTOR_ARM.rps * Math.PI * 2 * this.rotorK) % (Math.PI * 2);
    this.headSpin = (this.headSpin + dt * ROTOR_HEAD.rps * Math.PI * 2 * this.flyK) % (Math.PI * 2);
    // gait: walk -> run blend (shorter contact, longer flight, higher knees)
    const rk = this.runK, G = this.gait;
    G.stride = WALK.stride + (WALK.runStride - WALK.stride) * rk; G.stance = WALK.stance + (WALK.runStance - WALK.stance) * rk;
    G.lift = WALK.lift + (WALK.runLift - WALK.lift) * rk; G.sit = WALK.sit + (WALK.runSit - WALK.sit) * rk; G.bob = WALK.bob + (WALK.runBob - WALK.bob) * rk;
    // gait phase: a planted foot slides back `stride` over the stance part of the cycle, so one cycle covers
    // stride / stance metres (matches legsIK's stride)
    const stride = G.stride * Math.max(0.35, this.walkAmt) * Math.min(1, this.walkAmt * 3);
    if (this.walkAmt > 0.02 && stride > 0.01 && this.airK < 0.5) this.phase = (this.phase + dist * G.stance / stride) % 1;
    else if (dist === 0) {
      // settle: finish the step that is in the air
      const p = this.phase % 0.5;
      if (p > 0.02 && p < 0.48) this.phase = (this.phase + dt * 0.6) % 1;
    }
    // actions
    const cur = this.act;
    if (cur && spec) {
      const prev = cur.t;
      cur.t += dt;
      for (const h of spec.hits) { if (this.act !== cur) break; if (h.t > prev && h.t <= cur.t) this.fireHit(spec.name, h); }
      if (this.act === cur && cur.t >= spec.dur) {
        this.cool[spec.name] = spec.cooldown;
        if (SPIN_MOVES.has(spec.name)) this.yaw = this.spinBase;
        this.emit({ type: 'action', move: spec.name, phase: 'end' });
        this.act = null;
      }
    }
    // guard
    const gw = this.guardWant && !this.act ? 1 : 0;
    this.guardK = clamp(this.guardK + (gw ? dt / GUARD_IN : -dt / GUARD_OUT), 0, 1);
    const up = this.guardK > 0.6;
    if (up !== this.guardUp) { this.guardUp = up; this.emit({ type: 'guard', on: up }); }
    this.heroK = Math.max(0, this.heroK - dt / 1.2);
    this.pose(dt);
  }

  private fireHit(move: MoveName, h: (typeof MOVES)[MoveName]['hits'][number]): void {
    this.pose(0);
    const at = this.point(h.from);
    const y0 = SPIN_MOVES.has(move) ? this.spinBase : this.yaw;
    const dir = new THREE.Vector3(Math.sin(y0), 0, Math.cos(y0));
    if (h.shape === 'throw') { this.emit({ type: 'hit', move, at, radius: 0, power: 0, stagger: 0, shape: 'throw', dir, tag: h.tag }); return; }
    if (h.shape === 'bolt') {
      const to = this.aim ? this.aim.clone() : at.clone().addScaledVector(dir, 120).setY(0);
      this.emit({ type: 'fire', move, from: at, to, dir: to.clone().sub(at).normalize(), power: h.power });
      return;
    }
    if (h.shape === 'ring') at.copy(this.group.position);
    if (h.shape === 'quake') at.y = this.group.position.y;
    this.emit({ type: 'hit', move, at, radius: h.radius, power: h.power, stagger: h.stagger, shape: h.shape, dir, tag: h.tag });
  }

  // ------------------------------------------------------------------ posing
  private pose(dt: number): void {
    if (!this.mesh) return;
    const P: Ch = {};
    const t = this.clock;
    // idle breathing (slow, heavy)
    const br = Math.sin(t * 1.3);
    P['torso.x'] = 0.8 * br; P['head.x'] = -0.6 * br; P['upperArmR.z'] = -1.2 * br; P['upperArmL.z'] = 0.8 * br;
    P['wingL.z'] = 1.5 * br; P['wingR.z'] = -1.5 * br; P['dragon.y'] = 4 * Math.sin(t * 0.7);
    // R21: the weapon stance (lighter while running and in the air: the arms drive / balance instead)
    const rk = this.runK;
    for (const n in this.stanceW) { const w = this.stanceW[n as StanceName] ?? 0; if (w > 0) addPose(STANCES[n as StanceName], P, smooth(w) * (1 - 0.45 * rk) * (1 - 0.7 * this.airK)); }
    // walk: arms counter-swing, torso twist, wings sway (R21: the run drives the arms harder, the body leans in)
    const wa = this.walkAmt, ph = this.phase * Math.PI * 2;
    if (wa > 0.001) {
      const sw = Math.sin(ph); // + while the left leg swings forward (see legs)
      const fwd = Math.max(0, this.dirL.y);
      P['upperArmR.x'] = (P['upperArmR.x'] ?? 0) - (14 + 30 * rk) * wa * sw;
      P['forearmR.x'] = (P['forearmR.x'] ?? 0) - 8 * wa * (1 + sw) * 0.5 - 34 * rk;
      P['upperArmL.x'] = (P['upperArmL.x'] ?? 0) + (5 + 16 * rk) * wa * sw;
      P['forearmL.x'] = (P['forearmL.x'] ?? 0) - 20 * rk;
      P['torso.x'] = (P['torso.x'] ?? 0) + 7 * rk * fwd;
      P['torso.y'] = (P['torso.y'] ?? 0) + 6 * rk * sw;
      P['lean'] = (P['lean'] ?? 0) + WALK.runLean * rk * fwd;
      P['bank'] = (P['bank'] ?? 0) + 6 * rk * this.dirL.x;
      // the shield arm rides out over the swinging left knee
      P['upperArmL.z'] = (P['upperArmL.z'] ?? 0) + 11 * wa; P['shield.y'] = (P['shield.y'] ?? 0) - 6 * wa;
      P['torso.y'] = (P['torso.y'] ?? 0) + 5 * wa * sw;
      P['torso.x'] += 4 * wa;
      // blades swing back clear of the knees as they come back, with a little bounce per step
      P['wingL.x'] = (P['wingL.x'] ?? 0) + wa * (12 + 3 * Math.abs(Math.cos(ph)));
      P['wingR.x'] = (P['wingR.x'] ?? 0) + wa * (12 + 3 * Math.abs(Math.cos(ph)));
      P['head.y'] = (P['head.y'] ?? 0) - 3 * wa * sw;
    }
    // look at the aim
    let ly = 0, lp = 0;
    if (this.aim) {
      const hp = this.point('head', new THREE.Vector3());
      const d = this.aim.clone().sub(hp);
      let a = Math.atan2(d.x, d.z) - this.yaw; a = Math.atan2(Math.sin(a), Math.cos(a));
      ly = clamp(a / DEG, -70, 70); lp = clamp(-Math.atan2(d.y, Math.hypot(d.x, d.z)) / DEG, -25, 35);
    }
    const k = dt > 0 ? Math.min(1, dt * 5) : 1;
    this.lookY += (ly - this.lookY) * k; this.lookP += (lp - this.lookP) * k;
    P['head.y'] = (P['head.y'] ?? 0) + this.lookY * 0.7; P['head.x'] = (P['head.x'] ?? 0) + this.lookP * 0.7;
    P['torso.y'] = (P['torso.y'] ?? 0) + this.lookY * 0.25;
    // ranged aims the crane arm a little after the look
    // action / guard / hero / cutscene
    // R21 air: the jump tuck (legs reach down again while falling) or the flight pose
    if (this.airK > 0) {
      const tuck = clamp(0.45 + this.vy / 22, 0.15, 1);
      addPose(JUMP_POSE, P, this.airK * (1 - this.flyK) * tuck);
      if (this.airK * (1 - this.flyK) * (1 - tuck) > 0) P.air = (P.air ?? 0) + this.airK * (1 - this.flyK) * (1 - tuck);
      addPose(FLY_POSE, P, this.airK * this.flyK);
      if (this.flyK > 0) { const b = Math.sin(t * 2.1) * this.flyK; P['legL.y'] = (P['legL.y'] ?? 0) + 0.5 * b; P['legR.y'] = (P['legR.y'] ?? 0) - 0.5 * b; }
    }
    P.lean = (P.lean ?? 0) + this.leanS; P.bank = (P.bank ?? 0) + this.bankS;
    if (this.act) {
      // a move takes over the arms it uses: the stance gives way while it plays
      samplePose(MOVES[this.act.name].keys, this.act.t, P);
    }
    if (this.act && (this.act.name === 'ranged' || this.act.name === 'bolts' || this.act.name === 'beam')) { P['upperArmR.x'] -= this.lookP * 0.6; P['torso.y'] += this.lookY * 0.35; }
    for (const n in this.extra) P[n] = (P[n] ?? 0) + this.extra[n];
    addPose(GUARD_POSE, P, smooth(this.guardK));
    addPose(HERO_POSE, P, smooth(this.heroK));
    if (this.cut >= 0) {
      const rise = smooth((this.cut - 0.5) / 0.35), hero = smooth((this.cut - 0.8) / 0.2);
      addPose(FOLD_POSE, P, 1 - rise);
      addPose(HERO_POSE, P, hero);
    }
    for (const n in this.over) P[n] = (P[n] ?? 0) + this.over[n];
    this.last = P;
    this.apply(P);
  }

  private apply(P: Ch): void {
    const B = this.bones;
    const g = (n: string, a: string) => (P[`${n}.${a}`] ?? 0) * DEG;
    for (const n in B) { B[n].rotation.set(g(n, 'x'), g(n, 'y'), g(n, 'z')); }
    // pauldrons follow the upper arms halfway (they sit on the arm, not the chest)
    for (const s of ['L', 'R']) {
      const ua = B['upperArm' + s], sh = B['shoulder' + s];
      sh.rotation.x += ua.rotation.x * 0.12 + Math.min(0, ua.rotation.x + 70 * DEG) * 0.55; // more once the arm is above level sh.rotation.z += ua.rotation.z * 0.3; sh.rotation.y += ua.rotation.y * 0.3;
    }
    // the dragon head leans out as the crane arm rises (else it runs into the pauldron)
    B.dragon.rotation.z -= 0.35 * Math.min(0, B.upperArmR.rotation.x);
    // the shield is held upright: its pitch cancels the arm's (the 'shield.x' channel tilts it on purpose)
    B.shield.rotation.x -= B.upperArmL.rotation.x + B.forearmL.rotation.x;
    // whole-body: spin (slash), lunge
    const spin = (P.spin ?? 0) * DEG;
    if (this.act && SPIN_MOVES.has(this.act.name)) this.yaw = this.spinBase + spin;
    this.group.rotation.set(0, this.yaw, 0);
    const lunge = P.lunge ?? 0, crouch = P.crouch ?? 0, stance = P.stance ?? 0;
    // hips: walk bob / sway, crouch (R21: the run's lower hips and bigger bob; a leap's rise; lean and bank)
    const wa = this.walkAmt, ph = this.phase * Math.PI * 2, G = this.gait;
    const hips = B.hips;
    for (const n in this.restPos) B[n].position.copy(this.restPos[n]);
    for (const n of ['wingL', 'wingR', 'shield']) B[n]?.scale.set(1, 1, 1);
    hips.position.copy(this.hipsRest);
    hips.position.y -= crouch + G.sit * wa + G.bob * wa * (0.5 + 0.5 * Math.cos(2 * ph));
    hips.position.y += P.rise ?? 0;
    hips.position.z += lunge;
    hips.position.x += WALK.sway * wa * (1 - 0.5 * this.runK) * Math.sin(ph + Math.PI / 2) * -1;
    hips.rotation.z += -2.5 * wa * Math.sin(ph + Math.PI / 2) * DEG - (P.bank ?? 0) * DEG;
    hips.rotation.y += 3 * wa * Math.sin(ph) * DEG;
    hips.rotation.x += (P.lean ?? 0) * DEG;
    this.legsIK(P, stance, lunge, wa, ph);
    this.placeParts();
  }

  /** R21: the wing blades as a rotor (on the right forearm / over the head) or thrown, the shield thrown: each part's
   *  bone gets a world pose (its vertices follow: skinned = bone world x bind inverse), blended from where the pose
   *  put it on the back / the arm */
  private placeParts(): void {
    const B = this.bones;
    const anyW = this.rotorK > 1e-3 || this.flyK > 1e-3 || !!this.thrownW, anyS = !!this.thrownS;
    this.rotorOn = false;
    if (!anyW && !anyS) { if (this.disc) this.disc.visible = false; return; }
    this.group.updateWorldMatrix(true, true);
    let discOn = false, discR = 1;
    const discP = new THREE.Vector3();
    const discQ = new THREE.Quaternion();
    if (anyW) {
      const torso = B.torso, fa = B.forearmR;
      for (const [i, n] of (['wingR', 'wingL'] as const).entries()) {
        const bone = B[n], piv = this.pivots[n];
        bone.matrixWorld.decompose(_p1, _q1, _s1);
        const ang = (s: number) => s + i * Math.PI;
        if (this.rotorK > 1e-3) {
          // the disc on the forearm: hub beside the wrist, spinning about the forearm's sideways axis
          _m1.copy(fa.matrixWorld).multiply(_m2.makeTranslation(_v.copy(ROTOR_ARM.hub).sub(this.pivots.forearmR)));
          _m1.multiply(_m2.makeRotationAxis(AX, ang(this.armSpin))).multiply(_m2.makeRotationFromQuaternion(_q2.setFromUnitVectors(this.bladeDir[n], _v.set(0, -1, 0))));
          _m1.multiply(_m2.makeScale(ROTOR_ARM.scale, ROTOR_ARM.scale, ROTOR_ARM.scale));
          _m1.decompose(_p2, _q2, _s2);
          const k = smooth(this.rotorK);
          _p1.lerp(_p2, k); _q1.slerp(_q2, k); _s1.lerp(_s2, k);
          if (this.rotorK > 0.5) {
            this.rotorOn = true;
            this.rotorHubW.copy(ROTOR_ARM.hub).sub(this.pivots.forearmR).applyMatrix4(fa.matrixWorld);
            if (i === 0) { discOn = true; discR = 12.5 * ROTOR_ARM.scale; discP.copy(this.rotorHubW); fa.matrixWorld.decompose(_p2, discQ, _s2); discQ.multiply(_q2.setFromAxisAngle(AY, Math.PI / 2)); }
          }
        }
        if (this.flyK > 1e-3) {
          // the helicopter rotor over the head, blades level
          _m1.copy(torso.matrixWorld).multiply(_m2.makeTranslation(_v.copy(ROTOR_HEAD.hub).sub(this.pivots.torso)));
          _m1.multiply(_m2.makeRotationAxis(AY, ang(this.headSpin))).multiply(_m2.makeRotationFromQuaternion(_q2.setFromUnitVectors(this.bladeDir[n], _v.set(1, 0, 0))));
          _m1.multiply(_m2.makeScale(ROTOR_HEAD.scale, ROTOR_HEAD.scale, ROTOR_HEAD.scale));
          _m1.decompose(_p2, _q2, _s2);
          const k = smooth(this.flyK);
          _p1.lerp(_p2, k); _q1.slerp(_q2, k); _s1.lerp(_s2, k);
          if (this.flyK > 0.6 && i === 0) {
            discOn = true; discR = 12.5 * ROTOR_HEAD.scale;
            discP.copy(ROTOR_HEAD.hub).sub(this.pivots.torso).applyMatrix4(torso.matrixWorld);
            torso.matrixWorld.decompose(_p2, discQ, _s2); discQ.multiply(_q2.setFromAxisAngle(AX, -Math.PI / 2));
          }
        }
        if (this.thrownW) {
          // free flight: level, spinning about the world's up axis
          const T = this.thrownW;
          _m1.makeTranslation(T.pos).multiply(_m2.makeRotationAxis(AY, ang(T.spin))).multiply(_m2.makeRotationFromQuaternion(_q2.setFromUnitVectors(this.bladeDir[n], _v.set(1, 0, 0))));
          _m1.multiply(_m2.makeScale(ROTOR_THROWN.scale, ROTOR_THROWN.scale, ROTOR_THROWN.scale));
          _m1.decompose(_p1, _q1, _s1);
          if (i === 0) { discOn = true; discR = 12.5 * ROTOR_THROWN.scale; discP.copy(T.pos); discQ.setFromAxisAngle(AX, -Math.PI / 2); }
        }
        _m1.compose(_p1, _q1, _s1);
        _m3.copy(torso.matrixWorld).invert().multiply(_m1);
        _m3.decompose(bone.position, bone.quaternion, bone.scale);
        void piv;
      }
    }
    if (anyS && this.thrownS) {
      // the shield thrown flat like a disc, spinning; its centre (not the grip) at the point
      const T = this.thrownS, bone = B.shield;
      _m1.makeTranslation(T.pos).multiply(_m2.makeRotationAxis(AY, T.spin)).multiply(_m2.makeRotationAxis(AZ, Math.PI / 2));
      _m1.multiply(_m2.makeTranslation(_v.copy(this.pivots.shield).sub(this.shieldC)));
      _m3.copy(B.forearmL.matrixWorld).invert().multiply(_m1);
      _m3.decompose(bone.position, bone.quaternion, bone.scale);
    }
    const D = this.disc;
    if (D) {
      D.visible = discOn;
      if (discOn) {
        this.group.updateWorldMatrix(false, false);
        D.position.copy(this.group.worldToLocal(discP.clone()));
        D.quaternion.copy(_q1.copy(this.group.quaternion).invert().multiply(discQ));
        D.scale.setScalar(discR);
        (D.material as THREE.MeshBasicMaterial).opacity = this.thrownW ? 0.75 : this.rotorOn ? 0.7 : 0.4 * this.flyK;
        D.rotateZ(this.armSpin * 0.5);
      }
    }
  }

  /** feet: planted (stance) or on a swing arc; two-bone IK in each leg's sagittal plane. R21: the step runs along the
   *  direction of travel (strafe, backpedal), leg offsets (knees, kicks), and in the air the feet hang from the hips */
  private legsIK(P: Ch, stance: number, lunge: number, wa: number, ph: number): void {
    void ph;
    const B = this.bones, G = this.gait;
    const stride = G.stride * Math.max(0.35, wa) * Math.min(1, wa * 3);
    const hipsM = new THREE.Matrix4().compose(B.hips.position, B.hips.quaternion, new THREE.Vector3(1, 1, 1));
    const inv = new THREE.Quaternion().copy(B.hips.quaternion).invert();
    const air = clamp(P.air ?? 0, 0, 1);
    for (const L of this.legs) {
      // leg phase: L lands at 0, R at 0.5; stance covers [0, stance)
      const p = ((this.phase + (L.side === 'L' ? 0 : 0.5)) % 1 + 1) % 1;
      const st = G.stance;
      let fz: number, fy = 0;
      if (p < st) fz = stride / 2 - stride * (p / st);
      else { const u = (p - st) / (1 - st); fz = -stride / 2 + stride * smooth(u); fy = G.lift * Math.sin(Math.PI * u) * Math.min(1, wa * 2); }
      const down = (p < st || wa < 0.02) && air < 0.5;
      if (down && !L.down && wa > 0.05) {
        const at = new THREE.Vector3(L.sole.x, 0, L.sole.z + fz);
        this.group.localToWorld(at);
        this.emit({ type: 'footfall', foot: L.side, at });
      }
      L.down = down;
      const side = L.side === 'L' ? 1 : -1;
      const lx = P[`leg${L.side}.x`] ?? 0, ly = P[`leg${L.side}.y`] ?? 0, lz = P[`leg${L.side}.z`] ?? 0;
      // ankle target in model space (the sole kept level under it); a lunge moves the body, the planted feet keep
      // most of their place; the step runs along the local direction of travel
      const k3 = Math.min(1, wa * 3);
      const target = new THREE.Vector3(L.sole.x + side * (stance + lx) + this.dirL.x * fz * k3, fy + ly, L.sole.z + this.dirL.y * fz * k3 + lunge * 0.35 + lz).add(L.ankleUp);
      if (air > 0) {
        // hanging from the hip in the hips' frame (leans with the body), knees a touch bent
        const hang = new THREE.Vector3(L.hip.x + L.lat0 + side * (stance * 0.5 + lx), L.hip.y - (L.l1 + L.l2) * 0.93 + ly, L.hip.z - 0.4 + lz).applyMatrix4(hipsM);
        target.lerp(hang, air);
      }
      const hip = L.hip.clone().applyMatrix4(hipsM);
      const d = target.sub(hip).applyQuaternion(inv);
      const dy = d.y, dz = d.z;
      let D = Math.hypot(dy, dz);
      D = clamp(D, Math.abs(L.l1 - L.l2) + 0.05, (L.l1 + L.l2) * 0.9995);
      const phi = Math.atan2(dz, -dy);
      const al = Math.acos(clamp((L.l1 * L.l1 + D * D - L.l2 * L.l2) / (2 * L.l1 * D), -1, 1));
      const be = Math.acos(clamp((L.l2 * L.l2 + D * D - L.l1 * L.l1) / (2 * L.l2 * D), -1, 1));
      const ta = phi + L.kneeSign * al, sa = phi - L.kneeSign * be;
      const th = B[L.thigh], sh = B[L.shin], ft = B[L.foot];
      th.rotation.x = -(ta - L.a1);
      sh.rotation.x = -((sa - L.a2) - (ta - L.a1));
      // stance spread: roll the thigh out, the shin back; the foot stays level (toe tips down a little in the air)
      const roll0 = Math.atan2(side * stance, Math.max(1, -dy)), roll = Math.atan2(d.x - L.lat0, Math.max(1, Math.hypot(dy, dz)));
      th.rotation.z = roll - B.hips.rotation.z; sh.rotation.z = -roll0;
      // the boot follows part of the shin's pitch (less bend at the ankle cut): a little heel-toe roll when down, more
      // in the air, plus a toe dip mid-swing
      const toe = down || air > 0.5 ? 0 : 10 * DEG * Math.sin(Math.PI * clamp((p - G.stance) / (1 - G.stance), 0, 1)) * Math.min(1, wa * 2);
      const shinPitch = th.rotation.x + sh.rotation.x + B.hips.rotation.x;
      ft.rotation.x = -shinPitch * (down ? 0.8 : 0.45 - 0.2 * air) + toe;
      ft.rotation.z = 0;
    }
  }

  private placeFeet(): void { this.pose(0); }

  // ------------------------------------------------------------------ loading
  private async load(url: string): Promise<boolean> {
    const jsonUrl = url.replace(/\.glb$/, '.model.json');
    if (/assets\/play\/teen\//.test(url) && !teenHas(url)) return false; // round 4: not in this build (no 404 line)
    const [jr, gr] = await Promise.all([fetch(jsonUrl), fetch(url)]);
    if (!jr.ok || !gr.ok) return false;
    if ((jr.headers.get('content-type') ?? '').includes('html')) return false;
    const J = JSON.parse(await jr.text()) as ModelJson;
    const buf = await gr.arrayBuffer();
    if (buf.byteLength < 12 || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') return false;
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(buf, url.replace(/[^/]*$/, ''));
    gltf.scene.updateMatrixWorld(true);
    const byName = new Map<string, THREE.Mesh>();
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      const n = J.groups[m.name] ? m.name : m.parent && J.groups[m.parent.name] ? m.parent.name : m.name;
      byName.set(n, m);
    });
    const names: string[] = [];
    const add = (n: string): void => { if (names.includes(n)) return; const p = J.groups[n].parent; if (p && J.groups[p]) add(p); names.push(n); };
    for (const n in J.groups) add(n);
    for (const n of names) this.pivots[n] = new THREE.Vector3(...J.groups[n].pivot);
    for (const s in J.sockets ?? {}) this.sockets[s] = new THREE.Vector3(...J.sockets![s]);
    const list: THREE.Bone[] = [], roots: THREE.Bone[] = [];
    for (const n of names) {
      const b = new THREE.Bone(); b.name = n;
      const p = J.groups[n].parent;
      if (p && this.bones[p]) { b.position.subVectors(this.pivots[n], this.pivots[p]); this.bones[p].add(b); }
      else { b.position.copy(this.pivots[n]); roots.push(b); }
      this.bones[n] = b; list.push(b);
    }
    const need = ['hips', 'torso', 'head', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'shield', 'handR', 'dragon',
      'shoulderL', 'shoulderR', 'wingL', 'wingR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'];
    for (const n of need) if (!this.bones[n]) { console.warn('[grand-titan] missing group', n); return false; }
    let map: THREE.Texture | null = null;
    const geos: THREE.BufferGeometry[] = [], lites: THREE.BufferGeometry[] = [];
    for (let bi = 0; bi < names.length; bi++) {
      const src = byName.get(names[bi]); if (!src) continue;
      let g = src.geometry.clone(); g.applyMatrix4(src.matrixWorld);
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
      if (!g.index) g = mergeVertices(g);
      if (!g.attributes.normal) g.computeVertexNormals();
      const n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      geos.push(g);
      lites.push(clusterLite(g, 0.45, bi));
      const sm = (Array.isArray(src.material) ? src.material[0] : src.material) as THREE.MeshStandardMaterial;
      if (!map && sm?.map) map = sm.map;
    }
    const geo = mergeGeometries(geos, false);
    if (!geo || !map) return false;
    for (const g of geos) g.dispose();
    this.shadowGeo = mergeGeometries(lites, false);
    for (const g of lites) g.dispose();
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    const mat = new ModelMaterial(map, this.cel);
    mat.sat.value = 1.1;
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.name = 'grand-titan:mesh'; mesh.castShadow = true; mesh.receiveShadow = true;
    for (const r of roots) mesh.add(r);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(list));
    // culling: one generous sphere round the giant and its reach (bones move the vertices far from the bind bounds)
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 13, 1), 25);
    this.mesh = mesh;
    this.group.add(mesh);
    this.tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    this.height = J.height_m ?? 26;
    this.hipsRest.copy(this.bones.hips.position);
    // legs: lengths and rest angles in the sagittal (y, z) plane
    for (const side of ['L', 'R'] as const) {
      const hipP = this.pivots['thigh' + side], kneeP = this.pivots['shin' + side], ankP = this.pivots['foot' + side];
      const s = this.sockets['sole' + side] ?? new THREE.Vector3(ankP.x, 0, ankP.z);
      const sole = new THREE.Vector3(s.x, 0, s.z);
      const r1 = kneeP.clone().sub(hipP), r2 = ankP.clone().sub(kneeP);
      const a1 = Math.atan2(r1.z, -r1.y), a2 = Math.atan2(r2.z, -r2.y);
      const l1 = Math.hypot(r1.y, r1.z), l2 = Math.hypot(r2.y, r2.z);
      const r = ankP.clone().sub(hipP), phi0 = Math.atan2(r.z, -r.y);
      this.legs.push({ side, thigh: 'thigh' + side, shin: 'shin' + side, foot: 'foot' + side, l1, l2, a1, a2,
        kneeSign: a1 >= phi0 ? 1 : -1, sole, ankleUp: ankP.clone().sub(sole), hip: hipP.clone().sub(this.pivots.hips), down: true,
        lat0: ankP.x - hipP.x });
    }
    // R21: rest offsets (parts that get moved are put back each frame), the blades' root -> tip directions, the shield's
    // centre, the rotor's glow disc (one extra draw call, shown only while a rotor spins)
    for (const n in this.bones) this.restPos[n] = this.bones[n].position.clone();
    for (const [n, tip] of [['wingL', 'wingTipL'], ['wingR', 'wingTipR']] as const) {
      const t = this.sockets[tip];
      this.bladeDir[n] = t ? t.clone().sub(this.pivots[n]).normalize() : new THREE.Vector3(0, -1, -0.3).normalize();
    }
    const sg = J.groups.shield; this.shieldC.set((sg.bbox_min[0] + sg.bbox_max[0]) / 2, (sg.bbox_min[1] + sg.bbox_max[1]) / 2, (sg.bbox_min[2] + sg.bbox_max[2]) / 2);
    mesh.frustumCulled = false; // parts can fly far from the body (the thrown disc / shield)
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ map: discTexture(), transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.disc.name = 'grand-titan:rotor-disc'; this.disc.visible = false; this.disc.renderOrder = 2;
    this.group.add(this.disc);
    this.present_ = true;
    this.pose(0);
    return true;
  }
}

/** a light copy of one group's geometry for the shadow pass: vertices in the same `cell` (m) merge into their mean,
 *  degenerate triangles drop out; every vertex on bone `bi` (UVs are not needed in the depth pass) */
function clusterLite(src: THREE.BufferGeometry, cell: number, bi: number): THREE.BufferGeometry {
  const pos = src.attributes.position, idx = src.index;
  const key = new Map<string, number>(), remap = new Int32Array(pos.count), P: number[] = [], C: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    let j = key.get(k);
    if (j === undefined) { j = C.length; key.set(k, j); P.push(0, 0, 0); C.push(0); }
    P[j * 3] += x; P[j * 3 + 1] += y; P[j * 3 + 2] += z; C[j]++; remap[i] = j;
  }
  const out: number[] = [], n = idx ? idx.count : pos.count;
  for (let t = 0; t < n; t += 3) {
    const a = remap[idx ? idx.getX(t) : t], b = remap[idx ? idx.getX(t + 1) : t + 1], c = remap[idx ? idx.getX(t + 2) : t + 2];
    if (a !== b && b !== c && a !== c) out.push(a, b, c);
  }
  const m = C.length, F = new Float32Array(m * 3), si = new Uint16Array(m * 4), sw = new Float32Array(m * 4);
  for (let j = 0; j < m; j++) { F[j * 3] = P[j * 3] / C[j]; F[j * 3 + 1] = P[j * 3 + 1] / C[j]; F[j * 3 + 2] = P[j * 3 + 2] / C[j]; si[j * 4] = bi; sw[j * 4] = 1; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(F, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m * 2), 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(out);
  g.computeVertexNormals();
  return g;
}

/** R21: the rotor's blur: a faint fill, bright streaks and a hot rim (canvas texture, made once) */
let discTex: THREE.Texture | null = null;
function discTexture(): THREE.Texture {
  if (discTex) return discTex;
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!;
  const r = N / 2;
  const grd = g.createRadialGradient(r, r, r * 0.1, r, r, r);
  grd.addColorStop(0, 'rgba(255,240,200,0.0)'); grd.addColorStop(0.55, 'rgba(255,230,160,0.10)');
  grd.addColorStop(0.86, 'rgba(255,220,120,0.32)'); grd.addColorStop(0.95, 'rgba(255,250,220,0.85)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, N, N);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    g.strokeStyle = 'rgba(255,245,210,0.22)'; g.lineWidth = 6;
    g.beginPath(); g.arc(r, r, r * 0.75, a, a + 0.9); g.stroke();
  }
  discTex = new THREE.CanvasTexture(c); discTex.colorSpace = THREE.SRGBColorSpace;
  return discTex;
}
