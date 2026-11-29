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
 *   R21 (Grand Titan fighting):
 *   'legL.x|y|z' / 'legR.x|y|z'  metres the ankle target moves (y up, z forward, x out to that leg's side); on the
 *                    ground it is added to the planted / stepping target, in the air to the hanging one (hips frame):
 *                    a knee is about legR.y 6.5, z 4; a straight front kick at hip height legR.y 10.5, z 11
 *   'air'            0..1 the feet leave the ground and hang from the hips (jump tuck, kicks in the air, flight)
 *   'rise'           metres the whole body (hips) rises over the ground point (the spin kick's leap)
 * Keys are [time s, pose]; between keys the pose eases (smoothstep). The first and last key should be {} (rest), so a
 * move blends out of whatever came before and back into idle.
 */
export type Ch = Record<string, number>;
export type Key = [number, Ch];

export type MoveName = 'punch' | 'bash' | 'slash' | 'ranged' | 'finisher'
  // R21: FISTS combo + kicks, ROTOR BLADES, SHIELD, CRANE CLAW, DRAGON BLASTER, air moves
  | 'jab' | 'kbash' | 'knee' | 'spinkick' | 'rotorA' | 'rotorB' | 'rotorThrow' | 'sbash' | 'sslam' | 'sthrow' | 'counter'
  | 'grab' | 'gslam' | 'gthrow' | 'bolts' | 'beam' | 'divekick' | 'land';
/** 'throw': no hit, a moment the game acts on (launch the rotor disc / the shield, lift or throw a grabbed monster) */
export type HitShape = 'reach' | 'ring' | 'bolt' | 'quake' | 'throw';

export interface HitSpec {
  /** seconds from the start of the move */ t: number;
  /** which socket the hit comes from (see GrandTitan.point) */ from: string;
  /** reach: a sphere at `from`; ring: everything within radius of the giant; bolt: a shot from `from` to the aim
   *  point; quake: a ground ring at the point under `from` */
  shape: HitShape;
  /** metres */ radius: number;
  /** relative power (1 = a crane punch); the game turns it into damage */ power: number;
  /** stagger seconds the game may apply */ stagger: number;
  /** R21: which beat of the move this is ('kick1', 'kick2', 'land', 'lift', 'throw' ...) */ tag?: string;
}

export interface MoveSpec {
  name: MoveName;
  /** seconds */ dur: number;
  hits: HitSpec[];
  keys: Key[];
  /** 0..1: how much the giant may walk during the move */ walk: number;
  /** seconds after the end before the same move can start again */ cooldown: number;
  /** R21: the facing is held during the move (the stick does not turn it; the game may) */ lockYaw?: boolean;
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

  // ---------------------------------------------------------------- R21: Grand Titan fighting (hand to hand first)
  // FISTS combo 1: CRANE JAB (fast, right)
  jab: {
    name: 'jab', dur: 0.42, walk: 0.5, cooldown: 0,
    hits: [{ t: 0.15, from: 'claw', shape: 'reach', radius: 8, power: 0.5, stagger: 0.35, tag: 'jab' }],
    keys: [
      [0, {}],
      [0.07, { 'torso.y': -12, 'upperArmR.x': 8, 'upperArmR.z': -10, 'forearmR.x': -80, 'crouch': 0.5, 'head.y': 6 }],
      [0.15, { 'torso.y': 26, 'torso.x': 8, 'upperArmR.x': -86, 'upperArmR.z': -4, 'forearmR.x': -6, 'handR.x': 6,
        'upperArmL.x': -24, 'upperArmL.z': 10, 'forearmL.x': -40, 'crouch': 1.0, 'lunge': 1.8, 'head.y': -10, 'glow': 0.9 }],
      [0.25, { 'torso.y': 22, 'torso.x': 6, 'upperArmR.x': -80, 'upperArmR.z': -4, 'forearmR.x': -12, 'handR.x': 4,
        'upperArmL.x': -22, 'upperArmL.z': 10, 'forearmL.x': -40, 'crouch': 0.9, 'lunge': 1.8, 'head.y': -8, 'glow': 0.5 }],
      [0.42, {}],
    ],
  },
  // FISTS combo 2: SHIELD BASH (fast, left)
  kbash: {
    name: 'kbash', dur: 0.5, walk: 0.4, cooldown: 0,
    hits: [{ t: 0.2, from: 'shieldFace', shape: 'reach', radius: 9, power: 0.6, stagger: 0.6, tag: 'kbash' }],
    keys: [
      [0, {}],
      [0.09, { 'torso.y': 26, 'upperArmL.x': -10, 'upperArmL.z': 6, 'forearmL.x': -30, 'shield.y': -30, 'crouch': 1.0, 'head.y': -8 }],
      [0.2, { 'torso.y': -16, 'torso.x': 10, 'upperArmL.x': -52, 'upperArmL.z': -4, 'forearmL.x': -26, 'shield.y': -66,
        'shoulderL.x': -18, 'crouch': 1.5, 'lunge': 2.6, 'head.y': 8, 'glow': 1 }],
      [0.32, { 'torso.y': -12, 'torso.x': 8, 'upperArmL.x': -48, 'upperArmL.z': -4, 'forearmL.x': -26, 'shield.y': -62,
        'shoulderL.x': -16, 'crouch': 1.3, 'lunge': 2.6, 'head.y': 6, 'glow': 0.5 }],
      [0.5, {}],
    ],
  },
  // FISTS combo 3: KNEE (right knee up into it, both fists pull down)
  knee: {
    name: 'knee', dur: 0.55, walk: 0.3, cooldown: 0,
    hits: [{ t: 0.24, from: 'kneeR', shape: 'reach', radius: 8, power: 0.65, stagger: 0.9, tag: 'knee' }],
    keys: [
      [0, {}],
      [0.11, { 'crouch': 0.7, 'torso.x': -4, 'legR.y': 1.5, 'legR.z': -1.5, 'upperArmR.x': -50, 'forearmR.x': -50, 'upperArmL.x': -40, 'forearmL.x': -40 }],
      [0.24, { 'legR.y': 6.5, 'legR.z': 4, 'torso.x': 16, 'head.x': 8, 'upperArmR.x': -34, 'upperArmR.z': -22, 'forearmR.x': -60,
        'upperArmL.x': -30, 'upperArmL.z': 16, 'forearmL.x': -46, 'lunge': 2.2, 'glow': 1 }],
      [0.36, { 'legR.y': 5.5, 'legR.z': 3.4, 'torso.x': 13, 'head.x': 6, 'upperArmR.x': -30, 'upperArmR.z': -20, 'forearmR.x': -55,
        'upperArmL.x': -28, 'upperArmL.z': 16, 'forearmL.x': -44, 'lunge': 2.2, 'glow': 0.6 }],
      [0.55, {}],
    ],
  },
  // MEGA SPIN DOUBLE KICK (combo 4 / KICK): crouch, leap, a full turn in the air with the right leg sweeping round into
  // the front (kick 1), the left leg snaps straight out (kick 2, the big one), a heavy landing. Hits come from 'front'
  // (a point ahead of the facing the move started with), so the spin never throws them sideways.
  spinkick: {
    name: 'spinkick', dur: 1.5, walk: 0, cooldown: 0.25, lockYaw: true,
    hits: [
      // round 5 integrator: measured from the kicking foot (was 'front', a point 11 m ahead at 12 m + the leap: it
      // passed over the monster's back and the bot's spin kicks landed nothing)
      { t: 0.7, from: 'soleR', shape: 'reach', radius: 11, power: 0.9, stagger: 0.8, tag: 'kick1' },
      { t: 0.95, from: 'soleL', shape: 'reach', radius: 12, power: 1.6, stagger: 2.2, tag: 'kick2' },
      { t: 1.18, from: 'root', shape: 'ring', radius: 14, power: 0.25, stagger: 0.4, tag: 'land' },
    ],
    keys: [
      [0, {}],
      [0.18, { 'crouch': 2.4, 'torso.x': 12, 'head.x': 4, 'upperArmR.x': 24, 'upperArmL.x': 20, 'upperArmR.z': -14, 'upperArmL.z': 14, 'glow': 0.4 }],
      [0.42, { 'rise': 7, 'air': 1, 'spin': 140, 'legR.y': 4, 'legR.z': 1, 'legR.x': 2, 'legL.y': 5, 'legL.z': -1, 'upperArmR.z': -50,
        'upperArmL.z': 50, 'torso.x': -6, 'glow': 0.8 }],
      [0.7, { 'rise': 9, 'air': 1, 'spin': 360, 'legR.y': 10, 'legR.z': 10.5, 'legL.y': 5, 'legL.z': -2, 'upperArmR.z': -60,
        'upperArmR.x': 30, 'upperArmL.z': 60, 'upperArmL.x': 30, 'torso.x': -14, 'torso.y': -20, 'head.y': 14, 'glow': 1 }],
      [0.82, { 'rise': 8.6, 'air': 1, 'spin': 360, 'legR.y': 3, 'legR.z': 0, 'legL.y': 4, 'legL.z': 0, 'upperArmR.z': -50,
        'upperArmL.z': 50, 'torso.x': -6, 'glow': 1 }],
      [0.95, { 'rise': 8, 'air': 1, 'spin': 360, 'legL.y': 10, 'legL.z': 11, 'legR.y': 3, 'legR.z': -2, 'torso.x': -16, 'torso.y': 18,
        'upperArmR.x': 30, 'upperArmR.z': -55, 'upperArmL.z': 55, 'upperArmL.x': 20, 'head.y': -12, 'glow': 1 }],
      [1.18, { 'rise': 0, 'air': 0, 'spin': 360, 'crouch': 2.8, 'stance': 0.9, 'torso.x': 18, 'head.x': 8, 'upperArmR.z': -30,
        'upperArmL.z': 30, 'glow': 0.7 }],
      [1.5, { 'spin': 360 }],
    ],
  },
  // ROTOR BLADES (the wing blades spin as a disc on the right forearm): forehand and backhand slashes, three cuts each
  rotorA: {
    name: 'rotorA', dur: 0.38, walk: 0.5, cooldown: 0,
    hits: [0.12, 0.17, 0.22].map((t) => ({ t, from: 'rotor', shape: 'reach' as const, radius: 9, power: 0.2, stagger: 0.15, tag: 'rotor' })),
    keys: [
      [0, {}],
      [0.08, { 'torso.y': -30, 'upperArmR.x': -60, 'upperArmR.z': -46, 'forearmR.x': -24, 'crouch': 0.5 }],
      [0.2, { 'torso.y': 28, 'torso.x': 6, 'upperArmR.x': -84, 'upperArmR.z': -2, 'upperArmR.y': 24, 'forearmR.x': -16, 'crouch': 0.9,
        'lunge': 1.4, 'head.y': -8, 'glow': 1 }],
      [0.38, {}],
    ],
  },
  rotorB: {
    name: 'rotorB', dur: 0.38, walk: 0.5, cooldown: 0,
    hits: [0.12, 0.17, 0.22].map((t) => ({ t, from: 'rotor', shape: 'reach' as const, radius: 9, power: 0.2, stagger: 0.15, tag: 'rotor' })),
    keys: [
      [0, {}],
      [0.08, { 'torso.y': 24, 'upperArmR.x': -82, 'upperArmR.z': -2, 'upperArmR.y': 24, 'forearmR.x': -20, 'crouch': 0.5 }],
      [0.2, { 'torso.y': -28, 'torso.x': 6, 'upperArmR.x': -66, 'upperArmR.z': -52, 'forearmR.x': -12, 'crouch': 0.9, 'lunge': 1.4,
        'head.y': 10, 'glow': 1 }],
      [0.38, {}],
    ],
  },
  // charged ROTOR THROW: wind back, sling the spinning disc (the game flies it out and back: 'throw')
  rotorThrow: {
    name: 'rotorThrow', dur: 0.6, walk: 0.2, cooldown: 0.3,
    hits: [{ t: 0.36, from: 'rotor', shape: 'throw', radius: 0, power: 0, stagger: 0, tag: 'throw' }],
    keys: [
      [0, {}],
      [0.24, { 'torso.y': -36, 'upperArmR.x': -24, 'upperArmR.z': -70, 'forearmR.x': -50, 'crouch': 0.8, 'head.y': 10 }],
      [0.36, { 'torso.y': 30, 'torso.x': 8, 'upperArmR.x': -88, 'upperArmR.z': -10, 'forearmR.x': -6, 'crouch': 1.2, 'lunge': 2, 'glow': 1 }],
      [0.6, {}],
    ],
  },
  // SHIELD: bash, then an overhead slam; a thrown shield; the counter after a timed guard
  sbash: {
    name: 'sbash', dur: 0.55, walk: 0.4, cooldown: 0,
    hits: [{ t: 0.22, from: 'shieldFace', shape: 'reach', radius: 10, power: 0.7, stagger: 0.8, tag: 'sbash' }],
    keys: [
      [0, {}],
      [0.1, { 'torso.y': 28, 'upperArmL.x': -12, 'upperArmL.z': 6, 'forearmL.x': -30, 'shield.y': -34, 'crouch': 1.0, 'head.y': -8 }],
      [0.22, { 'torso.y': -18, 'torso.x': 10, 'upperArmL.x': -54, 'upperArmL.z': -4, 'forearmL.x': -26, 'shield.y': -68,
        'shoulderL.x': -18, 'crouch': 1.6, 'lunge': 3.0, 'head.y': 8, 'glow': 1 }],
      [0.36, { 'torso.y': -14, 'torso.x': 8, 'upperArmL.x': -50, 'upperArmL.z': -4, 'forearmL.x': -26, 'shield.y': -64,
        'shoulderL.x': -16, 'crouch': 1.4, 'lunge': 3.0, 'head.y': 6, 'glow': 0.5 }],
      [0.55, {}],
    ],
  },
  sslam: {
    name: 'sslam', dur: 0.85, walk: 0.2, cooldown: 0,
    hits: [{ t: 0.45, from: 'shieldFace', shape: 'reach', radius: 13, power: 1.15, stagger: 1.6, tag: 'sslam' }],
    keys: [
      [0, {}],
      [0.26, { 'upperArmL.x': -150, 'upperArmL.z': 8, 'forearmL.x': -14, 'shield.y': -44, 'torso.x': -10, 'torso.y': -10, 'head.x': -10,
        'crouch': -0.3, 'glow': 0.6 }],
      [0.45, { 'upperArmL.x': -62, 'upperArmL.z': -4, 'forearmL.x': -12, 'shield.y': -64, 'shield.x': 30, 'torso.x': 26, 'torso.y': -14,
        'head.x': 10, 'crouch': 2.4, 'stance': 0.7, 'lunge': 2.6, 'glow': 1 }],
      [0.6, { 'upperArmL.x': -60, 'upperArmL.z': -4, 'forearmL.x': -12, 'shield.y': -64, 'shield.x': 30, 'torso.x': 24, 'torso.y': -12,
        'head.x': 8, 'crouch': 2.2, 'stance': 0.7, 'lunge': 2.6, 'glow': 0.6 }],
      [0.85, {}],
    ],
  },
  sthrow: {
    name: 'sthrow', dur: 0.6, walk: 0.2, cooldown: 0.3,
    hits: [{ t: 0.34, from: 'shieldFace', shape: 'throw', radius: 0, power: 0, stagger: 0, tag: 'throw' }],
    keys: [
      [0, {}],
      [0.22, { 'torso.y': 40, 'upperArmL.x': -36, 'upperArmL.z': 28, 'forearmL.x': -80, 'shield.y': -20, 'crouch': 0.8, 'head.y': -10 }],
      [0.36, { 'torso.y': -30, 'torso.x': 8, 'upperArmL.x': -84, 'upperArmL.z': 8, 'forearmL.x': -10, 'shield.y': -80, 'lunge': 1.8, 'glow': 1 }],
      [0.6, {}],
    ],
  },
  counter: {
    name: 'counter', dur: 0.6, walk: 0, cooldown: 0, lockYaw: true,
    hits: [{ t: 0.16, from: 'shieldFace', shape: 'reach', radius: 12, power: 1.4, stagger: 2.2, tag: 'counter' }],
    keys: [
      [0, { ...{ 'upperArmL.x': -44, 'upperArmL.z': -16, 'forearmL.x': -50, 'shield.y': -70, 'crouch': 1.2 } }],
      [0.16, { 'torso.y': -20, 'torso.x': 12, 'upperArmL.x': -58, 'upperArmL.z': -6, 'forearmL.x': -24, 'shield.y': -70,
        'shoulderL.x': -20, 'crouch': 1.8, 'lunge': 3.4, 'head.y': 8, 'glow': 1 }],
      [0.32, { 'torso.y': -16, 'torso.x': 10, 'upperArmL.x': -54, 'upperArmL.z': -6, 'forearmL.x': -24, 'shield.y': -66,
        'shoulderL.x': -18, 'crouch': 1.6, 'lunge': 3.4, 'head.y': 6, 'glow': 0.6 }],
      [0.6, {}],
    ],
  },
  // CRANE CLAW: a long reach that clamps; then a lift and slam (or a throw)
  grab: {
    name: 'grab', dur: 0.6, walk: 0.2, cooldown: 0,
    hits: [{ t: 0.26, from: 'claw', shape: 'reach', radius: 10, power: 0.25, stagger: 0, tag: 'grab' }],
    keys: [
      [0, {}],
      [0.12, { 'torso.y': -20, 'upperArmR.x': 10, 'forearmR.x': -60, 'handR.x': -30, 'crouch': 0.8 }],
      [0.26, { 'torso.y': 30, 'torso.x': 12, 'upperArmR.x': -90, 'upperArmR.z': -2, 'forearmR.x': 0, 'handR.x': 18, 'crouch': 1.6,
        'lunge': 3.4, 'head.y': -12, 'glow': 1 }],
      [0.42, { 'torso.y': 26, 'torso.x': 10, 'upperArmR.x': -88, 'upperArmR.z': -2, 'forearmR.x': -4, 'handR.x': 8, 'crouch': 1.4,
        'lunge': 3.0, 'head.y': -10, 'glow': 0.6 }],
      [0.6, {}],
    ],
  },
  gslam: {
    name: 'gslam', dur: 1.2, walk: 0, cooldown: 0, lockYaw: true,
    hits: [
      { t: 0.15, from: 'claw', shape: 'throw', radius: 0, power: 0, stagger: 0, tag: 'lift' },
      { t: 0.75, from: 'claw', shape: 'quake', radius: 16, power: 1.7, stagger: 2, tag: 'gslam' },
    ],
    keys: [
      [0, { 'upperArmR.x': -88, 'forearmR.x': -4, 'torso.y': 24, 'lunge': 2 }],
      [0.45, { 'upperArmR.x': -160, 'upperArmR.z': -10, 'forearmR.x': -10, 'torso.x': -12, 'head.x': -14, 'crouch': -0.2, 'glow': 0.8 }],
      [0.75, { 'upperArmR.x': -40, 'upperArmR.z': -6, 'forearmR.x': -4, 'torso.x': 30, 'head.x': 10, 'crouch': 2.6, 'lunge': 2, 'stance': 0.8, 'glow': 1 }],
      [0.95, { 'upperArmR.x': -40, 'upperArmR.z': -6, 'forearmR.x': -4, 'torso.x': 28, 'head.x': 8, 'crouch': 2.4, 'lunge': 2, 'stance': 0.8, 'glow': 0.6 }],
      [1.2, {}],
    ],
  },
  gthrow: {
    name: 'gthrow', dur: 1.0, walk: 0, cooldown: 0, lockYaw: true,
    hits: [{ t: 0.5, from: 'claw', shape: 'throw', radius: 0, power: 0, stagger: 0, tag: 'gthrow' }],
    keys: [
      [0, { 'upperArmR.x': -88, 'forearmR.x': -4, 'torso.y': 24 }],
      [0.35, { 'torso.y': -50, 'upperArmR.x': -60, 'upperArmR.z': -70, 'forearmR.x': -20, 'crouch': 1.2, 'head.y': 14 }],
      [0.55, { 'torso.y': 40, 'torso.x': 8, 'upperArmR.x': -100, 'upperArmR.z': -6, 'forearmR.x': -6, 'lunge': 2, 'crouch': 1.4, 'glow': 1 }],
      [1.0, {}],
    ],
  },
  // DRAGON BLASTER: quick bolts (three, from the dragon head on the crane arm) and a charged beam (the game draws and
  // ticks the beam while the move plays, 0.25..1.4 s)
  bolts: {
    name: 'bolts', dur: 1.05, walk: 0.8, cooldown: 0.1,
    hits: [0.35, 0.5, 0.65].map((t) => ({ t, from: 'dragonMouth', shape: 'bolt' as const, radius: 3, power: 0.4, stagger: 0, tag: 'bolt' })),
    keys: [
      [0, {}],
      [0.25, { 'upperArmR.x': -62, 'upperArmR.z': -8, 'forearmR.x': -30, 'handR.x': -10, 'torso.y': 14, 'dragon.x': -10, 'head.y': -6, 'glow': 0.6 }],
      [0.8, { 'upperArmR.x': -64, 'upperArmR.z': -8, 'forearmR.x': -30, 'handR.x': -10, 'torso.y': 14, 'dragon.x': -14, 'head.y': -6, 'glow': 1 }],
      [1.05, {}],
    ],
  },
  beam: {
    name: 'beam', dur: 1.6, walk: 0.35, cooldown: 0.4,
    hits: [],
    keys: [
      [0, { 'upperArmR.x': -62, 'upperArmR.z': -8, 'forearmR.x': -30, 'handR.x': -10, 'torso.y': 14, 'dragon.x': -10, 'glow': 1 }],
      [0.2, { 'upperArmR.x': -66, 'upperArmR.z': -8, 'forearmR.x': -26, 'handR.x': -10, 'torso.y': 16, 'torso.x': -4, 'dragon.x': -14, 'crouch': 0.8, 'stance': 0.5, 'glow': 1 }],
      [1.4, { 'upperArmR.x': -66, 'upperArmR.z': -8, 'forearmR.x': -26, 'handR.x': -10, 'torso.y': 16, 'torso.x': -4, 'dragon.x': -14, 'crouch': 0.8, 'stance': 0.5, 'glow': 1 }],
      [1.6, {}],
    ],
  },
  // DIVE KICK from the air: right leg driven down and forward, the left tucked, arms back (the game flies it and ends
  // it on impact with cancel(); the duration is only a cap)
  divekick: {
    name: 'divekick', dur: 3, walk: 0, cooldown: 0.3, lockYaw: true,
    hits: [],
    keys: [
      [0, { 'air': 1 }],
      [0.2, { 'air': 1, 'legR.y': 1.5, 'legR.z': 7, 'legL.y': 6, 'legL.z': -2, 'torso.x': 14, 'upperArmR.x': 34, 'upperArmR.z': -40,
        'upperArmL.x': 30, 'upperArmL.z': 40, 'head.x': -12, 'glow': 1 }],
      [3, { 'air': 1, 'legR.y': 1.5, 'legR.z': 7, 'legL.y': 6, 'legL.z': -2, 'torso.x': 14, 'upperArmR.x': 34, 'upperArmR.z': -40,
        'upperArmL.x': 30, 'upperArmL.z': 40, 'head.x': -12, 'glow': 1 }],
    ],
  },
  // LANDING squash (after a jump, a flight or a dive kick)
  land: {
    name: 'land', dur: 0.5, walk: 0.3, cooldown: 0,
    hits: [],
    keys: [
      [0, { 'crouch': 2.8, 'stance': 0.7, 'torso.x': 14, 'head.x': 6, 'upperArmR.z': -24, 'upperArmL.z': 24 }],
      [0.5, {}],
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

/** R21: the weapon stances, added over idle / walk / run (blended by the game's weapon pick) */
export type StanceName = 'fists' | 'rotor' | 'shield' | 'claw' | 'blaster';
export const STANCES: Record<StanceName, Ch> = {
  // boxer: claw up by the chin, shield in front of the left side
  fists: { 'upperArmR.x': -26, 'upperArmR.z': -8, 'forearmR.x': -72, 'handR.x': -6, 'upperArmL.x': -22, 'upperArmL.z': 6, 'forearmL.x': -44,
    'shield.y': -24, 'torso.x': 4, 'crouch': 0.6, 'stance': 0.35, 'head.x': 4 },
  // the rotor arm held forward and out, clear of the body
  rotor: { 'upperArmR.x': -44, 'upperArmR.z': -26, 'forearmR.x': -36, 'upperArmL.x': -14, 'upperArmL.z': 8, 'forearmL.x': -30,
    'torso.y': 10, 'crouch': 0.5, 'stance': 0.4 },
  // the shield carried high in front (a lighter guard)
  shield: { 'upperArmL.x': -32, 'upperArmL.z': -8, 'upperArmL.y': -14, 'forearmL.x': -42, 'shield.y': -50, 'shoulderL.x': -6,
    'upperArmR.x': -14, 'forearmR.x': -40, 'torso.y': 8, 'crouch': 0.7, 'stance': 0.4 },
  // the crane arm reaching forward low, claw open
  claw: { 'upperArmR.x': -40, 'upperArmR.z': -10, 'forearmR.x': -18, 'handR.x': -16, 'upperArmL.x': -12, 'upperArmL.z': 8, 'forearmL.x': -30,
    'torso.x': 6, 'crouch': 0.6, 'stance': 0.35 },
  // the dragon arm up on the aim
  blaster: { 'upperArmR.x': -54, 'upperArmR.z': -8, 'forearmR.x': -32, 'handR.x': -10, 'dragon.x': -8, 'torso.y': 12,
    'upperArmL.x': -10, 'upperArmL.z': 8, 'forearmL.x': -24, 'crouch': 0.3 },
};
/** R21: flight pose (legs hang a little back, shield arm forward, claw arm back) and the jump tuck */
export const FLY_POSE: Ch = {
  'air': 1, 'legL.z': -0.8, 'legL.y': 0.4, 'legR.z': -1.6, 'legR.y': 1.2, 'upperArmR.x': 18, 'upperArmR.z': -22, 'forearmR.x': -30,
  'upperArmL.x': -34, 'upperArmL.z': 10, 'forearmL.x': -40, 'shield.y': -40, 'head.x': -8,
};
export const JUMP_POSE: Ch = { 'air': 1, 'legL.y': 3.2, 'legL.z': 1.5, 'legR.y': 4.2, 'legR.z': 0.5, 'upperArmR.z': -24, 'upperArmL.z': 24, 'torso.x': 6 };
