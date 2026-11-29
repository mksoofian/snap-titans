/**
 * R21 (cast=mil): the military TITAN's moves as key poses (the same idea as grandtitan/moves.ts, own groups and numbers).
 * Channels: '<group>.<x|y|z>' degrees on the model's groups (pelvis, torso, head, armR_upper, armR_fore, armL_upper,
 * armL_fore (the wrist: fist + rotary cannon), shield, tailfan, legX_upper, legX_lower), plus whole-body channels:
 *   crouch / rise (m, pelvis down / up), lunge (m, pelvis forward), lean / bank (deg), spin (deg about the up axis),
 *   legL.x|y|z / legR.x|y|z (m added to the sole's IK target in the body frame: x its left, y up, z forward).
 * Rotation signs (model frame: +z forward, +x its own LEFT, +y up): .x < 0 swings a hanging limb forward / up,
 * .z > 0 swings a hanging limb toward +x (the right arm in toward the body, the left arm out), .y > 0 turns toward +x.
 * Hits are tags at a time; the game (game/miltitan.ts) decides what is in reach and the damage.
 */
export type Ch = Record<string, number>;
export type Key = [number, Ch];
export interface MoveSpec {
  /** seconds */ dur: number;
  keys: Key[];
  /** hit moments: time (s) and a tag the game reads */
  hits: { t: number; tag: string }[];
  /** ground speed multiplier while it plays (0 = planted) */
  walk: number;
  /** the facing is held (no turning to the sight) */
  lock?: boolean;
  /** a LIGHT pressed after this time chains into the next light hit */
  chainAt?: number;
}

// The crane arm's upper arm lies along -x (sideways): its pitch (.x) mostly turns the long forearm forward / up about
// the shoulder line, its yaw (.y > 0) brings the elbow forward. The forearm hangs 33 deg forward of straight down at rest:
// upper.x + fore.x = -57 points it level forward, -27 about 60 deg (a hook punch at a Ridgeback's flank), -140 straight up.
const ARM_R_JAB: Ch = { 'armR_upper.x': -22, 'armR_upper.y': 28, 'armR_fore.x': -14, 'torso.y': 22, 'torso.x': 6, lunge: 1.6 };
const ARM_L_JAB: Ch = { 'armL_upper.x': -55, 'armL_upper.y': -14, 'armL_fore.x': -4, 'torso.y': -24, 'torso.x': 6, lunge: 1.8 };

export const MOVES: Record<string, MoveSpec> = {
  // LIGHT chain: crane hook punch, shield-side fist, knee
  jab: { dur: 0.42, walk: 0.35, chainAt: 0.2, hits: [{ t: 0.17, tag: 'jab' }], keys: [
    [0, {}], [0.07, { 'armR_upper.x': 10, 'armR_upper.y': -10, 'torso.y': -12 }], [0.17, ARM_R_JAB], [0.28, ARM_R_JAB], [0.42, {}]] },
  cross: { dur: 0.42, walk: 0.35, chainAt: 0.2, hits: [{ t: 0.17, tag: 'cross' }], keys: [
    [0, {}], [0.07, { 'armL_upper.x': -12, 'torso.y': 12 }], [0.17, ARM_L_JAB], [0.28, ARM_L_JAB], [0.42, {}]] },
  knee: { dur: 0.56, walk: 0.2, hits: [{ t: 0.24, tag: 'knee' }], keys: [
    [0, {}], [0.1, { 'legR.y': 3, 'legR.z': 1, 'armR_upper.x': 20, 'armL_upper.x': -30, lean: -4 }],
    [0.24, { 'legR.y': 8, 'legR.z': 6.5, 'armR_upper.x': 30, 'armL_upper.x': -50, lean: 6, lunge: 2.2, rise: 0.6 }],
    [0.36, { 'legR.y': 7, 'legR.z': 5, lean: 5, lunge: 2 }], [0.56, {}]] },
  // HEAVY: the crane arm hammers down overhead, a ground ring
  heavy: { dur: 0.95, walk: 0.1, hits: [{ t: 0.55, tag: 'heavy' }], keys: [
    [0, {}], [0.32, { 'armR_upper.x': -110, 'armR_upper.y': 15, 'armR_fore.x': -30, 'torso.x': -10, 'torso.y': 18, lean: -6, rise: 0.8 }],
    [0.55, { 'armR_upper.x': -12, 'armR_upper.y': 22, 'armR_fore.x': -6, 'torso.x': 20, 'torso.y': 22, lean: 10, crouch: 1.6, lunge: 2.5 }],
    [0.72, { 'armR_upper.x': -10, 'armR_upper.y': 20, 'armR_fore.x': -5, 'torso.x': 18, 'torso.y': 18, lean: 9, crouch: 1.4, lunge: 2.4 }], [0.95, {}]] },
  // GRAB + THROW with the crane hook: reach, clamp (0.3), lift (0.8), swing round and throw (1.08)
  grab: { dur: 1.45, walk: 0, lock: true, hits: [{ t: 0.3, tag: 'clamp' }, { t: 1.08, tag: 'throw' }], keys: [
    [0, {}], [0.3, { 'armR_upper.x': -16, 'armR_upper.y': 28, 'armR_fore.x': -12, 'torso.y': 24, lunge: 2.4, lean: 6 }],
    [0.45, { 'armR_upper.x': -18, 'armR_upper.y': 28, 'armR_fore.x': -12, 'torso.y': 24, lunge: 2 }],
    [0.8, { 'armR_upper.x': -70, 'armR_upper.y': 20, 'armR_fore.x': -20, 'torso.y': 28, 'torso.x': -8, lean: -6, rise: 0.6 }],
    [1.08, { 'armR_upper.x': -30, 'armR_upper.y': 40, 'armR_fore.x': -10, 'torso.y': -40, 'torso.x': 12, lean: 8, lunge: 1.5 }],
    [1.25, { 'armR_upper.x': -10, 'armR_upper.y': 20, 'torso.y': -30, lean: 5 }], [1.45, {}]] },
  // SHIELD BASH (LIGHT while blocking, the dash attack, the perfect-block counter)
  bash: { dur: 0.6, walk: 0.5, hits: [{ t: 0.22, tag: 'bash' }], keys: [
    [0, { 'armL_upper.x': -40, 'armL_upper.y': -42, 'torso.y': 10 }],
    [0.1, { 'armL_upper.x': -30, 'armL_upper.y': -38, 'torso.y': 24, lean: -4 }],
    [0.22, { 'armL_upper.x': -52, 'armL_upper.y': -46, 'armL_upper.z': 6, 'torso.y': -14, lean: 9, lunge: 4.5 }],
    [0.38, { 'armL_upper.x': -50, 'armL_upper.y': -44, 'torso.y': -10, lean: 7, lunge: 4 }], [0.6, {}]] },
  // MEGA SPIN DOUBLE KICK: a jumping spin (two full turns), the right leg kicks at 0.45, the left (the launcher) at 0.86
  spinkick: { dur: 1.3, walk: 0.6, lock: true, hits: [{ t: 0.45, tag: 'kick1' }, { t: 0.86, tag: 'kick2' }], keys: [
    [0, { crouch: 0 }], [0.12, { crouch: 1.4, 'armR_upper.z': -20, 'armL_upper.z': 20 }],
    [0.3, { spin: 200, 'legR.y': 4, 'legR.z': 4, 'armR_upper.z': -40, 'armL_upper.z': 40, lean: -4 }],
    [0.45, { spin: 340, 'legR.y': 10, 'legR.z': 11, 'legR.x': -1, 'armR_upper.z': -55, 'armL_upper.z': 50, lean: -12, bank: 8 }],
    [0.6, { spin: 470, 'legR.y': 3, 'legR.z': 3, 'legL.y': 3, 'armR_upper.z': -45, 'armL_upper.z': 45 }],
    [0.86, { spin: 700, 'legL.y': 11, 'legL.z': 12, 'legL.x': 1, 'armR_upper.z': -55, 'armL_upper.z': 55, lean: -14, bank: -8 }],
    [1.0, { spin: 720, 'legL.y': 6, 'legL.z': 6, 'armR_upper.z': -30, 'armL_upper.z': 30 }],
    [1.15, { spin: 720, crouch: 1.5 }], [1.3, { spin: 720 }]] },
  // DIVE KICK out of the air (held until the impact; the game cancels it on landing)
  dive: { dur: 3, walk: 1, lock: true, hits: [], keys: [
    [0, {}], [0.2, { lean: 32, 'legR.y': 5, 'legR.z': 9, 'legL.y': 7, 'legL.z': -2, 'armR_upper.x': 40, 'armL_upper.x': 30, 'armR_upper.z': -25, 'armL_upper.z': 25 }],
    [3, { lean: 32, 'legR.y': 5, 'legR.z': 9, 'legL.y': 7, 'legL.z': -2, 'armR_upper.x': 40, 'armL_upper.x': 30, 'armR_upper.z': -25, 'armL_upper.z': 25 }]] },
  // ROTOR BLADES stance: saw swings with the crane forearm (forehand, backhand, overhead)
  sawF: { dur: 0.4, walk: 0.5, chainAt: 0.2, hits: [{ t: 0.14, tag: 'saw' }, { t: 0.2, tag: 'saw' }], keys: [
    [0, { 'armR_upper.x': -20, 'armR_upper.y': -10, 'armR_fore.x': -8, 'torso.y': -30 }],
    [0.17, { 'armR_upper.x': -14, 'armR_upper.y': 35, 'armR_fore.x': -6, 'torso.y': 30, lunge: 2, lean: 6 }],
    [0.3, { 'armR_upper.x': -16, 'armR_upper.y': 50, 'armR_fore.x': -8, 'torso.y': 42, lunge: 1.5 }], [0.4, { 'armR_upper.x': -20, 'armR_upper.y': 18, 'armR_fore.x': -8 }]] },
  sawB: { dur: 0.4, walk: 0.5, chainAt: 0.2, hits: [{ t: 0.14, tag: 'saw' }, { t: 0.2, tag: 'saw' }], keys: [
    [0, { 'armR_upper.x': -16, 'armR_upper.y': 50, 'armR_fore.x': -8, 'torso.y': 42 }],
    [0.17, { 'armR_upper.x': -14, 'armR_upper.y': 15, 'armR_fore.x': -6, 'torso.y': -10, lunge: 2, lean: 6 }],
    [0.3, { 'armR_upper.x': -20, 'armR_upper.y': -10, 'armR_fore.x': -8, 'torso.y': -30, lunge: 1.5 }], [0.4, { 'armR_upper.x': -20, 'armR_upper.y': 18, 'armR_fore.x': -8 }]] },
  sawO: { dur: 0.55, walk: 0.3, hits: [{ t: 0.3, tag: 'saw3' }], keys: [
    [0, { 'armR_upper.x': -28, 'armR_upper.y': 18, 'armR_fore.x': -14 }], [0.16, { 'armR_upper.x': -110, 'armR_upper.y': 10, 'armR_fore.x': -25, 'torso.x': -8, rise: 0.6 }],
    [0.3, { 'armR_upper.x': -14, 'armR_upper.y': 22, 'armR_fore.x': -8, 'torso.x': 18, lean: 8, lunge: 2.5, crouch: 1 }],
    [0.55, { 'armR_upper.x': -28, 'armR_upper.y': 18, 'armR_fore.x': -14 }]] },
  // blasters (short recoil poses; the aim stance holds the arm on the sight between them)
  hookshot: { dur: 0.5, walk: 0.6, hits: [{ t: 0.1, tag: 'hookshot' }], keys: [
    [0, { 'armR_upper.x': -36, 'armR_upper.y': 22, 'armR_fore.x': -20, 'torso.y': 18 }], [0.12, { 'armR_upper.x': -30, 'armR_upper.y': 22, 'armR_fore.x': -16, 'torso.y': 14, lean: -3 }],
    [0.5, { 'armR_upper.x': -36, 'armR_upper.y': 22, 'armR_fore.x': -20, 'torso.y': 18 }]] },
  salvo: { dur: 0.9, walk: 0.6, hits: [{ t: 0.3, tag: 'salvo' }], keys: [
    [0, {}], [0.25, { 'tailfan.x': -38, crouch: 0.8, lean: 6 }], [0.6, { 'tailfan.x': -38, crouch: 0.6, lean: 5 }], [0.9, {}]] },
  mortar: { dur: 0.7, walk: 0.6, hits: [{ t: 0.22, tag: 'mortar' }], keys: [
    [0, {}], [0.2, { 'torso.x': 10, crouch: 0.9, 'head.x': 10 }], [0.32, { 'torso.x': 4, crouch: 0.4 }], [0.7, {}]] },
  // the hit reaction (a big monster hit)
  flinch: { dur: 0.45, walk: 0.5, hits: [], keys: [[0, {}], [0.1, { 'torso.x': -10, lean: -6, 'head.x': -12, crouch: 0.6 }], [0.45, {}]] },
};

/** held stances (blended in / out over 0.2 s) */
export const STANCES: Record<string, Ch> = {
  /** BLOCK: the shield swung across the front, a crouch */
  block: { 'armL_upper.x': -42, 'armL_upper.y': -44, 'armL_upper.z': 4, 'armL_fore.x': -6, 'torso.y': 12, crouch: 0.9, 'armR_upper.x': -10, 'armR_fore.x': -8 },
  /** ROTOR BLADES: the saw arm carried forward */
  saw: { 'armR_upper.x': -20, 'armR_upper.y': 18, 'armR_fore.x': -8, 'torso.y': 10 },
  /** grinding: the saw pressed into the body in front */
  grind: { 'armR_upper.x': -14, 'armR_upper.y': 30, 'armR_fore.x': -6, 'torso.y': 20, 'torso.x': 8, lean: 6, lunge: 1.5 },
  /** blaster aims (the game adds the sight's pitch) */
  cannon: { 'armL_upper.x': -50, 'armL_upper.y': -8, 'armL_fore.x': -4, 'torso.y': -16 },
  hook: { 'armR_upper.x': -36, 'armR_upper.y': 22, 'armR_fore.x': -20, 'torso.y': 18 },
  beam: { 'armL_upper.x': -46, 'armL_upper.y': -48, 'armL_upper.z': 4, 'torso.y': 14, crouch: 0.5 },
  /** fists up (first person and between punches) */
  guard: { 'armR_upper.x': -12, 'armR_upper.y': 15, 'armR_fore.x': -14, 'armL_upper.x': -30, 'torso.x': 4 },
};

/** the jump tuck and the flight pose */
export const JUMP_POSE: Ch = { 'legR.y': 3.5, 'legR.z': 1.5, 'legL.y': 2, 'legL.z': -1, 'armR_upper.z': -14, 'armL_upper.z': 14 };
export const FLY_POSE: Ch = { 'legR.y': 1.5, 'legR.z': -1.5, 'legL.y': 2.5, 'legL.z': -2.5, 'armR_upper.x': 12, 'armR_upper.z': -16, 'armL_upper.x': 8, 'armL_upper.z': 14, 'tailfan.x': 18 };
/** the transition: crouched on one knee (k 0) rising to the stand (k 1) */
export const KNEEL_POSE: Ch = { crouch: 4.2, 'legR.z': 3, 'legL.z': -3, 'legL.y': 1.5, 'torso.x': 18, 'head.x': 10, 'armR_upper.x': -10, 'armL_upper.x': -15, lean: 6 };
export const HERO_POSE: Ch = { 'armR_upper.x': -70, 'armR_upper.y': 15, 'armR_fore.x': -20, 'armL_upper.x': -40, 'armL_upper.y': -30, 'torso.x': -4, 'head.x': -6, 'tailfan.x': -20 };
