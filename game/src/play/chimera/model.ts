/**
 * CHIMERA's real model (round 2): the Tripo segmented model of the combined beast, cut into eight named parts by
 * tools/blender/chimera_model.py -> public/assets/play/chimera-model.glb. Beast frame (as the rig): metres, +Z forward,
 * +Y up, +X the beast's left, ground at y = 0, body centred on x = 0, z = 0. Each part is one glTF node whose
 * translation is its JOINT (geometry relative to it):
 *   body  torso + fox head (+ side wheels), pivot (0,0,0)      crane  grab arm + hook, right front, pivot at the shoulder
 *   legLF short front left leg (under the shield)              legRF  long diagonal front right track leg
 *   legLH hind left leg (the model has no hind right leg: index.ts mirrors this one)
 *   shield  hex shield on the left flank, pivot at its top inner edge (mount)
 *   fan   nine-tail rocket fan, pivot at its base             rotor  hub + four blades, pivot at the hub
 * One material: the cel ModelMaterial (gfx/modelMaterial.ts) on the 2048 px atlas, bound to the kit's CelUniforms so
 * the power sweeps of the build and the strike run over the model too. The shield gets its own instance (same
 * texture) so the shell guard can light it.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CelUniforms } from '../../gfx/materials';
import { ModelMaterial } from '../../gfx/modelMaterial';
import { TEEN, TEEN_DIR } from '../cast';
import { teenHas } from '../optional';

export const MODEL_FILE = 'chimera-model.glb';
/** round 4 (TEEN): a teen CHIMERA model, used instead of MODEL_FILE when the file exists (same part convention: the
 *  eight parts below are required for the rig; any other named node is kept in `extras` and rides the body).
 *  URL `chimeraurl=<path under public/>` tries another file first (dev). */
export const TEEN_MODEL_URL = `${TEEN_DIR}/chimera-teen.glb`;
export type ModelPart = 'body' | 'crane' | 'legLF' | 'legRF' | 'legLH' | 'shield' | 'fan' | 'rotor';
export const MODEL_PARTS: ModelPart[] = ['body', 'crane', 'legLF', 'legRF', 'legLH', 'shield', 'fan', 'rotor'];

export interface ModelPiece { geo: THREE.BufferGeometry; pivot: THREE.Vector3 }
export interface ChimeraModel {
  parts: Record<ModelPart, ModelPiece>;
  /** round 4: named parts outside MODEL_PARTS (a new model's extra pieces): they ride the body */
  extras: Record<string, ModelPiece>;
  /** which file it came from */
  url: string;
  mat: ModelMaterial;
  shieldMat: ModelMaterial;
  /** triangles in the file (the mirrored hind leg is drawn twice) */
  tris: number;
  bytes: number;
}

/** load the model; null when the file is missing or broken (Vite answers index.html: check the GLB magic) */
export async function loadChimeraModel(cel: CelUniforms): Promise<ChimeraModel | null> {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  // round 4 integrator: the teen file only when the build carries it (optional.ts: no 404 line when it is missing)
  const urls = [q?.get('chimeraurl') ?? '', TEEN && teenHas(TEEN_MODEL_URL) ? TEEN_MODEL_URL : '', `assets/play/${MODEL_FILE}`].filter((u) => u);
  for (const url of urls) {
    try {
      const m = await loadFrom(url, cel);
      if (m) return m;
    } catch (e) { console.info(`chimera: ${url} not used (${String(e)})`); }
  }
  return null;
}
async function loadFrom(url: string, cel: CelUniforms): Promise<ChimeraModel | null> {
  const res = await fetch(url);
  if (!res.ok) return null;
  const buf = await res.arrayBuffer();
  if (buf.byteLength < 12 || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') return null;
  const gltf = await new GLTFLoader().parseAsync(buf, url.slice(0, url.lastIndexOf('/') + 1));
  gltf.scene.updateMatrixWorld(true);
  const parts: Partial<Record<ModelPart, ModelPiece>> = {};
  const extras: Record<string, ModelPiece> = {};
  let map: THREE.Texture | null = null;
  let tris = 0;
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    // the node (or its parent, when the exporter split primitives) carries the part's name and its pivot
    const node = (MODEL_PARTS as string[]).includes(m.name) ? m : (MODEL_PARTS as string[]).includes(m.parent?.name ?? '') ? m.parent! : m.name ? m : m.parent!;
    const name = node.name as ModelPart;
    const extra = !(MODEL_PARTS as string[]).includes(name);
    if (extra && (!name || node === gltf.scene)) return;
    const g = m.geometry.clone();
    if (node !== m) g.applyMatrix4(m.matrix);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.computeBoundingBox(); g.computeBoundingSphere();
    const pivot = new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
    if (extra) extras[name] = { geo: g, pivot }; else parts[name] = { geo: g, pivot };
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    const sm = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    if (!map && sm?.map) map = sm.map;
  });
  if (!map || MODEL_PARTS.some((p) => !parts[p])) return null;
  const tex = map as THREE.Texture;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new ModelMaterial(tex, cel);
  mat.sat.value = 1.25;
  const shieldMat = new ModelMaterial(tex, cel);
  shieldMat.sat.value = 1.25;
  return { parts: parts as Record<ModelPart, ModelPiece>, extras, url, mat, shieldMat, tris, bytes: buf.byteLength };
}

/** A leg in the beast frame, read off its geometry: hip = its pivot, foot = the centre of its lowest vertices,
 *  pts = the corners of its sole (relative to the hip, for the ground check), half = half the sole's length. */
export interface LegShape { hip: THREE.Vector3; foot: THREE.Vector3; pts: THREE.Vector3[]; reach: number; half: number }
export function legShape(p: ModelPiece, mirror = false): LegShape {
  const pos = p.geo.attributes.position as THREE.BufferAttribute;
  const sx = mirror ? -1 : 1;
  let yMin = Infinity, reach = 0;
  for (let i = 0; i < pos.count; i++) {
    yMin = Math.min(yMin, pos.getY(i));
    reach = Math.max(reach, Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)));
  }
  const band = yMin + 0.45; // the sole: vertices within 0.45 m of the lowest
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  const sum = new THREE.Vector3(); let n = 0;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > band) continue;
    v.set(pos.getX(i) * sx, pos.getY(i), pos.getZ(i));
    lo.min(v); hi.max(v); sum.add(v); n++;
  }
  sum.multiplyScalar(1 / Math.max(1, n));
  const hip = p.pivot.clone(); hip.x *= sx;
  const foot = sum.clone().add(hip);
  // the sole's real extreme vertices (front, back, both sides) and its centre, at the sole's height
  // and, at their real height, the front-, back- and side-most vertices of the foot (lowest 1.2 m): a pitched or rolled
  // leg dips its toe or blade below the sole
  const pts: THREE.Vector3[] = [new THREE.Vector3(sum.x, yMin, sum.z)];
  for (const [h, flat] of [[band, true], [yMin + 1.2, false]] as const) {
    const ext: THREE.Vector3[] = [new THREE.Vector3(0, 0, Infinity), new THREE.Vector3(0, 0, -Infinity), new THREE.Vector3(Infinity, 0, 0), new THREE.Vector3(-Infinity, 0, 0)];
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > h) continue;
      v.set(pos.getX(i) * sx, flat ? yMin : pos.getY(i), pos.getZ(i));
      if (v.z < ext[0].z) ext[0].copy(v); if (v.z > ext[1].z) ext[1].copy(v);
      if (v.x < ext[2].x) ext[2].copy(v); if (v.x > ext[3].x) ext[3].copy(v);
    }
    pts.push(...ext);
  }
  return { hip, foot, pts, reach, half: (hi.z - lo.z) / 2 };
}

const ray = new THREE.Raycaster();
/** the first point where a ray from `from` along `dir` (beast frame) meets a part's surface, or null */
export function surfaceHit(p: ModelPiece, from: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 | null {
  const m = new THREE.Mesh(p.geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  m.position.copy(p.pivot); m.updateMatrixWorld(true);
  ray.set(from, dir.clone().normalize());
  ray.far = 200;
  const h = ray.intersectObject(m, false)[0];
  (m.material as THREE.Material).dispose();
  return h ? h.point.clone() : null;
}

/** the centre of a part's vertices above `frac` of its height (beast frame): the top of the fan, for the salvo */
export function topCentre(p: ModelPiece, frac: number): THREE.Vector3 {
  const pos = p.geo.attributes.position as THREE.BufferAttribute;
  const bb = p.geo.boundingBox!;
  const y0 = bb.min.y + (bb.max.y - bb.min.y) * frac;
  const s = new THREE.Vector3(); let n = 0;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) >= y0) { s.x += pos.getX(i); s.y += pos.getY(i); s.z += pos.getZ(i); n++; }
  return s.multiplyScalar(1 / Math.max(1, n)).add(p.pivot);
}
