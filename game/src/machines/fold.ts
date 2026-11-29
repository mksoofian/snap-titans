/**
 * Fold: declarative key poses of parts over fold progress u (0 = vehicle, 1 = docked shape). apply(u) is a pure
 * function of u: call it with any value in any order.
 *
 *   const f = new Fold();
 *   f.to(hipR, 0.18, 0.55, { p: [-3.4, 13, 0], r: [0, 0, 0] }, outBack);   // between u 0.18 and 0.55 go to this pose
 *   f.to(kneeR, 0.45, 0.68, { dp: [0, -3, 2.8] });                       // dp: offset from the part's u = 0 pose
 *   f.span(0.6, 0.8, (k) => (stack.scale.y = 1 + k), outCubic);        // any extra pure effect of u
 *
 * Channels: p (position, parent space), dp (position relative to the base pose), r (Euler DEGREES, interpolated as
 * Euler so you choose the direction: 0 -> -180 is not 0 -> 180), s (scale, number or vector). Each channel holds its
 * last value between windows. Windows on the SAME channel of the same part must not overlap (an error says where);
 * different channels may overlap freely, which is how you stagger a lift before a turn. The pose at u = 0 is
 * whatever the part had when it was first given to the fold (build the vehicle first, then declare the fold).
 */
import * as THREE from 'three';
import { inOutCubic, type Ease } from '../core/ease';
import type { V3 } from '../gfx/build';

export interface Pose { p?: V3; dp?: V3; r?: V3; s?: V3 | number }

type Ch = 'p' | 'r' | 's';
interface Seg { u0: number; u1: number; ease: Ease; to: THREE.Vector3; from: THREE.Vector3; rel: boolean }

const D2R = Math.PI / 180;
const _v = new THREE.Vector3();

export class PartTrack {
  readonly base: Record<Ch, THREE.Vector3>;
  private segs: Record<Ch, Seg[]> = { p: [], r: [], s: [] };
  private dirty = true;
  constructor(readonly obj: THREE.Object3D, readonly order: THREE.EulerOrder = 'XYZ') {
    obj.rotation.reorder(order);
    this.base = {
      p: obj.position.clone(),
      r: new THREE.Vector3(obj.rotation.x, obj.rotation.y, obj.rotation.z).multiplyScalar(1 / D2R),
      s: obj.scale.clone(),
    };
  }
  /** Between u0 and u1, move to `pose` with `ease`. */
  to(u0: number, u1: number, pose: Pose, ease: Ease = inOutCubic): this {
    if (!(u1 > u0)) throw new Error(`Fold: window [${u0}, ${u1}] on "${this.obj.name}" must have u1 > u0`);
    const push = (ch: Ch, v: V3, rel = false) => this.segs[ch].push({ u0, u1, ease, to: new THREE.Vector3(v[0], v[1], v[2]), from: new THREE.Vector3(), rel });
    if (pose.p) push('p', pose.p);
    if (pose.dp) push('p', pose.dp, true);
    if (pose.r) push('r', pose.r);
    if (pose.s !== undefined) push('s', typeof pose.s === 'number' ? [pose.s, pose.s, pose.s] : pose.s);
    this.dirty = true;
    return this;
  }
  private resolve(): void {
    for (const ch of ['p', 'r', 's'] as Ch[]) {
      const list = this.segs[ch].sort((a, b) => a.u0 - b.u0);
      let prev = this.base[ch];
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (i > 0 && s.u0 < list[i - 1].u1 - 1e-9)
          throw new Error(`Fold: overlapping "${ch}" windows on "${this.obj.name || 'part'}": [${list[i - 1].u0}, ${list[i - 1].u1}] and [${s.u0}, ${s.u1}]`);
        if (s.rel) { s.to.add(this.base[ch]); s.rel = false; }
        s.from.copy(prev);
        prev = s.to;
      }
    }
    this.dirty = false;
  }
  private sample(ch: Ch, u: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.base[ch]);
    for (const s of this.segs[ch]) {
      if (u >= s.u1) { out.copy(s.to); continue; }
      if (u > s.u0) out.lerpVectors(s.from, s.to, s.ease((u - s.u0) / (s.u1 - s.u0)));
      break;
    }
    return out;
  }
  apply(u: number): void {
    if (this.dirty) this.resolve();
    const o = this.obj;
    o.position.copy(this.sample('p', u, _v));
    this.sample('r', u, _v);
    o.rotation.set(_v.x * D2R, _v.y * D2R, _v.z * D2R, this.order);
    o.scale.copy(this.sample('s', u, _v));
  }
  /** The value a channel reaches at the end (u = 1). Handy for checks. */
  final(ch: Ch, out = new THREE.Vector3()): THREE.Vector3 { if (this.dirty) this.resolve(); return this.sample(ch, 1, out); }
}

export class Fold {
  private tracks: PartTrack[] = [];
  private byObj = new Map<THREE.Object3D, PartTrack>();
  private spans: { u0: number; u1: number; ease: Ease; fn: (k: number, u: number) => void }[] = [];

  /** The track of a part (created on first use; this captures the part's u = 0 pose). */
  part(obj: THREE.Object3D, order: THREE.EulerOrder = 'XYZ'): PartTrack {
    let t = this.byObj.get(obj);
    if (!t) { t = new PartTrack(obj, order); this.byObj.set(obj, t); this.tracks.push(t); }
    return t;
  }
  /** Shorthand for part(obj).to(...). */
  to(obj: THREE.Object3D, u0: number, u1: number, pose: Pose, ease?: Ease): PartTrack { return this.part(obj).to(u0, u1, pose, ease); }
  /** Extra pure effect: fn(eased k in 0..1 across [u0, u1], raw u) is called on every apply. */
  span(u0: number, u1: number, fn: (k: number, u: number) => void, ease: Ease = inOutCubic): this {
    this.spans.push({ u0, u1, ease, fn });
    return this;
  }
  apply(u: number): void {
    for (const t of this.tracks) t.apply(u);
    for (const s of this.spans) s.fn(s.ease((u - s.u0) / (s.u1 - s.u0)), u);
  }
  get parts(): readonly PartTrack[] { return this.tracks; }
}
