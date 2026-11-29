/**
 * GRAND TITAN moves: timings, hit moments and the key poses (procedural; no clips).
 *
 * A pose is a set of channels (missing = 0, added on top of the rest pose):
 *   '<group>.x|y|z'  degrees, the group's rotation about its pivot (model axes: +x its left, +y up, +z forward).
 *                    x < 0 swings a hanging limb FORWARD; z > 0 swings a left limb out (z < 0 the right one);
 *                    y > 0 turns toward its left.
 *   'crouch'         metres the hips drop with the feet kept planted (knees bend, IK)
 *   'lunge'          metres the whole giant slides forward (the feet stay planted for small values)
 *   'spin'           degrees the whole giant turns about its own vertical axis (the slash)
 *   'glow'           0..1 extra glow (eyes, claw, hex lines)
 *   'stance'         metres the feet spread apart (each foot sideways)
 * Keys are [time s, pose]; between keys the pose eases (smoothstep). The first and last key should be {} (rest), so a
 * move blends out of whatever came before and back into idle.
 */
export type Ch = Record<string, number>;
export type Key = [number, Ch];

export type MoveName = 'punch' | 'bash' | 'slash' | 'ranged' | 'finisher';
export type HitShape = 'reach' | 'ring' | 'bolt' | 'quake';

export interface HitSpec {
  /** seconds from the start of the move */ t: number;
  /** which socket the hit comes from (see GrandTitan.point) */ from: string;
  /** reach: a sphere at `from`; ring: everything within radius of the giant; bolt: a shot from `from` to the aim
   *  point; quake: a ground ring at the point under `from` */
  shape: HitShape;
  /** metres */ radius: number;
  /** relative power (1 = a crane punch); the game turns it into damage */ power: number;
  /** stagger seconds the game may apply */ stagger: number;
}

export interface MoveSpec {
  name: MoveName;
  /** seconds */ dur: number;
  hits: HitSpec[];
  keys: Key[];
  /** 0..1: how much the giant may walk during the move */ walk: number;
  /** seconds after the end before the same move can start again */ cooldown: number;
}

/** 'guard' is a hold, not a move: blend in GUARD_IN s, hold while asked, blend out GUARD_OUT s */
export const GUARD_IN = 0.28;
export const GUARD_OUT = 0.32;
/** damage multiplier on hits blocked by the guard (from within GUARD_ARC degrees of the facing) */
export const GUARD_BLOCK = 0.15;
export const GUARD_ARC = 75;
export const GUARD_POSE: Ch = {
  'upperArmL.x': -44, 'upperArmL.z': -16, 'upperArmL.y': -22, 'forearmL.x': -50, 'shield.y': -70, 'shield.x': -6, 'shoulderL.x': -10,
  'torso.y': 12, 'torso.x': 4, 'head.x': 6, 'crouch': 1.2, 'stance': 0.5, 'glow': 0.6,
};

export const MOVES: Record<MoveName, MoveSpec> = {
  // CRANE PUNCH (right arm): wind up, step-lunge, the claw drives straight out at chest height
  punch: {
    name: 'punch', dur: 1.5, walk: 0.15, cooldown: 0.4,
    hits: [{ t: 0.62, from: 'claw', shape: 'reach', radius: 7, power: 1, stagger: 0.8 }],
    keys: [
      [0, {}],
      [0.42, { 'torso.y': -24, 'torso.x': -4, 'upperArmR.x': 22, 'upperArmR.z': -14, 'forearmR.x': -70, 'handR.x': -10,
        'upperArmL.x': -10, 'upperArmL.z': 8, 'crouch': 1.0, 'head.y': 12 }],
      [0.62, { 'torso.y': 26, 'torso.x': 10, 'upperArmR.x': -84, 'upperArmR.z': -4, 'forearmR.x': -6, 'handR.x': 4,
        'upperArmL.x': -6, 'upperArmL.z': 12, 'crouch': 1.6, 'lunge': 2.2, 'head.y': -14, 'glow': 1 }],
      [0.85, { 'torso.y': 22, 'torso.x': 8, 'upperArmR.x': -80, 'upperArmR.z': -4, 'forearmR.x': -10, 'handR.x': 4,
        'upperArmL.x': -6, 'upperArmL.z': 12, 'crouch': 1.4, 'lunge': 2.2, 'head.y': -12, 'glow': 0.6 }],
      [1.5, {}],
    ],
  },
  // SHIELD BASH (left arm): the shield swings in front and slams forward with a lunge
  bash: {
    name: 'bash', dur: 1.3, walk: 0.1, cooldown: 0.5,
    hits: [{ t: 0.55, from: 'shieldFace', shape: 'reach', radius: 9, power: 0.9, stagger: 1.6 }],
    keys: [
      [0, {}],
      [0.35, { 'torso.y': 30, 'upperArmL.x': -10, 'upperArmL.z': 6, 'forearmL.x': -30, 'shield.y': -30,
        'crouch': 1.2, 'head.y': -10 }],
      [0.55, { 'torso.y': -14, 'torso.x': 10, 'upperArmL.x': -52, 'upperArmL.z': -4, 'forearmL.x': -26, 'shield.y': -66,
        'shoulderL.x': -18, 'crouch': 1.6, 'lunge': 3.0, 'head.y': 8, 'glow': 1 }],
      [0.8, { 'torso.y': -10, 'torso.x': 8, 'upperArmL.x': -48, 'upperArmL.z': -4, 'forearmL.x': -26, 'shield.y': -62,
        'shoulderL.x': -16, 'crouch': 1.4, 'lunge': 3.0, 'head.y': 6, 'glow': 0.5 }],
      [1.3, {}],
    ],
  },
  // WING BLADE SLASH: the two back blades swing out level and the giant spins once; everything in the ring is cut
  slash: {
    name: 'slash', dur: 1.9, walk: 0, cooldown: 0.8,
    hits: [{ t: 1.0, from: 'root', shape: 'ring', radius: 17, power: 0.8, stagger: 1.0 }],
    keys: [
      [0, {}],
      [0.45, { 'wingL.z': 80, 'wingR.z': -80, 'wingL.y': 30, 'wingR.y': -30, 'upperArmR.z': -4, 'upperArmL.z': 8,
        'crouch': 1.4, 'stance': 0.6, 'torso.y': -20, 'glow': 0.5 }],
      [0.7, { 'wingL.z': 80, 'wingR.z': -80, 'wingL.y': 30, 'wingR.y': -30, 'upperArmR.z': -4, 'upperArmL.z': 8,
        'crouch': 1.6, 'stance': 0.6, 'torso.y': -26, 'spin': 0, 'glow': 1 }],
      [1.3, { 'wingL.z': 80, 'wingR.z': -80, 'wingL.y': 30, 'wingR.y': -30, 'upperArmR.z': -4, 'upperArmL.z': 8,
        'crouch': 1.6, 'stance': 0.6, 'torso.y': 10, 'spin': 360, 'glow': 1 }],
      [1.9, { 'spin': 360 }],
    ],
  },
  // DRAGON BOLTS (ranged): the crane arm comes up on the aim and the dragon head on it fires three bolts
  ranged: {
    name: 'ranged', dur: 1.7, walk: 0.5, cooldown: 0.6,
    hits: [0.72, 0.9, 1.08].map((t) => ({ t, from: 'dragonMouth', shape: 'bolt' as const, radius: 3, power: 0.45, stagger: 0 })),
    keys: [
      [0, {}],
      [0.45, { 'upperArmR.x': -62, 'upperArmR.z': -8, 'forearmR.x': -30, 'handR.x': -10, 'torso.y': 14, 'dragon.x': -10,
        'head.y': -6, 'glow': 0.6 }],
      [1.25, { 'upperArmR.x': -64, 'upperArmR.z': -8, 'forearmR.x': -30, 'handR.x': -10, 'torso.y': 14, 'dragon.x': -14,
        'head.y': -6, 'glow': 1 }],
      [1.7, {}],
    ],
  },
  // TITAN BREAKER (finisher): wings flare, the crane arm rises overhead, then the giant drops and drives the claw down;
  // a quake ring from the point under the claw
  finisher: {
    name: 'finisher', dur: 3.4, walk: 0, cooldown: 2,
    hits: [{ t: 2.25, from: 'claw', shape: 'quake', radius: 24, power: 3, stagger: 3 }],
    keys: [
      [0, {}],
      [0.7, { 'wingL.z': 80, 'wingR.z': -80, 'wingL.y': 30, 'wingR.y': -30, 'head.x': -14, 'torso.x': -6, 'glow': 0.7,
        'upperArmR.x': -40, 'upperArmR.z': -30, 'forearmR.x': -50, 'upperArmL.x': -20, 'forearmL.x': -30, 'shield.y': -20 }],
      [1.7, { 'wingL.z': 80, 'wingR.z': -80, 'wingL.y': 30, 'wingR.y': -30, 'head.x': -16, 'torso.x': -10, 'glow': 1,
        'upperArmR.x': -142, 'upperArmR.z': -14, 'forearmR.x': -18, 'handR.x': -10, 'dragon.z': 25, 'upperArmL.x': -22,
        'upperArmL.z': 10, 'forearmL.x': -34, 'shield.y': -24, 'crouch': -0.2 }],
      [2.25, { 'wingL.z': 60, 'wingR.z': -60, 'wingL.y': 28, 'wingR.y': -28, 'head.x': 16, 'torso.x': 30, 'glow': 1,
        'upperArmR.x': -34, 'upperArmR.z': -6, 'forearmR.x': -2, 'handR.x': 10, 'upperArmL.x': -10, 'upperArmL.z': 24,
        'forearmL.x': -30, 'shield.y': -20, 'crouch': 2.6, 'stance': 1.0, 'lunge': 1.5 }],
      [2.7, { 'wingL.z': 60, 'wingR.z': -60, 'wingL.y': 28, 'wingR.y': -28, 'head.x': 14, 'torso.x': 28, 'glow': 0.7, 'upperArmR.x': -34,
        'upperArmR.z': -6, 'forearmR.x': -4, 'handR.x': 8, 'upperArmL.x': -10, 'upperArmL.z': 24, 'forearmL.x': -30,
        'shield.y': -20, 'crouch': 2.4, 'stance': 1.0, 'lunge': 1.5 }],
      [3.4, {}],
    ],
  },
};

/** the cutscene's last pose (transform k = 1) and the giant's entrance: crane fist up, shield out, wings spread */
export const HERO_POSE: Ch = {
  'upperArmR.x': -24, 'upperArmR.z': -58, 'forearmR.x': -62, 'handR.x': -10, 'dragon.x': -12, 'dragon.z': 20,
  'upperArmL.x': -10, 'upperArmL.z': 20, 'forearmL.x': -20, 'shield.y': 8,
  'wingL.z': 60, 'wingR.z': -60, 'wingL.y': 28, 'wingR.y': -28, 'head.x': -8, 'head.y': 6, 'torso.x': -4,
  'stance': 0.8, 'glow': 1,
};
/** crouched, folded: where the cutscene starts (k = 0.5) */
export const FOLD_POSE: Ch = {
  'crouch': 3.2, 'torso.x': 26, 'head.x': 22, 'upperArmR.x': -20, 'forearmR.x': -40, 'upperArmL.x': -16, 'upperArmL.z': 24,
  'forearmL.x': -30, 'shield.y': -20, 'wingL.z': -4, 'wingR.z': 4, 'wingL.x': 10, 'wingR.x': 10, 'glow': 0,
};
