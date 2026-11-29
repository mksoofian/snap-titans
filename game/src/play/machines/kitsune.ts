/**
 * KITSUNE: 6x6 fox scout (approved picture kitsune-battle-mil-v2.png). Olive armour, blue (MACHINES colour) chevron
 * and side band, fox-ear sensor pods, roof weapon station, NINE launcher tails on ONE rack. Never orange.
 * Every builder works in its piece frame (origin = box centre, axes = Piece.size) and stays inside the box.
 */
import * as THREE from 'three';
import type { ModuleSpec } from './rig';
import { C, PAINT, antenna, bolts, eulerToward, handle, hazard, lamp, seam, shackle, slit, tyre } from './kit';

const P = PAINT.KITSUNE;
const O = C.olive;

export function kitCore(s: ModuleSpec): void {
  const b = s.body; // [3, 2.5, 6]
  b.box([2.8, 0.95, 5.7], { at: [0, -0.7, -0.1], c: C.oliveD, bevel: 0.1 });
  // rear body (missile bays) and the fox-wedge cab in one side profile
  b.prism([[-2.95, -0.25], [1.2, -0.25], [2.95, -0.25], [2.95, 0.3], [1.35, 1.12], [-2.95, 1.12]], 2.9, { axis: 'x', c: O, bevel: 0.08 });
  // chevron on the sloping nose (normal up-forward): blue V over a white V
  b.frame([0, 0.74, 2.16], [-63.4, 0, 0], () => {
    b.mirrorX(() => {
      b.box([1.15, 0.26, 0.04], { at: [0.5, -0.05, 0.02], rot: [0, 0, 27], c: P, bevel: 0 });
      b.box([1.05, 0.2, 0.04], { at: [0.47, -0.36, 0.02], rot: [0, 0, 27], c: C.white, bevel: 0 });
      b.box([0.95, 0.16, 0.05], { at: [0.55, 0.45, 0.02], c: C.glassD, bevel: 0 }); // vision slits
    });
    seam(b, [0, 0.2, 0.025], [2.6, 0.03, 0.03]);
  });
  // nose face: headlamp slits, grille, bumper, tow shackles, smoke launchers
  b.mirrorX(() => {
    slit(b, [0.95, 0.12, 2.97], [0.55, 0.06, 0.04], [0, 0, -12]);
    b.vent(0.5, 0.22, { at: [0.35, -0.55, 2.86], n: 3, depth: 0.1 });
    shackle(b, [0.75, -0.98, 2.86], 0.12, [0, 90, 0]);
    for (let i = 0; i < 3; i++) b.cyl(0.07, 0.3, { axis: 'z', at: [1.25 - i * 0.12, 0.02 + (i % 2) * 0.1, 2.82], c: C.steelD, seg: 8 });
    lamp(b, [1.3, -0.62, 2.9], 0.06, 'z');
  });
  b.box([2.9, 0.4, 0.3], { at: [0, -0.98, 2.82], c: C.greyD, bevel: 0.05 });
  // blue side band and the bay doors on both flanks
  b.box([2.94, 0.32, 3.9], { at: [0, 0.78, -0.95], c: P, bevel: 0.02 });
  b.mirrorX(() => {
    b.plate([2.1, 0.75, 0.07], { at: [1.46, 0.05, -1.25], rot: [0, 90, 0], c: C.oliveL });
    for (let i = 0; i < 3; i++) b.cyl(0.08, 0.08, { axis: 'x', at: [1.5, 0.05, -2.0 + i * 0.7], c: C.missile, seg: 8 });
    handle(b, [1.48, 0.42, 0.6], 0.3, [0, 90, 0]);
    b.box([0.05, 0.9, 0.7], { at: [1.47, 0.1, 0.65], c: C.oliveL, bevel: 0.01 }); // door
    bolts(b, [1.47, 0.98, -2.8], [1.47, 0.98, 0.9], 9, 'x', 0.03);
    bolts(b, [1.47, -0.3, -2.8], [1.47, -0.3, 0.9], 9, 'x', 0.03);
    seam(b, [1.47, -0.42, -1.0], [0.02, 0.02, 4.0]);
    b.vent(0.55, 0.3, { at: [1.45, 0.4, -2.55], rot: [0, 90, 0], n: 3, depth: 0.08 });
    slit(b, [1.48, -0.35, 2.4], [0.04, 0.06, 0.18]);
    // steps and grab handles
    b.box([0.25, 0.04, 0.35], { at: [1.36, -0.9, 1.1], c: C.steel, bevel: 0 });
  });
  // roof: hatches, stowage basket at the rear
  b.cyl(0.36, 0.08, { at: [0.75, 1.16, 0.2], c: C.oliveL, seg: 10 });
  b.cyl(0.36, 0.08, { at: [-0.75, 1.16, 0.2], c: C.oliveL, seg: 10 });
  handle(b, [0.75, 1.21, 0.0], 0.25, [-90, 0, 0]);
  b.box([2.2, 0.08, 0.9], { at: [0, 1.17, -2.45], c: C.steelD, bevel: 0 });
  b.box([1.0, 0.1, 0.6], { at: [-0.4, 1.2, -2.45], c: C.oliveD, bevel: 0.04 });
  // rear: red tail lamps (red is allowed; never orange), hazard plate, tow hook
  b.mirrorX(() => { lamp(b, [1.15, 0.3, -2.97], 0.06, 'z', C.redLamp); });
  hazard(b, [0, -0.65, -2.92], 1.6, 0.22, 0.04, 8);
  shackle(b, [0, -1.0, -2.86], 0.12, [0, 90, 0]);
  s.anchors.cockpit = [0, 0.3, 1.6];
  // whips at the rear corners (vehicle only)
  const x = s.ex();
  antenna(x, [1.25, 1.12, -2.7], 1.6); antenna(x, [-1.25, 1.12, -2.7], 1.3); antenna(x, [1.25, 1.12, 1.0], 0.9);
}

export function kitMask(s: ModuleSpec): void {
  const b = s.body; // [2.1, 1, 2.1]
  b.box([2.0, 0.22, 2.0], { at: [0, -0.38, 0], c: C.oliveD, bevel: 0.05 });
  b.box([2.02, 0.06, 2.02], { at: [0, -0.26, 0], c: P, bevel: 0 });
  // fox-ear sensor pods at the front corners
  b.mirrorX(() => {
    b.frame([0.78, -0.26, 0.55], [0, -12, 0], () => {
      b.prism([[-0.35, 0], [0.35, 0], [-0.08, 0.76]], 0.26, { axis: 'x', c: O, bevel: 0.03 });
      b.prism([[-0.2, 0.08], [0.2, 0.08], [-0.05, 0.55]], 0.28, { axis: 'x', c: P, bevel: 0.01 });
      b.box([0.2, 0.16, 0.06], { at: [0, 0.22, 0.2], c: C.glass, glow: 0.6, bevel: 0 });
    });
  });
  // roof weapon station: ring, turret, sight, barrel
  b.cyl(0.55, 0.14, { at: [0, -0.2, -0.2], c: C.steelD, seg: 14 });
  b.box([0.9, 0.42, 0.95], { at: [0, 0.07, -0.2], c: C.oliveL, bevel: 0.07, taper: [0.85, 0.85] });
  b.box([0.34, 0.3, 0.32], { at: [0.5, 0.12, -0.05], c: C.greyD, bevel: 0.04 });
  b.cyl(0.09, 0.05, { axis: 'z', at: [0.5, 0.14, 0.13], c: C.glass, glow: 0.5, seg: 10 });
  b.box([0.3, 0.26, 0.4], { at: [-0.42, 0.06, -0.3], c: C.oliveD, bevel: 0.03 }); // ammo can
  b.cyl(0.11, 0.3, { axis: 'z', at: [0, 0.12, 0.38], c: C.steelD, seg: 10 }); // mantlet
  b.cyl(0.055, 0.62, { axis: 'z', at: [0, 0.12, 0.72], c: C.steelD, seg: 8 });
  b.cyl(0.08, 0.12, { axis: 'z', at: [0, 0.12, 0.98], c: C.steel, seg: 8 });
  bolts(b, [-0.8, -0.26, 0.95], [0.8, -0.26, 0.95], 6, 'z', 0.03);
  s.muzzle = [0, 0.12, 1.05];
  const x = s.ex();
  antenna(x, [-0.8, -0.27, -0.8], 1.2);
}

/** Nine tails on ONE rack: rods placed exactly as measure.ts pieceBoxes draws them (thick 0.18, len 4). */
export function kitTail(s: ModuleSpec): void {
  const b = s.body; // [1.8, 0.5, 1.8]
  const t = s.piece.tails!;
  b.cyl(0.86, 0.2, { at: [0, -0.15, 0], c: C.oliveD, seg: 18 });
  b.cyl(0.88, 0.05, { at: [0, -0.05, 0], c: P, seg: 18 });
  b.box([1.6, 0.18, 0.5], { at: [0, 0.12, 0], c: C.greyD, bevel: 0.04 });
  bolts(b, [-0.7, -0.03, 0.55], [0.7, -0.03, 0.55], 6, 'y', 0.03);
  const D = Math.PI / 180;
  for (let i = 0; i < t.n; i++) {
    const f = t.n === 1 ? 0 : i / (t.n - 1) - 0.5;
    const yaw = f * 2 * t.spread * D, pitch = t.pitch * D;
    const d = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const root: [number, number, number] = [f * t.base, s.piece.size[1] / 2, 0];
    b.frame(root, eulerToward(d), () => {
      const th = t.thick * 0.9;
      b.box([0.17, 0.17, 0.3], { at: [0, 0, 0.12], c: C.steelD, bevel: 0.03 }); // knuckle
      b.box([th, th, 3.3], { at: [0, 0, 1.85], c: O, bevel: 0.03 });
      for (const z of [0.7, 1.4, 2.1, 2.8]) b.box([0.2, 0.2, 0.1], { at: [0, 0, z], c: C.oliveD, bevel: 0.02 });
      b.box([0.175, 0.175, 0.35], { at: [0, 0, 3.15], c: P, bevel: 0.01 });
      b.box([0.27, 0.27, 0.45], { at: [0, 0, 3.75], c: C.greyD, bevel: 0.03 }); // launcher head
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.cyl(0.045, 0.04, { axis: 'z', at: [u * 0.065, v * 0.065, 3.98], c: C.black, seg: 8 });
    });
  }
  s.muzzle = [0, 0.25 + Math.sin(t.pitch * D) * t.len, -Math.cos(t.pitch * D) * t.len];
  s.anchors.salvo = [0, 0.25, 0];
}

/** Bogie: three wheels (r 0.76), pivot at the middle wheel. Half a (-Z) has the rear and middle wheels. */
export function kitBogie(s: ModuleSpec): void {
  const R = 0.76, W = 0.66;
  const zs = [-1.75, 0, 1.75];
  const half = (b: typeof s.body, z0: number, z1: number, zw: number[]) => {
    const zc = (z0 + z1) / 2, L = z1 - z0;
    b.mirrorX(() => {
      b.box([0.1, 0.18, L - 0.1], { at: [0.44, 0.42, zc], c: C.oliveD, bevel: 0.03 });
      for (const z of zw) {
        b.box([0.08, 0.45, 0.16], { at: [0.44, 0.12, z], c: C.steelD, bevel: 0.02 });
        b.cyl(0.07, 0.2, { at: [0.43, 0.36, z + 0.22], rot: [30, 0, 0], c: C.chrome, seg: 6 });
      }
    });
    for (const z of zw) {
      b.box([0.95, 0.05, 1.45], { at: [0, 0.79, z], c: C.oliveL, bevel: 0.02 }); // fender
      b.box([0.97, 0.03, 0.12], { at: [0, 0.8, z + 0.66], c: P, bevel: 0 });
    }
  };
  half(s.body, -2.5, 0, [zs[0], zs[1]]);
  half(s.b(), 0, 2.5, [zs[2]]);
  s.body.cyl(0.18, 0.9, { axis: 'x', at: [0, 0.62, 0], c: C.steelD, seg: 10 }); // hinge knuckle
  const ws = (zw: number[]) => (b: typeof s.body, ph: number) => {
    for (const z of zw) b.frame([0, 0, z], [ph, 0, 0], () => tyre(b, R, W, 16));
  };
  s.wheels.push({ half: 'a', radius: R, period: 45, build: ws([zs[0], zs[1]]) });
  s.wheels.push({ half: 'b', radius: R, period: 45, build: ws([zs[2]]) });
}
