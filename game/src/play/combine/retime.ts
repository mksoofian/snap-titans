/**
 * Speed-limit retime of the baked plan (R2: no module moves more than 1.2 m in one 1/60 s step).
 * The fast plan (pace spec) has BURST kicks and drops near 180 m/s. Rather than change the paths (the sandbox planner
 * owns them), the build clock runs slower over exactly those frames: for each 1/30 s bin interval the playback rate is
 * limited so the fastest module centre moves at most `limit` per 1/60 s step (rotation of big boxes counts a little).
 * Each bin keeps its own rate (no widening: the build must stay inside the R1 time budget). When the plan is re-baked clean
 * the retime is the identity (rate 1 everywhere). All read from the file at run time; nothing hard-coded.
 */
import type { BakedPlan } from '../types';

export interface Retime {
  /** played (build-clock) seconds at each plan frame; length = frames */
  tw: Float64Array;
  baked: number;
  played: number;
  /** the per-1/60-step limit that was used (m) */
  limit: number;
  /** plan seconds -> played seconds */
  toPlay(t: number): number;
  /** played seconds -> plan seconds (monotonic cursor, cheap when called in order) */
  toPlan(tau: number): number;
}

/** per 1/30 s bin interval: the fastest module centre move plus rotWeight x its box corner's rotation sweep (m) */
function binMoves(plan: BakedPlan, rotWeight: number): Float64Array {
  const H = plan.header, d = plan.data, n = H.keys.length, S = H.stride, F = H.frames;
  const half = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = H.modules?.[H.keys[i]]?.size;
    half[i] = s ? 0.5 * Math.hypot(s[0], s[1], s[2]) : 1;
  }
  const move = new Float64Array(Math.max(1, F - 1));
  for (let f = 0; f < F - 1; f++) {
    let m = 0;
    for (let i = 0; i < n; i++) {
      const a = (f * n + i) * S, c = ((f + 1) * n + i) * S;
      const dp = Math.hypot(d[c] - d[a], d[c + 1] - d[a + 1], d[c + 2] - d[a + 2]);
      const dot = Math.min(1, Math.abs(d[a + 3] * d[c + 3] + d[a + 4] * d[c + 4] + d[a + 5] * d[c + 5] + d[a + 6] * d[c + 6]));
      const v = dp + rotWeight * 2 * Math.acos(dot) * half[i];
      if (v > m) m = v;
    }
    move[f] = m;
  }
  return move;
}

/** a Retime (same interface) from a monotonic time map tw[f] (played seconds at each plan frame) */
function retimeOf(tw: Float64Array, F: number, rate: number, limit: number): Retime {
  const baked = (F - 1) / rate, played = tw[F - 1];
  let cur = 0;
  return {
    tw, baked, played, limit,
    toPlay(t) {
      if (F < 2) return 0;
      const f = Math.min(F - 1, Math.max(0, t * rate));
      const f0 = Math.min(F - 2, Math.floor(f));
      return tw[f0] + (tw[f0 + 1] - tw[f0]) * (f - f0);
    },
    toPlan(tau) {
      if (F < 2) return 0;
      if (tau <= 0) { cur = 0; return 0; }
      if (tau >= played) { cur = F - 2; return baked; }
      if (tw[cur] > tau) cur = 0;
      while (cur < F - 2 && tw[cur + 1] < tau) cur++;
      const u = (tau - tw[cur]) / Math.max(1e-9, tw[cur + 1] - tw[cur]);
      return (cur + u) / rate;
    },
  };
}

/**
 * R16 (TEEN cutscene, 29 Nov): the build played as a SHORT cutscene. `keys` are [played s, plan s] pairs (monotonic,
 * starting at [0, 0]): between them the plan plays at the pair's slope (fast through the flights, slower on the locks),
 * and never faster than `stepLimit` m of module travel per 1/60 s (a readable whip, not a teleport). The paths are the
 * baked, clearance-checked ones: only the clock changes, so no two pieces pass through each other.
 */
export function buildWarp(plan: BakedPlan, keys: readonly (readonly [number, number])[], stepLimit = 3, rotWeight = 0.3): Retime {
  const H = plan.header, F = H.frames, rate = H.rate;
  const move = binMoves(plan, rotWeight);
  const slope = (tPlan: number): number => {
    for (let i = 1; i < keys.length; i++) {
      if (tPlan <= keys[i][1] || i === keys.length - 1) {
        const dp = keys[i][1] - keys[i - 1][1], dq = keys[i][0] - keys[i - 1][0];
        return dq > 1e-6 ? Math.max(0.05, dp / dq) : 1;
      }
    }
    return 1;
  };
  const tw = new Float64Array(F);
  for (let f = 0; f < F - 1; f++) {
    const r = Math.min(slope((f + 0.5) / rate), (2 * stepLimit) / Math.max(1e-6, move[f]));
    tw[f + 1] = tw[f] + 1 / rate / r;
  }
  return retimeOf(tw, F, rate, stepLimit);
}

export function buildRetime(plan: BakedPlan, maxPlayed: number, stepLimit = 1.2, rotWeight = 0.3): Retime {
  const H = plan.header, d = plan.data, n = H.keys.length, S = H.stride, F = H.frames, rate = H.rate;
  const half = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = H.modules?.[H.keys[i]]?.size;
    half[i] = s ? 0.5 * Math.hypot(s[0], s[1], s[2]) : 1;
  }
  // move per bin interval (m): fastest module centre plus rotWeight x the rotation sweep of its box corner (integrator,
  // 28 Nov: 0.3 trims the 2-3 m per 1/60 s tip sweeps of the shell wing and rotor the clearance check flagged)
  const move = new Float64Array(Math.max(1, F - 1));
  for (let f = 0; f < F - 1; f++) {
    let m = 0;
    for (let i = 0; i < n; i++) {
      const a = (f * n + i) * S, c = ((f + 1) * n + i) * S;
      const dp = Math.hypot(d[c] - d[a], d[c + 1] - d[a + 1], d[c + 2] - d[a + 2]);
      const dot = Math.min(1, Math.abs(d[a + 3] * d[c + 3] + d[a + 4] * d[c + 4] + d[a + 5] * d[c + 5] + d[a + 6] * d[c + 6]));
      const v = dp + rotWeight * 2 * Math.acos(dot) * half[i];
      if (v > m) m = v;
    }
    move[f] = m;
  }
  // per 1/60 s step a module moves move[f] * r / 2 (linear interpolation inside a 1/30 bin at rate r)
  const r = new Float64Array(move.length), rr = new Float64Array(move.length);
  const tw = new Float64Array(F);
  let limit = stepLimit, played = 0;
  for (let pass = 0; pass < 12; pass++) {
    for (let f = 0; f < move.length; f++) r[f] = Math.min(1, (2 * limit) / Math.max(1e-6, move[f]));
    for (let f = 0; f < move.length; f++) { // each bin keeps its own rate (no widening)
      let m = 1;
      for (let k = 0; k <= 0; k++) { const j = f + k; if (j >= 0 && j < move.length && r[j] < m) m = r[j]; }
      rr[f] = m;
    }
    tw[0] = 0;
    for (let f = 0; f < F - 1; f++) tw[f + 1] = tw[f] + 1 / rate / rr[f];
    played = tw[F - 1];
    if (played <= maxPlayed || limit >= 1.2) break;
    limit = Math.min(1.2, limit * 1.02); // over budget: allow a little more speed, never above the 1.2 m rule
  }
  const baked = (F - 1) / rate;
  let cur = 0;
  return {
    tw, baked, played, limit,
    toPlay(t) {
      const f = Math.min(F - 1, Math.max(0, t * rate));
      const f0 = Math.min(F - 2, Math.floor(f));
      if (F < 2) return 0;
      return tw[f0] + (tw[f0 + 1] - tw[f0]) * (f - f0);
    },
    toPlan(tau) {
      if (F < 2) return 0;
      if (tau <= 0) { cur = 0; return 0; }
      if (tau >= played) { cur = F - 2; return baked; }
      if (tw[cur] > tau) cur = 0;
      while (cur < F - 2 && tw[cur + 1] < tau) cur++;
      const u = (tau - tw[cur]) / Math.max(1e-9, tw[cur + 1] - tw[cur]);
      return (cur + u) / rate;
    },
  };
}
