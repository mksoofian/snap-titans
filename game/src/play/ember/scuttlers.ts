/**
 * Scuttlers (horde owner, 29 Nov, R15 wave 4+): car-sized slag crawlers that boil out of the ground round a breach and
 * harass the squad. One InstancedMesh for the bodies (slag hide, toon) and one for their molten slits and belly cracks
 * (orange is the Embers' colour, and these are Embers); both share the same instance matrices. They die to any hit
 * (the game calls blast() for every weapon impact; Kitsune's salvo clears a pack), and bite machines they reach
 * (onBite, the game applies the damage). Deterministic (ctx.rng fork, sim time only); no allocations in update().
 */
import * as THREE from 'three';
import { UNIT_ORDER, type MachineId, type PlayCtx, type SwarmLike } from '../types';
import { PartBuilder } from '../../gfx/build';
import { rampTexture } from '../../gfx/materials';
import { GLOW } from './model';

export const SCUTTLER = { max: 12, speed: 9, bite: 7, biteGap: 0.8, reach: 5, rise: 0.9, hitR: 3.4 } as const;

export function createSwarm(ctx: PlayCtx): SwarmLike {
  const N = SCUTTLER.max;
  const rng = ctx.rng.fork('swarm');
  // ---- meshes ------------------------------------------------------------------------------------------------------
  const body = new PartBuilder(0x1c1916);
  body.box([2.6, 1.1, 3.8], { at: [0, 1.15, 0], c: 0x1e1a17, bevel: 0.35, taper: [0.75, 0.8] });
  for (let i = 0; i < 4; i++) body.box([2.2 - i * 0.25, 0.32, 1.1], { at: [0, 1.75 - i * 0.05, 1.1 - i * 0.85], rot: [-16, 0, 0], c: i % 2 ? 0x2a2522 : 0x161311, bevel: 0.1 });
  body.box([1.6, 0.8, 1.2], { at: [0, 1.0, 2.2], rot: [-12, 0, 0], c: 0x24201c, bevel: 0.2, taper: [0.7, 0.8] });
  body.mirrorX((s) => {
    for (let k = 0; k < 3; k++) {
      body.box([1.7, 0.28, 0.32], { at: [s * 1.7, 0.95, 1.1 - k * 1.1], rot: [0, s * (k - 1) * 18, s * -30], c: 0x2e2a26, bevel: 0.06 });
      body.box([0.28, 1.0, 0.28], { at: [s * 2.45, 0.45, 1.1 - k * 1.1], rot: [0, 0, s * 12], c: 0x3a3632, bevel: 0.05 });
    }
  });
  const bodyGeo = body.geometry();
  const glow = new PartBuilder(0xffffff);
  // chimera owner 29 Nov: they read from the chase camera: big glowing eyes and a molten dorsal beacon (a few tris)
  for (const s of [1, -1]) glow.box([0.85, 0.3, 0.22], { at: [s * 0.45, 1.2, 2.84], rot: [-20, 0, s * -10] });
  glow.box([0.34, 1.6, 0.34], { at: [0, 2.9, -0.2], taper: [0.2, 0.2] });
  glow.box([0.18, 0.06, 2.8], { at: [0.55, 1.72, -0.2], rot: [-4, 0, 0] });
  glow.box([0.18, 0.06, 2.4], { at: [-0.6, 1.70, -0.1], rot: [-4, 0, 0] });
  const glowGeo = glow.geometry();
  const bodyMat = new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: rampTexture() });
  const glowMat = new THREE.MeshBasicMaterial({ color: GLOW.crack.clone().multiplyScalar(1.2) });
  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, N);
  bodies.name = 'ember:scuttlers'; bodies.castShadow = true; bodies.frustumCulled = false;
  bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const glows = new THREE.InstancedMesh(glowGeo, glowMat, N);
  glows.name = 'ember:scuttler-glow'; glows.frustumCulled = false;
  glows.instanceMatrix = bodies.instanceMatrix; // one matrix buffer for both
  ctx.scene.add(bodies, glows);

  // ---- state ---------------------------------------------------------------------------------------------------
  const px = new Float32Array(N), pz = new Float32Array(N), yaw = new Float32Array(N), age = new Float32Array(N);
  const bite = new Float32Array(N), ph = new Float32Array(N), on = new Uint8Array(N);
  /** R20 (cast=mil): reeled in by CHIMERA's grapple line: seconds left in flight (0 = not flying), flight length, start
   *  and end points */
  const fly = new Float32Array(N), flyDur = new Float32Array(N), fx0 = new Float32Array(N), fz0 = new Float32Array(N), fx1 = new Float32Array(N), fz1 = new Float32Array(N);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p3 = new THREE.Vector3(), eu = new THREE.Euler();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0), at = new THREE.Vector3(), dieEv = { at: new THREE.Vector3(), n: 1 };
  let alive = 0, clock = 0;
  const hide = (): void => { for (let i = 0; i < N; i++) bodies.setMatrixAt(i, zero); bodies.instanceMatrix.needsUpdate = true; };
  hide();
  bodies.visible = false; glows.visible = false;

  function kill(i: number): void {
    on[i] = 0; alive--; fly[i] = 0;
    const y = ctx.level.groundY(px[i], pz[i]);
    dieEv.at.set(px[i], y + 1, pz[i]);
    ctx.fx.debris(dieEv.at, { count: 8, speed: 9, size: 0.7, life: 1.6, color: 0x2a2522 });
    ctx.fx.glint(dieEv.at, { size: 3, color: 0xff7a26, intensity: 1.2, life: 0.2 });
    ctx.events.emit('swarm.die', dieEv);
    bodies.setMatrixAt(i, zero);
  }

  const api: SwarmLike = {
    get alive() { return alive; },
    spawn(n, c) {
      for (let k = 0; k < n; k++) {
        let i = -1;
        for (let j = 0; j < N; j++) if (!on[j]) { i = j; break; }
        if (i < 0) break;
        const a = rng.range(0, Math.PI * 2), r = rng.range(18, 30);
        px[i] = c.x + Math.sin(a) * r; pz[i] = c.z + Math.cos(a) * r;
        at.set(px[i], 0, pz[i]); ctx.level.clampToArena(at); px[i] = at.x; pz[i] = at.z;
        yaw[i] = a; age[i] = -k * 0.12; bite[i] = 0; ph[i] = rng.range(0, 6.28); on[i] = 1; alive++;
      }
      bodies.visible = glows.visible = alive > 0;
    },
    blast(c, r) {
      let n = 0;
      for (let i = 0; i < N; i++) {
        if (!on[i] || age[i] < SCUTTLER.rise) continue; // still climbing out of the ground
        if (Math.hypot(px[i] - c.x, pz[i] - c.z) <= r + SCUTTLER.hitR) { kill(i); n++; }
      }
      if (n) bodies.instanceMatrix.needsUpdate = true;
      return n;
    },
    centroid(out) {
      if (!alive) return false;
      let x = 0, z = 0, k = 0;
      for (let i = 0; i < N; i++) if (on[i]) { x += px[i]; z += pz[i]; k++; }
      out.set(x / k, 0, z / k); out.y = ctx.level.groundY(out.x, out.z) + 1;
      return true;
    },
    nearest(p, r, out) {
      let best = -1, bd = r;
      for (let i = 0; i < N; i++) { if (!on[i] || age[i] < SCUTTLER.rise) continue; const d = Math.hypot(px[i] - p.x, pz[i] - p.z); if (d < bd) { bd = d; best = i; } }
      if (best < 0) return false;
      out.set(px[best], ctx.level.groundY(px[best], pz[best]) + 1.2, pz[best]);
      return true;
    },
    update(dt) {
      clock += dt;
      if (!alive) { if (bodies.visible) { bodies.visible = glows.visible = false; } return; }
      const U = ctx.machines.units;
      for (let i = 0; i < N; i++) {
        if (!on[i]) continue;
        age[i] += dt;
        if (age[i] < 0) { bodies.setMatrixAt(i, zero); continue; }
        if (fly[i] > 0) {
          // reeled in: an arc to CHIMERA's feet, tumbling, crushed on landing
          fly[i] = Math.max(0, fly[i] - dt);
          const u = 1 - fly[i] / flyDur[i];
          px[i] = fx0[i] + (fx1[i] - fx0[i]) * u; pz[i] = fz0[i] + (fz1[i] - fz0[i]) * u;
          const gy = ctx.level.groundY(px[i], pz[i]) + 14 * u * (1 - u) + 1;
          q.setFromEuler(eu.set(u * 9, yaw[i], u * 5));
          m4.compose(p3.set(px[i], gy, pz[i]), q, sc.set(1.55, 1.55, 1.55));
          bodies.setMatrixAt(i, m4);
          if (fly[i] <= 0) kill(i);
          continue;
        }
        bite[i] = Math.max(0, bite[i] - dt);
        // chase the nearest machine on the ground (the Phoenix flies over them)
        let best: MachineId | null = null, bd = Infinity;
        for (const id of UNIT_ORDER) {
          const u = U[id];
          if (u.disabled || !u.inVehicle || id === 'PHOENIX') continue;
          const d = Math.hypot(u.root.position.x - px[i], u.root.position.z - pz[i]);
          if (d < bd) { bd = d; best = id; }
        }
        const rising = age[i] < SCUTTLER.rise;
        if (best && !rising) {
          const u = U[best], tx = u.root.position.x, tz = u.root.position.z;
          // a weave so the pack spreads round its prey
          const want = Math.atan2(tx - px[i], tz - pz[i]) + 0.5 * Math.sin(clock * 1.7 + ph[i]) * Math.min(1, bd / 30);
          let d = want - yaw[i]; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
          yaw[i] += Math.max(-4 * dt, Math.min(4 * dt, d));
          if (bd > SCUTTLER.reach) {
            const sp = SCUTTLER.speed * (0.85 + 0.15 * Math.sin(clock * 3 + ph[i]));
            const nx = px[i] + Math.sin(yaw[i]) * sp * dt, nz = pz[i] + Math.cos(yaw[i]) * sp * dt;
            px[i] = nx; pz[i] = nz;
          } else if (bite[i] <= 0) {
            bite[i] = SCUTTLER.biteGap;
            at.set(px[i], 1, pz[i]);
            api.onBite?.(best, SCUTTLER.bite, at);
          }
        }
        // keep apart from each other
        for (let j = i + 1; j < N; j++) {
          if (!on[j] || age[j] < 0) continue;
          const dx = px[j] - px[i], dz = pz[j] - pz[i], d = Math.hypot(dx, dz);
          if (d < 4.2 && d > 1e-3) { const f = (4.2 - d) * 0.5; px[i] -= (dx / d) * f; pz[i] -= (dz / d) * f; px[j] += (dx / d) * f; pz[j] += (dz / d) * f; }
        }
        const g = ctx.level.groundY(px[i], pz[i]);
        const up = rising ? -2.2 * (1 - age[i] / SCUTTLER.rise) : 0;
        const gait = rising ? 0 : 0.12 * Math.abs(Math.sin(clock * 11 + ph[i]));
        eu.set(rising ? -0.5 * (1 - age[i] / SCUTTLER.rise) : 0.04 * Math.sin(clock * 9 + ph[i]), yaw[i], 0.06 * Math.sin(clock * 11 + ph[i]));
        q.setFromEuler(eu);
        m4.compose(p3.set(px[i], g + up + gait, pz[i]), q, sc.set(1.55, 1.55, 1.55));
        bodies.setMatrixAt(i, m4);
      }
      bodies.instanceMatrix.needsUpdate = true;
    },
    reset() {
      on.fill(0); fly.fill(0); alive = 0; hide();
      bodies.visible = glows.visible = false;
    },
    reel(c, r, to, seconds) {
      let n = 0;
      for (let i = 0; i < N; i++) {
        if (!on[i] || age[i] < SCUTTLER.rise || fly[i] > 0) continue;
        if (Math.hypot(px[i] - c.x, pz[i] - c.z) > r + SCUTTLER.hitR) continue;
        fly[i] = flyDur[i] = Math.max(0.1, seconds); fx0[i] = px[i]; fz0[i] = pz[i];
        fx1[i] = to.x + (n % 3 - 1) * 2.5; fz1[i] = to.z + Math.floor(n / 3) * 2.5;
        n++;
      }
      return n;
    },
    clearArea(c, r) {
      // round 3 integrator: a transformation cutscene forms a giant here: crawlers inside the ring step out to its edge
      // (the world is frozen, so the matrices are written now)
      let n = 0;
      for (let i = 0; i < N; i++) {
        if (!on[i]) continue;
        let dx = px[i] - c.x, dz = pz[i] - c.z;
        const d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d < 1e-3) { dx = 1; dz = 0; } else { dx /= d; dz /= d; }
        px[i] = c.x + dx * (r + 2); pz[i] = c.z + dz * (r + 2);
        at.set(px[i], 0, pz[i]); ctx.level.clampToArena(at); px[i] = at.x; pz[i] = at.z;
        yaw[i] = Math.atan2(dx, dz);
        if (age[i] >= 0) {
          q.setFromEuler(eu.set(0, yaw[i], 0));
          m4.compose(p3.set(px[i], ctx.level.groundY(px[i], pz[i]), pz[i]), q, sc.set(1.55, 1.55, 1.55));
          bodies.setMatrixAt(i, m4);
        }
        n++;
      }
      if (n) bodies.instanceMatrix.needsUpdate = true;
      return n;
    },
  };
  void kill;
  return api;
}
