/**
 * The five blasters, pooled and cheap (about 10 draw calls for all of them, no per-frame allocations):
 *   tremor  rubble chunks lobbed in an arc         torrent  a continuous water lance (hold)
 *   gantry  hook on a cable that latches and yanks darter   rings of wind
 *   fathom  slow violet pressure spheres
 * Every shot auto-aims at the target point the game passes in and reports landings through `onHit`.
 *
 *   const b = new Blasters(scene, (id, amount, at) => giant.hit(amount, at));
 *   b.setOrigin('tremor', muzzle); b.setTrigger('tremor', true); b.update(dt, aim);
 */
import * as THREE from 'three';
import { MACHINES, PAL, type MachineId } from '../core/types';
import { Rng } from '../core/rng';
import { rampTexture } from '../gfx/materials';

export type HitFn = (id: MachineId, amount: number, at: THREE.Vector3, primary: boolean) => void;
export type FireFn = (id: MachineId, at: THREE.Vector3) => void;

const COOLDOWN: Record<MachineId, number> = { tremor: 0.62, torrent: 0, gantry: 1.15, darter: 0.34, fathom: 0.8 };
const G_RUBBLE = 30;

const _o = new THREE.Object3D();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _c = new THREE.Color();
const _q = new THREE.Quaternion();
const Z = new THREE.Vector3(0, 0, 1);
const Y = new THREE.Vector3(0, 1, 0);

/** Fixed-size particle store over one InstancedMesh. Dead instances are scaled to zero. */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  readonly p: THREE.Vector3[]; readonly v: THREE.Vector3[];
  readonly age: Float32Array; readonly life: Float32Array; readonly size: Float32Array; readonly a: Float32Array; readonly b: Float32Array;
  readonly alive: Uint8Array; readonly flag: Uint8Array; readonly color: THREE.Color[];
  private next = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, readonly n: number) {
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.p = Array.from({ length: n }, () => new THREE.Vector3());
    this.v = Array.from({ length: n }, () => new THREE.Vector3());
    this.color = Array.from({ length: n }, () => new THREE.Color());
    this.age = new Float32Array(n); this.life = new Float32Array(n); this.size = new Float32Array(n);
    this.a = new Float32Array(n); this.b = new Float32Array(n);
    this.alive = new Uint8Array(n); this.flag = new Uint8Array(n);
    _o.scale.setScalar(0); _o.updateMatrix();
    for (let i = 0; i < n; i++) { this.mesh.setMatrixAt(i, _o.matrix); this.mesh.setColorAt(i, _c.set(0xffffff)); }
  }
  spawn(): number {
    const i = this.next; this.next = (this.next + 1) % this.n;
    this.alive[i] = 1; this.age[i] = 0; this.flag[i] = 0;
    return i;
  }
  hide(i: number): void { this.alive[i] = 0; _o.position.set(0, -999, 0); _o.scale.setScalar(0); _o.quaternion.identity(); _o.updateMatrix(); this.mesh.setMatrixAt(i, _o.matrix); }
  put(i: number, pos: THREE.Vector3, q: THREE.Quaternion, sx: number, sy: number, sz: number): void {
    _o.position.copy(pos); _o.quaternion.copy(q); _o.scale.set(sx, sy, sz); _o.updateMatrix(); this.mesh.setMatrixAt(i, _o.matrix);
  }
  commit(colors = false): void {
    this.mesh.instanceMatrix.needsUpdate = true;
    if (colors && this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

const additive = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });

interface Hook { obj: THREE.Group; cable: THREE.Mesh; phase: 0 | 1 | 2 | 3; t: number; at: THREE.Vector3; from: THREE.Vector3 }
interface Lance { beam: THREE.Mesh; core: THREE.Mesh; on: number; reach: number; emit: number; hitT: number }

export class Blasters {
  readonly group = new THREE.Group();
  private rng = new Rng('blasters');
  private origin = {} as Record<MachineId, THREE.Vector3>;
  private trigger = {} as Record<MachineId, boolean>;
  private cool = {} as Record<MachineId, number>;
  private rubble: Pool; private drops: Pool; private rings: Pool; private orbs: Pool; private shells: Pool; private bursts: Pool;
  private hook: Hook; private lance: Lance;
  private time = 0;
  /** Shots fired and landed so far (tests). */
  readonly stats = { fired: 0, landed: 0 };

  constructor(parent: THREE.Object3D, private onHit: HitFn, private onFire: FireFn = () => {}) {
    parent.add(this.group);
    for (const id of MACHINES) { this.origin[id] = new THREE.Vector3(); this.trigger[id] = false; this.cool[id] = 0; }
    const toon = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: rampTexture() });
    this.rubble = new Pool(new THREE.DodecahedronGeometry(1, 0), toon, 48);
    this.rubble.mesh.castShadow = true;
    this.drops = new Pool(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false }), 160);
    this.rings = new Pool(new THREE.TorusGeometry(1, 0.11, 6, 28), additive(0xffffff), 30);
    this.orbs = new Pool(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), 12);
    this.shells = new Pool(new THREE.SphereGeometry(1, 16, 12), additive(0xffffff, 0.55), 12);
    this.bursts = new Pool(new THREE.IcosahedronGeometry(1, 1), additive(0xffffff), 40);
    for (const p of [this.rubble, this.drops, this.rings, this.orbs, this.shells, this.bursts]) this.group.add(p.mesh);

    // the water lance: a bright core inside a softer sheath, both unit cylinders along +Y scaled to the reach
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true).translate(0, 0.5, 0);
    const beam = new THREE.Mesh(cyl, new THREE.MeshBasicMaterial({ color: 0x5aa8ff, transparent: true, opacity: 0.6, depthWrite: false, fog: false }));
    const core = new THREE.Mesh(cyl, new THREE.MeshBasicMaterial({ color: 0xeaf8ff, fog: false }));
    beam.visible = core.visible = false; beam.frustumCulled = core.frustumCulled = false;
    this.group.add(beam, core);
    this.lance = { beam, core, on: 0, reach: 0, emit: 0, hitT: 0 };

    // the crane hook: gold hook plus shank, and a steel cable
    const hk = new THREE.Group();
    const gold = new THREE.MeshToonMaterial({ color: PAL.gold, gradientMap: rampTexture() });
    const steel = new THREE.MeshToonMaterial({ color: PAL.gunmetal, gradientMap: rampTexture() });
    const curl = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.38, 8, 16, Math.PI * 1.4), gold);
    curl.rotation.set(0, Math.PI / 2, -Math.PI * 0.2); curl.position.y = -1.2;
    const shank = new THREE.Mesh(new THREE.BoxGeometry(0.6, 2.2, 0.6), gold); shank.position.y = 0.6;
    const block = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 1.4), steel); block.position.y = 1.8;
    hk.add(curl, shank, block); hk.visible = false; hk.scale.setScalar(1.8);
    for (const m of [curl, shank, block]) m.castShadow = true;
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1, 6, 1, true).translate(0, 0.5, 0), steel);
    cable.visible = false; cable.frustumCulled = false;
    this.group.add(hk, cable);
    this.hook = { obj: hk, cable, phase: 0, t: 0, at: new THREE.Vector3(), from: new THREE.Vector3() };
  }

  setOrigin(id: MachineId, p: THREE.Vector3): void { this.origin[id].copy(p); }
  setTrigger(id: MachineId, on: boolean): void { this.trigger[id] = on; }
  /** True while a blaster is visibly busy (lance on, hook out). */
  busy(id: MachineId): boolean { return id === 'torrent' ? this.lance.on > 0 : id === 'gantry' ? this.hook.phase !== 0 : this.cool[id] > 0; }
  clear(): void {
    for (const id of MACHINES) this.trigger[id] = false;
    for (const p of [this.rubble, this.drops, this.rings, this.orbs, this.shells, this.bursts]) { for (let i = 0; i < p.n; i++) p.hide(i); p.commit(); }
    this.lance.on = 0; this.lance.beam.visible = this.lance.core.visible = false;
    this.hook.phase = 0; this.hook.obj.visible = this.hook.cable.visible = false;
  }

  update(dt: number, target: THREE.Vector3): void {
    this.time += dt;
    for (const id of MACHINES) {
      this.cool[id] = Math.max(0, this.cool[id] - dt);
      if (id === 'torrent') continue;
      if (this.trigger[id] && this.cool[id] <= 0 && !(id === 'gantry' && this.hook.phase !== 0)) {
        this.cool[id] = COOLDOWN[id];
        this.fire(id, target);
      }
    }
    this.updateLance(dt, target);
    this.updateRubble(dt);
    this.updateDrops(dt);
    this.updateRings(dt, target);
    this.updateOrbs(dt, target);
    this.updateHook(dt, target);
    this.updateBursts(dt);
  }

  /** A short additive flash (also used for muzzle flashes). */
  burst(at: THREE.Vector3, color: number, size: number, life = 0.32): void {
    const P = this.bursts, i = P.spawn();
    P.p[i].copy(at); P.life[i] = life; P.size[i] = size; P.color[i].set(color);
  }

  private fire(id: MachineId, target: THREE.Vector3): void {
    const o = this.origin[id], r = this.rng;
    this.stats.fired++;
    this.onFire(id, o);
    this.burst(o, PAL.glow[id], 1.6, 0.18);
    if (id === 'tremor') {
      for (let k = 0; k < 3; k++) {
        const P = this.rubble, i = P.spawn();
        const T = THREE.MathUtils.clamp(o.distanceTo(target) / 60, 0.75, 1.7) + k * 0.06;
        _v.set(target.x + r.range(-3, 3), target.y + r.range(-3, 3), target.z + r.range(-2, 2));
        P.p[i].copy(o).addScaledVector(Y, k * 0.6);
        P.v[i].subVectors(_v, P.p[i]).divideScalar(T); P.v[i].y += 0.5 * G_RUBBLE * T;
        P.life[i] = T; P.size[i] = r.range(1.4, 2.2); P.a[i] = r.range(3, 9); P.b[i] = r.range(0, 6.28);
        P.color[i].set(r.pick([0x8a6f60, 0x9c2f2a, 0x6d5a52, 0xb0927a])); P.mesh.setColorAt(i, P.color[i]);
        P.flag[i] = k === 0 ? 1 : 0;
      }
      this.rubble.commit(true);
    } else if (id === 'darter') {
      for (let k = 0; k < 3; k++) {
        const P = this.rings, i = P.spawn();
        P.p[i].copy(o); P.age[i] = -k * 0.07;
        P.v[i].subVectors(target, o).normalize().multiplyScalar(75);
        P.life[i] = o.distanceTo(target) / 75; P.size[i] = 2.2; P.flag[i] = k === 0 ? 1 : 0; P.b[i] = k;
      }
    } else if (id === 'fathom') {
      const i = this.orbs.spawn();
      this.shells.alive[i] = 1;
      this.orbs.p[i].copy(o); this.orbs.v[i].subVectors(target, o).normalize().multiplyScalar(34);
      this.orbs.life[i] = 12; this.orbs.size[i] = 2.2;
    } else if (id === 'gantry') {
      const h = this.hook;
      h.phase = 1; h.t = 0; h.from.copy(o); h.at.copy(o);
    }
  }

  private updateLance(dt: number, target: THREE.Vector3): void {
    const L = this.lance, o = this.origin.torrent;
    const want = this.trigger.torrent;
    L.on = want ? Math.min(1, L.on + dt * 8) : Math.max(0, L.on - dt * 6);
    if (want && L.reach === 0) { this.onFire('torrent', o); this.stats.fired++; }
    if (!want && L.on === 0) { L.reach = 0; L.beam.visible = L.core.visible = false; return; }
    const dist = o.distanceTo(target);
    L.reach = want ? Math.min(dist, L.reach + dt * 140) : L.reach;
    _v.subVectors(target, o).normalize();
    _q.setFromUnitVectors(Y, _v);
    const wob = 1 + 0.18 * Math.sin(this.time * 47) + 0.1 * Math.sin(this.time * 83);
    for (const [m, r] of [[L.beam, 1.3 * wob], [L.core, 0.6]] as const) {
      m.visible = true; m.position.copy(o); m.quaternion.copy(_q); m.scale.set(r * L.on, L.reach, r * L.on);
    }
    if (!want) return;
    // droplets peel off the lance and spray around the impact
    L.emit += dt * 120;
    while (L.emit >= 1) {
      L.emit -= 1;
      const P = this.drops, i = P.spawn(), r = this.rng;
      const k = r.next();
      P.p[i].copy(o).addScaledVector(_v, L.reach * k * 0.9);
      P.v[i].copy(_v).multiplyScalar(r.range(20, 60)).add(_w.set(r.range(-6, 6), r.range(-2, 7), r.range(-6, 6)));
      P.life[i] = r.range(0.25, 0.5); P.size[i] = r.range(0.25, 0.55);
    }
    if (L.reach >= dist - 0.5) {
      L.hitT -= dt;
      // splash at the impact
      for (let n = 0; n < 3; n++) {
        const P = this.drops, i = P.spawn(), r = this.rng;
        P.p[i].copy(target).addScaledVector(_v, -1.5);
        P.v[i].set(r.range(-1, 1), r.range(-0.2, 1), r.range(-1, 1)).normalize().multiplyScalar(r.range(10, 22)).addScaledVector(_v, -10);
        P.life[i] = r.range(0.3, 0.6); P.size[i] = r.range(0.4, 0.9);
      }
      if (L.hitT <= 0) {
        L.hitT = 0.22;
        this.stats.landed++;
        _w.copy(target).addScaledVector(_v, -1.5);
        this.burst(_w, 0xbfe6ff, 3.2, 0.25);
        this.onHit('torrent', 1.2, _w, true);
      }
    }
  }

  private updateRubble(dt: number): void {
    const P = this.rubble;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      P.age[i] += dt;
      P.v[i].y -= G_RUBBLE * dt;
      P.p[i].addScaledVector(P.v[i], dt);
      if (P.age[i] >= P.life[i]) {
        P.hide(i); this.stats.landed++;
        this.burst(P.p[i], 0xffb347, 4.5, 0.3);
        this.onHit('tremor', 2, P.p[i], P.flag[i] === 1);
        continue;
      }
      const s = P.size[i], ang = P.b[i] + P.age[i] * P.a[i];
      _o.rotation.set(ang, ang * 0.7, ang * 0.3);
      _q.setFromEuler(_o.rotation);
      P.put(i, P.p[i], _q, s, s * 0.8, s * 1.1);
    }
    P.commit();
  }

  private updateDrops(dt: number): void {
    const P = this.drops;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      P.age[i] += dt;
      if (P.age[i] >= P.life[i]) { P.hide(i); continue; }
      P.v[i].y -= 18 * dt;
      P.p[i].addScaledVector(P.v[i], dt);
      const k = 1 - P.age[i] / P.life[i], s = P.size[i] * (0.4 + 0.6 * k);
      _w.copy(P.v[i]).normalize(); _q.setFromUnitVectors(Z, _w);
      P.put(i, P.p[i], _q, s, s, s * 2.6);
    }
    P.commit();
  }

  private updateRings(dt: number, _target: THREE.Vector3): void {
    const P = this.rings;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      P.age[i] += dt;
      if (P.age[i] < 0) continue;
      if (P.age[i] >= P.life[i]) {
        P.hide(i); this.stats.landed++;
        this.burst(P.p[i], PAL.glow.darter, 3.5, 0.25);
        this.onHit('darter', 1, P.p[i], P.flag[i] === 1);
        continue;
      }
      P.p[i].addScaledVector(P.v[i], dt);
      const k = P.age[i] / P.life[i];
      const s = P.size[i] * (1 + k * 2.2);
      _w.copy(P.v[i]).normalize(); _q.setFromUnitVectors(Z, _w);
      // spin the ring a little around its travel axis so the taper of the tube reads as wind
      _o.quaternion.setFromAxisAngle(Z, this.time * 9 + P.b[i]); _q.multiply(_o.quaternion);
      P.put(i, P.p[i], _q, s, s, s * 0.9);
      const fade = Math.min(1, P.age[i] * 12) * (1 - k * 0.55);
      P.mesh.setColorAt(i, _c.set(PAL.glow.darter).multiplyScalar(fade * 1.3));
    }
    P.commit(true);
  }

  private updateOrbs(dt: number, target: THREE.Vector3): void {
    const P = this.orbs, S = this.shells;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      P.age[i] += dt;
      // slow, heavy, gently homing
      _v.subVectors(target, P.p[i]);
      const d = _v.length();
      _v.multiplyScalar(34 / Math.max(d, 1e-3));
      P.v[i].lerp(_v, Math.min(1, dt * 2));
      P.p[i].addScaledVector(P.v[i], dt);
      if (d < 2.5 || P.age[i] > P.life[i]) {
        P.hide(i); S.hide(i); S.alive[i] = 0; this.stats.landed++;
        this.burst(P.p[i], 0xb070ff, 7, 0.45);
        this.burst(P.p[i], 0xffffff, 3, 0.2);
        this.onHit('fathom', 4, P.p[i], true);
        continue;
      }
      const grow = Math.min(1, P.age[i] * 5);
      const pulse = 1 + 0.12 * Math.sin(P.age[i] * 22);
      _q.identity();
      P.put(i, P.p[i], _q, P.size[i] * 0.7 * grow, P.size[i] * 0.7 * grow, P.size[i] * 0.7 * grow);
      S.put(i, P.p[i], _q, P.size[i] * 1.6 * pulse * grow, P.size[i] * 1.6 * pulse * grow, P.size[i] * 1.6 * pulse * grow);
      P.mesh.setColorAt(i, _c.set(0xf0dcff));
      S.mesh.setColorAt(i, _c.set(0x9a50ff));
    }
    P.commit(true); S.commit(true);
  }

  private updateHook(dt: number, target: THREE.Vector3): void {
    const h = this.hook, o = this.origin.gantry;
    if (h.phase === 0) return;
    h.t += dt;
    const OUT = 0.42, HOLD = 0.2, BACK = 0.5;
    if (h.phase === 1) {
      const k = Math.min(1, h.t / OUT);
      h.at.lerpVectors(o, target, k); h.at.y += Math.sin(k * Math.PI) * 4;
      if (k >= 1) {
        h.phase = 2; h.t = 0; this.stats.landed++;
        this.burst(h.at, PAL.goldHot, 5, 0.3);
        this.onHit('gantry', 6, h.at, true);
      }
    } else if (h.phase === 2) {
      // latched: the cable snaps taut and yanks
      h.at.copy(target).addScaledVector(_v.subVectors(o, target).normalize(), 1.5 * Math.sin(Math.min(1, h.t / HOLD) * Math.PI));
      if (h.t >= HOLD) { h.phase = 3; h.t = 0; h.from.copy(h.at); }
    } else {
      const k = Math.min(1, h.t / BACK);
      const e = k * k * (3 - 2 * k);
      h.at.lerpVectors(h.from, o, e); h.at.y += Math.sin(k * Math.PI) * 2;
      if (k >= 1) { h.phase = 0; h.obj.visible = h.cable.visible = false; return; }
    }
    h.obj.visible = h.cable.visible = true;
    h.obj.position.copy(h.at);
    _v.subVectors(h.at, o);
    const len = _v.length();
    _v.divideScalar(Math.max(len, 1e-3));
    _q.setFromUnitVectors(Y, _v);
    h.cable.position.copy(o); h.cable.quaternion.copy(_q); h.cable.scale.set(1, len, 1);
    // the hook hangs back along the cable, its curl leading
    h.obj.quaternion.setFromUnitVectors(Y, _w.copy(_v).negate());
  }

  private updateBursts(dt: number): void {
    const P = this.bursts;
    _q.identity();
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      P.age[i] += dt;
      if (P.age[i] >= P.life[i]) { P.hide(i); continue; }
      const k = P.age[i] / P.life[i];
      const s = P.size[i] * (0.35 + 0.9 * (1 - (1 - k) * (1 - k)));
      P.put(i, P.p[i], _q, s, s, s);
      P.mesh.setColorAt(i, _c.copy(P.color[i]).multiplyScalar((1 - k) * (1 - k) * 1.2));
    }
    P.commit(true);
  }
}
