/**
 * Round 6 (TEEN only): monster KINDS. Every kind is the same Ridgeback rig and code path (ember/index.ts), made
 * different by size (one uniform scale on the root), proportions (a scale per rig part), a hide tint, its glow colour,
 * a few small code-built extras (merged, one mesh per rig part) and its move set. `cast=mil` only ever spawns
 * 'ridgeback', whose numbers here are all identity (scale 1, the old GLOW colours), so its path is unchanged.
 *
 *  ridgeback  the taught one: burrows, breaches, ridge slams, tail sweep, slag throw (orange)
 *  dasher     60 %, lean and long-legged, teal: never burrows; runs in, quick claw swipe, runs out, rests (core open)
 *  stomper    140 %, armour plates and a club tail, purple: slow walker; GROUND POUND with a long wind-up and a big
 *             ring on the ground (drive out of it or jump), the core opens after each pound; tail club sweep
 *  spitter    100 %, a row of crystals on its back and a glowing throat, yellow: keeps its distance and lobs slow
 *             glowing blobs that land on marked circles; weak up close (its core opens when a machine is near)
 *  boss       KING CRAG, 200 %, crown of horns, armour, crystals and a club tail, red: one giant (mode=boss); slams,
 *             sweeps and throws, then from 66 % adds the pound, from 33 % the blob volleys
 */
import * as THREE from 'three';
import { PartBuilder } from '../../gfx/build';
import { RigMaterial } from '../../gfx/materials';
import { GLOW } from './model';

export type MonsterKind = 'ridgeback' | 'dasher' | 'stomper' | 'spitter' | 'boss';
export const KIND_LIST: readonly MonsterKind[] = ['ridgeback', 'dasher', 'stomper', 'spitter', 'boss'];
type V3 = [number, number, number];

export interface KindSpec {
  /** shown to the player (banner, monster panel) */
  name: string;
  /** a short line for the wave banner the first time it comes */
  tip: string;
  /** uniform root scale */
  size: number;
  /** core health x the wave's core */
  hp: number;
  /** false: never burrows (comes up once at its spawn point, then walks) */
  walker: boolean;
  /** surface walk / run speed (m/s, x the wave's speed) and turn rate (rad/s) */
  walk: number; turn: number;
  /** leg cycle speed x (a run looks quick) */
  gait: number;
  /** shoves and drags on it x this (heavy ones move less) */
  push: number;
  /** hide colour (multiplies the GLB texture) */
  hide: number;
  /** glow colours (linear HDR): crack / slit / core, and the core light */
  crack: THREE.Color; slit: THREE.Color; core: THREE.Color; light: number;
  /** rig part scales (around each part's pivot) and a raise of the whole body (long legs) */
  parts: { body?: V3; head?: V3; tail?: V3; legs?: V3; ridge?: V3 };
  lift: number;
  // ---- moves (world metres and seconds; wind-ups x the wave's tells) ----
  swipe?: { reach: number; radius: number; wind: number; damage: number; out: number; rest: number };
  pound?: { range: number; radius: number; wind: number; damage: number; open: number; gap: number };
  spit?: { min: number; keepMin: number; keepMax: number; wind: number; flight: number; radius: number; damage: number; gap: number; n: number; spread: number; close: number };
}

const C = (r: number, g: number, b: number): THREE.Color => new THREE.Color(r, g, b);
export const KINDS: Record<MonsterKind, KindSpec> = {
  ridgeback: {
    name: 'Ridgeback', tip: 'Hit the glowing spot!', size: 1, hp: 1, walker: false, walk: 2, turn: 0.4, gait: 1, push: 1, hide: 0xa8a4a0,
    crack: GLOW.crack, slit: GLOW.slit, core: GLOW.core, light: 0xff7a26, parts: {}, lift: 0,
  },
  dasher: {
    name: 'Dasher', tip: 'Fast! Hit it when it stops to rest', size: 0.6, hp: 0.45, walker: true, walk: 15, turn: 3.2, gait: 2.6, push: 1.3, hide: 0x8fc4b0,
    crack: C(0.15, 2.0, 1.35), slit: C(0.35, 3.3, 2.3), core: C(0.5, 5.2, 3.4), light: 0x3dffc4,
    parts: { body: [0.78, 0.8, 1.0], head: [0.85, 0.85, 1.15], tail: [0.7, 0.7, 1.6], legs: [0.8, 1.45, 0.8], ridge: [0.6, 0.55, 1] }, lift: 1.8,
    swipe: { reach: 15, radius: 10, wind: 0.6, damage: 16, out: 2.6, rest: 1.8 },
  },
  stomper: {
    name: 'Stomper', tip: 'Drive out of the ring when it stomps!', size: 1.4, hp: 1.5, walker: true, walk: 3.6, turn: 0.55, gait: 0.8, push: 0.6, hide: 0xa694c8,
    crack: C(1.5, 0.35, 2.5), slit: C(2.3, 0.6, 3.7), core: C(3.8, 1.0, 5.8), light: 0xb45cff,
    parts: { body: [1.12, 1.0, 0.95], head: [1.15, 1.0, 0.9], tail: [1.25, 1.25, 1.0], legs: [1.35, 1.0, 1.35], ridge: [1.0, 0.7, 1.0] }, lift: 0,
    pound: { range: 33, radius: 34, wind: 1.9, damage: 32, open: 5, gap: 5 },
  },
  spitter: {
    name: 'Spitter', tip: 'Get close! Dodge the glowing circles', size: 1, hp: 0.7, walker: true, walk: 5, turn: 1.2, gait: 1.3, push: 1, hide: 0xd2c08a,
    crack: C(2.3, 1.9, 0.15), slit: C(3.5, 3.0, 0.35), core: C(5.6, 4.6, 0.5), light: 0xffe23a,
    parts: { body: [0.95, 1.08, 0.95], head: [0.9, 1.0, 0.95], ridge: [0.6, 0.4, 1.0] }, lift: 0,
    spit: { min: 24, keepMin: 48, keepMax: 85, wind: 0.9, flight: 2.4, radius: 9, damage: 14, gap: 3.2, n: 2, spread: 13, close: 26 },
  },
  boss: {
    name: 'King Crag', tip: 'Beat the giant boss!', size: 2, hp: 1, walker: true, walk: 4.2, turn: 0.45, gait: 0.75, push: 0.4, hide: 0xc09090,
    crack: C(2.7, 0.3, 0.5), slit: C(3.8, 0.9, 0.6), core: C(6.0, 1.4, 1.4), light: 0xff3a4a,
    parts: { body: [1.1, 1.05, 1.0], head: [1.1, 1.1, 1.0], legs: [1.15, 1.0, 1.15], ridge: [1.0, 1.2, 1.0] }, lift: 0,
    swipe: { reach: 30, radius: 18, wind: 0.8, damage: 24, out: 0, rest: 0 },
    pound: { range: 40, radius: 40, wind: 2.0, damage: 34, open: 5, gap: 6 },
    spit: { min: 30, keepMin: 0, keepMax: 999, wind: 1.0, flight: 2.6, radius: 11, damage: 14, gap: 4.5, n: 3, spread: 16, close: 0 },
  },
};
export const isKind = (s: string | null | undefined): s is MonsterKind => !!s && (KIND_LIST as readonly string[]).includes(s);

// ---------------------------------------------------------------------------------------------------------------
// Round 7 (TEEN): each kind's own model, public/assets/play/teen/monster-<kind>.glb (tools/blender/teen_monsters.py).
// Its one mesh is split at load (ember/kindModels.ts) by triangle centroid into the Ridgeback's rig parts, with the
// regions and pivots below, so the same animations drive it. ALL numbers are in the GLB's own metres (glTF frame:
// +z the head, +y up, +x the monster's LEFT, origin on the ground under the centre); the loader divides by the kind's
// size (the root scale) to get the rig frame. Measured on .work/round7/monsters/grid-<kind>-{side,front,top}.png
// (gridded ortho renders of the exported file) and the leg pieces (.work/round7/monsters/scripts/legs.mjs).
// Rules, first match wins: leg i: centroid below legs[i].top inside its x / z box; ridge section s: |x| < ridge.x,
// z between ridge.z[s] and ridge.z[s+1], above a height that runs linearly from ridge.y[s][0] (front) to [1] (back);
// head: z > head.z and y > head.y (and, with yMax, y < yMax unless z > zAll); tail: z < tail.z and y > tail.y; else body.
// ---------------------------------------------------------------------------------------------------------------
export interface KindModel {
  file: string;
  /** hide colour (multiplies the texture) */
  hide: number;
  /** order as the rig: front +x (left), front -x, back +x, back -x. box [x0, x1, z0, z1], top = the cut height */
  legs: { box: [number, number, number, number]; top: number; piv: V3 }[];
  head: { z: number; y: number; yMax?: number; zAll?: number; piv: V3 };
  tail: { z: number; y: number; piv: V3 };
  /** three liftable / tearable sections (fins, crystals, shell plates), front to back */
  ridge: { x: number; z: [number, number, number, number]; y: [[number, number], [number, number], [number, number]]; piv: [V3, V3, V3] };
  body: V3;
  /** the code-built core (glow, petals, light): at the model's chest glow, turned so its up axis is the chest's normal
   *  (Euler degrees), and scaled (the petals and socket are built for the Ridgeback's back hatch) */
  core: { at: V3; rot: V3; scale: number };
}
export const KIND_MODELS: Partial<Record<MonsterKind, KindModel>> = {
  dasher: { // 21.0 m long, 14.7 m high (horns), 9.9 m wide
    file: 'monster-dasher.glb', hide: 0xffffff,
    legs: [
      { box: [1.0, 5.0, 2.4, 8.2], top: 5.3, piv: [2.5, 5.3, 5.2] }, { box: [-5.0, -1.0, 2.4, 8.2], top: 5.3, piv: [-2.6, 5.3, 5.2] },
      { box: [0.6, 5.5, -5.0, 0.6], top: 6.0, piv: [2.8, 6.0, -2.2] }, { box: [-5.5, -0.6, -5.0, 0.6], top: 6.0, piv: [-2.7, 6.0, -2.3] },
    ],
    head: { z: 6.4, y: 8.8, piv: [0, 10, 6.4] },
    tail: { z: -4.8, y: 4.5, piv: [0, 8.6, -4.6] },
    ridge: { x: 1.3, z: [4.2, 1.9, -0.4, -2.8], y: [[10.8, 10.8], [10.6, 10.4], [10.1, 9.8]], piv: [[0, 10.8, 3], [0, 10.5, 0.7], [0, 10, -1.6]] },
    body: [0, 7.5, 0],
    core: { at: [0, 7.1, 6.9], rot: [90, 0, 0], scale: 0.6 },
  },
  stomper: { // 49.0 m long, 28.5 m high (club), 25.9 m wide
    file: 'monster-stomper.glb', hide: 0xffffff,
    legs: [
      { box: [5, 14, 6.5, 15.5], top: 9, piv: [9.6, 9, 10.9] }, { box: [-14, -5, 6.5, 15.5], top: 9, piv: [-9.6, 9, 11.3] },
      { box: [4, 11, -7.5, 1.2], top: 7.5, piv: [7.1, 7.5, -3.2] }, { box: [-11, -4, -7.5, 1.2], top: 7.5, piv: [-7.7, 7.5, -2.7] },
    ],
    head: { z: 14, y: 9.5, yMax: 19.5, zAll: 19, piv: [0, 13, 14] },
    tail: { z: -9.5, y: 6, piv: [0, 13, -9.5] },
    ridge: { x: 6, z: [14, 5, -1, -9], y: [[21.5, 22.6], [22.6, 21], [21, 14.5]], piv: [[0, 23, 9.5], [0, 24, 2], [0, 20, -5]] },
    body: [0, 12, 0],
    core: { at: [0, 8.3, 13.4], rot: [105, 0, 0], scale: 0.7 },
  },
  spitter: { // 35.0 m long, 24.0 m high (crystals), 20.1 m wide
    file: 'monster-spitter.glb', hide: 0xffffff,
    legs: [
      { box: [4, 10.5, 4.5, 12], top: 5.5, piv: [7.2, 5.5, 8.2] }, { box: [-10.5, -4, 4.5, 12], top: 5.5, piv: [-7.1, 5.5, 8.5] },
      { box: [4.2, 10.5, -6.5, 1.5], top: 6, piv: [7.2, 6, -2.2] }, { box: [-10.5, -4.2, -6.5, 1.5], top: 6, piv: [-7.5, 6, -3.2] },
    ],
    head: { z: 10.2, y: 6.5, piv: [0, 12, 10] },
    tail: { z: -7.2, y: 3, piv: [0, 9.5, -7] },
    ridge: { x: 4, z: [5.5, 0.2, -4, -7.2], y: [[18.3, 18.3], [15.8, 15.5], [13.8, 13.2]], piv: [[0, 18.5, 2.5], [0, 16, -1.8], [0, 13.8, -5.6]] },
    body: [0, 9, 0],
    core: { at: [-0.5, 7, 10.7], rot: [100, 0, 0], scale: 0.6 },
  },
  boss: { // King Crag: 70.1 m long, 40.2 m high (crystals), 36.8 m wide
    file: 'monster-boss.glb', hide: 0xffffff,
    legs: [
      { box: [6, 18, 7, 26.5], top: 12, piv: [12.3, 12, 14.8] }, { box: [-22, -6, 7, 26.5], top: 12, piv: [-12.9, 12, 18.3] },
      { box: [6, 18.5, -16, 0], top: 12, piv: [12.2, 12, -8.2] }, { box: [-18.5, -6, -16, 0], top: 12, piv: [-13.2, 12, -7.3] },
    ],
    head: { z: 21, y: 14, piv: [0, 24, 20] },
    tail: { z: -18, y: 7, piv: [0, 16, -18] },
    ridge: { x: 8, z: [12, -3, -12, -20], y: [[32.3, 32], [30, 24.8], [24.5, 21.5]], piv: [[0, 32, 5], [0, 28, -7.5], [0, 23, -16]] },
    body: [0, 16, 0],
    core: { at: [0, 11.7, 18.7], rot: [100, 0, 0], scale: 0.6 },
  },
};

// ---------------------------------------------------------------------------------------------------------------
// Extras: small code-built pieces, merged per rig part (part-local coordinates, i.e. relative to the part pivot of
// model.ts PIV: body (0,4,0), head (0,4.2,10.6), tail (0,3.6,-14.6)). `solid` uses one shared vertex-coloured toon
// material; `glow` meshes take the slot's crack material (the kind's glow colour, breathing with it).
// ---------------------------------------------------------------------------------------------------------------
export interface KindExtras { head?: THREE.BufferGeometry; body?: THREE.BufferGeometry; tail?: THREE.BufferGeometry; bodyGlow?: THREE.BufferGeometry; headGlow?: THREE.BufferGeometry }
let solidMat: RigMaterial | null = null;
export function extraMaterial(): RigMaterial { return solidMat ?? (solidMat = new RigMaterial(0xffffff)); }

/** spine height (part-local to the body pivot y 4) of the GLB body at rig z */
const spineY = (z: number): number => 6.0 + 4.9 * Math.sqrt(Math.max(0, 1 - Math.pow((z + 0.5) / 15.5, 2))) - 4;

function armourPlates(b: PartBuilder, col: number, edge: number, k = 1): void {
  for (const z of [6.5, 1.5, -3.5, -8.5]) {
    const y = spineY(z) + 0.2;
    b.box([3.6 * k, 0.9, 4.6], { at: [0, y + 0.25, z], rot: [-8, 0, 0], c: col, bevel: 0.25, taper: [0.85, 0.9] });
    b.mirrorX((s) => {
      b.box([4.0 * k, 0.8, 4.4], { at: [s * 2.9 * k, y - 0.9, z], rot: [-8, 0, s * -32], c: col, bevel: 0.22, taper: [0.85, 0.9] });
      b.box([3.4 * k, 0.6, 3.6], { at: [s * 5.2 * k, y - 3.0, z + 0.2], rot: [-6, 0, s * -62], c: edge, bevel: 0.18, taper: [0.8, 0.9] });
    });
    b.box([1.0, 0.5, 3.6], { at: [0, y + 0.85, z + 0.2], rot: [-8, 0, 0], c: edge, bevel: 0.12 });
  }
}
function crystals(b: PartBuilder, k: number): void {
  const zs = [6.0, 3.6, 1.2, -1.2, -3.6, -6.0, -8.4];
  zs.forEach((z, i) => {
    const h = (3.0 + 2.2 * Math.sin((i / (zs.length - 1)) * Math.PI)) * k, r = (0.75 + 0.35 * Math.sin((i / (zs.length - 1)) * Math.PI)) * k;
    const x = (i % 2 ? 0.55 : -0.55) * k, y = spineY(z) - 0.4 + h * 0.42;
    b.cyl(r, h, { r2: r * 0.25, seg: 6, at: [x, y, z], rot: [-22, i * 17, (i % 2 ? -1 : 1) * 9] });
    if (i % 2 === 0) b.cyl(r * 0.55, h * 0.55, { r2: r * 0.1, seg: 6, at: [x + (i % 4 ? 1.1 : -1.1) * k, spineY(z) - 0.2 + h * 0.2, z - 0.9], rot: [-30, 0, (i % 4 ? -1 : 1) * 28] });
  });
}
function crystalSockets(b: PartBuilder, k: number, col: number): void {
  for (const z of [6.0, 3.6, 1.2, -1.2, -3.6, -6.0, -8.4]) b.cyl(1.25 * k, 0.8, { seg: 7, at: [0, spineY(z) - 0.2, z], c: col });
}
function clubTail(b: PartBuilder, r: number, col: number, spike: number): void {
  b.box([2.6, 2.4, 3.0], { at: [0, 1.6, -2.6], c: col, bevel: 0.4, taper: [0.8, 0.8] });
  b.sphere(r, { at: [0, 1.6, -3.6 - r * 0.7], seg: 8, c: col, scale: [1, 0.85, 1.1] });
  const cz = -3.6 - r * 0.7;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 360;
    const ax = Math.sin((a * Math.PI) / 180), ay = Math.cos((a * Math.PI) / 180);
    b.cone(0.55, 1.8, { at: [ax * r * 1.05, 1.6 + ay * r * 0.9, cz], rot: [0, 0, -a], seg: 5, c: spike });
  }
  b.cone(0.6, 2.0, { at: [0, 1.6, cz - r * 1.1], axis: 'z', seg: 5, c: spike, rot: [180, 0, 0] });
}
function horns(b: PartBuilder, col: number, opts: { x: number; y: number; z: number; len: number; r: number; tilt: number; out: number }): void {
  b.mirrorX((s) => {
    b.cone(opts.r, opts.len, { at: [s * opts.x, opts.y, opts.z], rot: [opts.tilt, 0, s * -opts.out], seg: 6, c: col });
    b.cone(opts.r * 1.25, opts.len * 0.3, { at: [s * opts.x, opts.y - opts.len * 0.38, opts.z], rot: [opts.tilt, 0, s * -opts.out], seg: 6, c: col });
  });
}

const cache = new Map<MonsterKind, KindExtras>();
export function kindExtras(kind: MonsterKind): KindExtras {
  const hit = cache.get(kind);
  if (hit) return hit;
  const ex: KindExtras = {};
  const BONE = 0xe9e6d6, BONE2 = 0xc8c2ae;
  if (kind === 'dasher') {
    { const b = new PartBuilder(BONE); horns(b, BONE, { x: 2.2, y: 4.6, z: 2.0, len: 6.5, r: 0.55, tilt: -62, out: 14 }); ex.head = b.geometry(); }
    {
      const b = new PartBuilder(0x2f5a52);
      // swept back fins on the shoulders and hips, and three tall sail fins on the spine
      b.mirrorX((s) => {
        b.prism([[0, 0], [5.5, 0.4], [6.8, 2.6], [1.2, 1.2]], 0.35, { axis: 'y', at: [s * 4.6, 3.3, 3.5], rot: [0, s * -150, s * 18], c: 0x3f7a6c, bevel: 0.08 });
        b.prism([[0, 0], [4.2, 0.3], [5.2, 2.0], [1.0, 1.0]], 0.3, { axis: 'y', at: [s * 4.4, 2.8, -7.5], rot: [0, s * -155, s * 16], c: 0x3f7a6c, bevel: 0.08 });
      });
      for (const [z, h] of [[4.0, 4.4], [-0.5, 5.2], [-5.0, 4.2]] as const) b.prism([[-1.4, 0], [1.6, 0], [-0.6, h * 0.55], [-2.6, h]], 0.4, { axis: 'x', at: [0, spineY(z) - 0.4, z], c: BONE2, bevel: 0.08 });
      ex.body = b.geometry();
    }
    {
      const b = new PartBuilder(BONE2);
      b.prism([[0, 0], [-3.2, 0.4], [-4.6, 3.0], [-1.0, 1.6]], 0.35, { axis: 'x', at: [0, 2.2, -2.2], c: BONE2, bevel: 0.08 });
      b.prism([[0, 0], [-3.2, -0.4], [-4.6, -2.6], [-1.0, -1.2]], 0.35, { axis: 'x', at: [0, 0.6, -2.2], c: BONE2, bevel: 0.08 });
      ex.tail = b.geometry();
    }
    {
      // a row of short glowing dashes down each flank (the speed stripes), following the body's width
      const b = new PartBuilder(0xffffff);
      b.mirrorX((s) => { for (const z of [6.5, 3.0, -0.5, -4.0, -7.5]) { const hw = 6.35 * Math.sqrt(Math.max(0, 1 - Math.pow((z + 0.5) / 14, 2))); b.box([0.3, 0.32, 2.6], { at: [s * hw, 1.5, z], rot: [0, 0, s * 12] }); } });
      ex.bodyGlow = b.geometry();
    }
  } else if (kind === 'stomper' || kind === 'boss') {
    const big = kind === 'boss';
    {
      const b = new PartBuilder(0x4b4560);
      armourPlates(b, big ? 0x5a3a3e : 0x4f4668, big ? 0x8a5a50 : 0x7a70a8);
      if (big) crystalSockets(b, 1.1, 0x2a2026);
      ex.body = b.geometry();
    }
    {
      const b = new PartBuilder(0x4b4560);
      b.box([6.4, 1.0, 4.2], { at: [0, 2.7, 2.0], rot: [14, 0, 0], c: big ? 0x5a3a3e : 0x4f4668, bevel: 0.3, taper: [0.8, 0.9] });
      if (big) {
        horns(b, BONE, { x: 2.2, y: 5.6, z: 1.2, len: 7.5, r: 0.8, tilt: -48, out: 12 });
        horns(b, BONE2, { x: 3.9, y: 3.8, z: 1.6, len: 5.0, r: 0.6, tilt: -70, out: 52 });
        b.cone(0.75, 4.0, { at: [0, 4.2, 4.4], rot: [40, 0, 0], seg: 6, c: BONE });
      } else horns(b, BONE, { x: 2.6, y: 3.5, z: 3.9, len: 3.4, r: 0.75, tilt: 52, out: 18 });
      ex.head = b.geometry();
    }
    { const b = new PartBuilder(0x4b4560); clubTail(b, big ? 2.4 : 2.7, big ? 0x5a3a3e : 0x4f4668, BONE); ex.tail = b.geometry(); }
    if (big) { const b = new PartBuilder(0xffffff); crystals(b, 1.1); ex.bodyGlow = b.geometry(); }
  } else if (kind === 'spitter') {
    { const b = new PartBuilder(0x3a3226); crystalSockets(b, 1, 0x3a3226); ex.body = b.geometry(); }
    { const b = new PartBuilder(0xffffff); crystals(b, 1); ex.bodyGlow = b.geometry(); }
    {
      // the throat sac under the jaw (glows) and a ring of small bone teeth round the mouth
      const b = new PartBuilder(0xffffff);
      b.sphere(1.9, { at: [0, -1.9, 3.4], seg: 10, scale: [1.15, 0.85, 1.2] });
      ex.headGlow = b.geometry();
    }
    { const b = new PartBuilder(BONE); for (let i = 0; i < 5; i++) b.cone(0.3, 1.3, { at: [(i - 2) * 1.2, -0.6, 6.4], rot: [160, 0, 0], seg: 5, c: BONE }); ex.head = b.geometry(); }
  }
  cache.set(kind, ex);
  return ex;
}
