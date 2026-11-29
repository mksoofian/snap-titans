/**
 * ASPIDOCHELONE: submarine on a wheeled road cradle (approved picture aspidochelone-battle-mil-v1.png). Dark grey
 * pressure hull with a violet (MACHINES colour) band, two very large shell wings of hex plates, rotary gun pods,
 * ducted stern pods with dive fins, cradle beams on eight wheels each.
 */
import type { ModuleSpec } from './rig';
import { C, PAINT, antenna, bolts, fanBlades, hazard, lamp, ring, seam, shackle, tyre } from './kit';

const P = PAINT.ASPIDOCHELONE;
const PD = 0x4e3a72;
const G = C.grey;

export function aspCore(s: ModuleSpec): void {
  const b = s.body; // [4, 4, 12]
  b.cyl(1.9, 9.0, { axis: 'z', at: [0, -0.05, -0.3], c: G, seg: 18 });
  b.sphere(1.9, { at: [0, -0.05, 4.2], scale: [1, 1, 0.88], c: G, seg: 18 });
  b.cyl(0.95, 1.2, { r2: 1.9, axis: 'z', at: [0, -0.05, -5.4], c: G, seg: 18 });
  // tile seams (rings) along the hull
  for (let i = 0; i < 6; i++) b.cyl(1.93, 0.06, { axis: 'z', at: [0, -0.05, -4.2 + i * 1.6], c: C.greyD, seg: 18 });
  b.mirrorX(() => {
    b.box([0.06, 0.4, 8.6], { at: [1.86, 0.3, -0.4], c: P, bevel: 0 }); // violet band
    for (let i = 0; i < 4; i++) {
      b.cyl(0.2, 0.1, { axis: 'x', at: [1.86, 0.95, -0.6 + i * 0.8], c: C.steelD, seg: 12 });
      b.cyl(0.14, 0.11, { axis: 'x', at: [1.88, 0.95, -0.6 + i * 0.8], c: C.glass, glow: 0.4, seg: 12 }); // portholes
    }
    b.torus(0.42, 0.07, { at: [1.9, -0.15, -2.4], rot: [0, 90, 0], c: C.steel, seg: 16 }); // round hatch
    b.cyl(0.36, 0.08, { axis: 'x', at: [1.88, -0.15, -2.4], c: C.greyD, seg: 16 });
    for (let i = 0; i < 5; i++) b.box([0.05, 0.04, 0.4], { at: [1.9, -0.95 + i * 0.25, 1.6], c: C.steel, bevel: 0 }); // ladder
    b.box([0.25, 0.25, 9.6], { at: [1.65, 1.55, -0.2], c: C.steelD, bevel: 0.04 }); // shield hinge rail
    bolts(b, [1.78, 1.7, -4.8], [1.78, 1.7, 4.4], 14, 'x', 0.035);
    // bow doors (half open, violet)
    b.frame([1.25, -0.05, 5.15], [0, 32, 0], () => b.plate([1.2, 2.6, 0.12], { c: P }));
    lamp(b, [1.5, 0.85, 4.95], 0.07, 'z');
    lamp(b, [1.3, -1.25, -5.3], 0.06, 'z', C.redLamp);
  });
  // deck: flat walkway, railing stanchions, missile hatches (closed), white marking
  b.box([2.2, 0.15, 8.4], { at: [0, 1.88, -0.6], c: C.greyD, bevel: 0.03 });
  for (let i = 0; i < 3; i++) {
    b.box([0.7, 0.08, 0.75], { at: [0, 1.98, -3.6 + i * 1.0], c: PD, bevel: 0.02 });
    seam(b, [0, 2.0, -3.6 + i * 1.0], [0.6, 0.02, 0.02]);
  }
  b.box([0.5, 0.04, 0.5], { at: [0, 1.97, 3.2], c: C.white, bevel: 0 });
  for (let i = 0; i < 6; i++) b.mirrorX(() => b.cyl(0.025, 0.12, { at: [1.0, 1.99, -4.2 + i * 1.6], c: C.steel, seg: 4 }));
  hazard(b, [0, 1.97, 2.4], 1.6, 0.03, 0.3, 8);
  shackle(b, [0, -1.6, 5.4], 0.18, [0, 90, 0]);
  s.anchors.shell = [0, 2.0, 0];
  s.anchors.cockpit = [0, 0.8, 0.5];
  // vehicle-only: periscope mast and whip antennae
  const x = s.ex();
  x.cyl(0.12, 1.6, { at: [0.3, 2.75, 2.6], c: C.steelD, seg: 8 });
  x.cyl(0.18, 0.28, { axis: 'z', at: [0.3, 3.55, 2.7], c: C.steelD, seg: 10 });
  x.cyl(0.13, 0.03, { axis: 'z', at: [0.3, 3.55, 2.85], c: C.glass, glow: 0.6, seg: 10 });
  antenna(x, [-0.6, 1.95, 2.2], 1.6); antenna(x, [-0.8, 1.95, -4.6], 1.2);
}

/** Shell wing: hex-plate raft (pointy hexes in rows), hinge arms underneath, a hazard edge. */
export function aspWing(s: ModuleSpec): void {
  const b = s.body; // [5, 0.6, 10]
  b.box([4.8, 0.2, 9.8], { at: [0, -0.18, 0], c: C.greyD, bevel: 0.05 });
  const R = 0.9, dx = Math.sqrt(3) * R, dz = 1.5 * R;
  let n = 0;
  for (let row = -3; row <= 3; row++) {
    const odd = Math.abs(row) % 2 === 1;
    const xs = odd ? [-dx / 2, dx / 2] : [-dx, 0, dx];
    for (const x of xs) {
      const c = (n++ % 3 === 1) ? PD : P;
      b.cyl(R * 0.94, 0.2, { at: [x, 0.0, row * dz], c, seg: 6 });
      b.cyl(R * 0.68, 0.08, { at: [x, 0.13, row * dz], c, seg: 6 });
      if (n % 2) b.frame([x, 0.11, row * dz], [-90, 0, 0], () => b.bolts([0, 0, 0], [0, 0, 0], 1, { r: 0.035, ring: 6, ringR: R * 0.72, dir: 'z', c: C.steel }));
    }
  }
  // the raft's long edges carry half hexes so the outline stays straight
  b.mirrorX(() => {
    for (let row = -3; row <= 3; row += 2) b.box([0.75, 0.2, R * 1.3], { at: [2.02, 0.0, row * dz], c: P, bevel: 0.04 });
    for (const z of [-3.2, 0, 3.2]) {
      b.box([0.3, 0.12, 0.5], { at: [1.6, -0.24, z], c: C.steelD, bevel: 0.02 }); // hinge arms
      b.cyl(0.08, 0.7, { axis: 'x', at: [1.9, -0.24, z], c: C.chrome, seg: 8 });
    }
  });
  hazard(b, [0, 0.02, 4.88], 3.6, 0.16, 0.04, 12);
  b.box([0.6, 0.02, 0.6], { at: [0.9, 0.18, -0.7], c: C.white, bevel: 0 });
}

/** Gun pod: armoured housing and a seven-barrel rotary launcher facing +Z (bow cannon / drum launcher). */
export function aspGun(s: ModuleSpec): void {
  const b = s.body; // [2.4, 2.1, 3]
  b.box([2.2, 1.9, 2.0], { at: [0, -0.02, -0.45], c: G, bevel: 0.14, taper: [0.88, 0.9] });
  b.mirrorX(() => {
    b.plate([1.7, 1.5, 0.1], { at: [1.12, -0.05, -0.4], rot: [0, 90, 0], c: P });
    bolts(b, [1.16, 0.75, -1.3], [1.16, 0.75, 0.5], 5, 'x', 0.035);
    b.box([0.3, 0.5, 0.6], { at: [0.9, -0.75, 0.75], c: C.greyD, bevel: 0.04 });
  });
  b.vent(1.0, 0.4, { at: [0, 0.6, -1.46], rot: [0, 180, 0], n: 3, depth: 0.08 });
  b.cyl(0.8, 0.4, { axis: 'z', at: [0, 0, 0.6], c: C.steelD, seg: 16 });
  b.cyl(0.72, 0.55, { axis: 'z', at: [0, 0, 0.9], c: G, seg: 16 });
  for (let i = 0; i < 3; i++) b.frame([0, 0, 0.92], [0, 0, 20 + i * 22], () => b.box([0.12, 0.3, 0.56], { at: [0, 0.68, 0], c: C.hazard, bevel: 0 }));
  const pts: [number, number][] = [[0, 0]];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; pts.push([Math.cos(a) * 0.42, Math.sin(a) * 0.42]); }
  for (const [x, y] of pts) {
    b.cyl(0.19, 1.2, { axis: 'z', at: [x, y, 0.85], c: C.steel, seg: 12 });
    b.cyl(0.13, 0.04, { axis: 'z', at: [x, y, 1.46], c: C.black, seg: 10 });
  }
  b.cyl(0.66, 0.1, { axis: 'z', at: [0, 0, 1.3], c: C.steelD, seg: 16 });
  s.muzzle = [0, 0, 1.5];
}

/** Stern pod: ducted propulsor (spinning prop) with its dive fin above. */
export function aspStern(s: ModuleSpec): void {
  const b = s.body; // [1.8, 2.4, 3]
  const y = -0.32;
  ring(b, [0, y, -0.2], 0.74, 0.12, 1.15, 18, G);
  ring(b, [0, y, 0.42], 0.77, 0.1, 0.12, 18, P);
  b.cyl(0.3, 1.0, { axis: 'z', at: [0, y, 0.95], c: C.greyD, seg: 12 }); // shaft housing to the hull
  b.cone(0.26, 0.5, { axis: 'z', at: [0, y, -0.85], rot: [0, 180, 0], c: C.steel, seg: 10 });
  for (const a of [45, 135]) b.box([1.45, 0.06, 0.08], { at: [0, y, -0.55], rot: [0, 0, a], c: C.steelD, bevel: 0 });
  b.prism([[-1.0, 0.42], [0.65, 0.42], [-0.1, 1.17], [-1.0, 1.17]], 0.14, { axis: 'x', c: P, bevel: 0.02 });
  b.prism([[-0.95, 0.95], [0.1, 0.95], [-0.1, 1.15], [-0.95, 1.15]], 0.16, { axis: 'x', c: C.hazard, bevel: 0 });
  bolts(b, [0, 0.5, -0.9], [0, 0.5, 0.5], 5, 'x', 0.03);
  lamp(b, [0, y - 0.84, 0.2], 0.04, 'y', C.lamp);
  s.spins.push({ half: 'a', kind: 'prop', at: [0, y, -0.05], axis: 'z', build: (f) => fanBlades(f, 0.66, 5, C.scrape, 0.22, 34) });
}

/** Cradle half: closed box beam with saddle blocks, eight wheels on four axles. */
export function aspCradle(s: ModuleSpec): void {
  const b = s.body; // [2.1, 2.2, 8]
  const R = 0.55, W = 0.42, axles = [-3.15, -2.0, 2.0, 3.15];
  b.box([1.0, 0.7, 7.7], { at: [0, 0.48, 0], c: C.greyD, bevel: 0.06 });
  b.box([1.04, 0.16, 7.2], { at: [0, 0.6, 0], c: P, bevel: 0.01 });
  for (const z of [-2.6, 0, 2.6]) b.box([0.9, 0.24, 0.9], { at: [0, 0.97, z], c: C.steelD, bevel: 0.04 }); // saddle blocks
  for (const z of [-1.0, 1.0]) b.box([0.5, 0.55, 0.3], { at: [0, 0.8, z], rot: [z * 20, 0, 0], c: C.steel, bevel: 0.03 }); // struts
  b.mirrorX(() => {
    for (const z of axles) {
      b.box([0.2, 0.42, 0.3], { at: [0.38, 0.05, z], c: C.steelD, bevel: 0.03 }); // axle carrier
      b.box([0.5, 0.05, 0.95], { at: [0.78, 0.07, z], c: C.greyD, bevel: 0.01 }); // fender
    }
    bolts(b, [0.51, 0.3, -3.6], [0.51, 0.3, 3.6], 14, 'x', 0.03);
    seam(b, [0.51, 0.75, 0], [0.02, 0.02, 7.6]);
  });
  for (const zs of [1, -1]) {
    hazard(b, [0, 0.48, zs * 3.86], 0.9, 0.5, 0.03, 6);
    shackle(b, [0, 0.12, zs * 3.88], 0.13, [0, 90, 0]);
    lamp(b, [0.35, 0.78, zs * 3.87], 0.06, 'z', zs > 0 ? C.lamp : C.redLamp);
  }
  const ws = (b2: typeof b, ph: number) => {
    for (const z of axles) for (const x of [-0.78, 0.78]) b2.frame([x, -R * 1.0, z], [ph, 0, 0], () => tyre(b2, R, W, 16));
  };
  s.wheels.push({ half: 'a', radius: R, period: 45, build: ws });
}
