/**
 * Camera-facing ribbons rebuilt every frame into one dynamic geometry: electric arcs and object trails share it,
 * so all of them together cost one draw call. Additive, HDR colour with a white-hot core.
 */
import * as THREE from 'three';
import { Rng } from '../core/rng';

const VERT = /* glsl */ `
attribute vec4 rCol;
attribute vec2 rUv;
varying vec4 vCol;
varying vec2 vUv;
void main() { vCol = rCol; vUv = rUv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const FRAG = /* glsl */ `
varying vec4 vCol;
varying vec2 vUv;
uniform float uCore;
void main() {
  float x = abs(vUv.x);
  float glow = pow(max(0.0, 1.0 - x), 1.6);
  float core = pow(max(0.0, 1.0 - x), 9.0);
  float peak = max(max(vCol.r, vCol.g), vCol.b);
  vec3 col = vCol.rgb * glow + vec3(core) * peak * uCore;
  gl_FragColor = vec4(col * vCol.a, 1.0);
}`;

/** Something whose world position can be read each frame. */
export type PointSrc = THREE.Vector3 | THREE.Object3D | (() => THREE.Vector3);
export function readPoint(src: PointSrc, out: THREE.Vector3, local?: THREE.Vector3): THREE.Vector3 {
  if (typeof src === 'function') return out.copy(src());
  if ((src as THREE.Object3D).isObject3D) {
    const o = src as THREE.Object3D;
    o.updateWorldMatrix(true, false);
    return local ? out.copy(local).applyMatrix4(o.matrixWorld) : out.setFromMatrixPosition(o.matrixWorld);
  }
  return out.copy(src as THREE.Vector3);
}

export class RibbonBuffer {
  readonly mesh: THREE.Mesh;
  private posA: Float32Array; private colA: Float32Array; private uvA: Float32Array; private idx: Uint32Array;
  private geo: THREE.BufferGeometry;
  private nv = 0; private ni = 0;
  private readonly maxV: number;
  private eye = new THREE.Vector3(); private t = new THREE.Vector3(); private side = new THREE.Vector3(); private d = new THREE.Vector3();
  constructor(maxVerts = 6000) {
    this.maxV = maxVerts;
    this.posA = new Float32Array(maxVerts * 3); this.colA = new Float32Array(maxVerts * 4); this.uvA = new Float32Array(maxVerts * 2);
    this.idx = new Uint32Array(maxVerts * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.posA, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('rCol', new THREE.BufferAttribute(this.colA, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('rUv', new THREE.BufferAttribute(this.uvA, 2).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(this.idx, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.geo = g;
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uCore: { value: 0.55 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 25; this.mesh.name = 'fx.ribbons';
  }
  begin(camera: THREE.Camera): void { this.nv = 0; this.ni = 0; this.eye.setFromMatrixPosition(camera.matrixWorld); }
  /**
   * Append a strip through n points (xyz flat array). width/colour per point via callbacks writing into scratch.
   * col: r,g,b HDR and alpha per point in `cols` (n*4); widths in `ws` (n).
   */
  strip(pts: Float32Array, n: number, ws: Float32Array, cols: Float32Array): void {
    if (n < 2 || this.nv + n * 2 > this.maxV) return;
    const base = this.nv;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      this.t.set(pts[b * 3] - pts[a * 3], pts[b * 3 + 1] - pts[a * 3 + 1], pts[b * 3 + 2] - pts[a * 3 + 2]);
      this.d.set(this.eye.x - pts[i * 3], this.eye.y - pts[i * 3 + 1], this.eye.z - pts[i * 3 + 2]);
      this.side.crossVectors(this.t, this.d);
      const l = this.side.length();
      if (l < 1e-6) this.side.set(0, 1, 0); else this.side.multiplyScalar(1 / l);
      const w = ws[i] * 0.5;
      for (let s = 0; s < 2; s++) {
        const v = this.nv++, sg = s === 0 ? -1 : 1;
        this.posA[v * 3] = pts[i * 3] + this.side.x * w * sg;
        this.posA[v * 3 + 1] = pts[i * 3 + 1] + this.side.y * w * sg;
        this.posA[v * 3 + 2] = pts[i * 3 + 2] + this.side.z * w * sg;
        this.colA[v * 4] = cols[i * 4]; this.colA[v * 4 + 1] = cols[i * 4 + 1]; this.colA[v * 4 + 2] = cols[i * 4 + 2]; this.colA[v * 4 + 3] = cols[i * 4 + 3];
        this.uvA[v * 2] = sg; this.uvA[v * 2 + 1] = i / (n - 1);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const v = base + i * 2;
      this.idx[this.ni++] = v; this.idx[this.ni++] = v + 1; this.idx[this.ni++] = v + 2;
      this.idx[this.ni++] = v + 1; this.idx[this.ni++] = v + 3; this.idx[this.ni++] = v + 2;
    }
  }
  end(): void {
    const g = this.geo;
    for (const k of ['position', 'rCol', 'rUv'] as const) {
      const a = g.getAttribute(k) as THREE.BufferAttribute;
      a.clearUpdateRanges(); a.addUpdateRange(0, this.nv * a.itemSize); a.needsUpdate = this.nv > 0;
    }
    const ix = g.index!;
    ix.clearUpdateRanges(); ix.addUpdateRange(0, this.ni); ix.needsUpdate = this.ni > 0;
    g.setDrawRange(0, this.ni);
  }
}

// ---------------------------------------------------------------- arcs

export interface ArcOpts { color?: number; life?: number; jitter?: number; width?: number; branches?: number; rate?: number; intensity?: number }
const SEG = 16; // main bolt segments (17 points), midpoint displacement in 4 levels
const BR = 6;   // points per branch

export class Arc {
  a: PointSrc; b: PointSrc;
  age = 0; life = 0.4; jitter = 0.6; width = 0.18; rate = 30; branches = 2; intensity = 3; live = true; hold = false;
  col = new THREE.Color();
  // offsets in the arc basis: (side1, side2) per point
  off = new Float32Array((SEG + 1) * 2);
  brStart = new Int8Array(3); brOff = new Float32Array(3 * BR * 3); brOn = new Float32Array(3);
  gen = -1; flick = 1;
  constructor(a: PointSrc, b: PointSrc) { this.a = a; this.b = b; }
}

export class Arcs {
  readonly list: Arc[] = [];
  private rng = new Rng('fx.arcs');
  private pa = new THREE.Vector3(); private pb = new THREE.Vector3(); private ax = new THREE.Vector3(); private s1 = new THREE.Vector3(); private s2 = new THREE.Vector3();
  private pts = new Float32Array((SEG + 1) * 3); private ws = new Float32Array(SEG + 1); private cols = new Float32Array((SEG + 1) * 4);
  constructor(readonly cap = 24) {}
  add(a: PointSrc, b: PointSrc, o: ArcOpts, hold: boolean): Arc {
    if (this.list.length >= this.cap) this.list.shift();
    const arc = new Arc(a, b);
    arc.col.set(o.color ?? 0x9fd8ff); arc.life = o.life ?? 0.35; arc.jitter = o.jitter ?? 0.12; arc.width = o.width ?? 0.3;
    arc.branches = Math.min(3, o.branches ?? 2); arc.rate = o.rate ?? 30; arc.intensity = o.intensity ?? 4; arc.hold = hold;
    this.list.push(arc);
    return arc;
  }
  clear(): void { this.list.length = 0; }
  private regen(arc: Arc): void {
    const r = this.rng, off = arc.off;
    off.fill(0);
    // midpoint displacement: amplitude halves each level
    let amp = 1;
    for (let step = SEG; step > 1; step >>= 1) {
      for (let i = step >> 1; i < SEG; i += step) {
        const l = i - (step >> 1), h = i + (step >> 1);
        off[i * 2] = (off[l * 2] + off[h * 2]) * 0.5 + r.gauss() * amp * 0.5;
        off[i * 2 + 1] = (off[l * 2 + 1] + off[h * 2 + 1]) * 0.5 + r.gauss() * amp * 0.5;
      }
      amp *= 0.55;
    }
    for (let k = 0; k < 3; k++) {
      arc.brOn[k] = k < arc.branches && r.chance(0.75) ? 1 : 0;
      arc.brStart[k] = r.int(3, SEG - 4);
      const dx = r.gauss(), dy = r.gauss(), along = r.range(0.02, 0.06);
      for (let j = 0; j < BR; j++) {
        const f = (j + 1) / BR;
        arc.brOff[(k * BR + j) * 3] = along * f;
        arc.brOff[(k * BR + j) * 3 + 1] = dx * 0.55 * f + r.gauss() * 0.12;
        arc.brOff[(k * BR + j) * 3 + 2] = dy * 0.55 * f + r.gauss() * 0.12;
      }
    }
    arc.flick = r.range(0.55, 1.0);
  }
  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      a.age += dt;
      if ((!a.hold && a.age >= a.life) || !a.live) this.list.splice(i, 1);
    }
  }
  write(buf: RibbonBuffer): void {
    for (const arc of this.list) {
      const g = Math.floor(arc.age * arc.rate);
      if (g !== arc.gen) { arc.gen = g; this.regen(arc); }
      readPoint(arc.a, this.pa); readPoint(arc.b, this.pb);
      this.ax.subVectors(this.pb, this.pa);
      const len = this.ax.length();
      if (len < 1e-4) continue;
      this.ax.multiplyScalar(1 / len);
      this.s1.set(0, 1, 0);
      if (Math.abs(this.ax.y) > 0.9) this.s1.set(1, 0, 0);
      this.s2.crossVectors(this.ax, this.s1).normalize(); this.s1.crossVectors(this.s2, this.ax).normalize();
      const t = arc.hold ? 0 : arc.age / arc.life;
      const fade = arc.hold ? 1 : (1 - t * t);
      const k = arc.intensity * fade * arc.flick, amp = arc.jitter * len;
      for (let i = 0; i <= SEG; i++) {
        const f = i / SEG;
        const o1 = arc.off[i * 2] * amp, o2 = arc.off[i * 2 + 1] * amp;
        this.pts[i * 3] = this.pa.x + this.ax.x * len * f + this.s1.x * o1 + this.s2.x * o2;
        this.pts[i * 3 + 1] = this.pa.y + this.ax.y * len * f + this.s1.y * o1 + this.s2.y * o2;
        this.pts[i * 3 + 2] = this.pa.z + this.ax.z * len * f + this.s1.z * o1 + this.s2.z * o2;
        this.ws[i] = arc.width * (0.75 + 0.5 * Math.sin(f * Math.PI)) * (0.6 + 0.4 * arc.flick);
        this.cols[i * 4] = arc.col.r * k; this.cols[i * 4 + 1] = arc.col.g * k; this.cols[i * 4 + 2] = arc.col.b * k; this.cols[i * 4 + 3] = 1;
      }
      buf.strip(this.pts, SEG + 1, this.ws, this.cols);
      // branches: from a point on the main bolt, wander off and thin out
      for (let b = 0; b < 3; b++) {
        if (!arc.brOn[b]) continue;
        const s = arc.brStart[b];
        const bx = this.pts[s * 3], by = this.pts[s * 3 + 1], bz = this.pts[s * 3 + 2];
        this.pts[0] = bx; this.pts[1] = by; this.pts[2] = bz;
        this.ws[0] = arc.width * 0.6;
        this.cols[0] = arc.col.r * k * 0.8; this.cols[1] = arc.col.g * k * 0.8; this.cols[2] = arc.col.b * k * 0.8; this.cols[3] = 1;
        for (let j = 0; j < BR; j++) {
          const o = (b * BR + j) * 3, f = (j + 1) / BR;
          const u = arc.brOff[o] * len, o1 = arc.brOff[o + 1] * amp, o2 = arc.brOff[o + 2] * amp;
          const p = (j + 1) * 3;
          this.pts[p] = bx + this.ax.x * u + this.s1.x * o1 + this.s2.x * o2;
          this.pts[p + 1] = by + this.ax.y * u + this.s1.y * o1 + this.s2.y * o2;
          this.pts[p + 2] = bz + this.ax.z * u + this.s1.z * o1 + this.s2.z * o2;
          this.ws[j + 1] = arc.width * 0.6 * (1 - f * 0.85);
          const kk = k * 0.8 * (1 - f * 0.6);
          this.cols[(j + 1) * 4] = arc.col.r * kk; this.cols[(j + 1) * 4 + 1] = arc.col.g * kk; this.cols[(j + 1) * 4 + 2] = arc.col.b * kk; this.cols[(j + 1) * 4 + 3] = 1;
        }
        buf.strip(this.pts, BR + 1, this.ws, this.cols);
      }
    }
  }
}

// ---------------------------------------------------------------- trails

export interface TrailOpts { color?: number; width?: number; /** seconds of history */ length?: number; offset?: THREE.Vector3; intensity?: number; /** head colour mix to white 0..1 */ hot?: number }
export interface TrailHandle { stop(): void; readonly alive: boolean; setIntensity(k: number): void }
const TMAX = 48;

class Trail implements TrailHandle {
  src: THREE.Object3D | (() => THREE.Vector3);
  offset: THREE.Vector3 | undefined;
  col = new THREE.Color(); width = 1; length = 0.5; intensity = 2.5; hot = 0.4; k = 1;
  pts = new Float32Array(TMAX * 3); times = new Float32Array(TMAX); n = 0; head = 0;
  stopped = false; dead = false; clock = 0;
  constructor(src: THREE.Object3D | (() => THREE.Vector3)) { this.src = src; }
  stop(): void { this.stopped = true; }
  get alive(): boolean { return !this.dead; }
  setIntensity(k: number): void { this.k = k; }
}

export class Trails {
  readonly list: Trail[] = [];
  private p = new THREE.Vector3();
  private pts = new Float32Array(TMAX * 3); private ws = new Float32Array(TMAX); private cols = new Float32Array(TMAX * 4);
  add(src: THREE.Object3D | (() => THREE.Vector3), o: TrailOpts): TrailHandle {
    const t = new Trail(src);
    t.col.set(o.color ?? 0xffd97a); t.width = o.width ?? 2; t.length = o.length ?? 0.45; t.offset = o.offset?.clone();
    t.intensity = o.intensity ?? 3; t.hot = o.hot ?? 0.5;
    this.list.push(t);
    return t;
  }
  clear(): void { for (const t of this.list) t.dead = true; this.list.length = 0; }
  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const t = this.list[i];
      t.clock += dt;
      // drop expired points from the tail (oldest first: stored in insertion order with a moving start)
      while (t.n > 0 && t.clock - t.times[t.head] > t.length) { t.head = (t.head + 1) % TMAX; t.n--; }
      if (!t.stopped) {
        readPoint(t.src as PointSrc, this.p, t.offset);
        const last = (t.head + t.n - 1 + TMAX) % TMAX;
        const moved = t.n === 0 ? Infinity : Math.hypot(this.p.x - t.pts[last * 3], this.p.y - t.pts[last * 3 + 1], this.p.z - t.pts[last * 3 + 2]);
        if (moved > 0.05) {
          if (t.n === TMAX) { t.head = (t.head + 1) % TMAX; t.n--; }
          const w = (t.head + t.n) % TMAX;
          t.pts[w * 3] = this.p.x; t.pts[w * 3 + 1] = this.p.y; t.pts[w * 3 + 2] = this.p.z; t.times[w] = t.clock; t.n++;
        }
      } else if (t.n === 0) { t.dead = true; this.list.splice(i, 1); }
    }
  }
  write(buf: RibbonBuffer): void {
    for (const t of this.list) {
      if (t.n < 2) continue;
      const n = t.n;
      for (let j = 0; j < n; j++) {
        const s = (t.head + j) % TMAX;
        this.pts[j * 3] = t.pts[s * 3]; this.pts[j * 3 + 1] = t.pts[s * 3 + 1]; this.pts[j * 3 + 2] = t.pts[s * 3 + 2];
        const age = (t.clock - t.times[s]) / t.length; // 0 head .. 1 tail
        const f = Math.max(0, 1 - age);
        this.ws[j] = t.width * Math.pow(f, 0.5);
        const k = t.intensity * t.k * f * (0.4 + 0.6 * f), hot = t.hot * f * f;
        this.cols[j * 4] = (t.col.r + (1 - t.col.r) * hot) * k;
        this.cols[j * 4 + 1] = (t.col.g + (1 - t.col.g) * hot) * k;
        this.cols[j * 4 + 2] = (t.col.b + (1 - t.col.b) * hot) * k;
        this.cols[j * 4 + 3] = 1;
      }
      buf.strip(this.pts, n, this.ws, this.cols);
    }
  }
}
