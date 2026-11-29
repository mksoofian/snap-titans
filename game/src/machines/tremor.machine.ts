/**
 * Tremor: rhino bulldozer, coral red. Folds into the LEGS slot (reference machine for the kit; copy its patterns).
 *
 * Idea of the fold: each leg is one chain hip -> thigh (rear hull half) -> knee -> shin (tread pod) -> ankle -> foot
 * (blade half). In vehicle mode the chain lies on its back (hip rotated -90 about X): the hull half on top, its tread
 * pod tucked under it, the blade half out in front. The fold lifts the hull halves off the pods and splits them
 * apart, slides the front hull back over the rear hull (it becomes the upper thigh armour), runs the pods forward out
 * from under the hull, raises them into line and telescopes them up into the thigh, then stands each leg up on its
 * hip while the ankle counter-rotates so the blade stays upright. The pelvis (carrying the rhino head) rises through
 * the split; the head swings down under it as the crotch plate. The horn rides round to the right knee, the
 * exhausts ratchet down, the legs land, settle onto the shins and lock.
 *
 * Frames: every leg part is authored in DOCKED axes in its parent's frame (+Y up, +Z the Titan's front, `o(x)` puts
 * x on the leg's outer side). The vehicle pose comes from the joint rotations, so geometry is written once.
 */
import { PAL, type MachineDef } from '../core/types';
import { PartBuilder, TreadLoop } from '../gfx/build';
import { backInOut, backOut, elasticLite, inOutCubic, outBack, outCubic, outQuad, ratchet } from '../core/ease';
import { noise1 } from '../core/rng';
import { BaseRig } from './rig';
import { getModel, type GlowBox } from './models';
import type { ModelMaterial } from '../gfx/modelMaterial';
import * as THREE from 'three';

const RED = PAL.paint.tremor, RED_D = PAL.paintDark.tremor, GM = PAL.gunmetal, ST = PAL.steel, GD = PAL.gold;
const EYE = PAL.glow.tremor;

// tread pod numbers (shin frame): loop along Y, centre at y = -2.5
const T_R = 1.3, T_LEN = 6.1, T_W = 1.8, T_Y = -2.5;
// where things sit in vehicle mode (world) and docked (slot space)
const HIP_V = { x: 1.5, y: 4.4, z: -6.6 };
const HIP_D = { x: 3.6, y: 13, z: 0 };

// ---------------- real model (public/assets/machines/tremor/tremor.glb, see docs/real-models.md) ----------------
/**
 * Model group -> rig part it rides on. Group geometry is in root space at the vehicle pose. The under-hull is cut at
 * the front/rear hull seam (mapping_game.json): the rear belly (chassis) rides the thigh and clamps flush onto its
 * back, the front belly (the block under the neck) rides the front hull section and retracts into it.
 */
const MODEL_ATTACH: Record<string, string> = {
  head: 'head', horn: 'horn', guardL: 'guardL', guardR: 'guardR', thighL: 'thighL', thighR: 'thighR',
  chassisL: 'thighL', chassisR: 'thighR', bellyL: 'guardL', bellyR: 'guardR', stackL: 'stackL', stackR: 'stackR', shinL: 'shinL', shinR: 'shinR',
  trackL: 'shinL', trackR: 'shinR', footL: 'footL', footR: 'footR',
};
/** Code-built parts the model has no counterpart for (or replaces with a static belt): hidden, kept as anchors. */
const MODEL_HIDE = ['treadL', 'treadR', 'sprocketAL', 'sprocketBL', 'sprocketAR', 'sprocketBR', 'flapL', 'flapR'];
/** Model groups that are track belt: their links scroll with travel in drive (ModelMaterial) and stay out of the seam glow. */
const MODEL_BELT = ['trackL', 'trackR'];
/** Root-space boxes (vehicle pose) whose gold texels glow with setGlow: eyes and the docking sockets. */
const MODEL_GLOW: GlowBox[] = [
  { groups: ['head'], min: [-3, 4.5, 3.6], max: [3, 6.0, 5.8] }, // the slit eyes on the sides of the head
  ...[1, -1].flatMap((s): GlowBox[] => {
    const xs = (a: number, b: number): [number, number] => (s > 0 ? [a, b] : [-b, -a]);
    const box = (groups: string[], x: [number, number], y: [number, number], z: [number, number]): GlowBox =>
      ({ groups, min: [xs(...x)[0], y[0], z[0]], max: [xs(...x)[1], y[1], z[1]] });
    const L = s > 0 ? 'L' : 'R';
    return [
      box([`thigh${L}`], [3.1, 4.4], [4.4, 6.3], [-6.3, -4.3]), // hull socket rings
      box([`guard${L}`], [3.1, 4.4], [4.4, 6.3], [-1.0, 0.9]),
      box([`shin${L}`], [4.3, 6.0], [0.9, 2.9], [-6.0, -3.9]), // tread pod socket rings
      box([`shin${L}`], [4.3, 6.0], [0.9, 2.9], [-0.6, 1.5]),
    ];
  }),
];
const EMPTY_GEO = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3));
const HIDDEN_MAT = new THREE.MeshBasicMaterial({ visible: false });

class Tremor extends BaseRig {
  private stacks: THREE.Object3D[] = [];
  private modelMat: ModelMaterial | null = null;

  constructor() {
    super('tremor', ['legs']);

    // ---------------- pelvis + head (centre) ----------------
    const pelvisG = this.pivot('pelvis', this.root, [0, 1.2, -2.0]);
    const pv = new PartBuilder(RED_D);
    pv.box([3.7, 2.2, 4.4], { c: RED_D, bevel: 0.2 });
    pv.box([3.3, 1.6, 0.5], { at: [0, -0.1, 2.25], c: RED, bevel: 0.15 });
    pv.vent(2.0, 0.7, { at: [0, -0.1, 2.5] });
    pv.box([3.9, 0.3, 4.0], { at: [0, 0.95, 0], c: GD, bevel: 0.08 });
    pv.socket(1.25, { at: [0, 1.15, 0], rot: [-90, 0, 0] });
    pv.mirrorX(() => {
      pv.cyl(0.62, 0.22, { axis: 'x', at: [1.74, 0.1, 0], c: ST });
      pv.cyl(0.75, 0.12, { axis: 'x', at: [1.6, 0.1, 0], c: GD });
      pv.box([0.4, 1.8, 3.0], { at: [1.7, -0.2, -0.6], c: RED, bevel: 0.1 });
    });
    this.mesh('pelvisBlock', pv, pelvisG);

    const hd = new PartBuilder(RED);
    hd.box([3.0, 2.2, 3.0], { at: [0, 0.3, -0.3], bevel: 0.28, taper: [0.82, 0.86] });
    hd.box([2.3, 1.7, 1.9], { at: [0, -0.35, 1.45], bevel: 0.24, taper: [0.86, 0.7], shiftZ: -0.15 });
    hd.box([3.25, 0.55, 1.4], { at: [0, 1.0, 0.75], rot: [-14, 0, 0], c: RED_D, bevel: 0.16 });
    hd.box([2.5, 0.28, 0.35], { at: [0, 0.35, 2.35], c: GD, bevel: 0.06 });
    hd.mirrorX((s) => {
      hd.box([0.95, 0.24, 0.25], { at: [0.82, 0.62, 1.45], rot: [0, 0, -12 * s], c: EYE, glow: 1, bevel: 0.05 });
      hd.box([0.7, 1.4, 1.9], { at: [1.12, -0.25, 0.6], rot: [0, 6, 0], bevel: 0.18, taper: [0.8, 0.9] });
      hd.prism([[0, 0], [0.9, 0], [0.25, 1.15]], 0.3, { at: [1.0, 1.45, -1.25], rot: [0, -25, -15], axis: 'z' });
      hd.prism([[0.15, 0.12], [0.62, 0.12], [0.28, 0.75]], 0.12, { at: [1.0, 1.45, -1.08], rot: [0, -25, -15], c: GM, axis: 'z' });
      hd.bolts([0.55, 1.05, 1.42], [1.3, 0.92, 1.25], 3, { r: 0.06 });
    });
    hd.box([2.0, 0.65, 1.3], { at: [0, -1.25, 1.35], c: GM, bevel: 0.12 });
    hd.vent(1.5, 0.45, { at: [0, -1.2, 2.02], n: 3 });
    hd.taper([[0, 1.25, 0.95], [0, 1.85, 1.25], [0, 2.4, 1.1], [0, 2.7, 0.75]], 0.36, 0, { c: GD });
    const head = this.mesh('head', hd, pelvisG, [0, 3.3, 6.2]);
    head.scale.setScalar(1.15);

    // ---------------- legs ----------------
    const L = this.leg('L', 1);
    const R = this.leg('R', -1);

    // the horn rides on the right front hull and slides round to the right knee
    const hn = new PartBuilder(GD);
    hn.taper([[0, 0, 0], [0, 1.2, 0.42], [0, 2.4, 0.38], [0, 3.4, -0.12], [0, 4.1, -0.85]], 0.86, 0.03, { steps: 22, radial: 12 });
    hn.cyl(0.88, 0.45, { at: [0, 0.05, 0], c: GM, seg: 14 });
    hn.cyl(0.95, 0.14, { at: [0, 0.3, 0], c: RED_D, seg: 14 });
    hn.frame([0, 0.29, 0], [-90, 0, 0], () => hn.bolts([0, 0, 0], [0, 0, 0], 1, { r: 0.07, ring: 8, ringR: 0.78 }));
    const horn = this.mesh('horn', hn, R.guard, [1.5, -12.55, 0.45], [115, 0, 0]);

    const model = this.useModel();
    if (model) {
      // the model's snout is open under the big horn (Tripo cut the horn out of it): once the horn slides off, a
      // horn socket at the back of the opening keeps the head from reading as a see-through shell. Not drawn at
      // u = 0 (see the span below). Head-local (the head is scaled 1.15): root (0, 4.2, 5.7) at the vehicle pose.
      const k = 1 / 1.15, sp = new PartBuilder(GM);
      sp.box([1.45 * k, 1.6 * k, 0.25 * k], { bevel: 0.05 });
      sp.socket(0.5 * k, { at: [0, 0, 0.14 * k] });
      this.mesh('snoutSocket', sp, head, [0, -0.3 * k, 1.5 * k]);
    }
    const snout = this.parts.snoutSocket;

    // carriers that only show while folding (hidden at u = 0, so the vehicle is exactly the model): a telescoping
    // strut per leg from the front of the rear hull down to the top of its tread pod (it holds the pod while the hull
    // is lifted clear and the pod runs forward under it), and two neck rams from the pelvis block to the back of the
    // head (the head never travels unsupported). Lengths: strut 3.1 .. 8.6 m, neck 2.5 .. 5.2 m.
    const struts = [L, R].map((g, i) => {
      const s = i === 0 ? 1 : -1;
      return this.piston(g.hip, [s * 1.2, -5.3, 2.0], g.knee, [s * 0.2, -1.0, 2.7],
        { r: 0.38, sleeve: 4.6, rod: 4.2 }, `podStrut${i === 0 ? 'L' : 'R'}`);
    });
    const necks = [1, -1].map((s) => this.piston(pelvisG, [s * 0.7, 0.2, 2.0], head, [s * 0.6, -0.4, -1.2],
      { r: 0.3, sleeve: 2.7, rod: 2.6 }, `neckRam${s > 0 ? 'L' : 'R'}`));

    // the blade rams start on the tread pod (the shin), not the knee: the model pod rides 0.6 m up its knee (see the
    // fold), and the block-out pod's steel mount box went with its mesh, so each inner ram gets its own mount block
    const mounts: THREE.Object3D[] = [];
    if (model) {
      for (const [g, s] of [[L, 1], [R, -1]] as const) {
        const side = s > 0 ? 'L' : 'R', shin = this.parts[`shin${side}`];
        const mb = new PartBuilder(GM);
        mb.box([0.55, 1.5, 1.2], { bevel: 0.1 });
        mb.box([0.6, 0.25, 1.25], { at: [0, 0.55, 0], c: ST, bevel: 0.06 });
        mb.cyl(0.3, 0.7, { axis: 'x', at: [-s * 0.05, 0, 0], c: ST, seg: 12 });
        mounts.push(this.mesh(`ramMount${side}`, mb, shin, [s * -0.95, -3.6, 0.9]));
        g.ramIn.connect(shin, [s * -1.15, -3.6, 0.9], g.foot, [s * -1.0, 0.5, -0.65]);
        g.ramOut.connect(shin, [s * 1.45, -4.6, 0.2], g.foot, [s * 1.0, 0.5, -0.65]);
      }
    }

    // ---------------- fold to LEGS ----------------
    // Order (each move clears the parts it passes): 1 lift the hull halves off the tread pods, 2 split them apart
    // over the pods, 3 the front hull slides back over the rear hull while the pods run forward out from under it,
    // 4 the pods rise into line with the hull, 5 telescope up into the front hull, 6 each leg stands up on its hip,
    // 7 closures (exhausts, horn, belly plates), 8 land, settle onto the shins and lock. The vehicle is airborne
    // for most of this (the vault in sequence.ts), so the hips may ride high before the landing.
    const LIFT = 5.0; // hull halves rise this far so their bellies clear the pod tops (pod top y 4.96 / 5.26)
    const lift = backInOut(0.45); // a small squat onto the pods, then up: hip, knee and pelvis share it exactly
    this.fold('legs', {
      duration: 1.6,
      cues: [
        { u: 0.04, cue: 'servo', opts: { dur: 0.3, pitch: 1.1 }, part: 'hipR' },
        { u: 0.18, cue: 'hydraulic', part: 'pelvis', fx: 'steam' },
        { u: 0.27, cue: 'slide', part: 'guardL' },
        { u: 0.3, cue: 'servo', opts: { dur: 0.25, pitch: 0.9 }, part: 'kneeR' },
        { u: 0.4, cue: 'ratchet', part: 'kneeR' },
        { u: 0.5, cue: 'slide', part: 'kneeL' },
        { u: 0.56, cue: 'servo', opts: { dur: 0.5, pitch: 0.8 }, part: 'hipL' },
        { u: 0.66, cue: 'ratchet', part: 'stackL' },
        { u: 0.7, cue: 'slide', part: 'horn' },
        { u: 0.8, cue: 'clank', opts: { size: 0.5 }, part: 'kneeR', fx: 'sparks' },
        { u: 0.84, cue: 'clank', opts: { size: 0.4 }, part: 'horn', fx: 'sparks' },
        { u: 0.93, cue: 'clank', opts: { size: 1 }, part: 'pelvis', fx: 'sparks' },
      ],
    }, (f) => {
      for (const [g, s] of [[L, 1], [R, -1]] as const) {
        const o = (x: number) => x * s;
        // 1. lift: the hull halves rise off the pods; the knee drops by the same amount, so the pods stay put
        f.to(g.hip, 0.05, 0.18, { p: [s * HIP_V.x, HIP_V.y + LIFT, HIP_V.z] }, lift);
        f.to(g.knee, 0.05, 0.18, { p: [o(1.9), -2.6, -2.78 - LIFT] }, lift);
        // 2. split: the halves slide apart over the pods (the knee holds the pods in place)
        f.to(g.hip, 0.18, 0.3, { p: [s * HIP_D.x, HIP_V.y + LIFT, HIP_V.z] }, inOutCubic);
        f.to(g.knee, 0.18, 0.3, { p: [o(1.9 + HIP_V.x - HIP_D.x), -2.6, -2.78 - LIFT] }, inOutCubic);
        // 3. the front hull slides back over the rear hull; the pods run forward out from under the hull
        f.to(g.guard, 0.27, 0.39, { dp: [0, 6.5, 0.05] }, outCubic);
        f.to(g.knee, 0.3, 0.4, { p: [0, -9.2, -2.78 - LIFT] }, outCubic);
        // 4. the pods rise into line with the hull, in front of the front hull
        f.to(g.knee, 0.4, 0.5, { p: [0, -9.2, 0.2] }, ratchet(3, outCubic));
        // 5. telescope: the pods slide up into the front hull
        f.to(g.knee, 0.5, 0.6, { p: [0, -5.6, 0.2] }, backOut(1.2));
        // 6. stand up: the hip rises and comes forward, then swings vertical; the ankle keeps the blade upright
        f.to(g.hip, 0.5, 0.64, { p: [s * HIP_D.x, HIP_D.y + 0.6, HIP_D.z] }, outCubic);
        f.to(g.hip, 0.53, 0.82, { r: [0, 0, 0] }, backOut(1.1));
        f.to(g.ankle, 0.53, 0.82, { r: [0, 0, 0] }, backOut(1.1));
        f.to(g.foot, 0.5, 0.7, { p: [o(-0.6), 0.54, 2.4] }, inOutCubic);
        // 7. closures: exhausts ratchet down into the hull, side armour pops out and slams (block-out only)
        f.to(g.stack, 0.66, 0.78, { dp: [0, 0, -2.3] }, ratchet(4, outCubic));
        f.to(g.flap, 0.62, 0.7, { dp: [s * 0.55, 0, 0] }, outCubic);
        f.to(g.flap, 0.72, 0.86, { dp: [0, 0.3, 0] }, elasticLite(0.1, 2));
        // the blade (toe guard) tips down to bite the ground, then stands
        f.to(g.foot, 0.74, 0.8, { r: [12, 0, 0] }, outCubic);
        f.to(g.foot, 0.8, 0.87, { r: [0, 0, 0] }, backOut(2.2));
        // 8. land, then settle: the hull sinks onto the shins (the knee rises as much, so the feet stay planted)
        f.to(g.hip, 0.8, 0.88, { p: [s * HIP_D.x, HIP_D.y, HIP_D.z] }, outQuad);
        f.to(g.hip, 0.88, 0.93, { p: [s * HIP_D.x, HIP_D.y - 0.25, HIP_D.z] }, outCubic);
        f.to(g.knee, 0.88, 0.93, { p: [0, -5.35, 0.2] }, outCubic);
        f.to(g.hip, 0.93, 0.98, { p: [s * HIP_D.x, HIP_D.y, HIP_D.z] }, outBack);
        f.to(g.knee, 0.93, 0.98, { p: [0, -5.6, 0.2] }, outBack);
        if (model) {
          const side = s > 0 ? 'L' : 'R';
          // the tread pod sits 0.6 m higher on its knee than the block-out pod, so the belt clears the ground
          f.to(this.parts[`shin${side}`], 0.5, 0.6, { dp: [0, 0.6, 0] }, backOut(1.2));
          // the front belly retracts into the front hull before it slides; the rear belly clamps up onto the hull
          const belly = model[`belly${side}`], chassis = model[`chassis${side}`];
          if (belly) f.to(belly, 0.24, 0.3, { dp: [0, 0, 3.2] }, inOutCubic);
          if (chassis) f.to(chassis, 0.31, 0.38, { dp: [0, 0, 2.4] }, outBack);
        }
      }
      // pelvis: rides up with the hull halves (it sits inside the bellies), rises through the split, settles
      f.to(pelvisG, 0.05, 0.18, { p: [0, 1.2 + LIFT, -2.0] }, lift);
      f.to(pelvisG, 0.3, 0.48, { p: [0, 13.55, 0] }, outQuad);
      f.to(pelvisG, 0.8, 0.88, { p: [0, 12.95, 0] }, outQuad);
      f.to(pelvisG, 0.88, 0.93, { p: [0, 12.7, 0] }, outCubic);
      f.to(pelvisG, 0.93, 0.98, { p: [0, 12.86, 0] }, outBack);
      // head: forward off the hull front, up over the pelvis, then down in front of the standing thighs and in
      // under the pelvis as the crotch plate
      // (the two neck rams carry it the whole way). It docks a little smaller and further forward than it rides, so
      // its cheeks clear the inner faces of the thighs
      f.to(head, 0.14, 0.28, { p: [0, 3.5, 7.8], r: [-12, 0, 0] }, inOutCubic);
      f.to(head, 0.3, 0.46, { p: [0, 2.6, 5.0], r: [-32, 0, 0] }, inOutCubic);
      f.to(head, 0.64, 0.78, { p: [0, -2.0, 6.4], r: [10, 0, 0] }, inOutCubic);
      f.to(head, 0.78, 0.88, { p: [0, -3.2, 2.3], r: [6, 0, 0], s: 1.05 }, backOut(1.4));
      // the horn slides up the snout and over the brow (hugging the head, about 0.2 m clear of it) onto the right
      // front hull before the head moves, rides the hull back, and goes round onto the right knee
      f.to(horn, 0.0, 0.04, { p: [1.35, -11.95, 3.05] }, inOutCubic);
      f.to(horn, 0.04, 0.08, { p: [1.15, -11.15, 3.7] }, inOutCubic);
      // the snout socket only shows once the horn has started to lift (u = 0 stays exactly the model)
      if (snout) f.span(0, 0.02, (_k, u) => { snout.visible = u > 0.004; });
      // carriers: struts while the pods are apart from the hull, neck rams until the head docks, mounts after u = 0
      f.span(0, 1, (_k, u) => {
        for (const p of struts) p.visible = u > 0.06 && u < 0.52;
        for (const p of necks) p.visible = u > 0.004 && u < 0.87;
        for (const m of mounts) m.visible = u > 0.004;
      });
      f.to(horn, 0.08, 0.14, { p: [1.0, -9.6, 3.6] }, inOutCubic);
      f.to(horn, 0.27, 0.39, { p: [-0.45, -9.0, 3.6] }, inOutCubic);
      f.to(horn, 0.7, 0.84, { p: [-0.45, -12.1, 2.7], r: [24, 0, 0] }, outBack);
    });
    this.finish();
  }

  /** One leg. s = +1 for L (the Titan's left, +X), -1 for R. */
  private leg(side: 'L' | 'R', s: 1 | -1) {
    const o = (x: number) => x * s; // x toward the leg's outer side
    const n = (k: string) => `${k}${side}`;

    // hip: vehicle pose = lying on its back at the rear of the hull half
    const hip = this.pivot(n('hip'), this.root, [s * HIP_V.x, HIP_V.y, HIP_V.z], [-90, 0, 0]);

    // thigh = rear hull half. y -6.0..0.6 (vehicle: rear 6.6 m of the hull), z = vehicle height around the hip
    const t = new PartBuilder(RED);
    t.box([3.0, 6.6, 4.2], { at: [0, -2.7, -0.3], c: RED_D, bevel: 0.25 });
    t.box([2.85, 5.5, 0.8], { at: [o(0.05), -2.95, 2.05], bevel: 0.38 });
    t.box([1.9, 2.6, 0.4], { at: [o(-0.3), -3.6, 2.82], c: RED_D, bevel: 0.12 });
    t.vent(1.4, 1.5, { at: [o(-0.3), -3.6, 3.0], n: 5 });
    t.box([0.22, 5.4, 0.26], { at: [o(1.42), -2.95, 2.45], c: GD, bevel: 0.06 });
    t.box([2.9, 0.3, 0.9], { at: [0, 0.45, 2.0], c: GD, bevel: 0.08 });
    t.plate([2.6, 3.2, 0.25], { at: [0, 0.68, -0.4], rot: [-90, 0, 0], c: GM });
    t.mirrorX(() => t.box([0.5, 0.18, 0.5], { at: [0.75, 0.82, 1.1], c: EYE, glow: 1, bevel: 0.05 }));
    t.box([0.3, 6.2, 3.4], { at: [o(-1.45), -2.8, -0.2], c: GM, bevel: 0.05 });
    t.bolts([o(-1.62), -0.2, 1.2], [o(-1.62), -5.4, 1.2], 5, { dir: 'x', c: ST });
    t.cyl(0.7, 0.4, { axis: 'x', at: [o(-1.65), 0, 0], c: ST });
    t.cyl(0.85, 0.15, { axis: 'x', at: [o(-1.5), 0, 0], c: GD });
    t.box([2.6, 1.2, 1.4], { at: [0, -5.2, -2.1], c: GM, bevel: 0.15 });
    t.socket(0.72, { at: [o(1.5), -4.5, 0.3], rot: [0, 90 * s, 0] });
    t.box([2.5, 4.4, 0.35], { at: [o(0.1), -2.4, 2.62], bevel: 0.14, taper: [0.9, 1] });
    t.cyl(0.62, 0.3, { axis: 'z', at: [o(0.9), -0.9, 2.5], c: ST, seg: 14 }); // collar the stack sinks through
    const thigh = this.mesh(n('thigh'), t, hip);

    // outer side armour (sockets, the star on the right side)
    const fl = new PartBuilder(RED);
    fl.plate([4.0, 3.2, 0.35], { at: [0, -1.75, 0.0], inset: 0.3 });
    fl.box([4.2, 0.3, 0.45], { at: [0, -0.15, 0], c: GD, bevel: 0.08 });
    const fz = (z: number) => -s * z; // flap-local x for a docked z (the flap is turned to face outward)
    fl.socket(0.72, { at: [fz(0.3), -1.15, 0.32] });
    if (side === 'R') fl.star(0.55, 0.2, { at: [fz(0.3), -2.55, 0.32] });
    else fl.vent(1.0, 0.6, { at: [fz(0.3), -2.55, 0.3], n: 2 });
    fl.box([4.1, 0.25, 0.4], { at: [0, -3.3, 0.05], c: GD, bevel: 0.07 });
    fl.bolts([fz(-1.6), -0.6, 0.25], [fz(-1.6), -2.9, 0.25], 3);
    const flap = this.mesh(n('flap'), fl, thigh, [o(1.62), 0, 0], [0, 90 * s, 0]);

    // exhaust stack standing on the rear deck (vehicle top) -> ratchets down into the hull (it fits inside the thigh)
    const st = new PartBuilder(GM);
    st.cyl(0.46, 2.3, { at: [0, 1.15, 0], seg: 14 });
    for (let i = 0; i < 4; i++) st.cyl(0.52, 0.12, { at: [0, 0.6 + i * 0.32, 0], c: ST, seg: 14 });
    st.cyl(0.5, 0.5, { at: [0, 2.45, 0.05], r2: 0.42, c: GD, seg: 14, rot: [-14, 0, 0] });
    st.cyl(0.36, 0.06, { at: [0, 2.72, 0.12], c: PAL.rubber, seg: 12, rot: [-14, 0, 0] });
    const stack = this.mesh(n('stack'), st, thigh, [o(0.9), -0.9, 2.55], [90, 0, 0]);
    this.stacks.push(stack);

    // front hull half = knee armour. vehicle: y -6.0..-9.4 in front of the thigh; docked: slides up 3 m over it
    const g = new PartBuilder(RED);
    g.box([3.2, 3.4, 5.5], { at: [o(0.15), -7.7, 0.15], bevel: 0.3 });
    g.box([2.9, 2.6, 0.5], { at: [o(0.15), -7.9, 3.0], c: RED_D, bevel: 0.15, taper: [1, 0.8] });
    g.box([3.3, 0.35, 0.4], { at: [o(0.15), -6.15, 2.85], c: GD, bevel: 0.08 });
    g.box([3.3, 0.35, 0.4], { at: [o(0.15), -9.25, 2.85], c: GD, bevel: 0.08 });
    g.box([0.4, 2.6, 4.6], { at: [o(1.75), -7.7, 0.2], c: RED_D, bevel: 0.12 });
    g.socket(0.85, { at: [o(1.98), -7.7, 0.3], rot: [0, 90 * s, 0] });
    g.vent(2.2, 1.0, { at: [o(0.15), -9.45, 0.4], rot: [90, 0, 0], n: 4 });
    g.bolts([o(-1.0), -6.4, 3.3], [o(1.2), -6.4, 3.3], 4);
    const guard = this.mesh(n('guard'), g, hip);

    // knee joint: vehicle = pod tucked under the hull, outboard; docked = straight below the thigh
    const knee = this.pivot(n('knee'), hip, [o(1.9), -2.6, -2.78]);

    // shin = tread pod. Loop along Y, top run (z+) faces the Titan's front when docked
    const sh = new PartBuilder(GM);
    sh.box([0.22, 7.4, 2.0], { at: [o(-0.98), T_Y, 0], bevel: 0.06 });
    sh.box([0.22, 7.4, 2.0], { at: [o(0.98), T_Y, 0], bevel: 0.06 });
    sh.box([1.6, 6.0, 1.2], { at: [0, T_Y, 0], c: GM, bevel: 0.1 });
    for (let i = 0; i < 4; i++) sh.wheel(0.5, 1.5, { at: [0, T_Y - 2.1 + i * 1.4, -0.72], hub: ST });
    // outer skirt armour with two sockets, gold trim along the vehicle-top edge
    sh.plate([2.5, 8.2, 0.3], { at: [o(1.25), T_Y, 0.75], rot: [0, 90 * s, 0], inset: 0.3, c: RED });
    sh.box([0.4, 8.0, 0.3], { at: [o(1.3), T_Y, 2.0], c: GD, bevel: 0.08 });
    sh.socket(0.68, { at: [o(1.42), T_Y + 2.0, 0.75], rot: [0, 90 * s, 0] });
    sh.socket(0.68, { at: [o(1.42), T_Y - 2.0, 0.75], rot: [0, 90 * s, 0] });
    sh.box([0.5, 1.4, 2.2], { at: [o(1.3), T_Y + 4.0, 0.6], bevel: 0.12, c: RED_D });
    sh.box([0.5, 1.4, 2.2], { at: [o(1.3), T_Y - 4.0, 0.6], bevel: 0.12, c: RED_D });
    sh.bolts([o(1.42), T_Y + 3.0, -0.35], [o(1.42), T_Y - 3.0, -0.35], 6, { dir: 'x' });
    sh.box([0.35, 1.0, 1.0], { at: [o(-1.15), -4.2, 0.9], c: ST, bevel: 0.1 });
    this.mesh(n('shin'), sh, knee);
    this.tread(new TreadLoop(this.mat, T_LEN, T_R, T_W, { at: [0, T_Y, 0], rot: [90, 0, 0], pitch: 0.55 }), knee, n('tread'));
    for (const [k, y] of [['A', T_Y + T_LEN / 2], ['B', T_Y - T_LEN / 2]] as const) {
      const sp = new PartBuilder(GM);
      sp.cyl(1.18, 1.45, { axis: 'x', seg: 12 });
      sp.cyl(0.8, 1.6, { axis: 'x', c: GD, seg: 12 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        sp.box([1.62, 0.32, 0.32], { at: [0, Math.cos(a) * 0.5, Math.sin(a) * 0.5], c: ST, bevel: 0.05 });
      }
      const spr = this.mesh(n(`sprocket${k}`), sp, knee, [0, y, 0]);
      this.wheel(spr, T_R, 'x');
    }

    // ankle + foot (blade half). Vehicle: ankle rotated +90 so the blade stands upright in front of the pod
    const ankle = this.pivot(n('ankle'), knee, [0, -6.6, 0.4], [90, 0, 0]);
    const b = new PartBuilder(ST);
    b.prism([[0.55, -1.3], [0.18, -0.85], [0.02, -0.25], [0.02, 0.35], [0.16, 0.9], [0.5, 1.3], [-0.12, 1.3], [-0.4, 0.6], [-0.42, -0.6], [-0.18, -1.3]], 4.4, { axis: 'x', bevel: 0.08 });
    b.box([4.5, 0.32, 0.62], { at: [0, -1.18, 0.32], c: GD, bevel: 0.08 });
    b.bolts([-1.9, -1.18, 0.65], [1.9, -1.18, 0.65], 7, { r: 0.07 });
    for (const x of [-1.3, 0, 1.3]) b.box([0.2, 1.9, 0.22], { at: [x, 0.05, 0.08], c: PAL.steelLight, bevel: 0.05 });
    b.box([4.4, 0.3, 0.55], { at: [0, 1.22, -0.05], c: GM, bevel: 0.08 });
    b.prism([[-0.5, -1.3], [0.7, -1.3], [0.55, 1.35], [-0.5, 1.35]], 0.3, { at: [o(2.25), 0, 0], axis: 'x', c: GM });
    b.mirrorX(() => b.box([0.5, 0.9, 0.9], { at: [1.0, 0.5, -0.6], c: GM, bevel: 0.1 }));
    const foot = this.mesh(n('foot'), b, ankle, [o(-1.2), -0.7, 3.7]);

    // pistons: two blade arms per half (pod sides -> blade back), like a real dozer's lift rams
    const ramIn = this.piston(knee, [o(-1.15), -3.6, 0.9], foot, [o(-1.0), 0.5, -0.65], { r: 0.26, sleeve: 3.4, rod: 3.4 }, n('bladeRam'));
    const ramOut = this.piston(knee, [o(1.45), -4.6, 0.2], foot, [o(1.0), 0.5, -0.65], { r: 0.26, sleeve: 3.0, rod: 3.0 }, n('bladeRamOut'));

    return { hip, thigh, flap, stack, guard, knee, ankle, foot, ramIn, ramOut };
  }

  /**
   * Swap the code-built meshes for the real model when it is loaded (still at the vehicle pose, before the fold is
   * declared). Each group goes under its rig part with the inverse of that part's root-space matrix, so at u = 0 it
   * sits exactly as authored and then rides the part through the fold. The replaced block-out meshes keep their
   * place in the hierarchy (names, pivots, worldPos, cues) but draw nothing.
   */
  private useModel(): Record<string, THREE.Mesh> | null {
    const model = getModel('tremor', this.mat.cel, { glow: MODEL_GLOW, belt: MODEL_BELT });
    if (!model) return null;
    this.modelMat = model.material;
    this.root.updateMatrixWorld(true);
    const invRoot = this.root.matrixWorld.clone().invert();
    const rel = new THREE.Matrix4();
    const replaced = new Set<string>();
    for (const [group, part] of Object.entries(MODEL_ATTACH)) {
      const mesh = model.meshes[group], node = this.parts[part];
      if (!mesh || !node) continue;
      rel.multiplyMatrices(invRoot, node.matrixWorld).invert();
      rel.decompose(mesh.position, mesh.quaternion, mesh.scale);
      node.add(mesh);
      replaced.add(part);
    }
    for (const part of replaced) {
      const m = this.parts[part] as THREE.Mesh;
      if (m.isMesh) { m.geometry = EMPTY_GEO; m.material = HIDDEN_MAT; }
    }
    for (const part of MODEL_HIDE) if (this.parts[part]) this.parts[part].visible = false;
    // the hidden tread loops and sprockets no longer need driving: the model's belt scrolls in its material instead
    this.treads.length = 0;
    this.wheels = this.wheels.filter((w) => !MODEL_HIDE.includes(w.obj.name));
    this.root.updateMatrixWorld(true);
    return model.meshes;
  }

  protected onDrive(_dt: number, speed: number, t: number): void {
    // exhaust stacks shudder with the engine (pure function of t; the fold resets them)
    const k = 0.015 + Math.min(1, Math.abs(speed) / 10) * 0.02;
    this.stacks.forEach((s, i) => { s.rotation.z = noise1(t * 22, i + 1) * k; });
    // the model's track belts scroll with the distance travelled (rule 9: treads turn with speed)
    if (this.modelMat) this.modelMat.travel.value = this.travelled;
  }
}

export default { id: 'tremor', create: () => new Tremor() } satisfies MachineDef;
