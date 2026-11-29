/**
 * The HUD: DOM over the canvas, flat white and gold, bold italic caps. Sized from the canvas (1 em = 10 px at 720 p).
 * Every animation is stepped from `update(dt)` with game time, so captures are deterministic (no CSS keyframes).
 *
 *   hud.setMode('drive' | 'assembly' | 'titan' | 'none')   which gameplay panels show
 *   hud.setActive(i) / setHealth(i, k) / setSnap(k) / setGiant(name, k)
 *   hud.showTapRing(x, y, seconds)   closing ring at canvas px (x, y): shrinks onto the target in `seconds`
 *   hud.showSnapResult(perfect, combo)   "PERFECT SNAP" (or "SNAP") flash with a combo count
 *   hud.showCard(title, subtitle, seconds?)   big name card     hud.setLetterbox(on) / letterboxK
 */
import { MACHINES, type MachineId } from '../core/types';
import { paintCss, paintDarkCss, portraitSvg } from './icons';

export type HudMode = 'drive' | 'assembly' | 'titan' | 'none';

const CSS = /* css */ `
.hud { position: absolute; left: 0; top: 0; overflow: hidden; pointer-events: none; user-select: none;
  font-family: "Avenir Next", "Avenir Next Condensed", Futura, "Helvetica Neue", Arial, sans-serif; font-weight: 800;
  font-style: italic; text-transform: uppercase; color: #fff; --gold: #e3b04b; --gold2: #ffe08a; --ink: #15161d; }
.hud * { box-sizing: border-box; }
.hud .txt { text-shadow: 0 0.15em 0 rgba(20,14,30,0.55), 0 0 0.6em rgba(20,14,30,0.45); letter-spacing: 0.06em; }
.hud .panel { position: absolute; transition: none; }
/* giant */
.hud .giant { top: 1.4em; left: 50%; width: 52em; margin-left: -26em; text-align: center; }
.hud .giant .name { font-size: 2.2em; line-height: 1; margin-bottom: 0.25em; }
.hud .gbar { position: relative; height: 2.4em; padding: 0.45em 1.6em;
  background: linear-gradient(#ffe7a3, #c48a2c); clip-path: polygon(1.2em 0, calc(100% - 1.2em) 0, 100% 50%, calc(100% - 1.2em) 100%, 1.2em 100%, 0 50%); }
.hud .gbar .well { position: relative; height: 100%; background: #1d1b26; clip-path: polygon(0.6em 0, calc(100% - 0.6em) 0, 100% 50%, calc(100% - 0.6em) 100%, 0.6em 100%, 0 50%); }
.hud .gbar .fill { position: absolute; left: 0; top: 0; bottom: 0; background: linear-gradient(#ff6b5a, #e0281e 55%, #a3161a); }
.hud .gbar .lag { position: absolute; left: 0; top: 0; bottom: 0; background: #fff3d6; }
.hud .giant .tick { position: absolute; top: 2.95em; width: 5em; height: 0.35em; background: var(--gold); }
/* machines */
.hud .crew { left: 2em; bottom: 1.8em; display: flex; gap: 0.7em; align-items: flex-end; }
.hud .mach { width: 6.4em; text-align: center; position: relative; }
.hud .port { position: relative; width: 6.4em; height: 6.4em; border-radius: 50%; border: 0.42em solid var(--gold);
  box-shadow: 0 0 0 0.18em var(--ink), 0 0.3em 0.6em rgba(10,8,20,0.5); overflow: hidden; }
.hud .port svg { position: absolute; left: 8%; top: 8%; width: 84%; height: 84%; }
.hud .mach .hp { margin: 0.5em auto 0; width: 5.6em; height: 0.8em; border-radius: 0.45em; background: #1d1b26; border: 0.15em solid var(--gold); overflow: hidden; }
.hud .mach .hp i { display: block; height: 100%; background: linear-gradient(#a6f27a, #3fb83a); }
.hud .mach .key { position: absolute; right: -0.2em; top: -0.2em; width: 2.1em; height: 2.1em; border-radius: 50%; background: var(--ink);
  border: 0.2em solid var(--gold); font-size: 1em; line-height: 1.75em; font-style: normal; }
.hud .mach.on .port { border-color: #fff; box-shadow: 0 0 0 0.2em var(--gold2), 0 0 1.4em 0.3em rgba(255,224,138,0.75); }
.hud .mach.on .key { background: var(--gold); color: var(--ink); border-color: #fff; }
/* snap meter */
.hud .snap { left: 50%; bottom: 2em; width: 40em; margin-left: -20em; text-align: center; }
.hud .snap .label { position: relative; display: inline-block; font-size: 2.3em; line-height: 1; padding: 0 1.4em; margin-bottom: 0.2em; }
.hud .snap .label:before, .hud .snap .label:after { content: ''; position: absolute; top: 50%; width: 1.1em; height: 0.14em; background: var(--gold); }
.hud .snap .label:before { left: 0; } .hud .snap .label:after { right: 0; }
.hud .meter { position: relative; height: 3.6em; padding: 0.55em 1.6em; background: linear-gradient(#ffe7a3, #b9802a);
  clip-path: polygon(1.6em 0, 100% 0, calc(100% - 1.6em) 100%, 0 100%); }
.hud .meter .segs { display: flex; gap: 0.45em; height: 100%; padding: 0.35em 0.6em; background: #1d1b26;
  clip-path: polygon(0.9em 0, 100% 0, calc(100% - 0.9em) 100%, 0 100%); }
.hud .meter .seg { flex: 1; position: relative; transform: skewX(-24deg); background: #3a3446; overflow: hidden; }
.hud .meter .seg i { position: absolute; left: 0; top: 0; bottom: 0; background: linear-gradient(#fff6c9, #ffd24d 45%, #e59a16); }
.hud .meter .glow { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 50%, rgba(255,250,210,0.95), rgba(255,210,90,0) 70%); opacity: 0; }
.hud .snap.full .label { color: var(--gold2); }
/* first-seconds objective, the big "press Enter" call and the giant marker */
.hud .snap .hint { font-size: 1.7em; letter-spacing: 0.08em; margin-bottom: 0.45em; color: #fff; opacity: 0; }
.hud .snap .hint em { color: var(--gold2); font-style: inherit; }
.hud .call { position: absolute; left: 0; right: 0; top: 34%; text-align: center; opacity: 0; }
.hud .call .big { font-size: 5em; line-height: 1; color: var(--gold2); text-shadow: 0 0.07em 0 #6d3f08, 0 0 0.5em rgba(255,200,80,0.7); }
.hud .call .big b { display: inline-block; padding: 0.05em 0.45em 0.1em; margin-right: 0.3em; border-radius: 0.5em; background: rgba(21,22,29,0.85);
  border: 0.08em solid var(--gold); color: #fff; font-style: normal; }
.hud .mark { position: absolute; width: 0; height: 0; opacity: 0; }
.hud .mark .chev { position: absolute; left: -1.1em; top: -2.6em; width: 2.2em; height: 1.6em; background: var(--gold2);
  clip-path: polygon(0 0, 50% 55%, 100% 0, 100% 35%, 50% 100%, 0 35%); filter: drop-shadow(0 0 0.3em rgba(20,14,30,0.8)); }
.hud .mark .lbl { position: absolute; left: -10em; width: 20em; top: -4.6em; text-align: center; font-size: 1.3em; letter-spacing: 0.1em; }
/* key prompts */
.hud .keys { right: 2.2em; bottom: 2.4em; display: flex; flex-direction: column; align-items: flex-end; gap: 0.9em; }
.hud .keys .row { display: flex; gap: 1.8em; }
.hud .kp { display: flex; align-items: center; gap: 0.6em; font-size: 1.9em; }
.hud .kp b { width: 1.9em; height: 1.9em; border-radius: 50%; background: rgba(21,22,29,0.82); border: 0.12em solid var(--gold);
  display: inline-flex; align-items: center; justify-content: center; font-size: 0.85em; font-style: normal; color: #fff; }
.hud .kp.small { font-size: 1.25em; opacity: 0.9; }
.hud .kp.snapkey b, .hud .kp.wide b { width: auto; padding: 0 0.6em; border-radius: 1em; }
.hud .kp.snapkey { color: var(--gold2); opacity: 0; }
/* cinematic layer */
.hud .lb { position: absolute; left: 0; right: 0; height: 0; background: #07070b; }
.hud .lb.t { top: 0; } .hud .lb.b { bottom: 0; }
.hud .card { position: absolute; left: 4%; right: auto; top: 64%; text-align: left; opacity: 0; transform-origin: 0 50%; }
.hud .card .bar { display: inline-block; padding: 0.35em 1.4em 0.4em; background: linear-gradient(90deg, rgba(227,176,75,0), rgba(227,176,75,0.95) 18%, rgba(255,224,138,0.95) 50%, rgba(227,176,75,0.95) 82%, rgba(227,176,75,0)); }
.hud .card .title { font-size: 4.6em; line-height: 1; color: #fff; letter-spacing: 0.05em; text-shadow: 0 0.06em 0 #7a4b10, 0 0 0.4em rgba(80,40,0,0.5); }
.hud .card .sub { margin-top: 0.5em; padding-left: 1.2em; font-size: 1.4em; letter-spacing: 0.3em; color: #fff; }
.hud .tap { position: absolute; width: 0; height: 0; opacity: 0; }
.hud .tap .ring, .hud .tap .target { position: absolute; left: 0; top: 0; border-radius: 50%; transform: translate(-50%, -50%); }
.hud .tap .target { width: 7em; height: 7em; border: 0.5em solid var(--gold2); box-shadow: 0 0 0 0.18em var(--ink), inset 0 0 0 0.18em var(--ink), 0 0 1.2em rgba(255,224,138,0.8); }
.hud .tap .ring { width: 7em; height: 7em; border: 0.35em solid #fff; box-shadow: 0 0 0.8em rgba(255,255,255,0.9); }
.hud .tap .dot { position: absolute; left: 0; top: 0; width: 1.2em; height: 1.2em; border-radius: 50%; background: #fff; transform: translate(-50%, -50%); }
.hud .result { position: absolute; left: 0; right: 0; bottom: 3.2%; height: 6%; display: flex; align-items: center; justify-content: center;
  gap: 0.8em; opacity: 0; transform-origin: 50% 50%; }
.hud .result .big { font-size: 2.6em; line-height: 1; color: var(--gold2); text-shadow: 0 0.07em 0 #6d3f08, 0 0 0.4em rgba(255,200,80,0.6); }
.hud .result .combo { font-size: 1.6em; letter-spacing: 0.12em; }
`;

const h = (tag: string, cls = '', html = ''): HTMLElement => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };

interface Fade { el: HTMLElement; t: number; dur: number }

export class Hud {
  readonly root: HTMLElement;
  private mode: HudMode = 'drive';
  private panels: Record<'giant' | 'crew' | 'snap' | 'keys', HTMLElement>;
  private machs: HTMLElement[] = [];
  private hp: HTMLElement[] = [];
  private segs: HTMLElement[] = [];
  private gFill: HTMLElement; private gLag: HTMLElement; private gName: HTMLElement;
  private meterGlow: HTMLElement; private snapKey: HTMLElement;
  private hint: HTMLElement; private call: HTMLElement; private mark: HTMLElement; private markLbl: HTMLElement;
  /** Seconds in the current drive session (the objective line shows for the first few). */
  private driveT = 0; private callT = -1; private wasFull = false; private markOn = false;
  private blastKey: HTMLElement; private driveRow: HTMLElement; private titanRow: HTMLElement;
  private lbT: HTMLElement; private lbB: HTMLElement;
  private card: HTMLElement; private cardTitle: HTMLElement; private cardSub: HTMLElement;
  private tap: HTMLElement; private tapRing: HTMLElement; private tapTarget: HTMLElement;
  private result: HTMLElement; private resultBig: HTMLElement; private resultCombo: HTMLElement;
  private snap = 0; private shownSnap = 0; private giantK = 1; private lagK = 1;
  private time = 0;
  private lbTarget = 0;
  /** Letterbox amount 0..1 (eased toward the target set by setLetterbox; may be written directly). */
  letterboxK = 0;
  private cardF: Fade | null = null; private tapF: Fade | null = null; private resF: Fade | null = null;
  private scale = 1;

  constructor(parent: HTMLElement) {
    if (!document.getElementById('snap-hud-css')) { const s = h('style'); s.id = 'snap-hud-css'; s.textContent = CSS; document.head.appendChild(s); }
    const R = (this.root = h('div', 'hud'));
    parent.appendChild(R);

    const giant = h('div', 'panel giant');
    this.gName = h('div', 'name txt', 'GIANT');
    const gbar = h('div', 'gbar'), well = h('div', 'well');
    this.gLag = h('i', 'lag'); this.gFill = h('i', 'fill');
    well.append(this.gLag, this.gFill); gbar.append(well); giant.append(this.gName, gbar);

    const crew = h('div', 'panel crew');
    MACHINES.forEach((id: MachineId, i) => {
      const m = h('div', 'mach');
      const port = h('div', 'port', portraitSvg(id));
      port.style.background = `radial-gradient(circle at 50% 38%, #fff6e0 0%, ${paintCss(id)} 34%, ${paintDarkCss(id)} 78%, #241c2e 100%)`;
      const hp = h('div', 'hp'); const bar = h('i'); hp.append(bar);
      m.append(port, hp, h('div', 'key', String(i + 1)));
      crew.append(m); this.machs.push(m); this.hp.push(bar);
    });

    const snap = h('div', 'panel snap');
    const meter = h('div', 'meter'), segs = h('div', 'segs');
    for (let i = 0; i < 10; i++) { const s = h('div', 'seg'); const f = h('i'); s.append(f); segs.append(s); this.segs.push(f); }
    this.meterGlow = h('div', 'glow');
    meter.append(segs, this.meterGlow);
    this.hint = h('div', 'hint txt', 'Blast the giant <em>(J)</em> to charge SNAP');
    snap.append(this.hint, h('div', 'label txt', 'Snap'), meter);
    this.call = h('div', 'call', '<div class="big txt"><b>Enter</b>Snap!</div>');
    this.mark = h('div', 'mark', '<div class="lbl txt"></div><div class="chev"></div>');
    this.markLbl = this.mark.firstElementChild as HTMLElement;

    const keys = h('div', 'panel keys');
    this.snapKey = h('div', 'kp snapkey txt', '<b>Enter</b>Snap!');
    const row = h('div', 'row');
    this.blastKey = h('div', 'kp txt', '<b>J</b>Blast');
    row.append(this.blastKey, h('div', 'kp txt', '<b>K</b>Strike'));
    // drive and titan have their own second row (the Titan has no hop or camera, and Enter scatters it)
    this.driveRow = h('div', 'row');
    this.driveRow.append(h('div', 'kp small txt', '<b>␣</b>Hop'), h('div', 'kp small txt', '<b>C</b>Camera'));
    this.titanRow = h('div', 'row');
    this.titanRow.append(h('div', 'kp small wide txt', '<b>W/S</b>Walk'), h('div', 'kp small wide txt', '<b>A/D</b>Turn'), h('div', 'kp small wide txt', '<b>Enter</b>Scatter'));
    keys.append(this.snapKey, row, this.driveRow, this.titanRow);

    this.lbT = h('div', 'lb t'); this.lbB = h('div', 'lb b');
    this.card = h('div', 'card'); const bar = h('div', 'bar');
    this.cardTitle = h('div', 'title txt'); this.cardSub = h('div', 'sub txt');
    bar.append(this.cardTitle); this.card.append(bar, this.cardSub);
    this.tap = h('div', 'tap');
    this.tapTarget = h('div', 'target'); this.tapRing = h('div', 'ring');
    this.tap.append(this.tapTarget, this.tapRing, h('div', 'dot'));
    this.result = h('div', 'result');
    this.resultBig = h('div', 'big txt'); this.resultCombo = h('div', 'combo txt');
    this.result.append(this.resultBig, this.resultCombo);

    this.panels = { giant, crew, snap, keys };
    R.append(this.mark, giant, crew, snap, keys, this.call, this.lbT, this.lbB, this.card, this.tap, this.result);
    for (let i = 0; i < 5; i++) this.setHealth(i, 1);
    this.setActive(0);
    this.setGiant('', 1);
  }

  /** Place and size the HUD over the canvas (CSS px). */
  resize(w: number, hgt: number, left = 0, top = 0): void {
    this.scale = Math.min(w / 1280, hgt / 720);
    Object.assign(this.root.style, { width: `${w}px`, height: `${hgt}px`, left: `${left}px`, top: `${top}px`, fontSize: `${10 * this.scale}px` });
  }

  setMode(m: HudMode): void {
    if (m === 'drive' && this.mode !== 'drive') this.driveT = 0;
    this.mode = m;
    const show = (el: HTMLElement, on: boolean) => { el.style.display = on ? '' : 'none'; };
    show(this.panels.giant, m === 'drive' || m === 'titan');
    show(this.panels.crew, m === 'drive');
    show(this.panels.snap, m === 'drive');
    show(this.panels.keys, m === 'drive' || m === 'titan');
    show(this.driveRow, m !== 'titan');
    show(this.titanRow, m === 'titan');
    this.blastKey.innerHTML = m === 'titan' ? '<b>J</b>Arm weapons' : '<b>J</b>Blast';
  }
  getMode(): HudMode { return this.mode; }
  setActive(i: number): void { this.machs.forEach((m, k) => m.classList.toggle('on', k === i)); }
  setHealth(i: number, k: number): void { if (this.hp[i]) this.hp[i].style.width = `${Math.round(Math.max(0, Math.min(1, k)) * 100)}%`; }
  setSnap(k: number): void { this.snap = Math.max(0, Math.min(1, k)); }
  /** Marker over the giant at canvas px (x, y) with its distance in metres; on = false hides it. */
  setMarker(on: boolean, x = 0, y = 0, metres = 0): void {
    this.markOn = on;
    if (!on) return;
    this.mark.style.left = `${x.toFixed(1)}px`; this.mark.style.top = `${y.toFixed(1)}px`;
    const txt = `Giant ${Math.round(metres / 10) * 10} m`;
    if (this.markLbl.textContent !== txt) this.markLbl.textContent = txt;
  }
  setGiant(name: string, k: number): void {
    if (name && this.gName.textContent !== name) this.gName.textContent = name;
    this.giantK = Math.max(0, Math.min(1, k));
  }
  setLetterbox(on: boolean | number): void { this.lbTarget = typeof on === 'number' ? on : on ? 1 : 0; }

  /** A closing ring at canvas px (x, y) that reaches the target circle after `seconds`. */
  showTapRing(x: number, y: number, seconds: number): void {
    this.tap.style.left = `${x}px`; this.tap.style.top = `${y}px`;
    this.tapF = { el: this.tap, t: 0, dur: Math.max(0.05, seconds) };
  }
  hideTapRing(): void { this.tapF = null; this.tap.style.opacity = '0'; }
  /** Result flash after a dock: "PERFECT SNAP" (perfect) or "SNAP", with "x{combo} COMBO" when combo > 1. */
  showSnapResult(perfect: boolean, combo = 0): void {
    this.resultBig.textContent = perfect ? 'Perfect Snap' : 'Snap';
    this.resultCombo.textContent = combo > 1 ? `x${combo} combo` : '';
    this.resF = { el: this.result, t: 0, dur: 0.85 };
    this.hideTapRing();
  }
  /** Big name card, e.g. showCard('Five-Star Titan', 'Vanguard formation'). */
  showCard(title: string, subtitle = '', seconds = 2.6): void {
    this.cardTitle.textContent = title; this.cardSub.textContent = subtitle;
    this.cardF = { el: this.card, t: 0, dur: seconds };
  }
  hideCard(): void { this.cardF = null; this.card.style.opacity = '0'; }

  update(dt: number): void {
    this.time += dt;
    // giant bar, with a pale lag segment that catches up
    this.lagK = this.lagK > this.giantK ? Math.max(this.giantK, this.lagK - dt * 0.25) : this.giantK;
    this.gFill.style.width = `${(this.giantK * 100).toFixed(2)}%`;
    this.gLag.style.width = `${(this.lagK * 100).toFixed(2)}%`;
    // snap meter, eased and segmented
    this.shownSnap += (this.snap - this.shownSnap) * Math.min(1, dt * 10);
    const v = this.shownSnap * 10;
    for (let i = 0; i < 10; i++) this.segs[i].style.width = `${(Math.max(0, Math.min(1, v - i)) * 100).toFixed(1)}%`;
    const full = this.snap >= 1;
    const pulse = full ? 0.55 + 0.45 * Math.sin(this.time * 7) : 0;
    this.meterGlow.style.opacity = full ? (0.35 + 0.4 * pulse).toFixed(3) : '0';
    this.panels.snap.classList.toggle('full', full);
    this.snapKey.style.opacity = full ? '1' : '0';
    this.snapKey.style.transform = full ? `scale(${(1 + 0.06 * pulse).toFixed(3)})` : '';
    // objective line for the first seconds of each drive session; the big call for 2.2 s when the meter fills
    if (this.mode === 'drive') this.driveT += dt;
    const hintK = this.mode === 'drive' && !full ? Math.min(1, this.driveT / 0.4) * Math.max(0, Math.min(1, (12 - this.driveT) / 0.6)) : 0;
    this.hint.style.opacity = hintK.toFixed(3);
    if (full && !this.wasFull && this.mode === 'drive') this.callT = 0;
    this.wasFull = full;
    if (this.callT >= 0) {
      this.callT += dt;
      const c = this.callT, on = this.mode === 'drive' && full && c < 2.2;
      this.call.style.opacity = on ? (Math.min(1, c / 0.12) * Math.min(1, (2.2 - c) / 0.3)).toFixed(3) : '0';
      this.call.style.transform = `scale(${(1 + 0.25 * Math.max(0, 1 - c / 0.18) + 0.05 * pulse).toFixed(3)})`;
      if (!on) this.callT = -1;
    }
    this.mark.style.opacity = this.markOn && this.mode === 'drive' ? '0.9' : '0';
    // letterbox
    this.letterboxK += (this.lbTarget - this.letterboxK) * Math.min(1, dt * 6);
    const lb = `${(this.letterboxK * 12).toFixed(2)}%`;
    this.lbT.style.height = lb; this.lbB.style.height = lb;
    // card: slam in (scale down from 1.3), hold, fade
    if (this.cardF) {
      const f = this.cardF; f.t += dt;
      const k = f.t / f.dur;
      const inK = Math.min(1, f.t / 0.22);
      const s = 1 + 0.3 * (1 - inK) * (1 - inK);
      this.card.style.opacity = (k < 0.85 ? inK : Math.max(0, (1 - k) / 0.15)).toFixed(3);
      this.card.style.transform = `scale(${s.toFixed(3)})`;
      if (f.t >= f.dur) this.hideCard();
    }
    // tap ring: shrinks from 3x onto the target; stays a beat after, then fades
    if (this.tapF) {
      const f = this.tapF; f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      const s = 1 + 2.2 * (1 - k);
      this.tapRing.style.transform = `translate(-50%, -50%) scale(${s.toFixed(3)})`;
      const hot = k >= 1 ? 1 : Math.max(0, (k - 0.85) / 0.15);
      this.tapTarget.style.borderColor = hot > 0 ? '#ffffff' : '';
      this.tap.style.opacity = (f.t < 0.12 ? f.t / 0.12 : f.t > f.dur + 0.2 ? Math.max(0, 1 - (f.t - f.dur - 0.2) / 0.15) : 1).toFixed(3);
      if (f.t > f.dur + 0.35) this.hideTapRing();
    }
    if (this.resF) {
      const f = this.resF; f.t += dt;
      const inK = Math.min(1, f.t / 0.12);
      const s = 1.15 - 0.15 * inK + 0.03 * Math.max(0, 1 - f.t / 0.4) * Math.sin(f.t * 40);
      this.result.style.opacity = (f.t < f.dur - 0.25 ? inK : Math.max(0, (f.dur - f.t) / 0.25)).toFixed(3);
      this.result.style.transform = `scale(${s.toFixed(3)})`;
      if (f.t >= f.dur) { this.resF = null; this.result.style.opacity = '0'; }
    }
  }
}
