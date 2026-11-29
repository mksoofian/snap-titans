/**
 * The game shell: modes, the fixed-step simulation, drive mode, blasters, the SNAP meter and the hand-off to the
 * assembly sequence. See docs/game.md for the API and the hooks the sequence owner uses.
 */
import * as THREE from 'three';
import { MACHINES, PAL, VANGUARD, VEHICLE_SIZE, type CueSink, type FxLike, type GiantLike, type MachineId, type Rig, type SfxCue, type SfxOpts, type SlotId, type WorldLike } from '../core/types';
import type { Input } from '../core/input';
import type { Hud } from '../ui/hud';
import type { AudioApi, FxApi, TitanModule } from './modules';
import { Squad } from './squad';
import { ChaseCam } from './chase';
import { Blasters } from './blasters';

export type Mode = 'drive' | 'assembly' | 'titan';
export const STEP = 1 / 60;

/** What the sequence owner's createAssembly(ctx) receives. */
export interface AssemblyCtx {
  game: Game; scene: THREE.Scene; renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera;
  world: WorldLike; giant: GiantLike; fx: FxLike; fxApi: FxApi; audio: AudioApi; cue: CueSink; director: unknown;
  rigs: Record<MachineId, Rig>; slots: Record<MachineId, SlotId>; hud: Hud; input: Input;
}
/** What createAssembly(ctx) must return. Only `start` and `update` are required. */
export interface AssemblyLike {
  /** Called when SNAP is pressed (mode is already 'assembly'). info.lead is the machine the player drove. */
  start(info: { lead: MachineId; leadPos: THREE.Vector3; heading: number }): void;
  /** Called every tick in 'assembly' and 'titan' modes. Call ctx.game.endAssembly() when the Titan is formed. */
  update(dt: number, t: number): void;
  /** Enter in titan mode. Play the scatter, then call ctx.game.backToDrive(). Without it the game scatters instantly. */
  scatter?(): void;
  /** Optional hit-stop factor (0..1) applied to the rest of the simulation this tick. */
  timeScale?(): number;
}

/** Vehicle-space muzzle per machine (used when a rig has no 'muzzle' part). */
const MUZZLE: Record<MachineId, [number, number, number]> = {
  tremor: [0, 5.6, 6.5], torrent: [0, 6, 7.6], gantry: [0, 16, 5], darter: [0, VEHICLE_SIZE.darter.hover + 1.2, 6.5], fathom: [0, VEHICLE_SIZE.fathom.hover + 3.4, 7.8],
};
/** Wingman fire rhythm: seconds of trigger in each 3 s cycle (staggered by formation slot). */
const AI_WINDOW: Record<MachineId, number> = { tremor: 0.1, torrent: 1.1, gantry: 0.1, darter: 0.75, fathom: 0.1 };
const AI_RANGE = 340;
/** Wingmen join in only while the player is shooting (seconds after the last J). */
const AI_FOLLOW = 1.5;
/**
 * Damage and meter balance. Blaster amounts are points (1.2 Torrent beam tick ... 6 Gantry hook, 8 dash). In drive
 * mode a hit is weighted (the lead per machine, so every lead fills the meter at about the same pace; wingmen a
 * little), then turned into meter and giant health. One meter fill (about 13 s of active shooting) takes the giant to
 * roughly 50 %, and drive mode can never take it below DRIVE_FLOOR: the Titan finishes it.
 */
const LEAD_W: Record<MachineId, number> = { tremor: 0.55, torrent: 1.05, gantry: 1, darter: 0.68, fathom: 1 };
const WING_W = 0.15;
const SNAP_K = 0.011;
const DRIVE_DMG = SNAP_K * 0.5;
const DRIVE_FLOOR = 0.3;
/** Titan arm weapons (Gantry 6, Fathom 4 points per landed shot). The palm strike deals its own 0.12. */
const TITAN_DMG = 0.012;
/** The giant's bell telegraph: every BELL_EVERY s while the action is within BELL_RANGE m. */
const BELL_EVERY = 9;
const BELL_RANGE = 230;
/** Seconds after the giant falls in titan mode before it winds itself back up. */
const DOWN_HOLD = 8;

/** Extras the world's giant has beyond GiantLike (all optional so the stub giant still works). */
type GiantExtra = GiantLike & { reset?(instant?: boolean): void; ringBells?(dur?: number): number; onCue?: CueSink | null; readonly defeated?: boolean };

const _v = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _gp = new THREE.Vector3();

export interface GameOpts {
  scene: THREE.Scene; renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera;
  world: WorldLike; giant: GiantLike; audio: AudioApi; fxApi: FxApi; director: unknown; titan: TitanModule | null;
  rigs: Record<MachineId, Rig>; hud: Hud; input: Input;
}

export class Game {
  mode: Mode = 'drive';
  /** Simulation seconds since boot. */
  time = 0;
  /** SNAP meter 0..1. */
  snap = 0;
  /** Where the world should centre its detail (the lead in drive mode; the sequence may move it). */
  readonly focus = new THREE.Vector3();
  readonly squad: Squad;
  readonly chase: ChaseCam;
  readonly blasters: Blasters;
  readonly slots = {} as Record<MachineId, SlotId>;
  readonly cueLog: { t: number; cue: SfxCue }[] = [];
  /** Mode listeners: (next, prev). */
  readonly onMode: ((next: Mode, prev: Mode) => void)[] = [];
  private assembly: AssemblyLike | null = null;
  private assemblyPending = false;
  private muted = false;
  private readyCued = false;
  private dustT = 0;
  /** Seconds since the player last held J (wingmen follow the player's lead). */
  private sinceFire = 99;
  private bellT = 4;
  /** Game time the giant fell in titan mode (0 = standing). */
  private downAt = 0;
  readonly cue: CueSink;
  readonly fx: FxLike;

  constructor(readonly o: GameOpts) {
    for (const v of VANGUARD) this.slots[v.machine] = v.slot;
    for (const id of MACHINES) o.rigs[id].setFold(this.slots[id], 0);
    this.fx = o.fxApi.fx;
    this.cue = (cue, opts) => {
      this.cueLog.push({ t: +this.time.toFixed(3), cue });
      if (this.cueLog.length > 400) this.cueLog.splice(0, 100);
      o.audio.cue(cue, opts);
    };
    this.squad = new Squad(o.rigs);
    this.chase = new ChaseCam(o.camera);
    this.blasters = new Blasters(o.scene, (id, amount, at, primary) => this.landed(id, amount, at, primary), (id) => this.cue(`blast.${id}` as SfxCue, { gain: id === this.lead ? 1 : 0.45 }));
    this.squad.place(0, 0, o.world.roadHalfWidth, 0);
    o.hud.setMode('drive');
    o.hud.setActive(0);
    o.hud.setGiant(o.giant.name, o.giant.health01);
    // the giant's own sounds (hammer on the bells, the groan when it falls), panned by where it is on screen
    const G = o.giant as GiantExtra;
    if ('onCue' in G) G.onCue = (cue, opts) => {
      o.giant.aimPoint(_gp).project(o.camera);
      this.cue(cue, { ...opts, pan: THREE.MathUtils.clamp(_gp.x, -1, 1) * 0.8, gain: (opts?.gain ?? 1) * (cue === 'giant.bell' ? 0.5 : 1) });
    };
  }

  get lead(): MachineId { return this.squad.leader.id; }

  // ---------------------------------------------------------------- loop
  /** One fixed simulation step. */
  tick(dt = STEP): void {
    const o = this.o, I = o.input;
    this.time += dt;
    const t = this.time;
    if (I.hit('m')) { this.muted = !this.muted; o.audio.setMuted(this.muted); }
    let k = 1;
    if (this.mode === 'drive') this.tickDrive(dt, t);
    else {
      if (this.assembly) { this.assembly.update(dt, t); k = this.assembly.timeScale?.() ?? 1; }
      if (this.mode === 'titan' && I.hit('enter')) {
        if (this.assembly?.scatter) this.assembly.scatter(); else this.backToDrive();
      }
    }
    if (this.mode !== 'assembly') this.giantLoop(dt, t);
    // hit-stop: the sequence slows everything else for a few frames on each contact
    const sdt = dt * k;
    o.world.update(sdt, t, this.focus);
    o.giant.update(sdt, t);
    this.blasters.update(sdt, o.giant.aimPoint(_aim));
    this.fx.update(sdt);
    o.audio.update(dt);
    o.hud.setSnap(this.snap);
    o.hud.setGiant(o.giant.name, o.giant.health01);
    o.hud.update(dt);
    I.endTick(dt);
  }

  /** Draw one frame (post-processing if the fx module exists). */
  render(_dt = STEP): void {
    // post-processing kicks decay with simulation time, so a frame looks the same however often we render
    const d = Math.max(0, this.time - this.renderedAt);
    this.renderedAt = this.time;
    this.o.fxApi.render(d);
  }
  private renderedAt = 0;

  private tickDrive(dt: number, t: number): void {
    const o = this.o, I = o.input, S = this.squad;
    for (let i = 0; i < 5; i++) if (I.hit(String(i + 1)) && i !== S.lead) this.switchTo(i);
    if (I.hit('c')) this.chase.cycle();
    const strike = I.hit('k');
    S.update(dt, t, { throttle: I.axis('s', 'w'), steer: I.axis('d', 'a'), hop: I.hit('space'), dash: strike }, o.world.roadHalfWidth, o.giant.group.position, o.giant.radius);
    const L = S.leader;
    this.focus.set(L.pos.x, 0, L.pos.z);
    o.giant.lookAt(this.focus);
    if (strike) this.strike();
    if (I.hit('space')) this.cue('thruster', { gain: 0.5, pitch: 1.3 });

    // blasters: the player on J, the wingmen in a staggered rhythm while the giant is in range
    o.giant.aimPoint(_aim);
    const inRange = _gp.set(_aim.x, 0, _aim.z).distanceTo(this.focus) < AI_RANGE;
    this.sinceFire = I.down('j') ? 0 : this.sinceFire + dt;
    const follow = inRange && this.sinceFire < AI_FOLLOW;
    let k = 0;
    for (const u of S.units) {
      this.blasters.setOrigin(u.id, this.muzzle(u.rig, u.id, _v));
      let on: boolean;
      if (u === L) on = I.down('j');
      else { on = follow && ((t + k * 0.6) % 3) < AI_WINDOW[u.id]; k++; }
      this.blasters.setTrigger(u.id, on);
    }
    // the meter also creeps up on its own
    this.addSnap(dt * 0.01);
    if (this.snap >= 1 && !this.readyCued) { this.readyCued = true; this.cue('ui.ready'); }
    if (I.hit('enter') && this.snap >= 1) this.startAssembly();

    // dust from the ground machines at speed
    this.dustT -= dt;
    if (this.dustT <= 0) {
      this.dustT = 0.18;
      for (const u of S.units) if (u.hover === 0 && Math.abs(u.speed) > 9) {
        u.forward(_v);
        _gp.copy(u.pos).addScaledVector(_v, -VEHICLE_SIZE[u.id].l * 0.45);
        this.fx.dust(_gp, { radius: 2.5, count: 4, life: 0.8 });
      }
    }
    const gd = Math.hypot(L.pos.x - o.giant.group.position.x, L.pos.z - o.giant.group.position.z);
    this.chase.update(dt, L.rig.root.position, L.yaw, L.speed, L.hover, THREE.MathUtils.clamp((110 - gd) / 50, 0, 1));
    this.markGiant();
  }

  /** While the giant is far away, a marker over its head (clamped to the screen edge) says where the fight is. */
  private markGiant(): void {
    const o = this.o, gp = o.giant.group.position;
    const d = Math.hypot(gp.x - this.focus.x, gp.z - this.focus.z);
    if (d < 130) { o.hud.setMarker(false); return; }
    _gp.set(gp.x, gp.y + o.giant.height + 2, gp.z).project(o.camera);
    const c = o.renderer.domElement, w = c.clientWidth, h = c.clientHeight;
    if (_gp.z > 1) { o.hud.setMarker(false); return; }
    const x = THREE.MathUtils.clamp((_gp.x * 0.5 + 0.5) * w, 40, w - 40);
    const y = THREE.MathUtils.clamp((-_gp.y * 0.5 + 0.5) * h, 70, h * 0.6);
    o.hud.setMarker(true, x, y, d);
  }

  // ---------------------------------------------------------------- actions
  switchTo(i: number): void {
    if (i === this.squad.lead || i < 0 || i > 4) return;
    this.squad.setLead(i);
    this.o.hud.setActive(i);
    this.cue('ui.select');
  }

  private strike(): void {
    const L = this.squad.leader;
    this.cue('engine', { gain: 0.9 });
    L.forward(_v);
    _gp.copy(L.pos).addScaledVector(_v, -6);
    this.fx.dust(_gp, { radius: 4, count: 10, life: 0.9 });
    const g = this.o.giant;
    if (Math.hypot(L.pos.x - g.group.position.x, L.pos.z - g.group.position.z) < g.radius + 34) {
      g.aimPoint(_aim);
      this.landed(L.id, 8, _aim, true);
      this.fx.sparks(_aim, _v, { count: 40, color: PAL.goldHot, speed: 30 });
    }
  }

  private landed(id: MachineId, amount: number, at: THREE.Vector3, primary: boolean): void {
    const g = this.o.giant;
    if (this.mode === 'titan') g.hit(amount * TITAN_DMG, at);
    else if (this.mode === 'drive') {
      const w = id === this.lead ? LEAD_W[id] : WING_W;
      // a hit at the floor still flashes and flinches the giant (amount 0), it just stops taking health
      g.hit(Math.min(amount * w * DRIVE_DMG, Math.max(0, g.health01 - DRIVE_FLOOR)), at);
      this.addSnap(amount * w * SNAP_K);
    }
    if (!primary) return;
    _v.subVectors(this.o.camera.position, at).normalize();
    this.fx.sparks(at, _v, { count: 14 + amount * 3, color: PAL.glow[id], speed: 18 });
    // pan the hit by where it is on screen
    _gp.copy(at).project(this.o.camera);
    this.cue('hit', { gain: id === this.lead ? 1 : 0.55, pan: THREE.MathUtils.clamp(_gp.x, -1, 1), size: Math.min(1, amount / 8) });
  }

  /** The giant between fights: its bell telegraph, the defeat beat in titan mode, and winding back up. */
  private giantLoop(dt: number, t: number): void {
    const o = this.o, G = o.giant as GiantExtra;
    const down = o.giant.health01 <= 0;
    if (!down && G.ringBells && Math.hypot(this.focus.x - o.giant.group.position.x, this.focus.z - o.giant.group.position.z) < BELL_RANGE) {
      this.bellT -= dt;
      if (this.bellT <= 0) { this.bellT = BELL_EVERY; G.ringBells(1.4); }
    }
    if (down && this.mode === 'titan' && !this.downAt) {
      this.downAt = t;
      o.hud.showCard('Giant down!', 'Enter: scatter', 3.2);
      (this.fx as FxLike & { post?: { flash?(k: number, c: number): void } }).post?.flash?.(0.25, 0xffe6b0);
    }
    if (this.downAt && t - this.downAt > DOWN_HOLD) this.reviveGiant();
  }
  /** Stand the giant back up (it winds itself up over ~1.5 s) for the next round. */
  private reviveGiant(): void {
    this.downAt = 0; this.bellT = 3;
    const G = this.o.giant as GiantExtra;
    if (G.reset) G.reset(false); else this.o.giant.health01 = 1;
  }

  addSnap(k: number): void { this.snap = Math.min(1, this.snap + k); }

  /** World muzzle position of a machine in vehicle mode. */
  muzzle(rig: Rig, id: MachineId, out: THREE.Vector3): THREE.Vector3 {
    if (rig.parts.muzzle) return rig.worldPos('muzzle', out);
    rig.root.updateWorldMatrix(true, false);
    return out.fromArray(MUZZLE[id]).applyMatrix4(rig.root.matrixWorld);
  }

  // ---------------------------------------------------------------- modes and the sequence hand-off
  setMode(m: Mode): void {
    if (m === this.mode) return;
    const prev = this.mode;
    this.mode = m;
    this.o.hud.setMode(m);
    for (const f of this.onMode) f(m, prev);
  }

  /** SNAP: hand machines, camera and HUD to the sequence. Works from drive mode at any meter level (tests). */
  startAssembly(): void {
    if (this.mode !== 'drive' || this.assemblyPending) return;
    const L = this.squad.leader;
    this.blasters.clear();
    this.snap = 0; this.readyCued = false;
    this.setMode('assembly');
    const info = { lead: L.id, leadPos: L.pos.clone(), heading: L.yaw };
    const go = (a: AssemblyLike) => { this.assembly = a; this.assemblyPending = false; a.start(info); };
    if (this.assembly) { this.assembly.start(info); return; }
    const make = this.o.titan?.createAssembly;
    if (!make) { go(new StubAssembly(this.ctx())); return; }
    this.assemblyPending = true;
    try {
      const r = make(this.ctx()) as AssemblyLike | Promise<AssemblyLike>;
      if (r && typeof (r as Promise<AssemblyLike>).then === 'function') (r as Promise<AssemblyLike>).then(go, (e) => { console.warn('game: createAssembly failed', e); go(new StubAssembly(this.ctx())); });
      else go(r as AssemblyLike);
    } catch (e) {
      console.warn('game: createAssembly threw; using the stub', e);
      go(new StubAssembly(this.ctx()));
    }
  }

  /** The sequence calls this when the Titan is formed: the player now controls the Titan. */
  endAssembly(): void { if (this.mode === 'assembly') this.setMode('titan'); }

  /** Back to drive mode: machines unfolded and in formation around `at` (default: the current focus). */
  backToDrive(at: THREE.Vector3 = this.focus): void {
    for (const id of MACHINES) { const r = this.o.rigs[id]; r.setFold(this.slots[id], 0); r.root.scale.setScalar(1); r.setPower(0); }
    this.squad.place(at.x, at.z, this.o.world.roadHalfWidth, 0);
    this.o.hud.setMarker(false);
    this.o.hud.setLetterbox(false);
    this.o.hud.hideCard();
    this.o.world.setMood(0);
    if (this.o.giant.health01 <= 0) this.reviveGiant();
    this.sinceFire = 99;
    this.chase.snap();
    this.setMode('drive');
  }

  ctx(): AssemblyCtx {
    const o = this.o;
    return {
      game: this, scene: o.scene, renderer: o.renderer, camera: o.camera, world: o.world, giant: o.giant, fx: this.fx,
      fxApi: o.fxApi, audio: o.audio, cue: this.cue, director: o.director, rigs: o.rigs, slots: this.slots, hud: o.hud, input: o.input,
    };
  }

  /** Test-facing snapshot. */
  state(): Record<string, unknown> {
    const L = this.squad.leader;
    return {
      mode: this.mode, time: +this.time.toFixed(3), snap: +this.snap.toFixed(3), lead: L.id, speed: +L.speed.toFixed(2),
      pos: [+L.pos.x.toFixed(2), +L.pos.z.toFixed(2)], yaw: +L.yaw.toFixed(3), camera: this.chase.mode,
      giant: +this.o.giant.health01.toFixed(3), fired: this.blasters.stats.fired, landed: this.blasters.stats.landed,
      cues: this.cueLog.length,
    };
  }
}

/**
 * Stand-in for the sequence while src/titan does not exist: letterbox, a tap ring, a result flash and the name card,
 * two seconds, then titan mode. Enter in titan mode scatters back to drive.
 */
class StubAssembly implements AssemblyLike {
  private t = 0;
  private stage = 0;
  constructor(private ctx: AssemblyCtx) {}
  start(): void {
    this.t = 0; this.stage = 0;
    const { hud, cue, world } = this.ctx;
    hud.setLetterbox(true);
    world.setMood(1);
    cue('call');
    const c = this.ctx.renderer.domElement;
    hud.showTapRing(c.clientWidth / 2, c.clientHeight * 0.45, 0.9);
  }
  update(dt: number): void {
    const { game, hud, cue, world } = this.ctx;
    if (game.mode !== 'assembly') return;
    this.t += dt;
    if (this.stage === 0 && this.t >= 0.9) { this.stage = 1; hud.showSnapResult(true, 1); cue('lock'); }
    if (this.stage === 1 && this.t >= 1.2) { this.stage = 2; hud.showCard('Five-Star Titan', 'Assembly sequence not loaded', 1.8); cue('stab'); }
    if (this.t >= 2) { hud.setLetterbox(false); world.setMood(0); game.endAssembly(); }
  }
}
