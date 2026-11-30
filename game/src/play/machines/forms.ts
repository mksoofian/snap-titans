/**
 * R13 standing forms (standing forms owner, 29 Nov). The Tripo whole models are single welded skins, so a standing form
 * is the machine's own code-built modules re-seated and folded into a walker (no new parts; hinged pieces bend at
 * their hinges). The change itself is the show: on the press the whole model is swapped for the modules under a flash
 * and each module swings to its standing seat on an arc (eased, with overshoot), one after another, a clank as each
 * one seats; back to the vehicle the same in reverse, ending on the whole model.
 *
 * STAND: per module key its standing seat in the CHASSIS frame (ground origin, faces +Z; Euler degrees, order YXZ like
 * VEHICLES), the knee for hinged pieces, and a ROLE: the legs swing about their hips, the arms / head / tail turn
 * about their own pivots, and the whole upper body (body + arms + head + tail) leans, twists and lunges about the
 * hips. POSES: per machine key frames for the melee (u 0..1 over the whole move) and the alternate attack's recoil.
 * MELEE: the game's timing for each melee (hits at u, reach, damage, the effect on the Ridgeback).
 */
import * as THREE from 'three';
import type { MachineId } from '../types';

export type Role = 'body' | 'base' | 'legL' | 'legR' | 'armL' | 'armR' | 'head' | 'tail' | LowRole;
/** consistency pass (cast=mil): the lower limb segments (forearms, shins), each bent about its own joint (elbow, knee)
 *  on top of its parent limb's transform; Pose channels el / er (forearms) and kl / kr (shins) */
export type LowRole = 'foreL' | 'foreR' | 'shinL' | 'shinR';
/** a lower segment's joint in the CHASSIS frame of the standing pose, the limb it hangs from, the bend axis (x: pitch,
 *  the usual elbow / knee; z: a wing flap) and the sign of the channel on that axis */
export interface Joint { at: [number, number, number]; parent: Role; axis: 'x' | 'z'; sign: number }
/** scale: the module shrinks to it while standing (the standing form's own detail does the rest); hide: the module is
 *  hidden once seated (its job is taken by the standing detail) */
export interface Seat { pos: [number, number, number]; rot: [number, number, number]; knee?: number; role: Role; scale?: number; hide?: boolean }
export interface FormDef {
  seats: Record<string, Seat>;
  /** hip centre (body pivot), hips of the legs, shoulders / neck / tail root (chassis frame) */
  hip: [number, number, number];
  pivots: Partial<Record<Role, [number, number, number]>>;
  /** walk: leg swing (deg), body bob (m), sway roll (deg); footfalls per cycle = 2 */
  swing: number; bob: number; sway: number;
  /** standing height to frame the camera on (m) */
  mid: number;
  /** the standing stance itself, on top of the seats (arms forward, a hunch) */
  rest?: Partial<Pose>;
  /** consistency pass (cast=mil): elbows / knees; the roles that stand on the ground (legs: never ride the upper body;
   *  default legL / legR); the leg length for the walk's stride (m, hip to ground) */
  joints?: Partial<Record<LowRole, Joint>>;
  ground?: Role[];
  legLen?: number;
}

const R = (pos: [number, number, number], rot: [number, number, number], role: Role, knee?: number, scale?: number, hide?: boolean): Seat => ({ pos, rot, role, knee, scale, hide });

export const FORMS: Record<MachineId, FormDef> = {
  // upright fox (art pass 29 Nov): bogies as digitigrade legs (wheel calves), the hull shrunk and stood up as the back
  // plate behind a purpose-built chest, the roof mask as a shoulder cannon, a fox head on a neck, clawed arms, the nine
  // tails fanned up behind the shoulders on their one rack like a fan
  KITSUNE: {
    seats: {
      'kit.bogie#0': R([-1.85, 2.45, -0.35], [-97, 0, 4], 'shinR', 40),
      'kit.bogie#1': R([1.85, 2.45, -0.35], [-97, 0, -4], 'shinL', 40),
      'kit.core#0': R([0, 7.35, -1.05], [-82, 180, 0], 'body', 0, 0.68),
      'kit.mask#0': R([2.45, 9.75, -0.35], [0, 0, -8], 'body', 0, 0.55),
      'kit.tail#0': R([0, 8.9, -2.0], [52, 0, 0], 'tail', 0, 0.9),
    },
    hip: [0, 4.7, 0.6], pivots: { legL: [1.85, 4.7, 0.9], legR: [-1.85, 4.7, 0.9], armL: [2.3, 8.7, 0.45], armR: [-2.3, 8.7, 0.45], head: [0, 9.25, 0.75], tail: [0, 8.6, -1.7] },
    rest: { bp: 9, al: -14, ar: -22, alr: -6, arr: 6, hp: -8, ll: -8, lr: 7 },
    swing: 22, bob: 0.3, sway: 3, mid: 6.5,
  },
  // horned brawler (art pass 29 Nov): hunched gorilla stance. The tracks are the legs (knee bent, standing detail
  // adds thigh armour and dozer-toe feet), the hull shrunk and stood up as a barrel chest, a low bull head between the
  // shoulders with the two horn rams curving up and out, the blades as forearm shields down the outside of huge
  // fists, the stack mortars upright on the shoulders as twin exhaust stacks
  BEHEMOTH: {
    seats: {
      'beh.track#0': R([-2.55, 2.8, -0.6], [-98, 0, 5], 'shinR', 34, 0.62),
      'beh.track#1': R([2.55, 2.8, -0.6], [-98, 0, -5], 'shinL', 34, 0.62),
      'beh.core#0': R([0, 7.05, -0.7], [-78, 180, 0], 'body', 0, 0.7),
      'beh.blade#0': R([-3.95, 5.15, 1.25], [0, 90, 64], 'foreR', 0, 0.85),
      'beh.blade#1': R([3.95, 5.15, 1.25], [0, 90, 64], 'foreL', 0, 0.85),
      'beh.horn#0': R([-0.95, 9.55, 2.0], [-38, -24, 0], 'head', 0, 0.85),
      'beh.horn#1': R([0.95, 9.55, 2.0], [-38, 24, 0], 'head', 0, 0.85),
      'beh.mortar#0': R([-2.25, 10.0, -1.35], [-8, 0, 6], 'body', 0, 0.8),
      'beh.mortar#1': R([2.25, 10.0, -1.35], [-8, 0, -6], 'body', 0, 0.8),
    },
    hip: [0, 4.8, -0.3], pivots: { legL: [2.4, 4.8, -0.3], legR: [-2.4, 4.8, -0.3], armL: [3.3, 8.6, 0.2], armR: [-3.3, 8.6, 0.2], head: [0, 8.7, 1.0] },
    rest: { bp: 12, al: -10, ar: -16, alr: -4, arr: 4, hp: -10, ll: -6, lr: 8 },
    swing: 14, bob: 0.35, sway: 4, mid: 6,
  },
  // long-armed crane giant (art pass 29 Nov): the cab and winch shrunk and stood up as the torso under a broad shoulder
  // yoke, the boom as the huge right arm hanging forward with the grab as its hand (knuckles near the ground), a
  // short left arm ending in a crane hook, the outriggers as the shins of thick legs on outrigger pad feet, the
  // carriage stood up on the back as a wheeled back plate, a crane-cab head with a visor
  LADON: {
    seats: {
      'lad.carriage#0': R([0, 7.0, -1.75], [-90, 0, 0], 'body', 0, 0.62),
      'lad.stab#0': R([-1.9, 1.75, 0.3], [113, 0, 0], 'shinR', 0, 0.62),
      'lad.stab#1': R([1.9, 1.75, 0.3], [113, 0, 0], 'shinL', 0, 0.62),
      'lad.core#0': R([0, 7.3, -0.35], [-90, 180, 0], 'body', 0, 0.66),
      'lad.boom#0': R([-3.0, 7.0, 2.2], [45, 0, 0], 'armR', 0, 0.7),
      'lad.grab#0': R([-3.0, 3.15, 5.2], [66, 0, 0], 'foreR', 0, 0.62),
    },
    hip: [0, 4.6, 0], pivots: { legL: [1.7, 4.6, 0], legR: [-1.7, 4.6, 0], armL: [2.85, 9.2, -0.1], armR: [-2.95, 9.4, -0.1], head: [0, 10.0, -0.1] },
    rest: { bp: 7, ar: 6, al: -16, alr: -8, hp: -4 },
    swing: 10, bob: 0.25, sway: 2.5, mid: 7,
  },
  // winged walker (art pass 29 Nov): bird legs with talons (standing detail), the fan pods as hip engines, the cockpit
  // pod shrunk and leaning forward as the torso behind a gold breast plate, an eagle head with a hooked beak, the rotor
  // folded across the back as the wing bar with feather plates hanging off it, the tail boom down behind as the tail
  PHOENIX: {
    seats: {
      'phx.fan#0': R([-1.55, 3.75, -0.1], [-15, 0, 0], 'legR', 0, 0.85),
      'phx.fan#1': R([1.55, 3.75, -0.1], [-15, 0, 0], 'legL', 0, 0.85),
      'phx.core#0': R([0, 5.3, 0.05], [-58, 0, 0], 'body', 0, 0.62),
      'phx.gun#0': R([0, 4.45, 1.55], [-4, 0, 0], 'body', 0, 0.8),
      'phx.rotor#0': R([0, 6.75, -0.95], [16, 0, 0], 'armL', 0, 0.78),
      'phx.tail#0': R([0, 3.0, -2.6], [-28, 0, 0], 'tail', 0, 0.72),
    },
    hip: [0, 3.6, 0.2], pivots: { legL: [1.0, 3.6, 0.2], legR: [-1.0, 3.6, 0.2], armL: [0, 6.75, -0.95], tail: [0, 3.6, -0.9], head: [0, 7.0, 1.25] },
    rest: { bp: 6, hp: -6 },
    swing: 26, bob: 0.22, sway: 5, mid: 5,
  },
  // shell-backed turtle (art pass 29 Nov): the hull shrunk as the body, the shell wings closed over it as a peaked
  // carapace, four sturdy legs: the cradle halves stood up as the forelegs, the stern pods as the hind legs (driven as
  // the 'arm' roles so the gait trots diagonally), standing detail adds thighs, plated elephant feet, a beaked head
  // around the bow cannon on a ringed neck, and a short tail
  ASPIDOCHELONE: {
    seats: {
      'asp.cradle#0': R([-2.85, 2.25, 3.0], [-90, 0, 6], 'legR', 0, 0.5),
      'asp.cradle#1': R([2.85, 2.25, 3.0], [-90, 0, -6], 'legL', 0, 0.5),
      'asp.core#0': R([0, 4.6, 0], [-4, 0, 0], 'body', 0, 0.8),
      'asp.gun#0': R([0, 4.55, 6.75], [-8, 0, 0], 'head', 0, 0.85),
      'asp.gun#1': R([0, 9.0, -1.4], [0, 0, 0], 'body', 0, 0.75),
      'asp.stern#0': R([-2.7, 1.45, -3.4], [-90, 0, 6], 'foreR', 0, 0.85),
      'asp.stern#1': R([2.7, 1.45, -3.4], [-90, 0, -6], 'foreL', 0, 0.85),
      'asp.wing#0': R([-2.0, 7.05, -0.3], [0, 0, 30], 'body', 0, 0.92),
      'asp.wing#1': R([2.0, 7.05, -0.3], [0, 0, -30], 'body', 0, 0.92),
    },
    hip: [0, 4.4, 0], pivots: { legL: [2.85, 4.1, 3.0], legR: [-2.85, 4.1, 3.0], armL: [2.7, 3.6, -3.4], armR: [-2.7, 3.6, -3.4], head: [0, 4.6, 4.6], tail: [0, 3.8, -4.8] },
    rest: { bp: -2, hp: -4 },
    swing: 12, bob: 0.2, sway: 2, mid: 5,
  },
};


// consistency pass (cast=mil): elbows and knees for all five (two-segment limbs: the lower segment bends about its joint
// on top of its parent limb), the roles that stand on the ground, the leg length the walk's stride is set from. The
// knee of a hinged module leg (Kitsune's bogies, Behemoth's tracks) sits on the module's own hinge, so the module's far
// half (the thigh) is counter-bent by the knee channel and stays on the thigh (machines/index.ts poseForm).
const J = (at: [number, number, number], parent: Role, axis: 'x' | 'z' = 'x', sign = 1): Joint => ({ at, parent, axis, sign });
const mirror = (a: [number, number, number]): [number, number, number] => [-a[0], a[1], a[2]];
// (Kitsune's and Behemoth's feet reach forward of their knee hinges: a knee bend swings the shin FORWARD so the foot
// lifts, sign -1; Ladon's knee, Phoenix's bird leg and the shell's columns bend the usual way: +1)
const limbs = (knee: [number, number, number], elbow: [number, number, number]): Partial<Record<LowRole, Joint>> =>
  ({ shinL: J(knee, 'legL', 'x', -1), shinR: J(mirror(knee), 'legR', 'x', -1), foreL: J(elbow, 'armL', 'x', -1), foreR: J(mirror(elbow), 'armR', 'x', -1) });
FORMS.KITSUNE.joints = limbs([1.91, 2.35, -1.14], [2.55, 6.75, 0.55]); FORMS.KITSUNE.legLen = 4.7;
FORMS.BEHEMOTH.joints = limbs([2.62, 2.69, -1.36], [3.6, 6.45, 0.45]); FORMS.BEHEMOTH.legLen = 4.8;
// Ladon: the left arm's own elbow; the right arm is the boom, its "elbow" the boom head the grab hangs from
FORMS.LADON.joints = { ...limbs([1.9, 2.75, 0.72], [3.25, 7.2, 0.2]), shinL: J([1.9, 2.75, 0.72], 'legL'), shinR: J([-1.9, 2.75, 0.72], 'legR'), foreR: J([-3.0, 4.97, 4.23], 'armR', 'x', -1) }; FORMS.LADON.legLen = 4.6;
// Phoenix: no arms; both wings hang off the one wing bar (armL), the outer wings flap about mid span (el / er)
FORMS.PHOENIX.joints = { shinL: J([1.12, 2.25, 1.05], 'legL'), shinR: J([-1.12, 2.25, 1.05], 'legR'), foreL: J([3.0, 6.9, -0.9], 'armL', 'z', 1), foreR: J([-3.0, 6.9, -0.9], 'armL', 'z', -1) };
FORMS.PHOENIX.legLen = 3.6;
// Aspidochelone: four legs (the hind pair on the arm roles), all four stand on the ground; knees at mid height
FORMS.ASPIDOCHELONE.joints = { shinL: J([2.97, 2.0, 3.2], 'legL'), shinR: J([-2.97, 2.0, 3.2], 'legR'), foreL: J([2.85, 1.8, -3.45], 'armL'), foreR: J([-2.85, 1.8, -3.45], 'armR') };
FORMS.ASPIDOCHELONE.ground = ['legL', 'legR', 'armL', 'armR', 'shinL', 'shinR', 'foreL', 'foreR'];
FORMS.ASPIDOCHELONE.legLen = 4.0;
/** cast=mil: the walk's leg swing (deg); the stride rate follows from it and the leg length (game/index.ts) */
export const MIL_SWING: Record<MachineId, number> = { KITSUNE: 22, BEHEMOTH: 18, LADON: 18, PHOENIX: 24, ASPIDOCHELONE: 16 };
/** cast=mil: the standing stance's elbow / knee bend (added to FORMS rest by machines/index.ts poseForm, never TEEN) */
export const MIL_REST: Record<MachineId, Partial<Pose>> = {
  KITSUNE: { el: 28, er: 28, kl: 10, kr: 10 }, BEHEMOTH: { el: 30, er: 30, kl: 12, kr: 12 }, LADON: { el: 26, er: 8, kl: 10, kr: 10 },
  PHOENIX: { el: 6, er: 6, kl: 6, kr: 6 }, ASPIDOCHELONE: { kl: 8, kr: 8, el: 8, er: 8 },
};

/** an animation pose: body pitch / yaw / roll (deg, about the hip centre), body lift / lunge (m), arms pitch and roll
 *  (deg), head pitch / yaw, tail pitch, legs extra pitch */
export interface Pose { bp: number; by: number; br: number; dy: number; dz: number; al: number; ar: number; alr: number; arr: number; hp: number; hy: number; tp: number; ll: number; lr: number;
  /** consistency pass (cast=mil): elbow bend L / R and knee bend L / R (deg; + bends: the forearm comes forward and up,
   *  the shin swings back; on Phoenix el / er flap the outer wings up) */
  el: number; er: number; kl: number; kr: number }
export const ZERO: Pose = { bp: 0, by: 0, br: 0, dy: 0, dz: 0, al: 0, ar: 0, alr: 0, arr: 0, hp: 0, hy: 0, tp: 0, ll: 0, lr: 0, el: 0, er: 0, kl: 0, kr: 0 };
type Key = [number, Partial<Pose>];

/** melee (kind 0) and alternate attack recoil (kind 2) key frames per machine, u 0..1 */
export const POSES: Record<MachineId, { melee: Key[]; alt: Key[] }> = {
  KITSUNE: {
    // crouch, pounce (body flies forward and down, both claws up), three rakes: right claw down through, left, right
    // (the hits at u 0.4 / 0.52 / 0.64), spring back clear
    melee: [[0, {}], [0.2, { bp: -12, dy: -1.0, ll: -20, lr: -20, hp: 10, al: -60, ar: -60 }], [0.32, { bp: 30, dz: 2.5, dy: 0.4, hp: -10, ll: 30, lr: 30, al: -150, ar: -160, alr: -20, arr: 20 }],
      [0.4, { bp: 30, by: -28, br: -8, dz: 2.6, hp: -14, ar: 25, arr: -25, al: -150 }], [0.52, { bp: 32, by: 30, br: 8, dz: 2.6, al: 25, alr: 25, ar: -150 }], [0.64, { bp: 36, by: -26, dz: 2.8, hp: -18, ar: 35, arr: -30, al: -40 }],
      [0.78, { bp: -18, dy: 1.6, dz: -1.5, ll: -34, lr: -34, tp: -12, al: -30, ar: -30 }], [1, {}]],
    alt: [[0, {}], [0.15, { tp: -10, bp: -4 }], [1, {}]],
  },
  BEHEMOTH: {
    // drop the head, GORE (horns drive up and forward), wind the right arm back, UPPERCUT (blade swings up through)
    melee: [[0, {}], [0.16, { bp: 18, hp: 22, dz: -0.6 }], [0.3, { bp: -16, hp: -30, dz: 2.2, dy: 0.6, ll: 16 }], [0.42, { bp: 0, ar: 50, by: 22 }],
      [0.62, { bp: -14, ar: -150, arr: -10, by: -26, dy: 0.8, dz: 1.2 }], [0.8, { ar: -90, by: -10 }], [1, {}]],
    alt: [[0, {}], [0.1, { bp: -8, dz: -0.8 }], [1, {}]],
  },
  LADON: {
    // the long grab arm (right) swings up and out, clamps, squeezes, then the whole torso heaves back and tears the plate off
    melee: [[0, {}], [0.2, { ar: -62, bp: 14, dz: 1.2, by: -10 }], [0.3, { ar: -70, bp: 16, dz: 1.4, by: -12 }], [0.48, { ar: -66, bp: 12, arr: -6 }],
      [0.7, { ar: -18, bp: -16, by: 22, dz: -1.4, al: 20 }], [0.85, { ar: 6, bp: -6 }], [1, {}]],
    alt: [[0, {}], [0.12, { ar: 40, bp: -6 }], [0.35, { ar: -80, bp: 12, dz: 0.8 }], [1, {}]],
  },
  PHOENIX: {
    // up (the game hops it), DIVE KICK (body tips back, feet drive forward), then the WING SLASH (a full turn)
    melee: [[0, {}], [0.18, { bp: -10, dy: 0.6, al: -8 }], [0.4, { bp: -40, ll: -75, lr: -55, dz: 1.5, al: 10 }], [0.52, { bp: 6, ll: 0, lr: 0 }],
      [0.7, { by: 200, br: -10, alr: 18, al: -6 }], [0.82, { by: 330, alr: -10 }], [1, { by: 360 }]],
    alt: [[0, {}], [0.08, { bp: -6, dz: -0.4 }], [1, {}]],
  },
  ASPIDOCHELONE: {
    // rock back, SHELL BASH (the body lunges forward and the shell drops onto it), then the SPIN (a full turn)
    melee: [[0, {}], [0.15, { bp: -10, dz: -1.2, hp: 18 }], [0.3, { bp: 14, dz: 3.2, dy: -0.4, hp: -12 }], [0.42, { bp: 0, dz: 0.5 }],
      [0.7, { by: 220, br: 6 }], [0.86, { by: 340 }], [1, { by: 360 }]],
    alt: [[0, {}], [0.1, { bp: 6, hp: 10 }], [1, {}]],
  },
};

export interface MeleeSpec {
  label: string;
  /** whole move (s), hits at u with damage, cooldown (s), reach (m, from the body centre), lunge (m forward over the
   *  wind-up), leap back (m at the end), hop at the start (vertical speed, m/s) */
  dur: number; cd: number; reach: number; lunge: number; back: number; hop: number;
  hits: { u: number; dmg: number; fx: 'rake' | 'gore' | 'uppercut' | 'clamp' | 'squeeze' | 'tear' | 'kick' | 'slash' | 'bash' | 'spin' }[];
  /** the alternate attack (fire in the standing form): kind, seconds between shots, damage */
  alt: { kind: 'tailshot' | 'shotgun' | 'rubble' | 'lance' | 'mine'; gap: number; damage: number; label: string };
}
export const MELEE: Record<MachineId, MeleeSpec> = {
  KITSUNE: { label: 'pounce and claw rake', dur: 1.5, cd: 3.2, reach: 11, lunge: 10, back: 13, hop: 0,
    hits: [{ u: 0.4, dmg: 24, fx: 'rake' }, { u: 0.52, dmg: 24, fx: 'rake' }, { u: 0.64, dmg: 30, fx: 'rake' }],
    alt: { kind: 'tailshot', gap: 0.75, damage: 26, label: 'tail sniper' } },
  BEHEMOTH: { label: 'horn gore and blade uppercut', dur: 1.9, cd: 4.5, reach: 12, lunge: 4, back: 0, hop: 0,
    hits: [{ u: 0.3, dmg: 42, fx: 'gore' }, { u: 0.62, dmg: 58, fx: 'uppercut' }],
    alt: { kind: 'shotgun', gap: 1.15, damage: 7, label: 'mortar shotgun' } },
  LADON: { label: 'crusher grab', dur: 2.2, cd: 5, reach: 15, lunge: 2, back: 0, hop: 0,
    hits: [{ u: 0.3, dmg: 20, fx: 'clamp' }, { u: 0.48, dmg: 16, fx: 'squeeze' }, { u: 0.7, dmg: 40, fx: 'tear' }],
    alt: { kind: 'rubble', gap: 1.7, damage: 30, label: 'thrown rubble' } },
  PHOENIX: { label: 'dive kick and wing slash', dur: 1.6, cd: 3.6, reach: 11, lunge: 8, back: 0, hop: 10,
    hits: [{ u: 0.4, dmg: 36, fx: 'kick' }, { u: 0.72, dmg: 30, fx: 'slash' }],
    alt: { kind: 'lance', gap: 0.5, damage: 14, label: 'gold lance (hold to charge)' } },
  ASPIDOCHELONE: { label: 'shell bash and spin', dur: 2.0, cd: 4.5, reach: 13, lunge: 5, back: 0, hop: 0,
    hits: [{ u: 0.3, dmg: 40, fx: 'bash' }, { u: 0.7, dmg: 46, fx: 'spin' }],
    alt: { kind: 'mine', gap: 2.0, damage: 34, label: 'rolled mines' } },
};

/** sample a key track at u into out (smoothstep between keys; missing fields are 0) */
export function samplePose(keys: Key[], u: number, out: Pose): Pose {
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const [u0, a] = keys[i], [u1, b] = keys[Math.min(i + 1, keys.length - 1)];
  let t = u1 > u0 ? (u - u0) / (u1 - u0) : 1;
  t = Math.max(0, Math.min(1, t)); t = t * t * (3 - 2 * t);
  for (const k in ZERO) {
    const kk = k as keyof Pose;
    out[kk] = (a[kk] ?? 0) * (1 - t) + (b[kk] ?? 0) * t;
  }
  return out;
}

const DEG = Math.PI / 180;
/** a point given in a module's piece frame, where it sits in the standing seat (chassis frame, no animation); half 'b'
 *  is the far half of a hinged piece, bent at the seat's knee */
export function seatPoint(id: MachineId, key: string, size: readonly number[], p: [number, number, number], half: 'a' | 'b' = 'a'): [number, number, number] {
  const s = FORMS[id].seats[key];
  const v = new THREE.Vector3(...p);
  if (half === 'b' && s.knee) {
    const py = s.knee >= 0 ? size[1] / 2 : -size[1] / 2;
    v.y -= py; v.applyAxisAngle(new THREE.Vector3(1, 0, 0), s.knee * DEG); v.y += py;
  }
  v.multiplyScalar(s.scale ?? 1).applyEuler(new THREE.Euler(s.rot[0] * DEG, s.rot[1] * DEG, s.rot[2] * DEG, 'YXZ')).add(new THREE.Vector3(...s.pos));
  return [v.x, v.y, v.z];
}
/** precomputed seat in THREE objects */
export interface SeatRt { key: string; pos: THREE.Vector3; quat: THREE.Quaternion; knee: number; role: Role; order: number; scale: number; hide: boolean }
export function seatsOf(id: MachineId): SeatRt[] {
  const def = FORMS[id];
  const out: SeatRt[] = [];
  let order = 0;
  // the change order: legs first (it stands up), then the body, then arms, head and tail
  const rank: Record<Role, number> = { base: 0, legL: 0, legR: 0, shinL: 0, shinR: 0, body: 1, armL: 2, armR: 2, foreL: 2, foreR: 2, head: 3, tail: 3 };
  const keys = Object.keys(def.seats).sort((a, b) => rank[def.seats[a].role] - rank[def.seats[b].role]);
  for (const key of keys) {
    const s = def.seats[key];
    out.push({ key, pos: new THREE.Vector3(...s.pos), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(s.rot[0] * DEG, s.rot[1] * DEG, s.rot[2] * DEG, 'YXZ')), knee: s.knee ?? 0, role: s.role, order: order++, scale: s.scale ?? 1, hide: !!s.hide });
  }
  return out;
}
