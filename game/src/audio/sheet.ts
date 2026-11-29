/**
 * Cue sheets: timed lists of cues (and bed changes) that render offline or play live.
 * ASSEMBLY follows the ARCHITECTURE.md sequence table: docks (lock + dockNote) at 2.4, 3.8, 4.6, 5.0 and 6.2 s,
 * the power-up from 6.2 s, the stab at 7.4 s. Fold cues are spread like the rigs' own foldCues (6 to 12 per fold).
 */
import type { SfxCue, SfxOpts } from '../core/types';
import type { BedParams } from './synth';

export type SheetEntry = { t: number; cue: SfxCue; opts?: SfxOpts; label?: string } | { t: number; bed: BedParams; label?: string };
export interface CueSheet { name: string; duration: number; entries: SheetEntry[] }

const c = (t: number, cue: SfxCue, opts?: SfxOpts, label?: string): SheetEntry => ({ t, cue, opts, label });
const dock = (t: number, step: number, pan: number, label: string): SheetEntry[] => [
  c(t, 'lock', { pan }, label), c(t + 0.085, 'dockNote', { step, pan }), c(t + 0.1, 'spark', { pan, dur: 0.25, gain: 0.8 }),
];

export const ASSEMBLY: CueSheet = {
  name: 'assembly',
  duration: 12,
  entries: [
    { t: 0, bed: { harbour: 1, engine: 0.6, speed: 0.6, mood: 0 } },
    // 0.0 Call
    c(0.0, 'call', {}, 'call'), c(0.05, 'engine', { dur: 1.3 }), c(0.45, 'whoosh', { pan: -0.3, dur: 0.6, gain: 0.7 }),
    { t: 0.3, bed: { mood: 1, speed: 1 } },
    // 0.8 Legs (Tremor): surge, blade slam, vault, split in mid-air, land, lock at 2.4
    c(0.8, 'engine', { dur: 0.7, pitch: 1.2, gain: 0.8 }, 'legs'), c(1.05, 'impact', { size: 0.45 }), c(1.25, 'whoosh', { dur: 0.5, gain: 0.6 }),
    c(1.4, 'servo', { dur: 0.35, pitch: 1.1, pan: -0.3 }), c(1.5, 'hydraulic', { pan: 0.3, dur: 0.45 }), c(1.65, 'servo', { dur: 0.5, pitch: 0.8, pan: 0.3 }),
    c(1.8, 'ratchet', { pan: -0.4 }), c(1.95, 'slide', { pan: 0.4, dur: 0.4 }), c(2.05, 'ratchet', { pan: 0.35, dur: 0.25 }),
    c(2.2, 'clank', { size: 0.5, pan: -0.3 }), c(2.27, 'clank', { size: 0.4, pan: 0.3 }),
    c(2.4, 'impact', { size: 1 }), ...dock(2.4, 0, 0, 'dock 1 legs'),
    // 2.2 Core (Torrent): brakes, rears up, cab tilts, ears open, rises on a water jet, drops on the hips, lock at 3.8
    c(2.75, 'hydraulic', { dur: 0.5 }, 'core'), c(2.85, 'servo', { dur: 0.5, pitch: 0.9, pan: -0.2 }), c(3.0, 'thruster', { dur: 0.75, gain: 0.7 }),
    c(3.1, 'steam', { gain: 0.6, dur: 0.6 }), c(3.2, 'clank', { size: 0.4, pan: -0.5 }), c(3.27, 'clank', { size: 0.4, pan: 0.5 }),
    c(3.35, 'slide', { dur: 0.35, pan: 0.2 }), c(3.55, 'ratchet', { dur: 0.22 }), c(3.68, 'clank', { size: 0.8 }),
    ...dock(3.8, 1, 0, 'dock 2 core'),
    // 3.4 Arms: Gantry from the right (screen left), Fathom from the left; locks at 4.6 and 5.0
    c(3.95, 'thruster', { pan: -0.7, dur: 0.6, gain: 0.7 }, 'arms'), c(4.05, 'slide', { pan: -0.6, dur: 0.4 }), c(4.25, 'servo', { pan: -0.6, dur: 0.3, pitch: 1.2 }),
    c(4.4, 'ratchet', { pan: -0.6, dur: 0.18 }), ...dock(4.6, 2, -0.55, 'dock 3 armR'),
    c(4.62, 'whoosh', { pan: 0, dur: 0.35, gain: 0.6, pitch: 1.3 }), c(4.7, 'steam', { pan: 0.6, dur: 0.5, gain: 0.6 }), c(4.75, 'hydraulic', { pan: 0.6, dur: 0.25 }),
    c(4.88, 'clank', { size: 0.5, pan: 0.6 }), ...dock(5.0, 3, 0.55, 'dock 4 armL'),
    // 4.8 Crest (Darter): spirals up, stalls, folds, drops onto the neck; lock at 6.2
    c(5.15, 'whoosh', { pan: 0.6, dur: 0.55 }, 'crest'), c(5.5, 'whoosh', { pan: -0.6, dur: 0.5, pitch: 1.2 }), c(5.75, 'servo', { dur: 0.3, pitch: 1.3 }),
    c(5.9, 'ratchet', { dur: 0.18, pitch: 1.15 }), c(6.05, 'clank', { size: 0.3 }),
    ...dock(6.2, 4, 0, 'dock 5 crest'),
    // 6.2 Power up: riser into powerOn, surge, sparks, steam at the joints
    c(6.3, 'riser', { dur: 0.9 }, 'power up'), c(6.5, 'surge', { dur: 0.8 }), c(6.6, 'spark', { pan: -0.5, gain: 0.7 }),
    c(6.75, 'steam', { pan: 0.5, gain: 0.7 }), c(6.85, 'steam', { pan: -0.5, gain: 0.7 }), c(6.95, 'spark', { pan: 0.4, gain: 0.7 }),
    c(7.2, 'powerOn', {}, 'visor'),
    // 7.4 Pose
    c(7.4, 'stab', {}, 'stab'), c(7.4, 'impact', { size: 0.9, gain: 0.7 }),
    { t: 8.6, bed: { mood: 0, engine: 0 } },
  ],
};

/** Every cue once, in order, spaced by its length: the listening tour (captures/audio_tour.wav). */
export const ALL_CUES: readonly SfxCue[] = [
  'call', 'engine', 'thruster', 'whoosh', 'servo', 'ratchet', 'hydraulic', 'slide', 'clank', 'lock', 'spark', 'steam', 'impact',
  'dockNote', 'riser', 'surge', 'powerOn', 'stab', 'footfall', 'strike', 'blast.tremor', 'blast.torrent', 'blast.gantry',
  'blast.darter', 'blast.fathom', 'hit', 'giant.bell', 'giant.groan', 'ui.tick', 'ui.perfect', 'ui.ready', 'ui.select', 'scatter',
];
const LONG: Partial<Record<SfxCue, number>> = { stab: 4.5, 'giant.bell': 3.5, dockNote: 2.6, impact: 2.4, powerOn: 2, riser: 1.6, 'giant.groan': 2.2, scatter: 2, lock: 1.6, call: 1.4 };
export function tourSheet(): CueSheet {
  const entries: SheetEntry[] = [];
  let t = 0.2;
  for (const cue of ALL_CUES) { entries.push(c(t, cue, cue === 'dockNote' ? { dur: 2.2 } : {}, cue)); t += (LONG[cue] ?? 1.1) + 0.3; }
  return { name: 'tour', duration: t + 0.5, entries };
}

/** The beds alone: 4 s of dusk harbour, then the engine bed revving from idle to full. */
export const BEDS: CueSheet = {
  name: 'beds',
  duration: 10,
  entries: [
    { t: 0, bed: { harbour: 1, engine: 0, speed: 0, mood: 0 }, label: 'harbour' },
    { t: 4, bed: { engine: 1, speed: 0 }, label: 'engine idle' },
    { t: 7, bed: { speed: 1 }, label: 'engine full' },
  ],
};
