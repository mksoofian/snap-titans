/**
 * Video capture for the owner: renders a scripted run (a few seconds of driving, SNAP, the whole assembly, a few
 * seconds as the Titan) to captures/<name>.mp4 with sound. The simulation is stepped at a fixed 1/60 per frame (never
 * real time); each frame is the game canvas plus a 2D redraw of the HUD moments (tap ring, Perfect Snap, name card,
 * giant bar); video is H.264 through WebCodecs; the audio is rendered offline from the recorded cue list with the
 * same synthesiser and muxed in with mp4-muxer.
 *
 *   await __snap.record({ name: 'assembly' })        // poll __snap.recordStatus while it runs
 */
import type { Game } from '../game/game';
import type { Hud } from '../ui/hud';
import type { AudioApi } from '../game/modules';
import type { SfxCue, SfxOpts } from '../core/types';
import { REAL_END } from './plan';

export interface RecordOpts { name?: string; fps?: number; bitrate?: number; drive?: number; titan?: number; z?: number; audio?: boolean }
export interface RecordStatus { state: string; frame: number; seconds: number; file: string; bytes: number; video: string; audio: string; error: string }

type UiEv = { t: number; kind: 'tap'; x: number; y: number; dur: number } | { t: number; kind: 'result'; perfect: boolean; combo: number } | { t: number; kind: 'card'; title: string; sub: string; dur: number };

const FONT = '"Avenir Next", Futura, "Helvetica Neue", Arial, sans-serif';
const yieldTask = () => new Promise<void>((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Redraw the HUD moments over the frame (the DOM HUD is not part of the canvas). */
function overlay(g: CanvasRenderingContext2D, w: number, h: number, now: number, ui: UiEv[], game: Game): void {
  const u = h / 720;
  g.save();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // giant bar in drive and titan modes
  if (game.mode !== 'assembly') {
    const k = clamp01(game.o.giant.health01);
    const bw = 520 * u, bh = 22 * u, bx = w / 2 - bw / 2, by = 46 * u;
    g.font = `italic 800 ${22 * u}px ${FONT}`;
    g.fillStyle = 'rgba(20,14,30,0.55)'; g.fillText(game.o.giant.name.toUpperCase(), w / 2 + 2 * u, 28 * u + 2 * u);
    g.fillStyle = '#fff'; g.fillText(game.o.giant.name.toUpperCase(), w / 2, 28 * u);
    g.fillStyle = '#c48a2c'; g.fillRect(bx - 6 * u, by - 5 * u, bw + 12 * u, bh + 10 * u);
    g.fillStyle = '#1d1b26'; g.fillRect(bx, by, bw, bh);
    const grad = g.createLinearGradient(0, by, 0, by + bh); grad.addColorStop(0, '#ff6b5a'); grad.addColorStop(1, '#a3161a');
    g.fillStyle = grad; g.fillRect(bx, by, bw * k, bh);
  }
  for (const e of ui) {
    const s = now - e.t;
    if (s < 0) continue;
    if (e.kind === 'tap' && s < e.dur + 0.35) {
      const k = Math.min(1, s / e.dur);
      const a = s < 0.12 ? s / 0.12 : s > e.dur + 0.2 ? Math.max(0, 1 - (s - e.dur - 0.2) / 0.15) : 1;
      const x = e.x * (w / game.o.renderer.domElement.clientWidth), y = e.y * (h / game.o.renderer.domElement.clientHeight);
      g.globalAlpha = a;
      g.lineWidth = 5 * u; g.strokeStyle = k >= 0.85 ? '#ffffff' : '#ffe08a';
      g.beginPath(); g.arc(x, y, 35 * u, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 3.5 * u; g.strokeStyle = '#fff';
      g.beginPath(); g.arc(x, y, 35 * u * (1 + 2.2 * (1 - k)), 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 6 * u, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    } else if (e.kind === 'result' && s < 1.1) {
      const inK = Math.min(1, s / 0.12);
      const a = s < 0.85 ? inK : Math.max(0, (1.1 - s) / 0.25);
      const sc = 1.4 - 0.4 * inK;
      g.save(); g.globalAlpha = a; g.translate(w / 2, h * 0.94); g.scale(sc * 0.55, sc * 0.55); g.transform(1, 0, -0.18, 1, 0, 0);
      g.font = `800 ${46 * u}px ${FONT}`;
      g.fillStyle = '#6d3f08'; g.fillText(e.perfect ? 'PERFECT SNAP' : 'SNAP', 0, 4 * u);
      g.fillStyle = '#ffe08a'; g.fillText(e.perfect ? 'PERFECT SNAP' : 'SNAP', 0, 0);
      if (e.combo > 1) { g.font = `800 ${20 * u}px ${FONT}`; g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(`X${e.combo} COMBO`, 200 * u, 2 * u); g.textAlign = 'center'; }
      g.restore();
    } else if (e.kind === 'card' && s < e.dur) {
      const k = s / e.dur, inK = Math.min(1, s / 0.22);
      const a = k < 0.85 ? inK : Math.max(0, (1 - k) / 0.15);
      const sc = 1 + 0.3 * (1 - inK) * (1 - inK);
      // lower left, like the DOM card (hud.ts .card), so it never covers the Titan in the pose shot
      const bw = 520 * u, bh = 60 * u;
      g.save(); g.globalAlpha = a; g.translate(w * 0.04 + bw / 2, h * 0.64 + bh / 2); g.scale(sc, sc);
      const grad = g.createLinearGradient(-bw / 2, 0, bw / 2, 0);
      grad.addColorStop(0, 'rgba(227,176,75,0)'); grad.addColorStop(0.18, 'rgba(227,176,75,0.95)'); grad.addColorStop(0.5, 'rgba(255,224,138,0.95)'); grad.addColorStop(0.82, 'rgba(227,176,75,0.95)'); grad.addColorStop(1, 'rgba(227,176,75,0)');
      g.fillStyle = grad; g.fillRect(-bw / 2, -bh / 2, bw, bh);
      g.transform(1, 0, -0.18, 1, 0, 0);
      g.font = `800 ${46 * u}px ${FONT}`;
      g.fillStyle = '#7a4b10'; g.fillText(e.title.toUpperCase(), 0, 4 * u);
      g.fillStyle = '#fff'; g.fillText(e.title.toUpperCase(), 0, 0);
      g.font = `800 ${17 * u}px ${FONT}`; g.fillStyle = '#fff';
      g.fillText(e.sub.toUpperCase().split('').join(' '), 0, 50 * u);
      g.restore();
    }
  }
  g.restore();
}

export function installRecorder(api: Record<string, unknown>, game: Game, hud: Hud, audio: AudioApi): void {
  const status: RecordStatus = { state: 'idle', frame: 0, seconds: 0, file: '', bytes: 0, video: '', audio: '', error: '' };
  api.recordStatus = status;

  async function run(o: RecordOpts): Promise<RecordStatus> {
    const fps = o.fps ?? 60, name = o.name ?? 'assembly';
    const STEP = 1 / 60, per = Math.max(1, Math.round(60 / fps));
    const src = game.o.renderer.domElement;
    const w = src.width & ~1, h = src.height & ~1;
    const comp = document.createElement('canvas'); comp.width = w; comp.height = h;
    const g = comp.getContext('2d')!;
    const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
    let vcfg: VideoEncoderConfig | null = null;
    for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42001f']) {
      const c: VideoEncoderConfig = { codec, width: w, height: h, bitrate: o.bitrate ?? 10e6, framerate: fps };
      if ((await VideoEncoder.isConfigSupported(c)).supported) { vcfg = c; break; }
    }
    if (!vcfg) throw new Error('no H.264 encoder');
    status.video = vcfg.codec;
    let acfg: AudioEncoderConfig | null = null;
    if (o.audio !== false && typeof AudioEncoder !== 'undefined') {
      for (const codec of ['mp4a.40.2', 'opus']) {
        const c: AudioEncoderConfig = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 };
        try { if ((await AudioEncoder.isConfigSupported(c)).supported) { acfg = c; break; } } catch { /* next */ }
      }
    }
    status.audio = acfg ? acfg.codec : 'none';
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target, fastStart: 'in-memory', firstTimestampBehavior: 'offset',
      video: { codec: 'avc', width: w, height: h, frameRate: fps },
      ...(acfg ? { audio: { codec: acfg.codec.startsWith('mp4a') ? 'aac' as const : 'opus' as const, numberOfChannels: 2, sampleRate: 48000 } } : {}),
    });
    let encErr = '';
    const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { encErr = String(e); } });
    venc.configure(vcfg);

    // record cues, beds and HUD moments with simulation time
    const cues: { t: number; cue: SfxCue; opts?: SfxOpts }[] = [];
    const beds: { t: number; bed: Record<string, number> }[] = [{ t: 0, bed: { harbour: 1, engine: 0, speed: 0, mood: 0 } }];
    const ui: UiEv[] = [];
    let t0 = game.time;
    const A = audio as AudioApi & { setBed?: (b: Record<string, number>) => void };
    const oCue = A.cue, oBed = A.setBed;
    A.cue = (cue, opts) => { cues.push({ t: game.time - t0, cue, opts: opts ? { ...opts } : undefined }); };
    A.setBed = (b) => { beds.push({ t: game.time - t0, bed: { ...b } }); };
    const H = hud as unknown as Record<string, (...a: unknown[]) => void>;
    const oTap = H.showTapRing, oRes = H.showSnapResult, oCard = H.showCard;
    H.showTapRing = function (x, y, s) { ui.push({ t: game.time - t0, kind: 'tap', x: x as number, y: y as number, dur: s as number }); return oTap.call(hud, x, y, s); };
    H.showSnapResult = function (p, c) { ui.push({ t: game.time - t0, kind: 'result', perfect: !!p, combo: (c as number) ?? 0 }); return oRes.call(hud, p, c); };
    H.showCard = function (a, b, s) { ui.push({ t: game.time - t0, kind: 'card', title: String(a), sub: String(b ?? ''), dur: (s as number) ?? 2.6 }); return oCard.call(hud, a, b, s); };
    const I = game.o.input;
    try {
      // the script: drive and fire, SNAP, the assembly, then the Titan walks and strikes
      if (game.mode !== 'drive') game.backToDrive();
      game.squad.place(0, o.z ?? 168, game.o.world.roadHalfWidth, 16);
      game.chase.snap();
      game.tick(STEP); game.render(STEP);
      t0 = game.time;
      const tDrive = o.drive ?? 2.2, tTitan = o.titan ?? 3.8;
      const tSnap = tDrive, tEnd = tDrive + REAL_END + 0.1 + tTitan;
      const frames = Math.round(tEnd * fps);
      status.state = 'video';
      let snapped = false;
      for (let i = 0; i < frames && !encErr; i++) {
        const now = i / fps;
        // input script
        if (now < tSnap) I.setVirtual({ w: true, j: now > 0.4 });
        else if (!snapped) { snapped = true; I.setVirtual({}); game.startAssembly(); const T = (api as { titan?: { autoPerfect?: (b: boolean) => void } }).titan; T?.autoPerfect?.(true); }
        if (game.mode === 'titan') {
          const s = now - (tSnap + REAL_END + 0.1);
          if (s > 0.5 && s < 2.2) I.setVirtual({ w: true }); else I.setVirtual({});
          if (s > 2.3 && s < 2.3 + 1 / fps + 1e-6) I.tap('k');
        }
        for (let k = 0; k < per; k++) game.tick(STEP);
        game.render(STEP);
        g.drawImage(src, 0, 0, w, h);
        overlay(g, w, h, game.time - t0, ui, game);
        const vf = new VideoFrame(comp, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
        venc.encode(vf, { keyFrame: i % (fps * 2) === 0 });
        vf.close();
        status.frame = i + 1; status.seconds = (i + 1) / fps;
        if (i % 4 === 0) await yieldTask();
        while (venc.encodeQueueSize > 8) await yieldTask();
      }
      if (encErr) throw new Error(encErr);
      await venc.flush();
      I.setVirtual({});
      const dur = status.seconds;
      if (acfg) {
        status.state = 'audio';
        const { renderSheet } = await import('../audio');
        const entries = [...beds.map((b) => ({ t: b.t, bed: b.bed })), ...cues.map((c) => ({ t: Math.max(0, c.t), cue: c.cue, opts: c.opts }))].sort((a, b) => a.t - b.t);
        const buf = await renderSheet({ name, duration: dur, entries } as Parameters<typeof renderSheet>[0]);
        let aerr = '';
        const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => { aerr = String(e); } });
        aenc.configure(acfg);
        const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
        const CH = 4800;
        for (let q = 0; q < buf.length && !aerr; q += CH) {
          const n = Math.min(CH, buf.length - q);
          const data = new Float32Array(n * 2);
          data.set(L.subarray(q, q + n), 0); data.set(R.subarray(q, q + n), n);
          const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((q / 48000) * 1e6), data });
          aenc.encode(ad); ad.close();
          if (aenc.encodeQueueSize > 16) await yieldTask();
        }
        if (aerr) throw new Error(aerr);
        await aenc.flush();
      }
      muxer.finalize();
      status.state = 'saving';
      const bytes = target.buffer;
      const res = await fetch('/__save?name=' + encodeURIComponent(name + '.mp4'), { method: 'POST', body: bytes });
      if (!res.ok) throw new Error('save failed ' + res.status);
      status.bytes = bytes.byteLength; status.file = `captures/${name}.mp4`; status.state = 'done';
      return status;
    } finally {
      A.cue = oCue; if (oBed) A.setBed = oBed;
      H.showTapRing = oTap; H.showSnapResult = oRes; H.showCard = oCard;
    }
  }

  api.record = async (o: RecordOpts = {}) => {
    try { return await run(o); } catch (e) { status.state = 'error'; status.error = String((e as Error)?.stack || e); return status; }
  };
}
