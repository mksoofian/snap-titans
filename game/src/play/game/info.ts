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
};
