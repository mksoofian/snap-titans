/**
 * CHIMERA, the living beast (combine + chimera owner, 28 Nov). The 35 modules sit at their COMBOS.CHIMERA_V2
 * placements (read at run time through placeForm) under one root, split into animated groups:
 *   body  (bob, sway, lunge, crouch)   -> everything not listed below rides it
 *   4 legs (pivot at the hip, two angles solved each tick so a planted paw stays exactly where it landed)
 *       forelegs beh.track + paw kit.bogie, hind legs asp.cradle + foot lad.stab (paired by side, not by inst)
 *   head  (kit.core, kit.mask; yaw toward the Ridgeback, pitch down to charge) -> jaw (lad.grab + chin gun phx.gun)
 *   tail  (lad.boom, phx.tail, kit.tail; yaw sway only, so the faces that touch by design never cross)
 *   per-module touches: carapace wings breathe about their inner edge, tusks lift for the strike, guns recoil.
 * Gait: a heavy lateral-sequence walk (LH LF RH RF), duty 0.75, phase advanced by distance travelled so paws never
 * slide in a straight line; swing paws lift on an arc and land on a point predicted from the body's motion. At rest
 * a foot that is far from its stance point steps back in (settle). The hand-over from the combine starts at the exact
 * placement pose and every amplitude eases in from zero (no pop).
 * Moves: walk/turn, fire (cannons + mortars, recoil, alternating), charge (head low, jaw open, bites shut on
 * chimera.pin), brace (crouch), and the BREAKER STRIKE: a five-step charge-up crouch (1.0 s) then a lunge (0.4 s) that
 * drives the tusks and jaw onto the core; emits strike.start (the game emits the five strike.pulse and strike.hit at
 * the times strike() returns, as the contract says).
 * Real model (29 Nov): chimera-model.glb (model.ts) replaces the kit once loaded (adoptModel, below); chimerakit=1 or a
 * missing file keeps the kit. See docs/play.md "CHIMERA model".
 */
import * as THREE from 'three';
import { COMBOS } from '../../sandbox/data';
import { boxDepth, placeForm, worldBoxes, worldCorners, type WorldPiece } from '../../sandbox/measure';
import type { Mat3 } from '../../sandbox/math';
import type { ChimeraLike, ChimeraMoves, ChimeraRig, ModuleKey, PlayCtx } from '../types';
import { RigMaterial } from '../../gfx/materials';
import { addShadowLod, simplify } from '../machines/lod';
import { TEEN } from '../cast';
import { KIT_HIDE, KIT_PARTS, buildChimeraKit, type KitPart } from './kit';
import { legShape, loadChimeraModel, surfaceHit, topCentre, type ChimeraModel, type LegShape } from './model';
import { ModelMaterial } from '../../gfx/modelMaterial';
import { paintChimera, type ChimeraPaint } from './teenpaint';
import { CHIM_MELEE } from '../game/rules';

const DEG = Math.PI / 180;
export const CHIMERA = {
  fwd: 9, back: 5, turn: 40 * DEG, fireGap: 0.5, chargeTime: 2.5, chargeSpeed: 20, chargeCd: 6, integrity: 300,
  head: [0, 6.5, 12.5] as [number, number, number],
  /** strike: wind-up (five steps) then lunge, seconds */
  strikeWind: 1.0, strikeLunge: 0.4,
  /** gait */
  stroke: 3.6, duty: 0.75, lift: 0.9, settle: 0.4,
  /** hand-over: amplitudes ease in over this (s) */
  wake: 0.8,
} as const;

/** round 4 integrator (TEEN): points measured on chimera-teen.glb (beast frame, m; probes in .work/round4/integrate/js):
 *  the fox's mouth (the bite point, headPos), its eyes [x centre, y, z, half spacing] (the head is modelled 0.43 m to
 *  the beast's right), the left gun pod's front (the right one mirrored), spots on the shell (guard shimmer) and the
 *  Ridgeback keep-off distance (centre to centre: half its body 6.6 m + the beast's half length without the fan) */
export const TEEN_PTS = {
  mouth: [-0.43, 9.2, 7.9] as [number, number, number],
  eye: [-0.43, 10.75, 7.25, 0.5] as [number, number, number, number],
  pod: [6.2, 11.1, 2.3] as [number, number, number],
  shell: [[3.6, 11.6, -1], [-3.6, 11.6, -1], [0, 13.2, -1], [2.6, 12.2, 3.2], [-2.6, 12.2, 3.2], [0, 12.4, -5.2]] as [number, number, number][],
  bodyR: 16,
};
/** the teen fan is modelled spreading out to the beast's right; turned about its root (the long axis) it stands up
 *  behind the shell, centred (rad, + = the right-hand booms swing up) */
const FAN_ROLL = -Number(new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('fanroll') ?? 55) * Math.PI / 180;

type LegName = 'LF' | 'RF' | 'LH' | 'RH';
interface Member { key: ModuleKey; pos: THREE.Vector3; quat: THREE.Quaternion; knee: number }
interface Leg {
  name: LegName; group: THREE.Group; hip: THREE.Vector3; foot: Member; leg: Member; offset: number;
  footRest: THREE.Vector3; // body frame
  planted: THREE.Vector3;  // world
  swingFrom: THREE.Vector3; swinging: boolean; s: number; cur: THREE.Vector3; lift: number; rise: number; swingTo: THREE.Vector3; aimLocked: boolean;
  /** fixer 2: last tick's hip pitch, roll and slide (rate limits) and the leg's reach from the hip (m) */
  pth: number; pph: number; psl: number; reach: number;
}

export function createChimera(ctx: PlayCtx): ChimeraLike {
  const root = new THREE.Group();
  root.name = 'chimera';
  root.visible = false;
  ctx.scene.add(root);
  const body = new THREE.Group(); body.name = 'chimera-body'; root.add(body);

  // ---- rest placements from the sandbox (beast frame)
  const wps = placeForm(COMBOS.CHIMERA_V2.placements);
  const rest: Record<ModuleKey, Member> = {};
  const corners: Record<ModuleKey, THREE.Vector3[]> = {};
  for (const wp of wps) {
    const pl = wp.pl;
    rest[wp.key] = {
      key: wp.key,
      pos: new THREE.Vector3(pl.pos[0], pl.pos[1], pl.pos[2]),
      quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(pl.rot[0] * DEG, pl.rot[1] * DEG, pl.rot[2] * DEG, 'YXZ')),
      knee: pl.knee ?? 0,
    };
    corners[wp.key] = worldCorners(wp).map((c) => new THREE.Vector3(c[0], c[1], c[2]));
  }
  const has = (k: ModuleKey): boolean => !!rest[k];
  const maxY = (k: ModuleKey): number => Math.max(...corners[k].map((c) => c.y));
  const minY = (k: ModuleKey): number => Math.min(...corners[k].map((c) => c.y));
  const minAbsX = (k: ModuleKey): number => Math.min(...corners[k].map((c) => Math.abs(c.x)));
  const minZ = (k: ModuleKey): number => Math.min(...corners[k].map((c) => c.z));
  const maxZ = (k: ModuleKey): number => Math.max(...corners[k].map((c) => c.z));

  // ---- groups. Which module rides which group (the rest ride the body)
  const parentOf: Record<ModuleKey, THREE.Object3D> = {};
  const pivotOf = new Map<THREE.Object3D, THREE.Vector3>(); // group -> its pivot in the BODY frame (rest)
  const feet = COMBOS.CHIMERA_V2.feet ?? { front: ['kit.bogie#0', 'kit.bogie#1'], hind: ['lad.stab#0', 'lad.stab#1'] };
  const legKeyFor = (footKey: ModuleKey, front: boolean): ModuleKey => {
    const side = Math.sign(rest[footKey].pos.x);
    const prefix = front ? 'beh.track#' : 'asp.cradle#';
    return Object.keys(rest).find((k) => k.startsWith(prefix) && Math.sign(rest[k].pos.x) === side) ?? footKey;
  };
  const legs: Leg[] = [];
  const addLeg = (footKey: ModuleKey, front: boolean): void => {
    if (!has(footKey)) return;
    const legKey = legKeyFor(footKey, front);
    const side = Math.sign(rest[footKey].pos.x);
    const name = `${side > 0 ? 'L' : 'R'}${front ? 'F' : 'H'}` as LegName;
    const hip = new THREE.Vector3(side * minAbsX(legKey), maxY(legKey) - 0.5, rest[legKey].pos.z);
    const group = new THREE.Group(); group.name = `chimera-leg-${name}`; group.position.copy(hip); body.add(group);
    pivotOf.set(group, hip.clone());
    parentOf[legKey] = group; parentOf[footKey] = group;
    // lateral sequence walk: LH, LF, RH, RF a quarter apart
    const offset = { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 }[name];
    legs.push({
      name, group, hip, foot: rest[footKey], leg: rest[legKey], offset,
      footRest: rest[footKey].pos.clone(), planted: new THREE.Vector3(), swingFrom: new THREE.Vector3(),
      swinging: false, s: 0, cur: new THREE.Vector3(), lift: 0, rise: 0, swingTo: new THREE.Vector3(), aimLocked: false,
      pth: 0, pph: 0, psl: 0, reach: 1,
    });
  };
  addLeg(feet.front[0], true); addLeg(feet.front[1], true); addLeg(feet.hind[0], false); addLeg(feet.hind[1], false);

  for (const L of legs) {
    let r = 1;
    for (const k of [L.leg.key, L.foot.key]) for (const c of corners[k]) r = Math.max(r, c.distanceTo(L.hip));
    L.reach = r;
  }
  const head = new THREE.Group(); head.name = 'chimera-head'; body.add(head);
  const headPivot = has('kit.core#0') ? new THREE.Vector3(0, minY('kit.core#0'), minZ('kit.core#0')) : new THREE.Vector3(0, 5.2, 6.84);
  head.position.copy(headPivot); pivotOf.set(head, headPivot.clone());
  for (const k of ['kit.core#0', 'kit.mask#0']) if (has(k)) parentOf[k] = head;
  const jaw = new THREE.Group(); jaw.name = 'chimera-jaw'; head.add(jaw);
  const jawPivotB = has('lad.grab#0') ? new THREE.Vector3(0, maxY('lad.grab#0'), minZ('lad.grab#0')) : new THREE.Vector3(0, 5.2, 7.44);
  jaw.position.copy(jawPivotB).sub(headPivot); pivotOf.set(jaw, jawPivotB.clone());
  for (const k of ['lad.grab#0', 'phx.gun#0']) if (has(k)) parentOf[k] = jaw;
  const tail = new THREE.Group(); tail.name = 'chimera-tail'; body.add(tail);
  const tailPivot = has('lad.boom#0') ? new THREE.Vector3(0, rest['lad.boom#0'].pos.y, maxZ('lad.boom#0')) : new THREE.Vector3(0, 11.3, -5.16);
  tail.position.copy(tailPivot); pivotOf.set(tail, tailPivot.clone());
  for (const k of ['lad.boom#0', 'phx.tail#0', 'kit.tail#0']) if (has(k)) parentOf[k] = tail;
  // chimera owner 29 Nov (R9): carapace and gun-mount groups, so every animation goes through a named rig group
  // (ChimeraRig in types.ts) that a segmented model can be mapped onto later. Each pivot sits at its joint in the body
  // frame with an identity rest rotation: the wings at their inner edge (flare = roll about the wing's long axis), the
  // guns at their own centre (recoil = a slide back along the barrel).
  const wingKeys = ['asp.wing#0', 'asp.wing#1'].filter(has);
  const gunKeys = ['asp.gun#0', 'asp.gun#1', 'beh.mortar#0', 'beh.mortar#1'].filter(has);
  const carapaceL = new THREE.Group(); carapaceL.name = 'chimera-carapace-L'; body.add(carapaceL);
  const carapaceR = new THREE.Group(); carapaceR.name = 'chimera-carapace-R'; body.add(carapaceR);
  const wingAxis = new Map<ModuleKey, THREE.Vector3>(), wingSide = new Map<ModuleKey, number>(), wingGroup = new Map<ModuleKey, THREE.Group>();
  for (const k of wingKeys) {
    const side = rest[k].pos.x < 0 ? 1 : -1; // beast right wing: inner edge on its local +X
    const size = ctx.machines.modules[k]?.piece.size ?? [5, 0.6, 10];
    const g = rest[k].pos.x >= 0 ? carapaceL : carapaceR;
    const pv = new THREE.Vector3(side * size[0] / 2, -size[1] / 2, 0).applyQuaternion(rest[k].quat).add(rest[k].pos);
    g.position.copy(pv); pivotOf.set(g, pv.clone()); parentOf[k] = g;
    wingAxis.set(k, new THREE.Vector3(0, 0, 1).applyQuaternion(rest[k].quat)); wingSide.set(k, side); wingGroup.set(k, g);
  }
  const gunMounts: THREE.Group[] = [];
  const gunGroup = new Map<ModuleKey, THREE.Group>();
  for (const k of gunKeys) {
    const g = new THREE.Group(); g.name = `chimera-gun-${k}`; body.add(g);
    g.position.copy(rest[k].pos); pivotOf.set(g, rest[k].pos.clone()); parentOf[k] = g;
    gunMounts.push(g); gunGroup.set(k, g);
  }
  for (const k in rest) if (!parentOf[k]) parentOf[k] = body;
  const keys = Object.keys(rest);
  // local rest pose of each module in its parent group's frame (groups at rest have identity rotation)
  const local: Record<ModuleKey, { pos: THREE.Vector3; quat: THREE.Quaternion }> = {};
  for (const k of keys) {
    const p = parentOf[k];
    const pv = p === body ? null : pivotOf.get(p)!;
    local[k] = { pos: pv ? rest[k].pos.clone().sub(pv) : rest[k].pos.clone(), quat: rest[k].quat.clone() };
  }
  const hornKeys = ['beh.horn#0', 'beh.horn#1'].filter(has);
  const recoil: Record<ModuleKey, number> = {};
  for (const k of gunKeys) recoil[k] = 0;
  recoil['phx.gun#0'] = 0;
  // modules that only hold their rest pose in their group (everything not posed by the legs or a special touch)
  const special = new Set<ModuleKey>([...Object.keys(recoil), ...wingKeys, ...hornKeys, 'kit.tail#0']);
  for (const L of legs) { special.add(L.leg.key); special.add(L.foot.key); }
  const plainKeys = keys.filter((k) => !special.has(k));

  // ---- art pass 29 Nov: the detail kit (chimera/kit.ts), one merged mesh per part, each in its rig group at minus the
  // group's rest pivot (groups rest at identity), so every animation below drives it. It grows in over LOCK and RISE
  // (kitTick, called by fxcam each frame) and hides the modules it encloses (KIT_HIDE) until the split.
  const fanGroup = new THREE.Group(); fanGroup.name = 'chimera-fan'; tail.add(fanGroup);
  const fanL = new THREE.Group(), fanR = new THREE.Group(); fanGroup.add(fanL, fanR);
  const kitMat = new RigMaterial(0xdfe9ff); kitMat.setGlow(1);
  const shellMat = new RigMaterial(0xc59bff); shellMat.setGlow(0.3);
  const kitGroup: Record<KitPart, THREE.Object3D> = {
    body, head, jaw, tail, fanL, fanC: fanGroup, fanR, LF: legG('LF'), RF: legG('RF'), LH: legG('LH'), RH: legG('RH'), carL: carapaceL, carR: carapaceR,
  };
  const kitParts = buildChimeraKit({ box: (k) => { const wp = wps.find((w) => w.key === k); return wp ? worldBoxes(wp) : undefined; } });
  /** part: a kit part, or a model part (model.ts) once the real model is adopted; sx: -1 for the mirrored hind leg */
  interface KitMesh { part: string; mesh: THREE.Mesh; piv: THREE.Vector3; a: number; b: number; g: number; sx?: number; sh?: boolean; full?: THREE.BufferGeometry; lite?: THREE.BufferGeometry }
  const kit: KitMesh[] = [];
  /** grow windows (fraction of the kit's build window): legs first, the body, shells, tail, the head last */
  const WIN: Record<KitPart, [number, number]> = {
    LF: [0, 0.45], RF: [0.05, 0.5], LH: [0.1, 0.55], RH: [0.15, 0.6], body: [0.2, 0.7], carL: [0.35, 0.8], carR: [0.35, 0.8],
    tail: [0.4, 0.85], fanL: [0.5, 0.92], fanC: [0.45, 0.9], fanR: [0.5, 0.92], head: [0.55, 1], jaw: [0.6, 1],
  };
  let kitTris = 0;
  for (const part of KIT_PARTS) {
    const pb = kitParts[part];
    if (!pb.count) continue;
    const mesh = pb.bake(part === 'carL' || part === 'carR' ? shellMat : kitMat, `chimera-kit:${part}`);
    const grp = kitGroup[part];
    const fanPart = part === 'fanL' || part === 'fanC' || part === 'fanR';
    const piv = fanPart || grp === body ? new THREE.Vector3() : pivotOf.get(grp)!.clone();
    mesh.position.copy(piv).negate();
    if (part.startsWith('fan')) mesh.castShadow = false; // thin arms: the shadow pass is not worth it
    grp.add(mesh);
    kit.push({ part, mesh, piv, a: WIN[part][0], b: WIN[part][1], g: 1 });
    kitTris += mesh.geometry.attributes.position.count / 3;
  }
  const hideKeys = Object.keys(KIT_HIDE).filter(has);
  let bodyKit = kit.find((k) => k.part === 'body') ?? null;
  let kitShown = false, kitBuild = false, fanFlare = 0, guardGlow = 0, snapT = 0, sweepT = -1, breathe = 0;
  const fanRest = { pos: (has('kit.tail#0') ? rest['kit.tail#0'].pos : new THREE.Vector3()).clone(), quat: (has('kit.tail#0') ? rest['kit.tail#0'].quat : new THREE.Quaternion()).clone() };
  fanGroup.position.copy(fanRest.pos).sub(tailPivot); fanGroup.quaternion.copy(fanRest.quat);
  root.userData.kit = { tris: kitTris, meshes: kit.length, hides: hideKeys.length };
  /** the real model (model.ts) once adopted; null = the kit draws CHIMERA */
  let model: ChimeraModel | null = null;
  let pendingModel: ChimeraModel | null = null;
  const MW: Record<string, [number, number]> = {
    legLF: [0, 0.45], legRF: [0.05, 0.5], legLH: [0.1, 0.55], legRH: [0.15, 0.6], body: [0.2, 0.7], shield: [0.35, 0.8],
    fan: [0.45, 0.9], rotor: [0.5, 0.92], crane: [0.55, 1],
  };
  function setKitGrow(part: KitMesh, g: number): void {
    part.g = g;
    const s = Math.max(0.001, g);
    part.mesh.visible = g > 0.01;
    part.mesh.scale.set(s * (part.sx ?? 1), s, s);
    part.mesh.position.copy(part.piv).multiplyScalar(-s);
  }
  function hideModules(on: boolean, onlyPart?: KitPart): void {
    // with the real model every module is inside (or replaced by) it: all of them hide, and showing them again
    // undoes the build's shrink (kitTick)
    for (const k of model ? keys : hideKeys) {
      if (onlyPart && (model || KIT_HIDE[k] !== onlyPart)) continue;
      const m = ctx.machines.modules[k];
      if (m) { m.obj.visible = !on; if (!on && model) m.obj.scale.setScalar(1); }
    }
  }
  const mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), mC = new THREE.Matrix4(), mD = new THREE.Matrix4(), sc1 = new THREE.Vector3(), sp = new THREE.Vector3(), sq = new THREE.Quaternion();
  /** build mode: put a rig group where its anchor module is now (parent already placed) */
  function seatGroup(g: THREE.Object3D, key: ModuleKey, lp: THREE.Vector3, lq: THREE.Quaternion): void {
    const m = ctx.machines.modules[key];
    if (!m) return;
    m.obj.updateWorldMatrix(true, false);
    // the module's pose without its scale (the real model shrinks the modules away during the build)
    m.obj.matrixWorld.decompose(sp, sq, sc1); mD.compose(sp, sq, sc1.set(1, 1, 1));
    mB.compose(lp, lq, sc1.set(1, 1, 1)).invert();
    mA.multiplyMatrices(mD, mB); // the group's world matrix
    if (g.parent) { g.parent.updateWorldMatrix(true, false); mC.copy(g.parent.matrixWorld).invert(); mA.premultiply(mC); }
    mA.decompose(g.position, g.quaternion, sc1);
    g.updateMatrixWorld(true);
  }
  function kitTick(dt: number): void {
    const ph = ctx.game?.phase;
    const cb = ctx.combine;
    if (pendingModel && !kitBuild && ph !== 'build') { adoptModel(pendingModel); pendingModel = null; }
    if (!active && ph === 'build' && cb && (cb.running || cb.done) && has('asp.core#0')) {
      // the beast forms: groups follow their anchor modules, the kit grows in over the last part of the build
      if (!kitBuild) { kitBuild = true; for (const k of kit) setKitGrow(k, 0); hideModules(false); }
      root.visible = true;
      body.position.set(0, 0, 0); body.quaternion.identity();
      seatGroup(root, 'asp.core#0', local['asp.core#0'].pos, local['asp.core#0'].quat);
      if (model && M) {
        // the real model grows in whole on the root (its parts' joints are metres from the modules' own, so seating
        // them on the flying modules would swing them about): every group at rest, no shadows while modules show
        head.position.copy(headPivot); head.quaternion.identity(); jaw.position.copy(jawPivotB).sub(headPivot); jaw.quaternion.identity();
        tail.position.copy(tailPivot); tail.quaternion.identity();
        for (const L of legs) { L.group.position.copy(L.hip); L.group.quaternion.identity(); }
        for (const g of [carapaceL, carapaceR]) { const pv = pivotOf.get(g); if (pv) g.position.copy(pv); g.quaternion.identity(); }
        M.bodyM.rotation.set(0, 0, 0); M.crane.quaternion.identity(); M.fan.quaternion.identity();
      } else {
        if (has('kit.core#0')) seatGroup(head, 'kit.core#0', local['kit.core#0'].pos, local['kit.core#0'].quat);
        if (has('lad.grab#0')) seatGroup(jaw, 'lad.grab#0', local['lad.grab#0'].pos, local['lad.grab#0'].quat);
        if (has('lad.boom#0')) seatGroup(tail, 'lad.boom#0', local['lad.boom#0'].pos, local['lad.boom#0'].quat);
        if (has('kit.tail#0')) seatGroup(fanGroup, 'kit.tail#0', new THREE.Vector3(), new THREE.Quaternion());
        for (const L of legs) seatGroup(L.group, L.leg.key, local[L.leg.key].pos, local[L.leg.key].quat);
        for (const k of wingKeys) seatGroup(wingGroup.get(k)!, k, local[k].pos, local[k].quat);
      }
      const lock = ctx.planInfo?.beats.find((b) => b.name === 'LOCK')?.t ?? cb.duration * 0.92;
      const t0 = Math.max(0, lock - 1.2), t1 = Math.max(t0 + 0.5, cb.duration);
      const w = cb.done ? 1 : THREE.MathUtils.clamp((cb.time - t0) / (t1 - t0), 0, 1);
      if (model && TEEN) {
        // round 3 (TEEN cutscene): no growing in by scale: the modules fly and lock as they are, and on the last lock
        // (the head and tail beat) the real model pops in whole in their place, under that beat's flash
        const L = ctx.planInfo?.locks ?? [];
        let popT = cb.duration * 0.92;
        if (L.length) { popT = 0; for (const l of L) popT = Math.max(popT, l.t); }
        const on = cb.done || cb.time >= popT - 1e-3;
        for (const k of kit) {
          if ((on ? 1 : 0) !== k.g) setKitGrow(k, on ? 1 : 0);
          k.mesh.castShadow = on && k.sh !== false;
          if (k.full) k.mesh.geometry = k.full;
        }
        for (const key of keys) { const m = ctx.machines.modules[key]; if (!m) continue; m.obj.scale.setScalar(1); m.obj.visible = !on; }
        kitMat.setPowerFront(on ? -1e5 : root.position.y - 1 + 15 * w, 0);
        kitShown = true;
        return;
      }
      for (const k of kit) {
        const u = THREE.MathUtils.clamp((w - k.a) / (k.b - k.a), 0, 1);
        const g = u * u * (3 - 2 * u);
        if (g !== k.g) setKitGrow(k, g);
        if (g >= 0.98 && !model) hideModules(true, k.part as KitPart);
      }
      if (model) {
        // the real model replaces every module: they shrink into it over the second half of its growth
        const u = THREE.MathUtils.clamp((w - 0.55) / 0.4, 0, 1), s = 1 - u * u * (3 - 2 * u);
        for (const k of keys) {
          const m = ctx.machines.modules[k];
          if (!m) continue;
          m.obj.scale.setScalar(Math.max(0.001, s));
          m.obj.visible = s > 0.01;
        }
        // budget: both the modules and the model are drawn here; the model casts no shadow until the modules are gone
        // and a light version (vertex clusters, machines/lod.ts) until then
        for (const k of kit) { k.mesh.castShadow = s <= 0.01 && k.sh !== false; k.mesh.geometry = (s > 0.01 ? k.lite : k.full) ?? k.mesh.geometry; }
      }
      // a cold power line runs up the seams as the plates close
      kitMat.setPowerFront(root.position.y - 1 + 15 * w, w > 0 && w < 1 ? 1 : 0);
      kitShown = true;
      return;
    }
    if (kitBuild) { kitBuild = false; kitMat.setPowerFront(-1e5, 0); }
    if (!active) {
      if (kitShown) { kitShown = false; hideModules(false); root.visible = false; }
      return;
    }
    // ---- life while CHIMERA walks (visual only): power sweeps, the shell glow, breathing
    if (!kitShown) { kitShown = true; for (const k of kit) setKitGrow(k, 1); hideModules(true); }
    // round 4 integrator (TEEN): a vehicle model that finishes loading while CHIMERA is up (a URL that starts in the
    // chimera phase) shows its machine's modules again (showWhole): keep every module under the real model hidden
    if (model && TEEN) for (const k of keys) { const mm = ctx.machines.modules[k]; if (mm && mm.obj.visible) mm.obj.visible = false; }
    guardGlow += ((guardOn ? 1 : 0) - guardGlow) * Math.min(1, dt * (guardOn ? 12 : 3));
    shellMat.setGlow(0.3 + guardGlow * (1.3 + 0.35 * Math.sin(t * 11)));
    if (model && !TR) model.shieldMat.emissive.setRGB(0.42, 0.22, 0.85).multiplyScalar(guardGlow * (0.55 + 0.15 * Math.sin(t * 11)));
    if (sweepT >= 0) {
      sweepT += dt;
      kitMat.setPowerFront(root.position.y - 1 + sweepT * 60, sweepT < 0.3 ? 1 - sweepT / 0.3 : 0);
      if (sweepT > 0.3) { sweepT = -1; kitMat.setPowerFront(-1e5, 0); }
    }
    void dt;
  }
  root.userData.kitTick = kitTick;
  /** tests: each leg's foot point (the model's sole centre, or the paw module's centre) in the world, and whether it swings */
  root.userData.feet = (): { name: string; swinging: boolean; at: number[] }[] => legs.map((L) => {
    const v = L.footRest.clone().sub(L.hip); L.group.updateWorldMatrix(true, false); v.applyMatrix4(L.group.matrixWorld);
    // round 5: a clawing front leg and a leg in the air count as swinging (not planted)
    const busy = (L.name === 'LF' && clawT[0] >= 0) || (L.name === 'RF' && clawT[1] >= 0) || (L.name.endsWith('F') && finT >= 0) || (!!air && air.t >= 0);
    const pl = root.worldToLocal(L.planted.clone());
    return { name: L.name, swinging: L.swinging || busy, at: [v.x, v.y, v.z], plz: pl.z - L.footRest.z, pth: L.pth / DEG, s: L.s };
  });

  // ---- fixer 29 Nov: leg clearance limits (owner complaint: a walking CHIMERA passed through itself up to 0.6 m).
  // At load (never per frame) each leg is swept through its hip pitch with the swing lift and the brace crouch, its
  // leg and paw boxes tested against every other module at rest (oriented boxes, SAT); the pitch interval round 0
  // where no pair goes deeper than max(0.08 m, its rest depth + 0.01) is kept. solveLeg clamps to it and the gait's
  // stroke and stance centre are fitted inside it, so the paws still land where the body expects them.
  const wpByKey: Record<string, WorldPiece> = {};
  for (const wp of wps) wpByKey[wp.key] = wp;
  const mat3Of = (q: THREE.Quaternion): Mat3 => {
    const e = new THREE.Matrix4().makeRotationFromQuaternion(q).elements;
    return [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]];
  };
  const placed = (k: ModuleKey, p: THREE.Vector3, q: THREE.Quaternion): WorldPiece => ({ ...wpByKey[k], pos: [p.x, p.y, p.z], m: mat3Of(q) });
  const limits = new Map<Leg, { lo: number; hi: number; zLo: number; zHi: number }>();
  /** the hip slide (shoulder in its socket) range, modelled in the sweep and clamped at run time */
  const SLIDE_UP = 0.3, SLIDE_DN = 0.6;
  /** body-frame offsets of the modules a swinging leg would cut through (tusks, rotor fan, mortars): found at load,
   *  eased in with `wake` so the hand-over has no jump */
  const offs = new Map<ModuleKey, THREE.Vector3>();
  /** paws ride their leg rigidly (the paw and the track touch over a large face; counter-turning the paw cut 0.11 m
   *  into the track per degree). Their tilt is lifted out of the ground by the hip slide (pawLift). */
  const pawHalf = new Map<Leg, number>();
  {
    type WB = ReturnType<typeof worldBoxes>;
    const legKeys = new Set<ModuleKey>(); for (const L of legs) { legKeys.add(L.leg.key); legKeys.add(L.foot.key); }
    const boxesAt = (k: ModuleKey, off?: THREE.Vector3): WB => {
      if (!off) return worldBoxes(wpByKey[k]);
      return worldBoxes({ ...wpByKey[k], pos: [wpByKey[k].pos[0] + off.x, wpByKey[k].pos[1] + off.y, wpByKey[k].pos[2] + off.z] });
    };
    const restBoxes = new Map<ModuleKey, WB>();
    for (const k of keys) restBoxes.set(k, boxesAt(k));
    const depthOf = (A: WB, B: WB): number => {
      let d = -Infinity;
      for (const a of A) for (const b of B) { const x = boxDepth(a, b); if (x > d) d = x; }
      return d;
    };
    const AX = new THREE.Vector3(1, 0, 0), AZ = new THREE.Vector3(0, 0, 1);
    const R = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), v = new THREE.Vector3(), q = new THREE.Quaternion();
    const legRig = legs.map((L) => {
      const dx = L.footRest.x - L.hip.x, dy = L.footRest.y - L.hip.y, dz0 = L.footRest.z - L.hip.z;
      const rho = Math.hypot(dx, dy);
      const phFor = (lift: number): number => {
        const y2 = THREE.MathUtils.clamp(dy + lift, -0.98 * rho, 0.98 * rho);
        const x2 = Math.sign(dx || 1) * Math.sqrt(Math.max(1e-6, rho * rho - y2 * y2));
        return Math.atan2(y2, x2) - Math.atan2(dy, dx);
      };
      const at = (th: number, ph: number, sl = 0): WB => {
        qa.setFromAxisAngle(AZ, ph); qb.setFromAxisAngle(AX, th); R.copy(qa).multiply(qb);
        v.copy(local[L.leg.key].pos).applyQuaternion(R).add(L.hip); v.y += sl; q.copy(R).multiply(local[L.leg.key].quat);
        const lb = worldBoxes(placed(L.leg.key, v, q));
        v.copy(local[L.foot.key].pos).applyQuaternion(R).add(L.hip); v.y += sl; q.copy(R).multiply(local[L.foot.key].quat);
        return lb.concat(worldBoxes(placed(L.foot.key, v, q)));
      };
      return { L, dx, dy, dz0, phs: [0, phFor(CHIMERA.lift), phFor(0.55)], at };
    });
    // 1) obstacles: a non-leg module that a leg cuts deeper than 0.08 m (or its rest touch + 0.01) anywhere in a
    //    +-12 deg pitch with the lift or crouch roll is moved by the smallest offset that clears every leg and no
    //    other module (up, out, forward, back; at most 0.9 m)
    const SW = [-12, -8, -4, 0, 4, 8, 12].map((d) => d * DEG);
    const legPoses = legRig.map((r) => { const o: WB[] = []; for (const th of SW) for (const ph of r.phs) for (const sl of [-SLIDE_DN, 0, SLIDE_UP]) o.push(r.at(th, ph, sl)); return { r, o, rest: r.at(0, 0) }; });
    const clearOf = (k: ModuleKey, B: WB): boolean => {
      for (const lp of legPoses) {
        const allow = Math.max(0.08, depthOf(lp.rest, restBoxes.get(k)!) + 0.01);
        for (const P of lp.o) if (depthOf(P, B) > allow) return false;
      }
      return true;
    };
    for (const k of keys) {
      if (legKeys.has(k) || clearOf(k, restBoxes.get(k)!)) continue;
      const sx = Math.sign(rest[k].pos.x) || 1, sz = rest[k].pos.z >= 0 ? 1 : -1;
      const dirs = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(sx, 0, 0), new THREE.Vector3(0, 0, sz), new THREE.Vector3(sx, 1, 0).normalize(), new THREE.Vector3(0, 1, sz).normalize()];
      let found: THREE.Vector3 | null = null;
      for (let m = 0.1; m <= 1.2 + 1e-6 && !found; m += 0.1) {
        for (const d of dirs) {
          const off = d.clone().multiplyScalar(m), B = boxesAt(k, off);
          if (!clearOf(k, B)) continue;
          let okOthers = true;
          for (const o of keys) {
            if (o === k || legKeys.has(o)) continue;
            if (depthOf(B, restBoxes.get(o)!) > Math.max(0.08, depthOf(restBoxes.get(k)!, restBoxes.get(o)!) + 0.01)) { okOthers = false; break; }
          }
          if (okOthers) { found = off; break; }
        }
      }
      if (found) { offs.set(k, found); restBoxes.set(k, boxesAt(k, found)); }
    }
    // 2) the pitch interval round 0 where the leg (paw riding it) stays clear of every other module, per roll
    for (const r of legRig) {
      const L = r.L;
      const others = keys.filter((k) => k !== L.leg.key && k !== L.foot.key);
      const bases = r.phs.map((ph) => { const P = r.at(0, ph); return others.map((k) => depthOf(P, restBoxes.get(k)!)); });
      const fails: string[] = [];
      const ok = (th: number, log = false): boolean => {
        let good = true;
        for (let i = 0; i < r.phs.length; i++) {
          for (const sl of [-SLIDE_DN, 0, SLIDE_UP]) {
          const P = r.at(th, r.phs[i], sl);
          for (let j = 0; j < others.length; j++) {
            const d = depthOf(P, restBoxes.get(others[j])!);
            if (d > Math.max(0.08, bases[i][j] + 0.01)) { good = false; if (log) fails.push(`${(th / DEG).toFixed(1)} ph${i} sl${sl} ${others[j]} ${d.toFixed(2)} base ${bases[i][j].toFixed(2)}`); else return false; }
          }
          }
        }
        return good;
      };
      const step = 0.5 * DEG, maxA = 30 * DEG;
      let hi = 0, lo = 0;
      while (hi + step <= maxA && ok(hi + step)) hi += step;
      while (lo - step >= -maxA && ok(lo - step)) lo -= step;
      ok(hi + step, true); ok(lo - step, true);
      L.group.userData.fails = fails.slice(0, 6);
      const zAt = (th: number): number => r.dy * Math.sin(th) + r.dz0 * Math.cos(th) - r.dz0;
      const za = zAt(lo), zb = zAt(hi);
      limits.set(L, { lo, hi, zLo: Math.min(za, zb), zHi: Math.max(za, zb) });
      const fs = ctx.machines.modules[L.foot.key]?.piece.size ?? wpByKey[L.foot.key].piece.size;
      pawHalf.set(L, fs[2] / 2);
    }
  }
  const lpos = (k: ModuleKey, out: THREE.Vector3): THREE.Vector3 => {
    out.copy(local[k].pos);
    const o = offs.get(k);
    if (o) out.addScaledVector(o, Math.min(1, wake * 4)); // fixer 2: clear of the legs before they move
    return out;
  };
  const lp = new THREE.Vector3();
  // one stroke for all four legs (the planted paws drift back by the stroke over a stance), centred in each leg's range
  let strideFit: number = CHIMERA.stroke;
  for (const L of legs) { const m = limits.get(L)!; strideFit = Math.min(strideFit, (m.zHi - m.zLo) / 1.3); }
  strideFit = Math.max(1.2, strideFit);
  root.userData.gait = { offs: [...offs].map(([k, o]) => [k, +o.x.toFixed(2), +o.y.toFixed(2), +o.z.toFixed(2)]), stride: strideFit, legs: legs.map((L) => { const m = limits.get(L)!; return { name: L.name, fails: L.group.userData.fails, lo: m.lo / DEG, hi: m.hi / DEG, zLo: m.zLo, zHi: m.zHi }; }) };
  const centreOf = (L: Leg): number => { const m = limits.get(L)!; return (m.zHi + m.zLo) / 2; };
  /** belly: the lowest corner of everything that is not a leg or a paw (body frame), for the ground clearance */
  let belly = Infinity;
  for (const k of keys) if (parentOf[k] === body || parentOf[k] === head || parentOf[k] === tail) belly = Math.min(belly, minY(k));
  if (!Number.isFinite(belly)) belly = 3;
  let zFore = 0, zHind = 0, nF = 0, nH = 0;
  for (const L of legs) { if (L.name.endsWith('F')) { zFore += L.footRest.z; nF++; } else { zHind += L.footRest.z; nH++; } }
  zFore = nF ? zFore / nF : 8; zHind = nH ? zHind / nH : -8;

  // ---- state
  let active = false, wake = 0, t = 0, stepK = 1, lift = 0, chargeS = 0, rootPitch = 0;
  const LEG_STEP = 0.5;
  const cv = new THREE.Vector3();
  let fireCd = 0, chargeT = 0, chargeCd = 0, bracing = false, strikeT = -1, gunTurn = 0;
  let phase = 0, speed = 0, turnRate = 0, frozen = true;
  let headYaw = 0, headPitch = 0, jawOpen = 0, biteT = 0, crouch = 0, lunge = 0, tusk = 0;
  /** chimera owner 29 Nov (R9): shell guard flare, the hold, the slam throw, knock-back, wrench kick, lean */
  let guardOn = false, flare = 0, gripping = false, gripK = 0, slamT = -1, slamSide = 1, knockT = 0, wrenchK = 0, lean = 0, jolt = 0;
  const knockV = new THREE.Vector3();
  const strikeTo = new THREE.Vector3();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3();
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), qx = new THREE.Quaternion(), qz = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), invRoot = new THREE.Matrix4();
  const outDir = new THREE.Vector3();

  function pose(k: ModuleKey, p: THREE.Vector3, q: THREE.Quaternion): void {
    ctx.machines.setModulePose(k, p, q, rest[k].knee);
  }
  function restPose(k: ModuleKey): void { pose(k, lpos(k, lp), local[k].quat); }

  /** solve a leg's pitch (about X) then roll (about Z) at the hip so its foot reaches `target` (body frame) */
  /** the real model's legs are rigid and several lean far forward (the front right one is a 36 deg diagonal), so a
   *  pitch alone cannot move the foot along the ground without lifting or burying it. The pitch aims the leg's axis
   *  at the target (about X at the hip), the roll carries the swing lift and the crouch as before, and the rest of the
   *  distance is a slide ALONG the leg's own axis (a piston in its shoulder socket, at most MSLIDE m), plus the
   *  tilted sole's lift. Same rate limits as the kit's legs. */
  const MSLIDE = 1.3;
  /** round 4 (TEEN model): its legs are straight 7.7 m pillars under the hips: a longer pitch range (feet +-2.4 m), a
   *  lower swing lift and at most 0.6 m of slide in the shoulder (less telescoping); set in adoptModel */
  let mSlide = MSLIDE, gLift: number = CHIMERA.lift, gStroke: number = CHIMERA.stroke;
  /** round 5 (R20, TEEN model only; the old model and the kit keep CHIMERA's numbers): walk / run speed (m/s), the
   *  ease rates of speed and turn (1/s), the top turn rate (rad/s), the legs' per-tick step limit (m), the run stride
   *  (m, the amble at speed) and the duty at full run; set in adoptModel */
  let mFwd: number = CHIMERA.fwd, mBack: number = CHIMERA.back, mTurn: number = CHIMERA.turn, mAcc = 2.5, mTurnAcc = 4, legStep = LEG_STEP;
  let strideRun = 0, dutyRun: number = CHIMERA.duty;
  // R19 (cast=mil): CHIMERA trots and turns like a big cat: x1.6 walk and turn (rules.ts CHIM_MELEE), much snappier
  // easing, and the amble at speed (duty 0.75 -> 0.55 with the same stride: the old model's legs have no more pitch)
  // (dev: oldmob=1 keeps the old walk, for before / after measures)
  if (!TEEN && ctx.flags.get('oldmob') !== '1') { mFwd = CHIMERA.fwd * CHIM_MELEE.walkK; mBack = CHIMERA.back * CHIM_MELEE.walkK; mTurn = CHIMERA.turn * CHIM_MELEE.turnK; mAcc = CHIM_MELEE.ease; mTurnAcc = CHIM_MELEE.turnEase; legStep = 0.75; strideRun = 0.01; dutyRun = 0.55; }
  const uAx = new THREE.Vector3();
  function solveModelLeg(L: Leg, target: THREE.Vector3): void {
    const vx = L.footRest.x - L.hip.x, vy = L.footRest.y - L.hip.y, vz = L.footRest.z - L.hip.z;
    const lim = limits.get(L)!;
    const mA = (legStep / L.reach) * stepK;
    const vl = Math.hypot(vx, vy, vz);
    // the tilted sole's low end is kept out of the ground: aim that much higher
    const pawLift = (pawHalf.get(L) ?? 1) * Math.abs(Math.sin(L.pth));
    const tx = target.x - L.hip.x, ty = target.y + pawLift - L.hip.y, tz = target.z - L.hip.z;
    const tl = Math.max(1e-3, Math.hypot(tx, ty, tz));
    // pitch about X so the leg's z share matches the target's, then roll about Z to point it at the target
    const ryz = Math.hypot(vy, vz), beta = Math.atan2(vz, vy);
    const vz2 = THREE.MathUtils.clamp((vl * tz) / tl, -0.98 * ryz, 0.98 * ryz);
    let th = wrapPi(Math.PI - Math.asin(vz2 / ryz) - beta); // the branch with the foot below the hip
    th = THREE.MathUtils.clamp(th, lim.lo, lim.hi);
    th = L.pth + THREE.MathUtils.clamp(wrapPi(th - L.pth), -mA, mA); L.pth = th;
    const vy2 = ryz * Math.cos(beta + th);
    const side = Math.sign(L.hip.x) || 1;
    // plus a small outward roll with the swing lift and the crouch (style; the slide does the lifting)
    let ph = wrapPi(Math.atan2(ty, tx) - Math.atan2(vy2, vx)) + side * 0.25 * (L.lift + crouch) * wake / Math.max(2, Math.hypot(vx, vy));
    ph = THREE.MathUtils.clamp(ph, -0.3, 0.3);
    ph = L.pph + THREE.MathUtils.clamp(wrapPi(ph - L.pph), -mA, mA); L.pph = ph;
    L.rise = vy2 - vy;
    qx.setFromAxisAngle(X, th); qz.setFromAxisAngle(Z, ph);
    L.group.quaternion.copy(qz).multiply(qx);
    // the rest of the distance: a slide along the leg's own axis
    uAx.set(vx, vy, vz).applyQuaternion(L.group.quaternion).normalize();
    let sl = THREE.MathUtils.clamp(tl - vl, -mSlide, mSlide);
    const slK = 0.25 * stepK * (legStep / LEG_STEP);
    sl = L.psl + THREE.MathUtils.clamp(sl - L.psl, -slK, slK); L.psl = sl;
    L.group.position.copy(L.hip).addScaledVector(uAx, sl);
    restPose(L.leg.key);
    restPose(L.foot.key);
  }

  function solveLeg(L: Leg, target: THREE.Vector3): void {
    if (modelFeet.has(L)) { solveModelLeg(L, target); return; }
    const dx = L.footRest.x - L.hip.x, dy = L.footRest.y - L.hip.y, dz0 = L.footRest.z - L.hip.z;
    const r = Math.hypot(dy, dz0);
    const z1 = THREE.MathUtils.clamp(target.z - L.hip.z, -0.92 * r, 0.92 * r);
    const y1 = -Math.sqrt(Math.max(1e-6, r * r - z1 * z1));
    const lim = limits.get(L);
    let th = wrapPi(Math.atan2(z1, y1) - Math.atan2(dz0, dy));
    if (lim) th = THREE.MathUtils.clamp(th, lim.lo, lim.hi);
    // fixer 2 (R2 pops): the leg's far end moves at most LEG_STEP m per 1/60 s relative to the body
    const mA = (LEG_STEP / L.reach) * stepK;
    th = L.pth + THREE.MathUtils.clamp(wrapPi(th - L.pth), -mA, mA); L.pth = th;
    const y1c = dz0 * Math.sin(-th) + dy * Math.cos(th); // the hip-frame foot height at the clamped pitch
    // roll (about Z at the hip) carries only the swing lift and the crouch, both slow or airborne, so a planted paw
    // never slides sideways; the rest of the height (the pitch's rise, the body's dip) is a small slide of the hip
    // along the body's vertical (a shoulder in its socket), which moves the paw straight up or down only
    const rho = Math.hypot(dx, dy);
    const y2 = THREE.MathUtils.clamp(dy + L.lift * wake + crouch * wake, -0.98 * rho, 0.98 * rho);
    const x2 = Math.sign(dx || 1) * Math.sqrt(Math.max(1e-6, rho * rho - y2 * y2));
    let ph = Math.atan2(y2, x2) - Math.atan2(dy, dx);
    ph = L.pph + THREE.MathUtils.clamp(wrapPi(ph - L.pph), -mA, mA); L.pph = ph;
    const yFinal = dx * Math.sin(ph) + y1c * Math.cos(ph);
    L.rise = y1c - dy;
    qx.setFromAxisAngle(X, wrapPi(th));
    qz.setFromAxisAngle(Z, wrapPi(ph));
    L.group.quaternion.copy(qz).multiply(qx);
    const pawLift = (pawHalf.get(L) ?? 1) * Math.abs(Math.sin(th)); // the tilted paw's low end kept out of the ground
    let sl = THREE.MathUtils.clamp(target.y - L.hip.y - yFinal + pawLift, -SLIDE_DN, SLIDE_UP);
    sl = L.psl + THREE.MathUtils.clamp(sl - L.psl, -0.25 * stepK, 0.25 * stepK); L.psl = sl;
    L.group.position.set(L.hip.x, L.hip.y + sl, L.hip.z);
    // the leg module rides the group; the paw is counter-turned so it stays level on the ground
    restPose(L.leg.key);
    restPose(L.foot.key); // the paw rides the leg rigidly (fixer 29 Nov)
  }

  function gait(dt: number): void {
    const travel = Math.abs(speed) * dt + Math.abs(turnRate) * dt * 7;
    // round 5 (TEEN): an amble at speed (the same lateral sequence, so no phase jumps): the duty drops and the stride
    // grows with speed (gk 0 = walk ... 1 = full run); gk is 0 for the old model, so its gait is unchanged
    const gk = strideRun > 0 ? THREE.MathUtils.clamp((Math.abs(speed) - 4) / 12, 0, 1) : 0;
    const duty = CHIMERA.duty + (dutyRun - CHIMERA.duty) * gk;
    const strideNow = strideFit + (Math.max(strideFit, strideRun) - strideFit) * gk;
    const D = strideNow / duty;
    // settle at rest: keep stepping until every planted foot is near its stance point and no paw is mid-air
    let worst = 0, airborne = false;
    for (const L of legs) {
      tmp.copy(L.footRest); root.localToWorld(tmp);
      const e = Math.hypot(tmp.x - L.planted.x, tmp.z - L.planted.z);
      if (!L.swinging && e > worst) worst = e;
      if (L.swinging && L.s > 0.03 && L.s < 0.97) airborne = true;
    }
    if (travel > 1e-4) { phase += travel / D; frozen = false; }
    else if (worst > CHIMERA.settle || airborne) { phase += (3 * dt) / D; frozen = false; }
    else frozen = true;
    phase -= Math.floor(phase);
    const dir = speed >= 0 ? 1 : -1;
    const moving = Math.min(1, Math.abs(speed) / 4 + Math.abs(turnRate) * 1.5);
    for (const L of legs) {
      let ph = phase + L.offset; ph -= Math.floor(ph);
      const inSwing = ph >= duty;
      if (!frozen && inSwing && !L.swinging) { L.swinging = true; L.aimLocked = false; L.swingFrom.copy(L.planted); }
      if (L.swinging) {
        L.s = inSwing ? (ph - duty) / (1 - duty) : 1;
        // landing point: the stance point ahead by half a stroke in the direction of travel (now, as the body moves)
        // it follows the body until 60 % of the swing, then stays put so the paw comes down on one spot (no skid)
        if (L.s < 0.6 || !L.aimLocked) {
          tmp.copy(L.footRest); tmp.z += moving * (centreOf(L) + dir * strideNow * 0.5);
          // round 5 (TEEN): lead the landing by how far the body still travels before the foot is down (at a run the
          // body covers ~2.7 m in the last 40 % of a swing; without this the stance ran out of leg and the feet slid)
          if (TR && strideRun > 0) tmp.z += speed * (1 - Math.min(L.s, 0.6)) * (1 - duty) * D / Math.max(1, Math.abs(speed)) * Math.min(1, Math.abs(speed) / 6);
          root.localToWorld(tmp);
          L.swingTo.copy(tmp); L.aimLocked = L.s >= 0.6;
        }
        tmp.copy(L.swingTo);
        const e = smooth01(L.s);
        L.cur.lerpVectors(L.swingFrom, tmp, e);
        const lift = gLift * (0.55 + 0.45 * moving) * Math.sin(Math.PI * L.s);
        L.cur.y = ctx.level.groundY(L.cur.x, L.cur.z) + lift;
        L.lift = lift;
        if (L.s >= 1) {
          L.swinging = false; L.planted.copy(L.cur); L.planted.y = ctx.level.groundY(L.cur.x, L.cur.z);
          ctx.events.emit('chimera.step', { foot: L.foot.key, at: L.planted });
        }
      } else {
        L.cur.copy(L.planted);
        L.lift = 0;
      }
    }
  }

  function placeLegs(): void {
    body.updateMatrixWorld(true);
    invRoot.copy(body.matrixWorld).invert();
    for (const L of legs) {
      // foot centre target in the body frame: the paw rests footRest.y above the ground
      tmp2.set(L.cur.x, L.cur.y + L.footRest.y, L.cur.z).applyMatrix4(invRoot);
      // blend from the rest pose while waking up (hand-over)
      tmp.lerpVectors(L.footRest, tmp2, wake);
      solveLeg(L, tmp);
    }
  }

  function animate(dt: number): void {
    const w = wake;
    const moving = Math.min(1, Math.abs(speed) / 6);
    // body: two dips a cycle, roll toward the swinging side, breathing at rest, crouch for brace and strike wind-up
    // the body dips as the legs angle out (their mean rise), and breathes at rest
    let rise = 0;
    for (const L of legs) rise += L.rise;
    const bob = (legs.length ? -0.85 * (rise / legs.length) : 0) + 0.05 * Math.sin(t * 1.3) * (1 - moving);
    const roll = 0; // no body roll: it would swing the hips sideways over planted paws (a visible slide)
    chargeS += ((chargeT > 0 ? 1 : 0) - chargeS) * Math.min(1, dt * 6); // fixer 2: eased (a step tipped the tail 0.4 m)
    const chargeK = chargeS;
    gripK += ((gripping ? 1 : 0) - gripK) * Math.min(1, dt * 6);
    wrenchK = Math.max(0, wrenchK - dt * 4);
    jolt *= Math.exp(-dt * 6);
    // lean into turns (a heavy body swings out over the planted legs), a jolt on hits
    lean += (THREE.MathUtils.clamp(-turnRate * 0.06, -0.045, 0.045) - lean) * Math.min(1, dt * 3);
    const slamU = slamT >= 0 ? Math.min(1, slamT / 0.9) : -1;
    crouch += ((bracing ? 0.55 : 0) + 0.3 * gripK + (strikeT >= 0 && strikeT < CHIMERA.strikeWind ? 0.12 * Math.ceil((strikeT / CHIMERA.strikeWind) * 5) : 0) - crouch) * Math.min(1, dt * 7);
    const lungeGoal = strikeT >= CHIMERA.strikeWind ? 1.2 : 0;
    lunge += (lungeGoal - lunge) * Math.min(1, dt * (lungeGoal > lunge ? 14 : 4));
    // round 5 (TEEN moves): the whip's crouch before the hop and after the landing, the finisher's rear-up, the hold's
    // lean in (rooted), a jolt to the side of each claw swipe
    const whipCrouch = whipT >= 0 && (whipT < WHIP_PRE || whipT > WHIP_PRE + WHIP_AIR) ? 0.7 : 0;
    const rearGoal = finT >= 0 ? (finT < 0.28 ? 1 : finT < FIN_HIT ? 1 - (finT - 0.28) / (FIN_HIT - 0.28) * 1.4 : -0.3 * (1 - (finT - FIN_HIT) / (FIN_DUR - FIN_HIT))) : rooted ? 0.22 : 0;
    rearK += (rearGoal - rearK) * Math.min(1, dt * (finT >= 0 ? 16 : 6));
    body.position.set(0, (bob - crouch - whipCrouch) * w + lift + 1.1 * Math.max(0, rearK) * w, lunge * w);
    const slamRoll = slamU >= 0 ? slamSide * 7 * DEG * Math.sin(Math.PI * slamU) : 0;
    body.rotation.set((-1.5 * chargeK * DEG + (strikeT >= CHIMERA.strikeWind ? 2.5 * DEG : 0) + 2 * DEG * gripK + 3 * DEG * wrenchK - 9 * DEG * rearK) * w, 0, (roll + lean + slamRoll + jolt) * w);
    if (spinA !== 0) { q1.setFromAxisAngle(Y, spinA); body.quaternion.premultiply(q1); }
    // head: turn toward the Ridgeback (limited), low for the charge and the lunge
    let yawGoal = 0, lookP = 0;
    // art pass: the head follows the player's sight (CHIMERA is always the player's), else the nearest live Ember
    let look: THREE.Vector3 | null = null;
    if (ctx.aim?.point) look = tmp.copy(ctx.aim.point);
    else if (ctx.ember && ctx.ember.state !== 'dead') { ctx.ember.aimPoint(tmp); look = tmp; }
    if (look) {
      root.worldToLocal(tmp);
      yawGoal = THREE.MathUtils.clamp(Math.atan2(tmp.x, Math.max(1, tmp.z - 8)), -18 * DEG, 18 * DEG);
      lookP = THREE.MathUtils.clamp(-Math.atan2(tmp.y - 6.5, Math.max(4, tmp.z - 8)), -8 * DEG, 7 * DEG);
    }
    // the slam: the head hauls the Ridgeback round and down to one side
    if (slamU >= 0) yawGoal = slamSide * 24 * DEG * Math.sin(Math.PI * Math.min(1, slamU * 1.3));
    headYaw += (yawGoal - headYaw) * Math.min(1, dt * (slamU >= 0 ? 9 : 2.5));
    breathe = Math.sin(t * 1.6);
    const pitchGoal = lookP * (1 - gripK) + 0.8 * DEG * breathe * (1 - moving) + (gripK > 0.5 ? 0.7 * DEG * Math.sin(t * 31) : 0) + 10 * gripK * DEG - 9 * DEG * wrenchK + (slamU >= 0 ? 14 * DEG * Math.sin(Math.PI * slamU) : 0) + 8 * chargeK * DEG + (strikeT >= CHIMERA.strikeWind ? 6 * DEG : 0) + 1.2 * DEG * moving * Math.sin(4 * Math.PI * phase + 0.6);
    headPitch += (pitchGoal - headPitch) * Math.min(1, dt * 6);
    // the neck slides forward a little as the head turns, so the head's back corners never cut into the hull
    const hw = has('kit.core#0') ? 1.6 : 1.5;
    head.position.set(headPivot.x, headPivot.y, headPivot.z + hw * Math.abs(Math.sin(headYaw * w)) + 0.02);
    q1.setFromAxisAngle(Y, headYaw * w); q2.setFromAxisAngle(X, headPitch * w);
    head.quaternion.copy(q1).multiply(q2);
    // jaw: open while charging or lunging, clamps on a bite
    biteT = Math.max(0, biteT - dt);
    // art pass: the bite snaps (wide, then shut) and a hold clenches the jaw a little past shut
    snapT = Math.max(0, snapT - dt);
    // R20 (cast=mil): there is no bite: the jaw only breathes (the teen cast keeps its old jaw)
    const jawGoal = !TEEN ? 2 * DEG * (0.5 + 0.5 * Math.sin(t * 0.7)) : snapT > 0.16 ? 26 * DEG : biteT > 0 || gripK > 0.5 ? -1.5 * DEG : (chargeT > 0 || (strikeT >= 0 && strikeT < CHIMERA.strikeWind + 0.25)) ? 22 * DEG : 2 * DEG * (0.5 + 0.5 * Math.sin(t * 0.7));
    jawOpen += (jawGoal - jawOpen) * Math.min(1, dt * (snapT > 0 ? 22 : jawGoal < jawOpen ? 10 : 6)); // fixer 2: 18 popped the chin gun 1.21 m a step in a charge bite
    jaw.quaternion.setFromAxisAngle(X, jawOpen * w);
    // tail: yaw sway only (the boom, the balance tail and the fan touch the deck and rotor on flat faces by design)
    const sway = (2.5 * DEG * Math.sin(t * 0.9) + 4 * DEG * moving * Math.sin(2 * Math.PI * phase + 1.2) - turnRate * 0.15) * w;
    tail.quaternion.setFromAxisAngle(Y, THREE.MathUtils.clamp(sway, -6 * DEG, 6 * DEG));
    for (let i = 0; i < plainKeys.length; i++) restPose(plainKeys[i]);
    // breathing: the torso plates swell a little (about the chest centre)
    if (bodyKit && bodyKit.g >= 1) {
      const sb = 1 + 0.012 * breathe * w;
      bodyKit.mesh.scale.set(sb, 1 + 0.016 * breathe * w, 1);
      bodyKit.mesh.position.set(0, 6 * (1 - bodyKit.mesh.scale.y), 0);
    }
    // nine-tail fan: a slow roll sway about its own length
    let ff = 0;
    if (has('kit.tail#0')) {
      q1.setFromAxisAngle(Z, (3 * DEG * Math.sin(t * 1.4 + 0.5) + 3 * DEG * moving * Math.sin(2 * Math.PI * phase)) * w);
      quat.copy(local['kit.tail#0'].quat).multiply(q1);
      pose('kit.tail#0', lpos('kit.tail#0', lp), quat);
      // the kit's fan rides the rack; a salvo flares it (arms spread, the fan rears back), then it settles
      fanFlare = Math.max(0, fanFlare - dt * 0.9);
      ff = fanFlare > 0.75 ? (1 - fanFlare) / 0.25 : fanFlare / 0.75;
      fanGroup.position.copy(lpos('kit.tail#0', lp));
      q2.setFromAxisAngle(X, -14 * DEG * ff); fanGroup.quaternion.copy(quat).multiply(q2);
      const spread = (12 * ff + 1.5 * Math.sin(t * 1.1)) * DEG;
      fanL.rotation.set(0, 0, 0); fanL.rotateOnAxis(tmp2.set(0, Math.cos(58 * DEG), Math.sin(58 * DEG)), spread);
      fanR.rotation.set(0, 0, 0); fanR.rotateOnAxis(tmp2.set(0, Math.cos(58 * DEG), Math.sin(58 * DEG)), -spread);
    }
    // carapace: breathe about the inner edge (outer edge up only, away from the guns below)
    // the shell guard flares both wings up (outer edges high, a wall over the flanks)
    flare += ((guardOn ? 1.08 : 0) - flare) * Math.min(1, dt * (guardOn ? 14 : 3));
    for (const k of wingKeys) {
      const side = wingSide.get(k)!;
      const a = (1.2 + 1.2 * Math.sin(t * 1.1 + (side > 0 ? 0 : 1.7)) + 1.5 * moving * (0.5 + 0.5 * Math.sin(4 * Math.PI * phase)) + 40 * flare) * DEG * w;
      wingGroup.get(k)!.quaternion.setFromAxisAngle(wingAxis.get(k)!, -side * a);
      restPose(k);
    }
    // tusks: lift for the strike (about their root end, up and away from the forelegs)
    tusk += ((strikeT >= 0 ? 1 : chargeK * 0.4) - tusk) * Math.min(1, dt * 6);
    for (const k of hornKeys) {
      const len = ctx.machines.modules[k]?.piece.size[2] ?? 2.8;
      q1.setFromAxisAngle(X, -12 * DEG * tusk * w);
      tmp.set(0, 0, -len / 2);
      tmp2.copy(tmp).applyQuaternion(q1).sub(tmp).negate().applyQuaternion(local[k].quat);
      lpos(k, pos).add(tmp2);
      quat.copy(local[k].quat).multiply(q1);
      pose(k, pos, quat);
    }
    // guns: recoil back along the barrel (asp guns), mortars kick up a little
    for (const k in recoil) {
      recoil[k] = Math.max(0, recoil[k] - dt * 3);
      const r = recoil[k] * recoil[k];
      const g = gunGroup.get(k);
      if (g) {
        // the mount slides back along the barrel (mortars kick up)
        g.position.copy(pivotOf.get(g)!);
        if (k.startsWith('beh.mortar')) g.position.y += 0.12 * r; else { tmp.set(0, 0, -0.3 * r).applyQuaternion(local[k].quat); g.position.add(tmp); }
        restPose(k);
        continue;
      }
      lpos(k, pos);
      tmp.set(0, 0, -0.3 * r).applyQuaternion(local[k].quat); pos.add(tmp);
      pose(k, pos, local[k].quat);
    }
    if (M) animateModel(dt, w, moving, chargeK, ff);
  }

  /** the real model's own touches on top of the rig groups (each part turns about its own joint):
   *  the body leans a little after the sight (the head is part of the body), the crane arm aims with the head and
   *  lifts / clamps with the jaw, the rotor spins, the fan sways with the tail and flares on a salvo, the torso breathes */
  function animateModel(dt: number, w: number, moving: number, chargeK: number, ff: number): void {
    const H = M!;
    H.bodyM.rotation.set(headPitch * 0.2 * w, headYaw * 0.1 * w, 0);
    const bm = H.bodyMesh;
    if (bm.g >= 1) {
      const sb = 1 + 0.01 * breathe * w, sy = 1 + 0.012 * breathe * w;
      bm.mesh.scale.set(sb, sy, 1);
      bm.mesh.position.set(-bm.piv.x * sb, -bm.piv.y * sy, -bm.piv.z);
    }
    if (TR) { animateTeen(dt, w, moving, chargeK, ff); return; }
    // crane: yaw with the head (it swings in toward the face only a little), pitch with the head, up as the jaw opens
    const cy = THREE.MathUtils.clamp(headYaw, -18 * DEG, 4 * DEG);
    q1.setFromAxisAngle(Y, cy * w); q2.setFromAxisAngle(X, (0.9 * headPitch - 0.55 * jawOpen) * w);
    H.crane.quaternion.copy(q1).multiply(q2);
    rotorAng += dt * (1.6 + 5 * moving + 6 * chargeK + 3 * ff);
    H.rotor.rotation.set(0, rotorAng, 0);
    // fan: the tail's sway about the fan's own base; a salvo rears it up and spreads the arms
    H.fan.quaternion.copy(tail.quaternion);
    // R20 (cast=mil): the whip swings the fan out and lags it behind the spin; the grapple line throw rears it up over
    // the back (milMoves.grapple)
    const wu = air?.kind === 'whip' && air.t >= 0 ? Math.min(1, air.t / air.dur) : -1, wk = wu >= 0 ? Math.sin(Math.PI * wu) : 0;
    fanRear += ((craneMode ? 1 : 0) - fanRear) * Math.min(1, dt * (craneMode ? 14 : 5));
    q1.setFromAxisAngle(Y, -whipDir * 26 * DEG * wk); H.fan.quaternion.multiply(q1);
    q1.setFromAxisAngle(X, 16 * DEG * ff + FAN_WHIP * wk + FAN_REAR * fanRear); H.fan.quaternion.multiply(q1);
    q1.setFromAxisAngle(Z, (2 * DEG * Math.sin(t * 1.4 + 0.5) + 2 * DEG * moving * Math.sin(2 * Math.PI * phase)) * w); H.fan.quaternion.multiply(q1);
    const fe = H.fanMesh.g >= 1 ? 1 : 0;
    if (fe) H.fanMesh.mesh.scale.set(1 + 0.45 * ff + 0.4 * wk, 1 + 0.06 * ff + 0.35 * wk, 1 + 0.1 * ff + 0.35 * wk);
  }

  /** round 4 integrator (TEEN model): the head turns to the sight and nods / strikes on the charge and the smash (the eyes
   *  flash); the wings idle-flap, spread on the charge and fold back over the shell on GUARD; the dragon tail sways and
   *  whips on FIRE and POWER; the fan sways and rears up when firing; the crane arm aims with the head, rears its dragon
   *  head on the charge and strikes down on the hit; the shell does not lift (a lifted shell shows the dark lid under it):
   *  GUARD pulses its cyan hex lines. No rotor. */
  function animateTeen(dt: number, w: number, moving: number, chargeK: number, ff: number): void {
    const H = M!, T = TR!;
    tNod = Math.max(0, tNod - dt); tEye = Math.max(0, tEye - dt); tFire = Math.max(0, tFire - dt); tWhip = Math.max(0, tWhip - dt);
    const hit = tNod > 0 ? Math.sin(Math.PI * Math.min(1, (0.7 - tNod) / 0.7)) : 0;
    craneS += ((chargeK > 0.3 ? 1 : 0) - craneS) * Math.min(1, dt * 4);
    // crane: aims with the head, rears on the charge, strikes down on the hit
    // round 5: the grapple: the crane's dragon head rears, then snaps forward as the cable flies, and points at what it
    // holds (small turns: the arm pivots at the rear mast, 16 m behind its head)
    craneK += ((craneMode ? 1 : 0) - craneK) * Math.min(1, dt * 12);
    craneThrowT += dt;
    let gy = 0, cgp = 0;
    if (craneK > 0.001) {
      tmp.copy(craneAt); H.bodyM.updateWorldMatrix(true, false); H.bodyM.worldToLocal(tmp);
      tmp.sub(H.crane.position);
      gy = THREE.MathUtils.clamp(Math.atan2(tmp.x, Math.max(4, tmp.z)), -8 * DEG, 8 * DEG);
      cgp = craneMode === 'throw' ? (craneThrowT < 0.12 ? -13 * DEG : 5 * DEG) : 3 * DEG;
    }
    q1.setFromAxisAngle(Y, (THREE.MathUtils.clamp(headYaw * 0.8, -14 * DEG, 14 * DEG) * (1 - craneK) + gy * craneK) * w);
    q2.setFromAxisAngle(X, ((0.6 * headPitch - 5 * DEG * craneS * (1 - hit) + 9 * DEG * hit + 0.6 * DEG * breathe) * (1 - craneK) + cgp * craneK) * w);
    H.crane.quaternion.copy(q1).multiply(q2);
    // head: to the sight (the rig's yaw / pitch), lower on the charge, a nod on the hit
    q1.setFromAxisAngle(Y, THREE.MathUtils.clamp(headYaw * 1.25, -24 * DEG, 24 * DEG) * w);
    q2.setFromAxisAngle(X, THREE.MathUtils.clamp(0.8 * headPitch + 6 * DEG * chargeK + 14 * DEG * hit, -12 * DEG, 20 * DEG) * w);
    T.head.quaternion.copy(q1).multiply(q2);
    T.headPaint.line.value = 0.3 + 3.2 * Math.min(1, tEye / 0.25) + 0.8 * chargeK;
    // wings: slow idle flap (a beat a stride when walking), spread up on the charge / smash, fold back on GUARD
    const pounceOn = air?.kind === 'pounce' || finT >= 0;
    wingS += ((chargeK > 0.05 || hit > 0 || pounceOn ? 1 : 0) - wingS) * Math.min(1, dt * (chargeK > 0.05 || pounceOn ? 9 : 2.5));
    wingF += ((guardOn ? 1 : air?.kind === 'dash' ? 0.5 : 0) - wingF) * Math.min(1, dt * (guardOn || air ? 8 : 3));
    const flap = 3 * Math.sin(t * 1.1) + 3 * moving * Math.sin(4 * Math.PI * phase + 0.5);
    const up = (flap * (1 - wingF) + 18 * wingS - 14 * wingF) * DEG * w;
    const back = (-8 * wingS + 32 * wingF) * DEG * w;
    q1.setFromAxisAngle(Y, back); q2.setFromAxisAngle(Z, up); T.wingL.quaternion.copy(q1).multiply(q2);
    q1.setFromAxisAngle(Y, -back); q2.setFromAxisAngle(Z, -up); T.wingR.quaternion.copy(q1).multiply(q2);
    // dragon tail: sway (more as it walks, out of the turn), a whip on FIRE and POWER
    if (T.dtail) {
      const whip = tWhip > 0 ? Math.sin(Math.PI * 2 * (1 - tWhip / 0.6)) * (tWhip / 0.6) : 0;
      const sw = (6 * Math.sin(t * 1.3) + 9 * moving * Math.sin(2 * Math.PI * phase + 0.7) + 22 * whip) * DEG - turnRate * 0.3;
      q1.setFromAxisAngle(Y, THREE.MathUtils.clamp(sw, -30 * DEG, 30 * DEG) * w); q2.setFromAxisAngle(X, (2 * Math.sin(t * 0.9 + 1) - 6 * Math.abs(whip)) * DEG * w);
      T.dtail.quaternion.copy(q1).multiply(q2);
      // round 5: the TAIL WHIP: the tail swings out straight to the side, a little up, and stretches out long
      const lashGoal = whipT >= 0 && whipT < WHIP_PRE + WHIP_AIR + 0.02 ? 1 : 0;
      lashK += (lashGoal - lashK) * Math.min(1, dt * (lashGoal ? 26 : 10));
      if (lashK > 0.001) {
        q1.setFromAxisAngle(Y, wrapPi(-Math.PI / 2 - tailYaw0) * lashK);
        q2.setFromAxisAngle(Z, -12 * DEG * lashK);
        q3.copy(q2).multiply(q1);
        T.dtail.quaternion.slerp(q3, lashK);
      }
      if (tailS) tailS.scale.set(1 + 1.7 * lashK, 1 + 0.15 * lashK, 1 + 0.15 * lashK);
    }
    // fan: the tail's sway; rears up and spreads when firing (gun pods) and on a salvo
    const fl = Math.max(ff, tFire > 0 ? 0.55 * Math.sin(Math.PI * Math.min(1, (0.45 - tFire) / 0.45)) : 0, 0.9 * lashK); // round 5: the booms fan out with the whip
    H.fan.quaternion.copy(tail.quaternion);
    q1.setFromAxisAngle(Z, FAN_ROLL); H.fan.quaternion.multiply(q1); // the fan's rest roll: stood up behind the shell, centred
    q1.setFromAxisAngle(X, (12 * fl + 1.2 * Math.sin(t * 1.2)) * DEG * w); H.fan.quaternion.multiply(q1);
    q1.setFromAxisAngle(Z, (2 * Math.sin(t * 1.4 + 0.5) + 2.5 * moving * Math.sin(2 * Math.PI * phase)) * DEG * w); H.fan.quaternion.multiply(q1);
    if (H.fanMesh.g >= 1) H.fanMesh.mesh.scale.set(1 + 0.12 * fl, 1 + 0.12 * fl, 1 + 0.08 * fl);
    // shell: stays on; GUARD lights its hex lines (pulsing)
    carapaceL.quaternion.identity();
    const gp = guardGlow * (0.75 + 0.25 * Math.sin(t * 9));
    T.shellPaint.line.value = 0.22 + 4 * gp;
    model!.shieldMat.emissive.setRGB(0.3, 0.42, 0.75).multiplyScalar(0.45 * gp); // the whole shell lights up a little too
    T.bodyPaint.line.value = 0.22 + 0.5 * chargeK;
  }
  /** the teen eye glint (the bite, the charge): two glints at the fox's eyes */
  function eyeGlint(): void {
    if (!TR || !active) return;
    tEye = 0.5;
    for (const e of TR.eyes) { tmp.copy(e); TR.head.updateWorldMatrix(true, false); TR.head.localToWorld(tmp); ctx.fx?.glint(tmp, { size: 5, color: 0x9ff4ff, intensity: 5, life: 0.35 }); }
  }

  /** fixer 2 (R2 sink): after the legs are placed, the lowest corner of every leg and paw box (the hinged leg as its
   *  two halves) is measured against the ground under it; if any is below, the whole body is lifted by that much in the
   *  same tick (so nothing ever shows in the ground), and the lift bleeds off slowly (0.5 m/s) when it is not needed. */
  function groundFix(dt: number): void {
    lift = Math.max(0, lift - 0.5 * dt);
    root.updateMatrixWorld(true);
    let need = 0;
    for (const L of legs) {
      const soles = modelFeet.get(L);
      if (soles) {
        // the real model: the corners of the leg's own sole
        for (const p of soles) {
          cv.copy(p).applyMatrix4(L.group.matrixWorld);
          const d = ctx.level.groundY(cv.x, cv.z) + 0.03 - cv.y;
          if (d > need) need = d;
        }
        continue;
      }
      for (let n = 0; n < 2; n++) {
        const m = ctx.machines.modules[n ? L.leg.key : L.foot.key];
        if (!m) continue;
        const [sx, sy, sz] = m.piece.size;
        const knee = (n ? L.leg.knee : L.foot.knee) * DEG;
        const halves = m.piece.hinge === 'mid' && Math.abs(knee) > 1e-4 ? 2 : 1;
        for (let h = 0; h < halves; h++) {
          for (let i = 0; i < 8; i++) {
            const ex = (i & 1 ? 0.5 : -0.5) * sx, ey = (i & 2 ? 0.5 : -0.5) * sy;
            if (halves === 1) cv.set(ex, ey, (i & 4 ? 0.5 : -0.5) * sz);
            else if (h === 0) cv.set(ex, ey, (i & 4 ? 0 : -0.5) * sz);
            else {
              // half b: turned by the knee about X on the outer face of the bend (sandbox rule)
              const ay = knee > 0 ? sy / 2 : -sy / 2, ez = (i & 4 ? 0.5 : 0) * sz;
              const c = Math.cos(knee), s2 = Math.sin(knee), yy = ey - ay;
              cv.set(ex, ay + c * yy - s2 * ez, s2 * yy + c * ez);
            }
            cv.applyMatrix4(m.obj.matrixWorld);
            const d = ctx.level.groundY(cv.x, cv.z) + 0.03 - cv.y; // 3 cm margin (the record showed 0.046 m at a berm)
            if (d > need) need = d;
          }
        }
      }
    }
    if (need > 0) {
      lift += need;
      body.position.y += need;
      root.updateMatrixWorld(true);
    }
  }

  function moveRoot(dt: number, input: { move: number; turn: number }): void {
    let v = 0, turn = 0;
    if (strikeT >= 0) {
      strikeT += dt;
      const dx = strikeTo.x - root.position.x, dz = strikeTo.z - root.position.z;
      const goalYaw = Math.atan2(dx, dz);
      turn = THREE.MathUtils.clamp(wrapPi(goalYaw - api.yaw), -CHIMERA.turn * 2 * dt, CHIMERA.turn * 2 * dt) / Math.max(dt, 1e-6);
      const d = Math.hypot(dx, dz) - (CHIMERA.head[2] + 2);
      if (d > 0) v = Math.min(strikeT >= CHIMERA.strikeWind ? 18 : 8, d / Math.max(dt, CHIMERA.strikeWind + CHIMERA.strikeLunge - strikeT));
      if (strikeT >= CHIMERA.strikeWind + CHIMERA.strikeLunge + 0.6) strikeT = -1;
    } else if (air) {
      airStep(dt);
      return;
    } else if (rooted) {
      // round 5 (TEEN): the grapple hold: no walking, it turns to face what it holds
      v = 0;
      const goalYaw = Math.atan2(rootFace.x - root.position.x, rootFace.z - root.position.z);
      turn = THREE.MathUtils.clamp(wrapPi(goalYaw - api.yaw) * 8, -mTurn, mTurn);
    } else if (gripping) {
      v = 0; turn = -input.turn * CHIMERA.turn * 0.25;
    } else if (chargeT > 0) {
      chargeT -= dt;
      v = CHIMERA.chargeSpeed;
      turn = -input.turn * CHIMERA.turn * 0.5;
    } else {
      turn = -input.turn * mTurn;
      v = input.move > 0 ? input.move * mFwd : input.move * mBack;
      // round 5 (TEEN): at a full run it turns wider (the planted feet cannot follow a 230 deg/s turn at 18 m/s)
      // round 5 integrator: tighter cap while galloping (planted feet slid up to 0.4 m a tick running in tight circles)
      if (TR && strideRun > 0) turn *= 1 - 0.72 * THREE.MathUtils.clamp((Math.abs(speed) - 4) / 10, 0, 1);
      if (bracing) { v = 0; turn = 0; }
      // round 5: the whip is thrown on the spot
      if (whipT >= 0) { v = 0; turn = 0; }
    }
    // a heavy beast: speed eases in and out (round 5 TEEN: much quicker, mAcc / mTurnAcc)
    speed += (v - speed) * Math.min(1, dt * (chargeT > 0 || strikeT >= 0 ? 6 : mAcc));
    turnRate += (turn - turnRate) * Math.min(1, dt * mTurnAcc);
    api.yaw += turnRate * dt;
    root.position.x += Math.sin(api.yaw) * speed * dt;
    root.position.z += Math.cos(api.yaw) * speed * dt;
    if (slamT >= 0) { slamT += dt; if (slamT > 1.1) slamT = -1; }
    if (knockT > 0) {
      // knocked back: the push eases out over 0.45 s
      const k = Math.min(dt, knockT) / 0.45 * 2 * (knockT / 0.45);
      root.position.x += knockV.x * k; root.position.z += knockV.z * k;
      knockT = Math.max(0, knockT - dt);
    }
    ctx.level.clampToArena(root.position);
    groundRoot();
    root.updateMatrixWorld(true);
  }
  /** fixer 29 Nov: root height and pitch from the ground under the fore and hind paws (the charge buried the forelegs
   *  in the berm with the root at y = 0), and the belly kept clear of the ground under the body's middle */
  function groundRoot(): void {
    const s = Math.sin(api.yaw), c = Math.cos(api.yaw), x = root.position.x, z = root.position.z, g = ctx.level;
    const yF = g.groundY(x + s * zFore, z + c * zFore), yH = g.groundY(x + s * zHind, z + c * zHind);
    let y = (yF + yH) / 2;
    const pitch = THREE.MathUtils.clamp(Math.atan2(yF - yH, zFore - zHind), -14 * DEG, 14 * DEG);
    for (let i = 0; i <= 6; i++) {
      const zz = zHind - 3 + ((CHIMERA.head[2] + 3 - zHind + 3) * i) / 6; // hind feet to beyond the jaw
      const lift = g.groundY(x + s * zz, z + c * zz) - (y + Math.tan(pitch) * (zz - (zFore + zHind) / 2)) - (belly - 0.3);
      if (lift > 0) y += lift;
    }
    // fixer 2 (R2 pops): the tail is 14 m from the root, so the ground pitch turns at most 0.8 deg a step
    rootPitch += THREE.MathUtils.clamp(pitch - rootPitch, -0.8 * DEG * stepK, 0.8 * DEG * stepK);
    // fixer 2: the root height follows the ground at most 0.3 m a step (crossing the berm it jumped 0.75 m a step)
    root.position.y += THREE.MathUtils.clamp(y - root.position.y, -0.3 * stepK, 0.3 * stepK);
    root.rotation.set(-rootPitch, api.yaw, 0, 'YXZ');
  }

  // ---- round 5 (R20, TEEN model): the fighting moves. The whip (a hop and one spin with the dragon tail lashed out),
  // the dash and the pounce are AIRBORNE moves: the legs tuck toward a flight pose (no foot is planted, so nothing
  // slides) and all four feet are planted again under the hips on landing. The claws and the finisher pose the front
  // legs over the gait's own solution (the planted point is kept, so the foot comes back to it).
  interface Air { kind: 'whip' | 'dash' | 'pounce'; t: number; dur: number; h: number; spin: number; from: THREE.Vector3; to: THREE.Vector3; yaw0: number; yaw1: number }
  let air: Air | null = null;
  const airFrom = new THREE.Vector3(), airTo = new THREE.Vector3();
  let whipT = -1, whipDir = 1, spinA = 0, lashK = 0, rooted = false, finT = -1, rearK = 0, craneMode: 'throw' | 'hold' | null = null, craneK = 0, craneThrowT = 0;
  const rootFace = new THREE.Vector3(), craneAt = new THREE.Vector3();
  const clawT = [-1, -1];
  const WHIP_PRE = 0.06, WHIP_AIR = 0.38, WHIP_TOTAL = 0.5, CLAW_DUR = 0.24, CLAW_HIT = 0.11, FIN_HIT = 0.36, FIN_DUR = 0.72;
  /** the dragon tail's stretch chain (rest direction in its holder's frame, length) and the crane head (crane frame) */
  let tailDir = new THREE.Vector3(-1, 0, 0), tailLen = 7, tailYaw0 = 0;
  let tailA: THREE.Group | null = null, tailS: THREE.Group | null = null, tailB: THREE.Group | null = null;
  const craneHead = new THREE.Vector3(0, 11, 8.3);
  /** round 5 (R20 "less sluggish"): the teen beast's walk / run numbers (measured: .work/round5/chimera/mobility-*.txt) */
  function mobility(on: boolean): void {
    if (!on) return;
    mFwd = 18; mBack = 9; mTurn = 230 * DEG; mAcc = 10; mTurnAcc = 16; legStep = 1.3; dutyRun = 0.46;
  }
  const easeIO = (u: number): number => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };
  function resetMoves(): void {
    air = null; whipT = -1; spinA = 0; lashK = 0; rooted = false; finT = -1; rearK = 0; clawT[0] = -1; clawT[1] = -1; craneMode = null; craneK = 0;
    if (tailS) tailS.scale.set(1, 1, 1);
  }
  function startAir(kind: Air['kind'], to: THREE.Vector3, dur: number, h: number, spin: number, t0 = 0): void {
    air = { kind, t: t0, dur, h, spin, from: airFrom.copy(root.position), to: airTo.copy(to), yaw0: api.yaw, yaw1: api.yaw };
    if (kind !== 'whip') {
      const dx = to.x - root.position.x, dz = to.z - root.position.z;
      if (Math.hypot(dx, dz) > 1 && kind === 'pounce') air.yaw1 = api.yaw + wrapPi(Math.atan2(dx, dz) - api.yaw);
    }
    speed = 0; turnRate = 0;
  }
  /** one tick of an airborne move: the root follows the arc (and spins the body for the whip) */
  function airStep(dt: number): void {
    const A = air!;
    A.t += dt;
    const u = THREE.MathUtils.clamp(A.t / A.dur, 0, 1);
    if (A.t < 0) { root.updateMatrixWorld(true); return; } // the whip's crouch before the hop
    const e = A.kind === 'pounce' ? u : easeIO(u);
    root.position.x = A.from.x + (A.to.x - A.from.x) * e; root.position.z = A.from.z + (A.to.z - A.from.z) * e;
    ctx.level.clampToArena(root.position);
    if (A.yaw1 !== A.yaw0) api.yaw = A.yaw0 + wrapPi(A.yaw1 - A.yaw0) * easeIO(Math.min(1, u / 0.35));
    const g = ctx.level.groundY(root.position.x, root.position.z);
    root.position.y = g + 4 * A.h * u * (1 - u);
    // pounce: nose up on the way up, down on the way down
    const pitchAir = A.kind === 'pounce' ? -0.16 * Math.cos(Math.PI * u) : A.kind === 'dash' ? 0.05 * Math.sin(Math.PI * u) : 0;
    rootPitch += (pitchAir - rootPitch) * Math.min(1, dt * 10);
    root.rotation.set(-rootPitch, api.yaw, 0, 'YXZ');
    spinA = A.spin * easeIO(u);
    root.updateMatrixWorld(true);
    if (u >= 1) land();
  }
  function land(): void {
    const A = air!;
    air = null; spinA = 0; rootPitch = 0;
    groundRootNow();
    body.rotation.y = 0;
    root.updateMatrixWorld(true);
    // all four feet down under the hips (they were tucked: nothing was planted while in the air)
    for (const L of legs) {
      L.planted.copy(L.footRest); root.localToWorld(L.planted); L.planted.y = ctx.level.groundY(L.planted.x, L.planted.z);
      L.cur.copy(L.planted); L.swinging = false; L.s = 0; L.lift = 0;
      ctx.events.emit('chimera.step', { foot: L.foot.key, at: L.planted });
    }
    phase = 0;
    jolt += A.kind === 'pounce' ? 0.04 : 0.015;
    api.moves && api.moves.onLand?.(A.kind, root.position);
  }
  /** the root straight onto the ground (no rate limit): after a landing */
  function groundRootNow(): void {
    const s = Math.sin(api.yaw), c = Math.cos(api.yaw), x = root.position.x, z = root.position.z, g = ctx.level;
    const yF = g.groundY(x + s * zFore, z + c * zFore), yH = g.groundY(x + s * zHind, z + c * zHind);
    root.position.y = (yF + yH) / 2;
    root.rotation.set(0, api.yaw, 0, 'YXZ');
  }
  /** the legs in the air: toward a flight pose (whip: tucked under; dash and pounce: fore legs reach, hind legs push) */
  function tuckLegs(dt: number): void {
    const k = Math.min(1, dt * 18);
    const kind = air?.kind ?? 'whip';
    for (const L of legs) {
      const front = L.name.endsWith('F');
      const goal = kind === 'whip' ? (front ? 8 : -8) * DEG : kind === 'pounce' ? (front ? -24 : 18) * DEG : (front ? -16 : 14) * DEG;
      L.pth += (goal - L.pth) * k; L.pph += (0 - L.pph) * k; L.psl += ((kind === 'whip' ? -0.5 : -0.2) - L.psl) * k;
      qx.setFromAxisAngle(X, L.pth); qz.setFromAxisAngle(Z, L.pph);
      L.group.quaternion.copy(qz).multiply(qx);
      uAx.set(L.footRest.x - L.hip.x, L.footRest.y - L.hip.y, L.footRest.z - L.hip.z).applyQuaternion(L.group.quaternion).normalize();
      L.group.position.copy(L.hip).addScaledVector(uAx, L.psl);
      L.lift = 1; L.swinging = true;
    }
  }
  /** after the gait: the claw swipes and the finisher pose the front legs (and the body rears for the finisher) */
  const qClaw = new THREE.Quaternion();
  function clawLegs(): void {
    for (let side = 0; side < 2; side++) {
      const L = legs.find((l) => l.name === (side === 0 ? 'LF' : 'RF'));
      if (!L) continue;
      let w = 0, th = 0, ro = 0;
      const ct = clawT[side];
      if (ct >= 0) {
        // raise forward and out (0 - 0.09), rake down and back through the target (0.09 - 0.15), back down (- 0.24)
        if (ct < 0.09) { w = easeIO(ct / 0.09); th = -64 * DEG; ro = 0.18; }
        else if (ct < 0.15) { w = 1; const v = easeIO((ct - 0.09) / 0.06); th = (-64 + 74 * v) * DEG; ro = 0.18 - 0.22 * v; }
        else { w = 1 - easeIO((ct - 0.15) / (CLAW_DUR - 0.15)); th = 10 * DEG; ro = -0.04; }
      }
      if (finT >= 0) {
        let fw = 0, fth = 0;
        if (finT < 0.28) { fw = easeIO(finT / 0.2); fth = -78 * DEG; }
        else if (finT < FIN_HIT + 0.02) { fw = 1; fth = (-78 + 92 * easeIO((finT - 0.28) / 0.1)) * DEG; }
        else { fw = 1 - easeIO((finT - FIN_HIT - 0.02) / (FIN_DUR - FIN_HIT - 0.02)); fth = 14 * DEG; }
        if (fw > w) { w = fw; th = fth; ro = 0.1; }
      }
      if (w <= 0) continue;
      const sd = side === 0 ? 1 : -1;
      qx.setFromAxisAngle(X, th); qz.setFromAxisAngle(Z, sd * ro);
      qClaw.copy(qz).multiply(qx);
      L.group.quaternion.slerp(qClaw, w);
      L.group.position.lerp(L.hip, w);
    }
  }

  /** R20 (cast=mil): the paw pin (the old hold, no jaw): both front paws press forward and down onto the held Ember,
   *  slerped over the gait's solution (gripK eases in and out) */
  const FQ = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const FAN_WHIP = Number(FQ.get('fanwhip') ?? -60) * DEG, FAN_REAR = Number(FQ.get('fanrear') ?? 60) * DEG;
  const fanRim = new THREE.Vector3(0, 0, -6);
  let fanRear = 0;
  function pawPin(): void {
    for (const L of legs) {
      if (!L.name.endsWith('F')) continue;
      const sd = L.name === 'LF' ? 1 : -1;
      qx.setFromAxisAngle(X, -34 * DEG); qz.setFromAxisAngle(Z, -sd * 0.08);
      qClaw.copy(qz).multiply(qx);
      L.group.quaternion.slerp(qClaw, 0.85 * gripK * wake);
    }
  }

  function legG(n: LegName): THREE.Group { return legs.find((L) => L.name === n)?.group ?? body; }

  // ---- the real model (model.ts, chimera-model.glb). Adopted once, while CHIMERA is not up: the kit meshes go, the
  // model's parts go into the rig groups (or into holders at their own joints that copy a rig group's turn), the legs'
  // hips and feet become the model's (so a planted foot is the model's sole), the gun mounts, the lance and the salvo
  // rack move onto the model's surface (muzzles), and every module hides under it. URL chimerakit=1 keeps the kit.
  interface ModelRig {
    bodyM: THREE.Group; crane: THREE.Group; rotor: THREE.Group; fan: THREE.Group;
    bodyMesh: KitMesh; fanMesh: KitMesh;
  }
  let M: ModelRig | null = null;
  let rotorAng = 0;
  /** round 4 integrator (TEEN only): the teen model (chimera-teen.glb) has extras head, wingL, wingR, dragonTail and
   *  no rotor; its own touches (animateTeen) replace the old model's rotor spin, side shield flare and one-piece head.
   *  Points are kept in their holder's frame: eyes / mouth (head), pods (their wing), shell spots (carapaceL), fan tips
   *  (fan), the dragon tail's head (dragonTail). */
  interface TeenRig {
    head: THREE.Group; wingL: THREE.Group; wingR: THREE.Group; dtail: THREE.Group | null;
    headPaint: ChimeraPaint; shellPaint: ChimeraPaint; bodyPaint: ChimeraPaint;
    eyes: THREE.Vector3[]; mouth: THREE.Vector3; pods: THREE.Vector3[]; shell: THREE.Vector3[]; fanTips: THREE.Vector3[]; tailTip: THREE.Vector3;
  }
  let TR: TeenRig | null = null;
  /** the bite point (headPos) in the beast frame: the old model's jaw, or the teen fox's mouth */
  let headOff: [number, number, number] = [CHIMERA.head[0], CHIMERA.head[1], CHIMERA.head[2]];
  let bodyR: number | undefined;
  /** teen touches: nod / strike (s left), eye flash, fire flare, tail whip, wing spread and fold, crane rear */
  let tNod = 0, tEye = 0, tFire = 0, tWhip = 0, wingS = 0, wingF = 0, craneS = 0;
  const modelFeet = new Map<Leg, THREE.Vector3[]>();
  function adoptModel(m: ChimeraModel): void {
    model = m;
    for (const k of kit) { k.mesh.parent?.remove(k.mesh); k.mesh.geometry.dispose(); }
    kit.length = 0;
    bodyKit = null;
    const P = m.parts;
    const teen = TEEN && !!m.extras.head && !!m.extras.wingL && !!m.extras.wingR;
    let headMat: ModelMaterial = m.mat;
    let paints: { body: ChimeraPaint; shell: ChimeraPaint; head: ChimeraPaint } | null = null;
    if (teen) {
      // its own head material (the eyes flash on their own) and the paint grade on all three (teenpaint.ts)
      headMat = new ModelMaterial(m.mat.map!, kitMat.cel); headMat.sat.value = m.mat.sat.value;
      paints = { body: paintChimera(m.mat, 0.22), shell: paintChimera(m.shieldMat, 0.22, true), head: paintChimera(headMat, 0.3) };
    }
    const mesh = (part: string, geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, piv: THREE.Vector3, shadow = true, sx = 1): KitMesh => {
      const me = new THREE.Mesh(geo, mat);
      me.name = `chimera-model:${part}`;
      me.castShadow = shadow; me.receiveShadow = true;
      parent.add(me);
      const w = MW[part] ?? [0.2, 0.9];
      const km: KitMesh = { part, mesh: me, piv: piv.clone(), a: w[0], b: w[1], g: 1, sx, sh: shadow, full: geo, lite: simplify(geo, 0.32) };
      if (km.lite) addShadowLod(me, km.lite); // round 3 (TEEN budget): its shadow is drawn with the light version
      setKitGrow(km, 1);
      kit.push(km);
      return km;
    };
    const holder = (name: string, parent: THREE.Object3D, at: THREE.Vector3): THREE.Group => {
      const g = new THREE.Group(); g.name = `chimera-model-${name}`; g.position.copy(at); parent.add(g); return g;
    };
    // body: in a holder at the chest (the lean after the sight turns about it); crane, rotor and fan ride it
    const chest = new THREE.Vector3(0, 8, 2);
    const bodyM = holder('body', body, chest);
    const bodyMesh = mesh('body', P.body.geo, m.mat, bodyM, chest);
    const rel = (p: THREE.Vector3): THREE.Vector3 => p.clone().sub(chest);
    const crane = holder('crane', bodyM, rel(P.crane.pivot));
    mesh('crane', P.crane.geo, m.mat, crane, new THREE.Vector3());
    const rotor = holder('rotor', bodyM, rel(P.rotor.pivot));
    if (!teen) mesh('rotor', P.rotor.geo, m.mat, rotor, new THREE.Vector3(), false); // the teen beast has no rotor (a placeholder triangle)
    const fan = holder('fan', bodyM, rel(P.fan.pivot));
    const fanMesh = mesh('fan', P.fan.geo, m.mat, fan, new THREE.Vector3(), false);
    if (!teen) {
      // R20 (cast=mil): the fan's outer rim (the whip trail and the grapple line leave there): the mean of the vertices
      // farther than 85 % of the farthest one from its joint (fan frame)
      const fp = P.fan.geo.attributes.position as THREE.BufferAttribute;
      let mx = 0, n = 0;
      for (let i = 0; i < fp.count; i++) mx = Math.max(mx, Math.hypot(fp.getX(i), fp.getY(i), fp.getZ(i)));
      fanRim.set(0, 0, 0);
      for (let i = 0; i < fp.count; i++) if (Math.hypot(fp.getX(i), fp.getY(i), fp.getZ(i)) > 0.85 * mx) { fanRim.x += fp.getX(i); fanRim.y += fp.getY(i); fanRim.z += fp.getZ(i); n++; }
      if (n) fanRim.divideScalar(n); else fanRim.set(0, 0, -6);
    }
    M = { bodyM, crane, rotor, fan, bodyMesh, fanMesh };
    // round 4: a new model's extra named parts ride the body at their own joints (chimera-model:<name>)
    const exH: Record<string, THREE.Group> = {};
    for (const name in m.extras) { const ex = m.extras[name]; exH[name] = holder(name, bodyM, rel(ex.pivot)); mesh(name, ex.geo, name === 'head' ? headMat : m.mat, exH[name], new THREE.Vector3()); }
    // legs: the leg groups move to the model's hips; feet, reach, swing limits and the stride come from the model
    const shapes: Record<LegName, LegShape> = { LF: legShape(P.legLF), RF: legShape(P.legRF), LH: legShape(P.legLH), RH: legShape(P.legLH, true) };
    const legPart: Record<LegName, 'legLF' | 'legRF' | 'legLH'> = { LF: 'legLF', RF: 'legRF', LH: 'legLH', RH: 'legLH' };
    const teenLegs = TEEN && !!m.extras.wingL && !!m.extras.head;
    if (teenLegs) { mSlide = 0.6; gLift = 0.55; gStroke = 4.0; }
    strideFit = gStroke;
    for (const L of legs) {
      const sh = shapes[L.name];
      L.hip.copy(sh.hip); pivotOf.set(L.group, sh.hip.clone()); L.group.position.copy(sh.hip); L.group.quaternion.identity();
      L.footRest.copy(sh.foot);
      L.reach = Math.max(1, sh.reach);
      for (const k of [L.leg.key, L.foot.key]) local[k].pos.copy(rest[k].pos).sub(sh.hip);
      // pitch range: enough for the foot to travel about +-1.75 m, whatever the leg's length
      const dy = sh.foot.y - sh.hip.y, dz0 = sh.foot.z - sh.hip.z;
      // round 5 (TEEN): +-3.4 m (was 2.4) so the amble's longer stride at a run fits (walking still uses gStroke)
      const a = THREE.MathUtils.clamp(Math.asin(Math.min(1, (teenLegs ? 3.4 : 1.75) / Math.max(1, -dy))), 8 * DEG, teenLegs ? 28 * DEG : 24 * DEG);
      const zAt = (th: number): number => dy * Math.sin(th) + dz0 * Math.cos(th) - dz0;
      limits.set(L, { lo: -a, hi: a, zLo: Math.min(zAt(-a), zAt(a)), zHi: Math.max(zAt(-a), zAt(a)) });
      pawHalf.set(L, sh.half);
      modelFeet.set(L, sh.pts.map((p) => p.clone().setY(p.y + 0.06)));
      const lm = limits.get(L)!;
      strideFit = Math.min(strideFit, (lm.zHi - lm.zLo) / 1.3);
      mesh(L.name === 'RH' ? 'legRH' : legPart[L.name], P[legPart[L.name]].geo, m.mat, L.group, new THREE.Vector3(), true, L.name === 'RH' ? -1 : 1);
    }
    strideFit = Math.max(1.2, strideFit);
    if (teenLegs) { strideRun = Infinity; for (const L of legs) { const lm = limits.get(L)!; strideRun = Math.min(strideRun, (lm.zHi - lm.zLo) / 1.2); } }
    root.userData.limits = legs.map((L) => { const lm = limits.get(L)!; return [L.name, +(lm.lo / DEG).toFixed(1), +(lm.hi / DEG).toFixed(1), +lm.zLo.toFixed(2), +lm.zHi.toFixed(2), +centreOf(L).toFixed(2)]; });
    zFore = 0; zHind = 0; let nF = 0, nH = 0;
    for (const L of legs) { if (L.name.endsWith('F')) { zFore += L.footRest.z; nF++; } else { zHind += L.footRest.z; nH++; } }
    zFore = nF ? zFore / nF : 8; zHind = nH ? zHind / nH : -8;
    // shield: the left carapace group moves to the shield's mount (the flare swings it out about its top edge).
    // The model has one shield (left flank); the right flank has the crane and the long front leg, so no mirror.
    carapaceL.position.copy(P.shield.pivot); pivotOf.set(carapaceL, P.shield.pivot.clone());
    for (const k of wingKeys) if (wingGroup.get(k) === carapaceL) local[k].pos.copy(rest[k].pos).sub(P.shield.pivot);
    mesh('shield', P.shield.geo, m.shieldMat, carapaceL, new THREE.Vector3());
    // muzzles onto the model: gun pods on the flanks, mortars on the deck, the lance under the fox's chin, the salvo
    // rack on top of the fan
    for (const k of gunKeys) {
      const g = gunGroup.get(k)!, p0 = pivotOf.get(g)!, s = Math.sign(p0.x) || 1;
      if (teen) {
        // round 4 (TEEN): the gun pods ARE the wing engine pods (they ride the wing), the mortars sit on the tail fan
        const pod = !k.startsWith('beh.mortar');
        const par = pod ? exH[s > 0 ? 'wingL' : 'wingR'] : fan;
        const at = pod ? new THREE.Vector3(s * TEEN_PTS.pod[0], TEEN_PTS.pod[1], TEEN_PTS.pod[2]).sub(m.extras[s > 0 ? 'wingL' : 'wingR'].pivot)
          : topCentre(P.fan, 0.8).sub(P.fan.pivot).add(new THREE.Vector3(s * 1.2, 0.4, 0));
        par.add(g); pivotOf.set(g, at.clone()); g.position.copy(at);
        continue;
      }
      const hit = k.startsWith('beh.mortar')
        ? surfaceHit(P.body, new THREE.Vector3(s * 2.3, 30, -4), new THREE.Vector3(0, -1, 0))
        : surfaceHit(P.body, new THREE.Vector3(s * 20, 7.8, 0.5), new THREE.Vector3(-s, 0, 0));
      if (!hit) continue;
      hit.add(k.startsWith('beh.mortar') ? new THREE.Vector3(0, 0.6, 0) : new THREE.Vector3(s * 0.5, 0, 0));
      pivotOf.set(g, hit.clone()); g.position.copy(hit);
    }
    if (has('phx.gun#0')) {
      const hit = surfaceHit(P.body, new THREE.Vector3(0, 6.6, 30), new THREE.Vector3(0, 0, -1));
      if (hit) offs.set('phx.gun#0', hit.add(new THREE.Vector3(0, 0, 0.6)).sub(rest['phx.gun#0'].pos));
    }
    if (has('kit.tail#0')) offs.set('kit.tail#0', topCentre(P.fan, 0.7).sub(rest['kit.tail#0'].pos));
    if (teen && paints) {
      const hp = m.extras.head.pivot;
      const mouth = new THREE.Vector3(...TEEN_PTS.mouth);
      headOff = [mouth.x, mouth.y, mouth.z];
      bodyR = TEEN_PTS.bodyR;
      if (has('phx.gun#0')) offs.set('phx.gun#0', mouth.clone().sub(rest['phx.gun#0'].pos));
      // fan boom tips: the farthest fan vertices from its root, at least 1.5 m apart (fan frame)
      const fp = P.fan.geo.attributes.position as THREE.BufferAttribute, cand: THREE.Vector3[] = [];
      for (let i = 0; i < fp.count; i++) cand.push(new THREE.Vector3(fp.getX(i), fp.getY(i), fp.getZ(i)));
      cand.sort((a, b) => b.lengthSq() - a.lengthSq());
      const tips: THREE.Vector3[] = [];
      for (const c of cand) { if (tips.length >= 9) break; if (tips.every((q) => q.distanceTo(c) > 1.5)) tips.push(c); }
      const dt0 = m.extras.dragonTail;
      let tail = new THREE.Vector3();
      if (dt0) { const tp = dt0.geo.attributes.position as THREE.BufferAttribute; for (let i = 0; i < tp.count; i++) if (tp.getX(i) < tail.x) tail.set(tp.getX(i), tp.getY(i), tp.getZ(i)); }
      TR = {
        head: exH.head, wingL: exH.wingL, wingR: exH.wingR, dtail: exH.dragonTail ?? null,
        headPaint: paints.head, shellPaint: paints.shell, bodyPaint: paints.body,
        eyes: [1, -1].map((sx) => new THREE.Vector3(TEEN_PTS.eye[0] + sx * TEEN_PTS.eye[3], TEEN_PTS.eye[1], TEEN_PTS.eye[2]).sub(hp)),
        mouth: mouth.clone().sub(hp),
        pods: [1, -1].map((sx) => new THREE.Vector3(sx * TEEN_PTS.pod[0], TEEN_PTS.pod[1], TEEN_PTS.pod[2] + 0.4).sub(m.extras[sx > 0 ? 'wingL' : 'wingR'].pivot)),
        shell: TEEN_PTS.shell.map((p) => new THREE.Vector3(...p).sub(P.shield.pivot)),
        fanTips: tips, tailTip: tail,
      };
      root.userData.teen = TR; // tests / stills
      // round 5 (R20): the whip's stretch chain round the dragon tail mesh (A turns +X onto the tail's own direction,
      // S stretches along it, B turns back), and the crane's dragon head (its foremost vertex) for the grapple
      const tk = kit.find((k) => k.part === 'dragonTail');
      if (tk && exH.dragonTail && tail.lengthSq() > 1) {
        tailLen = tail.length(); tailDir = tail.clone().setY(0).normalize(); tailYaw0 = Math.atan2(tailDir.x, tailDir.z);
        tailA = new THREE.Group(); tailS = new THREE.Group(); tailB = new THREE.Group();
        tailA.name = 'chimera-tail-stretch';
        tailA.quaternion.setFromUnitVectors(X, tailDir); tailB.quaternion.copy(tailA.quaternion).invert();
        exH.dragonTail.add(tailA); tailA.add(tailS); tailS.add(tailB); tailB.add(tk.mesh);
      }
      const cp = P.crane.geo.attributes.position as THREE.BufferAttribute;
      let bz = -Infinity;
      for (let i = 0; i < cp.count; i++) if (cp.getZ(i) > bz) { bz = cp.getZ(i); craneHead.set(cp.getX(i), cp.getY(i), cp.getZ(i)); }
      // in front of the snout, a little down: where the line leaves the dragon's jaws
      craneHead.z += 0.4; craneHead.y -= 0.3;
      mobility(true);
    }
    root.userData.kit = { tris: m.tris + (P.legLH.geo.index ? P.legLH.geo.index.count / 3 : 0), meshes: kit.length, hides: keys.length, model: true, bytes: m.bytes, stride: +strideFit.toFixed(2),
      buildTris: kit.reduce((a, k) => a + (k.lite?.index ? k.lite.index.count / 3 : 0), 0) };
    if (active) {
      // arrived while CHIMERA is up (a URL that starts in the chimera phase): stand the legs on their new feet now
      for (const L of legs) {
        L.group.quaternion.identity(); L.group.position.copy(L.hip); L.rise = 0; L.lift = 0; L.pth = 0; L.pph = 0; L.psl = 0;
        L.planted.copy(L.footRest); root.localToWorld(L.planted); L.planted.y = ctx.level.groundY(L.planted.x, L.planted.z);
        L.cur.copy(L.planted); L.swinging = false; L.s = 0;
      }
      for (const g of gunMounts) g.position.copy(pivotOf.get(g)!);
      kitShown = true; hideModules(true);
    }
  }
  // load it (not with chimerakit=1); tests that await ctx.machines.modelsReady also wait for it
  if (ctx.flags.get('chimerakit') !== '1') {
    const p = loadChimeraModel(kitMat.cel).then((m) => {
      if (!m) { console.info('chimera: model missing, the kit draws CHIMERA'); return; }
      if (!kitBuild && ctx.game?.phase !== 'build') adoptModel(m); else pendingModel = m;
    }).catch((e) => { console.info('chimera: model not used (' + String(e) + '), the kit draws CHIMERA'); });
    ctx.machines.modelsReady = Promise.all([ctx.machines.modelsReady, p]).then(() => undefined);
    root.userData.modelReady = p;
  }
  const api: ChimeraLike = {
    root,
    get active() { return active; },
    pos: root.position,
    yaw: 0,
    integrity: CHIMERA.integrity,
    maxIntegrity: CHIMERA.integrity,
    begin(site) {
      active = true;
      root.visible = true;
      root.position.copy(site.pos);
      root.position.y = ctx.level.groundY(site.pos.x, site.pos.z);
      api.yaw = site.yaw;
      root.rotation.set(0, site.yaw, 0, 'YXZ');
      // every group at rest, so attach keeps each module exactly where the combine left it
      body.position.set(0, 0, 0); body.quaternion.identity();
      for (const L of legs) { L.group.quaternion.identity(); L.group.position.copy(L.hip); L.rise = 0; L.lift = 0; L.pth = 0; L.pph = 0; L.psl = 0; }
      lift = 0; chargeS = 0; rootPitch = 0;
      head.position.copy(headPivot); head.quaternion.identity(); jaw.quaternion.identity(); tail.quaternion.identity();
      carapaceL.quaternion.identity(); carapaceR.quaternion.identity();
      for (const g of [carapaceL, carapaceR]) { const pv = pivotOf.get(g); if (pv) g.position.copy(pv); }
      for (const g of gunMounts) g.position.copy(pivotOf.get(g)!);
      // round 4 (TEEN model): its parts at their rest pose from the first frame (the combine's seats are read from them)
      if (TR && M) {
        M.fan.quaternion.setFromAxisAngle(Z, FAN_ROLL); M.crane.quaternion.identity(); M.bodyM.rotation.set(0, 0, 0);
        for (const g of [TR.head, TR.wingL, TR.wingR, TR.dtail]) g?.quaternion.identity();
        tNod = 0; tEye = 0; tFire = 0; tWhip = 0; wingS = 0; wingF = 0; craneS = 0;
      }
      if (model) for (const k of kit) { k.mesh.castShadow = k.sh !== false; if (k.full) k.mesh.geometry = k.full; }
      root.updateMatrixWorld(true);
      for (const k of keys) {
        ctx.machines.takeModule(k, parentOf[k]);
        pose(k, local[k].pos, local[k].quat);
      }
      for (const k in ctx.machines.modules) if (!rest[k]) ctx.machines.takeModule(k, body);
      for (const L of legs) {
        L.planted.copy(L.footRest); root.localToWorld(L.planted); L.planted.y = ctx.level.groundY(L.planted.x, L.planted.z);
        L.cur.copy(L.planted); L.swinging = false; L.s = 0;
      }
      wake = 0; phase = 0; speed = 0; turnRate = 0; frozen = true;
      headYaw = 0; headPitch = 0; jawOpen = 0; crouch = 0; lunge = 0; tusk = 0; strikeT = -1; chargeT = 0;
      guardOn = false; flare = 0; gripping = false; gripK = 0; slamT = -1; knockT = 0; wrenchK = 0; lean = 0; jolt = 0;
      resetMoves();
      carapaceL.quaternion.identity(); carapaceR.quaternion.identity();
      for (const g of gunMounts) g.position.copy(pivotOf.get(g)!);
      // the kit is complete from the first CHIMERA frame (takeModule may have shown the modules again)
      kitBuild = false; kitShown = true; kitMat.setPowerFront(-1e5, 0);
      for (const k of kit) setKitGrow(k, 1);
      hideModules(true);
    },
    end() { active = false; root.visible = false; if (kitShown) { kitShown = false; hideModules(false); } },
    update(dt, input) {
      if (!active) return;
      t += dt;
      stepK = dt * 60;
      wake = Math.min(1, wake + dt / CHIMERA.wake);
      fireCd = Math.max(0, fireCd - dt);
      chargeCd = Math.max(0, chargeCd - dt);
      // round 5 (TEEN moves): timers
      if (whipT >= 0) { whipT += dt; if (whipT >= WHIP_TOTAL && !air) whipT = -1; }
      for (let i = 0; i < 2; i++) if (clawT[i] >= 0) { clawT[i] += dt; if (clawT[i] >= CLAW_DUR) clawT[i] = -1; }
      if (finT >= 0) { finT += dt; if (finT >= FIN_DUR) finT = -1; }
      moveRoot(dt, input);
      const flying = !!air && air.t >= 0;
      if (!flying) gait(dt);
      animate(dt);
      if (flying) tuckLegs(dt); else placeLegs();
      if (!flying) clawLegs();
      if (!flying && !TEEN && gripK > 0.02) pawPin();
      groundFix(dt);
    },
    headPos(out) {
      const [x, y, z] = headOff;
      const c = Math.cos(api.yaw), s = Math.sin(api.yaw);
      const zz = z + lunge;
      return out.set(root.position.x + x * c + zz * s, root.position.y + y, root.position.z - x * s + zz * c);
    },
    fire(target) {
      if (!active || fireCd > 0) return false;
      fireCd = CHIMERA.fireGap;
      if (TR) { tFire = 0.45; if (tWhip <= 0) tWhip = 0.6; }
      const key = gunKeys.length ? gunKeys[gunTurn++ % gunKeys.length] : '';
      if (key) recoil[key] = 1;
      let from = api.headPos(tmp);
      if (key && ctx.combine?.gunMuzzle?.(key, tmp2, outDir)) from = tmp2;
      ctx.events.emit('chimera.fire', { at: from, to: target ?? tmp3.copy(from).addScaledVector(tmp3.set(Math.sin(api.yaw), 0, Math.cos(api.yaw)), 60) });
      return true;
    },
    charge() {
      if (!active || chargeCd > 0 || chargeT > 0 || strikeT >= 0) return false;
      chargeT = CHIMERA.chargeTime;
      chargeCd = CHIMERA.chargeCd;
      if (TR) { tWhip = 0.6; eyeGlint(); }
      ctx.events.emit('chimera.charge', { at: root.position, dir: tmp.set(Math.sin(api.yaw), 0, Math.cos(api.yaw)) });
      return true;
    },
    get charging() { return chargeT > 0; },
    get chargeCd() { return chargeCd; },
    brace(on) {
      if (on === bracing) return;
      bracing = on;
      ctx.events.emit('chimera.brace', { on, at: root.position });
    },
    get bracing() { return bracing; },
    strike(target) {
      strikeTo.copy(target);
      strikeT = 0;
      chargeT = 0;
      ctx.events.emit('strike.start', { at: api.headPos(tmp), to: strikeTo });
      return CHIMERA.strikeWind + CHIMERA.strikeLunge;
    },
    get striking() { return strikeT >= 0; },
    reset() {
      active = false; root.visible = false; fireCd = 0; chargeT = 0; chargeCd = 0; bracing = false; strikeT = -1;
      api.integrity = CHIMERA.integrity;
      speed = 0; turnRate = 0; wake = 0; crouch = 0; lunge = 0;
      guardOn = false; gripping = false; slamT = -1; knockT = 0;
      resetMoves();
    },
    rig: { root, body, head, jaw, tail, foreLegL: legG('LF'), foreLegR: legG('RF'), hindLegL: legG('LH'), hindLegR: legG('RH'), carapaceL, carapaceR, gunMounts } as ChimeraRig,
    guard(on) { if (on === guardOn) return; guardOn = on; ctx.events.emit('chimera.guard', { on, at: root.position }); },
    // R20 (cast=mil): the hold is a paw pin (pawPin): no jaw snap; the teen cast keeps the old jaw clench
    grip(on) { if (on && !gripping && TEEN) snapT = 0.32; gripping = on; if (on) { chargeT = 0; if (TEEN) biteT = 0.8; } },
    slam(side) { slamT = 0; slamSide = side >= 0 ? 1 : -1; },
    knock(dx, dz, k) { knockV.set(dx, 0, dz); knockT = 0.45; jolt += 0.06 * k * (dx * Math.cos(api.yaw) - dz * Math.sin(api.yaw) >= 0 ? 1 : -1); },
    wrench(good) { wrenchK = good ? 1 : 0.4; jolt += good ? 0.025 : -0.02; },
    get bodyR() { return bodyR; },
    get moves() { return TR ? movesApi : undefined; },
    get milMoves() { return TEEN ? undefined : movesApi; },
    fxPoint(name, out, i = 0) {
      if (!TR || !M) return false;
      const T = TR;
      let hold: THREE.Object3D | null = null;
      switch (name) {
        case 'podL': case 'podR': out.copy(T.pods[name === 'podL' ? 0 : 1]); hold = name === 'podL' ? T.wingL : T.wingR; break;
        case 'mouth': out.copy(T.mouth); hold = T.head; break;
        case 'eyeL': case 'eyeR': out.copy(T.eyes[name === 'eyeL' ? 0 : 1]); hold = T.head; break;
        case 'shell': out.copy(T.shell[((i % T.shell.length) + T.shell.length) % T.shell.length]); hold = carapaceL; break;
        case 'fan': if (!T.fanTips.length) return false; out.copy(T.fanTips[((i % T.fanTips.length) + T.fanTips.length) % T.fanTips.length]); hold = M.fan; break;
        case 'tail': if (!T.dtail) return false; out.copy(T.tailTip); hold = T.dtail; break;
        default: return false;
      }
      hold.updateWorldMatrix(true, false);
      hold.localToWorld(out);
      return true;
    },
  };
  // round 5 (R20, TEEN model): the fighting moves (see the block above legG)
  const movesApi: ChimeraMoves = {
    whip(dir) {
      if (!active || air || whipT >= 0 || finT >= 0) return 0;
      whipDir = dir >= 0 ? 1 : -1; whipT = 0;
      startAir('whip', root.position, WHIP_AIR, 1.2, whipDir * Math.PI * 2, -WHIP_PRE);
      return WHIP_TOTAL;
    },
    get whipping() { return whipT >= 0; },
    get whipU() { return air && air.kind === 'whip' && air.t >= 0 ? THREE.MathUtils.clamp(air.t / air.dur, 0, 1) : -1; },
    get whipReach() {
      const p = TR?.dtail ? TR.dtail.position.clone().add(M!.bodyM.position) : new THREE.Vector3(-1.5, 6.7, -8.3);
      return Math.hypot(p.x - tailLen * 2.7, p.z);
    },
    get whipBearing0() { return -Math.PI / 2; },
    tailTip(out) {
      if (!TR?.dtail) {
        // R20 (cast=mil): the old model's tail is the nine-arm fan: its outer rim
        if (!M) return out.copy(root.position);
        M.fan.updateWorldMatrix(true, false); return M.fan.localToWorld(out.copy(fanRim));
      }
      const holder = tailB ?? TR.dtail; holder.updateWorldMatrix(true, false);
      return holder.localToWorld(out.copy(TR.tailTip));
    },
    leap(kind, to, dur, h) {
      if (!active || air || whipT >= 0 || finT >= 0 || rooted) return false;
      startAir(kind, to, dur, h, 0);
      return true;
    },
    get airborne() { return !!air && air.t >= 0; },
    onLand: null,
    grapple(mode, at) {
      if (mode === 'throw' && craneMode !== 'throw') craneThrowT = 0;
      craneMode = mode; if (at) craneAt.copy(at);
    },
    craneTip(out) {
      if (!M) return api.headPos(out);
      M.crane.updateWorldMatrix(true, false);
      return M.crane.localToWorld(out.copy(craneHead));
    },
    claw(side) {
      const s = side ? 1 : 0;
      clawT[s] = 0;
      jolt += (s ? -1 : 1) * 0.012;
    },
    get clawHitT() { return CLAW_HIT; },
    clawPoint(side, out) {
      const L = legs.find((l) => l.name === (side ? 'RF' : 'LF'));
      if (!L) return api.headPos(out);
      out.copy(L.footRest).sub(L.hip); L.group.updateWorldMatrix(true, false);
      return out.applyMatrix4(L.group.matrixWorld);
    },
    finisher() {
      finT = 0; clawT[0] = -1; clawT[1] = -1;
      return FIN_HIT;
    },
    root(on, face) { rooted = on; if (face) rootFace.copy(face); },
  };
  // round 5 integrator (TEEN first-person view, fxcam/fpview.ts): hide the fox head while the camera sits in it
  root.userData.fpHide = (on: boolean): void => { if (TR) TR.head.visible = !on; };
  root.userData.moves = { get state() { return { whipT, air: air?.kind ?? '', airT: air?.t ?? -1, clawT: [...clawT], finT, rooted, craneMode, lashK, spinA }; } };
  // the bite clamps the jaw shut
  ctx.events.on('chimera.pin', () => { biteT = 0.8; });
  // the salvo reaches the bus as its rockets (kind 'rocket', one per tube): the first one starts the flare
  ctx.events.on('weapon.fire', (e) => { if (active && e.owner === 'CHIMERA' && (e.kind === 'salvo' || e.kind === 'rocket') && fanFlare < 0.5) fanFlare = 1; });
  ctx.events.on('strike.pulse', () => { if (active) sweepT = 0; });
  // round 4 (TEEN model): the POWER smash (and the charge's ram) nods the head, strikes the crane and flashes the eyes
  ctx.events.on('weapon.fire', (e) => { if (active && TR && e.owner === 'CHIMERA' && e.kind === 'ram') { tNod = 0.7; tWhip = 0.6; eyeGlint(); } });
  ctx.events.on('chimera.pin', () => { if (active && TR) { tNod = 0.7; eyeGlint(); } });
  return api;
}

function smooth01(x: number): number { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); }
function wrapPi(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }
