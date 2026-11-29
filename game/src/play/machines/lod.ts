/**
 * Budget pass (29 Nov): lighter far versions of the heavy imported meshes (the five 20k-triangle whole vehicle models
 * and the split Ridgeback), simplified once at load in code by vertex clustering (cached per source geometry) and
 * swapped in by camera distance. fxcam calls updateLods(camera) once a frame after the camera is placed, so the main
 * pass and the shadow pass draw the same version.
 *   near: camera within `near` m; far beyond it. With three or more Ridgebacks up, every Ridgeback but the closest
 *   uses its far version beyond `crowdNear` m.
 */
import * as THREE from 'three';

interface Lod { mesh: THREE.Mesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry; dist: number; group: string; owner: THREE.Object3D; isFar: boolean;
  /** optional middle version (teen robots) used beyond midDist */
  mid?: THREE.BufferGeometry; midDist?: number }
const lods: Lod[] = [];
const cache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
const nearOf = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
const wp = new THREE.Vector3();
const stats = { near: 0, far: 0, trisSaved: 0, registered: 0 };
(globalThis as unknown as { __lods?: unknown }).__lods = { stats, lods };

/** vertex-cluster decimation: vertices in the same `cell` (m) merge into their mean, degenerate triangles drop out */
export function simplify(src: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const hit = cache.get(src);
  if (hit) return hit;
  const pos = src.attributes.position as THREE.BufferAttribute;
  const uv = src.attributes.uv as THREE.BufferAttribute | undefined;
  const n = pos.count;
  const keyOf = new Map<string, number>();
  const remap = new Int32Array(n);
  const sum: number[] = [], cnt: number[] = [], uvs: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    let j = keyOf.get(k);
    if (j === undefined) {
      j = cnt.length; keyOf.set(k, j); sum.push(0, 0, 0); cnt.push(0);
      if (uv) uvs.push(uv.getX(i), uv.getY(i));
    }
    sum[j * 3] += x; sum[j * 3 + 1] += y; sum[j * 3 + 2] += z; cnt[j]++;
    remap[i] = j;
  }
  const idx = src.index;
  const triCount = idx ? idx.count / 3 : n / 3;
  const out: number[] = [];
  const seen = new Set<string>();
  for (let t = 0; t < triCount; t++) {
    const a = remap[idx ? idx.getX(t * 3) : t * 3], b = remap[idx ? idx.getX(t * 3 + 1) : t * 3 + 1], c = remap[idx ? idx.getX(t * 3 + 2) : t * 3 + 2];
    if (a === b || b === c || a === c) continue;
    const s = a < b ? (b < c ? `${a},${b},${c}` : a < c ? `${a},${c},${b}` : `${c},${a},${b}`) : (a < c ? `${b},${a},${c}` : b < c ? `${b},${c},${a}` : `${c},${b},${a}`);
    if (seen.has(s)) continue;
    seen.add(s);
    out.push(a, b, c);
  }
  const m = cnt.length;
  const P = new Float32Array(m * 3);
  for (let j = 0; j < m; j++) { P[j * 3] = sum[j * 3] / cnt[j]; P[j * 3 + 1] = sum[j * 3 + 1] / cnt[j]; P[j * 3 + 2] = sum[j * 3 + 2] / cnt[j]; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  g.setIndex(out);
  g.computeVertexNormals();
  g.computeBoundingSphere(); g.computeBoundingBox();
  cache.set(src, g); nearOf.set(g, src);
  return g;
}

const trisOf = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.attributes.position.count) / 3;

/** give `mesh` a far version (simplified with `cell` m clusters) used beyond `dist` m from the camera */
export function addLod(mesh: THREE.Mesh, cell: number, dist: number, group: string, owner?: THREE.Object3D): void {
  const near = nearOf.get(mesh.geometry) ?? mesh.geometry; // a clone made while its source was far
  mesh.geometry = near;
  const far = simplify(near, cell);
  if (trisOf(far) > trisOf(near) * 0.85) return; // not worth a swap
  lods.push({ mesh, near, far, dist, group, owner: owner ?? mesh, isFar: false });
  stats.registered++;
}

/** far (and optional middle) versions made by the caller (teen robots: skinned geometries with their own skin
 *  attributes): near within midDist, mid up to dist, far beyond */
export function addLodGeo(mesh: THREE.Mesh, near: THREE.BufferGeometry, far: THREE.BufferGeometry, dist: number, group: string, mid?: THREE.BufferGeometry, midDist?: number): void {
  mesh.geometry = near;
  lods.push({ mesh, near, far, dist, group, owner: mesh, isFar: false, mid, midDist });
  stats.registered++;
}

const owners: THREE.Object3D[] = [];
const rootOf = (o: THREE.Object3D): THREE.Object3D => { let r = o; while (r.parent && !(r.parent as THREE.Scene).isScene) r = r.parent; return r; };
/** once a frame, after the camera is placed */
export function updateLods(camera: THREE.Camera, crowdNear = 45): void {
  if (!lods.length) return;
  const cam = camera.position;
  // Ridgebacks up (visible owners in the 'ember' group): with three or more, all but the closest go far sooner
  owners.length = 0;
  let closest: THREE.Object3D | null = null, best = Infinity;
  for (const L of lods) {
    if (L.group !== 'ember') continue;
    if (L.owner === L.mesh) L.owner = rootOf(L.mesh);
    if (!visible(L.mesh) || owners.includes(L.owner)) continue;
    owners.push(L.owner);
    L.owner.getWorldPosition(wp);
    const d = wp.distanceTo(cam);
    if (d < best) { best = d; closest = L.owner; }
  }
  // teen robots: only the one closest to the camera (and within its midDist) is drawn in full; the others use their
  // middle version (five standing robots in full would be ~257k triangles, twice with the shadow pass)
  let teenBest: Lod | null = null, teenD = Infinity;
  for (const L of lods) {
    if (L.group !== 'teen' || !visible(L.mesh)) continue;
    L.mesh.getWorldPosition(wp);
    const d = wp.distanceTo(cam);
    if (d < teenD) { teenD = d; teenBest = L; }
  }
  stats.near = 0; stats.far = 0; stats.trisSaved = 0;
  for (const L of lods) {
    L.mesh.getWorldPosition(wp);
    const d = wp.distanceTo(cam);
    let far = d > L.dist;
    if (!far && L.group === 'ember' && owners.length >= 3 && L.owner !== closest && d > crowdNear) far = true;
    if (L.mid && L.midDist !== undefined) { // three levels
      if (L.group === 'teen' && L !== teenBest && d > 50) far = true; // the others go far sooner (like the vehicles)
      const g = far ? L.far : d > L.midDist || (L.group === 'teen' && L !== teenBest) ? L.mid : L.near;
      L.isFar = far;
      if (L.mesh.geometry !== g) L.mesh.geometry = g;
      if (far) { stats.far++; stats.trisSaved += trisOf(L.near) - trisOf(L.far); } else stats.near++;
      continue;
    }
    if (far !== L.isFar) { L.isFar = far; L.mesh.geometry = far ? L.far : L.near; }
    if (far) { stats.far++; stats.trisSaved += trisOf(L.near) - trisOf(L.far); } else stats.near++;
  }
}
function visible(o: THREE.Object3D): boolean { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true; }
