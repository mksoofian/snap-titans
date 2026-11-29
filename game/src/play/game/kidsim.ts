/**
 * Round 4 (tests only, never imported by the game): a scripted FIRST-TIME player for timing the ladder (TEAM UP, GRAND
 * TITAN) the way a child plays, not the way the bot plays. Load it in a page and install it:
 *   const m = await import('/src/play/game/kidsim.ts'); m.installKidSim(__play.ctx, { seed: 1 });
 * It writes inputs once per game tick through `globalThis.__tickHook` (game/index.ts update), like the bot:
 *   - drives straight at the monster with the stick (no path finding; when stuck it steers sideways for a while)
 *   - aims sloppily: the sight wanders 5 m (sd) round the monster, re-picked every 0.5 s, and 25 % of the time it is
 *     looking somewhere else entirely; fires in bursts (1-3 s on, 0.5-2 s off) only when the monster is up and near
 *   - POWER now and then (every 5-9 s), never switches robot, dodges only half of the ground bulges
 *   - round 5 (R19): STANDS UP when the monster is up within 55 m, walks in close and MASHES PUNCH (a tap every
 *     0.12-0.35 s in the fire bursts), DASHES from the bulges it dodges; `robot: false` keeps the old vehicle-only kid
 *   - presses ENTER 2.5 s after TEAM UP (or GRAND TITAN) appears; never skips a cutscene; Try again after 3 s
 */
import * as THREE from 'three';
import type { PlayCtx } from '../types';
import { INFO } from './info';
import { CF_INFO } from './chimerafight';

export interface KidSimOpts { seed?: number; titan?: boolean; aimSd?: number; reaction?: number; /** round 5: stands up and punches (default true) */ robot?: boolean }

export function installKidSim(ctx: PlayCtx, opts: KidSimOpts = {}): { stop(): void; log: string[] } {
  let s = (opts.seed ?? 1) >>> 0;
  const rnd = (): number => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = (): number => { const u = Math.max(1e-6, rnd()), v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const sd = opts.aimSd ?? 5, react = opts.reaction ?? 2.5, wantTitan = opts.titan !== false;
  const off = new THREE.Vector3(), aimP = new THREE.Vector3(), last = new THREE.Vector3(), me = new THREE.Vector3();
  let aimT = 0, away = false, fireOn = false, fireT = 0, powT = 6, stuckT = 0, sideT = 0, side = 1, upT = 0, startT = 0, loseT = 0;
  let tellSeen = false, dodge = false, formT = 0, mashT = 0, dashT = 0;
  let tMashT = 0, tWpnN = 0, tFlyT = -1; // R21 (Grand Titan)
  const wantRobot = opts.robot !== false;
  const log: string[] = [];
  const hook = (dt: number): void => {
    const g = ctx.game, ph = g.phase, input = ctx.input, c = ctx.controls;
    const keys: Record<string, boolean> = {};
    if (INFO.cut.on || !c) { input.setVirtual(keys); return; }
    if (ph === 'start') { startT += dt; if (startT > 1) { startT = 0; input.tap('enter'); } input.setVirtual(keys); return; }
    if (ph === 'lose') { loseT += dt; if (loseT > 3) { loseT = 0; input.tap('enter'); } input.setVirtual(keys); return; }
    const chim = ph === 'chimera' || ph === 'strike';
    const titanOn = INFO.titan.on;
    if (titanOn) { const tt = (globalThis as unknown as { __titan?: { titan?: { root: THREE.Object3D } } }).__titan; me.copy(tt?.titan?.root.position ?? ctx.chimera.pos); }
    else if (chim) me.copy(ctx.chimera.pos);
    else me.copy(ctx.machines.units[g.active].root.position);
    // the ladder: press the team-up button a while after it shows
    const offered = (ph === 'fight' && g.link >= 1 && !INFO.noChimera) || (wantTitan && chim && !titanOn && INFO.titan.present && INFO.titan.meter >= 1);
    if (offered) { upT += dt; if (upT > react) { upT = -3; input.tap('enter'); log.push(`${g.time.toFixed(1)} press ENTER (${ph})`); } } else upT = 0;
    const e = ctx.ember;
    const live = e.spawned !== false && e.state !== 'dead';
    let tx = me.x, tz = me.z;
    if (live) { tx = e.exposed ? e.pos.x : e.target.x; tz = e.exposed ? e.pos.z : e.target.z; }
    const dx = tx - me.x, dz = tz - me.z, d = Math.hypot(dx, dz);
    // a ground bulge under me: dodge half of them (decided once per bulge)
    if (live && e.state === 'tell') { if (!tellSeen) { tellSeen = true; dodge = rnd() < 0.5; } } else tellSeen = false;
    const bulgeNear = live && e.state === 'tell' && Math.hypot(e.target.x - me.x, e.target.z - me.z) < 26;
    // round 5 (R19): the robots: STAND UP when the monster is up and near (once it has seen the card), then walk in
    // close and MASH PUNCH in bursts, POWER now and then, DASH away from half the bulges (the same half it dodges)
    const F = INFO.forms[g.active], standing = !chim && !!F?.stand;
    formT -= dt;
    if (wantRobot && !chim && !standing && live && e.exposed && d < 55 && formT <= 0 && g.time > 8) { formT = 3; input.tap('v'); log.push(`${g.time.toFixed(1)} STAND UP`); }
    const want = titanOn ? 24 : chim ? 26 : standing ? 13 : 38;
    let mx = 0, mz = 0;
    if (bulgeNear && dodge && d > 1) { mx = -dx / d; mz = -dz / d; }
    else if (d > want) { mx = dx / d; mz = dz / d; }
    else if (d > 1) { mx = (-dz / d) * 0.35 * side; mz = (dx / d) * 0.35 * side; }
    // stuck against something: steer sideways for a bit
    const moved = Math.hypot(me.x - last.x, me.z - last.z);
    last.copy(me);
    if ((mx || mz) && moved < 0.02 && !chim) stuckT += dt; else stuckT = Math.max(0, stuckT - dt);
    if (stuckT > 1.2 && sideT <= 0) { sideT = 1.4; side = rnd() < 0.5 ? -1 : 1; stuckT = 0; }
    if (sideT > 0) { sideT -= dt; const sx = -mz * side, sz = mx * side; mx = sx * 0.9 + mx * 0.1; mz = sz * 0.9 + mz * 0.1; }
    c.moveWorld(mx, mz);
    // sloppy aim
    aimT -= dt;
    if (aimT <= 0) { aimT = 0.5; away = rnd() < 0.25; off.set(gauss() * sd, gauss() * sd * 0.6, gauss() * sd); if (away) off.set((rnd() - 0.5) * 70, rnd() * 10, (rnd() - 0.5) * 70); }
    if (live && e.exposed) e.aimPoint(aimP); else aimP.set(tx, ctx.level.groundY(tx, tz) + 2, tz);
    aimP.add(off);
    c.lookAt(aimP);
    // fire in bursts while it is up and near
    fireT -= dt;
    if (fireT <= 0) { fireOn = !fireOn; fireT = fireOn ? 1 + rnd() * 2 : 0.5 + rnd() * 1.5; }
    keys.j = fireOn && live && e.exposed && d < 110;
    if (standing) {
      // mashing: a tap every 0.12-0.35 s while the burst is on and it is close (no holding)
      keys.j = false;
      mashT -= dt;
      if (fireOn && live && e.exposed && d < 26 && mashT <= 0) { mashT = 0.12 + rnd() * 0.23; input.tap('j'); }
      if (bulgeNear && dodge && dashT <= 0) { dashT = 2; input.tap('f'); } // round 5 integrator: DASH is F / X
      dashT -= dt;
    }
    // round 5 (R20): as CHIMERA the button is WHIP (held in bursts), GRAB when it says so (a press, after a reaction
    // time), and CLAW! while it is held: a child mashes a press every 0.15-0.4 s
    if (chim && !titanOn) {
      const C = CF_INFO;
      if (C.main === 'claw') { keys.j = false; mashT -= dt; if (mashT <= 0) { mashT = 0.15 + rnd() * 0.25; input.tap('j'); } }
      else if (C.main === 'grab') { keys.j = false; mashT -= dt; if (mashT <= 0) { mashT = 0.4 + rnd() * 0.8; if (rnd() < 0.6) input.tap('j'); } }
      else if (C.main === 'busy') keys.j = false;
      else keys.j = fireOn && live && e.exposed && d < 45;
    }
    // R21: as the Grand Titan a child mashes PUNCH in bursts up close (the KICK is the 'k' tap below), presses WEAPON at
    // 15 s and 40 s of titan time and tries one flight at 25 s (holds JUMP 2.5 s, then KICK = the dive kick)
    if (titanOn) {
      const T = INFO.titan, ft = T.fightT;
      keys.j = false;
      tMashT -= dt;
      if (fireOn && live && e.exposed && d < 45 && tMashT <= 0) { tMashT = 0.18 + rnd() * 0.25; input.tap('j'); }
      if ((ft > 15 && tWpnN === 0) || (ft > 40 && tWpnN === 1)) { tWpnN++; input.tap('e'); log.push(`${g.time.toFixed(1)} WEAPON`); }
      if (ft > 25 && tFlyT < 0 && T.grounded) { tFlyT = 0; log.push(`${g.time.toFixed(1)} FLY`); }
      if (tFlyT >= 0 && tFlyT < 4) { tFlyT += dt; if (tFlyT < 2.5) keys.space = true; if (tFlyT > 3 && tFlyT - dt <= 3) input.tap('j'); if (tFlyT >= 4) tFlyT = 9; }
    }
    powT -= dt;
    if (powT <= 0 && live && e.exposed && d < (standing ? 26 : 60)) { powT = 5 + rnd() * 4; input.tap('k'); }
    input.setVirtual(keys);
  };
  (globalThis as unknown as { __tickHook?: (dt: number) => void }).__tickHook = hook;
  return { stop() { (globalThis as unknown as { __tickHook?: unknown }).__tickHook = undefined; ctx.input.setVirtual({}); }, log };
}
