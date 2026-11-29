/**
 * Offline rendering and measurement. `renderSheet` plays a cue sheet into an OfflineAudioContext through the same
 * Synth as live play. `measure` reports level, crest, spectrum and clipping; `toWav` encodes 16-bit PCM.
 */
import type { SfxCue, SfxOpts } from '../core/types';
import { Synth, type SynthOptions } from './synth';
import type { CueSheet, SheetEntry } from './sheet';

export function scheduleSheet(synth: Synth, entries: readonly SheetEntry[], t0: number): void {
  for (const e of entries) {
    if ('bed' in e) synth.setBed(e.bed, t0 + e.t);
    else synth.play(e.cue, e.opts ?? {}, t0 + e.t);
  }
}

export async function renderSheet(sheet: CueSheet, o: SynthOptions & { sampleRate?: number } = {}): Promise<AudioBuffer> {
  const sr = o.sampleRate ?? 48000;
  const ctx = new OfflineAudioContext(2, Math.ceil(sheet.duration * sr), sr);
  const synth = new Synth(ctx, o);
  scheduleSheet(synth, sheet.entries, 0);
  synth.volume.gain.setValueAtTime(1, Math.max(0, sheet.duration - 0.03));
  synth.volume.gain.linearRampToValueAtTime(0, sheet.duration - 0.002);
  const buf = await ctx.startRendering();
  synth.release();
  return buf;
}

export function renderCue(cue: SfxCue, opts: SfxOpts = {}, seconds = 3, o: SynthOptions = {}): Promise<AudioBuffer> {
  return renderSheet({ name: cue, duration: seconds, entries: [{ t: 0.05, cue, opts }] }, o);
}

export interface Measure {
  peak: number; peakDb: number; rmsDb: number; crestDb: number; centroidHz: number;
  /** share of energy below 150 Hz, 150 Hz to 4 kHz, above 4 kHz */
  bands: [number, number, number];
  /** samples at or above 0.999 */
  clipped: number;
  /** seconds from the first sample above -40 dB of the peak to the last one */
  lengthS: number; attackS: number;
  /** log energy (dB, relative to total) in octave bands 31 Hz .. 16 kHz, for telling cues apart */
  octaves: number[];
}

export function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

const OCT = [31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const db = (x: number): number => 20 * Math.log10(Math.max(1e-9, x));

/** Measure [from, to] seconds of a buffer (default: all of it). */
export function measure(buf: AudioBuffer, from = 0, to = buf.duration): Measure {
  const sr = buf.sampleRate, a = Math.max(0, Math.floor(from * sr)), b = Math.min(buf.length, Math.ceil(to * sr));
  const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  let peak = 0, clipped = 0, peakAt = a;
  for (let i = a; i < b; i++) {
    const m = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (m > peak) { peak = m; peakAt = i; }
    if (m >= 0.999) clipped++;
  }
  // active region: first/last 10 ms block above -40 dB of the peak
  const blk = Math.floor(0.01 * sr), thr = peak * 0.01;
  let first = -1, last = -1;
  for (let i = a; i < b; i += blk) {
    let m = 0; for (let k = i; k < Math.min(b, i + blk); k++) m = Math.max(m, Math.abs(L[k]), Math.abs(R[k]));
    if (m > thr) { if (first < 0) first = i; last = Math.min(b, i + blk); }
  }
  if (first < 0) { first = a; last = b; }
  let sq = 0;
  for (let i = first; i < last; i++) sq += (L[i] * L[i] + R[i] * R[i]) * 0.5;
  const rms = Math.sqrt(sq / Math.max(1, last - first));
  // spectrum: Hann-windowed 4096-point frames, power summed
  const N = 4096, re = new Float64Array(N), im = new Float64Array(N), pow = new Float64Array(N / 2);
  for (let s = first; s < last; s += N / 2) {
    for (let k = 0; k < N; k++) {
      const i = s + k, w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (N - 1));
      re[k] = i < last ? (L[i] + R[i]) * 0.5 * w : 0; im[k] = 0;
    }
    fftInPlace(re, im);
    for (let k = 1; k < N / 2; k++) pow[k] += re[k] * re[k] + im[k] * im[k];
  }
  let tot = 0, wsum = 0; const bands: [number, number, number] = [0, 0, 0]; const oct = new Array(OCT.length).fill(0);
  for (let k = 1; k < N / 2; k++) {
    const f = (k * sr) / N, p = pow[k];
    tot += p; wsum += p * f;
    bands[f < 150 ? 0 : f < 4000 ? 1 : 2] += p;
    for (let o = 0; o < OCT.length; o++) if (f >= OCT[o] / Math.SQRT2 && f < OCT[o] * Math.SQRT2) oct[o] += p;
  }
  tot = Math.max(tot, 1e-20);
  return {
    peak, peakDb: db(peak), rmsDb: db(rms), crestDb: db(peak) - db(rms), centroidHz: wsum / tot,
    bands: bands.map((x) => x / tot) as [number, number, number], clipped,
    lengthS: (last - first) / sr, attackS: (peakAt - first) / sr,
    octaves: oct.map((x) => Math.max(-60, 10 * Math.log10(Math.max(1e-12, x / tot)))),
  };
}

/** Distance between two cues' fingerprints: octave spectrum, length and attack. Below ~1 they are hard to tell apart. */
export function distance(a: Measure, b: Measure): number {
  let s = 0; for (let i = 0; i < a.octaves.length; i++) s += (a.octaves[i] - b.octaves[i]) ** 2;
  const spec = Math.sqrt(s / a.octaves.length) / 6;
  const len = Math.abs(Math.log2(Math.max(0.02, a.lengthS) / Math.max(0.02, b.lengthS)));
  const att = Math.abs(Math.log2(Math.max(0.005, a.attackS) / Math.max(0.005, b.attackS))) * 0.3;
  return spec + len + att;
}

export function toWav(buf: AudioBuffer): ArrayBuffer {
  const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate;
  const out = new ArrayBuffer(44 + n * ch * 2), v = new DataView(out);
  const str = (o: number, s: string): void => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = Math.max(-1, Math.min(1, data[c][i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
  return out;
}
