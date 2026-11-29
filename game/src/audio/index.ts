/**
 * Snap Titans audio: entry point. `createAudio()` returns the live engine (see docs/audio.md).
 *   const audio = createAudio();
 *   window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
 *   audio.cue('lock', { pan: -0.5 }); audio.cue('dockNote', { step: 2, delay: 0.085 });
 *   audio.setBed({ harbour: 1, engine: 0.6, speed: 0.4 });   // optional beds
 *   audio.update(dt);                                          // every frame: housekeeping only
 * Cues fired before the context runs are kept for 0.5 s and played as soon as it starts. Nothing here throws.
 */
import type { CueSink, SfxCue, SfxOpts } from '../core/types';
import { Synth, type BedParams } from './synth';
import { scheduleSheet } from './render';
import type { CueSheet } from './sheet';

export type { BedParams } from './synth';
export { ASSEMBLY, ALL_CUES, tourSheet, type CueSheet, type SheetEntry } from './sheet';
export { DOCK_NOTES, STAB_NOTES, Synth } from './synth';
export { renderSheet, renderCue, measure, toWav } from './render';

export interface Audio {
  cue: CueSink;
  unlock(): void;
  setMuted(m: boolean): void;
  update(dt: number): void;
  /** Beds (dusk harbour, engine). Values 0..1; omitted keys keep their value. Default: harbour 1, the rest 0. */
  setBed(p: BedParams): void;
  setVolume(v: number): void;
  /** Play a whole cue sheet from now (the audio test page's "Play the assembly"). */
  playSheet(sheet: CueSheet): void;
  readonly context: AudioContext | null;
}

export function createAudio(): Audio {
  let ctx: AudioContext | null = null;
  let synth: Synth | null = null;
  let muted = false, volume = 1, complained = false, waited = 0;
  let bed: BedParams = { harbour: 1, engine: 0, speed: 0, mood: 0 };
  const pending: { cue: SfxCue; opts?: SfxOpts; age: number }[] = [];
  const complain = (e: unknown): void => { if (!complained) { complained = true; console.warn('[audio] ignored an error', e); } };
  const apply = (): void => { if (ctx && synth) synth.volume.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.03); };
  const running = (): boolean => !!ctx && ctx.state === 'running';
  const flush = (): void => {
    if (!running() || !synth || !ctx) return;
    for (const p of pending) try { synth.play(p.cue, p.opts, ctx.currentTime + 0.03); } catch (e) { complain(e); }
    pending.length = 0;
  };

  const audio: Audio = {
    get context() { return ctx; },
    cue(cue, opts) {
      if (running() && synth && ctx) { try { synth.play(cue, opts, ctx.currentTime + 0.01); } catch (e) { complain(e); } return; }
      pending.push({ cue, opts, age: 0 }); if (pending.length > 16) pending.shift();
    },
    unlock() {
      try {
        if (!ctx) {
          const AC: typeof AudioContext | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AC) return;
          ctx = new AC({ latencyHint: 'interactive' });
          synth = new Synth(ctx);
          synth.volume.gain.value = muted ? 0 : volume;
          synth.setBed(bed, 0);
          ctx.addEventListener('statechange', flush);
        }
        if (ctx.state !== 'running') ctx.resume().then(flush, () => {});
      } catch (e) { complain(e); }
    },
    setMuted(m) { muted = !!m; apply(); },
    setVolume(v) { volume = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 1)); apply(); },
    setBed(p) {
      bed = { ...bed, ...p };
      if (synth && ctx) try { synth.setBed(p, ctx.currentTime); } catch (e) { complain(e); }
    },
    update(dt) {
      if (pending.length && !running()) {
        waited += Number.isFinite(dt) ? dt : 0;
        if (waited > 0.5) { pending.length = 0; waited = 0; }
      } else waited = 0;
      if (synth && ctx) try { synth.sweep(ctx.currentTime); } catch (e) { complain(e); }
    },
    playSheet(sheet) {
      if (!running() || !synth || !ctx) return;
      try { scheduleSheet(synth, sheet.entries, ctx.currentTime + 0.05); } catch (e) { complain(e); }
    },
  };
  return audio;
}
