/**
 * Pooled projectiles for level 1 (game owner): every vehicle shot, Kitsune's salvo, CHIMERA's volleys and the build's
 * covering fire are real projectiles that fly from their muzzle and hit-test the Ridgeback's body (an oriented box in
 * its own frame). One InstancedMesh draws every tracer (one draw call). Cold white for vehicle fire, steel blue for
 * covering fire: never orange (orange belongs to the Embers). Deterministic, no per-frame allocations.
 */
import * as THREE from 'three';
import type { PlayCtx } from '../types';

export interface Shot {
  on: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  gravity: number;
  damage: number;
  /** who fired: a machine id, 'CHIMERA', or a module key for covering fire */
  from: string;
  /** 0 vehicle, 1 covering fire, 2 chimera */
  kind: number;
  /** the buried target point for covering fire at a burrowed Ridgeback (hit when the shot reaches the ground near it) */
  ground: THREE.Vector3;
  groundHit: boolean;
  perfect: boolean;
}
export type ShotHit = (s: Shot, at: THREE.Vector3) => void;

const MAX = 220;
/** the Ridgeback body box in its own frame: half width, height, half length (35 x 12 x 15 m, a little generous) */
const BODY = { hx: 7, h: 15, hz: 18.5 };

export function createShots(ctx: PlayCtx, onHit: ShotHit) {
  const pool: Shot[] = [];
  for (let i = 0; i < MAX; i++) pool.push({ on: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, gravity: 0, damage: 0, from: '', kind: 0, ground: new THREE.Vector3(), groundHit: false, perfect: false });
  const geo = new THREE.BoxGeometry(0.22, 0.22, 1);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
  const mesh = new THREE.InstancedMesh(geo, mat, MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.name = 'play-shots';
  const COLORS = [new THREE.Color(0xe8f0ff), new THREE.Color(0x8fc4ff), new THREE.Color(0xd8e6ff)];
  for (let i = 0; i < MAX; i++) mesh.setColorAt(i, COLORS[0]);
  ctx.scene.add(mesh);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), z = new THREE.Vector3(0, 0, 1), dir = new THREE.Vector3(), hitAt = new THREE.Vector3();
  let cursor = 0;

  function spawn(from: string, kind: number, at: THREE.Vector3, to: THREE.Vector3, speed: number, damage: number, lob = 0): Shot {
    let s = pool[cursor];
    for (let i = 0; i < MAX; i++) { const c = pool[(cursor + i) % MAX]; if (!c.on) { s = c; cursor = (cursor + i + 1) % MAX; break; } }
    s.on = true; s.from = from; s.kind = kind; s.damage = damage; s.groundHit = false; s.perfect = false;
    s.pos.copy(at);
    const dx = to.x - at.x, dy = to.y - at.y, dz = to.z - at.z, hd = Math.hypot(dx, dz);
    if (lob > 0) {
      // ballistic: horizontal speed `speed`, exact arc onto the target
      const T = Math.max(0.25, hd / speed), g = 2 * lob;
      s.gravity = g;
      s.vel.set(dx / T, (dy + 0.5 * g * T * T) / T, dz / T);
      s.life = T + 0.6;
    } else {
      const d = Math.max(1e-3, Math.hypot(hd, dy));
      s.gravity = 0;
      s.vel.set((dx / d) * speed, (dy / d) * speed, (dz / d) * speed);
      s.life = Math.min(2.2, d / speed + 0.5);
    }
    return s;
  }

  function insideBody(p: THREE.Vector3): boolean {
    const e = ctx.ember;
    if (!e.exposed || e.state === 'dead') return false;
    const c = Math.cos(e.yaw), sn = Math.sin(e.yaw);
    const dx = p.x - e.pos.x, dz = p.z - e.pos.z;
    const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
    const y = p.y - e.root.position.y;
    return Math.abs(lx) <= BODY.hx && Math.abs(lz) <= BODY.hz && y >= -1 && y <= BODY.h;
  }

  function update(dt: number): void {
    let n = 0;
    for (let i = 0; i < MAX; i++) {
      const s = pool[i];
      if (!s.on) continue;
      s.vel.y -= s.gravity * dt;
      s.pos.addScaledVector(s.vel, dt);
      s.life -= dt;
      if (insideBody(s.pos)) { s.on = false; onHit(s, hitAt.copy(s.pos)); continue; }
      if (s.groundHit && Math.hypot(s.pos.x - s.ground.x, s.pos.z - s.ground.z) < 8 && s.pos.y < s.ground.y + 3) { s.on = false; onHit(s, hitAt.copy(s.pos)); continue; }
      if (s.life <= 0 || s.pos.y < ctx.level.groundY(s.pos.x, s.pos.z) - 0.5) { s.on = false; continue; }
      const sp = s.vel.length();
      dir.copy(s.vel).divideScalar(Math.max(1e-3, sp));
      q.setFromUnitVectors(z, dir);
      const len = Math.min(7, Math.max(1.5, sp * 0.035));
      s3.set(s.kind === 2 ? 1.8 : 1, s.kind === 2 ? 1.8 : 1, len);
      m4.compose(s.pos, q, s3);
      mesh.setMatrixAt(n, m4);
      mesh.setColorAt(n, COLORS[s.kind] ?? COLORS[0]);
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  function reset(): void { for (const s of pool) s.on = false; mesh.count = 0; }
  function active(): number { let n = 0; for (const s of pool) if (s.on) n++; return n; }
  return { spawn, update, reset, active, mesh };
}
export type Shots = ReturnType<typeof createShots>;
