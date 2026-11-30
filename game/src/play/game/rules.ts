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
  /** the tusk charge reaches an Ember this close to CHIMERA's head (was biteRange; R20: there is no bite) */
  tuskRange: 22,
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
/**
 * R19 "quick on their feet" (cast=mil only; the teen cast keeps SPEED / HANDLING above). Vehicles reach top speed in
 * about 0.6 s and stop in about 0.4 s (brake = speed / 0.4 on release and against the stick), turn about twice as
 * fast, top speeds up (order on the ground: Kitsune > Phoenix > Ladon > Behemoth > Aspidochelone). The call drive still
 * uses SPEED (its timings are R1's). Standing forms: walk at `stand` x the vehicle speed, strafe / back-step at
 * `strafe` / `back` of it, face the sight at `standTurn` rad/s, and DASH (X / D-pad down, or Space / A with a direction
 * held): `dash.dist` m in `dash.time` s, `dash.cd` s cooldown, no damage taken for `dash.iframe` s (it dodges a
 * telegraphed hit). The AI uses the same tables. Ridgebacks: wave speed x `emberSpeed`.
 */
export const MOBILITY = {
  speed: { KITSUNE: 36, BEHEMOTH: 14, LADON: 20, PHOENIX: 33, ASPIDOCHELONE: 13 } as Record<MachineId, number>,
  handling: {
    KITSUNE: { accel: 60, brake: 90, turn: 5.0, radius: 5, reverse: 0.55, hop: 8.5 },
    BEHEMOTH: { accel: 24, brake: 35, turn: 2.4, radius: 0, reverse: 0.65, hop: 5.5 },
    LADON: { accel: 34, brake: 50, turn: 3.2, radius: 7, reverse: 0.5, hop: 6.5 },
    PHOENIX: { accel: 55, brake: 82, turn: 4.4, radius: 0, reverse: 0.55, hop: 9 },
    ASPIDOCHELONE: { accel: 22, brake: 33, turn: 2.0, radius: 8, reverse: 0.45, hop: 5 },
  } as Record<MachineId, Handling>,
  aiTurn: 4.2,
  stand: 0.5, strafe: 0.9, back: 0.85, standAccel: 0.25, standTurn: 7,
  dash: { dist: 11, time: 0.24, cd: 0.9, iframe: 0.3 },
  emberSpeed: 1.15,
} as const;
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
/**
 * chimera owner 29 Nov (R9): CHIMERA's weapon row. Six tools; RT / LMB fires the selected one, LB RB / Q E pick it,
 * LT / RMB is always the tusk charge (with the tusk picked it is the shell guard). gap: cooldown (s; the gun pods'
 * is between rounds, ammo rounds then a reload), on: seconds a tool stays on (guard).
 */
export interface ChimSlot { id: 'gunpod' | 'mortar' | 'salvo' | 'lance' | 'tusk' | 'guard'; label: string; gap: number; damage: number; ammo: number; reload: number; on: number; why: string }
export const CHIMERA_ROW: readonly ChimSlot[] = [
  { id: 'gunpod', label: 'GUN PODS', gap: 0.2, damage: 8, ammo: 40, reload: 2.4, on: 0, why: 'GUN PODS: steady fire. Hits the core hard only while it is open' },
  { id: 'mortar', label: 'STACK MORTARS', gap: 1.1, damage: 30, ammo: -1, reload: 0, on: 0, why: 'STACK MORTARS: drop shells on the ring. The blast hits everything near it, Scuttlers too' },
  { id: 'salvo', label: 'NINE-TAIL SALVO', gap: 8, damage: 14, ammo: -1, reload: 0, on: 0, why: 'NINE-TAIL SALVO: hold the box on it until it locks, then nine rockets. Long cooldown' },
  { id: 'lance', label: 'CHIN LANCE', gap: 1.4, damage: 42, ammo: -1, reload: 0, on: 0, why: 'CHIN LANCE: a precise gold beam. Double on the core and on wounds' },
  { id: 'tusk', label: 'TUSK CHARGE', gap: 6, damage: 34, ammo: -1, reload: 0, on: 0, why: 'TUSK CHARGE: closes the distance and staggers it. Then claw it (F / X)' },
  { id: 'guard', label: 'SHELL GUARD', gap: 9, damage: 0, ammo: -1, reload: 0, on: 2.5, why: 'SHELL GUARD: the wings flare and halve damage for a moment. Use it when you cannot dodge' },
];
/** chimera owner 29 Nov (R9): the hold (grapple), brace counter and the Ridgeback's attacks on CHIMERA */
export const GRAPPLE = {
  /** (old grab reach, unused since R20) and the damage of the paw pin's press as it starts (R20: no bite) */
  reach: 25, counterReach: 10, pinDamage: 30,
  /** struggle: drain per second, per good answer, per miss; buck gap (s) and answer window (s, x the wave's tells) */
  drain: 0.045, good: 0.14, bad: 0.26, buckGap0: 1.5, buckGap1: 2.3, window: 1.0,
  /** wrench: ring period (s), good presses to force the core open, seconds it then stays open, seconds each further
   *  good press adds, damage of a good press (to the core while open) */
  ringPeriod: 1.0, need: 3, openS: 6, keepS: 2.5, pressDamage: 46,
  /** slam: cooldown (s), damage to the thrown one, area radius (m) round where it lands and damage to the others there,
   *  seconds it lies, metres it is thrown */
  slamCd: 7, slamDamage: 60, slamR: 24, slamArea: 80, slamDown: 3.2, slamThrow: 11,
  /** break-free counter throw: damage to CHIMERA, knock-back (m), seconds before CHIMERA can grab again */
  breakDamage: 34, breakBack: 9, regrab: 3,
  /** brace: a brace pressed at most `window` s before the hit lands is perfect (no damage, attacker staggered, counter
   *  window); stamina drains per second braced, refills per second, re-brace needs this much */
  braceWindow: 0.75, braceDrain: 0.55, braceFill: 0.3, braceMin: 0.25, counterS: 2.2, counterStun: 2.2,
  /** the Ridgeback's attacks hit CHIMERA this much harder than a machine (it fights CHIMERA as an equal) */
  vsChimera: 1.8, knockBack: 6,
} as const;

/**
 * R20 (cast=mil): CHIMERA's melee, all on the melee button (F / X). There is no bite. Distances to an Ember are to its
 * BODY SURFACE (a capsule round its long axis: half length 14 m, radius 6.6 m).
 * - TAIL WHIP: nothing in claw range -> the beast hops and spins once (whipDur s) and the tail fan sweeps the ring: every
 *   Ember whose body is within whipReach of the root (and in front of the beast's flank line) takes whipDamage, a
 *   shove of whipShove m and a whipStun s stagger; Scuttlers within whipSwarm m die.
 * - GRAPPLE LINE: the aimed Ember is beyond whip reach and within pullReach -> the line flies from the fan tip
 *   (lineSpeed m/s), wraps it (wrapS s, pullDamage), and reels it to CHIMERA's feet (reelSpeed m/s, at most reelMax s);
 *   it lies stunned in claw range for pullStun s. Aimed Scuttlers fly in and are crushed. Cooldown pullCd s.
 * - CLAWS: an Ember in claw range (clawReach m from the head) -> each press is one swipe, paws alternating; the swipe
 *   lasts the time since the last press (swipeMin..swipeMax); damage clawDamage + clawRamp per step, every
 *   finisherEvery-th swipe a finisher (finisherDamage, finisherStun s stagger, a shove); the combo resets after
 *   comboReset s without a swipe.
 * - PAW PIN (the old hold, R9): keep melee held pinHold s on an Ember in claw range that is staggered, toppled, freshly
 *   pulled or just countered: the paws pin it (wrench ring, slam, struggle, breaker strike as GRAPPLE says).
 * - POUNCE (R19): the dash key (X / D-pad down) or Space / A: a leap of pounceDist m in pounceTime s; landing on an
 *   Ember (head within pounceReach of its body) hits it for pounceDamage. Cooldown pounceCd s.
 * - A perfect brace (GRAPPLE.braceWindow) gives a free instant whip, then the line on the attacker if it is beyond reach.
 */
export const CHIM_MELEE = {
  whipReach: 22, whipDamage: 30, whipShove: 6, whipStun: 0.5, whipDur: 0.5, whipCd: 0.8, whipSwarm: 30,
  pullReach: 60, pullCos: 0.94, lineSpeed: 160, wrapS: 0.18, reelSpeed: 42, reelMax: 1.8, pullStun: 3, pullCd: 3.5, pullDamage: 12,
  clawReach: 5, clawDamage: 14, clawRamp: 2.5, finisherEvery: 5, finisherDamage: 64, finisherStun: 1.6, comboReset: 1.1,
  swipeMin: 0.11, swipeMax: 0.3, clawStop: 2, finisherStop: 6,
  pinHold: 0.35,
  pounceDist: 16, pounceTime: 0.42, pounceCd: 2.2, pounceDamage: 22, pounceReach: 10,
  /** CHIMERA's walk (R19): x this on its walk speeds and turn rate; speed / turn easing rates (1/s) */
  walkK: 1.6, turnK: 1.6, ease: 6, turnEase: 9,
  /** Ember body capsule (surface distances) */
  bodyHalf: 14, bodyR: 6.6,
} as const;

/**
 * R17 (kid-friendly owner, 29 Nov): the TEEN cast's simpler rules for children of about 6-10 ("drive, shoot, punch,
 * team up"). Used only when TEEN (cast.ts); `cast=mil` keeps every rule above.
 * - The monster can always be hurt: every hit takes core health (share by what it struck); the glowing weak spot does
 *   more, and while its core is open (breach, slam, stagger, toppled) every hit does more again ("HIT IT NOW!").
 * - TEAM POWER (the old LINK) is the only thing the call needs: no trench, no gathering, no distance.
 * - A downed machine gets back up by itself; you lose only when all five are down at once, then "Try again" restarts
 *   the wave you were on.
 */
export const KID = {
  /** damage dealt that fills TEAM POWER from 0 to 1 */
  linkDamage: 5000,
  /** every Ridgeback's core health x this */
  coreScale: 0.6,
  /** share of each hit that reaches the core health, by what it struck; x openBonus while the core is open */
  share: { core: 1.7, body: 0.7, plate: 0.45 } as Record<string, number>,
  openBonus: 1.6,
  /** CHIMERA's hits on the core x this */
  chimera: 2.4,
  /** round 5 integrator: the Grand Titan's hits on the core x this as well (its fights lasted 10-30 s; aim 40-60 s) */
  titanCore: 0.8,
  /** round 5 integrator: the Grand Titan stays into the next wave until it has fought this long (s) */
  titanStay: 20,
  /** seconds a downed machine lies before it gets back up, and the health it gets back */
  reviveS: 5, reviveHp: 60,
  /** the Ridgeback's hits on the squad and on CHIMERA x this (it already uses the wave's damage tune) */
  hurtK: 0.75, vsChimera: 1.0,
  /** CHIMERA: GUARD lets this share of a hit through; POWER (charge and smash): cooldown (s), hit damage, share of the
   *  monster's core it tears out, stagger (s) */
  guardK: 0.25, powerCd: 5, powerDamage: 60, powerShare: 0.12, powerStun: 2.4,
  /** standing Phoenix: one tap fires the lance at this charge (no hold and release) */
  lanceCharge: 0.7,
  /** Ladon's harpoon (POWER): yanks the monster (stagger s, damage), then lets go by itself after `hookHold` s */
  hookStun: 2.2, hookDamage: 30, hookHold: 1.0,
  /** Behemoth's blade ram (POWER) lunges forward at this speed (m/s) */
  ramLunge: 24,
  /** Phoenix's repair drones reach (m) */
  droneRange: 150,
  /** round 3: the GRAND TITAN meter (second meter, shown as CHIMERA): full after this much damage dealt as CHIMERA, or
   *  this many seconds of CHIMERA (whichever comes first, they add up); it keeps its progress between CHIMERA calls */
  // round 4: 1500 / 45 s -> 900 / 24 s (a first-time player's CHIMERA fight in wave 1 lasted 16-20 s and split first)
  titanDamage: 900, titanTime: 24,
  /** round 4: waves CHIMERA carries over (it is not split by the first wave it wins, so the Grand Titan is reachable) */
  chimCarry: 1,
} as const;

/** round 3 (integrator): the GRAND TITAN, the teen cast's top form. Simple and forgiving (R17): no hidden timer, it lasts
 *  until the wave is won or its health runs out. Damage values are raw hits; the core takes them like CHIMERA's (KID). */
export const TITAN = {
  /** health and the share of each monster hit that reaches it (GUARD blocks most of a hit from the front on top) */
  hp: 900, hurtK: 0.9,
  /** raw damage per hit: crane punch, shield bash, wing blade slash (each monster in the ring), each dragon bolt, quake */
  punch: 220, bash: 190, slash: 160, bolt: 60, quake: 420,
  /** extra reach (m) on top of the move's own (generous: a near miss still lands) */
  reachPad: 6,
  /** POWER (wing slash) refill (s) */
  powerCd: 6,
  /** the FINISHER shows when a monster's core is at or under this share, or when the finisher meter (filled by this
   *  much raw damage) is full; it tears out this share of each struck monster's core */
  finAt: 0.32, finDamage: 1300, finShare: 0.35,
  /** seconds after a wave is won before the giant (or CHIMERA) splits back into the five */
  splitDelay: 2.5,
} as const;
/** R17: the kid wave table: monsters at once, total, tune (slow wind-ups, light hits); Scuttler packs from wave 5 */
export function kidWave(w: number): { queue: number; cap: number; speed: number; tells: number; damage: number; heat: number; swarm: number } {
  if (w <= 1) return { queue: 1, cap: 1, speed: 0.85, tells: 1.6, damage: 0.4, heat: 0, swarm: 0 };
  if (w === 2) return { queue: 1, cap: 1, speed: 0.9, tells: 1.5, damage: 0.45, heat: 20, swarm: 0 };
  if (w === 3) return { queue: 2, cap: 1, speed: 0.95, tells: 1.45, damage: 0.5, heat: 20, swarm: 0 };
  if (w === 4) return { queue: 2, cap: 2, speed: 0.95, tells: 1.4, damage: 0.5, heat: 25, swarm: 0 };
  const k = w - 4;
  return { queue: Math.min(6, 2 + Math.floor(k / 2)), cap: Math.min(3, 2 + Math.floor((w - 5) / 3)), speed: Math.min(1.15, 0.95 + 0.03 * k), tells: Math.max(1.1, 1.4 - 0.04 * k), damage: Math.min(0.8, 0.5 + 0.04 * k), heat: Math.min(60, 25 + 5 * k), swarm: w % 2 === 1 ? Math.min(8, 3 + k) : 0 };
}
/**
 * Round 6 (TEEN): which monster kinds each wave brings (ember/kinds.ts), in spawn order, and how many may be up at once.
 * Wave 1 stays the taught single Ridgeback; then one new kind a wave (2 Dashers, a Stomper, a Spitter with a Ridgeback),
 * then mixes. Never more than 3 big monsters up (MAX_EMBERS). Core health = the wave's core x the kind's hp.
 */
const KID_MIX: string[][] = [
  ['stomper', 'dasher', 'dasher', 'spitter'],
  ['ridgeback', 'spitter', 'dasher', 'dasher', 'stomper'],
  ['stomper', 'spitter', 'ridgeback', 'dasher', 'dasher'],
  ['spitter', 'spitter', 'stomper', 'dasher', 'dasher', 'ridgeback'],
];
export function kidKinds(w: number): { kinds: string[]; cap: number } {
  if (w <= 1) return { kinds: ['ridgeback'], cap: 1 };
  if (w === 2) return { kinds: ['dasher', 'dasher'], cap: 2 };
  if (w === 3) return { kinds: ['stomper'], cap: 1 };
  if (w === 4) return { kinds: ['spitter', 'ridgeback'], cap: 2 };
  if (w === 5) return { kinds: ['dasher', 'dasher', 'stomper'], cap: 2 };
  if (w === 6) return { kinds: ['spitter', 'stomper', 'ridgeback'], cap: 2 };
  return { kinds: KID_MIX[(w - 7) % KID_MIX.length].slice(), cap: Math.min(3, kidWave(w).cap) };
}
/** Round 6 (TEEN, ?mode=boss): KING CRAG, the one giant: core health = the wave-1 core x hpK, and its tune */
export const KID_BOSS = { hpK: 7, speed: 0.9, tells: 1.5, damage: 0.5 } as const;
