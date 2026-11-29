/**
 * Effects layer: `createFx(scene, renderer, camera)` returns `{ fx, render, resize }`.
 *   fx.update(dt)  advances every effect (call with the simulation dt, so hit-stop freezes sparks too)
 *   render(dt)     advances the post kicks by dt and draws the frame through the post chain
 * All effects are pooled and instanced: 10 draw calls for the whole layer however many are alive (plus the
 * debris shadow). Deterministic: one seeded Rng, no wall clock. See docs/fx-camera.md.
 */
import * as THREE from 'three';
import type { FxLike } from '../core/types';
import { PAL } from '../core/types';
import { Rng } from '../core/rng';
import { Particles, STREAK, GLOW, STAR, PUFF, type Proto } from './particles';
import { Rings, Debris } from './rings';
import { RibbonBuffer, Arcs, Trails, readPoint, type ArcOpts, type PointSrc, type TrailOpts, type TrailHandle } from './ribbons';
import { Jets, Burst, LightPool, type JetOpts, type JetHandle, type Jet } from './jets';
import { Post } from './post';

export type { TrailHandle, TrailOpts, JetHandle, JetOpts, ArcOpts, PointSrc };
export { Post };

export interface SparkOpts { count?: number; color?: number; speed?: number; life?: number; spread?: number; size?: number; gravity?: number; bounce?: boolean; /** end colour of the streaks (default: a hot orange fade) */ color2?: number }
export interface RingOpts { radius?: number; color?: number; life?: number; ground?: boolean; width?: number; normal?: THREE.Vector3; intensity?: number }
export interface DustOpts { radius?: number; count?: number; life?: number; color?: number; height?: number }
export interface SteamOpts { count?: number; life?: number; speed?: number; size?: number; color?: number }
export interface Handle { stop(): void; readonly alive: boolean }

const _c = new THREE.Color();
/** Linear HDR rgb of a hex colour times k into proto start (s = 0) or end (s = 1). */
function setCol(P: Proto, hex: number, k: number, which: 0 | 1): void {
  _c.set(hex);
  if (which === 0) { P.r0 = _c.r * k; P.g0 = _c.g * k; P.b0 = _c.b * k; } else { P.r1 = _c.r * k; P.g1 = _c.g * k; P.b1 = _c.b * k; }
}

interface Emitter { kind: 'mist' | 'embers'; src: PointSrc; offset?: THREE.Vector3; color: number; rate: number; size: number; acc: number; stopped: boolean; dead: boolean; age: number; last: THREE.Vector3; has: boolean }

export class Fx implements FxLike {
  readonly group = new THREE.Group();
  readonly glow: Particles;    // additive streaks, glows, glints
  readonly puffs: Particles;   // cel puffs (dust, steam, mist, spray)
  readonly rings = new Rings();
  readonly debrisSys = new Debris();
  readonly ribbons = new RibbonBuffer();
  readonly arcs = new Arcs();
  readonly trails = new Trails();
  readonly flames = new Jets(false);
  readonly waters = new Jets(true);
  readonly burstFx = new Burst();
  readonly lights: LightPool;
  readonly post: Post;
  rng = new Rng('fx');
  private time = 0;
  private emitters: Emitter[] = [];
  private jetAcc = new Map<Jet, number>();
  private v = new THREE.Vector3(); private w = new THREE.Vector3(); private u1 = new THREE.Vector3(); private u2 = new THREE.Vector3(); private p = new THREE.Vector3();
  private s1 = new THREE.Vector3(); private s2 = new THREE.Vector3();

  constructor(readonly scene: THREE.Scene, readonly renderer: THREE.WebGLRenderer, readonly camera: THREE.PerspectiveCamera) {
    this.glow = new Particles(3000, false);
    this.puffs = new Particles(900, true);
    this.group.name = 'fx';
    this.group.add(this.burstFx.mesh, this.puffs.mesh, this.waters.mesh, this.rings.mesh, this.glow.mesh, this.flames.mesh, this.ribbons.mesh);
    scene.add(this.group, this.debrisSys.mesh); // debris is opaque and lit: it lives in the scene and gets the ink
    this.lights = new LightPool(scene, 3);
    this.post = new Post(renderer, scene, camera);
    this.post.scenePass.overlay = this.group;
  }

  // ------------------------------------------------------------ helpers
  /** A random unit vector inside a cone around dir. spread 0 = straight, 1 = hemisphere, 2 = sphere. */
  private coneDir(dir: THREE.Vector3, spread: number, out: THREE.Vector3): THREE.Vector3 {
    const r = this.rng;
    const d = this.w.copy(dir);
    if (d.lengthSq() < 1e-8) d.set(0, 1, 0); else d.normalize();
    this.u1.set(0, 1, 0); if (Math.abs(d.y) > 0.9) this.u1.set(1, 0, 0);
    this.u2.crossVectors(d, this.u1).normalize(); this.u1.crossVectors(this.u2, d);
    const cosMax = Math.cos(Math.min(Math.PI, spread * Math.PI * 0.5));
    const z = cosMax + (1 - cosMax) * r.next(), phi = r.next() * Math.PI * 2, s = Math.sqrt(Math.max(0, 1 - z * z));
    return out.copy(d).multiplyScalar(z).addScaledVector(this.u1, Math.cos(phi) * s).addScaledVector(this.u2, Math.sin(phi) * s);
  }

  // ------------------------------------------------------------ FxLike
  /** Hot gold streaks thrown along dir (spread 0..2), with gravity, a few bounce; a hot core flash at the origin. */
  sparks(at: THREE.Vector3, dir: THREE.Vector3, o: SparkOpts = {}): void {
    const r = this.rng, P = this.glow.proto;
    const n = o.count ?? 44, sp = o.speed ?? 34, life = o.life ?? 0.8, size = o.size ?? 0.4;
    const hot = o.color ?? PAL.goldHot;
    P.kind = STREAK; P.drag = 1.6; P.grav = o.gravity ?? 26; P.bounce = o.bounce === false ? 0 : 0.35; P.lift = 0;
    P.fadeIn = 0; P.fadePow = 2.2; P.alpha = 1; P.bias = 0.6; P.spin = 0; P.rot = 0; P.sizePow = 1;
    for (let i = 0; i < n; i++) {
      this.coneDir(dir, o.spread ?? 0.7, this.v);
      const s = sp * (0.35 + 0.65 * Math.pow(r.next(), 0.6));
      const k = r.range(1.5, 2.8);
      setCol(P, hot, k, 0);
      if (o.color2 !== undefined) setCol(P, o.color2, 1.2, 1); else { P.r1 = 1.5; P.g1 = 0.42; P.b1 = 0.06; }
      P.life = life * r.range(0.45, 1.15); P.size0 = size * r.range(0.6, 1.3); P.size1 = P.size0 * 0.4; P.stretch = r.range(0.05, 0.09);
      P.seed = r.next();
      this.glow.emit(at.x, at.y, at.z, this.v.x * s, this.v.y * s, this.v.z * s);
    }
    // a few slow fat embers and the core pop
    P.kind = GLOW; P.grav = 6; P.drag = 2.5; P.bounce = 0; P.fadePow = 1.5; P.stretch = 0;
    for (let i = 0; i < Math.ceil(n / 8); i++) {
      this.coneDir(dir, (o.spread ?? 0.7) * 1.2, this.v);
      const s = sp * r.range(0.1, 0.35);
      setCol(P, hot, r.range(2, 3.5), 0); if (o.color2 !== undefined) setCol(P, o.color2, 1, 1); else { P.r1 = 1.6; P.g1 = 0.3; P.b1 = 0.05; }
      P.life = life * r.range(0.8, 1.6); P.size0 = size * 4; P.size1 = size * 1.2; P.seed = r.next();
      this.glow.emit(at.x, at.y, at.z, this.v.x * s, this.v.y * s, this.v.z * s);
    }
    P.kind = GLOW; P.grav = 0; P.drag = 0; P.life = 0.12; P.size0 = size * 9; P.size1 = size * 13; P.fadePow = 1; P.fadeIn = 0;
    setCol(P, hot, 2.2, 0); setCol(P, hot, 0.8, 1); P.bias = 1.5;
    this.glow.emit(at.x, at.y, at.z, 0, 0, 0);
  }

  /** Expanding shock ring with a bright leading edge. ground lays it on the road; otherwise it faces `normal` or the camera. */
  ring(at: THREE.Vector3, o: RingOpts = {}): void {
    this.rings.add(at, {
      radius: o.radius ?? 12, color: o.color ?? PAL.goldHot, life: o.life ?? 0.7, width: o.width ?? (o.radius ?? 12) * 0.22,
      ground: o.ground ?? false, normal: o.normal, intensity: o.intensity ?? 3, seed: this.rng.next(),
    });
  }

  /** Soft cel billows rolling out along the ground, plus a few rising lumps. */
  dust(at: THREE.Vector3, o: DustOpts = {}): void {
    const r = this.rng, P = this.puffs.proto;
    const R = o.radius ?? 6, n = o.count ?? 18, life = o.life ?? 1.6;
    P.kind = PUFF; P.drag = 2.6; P.grav = 0; P.bounce = -1; P.lift = 1.2; P.fadeIn = 0.04; P.fadePow = 3; P.alpha = 1; P.bias = 0;
    P.sizePow = 2.2; P.stretch = 0;
    const col = o.color ?? 0xd8b08c;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r.range(-0.2, 0.2);
      const ca = Math.cos(a), sa = Math.sin(a);
      const s = R * r.range(1.6, 2.6);
      setCol(P, col, r.range(0.85, 1.05), 0); setCol(P, col, 0.8, 1);
      P.life = life * r.range(0.7, 1.2); P.size0 = R * r.range(0.3, 0.45); P.size1 = R * r.range(0.7, 1.0);
      P.rot = r.range(0, 6.28); P.spin = r.range(-0.6, 0.6); P.seed = r.next();
      const rr = R * 0.25;
      this.puffs.emit(at.x + ca * rr, Math.max(at.y, 0) + P.size0 * 0.35, at.z + sa * rr, ca * s, r.range(0.5, 2.0) * (o.height ?? 1), sa * s);
    }
    // a couple of tall lumps in the middle
    for (let i = 0; i < Math.ceil(n / 6); i++) {
      setCol(P, col, 0.95, 0); setCol(P, col, 0.8, 1);
      P.life = life * 1.1; P.size0 = R * 0.5; P.size1 = R * 0.95; P.rot = r.range(0, 6.28); P.seed = r.next(); P.lift = 2;
      this.puffs.emit(at.x + r.range(-1, 1) * R * 0.3, Math.max(at.y, 0) + R * 0.2, at.z + r.range(-1, 1) * R * 0.3, r.range(-1, 1) * R * 0.4, R * r.range(0.4, 0.9) * (o.height ?? 1), r.range(-1, 1) * R * 0.4);
    }
  }

  /** Jagged electric arc between two points (copied now). Use arcLink for arcs that follow moving things. */
  arc(a: THREE.Vector3, b: THREE.Vector3, o: { color?: number; life?: number; jitter?: number; width?: number } & ArcOpts = {}): void {
    this.arcs.add(a.clone(), b.clone(), o, false);
  }

  /** Fast white jets that billow and fade (vents). */
  steam(at: THREE.Vector3, dir: THREE.Vector3, o: SteamOpts = {}): void {
    const r = this.rng, P = this.puffs.proto;
    const n = o.count ?? 12, sp = o.speed ?? 20, life = o.life ?? 0.9, size = o.size ?? 0.8;
    P.kind = PUFF; P.drag = 3.4; P.grav = 0; P.bounce = -1; P.lift = 3; P.fadeIn = 0.02; P.fadePow = 2.2; P.alpha = 1; P.bias = 0.4; P.sizePow = 2.6; P.stretch = 0;
    const col = o.color ?? 0xf6f2ff;
    for (let i = 0; i < n; i++) {
      this.coneDir(dir, 0.16, this.v);
      const s = sp * r.range(0.5, 1.15);
      setCol(P, col, r.range(0.95, 1.1), 0); setCol(P, col, 0.9, 1);
      P.life = life * r.range(0.6, 1.2); P.size0 = size * r.range(0.4, 0.7); P.size1 = size * r.range(2.6, 4.2);
      P.rot = r.range(0, 6.28); P.spin = r.range(-1.5, 1.5); P.seed = r.next();
      const d = r.next() * 0.2;
      this.puffs.emit(at.x + this.v.x * d, at.y + this.v.y * d, at.z + this.v.z * d, this.v.x * s, this.v.y * s, this.v.z * s);
    }
    // a hiss of fine bright droplets
    const G = this.glow.proto;
    G.kind = STREAK; G.drag = 2.5; G.grav = 6; G.bounce = 0; G.lift = 0; G.fadeIn = 0; G.fadePow = 2; G.alpha = 1; G.bias = 0.5;
    for (let i = 0; i < Math.ceil(n / 2); i++) {
      this.coneDir(dir, 0.22, this.v);
      const s = sp * r.range(0.8, 1.4);
      G.r0 = G.g0 = G.b0 = 1.4; G.r1 = G.g1 = G.b1 = 0.6; G.life = life * 0.4; G.size0 = size * 0.08; G.size1 = size * 0.04; G.stretch = 0.03; G.seed = r.next();
      this.glow.emit(at.x, at.y, at.z, this.v.x * s, this.v.y * s, this.v.z * s);
    }
  }

  /** Whole-screen flash, k 0..1. */
  flash(k: number, color = 0xffffff): void { this.post.flash(k, color); }

  // ------------------------------------------------------------ more effects
  /** Tumbling chunks thrown up and out from a point on the ground. */
  debris(at: THREE.Vector3, o: { count?: number; speed?: number; size?: number; life?: number; color?: number } = {}): void {
    const r = this.rng, n = o.count ?? 12, sp = o.speed ?? 14, sz = o.size ?? 0.7;
    const cols = [o.color ?? 0x4a4152, 0x6d5f6e, 0x2f2a38];
    for (let i = 0; i < n; i++) {
      this.coneDir(this.p.set(0, 1, 0), 0.75, this.v);
      const s = sp * r.range(0.4, 1.1);
      this.debrisSys.emit(at.x + r.range(-1, 1), Math.max(0.3, at.y), at.z + r.range(-1, 1), this.v.x * s, this.v.y * s * 1.2 + 4, this.v.z * s,
        sz * r.range(0.4, 1.3), (o.life ?? 1.8) * r.range(0.7, 1.2), r.range(4, 12) * r.sign(), cols[i % 3], r.range(0, 6), r.range(0, 6));
    }
  }

  /** An arc that follows two moving things (vectors read live, objects, or functions). Lives until stop() or opts.life. */
  arcLink(a: PointSrc, b: PointSrc, o: ArcOpts = {}): Handle {
    const arc = this.arcs.add(a, b, o, o.life === undefined);
    return { stop: () => { arc.live = false; }, get alive() { return arc.live; } };
  }

  /** Ribbon that follows an object (opts.offset in its local frame) in the machine's colour. stop() lets the tail run out. */
  trail(object: THREE.Object3D | (() => THREE.Vector3), o: TrailOpts = {}): TrailHandle { return this.trails.add(object, o); }

  /** Radial burst lines behind a hero pose (one at a time). Put `at` behind the subject. */
  burst(at: THREE.Vector3, o: { radius?: number; color?: number; color2?: number; life?: number; rays?: number; intensity?: number } = {}): void {
    this.burstFx.fire(at, { ...o, seed: this.rng.range(0, 100) });
  }

  /** Lens glint: a star with a long horizontal streak and halo, drawn in front of the surface. */
  glint(at: THREE.Vector3, o: { color?: number; size?: number; life?: number; intensity?: number } = {}): void {
    const P = this.glow.proto, size = o.size ?? 3, life = o.life ?? 0.45;
    P.kind = STAR; P.drag = 0; P.grav = 0; P.bounce = 0; P.lift = 0; P.fadeIn = 0.08; P.fadePow = 1.6; P.alpha = 1; P.bias = 2.5;
    P.size0 = size * 0.5; P.size1 = size * 1.15; P.sizePow = 0.5; P.stretch = 7; P.rot = 0; P.spin = 0; P.life = life; P.seed = this.rng.next();
    setCol(P, o.color ?? 0xfff0c8, o.intensity ?? 3, 0); setCol(P, o.color ?? 0xfff0c8, (o.intensity ?? 3) * 0.4, 1);
    this.glow.emit(at.x, at.y, at.z, 0, 0, 0);
  }

  /** Thruster flame attached to an object; offset/dir in its local frame (dir defaults to -Y). */
  thruster(object: THREE.Object3D | (() => THREE.Vector3), o: JetOpts = {}): JetHandle {
    const j = this.flames.add(object, o, this.rng.next());
    this.jetAcc.set(j, 0);
    return j;
  }

  /** A short point-light flash so docks light the armour around them. */
  light(at: THREE.Vector3, o: { color?: number; intensity?: number; range?: number; life?: number } = {}): void {
    this.lights.flash(at, o.color ?? PAL.goldHot, o.intensity ?? 90, o.range ?? 28, o.life ?? 0.35);
  }

  /** A water column from a nozzle on the object, foaming where it hits the ground (Torrent's lift-off). */
  waterJet(object: THREE.Object3D | (() => THREE.Vector3), o: JetOpts = {}): JetHandle {
    const j = this.waters.add(object, o, this.rng.next());
    this.jetAcc.set(j, 0);
    return j;
  }

  /** A rolling wave of mist travelling along dir (Fathom). width across, length = distance travelled. */
  mistWave(at: THREE.Vector3, dir: THREE.Vector3, o: { width?: number; speed?: number; count?: number; life?: number; color?: number; size?: number } = {}): void {
    const r = this.rng, P = this.puffs.proto;
    const W = o.width ?? 14, sp = o.speed ?? 14, n = o.count ?? 36, life = o.life ?? 1.6, size = o.size ?? 3.2;
    const d = this.p.copy(dir); d.y = 0; if (d.lengthSq() < 1e-6) d.set(0, 0, 1); d.normalize();
    const side = this.u1.set(-d.z, 0, d.x);
    const col = o.color ?? 0xd9c6ff;
    P.kind = PUFF; P.drag = 1.3; P.grav = 0; P.bounce = -1; P.lift = 1.5; P.fadeIn = 0.06; P.fadePow = 2.5; P.alpha = 0.92; P.bias = 0; P.sizePow = 2; P.stretch = 0;
    for (let i = 0; i < n; i++) {
      const f = (i / (n - 1)) - 0.5, crest = 1 - Math.abs(f) * 1.2;
      const back = r.range(0, 1);
      const s = sp * (0.7 + 0.5 * crest) * r.range(0.8, 1.1) * (1 - back * 0.4);
      setCol(P, col, r.range(0.9, 1.1), 0); setCol(P, col, 0.85, 1);
      P.life = life * r.range(0.7, 1.2); P.size0 = size * r.range(0.5, 0.8) * (0.6 + 0.4 * crest); P.size1 = size * r.range(1.2, 1.8);
      P.rot = r.range(0, 6.28); P.spin = r.range(-0.8, 0.8); P.seed = r.next();
      const x = at.x + side.x * f * W - d.x * back * 3, z = at.z + side.z * f * W - d.z * back * 3;
      this.puffs.emit(x, Math.max(0, at.y) + P.size0 * 0.3 + back * 1.5, z, d.x * s, r.range(1, 4) * (0.5 + crest), d.z * s);
    }
    // glitter riding the crest
    const G = this.glow.proto;
    G.kind = GLOW; G.drag = 1.5; G.grav = -1; G.bounce = 0; G.lift = 0; G.fadeIn = 0.1; G.fadePow = 1.5; G.alpha = 1; G.bias = 1; G.stretch = 0; G.sizePow = 1;
    for (let i = 0; i < n / 2; i++) {
      const f = r.range(-0.5, 0.5), s = sp * r.range(0.9, 1.3);
      setCol(G, 0xd9a6ff, r.range(1.5, 3), 0); setCol(G, 0x9fd8ff, 0.8, 1);
      G.life = life * r.range(0.4, 0.8); G.size0 = r.range(0.3, 0.7); G.size1 = 0.1; G.seed = r.next();
      this.glow.emit(at.x + side.x * f * W, Math.max(0, at.y) + r.range(0.5, 3), at.z + side.z * f * W, d.x * s, r.range(1, 3), d.z * s);
    }
  }

  /** Continuous emitter attached to an object: 'mist' (rolling violet mist under it) or 'embers' (rising sparks). */
  emitter(kind: 'mist' | 'embers', src: PointSrc, o: { offset?: THREE.Vector3; color?: number; rate?: number; size?: number } = {}): Handle {
    const e: Emitter = { kind, src, offset: o.offset?.clone(), color: o.color ?? (kind === 'mist' ? 0xd9c6ff : PAL.goldHot), rate: o.rate ?? (kind === 'mist' ? 30 : 40), size: o.size ?? (kind === 'mist' ? 2.6 : 0.2), acc: 0, stopped: false, dead: false, age: 0, last: new THREE.Vector3(), has: false };
    this.emitters.push(e);
    return { stop: () => { e.stopped = true; }, get alive() { return !e.dead; } };
  }

  // ------------------------------------------------------------ composites for the sequence
  /**
   * A dock lock: spark spray around `normal`, star glint, a free ring, short arcs, a light flash on the armour and a
   * chromatic kick. color = the machine's glow colour. power 0..1 (a Perfect Snap is 1).
   */
  dock(at: THREE.Vector3, o: { color?: number; normal?: THREE.Vector3; power?: number; size?: number; /** spark colours (default gold fading to orange) */ spark?: number; spark2?: number } = {}): void {
    const k = o.power ?? 0.7, col = o.color ?? PAL.goldHot, s = o.size ?? 1;
    const nn = this.s1.set(0, 1, 0);
    if (o.normal) nn.copy(o.normal);
    this.sparks(at, nn, { count: Math.round(40 + 50 * k), speed: 24 + 12 * k, spread: 1.6, size: 0.17 * s, life: 0.8, color: o.spark, color2: o.spark2 });
    this.glint(at, { size: 3.2 * s * (0.7 + 0.5 * k), intensity: 2.5 + 1.5 * k });
    this.rings.add(at, { radius: 7 * s * (0.8 + 0.4 * k), color: col, life: 0.45, width: 1.6 * s, normal: o.normal, ground: false, intensity: 3 + 2 * k, seed: this.rng.next(), pow: 4 });
    this.rings.add(at, { radius: 4 * s, color: 0xffffff, life: 0.28, width: 0.6 * s, normal: o.normal, ground: false, intensity: 2.5, seed: this.rng.next(), pow: 5 });
    const r = this.rng;
    for (let i = 0; i < 2 + Math.round(2 * k); i++) {
      this.coneDir(this.p.set(0, 1, 0), 2, this.v);
      const a = at.clone().addScaledVector(this.v, r.range(0.6, 1.4) * s);
      this.coneDir(this.p.set(0, 1, 0), 2, this.v);
      const b = at.clone().addScaledVector(this.v, r.range(2.5, 4.5) * s);
      this.arcs.add(a, b, { color: col, life: r.range(0.18, 0.32), jitter: 0.22, width: 0.26 * s, branches: 1, intensity: 4 }, false);
    }
    this.light(this.s2.copy(at).addScaledVector(nn, 4 * s), { color: col, intensity: 50 + 70 * k, range: 22 * s, life: 0.4 });
    this.post.chroma(0.4 + 0.4 * k);
    this.post.flash(0.05 + 0.08 * k, col);
  }

  /** Something huge hits the ground: two ground rings, dust ring, debris, low sparks, a light, a radial kick. */
  impact(at: THREE.Vector3, o: { power?: number; radius?: number; color?: number } = {}): void {
    const k = o.power ?? 1, R = o.radius ?? 9;
    const g = this.p.set(at.x, 0, at.z).clone();
    this.ring(g, { ground: true, radius: R * 2.4, life: 0.75, width: R * 0.28, color: o.color ?? PAL.goldHot, intensity: 1.6 + k });
    this.rings.add(g, { radius: R * 1.5, color: 0xffe6c0, life: 0.4, width: R * 0.08, ground: true, intensity: 1.5, seed: this.rng.next(), pow: 5 });
    this.dust(g, { radius: R * 0.7, count: Math.round(14 + 12 * k), life: 1.8 });
    this.debris(g, { count: Math.round(8 + 10 * k), speed: 10 + 8 * k });
    this.sparks(this.s2.set(g.x, 0.3, g.z), this.s1.set(0, 1, 0), { count: Math.round(30 * k), spread: 1.7, speed: 22, gravity: 30 });
    this.light(this.v.set(g.x, 6, g.z), { color: 0xffc070, intensity: 140 * k, range: R * 4, life: 0.3 });
    this.post.radial(0.35 * k, g);
  }

  // ------------------------------------------------------------ frame
  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    this.updateJets(dt);
    this.updateEmitters(dt);
    this.glow.update(dt); this.puffs.update(dt); this.rings.update(dt); this.debrisSys.update(dt);
    this.arcs.update(dt); this.trails.update(dt); this.flames.update(dt); this.waters.update(dt); this.burstFx.update(dt); this.lights.update(dt);
    this.flames.uTime.value = this.waters.uTime.value = this.time;
  }

  private updateJets(dt: number): void {
    const r = this.rng;
    for (const j of this.flames.list) {
      let acc = (this.jetAcc.get(j) ?? 0) + dt * 40 * j.throttle;
      const G = this.glow.proto;
      G.kind = GLOW; G.drag = 2; G.grav = -2; G.bounce = 0; G.lift = 0; G.fadeIn = 0; G.fadePow = 1.4; G.alpha = 1; G.bias = 0.3; G.stretch = 0; G.sizePow = 1;
      while (acc >= 1) {
        acc -= 1;
        this.coneDir(j.wDir, 0.12, this.v);
        const s = r.range(8, 16), d = j.length * r.range(0.3, 0.8);
        setCol(G, j.col.getHex(), r.range(1.5, 3), 0); G.r1 = 0.8; G.g1 = 0.2; G.b1 = 0.05;
        G.life = r.range(0.15, 0.35); G.size0 = j.radius * r.range(0.6, 1.1); G.size1 = j.radius * 0.2; G.seed = r.next();
        this.glow.emit(j.wPos.x + this.v.x * d, j.wPos.y + this.v.y * d, j.wPos.z + this.v.z * d, this.v.x * s, this.v.y * s, this.v.z * s);
      }
      this.jetAcc.set(j, acc);
    }
    for (const j of this.waters.list) {
      let acc = (this.jetAcc.get(j) ?? 0) + dt * 60 * j.throttle;
      while (acc >= 1) {
        acc -= 1;
        if (j.hitGround) {
          // foam: puffs rolling out from the contact point, droplets flung up and out, a ring every so often
          const gx = j.wPos.x + j.wDir.x * j.wLen, gz = j.wPos.z + j.wDir.z * j.wLen;
          const R = j.radius * (1 + j.widen);
          const P = this.puffs.proto;
          P.kind = PUFF; P.drag = 2.2; P.grav = 0; P.bounce = -1; P.lift = 1.5; P.fadeIn = 0.03; P.fadePow = 2.5; P.alpha = 1; P.bias = 0; P.sizePow = 2; P.stretch = 0;
          const a = r.range(0, 6.283), s = r.range(6, 14);
          setCol(P, r.chance(0.5) ? 0xffffff : 0xcfe9ff, 1, 0); setCol(P, 0xbcd8f0, 1, 1);
          P.life = r.range(0.6, 1.1); P.size0 = R * r.range(0.6, 1.0); P.size1 = R * r.range(1.8, 2.8); P.rot = r.range(0, 6.28); P.spin = r.range(-1, 1); P.seed = r.next();
          this.puffs.emit(gx + Math.cos(a) * R * 0.5, 0.4, gz + Math.sin(a) * R * 0.5, Math.cos(a) * s, r.range(2, 6), Math.sin(a) * s);
          const G = this.glow.proto;
          G.kind = STREAK; G.drag = 0.8; G.grav = 24; G.bounce = 0; G.lift = 0; G.fadeIn = 0; G.fadePow = 2; G.alpha = 1; G.bias = 0.4; G.sizePow = 1;
          for (let q = 0; q < 2; q++) {
            this.coneDir(this.p.set(0, 1, 0), 0.8, this.v);
            const ss = r.range(8, 18);
            G.r0 = 0.9; G.g0 = 1.2; G.b0 = 1.6; G.r1 = 0.5; G.g1 = 0.7; G.b1 = 1.0; G.life = r.range(0.4, 0.8); G.size0 = 0.14; G.size1 = 0.08; G.stretch = 0.035; G.seed = r.next();
            this.glow.emit(gx, 0.3, gz, this.v.x * ss, this.v.y * ss, this.v.z * ss);
          }
        } else {
          // free-flying spray off the nozzle
          const P = this.puffs.proto;
          P.kind = PUFF; P.drag = 2; P.grav = 4; P.bounce = -1; P.lift = 0; P.fadeIn = 0.03; P.fadePow = 2; P.alpha = 1; P.bias = 0; P.sizePow = 2; P.stretch = 0;
          this.coneDir(j.wDir, 0.15, this.v);
          const d = j.length * r.range(0.6, 1.0), s = r.range(4, 10);
          setCol(P, 0xeaf6ff, 1, 0); setCol(P, 0xbcd8f0, 1, 1);
          P.life = r.range(0.4, 0.8); P.size0 = j.radius * 1.2; P.size1 = j.radius * 3; P.rot = r.range(0, 6.28); P.spin = 0; P.seed = r.next();
          this.puffs.emit(j.wPos.x + this.v.x * d, j.wPos.y + this.v.y * d, j.wPos.z + this.v.z * d, this.v.x * s, this.v.y * s, this.v.z * s);
        }
      }
      this.jetAcc.set(j, acc);
      if (j.hitGround) {
        const ringEvery = 0.22, before = j.age - dt;
        if (Math.floor(j.age / ringEvery) !== Math.floor(before / ringEvery)) {
          const gx = j.wPos.x + j.wDir.x * j.wLen, gz = j.wPos.z + j.wDir.z * j.wLen;
          this.rings.add(this.v.set(gx, 0, gz), { radius: j.radius * 9, color: 0xcfeaff, life: 0.6, width: j.radius * 2.5, ground: true, intensity: 1.2 * j.throttle, seed: r.next(), pow: 2.5 });
        }
      }
    }
    for (const j of this.jetAcc.keys()) if (j.dead) this.jetAcc.delete(j);
  }

  private updateEmitters(dt: number): void {
    const r = this.rng;
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      e.age += dt;
      if (e.stopped) { e.dead = true; this.emitters.splice(i, 1); continue; }
      readPoint(e.src, this.p, e.offset);
      const vx = e.has ? (this.p.x - e.last.x) / dt : 0, vz = e.has ? (this.p.z - e.last.z) / dt : 0;
      e.last.copy(this.p); e.has = true;
      e.acc += dt * e.rate;
      while (e.acc >= 1) {
        e.acc -= 1;
        if (e.kind === 'mist') {
          const P = this.puffs.proto;
          P.kind = PUFF; P.drag = 1.8; P.grav = 0; P.bounce = -1; P.lift = 1; P.fadeIn = 0.08; P.fadePow = 2.2; P.alpha = 0.9; P.bias = 0; P.sizePow = 2; P.stretch = 0;
          setCol(P, e.color, r.range(0.9, 1.1), 0); setCol(P, e.color, 0.85, 1);
          P.life = r.range(0.8, 1.4); P.size0 = e.size * r.range(0.5, 0.8); P.size1 = e.size * r.range(1.4, 2.0); P.rot = r.range(0, 6.28); P.spin = r.range(-0.7, 0.7); P.seed = r.next();
          const a = r.range(0, 6.283), s = r.range(2, 6);
          this.puffs.emit(this.p.x + r.range(-1, 1) * e.size, Math.max(0, this.p.y) + r.range(0, 0.6) * e.size, this.p.z + r.range(-1, 1) * e.size,
            Math.cos(a) * s + vx * 0.25, r.range(0.5, 2), Math.sin(a) * s + vz * 0.25);
        } else {
          const G = this.glow.proto;
          G.kind = STREAK; G.drag = 1.2; G.grav = -4; G.bounce = 0; G.lift = 0; G.fadeIn = 0.1; G.fadePow = 1.5; G.alpha = 1; G.bias = 0.3; G.sizePow = 1; G.stretch = 0.06;
          setCol(G, e.color, r.range(2, 4), 0); G.r1 = 1.5; G.g1 = 0.4; G.b1 = 0.1;
          G.life = r.range(0.4, 0.9); G.size0 = e.size; G.size1 = e.size * 0.3; G.seed = r.next();
          this.glow.emit(this.p.x + r.range(-1, 1), this.p.y + r.range(-1, 1), this.p.z + r.range(-1, 1), r.range(-3, 3), r.range(2, 8), r.range(-3, 3));
        }
      }
    }
  }

  /** Remove every live effect and reseed (tests, scrubbing, a fresh sequence). */
  reset(seed: string | number = 'fx'): void {
    this.rng = new Rng(seed);
    this.time = 0;
    this.glow.clear(); this.puffs.clear(); this.rings.clear(); this.debrisSys.clear(); this.arcs.clear(); this.trails.clear();
    this.flames.clear(); this.waters.clear(); this.burstFx.clear(); this.lights.clear();
    this.emitters.length = 0; this.jetAcc.clear();
    this.post.reset();
  }

  /** Upload everything to the GPU for this camera. render() calls it; call it yourself only if you render another way. */
  prepare(): void {
    const cam = this.camera;
    cam.updateMatrixWorld();
    this.glow.write(cam); this.puffs.write(cam); this.rings.write(cam); this.debrisSys.write();
    this.ribbons.begin(cam); this.arcs.write(this.ribbons); this.trails.write(this.ribbons); this.ribbons.end();
    this.flames.write(); this.waters.write();
  }

  stats(): Record<string, number> {
    return {
      glow: this.glow.count, puffs: this.puffs.count, rings: this.rings.live, debris: this.debrisSys.count, arcs: this.arcs.list.length,
      trails: this.trails.list.length, flames: this.flames.list.length, waters: this.waters.list.length, emitters: this.emitters.length,
    };
  }
}

export interface FxBundle {
  fx: Fx;
  /** Advance the post kicks by dt and draw the frame (scene + effects + post) to the screen. */
  render(dt: number): void;
  resize(w: number, h: number): void;
}

export function createFx(scene: THREE.Scene, renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): FxBundle {
  const fx = new Fx(scene, renderer, camera);
  return {
    fx,
    render(dt: number) { fx.prepare(); fx.post.render(dt); },
    resize(w: number, h: number) { fx.post.resize(w, h); },
  };
}
