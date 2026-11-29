/**
 * Round 5 (R19, robot fighting owner, 30 Nov): every machine's fighting STYLE in the teen cast, as data. One table per
 * machine for its STANDING ROBOT (mobility, a punch combo with a finisher, POWER, DASH, an air move or a guard, the
 * blaster) and its VEHICLE (handling, BOOST and one trick). game/robotfight.ts plays it; the key tracks drive the teen
 * robot rig (teenrobot.ts channels, see the table there: holder hs spin / hl lift / hz lunge / hx flip about the pelvis;
 * pelvis pd drop / pz shift / pp pitch; waist wp / wy / wr; head hp / hy; arms a / o / e per side; legs z / y / g per
 * side; extras: Kitsune fan / aim, Behemoth shL / shR, Ladon crane / craneOut / clamp, Phoenix wing / tail,
 * Aspidochelone shTurn / shFly / shSpin). The rig's own limits (elbows, pads, shields, the shield's turn) still apply
 * on top, so a track cannot push an arm through armour; every track is checked with dev/teenclash.ts
 * (dev/robotfight.ts `__rf.clash(id)`).
 *
 * Timing words: dur = whole move (s); every u is 0..1 through it. A hit lands at its u; chainAt = from here a buffered
 * PUNCH starts the next move of the combo; lunge = metres the move may step toward the monster in front (the melee
 * lunge assist: a step, never gun aim); fwd = speed (m/s) the move drives the robot forward over [f0, f1].
 * cast=mil never reads this file.
 */
import type { MachineId } from '../types';

export type Ch = Record<string, number>;
export type Key = [number, Ch];

export type HitFx = 'jab' | 'swipe' | 'kick' | 'flip' | 'slash' | 'spin' | 'bash' | 'horn' | 'pound' | 'charge' | 'clamp' | 'throw' | 'hook' | 'dive' | 'shield' | 'roll' | 'counter';
export interface Hit {
  u: number; dmg: number;
  /** reach (m) from the robot's chest point to the monster's body surface */
  reach: number;
  /** half-angle (deg) in front that counts; 180 = all round (every monster in reach is hit) */
  arc: number;
  fx: HitFx;
  /** stagger (s; only every few seconds per monster), push away (m), toss (m, lands it toppled), pin (s) */
  stun?: number; knock?: number; toss?: number; pin?: number;
  /** a ground shockwave too: radius (m) and damage to every monster in it */
  quake?: [number, number];
  /** spark / ring size and extra hit-stop frames (finishers) */
  big?: number; stop?: number;
  /** where along the robot's front the strike lands (m ahead; default the monster's body) for a throw that has range */
  ahead?: number;
}
export interface Move {
  name: string; dur: number; keys: Key[];
  hits: Hit[];
  chainAt?: number;
  lunge?: number; lungeU?: [number, number];
  fwd?: [number, number, number];
  /** vertical speed (m/s) given at u = hopU (a jump in the move) */
  hop?: number; hopU?: number;
  /** keep this share of the run animation (a charge) */
  keepWalk?: number;
  /** cannot be knocked back or hurt by small hits while it plays */
  armour?: boolean;
  /** no damage taken in [u0, u1] (rolls, flips) */
  invuln?: [number, number];
  /** Ladon's chain hook: the hook flies at u0, yanks at u1 (pull m) */
  chain?: [number, number, number];
  /** Phoenix's dive: from u0 it dives at the monster in front at this speed (m/s) */
  dive?: [number, number];
}
export interface Blast { kind: 'tailshot' | 'shotgun' | 'rubble' | 'lance' | 'mine'; gap: number; damage: number; label: string }
export interface RobotStyle {
  /** what the HUD's buttons say for this robot */
  label: string; btn: { punch: string; power: string; third: string; dash: string };
  /** run speed (m/s), seconds to full speed, turn rate (rad/s) */
  run: number; accel: number; turn: number;
  dash: { dist: number; dur: number; inv: number; cd: number; keys: Key[] };
  /** a jump with DASH when the stick is centred: vertical speed; glide: fall speed (m/s) while DASH is held in the air */
  jump?: { v: number; glide?: number };
  combo: Move[];
  power: Move & { cd: number };
  /** DASH then PUNCH (Kitsune's dash-through slash) */
  dashAtk?: Move;
  /** PUNCH in the air (Phoenix's dive kick) */
  air?: Move;
  /** the secondary button: a blaster, or (Aspidochelone) GUARD */
  blast: Blast | null;
  guard?: { arc: number; k: number; perfect: number; keys: Key[]; counter: Move };
  /** small hits (under `below` damage) are taken x k and never interrupt it (Behemoth) */
  armour?: { below: number; k: number };
  /** the robot's AI: the distance it fights at (m from the body surface) */
  ai: { reach: number };
}
export interface VehicleStyle {
  speed: number; accel: number; brake: number; turn: number; radius: number; reverse: number;
  boost: { speed: number; dur: number; cd: number };
  trick: { kind: 'ram' | 'sweep' | 'strafe'; label: string; dmg: number; reach: number; arc: number; stun: number; knock: number };
}

// ---------------------------------------------------------------------------------------------------------- Kitsune
// The fast one: a quick claw / kick flurry, dash-through slash, backflip kick finisher, nine-tail spin strike.
// Its gauntlets ride the shoulder blocks (elbows barely bend: 12 deg), so every claw is a straight-arm swipe.
const KG: Ch = { aL: 18, aR: 18, oL: 8, oR: 8, pd: 0.15, wp: 6, hp: -2 };
const KIT: RobotStyle = {
  label: 'KITSUNE', btn: { punch: 'CLAW', power: 'TAIL SPIN', third: 'BLAST', dash: 'DASH' },
  run: 21, accel: 0.2, turn: 15,
  dash: { dist: 13, dur: 0.22, inv: 0.3, cd: 1, keys: [[0, { pd: 0.55, wp: 20, aL: -25, aR: -25, oL: 14, oR: 14, fan: 0.4, aim: -0.4, zL: 0.9, zR: -1.0 }], [0.6, { pd: 0.5, wp: 18, aL: -20, aR: -20, oL: 12, oR: 12, fan: 0.4, aim: -0.4, zL: 0.9, zR: -1.0 }], [1, KG]] },
  jump: { v: 12 },
  combo: [
    { name: 'claw right', dur: 0.3, chainAt: 0.5, lunge: 5, lungeU: [0.1, 0.45], hits: [{ u: 0.42, dmg: 20, reach: 9, arc: 70, fx: 'jab' }],
      keys: [[0, KG], [0.22, { ...KG, wy: -16, aR: 40, oR: 16, pd: 0.25, zL: 0.3, zR: -0.3 }], [0.42, { wy: 26, aR: 100, oR: 6, aL: 8, oL: 6, pz: 0.6, hz: 0.7, wp: 10, pd: 0.2, zL: 0.8, zR: -0.5 }],
        [0.62, { wy: 28, aR: 92, oR: 6, aL: 8, pz: 0.5, hz: 0.7, wp: 10, pd: 0.2, zL: 0.8, zR: -0.5 }], [1, { ...KG, wy: 8 }]] },
    { name: 'claw left', dur: 0.3, chainAt: 0.5, lunge: 5, lungeU: [0.1, 0.45], hits: [{ u: 0.42, dmg: 20, reach: 9, arc: 70, fx: 'swipe' }],
      keys: [[0, { ...KG, wy: 8 }], [0.22, { ...KG, wy: 18, aL: 40, oL: 16, pd: 0.25, zL: -0.3, zR: 0.3 }], [0.42, { wy: -26, aL: 100, oL: 6, aR: 8, oR: 6, pz: 0.6, hz: 0.7, wp: 10, pd: 0.2, zL: -0.5, zR: 0.8 }],
        [0.62, { wy: -28, aL: 92, oL: 6, aR: 8, pz: 0.5, hz: 0.7, wp: 10, pd: 0.2, zL: -0.5, zR: 0.8 }], [1, { ...KG, wy: -8 }]] },
    { name: 'spin kick', dur: 0.42, chainAt: 0.55, lunge: 5, lungeU: [0.05, 0.4], hits: [{ u: 0.5, dmg: 26, reach: 10, arc: 80, fx: 'kick' }],
      keys: [[0, { ...KG, wy: -8 }], [0.28, { pd: 0.45, wy: 22, hs: -24, aL: 30, aR: 40, oL: 20, oR: 24, wp: 8, zL: 0.2, zR: -0.6 }],
        [0.5, { hs: 34, hl: 0.4, wy: -4, pr: -8, wp: -2, aL: 40, oL: 36, aR: 10, oR: 28, zR: 2.0, yR: 1.2, gR: -24, fan: 0.6 }],
        [0.7, { hs: 30, hl: 0.2, wy: -2, aL: 30, oL: 26, aR: 14, oR: 22, zR: 1.0, yR: 0.6, fan: 0.4 }], [1, KG]] },
    { name: 'backflip kick', dur: 0.82, lunge: 4, lungeU: [0.05, 0.25], hop: 10.5, hopU: 0.2, invuln: [0.22, 0.7],
      hits: [{ u: 0.38, dmg: 55, reach: 11, arc: 90, fx: 'flip', stun: 1.3, knock: 7, big: 1.8, stop: 6 }],
      keys: [[0, KG], [0.18, { pd: 0.9, wp: 18, aL: 40, aR: 40, oL: 18, oR: 18, zL: 0.2, zR: -0.2, fan: 0.5 }],
        [0.3, { hx: -110, yL: 1.2, yR: 0.6, zR: 1.6, gR: -20, aL: 150, aR: 150, oL: 22, oR: 22, wp: -4, fan: 0.85, aim: -0.3 }],
        [0.42, { hx: -220, yL: 1.3, yR: 1.2, zR: 1.8, zL: 0.4, aL: 160, aR: 160, oL: 22, oR: 22, fan: 0.9, aim: -0.3 }],
        [0.6, { hx: -320, yL: 1.0, yR: 1.0, aL: 70, aR: 70, oL: 20, oR: 20, fan: 0.7 }],
        [0.78, { hx: -360, pd: 0.7, wp: 14, aL: 30, aR: 30, oL: 12, oR: 12, zL: 0.4, zR: -0.4 }], [1, { ...KG, hx: -360 }]] },
  ],
  power: { name: 'nine-tail spin', cd: 6, dur: 1.0, lunge: 3, lungeU: [0.05, 0.25], invuln: [0.2, 0.8],
    hits: [{ u: 0.36, dmg: 26, reach: 14, arc: 180, fx: 'spin' }, { u: 0.56, dmg: 26, reach: 14, arc: 180, fx: 'spin' }, { u: 0.76, dmg: 34, reach: 14, arc: 180, fx: 'spin', stun: 1.0, knock: 4, big: 1.6, stop: 4 }],
    keys: [[0, KG], [0.2, { pd: 0.8, wp: 20, aL: 30, aR: 30, oL: 16, oR: 16, fan: 0.9, aim: -0.3 }],
      [0.36, { hs: 160, hl: 0.9, pd: 0.4, wp: 12, fan: 0.9, aim: 0.25, oL: 32, oR: 32, aL: 20, aR: 20, yL: 0.5, yR: 0.5 }],
      [0.56, { hs: 330, hl: 1.1, pd: 0.4, wp: 12, fan: 0.9, aim: 0.25, oL: 32, oR: 32, aL: 20, aR: 20, yL: 0.6, yR: 0.6 }],
      [0.76, { hs: 520, hl: 0.8, pd: 0.4, wp: 12, fan: 0.9, aim: 0.25, oL: 32, oR: 32, aL: 20, aR: 20, yL: 0.4, yR: 0.4 }],
      [0.9, { hs: 700, pd: 0.6, wp: 14, fan: 0.8, oL: 20, oR: 20 }], [1, { ...KG, hs: 720 }]] },
  dashAtk: { name: 'dash-through slash', dur: 0.4, fwd: [26, 0.05, 0.55], hits: [{ u: 0.4, dmg: 34, reach: 9, arc: 90, fx: 'slash', big: 1.3 }], invuln: [0, 0.5],
    keys: [[0, { pd: 0.55, wp: 20, aR: -20, oR: 20, aL: -10, zL: 0.9, zR: -1.0, fan: 0.6 }], [0.4, { pd: 0.55, wp: 22, wy: 32, aR: 105, oR: 40, aL: -20, zL: 0.9, zR: -1.0, fan: 0.8 }],
      [0.72, { pd: 0.4, wp: 14, wy: 36, aR: 84, oR: 50, aL: -10, zL: 0.6, zR: -0.6 }], [1, KG]] },
  blast: { kind: 'tailshot', gap: 0.6, damage: 12, label: 'tail shot' },
  ai: { reach: 7 },
};

// --------------------------------------------------------------------------------------------------------- Behemoth
// The heavy one: slow huge hits (shield slam, horn uppercut, ground-pound finisher with a shockwave), armour (small
// hits do half and never stagger it), POWER = a horn charge that carries the monster. Its elbows bend at most 20 deg
// and the shoulder shields swing back and out with the arms (rig): the slam leads with the shoulder, not the fist.
const BG: Ch = { aL: 12, aR: 12, pd: 0.15, wp: 6 };
const BEH: RobotStyle = {
  label: 'BEHEMOTH', btn: { punch: 'SMASH', power: 'HORN CHARGE', third: 'BLAST', dash: 'BARGE' },
  run: 10.5, accel: 0.3, turn: 9,
  dash: { dist: 9, dur: 0.28, inv: 0.3, cd: 1, keys: [[0, { pd: 0.5, wp: 18, wy: -22, aL: 18, aR: 22, oL: 4, oR: 8, zL: 1.0, zR: -0.8 }], [0.6, { pd: 0.5, wp: 18, wy: -22, aL: 18, aR: 22, oL: 4, oR: 8, zL: 1.0, zR: -0.8 }], [1, BG]] },
  combo: [
    { name: 'shield slam', dur: 0.62, chainAt: 0.62, lunge: 4, lungeU: [0.2, 0.5], armour: true, hits: [{ u: 0.5, dmg: 42, reach: 9, arc: 70, fx: 'bash', big: 1.3 }],
      keys: [[0, BG], [0.3, { wy: 26, pd: 0.45, wp: -4, aL: 18, oL: 6, aR: 20, oR: 4, zL: -0.4, zR: 0.3 }], [0.5, { wy: -36, pz: 1.6, hz: 1.0, wp: 14, pp: 4, aL: 22, oL: 8, aR: 28, zL: 1.4, zR: -0.6 }],
        [0.7, { wy: -32, pz: 1.4, hz: 1.0, wp: 12, aL: 20, aR: 26, zL: 1.4, zR: -0.6 }], [1, { ...BG, wy: -10 }]] },
    { name: 'horn uppercut', dur: 0.7, chainAt: 0.62, lunge: 4, lungeU: [0.15, 0.48], armour: true, hits: [{ u: 0.5, dmg: 52, reach: 9, arc: 70, fx: 'horn', big: 1.4 }],
      keys: [[0, { ...BG, wy: -10 }], [0.3, { pd: 0.75, wp: 24, hp: 12, aL: 20, aR: 20, eL: 20, eR: 20, zL: 0.6, zR: -0.4 }],
        [0.5, { hl: 0.5, wp: -14, hp: -16, pz: 1.2, hz: 0.8, aL: 42, aR: 42, oL: 10, oR: 10, zL: 1.0, zR: -0.4 }],
        [0.72, { hl: 0.3, wp: -10, hp: -18, pz: 1.0, aL: 30, aR: 30, zL: 0.8, zR: -0.3 }], [1, BG]] },
    { name: 'ground pound', dur: 1.1, lunge: 3, lungeU: [0.1, 0.4], armour: true, hop: 6.5, hopU: 0.22,
      hits: [{ u: 0.56, dmg: 70, reach: 10, arc: 90, fx: 'pound', stun: 1.6, knock: 5, quake: [17, 30], big: 2, stop: 6 }],
      keys: [[0, BG], [0.2, { pd: 0.65, wp: 10, aL: 40, aR: 40 }],
        [0.4, { hl: 0.2, wp: -16, hp: -4, aL: 94, aR: 94, oL: 6, oR: 6, eL: 10, eR: 10, yL: 0.8, yR: 0.8, zL: 0.3, zR: 0.3 }],
        [0.56, { pd: 1.3, wp: 30, pp: 6, hp: 10, aL: 55, aR: 55, eL: 0, eR: 0, zL: 0.9, zR: -0.5 }],
        [0.8, { pd: 1.1, wp: 26, aL: 50, aR: 50, zL: 0.9, zR: -0.5 }], [1, BG]] },
  ],
  power: { name: 'horn charge', cd: 6, dur: 1.5, fwd: [24, 0.12, 0.62], keepWalk: 1, armour: true,
    hits: [{ u: 0.62, dmg: 60, reach: 8, arc: 60, fx: 'charge', stun: 2.0, toss: 13, big: 2, stop: 6 }],
    keys: [[0, BG], [0.12, { pd: 0.6, wp: 28, hp: 24, aL: -6, aR: -6, oL: 12, oR: 12 }], [0.6, { pd: 0.6, wp: 28, hp: 24, aL: -6, aR: -6, oL: 12, oR: 12 }],
      [0.72, { pd: 0.3, wp: -10, hp: -30, pz: 1.2, hl: 0.4, aL: 30, aR: 30 }], [1, BG]] },
  blast: { kind: 'shotgun', gap: 1.6, damage: 2, label: 'fist shotgun' },
  armour: { below: 20, k: 0.5 },
  ai: { reach: 6 },
};

// ------------------------------------------------------------------------------------------------------------ Ladon
// The grappler with reach: long crane-arm jabs, a hook swing, grab-and-throw finisher, POWER = the chain hook that
// yanks the monster in. The crane arm is the LEFT arm (grabArmL, `crane` channel); the boom arm (right) moves only
// with its shoulder block.
const LG: Ch = { crane: 0, clamp: -5, aR: 6, pd: 0.05, wp: 4 };
const LAD: RobotStyle = {
  label: 'LADON', btn: { punch: 'GRAB', power: 'CHAIN HOOK', third: 'BLAST', dash: 'HOP' },
  run: 13.5, accel: 0.25, turn: 11,
  dash: { dist: 10, dur: 0.26, inv: 0.3, cd: 1, keys: [[0, { hl: 0.2, pd: 0.35, wp: 10, crane: 0, yL: 0.4, yR: 0.4 }], [0.5, { hl: 0.6, pd: 0.2, wp: 8, crane: 0, yL: 0.5, yR: 0.5 }], [1, LG]] },
  combo: [
    { name: 'crane jab', dur: 0.42, chainAt: 0.52, lunge: 3, lungeU: [0.1, 0.45], hits: [{ u: 0.45, dmg: 24, reach: 15, arc: 50, fx: 'jab' }],
      keys: [[0, LG], [0.25, { crane: -18, wy: 12, pd: 0.18, clamp: -15, aR: 8 }], [0.45, { crane: 86, craneOut: 4, clamp: 22, wy: -14, wp: 10, pz: 0.8, hz: 0.6, aR: 10, zL: 0.8, zR: -0.4 }],
        [0.65, { crane: 80, craneOut: 4, clamp: 22, wy: -12, wp: 8, pz: 0.7, aR: 10, zL: 0.8, zR: -0.4 }], [1, LG]] },
    { name: 'boom jab', dur: 0.42, chainAt: 0.52, lunge: 3, lungeU: [0.1, 0.45], hits: [{ u: 0.45, dmg: 24, reach: 12, arc: 50, fx: 'jab' }],
      keys: [[0, LG], [0.25, { aR: -14, wy: -12, pd: 0.18, crane: 0 }], [0.45, { aR: 70, oR: 4, wy: 16, wp: 8, pz: 0.8, hz: 0.6, crane: 0, zL: -0.4, zR: 0.8 }],
        [0.65, { aR: 64, wy: 14, wp: 6, pz: 0.7, crane: 0, zL: -0.4, zR: 0.8 }], [1, LG]] },
    { name: 'hook swing', dur: 0.62, chainAt: 0.6, lunge: 3, lungeU: [0.1, 0.4], hits: [{ u: 0.5, dmg: 34, reach: 16, arc: 75, fx: 'hook', big: 1.3 }],
      keys: [[0, LG], [0.3, { crane: 60, craneOut: 40, wy: 30, clamp: -22, pd: 0.15, zL: -0.2, zR: 0.3 }],
        [0.5, { crane: 72, craneOut: 6, wy: -34, clamp: 12, wp: 8, pz: 0.6, zL: 0.8, zR: -0.4 }], [0.7, { crane: 58, craneOut: 4, wy: -42, clamp: 12, wp: 6 }], [1, LG]] },
    { name: 'grab and throw', dur: 1.3, lunge: 4, lungeU: [0.05, 0.28],
      hits: [{ u: 0.3, dmg: 25, reach: 16, arc: 60, fx: 'clamp', pin: 1.0 }, { u: 0.72, dmg: 55, reach: 18, arc: 70, fx: 'throw', stun: 1.6, toss: 12, big: 1.9, stop: 6 }],
      keys: [[0, LG], [0.2, { crane: 86, clamp: -26, wp: 12, pz: 1.0, zL: 1.0, zR: -0.3 }], [0.3, { crane: 88, clamp: 26, wp: 14, pz: 1.1, zL: 1.0, zR: -0.3 }],
        [0.5, { crane: 60, craneOut: 20, clamp: 28, wy: 24, wp: -6, pd: 0.15, zL: 0.3, zR: -0.4 }],
        [0.72, { crane: 96, craneOut: 34, clamp: -12, wy: -40, wp: 16, pz: 0.8, zL: 1.2, zR: -0.6 }],
        [0.88, { crane: 60, craneOut: 18, wy: -28, wp: 6 }], [1, LG]] },
  ],
  power: { name: 'chain hook', cd: 6, dur: 1.0, chain: [0.25, 0.55, 14],
    hits: [{ u: 0.55, dmg: 36, reach: 46, arc: 30, fx: 'hook', stun: 1.6, big: 1.4, stop: 4 }],
    keys: [[0, LG], [0.25, { crane: 92, clamp: -26, wp: 6, wy: -10, zL: 0.6 }], [0.55, { crane: 40, clamp: 26, wp: -12, wy: 16, pz: -0.8, zL: -0.2, zR: -0.8 }],
      [0.75, { crane: 55, clamp: 20, wp: -6 }], [0.9, { crane: 45, clamp: 10 }], [1, LG]] },
  blast: { kind: 'rubble', gap: 1.7, damage: 26, label: 'thrown block' },
  ai: { reach: 11 },
};

// ---------------------------------------------------------------------------------------------------------- Phoenix
// The aerial one: hover-jump high and glide (hold DASH in the air), wing slashes, a rising spin, a dive kick from the
// air (PUNCH while airborne), POWER = the flaming dive bomb. The rotor blades are its wings (`wing` spreads them).
const PG: Ch = { aL: 10, aR: 10, oL: 10, oR: 10, eL: 18, eR: 18, pd: 0.12, wp: 4, wing: 0.2 };
const PHX: RobotStyle = {
  label: 'PHOENIX', btn: { punch: 'SLASH', power: 'DIVE BOMB', third: 'BLAST', dash: 'FLY' },
  run: 24, accel: 0.2, turn: 13,
  dash: { dist: 14, dur: 0.24, inv: 0.3, cd: 1, keys: [[0, { wp: 16, pd: 0.3, wing: 1.2, aL: -15, aR: -15, oL: 30, oR: 30, tail: 20, zL: 0.6, zR: -0.6 }], [0.6, { wp: 16, pd: 0.3, wing: 1.2, aL: -15, aR: -15, oL: 30, oR: 30, tail: 20 }], [1, PG]] },
  jump: { v: 20, glide: 4 },
  combo: [
    { name: 'wing slash right', dur: 0.36, chainAt: 0.52, lunge: 5, lungeU: [0.1, 0.45], hits: [{ u: 0.45, dmg: 20, reach: 11, arc: 80, fx: 'slash' }],
      keys: [[0, PG], [0.25, { wy: -20, aR: 20, oR: 50, eR: 30, wing: 0.6, pd: 0.15, aL: 10 }], [0.45, { wy: 20, aR: 80, oR: 30, eR: 5, wing: 1.1, pz: 0.5, hz: 0.6, aL: 10, zL: 0, zR: 0 }],
        [0.65, { wy: 22, aR: 70, oR: 22, eR: 10, wing: 1.0, aL: 10, zL: 0, zR: 0 }], [1, PG]] },
    { name: 'wing slash left', dur: 0.36, chainAt: 0.52, lunge: 5, lungeU: [0.1, 0.45], hits: [{ u: 0.45, dmg: 20, reach: 11, arc: 80, fx: 'slash' }],
      keys: [[0, PG], [0.25, { wy: 20, aL: 20, oL: 50, eL: 30, wing: 0.6, pd: 0.15, aR: 10 }], [0.45, { wy: -20, aL: 80, oL: 30, eL: 5, wing: 1.1, pz: 0.5, hz: 0.6, aR: 10, zL: 0, zR: 0 }],
        [0.65, { wy: -22, aL: 70, oL: 22, eL: 10, wing: 1.0, aR: 10, zL: 0, zR: 0 }], [1, PG]] },
    { name: 'rising spin', dur: 0.72, lunge: 3, lungeU: [0.05, 0.3], hop: 11, hopU: 0.12, invuln: [0.1, 0.7],
      hits: [{ u: 0.32, dmg: 22, reach: 12, arc: 180, fx: 'spin' }, { u: 0.56, dmg: 30, reach: 12, arc: 180, fx: 'spin', stun: 1.0, knock: 5, big: 1.5, stop: 5 }],
      keys: [[0, PG], [0.12, { pd: 0.35, wp: 8, wing: 0.4 }], [0.32, { hs: 200, oL: 55, oR: 55, aL: 20, aR: 20, eL: 10, eR: 10, wing: 1.3, yL: 0.6, yR: 0.6, hp: -8 }],
        [0.56, { hs: 400, oL: 55, oR: 55, aL: 20, aR: 20, wing: 1.3, yL: 0.8, yR: 0.8 }], [0.78, { hs: 620, oL: 30, oR: 30, wing: 0.8 }], [1, { ...PG, hs: 720 }]] },
  ],
  air: { name: 'dive kick', dur: 0.55, dive: [0.15, 34],
    hits: [{ u: 0.7, dmg: 44, reach: 9, arc: 100, fx: 'dive', stun: 0.8, quake: [9, 12], big: 1.6, stop: 5 }],
    keys: [[0, { wing: 1.2, yL: 0.8, yR: 0.5 }], [0.3, { wp: -18, pp: -12, zR: 2.2, yR: 1.8, gR: -20, zL: -0.5, yL: 0.9, wing: 1.3, tail: 30, aL: -20, aR: -20, oL: 20, oR: 20 }],
      [0.72, { wp: -16, pp: -10, zR: 2.0, yR: 1.5, zL: -0.4, yL: 0.8, wing: 1.2, tail: 26, aL: -20, aR: -20, oL: 20, oR: 20 }], [1, PG]] },
  power: { name: 'flaming dive bomb', cd: 7, dur: 1.4, hop: 18, hopU: 0.05, dive: [0.55, 46], invuln: [0.05, 0.85],
    hits: [{ u: 0.82, dmg: 80, reach: 12, arc: 180, fx: 'dive', stun: 1.5, knock: 6, quake: [14, 30], big: 2.2, stop: 6 }],
    keys: [[0, PG], [0.08, { pd: 0.4, wing: 0.5, wp: 6 }], [0.45, { wing: 1.3, aL: 20, aR: 20, oL: 55, oR: 55, yL: 0.8, yR: 0.8, hp: -10 }],
      [0.62, { wp: 24, pp: 6, hp: 12, aL: 90, aR: 90, eL: 10, eR: 10, oL: 10, oR: 10, wing: 0.3, yL: 0.9, yR: 0.9, tail: 20 }],
      [0.82, { pd: 0.35, wp: 10, tail: 30, aL: 40, aR: 40, oL: 40, oR: 40, wing: 1.2 }], [1, PG]] },
  blast: { kind: 'lance', gap: 0.6, damage: 12, label: 'gold lance' },
  ai: { reach: 7 },
};

// ---------------------------------------------------------------------------------------------------- Aspidochelone
// The defender: shield bash, a shield throw that comes back, a spinning shell slide finisher; hold GUARD to block from
// the front, and a guard raised just before a hit lands makes a counter bash; POWER = the shell cannonball roll. Its
// shield arm moves only with its pod (elbow straight) and the shield turns -6..28 deg (rig limits).
const AG: Ch = { aL: 14, aR: 10, pd: 0.15, wp: 4, shTurn: 4 };
const ASP_BASH: Move = { name: 'shield bash', dur: 0.5, chainAt: 0.58, lunge: 4, lungeU: [0.15, 0.48], hits: [{ u: 0.5, dmg: 32, reach: 9, arc: 70, fx: 'bash', big: 1.2 }],
  keys: [[0, AG], [0.3, { wy: 20, aL: -5, pd: 0.35, shTurn: 8, zL: -0.3, zR: 0.3 }], [0.5, { wy: -30, aL: 22, oL: 6, shTurn: 14, pz: 1.6, hz: 0.8, wp: 12, zL: 1.2, zR: -0.6 }],
    [0.7, { wy: -26, aL: 20, shTurn: 12, pz: 1.4, wp: 10, zL: 1.2, zR: -0.6 }], [1, AG]] };
const ASP: RobotStyle = {
  label: 'ASPIDO', btn: { punch: 'BASH', power: 'SHELL ROLL', third: 'GUARD', dash: 'SLIDE' },
  run: 11, accel: 0.3, turn: 9,
  dash: { dist: 10, dur: 0.28, inv: 0.3, cd: 1, keys: [[0, { wy: -20, aL: 18, shTurn: 10, pd: 0.45, wp: 10, zL: 1.0, zR: -1.0 }], [0.6, { wy: -20, aL: 18, shTurn: 10, pd: 0.45, wp: 10, zL: 1.0, zR: -1.0 }], [1, AG]] },
  combo: [
    ASP_BASH,
    { name: 'shield throw', dur: 0.9, chainAt: 0.82, hits: [{ u: 0.4, dmg: 24, reach: 24, arc: 25, fx: 'shield', ahead: 16 }, { u: 0.74, dmg: 24, reach: 24, arc: 25, fx: 'shield', ahead: 8 }],
      keys: [[0, AG], [0.2, { wy: 30, aL: 10, oL: 10, shTurn: 12, pd: 0.3 }], [0.35, { wy: -30, aL: 80, oL: 6, wp: 8, shFly: 6, shSpin: 200 }],
        [0.5, { wy: -24, aL: 70, oL: 6, wp: 6, shFly: 17, shSpin: 560 }], [0.72, { wy: -20, aL: 70, oL: 6, wp: 6, shFly: 8, shSpin: 900 }],
        [0.86, { wy: -10, aL: 55, shFly: 0, shSpin: 1080 }], [1, { ...AG, shSpin: 1080 }]] },
    { name: 'shell slide', dur: 1.1, fwd: [12, 0.2, 0.75], invuln: [0.15, 0.85],
      hits: [{ u: 0.38, dmg: 30, reach: 10, arc: 180, fx: 'roll' }, { u: 0.66, dmg: 42, reach: 10, arc: 180, fx: 'roll', stun: 1.4, knock: 6, big: 1.8, stop: 6 }],
      keys: [[0, AG], [0.15, { pd: 0.55, wp: 8, hp: 6, aL: 20, aR: 20, oL: 14, oR: 26 }], [0.38, { hs: 260, pd: 0.6, wp: 8, hl: 0.25, aL: 20, aR: 20, oL: 14, oR: 26 }],
        [0.66, { hs: 520, pd: 0.6, wp: 8, hl: 0.25, aL: 20, aR: 20, oL: 14, oR: 26 }], [0.86, { hs: 700, pd: 0.6, wp: 12 }], [1, { ...AG, hs: 720 }]] },
  ],
  power: { name: 'shell cannonball', cd: 7, dur: 1.6, fwd: [26, 0.2, 0.75], armour: true, invuln: [0.15, 0.85],
    hits: [{ u: 0.5, dmg: 70, reach: 9, arc: 70, fx: 'roll', stun: 1.8, knock: 9, big: 2, stop: 6 }],
    keys: [[0, AG], [0.15, { pd: 0.6, wp: 12, hp: 8, aL: 18, aR: 22, oL: 8, oR: 14, eR: 30, yL: 0.3, yR: 0.3, zL: 0.2, zR: 0.2 }],
      [0.3, { hx: 200, pd: 0.6, wp: 12, hp: 8, aL: 18, aR: 22, oL: 8, oR: 14, eR: 30, yL: 0.3, yR: 0.3, zL: 0.2, zR: 0.2 }],
      [0.75, { hx: 1060, pd: 0.6, wp: 12, hp: 8, aL: 18, aR: 22, oL: 8, oR: 14, eR: 30, yL: 0.3, yR: 0.3, zL: 0.2, zR: 0.2 }],
      [0.85, { hx: 1080, pd: 0.6, wp: 12 }], [1, { ...AG, hx: 1080 }]] },
  blast: null,
  guard: { arc: 80, k: 0.1, perfect: 0.35, keys: [[0, { wy: -24, aL: 24, oL: 4, shTurn: 14, pd: 0.45, wp: 8, zL: 0.8, zR: -0.6 }], [1, { wy: -24, aL: 24, oL: 4, shTurn: 14, pd: 0.45, wp: 8, zL: 0.8, zR: -0.6 }]],
    counter: { ...ASP_BASH, name: 'counter bash', dur: 0.42, hits: [{ u: 0.45, dmg: 50, reach: 10, arc: 90, fx: 'counter', stun: 1.5, knock: 5, big: 1.8, stop: 6 }] } },
  ai: { reach: 6 },
};

export const STYLES: Record<MachineId, RobotStyle> = { KITSUNE: KIT, BEHEMOTH: BEH, LADON: LAD, PHOENIX: PHX, ASPIDOCHELONE: ASP };

/** the teen VEHICLES: quicker to speed and to turn than the old HANDLING (rules.ts, still the military cast's), a BOOST
 *  (DASH button) and one trick each that rides the boost */
export const VEHICLES: Record<MachineId, VehicleStyle> = {
  KITSUNE: { speed: 26, accel: 40, brake: 90, turn: 3.4, radius: 5, reverse: 0.5, boost: { speed: 40, dur: 0.8, cd: 3 },
    trick: { kind: 'sweep', label: 'ladder swing', dmg: 34, reach: 16, arc: 90, stun: 0.6, knock: 3 } },
  BEHEMOTH: { speed: 13, accel: 24, brake: 60, turn: 2.6, radius: 0, reverse: 0.6, boost: { speed: 24, dur: 0.9, cd: 3 },
    trick: { kind: 'ram', label: 'plough ram', dmg: 48, reach: 6, arc: 60, stun: 0.9, knock: 5 } },
  LADON: { speed: 17, accel: 28, brake: 70, turn: 2.8, radius: 4, reverse: 0.5, boost: { speed: 28, dur: 0.8, cd: 3 },
    trick: { kind: 'sweep', label: 'crane hook swing', dmg: 32, reach: 18, arc: 180, stun: 0.6, knock: 4 } },
  PHOENIX: { speed: 32, accel: 40, brake: 100, turn: 3.3, radius: 0, reverse: 0.5, boost: { speed: 48, dur: 0.9, cd: 3 },
    trick: { kind: 'strafe', label: 'strafing run', dmg: 5, reach: 0, arc: 0, stun: 0, knock: 0 } },
  ASPIDOCHELONE: { speed: 14, accel: 24, brake: 60, turn: 2.6, radius: 4, reverse: 0.5, boost: { speed: 26, dur: 0.9, cd: 3 },
    trick: { kind: 'ram', label: 'bow ram', dmg: 52, reach: 6, arc: 60, stun: 1.0, knock: 5 } },
};
