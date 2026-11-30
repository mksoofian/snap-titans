/**
 * Level terrain: the analytic heightfield (shared by the mesh and groundY), the ground mesh with vertex colours and a
 * per-vertex wetness, the 70 x 70 m deck (canvas-painted concrete with joints, markings and puddles), the trench ring
 * (one mesh, all four sides; the dig front is a uniform, so the trench opens along its length as Behemoth works) and
 * the street puddles. Deterministic: only hash01 / Rng.
 */
import * as THREE from 'three';
import { hash01, Rng } from '../../core/rng';
import { LEVEL, TRENCH_SIDES, type TrenchSide } from '../types';
import { STAGE, TEEN } from '../cast';

/** Daytime harbour (teen cast): the quay edge (x) and the sea floor east of it. Everything west of x = 215 (the whole
 *  arena, clamp 202) keeps exactly the night heights, so groundY, the trench, the yard and the A* drive are unchanged. */
export const QUAY_X = 240, SEA_Y = -1.1, QUAY_Z1 = 100;

/** Round 6: the Sunny Canyon stage (TEEN only, `?stage=canyon`). Every canyon change in this file is behind CANYON;
 *  inside the arena (|x|, |z| < 215) the heights are the harbour's, so groundY, the trench and the drive are unchanged. */
export const CANYON = STAGE === 'canyon';
/** canyon rock strata: a bottom-up cycle of bands STRATA_H m tall (the ground shader and the rock meshes share it) */
export const ROCK = [0xb9603c, 0xcf8452, 0xdba673, 0xa9503a];
export const ROCK_CAP = 0xe9c79a;
export const STRATA_H = 4.5;
export const strataColor = (y: number): number => ROCK[((Math.floor(y / STRATA_H) % 4) + 4) % 4];
/** the oasis pond (outside the arena clamp) and the cliff foot where the waterfall comes down into it */
export const POND = { x: 222, z: -40, r: 13, y: -0.7 };
/** the dry riverbed: a sandy channel (colour only, no height change) from the pond across the south-east */
export const RIVER: [number, number][] = [[212, -44], [182, -58], [152, -82], [128, -112], [116, -150], [92, -184], [70, -214], [52, -260]];
export function riverDist(x: number, z: number): number {
  let best = 1e9;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [ax, az] = RIVER[i], [bx, bz] = RIVER[i + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) best = d;
  }
  return best + (vnoise(x * 0.06, z * 0.06, 17) - 0.5) * 3;
}

// ------------------------------------------------------------------------------------------------- noise + height
function h2(ix: number, iz: number, seed: number): number { return hash01(ix * 73856093 ^ iz * 19349663, seed); }
/** smooth value noise 0..1 */
export function vnoise(x: number, z: number, seed = 0): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = h2(ix, iz, seed), b = h2(ix + 1, iz, seed), c = h2(ix, iz + 1, seed), d = h2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
const sat = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (e0: number, e1: number, v: number): number => { const t = sat((v - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
/** 1 inside the box, falling to 0 over `soft` metres outside */
function boxMask(x: number, z: number, x0: number, x1: number, z0: number, z1: number, soft: number): number {
  const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
  return 1 - smooth(0, soft, Math.hypot(dx, dz));
}

/** How flat the play areas are: deck ring, rail yard, roads, start. */
export function flatness(x: number, z: number): number {
  const e = RING_OUT + 4;
  let f = boxMask(x, z, -e, e, -e, e, 14);
  f = Math.max(f, boxMask(x, z, 10, 232, 16, 74, 10));
  f = Math.max(f, boxMask(x, z, -12, 12, -240, 0, 8));
  f = Math.max(f, boxMask(x, z, -240, 240, -92, -70, 6));
  f = Math.max(f, boxMask(x, z, -80, -64, -240, 90, 6));
  f = Math.max(f, boxMask(x, z, -45, 45, -205, -135, 12));
  return f;
}
/** where the rubble slope starts at this x (around LEVEL.slopeZ, broken edge) */
export function slopeFoot(x: number): number { return LEVEL.slopeZ + (vnoise(x * 0.025, 3.7, 11) - 0.35) * 10; }

/** static terrain height (no trench) */
export function baseHeight(x: number, z: number): number {
  const f = flatness(x, z);
  let h = ((vnoise(x * 0.03, z * 0.03, 1) - 0.5) * 1.6 + (vnoise(x * 0.09, z * 0.09, 2) - 0.5) * 0.6) * (1 - f);
  const foot = slopeFoot(x);
  if (z > foot) {
    const t = (z - foot) / (200 - LEVEL.slopeZ);
    const tc = Math.min(t, 1);
    h += 25 * (tc * tc * (3 - 2 * tc)) * 0.55 + 25 * tc * 0.45 + Math.max(0, t - 1) * 14;
    h += (vnoise(x * 0.06, z * 0.06, 5) - 0.5) * 6 * Math.min(1, t * 2) + (vnoise(x * 0.21, z * 0.21, 6) - 0.5) * 1.6 * Math.min(1, t * 4);
  }
  const r = Math.max(Math.abs(x), Math.abs(z)) - 215;
  if (CANYON) return canyonHeight(x, z, h, r);
  if (TEEN && x > 214) {
    // daytime harbour: a flat concrete apron to the quay (south of the headland), then the sea floor
    const quay = 1 - smooth(QUAY_Z1 - 10, QUAY_Z1 + 30, z);
    const apron = smooth(214, 224, x) * quay;
    if (r > 0 && z > -150) h += r * 0.05 * (0.4 + vnoise(x * 0.02, z * 0.02, 9)) * (1 - apron);
    h *= 1 - apron;
    const sea = quay * smooth(QUAY_X - 1, QUAY_X + 7, x) + (1 - quay) * smooth(QUAY_X - 4, QUAY_X + 46, x);
    return h + (-9 - h) * sea;
  }
  if (r > 0 && z > -150 && x > -150) h += r * 0.05 * (0.4 + vnoise(x * 0.02, z * 0.02, 9));
  return h;
}

/** canyon (round 6): outside the 215 m square the ground climbs as terraced red-rock walls to a plateau 44..70 m up,
 *  with a pass where the south road leaves and a pond basin in the east corner under the waterfall */
function canyonHeight(x: number, z: number, h: number, r: number): number {
  const dp = Math.hypot(x - POND.x, z - POND.z);
  if (r > 0) {
    let start = 6 + 14 * vnoise(x * 0.018, z * 0.018, 14);
    const nearPond = 1 - smooth(20, 45, dp);
    start = start * (1 - nearPond) + 21 * nearPond;
    const s = r - start;
    let rise = r * 0.05;
    if (s > 0) {
      const H = 44 + 26 * vnoise(x * 0.006, z * 0.006, 15);
      rise += 13 * smooth(0, 5, s) + 13 * smooth(9, 14, s) + (H - 26) * smooth(18, 80, s);
      rise += (vnoise(x * 0.05, z * 0.05, 16) - 0.5) * 4 * smooth(0, 10, s);
    }
    const pass = z < 0 ? 1 - smooth(14, 30, Math.abs(x)) : 0;
    h += rise * (1 - pass * 0.85);
  }
  const basin = 1 - smooth(POND.r - 3, POND.r + 2, dp);
  return h + (-2.2 - h) * basin;
}

// ------------------------------------------------------------------------------------------------- trench profile
/** The trench ring (28 Nov, R2): centre line TL (>= LEVEL.trenchLine, set by configureRing before anything is built so
 *  the cut and the berm stay outside the build site circle). Across the ring d = distance from the origin along the
 *  side's normal: RING_IN = TL - 4 (flat apron inside, out to the deck) .. RING_OUT = TL + 8 (berm foot). A segment
 *  runs a = -HALF_SEG .. +HALF_SEG along its side; the four corners stay open (machines drive in there). */
export let TL: number = LEVEL.trenchLine;
export let RING_IN = TL - 4, RING_OUT = TL + 8, HALF_SEG = RING_IN - 2;
const PROF_OFF = [-4, -2.6, -1.7, -0.9, 0.9, 1.7, 2.5, 3.5, 4.6, 6.2, 8];
const PROF_Y = [0, 0, -1.5, -2.5, -2.5, -1.5, 0, 1.05, 1.6, 1.0, 0];
let PROF_D = PROF_OFF.map((o) => TL + o);
export function configureRing(line: number): void {
  TL = line; RING_IN = TL - 4; RING_OUT = TL + 8; HALF_SEG = RING_IN - 2;
  PROF_D = PROF_OFF.map((o) => TL + o);
}
export function profileY(d: number): number {
  if (d <= PROF_D[0] || d >= PROF_D[PROF_D.length - 1]) return 0;
  for (let i = 1; i < PROF_D.length; i++) {
    if (d <= PROF_D[i]) { const k = (d - PROF_D[i - 1]) / (PROF_D[i] - PROF_D[i - 1]); return PROF_Y[i - 1] + (PROF_Y[i] - PROF_Y[i - 1]) * k; }
  }
  return 0;
}
/** 0..1 how dug the ring is at along-coordinate a for a side at progress p (opens from a = -38 toward +38) */
export function dugAt(a: number, p: number): number {
  if (p <= 0) return 0;
  const front = -HALF_SEG + (HALF_SEG * 2 + 8) * p;
  return sat((front - a) / 3) * smooth(0, 4, HALF_SEG - Math.abs(a));
}
/** side index and (d, a) for a point in the ring, or -1 */
export function ringSide(x: number, z: number): { side: number; d: number; a: number } | null {
  const ax = Math.abs(x), az = Math.abs(z);
  if (Math.max(ax, az) < RING_IN || Math.max(ax, az) > RING_OUT) return null;
  if (az >= ax) return { side: z > 0 ? 0 : 2, d: az, a: x };
  return { side: x > 0 ? 1 : 3, d: ax, a: z };
}
const _ring = { side: 0, d: 0, a: 0 };
/** fast version of ringSide writing into a shared object; returns false when not in the ring */
export function ringSideFast(x: number, z: number): boolean {
  const ax = Math.abs(x), az = Math.abs(z), m = ax > az ? ax : az;
  if (m < RING_IN || m > RING_OUT) return false;
  if (az >= ax) { _ring.side = z > 0 ? 0 : 2; _ring.d = az; _ring.a = x; } else { _ring.side = x > 0 ? 1 : 3; _ring.d = ax; _ring.a = z; }
  return true;
}
export const ringHit = _ring;

// ------------------------------------------------------------------------------------------------- colours
const COL = CANYON ? {
  // canyon (round 6): warm pale sand, packed-dirt roads, red rubble on the north slope
  asphalt: new THREE.Color(0xb08a62), gravel: new THREE.Color(0xc8ab84), dirt: new THREE.Color(0xdcbc8a),
  yard: new THREE.Color(0xcdbb9c), rubble: new THREE.Color(0xc98d5e), rubbleHi: new THREE.Color(0xd9a36e),
  ash: new THREE.Color(0xd0a877),
} : TEEN ? {
  // daytime (teen cast): dry, clean harbour ground; asphalt still darker than concrete so roads read
  asphalt: new THREE.Color(0x56575b), gravel: new THREE.Color(0xa29d92), dirt: new THREE.Color(0xaaa395),
  yard: new THREE.Color(0x9b9c9a), rubble: new THREE.Color(0xaea493), rubbleHi: new THREE.Color(0xc2b8a5),
  ash: new THREE.Color(0x9a958b),
} : {
  asphalt: new THREE.Color(0x2c2f35), gravel: new THREE.Color(0x46453f), dirt: new THREE.Color(0x3d3a36),
  yard: new THREE.Color(0x3e4044), rubble: new THREE.Color(0x5a564f), rubbleHi: new THREE.Color(0x6c675f),
  ash: new THREE.Color(0x26272a),
};
const GRASS = new THREE.Color(0x7f9a55), GRASS2 = new THREE.Color(0x9aae62), APRON = new THREE.Color(0xa7a8a4);
const BED = new THREE.Color(0xeedcb4), BANK = new THREE.Color(0xb98d60), HIGH = new THREE.Color(0xd59a68), POND_FLOOR = new THREE.Color(0x5f8a78);
export const RING_BASE = CANYON ? 0xa69c8e : TEEN ? 0x8c8e8f : 0x36383b;
const _c = new THREE.Color();
/** ground colour and roughness (wet streets are smoother) */
function groundLook(x: number, z: number, out: THREE.Color): number {
  const n = vnoise(x * 0.08, z * 0.08, 21), n2 = vnoise(x * 0.31, z * 0.31, 22);
  out.copy(COL.dirt).lerp(COL.ash, n * 0.6);
  let rough = 0.92;
  const yard = boxMask(x, z, 10, 232, 18, 72, 4);
  if (yard > 0) { _c.copy(COL.gravel).lerp(COL.dirt, n2 * 0.5); out.lerp(_c, yard); rough -= 0.08 * yard; }
  const near = boxMask(x, z, -RING_OUT - 2, RING_OUT + 2, -RING_OUT - 2, RING_OUT + 2, 6);
  if (near > 0) { out.lerp(COL.yard, near); rough -= 0.2 * near; }
  const road = Math.max(boxMask(x, z, -9, 9, -240, -48, 1.5), boxMask(x, z, -240, 240, -88, -74, 1.5), boxMask(x, z, -78, -66, -240, 90, 1.5));
  if (road > 0) { _c.copy(COL.asphalt).multiplyScalar(0.85 + n2 * 0.3); out.lerp(_c, road); rough = rough * (1 - road) + (0.42 + n * 0.25) * road; }
  const foot = slopeFoot(x);
  const s = smooth(foot - 4, foot + 25, z);
  if (s > 0) { _c.copy(COL.rubble).lerp(COL.rubbleHi, n2); out.lerp(_c, s); rough = rough * (1 - s) + 0.95 * s; }
  if (CANYON) {
    // canyon: the dry riverbed (pale sand, darker banks), green grass round the oasis pond, warm rock-sand up high
    const rd = riverDist(x, z);
    const bank = (1 - smooth(5, 8.5, rd)) * (1 - road), bed = (1 - smooth(2.5, 5, rd)) * (1 - road);
    if (bank > 0) { out.lerp(BANK, bank * 0.7); }
    if (bed > 0) { _c.copy(BED).multiplyScalar(0.94 + n * 0.1); out.lerp(_c, bed); }
    const y = baseHeight(x, z);
    const hi = smooth(3, 14, y) * (1 - flatness(x, z));
    if (hi > 0) { _c.copy(HIGH).lerp(COL.rubbleHi, n2); out.lerp(_c, hi * 0.8); }
    const dp = Math.hypot(x - POND.x, z - POND.z);
    const g = (1 - smooth(18, 26, dp)) * smooth(POND.r - 1, POND.r + 1.5, dp);
    if (g > 0) { _c.copy(GRASS).lerp(GRASS2, n2); out.lerp(_c, g); }
    if (dp < POND.r + 1) out.lerp(POND_FLOOR, 1 - smooth(POND.r - 2, POND.r + 1, dp));
  } else if (TEEN) {
    // daytime: grass on the headland top and the far land, a concrete apron to the quay, wet dark rock at the sea
    const far = Math.max(smooth(150, 260, z), smooth(235, 300, Math.max(Math.abs(x), -z)) * (1 - road));
    // green verges and lawns in the town (never on the play flats: deck ring, yard, roads, start; never in the port)
    const port = smooth(50, 70, x) * (1 - smooth(QUAY_Z1 - 14, QUAY_Z1, z));
    const verge = (1 - flatness(x, z)) * (1 - port) * (1 - s) * smooth(0.42, 0.58, vnoise(x * 0.022, z * 0.022, 24));
    const g = Math.max(verge * 0.85, far * (0.55 + 0.45 * smooth(0.35, 0.65, vnoise(x * 0.012, z * 0.012, 23))));
    if (g > 0) { _c.copy(GRASS).lerp(GRASS2, n2); out.lerp(_c, g); }
    const apron = smooth(212, 222, x) * (1 - smooth(QUAY_Z1 - 10, QUAY_Z1 + 30, z));
    if (apron > 0) { _c.copy(APRON).multiplyScalar(0.92 + n * 0.12); out.lerp(_c, apron); rough = rough * (1 - apron) + 0.8 * apron; }
    const y = baseHeight(x, z);
    if (y < 0.3 && x > QUAY_X - 30) { const wet = smooth(0.3, -2.5, y); _c.setRGB(0.12, 0.13, 0.12); out.lerp(_c, wet); }
  }
  out.multiplyScalar(0.88 + n2 * 0.24);
  return rough;
}

/** material patch: per-vertex roughness from attribute `rough` */
function withVertexRoughness(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float rough;\nvarying float vRough;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRough = rough;');
    sh.fragmentShader = 'varying float vRough;\n' + sh.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * vRough;');
  };
  m.customProgramCacheKey = () => 'lvl-vrough';
  return m;
}

/** canyon (round 6): per-vertex roughness plus red-rock strata on every steep face above the floor (bands of STRATA_H m
 *  by world height, wavy, with a dark seam between bands; the same palette as the rock meshes) */
function withCanyonStrata(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const v3 = (hex: number): string => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float rough;\nvarying float vRough;\nvarying vec3 vWp;\nvarying vec3 vWn;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvRough = rough;\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWn = normal;');
    sh.fragmentShader = `varying float vRough; varying vec3 vWp; varying vec3 vWn;
      float chh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float cvn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(chh(i), chh(i + vec2(1, 0)), f.x), mix(chh(i + vec2(0, 1)), chh(i + vec2(1, 1)), f.x), f.y); }
    ` + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * vRough;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float steep = 1.0 - smoothstep(0.6, 0.84, normalize(vWn).y);
        float rock = steep * smoothstep(1.0, 3.5, vWp.y);
        float yy = vWp.y + (cvn(vWp.xz * 0.04) - 0.5) * 5.0;
        float b = floor(yy / ${STRATA_H.toFixed(2)});
        float k = mod(b, 4.0);
        vec3 c = k < 0.5 ? ${v3(ROCK[0])} : k < 1.5 ? ${v3(ROCK[1])} : k < 2.5 ? ${v3(ROCK[2])} : ${v3(ROCK[3])};
        float f = fract(yy / ${STRATA_H.toFixed(2)});
        c *= 0.86 + 0.22 * cvn(vec2(vWp.x + vWp.z, yy * 3.0) * 0.35);
        c *= mix(0.72, 1.0, smoothstep(0.0, 0.09, f));
        diffuseColor.rgb = mix(diffuseColor.rgb, c, rock);
      }`);
  };
  m.customProgramCacheKey = () => 'lvl-vrough-canyon';
  return m;
}

/** tiling grit texture for the ground detail */
function gritTexture(): THREE.CanvasTexture {
  const N = 256, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = 0.78 + 0.22 * (vnoise(x / 8, y / 8, 31) * 0.5 + vnoise(x / 3, y / 3, 32) * 0.3 + hash01(x * 977 + y * 131, 33) * 0.2);
    const i = (y * N + x) * 4, b = Math.round(255 * v);
    img.data[i] = b; img.data[i + 1] = b; img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  // tileable enough: blend the edges
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------------------------------------- ground mesh
function axisCoords(): number[] {
  const c: number[] = [];
  for (let v = -240; v <= 240; v += 4) c.push(v);
  let step = 8, v = 248;
  const far: number[] = [];
  while (v < 900) { far.push(v); v += step; step = Math.min(step * 1.25, 80); }
  far.push(900);
  return [...far.map((x) => -x).reverse(), ...c, ...far];
}

export function buildGround(): THREE.Mesh {
  const xs = axisCoords(), n = xs.length;
  const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), rough = new Float32Array(n * n), uv = new Float32Array(n * n * 2);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = xs[i], z = xs[j], k = j * n + i;
    pos[k * 3] = x; pos[k * 3 + 1] = baseHeight(x, z); pos[k * 3 + 2] = z;
    rough[k] = groundLook(x, z, _c);
    col[k * 3] = _c.r; col[k * 3 + 1] = _c.g; col[k * 3 + 2] = _c.b;
    uv[k * 2] = x / 7; uv[k * 2 + 1] = z / 7;
  }
  const idx: number[] = [];
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const x0 = xs[i], x1 = xs[i + 1], z0 = xs[j], z1 = xs[j + 1];
    // hole for the deck + trench ring (their own meshes)
    if (x0 >= -RING_OUT && x1 <= RING_OUT && z0 >= -RING_OUT && z1 <= RING_OUT) continue;
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('rough', new THREE.BufferAttribute(rough, 1));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = (CANYON ? withCanyonStrata : withVertexRoughness)(new THREE.MeshStandardMaterial({ vertexColors: true, map: gritTexture(), roughness: 1, metalness: 0 }));
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'ground';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// ------------------------------------------------------------------------------------------------- deck
export function buildDeck(): THREE.Mesh {
  const N = 1024, S = N / (LEVEL.deckHalf * 2); // px per metre
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const rc = document.createElement('canvas'); rc.width = rc.height = N;
  const g = cv.getContext('2d')!, r = rc.getContext('2d')!;
  const rng = new Rng('deck');
  // concrete base with blotches
  g.fillStyle = TEEN ? '#9a9c9c' : '#6b6e72'; g.fillRect(0, 0, N, N);
  r.fillStyle = 'rgb(150,150,150)'; r.fillRect(0, 0, N, N);
  for (let i = 0; i < 900; i++) {
    const x = rng.range(0, N), y = rng.range(0, N), rad = rng.range(6, 60), v = rng.range(-1, 1);
    g.fillStyle = v > 0 ? `rgba(140,144,150,${0.05 + 0.06 * v})` : `rgba(30,32,36,${0.05 - 0.07 * v})`;
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  // slab tint per panel (7 m slabs)
  const slab = 7 * S;
  for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
    const v = hash01(i * 13 + j * 101, 41);
    g.fillStyle = `rgba(${v > 0.5 ? '120,124,130' : '20,22,26'},${0.08 * Math.abs(v - 0.5) * 2})`;
    g.fillRect(i * slab, j * slab, slab, slab);
  }
  // puddles (darker, glossy; none in the dry daytime harbour)
  for (let i = 0; i < (TEEN ? 0 : 26); i++) {
    const x = rng.range(40, N - 40), y = rng.range(40, N - 40), rx = rng.range(14, 70), ry = rx * rng.range(0.35, 0.9), a = rng.range(0, Math.PI);
    for (const [ctx2, fill] of [[g, 'rgba(22,26,34,0.3)'], [r, 'rgb(20,20,20)']] as const) {
      ctx2.save(); ctx2.translate(x, y); ctx2.rotate(a); ctx2.fillStyle = fill;
      ctx2.beginPath(); ctx2.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx2.fill();
      ctx2.beginPath(); ctx2.ellipse(rx * 0.7, ry * 0.3, rx * 0.45, ry * 0.5, 0.4, 0, Math.PI * 2); ctx2.fill();
      ctx2.restore();
    }
  }
  // wet sheen band: smoother overall toward the middle
  const grad = r.createRadialGradient(N / 2, N / 2, N * 0.1, N / 2, N / 2, N * 0.7);
  grad.addColorStop(0, 'rgba(60,60,60,0.5)'); grad.addColorStop(1, 'rgba(60,60,60,0)');
  if (!TEEN) { r.fillStyle = grad; r.fillRect(0, 0, N, N); }
  // expansion joints
  g.strokeStyle = TEEN ? 'rgba(40,42,44,0.8)' : 'rgba(14,15,17,0.95)'; g.lineWidth = 3;
  r.strokeStyle = 'rgb(240,240,240)'; r.lineWidth = 3;
  for (let i = 1; i < 10; i++) {
    for (const c2 of [g, r]) {
      c2.beginPath(); c2.moveTo(i * slab, 0); c2.lineTo(i * slab, N); c2.stroke();
      c2.beginPath(); c2.moveTo(0, i * slab); c2.lineTo(N, i * slab); c2.stroke();
    }
  }
  // cracks
  g.strokeStyle = 'rgba(20,20,22,0.7)'; g.lineWidth = 1.3;
  for (let i = 0; i < 40; i++) {
    let x = rng.range(0, N), y = rng.range(0, N), a = rng.range(0, Math.PI * 2);
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 8; k++) { a += rng.range(-0.7, 0.7); x += Math.cos(a) * 12; y += Math.sin(a) * 12; g.lineTo(x, y); }
    g.stroke();
  }
  // markings: worn paint (pale yellow and white; never orange)
  const paint = (c: string, fn: () => void): void => { g.save(); g.globalAlpha = TEEN ? 0.95 : 0.82; g.strokeStyle = c; g.fillStyle = c; fn(); g.restore(); };
  const m = (v: number): number => v * S;
  paint('#d9dccf', () => { g.lineWidth = m(0.45); g.strokeRect(m(2.2), m(2.2), N - m(4.4), N - m(4.4)); });
  paint(TEEN ? '#e8c22e' : '#d6c45a', () => { // assembly circle with tick marks
    g.lineWidth = m(0.6); g.beginPath(); g.arc(N / 2, N / 2, m(17), 0, Math.PI * 2); g.stroke();
    g.lineWidth = m(0.3); g.beginPath(); g.arc(N / 2, N / 2, m(15.6), 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2, r0 = m(i % 9 === 0 ? 12.5 : 14.4), r1 = m(15.6);
      g.beginPath(); g.moveTo(N / 2 + Math.cos(a) * r0, N / 2 + Math.sin(a) * r0); g.lineTo(N / 2 + Math.cos(a) * r1, N / 2 + Math.sin(a) * r1); g.stroke();
    }
  });
  paint('#d9dccf', () => { // centre cross and chevrons pointing north
    g.fillRect(N / 2 - m(0.3), N / 2 - m(5), m(0.6), m(10)); g.fillRect(N / 2 - m(5), N / 2 - m(0.3), m(10), m(0.6));
    for (let k = 0; k < 3; k++) {
      const y = m(8 + k * 3.2);
      g.lineWidth = m(0.7); g.beginPath(); g.moveTo(N / 2 - m(3), y + m(2.2)); g.lineTo(N / 2, y); g.lineTo(N / 2 + m(3), y + m(2.2)); g.stroke();
    }
    g.font = `bold ${Math.round(m(3.2))}px monospace`; g.textAlign = 'center';
    g.fillText('SQ-07', N / 2, N - m(5.5)); g.fillText('DECK 3', m(9), m(7));
  });
  // hazard stripes along each edge
  g.save(); g.globalAlpha = 0.78;
  const hz = m(1.4);
  for (let e = 0; e < 4; e++) {
    g.save(); g.translate(N / 2, N / 2); g.rotate((e * Math.PI) / 2); g.translate(-N / 2, -N / 2);
    g.beginPath(); g.rect(m(4), m(0.4), N - m(8), hz); g.clip();
    for (let x = 0; x < N + hz; x += hz * 1.4) {
      g.fillStyle = TEEN ? '#e3bd2a' : '#c9b84e'; g.beginPath(); g.moveTo(x, m(0.4)); g.lineTo(x + hz * 0.7, m(0.4)); g.lineTo(x - hz * 0.7 + hz * 0.7, m(0.4) + hz); g.lineTo(x - hz * 0.7, m(0.4) + hz); g.fill();
    }
    g.restore();
  }
  g.restore();
  // grime on top of the paint
  for (let i = 0; i < 260; i++) {
    const x = rng.range(0, N), y = rng.range(0, N), rad = rng.range(4, 40);
    g.fillStyle = `rgba(40,42,46,${rng.range(0.04, 0.16) * (TEEN ? 0.5 : 1)})`;
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  // tyre tracks
  g.strokeStyle = TEEN ? 'rgba(60,60,62,0.09)' : 'rgba(22,23,26,0.28)'; g.lineWidth = m(0.7);
  for (let i = 0; i < 8; i++) {
    const x0 = rng.range(0, N), a = rng.range(-0.5, 0.5);
    for (const off of [-m(1.3), m(1.3)]) { g.beginPath(); g.moveTo(x0 + off, N); g.quadraticCurveTo(x0 + off + a * N * 0.3, N / 2, x0 + off + a * N * 0.6, 0); g.stroke(); }
  }
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const rough = new THREE.CanvasTexture(rc); rough.anisotropy = 8;
  const geo = new THREE.PlaneGeometry(LEVEL.deckHalf * 2, LEVEL.deckHalf * 2, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 1, metalness: 0.0, color: TEEN ? 0xe2e2de : 0xc8ccd2 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'deck';
  mesh.position.y = 0.01;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false; mesh.updateMatrix();
  return mesh;
}

// ------------------------------------------------------------------------------------------------- trench ring
export interface TrenchRing { mesh: THREE.Mesh; progress: THREE.Vector4 }
export function buildTrenchRing(): TrenchRing {
  const pos: number[] = [], prof: number[] = [], pnor: number[] = [], meta: number[] = [], idx: number[] = [];
  const along: number[] = [];
  for (let k = 0; k <= 48; k++) along.push(-RING_IN + (2 * RING_IN * k) / 48);
  const sideVec: Record<TrenchSide, [number, number, number, number]> = { N: [0, 1, 1, 0], E: [1, 0, 0, 1], S: [0, -1, 1, 0], W: [-1, 0, 0, 1] };
  // finer across-ring sampling than the profile keys for nicer shading
  const across: number[] = [];
  for (let i = 0; i < PROF_D.length - 1; i++) { across.push(PROF_D[i]); across.push((PROF_D[i] + PROF_D[i + 1]) / 2); }
  across.push(PROF_D[PROF_D.length - 1]);
  TRENCH_SIDES.forEach((side, si) => {
    const [nx, nz, ax, az] = sideVec[side];
    const base = pos.length / 3;
    for (const a of along) for (const d of across) {
      const x = nx * d + ax * a, z = nz * d + az * a;
      pos.push(x, 0, z);
      const y = profileY(d);
      // profile normal in world: slope dy/dd along the side normal
      const e = 0.25, dy = (profileY(d + e) - profileY(d - e)) / (2 * e);
      const ln = Math.hypot(dy, 1);
      prof.push(y);
      pnor.push((-dy * nx) / ln, 1 / ln, (-dy * nz) / ln);
      meta.push(si, a, d);
    }
    const cols = across.length;
    for (let i = 0; i < along.length - 1; i++) for (let j = 0; j < cols - 1; j++) {
      const p = base + i * cols + j, q = p + 1, rr = p + cols, s = rr + 1;
      idx.push(p, q, rr, q, s, rr);
    }
  });
  // four flat corner squares (never dug)
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const base = pos.length / 3;
    const c = [[RING_IN, RING_IN], [RING_OUT, RING_IN], [RING_IN, RING_OUT], [RING_OUT, RING_OUT]];
    for (const [u, v] of c) { pos.push(sx * u, 0, sz * v); prof.push(0); pnor.push(0, 1, 0); meta.push(-1, sx * u, sz * v); }
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  // the flat apron between the deck edge and the ring (inside the build site circle: flat at deck height, R2)
  const D = LEVEL.deckHalf, R = RING_IN;
  for (const [x0, x1, z0, z1] of [[-R, R, D, R], [-R, R, -R, -D], [-R, -D, -D, D], [D, R, -D, D]]) {
    const base = pos.length / 3;
    for (const [u, v] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) { pos.push(u, 0, v); prof.push(0); pnor.push(0, 1, 0); meta.push(-1, u, v); }
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('profY', new THREE.Float32BufferAttribute(prof, 1));
  g.setAttribute('profN', new THREE.Float32BufferAttribute(pnor, 3));
  g.setAttribute('meta', new THREE.Float32BufferAttribute(meta, 3));
  // fix winding so faces point up
  const P = g.attributes.position as THREE.BufferAttribute;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ux = P.getX(b) - P.getX(a), uz = P.getZ(b) - P.getZ(a), vx = P.getX(c) - P.getX(a), vz = P.getZ(c) - P.getZ(a);
    if (uz * vx - ux * vz < 0) { idx[t + 1] = c; idx[t + 2] = b; }
  }
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), RING_OUT * 1.5);
  const progress = new THREE.Vector4(0, 0, 0, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  const uProg = { value: progress };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uProg = uProg;
    sh.vertexShader = `
      attribute float profY; attribute vec3 profN; attribute vec3 meta;
      uniform vec4 uProg;
      varying float vDug; varying float vPy; varying vec2 vDA; varying float vSide;
      float dugAt(float a, float p) {
        if (p <= 0.0) return 0.0;
        float front = -${HALF_SEG.toFixed(1)} + ${(HALF_SEG * 2 + 8).toFixed(1)} * p;
        return clamp((front - a) / 3.0, 0.0, 1.0) * smoothstep(0.0, 4.0, ${HALF_SEG.toFixed(1)} - abs(a));
      }
    ` + sh.vertexShader
      .replace('#include <beginnormal_vertex>', `
        float side = meta.x;
        float pr = side < 0.5 ? (side < -0.5 ? 0.0 : uProg.x) : side < 1.5 ? uProg.y : side < 2.5 ? uProg.z : uProg.w;
        vDug = side < -0.5 ? 0.0 : dugAt(meta.y, pr);
        vPy = profY; vDA = meta.zy; vSide = side;
        vec3 objectNormal = normalize(mix(vec3(0.0, 1.0, 0.0), profN, vDug));
        #ifdef USE_TANGENT
        vec3 objectTangent = vec3(tangent.xyz);
        #endif`)
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position); transformed.y = profY * vDug;');
    sh.fragmentShader = `
      varying float vDug; varying float vPy; varying vec2 vDA; varying float vSide;
      float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
    ` + sh.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      {
        float d = vDA.x, a = vDA.y;
        float n = vn(vec2(d, a) * 1.7) * 0.6 + vn(vec2(d, a) * 5.3) * 0.4;
        vec3 paint = vec3(${new THREE.Color(RING_BASE).r.toFixed(4)}, ${new THREE.Color(RING_BASE).g.toFixed(4)}, ${new THREE.Color(RING_BASE).b.toFixed(4)}) * (0.85 + 0.3 * n);
        // marked strip: pale yellow hazard bars across the trench line and white dashed edges
        float side0 = step(-0.5, vSide);
        float inStrip = side0 * step(${(TL - 2.4).toFixed(2)}, d) * step(d, ${(TL + 2.4).toFixed(2)}) * step(abs(a), ${HALF_SEG.toFixed(1)});
        float bar = step(0.5, fract((a + d) / 3.0)) * step(abs(d - ${TL.toFixed(2)}), 1.0);
        vec3 yel = ${TEEN ? 'vec3(0.78, 0.6, 0.06)' : 'vec3(0.62, 0.55, 0.16)'};
        paint = mix(paint, yel, inStrip * bar * 0.75);
        float edge = side0 * (1.0 - smoothstep(0.08, 0.16, abs(abs(d - ${TL.toFixed(2)}) - 2.2))) * step(0.45, fract(a / 4.0)) * step(abs(a), ${HALF_SEG.toFixed(1)});
        paint = mix(paint, vec3(0.62, 0.64, 0.62), edge * 0.8);
        vec3 mud = ${TEEN ? 'vec3(0.13, 0.10, 0.07), wall = vec3(0.27, 0.20, 0.13), spoil = vec3(0.40, 0.32, 0.22)' : 'vec3(0.045, 0.040, 0.035), wall = vec3(0.10, 0.085, 0.07), spoil = vec3(0.16, 0.145, 0.12)'};
        vec3 earth = vPy < 0.0 ? mix(wall, mud, smoothstep(-1.4, -2.4, vPy)) : mix(wall, spoil, smoothstep(0.1, 0.9, vPy));
        earth *= 0.75 + 0.5 * n;
        diffuseColor.rgb = mix(paint, earth, vDug);
      }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.85, vPy < -2.0 ? 0.25 : 0.95, vDug);');
  };
  mat.customProgramCacheKey = () => 'lvl-trench-v2-' + TL + (TEEN ? '-day' : '') + (CANYON ? '-canyon' : '');
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'trench-ring';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return { mesh, progress };
}

// ------------------------------------------------------------------------------------------------- street puddles
export function buildPuddles(): THREE.InstancedMesh {
  const N = 128, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d')!;
  const rng = new Rng('puddle-tex');
  g.fillStyle = '#fff';
  for (let i = 0; i < 7; i++) {
    g.beginPath(); g.ellipse(N / 2 + rng.range(-22, 22), N / 2 + rng.range(-12, 12), rng.range(14, 34), rng.range(8, 20), rng.range(0, 3), 0, Math.PI * 2); g.fill();
  }
  const alpha = new THREE.CanvasTexture(cv);
  const mat = new THREE.MeshStandardMaterial({ color: 0x0a0d12, roughness: 0.06, metalness: 0.0, alphaMap: alpha, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
  const spots: [number, number, number][] = [];
  const r = new Rng('puddles');
  for (let i = 0; i < 22; i++) spots.push([r.range(-7, 7), 0, r.range(-230, -66)]);
  for (let i = 0; i < 18; i++) spots.push([r.range(-230, 230), 0, r.range(-87, -75)]);
  for (let i = 0; i < 10; i++) spots.push([r.range(-77, -67), 0, r.range(-200, 80)]);
  for (let i = 0; i < 14; i++) spots.push([r.range(64, 200), 0, r.range(20, 70)]);
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  spots.forEach(([x, , z], i) => {
    const w = r.range(2.5, 7);
    m.compose(p.set(x, baseHeight(x, z) + 0.03, z), q.setFromAxisAngle(up, r.range(0, Math.PI)), s.set(w, 1, w * r.range(0.5, 1)));
    mesh.setMatrixAt(i, m);
  });
  mesh.name = 'puddles';
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}
