/**
 * Small seeded RNG (mulberry32). Use this instead of Math.random() everywhere: same seed, same sequence, same frames.
 *   const r = new Rng('sparks'); r.next(); r.range(-1, 1); r.int(0, 5); r.pick(list); r.fork('child')
 * `noise1(x, seed)` is a cheap smooth 1D value noise (deterministic shimmer / shake from a time value).
 */
export function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export class Rng {
  private s: number;
  constructor(seed: number | string = 1) { this.s = (typeof seed === 'string' ? hashString(seed) : seed >>> 0) || 0x9e3779b9; }
  /** 0 <= x < 1 */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  /** Integer in [a, b] inclusive. */
  int(a: number, b: number): number { return a + Math.floor(this.next() * (b - a + 1)); }
  sign(): number { return this.next() < 0.5 ? -1 : 1; }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  /** Roughly normal (sum of three uniforms), mean 0, sd ~ 1. */
  gauss(): number { return (this.next() + this.next() + this.next() - 1.5) * 2; }
  /** An independent stream derived from this one's seed and a label. */
  fork(label: string | number): Rng { return new Rng((this.s ^ hashString(String(label))) >>> 0); }
  get state(): number { return this.s; }
  set state(v: number) { this.s = v >>> 0; }
}

/** Hash of an integer lattice point to 0..1. */
export function hash01(i: number, seed = 0): number {
  let h = Math.imul((i | 0) ^ Math.imul(seed | 0, 0x27d4eb2d), 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** Smooth value noise in -1..1 along x. */
export function noise1(x: number, seed = 0): number {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return (hash01(i, seed) * (1 - u) + hash01(i + 1, seed) * u) * 2 - 1;
}
