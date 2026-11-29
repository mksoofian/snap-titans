/**
 * Snap Titans: shared contracts. Every module imports ids, colours, the Titan frame and the Rig interface from
 * here. Do not invent parallel constants in other files. Read ARCHITECTURE.md first.
 */
import * as THREE from 'three';

export type MachineId = 'tremor' | 'torrent' | 'gantry' | 'darter' | 'fathom';
export type SlotId = 'legs' | 'core' | 'armR' | 'armL' | 'crest';
export const MACHINES: readonly MachineId[] = ['tremor', 'torrent', 'gantry', 'darter', 'fathom'];
export const SLOTS: readonly SlotId[] = ['legs', 'core', 'armR', 'armL', 'crest'];

/** The line-up built in this slice: which machine fills which slot. Dock order is the order of this list. */
export const VANGUARD: ReadonlyArray<{ slot: SlotId; machine: MachineId }> = [
  { slot: 'legs', machine: 'tremor' },
  { slot: 'core', machine: 'torrent' },
  { slot: 'armR', machine: 'gantry' },
  { slot: 'armL', machine: 'fathom' },
  { slot: 'crest', machine: 'darter' },
];

/** Colours. Armour paint per machine, shared frame colours, and the glow colour of each machine's lights. */
export const PAL = {
  paint: { tremor: 0xd8483e, torrent: 0x2742b8, gantry: 0xf0a818, darter: 0x5fbf93, fathom: 0x8440c0 } as Record<MachineId, number>,
  paintDark: { tremor: 0x9c2f2a, torrent: 0x1a2c82, gantry: 0xb87a0c, darter: 0x3d8a68, fathom: 0x5c2a8c } as Record<MachineId, number>,
  glow: { tremor: 0xffb347, torrent: 0x9fd8ff, gantry: 0xffd866, darter: 0x66ffd9, fathom: 0xd9a6ff } as Record<MachineId, number>,
  gunmetal: 0x2b2f3a,
  steel: 0x8b93a3,
  steelLight: 0xc3cad6,
  gold: 0xd9a441,
  goldHot: 0xffd97a,
  rubber: 0x17181d,
  cream: 0xf1e3cf,
  glass: 0x10202c,
  hazard: 0x1c1c1c,
} as const;

/**
 * World frame: metres, Y up, ground at y = 0. The boulevard runs along Z and the machines drive toward +Z.
 * +X is the sea side, -X the town side.
 *
 * Titan frame ("titan space"): origin on the ground between the feet, Y up, the Titan FACES +Z, so its RIGHT arm is
 * at -X and its LEFT arm at +X. A camera in front of it (looking toward -Z) sees the right arm on screen left.
 */
export const TITAN = {
  height: 30,
  /** Where a rig's root sits, in titan space, when it is docked in that slot (rotation identity). */
  anchor: {
    legs: new THREE.Vector3(0, 0, 0),
    core: new THREE.Vector3(0, 14, 0),
    armR: new THREE.Vector3(-7.6, 22.4, 0),
    armL: new THREE.Vector3(7.6, 22.4, 0),
    crest: new THREE.Vector3(0, 24.8, 0),
  } as Record<SlotId, THREE.Vector3>,
  /**
   * The box a folded shape must stay inside, relative to its own anchor, at rest (min, max). Neighbouring boxes only
   * touch at the sockets, so shapes built to these never intersect.
   */
  envelope: {
    legs: [new THREE.Vector3(-6.2, 0, -4.2), new THREE.Vector3(6.2, 14.2, 5.4)],
    core: [new THREE.Vector3(-6.3, -0.4, -4.2), new THREE.Vector3(6.3, 10.6, 4.4)],
    armR: [new THREE.Vector3(-4.6, -16, -3.2), new THREE.Vector3(1.3, 2.8, 3.2)],
    armL: [new THREE.Vector3(-1.3, -13.5, -3.4), new THREE.Vector3(4.8, 3, 3.4)],
    crest: [new THREE.Vector3(-8.5, -0.4, -6.5), new THREE.Vector3(8.5, 5.4, 2.6)],
  } as Record<SlotId, [THREE.Vector3, THREE.Vector3]>,
} as const;

/** Vehicle-mode footprint guide (facing +Z, origin on the ground under the centre). Length z, width x, height y. */
export const VEHICLE_SIZE: Record<MachineId, { l: number; w: number; h: number; hover: number }> = {
  tremor: { l: 15, w: 9, h: 7, hover: 0 },
  torrent: { l: 15, w: 6.5, h: 8, hover: 0 },
  gantry: { l: 11, w: 6, h: 19, hover: 0 },
  darter: { l: 12, w: 14, h: 4.5, hover: 9 },
  fathom: { l: 15, w: 11, h: 6.5, hover: 1.4 },
};

/** Every sound the game can ask for. The audio module must accept all of these names. */
export type SfxCue =
  | 'call' // SNAP pressed: short rising sting
  | 'engine' // short engine surge (one-shot)
  | 'thruster' // jet burst
  | 'whoosh' // something large passes the camera
  | 'servo' // motor whir (opts.dur, opts.pitch)
  | 'ratchet' // a run of mechanical clicks
  | 'hydraulic' // piston hiss
  | 'slide' // telescoping metal scrape
  | 'clank' // metal on metal (opts.size 0..1)
  | 'lock' // heavy locking ka-chunk at a dock
  | 'spark' // electric zap
  | 'steam' // vent burst
  | 'impact' // something huge hits the ground: slam with a sub boom (opts.size 0..1)
  | 'dockNote' // musical note for dock number opts.step 0..4: five docks build one chord
  | 'riser' // power-up rise (opts.dur)
  | 'surge' // energy sweep through the body
  | 'powerOn' // visor ignition
  | 'stab' // final hero chord with a long tail
  | 'footfall' // Titan step
  | 'strike' // Titan palm strike
  | 'blast.tremor' | 'blast.torrent' | 'blast.gantry' | 'blast.darter' | 'blast.fathom'
  | 'hit' // a blaster shot lands on the giant
  | 'giant.bell' // the giant rings
  | 'giant.groan'
  | 'ui.tick' | 'ui.perfect' | 'ui.ready' | 'ui.select'
  | 'scatter' // the Titan bursts back into five machines
  // ---- level 1 (play.html), driven by src/play/fxcam
  | 'pl.gun' | 'pl.mortar' | 'pl.grab' | 'pl.chin' | 'pl.cannon' // vehicle weapons (Kitsune, Behemoth, Ladon, Phoenix, Aspidochelone)
  | 'pl.missile' // one tail of the nine-tail salvo leaving the rack
  | 'pl.slag' // a shell lands on the Ridgeback's slag (opts.size)
  | 'pl.metal' // a machine takes damage (opts.size)
  | 'pl.down' // a machine is disabled
  | 'pl.tremor' // underground rumble (opts.size = closeness)
  | 'pl.breach' | 'pl.slam' // the Ridgeback bursts up / ridge-slams (opts.size)
  | 'pl.voice' // the Ridgeback's voice: rock and metal groan (opts.dur, opts.size)
  | 'pl.core' // core opens: a hot hum (opts.dur)
  | 'pl.dig' // trench digging scrape
  | 'pl.key' // a consent key turns (opts.step 0..4)
  | 'pl.launch' // a module leaves its vehicle
  | 'pl.step' | 'pl.charge' | 'pl.bite' // CHIMERA
  | 'pl.pulse' // breaker bank pulse (opts.step 0..4)
  | 'pl.crack' // the core cracks
  | 'pl.death' // the Ridgeback crumbles
  | 'pl.win' | 'pl.lose' | 'pl.buzz'
  | 'pl.drones' | 'pl.shell' | 'pl.hook';

export interface SfxOpts { gain?: number; pitch?: number; pan?: number; dur?: number; size?: number; step?: number; delay?: number }
/** Anything that plays sounds. The game calls this; tests pass a recorder. */
export type CueSink = (cue: SfxCue, opts?: SfxOpts) => void;

/** A sound or effect moment inside a machine's fold, at fold progress u (0..1). */
export interface FoldCue { u: number; cue: SfxCue; opts?: SfxOpts; /** part to take the world position from for sparks or steam */ part?: string; fx?: 'sparks' | 'steam' | 'flash' }

/**
 * A machine. Built once; the game moves `root` around and calls `drive` every frame in vehicle mode, or
 * `setFold` while it transforms. See ARCHITECTURE.md "Rig contract" for the rules.
 */
export interface Rig {
  readonly id: MachineId;
  /** Vehicle mode: origin on the ground under the centre (also for hovering machines: the body floats above its own origin), facing +Z. */
  readonly root: THREE.Group;
  /** Named moving parts and joints (see the joint names per slot in ARCHITECTURE.md). */
  readonly parts: Record<string, THREE.Object3D>;
  /** Slots this machine can fold into. This slice needs only the Vanguard slot. */
  readonly slots: readonly SlotId[];
  /** Vehicle-mode life: tracks and wheels turn with speed (m/s), rotors spin, bodies bob. t = seconds since start. */
  drive(dt: number, speed: number, t: number): void;
  /** Fold toward the dock shape for `slot`. u = 0 is the vehicle, u = 1 the finished shape. A pure function of u: any value, in any order. */
  setFold(slot: SlotId, u: number): void;
  /** Seconds the fold should take when played at normal speed (1.2 to 1.8). */
  foldDuration(slot: SlotId): number;
  /** Sounds and effects inside the fold, sorted by u. */
  foldCues(slot: SlotId): readonly FoldCue[];
  /** Lights: eyes, visor, sockets. k = 0 off, 1 full. */
  setGlow(k: number): void;
  /** Power-up sweep: k = 0 none, 1 the whole shape lit. The lit front travels up the docked shape (bottom to top). */
  setPower(k: number): void;
  /** Open or close a hand or claw if the docked shape has one (0 open flat, 1 closed). No-op otherwise. */
  setGrip(k: number): void;
  /** World position of a named part's origin (for effects). Falls back to the root. */
  worldPos(part: string, out: THREE.Vector3): THREE.Vector3;
}

export interface MachineDef { id: MachineId; create(): Rig }

/** The minimum the rest of the game may assume about the world. The world module's own class has more. */
export interface WorldLike {
  readonly group: THREE.Group;
  /** Half of the drivable width of the boulevard (machines are kept inside +-this on X). */
  readonly roadHalfWidth: number;
  update(dt: number, t: number, focus: THREE.Vector3): void;
  /** Something huge hit the ground here: parked cars hop, lamp posts shiver. power 0..1. */
  slam(at: THREE.Vector3, power: number): void;
  /** Assembly mood: 0 = normal dusk, 1 = the sky fully tinted for the sequence. */
  setMood(k: number): void;
}

/** The minimum the rest of the game may assume about the giant. */
export interface GiantLike {
  readonly group: THREE.Group;
  readonly name: string;
  readonly height: number;
  readonly radius: number;
  /** 1 = full health, 0 = beaten. */
  health01: number;
  update(dt: number, t: number): void;
  /** A shot or a strike landed. */
  hit(amount: number, at: THREE.Vector3): void;
  /** Where blasters should aim (world space). */
  aimPoint(out: THREE.Vector3): THREE.Vector3;
  /** Turn to watch a point (the Titan forming, for example). */
  lookAt(p: THREE.Vector3): void;
}

/** The minimum effects interface. The fx module's own class has more (trails, lens flares, post-processing). */
export interface FxLike {
  update(dt: number): void;
  sparks(at: THREE.Vector3, dir: THREE.Vector3, opts?: { count?: number; color?: number; speed?: number; life?: number; spread?: number }): void;
  /** Expanding ring. ground = true lays it flat on the road. */
  ring(at: THREE.Vector3, opts?: { radius?: number; color?: number; life?: number; ground?: boolean; width?: number }): void;
  dust(at: THREE.Vector3, opts?: { radius?: number; count?: number; life?: number }): void;
  /** Jagged electric arc between two points for a moment. */
  arc(a: THREE.Vector3, b: THREE.Vector3, opts?: { color?: number; life?: number; jitter?: number; width?: number }): void;
  steam(at: THREE.Vector3, dir: THREE.Vector3, opts?: { count?: number; life?: number; speed?: number }): void;
  /** Whole-screen flash, k 0..1. */
  flash(k: number, color?: number): void;
}

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Remap x from [a, b] to 0..1, clamped. The workhorse for staggering parts inside a fold. */
export const span = (x: number, a: number, b: number): number => clamp01((x - a) / (b - a));
