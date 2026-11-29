/**
 * Weapon numbers (R5, R9, R14) and the ballistics helpers the sights use. Pure data and maths, no THREE objects kept.
 * Every flight in src/play/weapons runs on the same fixed 1/60 integrator (`stepBallistic`), so `predictArc` lands
 * exactly where the shell will land (same gravity, same drag, same step).
 */
import * as THREE from 'three';
import type { WeaponKind } from '../types';

export const W_STEP = 1 / 60;

export interface WeaponSpec {
  /** muzzle speed m/s (rockets: launch speed; they then accelerate to maxSpeed) */
  speed: number;
  /** gravity m/s^2 on the projectile (0 = flat) */
  gravity: number;
  /** rockets: acceleration m/s^2 and top speed */
  accel: number; maxSpeed: number;
  /** seconds before a projectile that hit nothing is dropped */
  life: number;
  /** damage of one projectile / one blast centre / one clamp or ram / one beam */
  damage: number;
  /** blast radius (explosive kinds: splash falls off to 30 % at the edge); 0 = no splash */
  radius: number;
  explosive: boolean;
  /** live projectile cap for this kind (oldest is recycled) */
  cap: number;
  /** the squad's real rate: seconds between shots (salvo: its cooldown; one fire() = 9 rockets) */
  gap: number;
  /** reach for melee / cable kinds (m) */
  reach: number;
  /** push on a hit, N*s per unit damage (the game decides what it moves) */
  impulse: number;
  /** muzzle recoil 0..1 in weapon.fire */
  recoil: number;
  /** hit-stop frames on a solid hit (0 = none) */
  hitStop: number;
  /** camera shake at 0 m (falls off with distance) */
  shake: number;
  /** aim spread, radians (deterministic) */
  spread: number;
}

const S = (o: Partial<WeaponSpec>): WeaponSpec => ({
  speed: 100, gravity: 0, accel: 0, maxSpeed: 0, life: 2, damage: 5, radius: 0, explosive: false, cap: 32, gap: 1,
  reach: 0, impulse: 40, recoil: 0.1, hitStop: 0, shake: 0, spread: 0, ...o,
});

/** Per kind. The game may rebalance damage and gap; flight numbers are what the sights read. */
export const WEAPON_SPECS: Record<WeaponKind, WeaponSpec> = {
  // Kitsune roof gun: fast autocannon, short blue-white tracer streaks, 8 a second
  autocannon: S({ speed: 620, gravity: 2, life: 1.3, damage: 3, cap: 48, gap: 1 / 8, recoil: 0.08, spread: 0.004, impulse: 20 }),
  // one nine-tail rocket (the salvo fires nine of these one after another)
  rocket: S({ speed: 34, accel: 240, maxSpeed: 165, life: 4, damage: 9, radius: 5, explosive: true, cap: 36, gap: 0.9, recoil: 0.15, shake: 0.35, impulse: 80 }),
  salvo: S({ speed: 34, accel: 240, maxSpeed: 165, life: 4, damage: 9, radius: 5, explosive: true, cap: 36, gap: 9, recoil: 0.15, shake: 0.35, impulse: 80 }),
  // Behemoth stack mortars: slow thump, fat shell on a high arc you can watch
  mortar: S({ speed: 52, gravity: 26, life: 9, damage: 16, radius: 8, explosive: true, cap: 16, gap: 1.3, recoil: 0.35, shake: 0.6, hitStop: 0, impulse: 120 }),
  // Behemoth blade ram: no projectile; dust wedge, shock ring and a shove
  ram: S({ damage: 15, reach: 9, cap: 4, gap: 2.5, recoil: 0.6, hitStop: 4, shake: 0.7, impulse: 2500 }),
  // Ladon grab crusher: the arm clamps; sparks and chips while it holds
  crusher: S({ damage: 20, reach: 4, cap: 4, gap: 0.8, recoil: 0.3, hitStop: 3, shake: 0.35, impulse: 200 }),
  // Ladon hook: harpoon on a cable that stays taut while it anchors
  hook: S({ speed: 120, gravity: 6, life: 2.5, damage: 6, reach: 85, cap: 4, gap: 12, recoil: 0.4, hitStop: 2, shake: 0.25, impulse: 60 }),
  // Phoenix chin gun: gold tracer lines from above
  chin: S({ speed: 680, gravity: 1, life: 1.2, damage: 2.4, cap: 48, gap: 1 / 10, recoil: 0.05, spread: 0.006, impulse: 15 }),
  // Phoenix repair drones (never a weapon): fly out, orbit, fly back
  drones: S({ speed: 28, damage: 0, cap: 8, gap: 15, recoil: 0 }),
  // Aspidochelone bow cannon: one big slow shell, flat path, the biggest single blast
  bowcannon: S({ speed: 150, gravity: 4, life: 4, damage: 40, radius: 13, explosive: true, cap: 6, gap: 2.4, recoil: 1, hitStop: 4, shake: 1.2, impulse: 600 }),
  // Aspidochelone drum launcher: depth-charge drums lobbed in a short arc, bounce once, then burst
  drum: S({ speed: 30, gravity: 22, life: 6, damage: 14, radius: 7, explosive: true, cap: 10, gap: 1.6, recoil: 0.3, shake: 0.55, impulse: 150 }),
  // CHIMERA gun pods (asp.gun#0/#1): steady heavy fire, white
  gunpod: S({ speed: 520, gravity: 3, life: 1.4, damage: 6, cap: 40, gap: 0.2, recoil: 0.15, spread: 0.005, impulse: 40, hitStop: 0, shake: 0.08 }),
  // CHIMERA gold chin lance: an instant beam, precise, core bonus (x2 on the core, applied here)
  lance: S({ damage: 30, reach: 320, cap: 4, gap: 1.5, recoil: 0.3, hitStop: 2, shake: 0.3, impulse: 150 }),
  // ---- R13 standing forms (standing forms owner, 29 Nov): each its own look and flight ----
  // Kitsune standing: one tail fires a single aimed round: a long ice-blue streak, very fast, hard thud
  tailshot: S({ speed: 900, gravity: 0.5, life: 0.9, damage: 26, cap: 8, gap: 0.75, recoil: 0.25, spread: 0.0015, hitStop: 2, shake: 0.25, impulse: 140 }),
  // Behemoth standing: both stack mortars fired flat: a short cone of white-hot pellets (dies out at ~45 m)
  shotgun: S({ speed: 340, gravity: 6, life: 0.14, damage: 7, cap: 40, gap: 1.15, recoil: 0.6, spread: 0.1, shake: 0.5, impulse: 60 }),
  // Ladon standing: a wagon drum / rubble block thrown by the grab on a low arc; lands with a crushing thud and dust
  rubble: S({ speed: 40, gravity: 22, life: 6, damage: 30, radius: 6, cap: 6, gap: 1.7, recoil: 0.5, hitStop: 3, shake: 0.7, impulse: 400 }),
  // Aspidochelone standing: drums rolled along the ground as mines; burst when an Ember is within 6 m or after 8 s
  mine: S({ speed: 18, gravity: 22, life: 9, damage: 34, radius: 8, explosive: true, cap: 6, gap: 2.0, recoil: 0.3, shake: 0.6, impulse: 200 }),
  // the standing forms' melee contact (claws, horns, blades, kicks, the shell): no projectile; sparks, chips, slag
  claw: S({ damage: 24, reach: 12, cap: 8, gap: 1, recoil: 0.5, hitStop: 4, shake: 0.6, impulse: 900 }),
};

/** muzzle speed per kind (m/s): what a sight needs for lead and arcs */
export const MUZZLE_SPEED: Record<WeaponKind, number> = Object.fromEntries(
  (Object.keys(WEAPON_SPECS) as WeaponKind[]).map((k) => [k, WEAPON_SPECS[k].speed]),
) as Record<WeaponKind, number>;

/** arcing kinds (the ground-ring sight): mortar high arc, drum low arc */
export const ARC_KINDS: readonly WeaponKind[] = ['mortar', 'drum', 'rubble', 'mine'];
/** which arc fire() picks when given a target point */
export const HIGH_ARC: Partial<Record<WeaponKind, boolean>> = { mortar: true, drum: false, bowcannon: false, hook: false, rubble: false, mine: false };

/** the squad's real fire pattern (used by the dev page's budget run): kind, owner, seconds between fire() calls */
export const SQUAD_RATES: readonly { kind: WeaponKind; owner: string; gap: number }[] = [
  { kind: 'autocannon', owner: 'KITSUNE', gap: 1 / 8 },
  { kind: 'salvo', owner: 'KITSUNE', gap: 9 },
  { kind: 'mortar', owner: 'BEHEMOTH', gap: 1.3 },
  { kind: 'mortar', owner: 'BEHEMOTH', gap: 1.3 },
  { kind: 'ram', owner: 'BEHEMOTH', gap: 6 },
  { kind: 'crusher', owner: 'LADON', gap: 3 },
  { kind: 'hook', owner: 'LADON', gap: 12 },
  { kind: 'chin', owner: 'PHOENIX', gap: 1 / 10 },
  { kind: 'drones', owner: 'PHOENIX', gap: 15 },
  { kind: 'bowcannon', owner: 'ASPIDOCHELONE', gap: 2.4 },
  { kind: 'drum', owner: 'ASPIDOCHELONE', gap: 1.6 },
];

export function soundCue(kind: WeaponKind, phase: 'fire' | 'hit'): string { return `wpn.${kind}.${phase}`; }

/** One fixed step of the shared integrator (semi-implicit Euler). Mutates pos and vel. */
export function stepBallistic(pos: THREE.Vector3, vel: THREE.Vector3, gravity: number, dt = W_STEP): void {
  vel.y -= gravity * dt;
  pos.addScaledVector(vel, dt);
}

/**
 * Launch direction (unit, into outDir) for a fixed-speed shell from `from` to land on `to`. high = the high arc.
 * Returns false when out of range: outDir is then the 45 degree max-range throw toward the target.
 * Analytic for the continuous parabola; the 1/60 integrator lands within ~0.5 m of it at 100 m.
 */
export function solveLob(from: THREE.Vector3, to: THREE.Vector3, speed: number, gravity: number, high: boolean, outDir: THREE.Vector3): boolean {
  const dx = to.x - from.x, dz = to.z - from.z, dy = to.y - from.y;
  const d = Math.hypot(dx, dz);
  const hx = d > 1e-4 ? dx / d : 0, hz = d > 1e-4 ? dz / d : 1;
  if (gravity <= 0) { outDir.set(dx, dy, dz).normalize(); return true; }
  const v2 = speed * speed, g = gravity;
  const disc = v2 * v2 - g * (g * d * d + 2 * dy * v2);
  if (disc < 0 || d < 1e-3) {
    const a = d < 1e-3 ? Math.PI / 2 - 0.05 : Math.PI / 4;
    outDir.set(hx * Math.cos(a), Math.sin(a), hz * Math.cos(a));
    return d < 1e-3;
  }
  const r = Math.sqrt(disc);
  const ang = Math.atan2(v2 + (high ? r : -r), g * d);
  outDir.set(hx * Math.cos(ang), Math.sin(ang), hz * Math.cos(ang));
  return true;
}

export interface ArcPrediction {
  /** where it comes down (ground or maxTime end) */
  point: THREE.Vector3;
  /** seconds of flight */
  time: number;
  /** highest point of the flight */
  apex: THREE.Vector3;
  /** true when it reached the ground inside maxTime */
  landed: boolean;
}

/**
 * Landing point and flight time of a shell (any kind with gravity) leaving `muzzle` along unit `dir` at the kind's
 * muzzle speed, using the exact integrator the weapons run. groundY(x, z) is the level's ground. Optional `points`
 * receives up to points.length / 3 evenly spaced samples of the arc (for the dotted line); returns the count written
 * in `out.samples`. No allocation when `out` is passed.
 */
export function predictArc(
  kind: WeaponKind, muzzle: THREE.Vector3, dir: THREE.Vector3, groundY: (x: number, z: number) => number,
  out: ArcPrediction & { samples?: number } = { point: new THREE.Vector3(), time: 0, apex: new THREE.Vector3(), landed: false },
  points?: Float32Array, maxTime = 14,
): ArcPrediction & { samples?: number } {
  const sp = WEAPON_SPECS[kind];
  const g = sp.gravity;
  _p.copy(muzzle); _v.copy(dir).normalize().multiplyScalar(sp.speed);
  out.apex.copy(_p); out.landed = false;
  let t = 0;
  const n = Math.round(maxTime / W_STEP);
  let i = 0;
  for (; i < n; i++) {
    _q.copy(_p);
    stepBallistic(_p, _v, g);
    t += W_STEP;
    if (_p.y > out.apex.y) out.apex.copy(_p);
    const gy = groundY(_p.x, _p.z);
    if (_p.y <= gy && _v.y < 0) {
      const gq = groundY(_q.x, _q.z);
      const a = (_q.y - gq) / Math.max(1e-6, (_q.y - gq) - (_p.y - gy));
      out.point.lerpVectors(_q, _p, Math.max(0, Math.min(1, a)));
      t -= W_STEP * (1 - a);
      out.landed = true;
      break;
    }
  }
  if (!out.landed) out.point.copy(_p);
  out.time = t;
  if (points) {
    const m = Math.floor(points.length / 3);
    _p.copy(muzzle); _v.copy(dir).normalize().multiplyScalar(sp.speed);
    const steps = Math.max(1, Math.round(t / W_STEP));
    let w = 0;
    for (let s = 0; s <= steps && w < m; s++) {
      const want = Math.floor((s * (m - 1)) / steps);
      if (want >= w) { points[w * 3] = _p.x; points[w * 3 + 1] = _p.y; points[w * 3 + 2] = _p.z; w++; }
      stepBallistic(_p, _v, g);
    }
    out.samples = w;
  }
  return out;
}

/** Landing point and time for an arcing weapon aimed at a ground POINT (the sight's ground ring): solves the arc fire()
 *  would pick, then predicts it. Returns the prediction; outDir gets the launch direction. */
export function predictLobAt(
  kind: WeaponKind, muzzle: THREE.Vector3, target: THREE.Vector3, groundY: (x: number, z: number) => number,
  outDir: THREE.Vector3, out?: ArcPrediction & { samples?: number }, points?: Float32Array,
): ArcPrediction & { samples?: number } {
  const sp = WEAPON_SPECS[kind];
  solveLob(muzzle, target, sp.speed, sp.gravity, HIGH_ARC[kind] ?? true, outDir);
  return predictArc(kind, muzzle, outDir, groundY, out, points);
}

const _p = new THREE.Vector3(), _v = new THREE.Vector3(), _q = new THREE.Vector3();
