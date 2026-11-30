/**
 * Round 6: the Sunny Canyon stage (TEEN only, `?stage=canyon`; the harbour and the military cast never build anything
 * from here). A red-rock quarry canyon in bright daylight on the SAME footprint as the harbour: the deck, the trench
 * ring, the rail yard, the wagons, the roads and every steering solid of the harbour stay where they are (the town
 * blocks become layered rock buttes in the same footprints, the far skyline becomes mesas on the plateau). New here:
 * a rock arch (landmark, north-east), a plank bridge between two rock pillars (west), a quarry conveyor with a crusher
 * house and an ore heap, excavators, dump trucks, an oasis pond with palms under a waterfall (east corner, outside the
 * arena clamp), cacti, scrub and boulders (instanced), tyre tracks on the dirt roads and the open sand.
 * Static pieces go into the caller's Mergers (one draw call each); new obstacles push solids like props.ts does, and
 * keep clear of the build site and the monster spawn spots. Deterministic: only hash01 / Rng.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash01, Rng } from '../../core/rng';
import type { LevelSolid } from '../types';
import type { Merger } from './props';
import { waterNormals } from './harbour';
import { baseHeight, POND, RING_OUT, riverDist, ROCK, ROCK_CAP, strataColor } from './terrain';

// ------------------------------------------------------------------------------------------------- look
/** the canyon's sun: south-east, about 38 degrees up (higher than the harbour's: shorter shadows on the sand) */
export const CANYON_SUN = new THREE.Vector3(0.55, 0.62, -0.56).normalize();
/** warm pale haze at the horizon: fog and the sky's horizon colour, so the far mesas melt into it */
export const CANYON_HAZE = 0xe6d6c2;
/** light and grade (same fields as the harbour's DAY in level/index.ts) */
export const CANYON_DAY = { exposure: 0.88, fogNear: 280, fogFar: 1500, hemiSky: 0xcfe0f6, hemiGround: 0xbf9470, hemi: 1.0, sun: 0xffe9cc, sunI: 3.1, env: 0.5 };
export const CANYON_SKY = { sun: CANYON_SUN, zen: 0x2a6fd0, mid: 0x67a6e6, hor: CANYON_HAZE, cloud: 0.6 };
/** the environment map's floor colour (warm sand bounce into shadow sides) */
export const CANYON_ENV_FLOOR = 0xa88462;

const YEL = 0xf0b42c, YEL_DK = 0xc98f1c, DARK = 0x34373c, GLASS = 0x2b3d52, WOOD = 0xa8743f, WOOD2 = 0x8f6232;
const ORE = 0xc9b49a;

/** the monster spawn spots (game/index.ts SPAWNS): nothing new and solid within 18 m of them */
const SPAWNS: [number, number][] = [[105, 95], [-120, 75], [135, -35], [-135, -40], [55, 140], [-50, -130], [125, 40], [-95, 125]];
export const spawnClear = (x: number, z: number, r: number): boolean => SPAWNS.every(([sx, sz]) => Math.hypot(x - sx, z - sz) > 18 + r);

// ------------------------------------------------------------------------------------------------- rock pieces
/** an irregular prism (origin at the base centre): a low-poly cylinder with jittered rim, scaled to rx x rz */
function rockPrism(rx: number, rz: number, h: number, seg: number, taper: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(taper, 1, h, seg, 1, false);
  // drop the bottom cap (always buried or sitting on the layer below): a quarter fewer triangles
  const bottom = g.groups[2];
  if (bottom && g.index) { g.setIndex(Array.from(g.index.array).slice(0, bottom.start)); g.clearGroups(); }
  const p = g.attributes.position as THREE.BufferAttribute;
  const step = (Math.PI * 2) / seg;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    if (Math.abs(x) < 1e-4 && Math.abs(z) < 1e-4) continue;
    const a = Math.atan2(z, x);
    const idx = Math.round(((a + Math.PI * 2) % (Math.PI * 2)) / step) % seg;
    const k = 0.8 + 0.34 * hash01(idx + seed * 31, 501);
    p.setX(i, x * k * rx); p.setZ(i, z * k * rz);
  }
  g.translate(0, h / 2, 0);
  return g;
}

/** a layered rock butte in a w x d footprint (a near town block or a far skyline block of the harbour, same spot) */
export function canyonRock(m: Merger, cx: number, cz: number, w: number, d: number, h: number, yaw: number, far: boolean, id: number): void {
  if (Math.hypot(cx - POND.x, cz - POND.z) < POND.r + Math.max(w, d) * 0.5 + 6) return; // the oasis stays open
  const y0 = Math.min(baseHeight(cx - w / 2, cz - d / 2), baseHeight(cx + w / 2, cz + d / 2), baseHeight(cx, cz)) - 2;
  const H = far ? h * 0.42 + 6 : Math.min(h, 16) * 0.75 + 4;
  let rx = w * (far ? 0.95 : 0.5), rz = d * (far ? 0.95 : 0.5);
  const layers = far ? 2 + Math.floor(hash01(id, 503) * 3) : 2 + Math.floor(hash01(id, 503) * 2);
  let y = y0;
  for (let i = 0; i < layers; i++) {
    const lh = ((H + 2) / layers) * (0.8 + 0.4 * hash01(id * 7 + i, 502));
    const taper = 0.84 + 0.1 * hash01(id * 5 + i, 504);
    m.add(rockPrism(rx, rz, lh, 7, taper, id * 13 + i), strataColor(y + lh * 0.5 + 2), cx, y, cz, yaw + i * 0.45);
    y += lh; rx *= taper * 0.97; rz *= taper * 0.97;
  }
  m.add(rockPrism(rx * 0.98, rz * 0.98, 0.9, 7, 0.94, id * 13 + 9), ROCK_CAP, cx, y - 0.05, cz, yaw + layers * 0.45);
  // now and then a hoodoo spire on top (near buttes only)
  if (!far && hash01(id, 505) < 0.35) {
    const sr = Math.min(rx, rz) * 0.35, sh = 3 + 4 * hash01(id, 506);
    m.add(rockPrism(sr, sr, sh, 6, 0.7, id * 13 + 11), strataColor(y + sh * 0.5 + 2), cx + rx * 0.3, y, cz - rz * 0.2, yaw);
    m.add(rockPrism(sr * 1.3, sr * 1.3, 1, 6, 0.9, id * 13 + 12), ROCK_CAP, cx + rx * 0.3, y + sh - 0.1, cz - rz * 0.2, yaw);
  }
}

/** a stack of rock layers (pillar / arch leg) standing at (x, z) up to `top` (world y) */
function pillar(m: Merger, x: number, z: number, rx: number, rz: number, top: number, seed: number): void {
  let y = baseHeight(x, z) - 2, k = 0;
  while (y < top - 0.5 && k < 12) {
    const lh = Math.min(top - y, 4 + 2.5 * hash01(seed * 17 + k, 511));
    m.add(rockPrism(rx, rz, lh, 7, 0.95, seed * 29 + k), strataColor(y + lh * 0.5 + 2), x, y, z, k * 0.6);
    y += lh; rx *= 0.97; rz *= 0.97; k++;
  }
  m.add(rockPrism(rx, rz, 0.9, 7, 0.92, seed * 29 + 20), ROCK_CAP, x, y - 0.05, z, k * 0.6);
}

/** a beam (box of thickness t) between two points */
function beam(m: Merger, a: [number, number, number], b: [number, number, number], t: number, color: number, t2 = t): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const g = new THREE.BoxGeometry(t, len, t2);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len)));
  m.add(g, color, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}

// ------------------------------------------------------------------------------------------------- landmarks
/** the rock arch: two layered legs and a chunky curved span, local x along `yaw` */
function rockArch(m: Merger, solids: LevelSolid[], cx: number, cz: number, span: number, height: number, yaw: number): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number): [number, number] => [cx + lx * c, cz - lx * s];
  const [lx0, lz0] = at(-span / 2), [lx1, lz1] = at(span / 2);
  const g0 = baseHeight(lx0, lz0), g1 = baseHeight(lx1, lz1);
  const legTop = Math.max(g0, g1) + height * 0.42, top = Math.max(g0, g1) + height;
  pillar(m, lx0, lz0, 8, 7, legTop + 2, 71);
  pillar(m, lx1, lz1, 8, 7, legTop + 2, 72);
  const N = 12;
  let prev: [number, number] = [-span / 2, legTop];
  for (let i = 1; i <= N; i++) {
    const th = Math.PI - (Math.PI * i) / N;
    const p: [number, number] = [Math.cos(th) * span / 2, legTop + Math.sin(th) * (top - legTop)];
    const mx = (prev[0] + p[0]) / 2, my = (prev[1] + p[1]) / 2;
    const len = Math.hypot(p[0] - prev[0], p[1] - prev[1]) + 2.2;
    const thick = 7 - 2.2 * Math.sin((Math.PI * i) / N) + 1.2 * hash01(i, 512);
    const [wx, wz] = at(mx);
    m.add(new THREE.BoxGeometry(len, thick, 9 - 1.5 * hash01(i, 513)), strataColor(my + 2), wx, my, wz, yaw, 0, Math.atan2(p[1] - prev[1], p[0] - prev[0]));
    prev = p;
  }
  // a cap of pale rock on the crown
  const [kx, kz] = at(0);
  m.add(new THREE.BoxGeometry(span * 0.3, 1.2, 8.2), ROCK_CAP, kx, top + 2.4, kz, yaw);
  solids.push({ x: lx0, z: lz0, r: 8, h: top - g0, kind: 'building', active: true }, { x: lx1, z: lz1, r: 8, h: top - g1, kind: 'building', active: true });
}

/** two rock pillars with a sagging plank bridge between them (along z at x) */
function plankBridge(m: Merger, solids: LevelSolid[], x: number, z0: number, z1: number, height: number): void {
  const top = Math.max(baseHeight(x, z0), baseHeight(x, z1)) + height;
  pillar(m, x, z0, 8, 7, top, 81);
  pillar(m, x, z1, 8, 7, top, 82);
  const a = z0 + 5, b = z1 - 5, N = 30;
  const yAt = (t: number): number => top + 0.5 - 3.2 * Math.sin(Math.PI * t);
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N, z = a + (b - a) * t;
    m.box(x, yAt(t), z, 3.4, 0.25, ((b - a) / N) * 0.82, i % 2 ? WOOD : WOOD2, 0, Math.atan2(yAt(t + 0.5 / N) - yAt(t - 0.5 / N), (b - a) / N) * -1);
  }
  // rope rails and hangers
  const R = 0xe8d6a8;
  for (const sx of [-1.8, 1.8]) {
    for (let i = 0; i < N; i += 2) {
      const t0 = i / N, t1 = Math.min(1, (i + 2) / N);
      beam(m, [x + sx, yAt(t0) + 1.3, a + (b - a) * t0], [x + sx, yAt(t1) + 1.3, a + (b - a) * t1], 0.14, R);
      m.box(x + sx, yAt(t0) + 0.65, a + (b - a) * t0, 0.06, 1.3, 0.06, R);
    }
    for (const z of [a, b]) m.cyl(x + sx, top + 1.2, z, 0.22, 0.26, 2.6, WOOD2, 6);
  }
  solids.push({ x, z: z0, r: 8, h: top - baseHeight(x, z0), kind: 'building', active: true }, { x, z: z1, r: 8, h: top - baseHeight(x, z1), kind: 'building', active: true });
}

/** a quarry conveyor from a crusher house up to an ore heap */
function conveyor(m: Merger, solids: LevelSolid[], x0: number, z0: number, x1: number, z1: number, rise: number, inArena: (x: number, z: number) => boolean): void {
  const y0 = baseHeight(x0, z0) + 8.5, y1 = baseHeight(x1, z1) + rise;
  const dx = x1 - x0, dz = z1 - z0, hl = Math.hypot(dx, dz), len = Math.hypot(hl, y1 - y0);
  const yaw = Math.atan2(dx, dz), pitch = -Math.atan2(y1 - y0, hl);
  const mid = (k: number): [number, number, number] => [x0 + dx * k, y0 + (y1 - y0) * k, z0 + dz * k];
  const [mx, my, mz] = mid(0.5);
  m.box(mx, my, mz, 2.8, 0.5, len, YEL, yaw, pitch);              // frame
  m.box(mx, my + 0.35, mz, 2.0, 0.2, len, DARK, yaw, pitch);       // belt
  m.box(mx, my + 1.3, mz, 3.4, 0.15, len, 0xd8d4cc, yaw, pitch);   // dust cover
  const n = Math.floor(hl / 7);
  const px = Math.cos(yaw) * 1.3, pz = -Math.sin(yaw) * 1.3;
  for (let i = 1; i < n; i++) {
    const [lx, ly, lz] = mid(i / n), gy = baseHeight(lx, lz);
    for (const sgn of [-1, 1]) beam(m, [lx + px * sgn * 1.4, gy, lz + pz * sgn * 1.4], [lx + px * sgn, ly - 0.3, lz + pz * sgn], 0.35, YEL_DK);
    m.box(lx, (gy + ly) / 2, lz, 0.25, 0.25, 0.25, YEL_DK);
    if (inArena(lx, lz)) solids.push({ x: lx, z: lz, r: 1.6, h: ly - gy, kind: 'gantry', active: true });
  }
  // crusher house with a hopper on the roof
  const g0 = baseHeight(x0, z0) - 0.5;
  m.box(x0, g0 + 4, z0, 9, 8, 9, 0xe9e2d4, yaw);
  m.box(x0, g0 + 7.4, z0, 9.1, 1.2, 9.1, 0xc8392e, yaw);
  m.box(x0, g0 + 8.3, z0, 9.6, 0.5, 9.6, 0x6f7d8c, yaw);
  m.cyl(x0, g0 + 10.5, z0, 3.4, 1.2, 4, YEL, 8);
  m.box(x0 + Math.sin(yaw) * 4.6, g0 + 2.4, z0 + Math.cos(yaw) * 4.6, 4, 4.8, 0.2, 0x8d959e, yaw);
  solids.push({ x: x0, z: z0, r: 6.5, h: 9, kind: 'building', active: true });
  // the ore heap under the far end
  const g1 = baseHeight(x1, z1) - 0.4;
  m.cyl(x1 + Math.sin(yaw) * 3, g1 + 4, z1 + Math.cos(yaw) * 3, 0.6, 10, 8, ORE, 9);
  if (inArena(x1, z1)) solids.push({ x: x1, z: z1, r: 9, h: 8, kind: 'building', active: true });
}

/** a big yellow excavator; scale k (1 = about 14 m long with the boom out) */
export function excavator(m: Merger, x: number, z: number, yaw: number, k: number, armUp = 0): void {
  const c = Math.cos(yaw), s = Math.sin(yaw), y = baseHeight(x, z);
  const W = (lx: number, ly: number, lz: number): [number, number, number] => [x + (lx * c + lz * s) * k, y + ly * k, z + (-lx * s + lz * c) * k];
  const box = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, col: number, rx = 0): void => {
    const [wx, wy, wz] = W(lx, ly, lz); m.box(wx, wy, wz, sx * k, sy * k, sz * k, col, yaw, rx);
  };
  for (const tx of [-1.7, 1.7]) { box(tx, 0.65, 0, 1.3, 1.3, 6.2, DARK); box(tx, 0.65, 0, 1.36, 0.5, 6.3, 0x4a4d52); }
  box(0, 1.5, 0, 2.4, 0.6, 2.4, DARK);
  box(0, 2.6, -0.6, 4.2, 1.8, 4.6, YEL);
  box(0, 2.9, -2.9, 4.2, 1.4, 0.8, YEL_DK);
  box(-1.15, 4.4, 0.9, 1.7, 1.9, 1.9, YEL);
  box(-1.15, 4.6, 1.86, 1.5, 1.1, 0.06, GLASS);
  box(-2.01, 4.6, 0.9, 0.06, 1.1, 1.5, GLASS);
  box(0.9, 3.7, -1.8, 0.4, 1.4, 0.4, DARK);
  // boom, stick, bucket
  const b0 = W(0.7, 3.4, 1.4), b1 = W(0.7, 7.6 + armUp, 6.4), b2 = W(0.7, 3.0 + armUp * 1.5, 10.2);
  beam(m, b0, b1, 0.9 * k, YEL, 1.1 * k); beam(m, b1, b2, 0.7 * k, YEL, 0.9 * k);
  beam(m, W(0.7, 3.0, 1.9), W(0.7, 6.0 + armUp * 0.8, 4.8), 0.35 * k, 0xc8ccd2);
  const [bx, by, bz] = b2;
  m.box(bx, by - 0.6 * k, bz, 1.8 * k, 1.3 * k, 1.4 * k, 0x5d636a, yaw, 0.5);
}

/** a dump truck (same footprint and solid as the harbour's port truck) */
export function dumpTruck(m: Merger, solids: LevelSolid[], x: number, z: number, yaw: number, body: number): void {
  const c = Math.cos(yaw), s = Math.sin(yaw), gy = baseHeight(x, z);
  const at = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, col: number, rx = 0): void => m.box(x + lx * c + lz * s, gy + ly, z - lx * s + lz * c, sx, sy, sz, col, yaw, rx);
  at(0, 1.1, 0, 2.4, 0.4, 8, DARK);
  at(0, 2.3, 2.9, 2.6, 2.4, 2.0, body); at(0, 2.8, 3.92, 2.2, 1.0, 0.06, GLASS); at(0, 3.6, 2.9, 2.7, 0.25, 2.1, 0xeeeeea);
  at(0, 2.7, -1.2, 2.9, 1.9, 5.4, YEL, -0.08); at(0, 3.75, -1.2, 2.5, 0.5, 5.0, ORE, -0.08);
  for (const lz of [2.6, -0.6, -2.6]) for (const lx of [-1.25, 1.25]) {
    m.cyl(x + lx * c + lz * s, gy + 0.75, z - lx * s + lz * c, 0.75, 0.75, 0.6, 0x1e1f22, 10, yaw, 0, Math.PI / 2);
  }
  solids.push({ x, z, r: 4.3, h: 3.6, kind: 'truck', active: true });
}

/** a palm tree (oasis), merged */
function palm(m: Merger, x: number, z: number, h: number, seed: number): void {
  const lean = (hash01(seed, 521) - 0.5) * 0.5, dir = hash01(seed, 522) * 6.28;
  let px = x, pz = z, py = baseHeight(x, z) - 0.3;
  const segs = 5;
  for (let i = 0; i < segs; i++) {
    const t = (i + 1) / segs, len = h / segs;
    const nx = x + Math.cos(dir) * lean * h * t * t, nz = z + Math.sin(dir) * lean * h * t * t, ny = py + len;
    beam(m, [px, py, pz], [nx, ny, nz], 0.62 - 0.05 * i, i % 2 ? 0x9a7048 : 0x8a6240);
    px = nx; pz = nz; py = ny;
  }
  for (let f = 0; f < 7; f++) {
    const a = (f / 7) * Math.PI * 2 + seed;
    const ex = px + Math.cos(a) * 4.2, ez = pz + Math.sin(a) * 4.2;
    beam(m, [px, py + 0.2, pz], [ex, py - 1.6, ez], 0.18, f % 2 ? 0x3f9a45 : 0x5ab04e, 1.1);
  }
}

// ------------------------------------------------------------------------------------------------- instanced dressing
function coloured(parts: [THREE.BufferGeometry, number][]): THREE.BufferGeometry {
  const C = new THREE.Color();
  const geos = parts.map(([g0, col]) => {
    const g = g0.index ? g0.toNonIndexed() : g0;
    if (g0.index) g0.dispose();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    C.setHex(col);
    const n = g.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { c[i * 3] = C.r; c[i * 3 + 1] = C.g; c[i * 3 + 2] = C.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  });
  const g = mergeGeometries(geos, false)!;
  for (const x of geos) x.dispose();
  return g;
}
function cactusGeometry(): THREE.BufferGeometry {
  const G = 0x4f9a4c, G2 = 0x5fae58;
  const t = new THREE.CylinderGeometry(0.42, 0.55, 5, 7, 1, true); t.translate(0, 2.5, 0);
  const top = new THREE.CylinderGeometry(0.05, 0.42, 0.5, 7, 1, true); top.translate(0, 5.25, 0);
  const a1 = new THREE.CylinderGeometry(0.3, 0.3, 1.1, 5, 1, true); a1.rotateZ(Math.PI / 2); a1.translate(0.8, 2.2, 0);
  const a2 = new THREE.CylinderGeometry(0.16, 0.3, 2.0, 5, 1, true); a2.translate(1.3, 3.1, 0);
  const b1 = new THREE.CylinderGeometry(0.26, 0.26, 0.9, 5, 1, true); b1.rotateZ(Math.PI / 2); b1.translate(-0.7, 3.0, 0);
  const b2 = new THREE.CylinderGeometry(0.12, 0.26, 1.5, 5, 1, true); b2.translate(-1.1, 3.65, 0);
  return coloured([[t, G], [top, 0xf2c94a], [a1, G2], [a2, G2], [b1, G], [b2, G]]);
}
function lumpGeometry(seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 0);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.72 + 0.45 * hash01(Math.round(x * 100) * 7 + Math.round(y * 100) * 131 + Math.round(z * 100) * 911, seed);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------------------------------------- tyre tracks
/** pairs of darker wheel ruts on the dirt roads and in loops over the open sand (one merged mesh, no shadows cast) */
function tyreTracks(free: (x: number, z: number) => boolean): THREE.Mesh {
  const pos: number[] = [];
  const W = 0.55;
  const strip = (pts: [number, number][]): void => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      if (!free(x0, z0) || !free(x1, z1)) continue;
      const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * W / 2, nz = (dx / l) * W / 2;
      const y0 = baseHeight(x0, z0) + 0.05, y1 = baseHeight(x1, z1) + 0.05;
      pos.push(x0 - nx, y0, z0 - nz, x0 + nx, y0, z0 + nz, x1 - nx, y1, z1 - nz, x1 - nx, y1, z1 - nz, x0 + nx, y0, z0 + nz, x1 + nx, y1, z1 + nz);
    }
  };
  const pair = (path: (t: number) => [number, number], n: number, gauge = 2.3): void => {
    const L: [number, number][] = [], R: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, [x, z] = path(t), [xa, za] = path(Math.min(1, t + 0.5 / n)), [xb, zb] = path(Math.max(0, t - 0.5 / n));
      const dx = xa - xb, dz = za - zb, l = Math.hypot(dx, dz) || 1, ox = (-dz / l) * gauge / 2, oz = (dx / l) * gauge / 2;
      L.push([x - ox, z - oz]); R.push([x + ox, z + oz]);
    }
    strip(L); strip(R);
  };
  const r = new Rng('tyre-tracks');
  // the roads: south (x 0), east-west (z -81), west (x -72); two lanes each, a little wavy
  for (const off of [-3.2, 3.2]) {
    pair((t) => [off + Math.sin(t * 19) * 0.5, -238 + t * 180], 90);
    pair((t) => [-238 + t * 476, -81 + off + Math.sin(t * 31) * 0.5], 220);
    pair((t) => [-72 + off + Math.sin(t * 23) * 0.5, -238 + t * 326], 150);
  }
  // loops and swerves over the open sand (haul trucks)
  for (let k = 0; k < 14; k++) {
    const cx = r.range(-190, 190), cz = r.range(-190, 90), rad = r.range(14, 34), a0 = r.range(0, 6.28), sweep = r.range(1.6, 3.6) * (r.chance(0.5) ? 1 : -1);
    pair((t) => [cx + Math.cos(a0 + sweep * t) * rad, cz + Math.sin(a0 + sweep * t) * rad * r.range(0.999, 1)], 40);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x8f6a48, roughness: 1, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  mesh.name = 'tyre-tracks';
  mesh.receiveShadow = true;
  mesh.renderOrder = 1; // after the ground; no depth write, so the ink outline never traces the ruts
  return mesh;
}

// ------------------------------------------------------------------------------------------------- the set
export interface CanyonSetArgs {
  /** machinery / wood / steel merger (props.ts `sm`, casts shadows) */ sm: Merger;
  /** near rock merger (casts shadows) */ rm: Merger;
  solids: LevelSolid[];
  /** props.ts placement rule: outside the build site circle and the trench ring */ clear: (x: number, z: number, r: number) => boolean;
  /** props.ts: on a road / in the rail yard / at the start (keep dressing off them) */ busy: (x: number, z: number, pad: number) => boolean;
}
export function buildCanyonSet(o: CanyonSetArgs): { instanced: THREE.InstancedMesh[]; statics: THREE.Mesh[] } {
  const { sm, rm, solids, clear, busy } = o;
  const inArena = (x: number, z: number): boolean => Math.max(Math.abs(x), Math.abs(z)) < 214;
  // landmarks
  rockArch(rm, solids, 128, 168, 48, 36, 0.12);
  plankBridge(rm, solids, -186, -12, 46, 26);
  conveyor(sm, solids, 168, 96, 204, 136, 22, inArena);
  // excavators: one on the north quarry face, one in the south-west corner, one parked by the west road
  excavator(sm, -40, 226, Math.PI + 0.3, 1.5, 1.5);
  excavator(sm, -212, -170, 0.9, 1.3, 0);
  excavator(sm, -100, -60, 2.2, 1.0, 0.8);
  solids.push({ x: -100, z: -60, r: 5, h: 5, kind: 'truck', active: true });
  // ore heaps by the rail yard (loading) and a gravel pile at the crusher
  for (const [x, z, r, h] of [[138, 88, 7, 6], [196, 20, 6, 5], [-150, -175, 8, 6]] as const) {
    if (!spawnClear(x, z, r)) continue;
    sm.cyl(x, baseHeight(x, z) + h / 2 - 0.4, z, 0.5, r, h, ORE, 9);
    if (inArena(x, z)) solids.push({ x, z, r: r * 0.85, h, kind: 'building', active: true });
  }
  // the oasis: palms round the pond (outside the arena clamp: no solids)
  [[208, -30, 11], [210, -52, 9], [232, -24, 12], [216, -18, 8.5], [236, -56, 10]].forEach(([x, z, h], i) => palm(sm, x, z, h, i + 1));

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), E = new THREE.Euler(), C = new THREE.Color();
  const r = new Rng('canyon-dressing');
  const okSpot = (x: number, z: number, rad: number): boolean => clear(x, z, rad) && !busy(x, z, rad + 1) && riverDist(x, z) > 4;

  // cacti (instanced, no shadow casting: thin)
  const cacti: [number, number, number, number][] = [];
  for (let i = 0; i < 400 && cacti.length < 110; i++) {
    const x = r.range(-235, 235), z = r.range(-235, 235);
    if (!okSpot(x, z, 1.5) || baseHeight(x, z) > 30) continue;
    cacti.push([x, z, r.range(0.6, 1.35), r.range(0, 6.28)]);
  }
  const cactus = new THREE.InstancedMesh(cactusGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), cacti.length);
  cacti.forEach(([x, z, k, yaw], i) => { M.compose(P.set(x, baseHeight(x, z) - 0.2, z), Q.setFromEuler(E.set(0, yaw, 0)), S.set(k, k, k)); cactus.setMatrixAt(i, M); });
  cactus.name = 'cacti'; cactus.receiveShadow = true; cactus.computeBoundingSphere();

  // boulders (instanced; the big ones are solids and keep off the spawn spots)
  const bould: [number, number, number, number][] = [];
  for (let i = 0; i < 500 && bould.length < 150; i++) {
    const x = r.range(-240, 240), z = r.range(-240, 240), s = r.chance(0.18) ? r.range(2.6, 4.6) : r.range(0.5, 2.2);
    if (!okSpot(x, z, s)) continue;
    if (s > 2.4 && (!spawnClear(x, z, s) || !inArena(x, z))) continue;
    bould.push([x, z, s, r.range(0, 6.28)]);
    if (s > 2.4) solids.push({ x, z, r: s * 0.95, h: s * 1.2, kind: 'building', active: true });
  }
  // riverbed pebbles (small, pale)
  for (let i = 0; i < 600 && bould.length < 220; i++) {
    const x = r.range(40, 225), z = r.range(-260, -30);
    if (riverDist(x, z) > 3.5 || !clear(x, z, 1) || busy(x, z, 0.5)) continue;
    bould.push([x, z, r.range(0.3, 0.8), r.range(0, 6.28)]);
  }
  const boulders = new THREE.InstancedMesh(lumpGeometry(531), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), bould.length);
  bould.forEach(([x, z, s, yaw], i) => {
    M.compose(P.set(x, baseHeight(x, z) - s * 0.2, z), Q.setFromEuler(E.set(r.range(-0.3, 0.3), yaw, 0)), S.set(s, s * r.range(0.55, 0.85), s * r.range(0.75, 1.2)));
    boulders.setMatrixAt(i, M);
    boulders.setColorAt(i, C.setHex(s < 0.9 && riverDist(x, z) < 4 ? 0xd9cbb0 : ROCK[Math.floor(hash01(i, 532) * ROCK.length)]));
  });
  boulders.name = 'boulders'; boulders.castShadow = true; boulders.receiveShadow = true; boulders.computeBoundingSphere();

  // scrub (instanced, flat lumps, no shadow casting)
  const scrubs: [number, number, number][] = [];
  for (let i = 0; i < 600 && scrubs.length < 200; i++) {
    const x = r.range(-240, 240), z = r.range(-240, 240);
    if (!okSpot(x, z, 1)) continue;
    scrubs.push([x, z, r.range(0.5, 1.3)]);
  }
  const scrub = new THREE.InstancedMesh(lumpGeometry(533), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), scrubs.length);
  const SCRUB = [0x8d9c4a, 0x9fae58, 0xb3a85e, 0x7a9046];
  scrubs.forEach(([x, z, s], i) => {
    M.compose(P.set(x, baseHeight(x, z) + s * 0.1, z), Q.setFromEuler(E.set(0, hash01(i, 534) * 6.28, 0)), S.set(s * 1.3, s * 0.7, s * 1.1));
    scrub.setMatrixAt(i, M); scrub.setColorAt(i, C.setHex(SCRUB[i % SCRUB.length]));
  });
  scrub.name = 'scrub'; scrub.receiveShadow = true; scrub.computeBoundingSphere();

  const tracks = tyreTracks((x, z) => Math.max(Math.abs(x), Math.abs(z)) > RING_OUT + 2 && riverDist(x, z) > 3 && Math.hypot(x - POND.x, z - POND.z) > POND.r + 2);
  return { instanced: [cactus, boulders, scrub], statics: [tracks] };
}

// ------------------------------------------------------------------------------------------------- water
export interface CanyonWater { group: THREE.Group; update(t: number): void }
/** the oasis pond, the waterfall ribbon down the east cliff (it follows the ground mesh's vertices) and the foam */
export function buildCanyonWater(): CanyonWater {
  const group = new THREE.Group();
  group.name = 'canyon-water';
  // pond
  const nm = waterNormals();
  nm.repeat.set(5, 5);
  const pond = new THREE.Mesh(new THREE.CircleGeometry(POND.r + 1.6, 40).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x2aa3c4, roughness: 0.12, metalness: 0, normalMap: nm, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 1.1 }));
  pond.position.set(POND.x, POND.y, POND.z);
  pond.name = 'pond'; pond.receiveShadow = true;
  // waterfall: a ribbon on the ground grid line z = POND.z from the pond's edge up over the cliff onto the bench
  const xs = [232, 236, 240, 248, 256, 266, 278.5], w = [6.2, 5.8, 5.2, 4.4, 3.6, 2.8, 2.2];
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let v = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i], y = Math.max(POND.y + 0.05, baseHeight(x, POND.z) + 0.45);
    if (i > 0) { const px = xs[i - 1], py = Math.max(POND.y + 0.05, baseHeight(px, POND.z) + 0.45); v += Math.hypot(x - px, y - py) / 8; }
    pos.push(x - 0.4, y, POND.z - w[i], x - 0.4, y, POND.z + w[i]);
    uv.push(0, v, 1, v);
    if (i > 0) { const b = (i - 1) * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  fg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  fg.setIndex(idx);
  fg.computeVertexNormals();
  const ftex = (() => {
    const W = 64, H = 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#7fd0ea'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 70; i++) {
      const x = hash01(i, 541) * W, y = hash01(i, 542) * H, l = 20 + 60 * hash01(i, 543);
      g.fillStyle = `rgba(255,255,255,${0.35 + 0.5 * hash01(i, 544)})`;
      g.fillRect(x, y, 2 + 3 * hash01(i, 545), l); g.fillRect(x, y - H, 2 + 3 * hash01(i, 545), l);
    }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const fall = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ map: ftex, color: 0xdff4ff, transparent: true, opacity: 0.94, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  fall.name = 'waterfall';
  // foam where it lands
  const foamTex = (() => {
    const N = 128, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const g = cv.getContext('2d')!;
    for (let i = 0; i < 40; i++) {
      const a = hash01(i, 551) * 6.28, d = hash01(i, 552) * N * 0.32, rr = 6 + 12 * hash01(i, 553);
      g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.arc(N / 2 + Math.cos(a) * d, N / 2 + Math.sin(a) * d, rr, 0, 6.29); g.fill();
    }
    return new THREE.CanvasTexture(cv);
  })();
  const foam = new THREE.Mesh(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: foamTex, transparent: true, depthWrite: false, opacity: 0.9 }));
  foam.position.set(232, POND.y + 0.06, POND.z);
  foam.name = 'foam';
  group.add(pond, fall, foam);
  for (const o of [pond, fall]) { o.matrixAutoUpdate = false; o.updateMatrix(); }
  return {
    group,
    update(t) {
      ftex.offset.y = (t * 0.9) % 1;
      nm.offset.set((t * 0.02) % 1, (t * 0.013) % 1);
      foam.rotation.y = t * 0.15;
      const k = 1 + 0.06 * Math.sin(t * 3.1);
      foam.scale.set(k, 1, k);
    },
  };
}
