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
import { installShadowLod, updateLods } from '../machines/lod';
import { TEEN } from '../cast';

/** effect colours per machine (no orange: Behemoth is a cold red, Phoenix a yellow gold) */
export const UNIT_FX: Record<MachineId, number> = {
  KITSUNE: 0x5a8cff, BEHEMOTH: 0xe03a4e, LADON: 0x3fd497, PHOENIX: 0xffd640, ASPIDOCHELONE: 0xa585ff,
};
const PREFIX_UNIT: Record<string, MachineId> = { kit: 'KITSUNE', beh: 'BEHEMOTH', lad: 'LADON', phx: 'PHOENIX', asp: 'ASPIDOCHELONE' };
const EMBER_ORANGE = 0xff7418;
const STEEL = 0xcfe4ff;
const WHITE = 0xffffff;
// daytime harbour (TEEN, level owner): sunlit dust and spoil, grey ash and smoke (the night values read as soot in daylight)
const DUST = TEEN ? 0xc9c0b1 : 0x8d8b92, SPOIL = TEEN ? 0xa08b70 : 0x6e655e, ASH = TEEN ? 0x8c8782 : 0x4a474d, SMOKE = TEEN ? 0x56565c : 0x2c2b30;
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
  if (ctx.flags.get('manual') === '1') (globalThis as unknown as { __playCam?: PlayCam }).__playCam = cam; // dev stills (round 4 integrator)
  installShadowLod(ctx.scene); // integrator round 3 (TEEN): cheap shadow-pass versions of the heavy meshes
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
  /** R17 (kid-friendly owner, TEEN): dust clouds settle in about half the time, so the fight stays readable */
  function dust(at: THREE.Vector3, o: Parameters<typeof fx.dust>[1] = {}): void {
    if (TEEN) o.life = (o.life ?? 1.6) * 0.5;
    fx.dust(at, o);
  }
  function groundAt(at: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 { return out.set(at.x, ctx.level.groundY(at.x, at.z), at.z); }
  function shake(amount: number, at: THREE.Vector3 | null): void {
    let k = 1;
    if (at) { const d = at.distanceTo(ctx.camera.position); k = Math.max(0, Math.min(1, 1.3 - d / 180)); }
    if (k > 0) cam.shake(amount * k);
  }
  /** fight integrator: hit-stop freezes whole ticks (main.ts listens to cam.hitstop), so the sim stays deterministic */
  const stopEv = { frames: 0, at: new THREE.Vector3() };
  function hitStop(sec: number): void { if (calm()) return; stopEv.frames = Math.max(1, Math.round(sec * 60)); E.emit('cam.hitstop', stopEv); }

  // ---------------------------------------------------------------------------------------------- post look
  function applyPost(): void {
    const p = fx.post;
    p.ink(true, 0x0a0c12);
    p.bloomLevel(0.6, 1.15, 0.5);
    p.tint(0x7d9cc9, 0.14, true);  // cold night grade
    p.saturation(0.88);
    p.vignette(0.18);
    p.letterbox(0, true);
    // daytime harbour (TEEN, level owner 29 Nov): no cold grade, a warmer softer ink, bloom only on real highlights
    // (sunlit concrete must not glow; fireballs, muzzle flashes and the Ember's heat still do), a little saturation
    if (TEEN) { p.ink(true, 0x1c1a22); p.bloomLevel(0.45, 2.2, 0.45); p.tint(0xffffff, 0, true); p.saturation(1.06); }
    postDirty = false;
  }

  // ---------------------------------------------------------------------------------------------- events
  E.on('phase', (e) => {
    lastPhase = e.phase;
    if (e.phase === 'call') { cam.call(ctx.game.site.pos); lockIdx = 0; }
    if (e.phase === 'start' || e.phase === 'approach' || e.phase === 'fight') fx.post.letterbox(0);
    bedTick = 0;
  });
  // fight integrator (round 2, R5 / R14): every projectile, muzzle flash, impact, wound and the hook cable are drawn by
  // src/play/weapons now; 'fire' and 'hit' here only play sounds (no tracers, so nothing is doubled)
  E.on('fire', (e) => { sndLimited(WEAPON_CUE[e.from], e.at, { gain: e.from === ctx.game.active ? 1 : 0.6 }); });
  E.on('hit', (e) => {
    const k = Math.max(0.15, Math.min(1, e.amount / 20));
    sndLimited('pl.slag', e.at, { size: k, gain: 0.8 });
  });
  E.on('cam.shake', (e) => { if (!calm()) cam.shake(e.amount); });
  E.on('damage', (e) => {
    const k = Math.max(0.2, Math.min(1, e.amount / 30));
    fx.sparks(e.at, UP, { count: Math.round(8 + 16 * k), speed: 16, spread: 1.4, size: 0.16, life: 0.5, color: STEEL, color2: 0x6a7f9f });
    snd('pl.metal', e.at, { size: k });
    const mine = e.to === 'CHIMERA' || e.to === ctx.game.active;
    if (mine) { vig = Math.min(0.75, vig + 0.25 + 0.4 * k); shake(0.25 + 0.4 * k, null); if (k > 0.6) hitStop(0.06); }
  });
  E.on('disabled', (e) => {
    fx.sparks(e.at, UP, { count: 30, speed: 20, spread: 1.6, size: 0.2, life: 0.7, color: STEEL, color2: 0x55657f });
    dust(groundAt(e.at, v2), { radius: 4, count: 10, life: 1.6, color: DUST });
    fx.steam(e.at, UP, { count: 8, speed: 8, size: 1.6, life: TEEN ? 0.9 : 1.8, color: TEEN ? 0xb8b6b2 : 0x56555c });
    snd('pl.down', e.at);
  });
  // R13 standing forms: the change is the show (a flash and a servo on the press, sparks and a clank as each module
  // seats, a dust ring when it lands), and every footfall of a walker thuds (dust, a little shake when it is mine)
  E.on('machine.form', (e) => {
    const mine = e.id === ctx.game.active;
    if (e.beat === 'start') {
      // round 4 integrator (TEEN): a smaller start glint and no screen flash (the change itself carries the moment)
      fx.glint(e.at, { size: TEEN ? 4.5 : 10, color: 0xeaf4ff, intensity: TEEN ? 2 : 3.2, life: 0.18 });
      fx.ring(e.at, { radius: TEEN ? 5 : 7, color: STEEL, life: 0.35, intensity: TEEN ? 1.4 : 2.2 });
      if (mine && !TEEN) fx.post.flash(0.07, STEEL);
      snd('servo', e.at, { dur: 0.9, gain: 0.8 });
    } else if (e.beat === 'clank') {
      fx.sparks(e.at, UP, { count: Math.round(10 + 14 * e.k), speed: 14, spread: 1.6, size: 0.15, life: 0.45, color: 0xffffff, color2: 0x8fa8c8 });
      fx.glint(e.at, { size: 2 + 2 * e.k, color: 0xeaf4ff, intensity: 2.5, life: 0.08 });
      sndLimited('clank', e.at, { size: 0.5 + 0.5 * e.k, gain: 0.7 });
    } else if (e.beat === 'swap') {
      // round 3 (TEEN): the modules hand over to the teen robot at the middle of the change: a burst covers the swap
      const c = UNIT_FX[e.id];
      fx.glint(e.at, { size: 16, color: 0xffffff, intensity: 4.5, life: 0.22 });
      fx.glint(e.at, { size: 10, color: c, intensity: 3.5, life: 0.35 });
      fx.ring(e.at, { radius: 9, color: c, life: 0.4, width: 2, intensity: 3 });
      fx.sparks(e.at, UP, { count: 36, speed: 18, spread: 1.8, size: 0.2, life: 0.5, color: 0xffffff, color2: c });
      dust(groundAt(e.at, v2), { radius: 6, count: 14, life: 1.0, color: DUST, height: 1.2 });
      if (mine) fx.post.flash(0.12, 0xeaf4ff);
      snd('clank', e.at, { size: 1, gain: 0.8 });
    } else if (e.beat === 'end') {
      dust(groundAt(e.at, v2), { radius: 5, count: 12, life: 1.4, color: DUST });
      fx.ring(v2, { ground: true, radius: 9, color: 0xd8e2f0, life: 0.5, intensity: 1.2 });
      if (mine) shake(0.3, null);
      snd('clank', e.at, { size: 1, gain: 0.9 });
    } else {
      dust(groundAt(e.at, v2), { radius: 1.6 + e.k, count: 4, life: 1.0, color: DUST, height: 0.5 });
      if (mine) shake(0.08 * e.k, null);
      sndLimited('clank', e.at, { size: 0.35, gain: 0.35 * e.k });
    }
  });
  E.on('machine.smoke', (e) => {
    fx.steam(e.at, v2.set(0.15, 1, 0.05), { count: 2, speed: 3 + 2 * e.k, size: 1.5, life: TEEN ? 1.1 : 2.4, color: SMOKE });
  });
  E.on('repair', (e) => {
    for (let i = 0; i < 6; i++) { v2.set(e.at.x + fx.rng.range(-2.5, 2.5), e.at.y + fx.rng.range(0.5, 3), e.at.z + fx.rng.range(-2.5, 2.5)); fx.glint(v2, { size: 0.9, color: UNIT_FX.PHOENIX, intensity: 2.5, life: 0.5 }); }
    fx.ring(groundAt(e.at, v2), { ground: true, radius: e.revived ? 9 : 5, color: UNIT_FX.PHOENIX, life: 0.6, intensity: 1.6 });
    snd('pl.drones', e.at);
  });
  E.on('special', (e) => {
    switch (e.kind) {
      case 'salvo': sndLimited('pl.missile', e.at); break;
      case 'ram': snd('clank', e.at, { size: 1 }); break;
      case 'hook': snd('pl.hook', e.at); break;
      case 'drones': snd('pl.drones', e.at); break;
      case 'shell':
        fx.ring(groundAt(e.at, v2), { ground: true, radius: 20, color: UNIT_FX.ASPIDOCHELONE, life: 0.9, width: 2.2, intensity: 2 });
        fx.ring(v2.set(e.at.x, e.at.y + 4, e.at.z), { radius: 9, color: STEEL, life: 0.5, intensity: 2 });
        snd('pl.shell', e.at); break;
      case 'dig': break;
    }
  });
  E.on('trench.dig', (e) => {
    groundAt(e.at, v2);
    dust(v2, { radius: 2.4, count: 5, life: 1.2, color: SPOIL, height: 0.8 });
    fx.debris(v2, { count: 3, speed: 7, size: 0.45, color: 0x4a4038 });
    snd('pl.dig', e.at, { gain: 0.8 });
  });
  E.on('trench.done', (e) => {
    groundAt(e.at, v2);
    dust(v2, { radius: 6, count: 14, life: 1.8, color: SPOIL });
    fx.ring(v2, { ground: true, radius: 14, color: STEEL, life: 0.7, intensity: 1.2 });
    snd('clank', e.at, { size: 0.9 }); ctx.cue('ui.ready', { gain: 0.8 });
  });
  E.on('link.full', () => { ctx.cue('ui.ready'); fx.post.flash(0.12, STEEL); });
  E.on('ember.tremor', (e) => {
    groundAt(e.at, v2);
    dust(v2, { radius: 2.2, count: 4, life: 1.1, color: ASH, height: 0.6 });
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
    // R17 (TEEN): every wind-up marks the ground it will hit (a slam round the Ridgeback, a thrown drum where it lands)
    else if (TEEN) fx.ring(groundAt(e.at, v2), { ground: true, radius: e.radius ?? (e.attack === 'throw' ? 10 : 16), color: EMBER_ORANGE, life: e.seconds, width: e.radius && e.radius > 20 ? 3.5 : 2.5, intensity: 1.6 });
    snd('pl.voice', e.at, { dur: e.kind === 'slam' ? 1.2 : 1.5, size: 0.7 });
    if (e.kind === 'breach') snd('pl.tremor', e.at, { size: 1 });
  });
  E.on('ember.breach', (e) => {
    groundAt(e.at, v2);
    const R = e.radius;
    dust(v2, { radius: R * 0.5, count: 26, life: 2.6, color: DUST, height: 2.6 });         // the column
    dust(v2, { radius: R * 0.8, count: 18, life: 2.0, color: ASH, height: 0.5 });          // the ground roll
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
    dust(v2, { radius: e.radius * 0.45, count: 22, life: 2.0, color: DUST, height: 1 });
    fx.debris(v2, { count: 14, speed: 16, size: 0.9, color: 0x2a2630 });
    radial(0.3, v2);
    snd('pl.slam', e.at, { size: 1 });
    shake(e.berm ? 1.0 : 0.8, e.at); hitStop(0.05);
    tellLeft = 0;
  });
  // round 6 (TEEN): a Spitter's blob lands: a bright splash ring, a puff and a thud (no shake: it is small)
  E.on('ember.spit', (e) => {
    groundAt(e.at, v2);
    fx.ring(v2, { ground: true, radius: e.radius * 1.2, color: 0xffe24a, life: 0.6, width: e.radius * 0.3, intensity: 2.2 });
    dust(v2, { radius: e.radius * 0.4, count: 10, life: 1.2, color: DUST, height: 0.8 });
    fx.light(v3.set(v2.x, v2.y + 3, v2.z), { color: 0xffd040, intensity: 90, range: e.radius * 4, life: 0.4 });
    snd('pl.slam', e.at, { size: 0.4 });
  });
  E.on('ember.core', (e) => {
    if (!e.open) return;
    fx.light(e.at, { color: EMBER_ORANGE, intensity: 120, range: 26, life: 0.5 });
    fx.ring(e.at, { radius: 5, color: EMBER_ORANGE, life: 0.4, intensity: 2.5 });
    snd('pl.core', e.at, { dur: Math.min(5, e.seconds) });
  });
  E.on('ember.heat', (e) => { heatBand = e.band; if (e.band === 2) snd('pl.voice', ctx.ember.pos, { dur: 1, size: 0.5, gain: 0.6 }); });
  E.on('ember.stagger', (e) => {
    // consistency pass (cast=mil): a stagger landed by a standing form's brawl is drawn small (no screen flash, no big
    // glint), so the striking limb and the fighter stay in view at the moment of impact
    const gm = ctx.game as unknown as { active?: MachineId } | undefined, brawlK = !TEEN && gm?.active && (ctx.machines.formK?.(gm.active) ?? 0) >= 1 ? 0.3 : 1;
    if (brawlK >= 1) fx.glint(e.at, { size: 9, color: 0xeaf4ff, intensity: 4, life: 0.25 });
    fx.ring(e.at, { radius: 14 * brawlK, color: STEEL, life: 0.45 * Math.max(0.5, brawlK), intensity: 3 * brawlK });
    fx.sparks(e.at, UP, { count: Math.round(30 * brawlK), speed: 22, spread: 1.6, size: 0.2, color: STEEL, color2: 0x7090c0 });
    if (brawlK >= 1) fx.post.flash(0.12, STEEL);
    snd('pl.voice', e.at, { dur: 0.9, size: 1, pitch: 1.25 });
    ctx.cue('ui.perfect', { gain: 0.7 });
    tellLeft = 0;
  });
  E.on('ember.death', (e) => {
    deathAt.copy(e.at); deathT = 0;
    fx.debris(e.at, { count: 40, speed: 20, size: 1.6, life: 3, color: 0x2a2630 });
    dust(groundAt(e.at, v2), { radius: 14, count: 30, life: 3.2, color: ASH, height: 1.5 });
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
      // R16 (TEEN): no vents in the cutscene: the hero shot follows at once and the steam hid the beast
      if (!TEEN) for (const [x, z] of [[-4, -10], [4, -10], [-4, 10], [4, 10], [0, 0]] as const) fx.steam(v2.set(S.x + x, S.y + 5, S.z + z), UP, { count: 8, speed: 14, size: 1.3, life: 1.3 });
      ctx.cue('steam', { dur: 1.2 }); ctx.cue('riser', { dur: 1.0, gain: 0.7 });
    }
  });
  E.on('combine.launch', (e) => {
    fx.steam(e.at, v2.set(0, -1, 0), { count: 4, speed: 8, size: 0.9, life: 0.8, color: 0xb8bcc8 });
    dust(groundAt(e.at, v2), { radius: 1.6, count: 4, life: 0.8, color: DUST });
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
    // R16 (TEEN cutscene): every lock group is one big beat: flash, shock rings, sparks, a light, a thud
    if (TEEN) { cutBeat(e.at, e.index); return; }
    if (!e.perfect) return;
    fx.sparks(e.at, UP, { count: 40, speed: 26, spread: 1.8, size: 0.2, color: WHITE, color2: STEEL });
    fx.glint(e.at, { size: 6, color: WHITE, intensity: 4, life: 0.3 });
  });
  E.on('combine.ring', () => { if (!TEEN) ctx.cue('ui.tick', { gain: 0.7 }); });
  // ---- R16 transformation cutscene (cutscene owner): cinematic bars while the world stands still
  E.on('cut.start', (e) => {
    fx.post.letterbox(1);
    ctx.cue('whoosh', { dur: 0.7 }); ctx.cue('surge', { dur: 1.0, gain: 0.7 });
    if (e.kind === 'titan') { fx.post.flash(0.5, STEEL); ctx.cue('riser', { dur: 3.2, gain: 0.8 }); }
  });
  E.on('cut.hero', (e) => {
    // the giant stands: a ground shock round its feet, a cold flash and a heavy thud (no dust: it hid the hero shot)
    groundAt(e.at, v2);
    fx.ring(v2, { ground: true, radius: e.kind === 'titan' ? 46 : 32, color: 0xd8e2f0, life: 0.9, width: 4, intensity: 2.2 });
    fx.post.flash(e.kind === 'titan' ? 0.3 : 0.22, 0xeaf4ff, 5); // round 3: a light flash: the hero pose must read
    snd('stab', e.at, { gain: 1 }); snd('pl.step', e.at, { size: 1 }); ctx.cue('powerOn', { gain: 0.6, delay: 0.1 });
    shake(0.6, null);
  });
  E.on('cut.end', () => { fx.post.letterbox(0); });
  E.on('combine.tap', (e) => { ctx.cue(e.perfect ? 'ui.perfect' : 'ui.tick'); });
  E.on('combine.done', (e) => {
    if (e.skipped) { fx.post.flash(1, WHITE, 2.5); cam.cut(); ctx.cue('whoosh', { dur: 0.5 }); }
    ctx.cue('powerOn', { gain: 0.7 }); ctx.cue('stab', { delay: 0.25, gain: 0.85 });
  });
  E.on('combine.cover', (e) => {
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
    dust(v2, { radius: 3.2, count: 8, life: 1.4, color: DUST, height: 0.6 });
    fx.ring(v2, { ground: true, radius: 6, color: 0xb8c2d0, life: 0.45, width: 0.8, intensity: 0.9 });
    snd('pl.step', e.at, { size: 0.9 });
    if (cam.kind === 'CHIMERA') shake(0.12, null);
  });
  E.on('chimera.fire', (e) => { snd('pl.cannon', e.at, { gain: 0.8 }); });
  fx.post.speedLineStyle?.(0.25, 0.5); // fixer 2: outer 25 % of the screen at half opacity (the Ridgeback and HUD stay clear)
  E.on('chimera.charge', (e) => { snd('pl.charge', e.at); fx.post.speedLines(0.6, null, STEEL); chargeTick = 0; });
  E.on('chimera.pin', (e) => {
    fx.sparks(e.at, UP, { count: 40, speed: 24, spread: 1.6, size: 0.22, color: WHITE, color2: STEEL });
    fx.debris(e.at, { count: 12, speed: 14, size: 0.8, color: 0x2a2630 });
    snd('pl.bite', e.at); shake(0.7, null); hitStop(0.09);
  });
  E.on('chimera.brace', (e) => { snd(e.on ? 'hydraulic' : 'clank', e.at, { dur: 0.4, size: 0.6 }); });
  // ---- chimera owner 29 Nov (R9): the hold, the wrench, the slam, the braced counter, the shell guard
  E.on('chimera.grab', (e) => {
    // the jaw closes in the hide: molten slag spurts from the bite (the Ember's own glow)
    fx.sparks(e.at, UP, { count: 26, speed: 14, spread: 1.4, size: 0.3, life: 0.9, color: EMBER_ORANGE, color2: 0x6a2a10 });
    fx.light(e.at, { color: EMBER_ORANGE, intensity: 80, range: 18, life: 0.3 });
  });
  E.on('chimera.wrench', (e) => {
    if (e.good) {
      fx.sparks(e.at, UP, { count: 30, speed: 20, spread: 1.5, size: 0.2, color: WHITE, color2: STEEL });
      fx.sparks(e.at, UP, { count: 16, speed: 10, spread: 1.2, size: 0.32, life: 1.0, color: EMBER_ORANGE, color2: 0x5a2008 });
      fx.debris(e.at, { count: 6, speed: 12, size: 0.6, color: 0x2a2630 });
      snd('clank', e.at, { size: 1 }); shake(0.35, null); hitStop(0.05);
      if (e.open) { fx.ring(e.at, { radius: 9, color: EMBER_ORANGE, life: 0.5, intensity: 3 }); fx.light(e.at, { color: EMBER_ORANGE, intensity: 160, range: 30, life: 0.5 }); fx.post.flash(0.12, 0xeaf4ff); }
    } else {
      fx.sparks(e.at, UP, { count: 8, speed: 10, spread: 1.2, size: 0.12, color: 0x8a96a8, color2: 0x4a5260 });
      snd('pl.buzz', e.at, { gain: 0.6 });
    }
  });
  E.on('chimera.buck', (e) => {
    if (e.answered === null) { dust(groundAt(e.at, v2), { radius: 6, count: 10, life: 1.2, color: DUST, height: 0.8 }); snd('pl.voice', e.at, { dur: 0.6, size: 0.8, pitch: 1.1 }); shake(0.3, null); }
    else if (e.answered) { snd('hydraulic', e.at, { dur: 0.3, size: 0.6 }); shake(0.2, null); }
    else { snd('pl.metal', e.at, { size: 0.8 }); shake(0.45, null); }
  });
  E.on('chimera.slam', (e) => {
    // thrown down: a ground shock, a dust wall, plates and slag flying, a flash and a heavy hit-stop (game emits it)
    fx.ring(e.at, { ground: true, radius: 34, color: 0xd8e2f0, life: 0.9, width: 5, intensity: 2.4 });
    fx.ring(e.at, { ground: true, radius: 18, color: 0xb8c2d0, life: 0.6, width: 3, intensity: 2 });
    dust(e.at, { radius: 16, count: 36, life: 2.6, color: DUST, height: 2.2 });
    fx.debris(e.at, { count: 40, speed: 26, size: 1.3, life: 2.6, color: 0x2a2630 });
    fx.sparks(e.at, UP, { count: 30, speed: 18, spread: 1.6, size: 0.34, life: 1.1, color: EMBER_ORANGE, color2: 0x5a2008 });
    fx.post.flash(0.16, 0xeaf4ff); radial(0.45, e.at);
    snd('pl.slam', e.at, { size: 1 }); snd('pl.death', e.at, { gain: 0.5 });
    shake(1.4, null);
  });
  E.on('chimera.counter', (e) => {
    fx.post.flash(0.3, STEEL);
    fx.ring(groundAt(e.at, v2), { ground: true, radius: 22, color: STEEL, life: 0.6, width: 3, intensity: 2.6 });
    fx.glint(v3.set(e.at.x, e.at.y + 8, e.at.z), { size: 12, color: 0xeaf4ff, intensity: 4, life: 0.3 });
    ctx.cue('ui.perfect'); snd('clank', e.at, { size: 1 }); hitStop(0.08); shake(0.5, null);
  });
  E.on('chimera.thrown', (e) => {
    dust(groundAt(e.at, v2), { radius: 8, count: 18, life: 1.8, color: DUST, height: 1 });
    snd('pl.metal', e.at, { size: 1 }); shake(0.7, null);
  });
  E.on('chimera.guard', (e) => { guardOn = e.on; guardTick = 0; if (e.on) { snd('pl.shell', e.at); wingFx(true); } });
  // ---- R19 / R20 (cast=mil): the tail whip, the grapple line, the claws, the pounce, a standing dash (sound hooks:
  // 'whoosh' + 'pl.crack' whip, 'pl.launch' / 'pl.hook' / 'hydraulic' line, 'clank' + 'pl.metal' claws, 'pl.slam'
  // finisher, 'pl.step' landing)
  E.on('chimera.whip', (e) => {
    snd('whoosh', e.at, { dur: 0.35, gain: 0.9 });
    if (e.hits) { snd('pl.crack', e.at, { gain: 0.75 }); shake(0.5, null); radial(0.18, e.at); }
    dust(groundAt(e.at, v2), { radius: 14, count: 16, life: 1.0, color: DUST, height: 0.8 });
    fx.ring(v2, { ground: true, radius: 26, color: 0xcfe0f0, life: 0.35, width: 1.4, intensity: 1.2 });
  });
  E.on('chimera.pull', (e) => {
    if (e.stage === 'throw') snd('pl.launch', e.at, { gain: 0.8 });
    else if (e.stage === 'wrap') { snd('pl.hook', e.to, { gain: 0.9 }); fx.sparks(e.to, UP, { count: 18, speed: 14, spread: 1.6, size: 0.18, color: WHITE, color2: STEEL }); shake(0.25, null); }
    else if (e.stage === 'reel') { snd('hydraulic', e.to, { dur: 0.4, size: 0.9 }); dust(groundAt(e.to, v2), { radius: 10, count: 22, life: 1.4, color: DUST, height: 1.2 }); shake(0.45, null); }
    else snd('pl.buzz', e.at, { gain: 0.4 });
  });
  E.on('chimera.claw', (e) => {
    if (!e.hit) { snd('whoosh', e.at, { dur: 0.15, gain: 0.4 }); return; }
    snd('clank', e.at, { size: e.finisher ? 1 : 0.55 + 0.05 * Math.min(8, e.combo), gain: 0.8 });
    sndLimited('pl.metal', e.at, { size: 0.6, gain: 0.5 });
    if (e.finisher) { snd('pl.slam', e.at, { size: 0.7, gain: 0.8 }); fx.post.flash(0.1, 0xeaf4ff); shake(0.9, null); radial(0.3, e.at); fx.ring(e.at, { radius: 12, color: EMBER_ORANGE, life: 0.4, intensity: 2.4 }); }
    else shake(0.18 + 0.03 * Math.min(8, e.combo), null);
  });
  E.on('chimera.pounce', (e) => {
    if (e.stage === 'leap') { snd('whoosh', e.at, { dur: 0.5, gain: 0.8 }); snd('hydraulic', e.at, { dur: 0.3, size: 0.8 }); return; }
    groundAt(e.at, v2);
    dust(v2, { radius: 12, count: 26, life: 1.6, color: DUST, height: 1.2 });
    fx.ring(v2, { ground: true, radius: 20, color: 0xb8c2d0, life: 0.6, width: 2.4, intensity: 1.6 });
    snd('pl.step', e.at, { size: 1 }); shake(0.7, null);
  });
  E.on('machine.dash', (e) => {
    if (e.dodged) { fx.glint(v2.set(e.at.x, e.at.y + 5, e.at.z), { size: 6, color: 0xeaf4ff, intensity: 3, life: 0.2 }); return; }
    dust(groundAt(e.at, v2), { radius: 3, count: 8, life: 0.8, color: DUST, height: 0.5 });
    snd('hydraulic', e.at, { dur: 0.2, size: 0.5 });
  });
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
    // art pass 29 Nov: the hit frame was washed out white; a short cold flash keeps the lunge and the pulse readable
    fx.post.flash(0.3, 0xcfe0ff, 7);
    fx.ring(e.at, { radius: 30, color: 0xcfe4ff, life: 0.8, intensity: 2.2, width: 4 });
    fx.ring(groundAt(e.at, v3), { ground: true, radius: 40, color: 0xb8c8e0, life: 1.0, width: 4, intensity: 1.2 });
    fx.light(e.at, { color: 0xcfe4ff, intensity: 120, range: 50, life: 0.45 });
    fx.post.chroma(0.5); fx.post.radial(0.4, e.at);
    snd('pl.crack', e.at);
    shake(1.2, null); hitStop(0.07);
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

  /** R16: one lock group seats in the cutscene (forelegs, hind legs, body + shield, head + tail + guns) */
  function cutBeat(at: THREE.Vector3, i: number): void {
    // round 3: lighter flashes; the last beat (the model pops in on it) the lightest, so the finished beast reads
    const last = i >= Math.max(0, ctx.planInfo.locks.length - 1);
    fx.post.flash(last ? 0.1 : 0.2, 0xeaf4ff, last ? 7 : 5);
    fx.post.chroma(last ? 0.08 : 0.2);
    fx.glint(at, { size: last ? 7 : 12, color: WHITE, intensity: last ? 3 : 4.5, life: last ? 0.18 : 0.3 });
    fx.ring(at, { radius: 15, color: STEEL, life: 0.5, width: 2.2, intensity: 3 });
    groundAt(at, v2);
    fx.ring(v2, { ground: true, radius: 24, color: 0xd8e2f0, life: 0.7, width: 3, intensity: 1.6 });
    fx.sparks(at, UP, { count: 60, speed: 30, spread: 1.8, size: 0.24, life: 0.7, color: WHITE, color2: STEEL });
    fx.light(v3.set(at.x, at.y + 3, at.z), { color: 0xcfe4ff, intensity: 140, range: 40, life: 0.35 });
    snd('stab', at, { gain: 0.85 }); snd('lock', at, { size: 1 }); snd('dockNote', at, { step: Math.min(4, i) });
    shake(0.55, null);
  }

  /** shell guard shimmer on the two wings */
  function wingFx(big: boolean): void {
    // round 4 integrator (TEEN model): the shimmer on the drawn shell (its spots), not on the hidden wing modules
    if (ctx.chimera.fxPoint?.('shell', v2, 0)) {
      for (let i = 0; i < (big ? 3 : 2); i++) {
        ctx.chimera.fxPoint('shell', v2, big ? i * 2 : fx.rng.int(0, 5));
        fx.glint(v2, { size: big ? 6 : 2.4, color: 0xcfe8ff, intensity: big ? 3 : 2, life: 0.25 });
        if (big) fx.ring(v2, { radius: 8, color: UNIT_FX.ASPIDOCHELONE, life: 0.5, intensity: 2 });
      }
      return;
    }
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
    playCut(kind, site, duration) { cam.cutscene(kind, site, duration); fx.post.letterbox(1); lockIdx = 0; },
    cutHero() { cam.cutHero(); },
    playTeenCut(kind, beast, duration, fromTitan) { cam.teenCut(kind, beast, duration, !!fromTitan); fx.post.letterbox(1); lockIdx = 0; },
    chaseTitan(root) { cam.chase(root, 'TITAN'); fx.post.letterbox(0); },
    playStrike(target) { cam.strike(target); fx.post.letterbox(1); },
    playBreach(at) { cam.breach(at); },
    playWin(at) { cam.win(at); fx.post.letterbox(1); },
    release() { cam.release(); fx.post.letterbox(0); },
    hold(e) { cam.hold(e); },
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
            dust(v2, { radius: 3.5, count: 4, life: 1, color: ASH, height: 0.5 });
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
        if (chargeTick <= 0) { chargeTick = 0.1; dust(groundAt(ctx.chimera.pos, v2), { radius: 3, count: 4, life: 1, color: DUST }); }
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
      // damage vignette eases back to the base
      vig = Math.max(0, vig - dt * 0.6);
      fx.post.vignette(0.18 + vig);
      bedTick -= dt;
      if (bedTick <= 0) { bedTick = 0.1; beds(); }
      cam.update(dt);
      // CHIMERA art pass (29 Nov): the beast's detail kit follows the build (grows in over LOCK and RISE) and breathes
      (ctx.chimera?.root.userData.kitTick as ((dt: number) => void) | undefined)?.(dt);
      // dev stills only: window.__camPin = { pos: [x,y,z], look: [x,y,z] } holds the camera there (manual mode)
      const pin = manual ? (window as unknown as { __camPin?: { pos: number[]; look: number[] } }).__camPin : undefined;
      if (pin) { ctx.camera.position.set(pin.pos[0], pin.pos[1], pin.pos[2]); ctx.camera.lookAt(pin.look[0], pin.look[1], pin.look[2]); ctx.camera.updateMatrixWorld(); }
      updateLods(ctx.camera); // budget pass: far versions of the whole vehicles and the Ridgebacks
      void lastPhase;
    },
    reset() {
      cam.reset(); postDirty = true; vig = 0; guardOn = false; tellLeft = 0; deathT = -1; lockIdx = 0; heatBand = 0;
      for (const b of boosts) b.trail.stop();
      boosts.length = 0;
    },
  };
  return api;
}
