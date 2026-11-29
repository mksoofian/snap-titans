/**
 * Audio test page (audio-test.html): a button per cue, sliders for the main opts, "Play the assembly".
 * window.__audio is the measurement API used by tools/audio_render.mjs.
 */
import type { SfxCue, SfxOpts } from '../core/types';
import { createAudio, ASSEMBLY, ALL_CUES, tourSheet, type CueSheet } from '../audio/index';
import { BEDS } from '../audio/sheet';
import { renderSheet, renderCue, measure, distance, toWav, type Measure } from '../audio/render';

const audio = createAudio();
const $ = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;

// ---------------------------------------------------------------------------------------------- UI
const sliders: [keyof SfxOpts, number, number, number, number][] = [
  ['gain', 0, 2, 0.05, 1], ['pitch', 0.5, 2, 0.01, 1], ['pan', -1, 1, 0.05, 0], ['dur', 0.1, 3, 0.05, 0.5], ['size', 0, 1, 0.05, 0.6], ['step', 0, 4, 1, 0],
];
const use: Record<string, boolean> = { dur: false, size: false, step: false };
function opts(): SfxOpts {
  const o: SfxOpts = {};
  for (const [k] of sliders) {
    const el = document.getElementById(`s-${k}`) as HTMLInputElement;
    if (k in use && !use[k]) continue;
    o[k] = +el.value;
  }
  return o;
}
function buildUi(): void {
  const sl = $('#sliders');
  for (const [k, a, b, st, v] of sliders) {
    const row = document.createElement('label');
    const opt = k in use;
    row.innerHTML = `${opt ? `<input type="checkbox" id="u-${k}">` : '<span class="pad"></span>'}<span class="k">${k}</span>
      <input type="range" id="s-${k}" min="${a}" max="${b}" step="${st}" value="${v}"><output id="o-${k}">${v}</output>`;
    sl.appendChild(row);
    const r = row.querySelector('input[type=range]') as HTMLInputElement, out = row.querySelector('output')!;
    r.addEventListener('input', () => { out.textContent = r.value; if (opt) { use[k] = true; (row.querySelector('input[type=checkbox]') as HTMLInputElement).checked = true; } });
    if (opt) row.querySelector('input[type=checkbox]')!.addEventListener('change', (e) => { use[k] = (e.target as HTMLInputElement).checked; });
  }
  const grid = $('#cues');
  for (const cue of ALL_CUES) {
    const b = document.createElement('button'); b.textContent = cue; b.className = cue.split('.')[0];
    b.addEventListener('click', () => { audio.unlock(); audio.cue(cue, opts()); });
    grid.appendChild(b);
  }
  for (let k = 0; k < 5; k++) {
    const b = document.createElement('button'); b.textContent = `dock ${k + 1}`; b.className = 'dock';
    b.addEventListener('click', () => { audio.unlock(); audio.cue('lock', {}); audio.cue('dockNote', { step: k, delay: 0.085 }); });
    grid.appendChild(b);
  }
  const play = (s: CueSheet): void => {
    audio.unlock();
    let tries = 0;
    const go = (): void => { if (audio.context?.state === 'running') audio.playSheet(s); else if (tries++ < 40) setTimeout(go, 50); };
    go();
  };
  $('#assembly').addEventListener('click', () => play(ASSEMBLY));
  $('#tour').addEventListener('click', () => play(tourSheet()));
  $('#chord').addEventListener('click', () => play({ name: 'chord', duration: 6, entries: [0, 1, 2, 3, 4].map((k) => ({ t: k * 0.6, cue: 'dockNote' as SfxCue, opts: { step: k } })) }));
  const mute = $<HTMLInputElement>('#mute'); mute.addEventListener('change', () => audio.setMuted(mute.checked));
  for (const k of ['harbour', 'engine', 'speed'] as const) {
    const r = $<HTMLInputElement>(`#b-${k}`); r.addEventListener('input', () => { audio.unlock(); audio.setBed({ [k]: +r.value }); });
  }
  let last = performance.now();
  const tick = (): void => { const now = performance.now(); audio.update((now - last) / 1000); last = now; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------------------------------- measurement API
const r1 = (x: number): number => Math.round(x * 10) / 10;
const r3 = (x: number): number => Math.round(x * 1000) / 1000;
function brief(m: Measure) {
  return { peakDb: r1(m.peakDb), rmsDb: r1(m.rmsDb), crestDb: r1(m.crestDb), centroid: Math.round(m.centroidHz), sub: r3(m.bands[0]), mid: r3(m.bands[1]), hi: r3(m.bands[2]), midDb: r1(m.rmsDb + 10 * Math.log10(Math.max(1e-9, m.bands[1]))), clipped: m.clipped, len: r3(m.lengthS), attack: r3(m.attackS) };
}
async function save(name: string, buf: AudioBuffer): Promise<void> {
  const r = await fetch(`/__save?name=${encodeURIComponent(name)}`, { method: 'POST', body: toWav(buf) });
  if (!r.ok) throw new Error(`save ${name}: ${r.status}`);
}
function hash(buf: AudioBuffer): string {
  let h = 2166136261 >>> 0;
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i += 7) { h ^= Math.round(d[i] * 32767) & 0xffff; h = Math.imul(h, 16777619); } }
  return (h >>> 0).toString(16);
}

type Variant = { name: string; cue: SfxCue; opts?: SfxOpts; secs?: number };
const VARIANTS: Variant[] = [
  ...ALL_CUES.filter((c) => c !== 'dockNote').map((cue) => ({ name: cue, cue })),
  ...[0, 1, 2, 3, 4].map((step) => ({ name: `dockNote${step}`, cue: 'dockNote' as SfxCue, opts: { step } })),
  { name: 'clank.s0', cue: 'clank', opts: { size: 0 } }, { name: 'clank.s1', cue: 'clank', opts: { size: 1 } },
  { name: 'impact.s0.2', cue: 'impact', opts: { size: 0.2 } }, { name: 'slide.retract', cue: 'slide', opts: { step: 1 } },
  { name: 'servo.long', cue: 'servo', opts: { dur: 1.2, pitch: 0.7 } },
];
const SECS: Partial<Record<string, number>> = { stab: 6, 'giant.bell': 5, impact: 4, scatter: 3.5, powerOn: 3 };

/** Draw a log-frequency spectrogram (30 Hz..16 kHz) over a waveform strip, with labelled sheet entries, and save it as a PNG. */
async function spectrogram(buf: AudioBuffer, labels: { t: number; label: string }[], file: string, title: string): Promise<void> {
  const W = 960, H = 540, top = 24, specH = 380, waveY = top + specH + 12, waveH = H - waveY - 24;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
  g.fillStyle = '#120c1c'; g.fillRect(0, 0, W, H);
  const sr = buf.sampleRate, N = 2048, L0 = buf.getChannelData(0), R0 = buf.getChannelData(1);
  const re = new Float64Array(N), im = new Float64Array(N);
  const fmin = 30, fmax = 16000, img = g.createImageData(W, specH);
  const { fftInPlace } = await import('../audio/render');
  for (let x = 0; x < W; x++) {
    const c = Math.floor((x / W) * buf.length) - N / 2;
    for (let k = 0; k < N; k++) { const i = c + k, w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (N - 1)); re[k] = i >= 0 && i < buf.length ? (L0[i] + R0[i]) * 0.5 * w : 0; im[k] = 0; }
    fftInPlace(re, im);
    for (let y = 0; y < specH; y++) {
      const f = fmin * Math.pow(fmax / fmin, 1 - y / specH), bin = Math.min(N / 2 - 1, Math.max(1, Math.round((f * N) / sr)));
      const p = Math.sqrt(re[bin] * re[bin] + im[bin] * im[bin]) / (N / 4);
      const d = Math.max(0, Math.min(1, (20 * Math.log10(p + 1e-9) + 90) / 80));
      const o = (y * W + x) * 4;
      img.data[o] = 255 * Math.min(1, d * 1.6); img.data[o + 1] = 255 * Math.max(0, d * 1.5 - 0.5) ** 1.2; img.data[o + 2] = 255 * (0.35 * d + 0.4 * Math.max(0, d - 0.8) * 5); img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, top);
  g.font = '11px ui-monospace, Menlo, monospace'; g.fillStyle = '#b9a8c9';
  for (const f of [50, 150, 500, 1000, 4000, 10000]) { const y = top + specH * (1 - Math.log(f / fmin) / Math.log(fmax / fmin)); g.fillRect(0, y, 6, 1); g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, 8, y + 4); }
  // waveform (peak per column) with -6 / -12 dB guides
  g.strokeStyle = '#3b2a55'; for (const dbv of [0, -6, -12]) { const a = Math.pow(10, dbv / 20) * waveH / 2; g.beginPath(); g.moveTo(0, waveY + waveH / 2 - a); g.lineTo(W, waveY + waveH / 2 - a); g.stroke(); }
  g.fillStyle = '#d9a441';
  for (let x = 0; x < W; x++) { const a = Math.floor((x / W) * buf.length), b = Math.floor(((x + 1) / W) * buf.length); let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(L0[i]), Math.abs(R0[i])); g.fillRect(x, waveY + waveH / 2 - (m * waveH) / 2, 1, Math.max(1, m * waveH)); }
  g.fillStyle = '#f1e3cf'; g.fillText(title, 8, 15);
  for (const l of labels) { const x = (l.t / buf.duration) * W; g.fillStyle = 'rgba(255,217,122,0.5)'; g.fillRect(x, top, 1, specH); g.fillStyle = '#ffd97a'; g.save(); g.translate(x + 3, top + 4); g.rotate(Math.PI / 2); g.fillText(l.label, 0, 0); g.restore(); }
  g.fillStyle = '#b9a8c9'; for (let t = 0; t <= buf.duration; t += buf.duration > 20 ? 5 : 1) g.fillText(`${t}s`, (t / buf.duration) * W + 2, H - 8);
  const blob: Blob = await new Promise((res) => cv.toBlob((b) => res(b!), 'image/png'));
  await fetch(`/__save?name=${encodeURIComponent(file)}`, { method: 'POST', body: blob });
}

const api = {
  live: audio,
  /** Render a sheet and save its spectrogram PNG to captures/. */
  async spectrogram(name: 'assembly' | 'tour' | 'beds', file: string): Promise<string> {
    const sheet = name === 'tour' ? tourSheet() : name === 'beds' ? BEDS : ASSEMBLY;
    const buf = await renderSheet(sheet);
    const labels = sheet.entries.filter((e) => e.label).map((e) => ({ t: e.t, label: e.label! }));
    await spectrogram(buf, labels, file, `${name}: log spectrogram 30 Hz-16 kHz, 80 dB range; waveform peak below (lines at 0/-6/-12 dBFS)`);
    return file;
  },
  cues: ALL_CUES,
  /** Render every cue variant alone (processed and raw) and measure it, plus each one's nearest neighbour. */
  async measureCues(): Promise<unknown[]> {
    const rows: { name: string; m: Measure; raw: number }[] = [];
    for (const v of VARIANTS) {
      const secs = v.secs ?? SECS[v.cue] ?? (v.cue === 'dockNote' ? 6.5 : 3);
      const buf = await renderCue(v.cue, v.opts, secs);
      const raw = await renderCue(v.cue, v.opts, secs, { raw: true });
      rows.push({ name: v.name, m: measure(buf), raw: measure(raw).peakDb });
    }
    return rows.map((r) => {
      let best = '', bd = Infinity;
      for (const o of rows) if (o !== r && o.name.split(/[.\d]/)[0] !== r.name.split(/[.\d]/)[0]) { const d = distance(r.m, o.m); if (d < bd) { bd = d; best = o.name; } }
      return { name: r.name, ...brief(r.m), rawPeakDb: r1(r.raw), nearest: best, dist: r3(bd) };
    });
  },
  /** Render a sheet ('assembly' or 'tour'), save it as a WAV in captures/, measure it whole and around each labelled entry. */
  async renderSheet(name: 'assembly' | 'tour' | 'beds', file?: string): Promise<unknown> {
    const sheet = name === 'tour' ? tourSheet() : name === 'beds' ? BEDS : ASSEMBLY;
    const buf = await renderSheet(sheet);
    const raw = await renderSheet(sheet, { raw: true });
    if (file) await save(file, buf);
    let maxDiff = -1;
    if (name === 'assembly') {
      const b2 = await renderSheet(sheet); maxDiff = 0;
      for (let c = 0; c < buf.numberOfChannels; c++) { const x = buf.getChannelData(c), y = b2.getChannelData(c); for (let i = 0; i < x.length; i++) maxDiff = Math.max(maxDiff, Math.abs(x[i] - y[i])); }
    }
    // short-term loudness: 100 ms RMS every 25 ms
    const sr = buf.sampleRate, win = Math.floor(0.1 * sr), hop = Math.floor(0.025 * sr), L0 = buf.getChannelData(0), R0 = buf.getChannelData(1);
    const st: number[] = [];
    for (let i = 0; i + win < buf.length; i += hop) { let q = 0; for (let k = i; k < i + win; k += 2) q += L0[k] * L0[k] + R0[k] * R0[k]; st.push(10 * Math.log10(Math.max(1e-12, q / win))); }
    const at = (t: number): number => Math.max(0, Math.min(st.length - 1, Math.round(t / 0.025)));
    const maxIn = (a: number, b: number): number => { let m = -120; for (let i = at(a); i <= at(b); i++) m = Math.max(m, st[i]); return m; };
    const median = (a: number, b: number): number => { const xs = st.slice(at(a), at(b) + 1).sort((x, y) => x - y); return xs.length ? xs[xs.length >> 1] : -120; };
    const events = sheet.entries.filter((e) => e.label).map((e) => {
      const m = measure(buf, e.t, e.t + 0.35), st100 = maxIn(e.t, e.t + 0.3);
      return { t: e.t, label: e.label, peakDb: r1(m.peakDb), st100: r1(st100), lift: r1(st100 - median(e.t - 1, e.t - 0.05)), centroid: Math.round(m.centroidHz), mid: r3(m.bands[1]) };
    });
    const loudest: { t: number; st100: number }[] = [];
    const order = st.map((v, i) => [v, i] as const).sort((x, y) => y[0] - x[0]);
    for (const [v, i] of order) { const t = i * 0.025 + 0.05; if (loudest.every((l) => Math.abs(l.t - t) > 0.3)) loudest.push({ t: r3(t), st100: r1(v) }); if (loudest.length >= 10) break; }
    const h = hash(buf);
    return { name, file, duration: sheet.duration, whole: brief(measure(buf)), rawPeakDb: r1(measure(raw).peakDb), deterministic: maxDiff < 0 ? null : maxDiff < 1.5e-5, maxDiff, hash: h, events, loudest };
  },
};
(window as unknown as { __audio: typeof api }).__audio = api;

buildUi();
(window as unknown as { __ready: boolean }).__ready = true;
