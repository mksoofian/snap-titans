/**
 * The daytime harbour (teen cast only; the military cast never imports anything from here at run time): the bright
 * sea (one plane, scrolling normal map), shipping containers (one instanced mesh for all of them), ship-to-shore
 * gantry cranes, container ships, the quay wall with bollards and fenders, warehouses and painted road lines. Everything static goes into the caller's Merger (one draw call); nothing here adds
 * a steering solid, and nothing stands inside the arena where a machine drives (the arena clamp is |x|, |z| < 202).
 * Deterministic: only hash01.
 */
import * as THREE from 'three';
import { hash01 } from '../../core/rng';
import type { Merger } from './props';
import { baseHeight, QUAY_X, QUAY_Z1, RING_OUT, SEA_Y } from './terrain';

/** container paint: slightly muted so the five machines stay the brightest things on screen; no Ember orange */
export const BOX_COLS = [0xb8433a, 0x3a6fb0, 0xd9a93a, 0x3f8f6a, 0xd8dcdf, 0x2f8f9a, 0x8a96a3, 0x9c3b52, 0x4a5fa0];
export const dk = (hex: number, k: number): number => {
  const c = new THREE.Color(hex).multiplyScalar(k);
  return c.getHex();
};

// ------------------------------------------------------------------------------------------------- containers
function containerTexture(): THREE.CanvasTexture {
  const W = 256, H = 64, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#ececea'; g.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 8) { g.fillStyle = '#c4c4c2'; g.fillRect(x, 0, 3, H); g.fillStyle = '#f7f7f5'; g.fillRect(x + 3, 0, 1, H); }
  g.fillStyle = '#8c8c8a'; g.fillRect(0, 0, W, 4); g.fillRect(0, H - 5, W, 5); g.fillRect(0, 0, 4, H); g.fillRect(W - 4, 0, 4, H);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
/** 40 ft container, long axis local x, origin at the bottom centre; the end faces keep the rib spacing */
function containerGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(12.2, 2.6, 2.44);
  g.translate(0, 1.3, 0);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < 8; i++) uv.setX(i, uv.getX(i) * 0.2); // +x / -x ends
  return g;
}

export class ContainerYard {
  private mats: THREE.Matrix4[] = [];
  private cols: number[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  get count(): number { return this.mats.length; }
  /** one container: bottom centre (x, y, z), yaw about +y (long axis along local x), 40 ft or 20 ft */
  add(x: number, y: number, z: number, yaw: number, long: boolean, color: number, roll = 0): void {
    this.e.set(0, yaw, roll, 'YXZ');
    this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e), this.s.set(long ? 1 : 0.5, 1, 1));
    this.mats.push(this.m.clone());
    this.cols.push(color);
  }
  /** fill a rotated footprint (w along local x, d along local z) with columns of 1..tiers containers */
  stack(cx: number, cz: number, w: number, d: number, yaw: number, tiers: number, seed: number, y0?: number): void {
    let ww = w, dd = d, yy = yaw;
    if (d > w) { ww = d; dd = w; yy = yaw + Math.PI / 2; }
    const c = Math.cos(yy), s = Math.sin(yy);
    const long = ww >= 13.2;
    const L = long ? 12.2 : 6.1;
    const nA = Math.max(1, Math.floor((ww - 1) / (L + 0.4))), nC = Math.max(1, Math.floor((dd - 1) / 2.55));
    const base = y0 ?? baseHeight(cx, cz);
    for (let a = 0; a < nA; a++) for (let k = 0; k < nC; k++) {
      const h = hash01(seed * 131 + a * 17 + k, 301);
      const n = Math.max(1, Math.min(tiers, Math.floor(h * (tiers + 0.7)) + 1));
      if (hash01(seed * 7 + a * 5 + k * 3, 302) < 0.08) continue; // a gap now and then
      const lx = (a - (nA - 1) / 2) * (L + 0.4), lz = (k - (nC - 1) / 2) * 2.55;
      const x = cx + lx * c + lz * s, z = cz - lx * s + lz * c;
      for (let t = 0; t < n; t++) {
        const col = BOX_COLS[Math.floor(hash01(seed * 977 + a * 31 + k * 7 + t, 303) * BOX_COLS.length)];
        this.add(x, base + t * 2.62, z, yy + (hash01(seed + a + k * 3 + t, 304) - 0.5) * 0.03, long, col);
      }
    }
  }
  merge(o: ContainerYard): void { this.mats.push(...o.mats); this.cols.push(...o.cols); }
  build(name: string, castShadow: boolean, mat: THREE.Material): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(containerGeometry(), mat, Math.max(1, this.mats.length));
    const C = new THREE.Color();
    this.mats.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, C.setHex(this.cols[i])); });
    im.count = this.mats.length;
    im.name = name; im.castShadow = castShadow; im.receiveShadow = true;
    im.computeBoundingSphere();
    return im;
  }
}
export function containerMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: containerTexture(), roughness: 0.62, metalness: 0.15 });
}

// ------------------------------------------------------------------------------------------------- helpers
/** a beam between two points (box of thickness t), into the merger */
function beam(m: Merger, a: [number, number, number], b: [number, number, number], t: number, color: number): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const g = new THREE.BoxGeometry(t, len, t);
  // orient +y along (dx, dy, dz)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
  g.applyQuaternion(q);
  m.add(g, color, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}

// ------------------------------------------------------------------------------------------------- gantry crane
/** ship-to-shore crane on the quay at z, boom out over the sea (+x) */
export function gantryCrane(m: Merger, z: number, paint: number): void {
  const xl = QUAY_X - 17, xw = QUAY_X - 3, H = 42, WHITE = 0xeeeeea, DARKG = 0x3a3f46;
  for (const x of [xl, xw]) for (const sz of [-9, 9]) {
    m.box(x, H / 2, z + sz, 1.7, H, 1.7, paint);
    m.box(x, 0.6, z + sz, 3.2, 1.2, 2.6, DARKG); // bogie
  }
  for (const sz of [-9, 9]) { m.box((xl + xw) / 2, H, z + sz, xw - xl + 1.7, 2.2, 1.9, paint); m.box((xl + xw) / 2, 14, z + sz, xw - xl, 1.2, 1.2, paint); }
  for (const x of [xl, xw]) m.box(x, H, z, 2, 2.2, 18 + 1.7, paint);
  // diagonal portal braces
  for (const sz of [-9, 9]) beam(m, [xl, 14, z + sz], [xw, H - 1, z + sz], 0.8, paint);
  // boom: back reach over the apron, outreach over the ship
  const bx0 = xl - 26, bx1 = QUAY_X + 58, by = H + 4;
  for (const sz of [-3, 3]) m.box((bx0 + bx1) / 2, by, z + sz, bx1 - bx0, 2.6, 1.1, paint);
  m.box((bx0 + bx1) / 2, by + 1.6, z, bx1 - bx0, 0.6, 7, paint);
  // A-frame and stays
  const ax = xw - 4, ay = H + 26;
  for (const sz of [-3.5, 3.5]) { beam(m, [xl, H + 1, z + sz], [ax, ay, z + sz * 0.6], 1.2, paint); beam(m, [xw + 1, H + 1, z + sz], [ax, ay, z + sz * 0.6], 1.2, paint); }
  m.box(ax, ay + 0.8, z, 2.2, 1.6, 6, paint);
  for (const sz of [-2.5, 2.5]) { beam(m, [ax, ay, z + sz], [bx1 - 4, by + 1.5, z + sz], 0.35, DARKG); beam(m, [ax, ay, z + sz], [bx0 + 2, by + 1.5, z + sz], 0.35, DARKG); }
  // machinery house and the trolley cab
  m.box(xl - 8, H + 8, z, 12, 5.5, 8, WHITE);
  m.box(xl - 8, H + 10.9, z, 12.4, 0.4, 8.4, paint);
  m.box(QUAY_X + 18, by - 3.2, z, 4.5, 3.4, 4.5, WHITE);
  m.box(QUAY_X + 18, by - 3.4, z + 2.3, 3.8, 1.4, 0.1, 0x2b3d52);
  // spreader hanging over the ship
  m.box(QUAY_X + 18, by - 14, z, 12.4, 0.8, 2.8, 0xd9a93a);
  for (const sz of [-1.1, 1.1]) m.box(QUAY_X + 18, by - 9.4, z + sz, 0.12, 8.6, 0.12, DARKG);
}

// ------------------------------------------------------------------------------------------------- ships
function hullGeometry(len: number, beamW: number, y0: number, y1: number, bow: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const hl = len / 2, hb = beamW / 2;
  s.moveTo(-hb, -hl);
  s.lineTo(hb, -hl);
  s.lineTo(hb, hl - bow);
  s.quadraticCurveTo(hb * 0.95, hl - bow * 0.25, 0, hl);
  s.quadraticCurveTo(-hb * 0.95, hl - bow * 0.25, -hb, hl - bow);
  s.lineTo(-hb, -hl);
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(Math.PI / 2); // shape (x, y) -> (x, z), extrude +z -> -y
  g.translate(0, y1, 0);
  return g;
}
/** a container ship along +z at (x, z) (bow toward +z rotated by yaw), containers on deck into `boxes` */
export function containerShip(m: Merger, boxes: ContainerYard, x: number, z: number, yaw: number, len: number, beamW: number, seed: number, hull = 0x22406a): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const Y = SEA_Y;
  m.add(hullGeometry(len, beamW, Y - 6, Y + 0.6, beamW * 0.9), 0xa8322c, x, 0, z, yaw);
  m.add(hullGeometry(len + 0.4, beamW + 0.4, Y + 0.6, Y + 1.4, beamW * 0.9), 0xeeeeea, x, 0, z, yaw);
  m.add(hullGeometry(len, beamW, Y + 1.4, Y + 9, beamW * 0.9), hull, x, 0, z, yaw);
  // deck house at the stern, funnel
  const sx = 0, sz = -len / 2 + 14;
  const [hx, hz] = at(sx, sz);
  m.box(hx, Y + 9 + 9, hz, beamW * 0.8, 18, 12, 0xf0efe8, yaw);
  const [wx, wz] = at(0, sz + 6.05);
  for (let k = 0; k < 4; k++) m.box(wx, Y + 12 + k * 4, wz, beamW * 0.78, 1.2, 0.1, 0x29384a, yaw);
  m.box(hx, Y + 28, hz, beamW + 4, 1, 6, 0xf0efe8, yaw);
  const [fx, fz] = at(0, sz - 9);
  m.box(fx, Y + 24, fz, 5, 12, 6, 0xd9a93a, yaw);
  m.box(fx, Y + 30.4, fz, 5.2, 1.2, 6.2, 0x222428, yaw);
  // containers: bays of 40 ft along the deck, rows across, 2..4 tiers
  const bays = Math.floor((len - 46) / 12.9), rows = Math.floor((beamW - 2) / 2.5);
  for (let b = 0; b < bays; b++) for (let r = 0; r < rows; r++) {
    const lz = sz + 12 + b * 12.9, lx = (r - (rows - 1) / 2) * 2.5;
    const [px, pz] = at(lx, lz);
    const n = 2 + Math.floor(hash01(seed * 53 + b * 11 + r, 311) * 3);
    for (let t = 0; t < n; t++) boxes.add(px, Y + 9 + t * 2.62, pz, yaw + Math.PI / 2, true, BOX_COLS[Math.floor(hash01(seed * 7 + b * 97 + r * 13 + t, 312) * BOX_COLS.length)]);
  }
}

/** a small tug (one merged lump) */
export function tug(m: Merger, x: number, z: number, yaw: number): void {
  const Y = SEA_Y;
  m.add(hullGeometry(24, 9, Y - 2.5, Y + 2.2, 7), 0xc8392e, x, 0, z, yaw);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  m.box(x - 2 * s, Y + 4.4, z - 2 * c, 6, 4.4, 8, 0xf0efe8, yaw);
  m.box(x - 2 * s, Y + 7.2, z - 2 * c, 6.4, 1, 8.4, 0x2b3d52, yaw);
  m.box(x - 6 * s, Y + 6, z - 6 * c, 1.6, 4, 1.6, 0x222428, yaw);
}

// ------------------------------------------------------------------------------------------------- quay
export function quay(m: Merger, z0: number, z1: number): void {
  const L = z1 - z0, zc = (z0 + z1) / 2;
  m.box(QUAY_X - 0.6, -3.1, zc, 2.4, 6.6, L, 0xb4b2aa);         // wall (top at 0.2)
  m.box(QUAY_X - 1.7, 0.21, zc, 0.35, 0.04, L, 0xe8c22e);         // yellow edge line
  for (let z = z0 + 6; z < z1 - 3; z += 16) {
    m.cyl(QUAY_X - 1.0, 0.55, z, 0.32, 0.38, 0.7, 0x2b2e33, 10);  // bollard
    m.box(QUAY_X + 0.75, -0.9, z + 8, 0.7, 2.2, 1.6, 0x1c1d20);   // fender
  }
}

// ------------------------------------------------------------------------------------------------- warehouse
/** a clean shed with a coloured band, roller doors on the long sides and a low-pitched roof */
export function warehouse(m: Merger, cx: number, cz: number, w: number, d: number, h: number, yaw: number, seed: number): void {
  const walls = [0xdcd6c8, 0xa9bccb, 0xc9d6c3, 0xe0cdb2, 0xb9c3cf][Math.floor(hash01(seed, 321) * 5)];
  const band = [0x3a6fb0, 0xb8433a, 0x3f8f6a, 0x2f8f9a][Math.floor(hash01(seed, 322) * 4)];
  const y0 = Math.min(baseHeight(cx - w / 2, cz - d / 2), baseHeight(cx + w / 2, cz + d / 2), baseHeight(cx, cz)) - 1;
  const H = h + 1;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [cx + lx * c + lz * s, cz - lx * s + lz * c];
  m.box(cx, y0 + H / 2, cz, w, H, d, walls, yaw);
  m.box(cx, y0 + H - 1.2, cz, w + 0.1, 1.1, d + 0.1, band, yaw);
  m.box(cx, y0 + H + 0.35, cz, w + 0.8, 0.7, d + 0.8, 0x6f7d8c, yaw);
  m.box(cx, y0 + H + 1.0, cz, w + 0.4, 0.6, d * 0.5, 0x7d8b99, yaw);
  const n = Math.max(1, Math.floor(w / 9));
  for (const side of [-1, 1]) for (let k = 0; k < n; k++) {
    const lx = (k - (n - 1) / 2) * (w / n);
    const [x, z] = at(lx, side * (d / 2 + 0.06));
    m.box(x, y0 + 1 + 2.6, z, Math.min(5.5, w / n - 1.5), 5.2, 0.12, 0x8d959e, yaw);
  }
}

// ------------------------------------------------------------------------------------------------- road paint
/** white dashed centre lines and solid edge lines on the three roads (one merged mesh, no shadow casting) */
export function roadPaint(): THREE.Mesh {
  const pos: number[] = [];
  const quad = (x0: number, z0: number, x1: number, z1: number): void => {
    const y = baseHeight((x0 + x1) / 2, (z0 + z1) / 2) + 0.035;
    pos.push(x0, y, z0, x0, y, z1, x1, y, z0, x1, y, z0, x0, y, z1, x1, y, z1);
  };
  const lim = 206, ring = RING_OUT + 5;
  // south road (x -9..9, z < -48): dashes on x = 0, edges at x = +-8.2
  for (let z = -lim; z < -ring - 3; z += 9) if (!(z > -92 && z < -70)) quad(-0.12, z, 0.12, z + 4);
  for (const x of [-8.2, 8.2]) { quad(x - 0.12, -lim, x + 0.12, -91); quad(x - 0.12, -71, x + 0.12, -ring); }
  // east-west road (z -88..-74): dashes on z = -81, edges at z = -74.8 / -87.2
  for (let x = -lim; x < lim; x += 9) if (Math.abs(x + 2) > 12 && !(x > -82 && x < -62)) quad(x, -81.12, x + 4, -80.88);
  for (const z of [-74.8, -87.2]) for (const [a, b] of [[-lim, -79], [-65, -9.5], [9.5, lim]]) quad(a, z - 0.12, b, z + 0.12);
  // west road (x -78..-66): dashes on x = -72
  for (let z = -lim; z < 88; z += 9) if (!(z > -92 && z < -70)) quad(-72.12, z, -71.88, z + 4);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ color: 0xe9e9e2, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'road-paint';
  mesh.receiveShadow = true;
  return mesh;
}

// ------------------------------------------------------------------------------------------------- sea
export function waterNormals(): THREE.CanvasTexture {
  const N = 256, P = 16, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(N, N);
  // periodic value noise, two octaves, so the map tiles
  const hp = (ix: number, iz: number, p: number, seed: number): number => hash01(((ix % p) + p) % p * 7919 + (((iz % p) + p) % p) * 104729, seed);
  const vn = (x: number, z: number, p: number, seed: number): number => {
    const ix = Math.floor(x), iz = Math.floor(z); let fx = x - ix, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
    const a = hp(ix, iz, p, seed), b = hp(ix + 1, iz, p, seed), c = hp(ix, iz + 1, p, seed), d = hp(ix + 1, iz + 1, p, seed);
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  };
  const H = (x: number, y: number): number => vn((x / N) * P, (y / N) * P * 0.6 * 1, P, 41) * 0.65 + vn((x / N) * P * 2, (y / N) * P * 2, P * 2, 42) * 0.35;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = H(x + 1, y) - H(x - 1, y), dy = H(x, y + 1) - H(x, y - 1);
    const nx = -dx * 6, ny = -dy * 6, nz = 1, l = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4;
    img.data[i] = Math.round((nx / l * 0.5 + 0.5) * 255); img.data[i + 1] = Math.round((ny / l * 0.5 + 0.5) * 255); img.data[i + 2] = Math.round((nz / l * 0.5 + 0.5) * 255); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
export interface Sea { mesh: THREE.Mesh; update(t: number): void }
/** the sea east of the quay: one plane from just under the quay out past the fog */
export function buildSea(): Sea {
  const W = 3200;
  const geo = new THREE.PlaneGeometry(W, W, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const nm = waterNormals();
  nm.repeat.set(W / 26, W / 26);
  const mat = new THREE.MeshStandardMaterial({ color: 0x1a86b4, roughness: 0.16, metalness: 0, normalMap: nm, normalScale: new THREE.Vector2(0.45, 0.45), envMapIntensity: 1.1 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sea';
  mesh.position.set(QUAY_X - 8 + W / 2, SEA_Y, 0);
  mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false; mesh.updateMatrix();
  return {
    mesh,
    update(t) { nm.offset.set((t * 0.011) % 1, (t * 0.007) % 1); },
  };
}

/** where the near ruins of the night map stand in the harbour zone (port side of the quarter) */
export const inPort = (x: number, z: number): boolean => (x > 60 && z < QUAY_Z1 - 4) || x > 196;
