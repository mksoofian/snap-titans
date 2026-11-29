/**
 * BEHEMOTH: twin-cab tracked bulldozer (approved picture behemoth-battle-mil-v1.png). Olive hull, deep red panels
 * (pulled away from orange), split curved blade, hydraulic horn rams whose tines curve UP, perforated stack mortars.
 */
import type { ModuleSpec } from './rig';
import { C, PAINT, antenna, bolts, hazard, lamp, seam, shackle, slit } from './kit';

const P = PAINT.BEHEMOTH;
const O = C.olive;

export function behCore(s: ModuleSpec): void {
  const b = s.body; // [6, 3, 5]
  b.box([5.8, 1.5, 4.8], { at: [0, -0.72, 0], c: O, bevel: 0.14 });
  b.box([5.86, 0.32, 4.2], { at: [0, -0.62, -0.3], c: P, bevel: 0.02 });
  // front glacis with the two honeycomb grilles, lamps and shackles
  b.box([5.4, 0.7, 0.5], { at: [0, -0.15, 2.15], c: C.oliveL, bevel: 0.1, taper: [1, 0.6] });
  b.mirrorX(() => {
    b.vent(1.1, 0.7, { at: [0.75, -0.85, 2.42], n: 4, depth: 0.12 });
    shackle(b, [1.75, -1.15, 2.32], 0.14, [0, 90, 0]);
    slit(b, [0.85, 0.12, 2.43], [0.6, 0.07, 0.04]);
    b.box([0.12, 0.6, 0.06], { at: [1.6, -0.5, 2.43], c: C.steelD, bevel: 0 });
    bolts(b, [2.85, -1.3, -2.1], [2.85, -1.3, 2.1], 10, 'x', 0.04);
    bolts(b, [2.85, 0.0, -2.1], [2.85, 0.0, 2.1], 10, 'x', 0.04);
    shackle(b, [2.84, -0.95, 0.6], 0.15, [0, 90, 0]);
    b.vent(0.8, 0.4, { at: [2.88, -0.2, -1.7], rot: [0, 90, 0], n: 3, depth: 0.08 });
    seam(b, [2.9, -0.95, 0], [0.02, 0.02, 4.6]);
  });
  // engine deck in the saddle between the cabs
  b.box([2.0, 0.55, 4.4], { at: [0, 0.27, -0.2], c: C.greyD, bevel: 0.06 });
  b.vent(1.4, 1.2, { at: [0, 0.56, -1.0], rot: [-90, 0, 0], n: 5, depth: 0.08 });
  b.box([1.8, 0.1, 0.12], { at: [0, 0.6, 1.6], c: C.white, bevel: 0 });
  // twin cabs (red tops, armoured glass)
  b.mirrorX(() => {
    b.box([1.9, 1.35, 2.5], { at: [1.9, 0.6, 0.65], c: O, bevel: 0.1, taper: [0.88, 0.86] });
    b.box([1.72, 0.45, 2.2], { at: [1.9, 1.06, 0.6], c: P, bevel: 0.08, taper: [0.9, 0.9] });
    b.box([0.6, 0.24, 0.05], { at: [1.55, 0.72, 1.88], rot: [-8, 0, 0], c: C.glass, glow: 0.35, bevel: 0 });
    b.box([0.6, 0.24, 0.05], { at: [2.25, 0.72, 1.88], rot: [-8, 0, 0], c: C.glass, glow: 0.35, bevel: 0 });
    b.box([0.05, 0.22, 0.9], { at: [2.83, 0.75, 0.9], c: C.glassD, bevel: 0 });
    for (let i = 0; i < 3; i++) b.cyl(0.08, 0.32, { axis: 'z', at: [2.55 - (i % 2) * 0.17, 0.25 + Math.floor(i / 2) * 0.17, 1.95], c: C.steelD, seg: 8 }); // smoke launchers
    b.box([0.5, 0.1, 0.5], { at: [1.9, 1.33, 0.2], c: C.oliveD, bevel: 0.03 }); // hatch
    // mortar mounts behind the cabs
    b.box([1.05, 1.42, 1.05], { at: [1.8, 0.78, -1.6], c: C.oliveD, bevel: 0.06 });
    b.box([1.1, 0.12, 1.1], { at: [1.8, 1.44, -1.6], c: C.steelD, bevel: 0.03 });
    b.vent(0.6, 0.6, { at: [2.33, 0.75, -1.6], rot: [0, 90, 0], n: 3, depth: 0.06 });
    // rear ladder and rails
    for (let i = 0; i < 4; i++) b.box([0.45, 0.04, 0.05], { at: [2.4, -1.1 + i * 0.32, -2.42], c: C.steel, bevel: 0 });
    b.box([0.04, 1.4, 0.05], { at: [2.2, -0.6, -2.42], c: C.steel, bevel: 0 });
    b.box([0.04, 1.4, 0.05], { at: [2.6, -0.6, -2.42], c: C.steel, bevel: 0 });
    lamp(b, [1.5, -0.1, -2.42], 0.07, 'z', C.redLamp);
  });
  hazard(b, [0, -1.2, -2.43], 2.4, 0.25, 0.04, 10);
  b.box([0.5, 0.5, 0.05], { at: [-2.0, -0.5, 2.43], c: C.white, bevel: 0 });
  s.anchors.blade = [0, -1.2, 3.2];
  const x = s.ex();
  antenna(x, [1.9, 1.3, 1.5], 1.5); antenna(x, [-1.9, 1.3, 1.5], 1.5); antenna(x, [0.6, 0.55, -2.2], 1.0);
}

/** Track pod: two 4.5 m halves (flipper hinge in the middle), a moving tread loop in each, red armoured skirts. */
export function behTrack(s: ModuleSpec): void {
  const half = (b: typeof s.body, zc: number, front: boolean) => {
    b.cyl(0.66, 1.05, { axis: 'x', at: [0, 0, zc - 0.95], c: C.steelD, seg: 14 });
    b.cyl(0.66, 1.05, { axis: 'x', at: [0, 0, zc + 0.95], c: C.steelD, seg: 14 });
    b.box([1.0, 0.5, 1.9], { at: [0, 0, zc], c: C.greyD, bevel: 0.05 });
    b.mirrorX(() => {
      b.plate([4.2, 1.05, 0.1], { at: [0.88, 0.32, zc], rot: [0, 90, 0], c: P });
      b.box([0.06, 0.16, 4.2], { at: [0.94, -0.12, zc], c: C.oliveD, bevel: 0.01 });
      shackle(b, [0.95, 0.38, zc + (front ? 1.0 : -1.0)], 0.15, [0, 90, 0]);
      bolts(b, [0.94, 0.78, zc - 1.95], [0.94, 0.78, zc + 1.95], 9, 'x', 0.035);
      b.cyl(0.09, 1.2, { axis: 'z', at: [0.95, 0.62, zc + (front ? -0.8 : 0.8)], c: C.steel, seg: 8 }); // rocket bottle
    });
    b.box([1.6, 0.07, 4.1], { at: [0, 1.19, zc], c: P, bevel: 0.02 });
    b.box([1.62, 0.075, 0.12], { at: [0, 1.19, zc + 1.2], c: C.oliveD, bevel: 0 });
    lamp(b, [0, 0.55, zc + (front ? 2.18 : -2.18)], 0.07, 'z', front ? C.lamp : C.redLamp);
  };
  half(s.body, -2.25, false);
  half(s.b(), 2.25, true);
  s.body.cyl(0.24, 1.9, { axis: 'x', at: [0, 1.0, -0.05], c: C.steelD, seg: 10 }); // flipper hinge
  s.treads.push({ half: 'a', len: 1.9, r: 0.82, w: 1.3, at: [0, 0, -2.25], c: C.steelD });
  s.treads.push({ half: 'b', len: 1.9, r: 0.82, w: 1.3, at: [0, 0, 2.25], c: C.steelD });
}

export function behBlade(s: ModuleSpec): void {
  const b = s.body; // [3, 1.5, 0.5]
  // concave moldboard (profile z, y), extruded across x
  b.prism([[-0.25, -0.75], [-0.25, 0.75], [0.25, 0.75], [0.11, 0.42], [0.0, 0.1], [0.0, -0.2], [0.12, -0.5], [0.25, -0.75]], 2.9, { axis: 'x', c: C.scrape, bevel: 0.04 });
  b.box([2.96, 0.2, 0.3], { at: [0, 0.66, -0.08], c: P, bevel: 0.04 });
  b.box([2.96, 0.12, 0.2], { at: [0, -0.68, 0.12], c: C.steelD, bevel: 0.02 });
  for (const x of [-1.2, -0.4, 0.4, 1.2]) b.box([0.14, 1.2, 0.12], { at: [x, 0, -0.2], c: P, bevel: 0.02 });
  b.mirrorX(() => {
    b.box([0.12, 1.48, 0.48], { at: [1.42, 0, 0], c: P, bevel: 0.03 });
    lamp(b, [1.3, 0.62, 0.2], 0.07, 'z');
    bolts(b, [1.45, -0.6, 0.25], [1.45, 0.6, 0.25], 5, 'z', 0.035);
  });
  bolts(b, [-1.35, 0.66, 0.08], [1.35, 0.66, 0.08], 10, 'z', 0.03);
}

/** Horn ram: hydraulic housing, chrome rod, steel tine that curves UP at the +Z end (inside its 0.6 m section). */
export function behHorn(s: ModuleSpec): void {
  const b = s.body; // [0.6, 0.6, 2.8]
  b.cyl(0.27, 1.0, { axis: 'z', at: [0, 0, -0.85], c: C.oliveD, seg: 14 });
  b.cyl(0.29, 0.12, { axis: 'z', at: [0, 0, -0.38], c: C.steel, seg: 14 });
  b.cyl(0.29, 0.12, { axis: 'z', at: [0, 0, -1.3], c: C.steel, seg: 14 });
  b.bolts([0, 0, -0.31], [0, 0, -0.31], 1, { r: 0.03, ring: 8, ringR: 0.22, c: C.chrome });
  b.cyl(0.13, 1.0, { axis: 'z', at: [0, 0, 0.12], c: C.chrome, seg: 12 });
  b.cyl(0.22, 0.28, { axis: 'z', at: [0, 0, 0.62], c: C.steelD, seg: 12 });
  b.taper([[0, -0.08, 0.7], [0, -0.04, 1.02], [0, 0.08, 1.25], [0, 0.34, 1.37]], 0.2, 0.02, { c: C.scrape, radial: 10, steps: 14 });
  b.tube([[0.2, 0.18, -1.2], [0.26, 0.24, -0.6], [0.18, 0.2, 0.0]], 0.03, { c: C.black });
}

/** Stack mortar: perforated exhaust tube on a trunnion mount, leaning forward 17 deg. Fires out of its top. */
export function behMortar(s: ModuleSpec): void {
  const b = s.body; // [1.2, 1.8, 1.2]
  b.box([1.1, 0.32, 1.1], { at: [0, -0.73, 0], c: C.steelD, bevel: 0.05 });
  b.mirrorX(() => {
    b.box([0.14, 0.75, 0.5], { at: [0.45, -0.3, 0], c: C.oliveD, bevel: 0.03 });
    b.cyl(0.13, 0.1, { axis: 'x', at: [0.54, -0.1, 0], c: C.steel, seg: 8 });
  });
  b.cyl(0.08, 0.6, { at: [0, -0.35, -0.35], rot: [-25, 0, 0], c: C.chrome, seg: 8 });
  b.frame([0, 0.12, 0.05], [17, 0, 0], () => {
    b.cyl(0.33, 1.3, { c: C.steel, seg: 16 });
    b.cyl(0.36, 0.12, { at: [0, 0.6, 0], c: C.steelD, seg: 16 });
    b.cyl(0.36, 0.1, { at: [0, -0.45, 0], c: P, seg: 16 });
    for (let r = 0; r < 4; r++) for (let i = 0; i < 8; i++) {
      const a = ((i + (r % 2) * 0.5) / 8) * Math.PI * 2;
      b.frame([0, -0.2 + r * 0.2, 0], [0, (a * 180) / Math.PI, 0], () => b.cyl(0.045, 0.03, { at: [0, 0, 0.33], rot: [90, 0, 0], c: C.black, seg: 6 }));
    }
    b.cyl(0.24, 0.05, { at: [0, 0.64, 0], c: C.black, seg: 12 });
  });
  s.muzzle = [0, 0.8, 0.25];
}
