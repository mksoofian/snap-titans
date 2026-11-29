/**
 * LADON: armoured crane truck (approved picture ladon-battle-mil-v1.png). Olive armour, green (MACHINES colour) bands
 * and diagonal stripes, telescopic box boom with a hook on its cable, three-jaw grab arm, outriggers, two-axle carriage.
 * No torch anywhere.
 */
import type { ModuleSpec } from './rig';
import { C, PAINT, antenna, bolts, handle, hazard, hazardSlant, lamp, seam, shackle, slit, tyre } from './kit';

const P = PAINT.LADON;
const O = C.olive;

export function ladCarriage(s: ModuleSpec): void {
  const b = s.body; // [3, 1.2, 8]
  const R = 0.6, W = 0.7, axles = [-2.55, 2.15];
  b.box([1.3, 0.45, 7.8], { at: [0, 0.1, 0], c: C.greyD, bevel: 0.05 });
  b.box([2.9, 0.18, 7.4], { at: [0, 0.48, 0], c: C.oliveD, bevel: 0.04 });
  b.mirrorX(() => {
    b.box([0.7, 0.55, 2.4], { at: [1.1, 0.12, -0.2], c: O, bevel: 0.05 }); // side lockers between the axles
    b.box([0.04, 0.2, 2.2], { at: [1.46, 0.2, -0.2], c: P, bevel: 0 });
    handle(b, [1.46, -0.02, -0.2], 0.4, [0, 90, 0]);
    for (const z of axles) {
      b.box([0.6, 0.16, 0.2], { at: [0.55, -0.05, z], c: C.steelD, bevel: 0.02 }); // axle arm
      b.box([0.85, 0.05, 1.5], { at: [1.1, 0.58, z], c: C.oliveL, bevel: 0.02 }); // fender
    }
    lamp(b, [1.2, 0.25, 3.92], 0.07, 'z');
    lamp(b, [1.2, 0.25, -3.92], 0.07, 'z', C.redLamp);
    shackle(b, [0.6, -0.15, 3.85], 0.13, [0, 90, 0]);
    shackle(b, [0.6, -0.15, -3.85], 0.13, [0, 90, 0]);
  });
  b.box([2.8, 0.35, 0.25], { at: [0, 0.05, 3.85], c: C.greyD, bevel: 0.04 });
  b.box([2.8, 0.35, 0.25], { at: [0, 0.05, -3.85], c: C.greyD, bevel: 0.04 });
  hazard(b, [0, 0.05, -3.99], 1.8, 0.25, 0.03, 8);
  b.vent(0.8, 0.22, { at: [0, 0.05, 3.98], n: 2, depth: 0.06 });
  const ws = (b2: typeof b, ph: number) => {
    for (const z of axles) for (const x of [-1.12, 1.12]) b2.frame([x, 0, z], [ph, 0, 0], () => tyre(b2, R, W, 16));
  };
  s.wheels.push({ half: 'a', radius: R, period: 45, build: ws });
}

export function ladCore(s: ModuleSpec): void {
  const b = s.body; // [3, 3, 7]
  // armoured cab at the front (+Z)
  b.box([2.9, 2.2, 2.7], { at: [0, -0.35, 2.1], c: O, bevel: 0.12, taper: [0.92, 0.88] });
  b.box([2.94, 0.7, 2.0], { at: [0, -1.05, 2.3], c: P, bevel: 0.05 });
  b.box([2.0, 0.4, 0.05], { at: [0, 0.35, 3.42], rot: [-10, 0, 0], c: C.glass, glow: 0.35, bevel: 0 });
  seam(b, [0, 0.35, 3.44], [0.04, 0.42, 0.03]);
  b.mirrorX(() => {
    slit(b, [1.0, -0.55, 3.46], [0.45, 0.06, 0.04]);
    b.vent(0.45, 0.25, { at: [0.45, -1.25, 3.46], n: 2, depth: 0.06 });
    b.box([0.05, 0.4, 1.0], { at: [1.42, 0.3, 2.3], c: C.glassD, bevel: 0 });
    b.frame([1.46, -0.3, 1.6], [0, 90, 0], () => hazardSlant(b, [0, 0, 0], 0.9, 0.8, 5));
    for (let i = 0; i < 3; i++) b.cyl(0.08, 0.3, { axis: 'z', at: [1.15 - (i % 2) * 0.17, -0.9 + Math.floor(i / 2) * 0.17, 3.42], c: C.steelD, seg: 8 });
    bolts(b, [1.42, 0.75, 0.9], [1.42, 0.75, 3.3], 7, 'x', 0.03);
  });
  // roll cage on the cab roof
  for (const x of [-1.15, 1.15]) b.tube([[x, 0.75, 0.9], [x, 1.05, 1.1], [x, 1.05, 3.1], [x, 0.75, 3.3]], 0.04, { c: C.steelD });
  b.tube([[-1.15, 1.05, 3.1], [1.15, 1.05, 3.1]], 0.04, { c: C.steelD });
  b.box([0.8, 0.12, 0.6], { at: [0.3, 0.83, 2.0], c: C.oliveD, bevel: 0.03 });
  // deck behind the cab, slewing ring, winch drum, engine block
  b.box([3.0, 1.0, 4.3], { at: [0, -1.0, -1.35], c: C.oliveD, bevel: 0.06 });
  b.box([3.02, 0.25, 4.3], { at: [0, -0.7, -1.35], c: P, bevel: 0.02 });
  b.cyl(1.05, 0.3, { at: [-0.5, -0.35, -0.4], c: C.steelD, seg: 20 });
  b.frame([-0.5, -0.19, -0.4], [-90, 0, 0], () => b.bolts([0, 0, 0], [0, 0, 0], 1, { r: 0.04, ring: 12, ringR: 0.9, dir: 'z', c: C.steel }));
  b.box([2.6, 1.2, 1.5], { at: [0, 0.0, -1.95], c: O, bevel: 0.06 }); // winch cheeks
  b.cyl(0.62, 1.9, { axis: 'x', at: [0, 0.75, -1.95], c: C.greyD, seg: 16 });
  for (let i = 0; i < 9; i++) b.cyl(0.66, 0.12, { axis: 'x', at: [-0.8 + i * 0.2, 0.75, -1.95], c: C.steel, seg: 16 });
  b.mirrorX(() => b.box([0.15, 1.5, 1.5], { at: [1.02, 0.55, -1.95], c: O, bevel: 0.04 }));
  b.box([2.8, 1.6, 0.75], { at: [0, -0.2, -3.1], c: O, bevel: 0.06 });
  b.vent(1.4, 0.9, { at: [0, -0.1, -3.48], rot: [0, 180, 0], n: 4, depth: 0.08 });
  b.cyl(0.11, 0.9, { at: [1.1, 1.0, -3.1], c: C.steel, seg: 8 }); // exhaust
  b.cyl(0.13, 0.1, { at: [1.1, 1.42, -3.1], c: C.steelD, seg: 8 });
  for (const x of [-1.3, 1.3]) b.tube([[x, 0.6, -0.6], [x, 1.0, -0.8], [x, 1.0, -3.3], [x, 0.6, -3.4]], 0.035, { c: C.steelD });
  b.prism([[-0.3, 0], [0.3, 0], [0, 0.45]], 0.03, { at: [0.6, -0.5, -0.4], rot: [0, 90, 0], c: C.white, bevel: 0 }); // hazard triangle
  lamp(b, [1.45, 0.5, -3.3], 0.06, 'x', C.lamp);
  s.anchors.winch = [0, 0.75, -1.95];
  const x = s.ex();
  antenna(x, [1.0, 0.82, 1.2], 1.5); antenna(x, [-1.2, 0.82, 1.4], 1.1);
}

/** Telescopic box boom: base section, inner section, wedge head with the sheave; hook block and hook on the cable. */
export function ladBoom(s: ModuleSpec): void {
  const b = s.body; // [1.8, 1.8, 9]
  b.box([1.7, 1.5, 4.4], { at: [0, 0.1, -2.2], c: O, bevel: 0.08 });
  b.box([1.4, 1.25, 3.0], { at: [0, 0.15, 1.1], c: O, bevel: 0.07 });
  b.box([1.6, 1.45, 1.4], { at: [0, 0.12, 3.2], c: O, bevel: 0.1, taper: [0.95, 0.75] });
  for (const z of [-3.5, -1.2]) b.box([1.74, 1.54, 0.45], { at: [0, 0.1, z], c: P, bevel: 0.03 });
  b.box([1.44, 1.29, 0.4], { at: [0, 0.15, 1.9], c: P, bevel: 0.03 });
  b.box([1.64, 1.49, 0.3], { at: [0, 0.12, 3.55], c: P, bevel: 0.03 });
  b.box([1.74, 1.54, 0.12], { at: [0, 0.1, 0.0], c: C.steelD, bevel: 0.02 }); // collar
  b.mirrorX(() => {
    bolts(b, [0.86, 0.75, -4.2], [0.86, 0.75, -0.2], 12, 'x', 0.035);
    bolts(b, [0.86, -0.55, -4.2], [0.86, -0.55, -0.2], 12, 'x', 0.035);
    seam(b, [0.86, 0.1, -2.2], [0.02, 0.02, 4.2]);
    b.box([0.12, 0.5, 0.5], { at: [0.8, -0.1, 4.05], c: C.steelD, bevel: 0.03 }); // sheave cheek
  });
  b.cyl(0.36, 0.5, { axis: 'x', at: [0, -0.1, 4.05], c: C.steel, seg: 14 }); // sheave
  b.cyl(0.38, 1.0, { axis: 'x', at: [0, -0.45, -4.15], c: C.steelD, seg: 12 }); // root pin lugs
  b.cyl(0.1, 2.0, { axis: 'z', at: [0, -0.62, -2.6], c: C.chrome, seg: 8 }); // luffing ram
  b.cyl(0.16, 1.6, { axis: 'z', at: [0, -0.62, -3.6], c: C.oliveD, seg: 10 });
  // cable, hook block (hazard stripes) and hook, all inside the box
  b.cyl(0.03, 0.25, { at: [0, -0.36, 4.05], c: C.steel, seg: 6 });
  b.box([0.55, 0.22, 0.36], { at: [0, -0.52, 4.05], c: C.hazard, bevel: 0.03 });
  for (let i = 0; i < 3; i++) b.box([0.08, 0.24, 0.38], { at: [-0.18 + i * 0.18, -0.52, 4.05], rot: [0, 0, 30], c: C.black, bevel: 0 });
  b.torus(0.15, 0.055, { at: [0, -0.74, 4.05], rot: [0, 90, 0], arc: 260, c: C.scrape, seg: 14 });
  s.anchors.hook = [0, -0.74, 4.05];
}

/** Grab arm (crusher): root knuckle, two arm segments with rams, wrist and three jaws. */
export function ladGrab(s: ModuleSpec): void {
  const b = s.body; // [1.4, 1.6, 6]
  b.cyl(0.36, 0.9, { axis: 'x', at: [0, -0.35, -2.6], c: C.steelD, seg: 12 });
  b.box([0.75, 0.7, 3.0], { at: [0, -0.2, -1.2], c: O, bevel: 0.07 });
  b.box([0.77, 0.15, 2.6], { at: [0, 0.1, -1.2], c: P, bevel: 0.02 });
  b.box([0.6, 0.55, 1.9], { at: [0, 0.1, 0.95], rot: [-10, 0, 0], c: O, bevel: 0.06 });
  b.cyl(0.25, 0.85, { axis: 'x', at: [0, -0.05, 0.1], c: C.steelD, seg: 12 }); // elbow
  b.mirrorX(() => {
    b.cyl(0.08, 1.4, { axis: 'z', at: [0.42, 0.25, -1.4], c: C.chrome, seg: 8 });
    b.cyl(0.12, 1.0, { axis: 'z', at: [0.42, 0.25, -2.2], c: C.oliveD, seg: 10 });
    bolts(b, [0.38, -0.45, -2.5], [0.38, -0.45, 0.1], 7, 'x', 0.03);
  });
  b.tube([[0.2, 0.25, -2.4], [0.3, 0.45, -1.0], [0.2, 0.4, 0.6], [0.15, 0.35, 1.7]], 0.035, { c: C.black });
  b.box([0.9, 0.75, 0.5], { at: [0, 0.2, 1.95], c: C.greyD, bevel: 0.06 }); // wrist
  b.cyl(0.3, 0.92, { axis: 'x', at: [0, 0.2, 2.25], c: C.steelD, seg: 12 });
  // three jaws: two above (outer), one below (middle)
  for (const x of [-0.28, 0.28]) {
    b.box([0.22, 0.2, 0.7], { at: [x, 0.5, 2.5], rot: [-12, 0, 0], c: C.scrape, bevel: 0.03 });
    b.box([0.2, 0.18, 0.4], { at: [x, 0.36, 2.83], rot: [50, 0, 0], c: C.scrape, bevel: 0.03 });
  }
  b.box([0.3, 0.22, 0.7], { at: [0, -0.1, 2.5], rot: [12, 0, 0], c: C.scrape, bevel: 0.03 });
  b.box([0.28, 0.2, 0.4], { at: [0, 0.05, 2.83], rot: [-50, 0, 0], c: C.scrape, bevel: 0.03 });
  s.anchors.jaw = [0, 0.2, 2.95];
}

export function ladStab(s: ModuleSpec): void {
  const b = s.body; // [0.6, 0.6, 3.5]
  b.box([0.5, 0.42, 3.0], { at: [0, 0.06, -0.2], c: O, bevel: 0.04 });
  hazard(b, [0, 0.28, 0.85], 1.0, 0.03, 0.46, 6, [0, 90, 0]);
  b.box([0.52, 0.1, 0.6], { at: [0, 0.06, -1.2], c: P, bevel: 0.01 });
  b.cyl(0.2, 0.55, { axis: 'x', at: [0, 0, -1.55], c: C.steelD, seg: 10 }); // root hinge
  b.cyl(0.15, 0.36, { at: [0, 0.05, 1.42], c: C.chrome, seg: 10 }); // jack
  b.box([0.58, 0.2, 0.58], { at: [0, -0.2, 1.43], c: C.steelD, bevel: 0.03 }); // foot pad
  bolts(b, [-0.22, -0.09, 1.2], [0.22, -0.09, 1.2], 3, 'y', 0.03);
}
