/**
 * Gantry: giraffe crane, yellow. Folds into the RIGHT ARM slot (armR: root origin = shoulder anchor, the arm hangs
 * down and out toward -X, a short plug points +X into the core).
 *
 * Idea of the fold: the carrier truck is the shoulder block and the giraffe neck (the boom) is the arm. The fold:
 * the outrigger jacks lift and the beams swing in, the wheels fold flat, the boom reels its sections in and swings
 * down from vertical (the elbow kinks for anticipation), the carrier yaws a quarter turn and rolls over so its
 * underside (wheels) becomes the top of the shoulder and its flank rings face the Titan's front, the tail becomes the
 * shoulder plug, the giraffe head nods down into a fist, the hook reels in to the muzzle, the forearm telescopes out
 * in three sections, the claw jaws unfold round the hook and the windscreen armour slams shut.
 *
 * Frames: the boom chain (boom -> upper arm -> elbow -> forearm sections -> wrist -> head -> hook) is authored in
 * DOCKED axes (-Y along the arm, +Z the Titan's front); the vehicle comes from the boom's rotation [-162, 0, 0].
 * The carrier is authored in TRUCK axes (nose +Z, roof +Y) and its docked pose is rot [0, -90, 180], so carrier
 * (x, y, z) maps to slot (-z, -y, -x) + CAR_D. The boom hinge rides the carrier's turntable (onFold).
 */
import * as THREE from 'three';
import { PAL, type MachineDef, type SlotId } from '../core/types';
import { PartBuilder, type V3, type V2 } from '../gfx/build';
import { backOut, elasticLite, inOutCubic, inOutQuad, outBack, outCubic, outQuad, ratchet } from '../core/ease';
import { noise1 } from '../core/rng';
import { BaseRig } from './rig';

const YEL = PAL.paint.gantry, YEL_D = PAL.paintDark.gantry, GM = PAL.gunmetal, ST = PAL.steel, GD = PAL.gold;
const EYE = PAL.glow.gantry, BROWN = 0x8a4a1c, BLACK = PAL.hazard;

const CAR_V: V3 = [0, 3.0, -0.6]; // carrier centre in vehicle mode (truck space)
const CAR_D: V3 = [-1.6, 0.6, 0]; // carrier centre docked (slot space)
const TURNTABLE = new THREE.Vector3(0, 1.8, 0.5); // boom hinge on the carrier roof (carrier space)
const WHEEL_R = 1.2;
const WHEEL_Y = WHEEL_R + 0.11; // hub height: the tread lugs reach ~0.12 past WHEEL_R, so they meet the road at y ~ 0
const SEC = 2.0, STEP = 1.5; // forearm section length and the extension per section
const D2R = Math.PI / 180;

/** Regular hexagon points (giraffe patches), radius r, flat top. */
const hex = (r: number): V2[] => Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3) * r, Math.sin((i * Math.PI) / 3) * r] as V2);

class Gantry extends BaseRig {
  private carrier: THREE.Object3D;
  private boom: THREE.Object3D;
  private jaws: THREE.Object3D[] = [];
  private head!: THREE.Object3D;
  private grip = 0.5;
  private deploy = 0;
  private readonly _v = new THREE.Vector3();

  constructor() {
    super('gantry', ['armR']);
    const shoulder = this.pivot('shoulder', this.root, [0, 0, 0]);

    // ---------------- carrier (truck axes) ----------------
    const cr = new PartBuilder(YEL);
    cr.box([4.0, 2.4, 3.8], { at: [0, 0.05, -0.95], bevel: 0.3 }); // rear body z -2.85..0.95
    cr.box([4.2, 0.7, 5.6], { at: [0, -1.0, -0.1], c: GM, bevel: 0.15 }); // chassis
    // cab: front z 0.95..2.85
    cr.box([3.8, 2.3, 1.9], { at: [0, 0.0, 1.9], bevel: 0.3, taper: [0.92, 0.75], shiftZ: -0.2 });
    cr.box([3.3, 0.9, 0.2], { at: [0, 0.55, 2.62], rot: [-28, 0, 0], c: PAL.glass, bevel: 0.05 });
    cr.mirrorX(() => {
      cr.box([0.2, 0.8, 1.2], { at: [1.86, 0.5, 1.75], rot: [0, 0, 0], c: PAL.glass, bevel: 0.04 });
      cr.box([0.75, 0.3, 0.14], { at: [1.25, -0.42, 2.86], c: 0xfff2c8, glow: 1, bevel: 0.03 });
      cr.torus(0.2, 0.07, { at: [0.7, -1.2, 2.75], rot: [0, 90, 0], c: GD, seg: 12 });
    });
    cr.vent(1.4, 0.5, { at: [0, -0.5, 2.88], n: 3 });
    cr.box([4.0, 0.3, 0.4], { at: [0, -0.95, 2.75], c: GM, bevel: 0.08 });
    cr.box([3.9, 0.15, 0.25], { at: [0, 0.1, 2.85], c: GM, bevel: 0.04 });
    // flanks: four gold rings, the star on the right flank (faces the Titan's front when docked)
    cr.mirrorX((s) => {
      for (const z of [-2.3, -1.25, 0.15]) {
        if (s < 0 && z === -1.25) continue;
        cr.frame([2.02, 0.2, z === 0.15 ? 0.05 : z], [0, 90, 0], () => {
          cr.torus(0.42, 0.13, { c: GD, seg: 18 });
          cr.cyl(0.36, 0.2, { axis: 'z', at: [0, 0, -0.05], c: GD, seg: 16 });
          cr.cyl(0.28, 0.12, { axis: 'z', at: [0, 0, 0.04], c: PAL.rubber, seg: 12 });
        });
      }
      cr.box([0.12, 1.5, 0.9], { at: [2.0, 0.2, -1.25], c: BLACK, bevel: 0.05 });
      cr.box([0.1, 0.25, 3.6], { at: [2.02, 1.0, -0.9], c: GD, bevel: 0.04 });
      cr.box([0.3, 0.9, 0.9], { at: [1.95, -0.4, 1.7], c: YEL_D, bevel: 0.1 }); // fender
    });
    cr.star(0.55, 0.2, { at: [-2.04, 0.2, -1.25], rot: [0, -90, 0] });
    // roof: vents, turntable base, boom ram mounts
    cr.vent(1.4, 0.8, { at: [-0.9, 1.26, -1.9], rot: [-90, 0, 0], n: 3 });
    cr.vent(1.4, 0.8, { at: [0.9, 1.26, -1.9], rot: [-90, 0, 0], n: 3 });
    cr.cyl(1.25, 0.35, { at: [0, 1.4, 0.5], c: GM, seg: 20 });
    cr.cyl(1.35, 0.12, { at: [0, 1.55, 0.5], c: GD, seg: 20 });
    cr.mirrorX(() => cr.box([0.6, 0.5, 0.6], { at: [1.1, 1.4, 1.9], c: ST, bevel: 0.08 }));
    // underside: wheel wells
    cr.mirrorX(() => { for (const z of [-1.7, 1.25]) cr.box([0.5, 0.6, 2.2], { at: [1.7, -1.1, z], c: BLACK, bevel: 0.08 }); });
    const carrier = this.mesh('carrier', cr, shoulder, CAR_V);
    this.carrier = carrier;

    // windscreen armour: rides on the cab roof, slams down over the glass at the end
    const vs = new PartBuilder(YEL);
    vs.box([3.5, 0.18, 1.3], { bevel: 0.06 });
    vs.box([3.6, 0.1, 0.25], { at: [0, 0.06, 0.6], c: GD, bevel: 0.03 });
    for (const x of [-1.0, 0, 1.0]) vs.box([0.6, 0.05, 0.9], { at: [x, 0.11, -0.05], c: BLACK, bevel: 0.02 });
    const visor = this.mesh('visor', vs, carrier, [0, 1.2, 1.3]);

    // tail: curled up behind the carrier; straightens into the shoulder plug
    const tl = new PartBuilder(YEL);
    tl.box([0.7, 0.7, 0.7], { at: [0, 0, -0.1], c: GM, bevel: 0.1 });
    tl.box([0.55, 0.55, 0.45], { at: [0, 0, -0.5], bevel: 0.1 });
    tl.socket(0.62, { at: [0, 0, -0.78], rot: [0, 180, 0] });
    const tail = this.mesh('tail', tl, carrier, [0, 0.6, -2.85], [70, 0, 0]);
    const tailTip = new PartBuilder(YEL);
    tailTip.box([0.5, 0.5, 1.4], { at: [0, 0, -0.7], bevel: 0.1 });
    tailTip.box([0.9, 0.9, 1.0], { at: [0, 0, -1.8], c: YEL, bevel: 0.15 });
    tailTip.vent(0.6, 0.6, { at: [0, 0, -2.31], rot: [0, 180, 0], n: 3 });
    const tailArm = this.mesh('tailArm', tailTip, tail, [0, 0, -0.6], [-55, 0, 0]);

    // outriggers: beam + jack swing out at the four corners (vehicle), jacks lift and beams fold along the flanks
    const rigs: { beam: THREE.Object3D; foot: THREE.Object3D; s: number; e: number }[] = [];
    for (const e of [1, -1] as const) for (const s of [1, -1] as const) {
      const n = `${e > 0 ? 'F' : 'B'}${s > 0 ? 'L' : 'R'}`;
      const b = new PartBuilder(YEL);
      b.box([1.7, 0.55, 0.7], { at: [s * 0.75, 0, 0], bevel: 0.1 });
      b.box([0.75, 1.5, 0.75], { at: [s * 1.5, -0.35, 0], bevel: 0.1 });
      for (let i = 0; i < 3; i++) b.box([0.78, 0.18, 0.78], { at: [s * 1.5, -0.75 + i * 0.4, 0], c: BLACK, bevel: 0.03 });
      b.box([0.85, 0.15, 0.85], { at: [s * 1.5, 0.45, 0], c: GD, bevel: 0.04 });
      b.cyl(0.32, 0.8, { axis: 'z', at: [0, 0, 0], c: GM, seg: 12 });
      const beam = this.mesh(`rig${n}`, b, carrier, [s * 1.9, -0.25, e * 2.25], [0, -e * s * 38, 0]);
      const f = new PartBuilder(ST);
      f.cyl(0.24, 1.6, { at: [0, -0.8, 0], c: PAL.steelLight, seg: 10 });
      f.box([1.5, 0.28, 1.5], { at: [0, -1.65, 0], c: GM, bevel: 0.08 });
      f.box([1.1, 0.22, 1.1], { at: [0, -1.42, 0], c: YEL, bevel: 0.06 });
      f.box([0.5, 0.1, 1.12], { at: [0, -1.3, 0], c: BLACK, bevel: 0.02 });
      const foot = this.mesh(`jack${n}`, f, beam, [s * 1.5, -1.0, 0]);
      rigs.push({ beam, foot, s, e });
    }

    // wheels: fold pivot + spinning wheel
    const wheels: { piv: THREE.Object3D; s: number; e: number }[] = [];
    for (const e of [1, -1] as const) for (const s of [1, -1] as const) {
      const n = `${e > 0 ? 'F' : 'B'}${s > 0 ? 'L' : 'R'}`;
      const piv = this.pivot(`wheel${n}`, carrier, [s * 2.3, WHEEL_Y - CAR_V[1], e > 0 ? 1.25 : -1.7]);
      const wb = new PartBuilder(PAL.rubber);
      wb.wheel(WHEEL_R, 0.95, { tyre: PAL.rubber });
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        wb.box([0.97, 0.2, 0.32], { at: [0, Math.cos(a) * (WHEEL_R - 0.04), Math.sin(a) * (WHEEL_R - 0.04)], rot: [-a / D2R, 0, 0], c: BLACK, bevel: 0.04 });
      }
      wb.cyl(WHEEL_R * 0.66, 0.06, { axis: 'x', at: [s * 0.49, 0, 0], c: GD, seg: 20 });
      const w = this.mesh(`tyre${n}`, wb, piv);
      this.wheel(w, WHEEL_R, 'x');
      wheels.push({ piv, s, e });
    }

    // ---------------- boom = the arm (docked axes) ----------------
    const boom = this.pivot('boom', shoulder, [0, 0, 0], [-162, 0, 0]);
    this.boom = boom;
    const ua = new PartBuilder(YEL);
    ua.cyl(1.1, 3.0, { axis: 'x', at: [0, 0, 0], c: GM, seg: 18 }); // hinge knuckle
    ua.cyl(1.2, 0.28, { axis: 'x', at: [1.55, 0, 0], c: GD, seg: 18 });
    ua.cyl(1.2, 0.28, { axis: 'x', at: [-1.55, 0, 0], c: GD, seg: 18 });
    ua.box([3.0, 4.2, 3.0], { at: [0, -2.5, 0], bevel: 0.28, taper: [1.06, 1.06] });
    for (const y of [-1.0, -4.2]) ua.box([3.2, 0.32, 3.2], { at: [0, y, 0], c: GD, bevel: 0.07 });
    ua.bolts([-1.2, -1.0, 1.62], [1.2, -1.0, 1.62], 5, { r: 0.07 });
    ua.mirrorX(() => ua.box([0.35, 3.0, 0.6], { at: [1.55, -2.6, -0.9], c: GM, bevel: 0.08 }));
    // giraffe patches on the four faces
    const patch = (b: PartBuilder, at: V3, rot: V3, r: number) => b.prism(hex(r), 0.08, { at, rot, c: BROWN, bevel: 0.02 });
    for (const [y, x, r] of [[-1.65, -0.5, 0.4], [-2.5, 0.45, 0.46], [-3.4, -0.35, 0.42]] as const) {
      patch(ua, [x * 1.3, y, 1.51], [0, 0, 0], r * 1.25);
      patch(ua, [-x * 1.3, y, -1.51], [0, 180, 0], r * 1.25);
      patch(ua, [1.51, y, -x * 1.3], [0, 90, 0], r * 1.15);
      patch(ua, [-1.51, y, x * 1.3], [0, -90, 0], r * 1.15);
    }
    ua.box([2.2, 0.8, 2.2], { at: [0, -4.7, 0], c: GM, bevel: 0.12 });
    const upper = this.mesh('upperArm', ua, boom);

    const elbow = this.pivot('elbow', boom, [0, -4.6, 0]);
    // forearm: three nested sections
    const secs: THREE.Object3D[] = [];
    const sizes = [2.7, 2.3, 1.95];
    let parent: THREE.Object3D = elbow;
    for (let i = 0; i < 3; i++) {
      const w = sizes[i];
      const b = new PartBuilder(i === 1 ? YEL_D : YEL);
      if (i === 0) {
        b.cyl(0.95, 2.8, { axis: 'x', c: GM, seg: 16 });
        b.cyl(1.05, 0.24, { axis: 'x', at: [1.3, 0, 0], c: GD, seg: 16 });
        b.cyl(1.05, 0.24, { axis: 'x', at: [-1.3, 0, 0], c: GD, seg: 16 });
      }
      b.box([w, SEC, w], { at: [0, -SEC / 2 - (i === 0 ? 0.3 : 0), 0], bevel: 0.14 });
      b.box([w + 0.18, 0.3, w + 0.18], { at: [0, -SEC - (i === 0 ? 0.3 : 0) + 0.15, 0], c: GD, bevel: 0.05 });
      if (i < 2) for (const [x, y, r] of [[-0.35, -0.8, 0.4], [0.4, -1.5, 0.36]] as const) {
        patch(b, [x, y - (i === 0 ? 0.3 : 0), w / 2 + 0.01], [0, 0, 0], r);
        patch(b, [-w / 2 - 0.01, y - (i === 0 ? 0.3 : 0), x], [0, -90, 0], r);
      }
      b.box([0.16, SEC * 0.8, 0.16], { at: [w / 2 + 0.02, -SEC / 2, w * 0.3], c: ST, bevel: 0.03 }); // slide rail
      b.box([0.16, SEC * 0.8, 0.16], { at: [-w / 2 - 0.02, -SEC / 2, -w * 0.3], c: ST, bevel: 0.03 });
      const sec = this.mesh(`fore${i + 1}`, b, parent, i === 0 ? [0, 0, 0] : [0, -STEP - (i === 1 ? 0.3 : 0), 0]);
      secs.push(sec);
      parent = sec;
    }
    const wrist = this.pivot('wrist', secs[2], [0, -SEC, 0], [72, 0, 0]);

    // giraffe head = the fist. Muzzle down (-Y), ossicones toward +Z, eyes on the sides
    const hd = new PartBuilder(YEL);
    hd.box([1.7, 1.2, 1.7], { at: [0, -0.4, 0.15], bevel: 0.2, c: GM });
    hd.box([1.9, 1.5, 1.9], { at: [0, -1.1, 0.2], bevel: 0.26 });
    hd.box([1.45, 1.1, 1.4], { at: [0, -2.2, 0.0], rot: [180, 0, 0], bevel: 0.2, taper: [0.85, 0.8] });
    hd.box([1.2, 0.35, 1.2], { at: [0, -2.85, 0.0], c: GM, bevel: 0.08 });
    hd.mirrorX(() => {
      hd.box([0.12, 0.42, 0.24], { at: [0.97, -1.15, 0.75], rot: [24, 0, 0], c: EYE, glow: 1, bevel: 0.03 });
      hd.box([0.16, 0.6, 0.18], { at: [0.99, -1.0, 0.95], rot: [24, 0, 0], c: GM, bevel: 0.03 });
      hd.cyl(0.14, 0.9, { axis: 'z', at: [0.45, -0.7, 1.45], c: YEL_D, seg: 8 });
      hd.sphere(0.2, { at: [0.45, -0.7, 1.92], c: GD, seg: 10 });
      hd.prism([[0, 0], [0.75, 0.2], [0.85, 0.75]], 0.12, { at: [0.95, -0.55, 0.9], rot: [0, 0, -20], axis: 'x', c: YEL_D });
    });
    for (const [x, y] of [[-0.4, -1.4], [0.35, -0.9]] as const) patch(hd, [x, y, 1.16], [0, 0, 0], 0.26);
    hd.box([0.25, 1.8, 0.3], { at: [0, -1.4, -0.98], c: GM, bevel: 0.05 }); // mane ridge (back)
    const head = this.mesh('head', hd, wrist);
    head.scale.set(1.35, 1, 1.35);
    this.head = head;

    // hook block: hangs 3 m below the muzzle on its cables (vehicle), reeled in under the muzzle (docked)
    const hb = new PartBuilder(BLACK);
    hb.box([1.25, 1.0, 0.8], { at: [0, -0.5, 0], bevel: 0.12, c: YEL });
    for (let i = -2; i <= 2; i++) hb.box([0.22, 1.2, 0.84], { at: [i * 0.3, -0.5, 0], rot: [0, 0, 40], c: BLACK, bevel: 0.02 });
    hb.box([1.3, 0.12, 0.86], { at: [0, -0.04, 0], c: GM, bevel: 0.03 });
    hb.box([1.3, 0.12, 0.86], { at: [0, -0.96, 0], c: GM, bevel: 0.03 });
    hb.cyl(0.32, 0.9, { axis: 'z', at: [0, -0.5, 0], c: ST, seg: 12 });
    // the hook: the claw's thumb
    hb.cyl(0.16, 0.35, { at: [0, -1.15, 0], c: ST, seg: 10 });
    hb.torus(0.42, 0.14, { at: [0, -1.75, 0.0], rot: [0, 90, 0], arc: 250, c: GD, seg: 18 });
    hb.cone(0.15, 0.4, { at: [0, -1.42, -0.42], rot: [0, 0, 0], c: GD, seg: 8 });
    const hook = this.mesh('hookBlock', hb, head, [0, -3.0, -3.0], [90, 0, 0]);
    hook.scale.setScalar(1.25);
    const cb = new PartBuilder(GM);
    cb.cyl(0.05, 1, { at: [0.25, 0.5, 0], seg: 5 });
    cb.cyl(0.05, 1, { at: [-0.25, 0.5, 0], seg: 5 });
    const cable = this.mesh('cable', cb, hook, [0, 0.0, 0]);
    cable.scale.set(1, 3.0, 1);

    // claw jaws: stowed flat against the block (vehicle), unfold around the hook (docked); setGrip closes them
    for (const e of [1, -1] as const) {
      const hinge = this.pivot(`jawHinge${e > 0 ? 'F' : 'B'}`, hook, [0, -0.95, e * 0.42], [-e * 165, 0, 0]);
      const j = new PartBuilder(GD);
      j.box([1.0, 0.5, 0.42], { at: [0, -0.2, 0], c: YEL, bevel: 0.1 });
      j.taper([[0, -0.3, 0], [0, -0.95, e * 0.25], [0, -1.45, e * 0.05], [0, -1.7, -e * 0.4]], 0.32, 0.05, { steps: 12 });
      j.taper([[0.35, -0.3, 0], [0.35, -0.85, e * 0.22], [0.35, -1.25, e * 0.02], [0.35, -1.42, -e * 0.32]], 0.2, 0.03, { steps: 10 });
      j.taper([[-0.35, -0.3, 0], [-0.35, -0.85, e * 0.22], [-0.35, -1.25, e * 0.02], [-0.35, -1.42, -e * 0.32]], 0.2, 0.03, { steps: 10 });
      j.cyl(0.18, 1.1, { axis: 'x', c: ST, seg: 10 });
      this.jaws.push(this.mesh(`jaw${e > 0 ? 'F' : 'B'}`, j, hinge));
    }

    // ---------------- pistons ----------------
    for (const s of [1, -1] as const) {
      this.piston(carrier, [s * 1.1, 1.4, 1.9], upper, [s * 1.55, -3.0, -0.9], { r: 0.26, sleeve: 2.2, rod: 2.2 }, `boomRam${s > 0 ? 'L' : 'R'}`);
    }
    this.piston(upper, [0, -4.0, 1.55], secs[0], [0, -1.4, 1.38], { r: 0.2, sleeve: 1.3, rod: 1.3 }, 'elbowRam');

    // ---------------- fold to ARM R ----------------
    const car = this.carrier;
    this.fold('armR', {
      duration: 1.6,
      cues: [
        { u: 0.02, cue: 'hydraulic', part: 'jackFL', fx: 'steam' },
        { u: 0.1, cue: 'ratchet', part: 'rigBR' },
        { u: 0.16, cue: 'slide', opts: { pitch: 0.8 }, part: 'fore2' },
        { u: 0.24, cue: 'servo', opts: { dur: 0.5, pitch: 0.8 }, part: 'boom' },
        { u: 0.42, cue: 'servo', opts: { dur: 0.4, pitch: 1.2 }, part: 'carrier' },
        { u: 0.5, cue: 'ratchet', part: 'hookBlock' },
        { u: 0.62, cue: 'slide', opts: { pitch: 1.0 }, part: 'fore2' },
        { u: 0.7, cue: 'slide', opts: { pitch: 1.2 }, part: 'fore3' },
        { u: 0.78, cue: 'clank', opts: { size: 0.5 }, part: 'jawF', fx: 'sparks' },
        { u: 0.86, cue: 'clank', opts: { size: 0.4 }, part: 'visor' },
        { u: 0.93, cue: 'clank', opts: { size: 1 }, part: 'tail', fx: 'sparks' },
      ],
    }, (f) => {
      // 1. outriggers: jacks lift the pads, then the beams swing in along the flanks (stepped)
      for (const { beam, foot, s, e } of rigs) {
        f.to(foot, 0.0, 0.1, { dp: [0, 1.25, 0] }, outCubic);
        f.to(beam, 0.08, 0.22, { r: [0, e * s * 90, 0] }, ratchet(3, outCubic));
        f.to(beam, 0.08, 0.22, { dp: [-s * 0.15, 0.1, 0] }, outQuad);
      }
      // wheels fold flat under the chassis (they become the top of the shoulder)
      for (const { piv, s, e } of wheels) {
        f.to(piv, 0.12, 0.3, { p: [s * 1.05, -1.65, e > 0 ? 1.25 : -1.5] }, inOutCubic);
        f.to(piv, 0.18, 0.36, { r: [0, 0, s * 90] }, outBack);
      }
      // 2. boom: reels its forearm in, kinks at the elbow, swings down from vertical
      f.to(secs[1], 0.12, 0.3, { p: [0, -0.4, 0] }, inOutQuad);
      f.to(secs[2], 0.14, 0.32, { p: [0, -0.1, 0] }, inOutQuad);
      f.to(boom, 0.0, 0.1, { r: [-170, 0, 0] }, inOutQuad); // anticipation: rears back
      f.to(boom, 0.2, 0.56, { r: [0, 0, 0] }, backOut(1.2));
      f.to(elbow, 0.2, 0.34, { r: [28, 0, 0] }, inOutCubic);
      f.to(elbow, 0.5, 0.64, { r: [0, 0, 0] }, backOut(2));
      // 3. carrier: lifts, yaws a quarter turn, rolls over into the shoulder block
      f.to(car, 0.22, 0.46, { p: [CAR_D[0] * 0.5, 2.6, -0.2] }, inOutCubic);
      f.to(car, 0.46, 0.74, { p: CAR_D }, outBack);
      f.to(car, 0.26, 0.48, { r: [0, -90, 0] }, inOutCubic);
      f.to(car, 0.48, 0.72, { r: [0, -90, 180] }, backOut(1.1));
      // tail straightens into the plug
      f.to(tailArm, 0.3, 0.52, { r: [-180, 0, 0] }, inOutCubic); // folds back into the hull
      f.to(tail, 0.4, 0.62, { r: [0, 0, 0] }, inOutCubic);
      f.to(tail, 0.62, 0.74, { dp: [0, 0, 0.6] }, outCubic);
      f.to(tail, 0.86, 0.94, { dp: [0, 0, 0.85] }, outBack); // the plug rams home
      // 4. head nods down into a fist; the hook reels in under the muzzle and the cables wind up
      f.to(wrist, 0.32, 0.56, { r: [0, 0, 0] }, backOut(1.6));
      f.to(hook, 0.36, 0.58, { p: [0, -2.5, 0], r: [0, 0, 0] }, ratchet(4, outCubic));
      f.to(cable, 0.36, 0.58, { s: [1, 0.12, 1] }, ratchet(4, outCubic));
      // 5. forearm telescopes out, section by section, with overshoot
      f.to(secs[1], 0.6, 0.72, { p: [0, -STEP - 0.3, 0] }, backOut(2.2));
      f.to(secs[2], 0.68, 0.8, { p: [0, -STEP + 0.85, 0] }, backOut(2.2));
      // 6. claw jaws unfold round the hook, the windscreen armour slams shut
      this.jaws.forEach((j) => f.to(j.parent!, 0.72, 0.86, { r: [0, 0, 0] }, elasticLite(0.08, 2)));
      f.to(visor, 0.78, 0.86, { p: [0, 0.9, 2.45], r: [-62, 0, 0] }, outBack);
    });
    this.finish();
    this.setGrip(this.grip);
  }

  protected onFold(_slot: SlotId, u: number): void {
    this.head.rotation.set(0, 0, 0); // drive() life only
    this.deploy = Math.min(1, Math.max(0, (u - 0.72) / 0.14));
    this.applyGrip();
    // the boom hinge rides the carrier's turntable
    const c = this.carrier;
    c.updateMatrix();
    this.boom.position.copy(this._v.copy(TURNTABLE).applyMatrix4(c.matrix));
  }

  setGrip(k: number): void {
    this.grip = Math.min(1, Math.max(0, k));
    this.applyGrip();
  }

  /** Jaw angle: the grip only acts once the jaws have unfolded (pure: depends on u and the last grip). */
  private applyGrip(): void {
    if (!this.jaws.length) return;
    const a = (50 - 62 * this.grip) * this.deploy * D2R;
    this.jaws[0].rotation.x = -a; // front jaw swings out to +Z when open
    this.jaws[1].rotation.x = a;
  }

  protected onDrive(_dt: number, speed: number, t: number): void {
    // the head looks around a little and the hook swings with the road (pure function of t; the fold resets them)
    const k = 0.04 + Math.min(1, Math.abs(speed) / 10) * 0.06;
    this.head.rotation.y = noise1(t * 0.5, 11) * 0.25;
    this.head.rotation.z = noise1(t * 0.8, 5) * k;
  }
}

export default { id: 'gantry', create: () => new Gantry() } satisfies MachineDef;
