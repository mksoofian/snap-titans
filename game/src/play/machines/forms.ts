/**
 * R13 standing forms (standing forms owner, 29 Nov). The Tripo whole models are single welded skins, so a standing form
 * is the machine's own code-built modules re-seated and folded into a walker (no new parts; hinged pieces bend at
 * their hinges). The change itself is the show: on the press the whole model is swapped for the modules under a flash
 * and each module swings to its standing seat on an arc (eased, with overshoot), one after another, a clank as each
 * one seats; back to the vehicle the same in reverse, ending on the whole model.
 *
 * STAND: per module key its standing seat in the CHASSIS frame (ground origin, faces +Z; Euler degrees, order YXZ like
 * VEHICLES), the knee for hinged pieces, and a ROLE: the legs swing about their hips, the arms / head / tail turn
 * about their own pivots, and the whole upper body (body + arms + head + tail) leans, twists and lunges about the
 * hips. POSES: per machine key frames for the melee (u 0..1 over the whole move) and the alternate attack's recoil.
 * MELEE: the game's timing for each melee (hits at u, reach, damage, the effect on the Ridgeback).
 */
import * as THREE from 'three';
import type { MachineId } from '../types';

export type Role = 'body' | 'base' | 'legL' | 'legR' | 'armL' | 'armR' | 'head' | 'tail';
export interface Seat { pos: [number, number, number]; rot: [number, number, number]; knee?: number; role: Role }
export interface FormDef {
  seats: Record<string, Seat>;
  /** hip centre (body pivot), hips of the legs, shoulders / neck / tail root (chassis frame) */
  hip: [number, number, number];
  pivots: Partial<Record<Role, [number, number, number]>>;
  /** walk: leg swing (deg), body bob (m), sway roll (deg); footfalls per cycle = 2 */
  swing: number; bob: number; sway: number;
  /** standing height to frame the camera on (m) */
  mid: number;
  /** the standing stance itself, on top of the seats (arms forward, a hunch) */
  rest?: Partial<Pose>;
}

const R = (pos: [number, number, number], rot: [number, number, number], role: Role, knee?: number): Seat => ({ pos, rot, role, knee });

export const FORMS: Record<MachineId, FormDef> = {
  // upright fox: bogies as digitigrade legs (wheel feet, knee back), the hull as the chest (the wedge nose up and
  // forward), the mask as the head with its ears up, the nine tails fanned behind on their one rack
  KITSUNE: {
    seats: {
      'kit.bogie#0': R([-2, 2.5, -0.2], [-95, 0, 0], 'legR', 38),
      'kit.bogie#1': R([2, 2.5, -0.2], [-95, 0, 0], 'legL', 38),
      'kit.core#0': R([0, 6.0, 1.0], [-30, 0, 0], 'body'),
      'kit.mask#0': R([0, 8.45, 4.05], [-4, 0, 0], 'head'),
      'kit.tail#0': R([0, 6.45, -1.55], [20, 0, 0], 'tail'),
    },
    hip: [0, 4.5, 1.1], pivots: { legL: [2, 4.5, 1.1], legR: [-2, 4.5, 1.1], head: [0, 7.9, 3.4], tail: [0, 6.3, -1.5] },
    swing: 22, bob: 0.3, sway: 3, mid: 6.5,
  },
  // horned brawler: the tracks fold into L legs (boot forward, shin up), the hull is the chest, the blades hang as
  // forearm shields, the horns curve up off the brow, the stack mortars sit on the shoulders pointing ahead
  BEHEMOTH: {
    seats: {
      'beh.track#0': R([-4, 1.25, -1.8], [0, 180, 0], 'legR', -90),
      'beh.track#1': R([4, 1.25, -1.8], [0, 180, 0], 'legL', -90),
      'beh.core#0': R([0, 6.25, -0.9], [8, 0, 0], 'body'),
      'beh.blade#0': R([-3.65, 5.6, 1.1], [0, 90, 90], 'armR'),
      'beh.blade#1': R([3.65, 5.6, 1.1], [0, 90, 90], 'armL'),
      'beh.horn#0': R([-1.5, 8.55, 1.15], [-42, 0, 0], 'head'),
      'beh.horn#1': R([1.5, 8.55, 1.15], [-42, 0, 0], 'head'),
      'beh.mortar#0': R([-2.35, 8.55, -1.9], [90, 0, 0], 'body'),
      'beh.mortar#1': R([2.35, 8.55, -1.9], [90, 0, 0], 'body'),
    },
    hip: [0, 4.6, -0.6], pivots: { legL: [4, 4.5, -0.6], legR: [-4, 4.5, -0.6], armL: [3.65, 7.2, 1.0], armR: [-3.65, 7.2, 1.0], head: [0, 7.8, 1.2] },
    rest: { al: -28, ar: -28, bp: 6 },
    swing: 14, bob: 0.35, sway: 4, mid: 6,
  },
  // long-armed crane giant: the carriage across as two wheeled feet, the outriggers as shins, the cab and winch stood
  // up as the torso (cab on top as the head), the boom raised as the long right arm, the grab arm as the left
  LADON: {
    seats: {
      'lad.carriage#0': R([0, 0.6, -0.4], [0, 90, 0], 'base'),
      'lad.stab#0': R([-2.6, 2.95, -0.4], [-90, 0, 0], 'legR'),
      'lad.stab#1': R([2.6, 2.95, -0.4], [-90, 0, 0], 'legL'),
      'lad.core#0': R([0, 8.1, -0.4], [-90, 180, 0], 'body'),
      'lad.boom#0': R([-2.45, 12.0, 3.4], [-22, 0, 0], 'armR'),
      'lad.grab#0': R([2.3, 8.5, 2.0], [36, 0, 0], 'armL'),
    },
    hip: [0, 4.6, -0.4], pivots: { legL: [2.6, 4.6, -0.4], legR: [-2.6, 4.6, -0.4], armL: [2.3, 10.2, -0.4], armR: [-2.45, 10.4, -0.4], head: [0, 10.5, -0.4] },
    swing: 10, bob: 0.25, sway: 2.5, mid: 7,
  },
  // winged walker: the fan pods as the feet, the cockpit pod stood up and leaning forward (beak up as the head), the
  // rotor folded in line across the shoulders as the wings, the tail boom down behind as a bird's tail, chin gun on the chest
  PHOENIX: {
    seats: {
      'phx.fan#0': R([-0.95, 0.8, 0.2], [-90, 0, 0], 'legR'),
      'phx.fan#1': R([0.95, 0.8, 0.2], [-90, 0, 0], 'legL'),
      'phx.core#0': R([0, 4.4, 0.9], [-62, 180, 0], 'body'),
      'phx.gun#0': R([0, 3.3, 2.1], [-6, 0, 0], 'body'),
      'phx.rotor#0': R([0, 6.0, -1.15], [14, 0, 0], 'armL'),
      'phx.tail#0': R([0, 1.55, -3.9], [-20, 0, 0], 'tail'),
    },
    hip: [0, 1.7, 0.2], pivots: { legL: [0.95, 1.6, 0.2], legR: [-0.95, 1.6, 0.2], armL: [0, 6.0, -1.0], tail: [0, 2.6, -0.6], head: [0, 6.5, 1.2] },
    swing: 26, bob: 0.22, sway: 5, mid: 4.5,
  },
  // shell-backed turtle on four legs: the cradle beams splay out as the front legs, the stern pods stand as the hind
  // legs, the hull is the body, the two shell wings close over it as a peaked carapace, the bow cannon is the head
  ASPIDOCHELONE: {
    seats: {
      'asp.cradle#0': R([-5.6, 2.15, 3.8], [35, -90, 0], 'legR'),
      'asp.cradle#1': R([5.6, 2.15, 3.8], [35, 90, 0], 'legL'),
      'asp.core#0': R([0, 4.7, 0], [-3, 0, 0], 'body'),
      'asp.gun#0': R([0, 5.1, 7.7], [-10, 0, 0], 'head'),
      'asp.gun#1': R([0, 9.55, -2.6], [0, 0, 0], 'body'),
      'asp.stern#0': R([-1.9, 1.5, -4.4], [-90, 0, 0], 'legL'),
      'asp.stern#1': R([1.9, 1.5, -4.4], [-90, 0, 0], 'legR'),
      'asp.wing#0': R([-2.25, 7.6, -0.4], [0, 0, 27], 'body'),
      'asp.wing#1': R([2.25, 7.6, -0.4], [0, 0, -27], 'body'),
    },
    hip: [0, 4.4, 0], pivots: { legL: [4, 4.2, 0], legR: [-4, 4.2, 0], head: [0, 5, 6] },
    swing: 12, bob: 0.2, sway: 2, mid: 5,
  },
};

/** an animation pose: body pitch / yaw / roll (deg, about the hip centre), body lift / lunge (m), arms pitch and roll
 *  (deg), head pitch / yaw, tail pitch, legs extra pitch */
export interface Pose { bp: number; by: number; br: number; dy: number; dz: number; al: number; ar: number; alr: number; arr: number; hp: number; hy: number; tp: number; ll: number; lr: number }
export const ZERO: Pose = { bp: 0, by: 0, br: 0, dy: 0, dz: 0, al: 0, ar: 0, alr: 0, arr: 0, hp: 0, hy: 0, tp: 0, ll: 0, lr: 0 };
type Key = [number, Partial<Pose>];

/** melee (kind 0) and alternate attack recoil (kind 2) key frames per machine, u 0..1 */
export const POSES: Record<MachineId, { melee: Key[]; alt: Key[] }> = {
  KITSUNE: {
    // crouch, pounce (body flies forward and down), three rakes (twist right, left, right), spring back clear
    melee: [[0, {}], [0.2, { bp: -12, dy: -1.0, ll: -20, lr: -20, hp: 10 }], [0.32, { bp: 34, dz: 2.5, dy: 0.4, hp: -10, ll: 30, lr: 30 }],
      [0.4, { bp: 30, by: -28, br: -8, dz: 2.6, hp: -14 }], [0.52, { bp: 32, by: 30, br: 8, dz: 2.6 }], [0.64, { bp: 36, by: -26, dz: 2.8, hp: -18 }],
      [0.78, { bp: -18, dy: 1.6, dz: -1.5, ll: -34, lr: -34, tp: -12 }], [1, {}]],
    alt: [[0, {}], [0.15, { tp: -10, bp: -4 }], [1, {}]],
  },
  BEHEMOTH: {
    // drop the head, GORE (horns drive up and forward), wind the right arm back, UPPERCUT (blade swings up through)
    melee: [[0, {}], [0.16, { bp: 18, hp: 22, dz: -0.6 }], [0.3, { bp: -16, hp: -30, dz: 2.2, dy: 0.6, ll: 16 }], [0.42, { bp: 0, ar: 50, by: 22 }],
      [0.62, { bp: -14, ar: -150, arr: -10, by: -26, dy: 0.8, dz: 1.2 }], [0.8, { ar: -90, by: -10 }], [1, {}]],
    alt: [[0, {}], [0.1, { bp: -8, dz: -0.8 }], [1, {}]],
  },
  LADON: {
    // the grab arm reaches out, clamps, squeezes, then the whole torso heaves back and tears the plate off
    melee: [[0, {}], [0.2, { al: -55, bp: 14, dz: 1.2 }], [0.3, { al: -62, bp: 16, dz: 1.4 }], [0.48, { al: -58, bp: 12, alr: 6 }],
      [0.7, { al: -10, bp: -16, by: 20, dz: -1.4, ar: 10 }], [0.85, { al: 10, bp: -6 }], [1, {}]],
    alt: [[0, {}], [0.12, { al: 40, bp: -6 }], [0.35, { al: -70, bp: 12, dz: 0.8 }], [1, {}]],
  },
  PHOENIX: {
    // up (the game hops it), DIVE KICK (body tips back, feet drive forward), then the WING SLASH (a full turn)
    melee: [[0, {}], [0.18, { bp: -10, dy: 0.6, al: -8 }], [0.4, { bp: -40, ll: 70, lr: 60, dz: 1.5, al: 10 }], [0.52, { bp: 6, ll: 0, lr: 0 }],
      [0.7, { by: 200, br: -10, alr: 18, al: -6 }], [0.82, { by: 330, alr: -10 }], [1, { by: 360 }]],
    alt: [[0, {}], [0.08, { bp: -6, dz: -0.4 }], [1, {}]],
  },
  ASPIDOCHELONE: {
    // rock back, SHELL BASH (the body lunges forward and the shell drops onto it), then the SPIN (a full turn)
    melee: [[0, {}], [0.15, { bp: -10, dz: -1.2, hp: 18 }], [0.3, { bp: 14, dz: 3.2, dy: -0.4, hp: -12 }], [0.42, { bp: 0, dz: 0.5 }],
      [0.7, { by: 220, br: 6 }], [0.86, { by: 340 }], [1, { by: 360 }]],
    alt: [[0, {}], [0.1, { bp: 6, hp: 10 }], [1, {}]],
  },
};

export interface MeleeSpec {
  label: string;
  /** whole move (s), hits at u with damage, cooldown (s), reach (m, from the body centre), lunge (m forward over the
   *  wind-up), leap back (m at the end), hop at the start (vertical speed, m/s) */
  dur: number; cd: number; reach: number; lunge: number; back: number; hop: number;
  hits: { u: number; dmg: number; fx: 'rake' | 'gore' | 'uppercut' | 'clamp' | 'squeeze' | 'tear' | 'kick' | 'slash' | 'bash' | 'spin' }[];
  /** the alternate attack (fire in the standing form): kind, seconds between shots, damage */
  alt: { kind: 'tailshot' | 'shotgun' | 'rubble' | 'lance' | 'mine'; gap: number; damage: number; label: string };
}
export const MELEE: Record<MachineId, MeleeSpec> = {
  KITSUNE: { label: 'pounce and claw rake', dur: 1.5, cd: 3.2, reach: 11, lunge: 10, back: 13, hop: 0,
    hits: [{ u: 0.4, dmg: 24, fx: 'rake' }, { u: 0.52, dmg: 24, fx: 'rake' }, { u: 0.64, dmg: 30, fx: 'rake' }],
    alt: { kind: 'tailshot', gap: 0.75, damage: 26, label: 'tail sniper' } },
  BEHEMOTH: { label: 'horn gore and blade uppercut', dur: 1.9, cd: 4.5, reach: 12, lunge: 4, back: 0, hop: 0,
    hits: [{ u: 0.3, dmg: 42, fx: 'gore' }, { u: 0.62, dmg: 58, fx: 'uppercut' }],
    alt: { kind: 'shotgun', gap: 1.15, damage: 7, label: 'mortar shotgun' } },
  LADON: { label: 'crusher grab', dur: 2.2, cd: 5, reach: 15, lunge: 2, back: 0, hop: 0,
    hits: [{ u: 0.3, dmg: 20, fx: 'clamp' }, { u: 0.48, dmg: 16, fx: 'squeeze' }, { u: 0.7, dmg: 40, fx: 'tear' }],
    alt: { kind: 'rubble', gap: 1.7, damage: 30, label: 'thrown rubble' } },
  PHOENIX: { label: 'dive kick and wing slash', dur: 1.6, cd: 3.6, reach: 11, lunge: 8, back: 0, hop: 10,
    hits: [{ u: 0.4, dmg: 36, fx: 'kick' }, { u: 0.72, dmg: 30, fx: 'slash' }],
    alt: { kind: 'lance', gap: 0.5, damage: 14, label: 'gold lance (hold to charge)' } },
  ASPIDOCHELONE: { label: 'shell bash and spin', dur: 2.0, cd: 4.5, reach: 13, lunge: 5, back: 0, hop: 0,
    hits: [{ u: 0.3, dmg: 40, fx: 'bash' }, { u: 0.7, dmg: 46, fx: 'spin' }],
    alt: { kind: 'mine', gap: 2.0, damage: 34, label: 'rolled mines' } },
};

/** sample a key track at u into out (smoothstep between keys; missing fields are 0) */
export function samplePose(keys: Key[], u: number, out: Pose): Pose {
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const [u0, a] = keys[i], [u1, b] = keys[Math.min(i + 1, keys.length - 1)];
  let t = u1 > u0 ? (u - u0) / (u1 - u0) : 1;
  t = Math.max(0, Math.min(1, t)); t = t * t * (3 - 2 * t);
  for (const k in ZERO) {
    const kk = k as keyof Pose;
    out[kk] = (a[kk] ?? 0) * (1 - t) + (b[kk] ?? 0) * t;
  }
  return out;
}

const DEG = Math.PI / 180;
/** precomputed seat in THREE objects */
export interface SeatRt { key: string; pos: THREE.Vector3; quat: THREE.Quaternion; knee: number; role: Role; order: number }
export function seatsOf(id: MachineId): SeatRt[] {
  const def = FORMS[id];
  const out: SeatRt[] = [];
  let order = 0;
  // the change order: legs first (it stands up), then the body, then arms, head and tail
  const rank: Record<Role, number> = { base: 0, legL: 0, legR: 0, body: 1, armL: 2, armR: 2, head: 3, tail: 3 };
  const keys = Object.keys(def.seats).sort((a, b) => rank[def.seats[a].role] - rank[def.seats[b].role]);
  for (const key of keys) {
    const s = def.seats[key];
    out.push({ key, pos: new THREE.Vector3(...s.pos), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(s.rot[0] * DEG, s.rot[1] * DEG, s.rot[2] * DEG, 'YXZ')), knee: s.knee ?? 0, role: s.role, order: order++ });
  }
  return out;
}
