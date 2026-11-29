/**
 * The level-1 loop (game + ui owner): phases start, approach, fight, call, build, chimera, strike, win, lose.
 * - Vehicle play: the player's machine with per-machine handling (accel, brake, turn radius, hop; Phoenix flies), the
 *   four AI machines (formation, standoff from the Ridgeback, fire in range, Behemoth digs, Phoenix repairs, Ladon
 *   hooks, Aspidochelone raises the shell on a slam), pooled projectiles (shots.ts), damage, disable and repair.
 * - R2: every ground machine is a capsule (bodies.ts); machines steer round each other, the Ridgeback and the
 *   level's solids, and a hard push-out after every move keeps bodies apart. The Phoenix flies over.
 * - R1: AI machines move near their start poses once LINK >= 80 % and the trench is dug; at the call every machine is
 *   boosted to its start pose (steering, no lerp through others), the consent keys turn by themselves, and the build
 *   starts when all five are parked (at most 5 s). Every build time comes from ctx.planInfo.
 * - R3: the build is live: hold J for covering fire from every gun module, K shell guard, the Ridgeback's attacks on
 *   the build wear CHIMERA's starting integrity (never below 200), 12 covering hits in a tell stagger it, Space taps.
 * createGame(ctx): GameLike. main.ts calls game.update(dt) once per fixed step.
 */
import * as THREE from 'three';
import { LEVEL, UNIT_ORDER, type WeaponKind, type GameLike, type GotoName, type LevelSolid, type MachineId, type MachineUnit, type Phase, type PlayCtx, type PlayState, type Site } from '../types';
import { GRAVITY, HANDLING, HOP_COOLDOWN, KEY_NAMES, RULES, SLOTS, SPECIAL, SPEED, WEAPON } from './rules';
import { botTick } from './bot';
import { createShots, type Shot } from './shots';
import { bodySeg, fitBodies, rectDepth, segSeg } from './bodies';
import { INFO } from './info';
import { buildGrid, findPath } from './nav';
import { resolveAim } from '../input/aim';
import { CHIMERA_WEAPONS, MACHINE_WEAPONS, SIGHTS } from '../ui/sights';
import { keyName, type PromptAction } from '../ui/prompts';

const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
const smooth = (u: number): number => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };

/** covering fire per gun module family (R3 a): seconds between shots, damage before the 60 % rule, projectile speed, lob */
const COVER: Record<string, { gap: number; damage: number; speed: number; lob: number }> = {
  'asp.gun': { gap: 0.55, damage: 11, speed: 120, lob: 0 },
  'beh.mortar': { gap: 0.9, damage: 12, speed: 60, lob: 16 },
  'phx.gun': { gap: 0.14, damage: 3, speed: 170, lob: 0 },
  'kit.mask': { gap: 0.2, damage: 4, speed: 150, lob: 0 },
  'kit.tail': { gap: 0.45, damage: 6, speed: 90, lob: 8 },
};
const COVER_DEFAULT = { gap: 0.5, damage: 6, speed: 120, lob: 0 };
const BUILD_HIT = 25, BUILD_FLOOR = 200, STAGGER_HITS = 12;
/** the call drive: target time to park everyone, hard limit (R1 b: 5 s or less), boost top speed (m/s; 0.92 m a step) */
const CALL_PARK = 2.4, CALL_MAX = 4.9, CALL_TOP = 62;
/** integrator (R1): Enter to the first CHIMERA step stays under 16 s: the drive ends by R1_LIMIT - the played build */
const R1_LIMIT = 15.85;
/** fixer 2: the call needs the player's machine within this distance (m) of its start pose */
const CALL_FAR = 120;
/** fixer 2: footprint guard pad (m, per side): -0.04 lets two footprints touch up to 0.08 m deep (R2 allows 0.10);
 *  some start poses sit closer than 0.1 m apart, and a positive pad kept the last machine from ever parking */
const GUARD_PAD = -0.04;

export function createGame(ctx: PlayCtx): GameLike {
  const { input, events, machines, level, ember, chimera, combine, hud, fxcam } = ctx;
  /** round 2 (R6, R11): the unified action state and the aim (main.ts sets both before the factories) */
  const controls = ctx.controls!, aim = ctx.aim!;
  let chimeraWeapon = 0;
  const units = machines.units;
  const site: Site = { pos: new THREE.Vector3(0, 0, 0), yaw: 0 };
  const rng = ctx.rng.fork('game');
  const bodies = fitBodies(ctx);
  let phase: Phase = 'start', time = 0, phaseTime = 0, active: MachineId = 'KITSUNE', link = 0, botOn = false, paused = false;
  let winCard = false;
  const winLines: string[] = ['', '', '', ''];
  let result: 'none' | 'win' | 'lose' = 'none', linkFull = false, damageTaken = 0, winTime = 0, muted = false;
  let checkpoint: GotoName = 'fight', strikeAt = 0, struck = false, pulses = 0, biteDone = false, keysTurned = 0, shellT = 0;
  let callStartT = 0, tellCancelled = false, skipArmed = false;
  const ck = { link: 0, trench: [false, false, false, false] };
  const fireCd: Record<MachineId, number> = { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 };
  const hopV: Record<MachineId, number> = { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 };
  const hopCd: Record<MachineId, number> = { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 };
  const coverCd: Record<string, number> = {};
  /** fixer 29 Nov: AI stuck detector. Every 2 s an AI unit that made under 2 m of progress while its goal is more than
   *  12 m away plans an A* route round the solids (nav.ts) and follows it (the Behemoth wedged in a barrier pocket after
   *  goto('fight') / a retry and never dug). Paths are planned only on a stuck event, never per frame. */
  const aiNav: Record<MachineId, { t: number; x: number; z: number; path: number[] | null; wp: number; age: number }> = {
    KITSUNE: { t: 0, x: 0, z: 0, path: null, wp: 0, age: 0 }, BEHEMOTH: { t: 0, x: 0, z: 0, path: null, wp: 0, age: 0 },
    LADON: { t: 0, x: 0, z: 0, path: null, wp: 0, age: 0 }, PHOENIX: { t: 0, x: 0, z: 0, path: null, wp: 0, age: 0 },
    ASPIDOCHELONE: { t: 0, x: 0, z: 0, path: null, wp: 0, age: 0 },
  };
  function aiRoute(u: MachineUnit, goalV: THREE.Vector3, dt: number): void {
    const n = aiNav[u.id], p = u.root.position;
    if (flying(u.id)) { n.path = null; return; }
    const far = Math.hypot(goalV.x - p.x, goalV.z - p.z);
    n.t += dt;
    if (n.t >= 2) {
      const moved = Math.hypot(p.x - n.x, p.z - n.z);
      if (!n.path && moved < 2 && far > 12) {
        buildGrid(level, bodies[u.id].r + 0.8, (sd) => !blocks(sd));
        n.path = findPath(p.x, p.z, goalV.x, goalV.z); n.wp = 0; n.age = 0;
      }
      n.t = 0; n.x = p.x; n.z = p.z;
    }
    if (!n.path) return;
    n.age += dt;
    while (n.wp < n.path.length / 2 - 1 && Math.hypot(n.path[n.wp * 2] - p.x, n.path[n.wp * 2 + 1] - p.z) < 4) n.wp++;
    const last = n.wp >= n.path.length / 2 - 1;
    // the route ends when the last waypoint is near, the real goal moved far from it, or after 25 s
    const ex = n.path[n.path.length - 2], ez = n.path[n.path.length - 1];
    if ((last && Math.hypot(ex - p.x, ez - p.z) < 5) || Math.hypot(ex - goalV.x, ez - goalV.z) > 20 || n.age > 25) { n.path = null; return; }
    goalV.set(n.path[n.wp * 2], 0, n.path[n.wp * 2 + 1]);
  }
  const call: Record<MachineId, { to: THREE.Vector3; toYaw: number; parked: boolean; prep: THREE.Vector3; path: number[]; wp: number }> = {} as never;
  for (const id of UNIT_ORDER) call[id] = { to: new THREE.Vector3(), toYaw: 0, parked: false, prep: new THREE.Vector3(), path: [], wp: 0 };
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), goal = new THREE.Vector3();
  const a1 = new THREE.Vector3(), b1 = new THREE.Vector3(), a2 = new THREE.Vector3(), b2 = new THREE.Vector3(), o1 = new THREE.Vector3(), o2 = new THREE.Vector3();
  const near: LevelSolid[] = [];
  const wagonSolids: LevelSolid[] = [];

  const shots = createShots(ctx, onShotHit);
  /** tests: window.__gameInfo (INFO: callDrive, enterToChimera, buildIntegrity, staggers, coverHits ...) */
  (globalThis as unknown as { __gameInfo?: typeof INFO }).__gameInfo = INFO;

  const st: PlayState = {
    phase, time: 0, phaseTime: 0, active, hp: { KITSUNE: 100, BEHEMOTH: 100, LADON: 100, PHOENIX: 100, ASPIDOCHELONE: 100 },
    disabled: [], link: 0, trench: 0,
    ember: { state: ember.state, heat: 0, coreOpen: 0, mode: 'hunt', pos: [0, 0, 0] },
    chimera: { integrity: chimera.integrity, active: false }, combine: { progress: 0, perfects: 0 },
    prompt: '', result: 'none', stats: { time: 0, perfects: 0, damageTaken: 0 }, bot: false, paused: false,
  };

  function setPhase(p: Phase): void {
    const prev = phase;
    phase = p; phaseTime = 0;
    events.emit('phase', { phase: p, prev });
  }
  const flying = (id: MachineId): boolean => id === 'PHOENIX' && (phase !== 'call' || units.PHOENIX.root.position.y - level.groundY(units.PHOENIX.root.position.x, units.PHOENIX.root.position.z) > 4);

  // ------------------------------------------------------------------ damage
  function damageUnit(u: MachineUnit, amount: number, at: THREE.Vector3): void {
    if (u.disabled || !u.inVehicle || amount <= 0) return;
    if (INFO.hop[u.id] >= RULES.dodgeHeight) return; // hopped clear
    const asp = units.ASPIDOCHELONE;
    if (shellT > 0 && !asp.disabled && u.root.position.distanceTo(asp.root.position) <= SPECIAL.shellRange) amount *= 0.5;
    u.hp = Math.max(0, u.hp - amount);
    damageTaken += amount;
    INFO.hurtAge = 0; INFO.hurtAmount = amount;
    events.emit('damage', { to: u.id, at, amount, hp: u.hp });
    if (u.hp <= 0) {
      u.disabled = true; u.speed = 0;
      events.emit('disabled', { id: u.id, at: u.root.position });
      hud.message(`${u.id} disabled: Phoenix can repair it (switch to it, then special)`, 2.5);
    }
  }
  function areaDamage(at: THREE.Vector3, radius: number, amount: number): void {
    if (phase === 'build') { buildAttack(at); return; }
    if (amount <= 0) return;
    if (phase === 'approach' || phase === 'fight' || phase === 'call') {
      for (const id of UNIT_ORDER) {
        const u = units[id];
        if (flying(id)) continue;
        const d = Math.hypot(u.root.position.x - at.x, u.root.position.z - at.z);
        if (d <= radius) damageUnit(u, amount, at);
      }
    } else if (phase === 'chimera' && chimera.active) {
      const d = Math.hypot(chimera.pos.x - at.x, chimera.pos.z - at.z);
      if (d <= radius + 8) {
        const a = chimera.bracing ? amount * 0.5 : amount;
        chimera.integrity = Math.max(0, chimera.integrity - a);
        damageTaken += a;
        INFO.hurtAge = 0; INFO.hurtAmount = a;
        events.emit('damage', { to: 'CHIMERA', at, amount: a, hp: chimera.integrity });
      }
    }
  }
  /** R3 c: a Ridgeback attack on the build site takes up to 25 from CHIMERA's starting integrity (never below 200) */
  function buildAttack(at: THREE.Vector3): void {
    if (tellCancelled) return;
    if (Math.hypot(at.x - site.pos.x, at.z - site.pos.z) > ctx.planInfo.site.radius + 24) return;
    const a = Math.min(BUILD_HIT * (INFO.guardT > 0 ? 0.5 : 1), INFO.buildIntegrity - BUILD_FLOOR);
    if (a <= 0) return;
    INFO.buildIntegrity -= a;
    damageTaken += a;
    INFO.hurtAge = 0; INFO.hurtAmount = a;
    events.emit('damage', { to: 'CHIMERA', at, amount: a, hp: INFO.buildIntegrity });
  }
  events.on('ember.breach', (e) => { areaDamage(e.at, e.radius, e.damage); if (phase === 'approach') setPhase('fight'); });
  events.on('ember.slam', (e) => areaDamage(e.at, e.radius, e.damage));
  events.on('ember.tell', (e) => {
    INFO.tellKind = e.kind; INFO.tellLeft = e.seconds;
    INFO.tellHits = 0; tellCancelled = false;
    // AI Aspidochelone raises the shell when a slam is coming and allies are near it
    if (e.kind === 'slam' && (phase === 'fight' || phase === 'approach') && active !== 'ASPIDOCHELONE') {
      const asp = units.ASPIDOCHELONE;
      if (!asp.disabled && asp.specialCd <= 0 && Math.hypot(asp.root.position.x - e.at.x, asp.root.position.z - e.at.z) < 60) special(asp);
    }
  });
  events.on('combine.tap', (e) => { INFO.tapResult = e.perfect ? 1 : -1; INFO.tapAge = 0; if (e.perfect) INFO.perfectT = 2; });

  // ------------------------------------------------------------------ weapons
  function dealToEmber(from: MachineId | 'CHIMERA', amount: number, at: THREE.Vector3): void {
    if (ember.state === 'dead') return;
    const core = ember.coreOpen > 0;
    ember.hit(amount, at, from);
    events.emit('hit', { from, at, amount, core });
    if (phase === 'approach' || phase === 'fight' || phase === 'call') {
      link = Math.min(1, link + (amount / RULES.linkDamage) * (core ? 2 : 1));
      if (link >= 1 && !linkFull) { linkFull = true; events.emit('link.full', { link }); hud.message('LINK full', 2); events.emit('ui', { kind: 'ready' }); }
      if (link >= ck.link + 0.25) ck.link = Math.floor(link * 4) / 4;
    }
  }
  function onShotHit(s: Shot, at: THREE.Vector3): void {
    if (s.kind === 1) {
      // covering fire (R3 a): counts as in the fight at 60 % (doubled for 2 s after a Perfect tap), adds heat
      ember.hit(s.damage, at, ownerOf(s.from));
      events.emit('hit', { from: ownerOf(s.from), at, amount: s.damage, core: ember.coreOpen > 0 });
      INFO.coverHits++;
      if (ember.state === 'tell' || ember.state === 'slam') {
        INFO.tellHits++;
        if (INFO.tellHits >= STAGGER_HITS && !tellCancelled) {
          tellCancelled = true; INFO.staggers++;
          const did = ember.stagger ? ember.stagger() : false;
          if (!did && !ember.stagger) events.emit('ember.stagger', { at: ember.pos, hits: INFO.tellHits });
          hud.message('STAGGERED', 1.2);
        }
      }
      return;
    }
    dealToEmber(s.from as MachineId | 'CHIMERA', s.damage, at);
  }
  const ownerOf = (key: string): MachineId => (machines.modules[key]?.unit ?? 'KITSUNE');

  function tryFire(u: MachineUnit): void {
    if (u.disabled || fireCd[u.id] > 0 || !ember.exposed || !u.inVehicle) return;
    const w = WEAPON[u.id];
    ember.aimPoint(v1);
    if (u.root.position.distanceTo(v1) > w.range) return;
    fireCd[u.id] = w.gap;
    u.muzzle(v2);
    events.emit('fire', { from: u.id, at: v2, to: v1, power: w.power });
    for (let i = 0; i < w.count; i++) {
      v3.set(v1.x + rng.gauss() * w.spread * 20, v1.y + rng.gauss() * w.spread * 12, v1.z + rng.gauss() * w.spread * 20);
      shots.spawn(u.id, 0, v2, v3, w.speed, w.damage, w.lob);
    }
  }
  /** R11: the player's weapon fires where the sight points, at any distance, any time (no auto-aim, no range gate).
   *  Melee reach (Ladon's crusher) still ends at its reach; arcing shells land on the sight's ground ring. */
  function fireAimed(u: MachineUnit): void {
    if (u.disabled || fireCd[u.id] > 0 || !u.inVehicle) return;
    const w = WEAPON[u.id], S = SIGHTS[MACHINE_WEAPONS[u.id][0]];
    fireCd[u.id] = w.gap;
    u.muzzle(v2);
    v1.copy(aim.point);
    const d = v2.distanceTo(v1);
    if (S.reach > 0 && d > S.reach) v1.sub(v2).multiplyScalar(S.reach / d).add(v2);
    aim.spread = Math.min(S.spreadMax, aim.spread + S.spreadMax * 0.12);
    events.emit('fire', { from: u.id, at: v2, to: v1, power: w.power });
    const sp = Math.max(S.spread0, aim.spread) * Math.min(d, 400);
    for (let i = 0; i < w.count; i++) {
      v3.set(v1.x + rng.gauss() * sp, v1.y + rng.gauss() * sp * 0.6, v1.z + rng.gauss() * sp);
      shots.spawn(u.id, 0, v2, v3, w.speed, w.damage, w.lob);
    }
  }
  function nearestMarker(u: MachineUnit): number {
    let best = -1, bd = Infinity;
    for (let i = 0; i < level.trench.length; i++) {
      const s = level.trench[i];
      if (s.done) continue;
      const d = Math.hypot(s.pos.x - u.root.position.x, s.pos.z - u.root.position.z);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  function special(u: MachineUnit): void {
    if (u.disabled || u.specialCd > 0) return;
    const p = u.root.position;
    const mine = u.id === active && (phase === 'fight' || phase === 'approach' || phase === 'call');
    switch (u.id) {
      case 'KITSUNE': {
        u.specialCd = u.specialMax;
        if (mine) {
          // R11: rockets locked by the lock box curve onto the Ridgeback; the rest fly straight at the sight
          const locked = aim.lock.count;
          events.emit('special', { id: u.id, kind: 'salvo', at: p, to: aim.point });
          u.muzzle(v2); v2.y += 1.2;
          ember.aimPoint(o1);
          for (let i = 0; i < SPECIAL.salvoCount; i++) {
            const a = (i - 4) * 0.5;
            if (i < locked && ember.exposed) {
              v3.set(o1.x + Math.cos(a * 1.7) * 3 * Math.sign(a || 1), o1.y + 2 + (i % 3), o1.z + Math.sin(a * 1.3) * 3);
              shots.spawn(u.id, 0, v2, v3, 70 + i * 3, SPECIAL.salvoDamage / SPECIAL.salvoCount, 6 + (i % 3) * 3);
            } else {
              v3.set(aim.point.x + (i - 4) * 1.2, aim.point.y + (i % 3) * 0.6, aim.point.z + (i - 4) * 0.4);
              shots.spawn(u.id, 0, v2, v3, 80 + i * 2, SPECIAL.salvoDamage / SPECIAL.salvoCount, 0);
            }
          }
          aim.lock.count = 0; aim.lock.t = 0;
          break;
        }
        ember.aimPoint(v1);
        events.emit('special', { id: u.id, kind: 'salvo', at: p, to: v1 });
        if (ember.exposed && p.distanceTo(v1) <= SPECIAL.salvoRange) {
          u.muzzle(v2); v2.y += 1.2;
          for (let i = 0; i < SPECIAL.salvoCount; i++) {
            const a = (i - 4) * 0.5;
            v3.set(v1.x + Math.cos(a * 1.7) * 3 * Math.sign(a || 1), v1.y + 2 + (i % 3), v1.z + Math.sin(a * 1.3) * 3);
            shots.spawn(u.id, 0, v2, v3, 70 + i * 3, SPECIAL.salvoDamage / SPECIAL.salvoCount, 6 + (i % 3) * 3);
          }
        }
        break;
      }
      case 'BEHEMOTH':
        u.specialCd = u.specialMax;
        events.emit('special', { id: u.id, kind: 'ram', at: p });
        if (ember.exposed && Math.hypot(ember.pos.x - p.x, ember.pos.z - p.z) <= SPECIAL.ramRange + 10) dealToEmber(u.id, SPECIAL.ramDamage, ember.aimPoint(v1));
        break;
      case 'LADON':
        if (mine) {
          // R11: the hook goes where the sight is; it holds only on the Ridgeback within cable reach (the line sight
          // is solid then). A miss costs a short cooldown.
          if (aim.holds && ember.exposed) {
            u.specialCd = u.specialMax;
            ember.pin(SPECIAL.hookPin);
            events.emit('special', { id: u.id, kind: 'hook', at: p, to: aim.point });
          } else {
            u.specialCd = 3;
            u.muzzle(v2);
            v1.subVectors(aim.point, v2); const dd = v1.length();
            v1.multiplyScalar(Math.min(dd, SIGHTS.hook.reach) / Math.max(1e-3, dd)).add(v2);
            events.emit('special', { id: u.id, kind: 'hook', at: p, to: v1 });
            hud.message(dd > SIGHTS.hook.reach ? 'Hook: out of cable' : 'Hook: no grip there', 1.2);
          }
          break;
        }
        if (!ember.exposed || Math.hypot(ember.pos.x - p.x, ember.pos.z - p.z) > SPECIAL.hookRange) return;
        u.specialCd = u.specialMax;
        ember.pin(SPECIAL.hookPin);
        events.emit('special', { id: u.id, kind: 'hook', at: p, to: ember.aimPoint(v1) });
        break;
      case 'PHOENIX': {
        let best: MachineUnit | null = null, bestScore = -1;
        for (const id of UNIT_ORDER) {
          const o = units[id];
          if (o === u || !o.inVehicle || o.hp >= o.maxHp) continue;
          if (o.root.position.distanceTo(p) > SPECIAL.droneRange) continue;
          const score = (o.disabled ? 200 : 0) + (o.maxHp - o.hp);
          if (score > bestScore) { bestScore = score; best = o; }
        }
        if (!best) { if (u.id === active) hud.message('No damaged machine in range', 1.2); return; }
        u.specialCd = u.specialMax;
        const revived = best.disabled;
        best.hp = revived ? SPECIAL.droneRevive : Math.min(best.maxHp, best.hp + SPECIAL.droneHeal);
        best.disabled = false;
        events.emit('special', { id: u.id, kind: 'drones', at: p, to: best.root.position });
        events.emit('repair', { from: u.id, to: best.id, at: best.root.position, revived });
        break;
      }
      case 'ASPIDOCHELONE':
        u.specialCd = u.specialMax;
        shellT = SPECIAL.shellTime;
        events.emit('special', { id: u.id, kind: 'shell', at: p });
        break;
    }
  }

  // ------------------------------------------------------------------ movement and contact (R2)
  function rideY(u: MachineUnit): number {
    const p = u.root.position;
    let y = level.groundY(p.x, p.z) + INFO.hop[u.id];
    if (u.id === 'PHOENIX' && phase !== 'call' && phase !== 'build') y += RULES.phoenixAlt;
    return y;
  }
  /** integrator 28 Nov (R2): a ground machine rides on the HIGHEST ground under its footprint (and a little ahead of it),
   *  so it bridges the trench cut and rides up over the berm instead of sinking its corners into them. It rises at most
   *  0.35 m and settles at most 0.3 m per 1/60 s beyond what the ground under it forces. */
  const rideAt: Record<MachineId, number> = { KITSUNE: NaN, BEHEMOTH: NaN, LADON: NaN, PHOENIX: NaN, ASPIDOCHELONE: NaN };
  function footY(u: MachineUnit, ahead: number): number {
    const b = bodies[u.id], p = u.root.position, s = Math.sin(u.yaw), c = Math.cos(u.yaw);
    // the capsule radius is 0.92 x the half width + 0.3: undo that for the real box footprint, plus a margin
    const hw0 = (b.r - 0.3) / 0.92, hw = hw0 + 0.35, hlen = b.hl + hw0 + 0.35;
    let m = -Infinity, lo = Infinity;
    for (let i = -4; i <= 4; i++) {
      const lz = b.cz + (i / 4) * hlen + ahead;
      for (let j = -2; j <= 2; j++) {
        const lx = b.cx + (j / 2) * hw;
        const g = level.groundY(p.x + lx * c + lz * s, p.z - lx * s + lz * c);
        if (g > m) m = g;
        if (g < lo) lo = g;
      }
    }
    // on uneven ground (berm crest, trench rim) ride a little higher: the crest can fall between two samples
    return m + 0.18 * Math.min(1, (m - lo) / 0.5);
  }
  function groundRide(u: MachineUnit): number {
    const now = footY(u, 0);
    const fwd = u.speed > 0.5 ? footY(u, Math.min(6, u.speed * 0.12)) : now;
    const prev = rideAt[u.id];
    let y = Number.isFinite(prev) && Math.abs(prev - now) < 6 ? prev + clamp(Math.max(now, fwd) - prev, -0.3, 0.35) : now;
    if (y < now) y = now;
    rideAt[u.id] = y;
    return y;
  }
  function place(u: MachineUnit): void {
    level.clampToArena(u.root.position);
    if (u.id !== 'PHOENIX') u.root.position.y = groundRide(u) + INFO.hop[u.id];
    else if (phase !== 'call') u.root.position.y = rideY(u);
    u.root.rotation.set(0, u.yaw, 0);
  }
  function hopTick(u: MachineUnit, dt: number): void {
    hopCd[u.id] = Math.max(0, hopCd[u.id] - dt);
    if (INFO.hop[u.id] > 0 || hopV[u.id] > 0) {
      INFO.hop[u.id] += hopV[u.id] * dt;
      hopV[u.id] -= GRAVITY * dt;
      if (INFO.hop[u.id] <= 0) { INFO.hop[u.id] = 0; hopV[u.id] = 0; }
    }
  }
  function solidsNear(x: number, z: number, range: number): LevelSolid[] {
    if (level.solidsNear) { level.solidsNear(x, z, range, near); return near; }
    near.length = 0;
    if (level.solids) { for (const s of level.solids) if (s.active && Math.hypot(s.x - x, s.z - z) < range + s.r) near.push(s); return near; }
    // fallback: the wagons as three circles each
    if (!wagonSolids.length) for (let i = 0; i < level.wagons.length * 3; i++) wagonSolids.push({ x: 0, z: 0, r: 2.4, h: 4, kind: 'wagon', active: true });
    for (let i = 0; i < level.wagons.length; i++) {
      const w = level.wagons[i];
      for (let k = 0; k < 3; k++) {
        const s = wagonSolids[i * 3 + k];
        s.x = w.pos.x + Math.sin(w.yaw) * (k - 1) * 4.8; s.z = w.pos.z + Math.cos(w.yaw) * (k - 1) * 4.8; s.active = w.alive;
        if (s.active && Math.hypot(s.x - x, s.z - z) < range + s.r) near.push(s);
      }
    }
    return near;
  }
  /** a solid blocks this unit now? (in the call the berm is skipped inside the build site: the drive crosses it) */
  const blocks = (s: LevelSolid): boolean => !(phase === 'call' && s.kind === 'berm');
  /** avoidance for unit u heading along the unit vector (gx, gz): for every body, the Ridgeback and solid ahead of it,
   *  a slide along it (the side nearer the goal) plus a little push away; capped. Written into out (x, z). */
  let avoidSide = 1;
  function avoidAdd(out: THREE.Vector3, nx: number, nz: number, s: number, gx: number, gz: number): void {
    if (s <= 0) return;
    const ahead = -(nx * gx + nz * gz);
    if (ahead < -0.25) return; // behind me: ignore
    let tx = -nz, tz = nx;
    const tg = tx * gx + tz * gz;
    if (tg < -0.05 || (Math.abs(tg) <= 0.05 && avoidSide < 0)) { tx = -tx; tz = -tz; }
    const w = s * (0.4 + 0.6 * Math.max(0, ahead));
    out.x += (tx + nx * 0.45) * w; out.z += (tz + nz * 0.45) * w;
  }
  function avoid(u: MachineUnit, gx: number, gz: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(0, 0, 0);
    if (flying(u.id)) return out;
    avoidSide = UNIT_ORDER.indexOf(u.id) % 2 ? 1 : -1;
    const b = bodies[u.id], p = u.root.position;
    bodySeg(b, p.x, p.z, u.yaw, a1, b1);
    for (const id of UNIT_ORDER) {
      if (id === u.id || flying(id)) continue;
      const o = units[id], ob = bodies[id];
      if (!o.inVehicle) continue;
      bodySeg(ob, o.root.position.x, o.root.position.z, o.yaw, a2, b2);
      const d = segSeg(a1.x, a1.z, b1.x, b1.z, a2.x, a2.z, b2.x, b2.z, o1, o2);
      const room = b.r + ob.r + 6;
      if (d < room && d > 1e-4) avoidAdd(out, (o1.x - o2.x) / d, (o1.z - o2.z) / d, (room - d) / 6, gx, gz);
    }
    if (ember.exposed) {
      const s = Math.sin(ember.yaw), c = Math.cos(ember.yaw);
      const d = segSeg(a1.x, a1.z, b1.x, b1.z, ember.pos.x - s * 11, ember.pos.z - c * 11, ember.pos.x + s * 11, ember.pos.z + c * 11, o1, o2);
      const room = b.r + 7 + 10;
      if (d < room && d > 1e-4) avoidAdd(out, (o1.x - o2.x) / d, (o1.z - o2.z) / d, 1.5 * (room - d) / 10, gx, gz);
    }
    for (const sd of solidsNear(p.x, p.z, b.reach + 6)) {
      if (!blocks(sd)) continue;
      const d = segSeg(a1.x, a1.z, b1.x, b1.z, sd.x, sd.z, sd.x, sd.z, o1, o2);
      const room = b.r + sd.r + 4;
      if (d < room && d > 1e-4) avoidAdd(out, (o1.x - o2.x) / d, (o1.z - o2.z) / d, (room - d) / 4, gx, gz);
    }
    const l = Math.hypot(out.x, out.z);
    if (l > 1.6) out.multiplyScalar(1.6 / l);
    return out;
  }
  /** hard push-out: no two ground machines, no machine and a solid, overlap after the move (two passes) */
  function resolveContacts(): void {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < UNIT_ORDER.length; i++) {
        const ui = units[UNIT_ORDER[i]];
        if (!ui.inVehicle || flying(ui.id)) continue;
        const bi = bodies[ui.id];
        for (let j = i + 1; j < UNIT_ORDER.length; j++) {
          const uj = units[UNIT_ORDER[j]];
          if (!uj.inVehicle || flying(uj.id)) continue;
          const bj = bodies[uj.id];
          bodySeg(bi, ui.root.position.x, ui.root.position.z, ui.yaw, a1, b1);
          bodySeg(bj, uj.root.position.x, uj.root.position.z, uj.yaw, a2, b2);
          const d = segSeg(a1.x, a1.z, b1.x, b1.z, a2.x, a2.z, b2.x, b2.z, o1, o2);
          const over = bi.r + bj.r - d;
          if (over <= 0) continue;
          let nx = o1.x - o2.x, nz = o1.z - o2.z;
          const n = Math.hypot(nx, nz);
          if (n < 1e-4) { nx = 1; nz = 0; } else { nx /= n; nz /= n; }
          // a parked machine (call) or the player's machine gives way less
          const pi = phase === 'call' && call[ui.id].parked, pj = phase === 'call' && call[uj.id].parked;
          let wi = 0.5;
          if (pi && !pj) wi = 0; else if (pj && !pi) wi = 1;
          else if (phase !== 'call') wi = ui.id === active ? 0.25 : uj.id === active ? 0.75 : 0.5;
          const ov = phase === 'call' ? Math.min(over, 0.3) : over;
          ui.root.position.x += nx * ov * wi; ui.root.position.z += nz * ov * wi;
          uj.root.position.x -= nx * ov * (1 - wi); uj.root.position.z -= nz * ov * (1 - wi);
        }
        // the Ridgeback's body (only while it is up), smooth push (a breach under a machine throws it, see damage)
        if (ember.exposed && ember.state !== 'dead') {
          const s = Math.sin(ember.yaw), c = Math.cos(ember.yaw);
          bodySeg(bi, ui.root.position.x, ui.root.position.z, ui.yaw, a1, b1);
          const d = segSeg(a1.x, a1.z, b1.x, b1.z, ember.pos.x - s * 11, ember.pos.z - c * 11, ember.pos.x + s * 11, ember.pos.z + c * 11, o1, o2);
          const over = bi.r + 6.5 - d;
          if (over > 0) {
            const nx = (o1.x - o2.x) / Math.max(1e-4, d), nz = (o1.z - o2.z) / Math.max(1e-4, d);
            const m = Math.min(over, 0.9);
            ui.root.position.x += nx * m; ui.root.position.z += nz * m;
          }
        }
        for (const sd of solidsNear(ui.root.position.x, ui.root.position.z, bi.reach + 2)) {
          if (!blocks(sd)) continue;
          bodySeg(bi, ui.root.position.x, ui.root.position.z, ui.yaw, a1, b1);
          const d = segSeg(a1.x, a1.z, b1.x, b1.z, sd.x, sd.z, sd.x, sd.z, o1, o2);
          const over = bi.r + sd.r - d;
          if (over > 0) {
            const nx = (o1.x - o2.x) / Math.max(1e-4, d), nz = (o1.z - o2.z) / Math.max(1e-4, d);
            const mm = Math.min(over, phase === 'call' ? 0.25 : 1);
            ui.root.position.x += nx * mm; ui.root.position.z += nz * mm;
          }
        }
      }
    }
  }
  /** AI steering toward a goal with avoidance (R2). Returns the distance left. */
  function steer(u: MachineUnit, target: THREE.Vector3, dt: number, maxSpeed = SPEED[u.id], turnRate = RULES.aiTurnRate): number {
    const p = u.root.position;
    let dx = target.x - p.x, dz = target.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.5) { u.speed *= Math.exp(-dt * 6); return d; }
    dx /= d; dz /= d;
    avoid(u, dx, dz, v3);
    dx += v3.x; dz += v3.z;
    const diff = wrap(Math.atan2(dx, dz) - u.yaw);
    const h = HANDLING[u.id];
    const turn = Math.min(turnRate, h.turn * 1.15) * dt;
    u.yaw = wrap(u.yaw + clamp(diff, -turn, turn));
    const face = Math.max(0, Math.cos(diff));
    const want = Math.min(maxSpeed, d * 0.9) * face * face;
    u.speed += clamp(want - u.speed, -h.brake * dt, h.accel * 1.3 * dt);
    p.x += Math.sin(u.yaw) * u.speed * dt;
    p.z += Math.cos(u.yaw) * u.speed * dt;
    return d;
  }
  /** push a goal out of the Ridgeback's reach (standoff while it is up, flee a tell) */
  function safeGoal(out: THREE.Vector3, standoff: number = RULES.standoff): THREE.Vector3 {
    if (ember.exposed) pushOut(out, ember.pos, ember.state === 'slam' ? RULES.slamFlee : standoff);
    if (ember.state === 'tell') pushOut(out, ember.target, RULES.tellFlee);
    return out;
  }
  function pushOut(out: THREE.Vector3, c: THREE.Vector3, r: number): void {
    const dx = out.x - c.x, dz = out.z - c.z, d = Math.hypot(dx, dz);
    if (d >= r) return;
    if (d < 0.01) { out.x = c.x + r; return; }
    out.x = c.x + (dx / d) * r; out.z = c.z + (dz / d) * r;
  }
  function slotOf(i: number, out: THREE.Vector3): THREE.Vector3 {
    const L = units[active];
    const [lx, lz] = SLOTS[i];
    const c = Math.cos(L.yaw), s = Math.sin(L.yaw);
    return out.set(L.root.position.x + lx * c + lz * s, 0, L.root.position.z - lx * s + lz * c);
  }
  function aiUnit(u: MachineUnit, slot: number, dt: number): void {
    if (u.disabled) { u.speed *= Math.exp(-dt * 4); return; }
    slotOf(slot, goal);
    let standoff: number = RULES.standoff;
    if (INFO.prepos) {
      // R1 b: LINK >= 80 % and the trench dug: wait near my start pose
      goal.copy(call[u.id].prep);
    }
    if (u.id === 'BEHEMOTH' && phase === 'fight' && level.trenchDone < 4) {
      const i = nearestMarker(u);
      if (i >= 0) {
        const s = level.trench[i];
        goal.copy(s.pos);
        if (Math.hypot(s.pos.x - u.root.position.x, s.pos.z - u.root.position.z) <= LEVEL.digRange && !(ember.state === 'tell' && ember.target.distanceTo(u.root.position) < RULES.tellFlee)) {
          u.speed *= Math.exp(-dt * 6);
          level.dig(s.side, dt);
          tryFire(u);
          return;
        }
      }
    }
    if (u.id === 'PHOENIX' && u.specialCd <= 0) {
      for (const id of UNIT_ORDER) {
        const o = units[id];
        if (o !== u && (o.disabled || o.hp < 60)) { goal.copy(o.root.position); if (o.root.position.distanceTo(u.root.position) < SPECIAL.droneRange * 0.5) special(u); break; }
      }
    }
    if (u.id === 'LADON') { standoff = RULES.ladonStandoff; if (ember.exposed) special(u); }
    if (u.id === 'KITSUNE' && ember.exposed) special(u);
    if (u.id === 'ASPIDOCHELONE' && ember.exposed && ember.state === 'slam') special(u);
    if (u.id === 'BEHEMOTH' && ember.exposed && Math.hypot(ember.pos.x - u.root.position.x, ember.pos.z - u.root.position.z) < SPECIAL.ramRange + 8) special(u);
    safeGoal(goal, standoff);
    v2.copy(u.root.position);
    safeGoal(v2, standoff);
    if (v2.distanceToSquared(u.root.position) > 0.01) goal.copy(v2);
    aiRoute(u, goal, dt);
    steer(u, goal, dt);
    tryFire(u);
  }
  /** R6: movement relative to the camera. The stick / keys say where to go; the machine turns toward it at its own
   *  turn rate (and turn radius at speed) and drives at its own speed; pushing back past about 140 degrees backs up. */
  function playerUnit(u: MachineUnit, dt: number): void {
    if (u.disabled) { u.speed *= Math.exp(-dt * 4); return; }
    const h = HANDLING[u.id];
    const mx = controls.moveX, my = controls.moveY, mag = Math.min(1, Math.hypot(mx, my));
    let want = 0, diff = 0;
    if (mag > 0.08) {
      const cy = Math.cos(aim.yaw), sy = Math.sin(aim.yaw);
      // camera forward (sin, cos), right (-cos, sin)
      const wx = sy * my - cy * mx, wz = cy * my + sy * mx;
      diff = wrap(Math.atan2(wx, wz) - u.yaw);
      if (Math.abs(diff) > 2.45 && u.speed < 2) { want = -mag * SPEED[u.id] * h.reverse; diff = wrap(diff - Math.PI); }
      else want = mag * SPEED[u.id] * Math.max(0.15, Math.cos(Math.min(Math.abs(diff), 1.5)));
    }
    const speeding = want !== 0 && Math.sign(want) === Math.sign(u.speed || want) && Math.abs(want) > Math.abs(u.speed);
    const rate = speeding ? h.accel : (want === 0 ? h.brake * 0.45 : h.brake);
    u.speed += clamp(want - u.speed, -rate * dt, rate * dt);
    let tr = h.turn;
    if (h.radius > 0) tr = Math.min(h.turn, Math.max(h.turn * 0.45, Math.abs(u.speed) / h.radius));
    if (mag > 0.08) u.yaw = wrap(u.yaw + clamp(diff, -tr * dt, tr * dt));
    u.root.position.x += Math.sin(u.yaw) * u.speed * dt;
    u.root.position.z += Math.cos(u.yaw) * u.speed * dt;
    if (controls.hit('hop') && hopCd[u.id] <= 0 && INFO.hop[u.id] <= 0) { hopV[u.id] = h.hop; hopCd[u.id] = HOP_COOLDOWN; events.emit('ui', { kind: 'tick' }); }
    if (controls.down('fire')) fireAimed(u);
    if (u.id === 'BEHEMOTH') {
      const i = nearestMarker(u);
      const s = i >= 0 ? level.trench[i] : null;
      const nearM = s && Math.hypot(s.pos.x - u.root.position.x, s.pos.z - u.root.position.z) <= LEVEL.digRange;
      if (nearM && s && (controls.down('special') || controls.down('grab'))) { level.dig(s.side, dt); u.speed *= Math.exp(-dt * 8); }
      else if (controls.hit('special')) special(u);
    } else if (controls.hit('special')) special(u);
  }

  // ------------------------------------------------------------------ phases
  function placeArrowhead(cx: number, cz: number): void {
    const off: Record<MachineId, [number, number]> = { KITSUNE: [0, 14], BEHEMOTH: [-17, 0], LADON: [17, 0], PHOENIX: [-32, -14], ASPIDOCHELONE: [32, -14] };
    for (const id of UNIT_ORDER) {
      const u = units[id];
      u.root.position.set(cx + off[id][0], 0, cz + off[id][1]);
      u.yaw = 0; u.speed = 0; INFO.hop[id] = 0; hopV[id] = 0; hopCd[id] = 0;
      place(u);
    }
  }
  function computeCallPoses(): void {
    for (const id of UNIT_ORDER) {
      const c = call[id];
      c.toYaw = combine.startPose(id, site, c.to);
      // where the AI waits once LINK passes 80 %: a little further out than the start pose, inside the clear site
      const dx = c.to.x - site.pos.x, dz = c.to.z - site.pos.z, d = Math.hypot(dx, dz) || 1;
      const clearR = level.siteClear?.r ?? ctx.planInfo.site.radius;
      const out = clamp(clearR - d - 4, 0, 10);
      c.prep.set(c.to.x + (dx / d) * out, 0, c.to.z + (dz / d) * out);
    }
  }
  function resetAll(): void {
    level.reset(); machines.reset(); ember.reset(); chimera.reset(); combine.reset(); hud.reset(); fxcam.reset(); shots.reset();
    ctx.fx.reset('play'); ctx.director.release(); ctx.director.reset();
    winCard = false;
    link = 0; linkFull = false; damageTaken = 0; result = 'none'; struck = false; pulses = 0; shellT = 0;
    INFO.guardT = 0; INFO.guardCd = 0; INFO.perfectT = 0; INFO.buildIntegrity = 300; INFO.coverHits = 0; INFO.tellHits = 0; INFO.staggers = 0;
    INFO.tapResult = 0; INFO.tapAge = 9; INFO.prepos = false; INFO.hurtAge = 9; INFO.tellKind = ''; INFO.tellLeft = 0;
    for (const id of UNIT_ORDER) { fireCd[id] = 0; const n = aiNav[id]; n.t = 0; n.path = null; n.wp = 0; n.age = 0; }
    for (const k in coverCd) coverCd[k] = 0;
    active = 'KITSUNE'; chimeraWeapon = 0; aim.lockOn = false;
    placeArrowhead(LEVEL.start[0], LEVEL.start[2]);
    computeCallPoses();
    fxcam.chase(units[active].root, 'vehicle');
    hud.card(null);
  }
  /** fixer 2: the player's machine is too far from its start pose to make the call drive in time */
  function callFar(): boolean {
    const p = units[active].root.position, c = call[active].to;
    return !units[active].disabled && Math.hypot(p.x - c.x, p.z - c.z) > CALL_FAR;
  }
  function enterCall(): void {
    setPhase('call');
    callStartT = time;
    INFO.callDrive = -1; INFO.enterToChimera = -1;
    for (const k in INFO.parkAt) delete INFO.parkAt[k];
    events.emit('combine.call', { site: site.pos });
    events.emit('ui', { kind: 'ready' });
    keysTurned = 0;
    computeCallPoses();
    for (const id of UNIT_ORDER) {
      const u = units[id], c = call[id];
      if (u.disabled) { u.disabled = false; u.hp = Math.max(u.hp, 50); }
      c.parked = false;
      INFO.hop[id] = 0; hopV[id] = 0;
      // a route round the level's solids (the Phoenix flies straight over)
      c.wp = 0;
      if (id === 'PHOENIX') c.path = [c.to.x, c.to.z];
      else { buildGrid(level, bodies[id].r + 0.6, (sd) => sd.kind === 'berm'); c.path = findPath(u.root.position.x, u.root.position.z, c.to.x, c.to.z); }
      const d = Math.hypot(c.to.x - u.root.position.x, c.to.z - u.root.position.z);
      events.emit('call.boost', { id, from: u.root.position, to: c.to, seconds: Math.min(CALL_PARK, Math.max(0.8, d / CALL_TOP)) });
    }
  }
  /** R1 b + R2: every machine is boosted to its start pose, steering round the others; the Phoenix flies over */
  const callPrev = UNIT_ORDER.map(() => new THREE.Vector3());
  const callPrevYaw = UNIT_ORDER.map(() => 0);
  /** fixer 2 (R2): the hard footprint guard of the call drive. The capsules sit inside the footprints, so two machines
   *  whose paths crossed could still put a corner 1.09 m into each other (scenario C). After every move, a pair of
   *  ground machines whose oriented footprints overlap is pulled apart by undoing the move of the one that was closing
   *  in faster (a parked machine never gives way): it stops for that tick and steers round next tick. */
  /** unit index k's footprint overlaps any other ground machine's now */
  function overlapsAny(k: number): boolean {
    const uk = units[UNIT_ORDER[k]], pk = uk.root.position;
    for (let j = 0; j < UNIT_ORDER.length; j++) {
      if (j === k) continue;
      const uj = units[UNIT_ORDER[j]];
      if (!uj.inVehicle || flying(uj.id)) continue;
      if (rectDepth(bodies[uk.id], pk.x, pk.z, uk.yaw, bodies[uj.id], uj.root.position.x, uj.root.position.z, uj.yaw, GUARD_PAD) > 0) return true;
    }
    return false;
  }
  function footprintGuard(): void {
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      for (let i = 0; i < UNIT_ORDER.length; i++) {
        const ui = units[UNIT_ORDER[i]];
        if (!ui.inVehicle || flying(ui.id)) continue;
        for (let j = i + 1; j < UNIT_ORDER.length; j++) {
          const uj = units[UNIT_ORDER[j]];
          if (!uj.inVehicle || flying(uj.id)) continue;
          const pi = ui.root.position, pj = uj.root.position;
          if (rectDepth(bodies[ui.id], pi.x, pi.z, ui.yaw, bodies[uj.id], pj.x, pj.z, uj.yaw, GUARD_PAD) <= 0) continue;
          any = true;
          const dx = pj.x - pi.x, dz = pj.z - pi.z, dl = Math.hypot(dx, dz) || 1;
          const appI = ((pi.x - callPrev[i].x) * dx + (pi.z - callPrev[i].z) * dz) / dl;
          const appJ = -((pj.x - callPrev[j].x) * dx + (pj.z - callPrev[j].z) * dz) / dl;
          const parkI = call[ui.id].parked, parkJ = call[uj.id].parked;
          let first = parkI ? j : parkJ ? i : appI >= appJ ? i : j;
          for (let tries = 0; tries < 2; tries++) {
            const k = first, uk = units[UNIT_ORDER[k]];
            if (!call[uk.id].parked) {
              // first keep the sliding part of the move (it steers round), drop only the part that closes in
              const sg = k === i ? -1 : 1, nx = (sg * dx) / dl, nz = (sg * dz) / dl, p = uk.root.position;
              const mx = p.x - callPrev[k].x, mz = p.z - callPrev[k].z, into = mx * nx + mz * nz;
              if (into < 0) { p.x -= into * nx; p.z -= into * nz; }
              if (rectDepth(bodies[ui.id], pi.x, pi.z, ui.yaw, bodies[uj.id], pj.x, pj.z, uj.yaw, GUARD_PAD) > 0) {
                // head-on: side-step along the contact (away from the other's centre line) at the move's length;
                // else stop for this tick
                p.x = callPrev[k].x; p.z = callPrev[k].z; uk.yaw = callPrevYaw[k];
                let tx = -nz, tz = nx;
                const ox = k === i ? pj.x : pi.x, oz = k === i ? pj.z : pi.z;
                if (tx * (p.x - ox) + tz * (p.z - oz) < 0) { tx = -tx; tz = -tz; }
                const m = Math.max(0.3, Math.hypot(mx, mz));
                p.x += tx * m; p.z += tz * m;
                if (rectDepth(bodies[ui.id], pi.x, pi.z, ui.yaw, bodies[uj.id], pj.x, pj.z, uj.yaw, GUARD_PAD) > 0 || overlapsAny(k)) {
                  p.x = callPrev[k].x; p.z = callPrev[k].z; uk.speed *= 0.5;
                }
              }
            }
            if (rectDepth(bodies[ui.id], pi.x, pi.z, ui.yaw, bodies[uj.id], pj.x, pj.z, uj.yaw, GUARD_PAD) <= 0) break;
            first = first === i ? j : i;
          }
        }
      }
      if (!any) break;
    }
  }
  function callDrive(dt: number): void {
    const left = Math.max(0.6, CALL_PARK - phaseTime);
    for (let i = 0; i < UNIT_ORDER.length; i++) { callPrev[i].copy(units[UNIT_ORDER[i]].root.position); callPrevYaw[i] = units[UNIT_ORDER[i]].yaw; }
    for (const id of UNIT_ORDER) {
      const u = units[id], c = call[id], p = u.root.position;
      if (c.parked) { u.speed = 0; continue; }
      // next waypoint of the route; the last one is the start pose
      while (c.wp < c.path.length / 2 - 1 && Math.hypot(c.path[c.wp * 2] - p.x, c.path[c.wp * 2 + 1] - p.z) < 5) c.wp++;
      const last = c.wp >= c.path.length / 2 - 1;
      let rest = 0;
      for (let i = c.wp; i < c.path.length / 2 - 1; i++) rest += Math.hypot(c.path[i * 2 + 2] - c.path[i * 2], c.path[i * 2 + 3] - c.path[i * 2 + 1]);
      const gx = last ? c.to.x : c.path[c.wp * 2], gz = last ? c.to.z : c.path[c.wp * 2 + 1];
      const dx = gx - p.x, dz = gz - p.z, d = Math.hypot(dx, dz) + rest;
      const yawErr = wrap(c.toYaw - u.yaw);
      if (id === 'PHOENIX') {
        // flies at altitude straight over everything, then settles onto its spot
        const spGoal = Math.min(Math.max(SPEED.PHOENIX, (d / left) * 1.3), CALL_TOP, 1 + d * 2.5);
        // integrator (R2): ease the speed (the chassis leans with it; a jump in speed swung the tail 1.5 m in a step)
        const sp = u.speed + clamp(spGoal - u.speed, -160 * dt, 150 * dt);
        const m = Math.min(d, Math.max(0, sp) * dt);
        if (d > 1e-3) { p.x += (dx / d) * m; p.z += (dz / d) * m; }
        const travel = d > 2 ? Math.atan2(dx, dz) : c.toYaw;
        const blend = smooth(1 - d / 16);
        const want = wrap(travel + wrap(c.toYaw - travel) * blend);
        u.yaw = wrap(u.yaw + clamp(wrap(want - u.yaw), -3 * dt, 3 * dt));
        const g = level.groundY(p.x, p.z);
        const alt = RULES.phoenixAlt * smooth(d / 18);
        const curAlt = p.y - g;
        p.y = g + Math.max(alt, curAlt - 9 * dt); // never drops faster than 9 m/s
        u.speed = sp;
        if (d < 0.05 && Math.abs(yawErr) < 0.02 && p.y - g < 0.05) { p.set(c.to.x, g, c.to.z); u.yaw = c.toYaw; c.parked = true; INFO.parkAt[id] = phaseTime; }
        u.root.rotation.set(0, u.yaw, 0);
        continue;
      }
      if (last && d < 3) {
        // docking: slide the last metres and turn onto the start heading (no pop)
        const k = 1 - Math.exp(-dt * 14);
        const m = Math.min(d, Math.max(d * k, 3 * dt));
        if (d > 1e-4) { p.x += (dx / d) * m; p.z += (dz / d) * m; }
        u.yaw = wrap(u.yaw + clamp(yawErr * k * 1.6, -3 * dt, 3 * dt));
        u.speed = m / dt;
        if (d < 0.04 && Math.abs(yawErr) < 0.02) { p.x = c.to.x; p.z = c.to.z; u.yaw = c.toYaw; c.parked = true; u.speed = 0; INFO.parkAt[id] = phaseTime; }
        continue;
      }
      // boosted drive: speed to make the park time, steering with avoidance; the heading turns onto the start
      // heading over the last 14 m while the machine keeps sliding toward its spot
      const sp = clamp((d / left) * 1.3, SPEED[id] * 1.2, CALL_TOP);
      const cap = 4 + d * 4;
      const dl = Math.hypot(dx, dz) || 1;
      avoid(u, dx / dl, dz / dl, v3);
      let mx = dx / dl + v3.x, mz = dz / dl + v3.z;
      const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
      const travel = Math.atan2(mx, mz);
      const blend = last ? smooth(1 - (d - 3) / 14) : 0;
      const want = wrap(travel + wrap(c.toYaw - travel) * blend);
      const turn = 3.2 * dt;
      u.yaw = wrap(u.yaw + clamp(wrap(want - u.yaw), -turn, turn));
      const face = blend > 0.01 ? 1 : Math.max(0.2, Math.cos(wrap(travel - u.yaw)));
      const target = Math.min(sp, cap) * face;
      u.speed += clamp(target - u.speed, -60 * dt, 40 * dt);
      // move along the steering direction (crab allowed while turning onto the start heading)
      p.x += mx * u.speed * dt; p.z += mz * u.speed * dt;
    }
    resolveContacts();
    // R2: no machine moves more than 1.2 m in one 1/60 s step, push-outs included
    for (let i = 0; i < UNIT_ORDER.length; i++) {
      const p = units[UNIT_ORDER[i]].root.position, q0 = callPrev[i];
      const mx = p.x - q0.x, mz = p.z - q0.z, m = Math.hypot(mx, mz), lim = 1.1 * dt * 60;
      if (m > lim) { p.x = q0.x + (mx / m) * lim; p.z = q0.z + (mz / m) * lim; }
    }
    footprintGuard();
    for (const id of UNIT_ORDER) if (id !== 'PHOENIX') place(units[id]);
  }
  function startBuild(): void {
    setPhase('build');
    INFO.callDrive = time - callStartT;
    let snapped = false;
    for (const id of UNIT_ORDER) {
      const u = units[id], c = call[id];
      // any machine not parked by the hard limit is placed (rare; logged in the state for the R2 testers)
      // integrator (R1): a machine not parked by the deadline is NOT snapped (a pop): its modules leave from where they
      // are and the combine's start blend carries them into the plan's first frame. parkAt -1 marks it for testers.
      // fixer 29 Nov (R2): a machine still far out at the deadline (a player machine 135 to 270 m away blended in
      // through the others and the ground) is cut to its start pose under a white flash, like the skip
      if (!c.parked) { INFO.parkAt[id] = -1; snapped = true; }
      u.root.position.copy(c.to); u.yaw = c.toYaw; u.speed = 0; INFO.hop[id] = 0;
      place(u);
      u.root.updateMatrixWorld(true);
    }
    if (snapped) ctx.fx.post.flash(1, 0xffffff, 2.5);
    INFO.guardT = 0; INFO.guardCd = 0; INFO.perfectT = 0; INFO.buildIntegrity = 300; INFO.tellHits = 0; tellCancelled = false;
    skipArmed = false; INFO.skipHold = 0;
    combine.start(site);
    ember.setMode('build', site.pos);
    fxcam.playCombine(site, combine.duration || ctx.planInfo.duration);
  }
  /** R3: the live build. J covering fire from every gun module, K shell guard, Space taps, hold Enter skips */
  function buildPlay(dt: number): void {
    INFO.perfectT = Math.max(0, INFO.perfectT - dt);
    INFO.guardCd = Math.max(0, INFO.guardCd - dt);
    if (INFO.guardT > 0) { INFO.guardT -= dt; if (INFO.guardT <= 0) { INFO.guardT = 0; setGuard(false); } }
    if (controls.hit('hop')) combine.tap();
    // fixer 2: the skip counts only a press that began during the build (holding Enter through the call skipped it all)
    if (controls.hit('call')) skipArmed = true;
    if (!controls.down('call')) skipArmed = false;
    INFO.skipHold = skipArmed ? Math.min(1, controls.held('call') / RULES.skipHold) : 0;
    if (skipArmed && controls.held('call') >= RULES.skipHold) combine.skip();
    if (controls.hit('special')) {
      if (INFO.guardCd <= 0) { INFO.guardT = INFO.guardOn; INFO.guardCd = INFO.guardMax; setGuard(true); }
      else events.emit('ui', { kind: 'buzz' });
    }
    INFO.covering = controls.down('fire');
    if (INFO.covering && ember.state !== 'dead') coverFire(dt);
    else for (const k of ctx.planInfo.gunKeys) coverCd[k] = Math.max(0, (coverCd[k] ?? 0) - dt);
  }
  function setGuard(on: boolean): void {
    if (combine.guard) combine.guard(on);
    else events.emit('combine.guard', { on, at: site.pos, cooldown: INFO.guardCd });
  }
  function coverFire(dt: number): void {
    // aim: the body when up, the bulge in a tell, the tremor head while burrowed
    const up = ember.exposed;
    if (up) ember.aimPoint(v1);
    else if (ember.state === 'tell') v1.set(ember.target.x, level.groundY(ember.target.x, ember.target.z) + 0.5, ember.target.z);
    else v1.set(ember.pos.x, level.groundY(ember.pos.x, ember.pos.z) + 0.5, ember.pos.z);
    const mult = 0.6 * (INFO.perfectT > 0 ? 2 : 1);
    for (const key of ctx.planInfo.gunKeys) {
      coverCd[key] = (coverCd[key] ?? 0) - dt;
      if (coverCd[key] > 0) continue;
      const spec = COVER[key.split('#')[0]] ?? COVER_DEFAULT;
      if (!muzzleOf(key, v2, v3)) { coverCd[key] = 0.1; continue; }
      coverCd[key] = spec.gap;
      o1.set(v1.x + rng.gauss() * 1.2, v1.y + rng.gauss() * 0.8, v1.z + rng.gauss() * 1.2);
      const s = shots.spawn(key, 1, v2, o1, spec.speed, spec.damage * mult, spec.lob);
      s.perfect = INFO.perfectT > 0;
      if (!up) { s.groundHit = true; s.ground.copy(v1); }
      events.emit('combine.cover', { key, from: v2, to: o1, hit: true, amount: s.damage, perfect: s.perfect });
    }
  }
  /** a gun module's world muzzle: the combine's answer, else the module's own muzzle point, else its box centre */
  function muzzleOf(key: string, outPos: THREE.Vector3, outDir: THREE.Vector3): boolean {
    if (combine.gunMuzzle) return combine.gunMuzzle(key, outPos, outDir);
    const m = machines.modules[key];
    if (!m) return false;
    m.obj.updateWorldMatrix(true, false);
    if (!(machines.moduleMuzzle && machines.moduleMuzzle(key, outPos))) outPos.set(0, 0, m.piece.size[2] * 0.5);
    outPos.applyMatrix4(m.obj.matrixWorld);
    outDir.subVectors(v1, outPos).normalize();
    return true;
  }
  function enterChimera(): void {
    setPhase('chimera');
    INFO.enterToChimera = time - callStartT;
    checkpoint = 'chimera';
    INFO.guardT = 0; setGuard(false);
    chimera.begin(site);
    chimera.integrity = INFO.buildIntegrity;
    ember.setMode('chimera', site.pos);
    fxcam.chase(chimera.root, 'chimera');
    biteDone = false;
  }
  function lose(reason: string): void {
    result = 'lose';
    hud.message('', 0); // fixer 2: no stale 'X DISABLED' line behind the card
    setPhase('lose');
    events.emit('lose', { reason });
    hud.card('The line broke', [reason, phase === 'lose' && checkpoint === 'chimera' ? 'R: retry as CHIMERA' : 'R: retry (LINK and trench kept)']);
  }
  function win(): void {
    result = 'win'; winTime = time;
    setPhase('win');
    events.emit('win', { time, perfects: combine.perfects, damageTaken });
    const m = Math.floor(time / 60), s = Math.floor(time % 60);
    // fixer 29 Nov: the card waits 2.5 s so the slow-motion crumble reads first (shown from the 'win' tick below)
    winLines[0] = `Level time ${m}:${String(s).padStart(2, '0')}`; winLines[1] = `Perfect locks ${combine.perfects} of ${ctx.planInfo.locks.length}`;
    winLines[2] = `Damage taken ${damageTaken.toFixed(0)}`; winLines[3] = 'R: play again';
    winCard = true;
    fxcam.playWin(ember.corePos(v1));
  }

  function vehiclePlay(dt: number): void {
    shellT = Math.max(0, shellT - dt);
    INFO.prepos = phase === 'fight' && link >= 0.8 && level.trenchDone >= 4;
    let ai = 0;
    for (const id of UNIT_ORDER) {
      const u = units[id];
      fireCd[id] = Math.max(0, fireCd[id] - dt);
      u.specialCd = Math.max(0, u.specialCd - dt);
      if (id === active) playerUnit(u, dt); else aiUnit(u, ai++, dt);
      hopTick(u, dt);
    }
    resolveContacts();
    for (const id of UNIT_ORDER) place(units[id]);
    let pick = -1;
    for (let i = 0; i < 5; i++) if (input.hit(String(i + 1))) pick = i;
    // R6: Q / E and LB / RB step through the machines
    const step = (controls.hit('next') ? 1 : 0) - (controls.hit('prev') ? 1 : 0);
    if (step !== 0) pick = (UNIT_ORDER.indexOf(active) + step + 5) % 5;
    if (pick >= 0) {
      const id = UNIT_ORDER[pick];
      if (id !== active) { const prev = active; active = id; events.emit('switch', { id, prev }); fxcam.chase(units[id].root, 'vehicle'); events.emit('ui', { kind: 'select' }); }
    }
    let down = 0;
    for (const id of UNIT_ORDER) if (units[id].disabled) down++;
    if (down >= RULES.loseDisabled) lose('Three machines are down.');
  }

  function chimeraPlay(dt: number): void {
    const head = chimera.headPos(v1);
    chimera.brace(controls.down('brace') || input.down('space'));
    // R6: camera-relative walking; the beast turns toward the stick at its own turn rate
    const mx = controls.moveX, my = controls.moveY, mag = Math.min(1, Math.hypot(mx, my));
    let move = 0, turn = 0;
    if (mag > 0.08) {
      const cy = Math.cos(aim.yaw), sy = Math.sin(aim.yaw);
      const wx = sy * my - cy * mx, wz = cy * my + sy * mx;
      let diff = wrap(Math.atan2(wx, wz) - chimera.yaw);
      if (Math.abs(diff) > 2.45) { move = -mag * 0.7; diff = wrap(diff - Math.PI); }
      else move = mag * Math.max(0, Math.cos(Math.min(Math.abs(diff), 1.57)));
      turn = clamp(-diff * 2.5, -1, 1);
    }
    chimera.update(dt, { move, turn });
    // R9 / R11: next / prev weapon (the sight follows); every weapon fires where the sight points, at any distance
    const ws = (controls.hit('next') ? 1 : 0) - (controls.hit('prev') ? 1 : 0);
    if (ws !== 0) { chimeraWeapon = (chimeraWeapon + ws + CHIMERA_WEAPONS.length) % CHIMERA_WEAPONS.length; hud.message(SIGHTS[CHIMERA_WEAPONS[chimeraWeapon]].label.toUpperCase(), 0.8); }
    if (controls.down('fire') && chimera.fire(aim.point)) {
      const S = SIGHTS[aim.weapon || 'gunpod'];
      aim.spread = Math.min(S.spreadMax, aim.spread + S.spreadMax * 0.15);
      for (let i = 0; i < 2; i++) {
        v3.set(head.x + (i ? 2.5 : -2.5), head.y + 1.5, head.z);
        const sp = Math.max(S.spread0, aim.spread) * Math.min(400, v3.distanceTo(aim.point));
        o1.set(aim.point.x + rng.gauss() * sp, aim.point.y + rng.gauss() * sp * 0.6, aim.point.z + rng.gauss() * sp);
        shots.spawn('CHIMERA', 2, v3, o1, S.sight === 'ring' ? S.speed : 130, RULES.chimeraFireDamage / 2, S.sight === 'ring' ? S.gravity / 2 : 0);
      }
    }
    if ((controls.hit('special') || controls.hit('grab')) && chimera.charge()) biteDone = false;
    if (chimera.charging && !biteDone && ember.exposed && Math.hypot(ember.pos.x - head.x, ember.pos.z - head.z) <= RULES.biteRange) {
      biteDone = true;
      ember.pin(3); ember.forceOpen(4);
      dealToEmber('CHIMERA', RULES.biteDamage, head);
      events.emit('chimera.pin', { at: head });
    }
    if (controls.hit('call')) {
      const reach = RULES.strikeReach * (1 + RULES.perfectReach * combine.perfects);
      ember.corePos(v2);
      if (ember.coreOpen > 0 && head.distanceTo(v2) <= reach) {
        setPhase('strike');
        strikeAt = chimera.strike(v2);
        struck = false; pulses = 0;
        fxcam.playStrike(v2);
      } else {
        const reason = ember.coreOpen > 0 ? 'too far' : 'core shut';
        events.emit('strike.miss', { reason });
        events.emit('ui', { kind: 'buzz' });
        hud.message(ember.coreOpen > 0 ? 'Not yet: get closer' : 'Not yet: the core is shut', 1.2);
      }
    }
    if (chimera.integrity <= 0) lose('CHIMERA has fallen.');
  }

  function retry(): void {
    if (checkpoint === 'chimera') { api.goto('chimera'); return; }
    const keep = { link: ck.link, trench: ck.trench.slice() };
    api.goto('fight');
    link = keep.link; linkFull = link >= 1;
    for (let i = 0; i < 4; i++) if (keep.trench[i]) level.dig(level.trench[i].side, 999);
    ck.link = keep.link; ck.trench = keep.trench;
    hud.message('Retry: LINK and trench kept', 2);
    syncState();
  }

  /** R11: resolve what is under the sight for the player's current weapon (once per tick, before anything fires) */
  function updateAim(dt: number): void {
    const chim = phase === 'chimera' || phase === 'strike';
    let w1: WeaponKind | '' = '', w2: WeaponKind | '' = '';
    if (chim) { w1 = CHIMERA_WEAPONS[chimeraWeapon]; chimera.headPos(aim.muzzle); }
    else { const mw = MACHINE_WEAPONS[active]; w1 = mw[0]; w2 = mw[1]; units[active].muzzle(aim.muzzle); }
    resolveAim(ctx, aim, dt, w1, w2, controls.down('fire'));
  }
  function update(dt: number): void {
    if (botOn) botTick(ctx, api, dt);
    controls.sample(dt);
    if (input.hit('m')) { muted = !muted; ctx.audio.setMuted(muted); }
    if (input.hit('c')) fxcam.cycle();
    if (controls.hit('lock')) { aim.lockOn = !aim.lockOn; hud.message(aim.lockOn ? 'Camera locked on the Ridgeback' : 'Lock-on off', 0.9); }
    if (ember.state === 'dead') aim.lockOn = false;
    updateAim(dt);
    if (controls.hit('pause') && phase !== 'start') {
      paused = !paused;
      events.emit('ui', { kind: 'pause' });
    }
    if (input.hit('r') && phase !== 'start') {
      if (phase === 'lose') retry(); else api.goto('approach');
      return;
    }
    INFO.hurtAge += dt; INFO.tapAge += dt; INFO.tellLeft = Math.max(0, INFO.tellLeft - dt);
    if (paused) { syncState(); return; }
    time += dt; phaseTime += dt;
    level.update(dt, time);
    for (let i = 0; i < 4; i++) if (level.trench[i].done) ck.trench[i] = true;

    switch (phase) {
      case 'start':
        if (controls.hit('call') || controls.hit('hop')) { hud.card(null); setPhase('approach'); checkpoint = 'fight'; }
        break;
      case 'approach':
        vehiclePlay(dt);
        if (phase === 'approach' && units[active].root.position.z > -110) setPhase('fight');
        break;
      case 'fight':
        vehiclePlay(dt);
        // R6: Enter, or hold Y on the pad for half a second
        const hy = controls.held('call');
        if (phase === 'fight' && (input.hit('enter') || (controls.down('call') && hy >= 0.45 && hy < 0.45 + dt * 1.5))) {
          // fixer 2: the call needs LINK full, the trench dug and the player's machine near the deck (a machine 200 m out
          // could not reach its start pose in the drive and was cut there under a white flash)
          const ready = link >= 1 && level.trenchDone >= 4, far = callFar();
          if (ready && !far) enterCall();
          else {
            events.emit('ui', { kind: 'buzz' });
            hud.message(!ready ? `Not yet: LINK ${Math.floor(link * 100)}%, trench ${level.trenchDone}/4` : `Too far: bring ${active} within ${CALL_FAR} m of the deck`, 1.6);
          }
        }
        break;
      case 'call': {
        // weapons keep working during the drive (R3 i): the AI and the player's J
        for (const id of UNIT_ORDER) {
          fireCd[id] = Math.max(0, fireCd[id] - dt);
          units[id].specialCd = Math.max(0, units[id].specialCd - dt);
          if (id !== active) tryFire(units[id]);
          else if (controls.down('fire')) fireAimed(units[id]);
        }
        callDrive(dt);
        const keyT = phaseTime - RULES.callKeyStart;
        while (keyT >= 0 && keysTurned < 5 && keyT >= keysTurned * (RULES.callKeys / 5)) {
          events.emit('combine.key', { id: UNIT_ORDER[keysTurned], index: keysTurned });
          keysTurned++;
        }
        let parked = 0;
        for (const id of UNIT_ORDER) if (call[id].parked) parked++;
        if ((parked === 5 && keysTurned >= 5) || phaseTime >= Math.min(CALL_MAX, R1_LIMIT - combine.duration)) startBuild();
        break;
      }
      case 'build':
        buildPlay(dt);
        combine.update(dt);
        if (combine.done) enterChimera();
        break;
      case 'chimera':
        chimeraPlay(dt);
        break;
      case 'strike':
        chimera.update(dt, { move: 0, turn: 0 });
        while (!struck && pulses < 5 && phaseTime >= strikeAt - 0.4 + pulses * 0.08) {
          events.emit('strike.pulse', { index: pulses, at: chimera.headPos(v1) });
          pulses++;
        }
        if (!struck && phaseTime >= strikeAt) {
          struck = true;
          events.emit('strike.hit', { at: ember.corePos(v1) });
          ember.kill();
        }
        if (struck && phaseTime >= strikeAt + RULES.winHold) win();
        break;
      case 'win':
        if (winCard && phaseTime >= 2.5) { winCard = false; hud.card('FIRST KILL', winLines); }
        break;
      case 'lose':
        break;
    }
    shots.update(dt);
    machines.update(dt, time);
    if (phase !== 'start') ember.update(dt, time);
    syncState();
  }

  function syncState(): void {
    st.phase = phase; st.time = time; st.phaseTime = phaseTime; st.active = active; st.link = link;
    st.disabled.length = 0;
    for (const id of UNIT_ORDER) { st.hp[id] = units[id].hp; if (units[id].disabled) st.disabled.push(id); }
    st.trench = level.trenchDone;
    st.ember.state = ember.state; st.ember.heat = ember.heat; st.ember.coreOpen = ember.coreOpen; st.ember.mode = ember.mode;
    st.ember.pos[0] = ember.pos.x; st.ember.pos[1] = ember.pos.y; st.ember.pos[2] = ember.pos.z;
    st.chimera.integrity = phase === 'build' ? INFO.buildIntegrity : chimera.integrity; st.chimera.active = chimera.active;
    st.combine.progress = combine.progress; st.combine.perfects = combine.perfects;
    st.result = result; st.bot = botOn; st.paused = paused;
    st.stats.time = result === 'win' ? winTime : time; st.stats.perfects = combine.perfects; st.stats.damageTaken = damageTaken;
    st.prompt = promptText();
    objective();
  }
  function promptText(): string {
    switch (phase) {
      case 'start': return 'Enter: start';
      case 'approach': return 'Drive north to the deck (move, Q / E switch)';
      case 'fight':
        if (link >= 1 && level.trenchDone >= 4) return callFar() ? 'Drive back to the deck to call CHIMERA' : 'Enter: call CHIMERA';
        if (ember.exposed && ember.coreOpen > 0) return 'CORE OPEN: needs CHIMERA';
        if (level.trenchDone < 4) return `Fight to fill LINK. Behemoth digs the trench (${level.trenchDone}/4): hold special at a marker`;
        return 'Fight to fill LINK (aim and fire, special)';
      case 'call': return 'CHIMERA: turning keys';
      case 'build': return 'Hold J: covering fire. K: shell guard. Tap Space on each lock. Hold Enter to skip';
      case 'chimera': {
        ember.corePos(v3);
        const reach = RULES.strikeReach * (1 + RULES.perfectReach * combine.perfects);
        if (ember.coreOpen > 0 && chimera.headPos(v2).distanceTo(v3) <= reach) return 'ENTER: BREAKER STRIKE';
        if (ember.coreOpen > 0) return 'Core open: close in!';
        return 'Walk, aim and fire, charge (the bite opens the core), brace';
      }
      case 'strike': return '';
      case 'win': return '';
      case 'lose': return '';
    }
  }
  /** the objective line and the one-line hint (always says what to do next) */
  function objective(): void {
    const u = units[active];
    const K = (a: PromptAction): string => keyName(a, controls.device);
    let o = '', h = '';
    switch (phase) {
      case 'start': o = 'Briefing'; h = 'Press Enter to deploy'; break;
      case 'approach': o = 'Reach the rail yard deck'; h = 'Drive north with W. The squad follows you'; break;
      case 'fight': {
        if (link >= 1 && level.trenchDone >= 4) { o = 'CALL CHIMERA'; h = callFar() ? `Too far out: bring ${active} back within ${CALL_FAR} m of the deck` : `Press ${controls.device === 'pad' ? 'and hold Y' : 'Enter'}: the five machines combine on the deck`; break; }
        o = `Fill LINK ${Math.floor(link * 100)}%  |  Trench ${level.trenchDone}/4`;
        if (u.disabled) h = `Your machine is down: switch with ${K('switch')} (Phoenix repairs with ${K('special')})`;
        else if (ember.state === 'tell' && Math.hypot(ember.target.x - u.root.position.x, ember.target.z - u.root.position.z) < RULES.tellFlee + 6) h = `The ground is bulging under you: drive away or hop (${K('hop')})`;
        else if (ember.state === 'slam' && Math.hypot(ember.pos.x - u.root.position.x, ember.pos.z - u.root.position.z) < RULES.slamFlee) h = `Spine plates up: back off or hop (${K('hop')})`;
        else if (ember.exposed && ember.coreOpen > 0) h = `Core open: put the sight on it and fire (${K('fire')}) for double LINK`;
        else if (ember.exposed) h = `It is up: aim with the sight, ${K('fire')} fire, ${K('special')} ${KEY_NAMES[active].k}`;
        else if (link >= 1) h = `LINK full. Behemoth is digging: help it, or hold ${K('special')} at a marker`;
        else if (INFO.prepos) h = 'Squad moving to the deck. Keep firing to finish LINK';
        else h = 'It is burrowing: watch the tremor line, wait for it to surface';
        break;
      }
      case 'call': o = 'CHIMERA: the call'; h = 'Machines moving to their start poses. Keys turning'; break;
      case 'build': {
        o = `Hold the line  |  Build ${Math.floor(combine.progress * 100)}%`;
        if (ember.state === 'tell' || ember.state === 'slam') h = INFO.guardCd <= 0 ? `It is attacking: ${K('special')} shell guard, hold ${K('fire')} to stagger it` : `It is attacking: hold ${K('fire')} to stagger it`;
        else if (combine.nextTap > 0 && combine.nextTap < 0.9) h = `Tap ${K('hop')} as the ring closes`;
        else h = `Hold ${K('fire')}: every gun fires at the Ridgeback`;
        break;
      }
      case 'chimera': o = 'Crack the core'; h = ember.coreOpen > 0 ? `Core open: get the head within reach, then ${K('call')}` : ember.exposed ? `Charge it with ${K('special')}: the bite opens the core` : ember.state === 'tell' ? `It is coming up: brace (${K('brace')}) or move` : `It is burrowing: brace with ${K('brace')} when the ground bulges`; break;
      case 'strike': o = 'BREAKER STRIKE'; h = ''; break;
      case 'win': o = 'Ridgeback destroyed'; h = winCard ? 'R: play again' : ''; break;
      case 'lose': o = 'The line broke'; h = ''; break;
    }
    INFO.objective = o; INFO.hint = h;
  }

  const api: GameLike = {
    get phase() { return phase; },
    get time() { return time; },
    get phaseTime() { return phaseTime; },
    get active() { return active; },
    set active(id: MachineId) { active = id; },
    get link() { return link; },
    set link(v: number) { link = v; },
    get state() { return st; },
    site,
    update,
    goto(name) {
      resetAll();
      paused = false;
      time = 0;
      ck.link = 0; ck.trench = [false, false, false, false];
      if (name === 'start') { setPhase('start'); syncState(); return; }
      if (name === 'approach') { setPhase('approach'); checkpoint = 'fight'; syncState(); return; }
      placeArrowhead(0, -75);
      fxcam.chase(units[active].root, 'vehicle');
      checkpoint = 'fight';
      setPhase('fight');
      if (name === 'fight') { syncState(); return; }
      link = 1; linkFull = true;
      for (const s of level.trench) level.dig(s.side, 999);
      // as after R1 b: the AI machines wait near their start poses, the player's machine south of the deck
      computeCallPoses();
      for (const id of UNIT_ORDER) {
        const u = units[id];
        if (id === active) { u.root.position.set(0, 0, -62); u.yaw = 0; }
        else { u.root.position.copy(call[id].prep); u.yaw = call[id].toYaw; }
        place(u);
      }
      resolveContacts(); for (const id of UNIT_ORDER) place(units[id]);
      if (name === 'ready') { syncState(); return; }
      enterCall();
      if (name === 'call') { syncState(); return; }
      // jump straight to the parked start poses
      for (const id of UNIT_ORDER) call[id].parked = true;
      startBuild();
      if (name === 'build') { syncState(); return; }
      combine.skip();
      enterChimera();
      if (name === 'chimera' || name === 'strike') { syncState(); return; }
      if (name === 'win') { ember.kill(); win(); syncState(); return; }
      if (name === 'lose') { lose('CHIMERA has fallen.'); syncState(); return; }
      syncState();
    },
    restart() { api.goto('approach'); },
    bot(on) { botOn = on; if (!on) input.setVirtual({}); syncState(); },
  };
  return api;
}
