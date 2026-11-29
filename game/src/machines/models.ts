/**
 * Real machine models (textured GLBs that replace a code-built block-out). See docs/real-models.md.
 *
 *   await preloadModels();                               // once at boot, BEFORE any createMachine()
 *   const m = getModel('tremor', rig.mat.cel, { glow }); // in the machine's constructor: meshes by group, or null
 *
 * Asset contract: /assets/machines/<id>/<id>.glb (public/), one mesh per rig group named by group, geometry already
 * in the rig's ROOT space at the VEHICLE pose (metres, identity node transforms), one material with a base-colour map.
 *
 * Only ids in MODEL_IDS are fetched. A missing or broken file is reported with console.info and the machine keeps its
 * block-out (no console error: the capture tool fails on those). URL flag ?blockout=1 turns real models off.
 * Loading happens before the simulation starts and never depends on time, so determinism is untouched.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { MachineId } from '../core/types';
import type { CelUniforms } from '../gfx/materials';
import { ModelMaterial } from '../gfx/modelMaterial';

/** Machines that ship a real model. Add an id here when its GLB lands in public/assets/machines/<id>/. */
export const MODEL_IDS: readonly MachineId[] = ['tremor'];

interface Entry { geos: Map<string, THREE.BufferGeometry>; map: THREE.Texture; side: THREE.Side; fxKey: string }
const cache = new Map<MachineId, Entry>();
const stats: Record<string, { status: string; ms?: number; tris?: number; bytes?: number }> = {};
let pending: Promise<void> | null = null;

/** False with ?blockout=1 in the page URL. */
export function realModelsEnabled(): boolean {
  if (typeof location === 'undefined') return false;
  return new URLSearchParams(location.search).get('blockout') !== '1';
}

export const modelUrl = (id: MachineId): string => `${import.meta.env.BASE_URL}assets/machines/${id}/${id}.glb`;

async function loadOne(id: MachineId, url = modelUrl(id)): Promise<Entry | string> {
  let res: Response;
  try { res = await fetch(url); } catch (e) { return `fetch failed (${String(e)})`; }
  if (!res.ok) return `HTTP ${res.status}`;
  const buf = await res.arrayBuffer();
  // a missing file under the Vite dev server comes back as index.html with status 200: check the GLB magic
  if (buf.byteLength < 12 || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') return 'not a GLB file';
  let gltf;
  try { gltf = await new GLTFLoader().parseAsync(buf, url.replace(/[^/]*$/, '')); } catch (e) { return `parse failed (${String(e)})`; }
  const geos = new Map<string, THREE.BufferGeometry>();
  let map: THREE.Texture | null = null, side: THREE.Side = THREE.DoubleSide;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone();
    if (!m.matrixWorld.equals(new THREE.Matrix4())) g.applyMatrix4(m.matrixWorld); // contract says identity; be safe
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.computeBoundingBox(); g.computeBoundingSphere();
    geos.set(m.name, g);
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    if (!map && mat?.map) { map = mat.map; side = mat.side; }
  });
  if (!geos.size) return 'no meshes';
  if (!map) return 'no base-colour map';
  const tex = map as THREE.Texture;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { geos, map: tex, side, fxKey: '' };
}

/** Load every model in MODEL_IDS once (repeat calls share the promise). Never rejects. */
export function preloadModels(): Promise<void> {
  if (pending) return pending;
  if (!realModelsEnabled()) { console.info('models: ?blockout=1, using code-built block-outs'); return (pending = Promise.resolve()); }
  pending = Promise.all(MODEL_IDS.map(async (id) => {
    const t0 = performance.now();
    try {
      const r = await loadOne(id);
      const ms = Math.round(performance.now() - t0);
      if (typeof r === 'string') { stats[id] = { status: r, ms }; console.info(`models: ${id} not loaded (${r}); using the block-out`); return; }
      cache.set(id, r);
      let tris = 0;
      for (const g of r.geos.values()) tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      stats[id] = { status: 'ok', ms, tris };
      console.info(`models: ${id} loaded in ${ms} ms (${r.geos.size} meshes, ${tris} triangles)`);
    } catch (e) {
      stats[id] = { status: `error ${String(e)}` };
      console.info(`models: ${id} failed (${String(e)}); using the block-out`);
    }
  })).then(() => undefined);
  if (typeof window !== 'undefined') (window as unknown as { __models: unknown }).__models = { stats, probe };
  return pending;
}

/** Dev check: try a URL without caching it (returns 'ok' or the reason it would fall back). */
async function probe(url: string): Promise<string> {
  const r = await loadOne('tremor', url);
  return typeof r === 'string' ? r : 'ok';
}

export interface GlowBox { groups?: string[]; min: [number, number, number]; max: [number, number, number] }
export interface MachineModel {
  /** One mesh per group (fresh objects sharing the cached geometry), geometry in root space at the vehicle pose. */
  meshes: Record<string, THREE.Mesh>;
  material: ModelMaterial;
}

/**
 * The model's meshes for one rig, or null (not loaded, ?blockout=1). `cel` is the rig's uniforms (rig.mat.cel) so
 * setGlow / setPower reach the model. `glow` marks root-space boxes whose gold texels light up with setGlow (eyes,
 * sockets); `belt` names the track-belt groups. Both are written once per geometry into the `fx` attribute.
 */
export function getModel(id: MachineId, cel: CelUniforms, opts: { glow?: GlowBox[]; belt?: string[] } = {}): MachineModel | null {
  if (!realModelsEnabled()) return null;
  const e = cache.get(id);
  if (!e) return null;
  const key = JSON.stringify([opts.glow ?? [], opts.belt ?? []]);
  if (e.fxKey !== key) { for (const [name, g] of e.geos) writeFx(g, name, opts.glow ?? [], (opts.belt ?? []).includes(name)); e.fxKey = key; }
  const material = new ModelMaterial(e.map, cel, e.side);
  const meshes: Record<string, THREE.Mesh> = {};
  for (const [name, g] of e.geos) {
    const m = new THREE.Mesh(g, material);
    m.name = `model.${name}`;
    meshes[name] = m;
  }
  return { meshes, material };
}

/** fx.x = 1 inside a glow box; fx.y = 1 on track-belt groups (they scroll with travel and get no seam glow). */
function writeFx(g: THREE.BufferGeometry, name: string, boxes: GlowBox[], belt: boolean): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const fx = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
  const mine = boxes.filter((b) => !b.groups || b.groups.includes(name));
  for (let i = 0; i < pos.count; i++) {
    if (belt) fx.setY(i, 1);
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    for (const b of mine) {
      if (x >= b.min[0] && x <= b.max[0] && y >= b.min[1] && y <= b.max[1] && z >= b.min[2] && z <= b.max[2]) { fx.setX(i, 1); break; }
    }
  }
  g.setAttribute('fx', fx);
}

/** Load numbers for reports: { tremor: { status, ms, tris } }. */
export const modelStats = (): typeof stats => stats;
