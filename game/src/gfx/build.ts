/**
 * PartBuilder: accumulate coloured primitives in a part's local space, then bake ONE merged, vertex-coloured mesh.
 * A machine file should read like a parts list:
 *
 *   const b = new PartBuilder(PAL.paint.tremor);           // default colour for primitives without `c`
 *   b.box([3, 2, 4], { at: [0, 1, 0], bevel: 0.2, taper: [0.8, 0.9] });
 *   b.mirrorX(() => b.socket(0.7, { at: [1.6, 1, 0], rot: [0, 90, 0] }));
 *   b.star(0.6, 0.2, { at: [0, 2, 2.05] });
 *   const mesh = b.bake(rig.mat);                          // or rig.mesh('thighR', b, parent)
 *
 * Conventions: sizes in metres, `at` is the primitive's centre, `rot` is Euler DEGREES (XYZ), `c` a hex colour.
 * Every primitive also writes the `fx` attribute (x = glow, y = seam) read by RigMaterial: bevels and panel insets
 * are seams (dark lines that light up in the power sweep); `glow: 1` marks eyes, lamps and socket rims.
 * Faces of flat primitives (socket, vent, star) point +Z before `rot`.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAL } from '../core/types';

export type V3 = readonly [number, number, number];
export type V2 = readonly [number, number];
export type Axis = 'x' | 'y' | 'z';

export interface O {
  /** centre of the primitive in the current frame */
  at?: V3;
  /** Euler degrees, XYZ */
  rot?: V3;
  /** non-uniform scale applied before rot (for squashing a sphere, flipping a wedge...) */
  scale?: V3;
  /** colour (hex). Defaults to the builder's paint. */
  c?: number;
  /** emissive weight 0..1 (eyes, lamps, socket rims) */
  glow?: number;
  /** force a seam value on every vertex (0..1); by default only bevels and insets are seams */
  seam?: number;
}

const D2R = Math.PI / 180;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function trs(o: O | undefined, out: THREE.Matrix4): THREE.Matrix4 {
  const a = o?.at ?? [0, 0, 0], r = o?.rot ?? [0, 0, 0], s = o?.scale ?? [1, 1, 1];
  _e.set(r[0] * D2R, r[1] * D2R, r[2] * D2R, 'XYZ');
  return out.compose(_p.set(a[0], a[1], a[2]), _q.setFromEuler(_e), _s.set(s[0], s[1], s[2]));
}
const AXIS_ROT: Record<Axis, V3> = { y: [0, 0, 0], x: [0, 0, -90], z: [90, 0, 0] };

/** Raw triangle soup with flat normals and a per-face seam flag: used by box/prism. */
class Soup {
  pos: number[] = []; nor: number[] = []; seam: number[] = [];
  poly(pts: THREE.Vector3[], seam: number, outward?: THREE.Vector3): void {
    // Newell normal
    const n = new THREE.Vector3();
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y);
    }
    if (n.lengthSq() < 1e-12) return;
    n.normalize();
    let p = pts;
    if (outward) {
      const cx = new THREE.Vector3(); for (const q of pts) cx.add(q); cx.multiplyScalar(1 / pts.length).sub(outward);
      if (cx.dot(n) < 0) { p = pts.slice().reverse(); n.negate(); }
    }
    for (let i = 1; i + 1 < p.length; i++) this.tri(p[0], p[i], p[i + 1], n, seam);
  }
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3, seam: number): void {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let k = 0; k < 3; k++) { this.nor.push(n.x, n.y, n.z); this.seam.push(seam); }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    const fx = new Float32Array(this.seam.length * 2);
    for (let i = 0; i < this.seam.length; i++) fx[i * 2 + 1] = this.seam[i];
    g.setAttribute('fx', new THREE.BufferAttribute(fx, 2));
    return g;
  }
}

/** Chamfered box; top face (y+) optionally scaled by taper [sx, sz] and shifted by shiftZ. Chamfers are seams. */
export function chamferBoxGeometry(w: number, h: number, d: number, bevel: number, taper: V2 = [1, 1], shiftZ = 0): THREE.BufferGeometry {
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const b = Math.max(0, Math.min(bevel, hx * 0.45, hy * 0.45, hz * 0.45));
  const P = (sx: number, sy: number, sz: number, ax: number): THREE.Vector3 => {
    let x = sx * (ax === 0 ? hx : hx - b), y = sy * (ax === 1 ? hy : hy - b), z = sz * (ax === 2 ? hz : hz - b);
    if (sy > 0) { x *= taper[0]; z = z * taper[1] + shiftZ; }
    return new THREE.Vector3(x, y, z);
  };
  const s = new Soup();
  const centre = new THREE.Vector3(0, 0, shiftZ * 0.5);
  const S = [-1, 1];
  // 6 faces
  for (const sg of S) {
    s.poly([P(sg, -1, -1, 0), P(sg, 1, -1, 0), P(sg, 1, 1, 0), P(sg, -1, 1, 0)], 0, centre);
    s.poly([P(-1, sg, -1, 1), P(1, sg, -1, 1), P(1, sg, 1, 1), P(-1, sg, 1, 1)], 0, centre);
    s.poly([P(-1, -1, sg, 2), P(1, -1, sg, 2), P(1, 1, sg, 2), P(-1, 1, sg, 2)], 0, centre);
  }
  if (b > 1e-4) {
    // 12 edge chamfers
    for (const a of S) for (const c of S) {
      s.poly([P(a, c, -1, 0), P(a, c, 1, 0), P(a, c, 1, 1), P(a, c, -1, 1)], 1, centre); // x-y edges along z
      s.poly([P(a, -1, c, 0), P(a, 1, c, 0), P(a, 1, c, 2), P(a, -1, c, 2)], 1, centre); // x-z edges along y
      s.poly([P(-1, a, c, 1), P(1, a, c, 1), P(1, a, c, 2), P(-1, a, c, 2)], 1, centre); // y-z edges along x
    }
    // 8 corners
    for (const x of S) for (const y of S) for (const z of S) s.poly([P(x, y, z, 0), P(x, y, z, 1), P(x, y, z, 2)], 1, centre);
  }
  return s.geometry();
}

/** Chamfered extrusion of a polygon (a, b) along e. Built in (a, b, e) = (x, y, z); caller maps the axis. */
export function prismGeometry(pts: readonly V2[], depth: number, bevel: number): THREE.BufferGeometry {
  let poly = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  if (THREE.ShapeUtils.isClockWise(poly)) poly = poly.reverse();
  const n = poly.length, hd = depth / 2;
  const b = Math.max(0, Math.min(bevel, hd * 0.45));
  // inward miter offset
  const inset = poly.map((p, i) => {
    const a = poly[(i + n - 1) % n], c = poly[(i + 1) % n];
    const e1 = new THREE.Vector2().subVectors(p, a).normalize(), e2 = new THREE.Vector2().subVectors(c, p).normalize();
    const n1 = new THREE.Vector2(-e1.y, e1.x), n2 = new THREE.Vector2(-e2.y, e2.x); // left normals = inward for CCW
    const den = 1 + n1.dot(n2); // miter: offset = b * (n1 + n2) / (1 + n1.n2)
    return p.clone().add(n1.add(n2).multiplyScalar(b / Math.max(0.2, den)));
  });
  const V = (p: THREE.Vector2, z: number) => new THREE.Vector3(p.x, p.y, z);
  const s = new Soup();
  const front = b > 1e-4 ? inset : poly;
  const up = new THREE.Vector3(0, 0, 1), dn = new THREE.Vector3(0, 0, -1);
  for (const t of THREE.ShapeUtils.triangulateShape(front, [])) {
    let [i0, i1, i2] = t;
    const A = front[i0], B = front[i1], C = front[i2];
    if ((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) < 0) [i1, i2] = [i2, i1];
    s.tri(V(front[i0], hd), V(front[i1], hd), V(front[i2], hd), up, 0);
    s.tri(V(front[i0], -hd), V(front[i2], -hd), V(front[i1], -hd), dn, 0);
  }
  const zs = hd - b;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    s.poly([V(poly[i], -zs), V(poly[j], -zs), V(poly[j], zs), V(poly[i], zs)], 0);
    if (b > 1e-4) {
      s.poly([V(poly[i], zs), V(poly[j], zs), V(inset[j], hd), V(inset[i], hd)], 1);
      s.poly([V(inset[i], -hd), V(inset[j], -hd), V(poly[j], -zs), V(poly[i], -zs)], 1);
    }
  }
  return s.geometry();
}

/** Tube along points with radius going r0 -> r1 (r1 = 0 closes to a point: horns, tusks, spikes). */
export function taperTubeGeometry(points: readonly V3[], r0: number, r1: number, radial = 10, steps = 18): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const frames = curve.computeFrenetFrames(steps, false);
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, c = curve.getPointAt(t), r = r0 + (r1 - r0) * t;
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
      const nx = cs * N.x + sn * B.x, ny = cs * N.y + sn * B.y, nz = cs * N.z + sn * B.z;
      pos.push(c.x + r * nx, c.y + r * ny, c.z + r * nz); nor.push(nx, ny, nz);
    }
  }
  for (let i = 0; i < steps; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b2 = a + radial + 1;
    idx.push(a, b2, a + 1, b2, b2 + 1, a + 1);
  }
  // base cap
  const c0 = curve.getPointAt(0), t0 = curve.getTangentAt(0).negate(); const base = pos.length / 3;
  pos.push(c0.x, c0.y, c0.z); nor.push(t0.x, t0.y, t0.z);
  for (let j = 0; j < radial; j++) idx.push(base, j + 1, j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Points along a stadium loop (tread path) in the YZ plane: straight runs along Z of `len`, ends of radius r. */
export function stadiumPoint(len: number, r: number, s: number, out: { y: number; z: number; ang: number }): void {
  const P = 2 * len + 2 * Math.PI * r;
  s = ((s % P) + P) % P;
  const hl = len / 2;
  if (s < len) { out.z = hl - s; out.y = r; out.ang = 0; return; } // top run, going -Z
  s -= len;
  const arc = Math.PI * r;
  if (s < arc) { const a = s / r; out.z = -hl - Math.sin(a) * r; out.y = Math.cos(a) * r; out.ang = a; return; } // back end
  s -= arc;
  if (s < len) { out.z = -hl + s; out.y = -r; out.ang = Math.PI; return; } // bottom run, going +Z
  s -= len;
  const a = s / r; out.z = hl + Math.sin(a) * r; out.y = -Math.cos(a) * r; out.ang = Math.PI + a; // front end
}

export class PartBuilder {
  private geos: THREE.BufferGeometry[] = [];
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  private tmp = new THREE.Matrix4();
  constructor(public paint: number = PAL.steel) {}

  /** Number of primitives added so far. */
  get count(): number { return this.geos.length; }

  /** Run fn with a local frame (offset + Euler degrees) pushed: everything inside is placed relative to it. */
  frame(at: V3, rot: V3 | undefined, fn: () => void): this {
    const m = trs({ at, rot }, new THREE.Matrix4());
    this.stack.push(this.top().clone().multiply(m));
    try { fn(); } finally { this.stack.pop(); }
    return this;
  }
  /** Runs fn twice: as written (s = 1), then mirrored across x = 0 (s = -1). Winding is fixed automatically. */
  mirrorX(fn: (s: 1 | -1) => void): this {
    fn(1);
    this.stack.push(this.top().clone().multiply(new THREE.Matrix4().makeScale(-1, 1, 1)));
    try { fn(-1); } finally { this.stack.pop(); }
    return this;
  }
  private top(): THREE.Matrix4 { return this.stack[this.stack.length - 1]; }

  /** Add any BufferGeometry (consumed). Most callers use the primitives below. */
  add(g: THREE.BufferGeometry, o?: O, pre?: THREE.Matrix4): this {
    let geo = g.index ? g.toNonIndexed() : g;
    if (geo !== g) g.dispose();
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'fx') geo.deleteAttribute(k);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const m = this.top().clone().multiply(trs(o, this.tmp));
    if (pre) m.multiply(pre);
    geo.applyMatrix4(m);
    const n = geo.attributes.position.count;
    if (m.determinant() < 0) flipWinding(geo);
    const col = new THREE.Color(o?.c ?? this.paint);
    // colours are authored in sRGB hex; vertex colours are linear
    const ca = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { ca[i * 3] = col.r; ca[i * 3 + 1] = col.g; ca[i * 3 + 2] = col.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(ca, 3));
    let fx = geo.attributes.fx as THREE.BufferAttribute | undefined;
    if (!fx) { fx = new THREE.BufferAttribute(new Float32Array(n * 2), 2); geo.setAttribute('fx', fx); }
    for (let i = 0; i < n; i++) {
      if (o?.glow !== undefined) fx.setX(i, o.glow);
      if (o?.seam !== undefined) fx.setY(i, o.seam);
    }
    this.geos.push(geo);
    return this;
  }

  // ---------------- primitives ----------------
  /** Bevelled box. bevel (m, default 6 % of the smallest side), taper [sx, sz] scales the top face, shiftZ slides it. */
  box(size: V3, o: O & { bevel?: number; taper?: V2; shiftZ?: number } = {}): this {
    const bev = o.bevel ?? Math.min(size[0], size[1], size[2]) * 0.06;
    return this.add(chamferBoxGeometry(size[0], size[1], size[2], bev, o.taper, o.shiftZ), o);
  }
  /** Thin armour plate (size [w, h, thickness], lies in XY, faces +Z) with a raised inner panel and a seam around it. */
  plate(size: V3, o: O & { bevel?: number; inset?: number; taper?: V2 } = {}): this {
    const [w, h, t] = size;
    this.add(chamferBoxGeometry(w, h, t, o.bevel ?? t * 0.45, o.taper), o);
    const ins = o.inset ?? Math.min(w, h) * 0.12;
    if (ins > 0 && w > ins * 2.5 && h > ins * 2.5) {
      const m = trs({ at: [0, 0, t * 0.5], rot: [0, 0, 0] }, new THREE.Matrix4());
      this.add(chamferBoxGeometry(w - ins * 2, h - ins * 2, t * 0.5, t * 0.22), o, m);
    }
    return this;
  }
  /**
   * Wedge: a box whose top slopes down toward +Z. size [w, h, d]; front = height fraction kept at the +Z end.
   * Profile lies in the ZY plane, extruded along X.
   */
  wedge(size: V3, o: O & { front?: number; bevel?: number } = {}): this {
    const [w, h, d] = size, f = o.front ?? 0.25, hz = d / 2, hy = h / 2;
    return this.prism([[-hz, -hy], [hz, -hy], [hz, -hy + h * f], [-hz, hy]], w, { ...o, axis: 'x' });
  }
  /**
   * Extruded polygon with chamfered caps. axis 'z': points are (x, y), extruded along z. 'x': points are (z, y),
   * extruded along x. 'y': points are (x, z), extruded along y. depth is centred on 0.
   */
  prism(points: readonly V2[], depth: number, o: O & { axis?: Axis; bevel?: number } = {}): this {
    const g = prismGeometry(points, depth, o.bevel ?? Math.min(depth * 0.18, 0.12));
    const ax = o.axis ?? 'z';
    const pre = new THREE.Matrix4();
    if (ax === 'x') pre.set(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1); // (a,b,e) -> (z,y,x)
    else if (ax === 'y') pre.set(1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1); // (a,b,e) -> (x,z,y)
    return this.add(g, o, pre);
  }
  /** Cylinder along axis (default y). r2 = top radius (cone: 0). */
  cyl(r: number, h: number, o: O & { r2?: number; seg?: number; axis?: Axis; open?: boolean } = {}): this {
    const g = new THREE.CylinderGeometry(o.r2 ?? r, r, h, o.seg ?? 16, 1, o.open ?? false);
    return this.add(g, o, trs({ rot: AXIS_ROT[o.axis ?? 'y'] }, new THREE.Matrix4()));
  }
  cone(r: number, h: number, o: O & { seg?: number; axis?: Axis } = {}): this { return this.cyl(r, h, { ...o, r2: 0 }); }
  sphere(r: number, o: O & { seg?: number } = {}): this {
    const s = o.seg ?? 14;
    return this.add(new THREE.SphereGeometry(r, s, Math.max(6, Math.round(s * 0.7))), o);
  }
  /** Capsule: total length len (including the round ends) along axis (default y). */
  capsule(r: number, len: number, o: O & { seg?: number; axis?: Axis } = {}): this {
    const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r), 4, o.seg ?? 12);
    return this.add(g, o, trs({ rot: AXIS_ROT[o.axis ?? 'y'] }, new THREE.Matrix4()));
  }
  /** Torus in the XY plane (faces +Z). arc in degrees. */
  torus(R: number, r: number, o: O & { seg?: number; arc?: number } = {}): this {
    return this.add(new THREE.TorusGeometry(R, r, 8, o.seg ?? 24, (o.arc ?? 360) * D2R), o);
  }
  /** Constant-radius tube through points (hoses, cables, rails). */
  tube(points: readonly V3[], r: number, o: O & { seg?: number; radial?: number; closed?: boolean } = {}): this {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), o.closed ?? false);
    return this.add(new THREE.TubeGeometry(curve, o.seg ?? Math.max(8, points.length * 6), r, o.radial ?? 6, o.closed ?? false), o);
  }
  /** Tube whose radius goes r0 -> r1 along the points (horns, tusks, spikes). */
  taper(points: readonly V3[], r0: number, r1 = 0, o: O & { radial?: number; steps?: number } = {}): this {
    return this.add(taperTubeGeometry(points, r0, r1, o.radial ?? 10, o.steps ?? 18), o);
  }
  /** Extruded five-point star facing +Z, outer radius r. Gold by default. */
  star(r: number, depth = r * 0.3, o: O = {}): this {
    const pts: V2[] = [];
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.42 : r;
      pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
    return this.prism(pts, depth, { c: PAL.gold, ...o, axis: 'z', bevel: depth * 0.35 });
  }
  /** Docking socket facing +Z: gold ring, dark recess with a cross, glowing inner rim. depth along -Z from at. */
  socket(r: number, o: O & { depth?: number } = {}): this {
    const d = o.depth ?? r * 0.35, ri = r * 0.64;
    const base = { at: o.at, rot: o.rot, scale: o.scale };
    return this.frame(base.at ?? [0, 0, 0], base.rot, () => {
      const ring = new THREE.LatheGeometry([
        new THREE.Vector2(ri, -d), new THREE.Vector2(ri, 0), new THREE.Vector2(ri + r * 0.06, d * 0.35),
        new THREE.Vector2(r - r * 0.08, d * 0.35), new THREE.Vector2(r, 0), new THREE.Vector2(r, -d),
      ].reverse(), 24);
      this.add(ring, { rot: [90, 0, 0], c: o.c ?? PAL.gold });
      this.cyl(ri, 0.02, { axis: 'z', at: [0, 0, -d * 0.55], c: PAL.gunmetal, seg: 20 });
      this.box([ri * 1.9, ri * 0.32, d * 0.5], { at: [0, 0, -d * 0.35], c: PAL.rubber, bevel: 0.02 });
      this.box([ri * 0.32, ri * 1.9, d * 0.5], { at: [0, 0, -d * 0.35], c: PAL.rubber, bevel: 0.02 });
      this.torus(ri * 0.98, r * 0.05, { at: [0, 0, d * 0.05], c: PAL.goldHot, glow: 1, seg: 24 });
      this.bolts([0, 0, d * 0.36], [0, 0, d * 0.36], 1, { r: r * 0.06, ring: 6, ringR: ri + (r - ri) * 0.5 });
    });
  }
  /** Vent grille facing +Z: dark recessed frame with n slanted slats. */
  vent(w: number, h: number, o: O & { n?: number; depth?: number } = {}): this {
    const n = o.n ?? Math.max(2, Math.round(h / 0.28)), d = o.depth ?? 0.18;
    return this.frame(o.at ?? [0, 0, 0], o.rot, () => {
      this.box([w, h, d], { c: PAL.rubber, bevel: d * 0.3, seam: 1 });
      const sh = (h * 0.8) / n;
      for (let i = 0; i < n; i++) {
        const y = -h * 0.4 + sh * (i + 0.5);
        this.box([w * 0.86, sh * 0.5, d * 0.5], { at: [0, y, d * 0.3], rot: [-28, 0, 0], c: o.c ?? PAL.gunmetal, bevel: 0.01 });
      }
    });
  }
  /**
   * Bolt heads (hex) from a to b (n bolts, inclusive ends), heads facing `dir` (default +Z).
   * ring/ringR: instead place `ring` bolts on a circle of radius ringR around a in the XY plane.
   */
  bolts(a: V3, b: V3, n: number, o: O & { r?: number; dir?: Axis | '-x' | '-y' | '-z'; ring?: number; ringR?: number } = {}): this {
    const r = o.r ?? 0.07, c = o.c ?? PAL.steelLight;
    const dir = o.dir ?? 'z';
    const rot: V3 = dir === 'x' || dir === '-x' ? [0, 0, 90] : dir === 'z' || dir === '-z' ? [90, 0, 0] : [0, 0, 0];
    const place = (x: number, y: number, z: number) => this.cyl(r, r * 0.7, { at: [x, y, z], rot, seg: 6, c });
    if (o.ring) {
      for (let i = 0; i < o.ring; i++) {
        const t = (i / o.ring) * Math.PI * 2 + Math.PI / o.ring;
        place(a[0] + Math.cos(t) * (o.ringR ?? 1), a[1] + Math.sin(t) * (o.ringR ?? 1), a[2]);
      }
      return this;
    }
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      place(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
    }
    return this;
  }
  /**
   * Tank tread loop in the YZ plane: straight runs along Z of length `len` between end centres, end radius r,
   * width w (x). phase 0..1 shifts the links by a fraction of one pitch (TreadLoop bakes several phases).
   */
  tread(len: number, r: number, w: number, o: O & { pitch?: number; phase?: number; thick?: number } = {}): this {
    const P = 2 * len + 2 * Math.PI * r;
    const n = Math.max(8, Math.round(P / (o.pitch ?? 0.55))), pitch = P / n, th = o.thick ?? 0.22;
    const pt = { y: 0, z: 0, ang: 0 };
    return this.frame(o.at ?? [0, 0, 0], o.rot, () => {
      for (let i = 0; i < n; i++) {
        stadiumPoint(len, r, (i + (o.phase ?? 0)) * pitch, pt);
        const rx = -pt.ang / D2R;
        const ny = Math.cos(pt.ang), nz = Math.sin(pt.ang) * -1;
        // link plate + grouser ridge, outward normal (0, ny, nz)
        this.box([w, th, pitch * 0.82], { at: [0, pt.y + ny * th * 0.5, pt.z + nz * th * 0.5], rot: [rx, 0, 0], c: o.c ?? PAL.gunmetal, bevel: th * 0.25 });
        this.box([w * 0.92, th * 0.7, pitch * 0.26], { at: [0, pt.y + ny * th * 1.2, pt.z + nz * th * 1.2], rot: [rx, 0, 0], c: PAL.rubber, bevel: 0.03 });
      }
    });
  }
  /** Wheel on the X axis: tyre (radius r, width w), gold hub, steel cap and lug bolts. */
  wheel(r: number, w: number, o: O & { hub?: number; tyre?: number } = {}): this {
    return this.frame(o.at ?? [0, 0, 0], o.rot, () => {
      this.cyl(r, w, { axis: 'x', c: o.tyre ?? PAL.rubber, seg: 20 });
      this.cyl(r * 0.86, w * 1.04, { axis: 'x', c: PAL.hazard, seg: 20 });
      this.cyl(r * 0.58, w * 1.1, { axis: 'x', c: o.hub ?? o.c ?? PAL.gold, seg: 16 });
      this.cyl(r * 0.22, w * 1.2, { axis: 'x', c: PAL.steelLight, seg: 8 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        this.cyl(r * 0.06, w * 1.16, { axis: 'x', at: [0, Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4], c: PAL.gunmetal, seg: 6 });
      }
    });
  }

  /** Merged geometry (position, normal, color, fx). The builder can be reused afterwards. */
  geometry(): THREE.BufferGeometry {
    if (!this.geos.length) this.box([0.01, 0.01, 0.01], { c: PAL.gunmetal });
    const g = mergeGeometries(this.geos, false);
    if (!g) throw new Error('PartBuilder: merge failed (inconsistent attributes)');
    for (const x of this.geos) x.dispose();
    this.geos = [];
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
  /** Bake into a Mesh with the given material (casts and receives shadows). */
  bake(mat: THREE.Material, name = ''): THREE.Mesh {
    const m = new THREE.Mesh(this.geometry(), mat);
    m.name = name; m.castShadow = true; m.receiveShadow = true;
    return m;
  }
}

function flipWinding(g: THREE.BufferGeometry): void {
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name] as THREE.BufferAttribute, s = a.itemSize, arr = a.array as Float32Array;
    for (let i = 0; i < a.count; i += 3) for (let k = 0; k < s; k++) {
      const i1 = (i + 1) * s + k, i2 = (i + 2) * s + k, t = arr[i1]; arr[i1] = arr[i2]; arr[i2] = t;
    }
  }
}

// ---------------- moving bits that need more than one mesh ----------------

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Hydraulic piston: a sleeve fixed at end A pointing at B, and a rod fixed at end B pointing at A. As A and B move
 * apart the rod visibly slides out of the sleeve. Add it to the rig root (BaseRig.piston does this) and call update()
 * after the parts moved (BaseRig does it after every setFold / drive).
 */
export class Piston extends THREE.Group {
  readonly sleeve: THREE.Mesh;
  readonly rod: THREE.Mesh;
  private aObj!: THREE.Object3D; private bObj!: THREE.Object3D;
  private aLoc = new THREE.Vector3(); private bLoc = new THREE.Vector3();
  constructor(mat: THREE.Material, opts: { r?: number; sleeve?: number; rod?: number; sleeveColor?: number; rodColor?: number } = {}) {
    super();
    const r = opts.r ?? 0.22, L = opts.sleeve ?? 2, R = opts.rod ?? 2;
    const s = new PartBuilder(opts.sleeveColor ?? PAL.gunmetal);
    s.cyl(r, L, { at: [0, L / 2, 0], seg: 12 });
    s.cyl(r * 1.25, r * 0.9, { at: [0, r * 0.45, 0], c: PAL.steel, seg: 12 });
    s.cyl(r * 1.15, r * 0.5, { at: [0, L - r * 0.25, 0], c: PAL.gold, seg: 12 });
    s.box([r * 2.6, r * 1.2, r * 1.2], { at: [0, 0, 0], c: PAL.steel, bevel: r * 0.2 });
    this.sleeve = s.bake(mat, 'sleeve');
    const p = new PartBuilder(opts.rodColor ?? PAL.gold);
    p.cyl(r * 0.6, R, { at: [0, R / 2, 0], seg: 10 });
    p.box([r * 2.2, r * 1.1, r * 1.1], { at: [0, 0, 0], c: PAL.steel, bevel: r * 0.2 });
    this.rod = p.bake(mat, 'rod');
    this.add(this.sleeve, this.rod);
  }
  /** Ends in the local space of two objects (any depth in the rig). */
  connect(a: THREE.Object3D, aLocal: V3, b: THREE.Object3D, bLocal: V3): this {
    this.aObj = a; this.bObj = b; this.aLoc.set(aLocal[0], aLocal[1], aLocal[2]); this.bLoc.set(bLocal[0], bLocal[1], bLocal[2]);
    return this;
  }
  /** Requires up-to-date world matrices on both end objects and on this piston's parent. */
  update(): void {
    if (!this.aObj || !this.parent) return;
    _a.copy(this.aLoc).applyMatrix4(this.aObj.matrixWorld);
    _b.copy(this.bLoc).applyMatrix4(this.bObj.matrixWorld);
    this.parent.worldToLocal(_a); this.parent.worldToLocal(_b);
    _d.subVectors(_b, _a);
    if (_d.lengthSq() < 1e-8) _d.set(0, 1, 0);
    _d.normalize();
    this.sleeve.position.copy(_a); this.sleeve.quaternion.setFromUnitVectors(UP, _d);
    this.rod.position.copy(_b); this.rod.quaternion.setFromUnitVectors(UP, _d.negate());
  }
}

/**
 * A tread loop whose links move: bakes `phases` copies shifted by a fraction of a pitch and shows one at a time.
 * setOffset(metres travelled) picks the phase. Only one copy is drawn, so it costs one draw call.
 */
export class TreadLoop extends THREE.Group {
  private copies: THREE.Mesh[] = [];
  readonly pitch: number;
  constructor(mat: THREE.Material, len: number, r: number, w: number, opts: O & { pitch?: number; phases?: number; thick?: number } = {}) {
    super();
    const P = 2 * len + 2 * Math.PI * r;
    const n = Math.max(8, Math.round(P / (opts.pitch ?? 0.55)));
    this.pitch = P / n;
    const k = opts.phases ?? 5;
    for (let i = 0; i < k; i++) {
      const b = new PartBuilder();
      b.tread(len, r, w, { ...opts, at: undefined, rot: undefined, phase: i / k });
      const m = b.bake(mat, `tread${i}`);
      m.visible = i === 0;
      this.copies.push(m);
      this.add(m);
    }
    if (opts.at) this.position.set(opts.at[0], opts.at[1], opts.at[2]);
    if (opts.rot) this.rotation.set(opts.rot[0] * D2R, opts.rot[1] * D2R, opts.rot[2] * D2R);
  }
  /** Distance travelled along the loop in metres (positive moves the top run toward -Z of the loop). */
  setOffset(m: number): void {
    const k = this.copies.length;
    const f = (((m / this.pitch) % 1) + 1) % 1;
    const idx = Math.floor(f * k) % k;
    for (let i = 0; i < k; i++) this.copies[i].visible = i === idx;
  }
}
