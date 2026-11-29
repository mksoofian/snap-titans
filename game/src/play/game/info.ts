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
};
