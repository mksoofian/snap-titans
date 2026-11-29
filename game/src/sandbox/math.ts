/**
 * Tiny dependency-free vector and 3x3 rotation helpers for the combine sandbox (shared by data.ts and measure.ts,
 * so the numbers can also be checked outside the browser). Matrices are row-major.
 * Euler convention matches THREE.Euler(x, y, z, 'YXZ'): R = Ry * Rx * Rz, angles in degrees.
 */
export type Vec3 = [number, number, number];
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export const DEG = Math.PI / 180;
export const I3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: Vec3): Vec3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const dist = (a: Vec3, b: Vec3): number => len(sub(a, b));

export function mul3(a: Mat3, b: Mat3): Mat3 {
  const o = [0, 0, 0, 0, 0, 0, 0, 0, 0] as Mat3;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}
export const apply3 = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
export function rotX(d: number): Mat3 { const c = Math.cos(d * DEG), s = Math.sin(d * DEG); return [1, 0, 0, 0, c, -s, 0, s, c]; }
export function rotY(d: number): Mat3 { const c = Math.cos(d * DEG), s = Math.sin(d * DEG); return [c, 0, s, 0, 1, 0, -s, 0, c]; }
export function rotZ(d: number): Mat3 { const c = Math.cos(d * DEG), s = Math.sin(d * DEG); return [c, -s, 0, s, c, 0, 0, 0, 1]; }
/** rot = [x, y, z] degrees, applied like THREE.Euler(x, y, z, 'YXZ'). */
export const eulerYXZ = (r: Vec3): Mat3 => mul3(mul3(rotY(r[1]), rotX(r[0])), rotZ(r[2]));

/** origin + R(rot) * local: where a point given in a part's own frame ends up. */
export const at = (origin: Vec3, rot: Vec3, local: Vec3): Vec3 => add(origin, apply3(eulerYXZ(rot), local));

/** Rotation whose local +Z axis points along d (roll chosen so local +X stays horizontal). */
export function basisZ(d: Vec3): Mat3 {
  const z = norm(d);
  let x = cross([0, 1, 0], z);
  x = len(x) < 1e-6 ? [1, 0, 0] : norm(x);
  const y = cross(z, x);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}
const r2 = (v: number) => Math.round(v * 100) / 100;
export const round3 = (v: Vec3): Vec3 => [r2(v[0]), r2(v[1]), r2(v[2])];
