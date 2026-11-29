/**
 * Shock rings (one instanced draw call) and tumbling debris chunks (one instanced draw call, cel-shaded).
 */
import * as THREE from 'three';
import { cel } from '../gfx/materials';

const RING_VERT = /* glsl */ `
attribute vec4 iRing;   // age01, band width (fraction of radius), intensity, seed
attribute vec3 iCol;
varying vec2 vUv;
varying vec4 vR;
varying vec3 vC;
void main() {
  vUv = uv; vR = iRing; vC = iCol;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const RING_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vR;
varying vec3 vC;
float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float an(float x, float s) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i + s), h11(i + 1.0 + s), f); }
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float t = vR.x, w = clamp(vR.y, 0.02, 0.9);
  float ang = atan(p.y, p.x) / 6.2831853 + 0.5;
  float brk = 0.55 + 0.45 * an(ang * 22.0, vR.w * 31.0);
  float lead = (1.0 - smoothstep(0.985, 1.0, r)) * smoothstep(1.0 - w * 0.22, 0.99, r);
  float body = smoothstep(1.0 - w, 1.0, r); body *= body * (1.0 - smoothstep(0.97, 1.0, r));
  float fade = pow(max(0.0, 1.0 - t), 1.6);
  float a = (lead * 1.4 + body * 0.6 * brk) * fade * vR.z;
  vec3 col = vC * a + vec3(lead * fade * vR.z * 0.9);
  gl_FragColor = vec4(col, 1.0);
}`;

interface Ring { age: number; life: number; r0: number; r1: number; width: number; col: THREE.Color; pos: THREE.Vector3; normal: THREE.Vector3; face: boolean; inten: number; seed: number; pow: number }

export class Rings {
  readonly mesh: THREE.InstancedMesh;
  private list: Ring[] = [];
  private free: Ring[] = [];
  private aRing: THREE.InstancedBufferAttribute; private aCol: THREE.InstancedBufferAttribute;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private up = new THREE.Vector3(0, 0, 1);
  private v = new THREE.Vector3();
  constructor(readonly cap = 48) {
    const g = new THREE.PlaneGeometry(2, 2);
    this.aRing = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iRing', this.aRing); g.setAttribute('iCol', this.aCol);
    const mat = new THREE.ShaderMaterial({ vertexShader: RING_VERT, fragmentShader: RING_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 15; this.mesh.name = 'fx.rings';
  }
  add(at: THREE.Vector3, o: { radius: number; r0?: number; color: number; life: number; width: number; normal?: THREE.Vector3; ground: boolean; intensity?: number; seed: number; pow?: number }): void {
    if (this.list.length >= this.cap) this.free.push(this.list.shift()!);
    const r = this.free.pop() ?? { age: 0, life: 1, r0: 0, r1: 1, width: 1, col: new THREE.Color(), pos: new THREE.Vector3(), normal: new THREE.Vector3(), face: false, inten: 1, seed: 0, pow: 3 };
    r.age = 0; r.life = o.life; r.r1 = o.radius; r.r0 = o.r0 ?? o.radius * 0.08; r.width = o.width; r.col.set(o.color);
    r.pos.copy(at); r.inten = o.intensity ?? 3; r.seed = o.seed; r.pow = o.pow ?? 3;
    if (o.ground) { r.pos.y = Math.max(r.pos.y, 0) + 0.06; r.normal.set(0, 1, 0); r.face = false; }
    else if (o.normal) { r.normal.copy(o.normal).normalize(); r.face = false; }
    else r.face = true;
    this.list.push(r);
  }
  clear(): void { while (this.list.length) this.free.push(this.list.pop()!); this.mesh.count = 0; }
  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const r = this.list[i];
      r.age += dt;
      if (r.age >= r.life) { this.free.push(r); this.list.splice(i, 1); }
    }
  }
  write(camera: THREE.Camera): void {
    const R = this.aRing.array as Float32Array, C = this.aCol.array as Float32Array;
    for (let i = 0; i < this.list.length; i++) {
      const r = this.list[i], t = r.age / r.life;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - t, r.pow));
      if (r.face) this.v.copy(camera.position).sub(r.pos).normalize(); else this.v.copy(r.normal);
      this.q.setFromUnitVectors(this.up, this.v);
      this.m.compose(r.pos, this.q, this.s.set(rad, rad, rad));
      this.mesh.setMatrixAt(i, this.m);
      R[i * 4] = t; R[i * 4 + 1] = r.width / Math.max(rad, 0.01); R[i * 4 + 2] = r.inten; R[i * 4 + 3] = r.seed;
      C[i * 3] = r.col.r; C[i * 3 + 1] = r.col.g; C[i * 3 + 2] = r.col.b;
    }
    this.mesh.count = this.list.length;
    this.mesh.instanceMatrix.needsUpdate = true; this.aRing.needsUpdate = true; this.aCol.needsUpdate = true;
  }
  get live(): number { return this.list.length; }
}

/** Tumbling chunks of road and armour grit: thrown, bounce once or twice, shrink away. */
export class Debris {
  readonly mesh: THREE.InstancedMesh;
  private pos: Float32Array; private vel: Float32Array; private rot: Float32Array; private spin: Float32Array;
  private age: Float32Array; private life: Float32Array; private size: Float32Array;
  count = 0;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private c = new THREE.Color();
  constructor(readonly cap = 96) {
    const g = new THREE.IcosahedronGeometry(0.5, 0);
    g.scale(1, 0.7, 0.85);
    this.mesh = new THREE.InstancedMesh(g, cel(0xffffff), cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < cap; i++) this.mesh.setColorAt(i, this.c.set(0x6b6270));
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.name = 'fx.debris';
    this.pos = new Float32Array(cap * 3); this.vel = new Float32Array(cap * 3); this.rot = new Float32Array(cap * 3);
    this.spin = new Float32Array(cap * 3); this.age = new Float32Array(cap); this.life = new Float32Array(cap); this.size = new Float32Array(cap);
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, spin: number, color: number, rx: number, ry: number): void {
    if (this.count >= this.cap) return;
    const i = this.count++;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3);
    this.rot[i * 3] = rx; this.rot[i * 3 + 1] = ry; this.rot[i * 3 + 2] = rx * 0.7;
    this.spin[i * 3] = spin; this.spin[i * 3 + 1] = spin * 0.6; this.spin[i * 3 + 2] = -spin * 0.8;
    this.age[i] = 0; this.life[i] = life; this.size[i] = size;
    this.mesh.setColorAt(i, this.c.set(color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  clear(): void { this.count = 0; this.mesh.count = 0; }
  update(dt: number): void {
    const P = this.pos, V = this.vel;
    for (let i = 0; i < this.count; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        const j = --this.count;
        if (i !== j) {
          P.copyWithin(i * 3, j * 3, j * 3 + 3); V.copyWithin(i * 3, j * 3, j * 3 + 3); this.rot.copyWithin(i * 3, j * 3, j * 3 + 3);
          this.spin.copyWithin(i * 3, j * 3, j * 3 + 3); this.age[i] = this.age[j]; this.life[i] = this.life[j]; this.size[i] = this.size[j];
          this.mesh.getColorAt(j, this.c); this.mesh.setColorAt(i, this.c);
        }
        i--; continue;
      }
      const k = i * 3, d = Math.exp(-0.4 * dt);
      V[k] *= d; V[k + 2] *= d; V[k + 1] -= 22 * dt;
      P[k] += V[k] * dt; P[k + 1] += V[k + 1] * dt; P[k + 2] += V[k + 2] * dt;
      const r = this.size[i] * 0.35;
      if (P[k + 1] < r) {
        P[k + 1] = r;
        if (V[k + 1] < 0) { V[k + 1] = -V[k + 1] * 0.32; V[k] *= 0.55; V[k + 2] *= 0.55; for (let a = 0; a < 3; a++) this.spin[k + a] *= 0.5; }
      }
      for (let a = 0; a < 3; a++) this.rot[k + a] += this.spin[k + a] * dt;
    }
  }
  write(): void {
    for (let i = 0; i < this.count; i++) {
      const k = i * 3, t = this.age[i] / this.life[i];
      const sc = this.size[i] * (t > 0.8 ? 1 - (t - 0.8) / 0.2 : 1);
      this.q.setFromEuler(this.e.set(this.rot[k], this.rot[k + 1], this.rot[k + 2]));
      this.m.compose(this.p.set(this.pos[k], this.pos[k + 1], this.pos[k + 2]), this.q, this.s.set(sc, sc, sc));
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
