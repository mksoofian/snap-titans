/**
 * Tiny keyframe tracks: numbers, Vector3 and Quaternion over time, each segment with its own easing, sampled at any t
 * (pure: no clock, no state). The assembly sequence and the camera director use these.
 *
 *   const y = new NumTrack(0).key(0.5, 12, outBack).key(1.2, 10);   y.at(0.8)
 *   const p = new VecTrack([0, 2, 9]).key(1, [4, 3, 6], inOutCubic); p.at(0.4, outVec)
 *   const q = new QuatTrack().keyEuler(0.6, [0, 90, 0]);              q.at(0.3, outQuat)
 *   const cues = new Events<SfxCue>().at(0.8, 'servo').at(2.4, 'lock'); cues.crossed(t0, t1, (cue, t) => ...)
 *
 * A key's easing shapes the segment that ARRIVES at that key. Before the first key a track holds the first value,
 * after the last it holds the last.
 */
import * as THREE from 'three';
import { inOutCubic, type Ease } from './ease';

export type Vec3Like = THREE.Vector3 | readonly [number, number, number];

interface Key<T> { t: number; v: T; ease: Ease }

abstract class Track<T> {
  protected keys: Key<T>[] = [];
  /** Duration covered by the keys (time of the last key). */
  get end(): number { return this.keys.length ? this.keys[this.keys.length - 1].t : 0; }
  get length(): number { return this.keys.length; }
  protected insert(k: Key<T>): void {
    let i = this.keys.length;
    while (i > 0 && this.keys[i - 1].t > k.t) i--;
    this.keys.splice(i, 0, k);
  }
  /** Finds the segment for t. Returns [index of the key arriving, eased 0..1] or index -1/len for out of range. */
  protected seg(t: number): [number, number] {
    const ks = this.keys, n = ks.length;
    if (n === 0) return [-1, 0];
    if (t <= ks[0].t) return [0, 1];
    if (t >= ks[n - 1].t) return [n - 1, 1];
    let i = 1;
    while (ks[i].t < t) i++;
    const a = ks[i - 1], b = ks[i];
    const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
    return [i, b.ease(k)];
  }
}

export class NumTrack extends Track<number> {
  constructor(v0?: number, t0 = 0) { super(); if (v0 !== undefined) this.key(t0, v0); }
  key(t: number, v: number, ease: Ease = inOutCubic): this { this.insert({ t, v, ease }); return this; }
  at(t: number): number {
    const [i, k] = this.seg(t);
    if (i < 0) return 0;
    if (i === 0 || k === 1) return this.keys[i].v;
    const a = this.keys[i - 1].v, b = this.keys[i].v;
    return a + (b - a) * k;
  }
}

const toVec = (v: Vec3Like): THREE.Vector3 => (v instanceof THREE.Vector3 ? v.clone() : new THREE.Vector3(v[0], v[1], v[2]));

export class VecTrack extends Track<THREE.Vector3> {
  constructor(v0?: Vec3Like, t0 = 0) { super(); if (v0 !== undefined) this.key(t0, v0); }
  key(t: number, v: Vec3Like, ease: Ease = inOutCubic): this { this.insert({ t, v: toVec(v), ease }); return this; }
  at(t: number, out = new THREE.Vector3()): THREE.Vector3 {
    const [i, k] = this.seg(t);
    if (i < 0) return out.set(0, 0, 0);
    if (i === 0) return out.copy(this.keys[0].v);
    return out.lerpVectors(this.keys[i - 1].v, this.keys[i].v, k);
  }
}

const _e = new THREE.Euler();
const D2R = Math.PI / 180;

export class QuatTrack extends Track<THREE.Quaternion> {
  constructor(q0?: THREE.Quaternion, t0 = 0) { super(); this.insert({ t: t0, v: q0 ? q0.clone() : new THREE.Quaternion(), ease: inOutCubic }); }
  key(t: number, q: THREE.Quaternion, ease: Ease = inOutCubic): this { this.insert({ t, v: q.clone(), ease }); return this; }
  /** Key from Euler degrees (order XYZ unless given). */
  keyEuler(t: number, deg: readonly [number, number, number], ease: Ease = inOutCubic, order: THREE.EulerOrder = 'XYZ'): this {
    _e.set(deg[0] * D2R, deg[1] * D2R, deg[2] * D2R, order);
    return this.key(t, new THREE.Quaternion().setFromEuler(_e), ease);
  }
  /** Shortest-path slerp. Eased k may overshoot (back eases): slerp extrapolates a little, which reads as overshoot. */
  at(t: number, out = new THREE.Quaternion()): THREE.Quaternion {
    const [i, k] = this.seg(t);
    if (i === 0) return out.copy(this.keys[0].v);
    return out.slerpQuaternions(this.keys[i - 1].v, this.keys[i].v, k);
  }
}

/** Named one-shot moments on a timeline. `crossed(t0, t1, fn)` fires every event with t0 < t <= t1 (or reversed). */
export class Events<T> {
  private list: { t: number; v: T }[] = [];
  at(t: number, v: T): this {
    let i = this.list.length;
    while (i > 0 && this.list[i - 1].t > t) i--;
    this.list.splice(i, 0, { t, v });
    return this;
  }
  crossed(t0: number, t1: number, fn: (v: T, t: number) => void): void {
    const lo = Math.min(t0, t1), hi = Math.max(t0, t1);
    for (const e of this.list) if (e.t > lo && e.t <= hi) fn(e.v, e.t);
  }
  get all(): readonly { t: number; v: T }[] { return this.list; }
}
