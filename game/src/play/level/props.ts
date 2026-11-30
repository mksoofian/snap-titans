/**
 * Level props: ruined blocks and the far skyline (one merged mesh with a facade texture and a few lit windows), the
 * rail yard (rails and ballast merged, sleepers instanced, a storage tank, a signal gantry), street furniture (lamp
 * posts and work-lamp masts instanced, jersey barriers instanced, a parked army truck, a water tower, far tower
 * cranes), rubble piles and bent girders (instanced), and the six wagons (one merged mesh each, they move).
 * Everything static is merged; nothing tall stands inside the build site circle (R2): every placement goes through
 * `clear(x, z, r)`.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash01, Rng } from '../../core/rng';
import type { LevelSolid } from '../types';
import { TEEN } from '../cast';
import { BOX_COLS, ContainerYard, containerMaterial, containerShip, dk, gantryCrane, inPort, quay, roadPaint, tug, warehouse } from './harbour';
import { baseHeight, CANYON, QUAY_X, QUAY_Z1, RING_OUT } from './terrain';
import { buildCanyonSet, canyonRock, dumpTruck } from './canyon';

// ------------------------------------------------------------------------------------------------- merger
const _col = new THREE.Color();
export class Merger {
  private geos: THREE.BufferGeometry[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  get count(): number { return this.geos.length; }
  add(geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, yaw = 0, rx = 0, rz = 0, shade = 1): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (geo.index) geo.dispose();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const n = g.attributes.position.count, c = new Float32Array(n * 3);
    _col.setHex(color).multiplyScalar(shade);
    for (let i = 0; i < n; i++) { c[i * 3] = _col.r; c[i * 3 + 1] = _col.g; c[i * 3 + 2] = _col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.e.set(rx, yaw, rz, 'YXZ');
    this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e), this.s.set(1, 1, 1));
    g.applyMatrix4(this.m);
    this.geos.push(g);
  }
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, yaw = 0, rx = 0, rz = 0): void {
    this.add(new THREE.BoxGeometry(sx, sy, sz), color, x, y, z, yaw, rx, rz);
  }
  cyl(x: number, y: number, z: number, rTop: number, rBot: number, h: number, color: number, seg = 10, yaw = 0, rx = 0, rz = 0, open = false): void {
    this.add(new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open), color, x, y, z, yaw, rx, rz);
  }
  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.geos, false)!;
    for (const x of this.geos) x.dispose();
    this.geos = [];
    g.computeBoundingSphere();
    return g;
  }
}

/** a facade box: u/v scaled so one texture cell is 4 m wide and 3.5 m tall; roofs map to blank wall */
function facadeBox(sx: number, sy: number, sz: number, offU: number, offV: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k; let u = uv.getX(i), v = uv.getY(i);
    if (f === 2 || f === 3) { u = 0.003; v = 0.003; } else {
      const w = f < 2 ? sz : sx;
      u = offU + (u * w) / 4 / 8; v = offV + (v * sy) / 3.5 / 8;
    }
    uv.setXY(i, u, v);
  }
  return g;
}

function facadeTextures(): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const N = 512, C = N / 8;
  const cv = document.createElement('canvas'), ev = document.createElement('canvas');
  cv.width = cv.height = ev.width = ev.height = N;
  const g = cv.getContext('2d')!, e = ev.getContext('2d')!;
  g.fillStyle = '#7a7b7c'; g.fillRect(0, 0, N, N);
  e.fillStyle = '#000'; e.fillRect(0, 0, N, N);
  const r = new Rng('facade');
  for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${r.chance(0.5) ? '30,30,32' : '150,150,150'},${r.range(0.03, 0.1)})`; g.fillRect(r.range(0, N), r.range(0, N), r.range(4, 60), r.range(10, 90)); }
  for (let cy = 0; cy < 8; cy++) for (let cx = 0; cx < 8; cx++) {
    const x = cx * C, y = cy * C;
    // floor band
    g.fillStyle = 'rgba(40,40,42,0.35)'; g.fillRect(x, y + C - 6, C, 5);
    const k = hash01(cx * 31 + cy * 7, 91);
    const wx = x + C * 0.22, wy = y + C * 0.2, ww = C * 0.56, wh = C * 0.52;
    if (k < 0.022) { // lit (pale, cold-warm white; never orange)
      g.fillStyle = '#3a3a36'; g.fillRect(wx, wy, ww, wh);
      e.fillStyle = k < 0.01 ? '#a9b2c0' : '#bdb8a2'; e.fillRect(wx, wy, ww, wh);
      e.fillStyle = 'rgba(0,0,0,0.5)'; e.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
    } else if (k < 0.3) { // blown out
      g.fillStyle = '#0b0b0c'; g.fillRect(wx - 3, wy - 4, ww + 6, wh + 9);
      g.fillStyle = 'rgba(15,15,16,0.6)'; g.fillRect(wx - 6, wy - 9, ww + 12, 6);
    } else {
      g.fillStyle = '#16191e'; g.fillRect(wx, wy, ww, wh);
      g.fillStyle = 'rgba(120,135,160,0.18)'; g.fillRect(wx + 2, wy + 2, ww * 0.4, wh * 0.3);
      g.fillStyle = '#2a2b2d'; g.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
    }
  }
  // soot streaks down from openings
  for (let i = 0; i < 60; i++) { const x = r.range(0, N), y = r.range(0, N); const gr = g.createLinearGradient(x, y, x, y + 70); gr.addColorStop(0, 'rgba(10,10,10,0.35)'); gr.addColorStop(1, 'rgba(10,10,10,0)'); g.fillStyle = gr; g.fillRect(x, y, r.range(6, 20), 70); }
  g.fillStyle = '#6e6f70'; g.fillRect(0, 0, 3, 3); // the roof texel
  const map = new THREE.CanvasTexture(cv), emissive = new THREE.CanvasTexture(ev);
  for (const t of [map, emissive]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
  return { map, emissive };
}

/** daytime facades (teen cast): clean pale walls, blue glass with a sky gradient and white frames; nothing emissive */
function dayFacadeTexture(): THREE.CanvasTexture {
  const N = 512, C = N / 8;
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#e4e0d8'; g.fillRect(0, 0, N, N);
  const r = new Rng('facade-day');
  for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${r.chance(0.5) ? '120,118,112' : '255,255,255'},${r.range(0.02, 0.06)})`; g.fillRect(r.range(0, N), r.range(0, N), r.range(4, 60), r.range(10, 90)); }
  for (let cy = 0; cy < 8; cy++) for (let cx = 0; cx < 8; cx++) {
    const x = cx * C, y = cy * C;
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(x, y + C - 7, C, 6); // floor band
    const k = hash01(cx * 31 + cy * 7, 92);
    const wx = x + C * 0.16, wy = y + C * 0.2, ww = C * 0.68, wh = C * 0.5;
    if (k < 0.08) continue; // blank wall panel
    g.fillStyle = '#f6f6f2'; g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
    const gr = g.createLinearGradient(wx, wy, wx, wy + wh);
    gr.addColorStop(0, '#9cc4e6'); gr.addColorStop(1, '#4f7fae');
    g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.moveTo(wx + ww * 0.15, wy + wh); g.lineTo(wx + ww * 0.45, wy); g.lineTo(wx + ww * 0.6, wy); g.lineTo(wx + ww * 0.3, wy + wh); g.fill();
    g.fillStyle = '#f6f6f2'; g.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
  }
  g.fillStyle = '#8e9296'; g.fillRect(0, 0, 3, 3); // the roof texel
  const map = new THREE.CanvasTexture(cv);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}
const DAY_WALLS = [0xf2ece0, 0xd9e6ee, 0xf0d9c6, 0xd8ead8, 0xece6f2, 0xf4e8c8];

// ------------------------------------------------------------------------------------------------- placement rules
export interface PlaceRules {
  /** site circle (R2) */
  siteR: number;
}
function inYard(x: number, z: number, pad = 0): boolean { return x > 8 - pad && x < 240 + pad && z > 10 - pad && z < 82 + pad; }
function onRoad(x: number, z: number, pad = 0): boolean {
  return (Math.abs(x) < 14 + pad && z < -40) || (z > -96 - pad && z < -66 + pad) || (x > -84 - pad && x < -60 + pad && z < 95);
}
function inStart(x: number, z: number, pad = 0): boolean { return Math.abs(x) < 52 + pad && z > -215 - pad && z < -128 + pad; }

// ------------------------------------------------------------------------------------------------- props
export interface Props {
  statics: THREE.Mesh[];
  /** lamp posts (instanced) and their glowing heads (one instanced mesh of glows; the first `lampCount` are lamps) */
  poles: THREE.InstancedMesh;
  glows: THREE.InstancedMesh;
  lampCount: number;
  lampBase: { x: number; y: number; z: number; s: number }[];
  /** pale work lamps that get a real spot light: [x, y, z, aimX, aimZ] */
  workLights: [number, number, number, number, number][];
  searchBases: [number, number, number][];
  solids: LevelSolid[];
  wagonMeshes: THREE.Mesh[];
  wagonSpots: { x: number; z: number; yaw: number }[];
  instanced: THREE.InstancedMesh[];
}

const STEEL = TEEN ? 0x8a939c : 0x4a4f57, DARK = TEEN ? 0x3a3d42 : 0x2a2d32, CONC = TEEN ? 0xa8a8a2 : 0x6a6a68, OLIVE = 0x4a5038, RUST = 0x4b3530;

export function buildProps(rules: PlaceRules): Props {
  const R = rules.siteR;
  const clear = (x: number, z: number, r: number): boolean => Math.hypot(x, z) > R + r + 1.5 && Math.max(Math.abs(x), Math.abs(z)) > RING_OUT + r + 1;
  const solids: LevelSolid[] = [];
  const statics: THREE.Mesh[] = [];
  const instanced: THREE.InstancedMesh[] = [];
  const rng = new Rng('props');
  const gy = (x: number, z: number): number => baseHeight(x, z);

  // ---------------------------------------------------------------- buildings (near ruins + far skyline)
  const bm = new Merger();
  // daytime (teen cast): the same placements and the same rng draws (so every solid is where it was), re-dressed:
  // harbour-side blocks become container stacks or warehouses, the rest clean town buildings; nothing in the sea
  const sm = new Merger();
  const near = new ContainerYard(), far = new ContainerYard();
  // round 6 canyon: every block becomes a layered rock butte in the same footprint (near: rm, shadows; far: fm, none)
  const rm = new Merger(), fm = new Merger();
  let ruinN = 0;
  const dayRuin = (cx: number, cz: number, w: number, d: number, h: number, yaw: number, farB: boolean, offU: number, offV: number): void => {
    const id = ruinN++;
    if (CANYON) { canyonRock(farB ? fm : rm, cx, cz, w, d, h, yaw, farB, id); return; }
    if (gy(cx, cz) < -2 || (cx > QUAY_X - 6 && cz < QUAY_Z1 + 20)) return; // sea or quay edge
    if (!farB && inPort(cx, cz)) {
      if (hash01(id, 331) < 0.42) warehouse(sm, cx, cz, w - 1, d - 1, Math.min(14, 7 + h * 0.3), yaw, id);
      else near.stack(cx, cz, w, d, yaw, cx > 196 ? 3 : 4, id);
      return;
    }
    const y0 = Math.min(gy(cx - w / 2, cz - d / 2), gy(cx + w / 2, cz + d / 2), gy(cx, cz)) - 2.5;
    const H = (farB ? h * 0.55 : Math.min(h, 16)) + 2.5; // a harbour town, not a downtown: the skyline stays low
    const col = DAY_WALLS[Math.floor(hash01(id, 332) * DAY_WALLS.length)];
    bm.add(facadeBox(w, H, d, offU, offV), col, cx, y0 + H / 2, cz, yaw);
    if (farB) return;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const loc = (lx: number, lz: number): [number, number] => [cx + lx * c + lz * s, cz - lx * s + lz * c];
    if (hash01(id, 333) < 0.6) { // a set-back upper block
      const sw = w * 0.55, sd = d * 0.6, sh = 3.5 * (1 + Math.floor(hash01(id, 334) * 3));
      const [x, z] = loc((hash01(id, 335) - 0.5) * (w - sw), (hash01(id, 336) - 0.5) * (d - sd));
      bm.add(facadeBox(sw, sh, sd, offU, offV), col, x, y0 + H + sh / 2, z, yaw);
    }
    // roof kit: parapet cap, plant boxes, a water tank
    sm.box(cx, y0 + H + 0.15, cz, w + 0.3, 0.3, d + 0.3, 0xb9bcbf, yaw);
    const [ax, az] = loc(w * 0.25, -d * 0.2); sm.box(ax, y0 + H + 0.9, az, 2.4, 1.2, 1.8, 0xc9cdd1, yaw);
    if (hash01(id, 337) < 0.4) { const [tx, tz] = loc(-w * 0.28, d * 0.22); sm.cyl(tx, y0 + H + 1.4, tz, 1.1, 1.1, 2.2, 0x6f9bc4, 10); }
  };
  const ruin = (cx: number, cz: number, w: number, d: number, h: number, yaw: number, far: boolean): void => {
    const y0 = Math.min(gy(cx - w / 2, cz - d / 2), gy(cx + w / 2, cz + d / 2), gy(cx, cz)) - 2.5;
    const tint = 0.75 + rng.range(0, 0.35);
    const col = far ? 0x5a6070 : rng.pick([0x77736d, 0x6d6f73, 0x7b766c, 0x686a6c]);
    const H = h + 2.5;
    const add = TEEN ? (): void => { /* daytime: draws only (geometry from dayRuin) */ }
      : (g: THREE.BufferGeometry, x: number, y: number, z: number, ry = yaw, rx = 0, rz = 0): void => bm.add(g, col, x, y, z, ry, rx, rz, tint);
    const offU = rng.int(0, 7) / 8, offV = rng.int(0, 7) / 8;
    if (TEEN) dayRuin(cx, cz, w, d, h, yaw, far, offU, offV);
    add(facadeBox(w, H, d, offU, offV), cx, y0 + H / 2, cz);
    if (!far) {
      // broken top: stepped remains on one side, exposed floor slabs, a leaning wall piece
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const loc = (lx: number, lz: number): [number, number] => [cx + lx * c + lz * s, cz - lx * s + lz * c];
      const steps = rng.int(1, 3);
      for (let i = 0; i < steps; i++) {
        const sw = w * rng.range(0.25, 0.55), sd = d * rng.range(0.3, 0.8), sh = rng.range(2.5, 7);
        const [x, z] = loc(rng.range(-0.5, 0.5) * (w - sw), rng.range(-0.5, 0.5) * (d - sd));
        add(facadeBox(sw, sh, sd, offU, offV), x, y0 + H + sh / 2, z);
      }
      if (rng.chance(0.6)) {
        const [x, z] = loc(w / 2 + 1.2, rng.range(-d / 3, d / 3));
        add(new THREE.BoxGeometry(3, 0.35, rng.range(4, d * 0.8)), x, y0 + H - rng.range(3, 8), z, yaw, 0, rng.range(-0.35, 0.15));
      }
      if (rng.chance(0.4)) {
        const [x, z] = loc(rng.range(-w / 3, w / 3), d / 2 + 0.4);
        add(facadeBox(rng.range(3, 6), rng.range(4, 9), 0.5, offU, offV), x, y0 + H + 2, z, yaw, rng.range(-0.25, 0.25), rng.range(-0.3, 0.3));
      }
    }
  };
  // near ruins on a jittered block grid
  for (let gx = -250; gx <= 250; gx += 30) for (let gz = -250; gz <= 250; gz += 30) {
    const x = gx + rng.range(-7, 7), z = gz + rng.range(-7, 7);
    if (Math.max(Math.abs(x), Math.abs(z)) < RING_OUT + 28 || inYard(x, z, 14) || onRoad(x, z, 14) || inStart(x, z, 16)) continue;
    if (z > 95 && Math.abs(x) < 120 && rng.chance(0.55)) continue; // the slope is mostly open rubble
    if (rng.chance(0.25)) continue;
    const w = rng.range(12, 24), d = rng.range(10, 20), far = Math.hypot(x, z) > 235;
    const h = z > 95 ? rng.range(4, 12) : rng.range(8, 24);
    ruin(x, z, w, d, h, rng.range(-0.15, 0.15) + (rng.chance(0.3) ? Math.PI / 2 : 0), far);
    if (Math.hypot(x, z) < 215) solids.push({ x, z, r: Math.max(w, d) * 0.55, h, kind: 'building', active: true });
  }
  // skyline ring
  for (let i = 0; i < 150; i++) {
    const a = (i / 150) * Math.PI * 2 + rng.range(-0.02, 0.02), r = rng.range(320, 640);
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    const h = rng.range(26, 70) * (rng.chance(0.15) ? 1.7 : 1);
    ruin(x, z, rng.range(18, 40), rng.range(18, 34), h, a + rng.range(-0.2, 0.2), true);
  }
  const fac = TEEN ? null : facadeTextures();
  const bmat = fac ? new THREE.MeshStandardMaterial({ vertexColors: true, map: fac.map, emissiveMap: fac.emissive, emissive: new THREE.Color(0.75, 0.73, 0.68), roughness: 0.92, metalness: 0 })
    : new THREE.MeshStandardMaterial({ vertexColors: true, map: dayFacadeTexture(), roughness: 0.8, metalness: 0 });
  if (bm.count > 0) {
    const bmesh = new THREE.Mesh(bm.build(), bmat);
    bmesh.name = 'ruins';
    bmesh.castShadow = true; bmesh.receiveShadow = true;
    statics.push(bmesh);
  }

  // ---------------------------------------------------------------- rail yard + street furniture (one merged mesh)
  const TRACKS = [28, 37, 46, 55, 64], RX0 = 64, RX1 = 210;
  for (const tz of TRACKS) {
    sm.box((RX0 + RX1) / 2, 0.05, tz, RX1 - RX0, 0.12, 3.6, TEEN ? 0x77716a : 0x2c2b29);
    for (const o of [-0.72, 0.72]) sm.box((RX0 + RX1) / 2, 0.3, tz + o, RX1 - RX0, 0.16, 0.12, TEEN ? 0xa9aeb5 : 0x6d7077);
    // buffer stop at the west end (the trench cut the line)
    sm.box(RX0 - 0.6, 0.7, tz, 0.6, 1.2, 2.8, TEEN ? 0xc8392e : 0x5b4f3c); sm.box(RX0 - 0.1, 0.9, tz - 1, 0.3, 0.3, 0.3, 0xa8a8a0); sm.box(RX0 - 0.1, 0.9, tz + 1, 0.3, 0.3, 0.3, 0xa8a8a0);
  }
  // storage tank with ladder and pipes
  const TK = { x: 122, z: 76 };
  sm.cyl(TK.x, 4.5, TK.z, 6, 6, 9, TEEN ? 0xeceae4 : 0x8a8f94, 24);
  sm.cyl(TK.x, 9.4, TK.z, 0.8, 6.1, 0.9, TEEN ? 0xd6d6d2 : 0x7c8186, 24);
  for (let i = 0; i < 3; i++) sm.cyl(TK.x, 1.5 + i * 3, TK.z, 6.06, 6.06, TEEN ? 0.7 : 0.18, TEEN ? 0x3a6fb0 : 0x5a5e63, 24);
  sm.box(TK.x + 6.1, 4.5, TK.z, 0.1, 9, 0.7, DARK);
  sm.cyl(TK.x - 3, 0.6, TK.z - 9, 0.35, 0.35, 12, 0x5d6168, 8, 0, Math.PI / 2);
  sm.box(TK.x, 0.15, TK.z, 14, 0.3, 14, TEEN ? 0x9a9a94 : 0x3a3a38);
  solids.push({ x: TK.x, z: TK.z, r: 6.4, h: 9.9, kind: 'tank', active: true });
  // signal gantry over the tracks
  const GX = 150;
  for (const pz of [21, 71]) { sm.box(GX, 4.5, pz, 0.6, 9, 0.6, STEEL); sm.box(GX, 0.2, pz, 1.6, 0.4, 1.6, CONC); solids.push({ x: GX, z: pz, r: 1.1, h: 9, kind: 'gantry', active: true }); }
  sm.box(GX, 8.8, 46, 0.8, 0.8, 50.6, STEEL); sm.box(GX, 8.1, 46, 0.3, 0.3, 50.6, STEEL);
  for (const tz of TRACKS) { sm.box(GX - 0.45, 7.6, tz, 0.5, 1.6, 0.7, 0x1a1b1d); }
  // army truck (olive, parked by the south road)
  const truck = (x: number, z: number, yaw: number): void => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, col: number): void => sm.box(x + lx * c + lz * s, gy(x, z) + ly, z - lx * s + lz * c, sx, sy, sz, col, yaw);
    at(0, 1.1, 0, 2.5, 0.5, 8, DARK);
    at(0, 2.0, 2.6, 2.5, 1.9, 2.2, OLIVE); at(0, 2.5, 3.75, 2.3, 0.9, 0.08, 0x1d2228);
    at(0, 2.4, -1.2, 2.5, 2.2, 5.4, 0x434832); at(0, 3.55, -1.2, 2.6, 0.12, 5.5, 0x3a3e2c);
    for (const lz of [2.6, -0.6, -2.4]) for (const lx of [-1.15, 1.15]) {
      sm.cyl(x + lx * c + lz * s, gy(x, z) + 0.55, z - lx * s + lz * c, 0.55, 0.55, 0.45, 0x16171a, 12, yaw, 0, Math.PI / 2);
    }
    solids.push({ x, z, r: 4.3, h: 3.6, kind: 'truck', active: true });
  };
  // daytime: a port truck with a 20 ft container in the same footprint (same solid)
  const portTruck = (x: number, z: number, yaw: number, cab: number, box: number): void => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, col: number): void => sm.box(x + lx * c + lz * s, gy(x, z) + ly, z - lx * s + lz * c, sx, sy, sz, col, yaw);
    at(0, 1.0, 0, 2.4, 0.4, 8, DARK);
    at(0, 2.1, 2.9, 2.5, 2.4, 2.0, cab); at(0, 2.6, 3.92, 2.2, 1.0, 0.06, 0x2b3d52); at(0, 3.45, 2.7, 2.5, 0.3, 1.6, dk(cab, 0.7));
    near.add(x - 1.0 * s, gy(x, z) + 1.25, z - 1.0 * c, yaw + Math.PI / 2, false, box);
    for (const lz of [2.6, -0.6, -2.4]) for (const lx of [-1.15, 1.15]) {
      sm.cyl(x + lx * c + lz * s, gy(x, z) + 0.55, z - lx * s + lz * c, 0.55, 0.55, 0.45, 0x1e1f22, 12, yaw, 0, Math.PI / 2);
    }
    solids.push({ x, z, r: 4.3, h: 3.6, kind: 'truck', active: true });
  };
  if (CANYON) { dumpTruck(sm, solids, 19, -112, 0.12, 0x3a6fb0); dumpTruck(sm, solids, -40, -101, Math.PI / 2 + 0.2, 0xc8392e); }
  else if (TEEN) { portTruck(19, -112, 0.12, 0x3a6fb0, 0xb8433a); portTruck(-40, -101, Math.PI / 2 + 0.2, 0xd9a93a, 0x3f8f6a); }
  else {
    truck(19, -112, 0.12);
    truck(-40, -101, Math.PI / 2 + 0.2);
  }
  // water tower west of the quarter
  const WT = { x: -112, z: 44 }, wy = gy(WT.x, WT.z);
  for (const [lx, lz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) sm.box(WT.x + lx, wy + 8, WT.z + lz, 0.5, 16, 0.5, STEEL, 0, lz * 0.03, -lx * 0.03);
  for (const h of [5, 10]) { sm.box(WT.x, wy + h, WT.z - 3, 6.5, 0.25, 0.25, STEEL); sm.box(WT.x, wy + h, WT.z + 3, 6.5, 0.25, 0.25, STEEL); sm.box(WT.x - 3, wy + h, WT.z, 0.25, 0.25, 6.5, STEEL); sm.box(WT.x + 3, wy + h, WT.z, 0.25, 0.25, 6.5, STEEL); }
  sm.cyl(WT.x, wy + 19, WT.z, 5, 5, 6, CANYON ? 0xd2553c : TEEN ? 0x7fb0d8 : 0x737a80, 20); sm.cyl(WT.x, wy + 23, WT.z, 0.3, 5.3, 2.4, TEEN ? 0xeeeeea : 0x5d6268, 20);
  solids.push({ x: WT.x, z: WT.z, r: 5, h: 24, kind: 'tower', active: true });
  // far tower cranes
  const crane = (x: number, z: number, yaw: number, h: number): [number, number, number] => {
    const y = gy(x, z) - 1;
    const CR = TEEN ? 0xe3b23c : 0x6f6a55;
    sm.box(x, y + h / 2, z, 2.2, h, 2.2, CR);
    for (let k = 4; k < h; k += 4) sm.box(x, y + k, z, 2.4, 0.2, 2.4, TEEN ? 0xb88c2a : 0x4f4c40);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    sm.box(x + 18 * s, y + h + 1, z + 18 * c, 1.6, 1.6, 48, CR, yaw);
    sm.box(x - 9 * s, y + h + 0.5, z - 9 * c, 1.6, 2.2, 10, TEEN ? 0x8a8f96 : 0x55524a, yaw);
    sm.box(x, y + h + 4, z, 1, 6, 1, CR);
    sm.box(x + 30 * s, y + h - 6, z + 30 * c, 0.15, 13, 0.15, 0x2a2a2a);
    return [x, y + h + 7.2, z];
  };
  // round 6: no harbour tower cranes on the canyon rim
  const craneTops: [number, number, number][] = CANYON ? [] : [crane(TEEN ? -170 : 250, 310, 2.4, 62), crane(-330, 260, 0.9, 70), crane(200, -360, -1.2, 58)];
  // searchlight housings (none in daylight)
  const searchBases: [number, number, number][] = TEEN ? [] : [[-140, gy(-140, 150) + 1.5, 150], [190, gy(190, -40) + 1.5, -40]];
  for (const b of searchBases) { sm.cyl(b[0], b[1] - 0.8, b[2], 1.4, 1.6, 1.6, DARK, 14); sm.cyl(b[0], b[1] + 0.3, b[2], 1.1, 1.1, 1.2, 0x8b9096, 14); }
  let canyonSet: ReturnType<typeof buildCanyonSet> | null = null;
  if (CANYON) canyonSet = buildCanyonSet({ sm, rm, solids, clear, busy: (x, z, pad) => inYard(x, z, pad) || onRoad(x, z, pad) || inStart(x, z, pad) });
  else if (TEEN) {
    // the harbour: quay wall, ship-to-shore cranes, a berthed container ship, a tug, ships out at sea, quay rows
    quay(sm, -620, QUAY_Z1 + 6);
    // cranes stand in the yard's band (no blocks there), clear of the converted blocks north and south
    [[14, 0xc8392e], [47, 0x3a6fb0], [80, 0xc8392e]].forEach(([z, c]) => gantryCrane(sm, z, c));
    containerShip(sm, far, QUAY_X + 19, 40, 0, 176, 30, 1);
    tug(sm, QUAY_X + 44, -66, 0.5);
    containerShip(sm, far, 560, -320, -0.35, 150, 26, 2, 0x2f6a5a);
    containerShip(sm, far, 900, 260, 1.1, 190, 30, 3, 0x6a2236);
    for (const z of [30.5, 63.5]) near.stack(219, z, 10, 13, 0, 3, 900 + z, 0); // between the crane legs
  }
  // a sandbag + barrier checkpoint at the start of the south road
  for (let i = 0; i < 9; i++) sm.box(-16 + (i % 3) * 1.1, 0.35 + Math.floor(i / 3) * 0.32, -150 + (i % 2) * 0.2, 1.05, 0.32, 0.6, 0x5e5a4a);
  const smat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: TEEN ? 0.62 : 0.7, metalness: TEEN ? 0.12 : 0.25 });
  const smesh = new THREE.Mesh(sm.build(), smat);
  smesh.name = 'yard-street';
  smesh.castShadow = true; smesh.receiveShadow = true;
  statics.push(smesh);

  // ---------------------------------------------------------------- sleepers (instanced)
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const perTrack = Math.floor((RX1 - RX0) / 0.95);
  const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.16, 2.6), new THREE.MeshStandardMaterial({ color: TEEN ? 0x7a6550 : 0x3b3430, roughness: 0.95 }), perTrack * TRACKS.length);
  let si = 0;
  for (const tz of TRACKS) for (let k = 0; k < perTrack; k++) {
    const x = RX0 + 0.5 + k * 0.95;
    M.compose(P.set(x, 0.16, tz + (hash01(si, 5) - 0.5) * 0.1), Q.setFromAxisAngle(UP, (hash01(si, 6) - 0.5) * 0.06), S.set(1, 1, 1));
    sleepers.setMatrixAt(si++, M);
  }
  sleepers.name = 'sleepers'; sleepers.receiveShadow = true;
  instanced.push(sleepers);

  // ---------------------------------------------------------------- lamp posts, masts and glows (instanced)
  const lampBase: Props['lampBase'] = [];
  const workLights: Props['workLights'] = [];
  const lamp = (x: number, z: number, s: number): void => { if (!clear(x, z, 1)) return; lampBase.push({ x, y: gy(x, z), z, s }); solids.push({ x, z, r: 0.5, h: 8 * s, kind: 'lamp', active: true }); };
  for (let z = -60; z >= -205; z -= 24) { lamp(-11.5, z, 1); lamp(11.5, z - 12, 1); }
  for (let x = -200; x <= 200; x += 32) { if (Math.abs(x) > 16) { lamp(x, -68, 1); lamp(x + 16, -94, 1); } }
  for (let z = -50; z <= 80; z += 30) lamp(-61.5, z, 1);
  for (let x = 72; x <= 200; x += 36) { lamp(x, 18, 1.4); lamp(x + 18, 74, 1.4); }
  // work-lamp masts at the four ring corners (outside the site circle), each lights the deck
  const mc = RING_OUT + 3;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { lamp(sx * mc, sz * mc, 2); if (!TEEN) workLights.push([sx * mc, 16, sz * mc, sx * 8, sz * 8]); }
  const poleGeo = (() => {
    const m = new Merger();
    const PC = TEEN ? 0x9aa1a8 : 0x5a5f66;
    m.cyl(0, 4, 0, 0.09, 0.14, 8, PC, 8);
    m.box(0, 7.9, 0.7, 0.1, 0.1, 1.5, PC);
    m.box(0, 7.8, 1.4, 0.38, 0.14, 0.7, TEEN ? 0x5d636a : 0x2f3236);
    m.box(0, 0.3, 0, 0.45, 0.6, 0.45, TEEN ? 0x8d9399 : 0x55585c);
    return m.build();
  })();
  const pmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 });
  const poles = new THREE.InstancedMesh(poleGeo, pmat, lampBase.length);
  poles.name = 'lamp-posts'; poles.castShadow = true;
  // glows: lamp heads first, then signals, aviation lights, gantry lamps
  const extra: { p: [number, number, number]; c: number; s: number }[] = [];
  for (const tz of TRACKS) extra.push({ p: [GX - 0.75, 7.95, tz], c: hash01(tz, 3) < 0.6 ? 0xff2a24 : 0x3cff8a, s: 0.32 });
  for (const t of craneTops) extra.push({ p: t, c: 0xff2020, s: 1.6 });
  extra.push({ p: [WT.x, wy + 24.5, WT.z], c: 0xff2020, s: 0.6 });
  const glowGeo = new THREE.SphereGeometry(0.5, 10, 6);
  const glows = new THREE.InstancedMesh(glowGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true }), lampBase.length + extra.length);
  glows.name = 'glows';
  const C = new THREE.Color();
  lampBase.forEach((l, i) => {
    M.compose(P.set(l.x, l.y, l.z), Q.setFromAxisAngle(UP, Math.atan2(-l.x, -l.z)), S.set(l.s, l.s, l.s));
    poles.setMatrixAt(i, M);
    if (TEEN) C.setRGB(0.78, 0.8, 0.82); else C.setRGB(2.1, 2.2, 2.35); // daytime: the lamps are off
    glows.setColorAt(i, C);
  });
  extra.forEach((e, k) => {
    M.compose(P.set(e.p[0], e.p[1], e.p[2]), Q.identity(), S.set(e.s, e.s, e.s));
    glows.setMatrixAt(lampBase.length + k, M);
    C.setHex(e.c).multiplyScalar(4); glows.setColorAt(lampBase.length + k, C);
  });

  // ---------------------------------------------------------------- jersey barriers (instanced)
  const BC = TEEN ? 0xdcdcd6 : 0x9a9a94;
  const bgeo = (() => { const m = new Merger(); m.box(0, 0.25, 0, 0.6, 0.5, 3, BC); m.box(0, 0.62, 0, 0.32, 0.25, 3, BC); m.box(0, 0.25, 0, 0.62, 0.12, 3.02, TEEN ? 0xc8392e : 0xb7a744); return m.build(); })();
  const bspots: [number, number, number][] = [];
  for (let i = 0; i < 10; i++) bspots.push([-15, -60 - i * 3.2, 0.02 * i]);
  for (let i = 0; i < 10; i++) bspots.push([15, -62 - i * 3.2, -0.03 * i]);
  for (let i = 0; i < 8; i++) bspots.push([RING_OUT + 6, -20 + i * 3.4, (hash01(i, 8) - 0.5) * 0.4]);
  for (let i = 0; i < 8; i++) bspots.push([-RING_OUT - 6, 10 + i * 3.4, (hash01(i, 9) - 0.5) * 0.4]);
  for (let i = 0; i < 9; i++) bspots.push([-30 + i * 3.3, -RING_OUT - 7, Math.PI / 2 + (hash01(i, 10) - 0.5) * 0.3]);
  for (let i = 0; i < 6; i++) bspots.push([20 + i * 3.4, RING_OUT + 7, Math.PI / 2 + (hash01(i, 11) - 0.5) * 0.5]);
  // integrator 28 Nov: the checkpoint gate is open (only the two end blocks), so the start road to the deck is clear
  for (const i of [0, 5]) bspots.push([-8 + i * 3.2, -128, Math.PI / 2]);
  const okB = bspots.filter(([x, z]) => clear(x, z, 1.6));
  const barriers = new THREE.InstancedMesh(bgeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), okB.length);
  okB.forEach(([x, z, yaw], i) => {
    M.compose(P.set(x, gy(x, z), z), Q.setFromAxisAngle(UP, yaw), S.set(1, 1, 1));
    barriers.setMatrixAt(i, M);
    solids.push({ x, z, r: 1.6, h: 0.8, kind: 'barrier', active: true });
  });
  barriers.name = 'barriers'; barriers.castShadow = true; barriers.receiveShadow = true;
  instanced.push(barriers);

  // ---------------------------------------------------------------- rubble piles (instanced, jittered rock)
  const rockGeo = (() => {
    const g = new THREE.IcosahedronGeometry(1, TEEN ? 0 : 1); // daytime: flat low-poly chunks (stylised, a quarter of the triangles)
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = 0.7 + 0.5 * hash01(Math.round(x * 100) * 7 + Math.round(y * 100) * 131 + Math.round(z * 100) * 911, 12);
      p.setXYZ(i, x * k, y * k, z * k);
    }
    g.computeVertexNormals();
    return g;
  })();
  const rocks: { x: number; z: number; s: number; sy: number; yaw: number; c: number }[] = [];
  const rr = new Rng('rubble');
  const pile = (cx: number, cz: number, n: number, spread: number, big: number): void => {
    for (let i = 0; i < n; i++) {
      const a = rr.range(0, Math.PI * 2), d = Math.sqrt(rr.next()) * spread;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, s = big * rr.range(0.25, 1) * (1 - 0.5 * d / spread);
      if (!clear(x, z, s)) continue;
      rocks.push({ x, z, s, sy: rr.range(0.35, 0.8), yaw: rr.range(0, 6.28), c: rr.pick(CANYON ? [0xc98a5c, 0xb8704a, 0xd9a272, 0xa9603e] : TEEN ? [0xb2aa9a, 0x9d9585, 0xc4baa6, 0x8f8778] : [0x77726a, 0x66625c, 0x847e74, 0x58554f]) });
    }
  };
  for (let i = 0; i < 26; i++) pile(rr.range(-180, 180), rr.range(100, 200), 9, 7, 2.6);          // the slope
  for (let i = 0; i < 18; i++) { const a = rr.range(0, 6.28), d = rr.range(RING_OUT + 14, 150); const x = Math.cos(a) * d, z = Math.sin(a) * d; if (!inYard(x, z, 2) && !onRoad(x, z, 2) && !inStart(x, z)) pile(x, z, 7, 5, 1.8); }
  pile(-24, RING_OUT + 18, 10, 6, 2.2); pile(30, -RING_OUT - 16, 8, 5, 1.6); pile(RING_OUT + 16, -30, 8, 5, 1.8); pile(-RING_OUT - 18, -28, 9, 6, 2);
  pile(214, 46, 12, 9, 2.4); pile(-95, -40, 10, 6, 2.2); pile(-100, -140, 10, 7, 2.4); pile(70, -140, 10, 7, 2.4);
  const rubble = new THREE.InstancedMesh(rockGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), rocks.length);
  rocks.forEach((r, i) => {
    M.compose(P.set(r.x, gy(r.x, r.z) - r.s * 0.15, r.z), Q.setFromAxisAngle(UP, r.yaw), S.set(r.s, r.s * r.sy, r.s * rr.range(0.7, 1.2)));
    rubble.setMatrixAt(i, M); rubble.setColorAt(i, C.setHex(r.c));
  });
  rubble.name = 'rubble'; rubble.castShadow = true; rubble.receiveShadow = true;
  instanced.push(rubble);

  // ---------------------------------------------------------------- bent girders (instanced)
  const girderGeo = (() => {
    const m = new Merger();
    const beam = (len: number, x: number, rz: number): void => {
      const cx = x + Math.cos(rz) * len / 2, cy = Math.sin(rz) * len / 2;
      const G1 = TEEN ? 0xc0473a : 0x585c62, G2 = TEEN ? 0xa63d33 : 0x50545a; // daytime: red-painted steel
      m.add(new THREE.BoxGeometry(len, 0.08, 0.5), G1, cx, cy + 0.3, 0, 0, 0, rz);
      m.add(new THREE.BoxGeometry(len, 0.08, 0.5), G1, cx, cy - 0.3, 0, 0, 0, rz);
      m.add(new THREE.BoxGeometry(len, 0.6, 0.06), G2, cx, cy, 0, 0, 0, rz);
    };
    beam(5, 0, 0); beam(4, 5, 0.6);
    return m.build();
  })();
  const gspots: [number, number, number, number][] = [];
  const gr = new Rng('girders');
  for (let i = 0; i < 46; i++) {
    const x = gr.range(-200, 200), z = gr.range(-200, 200);
    if (!clear(x, z, 6) || inYard(x, z) || onRoad(x, z, 2) || inStart(x, z)) continue;
    gspots.push([x, z, gr.range(0, 6.28), gr.range(-0.6, 0.6)]);
  }
  const girders = new THREE.InstancedMesh(girderGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.5 }), gspots.length);
  const E = new THREE.Euler();
  gspots.forEach(([x, z, yaw, tilt], i) => {
    M.compose(P.set(x, gy(x, z) + 0.2, z), Q.setFromEuler(E.set(tilt * 0.4, yaw, tilt, 'YXZ')), S.set(1, 1, 1));
    girders.setMatrixAt(i, M);
  });
  girders.name = 'girders'; girders.castShadow = true;
  instanced.push(girders);

  // ---------------------------------------------------------------- wagons
  const wagonSpots = [{ x: 76, z: 46, yaw: Math.PI / 2 }, { x: 92, z: 46, yaw: Math.PI / 2 }, { x: 70, z: 37, yaw: Math.PI / 2 },
    { x: 88, z: 55, yaw: Math.PI / 2 }, { x: 106, z: 37, yaw: Math.PI / 2 }, { x: 80, z: 64, yaw: Math.PI / 2 }];
  const wmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.3 });
  const wagonMeshes = wagonSpots.map((_, i) => {
    const m = new Merger(), kind = i % 3;
    const body = (TEEN ? [0xb8433a, 0x2f8f9a, 0x3a6fb0, 0xd9a93a, 0x3f8f6a, 0x8a96a3] : [0x4a3a36, 0x3d4447, 0x4d4a3c, 0x433836, 0x3a4040, 0x4b4638])[i];
    const rib = TEEN ? dk(body, 0.78) : 0x2a2b2d;
    m.box(0, 1.15, 0, 2.9, 0.3, 13.6, DARK);
    for (const z of [-4.6, 4.6]) { m.box(0, 0.62, z, 2.4, 0.5, 2.6, 0x1f2124); for (const zz of [-0.85, 0.85]) for (const x of [-0.78, 0.78]) m.cyl(x, 0.46, z + zz, 0.46, 0.46, 0.14, 0x17181a, 12, 0, 0, Math.PI / 2); }
    m.box(0, 1.15, 7.0, 0.4, 0.3, 0.6, 0x222326); m.box(0, 1.15, -7.0, 0.4, 0.3, 0.6, 0x222326);
    if (kind === 0) { // boxcar
      m.box(0, 2.95, 0, 3.0, 3.3, 13.2, body); m.box(0, 4.68, 0, 3.15, 0.18, 13.4, TEEN ? 0xd8d8d4 : 0x2f3134);
      for (let k = -5; k <= 5; k++) m.box(1.52, 2.95, k * 1.2, 0.05, 3.2, 0.1, rib);
      m.box(1.53, 2.7, 1.2, 0.06, 2.8, 2.6, TEEN ? dk(body, 0.6) : 0x333536); m.box(-1.53, 2.7, -1.2, 0.06, 2.8, 2.6, TEEN ? dk(body, 0.6) : 0x333536);
    } else if (kind === 1) { // hopper
      m.box(0, 2.5, 0, 3.0, 2.4, 12.6, body); m.box(0, 3.75, 0, 3.05, 0.12, 12.7, TEEN ? rib : 0x2b2c2e);
      for (const z of [-3.5, 0, 3.5]) m.box(0, 1.0, z, 1.6, 0.9, 1.6, body, 0, 0.4);
      m.box(0, 3.35, 0, 2.6, 0.6, 12, TEEN ? 0xc2ab84 : 0x2e2c29);
    } else { // flat with a container
      m.box(0, 1.42, 0, 3.0, 0.25, 13.4, 0x2b2d30);
      const box = TEEN ? BOX_COLS[(i * 3 + 1) % BOX_COLS.length] : i === 2 ? 0x3c4a52 : 0x52503c;
      m.box(0, 2.85, -0.6, 2.5, 2.6, 12.1, box);
      for (let k = -5; k <= 5; k++) m.box(1.26, 2.85, -0.6 + k * 1.1, 0.04, 2.5, 0.12, TEEN ? dk(box, 0.78) : 0x2a2b2d);
    }
    if (TEEN && kind === 2) m.box(-1.26, 2.85, -0.6, 0.04, 2.5, 12.0, rib);
    const mesh = new THREE.Mesh(m.build(), wmat);
    mesh.name = `wagon${i}`;
    mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  });

  if (canyonSet) {
    const rmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, flatShading: true });
    const rmesh = new THREE.Mesh(rm.build(), rmat);
    rmesh.name = 'canyon-rocks'; rmesh.castShadow = true; rmesh.receiveShadow = true;
    const fmesh = new THREE.Mesh(fm.build(), rmat);
    fmesh.name = 'canyon-mesas'; fmesh.receiveShadow = true; // far: no shadow pass
    statics.push(rmesh, fmesh, ...canyonSet.statics);
    instanced.push(...canyonSet.instanced);
  } else if (TEEN) {
    // one instanced mesh for every container (yard, quay, ships, trucks): one draw call (+ its shadow pass)
    near.merge(far);
    instanced.push(near.build('containers', true, containerMaterial()));
    statics.push(roadPaint());
  }
  return { statics, poles, glows, lampCount: lampBase.length, lampBase, workLights, searchBases, solids, wagonMeshes, wagonSpots, instanced };
}
