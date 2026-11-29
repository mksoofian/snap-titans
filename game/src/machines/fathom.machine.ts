/**
 * Fathom: whale submarine, violet. Folds into the LEFT ARM slot (armL: the Titan's left, +X).
 *
 * Vehicle: a fat armoured whale hull hovering 1.4 m over the road on violet thruster pads, grey grooved throat, grey
 * bow doors with gold ports, glowing slit eyes, a conning tower with a periscope, rows of portholes and big gold ports,
 * the star on its right flank, big pectoral fins on rams, raised tail flukes with two ducted props.
 *
 * Fold:
 *   the hull barrel-rolls (throat up) -> the conning tower ratchets down -> the fins swing wide -> the hull pitches
 *   nose-down until it hangs from the tail (the upper hull is the upper arm, the whale head the forearm) -> the flukes
 *   turn flat and clamp over the shoulder as a pauldron -> the fins sweep down and lie flat along the forearm -> the
 *   bow doors swing open, the cannon swings down through the bow and locks pointing forward with a violet muzzle ->
 *   the throat plates pop out and slam back -> the wrist drops out of the bow and the hand unfolds finger by finger ->
 *   the shoulder plug extends toward the core -> the elbow flexes and locks.
 *
 * Frames: root -> swing (pitch) -> roll -> shoulder (joint) -> parts. Everything is authored in DOCKED axes (slot
 * space: +X outward, +Y up, +Z the Titan's front); the vehicle pose is swing = -90 deg about X, roll = 180 deg about Y.
 * Hull axis at x = HX. In vehicle mode a docked point (x, y, z) sits at (2 - x, 3.8 - z, -3.7 - y) (HX = 2).
 */
import * as THREE from 'three';
import { PAL, VEHICLE_SIZE, type MachineDef } from '../core/types';
import { PartBuilder, type V2, type V3 } from '../gfx/build';
import { backOut, elasticLite, inOutCubic, inOutQuad, linear, outBack, outCubic, ratchet, sstep } from '../core/ease';
import { noise1 } from '../core/rng';
import { BaseRig } from './rig';

const VIO = PAL.paint.fathom, VIO_D = PAL.paintDark.fathom, GM = PAL.gunmetal, ST = PAL.steel, GD = PAL.gold;
const GLW = PAL.glow.fathom, GREY = 0xc8c3d4, GREY_D = 0x9a94aa;
const HX = 2.0;
const HOVER = VEHICLE_SIZE.fathom.hover;
const SWING_V: V3 = [-HX, HOVER + 2.4, -3.7];
const TAU = Math.PI * 2;
// fingers: x position on the palm, segment lengths (pinky toward the body at -x, index at +x next to the thumb)
const FINGERS: { x: number; L: [number, number, number] }[] = [
  { x: -1.12, L: [0.7, 0.58, 0.46] }, { x: -0.37, L: [0.84, 0.68, 0.52] }, { x: 0.37, L: [0.9, 0.72, 0.55] }, { x: 1.12, L: [0.84, 0.68, 0.52] },
];
const CURL = [-72, -88, -70];

class Fathom extends BaseRig {
  private swing!: THREE.Group;
  private roll!: THREE.Group;
  private props: THREE.Object3D[] = [];
  private fingers: THREE.Object3D[][] = [];
  private thumb: THREE.Object3D[] = [];
  private gripK = 0;

  constructor() {
    super('fathom', ['armL']);
    const swing = (this.swing = this.pivot('swing', this.root, SWING_V, [-90, 0, 0]));
    const roll = (this.roll = this.pivot('roll', swing, [HX, 0, 0], [0, 180, 0]));
    const shoulder = this.pivot('shoulder', roll, [-HX, 0, 0]);

    // ---------------- upper arm = rear hull + tail stock ----------------
    const up = new PartBuilder(VIO);
    up.box([4.3, 6.0, 4.8], { at: [HX, -1.4, 0], bevel: 0.75, taper: [0.72, 0.78] });
    up.box([3.0, 0.9, 3.2], { at: [HX, 1.9, 0], c: VIO_D, bevel: 0.3, taper: [0.8, 0.8] }); // tail stock
    up.box([1.6, 0.5, 1.6], { at: [HX, 2.4, 0], c: GM, bevel: 0.12 });
    // back (vehicle deck): raised spine with gold rail and vents
    up.box([2.2, 5.4, 0.5], { at: [HX, -1.6, -2.4], c: VIO_D, bevel: 0.16, taper: [0.8, 1] });
    up.box([0.18, 5.2, 0.18], { at: [HX - 1.0, -1.6, -2.7], c: GD, bevel: 0.04 });
    up.box([0.18, 5.2, 0.18], { at: [HX + 1.0, -1.6, -2.7], c: GD, bevel: 0.04 });
    up.vent(1.4, 0.9, { at: [HX, 0.2, -2.68], rot: [0, 180, 0], n: 3 });
    // front (vehicle belly): thruster pads glowing
    up.box([3.2, 5.0, 0.4], { at: [HX, -1.6, 2.38], c: VIO_D, bevel: 0.12 });
    up.plate([2.6, 4.4, 0.3], { at: [HX, -1.6, 2.55], inset: 0.3 });
    up.box([0.18, 4.2, 0.14], { at: [HX, -1.6, 2.86], c: GD, bevel: 0.04 });
    for (const y of [0.2, -3.4]) for (const x of [-0.75, 0.75]) {
      up.cyl(0.3, 0.2, { axis: 'z', at: [HX + x, y, 2.78], c: GM, seg: 14 });
      up.cyl(0.2, 0.06, { axis: 'z', at: [HX + x, y, 2.9], c: GLW, glow: 1, seg: 14 });
    }
    up.vent(1.4, 1.2, { at: [HX, -1.6, 2.8], n: 4 });
    for (const s of [1, -1]) {
      const X = HX + s * 2.18, ry = s * 90;
      // portholes row (vehicle upper flank) and big ports (vehicle mid flank)
      for (let i = 0; i < 5; i++) {
        up.torus(0.26, 0.07, { at: [X, 0.6 - i * 0.95, -1.0], rot: [0, ry, 0], c: GD, seg: 14 });
        up.cyl(0.24, 0.05, { axis: 'x', at: [X - s * 0.02, 0.6 - i * 0.95, -1.0], c: 0x2a1840, glow: 0.35, seg: 12 });
      }
      for (const y of [-0.6, -3.0]) {
        up.cyl(0.62, 0.36, { axis: 'x', at: [X - s * 0.05, y, 0.65], c: GM, seg: 18 });
        up.socket(0.56, { at: [X + s * 0.14, y, 0.65], rot: [0, ry, 0] });
      }
      up.box([0.14, 5.4, 0.16], { at: [X + s * 0.02, -1.6, 1.55], c: GD, bevel: 0.04 });
      up.box([0.14, 0.16, 4.2], { at: [X + s * 0.02, -4.1, 0], c: GD, bevel: 0.04 });
      if (s === 1) up.star(0.42, 0.14, { at: [X + 0.08, -1.8, -1.0], rot: [0, 90, 0] });
      // ducted props beside the tail stock
      up.cyl(0.62, 0.9, { at: [HX + s * 1.9, 1.75, -0.7], c: VIO_D, seg: 18, open: true });
      up.cyl(0.55, 0.85, { at: [HX + s * 1.9, 1.75, -0.7], c: GM, seg: 18, open: true });
      up.torus(0.6, 0.08, { at: [HX + s * 1.9, 2.2, -0.7], rot: [90, 0, 0], c: GD, seg: 18 });
      up.box([0.6, 0.4, 0.4], { at: [HX + s * 1.2, 1.75, -0.7], c: GM, bevel: 0.08 });
    }
    up.cyl(1.0, 0.4, { axis: 'x', at: [HX - 2.0, 0, 0], c: GM, seg: 18 }); // shoulder socket on the inner flank
    up.socket(1.0, { at: [HX - 2.22, 0, 0], rot: [0, -90, 0] });
    this.mesh('upper', up, shoulder);
    for (const s of [1, -1] as const) {
      const pr = new PartBuilder(GD);
      for (let i = 0; i < 4; i++) pr.box([0.95, 0.06, 0.26], { rot: [0, i * 45, 14], c: i % 2 ? GD : PAL.goldHot, bevel: 0.02 });
      pr.cyl(0.16, 0.2, { c: GM, seg: 10 });
      this.props.push(this.mesh(s === 1 ? 'propL' : 'propR', pr, shoulder, [HX + s * 1.9, 1.75, -0.7]));
    }

    // plug toward the core (retracted inside the hull in vehicle mode)
    const pg = new PartBuilder(GM);
    pg.cyl(0.78, 1.3, { axis: 'x', at: [-0.55, 0, 0], seg: 18 });
    pg.cyl(0.9, 0.2, { axis: 'x', at: [-0.2, 0, 0], c: GD, seg: 18 });
    pg.cyl(0.86, 0.14, { axis: 'x', at: [-0.85, 0, 0], c: GD, seg: 18 });
    pg.cyl(0.5, 0.16, { axis: 'x', at: [-1.15, 0, 0], c: ST, seg: 14 });
    pg.torus(0.48, 0.05, { at: [-1.22, 0, 0], rot: [0, 90, 0], c: PAL.goldHot, glow: 1 });
    const plug = this.mesh('plug', pg, shoulder, [1.6, 0, 0]);

    // conning tower (vehicle top = docked back), retracts into the hull
    const tw = new PartBuilder(VIO);
    tw.box([1.5, 2.0, 1.5], { at: [0, 0, -0.75], bevel: 0.2, taper: [0.85, 0.8] });
    tw.box([1.7, 0.18, 0.3], { at: [0, 0.4, -1.45], c: GD, bevel: 0.04 });
    tw.vent(0.9, 0.4, { at: [0, -0.5, -1.3], rot: [0, 180, 0], n: 2 });
    tw.cyl(0.13, 1.4, { axis: 'z', at: [0, 0.3, -2.1], c: GM, seg: 10 });
    tw.cyl(0.17, 0.12, { axis: 'z', at: [0, 0.3, -1.75], c: GD, seg: 10 });
    tw.box([0.34, 0.6, 0.34], { at: [0, 0.0, -2.8], c: GM, bevel: 0.06 });
    tw.cyl(0.2, 0.08, { axis: 'y', at: [0, -0.32, -2.8], c: GLW, glow: 1, seg: 10 });
    tw.sphere(0.22, { at: [0.45, 0.6, -1.55], c: GD, seg: 10 });
    tw.sphere(0.18, { at: [-0.45, 0.6, -1.55], c: GD, seg: 10 });
    tw.cyl(0.04, 0.8, { axis: 'z', at: [0.3, 0.75, -1.9], c: GM, seg: 5 });
    const tower = this.mesh('tower', tw, shoulder, [HX, -2.3, -2.3]);

    // flukes: a pauldron over the shoulder when docked (authored flat in XZ, chord along z)
    const flukes: THREE.Object3D[] = [];
    for (const s of [1, -1] as const) {
      const fk = new PartBuilder(VIO);
      const pts: V2[] = ([[0, -1.1], [1.2, -1.55], [2.3, -1.75], [2.75, -1.2], [2.6, 0.2], [2.1, 1.2], [1.0, 1.3], [0, 1.1]] as V2[]).map(([x, z]) => [x * 0.86, z * 1.05] as V2);
      fk.prism(pts, 0.36, { axis: 'y', scale: [s, 1, 1] });
      fk.tube(pts.slice(1, 7).map(([x, z]) => [s * x, 0.12, z] as V3), 0.08, { c: GD, radial: 5 });
      fk.box([1.8, 0.14, 0.14], { at: [s * 1.2, 0.2, 0], c: VIO_D, bevel: 0.04 });
      fk.cyl(0.42, 0.7, { axis: 'z', at: [0, 0, 0], c: GM, seg: 12 });
      fk.bolts([s * 0.6, 0.2, -0.8], [s * 0.6, 0.2, 0.8], 3, { dir: 'y' });
      flukes.push(this.mesh(s === 1 ? 'flukeL' : 'flukeR', fk, shoulder, [HX + s * 0.35, 2.4, 0], [-90, 0, s * 22]));
    }

    // ---------------- forearm = whale head ----------------
    const elbow = this.pivot('elbow', shoulder, [HX, -4.4, 0]);
    const fo = new PartBuilder(VIO);
    fo.box([4.4, 4.2, 4.8], { at: [0, -2.1, 0], rot: [0, 0, 180], bevel: 0.8, taper: [0.86, 0.86] });
    fo.box([3.6, 3.4, 0.3], { at: [0, -2.15, -2.45], c: VIO_D, bevel: 0.12 }); // brow plate (vehicle top of the head)
    fo.box([0.2, 3.1, 0.2], { at: [0, -2.15, -2.62], c: GD, bevel: 0.05 });
    fo.box([4.0, 0.3, 0.6], { at: [0, -0.15, -2.2], c: GD, bevel: 0.08 });
    for (const s of [1, -1]) {
      // glowing slit eyes on the flanks near the bow
      fo.box([0.12, 1.0, 0.24], { at: [s * 2.12, -3.1, -1.2], rot: [s * 18, 0, 0], c: GLW, glow: 1, bevel: 0.03 });
      fo.box([0.18, 1.3, 0.3], { at: [s * 2.08, -3.0, -1.5], rot: [s * 18, 0, 0], c: VIO_D, bevel: 0.05 });
      fo.vent(1.0, 0.6, { at: [s * 2.12, -1.4, -0.9], rot: [0, s * 90, 0], n: 3 });
      fo.box([0.14, 3.8, 0.16], { at: [s * 2.1, -2.1, 1.4], c: GD, bevel: 0.04 });
      fo.cyl(0.4, 0.3, { axis: 'x', at: [s * 2.1, -0.6, 1.2], c: ST, seg: 12 }); // fin hinge boss
    }
    fo.box([3.7, 0.08, 3.5], { at: [0, -4.2, -0.6], c: PAL.rubber, bevel: 0.02 }); // bow cavity behind the doors
    fo.cyl(0.65, 0.5, { axis: 'x', at: [0, -3.8, 0.9], c: GM, seg: 14 }); // cannon trunnion
    this.mesh('fore', fo, elbow);

    // throat plates (grey, grooved): the front of the forearm, slide down as a cuff
    const jw = new PartBuilder(GREY);
    jw.box([3.9, 3.0, 0.5], { at: [0, -1.6, 0], bevel: 0.2 });
    for (let i = 0; i < 7; i++) jw.box([0.13, 2.75, 0.14], { at: [-1.5 + i * 0.5, -1.62, 0.27], c: GREY_D, bevel: 0.04 });
    jw.box([4.1, 0.24, 0.6], { at: [0, -0.05, 0], c: GD, bevel: 0.06 });
    jw.box([0.24, 3.0, 0.6], { at: [2.0, -1.6, 0], c: GD, bevel: 0.06 });
    jw.box([0.24, 3.0, 0.6], { at: [-2.0, -1.6, 0], c: GD, bevel: 0.06 });
    jw.box([4.1, 0.2, 0.6], { at: [0, -3.12, 0], c: GD, bevel: 0.06 });
    for (const s of [1, -1]) {
      jw.box([0.4, 3.0, 1.6], { at: [s * 2.0, -1.6, -0.75], bevel: 0.14 });
      for (let i = 0; i < 3; i++) jw.box([0.12, 2.7, 0.1], { at: [s * 2.22, -1.62, -0.25 - i * 0.45], c: GREY_D, bevel: 0.03 });
      jw.box([0.5, 0.2, 1.7], { at: [s * 2.05, -0.05, -0.75], c: GD, bevel: 0.05 });
      jw.box([0.5, 0.2, 1.7], { at: [s * 2.05, -3.12, -0.75], c: GD, bevel: 0.05 });
    }
    const jaw = this.mesh('jaw', jw, elbow, [0, -0.1, 2.45]);

    // bow doors (grey with gold ports) on the nose = the bottom of the forearm, hinged at the flanks
    const doors: THREE.Object3D[] = [];
    for (const s of [1, -1] as const) {
      const d = new PartBuilder(GREY);
      d.box([2.05, 0.4, 3.6], { at: [-s * 1.02, -0.2, 0], bevel: 0.12 });
      d.box([2.1, 0.12, 3.7], { at: [-s * 1.02, -0.05, 0], c: GD, bevel: 0.04 });
      d.frame([-s * 1.0, -0.42, 0.2], [90, 0, 0], () => {
        d.torus(0.42, 0.09, { c: GD, seg: 16 });
        d.cyl(0.36, 0.08, { axis: 'z', c: GREY_D, seg: 14 });
        d.bolts([0, 0, 0.05], [0, 0, 0.05], 1, { r: 0.05, ring: 6, ringR: 0.42 });
      });
      d.box([0.1, 0.06, 3.2], { at: [-s * 0.1, -0.42, 0], c: GREY_D, bevel: 0.02 });
      doors.push(this.mesh(s === 1 ? 'bowL' : 'bowR', d, elbow, [s * 1.95, -4.25, -0.6]));
    }

    // cannon: stowed lying in the bow pointing back, swings down through the open bow to point forward
    const cannon = this.pivot('cannon', elbow, [0, -3.85, 0.9], [180, 0, 0]);
    const cn = new PartBuilder(GM);
    cn.cyl(0.55, 1.2, { axis: 'z', at: [0, 0, 0.4], seg: 16 });
    cn.cyl(0.62, 0.2, { axis: 'z', at: [0, 0, 0.1], c: GD, seg: 16 });
    cn.cyl(0.46, 0.9, { axis: 'z', at: [0, 0, 1.3], c: VIO_D, seg: 16 });
    cn.cyl(0.6, 0.3, { axis: 'z', at: [0, 0, 1.8], c: GD, seg: 18 });
    cn.cyl(0.4, 0.06, { axis: 'z', at: [0, 0, 1.94], c: GLW, glow: 1, seg: 18 });
    cn.torus(0.5, 0.06, { at: [0, 0, 1.97], c: PAL.goldHot, glow: 1, seg: 20 });
    cn.cyl(0.26, 0.1, { axis: 'z', at: [0, 0, 1.92], c: 0xffffff, glow: 1, seg: 12 });
    for (let i = 0; i < 4; i++) cn.box([0.1, 0.1, 0.8], { at: [Math.cos(i * 1.571) * 0.5, Math.sin(i * 1.571) * 0.5, 1.3], c: GD, bevel: 0.02 });
    this.mesh('cannonBarrel', cn, cannon);

    // pectoral fins: on rams, swing wide, then fold flat down the forearm (docked: pointing down)
    const fins: THREE.Object3D[] = [];
    for (const s of [1, -1] as const) {
      const n = s === 1 ? 'L' : 'R';
      const fh = this.pivot(`fin${n}`, elbow, [s * 2.35, -0.6, 1.2], [0, -s * 22, -s * 62]);
      const fn = new PartBuilder(VIO);
      const pts: V2[] = [[0.75, 0], [-0.75, 0], [-1.0, 1.4], [-0.6, 3.3], [-0.1, 3.75], [0.45, 2.6]];
      fn.prism(pts, 0.26, { axis: 'x', at: [-s * 0.15, 0, 0] });
      fn.tube([[-s * 0.15, 0.1, -0.85], [-s * 0.15, 1.4, -1.02], [-s * 0.15, 3.3, -0.62], [-s * 0.15, 3.78, -0.1]], 0.07, { c: GD, radial: 5 });
      fn.box([0.32, 2.4, 0.18], { at: [-s * 0.15, 1.5, 0.05], c: VIO_D, bevel: 0.05 });
      fn.cyl(0.36, 0.5, { axis: 'x', at: [0, 0, 0], c: GM, seg: 12 });
      this.mesh(`finBlade${n}`, fn, fh);
      fins.push(fh);
      this.piston(elbow, [s * 2.3, -0.15, 2.05], fh, [-s * 0.15, 1.6, 0.55], { r: 0.15, sleeve: 1.7, rod: 1.9 }, `finRam${n}`);
    }

    // ---------------- wrist + hand (palm faces +Z, thumb outward at +X) ----------------
    const wrist = this.pivot('wrist', elbow, [0, -0.9, -0.55]);
    const pm = new PartBuilder(GM);
    pm.cyl(0.9, 0.55, { at: [0, -0.12, 0], seg: 18 });
    pm.cyl(1.0, 0.16, { at: [0, -0.05, 0], c: GD, seg: 18 });
    pm.box([3.0, 2.0, 1.0], { at: [0, -1.3, 0], bevel: 0.16, taper: [0.92, 1] });
    pm.box([2.9, 1.85, 0.3], { at: [0, -1.3, -0.55], c: VIO, bevel: 0.12 }); // back of the hand armour
    pm.box([0.16, 1.6, 0.14], { at: [0, -1.3, -0.72], c: GD, bevel: 0.04 });
    pm.box([3.1, 0.36, 0.55], { at: [0, -2.18, -0.35], c: GD, bevel: 0.08 }); // knuckle guard
    pm.cyl(0.72, 0.1, { axis: 'z', at: [0, -1.3, 0.52], c: VIO_D, seg: 20 }); // palm emitter
    pm.cyl(0.46, 0.06, { axis: 'z', at: [0, -1.3, 0.58], c: GLW, glow: 0.85, seg: 18 });
    pm.torus(0.6, 0.05, { at: [0, -1.3, 0.58], c: GD, seg: 20 });
    pm.box([0.7, 1.0, 0.8], { at: [1.4, -0.85, 0.05], c: VIO_D, bevel: 0.12 }); // thumb root
    const palm = this.mesh('palm', pm, wrist);
    FINGERS.forEach((fg, i) => {
      const segs: THREE.Object3D[] = [];
      let parent: THREE.Object3D = palm;
      fg.L.forEach((L, j) => {
        const b = new PartBuilder(GM);
        b.box([0.6, L, 0.56], { at: [0, -L / 2, 0], bevel: 0.08 });
        b.box([0.66, L * 0.86, 0.24], { at: [0, -L / 2, -0.24], c: j === 2 ? VIO_D : VIO, bevel: 0.07, taper: j === 2 ? [0.75, 0.8] : [1, 1] });
        b.cyl(0.27, 0.64, { axis: 'x', c: GD, seg: 10 });
        const at: V3 = j === 0 ? [fg.x, -2.3, 0] : [0, -fg.L[j - 1], 0];
        segs.push((parent = this.mesh(`finger${i}${'abc'[j]}`, b, parent, at)));
      });
      this.fingers.push(segs);
    });
    for (const [j, L] of [[0, 0.8], [1, 0.62]] as const) {
      const b = new PartBuilder(GM);
      b.box([0.62, L, 0.58], { at: [0, -L / 2, 0], bevel: 0.08 });
      b.box([0.24, L * 0.85, 0.62], { at: [0.24, -L / 2, -0.02], c: VIO, bevel: 0.06 });
      b.cyl(0.28, 0.64, { axis: 'x', c: GD, seg: 10 });
      this.thumb.push(this.mesh(j === 0 ? 'thumbA' : 'thumbB', b, j === 0 ? palm : this.thumb[0], j === 0 ? [1.5, -1.15, 0.12] : [0, -L - 0.18, 0]));
    }

    // ---------------- pistons ----------------
    for (const [d, s] of [[doors[0], 1], [doors[1], -1]] as const) {
      this.piston(elbow, [s * 1.3, -3.2, -1.9], d, [-s * 1.2, -0.25, -1.3], { r: 0.13, sleeve: 0.9, rod: 1.0 }, s === 1 ? 'bowRamL' : 'bowRamR');
    }

    // ---------------- fold to ARM L ----------------
    this.fold('armL', {
      duration: 1.6,
      cues: [
        { u: 0.04, cue: 'servo', opts: { dur: 0.4, pitch: 0.8 }, part: 'roll' },
        { u: 0.1, cue: 'ratchet', part: 'tower' },
        { u: 0.14, cue: 'hydraulic', part: 'finL', fx: 'steam' },
        { u: 0.24, cue: 'servo', opts: { dur: 0.5, pitch: 0.7 }, part: 'swing' },
        { u: 0.44, cue: 'clank', opts: { size: 0.6 }, part: 'flukeL', fx: 'sparks' },
        { u: 0.48, cue: 'hydraulic', part: 'bowL', fx: 'steam' },
        { u: 0.56, cue: 'servo', opts: { dur: 0.3, pitch: 1.2 }, part: 'cannon' },
        { u: 0.62, cue: 'slide', part: 'wrist' },
        { u: 0.7, cue: 'ratchet', part: 'palm' },
        { u: 0.78, cue: 'slide', part: 'plug' },
        { u: 0.9, cue: 'clank', opts: { size: 1 }, part: 'elbow', fx: 'sparks' },
      ],
    }, (f) => {
      // props spin down (overrides the drive spin)
      f.span(0, 0.22, (k) => { const a = (1 - k) * (1 - k) * 3 * TAU; for (const p of this.props) p.rotation.y = a; }, linear);
      // 0. anticipation: a dip and a nose-up
      f.to(swing, 0.0, 0.08, { dp: [0, -0.35, 0], r: [-97, 0, 0] }, inOutQuad);
      // 1. barrel roll: throat up
      f.to(roll, 0.06, 0.3, { r: [0, 0, 0] }, backOut(1.15));
      // 2. conning tower ratchets down into the hull
      f.to(tower, 0.08, 0.26, { dp: [0, 0, 2.2] }, ratchet(4, outCubic));
      // 3. fins swing wide on their rams
      fins.forEach((h, i) => { const s = i ? -1 : 1; f.to(h, 0.12, 0.3, { r: [0, -s * 8, -s * 112] }, backOut(1.4)); });
      // 4. pitch nose-down until it hangs from the tail; the root lands on the shoulder anchor
      f.to(swing, 0.22, 0.56, { r: [0, 0, 0] }, backOut(1.3));
      f.to(swing, 0.2, 0.56, { p: [0, 0, 0] }, inOutCubic);
      // 5. flukes turn flat over the shoulder, then clamp down
      flukes.forEach((k, i) => {
        const s = i ? -1 : 1;
        f.to(k, 0.3, 0.44, { r: [0, 0, s * 10] }, outCubic);
        f.to(k, 0.44, 0.56, { r: [0, 0, -s * 24] }, elasticLite(0.15, 2));
      });
      // 6. fins sweep down and lie flat along the forearm
      fins.forEach((h, i) => { const s = i ? -1 : 1; f.to(h, 0.38, 0.56, { r: [0, 0, -s * 180] }, backOut(1.2)); });
      // 7. bow doors swing open, the cannon swings down through the bow and locks pointing forward
      doors.forEach((d, i) => { const s = i ? -1 : 1; f.to(d, 0.44, 0.56, { r: [0, 0, s * 88] }, outBack); });
      f.to(cannon, 0.52, 0.66, { r: [0, 0, 0] }, backOut(1.5));
      // 8. throat plates pop out to let the cannon past, then slam back
      f.to(jaw, 0.4, 0.48, { dp: [0, 0.0, 0.35] }, outCubic);
      f.to(jaw, 0.62, 0.74, { p: [0, -0.1, 2.45] }, elasticLite(0.15, 2));
      // 9. the wrist drops out of the bow, the hand unfolds (fingers in onFold)
      f.to(wrist, 0.58, 0.72, { p: [0, -4.55, -0.55] }, outBack);
      // 10. plug extends toward the core
      f.to(plug, 0.72, 0.84, { p: [0, 0, 0] }, outBack);
      // 11. the elbow flexes and locks
      f.to(elbow, 0.82, 0.88, { r: [10, 0, 0] }, outCubic);
      f.to(elbow, 0.88, 0.97, { r: [0, 0, 0] }, backOut(2));
      f.span(0, 1, (_k, u) => this.updateHand(u), linear);
    });
    this.finish();
  }

  /** Finger and thumb curl from the fold (stowed fist -> wave open with a slight overextension) and the grip. */
  private updateHand(u: number): void {
    const bo = backOut(1.8);
    this.fingers.forEach((segs, i) => {
      const t = sstep(0.64 + i * 0.035, 0.8 + i * 0.035, u);
      const fold = 1 - bo(t);
      const c = fold + (1 - fold) * this.gripK;
      const splay = (1 - Math.max(0, c)) * (i - 1.5) * 5 * sstep(0.7, 0.9, u);
      segs.forEach((m, j) => { m.rotation.set((CURL[j] * c * Math.PI) / 180, 0, j === 0 ? (splay * Math.PI) / 180 : 0); });
    });
    const t = sstep(0.62, 0.78, u);
    const fold = 1 - bo(t);
    const c = fold + (1 - fold) * this.gripK;
    const D = Math.PI / 180;
    this.thumb[0].rotation.set(-60 * c * D, 0, (32 - 52 * c) * D);
    this.thumb[1].rotation.set(-45 * c * D, 0, (6 - 40 * c) * D);
  }

  setGrip(k: number): void {
    this.gripK = Math.min(1, Math.max(0, k));
    this.updateHand(this.u);
    this.root.updateMatrixWorld(true);
  }

  protected onDrive(_dt: number, speed: number, t: number): void {
    // hover on the mist: slow bob and wallow, props spin (pure functions of t; setFold resets them)
    const sp = Math.min(1, Math.abs(speed) / 12);
    this.swing.position.y = SWING_V[1] + Math.sin(t * 1.3) * 0.12 + noise1(t * 0.8, 11) * 0.06;
    this.swing.rotation.x = (-90 + sp * 2.5 + Math.sin(t * 0.9) * 0.8) * Math.PI / 180;
    this.roll.rotation.y = Math.PI + noise1(t * 0.5, 13) * 0.03;
    for (const p of this.props) p.rotation.y = t * (14 + 10 * sp);
  }
}

export default { id: 'fathom', create: () => new Fathom() } satisfies MachineDef;
