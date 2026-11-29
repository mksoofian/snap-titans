/**
 * The Titan's skeleton: one group in the world (`titan`, origin on the ground between the feet, facing +Z of its own
 * frame) holding the legs rig, and `upper` (at hip height) holding the core, both arms and the crest. Once docked,
 * the body owns every joint: `pose(p)` writes the joint rotations for a blend of stance, breathing, walk and strike,
 * keeps the lower foot on the ground, and re-seats the pistons.
 *
 * Joint conventions (titan space, +Z front, right side at -X): a hanging limb swings forward with a negative X
 * rotation; an arm or leg moves out to its own side with rot.z < 0 on the right and > 0 on the left.
 */
import * as THREE from 'three';
import { TITAN, VANGUARD, type MachineId, type Rig, type SlotId } from '../core/types';

const HIP_Y = TITAN.anchor.core.y;

export interface Pose {
  /** hero stance amount 0..1 (wide stance, hook arm back, left arm forward, hand open) */
  hero: number;
  /** breathing phase in seconds (idle life), and its amount */
  breathe: number; breatheK: number;
  /** walk: phase in cycles (0..1 per two steps), amount 0..1, signed speed direction */
  walk: number; walkK: number;
  /** palm strike: 0 none, 0..1 through the move (wind-up, thrust, recover) */
  strike: number;
  /** extra body sway (radians) from impacts: x pitch, z roll */
  swayX: number; swayZ: number;
  /** torso yaw offset */
  twist: number;
}
export const restPose = (): Pose => ({ hero: 0, breathe: 0, breatheK: 0, walk: 0, walkK: 0, strike: 0, swayX: 0, swayZ: 0, twist: 0 });

type J = THREE.Object3D;
const _v = new THREE.Vector3();

const sm = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const seg = (x: number, a: number, b: number) => sm((x - a) / (b - a));

export class TitanBody {
  readonly titan = new THREE.Group();
  readonly upper = new THREE.Group();
  readonly rigs: Record<MachineId, Rig>;
  readonly slotRig = {} as Record<SlotId, Rig>;
  private j: Record<string, J> = {};
  private rigList: Rig[];
  private restAnkle = 0;
  /** world-space feet (after pose) for effects */
  readonly footR = new THREE.Vector3();
  readonly footL = new THREE.Vector3();
  docked = false;

  constructor(scene: THREE.Scene, rigs: Record<MachineId, Rig>) {
    this.rigs = rigs;
    this.titan.name = 'titan';
    this.upper.name = 'titanUpper';
    this.upper.position.set(0, HIP_Y, 0);
    this.titan.add(this.upper);
    scene.add(this.titan);
    for (const v of VANGUARD) this.slotRig[v.slot] = rigs[v.machine];
    this.rigList = VANGUARD.map((v) => rigs[v.machine]);
  }

  /** Parent every rig under the titan frame (assembly start). Keeps world transforms. */
  adopt(): void {
    for (const v of VANGUARD) {
      const r = this.rigs[v.machine];
      this.titan.attach(r.root);
    }
  }
  /** Put the rigs back in the scene (keeps world transforms). */
  release(scene: THREE.Scene): void {
    for (const v of VANGUARD) scene.attach(this.rigs[v.machine].root);
    this.docked = false;
  }

  /** Where a rig should sit for a titan-space position: rigs under `upper` are offset by its rest position. */
  setLocal(rig: Rig, p: THREE.Vector3, yaw = 0, pitch = 0, roll = 0): void {
    const r = rig.root;
    r.position.copy(p);
    if (r.parent === this.upper) r.position.y -= HIP_Y;
    r.rotation.set(pitch, yaw, roll, 'YXZ');
  }

  /** Lock everything at its anchor (u = 1) and hand the joints to the body. */
  dock(): void {
    if (this.docked) return;
    this.docked = true;
    this.upper.position.set(0, HIP_Y, 0); this.upper.rotation.set(0, 0, 0);
    for (const v of VANGUARD) {
      const r = this.rigs[v.machine];
      r.setFold(v.slot, 1);
      if (v.slot === 'legs') this.titan.attach(r.root); else this.upper.attach(r.root);
      r.root.rotation.set(0, 0, 0);
      r.root.position.copy(TITAN.anchor[v.slot]);
      if (v.slot !== 'legs') r.root.position.y -= HIP_Y;
    }
    const L = this.slotRig.legs.parts, C = this.slotRig.core.parts, R = this.slotRig.armR.parts, Lf = this.slotRig.armL.parts, H = this.slotRig.crest.parts;
    const pick = (o: Record<string, J>, n: string) => o[n] ?? new THREE.Group();
    this.j = {
      hipR: pick(L, 'hipR'), kneeR: pick(L, 'kneeR'), ankleR: pick(L, 'ankleR'),
      hipL: pick(L, 'hipL'), kneeL: pick(L, 'kneeL'), ankleL: pick(L, 'ankleL'),
      waist: pick(C, 'waist'), chest: pick(C, 'chest'),
      shR: pick(R, 'shoulder'), elR: pick(R, 'elbow'), wrR: pick(R, 'wrist'),
      shL: pick(Lf, 'shoulder'), elL: pick(Lf, 'elbow'), wrL: pick(Lf, 'wrist'),
      neck: pick(H, 'neck'),
    };
    for (const k of Object.keys(this.j)) { this.j[k].rotation.set(0, 0, 0); this.j[k].rotation.order = 'XYZ'; }
    this.titan.updateMatrixWorld(true);
    this.restAnkle = Math.min(this.ankleY(this.j.ankleR), this.ankleY(this.j.ankleL));
  }

  private ankleY(j: J): number {
    j.updateWorldMatrix(true, false);
    _v.setFromMatrixPosition(j.matrixWorld);
    return this.titan.worldToLocal(_v).y;
  }

  /** Give the joints back (scatter, or scrubbing to before the dock): every joint to identity, the upper body and the
   * legs to their rest offsets, rigs under the titan frame. The rigs' folds own the joints again. */
  undock(): void {
    for (const k of Object.keys(this.j)) this.j[k].rotation.set(0, 0, 0);
    this.upper.position.set(0, HIP_Y, 0); this.upper.rotation.set(0, 0, 0);
    const legs = this.slotRig.legs.root;
    if (legs.parent === this.titan) legs.position.set(0, 0, 0);
    this.docked = false;
    this.adopt();
  }

  /** Write the joints for a pose. Call after dock(). */
  pose(p: Pose): void {
    if (!this.docked) return;
    const j = this.j;
    const h = p.hero, w = p.walkK, br = Math.sin(p.breathe * 1.6) * p.breatheK, br2 = Math.sin(p.breathe * 1.6 - 0.9) * p.breatheK;
    // ---- legs: stance (spread + crouch) blended with the walk cycle
    const spread = 0.13 * h * (1 - w * 0.7);
    const crouch = 0.2 * h * (1 - w * 0.5) + 0.03 * br;
    const ph = p.walk * Math.PI * 2;
    const swingR = Math.sin(ph) * 0.34 * w, swingL = -swingR;
    const liftR = Math.max(0, Math.cos(ph)) * 0.7 * w, liftL = Math.max(0, -Math.cos(ph)) * 0.7 * w;
    j.hipR.rotation.set(-crouch - swingR - liftR * 0.5, 0, -spread);
    j.kneeR.rotation.set(crouch * 2 + liftR, 0, 0);
    j.ankleR.rotation.set(-crouch + swingR - liftR * 0.5, 0, spread);
    j.hipL.rotation.set(-crouch - swingL - liftL * 0.5, 0, spread);
    j.kneeL.rotation.set(crouch * 2 + liftL, 0, 0);
    j.ankleL.rotation.set(-crouch + swingL - liftL * 0.5, 0, -spread);

    // ---- strike phases: wind-up 0..0.3, thrust 0.3..0.42, hold to 0.6, recover to 1
    const s = p.strike;
    const wind = s > 0 ? seg(s, 0, 0.28) * (1 - seg(s, 0.3, 0.4)) : 0;
    const thrust = s > 0 ? seg(s, 0.3, 0.4) * (1 - seg(s, 0.62, 1)) : 0;
    const strikeK = Math.max(wind, thrust);

    // ---- torso
    const twist = p.twist - 0.1 * h + wind * 0.38 - thrust * 0.3 + Math.sin(ph) * 0.06 * w;
    this.upper.rotation.set(0.04 * h + p.swayX + br2 * 0.012 + thrust * 0.08, twist, p.swayZ + Math.sin(ph) * 0.025 * w, 'YXZ');
    j.chest.rotation.set(-0.025 * br, 0, 0);
    j.neck.rotation.set(-0.05 * h + 0.02 * br2, -twist * 0.5, 0);

    // ---- right arm (hook): drawn back in the stance, swings in the walk
    const armSwing = Math.sin(ph) * 0.3 * w;
    j.shR.rotation.set(0.42 * h * (1 - w) + armSwing - 0.02 * br, 0, -0.16 * h - 0.05 - 0.02 * br);
    j.elR.rotation.set(-1.15 * h * (1 - w) - 0.25 * w, 0, 0);
    j.wrR.rotation.set(-0.25 * h, 0, 0);
    // ---- left arm (open hand): raised out and forward, palm to the front; the palm strike overrides
    const heroL = h * (1 - w);
    // thrust forward more than out to the side, so the arm clears Torrent's shoulder pod
    const sx = -1.0 * heroL - armSwing * (1 - heroL) + 0.02 * br;
    const sz = 0.8 * heroL + 0.05 + 0.03 * br;
    // wind-up: arm pulled back and out; thrust: straight ahead (twisted so the palm faces forward), wrist bent back
    const tx = wind * 0.7 + thrust * -1.5;
    j.shL.rotation.set(sx * (1 - strikeK) + tx, Math.PI * thrust, sz * (1 - strikeK) + wind * 0.5 + thrust * 0.05);
    j.elL.rotation.set(-0.95 * heroL * (1 - strikeK) - wind * 1.2, 0, 0);
    j.wrL.rotation.set(-0.2 * heroL * (1 - strikeK) + thrust * 1.35, 0, 0);

    // ---- keep the lower foot on the ground
    const legs = this.slotRig.legs.root;
    legs.position.set(0, 0, 0);
    this.upper.position.set(0, HIP_Y, 0);
    this.titan.updateMatrixWorld(true);
    const ay = Math.min(this.ankleY(j.ankleR), this.ankleY(j.ankleL));
    const drop = ay - this.restAnkle;
    legs.position.y = -drop;
    this.upper.position.y = HIP_Y - drop;
    this.titan.updateMatrixWorld(true);
    for (const r of this.rigList) (r as unknown as { refresh?: () => void }).refresh?.();
    j.ankleR.getWorldPosition(this.footR); j.ankleL.getWorldPosition(this.footL);
  }

  /** World position of a joint by name (hipR, shL, wrL, neck ...). */
  joint(name: string, out: THREE.Vector3): THREE.Vector3 {
    const o = this.j[name];
    if (!o) return out.copy(this.titan.position);
    o.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(o.matrixWorld);
  }
  /** A point in a joint's local frame, in world space. */
  jointPoint(name: string, local: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const o = this.j[name];
    if (!o) return out.copy(this.titan.position);
    o.updateWorldMatrix(true, false);
    return out.copy(local).applyMatrix4(o.matrixWorld);
  }
  /** titan-space position of a world point */
  toLocal(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 { return this.titan.worldToLocal(out.copy(world)); }
  /** world position of a titan-space point */
  toWorld(local: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 { this.titan.updateWorldMatrix(true, false); return out.copy(local).applyMatrix4(this.titan.matrixWorld); }
}
