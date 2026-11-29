#!/usr/bin/env node
/**
 * Clearance report of a combine run (Rulings of 28 Nov, R2): measure.clearanceReport over the whole run at 120 Hz.
 * Prints the worst 30 pair overlaps (time, phase, depth), the ground misses, the speed spikes and a one-line total.
 *
 *   node tools/combine_clearance.mjs --combo CHIMERA_V2 --pace spec      plan it now (spec | game | real)
 *   node tools/combine_clearance.mjs --plan public/assets/play/chimera-plan.json   read a baked play file (json + bin),
 *                                                                        sampled at 120 Hz between its frames
 *   [--hz 120] [--top 30] [--json out.json] [--sandbox src/sandbox]
 * --pace game uses comboPacePlan (the stored real tweaks), like the sandbox page. Takes no machine lock (no browser).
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
const planFile = opt('plan', null);
const hz = Number(opt('hz', '120'));
const top = Number(opt('top', '30'));
const jsonOut = opt('json', null);
const work = path.resolve(ROOT, '../.work/resume/clearance-fix/tool');
fs.mkdirSync(work, { recursive: true });

const entry = path.join(work, 'entry.ts');
fs.writeFileSync(entry, `
export { comboPacePlan } from ${JSON.stringify(path.join(sandbox, 'combine.ts'))};
export { clearanceReport, clearanceLine, CLEAR } from ${JSON.stringify(path.join(sandbox, 'measure.ts'))};
export { PIECE_BY_ID } from ${JSON.stringify(path.join(sandbox, 'data.ts'))};
`);
const bundle = path.join(work, `bundle-${process.pid}.mjs`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: bundle, logLevel: 'error' });
const mod = await import(pathToFileURL(bundle).href);
fs.rmSync(bundle, { force: true });

// quaternion [x y z w] -> row-major Mat3
const qm = ([x, y, z, w]) => [
  1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
  2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
  2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
function slerp(a, b, u) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map((v) => -v); d = -d; }
  if (d > 0.9995) { const q = a.map((v, i) => v + (b[i] - v) * u); const l = Math.hypot(...q); return q.map((v) => v / l); }
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - u) * th) / s, wb = Math.sin(u * th) / s;
  return a.map((v, i) => v * wa + b[i] * wb);
}

let run, label;
const t0 = Date.now();
if (planFile) {
  const jp = path.resolve(process.cwd(), planFile);
  const h = JSON.parse(fs.readFileSync(jp, 'utf8'));
  const buf = fs.readFileSync(jp.replace(/\.json$/, '.bin'));
  const data = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const keys = h.keys, S = h.stride ?? 8, K = keys.length, F = h.frames, rate = h.rate;
  const piece = Object.fromEntries(keys.map((k) => [k, mod.PIECE_BY_ID[k.split('#')[0]]]));
  const frame = (f) => { const o = new Map(); for (let i = 0; i < K; i++) { const b = (f * K + i) * S; o.set(keys[i], { pos: [data[b], data[b + 1], data[b + 2]], q: [data[b + 3], data[b + 4], data[b + 5], data[b + 6]], knee: data[b + 7] }); } return o; };
  const asPose = (p) => ({ pos: p.pos, m: qm(p.q), knee: p.knee || 0 });
  const first = frame(0), last = frame(F - 1);
  const local = Object.fromEntries(keys.map((k) => [k, asPose(first.get(k))]));
  const end = Object.fromEntries(keys.map((k) => [k, asPose(last.get(k))]));
  const beats = h.beats;
  run = {
    keys, total: h.total, piece, unitOf: h.unitOf, local, end,
    beatAt: (t) => { let n = beats[0].name; for (const b of beats) if (t >= b.start) n = b.name; return n; },
    poses(t) {
      const x = Math.min(F - 1, Math.max(0, t * rate)), f0 = Math.floor(x), f1 = Math.min(F - 1, f0 + 1), u = x - f0;
      const A = frame(f0), B = frame(f1), out = new Map();
      for (const k of keys) {
        const a = A.get(k), b = B.get(k);
        out.set(k, { pos: a.pos.map((v, i) => v + (b.pos[i] - v) * u), m: qm(slerp(a.q, b.q, u)), knee: a.knee + (b.knee - a.knee) * u });
      }
      return out;
    },
  };
  label = `${path.relative(ROOT, jp)} (${h.combo} pace ${h.pace}, ${rate} Hz frames)`;
} else {
  const plan = mod.comboPacePlan(combo, pace);
  run = plan;
  label = `${combo} pace ${pace} (planned in ${((Date.now() - t0) / 1000).toFixed(1)} s, repairs ${plan.repairs})`;
}
const t1 = Date.now();
const r = mod.clearanceReport(run, { hz });
const f3 = (v) => v.toFixed(3);
console.log(`${label}: total ${f3(run.total)} s, ${run.keys.length} keys, scan ${((Date.now() - t1) / 1000).toFixed(1)} s`);
console.log(`worst ${Math.min(top, r.pairs.length)} of ${r.pairs.length} pair overlaps over ${mod.CLEAR.overlap} m:`);
for (const p of r.pairs.slice(0, top)) console.log(`  ${p.a.padEnd(14)} ${p.b.padEnd(14)} depth ${f3(p.depth)} at ${f3(p.t)} s ${p.phase.padEnd(7)} (${f3(p.from)}..${f3(p.to)}, ${p.samples} samples)`);
console.log(`ground misses over ${mod.CLEAR.sink} m: ${r.sinks.length}`);
for (const s of r.sinks.slice(0, top)) console.log(`  ${s.key.padEnd(14)} ${f3(s.depth)} m at ${f3(s.t)} s ${s.phase}`);
console.log(`speed spikes over ${mod.CLEAR.pop} m per 1/60 s: ${r.pops.length}`);
for (const s of r.pops.slice(0, top)) console.log(`  ${s.key.padEnd(14)} ${f3(s.move)} m at ${f3(s.t)} s ${s.phase}`);
console.log(mod.clearanceLine(r));
if (jsonOut) fs.writeFileSync(path.resolve(process.cwd(), jsonOut), JSON.stringify({ label, ...r }, null, 1));
process.exit(r.ok ? 0 : 1);
