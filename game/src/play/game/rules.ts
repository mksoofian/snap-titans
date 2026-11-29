/**
 * Game numbers for level 1 (game + ui owner). Weapons fire pooled projectiles (src/play/game/shots.ts) that home on the
 * Ridgeback's aim point and hit-test its body; damage feeds the LINK meter (double while the core is open).
 * Tuned for a first-time player: about 5 to 8 minutes, a loss only by ignoring the prompts.
 */
import type { MachineId, WeaponKind } from '../types';

export const RULES = {
  /** damage dealt that fills LINK from 0 to 1 (about 90-120 s of squad fighting with the Ridgeback up half the time) */
  linkDamage: 3200,
  loseDisabled: 3,
  phoenixAlt: 12,
  /** legacy turn rate (rad/s); per machine handling is in HANDLING */
  turnRate: 1.8,
  aiTurnRate: 2.2,
  /** AI keeps this far from a surfaced Ridgeback (Ladon closes to its own range) */
  standoff: 30,
  ladonStandoff: 19,
  /** AI runs this far from a breach tell, and from a slam windup */
  tellFlee: 22,
  slamFlee: 27,
  /** R1 (28 Nov): the call drive (s, at most 5); the build starts when it ends. The five consent keys turn by
   *  themselves during it: the first at callKeyStart, spread over callKeys seconds */
  callDrive: 4,
  callKeyStart: 0.5,
  callKeys: 2.5,
  strikeReach: 22,
  perfectReach: 0.04,
  chimeraFireRange: 90,
  chimeraFireDamage: 18,
  biteRange: 22,
  biteDamage: 30,
  skipHold: 1,
  winHold: 3,
  /** a unit this high above its ground (hop) dodges a breach or slam */
  dodgeHeight: 2.6,
  /** the CHIMERA name card stays this long */
  nameCard: 2.6,
} as const;

/** player handling per machine: accel / brake (m/s^2), turn (rad/s), radius (m; 0 = pivots in place), reverse factor */
export interface Handling { accel: number; brake: number; turn: number; radius: number; reverse: number; hop: number }
export const HANDLING: Record<MachineId, Handling> = {
  KITSUNE: { accel: 17, brake: 34, turn: 2.5, radius: 8, reverse: 0.45, hop: 8.5 },
  BEHEMOTH: { accel: 6, brake: 16, turn: 1.2, radius: 0, reverse: 0.6, hop: 5.5 },
  LADON: { accel: 8, brake: 20, turn: 1.6, radius: 12, reverse: 0.45, hop: 6.5 },
  PHOENIX: { accel: 16, brake: 20, turn: 2.2, radius: 0, reverse: 0.5, hop: 9 },
  ASPIDOCHELONE: { accel: 5, brake: 13, turn: 1.0, radius: 15, reverse: 0.4, hop: 5 },
};
export const GRAVITY = 24;
export const HOP_COOLDOWN = 1.1;

/** speed: projectile m/s; count: shots per trigger; spread: rad; lob: upward m/s (mortars arc and fall) */
export interface Weapon { range: number; damage: number; gap: number; power: number; speed: number; count: number; spread: number; lob: number }
export const WEAPON: Record<MachineId, Weapon> = {
  KITSUNE: { range: 75, damage: 4.5, gap: 0.22, power: 0.3, speed: 150, count: 1, spread: 0.02, lob: 0 },
  BEHEMOTH: { range: 95, damage: 8, gap: 1.3, power: 0.7, speed: 60, count: 2, spread: 0.05, lob: 18 },
  LADON: { range: 26, damage: 20, gap: 0.8, power: 0.6, speed: 90, count: 1, spread: 0, lob: 0 },
  PHOENIX: { range: 75, damage: 3.2, gap: 0.16, power: 0.25, speed: 170, count: 1, spread: 0.03, lob: 0 },
  ASPIDOCHELONE: { range: 105, damage: 13, gap: 1.6, power: 1, speed: 110, count: 2, spread: 0.04, lob: 0 },
};
export const SPEED: Record<MachineId, number> = { KITSUNE: 24, BEHEMOTH: 9, LADON: 14, PHOENIX: 30, ASPIDOCHELONE: 10 };
export const SPECIAL = {
  salvoDamage: 54, salvoRange: 95, salvoCount: 9,
  ramDamage: 30, ramRange: 16,
  hookRange: 40, hookPin: 5,
  droneRange: 60, droneHeal: 45, droneRevive: 50,
  shellRange: 20, shellTime: 6,
} as const;
/** formation slots around the leader, in the leader's frame (x to its left, z forward): flanks wide so the chase
 *  camera sees past them */
export const SLOTS: [number, number][] = [[-17, -6], [17, -6], [-32, -18], [32, -18]];
/** what J and K do per machine (HUD key prompts) */
export const KEY_NAMES: Record<MachineId, { j: string; k: string }> = {
  KITSUNE: { j: 'roof gun', k: 'tail salvo' },
  BEHEMOTH: { j: 'mortars', k: 'dig / ram' },
  LADON: { j: 'crusher', k: 'hook' },
  PHOENIX: { j: 'chin gun', k: 'repair drones' },
  ASPIDOCHELONE: { j: 'bow cannon', k: 'raise shell' },
};

/**
 * Fight rules (fight integrator, 29 Nov: R8, R12). Core health: the Ridgeback dies when it is empty, by any means.
 * Vehicles hurt the core only while it is OPEN (breach, slam, a taut hook, a stagger or trip, toppled); a share of each
 * hit by what it struck (the weapons module already gives core hits x1.5 and plates x0.5).
 */
export const FIGHT = {
  coreMax: 5600,
  coreShare: { core: 1, body: 0.4, plate: 0.15 } as Record<string, number>,
  /** a taut hook holds the core open, but only this share of the open-core damage gets through */
  hookShare: 0.55,
  /** CHIMERA hits the core harder (its weapons are bigger, and it is the best tool) */
  chimeraShare: 3.5,
  /** breaker strike: share of core health, cooldown (s) */
  strikeShare: 0.35, strikeCd: 10,
  /** topple: seconds lying; footing lost per point of damage while hooked, per second of a full sideways pull at full
   *  tension, per second near a dug trench line, per Behemoth ram; regained per second unhooked */
  toppleTime: 8, footFire: 0.0005, footPull: 0.035, footTrench: 0.9, footRam: 0.3, footDig: 0.05, footRegain: 0.12,
  /** cable: tension = (stretch + slack) / span (+ the Ridgeback's heave); over snapAt for snapHold s snaps it; under
   *  slackAt the cable is slack (it can dive and drag Ladon) */
  slack: 1.5, span: 6, snapAt: 1, snapHold: 1.1, slackAt: 0.22, towRate: 1.6, towMax: 4.5,
  /** AI Ladon: hooks from this far (m) and keeps this stretch while towing */
  aiHookRange: 82, aiTowStretch: 2.6,
  /** AI accuracy: miss sigma (m) = base + per metre of range */
  aiMiss0: 1.2, aiMissPerM: 0.035,
} as const;

/** each machine's real weapons through src/play/weapons (R5): main fire kind, seconds between trigger pulls, damage per
 *  projectile (blast centre), AI firing range (m). Asp also lobs drums between bow cannon rounds. */
export const ARMS: Record<MachineId, { fire: WeaponKind; gap: number; damage: number; aiRange: number }> = {
  KITSUNE: { fire: 'autocannon', gap: 1 / 8, damage: 3, aiRange: 160 },
  BEHEMOTH: { fire: 'mortar', gap: 1.3, damage: 15, aiRange: 150 },
  LADON: { fire: 'crusher', gap: 0.8, damage: 20, aiRange: 14 },
  PHOENIX: { fire: 'chin', gap: 1 / 10, damage: 2.4, aiRange: 160 },
  ASPIDOCHELONE: { fire: 'bowcannon', gap: 2.4, damage: 40, aiRange: 200 },
};
export const DRUM = { gap: 1.6, damage: 14 };
/** CHIMERA's guns (R9 weapons through the weapons module): seconds between shots and damage */
export const CHIMERA_ARMS: Record<string, { gap: number; damage: number }> = {
  gunpod: { gap: 0.2, damage: 7 }, mortar: { gap: 1.1, damage: 22 }, salvo: { gap: 7, damage: 12 }, lance: { gap: 1.4, damage: 34 },
};
