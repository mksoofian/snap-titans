/**
 * The play event bus (ctx.events). Gameplay owners only EMIT; the fx + camera + audio owner listens and makes every
 * effect, sound and camera move from these. The game also listens to ember.breach / ember.slam to apply damage.
 *   ctx.events.on('hit', (e) => fx.sparks(e.at, ...));   ctx.events.emit('hit', { from: 'KITSUNE', at, amount: 6 });
 * Positions in payloads are the emitter's own vectors: COPY them if you keep them past the handler.
 * Only ADD event names here (shared file). Emitters are listed in the doc's Contracts section.
 */
import type * as THREE from 'three';
import type { EmberState, MachineId, ModuleKey, Phase, TrenchSide, WeaponHitWhat, WeaponKind } from './types';

type Who = MachineId | 'CHIMERA';

export interface PlayEvents {
  /** game: a new phase */
  phase: { phase: Phase; prev: Phase };
  /** game: the player switched machine */
  switch: { id: MachineId; prev: MachineId };
  /** game: a vehicle weapon shot (J). power 0..1 (Aspidochelone heavy ~1, chin gun ~0.3) */
  fire: { from: MachineId; at: THREE.Vector3; to: THREE.Vector3; power: number };
  /** game: a shot or attack landed on the Ridgeback */
  hit: { from: Who; at: THREE.Vector3; amount: number; core: boolean };
  /** game: a machine or CHIMERA took damage */
  damage: { to: Who; at: THREE.Vector3; amount: number; hp: number };
  /** game: a machine reached 0 HP */
  disabled: { id: MachineId; at: THREE.Vector3 };
  /** game: Phoenix drones healed / revived */
  repair: { from: MachineId; to: MachineId; at: THREE.Vector3; revived: boolean };
  /** game: a K special fired. kind: salvo | dig | ram | hook | drones | shell */
  special: { id: MachineId; kind: string; at: THREE.Vector3; to?: THREE.Vector3 };
  /** level: digging this tick (emitted at most 4 times a second per segment) */
  'trench.dig': { side: TrenchSide; at: THREE.Vector3; progress: number };
  /** level: a segment finished */
  'trench.done': { side: TrenchSide; at: THREE.Vector3; count: number };
  /** game: the LINK meter is full */
  'link.full': { link: number };
  /** ember: state change */
  'ember.state': { state: EmberState; prev: EmberState; at: THREE.Vector3 };
  /** ember: a tremor pulse along the burrow line (about every 0.4 s while burrowed) */
  'ember.tremor': { at: THREE.Vector3; heat: number };
  /** ember: a tell. kind 'breach' (ground bulge, 1.6 s) or 'slam' (spine plates up, 1.4 s) */
  'ember.tell': { kind: 'breach' | 'slam'; at: THREE.Vector3; seconds: number; slot?: number; attack?: 'slam' | 'sweep' | 'throw' | 'breach'; /** round 6: the ground ring's radius (a kind's own attack size) */ radius?: number };
  /** (R15 horde) ember: flings a slab of slag and wreckage at a machine (the game fires it through the weapons) */
  'ember.throw': { from: THREE.Vector3; to: THREE.Vector3; damage: number };
  /** round 6 (TEEN): a Spitter's / the boss's glowing blob lands on its marked circle (the game applies the damage) */
  'ember.spit': { at: THREE.Vector3; radius: number; damage: number; slot?: number };
  /** (R15 horde) the wave flow: a wave starts (banner), is cleared, or the breather begins */
  'horde.wave': { wave: number; kind: 'start' | 'clear' | 'breather'; embers: number; scuttlers: number };
  /** (R15 horde) a Scuttler bit a machine / died */
  'swarm.die': { at: THREE.Vector3; n: number };
  /** ember: bursts up. damage 0 in build mode. The game applies damage from this. */
  'ember.breach': { at: THREE.Vector3; radius: number; damage: number; slot?: number };
  /** ember: ridge slam. damage 0 in build mode (the berm). The game applies damage from this. */
  'ember.slam': { at: THREE.Vector3; radius: number; damage: number; berm: boolean; slot?: number; attack?: 'slam' | 'sweep' };
  /** ember: core opened or shut */
  'ember.core': { open: boolean; at: THREE.Vector3; seconds: number };
  /** ember: heat crossed a band (0 cold, 1 warm, 2 hot) */
  'ember.heat': { heat: number; band: number };
  /** ember: killed by the breaker strike */
  'ember.death': { at: THREE.Vector3 };
  /** game: Enter pressed with the call unlocked */
  'combine.call': { site: THREE.Vector3 };
  /** game: one consent key turned (5 in 2 s) */
  'combine.key': { id: MachineId; index: number };
  /** combine: a beat starts (CALL CLUSTER BURST BUILD LOCK RISE) */
  'combine.beat': { name: string; t: number };
  /** combine: a module leaves its vehicle */
  'combine.launch': { key: ModuleKey; at: THREE.Vector3 };
  /** combine: a module reaches its socket. perfect when tapped on time (stage locks only) */
  'combine.lock': { key: ModuleKey; at: THREE.Vector3; stage: string; perfect: boolean; /** (optional, combine owner) the module's largest side, m */ size?: number; /** (optional) this lock is a tap ring's lock */ ring?: boolean };
  /** combine: a build stage is complete (one tap ring each) */
  'combine.stage': { stage: string; index: number; at: THREE.Vector3; perfect: boolean };
  /** combine: a tap press. offset = seconds from the nearest ring's lock (negative = early) */
  'combine.tap': { offset: number; perfect: boolean };
  /** combine: the build is finished (or skipped) */
  'combine.done': { skipped: boolean; perfects: number };
  /** chimera: a foot lands */
  'chimera.step': { foot: ModuleKey; at: THREE.Vector3 };
  /** chimera: a volley */
  'chimera.fire': { at: THREE.Vector3; to: THREE.Vector3 };
  /** chimera: charge starts */
  'chimera.charge': { at: THREE.Vector3; dir: THREE.Vector3 };
  /** game: the charge bit the Ridgeback (pinned 3 s, core forced open 4 s) */
  'chimera.pin': { at: THREE.Vector3 };
  /** chimera: brace on / off */
  'chimera.brace': { on: boolean; at: THREE.Vector3 };
  /** chimera: the breaker strike starts (lunge) */
  'strike.start': { at: THREE.Vector3; to: THREE.Vector3 };
  /** game: one of the five bank pulses (index 0..4, one note each) */
  'strike.pulse': { index: number; at: THREE.Vector3 };
  /** game: the core cracks */
  'strike.hit': { at: THREE.Vector3 };
  /** game: Enter at the wrong time ("Not yet") */
  'strike.miss': { reason: string };
  win: { time: number; perfects: number; damageTaken: number };
  lose: { reason: string };
  /** game/hud: ui sound moments. kind: tick | select | ready | perfect | buzz | pause */
  ui: { kind: string };
  // ---- added 28 Nov (Rulings of 28 Nov, R1 and R3) ----
  /** game: a gun module fired covering fire during the build (hold J). from = its muzzle, to = the aim point;
   *  hit = it landed on the Ridgeback (counts at 60 % damage); perfect = inside a Perfect tap's 2 s double damage */
  'combine.cover': { key: ModuleKey; from: THREE.Vector3; to: THREE.Vector3; hit: boolean; amount: number; perfect: boolean };
  /** game/combine: shell guard on or off (K during the build; 3 s on, 6 s cooldown, damage to the forming beast halved) */
  'combine.guard': { on: boolean; at: THREE.Vector3; cooldown: number };
  /** ember: a tell or attack was cancelled (12+ covering-fire hits during a tell): the Ridgeback staggers */
  'ember.stagger': { at: THREE.Vector3; hits: number };
  /** game: the call boost (R1 b): at the call every machine gets a boost toward its start pose */
  'call.boost': { id: MachineId; from: THREE.Vector3; to: THREE.Vector3; seconds: number };
  /** combine (added 28 Nov): a tap ring opens `lead` seconds before its lock; at = the ring's world point (the centre of
   *  the modules that lock on it). index 0.. in build order */
  'combine.ring': { index: number; stage: string; at: THREE.Vector3; lead: number };
  /** machines (added 28 Nov): a disabled machine smokes; emitted about 3 times a second while it is disabled and in its
   *  vehicle. at = a point on top of its core (world); k 0..1 how far it has sagged. The fx owner draws the smoke */
  'machine.smoke': { id: MachineId; at: THREE.Vector3; k: number };
  /** (R13, standing forms owner) a form change: start (flash), clank (a module seats), end; and a footfall */
  'machine.form': { id: MachineId; at: THREE.Vector3; stand: boolean; beat: 'start' | 'clank' | 'end' | 'step' | 'swap'; k: number };
  // ---- added 29 Nov (round 2, weapons owner: R5, R14). Emitted by src/play/weapons. owner = a machine id, 'CHIMERA',
  //      or any id string the caller passed to fire(). cue = a sound slot name for the audio owner (no audio is built) ----
  /** weapons: a shot left the muzzle (one per projectile; a salvo emits nine). recoil 0..1 (bow cannon 1: the hull rocks) */
  'weapon.fire': { kind: WeaponKind; owner: string; at: THREE.Vector3; dir: THREE.Vector3; recoil: number; cue: string };
  /** weapons: a shot, blast, clamp, ram or beam landed. target = the WeaponTarget id or null. impulse = world N*s push */
  'weapon.hit': { kind: WeaponKind; owner: string; at: THREE.Vector3; normal: THREE.Vector3; what: WeaponHitWhat; target: string | null; damage: number; impulse: THREE.Vector3; explosive: boolean; radius: number; cue: string };
  /** weapons: the harpoon lodged, missed (out of cable), was released or snapped (release(id, true)) */
  'weapon.hook': { owner: string; id: number; state: 'lodged' | 'missed' | 'released' | 'snapped'; at: THREE.Vector3; what: WeaponHitWhat; target: string | null };
  /** weapons: Phoenix repair drones reached the target or got home */
  'weapon.drones': { owner: string; state: 'arrive' | 'home'; at: THREE.Vector3 };
  /** weapons -> camera owner: shake request, amount already scaled by distance to the listener (0..1.5) */
  'cam.shake': { amount: number; at: THREE.Vector3; distance: number };
  /** weapons -> camera owner: freeze the sim for `frames` frames (2..4) on a heavy solid hit */
  'cam.hitstop': { frames: number; at: THREE.Vector3 };
  /** fight integrator 29 Nov (R12): the Ridgeback lost its footing (seconds lying, side it rolled to) */
  'ember.topple': { at: THREE.Vector3; seconds: number; side: number };
  /** fight integrator 29 Nov (R7): a squad machine's live state word changed or it landed a hit */
  'squad.word': { id: string; word: string };
  // ---- chimera owner 29 Nov (R9): the grapple, the brace counter, the shell guard, the weapon row ----
  /** CHIMERA pinned a Ridgeback under its paws (a hold starts; R20: no jaw) / let go (why: let | slam | broke | strike | dead | split) */
  'chimera.grab': { at: THREE.Vector3; slot: number };
  'chimera.release': { at: THREE.Vector3; slot: number; why: string };
  /** a wrench press on the ring: good or not; open = this press forced the core open (or kept it open) */
  'chimera.wrench': { at: THREE.Vector3; good: boolean; open: boolean };
  /** a buck in the hold: the Ridgeback heaves (dir L R U D); answered true / false when it resolves */
  'chimera.buck': { at: THREE.Vector3; dir: string; answered: boolean | null };
  /** CHIMERA slammed the held Ridgeback down at `at`; hits = other Embers caught in the blast */
  'chimera.slam': { at: THREE.Vector3; slot: number; hits: number };
  /** a perfect brace: no knock-back, the attacker staggered, a free whip + pull (R20) */
  'chimera.counter': { at: THREE.Vector3; slot: number };
  /** CHIMERA was thrown / knocked back (break-free counter, an unbraced hit) */
  'chimera.thrown': { at: THREE.Vector3; amount: number };
  /** the shell guard (R9): the wings flare, damage halved while on */
  'chimera.guard': { on: boolean; at: THREE.Vector3 };
  /** the weapon row: the selected slot changed */
  'chimera.weapon': { slot: number; id: string };
  // ---- R19 / R20 (cast=mil): CHIMERA's melee and the dashes ----
  /** the tail whip: the spin starts (hits = Embers struck, added when it lands at mid-spin; tip = fan tip) */
  'chimera.whip': { at: THREE.Vector3; hits: number; free: boolean };
  /** the grapple line: stage 'throw' (from the fan tip to `to`), 'wrap' (it caught), 'reel' (arrived at the feet),
   *  'miss'; scuttler = it caught Scuttlers, not a Ridgeback */
  'chimera.pull': { at: THREE.Vector3; to: THREE.Vector3; stage: 'throw' | 'wrap' | 'reel' | 'miss'; scuttler: boolean };
  /** one claw swipe landed (or missed: hit false): side +1 left paw, -1 right; combo count; finisher every 5th */
  'chimera.claw': { at: THREE.Vector3; side: number; combo: number; finisher: boolean; hit: boolean };
  /** the pounce dash: 'leap' at the start, 'land' on landing */
  'chimera.pounce': { at: THREE.Vector3; stage: 'leap' | 'land' };
  /** a standing machine dashed / side-stepped (dodged = a hit it slipped while dashing) */
  'machine.dash': { id: MachineId; at: THREE.Vector3; dx: number; dz: number; dodged: boolean };
  // ---- R16 transformation cutscene (cutscene owner 29 Nov, TEEN cast). The world stands still while it plays ----
  /** a frozen-world cutscene starts: kind 'chimera' (the five combine) or 'titan' (CHIMERA becomes the Grand Titan) */
  'cut.start': { kind: string; at: THREE.Vector3 };
  /** the finished giant's hero pose (name card time) */
  'cut.hero': { kind: string; at: THREE.Vector3 };
  /** the cutscene is over (skipped = a press cut it short); the world runs again */
  'cut.end': { kind: string; skipped: boolean; seconds: number };
}
export type PlayEventName = keyof PlayEvents;
type Handler<K extends PlayEventName> = (e: PlayEvents[K]) => void;

export class EventBus {
  private map = new Map<PlayEventName, Handler<PlayEventName>[]>();
  /** the last 256 emits (name and sim time) for tests: __play.events() */
  readonly log: { t: number; name: PlayEventName }[] = [];
  /** set by main.ts each tick */
  now = 0;
  on<K extends PlayEventName>(name: K, fn: Handler<K>): () => void {
    const list = this.map.get(name) ?? [];
    list.push(fn as unknown as Handler<PlayEventName>);
    this.map.set(name, list);
    return () => this.off(name, fn);
  }
  off<K extends PlayEventName>(name: K, fn: Handler<K>): void {
    const list = this.map.get(name);
    if (!list) return;
    const i = list.indexOf(fn as unknown as Handler<PlayEventName>);
    if (i >= 0) list.splice(i, 1);
  }
  emit<K extends PlayEventName>(name: K, e: PlayEvents[K]): void {
    if (this.log.length >= 256) this.log.shift();
    this.log.push({ t: this.now, name });
    const list = this.map.get(name);
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      try { (list[i] as unknown as Handler<K>)(e); } catch (err) { console.warn(`[events] ${name} handler threw`, err); }
    }
  }
}
