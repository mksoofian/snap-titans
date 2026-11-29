/**
 * Live game facts the HUD reads besides PlayState (game owner writes, ui reads; both are in this owner's folders).
 * One mutable object, no allocations per tick.
 */
import type { MachineId } from '../types';

export const INFO = {
  /** objective line and the one-line hint that always says what to do next */
  objective: '',
  hint: '',
  /** build (R3): shell guard seconds left on, cooldown left, and their full lengths */
  guardT: 0, guardCd: 0, guardOn: 3, guardMax: 6,
  /** J held this tick during the build */
  covering: false,
  /** seconds of Perfect-tap double damage left */
  perfectT: 0,
  /** CHIMERA's starting integrity, worn by the Ridgeback's attacks on the build (never below 200) */
  buildIntegrity: 300,
  coverHits: 0, tellHits: 0, staggers: 0,
  /** last tap result for the ring flash: +1 perfect, -1 off, 0 none; and its age (s) */
  tapResult: 0, tapAge: 9,
  /** call (R1): seconds the call drive took, and Enter -> first CHIMERA step (s); -1 until measured */
  callDrive: -1, enterToChimera: -1,
  /** integrator: call-drive seconds at which each machine parked (diagnostics) */
  parkAt: {} as Record<string, number>,
  /** AI machines moving near their start poses (LINK >= 80 % and the trench dug) */
  prepos: false,
  /** hop height per machine (m above its ride height) */
  hop: { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 } as Record<MachineId, number>,
  /** seconds since the last damage to the player's side, and its size (for the vignette) */
  hurtAge: 9, hurtAmount: 0,
  /** the Ridgeback's last tell kind for the HUD ('breach' | 'slam' | '') and seconds left in it */
  tellKind: '' as string, tellLeft: 0,
  /** fixer 2: hold-Enter skip progress 0..1 during the build (the HUD draws a ring on the skip prompt) */
  skipHold: 0,
  // ---- fight integrator 29 Nov (R7, R8, R12) ----
  /** one live word per machine (FIRING HOOKED REPAIRING DIGGING MOVING DOWN) and a hit flash timer (s) */
  /** R13 standing forms per machine: stand (target), k (0 vehicle .. 1 standing), melee (s into it, -1 none), cd, hits landed, alt shots */
  forms: {} as Record<MachineId, { stand: boolean; k: number; melee: number; cd: number; hits: number; alts: number; changes: number; melees: number }>,
  squadWord: { KITSUNE: 'MOVING', BEHEMOTH: 'MOVING', LADON: 'MOVING', PHOENIX: 'MOVING', ASPIDOCHELONE: 'MOVING' } as Record<MachineId, string>,
  squadFlash: { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 } as Record<MachineId, number>,
  /** the Ridgeback's core health (R8) */
  coreHp: 1000, coreMax: 1000,
  /** Ladon's cable (R12): on, tension (0..1.4; > 1 for a while snaps), footing of the Ridgeback (1..0: 0 topples) */
  tow: { on: false, tension: 0, footing: 1, braced: false, over: 0 },
  /** tests: the bot never calls CHIMERA (URL flag nochimera=1, or set __gameInfo.noChimera = true) */
  noChimera: false,
  /** last breaker strike refusal and how long it shows (s) */
  strikeWhy: '', strikeWhyT: 0,
  // ---- horde owner 29 Nov (R15) ----
  /** wave number, kills this run, live Ridgebacks, queued ones, breather seconds left, CHIMERA's link charge 0..1,
   *  CHIMERA splits so far, FIRST KILL banner seconds */
  wave: 1, kills: 0, alive: 1, queue: 0, breather: 0, charge: 0, splits: 0, banner: 0,
  // ---- chimera owner 29 Nov (R9): the weapon row, the hold (grapple), brace ----
  chim: {
    /** selected slot (0..5) and per slot: cooldown left, its full length, ammo left (-1 = no ammo), on-time left */
    sel: 0,
    cd: [0, 0, 0, 0, 0, 0], max: [1, 1, 1, 1, 1, 1], ammo: [-1, -1, -1, -1, -1, -1], on: [0, 0, 0, 0, 0, 0], flash: [0, 0, 0, 0, 0, 0],
    /** hold: on, seconds held, struggle meter 1..0 (0: it breaks free), the buck prompt ('' none | L R U D), its time
     *  left and window, last answer (+1 good, -1 bad) and its age; wrench progress (0..WRENCH_NEED), the ring phase 0..1
     *  and its good window, last press result and age; slam cooldown */
    hold: false, holdT: 0, struggle: 1, buck: '' as string, buckLeft: 0, buckWin: 1, buckRes: 0, buckAge: 9,
    wrench: 0, wrenchNeed: 3, ring: 0, ringLo: 0.7, ringHi: 0.92, wrenchRes: 0, wrenchAge: 9, slamCd: 0,
    /** brace stamina 1..0, the counter (free bite) window left (s), and its flash age */
    brace: 1, counterT: 0, counterAge: 9,
    /** tests: what the player (or bot) has used this CHIMERA run */
    used: { gunpod: 0, mortar: 0, salvo: 0, lance: 0, tusk: 0, guard: 0, grab: 0, wrench: 0, wrenchGood: 0, slam: 0, slamHits: 0, strike: 0, counter: 0, buckGood: 0, buckBad: 0, breakFree: 0, broken: 0 } as Record<string, number>,
    /** the bot plays badly (never braces or grapples): __gameInfo.chim.botBad = true or URL botbad=1 */
    botBad: false,
    /** the bot never grapples but uses everything else (guns-only measure): botguns=1 */
    botGuns: false,
    /** seconds of CHIMERA fighting so far and when the last Ridgeback died in it (tests) */
    fightT: 0, killAt: [] as number[],
  },
  // ---- R16 transformation cutscene (cutscene owner 29 Nov, TEEN cast) ----
  /** the frozen-world cutscene: on, which ('chimera' | 'titan'), seconds into it, stage ('build' | 'hero'), the length
   *  of the last one (s, Enter to control back), whether it was skipped, how many have played */
  cut: { on: false, kind: '' as string, t: 0, stage: '' as string, len: -1, skipped: false, count: 0, split: false, splits: 0 },
  /** the Grand Titan hook: model present, titan stage on, how many titan calls */
  titan: { present: false, on: false, calls: 0,
    // round 3 integrator: the titan stage
    /** the second meter (0..1, fills as CHIMERA fights; full = GRAND TITAN ready) */
    meter: 0,
    /** health now / max; POWER refill left / length; finisher meter 0..1 and whether the FINISHER is offered */
    hp: 0, max: 900, power: 0, powerMax: 6, fin: 0, finReady: false,
    /** guard up, the move playing ('' = none), seconds of titan fighting, kills made as the titan */
    guard: false, act: '' as string, fightT: 0, kills: 0,
    /** moves started and hits landed per move (tests) */
    moves: { punch: 0, bash: 0, slash: 0, ranged: 0, finisher: 0 } as Record<string, number>,
    hits: { punch: 0, bash: 0, slash: 0, ranged: 0, finisher: 0 } as Record<string, number>,
  },
  /** hits a machine shrugged off because it was mid form change (TEEN: invulnerable while it changes) */
  formSaves: 0,
  // ---- R17 kid-friendly HUD and rules (kid-friendly owner 29 Nov, TEEN cast) ----
  /** per machine: how far it is through getting back up by itself (0..1; 0 = up) */
  kidDown: { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 } as Record<MachineId, number>,
  /** the one short goal line and the button it asks for ('' = none) */
  goal: '', goalAct: '' as string,
  /** CHIMERA's POWER (charge and smash) cooldown left and its length (s), GUARD on / cooldown left / length */
  kidPower: 0, kidPowerMax: 5, kidGuardOn: 0, kidGuardCd: 0, kidGuardMax: 9,
  /** tests: POWER smashes that landed, tries again pressed */
  kidSmash: 0, kidRetries: 0,
};
