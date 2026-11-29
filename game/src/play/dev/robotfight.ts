/**
 * Round 5 (R19, robot fighting owner; dev only, never imported by the game): checks and stills for the robots' fighting
 * tracks (machines/styles.ts) in the machines viewer:
 *   node tools/shots.mjs "play-machines.html?view=one&id=KITSUNE&form=stand" --eval "await import('/src/play/dev/robotfight.ts')" ...
 *   __rf2.clash(id, step)   every move track (combo, POWER, dash, dash attack, air, guard, counter) every `step` of u, the
 *                           run cycle at full speed, the air / glide poses: the pairs of groups whose crossing count grew
 *                           over the bind pose (dev/teenclash.ts), as {pose: {pair: [rest, now]}}
 *   __rf2.pose(id, move, u) pose one move ('combo0'..'combo3', 'power', 'dash', 'dashAtk', 'air', 'guard', 'counter',
 *                           'run' with u = walk phase / 2PI) for a still (__shot renders it)
 */
import * as THREE from 'three';
import { STYLES, type Key } from '../machines/styles';
import { grown, pairCounts } from './teenclash';
import type { MachineId, MachinesLike } from '../types';

type Life = { teen: { mesh: THREE.SkinnedMesh; last: Record<string, number> } | null };
const W = window as unknown as { __machines: { api: MachinesLike; life: Record<MachineId, Life> } };
const api = W.__machines.api, life = W.__machines.life;

function tracks(id: MachineId): Record<string, Key[]> {
  const s = STYLES[id], out: Record<string, Key[]> = {};
  s.combo.forEach((m, i) => { out[`combo${i}`] = m.keys; });
  out.power = s.power.keys; out.dash = s.dash.keys;
  if (s.dashAtk) out.dashAtk = s.dashAtk.keys;
  if (s.air) out.air = s.air.keys;
  if (s.guard) { out.guard = s.guard.keys; out.counter = s.guard.counter.keys; }
  return out;
}
function pose(id: MachineId, name: string, u: number): Record<string, number> | undefined {
  const unit = api.units[id];
  if (name === 'run') {
    unit.speed = STYLES[id].run;
    api.formAnim!(id, u * Math.PI * 2, 1, -1, 0, 0);
    api.robotAnim!(id, { track: null, trackW: 0, keepWalk: 0, lean: 9, bank: 0 });
  } else {
    unit.speed = 0;
    const t = tracks(id)[name];
    api.formAnim!(id, 0, 0, 0, u, 0);
    api.robotAnim!(id, { track: t, trackW: 1, keepWalk: 0, lean: 0, bank: 0 });
  }
  api.update(1 / 60, 0);
  return life[id].teen?.last;
}
function clash(id: MachineId, step = 0.05): unknown {
  const R = life[id].teen; if (!R) return 'no teen robot';
  const sk = R.mesh.skeleton;
  const keep = { p: R.mesh.position.clone(), r: R.mesh.rotation.clone() };
  sk.pose(); R.mesh.position.set(0, 0, 0); R.mesh.rotation.set(0, 0, 0);
  const rest = pairCounts(R.mesh);
  R.mesh.position.copy(keep.p); R.mesh.rotation.copy(keep.r);
  const bad: Record<string, Record<string, [number, number]>> = {};
  let n = 0;
  const run = (name: string, u: number): void => { pose(id, name, u); n++; const g = grown(pairCounts(R.mesh), rest); if (Object.keys(g).length) bad[`${name}@${u.toFixed(2)}`] = g; };
  // the idle pose first (what the rig already does at rest: pairs bad here are not the tracks' doing)
  api.units[id].speed = 0; api.formAnim!(id, 0, 0, -1, 0, 0); api.robotAnim!(id, { track: null, trackW: 0, keepWalk: 0, lean: 0, bank: 0 }); api.update(1 / 60, 0);
  const idle = grown(pairCounts(R.mesh), rest);
  for (const name of Object.keys(tracks(id))) for (let u = 0; u <= 1.0001; u += step) run(name, u);
  for (let k = 0; k < 8; k++) run('run', k / 8);
  pose(id, 'combo0', 0);
  // pairs already bad in the idle pose are listed once and dropped from the poses
  for (const k in bad) { for (const pr in idle) if (bad[k][pr] && bad[k][pr][1] <= idle[pr][1] * 1.6 + 40) delete bad[k][pr]; if (!Object.keys(bad[k]).length) delete bad[k]; }
  return { restPairs: Object.keys(rest).length, poses: n, idle, bad };
}
(window as unknown as { __rf2: unknown }).__rf2 = { clash, pose, tracks };
