/**
 * Snap Titans combine sandbox, piece 2: the burst-and-relock assembly routine. Pure (no three.js), uses math.ts.
 * Design source: art/concept/mythic/combine-spec.json ("docking.sequence", "laws", "sandbox_plan" item 4: one routine,
 * six beats) and open decision "burst" = option 0: cores lock first; light parts burst and fly; heavy parts roll, are
 * craned or rocket-hop at ground level; then it stands up.
 *
 * One routine for any socket map (no per-combo animation). planAssembly(input) takes:
 *   pieces   every instance: key "piece#inst", piece data (travel mode, mass, size), unit = its machine,
 *            local = pose in its vehicle (vehicle origin on the ground, faces +Z), end = pose in the standing combo,
 *            stage = build stage name (stages give the order, standing height breaks ties)
 *   stages   stage names in build order (default: one stage, bottom to top)
 *   lie      'prone' (default): build lying face down = the combo turned +90 deg about X, lifted so its lowest
 *            corner is on y = 0; RISE stands it up. 'stand': build standing, RISE is a pause.
 *   crane    key of the module that does the crane lifts (it may move only after every crane piece is placed)
 *   starts   optional start frame per unit {pos, yaw}; default: a ring around the build site, facing in
 *   pace     'game': the 'real' caps (and hop gravity) times one factor k, found by bisection so the run lasts
 *            input.target seconds (fitSpeed). 'spec' (default here): the spec's ~10 s timing (TIME). 'real': every move lasts at least PEAK x its path
 *            length / its speed cap (REAL: fly 25, drive on the ground 8, final jack/slide into a socket 1, crane 4,
 *            core docking 2, RISE 4 m/s at the fastest point) and runs a trapezoid speed profile along its own path
 *            (speeds up over the first 20 % of its time, cruises, brakes over the last 20 %), so no tracked point of
 *            it goes faster than the cap; a hop takes the true ballistic time of its arc under g = 9.81. Beat windows
 *            stretch to fit; the order and every rule below are the same in both paces.
 * and returns a Plan: beats, total, pose(key, t) = {pos, m, beat, state} for every key, arrivals, VFX windows,
 * moves (every timed move with its travel mode; peakSpeeds(plan) measures them).
 * Deterministic: pose(key, t) is a pure function of t. Units: metres, seconds; rotations as row-major Mat3.
 * Clashes: clashScan(plan) tests every block against every other (oriented sub-boxes, separating axes) over the run,
 * less intended contact (clashModel); planAt runs a repair loop on top of the plan (repair(): another cloud spot, a
 * higher hop or high path, another side to come down on, another ground route, leaving earlier, waiting for a blocker).
 * pacing(plan) measures BUILD: the longest gap between arrivals and the longest stretch with only jacks moving.
 *
 * Generic rules (nothing per combo):
 * - Spine = the heaviest core. Its vehicle parks with the core over its lying socket; the core rises onto it.
 * - A unit with no 'drive' module flies (only Phoenix): it lands whole on the spine's top face (on the ground beside the
 *   build when the spine's top has no clear spot for it).
 * - Modules that touch their core ride on it (riders); 'drive' modules and what touches them stay parked (chassis).
 * - A core whose socket is under the spine parks nose to nose on the spine's axis and slides in later; a core whose
 *   socket is on top of the spine is lifted onto it upright in CLUSTER; any other core locks while still on its
 *   wheels beside the spine and settles in BURST/BUILD (waiting on a pre-dock shifted along the spine axis while
 *   spine modules still block its socket).
 * - Parking spots are searched (nearest clear spot to the unit's sockets, never on a socket that fills before the
 *   parked piece leaves); start positions are pushed straight back from the parking spot to the ring.
 * - BUILD order: stage order, then standing height; a crane piece waits for a 'drive' piece whose rise column it
 *   would block (same stage); the crane carrier moves after every crane piece. Mirrored pairs move together.
 * - 'drive' stays on the ground until its jack (its last <= 1 s at pace 'spec', the jack at <= 1 m/s at 'real'),
 *   then rises straight into the socket (from below when the column under the socket is clear, else from beside);
 *   'crane' = slow high arc; 'hop' = one ballistic hop; 'fly' = kick out on a ram into the cloud, hang, fly in.
 * - A block may bend its middle joint in its socket (Pose.knee, data.ts Placement.knee): it bends over its last move.
 * Standing builds (lie 'stand', a four-legged combo: CHIMERA v2) add these rules; a lying build (TITAN v2) is unchanged:
 * - A core whose socket is off one end of the spine on its axis (a head) is 'ahead': like 'under' it parks on the axis
 *   and slides in at socket height; two at one end park in a line (socket furthest out nearest) and drive in as a
 *   convoy. Such a core lifts clear of its chassis, turns at the top, and only its slide waits for what is in its path;
 *   cores of one end settle nearest first. Units parked beside the build keep out of the spine's approach lane and of
 *   the spine's vehicle before it rises.
 * - A module whose socket is in such a slide path arrives after that core (its last leg too: a hop's slide in, a high
 *   move's lowering). A crane is hoisted at once whatever its 'land' waits.
 * - A limb (a drive piece with a root or middle hinge whose socket pitches it or bends its knee) docks root first: it
 *   rises level to its root collar, then swings down about its root and bends its knee. It waits for what is parked in
 *   its way to leave; a foot under it mounts after it, rolls out once the limb is off the ground, waits beside clear of
 *   the limb's swing and slides in under it.
 * - Kicks: the top layer first; straight up first when nothing is over the piece, else out first; tipped only once
 *   clear; a cloud spot over a fly or crane socket's descent column scores worse; the kick path keeps clear of its own
 *   machine's blocks too. A high move that slides in comes down on a side whose column is clear (and clear of the
 *   cranes held up high). A hop that starts beside a block of its own machine jacks straight up first; one whose arc
 *   would come down through the core it docks against lands further along and slides back in.
 * - With a strict BUILD clip (input.clip) the clash repair also works on every BUILD pair over that limit, scans at
 *   the checks' rate and may run REPAIR.strictRounds rounds; in a standing build it never waits on a later module.
 */
import type { Piece, Travel } from './data';
import { clearanceReport, pieceBoxes } from './measure';
import { add, apply3, cross, DEG, dot, len, mul3, norm, rotX, rotY, scale, sub, type Mat3, type Vec3 } from './math';

// ---------------------------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------------------------
/** knee: a hinge-'mid' piece's middle joint in degrees (data.ts Placement.knee); absent = straight. */
export interface Pose { pos: Vec3; m: Mat3; knee?: number }
export type BeatName = 'CALL' | 'CLUSTER' | 'BURST' | 'BUILD' | 'LOCK' | 'RISE';
export type PieceState = 'vehicle' | 'cluster' | 'burst' | 'moving' | 'locked';
export interface PieceIn { key: string; piece: Piece; unit: string; local: Pose; end: Pose; stage?: string }
export interface StartFrame { pos: Vec3; yaw: number }
export type Pace = 'spec' | 'real' | 'game';
export interface AssemblyInput {
  pieces: PieceIn[]; stages?: string[]; lie?: 'prone' | 'stand'; crane?: string; starts?: Record<string, StartFrame>; pace?: Pace;
  target?: number;   // pace 'game': the run's length in seconds (k is found to hit it)
  tol?: number;      // pace 'game': how close to target (s), default 0.05
  tweaks?: Tweaks;   // a head start for the clash repair (e.g. what pace 'real' found); default none
  repair?: boolean;  // run the clash repair (default true)
  vcap?: { v: number; g: number }; // pace 'spec' only (Rulings of 28 Nov, R2: no pops): every move held to a peak speed of
                     // v m/s (any tracked point) and hops to gravity g, timed like pace 'real' but never shorter than its
                     // spec time; plan.pace stays 'spec' (a per-combo setting, data.ts SocketMap.specCap)
  clip?: number;     // strict BUILD clip limit (m; the slice form's check, buildClip): when set, the clash repair also
                     // works on every pair deeper than this at any time in BUILD, not only on clashScan's clashes
}
/** Travel modes of the timed moves: 'drive' = on the ground (vehicles in CLUSTER, drive modules before the jack),
 *  'jack' = a drive module's final jack/slide into its socket, 'dock' = a core (and what rides on it) docking. */
export type MoveMode = 'drive' | 'jack' | 'fly' | 'crane' | 'hop' | 'dock' | 'rise';
export const MOVE_MODES: MoveMode[] = ['fly', 'drive', 'jack', 'crane', 'hop', 'dock', 'rise'];
export interface Move { mode: MoveMode; key: string; keys: string[]; t0: number; t1: number }
/** knee: only on a block whose socket bends its middle joint (it bends from 0 to its socket's knee over its last move). */
export interface PoseOut { pos: Vec3; m: Mat3; beat: BeatName; state: PieceState; knee?: number }
export interface Beat { name: BeatName; start: number; end: number }
export interface Arrival { key: string; t: number; depart: number; stage: string; travel: Travel; height: number; step: number }
export interface Span { key: string; t0: number; t1: number }
/** ahead: (a standing build only) a core whose socket is off one end of the spine, on its axis (a head, a tail): it
 *  parks on the axis and slides in along it at socket height, like 'under'. */
export type Relation = 'spine' | 'under' | 'over' | 'beside' | 'flyer' | 'ahead';
export interface UnitInfo {
  id: string; core: string; keys: string[]; rel: Relation; riders: string[]; chassis: string[];
  start: StartFrame; stage: StartFrame; driveT: [number, number]; lockT: number;
}
export interface Plan {
  pace: Pace;
  speed: number | null;               // k: the REAL caps times k (1 at 'real', found at 'game'; null at 'spec')
  caps: Record<MoveMode, number | null>; // this plan's speed caps (m/s; hop: none, see g); all null at 'spec'
  g: number | null;                   // hop gravity of this plan (REAL.g k^2; null at 'spec')
  target: number | null;              // pace 'game': the total it was fitted to
  piece: Record<string, Piece>;       // every key's piece
  local: Record<string, Pose>;        // every key's pose in its own vehicle
  total: number; beats: Beat[]; keys: string[]; spine: string; lie: 'prone' | 'stand'; tilt: number; stages: string[];
  travel: Record<string, Travel>; unitOf: Record<string, string>; units: UnitInfo[];
  lying: Record<string, Pose>;       // sockets of the lying build (= the pose at the start of RISE)
  end: Record<string, Pose>;         // standing combo (= the last frame)
  order: string[];                   // module build order
  arrivals: Arrival[];               // modules, in arrival order
  lockAt: Record<string, number>;    // when each piece reaches its socket
  leaveAt: Record<string, number>;   // when each module leaves its vehicle (kick or build departure)
  cranes: (Span & { carrier: string })[];
  hops: (Span & { from: Vec3; g: number })[]; // g = the hop arc's vertical acceleration (m/s2)
  links: (Span & { core: string })[]; // a core locked to the spine before it sits in its socket
  frame: Vec3[];                      // points that frame the whole run
  standLow: number;                   // lowest corner of the standing combo (its own data)
  riseAt: number;                     // start of RISE
  moves: Move[];                      // every timed move (what peakSpeeds measures)
  kicks: Span[];                      // BURST: each fly module's kick into the cloud
  jackAt: Record<string, number>;     // drive modules: when the jack (leaving the ground) starts
  tweaks: Tweaks;                     // what the clash repair settled on
  repairs: number;                    // repair rounds it took
  pose(key: string, t: number): PoseOut;
  poses(t: number): Map<string, PoseOut>;
  beatAt(t: number): BeatName;
  riseDeg(t: number): number;
}

// ---------------------------------------------------------------------------------------------------------------
// Small math: poses, easing, quaternions, hashing
// ---------------------------------------------------------------------------------------------------------------
const TR = (m: Mat3): Mat3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
export const compose = (a: Pose, b: Pose): Pose => ({ pos: add(a.pos, apply3(a.m, b.pos)), m: mul3(a.m, b.m) });
export const invert = (a: Pose): Pose => { const t = TR(a.m); return { pos: scale(apply3(t, a.pos), -1), m: t }; };
const lerp3 = (a: Vec3, b: Vec3, u: number): Vec3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
const clamp01 = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u);
export const smooth = (u: number) => { u = clamp01(u); return u * u * (3 - 2 * u); };
const smoother = (u: number) => { u = clamp01(u); return u * u * u * (u * (u * 6 - 15) + 10); };
const easeOut = (u: number) => { u = clamp01(u); return 1 - (1 - u) ** 3; };
const dist2 = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
/** A drive piece's last move: up first (jacks), then in sideways. From below it is a straight rise. */
const dockPath = (a: Vec3, b: Vec3, s: number): Vec3 => {
  const gy = smooth(s / 0.55), gx = smooth((s - 0.25) / 0.75);
  return [a[0] + (b[0] - a[0]) * gx, a[1] + (b[1] - a[1]) * gy, a[2] + (b[2] - a[2]) * gx];
};
const yawPose = (pos: Vec3, yaw: number): Pose => ({ pos, m: rotY(yaw) });
/** Heading (deg about Y) of a rotation: where its +Z points, or the nearest yaw when +Z is near vertical. */
export function headingOf(m: Mat3): number {
  const fx = m[2], fz = m[8];
  return Math.hypot(fx, fz) > 0.5 ? Math.atan2(fx, fz) / DEG : Math.atan2(m[2] - m[6], m[0] + m[8]) / DEG;
}

type Q = [number, number, number, number]; // x y z w
function quat(m: Mat3): Q {
  const [a, b, c, d, e, f, g, h, i] = m, tr = a + e + i;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; return [(h - f) / s, (c - g) / s, (d - b) / s, 0.25 * s]; }
  if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; return [0.25 * s, (b + d) / s, (c + g) / s, (h - f) / s]; }
  if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; return [(b + d) / s, 0.25 * s, (f + h) / s, (c - g) / s]; }
  const s = Math.sqrt(1 + i - a - e) * 2; return [(c + g) / s, (f + h) / s, 0.25 * s, (d - b) / s];
}
function qmat(q: Q): Mat3 {
  const [x, y, z, w] = q;
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}
function slerpQ(a: Q, b: Q, u: number): Q {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s0 = d < 0 ? -1 : 1; d *= s0;
  let wa = 1 - u, wb = u * s0;
  if (d < 0.9995) { const th = Math.acos(d), s = Math.sin(th); wa = Math.sin((1 - u) * th) / s; wb = (Math.sin(u * th) / s) * s0; }
  const q: Q = [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb, a[3] * wa + b[3] * wb];
  const l = Math.hypot(...q); return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
/** Rotation from a to b; u <= 0 and u >= 1 return a and b exactly (exact end poses). */
export const slerpM = (a: Mat3, b: Mat3, u: number): Mat3 => (u <= 0 ? a : u >= 1 ? b : qmat(slerpQ(quat(a), quat(b), u)));
function axisAngle(axis: Vec3, deg: number): Mat3 {
  const [x, y, z] = norm(axis), c = Math.cos(deg * DEG), s = Math.sin(deg * DEG), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
/** Deterministic 0..1 from a string and a channel. */
function hash(s: string, k: number): number {
  let h = (2166136261 ^ Math.imul(k + 1, 374761393)) >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
/** Angle (rad) between two rotations. */
function angleOf(a: Mat3, b: Mat3): number {
  let tr = 0; for (let i = 0; i < 9; i++) tr += a[i] * b[i];
  return Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2)));
}

// ---------------------------------------------------------------------------------------------------------------
// Pace 'real': trapezoid speed profile along a path's own length
// ---------------------------------------------------------------------------------------------------------------
const TRAP = 0.2;              // share of a move's time spent speeding up (and again braking)
export const PEAK = 1 / (1 - TRAP); // peak speed / average speed of the trapezoid (1.25)
/** Distance covered (0..1) at time fraction u: accelerate, cruise at PEAK, brake. */
function trap(u: number): number {
  u = clamp01(u);
  if (u < TRAP) return (PEAK * u * u) / (2 * TRAP);
  if (u > 1 - TRAP) { const w = 1 - u; return 1 - (PEAK * w * w) / (2 * TRAP); }
  return PEAK * (u - TRAP / 2);
}
function trapInv(s: number): number {
  const a = (PEAK * TRAP) / 2;
  if (s <= 0) return 0; if (s >= 1) return 1;
  if (s < a) return Math.sqrt((2 * TRAP * s) / PEAK);
  if (s > 1 - a) return 1 - Math.sqrt((2 * TRAP * (1 - s)) / PEAK);
  return s / PEAK + TRAP / 2;
}
export interface Pacer { L: number; v: (u: number) => number; u: (v: number) => number }
/** Length of a path given by its tracked points at path parameter v (0..1): per step the largest move of any tracked
 *  point, plus 1 m per radian when a rotation is given (so a turn in place takes time too). A step's chord cuts a sharp
 *  corner of the path short, so a step counts at least the mean of its neighbours. v(u) = the path parameter at time
 *  fraction u under the trapezoid profile (exact ends), u(v) inverts it. */
export function pacer(pts: (v: number) => { p: Vec3[]; m?: Mat3 }, n = 256): Pacer {
  const smp = Array.from({ length: n + 1 }, (_, i) => pts(i / n)), np = smp[0].p.length;
  const ch = Array.from({ length: np }, (_, j) => Float64Array.from({ length: n }, (_, i) => len(sub(smp[i + 1].p[j], smp[i].p[j]))));
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    let d = 0;
    for (let j = 0; j < np; j++) {
      const c = ch[j], nb = i === 0 ? c[1] ?? 0 : i === n - 1 ? c[n - 2] ?? 0 : (c[i - 1] + c[i + 1]) / 2;
      d = Math.max(d, c[i], nb);
    }
    const ma = smp[i].m, mb = smp[i + 1].m;
    if (ma && mb) d += angleOf(ma, mb);
    cum[i + 1] = cum[i] + d;
  }
  const L = cum[n];
  const v = (u: number) => {
    if (u <= 0) return 0; if (u >= 1) return 1; if (L < 1e-9) return u;
    const s = trap(u) * L;
    let lo = 0, hi = n;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
    const d = cum[hi] - cum[lo];
    return Math.min(1, (lo + (d > 1e-12 ? (s - cum[lo]) / d : 0)) / n);
  };
  const u = (vv: number) => {
    if (vv <= 0) return 0; if (vv >= 1) return 1; if (L < 1e-9) return vv;
    const x = vv * n, i = Math.min(n - 1, Math.floor(x));
    return trapInv((cum[i] + (cum[i + 1] - cum[i]) * (x - i)) / L);
  };
  return { L, v, u };
}

// ---------------------------------------------------------------------------------------------------------------
// Boxes: oriented boxes (SAT), axis-aligned bounds
// ---------------------------------------------------------------------------------------------------------------
interface OBB { c: Vec3; ax: [Vec3, Vec3, Vec3]; h: Vec3 }
export interface Box { min: Vec3; max: Vec3 }
function obbsOf(p: Piece, ps: Pose): OBB[] {
  return pieceBoxes(p, ps.knee).map((sb) => {
    const M = mul3(ps.m, sb.m);
    return { c: add(ps.pos, apply3(ps.m, sb.c)), ax: [[M[0], M[3], M[6]], [M[1], M[4], M[7]], [M[2], M[5], M[8]]], h: [sb.s[0] / 2, sb.s[1] / 2, sb.s[2] / 2] };
  });
}
function obbCorners(o: OBB): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < 8; i++) {
    const a = i & 1 ? 1 : -1, b = i & 2 ? 1 : -1, c = i & 4 ? 1 : -1;
    out.push([0, 1, 2].map((k) => o.c[k] + a * o.ax[0][k] * o.h[0] + b * o.ax[1][k] * o.h[1] + c * o.ax[2][k] * o.h[2]) as Vec3);
  }
  return out;
}
function boxOfObb(o: OBB): Box {
  const e = [0, 1, 2].map((k) => Math.abs(o.ax[0][k]) * o.h[0] + Math.abs(o.ax[1][k]) * o.h[1] + Math.abs(o.ax[2][k]) * o.h[2]);
  return { min: [o.c[0] - e[0], o.c[1] - e[1], o.c[2] - e[2]], max: [o.c[0] + e[0], o.c[1] + e[1], o.c[2] + e[2]] };
}
function unionBox(bs: Box[]): Box {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of bs) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], b.min[k]); max[k] = Math.max(max[k], b.max[k]); }
  return { min, max };
}
export const boxOf = (p: Piece, ps: Pose): Box => unionBox(obbsOf(p, ps).map(boxOfObb));
const moveBox = (b: Box, d: Vec3): Box => ({ min: add(b.min, d), max: add(b.max, d) });
/** Boxes overlap by more than -m (m > 0 adds clearance, m < 0 allows that much overlap). */
export const hit = (a: Box, b: Box, m = 0) =>
  a.min[0] < b.max[0] + m && a.max[0] > b.min[0] - m && a.min[1] < b.max[1] + m && a.max[1] > b.min[1] - m && a.min[2] < b.max[2] + m && a.max[2] > b.min[2] - m;
const gapBox = (a: Box, b: Box) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k])));
/** SAT penetration depth of two oriented boxes (< 0: separated by about that much). */
function depth(a: OBB, b: OBB): number {
  const d = sub(b.c, a.c);
  const axes: Vec3[] = [...a.ax, ...b.ax];
  for (const u of a.ax) for (const v of b.ax) { const c = cross(u, v), l = len(c); if (l > 1e-6) axes.push(scale(c, 1 / l)); }
  let best = Infinity;
  for (const L of axes) {
    const ra = a.h[0] * Math.abs(dot(a.ax[0], L)) + a.h[1] * Math.abs(dot(a.ax[1], L)) + a.h[2] * Math.abs(dot(a.ax[2], L));
    const rb = b.h[0] * Math.abs(dot(b.ax[0], L)) + b.h[1] * Math.abs(dot(b.ax[1], L)) + b.h[2] * Math.abs(dot(b.ax[2], L));
    best = Math.min(best, ra + rb - Math.abs(dot(d, L)));
    if (best < 0) return best;
  }
  return best;
}
/** Penetration of two placed pieces, main boxes only. */
export const pieceDepth = (pa: Piece, a: Pose, pb: Piece, b: Pose) => depth(obbsOf(pa, a)[0], obbsOf(pb, b)[0]);
/** Penetration of two placed pieces over all their sub-boxes. */
const subDepth = (oa: OBB[], ob: OBB[]) => { let d = -Infinity; for (const x of oa) for (const y of ob) { const v = depth(x, y); if (v > d) d = v; } return d; };

/**
 * Clash depth of two placed blocks: their SAT depth (largest over their sub-boxes) less what an intended contact
 * explains. Two rest forms count: the vehicle (two blocks of one machine) and the lying build (any two). With d = their
 * depth in that form and r = how far their relative pose is from it (relative offset + the smaller block's half
 * diagonal x relative turn), d - r is expected: a module riding on its core (r = 0), socket neighbours touching at lock
 * (r -> 0), a block easing off its vehicle. Used by the planner's path searches and by clashScan.
 */
type ClashFn = (a: string, pa: Pose, b: string, pb: Pose, oa?: OBB[], ob?: OBB[]) => number;
export function clashModel(piece: (k: string) => Piece, lying: Record<string, Pose>, local: Record<string, Pose>, unitOf: Record<string, string>): ClashFn {
  interface Rest { dl: number; rl: Pose; dv: number; rv: Pose | null; r: number }
  const cache = new Map<string, Rest>();
  const rest = (a: string, b: string): Rest => {
    const id = `${a}|${b}`;
    let q = cache.get(id);
    if (!q) {
      const pa = piece(a), pb = piece(b), same = unitOf[a] === unitOf[b];
      q = {
        dl: subDepth(obbsOf(pa, lying[a]), obbsOf(pb, lying[b])), rl: compose(invert(lying[a]), lying[b]),
        dv: same ? subDepth(obbsOf(pa, local[a]), obbsOf(pb, local[b])) : -Infinity, rv: same ? compose(invert(local[a]), local[b]) : null,
        r: Math.min(len(pa.size), len(pb.size)) / 2,
      };
      cache.set(id, q);
    }
    return q;
  };
  return (a, pa, b, pb, oa, ob) => {
    const q = rest(a, b), rel = compose(invert(pa), pb), A = oa ?? obbsOf(piece(a), pa);
    // explained by a rest form f (depth d): d - r anywhere; within d + 1 m of it, also their overlap in that form's
    // relative attitude at the current relative position (capped by d), so sliding into a data overlap from the side
    // counts as the contact it is
    const expl = (d: number, f: Pose | null) => {
      if (!f || !(d > 0)) return 0;
      const dp = len(sub(rel.pos, f.pos)), e = d - dp - q.r * angleOf(rel.m, f.m);
      const fb = compose(pa, { pos: rel.pos, m: f.m });
      if (pb.knee) fb.knee = pb.knee;
      return Math.max(0, e, dp <= d + 1 ? Math.min(d, subDepth(A, obbsOf(piece(b), fb))) : 0);
    };
    return subDepth(A, ob ?? obbsOf(piece(b), pb)) - Math.max(expl(q.dl, q.rl), expl(q.dv, q.rv));
  };
}

/** What the clash repair changes (plan -> clashScan -> tweak -> plan); every value only grows, so the loop settles. */
export interface Wait { y: string; ev: 'leave' | 'arrive' | 'land'; gap: number } // land: its final lowering starts after y arrives
export interface Tweaks {
  spot: Record<string, number>;   // fly: cloud spots skipped (the next clear spot: turned, further out, higher)
  hop: Record<string, number>;    // hop: metres added to the apex
  high: Record<string, number>;   // fly, crane: metres added to the cruise height
  lift: Record<string, number>;   // core: metres added to its settle lift (arc, hover or twist)
  route: Record<string, number>;  // drive: ground leg 0 straight, 1 along its own length first, 2 across first
  side: Record<string, number>;   // fly, crane: which clear side it slides in from when its socket is overhung (0 = nearest)
  avoid: Record<string, Box[]>;   // fly: regions its cloud spot keeps clear of (where a moving block went through it)
  early: Record<string, number>;  // fly, crane: leave that share of the move earlier (same arrival, slower); drive: > 0 =
                                  // drive out as soon as it may and wait at its base until the jack
  after: Record<string, Wait[]>;  // a module's departure (or a core's settle) waits for another block to leave or arrive
}
export const noTweaks = (): Tweaks => ({ spot: {}, hop: {}, high: {}, lift: {}, route: {}, side: {}, avoid: {}, early: {}, after: {} });
const cloneTweaks = (t?: Tweaks): Tweaks => {
  const o = noTweaks();
  if (t) {
    for (const k of ['spot', 'hop', 'high', 'lift', 'route', 'side', 'early'] as const) Object.assign(o[k], t[k] ?? {});
    for (const k in t.after) o.after[k] = t.after[k].map((w) => ({ ...w }));
    for (const k in t.avoid ?? {}) o.avoid[k] = t.avoid[k].map((b) => ({ min: [...b.min] as Vec3, max: [...b.max] as Vec3 }));
  }
  return o;
};
/** Lowest corner of a placed piece (all its boxes, tails included). */
export const lowestOf = (p: Piece, ps: Pose) => Math.min(...obbsOf(p, ps).flatMap(obbCorners).map((c) => c[1]));

// ---------------------------------------------------------------------------------------------------------------
// Timing (seconds at 1x). Five machines come out at about 9.8 s at pace 'spec' (spec: 8 to 10 s for five); at pace
// 'real' these are the minimum durations and REAL's caps stretch them (about 64 s for TITAN v2).
// ---------------------------------------------------------------------------------------------------------------
export const TIME = {
  call: 0.7,          // CALL: sockets light up, keys turn
  drive: 1.45,        // CLUSTER: drive from the ring to the parking spot
  driveGap: 0.12,     // stagger between units (pushed later while two paths would touch)
  spineRise: 0.35,    // spine core rises from its own chassis onto its socket
  dock: 0.6,          // a core lifted onto the spine
  flight: 1.8,        // the flyer's trip from the ring to the spine top
  kickGap: 0.025,     // BURST: stagger of the kicks
  kick: 0.35,         // ram stroke into the cloud
  burst: 0.95,        // BURST beat length
  firstArrival: 1.4,  // first BUILD arrival after the burst starts
  step: 0.12,         // arrival stagger between build steps
  slide: 0.2,         // a hop's slide in from beside its socket
  fly: 0.7, crane: 1.2, hop: 0.6,
  ground: 11,         // m/s on the ground
  minGround: 0.25,
  dockMax: 0.95,      // a drive piece leaves the ground at most this long before it locks
  settle: 0.5, underSettle: 1.1,
  lock: 0.45, rise: 1.2,
  standRise: 0.4,     // RISE of a standing build (it is built on its feet): a short pause while it takes its weight
};
/** Pace 'real': speed caps in m/s (peak speed of any tracked point of the move) and gravity for hops.
 *  rise = the fastest point of the combo while it stands up (like a crane boom being raised: the crane cap). */
export const REAL = { fly: 25, drive: 8, jack: 1, crane: 4, dock: 2, rise: 4, g: 9.81 };
/** The caps of pace 'real' times k (and g times k^2, so a hop of the same height keeps its shape and takes 1/k the time). */
export interface Caps { fly: number; drive: number; jack: number; crane: number; hop: null; dock: number; rise: number; g: number }
export const capsAt = (k: number): Caps =>
  ({ fly: REAL.fly * k, drive: REAL.drive * k, jack: REAL.jack * k, crane: REAL.crane * k, hop: null, dock: REAL.dock * k, rise: REAL.rise * k, g: REAL.g * k * k });
export const CAPS: Record<MoveMode, number | null> = (({ g: _g, ...c }) => c)(capsAt(1));
const NO_CAPS: Record<MoveMode, number | null> = { fly: null, drive: null, jack: null, crane: null, hop: null, dock: null, rise: null };

interface Seg { t0: number; state: PieceState; f: (t: number) => Pose }
interface UnitW {
  id: string; keys: string[]; core: string; rel: Relation; riders: string[]; chassis: string[];
  local: Record<string, Pose>; relCore: Record<string, Pose>;
  start: StartFrame; stage: StartFrame; driveT: [number, number]; lockT: number;
  path: (s: number) => { pos: Vec3; yaw: number };
  ease: (u: number) => number; dur: number; // time fraction -> path parameter, and the drive (or flight) duration
  dock?: Pose; land?: Pose;
}
/** A timed move: f(u) over time fraction u (0..1), its duration, and u(v) = time fraction where path parameter v is. */
interface Timed { dur: number; f: (u: number) => Pose; u: (v: number) => number }
interface Approach { kind: 'column' | 'side'; xz: [number, number]; sweep: Box }
interface Parked { key: string; unit: string; pose: Pose; box: Box }

const YAWS = [0, 90, 180, 270];
const DOCK_LIFT = 2.5; // a core lifted onto the spine crosses this much above its socket height
const OFFS = Array.from({ length: 97 }, (_, i) => (i === 0 ? 0 : (((i + 1) >> 1) * 0.25) * (i % 2 ? 1 : -1))); // 0, +.25, -.25, ...
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

export function planAssembly(input: AssemblyInput): Plan {
  const pace: Pace = input.pace ?? 'spec';
  if (pace === 'spec') return planAt(input, 0);
  if (pace === 'real') return planAt(input, 1);
  return fitSpeed(input);
}

/** Pace 'game': one factor k on every 'real' cap (hop gravity k^2), found by bisection (on log k) so the total lands
 *  within tol of input.target. The total falls as k grows (every timed move is the longer of its spec time and its
 *  capped time), so the bracket is grown by doubling first. The search runs with the tweaks it was given (no repair);
 *  the clash repair then runs at the k found, and when it changed anything the search runs again from there. */
function fitSpeed(input: AssemblyInput): Plan {
  const target = input.target, tol = input.tol ?? 0.05;
  if (!(target !== undefined && target > 0)) throw new Error("assemble: pace 'game' needs a target total (s)");
  let tw = cloneTweaks(input.tweaks), k0 = 0;
  for (let round = 0; round < 3; round++) {
    const at = (k: number) => planOnce(input, k, target, tw);
    let lo = k0 > 0 ? k0 / 1.06 : 1, pLo = at(lo);
    while (pLo.total <= target && lo > 1 / 64) { lo /= 2; pLo = at(lo); }
    let hi = k0 > 0 ? Math.max(lo * 1.0001, k0 * 1.06) : lo * 2, pHi = at(hi);
    while (pHi.total > target && hi < 256) { lo = hi; pLo = pHi; hi *= 2; pHi = at(hi); }
    let best = Math.abs(pLo.total - target) <= Math.abs(pHi.total - target) ? pLo : pHi;
    for (let i = 0; i < 48 && Math.abs(best.total - target) > tol && hi / lo > 1 + 1e-9; i++) {
      const mid = Math.sqrt(lo * hi), pm = at(mid);
      if (Math.abs(pm.total - target) < Math.abs(best.total - target)) best = pm;
      if (pm.total > target) lo = mid; else hi = mid;
    }
    k0 = best.speed!;
    if (input.repair === false) return best;
    const fixed = planAt(input, k0, target, tw);
    if (fixed.repairs === 0 || Math.abs(fixed.total - target) <= tol || round === 2) return fixed;
    tw = cloneTweaks(fixed.tweaks);
  }
  throw new Error('unreachable');
}

/** The clash repair: plan, scan every block against every other (clashScan), and for each clash change what the
 *  block that moved into the other does, by its kind of move: a kicked or hanging piece takes the next clear cloud spot;
 *  a hop, a fly or crane path, a core's settle is raised; a ground leg takes another route; failing that it waits until
 *  the blocker has left (or arrived). Up to REPAIR.rounds rounds; the plan with the least clash is kept. */
export const REPAIR = { rounds: 14, rate: 25, strictRounds: 30 }; // strictRounds: a plan with a strict BUILD clip (input.clip)
function planAt(input: AssemblyInput, k: number, target?: number, seed?: Tweaks): Plan {
  const tw = cloneTweaks(seed ?? input.tweaks), tries = new Map<string, number>();
  let best: Plan | null = null, bestScore = Infinity;
  for (let r = 0; ; r++) {
    const plan = planOnce(input, k, target, tw);
    // (a set of waits that feed back on each other can push a plan's end out of reach: keep the best plan so far)
    if (!Number.isFinite(plan.total) && best) break;
    plan.repairs = r;
    if (input.repair === false) return plan;
    // (a plan with a strict BUILD clip is scanned at the rate its checks use, so a short fly-by is not missed)
    const rate = input.clip !== undefined ? CLASH.rate : REPAIR.rate, rep = clashScan(plan, rate);
    if (input.clip !== undefined) {
      // the strict BUILD clip: every pair over the limit in BUILD counts as failing (pairs clashScan already has are kept)
      const have = new Map(rep.clashes.map((c) => [`${c.a}|${c.b}`, c]));
      for (const c of buildClip(plan, input.clip, BUILD_CLIP.rate).pairs) {
        const h = have.get(`${c.a}|${c.b}`);
        if (h && h.t0 <= c.t + 1e-9 && h.t1 >= c.t - 1e-9) h.deep = Math.max(h.deep, CLASH.failDur + 0.01); // the same clash: it fails
        else rep.clashes.push({ ...c, deep: Math.max(c.deep, CLASH.failDur + 0.01) });
      }
      // and every pair R2 counts (rulings of 28 Nov: over 0.10 m at 120 Hz anywhere in the run, joints by design
      // excused; measure.ts clearanceReport), so a short fly-by between two modules is repaired too
      for (const c of clearanceReport(plan).pairs) {
        const h = have.get(`${c.a}|${c.b}`) ?? have.get(`${c.b}|${c.a}`);
        if (h && h.t0 <= c.t + 1e-9 && h.t1 >= c.t - 1e-9) h.deep = Math.max(h.deep, CLASH.failDur + 0.01);
        else if (!rep.clashes.some((q) => ((q.a === c.a && q.b === c.b) || (q.a === c.b && q.b === c.a)) && q.t0 <= c.t + 1e-9 && q.t1 >= c.t - 1e-9))
          rep.clashes.push({ a: c.a, b: c.b, depth: c.depth, t: c.t, t0: c.from, t1: c.to, dur: c.samples / 120, deep: CLASH.failDur + 0.01 });
      }
      rep.clashes.sort((x, y) => y.depth - x.depth);
    }
    const score = rep.clashes.reduce((s, c) => s + c.depth * c.dur + (c.deep > CLASH.failDur ? 100 : 0), 0) + 0.02 * plan.total;
    if (score < bestScore - 1e-9) { best = plan; bestScore = score; }
    if (!rep.clashes.length || r >= (input.clip !== undefined ? REPAIR.strictRounds : REPAIR.rounds) || !repair(plan, rep, tw, tries)) break;
  }
  return best!;
}

/** One repair round over a plan's clashes; true when it changed a tweak. */
function repair(plan: Plan, rep: ClashReport, tw: Tweaks, tries: Map<string, number>): boolean {
  type Kind = 'kick' | 'hang' | 'high' | 'hop' | 'ground' | 'jack' | 'settle' | 'cluster' | 'static';
  const act = (k: string, t: number): { kind: Kind; who: string; e: number } => {
    const kk = plan.kicks.find((q) => q.key === k && t >= q.t0 - 1e-9 && t <= q.t1 + 1e-9);
    if (kk) return { kind: 'kick', who: k, e: kk.t1 };
    const ms = plan.moves.filter((m) => m.mode !== 'rise' && m.keys.includes(k) && t >= m.t0 - 1e-9 && t <= m.t1 + 1e-9 && !plan.kicks.some((q) => q.key === m.key && q.t0 === m.t0));
    const own = ms.find((m) => m.key === k) ?? ms[0];
    if (!own) return { kind: plan.pose(k, t).state === 'burst' ? 'hang' : 'static', who: k, e: t };
    const kind: Kind = own.t1 <= plan.beats[1].end + 1e-9 ? 'cluster' : own.mode === 'fly' || own.mode === 'crane' ? 'high' : own.mode === 'hop' ? 'hop'
      : own.mode === 'drive' ? 'ground' : own.mode === 'jack' ? 'jack' : 'settle';
    return { kind, who: own.key, e: own.t1 };
  };
  let changed = false;
  const done = new Set<string>();
  const bump = (rec: Record<string, number>, k: string, step: number, max: number) => { const v = rec[k] ?? 0; if (v + step > max + 1e-9) return false; rec[k] = v + step; return true; };
  const stretchy = (k: string) => plan.travel[k] === 'fly' || plan.travel[k] === 'crane' || plan.travel[k] === 'drive';
  const leaveEarly = (k: string) => (plan.travel[k] === 'drive' ? ((tw.early[k] ?? 0) > 0 ? false : bump(tw.early, k, 1, 1)) : bump(tw.early, k, 0.5, 3));
  const wait = (X: string, Y: string, ev: Wait['ev']) => {
    if (X === Y) return false;
    // a standing build: never wait on a module that is built after this one (its own slot follows X's: a loop)
    if (plan.lie === 'stand' && plan.travel[Y] !== 'core' && plan.order.indexOf(Y) > plan.order.indexOf(X) && plan.order.indexOf(X) >= 0) return false;
    const list = (tw.after[X] ??= []), had = list.find((w) => w.y === Y && w.ev === ev);
    if (had) { if (had.gap >= 1.2) return false; had.gap += 0.3; return true; }
    list.push({ y: Y, ev, gap: 0.15 }); return true;
  };
  // a standing build: a fly module caught in the first quarter of its trip out of the cloud is treated as still hanging
  // (its spot moves away from where the other block went)
  const fromCloud = (x: { kind: Kind; who: string; e: number }, t: number) => {
    if (plan.lie !== 'stand' || x.kind !== 'high' || plan.travel[x.who] !== 'fly') return x;
    const mv = plan.moves.find((m) => m.key === x.who && m.mode === 'fly' && t >= m.t0 - 1e-9 && t <= m.t1 + 1e-9 && !plan.kicks.some((q) => q.key === m.key && q.t0 === m.t0));
    return mv && t <= mv.t0 + 0.25 * (mv.t1 - mv.t0) ? { ...x, kind: 'hang' as Kind } : x;
  };
  for (const c of rep.clashes) {
    const A = fromCloud(act(c.a, c.t), c.t), B = fromCloud(act(c.b, c.t), c.t), fail = c.deep > CLASH.failDur;
    // a kicked or hanging piece moves to another cloud spot (when both, the one kicked later)
    const loose = [A, B].filter((x) => x.kind === 'kick' || x.kind === 'hang');
    if (loose.length) {
      const X = loose.length === 2 ? ((plan.leaveAt[A.who] ?? 0) >= (plan.leaveAt[B.who] ?? 0) ? A : B) : loose[0], Y = X === A ? B : A;
      if (done.has(X.who)) continue;
      done.add(X.who); changed = true;
      // a moving block went through its hang spot: keep the spot clear of where that block went (over the clash, +-0.5 s)
      if (X.kind === 'hang' && Y.kind !== 'static' && Y.kind !== 'hang' && Y.kind !== 'kick') {
        const bs: Box[] = [];
        for (let i = 0; i <= 8; i++) { const t = c.t0 - 0.5 + ((c.t1 - c.t0 + 1) * i) / 8; bs.push(boxOf(plan.piece[Y.who], plan.pose(Y.who, t))); }
        (tw.avoid[X.who] ??= []).push(unionBox(bs));
      } else if ((tw.spot[X.who] ?? 0) < 60) tw.spot[X.who] = (tw.spot[X.who] ?? 0) + 1;
      continue;
    }
    const movers = [A, B].filter((x) => x.kind !== 'static' && x.kind !== 'cluster');
    if (!movers.length) continue;
    const X = movers.length === 1 ? movers[0] : A.e >= B.e ? A : B, Y = X === A ? B : A;
    if (done.has(X.who) || done.has(Y.who)) continue;
    const id = `${X.who}|${Y.who}`, n = (tries.get(id) ?? 0) + 1;
    tries.set(id, n);
    const Ystate = plan.pose(Y.who, c.t).state, Yparked = Y.kind === 'static' && Ystate !== 'locked' && (plan.leaveAt[Y.who] ?? Infinity) > c.t;
    // a parked block in a moving block's way leaves before it (when its move can stretch)
    if (Yparked && stretchy(Y.who) && leaveEarly(Y.who)) { done.add(Y.who); changed = true; continue; }
    // the mover's own path: higher, another route
    let fix = false;
    if (n <= 6) {
      if (X.kind === 'hop' || (X.kind === 'jack' && plan.travel[X.who] === 'hop')) fix = bump(tw.side, X.who, 1, 3) || (n <= 4 && bump(tw.hop, X.who, 1.5, 6));
      else if (X.kind === 'high') {
        // another clear side to come down on; then hold the descent until the other block has arrived; then higher
        // (a standing build, two blocks in the air: higher first, so one passes over the other)
        if (plan.lie === 'stand' && (Y.kind === 'high' || Y.kind === 'hop')) fix = bump(tw.high, X.who, 1.5, 6);
        if (!fix) fix = bump(tw.side, X.who, 1, 3);
        if (!fix && Y.kind !== 'static' && plan.lockAt[Y.who] < plan.lockAt[X.who] && !(tw.after[X.who] ?? []).some((w) => w.y === Y.who && w.ev === 'land')) {
          (tw.after[X.who] ??= []).push({ y: Y.who, ev: 'land', gap: 0.1 }); fix = true;
        }
        if (!fix) fix = bump(tw.high, X.who, 1.5, 6);
      }
      else if (X.kind === 'settle') fix = bump(tw.lift, X.who, 1, 4);
      else if (X.kind === 'ground') fix = bump(tw.route, X.who, 1, 2);
    }
    // two moving: the later one goes earlier (stretched), or else waits until the other has arrived; a parked blocker:
    // wait until it has left. Waits only for clashes that fail the check.
    if (!fix && Y.kind !== 'static' && n <= 6 && stretchy(X.who)) fix = leaveEarly(X.who);
    // the other one, when it flies or is craned: come down on another side
    if (!fix && Y.kind === 'high' && n <= 9 && !done.has(Y.who) && bump(tw.side, Y.who, 1, 3)) { done.add(Y.who); changed = true; continue; }
    if (!fix && fail) fix = Y.kind !== 'static' ? (X.kind === 'hop' || X.kind === 'high' || X.kind === 'ground') && wait(X.who, Y.who, 'arrive') : Yparked ? wait(X.who, Y.who, 'leave') : false;
    if (fix) { done.add(X.who); changed = true; }
  }
  return changed;
}

/** k = 0: pace 'spec' (TIME, no caps); k > 0: every move held to the REAL caps times k (pace 'real' is k = 1). */
function planOnce(input: AssemblyInput, k: number, target: number | undefined, tw: Tweaks): Plan {
  const lie = input.lie ?? 'prone', tilt = lie === 'prone' ? 90 : 0, stand = lie === 'stand';
  const vc = k <= 0 ? input.vcap : undefined; // pace 'spec' with one speed cap (AssemblyInput.vcap): timed like 'real'
  const pace: Pace = k <= 0 ? 'spec' : target !== undefined ? 'game' : 'real', real = k > 0 || !!vc;
  const CAP: Caps = vc ? { fly: vc.v, drive: vc.v, jack: vc.v, crane: vc.v, hop: null, dock: vc.v, rise: vc.v, g: vc.g } : capsAt(real ? k : 1); // the caps this plan keeps to (used only when real)
  const moves: Move[] = [];
  /** A move along f(v), v = 0..1 (f(1) = its exact end pose). Pace 'spec': specDur and f as written. Pace 'real': at
   *  least PEAK x path length / cap and re-timed to the trapezoid; track = the points that must stay under the cap. */
  const timed = (f: (v: number) => Pose, specDur: number, cap: number, track?: (p: Pose) => Vec3[]): Timed => {
    if (!real) return { dur: specDur, f, u: (v) => v };
    const pc = pacer((v) => { const p = f(v); return { p: track ? track(p) : [p.pos], m: p.m }; });
    return { dur: Math.max(specDur, (PEAK * pc.L) / cap), f: (u) => f(pc.v(u)), u: pc.u };
  };
  const PI = new Map(input.pieces.map((p) => [p.key, p]));
  const keys = input.pieces.map((p) => p.key);
  const piece = (k: string) => PI.get(k)!.piece;
  const travel: Record<string, Travel> = {}, unitOf: Record<string, string> = {};
  for (const p of input.pieces) { travel[p.key] = p.piece.travel; unitOf[p.key] = p.unit; }
  const endOf: Record<string, Pose> = Object.fromEntries(input.pieces.map((p) => [p.key, p.end]));

  // ---------- lying form and the RISE turn (about the X axis through the feet, then lifted) ----------
  const standCorners = input.pieces.flatMap((p) => obbsOf(p.piece, p.end).flatMap(obbCorners));
  const lowAt = (deg: number) => {
    const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG);
    let mn = Infinity; for (const q of standCorners) mn = Math.min(mn, c * q[1] - s * q[2]); return mn;
  };
  const standLow = lowAt(0);
  // lowest corner on y = 0 at every angle; in the last degree it eases to the standing combo's own lowest corner,
  // so the last frame is exactly the standing combo
  const liftAt = (deg: number) => -lowAt(deg) + (deg < 1 ? standLow * (1 - deg) : 0);
  const turn = (deg: number, lift: number, e: Pose): Pose => {
    const R = rotX(deg), p = apply3(R, e.pos), o: Pose = { pos: [p[0], p[1] + lift, p[2]], m: mul3(R, e.m) };
    if (e.knee) o.knee = e.knee;
    return o;
  };
  const lift0 = liftAt(tilt);
  const lying: Record<string, Pose> = Object.fromEntries(keys.map((k) => [k, turn(tilt, lift0, endOf[k])]));
  const lyBox: Record<string, Box> = Object.fromEntries(keys.map((k) => [k, boxOf(piece(k), lying[k])]));
  const localOf: Record<string, Pose> = Object.fromEntries(input.pieces.map((p) => [p.key, p.local]));
  const clashAt = clashModel(piece, lying, localOf, unitOf);

  // ---------- units, riders and chassis ----------
  const uMap = new Map<string, UnitW>();
  for (const p of input.pieces) {
    let u = uMap.get(p.unit);
    if (!u) {
      u = { id: p.unit, keys: [], core: '', rel: 'beside', riders: [], chassis: [], local: {}, relCore: {}, start: { pos: [0, 0, 0], yaw: 0 }, stage: { pos: [0, 0, 0], yaw: 0 }, driveT: [0, 0], lockT: 0, path: () => ({ pos: [0, 0, 0], yaw: 0 }), ease: smooth, dur: TIME.drive };
      uMap.set(p.unit, u);
    }
    u.keys.push(p.key); u.local[p.key] = p.local;
    if (p.piece.travel === 'core') u.core = p.key;
  }
  const units = [...uMap.values()];
  for (const u of units) if (!u.core) throw new Error(`assemble: unit ${u.id} has no core`);
  const spineU = units.reduce((a, b) => (piece(b.core).mass_t > piece(a.core).mass_t ? b : a));
  const spine = spineU.core;
  const coreMass = (u: UnitW) => piece(u.core).mass_t;
  for (const u of units) {
    const flyer = !u.keys.some((k) => travel[k] === 'drive');
    const lb = (k: string) => boxOf(piece(k), u.local[k]);
    const drives = u.keys.filter((k) => travel[k] === 'drive');
    for (const k of u.keys) {
      u.relCore[k] = compose(invert(u.local[u.core]), u.local[k]);
      if (k === u.core) continue;
      if (travel[k] === 'drive') { u.chassis.push(k); continue; }
      const gc = gapBox(lb(k), lb(u.core));
      const gd = drives.length ? Math.min(...drives.map((d) => gapBox(lb(k), lb(d)))) : Infinity;
      (flyer || gc <= gd + 1e-6 ? u.riders : u.chassis).push(k);
    }
    u.rel = u === spineU ? 'spine' : flyer ? 'flyer' : 'beside';
  }
  const spineBox = lyBox[spine];
  const xzOver = (a: Box, b: Box) => Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]) > 0.3 && Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]) > 0.3;
  for (const u of units) if (u.rel === 'beside') {
    const cb = lyBox[u.core];
    if (xzOver(cb, spineBox) && cb.max[1] <= spineBox.min[1] + 0.15) u.rel = 'under';
    else if (xzOver(cb, spineBox) && cb.min[1] >= spineBox.max[1] - 0.15) u.rel = 'over';
    else if (stand) {
      // off one end of the spine on its axis: across the axis inside the spine's width, along it beyond the spine's end
      const ax = apply3(lying[spine].m, [0, 0, 1]), a: Vec3 = len([ax[0], 0, ax[2]]) > 0.3 ? norm([ax[0], 0, ax[2]]) : [0, 0, 1], n: Vec3 = [-a[2], 0, a[0]];
      const span = (b: Box, d: Vec3) => { const v = [0, 1, 2, 3].map((i) => (i & 1 ? b.max[0] : b.min[0]) * d[0] + (i & 2 ? b.max[2] : b.min[2]) * d[2]); return [Math.min(...v), Math.max(...v)]; };
      const [ca0, ca1] = span(cb, a), [sa0, sa1] = span(spineBox, a), [cn0, cn1] = span(cb, n), [sn0, sn1] = span(spineBox, n);
      if (Math.min(cn1, sn1) - Math.max(cn0, sn0) > 0.3 && (ca0 >= sa1 - 0.15 || ca1 <= sa0 + 0.15)) u.rel = 'ahead';
    }
  }
  /** Cores that park on the spine's axis and slide in along it ('under', and 'ahead' in a standing build). */
  const axial = (u: UnitW) => u.rel === 'under' || u.rel === 'ahead';

  // ---------- build order ----------
  const stages = input.stages ?? [];
  const stageOf = (k: string) => PI.get(k)!.stage ?? '';
  const stageIx = (k: string) => { const i = stages.indexOf(stageOf(k)); return i < 0 ? stages.length : i; };
  const height = (k: string) => endOf[k].pos[1];
  const modules = keys.filter((k) => travel[k] !== 'core');
  const before = new Map<string, Set<string>>(modules.map((k) => [k, new Set<string>()]));
  if (input.crane && before.has(input.crane)) for (const k of modules) if (travel[k] === 'crane') before.get(input.crane)!.add(k);
  const column = (k: string): Box => { const b = lyBox[k]; return { min: [b.min[0], 0, b.min[2]], max: [b.max[0], b.min[1], b.max[2]] }; };
  for (const d of modules) if (travel[d] === 'drive') for (const c of modules)
    if (travel[c] === 'crane' && stageIx(c) === stageIx(d) && hit(lyBox[c], column(d), -0.1)) before.get(c)!.add(d);
  // a light (fly) module mounts after a heavier module it touches in the same or an earlier stage
  for (const f of modules) if (travel[f] === 'fly') for (const h of modules)
    if (travel[h] !== 'fly' && stageIx(h) <= stageIx(f) && gapBox(lyBox[f], lyBox[h]) < 0.2) before.get(f)!.add(h);
  // a standing build: a limb (a drive piece with a root or middle hinge) whose socket pitches it down or bends its knee
  // docks root first, as its hinge would move it: it rises level (straight, pitch 0, its own heading) until its root end
  // (its -Z end) is at the root collar, then swings down about that end on its hinge and bends its middle joint
  const attach: Record<string, { A: Pose; R: Vec3; half: number }> = {};
  if (stand) for (const d of keys) {
    const p = piece(d), L = lying[d], z = apply3(L.m, [0, 0, 1]);
    if (travel[d] !== 'drive' || (p.hinge !== 'root' && p.hinge !== 'mid') || (Math.abs(z[1]) < 0.05 && !L.knee) || len([z[0], 0, z[2]]) < 0.3) continue;
    const half = p.size[2] / 2, R = add(L.pos, apply3(L.m, [0, 0, -half])), m = rotY(Math.atan2(z[0], z[2]) / DEG);
    attach[d] = { A: { pos: add(R, apply3(m, [0, 0, half])), m }, R, half };
  }
  // ... and a module whose socket is in the column under a limb's level attach pose (a foot under a leg) mounts after it,
  // waiting beside its socket clear of that column and sliding in under the limb (underLimb: the columns it keeps out of)
  const underLimb: Record<string, Box[]> = {}, limbAbove: Record<string, string[]> = {};
  const jackAfter: Record<string, Wait[]> = {}; // filled once the parking is known (below)
  for (const d in attach) {
    const ab = boxOf(piece(d), attach[d].A), col: Box = { min: [ab.min[0], 0, ab.min[2]], max: [ab.max[0], ab.min[1], ab.max[2]] };
    // what the limb sweeps: the column under its attach pose and its hinge swing down (with the knee bending)
    const L = lying[d], { A, R, half } = attach[d], swing: Box[] = [{ min: col.min, max: ab.max }];
    for (let i = 1; i <= 8; i++) { const m = slerpM(A.m, L.m, i / 8), o: Pose = { pos: add(R, apply3(m, [0, 0, half])), m }; if (L.knee) o.knee = L.knee * (i / 8); swing.push(boxOf(piece(d), o)); }
    for (const f of modules) if (f !== d && stageIx(f) >= stageIx(d) && hit(lyBox[f], col, -0.1)) { before.get(f)!.add(d); (underLimb[f] ??= []).push(...swing); (limbAbove[f] ??= []).push(d); }
  }
  const order: string[] = [];
  const left = new Set(modules);
  const rank = (a: string, b: string) => stageIx(a) - stageIx(b) || height(a) - height(b) || (a < b ? -1 : 1);
  while (left.size) {
    const ready = [...left].filter((k) => [...before.get(k)!].every((d) => !left.has(d)));
    const last = order[order.length - 1];
    const twin = last && ready.find((k) => piece(k).id === piece(last).id && Math.abs(height(k) - height(last)) < 0.01);
    const pick = twin || (ready.length ? ready : [...left]).sort(rank)[0];
    order.push(pick); left.delete(pick);
  }
  const oIx: Record<string, number> = Object.fromEntries(order.map((k, i) => [k, i]));
  const stepOf: Record<string, number> = {};
  let nStep = -1;
  order.forEach((k, i) => {
    const p = i ? order[i - 1] : '';
    if (!(p && piece(p).id === piece(k).id && stageIx(p) === stageIx(k) && Math.abs(height(p) - height(k)) < 0.01)) nStep++;
    stepOf[k] = nStep;
  });

  // ---------- how each drive piece leaves the ground: from below (clear column) or from beside ----------
  const approach: Record<string, Approach> = {};
  const coreBoxes = units.map((u) => lyBox[u.core]);
  for (const d of order) if (travel[d] === 'drive') {
    if (attach[d]) {
      const A = attach[d].A, ab = boxOf(piece(d), A);
      approach[d] = { kind: 'column', xz: [A.pos[0], A.pos[2]], sweep: unionBox([{ min: [ab.min[0], 0, ab.min[2]], max: ab.max }, lyBox[d]]) };
      continue;
    }
    const presentKeys = [...units.map((u) => u.core), ...order.slice(0, oIx[d])], present = presentKeys.map((k) => lyBox[k]);
    const L = lying[d], b = lyBox[d], col = column(d);
    if (!underLimb[d] && !present.some((q) => hit(q, col, -0.1))) { approach[d] = { kind: 'column', xz: [L.pos[0], L.pos[2]], sweep: { min: col.min, max: b.max } }; continue; }
    const keepOut = underLimb[d] ?? []; // a foot under a limb waits outside the limb's rise column
    const side = Math.abs(L.pos[0]) < 0.5 ? -1 : Math.sign(L.pos[0]);
    const hh = (b.max[1] - b.min[1]) / 2;
    // rising beside: clear of everything present; sliding in: the least clash with a neighbour (the clash measure: no
    // deeper than their contact in the combo explains), the nearest offset that is within CLASH.ignore of that
    let best: { off: number; c: number; a: Approach } | null = null;
    for (let off = 0.5; off <= 24; off += 0.5) {
      const base: Vec3 = [L.pos[0] + side * off, hh, L.pos[2]];
      const boxes: Box[] = [];
      let ok = true, worst = -Infinity;
      for (let i = 0; i <= 16 && ok; i++) {
        const dp = sub(dockPath(base, L.pos, i / 16), L.pos), q = moveBox(b, dp);
        boxes.push(q);
        if (i === 16) break;
        if (i <= 8) { if (present.some((x) => hit(x, q, 0.3)) || keepOut.some((x) => hit(x, q, 0.3))) ok = false; continue; }
        const P: Pose = { pos: add(L.pos, dp), m: L.m };
        for (const j of presentKeys) if (hit(lyBox[j], q, 0)) worst = Math.max(worst, clashAt(d, P, j, lying[j]));
      }
      const a: Approach = { kind: 'side', xz: [base[0], base[2]], sweep: unionBox(boxes) };
      if (ok && (!best || worst < best.c - 0.05)) best = { off, c: worst, a };
      if (ok && worst <= 0.1) break;
      if (off >= 24 && !best) best = { off, c: worst, a };
    }
    approach[d] = best!.a;
  }

  // ---------- parking ----------
  const sc = lying[spine].pos;
  const axis: Vec3 = (() => { const z = apply3(lying[spine].m, [0, 0, 1]), h: Vec3 = [z[0], 0, z[2]]; return len(h) > 0.3 ? norm(h) : [0, 0, 1]; })();
  {
    const yaw = headingOf(lying[spine].m) - headingOf(spineU.local[spine].m);
    const p = sub(lying[spine].pos, apply3(rotY(yaw), spineU.local[spine].pos));
    spineU.stage = { pos: [p[0], 0, p[2]], yaw };
  }
  const stagePose = (u: UnitW) => yawPose(u.stage.pos, u.stage.yaw);
  const parked: Parked[] = [];
  const park = (u: UnitW, k: string, ps: Pose) => parked.push({ key: k, unit: u.id, pose: ps, box: boxOf(piece(k), ps) });
  const spineLocked = (k: string): Pose => (k === spine ? lying[spine] : spineU.riders.includes(k) ? compose(lying[spine], spineU.relCore[k]) : compose(stagePose(spineU), spineU.local[k]));
  for (const k of spineU.keys) park(spineU, k, spineLocked(k));
  // sockets (and rise paths) that fill while a parked piece might still be there; cores fill before any module
  const uses: { key: string; box: Box; at: number }[] = [];
  for (const u of units) if (u !== spineU) uses.push({ key: u.core, box: lyBox[u.core], at: -1 });
  for (const k of order) { uses.push({ key: k, box: lyBox[k], at: oIx[k] }); if (approach[k]) uses.push({ key: k, box: approach[k].sweep, at: oIx[k] }); }
  const leaveIx = (u: UnitW, k: string) => (u.chassis.includes(k) && travel[k] !== 'fly' ? oIx[k] : -0.5);
  // a standing build: the spine's vehicle before its core rises (the riders still on it at vehicle height) also has to
  // stay clear, so a unit parked at the spine's end does not have to wait for the rise
  const preRise: Box[] = stand ? spineU.keys.filter((k) => k === spine || spineU.riders.includes(k)).map((k) => boxOf(piece(k), compose(stagePose(spineU), spineU.local[k]))) : [];
  const fits = (u: UnitW, boxes: Record<string, Box>, spineMargin = 0.3) => {
    for (const k of u.keys) {
      const b = boxes[k];
      for (const q of parked) if (q.unit !== u.id && hit(q.box, b, q.unit === spineU.id ? spineMargin : 0.5)) return false;
      for (const q of preRise) if (hit(q, b, spineMargin)) return false;
      const li = leaveIx(u, k);
      for (const s of uses) if (s.at < li && s.key !== k && s.key !== u.core && hit(s.box, b, 0.25)) return false;
    }
    return true;
  };
  const localBoxes = (u: UnitW, yaw: number) => { const R = yawPose([0, 0, 0], yaw); return Object.fromEntries(u.keys.map((k) => [k, boxOf(piece(k), compose(R, u.local[k]))])) as Record<string, Box>; };
  const placed = (lb: Record<string, Box>, o: Vec3) => { const out: Record<string, Box> = {}; for (const k in lb) out[k] = moveBox(lb[k], o); return out; };
  const goalOf = (k: string): [number, number] => (approach[k] ? approach[k].xz : [lying[k].pos[0], lying[k].pos[2]]);
  const weight = (k: string) => (travel[k] === 'core' || travel[k] === 'drive' ? 1 : 0.35);

  function stageGround(u: UnitW, clear?: (boxes: Record<string, Box>) => boolean): StartFrame {
    const gs = u.keys.map(goalOf);
    const gx = Math.round(gs.reduce((s, g) => s + g[0], 0) / gs.length), gz = Math.round(gs.reduce((s, g) => s + g[1], 0) / gs.length);
    const lbs: Record<number, Record<string, Box>> = Object.fromEntries(YAWS.map((y) => [y, localBoxes(u, y)]));
    const costAt = (x: number, z: number, yaw: number) => {
      const R = rotY(yaw); let cost = 0;
      for (const k of u.keys) { const r = apply3(R, u.local[k].pos), g = goalOf(k); cost += weight(k) * Math.hypot(x + r[0] - g[0], z + r[2] - g[1]); }
      const rc = apply3(R, u.local[u.core].pos), to = norm([sc[0] - x - rc[0], 0, sc[2] - z - rc[2]]);
      return cost + 2.5 * (1 - dot(apply3(R, [0, 0, 1]), to));
    };
    const cands: { x: number; z: number; yaw: number; cost: number }[] = [];
    for (const yaw of YAWS) for (let x = gx - 26; x <= gx + 26; x++) for (let z = gz - 26; z <= gz + 26; z++) cands.push({ x, z, yaw, cost: costAt(x, z, yaw) });
    cands.sort((a, b) => a.cost - b.cost);
    // a standing build: the unit drives in straight along its parking heading, so that lane (back to the start ring)
    // must not run through the spine's vehicle or anything already parked (else it would drive through the hull)
    const laneOk = (c: { x: number; z: number; yaw: number }) => {
      if (!stand) return true;
      const f: Vec3 = [Math.sin(c.yaw * DEG), 0, Math.cos(c.yaw * DEG)], obs = [...preRise, ...parked.filter((q) => q.unit !== u.id).map((q) => q.box)];
      for (let d = 1.5; d <= 60; d += 1.5) { const bx = Object.values(placed(lbs[c.yaw], [c.x - f[0] * d, 0, c.z - f[2] * d])); if (bx.some((b) => obs.some((o) => hit(o, b, 0.3)))) return false; }
      return true;
    };
    const ok = (c: { x: number; z: number; yaw: number }) => { const bx = placed(lbs[c.yaw], [c.x, 0, c.z]); return fits(u, bx) && (!clear || clear(bx)) && laneOk(c); };
    const found = cands.find(ok);
    if (!found) throw new Error(`assemble: no parking spot for ${u.id}`);
    let best = found;
    const x0 = found.x, z0 = found.z;
    for (let dx = -0.75; dx <= 0.75; dx += 0.25) for (let dz = -0.75; dz <= 0.75; dz += 0.25) {
      const c = { x: x0 + dx, z: z0 + dz, yaw: found.yaw, cost: costAt(x0 + dx, z0 + dz, found.yaw) };
      if (c.cost < best.cost - 1e-9 && ok(c)) best = c;
    }
    return { pos: [best.x, 0, best.z], yaw: best.yaw };
  }
  function stageUnder(u: UnitW): StartFrame {
    const lc = lying[u.core].pos, sg = dot(sub(lc, sc), axis) >= 0 ? 1 : -1;
    const yaw = Math.atan2(-sg * axis[0], -sg * axis[2]) / DEG, rc = apply3(rotY(yaw), u.local[u.core].pos), lb = localBoxes(u, yaw);
    for (let s = 0; s <= 60; s += 0.25) {
      const cp = add(lc, scale(axis, sg * s)), o: Vec3 = [cp[0] - rc[0], 0, cp[2] - rc[2]];
      if (fits(u, placed(lb, o))) return { pos: o, yaw };
    }
    throw new Error(`assemble: no spot on the spine axis for ${u.id}`);
  }
  function stageFlyer(u: UnitW): StartFrame {
    const top = spineBox.max[1];
    const cands: { o: Vec3; yaw: number; cost: number }[] = [];
    const lbs: Record<number, Record<string, Box>> = {};
    for (const yaw of YAWS) {
      const lb = (lbs[yaw] = localBoxes(u, yaw));
      let low = u.keys[0]; for (const k of u.keys) if (lb[k].min[1] < lb[low].min[1]) low = k;
      const y0 = top - lb[low].min[1], rc = apply3(rotY(yaw), u.local[u.core].pos), lc = lb[low];
      for (let x = spineBox.min[0] - 8; x <= spineBox.max[0] + 8; x += 0.25) for (let z = spineBox.min[2] - 10; z <= spineBox.max[2] + 10; z += 0.25) {
        const cx = x + (lc.min[0] + lc.max[0]) / 2, cz = z + (lc.min[2] + lc.max[2]) / 2;
        if (cx < spineBox.min[0] + 0.3 || cx > spineBox.max[0] - 0.3 || cz < spineBox.min[2] + 0.3 || cz > spineBox.max[2] - 0.3) continue;
        cands.push({ o: [x, y0, z], yaw, cost: len(sub(add([x, y0, z], rc), lying[u.core].pos)) });
      }
    }
    cands.sort((a, b) => a.cost - b.cost);
    const ok = (c: { o: Vec3; yaw: number }) => {
      const bx = placed(lbs[c.yaw], c.o);
      return u.keys.every((k) => {
        const col: Box = { min: bx[k].min, max: [bx[k].max[0], 1e3, bx[k].max[2]] };
        return parked.every((q) => q.key === spine || (!hit(q.box, bx[k], q.unit === spineU.id ? 0.05 : 0.3) && (q.unit === spineU.id || !hit(q.box, col, 0.3))));
      });
    };
    const best = cands.find(ok);
    // no clear spot on the spine's top (a standing four-legged build carries other cores and their riders there): it
    // lands on the ground beside the build like a parked vehicle, and its core flies up to its socket in BUILD
    if (!best) {
      // clear of the whole lying build and everything parked, seen from above (nothing passes over or under it)
      const cols = [...keys.map((k) => lyBox[k]), ...parked.map((q) => q.box)].map((b) => ({ min: [b.min[0], -1e3, b.min[2]] as Vec3, max: [b.max[0], 1e3, b.max[2]] as Vec3 }));
      return stageGround(u, (bx) => Object.values(bx).every((b) => cols.every((c) => !hit(c, b, 1))));
    }
    return { pos: best.o, yaw: best.yaw };
  }
  /** A core lifted onto the spine: upright (its own roll and pitch), at its socket or shifted along the spine axis. */
  function dockOver(u: UnitW): Pose {
    const L = lying[u.core];
    const m = mul3(rotY(headingOf(L.m) - headingOf(u.local[u.core].m)), u.local[u.core].m);
    for (const s of OFFS) {
      const p: Pose = { pos: add(L.pos, scale(axis, s)), m };
      const clear = u.keys.filter((k) => k === u.core || u.riders.includes(k)).every((k) => {
        const ps = k === u.core ? p : compose(p, u.relCore[k]);
        return parked.every((q) => q.unit === u.id || q.key === spine || pieceDepth(piece(q.key), q.pose, piece(k), ps) <= 0.2);
      });
      if (clear) return p;
    }
    return { pos: L.pos, m };
  }
  // staging order: flyer last, else heaviest core first; in a standing build two cores that slide in along the axis
  // from the same end park in order of their sockets, the one whose socket is furthest out first (it parks nearest)
  const alongAxis = (u: UnitW) => dot(sub(lying[u.core].pos, sc), axis);
  const sameEnd = (a: UnitW, b: UnitW) => stand && axial(a) && axial(b) && Math.sign(alongAxis(a)) === Math.sign(alongAxis(b));
  const others = units.filter((u) => u !== spineU).sort((a, b) => Number(a.rel === 'flyer') - Number(b.rel === 'flyer') || coreMass(b) - coreMass(a) || (a.id < b.id ? -1 : 1));
  if (stand) {
    // reorder the axial units among their own places in the list (same end: socket furthest out first)
    const idx = others.map((u, i) => (axial(u) ? i : -1)).filter((i) => i >= 0), ax = idx.map((i) => others[i]);
    ax.sort((a, b) => (sameEnd(a, b) ? Math.abs(alongAxis(b)) - Math.abs(alongAxis(a)) : 0) || coreMass(b) - coreMass(a) || (a.id < b.id ? -1 : 1));
    idx.forEach((i, j) => { others[i] = ax[j]; });
  }
  // a standing build: units that park beside it keep out of the spine's approach lane (it drives in straight along its
  // heading), so they can drive in at the same time instead of waiting for it to pass
  let laneClear: ((bx: Record<string, Box>) => boolean) | undefined;
  if (stand) {
    const yw = spineU.stage.yaw * DEG, f: Vec3 = [Math.sin(yw), 0, Math.cos(yw)], lb = localBoxes(spineU, spineU.stage.yaw);
    const lane = unionBox([0, 80].map((d) => unionBox(Object.values(placed(lb, sub(spineU.stage.pos, scale(f, d)))))));
    laneClear = (bx) => Object.values(bx).every((b) => !hit(b, lane, 1));
  }
  for (const u of others) {
    u.stage = u.rel === 'flyer' ? stageFlyer(u) : axial(u) ? stageUnder(u) : stageGround(u, laneClear);
    for (const k of u.keys) park(u, k, compose(stagePose(u), u.local[k]));
    if (u.rel === 'over') {
      u.dock = dockOver(u);
      park(u, u.core, u.dock);
      for (const k of u.riders) park(u, k, compose(u.dock, u.relCore[k]));
      // and the way up: lifted straight up beside the spine, then across (see the dock move below)
      const S = compose(stagePose(u), u.local[u.core]), up: Pose = { pos: [S.pos[0], u.dock.pos[1] + DOCK_LIFT, S.pos[2]], m: S.m };
      for (const f of [0.5, 1]) { const p: Pose = { pos: lerp3(up.pos, [u.dock.pos[0], up.pos[1], u.dock.pos[2]], f), m: f < 1 ? S.m : u.dock.m }; park(u, u.core, p); for (const k of u.riders) park(u, k, compose(p, u.relCore[k])); }
    }
    if (u.rel === 'flyer') u.land = compose(stagePose(u), u.local[u.core]);
  }
  // a standing build: a root-first limb rises only once what is parked in its way (the spine's riders on the hull,
  // other units' parked blocks) has left: its jack waits for them (jackAfter)
  if (stand) for (const d in attach) {
    const L = lying[d], A = attach[d].A, sw: Box[] = [];
    const ab = boxOf(piece(d), A); sw.push({ min: [ab.min[0], 0, ab.min[2]], max: ab.max });
    for (let i = 1; i <= 8; i++) { const m = slerpM(A.m, L.m, i / 8); sw.push(boxOf(piece(d), { pos: add(attach[d].R, apply3(m, [0, 0, attach[d].half])), m })); }
    // (an 'over' unit's riders went up onto the spine with its core in CLUSTER: their vehicle spots are empty)
    for (const q of parked) if (q.key !== d && travel[q.key] !== 'core' && !others.some((u) => u.rel === 'over' && u.riders.includes(q.key)) && sw.some((b) => hit(b, q.box, -0.1)) && !(jackAfter[d] ?? []).some((w) => w.y === q.key)) (jackAfter[d] ??= []).push({ y: q.key, ev: 'leave', gap: 0.3 });
  }
  // ... and a foot slides in under its limb only once the limb has arrived (swung down and bent)
  for (const f in limbAbove) for (const d of limbAbove[f]) (jackAfter[f] ??= []).push({ y: d, ev: 'arrive', gap: 0.05 });
  // a standing build: a module whose socket lies in the slide path of a core that slides in along the spine's axis
  // ('under', 'ahead') arrives after that core has settled (arriveAfter: only its arrival waits, it may set off or be
  // hoisted before); those cores settle nearest-first (autoAfter: one slides in over or under the other's socket, not
  // through the other core while it still waits on the axis)
  const autoAfter: Record<string, Wait[]> = {}, arriveAfter: Record<string, Wait[]> = {};
  if (stand) {
    const ax = others.filter(axial).map((u) => {
      const L = lying[u.core], S = compose(stagePose(u), u.local[u.core]), lb = lyBox[u.core];
      return { u, d: Math.hypot(S.pos[0] - L.pos[0], S.pos[2] - L.pos[2]), sweep: unionBox([lb, moveBox(lb, [S.pos[0] - L.pos[0], 0, S.pos[2] - L.pos[2]])]) };
    }).sort((a, b) => a.d - b.d);
    for (const { u, sweep } of ax) for (const k of modules) if (hit(lyBox[k], sweep, -0.1)) (arriveAfter[k] ??= []).push({ y: u.core, ev: 'arrive', gap: 0.1 });
    for (let i = 1; i < ax.length; i++) (autoAfter[ax[i].u.core] ??= []).push({ y: ax[i - 1].u.core, ev: 'arrive', gap: 0.1 });
  }

  // ---------- start ring and drive paths ----------
  const allLy = unionBox(keys.map((k) => lyBox[k]));
  const ringC: Vec3 = [(allLy.min[0] + allLy.max[0]) / 2, 0, (allLy.min[2] + allLy.max[2]) / 2];
  const ringR = Math.hypot(allLy.max[0] - allLy.min[0], allLy.max[2] - allLy.min[2]) / 2 + 11;
  const fwdOf = (yaw: number): Vec3 => [Math.sin(yaw * DEG), 0, Math.cos(yaw * DEG)];
  const backToRing = (o: Vec3, f: Vec3) => { const d = sub(o, ringC); d[1] = 0; const b = dot(f, d); return Math.max(4, b + Math.sqrt(Math.max(0, b * b - dot(d, d) + ringR * ringR))); };
  const ground = units.filter((u) => u.rel !== 'flyer');
  const unitAt = (u: UnitW, pos: Vec3, yaw: number) => u.keys.map((k) => ({ k, ps: compose(yawPose(pos, yaw), u.local[k]) }));
  const unitBoxes = (u: UnitW, pos: Vec3, yaw: number) => unitAt(u, pos, yaw).map((q) => boxOf(piece(q.k), q.ps));
  const anyHit = (a: Box[], b: Box[], m: number) => a.some((x) => b.some((y) => hit(x, y, m)));
  const bez = (p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, s: number): Vec3 => {
    const a = (1 - s) ** 3, b = 3 * (1 - s) ** 2 * s, c = 3 * (1 - s) * s * s, d = s ** 3;
    return [0, 1, 2].map((i) => a * p0[i] + b * p1[i] + c * p2[i] + d * p3[i]) as Vec3;
  };
  const groundPath = (u: UnitW) => {
    const p0 = u.start.pos, p3 = u.stage.pos, k = 0.4 * dist2(p0, p3);
    const p1 = add(p0, scale(fwdOf(u.start.yaw), k)), p2 = sub(p3, scale(fwdOf(u.stage.yaw), k));
    // heading = the curve's own tangent, so it meets the start and parking headings exactly (no snap at either end)
    const tan = (s: number): Vec3 => [0, 1, 2].map((i) => 3 * (1 - s) ** 2 * (p1[i] - p0[i]) + 6 * (1 - s) * s * (p2[i] - p1[i]) + 3 * s * s * (p3[i] - p2[i])) as Vec3;
    return (s: number) => {
      if (s <= 0) return { pos: p0, yaw: u.start.yaw };
      if (s >= 1) return { pos: p3, yaw: u.stage.yaw };
      const a = bez(p0, p1, p2, p3, s), d = tan(s);
      return { pos: a, yaw: Math.hypot(d[0], d[2]) > 1e-4 ? Math.atan2(d[0], d[2]) / DEG : u.stage.yaw };
    };
  };
  for (const u of ground) {
    const given = input.starts?.[u.id];
    if (given) { u.start = given; continue; }
    const f = fwdOf(u.stage.yaw);
    u.start = { pos: sub(u.stage.pos, scale(f, backToRing(u.stage.pos, f))), yaw: u.stage.yaw };
  }
  // a standing build: two units that park on the same end of the spine's axis come in along it in a line, the one that
  // parks nearest the build in front; the other starts behind it (outside the ring), clear of it by 4 m
  if (stand) {
    const ax = others.filter((u) => axial(u) && !input.starts?.[u.id]);
    for (let i = 1; i < ax.length; i++) for (let j = 0; j < i; j++) {
      const a = ax[j], b = ax[i];
      if (!sameEnd(a, b)) continue;
      const f = fwdOf(b.stage.yaw), back = (u: UnitW, p: Vec3) => -dot(sub(p, b.stage.pos), f);
      const ext = (u: UnitW) => { const v = unitBoxes(u, [0, 0, 0], u.stage.yaw).flatMap((q) => [0, 1, 2, 3].map((c) => (c & 1 ? q.max[0] : q.min[0]) * f[0] + (c & 2 ? q.max[2] : q.min[2]) * f[2])); return Math.max(...v) - Math.min(...v); };
      const need = back(a, a.start.pos) + (ext(a) + ext(b)) / 2 + 4;
      if (back(b, b.start.pos) < need) b.start = { pos: sub(b.stage.pos, scale(f, need)), yaw: b.stage.yaw };
    }
  }
  // spine: straight back along its heading. Then heaviest first: straight back to the ring when its whole run stays
  // clear of the units placed before it, else the nearest ring slot (curved path), else a later start
  const vt = (u: UnitW, t: number): Pose => {
    const [t0, t1] = u.driveT;
    if (t <= t0) return yawPose(u.start.pos, u.start.yaw);
    if (t >= t1) return stagePose(u);
    const q = u.path(u.ease((t - t0) / (t1 - t0)));
    return yawPose(q.pos, q.yaw);
  };
  /** Sets a unit's drive (or flight) path and its duration: spec = specDur, eased with smooth; real = also at least
   *  PEAK x the largest distance any of its blocks covers / cap, on the trapezoid. */
  const setPath = (u: UnitW, path: UnitW['path'], specDur: number, cap: number) => {
    u.path = path;
    if (!real) { u.ease = smooth; u.dur = specDur; return; }
    const pc = pacer((s) => { const q = path(s), V = yawPose(q.pos, q.yaw); return { p: u.keys.map((k) => compose(V, u.local[k]).pos), m: V.m }; });
    u.ease = pc.v; u.dur = Math.max(specDur, (PEAK * pc.L) / cap);
  };
  const touchN = real ? 90 : 30;
  const touches = (a: UnitW, b: UnitW) => {
    const t0 = Math.min(a.driveT[0], b.driveT[0]), t1 = Math.max(a.driveT[1], b.driveT[1]);
    for (let i = 0; i <= touchN; i++) {
      const t = t0 + ((t1 - t0) * i) / touchN, va = vt(a, t), vb = vt(b, t);
      const A = a.keys.map((k) => ({ k, ps: compose(va, a.local[k]) })), B = b.keys.map((k) => ({ k, ps: compose(vb, b.local[k]) }));
      const BA = A.map((x) => boxOf(piece(x.k), x.ps)), BB = B.map((y) => boxOf(piece(y.k), y.ps));
      if (!hit(unionBox(BA), unionBox(BB), 0.3)) continue;
      for (let i2 = 0; i2 < A.length; i2++) for (let j2 = 0; j2 < B.length; j2++)
        if (hit(BA[i2], BB[j2], 0.3) && pieceDepth(piece(A[i2].k), A[i2].ps, piece(B[j2].k), B[j2].ps) > -0.15) return true;
    }
    return false;
  };
  // units whose core is lifted onto the spine set the end of CLUSTER, so they get the first pick of the paths
  const fixedOrder = [...ground].sort((a, b) => Number(b === spineU) - Number(a === spineU) || Number(b.rel === 'over') - Number(a.rel === 'over') || coreMass(b) - coreMass(a));
  if (stand) {
    // a convoy on the axis drives in front unit first (the staging order of others)
    const idx = fixedOrder.map((u, i) => (axial(u) ? i : -1)).filter((i) => i >= 0), ax = others.filter((u) => axial(u) && fixedOrder.includes(u));
    idx.forEach((i, j) => { fixedOrder[i] = ax[j]; });
  }
  const placedU: UnitW[] = [];
  fixedOrder.forEach((u, i) => {
    const t0 = TIME.call + 0.05 + TIME.driveGap * i;
    setPath(u, groundPath(u), TIME.drive, CAP.drive);
    u.driveT = [t0, t0 + u.dur];
    if (u === spineU || input.starts?.[u.id]) { placedU.push(u); return; }
    const straight = u.start, base = Math.atan2(straight.pos[0] - ringC[0], straight.pos[2] - ringC[2]) / DEG;
    const startBoxes = placedU.flatMap((o) => unitBoxes(o, o.start.pos, o.start.yaw));
    const kd = u.dur / TIME.drive; // the waits below scale with the drive (1 at pace 'spec')
    let done = false;
    for (const delay of [0, 0.15, 0.3, 0.45]) {
      for (const da of [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150]) {
        const ang = base + da;
        u.start = da === 0 ? straight : { pos: [ringC[0] + ringR * Math.sin(ang * DEG), 0, ringC[2] + ringR * Math.cos(ang * DEG)], yaw: ang + 180 };
        setPath(u, groundPath(u), TIME.drive, CAP.drive);
        u.driveT = [t0 + delay * kd, t0 + delay * kd + u.dur];
        if (!anyHit(unitBoxes(u, u.start.pos, u.start.yaw), startBoxes, 1.5) && !placedU.some((o) => touches(u, o))) { done = true; break; }
      }
      if (done) break;
    }
    if (!done) {
      u.start = straight; setPath(u, groundPath(u), TIME.drive, CAP.drive); u.driveT = [t0, t0 + u.dur];
      for (let n = 0; n < 15 && placedU.some((o) => touches(u, o)); n++) u.driveT = [u.driveT[0] + 0.1 * kd, u.driveT[1] + 0.1 * kd];
    }
    placedU.push(u);
  });
  const flyerU = units.find((u) => u.rel === 'flyer');
  if (flyerU) {
    const given = input.starts?.[flyerU.id];
    if (given) flyerU.start = given;
    else {
      const angs = ground.map((u) => Math.atan2(u.start.pos[0] - ringC[0], u.start.pos[2] - ringC[2]) / DEG).sort((a, b) => a - b);
      let bestA = 0, bestGap = -1;
      angs.forEach((a, i) => { const b = i + 1 < angs.length ? angs[i + 1] : angs[0] + 360; if (b - a > bestGap) { bestGap = b - a; bestA = a + (b - a) / 2; } });
      flyerU.start = { pos: [ringC[0] + ringR * Math.sin(bestA * DEG), 0, ringC[2] + ringR * Math.cos(bestA * DEG)], yaw: bestA + 180 };
    }
    const p0 = flyerU.start.pos, p3 = flyerU.stage.pos, H = Math.max(p3[1] + 6, 10);
    const p1: Vec3 = [p0[0], H, p0[2]], p2: Vec3 = [p3[0], H, p3[2]], dy = wrap(flyerU.stage.yaw - flyerU.start.yaw);
    setPath(flyerU, (s) => (s <= 0 ? { pos: p0, yaw: flyerU.start.yaw } : s >= 1 ? { pos: p3, yaw: flyerU.stage.yaw } : { pos: bez(p0, p1, p2, p3, s), yaw: flyerU.start.yaw + dy * smooth(s) }), TIME.flight, CAP.fly);
  }

  // ---------- CLUSTER timing ----------
  const arc = (A: Pose, B: Pose, h: number, ease = smoother) => (u: number): Pose => {
    const s = ease(u); if (s >= 1) return B;
    return { pos: add(lerp3(A.pos, B.pos, s), [0, h * Math.sin(Math.PI * s), 0]), m: slerpM(A.m, B.m, s) };
  };
  /** Tracked points of a core move: the core and every module still riding on it. */
  const withRiders = (u: UnitW) => (p: Pose) => [p.pos, ...u.riders.map((k) => compose(p, u.relCore[k]).pos)];
  const spineMove = timed(arc(compose(stagePose(spineU), spineU.local[spine]), lying[spine], 0, smooth), TIME.spineRise, CAP.dock, withRiders(spineU));
  const spineRise: [number, number] = [spineU.driveT[1] + 0.05, spineU.driveT[1] + 0.05 + spineMove.dur];
  spineU.lockT = spineRise[1];
  // a core lifted onto the spine: straight up first, then across high, then down onto the spine
  const dockMove: Record<string, Timed> = {};
  for (const u of units) if (u.rel === 'over') {
    const A = compose(stagePose(u), u.local[u.core]), D = u.dock!;
    dockMove[u.id] = timed((v) => {
      const s = smooth(v); if (s >= 1) return D;
      const gx = smooth((s - 0.3) / 0.5), y = A.pos[1] + (D.pos[1] + DOCK_LIFT - A.pos[1]) * smooth(s / 0.4) - DOCK_LIFT * smooth((s - 0.8) / 0.2);
      return { pos: [A.pos[0] + (D.pos[0] - A.pos[0]) * gx, y, A.pos[2] + (D.pos[2] - A.pos[2]) * gx], m: slerpM(A.m, D.m, gx) };
    }, TIME.dock, CAP.dock, withRiders(u));
  }
  if (flyerU) {
    const fl = flyerU.dur;
    const t0 = Math.max(TIME.call + 0.25, spineRise[1] + 0.05 - fl, ...units.filter((u) => u.rel === 'over').map((u) => Math.max(u.driveT[1] + 0.1, spineRise[1]) + dockMove[u.id].dur + 0.05 - fl));
    flyerU.driveT = [t0, t0 + fl];
    flyerU.lockT = flyerU.driveT[1];
  }
  const dockT: Record<string, [number, number]> = {};
  for (const u of units) {
    if (u.rel === 'over') { const t0 = Math.max(u.driveT[1] + 0.1, spineRise[1]), d = dockMove[u.id].dur; dockT[u.id] = [t0, t0 + d]; u.lockT = t0 + d; }
    else if (axial(u) || u.rel === 'beside') u.lockT = u.driveT[1] + 0.1;
  }
  const Te = Math.max(...units.map((u) => u.lockT)) + 0.1; // crew cluster sealed
  for (const u of units) moves.push({ mode: u.rel === 'flyer' ? 'fly' : 'drive', key: u.core, keys: u.keys, t0: u.driveT[0], t1: u.driveT[1] });
  moves.push({ mode: 'dock', key: spine, keys: [spine, ...spineU.riders], t0: spineRise[0], t1: spineRise[1] });
  for (const u of units) if (dockT[u.id]) moves.push({ mode: 'dock', key: u.core, keys: [u.core, ...u.riders], t0: dockT[u.id][0], t1: dockT[u.id][1] });

  // ---------- core poses ----------
  const segs: Record<string, Seg[]> = Object.fromEntries(keys.map((k) => [k, [] as Seg[]]));
  const evalSegs = (k: string, t: number): { p: Pose; s: PieceState } => {
    const ss = segs[k]; let i = ss.length - 1; while (i > 0 && ss[i].t0 > t) i--;
    return { p: ss[i].f(t), s: ss[i].state };
  };
  const corePose = (u: UnitW, t: number) => evalSegs(u.core, t).p;
  const seg = (k: string, t0: number, t1: number, state: PieceState, f: (u: number) => Pose) =>
    segs[k].push({ t0, state, f: (t) => f(t1 > t0 ? (t - t0) / (t1 - t0) : 1) });
  const hold = (k: string, t0: number, state: PieceState, p: Pose) => segs[k].push({ t0, state, f: () => p });
  for (const u of units) {
    segs[u.core].push({ t0: 0, state: 'vehicle', f: (t) => compose(vt(u, t), u.local[u.core]) });
  }
  // spine: rises onto its socket
  seg(spine, spineRise[0], spineRise[1], 'moving', spineMove.f);
  hold(spine, spineRise[1], 'locked', lying[spine]);
  for (const u of units) {
    if (u.rel === 'over') {
      const [t0, t1] = dockT[u.id];
      seg(u.core, t0, t1, 'moving', dockMove[u.id].f);
      hold(u.core, t1, 'cluster', u.dock!);
    } else if (axial(u) || u.rel === 'beside') hold(u.core, u.lockT, 'cluster', compose(stagePose(u), u.local[u.core]));
    else if (u.rel === 'flyer') hold(u.core, u.lockT, 'cluster', u.land!);
  }

  // ---------- BURST: kicks ----------
  const flyMods = modules.filter((k) => travel[k] === 'fly');
  const prio = (k: string) => { const u = uMap.get(unitOf[k])!; return u === spineU ? 1 : u.riders.includes(k) ? 0 : 2; };
  const preDepart = (k: string) => {
    const u = uMap.get(unitOf[k])!;
    if (u === spineU) { const ps = spineLocked(k); const rider = u.riders.includes(k); return (t: number) => (rider && t < spineRise[1] ? compose(corePose(u, t), u.relCore[k]) : t < spineRise[1] ? compose(vt(u, t), u.local[k]) : ps); }
    return u.riders.includes(k) ? (t: number) => compose(corePose(u, t), u.relCore[k]) : (t: number) => compose(vt(u, t), u.local[k]);
  };
  // a standing build: within a priority the top layer kicks first (a rotor or a gun on top before what sits under it)
  const kickTop = (k: string) => (stand ? boxOf(piece(k), preDepart(k)(Te)).max[1] : 0);
  flyMods.sort((a, b) => prio(a) - prio(b) || kickTop(b) - kickTop(a) || coreMass(uMap.get(unitOf[b])!) - coreMass(uMap.get(unitOf[a])!) || (a < b ? -1 : 1));
  const kickT: Record<string, number> = {};
  flyMods.forEach((k, i) => { kickT[k] = Te + TIME.kickGap * i; });
  // a standing build: a piece with nothing over it kicks straight up first, then out (upFirst); one with something over
  // it (a chin pack under its pod, a stern pod under a cab) goes out sideways first, as in a lying build
  const upFirst = new Set<string>();
  if (stand) {
    const at: Record<string, Box> = Object.fromEntries(keys.map((q) => [q, boxOf(piece(q), travel[q] === 'core' ? corePose(uMap.get(unitOf[q])!, Te) : preDepart(q)(Te))]));
    for (const k of flyMods) {
      const b = at[k], col: Box = { min: [b.min[0], b.max[1], b.min[2]], max: [b.max[0], b.max[1] + 3, b.max[2]] };
      if (!keys.some((q) => q !== k && kickT[q] === undefined && hit(at[q], col, -0.05)) && !flyMods.some((q) => q !== k && kickT[q] > kickT[k] && hit(at[q], col, -0.05))) upFirst.add(k);
    }
  }
  // a standing build: a piece that goes out sideways first but has 0.8 m clear over it rises 0.6 m as it starts out, so
  // it clears the top edge of a block beside it (a roof gun past a sloped shell wing: R2, rulings of 28 Nov); the extra
  // lift fades out as it climbs (ly = 0 at the end of the kick)
  const liftOut = new Set<string>();
  if (stand) {
    const at: Record<string, Box> = Object.fromEntries(keys.map((q) => [q, boxOf(piece(q), travel[q] === 'core' ? corePose(uMap.get(unitOf[q])!, Te) : preDepart(q)(Te))]));
    for (const k of flyMods) if (!upFirst.has(k)) {
      const b = at[k], col: Box = { min: [b.min[0], b.max[1], b.min[2]], max: [b.max[0], b.max[1] + 0.8, b.max[2]] };
      if (!keys.some((q) => q !== k && kickT[q] === undefined && hit(at[q], col, -0.05)) && !flyMods.some((q) => q !== k && kickT[q] > kickT[k] && hit(at[q], col, -0.05))) liftOut.add(k);
    }
  }
  const kickXY = (k: string, v: number) => {
    if (upFirst.has(k)) return { sx: smooth((v - 0.25) / 0.75), sy: easeOut(v), ly: 0 };
    const sy = smooth((v - 0.2) / 0.8);
    return { sx: easeOut(v), sy, ly: liftOut.has(k) ? 0.6 * smooth(v / 0.25) * (1 - sy) : 0 };
  };
  // kick: out sideways on the ram first (away from its own core and from the spine axis), then up into the cloud; then
  // it hangs there, drifting a little (its core does not move before all its riders have left, so P is known now)
  const cloud: Record<string, Pose> = {}, kickMove: Record<string, Timed> = {}, kickEnd: Record<string, number> = {};
  const hangOf: Record<string, (t: number) => Pose> = {};
  // cloud spots: candidates around the default spot (out from the spine axis, up), nearest first: turned about Y, pushed
  // further out, raised. A spot is taken only when the piece there (with room for its drift) keeps clear of the lying
  // build (every socket), every block that stays parked, the paths the cores take to settle, every drive piece's rise
  // path and the spots already taken; tw.spot[k] skips that many clear spots (the repair moves a piece that clashes)
  const settleZone = (u: UnitW): Box => {
    const at = u.rel === 'flyer' ? u.land! : u.rel === 'over' ? u.dock! : compose(stagePose(u), u.local[u.core]);
    const b = unionBox([boxOf(piece(u.core), at), lyBox[u.core]]);
    return { min: b.min, max: [b.max[0], b.max[1] + 1.6 + (tw.lift[u.core] ?? 0), b.max[2]] };
  };
  const zoneOf = new Map(others.map((u) => [u.id, settleZone(u)]));
  const standing: { key: string; box: Box }[] = [
    ...keys.map((q) => ({ key: q, box: lyBox[q] })), ...parked.filter((q) => travel[q.key] !== 'fly').map((q) => ({ key: q.key, box: q.box })),
    ...others.map((u) => ({ key: u.core, box: zoneOf.get(u.id)! })), ...order.filter((q) => approach[q]).map((q) => ({ key: q, box: approach[q].sweep })),
  ];
  const descend = stand ? order.filter((q) => travel[q] === 'fly' || travel[q] === 'crane').map((q) => ({ key: q, box: { min: [lyBox[q].min[0], lyBox[q].max[1], lyBox[q].min[2]] as Vec3, max: [lyBox[q].max[0], lyBox[q].max[1] + 25, lyBox[q].max[2]] as Vec3 } })) : [];
  const taken: Box[] = [], kicks: Span[] = [], kickSweep: Record<string, Box> = {};
  const ANG = [0, 35, 70, 110, 150, 180];
  for (const k of flyMods) {
    const tk = kickT[k], P = preDepart(k)(tk);
    const own: Vec3 = [P.pos[0] - sc[0], 0, P.pos[2] - sc[2]], rel = sub(P.pos, sc), off = sub(rel, scale(axis, dot(rel, axis)));
    const h = (i: number) => hash(k, i);
    let d = add(len(own) > 0.3 ? norm(own) : [0, 0, 0], scale(len([off[0], 0, off[2]]) > 0.3 ? norm([off[0], 0, off[2]]) : [h(11) < 0.5 ? -1 : 1, 0, 0], 0.8));
    d = len(d) < 0.3 ? [1, 0, 0] : norm(d);
    const tip = axisAngle([h(3) - 0.5, h(4) - 0.5 + 0.01, h(5) - 0.5], 14 + 20 * h(6)), r0 = 2.4 + 2.4 * h(1), y0 = 2.8 + 2.4 * h(2), sg = h(12) < 0.5 ? 1 : -1;
    const room = 0.3 + 0.11 * (Math.max(...piece(k).size) / 2); // drift: +-0.14 m, +-3 deg about Y
    // every candidate scored by what it would hit (taken spots and avoid regions worst, then standing blocks, then the
    // kick path); the clear ones in order, then the least bad; tw.spot[k] skips that many
    const cands: { c: Pose; bb: Box; bad: number; i: number }[] = [];
    for (let lvl = 0; lvl < 20; lvl++) for (let ai = 0; ai < ANG.length * 2 - 1; ai++) for (let ri = 0; ri < 4; ri++) {
      const a = ((ai + 1) >> 1), hi = lvl - a - ri;
      if (hi < 0 || hi > 11) continue;
      const dd = apply3(rotY(ANG[a] * (ai % 2 ? sg : -sg)), d);
      const c: Pose = { pos: add(P.pos, add(scale(dd, r0 + 1.5 * ri), [0, y0 + 1.5 * hi, 0])), m: mul3(tip, P.m) };
      const low = lowestOf(piece(k), c); if (low < 0.4) c.pos[1] += 0.4 - low;
      const b = boxOf(piece(k), c), bb: Box = { min: sub(b.min, [room, room, room]), max: add(b.max, [room, room, room]) };
      let bad = 0;
      if (taken.some((q) => hit(q, bb, 0.15)) || (tw.avoid[k] ?? []).some((q) => hit(q, bb, 0.3))) bad += 100;
      bad += 10 * standing.filter((q) => q.key !== k && hit(q.box, bb, 0.15)).length;
      // a standing build: fly and crane pieces come down onto their sockets from above, so a spot over a socket of one
      // of them is worse too
      if (stand) bad += 5 * descend.filter((q) => q.key !== k && hit(q.box, bb, 0.3)).length;
      // the kick out (sideways first, then up) keeps clear of other machines' parked blocks
      for (let i = 1; i <= 6; i++) {
        const v = i / 8, { sx, sy, ly } = kickXY(k, v);
        const q = boxOf(piece(k), { pos: [P.pos[0] + (c.pos[0] - P.pos[0]) * sx, P.pos[1] + (c.pos[1] - P.pos[1]) * sy + ly, P.pos[2] + (c.pos[2] - P.pos[2]) * sx], m: slerpM(P.m, c.m, stand ? smooth((v - 0.4) / 0.6) : smooth(v)) });
        // (a standing build: also its own machine's blocks still in place then, a twin that kicks after it included)
        if (parked.some((pq) => (pq.unit !== unitOf[k] ? travel[pq.key] !== 'fly' : stand && pq.key !== k && travel[pq.key] !== 'core' && (travel[pq.key] !== 'fly' || kickT[pq.key] > kickT[k])) && hit(pq.box, q, -0.1))) { bad += 50; break; }
      }
      cands.push({ c, bb, bad, i: cands.length });
    }
    cands.sort((x, y) => x.bad - y.bad || x.i - y.i);
    const pick = cands[Math.min(tw.spot[k] ?? 0, cands.length - 1)];
    const C = pick.c;
    taken.push(pick.bb);
    cloud[k] = C;
    kickMove[k] = timed((v) => {
      if (v >= 1) return C;
      // out on the ram first, then up (upFirst: up first, then out, so nothing beside it is swept)
      const { sx, sy, ly } = kickXY(k, v);
      // (a standing build tips it only once it is clear of its neighbours)
      return { pos: [P.pos[0] + (C.pos[0] - P.pos[0]) * sx, P.pos[1] + (C.pos[1] - P.pos[1]) * sy + ly, P.pos[2] + (C.pos[2] - P.pos[2]) * sx], m: slerpM(P.m, C.m, stand ? smooth((v - 0.4) / 0.6) : smooth(v)) };
    }, TIME.kick, CAP.fly);
    const te = (kickEnd[k] = tk + kickMove[k].dur);
    const drift = (t: number): { d: Vec3; w: number } => ({ d: [0.14 * Math.sin(1.9 * t + 6.28 * h(7)), 0.1 * Math.sin(2.6 * t + 6.28 * h(8)), 0.14 * Math.cos(1.6 * t + 6.28 * h(9))], w: 3 * Math.sin(1.3 * t + 6.28 * h(10)) });
    const d0 = drift(te);
    hangOf[k] = (t: number): Pose => { const q = drift(t); return { pos: add(C.pos, sub(q.d, d0.d)), m: mul3(rotY(q.w - d0.w), C.m) }; };
    moves.push({ mode: 'fly', key: k, keys: [k], t0: tk, t1: te });
    kicks.push({ key: k, t0: tk, t1: te });
    kickSweep[k] = unionBox(Array.from({ length: 9 }, (_, i) => boxOf(piece(k), kickMove[k].f(i / 8))));
  }
  const burstLen = real ? Math.max(TIME.burst, Math.max(Te, ...Object.values(kickEnd)) - Te + 0.2) : TIME.burst;

  // ---------- BUILD: arrival slots and departures (cores' settles come after) ----------
  const A0 = Te + TIME.firstArrival + (burstLen - TIME.burst);
  const arrive: Record<string, number> = {}, depart: Record<string, number> = {};
  const groundDur: Record<string, number> = {}, dockDur: Record<string, number> = {};
  const stagedPose = (k: string) => { const u = uMap.get(unitOf[k])!; return u === spineU ? spineLocked(k) : u.dock && u.riders.includes(k) ? compose(u.dock, u.relCore[k]) : u.land ? compose(stagePose(u), u.local[k]) : compose(stagePose(u), u.local[k]); };
  const groundBase = (k: string): Vec3 => { const a = approach[k], p = stagedPose(k); return [a.xz[0], p.pos[1], a.xz[1]]; };
  const carrier = input.crane && travel[input.crane] ? input.crane : '';
  // module paths (the same functions build the moves below): drive = ground leg, then the jack (up first, turning once
  // it is clear of the ground, then in sideways); hop = one ballistic arc (pace 'real': its true flight time under g)
  // the ground leg: straight (route 0), or along its own length first (1), or across first (2), eased over the whole leg
  const groundLeg = (k: string, A: Pose): Timed => {
    const G = groundBase(k);
    const f0 = apply3(A.m, [0, 0, 1]), fh: Vec3 = len([f0[0], 0, f0[2]]) > 0.3 ? norm([f0[0], 0, f0[2]]) : [0, 0, 1];
    const along = add(A.pos, scale(fh, dot(sub(G, A.pos), fh)));
    const route = (r: number): Vec3[] => (r === 1 ? [A.pos, along, G] : r === 2 ? [A.pos, add(A.pos, sub(G, along)), G] : [A.pos, G]);
    // a standing build: a foot under a limb takes the first route that keeps out of the limb's rise and swing
    let r = tw.route[k] ?? 0;
    if (tw.route[k] === undefined && underLimb[k]) {
      const lb = boxOf(piece(k), A), clear = (pts: Vec3[]) => { for (let i = 1; i < pts.length; i++) for (let j = 0; j <= 12; j++) { const q = moveBox(lb, sub(lerp3(pts[i - 1], pts[i], j / 12), A.pos)); if (underLimb[k].some((x) => hit(x, q, 0.2))) return false; } return true; };
      r = [0, 2, 1].find((c) => clear(route(c))) ?? 0;
    }
    const pts = route(r);
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + len(sub(pts[i], pts[i - 1])));
    const L = cum[cum.length - 1] || 1;
    const M = turnedOf(k);
    return timed((v) => {
      const s = smooth(v), d = s * L; let i = 1; while (i < pts.length - 1 && cum[i] < d) i++;
      return { pos: lerp3(pts[i - 1], pts[i], clamp01((d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1))), m: slerpM(A.m, M, smooth((s - 0.2) / 0.6)) };
    }, 0, CAP.drive);
  };
  const jackMoves: Record<string, Timed> = {};
  // a drive piece turns on its wheels during the ground leg (about Y, by the yaw that leaves the least turn to its socket
  // attitude), so the jack only tilts it: a long beam does not swing round beside the body
  const turnMemo: Record<string, Mat3> = {};
  const turnedOf = (k: string): Mat3 => {
    if (!turnMemo[k]) {
      const A = stagedPose(k).m, L = attach[k] ? attach[k].A.m : lying[k].m; // a root-first limb turns to its level attitude
      let best = A, ba = angleOf(A, L);
      for (let y = 1; y < 360; y++) { const m = mul3(rotY(y), A), a = angleOf(m, L); if (a < ba - 1e-9) { ba = a; best = m; } }
      turnMemo[k] = best;
    }
    return turnMemo[k];
  };
  const jackOf = (k: string): Timed => {
    if (jackMoves[k]) return jackMoves[k];
    const L = lying[k], G: Pose = { pos: groundBase(k), m: turnedOf(k) };
    if (attach[k]) {
      // root first: straight up to the level attach pose, then the hinge swing about the root end (and the knee bends)
      const { A, R, half } = attach[k], r = 0.55, K = L.knee ?? 0;
      return (jackMoves[k] = timed((v) => {
        if (v >= 1) return L;
        if (v < r) { const s = smooth(v / r), o: Pose = { pos: lerp3(G.pos, A.pos, s), m: slerpM(G.m, A.m, smooth(v / (0.6 * r))) }; if (K) o.knee = 0; return o; }
        const s = smooth((v - r) / (1 - r)), m = slerpM(A.m, L.m, s), o: Pose = { pos: add(R, apply3(m, [0, 0, half])), m };
        if (K) o.knee = K * s;
        return o;
      }, 0, CAP.jack));
    }
    return (jackMoves[k] = timed((v) => (v >= 1 ? L : { pos: dockPath(G.pos, L.pos, v), m: slerpM(G.m, L.m, smooth((v - 0.15) / 0.4)) }), 0, CAP.jack));
  };
  const hopHeight = (k: string, A: Pose) => 3.5 + 0.25 * Math.abs(lying[k].pos[1] - A.pos[1]) + (tw.hop[k] ?? 0);
  const hopDur = (k: string, A: Pose) => (real ? Math.sqrt((8 * hopHeight(k, A)) / CAP.g) : TIME.hop);
  // a hop whose socket has something standing over it (sockets filled before it, cores) lands beside it on the clear
  // side, out by that overhang plus HOP_SLIDE, and slides in sideways (a 'jack' move)
  const HOP_SLIDE = 1.5;
  const slideMemo: Record<string, Vec3> = {};
  const hopSlide = (k: string) => {
    if (slideMemo[k] === undefined) {
      const later = new Set(order.slice(oIx[k] + 1).filter((q) => travel[q] !== 'fly'));
      const d = endSlide(k, lying[k], [...units.map((u) => lyBox[u.core]), ...order.slice(0, oIx[k]).map((q) => lyBox[q]), ...parked.filter((q) => later.has(q.key)).map((q) => q.box)]);
      const n = Math.hypot(d[0], d[2]);
      slideMemo[k] = n > 1e-9 ? scale(d, (n + HOP_SLIDE) / n) : [0, 0, 0];
      // a standing build: a hop that would come down through a core it docks against (its arc still over that core when
      // it is low) lands HOP_SLIDE further along its travel and slides back into its socket instead
      if (stand && n <= 1e-9) {
        const A = stagedPose(k), L = lying[k], dir: Vec3 = [L.pos[0] - A.pos[0], 0, L.pos[2] - A.pos[2]], dl = len(dir);
        if (dl > 0.5) {
          const hgt = hopHeight(k, A), u = scale(dir, 1 / dl);
          const near = units.map((q) => q.core).filter((c) => pieceDepth(piece(c), lying[c], piece(k), L) > -0.3);
          const pose = (v: number): Pose => ({ pos: [A.pos[0] + (L.pos[0] - A.pos[0]) * v, A.pos[1] + (L.pos[1] - A.pos[1]) * v + 4 * hgt * v * (1 - v), A.pos[2] + (L.pos[2] - A.pos[2]) * v], m: L.m });
          let through = false;
          for (let i = 0; i < 12 && !through; i++) { const v = 0.7 + 0.3 * (i / 12); for (const c of near) if (pieceDepth(piece(c), lying[c], piece(k), pose(v)) > pieceDepth(piece(c), lying[c], piece(k), L) + 0.1) through = true; }
          if (through) slideMemo[k] = scale(u, HOP_SLIDE);
        }
      }
    }
    return slideMemo[k];
  };
  const slideMove = (k: string): Timed | null => {
    const d = hopSlide(k); if (!d[0] && !d[2]) return null;
    const L = lying[k], B: Vec3 = add(L.pos, d);
    return timed((v) => (v >= 1 ? L : { pos: lerp3(B, L.pos, smooth(v)), m: L.m }), TIME.slide, CAP.jack);
  };
  // a standing build: a hop that starts side by side with a block of its own machine (two arms on one cab) first jacks
  // straight up clear of that block's top, then hops (a ballistic arc starts sideways at once and would clip it)
  const liftMemo: Record<string, number> = {};
  const hopLift = (k: string): number => {
    if (!stand) return 0;
    if (liftMemo[k] === undefined) {
      const u = uMap.get(unitOf[k])!, b = boxOf(piece(k), stagedPose(k));
      let lift = 0;
      for (const q of u.keys) if (q !== k && q !== u.core) { const qb = boxOf(piece(q), stagedPose(q)); if (gapBox(b, qb) < 0.05 && qb.max[1] > b.min[1] + 0.05) lift = Math.max(lift, qb.max[1] - b.min[1] + 0.1); }
      liftMemo[k] = Math.min(lift, 3);
    }
    return liftMemo[k];
  };
  const liftMove = (k: string, A: Pose): Timed | null => {
    const h = hopLift(k);
    if (!h) return null;
    const B: Pose = { pos: add(A.pos, [0, h, 0]), m: A.m };
    return timed((v) => (v >= 1 ? B : { pos: add(A.pos, [0, h * smooth(v), 0]), m: A.m }), 0.15, CAP.jack);
  };
  const lifted = (k: string, A: Pose): Pose => (hopLift(k) ? { pos: add(A.pos, [0, hopLift(k), 0]), m: A.m } : A);
  const hopTotal = (k: string, A: Pose) => hopDur(k, lifted(k, A)) + (slideMove(k)?.dur ?? 0) + (liftMove(k, A)?.dur ?? 0);
  const need: Record<string, number> = {}; // pace 'real': fly and crane durations measured from their built paths
  const pathEstimate: Record<string, number> = {};
  // a drive chassis under a core that settles from above ('under') drives out as soon as its core is up, then waits
  // on the ground at its base until its jack
  // so does a drive piece parked where another unit's core settles (the core is not held up waiting for it)
  /** Where an axial core goes when it settles: straight up from its parking spot (its own footprint), then the slide at
   *  socket height (it lifts clear of the tops of its own chassis before it turns, so what is beside it is not swept). */
  const axialSweep = (u: UnitW): Box => {
    const L = lying[u.core], S = compose(stagePose(u), u.local[u.core]), sb = boxOf(piece(u.core), S);
    return unionBox([lyBox[u.core], moveBox(lyBox[u.core], [S.pos[0] - L.pos[0], 0, S.pos[2] - L.pos[2]]), { min: sb.min, max: [sb.max[0], Math.max(sb.max[1], lyBox[u.core].max[1]), sb.max[2]] }]);
  };
  const outFirst = new Set([
    // (a standing build: only those in a core's slide path, the core lifting over them or sliding through them)
    ...others.filter(axial).flatMap((u) => u.chassis.filter((c) => travel[c] === 'drive' && (!stand || others.filter(axial).some((o) => hit(boxOf(piece(c), stagedPose(c)), axialSweep(o), -0.1))))),
    ...parked.filter((q) => travel[q.key] === 'drive' && others.some((u) => u.id !== q.unit && hit(q.box, stand && axial(u) ? axialSweep(u) : zoneOf.get(u.id)!, -0.2))).map((q) => q.key),
  ]);
  /** Arrival slots step by step (a late step pushes the later ones, so the order holds); extra = earliest departures. */
  const scheduleAll = (extra: Record<string, number>) => {
    let clock = -Infinity;
    for (let st = 0; st <= nStep; st++) {
      const ks = order.filter((k) => stepOf[k] === st);
      const info = ks.map((k) => {
        const tr = travel[k];
        let earliest = Math.max(Te + 0.05, extra[k] ?? -Infinity, waitOf(k)), dur: number, minDur: number;
        // a standing build: a foot rolls out only once the limb over its socket has left the ground (its ground legs
        // cross in front of the build otherwise)
        if (stand && travel[k] === 'drive') for (const d of limbAbove[k] ?? []) if (arrive[d] !== undefined) earliest = Math.max(earliest, arrive[d] - (dockDur[d] ?? 0));
        if (tr === 'fly') earliest = Math.max(earliest, kickEnd[k] + 0.15);
        if (k === carrier) for (const c of order) if (travel[c] === 'crane') earliest = Math.max(earliest, arrive[c] + 0.05);
        if (tr === 'drive') {
          const b = groundBase(k), p = stagedPose(k);
          dockDur[k] = Math.min(TIME.dockMax, Math.max(0.45, len(sub(lying[k].pos, b)) / TIME.ground));
          groundDur[k] = Math.min(2.2, Math.max(TIME.minGround, dist2(p.pos, b) / TIME.ground));
          if (real) { dockDur[k] = Math.max(dockDur[k], jackOf(k).dur); groundDur[k] = Math.max(groundDur[k], groundLeg(k, p).dur); }
          dur = dockDur[k] + groundDur[k]; minDur = real ? dur : dockDur[k] + TIME.minGround;
        } else if (tr === 'hop') dur = minDur = hopTotal(k, stagedPose(k));
        else {
          dur = minDur = tr === 'fly' ? TIME.fly : TIME.crane;
          if (real) dur = minDur = Math.max(dur, need[k] ?? 0, pathEstimate[k] ?? 0);
        }
        // a 'land' wait: it comes down only once that block has arrived (it may set off before)
        const land = Math.max(-Infinity, ...(tw.after[k] ?? []).filter((w) => w.ev === 'land').map((w) => evTime({ ...w, ev: 'arrive' }) + w.gap));
        // a standing build keeps a crane's hoist free of its 'land' waits (it is hoisted at once and held up high; only
        // its lowering waits), so a crane piece in a core's slide path can leave before that core slides in
        const hoistAt = tr === 'crane' && stand ? Math.max(earliest, Te + burstLen) : -Infinity;
        if (land > -Infinity) earliest = Math.max(earliest, land + (lowerDur[k] ?? 0.4 * dur) - minDur);
        if (tr === 'crane') earliest = Math.max(earliest, Te + burstLen); // the crane starts lifting once the cloud has formed
        return { k, earliest, dur, minDur, hoistAt };
      });
      const a = Math.max(A0 + st * TIME.step, clock + TIME.step, ...info.map((q) => q.earliest + q.minDur), ...ks.map((k) => Math.max(-Infinity, ...(arriveAfter[k] ?? []).map((w) => evTime(w) + w.gap + lastLeg(k)), ...(jackAfter[k] ?? []).map((w) => (w.ev === 'leave' ? leaveOf(w.y) : evTime(w)) + w.gap + (dockDur[k] ?? 0)))));
      for (const q of info) {
        arrive[q.k] = a;
        if (travel[q.k] === 'drive' && a - q.dur < q.earliest) groundDur[q.k] = Math.max(TIME.minGround, a - dockDur[q.k] - q.earliest);
        depart[q.k] = a - (travel[q.k] === 'drive' ? dockDur[q.k] + groundDur[q.k] : q.dur);
        if (outFirst.has(q.k) || (travel[q.k] === 'drive' && (tw.early[q.k] ?? 0) > 0)) depart[q.k] = Math.min(depart[q.k], q.earliest); // drives out at once, waits at its base
        else if (travel[q.k] === 'crane') depart[q.k] = Math.min(depart[q.k], q.hoistAt > -Infinity ? q.hoistAt : q.earliest); // hoisted at once, held up high
        else if ((tw.early[q.k] ?? 0) > 0 && travel[q.k] !== 'drive' && travel[q.k] !== 'hop') depart[q.k] = Math.max(q.earliest, depart[q.k] - q.dur * tw.early[q.k]); // leaves earlier, moves slower
      }
      clock = a;
    }
  };

  // ---------- high paths (fly, crane) ----------
  const leaveOf = (k: string) => (travel[k] === 'fly' ? kickT[k] : depart[k] ?? Infinity);
  // repair waits (tw.after): a block's leave = its departure (a core: its settle start), arrive = its arrival (a core:
  // settled); values of the pass before (the schedule runs a few passes)
  const evTime = (w: Wait) => {
    if (travel[w.y] === 'core') { const st = settles.get(unitOf[w.y]); return st ? (w.ev === 'leave' ? st.t0 : st.t1) : -Infinity; }
    return (w.ev === 'leave' ? depart[w.y] : arrive[w.y]) ?? -Infinity;
  };
  const waitOf = (k: string) => Math.max(-Infinity, ...[...(tw.after[k] ?? []), ...(autoAfter[k] ?? [])].filter((w) => w.ev !== 'land').map((w) => evTime(w) + w.gap));
  let lockAt0: Record<string, number> = { [spine]: spineRise[1] };
  // a high path clears everything under its xz footprint: the whole lying form and everything parked
  const tall = [...keys.map((k) => ({ key: k, box: lyBox[k] })), ...parked.map((q) => ({ key: q.key, box: q.box }))];
  const clearHeight = (k: string, A: Pose, B: Pose, dA = 0, dB: Vec3 = [0, 0, 0]) => {
    const pa = boxOf(piece(k), A), pb = boxOf(piece(k), B), half = len(obbsOf(piece(k), B)[0].h);
    const u = unionBox([pa, pb, moveBox(pa, [dA, 0, 0]), moveBox(pb, dB)]);
    const fp: Box = { min: [u.min[0] - 0.5, -1, u.min[2] - 0.5], max: [u.max[0] + 0.5, 1e3, u.max[2] + 0.5] };
    let top = Math.max(A.pos[1], B.pos[1]);
    for (const q of tall) if (q.key !== k && hit(q.box, fp)) top = Math.max(top, q.box.max[1] + half + 0.5);
    return top + (tw.high[k] ?? 0);
  };
  // what stands where while module k moves: sockets filled before it, cores, and anything still parked
  const presentFor = (k: string, at = depart[k]): Box[] => {
    const out: Box[] = [];
    for (const j of keys) if (j !== k && (travel[j] === 'core' || arrive[j] < arrive[k] - 1e-9)) out.push(lyBox[j]);
    for (const q of parked) if (q.key !== k && (travel[q.key] === 'core' ? (lockAt0[q.key] ?? 0) > at : leaveOf(q.key) > at)) out.push(q.box);
    return out;
  };
  /** What stands at a high move's start, and where it comes down (at its descent). */
  const presentAB = (k: string): [Box[], Box[]] => [presentFor(k), presentFor(k, arrive[k] - (lowerDur[k] ?? 0))];
  /** Sideways clearance (signed, along X away from the spine axis) needed before going straight up from pose P. */
  const sideClear = (k: string, P: Pose, present: Box[]) => {
    const b = boxOf(piece(k), P), col: Box = { min: b.min, max: [b.max[0], 1e3, b.max[2]] };
    const block = present.filter((q) => hit(q, col, -0.15) && q.min[1] > b.min[1] + 0.3);
    if (!block.length) return 0;
    const side = Math.abs(P.pos[0] - sc[0]) < 0.5 ? (P.pos[0] >= sc[0] ? 1 : -1) : Math.sign(P.pos[0] - sc[0]);
    const edge = side > 0 ? Math.max(...block.map((q) => q.max[0])) - b.min[0] : b.max[0] - Math.min(...block.map((q) => q.min[0]));
    return side * (edge + 0.8);
  };
  /** Up from A, across at height H, down onto B, like a crane: hoist, slew, lower. An end with something standing over
   *  it slides out sideways first (dA, dB along X). Eased over the whole path; turns only while it is up high. */
  const overPath = (A: Pose, B: Pose, H: number, dA = 0, dB: Vec3 = [0, 0, 0]) => {
    const pts: Vec3[] = [A.pos];
    if (dA) pts.push([A.pos[0] + dA, A.pos[1], A.pos[2]]);
    pts.push([A.pos[0] + dA, H, A.pos[2]]);
    const i0 = pts.length - 1;
    pts.push([B.pos[0] + dB[0], H, B.pos[2] + dB[2]]);
    const i1 = pts.length - 1;
    if (dB[0] || dB[2]) pts.push([B.pos[0] + dB[0], B.pos[1], B.pos[2] + dB[2]]);
    pts.push(B.pos);
    /** Along pts[a..b], eased over its own length, turning from A.m to B.m over the slew (pts[i0..i1]). */
    const mover = (a: number, b: number) => {
      const cum = [0];
      for (let i = a + 1; i <= b; i++) cum.push(cum[cum.length - 1] + len(sub(pts[i], pts[i - 1])));
      const L = cum[cum.length - 1] || 1, r0 = cum[Math.max(0, i0 - a)] / L, r1 = cum[Math.min(b, i1) - a] / L;
      const end: Pose = b === pts.length - 1 ? B : { pos: pts[b], m: b <= i0 ? A.m : B.m };
      return { L, f: (v: number): Pose => {
        const s = smoother(v); if (s >= 1) return end;
        const d = s * L; let i = 1; while (i < cum.length - 1 && cum[i] < d) i++;
        const f = (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
        return { pos: lerp3(pts[a + i - 1], pts[a + i], clamp01(f)), m: b <= i0 ? A.m : slerpM(A.m, B.m, smooth((s - r0) / ((r1 - r0) || 1))) };
      } };
    };
    return { whole: mover(0, pts.length - 1), hoist: mover(0, i0), rest: mover(i0, pts.length - 1), column: [pts[i1][0], pts[i1][2]] as [number, number] };
  };
  /** fly: up out of the cloud, across, down (slides in sideways when something is over its socket); crane: hoist,
   *  slew high, lower, turning only while it is up; swings out first when something is over it. */
  /** Where a high path comes down when its socket is overhung: out on a clear side (x away from the spine axis first,
   *  then the others by slide length; tw.side picks another), far enough to come straight down, then it slides in at
   *  socket height (the slide clear of everything present but what touches the socket). */
  // a standing build: where each crane piece is held up high (over its vehicle spot, swung out sideways first when
  // something is over it), as a column (for the pace in progress: departures as scheduled so far)
  const craneColsNow = () => (stand ? order.filter((q) => travel[q] === 'crane').map((q) => {
    const P0 = stagedPose(q), b = boxOf(piece(q), P0), dA = depart[q] !== undefined ? sideClear(q, P0, presentFor(q)) : 0, u = unionBox([b, moveBox(b, [dA, 0, 0])]);
    return { key: q, box: { min: u.min, max: [u.max[0], 1e3, u.max[2]] as Vec3 } };
  }) : []);
  const endSlide = (k: string, P: Pose, present: Box[]): Vec3 => {
    const b = boxOf(piece(k), P), col: Box = { min: b.min, max: [b.max[0], 1e3, b.max[2]] };
    const block = present.filter((q) => hit(q, col, -0.15) && q.min[1] > b.min[1] + 0.3);
    if (!block.length) return [0, 0, 0];
    const side = Math.abs(P.pos[0] - sc[0]) < 0.5 ? (P.pos[0] >= sc[0] ? 1 : -1) : Math.sign(P.pos[0] - sc[0]);
    const near = present.filter((q) => !hit(q, b, -0.05));
    const cands: { d: Vec3; n: number }[] = [];
    for (const [ax, sg] of [[0, side], [2, 1], [2, -1], [0, -side]] as [number, number][]) {
      const edge = sg > 0 ? Math.max(...block.map((q) => q.max[ax])) - b.min[ax] : b.max[ax] - Math.min(...block.map((q) => q.min[ax]));
      const d: Vec3 = [0, 0, 0]; d[ax] = sg * (edge + 0.8);
      let ok = true;
      for (let i = 0; i < 8 && ok; i++) if (near.some((q) => hit(q, moveBox(b, scale(d, 1 - i / 8)), -0.05))) ok = false;
      // a standing build: it also has to come straight down there, so the column over the slide's start is clear too
      // (and clear of where the crane pieces are held up high, over their vehicle spots, until they swing in)
      if (ok && stand) { const s0 = moveBox(b, d), col: Box = { min: s0.min, max: [s0.max[0], 1e3, s0.max[2]] }; if (present.some((q) => hit(q, col, -0.05)) || craneColsNow().some((q) => q.key !== k && hit(q.box, col, 0.3))) ok = false; }
      if (ok) cands.push({ d, n: edge + 0.8 });
    }
    if (!cands.length) return [sideClear(k, P, present), 0, 0];
    const rest = cands.slice(1).sort((x, y) => x.n - y.n), list = [cands[0], ...rest];
    return list[Math.min(tw.side[k] ?? 0, list.length - 1)].d;
  };
  // a high move: fly = one path (from its hang spot in the cloud); crane = the hoist straight up (done as soon as the
  // piece may leave, then it is held up high) and the rest (slew, lower, slide in) timed to end in its slot
  interface High { dur: number; hoist: Timed | null; rest: Timed }
  const lowerDur: Record<string, number> = {}; // seconds a high move spends coming down (and sliding in)
  const highMove = (k: string, A: Pose, present: Box[], presentB = present): High => {
    const L = lying[k], fly = travel[k] === 'fly';
    const dA = fly ? 0 : sideClear(k, A, present), dB = endSlide(k, L, presentB);
    const op = overPath(A, L, clearHeight(k, A, L, dA, dB), dA, dB);
    const spec = fly ? TIME.fly : TIME.crane, cap = fly ? CAP.fly : CAP.crane;
    const hoist = fly ? null : timed(op.hoist.f, (spec * op.hoist.L) / op.whole.L, cap);
    const rest = fly ? timed(op.whole.f, spec, cap) : timed(op.rest.f, (spec * op.rest.L) / op.whole.L, cap);
    let share = 0.4;
    for (let i = 0; i <= 64; i++) { const p = rest.f(i / 64).pos; if (Math.hypot(p[0] - op.column[0], p[2] - op.column[1]) < 0.05) { share = 1 - i / 64; break; } }
    lowerDur[k] = rest.dur * share;
    return { dur: (hoist?.dur ?? 0) + rest.dur, hoist, rest };
  };
  if (real) for (const k of order) if (travel[k] === 'fly' || travel[k] === 'crane') pathEstimate[k] = highMove(k, travel[k] === 'fly' ? cloud[k] : stagedPose(k), []).dur;

  // ---------- core settles ----------
  const blockersOf = (u: UnitW, ps: Pose, t: number) => parked.filter((q) => q.unit !== u.id && q.key !== spine && travel[q.key] !== 'core' && leaveOf(q.key) > t && pieceDepth(piece(q.key), q.pose, piece(u.core), ps) > 0.2);
  interface Settle { t0: number; t1: number; liftOff: number; pre?: Pose; t2?: number; same?: boolean; m1?: Timed; m2?: Timed }
  /** under: lift clear of the ground turning into the socket's attitude (m1) and hover there; once its chassis have
   *  driven out from under it, lower and slide in along the spine axis (m2). */
  const underPaths = (u: UnitW) => {
    const L = lying[u.core], S = compose(stagePose(u), u.local[u.core]);
    const h = obbsOf(piece(u.core), L)[0].h;
    let yc = Math.max(S.pos[1] + 0.3, Math.hypot(h[0], h[1], h[2]) * 0.9) + (tw.lift[u.core] ?? 0);
    // a standing build: the core lifts clear of the tops of its own chassis (0.3 m) before it turns, so a turn does not
    // sweep through the tracks or bogies still beside it
    const chTop = stand ? Math.max(-Infinity, ...u.chassis.filter((c) => travel[c] === 'drive').map((c) => boxOf(piece(c), compose(stagePose(u), u.local[c])).max[1])) : -Infinity;
    const lowC = (ps: Pose) => boxOf(piece(u.core), ps).min[1];
    if (stand && chTop > -Infinity) yc = Math.max(yc, yc + chTop + 0.3 - lowC({ pos: [S.pos[0], yc, S.pos[2]], m: S.m }), yc + chTop + 0.3 - lowC({ pos: [S.pos[0], yc, S.pos[2]], m: L.m }));
    const H: Pose = { pos: [S.pos[0], yc, S.pos[2]], m: L.m };
    const up = (v: number): Pose => {
      if (v >= 1) return H;
      // (a standing build: up first, then the turn at the top)
      const s = stand ? smooth(v / 0.55) : smooth(v);
      return { pos: [S.pos[0], S.pos[1] + (yc - S.pos[1]) * s, S.pos[2]], m: slerpM(S.m, L.m, stand ? smooth((v - 0.55) / 0.45) : s) };
    };
    const down = (v: number): Pose => {
      if (v >= 1) return L;
      if (v < 0.27) { const s = smooth(v / 0.27); return { pos: [S.pos[0], yc + (L.pos[1] - yc) * s, S.pos[2]], m: L.m }; }
      const s = smooth((v - 0.27) / 0.73); return { pos: [S.pos[0] + (L.pos[0] - S.pos[0]) * s, L.pos[1], S.pos[2] + (L.pos[2] - S.pos[2]) * s], m: L.m };
    };
    return { H, up, down };
  };
  // a core settles once its fly riders' kicks have ended (not just begun) and its repair waits are met
  const riderGone = (u: UnitW) => Math.max(-Infinity, ...u.riders.map((q) => (travel[q] === 'fly' ? kickEnd[q] : leaveOf(q))));
  const lift = (u: UnitW) => tw.lift[u.core] ?? 0;
  /** Where a chassis piece goes when it leaves (a drive piece: its ground leg; anything else: straight up). */
  const leaveRegion = (c: string): Box => {
    const p = stagedPose(c), b = boxOf(piece(c), p);
    if (travel[c] === 'drive') { const g = groundBase(c); return unionBox([b, moveBox(b, sub(g, p.pos))]); }
    return { min: b.min, max: [b.max[0], 1e3, b.max[2]] };
  };
  /** When chassis piece c may leave: once its core has lifted off and the core's settle path stays clear of where c goes. */
  const chassisLeave = (u: UnitW, c: string) => {
    const st = settles.get(u.id)!;
    if (travel[c] === 'fly' || !st.m1) return st.liftOff;
    const R = leaveRegion(c), segsOf: [number, Timed][] = [[st.t0, st.m1]];
    if (st.m2 && !axial(u)) segsOf.push([st.t2!, st.m2]);
    let clear = st.liftOff;
    for (const [t0, m] of segsOf) for (let i = 0; i <= 32; i++) {
      const uu = i / 32;
      if (hit(boxOf(piece(u.core), m.f(uu)), R, 0.3)) clear = Math.max(clear, t0 + m.dur * Math.min(1, uu + 1 / 32));
    }
    return clear;
  };
  /** under: when every chassis piece has driven out of the core's lowering and slide path. */
  const chassisOut = (u: UnitW, sweep: Box) => {
    let t = -Infinity;
    for (const c of u.chassis) {
      if (travel[c] === 'fly') { t = Math.max(t, kickEnd[c]); continue; }
      if (depart[c] === undefined) continue;
      const A = stagedPose(c), g = travel[c] === 'drive' ? groundLeg(c, A) : null;
      if (!g) { t = Math.max(t, depart[c] + 0.5); continue; }
      const gd = groundDur[c] ?? g.dur;
      let last = depart[c];
      for (let i = 0; i <= 32; i++) if (hit(boxOf(piece(c), g.f(i / 32)), sweep, 0.3)) last = depart[c] + gd * Math.min(1, (i + 1) / 32);
      t = Math.max(t, last);
    }
    return t;
  };
  const settleOf = (u: UnitW): Settle => {
    const L = lying[u.core], riderLeave = riderGone(u), early = waitOf(u.core);
    if (u.rel === 'flyer') {
      let ts = Math.max(riderLeave + 0.15, early);
      for (const q of blockersOf(u, L, ts)) ts = Math.max(ts, leaveOf(q.key) + 0.15);
      // landed on the ground beside the build: straight up over everything, across, down onto its socket
      if (u.land!.pos[1] < L.pos[1] - 1) {
        const top = Math.max(...keys.map((k) => lyBox[k].max[1])) + 1.5 + lift(u);
        const pts: Vec3[] = [u.land!.pos, [u.land!.pos[0], top, u.land!.pos[2]], [L.pos[0], top, L.pos[2]], L.pos];
        const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + len(sub(pts[i], pts[i - 1])));
        const Lt = cum[cum.length - 1], r0 = cum[1] / Lt, r1 = cum[2] / Lt;
        const m1 = timed((v) => {
          const s = smoother(v); if (s >= 1) return L;
          const d = s * Lt; let i = 1; while (i < pts.length - 1 && cum[i] < d) i++;
          return { pos: lerp3(pts[i - 1], pts[i], clamp01((d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1))), m: slerpM(u.land!.m, L.m, smooth((s - r0) / ((r1 - r0) || 1))) };
        }, 1.1, CAP.dock);
        return { t0: ts, t1: ts + m1.dur, liftOff: ts, m1 };
      }
      const m1 = timed(arc(u.land!, L, 0.6 + lift(u)), 0.55, CAP.dock);
      return { t0: ts, t1: ts + m1.dur, liftOff: ts, m1 };
    }
    if (axial(u)) {
      // waits until nothing parked is left in its slide path (the spine's own chassis, for one)
      const S = compose(stagePose(u), u.local[u.core]), P = underPaths(u);
      const sweep = unionBox([lyBox[u.core], moveBox(lyBox[u.core], [S.pos[0] - L.pos[0], 0, S.pos[2] - L.pos[2]]), boxOf(piece(u.core), P.H)]);
      // a standing build: the lift happens at its own parking spot, so only the slide waits for what is in its path
      // (blocks parked in it, the cores ahead of it on the axis: autoAfter)
      const own = stand ? Math.max(-Infinity, ...(tw.after[u.core] ?? []).filter((w) => w.ev !== 'land').map((w) => evTime(w) + w.gap)) : early;
      let ts = Math.max(Math.max(Te, riderLeave) + 0.15, own), slideAt = stand ? early : -Infinity;
      for (const q of parked) if (q.unit !== u.id && q.key !== spine && travel[q.key] !== 'core' && hit(q.box, sweep, -0.2)) {
        if (stand) slideAt = Math.max(slideAt, leaveOf(q.key) + 0.3); else ts = Math.max(ts, leaveOf(q.key) + 0.3);
      }
      const m1 = timed(P.up, TIME.underSettle * 0.4, CAP.dock), m2 = timed(P.down, TIME.underSettle * 0.6, CAP.dock);
      const t2 = Math.max(ts + m1.dur + 0.05, chassisOut(u, sweep) + 0.1, slideAt);
      return { t0: ts, t1: t2 + m2.dur, liftOff: ts + m1.dur, pre: P.H, t2, m1, m2 };
    }
    if (u.rel === 'over') {
      const D = u.dock!, [d0, d1] = dockT[u.id];
      if (len(sub(D.pos, L.pos)) < 1e-6 && D.m.every((v, i) => Math.abs(v - L.m[i]) < 1e-9)) return { t0: d1, t1: d1, liftOff: d0, same: true };
      // (a standing build: a hopping or craned rider only has to be off the core, not at its socket: its socket may lie
      // where the core waits, as the four-legged tail boom's does behind the Ladon core)
      const ts = Math.max(d1 + 0.1, early, ...u.riders.map((k) => (travel[k] === 'fly' ? kickEnd[k] + 0.05 : stand ? leaveOf(k) + 0.35 : (arrive[k] ?? 0) + 0.05)));
      // a twist in place on the spine: up, turn, down (higher when the turn would sweep into a neighbour)
      const h = 0.8 + lift(u);
      const m1 = timed((v) => {
        const s = smoother(v); if (s >= 1) return L;
        const y = h * (smooth(s / 0.3) - smooth((s - 0.7) / 0.3)), g = smooth((s - 0.2) / 0.6);
        return { pos: add(lerp3(D.pos, L.pos, g), [0, y, 0]), m: slerpM(D.m, L.m, g) };
      }, TIME.settle, CAP.dock);
      return { t0: ts, t1: ts + m1.dur, liftOff: d0, m1 };
    }
    // beside: lifts off its chassis once its riders are gone; waits on a pre-dock (clear of every other core, the
    // spine's included) while spine modules block the socket
    let ts1 = Math.max(Math.max(Te, riderLeave) + 0.12, early);
    for (const q of blockersOf(u, L, ts1)) if (travel[q.key] === 'fly' && leaveOf(q.key) <= ts1 + 0.6) ts1 = Math.max(ts1, leaveOf(q.key) + 0.12); // light ones leave soon: wait
    const coreDocks = units.filter((o) => o !== u).map((o) => ({ p: piece(o.core), ps: lying[o.core] }));
    let pre: Pose = L;
    for (const s of OFFS) {
      const p: Pose = { pos: add(L.pos, scale(axis, s)), m: L.m };
      if (!blockersOf(u, p, ts1).length && coreDocks.every((c) => pieceDepth(c.p, c.ps, piece(u.core), p) <= 0.2)) { pre = p; break; }
    }
    const S = compose(stagePose(u), u.local[u.core]), m1 = timed(arc(S, pre, 1.5 + lift(u)), TIME.settle, CAP.dock);
    const liftOff = ts1 + (real ? m1.dur * m1.u(0.4) : 0.2);
    if (pre === L) return { t0: ts1, t1: ts1 + m1.dur, liftOff, m1 };
    let ts2 = ts1 + m1.dur + 0.05;
    for (const q of blockersOf(u, L, ts1)) ts2 = Math.max(ts2, leaveOf(q.key) + 0.15);
    const m2 = timed(arc(pre, L, 0, smooth), TIME.settle, CAP.dock);
    return { t0: ts1, t1: ts2 + m2.dur, liftOff, pre, t2: ts2, m1, m2 };
  };
  let settles = new Map<string, Settle>();
  // the schedule, the cores' settles and the chassis departures depend on each other: a few passes
  /** The last leg of a module's trip that is already at its socket's side (a hop's slide in, a high move's lowering and
   *  slide in): an arrival wait (arriveAfter) holds from the start of it, so it does not land in a core's slide path. */
  const lastLeg = (k: string) => (travel[k] === 'hop' ? slideMove(k)?.dur ?? 0 : travel[k] === 'fly' || travel[k] === 'crane' ? lowerDur[k] ?? 0 : 0);
  const arrivalsHold = () => Object.keys(arriveAfter).every((k) => arriveAfter[k].every((w) => arrive[k] >= evTime(w) + w.gap + lastLeg(k) - 1e-6));
  const runSchedule = () => {
    let extra: Record<string, number> = {};
    for (let pass = 0; pass < (stand ? 10 : 4); pass++) {
      if (stand && pass >= 4 && arrivalsHold()) break;
      scheduleAll(extra);
      settles = new Map(others.map((u) => [u.id, settleOf(u)]));
      lockAt0 = { [spine]: spineRise[1] };
      for (const u of others) lockAt0[u.core] = settles.get(u.id)!.t1;
      extra = {};
      for (const u of others) for (const c of u.chassis) extra[c] = chassisLeave(u, c); // chassis leave once their core is clear
    }
  };
  runSchedule();
  // pace 'real': a high path depends on what stands where (its side clearances), which depends on the schedule; a
  // path that needs longer than its slot gets that much more time, then the run is scheduled again (same order)
  if (real) for (let it = 0; it < 8; it++) {
    let grew = false;
    for (const k of order) if (travel[k] === 'fly' || travel[k] === 'crane') {
      const d = highMove(k, travel[k] === 'fly' ? hangOf[k](depart[k]) : stagedPose(k), ...presentAB(k)).dur;
      if (d > arrive[k] - depart[k] + 1e-6) { need[k] = d * 1.02; grew = true; }
    }
    if (!grew) break;
    runSchedule();
  }
  const settleSpans: Record<string, [number, number]> = {};
  for (const u of others) {
    const st = settles.get(u.id)!, L = lying[u.core];
    settleSpans[u.id] = [st.t0, st.t1];
    if (st.same) { segs[u.core].pop(); hold(u.core, st.t1, 'locked', L); continue; }
    if (u.rel === 'beside' || axial(u)) {
      const ta = st.t0 + st.m1!.dur;
      seg(u.core, st.t0, ta, 'moving', st.m1!.f);
      moves.push({ mode: 'dock', key: u.core, keys: [u.core], t0: st.t0, t1: ta });
      if (st.pre) {
        hold(u.core, ta, 'cluster', st.pre);
        seg(u.core, st.t2!, st.t1, 'moving', st.m2!.f);
        moves.push({ mode: 'dock', key: u.core, keys: [u.core], t0: st.t2!, t1: st.t1 });
      }
    } else {
      seg(u.core, st.t0, st.t1, 'moving', st.m1!.f);
      moves.push({ mode: 'dock', key: u.core, keys: [u.core], t0: st.t0, t1: st.t1 });
    }
    hold(u.core, st.t1, 'locked', L);
  }

  // ---------- module segments ----------
  const cranes: (Span & { carrier: string })[] = [], hops: (Span & { from: Vec3; g: number })[] = [];
  const jackAt: Record<string, number> = {};
  for (const k of modules) {
    const pd = preDepart(k), L = lying[k], tr = travel[k];
    segs[k].push({ t0: 0, state: 'vehicle', f: pd });
    let from = (t: number) => pd(t);
    if (tr === 'fly') {
      seg(k, kickT[k], kickEnd[k], 'burst', kickMove[k].f);
      segs[k].push({ t0: kickEnd[k], state: 'burst', f: hangOf[k] });
      from = hangOf[k];
    }
    const t0 = depart[k], t1 = arrive[k]; let A = from(t0);
    if (tr === 'fly' || tr === 'crane') {
      const hm = highMove(k, A, ...presentAB(k));
      if (hm.hoist) {
        const th = Math.min(t0 + hm.hoist.dur, t1 - hm.rest.dur), tr0 = t1 - hm.rest.dur;
        seg(k, t0, th, 'moving', hm.hoist.f);
        if (tr0 > th + 1e-9) hold(k, th, 'moving', hm.hoist.f(1));
        seg(k, tr0, t1, 'moving', hm.rest.f);
        moves.push({ mode: tr, key: k, keys: [k], t0, t1: th }, { mode: tr, key: k, keys: [k], t0: tr0, t1 });
      } else {
        seg(k, t0, t1, 'moving', hm.rest.f);
        moves.push({ mode: tr, key: k, keys: [k], t0, t1 });
      }
      if (tr === 'crane') cranes.push({ key: k, t0, t1, carrier: carrier });
    } else if (tr === 'hop') {
      // one ballistic arc onto the socket, or onto the spot beside it and then the slide in (a standing build: after a
      // jack straight up clear of its neighbour, when it starts beside one)
      const lm = liftMove(k, A), th = lm ? t0 + lm.dur : t0, A0 = A;
      if (lm) { seg(k, t0, th, 'moving', lm.f); moves.push({ mode: 'jack', key: k, keys: [k], t0, t1: th }); A = lm.f(1); }
      const hgt = hopHeight(k, A), sl = slideMove(k), tl = sl ? t1 - sl.dur : t1;
      const B: Pose = sl ? sl.f(0) : L, A1 = A;
      seg(k, th, tl, 'moving', (v) => {
        if (v >= 1) return B;
        const y = A1.pos[1] + (B.pos[1] - A1.pos[1]) * v + 4 * hgt * v * (1 - v);
        return { pos: [A1.pos[0] + (B.pos[0] - A1.pos[0]) * v, y, A1.pos[2] + (B.pos[2] - A1.pos[2]) * v], m: slerpM(A1.m, L.m, smooth((v - 0.35) / 0.45)) };
      });
      hops.push({ key: k, t0: th, t1: tl, from: lm ? A0.pos : A1.pos, g: (8 * hgt) / (tl - th) ** 2 });
      moves.push({ mode: 'hop', key: k, keys: [k], t0: th, t1: tl });
      if (sl) { seg(k, tl, t1, 'moving', sl.f); moves.push({ mode: 'jack', key: k, keys: [k], t0: tl, t1 }); }
    } else if (tr === 'drive') {
      const tg = t1 - dockDur[k], gl = groundLeg(k, A), te = outFirst.has(k) || (tw.early[k] ?? 0) > 0 ? Math.min(tg, t0 + groundDur[k]) : tg;
      seg(k, t0, te, 'moving', gl.f);
      if (te < tg - 1e-9) hold(k, te, 'moving', gl.f(1));
      seg(k, tg, t1, 'moving', jackOf(k).f);
      jackAt[k] = tg;
      moves.push({ mode: 'drive', key: k, keys: [k], t0, t1: te }, { mode: 'jack', key: k, keys: [k], t0: tg, t1 });
    }
    hold(k, t1, 'locked', L);
  }

  // ---------- knees: a block whose socket bends its middle joint straightens nowhere else; it bends from 0 (its vehicle)
  // to its socket's knee over its last move (a drive piece over its jack, any other over its whole trip) ----------
  const kneeSpan: Record<string, [number, number, number]> = {};
  for (const k of modules) {
    const K = endOf[k].knee;
    if (!K) continue;
    const b0 = travel[k] === 'drive' ? jackAt[k] : depart[k], b1 = arrive[k];
    kneeSpan[k] = [b0, b1, K];
  }
  // a drive piece bends as it rises in its jack (knee in step with its height, so the bending half clears the ground);
  // any other over its whole trip
  const kneeAt = (k: string, t: number): number => {
    const q = kneeSpan[k];
    if (t <= q[0]) return 0;
    if (t >= q[1]) return q[2];
    if (travel[k] === 'drive') {
      const y0 = evalSegs(k, q[0]).p.pos[1], y1 = lying[k].pos[1], p = evalSegs(k, t).p;
      if (y1 - y0 > 0.3) {
        // in step with the height, and never so far that the bending half goes below the ground
        let hi = q[2] * clamp01((p.pos[1] - y0) / (y1 - y0));
        const low = (kn: number) => lowestOf(piece(k), { pos: p.pos, m: p.m, knee: kn });
        if (hi !== 0 && low(hi) < 0) { let lo = 0; for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (low(mid) >= 0) lo = mid; else hi = mid; } hi = lo; }
        return hi;
      }
    }
    return q[2] * smooth((t - q[0]) / (q[1] - q[0]));
  };

  // ---------- beats ----------
  const lockAt: Record<string, number> = {};
  for (const k of modules) lockAt[k] = arrive[k];
  lockAt[spine] = spineRise[1];
  for (const u of others) lockAt[u.core] = settleSpans[u.id][1];
  const lockStart = Math.max(...Object.values(lockAt)) + 0.1;
  // RISE: a turn about the feet; pace 'real' times it so the fastest block stays under CAP.rise
  let riseDur = stand ? TIME.standRise : TIME.rise, riseV: (u: number) => number = smoother;
  if (real && tilt) {
    const pc = pacer((v) => { const d = tilt * (1 - v), lf = liftAt(d); return { p: keys.map((k) => turn(d, lf, endOf[k]).pos) }; });
    riseDur = Math.max(TIME.rise, (PEAK * pc.L) / CAP.rise); riseV = pc.v;
  }
  const riseAt = lockStart + TIME.lock, total = riseAt + riseDur;
  moves.push({ mode: 'rise', key: keys[0], keys, t0: riseAt, t1: total });
  const beats: Beat[] = [
    { name: 'CALL', start: 0, end: TIME.call }, { name: 'CLUSTER', start: TIME.call, end: Te },
    { name: 'BURST', start: Te, end: Te + burstLen }, { name: 'BUILD', start: Te + burstLen, end: lockStart },
    { name: 'LOCK', start: lockStart, end: riseAt }, { name: 'RISE', start: riseAt, end: total },
  ];
  const beatAt = (t: number): BeatName => { for (let i = beats.length - 1; i >= 0; i--) if (t >= beats[i].start) return beats[i].name; return 'CALL'; };
  const riseDeg = (t: number) => (t <= riseAt ? tilt : t >= total ? 0 : tilt * (1 - riseV((t - riseAt) / riseDur)));
  const clampT = (t: number) => Math.min(total, Math.max(0, Number.isFinite(t) ? t : 0));
  const poseAt = (k: string, t: number, rise?: { deg: number; lift: number }): PoseOut => {
    t = clampT(t);
    const beat = beatAt(t);
    if (t >= riseAt) {
      const r = rise ?? { deg: riseDeg(t), lift: liftAt(riseDeg(t)) }, p = turn(r.deg, r.lift, endOf[k]), o: PoseOut = { pos: p.pos, m: p.m, beat, state: 'locked' };
      if (p.knee) o.knee = p.knee;
      return o;
    }
    const e = evalSegs(k, t), o: PoseOut = { pos: e.p.pos, m: e.p.m, beat, state: e.s };
    if (kneeSpan[k]) o.knee = e.p.knee !== undefined ? e.p.knee : kneeAt(k, t); // a root-first jack carries its own knee
    return o;
  };

  // ---------- outputs ----------
  const arrivals: Arrival[] = order.map((k) => ({ key: k, t: arrive[k], depart: depart[k], stage: stageOf(k), travel: travel[k], height: height(k), step: stepOf[k] })).sort((a, b) => a.t - b.t || oIx[a.key] - oIx[b.key]);
  const leaveAt: Record<string, number> = {};
  for (const k of modules) leaveAt[k] = travel[k] === 'fly' ? kickT[k] : depart[k];
  const links = others.filter((u) => lockAt[u.core] > u.lockT + 1e-6).map((u) => ({ key: u.core, t0: u.lockT, t1: lockAt[u.core], core: spine }));
  const frame: Vec3[] = [];
  const addBox = (b: Box) => { for (let i = 0; i < 8; i++) frame.push([i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]); };
  for (const u of units) { addBox(unionBox(unitBoxes(u, u.start.pos, u.start.yaw))); addBox(unionBox(unitBoxes(u, u.stage.pos, u.stage.yaw))); }
  addBox(unionBox(keys.map((k) => boxOf(piece(k), endOf[k])))); addBox(allLy);
  for (const k in cloud) addBox(boxOf(piece(k), cloud[k]));
  const unitsOut: UnitInfo[] = units.map((u) => ({ id: u.id, core: u.core, keys: u.keys, rel: u.rel, riders: u.riders, chassis: u.chassis, start: u.start, stage: u.stage, driveT: u.driveT, lockT: u.lockT }));
  const { g: capG, ...capsOut } = CAP;
  return {
    pace, speed: k > 0 ? k : null, caps: real ? capsOut : NO_CAPS, g: real ? capG : null, target: target ?? null, tweaks: cloneTweaks(tw), repairs: 0, kicks,
    piece: Object.fromEntries(keys.map((q) => [q, piece(q)])), local: Object.fromEntries(input.pieces.map((p) => [p.key, p.local])),
    total, beats, keys, spine, lie, tilt, stages, travel, unitOf, units: unitsOut, lying, end: endOf, order, arrivals, lockAt, leaveAt, cranes, hops, links, frame, standLow, riseAt,
    moves, jackAt,
    pose: (k, t) => poseAt(k, t),
    poses: (t) => {
      t = clampT(t);
      const r = t >= riseAt ? { deg: riseDeg(t), lift: liftAt(riseDeg(t)) } : undefined;
      return new Map(keys.map((k) => [k, poseAt(k, t, r)]));
    },
    beatAt, riseDeg,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Peak speeds: every timed move sampled (n steps), speed of each block centre it moves
// ---------------------------------------------------------------------------------------------------------------
export interface PeakSpeed { peak: number; key: string; t: number; cap: number | null; moves: number }
export interface PeakReport { modes: Record<MoveMode, PeakSpeed>; hopG: number; total: number; pace: Pace }
export function peakSpeeds(plan: Plan, n = 240): PeakReport {
  const modes = Object.fromEntries(MOVE_MODES.map((m) => [m, { peak: 0, key: '', t: 0, cap: plan.caps[m], moves: 0 }])) as Record<MoveMode, PeakSpeed>;
  for (const mv of plan.moves) {
    const dt = (mv.t1 - mv.t0) / n, r = modes[mv.mode];
    if (!(dt > 0)) continue;
    r.moves++;
    for (const k of mv.keys) {
      let prev = plan.pose(k, mv.t0).pos;
      for (let i = 1; i <= n; i++) {
        const t = mv.t0 + i * dt, p = plan.pose(k, t).pos, v = len(sub(p, prev)) / dt;
        if (v > r.peak) { r.peak = v; r.key = k; r.t = t - dt / 2; }
        prev = p;
      }
    }
  }
  return { modes, hopG: Math.max(0, ...plan.hops.map((h) => h.g)), total: plan.total, pace: plan.pace };
}

// ---------------------------------------------------------------------------------------------------------------
// BUILD pacing: how long the build goes without an arrival, and without anything but jacks moving
// ---------------------------------------------------------------------------------------------------------------
export interface Pacing {
  gap: number; gapAt: number;          // longest time in BUILD between two arrivals (modules and cores reaching their sockets)
  jackOnly: number; jackOnlyAt: number; // longest stretch in BUILD with no move under way but jacks (or nothing at all)
}
export function pacing(plan: Plan): Pacing {
  const b = plan.beats.find((x) => x.name === 'BUILD')!;
  const ev = [...plan.arrivals.map((a) => a.t), ...plan.units.filter((u) => u.core !== plan.spine).map((u) => plan.lockAt[u.core])]
    .filter((t) => t >= b.start - 1e-9 && t <= b.end + 1e-9).sort((x, y) => x - y);
  let gap = 0, gapAt = b.start;
  for (let i = 1; i < ev.length; i++) if (ev[i] - ev[i - 1] > gap) { gap = ev[i] - ev[i - 1]; gapAt = ev[i - 1]; }
  const busy = plan.moves.filter((m) => m.mode !== 'jack' && m.t1 > b.start && m.t0 < b.end).map((m) => [Math.max(b.start, m.t0), Math.min(b.end, m.t1)]).sort((x, y) => x[0] - y[0]);
  let cur = b.start, jackOnly = 0, jackOnlyAt = b.start;
  for (const [s, e] of busy) { if (s - cur > jackOnly) { jackOnly = s - cur; jackOnlyAt = cur; } cur = Math.max(cur, e); }
  if (b.end - cur > jackOnly) { jackOnly = b.end - cur; jackOnlyAt = cur; }
  return { gap, gapAt, jackOnly, jackOnlyAt };
}

// ---------------------------------------------------------------------------------------------------------------
// Block clashes: every block against every other block over the whole run (oriented sub-boxes, separating axes)
// ---------------------------------------------------------------------------------------------------------------
/** One clash: two blocks inside each other by more than CLASH.ignore beyond any intended contact, over [t0, t1]. */
export interface Clash { a: string; b: string; depth: number; t: number; t0: number; t1: number; dur: number; deep: number }
export interface ClashReport { clashes: Clash[]; worst: Clash | null; ok: boolean; samples: number; rate: number; until: number }
/** ignore: depth (m) not counted; fail: depth that fails the check when it lasts longer than failDur (s). */
export const CLASH = { ignore: 0.25, fail: 0.5, failDur: 0.2, rate: 50 };
/**
 * Intended contacts are measured from the two rest forms a pair shares: the vehicle (both blocks of one machine) and the
 * lying build (every pair). With d = their depth in that form and r = how far their relative pose is from that form
 * (relative offset + the smaller block's half-diagonal x relative turn), d - r of depth is expected: a module riding
 * on its core (r = 0), two socket neighbours touching at lock (r -> 0), a block easing off its vehicle. The clash depth
 * is the SAT depth (largest over the two blocks' sub-boxes) less the most that either form explains. Sampled at
 * `rate` per second from 0 to LOCK (from LOCK on every block sits in its socket).
 */
export function clashScan(plan: Plan, rate = CLASH.rate): ClashReport {
  const K = plan.keys, n = K.length, P = K.map((k) => plan.piece[k]);
  const clashAt = clashModel((k) => plan.piece[k], plan.lying, plan.local, plan.unitOf);
  const until = plan.beats.find((b) => b.name === 'LOCK')!.start, N = Math.max(2, Math.ceil(until * rate) + 1), dt = until / (N - 1);
  const open = new Map<number, Clash>(), done: Clash[] = [];
  const deepRun = new Map<number, number>(); // pair -> start of the current run deeper than CLASH.fail
  for (let s = 0; s < N; s++) {
    const t = s * dt, ps = plan.poses(t);
    const poses = K.map((k) => ps.get(k)!), ob = K.map((k, i) => obbsOf(P[i], poses[i])), bx = ob.map((o) => unionBox(o.map(boxOfObb)));
    const seen = new Set<number>();
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (!hit(bx[i], bx[j], 0)) continue;
      const c = clashAt(K[i], poses[i], K[j], poses[j], ob[i], ob[j]);
      if (!(c > CLASH.ignore)) continue;
      const pi = i * n + j;
      seen.add(pi);
      let cl = open.get(pi);
      if (!cl) { cl = { a: K[i], b: K[j], depth: 0, t, t0: t, t1: t, dur: 0, deep: 0 }; open.set(pi, cl); }
      cl.t1 = t; cl.dur = cl.t1 - cl.t0 + dt;
      if (c > cl.depth) { cl.depth = c; cl.t = t; }
      if (c > CLASH.fail) { const r0 = deepRun.get(pi) ?? t; deepRun.set(pi, r0); cl.deep = Math.max(cl.deep, t - r0 + dt); } else deepRun.delete(pi);
    }
    for (const [pi, cl] of open) if (!seen.has(pi)) { done.push(cl); open.delete(pi); deepRun.delete(pi); }
  }
  done.push(...open.values());
  done.sort((x, y) => y.depth - x.depth);
  return { clashes: done, worst: done[0] ?? null, ok: done.every((c) => c.deep <= CLASH.failDur + 1e-9), samples: N, rate, until };
}
/** Strict clip readout for the BUILD beat (the slice's check): the clash measure of clashScan (SAT depth less intended
 *  contact) between every two blocks at every sample in BUILD, with no time allowance. depth/a/b/t = the deepest; pairs
 *  = every pair deeper than `limit` at some sample (its deepest depth, when, and how long it stays over the limit), deepest
 *  first; ok when there is none. Sampled at `rate` per second over [BUILD start, BUILD end]: 1000 by default, so a block
 *  flying at game pace (up to about 77 m/s) moves under 0.08 m between two samples; at 50 per second (the clash check's
 *  rate) a fly-by deeper than 0.2 m for under 0.02 s went unseen. */
export interface BuildClip { depth: number; a: string; b: string; t: number; limit: number; ok: boolean; samples: number; pairs: Clash[] }
export const BUILD_CLIP = { limit: 0.2, rate: 1000 };
export function buildClip(plan: Plan, limit = BUILD_CLIP.limit, rate = BUILD_CLIP.rate): BuildClip {
  const K = plan.keys, n = K.length, P = K.map((k) => plan.piece[k]);
  const clashAt = clashModel((k) => plan.piece[k], plan.lying, plan.local, plan.unitOf);
  const b = plan.beats.find((x) => x.name === 'BUILD')!, N = Math.max(2, Math.ceil((b.end - b.start) * rate) + 1), dt = (b.end - b.start) / (N - 1);
  let best = { depth: 0, a: '', b: '', t: b.start };
  const pairs = new Map<number, Clash>();
  for (let s = 0; s < N; s++) {
    const t = b.start + dt * s, ps = plan.poses(t);
    const poses = K.map((k) => ps.get(k)!), ob = K.map((k, i) => obbsOf(P[i], poses[i])), bx = ob.map((o) => unionBox(o.map(boxOfObb)));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (!hit(bx[i], bx[j], 0)) continue;
      const c = clashAt(K[i], poses[i], K[j], poses[j], ob[i], ob[j]);
      if (c > best.depth) best = { depth: c, a: K[i], b: K[j], t };
      if (!(c > limit + 1e-9)) continue;
      const id = i * n + j;
      let q = pairs.get(id);
      if (!q) { q = { a: K[i], b: K[j], depth: 0, t, t0: t, t1: t, dur: 0, deep: 0 }; pairs.set(id, q); }
      q.t1 = t; q.dur += dt;
      if (c > q.depth) { q.depth = c; q.t = t; }
    }
  }
  const list = [...pairs.values()].sort((x, y) => y.depth - x.depth);
  return { ...best, limit, ok: !list.length, samples: N, pairs: list };
}
/** One line per clash: "a / b 1.23 m for 0.40 s at 12.34 s". */
export const clashText = (c: Clash) => `${c.a} / ${c.b} ${c.depth.toFixed(2)} m for ${c.dur.toFixed(2)} s at ${c.t.toFixed(2)} s`;

// ---------------------------------------------------------------------------------------------------------------
// Checks over the whole run (n samples; default 40 per second, at least 400)
// ---------------------------------------------------------------------------------------------------------------
export interface AnimCheck { name: string; ok: boolean; value: string }
/** ref = the standing combo as the other view draws it; refName names it in the check. */
export function animChecks(plan: Plan, pieceOf: (k: string) => Piece, ref: Record<string, Pose>, refName: string, n?: number): AnimCheck[] {
  n = n ?? Math.max(400, Math.ceil(plan.total * 40));
  const out: AnimCheck[] = [];
  const f2 = (v: number) => v.toFixed(2), f3 = (v: number) => v.toFixed(3);
  const cap = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();
  let lowMain = Infinity, lowAll = Infinity, lowT = 0, driveMax = 0, driveKey = '', overlap = 0, overlapAt = '';
  const clusterEnd = plan.beats.find((b) => b.name === 'CLUSTER')!.end;
  for (let i = 0; i < n; i++) {
    const t = (plan.total * i) / (n - 1);
    const ps = plan.poses(t);
    const blend = t >= plan.riseAt && plan.riseDeg(t) < 1; // last degree of RISE: eases onto the standing combo
    const boxes = new Map<string, Box>();
    for (const k of plan.keys) {
      const p = ps.get(k)!, lo = lowestOf(pieceOf(k), p);
      lowAll = Math.min(lowAll, lo);
      if (!blend && lo < lowMain) { lowMain = lo; lowT = t; }
      if (plan.travel[k] === 'drive' && t < Math.min(plan.lockAt[k] - 1, plan.jackAt[k] ?? Infinity) && lo > driveMax) { driveMax = lo; driveKey = k; }
      if (t <= clusterEnd) boxes.set(k, boxOf(pieceOf(k), p));
    }
    if (t <= clusterEnd) for (let a = 0; a < plan.keys.length; a++) for (let b = a + 1; b < plan.keys.length; b++) {
      const ka = plan.keys[a], kb = plan.keys[b];
      if (plan.unitOf[ka] === plan.unitOf[kb] || !hit(boxes.get(ka)!, boxes.get(kb)!, 0)) continue;
      const d = pieceDepth(pieceOf(ka), ps.get(ka)!, pieceOf(kb), ps.get(kb)!);
      if (d > overlap) { overlap = d; overlapAt = `${ka} / ${kb} at ${f2(t)} s`; }
    }
  }
  out.push({
    name: 'Nothing below the ground', ok: lowMain >= -0.01 && lowAll >= plan.standLow - 1e-6,
    value: `lowest corner ${f3(lowMain)} m (${f2(lowT)} s)${lowAll < lowMain - 1e-6 ? `; last degree of RISE eases to ${f3(lowAll)} m = the ${refName}'s own lowest corner` : ''}`,
  });
  const fin = plan.poses(plan.total);
  let pe = 0, re = 0;
  for (const k of plan.keys) { const p = fin.get(k)!, r = ref[k]; pe = Math.max(pe, len(sub(p.pos, r.pos))); for (let i = 0; i < 9; i++) re = Math.max(re, Math.abs(p.m[i] - r.m[i])); }
  out.push({ name: `Last frame = ${refName}`, ok: pe < 0.001 && re < 1e-6, value: `max position error ${(pe * 1000).toFixed(4)} mm, rotation ${re.toExponential(1)}` });
  // pace 'spec': the jack is the last <= 1 s; paces 'real' and 'game': the jack runs at <= its cap (speed: last check)
  const jacks = plan.keys.filter((k) => plan.jackAt[k] !== undefined).map((k) => plan.lockAt[k] - plan.jackAt[k]), jackMax = Math.max(0, ...jacks);
  const capped = plan.pace !== 'spec', jackCap = plan.caps.jack ?? 0;
  out.push({
    name: 'Drive pieces stay on the ground', ok: driveMax <= 0.05 && (capped || jackMax <= 1 + 1e-9),
    value: `highest lowest-corner before ${capped ? 'their jack' : 'their last 1 s'}: ${f3(driveMax)} m${driveKey ? ` (${driveKey})` : ''}; jacks take ${capped ? `up to ${f2(jackMax)} s at <= ${jackCap.toFixed(jackCap < 3 ? 2 : 1)} m/s` : `<= ${f2(jackMax)} s`}`,
  });
  // a flyer's core counts as locked when it has landed on the spine (its lowest block on the spine's top), else only
  // when it reaches its socket (a flyer that waits on the ground is not part of the sealed crew cluster)
  const sb = boxOf(plan.piece[plan.spine], plan.pose(plan.spine, plan.units.find((u) => u.core === plan.spine)!.lockT));
  const onSpine = (u: UnitInfo) => {
    const bs = u.keys.filter((k) => plan.travel[k] === 'core' || plan.leaveAt[k] === undefined || plan.leaveAt[k] > u.lockT).map((k) => boxOf(plan.piece[k], plan.pose(k, u.lockT)));
    const low = Math.min(...bs.map((b) => b.min[1]));
    return low >= sb.max[1] - 0.3 && bs.some((b) => b.min[1] < low + 0.05 && hit({ min: [b.min[0], sb.min[1], b.min[2]], max: [b.max[0], sb.max[1], b.max[2]] }, sb, 0));
  };
  const coreLock = Math.max(...plan.units.map((u) => (u.rel === 'flyer' && !onSpine(u) ? plan.lockAt[u.core] : u.lockT))), firstLeave = Math.min(...Object.values(plan.leaveAt));
  out.push({ name: 'Cores lock before any module leaves', ok: coreLock <= firstLeave + 1e-9, value: `cores locked by ${f2(coreLock)} s, first module leaves at ${f2(firstLeave)} s` });
  const flyers = plan.units.filter((u) => u.rel === 'flyer');
  const fKeys = flyers.flatMap((u) => u.keys);
  const fHops = plan.hops.filter((h) => fKeys.includes(h.key)).length + fKeys.filter((k) => plan.travel[k] === 'hop').length;
  out.push({ name: `No ${flyers.map((u) => cap(u.id)).join('/') || 'flyer'} piece hops`, ok: fHops === 0, value: `${fHops} hops; rocket puffs only on ${[...new Set(plan.hops.map((h) => h.key))].join(', ') || 'nothing'}` });
  const flyMass = Math.max(0, ...plan.keys.filter((k) => plan.travel[k] === 'fly').map((k) => pieceOf(k).mass_t));
  out.push({ name: "No piece over 3 t uses 'fly'", ok: flyMass <= 3, value: `heaviest 'fly' module ${flyMass} t` });
  // order: stages never go back; the crane carrier moves after every crane piece; list steps with standing heights
  let prev = -1, okStage = true;
  for (const a of plan.arrivals) { const s = plan.stages.indexOf(a.stage); if (s < prev) okStage = false; prev = Math.max(prev, s); }
  const carrier = plan.cranes[0]?.carrier;
  const okCrane = !carrier || plan.cranes.every((c) => plan.lockAt[c.key] <= plan.leaveAt[carrier] + 1e-9);
  const steps: string[] = [];
  for (const a of plan.arrivals) {
    const last = steps.length ? plan.arrivals.find((b) => b.step === a.step && b !== a && plan.arrivals.indexOf(b) < plan.arrivals.indexOf(a)) : undefined;
    if (last) { steps[steps.length - 1] = steps[steps.length - 1].replace(/^(\S+)/, '$1 x2'); continue; }
    steps.push(`${a.key.split('#')[0]} ${a.stage} ${a.height.toFixed(1)} m @${a.t.toFixed(2)}s`);
  }
  out.push({ name: 'Build order (arrival, standing height)', ok: okStage && okCrane, value: steps.join(' > ') });
  out.push({ name: 'Vehicles clear of each other in CLUSTER', ok: overlap <= 0.25, value: overlap > 0 ? `deepest touch ${f2(overlap)} m (${overlapAt})` : 'no touch' });
  // every block is continuous where one move or hold hands over to the next (start and end of every move, every beat)
  const cuts = new Set<number>([...plan.moves.flatMap((m) => [m.t0, m.t1]), ...plan.beats.flatMap((b) => [b.start, b.end]), ...Object.values(plan.lockAt), ...Object.values(plan.leaveAt), ...plan.units.map((u) => u.lockT)]);
  const eps = 1e-5;
  let jump = 0, turnJ = 0, jumpAt = '';
  for (const t of cuts) {
    if (!(t > eps && t < plan.total - eps)) continue;
    const a = plan.poses(t - eps), b = plan.poses(t + eps);
    for (const k of plan.keys) {
      const pa = a.get(k)!, pb = b.get(k)!, d = len(sub(pa.pos, pb.pos)), r = angleOf(pa.m, pb.m);
      if (d > jump) { jump = d; jumpAt = `${k} at ${f2(t)} s`; }
      turnJ = Math.max(turnJ, r);
    }
  }
  out.push({ name: 'No jumps where moves hand over', ok: jump < 0.01 && turnJ < 0.002, value: `largest step across ${cuts.size} hand-overs in ${(2 * eps * 1e3).toFixed(2)} ms: ${(jump * 1000).toFixed(2)} mm (${jumpAt}), ${turnJ.toFixed(5)} rad` });
  // block clashes over the whole run (clashScan): no penetration deeper than CLASH.fail lasting longer than CLASH.failDur
  const cr = clashScan(plan);
  out.push({
    name: `Blocks clear of each other (no clash over ${CLASH.fail} m for over ${CLASH.failDur} s)`, ok: cr.ok,
    value: cr.worst ? `${cr.clashes.length} brief touches over ${CLASH.ignore} m; deepest ${clashText(cr.worst)}; longest deep ${Math.max(...cr.clashes.map((c) => c.deep)).toFixed(2)} s` : 'no touch',
  });
  // rulings of 28 Nov, R1: the fast plan about 10 s and never over 14 s; held here to the aim, 8 to 12 s (a speed-limit
  // clock, data.ts SocketMap.specWarp, adds up to ~2 s to the 10 s plan)
  if (plan.pace === 'spec') out.push({ name: 'Fast pace about 10 s (R1: 8 to 12 s, never over 14)', ok: plan.total >= 8 && plan.total <= 12, value: `${f2(plan.total)} s` });
  else {
    // paces 'real' and 'game': the total is whatever the caps give; every move must keep under its cap (the REAL caps
    // times k), hops must be ballistic under the plan's g (REAL.g k^2)
    const pk = peakSpeeds(plan), bad: string[] = [], g = plan.g ?? REAL.g;
    const fm = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(v < 3 ? 2 : 1));
    const parts = MOVE_MODES.filter((m) => m !== 'hop' && pk.modes[m].moves).map((m) => {
      const r = pk.modes[m]; if (r.cap !== null && r.peak > r.cap * 1.02) bad.push(m);
      return `${m} ${r.peak.toFixed(r.peak < 3 ? 2 : 1)}/${r.cap === null ? '-' : fm(r.cap)}`;
    });
    const gOk = plan.hops.every((h) => Math.abs(h.g - g) < 0.005 * g);
    const game = plan.pace === 'game';
    out.push({
      name: game ? `Game pace: every move under its cap (real caps x ${(plan.speed ?? 1).toFixed(3)})` : 'Real pace: every move under its speed cap', ok: !bad.length && gOk,
      value: `total ${f2(plan.total)} s at 1x${game ? ` (target ${f2(plan.target ?? 0)} s)` : ''}; peak m/s ${parts.join(', ')}; hops ballistic at ${pk.hopG.toFixed(2)} m/s2${game ? ` (g ${g.toFixed(2)})` : ''}${bad.length ? `; OVER: ${bad.join(', ')}` : ''}`,
    });
  }
  return out;
}
