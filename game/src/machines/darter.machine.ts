/**
 * Darter: dragonfly helicopter, mint green. Folds into the CREST slot (the Titan's helmet and wings).
 *
 * Vehicle: a chunky armoured fuselage hovering 9 m up on its rotor of four dragonfly wings. The cockpit has a gabled
 * glass canopy (two halves, each with a glowing eye slit) and a sharp beak, the rear block carries four gold ports
 * and the star, stub wings carry ducted fans, a segmented tail boom ends in a ringed tail fan, skids underneath.
 *
 * Fold (all in the air, then it drops onto the neck):
 *   rotor brakes and ratchets into an X -> skids swing out and up -> the rear block slides back and down -> the mast
 *   tilts back so the rotor disc stands up behind the head -> the cockpit pitches nose-down 90 degrees, so the canopy
 *   faces the front and the beak becomes the mask point -> the tail boom swings up and telescopes into the crest, its
 *   fan turns to face front -> stub wings fold forward as ear pods -> the wings fan out and sweep back as a cape of
 *   blades -> the canopy halves pop, rotate flat and seat as the visor -> the neck plug extends -> the whole thing drops
 *   9 m onto the neck and settles. setGlow ignites the visor: a light bar that grows out from the centre.
 *
 * Frames: lift (hover height, drops to 0) -> neck (the crest joint, identity) -> every part. The head is authored in
 * DOCKED axes (+Z the Titan's front) and pitched -90 about X in vehicle mode; the rest is authored in vehicle axes.
 */
import * as THREE from 'three';
import { PAL, VEHICLE_SIZE, type MachineDef } from '../core/types';
import { PartBuilder, type V2, type V3 } from '../gfx/build';
import { backOut, elasticLite, inCubic, inOutCubic, inOutQuad, linear, outBack, outCubic, outQuad, ratchet, sstep } from '../core/ease';
import { noise1 } from '../core/rng';
import { BaseRig } from './rig';

const MINT = PAL.paint.darter, MINT_D = PAL.paintDark.darter, GM = PAL.gunmetal, ST = PAL.steel, GD = PAL.gold;
const EYE = PAL.glow.darter, GLASS = PAL.glass;
const WING = 0x8fe6d2, VEIN = 0x2c6a5c;
const HOVER = VEHICLE_SIZE.darter.hover;
const TAU = Math.PI * 2;

// block (rear fuselage): vehicle centre / docked centre, in the neck frame
const BLOCK_V: V3 = [0, 2.5, -0.35];
const BLOCK_D: V3 = [0, 1.15, -2.05];
// head (cockpit): vehicle centre / docked centre
const HEAD_V: V3 = [0, 2.4, 2.75];
const HEAD_D: V3 = [0, 2.55, 0.72];
// wings: vehicle angle in the rotor plane (deg, from +X toward +Z) -> docked angle above the horizontal, sweep back
const WINGS: { k: string; v: number; d: number }[] = [
  { k: 'A', v: 35, d: 13 }, { k: 'B', v: 145, d: 167 }, { k: 'C', v: -35, d: -16 }, { k: 'D', v: -145, d: -164 },
];
const SWEEP = 30;

class Darter extends BaseRig {
  private lift!: THREE.Group;
  private rotor!: THREE.Group;
  private fans: THREE.Object3D[] = [];
  private tailRotor!: THREE.Object3D;
  private visor!: THREE.Mesh;
  private glowK = 0.6;

  constructor() {
    super('darter', ['crest']);
    const lift = (this.lift = this.pivot('lift', this.root, [0, HOVER, 0]));
    const neck = this.pivot('neck', lift, [0, 0, 0]);

    // ---------------- rear block ----------------
    const bl = new PartBuilder(MINT);
    bl.box([3.0, 2.5, 2.8], { c: GM, bevel: 0.2 });
    bl.box([3.25, 0.45, 2.7], { at: [0, 1.12, 0.0], bevel: 0.16, taper: [0.9, 0.92] });
    bl.box([2.0, 0.2, 1.6], { at: [0, 1.38, -0.35], c: MINT_D, bevel: 0.06 });
    bl.vent(1.2, 0.6, { at: [0, 1.36, -0.75], rot: [-90, 0, 0], n: 3 });
    bl.box([3.3, 0.2, 0.3], { at: [0, 0.9, 1.35], c: GD, bevel: 0.05 });
    bl.mirrorX((s) => {
      bl.box([0.36, 2.2, 2.75], { at: [1.5, -0.05, 0], bevel: 0.14 });
      bl.box([0.12, 0.16, 2.6], { at: [1.7, 1.02, 0], c: GD, bevel: 0.04 });
      bl.box([0.12, 0.16, 2.6], { at: [1.7, -1.1, 0], c: GD, bevel: 0.04 });
      for (const y of [0.52, -0.55]) for (const z of [0.78, -0.78]) {
        bl.cyl(0.52, 0.3, { axis: 'x', at: [1.72, y, z], c: GM, seg: 18 });
        bl.socket(0.5, { at: [1.86, y, z], rot: [0, 90, 0] });
      }
      if (s === 1) bl.star(0.34, 0.12, { at: [1.75, 0, 0], rot: [0, 90, 0] });
      else bl.vent(0.5, 0.4, { at: [1.72, 0, 0], rot: [0, 90, 0], n: 2 });
      bl.cyl(0.24, 0.3, { axis: 'x', at: [1.72, 0.1, 0.0], c: ST });
    });
    // mast pedestal and boom collar
    bl.cyl(0.62, 0.5, { at: [0, 1.6, 0.4], c: GM, seg: 16 });
    bl.cyl(0.7, 0.14, { at: [0, 1.82, 0.4], c: GD, seg: 16 });
    bl.box([1.2, 0.4, 1.6], { at: [0, 1.48, 0.6], c: MINT_D, bevel: 0.1 });
    bl.cyl(0.6, 0.5, { axis: 'z', at: [0, 0.9, -1.5], c: GM, seg: 14 });
    bl.cyl(0.66, 0.12, { axis: 'z', at: [0, 0.9, -1.72], c: GD, seg: 14 });
    bl.box([1.6, 0.9, 0.4], { at: [0, -0.5, -1.45], c: GM, bevel: 0.08 });
    bl.box([2.6, 0.3, 2.4], { at: [0, -1.3, 0], c: PAL.rubber, bevel: 0.08 });
    const block = this.mesh('block', bl, neck, BLOCK_V);

    // ---------------- mast + rotor ----------------
    const mast = this.pivot('mast', block, [0, 1.9, 0.4]);
    const ms = new PartBuilder(GM);
    ms.cyl(0.3, 1.0, { at: [0, 0.5, 0], seg: 12 });
    for (const y of [0.25, 0.6]) ms.cyl(0.38, 0.1, { at: [0, y, 0], c: GD, seg: 12 });
    ms.mirrorX(() => {
      ms.tube([[0.5, 0.0, 0.15], [0.42, 0.45, 0.1], [0.18, 0.9, 0]], 0.07, { c: GD });
      ms.box([0.25, 0.3, 0.3], { at: [0.5, 0.05, 0.15], c: ST, bevel: 0.05 });
    });
    ms.box([0.5, 0.5, 0.4], { at: [0, 0.55, 0.32], c: ST, bevel: 0.08 });
    this.mesh('mastPost', ms, mast);
    const rotor = (this.rotor = this.pivot('rotor', mast, [0, 1.12, 0]));
    const hb = new PartBuilder(GD);
    hb.cyl(0.55, 0.32, { seg: 18 });
    hb.cyl(0.36, 0.3, { at: [0, 0.26, 0], c: GM, seg: 14 });
    hb.sphere(0.24, { at: [0, 0.44, 0], c: GD, seg: 12 });
    hb.bolts([0, 0.17, 0], [0, 0.17, 0], 1, { r: 0.06, ring: 8, ringR: 0.45, dir: 'y' });
    this.mesh('hub', hb, rotor);
    const wingHinges: Record<string, THREE.Group> = {};
    for (const w of WINGS) {
      const h = this.pivot(`wing${w.k}`, rotor, [0, 0.0, 0], [0, -w.v, 3]);
      wingHinges[w.k] = h;
      this.mesh(`blade${w.k}`, this.wingBuilder(), h);
    }

    // ---------------- head (docked axes) ----------------
    const head = this.mesh('head', this.headBuilder(), neck, HEAD_V, [-90, 0, 0]);
    const canopies: THREE.Mesh[] = [];
    for (const s of [1, -1] as const) {
      const c = this.mesh<THREE.Mesh>(s === 1 ? 'canopyL' : 'canopyR', this.canopyBuilder(s), head, [s * 0.06, 0.4, 2.55], [0, s * 42, 0]);
      canopies.push(c);
    }
    // visor light bar (grows from the centre with setGlow once docked)
    const vb = new PartBuilder(EYE);
    vb.mirrorX(() => {
      vb.box([1.25, 0.11, 0.08], { at: [0.68, 0.12, 0], rot: [0, 0, 13], glow: 1, bevel: 0.02 });
      vb.box([0.5, 0.07, 0.08], { at: [1.3, 0.34, 0], rot: [0, 0, 32], glow: 1, bevel: 0.02 });
    });
    vb.box([0.2, 0.2, 0.08], { at: [0, 0.0, 0], rot: [0, 0, 45], glow: 1, bevel: 0.02 });
    this.visor = this.mesh<THREE.Mesh>('visor', vb, head, [0, 0.42, 1.78]);
    // neck plug: retracted inside the head, extends down to the anchor
    const pl = new PartBuilder(GM);
    pl.cyl(0.62, 1.3, { seg: 16 });
    pl.cyl(0.74, 0.18, { at: [0, 0.2, 0], c: GD, seg: 16 });
    pl.cyl(0.7, 0.12, { at: [0, -0.3, 0], c: GD, seg: 16 });
    pl.cyl(0.45, 0.2, { at: [0, -0.72, 0], c: ST, seg: 14 });
    pl.torus(0.42, 0.05, { at: [0, -0.8, 0], rot: [90, 0, 0], c: PAL.goldHot, glow: 1 });
    const plug = this.mesh('plug', pl, head, [0, -0.55, -0.62]);

    // ---------------- tail boom ----------------
    const boom = this.pivot('boom', block, [0, 0.9, -1.75]);
    const bm = new PartBuilder(MINT);
    bm.cyl(0.52, 2.1, { axis: 'z', at: [0, 0, -1.05], seg: 14 });
    for (const z of [-0.35, -1.15, -1.95]) bm.cyl(0.57, 0.2, { axis: 'z', at: [0, 0, z], c: z === -1.15 ? GD : GM, seg: 14 });
    bm.box([0.3, 0.3, 1.6], { at: [0, 0.5, -1.1], c: GM, bevel: 0.06 });
    bm.vent(0.5, 0.9, { at: [0.5, 0, -1.1], rot: [0, 90, 0], n: 3 });
    this.mesh('boomBase', bm, boom);
    const boomMid = this.pivot('boomMid', boom, [0, 0, 0]);
    const bmm = new PartBuilder(MINT);
    bmm.cyl(0.42, 2.0, { axis: 'z', at: [0, 0, -2.6], seg: 14 });
    for (const z of [-1.9, -2.6, -3.3]) bmm.cyl(0.46, 0.18, { axis: 'z', at: [0, 0, z], c: z === -2.6 ? GD : GM, seg: 14 });
    this.mesh('boomMidM', bmm, boomMid);
    const boomTip = this.pivot('boomTip', boomMid, [0, 0, 0]);
    const bt = new PartBuilder(MINT);
    bt.cyl(0.33, 1.9, { axis: 'z', at: [0, 0, -4.15], seg: 12 });
    for (const z of [-3.5, -4.2, -4.85]) bt.cyl(0.37, 0.14, { axis: 'z', at: [0, 0, z], c: z === -4.2 ? GD : GM, seg: 12 });
    bt.box([0.5, 0.6, 0.6], { at: [0, 0, -5.05], c: GM, bevel: 0.1 });
    // swept tail fin: vertical stabiliser in vehicle mode, the forward blade of the crest when docked
    bt.prism([[-4.3, 0.3], [-5.0, 0.3], [-5.45, 1.25], [-4.95, 1.25]], 0.18, { axis: 'x' });
    bt.prism([[-4.95, 1.18], [-5.45, 1.18], [-5.5, 1.3], [-5.0, 1.3]], 0.22, { axis: 'x', c: GD });
    bt.prism([[-4.5, -0.3], [-5.0, -0.3], [-5.3, -0.85], [-4.85, -0.85]], 0.16, { axis: 'x', c: MINT_D });
    this.mesh('boomTipM', bt, boomTip);
    const tailFan = this.pivot('tailFan', boomTip, [0, 0, -5.25]);
    const tf = new PartBuilder(GD);
    tf.torus(0.66, 0.11, { rot: [0, 90, 0], seg: 28 });
    tf.cyl(0.7, 0.22, { axis: 'x', c: GM, seg: 24, open: true });
    tf.cyl(0.2, 0.42, { axis: 'x', c: GD, seg: 12 });
    this.mesh('tailFanM', tf, tailFan);
    const tr = new PartBuilder(GM);
    for (let i = 0; i < 6; i++) tr.box([0.08, 1.12, 0.16], { rot: [i * 30, 0, 0], at: [0, 0, 0], c: i % 2 ? GM : ST, bevel: 0.02 });
    this.tailRotor = this.mesh('tailRotor', tr, tailFan);

    // ---------------- stub wings + ducted fans ----------------
    const stubs: THREE.Group[] = [];
    for (const s of [1, -1] as const) {
      const n = s === 1 ? 'L' : 'R';
      const hinge = this.pivot(`stub${n}`, block, [s * 1.75, 0.05, 0.55]);
      const sw = new PartBuilder(MINT);
      sw.frame([0, 0, 0], [0, 0, 0], () => {
        sw.box([2.4, 0.3, 1.45], { at: [s * 1.25, 0, 0], bevel: 0.1, taper: [1, 0.85] });
        sw.box([2.4, 0.12, 0.18], { at: [s * 1.25, 0.02, 0.74], c: GD, bevel: 0.04 });
        sw.box([1.2, 0.34, 0.5], { at: [s * 0.65, 0.05, -0.3], c: MINT_D, bevel: 0.08 });
        // duct + nacelle
        sw.cyl(0.74, 1.05, { axis: 'z', at: [s * 3.0, 0, 0], c: MINT_D, seg: 22, open: true });
        sw.cyl(0.66, 1.0, { axis: 'z', at: [s * 3.0, 0, 0], c: GM, seg: 22, open: true });
        sw.torus(0.68, 0.12, { at: [s * 3.0, 0, 0.52], c: GD, seg: 24 });
        sw.torus(0.68, 0.1, { at: [s * 3.0, 0, -0.52], c: GD, seg: 24 });
        sw.box([1.1, 1.05, 1.2], { at: [s * 3.0, 0, -1.05], bevel: 0.2, taper: [0.8, 0.8] });
        sw.vent(0.7, 0.5, { at: [s * 3.0, 0, -1.68], rot: [0, 180, 0], n: 3 });
        sw.box([0.2, 0.2, 1.0], { at: [s * 3.0, 0.62, -0.9], c: GD, bevel: 0.04 });
        sw.cyl(0.2, 0.9, { axis: 'z', at: [s * 3.0, 0, -0.05], c: GD, seg: 10 });
      });
      const stub = this.mesh(`stubWing${n}`, sw, hinge);
      stubs.push(hinge);
      void stub;
      const fan = new PartBuilder(GM);
      for (let i = 0; i < 7; i++) fan.box([0.13, 1.2, 0.05], { rot: [0, 18, (i * 360) / 7], at: [0, 0, 0], c: i % 2 ? GM : ST, bevel: 0.02 });
      fan.cyl(0.26, 0.2, { axis: 'z', c: GD, seg: 12 });
      this.fans.push(this.mesh(`fan${n}`, fan, hinge, [s * 3.0, 0, 0.12]));
    }

    // ---------------- skids ----------------
    const skids: THREE.Group[] = [];
    for (const s of [1, -1] as const) {
      const n = s === 1 ? 'L' : 'R';
      const hinge = this.pivot(`skidHinge${n}`, block, [s * 1.2, -1.3, 0]);
      const sk = new PartBuilder(GM);
      sk.box([0.32, 0.24, 4.6], { at: [s * 0.45, -1.05, 0.7] , bevel: 0.08 });
      sk.box([0.34, 0.08, 4.4], { at: [s * 0.45, -0.9, 0.6], c: GD, bevel: 0.03 });
      sk.box([0.3, 0.22, 0.8], { at: [s * 0.45, -0.88, 3.2], rot: [-30, 0, 0], bevel: 0.07 });
      sk.box([0.3, 0.22, 0.6], { at: [s * 0.45, -0.95, -1.75], rot: [20, 0, 0], bevel: 0.07 });
      for (const z of [2.0, -0.6]) {
        sk.tube([[s * 0.45, -0.95, z], [s * 0.3, -0.45, z], [0, 0, z * 0.85]], 0.09, { c: GM });
        sk.box([0.3, 0.3, 0.36], { at: [s * 0.45, -0.95, z], c: ST, bevel: 0.06 });
      }
      sk.cyl(0.16, 3.0, { axis: 'z', at: [0, 0, 0.6], c: ST, seg: 10 });
      this.mesh(`skid${n}`, sk, hinge);
      skids.push(hinge);
    }

    // ---------------- pistons ----------------
    this.piston(block, [0, 1.38, 1.25], mast, [0, 0.62, 0.32], { r: 0.17, sleeve: 1.1, rod: 1.2 }, 'mastRam');
    this.piston(block, [0, -0.5, -1.62], boom, [0, -0.45, -1.05], { r: 0.18, sleeve: 1.3, rod: 1.4 }, 'boomRam');
    for (const [h, s] of [[skids[0], 1], [skids[1], -1]] as const) {
      this.piston(block, [s * 1.62, -0.7, 1.15], h, [s * 0.42, -0.8, 1.15], { r: 0.13, sleeve: 0.8, rod: 0.9 }, s === 1 ? 'skidRamL' : 'skidRamR');
    }

    // ---------------- fold to CREST ----------------
    this.fold('crest', {
      duration: 1.6,
      cues: [
        { u: 0.02, cue: 'servo', opts: { dur: 0.3, pitch: 1.3 }, part: 'rotor' },
        { u: 0.09, cue: 'ratchet', part: 'rotor' },
        { u: 0.12, cue: 'hydraulic', part: 'skidHingeL', fx: 'steam' },
        { u: 0.2, cue: 'servo', opts: { dur: 0.45, pitch: 0.9 }, part: 'mast' },
        { u: 0.27, cue: 'hydraulic', part: 'head', fx: 'steam' },
        { u: 0.36, cue: 'servo', opts: { dur: 0.35, pitch: 1.1 }, part: 'boom' },
        { u: 0.45, cue: 'slide', part: 'boomMid' },
        { u: 0.52, cue: 'ratchet', part: 'canopyL' },
        { u: 0.58, cue: 'servo', opts: { dur: 0.3, pitch: 1.4 }, part: 'wingA' },
        { u: 0.73, cue: 'clank', opts: { size: 0.45 }, part: 'canopyR', fx: 'sparks' },
        { u: 0.79, cue: 'slide', part: 'plug' },
        { u: 0.87, cue: 'clank', opts: { size: 1 }, part: 'plug', fx: 'sparks' },
      ],
    }, (f) => {
      // 0. rotor brake: the blades spin down and ratchet into an X (overrides the drive spin)
      f.span(0, 0.13, (k) => { rotor.rotation.y = (1 - k) * (1 - k) * 2 * TAU; }, linear);
      f.span(0, 0.2, (k) => {
        const a = (1 - k) * (1 - k) * 3 * TAU;
        for (const fan of this.fans) fan.rotation.z = a;
        this.tailRotor.rotation.x = a;
      }, linear);
      // anticipation: the nose pitches up as it brakes, then levels
      f.to(lift, 0.0, 0.08, { dp: [0, 0.45, 0], r: [-7, 0, 0] }, inOutQuad);
      f.to(lift, 0.12, 0.3, { r: [0, 0, 0] }, backOut(1.6));
      // 1. skids swing out and up into collar fins
      skids.forEach((h, i) => {
        const s = i ? -1 : 1;
        f.to(h, 0.06, 0.2, { r: [0, 0, s * 28] }, backOut(1.5));
        f.to(h, 0.2, 0.34, { dp: [s * 0.1, 1.08, -0.5] }, outBack);
        f.to(h, 0.3, 0.42, { r: [0, 0, s * -6] }, outCubic);
      });
      // 2. the rear block slides back and down
      f.to(block, 0.1, 0.3, { p: BLOCK_D }, inOutCubic);
      // 3. the mast tilts back: the rotor disc stands up behind the head
      f.to(mast, 0.16, 0.4, { r: [-90, 0, 0] }, backOut(1.25));
      // 4. the cockpit pitches nose-down (canopy to the front), then slides back onto the block
      f.to(head, 0.22, 0.45, { r: [0, 0, 0] }, backOut(1.3));
      f.to(head, 0.42, 0.58, { p: HEAD_D }, outBack);
      // 5. the tail boom swings up and telescopes into the crest; its fan turns to face front
      f.to(boom, 0.32, 0.54, { r: [84, 0, 0] }, backOut(1.2));
      f.to(boomMid, 0.42, 0.6, { dp: [0, 0, 1.3] }, outCubic);
      f.to(boomTip, 0.48, 0.66, { dp: [0, 0, 1.45] }, outBack);
      f.to(tailFan, 0.58, 0.72, { r: [0, 0, 90] }, ratchet(3, outCubic));
      // 6. stub wings fold forward along the head as ear pods
      stubs.forEach((h, i) => { const s = i ? -1 : 1; f.to(h, 0.34, 0.56, { r: [0, -s * 74, s * 18] }, backOut(1.3)); });
      // 7. the wings fan out into the X, then sweep back as a cape of blades
      for (const w of WINGS) {
        const h = wingHinges[w.k];
        f.to(h, 0.3, 0.5, { r: [0, -w.d, 6] }, inOutCubic);
        f.to(h, 0.52, 0.68, { r: [0, -w.d, SWEEP] }, backOut(1.8));
      }
      // 8. canopy halves pop, rotate flat into the visor, seat
      canopies.forEach((c, i) => {
        const s = i ? -1 : 1;
        f.to(c, 0.46, 0.54, { dp: [0, 0, 0.3] }, outCubic);
        f.to(c, 0.5, 0.66, { r: [0, -s * 8, 0] }, outCubic);
        f.to(c, 0.66, 0.74, { r: [0, 0, 0] }, elasticLite(0.15, 2));
        f.to(c, 0.64, 0.74, { p: [s * 0.06, 0.4, 1.44] }, outQuad);
      });
      // 9. neck plug extends
      f.to(plug, 0.66, 0.8, { p: [0, -2.05, -0.62] }, outBack);
      // 10. the drop onto the neck: falls, bites, settles
      f.to(lift, 0.56, 0.86, { p: [0, -0.3, 0] }, inCubic);
      f.to(lift, 0.86, 0.96, { p: [0, 0, 0] }, outBack);
      // visor light depends on u and glow
      f.span(0, 1, (_k, u) => { this.updateVisor(u); }, linear);
    });
    this.finish();
  }

  /** One dragonfly wing: root arm on +X, membrane in the XZ plane. */
  private wingBuilder(): PartBuilder {
    const w = new PartBuilder(WING);
    w.box([1.3, 0.24, 0.34], { at: [0.65, 0, 0], c: GM, bevel: 0.06 });
    w.cyl(0.2, 0.32, { axis: 'x', at: [1.25, 0, 0], c: GD, seg: 10 });
    w.box([0.3, 0.2, 0.22], { at: [0.42, 0.12, 0], c: ST, bevel: 0.05 });
    const outline: V2[] = [[1.25, 0.18], [2.0, 0.55], [3.4, 0.8], [5.0, 0.78], [6.2, 0.55], [6.75, 0.15], [6.7, -0.15],
      [6.1, -0.42], [4.6, -0.66], [3.0, -0.74], [1.9, -0.55], [1.25, -0.18]];
    w.prism(outline, 0.07, { axis: 'y', glow: 0.18 });
    // leading edge (gold) and veins (dark)
    w.tube([[1.3, 0.04, 0.2], [2.0, 0.04, 0.57], [3.4, 0.04, 0.82], [5.0, 0.04, 0.8], [6.2, 0.04, 0.57], [6.78, 0.04, 0.12]], 0.06, { c: GD, radial: 5 });
    for (const y of [0.045, -0.045]) {
      w.tube([[1.3, y, -0.02], [3.4, y, 0.12], [5.4, y, 0.12], [6.6, y, 0.0]], 0.03, { c: VEIN, radial: 4 });
      w.tube([[1.4, y, -0.12], [3.0, y, -0.38], [4.8, y, -0.4], [6.3, y, -0.2]], 0.025, { c: VEIN, radial: 4 });
      for (let i = 0; i < 9; i++) {
        const x = 1.8 + i * 0.58, z0 = -0.66 + Math.abs(x - 3.8) * 0.09, z1 = 0.74 - Math.abs(x - 4.2) * 0.09;
        w.box([0.035, 0.03, z1 - z0], { at: [x + (i % 2 ? 0.1 : -0.1), y, (z0 + z1) / 2], rot: [0, i % 2 ? 12 : -12, 0], c: VEIN, bevel: 0.005 });
      }
      w.box([0.3, 0.04, 0.26], { at: [5.9, y, 0.45], c: VEIN, bevel: 0.01 });
    }
    return w;
  }

  /** The cockpit/helmet in DOCKED axes: +Z the face, +Y the top, beak pointing down at the front. */
  private headBuilder(): PartBuilder {
    const h = new PartBuilder(MINT);
    h.box([2.9, 3.3, 2.5], { at: [0, 0, -0.05], rot: [0, 0, 180], c: GM, bevel: 0.3, taper: [0.62, 0.7] });
    h.box([3.05, 0.55, 2.4], { at: [0, 1.5, -0.05], bevel: 0.2, taper: [0.8, 0.85] }); // brow cap
    h.prism([[1.25, 1.5], [-1.1, 1.5], [-0.95, 2.05], [0.7, 1.95]], 0.5, { axis: 'x', c: MINT_D }); // top ridge
    h.box([0.56, 0.1, 2.0], { at: [0, 2.04, -0.15], c: GD, bevel: 0.03 });
    h.box([2.85, 2.25, 0.25], { at: [0, 0.4, 1.22], c: GLASS, bevel: 0.06 }); // face recess behind the canopy
    h.mirrorX(() => {
      h.box([0.2, 1.3, 1.9], { at: [1.38, 0.85, 0.1], c: GLASS, bevel: 0.05 }); // side glass
      h.box([0.14, 0.12, 2.0], { at: [1.48, 1.5, 0.1], c: GD, bevel: 0.03 });
      h.box([0.14, 1.3, 0.12], { at: [1.48, 0.85, -0.25], c: MINT_D, bevel: 0.03 });
    });
    h.mirrorX(() => {
      h.box([0.38, 2.1, 2.35], { at: [1.2, -0.62, 0.05], rot: [0, 0, -9], bevel: 0.16, taper: [1.1, 1.2] }); // cheek plates (glass above)
      h.box([0.12, 2.6, 0.16], { at: [1.42, -0.1, 1.18], rot: [0, 0, -9], c: GD, bevel: 0.04 });
      h.vent(1.0, 0.8, { at: [1.52, -0.3, -0.2], rot: [0, 90, -4], n: 3 });
      h.bolts([1.55, 1.05, -0.9], [1.45, -1.2, -0.9], 4, { dir: 'x' });
      h.box([0.3, 1.0, 0.9], { at: [1.0, -1.35, 0.95], c: MINT_D, bevel: 0.08, rot: [0, 0, 20] });
    });
    // lower mask: a V plate under the visor, leading into the beak
    h.prism([[-1.45, -0.42], [1.45, -0.42], [1.3, -1.2], [0.3, -1.68], [-0.3, -1.68], [-1.3, -1.2]], 0.5, { at: [0, 0, 1.12] });
    h.box([2.9, 0.13, 0.16], { at: [0, -0.44, 1.42], c: GD, bevel: 0.04 });
    h.vent(1.1, 0.42, { at: [0, -0.92, 1.38], n: 3 });
    // beak: a sharp blade pointing down at the front (forward in vehicle mode)
    h.prism([[0.4, -1.4], [1.5, -1.45], [1.25, -2.75], [0.85, -2.35], [0.3, -1.95]], 0.7, { axis: 'x' });
    h.prism([[1.5, -1.45], [1.6, -1.45], [1.3, -2.82], [1.25, -2.75]], 0.74, { axis: 'x', c: GD });
    h.taper([[0, -1.45, 1.55], [0, -2.1, 1.42], [0, -2.82, 1.27]], 0.09, 0.02, { c: GD });
    h.mirrorX(() => h.box([0.1, 1.1, 0.1], { at: [0.37, -2.0, 1.3], rot: [-12, 0, 8], c: GD, bevel: 0.03 }));
    h.prism([[1.0, -1.5], [-1.0, -1.5], [-0.6, -2.1], [0.6, -2.3]], 1.1, { axis: 'x', c: MINT_D }); // chin keel
    return h;
  }

  /** One canopy half (s = +1 on +X), in its hinge frame: glass faceted plate facing +Z with a gold rim and eye slit. */
  private canopyBuilder(s: 1 | -1): PartBuilder {
    const c = new PartBuilder(GLASS);
    const sc: V3 = [s, 1, 1];
    c.prism([[0.04, -0.95], [0.9, -0.62], [1.4, -0.1], [1.48, 0.7], [1.05, 1.4], [0.04, 1.52]], 0.3, { scale: sc, at: [0, 0, 0.0] });
    c.prism([[0.25, -0.68], [0.85, -0.42], [1.22, 0.0], [1.26, 0.62], [0.9, 1.15], [0.25, 1.25]], 0.06, { scale: sc, at: [0, 0, 0.16], c: 0x163a40 });
    c.tube([[0.04 * s, -0.97, 0.13], [0.92 * s, -0.64, 0.13], [1.42 * s, -0.11, 0.13], [1.5 * s, 0.7, 0.13], [1.07 * s, 1.42, 0.13], [0.04 * s, 1.54, 0.13]], 0.06, { c: GD, radial: 5, seg: 36 });
    // facet lines
    for (const [a, b] of [[[0.3, 0.75], [1.2, 0.95]], [[0.6, -0.2], [0.75, 1.2]], [[0.2, 0.3], [0.65, 0.5]]] as [V2, V2][]) {
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      c.box([len, 0.035, 0.03], { at: [s * (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0.18], rot: [0, 0, s * Math.atan2(dy, dx) * 180 / Math.PI], c: 0x2f6e66, bevel: 0.005 });
    }
    // eye slit (glows): a slanted blade, outer end higher
    c.prism([[0.32, 0.0], [1.2, 0.26], [1.18, 0.5], [0.4, 0.22]], 0.08, { scale: sc, at: [0, 0, 0.17], c: EYE, glow: 1 });
    return c;
  }

  /** The visor bar: hidden in vehicle mode, it grows out from the centre as the glow comes up once docked. */
  private updateVisor(u: number): void {
    const k = sstep(0.0, 0.55, this.glowK) * sstep(0.7, 0.8, u);
    this.visor.visible = k > 0.01;
    this.visor.scale.set(Math.max(0.01, k), 1 + 0.5 * sstep(0.85, 1, this.glowK), 1);
  }

  setGlow(k: number): void {
    super.setGlow(k);
    this.glowK = k;
    this.updateVisor(this.u);
  }

  protected onDrive(_dt: number, speed: number, t: number): void {
    // hover: bob and sway, nose dips with speed; rotor and fans spin (pure functions of t; setFold resets them)
    const sp = Math.min(1, Math.abs(speed) / 14);
    this.lift.position.y = HOVER + Math.sin(t * 1.7) * 0.22 + noise1(t * 0.9, 3) * 0.12;
    this.lift.rotation.x = sp * 0.1 + noise1(t * 0.7, 5) * 0.02;
    this.lift.rotation.z = noise1(t * 0.6, 7) * 0.035;
    this.rotor.rotation.y = t * 17;
    for (const f of this.fans) f.rotation.z = t * 26;
    this.tailRotor.rotation.x = t * 34;
  }
}

export default { id: 'darter', create: () => new Darter() } satisfies MachineDef;
