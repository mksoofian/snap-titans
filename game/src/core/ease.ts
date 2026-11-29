/**
 * Easing functions: t in 0..1 -> 0..1 (back and elastic overshoot past 1 on the way). All pure, no allocation.
 * Use the named ones directly, or the factories (`backOut(2.2)`) for a custom amount. `EASE[name]` maps names for data.
 */
export type Ease = (t: number) => number;

const c = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);

export const linear: Ease = (t) => c(t);
export const inQuad: Ease = (t) => (t = c(t), t * t);
export const outQuad: Ease = (t) => (t = c(t), 1 - (1 - t) * (1 - t));
export const inOutQuad: Ease = (t) => (t = c(t), t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));
export const inCubic: Ease = (t) => (t = c(t), t * t * t);
export const outCubic: Ease = (t) => (t = c(t), 1 - (1 - t) ** 3);
export const inOutCubic: Ease = (t) => (t = c(t), t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const inQuart: Ease = (t) => (t = c(t), t ** 4);
export const outQuart: Ease = (t) => (t = c(t), 1 - (1 - t) ** 4);
export const inOutQuart: Ease = (t) => (t = c(t), t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);
export const inExpo: Ease = (t) => (t = c(t), t === 0 ? 0 : 2 ** (10 * t - 10));
export const outExpo: Ease = (t) => (t = c(t), t === 1 ? 1 : 1 - 2 ** (-10 * t));
export const inOutSine: Ease = (t) => (t = c(t), -(Math.cos(Math.PI * t) - 1) / 2);
/** Classic 3t^2 - 2t^3. */
export const smoothstep: Ease = (t) => (t = c(t), t * t * (3 - 2 * t));
/** Ken Perlin's 6t^5 - 15t^4 + 10t^3: flatter ends. */
export const smootherstep: Ease = (t) => (t = c(t), t * t * t * (t * (t * 6 - 15) + 10));
/** smoothstep between edges a and b (GLSL style). */
export const sstep = (a: number, b: number, x: number): number => smoothstep((x - a) / (b - a));

/** Pulls back first (anticipation), then goes. s ~ 1.7 is the classic amount. */
export const backIn = (s = 1.70158): Ease => (t) => (t = c(t), t * t * ((s + 1) * t - s));
/** Overshoots the target, then settles. */
export const backOut = (s = 1.70158): Ease => (t) => (t = c(t) - 1, t * t * ((s + 1) * t + s) + 1);
export const backInOut = (s = 1.70158): Ease => {
  const k = s * 1.525;
  return (t) => (t = c(t), t < 0.5 ? ((2 * t) ** 2 * ((k + 1) * 2 * t - k)) / 2 : ((2 * t - 2) ** 2 * ((k + 1) * (t * 2 - 2) + k) + 2) / 2);
};
export const inBack = backIn();
export const outBack = backOut();
export const inOutBack = backInOut();
/** Heavy machine settle: a strong overshoot. */
export const outBackHard = backOut(3);

/**
 * Elastic-lite: reaches the target fast, then a few small damped wobbles (amp = first overshoot, 0.1 = 10 %).
 * Good for plates that slam shut and ring.
 */
export const elasticLite = (amp = 0.12, wobbles = 2): Ease => (t) => {
  t = c(t);
  if (t === 0 || t === 1) return t;
  const rise = 0.35;
  if (t < rise) return outCubic(t / rise);
  const k = (t - rise) / (1 - rise);
  return 1 + amp * Math.sin(k * Math.PI * wobbles) * (1 - k) ** 2;
};
export const outElastic = elasticLite();

export const outBounce: Ease = (t) => {
  t = c(t);
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};

/** Mechanical step: n discrete ratchet clicks, each eased. Reads as a geared motor. */
export const ratchet = (n = 4, e: Ease = outCubic): Ease => (t) => {
  t = c(t);
  if (t >= 1) return 1;
  const k = t * n, i = Math.floor(k);
  return (i + e(k - i)) / n;
};

/** Hold at 0 for the first `hold` fraction, then ease (a delay inside a window). */
export const delayed = (hold: number, e: Ease): Ease => (t) => e((c(t) - hold) / (1 - hold));

export const EASE: Record<string, Ease> = {
  linear, inQuad, outQuad, inOutQuad, inCubic, outCubic, inOutCubic, inQuart, outQuart, inOutQuart, inExpo, outExpo,
  inOutSine, smoothstep, smootherstep, inBack, outBack, inOutBack, outBackHard, outElastic, outBounce,
};
export type EaseName = keyof typeof EASE;
export const easeOf = (e: Ease | string | undefined, fallback: Ease = inOutCubic): Ease =>
  typeof e === 'function' ? e : e && EASE[e] ? EASE[e] : fallback;
