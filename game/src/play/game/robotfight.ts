/**
 * Round 5 (R19, robot fighting owner, 30 Nov): hand-to-hand robot fighting and quick mobility for the teen cast.
 * Owner: "The zords mobility needs to be less sluggish" / "the standing bots ... play as if natural for them to fight in
 * hand to hand combat and certain blasters are helpful but ancillary" / "each zord and each one of their forms ...
 * should each bring unique styles, attacks and types of attacks". (docs/play-round2.md R19, docs/play.md "Robot
 * fighting (R19)".)
 *
 * Only built when TEEN (game/index.ts `rf`); `cast=mil` never creates it. The styles (moves, timings, key tracks,
 * handling) are data in machines/styles.ts; this file plays them:
 * - STANDING ROBOT: camera-relative movement with strafing (legs turn to the move, the torso to the monster), full
 *   speed in about 0.25 s, a snappy stop with a skid; PUNCH (FIRE) mashed or held = the robot's combo chain with a
 *   finisher, each strike stepping toward the monster in front (lunge assist on a melee hit, no gun aim: R6 / R11 stand);
 *   POWER = the signature special on a refill; DASH (Space / pad A) = a burst with brief invulnerability, refills in
 *   1 s, any direction (Kitsune and Phoenix jump with the stick centred; Phoenix glides holding it); the third button
 *   (Shift / pad B) = the blaster (weak per second on purpose) or Aspidochelone's GUARD (front block, a timed guard
 *   counters).
 * - VEHICLE: BOOST on DASH, with each machine's trick (ladder swing, plough ram, crane hook swing, strafing run, bow
 *   ram); quicker handling numbers (VEHICLES in styles.ts, read by game/index.ts in TEEN only).
 * - AI teammates and the bot fight with the same moves (`ai`, the bot presses the same buttons).
 * Every strike goes through the weapons module's melee contact (`deps.strike` = weapons 'claw': sparks, chips, slag,
 * a wound, hit-stop, the damage pop), so damage, TEAM POWER and the kid rules are the game's own.
 */
import * as THREE from 'three';
import { STYLES, VEHICLES, type Hit, type Key, type Move } from '../machines/styles';
import { UNIT_ORDER, type EmberLike, type LevelSolid, type MachineId, type MachineUnit, type PlayCtx } from '../types';
import { INFO } from './info';
import type { FireOpts } from '../weapons';

const DEG = Math.PI / 180;
const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
const GRAVITY = 24;
/** the chest point a strike is measured from (m above the robot's feet) */
const CHEST = 5;
/** after a stagger, the same monster cannot be staggered again for this long (s): the robots open it, not lock it */
const STUN_GAP = 3;
/** seconds a finished move's pose fades back to the idle / walk */
const FADE = 0.18;
/** a PUNCH pressed this soon after a move ended still continues the chain (s) */
const CHAIN_GRACE = 0.35;
/** the in-air pose (knees tucked) and Phoenix's glide (wings spread) */
const AIR: Key[] = [[0, { yL: 1.0, yR: 0.5, zL: 0.4, zR: -0.2, aL: 30, aR: 30, oL: 15, oR: 15, wp: 6 }], [1, { yL: 1.0, yR: 0.5, zL: 0.4, zR: -0.2, aL: 30, aR: 30, oL: 15, oR: 15, wp: 6 }]];
const GLIDE: Key[] = [[0, { wing: 1.3, oL: 50, oR: 50, aL: 10, aR: 10, yL: 0.8, yR: 0.8, zL: -0.3, zR: -0.3, wp: 14, tail: 24 }], [1, { wing: 1.3, oL: 50, oR: 50, aL: 10, aR: 10, yL: 0.8, yR: 0.8, zL: -0.3, zR: -0.3, wp: 14, tail: 24 }]];

/** what the kid HUD shows for the robot you drive (ui/kid.ts reads it) */
export const RF_HUD = {
  on: false, punch: 'PUNCH', power: 'POWER', third: 'BLAST', dash: 'DASH',
  powerFill: 1, dashFill: 1, thirdFill: 1, thirdOn: false, punchOn: false, powerOn: false, dashOn: false, hasThird: true,
  /** vehicle form: BOOST */
  boostFill: 1, boostOn: false, trick: '',
  /** the robot's own move names (start sheet, tests) */
  move: { punch: '', power: '', third: '', dash: '' },
};
type Src = 'melee' | 'power' | 'blast' | 'trick' | 'vehicle';
/** tests: per machine and total, raw damage by source; counts of moves */
export const RF_STATS = {
  dmg: { melee: 0, power: 0, blast: 0, trick: 0, vehicle: 0 } as Record<Src, number>,
  by: {} as Record<string, Record<Src, number>>,
  moves: 0, combos: 0, finishers: 0, powers: 0, dashes: 0, jumps: 0, dodges: 0, guards: 0, counters: 0, boosts: 0, tricks: 0, whiffs: 0, props: 0,
  log: [] as string[],
};
for (const id of UNIT_ORDER) RF_STATS.by[id] = { melee: 0, power: 0, blast: 0, trick: 0, vehicle: 0 };

export interface RFDeps {
  ctx: PlayCtx;
  units: Record<MachineId, MachineUnit>;
  embers: readonly EmberLike[];
  standK(id: MachineId): number;
  live(e: EmberLike): boolean;
  /** closest point on a monster's body to p (out) and the distance */
  bodyDist(e: EmberLike, p: THREE.Vector3, out: THREE.Vector3): number;
  /** a melee contact through the weapons module at `at` (within 4 m of the body); the monster struck, or null */
  strike(u: MachineUnit, at: THREE.Vector3, dir: THREE.Vector3, dmg: number, scale: number): EmberLike | null;
  /** the AI's own aim at its target (lead and a miss that grows with range) */
  aiAim(u: MachineUnit, speed: number, out: THREE.Vector3): THREE.Vector3;
  hop: Record<MachineId, number>;
  hopV: Record<MachineId, number>;
  fireCd: Record<MachineId, number>;
  time(): number;
  active(): MachineId;
}

interface RS {
  vx: number; vz: number; wp: number; back: boolean;
  move: Move | null; kind: 'combo' | 'power' | 'dash' | 'air' | 'counter' | ''; mu: number; ci: number; queued: boolean; sinceEnd: number;
  tgt: EmberLike | null; lunged: number; hitI: number; hopped: boolean; dived: boolean; hitSet: Set<EmberLike>;
  fadeT: number; fadeTrack: Key[] | null;
  dashT: number; dashCd: number; dashX: number; dashZ: number; invT: number; dashAtkT: number;
  powerCd: number; altT: number; blastI: number;
  guard: boolean; guardT: number; glide: boolean;
  skidT: number; lean: number; bank: number; twist: number; prevYaw: number; yawRate: number;
  chain: { stop(): void } | null; chainE: EmberLike | null;
  // vehicle
  boostT: number; boostCd: number; rammed: boolean; strafeT: number;
  // ai
  aiT: number; aiSide: number; aiJumpT: number;
}

export interface RobotFight {
  /** the player's standing robot this tick (true = handled; game/index.ts returns) */
  player(u: MachineUnit, dt: number): boolean;
  /** an AI teammate's standing robot this tick, fighting `e` */
  ai(u: MachineUnit, dt: number, e: EmberLike): void;
  /** animation inputs for a standing robot (every tick, after the move) */
  anim(u: MachineUnit, dt: number): void;
  /** the vehicle's BOOST and trick (player: after its drive; AI: after its steering) */
  vehicle(u: MachineUnit, dt: number, player: boolean, e: EmberLike | null): void;
  /** damage a machine is about to take: dodged (0), guarded, armoured */
  hurt(u: MachineUnit, amount: number, at: THREE.Vector3): number;
  /** share of a blast's shove this machine takes (Behemoth's armour and armoured moves: 0) */
  shoveK(id: MachineId): number;
  /** busy in a move (no form change) */
  busy(id: MachineId): boolean;
  /** small props (lamps, barriers) never block a machine (they shiver as it passes) */
  passes(s: LevelSolid): boolean;
  /** per tick for every machine (cooldowns, shoves, props) */
  tick(dt: number): void;
  /** a change of form or a reset: drop moves */
  reset(id?: MachineId): void;
  /** teen vehicle numbers for game/index.ts */
  speed(id: MachineId): number;
  handling(id: MachineId): { accel: number; brake: number; turn: number; radius: number; reverse: number; hop: number };
  state: Record<MachineId, RS>;
}

export function createRobotFight(D: RFDeps): RobotFight {
  const { ctx, units } = D;
  const S: Record<MachineId, RS> = {} as never;
  const mk = (): RS => ({
    vx: 0, vz: 0, wp: 0, back: false, move: null, kind: '', mu: 0, ci: 0, queued: false, sinceEnd: 9, tgt: null, lunged: 0, hitI: 0, hopped: false, dived: false, hitSet: new Set(),
    fadeT: 0, fadeTrack: null, dashT: 0, dashCd: 0, dashX: 0, dashZ: 1, invT: 0, dashAtkT: 0, powerCd: 0, altT: -1, blastI: 0, guard: false, guardT: 0, glide: false,
    skidT: 0, lean: 0, bank: 0, twist: 0, prevYaw: 0, yawRate: 0, chain: null, chainE: null, boostT: 0, boostCd: 0, rammed: false, strafeT: 0, aiT: 0, aiSide: 1, aiJumpT: 0,
  });
  for (const id of UNIT_ORDER) S[id] = mk();
  const stunAt = new Map<EmberLike, number>();
  const shoves: { e: EmberLike; vx: number; vz: number; t: number }[] = [];
  const propT = new Map<LevelSolid, number>();
  const near: LevelSolid[] = [];
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), pc = new THREE.Vector3(), pb = new THREE.Vector3(), dirV = new THREE.Vector3(), m0 = new THREE.Vector3();
  const src: Record<MachineId, Src> = { KITSUNE: 'melee', BEHEMOTH: 'melee', LADON: 'melee', PHOENIX: 'melee', ASPIDOCHELONE: 'melee' };
  const weapons = (ctx as unknown as { weapons?: { fire(kind: string, m: THREE.Vector3, aim: unknown, owner: string, o?: FireOpts): number } }).weapons;
  const fx = ctx.fx;

  // ---- damage tally (raw weapon damage: claw = the robot's melee / power / trick; anything else by form)
  ctx.events.on('weapon.hit', (h) => {
    const id = h.owner as MachineId;
    if (!units[id] || h.damage <= 0 || !h.target || h.target.startsWith('wreck')) return;
    const s: Src = h.kind === 'claw' ? src[id] : D.standK(id) >= 1 ? 'blast' : 'vehicle';
    RF_STATS.dmg[s] += h.damage; RF_STATS.by[id][s] += h.damage;
  });

  const chest = (u: MachineUnit, out: THREE.Vector3): THREE.Vector3 => out.set(u.root.position.x, u.root.position.y + CHEST, u.root.position.z);
  const up = (e: EmberLike): boolean => D.live(e) && e.exposed;
  /** the monster to face: the nearest one up whose body is within `r` m */
  function nearest(u: MachineUnit, r: number): EmberLike | null {
    chest(u, pc);
    let best: EmberLike | null = null, bd = r;
    for (const e of D.embers) { if (!up(e)) continue; const d = D.bodyDist(e, pc, v1); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  /** the monster in front for a move's lunge (cone, generous) */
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

  // ------------------------------------------------------------------------------------------------ moves
  function startMove(u: MachineUnit, rs: RS, mv: Move, kind: RS['kind'], aimYaw: number): void {
    rs.move = mv; rs.kind = kind; rs.mu = 0; rs.hitI = 0; rs.lunged = 0; rs.hopped = false; rs.dived = false; rs.queued = false; rs.hitSet.clear();
    rs.fadeT = 0; rs.guard = false; rs.glide = false; rs.dashT = 0; rs.dashAtkT = 0;
    const reach = Math.max(...mv.hits.map((h) => h.reach)) + (mv.lunge ?? 0) + 8;
    rs.tgt = inFront(u, reach, 75 * DEG, aimYaw) ?? inFront(u, reach, 75 * DEG, u.yaw);
    // face it at once (most of the way): the strike goes where the monster is
    if (rs.tgt) { const w = yawTo(u, rs.tgt); u.yaw = wrap(u.yaw + clamp(wrap(w - u.yaw), -1.2, 1.2)); }
    else if (Math.abs(wrap(aimYaw - u.yaw)) < 2.6) u.yaw = wrap(u.yaw + clamp(wrap(aimYaw - u.yaw), -1, 1));
    RF_STATS.moves++;
    if (kind === 'power') { RF_STATS.powers++; rs.powerCd = (STYLES[u.id].power.cd); }
    if (kind === 'combo' && rs.ci === STYLES[u.id].combo.length - 1) RF_STATS.finishers++;
    if (kind === 'counter') RF_STATS.counters++;
    INFO.forms[u.id].melees++;
  }
  function endMove(u: MachineUnit, rs: RS): void {
    if (!rs.move) return;
    rs.fadeTrack = rs.move.keys; rs.fadeT = FADE;
    if (rs.kind === 'combo') { rs.sinceEnd = 0; if (rs.ci >= STYLES[u.id].combo.length - 1) { rs.ci = -1; RF_STATS.combos++; } }
    else rs.sinceEnd = 9;
    if (rs.chain) { rs.chain.stop(); rs.chain = null; }
    rs.move = null; rs.kind = '';
  }
  function punch(u: MachineUnit, rs: RS, aimYaw: number, hold: boolean): void {
    const st = STYLES[u.id];
    const air = D.hop[u.id] > 1.2;
    if (rs.move) {
      if (rs.kind === 'combo' && rs.mu / rs.move.dur > 0.12) rs.queued = true;
      if (rs.kind === 'dash' && st.dashAtk) { startMove(u, rs, st.dashAtk, 'air', aimYaw); }
      return;
    }
    if (hold && rs.sinceEnd > CHAIN_GRACE + 0.25 && rs.ci === -1) { /* a held button rests a beat after a finisher */ }
    if (rs.dashT > 0 || rs.dashAtkT > 0) { if (st.dashAtk) { rs.dashT = 0; rs.dashAtkT = 0; startMove(u, rs, st.dashAtk, 'air', aimYaw); return; } }
    if (air && st.air) { startMove(u, rs, st.air, 'air', aimYaw); return; }
    if (rs.sinceEnd > CHAIN_GRACE || rs.ci >= st.combo.length - 1) rs.ci = -1;
    rs.ci = (rs.ci + 1) % st.combo.length;
    startMove(u, rs, st.combo[rs.ci], 'combo', aimYaw);
  }
  function moveStep(u: MachineUnit, rs: RS, dt: number): void {
    const mv = rs.move!, id = u.id, p = u.root.position;
    rs.mu += dt;
    const uu = rs.mu / mv.dur;
    if (rs.tgt && !up(rs.tgt)) rs.tgt = null;
    if (rs.tgt && !mv.fwd) turnTo(u, yawTo(u, rs.tgt), 14, dt);
    const fx0 = Math.sin(u.yaw), fz0 = Math.cos(u.yaw);
    // lunge assist: step toward the monster in front (never closer than 3 m to its body)
    let vx = 0, vz = 0;
    if (mv.lunge && rs.tgt && mv.lungeU && uu >= mv.lungeU[0] && uu <= mv.lungeU[1]) {
      chest(u, pc); const d = D.bodyDist(rs.tgt, pc, pb);
      const rate = mv.lunge / ((mv.lungeU[1] - mv.lungeU[0]) * mv.dur);
      const step = Math.min(rate * dt, mv.lunge - rs.lunged, Math.max(0, d - 3.2));
      if (step > 0) { const dx = pb.x - pc.x, dz = pb.z - pc.z, l = Math.hypot(dx, dz) || 1; p.x += (dx / l) * step; p.z += (dz / l) * step; rs.lunged += step; vx = (dx / l) * rate; vz = (dz / l) * rate; }
    }
    if (mv.fwd && uu >= mv.fwd[1] && uu <= mv.fwd[2]) {
      // charges and slides: straight on, steering a little toward the monster
      if (rs.tgt) turnTo(u, yawTo(u, rs.tgt), 2.2, dt);
      vx = Math.sin(u.yaw) * mv.fwd[0]; vz = Math.cos(u.yaw) * mv.fwd[0];
      p.x += vx * dt; p.z += vz * dt;
    }
    if (mv.hop && !rs.hopped && uu >= (mv.hopU ?? 0)) { rs.hopped = true; D.hopV[id] = mv.hop; D.hop[id] = Math.max(D.hop[id], 0.01); if (id === 'KITSUNE' || id === 'PHOENIX') RF_STATS.jumps++; }
    // Phoenix's dives: straight at the monster's body (or 16 m ahead on the ground)
    if (mv.dive && uu >= mv.dive[0] && D.hop[id] > 0.05) {
      rs.dived = true;
      if (rs.tgt) { chest(u, pc); D.bodyDist(rs.tgt, pc, pb); } else pb.set(p.x + fx0 * 16, p.y - D.hop[id], p.z + fz0 * 16);
      const dx = pb.x - p.x, dz = pb.z - p.z, dy = -(D.hop[id] + 0.5), l = Math.hypot(dx, dy, dz) || 1;
      const sp = mv.dive[1];
      const hd = Math.hypot(dx, dz);
      const hk = hd > 4 ? 1 : hd / 4; // no overshoot past the body
      vx = (dx / l) * sp * hk; vz = (dz / l) * sp * hk;
      p.x += vx * dt; p.z += vz * dt;
      D.hopV[id] = Math.min(D.hopV[id], (dy / l) * sp);
    }
    rs.vx = vx; rs.vz = vz;
    // the hits (a dive's hit lands when it touches down)
    while (rs.hitI < mv.hits.length) {
      const h = mv.hits[rs.hitI];
      const landed = !!mv.dive && rs.dived && D.hop[id] <= 0.05;
      if (mv.dive ? !(landed || uu >= h.u + 0.15) : uu < h.u) break;
      doHit(u, rs, h, mv);
      rs.hitI++;
      if (mv.dive && landed) { rs.mu = Math.max(rs.mu, h.u * mv.dur); }
    }
    // Ladon's chain: the hook flies out at chain[0] and holds until the yank
    if (mv.chain && !rs.chain && uu >= mv.chain[0] && uu < mv.chain[1] + 0.05) {
      const e = inFront(u, 48, 40 * DEG) ?? rs.tgt;
      if (e) {
        rs.chainE = e; rs.tgt = e;
        const a = (): THREE.Vector3 => { if (!ctx.machines.teenPoint?.(id, 'jaw', v3)) chest(u, v3); return v3; };
        const b = (): THREE.Vector3 => { chest(u, pc); D.bodyDist(e, pc, pb); return pb; };
        rs.chain = fx.arcLink(a, b, { color: 0xbfe8ff, jitter: 0.08, width: 0.35, intensity: 2 });
      }
    }
    // chain on: the next move of the combo, as soon as it may
    if (rs.kind === 'combo' && rs.queued && uu >= (mv.chainAt ?? 1)) {
      const st = STYLES[id];
      if (rs.ci < st.combo.length - 1) { rs.ci++; const keep = rs.tgt; startMove(u, rs, st.combo[rs.ci], 'combo', keep ? yawTo(u, keep) : u.yaw); return; }
    }
    if (uu >= 1) endMove(u, rs);
  }
  function stunOk(e: EmberLike): boolean { return (stunAt.get(e) ?? -99) <= D.time(); }
  /** one strike: every monster it reaches (the one in front, or all round for spins), then what it does to them */
  function doHit(u: MachineUnit, rs: RS, h: Hit, mv: Move): void {
    const id = u.id, p = u.root.position;
    const fx0 = Math.sin(u.yaw), fz0 = Math.cos(u.yaw);
    chest(u, pc);
    src[id] = rs.kind === 'power' ? 'power' : 'melee';
    const hit: EmberLike[] = [];
    let any = false;
    const tryE = (e: EmberLike, from: THREE.Vector3, reach: number): void => {
      const d = D.bodyDist(e, from, pb);
      if (d > reach) return;
      dirV.subVectors(pb, pc); dirV.y *= 0.3; if (dirV.lengthSq() < 1e-4) dirV.set(fx0, 0, fz0); dirV.normalize();
      v2.copy(pb).addScaledVector(dirV, -1.5);
      const got = D.strike(u, v2, dirV, h.dmg, h.big ?? 1);
      if (got) { hit.push(got); any = true; }
    };
    if (h.ahead) {
      // a throw with range (the shield): whatever it passes near, along the robot's front
      v3.set(p.x + fx0 * h.ahead, p.y + CHEST, p.z + fz0 * h.ahead);
      for (const e of D.embers) if (up(e)) { const d0 = D.bodyDist(e, v3, pb); if (d0 < 7 || (rs.tgt === e && D.bodyDist(e, pc, pb) < h.reach)) { tryE(e, pc, h.reach + 2); } }
    } else if (h.arc >= 180) {
      for (const e of D.embers) if (up(e)) tryE(e, pc, h.reach);
    } else {
      // the chain hook strikes what it is hooked to, wherever that is now
      const hooked = mv.chain ? rs.chainE : null;
      const e = hooked && up(hooked) ? hooked : (rs.tgt && up(rs.tgt) && D.bodyDist(rs.tgt, pc, pb) <= h.reach) ? rs.tgt : inFront(u, h.reach, h.arc * DEG);
      if (e) tryE(e, pc, h.reach);
    }
    if (!any) {
      RF_STATS.whiffs++;
      v3.set(p.x + fx0 * 6, p.y + CHEST, p.z + fz0 * 6);
      fx.sparks(v3, dirV.set(fx0, 0.2, fz0), { count: 6, speed: 12, life: 0.25, size: 0.12, color: 0xffffff, color2: 0x8fa8c8 });
    }
    const t = D.time();
    for (const e of hit) {
      rs.hitSet.add(e);
      chest(u, pc); D.bodyDist(e, pc, pb);
      const dx = pb.x - pc.x, dz = pb.z - pc.z, l = Math.hypot(dx, dz) || 1, nx = dx / l, nz = dz / l;
      const c = Math.cos(e.yaw), sn = Math.sin(e.yaw);
      const side = ((pb.x - e.pos.x) * c - (pb.z - e.pos.z) * sn) >= 0 ? 1 : -1;
      e.flinch?.(side, Math.min(1, h.dmg / 30));
      if (h.fx === 'horn' || h.fx === 'flip' || h.fx === 'pound') e.liftPlate?.(1.2);
      if (h.fx === 'bash' || h.fx === 'counter' || h.fx === 'shield') e.knockHead?.(side, 0.6);
      if (h.pin) e.pin(h.pin);
      if (h.stun && stunOk(e)) { e.stun?.(h.stun); stunAt.set(e, t + h.stun + STUN_GAP); }
      if (h.toss) e.toss?.(nx * h.toss, nz * h.toss, side, 0.9, 1.4);
      else if (mv.chain) shoves.push({ e, vx: -nx * mv.chain[2] / 0.35, vz: -nz * mv.chain[2] / 0.35, t: 0.35 });
      else if (h.knock) shoves.push({ e, vx: nx * h.knock / 0.3, vz: nz * h.knock / 0.3, t: 0.3 });
      if (h.big && h.big > 1.25) {
        fx.ring(pb, { radius: 5 * h.big, color: 0xffffff, life: 0.35, intensity: 2.6 });
        fx.glint(pb, { size: 6 * h.big, color: 0xffffff, intensity: 3.4, life: 0.16 });
      }
    }
    if (any && h.stop) ctx.events.emit('cam.hitstop', { frames: h.stop, at: pb });
    if (any && (h.big ?? 1) > 1.25) ctx.events.emit('cam.shake', { amount: 0.5 * (h.big ?? 1), at: pb, distance: 0 });
    // a ground shockwave (Behemoth's pound, Phoenix's dives)
    if (h.quake) {
      const [r, dmg] = h.quake;
      v3.set(p.x + fx0 * 3, ctx.level.groundY(p.x + fx0 * 3, p.z + fz0 * 3) + 0.3, p.z + fz0 * 3);
      fx.ring(v3, { radius: r, color: 0xfff1d6, life: 0.5, ground: true, intensity: 2.2, width: 2.2 });
      fx.dust(v3, { radius: r * 0.7, count: 22, life: 0.9 });
      ctx.level.slam?.(v3, 0.5);
      ctx.swarm?.blast(v3, r);
      for (const e of D.embers) {
        if (!up(e) || rs.hitSet.has(e)) continue;
        const d = D.bodyDist(e, v3, pb);
        if (d > r) continue;
        dirV.subVectors(pb, v3).setY(0).normalize();
        v2.copy(pb).addScaledVector(dirV, -1.5);
        if (D.strike(u, v2, dirV, dmg, 1)) { rs.hitSet.add(e); if (h.stun && stunOk(e)) { e.stun?.(h.stun * 0.6); stunAt.set(e, t + h.stun + STUN_GAP); } }
      }
    }
    if (h.fx === 'dive' && rs.kind === 'power') fx.impact?.(v3.set(p.x + fx0 * 2, p.y + 1, p.z + fz0 * 2), { power: 1.3, radius: 10 });
  }

  // ------------------------------------------------------------------------------------------------ the robot's step
  interface Intent { mx: number; mz: number; mag: number; punch: boolean; punchHeld: boolean; power: boolean; dash: boolean; jump?: boolean; dashHeld: boolean; third: boolean; thirdHeld: boolean; aim: THREE.Vector3 | null; aimYaw: number }
  const IN: Intent = { mx: 0, mz: 0, mag: 0, punch: false, punchHeld: false, power: false, dash: false, dashHeld: false, third: false, thirdHeld: false, aim: null, aimYaw: 0 };
  const aimPt = new THREE.Vector3();
  function step(u: MachineUnit, dt: number, I: Intent, isPlayer: boolean): void {
    const id = u.id, st = STYLES[id], rs = S[id], p = u.root.position;
    rs.dashCd = Math.max(0, rs.dashCd - dt); rs.invT = Math.max(0, rs.invT - dt); rs.skidT = Math.max(0, rs.skidT - dt); rs.dashAtkT = Math.max(0, rs.dashAtkT - dt);
    rs.sinceEnd += dt;
    if (rs.fadeT > 0) rs.fadeT = Math.max(0, rs.fadeT - dt);
    if (rs.altT >= 0) { rs.altT += dt; if (rs.altT > 0.6) rs.altT = -1; }
    if (u.disabled || D.standK(id) < 1) {
      // still changing (or down): it stands its ground
      if (rs.move) endMove(u, rs);
      rs.vx *= Math.exp(-dt * 10); rs.vz *= Math.exp(-dt * 10); u.speed = Math.hypot(rs.vx, rs.vz); rs.guard = false;
      return;
    }
    const air = D.hop[id] > 0.05;
    const faceE = nearest(u, 45);
    // ---- buttons
    if (I.dash && !rs.move && rs.dashCd <= 0) startDash(u, rs, I, air);
    else if (I.dash && rs.move && rs.dashCd <= 0 && rs.kind !== 'dash' && rs.hitI >= rs.move.hits.length && rs.mu / rs.move.dur > 0.55) { endMove(u, rs); startDash(u, rs, I, air); } // dash cancels a move's recovery
    if (st.jump?.glide && air && I.dashHeld && !rs.move && D.hopV[id] < 0) rs.glide = true; else if (!I.dashHeld || !air) rs.glide = false;
    if (I.power && !rs.move && rs.powerCd <= 0) startMove(u, rs, st.power, 'power', I.aimYaw);
    else if (I.punch || (I.punchHeld && (rs.move ? rs.kind === 'combo' : rs.sinceEnd > 0.06))) punch(u, rs, I.aimYaw, !I.punch);
    // the third button: GUARD (Aspidochelone) or the blaster
    if (st.guard) {
      const want = I.thirdHeld && !rs.move && rs.dashT <= 0;
      if (want && !rs.guard) { rs.guardT = 0; RF_STATS.guards++; }
      rs.guard = want; if (want) rs.guardT += dt;
    } else if (st.blast && I.thirdHeld && !rs.move && rs.dashT <= 0 && D.fireCd[id] <= 0 && I.aim) blast(u, rs, I.aim);
    // ---- motion
    if (rs.move) moveStep(u, rs, dt);
    else if (rs.dashT > 0) {
      rs.dashT -= dt;
      const sp = st.dash.dist / st.dash.dur;
      rs.vx = rs.dashX * sp; rs.vz = rs.dashZ * sp;
      p.x += rs.vx * dt; p.z += rs.vz * dt;
      if (rs.dashT <= 0) { rs.vx *= 0.45; rs.vz *= 0.45; rs.dashAtkT = 0.15; }
    } else {
      const top = st.run * (rs.guard ? 0.3 : 1);
      const tx = I.mx * top * I.mag, tz = I.mz * top * I.mag;
      const cur = Math.hypot(rs.vx, rs.vz), want = Math.hypot(tx, tz);
      // speeding up: full speed in `accel` s; stopping or turning hard: in about 0.12 s (snappy)
      const same = want > 0.1 && cur > 0.1 ? (tx * rs.vx + tz * rs.vz) / (want * cur) : 1;
      const rate = (want > cur && same > 0.3 ? st.run / st.accel : st.run / 0.12) * (air ? (rs.glide ? 0.35 : 0.5) : 1);
      let dx = tx - rs.vx, dz = tz - rs.vz;
      const dl = Math.hypot(dx, dz), mx = rate * dt;
      if (dl > mx) { dx *= mx / dl; dz *= mx / dl; }
      if (want < 0.5 && cur > st.run * 0.6 && !air && rs.skidT <= 0) { rs.skidT = 0.22; v3.set(p.x, p.y + 0.3, p.z); fx.dust(v3, { radius: 3, count: 10, life: 0.6 }); }
      rs.vx += dx; rs.vz += dz;
      if (rs.glide) { const g = st.jump!.glide!; D.hopV[id] = Math.max(D.hopV[id] + GRAVITY * 0.85 * dt, -g); }
      p.x += rs.vx * dt; p.z += rs.vz * dt;
    }
    const sp = Math.hypot(rs.vx, rs.vz);
    u.speed = sp;
    // ---- facing: legs to the move, the torso to the monster; backing away from it walks backward
    rs.back = false;
    if (!rs.move && rs.dashT <= 0) {
      const faceYaw = faceE ? yawTo(u, faceE) : null;
      let legs = u.yaw;
      if (sp > 1) {
        const mvYaw = Math.atan2(rs.vx, rs.vz);
        if (faceYaw !== null && Math.abs(wrap(mvYaw - faceYaw)) > 1.95) { legs = wrap(mvYaw + Math.PI); rs.back = true; }
        else legs = mvYaw;
      } else if (faceYaw !== null) legs = faceYaw;
      else if (I.mag > 0.1) legs = Math.atan2(I.mx, I.mz);
      if (rs.guard && faceYaw !== null) legs = faceYaw;
      turnTo(u, legs, st.turn, dt);
      const rel = faceYaw !== null ? wrap(faceYaw - u.yaw) / DEG : 0;
      const tw = clamp(rel - Math.sign(rel) * 40, -70, 70) * (Math.abs(rel) > 40 ? 1 : 0);
      rs.twist += (tw - rs.twist) * Math.min(1, dt * 10);
    } else rs.twist += (0 - rs.twist) * Math.min(1, dt * 12);
    rs.yawRate = wrap(u.yaw - rs.prevYaw) / Math.max(dt, 1e-4); rs.prevYaw = u.yaw;
    void isPlayer;
  }
  function startDash(u: MachineUnit, rs: RS, I: Intent, air: boolean): void {
    const st = STYLES[u.id];
    // a jump (stick centred) for the jumpers on the ground
    // round 5 integrator: JUMP is its own button (Space / A); DASH (F / X, or Space / A on a robot that cannot jump) always dashes
    if (st.jump && I.jump && !air) {
      D.hopV[u.id] = st.jump.v; D.hop[u.id] = Math.max(D.hop[u.id], 0.01); rs.dashCd = 0.5; RF_STATS.jumps++;
      v3.set(u.root.position.x, u.root.position.y + 0.3, u.root.position.z); fx.dust(v3, { radius: 4, count: 12, life: 0.6 });
      return;
    }
    let dx = I.mx, dz = I.mz;
    if (I.mag < 0.25) { dx = -Math.sin(u.yaw); dz = -Math.cos(u.yaw); } // no stick: hop back
    const l = Math.hypot(dx, dz) || 1;
    rs.dashX = dx / l; rs.dashZ = dz / l;
    rs.dashT = st.dash.dur; rs.invT = st.dash.inv; rs.dashCd = st.dash.cd; rs.guard = false;
    rs.fadeT = 0;
    RF_STATS.dashes++;
    v3.set(u.root.position.x, u.root.position.y + 0.4, u.root.position.z);
    fx.dust(v3, { radius: 3.5, count: 12, life: 0.55 });
    fx.ring(v3, { radius: 4, color: 0xffffff, life: 0.25, ground: true, intensity: 1.4 });
    ctx.events.emit('special', { id: u.id, kind: 'dash', at: u.root.position });
    if (air) D.hopV[u.id] = Math.max(D.hopV[u.id], 3);
  }
  function blast(u: MachineUnit, rs: RS, aim: THREE.Vector3): void {
    const B = STYLES[u.id].blast!;
    if (!weapons) return;
    D.fireCd[u.id] = B.gap;
    const o: FireOpts = { damage: B.damage };
    const n = B.kind === 'shotgun' ? 2 : 1;
    for (let i = 0; i < n; i++) {
      if (!ctx.machines.teenPoint?.(u.id, 'alt', m0, rs.blastI)) u.muzzle(m0);
      rs.blastI = (rs.blastI + (B.kind === 'tailshot' ? 4 : 1)) % 9;
      if (B.kind === 'lance') { dirV.subVectors(aim, m0).normalize(); weapons.fire('lance', m0, dirV, u.id, { damage: B.damage, scale: 0.8, reach: 260 }); }
      else if (B.kind === 'mine') { m0.y -= 1.2; weapons.fire('mine', m0, { point: aim, dir: null }, u.id, o); }
      else weapons.fire(B.kind, m0, { point: aim, dir: null }, u.id, B.kind === 'tailshot' ? { damage: B.damage, spread: 0.003 } : o);
    }
    rs.altT = 0; INFO.forms[u.id].alts++;
    ctx.events.emit('fire', { from: u.id, at: m0, to: aim, power: 0.35 });
  }

  // ------------------------------------------------------------------------------------------------ player / AI
  const api: RobotFight = {
    state: S,
    player(u, dt) {
      const c = ctx.controls!, aim = ctx.aim!;
      const mx = c.moveX, my = c.moveY, mag = Math.min(1, Math.hypot(mx, my));
      const cy = Math.cos(aim.yaw), sy = Math.sin(aim.yaw);
      let wx = sy * my - cy * mx, wz = cy * my + sy * mx;
      const l = Math.hypot(wx, wz); if (l > 1e-4) { wx /= l; wz /= l; }
      IN.mx = mag > 0.08 ? wx : 0; IN.mz = mag > 0.08 ? wz : 0; IN.mag = mag > 0.08 ? mag : 0;
      // round 5 integrator (one scheme for every form): PUNCH click / RT, DASH F / X (also X / D-pad down), JUMP Space / A
      // (a robot that cannot jump dashes on it); F / X no longer doubles PUNCH
      const jumpHit = c.hit('hop'), canJump = !!STYLES[u.id].jump;
      IN.punch = c.hit('fire'); IN.punchHeld = c.down('fire');
      IN.power = c.hit('special'); IN.dash = jumpHit || c.hit('grab') || c.hit('dash'); IN.jump = jumpHit && canJump; IN.dashHeld = c.down('hop');
      IN.third = c.hit('brace'); IN.thirdHeld = c.down('brace');
      aimPt.copy(aim.point); IN.aim = aimPt; IN.aimYaw = mag > 0.3 ? Math.atan2(wx, wz) : aim.yaw;
      step(u, dt, IN, true);
      return true;
    },
    ai(u, dt, e) {
      const id = u.id, st = STYLES[id], rs = S[id], p = u.root.position;
      IN.punch = false; IN.punchHeld = false; IN.power = false; IN.dash = false; IN.jump = false; IN.dashHeld = false; IN.third = false; IN.thirdHeld = false; IN.aim = null; IN.mag = 0; IN.mx = 0; IN.mz = 0; IN.aimYaw = u.yaw;
      rs.aiT -= dt; rs.aiJumpT -= dt;
      if (!up(e)) {
        // nothing to hit: stay near the player's machine
        const L = units[D.active()].root.position;
        const k = UNIT_ORDER.indexOf(id), ox = [-14, 14, -26, 26, 0][k], oz = [-8, -8, -18, -18, -12][k];
        const gx = L.x + ox - p.x, gz = L.z + oz - p.z, gd = Math.hypot(gx, gz);
        if (gd > 6) { IN.mx = gx / gd; IN.mz = gz / gd; IN.mag = Math.min(1, gd / 20); }
        step(u, dt, IN, false);
        return;
      }
      chest(u, pc);
      const d = D.bodyDist(e, pc, pb);
      const wu = e.windup ?? '', left = e.windLeft ?? 9;
      const dCenter = Math.hypot(e.pos.x - p.x, e.pos.z - p.z);
      const danger = ((wu === 'slam' || wu === 'sweep') && left < 0.55 && dCenter < 30) || (e.state === 'tell' && Math.hypot(e.target.x - p.x, e.target.z - p.z) < 20 && left < 0.6);
      // the flank, its own side, at its fighting distance
      const fx1 = Math.sin(e.yaw), fz1 = Math.cos(e.yaw);
      if (rs.aiT <= 0) { rs.aiT = 2.5 + (UNIT_ORDER.indexOf(id) * 0.37) % 1.2; const sd = ((p.x - e.pos.x) * fz1 - (p.z - e.pos.z) * fx1); rs.aiSide = sd >= 0 ? 1 : -1; }
      const along = clamp((p.x - e.pos.x) * fx1 + (p.z - e.pos.z) * fz1, -11, 11);
      const off = 7.5 + st.ai.reach;
      let gx = e.pos.x + fx1 * along + fz1 * rs.aiSide * off - p.x, gz = e.pos.z + fz1 * along - fx1 * rs.aiSide * off - p.z;
      if (danger) {
        // get out: dash away (or guard, for the shell)
        gx = p.x - (e.state === 'tell' ? e.target.x : e.pos.x); gz = p.z - (e.state === 'tell' ? e.target.z : e.pos.z);
        const gl = Math.hypot(gx, gz) || 1; gx /= gl; gz /= gl;
        if (st.guard && e.state !== 'tell' && d < 24) { IN.thirdHeld = true; }
        else { IN.mx = gx; IN.mz = gz; IN.mag = 1; if (rs.dashCd <= 0) IN.dash = true; }
      } else {
        const gd = Math.hypot(gx, gz);
        if (gd > 2.5 && !(d < st.ai.reach && gd < 6)) { IN.mx = gx / gd; IN.mz = gz / gd; IN.mag = Math.min(1, gd / 8); }
        IN.aimYaw = Math.atan2(pb.x - pc.x, pb.z - pc.z);
        const reachK = st.combo[0].hits[0].reach + 2;
        if (d < reachK) {
          IN.punchHeld = true; IN.punch = !rs.move;
          if (rs.powerCd <= 0 && !rs.move && (rs.sinceEnd < 0.3 || d < reachK - 2)) IN.power = true;
          if (id === 'PHOENIX' && rs.aiJumpT <= 0 && !rs.move && D.hop[id] <= 0) { rs.aiJumpT = 4; IN.dash = true; IN.jump = true; IN.mag = 0; IN.mx = 0; IN.mz = 0; }
        } else if (st.blast && d > 26) {
          IN.thirdHeld = true; IN.aim = D.aiAim(u, st.blast.kind === 'lance' ? 900 : st.blast.kind === 'shotgun' ? 340 : st.blast.kind === 'tailshot' ? 900 : 60, aimPt);
        }
        if (id === 'LADON' && rs.powerCd <= 0 && d > 18 && d < 44 && !rs.move) IN.power = true; // the chain hook from range
        if (id === 'PHOENIX' && D.hop[id] > 3 && !rs.move) IN.punch = true; // the dive kick on the way down
      }
      step(u, dt, IN, false);
    },
    anim(u, dt) {
      const id = u.id, rs = S[id], st = STYLES[id], m = ctx.machines;
      const k = D.standK(id);
      let kind = -1, uu = 0, track: Key[] | null = null, tw = 1, keep = 0;
      if (rs.move) { kind = 0; uu = Math.min(1, rs.mu / rs.move.dur); track = rs.move.keys; keep = rs.move.keepWalk ?? 0; }
      else if (rs.dashT > 0) { kind = 0; uu = 1 - rs.dashT / st.dash.dur; track = st.dash.keys; }
      else if (rs.guard && st.guard) { kind = 0; uu = 0.5; track = st.guard.keys; tw = Math.min(1, rs.guardT / 0.12); keep = 1; }
      else if (D.hop[id] > 0.4) { kind = 0; uu = 0.5; track = rs.glide ? GLIDE : AIR; tw = Math.min(1, D.hop[id] / 1.5); }
      else if (rs.fadeT > 0 && rs.fadeTrack) { kind = 0; uu = 1; track = rs.fadeTrack; tw = rs.fadeT / FADE; keep = 1 - tw; }
      else if (rs.altT >= 0) { kind = 2; uu = Math.min(1, rs.altT / 0.6); }
      const sp = u.speed, air = D.hop[id] > 0.05;
      let wa = k >= 1 && !air ? Math.min(1, sp / 2.5) : 0;
      if (rs.dashT > 0) wa = 0;
      const w = m.robotGait ? m.robotGait(id, sp) : 1.2 + sp * 0.9;
      if (sp > 0.3 && !air) rs.wp += (rs.back ? -1 : 1) * w * dt;
      // turning on the spot: a few quick steps
      if (sp < 1.5 && Math.abs(rs.yawRate) > 1.5 && k >= 1 && !rs.move) { wa = Math.max(wa, 0.35); rs.wp += 7 * dt; }
      // lean into the run, back in a skid; bank into turns
      const lt = (rs.back ? -0.4 : 1) * clamp(sp / st.run, 0, 1) * 9 - (rs.skidT > 0 ? 16 : 0);
      rs.lean += (lt - rs.lean) * Math.min(1, dt * 10);
      const bt = clamp(rs.yawRate * sp * 0.5, -11, 11);
      rs.bank += (bt - rs.bank) * Math.min(1, dt * 8);
      m.formAnim?.(id, rs.wp, wa, kind, uu, rs.twist);
      m.robotAnim?.(id, { track, trackW: tw, keepWalk: keep, lean: rs.move ? 0 : rs.lean, bank: rs.move ? 0 : rs.bank });
      const F = INFO.forms[id];
      F.melee = rs.move ? rs.mu : -1; F.cd = rs.powerCd;
      if (id === D.active()) hud(u, rs);
    },
    vehicle(u, dt, player, e) {
      const id = u.id, rs = S[id], V = VEHICLES[id], p = u.root.position;
      rs.boostCd = Math.max(0, rs.boostCd - dt);
      let go = false;
      if (player) go = !!ctx.controls && (ctx.controls.hit('hop') || ctx.controls.hit('grab') || ctx.controls.hit('dash')); // BOOST: DASH (F / X) or Space / A
      else if (e && up(e) && rs.boostCd <= 0 && !u.disabled) {
        chest(u, pc); const d = D.bodyDist(e, pc, pb), a = Math.abs(wrap(Math.atan2(pb.x - pc.x, pb.z - pc.z) - u.yaw));
        const T = V.trick;
        go = T.kind === 'ram' ? d < 24 && a < 0.35 : T.kind === 'sweep' ? d < T.reach && a < T.arc * DEG : d > 25 && d < 70 && a < 0.2;
      }
      if (go && rs.boostCd <= 0 && !u.disabled) {
        rs.boostT = V.boost.dur; rs.boostCd = V.boost.cd; rs.rammed = false; rs.strafeT = 0; RF_STATS.boosts++;
        v3.set(p.x - Math.sin(u.yaw) * 4, p.y + 1, p.z - Math.cos(u.yaw) * 4); fx.dust(v3, { radius: 3, count: 10, life: 0.5 });
        ctx.events.emit('special', { id, kind: 'boost', at: p });
        if (V.trick.kind === 'sweep') trick(u, rs);
      } else if (go && player) ctx.events.emit('ui', { kind: 'buzz' });
      if (rs.boostT > 0) {
        rs.boostT -= dt;
        const extra = V.boost.speed - Math.max(0, u.speed);
        if (extra > 0) { const k = Math.min(1, rs.boostT / 0.2); p.x += Math.sin(u.yaw) * extra * k * dt; p.z += Math.cos(u.yaw) * extra * k * dt; }
        u.speed = Math.max(u.speed, V.boost.speed * Math.min(1, rs.boostT / 0.2));
        if (V.trick.kind === 'ram' && !rs.rammed) {
          v3.set(p.x + Math.sin(u.yaw) * 5, p.y + 2, p.z + Math.cos(u.yaw) * 5);
          for (const em of D.embers) if (up(em) && D.bodyDist(em, v3, pb) < V.trick.reach) { rs.rammed = true; trick(u, rs, em); break; }
        }
        if (V.trick.kind === 'strafe') {
          rs.strafeT -= dt;
          if (rs.strafeT <= 0 && weapons) {
            rs.strafeT = 0.08; u.muzzle(m0);
            dirV.set(Math.sin(u.yaw), -0.32, Math.cos(u.yaw)).normalize();
            src[id] = 'trick';
            weapons.fire('chin', m0, dirV, id, { damage: V.trick.dmg });
          }
        }
      }
      if (player) { RF_HUD.boostFill = 1 - rs.boostCd / V.boost.cd; RF_HUD.boostOn = rs.boostT > 0; RF_HUD.trick = V.trick.label; RF_HUD.on = false; }
    },
    hurt(u, amount, at) {
      const rs = S[u.id], st = STYLES[u.id];
      if (D.standK(u.id) < 1) return amount;
      const mv = rs.move, uu = mv ? rs.mu / mv.dur : 0;
      if (rs.invT > 0 || (mv?.invuln && uu >= mv.invuln[0] && uu <= mv.invuln[1])) { RF_STATS.dodges++; dodgeFx(u); return 0; }
      if (rs.guard && st.guard) {
        const a = Math.abs(wrap(Math.atan2(at.x - u.root.position.x, at.z - u.root.position.z) - u.yaw));
        if (a <= st.guard.arc * DEG || Math.hypot(at.x - u.root.position.x, at.z - u.root.position.z) < 4) {
          v3.set(u.root.position.x + Math.sin(u.yaw) * 3, u.root.position.y + 5, u.root.position.z + Math.cos(u.yaw) * 3);
          fx.glint(v3, { size: 7, color: 0xcfc4ff, intensity: 3, life: 0.22 }); fx.ring(v3, { radius: 7, color: 0xa585ff, life: 0.35, intensity: 2 });
          if (rs.guardT <= st.guard.perfect) { rs.guard = false; startMove(u, rs, st.guard.counter, 'counter', u.yaw); return 0; }
          return amount * st.guard.k;
        }
      }
      if (st.armour && (amount < st.armour.below || mv?.armour)) return amount * st.armour.k;
      return amount;
    },
    shoveK(id) { const rs = S[id]; if (D.standK(id) < 1) return 1; return id === 'BEHEMOTH' || rs.move?.armour || rs.invT > 0 || rs.guard ? 0 : 1; },
    busy(id) { return !!S[id].move || S[id].dashT > 0; },
    passes(s) { return s.kind === 'lamp' || s.kind === 'barrier'; },
    tick(dt) {
      const t = D.time();
      for (const id of UNIT_ORDER) { const rs = S[id]; rs.powerCd = Math.max(0, rs.powerCd - dt); }
      for (let i = shoves.length - 1; i >= 0; i--) {
        const s = shoves[i];
        s.t -= dt;
        if (!up(s.e) || s.t <= 0) { shoves.splice(i, 1); continue; }
        s.e.tow?.(s.vx * dt, s.vz * dt, 0);
      }
      // props: lamps and barriers shiver as a machine goes through; a machine at speed bumps a wagon into a hop
      if (ctx.level.solidsNear) for (const id of UNIT_ORDER) {
        const u = units[id];
        if (!u.inVehicle || Math.abs(u.speed) < 4) continue;
        const p = u.root.position;
        ctx.level.solidsNear(p.x, p.z, 6, near);
        for (const s of near) {
          if (!s.active || (s.kind !== 'lamp' && s.kind !== 'barrier' && s.kind !== 'wagon')) continue;
          if (Math.hypot(s.x - p.x, s.z - p.z) > s.r + 4.5) continue;
          if ((propT.get(s) ?? -9) > t) continue;
          propT.set(s, t + 1.5);
          v3.set(s.x, ctx.level.groundY(s.x, s.z), s.z);
          ctx.level.slam?.(v3, s.kind === 'wagon' ? 0.45 : 0.3);
          fx.dust(v3, { radius: 2.5, count: 8, life: 0.5 });
          RF_STATS.props++;
        }
      }
    },
    reset(id) {
      for (const k of id ? [id] : UNIT_ORDER) {
        const rs = S[k];
        if (rs.chain) rs.chain.stop();
        Object.assign(rs, mk(), { wp: rs.wp, prevYaw: units[k].yaw });
      }
      if (!id) { shoves.length = 0; stunAt.clear(); }
    },
    speed(id) { return VEHICLES[id].speed; },
    handling(id) { const V = VEHICLES[id]; return { accel: V.accel, brake: V.brake, turn: V.turn, radius: V.radius, reverse: V.reverse, hop: 0 }; },
  };
  function trick(u: MachineUnit, rs: RS, only?: EmberLike): void {
    const T = VEHICLES[u.id].trick;
    const p = u.root.position;
    src[u.id] = 'trick';
    chest(u, pc); pc.y = p.y + 2.5;
    let any = false;
    for (const e of D.embers) {
      if (!up(e) || (only && e !== only)) continue;
      const d = D.bodyDist(e, pc, pb);
      const a = Math.abs(wrap(Math.atan2(pb.x - pc.x, pb.z - pc.z) - u.yaw));
      if (d > T.reach + (only ? 3 : 0) || (a > T.arc * DEG && d > 4)) continue;
      dirV.subVectors(pb, pc).setY(0).normalize();
      v2.copy(pb).addScaledVector(dirV, -1.5);
      if (D.strike(u, v2, dirV, T.dmg, 1.4)) {
        any = true;
        if (T.stun && stunOk(e)) { e.stun?.(T.stun); stunAt.set(e, D.time() + T.stun + STUN_GAP); }
        if (T.knock) shoves.push({ e, vx: dirV.x * T.knock / 0.3, vz: dirV.z * T.knock / 0.3, t: 0.3 });
        fx.ring(pb, { radius: 7, color: 0xffffff, life: 0.3, intensity: 2.2 });
      }
    }
    if (T.kind === 'sweep') { fx.ring(v3.set(p.x, p.y + 3, p.z), { radius: T.reach, color: 0xffffff, life: 0.3, intensity: 1.6, width: 1.4 }); }
    if (any) { RF_STATS.tricks++; if (T.kind === 'ram') rs.boostT = Math.min(rs.boostT, 0.1); }
  }
  function dodgeFx(u: MachineUnit): void {
    v3.set(u.root.position.x, u.root.position.y + 5, u.root.position.z);
    fx.glint(v3, { size: 5, color: 0xffffff, intensity: 2.4, life: 0.14 });
  }
  function hud(u: MachineUnit, rs: RS): void {
    const st = STYLES[u.id];
    RF_HUD.on = true; RF_HUD.punch = 'PUNCH'; RF_HUD.power = 'POWER'; RF_HUD.third = st.guard ? 'GUARD' : 'BLAST'; RF_HUD.dash = 'DASH'; RF_HUD.move = st.btn; RF_HUD.hasThird = !!(st.blast || st.guard);
    RF_HUD.powerFill = 1 - rs.powerCd / st.power.cd; RF_HUD.dashFill = 1 - rs.dashCd / st.dash.cd;
    RF_HUD.thirdFill = st.blast ? 1 - D.fireCd[u.id] / st.blast.gap : 1; RF_HUD.thirdOn = rs.guard || rs.altT >= 0;
    RF_HUD.punchOn = rs.kind === 'combo' || rs.kind === 'air' || rs.kind === 'counter'; RF_HUD.powerOn = rs.kind === 'power'; RF_HUD.dashOn = rs.dashT > 0 || rs.glide;
  }
  (globalThis as unknown as { __rf?: unknown }).__rf = { S, RF_STATS, RF_HUD, STYLES, VEHICLES, api };
  return api;
}
