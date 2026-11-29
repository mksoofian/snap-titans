/**
 * Drive mode: the player's machine plus four wingmen holding an arrowhead behind and beside it. Springy following,
 * a little banking, hoverers keep their altitude (the rig floats itself; root.y is only the hop), everything stays
 * inside the road. Machines face where they travel and rig.drive() gets the real forward speed.
 */
import * as THREE from 'three';
import { MACHINES, VEHICLE_SIZE, type MachineId, type Rig } from '../core/types';

export interface Controls { throttle: number; steer: number; hop: boolean; dash: boolean }

export class Unit {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0; roll = 0; pitch = 0; y = 0; vy = 0; speed = 0; dash = 0; yawRate = 0;
  readonly half: number; readonly radius: number; readonly hover: number;
  readonly prevVel = new THREE.Vector3();
  constructor(readonly id: MachineId, readonly rig: Rig) {
    const s = VEHICLE_SIZE[id];
    this.half = s.w / 2; this.radius = Math.max(s.w, s.l) * 0.45; this.hover = s.hover;
    rig.root.rotation.order = 'YXZ';
  }
  /** Forward unit vector from yaw (machines face +Z at yaw 0). */
  forward(out: THREE.Vector3): THREE.Vector3 { return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  storePrev(): void { this.prevVel.copy(this.vel); }
  /** Lateral acceleration (m/s^2, + = turning left) from the velocity change this tick. */
  latAccel(dt: number): number {
    const ax = (this.vel.x - this.prevVel.x) / dt, az = (this.vel.z - this.prevVel.z) / dt;
    // left of a +Z-facing machine is +X
    return ax * Math.cos(this.yaw) - az * Math.sin(this.yaw);
  }
  apply(): void {
    const r = this.rig.root;
    r.position.set(this.pos.x, this.y, this.pos.z);
    r.rotation.set(this.pitch, this.yaw, this.roll);
  }
}

/** Arrowhead slots in road space (x, z) relative to the lead: inner pair, then outer pair. */
export const ARROWHEAD: ReadonlyArray<[number, number]> = [[12, -6], [-12, -6], [21, -12], [-21, -12]];
/** Who takes the outer slots first: the tall crane and the wide hoverer sit outside so the lead stays in view. */
const OUTER_RANK: Record<MachineId, number> = { tremor: 0, torrent: 1, fathom: 2, darter: 3, gantry: 4 };

const _f = new THREE.Vector3();
const _d = new THREE.Vector3();
const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Squad {
  readonly units: Unit[];
  lead = 0;
  readonly maxSpeed = 26;
  constructor(rigs: Record<MachineId, Rig>) {
    this.units = MACHINES.map((id) => new Unit(id, rigs[id]));
    this.reorder();
  }
  /** Wingmen in slot order (index into ARROWHEAD). Rebuilt when the lead changes. */
  private order: Unit[] = [];
  get leader(): Unit { return this.units[this.lead]; }
  wingmen(): readonly Unit[] { return this.order; }
  private reorder(): void {
    this.order = this.units.filter((_, i) => i !== this.lead).sort((a, b) => OUTER_RANK[a.id] - OUTER_RANK[b.id]);
  }

  /** Put everyone in formation around a lead position, at rest (or cruising at `speed`). */
  place(x: number, z: number, roadHalf: number, speed = 0): void {
    const L = this.leader;
    L.pos.set(x, 0, z); L.vel.set(0, 0, speed); L.yaw = 0; L.speed = speed; L.y = 0; L.vy = 0; L.roll = L.pitch = 0;
    let k = 0;
    const placed: Unit[] = [L];
    for (const u of this.order) {
      const [ox, oz] = ARROWHEAD[k++];
      u.pos.set(THREE.MathUtils.clamp(x + ox, -roadHalf + u.half, roadHalf - u.half), 0, z + oz);
      // near the road edge two slots can clamp onto the same lane: stagger the later one back so they never overlap
      for (let pass = 0; pass < 4; pass++) {
        let moved = false;
        for (const p of placed) {
          if (Math.abs(u.hover - p.hover) > 4) continue;
          const min = u.radius + p.radius;
          if (Math.abs(u.pos.x - p.pos.x) < min && Math.abs(u.pos.z - p.pos.z) < min) { u.pos.z = p.pos.z - min; moved = true; }
        }
        if (!moved) break;
      }
      placed.push(u);
      u.vel.set(0, 0, speed); u.yaw = 0; u.speed = speed; u.y = 0; u.vy = 0; u.roll = u.pitch = 0;
    }
    for (const u of this.units) { u.storePrev(); u.apply(); }
  }

  setLead(i: number): void { this.lead = i; this.leader.dash = 0; this.reorder(); }

  update(dt: number, t: number, c: Controls, roadHalf: number, giantPos: THREE.Vector3, giantR: number): void {
    const L = this.leader;
    for (const u of this.units) u.storePrev();
    // ---- lead: arcade car physics
    const acc = c.throttle > 0 ? 16 : c.throttle < 0 ? (L.speed > 0 ? 34 : 10) : 0;
    L.speed += c.throttle * acc * dt;
    if (c.throttle === 0) L.speed -= L.speed * Math.min(1, dt * 0.5);
    L.speed = THREE.MathUtils.clamp(L.speed, -9, this.maxSpeed);
    if (c.dash && L.dash <= 0) L.dash = 0.4;
    const boost = L.dash > 0 ? 24 * Math.sin((L.dash / 0.4) * Math.PI) : 0;
    L.dash = Math.max(0, L.dash - dt);
    const grip = THREE.MathUtils.clamp(Math.abs(L.speed) / 7, 0, 1) * Math.sign(L.speed || 1);
    const wantRate = c.steer * 1.25 * grip;
    L.yawRate += (wantRate - L.yawRate) * damp(8, dt);
    L.yaw = THREE.MathUtils.clamp(L.yaw + L.yawRate * dt, -1.1, 1.1);
    if (c.steer === 0) L.yaw -= L.yaw * damp(0.6, dt); // drift back toward the boulevard
    L.forward(_f);
    L.vel.copy(_f).multiplyScalar(L.speed + boost);
    L.pos.addScaledVector(L.vel, dt);
    const lim = roadHalf - L.half;
    if (Math.abs(L.pos.x) > lim) {
      L.pos.x = Math.sign(L.pos.x) * lim;
      L.yaw -= L.yaw * damp(6, dt);
      L.speed *= 1 - Math.min(1, dt * 0.8);
    }
    // the giant is a wall
    _d.set(L.pos.x - giantPos.x, 0, L.pos.z - giantPos.z);
    const minD = giantR + 16;
    if (_d.length() < minD) { _d.setLength(minD); L.pos.set(giantPos.x + _d.x, 0, giantPos.z + _d.z); L.speed = Math.min(L.speed, 0); }
    // hop
    if (c.hop && L.y <= 0.001) L.vy = 8.5;
    L.vy -= 26 * dt; L.y = Math.max(0, L.y + L.vy * dt); if (L.y === 0) L.vy = Math.max(0, L.vy);

    // ---- wingmen: springs toward their arrowhead slot (road frame), slightly under-damped
    const K = 5.5, C = 2 * Math.sqrt(K) * 0.62;
    let k = 0;
    for (const u of this.order) {
      const [ox, oz] = ARROWHEAD[k];
      const lane = roadHalf - u.half;
      // a slow, small weave keeps the formation alive
      const weave = Math.sin(t * 0.7 + k * 1.9) * 1.2;
      const tx = THREE.MathUtils.clamp(L.pos.x + ox + weave, -lane, lane);
      const tz = L.pos.z + oz + Math.sin(t * 0.5 + k) * 1.0;
      const ax = K * (tx - u.pos.x) - C * (u.vel.x - L.vel.x);
      const az = K * (tz - u.pos.z) - C * (u.vel.z - L.vel.z);
      u.vel.x += ax * dt; u.vel.z += az * dt;
      u.pos.addScaledVector(u.vel, dt);
      if (Math.abs(u.pos.x) > lane) { u.pos.x = Math.sign(u.pos.x) * lane; u.vel.x = 0; }
      k++;
    }
    // ---- keep ground machines apart (hoverers at altitude pass over)
    for (let i = 0; i < this.units.length; i++) for (let j = i + 1; j < this.units.length; j++) {
      const a = this.units[i], b = this.units[j];
      if (Math.abs(a.hover - b.hover) > 4) continue;
      _d.subVectors(b.pos, a.pos); _d.y = 0;
      const d = _d.length(), min = a.radius + b.radius;
      if (d >= min || d < 1e-4) continue;
      _d.multiplyScalar((min - d) / d);
      if (a === L) b.pos.add(_d); else if (b === L) a.pos.sub(_d); else { b.pos.addScaledVector(_d, 0.5); a.pos.addScaledVector(_d, -0.5); }
    }
    // ---- facing, banking, life
    L.forward(_d);
    for (const u of this.units) {
      const v = Math.hypot(u.vel.x, u.vel.z);
      // wingmen face where they travel, but never turn round: drifting backwards (formation catch-up, separation
      // pushes, the lead reversing) eases them back to the lead's heading instead
      if (u !== L) {
        const ahead = u.vel.x * _d.x + u.vel.z * _d.z > 0;
        if (v > 1.5 && ahead) u.yaw += wrap(Math.atan2(u.vel.x, u.vel.z) - u.yaw) * damp(5, dt);
        else u.yaw += wrap(L.yaw - u.yaw) * damp(2.5, dt);
      }
      u.forward(_f);
      u.speed = u.vel.x * _f.x + u.vel.z * _f.z;
      const lat = u.latAccel(dt);
      // hoverers bank into the turn; ground machines lean out a little on their suspension
      const bankK = u.hover > 0 ? -0.045 : 0.01;
      const rmax = u.hover > 0 ? 0.45 : 0.1;
      const wantRoll = THREE.MathUtils.clamp(lat * bankK, -rmax, rmax);
      u.roll += (wantRoll - u.roll) * damp(5, dt);
      const fwdAcc = ((u.vel.x - u.prevVel.x) * _f.x + (u.vel.z - u.prevVel.z) * _f.z) / dt;
      const wantPitch = THREE.MathUtils.clamp(-fwdAcc * (u.hover > 0 ? 0.012 : 0.004), -0.12, 0.12);
      u.pitch += (wantPitch - u.pitch) * damp(4, dt);
      if (u !== L) u.y = 0;
      u.apply();
      u.rig.drive(dt, u.speed, t);
    }
  }
}
