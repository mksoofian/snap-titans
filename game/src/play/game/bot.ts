/**
 * The scripted player (__play.bot(true)): wins the level from a cold start with the same inputs a player has. Runs at
 * the start of each game tick and writes ctx.input virtual keys / taps, a world-space move (ctx.controls.moveWorld:
 * turned into the camera-relative move like a stick) and the sight (aimAt: ctx.controls.lookAt with lead), so it
 * drives the same action state and aims through the same aim state as a player (R6, R11). Deterministic.
 */
import * as THREE from 'three';
import { STEP, type GameLike, type PlayCtx } from '../types';
import { RULES } from './rules';
import { INFO } from './info';
import { CF_INFO } from './chimerafight';
import { TEEN } from '../cast';
import { buildGrid, findPath } from './nav';
import { RF_HUD } from './robotfight';
import { MT_INFO } from './miltitan';
import { milTitanBot } from '../miltitan/bot';

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), goal = new THREE.Vector3(), lead = new THREE.Vector3(), lastEmber = new THREE.Vector3(), emberVel = new THREE.Vector3();
let emberHas = false;
let botCtx: PlayCtx | null = null;
const keys: Record<string, boolean> = {};
const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

let path: number[] = [], pathT = 0, pathGoalX = 1e9, pathGoalZ = 1e9, gridT = -1;
/** route the bot round the level's solids: replan every second (or when the goal moves); returns the next waypoint */
function routed(ctx: PlayCtx, pos: THREE.Vector3, to: THREE.Vector3, dt: number): THREE.Vector3 {
  pathT -= dt;
  if (pathT <= 0 || Math.hypot(to.x - pathGoalX, to.z - pathGoalZ) > 8) {
    if (gridT !== ctx.level.trenchDone) { buildGrid(ctx.level, 3.6, () => false); gridT = ctx.level.trenchDone; }
    path = findPath(pos.x, pos.z, to.x, to.z); pathT = 1; pathGoalX = to.x; pathGoalZ = to.z;
  }
  while (path.length > 2 && Math.hypot(path[0] - pos.x, path[1] - pos.z) < 5) path.splice(0, 2);
  return wp.set(path[0] ?? to.x, 0, path[1] ?? to.z);
}
const wp = new THREE.Vector3();
function clear(): void { for (const k in keys) keys[k] = false; }
/** move toward a world point (camera-relative stick via controls.moveWorld); returns the distance. Inside stopAt the
 *  bot only nudges toward it (the machine turns to face it and creeps) */
function steer(pos: THREE.Vector3, _yaw: number, to: THREE.Vector3, stopAt: number): number {
  const dx = to.x - pos.x, dz = to.z - pos.z, d = Math.hypot(dx, dz);
  if (d < 1e-3 || !botCtx?.controls) return d;
  const m = d > stopAt ? 1 : d > 1 ? 0.12 : 0;
  botCtx.controls.moveWorld((dx / d) * m, (dz / d) * m);
  return d;
}
/** R11: point the sight at a target with lead for a projectile speed (the target's velocity is estimated per tick) */
export function aimAt(ctx: PlayCtx, target: THREE.Vector3, speed: number, from: THREE.Vector3): void {
  const t = speed > 0 ? from.distanceTo(target) / speed : 0;
  lead.copy(target).addScaledVector(emberVel, t);
  ctx.controls?.lookAt(lead);
}
/** horde owner (R15): the bot's target: an open-core / toppled Ember near it, else the nearest surfaced, else the
 *  nearest live one. It moves the focus there with the target-cycle input (Tab), as a player would. */
function pickTarget(ctx: PlayCtx, from: THREE.Vector3): void {
  const H = ctx.horde;
  if (!H) return;
  let best = -1, bd = Infinity;
  H.list.forEach((e, i) => {
    if (e.spawned === false || e.state === 'dead') return;
    let d = Math.hypot(e.pos.x - from.x, e.pos.z - from.z);
    if (!e.exposed) d += 300; else if (e.coreOpen > 0 || (e.toppled ?? 0) > 0) d -= 80;
    if (d < bd) { bd = d; best = i; }
  });
  if (best < 0) return;
  for (let k = 0; k < 3 && H.focus !== H.list[best]; k++) H.cycle(1, from);
}
let lastFocus: unknown = null;
/** R20 (cast=mil) bot: the claw mash slot (presses every 0.13 s), the paw pin hold and when it last pinned */
let mashI = -1, pinHold = false, pinT = -99;
/** R13: the bot's last form press (s of sim time) so it never spams the change */
let formTapT = -9;
/** R13: stand up for an opening (core open, staggered, toppled, held by the hook) near it, walk in, rake it, fire the
 *  sniper tail on the way; back to the vehicle when it burrows, moves away or winds up a slam close by. Returns true
 *  while the standing form drives the bot this tick. */
let dashTapT = -9;
/** round 5 (R19, TEEN): the robots fight hand to hand. Stand up whenever a monster is up within 80 m and stay standing;
 *  walk to its flank and hold PUNCH (the combo chains while held), POWER as soon as it refills, DASH out of a slam /
 *  sweep wind-up or a bulge close by, the blaster (Shift) only from far away (Aspidochelone: GUARD on a wind-up). */
function robotBot(ctx: PlayCtx, game: GameLike, u: { root: THREE.Object3D; yaw: number; muzzle(o: THREE.Vector3): THREE.Vector3 }): boolean {
  const ember = ctx.ember, m = ctx.machines, F = INFO.forms[game.active];
  if (!m.formK || !F) return false;
  const p = u.root.position, t = game.time;
  const d = Math.hypot(ember.pos.x - p.x, ember.pos.z - p.z);
  const up = ember.exposed && ember.state !== 'dead';
  if (up && !F.stand && d < 80 && t - formTapT > 2 && F.melee < 0) { ctx.input.tap('v'); formTapT = t; }
  if (!F.stand && m.formK(game.active) <= 0) return false;
  if (m.formK(game.active) < 1) return true;
  const R = RF_HUD;
  const wu = ember.windup ?? '', left = ember.windLeft ?? 9;
  const danger = up && (((wu === 'slam' || wu === 'sweep') && left < 0.6 && d < 30) || (ember.state === 'tell' && Math.hypot(ember.target.x - p.x, ember.target.z - p.z) < 22));
  const fx = Math.sin(ember.yaw), fz = Math.cos(ember.yaw);
  const along = Math.max(-10, Math.min(10, (p.x - ember.pos.x) * fx + (p.z - ember.pos.z) * fz));
  const side = ((p.x - ember.pos.x) * fz - (p.z - ember.pos.z) * fx) >= 0 ? 1 : -1;
  goal.set(ember.pos.x + fx * along + fz * side * 13, 0, ember.pos.z + fz * along - fx * side * 13);
  ember.aimPoint(v1); u.muzzle(v2); aimAt(ctx, v1, 900, v2);
  if (danger) {
    const ox = ember.state === 'tell' ? ember.target.x : ember.pos.x, oz = ember.state === 'tell' ? ember.target.z : ember.pos.z;
    goal.set(p.x + (p.x - ox), 0, p.z + (p.z - oz));
    steer(p, u.yaw, goal, 0);
    if (R.third === 'GUARD' && ember.state !== 'tell' && d < 24) keys.shift = true;
    else if (R.dashFill >= 1 && t - dashTapT > 0.6) { ctx.input.tap('f'); dashTapT = t; } // round 5 integrator: DASH is F / X
    return true;
  }
  steer(p, u.yaw, goal, 3);
  if (d < 24) {
    keys.j = true;
    if (R.powerFill >= 1 && F.melee < 0) ctx.input.tap('k');
  } else if (d > 40 && R.third === 'BLAST') keys.shift = !!ctx.aim && ctx.aim.hit !== 'ground' && ctx.aim.hit !== 'nothing';
  return true;
}
function standingBot(ctx: PlayCtx, game: GameLike, u: { root: THREE.Object3D; yaw: number; muzzle(o: THREE.Vector3): THREE.Vector3 }, _dt: number): boolean {
  if (TEEN) return robotBot(ctx, game, u);
  return milBrawlBot(ctx, game, u);
}
/** R22 / R23 (cast=mil): the bot brawls in standing form some of the time: it stands up for an opening (core open,
 *  staggered, toppled, hooked) and, every other 30 s of game time, whenever a Ridgeback is up within 55 m. Standing: walk
 *  to its flank and mash the LIGHT chain in reach (a press every 0.12 s), the HEAVY after every second chain, the
 *  SIGNATURE on its refill, DASH in from 18-40 m then the dash attack, BLOCK (or dash out) a slam / sweep wind-up close
 *  by; out of reach the main button is the gun. Back to the vehicle when it burrows or moves past 75 m. */
let brawlTapT = -9, brawlChains = 0, brawlLastStep = 0;
function milBrawlBot(ctx: PlayCtx, game: GameLike, u: { root: THREE.Object3D; yaw: number; muzzle(o: THREE.Vector3): THREE.Vector3 }): boolean {
  const ember = ctx.ember, m = ctx.machines, F = INFO.forms[game.active], B = INFO.brawl;
  if (!m.formK || !F) return false;
  const p = u.root.position, t = game.time;
  const d = Math.hypot(ember.pos.x - p.x, ember.pos.z - p.z);
  const open = ember.coreOpen > 0 || (ember.staggered ?? 0) > 0 || (ember.toppled ?? 0) > 0 || (INFO.tow.on && INFO.tow.tension > 0.22);
  const window = Math.floor(t / 30) % 2 === 0;
  const up = ember.exposed && ember.state !== 'dead';
  const want = up && (F.stand ? d < 75 : (open || window) && d < 55);
  if (want !== F.stand && t - formTapT > 2 && F.melee < 0 && !B.move) { ctx.input.tap('v'); formTapT = t; }
  if (!F.stand && m.formK(game.active) <= 0) return false;
  if (m.formK(game.active) < 1) return true;
  const wu = ember.windup ?? '', left = ember.windLeft ?? 9;
  const danger = up && (wu === 'slam' || wu === 'sweep') && left < 0.55 && d < 34;
  // its flank, close
  const fx = Math.sin(ember.yaw), fz = Math.cos(ember.yaw);
  const along = Math.max(-10, Math.min(10, (p.x - ember.pos.x) * fx + (p.z - ember.pos.z) * fz));
  const side = ((p.x - ember.pos.x) * fz - (p.z - ember.pos.z) * fx) >= 0 ? 1 : -1;
  goal.set(ember.pos.x + fx * along + fz * side * 10.5, 0, ember.pos.z + fz * along - fx * side * 10.5);
  ember.aimPoint(v1); u.muzzle(v2); aimAt(ctx, v1, 900, v2);
  if (danger) {
    // block it (alternating with a dash out, so both get used)
    if (Math.floor(t / 7) % 2 === 0 || INFO.mob.dashCd > 0) keys.shift = true;
    else { goal.set(p.x + (p.x - ember.pos.x), 0, p.z + (p.z - ember.pos.z)); steer(p, u.yaw, goal, 0); if (t - dashTapT > 0.6) { ctx.input.tap('x'); dashTapT = t; } }
    return true;
  }
  const gd = steer(p, u.yaw, goal, 2.5);
  void gd;
  if (B.mode === 'fists') {
    if (B.step === 3 && brawlLastStep !== 3) brawlChains++;
    brawlLastStep = B.step;
    if (B.sigCd <= 0 && !B.move && brawlChains >= 1) { ctx.input.tap('f'); brawlChains = 0; }
    else if (B.kind === 'light' && B.step === 3 && brawlChains % 2 === 1) ctx.input.tap('k'); // HEAVY off the third hit
    else if (t - brawlTapT >= 0.12) { brawlTapT = t; ctx.input.tap('j'); }
  } else {
    if (d > 18 && d < 30 && INFO.mob.dashCd <= 0 && t - dashTapT > 1.5) { ctx.input.tap('x'); dashTapT = t; }
    else if (INFO.mob.dashCd > 0.5 && t - dashTapT < 0.4) ctx.input.tap('j'); // the dash attack if it got in reach
    keys.j = d >= 26 && !!ctx.aim && ctx.aim.hit !== 'ground' && ctx.aim.hit !== 'nothing';
  }
  return true;
}
/** R17 (TEEN): CHIMERA has FIRE, POWER (charge and smash) and GUARD: walk at the focus, fire at it, charge it from
 *  12-40 m, guard when a slam or tail whip winds up close */
let mashT = -9;
function kidChimeraBot(ctx: PlayCtx, head: THREE.Vector3): void {
  const { chimera, input } = ctx, ember = ctx.ember, K = INFO;
  const live = ember.spawned !== false && ember.state !== 'dead';
  for (const e of ctx.embers ?? [ember]) {
    if (e.spawned === false || e.state === 'dead') continue;
    const wu = e.windup ?? '';
    if ((wu === 'slam' || wu === 'sweep') && Math.hypot(e.pos.x - chimera.pos.x, e.pos.z - chimera.pos.z) < 48 && K.kidGuardCd <= 0 && K.kidGuardOn <= 0) input.tap('shift');
  }
  // round 5 (R20): WHIP up close, GRAB when the button says so, mash CLAW! while it is held (about 7 presses a second),
  // POUNCE from mid range, DASH to close a long gap, BLAST (hold E) while it is far and the grab is refilling
  const C = CF_INFO, t = ctx.game.time;
  if (C.main === 'claw') { if (t - mashT >= 0.14) { mashT = t; input.tap('j'); } ember.aimPoint(v2); ctx.controls?.lookAt(v2); return; }
  if (C.main === 'busy') { ember.aimPoint(v2); ctx.controls?.lookAt(v2); return; }
  if (live && ember.exposed) {
    const d = Math.hypot(ember.pos.x - chimera.pos.x, ember.pos.z - chimera.pos.z);
    goal.set(ember.pos.x, 0, ember.pos.z);
    steer(chimera.pos, chimera.yaw, goal, 24);
    ember.aimPoint(v2); aimAt(ctx, v2, 520, head);
    const onIt = ctx.aim ? ctx.aim.hit !== 'ground' && ctx.aim.hit !== 'nothing' : true;
    if (C.main === 'grab' && onIt) input.tap('j');
    else if (d > 24 && d < 62 && C.powerFill >= 1 && (C.grabFill < 1 || d < 40)) input.tap('k');
    else if (d < 40) { if (t - mashT >= 0.3) { mashT = t; input.tap('j'); } }
    else if (d > 85 && C.dashFill >= 1) input.tap('f');
    keys.e = d >= 40 && onIt && C.grabFill < 1;
  } else {
    goal.set(0, 0, 0);
    steer(chimera.pos, chimera.yaw, goal, 30);
  }
}
/** R21 (TEEN): the GRAND TITAN fights hand to hand: run at the focus (DASH to close a gap), mash PUNCH up close (the
 *  weapon's combo), the KICK every few seconds, POWER when it is ready, GUARD the wind-ups close by, the FINISHER as soon
 *  as it is offered; the WEAPON changes 4 s in and then every 4 s of titan time (all five in turn: the blaster fires from range);
 *  7 s in and then every 30 s it takes off (holds JUMP), flies at the monster and dive-kicks it */
const tb = { wpnAt: 0, flyAt: 9, mashT: 0, kickT: 0, flyT: -1, dove: false };
function titanBot(ctx: PlayCtx): void {
  const { chimera, input } = ctx, ember = ctx.ember, T = INFO.titan, p = chimera.pos, ft = T.fightT;
  if (ft < 0.1) { tb.wpnAt = 4; tb.flyAt = 7; tb.flyT = -1; }
  const live = ember.spawned !== false && ember.state !== 'dead';
  if (!T.flying && T.grounded) for (const e of ctx.embers ?? [ember]) {
    if (e.spawned === false || e.state === 'dead') continue;
    const wu = e.windup ?? '';
    if ((wu === 'slam' || wu === 'sweep') && (e.windLeft ?? 9) < 0.9 && Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < 42) keys.shift = true;
  }
  // the weapon wheel
  if (ft >= tb.wpnAt && !T.act) { tb.wpnAt = ft + 4; input.tap('e'); }
  tb.mashT -= 1 / 60; tb.kickT -= 1 / 60;
  if (live && ember.exposed) {
    const d = Math.hypot(ember.pos.x - p.x, ember.pos.z - p.z);
    goal.set(ember.pos.x, 0, ember.pos.z);
    ember.aimPoint(v2); aimAt(ctx, v2, 150, p);
    // a flight: hold JUMP to take off and climb, fly over, dive kick
    if (tb.flyT < 0 && ft >= tb.flyAt && T.grounded && T.fuel > 0.8 && !T.act && !keys.shift) { tb.flyT = 0; tb.dove = false; }
    if (tb.flyT >= 0) {
      tb.flyT += 1 / 60;
      if (tb.flyT < 2.2) keys.space = true;
      steer(p, chimera.yaw, goal, 4);
      if (tb.flyT > 2.4 && !tb.dove && (T.flying || !T.grounded) && d < 55) { tb.dove = true; input.tap(T.weapon === 'blaster' ? 'k' : 'j'); } // PUNCH in the air = DIVE
      if (tb.flyT > 6 || (tb.flyT > 2.4 && T.grounded && !T.diving)) { tb.flyT = -1; tb.flyAt = ft + 30; }
      return;
    }
    if (!keys.shift) steer(p, chimera.yaw, goal, T.weapon === 'blaster' ? 50 : 16);
    if (keys.shift) return;
    // round 5 integrator (one scheme): DASH F / X; POWER right click / LT = the spin kick (the wing whirl with ROTOR BLADES)
    if (T.weapon !== 'blaster' && d > 40 && d < 80 && T.dash >= 1) input.tap('f');
    if (T.finReady && !T.act) input.tap('enter');
    else if (T.weapon === 'rotor' && d < 32 && T.power <= 0 && !T.act) input.tap('k');
    else if (d < 34 && tb.kickT <= 0 && T.kick >= 1 && T.combo === 0 && T.weapon !== 'claw' && T.weapon !== 'rotor') { tb.kickT = 3.5; input.tap('k'); }
    else if (T.weapon === 'blaster') {
      // bolts; now and then a charged beam (hold)
      if (Math.floor(ft / 6) % 3 === 2) keys.j = true; else if (tb.mashT <= 0) { tb.mashT = 0.4; input.tap('j'); }
    } else if (d < 36 && tb.mashT <= 0) { tb.mashT = 0.14; input.tap('j'); }
  } else {
    goal.set(0, 0, 0);
    steer(p, chimera.yaw, goal, 30);
  }
}
export function botTick(ctx: PlayCtx, game: GameLike, dt: number): void {
  const { input, chimera, combine, machines, level } = ctx;
  botCtx = ctx;
  clear();
  if (game.phase === 'fight' || game.phase === 'approach') pickTarget(ctx, machines.units[game.active].root.position);
  else if (game.phase === 'chimera') pickTarget(ctx, chimera.pos);
  const ember = ctx.ember;
  if (ember !== lastFocus) { emberHas = false; emberVel.set(0, 0, 0); lastFocus = ember; }
  if (ember.exposed && ember.state !== 'dead') {
    if (emberHas) { v2.subVectors(ember.pos, lastEmber).divideScalar(Math.max(dt, 1e-4)); emberVel.lerp(v2, 0.2); }
    lastEmber.copy(ember.pos); emberHas = true;
  } else { emberHas = false; emberVel.set(0, 0, 0); }
  // R16: a transformation cutscene plays with the world frozen: the bot waits (no press, so it never skips it)
  if (INFO.cut.on || MT_INFO.cut) { input.setVirtual(keys); return; } // R21 (cast=mil): the TITAN transition too
  switch (game.phase) {
    case 'start':
      gridT = -1; path = []; formTapT = -9; mashI = -1; pinHold = false; pinT = -99;
      input.tap('enter');
      break;
    case 'approach':
    case 'fight': {
      if (game.active !== 'KITSUNE') input.tap('1');
      if (!TEEN && INFO.forms[game.active]?.stand && !(ember.exposed && ember.state !== 'dead') && game.time - formTapT > 2 && INFO.forms[game.active].melee < 0) { input.tap('v'); formTapT = game.time; }
      const u = machines.units[game.active];
      const p = u.root.position;
      // horde: flee any bulge near me; shoot Scuttlers that come close
      let tell: THREE.Vector3 | null = null;
      for (const e of ctx.embers ?? [ember]) if (e.spawned !== false && e.state === 'tell' && Math.hypot(e.target.x - p.x, e.target.z - p.z) < RULES.tellFlee + 6) tell = e.target;
      const sw = ctx.swarm;
      if (tell) {
        // flee the bulge
        goal.set(p.x + (p.x - tell.x), 0, p.z + (p.z - tell.z));
        steer(p, u.yaw, goal, 0);
      } else if (sw && sw.alive > 0 && sw.nearest(p, 45, v1)) {
        u.muzzle(v2);
        ctx.controls?.lookAt(v1);
        keys.j = true;
        goal.set(p.x + (p.x - v1.x), 0, p.z + (p.z - v1.z));
        level.clampToArena(goal);
        steer(p, u.yaw, goal, 2);
      } else if (ember.exposed && ember.state !== 'dead' && standingBot(ctx, game, u, dt)) {
        // R13: standing and striking (handled above)
      } else if (ember.exposed && ember.state !== 'dead') {
        // hold 34 m off the Ridgeback, on my side of it
        const dx = p.x - ember.pos.x, dz = p.z - ember.pos.z, d = Math.hypot(dx, dz) || 1;
        goal.set(ember.pos.x + (dx / d) * 34, 0, ember.pos.z + (dz / d) * 34);
        level.clampToArena(goal);
        steer(p, u.yaw, routed(ctx, p, goal, dt), 4);
        ember.aimPoint(v1);
        u.muzzle(v2);
        aimAt(ctx, v1, 150, v2);
        // fire once the sight is on it; the salvo once most rockets are locked
        const on = ctx.aim ? ctx.aim.hit !== 'ground' && ctx.aim.hit !== 'nothing' : true;
        keys.j = on;
        if (u.specialCd <= 0 && (!ctx.aim || ctx.aim.lock.count >= 6)) input.tap('k');
      } else {
        goal.set(0, 0, -55);
        steer(p, u.yaw, routed(ctx, p, goal, dt), 6);
      }
      // horde: CHIMERA is called when it helps (LINK full, trench dug, an Ember up)
      // R17 (TEEN): TEAM POWER full is all the call needs
      if (game.phase === 'fight' && game.link >= 1 && (TEEN || level.trenchDone >= 4) && !INFO.noChimera && (ctx.horde ? ctx.horde.alive() > 0 : true)) input.tap('enter');
      break;
    }
    case 'build': {
      const n = combine.nextTap;
      if (n <= STEP * 0.75 && n > -0.1) input.tap('space'); // R3 d: taps are on Space (Enter held = skip)
      keys.j = true; // R3 a: covering fire the whole build
      if ((ember.state === 'tell' || ember.state === 'slam') && INFO.guardCd <= 0) input.tap('k'); // R3 b
      break;
    }
    case 'chimera': {
      // chimera owner 29 Nov (R9): the full kit. Brace on the tells (a perfect brace staggers the attacker), grab on
      // openings, answer the bucks, wrench on the ring, strike when the core is open, slam it into another Ember,
      // weapons picked by range. INFO.chim.botBad: walks in and fires the gun pods only (never braces or grapples).
      const C = INFO.chim, bad = C.botBad;
      const head = chimera.headPos(v1);
      if (TEEN && INFO.titan.on) { titanBot(ctx); break; }
      // round 5: URL botnotitan=1 keeps the bot as CHIMERA (tests of CHIMERA's fighting)
      if (TEEN) { kidChimeraBot(ctx, head); if (INFO.titan.present && INFO.titan.meter >= 1 && ctx.flags.get('botnotitan') !== '1') input.tap('enter'); break; }
      // R21 (cast=mil): TITAN fights hand to hand (miltitan/bot.ts); it is called as soon as its meter is full
      if (MT_INFO.on) { milTitanBot(ctx, { keys, steer: (to, stopAt) => steer(chimera.pos, chimera.yaw, to, stopAt), aimAt: (t, sp, from) => aimAt(ctx, t, sp, from) }); break; }
      if (MT_INFO.present && MT_INFO.meter >= 1 && !INFO.chim.hold && ctx.flags.get('botnotitan') !== '1') input.tap('v');
      const list = ctx.embers ?? [ember];
      const live = (e: typeof ember): boolean => e.spawned !== false && e.state !== 'dead';
      if (!bad && !C.hold) {
        for (const e of list) {
          if (!live(e)) continue;
          const wu = e.windup ?? '', left = e.windLeft ?? 9;
          const near = wu === 'breach' ? Math.hypot(e.target.x - chimera.pos.x, e.target.z - chimera.pos.z) < 26
            : wu === 'slam' || wu === 'sweep' ? Math.hypot(e.pos.x - chimera.pos.x, e.pos.z - chimera.pos.z) < 48 : false;
          if (near && left < 0.42) keys.shift = true;
        }
      }
      const want = (slot: number): void => { if (C.sel !== slot) input.tap(((slot - C.sel + 6) % 6) <= 3 ? 'e' : 'q'); };
      if (C.hold) {
        if (C.buck === 'L') keys.a = true; else if (C.buck === 'R') keys.d = true; else if (C.buck === 'U') keys.w = true; else if (C.buck === 'D') keys.s = true;
        let other = false;
        for (const e of list) if (e !== ember && live(e) && e.exposed && Math.hypot(e.pos.x - ember.pos.x, e.pos.z - ember.pos.z) < 40) other = true;
        if (game.state.prompt === 'ENTER: BREAKER STRIKE') input.tap('enter');
        else if (other && C.slamCd <= 0 && C.holdT > 0.6) input.tap('k');
        else if (!C.buck && C.ring >= C.ringLo + 0.04 && C.ring <= C.ringHi - 0.04) input.tap('f');
        else if (C.struggle < 0.12 && !C.buck && C.slamCd <= 0) input.tap('k');
        ember.aimPoint(v2); aimAt(ctx, v2, 520, head);
        keys.j = C.sel === 0;
        break;
      }
      const guns = C.botGuns, M = C.mel;
      if (ember.exposed && live(ember)) {
        const d = Math.hypot(ember.pos.x - head.x, ember.pos.z - head.z);
        const down = (ember.staggered ?? 0) > 0 || (ember.toppled ?? 0) > 0;
        const wu = ember.windup ?? '';
        goal.set(ember.pos.x, 0, ember.pos.z);
        if (!keys.shift) steer(chimera.pos, chimera.yaw, goal, bad ? 26 : 22);
        if (!bad && !guns) {
          // R20 (cast=mil): the melee button. Claws: mash (a press every 0.13 s); after a finisher on a reeling one, hold
          // it to PIN (then the hold code above wrenches and strikes). The line when it is beyond whip reach and aimed;
          // the tail whip when it is in reach; the pounce (X) to close in when the line is rewinding
          const reeling = down || M.clawWin > 0;
          if (M.mode === 'claw') {
            if (reeling && M.combo >= 5 && game.time - pinT > 6) { keys.f = true; pinHold = true; }
            else if (pinHold && keys.f !== true) { pinHold = false; pinT = game.time; }
            if (!pinHold && Math.floor(game.time / 0.13) !== mashI) { mashI = Math.floor(game.time / 0.13); input.tap('f'); }
          } else if (M.mode === 'line' && !M.line) input.tap('f');
          else if (M.mode === 'whip' && M.whipCd <= 0 && M.lineD >= 0 && M.lineD < 21 && !chimera.charging) input.tap('f');
          else if (M.lineD > 22 && M.lineD < 40 && M.pounceCd <= 0 && M.lineCd > 0.5 && !chimera.charging) input.tap('x');
          else if (d < 34 && d > 12 && !chimera.charging && C.cd[4] <= 0 && wu !== 'slam' && M.mode !== 'claw') input.tap('k');
        } else if (!bad) {
          if (d < 34 && d > 12 && !chimera.charging && C.cd[4] <= 0 && wu !== 'slam') input.tap('k');
        }
        // weapons by range (bad: the gun pods only)
        const open = ember.coreOpen > 0 || down;
        const slot = bad ? 0 : guns && open && C.cd[3] <= 0 ? 3 : d > 70 ? (C.cd[2] <= 0 && ctx.aim && ctx.aim.lock.count >= 4 ? 2 : 1) : ember.coreOpen > 0 && C.cd[3] <= 0 ? 3 : 0;
        want(slot);
        if (ember.coreOpen > 0 && slot === 3) ember.corePos(v2); else ember.aimPoint(v2);
        aimAt(ctx, v2, slot === 1 ? 60 : 520, head);
        const on = ctx.aim ? ctx.aim.hit !== 'ground' && ctx.aim.hit !== 'nothing' : true;
        keys.j = on || slot === 1;
      } else {
        // burrowed: keep near the deck, turn to face where it will come up
        goal.set(0, 0, 0);
        if (!keys.shift) steer(chimera.pos, chimera.yaw, goal, 30);
      }
      break;
    }
    case 'lose':
      // horde: the run ends here (tests read the score); R starts again
      gridT = -1; path = [];
      // round 3 (TEEN): the kid card's one button: Try again (that wave starts over)
      if (TEEN && game.phaseTime > 2) input.tap('enter');
      break;
    default:
      break;
  }
  input.setVirtual(keys);
}
