/**
 * Military standing-form models (cast=mil only): each machine's STANDING form drawn with a real model,
 * `assets/play/mil/<m>-stand.glb` + `<m>-stand.json` (tools/blender/mil_stand_model.py), in place of the code-built
 * modules + standkit pieces. Missing / broken file = the code-built form stays for that machine (one console.info).
 *
 * The GLB is a node tree with the pivots at the node origins (pelvis > torso > head, arms; pelvis > legs, plus each
 * machine's extras: tail, mortars, boom, wings, shell), every node at identity rotation at rest, in the CHASSIS frame of
 * the standing form (metres, +z forward, +x its own left, soles on y = 0; scaled to the code-built form's height), so the
 * rig turns the glTF nodes themselves (one shared ModelMaterial, as miltitan/rig.ts treats TITAN).
 *
 * Driven by the SAME Pose channels as the code-built form (machines/forms.ts `Pose`, the consistency pass), computed by
 * machines/index.ts poseForm (moves, walk, idle, look, rest stance), so every move in milstyles.ts / milbrawl.ts, the
 * walk, the flinch, block, dash and first person play unchanged:
 *   bp / by / br   the torso about its waist (a turn past 45 deg turns the whole model: spins)
 *   dy / dz        the pelvis (the legs reach their feet back to the ground by two-bone IK)
 *   al / ar, alr / arr, el / er    shoulder pitch / roll, elbow (Phoenix: wing flap, Aspidochelone: hind legs, see LIMB)
 *   ll / lr, kl / kr               hip pitch, knee (feet planted by IK unless the leg strikes or swings)
 *   hp / hy        head;  tp  tail (per machine scale)
 * plus `fold` 0..1: the crouch it unfolds from during the stand-up (machines/index.ts, the second half of the change).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CelUniforms } from '../../gfx/materials';
import { ModelMaterial } from '../../gfx/modelMaterial';
import type { MachineId } from '../types';
import type { Pose } from './forms';

const DEG = Math.PI / 180;
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
export const MIL_STAND_NAME: Record<MachineId, string> = {
  KITSUNE: 'kitsune', BEHEMOTH: 'behemoth', LADON: 'ladon', PHOENIX: 'phoenix', ASPIDOCHELONE: 'aspidochelone',
};
export const MIL_STAND_DIR = 'assets/play/mil';
/** which model sidecars the build carries (names only, nothing bundled): no request for a model the build lacks */
const SIDE = import.meta.glob('../../../public/assets/play/mil/*-stand.json', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const HAVE = new Set(Object.keys(SIDE).map((k) => k.slice(k.lastIndexOf('/') + 1)));
export const milStandFiles = (): string[] => [...HAVE];

/** per machine: the model's own rest correction on top of the code-built form's stance (the Tripo models stand in an
 *  A-pose, arms out about 35 deg); tail channel scale (up / down); the crouch it unfolds from */
interface Tune { rest: Partial<Pose>; tailUp: number; tailDown: number; crouch: number }
const TUNE: Record<MachineId, Tune> = {
  KITSUNE: { rest: { alr: -22, arr: 22 }, tailUp: 2, tailDown: 0.6, crouch: 0.32 },
  BEHEMOTH: { rest: { alr: -8, arr: 8 }, tailUp: 1, tailDown: 1, crouch: 0.3 },
  LADON: { rest: { alr: -20, arr: 20 }, tailUp: 1, tailDown: 1, crouch: 0.3 },
  PHOENIX: { rest: { alr: -20, arr: 20 }, tailUp: 1, tailDown: 1, crouch: 0.3 },
  ASPIDOCHELONE: { rest: { alr: -10, arr: 10 }, tailUp: 1, tailDown: 1, crouch: 0.25 },
};
/** first person: the groups hidden while the camera sits over the head (the eye is json fpEye, over the head's top) */
const FP_HIDE: Record<MachineId, string[]> = {
  KITSUNE: ['head'], BEHEMOTH: ['head'], LADON: ['head', 'boom'], PHOENIX: ['head', 'wingL', 'wingR'], ASPIDOCHELONE: ['head'],
};
/** first-person eye overrides (model frame, rides the torso): Aspidochelone's head sits under the shell's front lip,
 *  so its eye goes up over the lip and forward, where the code-built form's was (milstyles MIL_EYE) */
const FP_EYE_AT: Partial<Record<MachineId, [number, number, number]>> = { ASPIDOCHELONE: [0, 9.0, 3.6] };
const NO_SHADOW = new Set(['armL_fore', 'armR_fore', 'tail', 'wingL', 'wingR']);
/** colour grade on the model's atlas (saturation, base multiplier) */
const MIL_GRADE: Record<MachineId, { sat: number; k: number }> = {
  KITSUNE: { sat: 1.6, k: 0.68 }, BEHEMOTH: { sat: 1.5, k: 0.7 }, LADON: { sat: 1.5, k: 0.7 }, PHOENIX: { sat: 1.4, k: 0.72 }, ASPIDOCHELONE: { sat: 1.3, k: 0.74 },
};
/** where named points ride */
const POINT_NODE: Record<string, string> = {
  soleL: 'legL_lower', soleR: 'legR_lower', fistL: 'armL_fore', fistR: 'armR_fore', handL: 'armL_fore', handR: 'armR_fore',
  head: 'head', eye: 'head', muzzle: 'head', chest: 'torso', fpEye: 'torso',
};

interface GroupJson { parent: string | null; pivot: [number, number, number]; tris?: number }
interface ModelJson { groups: Record<string, GroupJson>; points: Record<string, number[] | number[][]>; height_m?: number; tris?: number }
interface Leg { side: 'L' | 'R'; thigh: THREE.Object3D; shin: THREE.Object3D; l1: number; l2: number; a1: number; a2: number; hip: THREE.Vector3; sole: THREE.Vector3; lat0: number }

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

export class MilRobot {
  readonly root = new THREE.Group();
  readonly id: MachineId;
  nodes: Record<string, THREE.Object3D> = {};
  pivots: Record<string, THREE.Vector3> = {};
  pts: Record<string, THREE.Vector3> = {};
  /** extra point lists (tail tips ...), model frame, with the node they ride */
  lists: Record<string, { node: string; at: THREE.Vector3[] }> = {};
  tris = 0; meshes = 0; bytes = 0; height = 10;
  /** the last pose applied (tests / stills) */
  last: Pose | null = null;
  private restPos: Record<string, THREE.Vector3> = {};
  private legs: Leg[] = [];
  private headHidden = false;

  constructor(id: MachineId) { this.id = id; this.root.name = `mil-stand:${id}`; }

  /** pose from the code-built form's channels (already summed by poseForm), fold 0..1 = the stand-up crouch */
  pose(P0: Pose, fold = 0): void {
    const N = this.nodes, T = TUNE[this.id];
    const P = { ...P0 };
    for (const k in T.rest) P[k as keyof Pose] += T.rest[k as keyof Pose] ?? 0;
    if (fold > 0) {
      // the crouch it unfolds from: down on bent knees, hunched, arms tucked, head down
      const f = fold;
      P.dy -= T.crouch * this.legLen() * f; P.bp += 24 * f; P.hp += 20 * f;
      P.al += (-30 - P.al) * f; P.ar += (-30 - P.ar) * f; P.el += (95 - P.el) * f; P.er += (95 - P.er) * f;
      P.alr += (T.rest.alr ?? 0) * 0.4 * f; P.arr += (T.rest.arr ?? 0) * 0.4 * f;
      P.tp -= 20 * f;
    }
    // Phoenix: the code-built form has no arms (al / alr pitch and roll its wing bar, el / er flap the outer wings):
    // on the model both arms take the wing bar's swing (mirrored) with a guard bend, and el / er flap the wings
    let flapL = 0, flapR = 0;
    if (this.id === 'PHOENIX') { flapL = P.el; flapR = P.er; P.ar = P.al; P.arr = -P.alr; P.el = 35; P.er = 35; }
    this.last = P;
    for (const n in N) { N[n].position.copy(this.restPos[n]); N[n].rotation.set(0, 0, 0); }
    const rot = (o: THREE.Object3D | undefined, p: number, y: number, r: number): void => { if (o) { _e.set(p * DEG, y * DEG, r * DEG, 'YXZ'); o.quaternion.setFromEuler(_e); } };
    // whole-body turn past 45 deg (spins) turns the pelvis and everything on it; the torso takes the rest
    const by = clamp(P.by, -45, 45), extra = P.by - by;
    const pel = N.pelvis;
    rot(pel, 0, extra, 0);
    pel.position.y += P.dy; pel.position.z += P.dz;
    rot(N.torso, P.bp, by, P.br);
    rot(N.head, P.hp, P.hy, 0);
    rot(N.armL_upper, P.al, 0, P.alr); rot(N.armR_upper, P.ar, 0, P.arr);
    rot(N.armL_fore, -P.el, 0, 0); rot(N.armR_fore, -P.er, 0, 0);
    if (N.wingL) rot(N.wingL, 0, 0, flapL);
    if (N.wingR) rot(N.wingR, 0, 0, -flapR);
    if (N.tail) { const t = P.tp >= 0 ? P.tp * T.tailUp : P.tp * T.tailDown; rot(N.tail, t, 0, 0); }
    this.legsIK(P);
    for (const n of FP_HIDE[this.id]) if (N[n]) N[n].scale.setScalar(this.headHidden ? 0.001 : 1);
  }

  private legLen(): number { const L = this.legs[0]; return L ? L.l1 + L.l2 : 5; }

  /** two-bone IK per leg in its sagittal plane (the foot is part of the shin; the sole is the effector). The target is
   *  where the leg's own channels put the foot with the hips at rest (hip pitch ll, and the knee bend beyond the support
   *  bend a crouch asks for: a kick, the walk's lifted foot), so the planted feet stay put while the pelvis drops,
   *  rises or lunges, and a striking leg still swings out */
  private legsIK(P: Pose): void {
    const pel = this.nodes.pelvis;
    pel.updateMatrix();
    const inv = _q.copy(pel.quaternion).invert();
    for (const L of this.legs) {
      const ll = (L.side === 'L' ? P.ll : P.lr) * DEG;
      const kn = L.side === 'L' ? P.kl : P.kr;
      const support = 10 + 45 * Math.max(0, -P.dy);
      const k = Math.max(0, kn - support) * DEG;
      // FK foot with the hips at rest (pelvis frame = model frame at rest, the hip at L.hip + pelvis pivot)
      const ta = L.a1 - ll, sa = L.a2 - ll - k; // angles from straight down, + forward (z); the knee swings the shin back
      const hipRest = _v3.copy(L.hip).add(this.restPos.pelvis);
      const target = _v.set(L.sole.x, hipRest.y - L.l1 * Math.cos(ta) - L.l2 * Math.cos(sa), hipRest.z + L.l1 * Math.sin(ta) + L.l2 * Math.sin(sa));
      // its Euler YXZ yaw (spins) turns the target with the pelvis
      if (pel.rotation.y !== 0) { const ex = this.restPos.pelvis; target.sub(_v2.set(ex.x, 0, ex.z)).applyAxisAngle(_v2.set(0, 1, 0), pel.rotation.y).add(_v2.set(ex.x, 0, ex.z)); }
      target.y = Math.max(target.y, L.sole.y);
      const hip = _v2.copy(L.hip).applyMatrix4(pel.matrix);
      const d = target.sub(hip).applyQuaternion(inv);
      const dy = d.y, dz = d.z;
      let D = Math.hypot(dy, dz);
      D = clamp(D, Math.abs(L.l1 - L.l2) + 0.05, (L.l1 + L.l2) * 0.9995);
      const phi = Math.atan2(dz, -dy);
      const al = Math.acos(clamp((L.l1 * L.l1 + D * D - L.l2 * L.l2) / (2 * L.l1 * D), -1, 1));
      const be = Math.acos(clamp((L.l2 * L.l2 + D * D - L.l1 * L.l1) / (2 * L.l2 * D), -1, 1));
      const tA = phi + al, sA = phi - be; // knees forward
      L.thigh.rotation.set(-(tA - L.a1), 0, Math.atan2(d.x - L.lat0, Math.max(1, Math.hypot(dy, dz))));
      L.shin.rotation.set(-((sA - L.a2) - (tA - L.a1)), 0, 0);
    }
  }

  /** a named point in WORLD space (i: which of a list, e.g. tail tips) */
  point(name: string, out = new THREE.Vector3(), i = 0): THREE.Vector3 {
    this.root.updateWorldMatrix(true, true);
    const ls = this.lists[name];
    if (ls && ls.at.length) { const p = ls.at[((i % ls.at.length) + ls.at.length) % ls.at.length]; return this.nodes[ls.node].localToWorld(out.copy(p).sub(this.pivots[ls.node])); }
    const node = POINT_NODE[name] ?? (this.pts[name] ? this.ownNode(name) : undefined), p = this.pts[name];
    if (!node || !p || !this.nodes[node]) return this.root.getWorldPosition(out);
    if (name === 'head' || name === 'eye' || name === 'muzzle') {
      // measured on the full-size head (first person shrinks it)
      const h = this.nodes.head, s = h.scale.x;
      if (s !== 1) { h.scale.setScalar(1); h.updateMatrixWorld(true); }
      h.localToWorld(out.copy(p).sub(this.pivots.head));
      if (s !== 1) { h.scale.setScalar(s); h.updateMatrixWorld(true); }
      return out;
    }
    return this.nodes[node].localToWorld(out.copy(p).sub(this.pivots[node]));
  }
  /** the node a machine-specific point rides (json point name prefix = group name, e.g. 'mortarL' on torso) */
  private ownNode(name: string): string | undefined { return MIL_POINT_NODE[this.id]?.[name]; }
  has(name: string): boolean { return !!this.pts[name] || !!this.lists[name]; }
  /** first person: the head hidden (the camera sits over it) */
  hideHead(on: boolean): void {
    this.headHidden = on;
    for (const n of FP_HIDE[this.id]) if (this.nodes[n]) this.nodes[n].scale.setScalar(on ? 0.001 : 1);
  }
  /** the body's facing (world quaternion of the torso) */
  bodyQuat(out: THREE.Quaternion): THREE.Quaternion { this.root.updateWorldMatrix(true, true); return (this.nodes.torso ?? this.root).getWorldQuaternion(out); }

  async load(cel: CelUniforms): Promise<boolean> {
    const base = `${MIL_STAND_DIR}/${MIL_STAND_NAME[this.id]}-stand`;
    if (!HAVE.has(`${MIL_STAND_NAME[this.id]}-stand.json`)) return false;
    const [jr, gr] = await Promise.all([fetch(`${base}.json`), fetch(`${base}.glb`)]);
    if (!jr.ok || !gr.ok) return false;
    if ((jr.headers.get('content-type') ?? '').includes('html') || (gr.headers.get('content-type') ?? '').includes('html')) return false;
    let J: ModelJson;
    try { J = JSON.parse(await jr.text()) as ModelJson; } catch { return false; }
    if (!J.groups || !J.points) return false;
    const buf = await gr.arrayBuffer();
    if (buf.byteLength < 12 || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') return false;
    this.bytes = buf.byteLength;
    const gltf = await new GLTFLoader().parseAsync(buf, `${MIL_STAND_DIR}/`);
    const root = gltf.scene;
    let map: THREE.Texture | null = null;
    root.traverse((x) => {
      if (J.groups[x.name]) this.nodes[x.name] = x;
      const m = x as THREE.Mesh;
      if (m.isMesh) {
        const sm = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
        if (!map && sm?.map) map = sm.map;
        if (!this.nodes[x.name] && m.parent && J.groups[m.parent.name]) this.nodes[m.parent.name] = m.parent;
      }
    });
    for (const n of ['pelvis', 'torso', 'head', 'armL_upper', 'armL_fore', 'armR_upper', 'armR_fore', 'legL_upper', 'legL_lower', 'legR_upper', 'legR_lower']) {
      if (!this.nodes[n]) { console.info(`machines: ${base}.glb has no group ${n}, code-built standing form`); return false; }
    }
    if (!map) return false;
    (map as THREE.Texture).colorSpace = THREE.SRGBColorSpace; (map as THREE.Texture).anisotropy = 4;
    const mat = new ModelMaterial(map, cel);
    // the Tripo atlases are pale, low-saturation olive: under the game's sun and toon ramp they read grey-white next to
    // the code-built olive; a little more saturation and a darker base bring the muddy olive back (no repaint)
    mat.sat.value = MIL_GRADE[this.id].sat; mat.color.setScalar(MIL_GRADE[this.id].k);
    let tris = 0, meshes = 0;
    root.traverse((x) => {
      const m = x as THREE.Mesh;
      if (!m.isMesh) return;
      const old = m.material as THREE.Material; if (old !== mat) old.dispose?.();
      // (budget: the forearms and the thin extras cast no shadow, as the code-built form's lower segments; the legs do)
      const grp = J.groups[m.name] ? m.name : m.parent?.name ?? '';
      m.material = mat; m.castShadow = !NO_SHADOW.has(grp); m.receiveShadow = true; m.frustumCulled = false; meshes++;
      const g = m.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    });
    this.tris = tris; this.meshes = meshes;
    for (const n in J.groups) this.pivots[n] = new THREE.Vector3(...J.groups[n].pivot);
    for (const n in this.nodes) { const x = this.nodes[n]; x.rotation.set(0, 0, 0); x.scale.set(1, 1, 1); this.restPos[n] = x.position.clone(); }
    const fe = FP_EYE_AT[this.id];
    if (fe) J.points.fpEye = fe;
    for (const k in J.points) {
      const v = J.points[k];
      if (Array.isArray(v[0])) {
        const node = k.endsWith('Tips') ? k.slice(0, -4) : (MIL_POINT_NODE[this.id]?.[k] ?? 'torso');
        if (this.nodes[node]) this.lists[k.endsWith('Tips') ? k.slice(0, -4) : k] = { node, at: (v as number[][]).map((a) => new THREE.Vector3(...a)) };
      } else this.pts[k] = new THREE.Vector3(...(v as number[]));
    }
    // legs: lengths and rest angles in the sagittal (y, z) plane; the effector is the sole (the foot is in the shin)
    for (const side of ['L', 'R'] as const) {
      const hipP = this.pivots[`leg${side}_upper`], kneeP = this.pivots[`leg${side}_lower`], sole = this.pts[`sole${side}`];
      const r1 = kneeP.clone().sub(hipP), r2 = sole.clone().sub(kneeP);
      this.legs.push({ side, thigh: this.nodes[`leg${side}_upper`], shin: this.nodes[`leg${side}_lower`], l1: Math.hypot(r1.y, r1.z), l2: Math.hypot(r2.y, r2.z),
        a1: Math.atan2(r1.z, -r1.y), a2: Math.atan2(r2.z, -r2.y), hip: hipP.clone().sub(this.pivots.pelvis), sole: sole.clone(), lat0: sole.x - hipP.x });
    }
    this.root.add(root);
    this.height = J.height_m ?? 10;
    void _q2;
    return true;
  }
}

/** machine-specific points (json name -> the group it rides); lists of points (arrays) default to the torso */
export const MIL_POINT_NODE: Partial<Record<MachineId, Record<string, string>>> = {
  BEHEMOTH: { mortarL: 'torso', mortarR: 'torso', mortars: 'torso' },
  LADON: { hook: 'armL_fore', jaw: 'armR_fore', boomTip: 'boom' },
  PHOENIX: { gun: 'torso' },
  ASPIDOCHELONE: { gun: 'head' },
};

/** load one machine's model; null when the build lacks it or it is broken (the code-built form stays) */
export async function loadMilRobot(id: MachineId, cel: CelUniforms): Promise<MilRobot | null> {
  const r = new MilRobot(id);
  try { if (!(await r.load(cel))) return null; } catch (e) { console.info(`machines: mil standing model ${id} not used (${String(e)})`); return null; }
  return r;
}
