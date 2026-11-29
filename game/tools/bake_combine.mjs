#!/usr/bin/env node
/**
 * Bake the CHIMERA combine for the play page. Runs the sandbox planner in node (an esbuild bundle of a tiny TS entry that
 * imports comboPacePlan from the sandbox folder) and writes:
 *   public/assets/play/chimera-plan.bin   Float32 little-endian, [frame][key][8] = px py pz qx qy qz qw knee(deg)
 *   public/assets/play/chimera-plan.json  header: keys (row order), rate, frames, total, beats, lockAt, stage, unitOf, units
 *                                         plus (28 Nov, additive) pace, duration, beatAt, stageLocks, modules, startPoses,
 *                                         site, site_radius, gunKeys, r2 (the pass-through numbers of Rulings R2)
 * Frame: the beast space of COMBOS.CHIMERA_V2 (origin on the ground at the build site, beast faces +Z). Poses are of each
 * PIECE frame (origin at the piece box centre, axes as Piece.size). knee = middle joint (0 for pieces without one).
 *
 *   node tools/bake_combine.mjs [--sandbox <dir>] [--combo CHIMERA_V2] [--pace spec|game] [--rate 30] [--checks] [--no-r2]
 * --sandbox defaults to src/sandbox. --pace defaults to spec (the FAST plan, Rulings of 28 Nov R1; 'game' is the 25 s
 * sandbox plan). --checks also runs comboChecks and stores them (slower). The R2 scan (120 Hz, oriented boxes) runs
 * unless --no-r2.
 */
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const sandbox = path.resolve(ROOT, opt('sandbox', 'src/sandbox'));
const combo = opt('combo', 'CHIMERA_V2');
const pace = opt('pace', 'spec');
if (pace !== 'spec' && pace !== 'game') throw new Error(`--pace must be spec or game, got ${pace}`);
const rate = Number(opt('rate', '30'));
const checks = args.includes('--checks');
const doR2 = !args.includes('--no-r2');
const work = path.resolve(ROOT, '../.work/resume/prep/bake');
const outDir = path.join(ROOT, 'public/assets/play');
fs.mkdirSync(work, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const entry = path.join(work, 'entry.ts');
fs.writeFileSync(entry, `
import { comboPacePlan, comboChecks } from ${JSON.stringify(path.join(sandbox, 'combine.ts'))};
import { pieceBoxes } from ${JSON.stringify(path.join(sandbox, 'measure.ts'))};
import { PIECES, VEHICLES } from ${JSON.stringify(path.join(sandbox, 'data.ts'))};
export { comboPacePlan, comboChecks, pieceBoxes, PIECES, VEHICLES };
`);
const bundle = path.join(work, 'bundle.mjs');
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: bundle, logLevel: 'error' });
const mod = await import(pathToFileURL(bundle).href + `?t=${process.hrtime.bigint()}`);

const t0 = process.hrtime.bigint();
console.log(`planning ${combo} pace ${pace} from ${sandbox} ...`);
const plan = mod.comboPacePlan(combo, pace);
const planS = Number(process.hrtime.bigint() - t0) / 1e9;
console.log(`planned in ${planS.toFixed(1)} s: total ${plan.total.toFixed(2)} s, ${plan.keys.length} keys`);

// row-major Mat3 -> quaternion [x y z w]
function quat(m) {
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = m;
  const tr = m00 + m11 + m22;
  let x, y, z, w;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); w = 0.25 / s; x = (m21 - m12) * s; y = (m02 - m20) * s; z = (m10 - m01) * s; }
  else if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s; }
  else if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s; }
  else { const s = 2 * Math.sqrt(1 + m22 - m00 - m11); w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s; }
  const l = Math.hypot(x, y, z, w) || 1;
  return [x / l, y / l, z / l, w / l];
}

const keys = plan.keys.slice();
const frames = Math.ceil(plan.total * rate) + 1;
const S = 8;
const data = new Float32Array(frames * keys.length * S);
let prev = new Map();
for (let f = 0; f < frames; f++) {
  const t = Math.min(plan.total, f / rate);
  const poses = plan.poses(t);
  for (let i = 0; i < keys.length; i++) {
    const p = poses.get(keys[i]) ?? plan.pose(keys[i], t);
    let q = quat(p.m);
    const pq = prev.get(i);
    if (pq && pq[0] * q[0] + pq[1] * q[1] + pq[2] * q[2] + pq[3] * q[3] < 0) q = q.map((v) => -v); // keep the hemisphere
    prev.set(i, q);
    const o = (f * keys.length + i) * S;
    data[o] = p.pos[0]; data[o + 1] = p.pos[1]; data[o + 2] = p.pos[2];
    data[o + 3] = q[0]; data[o + 4] = q[1]; data[o + 5] = q[2]; data[o + 6] = q[3];
    data[o + 7] = p.knee ?? 0;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Oriented boxes (piece frame boxes from measure.pieceBoxes, so hinged pieces are two boxes and the tail rack has its
// nine tails) for site_radius and the R2 scan.
// ---------------------------------------------------------------------------------------------------------------
const mul3 = (a, b) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; return o; };
const ap3 = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const tr3 = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
function obbs(piece, ps) {
  return mod.pieceBoxes(piece, ps.knee || 0).map((sb) => {
    const M = mul3(ps.m, sb.m), c = ap3(ps.m, sb.c);
    return { c: [ps.pos[0] + c[0], ps.pos[1] + c[1], ps.pos[2] + c[2]], ax: [[M[0], M[3], M[6]], [M[1], M[4], M[7]], [M[2], M[5], M[8]]], h: [sb.s[0] / 2, sb.s[1] / 2, sb.s[2] / 2] };
  });
}
function corners(o, fn) {
  for (let i = 0; i < 8; i++) {
    const a = i & 1 ? 1 : -1, b = i & 2 ? 1 : -1, c = i & 4 ? 1 : -1;
    fn(o.c[0] + a * o.ax[0][0] * o.h[0] + b * o.ax[1][0] * o.h[1] + c * o.ax[2][0] * o.h[2],
      o.c[1] + a * o.ax[0][1] * o.h[0] + b * o.ax[1][1] * o.h[1] + c * o.ax[2][1] * o.h[2],
      o.c[2] + a * o.ax[0][2] * o.h[0] + b * o.ax[1][2] * o.h[1] + c * o.ax[2][2] * o.h[2]);
  }
}
const ext = (o, k) => Math.abs(o.ax[0][k]) * o.h[0] + Math.abs(o.ax[1][k]) * o.h[1] + Math.abs(o.ax[2][k]) * o.h[2];
function depth(a, b) { // SAT penetration depth (< 0: separated)
  const d = [b.c[0] - a.c[0], b.c[1] - a.c[1], b.c[2] - a.c[2]];
  const axes = [...a.ax, ...b.ax];
  for (const u of a.ax) for (const v of b.ax) { const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...c); if (l > 1e-6) axes.push([c[0] / l, c[1] / l, c[2] / l]); }
  let best = Infinity;
  for (const L of axes) {
    const pr = (o) => Math.abs(o.ax[0][0] * L[0] + o.ax[0][1] * L[1] + o.ax[0][2] * L[2]) * o.h[0] + Math.abs(o.ax[1][0] * L[0] + o.ax[1][1] * L[1] + o.ax[1][2] * L[2]) * o.h[1] + Math.abs(o.ax[2][0] * L[0] + o.ax[2][1] * L[1] + o.ax[2][2] * L[2]) * o.h[2];
    const ov = pr(a) + pr(b) - Math.abs(d[0] * L[0] + d[1] * L[1] + d[2] * L[2]);
    if (ov < best) best = ov;
    if (best < 0) return best;
  }
  return best;
}
const relPose = (A, B) => { const t = tr3(A.m); const dp = [B.pos[0] - A.pos[0], B.pos[1] - A.pos[1], B.pos[2] - A.pos[2]]; return { pos: ap3(t, dp), m: mul3(t, B.m) }; };
const angDeg = (m) => Math.acos(Math.max(-1, Math.min(1, (m[0] + m[4] + m[8] - 1) / 2))) * 180 / Math.PI;
function nearRel(r, ref) {
  if (!ref) return false;
  const dp = Math.hypot(r.pos[0] - ref.pos[0], r.pos[1] - ref.pos[1], r.pos[2] - ref.pos[2]);
  return dp <= 0.25 && angDeg(mul3(tr3(ref.m), r.m)) <= 5;
}

// reference relative poses: same vehicle (plan.local) and finished beast (plan.end)
const refVeh = new Map(), refEnd = new Map();
for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
  const a = keys[i], b = keys[j], id = `${a}|${b}`;
  if (plan.unitOf[a] === plan.unitOf[b] && plan.local[a] && plan.local[b]) refVeh.set(id, relPose(plan.local[a], plan.local[b]));
  if (plan.end[a] && plan.end[b]) refEnd.set(id, relPose(plan.end[a], plan.end[b]));
}

const HZ = 120;
const n = Math.ceil(plan.total * HZ) + 1;
let siteR = 0, worstSink = { d: 0, key: '', t: 0 }, worstPop = { d: 0, key: '', t: 0 };
const popKeys = new Map(); // key -> worst move over 1.2 m per 1/60 s
const pairs = new Map(); // id -> {d, t, n (samples over 0.10)}
const lastPos = new Map(); // positions 2 samples back (1/60 s)
const hist = [];
const t1 = process.hrtime.bigint();
for (let s = 0; s < n; s++) {
  const t = Math.min(plan.total, s / HZ);
  const poses = plan.poses(t);
  const P = keys.map((k) => poses.get(k) ?? plan.pose(k, t));
  const B = keys.map((k, i) => obbs(plan.piece[k], P[i]));
  for (let i = 0; i < keys.length; i++) {
    for (const o of B[i]) corners(o, (x, y, z) => {
      const r = Math.hypot(x, z); if (r > siteR) siteR = r;
      if (-y > worstSink.d) worstSink = { d: -y, key: keys[i], t };
    });
  }
  hist.push(P.map((p) => p.pos));
  if (hist.length > 3) hist.shift();
  if (hist.length === 3) for (let i = 0; i < keys.length; i++) {
    const a = hist[0][i], b = hist[2][i], d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (d > worstPop.d) worstPop = { d, key: keys[i], t };
    if (d > 1.2 && d > (popKeys.get(keys[i])?.d ?? 0)) popKeys.set(keys[i], { d, t });
  }
  if (!doR2) continue;
  // broad phase: axis-aligned bounds per key
  const bb = B.map((os) => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (const o of os) for (let k = 0; k < 3; k++) { const e = ext(o, k); mn[k] = Math.min(mn[k], o.c[k] - e); mx[k] = Math.max(mx[k], o.c[k] + e); } return [mn, mx]; });
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const A = bb[i], C = bb[j];
    if (A[0][0] > C[1][0] - 0.1 || C[0][0] > A[1][0] - 0.1 || A[0][1] > C[1][1] - 0.1 || C[0][1] > A[1][1] - 0.1 || A[0][2] > C[1][2] - 0.1 || C[0][2] > A[1][2] - 0.1) continue;
    let d = -Infinity;
    for (const oa of B[i]) for (const ob of B[j]) { const x = depth(oa, ob); if (x > d) d = x; }
    if (d <= 0.10) continue;
    const id = `${keys[i]}|${keys[j]}`, r = relPose(P[i], P[j]);
    if (nearRel(r, refVeh.get(id)) || nearRel(r, refEnd.get(id))) continue;
    const e = pairs.get(id) ?? { d: 0, t: 0, from: t, to: t, n: 0 };
    e.n++; e.to = t; if (d > e.d) { e.d = d; e.t = t; }
    pairs.set(id, e);
  }
}
const scanS = Number(process.hrtime.bigint() - t1) / 1e9;
const bad = [...pairs.entries()].sort((a, b) => b[1].d - a[1].d).map(([id, e]) => ({ pair: id, depth: +e.d.toFixed(3), at: +e.t.toFixed(3), from: +e.from.toFixed(3), to: +e.to.toFixed(3), samples: e.n }));
const r2 = doR2 ? {
  hz: HZ, seconds: +scanS.toFixed(1),
  overlap: { limit: 0.10, ok: bad.length === 0, pairs: bad.length, worst: bad.slice(0, 40) },
  sink: { limit: 0.05, ok: worstSink.d <= 0.05, depth: +worstSink.d.toFixed(3), key: worstSink.key, at: +worstSink.t.toFixed(3) },
  pop: { limit: 1.2, step: 1 / 60, ok: worstPop.d <= 1.2, move: +worstPop.d.toFixed(3), key: worstPop.key, at: +worstPop.t.toFixed(3),
    over: [...popKeys.entries()].sort((a, b) => b[1].d - a[1].d).map(([key, e]) => ({ key, move: +e.d.toFixed(3), at: +e.t.toFixed(3) })) },
  note: 'planner-space only (modules vs modules and ground y=0); the Ridgeback, level props and the call drive are not in the plan',
} : null;
if (r2) {
  console.log(`R2 keys over 1.2 m per 1/60 s: ${popKeys.size}`);
  console.log(`R2 scan ${HZ} Hz in ${scanS.toFixed(1)} s: overlap pairs over 0.10 m: ${bad.length}; sink ${r2.sink.depth} m (${r2.sink.key}); max move per 1/60 s ${r2.pop.move} m (${r2.pop.key})`);
  for (const b of bad.slice(0, 15)) console.log(`  ${b.pair} depth ${b.depth} at ${b.at} s (${b.from}..${b.to})`);
}

// ---------------------------------------------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------------------------------------------
const stage = {};
for (const a of plan.arrivals) stage[a.key] = a.stage;
const stageLocks = plan.stages.map((name) => {
  const ks = Object.keys(stage).filter((k) => stage[k] === name);
  return { stage: name, t: Math.max(...ks.map((k) => plan.lockAt[k] ?? 0)), keys: ks };
}).filter((s) => s.keys.length).sort((a, b) => a.t - b.t);
const unitOfKey = plan.unitOf;
const unitById = Object.fromEntries(plan.units.map((u) => [u.id, u]));
const modules = {};
for (const k of keys) {
  const u = unitById[unitOfKey[k]];
  const launch = plan.leaveAt[k] ?? plan.jackAt?.[k] ?? (u ? u.driveT[0] : 0);
  modules[k] = { unit: unitOfKey[k], launch, lock: plan.lockAt[k] ?? plan.total, stage: stage[k] ?? null, size: plan.piece[k].size };
}
// gun modules for Rulings R3 (a): the pieces data.ts names as guns (asp.gun 'gun pod', beh.mortar 'stack mortar',
// phx.gun 'weapons pack', kit.mask 'roof weapon station', kit.tail 'nine launcher tails'), kept only if data.ts has them
const GUN_IDS = ['asp.gun', 'beh.mortar', 'phx.gun', 'kit.mask', 'kit.tail'];
const gunPieces = new Set(mod.PIECES.filter((p) => GUN_IDS.includes(p.id)).map((p) => p.id));
const gunKeys = keys.filter((k) => gunPieces.has(plan.piece[k].id));
const beatAt = Object.fromEntries(plan.beats.map((b) => [b.name, b.start]));

const header = {
  version: 2,
  combo, pace, source: path.relative(ROOT, sandbox) || sandbox, baked: 'tools/bake_combine.mjs',
  total: plan.total, duration: plan.total, rate, frames, stride: S, layout: 'px py pz qx qy qz qw knee',
  keys,
  beats: plan.beats,
  beatAt,
  riseAt: plan.riseAt,
  lockAt: plan.lockAt,
  leaveAt: plan.leaveAt,
  stage,
  stages: plan.stages,
  stageLocks,
  modules,
  order: plan.order,
  unitOf: plan.unitOf,
  units: plan.units.map((u) => ({ id: u.id, core: u.core, keys: u.keys, start: u.start, stage: u.stage, driveT: u.driveT, lockT: u.lockT })),
  startPoses: Object.fromEntries(plan.units.map((u) => [u.id, { pos: u.start.pos, yaw: u.start.yaw }])),
  site: { centre: [0, 0, 0], yaw: 0, frame: 'beast frame = site frame (origin on the ground at the site centre, faces +Z)' },
  site_radius: siteR + 2,
  gunKeys,
  r2,
  planSeconds: planS,
};
if (checks) {
  const c0 = process.hrtime.bigint();
  header.checks = mod.comboChecks(combo, plan);
  console.log(`checks in ${(Number(process.hrtime.bigint() - c0) / 1e9).toFixed(1)} s`);
  for (const c of header.checks) console.log(`  ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.value}`);
}
console.log(`duration ${plan.total.toFixed(2)} s, site_radius ${header.site_radius.toFixed(2)} m, gun keys ${gunKeys.join(' ')}`);
console.log(`stage locks: ${stageLocks.map((s) => `${s.stage}@${s.t.toFixed(2)}`).join(', ')}`);
const base = combo === 'CHIMERA_V2' ? 'chimera-plan' : `${combo.toLowerCase()}-plan`;
fs.writeFileSync(path.join(outDir, `${base}.bin`), Buffer.from(data.buffer));
fs.writeFileSync(path.join(outDir, `${base}.json`), JSON.stringify(header, null, 1));
console.log(`wrote ${base}.bin (${(data.byteLength / 1024).toFixed(0)} KB, ${frames} frames x ${keys.length} keys) and ${base}.json`);
