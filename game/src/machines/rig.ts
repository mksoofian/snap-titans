/**
 * BaseRig: implements the Rig interface so a machine file is geometry plus fold declarations.
 *
 *   class Tremor extends BaseRig {
 *     constructor() {
 *       super('tremor', ['legs']);
 *       const hipR = this.pivot('hipR', this.root, [-1.5, 4.4, -6.6], [-90, 0, 0]); // joint (empty group)
 *       const b = new PartBuilder(PAL.paint.tremor); b.box(...);
 *       this.mesh('thighR', b, hipR);                                             // bake + register a part
 *       this.piston(thighR, [..], shinR, [..]);                                   // follows both ends
 *       this.tread(new TreadLoop(this.mat, ...), shinR); this.wheel(sprocket, 1.2, 'x');
 *       this.fold('legs', { duration: 1.6, cues: [...] }, (f) => { f.to(hipR, 0.18, 0.55, { p: [...], r: [0, 0, 0] }); });
 *     }
 *   }
 *   export default { id: 'tremor', create: () => new Tremor() } satisfies MachineDef;
 *
 * Build the vehicle pose first (u = 0), then declare the fold: the fold captures the pose parts have at that time.
 */
import * as THREE from 'three';
import { PAL, TITAN, type FoldCue, type MachineId, type Rig, type SlotId } from '../core/types';
import { RigMaterial } from '../gfx/materials';
import { PartBuilder, Piston, TreadLoop, type V3 } from '../gfx/build';
import { Fold } from './fold';

const D2R = Math.PI / 180;

export interface FoldSpec { duration?: number; cues?: FoldCue[] }

export class BaseRig implements Rig {
  readonly root = new THREE.Group();
  readonly parts: Record<string, THREE.Object3D> = {};
  readonly mat: RigMaterial;
  protected folds = new Map<SlotId, { fold: Fold; duration: number; cues: FoldCue[] }>();
  protected pistons: Piston[] = [];
  protected treads: TreadLoop[] = [];
  protected wheels: { obj: THREE.Object3D; r: number; axis: 'x' | 'y' | 'z'; sign: number }[] = [];
  /** Slot of the last setFold (the power sweep uses its envelope). */
  protected slot: SlotId;
  protected u = 0;
  protected travelled = 0;

  constructor(readonly id: MachineId, readonly slots: readonly SlotId[]) {
    this.mat = new RigMaterial(PAL.glow[id]);
    this.root.name = id;
    this.slot = slots[0];
  }

  // ---------- building helpers ----------
  /** Bake a builder (or take a ready Object3D), add it to parent at `at`, register it under `name`. */
  mesh<T extends THREE.Object3D = THREE.Mesh>(name: string, b: PartBuilder | T, parent: THREE.Object3D = this.root, at?: V3, rot?: V3): T {
    const o = (b instanceof PartBuilder ? b.bake(this.mat, name) : b) as T;
    o.name = name;
    if (at) o.position.set(at[0], at[1], at[2]);
    if (rot) o.rotation.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R);
    parent.add(o);
    this.parts[name] = o;
    return o;
  }
  /** An empty pivot group (joints and hinges), registered under `name`. */
  pivot(name: string, parent: THREE.Object3D, at: V3, rot?: V3): THREE.Group {
    return this.mesh(name, new THREE.Group(), parent, at, rot);
  }
  /** A piston between two points given in two parts' local spaces. It is parented to the root and kept attached. */
  piston(a: THREE.Object3D, aLocal: V3, b: THREE.Object3D, bLocal: V3, opts?: ConstructorParameters<typeof Piston>[1], name?: string): Piston {
    const p = new Piston(this.mat, opts).connect(a, aLocal, b, bLocal);
    p.name = name ?? `piston${this.pistons.length}`;
    this.root.add(p);
    this.parts[p.name] = p;
    this.pistons.push(p);
    return p;
  }
  /** Register a tread loop (added to parent) so drive() moves its links. */
  tread(t: TreadLoop, parent: THREE.Object3D, name?: string): TreadLoop {
    this.mesh(name ?? `tread${this.treads.length}`, t, parent);
    this.treads.push(t);
    return t;
  }
  /** Register something that spins with travel (wheels, sprockets): angle = distance / r about axis. */
  wheel(obj: THREE.Object3D, r: number, axis: 'x' | 'y' | 'z' = 'x', sign = 1): void { this.wheels.push({ obj, r, axis, sign }); }
  /** Declare the fold for a slot. */
  fold(slot: SlotId, spec: FoldSpec, declare: (f: Fold) => void): Fold {
    const f = new Fold();
    declare(f);
    const cues = (spec.cues ?? []).slice().sort((a, b) => a.u - b.u);
    this.folds.set(slot, { fold: f, duration: spec.duration ?? 1.5, cues });
    return f;
  }
  /** Call after building: pistons settle, world matrices update. */
  protected finish(): void { this.setFold(this.slot, 0); }

  // ---------- Rig ----------
  drive(dt: number, speed: number, t: number): void {
    this.travelled += speed * dt;
    for (const tr of this.treads) tr.setOffset(-this.travelled);
    for (const w of this.wheels) w.obj.rotation[w.axis] = (this.travelled / w.r) * w.sign;
    this.onDrive(dt, speed, t);
    if (this.pistons.length) { this.root.updateMatrixWorld(true); for (const p of this.pistons) p.update(); }
  }
  /** Override for extra vehicle life (exhaust shake, bob). Only parts tracked by the fold may be moved here. */
  protected onDrive(_dt: number, _speed: number, _t: number): void {}

  setFold(slot: SlotId, u: number): void {
    const f = this.folds.get(slot) ?? this.folds.values().next().value;
    this.slot = slot;
    this.u = u;
    if (f) f.fold.apply(u);
    this.onFold(slot, u);
    this.root.updateMatrixWorld(true);
    for (const p of this.pistons) p.update();
  }
  /** Override for anything extra that depends on u. Must be a pure function of u. */
  protected onFold(_slot: SlotId, _u: number): void {}
  /** After posing joints from outside (the Titan controller): update matrices and re-seat the pistons. */
  refresh(): void {
    this.root.updateMatrixWorld(true);
    for (const p of this.pistons) p.update();
  }
  foldDuration(slot: SlotId): number { return this.folds.get(slot)?.duration ?? 1.5; }
  foldCues(slot: SlotId): readonly FoldCue[] { return this.folds.get(slot)?.cues ?? []; }
  setGlow(k: number): void { this.mat.setGlow(k); }
  setPower(k: number): void {
    const env = TITAN.envelope[this.slot];
    this.root.updateWorldMatrix(true, false);
    const y0 = this.root.matrixWorld.elements[13];
    const sy = this.root.matrixWorld.elements[5];
    if (k <= 0) { this.mat.setPowerFront(-1e5, 0); return; }
    if (k >= 1) { this.mat.setPowerFront(1e5, 0); return; }
    const lo = env[0].y - 0.6, hi = env[1].y + 0.6;
    this.mat.setPowerFront(y0 + (lo + (hi - lo) * k) * sy, 1);
  }
  setGrip(_k: number): void {}
  worldPos(part: string, out: THREE.Vector3): THREE.Vector3 {
    const o = this.parts[part] ?? this.root;
    o.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(o.matrixWorld);
  }
}
