/**
 * The assembly's beat table and its clock. Every time here is "sequence time" t in seconds from SNAP. Hit-stops are
 * part of the clock: real time r maps to t through a fixed, pure warp (the sequence clock nearly stops for a few
 * frames on each contact), so the whole sequence stays a pure function of one number and scrubs in any order.
 */
import type { MachineId, SlotId } from '../core/types';

export const BEAT = {
  call: 0,
  legs: 0.8,
  land: 2.4,
  coreDock: 3.8,
  armRDock: 4.85,
  armLDock: 5.85,
  crestDock: 7.05,
  power: 7.25,
  visor: 8.0,
  pose: 8.3,
  /** the over-the-shoulder face-off that hands the camera to the player */
  faceoff: 9.5,
  end: 10.1,
} as const;
/** How far the arm and crest beats moved when each arm got its own featured shot (fix pass 1): authored times in
 * sequence.ts are written as `old + DR` (Gantry) or `old + DL` (Fathom, crest and later). */
export const DR = 0.25, DL = 0.85;

/** Fold window per machine: the fold plays u 0..1 over [t0, t0 + dur]; the dock (last clank) lands at uDock. */
export interface FoldWindow { machine: MachineId; slot: SlotId; t0: number; dur: number; uDock: number; tDock: number; step: number }
function win(machine: MachineId, slot: SlotId, tDock: number, dur: number, uDock: number, step: number): FoldWindow {
  return { machine, slot, t0: tDock - uDock * dur, dur, uDock, tDock, step };
}
/** uDock is each rig's final heavy clank (see its foldCues); the lock fires there instead. */
export const FOLDS: Record<MachineId, FoldWindow> = {
  tremor: win('tremor', 'legs', BEAT.land, 1.5, 0.93, 0),
  torrent: win('torrent', 'core', BEAT.coreDock, 1.35, 0.94, 1),
  gantry: win('gantry', 'armR', BEAT.armRDock, 1.45, 0.93, 2),
  fathom: win('fathom', 'armL', BEAT.armLDock, 1.45, 0.9, 3),
  darter: win('darter', 'crest', BEAT.crestDock, 1.45, 0.87, 4),
};

/** Hit-stops: the clock runs at SCALE for h real seconds at each contact. */
export const STOP_SCALE = 0.04;
export const STOPS: ReadonlyArray<{ t: number; h: number; shake: number }> = [
  { t: BEAT.land, h: 0.085, shake: 0.85 },
  // the four upper locks build toward the crest, the final key
  { t: BEAT.coreDock, h: 0.06, shake: 0.45 },
  { t: BEAT.armRDock, h: 0.07, shake: 0.52 },
  { t: BEAT.armLDock, h: 0.075, shake: 0.6 },
  { t: BEAT.crestDock, h: 0.09, shake: 0.8 },
  { t: BEAT.pose, h: 0.06, shake: 0.7 },
];

/** Real seconds since SNAP -> sequence time. Pure and monotonic. */
export function seqTime(r: number): number {
  let off = 0;
  for (const s of STOPS) {
    const rs = s.t + off;
    if (r < rs) return r - off;
    if (r < rs + s.h) return s.t + (r - rs) * STOP_SCALE;
    off += s.h * (1 - STOP_SCALE);
  }
  return r - off;
}
/** Sequence time -> real seconds since SNAP (the inverse of seqTime). */
export function realTime(t: number): number {
  let off = 0;
  for (const s of STOPS) {
    if (t <= s.t) return t + off;
    const inside = s.h * STOP_SCALE;
    if (t < s.t + inside) return s.t + off + (t - s.t) / STOP_SCALE;
    off += s.h * (1 - STOP_SCALE);
  }
  return t + off;
}
/** Real length of the whole sequence. */
export const REAL_END = realTime(BEAT.end);
