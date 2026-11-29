/**
 * PHOENIX: armoured rescue / gunship helicopter (approved picture phoenix-battle-mil-v2.png). Dark olive armour with
 * GOLD (never orange, never red flames) markings, a gold beak nose on the cockpit pod, chin turret, ducted side fans,
 * tail boom with a shrouded fan. No fire or flame from any part. The four rotor blades fold into the 14 x 0.3 x 1 m
 * piece box when the rotor leaves its vehicle (two meshes: pair A and pair B, B turns 90 deg in flight).
 */
import type { ModuleSpec } from './rig';
import { C, PAINT, antenna, bolts, fanBlades, handle, lamp, ring, seam, shackle, slit } from './kit';
import type { PartBuilder } from '../../gfx/build';

const P = PAINT.PHOENIX;
const B = 0x3f4237;

export function phxCore(s: ModuleSpec): void {
  const b = s.body; // [2.5, 2.6, 6]
  b.box([2.3, 2.0, 3.8], { at: [0, -0.05, -0.85], c: B, bevel: 0.32 });
  b.box([2.1, 1.55, 1.9], { at: [0, -0.2, 1.85], c: B, bevel: 0.25, taper: [0.82, 0.8] });
  b.wedge([1.9, 0.95, 1.45], { at: [0, 0.62, 1.55], front: 0.12, c: C.glass, bevel: 0.05 }); // canopy
  b.box([0.06, 0.9, 1.3], { at: [0, 0.65, 1.55], rot: [-30, 0, 0], c: C.steelD, bevel: 0 }); // canopy frame
  // the gold beak: a hooked nose cone low on the front
  b.cone(0.62, 1.05, { axis: 'z', at: [0, -0.48, 2.42], scale: [1, 0.72, 1], c: P, seg: 12 });
  b.box([0.7, 0.16, 0.5], { at: [0, -0.86, 2.55], rot: [25, 0, 0], c: P, bevel: 0.05 });
  b.mirrorX(() => {
    b.cyl(0.11, 0.06, { axis: 'z', at: [0.62, -0.32, 2.62], c: C.glass, glow: 0.6, seg: 10 }); // sensor eyes
    // gold sweep from the beak along the flank
    b.box([0.04, 0.22, 3.6], { at: [1.13, 0.62, -0.6], c: P, bevel: 0 });
    b.box([0.04, 0.16, 1.3], { at: [0.92, 0.2, 2.0], rot: [0, -12, 20], c: P, bevel: 0 });
    // sliding door with window and hoist hook
    b.plate([1.6, 1.3, 0.06], { at: [1.15, -0.15, -0.5], rot: [0, 90, 0], c: 0x4a4d40 });
    b.box([0.05, 0.42, 0.55], { at: [1.18, 0.22, -0.2], c: C.glassD, bevel: 0 });
    b.box([0.05, 0.42, 0.55], { at: [1.18, 0.22, -0.9], c: C.glassD, bevel: 0 });
    handle(b, [1.2, -0.2, -1.25], 0.3, [0, 90, 0]);
    shackle(b, [1.16, 0.75, 0.6], 0.09, [0, 90, 0]);
    b.box([0.04, 0.12, 0.6], { at: [1.18, -0.85, -0.5], c: C.hazard, bevel: 0 });
    bolts(b, [1.15, -0.95, -2.6], [1.15, -0.95, 0.9], 10, 'x', 0.03);
    seam(b, [1.16, 0.45, -0.85], [0.02, 0.02, 3.6]);
    // turbine nacelles on the roof (cold intakes, no flame)
    b.cyl(0.3, 1.7, { axis: 'z', at: [0.55, 0.98, -1.1], c: C.greyD, seg: 12 });
    b.cyl(0.22, 0.05, { axis: 'z', at: [0.55, 0.98, -0.24], c: C.black, seg: 12 });
    b.vent(0.35, 0.3, { at: [0.55, 0.98, -1.97], rot: [0, 180, 0], n: 2, depth: 0.06 });
    lamp(b, [1.12, 0.1, 1.3], 0.05, 'x');
  });
  b.cyl(0.26, 0.3, { at: [0, 1.15, -0.3], c: C.steelD, seg: 12 }); // rotor mast base
  b.box([1.6, 0.25, 0.8], { at: [0, 0.9, 0.3], c: B, bevel: 0.08 });
  b.box([1.0, 0.04, 0.3], { at: [0, 1.04, 0.3], c: P, bevel: 0 });
  slit(b, [0, -1.02, -1.0], [0.4, 0.04, 0.1]);
  s.anchors.drones = [1.2, -0.3, -0.5];
  s.anchors.cockpit = [0, -0.2, 2.0];
  // vehicle-only: landing skids (to the ground under the pod) and whips
  const x = s.ex();
  x.mirrorX(() => {
    x.cyl(0.06, 3.8, { axis: 'z', at: [1.05, -2.0, 0.0], c: C.steelD, seg: 8 });
    x.cyl(0.06, 0.4, { at: [1.05, -1.85, 1.95], rot: [-50, 0, 0], c: C.steelD, seg: 8 });
    x.box([0.12, 0.75, 0.16], { at: [0.95, -1.6, 1.0], rot: [0, 0, -15], c: C.steelD, bevel: 0.02 });
    x.box([0.12, 0.75, 0.16], { at: [0.95, -1.6, -1.3], rot: [0, 0, -15], c: C.steelD, bevel: 0.02 });
  });
  antenna(x, [0.6, 1.28, -2.3], 0.9); antenna(x, [-0.4, 1.0, 0.9], 0.7);
}

export function phxGun(s: ModuleSpec): void {
  const b = s.body; // [1, 0.8, 1.6]
  b.box([0.8, 0.16, 1.1], { at: [0, 0.31, -0.2], c: C.steelD, bevel: 0.04 });
  b.cyl(0.16, 0.25, { at: [0, 0.16, 0.15], c: C.steelD, seg: 10 });
  b.sphere(0.3, { at: [0, -0.02, 0.18], c: B, seg: 14 });
  b.cyl(0.1, 0.05, { axis: 'z', at: [0.14, 0.08, 0.46], c: C.glass, glow: 0.5, seg: 10 });
  b.cyl(0.11, 0.2, { axis: 'z', at: [0, -0.06, 0.48], c: C.steelD, seg: 10 });
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; b.cyl(0.035, 0.32, { axis: 'z', at: [Math.cos(a) * 0.06, -0.06 + Math.sin(a) * 0.06, 0.66], c: C.steelD, seg: 6 }); }
  // rocket pod (hex tubes) on the left of the mount
  b.cyl(0.19, 0.85, { axis: 'z', at: [0.27, 0.08, -0.35], c: 0x4a4d40, seg: 12 });
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; b.cyl(0.04, 0.03, { axis: 'z', at: [0.27 + Math.cos(a) * 0.1, 0.08 + Math.sin(a) * 0.1, 0.08], c: C.black, seg: 6 }); }
  b.cyl(0.2, 0.06, { axis: 'z', at: [0.27, 0.08, 0.0], c: P, seg: 12 });
  s.muzzle = [0, -0.06, 0.8];
}

export function phxFan(s: ModuleSpec): void {
  const b = s.body; // [1.2, 1.2, 1.6]
  ring(b, [0, 0, 0.15], 0.5, 0.09, 0.9, 16, C.greyD);
  ring(b, [0, 0, 0.62], 0.52, 0.08, 0.12, 16, P);
  for (const a of [0, 90]) b.box([1.0, 0.05, 0.06], { at: [0, 0, -0.18], rot: [0, 0, a], c: C.steelD, bevel: 0 }); // stator
  b.cone(0.22, 0.55, { axis: 'z', at: [0, 0, -0.5], rot: [0, 180, 0], c: C.steel, seg: 10 });
  b.cyl(0.22, 0.4, { axis: 'z', at: [0, 0, -0.05], c: C.steelD, seg: 10 });
  bolts(b, [0, 0.55, -0.25], [0, 0.55, 0.55], 4, 'y', 0.03);
  b.box([0.3, 0.06, 0.25], { at: [0, -0.56, 0.4], c: C.hazard, bevel: 0 });
  s.spins.push({ half: 'a', kind: 'fan', at: [0, 0, 0.32], axis: 'z', build: (f) => fanBlades(f, 0.46, 9, C.steel, 0.12, 30) });
}

function blade(b: PartBuilder, sx: 1 | -1, z: number): void {
  b.frame([sx * 3.9, 0, z], [0, 0, 0], () => {
    b.box([6.2, 0.06, 0.4], { c: C.steelD, bevel: 0.01 });
    b.box([0.5, 0.065, 0.41], { at: [sx * 2.7, 0, 0], c: P, bevel: 0 }); // gold tip
    b.box([1.2, 0.065, 0.12], { at: [sx * 0.6, 0, 0.12], c: P, bevel: 0 }); // gold stripe
  });
  b.box([1.0, 0.1, 0.3], { at: [sx * 0.85, 0, z], c: C.steel, bevel: 0.02 }); // grip
}

/** Rotor head: A = hub + two blades (offset to one side of the hub line), B = the other two (spinner rotorB). */
export function phxRotor(s: ModuleSpec): void {
  const ZO = 0.23;
  s.spins.push({
    half: 'a', kind: 'rotorA', at: [0, 0, 0], axis: 'y', build: (b) => {
      b.cyl(0.42, 0.2, { c: C.steelD, seg: 14 });
      b.cyl(0.3, 0.08, { at: [0, 0.12, 0], c: P, seg: 14 });
      b.sphere(0.2, { at: [0, 0.12, 0], scale: [1, 0.12 / 0.2, 1], c: C.steel, seg: 10 });
      b.frame([0, 0.11, 0], [-90, 0, 0], () => b.bolts([0, 0, 0], [0, 0, 0], 1, { r: 0.03, ring: 6, ringR: 0.36, dir: 'z', c: C.chrome }));
      blade(b, 1, -ZO); blade(b, -1, ZO);
    },
  });
  s.spins.push({ half: 'a', kind: 'rotorB', at: [0, 0, 0], axis: 'y', build: (b) => { blade(b, 1, ZO); blade(b, -1, -ZO); } });
}

export function phxTail(s: ModuleSpec): void {
  const b = s.body; // [0.8, 1.2, 7]
  b.cyl(0.2, 5.6, { r2: 0.38, axis: 'z', at: [0, 0.05, 0.7], c: B, seg: 12 });
  b.cyl(0.4, 0.3, { axis: 'z', at: [0, 0.05, 3.3], c: C.steelD, seg: 12 });
  b.cyl(0.33, 0.35, { r2: 0.35, axis: 'z', at: [0, 0.05, 1.8], c: P, seg: 12 });
  b.box([0.8, 0.05, 0.45], { at: [0, 0.05, -1.7], c: B, bevel: 0.01 }); // stabiliser
  b.box([0.82, 0.06, 0.12], { at: [0, 0.05, -1.5], c: P, bevel: 0 });
  b.prism([[-2.3, 0.2], [-1.3, 0.2], [-2.2, 0.6], [-2.6, 0.6]], 0.08, { axis: 'x', c: B, bevel: 0.01 }); // dorsal fin
  ring(b, [0, 0.05, -2.92], 0.44, 0.08, 0.3, 14, B, 'x');
  b.box([0.12, 0.2, 0.9], { at: [0, -0.42, -2.92], c: B, bevel: 0.02 });
  lamp(b, [0, 0.52, -2.92], 0.04, 'y', C.redLamp);
  bolts(b, [0, 0.42, 3.0], [0, 0.3, -1.0], 8, 'y', 0.025);
  s.spins.push({ half: 'a', kind: 'tailfan', at: [0, 0.05, -2.92], axis: 'x', build: (f) => f.frame([0, 0, 0], [0, 90, 0], () => fanBlades(f, 0.38, 7, C.steel, 0.1, 25)) });
}
