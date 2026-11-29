/**
 * Teen robots (round 3, teen robots owner): with TEEN (cast.ts, the default cast) each machine's STANDING form is its
 * real teen robot model instead of the code-built modules + standkit.
 *
 * Files: `${TEEN_DIR}/<id>_exo.glb` + `<id>_exo.model.json`. Each GLB has one mesh per moving group named after the
 * group, geometry in root space (metres, faces +z, +x = the robot's own LEFT, soles at y = 0), one material with one
 * JPEG atlas. model.json gives per group its parent and pivot (the joint it turns about).
 *
 * Rig: the groups are merged into ONE SkinnedMesh (one draw call, one shadow draw) with one bone per group, each
 * vertex bound 100 % to its group's bone. Bones sit at the pivots and are parented per model.json; at rest every bone
 * rotation is identity, so the bind pose is the model as authored. Left / right pivots that differ by under 0.2 m are
 * mirrored (averaged); Ladon's arms are not a mirror pair (crane arm vs boom arm) and keep their own pivots.
 *
 * Animation (procedural, every frame from the game's form inputs): idle breathing, head (and a little torso) on the
 * sight, a two-leg walk with analytic two-bone IK (hip / knee / ankle, soles planted and level, the pelvis drops just
 * enough for the stride), arm counter-swing, the alternate attack pose / recoil and each machine's melee keyed on the
 * MELEE timings of forms.ts. Pose channels are degrees / metres in a Record (missing = 0), see `Ch` below.
 * Self-intersection guards: Behemoth's shoulder shields swing out on their hinges as the arm rises (coupled, with
 * limits); the Aspidochelone shield never turns more than 28 degrees (beyond ~30 it pushes into the left fist).
 */
import * as THREE from 'three';
import { teenHas } from '../optional';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CelUniforms } from '../../gfx/materials';
import { ModelMaterial } from '../../gfx/modelMaterial';
import { TEEN_DIR } from '../cast';
import type { MachineId } from '../types';
import { addLodGeo } from './lod';

const DEG = Math.PI / 180;
export const TEEN_NAME: Record<MachineId, string> = {
  KITSUNE: 'kitsune', BEHEMOTH: 'behemoth', LADON: 'ladon', PHOENIX: 'phoenix', ASPIDOCHELONE: 'aspidochelone',
};
/** uniform scale of the robot in the game. The files are authored at the 4-view sheet sizes (10.4-12.1 m), which is
 *  already the code-built standing forms' height range (8-12 m) and about the Ridgeback's ridge height (11-13 m). */
export const TEEN_SCALE: Record<MachineId, number> = { KITSUNE: 1, BEHEMOTH: 1.04, LADON: 1, PHOENIX: 1, ASPIDOCHELONE: 1 };
/** camera distances beyond which the middle (vertex clusters of 0.16 m) and far (0.3 m) versions are drawn; every
 *  robot but the one closest to the camera uses the middle one, and the far one past 50 m (machines/lod.ts) */
export const TEEN_MID = 26, TEEN_FAR = 60;

interface GroupJson { parent: string | null; pivot: [number, number, number]; bbox_min: number[]; bbox_max: number[] }
interface ModelJson { groups: Record<string, GroupJson>; boom_order?: { pairs: string[][] }; blade_order?: { pairs: string[][] } }

/** a pose: channel -> value (deg / m); missing channels are 0 */
export type Ch = Record<string, number>;
export type Key = [number, Ch];
/** round 5 (R19): channels that are angles of whole turns (spins, flips, the thrown shield's spin): never scaled by
 *  `trackW` and taken modulo 360, so a move that ends on a full turn hands back to the idle pose without unwinding */
const TURN_CH = new Set(['hs', 'hx', 'shSpin']);

/** round 5 (R19): the walk / run gait for a leg length (m) and a ground speed (m/s): stride half-length S (m), stance
 *  share of the cycle d (0.5 walking, down to 0.37 running: a flight phase), and the phase rate w (rad/s) that keeps
 *  a planted foot still on the ground (foot speed 2S over the stance = the body's speed). The game advances the walk
 *  phase with `w`; the rig draws the legs with `S` and `d`. */
export function gaitOf(legLen: number, speed: number): { S: number; d: number; w: number; run: number } {
  const v = Math.max(0, speed);
  const r0 = Math.max(0, Math.min(1, (v - 6) / 8)), run = r0 * r0 * (3 - 2 * r0);
  const d = 0.5 - 0.13 * run;
  const S = Math.max(0.2, Math.min(legLen * (0.3 + 0.12 * run), 0.35 + v * 0.16));
  return { S, d, w: v > 0.05 ? (v * Math.PI * d) / S : 0, run };
}

export interface TeenIn {
  /** idle clock (s) */ t: number;
  /** walk phase (rad; left foot lands at 0, right at PI) and amount 0..1 */ wp: number; wa: number;
  /** ground speed (m/s, for the stride length) */ speed: number;
  /** -1 none, 0 melee, 2 alternate attack; u 0..1 through it */ kind: number; u: number;
  /** head look (deg): yaw + toward its left, pitch + down */ lookY: number; lookP: number;
  /** 0 standing .. 1 folded (the form change) */ fold: number;
  /** round 4: staged unfold (legs, arms, head; each 0 standing .. 1 folded, may dip below 0 for an overshoot);
   *  when set they replace `fold` for their limbs */ foldL?: number; foldA?: number; foldH?: number;
  /** body twist (deg) */ twist: number;
  /** round 5 (R19): a move's own key track (replaces the machine's melee keys while kind is 0), its weight 0..1 (the
   *  game fades it out after the move), how much of the walk the move keeps (0 none .. 1 all: a charge runs), lean
   *  into the run (deg forward, + back for a skid), bank into a turn (deg, + toward its left), walking backward */
  track?: Key[] | null; trackW?: number; keepWalk?: number; lean?: number; bank?: number;
}

export interface TeenRobot {
  id: MachineId;
  /** the holder: put it in the chassis (scale, spin, lift and lunge are applied here) */
  root: THREE.Group;
  mesh: THREE.SkinnedMesh;
  bones: Record<string, THREE.Bone>;
  tris: number;
  midTris: number;
  farTris: number;
  mat: ModelMaterial;
  pose(inp: TeenIn): void;
  /** a named point in WORLD space: 'alt' (alternate attack muzzle; i picks a boom / fist), 'jaw' (Ladon clamp),
   *  'head', 'chest', 'ring' (Kitsune boom ring), 'tip:<group>' (farthest vertex of a group from its pivot) */
  point(name: string, out: THREE.Vector3, i?: number): THREE.Vector3;
  /** the last pose's channel values (debug / tests) */
  last: Ch;
  /** dev: channels added on top of every pose (stills, limit checks) */
  over: Ch;
  /** round 5 (R19): hip-to-ankle leg length (m, unscaled) for `gaitOf` */
  legLen: number;
}

// ------------------------------------------------------------------------------------------------------------------
// Loading
// ------------------------------------------------------------------------------------------------------------------
const isGlb = (buf: ArrayBuffer): boolean => buf.byteLength > 12 && new TextDecoder().decode(new Uint8Array(buf, 0, 4)) === 'glTF';

/** load one robot; null when a file is missing or broken (the caller keeps the code-built standing form) */
export async function loadTeenRobot(id: MachineId, cel: CelUniforms): Promise<TeenRobot | null> {
  const base = `${TEEN_DIR}/${TEEN_NAME[id]}_exo`;
  if (!teenHas(`${base}.glb`)) return null; // round 4 integrator: not in this build (no 404 line)
  const [jr, gr] = await Promise.all([fetch(`${base}.model.json`), fetch(`${base}.glb`)]);
  if (!jr.ok || !gr.ok) return null;
  let J: ModelJson;
  try { J = JSON.parse(await jr.text()) as ModelJson; } catch { return null; }
  if (!J.groups) return null;
  const buf = await gr.arrayBuffer();
  if (!isGlb(buf)) return null;
  const gltf = await new GLTFLoader().parseAsync(buf, `${TEEN_DIR}/`);
  gltf.scene.updateMatrixWorld(true);
  const byName = new Map<string, THREE.Mesh>();
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const n = J.groups[m.name] ? m.name : m.parent && J.groups[m.parent.name] ? m.parent.name : m.name;
    byName.set(n, m);
  });
  // groups in parent-first order
  const names: string[] = [];
  const add = (n: string): void => { if (names.includes(n)) return; const p = J.groups[n].parent; if (p && J.groups[p]) add(p); names.push(n); };
  for (const n in J.groups) add(n);
  // pivots, mirrored where the two sides are a real pair
  const piv: Record<string, THREE.Vector3> = {};
  for (const n of names) piv[n] = new THREE.Vector3(...J.groups[n].pivot);
  const pairs: [string, string][] = [];
  for (const n of names) if (n.endsWith('L') && J.groups[n.slice(0, -1) + 'R']) pairs.push([n, n.slice(0, -1) + 'R']);
  for (const p of [...(J.boom_order?.pairs ?? []), ...(J.blade_order?.pairs ?? [])]) if (J.groups[p[0]] && J.groups[p[1]]) pairs.push([p[1], p[0]]);
  for (const [l, r] of pairs) {
    const a = piv[l], b = piv[r];
    if (Math.hypot(a.x + b.x, a.y - b.y, a.z - b.z) > 0.2) continue; // not a mirror pair (Ladon's arms)
    const x = (Math.abs(a.x) + Math.abs(b.x)) / 2, y = (a.y + b.y) / 2, z = (a.z + b.z) / 2;
    const sl = Math.sign(a.x) || 1;
    a.set(sl * x, y, z); b.set(-sl * x, y, z);
  }
  // bones
  const bones: Record<string, THREE.Bone> = {};
  const list: THREE.Bone[] = [];
  const roots: THREE.Bone[] = [];
  for (const n of names) {
    const b = new THREE.Bone();
    b.name = n;
    const p = J.groups[n].parent;
    if (p && bones[p]) { b.position.subVectors(piv[n], piv[p]); bones[p].add(b); }
    else { b.position.copy(piv[n]); roots.push(b); }
    bones[n] = b; list.push(b);
  }
  // one merged, skinned geometry (+ a far version)
  let map: THREE.Texture | null = null;
  const geos: THREE.BufferGeometry[] = [], fars: THREE.BufferGeometry[] = [], mids: THREE.BufferGeometry[] = [];
  const tipRest: Record<string, THREE.Vector3> = {};
  const skinned = (g: THREE.BufferGeometry, bi: number): THREE.BufferGeometry => {
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    return g;
  };
  for (let bi = 0; bi < names.length; bi++) {
    const n = names[bi], src = byName.get(n);
    if (!src) continue;
    let g = src.geometry.clone();
    g.applyMatrix4(src.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.index) g = indexed(g);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!map) {
      const sm = (Array.isArray(src.material) ? src.material[0] : src.material) as THREE.MeshStandardMaterial;
      if (sm?.map) map = sm.map;
    }
    // the farthest vertex from the pivot (boom tips, knuckles, the clamp jaw)
    const pos = g.attributes.position, v = new THREE.Vector3(), best = new THREE.Vector3();
    let bd = -1;
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); const d = v.distanceToSquared(piv[n]); if (d > bd) { bd = d; best.copy(v); } }
    tipRest[n] = best.clone();
    fars.push(skinned(clusterUV(g, 0.3, 24), bi));
    mids.push(skinned(clusterUV(g, 0.16, 48), bi));
    geos.push(skinned(g, bi));
  }
  if (!map || !geos.length) return null;
  const geo = mergeGeometries(geos, false), farGeo = mergeGeometries(fars, false), midGeo = mergeGeometries(mids, false);
  if (!geo || !farGeo || !midGeo) return null;
  for (const g of geos) g.dispose();
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = new ModelMaterial(map, cel);
  mat.sat.value = id === 'PHOENIX' || id === 'KITSUNE' ? 1.15 : 1.05;
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = `teen:${id}`;
  mesh.castShadow = true; mesh.receiveShadow = true;
  for (const r of roots) mesh.add(r);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(list));
  // culling: one generous sphere around the robot and its reach (bones move the vertices)
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 6, 1.5), 13);
  const root = new THREE.Group();
  root.name = `teenRobot:${id}`;
  root.add(mesh);
  const S = TEEN_SCALE[id];
  mesh.scale.setScalar(S);
  const tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
  const farTris = (farGeo.index ? farGeo.index.count : farGeo.attributes.position.count) / 3;
  const midTris = (midGeo.index ? midGeo.index.count : midGeo.attributes.position.count) / 3;
  addLodGeo(mesh, geo, farGeo, TEEN_FAR, 'teen', midGeo, TEEN_MID);
  const rig = new Rig(id, mesh, bones, piv, J);
  const robot: TeenRobot = {
    id, root, mesh, bones, tris, midTris, farTris, mat, last: rig.P, over: rig.over, legLen: rig.legLength * TEEN_SCALE[id],
    pose: (inp) => rig.pose(inp),
    point(name, out, i = 0) {
      mesh.updateWorldMatrix(true, true);
      const tipOf = (g: string): THREE.Vector3 => { const b = bones[g]; if (!b) return mesh.getWorldPosition(out); out.copy(tipRest[g]).sub(piv[g]); return b.localToWorld(out); };
      const at = (g: string, x: number, y: number, z: number): THREE.Vector3 => { const b = bones[g]; out.set(x, y, z); return b ? b.localToWorld(out) : mesh.localToWorld(out); };
      if (name.startsWith('tip:')) return tipOf(name.slice(4));
      const M = MUZZLE[id];
      switch (name) {
        case 'alt': { const g = M.alt[((i % M.alt.length) + M.alt.length) % M.alt.length]; return tipOf(g); }
        case 'jaw': return tipOf(M.jaw);
        case 'head': return at('helm', 0, 0.8, 0.4);
        case 'chest': return at('torso', 0, 1.0, 0.8);
        case 'ring': return bones.ring ? at('ring', 0, 0, 0) : at('torso', 0, 1.5, -1.2);
        default: return mesh.getWorldPosition(out);
      }
    },
  };
  return robot;
}

/** vertex-cluster decimation that keeps the atlas right: vertices merge only when they share a `cell` (m) of space
 *  AND a 1/uvGrid cell of the atlas (plain position clustering picks one vertex's UV for a cluster spanning several
 *  atlas islands: the far robot turns grey and speckled); positions and UVs are the cluster means */
function clusterUV(src: THREE.BufferGeometry, cell: number, uvGrid: number): THREE.BufferGeometry {
  const pos = src.attributes.position, uv = src.attributes.uv, idx = src.index!;
  const key = new Map<string, number>(), remap = new Int32Array(pos.count);
  const P: number[] = [], U: number[] = [], C: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), u = uv ? uv.getX(i) : 0, v = uv ? uv.getY(i) : 0;
    const k = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)},${Math.floor(u * uvGrid)},${Math.floor(v * uvGrid)}`;
    let j = key.get(k);
    if (j === undefined) { j = C.length; key.set(k, j); P.push(0, 0, 0); U.push(0, 0); C.push(0); }
    P[j * 3] += x; P[j * 3 + 1] += y; P[j * 3 + 2] += z; U[j * 2] += u; U[j * 2 + 1] += v; C[j]++;
    remap[i] = j;
  }
  for (let j = 0; j < C.length; j++) { P[j * 3] /= C[j]; P[j * 3 + 1] /= C[j]; P[j * 3 + 2] /= C[j]; U[j * 2] /= C[j]; U[j * 2 + 1] /= C[j]; }
  const out: number[] = [];
  for (let t = 0; t < idx.count; t += 3) {
    const a = remap[idx.getX(t)], b = remap[idx.getX(t + 1)], c = remap[idx.getX(t + 2)];
    if (a !== b && b !== c && a !== c) out.push(a, b, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(out);
  g.computeVertexNormals();
  return g;
}

/** make a non-indexed geometry indexed (merge needs all alike) */
function indexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.attributes.position.count, idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** which groups the attacks come from */
const MUZZLE: Record<MachineId, { alt: string[]; jaw: string }> = {
  // the nine tail booms, fired one at a time across the fan
  KITSUNE: { alt: ['boom_4', 'boom_1', 'boom_7', 'boom_2', 'boom_6', 'boom_0', 'boom_8', 'boom_3', 'boom_5'], jaw: 'fistR' },
  // both fists (the shotgun pair)
  BEHEMOTH: { alt: ['fistR', 'fistL'], jaw: 'fistR' },
  // the crane clamp throws the rubble and is the grab
  LADON: { alt: ['grabClampL'], jaw: 'grabClampL' },
  // the right fist points the lance
  PHOENIX: { alt: ['fistR'], jaw: 'fistR' },
  // the shield's lower rim drops the mines
  ASPIDOCHELONE: { alt: ['shield'], jaw: 'fistR' },
};

// ------------------------------------------------------------------------------------------------------------------
// The rig: legs (IK), arms, torso, head, extras
// ------------------------------------------------------------------------------------------------------------------
interface Leg { side: 1 | -1; thigh: THREE.Bone; shin: THREE.Bone; ankle: THREE.Bone | null; foot: THREE.Bone; H: THREE.Vector3; A: THREE.Vector3; l1: number; l2: number; at0: number; as0: number }
const fwdAng = (dy: number, dz: number): number => Math.atan2(dz, -dy);
const sm = (x: number): number => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

class Rig {
  P: Ch = {};
  over: Ch = {};
  private legs: Leg[] = [];
  private rest = new Map<THREE.Bone, THREE.Vector3>();
  private m4 = new THREE.Matrix4(); private v = new THREE.Vector3(); private q = new THREE.Quaternion(); private e = new THREE.Euler();
  private keys: { melee: Key[]; alt: Key[] };
  private legLen = 4;
  private hold = 0; private lastT = 0; private tmp: Ch = {};
  constructor(readonly id: MachineId, readonly mesh: THREE.SkinnedMesh, readonly b: Record<string, THREE.Bone>, readonly piv: Record<string, THREE.Vector3>, J: ModelJson) {
    for (const n in b) this.rest.set(b[n], b[n].position.clone());
    for (const s of ['L', 'R'] as const) {
      const thigh = b['thigh' + s], shin = b['shin' + s], foot = b['foot' + s], ankle = b['ankle' + s] ?? null;
      if (!thigh || !shin || !foot) continue;
      const H = piv['thigh' + s], K = piv['shin' + s], A = ankle ? piv['ankle' + s] : piv['foot' + s];
      this.legs.push({ side: s === 'L' ? 1 : -1, thigh, shin, ankle, foot, H: H.clone(), A: A.clone(),
        l1: Math.hypot(K.y - H.y, K.z - H.z), l2: Math.hypot(A.y - K.y, A.z - K.z), at0: fwdAng(K.y - H.y, K.z - H.z), as0: fwdAng(A.y - K.y, A.z - K.z) });
    }
    void J;
    if (this.legs.length) this.legLen = this.legs[0].l1 + this.legs[0].l2;
    this.keys = KEYS[id];
  }
  get legLength(): number { return this.legLen; }

  pose(I: TeenIn): void {
    const P = this.P;
    for (const k in P) P[k] = 0;
    const id = this.id;
    // ---- attack / melee keys. The alternate attack eases in and out (held fire repeats it every 0.5-2 s with
    // gaps): its track is sampled while it plays, its end pose (Kitsune's aimed booms, Phoenix's pointing arm) is held
    // and released over about a second after the last shot
    const dt = clamp(I.t - this.lastT, 0, 0.1); this.lastT = I.t;
    this.hold = I.kind === 2 ? Math.min(1, this.hold + dt * 8) : Math.max(0, this.hold - dt * 1.1);
    if (I.kind === 0) {
      // round 5 (R19): a move's own track, weighted (faded out after the move); whole-turn channels unweighted
      const w = I.track ? clamp(I.trackW ?? 1, 0, 1) : 1;
      if (w < 1) {
        const T = this.tmp; for (const k in T) T[k] = 0;
        sample(I.track ?? this.keys.melee, I.u, T);
        for (const k in T) P[k] = (P[k] ?? 0) + (TURN_CH.has(k) ? T[k] : T[k] * w);
      } else sample(I.track ?? this.keys.melee, I.u, P);
    }
    if (this.hold > 0) {
      const T = this.tmp; for (const k in T) T[k] = 0;
      sample(this.keys.alt, I.kind === 2 ? I.u : 1, T);
      const w = sm(this.hold) * (I.kind === 0 ? 0 : 1);
      for (const k in T) P[k] = (P[k] ?? 0) + T[k] * w;
    }
    // how much the move owns the body (round 5: a faded track owns it less; a fast chain keeps owning it)
    const act = I.kind === 0 ? (I.track ? clamp(I.trackW ?? 1, 0, 1) * Math.min(1, 0.6 + Math.sin(Math.PI * clamp(I.u, 0, 1))) : Math.sin(Math.PI * clamp(I.u, 0, 1))) : 0;
    // ---- stance (per machine) + idle breathing
    const st = STANCE[id];
    for (const k in st) P[k] = (P[k] ?? 0) + st[k];
    const br = Math.sin(I.t * 2.1), sw = Math.sin(I.t * 1.3 + 0.7);
    const idle = 1 - I.wa;
    P.pd = (P.pd ?? 0) + 0.05 * (1 + br) * idle;
    P.wp = (P.wp ?? 0) + 1.2 * br;
    P.sL = (P.sL ?? 0) + 1.5 * br; P.sR = (P.sR ?? 0) + 1.5 * br;
    P.oL = (P.oL ?? 0) + 1.5 * br * idle; P.oR = (P.oR ?? 0) + 1.5 * br * idle;
    P.eL = (P.eL ?? 0) + 2 * br; P.eR = (P.eR ?? 0) + 2 * br;
    P.sway = sw;
    // ---- head on the sight (70 % head, 30 % torso), less while a move owns the body
    const look = 1 - 0.7 * act;
    P.hy = (P.hy ?? 0) + clamp(I.lookY, -50, 50) * 0.7 * look;
    P.wy = (P.wy ?? 0) + clamp(I.lookY, -50, 50) * 0.3 * look + I.twist;
    P.hp = (P.hp ?? 0) + clamp(I.lookP, -20, 16) * look;
    // ---- walk
    const wa = I.wa * (1 - act * (1 - clamp(I.keepWalk ?? 0, 0, 1)));
    if (wa > 0.001) {
      // round 5 (R19): the stride and the stance share come from gaitOf (a run has a flight phase), so a planted foot
      // stays put at any speed when the game advances the phase with gaitOf's rate
      const sc = TEEN_SCALE[id];
      const G = gaitOf(this.legLen, (I.speed > 0.5 ? I.speed : 3) / sc), d = G.d, TW = 2 * Math.PI;
      const S = G.S * wa;
      const lift = Math.min(1.1 - 0.2 * G.run, 0.35 + S * 0.45) * wa;
      for (const s of ['L', 'R'] as const) {
        const ph = ((I.wp + (s === 'L' ? 0 : Math.PI)) % TW + TW) % TW;
        let z: number, y: number, g: number;
        if (ph < TW * d) { z = S * (1 - 2 * ph / (TW * d)); y = 0; g = 0; }
        else { const k = (ph - TW * d) / (TW * (1 - d)); z = -S + 2 * S * sm(k); y = lift * Math.sin(Math.PI * k); g = (-18 * Math.sin(Math.PI * k) * wa + 10 * Math.sin(2 * Math.PI * k) * wa) * (1 - 0.5 * G.run); }
        P['z' + s] = (P['z' + s] ?? 0) + z; P['y' + s] = (P['y' + s] ?? 0) + y; P['g' + s] = (P['g' + s] ?? 0) + g;
      }
      // running: the arms pump harder and the body rides higher in the flight phase
      if (G.run > 0) { P.aL = (P.aL ?? 0) - 10 * G.run * Math.cos(I.wp) * wa; P.aR = (P.aR ?? 0) + 10 * G.run * Math.cos(I.wp) * wa; P.eL = (P.eL ?? 0) + 25 * G.run * wa; P.eR = (P.eR ?? 0) + 25 * G.run * wa; }
      const c = Math.cos(I.wp), sn = Math.sin(I.wp);
      const W = WALK[id];
      P.pd += W.bob * (0.5 + 0.5 * Math.cos(2 * I.wp)) * wa;  // lowest at each footfall
      P.px = (P.px ?? 0) + W.shift * sn * wa;                  // over the stance foot
      P.pr = (P.pr ?? 0) - W.roll * sn * wa;
      P.wr = (P.wr ?? 0) + W.roll * 0.6 * sn * wa;
      P.py = (P.py ?? 0) + W.twist * c * wa;                   // hips turn with the forward leg
      P.wy -= W.twist * 1.4 * c * wa;                          // shoulders counter
      P.wp += W.lean * wa;
      P.aL = (P.aL ?? 0) + (W.bias - W.arm * c) * wa; P.aR = (P.aR ?? 0) + (W.bias + W.arm * c) * wa;
      P.eL += W.arm * 0.5 * (1 - c) * 0.5 * wa; P.eR += W.arm * 0.5 * (1 + c) * 0.5 * wa;
      if (W.out) { P.oL = (P.oL ?? 0) + W.out * wa; P.oR = (P.oR ?? 0) + W.out * wa; }
      P.walk = wa; P.wph = I.wp;
    }
    // ---- the form change (round 4): a tight folded crouch (legs deep, body hunched over the knees, arms tucked
    // against the chest, head down); legs, arms and head unfold one after the other (the game's change timeline)
    {
      const fl = I.foldL ?? I.fold, fa = I.foldA ?? I.fold, fh = I.foldH ?? I.fold;
      if (fl !== 0 || fa !== 0 || fh !== 0) {
        const L = fl > 0 ? sm(fl) : fl, A = fa > 0 ? sm(fa) : fa, Hh = fh > 0 ? sm(fh) : fh;
        P.pd += this.legLen * 0.4 * Math.max(0, L); P.wp += 26 * L; P.pp = (P.pp ?? 0) + 6 * Math.max(0, L);
        P.aL = (P.aL ?? 0) + 22 * A; P.aR = (P.aR ?? 0) + 22 * A; P.eL += 90 * Math.max(0, A); P.eR += 90 * Math.max(0, A);
        P.oL = (P.oL ?? 0) - 4 * Math.max(0, A); P.oR = (P.oR ?? 0) - 4 * Math.max(0, A);
        P.hp += 28 * Hh;
        FOLD[id]?.(P, Math.max(0, L), A, Hh);
        P.fold = Math.max(0, L, A, Hh);
      }
    }
    // round 5 (R19): lean into the run / back into a skid, bank into turns (pelvis + waist; the feet stay planted)
    if (I.lean) { P.wp = (P.wp ?? 0) + I.lean * 0.8; P.pp = (P.pp ?? 0) + I.lean * 0.1; }
    if (I.bank) { P.pr = (P.pr ?? 0) + I.bank * 0.6; P.wr = (P.wr ?? 0) + I.bank * 0.4; }
    for (const k in this.over) P[k] = (P[k] ?? 0) + this.over[k];
    EXTRA[id].pre?.(P, I);
    this.apply(P, I);
  }

  private apply(P: Ch, I: TeenIn): void {
    const b = this.b, g = (k: string): number => P[k] ?? 0;
    for (const [bone, p] of this.rest) { bone.position.copy(p); bone.rotation.set(0, 0, 0); }
    const S = TEEN_SCALE[this.id];
    // holder-level: spin, lift, lunge (moves the feet too)
    // round 5 (R19): hx = a flip about the pelvis (backflip kick, the shell roll); whole turns wrap (TURN_CH)
    const hx = g('hx') % 360;
    this.mesh.rotation.set(hx * DEG, (g('hs') % 360) * DEG, 0, 'YXZ');
    let ox = 0, oy = 0, oz = 0;
    if (hx !== 0) {
      const r0 = b.skirt ? this.rest.get(b.skirt)! : this.v.set(0, 5, 0);
      const y0 = (r0.y - g('pd')) * S, z0 = r0.z * S;
      this.v.set(0, y0, z0).applyEuler(this.mesh.rotation);
      ox = -this.v.x; oy = y0 - this.v.y; oz = z0 - this.v.z;
    }
    this.mesh.position.set(ox, g('hl') + oy, g('hz') + oz);
    // pelvis
    const sk = b.skirt;
    const set = (bone: THREE.Bone | undefined, x: number, y: number, z: number, order: THREE.EulerOrder = 'YXZ'): void => { if (bone) bone.rotation.set(x * DEG, y * DEG, z * DEG, order); };
    set(sk, g('pp'), g('py'), g('pr'));
    // legs: the pelvis drops just enough for the stride (each leg reaches at most 97 % of its length)
    const tgt: THREE.Vector3[] = [];
    let drop = g('pd');
    const pz = g('pz'), px = g('px');
    for (const L of this.legs) {
      const s = L.side === 1 ? 'L' : 'R';
      const T = new THREE.Vector3(L.A.x, L.A.y + g('y' + s), L.A.z + g('z' + s));
      tgt.push(T);
      const R = 0.97 * (L.l1 + L.l2), dz = T.z - (L.H.z + pz);
      if (Math.abs(dz) < R) drop = Math.max(drop, L.H.y - T.y - Math.sqrt(R * R - dz * dz));
    }
    if (sk) sk.position.set(this.rest.get(sk)!.x + px, this.rest.get(sk)!.y - drop, this.rest.get(sk)!.z + pz);
    P.drop = drop;
    sk?.updateMatrix();
    const inv = this.m4.copy(sk ? sk.matrix : new THREE.Matrix4()).invert();
    const skp = sk ? sk.position : new THREE.Vector3();
    void skp;
    const pelvisPitch = g('pp');
    for (let i = 0; i < this.legs.length; i++) {
      const L = this.legs[i], s = L.side === 1 ? 'L' : 'R';
      const T = this.v.copy(tgt[i]).applyMatrix4(inv); // ankle target in the skirt frame
      const Hs = L.thigh.position;                    // hip in the skirt frame
      const Dy = T.y - Hs.y, Dz = T.z - Hs.z;
      let d = Math.hypot(Dy, Dz);
      d = clamp(d, Math.abs(L.l1 - L.l2) + 0.05, (L.l1 + L.l2) * 0.999);
      const aD = fwdAng(Dy, Dz);
      const ca = clamp((L.l1 * L.l1 + d * d - L.l2 * L.l2) / (2 * L.l1 * d), -1, 1);
      const aT = aD + Math.acos(ca);
      const ky = -L.l1 * Math.cos(aT), kz = L.l1 * Math.sin(aT);
      const aS = fwdAng(Dy - ky, Dz - kz);
      const dT = aT - L.at0, dS = aS - L.as0;
      const roll = g('r' + s);
      L.thigh.rotation.set(-dT, 0, roll * DEG, 'XYZ');
      L.shin.rotation.set(-(dS - dT), 0, 0);
      const keep = -(pelvisPitch * DEG) + dS; // cancels pelvis + thigh + shin pitch
      if (L.ankle) { L.ankle.rotation.set(keep, 0, -roll * DEG); L.foot.rotation.set(g('g' + s) * DEG, 0, 0); }
      else L.foot.rotation.set(keep + g('g' + s) * DEG, 0, -roll * DEG);
    }
    // torso, head
    set(b.torso, g('wp'), g('wy'), g('wr'));
    if (b.neck) { set(b.neck, g('hp') * 0.4, g('hy') * 0.4, g('hr') * 0.4); set(b.helm, g('hp') * 0.6, g('hy') * 0.6, g('hr') * 0.6); }
    else set(b.helm, g('hp'), g('hy'), g('hr'));
    // arms (R mirrors the sideways channels)
    // arms: the shoulder pad takes part of the swing (it is the shoulder's armour: an arm raised under a fixed pad
    // would pass through it), the upper arm the rest; the elbow is limited where the forearm would fold into the pad
    const AR = ARM[this.id];
    for (const s of ['L', 'R'] as const) {
      const m = s === 'L' ? 1 : -1, C = AR[s];
      const a = g('a' + s), o = Math.min(C.oMax, g('o' + s));
      const pa = C.padA * Math.max(0, a - C.padFrom), po = C.padO * o;
      P['pad' + s] = pa;
      set(b['shoulder' + s], -pa, 0, m * (po + g('s' + s) * 0.4));
      // upper arm: twist (y) about its own axis, then out (z), then forward (x): "raise sideways, then swing forward"
      const ua = b['upperArm' + s];
      if (ua) { this.e.set(-(a - pa) * DEG, m * g('t' + s) * DEG, m * (o - po) * DEG, 'XZY'); ua.quaternion.setFromEuler(this.e); }
      const eHi = Math.min(C.eMax, C.eLow + 1.2 * Math.max(0, a - 30));
      set(b['forearm' + s], -clamp(g('e' + s), C.eMin, eHi), m * g('u' + s), 0);
      set(b['fist' + s], -g('k' + s), 0, m * g('j' + s));
    }
    EXTRA[this.id].post(this.b, P, I);
    void this.q;
  }
}

/** sample a key track at u into out (smoothstep between keys; adds onto out) */
function sample(keys: Key[], u: number, out: Ch): void {
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const [u0, a] = keys[i], [u1, b] = keys[Math.min(i + 1, keys.length - 1)];
  let t = u1 > u0 ? (u - u0) / (u1 - u0) : 1;
  t = sm(t);
  const seen = new Set<string>([...Object.keys(a), ...Object.keys(b)]);
  for (const k of seen) out[k] = (out[k] ?? 0) + (a[k] ?? 0) * (1 - t) + (b[k] ?? 0) * t;
}

// ------------------------------------------------------------------------------------------------------------------
// Per machine: stance, walk numbers, extras, melee / alternate keys
//   holder: hs spin, hl lift (m), hz lunge (m)      pelvis: pd drop (m), pz / px shift (m), pp / py / pr
//   waist wp / wy / wr     head hp / hy / hr (pitch + = forward / down, yaw + = toward its left)
//   arms (s = L / R): a fwd swing, o out (abduct), t twist, e elbow bend, u forearm twist, k wrist pitch, j wrist
//   roll, s shoulder pad      legs: z / y ankle target forward / up (m), g toe down (deg), r hip roll
// ------------------------------------------------------------------------------------------------------------------
/** padA / padFrom: share of the forward swing past padFrom taken by the shoulder pad; padO: share of the swing out;
 *  eMax / eMin: elbow limits; oMax: swing-out limit; eLow: elbow limit while the arm hangs (rises by 1.2 deg per deg
 *  of forward swing past 30: a thick forearm right under the pad cuts into it when it bends with the arm down) */
interface ArmDef { padA: number; padFrom: number; padO: number; eMax: number; eMin: number; oMax: number; eLow: number }
const arm = (padA: number, padFrom: number, padO: number, eMax: number, eMin = -5, oMax = 90, eLow = 999): ArmDef => ({ padA, padFrom, padO, eMax, eMin, oMax, eLow });
const ARM: Record<MachineId, { L: ArmDef; R: ArmDef }> = {
  // the gauntlets reach up to the shutter blocks: the arm swings with the block, the elbow barely bends
  KITSUNE: { L: arm(1, 0, 0.5, 12), R: arm(1, 0, 0.5, 12) },
  // Behemoth's thick forearms start right under the shoulder armour: the elbow bends at most 20 degrees (measured:
  // past that the forearm's top cuts into the pad at any arm angle), the arm swings with the pad past 40
  BEHEMOTH: { L: arm(0.8, 40, 0.3, 20, -5, 30), R: arm(0.8, 40, 0.3, 20, -5, 30) },
  // the boom arm's dragon head sits above its elbow and right under its shoulder block: that arm moves only with its
  // block (a boom on a turret), elbow straight
  LADON: { L: arm(0.5, 50, 0.3, 60), R: arm(1, 0, 1, 0, 0, 25) },
  // the rotor hubs sit right behind the shoulder pads: the pads never swing out (the arms do, up to 55)
  PHOENIX: { L: arm(0, 0, 0, 80, -5, 55), R: arm(0, 0, 0, 80, -5, 55) },
  // the shield reaches above the left elbow: the left arm swings with its pod and keeps the elbow almost straight
  // and moves only with its pod (any bend or swing under the pod pushes the shield's top into it); the pod's own
  // swing out is held to 16 degrees (further, its inner top meets the helm)
  ASPIDOCHELONE: { L: arm(1, 0, 1, 0, 0, 16), R: arm(0.5, 50, 0.3, 60, -5, 30) },
};
const STANCE: Record<MachineId, Ch> = {
  KITSUNE: { pd: 0.05, wp: 4, hp: -3, aL: 8, aR: 8, eL: 8, eR: 8, oL: 4, oR: 4 },
  BEHEMOTH: { pd: 0.18, wp: 6, hp: -2, aL: 6, aR: 6, eL: 24, eR: 24, oL: 0, oR: 0 },
  LADON: { pd: 0.1, wp: 3, aL: 4, aR: 6, eL: 10, eR: 12 },
  PHOENIX: { pd: 0.1, wp: 3, hp: -3, aL: 6, aR: 6, eL: 16, eR: 16, oL: 3, oR: 3 },
  ASPIDOCHELONE: { pd: 0.15, wp: 3, aL: 10, aR: 6, eL: 20, eR: 12, oL: 2, oR: 3 },
};
interface WalkDef { bob: number; shift: number; roll: number; twist: number; lean: number; arm: number; bias: number; out?: number }
const WALK: Record<MachineId, WalkDef> = {
  KITSUNE: { bob: 0.22, shift: 0.18, roll: 3, twist: 7, lean: 6, arm: 22, bias: 4 },
  // Behemoth: the fists hang just over the exhaust stacks on its calves: the swing stays forward of them
  BEHEMOTH: { bob: 0.22, shift: 0.26, roll: 4.5, twist: 6, lean: 7, arm: 9, bias: 11, out: 9 },
  LADON: { bob: 0.24, shift: 0.2, roll: 3.5, twist: 5, lean: 4, arm: 14, bias: 3 },
  PHOENIX: { bob: 0.18, shift: 0.14, roll: 3, twist: 6, lean: 5, arm: 20, bias: 4 },
  ASPIDOCHELONE: { bob: 0.26, shift: 0.24, roll: 4, twist: 5, lean: 4, arm: 14, bias: 4 },
};

/** round 4: per machine extras of the folded pose (l legs, a arms, h head; 0 standing .. 1 folded) */
const FOLD: Partial<Record<MachineId, (P: Ch, l: number, a: number, h: number) => void>> = {
  // the nine booms lie back along the spine, closed
  KITSUNE: (P, _l, a) => { P.aim = (P.aim ?? 0) - 0.7 * a; P.fan = (P.fan ?? 0) - 0.25 * Math.max(0, a); },
  // wings (rotor blades) folded flat, tail boom tucked
  PHOENIX: (P, l, a) => { P.wing = (P.wing ?? 0) - 0.12 * Math.max(0, a); P.tail = (P.tail ?? 0) + 18 * l; },
  // the crane arm folds down along the body
  LADON: (P, _l, a) => { P.crane = (P.crane ?? 0) - 10 * a; },
};

interface Extra { pre?: (P: Ch, I: TeenIn) => void; post: (b: Record<string, THREE.Bone>, P: Ch, I: TeenIn) => void }
const rotAdd = (bone: THREE.Bone | undefined, x: number, y: number, z: number): void => {
  if (!bone) return;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, 'YXZ'));
  bone.quaternion.multiply(q);
};

const EXTRA: Record<MachineId, Extra> = {
  KITSUNE: {
    // the nine booms tip forward over the shoulders together on their ring (aim 0..1: the ring turns, so the booms
    // keep their spacing) and fan out on their roots (fan 0..1, each away from the centre); idle sway
    post(b, P, I) {
      const fan = (P.fan ?? 0), aim = (P.aim ?? 0), sw = P.sway ?? 0;
      rotAdd(b.ring, -aim * 32 + 2 * Math.sin(I.t * 1.4), 0, 0);
      for (let k = 0; k <= 8; k++) {
        const bone = b['boom_' + k]; if (!bone) continue;
        const f = (k - 4) / 4; // -1 right .. +1 left
        const kick = (P['kick' + k] ?? 0);
        rotAdd(bone, kick * 10, f * fan * 12, -f * fan * 14 + 1.5 * sw * f);
      }
    },
  },
  BEHEMOTH: {
    // the shoulder shields hang on hinges at the inner end of their brackets, just outside the arms. Coupled to the
    // arm: as it comes forward / up the plate swings BACK on its hinge (a cape flipping back), as it swings out or
    // back the plate lifts OUT; a 5 degree splay always keeps a gap over the fist. Limits 80 back, 60 out.
    post(b, P) {
      for (const s of ['L', 'R'] as const) {
        const m = s === 'L' ? 1 : -1;
        const a = P['a' + s] ?? 0, o = P['o' + s] ?? 0, e = P['e' + s] ?? 0;
        const back = clamp(0.8 * Math.max(0, a - 10) + 0.15 * Math.max(0, e - 40), 0, 72);
        const out = clamp(5 + 1.0 * Math.max(0, o) + 0.6 * Math.max(0, -a - 3) + 0.2 * Math.max(0, a - 30) + 0.45 * Math.max(0, a - 60) + (P['sh' + s] ?? 0), 0, 60);
        rotAdd(b['shield' + s], back + (P['pad' + s] ?? 0), 0, m * out);
        P['shBack' + s] = back; P['shOut' + s] = out;
        // the heel wheel bogie follows the shin (it would cut into the calf and the stack as the ankle turns)
        const f = b['foot' + s], w = b['wheels' + s];
        if (f && w) w.rotation.x = -1.0 * f.rotation.x;
      }
    },
  },
  LADON: {
    // the crane arm (left) swings on its hub: crane = forward swing, craneOut = out, clamp = jaw open (- closes)
    post(b, P, I) {
      const cr = P.crane ?? 0, co = P.craneOut ?? 0;
      rotAdd(b.grabArmL, -cr, 0, co + 1.5 * Math.sin(I.t * 1.1));
      rotAdd(b.grabClampL, -(P.clamp ?? 0) - cr * 0.15, 0, 0);
      // the winch drum and the dragon head stay put: the drum is not round about its pivot and the head sits right
      // under the upper arm (both cut in when turned)
      // hip fins swing out on their hinges as the thighs swing (they sit right over the thighs)
      for (const s of ['L', 'R'] as const) {
        const m = s === 'L' ? 1 : -1, th = b['thigh' + s];
        const sw = th ? Math.abs(th.rotation.x) / DEG : 0;
        const out = clamp(11 + 1.1 * sw + (P['fin' + s] ?? 0), 0, 32);
        rotAdd(b['finUpper' + s], 0, 0, m * out); rotAdd(b['finLower' + s], 0, 0, m * out);
      }
    },
  },
  PHOENIX: {
    // rotor blades as wings: wing 0..1 spreads them; crest via the head; calf fans turn
    post(b, P, I) {
      const w = P.wing ?? 0, sw = P.sway ?? 0;
      // both blades of a hub turn together about the hub's spin axis (z): they never cross each other, and the hub
      // drum itself (not round about its pivot) stays put
      const ang = clamp(w * 42 + 2 * sw, -5, 55) * DEG;
      for (let k = 0; k <= 3; k++) {
        const bone = b['blade_' + k]; if (!bone) continue;
        const m = k >= 2 ? -1 : 1;
        const r0 = bone.position; // rest offset from the hub pivot (positions were reset to rest this frame)
        const c = Math.cos(m * ang), sn = Math.sin(m * ang);
        bone.position.set(r0.x * c - r0.y * sn, r0.x * sn + r0.y * c, r0.z);
        rotAdd(bone, 0, 0, m * ang / DEG);
      }
      // the tail boom hangs from the torso down between the thighs: it keeps the pelvis' turn, not the torso's
      if (b.tailBoom && b.torso) { b.tailBoom.quaternion.copy(b.torso.quaternion).invert(); rotAdd(b.tailBoom, clamp(7 + 9 * I.wa + (P.tail ?? 0) + 2 * sw - (P.pp ?? 0), -10, 60), 0, 0); }
      rotAdd(b.fanL, 0, 0, (I.t * 200) % 360); rotAdd(b.fanR, 0, 0, -(I.t * 200) % 360);
    },
  },
  ASPIDOCHELONE: {
    // the shield turns on its strap, limited to -6 .. +28 deg (measured: turning it toward -y pushes it into the left
    // fist from about -15; +28 is clear), the fin flares
    post(b, P, I) {
      const turn = clamp(P.shTurn ?? 0, -6, 28), tilt = clamp(P.shTilt ?? 0, -20, 20);
      P.shTurnApplied = turn;
      rotAdd(b.shield, tilt, turn, 0);
      // round 5 (R19): the shield throw: the shield leaves the arm and flies shFly m straight ahead of the robot
      // (spinning shSpin deg about its upright axis), then comes back
      const fly = P.shFly ?? 0, mesh = b.skirt?.parent;
      if (fly > 0.01 && b.shield?.parent && mesh) {
        mesh.updateWorldMatrix(true, true);
        const qm = mesh.getWorldQuaternion(new THREE.Quaternion()), qf = b.shield.parent.getWorldQuaternion(new THREE.Quaternion());
        const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(qm).applyQuaternion(qf.invert());
        b.shield.position.addScaledVector(dir, fly / TEEN_SCALE.ASPIDOCHELONE);
        b.shield.position.y += 0;
        rotAdd(b.shield, 0, (P.shSpin ?? 0) % 360, 0);
      }
      rotAdd(b.finR, 0, 0, -(P.fin ?? 0) - 3 * (P.sway ?? 0));
      rotAdd(b.propL, 0, 0, (I.t * 120) % 360); rotAdd(b.propR, 0, 0, -(I.t * 120) % 360);
    },
  },
};

const KEYS: Record<MachineId, { melee: Key[]; alt: Key[] }> = {
  // pounce + three rakes (hits 0.40 / 0.52 / 0.64), booms fan wide through the pounce, spring clear
  KITSUNE: {
    melee: [[0, {}],
      [0.2, { pd: 0.9, pp: 8, wp: 14, hp: -10, aL: 40, aR: 40, oL: 15, oR: 15, eL: 10, eR: 10, fan: 0.6, zL: 0.6, zR: -0.6 }],
      [0.32, { hl: 1.4, hz: 1.6, pp: 10, wp: 16, hp: -14, aL: 140, aR: 140, oL: 20, oR: 20, fan: 1.2, zL: 1.0, zR: 0.4, yR: 0.8 }],
      [0.4, { hl: 0.6, hz: 2.2, pp: 6, wp: 12, wy: -22, hp: -10, aL: 130, aR: 15, oL: 20, oR: 8, fan: 1.2, zL: 0.9 }],
      [0.52, { hz: 2.3, pp: 6, wp: 12, wy: 22, hp: -10, aL: 15, aR: 130, oL: 8, oR: 20, fan: 1.2, zR: 0.9 }],
      [0.64, { hz: 2.4, pd: 0.5, pp: 6, wp: 14, wy: -20, hp: -14, aL: 60, aR: 0, oL: 12, oR: 8, fan: 1.2, zL: 0.9 }],
      [0.78, { hl: 1.2, hz: 0.6, pd: 0.4, wp: -6, aL: 25, aR: 25, oL: 10, oR: 10, fan: 0.5, zL: -0.6, zR: -0.8, yL: 0.6, yR: 0.6 }],
      [1, {}]],
    alt: [[0, { aim: 1, fan: 0.5 }], [0.12, { aim: 1.15, fan: 0.5, wp: -4, kick4: 1 }], [0.4, { aim: 1, fan: 0.5 }], [1, { aim: 1, fan: 0.5 }]],
  },
  // horn gore (0.30): head drops then drives up and forward; uppercut (0.62): right arm winds back and swings up
  BEHEMOTH: {
    melee: [[0, {}],
      [0.16, { pd: 0.5, wp: 20, hp: 16, aL: 20, aR: 20, eL: 40, eR: 40, zL: 0.5, zR: -0.5 }],
      [0.3, { pz: 1.4, hl: 0.3, wp: -10, hp: -16, aL: 6, aR: 6, eL: 50, eR: 50, zL: 1.2, zR: -0.6 }],
      [0.42, { pd: 0.6, wp: 14, wy: 26, aR: -15, eR: 30, oR: -4, aL: 30, eL: 30, zL: 0.6, zR: -0.6 }],
      [0.62, { pz: 0.8, hl: 0.4, wp: -12, wy: -22, aR: 108, eR: 20, oR: -14, aL: 14, eL: 30, hp: -6, zL: 0.4, zR: 0.6 }],
      [0.8, { wp: -4, wy: -10, aR: 60, eR: 40, oR: -8, aL: 10, eL: 30 }],
      [1, {}]],
    alt: [[0, {}], [0.1, { aL: 64, aR: 64, eL: -4, eR: -4, wp: -6, pz: -0.5 }], [0.3, { aL: 58, aR: 58, eL: 6, eR: 6, wp: -2 }], [1, {}]],
  },
  // crane grab: the crane arm swings out and forward (0.20), clamps (0.30), squeezes (0.48), tears back (0.70)
  LADON: {
    melee: [[0, {}],
      [0.2, { crane: 75, craneOut: 8, clamp: -25, wp: 12, wy: -10, pz: 0.8, aR: 20, eR: 30, zL: 0.8 }],
      [0.3, { crane: 82, craneOut: 6, clamp: 20, wp: 14, wy: -12, pz: 1.0, aR: 20, eR: 30, zL: 1.0 }],
      [0.48, { crane: 80, craneOut: 4, clamp: 30, wp: 12, wy: -14, pz: 0.9, wr: 4, aR: 30, eR: 40, zL: 1.0 }],
      [0.7, { crane: 35, craneOut: 22, clamp: 30, wp: -12, wy: 24, pz: -0.8, aR: 0, oR: 12, oL: 10, zL: 0.4, zR: -0.8 }],
      [0.85, { crane: 15, craneOut: 8, clamp: 5, wp: -4, wy: 8 }],
      [1, {}]],
    alt: [[0, {}], [0.12, { crane: -35, craneOut: 10, clamp: 20, wp: -6, wy: 14 }], [0.35, { crane: 95, craneOut: 4, clamp: -25, wp: 10, wy: -12, pz: 0.5 }], [0.7, { crane: 30, clamp: -10 }], [1, {}]],
  },
  // dive kick (0.40): body tips back, right leg drives forward; wing slash (0.72): a full turn with the wings spread
  PHOENIX: {
    melee: [[0, {}],
      [0.18, { pd: 0.7, wp: 16, aL: 30, aR: 30, eL: 60, eR: 60, wing: 0.6, zL: 0.4, zR: -0.4, tail: 12 }],
      [0.4, { wp: -16, pp: -14, hp: 10, zR: 3.4, yR: 3.2, gR: -30, zL: -0.6, aL: -30, aR: -40, eL: 40, eR: 30, oL: 20, oR: 20, wing: 1, tail: 32 }],
      [0.52, { wp: 6, zR: 0.8, yR: 0.6, wing: 0.8 }],
      [0.7, { hs: 200, wr: -8, oL: 52, oR: 52, eL: 10, eR: 10, aL: 10, aR: 10, wing: 1.3, hp: 14 }],
      [0.82, { hs: 330, oL: 35, oR: 35, wing: 1, hp: 6 }],
      [1, { hs: 360 }]],
    alt: [[0, { aR: 82, eR: 4, oR: 4, wy: -8 }], [0.08, { aR: 86, eR: 0, oR: 4, wp: -5, wy: -8, pz: -0.3 }], [0.5, { aR: 80, eR: 8, wy: -6 }], [1, { aR: 78, eR: 10, wy: -6 }]],
  },
  // shell bash (0.30): the shield arm drives forward, the body behind it; spin (0.70): a full turn, shield out
  ASPIDOCHELONE: {
    melee: [[0, {}],
      [0.15, { pd: 0.4, wy: 20, py: 6, aL: -12, oL: 8, hp: 10, zL: -0.3, zR: 0.3 }],
      [0.3, { hs: -36, pz: 1.8, py: -10, wy: -16, wp: 10, aL: 35, oL: 6, shTurn: 12, hp: -8, zL: 1.0, zR: -0.6, fin: 10 }],
      [0.42, { hs: -12, pz: 0.4, aL: 20, shTurn: 6 }],
      [0.7, { hs: 220, wr: 6, aL: 15, oL: 26, oR: 24, eR: 20, fin: 12 }],
      [0.86, { hs: 340, oL: 15, oR: 10, fin: 5 }],
      [1, { hs: 360 }]],
    alt: [[0, {}], [0.12, { aL: 30, oL: 6, wp: 8, shTilt: -12, hp: 8 }], [0.4, { aL: 26, wp: 6 }], [1, {}]],
  },
};
