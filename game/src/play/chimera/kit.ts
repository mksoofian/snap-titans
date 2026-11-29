/**
 * CHIMERA detail kit (art pass, 29 Nov). Purpose-built merged meshes that turn the 35 parked-vehicle modules into ONE
 * four-legged war beast: a fox head with a white blaze, lit eyes, ears and a biting jaw; a neck collar; one torso that
 * joins chest, hull and belly; a dorsal hump with the rotor lying on it as the crest; shoulders and haunches; shaped
 * legs with shoulder / hip balls, elbows and knees, pistons, dozer-blade paws over the bogie tracks and clawed hind
 * feet; hex-plated shell shields over the two wings; an armoured tail spine; the nine-tail rack fanned into one big
 * tail fan of nine arms with rocket pods.
 * Everything is authored in the BEAST frame at rest (chimera/index.ts places each part's mesh in its rig group at
 * minus the group's rest pivot, so every existing animation drives it). Modules the kit encloses are hidden (KIT_HIDE).
 * Palette per source machine: Kitsune blue + white (head, paws, fan), Phoenix gold accents (hump, no fire), Behemoth
 * red (forelegs, chest), Ladon green (winch, cab), Aspidochelone purple (shells). No orange: that is the Embers'.
 */
import * as THREE from 'three';
import { PartBuilder, type V3 } from '../../gfx/build';
import { C, PAINT, eulerToward } from '../machines/kit';
import type { WBox } from '../../sandbox/measure';

export type KitPart = 'body' | 'head' | 'jaw' | 'tail' | 'fanL' | 'fanC' | 'fanR' | 'LF' | 'RF' | 'LH' | 'RH' | 'carL' | 'carR';
export const KIT_PARTS: KitPart[] = ['body', 'head', 'jaw', 'tail', 'fanL', 'fanC', 'fanR', 'LF', 'RF', 'LH', 'RH', 'carL', 'carR'];
/** modules fully inside the kit: not drawn while the kit is up (their rig keeps moving: muzzles, poses, R2 records) */
export const KIT_HIDE: Record<string, KitPart> = {
  'asp.core#0': 'body', 'beh.core#0': 'body', 'lad.carriage#0': 'body', 'asp.stern#0': 'body', 'asp.stern#1': 'body',
  'phx.core#0': 'body', 'lad.core#0': 'body',
  'kit.core#0': 'head', 'kit.mask#0': 'head', 'lad.grab#0': 'jaw', 'phx.tail#0': 'tail',
  'beh.track#0': 'LF', 'beh.track#1': 'RF', 'asp.cradle#1': 'LH', 'asp.cradle#0': 'RH', 'lad.stab#1': 'LH', 'lad.stab#0': 'RH',
};

const BLUE = PAINT.KITSUNE, BLUE_D = 0x1f3878, WHITE = C.white, GOLD = PAINT.PHOENIX, RED = PAINT.BEHEMOTH, RED_D = 0x6a2626;
const GREEN = PAINT.LADON, PURP = PAINT.ASPIDOCHELONE, PURP_D = 0x4a356e, PURP_L = 0x7d5eb3;
const EYE = 0x63c6ff, LAMP = C.lamp;

// ------------------------------------------------------------------ helpers
const v3 = (a: V3): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sx = (a: V3, s: number): V3 => [a[0] * s, a[1], a[2]];
/** run fn in a frame at a whose +Z points at c (local +X level); len = |c - a| */
function along(b: PartBuilder, a: V3, c: V3, fn: (len: number) => void): void {
  const d = v3(c).sub(v3(a));
  b.frame(a, eulerToward(d), () => fn(d.length()));
}
function seg(b: PartBuilder, a: V3, c: V3, w: number, d: number, col: number, o: { bevel?: number; taper?: [number, number]; ext?: number; y?: number } = {}): void {
  const e = o.ext ?? 0;
  along(b, a, c, (len) => b.box([w, d, len + 2 * e], { at: [0, o.y ?? 0, len / 2], c: col, bevel: o.bevel ?? Math.min(w, d) * 0.18, taper: o.taper }));
}
function piston(b: PartBuilder, a: V3, c: V3, r: number): void {
  along(b, a, c, (len) => {
    b.cyl(r, len * 0.55, { axis: 'z', at: [0, 0, len * 0.275], c: C.steelD, seg: 8 });
    b.cyl(r * 0.55, len * 0.5, { axis: 'z', at: [0, 0, len * 0.75], c: C.chrome, seg: 6 });
    b.cyl(r * 1.25, r * 1.6, { axis: 'z', at: [0, 0, 0.02], c: C.steel, seg: 8 });
  });
}
function claw(b: PartBuilder, a: V3, bend: V3, c: V3, r: number, col: number = C.chrome): void {
  b.taper([a, bend, c], r, 0.02, { c: col, radial: 6, steps: 6 });
}
/** Euler XYZ degrees of an oriented box */
function eulerOf(w: WBox): V3 {
  const m = new THREE.Matrix4().makeBasis(v3(w.ax[0]), v3(w.ax[1]), v3(w.ax[2]));
  const e = new THREE.Euler().setFromRotationMatrix(m, 'XYZ');
  return [THREE.MathUtils.radToDeg(e.x), THREE.MathUtils.radToDeg(e.y), THREE.MathUtils.radToDeg(e.z)];
}

/** One loft station: an 8-point section (x mirrored) at z: bottom, middle, upper shoulder and top corners. */
interface St { z: number; yb: number; wb: number; ym: number; wm: number; yu: number; wu: number; yt: number; wt: number }
/** a closed loft through the stations (sorted by z), flat shaded; colour per band of the section (bottom, flank, top) */
function loft(b: PartBuilder, sts: St[], cols: { bot: number; side: number; top: number; low?: number }, glow = 0): void {
  const ring = (s: St): THREE.Vector3[] => [
    [s.wb, s.yb], [s.wm, s.ym], [s.wu, s.yu], [s.wt, s.yt], [-s.wt, s.yt], [-s.wu, s.yu], [-s.wm, s.ym], [-s.wb, s.yb],
  ].map(([x, y]) => new THREE.Vector3(x, y, s.z));
  const R = sts.map(ring);
  // band colour per edge index j (edge j -> j+1): 0 lower flank, 1 upper flank, 2 top shoulder, 3 top, 4..6 mirror, 7 bottom
  const band = [cols.low ?? cols.side, cols.side, cols.top, cols.top, cols.top, cols.side, cols.low ?? cols.side, cols.bot];
  const groups = new Map<number, number[]>();
  const push = (col: number, ...p: THREE.Vector3[]): void => { let g = groups.get(col); if (!g) groups.set(col, g = []); for (const q of p) g.push(q.x, q.y, q.z); };
  const tri = (col: number, a: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, ctr: THREE.Vector3): void => {
    const n = new THREE.Vector3().subVectors(c, a).cross(new THREE.Vector3().subVectors(d, a));
    if (n.lengthSq() < 1e-10) return;
    const mid = new THREE.Vector3().add(a).add(c).add(d).multiplyScalar(1 / 3);
    if (n.dot(mid.sub(ctr)) < 0) push(col, a, d, c); else push(col, a, c, d);
  };
  for (let i = 0; i + 1 < R.length; i++) {
    const A = R[i], B = R[i + 1];
    const ctr = new THREE.Vector3(0, (sts[i].yb + sts[i].yt + sts[i + 1].yb + sts[i + 1].yt) / 4, (sts[i].z + sts[i + 1].z) / 2);
    for (let j = 0; j < 8; j++) {
      const k = (j + 1) % 8;
      tri(band[j], A[j], A[k], B[k], ctr); tri(band[j], A[j], B[k], B[j], ctr);
    }
  }
  for (const [ri, dir] of [[0, -1], [R.length - 1, 1]] as const) {
    const r = R[ri], c0 = new THREE.Vector3(0, (sts[ri].yb + sts[ri].yt) / 2, sts[ri].z);
    const out = c0.clone(); out.z -= dir; // the centre behind the cap: tri() orients away from it
    for (let j = 0; j < 8; j++) tri(cols.side, c0, r[j], r[(j + 1) % 8], out);
  }
  for (const [col, arr] of groups) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    b.add(g, { c: col, glow: glow || undefined });
  }
}

export interface KitIn {
  /** rest boxes of a module in the beast frame (with its knee) */
  box(key: string): WBox[] | undefined;
}

export function buildChimeraKit(K: KitIn): Record<KitPart, PartBuilder> {
  const P = {} as Record<KitPart, PartBuilder>;
  for (const p of KIT_PARTS) P[p] = new PartBuilder(C.olive);
  body(P.body);
  head(P.head, P.jaw);
  tail(P.tail);
  fan(P.fanL, P.fanC, P.fanR);
  for (const s of [1, -1] as const) {
    foreleg(s > 0 ? P.LF : P.RF, s, K.box(s > 0 ? 'beh.track#0' : 'beh.track#1'));
    hindleg(s > 0 ? P.LH : P.RH, s, K.box(s > 0 ? 'asp.cradle#1' : 'asp.cradle#0')?.[0], K.box(s > 0 ? 'lad.stab#1' : 'lad.stab#0')?.[0]);
  }
  const wl = K.box('asp.wing#1')?.[0], wr = K.box('asp.wing#0')?.[0];
  if (wl) shell(P.carL, wl); if (wr) shell(P.carR, wr);
  return P;
}

// ------------------------------------------------------------------ body: torso, hump, collar, shoulders, haunches
function body(B: PartBuilder): void {
  const OL = C.olive, OD = C.oliveD;
  // torso: chest deep at the front, a waist, the hips, a rump that rises into the tail root
  loft(B, [
    { z: -8.4, yb: 7.4, wb: 0.9, ym: 7.9, wm: 1.4, yu: 9.0, wu: 1.4, yt: 9.7, wt: 1.1 },
    { z: -7.2, yb: 5.9, wb: 1.4, ym: 6.6, wm: 2.0, yu: 8.5, wu: 2.0, yt: 9.4, wt: 1.6 },
    { z: -5.4, yb: 4.2, wb: 1.8, ym: 5.4, wm: 2.4, yu: 8.3, wu: 2.35, yt: 9.2, wt: 1.9 },
    { z: -3.0, yb: 3.7, wb: 1.75, ym: 4.9, wm: 2.5, yu: 8.3, wu: 2.4, yt: 9.2, wt: 1.95 },
    { z: 0.0, yb: 3.4, wb: 1.7, ym: 4.6, wm: 2.65, yu: 8.3, wu: 2.4, yt: 9.2, wt: 1.95 },
    { z: 2.2, yb: 2.3, wb: 2.0, ym: 3.9, wm: 3.1, yu: 8.2, wu: 2.5, yt: 9.2, wt: 1.95 },
    { z: 5.4, yb: 1.9, wb: 2.2, ym: 3.4, wm: 3.35, yu: 7.9, wu: 2.75, yt: 9.15, wt: 1.95 },
    { z: 7.05, yb: 2.1, wb: 2.0, ym: 3.6, wm: 3.2, yu: 7.6, wu: 2.7, yt: 9.0, wt: 1.85 },
  ], { bot: C.steelD, side: OL, top: OD });
  // flank: a Kitsune-blue stripe with a white pin line along both sides, running lights, panel seams
  B.mirrorX(() => {
    for (const [z0, z1, x0, x1] of [[-6.8, -2.0, 2.15, 2.42], [-2.0, 2.0, 2.42, 2.48], [2.0, 6.9, 2.5, 2.74]] as const) {
      along(B, [x0 + 0.02, 7.75, z0], [x1 + 0.02, 7.75, z1], (len) => {
        B.box([0.08, 0.42, len], { at: [0, 0, len / 2], c: BLUE, bevel: 0 });
        B.box([0.09, 0.08, len], { at: [0, -0.3, len / 2], c: WHITE, bevel: 0 });
      });
    }
    for (const z of [-5.6, -3.2, -0.8, 1.6, 4.0]) B.box([0.1, 0.16, 0.36], { at: [z > 2 ? 2.78 : 2.5, 7.1, z], c: LAMP, glow: 1, bevel: 0 });
    for (const z of [-4.2, -1.4, 1.2]) B.box([0.06, 2.6, 0.06], { at: [z > 0.5 ? 2.66 : 2.55, 5.6, z], c: C.black, bevel: 0 });
    // flank armour: two overlapping slabs over the waist and haunch, bolted, with a white unit stencil
    for (const [z0, z1, x, r] of [[-6.4, -2.2, 2.42, 3], [-2.6, 1.9, 2.66, -2]] as const) {
      B.frame([x, 6.0, (z0 + z1) / 2], [0, r, -5], () => {
        B.box([0.3, 2.6, z1 - z0], { c: C.oliveL, bevel: 0.1, taper: [1, 0.96] });
        B.bolts([0.17, 1.1, -(z1 - z0) / 2 + 0.3], [0.17, 1.1, (z1 - z0) / 2 - 0.3], 6, { r: 0.07, dir: 'x', c: C.steel });
        B.bolts([0.17, -1.1, -(z1 - z0) / 2 + 0.3], [0.17, -1.1, (z1 - z0) / 2 - 0.3], 6, { r: 0.07, dir: 'x', c: C.steel });
      });
    }
    B.box([0.08, 0.5, 1.3], { at: [2.84, 6.0, 0.4], c: WHITE, bevel: 0 });
    // shoulder pauldron over the foreleg root (the tusk grows out of its outer corner)
    B.frame([3.55, 7.05, 5.5], [0, 0, -18], () => {
      B.box([2.0, 1.25, 2.9], { c: OD, bevel: 0.3, taper: [0.8, 0.85] });
      B.box([2.1, 0.22, 3.0], { at: [0, -0.55, 0], c: BLUE, bevel: 0.05 });
      B.bolts([-0.7, 0.62, -1.0], [-0.7, 0.62, 1.0], 4, { r: 0.07, dir: 'y', c: C.steel });
    });
    // haunch deck over the hind leg root, carrying the mortar stack and the blower
    B.box([2.8, 0.85, 3.6], { at: [3.15, 7.45, -4.4], c: OD, bevel: 0.2, taper: [0.9, 0.95] });
    B.box([2.85, 0.16, 3.65], { at: [3.15, 7.05, -4.4], c: C.hazard, bevel: 0.03 });
    B.frame([4.5, 7.4, -4.4], [0, 0, -30], () => B.box([0.5, 1.2, 3.3], { c: RED_D, bevel: 0.1 }));
    // belly ribs and the chest side grilles
    for (let i = 0; i < 4; i++) B.box([0.3, 0.4, 0.7], { at: [1.55, 3.85 - i * 0.05, -4.0 + i * 1.6], c: C.steel, bevel: 0.06 });
    B.frame([3.3, 3.5, 4.4], [0, 90, 0], () => B.vent(2.6, 1.2, { n: 4, depth: 0.12 }));
  });
  // belly keel
  B.box([1.6, 0.5, 9.0], { at: [0, 3.35, -2.4], c: C.steelD, bevel: 0.15, taper: [0.8, 1] });
  // chest front: a red Behemoth breastplate with a grille and two lamps, a white V
  B.frame([0, 3.7, 7.1], [0, 0, 0], () => {
    B.prism([[-2.7, 1.3], [2.7, 1.3], [2.3, -1.3], [-2.3, -1.3]], 0.35, { axis: 'z', c: RED, bevel: 0.08 });
    B.vent(2.6, 1.1, { at: [0, -0.15, 0.2], n: 4, depth: 0.12 });
    B.mirrorX(() => { B.cyl(0.24, 0.14, { axis: 'z', at: [1.9, 0.7, 0.2], c: C.steelD, seg: 10 }); B.cyl(0.17, 0.1, { axis: 'z', at: [1.9, 0.7, 0.26], c: LAMP, glow: 1, seg: 10 }); });
  });
  // neck collar: a ring of plates round the head's root (the head turns inside it)
  B.mirrorX(() => {
    B.frame([1.95, 7.0, 7.2], [0, -14, -6], () => B.box([0.55, 3.8, 1.5], { c: C.oliveD, bevel: 0.16, taper: [0.8, 0.9] }));
    B.frame([1.35, 9.05, 7.3], [-10, 0, -35], () => B.box([1.6, 0.45, 1.7], { c: BLUE, bevel: 0.12 }));
  });
  B.box([1.9, 0.5, 1.6], { at: [0, 9.25, 7.4], rot: [-12, 0, 0], c: OD, bevel: 0.14 });
  // dorsal hump over the two back cores: Phoenix gold bands, the canopy, Ladon's cab at the rear, the rotor rests on top
  loft(B, [
    { z: -5.8, yb: 9.0, wb: 1.2, ym: 9.6, wm: 1.35, yu: 10.8, wu: 1.25, yt: 11.25, wt: 0.85 },
    { z: -5.0, yb: 8.9, wb: 1.8, ym: 9.8, wm: 1.85, yu: 11.2, wu: 1.65, yt: 11.8, wt: 1.1 },
    { z: -2.0, yb: 8.9, wb: 1.9, ym: 9.8, wm: 1.98, yu: 11.5, wu: 1.75, yt: 12.1, wt: 1.2 },
    { z: 2.0, yb: 8.9, wb: 1.85, ym: 9.8, wm: 1.9, yu: 11.6, wu: 1.7, yt: 12.1, wt: 1.2 },
    { z: 6.6, yb: 8.9, wb: 1.7, ym: 9.8, wm: 1.75, yu: 11.5, wu: 1.55, yt: 12.0, wt: 1.05 },
    { z: 8.1, yb: 8.9, wb: 1.3, ym: 9.6, wm: 1.45, yu: 10.6, wu: 1.35, yt: 11.1, wt: 0.85 },
  ], { bot: OD, side: OL, top: C.greyD });
  B.mirrorX(() => {
    // gold Phoenix bands (chevrons along the hump), a canopy window each side at the front
    for (const z of [3.2, 4.6, 6.0]) B.frame([1.72, 10.9, z], [0, 0, -8], () => B.box([0.12, 0.28, 0.9], { rot: [30, 0, 0], c: GOLD, bevel: 0 }));
    B.frame([1.6, 11.0, 7.15], [0, 18, -14], () => B.box([0.1, 0.55, 1.4], { c: C.glassD, bevel: 0.03 }));
    // Ladon cab windows and a green panel at the rear
    B.frame([1.86, 10.6, -3.2], [0, 0, -6], () => { B.box([0.12, 1.0, 2.6], { c: GREEN, bevel: 0.05 }); B.box([0.14, 0.4, 1.8], { at: [0.02, 0.15, 0], c: C.glassD, bevel: 0.02 }); });
    // gun-pod saddles (the pods sit in them) and the shell hinge brackets on the rail
    B.box([0.5, 1.3, 2.4], { at: [2.35, 7.5, 2.85], c: C.steelD, bevel: 0.1 });
    for (const z of [-1.6, 1.8, 5.2]) { B.cyl(0.28, 0.9, { axis: 'z', at: [2.0, 9.08, z], c: C.steelD, seg: 10 }); B.box([0.5, 0.5, 0.5], { at: [1.85, 8.8, z], c: C.steel, bevel: 0.08 }); }
  });
  B.box([0.9, 0.15, 1.2], { at: [0, 12.12, 7.3], rot: [-8, 0, 0], c: GOLD, bevel: 0.03 });
  // rotor mast under the hub and the winch drum where the boom roots
  B.cyl(0.55, 0.5, { at: [0, 12.0, -5.17], c: C.steelD, seg: 12 });
  B.cyl(0.95, 3.0, { axis: 'x', at: [0, 10.6, -5.45], c: GREEN, seg: 14 });
  B.cyl(0.65, 3.2, { axis: 'x', at: [0, 10.6, -5.45], c: C.steelD, seg: 10 });
  B.mirrorX(() => B.box([0.12, 0.9, 0.22], { at: [1.52, 10.6, -5.45], c: C.hazard, bevel: 0 }));
  // stern: a crenellated rump plate and two rear lamps (red-lamp, not orange)
  B.mirrorX(() => { B.box([0.9, 1.6, 0.3], { at: [0.75, 8.1, -8.45], rot: [10, 0, 0], c: C.greyD, bevel: 0.08 }); B.box([0.22, 0.14, 0.1], { at: [1.0, 8.6, -8.62], c: C.redLamp, glow: 1, bevel: 0 }); });
}

// ------------------------------------------------------------------ head and jaw
function head(H: PartBuilder, J: PartBuilder): void {
  // neck: a ringed drum reaching back into the collar (it turns with the head)
  H.cyl(1.5, 1.6, { axis: 'z', at: [0, 6.55, 6.1], c: C.steelD, seg: 12 });
  for (const z of [5.6, 6.4]) H.cyl(1.58, 0.22, { axis: 'z', at: [0, 6.55, z], c: C.steel, seg: 12 });
  // the fox skull: blue, wide behind the eyes, a long snout
  loft(H, [
    { z: 6.6, yb: 5.0, wb: 1.3, ym: 6.0, wm: 1.6, yu: 7.6, wu: 1.5, yt: 8.25, wt: 0.95 },
    { z: 8.5, yb: 4.95, wb: 1.55, ym: 6.0, wm: 1.95, yu: 7.8, wu: 1.8, yt: 8.55, wt: 1.1 },
    { z: 10.4, yb: 4.95, wb: 1.45, ym: 5.9, wm: 1.8, yu: 7.6, wu: 1.6, yt: 8.15, wt: 0.95 },
    { z: 11.9, yb: 4.95, wb: 1.15, ym: 5.7, wm: 1.35, yu: 6.95, wu: 1.12, yt: 7.3, wt: 0.72 },
    { z: 13.25, yb: 5.0, wb: 0.75, ym: 5.5, wm: 0.85, yu: 6.35, wu: 0.68, yt: 6.62, wt: 0.42 },
    { z: 13.95, yb: 5.15, wb: 0.45, ym: 5.45, wm: 0.5, yu: 6.05, wu: 0.4, yt: 6.22, wt: 0.26 },
  ], { bot: WHITE, side: BLUE, top: BLUE, low: WHITE });
  // white blaze: a stripe from the brow down the bridge of the nose, white cheeks and muzzle sides
  along(H, [0, 8.6, 8.6], [0, 6.3, 13.75], (len) => H.box([0.62, 0.3, len], { at: [0, 0.06, len / 2], c: WHITE, bevel: 0.05, taper: [0.55, 1] }));
  H.mirrorX(() => {
    // cheek ruff: white blades swept back
    H.frame([1.85, 6.2, 8.3], [0, -25, 0], () => { H.prism([[0, 0.7], [1.4, -0.1], [0, -0.7]], 0.22, { axis: 'z', c: WHITE, bevel: 0.04 }); });
    // eyes: a dark socket and a long, slanted, lit slit
    H.frame([1.42, 7.28, 10.9], [0, 52, -24], () => {
      H.box([1.25, 0.5, 0.2], { c: C.black, bevel: 0.04 });
      H.box([1.1, 0.24, 0.16], { at: [0, -0.02, 0.08], c: EYE, glow: 1, bevel: 0 });
    });
    H.frame([1.2, 7.95, 10.4], [-16, 30, -22], () => H.box([1.4, 0.26, 0.8], { c: BLUE_D, bevel: 0.06 })); // brow
    // ears: tall blue blades, white inside, raked back
    H.frame([1.0, 8.25, 8.4], [-12, -10, -14], () => {
      H.prism([[-0.75, 0], [0.75, 0], [0.15, 2.7]], 0.42, { axis: 'z', c: BLUE, bevel: 0.07 });
      H.prism([[-0.45, 0.25], [0.45, 0.25], [0.1, 1.9]], 0.14, { axis: 'z', at: [0, 0, 0.24], c: WHITE, bevel: 0.03 });
      H.box([0.12, 0.12, 0.12], { at: [0.1, 2.25, 0.2], c: EYE, glow: 1, bevel: 0 });
    });
    // upper fangs along the lip and a long canine
    for (let i = 0; i < 3; i++) H.cone(0.12, 0.42, { at: [0.95 - i * 0.12, 4.8, 10.8 + i * 0.75], rot: [180, 0, 0], c: WHITE, seg: 5 });
    claw(H, [0.86, 5.05, 12.75], [0.92, 4.55, 12.85], [0.86, 4.0, 12.7], 0.16, WHITE);
    // cheek lamp
    H.box([0.1, 0.14, 0.32], { at: [1.6, 5.8, 9.9], rot: [0, 12, 0], c: LAMP, glow: 1, bevel: 0 });
  });
  // fox-fire gem on the brow and a black nose
  H.frame([0, 8.38, 10.0], [-22, 0, 0], () => { H.cyl(0.3, 0.14, { c: C.steelD, seg: 10 }); H.cyl(0.21, 0.1, { at: [0, 0.06, 0], c: EYE, glow: 1, seg: 10 }); });
  H.box([0.62, 0.42, 0.3], { at: [0, 5.95, 14.0], c: C.black, bevel: 0.1 });

  // ---- jaw: a blue mandible with white lower teeth, hinge drums at the back, tusks at the front corners
  loft(J, [
    { z: 7.2, yb: 3.75, wb: 1.1, ym: 4.3, wm: 1.35, yu: 4.85, wu: 1.3, yt: 5.05, wt: 1.1 },
    { z: 10.0, yb: 3.45, wb: 1.05, ym: 4.1, wm: 1.35, yu: 4.8, wu: 1.3, yt: 4.98, wt: 1.15 },
    { z: 12.6, yb: 3.6, wb: 0.75, ym: 4.1, wm: 1.0, yu: 4.75, wu: 0.95, yt: 4.92, wt: 0.85 },
    { z: 13.8, yb: 4.0, wb: 0.4, ym: 4.3, wm: 0.55, yu: 4.75, wu: 0.5, yt: 4.88, wt: 0.42 },
  ], { bot: C.greyD, side: BLUE_D, top: C.steelD });
  J.mirrorX(() => {
    J.cyl(0.5, 0.35, { axis: 'x', at: [1.35, 4.85, 7.55], c: C.steelD, seg: 10 });
    J.cyl(0.28, 0.42, { axis: 'x', at: [1.38, 4.85, 7.55], c: C.steel, seg: 8 });
    for (let i = 0; i < 4; i++) J.cone(0.11, 0.36, { at: [1.05 - i * 0.13, 5.08, 9.6 + i * 0.95], c: WHITE, seg: 5 });
    J.box([0.1, 0.12, 4.2], { at: [1.3, 4.6, 10.0], rot: [0, -6, 0], c: WHITE, bevel: 0 }); // lip line
    claw(J, [0.55, 4.6, 13.3], [0.95, 5.2, 13.75], [1.2, 6.15, 13.9], 0.2, C.chrome); // tusk
  });
}

// ------------------------------------------------------------------ tail spine (under the boom)
function tail(T: PartBuilder): void {
  for (let i = 0; i < 7; i++) {
    const z = -5.9 - i * 1.18, k = 1 - i * 0.075;
    T.box([1.55 * k, 1.3 * k, 1.05], { at: [0, 9.75, z], c: i % 2 ? C.oliveD : C.greyD, bevel: 0.16, taper: [0.85, 0.9] });
    T.frame([0, 9.75 + 0.62 * k, z - 0.15], [-25, 0, 0], () => T.prism([[-0.35 * k, 0], [0.35 * k, 0], [0, 0.55 * k]], 0.7, { axis: 'z', c: i % 2 ? GOLD : C.olive, bevel: 0.04 }));
    T.mirrorX(() => T.box([0.1, 0.5 * k, 0.6], { at: [0.78 * k, 9.75, z], c: BLUE, bevel: 0.02 }));
  }
  T.cyl(0.35, 8.2, { axis: 'z', at: [0, 9.6, -9.6], c: C.steelD, seg: 8 });
}

// ------------------------------------------------------------------ the tail fan: nine armoured arms with rocket pods
/** authored in the kit.tail module's own frame (origin at the rack, +Y up out of the plate, fire dir (0, sin41, -cos41)) */
function fan(L: PartBuilder, Cn: PartBuilder, R: PartBuilder): void {
  const d0 = new THREE.Vector3(0, Math.sin(58 * Math.PI / 180), -Math.cos(58 * Math.PI / 180));
  const xh = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i < 9; i++) {
    const b = i < 4 ? L : i > 4 ? R : Cn;
    const a = ((i - 4) * 15) * Math.PI / 180;
    const dir = d0.clone().multiplyScalar(Math.cos(a)).addScaledVector(xh, Math.sin(a));
    const dir2 = d0.clone().multiplyScalar(Math.cos(a * 1.3)).addScaledVector(xh, Math.sin(a * 1.3)).add(new THREE.Vector3(0, 0.25, 0)).normalize();
    const base: V3 = [(i - 4) * 0.17, 0.3, 0.1];
    const L1 = 3.4 - Math.abs(i - 4) * 0.12, L2 = 3.0;
    const mid: V3 = add(base, [dir.x * L1, dir.y * L1, dir.z * L1]);
    const tip: V3 = add(mid, [dir2.x * L2, dir2.y * L2, dir2.z * L2]);
    b.taper([base, lerp(base, mid, 0.5), mid, lerp(mid, tip, 0.5), tip], 0.32, 0.24, { c: C.steelD, radial: 6, steps: 8 });
    // armour collars along the arm, alternately blue and white (the Kitsune tail rings)
    for (const [p, q, col] of [[base, mid, BLUE], [mid, tip, WHITE]] as const) {
      along(b, lerp(p, q, 0.2), lerp(p, q, 0.85), (len) => b.box([0.62, 0.62, len], { at: [0, 0, len / 2], c: col, bevel: 0.1, taper: [0.9, 0.9] }));
    }
    // rocket pod: a 2 x 2 tube box at the tip
    along(b, tip, add(tip, [dir2.x, dir2.y, dir2.z]), () => {
      b.box([1.15, 1.15, 1.3], { at: [0, 0, 0.45], c: i % 2 ? C.greyD : C.oliveD, bevel: 0.12 });
      for (const [x, y] of [[-0.27, -0.27], [0.27, -0.27], [-0.27, 0.27], [0.27, 0.27]]) b.cyl(0.17, 0.12, { axis: 'z', at: [x, y, 1.1], c: C.black, seg: 6 });
      b.box([1.18, 0.16, 0.36], { at: [0, 0, 0.0], c: i % 2 ? BLUE : WHITE, bevel: 0.02 });
    });
  }
  Cn.box([2.4, 0.4, 1.6], { at: [0, 0.35, 0], c: C.steelD, bevel: 0.12 }); // the turntable hub
  Cn.cyl(0.5, 0.5, { at: [0, 0.6, 0.2], c: BLUE, seg: 10 });
}

// ------------------------------------------------------------------ forelegs: shoulder, upper arm, elbow, forearm, dozer paw
function foreleg(F: PartBuilder, s: 1 | -1, tb: WBox[] | undefined): void {
  // the track pod's two halves at rest: upper half along x from the hip, lower half straight down to the paw
  const up = tb?.[0], lo = tb?.[1];
  const ux = up ? Math.abs(up.c[0]) : 5.35, uy = up ? up.c[1] : 5.03, z = up ? up.c[2] : 5.43, lx = lo ? Math.abs(lo.c[0]) : 6.44;
  const sh: V3 = [s * 3.15, uy + 0.75, z], el: V3 = [s * (lx + 0.15), uy + 0.15, z], wr: V3 = [s * lx, 1.95, z];
  F.sphere(1.45, { at: sh, c: C.steelD, seg: 12 });
  // upper arm: a thick red sleeve over an olive core, a ribbed top plate
  seg(F, add(sh, [s * 0.4, -0.45, 0]), el, 2.5, 2.7, RED, { bevel: 0.3, ext: 0.3 });
  seg(F, add(sh, [s * 0.6, -0.2, 0]), add(el, [0, 0.1, 0]), 2.65, 2.2, C.oliveD, { bevel: 0.2, y: -0.35 });
  F.frame([s * (ux + 0.1), uy + 1.48, z], [0, 0, 0], () => {
    F.box([3.6, 0.28, 2.3], { c: RED_D, bevel: 0.08 });
    F.bolts([-1.5, 0.15, -0.9], [1.5, 0.15, -0.9], 5, { r: 0.07, dir: 'y', c: C.steel });
    F.bolts([-1.5, 0.15, 0.9], [1.5, 0.15, 0.9], 5, { r: 0.07, dir: 'y', c: C.steel });
  });
  // elbow: a hinge drum along z, a big rounded guard on the outer corner with a scraped spike
  F.sphere(1.25, { at: el, c: C.steelD, seg: 12 });
  F.frame(add(el, [s * 1.05, 0.25, 0]), [0, 0, s * -12], () => {
    F.box([0.9, 2.2, 2.7], { c: RED, bevel: 0.3, taper: [0.7, 0.85] });
    F.cone(0.32, 1.0, { axis: 'x', at: [s * 0.8, 0.2, 0], rot: s > 0 ? [0, 0, 0] : [0, 180, 0], c: C.scrape, seg: 8 });
  });
  // forearm: a red front plate with a hazard band, olive sleeve, a piston down the back
  seg(F, add(el, [0, -0.2, 0]), wr, 2.55, 2.7, C.oliveD, { bevel: 0.24, taper: [0.92, 0.95] });
  F.frame([s * lx, (el[1] + wr[1]) / 2 - 0.2, z + 1.4], [0, 0, 0], () => {
    F.box([2.5, el[1] - wr[1] - 0.2, 0.32], { c: RED, bevel: 0.1, taper: [0.9, 1] });
    for (let i = 0; i < 4; i++) F.box([0.4, 0.42, 0.06], { at: [-0.9 + i * 0.6, -(el[1] - wr[1]) / 2 + 0.55, 0.17], rot: [0, 0, 35], c: i % 2 ? C.black : C.hazard, bevel: 0 });
    F.box([0.22, 0.12, 0.08], { at: [s * 0.8, 0.9, 0.18], c: LAMP, glow: 1, bevel: 0 });
  });
  piston(F, [s * lx, el[1] - 0.2, z - 1.55], [s * lx, wr[1] + 0.3, z - 1.55], 0.2);
  piston(F, add(sh, [s * 0.9, 0.95, -1.1]), add(el, [-s * 0.6, 1.0, -1.1]), 0.17);
  // paw: wrist cuff, blue track skirts over the bogie (its wheels show below), a dozer blade in front, a heel
  F.box([2.0, 0.75, 3.7], { at: [s * lx, 1.95, z], c: C.steelD, bevel: 0.15 });
  for (const t of [-1, 1]) {
    F.box([0.18, 1.0, 5.1], { at: [s * lx + t * 0.68, 1.15, z], c: BLUE, bevel: 0.05 });
    F.box([0.2, 0.12, 4.7], { at: [s * lx + t * 0.69, 1.45, z], c: WHITE, bevel: 0 });
  }
  F.frame([s * lx, 0, 0], [0, 0, 0], () => {
    F.prism([[z + 2.45, 2.05], [z + 2.85, 1.85], [z + 3.15, 1.2], [z + 3.2, 0.32], [z + 2.95, 0.12], [z + 2.8, 0.5], [z + 2.75, 1.2], [z + 2.45, 1.6]], 2.6, { axis: 'x', c: C.scrape, bevel: 0.05 });
    F.prism([[z + 2.3, 2.0], [z + 2.5, 2.05], [z + 2.7, 1.25], [z + 2.5, 1.1]], 2.3, { axis: 'x', c: RED, bevel: 0.04 });
    for (let i = 0; i < 4; i++) F.prism([[z + 3.05, 0.3], [z + 3.45, 0.12], [z + 3.05, 0.12]], 0.36, { axis: 'x', at: [-0.95 + i * 0.63, 0, 0], c: C.chrome, bevel: 0.02 });
    F.box([1.5, 0.6, 0.6], { at: [0, 0.75, z - 2.75], c: RED_D, bevel: 0.1 });
  });
  for (const t of [-1, 1]) seg(F, [s * lx + t * 0.8, 1.95, z + 1.5], [s * lx + t * 0.8, 1.4, z + 2.6], 0.3, 0.3, C.steel);
}

// ------------------------------------------------------------------ hind legs: hip, red thigh, knee, shin, clawed foot
function hindleg(Hl: PartBuilder, s: 1 | -1, cb: WBox | undefined, st: WBox | undefined): void {
  let top: V3 = [s * 3.15, 7.65, -3.95], bot: V3 = [s * 7.71, 1.25, -5.63];
  if (cb) {
    const a: V3 = [cb.c[0] + cb.ax[2][0] * cb.h[2], cb.c[1] + cb.ax[2][1] * cb.h[2], cb.c[2] + cb.ax[2][2] * cb.h[2]];
    const b: V3 = [cb.c[0] - cb.ax[2][0] * cb.h[2], cb.c[1] - cb.ax[2][1] * cb.h[2], cb.c[2] - cb.ax[2][2] * cb.h[2]];
    if (a[1] > b[1]) { top = a; bot = b; } else { top = b; bot = a; }
  }
  // a dog-leg: the knee pushed back off the straight beam, so the leg reads as thigh + shin
  const kn: V3 = add(lerp(top, bot, 0.48), [s * 0.25, 0.2, -1.1]);
  const an: V3 = add(bot, [0, 0.05, 0.1]);
  Hl.sphere(1.4, { at: add(top, [-s * 0.3, -0.1, 0.1]), c: C.steelD, seg: 12 });
  seg(Hl, add(top, [0, -0.2, 0]), kn, 2.9, 3.0, RED, { bevel: 0.35, ext: 0.4, taper: [0.8, 0.85] });
  seg(Hl, add(top, [s * 0.2, 0.1, 0.3]), lerp(top, kn, 0.8), 2.2, 3.3, PURP_D, { bevel: 0.2 });
  Hl.cyl(1.05, 2.7, { axis: 'x', at: kn, c: C.steelD, seg: 12 });
  Hl.cyl(0.55, 2.85, { axis: 'x', at: kn, c: C.steel, seg: 10 });
  Hl.frame(add(kn, [0, 0.1, -0.9]), [25, 0, 0], () => Hl.box([1.6, 1.3, 0.6], { c: RED, bevel: 0.2, taper: [0.75, 0.8] })); // knee cap (points back)
  seg(Hl, kn, an, 2.0, 2.1, C.oliveD, { bevel: 0.22, ext: 0.2, taper: [0.85, 0.9] });
  along(Hl, lerp(kn, an, 0.15), lerp(kn, an, 0.85), (len) => {
    Hl.box([1.7, 0.3, len], { at: [0, 1.05, len / 2], c: RED_D, bevel: 0.08 });
    Hl.box([0.2, 0.14, 0.45], { at: [s * 0.5, 1.2, len * 0.35], c: LAMP, glow: 1, bevel: 0 });
  });
  piston(Hl, add(top, [0, -1.3, -1.0]), add(lerp(kn, an, 0.55), [0, -0.4, -0.6]), 0.2);
  Hl.sphere(0.85, { at: an, c: C.steelD, seg: 10 });
  // foot over the stabiliser: a block with three clawed toes ahead and a heel spur
  if (st) {
    Hl.frame(st.c as V3, eulerOf(st), () => {
      Hl.box([1.7, 0.85, 3.4], { at: [0, 0.18, -0.1], c: RED_D, bevel: 0.18, taper: [0.85, 0.9] });
      Hl.box([1.75, 0.14, 3.45], { at: [0, -0.12, -0.1], c: C.steelD, bevel: 0.03 });
      for (const t of [-1, 0, 1]) {
        const yaw = t * 0.32, len = t === 0 ? 1.4 : 1.15;
        const r0: V3 = [t * 0.5, 0.05, 1.55], tip: V3 = [t * 0.5 + Math.sin(yaw) * len, -0.05, 1.55 + Math.cos(yaw) * len];
        seg(Hl, r0, tip, 0.48, 0.5, C.oliveD, { bevel: 0.1, taper: [0.75, 0.8] });
        claw(Hl, add(tip, [0, 0.1, 0]), add(tip, [Math.sin(yaw) * 0.35, 0.15, Math.cos(yaw) * 0.35]), add(tip, [Math.sin(yaw) * 0.6, -0.17, Math.cos(yaw) * 0.55]), 0.15);
      }
      seg(Hl, [0, 0.0, -1.7], [0, -0.1, -2.6], 0.5, 0.45, RED, { bevel: 0.1 });
    });
  }
  void sx;
}

// ------------------------------------------------------------------ shell shields: hex plates over each wing
function shell(S: PartBuilder, w: WBox): void {
  const out = Math.sign(w.ax[0][0] * w.c[0]) || 1; // local x toward the beast's outside
  S.frame(w.c as V3, eulerOf(w), () => {
    // the shell: a purple slab over the wing, a rim lip bent down on the outer edge, glowing seams between the tiles
    S.box([5.4, 0.3, 10.5], { at: [0, 0.42, 0], c: PURP_L, glow: 0.55, bevel: 0.1 });
    S.frame([out * 2.85, 0.15, 0], [0, 0, out * -32], () => S.box([0.7, 0.4, 10.3], { c: PURP_D, bevel: 0.12 }));
    S.box([5.5, 0.18, 0.5], { at: [0, 0.45, 5.15], c: PURP_D, bevel: 0.06 });
    S.box([5.5, 0.18, 0.5], { at: [0, 0.45, -5.15], c: PURP_D, bevel: 0.06 });
    const R = 0.6, hex: [number, number][] = [];
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + Math.PI / 6; hex.push([Math.cos(a) * R, Math.sin(a) * R]); }
    for (let c = 0; c < 5; c++) for (let r = 0; r < 9; r++) {
      const x = -2.12 + c * 1.06, zz = -4.55 + r * 1.2 + (c % 2 ? 0.6 : 0);
      if (Math.abs(zz) > 4.85) continue;
      S.prism(hex, 0.22, { axis: 'y', at: [x, 0.66, zz], c: (c + r) % 3 ? PURP : PURP_D, bevel: 0.06 });
    }
    // the flank shield: a hex-plated panel hanging from the outer edge between the legs (it swings up with the flare)
    S.frame([out * 2.72, -0.05, -2.0], [0, 0, out * -72], () => {
      S.box([3.7, 0.28, 4.6], { at: [out * 1.75, 0, 0], c: PURP_L, glow: 0.55, bevel: 0.1 });
      S.box([0.35, 0.4, 4.4], { at: [out * 3.6, 0, 0], c: PURP_D, bevel: 0.1 });
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        const zz = -1.75 + r * 1.2 + (c % 2 ? 0.6 : 0);
        if (Math.abs(zz) > 1.95 || c === 3 && Math.abs(zz) > 1.4) continue;
        S.prism(hex, 0.22, { axis: 'y', at: [out * (0.45 + c * 1.03), 0.22, zz], c: (c + r) % 2 ? PURP : PURP_D, bevel: 0.06 });
      }
      S.box([0.2, 0.12, 0.5], { at: [out * 3.3, 0.18, 0], c: LAMP, glow: 1, bevel: 0 });
    });
    // hinge brackets on the inner edge, bolts on the rim
    for (const zz of [-3.4, 0, 3.4]) S.box([0.6, 0.55, 0.8], { at: [-out * 2.6, 0.0, zz], c: C.steelD, bevel: 0.1 });
    S.bolts([out * 2.55, 0.62, -4.6], [out * 2.55, 0.62, 4.6], 7, { r: 0.08, dir: 'y', c: C.steel });
  });
}
