/**
 * Coarse ground navigation for the call drive and stuck AI (game owner, R2): a 2 m grid over the arena marking cells
 * blocked by the level's solids (inflated by the machine's radius), A* with 8 neighbours, then string-pulled to a few
 * waypoints. Built and searched only at the call (never per frame), so its arrays are allocated once.
 */
import type { LevelLike, LevelSolid } from '../types';
import { LEVEL } from '../types';

const CELL = 2;
const N = Math.ceil((LEVEL.arenaHalf * 2) / CELL);
const blocked = new Uint8Array(N * N);
const g = new Float32Array(N * N);
const from = new Int32Array(N * N);
const closed = new Uint8Array(N * N);
const heap = new Int32Array(N * N);
const fsc = new Float32Array(N * N);

const toCell = (x: number): number => Math.max(0, Math.min(N - 1, Math.floor((x + LEVEL.arenaHalf) / CELL)));
const toWorld = (c: number): number => (c + 0.5) * CELL - LEVEL.arenaHalf;

/** mark blocked cells for a machine of radius r (solids of kind skip are ignored) */
export function buildGrid(level: LevelLike, r: number, skip: (s: LevelSolid) => boolean): void {
  blocked.fill(0);
  const list = level.solids;
  if (!list) return;
  for (const s of list) {
    if (!s.active || skip(s)) continue;
    const R = s.r + r;
    const x0 = toCell(s.x - R), x1 = toCell(s.x + R), z0 = toCell(s.z - R), z1 = toCell(s.z + R);
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      const dx = toWorld(cx) - s.x, dz = toWorld(cz) - s.z;
      if (dx * dx + dz * dz <= R * R) blocked[cz * N + cx] = 1;
    }
  }
}

function clearLine(ax: number, az: number, bx: number, bz: number): boolean {
  const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / (CELL * 0.5));
  for (let i = 0; i <= n; i++) {
    const t = n ? i / n : 0;
    if (blocked[toCell(az + (bz - az) * t) * N + toCell(ax + (bx - ax) * t)]) return false;
  }
  return true;
}

/** a path from (ax, az) to (bx, bz) as flat [x, z, x, z, ...] waypoints (the end included); [bx, bz] if none found */
export function findPath(ax: number, az: number, bx: number, bz: number): number[] {
  if (clearLine(ax, az, bx, bz)) return [bx, bz];
  const s = toCell(az) * N + toCell(ax), e = toCell(bz) * N + toCell(bx);
  // start or goal inside an inflated solid: search anyway from it (those cells count as free for the ends)
  const bs = blocked[s], be = blocked[e];
  blocked[s] = 0; blocked[e] = 0;
  g.fill(1e9); closed.fill(0); from.fill(-1);
  let hn = 0;
  const ex = e % N, ez = (e / N) | 0;
  const h = (c: number): number => { const dx = Math.abs((c % N) - ex), dz = Math.abs(((c / N) | 0) - ez); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  const push = (c: number): void => {
    let i = hn++; heap[i] = c;
    while (i > 0) { const p = (i - 1) >> 1; if (fsc[heap[p]] <= fsc[heap[i]]) break; const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; }
  };
  const pop = (): number => {
    const top = heap[0]; heap[0] = heap[--hn];
    let i = 0;
    for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < hn && fsc[heap[l]] < fsc[heap[m]]) m = l; if (r < hn && fsc[heap[r]] < fsc[heap[m]]) m = r; if (m === i) break; const t = heap[m]; heap[m] = heap[i]; heap[i] = t; i = m; }
    return top;
  };
  g[s] = 0; fsc[s] = h(s); push(s);
  let found = false, guard = 0;
  while (hn > 0 && guard++ < N * N) {
    const c = pop();
    if (closed[c]) continue;
    closed[c] = 1;
    if (c === e) { found = true; break; }
    const cx = c % N, cz = (c / N) | 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
      const nc = nz * N + nx;
      if (blocked[nc] || closed[nc]) continue;
      if (dx && dz && (blocked[cz * N + nx] || blocked[nz * N + cx])) continue; // no corner cutting
      const ng = g[c] + (dx && dz ? 1.414 : 1);
      if (ng < g[nc]) { g[nc] = ng; from[nc] = c; fsc[nc] = ng + h(nc); push(nc); }
    }
  }
  blocked[s] = bs; blocked[e] = be;
  if (!found) return [bx, bz];
  // walk back, then string-pull
  const cells: number[] = [];
  for (let c = e; c !== -1 && c !== s; c = from[c]) cells.push(c);
  cells.reverse();
  const pts: number[] = [];
  for (let i = 0; i < cells.length - 1; i++) pts.push(toWorld(cells[i] % N), toWorld((cells[i] / N) | 0));
  pts.push(bx, bz);
  const out: number[] = [];
  let px = ax, pz = az, i = 0;
  const n = pts.length / 2;
  while (i < n) {
    let j = n - 1;
    while (j > i && !clearLine(px, pz, pts[j * 2], pts[j * 2 + 1])) j--;
    out.push(pts[j * 2], pts[j * 2 + 1]);
    px = pts[j * 2]; pz = pts[j * 2 + 1]; i = j + 1;
  }
  return out;
}
