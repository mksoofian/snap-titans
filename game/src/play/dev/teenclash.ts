/**
 * Teen robots (dev only): a self-intersection check for a posed robot. Every group's triangles are skinned to world
 * space; for each pair of groups that are not parent / child, the edges of one that cross a triangle of the other are
 * counted (exact segment / triangle tests on a grid over the two groups' overlap). Touching parts already cross at
 * rest (Tripo parts sit into each other at the joints), so a pose is judged against the rest pose: `clash` returns the
 * pairs whose crossing count grew.
 */
import * as THREE from 'three';

interface G { name: string; tris: Float32Array; n: number; box: THREE.Box3 }

/** world-space triangles per bone of a skinned robot in its current pose */
export function groupTris(mesh: THREE.SkinnedMesh): G[] {
  mesh.updateWorldMatrix(true, true);
  mesh.skeleton.update();
  const geo = mesh.geometry, pos = geo.attributes.position, si = geo.attributes.skinIndex, idx = geo.index!;
  const n = pos.count, P = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i); mesh.applyBoneTransform(i, v); v.applyMatrix4(mesh.matrixWorld); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
  const bones = mesh.skeleton.bones;
  const per: number[][] = bones.map(() => []);
  for (let t = 0; t < idx.count; t += 3) { const a = idx.getX(t); per[si.getX(a)].push(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)); }
  return bones.map((b, bi) => {
    const ids = per[bi], tris = new Float32Array(ids.length * 3), box = new THREE.Box3();
    for (let k = 0; k < ids.length; k++) { tris[k * 3] = P[ids[k] * 3]; tris[k * 3 + 1] = P[ids[k] * 3 + 1]; tris[k * 3 + 2] = P[ids[k] * 3 + 2]; box.expandByPoint(v.set(tris[k * 3], tris[k * 3 + 1], tris[k * 3 + 2])); }
    return { name: b.name, tris, n: ids.length / 3, box };
  });
}

const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), pv = new THREE.Vector3(), tv = new THREE.Vector3(), qv = new THREE.Vector3();
function segTri(o: THREE.Vector3, d: THREE.Vector3, T: Float32Array, k: number): boolean {
  const ax = T[k], ay = T[k + 1], az = T[k + 2];
  e1.set(T[k + 3] - ax, T[k + 4] - ay, T[k + 5] - az); e2.set(T[k + 6] - ax, T[k + 7] - ay, T[k + 8] - az);
  pv.crossVectors(d, e2);
  const det = e1.dot(pv);
  if (Math.abs(det) < 1e-12) return false;
  const inv = 1 / det;
  tv.set(o.x - ax, o.y - ay, o.z - az);
  const u = tv.dot(pv) * inv; if (u < 0 || u > 1) return false;
  qv.crossVectors(tv, e1);
  const w = d.dot(qv) * inv; if (w < 0 || u + w > 1) return false;
  const t = e2.dot(qv) * inv;
  return t >= 0 && t <= 1;
}

/** edges of A crossing triangles of B, inside the overlap box */
function crossings(A: G, B: G, ov: THREE.Box3): number {
  const cell = 0.5, mn = ov.min, sz = new THREE.Vector3().subVectors(ov.max, ov.min);
  const nx = Math.max(1, Math.ceil(sz.x / cell)), ny = Math.max(1, Math.ceil(sz.y / cell)), nz = Math.max(1, Math.ceil(sz.z / cell));
  const grid = new Map<number, number[]>();
  const ci = (x: number, y: number, z: number): number => (x * ny + y) * nz + z;
  const cl = (v: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor(v)));
  const tb = B.tris;
  for (let t = 0; t < B.n; t++) {
    const k = t * 9;
    const x0 = Math.min(tb[k], tb[k + 3], tb[k + 6]), x1 = Math.max(tb[k], tb[k + 3], tb[k + 6]);
    const y0 = Math.min(tb[k + 1], tb[k + 4], tb[k + 7]), y1 = Math.max(tb[k + 1], tb[k + 4], tb[k + 7]);
    const z0 = Math.min(tb[k + 2], tb[k + 5], tb[k + 8]), z1 = Math.max(tb[k + 2], tb[k + 5], tb[k + 8]);
    if (x1 < ov.min.x || x0 > ov.max.x || y1 < ov.min.y || y0 > ov.max.y || z1 < ov.min.z || z0 > ov.max.z) continue;
    for (let x = cl((x0 - mn.x) / cell, nx); x <= cl((x1 - mn.x) / cell, nx); x++)
      for (let y = cl((y0 - mn.y) / cell, ny); y <= cl((y1 - mn.y) / cell, ny); y++)
        for (let z = cl((z0 - mn.z) / cell, nz); z <= cl((z1 - mn.z) / cell, nz); z++) {
          const c = ci(x, y, z); let l = grid.get(c); if (!l) grid.set(c, l = []); l.push(k);
        }
  }
  if (!grid.size) return 0;
  let hits = 0;
  const ta = A.tris, o = new THREE.Vector3(), d = new THREE.Vector3(), seen = new Set<number>();
  for (let t = 0; t < A.n; t++) {
    const k = t * 9;
    for (let e = 0; e < 3; e++) {
      const i0 = k + e * 3, i1 = k + ((e + 1) % 3) * 3;
      o.set(ta[i0], ta[i0 + 1], ta[i0 + 2]); d.set(ta[i1] - ta[i0], ta[i1 + 1] - ta[i0 + 1], ta[i1 + 2] - ta[i0 + 2]);
      const x0 = Math.min(o.x, o.x + d.x), x1 = Math.max(o.x, o.x + d.x), y0 = Math.min(o.y, o.y + d.y), y1 = Math.max(o.y, o.y + d.y), z0 = Math.min(o.z, o.z + d.z), z1 = Math.max(o.z, o.z + d.z);
      if (x1 < ov.min.x || x0 > ov.max.x || y1 < ov.min.y || y0 > ov.max.y || z1 < ov.min.z || z0 > ov.max.z) continue;
      seen.clear();
      let hit = false;
      for (let x = cl((x0 - mn.x) / cell, nx); x <= cl((x1 - mn.x) / cell, nx) && !hit; x++)
        for (let y = cl((y0 - mn.y) / cell, ny); y <= cl((y1 - mn.y) / cell, ny) && !hit; y++)
          for (let z = cl((z0 - mn.z) / cell, nz); z <= cl((z1 - mn.z) / cell, nz) && !hit; z++) {
            const l = grid.get(ci(x, y, z)); if (!l) continue;
            for (const tk of l) { if (seen.has(tk)) continue; seen.add(tk); if (segTri(o, d, tb, tk)) { hit = true; break; } }
          }
      if (hit) hits++;
    }
  }
  return hits;
}

/** crossing counts per pair of groups that are not parent / child ("a|b" -> count) */
export function pairCounts(mesh: THREE.SkinnedMesh, only?: (a: string, b: string) => boolean): Record<string, number> {
  const gs = groupTris(mesh);
  const parent = new Map<string, string>();
  for (const b of mesh.skeleton.bones) if (b.parent && (b.parent as THREE.Bone).isBone) parent.set(b.name, b.parent.name);
  const out: Record<string, number> = {};
  const ov = new THREE.Box3();
  for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) {
    const A = gs[i], B = gs[j];
    if (!A.n || !B.n) continue;
    if (only && !only(A.name, B.name)) continue;
    if (!A.box.intersectsBox(B.box)) continue;
    ov.copy(A.box).intersect(B.box).expandByScalar(0.01);
    const c = crossings(A, B, ov) + crossings(B, A, ov);
    const adj = parent.get(A.name) === B.name || parent.get(B.name) === A.name;
    if (c) out[`${adj ? '~' : ''}${A.name}|${B.name}`] = c;
  }
  return out;
}

/** pairs whose crossing count grew over the rest counts by more than `slack` (and at least 25 %). Parent / child
 *  pairs (keys starting '~': they meet at a joint and always rub a little as it turns) count only past 2x + 120. */
export function grown(now: Record<string, number>, rest: Record<string, number>, slack = 6): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const k in now) {
    const r = rest[k] ?? 0;
    const bad = k.startsWith('~') ? now[k] > 2 * r + 120 : now[k] > r + slack && now[k] > r * 1.25;
    if (bad) out[k] = [r, now[k]];
  }
  return out;
}
