/**
 * Snap Titans: the synthesiser. Every sound in the game is built here from oscillators, noise and filters.
 *
 *  - `Synth` builds its graph on ANY BaseAudioContext and schedules every sound at an explicit context time, so the
 *    live engine (`index.ts`) and offline renders (`render.ts`, the video, `tools/audio_render.mjs`) run the same code.
 *  - Nothing here reads a clock or Math.random(): noise offsets and scatter come from a seeded `Rng`, so the same cue
 *    list gives the same samples.
 *  - Every source gets a stop time. Live, finished voices are unhooked by `sweep(now)`; offline, all nodes are held
 *    to the end (the render is short and holding them avoids Chrome's slow orphan tracking).
 *  - Master: mix -> 25 Hz high-pass -> glue compressor (only above -12 dBFS, so hero hits keep their size) -> limiter
 *    -> soft-clip safety net (never above 0.93) -> volume. Reverb: a generated 1.5 s stereo impulse on a send.
 *  - Dynamics of the sequence: mood 1 trims the sfx bus to SEQ_SFX; every lock ducks the clatter from its KA through
 *    the CHUNK; powerOn pulls everything but itself down (the suck-out) until the stab brings it back.
 *  - Music lives inside the sound design, in D major: the five dock notes build D2 A2 F#3 A3 D4, the power-up (riser,
 *    surge) sits on the dominant A over that chord, the stab resolves to the full D chord, the call is a rising D-A-D.
 */
import type { SfxCue, SfxOpts } from '../core/types';
import { Rng } from '../core/rng';

type Ctx = BaseAudioContext;
/** Continuous beds. All 0..1. harbour: dusk sea bed level, engine: engine bed level, speed: engine revs, mood: assembly dip. */
export interface BedParams { harbour?: number; engine?: number; speed?: number; mood?: number;
  /** Titan presence (reactor drone, servo whine, armour creaks). Left unset, it follows the sequence: on when mood
   *  drops from 1 to 0 (the assembly finished), off when mood rises again or on 'scatter'. Footfalls lift the whine. */
  titan?: number;
  // ---- level 1 (play.html) beds, added by the fx + camera + audio owner; built on first use, so index.html never pays
  /** night wind over the ruins */ night?: number;
  /** a far air-raid siren, slow rise and fall */ siren?: number;
  /** tension pulse level */ tension?: number;
  /** tension pulse tightness 0 (cold, slow) .. 1 (hot, fast) */ heat?: number;
  /** CHIMERA bed: heavy sub drone */ beast?: number }
export interface SynthOptions { seed?: number | string; /** skip compressor, limiter and soft clip (for headroom measurements) */ raw?: boolean }

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const fin = (v: number | undefined, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** The five dock notes (midi): D2 A2 F#3 A3 D4. Dock k plays DOCK_NOTES[k]. */
export const DOCK_NOTES = [38, 45, 54, 57, 62] as const;
/** The final stab: the same chord, wider. */
export const STAB_NOTES = [38, 45, 50, 54, 57, 62, 66, 69] as const;

/** Mix levels (pre-master). The dock (lock + note) and the stab are the loudest moments; UI is quiet. */
const L: Record<string, number> = {
  call: 0.16, engine: 0.2, thruster: 0.21, whoosh: 0.42, servo: 0.17, ratchet: 0.18, hydraulic: 0.18, slide: 0.16,
  clank: 0.22, lock: 0.14, spark: 0.25, steam: 0.28, impact: 0.26, dockNote: 0.135, riser: 0.45, surge: 0.18,
  powerOn: 0.45, stab: 0.44, footfall: 0.4, strike: 0.7, blast: 0.5, hit: 0.25, bell: 0.35, groan: 0.41,
  tick: 0.05, select: 0.085, ready: 0.14, perfect: 0.18, scatter: 1.0,
  harbour: 0.1, engineBed: 0.09, titanBed: 0.08, reverb: 0.55,
};
/** The sfx bus during the sequence (mood 1): about -4.4 dB, so the clatter sits under the locks. */
const SEQ_SFX = 0.4;
/** Small deterministic hash -> 0..1 (blast and footfall variation; does not touch the voice RNG). */
function hash01(n: number, salt: number): number {
  let h = Math.imul(n + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 0x27d4eb2f, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
/** Chrome's DynamicsCompressor adds make-up gain by itself; these trims take it back out for the settings below. */
const COMP_TRIM = 0.79, LIM_TRIM = 0.821;

type Seg = [number, number] | [number, number, 1];
/** Envelope: value v0 at t, then linear ramps (or exponential when the third element is 1) at t + seg[0]. */
function env(p: AudioParam, t: number, v0: number, segs: Seg[]): void {
  p.setValueAtTime(v0, t);
  for (const s of segs) {
    if (s[2]) p.exponentialRampToValueAtTime(Math.max(1e-4, s[1]), t + s[0]);
    else p.linearRampToValueAtTime(s[1], t + s[0]);
  }
}
/** Percussive envelope: 0 -> peak in `a` s, then exponential decay reaching -60 dB at `a + decay`. */
function perc(p: AudioParam, t: number, a: number, peak: number, decay: number): void {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + a);
  p.setTargetAtTime(0, t + a, decay / 6.9);
}

function makeNoise(ctx: Ctx, rng: Rng, seconds: number, pink: boolean): AudioBuffer {
  const sr = ctx.sampleRate, n = Math.floor(seconds * sr), fade = Math.floor(0.03 * sr);
  const buf = ctx.createBuffer(2, n, sr);
  const tmp = new Float32Array(n + fade);
  for (let ch = 0; ch < 2; ch++) {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = -2048; i < n + fade; i++) {
      const w = rng.next() * 2 - 1;
      let v = w;
      if (pink) {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
      }
      if (i >= 0) tmp[i] = v;
    }
    const d = buf.getChannelData(ch);
    let sum = 0, sq = 0;
    for (let i = 0; i < n; i++) {
      let v = tmp[i];
      if (i < fade) { const k = i / fade; v = v * Math.sqrt(k) + tmp[n + i] * Math.sqrt(1 - k); }
      d[i] = v; sum += v;
    }
    const mean = sum / n;
    for (let i = 0; i < n; i++) { d[i] -= mean; sq += d[i] * d[i]; }
    const k = 0.3 / Math.sqrt(sq / n);
    for (let i = 0; i < n; i++) d[i] *= k;
  }
  return buf;
}

function makeImpulse(ctx: Ctx, rng: Rng, seconds: number, rt60: number): AudioBuffer {
  const sr = ctx.sampleRate, n = Math.floor(seconds * sr);
  const buf = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const a = 0.12 + 0.75 * Math.exp(-t / 0.35); // bright early reflections, darker tail
      y += a * (rng.next() * 2 - 1 - y);
      const early = t < 0.06 && rng.next() < 0.004 ? (rng.next() * 2 - 1) * 3 : 0; // sparse early taps: a hard room
      d[i] = (y + early) * Math.exp(-6.91 * t / rt60) * Math.min(1, t / 0.003) * Math.min(1, (seconds - t) / 0.06);
    }
  }
  return buf;
}

function curve(fn: (x: number) => number, n = 2049): Float32Array {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = fn((i / (n - 1)) * 2 - 1);
  return c;
}
/** Linear up to 0.7, then a smooth knee that never exceeds 0.93. Input domain -2..2 (a 0.5 gain sits in front). */
const SOFT_CLIP = curve((x) => { const v = x * 2, a = Math.abs(v); return Math.sign(v) * (a <= 0.7 ? a : 0.7 + 0.23 * Math.tanh((a - 0.7) / 0.23)); }, 8193);
const DRIVE = curve((x) => Math.tanh(x * 2.5) / Math.tanh(2.5));
const HARD = curve((x) => Math.tanh(x * 7) / Math.tanh(7));

/** A plate's struck modes: [frequency ratio, level, decay share]. Inharmonic, so it reads as metal, not a note. */
const PLATE: readonly [number, number, number][] = [[1, 1, 1], [1.47, 0.7, 0.8], [2.09, 0.55, 0.6], [2.56, 0.42, 0.5], [3.17, 0.3, 0.38], [3.89, 0.2, 0.3], [4.62, 0.13, 0.22]];
/** The lock's ring: a fundamental with a near octave and fifth (it agrees with the chord) plus two metal modes. */
const LOCK_RING: readonly [number, number, number][] = [[1, 1, 1], [2.004, 0.55, 0.75], [2.76, 0.35, 0.45], [3.006, 0.4, 0.55], [4.07, 0.22, 0.3], [5.43, 0.12, 0.2]];
/** A big clock bell: hum, prime, minor third, fifth, octave and up, with slow beating pairs. */
const BELL: readonly [number, number, number][] = [[0.5, 0.7, 1], [1, 1, 0.85], [1.19, 0.6, 0.7], [1.5, 0.45, 0.6], [2, 0.5, 0.5], [2.51, 0.3, 0.35], [2.98, 0.25, 0.3], [4.07, 0.15, 0.2]];

interface Out { node: AudioNode }

export class Synth {
  readonly ctx: Ctx;
  /** Master volume / mute (after the limiter). */
  readonly volume: GainNode;
  private readonly live: boolean;
  private readonly rng: Rng;
  private readonly white: AudioBuffer;
  private readonly pink: AudioBuffer;
  private readonly mix: GainNode;
  private readonly rev: GainNode;
  /** Reverb return (ducked with everything else in the suck-out before the stab). */
  private readonly revRet: GainNode;
  private readonly sfx: GainNode;
  /** Hero hits (lock, dock notes, stab, powerOn): not ducked; they duck the sfx bus so they punch through the clatter. */
  private readonly hero: GainNode;
  /** Mood trim on the sfx bus (after the ducker), and an un-ducked bus for the visor ignition. */
  private readonly sfxTrim: GainNode;
  private readonly solo: GainNode;
  private readonly bedBus: GainNode;
  private titanBed!: { gain: GainNode; whine: GainNode; whineF: AudioParam };
  private titanAuto = true;
  private shots = 0;
  private steps = 0;
  private lastBell = -1e9;
  private readonly bedGains: { harbour: GainNode; engine: GainNode; engF: AudioParam[]; engLp: AudioParam; engNoise: GainNode };
  private bed: Required<Pick<BedParams, 'harbour' | 'engine' | 'speed' | 'mood' | 'titan'>> = { harbour: 0, engine: 0, speed: 0, mood: 0, titan: 0 };

  /** Every node of the cue being built, and when its last source stops. */
  private batch: AudioNode[] = [];
  private batchEnd = 0;
  /** Live: voices waiting to be unhooked. Offline: everything, held to the end. */
  private pending: { at: number; nodes: AudioNode[] }[] = [];
  private readonly held: AudioNode[] = [];

  constructor(ctx: Ctx, o: SynthOptions = {}) {
    this.ctx = ctx;
    this.live = typeof OfflineAudioContext === 'undefined' || !(ctx instanceof OfflineAudioContext);
    const root = new Rng(o.seed ?? 'snap-titans-audio');
    const bufRng = root.fork('buffers');
    this.rng = root.fork('voices');
    this.white = makeNoise(ctx, bufRng, 2.5, false);
    this.pink = makeNoise(ctx, bufRng, 3.0, true);

    // ---- master
    this.mix = this.gainHeld(1);
    this.volume = this.gainHeld(1);
    const hp = this.hold(ctx.createBiquadFilter()); hp.type = 'highpass'; hp.frequency.value = 25; hp.Q.value = 0.707;
    if (o.raw) {
      this.mix.connect(hp).connect(this.volume).connect(ctx.destination);
    } else {
      const comp = this.hold(ctx.createDynamicsCompressor());
      comp.threshold.value = -12; comp.knee.value = 10; comp.ratio.value = 2; comp.attack.value = 0.012; comp.release.value = 0.22;
      const lim = this.hold(ctx.createDynamicsCompressor());
      lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.09;
      const clip = this.hold(ctx.createWaveShaper()); clip.curve = SOFT_CLIP as Float32Array<ArrayBuffer>;
      this.mix.connect(hp).connect(comp).connect(this.gainHeld(COMP_TRIM)).connect(lim).connect(this.gainHeld(LIM_TRIM * 0.5))
        .connect(clip).connect(this.volume).connect(ctx.destination);
    }
    // ---- reverb send
    this.rev = this.gainHeld(1);
    const pre = this.hold(ctx.createDelay(0.1)); pre.delayTime.value = 0.015;
    const conv = this.hold(ctx.createConvolver()); conv.buffer = makeImpulse(ctx, bufRng, 1.8, 1.5);
    const revLp = this.hold(ctx.createBiquadFilter()); revLp.type = 'lowpass'; revLp.frequency.value = 6000;
    this.revRet = this.gainHeld(1);
    this.rev.connect(pre).connect(conv).connect(revLp).connect(this.gainHeld(L.reverb)).connect(this.revRet).connect(this.mix);
    // ---- buses
    this.sfxTrim = this.gainHeld(1); this.sfxTrim.connect(this.mix);
    this.sfx = this.gainHeld(1); this.sfx.connect(this.sfxTrim);
    this.hero = this.gainHeld(1); this.hero.connect(this.mix);
    this.solo = this.gainHeld(1); this.solo.connect(this.mix);
    this.bedBus = this.gainHeld(1); this.bedBus.connect(this.mix);
    this.bedGains = this.buildBeds();
  }

  // ------------------------------------------------------------------------------------------ node helpers
  private hold<T extends AudioNode>(n: T): T { this.held.push(n); return n; }
  private keep<T extends AudioNode>(n: T): T { this.batch.push(n); return n; }
  private gainHeld(v: number): GainNode { const g = this.hold(this.ctx.createGain()); g.gain.value = v; return g; }
  private gn(v = 0): GainNode { const g = this.keep(this.ctx.createGain()); g.gain.value = v; return g; }
  private hz(f: number): number { return clamp(f, 10, this.ctx.sampleRate * 0.45); }
  private bq(type: BiquadFilterType, f: number, q = 0.707): BiquadFilterNode {
    const b = this.keep(this.ctx.createBiquadFilter()); b.type = type; b.frequency.value = this.hz(f); b.Q.value = q; return b;
  }
  private shape(c: Float32Array): WaveShaperNode { const w = this.keep(this.ctx.createWaveShaper()); w.curve = c as Float32Array<ArrayBuffer>; return w; }
  private ended(stop: number): void { if (stop > this.batchEnd) this.batchEnd = stop; }
  private osc(type: OscillatorType, f: number, t: number, stop: number): OscillatorNode {
    const o = this.keep(this.ctx.createOscillator()); o.type = type; o.frequency.value = this.hz(f);
    o.start(t); o.stop(stop); this.ended(stop); return o;
  }
  private noise(t: number, stop: number, pink = false, rate = 1): AudioBufferSourceNode {
    const s = this.keep(this.ctx.createBufferSource()); const b = pink ? this.pink : this.white;
    s.buffer = b; s.loop = true; s.playbackRate.value = rate;
    s.start(t, this.rng.next() * (b.duration - 0.1)); s.stop(stop); this.ended(stop); return s;
  }
  /** Output stage of one sound: level -> pan -> sfx bus, plus a reverb send. Forced stereo so mixed mono/stereo sources never step. */
  private voice(level: number, pan = 0, send = 0.12, hero: boolean | GainNode = false): GainNode {
    const g = this.gn(level); g.channelCount = 2; g.channelCountMode = 'explicit'; g.channelInterpretation = 'speakers';
    const p = this.keep(this.ctx.createStereoPanner()); p.pan.value = clamp(pan, -1, 1);
    g.connect(p).connect(hero === true ? this.hero : hero || this.sfx);
    if (send > 0) p.connect(this.gn(send)).connect(this.rev);
    return g;
  }
  /** Pull the sfx bus down by `depth` (0..1) at t, recover after `hold` over about `release` seconds. */
  private duck(t: number, depth: number, hold: number, release: number, bus: GainNode = this.sfx): void {
    const p = bus.gain;
    p.setTargetAtTime(1 - depth, t, 0.004);
    p.setTargetAtTime(1, t + hold, release / 3);
  }
  /** Exponential frequency glide f0 -> f1 over [t, t + d] on a param. */
  private glide(p: AudioParam, t: number, f0: number, f1: number, d: number): void {
    p.setValueAtTime(this.hz(f0), t); p.exponentialRampToValueAtTime(this.hz(f1), t + Math.max(0.005, d));
  }
  /** Sine LFO added onto a param, for [t, stop]. */
  private lfo(target: AudioParam, f: number, depth: number, t: number, stop: number, type: OscillatorType = 'sine'): OscillatorNode {
    const o = this.osc(type, f, t, stop); o.connect(this.gn(depth)).connect(target); return o;
  }

  // ------------------------------------------------------------------------------------------ building blocks
  /** Pitched drop: sine (plus a triangle an octave up so small speakers hear it) gliding f0 -> f1. */
  private thud(out: AudioNode, t: number, f0: number, f1: number, drop: number, decay: number, level: number, harm = 0.35): void {
    const stop = t + decay + 0.01;
    const g = this.gn(0); perc(g.gain, t, 0.002, level, decay); g.connect(out);
    const s = this.osc('sine', f0, t, stop); this.glide(s.frequency, t, f0, f1, drop); s.connect(g);
    if (harm > 0) {
      const h = this.osc('triangle', f0 * 2, t, stop); this.glide(h.frequency, t, f0 * 2, f1 * 2, drop);
      const hg = this.gn(0); perc(hg.gain, t, 0.002, harm, decay * 0.5); h.connect(hg).connect(g);
    }
  }
  /** Filtered noise burst. f1 sweeps the filter over the decay. */
  private burst(out: AudioNode, t: number, decay: number, type: BiquadFilterType, f: number, q: number, level: number,
    o: { f1?: number; attack?: number; pink?: boolean; rate?: number; drive?: boolean } = {}): void {
    const a = o.attack ?? 0.001, stop = t + a + decay + 0.01;
    const s = this.noise(t, stop, o.pink, o.rate ?? 1);
    const fl = this.bq(type, f, q);
    if (o.f1) this.glide(fl.frequency, t, f, o.f1, a + decay);
    const g = this.gn(0); perc(g.gain, t, a, level, decay);
    if (o.drive) s.connect(fl).connect(this.shape(DRIVE)).connect(g).connect(out);
    else s.connect(fl).connect(g).connect(out);
  }
  /** Struck metal: a sum of decaying sine modes. */
  private modal(out: AudioNode, t: number, f: number, modes: readonly [number, number, number][], decay: number, level: number, detune = 0): void {
    const g = this.gn(level); g.connect(out);
    for (const [r, lv, ds] of modes) {
      const fr = f * r * (1 + detune * (this.rng.next() - 0.5));
      if (fr > 9000 || fr > this.ctx.sampleRate * 0.4) continue;
      const d = Math.max(0.03, decay * ds), stop = t + d + 0.01;
      const o = this.osc('sine', fr, t, stop);
      const pg = this.gn(0); perc(pg.gain, t, 0.0015, lv, d); o.connect(pg).connect(g);
    }
  }
  /** A tight mechanical click: a short band of noise, a tiny ping and a little body. */
  private click(out: AudioNode, t: number, f: number, level: number, body = 0.4): void {
    this.burst(out, t, 0.018, 'bandpass', f, 2.5, level);
    const p = this.osc('sine', f * 0.55, t, t + 0.04); const pg = this.gn(0); perc(pg.gain, t, 0.001, level * 0.35, 0.03); p.connect(pg).connect(out);
    if (body > 0) this.thud(out, t, 260, 150, 0.02, 0.05, level * body, 0);
  }
  /** Brass-like note: detuned saws through a low-pass that blares open and settles. Returns nothing; scheduled to stop at t + dur. */
  private brass(out: AudioNode, t: number, f: number, dur: number, level: number, o: { bright?: number; voices?: number; cents?: number; attack?: number; hold?: number } = {}): void {
    const n = o.voices ?? 3, cents = o.cents ?? 8, bright = o.bright ?? 1, a = o.attack ?? 0.02, stop = t + dur + 0.02;
    const lp = this.bq('lowpass', f * 2, 0.8);
    const top = Math.min(5200, Math.max(f * 14, 1700) * bright), rest = Math.min(3000, Math.max(f * 5, 750) * bright);
    env(lp.frequency, t, this.hz(f * 1.5), [[a + 0.05, this.hz(top), 1], [0.6, this.hz(rest), 1], [dur, this.hz(Math.max(f * 1.6, rest * 0.5)), 1]]);
    const g = this.gn(0);
    const hold = o.hold ?? 0.55;
    env(g.gain, t, 0, [[a, level], [0.45, level * hold], [Math.max(0.5, dur * 0.4), level * hold * 0.55], [dur, 0]]);
    lp.connect(g).connect(out);
    for (let i = 0; i < n; i++) {
      const s = this.osc('sawtooth', f, t, stop);
      s.detune.setValueAtTime((n === 1 ? 0 : (i / (n - 1) - 0.5) * 2 * cents) - 25, t);
      s.detune.linearRampToValueAtTime(n === 1 ? 0 : (i / (n - 1) - 0.5) * 2 * cents, t + 0.06); // a little brass scoop
      s.connect(lp);
    }
  }
  /** Motor whir with spin-up and spin-down: saw + square through a band and a gear whine on top, slightly growled. */
  private whir(out: AudioNode, t: number, d: number, f: number, level: number): void {
    const up = Math.min(0.12, d * 0.3), down = Math.min(0.14, d * 0.3), stop = t + d + 0.01;
    const freqs = (p: AudioParam, m: number): void => {
      p.setValueAtTime(this.hz(f * m * 0.35), t);
      p.exponentialRampToValueAtTime(this.hz(f * m), t + up);
      p.linearRampToValueAtTime(this.hz(f * m * 1.07), t + d - down);
      p.exponentialRampToValueAtTime(this.hz(f * m * 0.45), t + d);
    };
    const g = this.gn(0); env(g.gain, t, 0, [[0.025, level], [d - down, level * 0.85], [d, 0]]);
    const grit = this.shape(DRIVE); grit.connect(g).connect(out);
    const saw = this.osc('sawtooth', f, t, stop); freqs(saw.frequency, 1);
    const bp = this.bq('bandpass', f * 4, 1.6); freqs(bp.frequency, 4); saw.connect(bp).connect(this.gn(0.9)).connect(grit);
    const sq = this.osc('square', f * 2, t, stop); freqs(sq.frequency, 2);
    const lp = this.bq('lowpass', 1800, 0.7); sq.connect(lp).connect(this.gn(0.22)).connect(grit);
    const wh = this.osc('sine', f * 7.1, t, stop); freqs(wh.frequency, 7.1); wh.connect(this.gn(0.12)).connect(g);
    const wob = this.osc('sine', 11, t, stop); const wg = this.gn(14); wob.connect(wg);
    wg.connect(saw.detune); wg.connect(sq.detune); wg.connect(wh.detune);
  }

  // ------------------------------------------------------------------------------------------ public API
  /** Play a cue at context time t (opts.delay is added). Unknown names are ignored. */
  play(cue: SfxCue, opts: SfxOpts = {}, t = this.ctx.currentTime): void {
    const at = Math.max(this.ctx.currentTime, t + Math.max(0, fin(opts.delay, 0)));
    this.batch = []; this.batchEnd = at;
    try { this.dispatch(cue, opts, at); } finally {
      if (this.live) this.pending.push({ at: this.batchEnd + 1.6, nodes: this.batch });
      else for (const n of this.batch) this.held.push(n);
      this.batch = [];
    }
  }

  /** Live only: unhook voices that finished before `now`. */
  sweep(now: number): void {
    if (!this.pending.length) return;
    const keepList: { at: number; nodes: AudioNode[] }[] = [];
    for (const p of this.pending) {
      if (p.at < now) for (const n of p.nodes) { try { n.disconnect(); } catch { /* already gone */ } }
      else keepList.push(p);
    }
    this.pending = keepList;
  }

  /** Beds: glide to new parameters (no clicks). */
  setBed(p: BedParams, t = this.ctx.currentTime): void {
    const b = this.bed;
    b.harbour = clamp(fin(p.harbour, b.harbour), 0, 1); b.engine = clamp(fin(p.engine, b.engine), 0, 1);
    const moodWas = b.mood;
    b.speed = clamp(fin(p.speed, b.speed), 0, 1); b.mood = clamp(fin(p.mood, b.mood), 0, 1);
    if (typeof p.titan === 'number' && Number.isFinite(p.titan)) { this.titanAuto = false; b.titan = clamp(p.titan, 0, 1); }
    else if (this.titanAuto && moodWas > 0.5 && b.mood < 0.1) b.titan = 1;
    else if (this.titanAuto && b.mood > 0.5) b.titan = 0;
    this.titanBed.gain.gain.setTargetAtTime(L.titanBed * b.titan, t, b.titan > 0 ? 0.5 : 0.15);
    this.sfxTrim.gain.setTargetAtTime(1 - (1 - SEQ_SFX) * b.mood, t, 0.2);
    const dip = 1 - 0.65 * b.mood;
    const G = this.bedGains;
    G.harbour.gain.setTargetAtTime(L.harbour * b.harbour * dip, t, 0.25);
    G.engine.gain.setTargetAtTime(L.engineBed * b.engine * (0.55 + 0.45 * b.speed) * dip, t, 0.12);
    G.engNoise.gain.setTargetAtTime(0.25 + 0.75 * b.speed, t, 0.12);
    const f = 30 + 28 * b.speed;
    G.engF[0].setTargetAtTime(f, t, 0.15); G.engF[1].setTargetAtTime(f * 2.013, t, 0.15); G.engF[2].setTargetAtTime(f, t, 0.15);
    G.engLp.setTargetAtTime(380 + 1700 * b.speed, t, 0.15);
    if (p.night !== undefined || p.siren !== undefined || p.tension !== undefined || p.heat !== undefined || p.beast !== undefined) this.setPlayBed(p, t);
  }

  // ------------------------------------------------------------------------------------------ level 1 beds (play.html)
  private pb: { night: GainNode; siren: GainNode; tension: GainNode; rate: AudioParam; pitch: AudioParam; beast: GainNode } | null = null;
  private pbv = { night: 0, siren: 0, tension: 0, heat: 0, beast: 0 };
  private setPlayBed(p: BedParams, t: number): void {
    if (!this.pb) this.pb = this.buildPlayBeds();
    const v = this.pbv, B = this.pb;
    v.night = clamp(fin(p.night, v.night), 0, 1); v.siren = clamp(fin(p.siren, v.siren), 0, 1);
    v.tension = clamp(fin(p.tension, v.tension), 0, 1); v.heat = clamp(fin(p.heat, v.heat), 0, 1); v.beast = clamp(fin(p.beast, v.beast), 0, 1);
    B.night.gain.setTargetAtTime(0.11 * v.night, t, 0.6);
    B.siren.gain.setTargetAtTime(0.018 * v.siren, t, 1.2);
    B.tension.gain.setTargetAtTime(0.09 * v.tension * (0.7 + 0.3 * v.heat), t, 0.4);
    B.rate.setTargetAtTime(1.1 + 2.2 * v.heat, t, 0.8);
    B.pitch.setTargetAtTime(41.2 * (1 + 0.06 * v.heat), t, 0.8);
    B.beast.gain.setTargetAtTime(0.12 * v.beast, t, 0.5);
  }
  private buildPlayBeds(): NonNullable<Synth['pb']> {
    const c = this.ctx;
    const loop = (pink: boolean, off: number): AudioBufferSourceNode => { const s = this.hold(c.createBufferSource()); s.buffer = pink ? this.pink : this.white; s.loop = true; s.start(0, off); return s; };
    const bqH = (type: BiquadFilterType, f: number, q = 0.707): BiquadFilterNode => { const b = this.hold(c.createBiquadFilter()); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const oscH = (type: OscillatorType, f: number): OscillatorNode => { const o = this.hold(c.createOscillator()); o.type = type; o.frequency.value = f; o.start(0); return o; };
    // night wind: two bands of pink noise whose centres and levels drift (gusts), a thin whistle over broken walls
    const night = this.gainHeld(0); night.connect(this.bedBus); night.connect(this.gainHeld(0.25)).connect(this.rev);
    const w1 = bqH('bandpass', 380, 0.9), w1g = this.gainHeld(0.7); loop(true, 0.9).connect(w1).connect(w1g).connect(night);
    oscH('sine', 0.083).connect(this.gainHeld(160)).connect(w1.frequency); oscH('sine', 0.051).connect(this.gainHeld(0.35)).connect(w1g.gain);
    const w2 = bqH('bandpass', 1500, 4), w2g = this.gainHeld(0.12); loop(true, 1.7).connect(w2).connect(w2g).connect(night);
    oscH('sine', 0.061).connect(this.gainHeld(500)).connect(w2.frequency); oscH('sine', 0.037).connect(this.gainHeld(0.1)).connect(w2g.gain);
    // far siren: a sine rising and falling every ~9 s, band-limited and mostly reverb (distance)
    const siren = this.gainHeld(0); siren.connect(this.gainHeld(0.35)).connect(this.bedBus); siren.connect(this.gainHeld(1.2)).connect(this.rev);
    const so = oscH('sine', 640); oscH('sine', 0.11).connect(this.gainHeld(150)).connect(so.frequency);
    const so2 = oscH('sine', 643); oscH('sine', 0.11).connect(this.gainHeld(150)).connect(so2.frequency);
    so.connect(bqH('bandpass', 700, 1.5)).connect(siren); so2.connect(this.gainHeld(0.6)).connect(siren);
    // tension pulse: a low heartbeat-like sub (E1) gated by a pulse train whose rate follows the Ember's heat
    const tension = this.gainHeld(0); tension.connect(this.bedBus);
    const sub = oscH('sine', 41.2), sub2 = oscH('triangle', 82.4);
    const gate = this.gainHeld(0); sub.connect(gate); sub2.connect(this.gainHeld(0.25)).connect(gate);
    gate.connect(bqH('lowpass', 220)).connect(tension);
    const pulse = oscH('square', 1.1), pshape = this.hold(c.createWaveShaper()); pshape.curve = curve((x) => Math.max(0, x)) as Float32Array<ArrayBuffer>;
    pulse.connect(pshape).connect(gate.gain);
    // beast: heavy sub drone (D1 and a slow detuned fifth) breathing under CHIMERA
    const beast = this.gainHeld(0); beast.connect(this.bedBus);
    const bl = bqH('lowpass', 160, 0.9), bg = this.gainHeld(0.8); bl.connect(bg).connect(beast);
    oscH('sawtooth', 36.71).connect(this.gainHeld(0.6)).connect(bl); oscH('sine', 55.1).connect(this.gainHeld(0.5)).connect(bl);
    oscH('sine', 0.19).connect(this.gainHeld(0.3)).connect(bg.gain);
    return { night, siren, tension, rate: pulse.frequency, pitch: sub.frequency, beast };
  }

  // ------------------------------------------------------------------------------------------ level 1 cues (pl.*)
  private plCue(cue: string, o: SfxOpts, t: number, G: number, P: number, pan: number): void {
    const s = clamp(fin(o.size, 0.7), 0, 1), d = fin(o.dur, 0), step = clamp(Math.round(fin(o.step, 0)), 0, 4);
    switch (cue) {
      case 'pl.gun': { // Kitsune roof gun: a tight, bright crack with a short tail
        const v = this.voice(0.3 * G, pan, 0.18);
        this.burst(v, t, 0.05, 'highpass', 1800 * P, 0.7, 1.2, { drive: true });
        this.thud(v, t, 180 * P, 70 * P, 0.04, 0.14, 0.9, 0.3);
        this.burst(v, t + 0.01, 0.22, 'bandpass', 700 * P, 0.8, 0.35, { pink: true });
        return;
      }
      case 'pl.chin': { // Phoenix chin gun: three fast small cracks
        const v = this.voice(0.2 * G, pan, 0.12);
        for (let i = 0; i < 3; i++) { this.burst(v, t + i * 0.055, 0.035, 'highpass', 2400 * P, 0.7, 1.0, { drive: true }); this.thud(v, t + i * 0.055, 260 * P, 120 * P, 0.03, 0.06, 0.5, 0); }
        return;
      }
      case 'pl.mortar': { // Behemoth stack mortars: a deep cough and a rising hiss as the shell leaves
        const v = this.voice(0.32 * G, pan, 0.25);
        this.thud(v, t, 95 * P, 38 * P, 0.12, 0.45, 1, 0.4);
        this.burst(v, t, 0.18, 'lowpass', 600 * P, 0.8, 1.2, { pink: true, drive: true });
        this.burst(v, t + 0.05, 0.5, 'bandpass', 1800 * P, 3, 0.18, { f1: 3200 * P, attack: 0.1 });
        return;
      }
      case 'pl.cannon': { // Aspidochelone bow cannon: the heaviest gun, a boom with a long low tail
        const v = this.voice(0.36 * G, pan, 0.3);
        this.thud(v, t, 70 * P, 26 * P, 0.25, 0.9, 1, 0.45);
        this.burst(v, t, 0.12, 'highpass', 900 * P, 0.7, 1.4, { drive: true });
        this.burst(v, t, 0.6, 'lowpass', 400 * P, 0.8, 0.9, { pink: true, drive: true });
        this.burst(v, t + 0.05, 1.2, 'lowpass', 160, 0.7, 0.3, { pink: true, attack: 0.05 });
        return;
      }
      case 'pl.grab': this.hydraulic(t, G * 0.9, P * 0.8, pan, 0.35); this.clank(t + 0.3, G, P * 0.8, pan, 0.8); return;
      case 'pl.missile': { // one tail leaving the rack: a hiss sweep and a light thump
        const v = this.voice(0.17 * G, pan, 0.25);
        this.burst(v, t, 0.6, 'bandpass', 900 * P, 1.4, 0.9, { f1: 2600 * P, attack: 0.02, pink: true });
        this.thud(v, t, 140 * P, 60 * P, 0.05, 0.12, 0.5, 0);
        return;
      }
      case 'pl.slag': { // a shell on the Ridgeback's slag: rock crunch and grit, no ring
        const v = this.voice(0.24 * G * (0.5 + 0.5 * s), pan, 0.15);
        this.burst(v, t, 0.14 + 0.1 * s, 'bandpass', 650 * P, 0.7, 1.6, { pink: true, drive: true, f1: 300 * P });
        this.thud(v, t, 120 * P, 50 * P, 0.06, 0.2 + 0.2 * s, 0.7, 0.2);
        for (let i = 0; i < 3 + Math.round(4 * s); i++) this.burst(v, t + 0.03 + this.rng.next() * 0.25, 0.015, 'bandpass', 1500 + this.rng.next() * 2500, 2, 0.25);
        return;
      }
      case 'pl.metal': this.clank(t, G * (0.6 + 0.4 * s), P * (1.1 - 0.3 * s), pan, s); this.burst(this.voice(0.15 * G, pan, 0.1), t, 0.12, 'bandpass', 1400 * P, 0.8, 1, { drive: true }); return;
      case 'pl.down': this.clank(t, G, P * 0.7, pan, 1); this.servo(t + 0.05, G * 1.2, P * 0.5, pan, 0.9); this.steam(t + 0.2, G * 0.6, P * 0.8, pan, 1.2); return;
      case 'pl.tremor': { // underground rumble: sub thud and a low grinding wash
        const v = this.voice(0.3 * G * (0.3 + 0.7 * s), pan, 0.1);
        this.thud(v, t, 48 * P, 30 * P, 0.2, 0.6, 1, 0.2);
        this.burst(v, t, 0.6, 'lowpass', 180 * P, 0.9, 0.8, { pink: true, attack: 0.08, drive: true });
        return;
      }
      case 'pl.breach': // the Ridgeback bursts up: the big slam, a long rock tail, the voice
        this.impact(t, G * 1.1, P * 0.75, pan, 1);
        this.plCue('pl.tremor', { size: 1 }, t + 0.05, G * 1.4, P * 0.8, pan);
        this.rockVoice(t + 0.25, G * 0.8, P, pan, 1.8, 1);
        return;
      case 'pl.slam': this.impact(t, G * (0.8 + 0.3 * s), P * 0.85, pan, s); this.modal(this.voice(0.12 * G, pan, 0.3), t, 70 * P, PLATE, 0.8, 0.6, 0.05); return;
      case 'pl.voice': this.rockVoice(t, G, P, pan, d || 1.4, s); return;
      case 'pl.core': { // core open: a hot, unstable hum
        const dd = clamp(d || 2, 0.4, 6), stop = t + dd + 0.05;
        const v = this.voice(0.14 * G, pan, 0.3);
        const g = this.gn(0); env(g.gain, t, 0, [[0.3, 1], [dd * 0.8, 0.8], [dd, 0]]); g.connect(v);
        const bp = this.bq('bandpass', 220 * P, 2); bp.connect(g);
        const a = this.osc('sawtooth', 55 * P, t, stop), b = this.osc('sawtooth', 55.6 * P, t, stop), c2 = this.osc('sine', 110 * P, t, stop);
        a.connect(bp); b.connect(bp); c2.connect(this.gn(0.5)).connect(g);
        this.lfo(g.gain, 6.5, 0.25, t, stop);
        return;
      }
      case 'pl.dig': { // blade in rubble: scrape and tumbling stones
        const v = this.voice(0.2 * G, pan, 0.12);
        this.burst(v, t, 0.35, 'bandpass', 420 * P, 1.1, 1.2, { pink: true, drive: true, attack: 0.04 });
        for (let i = 0; i < 4; i++) this.thud(v, t + 0.05 + this.rng.next() * 0.3, 160 + this.rng.next() * 120, 70, 0.03, 0.08, 0.4, 0);
        return;
      }
      case 'pl.key': { // a consent key turns: a ratchet and a rising tone per key
        this.ratchet(t, G * 0.8, P * 1.2, pan, 0.18, 0.5);
        const v = this.voice(0.08 * G, pan, 0.3), f = midi(DOCK_NOTES[step] + 24) * P;
        const o2 = this.osc('triangle', f, t + 0.12, t + 0.6); const g = this.gn(0); perc(g.gain, t + 0.12, 0.005, 1, 0.45); o2.connect(g).connect(v);
        return;
      }
      case 'pl.launch': this.servo(t, G * 0.7, P * 1.3, pan, 0.25); this.burst(this.voice(0.12 * G, pan, 0.15), t, 0.3, 'bandpass', 1200 * P, 1, 0.8, { f1: 400 * P, pink: true }); return;
      case 'pl.step': { // CHIMERA footfall: heavier than a Titan step, with plate rattle
        const v = this.voice(0.42 * G * (0.6 + 0.4 * s), pan, 0.15);
        this.thud(v, t, 70 * P, 28 * P, 0.18, 0.5 + 0.3 * s, 0.6, 0.45);
        this.burst(v, t, 0.25, 'bandpass', 700 * P, 0.5, 1.4, { pink: true, drive: true });
        this.modal(v, t + 0.02, 180 * P, PLATE, 0.35, 0.2, 0.03);
        for (let i = 0; i < 3; i++) this.click(v, t + 0.1 + this.rng.next() * 0.3, 1300 + this.rng.next() * 1500, 0.2, 0);
        return;
      }
      case 'pl.charge': this.engine(t, G * 1.2, P * 0.7, pan, 1.6); this.whoosh(t + 0.2, G, P * 0.6, pan, 1.2); return;
      case 'pl.bite': this.clank(t, G * 1.2, P * 0.6, pan, 1); this.plCue('pl.slag', { size: 1 }, t, G * 1.2, P * 0.8, pan); return;
      case 'pl.pulse': this.dockNote(t, G * 1.1, P, pan, step, 2.4); this.spark(t, G * 0.7, P * 1.2, pan, 0.3); return;
      case 'pl.crack': this.strike(t, G, P * 0.85, pan); this.impact(t + 0.02, G, P * 0.8, pan, 1); return;
      case 'pl.death': { // the Ridgeback crumbles: a long falling rumble and a rain of stones
        this.rockVoice(t, G, P * 0.8, pan, 2.6, 1);
        const v = this.voice(0.3 * G, pan, 0.3);
        this.burst(v, t, 3.2, 'lowpass', 300, 0.8, 1, { pink: true, attack: 0.2, drive: true, f1: 90 });
        for (let i = 0; i < 24; i++) this.thud(v, t + 0.2 + Math.pow(this.rng.next(), 0.8) * 3, 120 + this.rng.next() * 200, 50, 0.04, 0.12, 0.35, 0);
        return;
      }
      case 'pl.win': this.stab(t, G * 0.9, P, pan); return;
      case 'pl.lose': { // a low, falling minor brass phrase
        const v = this.voice(0.16 * G, pan, 0.4);
        const n = [50, 48, 45, 41];
        for (let i = 0; i < 4; i++) this.brass(v, t + i * 0.32, midi(n[i]) * P, i === 3 ? 2.2 : 0.4, 0.8, { bright: 0.6 });
        return;
      }
      case 'pl.buzz': { const v = this.voice(0.06 * G, pan, 0); const o2 = this.osc('square', 110 * P, t, t + 0.18); const g = this.gn(0); perc(g.gain, t, 0.003, 1, 0.16); o2.connect(this.bq('lowpass', 900)).connect(g).connect(v); return; }
      case 'pl.drones': this.servo(t, G * 0.6, P * 2.2, pan, 0.8); this.spark(t + 0.3, G * 0.4, P * 1.6, pan, 0.2); return;
      case 'pl.shell': { // shell up / shell guard: hydraulics and a rising cool shimmer
        this.hydraulic(t, G * 0.9, P * 0.8, pan, 0.5);
        const v = this.voice(0.08 * G, pan, 0.5);
        for (const m of [1, 1.5, 2]) { const o2 = this.osc('sine', 520 * m * P, t, t + 1.2); this.glide(o2.frequency, t, 520 * m * P, 780 * m * P, 0.6); const g = this.gn(0); env(g.gain, t, 0, [[0.15, 0.6 / m], [1.2, 0]]); o2.connect(g).connect(v); }
        return;
      }
      case 'pl.hook': this.slide(t, G, P * 1.2, pan, 0.3, false); this.clank(t + 0.32, G, P, pan, 0.7); return;
      default: return;
    }
  }
  /** The Ridgeback's voice: grinding rock and straining metal, low and unpitched, never an animal roar. */
  private rockVoice(t: number, G: number, P: number, pan: number, d: number, s: number): void {
    const dd = clamp(d, 0.4, 5), stop = t + dd + 0.05;
    const v = this.voice(0.3 * G * (0.6 + 0.4 * s), pan, 0.35);
    const g = this.gn(0); env(g.gain, t, 0, [[dd * 0.3, 1], [dd * 0.75, 0.7], [dd, 0]]); g.connect(v);
    const bp = this.bq('bandpass', 260 * P, 3); this.glide(bp.frequency, t, 300 * P, 120 * P, dd);
    const n = this.noise(t, stop, true, 0.5); n.connect(this.shape(DRIVE)).connect(bp).connect(this.gn(2)).connect(g);
    for (const f of [38, 39.3]) { const o2 = this.osc('sawtooth', f * P, t, stop); this.glide(o2.frequency, t, f * P, f * 0.8 * P, dd); o2.connect(this.bq('lowpass', 300)).connect(this.gn(0.4)).connect(g); }
    let tt = t + 0.15;
    for (let i = 0; i < 5 && tt < t + dd; i++) { this.modal(v, tt, (300 + this.rng.next() * 400) * P, [[1, 1, 1], [1.83, 0.5, 0.7], [2.9, 0.3, 0.5]], 0.25, 0.12, 0.05); tt += 0.18 + this.rng.next() * 0.35; }
  }

  /** Drop JS references (offline render finished). */
  release(): void { this.held.length = 0; this.pending.length = 0; }

  private buildBeds(): Synth['bedGains'] {
    const c = this.ctx;
    const loop = (pink: boolean, off: number): AudioBufferSourceNode => {
      const s = this.hold(c.createBufferSource()); s.buffer = pink ? this.pink : this.white; s.loop = true; s.start(0, off); return s;
    };
    const bqH = (type: BiquadFilterType, f: number, q = 0.707): BiquadFilterNode => { const b = this.hold(c.createBiquadFilter()); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const oscH = (type: OscillatorType, f: number): OscillatorNode => { const o = this.hold(c.createOscillator()); o.type = type; o.frequency.value = f; o.start(0); return o; };
    // harbour: a low wash that swells like slow waves, a little surf hiss, a far-off low hum of the town
    const harbour = this.gainHeld(0); harbour.connect(this.bedBus); harbour.connect(this.gainHeld(0.3)).connect(this.rev);
    const wash = loop(true, 0.3), washLp = bqH('lowpass', 520), swell = this.gainHeld(0.55);
    wash.connect(washLp).connect(swell).connect(harbour);
    oscH('sine', 0.13).connect(this.gainHeld(0.3)).connect(swell.gain);
    oscH('sine', 0.071).connect(this.gainHeld(160)).connect(washLp.frequency);
    const surf = loop(false, 1.1), surfBp = bqH('bandpass', 2600, 0.6), surfG = this.gainHeld(0.08);
    surf.connect(surfBp).connect(surfG).connect(harbour);
    oscH('sine', 0.09).connect(this.gainHeld(0.06)).connect(surfG.gain);
    const hum = oscH('triangle', 55), humG = this.gainHeld(0.05); hum.connect(bqH('lowpass', 200)).connect(humG).connect(harbour);
    // engine: two growling saws an octave-ish apart and a sub, chugging, through a low-pass that opens with speed
    const engine = this.gainHeld(0); engine.connect(this.bedBus);
    const engLp = bqH('lowpass', 380, 1.2), grit = this.hold(c.createWaveShaper()); grit.curve = DRIVE as Float32Array<ArrayBuffer>;
    const chug = this.gainHeld(0.7);
    const honkB = bqH('peaking', 520, 1.1); honkB.gain.value = 10;
    grit.connect(engLp).connect(honkB).connect(chug).connect(engine);
    const e1 = oscH('sawtooth', 30), e2 = oscH('sawtooth', 60.4), e3 = oscH('sine', 30);
    e1.connect(this.gainHeld(0.6)).connect(grit); e2.connect(this.gainHeld(0.5)).connect(grit); e3.connect(this.gainHeld(0.25)).connect(engine);
    oscH('square', 13).connect(this.gainHeld(0.25)).connect(chug.gain);
    const engNoise = this.gainHeld(0.25); loop(true, 2.0).connect(bqH('lowpass', 420)).connect(engNoise).connect(engine);
    // titan: a reactor drone on D (D1 + D2, slowly breathing), a servo whine lifted by footfalls, armour creaks
    const titan = this.gainHeld(0); titan.connect(this.bedBus); titan.connect(this.gainHeld(0.2)).connect(this.rev);
    const rLp = bqH('lowpass', 240, 0.9), rG = this.gainHeld(0.8); rLp.connect(rG).connect(titan);
    oscH('sine', 36.71).connect(this.gainHeld(0.9)).connect(rLp); oscH('sawtooth', 73.42).connect(this.gainHeld(0.35)).connect(rLp);
    oscH('sine', 73.6).connect(this.gainHeld(0.3)).connect(rLp);
    oscH('sine', 0.31).connect(this.gainHeld(0.25)).connect(rG.gain);
    const whine = this.gainHeld(0.05), wo = oscH('triangle', 587.3), wbp = bqH('bandpass', 1200, 3);
    wo.connect(wbp).connect(whine).connect(titan); oscH('sine', 5.3).connect(this.gainHeld(9)).connect(wo.detune);
    const crk = this.gainHeld(0), cbp = bqH('bandpass', 380, 7);
    loop(false, 0.7).connect(cbp).connect(crk).connect(titan);
    const gate = this.hold(c.createWaveShaper()); gate.curve = curve((x) => Math.max(0, x - 0.82) * 5.5) as Float32Array<ArrayBuffer>;
    const lfoSum = this.gainHeld(0.5); oscH('sine', 0.37).connect(lfoSum); oscH('sine', 0.23).connect(lfoSum); oscH('sine', 1.9).connect(this.gainHeld(0.4)).connect(lfoSum);
    lfoSum.connect(gate).connect(this.gainHeld(1.4)).connect(crk.gain);
    this.titanBed = { gain: titan, whine, whineF: wo.frequency };
    return { harbour, engine, engF: [e1.frequency, e2.frequency, e3.frequency], engLp: engLp.frequency, engNoise };
  }

  // ------------------------------------------------------------------------------------------ the cues
  private dispatch(cue: SfxCue, o: SfxOpts, t: number): void {
    const G = fin(o.gain, 1), P = clamp(fin(o.pitch, 1), 0.25, 4), pan = clamp(fin(o.pan, 0), -1, 1);
    switch (cue) {
      case 'call': return this.call(t, G, P, pan);
      case 'engine': return this.engine(t, G, P, pan, clamp(fin(o.dur, 1.2), 0.3, 4));
      case 'thruster': return this.thruster(t, G, P, pan, clamp(fin(o.dur, 1.1), 0.2, 5));
      case 'whoosh': return this.whoosh(t, G, P, pan, clamp(fin(o.dur, 0.8), 0.2, 3));
      case 'servo': return this.servo(t, G, P, pan, clamp(fin(o.dur, 0.45), 0.1, 4));
      case 'ratchet': return this.ratchet(t, G, P, pan, clamp(fin(o.dur, 0.34), 0.1, 2), clamp(fin(o.size, 0.8), 0, 1));
      case 'hydraulic': return this.hydraulic(t, G, P, pan, clamp(fin(o.dur, 0.6), 0.15, 3));
      case 'slide': return this.slide(t, G, P, pan, clamp(fin(o.dur, 0.55), 0.15, 3), o.step === 1);
      case 'clank': return this.clank(t, G, P, pan, clamp(fin(o.size, 0.5), 0, 1));
      case 'lock': return this.lock(t, G, P, pan, clamp(fin(o.size, 1), 0, 1));
      case 'spark': return this.spark(t, G, P, pan, clamp(fin(o.dur, 0.35), 0.08, 2));
      case 'steam': return this.steam(t, G, P, pan, clamp(fin(o.dur, 0.9), 0.15, 4));
      case 'impact': return this.impact(t, G, P, pan, clamp(fin(o.size, 0.8), 0, 1));
      case 'dockNote': return this.dockNote(t, G, P, pan, clamp(Math.round(fin(o.step, 0)), 0, 4), o.dur);
      case 'riser': return this.riser(t, G, P, pan, clamp(fin(o.dur, 1.0), 0.2, 6));
      case 'surge': return this.surge(t, G, P, pan, clamp(fin(o.dur, 0.9), 0.2, 4));
      case 'powerOn': return this.powerOn(t, G, P, pan);
      case 'stab': return this.stab(t, G, P, pan);
      case 'footfall': return this.footfall(t, G, P, pan, clamp(fin(o.size, 0.7), 0, 1));
      case 'strike': return this.strike(t, G, P, pan);
      case 'blast.tremor': case 'blast.torrent': case 'blast.gantry': case 'blast.darter': case 'blast.fathom': {
        // every shot a little different: +-4% pitch, +-1.5 dB, two alternating transient layers (shot counter, not the RNG)
        const n = this.shots++, vP = P * (1 + 0.04 * (hash01(n, 1) * 2 - 1)), vG = G * Math.pow(10, (hash01(n, 2) * 2 - 1) * 1.5 / 20);
        this.blastLayer(t, vG, vP, pan, n % 2 === 1);
        if (cue === 'blast.tremor') return this.blastTremor(t, vG, vP, pan);
        if (cue === 'blast.torrent') return this.blastTorrent(t, vG, vP, pan);
        if (cue === 'blast.gantry') return this.blastGantry(t, vG, vP, pan);
        if (cue === 'blast.darter') return this.blastDarter(t, vG, vP, pan);
        return this.blastFathom(t, vG, vP, pan);
      }
      case 'hit': return this.hit(t, G, P, pan);
      case 'giant.bell': return this.giantBell(t, G, P, pan);
      case 'giant.groan': return this.giantGroan(t, G, P, pan, clamp(fin(o.dur, 1.6), 0.4, 5));
      case 'ui.tick': return this.uiTick(t, G, P, pan);
      case 'ui.select': return this.uiSelect(t, G, P, pan);
      case 'ui.ready': return this.uiReady(t, G, P, pan);
      case 'ui.perfect': return this.uiPerfect(t, G, P, pan);
      case 'scatter':
        if (this.titanAuto && this.bed.titan > 0) { this.bed.titan = 0; this.titanBed.gain.gain.setTargetAtTime(0, t, 0.15); }
        return this.scatter(t, G, P, pan);
      default: if (cue.startsWith('pl.')) this.plCue(cue, o, t, G, P, pan); return;
    }
  }

  /** SNAP pressed: a brassy D-A-D rising call over a rising energy sweep. */
  private call(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.call * G, pan, 0.35);
    const notes = [50, 57, 62], times = [0, 0.09, 0.18];
    for (let i = 0; i < 3; i++) this.brass(v, t + times[i], midi(notes[i]) * P, i === 2 ? 0.9 : 0.2, i === 2 ? 0.9 : 0.6, { bright: 1.2, hold: 0.7 });
    this.brass(v, t + 0.18, midi(66) * P, 0.85, 0.45, { bright: 1.1, voices: 2 });
    // energy ring pulse: a sine sweeping up with a shimmer of noise
    const s = this.osc('sine', 220 * P, t, t + 0.45); this.glide(s.frequency, t, 220 * P, 1760 * P, 0.4);
    const sg = this.gn(0); env(sg.gain, t, 0, [[0.05, 0.25], [0.4, 0]]); s.connect(sg).connect(v);
    this.burst(v, t, 0.5, 'bandpass', 1500, 1.2, 0.25, { f1: 6000, attack: 0.08 });
    this.thud(v, t, 110, 55, 0.08, 0.3, 0.5);
  }

  /** Engine surge: a growling diesel chug that revs up and settles. */
  private engine(t: number, G: number, P: number, pan: number, d: number): void {
    const v = this.voice(L.engine * G, pan, 0.08), stop = t + d + 0.02;
    const f0 = 38 * P, rev = d * 0.3;
    const fq = (p: AudioParam, m: number): void => { p.setValueAtTime(f0 * m, t); p.exponentialRampToValueAtTime(f0 * 1.9 * m, t + rev); p.exponentialRampToValueAtTime(f0 * 1.45 * m, t + d); };
    const grit = this.shape(DRIVE), lp = this.bq('lowpass', 400, 1.6), chug = this.gn(0.65), g = this.gn(0);
    env(lp.frequency, t, 400, [[rev, 2400, 1], [d, 900, 1]]);
    const honk = this.bq('peaking', 650 * P, 1.2); honk.gain.value = 9; lp.connect(honk).connect(chug);
    env(g.gain, t, 0, [[0.05, 0.8], [rev, 1], [d * 0.7, 0.7], [d, 0]]);
    grit.connect(lp); chug.connect(g).connect(v);
    const a = this.osc('sawtooth', f0, t, stop); fq(a.frequency, 1); a.connect(this.gn(0.8)).connect(grit);
    const b = this.osc('sawtooth', f0 * 2.01, t, stop); fq(b.frequency, 2.01); b.connect(this.gn(0.7)).connect(grit);
    const am = this.osc('square', f0 / 2, t, stop); fq(am.frequency, 0.5); am.connect(this.gn(0.35)).connect(chug.gain);
    const n = this.noise(t, stop, true); const ng = this.gn(0); env(ng.gain, t, 0, [[rev, 0.6], [d, 0]]);
    n.connect(this.bq('lowpass', 700)).connect(ng).connect(v);
    this.burst(v, t, 0.06, 'bandpass', 900, 1, 0.3); // ignition cough
  }

  /** Jet burst: a pink-noise roar with a low body and a crackling top. */
  private thruster(t: number, G: number, P: number, pan: number, d: number): void {
    const v = this.voice(L.thruster * G, pan, 0.15), stop = t + d + 0.02;
    const g = this.gn(0); env(g.gain, t, 0, [[0.06, 1], [d * 0.6, 0.85], [d, 0]]); g.connect(v);
    const n = this.noise(t, stop, true);
    const lp = this.bq('lowpass', 900 * P, 0.7); env(lp.frequency, t, 800 * P, [[0.1, 3400 * P, 1], [d, 1600 * P, 1]]);
    const hpT = this.bq('highpass', 110, 0.7); n.connect(hpT);
    hpT.connect(lp).connect(g);
    const body = this.bq('bandpass', 450 * P, 0.9); n.connect(body).connect(this.gn(1.2)).connect(g);
    const w = this.noise(t, stop), hp = this.bq('highpass', 3000, 0.7), cr = this.gn(0.25);
    w.connect(hp).connect(cr).connect(g); this.lfo(cr.gain, 37, 0.2, t, stop, 'sawtooth');
    const r = this.osc('sine', 48 * P, t, stop); r.connect(this.gn(0.15)).connect(g);
    this.thud(v, t, 150 * P, 60 * P, 0.06, 0.25, 0.6);
  }

  /** Something big passes the camera: a swelling band of air moving across the stereo field. */
  private whoosh(t: number, G: number, P: number, pan: number, d: number): void {
    const v = this.voice(L.whoosh * G, 0, 0.18), stop = t + d + 0.02;
    const pn = this.keep(this.ctx.createStereoPanner()); pn.connect(v);
    env(pn.pan, t, clamp(pan - 0.75, -1, 1), [[d, clamp(pan + 0.75, -1, 1)]]);
    const g = this.gn(0); env(g.gain, t, 0, [[d * 0.55, 1], [d, 0]]); g.connect(pn);
    const n = this.noise(t, stop), bp = this.bq('bandpass', 250 * P, 1.3);
    env(bp.frequency, t, 250 * P, [[d * 0.55, 1700 * P, 1], [d, 450 * P, 1]]);
    n.connect(bp).connect(g);
    const pnk = this.noise(t, stop, true), lp = this.bq('bandpass', 420 * P, 0.7); pnk.connect(lp).connect(this.gn(0.8)).connect(g);
  }

  /** Motor move: spin-up, whir, spin-down, with a start tick and a stop clunk. */
  private servo(t: number, G: number, P: number, pan: number, d: number): void {
    const v = this.voice(L.servo * G, pan, 0.1);
    this.whir(v, t, d, 92 * P, 1);
    this.click(v, t, 2200 * P, 0.5, 0.2);
    this.thud(v, t + d - 0.015, 150 * P, 85 * P, 0.03, 0.12, 0.7);
    this.burst(v, t + d - 0.015, 0.05, 'bandpass', 1300 * P, 1.5, 0.6);
  }

  /** A tight run of heavy clicks, finished by a firmer seat. */
  private ratchet(t: number, G: number, P: number, pan: number, d: number, size: number): void {
    const v = this.voice(L.ratchet * G, pan, 0.1);
    const n = clamp(Math.round(d / 0.04), 4, 16);
    let ti = t;
    for (let i = 0; i < n; i++) {
      const jit = 1 + (this.rng.next() - 0.5) * 0.12;
      this.click(v, ti, 2500 * P * jit * (1 + 0.02 * i), 0.7 + 0.3 * this.rng.next(), 0.5 + 0.4 * size);
      this.thud(v, ti, 130 * P, 95 * P, 0.02, 0.07, 0.5 * size, 0); // each tooth lands with weight
      ti += (d / n) * (1.15 - 0.3 * (i / n));
    }
    this.click(v, ti, 1800 * P, 1.1, 1);
    this.thud(v, ti, 120 * P, 60 * P, 0.05, 0.16, 0.8 * size, 0.3);
    this.modal(v, ti, 760 * P, PLATE, 0.18, 0.3);
  }

  /** Piston: valve tick, pressurised hiss with a pump whine, then a thump when it bottoms out. */
  private hydraulic(t: number, G: number, P: number, pan: number, d: number): void {
    const v = this.voice(L.hydraulic * G, pan, 0.12), stop = t + d + 0.02;
    this.click(v, t, 3200 * P, 0.5, 0);
    const g = this.gn(0); env(g.gain, t, 0, [[0.02, 1], [d * 0.6, 0.6], [d, 0]]); g.connect(v);
    const n = this.noise(t, stop), bp = this.bq('bandpass', 3800 * P, 1.1); this.glide(bp.frequency, t, 3800 * P, 1400 * P, d);
    n.connect(bp).connect(this.gn(1.1)).connect(g);
    const p = this.noise(t, stop, true), lp = this.bq('bandpass', 500 * P, 0.8); p.connect(lp).connect(this.gn(0.8)).connect(g);
    const wh = this.osc('triangle', 150 * P, t, stop); this.glide(wh.frequency, t, 150 * P, 260 * P, d); wh.connect(this.gn(0.16)).connect(g);
    const end = t + d - 0.04;
    this.thud(v, end, 115 * P, 52 * P, 0.07, 0.25, 0.6, 0.6);
    this.burst(v, end, 0.05, 'bandpass', 650 * P, 1.4, 0.8);
    this.modal(v, end, 310 * P, PLATE, 0.25, 0.25);
  }

  /** Telescoping metal: a resonant scrape that rises (extend) or falls (retract, step 1), ending in a clack. */
  private slide(t: number, G: number, P: number, pan: number, d: number, retract: boolean): void {
    const v = this.voice(L.slide * G, pan, 0.14), stop = t + d + 0.02;
    const a = retract ? 1.3 : 0.75, b = retract ? 0.75 : 1.3, end = t + d - 0.05;
    const g = this.gn(0); env(g.gain, t, 0, [[0.05, 1], [d - 0.07, 0.9], [d - 0.04, 0]]); g.connect(v);
    const n = this.noise(t, stop);
    for (const [f, lv] of [[900, 1.4], [1750, 1.1], [3100, 0.7]] as const) {
      const bp = this.bq('bandpass', f * a * P, 9); this.glide(bp.frequency, t, f * a * P, f * b * P, d);
      n.connect(bp).connect(this.gn(lv)).connect(g);
    }
    const grit = this.gn(1.6); g.disconnect(); g.connect(grit).connect(v); this.lfo(grit.gain, 29, 0.85, t, stop, 'sawtooth');
    // the low grind of a heavy section moving in its sleeve
    const gr = this.osc('sawtooth', 62 * a * P, t, stop); this.glide(gr.frequency, t, 62 * a * P, 62 * b * P, d);
    const grBp = this.bq('bandpass', 250 * P, 2.5); gr.connect(this.shape(DRIVE)).connect(grBp).connect(this.gn(0.9)).connect(g);
    const sq = this.osc('sawtooth', 380 * a * P, t, stop); this.glide(sq.frequency, t, 380 * a * P, 380 * b * P, d);
    const sbp = this.bq('bandpass', 1300 * P, 5); sq.connect(sbp).connect(this.gn(0.12)).connect(g);
    this.lfo(sq.detune, 7, 18, t, stop);
    const r = this.noise(t, stop, true); r.connect(this.bq('lowpass', 260)).connect(this.gn(0.6)).connect(g);
    this.click(v, end, 1900 * P, 0.6, 0.9);
    this.modal(v, end, 620 * P * (retract ? 0.85 : 1), PLATE, 0.22, 0.25);
  }

  /** Metal on metal: a struck plate. size 0 = a small bracket, 1 = a hull plate. */
  private clank(t: number, G: number, P: number, pan: number, s: number): void {
    const v = this.voice(L.clank * G * (0.65 + 0.35 * s), pan, 0.16);
    const base = (600 - 430 * s) * P;
    this.burst(v, t, 0.025, 'bandpass', base * 3, 1, 0.9);
    this.modal(v, t, base, PLATE, 0.3 + 0.9 * s, 0.55, 0.01);
    this.thud(v, t, (150 - 10 * s) * P, (64 - 4 * s) * P, 0.05, 0.14 + 0.32 * s, 0.45 + 0.5 * s, 0.3); // even a bracket has some weight
    this.burst(v, t, 0.07, 'lowpass', 1400, 0.7, 0.35 * s, { pink: true });
  }

  /** The signature dock: KA (a sharp latch) then CHUNK (a heavy bolt slam) 85 ms later, ringing in D, over a low thud. */
  private lock(t: number, G: number, P: number, pan: number, s: number): void {
    const v = this.voice(L.lock * G * (0.6 + 0.4 * s), pan, 0.22, true);
    this.duck(t, 0.8 * s, 0.32, 0.4);
    this.duck(t, 0.4 * s, 0.3, 0.5, this.bedBus);
    // KA
    this.burst(v, t, 0.035, 'bandpass', 3000 * P, 1.6, 1.5);
    this.burst(v, t, 0.04, 'bandpass', 900 * P, 1.4, 0.8);
    this.modal(v, t, 1180 * P, PLATE, 0.14, 0.55);
    const z = this.osc('sawtooth', 900 * P, t, t + 0.06); this.glide(z.frequency, t, 900 * P, 260 * P, 0.05);
    const zg = this.gn(0); perc(zg.gain, t, 0.002, 0.45, 0.05); z.connect(this.bq('bandpass', 1500, 1.5)).connect(zg).connect(v);
    // CHUNK
    const c = t + 0.085;
    this.thud(v, c, 125 * P, 42 * P, 0.12, 0.4 + 0.25 * s, 0.7, 0.6);
    this.thud(v, c, 240 * P, 120 * P, 0.04, 0.12, 0.6, 0.4);
    this.burst(v, c, 0.18, 'lowpass', 1500 * P, 0.9, 1.1, { pink: true, drive: true });
    this.burst(v, c, 0.13, 'bandpass', 450 * P, 1.3, 1.3);
    this.burst(v, c, 0.06, 'bandpass', 1100 * P, 1.5, 0.6);
    this.burst(v, c, 0.02, 'bandpass', 1900 * P, 1, 0.8);
    this.modal(v, c, midi(62) * P, LOCK_RING, 0.9 + 0.5 * s, 0.45);
    const sub = this.osc('sine', 46 * P, c, c + 0.7); const sg = this.gn(0); perc(sg.gain, c, 0.004, 0.35 * s + 0.1, 0.6); sub.connect(sg).connect(v);
  }

  /** Electric zap: a crackle of noise spits over a buzzing arc, opened by a falling chirp. */
  private spark(t: number, G: number, P: number, pan: number, d: number): void {
    const v = this.voice(L.spark * G, pan, 0.12), stop = t + d + 0.02;
    const ch = this.osc('sine', 2600 * P, t, t + 0.07); this.glide(ch.frequency, t, 2600 * P, 320 * P, 0.06);
    const cg = this.gn(0); perc(cg.gain, t, 0.001, 0.5, 0.06); ch.connect(cg).connect(v);
    const buzz = this.osc('sawtooth', 120 * P, t, stop), gate = this.gn(0);
    buzz.connect(this.shape(HARD)).connect(this.bq('bandpass', 2400 * P, 1.2)).connect(gate).connect(v);
    let tt = t; gate.gain.setValueAtTime(0, t);
    while (tt < t + d) {
      const on = 0.004 + this.rng.next() * 0.02, off = this.rng.next() * 0.025 * (1 + (tt - t) / d * 2);
      const lv = 0.5 * (1 - (tt - t) / d) + 0.1;
      gate.gain.setValueAtTime(lv, tt); gate.gain.setValueAtTime(0, tt + on);
      this.burst(v, tt, on, 'highpass', 2600, 0.7, lv * 1.4);
      tt += on + off;
    }
  }

  /** Vent burst: a pop and a bright hiss that tails off, with some body in the mids. */
  private steam(t: number, G: number, P: number, pan: number, d: number): void {
    const v = this.voice(L.steam * G, pan, 0.18);
    this.thud(v, t, 220 * P, 95 * P, 0.04, 0.08, 0.5, 0);
    this.burst(v, t, d, 'bandpass', 5200 * P, 0.6, 1.0, { attack: 0.012, f1: 2800 * P });
    this.burst(v, t, d * 0.6, 'bandpass', 1100 * P, 0.7, 0.9, { attack: 0.01 });
  }

  /** Something huge hits the ground: a sub boom, a mid slam for small speakers, a crunch, debris and a rumble tail. */
  private impact(t: number, G: number, P: number, pan: number, s: number): void {
    const v = this.voice(L.impact * G * (0.55 + 0.45 * s), pan, 0.2);
    this.thud(v, t, 72 * P, 30 * P, 0.22, 0.5 + 0.7 * s, 0.6, 0.4);
    this.thud(v, t, 190 * P, 80 * P, 0.06, 0.3, 0.9, 0.4);
    this.burst(v, t, 0.3 + 0.3 * s, 'bandpass', 1200 * P, 0.5, 2.8, { pink: true, f1: 500 * P, drive: true });
    this.burst(v, t, 0.24, 'bandpass', 380 * P, 1.1, 2.2, { drive: true });
    this.burst(v, t, 0.1, 'bandpass', 1000 * P, 0.8, 0.9);
    this.burst(v, t, 1.0 + 1.2 * s, 'lowpass', 160, 0.7, 0.25 * s, { pink: true, attack: 0.03 });
    const n = Math.round(6 + 14 * s);
    for (let i = 0; i < n; i++) {
      const dt = 0.06 + Math.pow(this.rng.next(), 1.6) * (0.4 + 0.8 * s);
      const f = 900 + this.rng.next() * 2600, lv = 0.35 * (1 - dt / 1.4) * (0.4 + 0.6 * this.rng.next());
      const dv = this.voice(L.impact * G * lv, clamp(pan + (this.rng.next() - 0.5) * 1.6, -1, 1), 0.2);
      this.modal(dv, t + dt, f * P, [[1, 1, 1], [2.7, 0.5, 0.6]], 0.05 + this.rng.next() * 0.12, 0.6);
      this.burst(dv, t + dt, 0.012, 'highpass', 2500, 0.7, 0.6);
    }
  }

  /** Dock note k: a brass note struck with a metal ring. It sustains so the five docks build one chord. */
  private dockNote(t: number, G: number, P: number, pan: number, k: number, dur?: number): void {
    const f = midi(DOCK_NOTES[k]) * P, d = clamp(fin(dur, 5.6 - 0.8 * k), 0.4, 10);
    const spread = [0, 0.3, 0.3, 0.18, 0.18][k] * (pan < -0.05 ? -1 : 1); // outward, on the lock's own side
    const v = this.voice(L.dockNote * G, clamp(pan + spread, -1, 1), 0.35, true);
    this.brass(v, t, f, d, 0.75, { bright: k < 2 ? 1.7 : 1, hold: 0.24 }); // strikes full, then settles low under the next docks
    let fr = f * 4; while (fr > 2400) fr /= 2;
    this.modal(v, t, fr, [[1, 1, 1], [2.005, 0.4, 0.6], [3.01, 0.15, 0.4]], 1.3, 0.22);
  }

  /** Power-up rise: a noise sweep and a chord gliding up an octave onto A (the dominant: the stab resolves it to D),
   *  with a quickening tremolo, a reactor sub climbing D1 -> A1 and five reactor thumps that speed up. */
  private riser(t: number, G: number, P: number, pan: number, d: number): void {
    const v = this.voice(L.riser * G, pan, 0.25), stop = t + d + 0.02;
    const g = this.gn(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t + 0.03); g.gain.exponentialRampToValueAtTime(1, t + d * 0.97); g.gain.linearRampToValueAtTime(0, t + d + 0.015);
    const trem = this.gn(0.75); trem.connect(g).connect(v);
    const tl = this.osc('sine', 4, t, stop); this.glide(tl.frequency, t, 4, 22, d); tl.connect(this.gn(0.25)).connect(trem.gain);
    const n = this.noise(t, stop), bp = this.bq('bandpass', 300, 2.4); this.glide(bp.frequency, t, 300, 7000, d); n.connect(bp).connect(this.gn(0.9)).connect(trem);
    const lp = this.bq('lowpass', 400, 1.5); this.glide(lp.frequency, t, 400, 4500, d); lp.connect(trem);
    for (const [m0, m1, lv] of [[45, 57, 0.4], [52, 64, 0.35], [57, 69, 0.25], [61, 73, 0.15]] as const) { // A E A C#
      const s = this.osc('sawtooth', midi(m0) * P, t, stop); this.glide(s.frequency, t, midi(m0) * P, midi(m1) * P, d); s.connect(this.gn(lv)).connect(lp);
    }
    // the reactor: a sub that climbs and swells (not tremoloed), and thumps that come faster and higher
    const sg = this.gn(0); sg.gain.setValueAtTime(0, t); sg.gain.linearRampToValueAtTime(0.25, t + 0.05); sg.gain.linearRampToValueAtTime(1, t + d * 0.97); sg.gain.linearRampToValueAtTime(0, t + d + 0.015);
    sg.connect(v);
    // D1 -> A1: it climbs from the tonic to the dominant under the chord and stays below the D2 dock note
    const sub = this.osc('sine', midi(26) * P, t, stop); this.glide(sub.frequency, t, midi(26) * P, midi(33) * P, d); sub.connect(this.gn(0.6)).connect(sg);
    for (let i = 0; i < 5; i++) {
      const k = i / 4, at = t + d * (0.08 + 0.72 * (1 - Math.pow(1 - k, 1.6)));
      this.thud(v, at, (46 + 8 * k) * P, (33 + 6 * k) * P, 0.07, 0.22, 0.4 + 0.4 * k, 0);
    }
  }

  /** Energy sweeping through the body: a chord swept by a resonant band, panned left to right, with a buzz. */
  private surge(t: number, G: number, P: number, pan: number, d: number): void {
    const v = this.voice(L.surge * G, 0, 0.25), stop = t + d + 0.02;
    const pn = this.keep(this.ctx.createStereoPanner()); env(pn.pan, t, clamp(pan - 0.7, -1, 1), [[d, clamp(pan + 0.7, -1, 1)]]); pn.connect(v);
    const g = this.gn(0); env(g.gain, t, 0, [[d * 0.3, 1], [d * 0.7, 0.7], [d, 0]]); g.connect(pn);
    const bp = this.bq('bandpass', 200 * P, 4); env(bp.frequency, t, 200 * P, [[d * 0.6, 3200 * P, 1], [d, 900 * P, 1]]); bp.connect(this.gn(2.2)).connect(g);
    for (const m of [45, 49, 52, 55]) { const s = this.osc('sawtooth', midi(m) * P, t, stop); s.detune.value = (m % 3) * 6 - 6; s.connect(bp); } // A7: wants to resolve to D
    const b = this.osc('square', 100 * P, t, stop), bg = this.gn(0.12); b.connect(this.bq('highpass', 1500)).connect(bg).connect(g); this.lfo(bg.gain, 28, 0.1, t, stop);
    const n = this.noise(t, stop), nb = this.bq('bandpass', 600, 1.5); env(nb.frequency, t, 600, [[d * 0.6, 5000, 1], [d, 1500, 1]]); n.connect(nb).connect(this.gn(0.35)).connect(g);
  }

  /** Visor ignition: a click, a fast rising chirp, then a bright hum on A and D that shimmers and fades. */
  private powerOn(t: number, G: number, P: number, pan: number): void {
    // the suck-out before the payoff: everything but the visor drops away until the stab (or recovers by itself)
    const g0 = t + 0.03;
    this.duck(g0, 0.4, 0.3, 0.25); this.duck(g0, 0.3, 0.3, 0.25, this.bedBus); this.duck(g0, 0.25, 0.3, 0.25, this.hero);
    this.duck(g0, 0.3, 0.3, 0.25, this.revRet);
    const v = this.voice(L.powerOn * G, pan, 0.3, this.solo);
    this.click(v, t, 2600 * P, 0.7, 0.3);
    const s = this.osc('sine', 180 * P, t, t + 0.12); this.glide(s.frequency, t, 180 * P, 1500 * P, 0.1);
    const sg = this.gn(0); env(sg.gain, t, 0, [[0.01, 0.6], [0.1, 0]]); s.connect(sg).connect(v);
    const z = this.osc('sawtooth', 220 * P, t, t + 0.13), zb = this.bq('bandpass', 400 * P, 8); this.glide(zb.frequency, t, 400 * P, 3200 * P, 0.1);
    const zg = this.gn(0); env(zg.gain, t, 0, [[0.01, 0.5], [0.11, 0]]); z.connect(zb).connect(zg).connect(v);
    this.thud(v, t, 95 * P, 45 * P, 0.06, 0.12, 0.6, 0);
    // the hum waits for the stab (about 0.2 s later) so the ignition is followed by a breath of near silence
    const h = t + 0.2, end = h + 1.8, hg = this.gn(0), lp = this.bq('lowpass', 3200, 0.7);
    perc(hg.gain, h, 0.04, 0.3, 1.75); lp.connect(hg).connect(v);
    const trem = this.gn(0.85); trem.connect(lp); this.lfo(trem.gain, 7, 0.15, h, end);
    for (const [m, ty, lv] of [[69, 'square', 0.18], [74, 'sine', 0.5], [81, 'sine', 0.2], [57, 'triangle', 0.4]] as const) {
      const o = this.osc(ty, midi(m) * P, h, end); o.connect(this.gn(lv)).connect(trem);
    }
  }

  /** The final hero chord: wide detuned brass on D major with a sub boom, a crash and a long tail. */
  private stab(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.stab * G, pan, 0.5, true), d = 4.2;
    for (const bus of [this.hero, this.bedBus, this.revRet]) { bus.gain.cancelScheduledValues(t); bus.gain.setTargetAtTime(1, t, 0.004); }
    this.sfx.gain.cancelScheduledValues(t);
    this.duck(t, 0.6, 0.35, 1.2);
    const n = STAB_NOTES.length;
    for (let i = 0; i < n; i++) {
      const p = clamp(pan + (i % 2 ? 1 : -1) * (0.2 + 0.5 * (i / (n - 1))), -1, 1);
      const nv = this.gn(1); const pp = this.keep(this.ctx.createStereoPanner()); pp.pan.value = p; nv.connect(pp).connect(v);
      // a 3 ms stagger per voice: the saws no longer peak together (lower crest, same weight), like a section hitting it
      this.brass(nv, t + i * 0.003, midi(STAB_NOTES[i]) * P, d, i < 2 ? 0.45 : 0.32, { bright: 1.25, cents: 11, hold: 0.62, attack: 0.015 });
    }
    const sub = this.osc('sine', midi(26) * P, t, t + 1.8); const sg = this.gn(0); perc(sg.gain, t, 0.005, 0.5, 1.7); sub.connect(sg).connect(v);
    this.thud(v, t + 0.012, 95 * P, 36 * P, 0.15, 0.9, 0.6);
    this.burst(v, t, 0.06, 'bandpass', 1300, 0.8, 0.6);
    this.burst(v, t, 2.6, 'highpass', 5500, 0.6, 0.18, { attack: 0.01 });
    // a quiet sustained bloom so the tail stays musical as the brass fades
    const bl = this.gn(0); env(bl.gain, t, 0, [[0.4, 0.12], [d + 0.6, 0]]); bl.connect(v);
    for (const m of [50, 57, 62, 66]) { const o = this.osc('triangle', midi(m) * P, t, t + d + 0.7); o.connect(bl); }
  }

  /** Titan step: a ground thud, an armour rattle and a short hydraulic sigh. */
  private footfall(t: number, G: number, P: number, pan: number, s: number): void {
    const n = this.steps++, side = n % 2 ? 1 : -1;
    P *= 1 + 0.03 * (hash01(n, 7) * 2 - 1); pan = clamp(pan + 0.15 * side, -1, 1);
    // the Titan's servos work harder for a moment with every step
    const wf = this.titanBed.whine.gain, wq = this.titanBed.whineF;
    wf.setTargetAtTime(0.16, t, 0.05); wf.setTargetAtTime(0.05, t + 0.35, 0.35);
    wq.setTargetAtTime(587.3 * (1.12 + 0.03 * side), t, 0.06); wq.setTargetAtTime(587.3, t + 0.3, 0.4);
    const v = this.voice(L.footfall * G * (0.6 + 0.4 * s), pan, 0.15);
    this.thud(v, t, 82 * P, 34 * P, 0.15, 0.35 + 0.3 * s, 0.5, 0.5);
    this.thud(v, t, 210 * P, 95 * P, 0.05, 0.18, 0.6, 0.3);
    this.burst(v, t, 0.22, 'bandpass', 900 * P, 0.5, 1.5, { pink: true, drive: true });
    this.burst(v, t, 0.14, 'bandpass', 420 * P, 1.2, 1.1);
    this.modal(v, t + 0.02, 250 * P, PLATE, 0.3, 0.25, 0.02);
    this.burst(v, t + 0.06, 0.28, 'bandpass', 2200 * P, 1, 0.18, { attack: 0.03 });
    for (let i = 0; i < 4; i++) this.click(v, t + 0.08 + this.rng.next() * 0.3, 1500 + this.rng.next() * 2000, 0.25, 0);
  }

  /** Palm strike: the crack lands on t (the contact frame), with a punch, a metal ring and a short duck of the rest. */
  private strike(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.strike * G, pan, 0.2, true);
    this.duck(t, 0.55, 0.12, 0.3);
    const c = t;
    this.burst(v, c, 0.03, 'highpass', 2500 * P, 0.7, 0.6); // the air snapping shut
    this.burst(v, c, 0.09, 'bandpass', 1800 * P, 0.7, 1.0, { drive: true });
    this.burst(v, c, 0.12, 'bandpass', 500 * P, 1, 0.8);
    this.thud(v, c + 0.006, 135 * P, 50 * P, 0.07, 0.4, 0.9); // low layers a few ms behind the crack: weight without a stacked peak
    this.modal(v, c, 420 * P, PLATE, 0.7, 0.35);
    const sub = this.osc('sine', 50 * P, c + 0.014, c + 0.5); const sg = this.gn(0); perc(sg.gain, c + 0.014, 0.003, 0.25, 0.4); sub.connect(sg).connect(v);
  }

  /** A short transient on top of every blast, alternating between two colours so repeats do not stack identically. */
  private blastLayer(t: number, G: number, P: number, pan: number, alt: boolean): void {
    const v = this.voice(L.blast * G * 0.25, pan, 0.05);
    this.burst(v, t, alt ? 0.02 : 0.03, 'bandpass', (alt ? 3400 : 1700) * P, alt ? 1.6 : 1.1, 0.8);
  }
  /** Tremor: a heavy cannon thump. */
  private blastTremor(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.blast * G * 0.6, pan, 0.15);
    this.thud(v, t, 170 * P, 60 * P, 0.06, 0.22, 0.55, 0.6);
    this.burst(v, t, 0.25, 'lowpass', 1800 * P, 0.8, 1.0, { pink: true, f1: 400, drive: true });
    this.burst(v, t, 0.14, 'bandpass', 320 * P, 1.2, 1.2, { drive: true });
    this.burst(v, t, 0.035, 'bandpass', 2600 * P, 1, 0.7);
    const s = this.osc('sawtooth', 300 * P, t, t + 0.22); this.glide(s.frequency, t, 300 * P, 75 * P, 0.2);
    const sg = this.gn(0); perc(sg.gain, t, 0.003, 0.25, 0.2); s.connect(this.bq('lowpass', 1200)).connect(sg).connect(v);
  }
  /** Torrent: a gurgling jet of water. */
  private blastTorrent(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.blast * G * 1.4, pan, 0.15), d = 0.45, stop = t + d + 0.02;
    const n = this.noise(t, stop), bp = this.bq('bandpass', 1100 * P, 1.2); this.glide(bp.frequency, t, 1400 * P, 800 * P, d);
    const g = this.gn(0); env(g.gain, t, 0, [[0.02, 1], [d, 0]]); const am = this.gn(0.6);
    n.connect(bp).connect(am).connect(g).connect(v); this.lfo(am.gain, 17, 0.45, t, stop);
    this.burst(v, t, 0.3, 'highpass', 4000, 0.7, 0.35, { attack: 0.02 });
    this.thud(v, t, 160 * P, 80 * P, 0.05, 0.15, 0.25);
  }
  /** Gantry: an electric bolt, a falling ring-modulated zap. */
  private blastGantry(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.blast * G * 0.9, pan, 0.15), d = 0.25, stop = t + d + 0.02;
    const s = this.osc('sawtooth', 1600 * P, t, stop); this.glide(s.frequency, t, 1600 * P, 180 * P, d);
    const rm = this.gn(0); this.lfo(rm.gain, 73, 1, t, stop);
    const g = this.gn(0); perc(g.gain, t, 0.002, 0.8, d); s.connect(this.shape(HARD)).connect(rm).connect(g).connect(v);
    this.burst(v, t, 0.12, 'highpass', 3000, 0.7, 0.4);
    this.thud(v, t, 140 * P, 70 * P, 0.04, 0.15, 0.4);
  }
  /** Darter: a quick triplet of laser chirps. */
  private blastDarter(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.blast * G * 1.2, pan, 0.15);
    for (let i = 0; i < 3; i++) {
      const tt = t + i * 0.07, s = this.osc('square', 2600 * P, tt, tt + 0.08); this.glide(s.frequency, tt, 2600 * P, 650 * P, 0.06);
      const g = this.gn(0); perc(g.gain, tt, 0.002, 0.5, 0.07); s.connect(this.bq('lowpass', 4500)).connect(g).connect(v);
      this.click(v, tt, 1800, 0.25, 0.3);
    }
  }
  /** Fathom: a wobbling sonic pulse with a sub. */
  private blastFathom(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.blast * G * 0.65, pan, 0.2), d = 0.4, stop = t + d + 0.02;
    const s = this.osc('sine', 900 * P, t, stop); this.glide(s.frequency, t, 900 * P, 110 * P, d * 0.9);
    this.lfo(s.frequency, 30, 60, t, stop);
    const tri = this.osc('triangle', 450 * P, t, stop); this.glide(tri.frequency, t, 450 * P, 220 * P, d * 0.9);
    const g = this.gn(0); perc(g.gain, t, 0.004, 0.8, d); s.connect(g); tri.connect(this.gn(0.4)).connect(g); g.connect(v);
    const sub = this.osc('sine', 55 * P, t, stop); const sg = this.gn(0); perc(sg.gain, t, 0.005, 0.5, d); sub.connect(sg).connect(v);
    this.burst(v, t, 0.25, 'bandpass', 600, 1.2, 0.3);
  }

  /** A shot lands on the giant: a clang on thick plate with a tick of sparks. */
  private hit(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.hit * G, pan, 0.18);
    this.burst(v, t, 0.02, 'bandpass', 2200 * P, 1, 0.8);
    this.modal(v, t, 330 * P, PLATE, 0.5, 0.5, 0.03);
    this.thud(v, t, 150 * P, 80 * P, 0.04, 0.15, 0.5);
    for (let i = 0; i < 3; i++) this.burst(v, t + 0.03 + this.rng.next() * 0.12, 0.008, 'highpass', 3500, 0.7, 0.3);
  }

  /** The giant rings: a big clock bell with a minor third and slow beating, struck by a hammer. */
  private giantBell(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.bell * G, pan, 0.35);
    this.burst(v, t, 0.04, 'bandpass', 1500 * P, 0.9, 0.6);
    this.thud(v, t, 140 * P, 90 * P, 0.03, 0.15, 0.4);
    const f = midi(55) * P; // G3
    // rapid hammer strikes (the giant's ring can fire many per second): only one full bell per 0.9 s, clinks between,
    // so the 3.6 s tails never stack into a wall
    if (t - this.lastBell < 0.9 && t >= this.lastBell) { this.modal(v, t, f * 2, BELL.slice(1, 4), 0.35, 0.12); return; }
    this.lastBell = t;
    this.modal(v, t, f, BELL, 3.6, 0.45);
    this.modal(v, t, f * 1.003, BELL.slice(1, 5), 3.0, 0.25);
  }

  /** Metal stress groan: two detuned saws through a slowly closing resonance, with creaks. */
  private giantGroan(t: number, G: number, P: number, pan: number, d: number): void {
    const v = this.voice(L.groan * G, pan, 0.25), stop = t + d + 0.02;
    const g = this.gn(0); env(g.gain, t, 0, [[d * 0.25, 1], [d * 0.7, 0.8], [d, 0]]); g.connect(v);
    const bp = this.bq('bandpass', 320 * P, 5); this.glide(bp.frequency, t, 340 * P, 170 * P, d);
    const sh = this.shape(DRIVE); sh.connect(bp).connect(this.gn(2.2)).connect(g);
    for (const det of [0, 1.007]) {
      const s = this.osc('sawtooth', 52 * P * (det || 1), t, stop); this.glide(s.frequency, t, 52 * P * (det || 1), 43 * P * (det || 1), d);
      this.lfo(s.detune, 3, 25, t, stop); s.connect(sh);
    }
    this.burst(v, t, d, 'lowpass', 200, 0.7, 0.4, { pink: true, attack: d * 0.2 });
    let tt = t + 0.1;
    for (let i = 0; i < 6 && tt < t + d; i++) { this.click(v, tt, 1200 + this.rng.next() * 900, 0.3, 0.2); tt += 0.08 + this.rng.next() * 0.25; }
  }

  private uiTick(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.tick * G, pan, 0);
    const s = this.osc('sine', 2200 * P, t, t + 0.04); const g = this.gn(0); perc(g.gain, t, 0.001, 1, 0.035); s.connect(g).connect(v);
    this.burst(v, t, 0.006, 'highpass', 4000, 0.7, 0.5);
  }
  private uiSelect(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.select * G, pan, 0.05);
    const s = this.osc('square', 880 * P, t, t + 0.12); s.frequency.setValueAtTime(880 * P, t); s.frequency.setValueAtTime(1320 * P, t + 0.045);
    const g = this.gn(0); perc(g.gain, t, 0.002, 0.8, 0.11); s.connect(this.bq('lowpass', 3000)).connect(g).connect(v);
  }
  private chime(out: AudioNode, t: number, f: number, level: number, decay: number): void {
    this.modal(out, t, f, [[1, 1, 1], [2.76, 0.25, 0.35], [5.4, 0.08, 0.2]], decay, level);
  }
  private uiReady(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.ready * G, pan, 0.25);
    [74, 78, 81].forEach((m, i) => this.chime(v, t + i * 0.08, midi(m) * P, 0.6, 0.55));
  }
  private uiPerfect(t: number, G: number, P: number, pan: number): void {
    const v = this.voice(L.perfect * G, pan, 0.3);
    this.chime(v, t, midi(81) * P, 0.6, 0.7); this.chime(v, t + 0.04, midi(86) * P, 0.6, 0.8); this.chime(v, t + 0.04, midi(90) * P, 0.3, 0.6);
    this.burst(v, t, 0.25, 'highpass', 6500, 0.7, 0.35);
    this.thud(v, t, 300 * P, 150 * P, 0.03, 0.1, 0.3, 0);
  }

  /** The Titan bursts apart: a release boom, a cloud of venting steam, motors and pistons firing off in every direction. */
  private scatter(t: number, G: number, P: number, pan: number): void {
    this.impact(t, G * 0.7, P * 1.1, pan, 0.55);
    this.steam(t + 0.02, G * 1.3, P, pan - 0.4, 1.0);
    this.steam(t + 0.05, G * 1.3, P * 0.9, pan + 0.4, 1.0);
    const pans = [-0.8, -0.3, 0.3, 0.8], pit = [1.3, 1.0, 0.82, 1.15];
    for (let i = 0; i < 4; i++) this.servo(t + 0.06 + i * 0.05, G * 1.2, P * pit[i], pans[i], 0.35);
    this.hydraulic(t + 0.12, G, P * 1.2, pan, 0.4);
    this.whoosh(t + 0.05, G * 0.9, P * 1.3, pan, 0.6);
  }
}
