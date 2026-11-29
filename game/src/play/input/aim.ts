/**
 * The player's aim (round 2, controls owner: R11). ctx.aim (AimState, types.ts) is created by main.ts; the camera
 * (fxcam/cam.ts) writes the ray (origin, dir, yaw, pitch) without shake; the game calls resolveAim once per tick to find
 * what is under the sight: the Ridgeback (core, plate, body) or the ground, at any distance. Also the rocket lock, the
 * spread ring, the arc of an arcing weapon, the bow cannon lead and the hook's reach. Deterministic (sim state only), no
 * allocations per tick.
 */
import * as THREE from 'three';
import type { AimArc, AimState, EmberLike, PlayCtx, WeaponKind } from '../types';
import { SIGHTS } from '../ui/sights';
import { HIGH_ARC, predictArc, solveLob, type ArcPrediction } from '../weapons/specs';

/** the Ridgeback body box in its own frame (the same box the game's shots hit-test) and the core sphere */
const BODY = { hx: 7, h: 15, hz: 18.5 }, CORE_R = 3.6, PLATE_Y = 9.5, PLATE_X = 4.5;
const MAX_T = 900;
const LOCK_CLOSE = 0.6, LOCK_EACH = 0.1, LOCK_LOSE = 0.3;

export function createAimState(): AimState {
  const arc: AimArc = { valid: false, from: new THREE.Vector3(), vel: new THREE.Vector3(), gravity: 0, landing: new THREE.Vector3(), time: 0, speed: 0 };
  return {
    origin: new THREE.Vector3(0, 10, -190), dir: new THREE.Vector3(0, 0, 1), yaw: 0, pitch: 0,
    point: new THREE.Vector3(), hit: 'nothing', distance: 0, muzzle: new THREE.Vector3(), range: 0,
    weapon: '', sight: 'none', weapon2: '', sight2: 'none', weaponOverride: '',
    spread: 0, lock: { t: 0, count: 0, max: 9, on: false }, arc,
    targetVel: new THREE.Vector3(), lead: new THREE.Vector3(), leadValid: false,
    reach: 0, holds: false, lockOn: false,
  };
}

/** game shots' arc (shots.ts with lob = gravity / 2): horizontal speed `speed`, exactly onto `to`. Fills arc. */
export function lobFlight(from: THREE.Vector3, to: THREE.Vector3, speed: number, gravity: number, arc: AimArc): number {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, hd = Math.hypot(dx, dz);
  const T = Math.max(0.25, hd / Math.max(1, speed));
  arc.from.copy(from);
  arc.vel.set(dx / T, (dy + 0.5 * gravity * T * T) / T, dz / T);
  arc.gravity = gravity; arc.landing.copy(to); arc.time = T; arc.speed = speed; arc.valid = true;
  return T;
}

/** a fixed MUZZLE speed ballistic onto `to` (the low arc; `high` for the lobbed one). Writes the launch velocity and
 *  returns the flight time, or -1 when `to` is out of reach (outVel then holds the 45-degree max-range launch). */
export function solveArc(from: THREE.Vector3, to: THREE.Vector3, speed: number, gravity: number, outVel: THREE.Vector3, high = false): number {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, x = Math.hypot(dx, dz);
  const ux = x > 1e-6 ? dx / x : 0, uz = x > 1e-6 ? dz / x : 1;
  if (gravity <= 0) {
    const d = Math.max(1e-6, Math.hypot(x, dy));
    outVel.set((dx / d) * speed, (dy / d) * speed, (dz / d) * speed);
    return d / speed;
  }
  const v2 = speed * speed, disc = v2 * v2 - gravity * (gravity * x * x + 2 * dy * v2);
  if (disc < 0 || x < 1e-6) {
    const c = Math.SQRT1_2;
    outVel.set(ux * speed * c, speed * c, uz * speed * c);
    return -1;
  }
  const ang = Math.atan2(v2 + (high ? 1 : -1) * Math.sqrt(disc), gravity * x);
  const vh = speed * Math.cos(ang);
  outVel.set(ux * vh, speed * Math.sin(ang), uz * vh);
  return x / Math.max(1e-6, vh);
}

const arcDir = new THREE.Vector3(), arcPred: ArcPrediction = { point: new THREE.Vector3(), time: 0, apex: new THREE.Vector3(), landed: false };
const lo = new THREE.Vector3(), lo2 = new THREE.Vector3(), ld = new THREE.Vector3(), core = new THREE.Vector3(), prevEmber = new THREE.Vector3(), tmp = new THREE.Vector3();
let gyCtx: PlayCtx | null = null, gyFn: (x: number, z: number) => number = () => 0;
/** the level's ground as a function, made once per context (no closure per tick) */
function groundOf(ctx: PlayCtx): (x: number, z: number) => number {
  if (gyCtx !== ctx) { gyCtx = ctx; gyFn = (x, z) => ctx.level.groundY(x, z); }
  return gyFn;
}
let prevHas = false, offT = 0, lockAcc = 0;

let T0 = 0, T1 = MAX_T;
function slab(p: number, v: number, mn: number, mx: number): boolean {
  if (Math.abs(v) < 1e-9) return p >= mn && p <= mx;
  let a = (mn - p) / v, b = (mx - p) / v;
  if (a > b) { const s = a; a = b; b = s; }
  if (a > T0) T0 = a;
  if (b < T1) T1 = b;
  return T0 <= T1;
}
/** Ray against the Ridgeback's body box (local frame like shots.ts insideBody). Returns t or Infinity, and writes the
 *  local hit into lo. */
function rayBody(e: EmberLike, o: THREE.Vector3, d: THREE.Vector3): number {
  const c = Math.cos(e.yaw), sn = Math.sin(e.yaw);
  const ox = o.x - e.pos.x, oz = o.z - e.pos.z, oy = o.y - e.root.position.y;
  const px = ox * c - oz * sn, pz = ox * sn + oz * c;
  const dx = d.x * c - d.z * sn, dzl = d.x * sn + d.z * c, dy = d.y;
  T0 = 0; T1 = MAX_T;
  if (!slab(px, dx, -BODY.hx, BODY.hx) || !slab(pz, dzl, -BODY.hz, BODY.hz) || !slab(oy, dy, -1, BODY.h)) return Infinity;
  lo.set(px + dx * T0, oy + dy * T0, pz + dzl * T0);
  return T0;
}

/** Resolve the aim for this tick. muzzle: the player's muzzle (world). primary / secondary: weapon kinds. firing: the
 *  fire action is held. */
export function resolveAim(ctx: PlayCtx, aim: AimState, dt: number, primary: WeaponKind | '', secondary: WeaponKind | '', firing: boolean): void {
  const level = ctx.level, em = ctx.ember;
  aim.weapon = aim.weaponOverride || primary;
  aim.weapon2 = secondary;
  const S1 = aim.weapon ? SIGHTS[aim.weapon] : null, S2 = aim.weapon2 ? SIGHTS[aim.weapon2] : null;
  aim.sight = S1 ? S1.sight : 'none';
  aim.sight2 = S2 ? S2.sight : 'none';
  const o = aim.origin, d = aim.dir;
  // 1 the Ridgeback (only while it is up)
  // horde owner (R15): every live Ember is tested; the nearest one under the sight is the one hit
  let tBody = Infinity, hitE: EmberLike = em;
  aim.hit = 'nothing';
  const up = em.exposed && em.state !== 'dead';
  aim.emberSlot = -1;
  for (const e of ctx.embers ?? [em]) {
    if (!e.exposed || e.state === 'dead' || e.spawned === false) continue;
    const t = rayBody(e, o, d);
    if (t < tBody) { tBody = t; hitE = e; lo2.copy(lo); }
  }
  if (tBody < Infinity) { lo.copy(lo2); aim.emberSlot = hitE.slot ?? 0; }
  // 2 the ground: march, then bisect
  let tG = Infinity, prevT = 0.5;
  for (let t = 0.5; t < MAX_T && t < tBody; t += 1.5 + t * 0.02) {
    const x = o.x + d.x * t, z = o.z + d.z * t, y = o.y + d.y * t;
    if (y < level.groundY(x, z)) {
      let a = prevT, b = t;
      for (let i = 0; i < 7; i++) {
        const m = (a + b) * 0.5;
        if (o.y + d.y * m < level.groundY(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m;
      }
      tG = b; break;
    }
    prevT = t;
  }
  if (tBody < tG) {
    aim.distance = tBody;
    aim.point.copy(o).addScaledVector(d, tBody);
    aim.hit = lo.y > PLATE_Y && Math.abs(lo.x) < PLATE_X ? 'plate' : 'body';
    // the core: a sphere near the top behind the head; counts when the ray passes it within the body
    hitE.corePos(core);
    tmp.subVectors(core, o);
    const tc = tmp.dot(d);
    if (tc > 0 && tmp.lengthSq() - tc * tc < CORE_R * CORE_R && tc < tBody + 6) aim.hit = 'core';
  } else if (tG < Infinity) {
    aim.distance = tG; aim.point.copy(o).addScaledVector(d, tG); aim.hit = 'ground';
  } else {
    aim.distance = 600; aim.point.copy(o).addScaledVector(d, 600); aim.hit = 'nothing';
  }
  aim.range = aim.muzzle.distanceTo(aim.point);
  const onTarget = aim.hit === 'body' || aim.hit === 'core' || aim.hit === 'plate';
  // 3 spread ring: grows while firing, settles
  const sp = S1 ?? SIGHTS.autocannon;
  if (firing) aim.spread = Math.min(sp.spreadMax, aim.spread + (sp.spreadMax - sp.spread0) * 1.6 * dt);
  else aim.spread += (sp.spread0 - aim.spread) * (1 - Math.exp(-dt * 4));
  // 4 rocket lock: the box closes on the Ridgeback, then one rocket locks every 0.1 s
  const wantsLock = aim.sight === 'lockbox' || aim.sight2 === 'lockbox';
  if (wantsLock && onTarget) {
    offT = 0;
    aim.lock.on = true;
    if (aim.lock.t < 1) aim.lock.t = Math.min(1, aim.lock.t + dt / LOCK_CLOSE);
    else { lockAcc += dt; while (lockAcc >= LOCK_EACH && aim.lock.count < aim.lock.max) { lockAcc -= LOCK_EACH; aim.lock.count++; } }
  } else {
    offT += dt;
    if (!wantsLock || offT > LOCK_LOSE) { aim.lock.t = 0; aim.lock.count = 0; aim.lock.on = false; lockAcc = 0; }
  }
  // 5 the arc of an arcing weapon (current first, else the secondary)
  // fight integrator: the weapons module's own solver and integrator (the ring lands where the shell will land)
  const ak: WeaponKind | '' = S1 && S1.gravity > 0 && S1.sight === 'ring' ? aim.weapon : S2 && S2.gravity > 0 && S2.sight === 'ring' ? aim.weapon2 : '';
  if (ak) {
    const A = SIGHTS[ak];
    solveLob(aim.muzzle, aim.point, A.speed, A.gravity, HIGH_ARC[ak] ?? true, arcDir);
    predictArc(ak, aim.muzzle, arcDir, groundOf(ctx), arcPred, undefined, 12);
    const arc = aim.arc;
    arc.from.copy(aim.muzzle); arc.vel.copy(arcDir).multiplyScalar(A.speed); arc.gravity = A.gravity;
    arc.landing.copy(arcPred.point); arc.time = arcPred.time; arc.speed = A.speed; arc.valid = true;
  } else aim.arc.valid = false;
  // 6 the target's velocity (smoothed) and the lead mark for the current weapon's flight time
  if (up) {
    if (prevHas && dt > 0) {
      tmp.subVectors(em.pos, prevEmber).divideScalar(dt);
      aim.targetVel.lerp(tmp, 1 - Math.exp(-dt * 6));
    }
    prevEmber.copy(em.pos); prevHas = true;
  } else { prevHas = false; aim.targetVel.set(0, 0, 0); }
  const spd = S1 ? S1.speed : 0;
  aim.leadValid = up && spd > 0 && aim.targetVel.lengthSq() > 0.25;
  if (aim.leadValid) {
    em.aimPoint(aim.lead);
    const T = aim.lead.distanceTo(aim.muzzle) / spd;
    aim.lead.addScaledVector(aim.targetVel, T);
  } else aim.lead.copy(aim.point);
  // 7 the hook's reach: the line sight turns solid on a spot that will hold
  const H = aim.weapon === 'hook' ? S1 : aim.weapon2 === 'hook' ? S2 : null;
  aim.reach = H ? H.reach : 0;
  aim.holds = !!H && onTarget && aim.range <= H.reach;
  void ld;
}
