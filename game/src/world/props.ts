/**
 * Harbour props built with the kit: lamp post, parked car, harbour crane, boats, lighthouse, distant ship.
 * Each function adds primitives to a PartBuilder in a local frame (origin on the ground / waterline).
 */
import * as THREE from 'three';
import { PartBuilder } from '../gfx/build';
import { PAL } from '../core/types';
import { WC } from './layout';

/** Double-lantern lamp post, 6.6 m. Arm along ±Z. Returns lantern centres (local). */
export function lampPost(b: PartBuilder): THREE.Vector3[] {
  const iron = 0x22302c;
  b.cyl(0.42, 0.5, { at: [0, 0.25, 0], c: iron, seg: 6 });
  b.cyl(0.3, 0.9, { at: [0, 0.9, 0], r2: 0.18, c: iron, seg: 6 });
  b.cyl(0.13, 5.0, { at: [0, 3.6, 0], c: iron, seg: 6 });
  b.cyl(0.2, 0.2, { at: [0, 2.2, 0], c: PAL.gold, seg: 6 });
  b.box([0.14, 0.14, 2.2], { at: [0, 6.0, 0], c: iron, bevel: 0 });
  b.box([0.08, 0.08, 1.1], { at: [0, 5.6, 0.45], rot: [-40, 0, 0], c: iron, bevel: 0 });
  b.box([0.08, 0.08, 1.1], { at: [0, 5.6, -0.45], rot: [40, 0, 0], c: iron, bevel: 0 });
  b.cone(0.2, 0.4, { at: [0, 6.3, 0], c: PAL.gold, seg: 6 });
  const out: THREE.Vector3[] = [];
  for (const z of [-1.05, 1.05]) {
    b.box([0.55, 0.75, 0.55], { at: [0, 5.6, z], c: WC.lampGlass, glow: 1, bevel: 0 });
    b.cone(0.48, 0.42, { at: [0, 6.18, z], c: iron, seg: 4, rot: [0, 45, 0] });
    b.box([0.4, 0.12, 0.4], { at: [0, 5.18, z], c: iron, bevel: 0 });
    out.push(new THREE.Vector3(0, 5.6, z));
  }
  return out;
}

/** Rounded toy car, 4.3 m, facing +Z. Paint white: the instance colour tints it. */
export function car(b: PartBuilder): void {
  const glass = 0x2e3a52, tyre = 0x222226, chrome = 0xd8d8dc;
  b.box([1.95, 0.8, 4.3], { at: [0, 0.75, 0], c: 0xffffff, bevel: 0.28 });
  b.box([1.7, 0.66, 2.3], { at: [0, 1.45, -0.25], c: glass, bevel: 0.2, taper: [0.88, 0.78] });
  b.box([1.56, 0.12, 1.75], { at: [0, 1.82, -0.3], c: 0xffffff, bevel: 0 });
  b.box([2.0, 0.2, 0.25], { at: [0, 0.48, 2.12], c: chrome, bevel: 0 });
  b.box([2.0, 0.2, 0.25], { at: [0, 0.48, -2.12], c: chrome, bevel: 0 });
  for (const z of [1.38, -1.38]) {
    b.cyl(0.4, 2.02, { axis: 'x', at: [0, 0.4, z], c: tyre, seg: 10 });
    b.cyl(0.2, 2.06, { axis: 'x', at: [0, 0.4, z], c: chrome, seg: 6 });
  }
  b.mirrorX((s) => {
    b.box([0.4, 0.22, 0.1], { at: [s * 0.62, 0.82, 2.16], c: 0xfff0c8, bevel: 0 });
    b.box([0.36, 0.2, 0.1], { at: [s * 0.64, 0.82, -2.16], c: 0xd23a30, bevel: 0 });
  });
}

/** Portal harbour crane, ~30 m to the jib tip. The jib points along +X (out to sea). */
export function crane(b: PartBuilder): void {
  const c = WC.crane, cd = WC.craneDark, cream = 0xece0c8;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.box([0.9, 12.6, 0.9], { at: [sx * 4, 6.3, sz * 4], c, bevel: 0.08 });
    b.box([1.4, 0.8, 1.4], { at: [sx * 4, 0.4, sz * 4], c: 0x1c1c1c, bevel: 0.05 });
    b.box([1.0, 0.6, 1.0], { at: [sx * 4, 1.1, sz * 4], c: 0xe8b830, bevel: 0 });
  }
  for (const sz of [-1, 1]) {
    b.box([0.4, 11.2, 0.4], { at: [0, 6.6, sz * 4], rot: [0, 0, 34], c: cd, bevel: 0 });
    b.box([0.4, 11.2, 0.4], { at: [0, 6.6, sz * 4], rot: [0, 0, -34], c: cd, bevel: 0 });
    b.box([8.6, 0.5, 0.5], { at: [0, 4.0, sz * 4], c: cd, bevel: 0 });
  }
  b.box([10, 1.2, 10], { at: [0, 13.2, 0], c, bevel: 0.15 });
  b.cyl(2.2, 1.4, { at: [0, 14.4, 0], c: cd, seg: 14 });
  // machinery house and cab
  b.box([6.4, 4.6, 6.6], { at: [-1, 17.4, 0], c: cream, bevel: 0.2 });
  b.box([6.6, 0.4, 6.8], { at: [-1, 19.9, 0], c, bevel: 0.05 });
  for (const z of [-2, 0, 2]) b.box([0.2, 1.1, 1.1], { at: [2.25, 17.8, z], c: WC.windowLit, glow: 0.8, bevel: 0 });
  b.box([2.2, 2.2, 2.4], { at: [3.2, 16.4, 2.6], c, bevel: 0.1 });
  b.box([0.2, 1.3, 1.8], { at: [4.32, 16.6, 2.6], c: WC.windowLit, glow: 0.8, bevel: 0 });
  // A-frame mast
  b.box([0.5, 7.5, 0.5], { at: [-1.2, 23.4, 1.6], rot: [-10, 0, 8], c, bevel: 0 });
  b.box([0.5, 7.5, 0.5], { at: [-1.2, 23.4, -1.6], rot: [10, 0, 8], c, bevel: 0 });
  // jib: two chords and zig-zag struts, rising at 30 degrees toward +X
  b.frame([1.8, 16.4, 0], [0, 0, 30], () => {
    const L = 30;
    b.box([L, 0.55, 0.55], { at: [L / 2, 0.9, 0.8], c, bevel: 0 });
    b.box([L, 0.55, 0.55], { at: [L / 2, 0.9, -0.8], c, bevel: 0 });
    b.box([L, 0.55, 0.55], { at: [L / 2, -0.6, 0], c, bevel: 0 });
    for (let i = 0; i < 12; i++) {
      const x = 1.2 + i * 2.4;
      b.box([0.22, 1.9, 0.22], { at: [x, 0.15, 0.4], rot: [-25, 0, i % 2 ? 30 : -30], c: cd, bevel: 0 });
      b.box([0.22, 1.9, 0.22], { at: [x, 0.15, -0.4], rot: [25, 0, i % 2 ? 30 : -30], c: cd, bevel: 0 });
    }
    b.box([1.6, 1.6, 2.2], { at: [L + 0.4, 0.3, 0], c: cd, bevel: 0.1 });
  });
  // counter-jib and weight
  b.box([7, 0.6, 1.4], { at: [-5.5, 20.4, 0], c, bevel: 0 });
  b.box([2.8, 2.6, 2.6], { at: [-8, 19.6, 0], c: 0x3c3c44, bevel: 0.15 });
  // cables from mast top to jib tip and the hook
  const tip: [number, number, number] = [1.8 + 30.4 * Math.cos(Math.PI / 6), 16.4 + 30.4 * Math.sin(Math.PI / 6), 0];
  b.tube([[-0.6, 27, 0], [tip[0] * 0.5, (27 + tip[1]) / 2 + 0.4, 0], tip], 0.07, { c: 0x1a1a1a, seg: 10, radial: 4 });
  b.tube([[-0.6, 27, 0], [-5, 23.5, 0], [-8, 21, 0]], 0.07, { c: 0x1a1a1a, seg: 8, radial: 4 });
  b.box([0.08, 14, 0.08], { at: [tip[0], tip[1] - 7.6, 0], c: 0x1a1a1a, bevel: 0 });
  b.box([0.9, 1.2, 0.6], { at: [tip[0], tip[1] - 15, 0], c: 0xe8b830, bevel: 0.1 });
  b.taper([[tip[0], tip[1] - 15.6, 0], [tip[0], tip[1] - 16.6, 0], [tip[0] + 0.6, tip[1] - 16.9, 0]], 0.16, 0.06, { c: 0x2a2a2a });
}

export type BoatKind = 'fishing' | 'tug' | 'sail' | 'ferry';

/** Moored boat, waterline at y = 0, bow toward +Z. */
export function boat(b: PartBuilder, kind: BoatKind): void {
  const L = kind === 'ferry' ? 22 : kind === 'fishing' ? 12 : kind === 'tug' ? 10 : 9;
  const W = kind === 'ferry' ? 6.4 : kind === 'sail' ? 3.2 : 4.2;
  const hull = kind === 'tug' ? WC.hullRed : kind === 'sail' ? 0xf1ece0 : kind === 'ferry' ? 0x2c5f8a : WC.hull;
  const hl = L / 2, hw = W / 2;
  const outline: [number, number][] = [[-hw, -hl], [hw, -hl], [hw * 1.02, hl * 0.35], [hw * 0.55, hl * 0.82], [0, hl], [-hw * 0.55, hl * 0.82], [-hw * 1.02, hl * 0.35]];
  b.prism(outline, 1.8, { axis: 'y', at: [0, 0.6, 0], c: hull, bevel: 0.12 });
  b.prism(outline.map(([x, z]) => [x * 0.7, z * 0.92] as [number, number]), 1.2, { axis: 'y', at: [0, -0.6, 0], c: 0x7a2a26, bevel: 0.08 });
  b.prism(outline.map(([x, z]) => [x * 1.03, z * 1.01] as [number, number]), 0.22, { axis: 'y', at: [0, 1.4, 0], c: 0xf2ead8, bevel: 0.05 });
  if (kind === 'fishing') {
    b.box([2.8, 2.2, 3.0], { at: [0, 2.6, -1.5], c: 0xf2ead8, bevel: 0.12 });
    b.box([2.9, 0.7, 2.0], { at: [0, 3.1, -0.9], c: WC.windowLit, glow: 0.7, bevel: 0 });
    b.box([3.0, 0.25, 3.3], { at: [0, 3.8, -1.5], c: 0xc0392f, bevel: 0.05 });
    b.cyl(0.12, 6, { at: [0, 5.5, 2.2], c: 0xdedede, seg: 6 });
    b.box([0.1, 0.1, 5], { at: [0, 6.2, 0.4], rot: [-24, 0, 0], c: 0x2a2a2a, bevel: 0 });
    b.torus(0.45, 0.12, { at: [hw + 0.02, 1.9, -0.5], rot: [0, 90, 0], c: 0xf05030, seg: 12 });
  } else if (kind === 'tug') {
    b.box([3.2, 2.0, 4.0], { at: [0, 2.4, -0.6], c: 0xf2ead8, bevel: 0.15 });
    b.box([2.6, 1.6, 2.4], { at: [0, 4.2, -0.2], c: 0xf2ead8, bevel: 0.15 });
    b.box([2.7, 0.6, 2.5], { at: [0, 4.4, -0.2], c: WC.windowLit, glow: 0.7, bevel: 0 });
    b.cyl(0.55, 2.2, { at: [0, 5.2, -2.0], c: 0x1e1e24, seg: 10 });
    b.cyl(0.6, 0.5, { at: [0, 5.6, -2.0], c: 0xc0392f, seg: 10 });
    b.torus(hw + 0.15, 0.3, { at: [0, 1.1, 0], rot: [90, 0, 0], scale: [1, L / W * 0.95, 1], c: 0x1a1a1a, seg: 20 });
  } else if (kind === 'sail') {
    b.box([1.8, 0.9, 2.4], { at: [0, 1.9, -1.4], c: 0xd9c8a8, bevel: 0.15 });
    b.cyl(0.1, 10, { at: [0, 6.4, 0.8], c: 0xdedede, seg: 6 });
    b.prism([[0, 0], [3.6, 0], [0, 8.4]], 0.06, { axis: 'x', at: [0, 2.2, 0.85], c: 0xf6eddc, bevel: 0 });
  } else {
    b.box([5.6, 2.4, 15], { at: [0, 2.8, -1.5], c: 0xf2ead8, bevel: 0.25 });
    b.box([5.7, 0.8, 14], { at: [0, 3.0, -1.5], c: WC.windowLit, glow: 0.75, bevel: 0 });
    b.box([4.4, 1.8, 5], { at: [0, 4.9, 2.5], c: 0xf2ead8, bevel: 0.2 });
    b.box([4.5, 0.6, 4.6], { at: [0, 5.1, 2.6], c: WC.windowLit, glow: 0.75, bevel: 0 });
    b.cyl(0.9, 2.6, { at: [0, 5.8, -5], c: 0xc0392f, seg: 12 });
    b.cyl(0.95, 0.5, { at: [0, 7.0, -5], c: 0x1e1e24, seg: 12 });
  }
}

/** Lighthouse on a little rock island (base at sea level). Returns the lamp centre. */
export function lighthouse(b: PartBuilder): THREE.Vector3 {
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    b.sphere(3.2 + (i % 3), { at: [Math.cos(a) * 5, 0, Math.sin(a) * 5], scale: [1.3, 0.7, 1.1], c: i % 2 ? 0x6e6474 : 0x5a5262, seg: 8 });
  }
  b.cyl(5.2, 1.6, { at: [0, 1.5, 0], c: WC.stone, seg: 16 });
  for (let i = 0; i < 4; i++) b.cyl(2.6 - i * 0.22, 4.2, { at: [0, 4.4 + i * 4.2, 0], r2: 2.6 - (i + 1) * 0.22, c: i % 2 ? 0xc0392f : 0xf2ead8, seg: 16 });
  b.cyl(2.3, 0.4, { at: [0, 19.4, 0], c: 0x2a2a2a, seg: 16 });
  b.cyl(1.4, 2.0, { at: [0, 20.6, 0], c: 0xfff0b0, glow: 1, seg: 12 });
  b.cone(1.8, 1.6, { at: [0, 22.4, 0], c: 0xc0392f, seg: 12 });
  return new THREE.Vector3(0, 20.6, 0);
}

/** A cargo ship anchored far out (silhouette in the haze). Bow toward +Z. */
export function cargoShip(b: PartBuilder): void {
  b.prism([[-9, -60], [9, -60], [9, 40], [0, 62], [-9, 40]], 9, { axis: 'y', at: [0, 1, 0], c: 0x3b3550, bevel: 0.3 });
  b.box([16, 9, 12], { at: [0, 10, -48], c: 0xe8ddd0, bevel: 0.3 });
  b.box([16.2, 1.2, 12.2], { at: [0, 12, -48], c: WC.windowLit, glow: 0.6, bevel: 0 });
  b.cyl(2.2, 6, { at: [0, 17, -54], c: 0xc0392f, seg: 10 });
  const cols = [0xc0392f, 0x2f7f9a, 0xd98c1f, 0x6a8f3a, 0xe8ddd0];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) b.box([15, 2.6, 11], { at: [0, 6.8 + j * 2.7, -30 + i * 11.8], c: cols[(i * 3 + j) % 5], bevel: 0.1 });
}
