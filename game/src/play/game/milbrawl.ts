/**
 * R22 / R23 (cast=mil only): the military STANDING FORMS brawl, each in its own style (machines/milstyles.ts). Built by
 * game/index.ts only when !TEEN (`brawl`); the teen cast never creates it and keeps game/robotfight.ts.
 *
 * Reused from the teen robot fighting (game/robotfight.ts, machines/styles.ts): the move model (`Move` / `Hit`: hits at
 * u, chainAt buffering, the lunge assist that steps toward the monster in front but never closer than 3 m, fwd drives,
 * hops, Phoenix's dive at the body, invulnerable windows, armour), the melee contact through the weapons module's 'claw'
 * (sparks, chips, slag, wound, hit-stop, the damage pop), the readable reactions on the Ember (flinch on every hit,
 * stagger = stun with a gap per monster so it is opened, not locked, knock-back shoves, knock-down = a short toss that
 * lands it toppled), and the key-track idea (here on the military rig's Pose channels via machines.robotAnim).
 * The military game keeps its own mobility (R19 mil: faces the sight, strafes, its DASH in game/index.ts `mob`).
 *
 * Buttons while standing: LIGHT = fire when a body is in reach (out of reach the same button fires the gun), mashed or
 * held = the 3-hit chain; HEAVY = special; SIGNATURE = grab (F / pad X, refill); BLOCK = brace held; LIGHT during or
 * within 0.3 s after a DASH = the dash attack; a DASH cancels a move's recovery. Phoenix: LIGHT in the air = the dive.
 */
import * as THREE from 'three';
import { MIL_STYLES, type MilStyle } from '../machines/milstyles';
import type { Hit, Key, Move } from '../machines/styles';
import { UNIT_ORDER, type EmberLike, type MachineId, type MachineUnit, type PlayCtx } from '../types';
import { INFO } from './info';
import { FP } from '../fxcam/fpview';

const DEG = Math.PI / 180;
const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
/** a monster staggered by a brawl hit cannot be staggered again for this long after it ends (s); knocked down: longer */
const STUN_GAP = 3.5, DOWN_GAP = 7;
const FADE = 0.18, CHAIN_GRACE = 0.35, DASH_ATK_WIN = 0.3;
/** consistency pass: taking a hit standing (no move, no block): the same short flinch on all five (s, key track) */
const FLINCH = 0.32;
const FLINCH_KEYS: Key[] = [[0, {}], [0.3, { bp: -9, hp: -14, dz: -0.5, dy: -0.15, al: 10, ar: 10, el: 25, er: 25, kl: 14, kr: 14 }], [1, {}]];
/** consistency pass: the contact effects of a brawl hit are drawn small (the striking limb and the fighter stay in view
 *  at the moment of impact); in first person smaller again (no white-out of the frame) */
const fxScale = (big: number | undefined, fp: boolean): number => (fp ? 0.22 : 0.42) * (1 + 0.35 * ((big ?? 1) - 1));

type Kind = 'light' | 'heavy' | 'sig' | 'dash' | 'air' | 'counter' | '';
interface BS {
  move: Move | null; kind: Kind; mu: number; ci: number; queued: '' | 'light' | 'heavy'; sinceEnd: number;
  tgt: EmberLike | null; lunged: number; hitI: number; hopped: boolean; dived: boolean; hitSet: Set<EmberLike>;
  fadeT: number; fadeTrack: Key[] | null; sigCd: number; block: boolean; blockT: number; dashSeen: number;
  aiT: number; aiN: number; flinchT: number;
}
export interface BrawlDeps {
  ctx: PlayCtx;
  units: Record<MachineId, MachineUnit>;
  embers: readonly EmberLike[];
  standK(id: MachineId): number;
  live(e: EmberLike): boolean;
  bodyDist(e: EmberLike, p: THREE.Vector3, out: THREE.Vector3): number;
  /** a melee contact through the weapons module at `at`; crusher = Ladon / Behemoth's clamp. The monster struck, or null */
  strike(u: MachineUnit, at: THREE.Vector3, dir: THREE.Vector3, dmg: number, scale: number, crusher: boolean): EmberLike | null;
  hop: Record<MachineId, number>;
  hopV: Record<MachineId, number>;
  /** the military dash state (game/index.ts mob): seconds of dash left; end it now */
  dashT(id: MachineId): number;
  endDash(id: MachineId): void;
  time(): number;
  active(): MachineId;
  teach(key: string, text: string, sec?: number): void;
  key(a: 'fire' | 'special' | 'grab' | 'brace' | 'dash' | 'camera'): string;
}
export interface MilBrawl {
  /** the player's standing machine: buttons and the move playing. true = a move drives it this tick (skip the walk) */
  player(u: MachineUnit, dt: number): boolean;
  /** an AI standing machine: the move playing. true = it drives the machine */
  drive(u: MachineUnit, dt: number): boolean;
  /** an AI standing machine in reach of `e`: pick and start a move (chain, heavy, signature; block for the shell) */
  aiAttack(u: MachineUnit, e: EmberLike, danger: boolean): void;
  /** writes the standing pose for this tick (kind 3 = a key track); false = nothing to play (the game's own walk) */
  anim(u: MachineUnit, wp: number, wa: number): boolean;
  /** damage about to land on a standing machine: blocked (x k, or 0 and a counter), armoured moves x0.5, invuln */
  hurt(u: MachineUnit, amount: number, at: THREE.Vector3): number;
  /** the main button fires the gun now (no body in reach, nothing playing, not blocking) */
  gunOk(u: MachineUnit): boolean;
  blocking(id: MachineId): boolean;
  busy(id: MachineId): boolean;
  tick(dt: number): void;
  reset(id?: MachineId): void;
}

export function createMilBrawl(D: BrawlDeps): MilBrawl {
  const { ctx, units } = D;
  const fx = ctx.fx;
  const S = {} as Record<MachineId, BS>;
  const mk = (): BS => ({ move: null, kind: '', mu: 0, ci: -1, queued: '', sinceEnd: 9, tgt: null, lunged: 0, hitI: 0, hopped: false, dived: false, hitSet: new Set(),
    fadeT: 0, fadeTrack: null, sigCd: 0, block: false, blockT: 0, dashSeen: 9, aiT: 0, aiN: 0, flinchT: 0 });
  for (const id of UNIT_ORDER) S[id] = mk();
  const stunAt = new Map<EmberLike, number>(), downAt = new Map<EmberLike, number>();
  const shoves: { e: EmberLike; vx: number; vz: number; t: number }[] = [];
  const pc = new THREE.Vector3(), pb = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), dirV = new THREE.Vector3();
  const B = INFO.brawl;

  // damage tally: raw weapon damage from standing machines, melee (claw / crusher) vs gun
  ctx.events.on('weapon.hit', (h) => {
    const id = h.owner as MachineId;
    if (!units[id] || h.damage <= 0 || !h.target || h.target.startsWith('wreck') || D.standK(id) < 1) return;
    const melee = h.kind === 'claw' || h.kind === 'crusher';
    if (melee) B.dmgMelee += h.damage; else B.dmgGun += h.damage;
    const P = B.by[id]; if (melee) P.dmgMelee += h.damage; else P.dmgGun += h.damage;
    if (id === D.active()) { if (melee) B.player.dmgMelee += h.damage; else B.player.dmgGun += h.damage; }
  });

  const chest = (u: MachineUnit, out: THREE.Vector3): THREE.Vector3 => out.set(u.root.position.x, u.root.position.y + MIL_STYLES[u.id].chest, u.root.position.z);
  const up = (e: EmberLike): boolean => D.live(e) && e.exposed;
  function inFront(u: MachineUnit, r: number, cone: number, yaw = u.yaw): EmberLike | null {
    chest(u, pc);
    let best: EmberLike | null = null, bs = Infinity;
    for (const e of D.embers) {
      if (!up(e)) continue;
      const d = D.bodyDist(e, pc, v1);
      if (d > r) continue;
      const a = Math.abs(wrap(Math.atan2(v1.x - pc.x, v1.z - pc.z) - yaw));
      if (a > cone && d > 4) continue;
      const score = d + a * 6;
      if (score < bs) { bs = score; best = e; }
    }
    return best;
  }
  const yawTo = (u: MachineUnit, e: EmberLike): number => { chest(u, pc); D.bodyDist(e, pc, v1); return Math.atan2(v1.x - pc.x, v1.z - pc.z); };
  const turnTo = (u: MachineUnit, want: number, rate: number, dt: number): void => { u.yaw = wrap(u.yaw + clamp(wrap(want - u.yaw), -rate * dt, rate * dt)); };
  /** reach of the main button's first strike plus its lunge and a margin: inside = fists, outside = the gun */
  const mainReach = (st: MilStyle): number => st.light[0].hits[0].reach + (st.light[0].lunge ?? 0) + 4;

  // ------------------------------------------------------------------------------------------------ moves
  function startMove(u: MachineUnit, bs: BS, mv: Move, kind: Kind, aimYaw: number): void {
    bs.move = mv; bs.kind = kind; bs.mu = 0; bs.hitI = 0; bs.lunged = 0; bs.hopped = false; bs.dived = false; bs.queued = ''; bs.hitSet.clear();
    bs.fadeT = 0; bs.block = false;
    const reach = Math.max(...mv.hits.map((h) => h.reach)) + (mv.lunge ?? 0) + 8;
    bs.tgt = inFront(u, reach, 75 * DEG, aimYaw) ?? inFront(u, reach, 75 * DEG, u.yaw);
    if (bs.tgt) { const w = yawTo(u, bs.tgt); u.yaw = wrap(u.yaw + clamp(wrap(w - u.yaw), -1.2, 1.2)); }
    D.endDash(u.id);
    const st = MIL_STYLES[u.id], P = B.by[u.id];
    P.moves++; B.moves++;
    if (kind === 'light') { B.lights++; P.lights++; if (bs.ci === 2) { B.chains++; P.chains++; } }
    else if (kind === 'heavy') { B.heavies++; P.heavies++; }
    else if (kind === 'sig') { B.sigs++; P.sigs++; bs.sigCd = st.sig.cd; }
    else if (kind === 'dash') { B.dashAtks++; P.dashAtks++; }
    else if (kind === 'air') { B.airs++; P.airs++; }
    else if (kind === 'counter') { B.counters++; P.counters++; }
    if (u.id === D.active()) { B.player.moves++; B.player.by[kind] = (B.player.by[kind] ?? 0) + 1; }
    INFO.forms[u.id].melees++;
    ctx.events.emit('special', { id: u.id, kind: 'ram', at: u.root.position });
  }
  function endMove(bs: BS): void {
    if (!bs.move) return;
    bs.fadeTrack = bs.move.keys; bs.fadeT = FADE;
    if (bs.kind === 'light') { bs.sinceEnd = 0; if (bs.ci >= 2) bs.ci = -1; } else { bs.sinceEnd = 9; bs.ci = -1; }
    bs.move = null; bs.kind = ''; bs.queued = '';
  }
  function light(u: MachineUnit, bs: BS, aimYaw: number): void {
    const st = MIL_STYLES[u.id];
    if (bs.move) { if (bs.kind === 'light' && bs.mu / bs.move.dur > 0.12) bs.queued = 'light'; return; }
    if (D.dashT(u.id) > 0 || bs.dashSeen < DASH_ATK_WIN) { bs.dashSeen = 9; startMove(u, bs, st.dashAtk, 'dash', aimYaw); return; }
    if (st.air && D.hop[u.id] > 1.2) { startMove(u, bs, st.air, 'air', aimYaw); return; }
    if (bs.sinceEnd > CHAIN_GRACE || bs.ci >= 2) bs.ci = -1;
    bs.ci = (bs.ci + 1) % 3;
    startMove(u, bs, st.light[bs.ci], 'light', aimYaw);
  }
  function heavy(u: MachineUnit, bs: BS, aimYaw: number): boolean {
    if (bs.move) { if (bs.kind === 'light' && bs.mu / bs.move.dur > 0.12) { bs.queued = 'heavy'; return true; } return false; }
    startMove(u, bs, MIL_STYLES[u.id].heavy, 'heavy', aimYaw); bs.ci = -1;
    return true;
  }
  function sig(u: MachineUnit, bs: BS, aimYaw: number): boolean {
    if (bs.move || bs.sigCd > 0) return false;
    startMove(u, bs, MIL_STYLES[u.id].sig, 'sig', aimYaw); bs.ci = -1;
    return true;
  }
  function moveStep(u: MachineUnit, bs: BS, dt: number): void {
    const mv = bs.move!, id = u.id, p = u.root.position;
    bs.mu += dt;
    const uu = bs.mu / mv.dur;
    if (bs.tgt && !up(bs.tgt)) bs.tgt = null;
    if (bs.tgt && !mv.fwd) turnTo(u, yawTo(u, bs.tgt), 12, dt);
    const fx0 = Math.sin(u.yaw), fz0 = Math.cos(u.yaw);
    let vx = 0, vz = 0;
    if (mv.lunge && bs.tgt && mv.lungeU && uu >= mv.lungeU[0] && uu <= mv.lungeU[1]) {
      chest(u, pc); const d = D.bodyDist(bs.tgt, pc, pb);
      const rate = mv.lunge / ((mv.lungeU[1] - mv.lungeU[0]) * mv.dur);
      const step = Math.min(rate * dt, mv.lunge - bs.lunged, Math.max(0, d - 4.5)); // (teen: 3.2; the taller mil forms keep a little room)
      if (step > 0) { const dx = pb.x - pc.x, dz = pb.z - pc.z, l = Math.hypot(dx, dz) || 1; p.x += (dx / l) * step; p.z += (dz / l) * step; bs.lunged += step; vx = (dx / l) * rate; vz = (dz / l) * rate; }
    }
    if (mv.fwd && uu >= mv.fwd[1] && uu <= mv.fwd[2]) {
      if (bs.tgt) { turnTo(u, yawTo(u, bs.tgt), 2.2, dt); chest(u, pc); if (D.bodyDist(bs.tgt, pc, pb) < 3.5) { vx = 0; vz = 0; } else { vx = Math.sin(u.yaw) * mv.fwd[0]; vz = Math.cos(u.yaw) * mv.fwd[0]; } }
      else { vx = Math.sin(u.yaw) * mv.fwd[0]; vz = Math.cos(u.yaw) * mv.fwd[0]; }
      p.x += vx * dt; p.z += vz * dt;
    }
    if (mv.hop && !bs.hopped && uu >= (mv.hopU ?? 0)) { bs.hopped = true; D.hopV[id] = mv.hop; D.hop[id] = Math.max(D.hop[id], 0.01); }
    if (mv.dive && uu >= mv.dive[0] && D.hop[id] > 0.05) {
      bs.dived = true;
      if (bs.tgt) { chest(u, pc); D.bodyDist(bs.tgt, pc, pb); } else pb.set(p.x + fx0 * 16, p.y - D.hop[id], p.z + fz0 * 16);
      const dx = pb.x - p.x, dz = pb.z - p.z, dy = -(D.hop[id] + 0.5), l = Math.hypot(dx, dy, dz) || 1;
      const sp = mv.dive[1], hd = Math.hypot(dx, dz), hk = hd > 4 ? 1 : hd / 4;
      vx = (dx / l) * sp * hk; vz = (dz / l) * sp * hk;
      p.x += vx * dt; p.z += vz * dt;
      D.hopV[id] = Math.min(D.hopV[id], (dy / l) * sp);
    }
    u.speed = vx * fx0 + vz * fz0;
    while (bs.hitI < mv.hits.length) {
      const h = mv.hits[bs.hitI];
      const landed = !!mv.dive && bs.dived && D.hop[id] <= 0.05;
      if (mv.dive ? !(landed || uu >= h.u + 0.15) : uu < h.u) break;
      doHit(u, bs, h, mv);
      bs.hitI++;
      if (mv.dive && landed) bs.mu = Math.max(bs.mu, h.u * mv.dur);
    }
    if (bs.kind === 'light' && bs.queued && uu >= (mv.chainAt ?? 1)) {
      const st = MIL_STYLES[id], keep = bs.tgt, aimY = keep ? yawTo(u, keep) : u.yaw;
      if (bs.queued === 'heavy') { startMove(u, bs, st.heavy, 'heavy', aimY); bs.ci = -1; return; }
      if (bs.ci < 2) { bs.ci++; startMove(u, bs, st.light[bs.ci], 'light', aimY); return; }
    }
    if (uu >= 1) endMove(bs);
  }
  const stunOk = (e: EmberLike): boolean => (stunAt.get(e) ?? -99) <= D.time();
  function doHit(u: MachineUnit, bs: BS, h: Hit, mv: Move): void {
    const id = u.id, p = u.root.position, fx0 = Math.sin(u.yaw), fz0 = Math.cos(u.yaw);
    chest(u, pc);
    const hit: EmberLike[] = [];
    const crusher = h.fx === 'clamp';
    const tryE = (e: EmberLike, reach: number): void => {
      const d = D.bodyDist(e, pc, pb);
      if (d > reach) return;
      dirV.subVectors(pb, pc); dirV.y *= 0.3; if (dirV.lengthSq() < 1e-4) dirV.set(fx0, 0, fz0); dirV.normalize();
      v2.copy(pb).addScaledVector(dirV, -1.5);
      const got = D.strike(u, v2, dirV, h.dmg, fxScale(h.big, u.id === D.active() && FP.k > 0.5), crusher);
      if (got) hit.push(got);
    };
    if (h.arc >= 180) { for (const e of D.embers) if (up(e)) tryE(e, h.reach); }
    else {
      const e = bs.tgt && up(bs.tgt) && D.bodyDist(bs.tgt, pc, pb) <= h.reach ? bs.tgt : inFront(u, h.reach, h.arc * DEG);
      if (e) tryE(e, h.reach);
    }
    const P = B.by[id];
    if (!hit.length) {
      B.whiffs++; P.whiffs++;
      { let nd = 999; for (const e of D.embers) if (up(e)) nd = Math.min(nd, D.bodyDist(e, pc, pb)); B.whiffD.push(Math.round(nd * 10) / 10); if (B.whiffD.length > 40) B.whiffD.shift(); }
      v3.set(p.x + fx0 * 6, p.y + MIL_STYLES[id].chest, p.z + fz0 * 6);
      fx.sparks(v3, dirV.set(fx0, 0.2, fz0), { count: 6, speed: 12, life: 0.25, size: 0.12, color: 0xffffff, color2: 0x8fa8c8 });
    }
    const t = D.time();
    for (const e of hit) {
      bs.hitSet.add(e); B.hits++; P.hits++;
      if (id === D.active()) B.player.hits++;
      chest(u, pc); D.bodyDist(e, pc, pb);
      const dx = pb.x - pc.x, dz = pb.z - pc.z, l = Math.hypot(dx, dz) || 1, nx = dx / l, nz = dz / l;
      const c = Math.cos(e.yaw), sn = Math.sin(e.yaw);
      const side = ((pb.x - e.pos.x) * c - (pb.z - e.pos.z) * sn) >= 0 ? 1 : -1;
      // readable reactions: a flinch on every hit (bigger with the damage), the head knocked by bashes and headbutts,
      // plates levered by kicks and slams, a stagger (gap per monster), a knock-down (short toss, lands toppled)
      e.flinch?.(side, Math.min(1, 0.35 + h.dmg / 40)); B.flinches++;
      if (h.fx === 'horn' || h.fx === 'flip' || h.fx === 'pound' || h.fx === 'dive') e.liftPlate?.(1.2);
      if (h.fx === 'bash' || h.fx === 'counter' || h.fx === 'shield' || h.fx === 'horn' || h.fx === 'hook') e.knockHead?.(side, h.fx === 'hook' ? 0.5 : 0.8);
      if (h.pin) e.pin(h.pin);
      if (h.toss && (downAt.get(e) ?? -99) <= t && !((e.toppled ?? 0) > 0)) {
        // a knock-down has its own gap (a stagger from the chain does not block the launcher / throw)
        e.toss?.(nx * h.toss, nz * h.toss, side, 0.8, 1.4); downAt.set(e, t + 2.2 + DOWN_GAP); stunAt.set(e, t + 2.2 + STUN_GAP); B.knockdowns++;
      } else if (h.stun && stunOk(e)) { e.stun?.(h.stun); stunAt.set(e, t + h.stun + STUN_GAP); B.staggers++; }
      if (!h.toss && h.knock) shoves.push({ e, vx: nx * h.knock / 0.3, vz: nz * h.knock / 0.3, t: 0.3 });
      if (h.big && h.big > 1.25 && !(u.id === D.active() && FP.k > 0.5)) fx.ring(pb, { radius: 2.2 * h.big, color: 0xdfe9ff, life: 0.18, intensity: 1.2 });
    }
    if (hit.length && h.stop) ctx.events.emit('cam.hitstop', { frames: h.stop, at: pb });
    if (hit.length && (h.big ?? 1) > 1.25) ctx.events.emit('cam.shake', { amount: 0.45 * (h.big ?? 1), at: pb, distance: 0 });
    if (h.quake) {
      const [r, dmg] = h.quake;
      v3.set(p.x + fx0 * 3, ctx.level.groundY(p.x + fx0 * 3, p.z + fz0 * 3) + 0.3, p.z + fz0 * 3);
      fx.ring(v3, { radius: r, color: 0xdfe9ff, life: 0.5, ground: true, intensity: 2.2, width: 2.2 });
      fx.dust(v3, { radius: r * 0.7, count: 22, life: 0.9 });
      ctx.level.slam?.(v3, 0.5);
      ctx.swarm?.blast(v3, r);
      for (const e of D.embers) {
        if (!up(e) || bs.hitSet.has(e)) continue;
        if (D.bodyDist(e, v3, pb) > r) continue;
        dirV.subVectors(pb, v3).setY(0).normalize();
        v2.copy(pb).addScaledVector(dirV, -1.5);
        if (D.strike(u, v2, dirV, dmg, 1, false)) { bs.hitSet.add(e); e.flinch?.(1, 0.6); }
      }
    }
    void mv;
  }

  // ------------------------------------------------------------------------------------------------ per machine
  function timers(bs: BS, dt: number): void {
    bs.sigCd = Math.max(0, bs.sigCd - dt); bs.sinceEnd += dt; bs.dashSeen += dt;
    if (bs.fadeT > 0) bs.fadeT = Math.max(0, bs.fadeT - dt);
    bs.flinchT = Math.max(0, bs.flinchT - dt);
  }
  function notReady(u: MachineUnit, bs: BS): boolean {
    if (!u.disabled && D.standK(u.id) >= 1) return false;
    if (bs.move) endMove(bs);
    bs.block = false;
    return true;
  }
  function blockUpdate(u: MachineUnit, bs: BS, want: boolean, dt: number): void {
    if (want && !bs.block) { bs.blockT = 0; B.blocks++; B.by[u.id].blocks++; }
    bs.block = want; if (want) bs.blockT += dt;
  }
  let teachT = 0;
  const api: MilBrawl = {
    player(u, dt) {
      const bs = S[u.id], st = MIL_STYLES[u.id], c = ctx.controls!, aim = ctx.aim!;
      timers(bs, dt);
      if (D.dashT(u.id) > 0) bs.dashSeen = 0;
      if (notReady(u, bs)) { hud(u, bs, false); return false; }
      const near = inFront(u, mainReach(st), 60 * DEG, aim.yaw);
      const fists = !!near || !!bs.move;
      // a DASH cancels a move's recovery (every hit landed, past 55 %)
      if (bs.move && c.hit('dash') && bs.hitI >= bs.move.hits.length && bs.mu / bs.move.dur > 0.55) endMove(bs);
      const aimYaw = aim.yaw;
      if (c.hit('grab')) { if (!sig(u, bs, aimYaw)) ctx.events.emit('ui', { kind: 'buzz' }); }
      else if (c.hit('special')) { if (!heavy(u, bs, aimYaw)) ctx.events.emit('ui', { kind: 'buzz' }); }
      else if (fists && (c.hit('fire') || (c.down('fire') && (bs.move ? bs.kind === 'light' : bs.sinceEnd > 0.06 && bs.sinceEnd < CHAIN_GRACE)))) light(u, bs, aimYaw);
      else if (c.hit('fire') && (D.dashT(u.id) > 0 || bs.dashSeen < DASH_ATK_WIN) && near) light(u, bs, aimYaw);
      blockUpdate(u, bs, c.down('brace') && !bs.move && D.dashT(u.id) <= 0, dt);
      // teach once (wave 1): the set when first in reach standing, the block on the first wind-up close by
      teachT += dt;
      if (near && teachT > 1) D.teach('brawl', `FISTS: ${D.key('fire')} ${st.btn.light} (3-hit chain), ${D.key('special')} ${st.btn.heavy}, ${D.key('grab')} ${st.btn.sig}, ${D.key('brace')} ${st.btn.block}, ${D.key('dash')} then ${D.key('fire')} ${st.btn.dash}. Out of reach ${D.key('fire')} shoots`, 5);
      else if (B.player.moves >= 6 && teachT > 1) D.teach('brawlCam', `${D.key('camera')}: first person (the machine's own fists). ${D.key('camera')} again: back over the shoulder`, 3.4);
      if (near && (near.windup === 'slam' || near.windup === 'sweep')) D.teach('brawlBlock', `${D.key('brace')} BLOCK: raised just before the hit, it takes nothing. Or ${D.key('dash')} out`, 3);
      if (bs.move) moveStep(u, bs, dt);
      hud(u, bs, fists);
      return !!bs.move;
    },
    drive(u, dt) {
      const bs = S[u.id];
      timers(bs, dt);
      if (notReady(u, bs)) return false;
      if (bs.block) { bs.blockT += dt; if (bs.blockT > 1.2) bs.block = false; }
      if (bs.move) moveStep(u, bs, dt);
      return !!bs.move;
    },
    aiAttack(u, e, danger) {
      const bs = S[u.id], id = u.id;
      if (bs.move || D.standK(id) < 1 || u.disabled) return;
      const st = MIL_STYLES[id], yaw = yawTo(u, e);
      if (danger) {
        // the shell and the blades block a wind-up close by; the others leave it to the walk away
        if ((id === 'ASPIDOCHELONE' || id === 'BEHEMOTH') && !bs.block) { blockUpdate(u, bs, true, 0); }
        return;
      }
      bs.block = false;
      bs.aiN++;
      if (bs.sigCd <= 0 && bs.aiN % 3 === 0) { sig(u, bs, yaw); return; }
      startMove(u, bs, st.light[0], 'light', yaw); bs.ci = 0;
      // the AI chains the whole light set, then the heavy every other time
      bs.queued = 'light';
      if (bs.aiN % 2 === 0) bs.aiT = 1; else bs.aiT = 0;
    },
    anim(u, wp, wa) {
      const bs = S[u.id], st = MIL_STYLES[u.id], m = ctx.machines;
      if (!m.robotAnim || !m.formAnim) return false;
      // the AI keeps chaining: after the third light hit queue the heavy (every other set)
      if (u.id !== D.active() && bs.move && bs.kind === 'light') { if (bs.ci < 2) bs.queued = 'light'; else if (bs.aiT > 0) { bs.queued = 'heavy'; bs.aiT = 0; } }
      let track: Key[] | null = null, uu = 0, tw = 1, keep = 0;
      if (bs.move) { track = bs.move.keys; uu = Math.min(1, bs.mu / bs.move.dur); keep = bs.move.keepWalk ?? 0; }
      else if (bs.block) { track = st.block.keys; uu = 0.5; tw = Math.min(1, bs.blockT / 0.1); keep = 1; }
      else if (bs.fadeT > 0 && bs.fadeTrack) { track = bs.fadeTrack; uu = 1; tw = bs.fadeT / FADE; keep = 1 - tw; }
      else if (bs.flinchT > 0) { track = FLINCH_KEYS; uu = 1 - bs.flinchT / FLINCH; keep = 1; }
      else if (u.id === D.active() && FP.k > 0.02 && FP.kind === u.id) { track = st.fpGuard; uu = 0.5; tw = FP.k; keep = 1; }
      if (!track) { m.robotAnim(u.id, { track: null, trackW: 0, keepWalk: 1, lean: 0, bank: 0 }); return false; }
      m.robotAnim(u.id, { track, trackW: tw, keepWalk: keep, lean: 0, bank: 0 });
      m.formAnim(u.id, wp, wa * keep, 3, uu, 0);
      const F = INFO.forms[u.id];
      F.melee = bs.move ? bs.mu : -1; F.cd = bs.sigCd;
      return true;
    },
    hurt(u, amount, at) {
      const bs = S[u.id], st = MIL_STYLES[u.id];
      if (D.standK(u.id) < 1) return amount;
      const mv = bs.move, uu = mv ? bs.mu / mv.dur : 0;
      if (mv?.invuln && uu >= mv.invuln[0] && uu <= mv.invuln[1]) { B.slipped++; return 0; }
      if (bs.block) {
        const a = Math.abs(wrap(Math.atan2(at.x - u.root.position.x, at.z - u.root.position.z) - u.yaw));
        if (a <= st.block.arc * DEG || Math.hypot(at.x - u.root.position.x, at.z - u.root.position.z) < 4) {
          v3.set(u.root.position.x + Math.sin(u.yaw) * 3, u.root.position.y + st.chest, u.root.position.z + Math.cos(u.yaw) * 3);
          fx.glint(v3, { size: 2.5, color: 0xdfe9ff, intensity: 1.5, life: 0.12 }); fx.ring(v3, { radius: 4, color: 0x9fc4ff, life: 0.22, intensity: 1.2 });
          B.blocked++; B.by[u.id].blocked++;
          if (bs.blockT <= st.block.perfect) {
            B.perfect++;
            if (st.block.counter) { bs.block = false; startMove(u, bs, st.block.counter, 'counter', u.yaw); }
            return 0;
          }
          return amount * st.block.k;
        }
      }
      if (!mv && amount > 0) bs.flinchT = FLINCH; // the same short flinch on all five
      if (mv?.armour) return amount * 0.5;
      return amount;
    },
    gunOk(u) {
      const bs = S[u.id];
      if (bs.move || bs.block) return false;
      return !inFront(u, mainReach(MIL_STYLES[u.id]), 60 * DEG, ctx.aim ? ctx.aim.yaw : u.yaw);
    },
    blocking: (id) => S[id].block,
    busy: (id) => !!S[id].move,
    tick(dt) {
      for (let i = shoves.length - 1; i >= 0; i--) {
        const s = shoves[i];
        s.t -= dt;
        if (!up(s.e) || s.t <= 0) { shoves.splice(i, 1); continue; }
        s.e.tow?.(s.vx * dt, s.vz * dt, 0);
      }
    },
    reset(id) {
      for (const k of id ? [id] : UNIT_ORDER) Object.assign(S[k], mk());
      if (!id) { shoves.length = 0; stunAt.clear(); downAt.clear(); }
    },
  };
  function hud(u: MachineUnit, bs: BS, fists: boolean): void {
    const st = MIL_STYLES[u.id];
    B.mode = fists ? 'fists' : 'gun';
    B.move = bs.move ? bs.move.name : '';
    B.kind = bs.kind;
    B.step = bs.kind === 'light' ? bs.ci + 1 : 0;
    B.sigCd = bs.sigCd; B.sigMax = st.sig.cd; B.block = bs.block;
    B.btn = st.btn;
  }
  (globalThis as unknown as { __brawl?: unknown }).__brawl = { S, MIL_STYLES, api };
  return api;
}
