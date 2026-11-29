/**
 * R21 (30 Nov, Grand Titan fighting; TEEN only, `cast=mil` never builds the titan): the GRAND TITAN plays like a
 * hand-to-hand fighter that can also fly. Owner: "more weapon types", "a mega spin double kick", "a bit nimble and take
 * flight", "helicopter blades running on the forearm", "hand to hand combat ... blasters are helpful but ancillary",
 * "the mobility needs to be less sluggish".
 *
 * The game (game/index.ts titanPlay) calls tick(dt) before the giant's update, post(dt) after it, hit(h) for every
 * GrandTitan 'hit' event (true = handled here), dealt(amount, kind) for every hit on a monster while the titan is on
 * (the melee / blaster damage split), onHurt(at) for every monster hit on the giant (a multiplier: dash, timed shield
 * counter, high in the air). POWER (wing blade whirl) and the FINISHER stay in game/index.ts.
 *
 *   button (keys / pad)          ground                                   air
 *   PUNCH  (left click / RT)     weapon attack (below); mash = combo      dive kick (blaster: bolts at the ground)
 *   KICK   (right click / LT)    MEGA SPIN DOUBLE KICK                    low: the spin kick; high / flying: dive kick
 *   POWER  (F / X)               wing blade whirl (game/index.ts)
 *   GUARD  (Shift / B)           shield guard; SHIELD weapon: timed = counter   flying: go down
 *   JUMP   (Space / A)           jump; hold (or press again in the air) = FLY   flying: hold = go up
 *   DASH   (V / L3)              side-step dash (stick direction, back without), 1 s refill   flying: boost
 *   WEAPON (Q E / LB RB)         FISTS -> ROTOR BLADES -> SHIELD -> CRANE CLAW -> DRAGON BLASTER
 *   FINISHER (Enter / Y)         as before (game/index.ts)
 * Weapons (PUNCH; hold PUNCH = charged where it says):
 *   FISTS    crane jab -> shield bash -> knee -> MEGA SPIN DOUBLE KICK (each press during a hit chains the next)
 *   ROTOR    the wing blades spin as a disc on the right forearm: forehand / backhand, 3 cuts each; hold = throw
 *            the disc, it cuts on the way and comes back
 *   SHIELD   bash -> overhead slam; hold = throw the shield (comes back); GUARD just before a hit = COUNTER
 *   CLAW     long reach grab: it clamps the monster, lifts and slams it (KICK while holding = throw it)
 *   BLASTER  dragon bolts; hold = charged beam. Weaker per second than any melee weapon, for far / burrowing monsters
 * Melee hits pull the giant onto the monster in front (lunge assist, at most 34 m); nothing bends a shot (R11).
 */
import * as THREE from 'three';
import type { ControlsLike, EmberLike, PlayCtx } from '../types';
import type { GrandTitanLike } from './titan';
import type { MoveName, StanceName, TitanEvent } from '../grandtitan';
import { MOVES } from '../grandtitan';
import { INFO } from './info';

export type TitanWeapon = 'fists' | 'rotor' | 'shield' | 'claw' | 'blaster';
/** the weapon wheel in order: id, name on the HUD, the PUNCH button's word, colour */
export const TITAN_WEAPONS: { id: TitanWeapon; name: string; punch: string; color: string }[] = [
  { id: 'fists', name: 'FISTS', punch: 'PUNCH', color: '#ff9f1c' },
  { id: 'rotor', name: 'ROTOR BLADES', punch: 'SLASH', color: '#ffc928' },
  { id: 'shield', name: 'SHIELD', punch: 'BASH', color: '#a77bff' },
  { id: 'claw', name: 'CRANE CLAW', punch: 'GRAB', color: '#2fd08f' },
  { id: 'blaster', name: 'DRAGON BLASTER', punch: 'BLAST', color: '#36d6ff' },
];

/** R21 numbers (raw damage before the kid core rules, like TITAN in rules.ts) */
export const TF = {
  /** run top speed m/s, ground acceleration m/s^2, air control m/s^2 */
  run: 15, accel: 52, airAccel: 24,
  /** jump take-off speed m/s and gravity m/s^2 (apex ~6.3 m, ~1 s in the air) */
  jumpV: 24, gravity: 46,
  fly: {
    /** forward speed cap / accel, climb and sink speed (m/s), ceiling over the ground (m) */
    cap: 30, accel: 30, climb: 14, sink: 16, ceiling: 46,
    /** seconds of flight on a full tank; refill rate on the ground (x real time: 12 s fill in 6 s) */
    fuel: 12, refill: 2,
    /** hold JUMP this long after take-off to fly */ hold: 0.22,
  },
  dash: { speed: 36, hold: 0.2, cd: 1, hop: 7, inv: 0.3, airSpeed: 46 },
  /** face (strafe round) a monster within this many metres */ face: 60,
  /** lunge assist: target within range m and +-arc deg of the facing; stop `keep` m off its body; max speed */
  lunge: { range: 34, arc: 75, keep: 6, max: 34 },
  /** seconds after a combo move ends that the next press still chains */ comboGap: 0.7,
  /** hold PUNCH this long for the charged move (rotor / shield throw, beam) */ charge: 0.55,
  /** KICK refill after a spin kick (s) */ kickCd: 0.9,
  dmg: {
    jab: 110, kbash: 130, knee: 150, kick1: 170, kick2: 320, land: 40,
    rotor: 34, disc: 40, sbash: 150, sslam: 260, sthrow: 200, counter: 300,
    grab: 40, gslam: 380, gslamArea: 120, gthrow: 300, beam: 20, dive: 380, diveArea: 120,
  },
};

const COMBO: MoveName[] = ['jab', 'kbash', 'knee', 'spinkick'];
const MELEE = new Set<MoveName>(['jab', 'kbash', 'knee', 'spinkick', 'rotorA', 'rotorB', 'sbash', 'sslam', 'counter', 'grab', 'slash', 'finisher']);
/** moves game/index.ts counts itself */
const OLD = new Set<MoveName>(['punch', 'bash', 'slash', 'ranged', 'finisher']);
const LOCKED = new Set<MoveName>(['finisher', 'gslam', 'gthrow', 'divekick', 'counter']);

export interface TitanFightDeps {
  ctx: PlayCtx;
  titan: GrandTitanLike;
  controls: ControlsLike;
  /** camera yaw (rad) and the sight's world point */
  aim(): { yaw: number; point: THREE.Vector3 };
  embers(): EmberLike[];
  live(e: EmberLike): boolean;
  /** distance from p to e's body (writes the closest body point) */
  closest(e: EmberLike, p: THREE.Vector3, out: THREE.Vector3): number;
  /** the nearest live surfaced monster whose body is within r of p (writes its closest body point) */
  target(p: THREE.Vector3, r: number, out: THREE.Vector3): EmberLike | null;
  /** one landed blow through the weapons module (sparks, wound, damage, hit-stop), then the stagger */
  strike(e: EmberLike, pt: THREE.Vector3, dir: THREE.Vector3, damage: number, stagger: number, scale: number, move: string): void;
  groundY(x: number, z: number): number;
  swarmBlast(at: THREE.Vector3, r: number): void;
  tip(key: string): void;
  buzz(): void;
}

interface Proj { kind: 'rotor' | 'shield'; pos: THREE.Vector3; vel: THREE.Vector3; t: number; phase: 'out' | 'hold' | 'back'; to: THREE.Vector3; spin: number; tick: number; hit: Set<EmberLike> }

export interface TitanFight {
  readonly weapon: TitanWeapon;
  /** metres over the ground */ readonly height: number;
  readonly flying: boolean;
  tick(dt: number): void;
  post(dt: number): void;
  hit(h: Extract<TitanEvent, { type: 'hit' }>): boolean;
  dealt(amount: number, kind: string): void;
  onHurt(at: THREE.Vector3): number;
  /** POWER / FINISHER allowed now (on the ground, not mid dive / grab) */
  canPower(): boolean;
  reset(): void;
  end(): void;
}

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export function createTitanFight(D: TitanFightDeps): TitanFight {
  const { ctx, titan, controls } = D, gt = titan.gt, fx = ctx.fx, events = ctx.events;
  const I = INFO.titan;
  let now = 0;
  // weapon + combo
  let wi = 0, comboNext = 0, lastEnd = -9, queue: { k: 'punch' | 'kick' | 'charged'; t: number } | null = null;
  let chargeT = 0, altR = 0, altS = 0, kickCd = 0;
  // air
  let h = 0, vy = 0, grounded = true, flying = false, fuel: number = TF.fly.fuel, holdFromGround = false, takeoffT = -9;
  let dashCd = 0, dashT = 0, dashX = 0, dashZ = 0, invT = 0;
  let lean = 0, bank = 0;
  // assists and states
  let lungeE: EmberLike | null = null, lungeT = 0;
  let grabbed: EmberLike | null = null, grabT = 0;
  let dive: { to: THREE.Vector3; e: EmberLike | null; t: number } | null = null;
  let guardPressT = 9;
  let beamTick = 0, whirrT = 0, flyTipT = 0;
  const projs: Proj[] = [];
  const tossAt = new WeakMap<EmberLike, number>();
  let jets: { setThrottle(k: number): void; stop(): void }[] = [];
  let kindNow: 'melee' | 'blaster' = 'melee';

  /** D.strike wants a unit-ish direction (it backs the claw contact off 1.5 x dir from the body point) */
  const sdir = new THREE.Vector3();
  const strike = (e: EmberLike, pt: THREE.Vector3, dir: THREE.Vector3, dmg: number, stagger: number, scale: number, move: string): void => {
    sdir.copy(dir); if (sdir.lengthSq() < 1e-6) sdir.copy(fw()); sdir.normalize();
    D.strike(e, pt, sdir, dmg, stagger, scale, move);
  };
  const W = (): TitanWeapon => TITAN_WEAPONS[wi].id;
  const p = (): THREE.Vector3 => gt.group.position;
  const fw = (yaw = gt.heading): THREE.Vector3 => v4.set(Math.sin(yaw), 0, Math.cos(yaw));

  gt.on('action', (e) => {
    if (e.phase === 'end' && (COMBO.includes(e.move) || e.move.startsWith('rotor') || e.move === 'sbash' || e.move === 'sslam')) lastEnd = now;
    if (e.phase === 'end' && e.move === 'spinkick') kickCd = TF.kickCd;
    if (e.phase === 'start' && !OLD.has(e.move)) { I.moves[e.move] = (I.moves[e.move] ?? 0) + 1; I.used[W()] = (I.used[W()] ?? 0) + (MELEE.has(e.move) || e.move === 'bolts' || e.move === 'beam' ? 1 : 0); }
  });

  /** the monster a melee move goes for: surfaced, body within range, in front (or very close) */
  function lungeTarget(range = TF.lunge.range): EmberLike | null {
    const P = p(), f = fw();
    let best: EmberLike | null = null, bd = Infinity;
    for (const e of D.embers()) {
      if (!D.live(e) || !e.exposed) continue;
      const d = D.closest(e, v1.set(P.x, e.pos.y + 6, P.z), v2);
      if (d > range) continue;
      const ang = Math.acos(clamp(((v2.x - P.x) * f.x + (v2.z - P.z) * f.z) / Math.max(1e-3, Math.hypot(v2.x - P.x, v2.z - P.z)), -1, 1)) * 180 / Math.PI;
      if (ang > TF.lunge.arc && d > 12) continue;
      const score = d + ang * 0.2;
      if (score < bd) { bd = score; best = e; }
    }
    return best;
  }
  /** start a move: a melee move snaps the facing onto the monster in front and lunges at it */
  function start(name: MoveName, force = false): boolean {
    const melee = MELEE.has(name);
    const e = melee ? lungeTarget(name === 'spinkick' ? TF.lunge.range + 6 : TF.lunge.range) : null;
    const prevYaw = gt.heading;
    if (e) { const P = p(); gt.heading = Math.atan2(e.pos.x - P.x, e.pos.z - P.z); }
    // the facing is snapped first so a spin move's base facing is the monster
    if (!gt.play(name, force)) { gt.heading = prevYaw; return false; }
    lungeE = e; lungeT = e ? 0.28 : 0;
    return true;
  }
  function busyLocked(): boolean { const a = gt.action; return !!a && LOCKED.has(a); }

  function setWeapon(i: number): void {
    wi = (i + TITAN_WEAPONS.length) % TITAN_WEAPONS.length;
    I.switches++; comboNext = 0; chargeT = 0;
    events.emit('ui', { kind: 'select' });
    const P = gt.point('chest', v1);
    fx.glint(P, { size: 10, color: new THREE.Color(TITAN_WEAPONS[wi].color).getHex(), intensity: 3, life: 0.3 });
    ctx.cue('lock');
  }

  // ---------------------------------------------------------------- air
  function takeOff(): void {
    if (flying || fuel < 1) return;
    flying = true; I.flights++; vy = Math.max(vy, 6);
    gt.cancel();
    ctx.cue('whoosh', { dur: 0.9, gain: 0.8 });
    const P = p();
    fx.ring(v1.set(P.x, D.groundY(P.x, P.z), P.z), { ground: true, radius: 22, color: 0xd8f4ff, life: 0.7, width: 2.5, intensity: 1.6 });
    fx.dust(v1, { radius: 16, count: 18, life: 1.0, color: 0xd9d2c4, height: 1.5 });
    if (!jets.length) {
      jets = (['soleL', 'soleR'] as const).map((s) => fx.thruster(() => gt.point(s, new THREE.Vector3()).add(v3.set(0, 0.6, 0)), { length: 7, radius: 1.3, color: 0x8fe8ff, throttle: 0.8 }));
    }
  }
  function stopJets(): void { for (const j of jets) j.stop(); jets = []; }
  function land(impact: number): void {
    const wasFly = flying;
    grounded = true; h = 0; vy = 0; flying = false; stopJets();
    const P = p(), g = v1.set(P.x, D.groundY(P.x, P.z), P.z);
    if (impact > 8 || wasFly) {
      const k = clamp(impact / 30, 0.25, 1);
      fx.ring(g, { ground: true, radius: 12 + 10 * k, color: 0xd8e2f0, life: 0.6, width: 2.2, intensity: 1.6 });
      fx.dust(g, { radius: 10 + 8 * k, count: Math.round(14 + 16 * k), life: 1.0, color: 0xc9c0b1, height: 1.6 });
      events.emit('cam.shake', { amount: 0.35 + 0.7 * k, at: g, distance: 0 });
      events.emit('chimera.step', { foot: 'titan', at: g });
      D.swarmBlast(g, 10);
      ctx.cue('pl.slam', { size: 0.5 + 0.5 * k });
      const a = gt.action;
      if (!a || a === 'divekick') gt.play('land', true);
    }
    if (dive) { dive = null; gt.cancel(); gt.play('land', true); }
  }
  function startDive(): boolean {
    if (dive) return false;
    const P = p(), A = D.aim();
    // the monster under / ahead of the camera's view, else the ground 40 m ahead
    let best: EmberLike | null = null, bd = Infinity;
    for (const e of D.embers()) {
      if (!D.live(e) || !e.exposed) continue;
      const dx = e.pos.x - P.x, dz = e.pos.z - P.z, d = Math.hypot(dx, dz);
      if (d > 110) continue;
      const ang = Math.abs(wrap(Math.atan2(dx, dz) - A.yaw));
      if (ang > 1.3 && d > 20) continue;
      if (d + ang * 20 < bd) { bd = d + ang * 20; best = e; }
    }
    const to = new THREE.Vector3();
    if (best) { best.aimPoint(to); to.y = Math.max(to.y - 2, D.groundY(to.x, to.z) + 2); }
    else { to.set(P.x + Math.sin(A.yaw) * 40, 0, P.z + Math.cos(A.yaw) * 40); to.y = D.groundY(to.x, to.z); }
    gt.heading = Math.atan2(to.x - P.x, to.z - P.z);
    flying = false; stopJets();
    if (!gt.play('divekick', true)) return false;
    dive = { to, e: best, t: 0 }; I.dives++;
    ctx.cue('whoosh', { dur: 0.6, gain: 0.9 });
    return true;
  }
  function diveImpact(): void {
    if (!dive) return;
    const P = p(), g = v1.set(P.x, D.groundY(P.x, P.z), P.z), f = fw().clone();
    const e = dive.e && D.live(dive.e) && dive.e.exposed ? dive.e : D.target(v2.set(P.x, g.y + 4, P.z), 22, v3);
    fx.ring(g, { ground: true, radius: 34, color: 0xd8e2f0, life: 0.9, width: 5, intensity: 2.4 });
    fx.ring(g, { ground: true, radius: 20, color: 0xffd640, life: 0.7, width: 3.5, intensity: 3 });
    fx.dust(g, { radius: 18, count: 30, life: 1.2, color: 0xc9c0b1, height: 2 });
    fx.debris(g, { count: 30, speed: 24, size: 1.2, life: 1.8, color: 0x6a5f52 });
    fx.post.flash(0.12, 0xfff4dc, 5); fx.post.radial(0.3, g);
    events.emit('cam.shake', { amount: 1.4, at: g, distance: 0 }); events.emit('cam.hitstop', { frames: 6, at: g });
    ctx.cue('pl.slam', { size: 1 });
    for (const m of D.embers()) {
      if (!D.live(m) || !m.exposed) continue;
      const d = D.closest(m, v2.set(P.x, m.pos.y + 4, P.z), v3);
      if (d > 20 && m !== e) continue;
      v2.subVectors(v3, P); v2.y = -Math.abs(v2.y) * 0.5;
      strike(m, v3, v2, m === e ? TF.dmg.dive : TF.dmg.diveArea, m === e ? 2.5 : 1, 3, 'divekick');
      if (m === e && D.live(m)) knock(m, f, 14, 0.7);
    }
    D.swarmBlast(g, 24);
    I.hits.divekick = (I.hits.divekick ?? 0) + 1;
    dive = null;
    gt.cancel();
    if (h > 0.6) { vy = 9; gt.dash(-f.x * 8, -f.z * 8, 0.15); grounded = false; } else { grounded = true; h = 0; vy = 0; gt.play('land', true); }
  }
  /** the monster flies back (a short toss onto its side), at most every 3 s each */
  function knock(e: EmberLike, dir: THREE.Vector3, dist: number, sec: number): void {
    if (!e.toss || (tossAt.get(e) ?? -9) > now - 3) return;
    tossAt.set(e, now);
    const c = Math.cos(e.yaw), sn = Math.sin(e.yaw);
    const side = (dir.x * c - dir.z * sn) >= 0 ? -1 : 1;
    e.toss(dir.x * dist, dir.z * dist, side, sec, 0.6);
  }

  // ---------------------------------------------------------------- thrown rotor disc / shield
  function launch(kind: 'rotor' | 'shield'): void {
    const from = kind === 'rotor' ? gt.point('rotor', new THREE.Vector3()) : gt.point('shieldFace', new THREE.Vector3());
    const e = lungeTarget(120);
    const to = new THREE.Vector3();
    if (e) e.aimPoint(to); else { const A = D.aim(); to.copy(A.point); if (to.distanceTo(from) > 90) to.sub(from).setLength(90).add(from); }
    to.y = Math.max(to.y, D.groundY(to.x, to.z) + 4);
    projs.push({ kind, pos: from, vel: new THREE.Vector3(), t: 0, phase: 'out', to, spin: 0, tick: 0, hit: new Set() });
    ctx.cue('whoosh', { dur: 0.5, gain: 0.9 });
  }
  function projTick(dt: number): void {
    for (let i = projs.length - 1; i >= 0; i--) {
      const q = projs[i];
      q.t += dt; q.spin += dt * (q.kind === 'rotor' ? 30 : 18);
      if (q.phase === 'out') {
        v1.subVectors(q.to, q.pos); const d = v1.length();
        q.pos.addScaledVector(v1.normalize(), Math.min(d, 75 * dt));
        if (d < 4 || q.t > 1.4) { q.phase = q.kind === 'rotor' ? 'hold' : 'back'; q.t = 0; if (q.kind === 'shield') projHit(q, true); }
      } else if (q.phase === 'hold') {
        if (q.t > 0.55) { q.phase = 'back'; q.t = 0; }
      } else {
        const home = q.kind === 'rotor' ? gt.point('claw', v2) : gt.bones.forearmL.getWorldPosition(v2);
        v1.subVectors(home, q.pos); const d = v1.length();
        q.pos.addScaledVector(v1.normalize(), Math.min(d, (60 + 60 * Math.min(1, q.t)) * dt));
        if (d < 6 || q.t > 2.5) {
          if (q.kind === 'rotor') gt.throwWing(null); else gt.throwShield(null);
          fx.glint(home, { size: 8, color: 0xfff1b8, intensity: 3, life: 0.2 }); ctx.cue('pl.shell');
          projs.splice(i, 1); continue;
        }
      }
      // cuts on the way (rotor: every 0.1 s on anything it touches; shield: once per monster)
      q.tick -= dt;
      if (q.kind === 'rotor' && q.tick <= 0) { q.tick = 0.1; projHit(q, false); }
      else if (q.kind === 'shield') projHit(q, false);
      if (q.kind === 'rotor') gt.throwWing(q.pos, q.spin); else gt.throwShield(q.pos, q.spin);
    }
  }
  function projHit(q: Proj, arrive: boolean): void {
    for (const e of D.embers()) {
      if (!D.live(e) || !e.exposed) continue;
      if (q.kind === 'shield' && q.hit.has(e)) continue;
      const d = D.closest(e, q.pos, v2);
      if (d > (q.kind === 'rotor' ? 8 : arrive ? 9 : 6)) continue;
      v3.subVectors(v2, q.pos);
      if (q.kind === 'rotor') {
        strike(e, v2, v3, TF.dmg.disc, 0.15, 1.6, 'disc');
        fx.sparks(v2, v3.normalize().negate(), { count: 14, speed: 30, spread: 1.2, size: 0.3, life: 0.4, color: 0xfff1b8, color2: 0xffb020 });
      } else {
        q.hit.add(e);
        strike(e, v2, v3, TF.dmg.sthrow, 1.6, 2.2, 'sthrow');
        fx.ring(v2, { radius: 12, color: 0xa585ff, life: 0.4, width: 2, intensity: 3 });
        events.emit('cam.shake', { amount: 0.5, at: v2, distance: 0 });
        if (q.phase === 'out') { q.phase = 'back'; q.t = 0; }
      }
    }
    D.swarmBlast(q.pos, 7);
  }

  // ---------------------------------------------------------------- the beam (charged DRAGON BLASTER)
  function beamFire(): void {
    const from = gt.point('dragonMouth', new THREE.Vector3()), A = D.aim();
    const to = v1.copy(A.point);
    if (to.distanceTo(from) < 5) to.copy(from).addScaledVector(fw(), 150);
    const dir = v2.subVectors(to, from), len = Math.min(170, dir.length()); dir.normalize();
    let hitE: EmberLike | null = null; let hitD = len;
    const pt = new THREE.Vector3();
    for (const e of D.embers()) {
      if (!D.live(e) || !e.exposed) continue;
      for (let s = 4; s < hitD; s += 3) {
        v3.copy(from).addScaledVector(dir, s);
        if (D.closest(e, v3, v4) < 2.6) { hitE = e; hitD = s; pt.copy(v4); break; }
      }
    }
    const end = new THREE.Vector3().copy(from).addScaledVector(dir, hitD);
    fx.arc(from, end, { color: 0x7fe8ff, width: 2.4, life: 0.13, jitter: 0.5 });
    fx.arc(from, end, { color: 0xffffff, width: 0.9, life: 0.1, jitter: 0.2 });
    fx.glint(from, { size: 6, color: 0x8fe8ff, intensity: 4, life: 0.12 });
    fx.glint(end, { size: 9, color: 0xcff6ff, intensity: 4, life: 0.12 });
    if (hitE) {
      kindNow = 'blaster';
      strike(hitE, pt, dir, TF.dmg.beam, 0.1, 1.2, 'beam');
      kindNow = 'melee';
      fx.sparks(pt, dir.clone().negate(), { count: 10, speed: 22, spread: 1, size: 0.25, life: 0.35, color: 0xcff6ff, color2: 0x36d6ff });
    } else D.swarmBlast(end, 5);
  }

  // ---------------------------------------------------------------- per tick (before the giant's update)
  function tick(dt: number): void {
    now += dt;
    const C = controls, A = D.aim(), P = p();
    kickCd = Math.max(0, kickCd - dt); dashCd = Math.max(0, dashCd - dt); dashT = Math.max(0, dashT - dt); invT = Math.max(0, invT - dt);
    lungeT = Math.max(0, lungeT - dt); guardPressT += dt;
    if (C.hit('brace')) guardPressT = 0;
    // ---- weapon wheel
    const ws = (C.hit('next') ? 1 : 0) - (C.hit('prev') ? 1 : 0);
    if (ws && !grabbed) setWeapon(wi + ws);
    const w = W();
    gt.setStance(w as StanceName);
    gt.setRotor(w === 'rotor' && !projs.some((q) => q.kind === 'rotor'));
    // ---- stick -> wanted ground velocity (camera relative)
    const mx = C.moveX, my = C.moveY, mag = Math.min(1, Math.hypot(mx, my));
    let wx = 0, wz = 0;
    if (mag > 0.08) {
      const cy = Math.cos(A.yaw), sy = Math.sin(A.yaw);
      wx = sy * my - cy * mx; wz = cy * my + sy * mx;
      const l = Math.hypot(wx, wz) || 1; wx /= l; wz /= l;
    }
    // ---- jump / fly / land
    const hopHit = C.hit('hop'), hopDown = C.down('hop');
    if (grounded) {
      fuel = Math.min(TF.fly.fuel, fuel + dt * TF.fly.refill);
      if (hopHit && !busyLocked() && !grabbed) {
        grounded = false; vy = TF.jumpV; h = 0.05; holdFromGround = true; takeoffT = now; I.jumps++;
        if (gt.action && gt.action !== 'spinkick') gt.cancel();
        ctx.cue('whoosh', { dur: 0.4, gain: 0.6 });
        const g = v1.set(P.x, D.groundY(P.x, P.z), P.z);
        fx.dust(g, { radius: 10, count: 12, life: 0.8, color: 0xd9d2c4, height: 1.2 });
      }
    } else if (!flying && !dive) {
      if (!hopDown) holdFromGround = false;
      if ((holdFromGround && hopDown && now - takeoffT > TF.fly.hold) || (hopHit && now - takeoffT > 0.08)) takeOff();
    }
    if (flying) {
      const climb = hopDown ? 1 : 0, sink = C.down('brace') ? 1 : 0;
      fuel = Math.max(0, fuel - dt);
      const want = fuel <= 0 ? -8 : climb * TF.fly.climb - sink * TF.fly.sink + Math.sin(now * 2) * 0.6;
      vy += clamp(want - vy, -32 * dt, 32 * dt);
      for (const j of jets) j.setThrottle(0.45 + 0.55 * climb + (fuel <= 0 ? -0.3 : 0));
    } else if (dive) {
      dive.t += dt;
      // fly the dive: straight at the point, fast
      const g0 = D.groundY(P.x, P.z);
      v1.set(dive.to.x - P.x, dive.to.y - (g0 + h + 2), dive.to.z - P.z);
      const d = v1.length(); v1.normalize();
      gt.dash(v1.x * 58, v1.z * 58, 0.05);
      vy = v1.y * 58;
      const near = dive.e && D.live(dive.e) && dive.e.exposed ? D.closest(dive.e, v2.set(P.x, g0 + h + 2, P.z), v3) : Infinity;
      if (near < 8 || d < 5 || h <= 0.6 || dive.t > 2.5) diveImpact();
    } else if (!grounded) vy -= TF.gravity * dt;
    if (!grounded) {
      h += vy * dt;
      if (h >= TF.fly.ceiling) { h = TF.fly.ceiling; vy = Math.min(vy, 0); }
      if (h <= 0 && vy <= 0) land(-vy);
    }
    // ---- dash (round 5 integrator: F / X like every form, was V / L3 = the robots' STAND UP)
    if (C.hit('grab') || C.hit('dash')) {
      if (dashCd <= 0 && !busyLocked() && !grabbed) {
        let dx = wx, dz = wz;
        if (!dx && !dz) { const f = fw(); dx = -f.x; dz = -f.z; } // no stick: step back
        const sp = flying ? TF.dash.airSpeed : TF.dash.speed;
        if (gt.action && !LOCKED.has(gt.action)) gt.cancel();
        gt.dash(dx * sp, dz * sp, TF.dash.hold);
        dashT = 0.35; dashX = dx; dashZ = dz; invT = TF.dash.inv; dashCd = TF.dash.cd; I.dashes++;
        if (grounded) { grounded = false; vy = TF.dash.hop; h = 0.05; }
        ctx.cue('whoosh', { dur: 0.35, gain: 0.7 });
        const g = v1.set(P.x, D.groundY(P.x, P.z), P.z);
        fx.dust(g, { radius: 8, count: 10, life: 0.7, color: 0xd9d2c4, height: 1 });
        fx.ring(g, { ground: true, radius: 10, color: 0xffffff, life: 0.35, width: 1.4, intensity: 1.2 });
      } else D.buzz();
    }
    // ---- facing: strafe round a monster in reach on the ground; in the air face where the camera looks
    let face: number | null = null;
    if (flying || (!grounded && !dive)) face = A.yaw;
    else if (lungeE && lungeT > 0 && D.live(lungeE)) face = Math.atan2(lungeE.pos.x - P.x, lungeE.pos.z - P.z);
    else if (grounded) {
      const e = D.target(v1.set(P.x, P.y + 6, P.z), TF.face, v2);
      if (e) {
        const tx = v2.x - P.x, tz = v2.z - P.z, tl = Math.hypot(tx, tz) || 1;
        if (!(mag > 0.08 && (wx * tx + wz * tz) / tl < -0.35)) face = Math.atan2(tx, tz);
      }
      const a = gt.action;
      if (a === 'finisher' || a === 'slash') { const e2 = D.target(P, 45, v2); face = e2 ? Math.atan2(e2.pos.x - P.x, e2.pos.z - P.z) : null; }
    }
    if (grabbed) face = null;
    gt.setFace(face);
    // ---- movement
    if (flying) gt.setMove(wx * TF.fly.cap, wz * TF.fly.cap, TF.fly.cap, TF.fly.accel);
    else if (dive) gt.setMove(0, 0, 60, 0);
    else if (!grounded) gt.setMove(wx * TF.run, wz * TF.run, TF.run, TF.airAccel);
    else gt.setMove(wx * TF.run, wz * TF.run, TF.run, TF.accel);
    // lunge assist: close the gap to the monster in front during a melee move's wind-up
    if (lungeE && lungeT > 0 && D.live(lungeE) && lungeE.exposed && grounded) {
      const gap = D.closest(lungeE, v1.set(P.x, lungeE.pos.y + 6, P.z), v2) - TF.lunge.keep;
      if (gap > 0.5) { const dx = v2.x - P.x, dz = v2.z - P.z, l = Math.hypot(dx, dz) || 1, s = Math.min(TF.lunge.max, gap / 0.2); gt.dash(dx / l * s, dz / l * s, 0.04); }
    }
    // ---- guard (ground only; flying uses GUARD to go down)
    gt.guard(C.down('brace') && grounded && !flying && !grabbed);
    // ---- attacks
    // round 5 integrator: POWER (right click / LT) is the MEGA SPIN DOUBLE KICK; with ROTOR BLADES it is the wing-blade whirl
    // (game/index.ts titanPlay)
    const pHit = C.hit('fire'), pDown = C.down('fire'), kHit = C.hit('special') && w !== 'rotor';
    const chargeable = w === 'rotor' || w === 'shield' || w === 'blaster';
    if (pDown && chargeable && grounded) chargeT += dt; else if (!pDown) {
      if (chargeT >= TF.charge) queue = { k: 'charged', t: now };
      chargeT = 0;
    }
    if (pHit) queue = { k: 'punch', t: now };
    if (kHit) queue = { k: 'kick', t: now };
    if (queue && now - queue.t > 0.45) queue = null;
    if (queue) consume();
    // grabbing: hold the monster in the claw; slam it when the reach ends (KICK = throw)
    if (grabbed) {
      grabT += dt;
      if (!D.live(grabbed) || grabT > 2.4) grabbed = null;
      else {
        grabbed.held?.(0.3);
        const a = gt.action;
        if (a === 'grab' && gt.actionT > 0.4) start('gslam', true);
        else if (!a) start('gslam');
      }
    }
    // charge glow
    if (chargeT > 0.15) {
      const k = Math.min(1, chargeT / TF.charge);
      gt.extra = { glow: k };
      if (Math.floor(now * 12) !== Math.floor((now - dt) * 12)) {
        const at = w === 'blaster' ? gt.point('dragonMouth', v1) : w === 'rotor' ? gt.point('rotor', v1) : gt.point('shieldFace', v1);
        fx.glint(at, { size: 3 + 7 * k, color: k >= 1 ? 0xffffff : new THREE.Color(TITAN_WEAPONS[wi].color).getHex(), intensity: 2 + 2 * k, life: 0.12 });
      }
    } else gt.extra = {};
    // ---- the beam, the thrown parts, the rotor's whirr
    if (gt.action === 'beam' && gt.actionT > 0.22 && gt.actionT < 1.42) { beamTick -= dt; if (beamTick <= 0) { beamTick = 0.1; beamFire(); } } else beamTick = 0;
    projTick(dt);
    if (w === 'rotor' && gt.rotorReady) { whirrT -= dt; if (whirrT <= 0) { whirrT = 0.32; ctx.cue('whoosh', { dur: 0.3, gain: 0.22 }); } }
    // ---- body lean / bank: flight leans into the velocity, a dash leans into its direction
    const vel = gt.velocity, c = Math.cos(gt.heading), sn = Math.sin(gt.heading);
    const lfx = vel.x * sn + vel.y * c, lsx = vel.x * c - vel.y * sn; // forward, its-left
    let wl = 0, wb = 0;
    if (flying) { wl = clamp(lfx * 1.1, -14, 32); wb = clamp(-lsx * 0.9, -26, 26); }
    else if (dive) wl = 30;
    else if (dashT > 0) { const k = dashT / 0.35; wl = clamp((dashX * sn + dashZ * c) * 14, -10, 14) * k; wb = clamp(-(dashX * c - dashZ * sn) * 16, -16, 16) * k; }
    lean += (wl - lean) * Math.min(1, dt * 8); bank += (wb - bank) * Math.min(1, dt * 8);
    gt.setAir(h, vy, flying, lean, bank);
    // ---- tutorial cards (once each): mash PUNCH, fly, weapons
    flyTipT += dt;
    if (flyTipT > 7) D.tip('titanfly');
    if (flyTipT > 14) D.tip('titanweapon');
    // ---- tests / HUD
    I.weapon = w; I.weaponIdx = wi; I.weaponName = TITAN_WEAPONS[wi].name; I.punchWord = TITAN_WEAPONS[wi].punch; I.weaponColor = TITAN_WEAPONS[wi].color;
    I.fuel = fuel / TF.fly.fuel; I.flying = flying; I.air = h; I.grounded = grounded; I.dash = 1 - dashCd / TF.dash.cd; I.kick = 1 - kickCd / TF.kickCd;
    I.combo = comboNext; I.grabbing = !!grabbed; I.charge = Math.min(1, chargeT / TF.charge); I.diving = !!dive; I.speed = gt.groundSpeed;
  }

  /** the buffered press -> a move, when the giant is free or a combo move may be cut short */
  function consume(): void {
    if (!queue) return;
    const w = W(), a = gt.action, t = gt.actionT;
    const air = !grounded && !dive;
    const canCut = (m: MoveName | null): boolean => !!m && (COMBO.includes(m) || m.startsWith('rotor') || m === 'sbash' || m === 'sslam') && m !== 'spinkick' && m !== 'rotorThrow' && t >= (MOVES[m].hits[MOVES[m].hits.length - 1]?.t ?? 0) + 0.04;
    if (a === 'divekick' || a === 'gslam' || a === 'gthrow' || a === 'finisher' || a === 'slash' || a === 'counter') return;
    const k = queue.k;
    // ---- in the air
    if (air || flying) {
      if (k === 'charged') { queue = null; return; }
      if (w === 'blaster' && k === 'punch') { if (!a && gt.play('bolts')) queue = null; return; }
      if (flying || h > 6) { if (startDive()) queue = null; return; }
      if (!a || canCut(a)) { if (start('spinkick', !!a)) { queue = null; comboNext = 0; } }
      return;
    }
    // ---- KICK: the spin double kick; holding a monster: throw it
    if (k === 'kick') {
      if (grabbed) { if (start('gthrow', true)) queue = null; return; }
      if (kickCd > 0 && !a) { D.buzz(); queue = null; return; }
      if (!a || canCut(a)) { if (start('spinkick', !!a)) { queue = null; comboNext = 0; } }
      return;
    }
    // ---- charged
    if (k === 'charged') {
      if (a && !canCut(a)) return;
      const m: MoveName | null = w === 'rotor' ? (gt.rotorReady ? 'rotorThrow' : null) : w === 'shield' ? (projs.some((q) => q.kind === 'shield') ? null : 'sthrow') : w === 'blaster' ? 'beam' : null;
      if (m && start(m, !!a)) queue = null; else if (!m) queue = null;
      return;
    }
    // ---- PUNCH: dash + punch = spin kick
    if (dashT > 0.05 && (w !== 'blaster')) { if (!a || canCut(a)) { if (start('spinkick', !!a)) { queue = null; comboNext = 0; } } return; }
    if (w === 'fists' || (w === 'rotor' && !gt.rotorReady) || (w === 'shield' && projs.some((q) => q.kind === 'shield'))) {
      if (!a && now - lastEnd > TF.comboGap) comboNext = 0;
      if (a && !canCut(a)) return;
      const m = w === 'fists' ? COMBO[comboNext] : 'jab';
      if (m === 'spinkick' && kickCd > 0.3) return;
      if (start(m, !!a)) { queue = null; if (w === 'fists') comboNext = (comboNext + 1) % COMBO.length; }
      return;
    }
    if (w === 'rotor') {
      if (a && !canCut(a)) return;
      if (start(altR % 2 ? 'rotorB' : 'rotorA', !!a)) { altR++; queue = null; }
      return;
    }
    if (w === 'shield') {
      if (a && !canCut(a)) return;
      if (!a && now - lastEnd > TF.comboGap) altS = 0;
      if (start(altS % 2 ? 'sslam' : 'sbash', !!a)) { altS++; queue = null; }
      return;
    }
    if (w === 'claw') {
      if (grabbed) { if (a === 'grab' || !a) { if (start('gslam', true)) queue = null; } return; }
      if (a && !canCut(a)) return;
      if (start('grab', !!a)) queue = null;
      return;
    }
    if (w === 'blaster') {
      if (!a && gt.play('bolts')) queue = null;
    }
  }

  // ---------------------------------------------------------------- after the giant's update
  function post(dt: number): void {
    void dt;
    const P = p();
    P.y = D.groundY(P.x, P.z) + h;
  }

  // ---------------------------------------------------------------- hits
  function hit(hv: Extract<TitanEvent, { type: 'hit' }>): boolean {
    const m = hv.move;
    if (m === 'punch' || m === 'bash' || m === 'slash' || m === 'finisher' || m === 'ranged') return false;
    const P = p(), tag = hv.tag ?? m;
    const g = new THREE.Vector3(hv.at.x, D.groundY(hv.at.x, hv.at.z), hv.at.z);
    if (hv.shape === 'throw') {
      if (tag === 'throw') launch(m === 'rotorThrow' ? 'rotor' : 'shield');
      else if (tag === 'lift' && grabbed) knock2(grabbed, 6, 0.6, 1.2);
      else if (tag === 'gthrow' && grabbed) {
        const e = grabbed; grabbed = null;
        v2.copy(e.pos); v2.y += 5; v3.copy(fw());
        strike(e, v2, v3, TF.dmg.gthrow, 1.5, 2.6, 'gthrow');
        if (D.live(e)) { tossAt.delete(e); knock2(e, 44, 1.1, 1.5); }
        events.emit('cam.shake', { amount: 0.8, at: v2, distance: 0 }); ctx.cue('whoosh', { dur: 0.7 });
      }
      return true;
    }
    if (tag === 'land') {
      fx.ring(v2.set(P.x, D.groundY(P.x, P.z), P.z), { ground: true, radius: 18, color: 0xd8e2f0, life: 0.6, width: 2.4, intensity: 1.6 });
      fx.dust(v2, { radius: 12, count: 18, life: 1, color: 0xc9c0b1, height: 1.6 });
      events.emit('cam.shake', { amount: 0.6, at: v2, distance: 0 });
      for (const e of D.embers()) {
        if (!D.live(e) || !e.exposed) continue;
        if (D.closest(e, v3.set(P.x, e.pos.y + 4, P.z), v4) > hv.radius + 4) continue;
        strike(e, v4, v3.subVectors(v4, P), TF.dmg.land, hv.stagger, 1.4, 'land');
      }
      D.swarmBlast(v2, hv.radius);
      return true;
    }
    if (m === 'gslam') {
      // the claw drives the held monster into the ground: a quake under the claw
      fx.ring(g, { ground: true, radius: hv.radius + 12, color: 0xd8e2f0, life: 0.9, width: 5, intensity: 2.4 });
      fx.ring(g, { ground: true, radius: hv.radius, color: 0x3fd497, life: 0.7, width: 3.5, intensity: 3 });
      fx.dust(g, { radius: hv.radius * 0.8, count: 28, life: 1.2, color: 0xc9c0b1, height: 2 });
      fx.debris(g, { count: 30, speed: 24, size: 1.2, life: 1.8, color: 0x6a5f52 });
      events.emit('cam.shake', { amount: 1.2, at: g, distance: 0 }); events.emit('cam.hitstop', { frames: 5, at: g });
      ctx.cue('pl.slam', { size: 0.9 });
      const held = grabbed; grabbed = null;
      for (const e of D.embers()) {
        if (!D.live(e) || !e.exposed) continue;
        const d = D.closest(e, v2.set(hv.at.x, e.pos.y + 4, hv.at.z), v3);
        if (e !== held && d > hv.radius + 6) continue;
        strike(e, v3, v4.subVectors(v3, v2), e === held ? TF.dmg.gslam : TF.dmg.gslamArea, hv.stagger, 3, 'gslam');
      }
      D.swarmBlast(g, hv.radius + 4);
      return true;
    }
    // ---- reach hits (jab, bash, knee, kicks, rotor cuts, shield bash / slam / counter, the grab)
    const pad = tag === 'rotor' ? 3 : 6;
    let e = D.target(hv.at, hv.radius + pad, v2);
    if (!e) { v3.set(P.x + hv.dir.x * 12, hv.at.y, P.z + hv.dir.z * 12); e = D.target(v3, tag === 'kick1' || tag === 'kick2' ? 18 : 15, v2); }
    const pt = v2.clone();
    if (e) {
      // strike the flank at body height
      D.closest(e, v3.set(hv.at.x, Math.min(hv.at.y, e.pos.y + 6), hv.at.z), pt);
      const dir = new THREE.Vector3().subVectors(pt, P); dir.y *= 0.3;
      const dmg = (TF.dmg as Record<string, number>)[tag] ?? 100;
      if (tag === 'grab') {
        strike(e, pt, dir, dmg, 0, 1.8, 'grab');
        if (D.live(e)) { grabbed = e; grabT = 0; e.held?.(0.5); I.grabs++; fx.glint(pt, { size: 12, color: 0x8fffc8, intensity: 4, life: 0.25 }); ctx.cue('lock'); }
        return true;
      }
      strike(e, pt, dir, dmg, hv.stagger, tag === 'kick2' ? 3.4 : tag === 'rotor' ? 1.4 : 2.4, tag);
      const col = tag === 'rotor' ? 0xffd640 : tag === 'kbash' || tag === 'sbash' || tag === 'sslam' || tag === 'counter' ? 0xa585ff : tag === 'knee' ? 0xff9f1c : tag.startsWith('kick') ? 0xffd640 : 0xffffff;
      if (tag === 'rotor') {
        fx.sparks(pt, dir.clone().normalize().negate(), { count: 22, speed: 34, spread: 1.3, size: 0.32, life: 0.45, color: 0xfff1b8, color2: 0xffa020 });
        fx.ring(pt, { radius: 6, color: col, life: 0.25, width: 1.4, intensity: 2.4 });
      } else {
        fx.ring(pt, { radius: tag === 'kick2' ? 16 : 11, color: col, life: 0.4, width: 2, intensity: 3 });
        fx.glint(pt, { size: tag === 'kick2' ? 18 : 12, color: 0xffffff, intensity: 4, life: 0.2 });
        events.emit('cam.shake', { amount: tag === 'kick2' ? 1.3 : tag === 'sslam' || tag === 'counter' ? 0.9 : 0.55, at: pt, distance: 0 });
      }
      if (tag === 'kick1') events.emit('cam.hitstop', { frames: 3, at: pt });
      if (tag === 'kick2' || tag === 'counter' || tag === 'sslam') {
        // the big one: hit-stop, a shockwave, the monster flies back
        events.emit('cam.hitstop', { frames: tag === 'kick2' ? 6 : 4, at: pt });
        const gp = new THREE.Vector3(pt.x, D.groundY(pt.x, pt.z), pt.z);
        fx.ring(gp, { ground: true, radius: tag === 'kick2' ? 32 : 18, color: 0xfff1b8, life: 0.8, width: 4, intensity: 2.8 });
        fx.ring(v4.set(pt.x, pt.y, pt.z), { radius: tag === 'kick2' ? 22 : 12, color: 0xffffff, life: 0.45, width: 3, intensity: 3.5, normal: hv.dir.clone() });
        if (tag === 'kick2') { fx.post.flash(0.1, 0xfff4dc, 4); fx.post.radial(0.35, pt); ctx.cue('pl.slam', { size: 0.8 }); }
        if (D.live(e) && tag !== 'sslam') knock(e, fw(gt.heading).clone(), tag === 'kick2' ? 18 : 10, 0.8);
      }
    } else {
      ctx.cue('whoosh', { dur: 0.3, gain: 0.5 });
      if (tag === 'sslam' || tag === 'kick2') fx.ring(g, { ground: true, radius: 14, color: 0xd8e2f0, life: 0.5, width: 1.6, intensity: 1.4 });
    }
    if (tag === 'sslam') { fx.dust(g, { radius: 10, count: 16, life: 0.9, color: 0xc9c0b1, height: 1.4 }); fx.ring(g, { ground: true, radius: 16, color: 0xa585ff, life: 0.6, width: 3, intensity: 2.4 }); }
    D.swarmBlast(hv.at, hv.radius + 2);
    return true;
  }
  /** lift / throw a grabbed monster (no 3 s limit) */
  function knock2(e: EmberLike, dist: number, sec: number, down: number): void {
    if (!e.toss) return;
    const f = fw(gt.heading), c = Math.cos(e.yaw), sn = Math.sin(e.yaw);
    e.toss(f.x * dist, f.z * dist, (f.x * c - f.z * sn) >= 0 ? -1 : 1, sec, down);
    tossAt.set(e, now);
  }

  return {
    get weapon() { return W(); },
    get height() { return h; },
    get flying() { return flying; },
    tick, post, hit,
    dealt(amount, kind) {
      if (amount <= 0) return;
      const blaster = kind === 'bowcannon' || (kind === 'claw' && kindNow === 'blaster');
      if (blaster) I.dmgBlaster += amount; else I.dmgMelee += amount;
    },
    onHurt(at) {
      if (invT > 0) return 0;
      // SHIELD weapon: GUARD just before the hit = a perfect block and a counter bash at the attacker
      if (W() === 'shield' && grounded && guardPressT < 0.35 && !busyLocked()) {
        const P = p();
        gt.heading = Math.atan2(at.x - P.x, at.z - P.z);
        if (gt.play('counter', true)) {
          I.counters++;
          const s = gt.point('shieldFace', v1);
          fx.glint(s, { size: 16, color: 0xffffff, intensity: 5, life: 0.3 }); fx.ring(s, { radius: 14, color: 0xa585ff, life: 0.5, width: 3, intensity: 3 });
          events.emit('cam.hitstop', { frames: 3, at: s }); ctx.cue('pl.shell');
        }
        guardPressT = 9;
        return 0;
      }
      if (h > 12) return 0.25; // high in the air the monster's slams barely reach
      return 1;
    },
    canPower() { return grounded && !flying && !dive && !grabbed && h < 0.5; },
    reset() {
      now = 0; wi = 0; comboNext = 0; lastEnd = -9; queue = null; chargeT = 0; altR = altS = 0; kickCd = 0;
      h = 0; vy = 0; grounded = true; flying = false; fuel = TF.fly.fuel; holdFromGround = false;
      dashCd = 0; dashT = 0; invT = 0; lean = bank = 0; lungeE = null; lungeT = 0; grabbed = null; dive = null; guardPressT = 9;
      projs.length = 0; stopJets(); flyTipT = 0;
      gt.throwWing(null); gt.throwShield(null); gt.setRotor(false); gt.setStance('fists'); gt.setFace(null); gt.extra = {};
    },
    end() {
      projs.length = 0; stopJets(); grabbed = null; dive = null; flying = false; h = 0; vy = 0; grounded = true;
      gt.throwWing(null); gt.throwShield(null); gt.setRotor(false); gt.setStance(null); gt.setFace(null); gt.setAir(0, 0, false); gt.extra = {};
    },
  };
}
