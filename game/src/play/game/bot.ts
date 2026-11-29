/**
 * The scripted player (__play.bot(true)): wins the level from a cold start with the same keys a player has. Runs at
 * the start of each game tick and writes ctx.input virtual keys / taps. Deterministic.
 */
import * as THREE from 'three';
import { STEP, type GameLike, type PlayCtx } from '../types';
import { RULES } from './rules';
import { INFO } from './info';
import { buildGrid, findPath } from './nav';

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), goal = new THREE.Vector3();
const keys: Record<string, boolean> = {};
const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

let path: number[] = [], pathT = 0, pathGoalX = 1e9, pathGoalZ = 1e9, gridT = -1;
/** route the bot round the level's solids: replan every second (or when the goal moves); returns the next waypoint */
function routed(ctx: PlayCtx, pos: THREE.Vector3, to: THREE.Vector3, dt: number): THREE.Vector3 {
  pathT -= dt;
  if (pathT <= 0 || Math.hypot(to.x - pathGoalX, to.z - pathGoalZ) > 8) {
    if (gridT !== ctx.level.trenchDone) { buildGrid(ctx.level, 3.6, () => false); gridT = ctx.level.trenchDone; }
    path = findPath(pos.x, pos.z, to.x, to.z); pathT = 1; pathGoalX = to.x; pathGoalZ = to.z;
  }
  while (path.length > 2 && Math.hypot(path[0] - pos.x, path[1] - pos.z) < 5) path.splice(0, 2);
  return wp.set(path[0] ?? to.x, 0, path[1] ?? to.z);
}
const wp = new THREE.Vector3();
function clear(): void { for (const k in keys) keys[k] = false; }
/** steer keys toward a world point from (pos, yaw); returns the distance */
function steer(pos: THREE.Vector3, yaw: number, to: THREE.Vector3, stopAt: number): number {
  const dx = to.x - pos.x, dz = to.z - pos.z, d = Math.hypot(dx, dz);
  const diff = wrap(Math.atan2(dx, dz) - yaw);
  if (d > stopAt) {
    if (diff > 0.08) keys.a = true; else if (diff < -0.08) keys.d = true;
    if (Math.abs(diff) < 1.2) keys.w = true;
  } else if (Math.abs(diff) > 0.15 && d > 1) {
    if (diff > 0) keys.a = true; else keys.d = true;
  }
  return d;
}

export function botTick(ctx: PlayCtx, game: GameLike, dt: number): void {
  const { input, ember, chimera, combine, machines, level } = ctx;
  clear();
  switch (game.phase) {
    case 'start':
      gridT = -1; path = [];
      input.tap('enter');
      break;
    case 'approach':
    case 'fight': {
      if (game.active !== 'KITSUNE') input.tap('1');
      const u = machines.units[game.active];
      const p = u.root.position;
      if (ember.state === 'tell' && Math.hypot(ember.target.x - p.x, ember.target.z - p.z) < RULES.tellFlee + 6) {
        // flee the bulge
        goal.set(p.x + (p.x - ember.target.x), 0, p.z + (p.z - ember.target.z));
        steer(p, u.yaw, goal, 0);
      } else if (ember.exposed) {
        // hold 34 m off the Ridgeback, on my side of it
        const dx = p.x - ember.pos.x, dz = p.z - ember.pos.z, d = Math.hypot(dx, dz) || 1;
        goal.set(ember.pos.x + (dx / d) * 34, 0, ember.pos.z + (dz / d) * 34);
        level.clampToArena(goal);
        steer(p, u.yaw, routed(ctx, p, goal, dt), 4);
        keys.j = true;
        if (u.specialCd <= 0) input.tap('k');
      } else {
        goal.set(0, 0, -55);
        steer(p, u.yaw, routed(ctx, p, goal, dt), 6);
      }
      if (game.phase === 'fight' && game.link >= 1 && level.trenchDone >= 4) input.tap('enter');
      break;
    }
    case 'build': {
      const n = combine.nextTap;
      if (n <= STEP * 0.75 && n > -0.1) input.tap('space'); // R3 d: taps are on Space (Enter held = skip)
      keys.j = true; // R3 a: covering fire the whole build
      if ((ember.state === 'tell' || ember.state === 'slam') && INFO.guardCd <= 0) input.tap('k'); // R3 b
      break;
    }
    case 'chimera': {
      const head = chimera.headPos(v1);
      if (ember.exposed) {
        ember.corePos(v2);
        const reach = RULES.strikeReach * (1 + RULES.perfectReach * combine.perfects);
        const dCore = head.distanceTo(v2);
        if (ember.coreOpen > 0.25 && dCore <= reach - 2) { input.tap('enter'); break; }
        goal.set(ember.pos.x, 0, ember.pos.z);
        const d = steer(chimera.pos, chimera.yaw, goal, 16);
        if (d < 30 && chimera.chargeCd <= 0 && !chimera.charging && ember.coreOpen <= 0) input.tap('k');
        keys.j = true;
      } else if (ember.state === 'tell') {
        keys.space = true;
      }
      break;
    }
    case 'lose':
      gridT = -1; path = [];
      input.tap('r');
      break;
    default:
      break;
  }
  input.setVirtual(keys);
}
