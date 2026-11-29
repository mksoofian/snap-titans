#!/usr/bin/env node
/**
 * Frame pack of the assembly: one capture every STEP seconds from SNAP through the sequence, then contact sheets.
 *   node tools/framepack.mjs <prefix> [--step 0.25] [--from 0] [--to 10.8] [--cols 4] [--query "&autosnap=1"] [--z 190]
 * Writes captures/<prefix>-fNN.png (960x540) and captures/<prefix>-sheetN.png (4x4 tiles of 480x270).
 */
import { spawnSync } from 'node:child_process';
const a = process.argv.slice(2);
const prefix = a[0] || 'seq/pack';
const opt = (n, d) => { const i = a.indexOf('--' + n); return i >= 0 ? a[i + 1] : d; };
const step = +opt('step', 0.25), from = +opt('from', 0), to = +opt('to', 10.8), cols = +opt('cols', 4), z = +opt('z', 190);
const query = opt('query', '&autosnap=1');
const shots = [];
const setup = `__snap.game.squad.place(0, ${z}, 16, 18); __snap.keys({w:true}); __snap.advance(0.6); __snap.keys({}); __snap.startAssembly();`;
let t = 0, k = 0;
const names = [];
for (let s = from; s <= to + 1e-6; s += step) {
  const d = +(s - t).toFixed(4); t = s;
  const name = `f${String(k++).padStart(2, '0')}`;
  names.push(name);
  shots.push('--shot', `${name}=${k === 1 ? setup : ''} ${d > 0 ? `__snap.advance(${d})` : '__snap.advance(0.0001)'}`);
}
const r = spawnSync('node', ['tools/shots.mjs', `index.html?manual=1&w=960&h=540${query}`, ...shots, '--out', `captures/${prefix}`], { stdio: 'inherit' });
if (r.status !== 0) process.exit(r.status ?? 1);
// contact sheets of 16
const sheets = [];
for (let i = 0; i < names.length; i += 16) {
  const files = names.slice(i, i + 16).map((n) => `captures/${prefix}-${n}.png`).join(',');
  sheets.push('--shot', `sheet${i / 16}=void 0`);
  const rr = spawnSync('node', ['tools/shots.mjs', `sheet.html?cols=${cols}&w=480&files=${files}`, '--size', `${cols * 480}x${Math.ceil(Math.min(16, names.length - i) / cols) * 270}`, '--shot', `sheet${i / 16}=void 0`, '--out', `captures/${prefix}`], { stdio: 'inherit' });
  if (rr.status !== 0) process.exit(rr.status ?? 1);
}
