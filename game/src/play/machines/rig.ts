/**
 * Machines owner: the module rig. A piece builder fills a ModuleSpec in the PIECE frame (origin at the piece box
 * centre, axes as Piece.size); makeModule turns it into one Object3D per module key:
 *   obj (piece frame)
 *    ├ body            ONE merged vertex-coloured mesh (half a for a 'mid' hinge piece)
 *    ├ wheels / treads / spinners (each one mesh; phased wheel sets draw one copy at a time)
 *    ├ extra           antennae, whips, skids: drawn ONLY while the module is in its vehicle (R2: out of the vehicle
 *    │                 every mesh stays inside its piece box, thin detail up to 0.10 m)
 *    └ pivot (hinge 'mid' only; the +Z half turns about X at the knee, on the outer face of the bend)
 *       └ bHolder (offset so its children are authored in the piece frame too)
 *            ├ bodyB, wheels/treads of half b
 * No orange anywhere: lamps are cold white, glass steel blue.
 */
import * as THREE from 'three';
import { PartBuilder, TreadLoop, type V3 } from '../../gfx/build';
import type { RigMaterial } from '../../gfx/materials';
import type { Piece } from '../types';

export type Half = 'a' | 'b';
export type SpinKind = 'roll' | 'rotorA' | 'rotorB' | 'fan' | 'prop' | 'tailfan';

export interface WheelSetSpec { half: Half; radius: number; build: (b: PartBuilder, phaseDeg: number) => void; period: number }
export interface TreadSpec { half: Half; len: number; r: number; w: number; at: V3; c?: number }
export interface SpinSpec { half: Half; kind: SpinKind; at: V3; axis: 'x' | 'y' | 'z'; build: (b: PartBuilder) => void }

export class ModuleSpec {
  body = new PartBuilder();
  bodyB: PartBuilder | null = null;
  extra: PartBuilder | null = null;
  wheels: WheelSetSpec[] = [];
  treads: TreadSpec[] = [];
  spins: SpinSpec[] = [];
  /** muzzle point in the piece frame (gun modules) */
  muzzle: V3 | null = null;
  /** named anchor points in the piece frame */
  anchors: Record<string, V3> = {};
  constructor(public piece: Piece, paint: number) { this.body.paint = paint; }
  /** the +Z half's builder (hinge 'mid' pieces) */
  b(): PartBuilder { if (!this.bodyB) { this.bodyB = new PartBuilder(this.body.paint); } return this.bodyB; }
  ex(): PartBuilder { if (!this.extra) this.extra = new PartBuilder(this.body.paint); return this.extra; }
}

const PHASES = 6;
/** k copies of a wheel set, rotated through one symmetry period; one is visible (one draw call). */
export class WheelSet extends THREE.Group {
  private copies: THREE.Mesh[] = [];
  angle = 0;
  constructor(mat: THREE.Material, readonly spec: WheelSetSpec) {
    super();
    for (let i = 0; i < PHASES; i++) {
      const b = new PartBuilder();
      spec.build(b, (i / PHASES) * spec.period);
      const m = b.bake(mat, `wheels${i}`);
      m.visible = i === 0;
      this.copies.push(m); this.add(m);
    }
  }
  /** roll by distance d (m) */
  roll(d: number): void {
    this.angle += (d / this.spec.radius) * (180 / Math.PI);
    const p = this.spec.period, f = (((this.angle % p) + p) % p) / p;
    const idx = Math.floor(f * PHASES) % PHASES;
    for (let i = 0; i < PHASES; i++) this.copies[i].visible = i === idx;
  }
  tris(): number { const g = this.copies[0].geometry; return (g.index ? g.index.count : g.attributes.position.count) / 3; }
}

export interface Spinner { obj: THREE.Object3D; kind: SpinKind; axis: 'x' | 'y' | 'z' }

export interface ModuleRig {
  obj: THREE.Group;
  piece: Piece;
  body: THREE.Mesh;
  bodyB: THREE.Mesh | null;
  extra: THREE.Mesh | null;
  pivot: THREE.Group | null;
  bHolder: THREE.Group | null;
  wheels: WheelSet[];
  treads: TreadLoop[];
  spinners: Spinner[];
  /** every code-built mesh (hidden when a real model node replaces the module) */
  code: THREE.Object3D[];
  muzzle: THREE.Vector3 | null;
  anchors: Record<string, THREE.Vector3>;
  tris: number;
}

function triCount(m: THREE.Mesh): number { const g = m.geometry; return (g.index ? g.index.count : g.attributes.position.count) / 3; }

export function makeModule(spec: ModuleSpec, mat: RigMaterial, key: string): ModuleRig {
  const piece = spec.piece;
  const obj = new THREE.Group();
  obj.name = key;
  const code: THREE.Object3D[] = [];
  let tris = 0;
  const body = spec.body.bake(mat, `${key}:body`);
  obj.add(body); code.push(body); tris += triCount(body);
  let pivot: THREE.Group | null = null, bHolder: THREE.Group | null = null, bodyB: THREE.Mesh | null = null;
  if (piece.hinge === 'mid') {
    pivot = new THREE.Group(); pivot.name = `${key}:knee`;
    pivot.position.set(0, piece.size[1] / 2, 0);
    bHolder = new THREE.Group();
    bHolder.position.set(0, -piece.size[1] / 2, 0);
    pivot.add(bHolder); obj.add(pivot);
    if (spec.bodyB) { bodyB = spec.bodyB.bake(mat, `${key}:bodyB`); bHolder.add(bodyB); code.push(bodyB); tris += triCount(bodyB); }
  }
  const holder = (h: Half): THREE.Object3D => (h === 'b' && bHolder ? bHolder : obj);
  const wheels: WheelSet[] = [];
  for (const w of spec.wheels) { const s = new WheelSet(mat, w); holder(w.half).add(s); wheels.push(s); code.push(s); tris += s.tris(); }
  const treads: TreadLoop[] = [];
  for (const t of spec.treads) {
    const l = new TreadLoop(mat, t.len, t.r, t.w, { at: t.at, phases: 5, thick: 0.2, pitch: 0.5, c: t.c });
    holder(t.half).add(l); treads.push(l); code.push(l);
    tris += triCount(l.children[0] as THREE.Mesh);
  }
  const spinners: Spinner[] = [];
  for (const s of spec.spins) {
    const b = new PartBuilder(spec.body.paint);
    s.build(b);
    const m = b.bake(mat, `${key}:${s.kind}`);
    const g = new THREE.Group(); g.position.set(s.at[0], s.at[1], s.at[2]); g.add(m);
    holder(s.half).add(g); spinners.push({ obj: g, kind: s.kind, axis: s.axis }); code.push(g); tris += triCount(m);
  }
  let extra: THREE.Mesh | null = null;
  if (spec.extra) { extra = spec.extra.bake(mat, `${key}:extra`); extra.castShadow = false; obj.add(extra); tris += triCount(extra); }
  const anchors: Record<string, THREE.Vector3> = {};
  for (const k in spec.anchors) { const a = spec.anchors[k]; anchors[k] = new THREE.Vector3(a[0], a[1], a[2]); }
  const muzzle = spec.muzzle ? new THREE.Vector3(spec.muzzle[0], spec.muzzle[1], spec.muzzle[2]) : null;
  return { obj, piece, body, bodyB, extra, pivot, bHolder, wheels, treads, spinners, code, muzzle, anchors, tris };
}
