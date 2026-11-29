/**
 * Round 5 (R20, chimera fighting owner, TEEN only): how the teen CHIMERA fights. game/index.ts calls `tick` from its
 * CHIMERA turn (kidChimera) instead of the old FIRE / POWER (charge and smash) / GUARD; `cast=mil` never gets here.
 * Hand-to-hand is the way to fight, the guns help:
 *   WHIP  (main button: left click / RT, also F / X)  the beast hops and spins once with the dragon tail lashed out:
 *         every monster whose body the tail sweeps through is struck (crack, arc trail, sparks, hit-stop, stagger),
 *         Scuttlers under the sweep die. About 0.5 s, the next one spins the other way (hold the button to chain).
 *   GRAB  the same button when the monster under the sight is OUT of whip reach (up to CF.grabR m): the crane arm's
 *         dragon head throws the grapple, the cable coils round it, then CHIMERA yanks it across the ground to its
 *         claws (1.0-1.3 s in all). A shallow one (a bulge, a dive just begun) is pulled up first; a deep one: "TOO DEEP!"
 *   CLAW! while it is held (CF.holdS s, the cable on it): each press is one front-claw swipe (left, right, ...), as
 *         fast as you press up to a cap (holding the button swipes slowly); then the two-claw FINISHER knocks it away
 *         and the cable lets go. The best damage in the game by far.
 *   POWER (right click / LT) the wing-gust POUNCE: a leap with the wings spread onto the monster (or forward), a stomp
 *         ring on landing that hits and staggers whatever is near. Refills.
 *   GUARD (Shift / B) the shell guard (unchanged).  BLAST (E or Q / RB or LB, hold) the wing-pod guns: weak, helpful.
 *   DASH  (Space / A) a quick low bound in the stick's direction, 1.2 s refill.
 * State for the HUD, the bot and tests: CF_INFO (also window.__gameInfo.cf).
 */
import * as THREE from 'three';
import type { EmberLike, PlayCtx } from '../types';
import type { FireOpts, WeaponTarget } from '../weapons';
import { createGrappleFx } from '../chimera/whip';

/** the numbers (raw damage goes through the game's KID rules: x0.7 body / x1.7 weak spot, x1.6 while staggered, x2.4
 *  for CHIMERA) */
export const CF = {
  /** whip: tail reach pad over the drawn tail (m, to the monster's body surface), raw damage, stagger (s) */
  whipPad: 8, whipRaw: 24, whipStun: 0.7,
  /** grab: max range (m, to the body surface), hook speed (m/s), wrap time, pull speed (m/s), where it ends up (m from
   *  CHIMERA's root, centre to centre), refill after a hold (s), after a miss (s), raw damage of the wrap */
  grabR: 70, hookSpeed: 210, wrapS: 0.16, pullSpeed: 85, pullTo: 16.5, grabCd: 2.2, missCd: 0.8, wrapRaw: 12,
  /** hold: seconds the cable holds it, swipes before the finisher, the fastest swipe gap (s), the swipe gap while the
   *  button is only held (s), raw damage of a swipe and of the finisher, the finisher's throw (m) */
  holdS: 3.6, clawMax: 12, clawGap: 0.15, clawHoldGap: 0.45, clawRaw: 26, finRaw: 120, finThrow: 36,
  /** pounce: refill (s), flight (s), height (m), raw damage, stagger (s), stomp radius (m) */
  powerCd: 5, pounceT: 0.75, pounceH: 8, pounceRaw: 70, pounceStun: 2, stompR: 20,
  /** dash: refill (s), distance (m), time (s), hop (m) */
  dashCd: 1.2, dashDist: 15, dashT: 0.3, dashH: 1,
  /** blast: gap (s), raw damage a round */
  blastGap: 0.3, blastRaw: 4,
} as const;

type Move = 'whip' | 'grab' | 'claw' | 'finisher' | 'pounce' | 'blast';
/** HUD / bot / tests */
export const CF_INFO = {
  on: false,
  /** what the main button does now: 'whip', 'grab' (the target is out of reach), 'claw' (held), 'busy' */
  main: 'whip' as 'whip' | 'grab' | 'claw' | 'busy',
  grab: '' as '' | 'fly' | 'wrap' | 'pull' | 'hold' | 'fin' | 'deep',
  grabFill: 1, powerFill: 1, dashFill: 1, blastOn: false, pounceOn: false, holdLeft: 0, swipes: 0,
  used: { whip: 0, whipHits: 0, grab: 0, grabDeep: 0, grabHeld: 0, claw: 0, clawHits: 0, finisher: 0, pounce: 0, pounceHits: 0, dash: 0, blast: 0, guard: 0 },
  /** core damage done per move (game units) */
  dmg: { whip: 0, grab: 0, claw: 0, finisher: 0, pounce: 0, blast: 0 } as Record<Move, number>,
  /** the old bite / charge: must stay 0 in TEEN (counted from chimera.charge events and CHIMERA 'ram' shots) */
  bite: 0,
};

export interface ChimFightDeps {
  ctx: PlayCtx;
  embers: EmberLike[];
  live(e: EmberLike): boolean;
  tgtOf(e: EmberLike): WeaponTarget;
  fo0(): FireOpts;
  focusOn(e: EmberLike): void;
  kidTip(key: string): void;
  /** BLAST: one round of the wing-pod guns at the sight */
  fireGun(raw: number): void;
  /** GUARD pressed (the game's shell guard slot; it buzzes when not ready) */
  guard(): void;
  /** the weapons module's melee contact */
  claw(from: THREE.Vector3, dir: THREE.Vector3, o: FireOpts): void;
}

export interface ChimFight { tick(dt: number): void; reset(): void }

export function createChimFight(D: ChimFightDeps): ChimFight {
  const { ctx } = D;
  const ch = ctx.chimera, ev = ctx.events, fx = ctx.fx;
  const gfx = createGrappleFx(ctx);
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), tip = new THREE.Vector3(), sp = new THREE.Vector3(), sd = new THREE.Vector3();
  const from = new THREE.Vector3(), hookAt = new THREE.Vector3(), hookTo = new THREE.Vector3(), pullDest = new THREE.Vector3();
  // timers and state
  let grabCd = 0, powerCd = 0, dashCd = 0, blastCd = 0, whipBuf = 0, whipDir = 1, prevBear = 0, crackDone = false;
  const whipHit = new Set<EmberLike>();
  let whipTrail: ReturnType<typeof fx.trail> | null = null;
  let G: { st: '' | 'fly' | 'wrap' | 'pull' | 'hold' | 'fin' | 'deep'; t: number; e: EmberLike | null; dur: number; swipes: number; queue: number; gap: number; autoT: number; side: number; finAt: number; dustT: number } =
    { st: '', t: 0, e: null, dur: 0, swipes: 0, queue: 0, gap: 0, autoT: 0, side: 0, finAt: -1, dustT: 0 };
  const swipes: { t: number; side: number; trail: ReturnType<typeof fx.trail> | null }[] = [];
  /** blast damage = CHIMERA's core damage between ticks that no melee move did (the pods' rounds land in the weapons
   *  update): a core snapshot per monster at the end of each tick and the melee done since */
  const snap = new Map<EmberLike, number>();
  let meleeAcc = 0;
  function coreDrop(): number {
    let d = 0;
    for (const e of D.embers) { const c = e.state === 'dead' ? 0 : e.coreHp ?? 0, s0 = snap.get(e); if (s0 !== undefined && s0 > c) d += s0 - c; }
    return d;
  }
  function takeSnap(): void { for (const e of D.embers) snap.set(e, e.state === 'dead' ? 0 : e.coreHp ?? 0); meleeAcc = 0; }
  // out of the CHIMERA phase (split, titan, restart): everything lets go
  ev.on('phase', (p) => { if (p.phase !== 'chimera' && p.phase !== 'strike') api.reset(); });
  ev.on('cut.start', () => { api.reset(); });
  // the old bite must never run in TEEN: count anything that would be it
  ev.on('chimera.charge', () => { CF_INFO.bite++; });
  ev.on('weapon.fire', (e) => { if (e.owner === 'CHIMERA' && (e.kind === 'ram' || e.kind === 'crusher') && CF_INFO.on) CF_INFO.bite++; });

  // ------------------------------------------------------------------ helpers
  const M = () => ch.moves;
  /** distance from CHIMERA's root to e's body surface (horizontal-ish), closest point in out */
  function bodyDist(e: EmberLike, out: THREE.Vector3): number {
    v4.set(ch.pos.x, e.pos.y + 6, ch.pos.z);
    return D.tgtOf(e).closest(v4, out);
  }
  /** the monster the player means: the one under the sight, else the one nearest the sight's line (generous), else none.
   *  A burrowed one counts by its ground spot (so a grab can try to pull it up) */
  function sightTarget(): EmberLike | null {
    const A = ctx.aim;
    if (!A) return null;
    const slot = A.emberSlot ?? -1;
    if (slot >= 0) { const e = D.embers.find((x) => x.slot === slot); if (e && D.live(e)) return e; }
    let best: EmberLike | null = null, bd = 0.2; // rad off the sight's line (about 11 deg)
    const ay = A.yaw;
    for (const e of D.embers) {
      if (!D.live(e)) continue;
      const p = e.exposed ? e.pos : e.state === 'tell' ? e.target : e.pos;
      const dx = p.x - ch.pos.x, dz = p.z - ch.pos.z, d = Math.hypot(dx, dz);
      if (d > CF.grabR + 25) continue;
      const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - ay), Math.cos(Math.atan2(dx, dz) - ay)));
      const tol = e.exposed ? 0.2 + 8 / Math.max(8, d) : 0.14;
      if (off < tol && off < bd + tol) { bd = off; best = e; }
    }
    return best;
  }
  /** one landed blow through the weapons module's claw contact (sparks, chips, slag, a wound, hit-stop, the hit and its
   *  damage through the game's rules); returns the core damage it did */
  function strike(e: EmberLike, pt: THREE.Vector3, dir: THREE.Vector3, raw: number, stun: number, scale: number, move: Move): number {
    const before = e.coreHp ?? 0;
    sd.copy(dir); sd.y *= 0.3; if (sd.lengthSq() < 1e-6) sd.set(0, 0, 1); sd.normalize();
    sp.copy(pt).addScaledVector(sd, -1.5);
    const o = D.fo0(); o.damage = raw; o.reach = 6; o.scale = scale;
    D.claw(sp, sd, o);
    const done = Math.max(0, before - (e.coreHp ?? 0));
    CF_INFO.dmg[move] += done; meleeAcc += done;
    if (D.live(e)) {
      if (stun > 0) e.stun?.(stun);
      const c = Math.cos(e.yaw), sn = Math.sin(e.yaw);
      e.flinch?.(((pt.x - e.pos.x) * c - (pt.z - e.pos.z) * sn) >= 0 ? 1 : -1, 1);
    }
    return done;
  }
  const UP = new THREE.Vector3(0, 1, 0);
  /** a big word over a point (kid style), 1 s */
  const popEl = typeof document !== 'undefined' ? document.createElement('div') : null;
  let popT = 0; const popAt = new THREE.Vector3();
  if (popEl) {
    popEl.style.cssText = 'position:absolute;left:0;top:0;display:none;pointer-events:none;font:900 34px "Arial Rounded MT Bold","Nunito","Trebuchet MS",sans-serif;color:#fff;-webkit-text-stroke:3px #1b2040;paint-order:stroke fill;text-shadow:0 3px 0 #1b2040;white-space:nowrap;z-index:5;letter-spacing:.04em';
    popEl.className = 'k-cfpop';
  }
  function pop(text: string, at: THREE.Vector3, color: string): void {
    if (!popEl) return;
    const hud = document.getElementById('hud') ?? document.body;
    if (popEl.parentElement !== hud) hud.appendChild(popEl);
    popEl.textContent = text; popEl.style.color = color; popAt.copy(at); popT = 1.1;
  }
  function popTick(dt: number): void {
    if (!popEl || popT <= 0) { if (popEl && popEl.style.display !== 'none') popEl.style.display = 'none'; return; }
    popT -= dt;
    v1.copy(popAt); v1.y += 6 + (1.1 - popT) * 4; v1.project(ctx.camera);
    const W = (popEl.parentElement?.clientWidth ?? 960), H = (popEl.parentElement?.clientHeight ?? 540);
    if (v1.z > 1) { popEl.style.display = 'none'; return; }
    const s = popT > 0.95 ? 0.7 + (1.1 - popT) * 3 : 1;
    popEl.style.display = 'block';
    popEl.style.opacity = String(Math.min(1, popT / 0.3));
    popEl.style.transform = `translate(${((v1.x * 0.5 + 0.5) * W).toFixed(0)}px, ${((-v1.y * 0.5 + 0.5) * H).toFixed(0)}px) translate(-50%,-100%) scale(${s.toFixed(2)})`;
  }

  // ------------------------------------------------------------------ WHIP
  function startWhip(): boolean {
    const mv = M();
    if (!mv || mv.whipping || mv.airborne) return false;
    whipDir = -whipDir;
    if (!mv.whip(whipDir)) return false;
    CF_INFO.used.whip++;
    whipHit.clear(); crackDone = false;
    mv.tailTip(tip); prevBear = Math.atan2(tip.x - ch.pos.x, tip.z - ch.pos.z);
    whipTrail?.stop();
    whipTrail = fx.trail(() => mv.tailTip(tip), { color: 0x7dffc0, width: 2.4, length: 0.2, intensity: 4.5, hot: 0.75 });
    ctx.cue('whoosh', { dur: 0.45, gain: 0.9 });
    return true;
  }
  function whipTick(): void {
    const mv = M();
    if (!mv) return;
    const u = mv.whipU;
    if (!mv.whipping) { if (whipTrail) { whipTrail.stop(); whipTrail = null; } return; }
    if (u < 0) return;
    mv.tailTip(tip);
    const bear = Math.atan2(tip.x - ch.pos.x, tip.z - ch.pos.z);
    // the swept arc since the last tick (the spin is under a full turn per tick, so the short way round is right)
    let a0 = prevBear, sweep = Math.atan2(Math.sin(bear - prevBear), Math.cos(bear - prevBear));
    if (sweep < 0) { a0 = bear; sweep = -sweep; }
    prevBear = bear;
    const reach = mv.whipReach + CF.whipPad;
    for (const e of D.embers) {
      if (!D.live(e) || !e.exposed || whipHit.has(e)) continue;
      const d = bodyDist(e, v1);
      if (d > reach) continue;
      // the body spans an angle as seen from the root: hit when the sweep overlaps it
      const b = Math.atan2(v1.x - ch.pos.x, v1.z - ch.pos.z);
      const half = Math.min(1.2, 12 / Math.max(6, Math.hypot(e.pos.x - ch.pos.x, e.pos.z - ch.pos.z)));
      const off = Math.atan2(Math.sin(b - a0), Math.cos(b - a0));
      const inArc = (off >= -half && off <= sweep + half) || Math.abs(Math.atan2(Math.sin(b - bear), Math.cos(b - bear))) < half;
      if (!inArc) continue;
      whipHit.add(e);
      // tangential blow at the body point the tail meets
      v2.set(Math.cos(bear), 0, -Math.sin(bear)).multiplyScalar(-whipDir);
      v1.y = Math.max(v1.y, e.pos.y + 5);
      strike(e, v1, v2, CF.whipRaw, CF.whipStun, 2.3, 'whip');
      CF_INFO.used.whipHits++;
      fx.glint(v1, { size: 10, color: 0xd8ffe8, intensity: 5, life: 0.18 });
      fx.sparks(v1, v2, { count: 46, speed: 30, spread: 0.9, size: 0.3, life: 0.6, color: 0xe8fff2, color2: 0x3fd497 });
      ev.emit('cam.shake', { amount: 0.5, at: v1, distance: 0 });
      ctx.cue('pl.crack', { gain: 1 });
      D.focusOn(e);
    }
    // Scuttlers under the sweep
    const sw = ctx.horde?.swarm;
    if (sw && sw.alive > 0) { sw.blast(tip, 7); v3.lerpVectors(ch.pos, tip, 0.6); v3.y = tip.y; sw.blast(v3, 6); }
    // the crack: at the fastest point of the spin, a white glint and a snap at the tip
    if (!crackDone && u >= 0.5) {
      crackDone = true;
      fx.glint(tip, { size: 9, color: 0xffffff, intensity: 6, life: 0.14 });
      fx.ring(tip, { radius: 5, color: 0xd8ffe8, life: 0.22, width: 0.9, intensity: 3.5 });
      if (whipHit.size === 0) ctx.cue('pl.crack', { gain: 0.6 });
    }
  }

  // ------------------------------------------------------------------ GRAB / HOLD / CLAW
  function startGrab(e: EmberLike): void {
    const mv = M();
    if (!mv) return;
    CF_INFO.used.grab++;
    G = { st: 'fly', t: 0, e, dur: 0, swipes: 0, queue: 0, gap: 0, autoT: 0, side: 0, finAt: -1, dustT: 0 };
    if (e.exposed) { bodyDist(e, hookTo); hookTo.y = Math.max(hookTo.y, e.pos.y + 5); }
    else { const p = e.state === 'tell' ? e.target : e.pos; hookTo.set(p.x, ctx.level.groundY(p.x, p.z) + 1, p.z); }
    mv.craneTip(from);
    G.dur = Math.min(0.34, Math.max(0.12, from.distanceTo(hookTo) / CF.hookSpeed));
    mv.grapple('throw', hookTo);
    ctx.cue('pl.hook', { gain: 1 });
    ctx.cue('whoosh', { dur: 0.3, gain: 0.7 });
    D.kidTip('whipgrab');
  }
  function endGrab(cd: number): void {
    const mv = M();
    G.st = ''; G.e = null; G.finAt = -1;
    gfx.off();
    mv?.grapple(null); mv?.root(false);
    for (const s of swipes) s.trail?.stop();
    swipes.length = 0;
    grabCd = cd;
  }
  function grabTick(dt: number, mainHit: boolean, mainDown: boolean): void {
    const mv = M(), e = G.e;
    if (!mv || !e) { endGrab(CF.missCd); return; }
    G.t += dt;
    mv.craneTip(from);
    switch (G.st) {
      case 'fly': {
        // the hook flies to where it was thrown, following the monster if it moves
        if (e.exposed) { bodyDist(e, hookTo); hookTo.y = Math.max(hookTo.y, e.pos.y + 5); }
        const k = Math.min(1, G.t / G.dur);
        hookAt.lerpVectors(from, hookTo, k);
        gfx.fly(from, hookAt);
        if (k >= 1) {
          const res = D.live(e) ? e.yank?.() ?? (e.exposed ? 'up' : 'deep') : 'deep';
          if (res === 'deep' || !D.live(e)) {
            G.st = 'deep'; G.t = 0; CF_INFO.used.grabDeep++;
            pop('TOO DEEP!', hookTo, '#ffd23f');
            fx.ring(v1.set(hookTo.x, ctx.level.groundY(hookTo.x, hookTo.z) + 0.3, hookTo.z), { ground: true, radius: 8, color: 0xffd23f, life: 0.4, width: 1.4, intensity: 2.5 });
            fx.dust(v1, { radius: 3, count: 8, life: 0.7, color: 0xd8c8b0 });
            ctx.cue('pl.buzz', { gain: 0.8 });
            mv.grapple(null);
            break;
          }
          G.st = 'wrap'; G.t = 0;
          e.grapple?.(1.5);
          D.focusOn(e);
          v2.subVectors(hookTo, from);
          strike(e, hookTo, v2, CF.wrapRaw, 0, 1.2, 'grab');
          fx.sparks(hookTo, v2.negate(), { count: 30, speed: 22, spread: 1.4, size: 0.25, life: 0.5, color: 0xffffff, color2: 0x9dffd6 });
          ctx.cue('clank', { gain: 1 });
          ev.emit('cam.hitstop', { frames: 2, at: hookTo });
          pop('GOT IT!', hookTo, '#9dffd6');
        }
        break;
      }
      case 'deep': {
        gfx.reel(from, hookTo, G.t / 0.3);
        if (G.t >= 0.3) endGrab(CF.missCd);
        break;
      }
      case 'wrap': {
        if (!D.live(e) || !e.exposed && e.state !== 'breach') { endGrab(CF.missCd); break; }
        e.grapple?.(1.5);
        gfx.hold(from, e, Math.min(1, G.t / CF.wrapS));
        mv.grapple('hold', e.pos);
        if (G.t >= CF.wrapS) {
          G.st = 'pull'; G.t = 0;
          v1.set(e.pos.x - ch.pos.x, 0, e.pos.z - ch.pos.z);
          const L = Math.max(1, v1.length());
          pullDest.copy(ch.pos).addScaledVector(v1, CF.pullTo / L); pullDest.y = 0;
          G.dur = Math.min(0.75, Math.max(0.28, (L - CF.pullTo) / CF.pullSpeed));
          hookAt.set(e.pos.x, 0, e.pos.z);
          mv.root(true, e.pos);
          ctx.cue('pl.hook', { gain: 0.8 });
          ev.emit('cam.shake', { amount: 0.35, at: ch.pos, distance: 0 });
        }
        break;
      }
      case 'pull': {
        if (!D.live(e)) { endGrab(CF.missCd); break; }
        e.grapple?.(1.5);
        // dragged across the ground on an ease-in (a yank), turned broadside so the claws rake its flank
        const k0 = Math.min(1, (G.t - dt) / G.dur), k1 = Math.min(1, G.t / G.dur);
        const e0 = k0 * k0 * (3 - 2 * k0) * 0.3 + k0 * k0 * 0.7, e1 = k1 * k1 * (3 - 2 * k1) * 0.3 + k1 * k1 * 0.7;
        const tx = hookAt.x + (pullDest.x - hookAt.x) * e1, tz = hookAt.z + (pullDest.z - hookAt.z) * e1;
        const toCh = Math.atan2(ch.pos.x - e.pos.x, ch.pos.z - e.pos.z);
        let want = toCh + Math.PI / 2; if (Math.abs(Math.atan2(Math.sin(want - e.yaw), Math.cos(want - e.yaw))) > Math.PI / 2) want += Math.PI;
        const dy = Math.atan2(Math.sin(want - e.yaw), Math.cos(want - e.yaw)) * Math.min(1, dt * 7);
        void e0;
        e.drag?.(tx - e.pos.x, tz - e.pos.z, dy);
        mv.root(true, e.pos);
        gfx.hold(from, e, 1);
        G.dustT -= dt;
        if (G.dustT <= 0) { G.dustT = 0.07; v1.set(e.pos.x, ctx.level.groundY(e.pos.x, e.pos.z), e.pos.z); fx.dust(v1, { radius: 3.2, count: 5, life: 0.7, color: 0xd8c8b0, height: 0.6 }); }
        if (k1 >= 1) {
          G.st = 'hold'; G.t = 0; G.gap = 0; G.autoT = CF.clawHoldGap; G.queue = 0;
          CF_INFO.used.grabHeld++;
          e.stun?.(CF.holdS + 0.8);
          v1.set(e.pos.x, ctx.level.groundY(e.pos.x, e.pos.z), e.pos.z);
          fx.ring(v1, { ground: true, radius: 14, color: 0xe8e0d0, life: 0.5, width: 2, intensity: 1.6 });
          fx.dust(v1, { radius: 5, count: 12, life: 0.9, color: 0xd8c8b0 });
          ev.emit('cam.shake', { amount: 0.7, at: v1, distance: 0 });
          ev.emit('cam.hitstop', { frames: 3, at: v1 });
          ctx.cue('pl.slam', { gain: 0.6 });
          D.kidTip('claw');
        }
        break;
      }
      case 'hold': {
        if (!D.live(e) || !e.exposed) { endGrab(CF.grabCd); break; }
        e.grapple?.(0.4);
        mv.root(true, e.pos);
        mv.grapple('hold', e.pos);
        gfx.hold(from, e, 1);
        G.gap = Math.max(0, G.gap - dt);
        // presses: each one a swipe, as fast as they come up to the cap (two may wait); a held button swipes slowly
        if (mainHit) G.queue = Math.min(2, G.queue + 1);
        G.autoT -= dt;
        if (mainDown && G.autoT <= 0 && G.queue === 0) { G.queue = 1; }
        if (G.queue > 0 && G.gap <= 0) {
          G.queue--; G.gap = CF.clawGap; G.autoT = CF.clawHoldGap;
          G.side = 1 - G.side;
          mv.claw(G.side);
          CF_INFO.used.claw++;
          const side = G.side;
          const trail = fx.trail(() => mv.clawPoint(side, v4), { color: 0xffffff, width: 1.5, length: 0.12, intensity: 4, hot: 0.9 });
          swipes.push({ t: mv.clawHitT, side, trail });
          ctx.cue('whoosh', { dur: 0.18, gain: 0.5 });
        }
        for (let i = swipes.length - 1; i >= 0; i--) {
          const s = swipes[i];
          s.t -= dt;
          if (s.t > -0.06) { if (s.t <= 0 && s.t > -dt) clawLand(e, s.side); continue; }
          s.trail?.stop(); swipes.splice(i, 1);
        }
        if (G.swipes >= CF.clawMax || (G.t >= CF.holdS && swipes.length === 0)) {
          if (G.swipes > 0) { G.st = 'fin'; G.t = 0; G.finAt = mv.finisher(); ctx.cue('pl.voice', { gain: 0.6 }); }
          else { e.flinch?.(1, 1); endGrab(CF.grabCd); }
        }
        break;
      }
      case 'fin': {
        if (!D.live(e)) { endGrab(CF.grabCd); break; }
        e.grapple?.(0.4);
        gfx.hold(from, e, 1);
        if (G.finAt >= 0 && G.t >= G.finAt) {
          G.finAt = -1;
          CF_INFO.used.finisher++;
          // both claws come down on it: a big blow, the cable snaps off, it is thrown away
          mv.clawPoint(0, v1); mv.clawPoint(1, v2); v1.add(v2).multiplyScalar(0.5);
          bodyDist(e, v3); v3.y = Math.max(v3.y, e.pos.y + 6);
          const hitAt = v4.copy(v3);
          v2.set(e.pos.x - ch.pos.x, 0, e.pos.z - ch.pos.z).normalize();
          strike(e, hitAt, v2, CF.finRaw, 0, 3, 'finisher');
          fx.ring(hitAt, { radius: 16, color: 0xffffff, life: 0.4, width: 2.5, intensity: 4 });
          fx.ring(v1.set(e.pos.x, ctx.level.groundY(e.pos.x, e.pos.z) + 0.3, e.pos.z), { ground: true, radius: 24, color: 0x9dffd6, life: 0.6, width: 3, intensity: 2.6 });
          fx.glint(hitAt, { size: 18, color: 0xffffff, intensity: 6, life: 0.25 });
          fx.post.flash(0.08, 0xeafff4, 5);
          ev.emit('cam.shake', { amount: 1.2, at: hitAt, distance: 0 });
          ev.emit('cam.hitstop', { frames: 6, at: hitAt });
          ctx.cue('pl.slam', { gain: 1 });
          pop('SMASH!', hitAt, '#ffd23f');
          if (D.live(e)) {
            const c = Math.cos(e.yaw), sn = Math.sin(e.yaw);
            const side = (v2.x * c - v2.z * sn) >= 0 ? 1 : -1;
            e.toss?.(v2.x * CF.finThrow, v2.z * CF.finThrow, side, 0.6, 1.4);
          }
          gfx.off();
          mv.root(false); mv.grapple(null);
        }
        if (G.finAt < 0 && G.t >= 0.45) endGrab(CF.grabCd);
        break;
      }
    }
  }
  function clawLand(e: EmberLike, side: number): void {
    const mv = M();
    if (!mv || !D.live(e)) return;
    mv.clawPoint(side, v1);
    // the claw rakes the near flank at body height; generous: it always reaches what the cable holds
    v1.y = e.pos.y + 6;
    D.tgtOf(e).closest(v1, v3);
    v3.y = Math.max(v3.y, e.pos.y + 4);
    const sd = side ? -1 : 1;
    v2.set(e.pos.x - ch.pos.x, 0, e.pos.z - ch.pos.z).normalize();
    v2.x += Math.cos(ch.yaw) * sd * 0.6; v2.z += -Math.sin(ch.yaw) * sd * 0.6;
    strike(e, v3, v2, CF.clawRaw, 0, 1.7, 'claw');
    G.swipes++; CF_INFO.used.clawHits++;
    fx.sparks(v3, v2, { count: 26, speed: 24, spread: 1.1, size: 0.24, life: 0.45, color: 0xffffff, color2: 0x7fd8ff });
  }

  // ------------------------------------------------------------------ POWER (pounce), DASH, BLAST
  function startPounce(): boolean {
    const mv = M();
    if (!mv || mv.airborne || mv.whipping) return false;
    let e = sightTarget();
    if (e && !e.exposed) e = null;
    if (!e) {
      let bd = 70;
      for (const x of D.embers) { if (!D.live(x) || !x.exposed) continue; const d = bodyDist(x, v1); if (d < bd) { bd = d; e = x; } }
    }
    if (e && bodyDist(e, v1) > 70) e = null;
    if (e) {
      v1.set(ch.pos.x - e.pos.x, 0, ch.pos.z - e.pos.z);
      const L = Math.max(1, v1.length());
      const R = (ch.bodyR ?? 16) + 1.5;
      v2.copy(e.pos).addScaledVector(v1, Math.min(R, L) / L);
      if (v2.distanceTo(ch.pos) < 6) { v1.set(Math.sin(ch.yaw), 0, Math.cos(ch.yaw)); v2.copy(ch.pos).addScaledVector(v1, 6); }
    } else {
      const ay = ctx.aim?.yaw ?? ch.yaw;
      v2.set(ch.pos.x + Math.sin(ay) * 26, 0, ch.pos.z + Math.cos(ay) * 26);
    }
    if (!mv.leap('pounce', v2, CF.pounceT, CF.pounceH)) return false;
    CF_INFO.used.pounce++; CF_INFO.pounceOn = true;
    ctx.cue('pl.charge', { gain: 0.8 });
    ctx.cue('whoosh', { dur: 0.6, gain: 0.8 });
    return true;
  }
  function landed(kind: string, at: THREE.Vector3): void {
    const g = v1.set(at.x, ctx.level.groundY(at.x, at.z) + 0.2, at.z);
    if (kind === 'pounce') {
      CF_INFO.pounceOn = false;
      fx.ring(g, { ground: true, radius: CF.stompR + 4, color: 0xfff1b8, life: 0.6, width: 3, intensity: 2.6 });
      fx.ring(g, { ground: true, radius: CF.stompR * 0.6, color: 0x9dffd6, life: 0.45, width: 2.4, intensity: 3 });
      fx.dust(g, { radius: 7, count: 16, life: 1.0, color: 0xd8c8b0, height: 1.2 });
      ev.emit('cam.shake', { amount: 1.1, at: g, distance: 0 });
      ev.emit('cam.hitstop', { frames: 5, at: g });
      ctx.cue('pl.slam', { gain: 1 });
      // the stomp in front of the beast: whatever is near takes it and staggers
      v2.set(at.x + Math.sin(ch.yaw) * 8, at.y + 6, at.z + Math.cos(ch.yaw) * 8);
      for (const e of D.embers) {
        if (!D.live(e) || !e.exposed) continue;
        const d = D.tgtOf(e).closest(v2, v3);
        if (d > CF.stompR) continue;
        v4.subVectors(v3, v2);
        strike(e, v3, v4, CF.pounceRaw, CF.pounceStun, 2.6, 'pounce');
        CF_INFO.used.pounceHits++;
      }
      ctx.horde?.swarm.blast(g, CF.stompR + 2);
    } else if (kind === 'dash') {
      fx.dust(g, { radius: 3.5, count: 8, life: 0.6, color: 0xd8c8b0, height: 0.5 });
      ev.emit('cam.shake', { amount: 0.25, at: g, distance: 0 });
      ctx.horde?.swarm.blast(g, 9);
    } else if (kind === 'whip') {
      ev.emit('cam.shake', { amount: 0.2, at: g, distance: 0 });
    }
  }
  function startDash(): boolean {
    const mv = M(), c = ctx.controls;
    if (!mv || mv.airborne || mv.whipping || !c) return false;
    const mx = c.moveX, my = c.moveY;
    let dx = Math.sin(ch.yaw), dz = Math.cos(ch.yaw);
    if (Math.hypot(mx, my) > 0.2 && ctx.aim) {
      const cy = Math.cos(ctx.aim.yaw), sy = Math.sin(ctx.aim.yaw);
      const wx = sy * my - cy * mx, wz = cy * my + sy * mx, L = Math.hypot(wx, wz) || 1;
      dx = wx / L; dz = wz / L;
    }
    v1.set(ch.pos.x + dx * CF.dashDist, 0, ch.pos.z + dz * CF.dashDist);
    if (!mv.leap('dash', v1, CF.dashT, CF.dashH)) return false;
    CF_INFO.used.dash++;
    ctx.cue('whoosh', { dur: 0.3, gain: 0.7 });
    fx.post.speedLines?.(0.3, null, 0xdfe9ff);
    return true;
  }

  // ------------------------------------------------------------------ the tick
  let wasOn = false;
  const api: ChimFight = {
    tick(dt) {
      const c = ctx.controls, mv = M();
      CF_INFO.on = true;
      if (!wasOn) { wasOn = true; D.kidTip('chim'); takeSnap(); }
      CF_INFO.dmg.blast += Math.max(0, coreDrop() - meleeAcc); takeSnap();
      if (mv && mv.onLand !== landed) mv.onLand = landed;
      grabCd = Math.max(0, grabCd - dt); powerCd = Math.max(0, powerCd - dt); dashCd = Math.max(0, dashCd - dt); blastCd = Math.max(0, blastCd - dt);
      whipBuf = Math.max(0, whipBuf - dt);
      popTick(dt);
      if (!c) return;
      // round 5 integrator (one scheme for every form): WHIP / GRAB / CLAW on click / RT only; F / X is DASH now
      const mainHit = c.hit('fire');
      const mainDown = c.down('fire');
      // what the main button means right now
      const tgt = G.st ? null : sightTarget();
      let tgtD = Infinity;
      if (tgt) tgtD = tgt.exposed ? bodyDist(tgt, v1) : Math.hypot((tgt.state === 'tell' ? tgt.target : tgt.pos).x - ch.pos.x, (tgt.state === 'tell' ? tgt.target : tgt.pos).z - ch.pos.z);
      const reach = (mv?.whipReach ?? 22) + CF.whipPad;
      const wantGrab = !!tgt && tgtD > reach && tgtD <= CF.grabR;
      if (G.st === 'hold') CF_INFO.main = 'claw';
      else if (G.st) CF_INFO.main = 'busy';
      else CF_INFO.main = wantGrab && grabCd <= 0 ? 'grab' : 'whip';
      // the two tutorial cards (each shown once, when it applies; kidTip waits its turn)
      if (CF_INFO.main === 'grab') D.kidTip('whipgrab');
      if (CF_INFO.main === 'claw') D.kidTip('claw');
      if (G.st) grabTick(dt, mainHit, mainDown);
      else if (mv) {
        if (mainHit && wantGrab && grabCd <= 0 && !mv.airborne && !mv.whipping) startGrab(tgt!);
        else {
          if (mainHit) whipBuf = 0.25;
          if ((whipBuf > 0 || mainDown) && !mv.whipping && !mv.airborne) { if (startWhip()) whipBuf = 0; }
        }
      }
      whipTick();
      // POWER: the pounce
      if (c.hit('special')) {
        if (powerCd > 0 || G.st || !startPounce()) ev.emit('ui', { kind: 'buzz' });
        else powerCd = CF.powerCd;
      }
      // DASH: F / X (also X / D-pad down); CHIMERA cannot jump, so Space / A dashes too
      if (c.hit('hop') || c.hit('grab') || c.hit('dash')) {
        if (dashCd > 0 || G.st || !startDash()) ev.emit('ui', { kind: 'buzz' });
        else dashCd = CF.dashCd;
      }
      // GUARD
      if (c.hit('brace')) { D.guard(); CF_INFO.used.guard++; }
      // BLAST (hold)
      CF_INFO.blastOn = c.down('next') || c.down('prev');
      if (CF_INFO.blastOn && blastCd <= 0 && !G.st) {
        blastCd = CF.blastGap; CF_INFO.used.blast++;
        // its damage is counted from the core health change around the shot (projectiles land later: see residual)
        D.fireGun(CF.blastRaw);
      }
      CF_INFO.grab = G.st;
      CF_INFO.grabFill = grabCd > 0 ? 1 - grabCd / CF.grabCd : 1;
      CF_INFO.powerFill = 1 - powerCd / CF.powerCd;
      CF_INFO.dashFill = 1 - dashCd / CF.dashCd;
      CF_INFO.holdLeft = G.st === 'hold' ? Math.max(0, CF.holdS - G.t) : 0;
      CF_INFO.swipes = G.swipes;
      takeSnap();
    },
    reset() {
      if (G.st) endGrab(0);
      gfx.off();
      grabCd = 0; powerCd = 0; dashCd = 0; blastCd = 0; whipBuf = 0;
      whipTrail?.stop(); whipTrail = null;
      CF_INFO.on = false; wasOn = false; CF_INFO.main = 'whip'; CF_INFO.grab = '';
    },
  };
  return api;
}

