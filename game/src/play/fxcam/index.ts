/**
 * fx + camera + audio for level 1 (play.html). createFxCam(ctx): FxCamLike.
 * Gameplay owners only emit (src/play/events.ts); this folder listens and makes every effect, sound and camera move:
 *   cam.ts      the camera (chase, call drive, combine director from ctx.planInfo, strike, breach, win, cam=wide)
 *   index.ts    event -> effect + sound wiring, tracers, missile salvo, beds, post (bloom, ink, cold grade, damage vignette)
 * ART RULE: molten orange (EMBER_ORANGE) is used ONLY for the Ridgeback, its tremor line, tell glow, breach glow, core and
 * the brief glint of a shell on its slag. Machine effects use white, steel blue or the machine's own colour.
 */
import * as THREE from 'three';
import { STREAK, GLOW, type Proto } from '../../fx/particles';
import type { SfxCue, SfxOpts } from '../../core/types';
import type { TrailHandle } from '../../fx/ribbons';
import type { FxCamLike, MachineId, PlayCtx, Site } from '../types';
import { PlayCam } from './cam';

/** effect colours per machine (no orange: Behemoth is a cold red, Phoenix a yellow gold) */
export const UNIT_FX: Record<MachineId, number> = {
  KITSUNE: 0x5a8cff, BEHEMOTH: 0xe03a4e, LADON: 0x3fd497, PHOENIX: 0xffd640, ASPIDOCHELONE: 0xa585ff,
};
const PREFIX_UNIT: Record<string, MachineId> = { kit: 'KITSUNE', beh: 'BEHEMOTH', lad: 'LADON', phx: 'PHOENIX', asp: 'ASPIDOCHELONE' };
const EMBER_ORANGE = 0xff7418;
const STEEL = 0xcfe4ff;
const WHITE = 0xffffff;
const DUST = 0x8d8b92, SPOIL = 0x6e655e, ASH = 0x4a474d, SMOKE = 0x2c2b30;
const WEAPON_CUE: Record<MachineId, SfxCue> = { KITSUNE: 'pl.gun', BEHEMOTH: 'pl.mortar', LADON: 'pl.grab', PHOENIX: 'pl.chin', ASPIDOCHELONE: 'pl.cannon' };

const _c = new THREE.Color();
function col(P: Proto, hex: number, k: number, which: 0 | 1): void {
  _c.set(hex);
  if (which === 0) { P.r0 = _c.r * k; P.g0 = _c.g * k; P.b0 = _c.b * k; } else { P.r1 = _c.r * k; P.g1 = _c.g * k; P.b1 = _c.b * k; }
}
const unitOfKey = (key: string): MachineId => PREFIX_UNIT[key.slice(0, 3)] ?? 'ASPIDOCHELONE';

interface Missile { on: boolean; delay: number; t: number; pos: THREE.Vector3; vel: THREE.Vector3; to: THREE.Vector3; trail: TrailHandle | null; src: () => THREE.Vector3 }
interface Boost { trail: TrailHandle; left: number }

export function createFxCam(ctx: PlayCtx): FxCamLike {
  const { fx, events: E } = ctx;
  const cam = new PlayCam(ctx);
  const wide = cam.wide, manual = ctx.flags.get('manual') === '1';
  /** cam=wide keeps the call and the build free of blur kicks too (it is the pass-through check view) */
  const calm = (): boolean => wide && (cam.mode === 'build' || cam.mode === 'call');
  const radial = (k: number, at: THREE.Vector3): void => { if (!calm()) fx.post.radial(k, at); };
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), camRight = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  let postDirty = true, vig = 0, guardOn = false, guardTick = 0, tellLeft = 0, tellTick = 0, tellKind = '', deathT = -1, chargeTick = 0;
  let bedTick = 0, sndBudget = 0, coverSnd = 0, lastPhase = '', lockIdx = 0, heatBand = 0;
  const tellAt = new THREE.Vector3(), deathAt = new THREE.Vector3();
  const boosts: Boost[] = [];

  // ---------------------------------------------------------------------------------------------- sound helpers
  /** play a cue placed in the world: pan from the camera's right vector, gain falls with distance */
  function snd(cue: SfxCue, at: THREE.Vector3 | null, o: SfxOpts = {}): void {
    if (at) {
      const c = ctx.camera;
      v3.subVectors(at, c.position);
      const d = v3.length();
      camRight.setFromMatrixColumn(c.matrixWorld, 0);
      o.pan = d > 1 ? Math.max(-0.8, Math.min(0.8, v3.dot(camRight) / d)) : 0;
      o.gain = (o.gain ?? 1) * Math.max(0.22, Math.min(1, 1.25 - d / 260));
    }
    ctx.cue(cue, o);
  }
  /** for fast repeated cues: at most ~14 a second overall */
  function sndLimited(cue: SfxCue, at: THREE.Vector3 | null, o: SfxOpts = {}): void {
    if (sndBudget <= 0) return;
    sndBudget -= 1;
    snd(cue, at, o);
  }

  // ---------------------------------------------------------------------------------------------- effect helpers
  /** a straight tracer streak from `from` to `to` */
  function tracer(from: THREE.Vector3, to: THREE.Vector3, color: number, k = 1, speed = 280, width = 0.28): void {
    v1.subVectors(to, from); const L = v1.length(); if (L < 0.5) return;
    v1.multiplyScalar(speed / L);
    const P = fx.glow.proto;
    P.kind = STREAK; P.drag = 0; P.grav = 0; P.bounce = 0; P.lift = 0; P.fadeIn = 0; P.fadePow = 6; P.alpha = 1; P.bias = 0.4;
    P.spin = 0; P.rot = 0; P.sizePow = 1; P.stretch = 0.022; P.life = L / speed; P.size0 = width; P.size1 = width * 0.8; P.seed = 0.5;
    col(P, color, 2.6 * k, 0); col(P, WHITE, 1.6 * k, 1);
    fx.glow.emit(from.x, from.y, from.z, v1.x, v1.y, v1.z);
  }
  /** a lobbed shell (mortars): a glowing ball on a ballistic arc landing at `to` */
  function lob(from: THREE.Vector3, to: THREE.Vector3, color: number): void {
    const g = 30, dx = to.x - from.x, dz = to.z - from.z, dy = to.y - from.y;
    const T = Math.max(0.6, Math.hypot(dx, dz) / 55 + 0.35);
    const P = fx.glow.proto;
    P.kind = GLOW; P.drag = 0; P.grav = g; P.bounce = 0; P.lift = 0; P.fadeIn = 0; P.fadePow = 8; P.alpha = 1; P.bias = 0.3; P.stretch = 0;
    P.life = T; P.size0 = 0.9; P.size1 = 0.7; P.sizePow = 1; P.seed = 0.3;
    col(P, color, 2.4, 0); col(P, WHITE, 1.4, 1);
    fx.glow.emit(from.x, from.y, from.z, dx / T, (dy + 0.5 * g * T * T) / T, dz / T);
  }
  function muzzle(at: THREE.Vector3, dir: THREE.Vector3, color: number, k: number): void {
    fx.glint(at, { size: 1.6 + 2.2 * k, color: 0xf2f6ff, intensity: 2 + 2 * k, life: 0.07 });
    fx.sparks(at, dir, { count: Math.round(3 + 6 * k), speed: 16 + 14 * k, spread: 0.35, size: 0.12, life: 0.18, gravity: 4, color: 0xf4f8ff, color2: color, bounce: false });
  }
  /** a shell on the Ridgeback's slag: dark chips and a brief orange glint (the only non-Ember orange is this glint) */
  function slagHit(at: THREE.Vector3, k: number, core: boolean): void {
    fx.debris(at, { count: Math.round(2 + 4 * k), speed: 7 + 6 * k, size: 0.35 + 0.3 * k, life: 1.0, color: 0x2a2630 });
    fx.glint(at, { size: 1.4 + 2 * k, color: core ? 0xffa040 : EMBER_ORANGE, intensity: core ? 4 : 2.2, life: 0.1 });
    if (k > 0.5) fx.dust(at, { radius: 1.6 + 2 * k, count: 5, life: 0.9, color: ASH });
  }
  function groundAt(at: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 { return out.set(at.x, ctx.level.groundY(at.x, at.z), at.z); }
  function shake(amount: number, at: THREE.Vector3 | null): void {
    let k = 1;
    if (at) { const d = at.distanceTo(ctx.camera.position); k = Math.max(0, Math.min(1, 1.3 - d / 180)); }
    if (k > 0) cam.shake(amount * k);
  }
  function hitStop(sec: number): void { if (!calm()) ctx.director.hitStop(sec, 0.05); }

  // ---------------------------------------------------------------------------------------------- missiles (nine-tail salvo)
  const missiles: Missile[] = [];
  for (let i = 0; i < 18; i++) {
    const m: Missile = { on: false, delay: 0, t: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), to: new THREE.Vector3(), trail: null, src: () => m.pos };
    missiles.push(m);
  }
  function salvo(at: THREE.Vector3, to: THREE.Vector3): void {
    let n = 0;
    for (const m of missiles) {
      if (m.on) continue;
      m.on = true; m.delay = n * 0.07; m.t = 0;
      m.pos.copy(at); m.pos.y += 1.2;
      const a = (n - 4) * 0.22;
      m.vel.set(Math.sin(a) * 8, 26 + (n % 3) * 3, Math.cos(a) * 4);
      m.to.set(to.x + fx.rng.range(-5, 5), to.y + fx.rng.range(-1, 2), to.z + fx.rng.range(-5, 5));
      m.trail = null;
      if (++n >= 9) break;
    }
  }
  function updateMissiles(dt: number): void {
    for (const m of missiles) {
      if (!m.on) continue;
      if (m.delay > 0) { m.delay -= dt; if (m.delay <= 0) { m.trail = fx.trail(m.src, { color: UNIT_FX.KITSUNE, width: 0.5, length: 0.35, intensity: 2.5, hot: 0.6 }); sndLimited('pl.missile', m.pos); } continue; }
      m.t += dt;
      v1.subVectors(m.to, m.pos); const L = v1.length();
      const speed = 60 + 80 * Math.min(1, m.t);
      v1.multiplyScalar(speed / Math.max(0.01, L));
      m.vel.lerp(v1, 1 - Math.exp(-dt * (2 + 6 * m.t)));
      m.pos.addScaledVector(m.vel, dt);
      if (L < 3 || m.t > 3 || m.pos.y < ctx.level.groundY(m.pos.x, m.pos.z)) {
        m.on = false; m.trail?.stop(); m.trail = null;
        fx.sparks(m.pos, UP, { count: 16, speed: 18, spread: 1.4, size: 0.18, life: 0.5, color: STEEL, color2: UNIT_FX.KITSUNE });
        fx.dust(groundAt(m.pos, v2), { radius: 3, count: 7, life: 1.2, color: DUST });
        fx.debris(m.pos, { count: 3, speed: 8, size: 0.4, color: 0x2a2630 });
        sndLimited('pl.slag', m.pos, { size: 0.6 });
      }
    }
  }

  // ---------------------------------------------------------------------------------------------- post look
  function applyPost(): void {
    const p = fx.post;
    p.ink(true, 0x0a0c12);
    p.bloomLevel(0.6, 1.15, 0.5);
    p.tint(0x7d9cc9, 0.14, true);  // cold night grade
    p.saturation(0.88);
    p.vignette(0.18);
    p.letterbox(0, true);
    postDirty = false;
  }

  // ---------------------------------------------------------------------------------------------- events
  E.on('phase', (e) => {
    lastPhase = e.phase;
    if (e.phase === 'call') { cam.call(ctx.game.site.pos); lockIdx = 0; }
    if (e.phase === 'start' || e.phase === 'approach' || e.phase === 'fight') fx.post.letterbox(0);
    bedTick = 0;
  });
  E.on('fire', (e) => {
    const c = UNIT_FX[e.from], k = Math.max(0.2, Math.min(1, e.power));
    v2.subVectors(e.to, e.at).normalize();
    muzzle(e.at, v2, c, k);
    if (e.from === 'BEHEMOTH') lob(e.at, e.to, c);
    else if (e.from === 'PHOENIX') { tracer(e.at, e.to, c, 0.9, 300, 0.18); v3.copy(e.to).addScaledVector(v2, -3); tracer(e.at, v3, c, 0.7, 300, 0.16); }
    else if (e.from === 'LADON') fx.sparks(e.to, v2.negate(), { count: 10, speed: 14, spread: 1, size: 0.16, life: 0.35, color: STEEL, color2: c });
    else tracer(e.at, e.to, c, 0.6 + 0.6 * k, e.from === 'ASPIDOCHELONE' ? 220 : 300, e.from === 'ASPIDOCHELONE' ? 0.55 : 0.26);
    if (e.from === 'ASPIDOCHELONE') { fx.steam(e.at, v2.set(0, 0.4, 0).add(v1.subVectors(e.to, e.at).normalize()), { count: 5, speed: 6, size: 1.4, life: 1.2, color: 0x8e8e98 }); fx.light(e.at, { color: c, intensity: 60, range: 18, life: 0.12 }); }
    sndLimited(WEAPON_CUE[e.from], e.at, { gain: e.from === ctx.game.active ? 1 : 0.6 });
  });
  E.on('hit', (e) => {
    const k = Math.max(0.15, Math.min(1, e.amount / 20));
    slagHit(e.at, k, e.core);
    if (e.core) fx.ring(e.at, { radius: 3 + 3 * k, color: EMBER_ORANGE, life: 0.3, intensity: 2.5 });
    sndLimited('pl.slag', e.at, { size: k, gain: 0.8 });
    if (e.from === 'CHIMERA') shake(0.08, e.at);
  });
  E.on('damage', (e) => {
    const k = Math.max(0.2, Math.min(1, e.amount / 30));
    fx.sparks(e.at, UP, { count: Math.round(8 + 16 * k), speed: 16, spread: 1.4, size: 0.16, life: 0.5, color: STEEL, color2: 0x6a7f9f });
    snd('pl.metal', e.at, { size: k });
    const mine = e.to === 'CHIMERA' || e.to === ctx.game.active;
    if (mine) { vig = Math.min(0.75, vig + 0.25 + 0.4 * k); shake(0.25 + 0.4 * k, null); if (k > 0.6) hitStop(0.06); }
  });
  E.on('disabled', (e) => {
    fx.sparks(e.at, UP, { count: 30, speed: 20, spread: 1.6, size: 0.2, life: 0.7, color: STEEL, color2: 0x55657f });
    fx.dust(groundAt(e.at, v2), { radius: 4, count: 10, life: 1.6, color: DUST });
    fx.steam(e.at, UP, { count: 8, speed: 8, size: 1.6, life: 1.8, color: 0x56555c });
    snd('pl.down', e.at);
  });
  E.on('machine.smoke', (e) => {
    fx.steam(e.at, v2.set(0.15, 1, 0.05), { count: 2, speed: 3 + 2 * e.k, size: 1.5, life: 2.4, color: SMOKE });
  });
  E.on('repair', (e) => {
    for (let i = 0; i < 6; i++) { v2.set(e.at.x + fx.rng.range(-2.5, 2.5), e.at.y + fx.rng.range(0.5, 3), e.at.z + fx.rng.range(-2.5, 2.5)); fx.glint(v2, { size: 0.9, color: UNIT_FX.PHOENIX, intensity: 2.5, life: 0.5 }); }
    fx.ring(groundAt(e.at, v2), { ground: true, radius: e.revived ? 9 : 5, color: UNIT_FX.PHOENIX, life: 0.6, intensity: 1.6 });
    snd('pl.drones', e.at);
  });
  E.on('special', (e) => {
    switch (e.kind) {
      case 'salvo': salvo(e.at, e.to ?? ctx.ember.aimPoint(v2)); break;
      case 'ram':
        fx.dust(groundAt(e.at, v2), { radius: 4, count: 12, life: 1.4, color: SPOIL }); fx.debris(e.at, { count: 8, speed: 12 });
        fx.sparks(e.at, UP, { count: 14, speed: 14, spread: 1.2, size: 0.16, color: STEEL, color2: UNIT_FX.BEHEMOTH });
        snd('clank', e.at, { size: 1 }); shake(0.3, e.at); break;
      case 'hook':
        if (e.to) { fx.arc(e.at, e.to, { color: UNIT_FX.LADON, life: 0.45, jitter: 0.03, width: 0.18, branches: 0 }); fx.sparks(e.to, UP, { count: 12, speed: 12, size: 0.15, color: STEEL, color2: UNIT_FX.LADON }); }
        snd('pl.hook', e.at); break;
      case 'drones':
        for (let i = 0; i < 5; i++) { v2.set(e.at.x + fx.rng.range(-2, 2), e.at.y + fx.rng.range(0, 2), e.at.z + fx.rng.range(-2, 2)); fx.glint(v2, { size: 0.8, color: UNIT_FX.PHOENIX, intensity: 2.5, life: 0.6 }); }
        snd('pl.drones', e.at); break;
      case 'shell':
        fx.ring(groundAt(e.at, v2), { ground: true, radius: 20, color: UNIT_FX.ASPIDOCHELONE, life: 0.9, width: 2.2, intensity: 2 });
        fx.ring(v2.set(e.at.x, e.at.y + 4, e.at.z), { radius: 9, color: STEEL, life: 0.5, intensity: 2 });
        snd('pl.shell', e.at); break;
      case 'dig': break;
    }
  });
  E.on('trench.dig', (e) => {
    groundAt(e.at, v2);
    fx.dust(v2, { radius: 2.4, count: 5, life: 1.2, color: SPOIL, height: 0.8 });
    fx.debris(v2, { count: 3, speed: 7, size: 0.45, color: 0x4a4038 });
    snd('pl.dig', e.at, { gain: 0.8 });
  });
  E.on('trench.done', (e) => {
    groundAt(e.at, v2);
    fx.dust(v2, { radius: 6, count: 14, life: 1.8, color: SPOIL });
    fx.ring(v2, { ground: true, radius: 14, color: STEEL, life: 0.7, intensity: 1.2 });
    snd('clank', e.at, { size: 0.9 }); ctx.cue('ui.ready', { gain: 0.8 });
  });
  E.on('link.full', () => { ctx.cue('ui.ready'); fx.post.flash(0.12, STEEL); });
  E.on('ember.tremor', (e) => {
    groundAt(e.at, v2);
    fx.dust(v2, { radius: 2.2, count: 4, life: 1.1, color: ASH, height: 0.6 });
    const P = fx.glow.proto; // a low glow in the crack (the tremor line is the Ember's: orange allowed)
    P.kind = GLOW; P.drag = 0; P.grav = 0; P.bounce = 0; P.lift = 0; P.fadeIn = 0.2; P.fadePow = 1.5; P.alpha = 1; P.bias = 0.2; P.stretch = 0;
    P.life = 1.1; P.size0 = 2.6; P.size1 = 3.4; P.seed = 0.1; col(P, EMBER_ORANGE, 1.4 + e.heat / 120, 0); col(P, EMBER_ORANGE, 0.2, 1);
    fx.glow.emit(v2.x, v2.y + 0.2, v2.z, 0, 0, 0);
    if (fx.rng.next() < 0.5) fx.debris(v2, { count: 2, speed: 4, size: 0.3, color: 0x2a2630 });
    const d = e.at.distanceTo(ctx.camera.position);
    snd('pl.tremor', null, { size: Math.max(0.05, Math.min(1, 1.2 - d / 150)), gain: 0.8 });
    if (d < 60) shake(0.05, e.at);
  });
  E.on('ember.tell', (e) => {
    tellAt.copy(e.at); tellLeft = e.seconds; tellKind = e.kind; tellTick = 0;
    cam.threat(e.at, e.seconds);
    if (e.kind === 'breach') fx.ring(groundAt(e.at, v2), { ground: true, radius: 12, color: EMBER_ORANGE, life: e.seconds, width: 3, intensity: 1.4 });
    snd('pl.voice', e.at, { dur: e.kind === 'slam' ? 1.2 : 1.5, size: 0.7 });
    if (e.kind === 'breach') snd('pl.tremor', e.at, { size: 1 });
  });
  E.on('ember.breach', (e) => {
    groundAt(e.at, v2);
    const R = e.radius;
    fx.dust(v2, { radius: R * 0.5, count: 26, life: 2.6, color: DUST, height: 2.6 });         // the column
    fx.dust(v2, { radius: R * 0.8, count: 18, life: 2.0, color: ASH, height: 0.5 });          // the ground roll
    fx.debris(v2, { count: 26, speed: 24, size: 1.2, life: 2.2, color: 0x2a2630 });
    fx.ring(v2, { ground: true, radius: R * 1.6, color: EMBER_ORANGE, life: 0.8, width: R * 0.25, intensity: 2.4 });
    fx.ring(v2, { ground: true, radius: R * 2.4, color: 0xb8c2d0, life: 1.0, width: R * 0.12, intensity: 1.0 });
    fx.light(v3.set(v2.x, v2.y + 6, v2.z), { color: EMBER_ORANGE, intensity: 170, range: R * 5, life: 0.6 });
    radial(0.35, v2);
    snd('pl.breach', e.at);
    shake(0.9, e.at); hitStop(0.05);
    tellLeft = 0;
  });
  E.on('ember.slam', (e) => {
    groundAt(e.at, v2);
    fx.ring(v2, { ground: true, radius: e.radius * 1.3, color: 0xd8e2f0, life: 0.7, width: e.radius * 0.15, intensity: 1.8 });
    fx.dust(v2, { radius: e.radius * 0.45, count: 22, life: 2.0, color: DUST, height: 1 });
    fx.debris(v2, { count: 14, speed: 16, size: 0.9, color: 0x2a2630 });
    radial(0.3, v2);
    snd('pl.slam', e.at, { size: 1 });
    shake(e.berm ? 1.0 : 0.8, e.at); hitStop(0.05);
    tellLeft = 0;
  });
  E.on('ember.core', (e) => {
    if (!e.open) return;
    fx.light(e.at, { color: EMBER_ORANGE, intensity: 120, range: 26, life: 0.5 });
    fx.ring(e.at, { radius: 5, color: EMBER_ORANGE, life: 0.4, intensity: 2.5 });
    snd('pl.core', e.at, { dur: Math.min(5, e.seconds) });
  });
  E.on('ember.heat', (e) => { heatBand = e.band; if (e.band === 2) snd('pl.voice', ctx.ember.pos, { dur: 1, size: 0.5, gain: 0.6 }); });
  E.on('ember.stagger', (e) => {
    fx.glint(e.at, { size: 9, color: 0xeaf4ff, intensity: 4, life: 0.25 });
    fx.ring(e.at, { radius: 14, color: STEEL, life: 0.45, intensity: 3 });
    fx.sparks(e.at, UP, { count: 30, speed: 22, spread: 1.6, size: 0.2, color: STEEL, color2: 0x7090c0 });
    fx.post.flash(0.12, STEEL);
    snd('pl.voice', e.at, { dur: 0.9, size: 1, pitch: 1.25 });
    ctx.cue('ui.perfect', { gain: 0.7 });
    tellLeft = 0;
  });
  E.on('ember.death', (e) => {
    deathAt.copy(e.at); deathT = 0;
    fx.debris(e.at, { count: 40, speed: 20, size: 1.6, life: 3, color: 0x2a2630 });
    fx.dust(groundAt(e.at, v2), { radius: 14, count: 30, life: 3.2, color: ASH, height: 1.5 });
    snd('pl.death', e.at);
    shake(0.8, e.at);
    cam.crumble();
  });
  // ---- the call and the build
  E.on('combine.call', () => { ctx.cue('call', { gain: 0.9 }); fx.post.flash(0.1, STEEL); });
  E.on('call.boost', (e) => {
    const root = ctx.machines.units[e.id]?.root;
    if (!root) return;
    boosts.push({ trail: fx.trail(root, { color: UNIT_FX[e.id], width: 1.1, length: 0.5, intensity: 2.2, offset: v2.set(0, 1.2, -3) }), left: Math.min(5, e.seconds) });
    snd('engine', e.from, { gain: 0.6, dur: 1.2 });
  });
  E.on('combine.key', (e) => { ctx.cue('pl.key', { step: e.index }); });
  E.on('combine.beat', (e) => {
    const S = ctx.game.site.pos;
    if (e.name === 'CLUSTER') ctx.cue('servo', { dur: 0.8, gain: 0.8 });
    else if (e.name === 'BURST') { ctx.cue('whoosh', { dur: 1.2 }); ctx.cue('surge', { dur: 1.0, gain: 0.8 }); }
    else if (e.name === 'LOCK') {
      // power bus: arcs along the spine, tail to head
      for (let i = 0; i < 3; i++) {
        v2.set(S.x, S.y + 9 + i * 0.6, S.z - 15 + i * 10); v3.set(S.x, S.y + 9.5 + i * 0.4, S.z - 5 + i * 10);
        fx.arc(v2, v3, { color: 0xbfe0ff, life: 0.5, jitter: 0.25, width: 0.35, branches: 2, intensity: 4 });
      }
      ctx.cue('surge', { dur: 0.9 }); ctx.cue('spark', { dur: 0.4 });
    } else if (e.name === 'RISE') {
      for (const [x, z] of [[-4, -10], [4, -10], [-4, 10], [4, 10], [0, 0]] as const) fx.steam(v2.set(S.x + x, S.y + 5, S.z + z), UP, { count: 8, speed: 14, size: 1.3, life: 1.3 });
      ctx.cue('steam', { dur: 1.2 }); ctx.cue('riser', { dur: 1.0, gain: 0.7 });
    }
  });
  E.on('combine.launch', (e) => {
    fx.steam(e.at, v2.set(0, -1, 0), { count: 4, speed: 8, size: 0.9, life: 0.8, color: 0xb8bcc8 });
    fx.dust(groundAt(e.at, v2), { radius: 1.6, count: 4, life: 0.8, color: DUST });
    sndLimited('pl.launch', e.at, { gain: 0.7 });
  });
  E.on('combine.lock', (e) => {
    const c = UNIT_FX[unitOfKey(e.key)], s = Math.max(0.5, Math.min(1.6, (e.size ?? 3) / 4));
    lockFx(e.at, c, e.perfect ? 1 : e.ring ? 0.75 : 0.4, s, !!e.ring);
    if (e.ring) {
      const n = Math.max(1, ctx.planInfo.locks.length - 1);
      snd('dockNote', e.at, { step: Math.round((Math.min(lockIdx, n) * 4) / n), delay: 0.085 });
      lockIdx++;
      shake(0.18, null);
    }
    sndLimited('lock', e.at, { size: Math.min(1, s), gain: e.ring ? 1 : 0.55 });
  });
  E.on('combine.stage', (e) => {
    if (!e.perfect) return;
    fx.sparks(e.at, UP, { count: 40, speed: 26, spread: 1.8, size: 0.2, color: WHITE, color2: STEEL });
    fx.glint(e.at, { size: 6, color: WHITE, intensity: 4, life: 0.3 });
  });
  E.on('combine.ring', () => { ctx.cue('ui.tick', { gain: 0.7 }); });
  E.on('combine.tap', (e) => { ctx.cue(e.perfect ? 'ui.perfect' : 'ui.tick'); });
  E.on('combine.done', (e) => {
    if (e.skipped) { fx.post.flash(1, WHITE, 2.5); cam.cut(); ctx.cue('whoosh', { dur: 0.5 }); }
    ctx.cue('powerOn', { gain: 0.7 }); ctx.cue('stab', { delay: 0.25, gain: 0.85 });
  });
  E.on('combine.cover', (e) => {
    const u = unitOfKey(e.key), c = e.perfect ? STEEL : UNIT_FX[u];
    v2.subVectors(e.to, e.from).normalize();
    muzzle(e.from, v2, c, e.perfect ? 0.8 : 0.5);
    if (e.key.startsWith('beh.mortar')) lob(e.from, e.to, c);
    else if (e.key.startsWith('kit.tail')) tracer(e.from, e.to, c, 1.2, 160, 0.4);
    else tracer(e.from, e.to, c, e.perfect ? 1.4 : 1, 300, e.key.startsWith('asp') ? 0.45 : 0.26);
    if (coverSnd <= 0) {
      coverSnd = 0.07;
      const cue: SfxCue = e.key.startsWith('beh') ? 'pl.mortar' : e.key.startsWith('asp') ? 'pl.cannon' : e.key.startsWith('phx') ? 'pl.chin' : e.key.startsWith('kit.tail') ? 'pl.missile' : 'pl.gun';
      snd(cue, e.from, { gain: 0.55 });
    }
  });
  E.on('combine.guard', (e) => {
    guardOn = e.on; guardTick = 0;
    if (e.on) { snd('pl.shell', e.at); wingFx(true); }
  });
  // ---- CHIMERA
  E.on('chimera.step', (e) => {
    groundAt(e.at, v2);
    fx.dust(v2, { radius: 3.2, count: 8, life: 1.4, color: DUST, height: 0.6 });
    fx.ring(v2, { ground: true, radius: 6, color: 0xb8c2d0, life: 0.45, width: 0.8, intensity: 0.9 });
    snd('pl.step', e.at, { size: 0.9 });
    if (cam.kind === 'CHIMERA') shake(0.12, null);
  });
  E.on('chimera.fire', (e) => {
    v2.subVectors(e.to, e.at).normalize();
    muzzle(e.at, v2, STEEL, 1);
    tracer(e.at, e.to, STEEL, 1.3, 260, 0.5);
    v3.set(e.at.x + 2, e.at.y, e.at.z); tracer(v3, e.to, STEEL, 1, 260, 0.4);
    snd('pl.cannon', e.at, { gain: 0.8 });
  });
  fx.post.speedLineStyle?.(0.25, 0.5); // fixer 2: outer 25 % of the screen at half opacity (the Ridgeback and HUD stay clear)
  E.on('chimera.charge', (e) => { snd('pl.charge', e.at); fx.post.speedLines(0.6, null, STEEL); chargeTick = 0; });
  E.on('chimera.pin', (e) => {
    fx.sparks(e.at, UP, { count: 40, speed: 24, spread: 1.6, size: 0.22, color: WHITE, color2: STEEL });
    fx.debris(e.at, { count: 12, speed: 14, size: 0.8, color: 0x2a2630 });
    snd('pl.bite', e.at); shake(0.7, null); hitStop(0.09);
  });
  E.on('chimera.brace', (e) => { snd(e.on ? 'hydraulic' : 'clank', e.at, { dur: 0.4, size: 0.6 }); });
  // ---- the strike
  E.on('strike.start', (e) => { snd('riser', e.at, { dur: 1.1 }); fx.post.letterbox(1); });
  E.on('strike.pulse', (e) => {
    v2.set(e.at.x, e.at.y + 2 + e.index * 1.6, e.at.z);
    fx.ring(v2, { radius: 6 + e.index * 1.5, color: 0xbfe0ff, life: 0.4, normal: UP, intensity: 2.5 + e.index * 0.4 });
    fx.glint(v2, { size: 3 + e.index, color: 0xdfefff, intensity: 3, life: 0.2 });
    snd('pl.pulse', e.at, { step: e.index });
  });
  E.on('strike.hit', (e) => {
    ctx.chimera.headPos(v2);
    fx.arc(v2, e.at, { color: 0xd8ecff, life: 0.55, jitter: 0.35, width: 1.1, branches: 3, intensity: 6 });
    fx.post.flash(0.9, 0xeaf4ff, 4);
    fx.ring(e.at, { radius: 30, color: 0xdfefff, life: 0.8, intensity: 3.5, width: 4 });
    fx.ring(groundAt(e.at, v3), { ground: true, radius: 40, color: 0xb8c8e0, life: 1.0, width: 4, intensity: 1.6 });
    fx.light(e.at, { color: 0xdfefff, intensity: 220, range: 60, life: 0.5 });
    fx.post.chroma(1); fx.post.radial(0.6, e.at);
    snd('pl.crack', e.at);
    shake(1.2, null); ctx.director.hitStop(0.16, 0.03);
  });
  E.on('win', () => { ctx.cue('pl.win', { delay: 0.8 }); });
  E.on('lose', () => { ctx.cue('pl.lose'); });
  E.on('ui', (e) => {
    const map: Record<string, SfxCue> = { tick: 'ui.tick', select: 'ui.select', ready: 'ui.ready', perfect: 'ui.perfect', buzz: 'pl.buzz', pause: 'ui.tick' };
    const c = map[e.kind]; if (c) ctx.cue(c);
  });

  /** a dock lock: sparks, a glint, a ring in the machine's colour, short arcs, a light on the armour. No screen flash or
   *  chroma (35 locks in 10 s would wash the screen); a ring lock adds a small cold flash */
  function lockFx(at: THREE.Vector3, c: number, k: number, s: number, ring: boolean): void {
    fx.sparks(at, UP, { count: Math.round(14 + 30 * k), speed: 18 + 10 * k, spread: 1.6, size: 0.14 * s, life: 0.6, color: 0xf0f4ff, color2: c });
    fx.glint(at, { size: 2.2 * s * (0.7 + 0.5 * k), color: 0xf4f8ff, intensity: 2 + 1.5 * k, life: 0.3 });
    fx.ring(at, { radius: 5 * s * (0.8 + 0.4 * k), color: c, life: 0.4, width: 1.1 * s, intensity: 2.2 + 1.5 * k });
    if (ring) {
      for (let i = 0; i < 2; i++) {
        v2.set(at.x + fx.rng.range(-1, 1) * s, at.y + fx.rng.range(-0.5, 1) * s, at.z + fx.rng.range(-1, 1) * s);
        v3.set(at.x + fx.rng.range(-3, 3) * s, at.y + fx.rng.range(0, 3) * s, at.z + fx.rng.range(-3, 3) * s);
        fx.arc(v2, v3, { color: c, life: 0.25, jitter: 0.22, width: 0.22 * s, branches: 1, intensity: 4 });
      }
      fx.light(v2.set(at.x, at.y + 3, at.z), { color: c, intensity: 50 + 60 * k, range: 20 * s, life: 0.35 });
      fx.post.flash(0.05 + 0.05 * k, 0xe8f0ff);
    }
  }

  /** shell guard shimmer on the two wings */
  function wingFx(big: boolean): void {
    const M = ctx.machines.modules;
    for (const k of ['asp.wing#0', 'asp.wing#1']) {
      const m = M[k]; if (!m) continue;
      m.obj.getWorldPosition(v2);
      fx.glint(v2, { size: big ? 7 : 3, color: 0xcfc4ff, intensity: big ? 3 : 1.8, life: 0.25 });
      if (big) fx.ring(v2, { radius: 9, color: UNIT_FX.ASPIDOCHELONE, life: 0.5, intensity: 2.2 });
      else { v3.set(v2.x + fx.rng.range(-4, 4), v2.y + fx.rng.range(-1, 2), v2.z + fx.rng.range(-5, 5)); fx.glint(v3, { size: 1.6, color: UNIT_FX.ASPIDOCHELONE, intensity: 2.2, life: 0.3 }); }
    }
  }

  // ---------------------------------------------------------------------------------------------- beds
  function beds(): void {
    const ph = ctx.game.phase, em = ctx.ember, heat = Math.max(0, Math.min(1, em.heat / 100));
    const u = ctx.machines.units[ctx.game.active];
    const vehicle = ph === 'approach' || ph === 'fight' || ph === 'call';
    const spd = u && vehicle ? Math.min(1, Math.abs(u.speed) / 24) : 0;
    const engLevel = !vehicle ? 0 : u?.id === 'PHOENIX' ? 0.35 : u?.id === 'KITSUNE' ? 0.6 : 0.85;
    const fight = ph === 'fight' || ph === 'build' || ph === 'call' || ph === 'chimera' || ph === 'strike';
    ctx.audio.setBed({
      harbour: 0.25, engine: engLevel, speed: spd, mood: 0,
      night: ph === 'win' ? 0.9 : fight ? 0.55 : 1, siren: ph === 'start' || ph === 'approach' ? 0.8 : ph === 'win' ? 0 : 0.35,
      tension: em.state === 'dead' || ph === 'win' || ph === 'lose' || ph === 'start' ? 0 : ph === 'approach' ? 0.3 : 0.75 + 0.25 * heatBand / 2, heat,
      beast: ph === 'chimera' || ph === 'strike' ? 1 : ph === 'win' ? 0.4 : 0, titan: ph === 'chimera' || ph === 'strike' ? 0.6 : 0,
    });
  }

  // ---------------------------------------------------------------------------------------------- FxCamLike
  const api: FxCamLike = {
    chase(target, kind = 'vehicle') {
      let id: MachineId | 'CHIMERA' = 'CHIMERA';
      if (kind === 'vehicle') { const U = ctx.machines.units; for (const k in U) if (U[k as MachineId].root === target) id = k as MachineId; if (id === 'CHIMERA') id = 'KITSUNE'; }
      cam.chase(target, id);
      if (kind === 'chimera') fx.post.letterbox(0);
    },
    playCombine(site: Site, duration: number) { cam.build(site, duration); fx.post.letterbox(0); lockIdx = 0; },
    playStrike(target) { cam.strike(target); fx.post.letterbox(1); },
    playBreach(at) { cam.breach(at); },
    playWin(at) { cam.win(at); fx.post.letterbox(1); },
    release() { cam.release(); fx.post.letterbox(0); },
    cycle() { cam.cycle(); },
    update(dt) {
      if (postDirty) applyPost();
      // manual mode renders once per __play.advance call, so post kicks (flash, blur) would hang in stills for
      // seconds: step them with the sim there (one extra frame per advance, invisible)
      if (manual) fx.post.advance(dt);
      sndBudget = Math.min(6, sndBudget + dt * 14);
      coverSnd -= dt;
      // tell bulge: dust and glow pulses while the ground swells
      if (tellLeft > 0) {
        tellLeft -= dt; tellTick -= dt;
        if (tellTick <= 0) {
          tellTick = 0.22;
          if (tellKind === 'breach') {
            groundAt(tellAt, v2);
            fx.dust(v2, { radius: 3.5, count: 4, life: 1, color: ASH, height: 0.5 });
            fx.glint(v3.set(v2.x, v2.y + 0.6, v2.z), { size: 5, color: EMBER_ORANGE, intensity: 1.6, life: 0.3 });
          } else {
            ctx.ember.aimPoint(v2); v2.y += 5;
            fx.glint(v2, { size: 6, color: EMBER_ORANGE, intensity: 1.4, life: 0.3 });
          }
        }
      }
      if (guardOn) { guardTick -= dt; if (guardTick <= 0) { guardTick = 0.12; wingFx(false); } }
      if (ctx.chimera.active && ctx.chimera.charging) {
        chargeTick -= dt;
        if (chargeTick <= 0) { chargeTick = 0.1; fx.dust(groundAt(ctx.chimera.pos, v2), { radius: 3, count: 4, life: 1, color: DUST }); }
      } else if (chargeTick > -1) { chargeTick = -1; fx.post.speedLines(0); }
      // death: ash drifting off the crumbling body for a few seconds
      if (deathT >= 0) {
        deathT += dt;
        if (deathT < 5 && Math.floor(deathT * 6) !== Math.floor((deathT - dt) * 6)) {
          v2.set(deathAt.x + fx.rng.range(-10, 10), deathAt.y + fx.rng.range(0, 6), deathAt.z + fx.rng.range(-14, 14));
          fx.steam(v2, UP, { count: 3, speed: 2, size: 2.2, life: 2.6, color: ASH });
        }
      }
      for (let i = boosts.length - 1; i >= 0; i--) { boosts[i].left -= dt; if (boosts[i].left <= 0) { boosts[i].trail.stop(); boosts.splice(i, 1); } }
      updateMissiles(dt);
      // damage vignette eases back to the base
      vig = Math.max(0, vig - dt * 0.6);
      fx.post.vignette(0.18 + vig);
      bedTick -= dt;
      if (bedTick <= 0) { bedTick = 0.1; beds(); }
      cam.update(dt);
      void lastPhase;
    },
    reset() {
      cam.reset(); postDirty = true; vig = 0; guardOn = false; tellLeft = 0; deathT = -1; lockIdx = 0; heatBand = 0;
      for (const m of missiles) { m.on = false; m.trail = null; }
      for (const b of boosts) b.trail.stop();
      boosts.length = 0;
    },
  };
  return api;
}
