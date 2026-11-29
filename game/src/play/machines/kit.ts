/**
 * Machines owner: shared palette and detail helpers on top of PartBuilder (src/gfx/build.ts).
 * Military look: muted olive / grey / dark steel armour, each machine's colour on panels and markings.
 * NO ORANGE anywhere here (orange belongs to the Embers): lamps are pale cold white, glass is steel blue.
 */
import * as THREE from 'three';
import { PartBuilder, type V3 } from '../../gfx/build';
import type { MachineId } from '../types';

export const C = {
  olive: 0x4c5036, oliveD: 0x393c29, oliveL: 0x5e6343,
  grey: 0x55595a, greyD: 0x3b3e40, greyL: 0x777c7d,
  steelD: 0x26292d, steel: 0x62686d, chrome: 0xb4bcc2, scrape: 0x8a8d89,
  rubber: 0x161719, black: 0x0d0e10,
  lamp: 0xe6efff, glass: 0x5d86a8, glassD: 0x223646,
  hazard: 0xd2b437, white: 0xd8d8d0, redLamp: 0xc23a3a,
  missile: 0x8d9296,
} as const;

/** Machine paint: MACHINES[id].color, except Behemoth's red is pulled away from orange (#c4533b reads orange at night). */
export const PAINT: Record<MachineId, number> = {
  KITSUNE: 0x2d4ea6, BEHEMOTH: 0x8c2e2e, LADON: 0x3a9469, PHOENIX: 0xcfa62a, ASPIDOCHELONE: 0x6a4c9c,
};
/** Armour base per machine. */
export const BASE: Record<MachineId, number> = {
  KITSUNE: C.olive, BEHEMOTH: C.olive, LADON: C.olive, PHOENIX: 0x3f4237, ASPIDOCHELONE: C.grey,
};

const D2R = Math.PI / 180;

/** a lamp lens (glow) facing axis dir with a dark housing */
export function lamp(b: PartBuilder, at: V3, r = 0.09, axis: 'x' | 'y' | 'z' = 'z', c: number = C.lamp): void {
  b.cyl(r * 1.35, 0.06, { axis, at, c: C.steelD, seg: 8 });
  const o: [number, number, number] = [at[0], at[1], at[2]];
  const k = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
  o[k] += Math.sign(at[k] || 1) * 0.03;
  b.cyl(r, 0.06, { axis, at: o, c, glow: 1, seg: 8 });
}
/** a slit lamp (glow box) */
export function slit(b: PartBuilder, at: V3, size: V3, rot: V3 = [0, 0, 0], c: number = C.lamp): void {
  b.box(size, { at, rot, c, glow: 1, bevel: 0 });
}
export function antenna(b: PartBuilder, at: V3, h: number): void {
  b.cyl(0.06, 0.08, { at: [at[0], at[1] + 0.04, at[2]], c: C.steelD, seg: 6 });
  b.cyl(0.018, h, { at: [at[0], at[1] + h / 2, at[2]], c: C.steelD, seg: 4 });
}
/** hazard stripes: n alternating yellow / black blocks along X across width w */
export function hazard(b: PartBuilder, at: V3, w: number, h: number, d: number, n: number, rot: V3 = [0, 0, 0]): void {
  b.frame(at, rot, () => {
    const sw = w / n;
    for (let i = 0; i < n; i++) b.box([sw, h, d], { at: [-w / 2 + sw * (i + 0.5), 0, 0], c: i % 2 ? C.black : C.hazard, bevel: 0, rot: [0, 0, 0] });
  });
}
/** hazard chevrons (slanted stripes) on a plate facing +Z */
export function hazardSlant(b: PartBuilder, at: V3, w: number, h: number, n: number, rot: V3 = [0, 0, 0]): void {
  b.frame(at, rot, () => {
    b.box([w, h, 0.03], { c: C.black, bevel: 0 });
    const sw = w / n;
    for (let i = 0; i < n; i += 2) b.box([sw * 0.7, h * 1.1, 0.04], { at: [-w / 2 + sw * (i + 0.5), 0, 0.01], rot: [0, 0, 35], c: C.hazard, bevel: 0, scale: [1, 0.85, 1] });
  });
}
/** a shackle / tow hook ring (torus) standing in the plane facing `rotY` */
export function shackle(b: PartBuilder, at: V3, r = 0.14, rot: V3 = [0, 0, 0]): void {
  b.torus(r, r * 0.28, { at, rot, c: C.chrome, seg: 10 });
  b.box([r * 2.2, r * 0.7, r * 0.9], { at: [at[0], at[1] + r, at[2]], rot, c: C.steelD, bevel: 0.02 });
}
/** a row of hex bolts */
export function bolts(b: PartBuilder, a: V3, c: V3, n: number, dir: 'x' | 'y' | 'z' | '-x' | '-y' | '-z' = 'z', r = 0.045): void {
  b.bolts(a, c, n, { r, dir, c: C.steel });
}
/** panel seam line: a thin dark proud strip (seam = 1) */
export function seam(b: PartBuilder, at: V3, size: V3, rot: V3 = [0, 0, 0]): void {
  b.box(size, { at, rot, c: C.steelD, seam: 1, bevel: 0 });
}
/** grab handle (bent bar) */
export function handle(b: PartBuilder, at: V3, w = 0.4, rot: V3 = [0, 0, 0]): void {
  b.frame(at, rot, () => {
    b.box([w, 0.04, 0.04], { at: [0, 0, 0.1], c: C.steel, bevel: 0 });
    b.box([0.04, 0.04, 0.1], { at: [-w / 2, 0, 0.05], c: C.steel, bevel: 0 });
    b.box([0.04, 0.04, 0.1], { at: [w / 2, 0, 0.05], c: C.steel, bevel: 0 });
  });
}
/** ring of n boxes (a duct or shroud), axis 'z' or 'x' */
export function ring(b: PartBuilder, at: V3, R: number, thick: number, depth: number, n: number, c: number, axis: 'z' | 'x' = 'z'): void {
  b.frame(at, axis === 'x' ? [0, 90, 0] : [0, 0, 0], () => {
    const seg = (2 * Math.PI * R) / n * 1.08;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      b.box([thick, seg, depth], { at: [Math.cos(a) * R, Math.sin(a) * R, 0], rot: [0, 0, a / D2R], c, bevel: 0.015 });
    }
  });
}
/** fan blades (spinner) about axis z, n blades of length R */
export function fanBlades(b: PartBuilder, R: number, n: number, c: number, chord = 0.14, pitch = 28): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 360;
    b.frame([0, 0, 0], [0, 0, a], () => b.box([chord, R * 0.82, 0.03], { at: [0, R * 0.5, 0], rot: [0, pitch, 0], c, bevel: 0 }));
  }
  b.cone(R * 0.28, R * 0.5, { axis: 'z', at: [0, 0, R * 0.2], c: C.steel, seg: 10 });
}
/** a military tyre with a chevron tread and a dark steel hub, axle on X, centred */
export function tyre(b: PartBuilder, r: number, w: number, lugs = 14): void {
  b.cyl(r * 0.93, w, { axis: 'x', c: C.rubber, seg: 18 });
  for (let i = 0; i < lugs; i++) {
    const a = (i / lugs) * 360, ar = a * D2R, ar2 = (a + 180 / lugs) * D2R;
    b.box([w * 0.5, r * 0.1, r * 0.26], { at: [-w * 0.24, Math.cos(ar) * r * 0.95, Math.sin(ar) * r * 0.95], rot: [a, 0, 0], c: C.rubber, bevel: 0 });
    b.box([w * 0.5, r * 0.1, r * 0.26], { at: [w * 0.24, Math.cos(ar2) * r * 0.95, Math.sin(ar2) * r * 0.95], rot: [a + 180 / lugs, 0, 0], c: C.rubber, bevel: 0 });
  }
  for (const sx of [-1, 1]) {
    b.cyl(r * 0.56, 0.06, { axis: 'x', at: [sx * w * 0.5, 0, 0], c: C.greyD, seg: 14 });
    b.cyl(r * 0.3, 0.1, { axis: 'x', at: [sx * w * 0.52, 0, 0], c: C.steel, seg: 8 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.cyl(r * 0.045, 0.1, { axis: 'x', at: [sx * w * 0.53, Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42], c: C.chrome, seg: 6 });
    }
  }
}
/** Euler XYZ degrees that turn local +Z onto direction d (roll: local +X stays horizontal) */
export function eulerToward(d: THREE.Vector3): V3 {
  const z = d.clone().normalize();
  const up = Math.abs(z.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const x = new THREE.Vector3().crossVectors(up, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  const e = new THREE.Euler().setFromRotationMatrix(m, 'XYZ');
  return [e.x / D2R, e.y / D2R, e.z / D2R];
}
