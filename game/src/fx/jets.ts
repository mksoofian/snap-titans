/**
 * Attached cones (thruster flames, additive; water columns, cel-shaded alpha), each family one instanced draw call.
 * Also the radial hero burst (one billboard) and the pool of short point-light flashes.
 */
import * as THREE from 'three';
import { readPoint } from './ribbons';

const JET_VERT = /* glsl */ `
attribute vec4 iJet;  // throttle, seed, widen, unused
attribute vec3 iCol;
uniform float uTime;
varying float vAlong;
varying float vAng;
varying float vNdv;
varying vec4 vJ;
varying vec3 vCol;
void main() {
  vJ = iJet; vCol = iCol;
  float along = -position.y;            // 0 nozzle .. 1 tip
  vAlong = along;
  vAng = atan(position.x, position.z);
#ifdef WATER
  float prof = 1.0 + along * iJet.z + 0.08 * sin(along * 19.0 - uTime * 21.0 + iJet.y * 7.0);
#else
  float prof = pow(max(0.0, 1.0 - along), 0.8) * (1.0 + 0.35 * sin(along * 3.1416)) + 0.03;
#endif
  vec3 p = vec3(position.x * prof, position.y, position.z * prof);
  vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vec3 wn = normalize(mat3(modelMatrix * instanceMatrix) * vec3(normal.x, 0.0, normal.z));
  vec3 vd = normalize(cameraPosition - wp.xyz);
  vNdv = abs(dot(wn, vd));
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const JET_FRAG = /* glsl */ `
uniform float uTime;
varying float vAlong;
varying float vAng;
varying float vNdv;
varying vec4 vJ;
varying vec3 vCol;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float s = vJ.y * 13.7;
#ifdef WATER
  float n = vn(vec2(vAng * 2.2 + s, vAlong * 4.0 - uTime * 11.0));
  float n2 = vn(vec2(vAng * 5.0 - s, vAlong * 9.0 - uTime * 17.0));
  // streaky column: long ropes of water that thin out toward the end, translucent between the ropes
  float rope = vn(vec2(vAng * 3.0 + s, vAlong * 1.5 - uTime * 6.0));
  float body = rope * 0.55 + n * 0.3 + n2 * 0.15 + (1.0 - vAlong) * 0.2 - vAlong * vAlong * 0.3;
  float edge = smoothstep(0.05, 0.35, vNdv);
  float a = (smoothstep(0.5, 0.56, body) * 0.85 + 0.18 * edge) * vJ.x * (1.0 - smoothstep(0.85, 1.0, vAlong) * 0.6);
  float lit = smoothstep(0.45, 0.55, vNdv * 0.7 + n2 * 0.5);
  vec3 deep = vec3(0.16, 0.36, 0.85), mid = vCol * vec3(0.7, 0.85, 1.0);
  vec3 col = mix(deep, mid, lit);
  col = mix(col, vec3(1.0), smoothstep(0.66, 0.74, body) * 0.8);
  gl_FragColor = vec4(col, a);
#else
  float n = vn(vec2(vAng * 1.5 + s, vAlong * 7.0 - uTime * 26.0));
  float end = 0.55 + 0.4 * vJ.x;
  float shape = (1.0 - smoothstep(end - 0.3 + n * 0.25, end + 0.1, vAlong));
  float ndv = clamp(vNdv, 0.0, 1.0);
  float core = pow(ndv, 4.0) * pow(max(0.0, 1.0 - vAlong * 1.6), 1.2);
  float dia = 1.0 + 0.8 * smoothstep(0.7, 1.0, sin(vAlong * 34.0 - uTime * 3.0)) * (1.0 - vAlong) * ndv;
  float peak = max(max(vCol.r, vCol.g), vCol.b);
  vec3 body = mix(vCol, vCol * vec3(1.0, 0.35, 0.15), smoothstep(0.1, 0.7, vAlong));
  vec3 col = mix(body, vec3(1.0, 0.97, 0.88) * peak * 1.3, clamp(core * 1.2, 0.0, 1.0));
  float a = shape * (0.12 + 0.88 * pow(ndv, 2.2)) * dia * vJ.x;
  gl_FragColor = vec4(col * a, 1.0);
#endif
}`;

export interface JetOpts {
  /** local offset of the nozzle on the object */ offset?: THREE.Vector3;
  /** local direction the jet points (default down, -Y) */ dir?: THREE.Vector3;
  length?: number; radius?: number; color?: number; throttle?: number;
  /** water only: cone widening factor along the column */ widen?: number;
}
export interface JetHandle {
  /** 0..1 power; a stopped jet fades out over ~0.2 s */ setThrottle(k: number): void;
  stop(): void;
  readonly alive: boolean;
}

export class Jet implements JetHandle {
  src: THREE.Object3D | (() => THREE.Vector3);
  offset = new THREE.Vector3(); dir = new THREE.Vector3(0, -1, 0);
  length = 3; radius = 0.5; col = new THREE.Color(); widen = 1.2;
  target = 1; throttle = 0; stopped = false; dead = false; seed = 0; age = 0;
  // world state, computed in update
  wPos = new THREE.Vector3(); wDir = new THREE.Vector3(0, -1, 0); wLen = 3; hitGround = false;
  constructor(src: THREE.Object3D | (() => THREE.Vector3)) { this.src = src; }
  setThrottle(k: number): void { this.target = k; }
  stop(): void { this.stopped = true; }
  get alive(): boolean { return !this.dead; }
}

export class Jets {
  readonly mesh: THREE.InstancedMesh;
  readonly list: Jet[] = [];
  private aJet: THREE.InstancedBufferAttribute; private aCol: THREE.InstancedBufferAttribute;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private down = new THREE.Vector3(0, -1, 0);
  private wq = new THREE.Quaternion();
  readonly uTime = { value: 0 };
  constructor(readonly water: boolean, readonly cap = 16) {
    const g = new THREE.CylinderGeometry(1, 1, 1, 16, 12, true);
    g.translate(0, -0.5, 0);
    this.aJet = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iJet', this.aJet); g.setAttribute('iCol', this.aCol);
    const mat = new THREE.ShaderMaterial({
      vertexShader: JET_VERT, fragmentShader: JET_FRAG, uniforms: { uTime: this.uTime }, defines: water ? { WATER: '' } : {},
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: water ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = water ? 12 : 22; this.mesh.name = water ? 'fx.water' : 'fx.flames';
  }
  add(src: THREE.Object3D | (() => THREE.Vector3), o: JetOpts, seed: number): Jet {
    if (this.list.length >= this.cap) this.list.shift()!.dead = true;
    const j = new Jet(src);
    if (o.offset) j.offset.copy(o.offset);
    if (o.dir) j.dir.copy(o.dir).normalize();
    j.length = o.length ?? (this.water ? 14 : 3); j.radius = o.radius ?? (this.water ? 0.55 : 0.45);
    j.col.set(o.color ?? (this.water ? 0xbfe6ff : 0xffa040)); j.target = o.throttle ?? 1; j.widen = o.widen ?? 0.9; j.seed = seed;
    this.list.push(j);
    return j;
  }
  clear(): void { for (const j of this.list) j.dead = true; this.list.length = 0; this.mesh.count = 0; }
  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const j = this.list[i];
      j.age += dt;
      const goal = j.stopped ? 0 : j.target;
      j.throttle += (goal - j.throttle) * (1 - Math.exp(-dt * (goal > j.throttle ? 18 : 10)));
      if (j.stopped && j.throttle < 0.02) { j.dead = true; this.list.splice(i, 1); continue; }
      const o = j.src as THREE.Object3D;
      readPoint(j.src, j.wPos, j.offset);
      j.wDir.copy(j.dir);
      if (o.isObject3D) { o.getWorldQuaternion(this.wq); j.wDir.applyQuaternion(this.wq); }
      j.wLen = j.length; j.hitGround = false;
      if (this.water && j.wDir.y < -0.15) {
        const t = j.wPos.y / -j.wDir.y;
        if (t < j.length) { j.wLen = Math.max(0.1, t); j.hitGround = true; }
      }
    }
  }
  write(): void {
    const A = this.aJet.array as Float32Array, C = this.aCol.array as Float32Array;
    for (let i = 0; i < this.list.length; i++) {
      const j = this.list[i];
      this.q.setFromUnitVectors(this.down, j.wDir);
      const flick = this.water ? 1 : 0.9 + 0.1 * Math.sin(j.age * 53 + j.seed * 9) * Math.sin(j.age * 31);
      const len = j.wLen * (this.water ? 1 : (0.35 + 0.65 * j.throttle) * flick);
      const r = j.radius * (this.water ? 1 : 0.6 + 0.4 * j.throttle);
      this.m.compose(j.wPos, this.q, this.s.set(r, len, r));
      this.mesh.setMatrixAt(i, this.m);
      A[i * 4] = Math.min(1, j.throttle); A[i * 4 + 1] = j.seed; A[i * 4 + 2] = this.water ? j.widen : 0; A[i * 4 + 3] = 0;
      const k = this.water ? 1 : 1.0;
      C[i * 3] = j.col.r * k; C[i * 3 + 1] = j.col.g * k; C[i * 3 + 2] = j.col.b * k;
    }
    this.mesh.count = this.list.length;
    this.mesh.instanceMatrix.needsUpdate = true; this.aJet.needsUpdate = true; this.aCol.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- radial hero burst

const BURST_VERT = /* glsl */ `
uniform vec3 uCenter;
uniform float uSize;
uniform float uRoll;
varying vec2 vP;
void main() {
  vP = position.xy * 2.0;
  vec4 mv = viewMatrix * vec4(uCenter, 1.0);
  float s = sin(uRoll), c = cos(uRoll);
  vec2 o = vec2(c * position.x - s * position.y, s * position.x + c * position.y) * uSize * 2.0;
  mv.xy += o;
  gl_Position = projectionMatrix * mv;
}`;
const BURST_FRAG = /* glsl */ `
uniform float uT;      // age 0..1
uniform float uK;      // intensity
uniform float uRays;
uniform float uSeed;
uniform vec3 uColA;
uniform vec3 uColB;
varying vec2 vP;
float h11(float n) { return fract(sin(n * 91.7 + uSeed) * 43758.5453); }
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float ang = atan(vP.y, vP.x) / 6.2831853 + 0.5;
  float x = ang * uRays;
  float id = floor(x), f = fract(x) - 0.5;
  float hw = mix(0.08, 0.38, h11(id));               // half width of this ray (fraction of a sector)
  float len = mix(0.45, 1.0, h11(id + 17.0));
  float on = step(0.28, h11(id + 3.0));
  float grow = 1.0 - pow(max(0.0, 1.0 - uT * 3.0), 3.0);
  float reach = len * grow;
  float inner = 0.12 + 0.25 * uT;
  float edge = hw * (0.35 + 0.65 * r);              // rays widen outward like wedges
  float ray = (1.0 - smoothstep(edge * 0.55, edge, abs(f))) * on;
  ray *= (1.0 - smoothstep(reach - 0.12, reach, r)) * smoothstep(inner, inner + 0.12, r);
  float glow = exp(-r * r * 9.0) * (1.0 - uT);
  vec3 col = mix(uColA, uColB, step(0.5, h11(id + 7.0))) * ray * (1.0 - r * 0.6) + uColA * glow * 0.8;
  float fade = 1.0 - smoothstep(0.55, 1.0, uT);
  gl_FragColor = vec4(col * uK * fade, 1.0);
}`;

export class Burst {
  readonly mesh: THREE.Mesh;
  private u = {
    uCenter: { value: new THREE.Vector3() }, uSize: { value: 30 }, uRoll: { value: 0 }, uT: { value: 1 }, uK: { value: 2 },
    uRays: { value: 48 }, uSeed: { value: 0 }, uColA: { value: new THREE.Color(0xffd97a) }, uColB: { value: new THREE.Color(0xffffff) },
  };
  private age = 1; private life = 1; private spin = 0.15;
  constructor() {
    const mat = new THREE.ShaderMaterial({ vertexShader: BURST_VERT, fragmentShader: BURST_FRAG, uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 5; this.mesh.name = 'fx.burst';
  }
  fire(at: THREE.Vector3, o: { radius?: number; color?: number; color2?: number; life?: number; rays?: number; intensity?: number; seed?: number }): void {
    this.u.uCenter.value.copy(at); this.u.uSize.value = o.radius ?? 30; this.u.uColA.value.set(o.color ?? 0xffd97a);
    this.u.uColB.value.set(o.color2 ?? 0xfff4e0); this.u.uRays.value = o.rays ?? 44; this.u.uK.value = o.intensity ?? 1.8;
    this.u.uSeed.value = o.seed ?? 0; this.life = o.life ?? 1.6; this.age = 0; this.mesh.visible = true;
  }
  clear(): void { this.age = this.life; this.mesh.visible = false; }
  update(dt: number): void {
    if (!this.mesh.visible) return;
    this.age += dt;
    this.u.uT.value = Math.min(1, this.age / this.life);
    this.u.uRoll.value += this.spin * dt;
    if (this.age >= this.life) this.mesh.visible = false;
  }
}

// ---------------------------------------------------------------- light flashes

/** A fixed pool of point lights, always in the scene (intensity 0 when idle) so the shader light count never changes. */
export class LightPool {
  readonly lights: THREE.PointLight[] = [];
  private age: number[] = []; private life: number[] = []; private peak: number[] = []; private next = 0;
  constructor(scene: THREE.Scene, n = 3) {
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 20, 2);
      l.name = `fx.light${i}`; l.castShadow = false;
      scene.add(l);
      this.lights.push(l); this.age.push(1); this.life.push(1); this.peak.push(0);
    }
  }
  flash(at: THREE.Vector3, color: number, intensity: number, range: number, life: number): void {
    // take the dimmest light
    let best = 0, bestV = Infinity;
    for (let i = 0; i < this.lights.length; i++) { if (this.lights[i].intensity < bestV) { bestV = this.lights[i].intensity; best = i; } }
    const l = this.lights[best];
    l.position.copy(at); l.color.set(color); l.distance = range;
    this.age[best] = 0; this.life[best] = life; this.peak[best] = intensity;
    l.intensity = intensity;
  }
  clear(): void { for (let i = 0; i < this.lights.length; i++) { this.age[i] = this.life[i]; this.lights[i].intensity = 0; } }
  update(dt: number): void {
    for (let i = 0; i < this.lights.length; i++) {
      if (this.age[i] >= this.life[i]) { this.lights[i].intensity = 0; continue; }
      this.age[i] += dt;
      const t = Math.min(1, this.age[i] / this.life[i]);
      this.lights[i].intensity = this.peak[i] * Math.pow(1 - t, 2.2);
    }
  }
}
