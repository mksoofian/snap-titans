/**
 * R21 (cast=mil): the military standing giant TITAN, drawn with `assets/play/titan-model.glb` + `titan-model.json`
 * (tools/blender/titan_model.py: 29 m, about 78k triangles, one atlas). Three.js only, no game imports (like
 * src/play/grandtitan). The GLB is a node tree with the pivots at the node origins (pelvis > torso > head, arms, rotors;
 * pelvis > legs, tail fan), every node at identity rotation at rest, so the rig rotates the glTF nodes themselves (15
 * meshes, one shared cel material). Model frame: metres, +z forward, +x its own left, soles on y = 0.
 *
 *   const rig = new MilTitanRig({ url, jsonUrl, cel });   scene.add(rig.group);   await rig.ready (never rejects)
 *   per tick: rig.drive(dt, { vel (world m/s, x z), air (m over the ground), vy, flying, flyK }) then rig.pose(dt)
 *   rig.play(name) / cancel() / act / actT       a move from moves.ts MOVES (keys + hit tags, read by the game)
 *   rig.stance(name, on)                          held stances (block, saw, grind, cannon, hook, beam, guard)
 *   rig.setRotor(on)                              ROTOR BLADES: the rotor blade groups are re-parented to a hub on the
 *                                                 crane forearm and spin there as a saw (0.35 s), and back to the back
 *   rig.point(name, out)                          world points: hookTip, cannonMuzzle, fistL, shieldCentre, shieldOut,
 *                                                 head, eyes, chest, soleL / soleR, tail0..8, rotorHubL / R, saw, mast
 *   rig.onFoot = (side, at) => ...                footfalls
 *   root.userData.fpEye(out, hide)                first person (fxcam/fpview.ts): the eye point; hide shrinks the head
 *   rig.extra                                     channels the game adds this tick (aim pitch, recoil ...)
 * Known model limits (see play.md): raised shoulders sink into the torso (the arm nodes are pushed out and up as they
 * rise), a bent knee shows the hollow thigh (the gait keeps the knees nearly straight), the shield is counter-rotated to
 * stay upright, the boots are part of the shins (they tilt with the shin).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CelUniforms } from '../../gfx/materials';
import { ModelMaterial } from '../../gfx/modelMaterial';
import { FLY_POSE, HERO_POSE, JUMP_POSE, KNEEL_POSE, MOVES, STANCES, type Ch, type Key } from './moves';

const DEG = Math.PI / 180;
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const smooth = (x: number): number => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

/** gait numbers: R19 feel (quick, light for its size) with nearly straight knees (the thighs are hollow) */
export const GAIT = { stride: 5.6, runStride: 7.2, stance: 0.6, runStance: 0.44, lift: 1.8, runLift: 2.8, sit: 0.35, runSit: 0.8, bob: 0.25, runBob: 0.5, sway: 0.35, walkSpeed: 6, runSpeed: 16, runLean: 8 };

interface GroupJson { parent: string | null; pivot: [number, number, number] }
interface ModelJson { groups: Record<string, GroupJson>; points: Record<string, number[] | number[][]>; height_m?: number; tris?: number }
interface Leg { side: 'L' | 'R'; thigh: string; shin: string; l1: number; l2: number; a1: number; a2: number; hip: THREE.Vector3; sole: THREE.Vector3; lat0: number; down: boolean }

/** where named points ride (the node) */
const POINT_NODE: Record<string, string> = {
  hookTip: 'armR_fore', hook: 'armR_fore', cannonMuzzle: 'armL_fore', fistL: 'armL_fore', shieldCentre: 'shield', head: 'head', muzzle: 'head',
  soleL: 'legL_lower', soleR: 'legR_lower', rotorHubL: 'torso', rotorHubR: 'torso',
};
const ARM_SIDE: Record<string, number> = { armR_upper: -1, armL_upper: 1 };

/** the saw hub on the crane forearm (model frame), the blades' scale there and turns per second */
const SAW = { hubAlong: 0.42, out: 2.6, scale: 0.5, rps: 7 };
/** the flight mast over the head (model frame) and the rotor's turns per second */
const MAST = new THREE.Vector3(-0.6, 30.6, -1.9);
const FLY_RPS = 4.2;

const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
const _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s1 = new THREE.Vector3(), _s2 = new THREE.Vector3();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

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

export interface MilTitanRigOptions { url: string; jsonUrl: string; cel: CelUniforms }
export interface DriveIn { vel: THREE.Vector2; air: number; vy: number; flying: boolean }

export class MilTitanRig {
  readonly group = new THREE.Group();
  readonly ready: Promise<boolean>;
  present = false;
  tris = 0; bytes = 0; meshes = 0;
  height = 29;
  nodes: Record<string, THREE.Object3D> = {};
  pivots: Record<string, THREE.Vector3> = {};
  pts: Record<string, THREE.Vector3> = {};
  tails: THREE.Vector3[] = [];
  /** the facing (radians, 0 = +z); the game writes it (and group.position) */
  yaw = 0;
  /** channels the game adds this tick (cleared by pose) */
  extra: Ch = {};
  /** dev / stills: added on top of every pose */
  over: Ch = {};
  last: Ch = {};
  onFoot: ((side: 'L' | 'R', at: THREE.Vector3) => void) | null = null;
  // move
  act: string | null = null; actT = 0;
  private spinBase = 0;
  // stances
  private stW: Record<string, number> = {};
  private stWant: Record<string, boolean> = {};
  // locomotion
  private phase = 0; private walkK = 0; private runK = 0; private dirL = new THREE.Vector2(0, 1);
  private airK = 0; private flyK = 0; private vy = 0; private leanS = 0; private bankS = 0; private bankW = 0; private leanW = 0;
  private legs: Leg[] = [];
  private restPos: Record<string, THREE.Vector3> = {};
  private clock = 0;
  // rotors
  private rotorWant = false; rotorK = 0; private sawSpin = 0; private flySpin = 0;
  private sawHub = new THREE.Object3D();
  private rotorHome: Record<string, THREE.Object3D> = {};
  private rotorAxis: Record<string, THREE.Vector3> = {};
  private discs: THREE.Mesh[] = [];
  /** cutscene: < 0 off, else 0 (kneeling, hidden) .. 1 (hero pose) */
  cut = -1;
  /** first-person: head hidden */
  private headHidden = false;
  hurtK = 0;

  constructor(opts: MilTitanRigOptions) {
    this.group.name = 'mil-titan';
    this.group.visible = false;
    this.ready = this.load(opts).catch((e) => { console.warn('[mil-titan] not loaded', e); return false; });
    this.group.userData.fpEye = (out: THREE.Vector3, hide: boolean): THREE.Vector3 => this.fpEye(out, hide);
  }

  // ------------------------------------------------------------------ moves and stances
  play(name: string, force = false): boolean {
    if (!this.present || !MOVES[name]) return false;
    if (this.act && !force) return false;
    if (this.act) this.cancel();
    this.act = name; this.actT = 0; this.spinBase = this.yaw;
    return true;
  }
  cancel(): void { if (this.act && MOVES[this.act].keys.some(([, k]) => 'spin' in k)) this.yaw = this.spinBase; this.act = null; this.actT = 0; }
  get spinning(): boolean { return !!this.act && MOVES[this.act].keys.some(([, k]) => 'spin' in k); }
  /** the facing a spinning move started from (the kick's hits go that way) */
  get baseYaw(): number { return this.spinning ? this.spinBase : this.yaw; }
  stance(name: string, on: boolean): void { this.stWant[name] = on; }
  stanceK(name: string): number { return this.stW[name] ?? 0; }
  setRotor(on: boolean): void { this.rotorWant = on; }
  get sawReady(): boolean { return this.rotorK > 0.9; }

  /** the game's motion this tick: the gait, air and flight poses follow it */
  drive(dt: number, d: DriveIn): void {
    if (!this.present) return;
    const sp = d.vel.length();
    const air = d.air > 0.3 || d.flying;
    this.airK = clamp(this.airK + (air ? dt / 0.1 : -dt / 0.08), 0, 1);
    this.flyK = clamp(this.flyK + (d.flying && this.act !== 'dive' ? dt / 0.5 : -dt / 0.35), 0, 1);
    this.vy = d.vy;
    this.walkK += ((air ? 0 : clamp(sp / (GAIT.walkSpeed * 0.6), 0, 1)) - this.walkK) * Math.min(1, dt * 7);
    this.runK += ((air ? 0 : clamp((sp - GAIT.walkSpeed) / (GAIT.runSpeed - GAIT.walkSpeed), 0, 1)) - this.runK) * Math.min(1, dt * 6);
    if (sp > 0.4) {
      const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      const lx = (d.vel.x * c - d.vel.y * s) / sp, lz = (d.vel.x * s + d.vel.y * c) / sp;
      const k = Math.min(1, dt * 10);
      this.dirL.x += (lx - this.dirL.x) * k; this.dirL.y += (lz - this.dirL.y) * k;
      const l = this.dirL.length() || 1; this.dirL.divideScalar(l);
    }
    // flight lean / bank from the velocity in the body frame
    if (d.flying) {
      const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      const fwd = d.vel.x * s + d.vel.y * c, side = d.vel.x * c - d.vel.y * s;
      this.leanW = clamp(fwd / 30, -0.6, 1) * 26; this.bankW = clamp(side / 30, -1, 1) * -20;
    } else { this.leanW = 0; this.bankW = 0; }
    const rk = this.runK;
    const stride = (GAIT.stride + (GAIT.runStride - GAIT.stride) * rk) * Math.max(0.35, this.walkK) * Math.min(1, this.walkK * 3);
    const st = GAIT.stance + (GAIT.runStance - GAIT.stance) * rk;
    const dist = sp * dt;
    if (this.walkK > 0.02 && stride > 0.01 && this.airK < 0.5) this.phase = (this.phase + dist * st / stride) % 1;
    else if (dist < 1e-4) { const p = this.phase % 0.5; if (p > 0.02 && p < 0.48) this.phase = (this.phase + dt * 0.8) % 1; }
  }

  /** advance the move clock (the game reads hit tags between prev and now) */
  advance(dt: number): { prev: number; now: number } {
    const prev = this.actT;
    if (this.act) {
      this.actT += dt;
      if (this.actT >= MOVES[this.act].dur) { const was = this.act; this.cancel(); return { prev, now: MOVES[was].dur + 1e-6 }; }
    }
    return { prev, now: this.actT };
  }

  // ------------------------------------------------------------------ posing
  pose(dt: number): void {
    if (!this.present) return;
    this.clock += dt;
    for (const n in STANCES) {
      const w = this.stW[n] ?? 0, want = this.stWant[n] ? 1 : 0;
      this.stW[n] = clamp(w + (want > w ? dt / 0.2 : -dt / 0.22), 0, 1);
    }
    const P: Ch = {};
    const t = this.clock;
    const br = Math.sin(t * 1.4);
    P['torso.x'] = 0.8 * br; P['head.x'] = -0.6 * br; P['armR_upper.z'] = -1.4 * br; P['armL_upper.z'] = 1.0 * br; P['tailfan.x'] = 1.5 * Math.sin(t * 0.9);
    // stances (lighter while running / in the air: the arms drive and balance)
    const rk = this.runK;
    for (const n in this.stW) { const w = this.stW[n]; if (w > 0) addPose(STANCES[n], P, smooth(w) * (1 - 0.4 * rk) * (1 - 0.6 * this.airK)); }
    // walk / run: arms counter-swing, torso twist, lean into the run
    const wa = this.walkK, ph = this.phase * Math.PI * 2;
    if (wa > 0.001) {
      const sw = Math.sin(ph), fwd = Math.max(0, this.dirL.y);
      P['armR_upper.x'] = (P['armR_upper.x'] ?? 0) - (12 + 26 * rk) * wa * sw;
      P['armR_fore.x'] = (P['armR_fore.x'] ?? 0) - 18 * rk;
      P['armL_upper.x'] = (P['armL_upper.x'] ?? 0) + (6 + 14 * rk) * wa * sw;
      P['torso.y'] = (P['torso.y'] ?? 0) + (4 + 5 * rk) * wa * sw;
      P['torso.x'] = (P['torso.x'] ?? 0) + 3 * wa + 6 * rk * fwd;
      P.lean = (P.lean ?? 0) + GAIT.runLean * rk * fwd;
      P.bank = (P.bank ?? 0) + 5 * rk * this.dirL.x;
      P['tailfan.x'] = (P['tailfan.x'] ?? 0) + 8 * rk + 3 * wa * Math.abs(Math.cos(ph));
      P['head.y'] = (P['head.y'] ?? 0) - 3 * wa * sw;
    }
    // air: the jump tuck (legs reach down falling) or the flight pose
    if (this.airK > 0) {
      const tuck = clamp(0.45 + this.vy / 22, 0.15, 1);
      addPose(JUMP_POSE, P, this.airK * (1 - this.flyK) * tuck);
      if (this.airK * (1 - this.flyK) * (1 - tuck) > 0) P.air = (P.air ?? 0) + this.airK * (1 - this.flyK) * (1 - tuck);
      addPose(FLY_POSE, P, this.airK * this.flyK);
      if (this.flyK > 0) { const b = Math.sin(t * 2.1) * this.flyK; P['legL.y'] = (P['legL.y'] ?? 0) + 0.5 * b; P['legR.y'] = (P['legR.y'] ?? 0) - 0.5 * b; }
    }
    const k = dt > 0 ? Math.min(1, dt * 6) : 1;
    this.leanS += (this.leanW - this.leanS) * k; this.bankS += (this.bankW - this.bankS) * k;
    P.lean = (P.lean ?? 0) + this.leanS; P.bank = (P.bank ?? 0) + this.bankS;
    if (this.act) samplePose(MOVES[this.act].keys, this.actT, P);
    if (this.hurtK > 0) { P['torso.x'] = (P['torso.x'] ?? 0) - 8 * this.hurtK; P.lean = (P.lean ?? 0) - 5 * this.hurtK; this.hurtK = Math.max(0, this.hurtK - dt * 3); }
    for (const n in this.extra) P[n] = (P[n] ?? 0) + this.extra[n];
    this.extra = {};
    if (this.cut >= 0) {
      const rise = smooth((this.cut - 0.15) / 0.6), hero = smooth((this.cut - 0.7) / 0.3);
      for (const n in P) P[n] *= rise;
      addPose(KNEEL_POSE, P, 1 - rise);
      addPose(HERO_POSE, P, hero * (1 - smooth((this.cut - 0.98) / 0.02)));
    }
    for (const n in this.over) P[n] = (P[n] ?? 0) + this.over[n];
    this.last = P;
    this.apply(P);
  }

  private apply(P: Ch): void {
    const N = this.nodes;
    const g = (n: string, a: string): number => (P[`${n}.${a}`] ?? 0) * DEG;
    for (const n in N) {
      if (n === 'rotorL' || n === 'rotorR') continue;
      N[n].position.copy(this.restPos[n]);
      N[n].rotation.set(g(n, 'x'), g(n, 'y'), g(n, 'z'));
    }
    // raised arms: the arm nodes ride out and up a little (the shoulders sink into the torso otherwise)
    for (const n in ARM_SIDE) {
      const rx = -(P[`${n}.x`] ?? 0), up = clamp((rx - 30) / 100, 0, 1);
      N[n].position.x += ARM_SIDE[n] * 1.1 * up; N[n].position.y += 0.9 * up; N[n].position.z += 0.3 * up;
    }
    // whole body: spin, lean, bank, crouch, lunge, the gait's bob and sway
    const spin = (P.spin ?? 0) * DEG;
    if (this.spinning) this.yaw = this.spinBase + spin;
    this.group.rotation.set(0, this.yaw, 0);
    const wa = this.walkK, ph = this.phase * Math.PI * 2, rk = this.runK;
    const sit = GAIT.sit + (GAIT.runSit - GAIT.sit) * rk, bob = GAIT.bob + (GAIT.runBob - GAIT.bob) * rk;
    const pel = N.pelvis;
    pel.position.y -= (P.crouch ?? 0) + sit * wa + bob * wa * (0.5 + 0.5 * Math.cos(2 * ph));
    pel.position.y += P.rise ?? 0;
    pel.position.z += P.lunge ?? 0;
    pel.position.x -= GAIT.sway * wa * (1 - 0.5 * rk) * Math.cos(ph);
    pel.rotation.z += -2 * wa * Math.cos(ph) * DEG - (P.bank ?? 0) * DEG;
    pel.rotation.y += 3 * wa * Math.sin(ph) * DEG;
    pel.rotation.x += (P.lean ?? 0) * DEG;
    this.legsIK(P, wa);
    // the shield stays upright in the world (an arm that is raised, swung across or spun would lay it flat): its world
    // turn is the body's yaw plus the torso's and the arm's yaw; the 'shield.x' / 'shield.z' channels tilt it on purpose
    this.group.updateMatrixWorld(true);
    N.armL_fore.getWorldQuaternion(_q1).invert();
    _q2.setFromAxisAngle(_v.set(0, 1, 0), this.yaw + g('torso', 'y') + g('armL_upper', 'y') * 0.9);
    N.shield.quaternion.copy(_q1.multiply(_q2)).multiply(_q2.setFromEuler(new THREE.Euler(g('shield', 'x'), 0, g('shield', 'z'))));
    this.placeRotors();
    if (this.headHidden) N.head.scale.setScalar(0.001); else N.head.scale.setScalar(1);
  }

  /** two-bone IK in each leg's sagittal plane (the boot is part of the shin): planted feet or a swing arc along the
   *  direction of travel; in the air the feet hang from the hips; leg channels move the sole target (kicks, the knee) */
  private legsIK(P: Ch, wa: number): void {
    const N = this.nodes, pel = N.pelvis;
    const rk = this.runK;
    const stride = (GAIT.stride + (GAIT.runStride - GAIT.stride) * rk) * Math.max(0.35, wa) * Math.min(1, wa * 3);
    const st = GAIT.stance + (GAIT.runStance - GAIT.stance) * rk, lift = GAIT.lift + (GAIT.runLift - GAIT.lift) * rk;
    pel.updateMatrix();
    const inv = _q1.copy(pel.quaternion).invert();
    const air = clamp(P.air ?? 0, 0, 1) + (this.airK > 0.5 && this.flyK > 0.3 ? 1 : 0);
    for (const L of this.legs) {
      const p = ((this.phase + (L.side === 'L' ? 0 : 0.5)) % 1 + 1) % 1;
      let fz: number, fy = 0;
      if (p < st) fz = stride / 2 - stride * (p / st);
      else { const u = (p - st) / (1 - st); fz = -stride / 2 + stride * smooth(u); fy = lift * Math.sin(Math.PI * u) * Math.min(1, wa * 2); }
      const down = (p < st || wa < 0.02) && this.airK < 0.5;
      if (down && !L.down && wa > 0.05 && this.onFoot) {
        const at = new THREE.Vector3(L.sole.x, 0, L.sole.z + fz * this.dirL.y);
        this.group.localToWorld(at);
        this.onFoot(L.side, at);
      }
      L.down = down;
      const lx = P[`leg${L.side}.x`] ?? 0, ly = P[`leg${L.side}.y`] ?? 0, lz = P[`leg${L.side}.z`] ?? 0;
      const k3 = Math.min(1, wa * 3);
      const target = _v.set(L.sole.x + lx + this.dirL.x * fz * k3, fy + ly, L.sole.z + this.dirL.y * fz * k3 + (P.lunge ?? 0) * 0.35 + lz);
      if (this.airK > 0) {
        // hanging from the hip in the pelvis frame (leans with the body), the knee a touch bent
        const hang = _v2.set(L.hip.x + L.lat0 + lx, L.hip.y - (L.l1 + L.l2) * 0.95 + ly, L.hip.z + 0.3 + lz).applyMatrix4(pel.matrix);
        target.lerp(hang, clamp(this.airK * Math.max(air, 0.6), 0, 1));
      }
      const hip = _v2.copy(L.hip).applyMatrix4(pel.matrix);
      const d = target.sub(hip).applyQuaternion(inv);
      const dy = d.y, dz = d.z;
      let D = Math.hypot(dy, dz);
      D = clamp(D, Math.abs(L.l1 - L.l2) + 0.05, (L.l1 + L.l2) * 0.9995);
      const phi = Math.atan2(dz, -dy);
      const al = Math.acos(clamp((L.l1 * L.l1 + D * D - L.l2 * L.l2) / (2 * L.l1 * D), -1, 1));
      const be = Math.acos(clamp((L.l2 * L.l2 + D * D - L.l1 * L.l1) / (2 * L.l2 * D), -1, 1));
      const ta = phi + al, sa = phi - be; // knees forward
      const th = N[L.thigh], sh = N[L.shin];
      th.rotation.x = -(ta - L.a1);
      sh.rotation.x = -((sa - L.a2) - (ta - L.a1));
      th.rotation.z = Math.atan2(d.x - L.lat0, Math.max(1, Math.hypot(dy, dz)));
      sh.rotation.z = 0;
    }
  }

  /** rotors: on the back at rest; FLIGHT: up on a mast over the head, spinning (a blur disc); ROTOR BLADES: re-parented
   *  to the saw hub on the crane forearm, spinning as a saw (a smaller blur disc there) */
  private placeRotors(): void {
    const N = this.nodes, dt = 1 / 60;
    this.rotorK = clamp(this.rotorK + ((this.rotorWant && this.flyK < 0.05) ? dt / 0.35 : -dt / 0.3), 0, 1);
    this.sawSpin = (this.sawSpin + dt * SAW.rps * Math.PI * 2 * smooth(this.rotorK)) % (Math.PI * 2);
    this.flySpin = (this.flySpin + dt * FLY_RPS * Math.PI * 2 * smooth(this.flyK)) % (Math.PI * 2);
    this.group.updateMatrixWorld(true);
    const torso = N.torso;
    const fk = smooth(this.flyK), sk = smooth(this.rotorK);
    for (const [i, n] of (['rotorL', 'rotorR'] as const).entries()) {
      const node = N[n], ax = this.rotorAxis[n];
      // home (torso frame): rest, or on the mast spinning about its own axis
      _p1.copy(this.restPos[n]).lerp(_v.copy(MAST).sub(this.pivots.torso), fk);
      _q1.setFromAxisAngle(ax, this.flySpin * fk + (fk > 0 ? i * Math.PI : 0) * fk);
      _s1.setScalar(1);
      if (sk <= 1e-3) {
        if (node.parent !== torso) torso.add(node);
        node.position.copy(_p1); node.quaternion.copy(_q1); node.scale.copy(_s1);
        continue;
      }
      // the saw: in the hub's frame (child of the crane forearm): the rotor's axis turned onto the arm's outward axis,
      // spinning; blended from home expressed in the hub's frame
      if (node.parent !== this.sawHub) this.sawHub.add(node);
      _m1.compose(_p1, _q1, _s1).premultiply(torso.matrixWorld);
      _m2.copy(this.sawHub.matrixWorld).invert().multiply(_m1);
      _m2.decompose(_p1, _q1, _s1);
      _q2.setFromAxisAngle(_v.set(-1, 0, 0), this.sawSpin + i * Math.PI / 2).multiply(_q1.clone().setFromUnitVectors(ax, _v2.set(-1, 0, 0)));
      _p2.set(0, 0, 0); _s2.setScalar(SAW.scale);
      node.position.copy(_p1.lerp(_p2, sk)); node.quaternion.copy(_q1.slerp(_q2, sk)); node.scale.copy(_s1.lerp(_s2, sk));
    }
    // blur discs: [0] the flight rotor over the head, [1] the saw
    const [dF, dS] = this.discs;
    if (dF) {
      dF.visible = fk > 0.6;
      if (dF.visible) { dF.position.copy(MAST).sub(this.pivots.torso); dF.rotation.z += 0.3; (dF.material as THREE.MeshBasicMaterial).opacity = 0.45 * fk; }
    }
    if (dS) {
      dS.visible = sk > 0.7;
      if (dS.visible) { dS.rotation.z = this.sawSpin * 0.5; (dS.material as THREE.MeshBasicMaterial).opacity = 0.65 * sk; }
    }
  }

  // ------------------------------------------------------------------ points
  /** a named point in WORLD space */
  point(name: string, out = new THREE.Vector3()): THREE.Vector3 {
    if (!this.present) return this.group.getWorldPosition(out);
    this.group.updateMatrixWorld(true);
    if (name === 'chest') return this.nodes.torso.localToWorld(out.set(0, 4, 2.4));
    if (name === 'saw') return this.sawHub.getWorldPosition(out);
    if (name === 'mast') return this.nodes.torso.localToWorld(out.copy(MAST).sub(this.pivots.torso));
    if (name === 'eyes') { const e = this.pts.eye0; return this.nodes.head.localToWorld(out.copy(e).sub(this.pivots.head)); }
    if (name.startsWith('tail')) { const i = Number(name.slice(4)) || 0; return this.nodes.tailfan.localToWorld(out.copy(this.tails[i % this.tails.length]).sub(this.pivots.tailfan)); }
    if (name === 'shieldOut') {
      const o = this.pts.shieldOut; this.nodes.shield.getWorldQuaternion(_q2);
      return out.copy(o).applyQuaternion(_q2).normalize();
    }
    const node = POINT_NODE[name], p = this.pts[name];
    if (!node || !p) return this.group.getWorldPosition(out);
    return this.nodes[node].localToWorld(out.copy(p).sub(this.pivots[node]));
  }
  /** the foot's world point (the sole under the boot) */
  sole(side: 'L' | 'R', out: THREE.Vector3): THREE.Vector3 { return this.point(side === 'L' ? 'soleL' : 'soleR', out); }

  fpEye(out: THREE.Vector3, hide: boolean): THREE.Vector3 {
    this.headHidden = false;
    if (this.nodes.head) this.nodes.head.scale.setScalar(1);
    // a little above and in front of the eyes (at the eyes the chest's chevron plate filled the lower frame)
    this.point('eyes', out);
    out.x += Math.sin(this.yaw) * 2.6; out.z += Math.cos(this.yaw) * 2.6; out.y += 1.4;
    this.headHidden = hide;
    if (hide && this.nodes.head) this.nodes.head.scale.setScalar(0.001);
    return out;
  }

  // ------------------------------------------------------------------ loading
  private async load(o: MilTitanRigOptions): Promise<boolean> {
    const [jr, gr] = await Promise.all([fetch(o.jsonUrl), fetch(o.url)]);
    if (!jr.ok || !gr.ok) return false;
    if ((jr.headers.get('content-type') ?? '').includes('html') || (gr.headers.get('content-type') ?? '').includes('html')) return false;
    const J = JSON.parse(await jr.text()) as ModelJson;
    const buf = await gr.arrayBuffer();
    if (buf.byteLength < 12 || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') return false;
    this.bytes = buf.byteLength;
    const gltf = await new GLTFLoader().parseAsync(buf, o.url.replace(/[^/]*$/, ''));
    const root = gltf.scene;
    let map: THREE.Texture | null = null;
    root.traverse((x) => {
      if (J.groups[x.name]) this.nodes[x.name] = x;
      const m = x as THREE.Mesh;
      if (m.isMesh) {
        const sm = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
        if (!map && sm?.map) map = sm.map;
        if (!this.nodes[x.name] && m.parent && J.groups[m.parent.name]) this.nodes[m.parent.name] = m.parent;
      }
    });
    const need = ['pelvis', 'torso', 'head', 'armR_upper', 'armR_fore', 'armL_upper', 'armL_fore', 'shield', 'rotorL', 'rotorR', 'legL_upper', 'legL_lower', 'legR_upper', 'legR_lower', 'tailfan'];
    for (const n of need) if (!this.nodes[n]) { console.warn('[mil-titan] missing group', n); return false; }
    if (!map) return false;
    (map as THREE.Texture).colorSpace = THREE.SRGBColorSpace; (map as THREE.Texture).anisotropy = 4;
    const mat = new ModelMaterial(map, o.cel);
    mat.sat.value = 1.12;
    let tris = 0, meshes = 0;
    root.traverse((x) => {
      const m = x as THREE.Mesh;
      if (!m.isMesh) return;
      const old = m.material as THREE.Material; if (old !== mat) old.dispose?.();
      m.material = mat; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; meshes++;
      const g = m.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    });
    this.tris = tris; this.meshes = meshes;
    for (const n in J.groups) this.pivots[n] = new THREE.Vector3(...J.groups[n].pivot);
    for (const n in this.nodes) { const x = this.nodes[n]; x.rotation.set(0, 0, 0); x.scale.set(1, 1, 1); this.restPos[n] = x.position.clone(); }
    const pt = (k: string): THREE.Vector3 => new THREE.Vector3(...(J.points[k] as number[]));
    for (const k of ['soleL', 'soleR', 'hookTip', 'hook', 'rotorHubL', 'rotorHubR', 'head', 'muzzle', 'shieldCentre', 'shieldOut', 'cannonMuzzle', 'fistL']) if (J.points[k]) this.pts[k] = pt(k);
    const eyes = J.points.eyes as number[][];
    this.pts.eye0 = eyes ? new THREE.Vector3((eyes[0][0] + eyes[1][0]) / 2, (eyes[0][1] + eyes[1][1]) / 2, (eyes[0][2] + eyes[1][2]) / 2) : this.pts.head.clone();
    // the nine-tube salvo: the eight fan tips plus the middle one
    this.tails = ((J.points.tailfanTips as number[][]) ?? []).map((a) => new THREE.Vector3(...a));
    if (this.tails.length === 8) this.tails.splice(4, 0, this.tails[3].clone().lerp(this.tails[4], 0.5).add(new THREE.Vector3(0, 0.6, -0.3)));
    if (!this.tails.length) this.tails.push(this.pivots.tailfan.clone());
    this.rotorAxis.rotorL = J.points.rotorAxisL ? pt('rotorAxisL').normalize() : new THREE.Vector3(0, 1, 0);
    this.rotorAxis.rotorR = J.points.rotorAxisR ? pt('rotorAxisR').normalize() : new THREE.Vector3(0, 1, 0);
    // legs: lengths and rest angles in the sagittal (y, z) plane; the effector is the sole (no ankle: the boot is fused)
    for (const side of ['L', 'R'] as const) {
      const hipP = this.pivots[`leg${side}_upper`], kneeP = this.pivots[`leg${side}_lower`], sole = this.pts[`sole${side}`];
      const r1 = kneeP.clone().sub(hipP), r2 = sole.clone().sub(kneeP);
      this.legs.push({ side, thigh: `leg${side}_upper`, shin: `leg${side}_lower`, l1: Math.hypot(r1.y, r1.z), l2: Math.hypot(r2.y, r2.z),
        a1: Math.atan2(r1.z, -r1.y), a2: Math.atan2(r2.z, -r2.y), hip: hipP.clone().sub(this.pivots.pelvis), sole: sole.clone(), lat0: sole.x - hipP.x, down: true });
    }
    // the saw hub on the crane forearm (part way down, pushed out to its outer side)
    const el = this.pivots.armR_fore, tip = this.pts.hookTip;
    const hubM = el.clone().lerp(tip, SAW.hubAlong).add(new THREE.Vector3(-SAW.out, 0, 0));
    this.sawHub.name = 'mil-titan:saw-hub';
    this.sawHub.position.copy(hubM).sub(el);
    this.nodes.armR_fore.add(this.sawHub);
    // blur discs (two extra draw calls, shown only while a rotor spins)
    const dmat = (): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ map: discTexture(), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    // (Euler XYZ: rotation.z spins the circle in its own plane, then x / y lay it flat / turn it side-on)
    const dF = new THREE.Mesh(new THREE.CircleGeometry(1, 48), dmat()); dF.scale.setScalar(10.5); dF.rotation.x = -Math.PI / 2;
    const dS = new THREE.Mesh(new THREE.CircleGeometry(1, 40), dmat()); dS.scale.setScalar(10.5 * SAW.scale); dS.rotation.y = Math.PI / 2;
    for (const d of [dF, dS]) { d.visible = false; d.renderOrder = 2; d.frustumCulled = false; d.castShadow = false; }
    dF.name = 'mil-titan:flight-disc'; dS.name = 'mil-titan:saw-disc';
    this.nodes.torso.add(dF);
    this.sawHub.add(dS);
    this.discs = [dF, dS];
    this.group.add(root);
    this.height = J.height_m ?? 29;
    this.present = true;
    this.pose(0);
    return true;
  }
}

/** the rotor blur: a faint fill, streaks and a bright rim (canvas texture, made once) */
let discTex: THREE.Texture | null = null;
function discTexture(): THREE.Texture {
  if (discTex) return discTex;
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!;
  const r = N / 2;
  const grd = g.createRadialGradient(r, r, r * 0.08, r, r, r);
  grd.addColorStop(0, 'rgba(230,235,240,0)'); grd.addColorStop(0.5, 'rgba(220,225,235,0.08)');
  grd.addColorStop(0.85, 'rgba(255,200,90,0.28)'); grd.addColorStop(0.95, 'rgba(255,240,200,0.8)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, N, N);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; g.strokeStyle = 'rgba(255,235,190,0.22)'; g.lineWidth = 6; g.beginPath(); g.arc(r, r, r * 0.72, a, a + 0.9); g.stroke(); }
  discTex = new THREE.CanvasTexture(c); discTex.colorSpace = THREE.SRGBColorSpace;
  return discTex;
}
