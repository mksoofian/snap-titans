/**
 * R22 / R23 (cast=mil only): the five military STANDING FORMS brawl, each in its own style. Data only; played by
 * game/milbrawl.ts. The move model is the teen robot fighting's (machines/styles.ts `Move` / `Hit`: dur, hits at u,
 * chainAt, lunge assist, fwd drive, hop, dive, invuln, armour), so the two casts share one way of describing a move.
 *
 * Key tracks drive the military standing-form rig (machines/forms.ts `Pose` channels, offsets ON TOP of each form's rest
 * stance; the walk and idle breathing are added by machines/index.ts poseForm):
 *   bp / by / br  body pitch (+ leans forward) / yaw (+ turns the chest to its left, so the RIGHT shoulder comes
 *                 forward) / roll, about the hip centre (deg)
 *   dy / dz       body lift / lunge forward (m)
 *   al / ar       arm pitch at the shoulder (deg; -90 = straight forward, -180 = straight up)
 *   alr / arr     arm roll (deg; + swings the left arm out, - swings the right arm out)
 *   hp / hy       head pitch (+ nods down) / yaw;  tp tail pitch (+ swings the tail up and forward over the back)
 *   ll / lr       leg pitch at the hip (deg; -90 = a kick straight forward at hip height)
 *   el / er       elbow bend L / R; kl / kr knee bend L / R (deg; consistency pass: two-segment limbs on all five;
 *                 Phoenix el / er flap its outer wings, Aspidochelone el / er bend its hind knees). Moves rarely set
 *                 them by hand: `articulate` below writes them from the move's own hits (chamber, strike, recover).
 *
 * Buttons (cast=mil, standing): LIGHT = fire (LMB / RT) when a body is in reach (out of reach it fires the gun); HEAVY
 * = special (RMB / LT); SIGNATURE = grab (F / pad X); BLOCK = brace (Shift / pad B, hold); DASH = dash (X / D-pad down)
 * and LIGHT during or just after it = the DASH ATTACK.
 */
import type { MachineId } from '../types';
import type { Ch, Key, Move } from './styles';
import { MIL_REST } from './forms';

export interface MilBlock { arc: number; k: number; perfect: number; keys: Key[]; counter?: Move }
export interface MilStyle {
  label: string;
  /** the HUD's words for this machine's buttons */
  btn: { light: string; heavy: string; sig: string; dash: string; block: string };
  /** the 3-hit light chain */
  light: [Move, Move, Move];
  heavy: Move;
  /** the launcher or grab, on its own refill */
  sig: Move & { cd: number };
  dashAtk: Move;
  /** LIGHT in the air (Phoenix): the dive */
  air?: Move;
  block: MilBlock;
  /** chest height the strikes are measured from (m above the feet) */
  chest: number;
  /** the guard stance held while the first-person view is on (fists in the frame), idle only */
  fpGuard: Key[];
}

const hold = (c: Record<string, number>): Key[] => [[0, c], [1, c]];

// ---------------------------------------------------------------------------------------------------------- Kitsune
// Fast kicks and tail-launcher flicks. A claw jab (the fists in the first-person frame), a snap kick, a flying kick; HEAVY an axe kick; SIGNATURE the nine
// tails flick up and over the shoulders into the monster and launch it (knock-down).
const KIT: MilStyle = {
  label: 'KITSUNE', chest: 6.5,
  btn: { light: 'jab + kicks', heavy: 'axe kick', sig: 'tail flick', dash: 'dash kick', block: 'block' },
  light: [
    { name: 'claw jab', dur: 0.24, chainAt: 0.45, lunge: 4, lungeU: [0.05, 0.4], hits: [{ u: 0.42, dmg: 16, reach: 12, arc: 70, fx: 'jab' }],
      keys: [[0, { al: -74, ar: -70, alr: -24, arr: 24 }], [0.18, { bp: 2, by: -10, al: -76, ar: -56, alr: -24, arr: 10 }], [0.42, { bp: 8, by: 22, dz: 1.3, al: -74, alr: -24, ar: -86, arr: 16, ll: -8, lr: 10 }], [0.66, { bp: 6, by: 18, dz: 1.1, al: -74, alr: -22, ar: -80, arr: 14 }], [1, {}]] },
    { name: 'snap kick R', dur: 0.26, chainAt: 0.45, lunge: 4, lungeU: [0.05, 0.4], hits: [{ u: 0.42, dmg: 16, reach: 12, arc: 70, fx: 'kick' }],
      keys: [[0, {}], [0.2, { bp: -6, lr: 12, dy: -0.2, ar: -40, al: -60 }], [0.42, { bp: -14, lr: -88, ll: 10, dz: 1.2, by: -12, ar: -30, al: -70, alr: -10 }], [0.66, { bp: -10, lr: -70, dz: 1.1, ar: -30, al: -60 }], [1, {}]] },
    { name: 'flying kick', dur: 0.42, chainAt: 0.6, lunge: 5, lungeU: [0.05, 0.45], hop: 7, hopU: 0.12,
      hits: [{ u: 0.5, dmg: 26, reach: 12, arc: 80, fx: 'kick', stun: 0.6, big: 1.3, stop: 3 }],
      keys: [[0, {}], [0.15, { bp: 6, ll: 22, lr: 22, dy: -0.3, al: -50, ar: -50 }], [0.5, { bp: -24, ll: -8, lr: -108, dz: 1.6, al: -95, ar: 10, alr: -14 }], [0.75, { bp: -18, lr: -90, dz: 1.4, al: -70 }], [1, {}]] },
  ],
  heavy: { name: 'axe kick', dur: 0.62, lunge: 3, lungeU: [0.1, 0.45],
    hits: [{ u: 0.56, dmg: 46, reach: 12, arc: 80, fx: 'flip', stun: 1.0, knock: 3, big: 1.5, stop: 5 }],
    keys: [[0, {}], [0.32, { bp: -22, ll: -150, dy: 0.3, al: -40, ar: -40, alr: 20, arr: -20 }], [0.56, { bp: 28, ll: -40, dz: 2.0, dy: -0.4, hp: -10, al: -20, ar: -20 }], [0.8, { bp: 20, ll: -20, dz: 1.6 }], [1, {}]] },
  sig: { name: 'tail flick', cd: 5, dur: 0.75, lunge: 3, lungeU: [0.05, 0.35],
    hits: [{ u: 0.45, dmg: 56, reach: 13, arc: 90, fx: 'flip', toss: 7, big: 1.7, stop: 6 }],
    keys: [[0, {}], [0.25, { bp: 16, tp: -30, dy: -0.5, ll: 10, lr: 10, hp: 6, al: -30, ar: -30 }], [0.45, { bp: -22, tp: 88, dy: 0.4, dz: 1.0, hp: -14, al: -60, ar: -60 }], [0.7, { bp: -12, tp: 60, dz: 0.8, al: -40, ar: -40 }], [1, {}]] },
  dashAtk: { name: 'dash kick', dur: 0.38, fwd: [24, 0.05, 0.5], invuln: [0, 0.45],
    hits: [{ u: 0.4, dmg: 30, reach: 12, arc: 90, fx: 'kick', big: 1.3, stop: 3 }],
    keys: [[0, { bp: -10, lr: -60, dz: 0.5, ar: -40 }], [0.4, { bp: -20, lr: -100, dz: 1.2, al: -30, ar: -60 }], [1, {}]] },
  block: { arc: 70, k: 0.35, perfect: 0.2, keys: hold({ al: -98, ar: -98, alr: -26, arr: 26, bp: 4, hp: 6 }) },
  fpGuard: hold({ al: -74, ar: -70, alr: -24, arr: 24, bp: -4 }),
};

// --------------------------------------------------------------------------------------------------------- Behemoth
// Slow, heavy: two big hooks and a headbutt; HEAVY the blade slam (both forearm blades overhead and down, a shockwave);
// SIGNATURE grab and slam (both fists clamp it, heave it up, slam it down: knock-down). Armour while slamming.
const BEH: MilStyle = {
  label: 'BEHEMOTH', chest: 6.4,
  btn: { light: 'hooks', heavy: 'blade slam', sig: 'grab + slam', dash: 'barge', block: 'blade block' },
  light: [
    { name: 'hook R', dur: 0.5, chainAt: 0.7, lunge: 3, lungeU: [0.15, 0.48], hits: [{ u: 0.5, dmg: 34, reach: 12, arc: 70, fx: 'bash', big: 1.2 }],
      keys: [[0, {}], [0.3, { by: -22, ar: 20, bp: 4 }], [0.5, { by: 28, ar: -95, arr: 22, bp: 12, dz: 1.4 }], [0.72, { by: 24, ar: -85, arr: 16, bp: 10, dz: 1.2 }], [1, {}]] },
    { name: 'hook L', dur: 0.5, chainAt: 0.7, lunge: 3, lungeU: [0.15, 0.48], hits: [{ u: 0.5, dmg: 34, reach: 12, arc: 70, fx: 'bash', big: 1.2 }],
      keys: [[0, {}], [0.3, { by: 22, al: 20, bp: 4 }], [0.5, { by: -28, al: -95, alr: -22, bp: 12, dz: 1.4 }], [0.72, { by: -24, al: -85, alr: -16, bp: 10, dz: 1.2 }], [1, {}]] },
    { name: 'headbutt', dur: 0.7, chainAt: 0.75, lunge: 4, lungeU: [0.15, 0.5], armour: true,
      hits: [{ u: 0.55, dmg: 56, reach: 12, arc: 60, fx: 'horn', stun: 0.8, big: 1.5, stop: 4 }],
      keys: [[0, {}], [0.3, { bp: -16, hp: -24, dz: -0.6, al: -20, ar: -20 }], [0.55, { bp: 34, hp: 30, dz: 2.4, dy: -0.3, al: 10, ar: 10 }], [0.75, { bp: 26, hp: 22, dz: 2 }], [1, {}]] },
  ],
  heavy: { name: 'blade slam', dur: 1.1, lunge: 3, lungeU: [0.1, 0.45], armour: true,
    hits: [{ u: 0.6, dmg: 80, reach: 12.5, arc: 80, fx: 'pound', stun: 1.4, knock: 4, quake: [14, 24], big: 2, stop: 6 }],
    keys: [[0, {}], [0.35, { bp: -18, ar: -175, al: -175, alr: 10, arr: -10, dy: 0.4 }], [0.6, { bp: 40, ar: -40, al: -40, dz: 2.2, dy: -0.6, hp: 10 }], [0.85, { bp: 34, ar: -35, al: -35, dz: 2 }], [1, {}]] },
  sig: { name: 'grab + slam', cd: 7, dur: 1.6, lunge: 4, lungeU: [0.05, 0.3], armour: true,
    hits: [{ u: 0.28, dmg: 20, reach: 12, arc: 60, fx: 'clamp', pin: 1.2 }, { u: 0.72, dmg: 50, reach: 13, arc: 90, fx: 'throw', toss: 4, stun: 1.6, big: 2, stop: 6 }],
    keys: [[0, {}], [0.2, { al: -95, ar: -95, alr: -28, arr: 28, bp: 14, dz: 1.2 }], [0.32, { al: -92, ar: -92, alr: -8, arr: 8, bp: 16, dz: 1.4 }], [0.55, { al: -160, ar: -160, bp: -14, dy: 0.5, dz: 0.4 }],
      [0.72, { al: -50, ar: -50, bp: 38, dz: 2.2, dy: -0.5 }], [0.88, { al: -40, ar: -40, bp: 28, dz: 1.8 }], [1, {}]] },
  dashAtk: { name: 'shoulder barge', dur: 0.45, fwd: [20, 0.05, 0.55], armour: true,
    hits: [{ u: 0.55, dmg: 34, reach: 12, arc: 80, fx: 'charge', knock: 6, big: 1.4, stop: 3 }],
    keys: [[0, { by: -30, bp: 14 }], [0.45, { by: -34, bp: 20, dz: 1.2, ar: -20 }], [1, {}]] },
  block: { arc: 80, k: 0.25, perfect: 0.2, keys: hold({ al: -82, ar: -82, alr: -40, arr: 40, bp: 8, hp: 10 }) },
  fpGuard: hold({ al: -70, ar: -72, alr: 10, arr: -10, bp: -2 }),
};

// ------------------------------------------------------------------------------------------------------------ Ladon
// Reach: hook whips with the short crane-hook arm, a long boom jab, a backhand whip; HEAVY the boom smash; SIGNATURE grab
// and throw (the grab hand clamps it, the torso wheels round and flings it: knock-down).
const LAD: MilStyle = {
  label: 'LADON', chest: 6.8,
  btn: { light: 'hook whips', heavy: 'boom smash', sig: 'grab + throw', dash: 'hook lunge', block: 'boom block' },
  light: [
    { name: 'hook whip', dur: 0.4, chainAt: 0.55, lunge: 3, lungeU: [0.1, 0.45], hits: [{ u: 0.45, dmg: 24, reach: 13, arc: 60, fx: 'hook' }],
      keys: [[0, {}], [0.25, { by: 24, al: -60, alr: 40 }], [0.45, { by: -26, al: -95, alr: -50, bp: 8, dz: 0.8 }], [0.7, { by: -30, al: -80, alr: -60 }], [1, {}]] },
    { name: 'boom jab', dur: 0.42, chainAt: 0.55, lunge: 3, lungeU: [0.1, 0.45], hits: [{ u: 0.45, dmg: 24, reach: 13.5, arc: 50, fx: 'jab' }],
      keys: [[0, {}], [0.25, { by: -12, ar: 10, bp: -4 }], [0.45, { by: 18, ar: -70, bp: 12, dz: 1.2 }], [0.7, { by: 16, ar: -62, bp: 10, dz: 1.0 }], [1, {}]] },
    { name: 'backhand whip', dur: 0.55, chainAt: 0.6, lunge: 2, lungeU: [0.1, 0.4], hits: [{ u: 0.5, dmg: 32, reach: 13.5, arc: 80, fx: 'hook', knock: 3, big: 1.3, stop: 3 }],
      keys: [[0, {}], [0.3, { by: -34, al: -80, alr: -60, bp: 4 }], [0.5, { by: 40, al: -100, alr: 50, bp: 10, dz: 0.8 }], [0.75, { by: 44, al: -80, alr: 56 }], [1, {}]] },
  ],
  heavy: { name: 'boom smash', dur: 0.85, lunge: 3, lungeU: [0.1, 0.45],
    hits: [{ u: 0.6, dmg: 56, reach: 13.5, arc: 60, fx: 'pound', stun: 1.0, big: 1.6, stop: 5 }],
    keys: [[0, {}], [0.35, { bp: -16, ar: -150, dy: 0.3 }], [0.6, { bp: 30, ar: -50, dz: 1.6, dy: -0.3 }], [0.85, { bp: 24, ar: -45, dz: 1.4 }], [1, {}]] },
  sig: { name: 'grab + throw', cd: 6, dur: 1.4, lunge: 4, lungeU: [0.05, 0.28],
    hits: [{ u: 0.3, dmg: 20, reach: 13.5, arc: 60, fx: 'clamp', pin: 1.0 }, { u: 0.74, dmg: 46, reach: 14, arc: 80, fx: 'throw', toss: 12, stun: 1.6, big: 1.9, stop: 6 }],
    keys: [[0, {}], [0.2, { ar: -75, bp: 14, dz: 1.2, by: -8 }], [0.32, { ar: -72, arr: 12, bp: 16, dz: 1.4 }], [0.55, { ar: -120, by: -40, bp: -8, dy: 0.3 }],
      [0.74, { ar: -60, by: 60, bp: 18, dz: 1.0 }], [0.9, { ar: -40, by: 44, bp: 10 }], [1, {}]] },
  dashAtk: { name: 'hook lunge', dur: 0.42, fwd: [22, 0.05, 0.5],
    hits: [{ u: 0.42, dmg: 30, reach: 13, arc: 70, fx: 'hook', big: 1.3, stop: 3 }],
    keys: [[0, { bp: 12, al: -40 }], [0.42, { bp: 18, al: -100, alr: -30, by: -20, dz: 1.2 }], [1, {}]] },
  block: { arc: 70, k: 0.3, perfect: 0.2, keys: hold({ ar: -70, arr: 30, by: -20, bp: 6, al: -50, alr: -20 }) },
  fpGuard: hold({ al: -62, alr: 8, ar: -50, arr: -6, bp: -2 }),
};

// ---------------------------------------------------------------------------------------------------------- Phoenix
// Aerial: rotor slashes left and right with the wing bar and a full spin slash; HEAVY a jump and DIVE KICK; SIGNATURE
// the rising rotor (a jump spinning, the second cut launches it); LIGHT in the air = the dive.
const PHX_DIVE: Move = { name: 'dive kick', dur: 0.85, hop: 12, hopU: 0.08, dive: [0.4, 36],
  hits: [{ u: 0.75, dmg: 48, reach: 11, arc: 100, fx: 'dive', stun: 0.8, quake: [9, 12], big: 1.6, stop: 5 }],
  keys: [[0, {}], [0.1, { bp: 6, ll: 20, lr: 20, al: -30 }], [0.4, { bp: -36, ll: -80, lr: -60, al: -50, tp: 30 }], [0.75, { bp: -30, ll: -75, lr: -55, al: -50, tp: 26 }], [1, {}]] };
const PHX: MilStyle = {
  label: 'PHOENIX', chest: 5,
  btn: { light: 'rotor slashes', heavy: 'dive kick', sig: 'rising rotor', dash: 'strafe slash', block: 'wing guard' },
  light: [
    { name: 'rotor slash R', dur: 0.3, chainAt: 0.5, lunge: 4, lungeU: [0.1, 0.45], hits: [{ u: 0.45, dmg: 18, reach: 12, arc: 80, fx: 'slash' }],
      keys: [[0, {}], [0.25, { by: -30, alr: -20, bp: 4 }], [0.45, { by: 40, alr: 24, al: -20, bp: 10, dz: 1.0 }], [0.7, { by: 44, alr: 22, dz: 0.9 }], [1, {}]] },
    { name: 'rotor slash L', dur: 0.3, chainAt: 0.5, lunge: 4, lungeU: [0.1, 0.45], hits: [{ u: 0.45, dmg: 18, reach: 12, arc: 80, fx: 'slash' }],
      keys: [[0, {}], [0.25, { by: 30, alr: 20, bp: 4 }], [0.45, { by: -40, alr: -24, al: -20, bp: 10, dz: 1.0 }], [0.7, { by: -44, alr: -22, dz: 0.9 }], [1, {}]] },
    { name: 'spin slash', dur: 0.45, chainAt: 0.6, lunge: 2, lungeU: [0.05, 0.3], hits: [{ u: 0.5, dmg: 28, reach: 13, arc: 180, fx: 'spin', knock: 3, big: 1.3, stop: 3 }],
      keys: [[0, {}], [0.2, { by: -30, al: -10 }], [0.5, { by: 200, al: -30, alr: 10, dy: 0.4 }], [0.8, { by: 330, al: -20 }], [1, { by: 360 }]] },
  ],
  heavy: PHX_DIVE,
  sig: { name: 'rising rotor', cd: 5, dur: 0.9, hop: 13, hopU: 0.1, lunge: 3, lungeU: [0.05, 0.3], invuln: [0.1, 0.7],
    hits: [{ u: 0.35, dmg: 24, reach: 12.5, arc: 180, fx: 'spin' }, { u: 0.6, dmg: 36, reach: 12.5, arc: 180, fx: 'spin', toss: 5, stun: 1.0, big: 1.6, stop: 5 }],
    keys: [[0, {}], [0.1, { dy: -0.4, bp: 6 }], [0.35, { by: 250, al: -40, alr: 20, bp: -10 }], [0.6, { by: 500, al: -40, alr: 20, bp: -10 }], [0.85, { by: 700, al: -20 }], [1, { by: 720 }]] },
  air: { ...PHX_DIVE, name: 'air dive', dur: 0.55, hop: undefined, hopU: undefined, dive: [0.1, 36],
    hits: [{ u: 0.7, dmg: 40, reach: 11, arc: 100, fx: 'dive', stun: 0.6, quake: [8, 10], big: 1.5, stop: 4 }] },
  dashAtk: { name: 'strafe slash', dur: 0.38, fwd: [26, 0.05, 0.5], invuln: [0, 0.4],
    hits: [{ u: 0.4, dmg: 28, reach: 12, arc: 90, fx: 'slash', big: 1.3, stop: 3 }],
    keys: [[0, { bp: 14, alr: -20, by: -20 }], [0.4, { bp: 18, by: 40, alr: 26, dz: 1 }], [1, {}]] },
  block: { arc: 80, k: 0.35, perfect: 0.2, keys: hold({ al: -40, bp: -6, hp: 8 }) },
  fpGuard: hold({ al: -34, el: 34, er: 34, bp: -2 }),
};

// ---------------------------------------------------------------------------------------------------- Aspidochelone
// The shell: two shell bashes and a head ram; HEAVY the shell spin (two full turns, everything round it); SIGNATURE the
// shell slam (rears up on its hind legs and crashes down: shockwave, knock-down); BLOCK = the best guard (front 100 deg,
// x0.1) and a block raised just before the hit counters with a bash.
const ASP_BASH = (side: number): Move => ({ name: side > 0 ? 'shell bash L' : 'shell bash R', dur: 0.42, chainAt: 0.6, lunge: 4, lungeU: [0.15, 0.48],
  hits: [{ u: 0.5, dmg: 26, reach: 12, arc: 70, fx: 'bash' }],
  keys: [[0, {}], [0.25, { bp: -8, dz: -0.8, hp: 12, ll: 10, lr: 10 }], [0.5, { bp: 12, dz: 2.4, br: -6 * side, hp: -8, ll: -20, lr: -20 }], [0.72, { bp: 8, dz: 2.0, br: -4 * side }], [1, {}]] });
const ASP: MilStyle = {
  label: 'ASPIDOCHELONE', chest: 5,
  btn: { light: 'shell bashes', heavy: 'shell spin', sig: 'shell slam', dash: 'shell slide', block: 'shell guard' },
  light: [
    ASP_BASH(1), ASP_BASH(-1),
    { name: 'head ram', dur: 0.55, chainAt: 0.6, lunge: 4, lungeU: [0.15, 0.5], hits: [{ u: 0.55, dmg: 38, reach: 12, arc: 60, fx: 'shield', stun: 0.6, big: 1.3, stop: 3 }],
      keys: [[0, {}], [0.3, { hp: 20, bp: -6, dz: -0.6 }], [0.55, { hp: -20, bp: 10, dz: 2.8 }], [0.75, { hp: -14, dz: 2.2 }], [1, {}]] },
  ],
  heavy: { name: 'shell spin', dur: 1.1, lunge: 2, lungeU: [0.05, 0.3], invuln: [0.15, 0.8],
    hits: [{ u: 0.4, dmg: 30, reach: 13, arc: 180, fx: 'roll' }, { u: 0.7, dmg: 40, reach: 13, arc: 180, fx: 'roll', knock: 5, stun: 1.0, big: 1.6, stop: 5 }],
    keys: [[0, {}], [0.15, { dy: 0.5, ll: -30, lr: -30, al: 30, ar: 30 }], [0.4, { by: 300, dy: 0.6, ll: -30, lr: -30, al: 30, ar: 30 }], [0.7, { by: 560, dy: 0.6, ll: -30, lr: -30, al: 30, ar: 30 }], [0.9, { by: 700 }], [1, { by: 720 }]] },
  sig: { name: 'shell slam', cd: 6, dur: 1.3, lunge: 3, lungeU: [0.05, 0.35], armour: true,
    hits: [{ u: 0.6, dmg: 60, reach: 13, arc: 90, fx: 'pound', toss: 3, stun: 1.4, quake: [12, 20], big: 2, stop: 6 }],
    keys: [[0, {}], [0.35, { bp: -28, dy: 1.6, ll: -50, lr: -50, hp: 20 }], [0.6, { bp: 14, dy: -0.4, dz: 2, ll: -10, lr: -10, hp: -10 }], [0.85, { bp: 8, dz: 1.6 }], [1, {}]] },
  dashAtk: { name: 'shell slide', dur: 0.5, fwd: [20, 0.05, 0.6], invuln: [0, 0.6],
    hits: [{ u: 0.55, dmg: 32, reach: 12, arc: 90, fx: 'roll', knock: 5, big: 1.4, stop: 3 }],
    keys: [[0, { bp: 10, dy: -0.4 }], [0.45, { bp: 12, dy: -0.5, dz: 1 }], [1, {}]] },
  block: { arc: 100, k: 0.1, perfect: 0.35, keys: hold({ bp: -10, hp: -30, dy: -0.8, ll: 10, lr: 10 }),
    counter: { ...ASP_BASH(1), name: 'counter bash', dur: 0.42, hits: [{ u: 0.5, dmg: 40, reach: 12, arc: 90, fx: 'counter', stun: 1.2, knock: 4, big: 1.7, stop: 5 }] } },
  fpGuard: hold({ hp: -10 }),
};

// ---------------------------------------------------------------------------------- consistency pass (shared rules)
// Owner, playing Strike Force: "Military mode standing characters still not consistent." Every standing form keeps its
// own moves, but plays by ONE rule set (applied here to all five, after the tables above):
//  - the signature refills in 6 s; a perfect block (raised within 0.25 s) takes nothing and answers with the machine's
//    own counter (its first light strike, harder, a stagger); a held block: front 80 deg, damage x0.3
//  - armour (hits x0.5) on every heavy and every signature, never on a light strike; the dash attack is invulnerable
//    while it drives (its fwd window), at 22 m/s, never armoured; no other move is invulnerable
//  - the body's lunge in a key track (dz) stays within 1.2 m (the lunge assist moves the machine itself; a bigger dz
//    slid the body off its feet and snapped back at the end, the "position jump")
//  - elbows and knees (`articulate`): a limb that strikes is chambered (bent) before its hit, straight at it, half bent
//    in the recovery; the others hold a guard bend; supporting knees bend with a crouch (dy)
const SIG_CD = 6, BLOCK = { arc: 80, k: 0.3, perfect: 0.25 }, DASH_V = 22, DZ_MAX = 1.2;
const REST_BEND: Record<MachineId, Ch> = MIL_REST as unknown as Record<MachineId, Ch>;
function articulate(id: MachineId, mv: Move, guard: number): void {
  const rest = REST_BEND[id], phx = id === 'PHOENIX', asp = id === 'ASPIDOCHELONE';
  const hitUs = mv.hits.map((h) => h.u);
  const near = (u: number): Ch | null => { let best: Ch | null = null, bd = 9; for (const [ku, c] of mv.keys) { for (const hu of hitUs) { const d = Math.abs(ku - hu); if (d < bd) { bd = d; best = c; } } } void u; return best; };
  const hitKey = near(0) ?? {};
  const strikes = (ch: string): boolean => (hitKey[ch] ?? 0) < -40;
  for (const k of mv.keys) {
    const [u, c] = k;
    if (u <= 0 || u >= 1 || !Object.keys(c).length) continue;
    let ph: 'chamber' | 'strike' | 'recover' = 'recover';
    for (const hu of hitUs) { if (u < hu - 0.04 && ph === 'recover') ph = 'chamber'; if (Math.abs(u - hu) <= 0.12) ph = 'strike'; }
    if (hitUs.every((hu) => u > hu + 0.12)) ph = 'recover';
    const limb = (ch: string, pitch: string, legLike: boolean): void => {
      if (c[ch] !== undefined) return;
      const on = strikes(pitch);
      let want: number;
      if (on) want = ph === 'chamber' ? (legLike ? 80 : 85) : ph === 'strike' ? 6 : 35;
      else if (legLike) want = 10 + 45 * Math.max(0, -(c.dy ?? 0));
      else want = guard;
      c[ch] = Math.round(want - (rest[ch] ?? 0));
    };
    if (phx) {
      // the outer wings: down while the slash winds up, flung up through the cut, back level after
      const sl = mv.hits.some((h) => h.fx === 'slash' || h.fx === 'spin');
      if (sl && c.el === undefined) { const f = ph === 'chamber' ? -22 : ph === 'strike' ? 30 : 8; c.el = f; c.er = f; }
      limb('kl', 'll', true); limb('kr', 'lr', true);
    } else if (asp) {
      limb('kl', 'll', true); limb('kr', 'lr', true); limb('el', 'al', true); limb('er', 'ar', true);
    } else {
      limb('el', 'al', false); limb('er', 'ar', false); limb('kl', 'll', true); limb('kr', 'lr', true);
    }
  }
}
function shared(id: MachineId, st: MilStyle): MilStyle {
  const all: Move[] = [...st.light, st.heavy, st.sig, st.dashAtk, ...(st.air ? [st.air] : [])];
  for (const m of all) for (const [, c] of m.keys) if (c.dz !== undefined) c.dz = Math.max(-DZ_MAX, Math.min(DZ_MAX, c.dz));
  for (const m of st.light) { m.armour = false; m.invuln = undefined; }
  st.heavy.armour = true; st.heavy.invuln = undefined;
  st.sig.armour = true; st.sig.invuln = undefined; st.sig.cd = SIG_CD;
  if (st.air) { st.air.armour = true; st.air.invuln = undefined; }
  const d = st.dashAtk; d.armour = false; if (d.fwd) { d.fwd = [DASH_V, d.fwd[1], d.fwd[2]]; d.invuln = [0, d.fwd[2]]; }
  const l0 = st.light[0];
  const counter: Move = st.block.counter ?? { ...l0, name: 'counter ' + l0.name, chainAt: undefined, keys: l0.keys.map(([u, c]) => [u, { ...c }] as Key),
    hits: l0.hits.map((h) => ({ ...h, dmg: 40, stun: 1.2, knock: 4, big: 1.5, stop: 5, fx: 'counter' as const })) };
  counter.hits = counter.hits.map((h) => ({ ...h, dmg: 40, stun: 1.2 }));
  st.block = { ...st.block, ...BLOCK, counter };
  // elbows / knees from the hits; the guards hold the fists up (bent elbows), the block tighter
  for (const m of [...all, counter]) articulate(id, m, 40);
  const rb = (ch: string, v: number): number => v - (REST_BEND[id][ch] ?? 0);
  const g = (keys: Key[], el: number, kn: number): void => { for (const [, c] of keys) { c.kl ??= rb('kl', kn); c.kr ??= rb('kr', kn); if (id === 'PHOENIX' || id === 'ASPIDOCHELONE') continue; c.el ??= rb('el', el); c.er ??= rb('er', el); } };
  g(st.block.keys, 75, 16); g(st.fpGuard, 38, 10);
  return st;
}

export const MIL_STYLES: Record<MachineId, MilStyle> = { KITSUNE: shared('KITSUNE', KIT), BEHEMOTH: shared('BEHEMOTH', BEH), LADON: shared('LADON', LAD), PHOENIX: shared('PHOENIX', PHX), ASPIDOCHELONE: shared('ASPIDOCHELONE', ASP) };

/** the standing guns while brawling (cast=mil): Behemoth's fist shotgun pellets 7 -> 3 so the fists clearly out-damage it */
export const MIL_GUN_DAMAGE: Partial<Record<MachineId, number>> = { BEHEMOTH: 3 };

/** the eye in the standing form's CHASSIS frame (first person), per machine. Consistency pass: ONE rule for all five:
 *  the eye rides the BODY (it leans and lunges with the chest, never swings with the head's look), above and just
 *  behind the striking limbs, so both fists (Phoenix: both wings, its eye over its back; Aspidochelone: its head and
 *  beak, the limb it rams with, its eye on the neck) sit 2-5 m ahead of the lens in the lower frame. (Before: tuned on
 *  Kitsune only; Behemoth saw its shoulder plates, Phoenix and Aspidochelone saw no limb at all.) */
export const MIL_EYE: Record<MachineId, [number, number, number]> = {
  KITSUNE: [0, 11.6, 0.9], BEHEMOTH: [0, 11.0, 1.4], LADON: [0, 12.2, 1.0], PHOENIX: [0, 9.4, -5.0], ASPIDOCHELONE: [0, 8.0, 3.2],
};
/** first person hides the head mesh only where the eye sits over it (Phoenix and Aspidochelone look past their heads) */
export const MIL_FP_HIDE_HEAD: Record<MachineId, boolean> = { KITSUNE: true, BEHEMOTH: true, LADON: true, PHOENIX: false, ASPIDOCHELONE: false };
