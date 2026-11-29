/**
 * Torrent: elephant rescue truck, cobalt blue. Folds into the CORE slot (the torso every other machine plugs into).
 *
 * Idea of the fold: the truck body is the torso lying on its back. The waist joint sits at the rear axle line; in
 * vehicle mode it is rotated +90 about X, so the torso's +Y (up) runs toward the truck's nose and the torso's back
 * (-Z) is the truck roof with the ladder on it. The fold: the truck brakes (nose dips), REARS UP on its tail to
 * vertical with overshoot, the upper body (chest) telescopes out of the abdomen on four rams, the cab (the elephant
 * head) tilts 90 degrees forward to become the chest face, the armour ears swing open as chest plates, the bumper
 * slides down to the belt, the wheels tuck to the hips (rear) and the back (front), the ladder slides up the back as
 * a spine, the trunk cannon swings over onto the left shoulder, the shoulder pods push out with their docking rings,
 * the tusks ratchet down, the neck collar and the hip plug lock.
 *
 * Frames: every torso part is authored in DOCKED axes (+Y up, +Z the Titan's front) in its parent's frame. Vehicle
 * positions of waist / chest children are converted from truck coordinates with `toWaist` / `toChest`; children that
 * must keep a world-aligned orientation in the vehicle get a local rotation of [-90, 0, 0] (cancels the waist).
 */
import { PAL, type MachineDef } from '../core/types';
import { PartBuilder, type V3, type V2 } from '../gfx/build';
import { backOut, elasticLite, inOutCubic, inOutQuad, inQuad, outBack, outCubic, outQuad, ratchet } from '../core/ease';
import { noise1 } from '../core/rng';
import { BaseRig } from './rig';
import type * as THREE from 'three';

const BLUE = PAL.paint.torrent, BLUE_D = PAL.paintDark.torrent, GM = PAL.gunmetal, ST = PAL.steel, GD = PAL.gold;
const EYE = PAL.glow.torrent, WHITE = PAL.cream;

// Waist joint in vehicle mode (truck coordinates: origin on the ground under the centre, nose toward +Z).
const W = { y: 3.6, z: -6.9 };
// Chest joint height inside the waist: telescoped in (vehicle) and out (docked).
const CH_V = 3.4, CH_D = 4.4;
/** Truck-space point -> waist-local (docked axes). */
const toWaist = (x: number, y: number, z: number): V3 => [x, z - W.z, -(y - W.y)];
/** Truck-space point -> chest-local (vehicle pose of the chest). */
const toChest = (x: number, y: number, z: number): V3 => { const w = toWaist(x, y, z); return [w[0], w[1] - CH_V, w[2]]; };

// Head: docked centre (chest-local) and vehicle centre (truck space).
const HEAD_D: V3 = [0, 3.2, 2.25];
const HEAD_V: V3 = [0, 4.3, 4.9];
const WHEEL_R = 1.3;
const WHEEL_Y = WHEEL_R + 0.12; // hub height: the tread lugs reach ~0.13 past WHEEL_R, so they meet the road at y ~ 0

class Torrent extends BaseRig {
  private trunkA!: THREE.Object3D;

  constructor() {
    super('torrent', ['core']);

    // ---------------- waist + abdomen ----------------
    const waist = this.pivot('waist', this.root, [0, W.y, W.z], [90, 0, 0]);
    const ab = new PartBuilder(BLUE);
    ab.box([5.8, 4.0, 3.9], { at: [0, 2.2, -0.85], bevel: 0.32 }); // x +-2.9, y 0.2..4.2, z -2.8..1.05
    ab.box([4.8, 0.7, 3.2], { at: [0, 0.25, -0.6], c: GM, bevel: 0.15 }); // hip frame
    // belly block: the truck's underside chassis, the Titan's star panel
    ab.box([3.4, 2.9, 1.5], { at: [0, 2.75, 1.7], c: BLUE, bevel: 0.28, taper: [0.92, 0.85] });
    ab.box([3.6, 0.3, 1.5], { at: [0, 1.25, 1.75], c: GD, bevel: 0.08 });
    ab.box([2.2, 2.2, 0.2], { at: [0, 2.75, 2.42], c: BLUE_D, bevel: 0.08 });
    ab.star(0.92, 0.3, { at: [0, 2.78, 2.55] });
    ab.bolts([-1.35, 4.0, 2.2], [1.35, 4.0, 2.2], 4, { r: 0.07 });
    ab.mirrorX((s) => {
      // sides (vehicle: rear flanks): white stripe, gold rings, vent, wheel hub mounts
      ab.box([0.1, 4.0, 0.36], { at: [2.92, 2.2, -0.35], c: WHITE, bevel: 0.03 });
      ab.frame([2.95, 3.15, -1.75], [0, 90, 0], () => {
        ab.torus(0.6, 0.15, { c: GD, seg: 20 });
        ab.cyl(0.48, 0.1, { axis: 'z', c: GM, seg: 16 });
        ab.cyl(0.3, 0.12, { axis: 'z', at: [0, 0, 0.04], c: PAL.rubber, seg: 12 });
      });
      ab.vent(1.1, 1.3, { at: [2.92, 1.2, -1.8], rot: [0, 90, 0], n: 4 });
      for (const z of [0.95, -1.75]) {
        ab.cyl(0.62, 0.36, { axis: 'x', at: [3.05, 1.5, z], c: GM, seg: 16 });
        ab.cyl(0.3, 0.42, { axis: 'x', at: [3.08, 1.5, z], c: GD, seg: 12 });
      }
      ab.box([0.3, 0.4, 2.0], { at: [3.0, 1.5, -0.4], c: GM, bevel: 0.08 });
      // tail lights on the vehicle rear (= the hip underside)
      ab.box([0.7, 0.12, 0.35], { at: [2.2, 0.15, -2.2], c: 0xff4a3a, glow: 1, bevel: 0.03 });
      // back (vehicle roof) hatch edges
      ab.box([0.25, 3.6, 0.3], { at: [1.9, 2.3, -2.86], c: GD, bevel: 0.06 });
    });
    ab.vent(2.4, 1.6, { at: [0, 2.3, -2.86], rot: [0, 180, 0], n: 5 });
    this.mesh('abdomen', ab, waist);

    // hip plug: retracted into the abdomen until the very end
    const hp = new PartBuilder(GD);
    hp.cyl(1.05, 0.5, { at: [0, -0.1, 0], seg: 20 });
    hp.cyl(0.8, 0.3, { at: [0, -0.4, 0], c: GM, seg: 20 });
    hp.box([1.4, 0.25, 0.3], { at: [0, -0.5, 0], c: PAL.rubber, bevel: 0.03 });
    hp.box([0.3, 0.25, 1.4], { at: [0, -0.5, 0], c: PAL.rubber, bevel: 0.03 });
    hp.torus(0.82, 0.06, { at: [0, -0.42, 0], rot: [90, 0, 0], c: PAL.goldHot, glow: 1 });
    const plug = this.mesh('hipPlug', hp, waist, [0, 0.55, -0.6]);

    // bumper: under the head at the nose (vehicle); the belt at the waist (docked)
    const bp = new PartBuilder(GM);
    bp.box([5.8, 1.3, 1.5], { bevel: 0.2 });
    bp.box([6.0, 0.28, 1.2], { at: [0, 0.68, -0.1], c: BLUE, bevel: 0.08 });
    bp.vent(1.7, 0.75, { at: [0, 0.05, 0.76], n: 4 });
    bp.mirrorX(() => {
      bp.box([1.25, 0.5, 0.2], { at: [1.85, 0.12, 0.72], c: PAL.steelLight, bevel: 0.05 });
      bp.box([1.0, 0.32, 0.12], { at: [1.85, 0.12, 0.82], c: 0xe8f6ff, glow: 1, bevel: 0.03 });
      bp.box([0.4, 0.14, 0.1], { at: [2.65, -0.42, 0.78], c: 0xffb000, glow: 0.8, bevel: 0.02 });
      bp.torus(0.22, 0.07, { at: [0.75, -0.62, 0.8], rot: [0, 90, 0], c: GD, seg: 14 });
      bp.box([0.36, 0.3, 0.3], { at: [0.75, -0.42, 0.72], c: GD, bevel: 0.05 });
    });
    bp.box([5.6, 0.25, 0.3], { at: [0, -0.55, 0.62], c: GD, bevel: 0.06 });
    const bumper = this.mesh('bumper', bp, waist, toWaist(0, 1.5, 6.75), [-90, 0, 0]);

    // ---------------- chest ----------------
    const chest = this.pivot('chest', waist, [0, CH_V, 0]);
    const cb = new PartBuilder(BLUE);
    cb.box([6.4, 6.0, 4.2], { at: [0, 3.0, -1.1], bevel: 0.36 }); // x +-3.2, y 0..6, z -3.2..1.0
    cb.box([4.6, 4.6, 0.4], { at: [0, 3.5, 1.05], c: GM, bevel: 0.1 }); // dark bay behind the head
    cb.box([5.8, 0.6, 3.6], { at: [0, 0.2, -1.0], c: GM, bevel: 0.12 }); // telescoping collar
    cb.box([6.6, 0.3, 4.4], { at: [0, 5.92, -1.1], c: BLUE_D, bevel: 0.1 });
    cb.box([6.7, 0.2, 0.3], { at: [0, 5.95, 1.0], c: GD, bevel: 0.05 });
    cb.cyl(1.25, 0.2, { at: [0, 6.0, -1.0], c: GM, seg: 20 });
    cb.socket(1.0, { at: [0, 6.07, -1.0], rot: [-90, 0, 0] });
    cb.mirrorX((s) => {
      cb.box([0.1, 6.0, 0.36], { at: [3.22, 3.0, -0.35], c: WHITE, bevel: 0.03 });
      cb.box([0.3, 5.6, 0.3], { at: [3.15, 3.0, 0.85], c: GD, bevel: 0.06 });
      cb.vent(1.6, 1.0, { at: [3.22, 1.0, -2.0], rot: [0, 90, 0], n: 4 });
      cb.bolts([3.26, 0.6, 0.4], [3.26, 5.4, 0.4], 5, { dir: 'x', c: ST });
      cb.box([0.25, 5.0, 0.3], { at: [1.75, 3.0, -3.26], c: GD, bevel: 0.06 });
      // ram mounts on the front corners
      cb.box([0.7, 0.7, 0.7], { at: [2.55, 0.9, 1.2], c: ST, bevel: 0.1 });
    });
    // roof (docked back): ladder turret
    cb.cyl(1.0, 0.5, { axis: 'z', at: [0, 0.9, -3.35], c: GM, seg: 16 });
    cb.cyl(0.7, 0.3, { axis: 'z', at: [0, 0.9, -3.6], c: GD, seg: 16 });
    cb.vent(2.0, 1.6, { at: [0, 4.0, -3.26], rot: [0, 180, 0], n: 5 });
    this.mesh('chestBody', cb, chest);

    // neck collar: clamps up round the neck socket at the end
    const nc = new PartBuilder(GD);
    nc.torus(1.18, 0.16, { rot: [90, 0, 0], seg: 24 });
    nc.mirrorX(() => nc.box([0.4, 0.45, 0.8], { at: [1.3, 0, 0], c: GM, bevel: 0.08 }));
    nc.frame([0, 0.17, 0], [90, 0, 0], () => nc.bolts([0, 0, 0], [0, 0, 0], 1, { r: 0.07, ring: 8, ringR: 1.18 }));
    const collar = this.mesh('neckCollar', nc, chest, [0, 5.75, -1.0]);

    // shoulder pods: retracted flush with the truck flanks, push out to the shoulder rings
    const pods: THREE.Object3D[] = [];
    for (const s of [1, -1] as const) {
      const p = new PartBuilder(BLUE);
      p.box([2.4, 2.8, 3.8], { bevel: 0.26 });
      p.box([2.5, 0.28, 3.9], { at: [0, 1.28, 0], c: GD, bevel: 0.07 });
      p.box([2.5, 0.28, 3.9], { at: [0, -1.28, 0], c: GD, bevel: 0.07 });
      p.box([0.3, 2.2, 0.8], { at: [s * 1.05, 0, -1.4], c: GM, bevel: 0.08 });
      p.socket(1.02, { at: [s * 1.17, 0, 0.5], rot: [0, 90 * s, 0] });
      p.bolts([s * 1.22, 1.0, -1.6], [s * 1.22, -1.0, -1.6], 3, { dir: 'x' });
      if (s < 0) p.box([2.2, 0.35, 3.0], { at: [0, 1.55, -0.2], c: BLUE_D, bevel: 0.1 });
      else { p.box([1.4, 0.35, 2.6], { at: [-0.1, 1.55, -0.4], c: GM, bevel: 0.08 }); p.box([1.0, 0.25, 0.5], { at: [-0.1, 1.75, 0.6], c: GD, bevel: 0.05 }); }
      pods.push(this.mesh(s > 0 ? 'podL' : 'podR', p, chest, [s * (5.0 - 3.1), 4.0, -0.5]));
    }

    // ladder: on the roof (vehicle), slides up the back as the spine (docked)
    const ld = new PartBuilder(ST);
    const LL = 9.6;
    ld.mirrorX(() => {
      ld.box([0.26, LL, 0.42], { at: [0.8, 0, 0], c: PAL.steelLight, bevel: 0.05 });
      ld.box([0.18, LL - 0.4, 0.2], { at: [0.8, 0, -0.32], c: GM, bevel: 0.04 });
      for (let i = 0; i < 8; i++) ld.box([0.12, 1.25, 0.12], { at: [0.8, -LL / 2 + 0.9 + i * 1.12, -0.3], c: GM, bevel: 0.02 });
    });
    for (let i = 0; i < 13; i++) ld.cyl(0.07, 1.5, { axis: 'x', at: [0, -LL / 2 + 0.5 + i * 0.72, 0.05], c: PAL.steelLight, seg: 6 });
    for (let i = 0; i < 6; i++) ld.box([1.5, 0.1, 0.1], { at: [0, -LL / 2 + 0.9 + i * 1.6, -0.36], rot: [0, 0, 32], c: GM, bevel: 0.02 });
    ld.box([2.0, 0.6, 0.7], { at: [0, LL / 2 - 0.2, 0], c: GM, bevel: 0.1 });
    ld.box([2.1, 0.25, 0.75], { at: [0, LL / 2 - 0.55, 0], c: GD, bevel: 0.05 });
    ld.box([2.0, 0.6, 0.7], { at: [0, -LL / 2 + 0.2, 0], c: GM, bevel: 0.1 });
    ld.box([2.1, 0.25, 0.75], { at: [0, -LL / 2 + 0.55, 0], c: GD, bevel: 0.05 });
    const ladder = this.mesh('ladder', ld, chest, toChest(0, 7.55, -0.9), [-3, 0, 0]);

    // ---------------- head (the cab) ----------------
    const head = this.pivot('head', chest, toChest(...HEAD_V), [-90, 0, 0]);
    const hd = new PartBuilder(BLUE);
    hd.box([4.0, 2.7, 3.3], { at: [0, 0.9, -0.2], bevel: 0.34, taper: [0.86, 0.86] }); // skull y -0.45..2.25
    hd.box([4.3, 0.75, 1.1], { at: [0, 1.55, 1.25], rot: [-14, 0, 0], c: BLUE_D, bevel: 0.2 }); // brow
    hd.box([4.4, 0.18, 0.3], { at: [0, 1.92, 1.82], rot: [-14, 0, 0], c: GD, bevel: 0.05 });
    hd.box([3.2, 1.7, 0.7], { at: [0, 0.55, 1.6], bevel: 0.2 }); // face plate
    hd.mirrorX((s) => {
      hd.box([1.0, 0.3, 0.2], { at: [0.88, 1.08, 1.98], rot: [0, 0, -15 * s], c: EYE, glow: 1, bevel: 0.05 });
      hd.box([1.3, 0.25, 0.3], { at: [0.9, 1.35, 1.9], rot: [0, 0, -15 * s], c: BLUE_D, bevel: 0.05 });
      hd.box([1.1, 2.3, 2.6], { at: [1.55, -0.55, 0.3], c: GM, bevel: 0.16 }); // cheek / tusk mount
      hd.cyl(0.52, 0.5, { axis: 'z', at: [1.25, -1.1, 1.55], c: ST, seg: 14 });
      hd.cyl(0.6, 0.15, { axis: 'z', at: [1.25, -1.1, 1.82], c: GD, seg: 14 });
      hd.bolts([0.45, 1.65, 2.05], [1.7, 1.55, 1.85], 3, { r: 0.06 });
      hd.box([0.25, 1.6, 2.4], { at: [2.02, 0.9, -0.3], c: GD, bevel: 0.06 });
    });
    // snout: stacked plates narrowing down
    hd.box([2.1, 2.3, 1.5], { at: [0, -0.95, 1.25], bevel: 0.24, taper: [1.15, 1.1] });
    for (let i = 0; i < 3; i++) hd.box([1.9 - i * 0.2, 0.16, 0.25], { at: [0, -0.35 - i * 0.6, 2.02], c: GM, bevel: 0.04 });
    hd.box([1.5, 0.5, 1.1], { at: [0, -2.05, 1.3], c: GM, bevel: 0.12 });
    // light bar on the crown
    hd.box([3.4, 0.4, 0.8], { at: [0, 2.45, 0.55], c: GM, bevel: 0.1 });
    hd.box([1.3, 0.3, 0.7], { at: [-0.9, 2.62, 0.55], c: 0x4f7bff, glow: 1, bevel: 0.06 });
    hd.box([1.3, 0.3, 0.7], { at: [0.9, 2.62, 0.55], c: 0xff4040, glow: 1, bevel: 0.06 });
    hd.box([0.4, 0.3, 0.7], { at: [0, 2.62, 0.55], c: 0xffb000, glow: 0.8, bevel: 0.06 });
    this.mesh('headShell', hd, head);

    // tusks: one mesh, hinged between the roots (forward in the vehicle, down along the chest when docked)
    const tk = new PartBuilder(PAL.steelLight);
    tk.mirrorX(() => {
      tk.taper([[1.25, 0, 0], [1.3, -0.9, 0.3], [1.2, -1.7, 0.7], [1.02, -2.15, 1.15]], 0.36, 0.16, { steps: 14 });
      tk.taper([[1.02, -2.15, 1.15], [0.88, -2.35, 1.5], [0.78, -2.4, 1.75]], 0.16, 0.02, { c: GD, steps: 8 });
      tk.cyl(0.42, 0.28, { at: [1.25, -0.1, 0], c: GD, seg: 12 });
    });
    const tusks = this.mesh('tusks', tk, head, [0, -1.1, 1.55], [-62, 0, 0]);

    // ears: hinged at the head's sides; flat along the truck flanks (vehicle), open as chest plates (docked)
    const ears: THREE.Object3D[] = [];
    const earShape: V2[] = [[0, 2.4], [2.1, 2.65], [3.6, 1.7], [3.75, -0.7], [2.6, -2.4], [0.7, -2.65], [0, -1.7]];
    for (const s of [1, -1] as const) {
      const e = new PartBuilder(BLUE);
      const sc: V3 = [s, 1, 1];
      e.prism(earShape, 0.32, { scale: sc, bevel: 0.1 });
      e.prism(earShape.map(([x, y]) => [0.55 + x * 0.72, y * 0.74] as V2), 0.2, { at: [0, 0, 0.18], scale: sc, c: BLUE_D, bevel: 0.06 });
      e.tube(earShape.map(([x, y]) => [s * x, y, 0.2] as V3), 0.11, { c: GD, closed: true, radial: 6 });
      e.bolts([s * 3.3, 1.5, 0.3], [s * 3.4, -0.5, 0.3], 3, { r: 0.07 });
      e.bolts([s * 0.9, 2.25, 0.3], [s * 2.0, 2.4, 0.3], 2, { r: 0.07 });
      e.box([0.5, 4.2, 0.6], { at: [s * 0.2, 0, -0.2], c: GM, bevel: 0.1 }); // hinge spine
      for (const y of [-1.5, 0, 1.5]) e.cyl(0.22, 0.7, { at: [s * 0.1, y, -0.25], c: ST, seg: 10 });
      ears.push(this.mesh(s > 0 ? 'earL' : 'earR', e, head, [s * 3.12, 0.4, -0.95], [0, 90 * s, 0]));
    }

    // trunk cannon: hangs off the snout and curls up (vehicle), swings onto the left shoulder (docked)
    const trunk = this.pivot('trunk', chest, toChest(1.95, 2.5, 6.35), [-90, 0, 0]);
    trunk.scale.setScalar(1.2);
    const ta = new PartBuilder(BLUE);
    for (let i = 0; i < 4; i++) {
      const r = 0.6 - i * 0.04;
      ta.box([r * 2, 0.5, r * 2], { at: [0, -0.3 - i * 0.55, 0], bevel: 0.12, c: i % 2 ? BLUE : BLUE_D });
      ta.box([r * 2.1, 0.1, r * 2.1], { at: [0, -0.58 - i * 0.55, 0], c: GM, bevel: 0.02 });
    }
    ta.cyl(0.32, 2.2, { at: [0, -1.1, 0], c: GM, seg: 10 });
    const trunkA = this.mesh('trunkA', ta, trunk, [0, 0, 0], [-174, 0, 22]);
    this.trunkA = trunkA;
    const tb = new PartBuilder(BLUE);
    for (let i = 0; i < 2; i++) tb.box([0.92 - i * 0.1, 0.5, 0.92 - i * 0.1], { at: [0, -0.3 - i * 0.55, 0], bevel: 0.1, c: i % 2 ? BLUE_D : BLUE });
    tb.cyl(0.36, 0.5, { at: [0, -1.35, 0], c: GD, seg: 14 });
    tb.cyl(0.28, 0.5, { at: [0, -1.75, 0], r2: 0.36, c: GD, seg: 14 });
    tb.cyl(0.22, 0.05, { at: [0, -2.0, 0], c: PAL.rubber, seg: 12 });
    tb.torus(0.3, 0.05, { at: [0, -1.55, 0], rot: [90, 0, 0], c: GM, seg: 14 });
    const trunkB = this.mesh('trunkB', tb, trunkA, [0, -2.25, 0], [40, 0, 0]);

    // ---------------- wheels: a fold pivot each, with a spinning wheel inside ----------------
    const wheelPivots: { piv: THREE.Object3D; s: number; k: 'F' | 'M' | 'B' }[] = [];
    for (const [k, z] of [['F', 4.6], ['M', -2.4], ['B', -5.2]] as const) {
      for (const s of [1, -1] as const) {
        const side = s > 0 ? 'L' : 'R';
        const parent = k === 'F' ? chest : waist;
        const at = k === 'F' ? toChest(s * 2.55, WHEEL_Y, z) : toWaist(s * 2.55, WHEEL_Y, z);
        const piv = this.pivot(`wheel${k}${side}`, parent, at);
        const wb = new PartBuilder(PAL.rubber);
        wb.wheel(WHEEL_R, 1.1, { tyre: PAL.rubber });
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          wb.box([1.12, 0.22, 0.34], { at: [0, Math.cos(a) * (WHEEL_R - 0.04), Math.sin(a) * (WHEEL_R - 0.04)], rot: [-(a * 180) / Math.PI, 0, 0], c: PAL.hazard, bevel: 0.04 });
        }
        wb.cyl(WHEEL_R * 0.7, 0.06, { axis: 'x', at: [s * 0.58, 0, 0], c: GD, seg: 20 });
        const w = this.mesh(`tyre${k}${side}`, wb, piv);
        this.wheel(w, WHEEL_R, 'x');
        wheelPivots.push({ piv, s, k });
      }
    }

    // ---------------- pistons ----------------
    // torso telescope rams (front corners and back), visible as the chest rises out of the abdomen
    for (const s of [1, -1] as const) {
      this.piston(this.parts.abdomen, [s * 2.55, 3.0, 1.2], this.parts.chestBody, [s * 2.55, 0.9, 1.2], { r: 0.24, sleeve: 1.3, rod: 1.6 }, `torsoRam${s > 0 ? 'L' : 'R'}`);
      this.piston(this.parts.abdomen, [s * 2.3, 3.4, -3.0], this.parts.chestBody, [s * 2.3, 1.0, -3.35], { r: 0.22, sleeve: 1.2, rod: 1.6 }, `backRam${s > 0 ? 'L' : 'R'}`);
    }
    // ear rams (head cheek -> back of the ear plate)
    ears.forEach((e, i) => {
      const s = i === 0 ? 1 : -1;
      this.piston(head, [s * 1.9, -0.8, -1.2], e, [s * 1.2, -1.0, -0.3], { r: 0.18, sleeve: 1.2, rod: 1.2 }, `earRam${s > 0 ? 'L' : 'R'}`);
    });

    // ---------------- fold to CORE ----------------
    this.fold('core', {
      duration: 1.5,
      cues: [
        { u: 0.02, cue: 'servo', opts: { dur: 0.3, pitch: 0.8 }, part: 'waist' },
        { u: 0.1, cue: 'hydraulic', part: 'abdomen', fx: 'steam' },
        { u: 0.3, cue: 'servo', opts: { dur: 0.45, pitch: 1.0 }, part: 'head' },
        { u: 0.38, cue: 'hydraulic', part: 'chest', fx: 'steam' },
        { u: 0.47, cue: 'slide', part: 'bumper' },
        { u: 0.53, cue: 'slide', part: 'ladder' },
        { u: 0.62, cue: 'ratchet', part: 'tusks' },
        { u: 0.68, cue: 'clank', opts: { size: 0.5 }, part: 'earL', fx: 'sparks' },
        { u: 0.72, cue: 'ratchet', part: 'podL' },
        { u: 0.8, cue: 'clank', opts: { size: 0.6 }, part: 'podR', fx: 'sparks' },
        { u: 0.88, cue: 'clank', opts: { size: 0.4 }, part: 'neckCollar', fx: 'flash' },
        { u: 0.94, cue: 'clank', opts: { size: 1 }, part: 'hipPlug', fx: 'sparks' },
      ],
    }, (f) => {
      // 1. brake + rear up: the nose dips, then the whole truck rears onto its tail, overshoots and settles upright
      f.to(waist, 0.0, 0.08, { r: [97, 0, 0] }, inOutQuad);
      f.to(waist, 0.08, 0.42, { r: [0, 0, 0] }, backOut(1.4));
      f.to(waist, 0.06, 0.4, { p: [0, 4.6, -2.6] }, inOutCubic);
      f.to(waist, 0.4, 0.62, { p: [0, 2.2, 0] }, outCubic);
      f.to(waist, 0.84, 0.95, { p: [0, 0, 0] }, inQuad); // drops onto the hips
      // 2. telescope: the chest rises out of the abdomen on its rams
      f.to(chest, 0.34, 0.5, { p: [0, CH_D, 0] }, outBack);
      // 3. cab tilt: the head lifts clear, tilts forward 90 degrees, drops into the chest bay
      f.to(head, 0.2, 0.38, { p: [0, 8.8, 1.6] }, inOutCubic);
      f.to(head, 0.3, 0.56, { r: [0, 0, 0] }, backOut(1.6));
      f.to(head, 0.42, 0.62, { p: HEAD_D }, outBack);
      // bumper: out in front of the face, then slides down the belly to the belt
      f.to(bumper, 0.22, 0.42, { p: [0, 10.5, 4.6], r: [0, 0, 0] }, inOutCubic);
      f.to(bumper, 0.44, 0.62, { p: [0, 0.65, 2.05] }, outBack);
      // 4. ears swing open as chest plates (the rams push them), slam and ring
      for (const [e, s] of [[ears[0], 1], [ears[1], -1]] as const) {
        f.to(e, 0.46, 0.62, { p: [s * 2.0, 0.1, 0.05] }, inOutCubic);
        f.to(e, 0.5, 0.7, { r: [0, -16 * s, 0] }, elasticLite(0.09, 2));
      }
      // tusks ratchet down along the chest
      f.to(tusks, 0.6, 0.74, { r: [28, 0, 0] }, ratchet(3, outCubic));
      // trunk: unrolls, swings over onto the left shoulder as a cannon
      f.to(trunk, 0.26, 0.6, { p: [4.7, 5.7, -2.1], r: [0, 0, 0], s: 0.78 }, inOutCubic);
      f.to(trunkA, 0.22, 0.56, { r: [-90, 0, 0] }, inOutCubic);
      f.to(trunkB, 0.5, 0.66, { r: [0, 0, 0] }, backOut(2));
      // 5. wheels: rear pairs swing out and tuck in at the hips; front pair climbs over onto the back
      for (const { piv, s, k } of wheelPivots) {
        if (k === 'F') {
          f.to(piv, 0.16, 0.4, { p: [s * 2.6, 8.4, -2.0] }, inOutCubic);
          f.to(piv, 0.48, 0.72, { p: [s * 2.25, 3.0, -3.53] }, outBack);
          f.to(piv, 0.48, 0.66, { r: [0, 90, 0] }, outCubic);
        } else {
          f.to(piv, 0.1, 0.3, { dp: [s * 1.25, 0, 0.8] }, outQuad);
          f.to(piv, 0.42, 0.7, { p: [s * 3.8, 1.5, k === 'B' ? 0.95 : -1.75] }, outBack);
        }
      }
      // 6. ladder: lifts off the roof, slides up the back, clamps down as the spine
      f.to(ladder, 0.08, 0.22, { dp: [0, 0, -0.6] }, outQuad);
      f.to(ladder, 0.22, 0.3, { r: [0, 0, 0] }, inOutCubic);
      f.to(ladder, 0.5, 0.68, { p: [0, 1.05, -4.1] }, outCubic);
      f.to(ladder, 0.7, 0.78, { p: [0, 1.05, -3.62] }, outBack);
      // 7. shoulder pods push out to the shoulder rings (ratchet), the neck collar clamps, the hip plug drops
      for (const [p, s] of [[pods[0], 1], [pods[1], -1]] as const) {
        f.to(p, 0.66, 0.8, { p: [s * 5.0, 4.0, -0.5] }, ratchet(3, outBack));
      }
      f.to(collar, 0.8, 0.88, { p: [0, 6.0, -1.0] }, outBack);
      f.to(plug, 0.86, 0.94, { p: [0, 0.22, -0.6] }, outBack);
      // settle: a small bounce as it lands on the hips
      f.to(chest, 0.94, 0.97, { dp: [0, CH_D - CH_V - 0.12, 0] }, outQuad);
      f.to(chest, 0.97, 1.0, { p: [0, CH_D, 0] }, outBack);
    });
    this.finish();
  }

  protected onDrive(_dt: number, speed: number, t: number): void {
    // the trunk sways with the road (pure function of t; the fold resets it)
    const k = 0.04 + Math.min(1, Math.abs(speed) / 12) * 0.05;
    this.trunkA.rotation.x = (-174 * Math.PI) / 180 + noise1(t * 1.7, 3) * k;
    this.trunkA.rotation.z = (22 * Math.PI) / 180 + noise1(t * 1.3, 7) * k * 0.6;
  }
}

export default { id: 'torrent', create: () => new Torrent() } satisfies MachineDef;
