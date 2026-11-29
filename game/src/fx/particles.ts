/**
 * Instanced billboard particles. One draw call per system. CPU-simulated in flat typed arrays, written to instanced
 * attributes each frame, no allocation in update paths. Deterministic: seeds come from the caller's Rng.
 *
 * Kinds (one system can mix them; the shader branches on kind):
 *   STREAK  hot line stretched along the velocity (sparks, droplets, embers in motion)
 *   GLOW    soft round glow with a hot core
 *   STAR    star glint: long horizontal streak, a shorter vertical one and a halo (lens glint)
 *   PUFF    cel-shaded billow with a noisy edge that erodes as it ages (dust, steam, mist, spray)
 * The additive system draws STREAK/GLOW/STAR; the puff system draws PUFF with normal blending, sorted back to front.
 *
 * Emit by filling `proto` and calling `emit(x, y, z, vx, vy, vz)`; proto stays as set, so an emitter sets the shared
 * fields once and only changes what varies.
 */
import * as THREE from 'three';

export const STREAK = 0, GLOW = 1, STAR = 2, PUFF = 3;

export interface Proto {
  kind: number; life: number;
  /** width in metres at birth and death (PUFF: diameter) */
  size0: number; size1: number;
  /** size ease power: size = mix(size0, size1, 1 - (1 - t)^sizePow) */
  sizePow: number;
  /** STREAK: seconds of motion the streak spans (length = speed * stretch); STAR: horizontal length / width */
  stretch: number;
  /** colour at birth and death, linear HDR (values above 1 bloom) */
  r0: number; g0: number; b0: number; r1: number; g1: number; b1: number;
  /** peak alpha, fade-in fraction of life, fade-out power (alpha *= 1 - t^fadePow) */
  alpha: number; fadeIn: number; fadePow: number;
  /** exponential drag per second, gravity m/s^2 (positive pulls down), ground bounce restitution (0 = pass through, <0 = stick at ground) */
  drag: number; grav: number; bounce: number;
  /** buoyancy m/s^2 upward that grows with age (steam and dust rise as they slow) */
  lift: number;
  rot: number; spin: number;
  /** metres to pull the quad toward the camera (draws in front of the surface it was emitted from) */
  bias: number;
  seed: number;
}

export function defaultProto(): Proto {
  return {
    kind: STREAK, life: 1, size0: 0.2, size1: 0.2, sizePow: 1, stretch: 0.05,
    r0: 1, g0: 1, b0: 1, r1: 1, g1: 1, b1: 1, alpha: 1, fadeIn: 0.05, fadePow: 2,
    drag: 0, grav: 0, bounce: 0, lift: 0, rot: 0, spin: 0, bias: 0, seed: 0,
  };
}

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iVel;
attribute vec4 iCol;
attribute vec4 iSize;   // width, stretch, rotation, bias
attribute vec4 iMisc;   // kind, age01, seed, unused
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vMisc;
varying float vRot;
void main() {
  vUv = uv;
  vCol = iCol;
  vMisc = iMisc;
  vRot = iSize.z;
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  float dist = length(mv.xyz);
  mv.xyz += (-mv.xyz / max(dist, 1e-3)) * min(iSize.w, dist * 0.5);
  vec2 c = position.xy; // -0.5..0.5
  float w = iSize.x;
  vec2 offs;
  if (iMisc.x < 0.5) {
    vec3 v = (viewMatrix * vec4(iVel, 0.0)).xyz;
    float sp = length(v.xy);
    vec2 dir = sp > 1e-4 ? v.xy / sp : vec2(0.0, 1.0);
    vec2 perp = vec2(dir.y, -dir.x);
    float len = max(w * 1.5, sp * iSize.y);
    offs = perp * c.x * w + dir * (c.y - 0.5) * len;
  } else if (iMisc.x < 2.5 && iMisc.x > 1.5) {
    offs = vec2(c.x * w * iSize.y, c.y * w);
  } else {
    float s = sin(iSize.z), co = cos(iSize.z);
    offs = vec2(co * c.x - s * c.y, s * c.x + co * c.y) * w;
  }
  mv.xy += offs;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG_ADD = /* glsl */ `
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vMisc;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float k = vMisc.x;
  float a; float core;
  if (k < 0.5) {
    float across = 1.0 - abs(p.x);
    float along = vUv.y;                       // 0 tail .. 1 head
    float tip = (1.0 - smoothstep(0.82, 1.0, along));  // round the head a little
    a = smoothstep(0.0, 0.7, across) * (0.12 + 0.88 * along * along) * tip;
    core = pow(max(across, 0.0), 6.0) * along;
  } else if (k < 1.5) {
    float r2 = dot(p, p);
    a = exp(-r2 * 5.0) * (1.0 - smoothstep(0.8, 1.0, r2));
    core = exp(-r2 * 26.0);
  } else {
    // star glint: the quad is stretch x wider than tall. x streak, short y streak, halo
    float h = exp(-abs(p.y) * 22.0) * pow(max(0.0, 1.0 - abs(p.x)), 2.0);
    float vx = p.x * 7.0;   // vertical streak lives in the centre seventh
    float v = exp(-abs(vx) * 9.0) * pow(max(0.0, 1.0 - abs(p.y)), 2.0) * step(abs(vx), 1.0);
    float halo = exp(-(vx * vx + p.y * p.y) * 3.0);
    a = clamp(h + v * 0.9 + halo * 0.55, 0.0, 1.0);
    core = exp(-(vx * vx + p.y * p.y) * 14.0);
  }
  vec3 col = vCol.rgb * a + vec3(core) * max(max(vCol.r, vCol.g), vCol.b) * 0.35;
  gl_FragColor = vec4(col * vCol.a, 1.0);
}`;

const FRAG_PUFF = /* glsl */ `
uniform vec3 uShade;
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vMisc;
varying float vRot;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float age = vMisc.y;
  float s = sin(vRot), c = cos(vRot);
  vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  vec2 o = vec2(vMisc.z * 17.31, vMisc.z * 9.17);
  float n = vnoise(q * 2.2 + o) * 0.6 + vnoise(q * 4.7 + o * 1.7 + age * 1.3) * 0.4;
  float r = length(p);
  // lumpy body: bulge outward where the noise is high, erode from the edge as it ages
  float body = 1.0 - r + (n - 0.5) * 0.7;
  float th = 0.06 + age * age * 0.75;
  float a = smoothstep(th, th + 0.1, body);
  // two-tone cel shading lit from above (screen up), with a thin bright rim on the lit side
  float l = p.y * 0.9 + (n - 0.5) * 0.9 + 0.12;
  vec3 lit = vCol.rgb;
  vec3 col = mix(lit * uShade, lit, smoothstep(-0.04, 0.04, l));
  col += lit * 0.18 * (1.0 - smoothstep(th, th + 0.1, body - 0.02)) * step(0.0, l);
  gl_FragColor = vec4(col, a * vCol.a);
}`;

export class Particles {
  readonly mesh: THREE.Mesh;
  readonly proto: Proto = defaultProto();
  readonly cap: number;
  count = 0;
  private readonly puff: boolean;
  // state
  private pos: Float32Array; private vel: Float32Array; private age: Float32Array; private life: Float32Array;
  private sz: Float32Array;   // size0, size1, sizePow, stretch
  private c0: Float32Array; private c1: Float32Array; // rgb + (alpha | fadeIn)
  private phys: Float32Array; // drag, grav, bounce, lift
  private misc: Float32Array; // kind, rot, spin, bias, seed, fadePow
  // gpu
  private aPos: THREE.InstancedBufferAttribute; private aVel: THREE.InstancedBufferAttribute;
  private aCol: THREE.InstancedBufferAttribute; private aSize: THREE.InstancedBufferAttribute;
  private aMisc: THREE.InstancedBufferAttribute;
  private geo: THREE.InstancedBufferGeometry;
  private attrs: THREE.InstancedBufferAttribute[];
  // sorting (puffs)
  private order: Uint16Array; private keys: Float32Array;

  constructor(cap: number, puff: boolean) {
    this.cap = cap; this.puff = puff;
    this.pos = new Float32Array(cap * 3); this.vel = new Float32Array(cap * 3);
    this.age = new Float32Array(cap); this.life = new Float32Array(cap);
    this.sz = new Float32Array(cap * 4); this.c0 = new Float32Array(cap * 4); this.c1 = new Float32Array(cap * 4);
    this.phys = new Float32Array(cap * 4); this.misc = new Float32Array(cap * 6);
    this.order = new Uint16Array(cap); this.keys = new Float32Array(cap);

    const g = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    g.index = quad.index; g.setAttribute('position', quad.getAttribute('position')); g.setAttribute('uv', quad.getAttribute('uv'));
    const mk = (n: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.aPos = mk(3); this.aVel = mk(3); this.aCol = mk(4); this.aSize = mk(4); this.aMisc = mk(4);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iVel', this.aVel); g.setAttribute('iCol', this.aCol);
    g.setAttribute('iSize', this.aSize); g.setAttribute('iMisc', this.aMisc);
    g.instanceCount = 0;
    this.attrs = [this.aPos, this.aVel, this.aCol, this.aSize, this.aMisc];
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: puff ? FRAG_PUFF : FRAG_ADD,
      uniforms: puff ? { uShade: { value: new THREE.Color(0.62, 0.56, 0.74) } } : {},
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      blending: puff ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = puff ? 10 : 20;
    this.mesh.name = puff ? 'fx.puffs' : 'fx.glow';
  }

  /** Spawn one particle from `proto` at (x,y,z) with velocity (vx,vy,vz). Returns false when the pool is full. */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number): boolean {
    if (this.count >= this.cap) return false;
    const i = this.count++, P = this.proto;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.age[i] = 0; this.life[i] = Math.max(1e-3, P.life);
    this.sz[i * 4] = P.size0; this.sz[i * 4 + 1] = P.size1; this.sz[i * 4 + 2] = P.sizePow; this.sz[i * 4 + 3] = P.stretch;
    this.c0[i * 4] = P.r0; this.c0[i * 4 + 1] = P.g0; this.c0[i * 4 + 2] = P.b0; this.c0[i * 4 + 3] = P.alpha;
    this.c1[i * 4] = P.r1; this.c1[i * 4 + 1] = P.g1; this.c1[i * 4 + 2] = P.b1; this.c1[i * 4 + 3] = P.fadeIn;
    this.phys[i * 4] = P.drag; this.phys[i * 4 + 1] = P.grav; this.phys[i * 4 + 2] = P.bounce; this.phys[i * 4 + 3] = P.lift;
    this.misc[i * 6] = P.kind; this.misc[i * 6 + 1] = P.rot; this.misc[i * 6 + 2] = P.spin; this.misc[i * 6 + 3] = P.bias;
    this.misc[i * 6 + 4] = P.seed; this.misc[i * 6 + 5] = P.fadePow;
    return true;
  }

  private kill(i: number): void {
    const j = --this.count;
    if (i === j) return;
    this.pos.copyWithin(i * 3, j * 3, j * 3 + 3); this.vel.copyWithin(i * 3, j * 3, j * 3 + 3);
    this.age[i] = this.age[j]; this.life[i] = this.life[j];
    this.sz.copyWithin(i * 4, j * 4, j * 4 + 4); this.c0.copyWithin(i * 4, j * 4, j * 4 + 4);
    this.c1.copyWithin(i * 4, j * 4, j * 4 + 4); this.phys.copyWithin(i * 4, j * 4, j * 4 + 4);
    this.misc.copyWithin(i * 6, j * 6, j * 6 + 6);
  }

  clear(): void { this.count = 0; this.geo.instanceCount = 0; }

  update(dt: number): void {
    if (dt <= 0) return;
    const { pos, vel, phys, misc } = this;
    for (let i = 0; i < this.count; i++) {
      const a = (this.age[i] += dt);
      if (a >= this.life[i]) { this.kill(i); i--; continue; }
      const drag = Math.exp(-phys[i * 4] * dt), grav = phys[i * 4 + 1], bounce = phys[i * 4 + 2];
      const lift = phys[i * 4 + 3] * Math.min(1, a / this.life[i] * 2);
      const k = i * 3;
      vel[k] *= drag; vel[k + 1] = vel[k + 1] * drag - (grav - lift) * dt; vel[k + 2] *= drag;
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      if (bounce !== 0 && pos[k + 1] < 0.02) {
        pos[k + 1] = 0.02;
        if (bounce > 0 && vel[k + 1] < 0) { vel[k + 1] = -vel[k + 1] * bounce; vel[k] *= 0.7; vel[k + 2] *= 0.7; }
        else if (bounce < 0) { vel[k + 1] = Math.max(0, vel[k + 1]); }
      }
      misc[i * 6 + 1] += misc[i * 6 + 2] * dt;
    }
  }

  /** Write live particles to the GPU. Call once per rendered frame, after update. */
  write(camera: THREE.Camera): void {
    const n = this.count;
    const P = this.aPos.array as Float32Array, V = this.aVel.array as Float32Array, C = this.aCol.array as Float32Array;
    const S = this.aSize.array as Float32Array, M = this.aMisc.array as Float32Array;
    const order = this.order;
    for (let i = 0; i < n; i++) order[i] = i;
    if (this.puff && n > 1) {
      const e = camera.matrixWorldInverse.elements, keys = this.keys;
      for (let i = 0; i < n; i++) {
        const k = i * 3;
        keys[i] = e[2] * this.pos[k] + e[6] * this.pos[k + 1] + e[10] * this.pos[k + 2] + e[14]; // view z (more negative = farther)
      }
      // shell sort, farthest first
      for (let gap = n >> 1; gap > 0; gap >>= 1) {
        for (let i = gap; i < n; i++) {
          const t = order[i], kt = keys[t];
          let j = i;
          while (j >= gap && keys[order[j - gap]] > kt) { order[j] = order[j - gap]; j -= gap; }
          order[j] = t;
        }
      }
    }
    for (let w = 0; w < n; w++) {
      const i = order[w];
      const t = this.age[i] / this.life[i];
      const k3 = i * 3, k4 = i * 4, k6 = i * 6;
      P[w * 3] = this.pos[k3]; P[w * 3 + 1] = this.pos[k3 + 1]; P[w * 3 + 2] = this.pos[k3 + 2];
      V[w * 3] = this.vel[k3]; V[w * 3 + 1] = this.vel[k3 + 1]; V[w * 3 + 2] = this.vel[k3 + 2];
      const fadeIn = this.c1[k4 + 3], fadePow = this.misc[k6 + 5];
      const fin = fadeIn > 0 ? Math.min(1, t / fadeIn) : 1;
      const alpha = this.c0[k4 + 3] * fin * (1 - Math.pow(t, fadePow));
      C[w * 4] = this.c0[k4] + (this.c1[k4] - this.c0[k4]) * t;
      C[w * 4 + 1] = this.c0[k4 + 1] + (this.c1[k4 + 1] - this.c0[k4 + 1]) * t;
      C[w * 4 + 2] = this.c0[k4 + 2] + (this.c1[k4 + 2] - this.c0[k4 + 2]) * t;
      C[w * 4 + 3] = alpha;
      const se = 1 - Math.pow(1 - t, this.sz[k4 + 2]);
      S[w * 4] = this.sz[k4] + (this.sz[k4 + 1] - this.sz[k4]) * se;
      S[w * 4 + 1] = this.sz[k4 + 3]; S[w * 4 + 2] = this.misc[k6 + 1]; S[w * 4 + 3] = this.misc[k6 + 3];
      M[w * 4] = this.misc[k6]; M[w * 4 + 1] = t; M[w * 4 + 2] = this.misc[k6 + 4]; M[w * 4 + 3] = 0;
    }
    this.geo.instanceCount = n;
    for (const a of this.attrs) {
      a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = n > 0;
    }
  }
}
