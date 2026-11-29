/**
 * The combine (combine + chimera owner, 28 Nov): plays the baked CHIMERA build (ctx.plan, public/assets/play/
 * chimera-plan.*) on the 35 modules at the build site, in the site frame (the beast frame: deck centre, faces +Z).
 *
 * - Every time, pose, beat, lock and stage comes from the plan files at run time (R1 a). Nothing assumes 25 s.
 * - R2 speed limit: the build clock is retimed (retime.ts) so no module centre moves more than about 1.1 m per 1/60 s;
 *   when that happens ctx.planInfo's times are rewritten in place to build-clock seconds as played (planInfo.retimed).
 * - Start blend: modules leave wherever they are (the machines' poses at the call's end) and blend into the plan's
 *   first frame over the CALL beat, so a unit that is not exactly at its start pose never pops.
 * - Tap rings: one per stage lock from the header; locks closer than 0.3 s merge into one ring (the 28 Nov plan has
 *   six stage locks, belly and shield 0.12 s apart: five rings, as R3 d says). A press within 0.15 s is Perfect.
 * - R3 a gunMuzzle: world muzzle and aim of every gun key wherever it is (flight, docked, or in CHIMERA). R3 b guard:
 *   the two shell wings flare about their inner edge (3 s, 6 s cooldown), emits combine.guard.
 * - Skip: a cut to the finished pose (combine.done skipped: true; the fx owner whites the screen on it). Never a
 *   fast-forward through the parts.
 * Events: combine.beat, combine.launch, combine.lock (size, ring), combine.ring, combine.stage, combine.tap,
 * combine.guard, combine.done. No effects, sounds or camera here (the fx + camera + audio owner listens).
 */
import * as THREE from 'three';
import type { CombineLike, MachineId, ModuleKey, PlayCtx, Site } from '../types';
import { buildRetime, buildWarp, type Retime } from './retime';
import { TEEN } from '../cast';

const DEG = Math.PI / 180;
export const PERFECT_WINDOW = 0.15;
/** rings closer than this (s) merge into one */
const RING_MERGE = TEEN ? 0.6 : 0.3;
/** a ring opens (combine.ring) this many seconds before its lock */
const RING_LEAD = 1.0;
/** the played build may not run longer than this (s): Enter -> CHIMERA <= 16 s with the 4 s call drive (R1) */
const MAX_PLAYED = 12.2;
/** blend from wherever the modules are into the plan's first frame (s, build clock) */
const START_BLEND = 0.6;
export const GUARD = { on: 3, cooldown: 6, flareDeg: 14 } as const;

interface Ring { stage: string; tPlan: number; t: number; keys: ModuleKey[]; at: THREE.Vector3; tapped: boolean; perfect: boolean; fired: boolean; opened: boolean }

export function createCombine(ctx: PlayCtx): CombineLike {
  const group = new THREE.Group();
  group.name = 'combine-site';
  ctx.scene.add(group);
  const plan = ctx.plan;
  const H = plan?.header;
  const keys: ModuleKey[] = H ? H.keys : [];
  const n = keys.length;
  // R16 (TEEN): the build is a short frozen-world cutscene: the baked plan on a fast clock (cutKeys), not the R2 retime
  const retime: Retime | null = plan && H && H.frames > 1
    ? (TEEN ? buildWarp(plan, cutKeys(ctx)) : buildRetime(plan, Math.max(MAX_PLAYED, (H.duration ?? H.total)))) : null;
  const duration = retime ? retime.played : Math.max(0.1, ctx.planInfo.duration);
  const toPlan = (tau: number): number => (retime ? retime.toPlan(tau) : tau);
  const toPlay = (t: number): number => (retime ? retime.toPlay(t) : t);

  // ---- tap rings from the stage locks (planInfo.locks = header.stageLocks, or one per stage as a fallback)
  const rings: Ring[] = [];
  {
    const src = ctx.planInfo.locks.length ? ctx.planInfo.locks.slice().sort((a, b) => a.t - b.t)
      : (H ? H.stages.map((stage) => ({ stage, t: Math.max(0, ...keys.filter((k) => H.stage[k] === stage).map((k) => H.lockAt[k] ?? 0)), keys: keys.filter((k) => H.stage[k] === stage) })) : []);
    for (const l of src) {
      const last = rings[rings.length - 1];
      if (last && l.t - last.tPlan < RING_MERGE) { last.tPlan = Math.max(last.tPlan, l.t); last.stage = `${last.stage} + ${l.stage}`; last.keys.push(...l.keys); continue; }
      rings.push({ stage: l.stage, tPlan: l.t, t: 0, keys: l.keys.slice(), at: new THREE.Vector3(), tapped: false, perfect: false, fired: false, opened: false });
    }
    for (const r of rings) r.t = toPlay(r.tPlan);
  }
  const ringOfKey: Record<ModuleKey, number> = {};
  rings.forEach((r, i) => { for (const k of r.keys) ringOfKey[k] = i; });
  // final (site-frame) position of every key, from the last frame: ring points
  const endPos: Record<ModuleKey, THREE.Vector3> = {};
  if (plan && H) {
    const o = (H.frames - 1) * n * H.stride;
    for (let i = 0; i < n; i++) endPos[keys[i]] = new THREE.Vector3(plan.data[o + i * H.stride], plan.data[o + i * H.stride + 1], plan.data[o + i * H.stride + 2]);
  }
  const ringLocal = rings.map((r) => {
    const c = new THREE.Vector3();
    let m = 0;
    for (const k of r.keys) if (endPos[k]) { c.add(endPos[k]); m++; }
    return m ? c.multiplyScalar(1 / m) : c;
  });

  // ---- rewrite ctx.planInfo to build-clock seconds as played (so the HUD, ember and camera read the real clock)
  if (retime && H) {
    const pi = ctx.planInfo;
    pi.retimed = { baked: H.duration ?? H.total, played: retime.played };
    pi.duration = retime.played;
    for (const b of pi.beats) b.t = toPlay(b.t);
    pi.locks.length = 0;
    for (const r of rings) pi.locks.push({ stage: r.stage, t: r.t, keys: r.keys });
    for (const k in pi.launchAt) pi.launchAt[k] = toPlay(pi.launchAt[k]);
    for (const k in pi.lockAt) pi.lockAt[k] = toPlay(pi.lockAt[k]);
  }
  const ringTimes = rings.map((r) => r.t);

  // ---- per-module state
  const launched = new Uint8Array(n), locked = new Uint8Array(n);
  const beatsFired = new Set<string>();
  const startPos = keys.map(() => new THREE.Vector3()), startQuat = keys.map(() => new THREE.Quaternion());
  const gunSet = new Set(ctx.planInfo.gunKeys);
  const wingIdx: number[] = [];
  keys.forEach((k, i) => { if (k.startsWith('asp.wing#')) wingIdx.push(i); });
  const sizeMax: Record<ModuleKey, number> = {};
  for (const k of keys) { const s = H?.modules?.[k]?.size ?? ctx.machines.modules[k]?.piece.size ?? [1, 1, 1]; sizeMax[k] = Math.max(s[0], s[1], s[2]); }

  let time = 0, planT = 0, running = false, done = false, perfects = 0;
  let guardOn = false, guardT = 0, guardCd = 0, flare = 0;
  const pa = new THREE.Vector3(), pb = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tq = new THREE.Quaternion(), qRoll = new THREE.Quaternion();
  const pivot = new THREE.Vector3(), zAxis = new THREE.Vector3(0, 0, 1), invQ = new THREE.Quaternion();

  function apply(t: number, blend: number): void {
    if (!plan || !H) return;
    const f = Math.min(H.frames - 1, Math.max(0, t * H.rate));
    const f0 = Math.floor(f), f1 = Math.min(H.frames - 1, f0 + 1), u = f - f0, S = H.stride, d = plan.data;
    for (let i = 0; i < n; i++) {
      const o0 = (f0 * n + i) * S, o1 = (f1 * n + i) * S;
      pa.set(d[o0], d[o0 + 1], d[o0 + 2]); pb.set(d[o1], d[o1 + 1], d[o1 + 2]); pa.lerp(pb, u);
      qa.set(d[o0 + 3], d[o0 + 4], d[o0 + 5], d[o0 + 6]); qb.set(d[o1 + 3], d[o1 + 4], d[o1 + 5], d[o1 + 6]); qa.slerp(qb, u);
      if (blend > 0) { pa.lerp(startPos[i], blend); qa.slerp(startQuat[i], blend); }
      // integrator (R2): only a docked wing flares; mid-flight the flare swept a wing 0.88 m into asp.core#0
      if (flare > 0 && locked[i] && wingIdx.includes(i)) wingFlare(keys[i], pa, qa, flare);
      ctx.machines.setModulePose(keys[i], pa, qa, d[o0 + 7] + (d[o1 + 7] - d[o0 + 7]) * u);
    }
  }
  /** roll a shell wing about its inner long edge (outer edge up) by k * flareDeg; pos/quat are edited in place */
  function wingFlare(key: ModuleKey, pos: THREE.Vector3, quat: THREE.Quaternion, k: number): void {
    const size = ctx.machines.modules[key]?.piece.size ?? [5, 0.6, 10];
    // inst 0 is the beast's right wing (-X): its inner edge is its local +X; inst 1 the mirror
    const side = key.endsWith('#0') ? 1 : -1;
    qRoll.setFromAxisAngle(zAxis, -side * GUARD.flareDeg * DEG * k);
    pivot.set(side * size[0] / 2, -size[1] / 2, 0);
    tmp2.copy(pivot).applyQuaternion(qRoll).sub(pivot).negate().applyQuaternion(quat); // keep the pivot still
    pos.add(tmp2);
    quat.multiply(qRoll);
  }
  /** the CHIMERA owns the wings after the build; it reads the flare through guardFlare() */
  function worldOf(key: ModuleKey, out: THREE.Vector3): THREE.Vector3 { return ctx.machines.modules[key].obj.getWorldPosition(out); }

  function fireEvents(t1: number): void {
    if (!H) return;
    for (const b of H.beats) if (!beatsFired.has(b.name) && b.start <= t1) { beatsFired.add(b.name); ctx.events.emit('combine.beat', { name: b.name, t: toPlay(b.start) }); }
    for (let i = 0; i < n; i++) {
      const k = keys[i];
      const lv = H.leaveAt[k];
      if (lv !== undefined && !launched[i] && lv <= t1) { launched[i] = 1; ctx.events.emit('combine.launch', { key: k, at: worldOf(k, tmp) }); }
      const lk = H.lockAt[k];
      if (lk !== undefined && !locked[i] && lk <= t1) {
        locked[i] = 1;
        const ri = ringOfKey[k];
        const ring = ri !== undefined ? rings[ri] : undefined;
        ctx.events.emit('combine.lock', { key: k, at: worldOf(k, tmp), stage: H.stage[k] ?? '', perfect: !!ring?.perfect, size: sizeMax[k], ring: ring !== undefined && lk >= ring.tPlan - 1e-6 });
      }
    }
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      if (!r.opened && r.t - RING_LEAD <= time) {
        r.opened = true;
        ctx.events.emit('combine.ring', { index: i, stage: r.stage, at: ringWorld(i, r.at), lead: Math.max(0, r.t - time) });
      }
      // R16: in the cutscene there is no tap window: the stage beat (its flash) lands on the lock itself
      if (!r.fired && r.t + (TEEN ? 0 : PERFECT_WINDOW) <= time) {
        r.fired = true;
        ctx.events.emit('combine.stage', { stage: r.stage, index: i, at: ringWorld(i, r.at), perfect: r.perfect });
      }
    }
  }
  function ringWorld(i: number, out: THREE.Vector3): THREE.Vector3 {
    group.updateMatrixWorld();
    return out.copy(ringLocal[i]).applyMatrix4(group.matrixWorld);
  }
  function finish(skipped: boolean): void {
    time = duration; planT = H ? (H.frames - 1) / H.rate : 0;
    flare = 0;
    apply(planT, 0);
    running = false;
    done = true;
    if (guardOn) setGuard(false);
    ctx.events.emit('combine.done', { skipped, perfects });
  }
  function setGuard(on: boolean): void {
    guardOn = on;
    if (on) { guardT = GUARD.on; guardCd = GUARD.cooldown; }
    ctx.events.emit('combine.guard', { on, at: group.position, cooldown: guardCd });
  }

  const api: CombineLike & { guardFlare(): number } = {
    startPose(id: MachineId, site: Site, out: THREE.Vector3) {
      const sp = H?.startPoses?.[id] ?? H?.units.find((x) => x.id === id)?.start;
      const p = sp ? sp.pos : [0, 0, -30];
      const c = Math.cos(site.yaw), s = Math.sin(site.yaw);
      out.set(site.pos.x + p[0] * c + p[2] * s, site.pos.y, site.pos.z - p[0] * s + p[2] * c);
      return (sp ? sp.yaw * DEG : 0) + site.yaw;
    },
    start(site) {
      api.reset();
      group.position.copy(site.pos);
      group.rotation.set(0, site.yaw, 0);
      group.updateMatrixWorld(true);
      for (let i = 0; i < n; i++) {
        const m = ctx.machines.takeModule(keys[i], group);
        startPos[i].copy(m.obj.position); startQuat[i].copy(m.obj.quaternion);
      }
      for (const k in ctx.machines.modules) if (!keys.includes(k)) ctx.machines.takeModule(k, group);
      running = true;
      apply(0, 1);
      fireEvents(0);
    },
    update(dt) {
      if (!running) return;
      time = Math.min(duration, time + dt);
      planT = toPlan(time);
      if (guardOn) { guardT -= dt; if (guardT <= 0) setGuard(false); }
      guardCd = Math.max(0, guardCd - dt);
      flare += ((guardOn ? 1 : 0) - flare) * Math.min(1, dt * 8);
      if (flare < 1e-3) flare = 0;
      const b = time < START_BLEND ? 1 - smooth(time / START_BLEND) : 0;
      apply(planT, b);
      fireEvents(planT);
      if (time >= duration) finish(false);
    },
    get time() { return time; },
    duration,
    get progress() { return Math.min(1, time / duration); },
    get done() { return done; },
    get running() { return running; },
    get nextTap() {
      for (const r of rings) if (!r.tapped && r.t + PERFECT_WINDOW >= time) return r.t - time;
      return Infinity;
    },
    nextRing(out) {
      for (let i = 0; i < rings.length; i++) {
        const r = rings[i];
        if (!r.tapped && r.t + PERFECT_WINDOW >= time) { ringWorld(i, out); return r.t - time; }
      }
      return Infinity;
    },
    ringTimes,
    get perfects() { return perfects; },
    tap() {
      if (!running) return;
      let best = -1, bestD = Infinity;
      for (let i = 0; i < rings.length; i++) {
        const d = Math.abs(rings[i].t - time);
        if (!rings[i].tapped && d < bestD) { bestD = d; best = i; }
      }
      if (best < 0) return;
      const offset = time - rings[best].t;
      const perfect = Math.abs(offset) <= PERFECT_WINDOW;
      if (perfect) { rings[best].tapped = true; rings[best].perfect = true; perfects++; }
      else if (bestD < 0.6) rings[best].tapped = true; // a near miss uses the ring up (costs nothing)
      ctx.events.emit('combine.tap', { offset, perfect });
    },
    skip() { if (running) finish(true); },
    reset() {
      time = 0; planT = 0; running = false; done = false; perfects = 0;
      guardOn = false; guardT = 0; guardCd = 0; flare = 0;
      launched.fill(0); locked.fill(0); beatsFired.clear();
      for (const r of rings) { r.tapped = false; r.perfect = false; r.fired = false; r.opened = false; }
    },
    gunMuzzle(key, outPos, outDir) {
      if (!gunSet.has(key)) return false;
      const m = ctx.machines.modules[key];
      if (!m || (!running && !ctx.chimera.active)) return false;
      const obj = m.obj;
      obj.updateWorldMatrix(true, false);
      obj.getWorldPosition(tmp);                 // box centre
      obj.getWorldQuaternion(tq);
      ctx.ember.aimPoint(tmp2);
      if (ctx.machines.moduleMuzzle && ctx.machines.moduleMuzzle(key, outPos)) {
        outPos.applyQuaternion(tq).add(tmp);
      } else {
        // the point on the piece box surface toward the target: a turret that turns to aim without leaving its box
        invQ.copy(tq).invert();
        outDir.copy(tmp2).sub(tmp).applyQuaternion(invQ);
        const s = m.piece.size;
        const ax = Math.abs(outDir.x) / (s[0] / 2), ay = Math.abs(outDir.y) / (s[1] / 2), az = Math.abs(outDir.z) / (s[2] / 2);
        const k = 0.96 / Math.max(1e-6, ax, ay, az);
        outPos.copy(outDir).multiplyScalar(k).applyQuaternion(tq).add(tmp);
      }
      outDir.copy(tmp2).sub(outPos);
      const len = outDir.length();
      if (len < 1e-3) return false;
      outDir.multiplyScalar(1 / len);
      return true;
    },
    guard(on) {
      if (on === guardOn) return;
      if (on && (guardCd > 0 || !running)) return;
      setGuard(on);
    },
    get guarding() { return guardOn; },
    get guardCd() { return guardCd; },
    guardFlare() { return flare; },
  };
  return api;
}

/**
 * R16 (TEEN cutscene): the build clock as [played s, plan s] pairs, read from the plan's beats and stage locks (nothing
 * hard-coded): the CALL / CLUSTER / BURST flights in about 1.4 s, then per lock group (locks within 0.6 plan s) a fast
 * approach and a slower 0.3 s on the lock itself (so each lock reads), then the settle. About 4.6 s before the step
 * cap (buildWarp: 3 m a 1/60 s) stretches the fastest flights; ~5 s played with the 29 Nov plan.
 */
function cutKeys(ctx: PlayCtx): [number, number][] {
  const H = ctx.plan!.header;
  const beat = (n: string, d: number): number => H.beats.find((b) => b.name === n)?.start ?? d;
  const end = (H.frames - 1) / H.rate;
  const keys: [number, number][] = [[0, 0]];
  let p = 0, last = 0;
  const push = (planT: number, dur: number): void => { if (planT <= last + 1e-4) return; p += Math.max(0.05, dur); last = planT; keys.push([p, planT]); };
  push(beat('CLUSTER', end * 0.06), 0.3);
  push(beat('BURST', end * 0.29), 0.65);
  push(beat('BUILD', end * 0.39), 0.45);
  const locks = ctx.planInfo.locks.map((l) => l.t).filter((t) => t > last && t < end).sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const t of locks) { const g = groups[groups.length - 1]; if (g && t - g[g.length - 1] < 0.6) g.push(t); else groups.push([t]); }
  for (const g of groups) {
    const first = g[0], lastLock = g[g.length - 1];
    const approach = first - 0.35;
    if (approach > last + 0.05) push(approach, Math.max(0.15, (approach - last) / 3.2));
    push(lastLock + 0.05, 0.3 + (lastLock - first) / 2);
  }
  push(end, Math.max(0.25, (end - last) / 3));
  return keys;
}

function smooth(x: number): number { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); }
