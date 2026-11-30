/**
 * Snap Titans level 1 ("Rubble Slope", play.html): the contracts every play owner builds against.
 * Read docs/play-level1.md first (the level, the look, the owners table, the "Contracts" section).
 *
 * One factory per folder, each exported from that folder's index.ts and called by src/play/main.ts IN THIS ORDER
 * (a factory may read the modules created before it, never after it; read later ones lazily inside update()):
 *   createLevel(ctx) -> LevelLike        src/play/level
 *   createMachines(ctx) -> MachinesLike  src/play/machines
 *   createEmber(ctx) -> EmberLike        src/play/ember
 *   createChimera(ctx) -> ChimeraLike    src/play/chimera
 *   createCombine(ctx) -> CombineLike    src/play/combine
 *   createHud(ctx) -> HudLike            src/play/ui
 *   createFxCam(ctx) -> FxCamLike        src/play/fxcam
 *   createGame(ctx) -> GameLike          src/play/game
 *
 * Frame: metres, Y up, ground y = 0 (on the deck; the level's groundY elsewhere), +Z north. A vehicle frame and the
 * beast frame both face +Z. Fixed step STEP = 1/60. Deterministic (ctx.rng / src/core/rng.ts, never Math.random or a
 * clock). No per-frame allocations in update paths: methods that return a vector take an `out`.
 * Gameplay owners only EMIT events (src/play/events.ts); the fx + camera + audio owner listens and makes effects,
 * sounds and camera moves from them.
 *
 * Only ADD to this file (it is shared). Never rename or remove a member someone else may use.
 */
import type * as THREE from 'three';
import type { Fx } from '../fx';
import type { Director } from '../camera';
import type { Audio } from '../audio';
import type { CueSink } from '../core/types';
import type { Input } from '../core/input';
import type { Rng } from '../core/rng';
import type { MachineId, Piece, Vec3 } from '../sandbox/data';
import type { EventBus } from './events';

export type { MachineId, Piece, Vec3 };

/** Fixed simulation step (s). */
export const STEP = 1 / 60;
/** The five machines in key order 1..5. */
export const UNIT_ORDER: readonly MachineId[] = ['KITSUNE', 'BEHEMOTH', 'LADON', 'PHOENIX', 'ASPIDOCHELONE'];
/** Module instance key, e.g. 'asp.gun#1' (35 of them; same keys in the vehicles, the plan and CHIMERA_V2). */
export type ModuleKey = string;

// ---------------------------------------------------------------------------------------------------------------
// Level
// ---------------------------------------------------------------------------------------------------------------
export type TrenchSide = 'N' | 'E' | 'S' | 'W';
export const TRENCH_SIDES: readonly TrenchSide[] = ['N', 'E', 'S', 'W'];
/** Shared level numbers (the level owner may refine the look, not these). */
export const LEVEL = {
  arenaHalf: 210,
  deckHalf: 35,          // 70 x 70 m concrete deck centred on the origin
  trenchLine: 52,        // centre line of each trench segment, metres from the origin (28 Nov, level owner: moved
                         // out from 40 so the trench and berm stay outside the build site circle, R2; the level
                         // may push it further at run time if a re-bake grows site_radius: read level.trenchLine)
  trenchLen: 76,         // each segment's length
  digSeconds: 4,         // seconds of digging per segment
  digRange: 9,           // Behemoth must be this close to the segment marker to dig
  railYard: [70, 0, 45] as Vec3,
  start: [0, 0, -170] as Vec3,
  slopeZ: 95,            // the rubble slope rises north of this
} as const;

export interface TrenchSegment {
  side: TrenchSide;
  /** marker / centre of the segment (world, on the ground) */
  pos: THREE.Vector3;
  /** 0..1 dug */
  progress: number;
  done: boolean;
}
export interface Wagon { pos: THREE.Vector3; yaw: number; alive: boolean; obj: THREE.Object3D }

export interface LevelLike {
  /** everything the level draws (added to the scene by the factory) */
  group: THREE.Group;
  groundY(x: number, z: number): number;
  /** deck, or inside the ring once all four trench segments are dug: the Ridgeback cannot come up here */
  isHard(x: number, z: number): boolean;
  /** clamp a position into the arena in place (y untouched); returns it */
  clampToArena(p: THREE.Vector3): THREE.Vector3;
  trench: TrenchSegment[];
  /** number of segments done (0..4) */
  readonly trenchDone: number;
  /** dig a segment for dt seconds (emits trench.dig, and trench.done once); returns its progress */
  dig(side: TrenchSide, dt: number): number;
  wagons: Wagon[];
  update(dt: number, t: number): void;
  /** back to the level's start state (undug trench, wagons whole) */
  reset(): void;
  // ---- added 28 Nov (level owner, R2). Optional. ----
  /** the trench centre line actually used (m from the origin; >= LEVEL.trenchLine, outside the build site circle) */
  readonly trenchLine?: number;
  /** the build site circle the level keeps clear and flat (centre on the ground, radius m; from the plan header) */
  readonly siteClear?: { x: number; z: number; r: number };
  /** solid props for steering (wagons, truck, tank, gantry legs, water tower, barriers, the berm once dug). A stable
   *  array, positions kept current every tick; skip entries with active false. Circles on the ground plane. */
  readonly solids?: readonly LevelSolid[];
  /** solids whose circle comes within `range` m of (x, z), written into `out` (cleared first); returns the count */
  solidsNear?(x: number, z: number, range: number, out: LevelSolid[]): number;
  /** a ground shock (the level also listens to ember.breach / ember.slam itself): wagons hop or are thrown, lamps
   *  shiver; a breach leaves a crater decal. power 0..1+ */
  slam?(at: THREE.Vector3, power: number, crater?: boolean): void;
}
/** (added 28 Nov) a solid prop as a circle on the ground: centre x z, radius r, top height h above the ground */
export interface LevelSolid { x: number; z: number; r: number; h: number; kind: 'wagon' | 'tank' | 'truck' | 'gantry' | 'tower' | 'barrier' | 'berm' | 'building' | 'lamp'; active: boolean }

// ---------------------------------------------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------------------------------------------
/** One of the 35 modules. obj's origin is the centre of its piece box, its axes the piece axes (Piece.size [x,y,z]). */
export interface ModuleRef {
  key: ModuleKey;
  piece: Piece;
  unit: MachineId;
  obj: THREE.Object3D;
  /** middle joint in degrees (hinge 'mid' pieces: beh.track, kit.bogie); 0 otherwise. Set with setKnee. */
  knee: number;
  /** its placement in its vehicle frame (sandbox VEHICLES): pos, and quaternion of Euler(rot, 'YXZ') */
  homePos: THREE.Vector3;
  homeQuat: THREE.Quaternion;
}

export interface MachineUnit {
  id: MachineId;
  /** vehicle root: origin on the ground under the centre (Phoenix: its flight height is root.position.y), faces +Z
   *  at rotation.y = 0. The game moves it (position, rotation.y); the machines owner animates what is inside. */
  root: THREE.Group;
  /** heading in radians about +Y (0 faces +Z); the game keeps root.rotation.y equal to it */
  yaw: number;
  /** current ground speed m/s (signed), written by the game, read by drive() */
  speed: number;
  hp: number;
  readonly maxHp: number;
  disabled: boolean;
  /** seconds until K is ready again (0 = ready), and its full cooldown */
  specialCd: number;
  readonly specialMax: number;
  /** false while its modules are in the combine or in CHIMERA */
  inVehicle: boolean;
  /** vehicle life (wheels, tracks, rotor, smoke when disabled); the game calls it every tick in vehicle play */
  drive(dt: number, speed: number, t: number): void;
  /** world position of the main weapon's muzzle */
  muzzle(out: THREE.Vector3): THREE.Vector3;
}

export interface MachinesLike {
  units: Record<MachineId, MachineUnit>;
  /** all 35 modules by key */
  modules: Record<ModuleKey, ModuleRef>;
  /** reparent a module to `parent` keeping its world transform (THREE attach); unit.inVehicle turns false */
  takeModule(key: ModuleKey, parent: THREE.Object3D): ModuleRef;
  /** set a module's pose in its CURRENT parent's frame, and its knee (degrees, optional) */
  setModulePose(key: ModuleKey, pos: THREE.Vector3, quat: THREE.Quaternion, knee?: number): void;
  setKnee(key: ModuleKey, deg: number): void;
  /** every module back into its vehicle root at its home placement, knee 0; every unit inVehicle again */
  returnAll(): void;
  /** per tick (vehicle life for units in their vehicles) */
  update(dt: number, t: number): void;
  /** full HP, not disabled, cooldowns 0, modules home (positions are the game's) */
  reset(): void;
  // ---- added 28 Nov (R3 a). Optional. ----
  /** the muzzle of a gun module in the MODULE's own frame (piece box centre, Piece.size axes; shots leave along +Z of
   *  the module unless the machines owner says otherwise); false when the module has no gun */
  moduleMuzzle?(key: ModuleKey, out: THREE.Vector3): boolean;
  // ---- added 28 Nov (machines owner). Optional. ----
  /** the unit direction a gun module fires along, in the MODULE frame (+Z for most; the stack mortars lean up and
   *  forward); false when the module has no gun */
  moduleAim?(key: ModuleKey, out: THREE.Vector3): boolean;
  /** world position of a named anchor on a machine (in its vehicle): 'hook' (LADON hook), 'jaw' (LADON grab),
   *  'winch' (LADON), 'blade' (BEHEMOTH, ground in front of the blade), 'drones' (PHOENIX door), 'shell' (ASPIDOCHELONE
   *  deck), 'cockpit' (KITSUNE, PHOENIX, ASPIDOCHELONE), 'salvo' (KITSUNE rack top); false if the machine has none */
  anchor?(id: MachineId, name: string, out: THREE.Vector3): boolean;
  /** round 4 integrator (TEEN): a named point of the machine's drawn teen robot (TeenRobot.point: 'alt' i, 'jaw',
   *  'head', 'chest', 'ring') while the robot is shown; false otherwise */
  teenPoint?(id: MachineId, name: string, out: THREE.Vector3, i?: number): boolean;
  /** cast=mil: a named point of the military standing-form model while it is shown ('tail' i = tail tip i, 'fistL',
   *  'muzzle', 'fpEye' ... see machines/milrobot.ts); false otherwise (the code-built form's frames stay) */
  milPoint?(id: MachineId, name: string, out: THREE.Vector3, i?: number): boolean;
  /** round 4 integrator (TEEN): the drawn model's box in the unit root's frame ('vehicle': the teen vehicle at rest,
   *  'robot': the teen robot standing, known after it first stood); false when not known (the module footprint stays) */
  footprint?(id: MachineId, form: 'vehicle' | 'robot', out: THREE.Box3): boolean;
  /** resolves once the real-model swap (manifest.json GLBs) is done or skipped; never rejects */
  modelsReady?: Promise<void>;
  // ---- added 29 Nov (machines owner, R4). Optional. ----
  /** show the WHOLE model (true) or the code-built modules (false) of a machine still in its vehicle. The machines
   *  owner already swaps by itself: whole -> modules on the first takeModule of that machine, back on returnAll /
   *  reset. Call it only to swap earlier (e.g. on the call flash frame). No-op when the machine has no whole model. */
  showWhole?(id: MachineId, on: boolean): void;
  /** true while the machine's whole model is the one drawn */
  wholeShown?(id: MachineId): boolean;
  // ---- added 29 Nov (standing forms owner, R13). Optional. ----
  /** start the change to the standing form (true) or back to the vehicle (false); about 1 s, the whole model is
   *  swapped for the modules on the first frame and back on the last. False when refused (busy, not in its vehicle). */
  setForm?(id: MachineId, stand: boolean): boolean;
  /** jump straight to a form (tests, URL form=stand, resets): no tween */
  snapForm?(id: MachineId, stand: boolean): void;
  /** 0 = vehicle, 1 = standing; in between while changing */
  formK?(id: MachineId): number;
  /** true when standing (or changing toward standing) */
  standing?(id: MachineId): boolean;
  /** seconds left in a form change (0 = settled) */
  formBusy?(id: MachineId): number;
  /** standing animation inputs, written by the game each tick: walk phase (rad) and amount 0..1, the melee / attack
   *  pose (kind 0 = melee A, 1 = melee B, 2 = alternate attack; u 0..1 through wind-up, hit, recovery), body yaw twist */
  formAnim?(id: MachineId, walkPhase: number, walkAmt: number, kind: number, u: number, twist: number): void;
  // ---- added 30 Nov (robot fighting owner, R19). Optional. ----
  /** the teen robot's extra animation inputs, written by the game each tick after formAnim: a move's own key track
   *  (used while kind is 0; null = the machine's old melee keys), its weight, the share of the walk it keeps, lean
   *  (deg forward, - back), bank (deg toward its left). Kept until written again. */
  robotAnim?(id: MachineId, o: { track: [number, Record<string, number>][] | null; trackW: number; keepWalk: number; lean: number; bank: number }): void;
  /** the walk phase rate (rad/s) that keeps the teen robot's planted feet still at this ground speed (0 = no robot) */
  robotGait?(id: MachineId, speed: number): number;
  /** a first-person (cockpit) camera for the standing teen robot: eye point between the eyes and the head's facing
   *  (unit vector) in the world; false when the robot is not shown */
  cockpit?(id: MachineId, pos: THREE.Vector3, dir: THREE.Vector3): boolean;
  // ---- added 30 Nov (round 5 integrator, first-person view). Optional. ----
  /** hide (shrink to nothing) the standing teen robot's head while the first-person camera sits in it; cockpit() still
   *  answers the eye point of the full-size head */
  cockpitHide?(id: MachineId, hidden: boolean): void;
}

// ---------------------------------------------------------------------------------------------------------------
// The Ridgeback (Ember)
// ---------------------------------------------------------------------------------------------------------------
export type EmberState = 'burrow' | 'tell' | 'breach' | 'surface' | 'slam' | 'dive' | 'dead';
/** hunt: the vehicle fight; build: the scripted berm slam during the combine (no damage); chimera: hunts CHIMERA */
export type EmberMode = 'hunt' | 'build' | 'chimera';

export interface EmberLike {
  /** world root (origin on the ground under the centre, faces +Z at yaw 0) */
  root: THREE.Group;
  readonly state: EmberState;
  /** seconds spent in the current state */
  readonly stateTime: number;
  readonly mode: EmberMode;
  /** ground position (underground while burrowed) */
  pos: THREE.Vector3;
  yaw: number;
  /** 0..100 */
  heat: number;
  /** seconds the core stays open (0 = shut) */
  readonly coreOpen: number;
  /** true when above ground and hittable (breach, surface, slam, dive) */
  readonly exposed: boolean;
  /** where the next breach will be (valid in burrow and tell) */
  readonly target: THREE.Vector3;
  corePos(out: THREE.Vector3): THREE.Vector3;
  /** where guns aim (the body centre) */
  aimPoint(out: THREE.Vector3): THREE.Vector3;
  /** damage from a machine or CHIMERA: raises heat, remembers who hurt it */
  hit(amount: number, at: THREE.Vector3, from?: MachineId | 'CHIMERA'): void;
  /** hold it up (Ladon hook, CHIMERA bite): no move, surface time extended */
  pin(seconds: number): void;
  /** open the core (CHIMERA bite): coreOpen = max(coreOpen, seconds) */
  forceOpen(seconds: number): void;
  /** breaker strike landed: crumble (emits ember.death) */
  kill(): void;
  /** switch behaviour; build/chimera take the site (deck centre) */
  setMode(mode: EmberMode, site?: THREE.Vector3): void;
  update(dt: number, t: number): void;
  /** burrowed under the rail yard, cold, core shut, mode hunt */
  reset(): void;
  // ---- added 28 Nov (R3 c). Optional. ----
  /** cancel the current tell / attack (12+ covering-fire hits in a tell): a short stagger, then its cycle goes on.
   *  Emits ember.stagger. Returns false when there was nothing to cancel */
  stagger?(): boolean;
  // ---- added 29 Nov (fight integrator: R8, R12, R14). Optional. ----
  /** the body frame (follows flinch, roll and topple): wounds and a lodged harpoon attach here */
  readonly bodyFrame?: THREE.Object3D;
  /** core health (R8): the game applies the damage; at 0 the game kills it, by any means */
  coreHp?: number;
  coreMax?: number;
  /** a heavy hit: roll and twitch toward the hit side (side +1 = its right, -1 = its left), k 0..1 */
  flinch?(side: number, k: number): void;
  /** a taut cable holds it up: no dive while > 0, and a dive that has just begun is stopped */
  hold?(seconds: number): void;
  /** dragged by a cable while surfaced: move (dx, dz) m and turn dyaw rad; false when hard ground blocks the move */
  tow?(dx: number, dz: number, dyaw: number): boolean;
  /** lose its footing: roll onto `side` for `seconds` (belly and core exposed, no attacks, no dive) */
  topple?(seconds: number, side: number): void;
  /** seconds left lying toppled (0 = on its feet) */
  readonly toppled?: number;
  /** seconds left in a stagger (0 = none) */
  readonly staggered?: number;
  /** true when the last breach was forced up at a dug trench segment (it tripped) */
  readonly tripped?: boolean;
  // ---- added 29 Nov (chimera owner: R9). Optional. ----
  /** a stagger from any state while it is up (tusk charge, a braced counter, a slam's blast): no attacks for `seconds`,
   *  the current wind-up is cancelled, the core opens (staggered counts as open) */
  stun?(seconds: number): void;
  /** held in CHIMERA's jaw: no attacks, no move, no dive while > 0 (call each tick with a short time) */
  held?(seconds: number): void;
  /** thrown by CHIMERA's slam: lifted on an arc over `seconds`, moved (dx, dz), then it lands toppled on `side` */
  toss?(dx: number, dz: number, side: number, seconds: number, down: number): void;
  /** the current attack wind-up: 'slam' | 'sweep' | 'throw' | '' and seconds until it lands */
  readonly windup?: string;
  // ---- added 29 Nov (standing forms owner: R13 melees). Optional. ----
  /** spine plate sections torn off (0..3): each leaves a raw patch (the game makes plate hits count as raw flesh) */
  readonly torn?: number;
  /** tear off the plate section nearest a world point: returns the section index, -1 when none is left */
  tearPlate?(near?: THREE.Vector3): number;
  /** lever a plate section up for `seconds` (the raw hide under it shows) */
  liftPlate?(seconds: number): void;
  /** knock the head aside (side +1 its right), k 0..1 */
  knockHead?(side: number, k: number): void;
  readonly windLeft?: number;
  // ---- added round 5 (chimera fighting owner: R20 whip grapple). Optional. ----
  /** wrapped in CHIMERA's grapple cable: no attacks, no move of its own, no dive while > 0 (call each tick); a breach
   *  keeps rising */
  grapple?(seconds: number): void;
  /** dragged by the grapple cable: move (dx, dz) m and turn dyaw rad (hard ground does not stop it) */
  drag?(dx: number, dz: number, dyaw: number): void;
  /** the grapple reached it: 'up' = it is (now) above ground (a tell or a shallow dive is pulled up into a breach),
   *  'deep' = too deep to pull out */
  yank?(): 'up' | 'deep';
}

// ---------------------------------------------------------------------------------------------------------------
// The combine (baked plan) and CHIMERA
// ---------------------------------------------------------------------------------------------------------------
/** public/assets/play/chimera-plan.json (+ .bin), loaded by main.ts into ctx.plan. See the doc's Contracts. */
export interface BakedPlanHeader {
  version: number; combo: string; pace: string; source: string;
  total: number; rate: number; frames: number; stride: number; layout: string;
  keys: ModuleKey[];
  beats: { name: 'CALL' | 'CLUSTER' | 'BURST' | 'BUILD' | 'LOCK' | 'RISE'; start: number; end: number }[];
  riseAt: number;
  lockAt: Record<ModuleKey, number>;
  leaveAt: Record<ModuleKey, number>;
  stage: Record<ModuleKey, string>;
  stages: string[];
  order: ModuleKey[];
  unitOf: Record<ModuleKey, string>;
  units: { id: MachineId; core: ModuleKey; keys: ModuleKey[]; start: { pos: Vec3; yaw: number }; stage: { pos: Vec3; yaw: number }; driveT: [number, number]; lockT: number }[];
  checks?: { name: string; ok: boolean; value: string }[];
  // ---- added 28 Nov (Rulings of 28 Nov; bake version 2). Optional so a version-1 file still loads. ----
  /** build length in seconds (= total). Read this, never assume 25 s (R1) */
  duration?: number;
  /** each beat's start time by name */
  beatAt?: Partial<Record<'CALL' | 'CLUSTER' | 'BURST' | 'BUILD' | 'LOCK' | 'RISE', number>>;
  /** one entry per build stage, sorted by t: t = the stage's last lockAt; keys = the modules that lock in it. One tap
   *  ring per entry (R3 d) */
  stageLocks?: { stage: string; t: number; keys: ModuleKey[] }[];
  /** per module: its unit, launch time (leaves its vehicle), lock time (in its socket), stage (null for cores), piece size */
  modules?: Record<ModuleKey, { unit: MachineId; launch: number; lock: number; stage: string | null; size: Vec3 }>;
  /** the five machines' start poses in the site frame (pos m, yaw DEGREES), the same as units[].start */
  startPoses?: Record<MachineId, { pos: Vec3; yaw: number }>;
  /** the site frame is the beast frame: centre [0,0,0], yaw 0 */
  site?: { centre: Vec3; yaw: number; frame: string };
  /** largest horizontal distance from the site centre any module box corner reaches over the whole plan, plus 2 m */
  site_radius?: number;
  /** gun modules that give covering fire during the build (R3 a), read from src/sandbox/data.ts at bake time */
  gunKeys?: ModuleKey[];
  /** the bake's own R2 scan of the plan (120 Hz, oriented boxes, modules and ground only) */
  r2?: {
    hz: number;
    overlap: { limit: number; ok: boolean; pairs: number; worst: { pair: string; depth: number; at: number; from: number; to: number; samples: number }[] };
    sink: { limit: number; ok: boolean; depth: number; key: string; at: number };
    pop: { limit: number; ok: boolean; move: number; key: string; at: number; over: { key: ModuleKey; move: number; at: number }[] };
  } | null;
}
/** Plan header facts every owner may read (ctx.planInfo, built by main.ts from ctx.plan; safe defaults with no plan). */
export interface PlanInfo {
  /** build seconds (header.duration ?? header.total) */
  duration: number;
  beats: { name: string; t: number }[];
  /** one per tap ring, sorted by t */
  locks: { stage: string; t: number; keys: ModuleKey[] }[];
  /** site centre in the site frame ([0,0,0]) and the radius the build covers (m) */
  site: { centre: Vec3; radius: number };
  gunKeys: ModuleKey[];
  /** per-module launch / lock times */
  launchAt: Record<ModuleKey, number>;
  lockAt: Record<ModuleKey, number>;
  /** (added 28 Nov by the combine owner) set by createCombine when it retimes the baked plan to keep every module under
   *  1.2 m per 1/60 s (R2): every time in this object (duration, beats, locks, launchAt, lockAt) is then rewritten IN
   *  PLACE to build-clock seconds as played. baked = the file's duration, played = the build as it plays */
  retimed?: { baked: number; played: number };
}
export interface BakedPlan {
  header: BakedPlanHeader;
  /** frames x keys x stride floats: px py pz qx qy qz qw knee (beast/site frame) */
  data: Float32Array;
}

/** Where the combine is built and CHIMERA stands: ground point and heading (rad, 0 faces +Z). */
export interface Site { pos: THREE.Vector3; yaw: number }

export interface CombineLike {
  /** world start pose of each unit for this site (the game drives them there in the call phase) */
  startPose(id: MachineId, site: Site, outPos: THREE.Vector3): number /* yaw (rad) */;
  /** take the 35 modules and start playing the build at the site */
  start(site: Site): void;
  update(dt: number): void;
  /** seconds into the build, and 0..1 */
  readonly time: number;
  readonly duration: number;
  readonly progress: number;
  readonly done: boolean;
  readonly running: boolean;
  /** seconds until the next tap ring's lock (negative once passed; Infinity when none is left) */
  readonly nextTap: number;
  readonly perfects: number;
  /** a tap press (Enter or Space during the build); emits combine.tap */
  tap(): void;
  /** jump to the end (hold Enter 1 s) */
  skip(): void;
  /** stop, forget the build (modules stay where they are; the game calls machines.returnAll) */
  reset(): void;
  // ---- added 28 Nov (R3). Optional: callers must check they exist. ----
  /** R3 a: world muzzle point and unit aim direction of a gun module wherever it is (flight or docked); false when
   *  that module cannot fire now (not a gun, not in the build, or its muzzle faces away / is blocked) */
  gunMuzzle?(key: ModuleKey, outPos: THREE.Vector3, outDir: THREE.Vector3): boolean;
  /** R3 b: shell guard on/off (the two asp.wing modules flare; the combine owner animates it). Emits combine.guard */
  guard?(on: boolean): void;
  // ---- added 28 Nov by the combine owner. Optional. ----
  /** the next tap ring: seconds to its lock (as nextTap) and its world point in `out` (the centre of the modules that
   *  lock on it, in the finished beast); Infinity and `out` untouched when no ring is left */
  nextRing?(out: THREE.Vector3): number;
  /** build-clock seconds of each tap ring's lock, as played (after the combine's speed-limit retime), sorted */
  readonly ringTimes?: readonly number[];
  /** shell guard: true while the wings are flared, and seconds until K works again */
  readonly guarding?: boolean;
  readonly guardCd?: number;
}

export interface ChimeraInput { move: number; turn: number }
export interface ChimeraLike {
  /** beast root: origin on the ground at the centre of the four feet, faces +Z at yaw 0 */
  root: THREE.Group;
  readonly active: boolean;
  pos: THREE.Vector3;
  yaw: number;
  integrity: number;
  readonly maxIntegrity: number;
  /** take the 35 modules (from wherever they are) to their CHIMERA_V2 placements under root, root at the site */
  begin(site: Site): void;
  /** let go of the modules (the game then calls machines.returnAll) */
  end(): void;
  /** per tick while active: walk/turn from input, gait, attacks' animation */
  update(dt: number, input: ChimeraInput): void;
  headPos(out: THREE.Vector3): THREE.Vector3;
  /** cannons + mortars at a world point; false when not ready (2 shots/s). Emits chimera.fire. */
  fire(target: THREE.Vector3 | null): boolean;
  /** K: 2.5 s lunge at 20 m/s; false on cooldown. Emits chimera.charge. */
  charge(): boolean;
  readonly charging: boolean;
  readonly chargeCd: number;
  brace(on: boolean): void;
  readonly bracing: boolean;
  /** the breaker strike lunge toward a world point; returns seconds until the pulse lands. Emits strike.start. */
  strike(target: THREE.Vector3): number;
  readonly striking: boolean;
  reset(): void;
  // ---- added 29 Nov (chimera owner: R9). Optional. ----
  /** the named-group rig every animation goes through (a segmented model maps onto the same groups later) */
  readonly rig?: ChimeraRig;
  /** shell guard on/off (wings flare) */
  guard?(on: boolean): void;
  /** the hold: jaw clamped on a Ridgeback (head low, body braced); the slam throw and the hit flinch / knock-back */
  grip?(on: boolean): void;
  slam?(side: number): void;
  knock?(dx: number, dz: number, k: number): void;
  /** wrench pose kick (a timed press heaves the head) */
  wrench?(good: boolean): void;
  // ---- added R19 / R20 (cast=mil: the tail whip, the grapple line from the tail, claws, pounce). Optional. ----
  /** the same fighting moves as `moves` (ChimeraMoves) for whatever draws CHIMERA (the old model, the kit): the
   *  military game's whip, pounce, claws and line use them; `moves` stays the teen-model handle. With the old model the
   *  tail is the nine-arm fan: tailTip = the fan's outer rim, grapple() rears the fan over the back */
  readonly milMoves?: ChimeraMoves;
  // ---- added round 4 integrator (TEEN CHIMERA model). Optional. ----
  /** keep-off distance (m, centre to centre) for a Ridgeback; undefined = the old 19 m */
  readonly bodyR?: number;
  /** a named point of the drawn model in WORLD space ('podL' / 'podR' gun pods, 'mouth', 'eyeL' / 'eyeR', 'shell'
   *  (i: a spot on the shell), 'fan' (i: a boom tip), 'tail'); false when the model has no such point */
  fxPoint?(name: string, out: THREE.Vector3, i?: number): boolean;
  // ---- added round 5 (chimera fighting owner: R20, TEEN). Optional; only the teen model has them. ----
  readonly moves?: ChimeraMoves;
}
/** round 5 (R20, TEEN CHIMERA): the beast's fighting moves (poses and motion only; the game deals the damage) */
export interface ChimeraMoves {
  /** the tail whip: the beast hops and spins once (dir +1 counter-clockwise seen from above, -1 clockwise) with the
   *  dragon tail lashed out long; returns the seconds the whole move takes */
  whip(dir: number): number;
  readonly whipping: boolean;
  /** spin progress 0..1 while whipping (-1 otherwise) and the spin direction */
  readonly whipU: number;
  /** the tail's lashed-out reach from the root (m, horizontal) and its bearing offset from the facing at u = 0 (rad) */
  readonly whipReach: number;
  readonly whipBearing0: number;
  /** world point of the dragon tail's tip (its head) */
  tailTip(out: THREE.Vector3): THREE.Vector3;
  /** a leap: 'dash' (low, short) or 'pounce' (high, wings spread) to a world point over `dur` s, `h` m high */
  leap(kind: 'dash' | 'pounce', to: THREE.Vector3, dur: number, h: number): boolean;
  readonly airborne: boolean;
  /** called once on landing */
  onLand: ((kind: string, at: THREE.Vector3) => void) | null;
  /** the crane arm's dragon head (the grapple head) aims at a point: 'throw' rears and points, 'hold' keeps pointing,
   *  null rests */
  grapple(mode: 'throw' | 'hold' | null, at?: THREE.Vector3): void;
  /** world point of the crane arm's dragon head (where the grapple cable leaves) */
  craneTip(out: THREE.Vector3): THREE.Vector3;
  /** one front-leg claw swipe (side 0 = left, 1 = right), about 0.24 s; the rake lands at clawHitT */
  claw(side: number): void;
  readonly clawHitT: number;
  /** world point of a front claw (side 0 left, 1 right) */
  clawPoint(side: number, out: THREE.Vector3): THREE.Vector3;
  /** the two-claw finisher: rear up, both claws slam down; returns seconds until they land */
  finisher(): number;
  /** rooted (cannot walk, turns only) while true: the grapple hold */
  root(on: boolean, face?: THREE.Vector3): void;
}
/** chimera owner 29 Nov: the CHIMERA rig. Each is a THREE.Group with its pivot at its joint (rest rotation identity).
 *  root: ground origin between the feet, faces +Z. body rides root (bob, lean, lunge, crouch). Legs pivot at the hip
 *  (pitch about X then roll about Z). head pivots at the neck (yaw, pitch), jaw at its hinge (pitch). tail at its root
 *  (yaw). carapace L/R at each wing's inner edge (roll: flare). gunMounts: one group per gun at its rest centre (recoil
 *  moves it back along its own axis). */
export interface ChimeraRig {
  root: THREE.Group; body: THREE.Group; head: THREE.Group; jaw: THREE.Group; tail: THREE.Group;
  foreLegL: THREE.Group; foreLegR: THREE.Group; hindLegL: THREE.Group; hindLegR: THREE.Group;
  carapaceL: THREE.Group; carapaceR: THREE.Group; gunMounts: THREE.Group[];
}

// ---------------------------------------------------------------------------------------------------------------
// HUD, fx + camera
// ---------------------------------------------------------------------------------------------------------------
export interface HudLike {
  /** reads ctx.game.state each tick and draws it */
  update(dt: number): void;
  /** a short line in the middle for `seconds` ("Not yet", "Trench 3 of 4") */
  message(text: string, seconds?: number): void;
  /** big card (title + lines), null hides it */
  card(title: string | null, lines?: string[]): void;
  reset(): void;
}

export interface FxCamLike {
  /** gameplay chase camera behind an object (a unit root or the CHIMERA root) */
  chase(target: THREE.Object3D, kind?: 'vehicle' | 'chimera'): void;
  playCombine(site: Site, duration: number): void;
  playStrike(target: THREE.Vector3): void;
  playBreach(at: THREE.Vector3): void;
  playWin(at: THREE.Vector3): void;
  /** back to the chase camera */
  release(): void;
  /** per tick, after the game (sets ctx.camera) */
  update(dt: number): void;
  /** 'C' cycles the chase distance */
  cycle(): void;
  reset(): void;
  /** chimera owner 29 Nov (R9): the hold camera (close, side-on, both beasts in frame); null ends it */
  hold?(e: EmberLike | null): void;
  /** R16 (cutscene owner): the frozen-world transformation cutscene camera. kind 'chimera' (the build at the site,
   *  `duration` build-clock seconds) or 'titan' (around CHIMERA); hero() switches to the finished giant's hero shot */
  playCut?(kind: 'chimera' | 'titan', site: Site, duration: number): void;
  cutHero?(): void;
  // ---- added 29 Nov (round 3 integrator: the Grand Titan in the game) ----
  /** the chase camera for the 26 m Grand Titan (further back and higher, the pivot at its chest) */
  chaseTitan?(root: THREE.Object3D): void;
  // ---- added 30 Nov (round 4 combine owner: the simple teen CHIMERA combine and split, combine/teencut.ts) ----
  /** the teen combine ('combine': one sweeping orbit from high and wide to a low hero three-quarter, `duration` s, the
   *  beast at `beast` facing beast.yaw) or the split ('split': one wide front three-quarter shot; fromTitan: higher) */
  playTeenCut?(kind: 'combine' | 'split', beast: Site, duration: number, fromTitan?: boolean): void;
}

// ---------------------------------------------------------------------------------------------------------------
// Game
// ---------------------------------------------------------------------------------------------------------------
export type Phase = 'start' | 'approach' | 'fight' | 'call' | 'build' | 'chimera' | 'strike' | 'win' | 'lose';
export type GotoName = Phase | 'ready' | 'titan';

export interface PlayState {
  phase: Phase;
  /** seconds since the run started, and in this phase */
  time: number;
  phaseTime: number;
  active: MachineId;
  hp: Record<MachineId, number>;
  disabled: MachineId[];
  link: number;
  trench: number;
  ember: { state: EmberState; heat: number; coreOpen: number; mode: EmberMode; pos: [number, number, number] };
  chimera: { integrity: number; active: boolean };
  combine: { progress: number; perfects: number };
  prompt: string;
  result: 'none' | 'win' | 'lose';
  stats: { time: number; perfects: number; damageTaken: number };
  /** (horde owner, R15) wave, kills, live Embers, queued Embers, breather seconds left, best wave, CHIMERA charge */
  horde?: { wave: number; cleared: number; kills: number; alive: number; queue: number; breather: number; best: number; scuttlers: number; charge: number; splits: number };
  bot: boolean;
  paused: boolean;
}

export interface GameLike {
  readonly phase: Phase;
  readonly time: number;
  readonly phaseTime: number;
  active: MachineId;
  link: number;
  readonly state: PlayState;
  /** the build site (deck centre, facing +Z) */
  readonly site: Site;
  update(dt: number): void;
  goto(name: GotoName): void;
  restart(): void;
  bot(on: boolean): void;
  /** R16 (cutscene owner): true while a transformation cutscene plays: the world stands still (main.ts skips the slow-mo
   *  and hit-stop; the game advances only the cutscene) */
  readonly frozen?: boolean;
}

// ---------------------------------------------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------------------------------------------
export interface PlayCtx {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  /** src/fx effects (sparks, rings, dust, impact, dock, trails, post: letterbox, flash ...) */
  fx: Fx;
  /** src/camera shot director (cinematics, shake, hit-stop). main.ts multiplies the sim dt by its timeScale. */
  director: Director;
  audio: Audio;
  cue: CueSink;
  /** the run's seeded RNG; fork your own stream: ctx.rng.fork('ember') */
  rng: Rng;
  input: Input;
  events: EventBus;
  /** URL flags (see the doc): manual, w, h, dpr, seed, phase, bot, stubs ... */
  flags: URLSearchParams;
  /** the baked combine, or null if it failed to load (the combine then snaps the modules) */
  plan: BakedPlan | null;
  /** (added 28 Nov) the plan header facts: duration, beats, stage locks, site, gun keys. Always set by main.ts before
   *  the factories run (safe defaults when plan is null). Read times from here, never hard-code 25 s */
  planInfo: PlanInfo;
  /** public/assets/play/manifest.json (real models), {} when missing */
  manifest: { machines?: Partial<Record<MachineId, { file: string }>>; ember?: { ridgeback?: { file: string } };
    /** R4 (29 Nov, machines owner): the WHOLE Tripo model shown in the vehicle phase, e.g. "kitsune-whole.glb" */
    whole?: Partial<Record<MachineId, { file: string }>> };
  /** simulation time (s), advanced by main.ts */
  time: number;
  level: LevelLike;
  machines: MachinesLike;
  ember: EmberLike;
  chimera: ChimeraLike;
  combine: CombineLike;
  hud: HudLike;
  fxcam: FxCamLike;
  game: GameLike;
}

// ---------------------------------------------------------------------------------------------------------------
// Weapons (added 29 Nov, round 2, weapons owner: R5 and R14). The module is src/play/weapons (createWeapons).
// ---------------------------------------------------------------------------------------------------------------
/** one per row of the R5 table plus CHIMERA's set (R9): gunpod and lance; 'rocket' is one nine-tail rocket */
export type WeaponKind =
  | 'autocannon' | 'rocket' | 'salvo' | 'mortar' | 'ram' | 'crusher' | 'hook' | 'chin' | 'drones' | 'bowcannon' | 'drum'
  | 'gunpod' | 'lance'
  // (29 Nov, standing forms owner: R13) the standing forms' alternate attacks and the shared melee contact
  | 'tailshot' | 'shotgun' | 'rubble' | 'mine' | 'claw';
/** what a shot landed on (R11: hits are judged where they land) */
export type WeaponHitWhat = 'core' | 'plate' | 'body' | 'ground' | 'prop' | 'nothing';

// ---------------------------------------------------------------------------------------------------------------
// Controls, aim and sights (added 29 Nov, round 2, controls owner: R6 and R11). Modules: src/play/input (createControls,
// aim.ts), src/play/fxcam/cam.ts (writes the camera ray), src/play/ui/sights.ts (SIGHTS table, drawing).
// ---------------------------------------------------------------------------------------------------------------
/** the device used last (HUD prompts show key names or pad glyphs) */
export type InputDevice = 'keys' | 'pad';
/** one button-like action of the unified action state (keyboard, mouse, gamepad, bot and __play.keys all feed it) */
export type ControlAction =
  | 'fire' | 'special' | 'grab' | 'brace' | 'hop' | 'call' | 'next' | 'prev' | 'form' | 'lock' | 'pause'
  // (29 Nov, horde owner) next / previous target Ember: Tab, D-pad right / left
  | 'tnext' | 'tprev'
  // (R19, cast=mil) dash / side-step for standing forms, the pounce for CHIMERA: X, D-pad down
  | 'dash';
/** the unified action state (ctx.controls). Sampled once per tick by the game (after the bot), read anywhere. */
export interface ControlsLike {
  /** move vector, camera relative: x right, y forward, length 0..1 (dead zone applied) */
  readonly moveX: number;
  readonly moveY: number;
  /** look / aim delta this tick, radians (mouse under pointer lock or the right stick; + = right / up) */
  readonly lookX: number;
  readonly lookY: number;
  readonly device: InputDevice;
  /** a pad is connected now */
  readonly padConnected: boolean;
  down(a: ControlAction): boolean;
  /** pressed since the last tick (edge) */
  hit(a: ControlAction): boolean;
  /** seconds held */
  held(a: ControlAction): number;
  /** game: read the devices for this tick (call after the bot wrote its keys) */
  sample(dt: number): void;
  /** main.ts: after the tick (clears edges and look deltas) */
  endTick(dt: number): void;
  /** bot / tests: an analog move in WORLD terms (x, z; length 0..1), turned into the camera-relative move this tick */
  moveWorld(x: number, z: number): void;
  /** bot / tests: point the sight at a world point this tick (the camera turns the look onto it) */
  lookAt(p: THREE.Vector3): void;
  /** the lookAt request of this tick, or null */
  readonly lookTarget: THREE.Vector3 | null;
  /** rumble on the pad if it supports it (0..1 strength, seconds) */
  rumble(strong: number, weak: number, seconds: number): void;
}
/** what the sight is over (R11); 'plate' = the spine plates on the Ridgeback's back */
export type AimHitKind = 'core' | 'plate' | 'body' | 'ground' | 'nothing';
/** which sight a weapon uses (ui/sights.ts draws one per kind) */
export type SightKind = 'cross' | 'lockbox' | 'ring' | 'ladder' | 'line' | 'arc' | 'none';
/** an arcing weapon's predicted flight for the current aim (game shots: horizontal speed + gravity onto the point) */
export interface AimArc {
  valid: boolean;
  /** launch point (the muzzle), launch velocity (m/s), gravity (m/s^2, down) */
  from: THREE.Vector3;
  vel: THREE.Vector3;
  gravity: number;
  /** where it lands and after how long (s) */
  landing: THREE.Vector3;
  time: number;
  /** the muzzle speed this arc was solved for (m/s) */
  speed: number;
}
/** the player's aim, published on ctx.aim every tick (R11). The camera writes origin/dir/yaw/pitch (no shake); the
 *  game resolves the rest at the start of its tick. The player's weapons fire at `point`, at any distance. */
export interface AimState {
  /** camera ray (screen centre = where the sight is drawn) */
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  /** camera orbit yaw (rad, 0 looks along +Z, same convention as unit yaw) and pitch (rad, + up) */
  yaw: number;
  pitch: number;
  /** the world point under the sight, what it is, and its distance from the ray origin (m) */
  point: THREE.Vector3;
  hit: AimHitKind;
  distance: number;
  /** the player's muzzle (vehicle main weapon, or CHIMERA's head) and the distance from it to `point` (m) */
  muzzle: THREE.Vector3;
  range: number;
  /** the current weapon (the game picks it from MACHINE_WEAPONS in ui/sights.ts; a weapons module may write
   *  `weaponOverride` to replace it), its sight, and the secondary weapon (the special) with its sight */
  weapon: WeaponKind | '';
  sight: SightKind;
  weapon2: WeaponKind | '';
  sight2: SightKind;
  weaponOverride: WeaponKind | '';
  /** spread ring (rad, half angle): grows while firing, settles */
  spread: number;
  /** rocket lock (R11): t 0..1 the box closing on the Ridgeback, then `count` rockets locked (one diamond each) */
  lock: { t: number; count: number; max: number; on: boolean };
  /** the arc of the current (or secondary) arcing weapon for its muzzle speed */
  arc: AimArc;
  /** bow cannon lead: the target's velocity (m/s) and where to aim so the shell meets it (valid when it moves) */
  targetVel: THREE.Vector3;
  lead: THREE.Vector3;
  leadValid: boolean;
  /** hook line: cable reach (m) and whether the spot under the sight will hold */
  reach: number;
  holds: boolean;
  /** camera lock-on on the Ridgeback (R3 / middle mouse / T) */
  lockOn: boolean;
  /** (horde owner) slot of the Ember under the sight this tick, -1 for none */
  emberSlot?: number;
}
/** (29 Nov, controls owner) the HUD's late pass: main.ts calls it AFTER fxcam.update (sights project with the live camera) */
export interface HudLike {
  late?(dt: number): void;
  /** (29 Nov, fight integrator, R7) a damage number on the Ridgeback in the dealing machine's colour */
  damageNumber?(at: THREE.Vector3, amount: number, from: string): void;
  /** (29 Nov, horde owner) a big centred banner for `seconds` (WAVE 3, FIRST KILL) */
  banner?(title: string, sub: string, seconds: number): void;
  /** (R16, cutscene owner) the giant's name card (CHIMERA, GRAND TITAN) for `seconds` */
  nameCard?(title: string, sub: string, seconds: number): void;
  /** (R17, kid-friendly owner, TEEN) a tutorial card: one short sentence with the button glyph for `action` */
  tip?(text: string, action: string, seconds?: number): void;
}
/** (29 Nov, controls owner) optional members on the context, set by main.ts before any factory runs */
export interface PlayCtx {
  controls?: ControlsLike;
  aim?: AimState;
}

// ---------------------------------------------------------------------------------------------------------------
// (29 Nov, horde owner, R15) several Embers at once. All optional / additive.
// ---------------------------------------------------------------------------------------------------------------
/** per-Ember tuning for a wave (multipliers on the Ridgeback's base numbers) */
export interface EmberTune {
  /** burrow speed and surface walk x */
  speed: number;
  /** tell and slam wind-up x (smaller = shorter tells) */
  tells: number;
  /** attack damage x */
  damage: number;
  /** extra heat at spawn (0..100) */
  heat: number;
  /** hunts the squad (wave 2+) instead of feeding at the rail yard first */
  hunt?: boolean;
}
export interface EmberLike {
  /** slot index in the horde (0..2) */
  readonly slot?: number;
  /** false while the slot is free (never spawned, or dead and turned into a wreck) */
  readonly spawned?: boolean;
  /** bring this slot up as a new Ridgeback: burrowed at `at`, with `coreMax` core health and the wave's tuning */
  spawn?(at: THREE.Vector3, coreMax: number, tune: EmberTune, kind?: string): void;
  /** the weapons target id for this Ember */
  readonly targetId?: string;
  /** free the slot at once (no wreck, no death): tests and the wave=N flag */
  despawn?(): void;
  // ---- added round 6 (monster kinds, TEEN only; cast=mil is always 'ridgeback'). Optional. ----
  /** 'ridgeback' | 'dasher' | 'stomper' | 'spitter' | 'boss' (ember/kinds.ts) */
  readonly kind?: string;
  /** the kind's name for the player ('Ridgeback', 'Dasher', ..., 'King Crag') */
  readonly kindName?: string;
  /** uniform size of the body (root scale; 1 = the Ridgeback) */
  readonly size?: number;
  /** the boss's phase: 0 above 66 % health, 1 above 33 %, 2 below */
  readonly bossPhase?: number;
}
/** the horde: the live Ember slots, the player's focus, wrecks and the Scuttler swarm */
export interface HordeLike {
  readonly list: EmberLike[];
  /** the Ember the HUD panel, lock-on and markers follow (always an object; may be dead) */
  readonly focus: EmberLike;
  /** focus another live Ember (+1 / -1); returns true when it changed */
  cycle(step: number, from: THREE.Vector3): boolean;
  /** re-pick the focus when it is dead (nearest live one to `from`) */
  refocus(from: THREE.Vector3): void;
  /** live (spawned, not dead) Embers */
  alive(): number;
  /** wrecks on the field: centre, yaw, half length (m) */
  readonly wrecks: { x: number; z: number; yaw: number; on: boolean; sink: number }[];
  readonly swarm: SwarmLike;
  update(dt: number, t: number): void;
  reset(): void;
}
/** (R15) the Scuttler swarm: car-sized slag crawlers, one instanced mesh, die to any hit */
export interface SwarmLike {
  readonly alive: number;
  spawn(n: number, at: THREE.Vector3): void;
  /** kill every crawler within r of at; returns how many died */
  blast(at: THREE.Vector3, r: number): number;
  /** centre of the live crawlers; false when none */
  centroid(out: THREE.Vector3): boolean;
  /** nearest live crawler to p within r (writes it); false when none */
  nearest(p: THREE.Vector3, r: number, out: THREE.Vector3): boolean;
  /** set by the game: a crawler bites machine id */
  onBite?: (id: MachineId, dmg: number, at: THREE.Vector3) => void;
  update(dt: number): void;
  reset(): void;
  /** round 3 integrator: move every crawler within r of at out to the ring's edge (a cutscene forms a giant there);
   *  returns how many moved */
  clearArea?(at: THREE.Vector3, r: number): number;
  /** R20 (cast=mil): CHIMERA's grapple line caught the crawlers within r of `at`: they fly on an arc to `to` over
   *  `seconds` and are crushed there; returns how many were caught */
  reel?(at: THREE.Vector3, r: number, to: THREE.Vector3, seconds: number): number;
}
export interface PlayCtx {
  embers?: EmberLike[];
  horde?: HordeLike;
  swarm?: SwarmLike;
}
