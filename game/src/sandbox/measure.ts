/**
 * Combine sandbox measurements: piece boxes in world space, bounds, centre of mass, cockpits, foot contact and the
 * rule checks. Pure functions over data.ts (no three.js), so they also run outside the browser.
 */
import { COMBOS, MACHINES, ORDER, PIECE_BY_ID, PIECES, VEHICLES, type FeetSpec, type MachineId, type Piece, type Placement, type SocketMap } from './data';
import { add, apply3, basisZ, dist, DEG, eulerYXZ, I3, mul3, rotX, rotY, type Mat3, type Vec3 } from './math';

/** A box in a piece's own frame: centre c, rotation m, full size s. Box 0 is the piece's main box. */
export interface SubBox { c: Vec3; m: Mat3; s: Vec3 }
/** A placed piece: world position and rotation of the piece frame; knee = its middle joint (Placement.knee). */
export interface WorldPiece { key: string; piece: Piece; pl: Placement; pos: Vec3; m: Mat3; knee?: number }

export const keyOf = (pl: Placement): string => `${pl.piece}#${pl.inst ?? 0}`;

const boxCache = new Map<string, SubBox[]>();
/** A piece's boxes in its own frame. knee (deg, hinge 'mid' pieces only; data.ts Placement.knee): when not 0 the main box
 *  is two halves, box 0 the -Z (root) half and box 1 the +Z half turned about the X axis on the outer face of the bend. */
export function pieceBoxes(p: Piece, knee = 0): SubBox[] {
  const id = knee && p.hinge === 'mid' ? `${p.id}|${knee}` : p.id;
  const hit = boxCache.get(id);
  if (hit) return hit;
  if (id !== p.id) {
    const [w, h, L] = p.size, R = rotX(knee), ay = knee > 0 ? h / 2 : -h / 2;
    const out: SubBox[] = [
      { c: [0, 0, -L / 4], m: I3, s: [w, h, L / 2] },
      { c: add([0, ay, 0], apply3(R, [0, -ay, L / 4])), m: R, s: [w, h, L / 2] },
    ];
    boxCache.set(id, out);
    return out;
  }
  const out: SubBox[] = [{ c: [0, 0, 0], m: I3, s: p.size }];
  const t = p.tails;
  if (t) {
    for (let i = 0; i < t.n; i++) {
      const f = t.n === 1 ? 0 : i / (t.n - 1) - 0.5; // -0.5 .. 0.5 across the rack
      const yaw = f * 2 * t.spread * DEG, pitch = t.pitch * DEG;
      const d: Vec3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
      const root: Vec3 = [f * t.base, p.size[1] / 2, 0];
      out.push({ c: add(root, [d[0] * t.len / 2, d[1] * t.len / 2, d[2] * t.len / 2]), m: basisZ(d), s: [t.thick, t.thick, t.len] });
    }
  }
  boxCache.set(p.id, out);
  return out;
}

/** Place a socket map. offset/yaw move a whole vehicle (yaw about Y, degrees). */
export function placeForm(pls: Placement[], offset: Vec3 = [0, 0, 0], yawDeg = 0): WorldPiece[] {
  const Y = rotY(yawDeg);
  return pls.map((pl) => {
    const piece = PIECE_BY_ID[pl.piece];
    if (!piece) throw new Error(`unknown piece ${pl.piece}`);
    const wp: WorldPiece = { key: keyOf(pl), piece, pl, pos: add(offset, apply3(Y, pl.pos)), m: mul3(Y, eulerYXZ(pl.rot)) };
    if (pl.knee) wp.knee = pl.knee;
    return wp;
  });
}
/** The boxes of a placed piece in its own frame (its knee bent). */
export const boxesOf = (wp: WorldPiece): SubBox[] => pieceBoxes(wp.piece, wp.knee);

/** 8 corners; corner index bit0 = +x, bit1 = +y, bit2 = +z (so edges join indices that differ in one bit). */
export function boxCorners(wp: WorldPiece, sb: SubBox): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < 8; i++) {
    const l: Vec3 = [(i & 1 ? 0.5 : -0.5) * sb.s[0], (i & 2 ? 0.5 : -0.5) * sb.s[1], (i & 4 ? 0.5 : -0.5) * sb.s[2]];
    out.push(add(wp.pos, apply3(wp.m, add(sb.c, apply3(sb.m, l)))));
  }
  return out;
}
export const EDGE_PAIRS: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

export function worldCorners(wp: WorldPiece): Vec3[] { return boxesOf(wp).flatMap((sb) => boxCorners(wp, sb)); }

export interface Bounds { min: Vec3; max: Vec3 }
export function bounds(wps: WorldPiece[]): Bounds {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const wp of wps) for (const c of worldCorners(wp)) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], c[k]); max[k] = Math.max(max[k], c[k]); }
  return { min, max };
}

export function massOf(wps: WorldPiece[]): number { return wps.reduce((s, wp) => s + wp.piece.mass_t, 0); }
/** Where a piece's mass sits: its frame origin (box centre; the tail rack at its plate), or for a bent knee the mean of
 *  its two halves' centres. */
export function massCentre(wp: WorldPiece): Vec3 {
  if (!wp.knee) return wp.pos;
  const bs = boxesOf(wp), c: Vec3 = [0, 0, 0];
  for (const sb of bs) { const w = add(wp.pos, apply3(wp.m, sb.c)); for (let k = 0; k < 3; k++) c[k] += w[k] / bs.length; }
  return c;
}
/** Centre of mass from each piece's mass at its massCentre. */
export function comOf(wps: WorldPiece[]): Vec3 {
  const m = massOf(wps); const c: Vec3 = [0, 0, 0];
  for (const wp of wps) { const p = massCentre(wp); for (let k = 0; k < 3; k++) c[k] += p[k] * wp.piece.mass_t / m; }
  return c;
}

export interface Cockpit { machine: MachineId; pos: Vec3 }
export function cockpitsOf(wps: WorldPiece[]): Cockpit[] {
  return wps.filter((wp) => wp.piece.cockpit).map((wp) => ({ machine: wp.piece.machine, pos: add(wp.pos, apply3(wp.m, wp.piece.cockpit!)) }));
}

// ---------- ground contact ----------
type P2 = [number, number];
export function convexHull(pts: P2[]): P2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [], hi: P2[] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
function polyArea(poly: P2[]): number { let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; }
/** Signed margin of point inside a convex polygon (counter-clockwise or clockwise): >0 inside, distance to nearest edge. */
export function insideMargin(poly: P2[], p: P2): number {
  if (poly.length < 3) return -Infinity;
  const sgn = Math.sign(polyArea2(poly));
  let m = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez) || 1;
    m = Math.min(m, sgn * (ex * (p[1] - a[1]) - ez * (p[0] - a[0])) / l);
  }
  return m;
}
function polyArea2(poly: P2[]): number { let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return a; }

/** Footprint: convex hull (XZ) of every box corner within eps of the ground. */
export function supportHull(wps: WorldPiece[], eps = 0.12): P2[] {
  const pts: P2[] = [];
  for (const wp of wps) for (const c of worldCorners(wp)) if (c[1] < eps) pts.push([c[0], c[2]]);
  return convexHull(pts);
}

export interface FootContact { side: 'R' | 'L'; area: number; soleArea: number; x: number }
/** Flat ground contact per foot (main boxes whose bottom face lies on y = 0). Sole = the track pod's end face. */
export function footContacts(wps: WorldPiece[]): FootContact[] {
  const feet: Record<'R' | 'L', FootContact> = { R: { side: 'R', area: 0, soleArea: 0, x: 0 }, L: { side: 'L', area: 0, soleArea: 0, x: 0 } };
  for (const wp of wps) {
    const cs = boxCorners(wp, pieceBoxes(wp.piece)[0]);
    const minY = Math.min(...cs.map((c) => c[1]));
    if (minY > 0.05) continue;
    const bottom = cs.filter((c) => c[1] < minY + 0.02);
    if (bottom.length !== 4) continue; // tilted (line contact, e.g. a heel brace tip): no area
    const area = polyArea(convexHull(bottom.map((c) => [c[0], c[2]] as P2)));
    const f = feet[wp.pos[0] < 0 ? 'R' : 'L'];
    f.x = (f.x * f.area + wp.pos[0] * area) / (f.area + area);
    f.area += area;
    if (wp.piece.id === 'beh.track') f.soleArea += area;
  }
  return [feet.R, feet.L];
}

// ---------- checks ----------
/** info: shown, not pass/fail. pending: it passes only under the reading an owner ruling would confirm (data.ts
 *  SocketMap.decisions); shown amber until the owner rules, ok as measured. */
export interface Check { id: string; ok: boolean; label: string; value: string; note?: string; info?: boolean; pending?: boolean }
const f1 = (v: number) => v.toFixed(1);

export interface FormStats { height: number; mass: number; com: Vec3; bounds: Bounds }
export function formStats(wps: WorldPiece[]): FormStats {
  const b = bounds(wps);
  return { height: b.max[1] - Math.min(0, b.min[1]), mass: massOf(wps), com: comOf(wps), bounds: b };
}

export function titanChecks(wps: WorldPiece[]): Check[] {
  const st = formStats(wps);
  const out: Check[] = [];
  // 1. crew cluster: every cockpit within about 6 m of the others
  const cps = cockpitsOf(wps);
  let best = { d: 0, a: '', b: '' };
  for (let i = 0; i < cps.length; i++) for (let j = i + 1; j < cps.length; j++) {
    const d = dist(cps[i].pos, cps[j].pos);
    if (d > best.d) best = { d, a: cps[i].machine, b: cps[j].machine };
  }
  out.push({ id: 'cockpits', ok: best.d <= 6.5, label: 'Cockpits within ~6 m', value: `max ${f1(best.d)} m`, note: `${cap(best.a)}-${cap(best.b)}` });
  // 2. shield: at least half the combo height, at least as wide as the body (the hull)
  const sh = wps.filter((wp) => wp.piece.id === 'asp.wing');
  const hull = wps.find((wp) => wp.piece.id === 'asp.core');
  if (sh.length) {
    const sb = bounds(sh), hb = hull ? bounds([hull]) : null;
    const h = sb.max[1] - sb.min[1];
    const w = Math.max(sb.max[0] - sb.min[0], sb.max[2] - sb.min[2]);
    const bodyW = hb ? hb.max[0] - hb.min[0] : 0;
    out.push({ id: 'shield', ok: h >= st.height / 2 && w >= bodyW, label: 'Shield >= half height', value: `${f1(h)} m vs ${f1(st.height / 2)} m`, note: `${f1(w)} m wide vs body ${f1(bodyW)} m` });
    // law: it hangs from the hull's own (port, +X) hinge rail, never from a light arm. Gap = 3D clearance between the
    // hull box and the nearest wing box (both axis-aligned in TITAN v2), so a wing hanging in front of or beside the
    // hull counts as off it, not only one out to the side.
    if (hb) {
      const gapTo = (b: Bounds) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, b.min[k] - hb.max[k], hb.min[k] - b.max[k])));
      const gap = Math.min(...sh.map((wp) => gapTo(bounds([wp]))));
      const port = (sb.min[0] + sb.max[0]) / 2 > (hb.min[0] + hb.max[0]) / 2;
      const ok = gap <= 0.3 && port;
      out.push({
        id: 'rail', ok, label: 'Shield on the hull rail',
        value: ok ? `port rail, ${f1(gap)} m gap` : !port ? 'on the starboard side' : `${f1(gap)} m off the hull`,
        note: ok ? 'the hull carries its weight' : 'only the light arm and grab hand reach it',
      });
    }
  }
  // 3. centre of mass over the footprint of the feet
  const hullPoly = supportHull(wps);
  const margin = insideMargin(hullPoly, [st.com[0], st.com[2]]);
  out.push({ id: 'com', ok: margin > 0, label: 'CoM over feet', value: margin > 0 ? `inside, ${f1(margin)} m margin` : `outside by ${f1(-margin)} m`, note: `CoM x ${f1(st.com[0])}, z ${f1(st.com[2])}` });
  // 4. ground pressure per foot (spec: ~430 kPa per foot). Shown: all weight on one foot (a step), and the static
  //    two-foot split by lever arm about the CoM; sole only (the track end) and with the flat toe cap.
  const [R, L] = footContacts(wps);
  if (R.soleArea > 0 && L.soleArea > 0) {
    const W = st.mass * 1000 * 9.81; // N
    const shareL = Math.min(1, Math.max(0, (st.com[0] - R.x) / (L.x - R.x)));
    const kpa = (n: number, a: number) => n / a / 1000;
    const step = kpa(W, Math.min(R.soleArea, L.soleArea));
    const stepCap = kpa(W, Math.min(R.area, L.area));
    const twoL = kpa(W * shareL, L.soleArea), twoR = kpa(W * (1 - shareL), R.soleArea);
    out.push({
      id: 'pressure', ok: step <= 430 * 1.15, label: 'Foot pressure',
      value: `${Math.round(step)} kPa on one foot`,
      note: `sole ${f1(L.soleArea)} m2 (spec ~430). Standing L ${Math.round(twoL)} / R ${Math.round(twoR)} kPa. With toe cap ${Math.round(stepCap)} kPa`,
    });
  }
  // 5. fixed looks
  const rack = wps.filter((wp) => wp.piece.tails);
  const tails = rack.reduce((s, wp) => s + (wp.piece.tails?.n ?? 0), 0);
  out.push({ id: 'tails', ok: rack.length === 1 && tails === 9, label: 'Nine tails, one rack', value: `${tails} on ${rack.length}` });
  const phx = wps.find((wp) => wp.piece.id === 'phx.core');
  if (phx) {
    const nose = apply3(phx.m, [0, 0, 1]);
    const ok = nose[1] < -0.7 || nose[2] < -0.7;
    out.push({ id: 'beak', ok, label: 'Phoenix beak hidden', value: nose[1] < -0.7 ? 'nose down' : nose[2] < -0.7 ? 'nose aft' : 'beak shows' });
  }
  return out;
}
const cap = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

// ---------- finished-form geometry: overlap depth and exact gaps between placed pieces (every sub-box) ----------
/** An oriented box in world space: centre, unit axes, half sizes. */
export interface WBox { c: Vec3; ax: [Vec3, Vec3, Vec3]; h: Vec3 }
export function worldBoxes(wp: WorldPiece): WBox[] {
  return boxesOf(wp).map((sb) => {
    const M = mul3(wp.m, sb.m);
    return { c: add(wp.pos, apply3(wp.m, sb.c)), ax: [[M[0], M[3], M[6]], [M[1], M[4], M[7]], [M[2], M[5], M[8]]], h: [sb.s[0] / 2, sb.s[1] / 2, sb.s[2] / 2] };
  });
}
const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crs3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** SAT penetration depth of two oriented boxes (> 0: inside each other by that much along the best axis). */
export function boxDepth(a: WBox, b: WBox): number {
  const d = sub3(b.c, a.c), axes: Vec3[] = [...a.ax, ...b.ax];
  for (const u of a.ax) for (const v of b.ax) { const c = crs3(u, v), l = Math.hypot(c[0], c[1], c[2]); if (l > 1e-6) axes.push([c[0] / l, c[1] / l, c[2] / l]); }
  let best = Infinity;
  for (const L of axes) {
    const ra = a.h[0] * Math.abs(dot3(a.ax[0], L)) + a.h[1] * Math.abs(dot3(a.ax[1], L)) + a.h[2] * Math.abs(dot3(a.ax[2], L));
    const rb = b.h[0] * Math.abs(dot3(b.ax[0], L)) + b.h[1] * Math.abs(dot3(b.ax[1], L)) + b.h[2] * Math.abs(dot3(b.ax[2], L));
    best = Math.min(best, ra + rb - Math.abs(dot3(d, L)));
  }
  return best;
}
const wCorners = (o: WBox): Vec3[] => Array.from({ length: 8 }, (_, i) => {
  const s = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1];
  return [0, 1, 2].map((k) => o.c[k] + s[0] * o.ax[0][k] * o.h[0] + s[1] * o.ax[1][k] * o.h[1] + s[2] * o.ax[2][k] * o.h[2]) as Vec3;
});
function pointBoxDist(p: Vec3, o: WBox): number {
  const d = sub3(p, o.c); let s = 0;
  for (let k = 0; k < 3; k++) { const q = dot3(d, o.ax[k]), e = Math.max(0, Math.abs(q) - o.h[k]); s += e * e; }
  return Math.sqrt(s);
}
function segSegDist(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): number {
  const d1 = sub3(q1, p1), d2 = sub3(q2, p2), r = sub3(p1, p2), a = dot3(d1, d1), e = dot3(d2, d2), f = dot3(d2, r);
  const cl = (v: number) => Math.min(1, Math.max(0, v));
  let s: number, t: number;
  const c = dot3(d1, r), b = dot3(d1, d2), den = a * e - b * b;
  s = den > 1e-12 ? cl((b * f - c * e) / den) : 0;
  t = (b * s + f) / e;
  if (t < 0) { t = 0; s = cl(-c / a); } else if (t > 1) { t = 1; s = cl((b - c) / a); }
  const x = sub3([p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s], [p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t]);
  return Math.hypot(x[0], x[1], x[2]);
}
/** Exact clearance between two oriented boxes (0 when they touch or overlap): the least of corner-to-box and
 *  edge-to-edge distances, which covers every closest-point case of two convex boxes. */
export function boxGap(a: WBox, b: WBox): number {
  if (boxDepth(a, b) >= 0) return 0;
  const ca = wCorners(a), cb = wCorners(b);
  let m = Infinity;
  for (const p of ca) m = Math.min(m, pointBoxDist(p, b));
  for (const p of cb) m = Math.min(m, pointBoxDist(p, a));
  for (const [i, j] of EDGE_PAIRS) for (const [k, l] of EDGE_PAIRS) m = Math.min(m, segSegDist(ca[i], ca[j], cb[k], cb[l]));
  return m;
}
/** Depth and gap of two placed pieces over all their sub-boxes (the tail rack's nine tails included). */
export function pieceOverlap(a: WorldPiece, b: WorldPiece): { depth: number; gap: number } {
  const A = worldBoxes(a), B = worldBoxes(b);
  let depth = -Infinity, gap = Infinity;
  for (const x of A) for (const y of B) { depth = Math.max(depth, boxDepth(x, y)); gap = Math.min(gap, boxGap(x, y)); }
  return { depth, gap };
}
export interface OverlapPair { a: string; b: string; depth: number }
/** Every pair of pieces inside each other by more than tol (m), deepest first; and per piece its clearance to the
 *  nearest other piece (the largest of those is the worst floating gap). */
export function formContacts(wps: WorldPiece[], tol = 0.05): { overlaps: OverlapPair[]; gaps: { key: string; gap: number; to: string }[] } {
  const overlaps: OverlapPair[] = [], near = new Map<string, { gap: number; to: string }>(wps.map((w) => [w.key, { gap: Infinity, to: '' }]));
  for (let i = 0; i < wps.length; i++) for (let j = i + 1; j < wps.length; j++) {
    const { depth, gap } = pieceOverlap(wps[i], wps[j]);
    if (depth > tol) overlaps.push({ a: wps[i].key, b: wps[j].key, depth });
    for (const [x, y] of [[i, j], [j, i]]) { const n = near.get(wps[x].key)!; if (gap < n.gap) { n.gap = gap; n.to = wps[y].key; } }
  }
  overlaps.sort((p, q) => q.depth - p.depth);
  return { overlaps, gaps: [...near].map(([key, v]) => ({ key, ...v })).sort((p, q) => q.gap - p.gap) };
}
/** The two checks every combo gets: no box inside another (pairs over 0.05 m listed with their depth) and no floating
 *  module (each within 0.1 m of another; the largest gap shown). report: shown as information only (TITAN v2, whose hull
 *  stern sits 2 m into the Behemoth saddle by design), not as a pass or fail. */
export function contactChecks(wps: WorldPiece[], report = false): Check[] {
  const { overlaps, gaps } = formContacts(wps);
  const g = gaps[0];
  const list = overlaps.map((o) => `${o.a} / ${o.b} ${o.depth.toFixed(2)} m`).join('; ');
  return [
    { id: 'overlap', ok: overlaps.length === 0, info: report, label: 'No box inside another (> 0.05 m)', value: overlaps.length ? `${overlaps.length} pair${overlaps.length > 1 ? 's' : ''}` : 'none', note: list || undefined },
    { id: 'floating', ok: g.gap <= 0.1, info: report, label: 'No floating module (each within 0.1 m of another)', value: `largest gap ${g.gap.toFixed(2)} m`, note: `${g.key} to ${g.to}` },
  ];
}

// ---------- four-legged combos (CHIMERA v2): feet, support polygon, loads ----------
/** A four-legged combo's feet (keys) and the spec's load on the front and hind pair (t). */
export type QuadSpec = FeetSpec & { height_m: number; cockpitLimit?: number };
export interface Foot { key: string; low: number; flat: boolean; area: number; poly: P2[]; c: P2 }
/** A foot's ground contact: its main box's lowest face (the 4 corners within 0.02 m of the lowest one); flat = 4 corners. */
export function footOf(wp: WorldPiece): Foot {
  // the lowest of its boxes (its main box; for a bent knee the half that reaches lowest)
  const cs = boxesOf(wp).map((sb) => boxCorners(wp, sb)).reduce((a, b) => (Math.min(...b.map((c) => c[1])) < Math.min(...a.map((c) => c[1])) - 1e-9 ? b : a));
  const low = Math.min(...cs.map((c) => c[1]));
  const bottom = cs.filter((c) => c[1] < low + 0.02).map((c) => [c[0], c[2]] as P2), poly = convexHull(bottom);
  const c: P2 = [bottom.reduce((s, p) => s + p[0], 0) / bottom.length, bottom.reduce((s, p) => s + p[1], 0) / bottom.length];
  return { key: wp.key, low, flat: bottom.length === 4, area: bottom.length >= 3 ? polyArea(poly) : 0, poly, c };
}
export interface QuadStats { feet: Foot[]; support: P2[]; margin: number; com: Vec3; loads: { key: string; t: number; kpa: number }[]; front_t: number; hind_t: number }
/** Support polygon = convex hull of the four feet's contact faces; loads: front/hind split by the lever arm of the CoM
 *  along Z between the two pairs' contact centres, then each pair split by the lever arm across X. */
export function quadStats(wps: WorldPiece[], q: QuadSpec): QuadStats {
  const by = new Map(wps.map((w) => [w.key, w]));
  const feet = [...q.front, ...q.hind].map((k) => footOf(by.get(k)!));
  const support = convexHull(feet.flatMap((f) => f.poly));
  const com = comOf(wps), mass = massOf(wps);
  const margin = insideMargin(support, [com[0], com[2]]);
  const pairC = (fs: Foot[]): P2 => { const a = fs.reduce((s, f) => s + f.area, 0) || 1; return [fs.reduce((s, f) => s + f.c[0] * f.area, 0) / a, fs.reduce((s, f) => s + f.c[1] * f.area, 0) / a]; };
  const F = feet.slice(0, 2), H = feet.slice(2), cf = pairC(F), ch = pairC(H);
  const sf = Math.min(1, Math.max(0, (com[2] - ch[1]) / (cf[1] - ch[1] || 1)));
  const front_t = mass * sf, hind_t = mass * (1 - sf);
  const split = (fs: Foot[], t: number) => {
    const [a, b] = fs, s = Math.min(1, Math.max(0, (com[0] - a.c[0]) / (b.c[0] - a.c[0] || 1)));
    return [{ f: a, t: t * (1 - s) }, { f: b, t: t * s }];
  };
  const loads = [...split(F, front_t), ...split(H, hind_t)].map(({ f, t }) => ({ key: f.key, t, kpa: f.area > 0 ? (t * 1000 * 9.81) / f.area / 1000 : Infinity }));
  return { feet, support, margin, com, loads, front_t, hind_t };
}
/** Limits of the four-legged checks: CoM margin inside the support polygon (m, the brief's aim), load split tolerance
 *  against the spec's front/hind loads, and the most ground pressure on one foot (kPa: the spec's ~430 kPa per foot). */
export const QUAD = { comMargin: 1.5, loadTol: 0.1, kpa: 430 };
/** Finished-form checks of a four-legged combo (the spec's CHIMERA v2 rules). */
export function quadChecks(wps: WorldPiece[], q: QuadSpec): Check[] {
  const st = formStats(wps), out: Check[] = [];
  const qs = quadStats(wps, q);
  const bad = qs.feet.filter((f) => !f.flat || Math.abs(f.low) > 0.05);
  out.push({ id: 'feet', ok: !bad.length, label: 'Four feet on the ground', value: bad.length ? `${bad.map((f) => `${f.key} ${f.flat ? `at ${f.low.toFixed(2)} m` : 'not flat'}`).join(', ')}` : 'lowest faces at y 0',
    note: `front ${q.front.join(', ')}; hind ${q.hind.join(', ')}` });
  out.push({ id: 'com', ok: qs.margin >= QUAD.comMargin, label: `CoM inside the four feet (>= ${QUAD.comMargin} m)`, value: qs.margin > 0 ? `inside, ${f1(qs.margin)} m margin` : `outside by ${f1(-qs.margin)} m`, note: `CoM x ${f1(qs.com[0])}, y ${f1(qs.com[1])}, z ${f1(qs.com[2])}; support = convex hull of the four foot contact faces` });
  // front/hind split by the lever arm of the CoM between the two pairs' contact centres, within QUAD.loadTol of the spec
  const off = (v: number, s: number) => Math.abs(v - s) / s;
  out.push({ id: 'load', ok: off(qs.front_t, q.load.front_t) <= QUAD.loadTol && off(qs.hind_t, q.load.hind_t) <= QUAD.loadTol, label: `Load front / hind, lever-arm split (spec +-${Math.round(QUAD.loadTol * 100)} %)`,
    value: `${Math.round(qs.front_t)} t / ${Math.round(qs.hind_t)} t`, note: `spec ~${q.load.front_t} / ${q.load.hind_t} t (${(100 * (qs.front_t - q.load.front_t) / q.load.front_t).toFixed(0)} % / ${(100 * (qs.hind_t - q.load.hind_t) / q.load.hind_t).toFixed(0)} %)` });
  out.push({ id: 'pressure', ok: qs.loads.every((l) => l.kpa <= QUAD.kpa), label: `Ground pressure per foot (<= ${QUAD.kpa} kPa)`,
    value: qs.loads.map((l) => `${Math.round(l.kpa)}`).join(' / ') + ' kPa', note: `standing, each pair split by lever arm across X: ${qs.loads.map((l) => `${l.key} ${f1(l.t)} t on ${f1(qs.feet.find((f) => f.key === l.key)!.area)} m2`).join('; ')}` });
  // crew cluster: every pair of seats within the map's limit (q.cockpitLimit, default TITAN v2's 6.5 m) and, for a
  // four-legged form, every core touching the hull (the spine; within 0.1 m). Every pair over the limit is listed,
  // longest first, and the largest spread among the seats that are not in any such pair
  const lim = q.cockpitLimit ?? 6.5;
  const hullW = wps.find((wp) => wp.piece.id === 'asp.core');
  const offHull = hullW ? wps.filter((wp) => wp.piece.kind === 'core' && wp !== hullW).map((wp) => ({ k: wp.key, g: pieceOverlap(wp, hullW).gap })).filter((c) => c.g > 0.1) : [];
  const cps = cockpitsOf(wps), pairs: { d: number; a: string; b: string }[] = [];
  for (let i = 0; i < cps.length; i++) for (let j = i + 1; j < cps.length; j++) pairs.push({ d: dist(cps[i].pos, cps[j].pos), a: cps[i].machine, b: cps[j].machine });
  pairs.sort((p, q) => q.d - p.d);
  const over = pairs.filter((p) => p.d > lim), outOf = new Set<string>();
  // the fewest seats whose removal leaves every pair within the limit (greedy: the seat in most over-limit pairs first)
  for (let left = over; left.length; ) {
    const n = new Map<string, number>(); for (const p of left) for (const m of [p.a, p.b]) n.set(m, (n.get(m) ?? 0) + 1);
    const worst = [...n].sort((x, y) => y[1] - x[1])[0][0]; outOf.add(worst); left = left.filter((p) => p.a !== worst && p.b !== worst);
  }
  const rest = pairs.filter((p) => !outOf.has(p.a) && !outOf.has(p.b))[0];
  out.push({
    id: 'cockpits', ok: over.length === 0 && !offHull.length, label: lim === 6.5 ? 'Cockpits within ~6 m' : `Crew cluster: cores on the hull, cockpits within ${f1(lim).replace(/\.0$/, '')} m`,
    value: `max ${f1(pairs[0]?.d ?? 0)} m${over.length ? `, ${over.length} pair${over.length > 1 ? 's' : ''} over ${lim} m` : ''}${hullW ? (offHull.length ? `; off the hull: ${offHull.map((c) => `${c.k} ${f1(c.g)} m`).join(', ')}` : '; all cores touch the hull') : ''}`,
    note: over.length ? `${over.map((p) => `${cap(p.a)}-${cap(p.b)} ${f1(p.d)} m`).join(', ')}${rest ? `; without ${[...outOf].map(cap).join(', ')}: max ${f1(rest.d)} m (${cap(rest.a)}-${cap(rest.b)})` : ''}` : `${cap(pairs[0].a)}-${cap(pairs[0].b)}${pairs.filter((p) => p.d > 6.5).length ? `; over TITAN's 6.5 m: ${pairs.filter((p) => p.d > 6.5).map((p) => `${cap(p.a)}-${cap(p.b)} ${f1(p.d)} m`).join(', ')}` : ''}`,
  });
  // back shield (carapace): it lies over the back, so it is measured by its span (its largest extent) against half the
  // height, and across (X) against the body (the hull, the spec's "body"); each wing within 0.3 m of the hull box (on the
  // hull's own rail). The note also gives what an upright reading would say (its vertical cover against half the
  // height) and its width against the chest and the whole form, legs included (TITAN's upright shield is measured by
  // its height instead: titanChecks). A map that waits on a ruling for it shows the pass as pending (formChecks).
  const sh = wps.filter((wp) => wp.piece.id === 'asp.wing'), hull = wps.find((wp) => wp.piece.id === 'asp.core');
  if (sh.length && hull) {
    const sb = bounds(sh), hb = bounds([hull]), chest = wps.find((wp) => wp.piece.id === 'beh.core');
    const span = Math.max(sb.max[0] - sb.min[0], sb.max[1] - sb.min[1], sb.max[2] - sb.min[2]), across = sb.max[0] - sb.min[0], bodyW = hb.max[0] - hb.min[0];
    const cover = sb.max[1] - sb.min[1], chestW = chest ? bounds([chest]).max[0] - bounds([chest]).min[0] : 0;
    const bodyL = hb.max[2] - hb.min[2], coverL = Math.max(0, Math.min(sb.max[2], hb.max[2]) - Math.max(sb.min[2], hb.min[2])) / bodyL;
    out.push({ id: 'shield', ok: span >= st.height / 2 && across >= bodyW && coverL >= 0.75, label: 'Back shield: span >= half height, covers the body (across, >= 3/4 of its length)', value: `span ${f1(span)} m vs ${f1(st.height / 2)} m; ${f1(across)} m across vs body ${f1(bodyW)} m; covers ${Math.round(coverL * 100)} % of the body's ${f1(bodyL)} m length`,
      note: `measured as a back shield (by span, not height): ${f1(across)} x ${f1(sb.max[2] - sb.min[2])} m. Read as an upright shield it would fail: vertical cover ${f1(cover)} m vs ${f1(st.height / 2)} m. Across: ${f1(across)} m vs hull ${f1(bodyW)} m${chest ? `, chest ${f1(chestW)} m` : ''}, the whole form with its legs ${f1(st.bounds.max[0] - st.bounds.min[0])} m` });
    const gaps = sh.map((w) => pieceOverlap(w, hull).gap), g = Math.max(...gaps);
    out.push({ id: 'rail', ok: g <= 0.3, label: 'Shield on the hull rail', value: g <= 0.3 ? `both wings on the hull, ${f1(g)} m gap` : `${f1(g)} m off the hull`, note: g <= 0.3 ? 'the hull carries its weight' : 'not on the hull rail' });
  }
  const rack = wps.filter((wp) => wp.piece.tails), tails = rack.reduce((s, wp) => s + (wp.piece.tails?.n ?? 0), 0);
  out.push({ id: 'tails', ok: rack.length === 1 && tails === 9, label: 'Nine tails, one rack', value: `${tails} on ${rack.length}` });
  const phx = wps.find((wp) => wp.piece.id === 'phx.core');
  if (phx) { const nose = apply3(phx.m, [0, 0, 1]); out.push({ id: 'beak', ok: nose[1] < -0.7 || nose[2] < -0.7, label: 'Phoenix beak hidden', value: nose[1] < -0.7 ? 'nose down' : nose[2] < -0.7 ? 'nose aft' : 'beak shows' }); }
  const horns = wps.filter((wp) => wp.piece.id === 'beh.horn');
  if (horns.length) {
    const rise = horns.map((wp) => apply3(wp.m, [0, 0, wp.piece.size[2]])[1]); // tip (+Z end) minus root (-Z end), in y
    out.push({ id: 'horns', ok: rise.every((r) => r > 0), label: 'Horns curve up (tip above root)', value: rise.map((r) => `${r >= 0 ? '+' : ''}${r.toFixed(1)} m`).join(', ') });
  }
  const b = st.bounds;
  out.push({ id: 'size', ok: Math.abs(st.height - q.height_m) <= 1.5, label: 'Height and length', value: `${f1(st.height)} m high, ${f1(b.max[2] - b.min[2])} m long, ${f1(b.max[0] - b.min[0])} m wide`, note: `aim ~${q.height_m} m high` });
  return out;
}

/** The finished-form checks the panel shows for a socket map: a four-legged map (one with feet) gets quadChecks, any
 *  other TITAN v2's checks exactly as before; then the two contact checks every combo gets (report only for TITAN v2:
 *  its hull sits in the Behemoth saddle by design). A map's rulings (data.ts SocketMap.rulings: owner rulings already
 *  made) are added to the note of the check with that id, its result as measured. A map's decisions (data.ts SocketMap.decisions: an owner call it
 *  waits on) are added to the note of the check with that id; the check's result stays as measured: a failure stays a
 *  failure, a pass is marked pending (it holds only under the reading the ruling would confirm). */
export function formChecks(map: SocketMap, wps: WorldPiece[]): Check[] {
  const out = map.feet ? [...quadChecks(wps, { ...map.feet, height_m: map.height_m, cockpitLimit: map.cockpitLimit }), ...contactChecks(wps)] : [...titanChecks(wps), ...contactChecks(wps, true)];
  const dec = map.decisions ?? {}, rul = map.rulings ?? {};
  return out.map((c) => {
    if (rul[c.id]) c = { ...c, note: c.note ? `${c.note}. ${rul[c.id]}` : rul[c.id] }; // a ruling made: as measured
    if (dec[c.id]) c = { ...c, note: c.note ? `${c.note}. ${dec[c.id]}` : dec[c.id], ...(c.ok ? { pending: true } : {}) };
    return c;
  });
}

// ---------- vehicles ----------
export interface VehicleStat { id: MachineId; length: number; width: number; height: number; mass: number; com: Vec3; lenOk: boolean; massOk: boolean }
export function vehicleStat(id: MachineId): VehicleStat {
  const wps = placeForm(VEHICLES[id]);
  const b = bounds(wps), mass = massOf(wps), spec = MACHINES[id];
  const length = b.max[2] - b.min[2];
  return {
    id, length, width: b.max[0] - b.min[0], height: b.max[1], mass, com: comOf(wps),
    lenOk: Math.abs(length - spec.length_m) <= 0.5, massOk: Math.abs(mass - spec.mass_t) <= 1,
  };
}

/** Data sanity: every instance used once per form, vehicles match the spec, nothing below ground. */
export function validate(): string[] {
  const issues: string[] = [];
  const all = new Set<string>();
  for (const p of PIECES) for (let i = 0; i < p.count; i++) all.add(`${p.id}#${i}`);
  const vehKeys: string[] = [];
  for (const id of ORDER) {
    const st = vehicleStat(id);
    if (!st.lenOk) issues.push(`${id} length ${st.length.toFixed(2)} vs ${MACHINES[id].length_m}`);
    if (!st.massOk) issues.push(`${id} mass ${st.mass} vs ${MACHINES[id].mass_t}`);
    const wps = placeForm(VEHICLES[id]);
    const minY = bounds(wps).min[1];
    if (minY < -0.05) issues.push(`${id} below ground ${minY.toFixed(2)}`);
    for (const wp of wps) { if (wp.piece.machine !== id) issues.push(`${wp.key} in ${id}`); vehKeys.push(wp.key); }
  }
  // every mapped combo: each instance at most once (a five-machine combo: every one exactly once), nothing below ground,
  // a knee only on a piece with a middle joint
  const forms: [string, string[]][] = [['vehicles', vehKeys]];
  for (const map of Object.values(COMBOS)) {
    if (!map) continue;
    const w = placeForm(map.placements);
    forms.push([map.name, w.map((q) => q.key)]);
    const b = bounds(w);
    if (b.min[1] < -0.05) issues.push(`${map.name} below ground ${b.min[1].toFixed(2)}`);
    for (const pl of map.placements) if (pl.knee && PIECE_BY_ID[pl.piece]?.hinge !== 'mid') issues.push(`${map.name}: ${keyOf(pl)} has a knee but no middle joint`);
  }
  for (const [name, keys] of forms) {
    const seen = new Set<string>();
    for (const k of keys) { if (seen.has(k)) issues.push(`${name}: ${k} used twice`); seen.add(k); if (!all.has(k)) issues.push(`${name}: unknown ${k}`); }
    for (const k of all) if (!seen.has(k)) issues.push(`${name}: ${k} missing`);
  }
  return issues;
}

// ---------------------------------------------------------------------------------------------------------------
// Clearance report (Rulings of 28 Nov, R2): over a whole run sampled at 120 Hz, no two modules inside each other by
// more than 0.10 m (oriented piece boxes, hinged halves as two boxes), except a pair within 0.25 m and 5 degrees of its
// relative pose in its own vehicle or in the finished form (joints that touch by design); nothing more than 0.05 m into
// the ground; no module moving more than 1.2 m in one 1/60 s step.
// ---------------------------------------------------------------------------------------------------------------
/** What the report needs from a run: a planner Plan fits, and so does a baked play file (tools/combine_clearance.mjs). */
export interface ClearRun {
  keys: string[]; total: number; piece: Record<string, Piece>; unitOf: Record<string, string>;
  /** relative-pose references: each key's pose in its vehicle and in the finished form */
  local: Record<string, { pos: Vec3; m: Mat3 }>; end: Record<string, { pos: Vec3; m: Mat3 }>;
  poses(t: number): Map<string, { pos: Vec3; m: Mat3; knee?: number }>;
  beatAt(t: number): string;
}
export const CLEAR = { hz: 120, overlap: 0.10, sink: 0.05, pop: 1.2, popStep: 1 / 60, nearPos: 0.25, nearDeg: 5 };
export interface ClearPair { a: string; b: string; depth: number; t: number; phase: string; from: number; to: number; samples: number }
export interface ClearSink { key: string; depth: number; t: number; phase: string }
export interface ClearPop { key: string; move: number; t: number; phase: string }
export interface ClearReport {
  hz: number; total: number; samples: number;
  pairs: ClearPair[];      // every pair over CLEAR.overlap at some sample, deepest first
  sinks: ClearSink[];      // every key deeper than CLEAR.sink into the ground at some sample, deepest first
  pops: ClearPop[];        // every key moving more than CLEAR.pop in one 1/60 s step, largest first
  /** any: the deepest unexcused overlap at any depth (also under the limit), anyAt: that pair and time */
  worst: { depth: number; sink: number; move: number; any: number; anyAt: { a: string; b: string; t: number } };
  ok: boolean;
}
const trM = (m: Mat3): Mat3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
function relOf(A: { pos: Vec3; m: Mat3 }, B: { pos: Vec3; m: Mat3 }): { pos: Vec3; m: Mat3 } {
  const t = trM(A.m);
  return { pos: apply3(t, sub3(B.pos, A.pos)), m: mul3(t, B.m) };
}
function nearRel(r: { pos: Vec3; m: Mat3 }, ref?: { pos: Vec3; m: Mat3 }): boolean {
  if (!ref) return false;
  if (Math.hypot(...sub3(r.pos, ref.pos)) > CLEAR.nearPos) return false;
  const d = mul3(trM(ref.m), r.m), c = Math.max(-1, Math.min(1, (d[0] + d[4] + d[8] - 1) / 2));
  return (Math.acos(c) * 180) / Math.PI <= CLEAR.nearDeg;
}
/** The R2 scan of a run (see CLEAR). t0/t1 limit the scanned span (default the whole run). */
export function clearanceReport(run: ClearRun, opts: { hz?: number; t0?: number; t1?: number } = {}): ClearReport {
  const hz = opts.hz ?? CLEAR.hz, T0 = opts.t0 ?? 0, T1 = Math.min(run.total, opts.t1 ?? run.total);
  const keys = run.keys, nK = keys.length;
  const refV = new Map<string, { pos: Vec3; m: Mat3 }>(), refE = new Map<string, { pos: Vec3; m: Mat3 }>();
  for (let i = 0; i < nK; i++) for (let j = i + 1; j < nK; j++) {
    const a = keys[i], b = keys[j], id = `${a}|${b}`;
    if (run.unitOf[a] && run.unitOf[a] === run.unitOf[b] && run.local[a] && run.local[b]) refV.set(id, relOf(run.local[a], run.local[b]));
    if (run.end[a] && run.end[b]) refE.set(id, relOf(run.end[a], run.end[b]));
  }
  const pairs = new Map<string, ClearPair>(), sinks = new Map<string, ClearSink>(), pops = new Map<string, ClearPop>();
  const back = Math.max(1, Math.round(CLEAR.popStep * hz)), hist: Vec3[][] = [];
  let wd = 0, ws = 0, wm = 0, samples = 0, wu = 0, wuAt = { a: '', b: '', t: 0 };
  const n = Math.ceil((T1 - T0) * hz);
  for (let s = 0; s <= n; s++) {
    const t = Math.min(T1, T0 + s / hz);
    samples++;
    const ps = run.poses(t), phase = run.beatAt(t);
    const P = keys.map((k) => ps.get(k)!);
    const B = keys.map((k, i) => worldBoxes({ key: k, piece: run.piece[k], pl: { piece: run.piece[k].id } as Placement, pos: P[i].pos, m: P[i].m, knee: P[i].knee }));
    const bb = B.map((os) => {
      const mn: Vec3 = [Infinity, Infinity, Infinity], mx: Vec3 = [-Infinity, -Infinity, -Infinity];
      for (const o of os) for (let k = 0; k < 3; k++) {
        const e = Math.abs(o.ax[0][k]) * o.h[0] + Math.abs(o.ax[1][k]) * o.h[1] + Math.abs(o.ax[2][k]) * o.h[2];
        mn[k] = Math.min(mn[k], o.c[k] - e); mx[k] = Math.max(mx[k], o.c[k] + e);
      }
      return [mn, mx] as const;
    });
    for (let i = 0; i < nK; i++) {
      const sink = -bb[i][0][1];
      if (sink > ws) ws = sink;
      if (sink > CLEAR.sink && sink > (sinks.get(keys[i])?.depth ?? 0)) sinks.set(keys[i], { key: keys[i], depth: sink, t, phase });
    }
    hist.push(P.map((p) => p.pos));
    if (hist.length > back + 1) hist.shift();
    if (hist.length === back + 1) for (let i = 0; i < nK; i++) {
      const d = Math.hypot(...sub3(hist[back][i], hist[0][i]));
      if (d > wm) wm = d;
      if (d > CLEAR.pop && d > (pops.get(keys[i])?.move ?? 0)) pops.set(keys[i], { key: keys[i], move: d, t, phase });
    }
    for (let i = 0; i < nK; i++) for (let j = i + 1; j < nK; j++) {
      const A = bb[i], C = bb[j], g = CLEAR.overlap, g0 = Math.min(g, wu); // (g0: also the deepest touch under the limit)
      if (A[0][0] > C[1][0] - g0 || C[0][0] > A[1][0] - g0 || A[0][1] > C[1][1] - g0 || C[0][1] > A[1][1] - g0 || A[0][2] > C[1][2] - g0 || C[0][2] > A[1][2] - g0) continue;
      let d = -Infinity;
      for (const x of B[i]) for (const y of B[j]) { const v = boxDepth(x, y); if (v > d) d = v; }
      if (d <= g0) continue;
      const id = `${keys[i]}|${keys[j]}`, r = relOf(P[i], P[j]);
      if (nearRel(r, refV.get(id)) || nearRel(r, refE.get(id))) continue;
      if (d > wu) { wu = d; wuAt = { a: keys[i], b: keys[j], t }; }
      if (d <= g) continue;
      if (d > wd) wd = d;
      const e = pairs.get(id) ?? { a: keys[i], b: keys[j], depth: 0, t, phase, from: t, to: t, samples: 0 };
      e.samples++; e.to = t;
      if (d > e.depth) { e.depth = d; e.t = t; e.phase = phase; }
      pairs.set(id, e);
    }
  }
  const P = [...pairs.values()].sort((a, b) => b.depth - a.depth);
  const S = [...sinks.values()].sort((a, b) => b.depth - a.depth);
  const M = [...pops.values()].sort((a, b) => b.move - a.move);
  return { hz, total: run.total, samples, pairs: P, sinks: S, pops: M, worst: { depth: wd, sink: ws, move: wm, any: wu, anyAt: wuAt }, ok: !P.length && !S.length && !M.length };
}
/** One line: the R2 verdict of a report. */
export const clearanceLine = (r: ClearReport): string =>
  `R2 ${r.ok ? 'OK' : 'FAIL'}: ${r.pairs.length} pairs over ${CLEAR.overlap} m (deepest unexcused ${r.worst.any.toFixed(3)} m, ${r.worst.anyAt.a} / ${r.worst.anyAt.b} at ${r.worst.anyAt.t.toFixed(3)} s), ` +
  `${r.sinks.length} ground misses (worst ${r.worst.sink.toFixed(3)} m), ${r.pops.length} speed spikes (worst ${r.worst.move.toFixed(3)} m per 1/60 s), ` +
  `${r.total.toFixed(3)} s at ${r.hz} Hz`;
