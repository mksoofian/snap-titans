/**
 * Standing-form detail (art pass, 29 Nov): purpose-built geometry owned by each standing form, drawn only while it
 * stands (it grows in during the second half of the change). One merged mesh per role (body, head, arms, legs, tail),
 * authored in the CHASSIS frame of the standing pose without animation; machines/index.ts poses each mesh with its
 * role's transform. Joints, armour, claws, jaws, eyes: the same cel / ink material and palette as the machine.
 * Eyes glow in the machine's own colour (never orange).
 */
import * as THREE from 'three';
import { PartBuilder, type V3 } from '../../gfx/build';
import type { MachineId } from '../types';
import { C, PAINT, eulerToward } from './kit';
import { seatPoint, type Role } from './forms';
import { TEEN } from '../cast';

/** consistency pass (cast=mil): the standing form reads as the same vehicle stood up: olive / steel armour (the
 *  machine's BASE), its colour only on stripes and markings, as on its `*-whole.glb` vehicle. TEEN keeps the old
 *  painted plates (its code-built form is only a fallback). `mk` = a marking (always the paint), `pl(paint, base)` = a
 *  big plate (mil: the base armour) */
const MIL = !TEEN;
const pl = (paint: number, base: number): number => (MIL ? base : paint);

export type Parts = Partial<Record<Role, PartBuilder>>;
type Size = (key: string) => readonly number[];

const EYE: Record<MachineId, number> = {
  KITSUNE: 0x63c6ff, PHOENIX: 0xffd54a, BEHEMOTH: 0xff4a5a, LADON: 0x5dffb0, ASPIDOCHELONE: 0xc59bff,
};

// ------------------------------------------------------------------ helpers
const v3 = (a: V3): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);
const mid = (a: V3, b: V3, t = 0.5): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mx = (a: V3): V3 => [-a[0], a[1], a[2]];
/** run fn in a frame at `a` whose +Z points at `b` (local +X stays level); len = |b - a| */
function along(b: PartBuilder, a: V3, c: V3, fn: (len: number) => void, roll = 0): void {
  const d = v3(c).sub(v3(a));
  const len = d.length();
  b.frame(a, eulerToward(d), () => b.frame([0, 0, 0], [0, 0, roll], () => fn(len)));
}
/** a bevelled limb box from a to c: w across (x), d deep (y) */
function seg(b: PartBuilder, a: V3, c: V3, w: number, d: number, col: number, o: { bevel?: number; taper?: [number, number]; roll?: number; ext?: number } = {}): void {
  const e = o.ext ?? 0;
  along(b, a, c, (len) => b.box([w, d, len + e * 2], { at: [0, 0, len / 2], c: col, bevel: o.bevel ?? Math.min(w, d) * 0.22, taper: o.taper }), o.roll ?? 0);
}
/** a round limb (tapered) from a to c */
function rod(b: PartBuilder, a: V3, c: V3, r0: number, r1: number, col: number, seg = 8): void {
  along(b, a, c, (len) => b.cyl(r0, len, { axis: 'z', r2: r1, at: [0, 0, len / 2], c: col, seg }));
}
/** a hinge: drum along x with darker caps */
function hinge(b: PartBuilder, at: V3, r: number, w: number, col: number = C.steelD): void {
  b.cyl(r, w, { axis: 'x', at, c: col, seg: 10 });
  b.cyl(r * 0.55, w + 0.12, { axis: 'x', at, c: C.steel, seg: 8 });
}
/** a ball joint */
function ball(b: PartBuilder, at: V3, r: number, col: number = C.steelD): void { b.sphere(r, { at, c: col, seg: 8 }); }
/** a hydraulic piston from a to c (sleeve dark, rod chrome) */
function piston(b: PartBuilder, a: V3, c: V3, r: number): void {
  along(b, a, c, (len) => {
    b.cyl(r, len * 0.55, { axis: 'z', at: [0, 0, len * 0.275], c: C.steelD, seg: 6 });
    b.cyl(r * 0.55, len * 0.5, { axis: 'z', at: [0, 0, len * 0.75], c: C.chrome, seg: 6 });
  });
}
/** a curved claw / horn: tapered tube from a, bulging toward `bend`, to its tip c */
function claw(b: PartBuilder, a: V3, bend: V3, c: V3, r: number, col: number = C.chrome): void {
  b.taper([a, bend, c], r, 0.01, { c: col, radial: 6, steps: 6 });
}
/** a cable: a slack tube between two points */
function cable(b: PartBuilder, a: V3, c: V3, sag: number, r = 0.06): void {
  const m0 = mid(a, c), m: V3 = [m0[0], m0[1] - sag, m0[2]];
  b.tube([a, m, c], r, { c: C.black, seg: 8, radial: 4 });
}
/** an armour plate between a and c: a flat chamfered slab w wide, t thick, pushed out along `out` */
function plateOn(b: PartBuilder, a: V3, c: V3, w: number, t: number, col: number, roll = 0, taper: [number, number] = [1, 1]): void {
  along(b, a, c, (len) => b.box([w, t, len], { at: [0, 0, len / 2], c: col, bevel: Math.min(t * 0.45, 0.1), taper }), roll);
}

// ------------------------------------------------------------------ Kitsune: upright blue fox
function kitsune(P: Parts, sz: Size): void {
  const B = P.body!, H = P.head!, AL = P.armL!, AR = P.armR!, LL = P.legL!, LR = P.legR!;
  const MK = PAINT.KITSUNE, BL = pl(MK, C.olive), W = pl(C.white, MK), WF = pl(C.white, C.greyL), O = C.olive, OD = C.oliveD, eye = EYE.KITSUNE;
  // ---- legs: hip ball, thigh armour, knee cap, ankle, splayed toes and a heel spur (bogie: half b on top = thigh)
  const bog = sz('kit.bogie');
  for (const [L, S, key, s] of [[LL, P.shinL!, 'kit.bogie#1', 1], [LR, P.shinR!, 'kit.bogie#0', -1]] as const) {
    const pt = (p: [number, number, number], h: 'a' | 'b' = 'a'): V3 => seatPoint('KITSUNE', key, bog, p, h);
    const hip = pt([0, 0, 2.45], 'b'), knee = pt([0, 0, 0]), ank = pt([0, 0, -2.4]);
    const out: V3 = [s * 0.62, 0, 0];
    ball(L, hip, 0.62);
    // thigh: blue armour on the outside, a white stripe, a piston down the front
    plateOn(L, add(hip, [s * 0.58, 0.1, 0]), add(mid(hip, knee, 0.85), [s * 0.6, 0, 0]), 1.15, 0.28, BL, 0, [0.8, 1]);
    plateOn(L, add(hip, [s * 0.75, -0.2, 0.1]), add(mid(hip, knee, 0.7), [s * 0.74, 0, 0.1]), 0.35, 0.12, W);
    plateOn(L, add(hip, [-s * 0.55, 0, 0]), add(mid(hip, knee, 0.8), [-s * 0.56, 0, 0]), 0.9, 0.22, O);
    hinge(L, knee, 0.5, 1.5);
    // knee cap: a forward wedge
    S.frame(add(knee, [0, 0.15, 0.55]), [20, 0, 0], () => S.prism([[-0.5, -0.45], [0.5, -0.45], [0.42, 0.45], [-0.42, 0.45]], 0.55, { axis: 'z', c: pl(W, C.steel), bevel: 0.08 }));
    // shin guard on the outer face of the lower half, and on the inner (a stripe of the machine's colour down it)
    plateOn(S, add(knee, [s * 0.6, -0.2, 0]), add(ank, [s * 0.6, 0.3, 0]), 1.05, 0.22, BL, 0, [0.75, 1]);
    if (MIL) plateOn(S, add(knee, [s * 0.73, -0.3, 0.05]), add(ank, [s * 0.73, 0.4, 0.05]), 0.28, 0.06, MK);
    plateOn(S, add(knee, [-s * 0.56, -0.2, 0]), add(ank, [-s * 0.56, 0.3, 0]), 0.8, 0.2, OD);
    piston(S, add(knee, [0, 0.2, 0.55]), add(mid(knee, ank, 0.5), [0, 0, 0.55]), 0.11);
    // foot: an ankle drum, three splayed armoured toes with claws, a heel spur back
    const af: V3 = [ank[0], 0.55, ank[2]];
    hinge(S, af, 0.38, 1.2);
    for (const t of [-1, 0, 1]) {
      const yaw = t * 0.32 + s * 0.08, len = t === 0 ? 1.9 : 1.55;
      const tip: V3 = [af[0] + Math.sin(yaw) * len, 0.22, af[2] + Math.cos(yaw) * len];
      seg(S, af, tip, 0.42, 0.38, t === 0 ? pl(BL, OD) : O, { bevel: 0.1, taper: [0.7, 1] });
      claw(S, add(tip, [0, 0.05, 0]), add(tip, [Math.sin(yaw) * 0.35, 0.08, Math.cos(yaw) * 0.35]), add(tip, [Math.sin(yaw) * 0.55, -0.18, Math.cos(yaw) * 0.55]), 0.13);
    }
    seg(S, af, [af[0], 0.2, af[2] - 1.15], 0.38, 0.34, OD, { bevel: 0.08 });
    void out;
  }
  // ---- pelvis and torso (body role): hip block, belt, abdomen ribs, a V chest with a white fox chevron, collar
  B.box([3.0, 0.9, 1.6], { at: [0, 4.75, 0.75], c: OD, bevel: 0.18, taper: [1.08, 1] });
  B.frame([0, 4.65, 1.62], [8, 0, 0], () => B.prism([[-0.6, 0.35], [0.6, 0.35], [0.25, -0.5], [-0.25, -0.5]], 0.25, { axis: 'z', c: MK, bevel: 0.05 }));
  B.mirrorX(() => { hinge(B, [1.55, 4.7, 0.9], 0.42, 0.4); });
  for (let i = 0; i < 3; i++) B.box([1.55 - i * 0.05, 0.36, 1.25], { at: [0, 5.35 + i * 0.42, 0.75 - i * 0.03], c: i % 2 ? C.steelD : C.greyD, bevel: 0.08 });
  piston(B, [0.7, 5.1, 0.2], [0.85, 6.6, 0.2], 0.1); piston(B, [-0.7, 5.1, 0.2], [-0.85, 6.6, 0.2], 0.1);
  // chest: an extruded hexagon (wide at the shoulders, narrow at the waist), blue, with white V over it
  B.prism([[-1.0, 6.4], [1.0, 6.4], [1.95, 7.6], [1.85, 9.0], [-1.85, 9.0], [-1.95, 7.6]], 2.0, { axis: 'z', at: [0, 0, 0.55], c: BL, bevel: 0.16 });
  B.frame([0, 0, 1.15], [0, 0, 0], () => {
    B.prism([[-1.7, 8.95], [-1.15, 8.95], [0, 7.25], [1.15, 8.95], [1.7, 8.95], [0, 6.55]], 0.25, { axis: 'z', at: [0, 0, 0.42], c: W, bevel: 0.06 });
    // the fox-fire core: a glowing blue port in a steel ring under the V
    B.cyl(0.42, 0.18, { axis: 'z', at: [0, 7.05, 0.56], c: C.steelD, seg: 12 });
    B.cyl(0.3, 0.12, { axis: 'z', at: [0, 7.05, 0.64], c: eye, glow: 1, seg: 12 });
  });
  B.mirrorX(() => {
    B.vent(0.55, 0.32, { at: [1.15, 8.4, 1.58], n: 3, depth: 0.1 });
  });
  // collar and neck socket
  B.box([2.2, 0.45, 1.5], { at: [0, 9.15, 0.45], c: OD, bevel: 0.14, taper: [0.8, 0.85] });
  // shoulder joints (the arms hang from them)
  B.mirrorX(() => { ball(B, [2.25, 8.65, 0.45], 0.55); });
  // cables from the chest into the back plate
  cable(B, [1.3, 8.7, -0.3], [0.9, 7.4, -0.9], 0.2); cable(B, [-1.3, 8.7, -0.3], [-0.9, 7.4, -0.9], 0.2);
  // ---- arms: pauldron, upper arm, elbow, forearm guard, a three-claw hand
  for (const [A, FA, s] of [[AL, P.foreL!, 1], [AR, P.foreR!, -1]] as const) {
    const sh: V3 = [s * 2.3, 8.7, 0.45], el: V3 = [s * 2.55, 6.75, 0.55], wr: V3 = [s * 2.5, 5.2, 1.35];
    // pauldron: a swept blue plate with a white rim, flaring out and up
    A.frame(add(sh, [s * 0.25, 0.45, 0]), [0, 0, s * -18], () => {
      A.prism([[-0.75, -0.42], [0.75, -0.42], [0.62, 0.38], [-0.18, 0.5], [-0.75, 0.16]].map(([x, y]) => [x * s, y] as [number, number]), 1.6, { axis: 'z', c: BL, bevel: 0.12 });
      A.box([1.42, 0.12, 1.65], { at: [s * 0.0, -0.44, 0], c: W, bevel: 0.04 });
      A.frame([s * 0.55, 0.6, -0.1], [0, 0, s * -10], () => A.prism([[-0.15, 0], [0.15, 0], [0, 0.75]], 0.7, { axis: 'z', c: W, bevel: 0.04 }));
    });
    seg(A, sh, el, 0.75, 0.8, O, { bevel: 0.14 });
    hinge(A, el, 0.42, 0.95);
    // forearm: a heavy guard, blue, tapering to the wrist, a white blade fin on the outside
    seg(FA, el, wr, 0.95, 0.95, BL, { bevel: 0.16, ext: 0.1 });
    plateOn(FA, add(el, [s * 0.5, 0.1, 0]), add(wr, [s * 0.5, 0.2, -0.1]), 0.2, 0.55, W);
    piston(A, add(sh, [0, -0.3, 0.45]), add(el, [0, 0.1, 0.45]), 0.09);
    // hand: knuckle block and three curved claws pointing forward and down
    const hd = add(wr, [0, -0.25, 0.3]);
    FA.box([0.7, 0.55, 0.7], { at: hd, c: C.steelD, bevel: 0.1 });
    for (const t of [-1, 0, 1]) {
      const r0 = add(hd, [t * 0.22, -0.1, 0.32]);
      claw(FA, r0, add(r0, [t * 0.12, -0.1, 0.75]), add(r0, [t * 0.18, -0.85, 1.05]), 0.12);
    }
    claw(FA, add(hd, [-s * 0.32, 0, 0.1]), add(hd, [-s * 0.55, -0.15, 0.5]), add(hd, [-s * 0.45, -0.7, 0.75]), 0.1);
  }
  // ---- head: neck, fox skull, white face mask with a long snout, ears up, blue eyes, a jaw
  const n0: V3 = [0, 9.2, 0.6], hc: V3 = [0, 10.45, 1.0];
  rod(H, n0, add(hc, [0, -0.2, -0.2]), 0.42, 0.36, C.steelD);
  H.box([1.25, 0.95, 1.25], { at: hc, c: BL, bevel: 0.18, taper: [0.8, 0.85] });
  // snout: tapered white wedge forward, a black nose tip
  H.frame(add(hc, [0, -0.1, 0.55]), [0, 0, 0], () => {
    H.prism([[0, 0.45], [1.25, 0.05], [1.35, -0.15], [0, -0.42]], 1.05, { axis: 'x', c: WF, bevel: 0.08 });
    H.box([0.32, 0.22, 0.2], { at: [0, -0.05, 1.33], c: C.black, bevel: 0.05 });
    // blue tiger stripes on the muzzle
    H.mirrorX(() => H.box([0.08, 0.06, 0.5], { at: [0.5, 0.25, 0.35], rot: [8, 18, 0], c: MK, bevel: 0 }));
  });
  // jaw (lower, steel)
  H.frame(add(hc, [0, -0.52, 0.7]), [6, 0, 0], () => H.prism([[0, 0.12], [1.15, 0.0], [1.1, -0.12], [-0.1, -0.22]], 0.75, { axis: 'x', c: C.greyD, bevel: 0.05 }));
  // eyes: angled glowing slits on the brow
  H.mirrorX(() => H.box([0.42, 0.11, 0.08], { at: add(hc, [0.33, 0.12, 0.66]), rot: [0, 12, -16], c: eye, glow: 1, bevel: 0 }));
  H.box([1.0, 0.12, 0.5], { at: add(hc, [0, 0.33, 0.55]), rot: [-12, 0, 0], c: W, bevel: 0.03 }); // brow
  // ears: tall blue blades, white inside
  H.mirrorX(() => H.frame(add(hc, [0.45, 0.4, -0.15]), [0, 0, -14], () => {
    H.prism([[-0.32, 0], [0.32, 0], [0.05, 1.25]], 0.24, { axis: 'z', c: BL, bevel: 0.05 });
    H.prism([[-0.18, 0.1], [0.18, 0.1], [0.04, 0.85]], 0.1, { axis: 'z', at: [0, 0, 0.12], c: W, bevel: 0.02 });
  }));
  // cheek ruff
  H.mirrorX(() => H.frame(add(hc, [0.62, -0.25, 0.25]), [0, 30, -20], () => H.prism([[0, 0.25], [0.45, -0.05], [0, -0.3]], 0.12, { axis: 'z', c: WF, bevel: 0.02 })));
}

// ------------------------------------------------------------------ Phoenix: gold winged walker
function phoenix(P: Parts, sz: Size): void {
  const B = P.body!, H = P.head!, WG = P.armL!, LL = P.legL!, LR = P.legR!, T = P.tail!;
  const MK = PAINT.PHOENIX, G = pl(MK, C.olive), D = 0x3f4237, eye = EYE.PHOENIX;
  // ---- bird legs: thigh forward-down, shin back-down, a long foot bone, three talons forward, one back
  for (const [L, S, s] of [[LL, P.shinL!, 1], [LR, P.shinR!, -1]] as const) {
    const hip: V3 = [s * 1.0, 3.6, 0.2], kn: V3 = [s * 1.12, 2.25, 1.05], an: V3 = [s * 1.12, 0.75, -0.35], ft: V3 = [s * 1.12, 0.3, 0.15];
    ball(L, hip, 0.5);
    seg(L, hip, kn, 0.78, 0.85, G, { bevel: 0.16, ext: 0.15 });
    plateOn(L, add(hip, [s * 0.42, 0.05, 0]), add(kn, [s * 0.4, 0.05, 0]), 0.16, 0.7, pl(D, MK));
    hinge(L, kn, 0.36, 0.95);
    seg(S, kn, an, 0.5, 0.55, D, { bevel: 0.1 });
    plateOn(S, add(kn, [0, 0.0, 0.3]), add(mid(kn, an, 0.7), [0, 0, 0.25]), 0.55, 0.14, pl(G, C.steel));
    piston(S, add(kn, [0, -0.1, -0.35]), add(mid(kn, an, 0.6), [0, 0, -0.35]), 0.08);
    hinge(S, an, 0.28, 0.7);
    seg(S, an, ft, 0.36, 0.36, G, { bevel: 0.08 });
    // talons
    for (const t of [-1, 0, 1]) {
      const yaw = t * 0.38, len = t === 0 ? 1.25 : 1.0;
      const tip: V3 = [ft[0] + Math.sin(yaw) * len, 0.16, ft[2] + Math.cos(yaw) * len];
      seg(S, ft, tip, 0.24, 0.24, D, { bevel: 0.05 });
      claw(S, tip, add(tip, [Math.sin(yaw) * 0.3, 0.1, Math.cos(yaw) * 0.3]), add(tip, [Math.sin(yaw) * 0.5, -0.15, Math.cos(yaw) * 0.45]), 0.1, C.chrome);
    }
    seg(S, ft, [ft[0], 0.14, ft[2] - 0.8], 0.2, 0.2, D, { bevel: 0.05 });
    claw(S, [ft[0], 0.14, ft[2] - 0.8], [ft[0], 0.2, ft[2] - 1.05], [ft[0], -0.05, ft[2] - 1.2], 0.08, C.chrome);
  }
  // ---- pelvis, gold breast keel, ribbed belly, shoulder blocks where the wing bar sits
  B.box([1.9, 0.75, 1.3], { at: [0, 3.75, 0.2], c: D, bevel: 0.16 });
  B.mirrorX(() => hinge(B, [1.0, 3.6, 0.2], 0.36, 0.3));
  // breast: a keel-shaped gold plate on the leaning torso's front
  B.frame([0, 5.25, 1.25], [-24, 0, 0], () => {
    B.prism([[-0.95, -1.0], [0.95, -1.0], [1.15, 0.6], [0.6, 1.3], [-0.6, 1.3], [-1.15, 0.6]], 0.5, { axis: 'z', c: G, bevel: 0.12 });
    B.prism([[-0.5, -0.9], [0.5, -0.9], [0, -1.45]], 0.42, { axis: 'z', c: G, bevel: 0.08 });
    for (let i = 0; i < 3; i++) B.box([1.5 - i * 0.3, 0.08, 0.1], { at: [0, 0.4 - i * 0.45, 0.28], c: pl(D, MK), bevel: 0 });
    B.mirrorX(() => B.box([0.32, 0.12, 0.08], { at: [0.55, 0.9, 0.29], rot: [0, 0, 20], c: eye, glow: 1, bevel: 0 }));
  });
  B.mirrorX(() => B.box([0.8, 0.9, 1.4], { at: [0.95, 6.45, -0.35], c: D, bevel: 0.16, taper: [0.8, 0.9] }));
  B.box([1.3, 0.5, 1.1], { at: [0, 6.75, -0.6], c: C.steelD, bevel: 0.1 }); // wing root
  cable(B, [0.5, 6.4, 0.4], [0.6, 4.2, 0.7], 0.15); cable(B, [-0.5, 6.4, 0.4], [-0.6, 4.2, 0.7], 0.15);
  // ---- head: neck, eagle skull, hooked gold beak, glowing gold eyes under a heavy brow, a crest swept back
  const hc: V3 = [0, 7.55, 1.7];
  rod(H, [0, 6.7, 1.0], add(hc, [0, -0.15, -0.3]), 0.36, 0.3, C.steelD);
  H.box([1.0, 0.85, 1.15], { at: hc, c: D, bevel: 0.2, taper: [0.85, 0.8] });
  H.frame(add(hc, [0, -0.05, 0.5]), [0, 0, 0], () => {
    // upper beak: a hooked prism, lower beak below
    H.prism([[0, 0.38], [0.75, 0.2], [1.15, -0.05], [1.05, -0.45], [0.8, -0.2], [0, -0.15]], 0.6, { axis: 'x', c: MK, bevel: 0.08 });
    H.prism([[0, -0.2], [0.75, -0.25], [0.05, -0.42]], 0.45, { axis: 'x', c: C.greyD, bevel: 0.05 });
  });
  H.mirrorX(() => {
    H.box([0.36, 0.13, 0.1], { at: add(hc, [0.33, 0.08, 0.56]), rot: [0, 18, -14], c: eye, glow: 1, bevel: 0 });
    H.box([0.5, 0.14, 0.55], { at: add(hc, [0.3, 0.27, 0.38]), rot: [-10, 10, -16], c: G, bevel: 0.04 }); // brow
  });
  for (let i = 0; i < 4; i++) H.frame(add(hc, [0, 0.35 - i * 0.05, -0.1 - i * 0.25]), [-62 + i * 10, 0, 0], () =>
    H.prism([[-0.12, 0], [0.12, 0], [0, 1.15 - i * 0.15]], 0.32 - i * 0.04, { axis: 'z', c: i % 2 ? D : MK, bevel: 0.03 }));
  // ---- wings: feather plates hanging back and down off the rotor bar, longest at the tips
  const span = 7 * 0.78, WJ = 3.0;
  // consistency pass: the outer wing (past the wing joint WJ) is its own segment per side (foreL / foreR), so it flaps
  const side = (b: PartBuilder, s: 1 | -1, fn: () => void): void => { b.mirrorX((m) => { if (m === s) fn(); }); };
  const outerL = P.foreL!, outerR = P.foreR!;
  const both = (outer: boolean, fn: (b: PartBuilder) => void): void => {
    if (!outer) { WG.mirrorX(() => fn(WG)); return; }
    side(outerL, 1, () => fn(outerL)); side(outerR, -1, () => fn(outerR));
  };
  for (let i = 0; i < 7; i++) {
    const x = 0.95 + i * (span - 1.1) / 6;
    const len = 1.5 + i * 0.38;
    both(x > WJ, (b) => b.frame([x, 6.62 - i * 0.03, -1.05], [30 - i * 2, 0, -4 - i * 4], () => {
      b.prism([[-0.3, 0], [0.3, 0], [0.22, -len], [0, -len - 0.35], [-0.22, -len]], 0.1, { axis: 'z', c: i % 2 ? G : D, bevel: 0.03 });
    }));
  }
  both(true, (b) => b.frame([span + 0.1, 6.85, -0.8], [0, 0, 0], () => {
    b.prism([[-0.35, -0.2], [0.35, -0.2], [0.75, 1.6], [0.45, 1.75]], 0.16, { axis: 'z', c: MK, bevel: 0.03 });
  }));
  both(false, (b) => b.box([WJ - 0.6, 0.28, 0.5], { at: [(WJ + 0.6) / 2, 6.95, -0.85], rot: [16, 0, 0], c: G, bevel: 0.08, taper: [0.85, 1] }));
  both(true, (b) => b.box([span - WJ + 0.05, 0.26, 0.46], { at: [(span + WJ) / 2 + 0.05, 6.95, -0.85], rot: [16, 0, 0], c: G, bevel: 0.08, taper: [0.7, 0.85] }));
  both(false, (b) => hinge(b, [WJ, 6.95, -0.85], 0.24, 0.5));
  // ---- tail: a fan of five tail plates at the end of the boom
  const tl = seatPoint('PHOENIX', 'phx.tail#0', sz('phx.tail'), [0, 0, -2.6]);
  for (let i = -2; i <= 2; i++) T.frame(tl, [-60, i * 16, 0], () =>
    T.prism([[-0.22, 0], [0.22, 0], [0, 1.7 - Math.abs(i) * 0.25]], 0.08, { axis: 'z', c: i % 2 ? D : i ? G : MK, bevel: 0.02 }));
}

// ------------------------------------------------------------------ Ladon: long-armed crane giant
function ladon(P: Parts, sz: Size): void {
  const B = P.body!, H = P.head!, AL = P.armL!, AR = P.armR!, LL = P.legL!, LR = P.legR!;
  const MK = PAINT.LADON, G = pl(MK, C.olive), O = pl(C.olive, C.oliveL), OD = C.oliveD, eye = EYE.LADON;
  // ---- legs: thick thighs, knee drums, the outrigger as the shin with a calf armour block, outrigger pad feet
  for (const [L, S, s] of [[LL, P.shinL!, 1], [LR, P.shinR!, -1]] as const) {
    const hip: V3 = [s * 1.7, 4.6, 0], kn: V3 = [s * 1.9, 2.75, 0.72], an: V3 = [s * 1.9, 0.78, -0.12];
    ball(L, hip, 0.72);
    seg(L, hip, kn, 1.35, 1.4, G, { bevel: 0.22, ext: 0.2, taper: [0.85, 0.9] });
    plateOn(L, add(hip, [s * 0.72, 0, 0.05]), add(kn, [s * 0.7, 0.1, 0.05]), 0.18, 1.2, pl(O, MK));
    hinge(L, kn, 0.6, 1.6);
    S.frame(add(kn, [0, 0.1, 0.62]), [10, 0, 0], () => S.prism([[-0.55, -0.5], [0.55, -0.5], [0.45, 0.5], [-0.45, 0.5]], 0.45, { axis: 'z', c: C.hazard, bevel: 0.08 }));
    seg(S, add(kn, [0, -0.1, -0.45]), add(an, [0, 0.3, -0.45]), 1.15, 0.7, O, { bevel: 0.16, taper: [0.8, 1] }); // calf
    plateOn(S, add(kn, [0, -0.3, 0.45]), add(an, [0, 0.35, 0.35]), 0.95, 0.18, G);
    hinge(S, an, 0.42, 1.1);
    // pad foot: a wide block with a hazard front and two toe plates
    S.box([1.75, 0.55, 2.6], { at: [an[0], 0.28, 0.5], c: OD, bevel: 0.14, taper: [0.85, 0.9] });
    S.frame([an[0], 0.3, 1.82], [0, 0, 0], () => S.box([1.6, 0.35, 0.06], { c: C.hazard, bevel: 0 }));
    for (const t of [-1, 1]) S.box([0.65, 0.35, 0.8], { at: [an[0] + t * 0.45, 0.2, 2.1], rot: [0, t * 10, 0], c: pl(G, OD), bevel: 0.08, taper: [0.8, 0.7] });
    piston(S, add(kn, [0, -0.2, -0.8]), add(an, [0, 0.4, -0.8]), 0.13);
  }
  // ---- pelvis, belt, a broad shoulder yoke, chest plate with hazard chevrons, pistons
  B.box([3.6, 1.1, 2.1], { at: [0, 4.75, 0], c: OD, bevel: 0.2 });
  B.box([2.6, 0.55, 0.3], { at: [0, 4.6, 1.1], c: MK, bevel: 0.08 });
  B.mirrorX(() => hinge(B, [1.75, 4.6, 0], 0.55, 0.45));
  for (let i = 0; i < 2; i++) B.box([2.3, 0.4, 1.8], { at: [0, 5.5 + i * 0.45, 0.05], c: i ? C.greyD : C.steelD, bevel: 0.1 });
  // chest: wide at the shoulders, narrowing to the waist
  B.prism([[-1.25, 6.0], [1.25, 6.0], [2.6, 8.4], [2.75, 9.8], [-2.75, 9.8], [-2.6, 8.4]], 2.3, { axis: 'z', at: [0, 0, 0.15], c: G, bevel: 0.2 });
  B.frame([0, 7.8, 1.32], [0, 0, 0], () => {
    for (let i = 0; i < 4; i++) B.box([0.32, 1.5, 0.08], { at: [-0.75 + i * 0.5, 0, 0], rot: [0, 0, 35], c: i % 2 ? C.black : C.hazard, bevel: 0 });
    B.box([2.2, 0.16, 0.12], { at: [0, 0.85, 0], c: OD, bevel: 0 });
    B.box([2.2, 0.16, 0.12], { at: [0, -0.85, 0], c: OD, bevel: 0 });
  });
  B.mirrorX(() => { B.vent(0.8, 0.4, { at: [1.75, 9.0, 1.32], n: 3, depth: 0.1 }); });
  B.box([2.0, 0.5, 1.6], { at: [0, 9.95, -0.1], c: OD, bevel: 0.15, taper: [0.8, 0.8] }); // collar
  B.mirrorX(() => ball(B, [2.85, 9.2, -0.1], 0.7));
  piston(B, [-1.6, 8.6, 1.0], [-2.6, 7.6, 1.5], 0.14);
  cable(B, [0.9, 9.7, -0.9], [0.6, 7.5, -1.6], 0.2, 0.08); cable(B, [-0.9, 9.7, -0.9], [-0.6, 7.5, -1.6], 0.2, 0.08);
  // ---- right arm (the boom): a heavy shoulder housing on its root and a lift ram along it
  const bp = (p: [number, number, number]): V3 => seatPoint('LADON', 'lad.boom#0', sz('lad.boom'), p);
  const sr = bp([0, 0, -4.2]), bm = bp([0, -0.9, 0.5]);
  AR.frame(add(sr, [-0.3, 0.55, 0]), [0, 0, 16], () => {
    AR.prism([[-1.3, -0.7], [1.3, -0.7], [1.1, 0.55], [0.2, 0.9], [-1.3, 0.5]], 2.3, { axis: 'z', c: G, bevel: 0.16 });
    AR.box([2.4, 0.16, 2.35], { at: [0, -0.75, 0], c: pl(C.hazard, MK), bevel: 0.03 });
  });
  piston(AR, add(sr, [0, -0.9, 0.6]), bm, 0.2);
  P.foreR!.box([1.5, 1.2, 1.3], { at: bp([0, 0, 4.1]), c: OD, bevel: 0.16 }); // wrist block at the boom head (the grab's elbow)
  if (MIL) P.foreR!.box([1.56, 0.3, 1.36], { at: bp([0, 0.3, 4.1]), c: MK, bevel: 0.04 });
  // ---- left arm: pauldron, upper arm, elbow, forearm, a crane hook as the hand
  {
    const sh: V3 = [2.85, 9.2, -0.1], el: V3 = [3.25, 7.2, 0.2], wr: V3 = [3.25, 5.5, 1.2];
    AL.frame(add(sh, [0.3, 0.55, 0]), [0, 0, -16], () => {
      AL.prism([[-1.2, -0.7], [1.2, -0.7], [1.2, 0.5], [-0.2, 0.85], [-1.1, 0.55]], 2.0, { axis: 'z', c: G, bevel: 0.16 });
      AL.box([2.2, 0.16, 2.05], { at: [0, -0.75, 0], c: C.hazard, bevel: 0.03 });
    });
    seg(AL, sh, el, 0.95, 1.0, O, { bevel: 0.16 });
    hinge(AL, el, 0.5, 1.15);
    const FL = P.foreL!;
    seg(FL, el, wr, 1.15, 1.1, G, { bevel: 0.18, ext: 0.1 });
    if (MIL) plateOn(FL, add(el, [0.6, 0, 0]), add(wr, [0.6, 0.1, 0]), 0.3, 0.08, MK);
    piston(AL, add(sh, [0, -0.4, 0.55]), add(el, [0, 0.1, 0.6]), 0.11);
    FL.box([0.9, 0.7, 0.9], { at: add(wr, [0, -0.3, 0.2]), c: C.hazard, bevel: 0.1 });
    FL.box([0.9, 0.18, 0.9], { at: add(wr, [0, -0.3, 0.2]), c: C.black, bevel: 0 });
    FL.frame(add(wr, [0, -1.35, 0.35]), [0, 90, 0], () => FL.torus(0.55, 0.17, { arc: 250, rot: [0, 0, 120], c: C.steel, seg: 14 }));
    rod(FL, add(wr, [0, -0.6, 0.25]), add(wr, [0, -0.85, 0.25]), 0.16, 0.16, C.steelD);
  }
  // ---- head: a crane-cab skull with a wraparound visor, green eye strip, jaw, swept fins, a beacon
  const hc: V3 = [0, 10.75, 0.15];
  rod(H, [0, 10.0, -0.1], add(hc, [0, -0.3, -0.1]), 0.5, 0.45, C.steelD);
  H.box([1.55, 1.15, 1.5], { at: hc, c: G, bevel: 0.2, taper: [0.85, 0.8] });
  H.box([1.45, 0.42, 0.25], { at: add(hc, [0, 0.12, 0.72]), rot: [-8, 0, 0], c: C.glassD, bevel: 0.05 });
  H.box([1.2, 0.12, 0.08], { at: add(hc, [0, 0.12, 0.86]), rot: [-8, 0, 0], c: eye, glow: 1, bevel: 0 });
  H.mirrorX(() => H.box([0.12, 0.3, 0.6], { at: add(hc, [0.78, 0.1, 0.35]), c: C.glassD, bevel: 0.03 }));
  H.frame(add(hc, [0, -0.55, 0.55]), [8, 0, 0], () => H.prism([[-0.2, 0.15], [0.75, 0.05], [0.7, -0.2], [-0.2, -0.3]], 1.1, { axis: 'x', c: OD, bevel: 0.06 }));
  H.mirrorX(() => H.frame(add(hc, [0.55, 0.5, -0.3]), [-50, 0, -10], () => H.prism([[-0.2, 0], [0.2, 0], [0, 1.1]], 0.2, { axis: 'z', c: OD, bevel: 0.04 })));
  H.cyl(0.14, 0.2, { at: add(hc, [0, 0.68, -0.2]), c: eye, glow: 1, seg: 8 });
}

// ------------------------------------------------------------------ Behemoth: horned brawler
function behemoth(P: Parts, sz: Size): void {
  const B = P.body!, H = P.head!, AL = P.armL!, AR = P.armR!, LL = P.legL!, LR = P.legR!;
  const MK = PAINT.BEHEMOTH, RD = pl(MK, C.olive), O = pl(C.olive, C.oliveL), OD = C.oliveD, eye = EYE.BEHEMOTH;
  const tr = sz('beh.track');
  // ---- legs: hip drum, red thigh armour over the track's upper half, a spiked knee, dozer-toe feet
  for (const [L, S, key, s] of [[LL, P.shinL!, 'beh.track#1', 1], [LR, P.shinR!, 'beh.track#0', -1]] as const) {
    const pt = (p: [number, number, number], h: 'a' | 'b' = 'a'): V3 => seatPoint('BEHEMOTH', key, tr, p, h);
    const hip = pt([0, 0, 4.3], 'b'), kn = pt([0, 0, 0]), an = pt([0, 0, -4.2]);
    ball(L, hip, 0.85);
    plateOn(L, add(hip, [s * 0.85, 0, 0.1]), add(mid(hip, kn, 0.9), [s * 0.85, 0, 0.1]), 1.5, 0.3, RD, 0, [0.8, 1]);
    plateOn(L, add(hip, [0, 0.1, 0.9]), add(mid(hip, kn, 0.85), [0, 0, 0.95]), 1.3, 0.28, O);
    hinge(L, kn, 0.75, 1.8);
    S.frame(add(kn, [0, 0, 1.0]), [0, 0, 0], () => { S.box([1.1, 1.1, 0.5], { c: MK, bevel: 0.14, taper: [0.7, 0.8] }); S.cone(0.28, 0.8, { axis: 'z', at: [0, 0, 0.55], c: C.scrape, seg: 8 }); });
    plateOn(S, add(kn, [s * 0.85, -0.3, 0]), add(an, [s * 0.85, 0.4, 0]), 1.3, 0.26, RD, 0, [0.85, 1]);
    if (MIL) plateOn(S, add(kn, [s * 1.0, -0.5, 0.1]), add(an, [s * 1.0, 0.6, 0.1]), 0.3, 0.06, MK);
    // foot: a heavy block with a dozer-blade toe and a rear spur
    S.box([2.0, 0.8, 2.8], { at: [an[0], 0.42, an[2] + 0.55], c: OD, bevel: 0.18, taper: [0.85, 0.85] });
    S.frame([an[0], 0.45, an[2] + 2.0], [-15, 0, 0], () => S.prism([[-1.1, -0.45], [1.1, -0.45], [1.05, 0.45], [-1.05, 0.45]], 0.3, { axis: 'z', c: C.scrape, bevel: 0.08 }));
    S.box([0.9, 0.5, 0.9], { at: [an[0], 0.3, an[2] - 1.1], c: pl(RD, OD), bevel: 0.1 });
    piston(S, add(kn, [0, 0.2, -0.9]), add(an, [0, 0.7, -0.9]), 0.16);
  }
  // ---- pelvis, armoured belt, a barrel chest plate with a grille, huge red shoulder plates
  B.box([4.4, 1.3, 2.4], { at: [0, 4.9, -0.3], c: OD, bevel: 0.24 });
  B.box([2.0, 1.0, 0.4], { at: [0, 4.75, 1.0], c: MK, bevel: 0.1, taper: [0.8, 1] });
  B.mirrorX(() => hinge(B, [2.4, 4.8, -0.3], 0.7, 0.5));
  for (let i = 0; i < 2; i++) B.box([3.0, 0.5, 2.2], { at: [0, 5.75 + i * 0.5, -0.2], c: i ? C.greyD : C.steelD, bevel: 0.12 });
  B.prism([[-1.8, 6.1], [1.8, 6.1], [3.05, 7.6], [3.1, 9.6], [-3.1, 9.6], [-3.05, 7.6]], 2.4, { axis: 'z', at: [0, 0, 0.4], c: RD, bevel: 0.24 });
  B.frame([0, 7.75, 1.65], [0, 0, 0], () => {
    B.vent(2.2, 0.9, { n: 5, depth: 0.14 });
    B.mirrorX(() => B.box([0.7, 0.12, 0.14], { at: [1.6, 0.95, 0.05], rot: [0, 0, -20], c: pl(C.hazard, MK), bevel: 0 }));
  });
  B.mirrorX(() => {
    // shoulder plate: a domed red slab with rivets and a scraped edge
    B.frame([3.3, 9.25, 0.15], [0, 0, -22], () => {
      B.box([2.4, 1.0, 2.6], { c: RD, bevel: 0.3, taper: [0.75, 0.8] });
      B.box([2.5, 0.2, 2.7], { at: [0, -0.5, 0], c: pl(C.scrape, MK), bevel: 0.05 });
      B.bolts([-0.9, 0.52, -1.0], [-0.9, 0.52, 1.0], 5, { r: 0.06, dir: 'y', c: C.steel });
    });
    ball(B, [3.3, 8.6, 0.2], 0.8);
  });
  B.box([2.6, 0.8, 2.0], { at: [0, 9.6, -0.4], c: OD, bevel: 0.2 }); // hump behind the head
  cable(B, [1.7, 9.4, -1.3], [2.1, 10.2, -1.35], 0.3, 0.1); cable(B, [-1.7, 9.4, -1.3], [-2.1, 10.2, -1.35], 0.3, 0.1);
  // ---- arms: upper arm, elbow, a forearm with the blade bolted outside, a huge spiked fist
  for (const [A, FA, s] of [[AL, P.foreL!, 1], [AR, P.foreR!, -1]] as const) {
    const sh: V3 = [s * 3.3, 8.6, 0.2], el: V3 = [s * 3.6, 6.45, 0.45], wr: V3 = [s * 3.55, 4.25, 1.45];
    seg(A, sh, el, 1.2, 1.25, O, { bevel: 0.2 });
    hinge(A, el, 0.65, 1.4);
    seg(FA, el, wr, 1.35, 1.35, OD, { bevel: 0.2, ext: 0.1 });
    piston(A, add(sh, [0, -0.3, 0.75]), add(el, [0, 0.15, 0.8]), 0.13);
    // fist: a knuckle block, four knuckle studs, a thumb
    const f = add(wr, [0, -0.45, 0.35]);
    FA.box([1.45, 1.25, 1.45], { at: f, c: pl(RD, C.greyD), bevel: 0.22 });
    if (MIL) FA.box([1.5, 0.22, 1.5], { at: add(f, [0, 0.45, 0]), c: MK, bevel: 0.04 });
    for (let i = 0; i < 4; i++) FA.cone(0.14, 0.35, { axis: 'z', at: add(f, [-0.5 + i * 0.33, 0.25, 0.85]), c: C.scrape, seg: 6 });
    FA.box([0.4, 0.5, 0.7], { at: add(f, [-s * 0.8, 0.1, 0.25]), c: OD, bevel: 0.1 });
  }
  // ---- head: low and forward, a bull skull with a heavy brow, red eyes, a jaw with tusks; horn roots
  const hc: V3 = [0, 9.15, 1.75];
  rod(H, [0, 8.9, 0.6], add(hc, [0, 0, -0.5]), 0.6, 0.55, C.steelD);
  H.box([1.9, 1.35, 1.7], { at: hc, c: O, bevel: 0.25, taper: [0.85, 0.8] });
  H.frame(add(hc, [0, -0.15, 0.75]), [0, 0, 0], () => {
    H.prism([[0, 0.45], [0.75, 0.35], [0.95, -0.2], [0.6, -0.55], [0, -0.5]], 1.4, { axis: 'x', c: pl(RD, C.greyD), bevel: 0.1 }); // snout
    H.mirrorX(() => H.box([0.16, 0.16, 0.06], { at: [0.35, -0.2, 0.92], c: C.black, bevel: 0 })); // nostrils
  });
  H.frame(add(hc, [0, -0.75, 0.75]), [10, 0, 0], () => {
    H.prism([[-0.1, 0.15], [0.9, 0.05], [0.85, -0.2], [-0.1, -0.3]], 1.5, { axis: 'x', c: C.greyD, bevel: 0.06 }); // jaw
    H.mirrorX(() => claw(H, [0.6, 0.0, 0.75], [0.7, 0.35, 0.95], [0.75, 0.7, 0.9], 0.13, C.scrape)); // tusks
  });
  H.box([2.0, 0.35, 0.7], { at: add(hc, [0, 0.55, 0.55]), rot: [-14, 0, 0], c: MK, bevel: 0.1 }); // brow
  H.mirrorX(() => H.box([0.5, 0.14, 0.1], { at: add(hc, [0.48, 0.25, 0.88]), rot: [0, 14, -18], c: eye, glow: 1, bevel: 0 }));
  H.mirrorX(() => H.cyl(0.42, 0.7, { axis: 'x', at: add(hc, [0.95, 0.35, 0.2]), c: C.steelD, seg: 10 }));
}

// ------------------------------------------------------------------ Aspidochelone: shell-backed turtle
function aspidochelone(P: Parts, sz: Size): void {
  const B = P.body!, H = P.head!, FL = P.legL!, FR = P.legR!, HL = P.armL!, HR = P.armR!, T = P.tail!;
  const MK = PAINT.ASPIDOCHELONE, PU = pl(MK, C.greyL), G = C.grey, GD = C.greyD, eye = EYE.ASPIDOCHELONE;
  void sz;
  // a sturdy leg: shoulder ball, an armoured thigh plate outside, a thick column down to a plated elephant foot; the
  // knee (consistency pass) at the joint height kh: the upper column on the thigh role, the lower and the foot on S
  const leg = (L: PartBuilder, S: PartBuilder, top: V3, foot: V3, s: number, kh: number): void => {
    ball(L, top, 1.05, GD);
    L.frame(add(top, [s * 0.75, -0.2, 0]), [0, 0, s * -20], () => {
      L.box([0.5, 2.0, 2.4], { c: PU, bevel: 0.16, taper: [0.8, 0.8] });
      L.box([0.56, 0.18, 2.45], { at: [0, -0.95, 0], c: pl(C.hazard, MK), bevel: 0.03 });
    });
    const t = (top[1] - kh) / (top[1] - foot[1]), kn = mid(top, foot, t);
    seg(L, add(top, [0, -0.4, 0]), add(kn, [0, 0.1, 0]), 1.5, 1.5, G, { bevel: 0.25 });
    hinge(L, kn, 0.62, 1.7, GD);
    seg(S, add(kn, [0, -0.1, 0]), add(foot, [0, 0.8, 0]), 1.42, 1.42, G, { bevel: 0.22 });
    S.cyl(1.05, 0.9, { at: add(foot, [0, 0.45, 0]), r2: 0.9, c: GD, seg: 12 });
    for (let i = -1; i <= 1; i++) S.box([0.55, 0.45, 0.6], { at: add(foot, [i * 0.62, 0.22, 0.95 - Math.abs(i) * 0.15]), rot: [0, i * 15, 0], c: pl(PU, GD), bevel: 0.1, taper: [0.8, 0.7] });
    L.box([0.08, 0.9, 1.5], { at: add(top, [s * 0.05, -1.6, 0.8]), c: GD, bevel: 0 });
  };
  leg(FL, P.shinL!, [2.85, 4.1, 3.0], [3.1, 0, 3.4], 1, 2.0); leg(FR, P.shinR!, [-2.85, 4.1, 3.0], [-3.1, 0, 3.4], -1, 2.0);
  leg(HL, P.foreL!, [2.7, 3.6, -3.4], [3.0, 0, -3.5], 1, 1.8); leg(HR, P.foreR!, [-2.7, 3.6, -3.4], [-3.0, 0, -3.5], -1, 1.8);
  // ---- body: a plastron (belly plate) under the hull, shell rim along both sides, the neck collar
  B.box([4.4, 0.6, 8.8], { at: [0, 2.85, 0], c: GD, bevel: 0.2, taper: [1.1, 1.02] });
  for (let i = 0; i < 4; i++) B.box([3.4, 0.12, 0.12], { at: [0, 2.55, -3 + i * 2], c: C.steelD, bevel: 0 });
  B.mirrorX(() => {
    B.box([0.5, 0.55, 9.0], { at: [2.55, 5.25, -0.3], c: MK, bevel: 0.12 });
    B.bolts([2.82, 5.25, -4.2], [2.82, 5.25, 3.6], 9, { r: 0.07, dir: 'x', c: C.steel });
  });
  B.cyl(1.7, 1.0, { axis: 'z', at: [0, 4.55, 4.6], r2: 1.5, c: GD, seg: 12 });
  // ---- head: a ringed neck, a beaked skull wrapped over the bow cannon, glowing violet eyes on the sides
  for (let i = 0; i < 3; i++) H.cyl(1.25 - i * 0.08, 0.35, { axis: 'z', at: [0, 4.55 - i * 0.02, 4.95 + i * 0.45], c: i % 2 ? MK : GD, seg: 12 });
  const hc: V3 = [0, 4.8, 6.75];
  H.box([2.3, 0.55, 2.4], { at: add(hc, [0, 1.15, 0.05]), c: pl(PU, G), bevel: 0.2, taper: [0.75, 0.75] }); // skull cap
  if (MIL) H.box([0.5, 0.1, 2.3], { at: add(hc, [0, 1.44, 0.05]), c: MK, bevel: 0.02 });
  H.frame(add(hc, [0, 0.95, 1.2]), [0, 0, 0], () => H.prism([[0, 0.3], [0.8, -0.1], [0.95, -0.7], [0.55, -0.45], [0, -0.2]], 1.0, { axis: 'x', c: pl(PU, GD), bevel: 0.08 })); // hooked beak
  H.mirrorX(() => {
    H.box([0.18, 1.8, 2.4], { at: add(hc, [1.25, 0, 0.0]), c: GD, bevel: 0.08 }); // cheek plates
    H.box([0.1, 0.22, 0.6], { at: add(hc, [1.36, 0.55, 0.55]), rot: [0, 0, 0], c: eye, glow: 1, bevel: 0 });
  });
  // ---- tail: a short plated cone
  T.frame([0, 3.9, -4.6], [-160, 0, 0], () => {
    T.cyl(0.6, 2.2, { axis: 'z', r2: 0.05, at: [0, 0, 1.1], c: GD, seg: 8 });
    for (let i = 0; i < 3; i++) T.box([0.5 - i * 0.12, 0.3, 0.4], { at: [0, 0.4 - i * 0.12, 0.4 + i * 0.6], c: PU, bevel: 0.08 });
  });
}

const BUILDERS: Partial<Record<MachineId, (P: Parts, sz: Size) => void>> = { KITSUNE: kitsune, PHOENIX: phoenix, LADON: ladon, BEHEMOTH: behemoth, ASPIDOCHELONE: aspidochelone };

export function buildStandKit(id: MachineId, size: Size, paint: number): Parts {
  const P: Parts = {};
  for (const r of ['body', 'head', 'armL', 'armR', 'legL', 'legR', 'tail', 'foreL', 'foreR', 'shinL', 'shinR'] as Role[]) P[r] = new PartBuilder(paint);
  BUILDERS[id]?.(P, size);
  return P;
}
