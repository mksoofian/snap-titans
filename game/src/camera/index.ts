/**
 * Camera director: `createDirector(camera)`. Plays a shot list (keyframed position, look-at target, field of view and
 * roll, with easing), cuts and blends between shots, adds hand-held drift and trauma shake, and runs hit-stop.
 *
 *   const dir = createDirector(camera);
 *   dir.play([
 *     { name: 'wide', at: 0, dur: 1.2, from: { pos: [30, 4, 30], look: [0, 6, 0], fov: 40 }, to: { pos: [22, 3, 18] }, ease: inOutCubic },
 *     { name: 'orbit', at: 1.2, dur: 2, blend: 0.3, orbit: { center: () => hero.position, radius: 18, height: 6, from: 30, to: 120 } },
 *     { name: 'push', at: 3.2, dur: 1.5, frame: hero, from: { pos: [0, 4, 14], look: [0, 6, 0], fov: 32 }, to: { pos: [0, 5, 9], fov: 26 }, handheld: 0.5 },
 *   ], { beats: [{ t: 2.4, shake: 0.5, hitStop: 0.08 }] });
 *   // every frame (real dt):  const k = dir.update(dt);  simulate(dt * k);
 *
 * A shot is a pure function of time (seek(t) gives the same frame in any order); shake is layered on top and is
 * deterministic from the dt sequence (seeded noise, no wall clock). Positions and targets may be vectors, [x,y,z]
 * or functions `(out, s) => out` (s = seconds into the shot) to follow moving things. With `frame`, they are in that
 * object's local frame (position + rotation, scale ignored), which is how orbit and chase shots stay glued on.
 */
import * as THREE from 'three';
import { noise1 } from '../core/rng';
import { inOutCubic, smoothstep, type Ease } from '../core/ease';

export type Vec = THREE.Vector3 | readonly [number, number, number] | ((out: THREE.Vector3, s: number) => THREE.Vector3);
export interface CamPose { pos?: Vec; look?: Vec; fov?: number; /** degrees, positive tilts the horizon clockwise */ roll?: number }
export interface CamKey extends CamPose { /** seconds into the shot */ t: number; /** easing used to arrive at this key */ ease?: Ease }
export interface Orbit {
  center: Vec; radius: number; height: number;
  /** azimuth in degrees (0 = on +Z of the centre, 90 = on +X), eased from -> to over the shot */
  from: number; to: number; ease?: Ease;
  /** radius and height at the end (default: same) */ radius2?: number; height2?: number;
  /** look point relative to the centre (default [0, 0, 0]) */ look?: readonly [number, number, number];
  /** field of view at the start and end (default: the previous shot's end fov, resolved once in play()) */ fov?: number; fov2?: number;
}
export interface Shot {
  name?: string;
  /** start time in the list (default: when the previous shot ends) */
  at?: number;
  dur: number;
  /** two-key shorthand: from at 0, to at dur, eased by `ease` */
  from?: CamPose; to?: CamPose; ease?: Ease;
  keys?: CamKey[];
  orbit?: Orbit;
  /** pos / look (and orbit) are in this object's local frame */
  frame?: THREE.Object3D | (() => THREE.Object3D);
  /** use only the frame's yaw (keeps the horizon level when the subject tilts) */
  yawOnly?: boolean;
  /** seconds to blend in from the previous shot (0 or missing = hard cut) */
  blend?: number; blendEase?: Ease;
  /** hand-held drift 0..1 */
  handheld?: number;
  /** called when the shot starts during update() (not on seek) */
  on?: () => void;
}
export interface Beat { t: number; shake?: number; shakeDecay?: number; hitStop?: number; fn?: () => void }
export interface PlayOpts { beats?: Beat[]; onEnd?: () => void; /** start time (default 0) */ from?: number }

const UP = new THREE.Vector3(0, 1, 0);

/** fov0: the fov a shot uses where it sets none (the previous shot's end fov), so seek(t) never reads the live camera */
interface Compiled { shot: Shot; at: number; end: number; keys: CamKey[]; fov0: number }

/** Shots are authored for 16:9. On a narrower canvas keep the authored horizontal view (portrait stays readable). */
export function fitFov(fov: number, aspect: number): number {
  const ref = 16 / 9;
  if (!(aspect > 0) || aspect >= ref) return fov;
  return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) * ref / aspect));
}

export class Director {
  readonly camera: THREE.PerspectiveCamera;
  /** false: the director leaves the camera alone (gameplay owns it). play() turns it on. */
  active = false;
  /** shot-list clock in seconds */
  time = 0;
  private list: Compiled[] = [];
  private beats: Beat[] = [];
  private onEnd: (() => void) | undefined;
  private ended = false;
  // shake and hit-stop
  private trauma = 0; private traumaDecay = 3; private shakeClock = 0;
  private stopLeft = 0; private stopScale = 0.05; private stopRecover = 0;
  /** extra global hand-held drift added to every shot (0..1) */
  handheld = 0;
  /** shake strength multiplier (accessibility / taste) */
  shakeScale = 1;
  // scratch
  private pA = new THREE.Vector3(); private lA = new THREE.Vector3(); private qA = new THREE.Quaternion();
  private pB = new THREE.Vector3(); private lB = new THREE.Vector3(); private qB = new THREE.Quaternion();
  private t1 = new THREE.Vector3(); private t2 = new THREE.Vector3(); private m = new THREE.Matrix4(); private fq = new THREE.Quaternion(); private fp = new THREE.Vector3();
  private e = new THREE.Euler(); private dq = new THREE.Quaternion(); private fwd = new THREE.Vector3();
  private evalFov = 40;

  constructor(camera: THREE.PerspectiveCamera) { this.camera = camera; }

  /** Play a shot list from its start. Beats fire shakes, hit-stops and callbacks at their times. */
  play(shots: Shot[], o: PlayOpts = {}): this {
    let t = 0;
    this.list = shots.map((s) => {
      const at = s.at ?? t;
      t = at + s.dur;
      return { shot: s, at, end: at + s.dur, keys: compileKeys(s), fov0: 0 };
    }).sort((a, b) => a.at - b.at);
    // resolve every missing fov once, from the shot before (the first falls back to the camera at play time)
    let fovPrev = this.camera.fov;
    for (const c of this.list) {
      const o = c.shot.orbit;
      c.fov0 = o?.fov ?? fovPrev;
      let last: number | undefined;
      for (const k of c.keys) if (k.fov !== undefined) last = k.fov;
      fovPrev = last ?? (o ? (o.fov2 ?? o.fov ?? fovPrev) : fovPrev);
    }
    this.beats = (o.beats ?? []).slice().sort((a, b) => a.t - b.t);
    this.onEnd = o.onEnd; this.ended = false;
    this.active = true;
    this.time = o.from ?? 0;
    const first = this.indexAt(this.time);
    if (first >= 0) this.list[first].shot.on?.();
    this.apply();
    return this;
  }

  /** Cut straight to one shot now. */
  cut(shot: Shot): this { return this.play([{ ...shot, at: 0, blend: 0 }]); }

  /** Blend from wherever the camera is now into a shot over `sec` seconds. */
  blendTo(shot: Shot, sec = 0.5, ease: Ease = inOutCubic): this {
    const c = this.camera;
    c.updateMatrixWorld();
    const p = c.position.clone(), l = c.getWorldDirection(new THREE.Vector3()).multiplyScalar(20).add(p);
    const hold: Shot = { name: 'hold', at: 0, dur: sec, from: { pos: p, look: l, fov: c.fov } };
    return this.play([hold, { ...shot, at: 0, blend: sec, blendEase: ease }]);
  }

  /** Clear shake, hit-stop and the noise clock (a fresh, repeatable start). */
  reset(): void { this.trauma = 0; this.shakeClock = 0; this.stopLeft = 0; this.stopRecover = 0; }

  /** Stop driving the camera (it stays where it is). */
  release(): void { this.active = false; }
  get duration(): number { return this.list.length ? Math.max(...this.list.map((c) => c.end)) : 0; }
  get shotName(): string { const i = this.indexAt(this.time); return i >= 0 ? (this.list[i].shot.name ?? `#${i}`) : ''; }

  /** Trauma shake: amount ~0.3 a dock, ~0.6 a landing, 1 a huge slam. decay per second (default 3). */
  shake(amount: number, decay = 3): void { this.trauma = Math.min(1.4, this.trauma + amount); this.traumaDecay = decay; }
  /** Freeze time for `sec` (sim dt is multiplied by `timeScale`), then ease back over 40 ms. */
  hitStop(sec = 0.075, scale = 0.04): void { this.stopLeft = Math.max(this.stopLeft, sec); this.stopScale = scale; this.stopRecover = 0.04; }
  /** The current simulation time scale (hit-stop). */
  get timeScale(): number {
    if (this.stopLeft > 0) return this.stopScale;
    if (this.stopRecover > 0) return this.stopScale + (1 - this.stopScale) * smoothstep(1 - this.stopRecover / 0.04);
    return 1;
  }

  /**
   * Advance by real dt: shot clock (scaled by hit-stop), beats, shake. Returns the time scale for the simulation
   * this frame. Safe to call when inactive (shake and hit-stop still run; the camera is only shaken).
   */
  update(dt: number): number {
    const k = this.timeScale;
    if (this.stopLeft > 0) this.stopLeft = Math.max(0, this.stopLeft - dt);
    else if (this.stopRecover > 0) this.stopRecover = Math.max(0, this.stopRecover - dt);
    this.shakeClock += dt;
    this.trauma *= Math.exp(-this.traumaDecay * dt);
    if (this.trauma < 0.002) this.trauma = 0;
    if (this.active) {
      const t0 = this.time, t1 = t0 + dt * k;
      this.time = t1;
      for (const c of this.list) if (c.at > t0 && c.at <= t1) c.shot.on?.();
      for (const b of this.beats) if (b.t > t0 && b.t <= t1) {
        if (b.shake) this.shake(b.shake, b.shakeDecay);
        if (b.hitStop) this.hitStop(b.hitStop);
        b.fn?.();
      }
      this.apply();
      if (!this.ended && this.list.length && t1 >= this.duration) { this.ended = true; this.onEnd?.(); }
    } else if (this.trauma > 0) {
      this.addShake();
    }
    return k;
  }

  /** Jump the shot clock (no beats, no shot callbacks): for scrubbing and captures. */
  seek(t: number): void { this.time = t; this.active = true; this.apply(); }

  /** Evaluate the shot list at time t into pos / quaternion; returns the fov. Pure. */
  evaluate(t: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): number {
    const i = this.indexAt(t);
    if (i < 0) { outPos.copy(this.camera.position); outQuat.copy(this.camera.quaternion); return this.camera.fov; }
    const c = this.list[i];
    let fov = this.evalShot(c, t, outPos, outQuat);
    const bl = c.shot.blend ?? 0;
    if (bl > 0 && i > 0 && t < c.at + bl) {
      const prev = this.list[i - 1];
      const fovP = this.evalShot(prev, t, this.pB, this.qB);
      const w = (c.shot.blendEase ?? inOutCubic)((t - c.at) / bl);
      outPos.lerpVectors(this.pB, outPos, w);
      outQuat.slerpQuaternions(this.qB, outQuat, w);
      fov = fovP + (fov - fovP) * w;
    }
    return fov;
  }

  private indexAt(t: number): number {
    let idx = -1;
    for (let i = 0; i < this.list.length; i++) if (this.list[i].at <= t + 1e-9) idx = i;
    return idx === -1 && this.list.length ? 0 : idx;
  }

  private evalShot(c: Compiled, t: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): number {
    const s = Math.max(0, t - c.at), sh = c.shot;
    let roll = 0, fov = c.fov0;
    const pos = this.pA, look = this.lA;
    if (sh.orbit) {
      const o = sh.orbit, k = (o.ease ?? inOutCubic)(c.end > c.at ? s / (c.end - c.at) : 1);
      if (o.fov !== undefined) fov = o.fov + ((o.fov2 ?? o.fov) - o.fov) * k;
      const az = THREE.MathUtils.degToRad(o.from + (o.to - o.from) * k);
      const r = o.radius + ((o.radius2 ?? o.radius) - o.radius) * k, h = o.height + ((o.height2 ?? o.height) - o.height) * k;
      resolve(o.center, this.t1, s);
      pos.set(this.t1.x + Math.sin(az) * r, this.t1.y + h, this.t1.z + Math.cos(az) * r);
      look.copy(this.t1);
      if (o.look) look.x += o.look[0], look.y += o.look[1], look.z += o.look[2];
    }
    if (c.keys.length) {
      if (channel(c.keys, 'pos', s, pos, this.t1, this.t2) === false && !sh.orbit) pos.copy(this.camera.position);
      if (channel(c.keys, 'look', s, look, this.t1, this.t2) === false && !sh.orbit) look.copy(pos).add(this.fwd.set(0, 0, -10));
      fov = numChannel(c.keys, 'fov', s, fov);
      roll = numChannel(c.keys, 'roll', s, 0);
    }
    if (sh.frame) {
      const f = typeof sh.frame === 'function' ? sh.frame() : sh.frame;
      f.updateWorldMatrix(true, false);
      f.matrixWorld.decompose(this.fp, this.fq, this.t1);
      if (sh.yawOnly) { this.e.setFromQuaternion(this.fq, 'YXZ'); this.fq.setFromAxisAngle(UP, this.e.y); }
      pos.applyQuaternion(this.fq).add(this.fp);
      look.applyQuaternion(this.fq).add(this.fp);
    }
    // orientation
    this.m.lookAt(pos, look, UP);
    outQuat.setFromRotationMatrix(this.m);
    if (roll) outQuat.multiply(this.dq.setFromAxisAngle(this.fwd.set(0, 0, 1), THREE.MathUtils.degToRad(-roll)));
    // hand-held drift: smooth, deterministic in t
    const hh = (sh.handheld ?? 0) + this.handheld;
    if (hh > 0) {
      const a = THREE.MathUtils.degToRad(0.7) * hh;
      this.e.set(noise1(t * 0.9, 11) * a, noise1(t * 0.7, 23) * a, noise1(t * 0.5, 37) * a * 0.5, 'YXZ');
      outQuat.multiply(this.dq.setFromEuler(this.e));
      pos.x += noise1(t * 0.6, 41) * 0.12 * hh; pos.y += noise1(t * 0.6, 43) * 0.08 * hh;
    }
    outPos.copy(pos);
    return fov;
  }

  private addShake(): void {
    const tr = this.trauma * this.shakeScale;
    if (tr <= 0) return;
    const k = tr * tr, t = this.shakeClock * 24;
    const a = THREE.MathUtils.degToRad(2.2) * k;
    this.e.set(noise1(t, 101) * a, noise1(t, 202) * a, noise1(t * 0.8, 303) * a * 1.4, 'YXZ');
    this.camera.quaternion.multiply(this.dq.setFromEuler(this.e));
    this.fwd.set(noise1(t, 404), noise1(t, 505), 0).multiplyScalar(0.5 * k).applyQuaternion(this.camera.quaternion);
    this.camera.position.add(this.fwd);
  }

  private apply(): void {
    const c = this.camera;
    const fov = fitFov(this.evaluate(this.time, c.position, c.quaternion), c.aspect);
    if (Math.abs(fov - c.fov) > 1e-4) { c.fov = fov; c.updateProjectionMatrix(); }
    this.evalFov = fov;
    this.addShake();
    c.updateMatrixWorld();
  }
}

function compileKeys(s: Shot): CamKey[] {
  if (s.keys?.length) return s.keys.slice().sort((a, b) => a.t - b.t);
  const out: CamKey[] = [];
  if (s.from) out.push({ ...s.from, t: 0 });
  if (s.to) out.push({ ...s.to, t: s.dur, ease: s.ease ?? inOutCubic });
  return out;
}

function resolve(v: Vec, out: THREE.Vector3, s: number): THREE.Vector3 {
  if (typeof v === 'function') return v(out, s);
  if (v instanceof THREE.Vector3) return out.copy(v);
  const a = v as readonly number[];
  return out.set(a[0], a[1], a[2]);
}

/** Interpolate a vector channel between the keys that define it. Returns false if no key defines it. */
function channel(keys: CamKey[], ch: 'pos' | 'look', s: number, out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): boolean {
  let prev: CamKey | null = null, next: CamKey | null = null;
  for (const k of keys) {
    if (k[ch] === undefined) continue;
    if (k.t <= s) prev = k; else { next = k; break; }
  }
  if (!prev && !next) return false;
  if (!prev) { resolve(next![ch]!, out, s); return true; }
  if (!next) { resolve(prev[ch]!, out, s); return true; }
  const w = (next.ease ?? inOutCubic)((s - prev.t) / Math.max(1e-6, next.t - prev.t));
  resolve(prev[ch]!, a, s); resolve(next[ch]!, b, s);
  out.lerpVectors(a, b, w);
  return true;
}
function numChannel(keys: CamKey[], ch: 'fov' | 'roll', s: number, dflt: number): number {
  let prev: CamKey | null = null, next: CamKey | null = null;
  for (const k of keys) {
    if (k[ch] === undefined) continue;
    if (k.t <= s) prev = k; else { next = k; break; }
  }
  if (!prev && !next) return dflt;
  if (!prev) return next![ch]!;
  if (!next) return prev[ch]!;
  const w = (next.ease ?? inOutCubic)((s - prev.t) / Math.max(1e-6, next.t - prev.t));
  return prev[ch]! + (next[ch]! - prev[ch]!) * w;
}

// ---------------------------------------------------------------- helpers for shot lists

/** A function Vec reading an object's world position plus an offset (world axes). */
export function follow(obj: THREE.Object3D, offset: readonly [number, number, number] = [0, 0, 0]): (out: THREE.Vector3) => THREE.Vector3 {
  return (out) => { obj.updateWorldMatrix(true, false); return out.setFromMatrixPosition(obj.matrixWorld).add({ x: offset[0], y: offset[1], z: offset[2] } as THREE.Vector3); };
}
/** A function Vec reading a point in an object's local frame (e.g. a spot on a machine's armour). */
export function onObject(obj: THREE.Object3D, local: readonly [number, number, number]): (out: THREE.Vector3) => THREE.Vector3 {
  return (out) => { obj.updateWorldMatrix(true, false); return out.set(local[0], local[1], local[2]).applyMatrix4(obj.matrixWorld); };
}
/** Linear blend of two Vecs (for "between the two docking parts"). */
export function mid(a: Vec, b: Vec, k = 0.5): (out: THREE.Vector3, s: number) => THREE.Vector3 {
  const ta = new THREE.Vector3(), tb = new THREE.Vector3();
  return (out, s) => out.lerpVectors(resolve(a, ta, s), resolve(b, tb, s), k);
}

export function createDirector(camera: THREE.PerspectiveCamera): Director { return new Director(camera); }
