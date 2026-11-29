/**
 * R20 (cast=mil): CHIMERA's tail effects, two light meshes (2 draw calls, a few hundred triangles):
 *  - the WHIP TRAIL: a fading blade ribbon swept by the tail fan's rim (each sample spans from the rim out to the edge
 *    of the whip's reach: the crack wave that strikes), additive, gone about 0.25 s after the fan passed;
 *  - the GRAPPLE LINE: a camera-facing strip through a polyline (the line from the fan rim to the target, then coils
 *    round the target's body while it is wrapped), cold steel with a bright core.
 * The game writes the points each tick (milmelee.ts); nothing here knows the rules.
 */
import * as THREE from 'three';
import type { PlayCtx } from '../types';

const TRAIL_N = 28, TRAIL_LIFE = 0.26, LINE_N = 64;

export interface TailFx {
  /** add a whip trail sample: the fan rim point and the outer edge of the crack wave (the ribbon spans between them) */
  trail(tip: THREE.Vector3, outer: THREE.Vector3): void;
  /** the grapple line through these points (world), or null to hide it; k 0..1 brightness */
  line(pts: THREE.Vector3[] | null, k?: number): void;
  update(dt: number): void;
  reset(): void;
  /** tests: live trail samples, line points drawn */
  readonly stats: { trail: number; line: number };
}

export function createTailFx(ctx: PlayCtx): TailFx {
  const mat = (): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
  const strip = (n: number, name: string): { mesh: THREE.Mesh; pos: Float32Array; col: Float32Array; geo: THREE.BufferGeometry } => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 2 * 3), col = new Float32Array(n * 2 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(geo, mat());
    mesh.name = name; mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.visible = false;
    ctx.scene.add(mesh);
    return { mesh, pos, col, geo };
  };
  const T = strip(TRAIL_N, 'chimera-fx:whip-trail');
  const L = strip(LINE_N, 'chimera-fx:grapple-line');
  // trail samples (ring buffer, newest last)
  const tipA: THREE.Vector3[] = [], spA: THREE.Vector3[] = [], ageA: number[] = [];
  for (let i = 0; i < TRAIL_N; i++) { tipA.push(new THREE.Vector3()); spA.push(new THREE.Vector3()); ageA.push(9); }
  let head = 0, count = 0;
  const linePts: THREE.Vector3[] = [];
  for (let i = 0; i < LINE_N; i++) linePts.push(new THREE.Vector3());
  let lineN = 0, lineK = 0;
  const v = new THREE.Vector3(), d = new THREE.Vector3(), c = new THREE.Vector3(), s = new THREE.Vector3();
  const TRAIL_C = new THREE.Color(0xcfe6ff), LINE_C = new THREE.Color(0x9fc4ff);
  const stats = { trail: 0, line: 0 };

  function drawTrail(): void {
    let n = 0;
    for (let k = 0; k < count; k++) {
      const i = (head - count + k + TRAIL_N * 2) % TRAIL_N;
      const a = 1 - ageA[i] / TRAIL_LIFE;
      if (a <= 0) continue;
      const f = a * a * (0.35 + 0.65 * (k + 1) / count);
      v.copy(spA[i]);
      T.pos.set([tipA[i].x, tipA[i].y, tipA[i].z, v.x, v.y, v.z], n * 6);
      T.col.set([TRAIL_C.r * f * 0.35, TRAIL_C.g * f * 0.35, TRAIL_C.b * f * 0.4, TRAIL_C.r * f, TRAIL_C.g * f, TRAIL_C.b * f], n * 6);
      n++;
    }
    stats.trail = n;
    T.geo.setDrawRange(0, Math.max(0, n - 1) * 6);
    T.mesh.visible = n >= 2;
    (T.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (T.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
  function drawLine(): void {
    stats.line = lineN;
    if (lineN < 2 || lineK <= 0.01) { L.mesh.visible = false; return; }
    const cam = ctx.camera.position;
    for (let i = 0; i < lineN; i++) {
      const p = linePts[i];
      d.copy(linePts[Math.min(lineN - 1, i + 1)]).sub(linePts[Math.max(0, i - 1)]);
      c.copy(cam).sub(p);
      s.crossVectors(d, c);
      const sl = s.length();
      // wider far away so it reads at range (about 3 px at 960 x 540), never thinner than 0.5 m
      const w = Math.max(0.5, 0.004 * c.length());
      if (sl > 1e-6) s.multiplyScalar(w / 2 / sl); else s.set(0, w / 2, 0);
      L.pos.set([p.x + s.x, p.y + s.y, p.z + s.z, p.x - s.x, p.y - s.y, p.z - s.z], i * 6);
      const f = lineK * (0.85 + 0.15 * Math.sin(i * 1.7));
      L.col.set([LINE_C.r * f, LINE_C.g * f, LINE_C.b * f, LINE_C.r * f, LINE_C.g * f, LINE_C.b * f], i * 6);
    }
    L.geo.setDrawRange(0, (lineN - 1) * 6);
    L.mesh.visible = true;
    (L.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (L.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
  return {
    trail(tip, outer) {
      tipA[head].copy(tip); spA[head].copy(outer); ageA[head] = 0;
      head = (head + 1) % TRAIL_N; count = Math.min(TRAIL_N, count + 1);
    },
    line(pts, k = 1) {
      if (!pts) { lineN = 0; lineK = 0; return; }
      lineN = Math.min(LINE_N, pts.length);
      for (let i = 0; i < lineN; i++) linePts[i].copy(pts[i]);
      lineK = k;
    },
    update(dt) {
      for (let i = 0; i < TRAIL_N; i++) ageA[i] += dt;
      if (count && ageA[(head - 1 + TRAIL_N) % TRAIL_N] > TRAIL_LIFE) count = 0;
      drawTrail();
      drawLine();
    },
    reset() { count = 0; lineN = 0; lineK = 0; T.mesh.visible = false; L.mesh.visible = false; },
    get stats() { return stats; },
  };
}
