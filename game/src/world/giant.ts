/**
 * Alarm-O-Tron 3000: a colossal wind-up alarm clock robot, ~29 m to the bell tops (implements GiantLike and more).
 * Weathered dark-red drum body with an aged-brass bezel, a black glass face-screen with narrow cold cyan eyes and
 * hands stopped at midnight, two great brass bells with a hammer between them, a huge brass wind-up key turning in
 * its back, thick riveted arms and legs, exposed gears, steam stacks.
 *
 * Authored facing +Z in its own frame (like the Titan); createWorld turns it to face -Z on the plaza.
 * Everything moves from update(dt, t): idle sway, key, gears, scanning eyes, trembling bells, steam, plus the
 * reactions: lookAt (slow heavy turn, upper body leads), hit (flinch + spark flash), ringBells (telegraph),
 * and the defeated slump when health01 reaches 0.
 */
import * as THREE from 'three';
import { PartBuilder, type V2, type V3 } from '../gfx/build';
import { RigMaterial } from '../gfx/materials';
import { noise1 } from '../core/rng';
import { PAL, clamp01, type CueSink, type GiantLike } from '../core/types';
import { SpriteCloud } from './sprites';

const D2R = Math.PI / 180;
const RED = 0x8c2a22, RED_D = 0x5a1a16, RED_L = 0xa63a2c, BRASS = 0xb08a3e, BRASS_D = 0x76592a, BRASS_L = 0xd8b45e;
const IRON = 0x2a2a31, IRON_L = 0x46464f, GLASS = 0x070a0f, EYE = 0x6ff6ff, SOOT = 0x3a2723;

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/** Gear outline: n teeth, outer radius r, tooth depth td. */
function gearPts(r: number, n: number, td: number): V2[] {
  const out: V2[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, s = (Math.PI * 2) / n;
    for (const [f, rr] of [[0, r - td], [0.18, r], [0.5, r], [0.68, r - td]] as const) {
      const a = a0 + f * s;
      out.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
  }
  return out;
}
function gear(b: PartBuilder, r: number, n: number, depth: number, o: { at?: V3; rot?: V3; c?: number }): void {
  b.frame(o.at ?? [0, 0, 0], o.rot, () => {
    b.prism(gearPts(r, n, r * 0.16), depth, { axis: 'z', c: o.c ?? BRASS, bevel: depth * 0.12 });
    b.cyl(r * 0.32, depth * 1.5, { axis: 'z', c: BRASS_D, seg: 12 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      b.cyl(r * 0.16, depth * 1.2, { axis: 'z', at: [Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58, 0], c: SOOT, seg: 8 });
    }
  });
}

type Pose = { x: number; y: number; z: number };
const AXES = ['x', 'y', 'z'] as const;

export class AlarmOTron implements GiantLike {
  readonly group = new THREE.Group();
  readonly name = 'Alarm-O-Tron 3000';
  readonly height = 29;
  readonly radius = 10;
  health01 = 1;
  /** Optional sound hook: 'giant.bell' on each hammer strike, 'giant.groan' when it falls, 'steam' on vents. */
  onCue: CueSink | null = null;
  readonly parts: Record<string, THREE.Object3D> = {};
  readonly mat = new RigMaterial(EYE);

  // joints
  private pelvis: THREE.Group;
  private torso: THREE.Group;
  private key: THREE.Group;
  private eyes: THREE.Object3D;
  private hammer: THREE.Group;
  private bells: THREE.Group[] = [];
  private gears: { o: THREE.Object3D; speed: number }[] = [];
  private legs: { hip: THREE.Group; knee: THREE.Group; ankle: THREE.Group }[] = [];
  private arms: { sh: THREE.Group; el: THREE.Group; s: number }[] = [];
  private steam: SpriteCloud;
  private eyeHalo!: SpriteCloud;
  private flashes: SpriteCloud;
  private steamSrc: THREE.Vector3[] = [];

  // state (all advanced by dt in update; no wall clock)
  private yawRoot = 0; private yawUpper = 0; private yawTarget = 0; private yawVel = 0;
  private flinch: Pose = { x: 0, y: 0, z: 0 }; private flinchV: Pose = { x: 0, y: 0, z: 0 };
  private flash = 0;
  private flashAge = [9, 9, 9, 9];
  private flashSlot = 0;
  private ringT = -1; private ringDur = 0; private lastStrike = -1;
  private fall = 0; private wasDown = false;
  private keyAngle = 0; private gearAngle = 0;
  private t = 0;

  constructor() {
    this.group.name = 'giant';
    const g = this.group;
    this.pelvis = this.pivot('pelvis', g, [0, 11, 0]);
    // ------------------ pelvis block ------------------
    const pb = new PartBuilder(IRON);
    pb.box([11.4, 2.4, 5.6], { at: [0, 0.2, 0], bevel: 0.5 });
    pb.box([8.6, 1.6, 0.5], { at: [0, 0.2, 2.9], c: BRASS_D, bevel: 0.15 });
    pb.bolts([-3.8, 0.6, 3.2], [3.8, 0.6, 3.2], 7, { r: 0.16, c: BRASS_L });
    pb.bolts([-3.8, -0.3, 3.2], [3.8, -0.3, 3.2], 7, { r: 0.16, c: BRASS_L });
    pb.mirrorX((s) => {
      pb.box([2.6, 2.6, 4.8], { at: [s * 4.3, -1.2, 0.2], c: RED_D, bevel: 0.4, rot: [0, 0, s * 8] }); // hip skirts
      pb.cyl(0.55, 3.2, { at: [s * 2.2, -0.4, -3.2], c: IRON_L, seg: 10 });
    });
    this.mesh('pelvisBlock', pb, this.pelvis);
    // ------------------ legs ------------------
    for (const s of [-1, 1]) this.buildLeg(s);
    // ------------------ torso (everything above the waist) ------------------
    this.torso = this.pivot('torso', this.pelvis, [0, 0.6, 0]);
    this.buildBody();
    this.eyes = this.buildEyes();
    this.buildBells();
    this.hammer = this.buildHammer();
    this.key = this.buildKey();
    for (const s of [-1, 1]) this.buildArm(s);
    // steam from the two back stacks and the key collar
    this.steamSrc = [new THREE.Vector3(-4.6, 14.4, -4.2), new THREE.Vector3(4.6, 14.4, -4.2), new THREE.Vector3(0, 7.2, -6.2)];
    this.steam = new SpriteCloud(60, { soft: 0.1, color: 0xf1e6e4 });
    this.steam.name = 'giantSteam';
    this.torso.add(this.steam);
    this.flashes = new SpriteCloud(4, { additive: true, soft: 0.4, color: 0xffb04a, gain: 1.6 });
    this.flashes.name = 'giantHitFlash';
    this.group.add(this.flashes);
    this.mat.setGlow(0.9);
    this.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.update(0, 0);
  }

  // ------------------------------------------------------------------ build helpers
  private pivot(name: string, parent: THREE.Object3D, at: V3, rot?: V3): THREE.Group {
    const p = new THREE.Group();
    p.name = name; p.position.set(at[0], at[1], at[2]);
    if (rot) p.rotation.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R);
    parent.add(p);
    this.parts[name] = p;
    return p;
  }
  private mesh(name: string, b: PartBuilder, parent: THREE.Object3D, at?: V3): THREE.Mesh {
    const m = b.bake(this.mat, name);
    if (at) m.position.set(at[0], at[1], at[2]);
    parent.add(m);
    this.parts[name] = m;
    return m;
  }

  private buildLeg(s: number): void {
    const side = s < 0 ? 'R' : 'L'; // the giant's right is -X (same convention as the Titan)
    const hip = this.pivot(`hip${side}`, this.pelvis, [s * 5.0, 0, 0]);
    const t = new PartBuilder(IRON);
    t.sphere(1.75, { at: [0, 0, 0], c: BRASS_D, seg: 14 });
    t.cyl(1.25, 4.0, { at: [0, -2.2, 0], seg: 14 });
    t.box([3.1, 2.9, 3.3], { at: [0, -2.1, 0.25], c: RED, bevel: 0.45, taper: [1.08, 1.05] });
    t.box([2.2, 0.35, 3.45], { at: [0, -1.0, 0.25], c: BRASS, bevel: 0.08 });
    t.bolts([-1.2, -3.2, 1.95], [1.2, -3.2, 1.95], 4, { r: 0.13, c: BRASS_L });
    t.tube([[s * 1.4, -0.4, -1.2], [s * 1.9, -2.2, -1.6], [s * 1.5, -3.8, -1.3]], 0.22, { c: IRON_L });
    this.mesh(`thigh${side}`, t, hip);
    const knee = this.pivot(`knee${side}`, hip, [0, -4.2, 0]);
    const k = new PartBuilder(RED);
    gear(k, 1.55, 12, 0.6, { at: [s * 1.55, 0, 0], rot: [0, 90, 0], c: BRASS });
    gear(k, 1.55, 12, 0.6, { at: [-s * 1.55, 0, 0], rot: [0, 90, 0], c: BRASS_D });
    k.cyl(1.2, 2.6, { axis: 'x', c: IRON_L, seg: 14 });
    k.wedge([2.6, 2.4, 1.6], { at: [0, 0.1, 1.5], rot: [0, 180, 0], front: 0.4, c: RED_L, bevel: 0.2 });
    k.box([3.6, 3.8, 3.9], { at: [0, -2.4, 0.1], c: RED, bevel: 0.5, taper: [1.12, 1.1] });
    k.box([3.95, 0.5, 4.2], { at: [0, -3.9, 0.1], c: BRASS, bevel: 0.12 });
    k.plate([2.4, 2.4, 0.3], { at: [0, -2.3, 2.15], c: RED_D, inset: 0.3 });
    k.bolts([-1.5, -0.8, 2.1], [1.5, -0.8, 2.1], 4, { r: 0.13, c: BRASS_L });
    k.cyl(0.35, 3.0, { at: [0, -2.4, -2.2], c: PAL.steelLight, seg: 8 }); // calf ram rod
    k.cyl(0.55, 1.8, { at: [0, -1.4, -2.15], c: IRON, seg: 10 });
    this.mesh(`shin${side}`, k, knee);
    const ankle = this.pivot(`ankle${side}`, knee, [0, -4.2, 0]);
    const f = new PartBuilder(IRON);
    f.sphere(1.25, { c: IRON_L, seg: 12 });
    f.box([4.6, 2.1, 6.8], { at: [0, -1.45, 0.9], bevel: 0.6, taper: [0.9, 0.85] });
    f.box([4.9, 0.6, 7.3], { at: [0, -2.3, 0.95], c: BRASS_D, bevel: 0.15 });
    f.wedge([4.4, 1.5, 2.8], { at: [0, -1.0, 3.3], front: 0.35, c: RED, bevel: 0.25 });
    f.bolts([-1.8, -1.6, 4.62], [1.8, -1.6, 4.62], 5, { r: 0.15, c: BRASS_L });
    for (const x of [-1.4, 0, 1.4]) f.box([1.0, 0.9, 0.9], { at: [x, -2.0, 4.7], c: BRASS, bevel: 0.15 }); // toe claws
    f.box([3.2, 1.2, 1.2], { at: [0, -1.4, -2.6], c: RED_D, bevel: 0.3 }); // heel
    this.mesh(`boot${side}`, f, ankle);
    this.legs.push({ hip, knee, ankle });
  }

  private buildBody(): void {
    const b = new PartBuilder(RED);
    // waist with an exposed ring gear
    b.cyl(3.3, 1.4, { at: [0, 0.6, 0], c: IRON, seg: 18 });
    gear(b, 3.0, 20, 0.6, { at: [0, 1.5, 0], rot: [90, 0, 0], c: BRASS_D });
    // drum: centre y 7.2 (world ~18.8), radius 6.9, depth 6.2 along Z
    const cy = 7.2, R = 6.9, D = 6.2;
    b.cyl(R, D, { axis: 'z', at: [0, cy, 0], seg: 40 });
    b.cyl(R * 0.98, D + 0.3, { axis: 'z', at: [0, cy, 0], c: RED_D, seg: 40, open: true }); // dark lip
    // brass bands round the drum
    for (const z of [-1.9, 1.9]) b.torus(R + 0.02, 0.22, { at: [0, cy, z], c: BRASS_D, seg: 40 });
    // riveted armour patches on the curved side
    for (let i = 0; i < 14; i++) {
      const a = ((i + 0.5) / 14) * Math.PI * 2;
      if (Math.abs(Math.cos(a)) > 0.93 && Math.sin(a) < 0) continue;
      const x = Math.sin(a) * (R + 0.08), y = cy + Math.cos(a) * (R + 0.08);
      b.box([2.0, 0.22, 1.6], { at: [x, y, 0], rot: [0, 0, (-a * 180) / Math.PI], c: i % 3 ? RED_D : SOOT, bevel: 0.06 });
      b.box([0.14, 0.3, 0.14], { at: [Math.sin(a) * (R + 0.2), cy + Math.cos(a) * (R + 0.2), 0.6], c: BRASS_L, bevel: 0 });
      b.box([0.14, 0.3, 0.14], { at: [Math.sin(a) * (R + 0.2), cy + Math.cos(a) * (R + 0.2), -0.6], c: BRASS_L, bevel: 0 });
    }
    // front bezel and face screen
    b.torus(R - 0.55, 0.62, { at: [0, cy, D / 2 + 0.1], c: BRASS, seg: 40 });
    b.torus(R - 1.3, 0.2, { at: [0, cy, D / 2 + 0.3], c: BRASS_D, seg: 36 });
    b.bolts([0, cy, D / 2 + 0.68], [0, cy, D / 2 + 0.68], 1, { r: 0.18, ring: 24, ringR: R - 0.55, c: BRASS_L });
    b.cyl(R - 1.2, 0.3, { axis: 'z', at: [0, cy, D / 2], c: GLASS, seg: 40 });
    // faint screen scanlines (dim glow)
    for (let i = -4; i <= 4; i++) b.box([Math.sqrt(Math.max(0, 27 - i * i * 1.3)) * 2, 0.06, 0.04], { at: [0, cy + i * 1.15, D / 2 + 0.17], c: 0x0b2a33, glow: 0.5, bevel: 0 });
    // hour ticks on the screen edge
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, big = i % 3 === 0;
      b.box([big ? 0.5 : 0.28, big ? 1.2 : 0.75, 0.16], { at: [Math.sin(a) * 4.85, cy + Math.cos(a) * 4.85, D / 2 + 0.2], rot: [0, 0, (-a * 180) / Math.PI], c: big ? BRASS_L : BRASS_D, bevel: 0 });
    }
    // hands stopped at midnight, behind the eyes
    b.cyl(0.55, 0.3, { axis: 'z', at: [0, cy - 1.0, D / 2 + 0.3], c: BRASS, seg: 12 });
    b.prism([[-0.22, 0], [0.22, 0], [0.1, 4.6], [0, 5.3], [-0.1, 4.6]], 0.12, { axis: 'z', at: [0, cy - 1.0, D / 2 + 0.32], rot: [0, 0, 4], c: BRASS_D, bevel: 0 });
    b.prism([[-0.3, 0], [0.3, 0], [0.16, 2.9], [0, 3.5], [-0.16, 2.9]], 0.12, { axis: 'z', at: [0, cy - 1.0, D / 2 + 0.38], rot: [0, 0, -8], c: BRASS_D, bevel: 0 });
    // heavy brow plates over the eyes (menace)
    b.mirrorX((s) => {
      b.prism([[0.5, 0], [4.4, 1.25], [4.5, 2.0], [0.4, 0.75]], 0.6, { axis: 'z', at: [s * 0, cy + 1.5, D / 2 + 0.45], c: IRON, bevel: 0.1 });
    });
    // side gear windows (left side shows two big gears; right side one), dark recess behind
    b.box([0.6, 6.0, 4.4], { at: [R - 0.05, cy - 0.4, 0], c: SOOT, bevel: 0.1 });
    b.box([0.6, 4.2, 3.6], { at: [-R + 0.05, cy + 0.6, -0.2], c: SOOT, bevel: 0.1 });
    // back plate, stacks and pipes
    b.cyl(R - 0.8, 0.5, { axis: 'z', at: [0, cy, -D / 2 - 0.1], c: RED_D, seg: 36 });
    b.bolts([0, cy, -D / 2 - 0.4], [0, cy, -D / 2 - 0.4], 1, { r: 0.18, ring: 18, ringR: R - 1.4, c: BRASS_L });
    b.cyl(2.0, 1.2, { axis: 'z', at: [0, cy, -D / 2 - 0.7], c: BRASS_D, seg: 18 }); // key collar
    b.mirrorX((s) => {
      b.cyl(0.6, 6.4, { at: [s * 4.6, 11.3, -4.2], c: IRON, seg: 12 });
      b.cyl(0.8, 0.6, { at: [s * 4.6, 14.3, -4.2], c: BRASS_D, seg: 12 });
      b.cyl(0.75, 0.4, { at: [s * 4.6, 9.4, -4.2], c: BRASS_D, seg: 12 });
      b.box([1.6, 0.6, 1.4], { at: [s * 4.6, 8.6, -3.6], c: IRON_L, bevel: 0.1 });
      b.tube([[s * 3.0, 2.2, -2.8], [s * 5.4, 3.6, -3.9], [s * 4.6, 8.4, -4.2]], 0.35, { c: IRON_L });
    });
    // shoulder housings on the drum sides
    b.mirrorX((s) => {
      b.cyl(2.3, 1.6, { axis: 'x', at: [s * (R + 0.4), cy - 0.2, 0], c: IRON, seg: 18 });
      b.bolts([s * (R + 1.25), cy - 0.2, 0], [s * (R + 1.25), cy - 0.2, 0], 1, { r: 0.14, ring: 8, ringR: 1.8, c: BRASS_L, dir: 'x' });
    });
    // top: bell posts and hammer mount
    b.mirrorX((s) => b.cyl(0.5, 2.2, { at: [s * 3.4, 13.4, -0.6], rot: [0, 0, s * -28], c: IRON, seg: 10 }));
    b.box([2.2, 1.0, 1.8], { at: [0, 13.9, -0.6], c: IRON, bevel: 0.25 });
    this.mesh('drum', b, this.torso);
    // exposed gears that turn
    const gearSpecs: [V3, number, number, number][] = [
      [[R + 0.15, 5.4, 0.9], 2.1, 16, 0.5],
      [[R + 0.35, 8.4, -1.0], 1.45, 12, -0.72],
      [[-R - 0.15, 8.0, -0.2], 1.75, 14, 0.4],
    ];
    gearSpecs.forEach(([at, r, n, speed], i) => {
      const gb = new PartBuilder(BRASS);
      gear(gb, r, n, 0.45, { rot: [0, 90, 0], c: i === 1 ? BRASS_L : BRASS });
      const m = this.mesh(`gear${i}`, gb, this.torso, at);
      this.gears.push({ o: m, speed });
    });
  }

  private buildEyes(): THREE.Object3D {
    const b = new PartBuilder(EYE);
    b.mirrorX((s) => {
      // narrow, slanted down toward the middle: cold and angry
      b.prism([[0.85, 0.05], [3.55, 1.05], [3.65, 1.55], [0.95, 0.55]], 0.16, { axis: 'z', c: EYE, glow: 1, bevel: 0 });
      b.prism([[0.7, -0.15], [3.8, 0.9], [3.9, 1.8], [0.75, 0.75]], 0.06, { axis: 'z', at: [0, 0, -0.06], c: 0x115566, glow: 0.8, bevel: 0 });
    });
    const m = this.mesh('eyes', b, this.torso, [0, 7.4, 3.25]);
    m.castShadow = false;
    // soft cold halo over each eye (one draw call)
    this.eyeHalo = new SpriteCloud(4, { additive: true, soft: 0.8, color: EYE });
    this.eyeHalo.name = 'eyeHalo';
    for (const [i, x, y, sz] of [[0, -2.3, 0.85, 4.2], [1, 2.3, 0.85, 4.2], [2, -1.6, 0.6, 2.2], [3, 1.6, 0.6, 2.2]] as const) {
      this.eyeHalo.pos.set([x, y, 0.4], i * 3); this.eyeHalo.size[i] = sz; this.eyeHalo.alpha[i] = 0.5;
    }
    this.eyeHalo.commit();
    m.add(this.eyeHalo);
    return m;
  }

  private buildBells(): void {
    for (const s of [-1, 1]) {
      const p = this.pivot(s < 0 ? 'bellR' : 'bellL', this.torso, [s * 4.0, 14.2, -0.6], [0, 0, -s * 28]);
      const b = new PartBuilder(BRASS);
      const prof = [[0.01, 3.35], [1.3, 3.2], [2.2, 2.75], [2.8, 1.95], [3.05, 1.05], [3.25, 0.55], [3.05, 0.42], [0.01, 0.75]].map(([x, y]) => new THREE.Vector2(x, y));
      b.add(new THREE.LatheGeometry(prof, 28), { c: BRASS });
      b.torus(3.12, 0.16, { at: [0, 0.75, 0], rot: [90, 0, 0], c: BRASS_D, seg: 28 });
      b.torus(2.2, 0.1, { at: [0, 2.75, 0], rot: [90, 0, 0], c: BRASS_L, seg: 24 });
      b.sphere(0.45, { at: [0, 3.5, 0], c: BRASS_L, seg: 10 });
      b.cyl(0.35, 1.6, { at: [0, 0, 0], c: IRON_L, seg: 8 });
      this.mesh(s < 0 ? 'bellMeshR' : 'bellMeshL', b, p);
      this.bells.push(p);
    }
  }

  private buildHammer(): THREE.Group {
    const p = this.pivot('hammer', this.torso, [0, 14.2, -0.6]);
    const b = new PartBuilder(IRON);
    b.cyl(0.22, 3.0, { at: [0, 1.6, 0], c: IRON_L, seg: 8 });
    b.cyl(0.62, 1.6, { axis: 'x', at: [0, 3.2, 0], c: BRASS, seg: 14 });
    b.cyl(0.7, 0.2, { axis: 'x', at: [0.8, 3.2, 0], c: BRASS_D, seg: 14 });
    b.cyl(0.7, 0.2, { axis: 'x', at: [-0.8, 3.2, 0], c: BRASS_D, seg: 14 });
    this.mesh('hammerHead', b, p);
    return p;
  }

  private buildKey(): THREE.Group {
    const p = this.pivot('key', this.torso, [0, 7.2, -3.6]);
    const b = new PartBuilder(BRASS);
    b.cyl(0.85, 4.6, { axis: 'z', at: [0, 0, -2.0], c: BRASS_D, seg: 14 });
    b.torus(1.0, 0.25, { at: [0, 0, -0.9], c: BRASS_L, seg: 16 });
    b.box([1.5, 3.2, 2.0], { at: [0, 0, -4.8], c: BRASS, bevel: 0.35 });
    for (const sy of [-1, 1]) {
      b.torus(3.0, 0.78, { at: [0, sy * 3.9, -5.6], rot: [0, 90, 0], c: BRASS, seg: 28 });
      b.cyl(2.25, 0.4, { axis: 'x', at: [0, sy * 3.9, -5.6], c: BRASS_D, seg: 22 });
      b.bolts([0.25, sy * 3.9, -5.6], [0.25, sy * 3.9, -5.6], 1, { r: 0.16, ring: 6, ringR: 3.0, dir: 'x', c: BRASS_L });
    }
    this.mesh('keyBow', b, p);
    return p;
  }

  private buildArm(s: number): void {
    const side = s < 0 ? 'R' : 'L';
    const sh = this.pivot(`shoulder${side}`, this.torso, [s * 8.5, 7.0, 0]);
    const u = new PartBuilder(RED);
    u.sphere(2.0, { c: BRASS_D, seg: 14 });
    u.sphere(2.6, { at: [s * 0.3, 0.5, 0], scale: [1, 0.72, 1.05], c: RED, seg: 16 }); // pauldron
    u.torus(2.35, 0.2, { at: [s * 0.3, 0.1, 0], rot: [90, 0, 0], c: BRASS, seg: 20 });
    u.bolts([s * 0.3, 1.5, 0], [s * 0.3, 1.5, 0], 1, { r: 0.14, ring: 6, ringR: 1.6, c: BRASS_L, dir: 'y' });
    u.cyl(1.15, 4.4, { at: [0, -2.6, 0], c: IRON, seg: 12 });
    u.box([2.9, 2.8, 3.0], { at: [0, -2.9, 0.1], c: RED, bevel: 0.4, taper: [1.08, 1.08] });
    u.box([3.05, 0.35, 3.15], { at: [0, -1.8, 0.1], c: BRASS, bevel: 0.08 });
    u.tube([[s * 1.4, -0.6, -1.0], [s * 1.8, -2.8, -1.5], [s * 1.2, -4.6, -1.0]], 0.2, { c: IRON_L });
    this.mesh(`upperArm${side}`, u, sh);
    const el = this.pivot(`elbow${side}`, sh, [0, -5.0, 0.2]);
    const f = new PartBuilder(RED);
    gear(f, 1.4, 12, 0.5, { at: [s * 1.25, 0, 0], rot: [0, 90, 0], c: BRASS });
    f.cyl(1.05, 2.4, { axis: 'x', c: IRON_L, seg: 12 });
    f.box([3.3, 4.6, 3.5], { at: [0, -2.5, 0.1], c: RED, bevel: 0.45, taper: [0.82, 0.84] });
    f.plate([2.2, 3.0, 0.3], { at: [0, -2.6, 1.85], c: RED_D, inset: 0.3 });
    f.box([3.7, 0.7, 3.9], { at: [0, -4.6, 0.1], c: BRASS, bevel: 0.15 }); // cuff
    f.bolts([-1.5, -4.6, 2.08], [1.5, -4.6, 2.08], 5, { r: 0.13, c: BRASS_L });
    // the fist: iron gauntlet with brass knuckles
    f.box([3.5, 2.9, 3.6], { at: [0, -6.4, 0.2], c: IRON, bevel: 0.6 });
    for (let i = 0; i < 4; i++) f.box([0.78, 1.0, 1.0], { at: [-1.2 + i * 0.8, -6.0, 2.05], c: BRASS, bevel: 0.15 });
    for (let i = 0; i < 4; i++) f.box([0.72, 1.3, 0.8], { at: [-1.2 + i * 0.8, -7.4, 1.6], rot: [20, 0, 0], c: IRON_L, bevel: 0.15 });
    f.box([1.1, 1.8, 1.2], { at: [-s * 1.95, -6.2, 1.0], rot: [0, 0, s * 15], c: IRON_L, bevel: 0.2 }); // thumb
    this.mesh(`forearm${side}`, f, el);
    this.arms.push({ sh, el, s });
  }

  // ------------------------------------------------------------------ GiantLike
  /** Ring the bells: the hammer rattles between them for `dur` seconds (attack telegraph). Returns dur. */
  ringBells(dur = 1.4): number { this.ringT = 0; this.ringDur = dur; this.lastStrike = -1; return dur; }
  get ringing(): boolean { return this.ringT >= 0 && this.ringT < this.ringDur; }
  get defeated(): boolean { return this.health01 <= 0; }
  /** Back to full health. instant (default) stands it up at once; false lets it wind back up over ~1.5 s. */
  reset(instant = true): void { this.health01 = 1; this.wasDown = false; if (instant) this.fall = 0; }

  lookAt(p: THREE.Vector3): void {
    this.group.updateWorldMatrix(true, false);
    const pos = _v.setFromMatrixPosition(this.group.matrixWorld);
    const parentYaw = this.group.parent ? _e.setFromQuaternion(this.group.parent.getWorldQuaternion(_q), 'YXZ').y : 0;
    this.yawTarget = Math.atan2(p.x - pos.x, p.z - pos.z) - parentYaw;
  }
  /** Set the facing immediately (no turn). */
  setYaw(yaw: number): void { this.yawRoot = this.yawUpper = this.yawTarget = yaw; this.yawVel = 0; this.group.rotation.y = yaw; }

  hit(amount: number, at: THREE.Vector3): void {
    if (this.health01 <= 0) return;
    this.health01 = clamp01(this.health01 - amount);
    this.flash = Math.min(1.2, this.flash + 0.75 + amount * 4);
    // flinch away from the hit, in the giant's frame
    this.group.updateWorldMatrix(true, true);
    const local = this.group.worldToLocal(_w.copy(at));
    const k = 0.07 + Math.min(0.12, amount * 3);
    const len = Math.max(1, Math.hypot(local.x, local.z));
    this.flinchV.x -= (local.z / len) * k * 6;
    this.flinchV.z += (local.x / len) * k * 6;
    this.flinchV.y += (local.x >= 0 ? -1 : 1) * k * 2.5;
    const i = this.flashSlot = (this.flashSlot + 1) % 4;
    this.flashAge[i] = 0;
    this.flashes.pos[i * 3] = local.x; this.flashes.pos[i * 3 + 1] = local.y; this.flashes.pos[i * 3 + 2] = local.z;
  }

  aimPoint(out: THREE.Vector3): THREE.Vector3 {
    this.torso.updateWorldMatrix(true, false);
    return this.torso.localToWorld(out.set(0, 7.2, 3.2));
  }

  /** World position of a named part (for effects: 'eyes', 'bellL', 'hammer', 'key', 'bootR', ...). */
  worldPos(part: string, out: THREE.Vector3): THREE.Vector3 {
    const o = this.parts[part] ?? this.group;
    o.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(o.matrixWorld);
  }

  update(dt: number, t: number): void {
    this.t = t;
    const down = this.health01 <= 0;
    if (down && !this.wasDown) this.onCue?.('giant.groan', { size: 1 });
    this.wasDown = down;
    this.fall = down ? Math.min(1, this.fall + dt / 2.2) : Math.max(0, this.fall - dt / 1.5);
    const F = this.fall * this.fall * (3 - 2 * this.fall); // smoothstep
    const alive = 1 - F;

    // heavy turn: the upper body leads, the root follows
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const err = wrap(this.yawTarget - this.yawUpper) * alive;
    this.yawVel += (err * 1.6 - this.yawVel * 2.2) * dt;
    this.yawVel = Math.max(-0.45, Math.min(0.45, this.yawVel));
    this.yawUpper += this.yawVel * dt;
    const lag = wrap(this.yawUpper - this.yawRoot);
    this.yawRoot += lag * Math.min(1, dt * 0.9);
    this.group.rotation.y = this.yawRoot;

    // flinch springs
    const fk = 38, fd = 7.5;
    for (const ax of AXES) {
      this.flinchV[ax] += (-this.flinch[ax] * fk - this.flinchV[ax] * fd) * dt;
      this.flinch[ax] += this.flinchV[ax] * dt;
    }

    // ringing
    let ringK = 0, hammerA = 0;
    if (this.ringT >= 0) {
      this.ringT += dt;
      if (this.ringT < this.ringDur) {
        ringK = Math.min(1, this.ringT / 0.12) * Math.min(1, (this.ringDur - this.ringT) / 0.15);
        const f = 7.5, ph = this.ringT * f;
        hammerA = Math.sin(ph * Math.PI * 2) * 34 * D2R * ringK;
        const strike = Math.floor(ph * 2 + 0.5);
        // one bell cue per ring (the synth plays the whole peal); the hammer animates every half-cycle without a cue
        if (strike !== this.lastStrike && ph > 0.2) { const first = this.lastStrike < 0; this.lastStrike = strike; if (first) this.onCue?.('giant.bell', { pan: strike % 2 ? 0.4 : -0.4 }); }
      } else this.ringT = -1;
    }

    // idle life
    const sway = alive * (1 - ringK * 0.5);
    const breathe = Math.sin(t * 1.1) * 0.09;
    this.pelvis.position.y = 11 + breathe * alive;
    this.torso.rotation.set(
      (Math.sin(t * 0.37) * 0.018 + noise1(t * 0.5, 3) * 0.01) * sway + this.flinch.x + F * 0.32 - ringK * 0.06,
      wrap(this.yawUpper - this.yawRoot) + this.flinch.y,
      Math.sin(t * 0.55) * 0.026 * sway + this.flinch.z + F * 0.05,
      'YXZ',
    );
    // legs: knees bend as it slumps (feet stay roughly planted)
    const bend = F * 36 * D2R + Math.max(0, -breathe) * 0.05;
    for (let i = 0; i < this.legs.length; i++) {
      const L = this.legs[i], sgn = i === 0 ? 1 : -1;
      L.hip.rotation.set(-bend, 0, sgn * F * 0.05);
      L.knee.rotation.set(bend * 2, 0, 0);
      L.ankle.rotation.set(-bend, 0, 0);
    }
    this.pelvis.position.y -= 2 * 4.2 * (1 - Math.cos(bend));
    this.pelvis.position.z = -Math.sin(bend) * 0.6;
    // arms hang heavy, swing a little; at a ring they rise; in defeat they dangle
    for (const a of this.arms) {
      const sw = Math.sin(t * 0.55 + (a.s > 0 ? 1.4 : 0)) * 0.05 * alive;
      a.sh.rotation.set(-0.12 + sw - ringK * 0.35 - F * 0.3, 0, a.s * (0.17 + ringK * 0.25 - F * 0.1));
      a.el.rotation.set(-0.42 - ringK * 0.5 + F * 0.3, 0, 0);
    }
    // eyes scan (slow, with holds) and narrow when ringing
    const scan = noise1(t * 0.28, 7);
    this.eyes.position.set(Math.sign(scan) * Math.pow(Math.abs(scan), 0.6) * 0.75 * alive, 7.4 + noise1(t * 0.21, 9) * 0.18 * alive - F * 0.6, 3.25);
    this.eyes.scale.set(1, 1 - ringK * 0.35 - F * 0.4, 1);
    const flicker = F > 0 ? 0.08 + 0.14 * Math.max(0, noise1(t * 9, 2)) : 0;
    const glow = alive * (0.9 + ringK * 0.5 + this.flash * 0.3) + flicker;
    this.mat.setGlow(glow);
    this.eyeHalo.uniforms.uGain.value = glow * (0.85 + 0.15 * noise1(t * 4, 21));
    // bells tremble; shake hard while ringing; droop when defeated
    for (let i = 0; i < this.bells.length; i++) {
      const b = this.bells[i], s = i === 0 ? -1 : 1;
      const tr = noise1(t * 13 + i * 5, 11) * 0.7 * D2R + noise1(t * 31 + i, 4) * ringK * 4 * D2R;
      b.rotation.set(tr * 0.6, 0, -s * 28 * D2R + tr + s * F * 12 * D2R);
    }
    this.hammer.rotation.z = hammerA + noise1(t * 6, 13) * 0.02 * alive;
    // key and gears: stop when beaten (with a little run-down)
    this.keyAngle += dt * 0.42 * (1 - F) * (1 + ringK);
    this.gearAngle += dt * (1 - F) * (1 + ringK * 2);
    this.key.rotation.z = this.keyAngle;
    for (const g of this.gears) g.o.rotation.x = this.gearAngle * g.speed;
    // hit flash: body glows spark-orange for an instant, plus a burst sprite at the hit
    this.flash = Math.max(0, this.flash - dt * 6);
    this.mat.emissive.setRGB(1, 0.42, 0.1).multiplyScalar(Math.min(1, this.flash) * 0.075);
    for (let i = 0; i < 4; i++) {
      this.flashAge[i] += dt;
      const a = this.flashAge[i], k = a < 0.22 ? 1 - a / 0.22 : 0;
      this.flashes.size[i] = 3 + a * 22;
      this.flashes.alpha[i] = k;
    }
    this.flashes.commit();
    this.updateSteam(t, 1 + F * 0.6 + ringK);
  }

  private updateSteam(t: number, boost: number): void {
    const n = this.steam.count, per = n / this.steamSrc.length;
    for (let i = 0; i < n; i++) {
      const e = Math.floor(i / per), src = this.steamSrc[e];
      const life = e === 2 ? 1.6 : 2.6;
      const ph = (t / life + (i % per) / per + (e * 0.37)) % 1;
      const age = ph * life;
      const sx = noise1(i * 3.1, 1) * 0.6, sz = noise1(i * 1.7, 2) * 0.6;
      let x = src.x, y = src.y, z = src.z;
      if (e === 2) { x += sx * age * 2; y += age * 1.8 + age * age * 0.6; z -= age * 1.4; }
      else { x += sx * age * 1.2; y += age * 3.6; z += sz * age - age * age * 0.5; }
      this.steam.pos[i * 3] = x; this.steam.pos[i * 3 + 1] = y; this.steam.pos[i * 3 + 2] = z;
      this.steam.size[i] = (1.8 + age * 3.4) * (e === 2 ? 0.7 : 1);
      this.steam.alpha[i] = Math.sin(Math.PI * Math.sqrt(ph)) * 0.5 * Math.min(1.4, boost) * (1 - ph * 0.5);
    }
    this.steam.commit();
  }
}
