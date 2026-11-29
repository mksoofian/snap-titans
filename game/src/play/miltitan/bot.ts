/**
 * R21 (cast=mil): the scripted player as TITAN (game/bot.ts calls it while MT_INFO.on). Same inputs as a player:
 * virtual keys / taps, a world move and the sight. It brawls first (mash LIGHT in reach, the HEAVY off every second
 * chain, the SPIN KICK on its refill, GRAB + THROW on its refill, BLOCK or DASH out of a wind-up close by), switches the
 * ROTOR BLADES on for a stretch every 25 s (swings, holds on the body to grind), takes off every 30 s (holds JUMP,
 * flies at the monster, DIVE KICK), and out of reach walks in firing the picked blaster, stepping through all five.
 */
import * as THREE from 'three';
import type { PlayCtx } from '../types';
import { MT_INFO } from '../game/miltitan';

export interface MtBotHelp {
  keys: Record<string, boolean>;
  steer(to: THREE.Vector3, stopAt: number): number;
  aimAt(target: THREE.Vector3, speed: number, from: THREE.Vector3): void;
}
const goal = new THREE.Vector3(), v1 = new THREE.Vector3();
const B = { t0: -1, mashT: 0, flyT: -1, flyAt: 0, dove: false, wpnAt: 0, rotorAt: 0, chains: 0, lastStep: 0, kickT: 0, heavyT: 0 };

export function milTitanBot(ctx: PlayCtx, h: MtBotHelp): void {
  const I = MT_INFO, input = ctx.input, keys = h.keys, ember = ctx.ember, p = ctx.chimera.pos, ft = I.fightT;
  if (ft < 0.05 || B.t0 < 0 || ft < B.t0) { B.t0 = ft; B.flyAt = 9; B.flyT = -1; B.wpnAt = 3; B.rotorAt = 14; B.chains = 0; B.kickT = 2; }
  const dt = 1 / 60;
  B.mashT -= dt; B.kickT -= dt; B.heavyT -= dt;
  const live = ember.spawned !== false && ember.state !== 'dead';
  // the rotor blades: on at 14 s for 9 s, then every 25 s
  if (ft >= B.rotorAt && I.grounded && !I.act) { input.tap('v'); B.rotorAt = I.rotor ? ft + 16 : ft + 9; }
  if (!live || !ember.exposed) {
    goal.set(0, 0, 0); h.steer(goal, 30);
    if (I.flying) keys.shift = true;
    return;
  }
  const d = Math.hypot(ember.pos.x - p.x, ember.pos.z - p.z);
  ember.aimPoint(v1); h.aimAt(v1, I.weapon === 'mortar' ? 60 : 200, p);
  goal.set(ember.pos.x, 0, ember.pos.z);
  // a flight: hold JUMP to take off and climb, fly over, DIVE KICK (RMB in the air)
  if (B.flyT < 0 && ft >= B.flyAt && I.grounded && I.fuel > 0.8 && !I.act) { B.flyT = 0; B.dove = false; }
  if (B.flyT >= 0) {
    B.flyT += dt;
    if (B.flyT < 1.8) keys.space = true;
    h.steer(goal, 6);
    if (B.flyT > 2.2 && !B.dove && (I.flying || !I.grounded) && d < 70) { B.dove = true; input.tap('k'); }
    if (B.flyT > 7 || (B.flyT > 2.4 && I.grounded && !I.diving)) { B.flyT = -1; B.flyAt = ft + 30; }
    return;
  }
  // danger: a slam / sweep about to land close by: block (or dash out, alternating)
  const wu = ember.windup ?? '', left = ember.windLeft ?? 9;
  if ((wu === 'slam' || wu === 'sweep') && left < 0.45 && d < 40) {
    if (Math.floor(ft / 8) % 2 === 0 || I.dashCd > 0) keys.shift = true;
    else { goal.set(p.x + (p.x - ember.pos.x), 0, p.z + (p.z - ember.pos.z)); h.steer(goal, 0); input.tap('x'); }
    return;
  }
  // every 24 s a 7 s gun stretch: back off to 50 m and fire each blaster in turn (1.3 s each)
  const gunTime = ft % 24 >= 17;
  if (gunTime) {
    const dx = p.x - ember.pos.x, dz = p.z - ember.pos.z, l = Math.hypot(dx, dz) || 1;
    goal.set(ember.pos.x + dx / l * 52, 0, ember.pos.z + dz / l * 52); h.steer(goal, 4);
    if (ft >= B.wpnAt) { B.wpnAt = ft + 1.3; input.tap('e'); }
    if (I.mode === 'gun') fireGun(ctx, h);
    return;
  }
  if (I.mode === 'fists') {
    h.steer(goal, 16);
    if (I.step === 0 && B.lastStep === 2) B.chains++;
    B.lastStep = I.step;
    if (I.rotor) {
      // swings, and every other second hold the saw on it (grind)
      if (Math.floor(ft) % 2 === 0) keys.j = true;
      else if (B.mashT <= 0) { B.mashT = 0.16; input.tap('j'); }
    } else if (B.kickT <= 0 && I.kickCd <= 0) { B.kickT = 4; input.tap('g'); }
    else if (I.grabCd <= 0 && B.chains >= 2 && !I.act) { input.tap('f'); B.chains = 0; }
    else if (B.chains % 2 === 1 && I.act === 'knee' && B.heavyT <= 0) { B.heavyT = 2; input.tap('k'); }
    else if (B.mashT <= 0) { B.mashT = 0.13; input.tap('j'); }
    return;
  }
  // out of reach: walk in with the blaster (each in turn every 5 s), dash in from 34-60 m
  h.steer(goal, 14);
  if (ft >= B.wpnAt && !I.act) { B.wpnAt = ft + 5; input.tap('e'); }
  if (d > 34 && d < 60 && I.dashCd <= 0 && Math.floor(ft / 3) % 2 === 0) input.tap('x');
  fireGun(ctx, h);
}
function fireGun(ctx: PlayCtx, h: MtBotHelp): void {
  const I = MT_INFO;
  const onIt = !!ctx.aim && ctx.aim.hit !== 'ground' && ctx.aim.hit !== 'nothing';
  if (I.weapon === 'cannon' || I.weapon === 'beam') h.keys.j = onIt;
  else if (I.weapon === 'salvo') { if (((ctx.aim?.lock.count ?? 0) >= 3 || B.mashT < -0.9) && I.cds.salvo <= 0) { B.mashT = 0.5; ctx.input.tap('j'); } }
  else if (B.mashT <= 0 && (I.cds[I.weapon] ?? 0) <= 0) { B.mashT = 0.5; ctx.input.tap('j'); }
}
