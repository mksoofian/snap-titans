#!/usr/bin/env node
/**
 * Snap Titans combine-sandbox video clips. Like tools/shots.mjs: starts its own Vite server on a free port, opens
 * combine-sandbox.html in headless Google Chrome (playwright-core), fails (exit 1) on any page console error or
 * exception, always shuts Chrome and Vite down, and takes one of the same machine-wide lock slots as shots.mjs (at most
 * two headless-browser tools at once).
 *
 * Each frame: __sb.set({t}) renders synchronously; the WebGL canvas is drawn at once onto a 2D canvas, a caption bar is
 * drawn with fillText under it (combo name, beat, t / total, the beat's caption, pace, speed; the page is sized to the video minus
 * the bar, so the director frames the action above the bar), and that canvas becomes a VideoFrame for a
 * WebCodecs H.264 VideoEncoder, muxed in the page by mp4-muxer (node_modules/mp4-muxer). The bytes come back to Node in
 * base64 chunks. Every file is verified: MP4 header parsed in Node (duration, frame count, size, codec) and re-opened in
 * the page with a <video> element (duration, videoWidth/Height, one decoded frame not blank).
 * Fallback when no avc1 profile is supported at the size: PNG frames piped to Playwright's bundled ffmpeg (image2pipe,
 * libvpx VP8, WebM); the output name then ends in .webm.
 *
 *   node tools/sandbox_clip.mjs --clip "../art/concept/mythic/sandbox-piece2-combine.mp4|spec|1|1.5" \
 *     --clip "../art/concept/mythic/sandbox-piece2-combine-real.mp4|real|1|0"
 *
 * Options:
 *   --clip "OUT|PACE|SPEED|HOLD"  repeatable. OUT relative to the game folder; PACE game | spec | real; SPEED playback rate
 *                                 (0.4 = slow motion); HOLD seconds of the final pose after the end.
 *   --size WxH       (default 1280x720)    --fps N (default 30)    --max-mb N  size limit per file (default 15)
 *   --bitrate BPS    fixed bitrate (default: from the clip length, so the file lands near 75 % of --max-mb, 5 Mbit/s max)
 *   --force-fallback use the PNG + ffmpeg VP8 path even when H.264 works (to test it)
 *   --peek DIR       also save 5 frames decoded back from each finished file (5, 30, 55, 80, 99 % of it) as PNGs
 *   --timeout MS     max wait for __ready (default 60000)
 *   --sequence "OUT|STEP;STEP;..."  repeatable: one file that plays steps in order, each from t = 0 to its end:
 *                    build:PACE[:SPEED]  the combine at that pace (phase build)
 *                    split:PACE[:SPEED]  back to the vehicles at that pace (phase split: the plan of SPLIT_PACE[PACE]
 *                                        in combine.ts, played backwards; game -> the fast plan, about 10 s)
 *                    hold:SECONDS        the last frame held
 *                    combo:ID            pick a combo first (default: the page's default pick)
 *                    The caption bar then also shows the phase (COMBINE or SPLIT) and the step's time.
 *     node tools/sandbox_clip.mjs --timeout 300000 --peek captures/sandbox/peek \
 *       --sequence "../art/concept/mythic/sandbox-picker-split.mp4|build:game;hold:1.5;split:game;hold:1.5;build:spec;hold:1.5"
 *   Page console warnings are printed and counted (they do not fail the run); errors fail it.
 */
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_INSTANCES = 2;                 // same lock slots as tools/shots.mjs
const LOCK_STALE_MS = 10 * 60 * 1000;
const LOCK_WAIT_MS = 15 * 60 * 1000;
const FFMPEG = path.join(os.homedir(), 'Library/Caches/ms-playwright/ffmpeg-1011/ffmpeg-mac');
const MUXER = path.join(ROOT, 'node_modules/mp4-muxer/build/mp4-muxer.js');
const CAP_H = 66; // caption bar under the scene (px)

// ---------- CLI ----------
function parseArgs(argv) {
  const o = { clips: [], seqs: [], size: [1280, 720], fps: 30, maxMb: 15, bitrate: 0, forceFallback: false, timeout: 60000, peek: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => { if (i + 1 >= argv.length) die(`missing value after ${a}`); return argv[++i]; };
    if (a === '--clip') {
      const [out, pace = 'spec', speed = '1', hold = '0'] = next().split('|');
      if (!out || !['game', 'spec', 'real'].includes(pace) || !(+speed > 0) || !(+hold >= 0)) die('--clip "OUT|game|spec|real|SPEED|HOLD"');
      o.clips.push({ out, pace, speed: +speed, hold: +hold });
    } else if (a === '--sequence') {
      const [out, list = ''] = next().split('|');
      const steps = list.split(';').filter(Boolean).map((st) => {
        const [kind, a1, a2] = st.split(':');
        if ((kind === 'build' || kind === 'split') && ['game', 'spec', 'real'].includes(a1) && (a2 === undefined || +a2 > 0)) return { kind, pace: a1, speed: a2 === undefined ? 1 : +a2 };
        if (kind === 'hold' && +a1 >= 0) return { kind, s: +a1 };
        if (kind === 'combo' && a1) return { kind, id: a1 };
        die(`--sequence step "${st}": build:PACE[:SPEED] | split:PACE[:SPEED] | hold:SECONDS | combo:ID`);
      });
      if (!out || !steps.some((x) => x.kind === 'build' || x.kind === 'split')) die('--sequence "OUT|build:game;hold:1;split:game;..."');
      o.seqs.push({ out, steps, seq: true });
    } else if (a === '--size') { const m = /^(\d+)x(\d+)$/.exec(next()); if (!m) die('--size WxH'); o.size = [+m[1], +m[2]]; }
    else if (a === '--fps') o.fps = +next();
    else if (a === '--max-mb') o.maxMb = +next();
    else if (a === '--bitrate') o.bitrate = +next();
    else if (a === '--force-fallback') o.forceFallback = true;
    else if (a === '--peek') o.peek = next();
    else if (a === '--timeout') o.timeout = +next();
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]); process.exit(0); }
    else die(`unknown argument ${a}`);
  }
  if (!o.clips.length && !o.seqs.length) die('usage: node tools/sandbox_clip.mjs --clip "OUT|PACE|SPEED|HOLD" [--clip ...] [--sequence "OUT|STEPS"]');
  return o;
}
function die(msg) { console.error(`sandbox_clip: ${msg}`); process.exit(2); }

// ---------- machine-wide lock: the same lock directories as tools/shots.mjs (mkdir is atomic) ----------
const lockDir = (i) => path.join(os.tmpdir(), `snap-titans-shots.lock.${i}`);
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
function tryLock() {
  for (let i = 0; i < MAX_INSTANCES; i++) {
    const d = lockDir(i);
    try {
      fs.mkdirSync(d);
      fs.writeFileSync(path.join(d, 'owner.json'), JSON.stringify({ pid: process.pid, at: Date.now(), tool: 'sandbox_clip' }));
      return d;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let stale = false;
      try {
        const info = JSON.parse(fs.readFileSync(path.join(d, 'owner.json'), 'utf8'));
        stale = Date.now() - info.at > LOCK_STALE_MS || !pidAlive(info.pid);
      } catch { stale = Date.now() - fs.statSync(d).mtimeMs > 30000; } // half-written lock
      if (stale) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} i--; }
    }
  }
  return null;
}
async function acquireLock() {
  const t0 = Date.now(); let said = false;
  for (;;) {
    const d = tryLock();
    if (d) return d;
    if (!said) { console.log(`sandbox_clip: ${MAX_INSTANCES} instances already running, waiting for a slot...`); said = true; }
    if (Date.now() - t0 > LOCK_WAIT_MS) die('gave up waiting for a lock slot');
    await new Promise((r) => setTimeout(r, 700));
  }
}
let lock = null;
// a clip can run longer than the stale limit: keep the lock fresh
const refresh = setInterval(() => { try { if (lock) fs.writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, at: Date.now(), tool: 'sandbox_clip' })); } catch {} }, 60000);
refresh.unref();

function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.unref(); s.on('error', rej);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
}

// ---------- MP4 header (ISO BMFF) ----------
function parseMp4(buf) {
  const out = { boxes: [] };
  const u32 = (o) => buf.readUInt32BE(o);
  const walk = (start, end, depth) => {
    let o = start;
    while (o + 8 <= end) {
      let size = u32(o); const type = buf.toString('latin1', o + 4, o + 8); let hdr = 8;
      if (size === 1) { size = Number(buf.readBigUInt64BE(o + 8)); hdr = 16; } else if (size === 0) size = end - o;
      if (size < hdr || o + size > end) break;
      if (depth === 0) out.boxes.push(type);
      const body = o + hdr;
      if (['moov', 'trak', 'mdia', 'minf', 'stbl'].includes(type)) walk(body, o + size, depth + 1);
      else if (type === 'mvhd') { const v = buf[body]; out.timescale = v ? u32(body + 20) : u32(body + 12); out.duration = v ? Number(buf.readBigUInt64BE(body + 24)) : u32(body + 16); }
      else if (type === 'mdhd') { const v = buf[body]; out.mdTimescale = v ? u32(body + 20) : u32(body + 12); out.mdDuration = v ? Number(buf.readBigUInt64BE(body + 24)) : u32(body + 16); }
      else if (type === 'tkhd') { const v = buf[body]; const wo = body + (v ? 88 : 76); out.width = u32(wo) / 65536; out.height = u32(wo + 4) / 65536; }
      else if (type === 'stsd') out.codec = buf.toString('latin1', body + 12, body + 16);
      else if (type === 'stsz') out.frames = u32(body + 8);
      else if (type === 'stss') out.keyframes = u32(body + 4);
      o += size;
    }
  };
  walk(0, buf.length, 0);
  out.seconds = out.timescale ? out.duration / out.timescale : NaN;
  out.trackSeconds = out.mdTimescale ? out.mdDuration / out.mdTimescale : NaN;
  return out;
}

// ---------- in-page code ----------
// Installed once per page: window.__clipRun(opts) encodes one clip; window.__clipCheck(mime) re-opens the result.
const PAGE_CODE = String.raw`
(() => {
  const CAP_H = ${CAP_H};
  function wrap(ctx, text, maxW) {
    const words = text.split(' '), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    if (lines.length > 2) { lines.length = 2; lines[1] = lines[1].replace(/\s*\S*$/, ' ...'); }
    return lines;
  }
  function caption(ctx, W, H, c, speed, beats) {
    ctx.fillStyle = 'rgba(18,20,24,0.78)';
    ctx.fillRect(0, H - CAP_H, W, CAP_H);
    ctx.textBaseline = 'alphabetic';
    ctx.font = '600 17px -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.fillStyle = '#ffd34d';
    const head = (c.combo ? c.combo + ' · ' : '') + (c.showPhase ? (c.phase === 'split' ? 'SPLIT' : 'COMBINE') + ' · ' + c.beat : c.beat);
    ctx.fillText(head, 16, H - CAP_H + 22);
    const bw = ctx.measureText(head).width;
    ctx.font = '500 15px -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.fillStyle = '#e8eaee';
    let pace = c.pace === 'real' ? 'real speeds (fly 25, ground 8, jack 1, crane 4, dock 2 m/s)' : c.pace === 'game' ? 'game pace (~' + Math.round(c.total) + ' s: real speeds x ' + (c.k || 0).toFixed(2) + ')' : 'fast pace (~10 s)';
    if (c.showPhase && c.phase === 'split') pace = 'split at ' + c.pace + ' pace = the ' + (c.planPace === 'spec' ? 'fast' : c.planPace) + ' plan backwards';
    ctx.fillText(c.t.toFixed(2) + ' / ' + c.total.toFixed(2) + ' s  ·  ' + pace + (speed !== 1 ? '  ·  ' + speed + 'x speed' : ''), 16 + bw + 12, H - CAP_H + 22);
    ctx.font = '400 14px -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.fillStyle = '#c9ccd3';
    wrap(ctx, c.text, W - 32).forEach((l, i) => ctx.fillText(l, 16, H - CAP_H + 42 + i * 17));
    // beat strip: where we are in the six beats
    const x0 = W - 330, x1 = W - 16, y = H - CAP_H + 16;
    ctx.font = '600 9px -apple-system, Helvetica, Arial, sans-serif';
    for (const b of beats) {
      const a = x0 + (x1 - x0) * b.start / c.total, e = x0 + (x1 - x0) * b.end / c.total;
      ctx.fillStyle = b.name === c.beat ? '#ffd34d' : 'rgba(255,255,255,0.22)';
      ctx.fillRect(a + 1, y - 9, Math.max(1, e - a - 2), 5);
      const nw = ctx.measureText(b.name).width;
      if (e - a - 4 >= nw) { ctx.fillStyle = b.name === c.beat ? '#ffd34d' : 'rgba(255,255,255,0.45)'; ctx.fillText(b.name, (a + e - nw) / 2, y + 6); }
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x0 + (x1 - x0) * Math.min(1, c.t / c.total) - 1, y - 12, 2, 11);
  }
  async function pickCodec(W, H, fps, bitrate) {
    if (typeof VideoEncoder === 'undefined') return { codec: null, tried: 'no VideoEncoder' };
    const tried = [];
    for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.42001f']) {
      try {
        const s = await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate, framerate: fps, avc: { format: 'avc' } });
        tried.push(codec + ':' + s.supported);
        if (s.supported) return { codec, tried: tried.join(' ') };
      } catch (e) { tried.push(codec + ':' + e.message); }
    }
    return { codec: null, tried: tried.join(' ') };
  }
  window.__clipPick = pickCodec;
  window.__clipRun = async (o) => {
    const sb = window.__sb;
    sb.set({ view: 'combine', cam: 'threeq', panel: 0, pace: o.pace, t: 0, play: false, slow: false, labels: 0 });
    const { total, beats } = sb.info().anim;
    const nMove = Math.ceil(total / o.speed * o.fps - 1e-6) + 1, nHold = Math.round(o.hold * o.fps), N = nMove + nHold;
    const gl = document.querySelector('#stage canvas');
    if (gl.width !== o.W || gl.height !== o.H - CAP_H) throw new Error('WebGL canvas is ' + gl.width + 'x' + gl.height + ', expected ' + o.W + 'x' + (o.H - CAP_H));
    const cv = document.createElement('canvas'); cv.width = o.W; cv.height = o.H;
    const ctx = cv.getContext('2d');
    let enc = null, muxer = null, err = null;
    if (o.codec) {
      muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: o.W, height: o.H, frameRate: o.fps }, fastStart: 'in-memory' });
      enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { err = e; } });
      enc.configure({ codec: o.codec, width: o.W, height: o.H, bitrate: o.bitrate, bitrateMode: 'variable', framerate: o.fps, latencyMode: 'quality', avc: { format: 'avc' } });
    }
    const t0 = performance.now();
    for (let i = 0; i < N; i++) {
      const t = Math.min(total, (i / o.fps) * o.speed);
      sb.set({ t });
      ctx.drawImage(gl, 0, 0, o.W, o.H - CAP_H);  // right after the synchronous render, same task
      caption(ctx, o.W, o.H, { ...sb.caption(), k: sb.info().anim.paces[o.pace].k }, o.speed, beats);
      if (enc) {
        const frame = new VideoFrame(cv, { timestamp: Math.round((i * 1e6) / o.fps), duration: Math.round(1e6 / o.fps) });
        enc.encode(frame, { keyFrame: i % (o.fps * 2) === 0 });
        frame.close();
        while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 2));
        if (err) throw err;
      } else {
        const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
        const b = new Uint8Array(await blob.arrayBuffer());
        let s = ''; for (let k = 0; k < b.length; k += 0x8000) s += String.fromCharCode.apply(null, b.subarray(k, k + 0x8000));
        await window.__clipPng(btoa(s));
      }
      if (i % 60 === 0 || i === N - 1) await window.__clipProgress(i + 1, N);
    }
    if (enc) { await enc.flush(); if (err) throw err; enc.close(); muxer.finalize(); window.__clipBuf = new Uint8Array(muxer.target.buffer); }
    return { frames: N, nMove, nHold, total, bytes: window.__clipBuf ? window.__clipBuf.byteLength : 0, ms: Math.round(performance.now() - t0) };
  };
  // a sequence: steps [{kind: build|split, pace, speed} | {kind: hold, s} | {kind: combo, id}] in one file
  window.__clipSeqTotals = (steps) => {
    const sb = window.__sb; let sum = 0; const out = [];
    sb.set({ view: 'combine', cam: 'threeq', panel: 0, t: 0, play: false, slow: false, labels: 0 });
    for (const st of steps) {
      if (st.kind === 'combo') { sb.set({ combo: st.id }); if (sb.state().combo !== st.id) throw new Error('combo ' + st.id + ' is not mapped'); out.push(0); continue; }
      if (st.kind === 'hold') { sum += st.s; out.push(st.s); continue; }
      sb.set({ pace: st.pace, phase: st.kind === 'split' ? 'split' : 'build', t: 0 });
      const T = sb.caption().total; out.push(T); sum += T / st.speed;
    }
    return { totals: out, seconds: sum };
  };
  window.__clipSeq = async (o) => {
    const sb = window.__sb;
    sb.set({ view: 'combine', cam: 'threeq', panel: 0, t: 0, play: false, slow: false, labels: 0, phase: 'build' });
    const gl = document.querySelector('#stage canvas');
    if (gl.width !== o.W || gl.height !== o.H - CAP_H) throw new Error('WebGL canvas is ' + gl.width + 'x' + gl.height + ', expected ' + o.W + 'x' + (o.H - CAP_H));
    const cv = document.createElement('canvas'); cv.width = o.W; cv.height = o.H;
    const ctx = cv.getContext('2d');
    let enc = null, muxer = null, err = null;
    if (o.codec) {
      muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: o.W, height: o.H, frameRate: o.fps }, fastStart: 'in-memory' });
      enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { err = e; } });
      enc.configure({ codec: o.codec, width: o.W, height: o.H, bitrate: o.bitrate, bitrateMode: 'variable', framerate: o.fps, latencyMode: 'quality', avc: { format: 'avc' } });
    }
    // the frame list first (step, t), so progress and the frame count are known
    const frames = []; let last = null;
    for (const st of o.steps) {
      if (st.kind === 'combo') { sb.set({ combo: st.id }); continue; }
      if (st.kind === 'hold') { if (last) for (let i = 0, n = Math.round(st.s * o.fps); i < n; i++) frames.push(last); continue; }
      const phase = st.kind === 'split' ? 'split' : 'build';
      sb.set({ pace: st.pace, phase, t: 0 });
      const T = sb.caption().total, n = Math.ceil(T / st.speed * o.fps - 1e-6) + 1;
      for (let i = 0; i < n; i++) { last = { pace: st.pace, phase, t: Math.min(T, (i / o.fps) * st.speed), speed: st.speed, T }; frames.push(last); }
    }
    const N = frames.length, t0 = performance.now(), marks = [];
    let prevKey = '';
    for (let i = 0; i < N; i++) {
      const f = frames[i], key = f.pace + f.phase;
      if (key !== prevKey) { sb.set({ pace: f.pace, phase: f.phase, t: f.t }); marks.push({ frame: i, pace: f.pace, phase: f.phase, total: f.T }); prevKey = key; }
      else sb.set({ t: f.t });
      ctx.drawImage(gl, 0, 0, o.W, o.H - CAP_H);
      const c = sb.caption();
      caption(ctx, o.W, o.H, { ...c, showPhase: true }, f.speed, c.beats);
      if (enc) {
        const frame = new VideoFrame(cv, { timestamp: Math.round((i * 1e6) / o.fps), duration: Math.round(1e6 / o.fps) });
        enc.encode(frame, { keyFrame: i % (o.fps * 2) === 0 });
        frame.close();
        while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 2));
        if (err) throw err;
      } else {
        const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
        const b = new Uint8Array(await blob.arrayBuffer());
        let s = ''; for (let k = 0; k < b.length; k += 0x8000) s += String.fromCharCode.apply(null, b.subarray(k, k + 0x8000));
        await window.__clipPng(btoa(s));
      }
      if (i % 60 === 0 || i === N - 1) await window.__clipProgress(i + 1, N);
    }
    if (enc) { await enc.flush(); if (err) throw err; enc.close(); muxer.finalize(); window.__clipBuf = new Uint8Array(muxer.target.buffer); }
    return { frames: N, marks, bytes: window.__clipBuf ? window.__clipBuf.byteLength : 0, ms: Math.round(performance.now() - t0) };
  };
  window.__clipChunk = (off, n) => {
    const b = window.__clipBuf.subarray(off, off + n); let s = '';
    for (let k = 0; k < b.length; k += 0x8000) s += String.fromCharCode.apply(null, b.subarray(k, k + 0x8000));
    return btoa(s);
  };
  window.__clipCheck = async (peeks) => {
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto';
    v.src = URL.createObjectURL(window.__clipVid);
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('video element could not open the file: ' + (v.error && v.error.message))); });
    const out = { duration: v.duration, videoWidth: v.videoWidth, videoHeight: v.videoHeight };
    v.currentTime = Math.min(v.duration / 2, v.duration - 0.05);
    await new Promise((res) => { v.onseeked = res; });
    const c = document.createElement('canvas'); c.width = 160; c.height = 90;
    const x = c.getContext('2d'); x.drawImage(v, 0, 0, 160, 90);
    const d = x.getImageData(0, 0, 160, 90).data; let m = 0, m2 = 0; const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; m += l; m2 += l * l; }
    m /= n; out.midFrameMean = Math.round(m); out.midFrameStd = Math.round(Math.sqrt(Math.max(0, m2 / n - m * m)));
    out.peeks = [];
    for (const f of peeks || []) {
      v.currentTime = Math.min(v.duration * f, v.duration - 0.02);
      await new Promise((res) => { v.onseeked = res; });
      const pc = document.createElement('canvas'); pc.width = v.videoWidth; pc.height = v.videoHeight;
      pc.getContext('2d').drawImage(v, 0, 0);
      out.peeks.push(pc.toDataURL('image/png').split(',')[1]);
    }
    URL.revokeObjectURL(v.src);
    return out;
  };
})();
`;

// ---------- main ----------
const opts = parseArgs(process.argv.slice(2));
let server = null, browser = null, cleaned = false, pngSink = null;
const errors = [];
const warnings = [];
const results = [];

async function cleanup() {
  if (cleaned) return; cleaned = true;
  clearInterval(refresh);
  try { if (browser) await browser.close(); } catch {}
  try { if (server) await server.close(); } catch {}
  try { if (lock) fs.rmSync(lock, { recursive: true, force: true }); } catch {}
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, async () => { await cleanup(); process.exit(130); });

async function encodeFallback(page, clip, file, bitrate) {
  // PNG frames piped to ffmpeg: image2pipe -> libvpx VP8 -> WebM
  const ff = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(opts.fps), '-c:v', 'png', '-i', '-',
    '-c:v', 'libvpx', '-b:v', String(bitrate), '-maxrate', String(Math.round(bitrate * 1.5)), '-bufsize', String(bitrate * 2), '-auto-alt-ref', '0', '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'inherit', 'pipe'] });
  let ffErr = '';
  ff.stderr.on('data', (d) => { ffErr += d; });
  const done = new Promise((res) => ff.on('close', res));
  pngSink = async (b64) => { const buf = Buffer.from(b64, 'base64'); if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r)); };
  const r = await page.evaluate(([o, seq]) => (seq ? window.__clipSeq(o) : window.__clipRun(o)), [{ ...clip, W: opts.size[0], H: opts.size[1], fps: opts.fps, bitrate, codec: null }, !!clip.seq]);
  ff.stdin.end();
  pngSink = null;
  const code = await done;
  if (code !== 0) throw new Error(`ffmpeg exited ${code}: ${ffErr}`);
  return r;
}

async function run() {
  lock = await acquireLock();
  const port = await freePort();
  server = await createServer({
    root: ROOT, configFile: path.join(ROOT, 'vite.config.ts'), logLevel: 'error', clearScreen: false,
    server: { host: '127.0.0.1', port, strictPort: false, hmr: false, watch: null },
  });
  await server.listen();
  const base = (server.resolvedUrls?.local?.[0] ?? `http://127.0.0.1:${port}/`).replace(/\/$/, '');
  browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  });
  const ctx = await browser.newContext({ viewport: { width: opts.size[0], height: opts.size[1] - CAP_H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => {
    const t = m.type(); const loc = m.location()?.url ?? '';
    if (t === 'warning') { warnings.push(m.text()); console.warn(`[page warning] ${m.text()}`); }
    if (t === 'error') {
      if (/favicon\.ico/.test(loc) || /favicon\.ico/.test(m.text())) return;
      errors.push(`console.error: ${m.text()}${loc ? `  (${loc}:${m.location().lineNumber})` : ''}`);
      console.error(`[page error] ${m.text()}`);
    }
  });
  page.on('pageerror', (e) => { errors.push(`pageerror: ${e.message}\n${e.stack ?? ''}`); console.error(`[page exception] ${e.message}`); });
  page.on('requestfailed', (r) => {
    // the <video> check below aborts its own blob: reads when it seeks or is released: not a page failure
    if (/favicon\.ico/.test(r.url()) || (r.url().startsWith('blob:') && /ERR_ABORTED/.test(r.failure()?.errorText ?? ''))) return;
    errors.push(`request failed: ${r.url()} ${r.failure()?.errorText ?? ''}`);
  });
  let last = 0;
  await page.exposeFunction('__clipPng', async (b64) => { if (!pngSink) throw new Error('no PNG sink'); await pngSink(b64); });
  await page.exposeFunction('__clipProgress', (i, n) => { const now = Date.now(); if (now - last > 4000 || i === n) { console.log(`sandbox_clip:   frame ${i}/${n}`); last = now; } });

  const url = `${base}/combine-sandbox.html?view=combine&panel=0`;
  console.log(`sandbox_clip: ${url}`);
  await page.goto(url, { waitUntil: 'load', timeout: opts.timeout });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: opts.timeout, polling: 100 });
  await page.addScriptTag({ path: MUXER });
  await page.addScriptTag({ content: PAGE_CODE });
  if (errors.length) return;

  for (const clip of [...opts.clips, ...opts.seqs]) {
    let seconds;
    if (clip.seq) { const st = await page.evaluate((s) => window.__clipSeqTotals(s), clip.steps); seconds = st.seconds; console.log(`sandbox_clip: sequence step lengths ${JSON.stringify(st.totals.map((x) => +x.toFixed(2)))}`); }
    else { const total = await page.evaluate((p) => window.__sb.info().anim.paces[p].total, clip.pace); seconds = total / clip.speed + clip.hold; }
    let bitrate = opts.bitrate || Math.min(5e6, Math.round((opts.maxMb * 0.75 * 8e6) / seconds));
    const pick = opts.forceFallback ? { codec: null, tried: 'forced fallback' } : await page.evaluate(([w, h, f, b]) => window.__clipPick(w, h, f, b), [opts.size[0], opts.size[1], opts.fps, bitrate]);
    const h264 = !!pick.codec;
    let file = path.resolve(ROOT, clip.out);
    if (!h264) file = file.replace(/\.mp4$/i, '.webm');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    console.log(`sandbox_clip: ${path.relative(ROOT, file)}  ${clip.seq ? `sequence ${clip.steps.map((x) => Object.values(x).join(':')).join(';')}` : `pace ${clip.pace}, ${clip.speed}x, hold ${clip.hold} s`}, ${seconds.toFixed(2)} s, ${(bitrate / 1e6).toFixed(2)} Mbit/s, ${h264 ? `H.264 ${pick.codec}` : 'fallback PNG + ffmpeg VP8'} (${pick.tried})`);
    let r, buf;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (h264) {
        r = await page.evaluate(([o, seq]) => (seq ? window.__clipSeq(o) : window.__clipRun(o)), [{ ...clip, W: opts.size[0], H: opts.size[1], fps: opts.fps, bitrate, codec: pick.codec }, !!clip.seq]);
        const parts = [];
        for (let off = 0; off < r.bytes; off += 4 << 20) parts.push(Buffer.from(await page.evaluate(([o, n]) => window.__clipChunk(o, n), [off, 4 << 20]), 'base64'));
        buf = Buffer.concat(parts);
        fs.writeFileSync(file, buf);
      } else {
        r = await encodeFallback(page, clip, file, bitrate);
        buf = fs.readFileSync(file);
      }
      if (buf.length <= opts.maxMb * 1e6 || opts.bitrate) break;
      bitrate = Math.round(bitrate * 0.7 * (opts.maxMb * 1e6) / buf.length);
      console.log(`sandbox_clip:   ${(buf.length / 1e6).toFixed(2)} MB is over ${opts.maxMb} MB, again at ${(bitrate / 1e6).toFixed(2)} Mbit/s`);
    }
    // verify: header (mp4) and a <video> element in the page
    const hdr = h264 ? parseMp4(buf) : null;
    const chunk = 4 << 20; await page.evaluate(() => { window.__clipParts = []; });
    for (let off = 0; off < buf.length; off += chunk) await page.evaluate((b) => { window.__clipParts.push(b); }, buf.subarray(off, off + chunk).toString('base64'));
    await page.evaluate((mime) => { const bs = window.__clipParts.map((s) => { const x = atob(s), b = new Uint8Array(x.length); for (let i = 0; i < x.length; i++) b[i] = x.charCodeAt(i); return b; }); window.__clipVid = new Blob(bs, { type: mime }); window.__clipParts = null; }, h264 ? 'video/mp4' : 'video/webm');
    const vid = await page.evaluate((pk) => window.__clipCheck(pk), opts.peek ? [0.05, 0.3, 0.55, 0.8, 0.99] : []);
    if (opts.peek) {
      const dir = path.resolve(ROOT, opts.peek); fs.mkdirSync(dir, { recursive: true });
      vid.peeks.forEach((b64, i) => fs.writeFileSync(path.join(dir, `${path.basename(file).replace(/\.\w+$/, '')}-peek-${i}.png`), Buffer.from(b64, 'base64')));
    }
    delete vid.peeks;
    const exact = r.frames / opts.fps; // frames include t = 0 and t = total, so a frame more than total x fps
    const res = { ...(r.marks ? { marks: r.marks } : {}), file: path.relative(ROOT, file), path: file, codec: h264 ? pick.codec : 'vp8 (webm, fallback)', mb: +(buf.length / 1e6).toFixed(3), bitrate, seconds_expected: +exact.toFixed(3), frames_expected: r.frames, encode_ms: r.ms, header: hdr, video: vid };
    results.push(res);
    const okDur = Math.abs(vid.duration - exact) < 0.05 && (!hdr || (Math.abs(hdr.seconds - exact) < 0.05 && hdr.frames === r.frames));
    const okSize = vid.videoWidth === opts.size[0] && vid.videoHeight === opts.size[1] && buf.length <= opts.maxMb * 1e6 && vid.midFrameStd > 3;
    console.log(`sandbox_clip:   ${res.mb} MB, ${r.frames} frames encoded in ${(r.ms / 1000).toFixed(1)} s; header ${hdr ? `${hdr.codec} ${hdr.width}x${hdr.height} ${hdr.seconds.toFixed(3)} s, ${hdr.frames} frames, ${hdr.keyframes} keyframes` : 'n/a (webm)'}; <video> ${vid.videoWidth}x${vid.videoHeight} ${vid.duration.toFixed(3)} s, mid-frame luma ${vid.midFrameMean} +- ${vid.midFrameStd}`);
    if (!okDur || !okSize) errors.push(`verification failed for ${res.file}: ${JSON.stringify(res)}`);
  }
}

let code = 0;
try { await run(); } catch (e) { errors.push(`tool error: ${e?.stack ?? e}`); }
finally { await cleanup(); }
if (errors.length) {
  console.error(`\nsandbox_clip: FAILED with ${errors.length} error(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  code = 1;
} else console.log(`sandbox_clip: ok (${warnings.length} page warning(s)${warnings.length ? `: ${[...new Set(warnings)].join(' | ')}` : ''})\n${JSON.stringify(results.map(({ path: p, header, ...r }) => ({ ...r, header: header && { codec: header.codec, w: header.width, h: header.height, seconds: +header.seconds.toFixed(3), frames: header.frames, keyframes: header.keyframes } })), null, 1)}`);
process.exit(code);
