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
 */
import * as THREE from 'three';
import { teenHas } from '../optional';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CelUniforms } from '../../gfx/materials';
import { ModelMaterial } from '../../gfx/modelMaterial';
import { FOLD_POSE, GUARD_ARC, GUARD_BLOCK, GUARD_IN, GUARD_OUT, GUARD_POSE, HERO_POSE, MOVES, type Ch, type HitShape, type Key, type MoveName } from './moves';

export { MOVES, GUARD_POSE, HERO_POSE, type MoveName } from './moves';

const DEG = Math.PI / 180;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

/** walk numbers */
export const WALK = {
  /** m/s top speed */ speed: 5.5,
  /** m/s^2 */ accel: 3.5,
  /** deg/s turn rate */ turn: 55,
  /** m: the foot's travel relative to the hips per step at full stride */ stride: 7.0,
  /** fraction of a cycle each foot is down (> 0.5 = double support: heavy) */ stance: 0.62,
  /** m the swinging foot lifts */ lift: 2.0,
  /** m the hips sit lower when walking (bent knees) */ sit: 0.9,
  /** m the hips bob */ bob: 0.35,
  /** m the hips sway over the planted foot */ sway: 0.45,
};

interface GroupJson { parent: string | null; pivot: [number, number, number]; bbox_min: number[]; bbox_max: number[] }
interface ModelJson { groups: Record<string, GroupJson>; sockets?: Record<string, [number, number, number]>; height_m?: number }

export type TitanEvent =
  | { type: 'footfall'; foot: 'L' | 'R'; at: THREE.Vector3 }
  | { type: 'hit'; move: MoveName; at: THREE.Vector3; radius: number; power: number; stagger: number; shape: HitShape; dir: THREE.Vector3 }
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
  kneeSign: number; sole: THREE.Vector3; ankleUp: THREE.Vector3; hip: THREE.Vector3; down: boolean }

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
  }

  /** back to a standing idle at the current spot: no action, guard, cooldowns, walk or entrance pose */
  reset(): void {
    this.cut = -1; this.act = null; this.cool = {}; this.guardWant = false; this.guardK = 0; this.guardUp = false;
    this.heroK = 0; this.speed = 0; this.walkAmt = 0; this.phase = 0; this.want.set(0, 0); this.hasLastAt = false;
    this.lookY = 0; this.lookP = 0; this.over = {};
    for (const l of this.legs) l.down = true;
    this.pose(0);
  }

  // ------------------------------------------------------------------ controls
  get heading(): number { return this.yaw; }
  set heading(v: number) { this.yaw = v; }
  setMove(vx: number, vz: number): void { this.want.set(vx, vz); this.driven = false; }
  aimAt(p: THREE.Vector3 | null): void { if (!p) this.aim = null; else (this.aim ??= new THREE.Vector3()).copy(p); }
  get busy(): boolean { return !!this.act; }
  get action(): MoveName | null { return this.act?.name ?? null; }
  get actionT(): number { return this.act?.t ?? 0; }
  get cooldowns(): Partial<Record<MoveName, number>> { return { ...this.cool }; }
  get guarding(): boolean { return this.guardUp; }
  get walkAmount(): number { return this.walkAmt; }
  get groundSpeed(): number { return this.speed; }

  play(name: MoveName): boolean {
    if (!this.present_ || this.act || this.cut >= 0 || (this.cool[name] ?? 0) > 0) return false;
    this.act = { name, t: 0, fired: 0 };
    if (name === 'slash') this.spinBase = this.yaw;
    this.emit({ type: 'action', move: name, phase: 'start' });
    return true;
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

  /** a named point in WORLD space (sockets from model.json ride their group's bone) */
  point(name: string, out = new THREE.Vector3()): THREE.Vector3 {
    this.group.updateWorldMatrix(true, true);
    if (name === 'root' || !this.mesh) return this.group.getWorldPosition(out);
    if (name === 'head') return this.bones.head.localToWorld(out.set(0, 2, 0.5));
    if (name === 'chest') return this.bones.torso.localToWorld(out.set(0, 2.5, 1.5));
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
      const wl = Math.min(this.want.length(), WALK.speed) * walkCap;
      if (this.want.lengthSq() > 0.01 && !(spec?.name === 'slash')) {
        const target = Math.atan2(this.want.x, this.want.y);
        let d = target - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        const step = WALK.turn * DEG * dt * (0.6 + 0.4 * walkCap);
        this.yaw += clamp(d, -step, step);
        const facing = Math.max(0, Math.cos(d));
        this.speed += clamp(wl * (0.25 + 0.75 * facing) - this.speed, -WALK.accel * dt * 1.6, WALK.accel * dt);
      } else this.speed = Math.max(0, this.speed - WALK.accel * dt * 1.6);
      dist = this.speed * dt;
      this.group.position.x += Math.sin(this.yaw) * dist;
      this.group.position.z += Math.cos(this.yaw) * dist;
      this.walkAmt += (clamp(this.speed / (WALK.speed * 0.6), 0, 1) - this.walkAmt) * Math.min(1, dt * 3);
    }
    // gait phase: a planted foot slides back `stride` over the stance part of the cycle, so one cycle covers
    // stride / stance metres (matches legsIK's stride)
    const stride = WALK.stride * Math.max(0.35, this.walkAmt) * Math.min(1, this.walkAmt * 3);
    if (this.walkAmt > 0.02 && stride > 0.01) this.phase = (this.phase + dist * WALK.stance / stride) % 1;
    else if (dist === 0) {
      // settle: finish the step that is in the air
      const p = this.phase % 0.5;
      if (p > 0.02 && p < 0.48) this.phase = (this.phase + dt * 0.6) % 1;
    }
    // actions
    if (this.act && spec) {
      const prev = this.act.t;
      this.act.t += dt;
      for (const h of spec.hits) if (h.t > prev && h.t <= this.act.t) this.fireHit(spec.name, h);
      if (this.act.t >= spec.dur) {
        this.cool[spec.name] = spec.cooldown;
        if (spec.name === 'slash') this.yaw = this.spinBase;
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
    const dir = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    if (h.shape === 'bolt') {
      const to = this.aim ? this.aim.clone() : at.clone().addScaledVector(dir, 120).setY(0);
      this.emit({ type: 'fire', move, from: at, to, dir: to.clone().sub(at).normalize(), power: h.power });
      return;
    }
    if (h.shape === 'ring') at.copy(this.group.position);
    if (h.shape === 'quake') at.y = this.group.position.y;
    this.emit({ type: 'hit', move, at, radius: h.radius, power: h.power, stagger: h.stagger, shape: h.shape, dir });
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
    // walk: arms counter-swing, torso twist, wings sway
    const wa = this.walkAmt, ph = this.phase * Math.PI * 2;
    if (wa > 0.001) {
      const sw = Math.sin(ph); // + while the left leg swings forward (see legs)
      P['upperArmR.x'] = (P['upperArmR.x'] ?? 0) - 14 * wa * sw;
      P['forearmR.x'] = (P['forearmR.x'] ?? 0) - 8 * wa * (1 + sw) * 0.5;
      P['upperArmL.x'] = (P['upperArmL.x'] ?? 0) + 5 * wa * sw;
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
    if (this.act) samplePose(MOVES[this.act.name].keys, this.act.t, P);
    if (this.act?.name === 'ranged') { P['upperArmR.x'] -= this.lookP * 0.6; P['torso.y'] += this.lookY * 0.35; }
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
    if (this.act?.name === 'slash') this.yaw = this.spinBase + spin;
    this.group.rotation.set(0, this.yaw, 0);
    const lunge = P.lunge ?? 0, crouch = P.crouch ?? 0, stance = P.stance ?? 0;
    // hips: walk bob / sway, crouch
    const wa = this.walkAmt, ph = this.phase * Math.PI * 2;
    const hips = B.hips;
    hips.position.copy(this.hipsRest);
    hips.position.y -= crouch + WALK.sit * wa + WALK.bob * wa * (0.5 + 0.5 * Math.cos(2 * ph));
    hips.position.z += lunge;
    hips.position.x += WALK.sway * wa * Math.sin(ph + Math.PI / 2) * -1;
    hips.rotation.z += -2.5 * wa * Math.sin(ph + Math.PI / 2) * DEG;
    hips.rotation.y += 3 * wa * Math.sin(ph) * DEG;
    this.legsIK(stance, lunge, wa, ph);
  }

  /** feet: planted (stance) or on a swing arc; two-bone IK in each leg's sagittal plane */
  private legsIK(stance: number, lunge: number, wa: number, ph: number): void {
    const B = this.bones;
    const stride = WALK.stride * Math.max(0.35, wa) * Math.min(1, wa * 3);
    const hipsM = new THREE.Matrix4().compose(B.hips.position, B.hips.quaternion, new THREE.Vector3(1, 1, 1));
    const inv = new THREE.Quaternion().copy(B.hips.quaternion).invert();
    for (const L of this.legs) {
      // leg phase: L lands at 0, R at 0.5; stance covers [0, stance)
      const p = ((this.phase + (L.side === 'L' ? 0 : 0.5)) % 1 + 1) % 1;
      const st = WALK.stance;
      let fz: number, fy = 0;
      if (p < st) fz = stride / 2 - stride * (p / st);
      else { const u = (p - st) / (1 - st); fz = -stride / 2 + stride * smooth(u); fy = WALK.lift * Math.sin(Math.PI * u) * Math.min(1, wa * 2); }
      const down = p < st || wa < 0.02;
      if (down && !L.down && wa > 0.05) {
        const at = new THREE.Vector3(L.sole.x, 0, L.sole.z + fz);
        this.group.localToWorld(at);
        this.emit({ type: 'footfall', foot: L.side, at });
      }
      L.down = down;
      const side = L.side === 'L' ? 1 : -1;
      // ankle target in model space (the sole kept level under it); a lunge moves the body, the planted feet keep
      // most of their place
      const target = new THREE.Vector3(L.sole.x + side * stance, fy, L.sole.z + fz * Math.min(1, wa * 3) + lunge * 0.35).add(L.ankleUp);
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
      const roll = Math.atan2(side * stance, Math.max(1, -dy));
      th.rotation.z = roll - B.hips.rotation.z; sh.rotation.z = -roll;
      // the boot follows part of the shin's pitch (less bend at the ankle cut): a little heel-toe roll when down, more
      // in the air, plus a toe dip mid-swing
      const toe = down ? 0 : 10 * DEG * Math.sin(Math.PI * clamp((p - WALK.stance) / (1 - WALK.stance), 0, 1)) * Math.min(1, wa * 2);
      const shinPitch = th.rotation.x + sh.rotation.x + B.hips.rotation.x;
      ft.rotation.x = -shinPitch * (down ? 0.8 : 0.45) + toe;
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
        kneeSign: a1 >= phi0 ? 1 : -1, sole, ankleUp: ankP.clone().sub(sole), hip: hipP.clone().sub(this.pivots.hips), down: true });
    }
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

