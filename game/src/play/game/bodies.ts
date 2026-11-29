/**
 * Machine bodies for steering and contact (game owner, R2): each machine is a capsule along its heading fitted INSIDE
 * its vehicle footprint (from the modules' home boxes), plus a small margin. Machines steer round each other, the
 * Ridgeback, the wagons and the level's obstacles, and a hard push-out after every move means no two bodies ever
 * overlap (the Phoenix flies over everything). No per-frame allocations.
 */
import * as THREE from 'three';
import { UNIT_ORDER, type MachineId, type PlayCtx } from '../types';

export interface Body { id: MachineId; cx: number; cz: number; hl: number; r: number; reach: number; hw: number; hlen: number }

/** fit a capsule (centre offset cx, cz in the vehicle frame, half segment hl along z, radius r) to each vehicle */
export function fitBodies(ctx: PlayCtx): Record<MachineId, Body> {
  const out = {} as Record<MachineId, Body>;
  const c = new THREE.Vector3(), q = new THREE.Quaternion();
  for (const id of UNIT_ORDER) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const key in ctx.machines.modules) {
      const m = ctx.machines.modules[key];
      if (m.unit !== id) continue;
      q.copy(m.homeQuat);
      const [sx, sy, sz] = m.piece.size;
      for (let i = 0; i < 8; i++) {
        c.set((i & 1 ? 0.5 : -0.5) * sx, (i & 2 ? 0.5 : -0.5) * sy, (i & 4 ? 0.5 : -0.5) * sz).applyQuaternion(q).add(m.homePos);
        x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z);
      }
    }
    if (!isFinite(x0)) { x0 = -3; x1 = 3; z0 = -5; z1 = 5; }
    out[id] = bodyOf(id, x0, x1, z0, z1);
  }
  return out;
}
/** the capsule (and footprint) for a box in the vehicle frame (x0..x1 across, z0..z1 along) */
export function bodyOf(id: MachineId, x0: number, x1: number, z0: number, z1: number, out?: Body): Body {
  const hw = (x1 - x0) / 2, hlen = (z1 - z0) / 2;
  const r = Math.min(hw, hlen) * 0.92 + 0.3;
  const b = out ?? ({} as Body);
  b.id = id; b.cx = (x0 + x1) / 2; b.cz = (z0 + z1) / 2; b.hl = Math.max(0, hlen - Math.min(hw, hlen)); b.r = r; b.reach = Math.hypot(hw, hlen); b.hw = hw; b.hlen = hlen;
  return b;
}

/** closest points between segments p1-q1 and p2-q2 in the XZ plane; writes them to o1, o2; returns the distance */
const d1 = { x: 0, z: 0 }, d2 = { x: 0, z: 0 }, rr = { x: 0, z: 0 };
export function segSeg(p1x: number, p1z: number, q1x: number, q1z: number, p2x: number, p2z: number, q2x: number, q2z: number, o1: THREE.Vector3, o2: THREE.Vector3): number {
  d1.x = q1x - p1x; d1.z = q1z - p1z; d2.x = q2x - p2x; d2.z = q2z - p2z; rr.x = p1x - p2x; rr.z = p1z - p2z;
  const a = d1.x * d1.x + d1.z * d1.z, e = d2.x * d2.x + d2.z * d2.z, f = d2.x * rr.x + d2.z * rr.z;
  let s = 0, t = 0;
  if (a <= 1e-9 && e <= 1e-9) { s = 0; t = 0; }
  else if (a <= 1e-9) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
  else {
    const c = d1.x * rr.x + d1.z * rr.z;
    if (e <= 1e-9) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
    else {
      const b = d1.x * d2.x + d1.z * d2.z, den = a * e - b * b;
      s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
      else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  o1.set(p1x + d1.x * s, 0, p1z + d1.z * s);
  o2.set(p2x + d2.x * t, 0, p2z + d2.z * t);
  return Math.hypot(o1.x - o2.x, o1.z - o2.z);
}

/** the world segment of a body at (x, z, yaw): writes ends into a (back) and b (front) */
export function bodySeg(b: Body, x: number, z: number, yaw: number, a: THREE.Vector3, f: THREE.Vector3): void {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const ox = x + b.cx * c + b.cz * s, oz = z - b.cx * s + b.cz * c;
  a.set(ox - s * b.hl, 0, oz - c * b.hl);
  f.set(ox + s * b.hl, 0, oz + c * b.hl);
}

/** fixer 2 (R2, call drive): overlap depth of two vehicle FOOTPRINTS (oriented rectangles from the module home boxes,
 *  grown by `pad`) in the XZ plane; <= 0 means apart. The capsules above sit inside the footprint, so their corners
 *  could cross (Behemoth into Ladon 1.09 m); this exact test is the hard guard. No allocations. */
export function rectDepth(a: Body, ax: number, az: number, ayaw: number, b: Body, bx: number, bz: number, byaw: number, pad: number): number {
  const sa = Math.sin(ayaw), ca = Math.cos(ayaw), sb = Math.sin(byaw), cb = Math.cos(byaw);
  // centres (vehicle frame: +z forward = (sin yaw, cos yaw), +x = (cos yaw, -sin yaw))
  const pax = ax + a.cx * ca + a.cz * sa, paz = az - a.cx * sa + a.cz * ca;
  const pbx = bx + b.cx * cb + b.cz * sb, pbz = bz - b.cx * sb + b.cz * cb;
  const dx = pbx - pax, dz = pbz - paz;
  const ahw = a.hw + pad, ahl = a.hlen + pad, bhw = b.hw + pad, bhl = b.hlen + pad;
  let best = Infinity;
  // four axes: a.x, a.z, b.x, b.z
  for (let i = 0; i < 4; i++) {
    let nx: number, nz: number;
    if (i === 0) { nx = ca; nz = -sa; } else if (i === 1) { nx = sa; nz = ca; } else if (i === 2) { nx = cb; nz = -sb; } else { nx = sb; nz = cb; }
    const ra = ahw * Math.abs(ca * nx - sa * nz) + ahl * Math.abs(sa * nx + ca * nz);
    const rb = bhw * Math.abs(cb * nx - sb * nz) + bhl * Math.abs(sb * nx + cb * nz);
    const o = ra + rb - Math.abs(dx * nx + dz * nz);
    if (o < best) best = o;
    if (o <= 0) return o;
  }
  return best;
}
