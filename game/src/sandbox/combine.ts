/**
 * Snap Titans combine sandbox: feeds data.ts into the assembly routine (assemble.ts). Pure, no three.js.
 * One input, plan and checks function for any MAPPED combo (a combo id with a socket map in data.ts COMBOS):
 *   comboInput(id, pace)      start = each taking-part machine's vehicle socket map (VEHICLES), end = the combo's socket
 *                             map, stages and the crane piece from data.ts; the routine itself knows nothing about combos
 *   comboPlan(id, pace, seed) the plan (seed: a head start for the clash repair), with parking (below)
 *   comboPacePlan(id, pace)   the plan the sandbox shows: pace 'game' starts its repair from REAL_TWEAKS[id]
 *   comboChecks(id, plan)     the run's checks; the last frame is compared with the finished-form view
 * The *Def variants take a ComboDef ({id, map, machines}) instead of an id (node fixtures use them with edited maps).
 * pace: 'game' (default in the sandbox: the real caps scaled by one factor so the run lasts GAME_TARGET_S), 'spec'
 * (fast, ~10 s) or 'real' (true speed caps). The titan* exports are thin aliases for TITAN v2 (kept for old scripts).
 *
 * Only the machines a combo names take part (they are planned; TAKING_PART_ONLY says whether the others are drawn in
 * the combine view at all). Parking: a module of a taking-part machine with no socket in the combo parks beside the
 * finished combo as a sentry drone (parkSpots: on the ground, outside the footprint of the lying build, the standing
 * combo and the RISE between them with PARK.margin, clear of the vehicle start and staging areas, no two parked boxes
 * overlapping, facing outward). It rides its vehicle until BUILD, then travels to its spot with its own travel mode
 * (fly, crane, hop or drive; timed like the planner's moves: spec durations, or the plan's caps at 'real'/'game') and
 * is scanned by the same clash check as every other block. This is a layer over the planner's plan (withParking): each
 * parked trip is searched (spot, departure, height, detour) against the clash model so it keeps clear of the planned
 * blocks; the planned blocks themselves do not move for parked ones.
 * A taking-part machine must keep its core socketed (defInput throws otherwise). To leave a whole machine out of a
 * combo, leave it out of the combo's machines (it then does not take part) rather than unsocketing its modules: a
 * machine whose core is socketed but whose drive modules all park is planned as a flyer (no chassis left).
 * Split: the build played backwards; SPLIT_PACE says which pace's plan a split at each pace plays.
 */
import { COMBO_LIST, COMBOS, CRANE, ORDER, PIECE_BY_ID, VEHICLES, type ComboId, type ComboInfo, type MachineId, type Piece, type SocketMap } from './data';
import { keyOf, placeForm } from './measure';
import {
  animChecks, boxOf, CLASH, clashModel, compose, hit, invert, lowestOf, pacer, PEAK, planAssembly, slerpM, smooth, TIME,
  type AnimCheck, type AssemblyInput, type Box, type MoveMode, type Pace, type PieceIn, type Plan, type Pose, type PoseOut, type Tweaks,
} from './assemble';
import { rotY, type Vec3 } from './math';

/** Pace 'game': how long the combine lasts in the game (s). Owner's call 2026-11-22: about 25 s (may go to
 *  10 later; change it here). */
export const GAME_TARGET_S = 25;

/** The one switch for machines a combo does not name: true = not drawn in the combine view (owner's brief,
 *  combo-picker piece); false = drawn standing as vehicles in a row behind the start ring. */
export const TAKING_PART_ONLY = true;

/** Which pace's plan a split plays backwards, per pace on show. A split in a fight should be quick: at pace 'game' it
 *  is the fast plan backwards (about 10 s). */
export const SPLIT_PACE: Record<Pace, Pace> = { game: 'spec', spec: 'spec', real: 'real' };

// ---------------------------------------------------------------------------------------------------------------
// The picker's list and the socket maps
// ---------------------------------------------------------------------------------------------------------------
export const COMBO_IDS: ComboId[] = COMBO_LIST.map((c) => c.id);
export const comboInfo = (id: string): ComboInfo | undefined => COMBO_LIST.find((c) => c.id === id);
/** True when data.ts has a socket map for this id (only those can be picked). */
export const isMapped = (id: string): id is ComboId => !!comboInfo(id) && !!COMBOS[id as ComboId];

export interface ComboDef { id: string; map: SocketMap; machines: MachineId[] }
export function comboDef(id: ComboId): ComboDef {
  const map = COMBOS[id], info = comboInfo(id);
  if (!map || !info) throw new Error(`combo ${id} is not mapped yet`);
  return { id, map, machines: info.machines };
}
/** A module of a taking-part machine that has no socket in the combo: it parks. */
export interface ParkIn { key: string; piece: Piece; unit: string; local: Pose }

/** Planner input for a combo (socketed blocks) and the blocks that park. */
export function defInput(def: ComboDef, pace: Pace = 'spec'): { input: AssemblyInput; parked: ParkIn[] } {
  const end = new Map(placeForm(def.map.placements).map((w) => [w.key, w]));
  const build = def.map.build;
  const stageOf = (id: string) => Object.keys(build).find((s) => build[s].includes(id));
  const pieces: PieceIn[] = [], parked: ParkIn[] = [];
  for (const id of ORDER.filter((m) => def.machines.includes(m))) for (const pl of VEHICLES[id]) {
    const key = keyOf(pl), w = placeForm([pl])[0], e = end.get(key), piece = PIECE_BY_ID[pl.piece];
    if (!e) {
      if (piece.kind === 'core') throw new Error(`${def.map.name}: core ${key} has no socket (a taking-part machine must keep its core socketed; to leave ${id} out, drop it from the combo's machines)`);
      parked.push({ key, piece, unit: id, local: { pos: w.pos, m: w.m } });
      continue;
    }
    const endPose: Pose = { pos: e.pos, m: e.m };
    if (e.knee) endPose.knee = e.knee; // a bent middle joint (data.ts Placement.knee)
    pieces.push({ key, piece, unit: id, local: { pos: w.pos, m: w.m }, end: endPose, stage: stageOf(pl.piece) });
  }
  const crane = `${CRANE}#0`;
  return {
    input: {
      pieces, stages: Object.keys(build), lie: def.map.lie ?? 'prone', crane: pieces.some((p) => p.key === crane) ? crane : undefined, pace, target: GAME_TARGET_S,
      ...(def.map.specCap && pace === 'spec' ? { vcap: def.map.specCap } : {}), // the fast plan's speed cap (rulings of 28 Nov R2)
      ...(def.map.buildClip !== undefined ? { clip: def.map.buildClip } : {}), // the slice form: its strict BUILD clip steers the clash repair
      ...(def.map.starts ? { starts: def.map.starts as Record<string, { pos: Vec3; yaw: number }> } : {}), // pinned ring starts (same at every pace)
    },
    parked,
  };
}
export function planDef(def: ComboDef, pace: Pace = 'spec', seed?: Tweaks): Plan {
  const { input, parked } = defInput(def, pace);
  const base = planAssembly({ ...input, tweaks: seed });
  const out = parked.length ? withParking(base, parked) : base;
  return pace === 'spec' && def.map.specWarp ? warpPlan(out, def.map.specWarp) : out;
}

/**
 * The same plan on a slower clock wherever some piece would move more than `step` m in 1/60 s (rulings of 28 Nov, R2:
 * no pops), at its own speed everywhere else. Every path stays exactly as planned (so do the clash repair's results and
 * every pair's clearance); only the times stretch: total, beats, lock and leave times, moves, spans and the pose clock.
 * The clock: the plan sampled at 480 Hz, each interval played at rate min(1, (60 step) / fastest piece centre speed),
 * the rate eased over 0.06 s on either side of a slow part so the speed changes smoothly.
 */
export function warpPlan(plan: Plan, step: number): Plan {
  const HZ = 480, n = Math.max(1, Math.ceil(plan.total * HZ)), dt = plan.total / n, V = step * 60;
  const keys = plan.keys;
  let prev = plan.poses(0);
  const rate = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const cur = plan.poses((i + 1) * dt);
    let d = 0;
    for (const k of keys) { const a = prev.get(k)!.pos, b = cur.get(k)!.pos; d = Math.max(d, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])); }
    rate[i] = Math.min(1, V / Math.max(1e-9, d / dt));
    prev = cur;
  }
  // ease: each interval no faster than a neighbour within 0.06 s allows, rising linearly back to 1 (a slow part is
  // entered and left smoothly; never faster than the cap allows)
  const W = Math.round(0.06 * HZ), eased = Float64Array.from(rate);
  for (let i = 0; i < n; i++) if (rate[i] < 1) for (let j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) {
    const r = rate[i] + (1 - rate[i]) * (Math.abs(j - i) / (W + 1));
    if (r < eased[j]) eased[j] = r;
  }
  const tau = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) tau[i + 1] = tau[i] + dt / eased[i];
  const total = tau[n];
  const toPlay = (t: number): number => {
    if (t <= 0) return t; if (t >= plan.total) return total + (t - plan.total);
    const x = t / dt, i = Math.min(n - 1, Math.floor(x)); return tau[i] + (tau[i + 1] - tau[i]) * (x - i);
  };
  const toPlan = (u: number): number => {
    if (u <= 0) return u; if (u >= total) return plan.total + (u - total);
    let lo = 0, hi = n;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tau[m] <= u) lo = m; else hi = m; }
    return (lo + (u - tau[lo]) / (tau[lo + 1] - tau[lo])) * dt;
  };
  const mapT = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, toPlay(v)]));
  const span = <T extends { t0: number; t1: number }>(s: T): T => ({ ...s, t0: toPlay(s.t0), t1: toPlay(s.t1) });
  return {
    ...plan,
    total,
    beats: plan.beats.map((b) => ({ ...b, start: toPlay(b.start), end: toPlay(b.end) })),
    arrivals: plan.arrivals.map((a) => ({ ...a, t: toPlay(a.t), depart: toPlay(a.depart) })),
    lockAt: mapT(plan.lockAt), leaveAt: mapT(plan.leaveAt), jackAt: mapT(plan.jackAt),
    cranes: plan.cranes.map(span), hops: plan.hops.map(span), links: plan.links.map(span), moves: plan.moves.map(span), kicks: plan.kicks.map(span),
    riseAt: toPlay(plan.riseAt),
    pose: (k, t) => plan.pose(k, toPlan(t)),
    poses: (t) => plan.poses(toPlan(t)),
    beatAt: (t) => plan.beatAt(toPlan(t)),
    riseDeg: (t) => plan.riseDeg(toPlan(t)),
  };
}
export function checksDef(def: ComboDef, plan: Plan, n?: number): AnimCheck[] {
  const ref: Record<string, Pose> = Object.fromEntries(placeForm(def.map.placements).map((w) => [w.key, { pos: w.pos, m: w.m }]));
  for (const k of plan.keys) if (!ref[k]) ref[k] = plan.end[k]; // parked blocks: their parking spot
  return animChecks(plan, (k) => PIECE_BY_ID[k.split('#')[0]], ref, def.map.view ?? `${def.map.name} view`, n);
}

export const comboInput = (id: ComboId, pace: Pace = 'spec'): AssemblyInput => defInput(comboDef(id), pace).input;
/** seed: a head start for the clash repair (the sandbox passes what pace 'real' found to pace 'game'). */
export const comboPlan = (id: ComboId, pace: Pace = 'spec', seed?: Tweaks): Plan => planDef(comboDef(id), pace, seed);
/** The plan the sandbox shows for a pace: 'game' starts its clash repair from REAL_TWEAKS[id] (when stored), the
 *  others from none. */
export const comboPacePlan = (id: ComboId, pace: Pace): Plan => (pace === 'game' ? comboPlan(id, 'game', REAL_TWEAKS[id]) : comboPlan(id, pace));
/** Checks over the run; the last frame is compared with the finished-form view (placeForm of the same socket map,
 *  parked blocks at their spots). n samples: default 40 per second of the run, at least 400. */
export const comboChecks = (id: ComboId, plan: Plan, n?: number): AnimCheck[] => checksDef(comboDef(id), plan, n);

// ---------------------------------------------------------------------------------------------------------------
// Stored repair seeds, per combo id
// ---------------------------------------------------------------------------------------------------------------
/** What the clash repair of TITAN v2 pace 'real' settles on (its .tweaks), shipped so pace 'game' can start from it without
 *  planning pace 'real' first (about 5 s saved on load). Only a head start: if data.ts changes, the repair still runs
 *  from here and the plan stays clash-checked; regenerate it then (JSON.stringify(comboPlan('TITAN_V2', 'real').tweaks))
 *  to keep pace 'game' the same as seeding it from pace 'real'. */
export const TITAN_REAL_TWEAKS: Tweaks = {
  spot: { 'beh.horn#0': 9, 'lad.stab#0': 10, 'phx.gun#0': 2, 'phx.rotor#0': 4, 'beh.horn#1': 5, 'asp.gun#1': 3 },
  hop: { 'lad.grab#0': 6 },
  high: { 'beh.horn#1': 1.5 },
  lift: { 'lad.core#0': 3, 'kit.core#0': 4 },
  route: { 'kit.bogie#1': 2 },
  side: { 'asp.wing#0': 3, 'lad.grab#0': 3, 'beh.horn#1': 3, 'beh.horn#0': 1 },
  avoid: {
    'asp.gun#1': [
      { min: [8.697668409538192, 9.074415876764292, 17.05], max: [13.697668409538192, 16.23343329317945, 27.05] },
      { min: [2.0999999999999996, 15.57710470935281, 21.15], max: [7.1, 22.896605239830674, 31.15] },
      { min: [-7.773650721286045, 9.777460015667172, 16], max: [-5.8999999999999995, 22.122360648744895, 26] },
      { min: [2.0999999999999996, 9.221566400604864, 21.15], max: [7.1, 16.860220434313298, 31.15] },
    ],
    'phx.rotor#0': [
      { min: [-0.8803067819570278, 13.709066200049921, 14.503590745921393], max: [4.811222688454406, 22.436986582903714, 40.24059582958742] },
      { min: [-5.857258384344728, 18.735652332973174, 19.356616984796332], max: [6.1338830727376905, 27.02689653184307, 30.71562042565781] },
    ],
    'phx.gun#0': [{ min: [-4.640332841937952, 11.11468701394106, 20.689807849851515], max: [6.794345381815621, 17.79014598010654, 29.849114485136145] }],
    'asp.gun#0': [{ min: [2.0999999999999996, 5.819261260914619, 21.15], max: [7.1, 13.618598567093393, 31.15] }],
    'phx.fan#0': [{ min: [2.0999999999999996, 10.298355032454623, 21.15], max: [7.1, 16.65795198509591, 31.15] }],
  },
  early: { 'asp.wing#1': 3, 'kit.bogie#0': 1, 'asp.wing#0': 3 },
  after: {
    'beh.horn#1': [{ y: 'asp.stern#1', ev: 'land', gap: 0.1 }],
    'asp.cradle#1': [{ y: 'asp.wing#1', ev: 'leave', gap: 0.15 }],
    'asp.cradle#0': [{ y: 'asp.wing#0', ev: 'leave', gap: 0.15 }],
  },
};
/** The same for CHIMERA v2 (JSON.stringify(comboPlan('CHIMERA_V2', 'real').tweaks)), regenerated 28 Nov 2026 (standing
 *  build kick lift, R2 pairs in the strict repair) for the final map (gun pods crossed over, Ladon's ring start pinned, rulings of 23 Nov): pace 'game' planned from it passes 11 of 11 with the strict BUILD
 *  clip under 0.2 m. Regenerate it whenever the CHIMERA v2 socket map or the planner changes. */
export const CHIMERA_REAL_TWEAKS: Tweaks = {"spot": {"phx.fan#1": 1, "phx.tail#0": 8, "asp.gun#1": 6, "kit.mask#0": 1, "phx.fan#0": 2, "asp.gun#0": 1}, "hop": {}, "high": {"kit.mask#0": 1.5, "beh.blade#0": 1.5, "phx.rotor#0": 1.5}, "lift": {}, "route": {"lad.carriage#0": 2, "beh.track#1": 2, "beh.track#0": 2}, "side": {}, "avoid": {"kit.tail#0": [{"min": [-6.661338147750939e-16, 9.76638201029319, 18.95185444050924], "max": [3.1050815535586933, 15.845582495781317, 20.035]}], "phx.fan#0": [{"min": [1.7800404697956136, 14.306213219023242, 6.845], "max": [5.3, 15.845582495781317, 12.632248972389707]}, {"min": [1.7794977167213981, 15.830900795750274, 6.845], "max": [5.3, 17.345582495781315, 12.65588340822333]}, {"min": [3.9952003411778922, 12.885274192007076, -6.342235464991894], "max": [9.092496838395718, 23.415476837012914, 18.96305074628954]}, {"min": [-10.300400482106168, 6.452, 3.0962905000314938], "max": [-2.01, 26.235322923854532, 10.635]}, {"min": [3.1735248764076562, 19.580599173647343, -9.79480388332285], "max": [18.714227312382064, 23.192161195750202, 10.236803018912571]}], "asp.gun#1": [{"min": [-7.598650721286046, 11.760860839822763, -4.165], "max": [-5.7250000000000005, 21.545653452919538, 5.835]}, {"min": [-7.724808476652058, 21.332825774606686, -2.647983708187215], "max": [-1.999539720746573, 26.35120056823204, 10.815168409538192]}, {"min": [1.999539720746573, 10.642827532185356, -4.165], "max": [7.9236507212860445, 24.890674280164788, 6.835]}], "phx.gun#0": [{"min": [1.7806299023028107, 14.345582495781317, 9.383372597806362], "max": [4.644716971977094, 15.845582495781317, 15.379366979132312]}, {"min": [-5.110199434323792, 14.045582495781316, 7.864482472125641], "max": [-1.7781892891181637, 15.545582495781316, 13.050251323442566]}], "phx.fan#1": [{"min": [2.01, 6.452, 2.0122829031719176], "max": [10.511829045305019, 17.047722829237358, 12.999326466419848]}, {"min": [3.8662787499715767, 15.704308804734094, -7.796911873245742], "max": [9.092496838395718, 23.417065132559603, 18.96305074628954]}, {"min": [-0.796264444438449, 8.702098332014465, 6.835], "max": [4.15, 17.26415175436765, 20.287875145955184]}, {"min": [-4.41, 6.452, 5.926000224244932], "max": [-0.06967348344603308, 31.84747903098257, 10.635]}], "kit.mask#0": [{"min": [2.630588773052729, 3.6000000000000005, 2.987943221468125], "max": [5.199999979946289, 14.676204532217607, 13.435]}, {"min": [-6.661338147750939e-16, 5.304952523973216, 19.535], "max": [2.999999999999999, 13.045064285496263, 20.035]}], "asp.gun#0": [{"min": [-0.31822705553666, 2.79, 9.515975921241346], "max": [5.114647687522992, 19.520827156066424, 12.835]}, {"min": [-5.512830397165889, 18.40297814886712, -0.37929364195381565], "max": [-2.253369014729424, 20.55848356751948, 26.12603592368042]}, {"min": [-5.512830397165889, 18.40297814886712, -0.37929364195381565], "max": [-2.253369014729424, 20.55848356751948, 26.12603592368042]}, {"min": [-5.512830397165889, 18.40297814886712, -0.37929364195381565], "max": [-2.253369014729424, 20.55848356751948, 26.12603592368042]}], "phx.rotor#0": [{"min": [1.700000000000001, 18.654367420187853, -12.165], "max": [17.755101861287535, 23.178746314977204, 8.857688697802686]}]}, "early": {"kit.bogie#1": 1, "kit.bogie#0": 1}, "after": {}};
/** Stored pace 'real' repair results by combo id (pace 'game' starts from these). */
export const REAL_TWEAKS: Partial<Record<ComboId, Tweaks>> = { TITAN_V2: TITAN_REAL_TWEAKS, CHIMERA_V2: CHIMERA_REAL_TWEAKS };

// ---------------------------------------------------------------------------------------------------------------
// TITAN v2 aliases (kept so older scripts still run)
// ---------------------------------------------------------------------------------------------------------------
export const titanInput = (pace: Pace = 'spec'): AssemblyInput => comboInput('TITAN_V2', pace);
export const titanPlan = (pace: Pace = 'spec', seed?: Tweaks): Plan => comboPlan('TITAN_V2', pace, seed);
export const titanPacePlan = (pace: Pace): Plan => comboPacePlan('TITAN_V2', pace);
export const titanChecks = (plan: Plan, n?: number): AnimCheck[] => comboChecks('TITAN_V2', plan, n);

// ---------------------------------------------------------------------------------------------------------------
// Parking (sentry drones)
// ---------------------------------------------------------------------------------------------------------------
/** margin: clear ground between the combo's footprint and a parked box (m); ring: step between candidate rings;
 *  step: spacing of candidates along a ring; gap: between two parked boxes; areaGap: from a vehicle start or staging
 *  area; stagger: between departures (s); lift: cruise height over the lying build (fly, crane) or hop apex over the
 *  higher end (at least 0.35 x the hop's ground distance) (m); kick: how far fly and crane ease off their ride first. */
export const PARK = { margin: 4, ring: 3, rings: 14, step: 1.5, gap: 1, areaGap: 1.5, stagger: 0.15, lift: 4, kick: 2.5 };

const flat = (b: Box): Box => ({ min: [b.min[0], -1e9, b.min[2]], max: [b.max[0], 1e9, b.max[2]] });
const union = (bs: Box[]): Box => {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of bs) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], b.min[k]); max[k] = Math.max(max[k], b.max[k]); }
  return { min, max };
};
const yawPose = (pos: Vec3, yaw: number): Pose => ({ pos, m: rotY(yaw) });

/** Where parking spots may go, from the finished form: F = footprint of the lying build, the standing combo and the
 *  RISE between them; areas = the vehicle start and staging areas; busy = where the combo's blocks pass low (BURST to
 *  LOCK, 61 samples). */
interface SpotCtx { F: Box; areas: Box[]; busy: Box[] }
function spotContext(base: Plan, parked: ParkIn[]): SpotCtx {
  const boxes: Box[] = [];
  for (const k of base.keys) boxes.push(boxOf(base.piece[k], base.lying[k]), boxOf(base.piece[k], base.end[k]));
  for (let i = 0; i <= 12; i++) { const t = base.riseAt + ((base.total - base.riseAt) * i) / 12, ps = base.poses(t); for (const k of base.keys) boxes.push(boxOf(base.piece[k], ps.get(k)!)); }
  const F = union(boxes);
  const unitBox = (pos: Vec3, yaw: number, id: string) => {
    const u = base.units.find((q) => q.id === id)!;
    const ks: { piece: Piece; local: Pose }[] = [...u.keys.map((k) => ({ piece: base.piece[k], local: base.local[k] })), ...parked.filter((p) => p.unit === id)];
    return union(ks.map((q) => boxOf(q.piece, compose(yawPose(pos, yaw), q.local))));
  };
  const areas = base.units.flatMap((u) => [unitBox(u.start.pos, u.start.yaw, u.id), unitBox(u.stage.pos, u.stage.yaw, u.id)]);
  // where the combo's own blocks go from BURST to LOCK (ground routes, low arcs): a spot keeps PARK.gap clear of them
  const burst = base.beats.find((b) => b.name === 'BURST')!.start, lock = base.beats.find((b) => b.name === 'LOCK')!.start;
  const busy: Box[] = [];
  for (let i = 0; i <= 60; i++) { const ps = base.poses(burst + ((lock - burst) * i) / 60); for (const k of base.keys) { const b = boxOf(base.piece[k], ps.get(k)!); if (b.min[1] < 6) busy.push(b); } }
  return { F, areas, busy };
}
/** Biggest block first (then by key): the order spots are handed out in. */
const parkOrder = (parked: ParkIn[]) => [...parked].sort((a, b) => b.piece.mass_t - a.piece.mass_t || (a.key < b.key ? -1 : 1));
/** Up to n free spots for one parked module, nearest to its vehicle's staging spot first and at least
 *  PARK_SEARCH.apart from each other: candidates on rings PARK.margin out and further around F, the block facing
 *  outward with its box bottom on y = 0, clear of F (margin), the areas (PARK.areaGap), the spots already taken
 *  (PARK.gap) and the busy boxes (PARK.gap). */
function spotCandidates(ctx: SpotCtx, base: Plan, p: ParkIn, taken: Box[], n: number): { pose: Pose; box: Box; d: number }[] {
  const { F, areas, busy } = ctx;
  const u = base.units.find((q) => q.id === p.unit)!, home = compose(yawPose(u.stage.pos, u.stage.yaw), p.local).pos;
  const all: { pose: Pose; box: Box; d: number }[] = [];
  for (let r = 0; r < PARK.rings; r++) {
    const d = PARK.margin + r * PARK.ring, R = { min: [F.min[0] - d, 0, F.min[2] - d], max: [F.max[0] + d, 0, F.max[2] + d] };
    // four sides: [start x, start z, along x, along z, outward normal x, z]
    const sides: [number, number, number, number, number, number][] = [
      [R.min[0], R.max[2], 1, 0, 0, 1], [R.max[0], R.min[2], -1, 0, 0, -1], [R.min[0], R.min[2], 0, 1, -1, 0], [R.max[0], R.max[2], 0, -1, 1, 0],
    ];
    for (const [x0, z0, dx, dz, nx, nz] of sides) {
      const L = Math.abs(dx) * (R.max[0] - R.min[0]) + Math.abs(dz) * (R.max[2] - R.min[2]);
      for (let s = PARK.step; s < L - 1e-6; s += PARK.step) {
        const yaw = (Math.atan2(nx, nz) * 180) / Math.PI, m = rotY(yaw), half = p.piece.size[2] / 2 + 0.5;
        const pos: Vec3 = [x0 + dx * s + nx * half, 0, z0 + dz * s + nz * half];
        pos[1] = -lowestOf(p.piece, { pos, m });
        const pose = { pos, m }, box = boxOf(p.piece, pose);
        if (hit(box, flat(F), PARK.margin - 1e-6) || areas.some((a) => hit(box, flat(a), PARK.areaGap)) || taken.some((b) => hit(box, flat(b), PARK.gap)) || busy.some((b) => hit(box, b, PARK.gap))) continue;
        all.push({ pose, box, d: Math.hypot(pos[0] - home[0], pos[2] - home[2]) });
      }
    }
  }
  all.sort((a, b) => a.d - b.d);
  const out: typeof all = [];
  for (const c of all) {
    if (out.length >= n) break;
    if (out.some((o) => Math.hypot(o.pose.pos[0] - c.pose.pos[0], o.pose.pos[2] - c.pose.pos[2]) < PARK_SEARCH.apart)) continue;
    out.push(c);
  }
  return out;
}
/** The first-choice parking spot of each parked module (the trip search in withParking may take a later candidate when
 *  the first one cannot be reached without a clash). */
export function parkSpots(base: Plan, parked: ParkIn[]): Record<string, Pose> {
  const ctx = spotContext(base, parked), taken: Box[] = [], out: Record<string, Pose> = {};
  for (const p of parkOrder(parked)) {
    const c = spotCandidates(ctx, base, p, taken, 1)[0];
    if (!c) throw new Error(`parking: no free spot for ${p.key}`);
    out[p.key] = c.pose; taken.push(c.box);
  }
  return out;
}

/** The parked-trip search: spots = candidate spots tried per module; apart = their least spacing (m); delays = extra
 *  wait before departing (s); lifts = extra cruise height (fly, crane) or hop apex (m); detours = sideways bow of a
 *  drive route at its middle (m). Tried in that order of priority (nearest spot, earliest, lowest, straightest);
 *  the first trip with no clash over CLASH.ignore wins, else the one with the least clash. */
export const PARK_SEARCH = { spots: 4, apart: 6, delays: [0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8], lifts: [0, 3, 6, 10], detours: [0, 4, -4, 8, -8] };
/** What the search settled on, per parked key (also on the plan as .parkTrips): spot rank, delay, lift, detour, and
 *  the trip's clash score (0 = no clash over CLASH.ignore with any block) and whether it fails the clash check. */
export interface ParkTrip { key: string; mode: MoveMode; ref: string; t0: number; t1: number; spot: number; delay: number; lift: number; detour: number; score: number; fails: boolean }

/**
 * The plan with parked blocks added. Each rides its vehicle (rigidly with the block it sits on there: rideOn) until it
 * departs in BUILD (staggered from BUILD's start; no later than the block it rides leaves), then moves by its travel
 * mode: fly and crane = straight up to PARK.lift over the lying build (or its higher end), across and down; hop = one
 * ballistic hop PARK.lift over its higher end under the plan's g; drive = along the ground. Pace 'spec' times the trip
 * with TIME (fly, crane, hop; drive at TIME.ground m/s), paces 'real' and 'game' with the plan's caps (trapezoid profile
 * along the path, as the planner does).
 * Clash-aware: parked modules are placed one by one (biggest first); for each, PARK_SEARCH tries candidate spots,
 * departure delays, cruise heights and drive detours, and scores every trip (ride + travel, sampled exactly as
 * clashScan samples, with the same clash model) against every block of the plan and the parked trips already chosen.
 * A trip must end before LOCK. The planner's own blocks do not move for parked blocks (their plan is unchanged), so a
 * clash only a planner change could avoid is reported (ParkTrip.fails, and the plan's checks) rather than hidden.
 */
export function withParking(base: Plan, parked: ParkIn[]): Plan {
  const ctx = spotContext(base, parked);
  const build = base.beats.find((b) => b.name === 'BUILD')!, until = base.beats.find((b) => b.name === 'LOCK')!.start;
  const real = base.pace !== 'spec';
  const top = Math.max(...base.keys.map((k) => boxOf(base.piece[k], base.lying[k]).max[1]));
  const index = new Map(parked.map((p, i) => [p.key, i]));
  // clash model over every key; a parked key's lying pose only has to sit apart from everything (it has no socket in
  // the lying build, so no contact is explained by it): far away, one per key
  const pieceOf = (k: string) => base.piece[k] ?? PIECE_BY_ID[k.split('#')[0]];
  const far: Record<string, Pose> = Object.fromEntries(parked.map((p, i) => [p.key, { pos: [1e5 + 100 * i, 0, 1e5] as Vec3, m: rotY(0) }]));
  const clashAt = clashModel(pieceOf, { ...base.lying, ...far }, { ...base.local, ...Object.fromEntries(parked.map((p) => [p.key, p.local])) }, { ...base.unitOf, ...Object.fromEntries(parked.map((p) => [p.key, p.unit])) });
  // the plan sampled as clashScan samples it (0 to LOCK at CLASH.rate)
  const N = Math.max(2, Math.ceil(until * CLASH.rate) + 1), dt = until / (N - 1);
  const S = Array.from({ length: N }, (_, s) => {
    const ps = base.poses(s * dt);
    return { ps, box: new Map(base.keys.map((k) => [k, boxOf(base.piece[k], ps.get(k)!)])) };
  });

  interface Trip { ref: string; rel: Pose; t0: number; t1: number; f: (u: number) => Pose; mode: MoveMode; B: Pose; g?: number; from?: Vec3 }
  const makeTrip = (p: ParkIn, ref: string, rel: Pose, t0: number, B: Pose, lift: number, detour: number): Trip => {
    const A = compose(base.pose(ref, t0), rel), tr = p.piece.travel;
    const mode: MoveMode = tr === 'drive' ? 'drive' : tr === 'hop' ? 'hop' : tr === 'crane' ? 'crane' : 'fly';
    // hop: one parabola H above the straight line; fly and crane: straight up to the cruise height (PARK.lift + lift
    // over the highest block of the lying build or the higher end), across, straight down; drive: along the ground,
    // bowed sideways by `detour` m at its middle
    const D = Math.hypot(B.pos[0] - A.pos[0], B.pos[2] - A.pos[2]);
    const H = mode === 'hop' ? Math.max(A.pos[1], B.pos[1]) + Math.max(PARK.lift + lift, 0.35 * D) - Math.min(A.pos[1], B.pos[1]) : 0;
    // fly and crane first ease PARK.kick m off the block they rode on (away from its centre), as the burst rams do
    const rp = base.pose(ref, t0).pos, o0 = [A.pos[0] - rp[0], A.pos[1] - rp[1], A.pos[2] - rp[2]], ol = Math.hypot(o0[0], o0[1], o0[2]) || 1;
    const off = (v: number): Vec3 => { const w = PARK.kick * (smooth(v / 0.25) - smooth((v - 0.35) / 0.35)); return [(o0[0] / ol) * w, (o0[1] / ol) * w, (o0[2] / ol) * w]; };
    const Y = Math.max(A.pos[1], B.pos[1], top) + PARK.lift + lift;
    const side: Vec3 = D > 1e-6 ? [-(B.pos[2] - A.pos[2]) / D, 0, (B.pos[0] - A.pos[0]) / D] : [0, 0, 0];
    const lin = (a: Vec3, b: Vec3, v: number): Vec3 => [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v, a[2] + (b[2] - a[2]) * v];
    const path = (v: number): Pose => {
      if (v >= 1) return B;
      if (mode === 'fly' || mode === 'crane') {
        const s = smooth((v - 0.3) / 0.4), y = A.pos[1] + (Y - A.pos[1]) * smooth(v / 0.4) - (Y - B.pos[1]) * smooth((v - 0.6) / 0.4);
        const q = lin(A.pos, B.pos, s), o = off(v);
        return { pos: [q[0] + o[0], y + o[1], q[2] + o[2]], m: slerpM(A.m, B.m, s) };
      }
      const q = lin(A.pos, B.pos, v), b = mode === 'drive' ? detour * Math.sin(Math.PI * v) : 0;
      return { pos: [q[0] + side[0] * b, q[1] + 4 * H * v * (1 - v), q[2] + side[2] * b], m: slerpM(A.m, B.m, smooth(v)) };
    };
    let dur: number, f: (u: number) => Pose, g: number | undefined;
    if (mode === 'hop') {
      dur = real && base.g ? Math.sqrt((8 * H) / base.g) : TIME.hop;
      f = path; // linear in time: a true parabola, g = 8 H / dur^2
      g = (8 * H) / dur ** 2;
    } else {
      const L2 = Math.hypot(B.pos[0] - A.pos[0], B.pos[2] - A.pos[2]) + (mode === 'drive' ? Math.abs(detour) : 0);
      const spec = mode === 'drive' ? Math.max(TIME.minGround, L2 / TIME.ground) : mode === 'crane' ? TIME.crane : TIME.fly;
      const cap = base.caps[mode];
      if (real && cap) { const pc = pacer((v) => { const q = path(v); return { p: [q.pos], m: q.m }; }); dur = Math.max(spec, (PEAK * pc.L) / cap); f = (x) => path(pc.v(x)); }
      else { dur = spec; f = (x) => path(smooth(x)); }
    }
    return { ref, rel, t0, t1: t0 + dur, f, mode, B, g, from: A.pos };
  };
  const tripPose = (q: Trip, t: number, refOut?: PoseOut): Pose & { state?: PoseOut['state'] } => {
    if (t <= q.t0) { const r = refOut ?? base.pose(q.ref, t), p = compose(r, q.rel); return { pos: p.pos, m: p.m, state: r.state }; }
    if (t >= q.t1) return q.B;
    return q.f((t - q.t0) / (q.t1 - q.t0));
  };
  // the chosen trips so far, sampled (pose and box per sample)
  const chosen: { key: string; poses: Pose[]; boxes: Box[] }[] = [];
  /** Clash score of one candidate trip against the plan and the chosen trips (stops once over `stop`). */
  const scoreTrip = (p: ParkIn, q: Trip, stop: number): { score: number; fails: boolean } => {
    let score = 0, fails = false;
    const run = new Map<string, number>();
    const me = index.get(p.key)!;
    for (let s = 0; s < N; s++) {
      const t = s * dt, pose = tripPose(q, t, S[s].ps.get(q.ref)), box = boxOf(p.piece, pose), seen = new Set<string>();
      const test = (k: string, kp: Pose, kb: Box, meFirst: boolean) => {
        if (!hit(box, kb, 0)) return;
        const c = meFirst ? clashAt(p.key, pose, k, kp) : clashAt(k, kp, p.key, pose);
        if (!(c > CLASH.ignore)) return;
        seen.add(k);
        score += (c - CLASH.ignore) * dt;
        if (c > CLASH.fail) { const r0 = run.get(k) ?? t; run.set(k, r0); if (t - r0 + dt > CLASH.failDur + 1e-9) fails = true; } else run.delete(k);
      };
      for (const k of base.keys) test(k, S[s].ps.get(k)!, S[s].box.get(k)!, false);
      for (const c of chosen) test(c.key, c.poses[s], c.boxes[s], me < index.get(c.key)!);
      for (const k of run.keys()) if (!seen.has(k)) run.delete(k);
      if (score + (fails ? 100 : 0) > stop) break;
    }
    return { score: score + (fails ? 100 : 0), fails };
  };

  const trips = new Map<string, Trip>(), report: ParkTrip[] = [], taken: Box[] = [], spots: Record<string, Pose> = {};
  parkOrder(parked).forEach((p) => {
    const i = index.get(p.key)!, ref = rideOn(base, p), rel = compose(invert(base.local[ref]), p.local);
    const tBase = Math.min(build.start + i * PARK.stagger, base.leaveAt[ref] ?? Infinity), tMax = base.leaveAt[ref] ?? Infinity;
    const cands = spotCandidates(ctx, base, p, taken, PARK_SEARCH.spots);
    if (!cands.length) throw new Error(`parking: no free spot for ${p.key}`);
    const mode = p.piece.travel;
    const lifts = mode === 'drive' ? [0] : PARK_SEARCH.lifts, detours = mode === 'drive' ? PARK_SEARCH.detours : [0];
    let best: { trip: Trip; score: number; fails: boolean; spot: number; delay: number; lift: number; detour: number; late: boolean } | null = null;
    search: for (let si = 0; si < cands.length; si++) for (const delay of PARK_SEARCH.delays) {
      const t0 = tBase + delay;
      if (delay > 0 && t0 > tMax) break;
      for (const lift of lifts) for (const detour of detours) {
        const trip = makeTrip(p, ref, rel, t0, cands[si].pose, lift, detour), late = trip.t1 > until - 1e-6;
        // a trip that ends after LOCK starts is taken only when nothing else is found
        if (best && late && !best.late) continue;
        const stop = best && best.late === late ? best.score : Infinity;
        const r = scoreTrip(p, trip, stop);
        if (!best || (best.late && !late) || r.score < best.score) best = { trip, score: r.score, fails: r.fails, spot: si, delay, lift, detour, late };
        if (best.score === 0 && !best.late) break search;
      }
    }
    const b = best!;
    trips.set(p.key, b.trip);
    spots[p.key] = b.trip.B; taken.push(cands[b.spot].box);
    chosen.push({ key: p.key, poses: S.map((x, s) => tripPose(b.trip, s * dt, x.ps.get(ref))), boxes: S.map((x, s) => boxOf(p.piece, tripPose(b.trip, s * dt, x.ps.get(ref)))) });
    report.push({ key: p.key, mode: b.trip.mode, ref, t0: b.trip.t0, t1: b.trip.t1, spot: b.spot, delay: b.delay, lift: b.lift, detour: b.detour, score: b.score, fails: b.fails });
  });

  const hops = [...base.hops], moves = [...base.moves], lockAt = { ...base.lockAt }, leaveAt = { ...base.leaveAt };
  for (const p of parked) {
    const q = trips.get(p.key)!;
    if (q.mode === 'hop') hops.push({ key: p.key, t0: q.t0, t1: q.t1, from: q.from!, g: q.g! });
    moves.push({ mode: q.mode, key: p.key, keys: [p.key], t0: q.t0, t1: q.t1 });
    lockAt[p.key] = q.t1; leaveAt[p.key] = q.t0;
  }
  const clampT = (t: number) => Math.min(base.total, Math.max(0, Number.isFinite(t) ? t : 0));
  const parkPose = (k: string, t: number, refOut?: PoseOut): PoseOut => {
    t = clampT(t);
    const q = trips.get(k)!, beat = base.beatAt(t);
    if (t <= q.t0) { const r = refOut ?? base.pose(q.ref, t), p = compose(r, q.rel); return { pos: p.pos, m: p.m, beat, state: r.state }; }
    if (t >= q.t1) return { pos: q.B.pos, m: q.B.m, beat, state: 'locked' };
    const p = q.f((t - q.t0) / (q.t1 - q.t0));
    return { pos: p.pos, m: p.m, beat, state: 'moving' };
  };
  const keys = [...base.keys, ...parked.map((p) => p.key)];
  const frame = [...base.frame];
  for (const k in spots) { const b = boxOf(PIECE_BY_ID[k.split('#')[0]], spots[k]); for (let i = 0; i < 8; i++) frame.push([i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]); }
  const out: Plan & { parked: Record<string, Pose>; parkTrips: ParkTrip[] } = {
    ...base,
    keys,
    piece: { ...base.piece, ...Object.fromEntries(parked.map((p) => [p.key, p.piece])) },
    local: { ...base.local, ...Object.fromEntries(parked.map((p) => [p.key, p.local])) },
    travel: { ...base.travel, ...Object.fromEntries(parked.map((p) => [p.key, p.piece.travel])) },
    unitOf: { ...base.unitOf, ...Object.fromEntries(parked.map((p) => [p.key, p.unit])) },
    units: base.units.map((u) => ({ ...u, keys: [...u.keys, ...parked.filter((p) => p.unit === u.id).map((p) => p.key)] })),
    lying: { ...base.lying, ...spots }, end: { ...base.end, ...spots },
    lockAt, leaveAt, hops, moves, frame, parked: spots, parkTrips: report,
    pose: (k, t) => (trips.has(k) ? parkPose(k, t) : base.pose(k, t)),
    poses: (t) => { const m = base.poses(t); for (const k of trips.keys()) m.set(k, parkPose(k, t, m.get(trips.get(k)!.ref))); return m; },
  };
  return out;
}
/** The block a parked module rides on in its vehicle, chosen as the planner chooses riders: a drive module rides with
 *  the nearest drive block of its unit (the chassis), any other module with its core when that is at least as near as
 *  the nearest drive block (a rider), else with that drive block. */
function rideOn(base: Plan, p: ParkIn): string {
  const u = base.units.find((q) => q.id === p.unit)!, lb = (pc: Piece, ps: Pose) => boxOf(pc, ps), me = lb(p.piece, p.local);
  const gap = (a: Box, b: Box) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k])));
  const drives = u.keys.filter((k) => base.travel[k] === 'drive').map((k) => ({ k, d: gap(me, lb(base.piece[k], base.local[k])) })).sort((a, b) => a.d - b.d);
  if (!drives.length) return u.core;
  if (p.piece.travel === 'drive') return drives[0].k;
  return gap(me, lb(base.piece[u.core], base.local[u.core])) <= drives[0].d + 1e-6 ? u.core : drives[0].k;
}
/** The parked blocks of a plan and their spots (empty when nothing parks). */
export const parkedOf = (plan: Plan): Record<string, Pose> => (plan as Plan & { parked?: Record<string, Pose> }).parked ?? {};
