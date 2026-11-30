/**
 * What the weapons can hit. A WeaponTarget is anything with a segment test; `createBoxTarget` builds one from an
 * oriented box in a moving frame (with an optional core sphere and a plate band on top), and `emberTarget` wraps the
 * Ridgeback (EmberLike) with it. Wounds and lodged harpoons attach to `frame` so they ride along with the body.
 */
import * as THREE from 'three';
import type { EmberLike, WeaponHitWhat } from '../types';
import { TEEN } from '../cast';

export interface TargetHitInfo {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  part: Extract<WeaponHitWhat, 'core' | 'plate' | 'body'>;
}

export interface WeaponTarget {
  readonly id: string;
  /** false while it cannot be hit (burrowed, dead) */
  alive(): boolean;
  /** first contact of the segment a -> b: fraction 0..1, or -1. Fills out (world point, world normal, part). */
  raycast(a: THREE.Vector3, b: THREE.Vector3, out: TargetHitInfo): number;
  /** distance from a world point to the body surface (0 inside); outPoint = the closest surface point (splash) */
  closest(p: THREE.Vector3, outPoint: THREE.Vector3): number;
  /** where a lock box / AI aims (world) */
  aimPoint(out: THREE.Vector3): THREE.Vector3;
  /** the moving frame wounds and harpoons attach to (its matrixWorld is read every frame) */
  readonly frame: THREE.Object3D;
  /** horde owner: solid cover only (a wreck): stops shots, takes no wounds */
  readonly solid?: boolean;
}

export interface BoxTargetOpts {
  id: string;
  frame: THREE.Object3D;
  /** box size in the frame: x width, y height, z length (m); the box sits on the frame origin (y from 0 to height) */
  size: [number, number, number];
  /** frame-local box centre offset (x, z) and bottom (y); default 0 */
  offset?: [number, number, number];
  /** a core sphere: frame-local centre (or a function writing the WORLD centre), radius, open() -> hittable */
  core?: { local?: THREE.Vector3; world?: (out: THREE.Vector3) => THREE.Vector3; radius: number; open: () => boolean };
  /** frame-local height above which a hit counts as 'plate' (spine plates); default 0.72 of the height */
  plateAbove?: number;
  alive?: () => boolean;
  aim?: (out: THREE.Vector3) => THREE.Vector3;
  /** round 6: the frame's uniform world scale (a monster kind's size) so closest() answers world metres; default 1 */
  scale?: () => number;
}

const _inv = new THREE.Matrix4(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const LO = [0, 0, 0], HI = [0, 0, 0], AA = [0, 0, 0], DD = [0, 0, 0];

export function createBoxTarget(o: BoxTargetOpts): WeaponTarget {
  const hx = o.size[0] / 2, hy = o.size[1], hz = o.size[2] / 2;
  const ox = o.offset?.[0] ?? 0, oy = o.offset?.[1] ?? 0, oz = o.offset?.[2] ?? 0;
  const plate = o.plateAbove ?? hy * 0.72;
  const coreW = new THREE.Vector3();
  function coreLocal(out: THREE.Vector3): boolean {
    const c = o.core;
    if (!c || !c.open()) return false;
    if (c.world) { c.world(out); out.applyMatrix4(_inv); } else if (c.local) out.copy(c.local); else return false;
    return true;
  }
  const t: WeaponTarget = {
    id: o.id,
    frame: o.frame,
    alive: o.alive ?? (() => true),
    raycast(a, b, out) {
      if (!t.alive()) return -1;
      o.frame.updateWorldMatrix(true, false);
      _inv.copy(o.frame.matrixWorld).invert();
      _a.copy(a).applyMatrix4(_inv); _b.copy(b).applyMatrix4(_inv);
      _d.subVectors(_b, _a);
      // core sphere first (it sits inside / on the body)
      let best = -1; let part: TargetHitInfo['part'] = 'body';
      if (coreLocal(_c)) {
        const r = o.core!.radius;
        _n.subVectors(_a, _c);
        const A = _d.dot(_d), B = 2 * _n.dot(_d), C = _n.dot(_n) - r * r;
        const disc = B * B - 4 * A * C;
        if (A > 1e-9 && disc >= 0) {
          const s = (-B - Math.sqrt(disc)) / (2 * A);
          if (s >= 0 && s <= 1) { best = s; part = 'core'; }
          else if (C < 0) { best = 0; part = 'core'; }
        }
      }
      // slab test against the box
      let tmin = 0, tmax = 1, axis = -1, sign = 1;
      const lo = LO, hi = HI, A = AA, D = DD;
      lo[0] = ox - hx; lo[1] = oy; lo[2] = oz - hz; hi[0] = ox + hx; hi[1] = oy + hy; hi[2] = oz + hz;
      A[0] = _a.x; A[1] = _a.y; A[2] = _a.z; D[0] = _d.x; D[1] = _d.y; D[2] = _d.z;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(D[k]) < 1e-9) { if (A[k] < lo[k] || A[k] > hi[k]) { tmin = 2; break; } continue; }
        let t0 = (lo[k] - A[k]) / D[k], t1 = (hi[k] - A[k]) / D[k], sg = -1;
        if (t0 > t1) { const tt = t0; t0 = t1; t1 = tt; sg = 1; }
        if (t0 > tmin) { tmin = t0; axis = k; sign = sg; }
        if (t1 < tmax) tmax = t1;
        if (tmin > tmax) { tmin = 2; break; }
      }
      if (tmin <= 1 && (best < 0 || tmin < best - 1e-4)) {
        best = tmin; part = 'body';
        _n.set(0, 0, 0);
        if (axis >= 0) _n.setComponent(axis, sign); else _n.copy(_d).negate().normalize();
        const py = _a.y + _d.y * tmin;
        if (py - oy > plate) part = 'plate';
      } else if (best >= 0) {
        _n.copy(_a).addScaledVector(_d, best).sub(_c).normalize();
      }
      if (best < 0) return -1;
      out.part = part;
      out.point.copy(_a).addScaledVector(_d, best).applyMatrix4(o.frame.matrixWorld);
      o.frame.getWorldQuaternion(_q);
      out.normal.copy(_n).applyQuaternion(_q).normalize();
      return best;
    },
    closest(p, outPoint) {
      o.frame.updateWorldMatrix(true, false);
      _inv.copy(o.frame.matrixWorld).invert();
      _a.copy(p).applyMatrix4(_inv);
      _b.set(
        Math.max(ox - hx, Math.min(ox + hx, _a.x)),
        Math.max(oy, Math.min(oy + hy, _a.y)),
        Math.max(oz - hz, Math.min(oz + hz, _a.z)),
      );
      const d = _a.distanceTo(_b), k = o.scale ? o.scale() : 1;
      outPoint.copy(_b).applyMatrix4(o.frame.matrixWorld);
      return k === 1 ? d : d * k;
    },
    aimPoint(out) {
      if (o.aim) return o.aim(out);
      o.frame.updateWorldMatrix(true, false);
      return out.set(ox, oy + hy * 0.5, oz).applyMatrix4(o.frame.matrixWorld);
    },
  };
  void coreW;
  return t;
}

/**
 * The Ridgeback as a target: a 12 x 15 x 35 m box on its root (the root carries position and yaw), the core sphere
 * (radius 2.6 m at ember.corePos) only while the core is open, plates above 10.5 m (the spine ridge). Hittable while
 * exposed and not dead.
 */
export function emberTarget(ember: EmberLike, id = 'ridgeback'): WeaponTarget {
  return createBoxTarget({
    // fight integrator: the body frame (flinch, roll, topple) so wounds and a lodged harpoon follow the body
    // R17 (kid-friendly owner, TEEN): a more generous body and a big weak spot that can always be hit (it does more)
    id, frame: ember.bodyFrame ?? ember.root, size: TEEN ? [15, 17, 38] : [12, 15, 35], plateAbove: TEEN ? 12.5 : 10.5,
    core: { world: (out) => ember.corePos(out), radius: TEEN ? 4.2 : 2.6, open: () => TEEN || ember.coreOpen > 0 },
    alive: () => ember.exposed && ember.state !== 'dead',
    aim: (out) => ember.aimPoint(out),
    scale: () => ember.size ?? 1,
  });
}
