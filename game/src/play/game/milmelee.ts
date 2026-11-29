/**
 * R20 (cast=mil): CHIMERA's melee button (F / X) and the pounce (R19). There is no bite. Numbers: rules.ts CHIM_MELEE;
 * motion: chimera.milMoves (ChimeraMoves: the spin, the leap, the claw swipes, the finisher, the fan rearing for the
 * line); effects: chimera/tailfx.ts (whip trail, grapple line); sounds and sparks: the events below (fxcam) and the
 * weapons module's claw contact (sparks, chips, slag, wounds, hit-stop).
 *  press: an Ember's body within claw reach of the head -> a CLAW swipe (paws alternate, every 5th is the two-paw
 *         finisher); else the aimed Ember beyond whip reach and within line reach -> the GRAPPLE LINE (wrap, reel to the
 *         feet, stunned there); aimed Scuttlers -> they are reeled in and crushed; else -> the TAIL WHIP (a hop and one
 *         spin: everything in reach in front is struck and shoved, Scuttlers swept).
 *  hold : melee held CHIM_MELEE.pinHold s on a pinnable Ember in claw reach -> the PAW PIN (game/index.ts startHold).
 *  dash : X / D-pad down, or Space / A -> the POUNCE.
 * The game calls tick() every CHIMERA tick when it is not holding, fxTick() every CHIMERA tick, counter() on a perfect
 * brace (a free whip, then the line on the attacker if it is beyond whip reach).
 */
import * as THREE from 'three';
import type { ChimeraMoves, EmberLike, PlayCtx } from '../types';
import { CHIM_MELEE as CM } from './rules';
import { INFO } from './info';
import { createTailFx } from '../chimera/tailfx';

export interface MilMeleeDeps {
  ctx: PlayCtx;
  embers: EmberLike[];
  live(e: EmberLike): boolean;
  /** raw damage to e from CHIMERA (dealToEmber with the focus swapped) */
  hit(e: EmberLike, amount: number, at: THREE.Vector3, what: string, kind: string): void;
  /** a claw contact through the weapons module (owner CHIMERA); returns the Ember struck, or null */
  claw(at: THREE.Vector3, dir: THREE.Vector3, damage: number, reach: number, scale: number, hitStop: number): EmberLike | null;
  focusOn(e: EmberLike): void;
  /** start the paw pin (the R9 hold) on e */
  pin(e: EmberLike, countered: boolean): void;
  /** the countered attacker (a pin on it starts with one wrench done), or null */
  countered(): EmberLike | null;
  say(text: string, seconds: number): void;
  teach(key: string, text: string, seconds: number): void;
  key(a: 'grab' | 'dash' | 'hop'): string;
}
export interface MilMelee {
  tick(dt: number): void;
  fxTick(dt: number): void;
  counter(e: EmberLike | null): void;
  reset(): void;
  /** the line is out (throw, wrap or reel) */
  readonly busy: boolean;
}

export function createMilMelee(d: MilMeleeDeps): MilMelee {
  const { ctx, embers, live } = d;
  const chimera = ctx.chimera, events = ctx.events, controls = ctx.controls!, aim = ctx.aim!;
  const fx = createTailFx(ctx);
  const I = INFO.chim.mel;
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), head = new THREE.Vector3(), tip = new THREE.Vector3();
  const near = new THREE.Vector3(), dir = new THREE.Vector3();
  let whipCd = 0, lineCd = 0, pounceCd = 0;
  let whipPend = false, whipFree = false, whipT = -1, pullAfter: EmberLike | null = null;
  let combo = 0, lastSwipe = -9, side = 0, clock = 0, pinDone = false;
  const swipes: { t: number; e: EmberLike; side: number; fin: boolean; combo: number }[] = [];
  /** per Ember slot: claw window (s), shove velocity (m/s) and its time left */
  const win = [0, 0, 0], shoveX = [0, 0, 0], shoveZ = [0, 0, 0], shoveT = [0, 0, 0];
  /** the line */
  const line = { stage: '' as '' | 'throw' | 'wrap' | 'reel' | 'back', t: 0, dur: 0, e: null as EmberLike | null, from: new THREE.Vector3(), to: new THREE.Vector3(), sc: false, scTo: new THREE.Vector3(), free: false };
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < 64; i++) pts.push(new THREE.Vector3());

  const mv = (): ChimeraMoves | undefined => chimera.milMoves;
  const slot = (e: EmberLike): number => Math.max(0, Math.min(2, e.slot ?? 0));
  /** distance from p to e's body surface (a capsule round its long axis), and the nearest surface point in `out` */
  function surf(p: THREE.Vector3, e: EmberLike, out?: THREE.Vector3): number {
    const fx0 = Math.sin(e.yaw), fz0 = Math.cos(e.yaw);
    const along = THREE.MathUtils.clamp((p.x - e.pos.x) * fx0 + (p.z - e.pos.z) * fz0, -CM.bodyHalf, CM.bodyHalf);
    const cx = e.pos.x + fx0 * along, cz = e.pos.z + fz0 * along;
    const dx = p.x - cx, dz = p.z - cz, dd = Math.hypot(dx, dz) || 1e-3;
    if (out) out.set(cx + (dx / dd) * CM.bodyR, ctx.level.groundY(cx, cz) + 6, cz + (dz / dd) * CM.bodyR);
    return dd - CM.bodyR;
  }
  const fwdX = (): number => Math.sin(chimera.yaw), fwdZ = (): number => Math.cos(chimera.yaw);
  /** in front of the beast (the whip's half of the ring and a bit past the flanks) */
  function inFront(e: EmberLike, cos = -0.2): boolean {
    const dx = e.pos.x - chimera.pos.x, dz = e.pos.z - chimera.pos.z, dd = Math.hypot(dx, dz) || 1;
    return (dx * fwdX() + dz * fwdZ()) / dd >= cos;
  }
  function clawTarget(): EmberLike | null {
    chimera.headPos(head);
    let best: EmberLike | null = null, bd: number = CM.clawReach;
    for (const e of embers) {
      if (!live(e) || !e.exposed || !inFront(e, 0.1)) continue;
      const s = surf(head, e);
      if (s <= bd) { bd = s; best = e; }
    }
    return best;
  }
  /** the Ember under the sight (the aim resolves it), else the focus when the sight is close to it */
  function aimedEmber(): EmberLike | null {
    const sl = aim.emberSlot ?? -1;
    if (sl >= 0 && embers[sl] && live(embers[sl]) && embers[sl].exposed) return embers[sl];
    const f = ctx.ember;
    if (!live(f) || !f.exposed || !aim.point) return null;
    f.aimPoint(v1);
    const ax = aim.point.x - chimera.pos.x, az = aim.point.z - chimera.pos.z, bx = v1.x - chimera.pos.x, bz = v1.z - chimera.pos.z;
    const c = (ax * bx + az * bz) / ((Math.hypot(ax, az) * Math.hypot(bx, bz)) || 1);
    return c >= CM.pullCos ? f : null;
  }
  function whipTargets(): number {
    let n = 0;
    for (const e of embers) if (live(e) && e.exposed && inFront(e) && surf(chimera.pos, e) <= CM.whipReach) n++;
    return n;
  }

  // ---- tail whip
  function startWhip(free: boolean): boolean {
    const m = mv();
    if (!m || m.whipping || m.airborne) return false;
    // spin toward the side the target is on (the tail comes round that way first)
    const t = clawTarget() ?? aimedEmber();
    let sd = 1;
    if (t) { const lx = (t.pos.x - chimera.pos.x) * Math.cos(chimera.yaw) - (t.pos.z - chimera.pos.z) * Math.sin(chimera.yaw); sd = lx >= 0 ? -1 : 1; }
    const dur = m.whip(sd);
    if (dur <= 0) return false;
    whipPend = true; whipFree = free; whipT = 0;
    if (!free) whipCd = CM.whipCd;
    I.whips++; if (free) I.freeWhips++;
    d.teach('whip', `TAIL WHIP: ${d.key('grab')} strikes everything in reach in front. Aim at one further off: the same button throws the line`, 3.4);
    return true;
  }
  /** mid-spin: the fan passes the front: every Ember in reach in front is struck and shoved, Scuttlers swept */
  function whipLands(): void {
    whipPend = false;
    let hits = 0;
    for (const e of embers) {
      if (!live(e) || !e.exposed || !inFront(e)) continue;
      if (surf(chimera.pos, e, near) > CM.whipReach) continue;
      dir.set(e.pos.x - chimera.pos.x, 0, e.pos.z - chimera.pos.z).normalize();
      v2.copy(near).addScaledVector(dir, -2);
      const got = d.claw(v2, dir, CM.whipDamage, 6, 1.5, 4);
      if (got !== e) d.hit(e, CM.whipDamage, near, 'body', 'claw');
      const s = slot(e);
      shoveX[s] = (dir.x * CM.whipShove) / 0.3; shoveZ[s] = (dir.z * CM.whipShove) / 0.3; shoveT[s] = 0.3;
      e.stun?.(CM.whipStun);
      const lx = (near.x - e.pos.x) * Math.cos(e.yaw) - (near.z - e.pos.z) * Math.sin(e.yaw);
      e.flinch?.(lx >= 0 ? 1 : -1, 1);
      hits++;
    }
    const sw = ctx.swarm;
    if (sw && sw.alive > 0) sw.blast(chimera.pos, CM.whipSwarm);
    I.whipHits += hits;
    events.emit('chimera.whip', { at: chimera.pos, hits, free: whipFree });
    if (hits) events.emit('cam.hitstop', { frames: 4, at: chimera.pos });
  }

  // ---- grapple line
  function startLine(e: EmberLike | null, free: boolean, scAt?: THREE.Vector3): boolean {
    const m = mv();
    if (!m || line.stage !== '') return false;
    chimera.milMoves?.tailTip(line.from);
    line.e = e; line.sc = !e; line.free = free; line.t = 0; line.stage = 'throw';
    if (e) e.aimPoint(line.to); else line.to.copy(scAt!);
    line.dur = Math.max(0.12, line.from.distanceTo(line.to) / CM.lineSpeed);
    m.grapple('throw', line.to);
    if (!free) lineCd = CM.pullCd;
    I.pulls++;
    d.teach('line', 'GRAPPLE LINE: it wraps the target and reels it to your feet, stunned for your claws', 3.4);
    events.emit('chimera.pull', { at: line.from, to: line.to, stage: 'throw', scuttler: line.sc });
    return true;
  }
  /** the feet: in front of the head, as close as the Ember keeps to the beast */
  function feetGoal(out: THREE.Vector3): THREE.Vector3 {
    const r = (chimera.bodyR ?? 19) + 2.5;
    return out.set(chimera.pos.x + fwdX() * r, 0, chimera.pos.z + fwdZ() * r);
  }
  function lineEnd(stage: string): void {
    const m = mv();
    m?.grapple(null);
    if (stage) events.emit('chimera.pull', { at: chimera.pos, to: line.to, stage: stage as 'reel' | 'miss', scuttler: line.sc });
    line.stage = 'back'; line.t = 0; line.dur = 0.18;
  }
  function lineTick(dt: number): void {
    if (line.stage === '') return;
    line.t += dt;
    const e = line.e;
    if (line.stage !== 'back' && e && (!live(e) || !e.exposed)) { lineEnd('miss'); return; }
    if (line.stage === 'throw') {
      if (e) e.aimPoint(line.to);
      if (line.t >= line.dur) {
        line.stage = 'wrap'; line.t = 0;
        if (e) {
          e.stun?.(CM.pullStun + CM.reelMax); e.grapple?.(0.4);
          d.hit(e, CM.pullDamage, line.to, 'body', 'crusher');
          d.focusOn(e);
        } else {
          const sw = ctx.swarm;
          feetGoal(line.scTo);
          const n = sw?.reel?.(line.to, 7, line.scTo, 0.55) ?? 0;
          I.scuttlersPulled += n;
          if (!n) { lineEnd('miss'); return; }
        }
        events.emit('chimera.pull', { at: line.to, to: line.to, stage: 'wrap', scuttler: line.sc });
      }
    } else if (line.stage === 'wrap') {
      if (e) { e.aimPoint(line.to); e.grapple?.(0.4); }
      if (line.t >= CM.wrapS) {
        line.stage = 'reel'; line.t = 0;
        mv()?.grapple('hold', line.to);
      }
    } else if (line.stage === 'reel') {
      if (e) {
        feetGoal(v3);
        const dx = v3.x - e.pos.x, dz = v3.z - e.pos.z, dd = Math.hypot(dx, dz);
        const step = Math.min(dd, CM.reelSpeed * dt);
        // it turns side-on to the beast as it is dragged (its flank lands at the claws)
        const want = Math.atan2(fwdX(), fwdZ()) + Math.PI / 2;
        let dy = want - e.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
        const turn = THREE.MathUtils.clamp(dy, -1.6 * dt, 1.6 * dt);
        if (dd > 1e-3) {
          if (e.drag) e.drag((dx / dd) * step, (dz / dd) * step, turn);
          else e.tow?.((dx / dd) * step, (dz / dd) * step, turn);
        }
        e.grapple?.(0.4);
        // it stumbles as it is dragged
        if (Math.floor(line.t / 0.22) !== Math.floor((line.t - dt) / 0.22)) e.flinch?.(Math.floor(line.t / 0.22) % 2 ? 1 : -1, 0.8);
        e.aimPoint(line.to);
        chimera.headPos(head);
        if (dd < 1.5 || surf(head, e) <= CM.clawReach * 0.6 || line.t >= CM.reelMax) {
          e.stun?.(CM.pullStun);
          win[slot(e)] = CM.pullStun;
          I.pullsLanded++;
          d.teach('claws', `PULLED IN: mash ${d.key('grab')} to claw it. Hold ${d.key('grab')} to pin it`, 3);
          lineEnd('reel');
          return;
        }
      } else {
        // Scuttlers: the line follows the pack in
        const u = Math.min(1, line.t / 0.55);
        line.to.lerpVectors(line.to, line.scTo, Math.min(1, dt / Math.max(0.05, 0.55 - line.t + dt)));
        line.to.y = ctx.level.groundY(line.to.x, line.to.z) + 1 + 14 * u * (1 - u);
        if (u >= 1) { lineEnd('reel'); return; }
      }
    } else if (line.stage === 'back' && line.t >= line.dur) {
      line.stage = ''; line.e = null;
    }
  }
  /** the line's points: from the fan rim to the target (sagging a little while it flies), coiled round its body */
  function lineDraw(): void {
    if (line.stage === '') { fx.line(null); return; }
    const m = mv();
    m?.tailTip(tip);
    let n = 0;
    const e = line.e;
    const end = v1.copy(line.to);
    let reach = 1, coil = 0, k = 1;
    if (line.stage === 'throw') reach = Math.min(1, line.t / line.dur);
    else if (line.stage === 'wrap') coil = Math.min(1, line.t / CM.wrapS);
    else if (line.stage === 'reel') coil = 1;
    else if (line.stage === 'back') { reach = 1 - Math.min(1, line.t / line.dur); k = 1 - Math.min(1, line.t / line.dur); }
    const segs = 14;
    for (let i = 0; i <= segs; i++) {
      const u = (i / segs) * reach;
      const sag = (line.stage === 'throw' ? 2.5 : 0.8) * Math.sin(Math.PI * u) * (1 - coil * 0.6);
      pts[n++].set(tip.x + (end.x - tip.x) * u, tip.y + (end.y - tip.y) * u - sag, tip.z + (end.z - tip.z) * u);
    }
    if (coil > 0 && e) {
      // two turns round its body, in planes across its long axis, spread along it (a coil from the near side)
      const fx0 = Math.sin(e.yaw), fz0 = Math.cos(e.yaw), rx = fz0, rz = -fx0;
      const turns = 2.2 * coil, steps = Math.round(40 * coil);
      const a0 = Math.atan2((tip.x - end.x) * rx + (tip.z - end.z) * rz, tip.y - end.y);
      for (let j = 1; j <= steps && n < pts.length; j++) {
        const f = j / steps, a = a0 + f * turns * Math.PI * 2, along = (f - 0.5) * 7;
        const R = 7.6, cy = Math.cos(a) * R, cs = Math.sin(a) * R;
        pts[n++].set(end.x + rx * cs + fx0 * along, end.y + cy - 0.5, end.z + rz * cs + fz0 * along);
      }
    }
    fx.line(pts.slice(0, n), k);
  }

  // ---- claws
  function swipe(e: EmberLike): void {
    const m = mv();
    if (!m) return;
    if (clock - lastSwipe > CM.comboReset) combo = 0;
    combo++; lastSwipe = clock;
    const fin = combo % CM.finisherEvery === 0;
    if (fin) { const tHit = m.finisher(); swipes.push({ t: tHit, e, side: 2, fin: true, combo }); }
    else { side = 1 - side; m.claw(side); swipes.push({ t: m.clawHitT, e, side, fin: false, combo }); }
    I.claws++; I.combo = combo; I.comboMax = Math.max(I.comboMax, combo);
    if (combo === 1) d.teach('clawmash', `CLAWS: keep pressing ${d.key('grab')}, every fifth swipe is a finisher`, 3);
  }
  function swipeLands(s: { e: EmberLike; side: number; fin: boolean; combo: number }): void {
    const e = s.e, m = mv();
    if (!live(e) || !e.exposed) { events.emit('chimera.claw', { at: chimera.pos, side: s.side === 0 ? 1 : -1, combo: s.combo, finisher: s.fin, hit: false }); return; }
    if (m && s.side < 2) m.clawPoint(s.side, v2); else chimera.headPos(v2);
    surf(v2, e, near);
    dir.set(near.x - v2.x, 0, near.z - v2.z); if (dir.lengthSq() < 1e-4) dir.set(fwdX(), 0, fwdZ()); dir.normalize();
    v3.copy(near).addScaledVector(dir, -2.5);
    const dmg = s.fin ? CM.finisherDamage : CM.clawDamage + CM.clawRamp * Math.min(8, s.combo - 1);
    const got = d.claw(v3, dir, dmg, CM.clawReach + 6, s.fin ? 1.7 : 0.9 + 0.05 * Math.min(8, s.combo), s.fin ? CM.finisherStop : CM.clawStop);
    const hit = got === e;
    if (!hit) d.hit(e, dmg, near, 'body', 'claw');
    const lx = (near.x - e.pos.x) * Math.cos(e.yaw) - (near.z - e.pos.z) * Math.sin(e.yaw);
    e.flinch?.(lx >= 0 ? 1 : -1, s.fin ? 1 : 0.5);
    if (s.fin) {
      e.stun?.(CM.finisherStun); win[slot(e)] = Math.max(win[slot(e)], CM.finisherStun);
      // a short shove (1.5 m): it reels, but stays in claw reach so the mash goes on
      const sl = slot(e); shoveX[sl] = dir.x * 6; shoveZ[sl] = dir.z * 6; shoveT[sl] = 0.25;
      I.finishers++;
    } else {
      // each swipe hooks it in a little (up to 0.8 m) when it has drifted to the edge of claw reach
      chimera.headPos(head);
      const sd = surf(head, e);
      if (sd > 3) { const k = Math.min(0.8, sd - 3); if (e.drag) e.drag(-dir.x * k, -dir.z * k, 0); else e.tow?.(-dir.x * k, -dir.z * k, 0); }
    }
    I.clawHits++;
    events.emit('chimera.claw', { at: near, side: s.side === 0 ? 1 : s.side === 1 ? -1 : 0, combo: s.combo, finisher: s.fin, hit: true });
  }

  // ---- pounce
  function pounce(): void {
    const m = mv();
    if (!m || pounceCd > 0 || m.airborne || m.whipping || line.stage === 'throw' || chimera.charging) { events.emit('ui', { kind: 'buzz' }); return; }
    // toward the stick if it is pushed (camera relative), else straight ahead
    let x = fwdX(), z = fwdZ();
    const mx = controls.moveX, my = controls.moveY;
    if (Math.hypot(mx, my) > 0.3) {
      const cy = Math.cos(aim.yaw), sy = Math.sin(aim.yaw);
      const wx = sy * my - cy * mx, wz = cy * my + sy * mx, l = Math.hypot(wx, wz) || 1;
      x = wx / l; z = wz / l;
    }
    v1.set(chimera.pos.x + x * CM.pounceDist, 0, chimera.pos.z + z * CM.pounceDist);
    ctx.level.clampToArena(v1);
    if (!m.leap('pounce', v1, CM.pounceTime, 3.6)) { events.emit('ui', { kind: 'buzz' }); return; }
    pounceCd = CM.pounceCd; I.pounces++;
    events.emit('chimera.pounce', { at: chimera.pos, stage: 'leap' });
  }
  function landed(kind: string, at: THREE.Vector3): void {
    if (kind !== 'pounce') return;
    chimera.headPos(head);
    let hits = 0;
    for (const e of embers) {
      if (!live(e) || !e.exposed || surf(head, e, near) > CM.pounceReach) continue;
      dir.set(near.x - head.x, 0, near.z - head.z).normalize();
      v2.copy(near).addScaledVector(dir, -2);
      const got = d.claw(v2, dir, CM.pounceDamage, 8, 1.4, 4);
      if (got !== e) d.hit(e, CM.pounceDamage, near, 'body', 'claw');
      e.flinch?.(1, 1);
      hits++;
    }
    I.pounceHits += hits;
    const sw = ctx.swarm;
    if (sw && sw.alive > 0) sw.blast(at, 12);
    events.emit('chimera.pounce', { at, stage: 'land' });
  }

  function press(): void {
    const c = clawTarget();
    if (c) { swipe(c); return; }
    const m = mv();
    if (!m || m.whipping || m.airborne) return;
    const a = aimedEmber();
    const aD = a ? surf(chimera.pos, a) : -1;
    if (a && aD > CM.whipReach && aD <= CM.pullReach) {
      if (lineCd <= 0 && startLine(a, false)) return;
      if (whipTargets() === 0) { events.emit('ui', { kind: 'buzz' }); d.say(`Line rewinding: ${Math.ceil(lineCd)} s`, 0.9); return; }
    }
    if (!a && lineCd <= 0 && aim.point && ctx.swarm && ctx.swarm.alive > 0) {
      const dd = Math.hypot(aim.point.x - chimera.pos.x, aim.point.z - chimera.pos.z);
      if (dd > CM.whipReach && dd <= CM.pullReach && ctx.swarm.nearest(aim.point, 8, v1) && startLine(null, false, v1)) return;
    }
    if (whipCd > 0) return;
    startWhip(false);
  }

  return {
    get busy() { return line.stage === 'throw' || line.stage === 'wrap' || line.stage === 'reel'; },
    tick(dt) {
      const m = mv();
      if (m && m.onLand !== landed) m.onLand = landed;
      if (controls.hit('grab')) { press(); pinDone = false; }
      // the paw pin: melee held on a pinnable Ember in claw reach
      if (controls.down('grab') && !pinDone && controls.held('grab') + dt >= CM.pinHold) {
        const e = clawTarget();
        if (e) {
          const ok = (e.staggered ?? 0) > 0 || (e.toppled ?? 0) > 0 || win[slot(e)] > 0 || e === d.countered();
          pinDone = true;
          if (ok && !(m?.airborne)) { I.pins++; d.pin(e, e === d.countered()); return; }
          d.say('Pin needs it reeling: pull it in, stagger it or brace its hit', 1.2);
        }
      }
      if (controls.hit('dash') || controls.hit('hop')) pounce();
    },
    fxTick(dt) {
      clock += dt;
      whipCd = Math.max(0, whipCd - dt); lineCd = Math.max(0, lineCd - dt); pounceCd = Math.max(0, pounceCd - dt);
      for (let i = 0; i < 3; i++) {
        win[i] = Math.max(0, win[i] - dt);
        if (shoveT[i] > 0) {
          const e = embers[i];
          if (e && live(e) && e.exposed) { if (e.drag) e.drag(shoveX[i] * dt, shoveZ[i] * dt, 0); else e.tow?.(shoveX[i] * dt, shoveZ[i] * dt, 0); }
          shoveT[i] = Math.max(0, shoveT[i] - dt);
        }
      }
      const m = mv();
      // the whip: the hits land as the fan passes the front (mid-spin), the trail follows the fan rim
      if (whipPend) {
        whipT += dt;
        const u = m ? m.whipU : -1;
        if (u >= 0.5 || whipT > 0.5) whipLands();
      }
      if (m && m.whipping) {
        // the ribbon spans from the fan rim out to the whip's reach (the crack wave that strikes), dipping to body height
        m.tailTip(tip);
        dir.set(tip.x - chimera.pos.x, 0, tip.z - chimera.pos.z);
        const r = dir.length() || 1;
        v2.copy(chimera.pos).addScaledVector(dir, (CM.whipReach + CM.bodyR * 0.5) / r);
        v2.y = Math.min(tip.y, ctx.level.groundY(v2.x, v2.z) + 9);
        fx.trail(tip, v2);
      } else if (pullAfter && !whipPend) {
        const e = pullAfter; pullAfter = null;
        if (live(e) && e.exposed && surf(chimera.pos, e) > CM.whipReach) startLine(e, true);
      }
      for (let i = swipes.length - 1; i >= 0; i--) {
        swipes[i].t -= dt;
        if (swipes[i].t <= 0) { const s = swipes[i]; swipes.splice(i, 1); swipeLands(s); }
      }
      if (clock - lastSwipe > CM.comboReset) { combo = 0; I.combo = 0; }
      lineTick(dt);
      lineDraw();
      fx.update(dt);
      // HUD and tests
      const c = clawTarget(), a = aimedEmber();
      I.lineD = a ? Math.max(0, surf(chimera.pos, a)) : -1;
      I.mode = c ? 'claw' : a && I.lineD > CM.whipReach && I.lineD <= CM.pullReach && lineCd <= 0 ? 'line' : 'whip';
      I.whipCd = whipCd; I.lineCd = lineCd; I.pounceCd = pounceCd; I.line = line.stage;
      I.clawWin = win[slot(ctx.ember)];
    },
    counter(e) {
      // a perfect brace: a free whip now, then the line on the attacker if it is beyond whip reach
      if (!startWhip(true)) whipLands();
      pullAfter = e && live(e) ? e : null;
    },
    reset() {
      whipCd = 0; lineCd = 0; pounceCd = 0; whipPend = false; pullAfter = null; combo = 0; swipes.length = 0;
      for (let i = 0; i < 3; i++) { win[i] = 0; shoveT[i] = 0; }
      if (line.stage !== '') mv()?.grapple(null);
      line.stage = ''; line.e = null; fx.reset();
      I.combo = 0; I.line = ''; I.mode = '';
    },
  };
}
