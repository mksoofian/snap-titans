#!/usr/bin/env node
/**
 * Snap Titans offline audio render + measurements. Starts its own Vite, opens audio-test.html in headless Chrome
 * (same lock as tools/shots.mjs: at most two of either run machine-wide), renders through OfflineAudioContext with
 * the game's own Synth, writes WAVs to captures/ and prints measurements.
 *
 *   node tools/audio_render.mjs                 # everything: every cue alone, the assembly sheet, the tour
 *   node tools/audio_render.mjs --cues          # only the per-cue table
 *   node tools/audio_render.mjs --sheet assembly [--out assembly_audio.wav]
 *   node tools/audio_render.mjs --sheet tour     [--out audio_tour.wav]
 *   --json                                      # also write captures/audio_report.json
 *   --spec                                      # also save a spectrogram PNG per sheet (captures/<wav name>_spectrogram.png)
 *
 * Per cue: peak and RMS (dBFS), crest factor (dB), spectral centroid (Hz), energy share below 150 Hz / 150 Hz-4 kHz /
 * above 4 kHz, clipped samples (>= 0.999), length above -40 dB, time to peak, raw peak without the master
 * limiter, and the nearest other cue by spectral/envelope fingerprint (dist < ~1 means easy to confuse).
 * Exit 1 if anything clipped, a cue is silent, or the page logged an error.
 */
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_INSTANCES = 2, LOCK_STALE_MS = 10 * 60 * 1000, LOCK_WAIT_MS = 15 * 60 * 1000;

const argv = process.argv.slice(2);
const o = { cues: false, sheets: [], out: null, json: false, spec: false };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--cues') o.cues = true;
  else if (a === '--sheet') o.sheets.push(argv[++i]);
  else if (a === '--out') o.out = argv[++i];
  else if (a === '--json') o.json = true;
  else if (a === '--spec') o.spec = true;
  else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]); process.exit(0); }
  else { console.error(`audio_render: unknown argument ${a}`); process.exit(2); }
}
if (!o.cues && !o.sheets.length) { o.cues = true; o.sheets = ['assembly', 'tour']; o.spec = true; }
const fileFor = (s) => (o.out && o.sheets.length === 1 ? o.out : s === 'assembly' ? 'assembly_audio.wav' : `audio_${s}.wav`);

// ---------- the shared lock (same directories as tools/shots.mjs) ----------
const lockDir = (i) => path.join(os.tmpdir(), `snap-titans-shots.lock.${i}`);
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
function tryLock() {
  for (let i = 0; i < MAX_INSTANCES; i++) {
    const d = lockDir(i);
    try { fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'owner.json'), JSON.stringify({ pid: process.pid, at: Date.now() })); return d; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let stale = false;
      try { const info = JSON.parse(fs.readFileSync(path.join(d, 'owner.json'), 'utf8')); stale = Date.now() - info.at > LOCK_STALE_MS || !pidAlive(info.pid); }
      catch { stale = Date.now() - fs.statSync(d).mtimeMs > 30000; }
      if (stale) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} i--; }
    }
  }
  return null;
}
async function acquireLock() {
  const t0 = Date.now(); let said = false;
  for (;;) {
    const d = tryLock(); if (d) return d;
    if (!said) { console.log('audio_render: 2 instances of shots/audio_render running, waiting for a slot...'); said = true; }
    if (Date.now() - t0 > LOCK_WAIT_MS) { console.error('audio_render: gave up waiting for a lock'); process.exit(2); }
    await new Promise((r) => setTimeout(r, 700));
  }
}
const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.unref(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

let lock = null, server = null, browser = null, cleaned = false;
const errors = [], problems = [];
async function cleanup() {
  if (cleaned) return; cleaned = true;
  try { if (browser) await browser.close(); } catch {}
  try { if (server) await server.close(); } catch {}
  try { if (lock) fs.rmSync(lock, { recursive: true, force: true }); } catch {}
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, async () => { await cleanup(); process.exit(130); });

const pad = (v, n) => String(v).padStart(n);
const padE = (v, n) => String(v).padEnd(n);
const pct = (x) => `${Math.round(x * 100)}%`;

async function run() {
  lock = await acquireLock();
  const port = await freePort();
  server = await createServer({ root: ROOT, configFile: path.join(ROOT, 'vite.config.ts'), logLevel: 'error', clearScreen: false, server: { host: '127.0.0.1', port, strictPort: false, hmr: false, watch: null } });
  await server.listen();
  const base = (server.resolvedUrls?.local?.[0] ?? `http://127.0.0.1:${port}/`).replace(/\/$/, '');
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) { errors.push(`console.error: ${m.text()}`); } });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(`${base}/audio-test.html`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000, polling: 100 });
  const report = {};

  if (o.cues) {
    const t0 = Date.now();
    const rows = await page.evaluate(() => window.__audio.measureCues());
    report.cues = rows;
    console.log(`\nPer cue, each rendered alone through the master chain (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    console.log(`${padE('cue', 15)}${pad('peak', 7)}${pad('rms', 7)}${pad('crest', 7)}${pad('centr', 7)}${pad('<150', 6)}${pad('mid', 6)}${pad('>4k', 6)}${pad('midDb', 7)}${pad('len', 7)}${pad('atk', 7)}${pad('raw', 7)} clip  nearest`);
    for (const r of rows) {
      console.log(`${padE(r.name, 15)}${pad(r.peakDb, 7)}${pad(r.rmsDb, 7)}${pad(r.crestDb, 7)}${pad(r.centroid, 7)}${pad(pct(r.sub), 6)}${pad(pct(r.mid), 6)}${pad(pct(r.hi), 6)}${pad(r.midDb, 7)}${pad(r.len, 7)}${pad(r.attack, 7)}${pad(r.rawPeakDb, 7)} ${pad(r.clipped, 4)}  ${r.nearest} (${r.dist})`);
      if (r.clipped > 0) problems.push(`${r.name} clipped ${r.clipped} samples`);
      if (r.peakDb < -40) problems.push(`${r.name} is near silent (${r.peakDb} dBFS)`);
      if (r.dist < 0.6) problems.push(`${r.name} is close to ${r.nearest} (dist ${r.dist})`);
    }
  }
  for (const s of o.sheets) {
    const t0 = Date.now(), file = fileFor(s);
    const r = await page.evaluate(([n, f]) => window.__audio.renderSheet(n, f), [s, file]);
    report[s] = r;
    const w = r.whole;
    console.log(`\nSheet "${s}" -> captures/${file}  (${r.duration} s, rendered in ${((Date.now() - t0) / 1000).toFixed(1)} s, plus a raw pass${s === 'assembly' ? ' and a repeat' : ''})`);
    console.log(`  whole: peak ${w.peakDb} dBFS, rms ${w.rmsDb} dBFS, crest ${w.crestDb} dB, centroid ${w.centroid} Hz, <150 ${pct(w.sub)} / mid ${pct(w.mid)} / >4k ${pct(w.hi)}, clipped ${w.clipped}, raw peak before limiter ${r.rawPeakDb} dBFS${r.deterministic === null ? '' : `, second render identical within half a 16-bit step: ${r.deterministic ? 'yes' : 'NO'} (max difference ${r.maxDiff.toExponential(2)})`}`);
    console.log(`  ${padE('t', 7)}${padE('moment', 16)}${pad('peak', 7)}${pad('st100', 7)}${pad('lift', 7)}${pad('centr', 7)}${pad('mid', 6)}   (peak/centroid/mid over 0.35 s; st100 = loudest 100 ms RMS in 0.3 s; lift = st100 minus the median of the second before)`);
    for (const e of r.events) console.log(`  ${padE(e.t.toFixed(2), 7)}${padE(e.label, 16)}${pad(e.peakDb, 7)}${pad(e.st100, 7)}${pad(e.lift, 7)}${pad(e.centroid, 7)}${pad(pct(e.mid), 6)}`);
    console.log(`  loudest 100 ms moments: ${r.loudest.map((l) => `${l.t.toFixed(2)}s ${l.st100}`).join(', ')}`);
    if (w.clipped > 0) problems.push(`${s} clipped ${w.clipped} samples`);
    if (r.deterministic === false) problems.push(`${s} renders differently the second time`);
  }
  if (o.spec) for (const s of o.sheets) {
    const f = await page.evaluate(([n, f]) => window.__audio.spectrogram(n, f), [s, `${s === 'assembly' ? 'assembly_audio' : `audio_${s}`}_spectrogram.png`]);
    console.log(`\nspectrogram -> captures/${f}`);
  }
  if (o.json) { fs.writeFileSync(path.join(ROOT, 'captures', 'audio_report.json'), JSON.stringify(report, null, 1)); console.log('\nwrote captures/audio_report.json'); }
}

let code = 0;
try { await run(); } catch (e) { errors.push(`tool error: ${e?.stack ?? e}`); } finally { await cleanup(); }
if (problems.length) { console.log(`\nWarnings:`); for (const p of problems) console.log(`  - ${p}`); }
if (errors.length) { console.error(`\naudio_render: FAILED`); for (const e of errors) console.error(`  - ${e}`); code = 1; }
else if (problems.some((p) => /clipped|silent|differently/.test(p))) code = 1;
else console.log('\naudio_render: ok (measured, not listened to)');
process.exit(code);
