/**
 * Round 7 (TEEN only): the monster kinds' own models (public/assets/play/teen/monster-<kind>.glb, made by
 * tools/blender/teen_monsters.py). Loaded once at import, the four in parallel (top-level await: main.ts imports the
 * ember before boot, so the start gate waits for them, like model.ts and ridgeback.glb). Each one mesh is split by
 * triangle centroid into the Ridgeback's rig parts (body, head, tail, legs x4, ridge x3) with the regions and pivots of
 * kinds.ts KIND_MODELS, in the rig frame (the GLB's metres / the kind's size, since the root carries the size).
 * A missing or broken file gives null: that kind keeps its round-6 look (the rescaled Ridgeback with code add-ons).
 * Never throws, never logs an error (the capture tool fails on console errors). cast=mil (TEEN false) loads nothing.
 * URL flags: monsters=old skips the models (round-6 look); ember=code and blockout=1 also do.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TEEN } from '../cast';
import { KIND_MODELS, KINDS, type KindModel, type MonsterKind } from './kinds';

export interface KindModelData {
  kind: MonsterKind;
  /** part geometries, rig order: 0 body, 1 head, 2 tail, 3..6 legs, 7..9 ridge (null: no triangles there) */
  geos: (THREE.BufferGeometry | null)[];
  /** pivots in the rig frame, same order */
  pivots: [number, number, number][];
  map: THREE.Texture | null;
  emap: THREE.Texture | null;
  hide: number;
  /** core: rig-frame position, Euler (rad), scale */
  coreAt: THREE.Vector3; coreRot: THREE.Euler; coreScale: number;
  tris: number;
}

async function loadOne(kind: MonsterKind, spec: KindModel): Promise<KindModelData | null> {
  try {
    const r = await fetch(`assets/play/teen/${spec.file}`);
    if (!r.ok) return null;
    const buf = await r.arrayBuffer();
    if (buf.byteLength < 12 || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') return null;
    const gltf = await new GLTFLoader().parseAsync(buf, 'assets/play/teen/');
    gltf.scene.updateMatrixWorld(true);
    let geo: THREE.BufferGeometry | null = null, map: THREE.Texture | null = null, emap: THREE.Texture | null = null;
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || geo) return;
      let g = m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      if (g.index) g = g.toNonIndexed();
      if (!g.attributes.normal) g.computeVertexNormals();
      geo = g;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
      map = mat?.map ?? null; emap = mat?.emissiveMap ?? null;
    });
    if (!geo) return null;
    return split(kind, spec, geo, map, emap);
  } catch (e) {
    console.info(`ember: ${spec.file} not used:`, String(e));
    return null;
  }
}

function split(kind: MonsterKind, M: KindModel, src: THREE.BufferGeometry, map: THREE.Texture | null, emap: THREE.Texture | null): KindModelData {
  const S = KINDS[kind].size;
  const pos = src.attributes.position as THREE.BufferAttribute, nor = src.attributes.normal as THREE.BufferAttribute, uv = src.attributes.uv as THREE.BufferAttribute | undefined;
  const nTri = pos.count / 3;
  const pivots: [number, number, number][] = [M.body, M.head.piv, M.tail.piv, ...M.legs.map((l) => l.piv), ...M.ridge.piv]
    .map((p) => [p[0] / S, p[1] / S, p[2] / S]);
  const buckets: number[][] = pivots.map(() => []);
  const R = M.ridge, H = M.head, T = M.tail;
  for (let t = 0; t < nTri; t++) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) { x += pos.getX(t * 3 + k); y += pos.getY(t * 3 + k); z += pos.getZ(t * 3 + k); }
    x /= 3; y /= 3; z /= 3;
    let id = 0;
    for (let i = 0; i < 4 && !id; i++) {
      const L = M.legs[i];
      if (y < L.top && x >= L.box[0] && x <= L.box[1] && z >= L.box[2] && z <= L.box[3]) id = 3 + i;
    }
    if (!id && Math.abs(x) < R.x) {
      for (let s = 0; s < 3 && !id; s++) {
        const zf = R.z[s], zb = R.z[s + 1];
        if (z > zf || z <= zb) continue;
        const u = (zf - z) / Math.max(1e-6, zf - zb), yc = R.y[s][0] + (R.y[s][1] - R.y[s][0]) * u;
        if (y > yc) id = 7 + s;
      }
    }
    if (!id && z > H.z && y > H.y && (H.yMax === undefined || y < H.yMax || z > (H.zAll ?? Infinity))) id = 1;
    if (!id && z < T.z && y > T.y) id = 2;
    buckets[id].push(t);
  }
  const geos = buckets.map((tris, i) => {
    if (!tris.length) return null;
    const pv = pivots[i];
    const P3 = new Float32Array(tris.length * 9), N3 = new Float32Array(tris.length * 9), U2 = uv ? new Float32Array(tris.length * 6) : null;
    tris.forEach((t, j) => {
      for (let k = 0; k < 3; k++) {
        const s = t * 3 + k, d = j * 3 + k;
        P3[d * 3] = pos.getX(s) / S - pv[0]; P3[d * 3 + 1] = pos.getY(s) / S - pv[1]; P3[d * 3 + 2] = pos.getZ(s) / S - pv[2];
        N3[d * 3] = nor.getX(s); N3[d * 3 + 1] = nor.getY(s); N3[d * 3 + 2] = nor.getZ(s);
        if (U2 && uv) { U2[d * 2] = uv.getX(s); U2[d * 2 + 1] = uv.getY(s); }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P3, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N3, 3));
    if (U2) g.setAttribute('uv', new THREE.BufferAttribute(U2, 2));
    g.computeBoundingSphere();
    return g;
  });
  const d = Math.PI / 180, c = M.core;
  return {
    kind, geos, pivots, map, emap, hide: M.hide, tris: nTri,
    coreAt: new THREE.Vector3(c.at[0] / S, c.at[1] / S, c.at[2] / S), coreRot: new THREE.Euler(c.rot[0] * d, c.rot[1] * d, c.rot[2] * d), coreScale: c.scale,
  };
}

async function loadAll(): Promise<Partial<Record<MonsterKind, KindModelData>>> {
  const out: Partial<Record<MonsterKind, KindModelData>> = {};
  if (!TEEN || typeof location === 'undefined') return out;
  const q = new URLSearchParams(location.search);
  if (q.get('monsters') === 'old' || q.get('ember') === 'code' || q.get('blockout') === '1') return out;
  const kinds = Object.keys(KIND_MODELS) as MonsterKind[];
  const got = await Promise.all(kinds.map((k) => loadOne(k, KIND_MODELS[k]!)));
  kinds.forEach((k, i) => { const g = got[i]; if (g) out[k] = g; });
  return out;
}
const MODELS = await loadAll();

/** the kind's split model, or null (not loaded: the round-6 look) */
export function kindModel(kind: MonsterKind): KindModelData | null { return MODELS[kind] ?? null; }
