/**
 * The assembly sequence: SNAP to hero pose in about nine seconds. One deterministic timeline driven by a single
 * number (sequence time t, see plan.ts): `evalAt(t)` poses every machine, the camera, the letterbox, tint and mood as
 * a pure function of t; one-shot sounds and effects fire when the clock crosses their moment. Hit-stops are part of
 * the clock (plan.ts STOPS), and the camera shake is a pure function of real time since SNAP.
 *
 * Machine paths are authored in titan space (body.titan): origin on the ground between the future feet, facing +Z.
 */
import * as THREE from 'three';
import { PAL, TITAN, VANGUARD, VEHICLE_SIZE, type MachineId, type Rig, type SfxCue, type SfxOpts, type SlotId } from '../core/types';
import { NumTrack, VecTrack } from '../core/timeline';
import { inCubic, inOutCubic, inOutQuad, inQuad, linear, outBack, outCubic, outQuad, outQuart, smoothstep, type Ease } from '../core/ease';
import { noise1 } from '../core/rng';
import { fitFov, type Director, type Shot } from '../camera';
import type { Fx, Handle, TrailHandle, JetHandle } from '../fx';
import type { AssemblyCtx } from '../game/game';
import { BEAT, DL, DR, FOLDS, REAL_END, STOPS, realTime, seqTime, type FoldWindow } from './plan';
import { CAM_OFF, camLook } from './titan';
import { TitanBody, restPose, type Pose } from './body';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Brightness of the power-up panel lines (1 at the peak). Scales the rig's power colour; the hue stays its own. */
const _pc = new Map<MachineId, THREE.Color>();
function powerLevel(r: Rig, id: MachineId, k: number): void {
  const col = (r as unknown as { mat?: { cel?: { powerColor?: { value: THREE.Color } } } }).mat?.cel?.powerColor?.value;
  if (!col) return;
  if (!_pc.has(id)) _pc.set(id, col.clone());
  col.copy(_pc.get(id)!).multiplyScalar(k);
}
export function resetPowerLevel(r: Rig, id: MachineId): void { powerLevel(r, id, 1); }
const span = (t: number, a: number, b: number) => (t <= a ? 0 : t >= b ? 1 : (t - a) / (b - a));
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3();
const _e = new THREE.Euler(), _dq = new THREE.Quaternion();

/** Where each slot locks, in titan space, and which way its sparks fly. */
const DOCK_AT: Record<SlotId, THREE.Vector3> = {
  legs: V(0, 13.4, 2.5), core: V(0, 14.2, 2.2), armR: V(-6.4, 22.4, 1.2), armL: V(6.4, 22.4, 1.2), crest: V(0, 24.7, 1.2),
};
const DOCK_N: Record<SlotId, THREE.Vector3> = {
  legs: V(0, 1, 0.5), core: V(0, 0.25, 1), armR: V(-1, 0.35, 0.8), armL: V(1, 0.35, 0.8), crest: V(0, 1, 0.6),
};
/** The arriving machine's plug (for the arc that jumps the closing gap). */
const PLUG: Record<MachineId, string> = { tremor: 'pelvis', torrent: 'hipPlug', gantry: 'tail', fathom: 'plug', darter: 'plug' };
/** Trail anchor on each vehicle (root space). */
const TRAIL_AT: Record<MachineId, THREE.Vector3> = {
  tremor: V(0, 2.6, -7), torrent: V(0, 2.8, -7), gantry: V(0, 2.4, -5), fathom: V(0, 3.4, -7), darter: V(0, 9.6, -5.5),
};

/** Seconds the lock cue leads the contact (synth.ts lock(): the CHUNK sits 85 ms after the KA). */
const LOCK_LEAD = 0.085;
/** Power-up: the lit front runs up each machine in order (seq time windows), after the crane has found the boots. */
const PW: Record<SlotId, readonly [number, number]> = {
  legs: [BEAT.power + 0.1, BEAT.power + 0.48], core: [BEAT.power + 0.3, BEAT.power + 0.7], armR: [BEAT.power + 0.5, BEAT.power + 0.82],
  armL: [BEAT.power + 0.54, BEAT.power + 0.86], crest: [BEAT.power + 0.7, BEAT.visor],
};
/** Each lock hits harder than the one before: the crest is the final key. Index = dock step. */
const DOCK_BUILD = { gain: [1, 0.95, 1.02, 1.09, 1.16], fx: [1, 0.75, 0.9, 1.0, 1.25], flash: [0.04, 0.035, 0.05, 0.065, 0.09] } as const;

interface Mover {
  id: MachineId; rig: Rig; slot: SlotId; win: FoldWindow;
  pos: (t: number, out: THREE.Vector3) => THREE.Vector3;
  yaw: (t: number) => number; pitch: (t: number) => number; roll: (t: number) => number;
  /** seconds until which the vehicle still drives (wheels, rotors) */
  driveUntil: number;
  trail?: TrailHandle;
}

interface Ev { t: number; fn: () => void }

type Ctx = AssemblyCtx & { director: Director; fx: Fx };

export class Sequence {
  /** real seconds since SNAP, and sequence time */
  r = 0; t = 0;
  running = false;
  private movers: Mover[] = [];
  private byId = {} as Record<MachineId, Mover>;
  private events: Ev[] = [];
  private shots: Shot[] = [];
  private handles: { stop(): void }[] = [];
  private jets: JetHandle[] = [];
  private arcs: Partial<Record<MachineId, Handle>> = {};
  /** dock judgement for the tap ring: per dock step, the seq time of the closest tap, and the result */
  private taps: number[] = [];
  private judged: (boolean | null)[] = [];
  combo = 0;
  /** auto-tap every dock perfectly (demo captures and the video) */
  autoPerfect = false;
  /** the last run ended with a skip (the Titan camera then starts at its own framing) */
  skipped = false;
  private pose: Pose = restPose();
  private tmpCam = new THREE.PerspectiveCamera();
  onDone: (() => void) | null = null;

  constructor(private c: Ctx, readonly body: TitanBody) {}

  // ------------------------------------------------------------------ setup
  start(info: { lead: MachineId; leadPos: THREE.Vector3; heading: number }): void {
    const { c, body } = this;
    this.stopAll();
    c.fx.reset('assembly');
    this.r = 0; this.t = 0; this.running = true; this.combo = 0; this.skipped = false;
    this.taps = [-99, -99, -99, -99, -99]; this.judged = [null, null, null, null, null];
    // the Titan stands ahead of the lead, on the boulevard, short of the giant's plaza
    const gz = c.giant.group.position.z;
    const z = THREE.MathUtils.clamp(info.leadPos.z + 50, -120, gz - 58);
    body.release(c.scene);
    body.titan.position.set(0, 0, z);
    body.titan.rotation.set(0, 0, 0);
    body.titan.updateMatrixWorld(true);
    body.adopt();
    c.game.focus.set(0, 0, z);
    c.giant.lookAt(body.titan.position);
    this.buildMovers();
    this.buildShots();
    this.buildEvents();
    this.evalAt(0);
  }

  private buildMovers(): void {
    const { body, c } = this;
    this.movers = []; this.byId = {} as Record<MachineId, Mover>;
    for (const v of VANGUARD) {
      const rig = c.rigs[v.machine];
      const s = rig.root.position.clone(); // titan-local (adopted)
      s.y = 0;
      const yaw0 = rig.root.rotation.y;
      const m = this.path(v.machine, rig, v.slot, s, yaw0);
      this.movers.push(m); this.byId[v.machine] = m;
      rig.setGlow(0.35);
      rig.setPower(0);
      void body;
    }
  }

  /** One machine's flight from where it was driving to its slot. */
  private path(id: MachineId, rig: Rig, slot: SlotId, S: THREE.Vector3, yaw0: number): Mover {
    const win = FOLDS[id];
    const A = TITAN.anchor[slot];
    const call = S.clone().add(V(0, 0, 11)); // where the formation is after the Call surge
    const yawCall = new NumTrack(yaw0).key(0.8, 0, inOutQuad);
    const zero = () => 0;
    let pos: Mover['pos'], yaw: Mover['yaw'] = (t) => yawCall.at(t), pitch: Mover['pitch'] = zero, roll: Mover['roll'] = zero;
    let driveUntil = win.t0;
    if (id === 'tremor') {
      // surges ahead, blade slam, vaults, folds in the air, lands feet first on the mark
      const xz = new VecTrack(S).key(0.8, call, inQuad).key(1.02, V(call.x * 0.55, 0, call.z + 8), linear).key(BEAT.land, V(0, 0, 0), outQuad);
      const t0 = 1.02, T = BEAT.land, H = 10;
      // a fast climb (clears the wingmen it overtakes), a hang over the top, then the drop onto the mark
      pos = (t, o) => { xz.at(t, o); const s = span(t, t0, T); o.y = t > t0 && t < T ? H * Math.pow(Math.sin(Math.PI * s), 0.75) * (1 - 0.15 * s) : 0; return o; };
      const pt = new NumTrack(0).key(0.86, 0).key(0.98, -0.1, outQuad).key(1.12, 0.16, outQuad).key(1.7, 0.02, inOutQuad).key(2.3, -0.03).key(BEAT.land, 0);
      pitch = (t) => pt.at(t);
      driveUntil = 1.02;
    } else if (id === 'torrent') {
      // brakes behind the legs, rears up, rises on its water jets, crosses over and drops onto the hips
      const xz = new VecTrack(S).key(0.8, call, inQuad).key(2.42, V(0, 0, -17), outCubic).key(3.28, V(0, 0, -10.5), inOutQuad)
        .key(3.62, V(0, 0, 0), inOutCubic);
      const y = new NumTrack(0).key(2.48, 0).key(3.3, 17.2, outCubic).key(3.6, 16.6, inOutQuad).key(BEAT.coreDock, A.y, inQuad);
      pos = (t, o) => { xz.at(t, o); o.y = y.at(t); return o; };
      const pt = new NumTrack(0).key(2.1, 0).key(2.42, 0.07, outQuad).key(2.6, -0.06, inOutQuad).key(3.2, 0.03).key(3.6, 0);
      pitch = (t) => pt.at(t);
      driveUntil = 2.48;
    } else if (id === 'gantry') {
      // rolls up on the Titan's right, lifts off on thrusters, swings out, slams in from the side
      // on the town side it edges outward during the surge, then passes any wingman in its lane on the outside
      const callG = S.x > -4 ? call : V(Math.min(call.x, -17.5), 0, call.z);
      const xz = new VecTrack(S).key(0.8, callG, inQuad);
      if (S.x > -4) xz.key(2.0, V(call.x, 0, -44), inOutQuad); // drop back behind Torrent before crossing to the town side
      else xz.key(1.5, V(Math.min(callG.x, -18), 0, callG.z + 12), outQuad);
      xz.key(3.22 + DR, V(-17, 0, -16), outCubic).key(4.02 + DR, V(-27, 0, -5), outCubic)
        .key(4.24 + DR, V(-29, 0, -3.5), inOutQuad).key(BEAT.armRDock, V(A.x, 0, 0), inCubic);
      const y = new NumTrack(0).key(3.26 + DR, 0).key(4.02 + DR, 24.6, outCubic).key(4.24 + DR, 24, inOutQuad).key(BEAT.armRDock, A.y, inQuad);
      pos = (t, o) => { xz.at(t, o); o.y = y.at(t); return o; };
      const rl = new NumTrack(0).key(3.3 + DR, 0).key(3.9 + DR, -0.12).key(4.24 + DR, 0.1).key(BEAT.armRDock, 0, inQuad);
      roll = (t) => rl.at(t);
      driveUntil = 3.26 + DR;
    } else if (id === 'fathom') {
      // cruises up the sea side on its mist, rises, cocks back, rolls in from the left
      // from the town side it edges in toward the centre during the surge (out of the outer lane)
      const xz = new VecTrack(S).key(0.8, S.x < 4 ? V(call.x + 3.5, 0, call.z) : call, inQuad);
      // drop back behind Torrent (and in toward the centre, out of the town-side lane) before crossing to the sea side
      if (S.x < 4) xz.key(1.7, V(Math.max(call.x, -2), 0, -46), inOutQuad);
      xz.key(3.66 + DL, V(17, 0, -12), outCubic).key(4.5 + DL, V(26.5, 0, 2.5), outCubic)
        .key(4.7 + DL, V(28.4, 0, 1.4), inOutQuad).key(BEAT.armLDock, V(A.x, 0, 0), inCubic);
      const y = new NumTrack(0).key(3.7 + DL, 0).key(4.5 + DL, 21.6, outCubic).key(4.7 + DL, 22.6, inOutQuad).key(BEAT.armLDock, A.y, inQuad);
      pos = (t, o) => { xz.at(t, o); o.y = y.at(t); return o; };
      const rl = new NumTrack(0).key(3.7 + DL, 0).key(4.45 + DL, 0.25).key(4.7 + DL, -0.18).key(BEAT.armLDock, 0, inQuad);
      roll = (t) => rl.at(t);
      driveUntil = 3.7 + DL;
    } else {
      // darter: hovers behind, spirals up round the body, stalls above the head, drops onto the neck
      const park = V(-15, 0, -24);
      const xz = new VecTrack(S).key(0.8, call, inQuad).key(4.8, park, inOutCubic);
      const t0 = BEAT.armLDock + 0.05, t1 = BEAT.crestDock - 0.42;
      const r0 = Math.hypot(park.x, park.z), th0 = Math.atan2(park.x, park.z);
      const turns = 0.8 * Math.PI * 2;
      const r1 = 2.5, y1 = A.y + 1.6;
      const thAt = (k: number) => th0 + turns * outQuad(k);
      const th1 = thAt(1);
      const end = V(Math.sin(th1) * r1, y1, Math.cos(th1) * r1);
      pos = (t, o) => {
        if (t < t0) { xz.at(t, o); o.y = 0; return o; }
        if (t < t1) {
          const k = span(t, t0, t1);
          const r = r0 + (r1 - r0) * outQuad(k), th = thAt(k);
          return o.set(Math.sin(th) * r, y1 * outQuad(Math.min(1, k * 1.15)), Math.cos(th) * r);
        }
        const k = outCubic(span(t, t1, BEAT.crestDock - 0.2));
        return o.copy(end).lerp(A, k);
      };
      // heading: along the spiral (tangent), unwound to face +Z at the stall
      const tangentEnd = th1 + Math.PI / 2;
      const faceFront = Math.round(tangentEnd / (Math.PI * 2)) * Math.PI * 2;
      yaw = (t) => {
        if (t < t0) return yawCall.at(t) + (t > 2 ? 0.25 * Math.sin((t - 2) * 1.3) * span(t, 2, 2.6) * (1 - span(t, t0 - 0.7, t0)) : 0);
        const k = span(t, t0, t1);
        const ty = thAt(k) + Math.PI / 2;
        const w = smoothstep(span(t, t0, t0 + 0.2));
        const tangent = (1 - w) * 0 + w * ty;
        if (t < t1) return tangent;
        return tangentEnd + (faceFront - tangentEnd) * outCubic(span(t, t1, BEAT.crestDock - 0.25));
      };
      roll = (t) => (t > t0 && t < t1 ? -0.38 * Math.sin(Math.PI * span(t, t0, t1)) : 0);
      pitch = (t) => (t > t0 - 0.2 && t < t1 ? -0.12 * Math.sin(Math.PI * span(t, t0 - 0.2, t1)) : 0);
      driveUntil = win.t0;
    }
    return { id, rig, slot, win, pos, yaw, pitch, roll, driveUntil };
  }

  // ------------------------------------------------------------------ camera
  private buildShots(): void {
    const { c, body } = this;
    const loc = (id: MachineId, off: [number, number, number] = [0, 0, 0]) => (out: THREE.Vector3) => {
      c.rigs[id].root.getWorldPosition(out); body.toLocal(out, out); return out.set(out.x + off[0], out.y + off[1], out.z + off[2]);
    };
    const cam = c.camera;
    cam.updateMatrixWorld();
    const cp = body.toLocal(cam.position, new THREE.Vector3());
    const cl = body.toLocal(cam.getWorldDirection(new THREE.Vector3()).multiplyScalar(40).add(cam.position), new THREE.Vector3());
    const tremor = loc('tremor');
    const F = body.titan;
    // a look point between the Titan's head and the giant's face (titan space)
    // Darter's body (it hovers well above its root while it still flies): its plug, in titan space
    const darterAt = (o: THREE.Vector3) => body.toLocal(c.rigs.darter.worldPos('plug', o), o);
    const giantLook = (o: THREE.Vector3, k: number) => { c.giant.aimPoint(o); body.toLocal(o, o); return o.lerp(_b.set(0, 26, 0), 1 - k); };
    const S: Shot[] = [
      // Call: whip from the chase camera to a low tracking side shot riding with the formation
      { name: 'call', at: 0, dur: 0.86, frame: F, keys: [
        { t: 0, pos: cp, look: cl, fov: cam.fov },
        { t: 0.42, pos: (o) => { tremor(o); const mx = this.maxX(); return o.set(mx + 20, 27, o.z - 6); }, look: (o) => tremor(o).add(_a.set(0, 3, 12)), fov: 44, roll: -6, ease: inOutQuad },
        { t: 0.86, pos: (o) => { tremor(o); const mx = this.maxX(); return o.set(mx + 17, 6.5, o.z + 13); }, look: (o) => tremor(o).add(_a.set(-3, 3.5, 4)), fov: 38, roll: -3, ease: inOutCubic },
      ] },
      // Legs: on the vault and the split, rising with it; wide enough that the standing leg block stays in frame
      { name: 'split', at: 0.86, dur: 1.36, frame: F, blend: 0.18, orbit: { center: (o, s) => tremor(o).add(_a.set(0, 7.5 + 2.5 * Math.min(1, s / 1.36), 0)), radius: 29, radius2: 33, height: 2, height2: 4.5, from: 70, to: 38, ease: inOutQuad, fov: 46 }, handheld: 0.5 },
      // Landing at road level
      { name: 'land', at: 2.22, dur: 0.4, frame: F, from: { pos: [12.5, 1.1, 27], look: [0, 9, 0], fov: 50, roll: -5 }, to: { pos: [11.6, 1.4, 25], look: [0, 9.6, 0], fov: 49, roll: -2 }, ease: outCubic, handheld: 0.3 },
      // Core: three-quarter hero shot that holds Torrent from its first fold move to the rise
      { name: 'core', at: 2.62, dur: 1.0, frame: F, blend: 0.22, keys: [
        { t: 0, pos: [27, 7, 30], look: (o) => loc('torrent', [0, 5, 0])(o), fov: 44 },
        { t: 1.0, pos: [22, 17, 26], look: (o) => loc('torrent', [0, 3, 0])(o), fov: 40, ease: inOutCubic },
      ], handheld: 0.3 },
      // insert on the hip clamps
      { name: 'hips', at: 3.62, dur: 0.36, frame: F, from: { pos: [9.5, 12.4, 13], look: [0, 15, 0], fov: 40, roll: 3 }, to: { pos: [8.6, 12.9, 11.8], look: [0, 15.2, 0], fov: 39, roll: 1 }, ease: outQuad },
      // Right arm: Gantry's own shot, a three-quarter from the town side, from lift-off to the lock
      { name: 'armR', at: 3.98, dur: 1.0, frame: F, keys: [
        { t: 0, pos: [-20.5, 21, 31], look: (o) => loc('gantry', [0, 2, 0])(o).lerp(_b.set(-7.6, 21, 0), 0.3), fov: 46 },
        { t: 1.0, pos: [-16, 24.5, 26], look: (o) => loc('gantry', [0, 1, 0])(o).lerp(_b.set(-7.6, 22, 0), 0.5), fov: 42, ease: inOutQuad },
      ], handheld: 0.3 },
      // Left arm: Fathom's own shot from the sea side, from its hull split to the lock
      { name: 'armL', at: 4.98, dur: 1.07, frame: F, blend: 0.12, keys: [
        { t: 0, pos: [21, 19, 38], look: (o) => loc('fathom', [0, 2, 0])(o).lerp(_b.set(7.6, 21, 0), 0.3), fov: 44 },
        { t: 1.07, pos: [17, 23.5, 31], look: (o) => loc('fathom', [0, 1, 0])(o).lerp(_b.set(7.6, 22, 0), 0.5), fov: 40, ease: inOutQuad },
      ], handheld: 0.3 },
      // Crest: low past the shoulders toward the sky as Darter spirals down onto the neck
      { name: 'crest', at: 5.2 + DL, dur: 0.78, frame: F, blend: 0.2, keys: [
        { t: 0, pos: [17, 20, 27], look: (o) => darterAt(o).lerp(_b.set(0, 27, 0), 0.25), fov: 48 },
        { t: 0.78, pos: [13, 22, 23], look: (o) => darterAt(o).lerp(_b.set(0, 27, 0), 0.45), fov: 42, ease: inOutCubic },
      ] },
      // snap to the face
      { name: 'face', at: 5.98 + DL, dur: BEAT.power - (5.98 + DL), frame: F, from: { pos: [9, 29, 27], look: [0, 28.5, 0], fov: 38, roll: -2 }, to: { pos: [7.8, 28.4, 24], look: [0, 27.6, 0], fov: 36, roll: 0 }, ease: outQuart },
      // Power up: fast crane up the body from the boots (before the lit front starts), ending on the visor
      { name: 'crane', at: BEAT.power, dur: BEAT.pose - BEAT.power, frame: F, keys: [
        { t: 0, pos: [15, 1.8, 31], look: [0, 5, 0], fov: 46 },
        { t: BEAT.pose - BEAT.power, pos: [8.5, 28, 25], look: [0, 26.5, 0], fov: 38, ease: inOutCubic },
      ] },
      // Pose: low wide hero angle, the whole Titan in the right two thirds (the name card sits lower left), a slow push
      // and a slight orbit over the whole shot
      { name: 'pose', at: BEAT.pose, dur: BEAT.faceoff - BEAT.pose, frame: F, from: { pos: [26, 2.2, 40], look: [-12, 16.5, 0], fov: 57, roll: 2.5 }, to: { pos: [20.5, 3, 36.5], look: [-11, 17, 0], fov: 55, roll: 0.5 }, ease: outQuad, handheld: 0.35 },
      // Face-off: over the Titan's shoulder toward the giant, rising into the gameplay camera
      { name: 'faceoff', at: BEAT.faceoff, dur: BEAT.end - BEAT.faceoff, frame: F, keys: [
        { t: 0, pos: [10, 6, -30], look: (o) => giantLook(o, 0.5), fov: 50 },
        { t: BEAT.end - BEAT.faceoff, pos: CAM_OFF, look: (o) => body.toLocal(camLook(o, F.position, F.rotation.y, c.giant.aimPoint(_q)), o), fov: 55, ease: inOutCubic },
      ] },
    ];
    this.shots = S;
    c.director.reset();
    c.director.play(S, {});
  }

  /** Largest titan-space x of any machine (to keep the tracking camera outside the formation). */
  private maxX(): number {
    let m = -1e9;
    for (const v of this.movers) m = Math.max(m, v.rig.root.position.x);
    return m;
  }

  /** Camera shake: decaying trauma from each contact, a pure function of real time since SNAP. */
  private shake(r: number): void {
    let tr = 0;
    for (const s of STOPS) {
      const rs = realTime(s.t);
      if (r >= rs) tr += s.shake * Math.exp(-3.4 * (r - rs));
    }
    // the Call surge and the Torrent lift-off rumble
    tr += 0.18 * Math.max(0, Math.sin(Math.PI * span(this.t, 2.5, 3.3)));
    tr = Math.min(1.2, tr);
    if (tr < 0.004) return;
    const cam = this.c.camera, k = tr * tr, t = r * 26;
    const a = THREE.MathUtils.degToRad(2.4) * k;
    _e.set(noise1(t, 101) * a, noise1(t, 202) * a, noise1(t * 0.8, 303) * a * 1.4, 'YXZ');
    cam.quaternion.multiply(_dq.setFromEuler(_e));
    _a.set(noise1(t, 404), noise1(t, 505), 0).multiplyScalar(0.55 * k).applyQuaternion(cam.quaternion);
    cam.position.add(_a);
    cam.updateMatrixWorld();
  }

  // ------------------------------------------------------------------ events
  private buildEvents(): void {
    const { c } = this;
    const fx = c.fx, post = fx.post, B = this.body;
    const E: Ev[] = [];
    const at = (t: number, fn: () => void) => E.push({ t, fn });
    const W = (x: number, y: number, z: number) => B.toWorld(_q.set(x, y, z), new THREE.Vector3());

    // ---- Call
    at(0.001, () => {
      this.sound('call');
      this.sound('engine', { gain: 0.9, dur: 1.2 });
      const lp = c.rigs[c.game.lead].root.getWorldPosition(new THREE.Vector3());
      fx.ring(lp.setY(0.3), { ground: true, radius: 30, life: 0.9, color: PAL.goldHot, width: 3 });
      fx.ring(lp, { ground: true, radius: 16, life: 0.6, color: 0xffffff, width: 1.2 });
      (c.audio as unknown as { setBed?: (b: Record<string, number>) => void }).setBed?.({ mood: 1, engine: 0.7, speed: 1 });
    });
    for (const m of this.movers) {
      const isD = m.id === 'darter';
      at(isD ? BEAT.armLDock + 0.04 : 0.12 + 0.05 * FOLDS[m.id].step, () => {
        m.trail = fx.trail(m.rig.root, { color: PAL.glow[m.id], width: isD ? 1.2 : 2.6, length: isD ? 0.22 : 0.5, offset: TRAIL_AT[m.id], intensity: 2.2 });
        this.handles.push(m.trail);
      });
      // trails stop as the machine folds and docks
      at(FOLDS[m.id].tDock - 0.02, () => m.trail?.stop());
    }
    // ---- Legs
    at(0.93, () => { this.sound('servo', { dur: 0.3, pitch: 0.7, gain: 0.8 }); const p = c.rigs.tremor.root.getWorldPosition(new THREE.Vector3()); p.z += 6; fx.sparks(p.setY(0.4), V(0, 0.6, 1), { count: 30, speed: 24, spread: 1.0, size: 0.25 }); fx.dust(p, { radius: 5, count: 14 }); });
    at(1.02, () => {
      const p = c.rigs.tremor.root.getWorldPosition(new THREE.Vector3());
      fx.ring(p.setY(0.2), { ground: true, radius: 14, life: 0.6, width: 2 }); fx.dust(p, { radius: 6, count: 16 }); fx.debris(p, { count: 10, speed: 12 }); this.sound('impact', { size: 0.45, gain: 0.8 }); this.sound('thruster', { gain: 0.7, pitch: 0.8 });
      c.world.slam(p, 0.35);
    });
    // ---- Core: water jets
    at(2.48, () => {
      const rig = c.rigs.torrent;
      this.jets.push(fx.waterJet(rig.root, { offset: V(-2.3, 0.6, -2), dir: V(0, -1, -0.05), radius: 0.9, length: 18 }));
      this.jets.push(fx.waterJet(rig.root, { offset: V(2.3, 0.6, -2), dir: V(0, -1, -0.05), radius: 0.9, length: 18 }));
      this.sound('thruster', { gain: 0.8, pitch: 0.6, dur: 1.1 });
      this.sound('hydraulic', { gain: 0.7 });
    });
    at(3.5, () => { for (const j of this.jets) j.stop(); this.jets.length = 0; });
    // ---- Arms
    at(3.26 + DR, () => {
      const g = c.rigs.gantry.root;
      this.jets.push(fx.thruster(g, { offset: V(-1.2, 0.5, -1.5), dir: V(-0.15, -1, -0.2), length: 6, radius: 1.1, color: 0xff9a3c }));
      this.jets.push(fx.thruster(g, { offset: V(1.2, 0.5, -1.5), dir: V(0.15, -1, -0.2), length: 6, radius: 1.1, color: 0xff9a3c }));
      this.sound('thruster', { gain: 0.9, dur: 1.2, pan: -0.6 });
    });
    at(4.25 + DR, () => { this.sound('slide', { pan: -0.5 }); this.sound('whoosh', { pan: -0.7, dur: 0.4 }); });
    at(3.66 + DL, () => {
      const f = c.rigs.fathom.root;
      fx.mistWave(W(34, 0, -8), V(-1, 0, 0.3), { width: 18, speed: 16 });
      this.handles.push(fx.emitter('mist', f, { offset: V(0, 0.5, 0), size: 3.2 }));
      this.sound('thruster', { gain: 0.6, pitch: 0.7, dur: 1.0, pan: 0.6 });
    });
    at(4.72 + DL, () => { this.sound('slide', { pan: 0.5 }); this.sound('whoosh', { pan: 0.7, dur: 0.35 }); });
    at(BEAT.armRDock + 0.02, () => { for (const j of this.jets) j.stop(); this.jets.length = 0; }); // Gantry's thrusters
    at(BEAT.armLDock, () => { this.handles.forEach((h) => h.stop()); this.handles = []; for (const j of this.jets) j.stop(); this.jets.length = 0; });
    // ---- Crest
    at(BEAT.armLDock + 0.06, () => { this.sound('whoosh', { dur: 0.8, gain: 0.9 }); });
    at(5.5 + DL, () => { this.sound('whoosh', { dur: 0.5, gain: 0.7, pitch: 1.3 }); });
    // ---- the closing arcs, the dock moments, the tap rings
    for (const m of this.movers) {
      const w = m.win, slot = m.slot;
      if (m.id !== 'tremor') {
        at(w.tDock - 0.3, () => {
          const host = W(DOCK_AT[slot].x, DOCK_AT[slot].y, DOCK_AT[slot].z);
          const plug = m.rig.parts[PLUG[m.id]] ? PLUG[m.id] : '';
          const tmp = new THREE.Vector3();
          this.arcs[m.id] = fx.arcLink(() => (plug ? m.rig.worldPos(plug, tmp) : m.rig.root.getWorldPosition(tmp)), host, { color: PAL.glow[m.id], width: 0.32, jitter: 0.3, intensity: 4, branches: 2 });
          this.sound('spark', { gain: 0.5, dur: 0.3 });
        });
      }
      at(w.tDock - 0.75, () => this.showTap(w.step, w.tDock, slot));
      at(w.tDock - 0.05, () => { if (!this.autoPerfect) c.hud.hideTapRing(); }); // the contact frame stays clean
      // the lock's KA leads by 85 ms so its CHUNK (built 85 ms in) lands on the contact frame with the note
      at(w.tDock - LOCK_LEAD, () => this.lockCue(m));
      at(w.tDock, () => this.dock(m));
      at(w.tDock + 0.16, () => this.judgeLate(w.step, m));
    }
    // ---- Power up
    at(BEAT.power, () => { this.sound('riser', { dur: BEAT.visor - BEAT.power }); post.speedLines(0.08, W(0, 24, -20), 0xfff2c8); });
    at(BEAT.power + 0.15, () => this.sound('surge'));
    const sockets: [number, number, number, MachineId][] = [[0, 13.8, 2.6, 'tremor'], [0, 19.5, 4.4, 'torrent'], [-6.4, 22.4, 2, 'gantry'], [6.4, 22.4, 2, 'fathom'], [0, 24.8, 2.4, 'darter']];
    sockets.forEach(([x, y, z, id], i) => at(PW.legs[0] + 0.12 + i * 0.14, () => {
      const p = W(x, y, z);
      fx.glint(p, { size: 2.6, color: PAL.glow[id], intensity: 2 }); fx.light(p.clone().add(V(0, 0, 4)), { color: PAL.glow[id], intensity: 30, life: 0.25 });
      this.sound('spark', { gain: 0.45, pitch: 0.8 + i * 0.12 });
      this.sound('clank', { size: 0.9, gain: 0.45, pitch: 0.7 + i * 0.06 });
    }));
    at(PW.legs[1], () => {
      for (const [x, y, s] of [[-3.4, 12.6, -1], [3.4, 12.6, 1], [-6.2, 21, -1], [6.2, 21, 1], [-3.6, 7.2, -1], [3.6, 7.2, 1], [-2, 24.2, -1], [2, 24.2, 1]]) fx.steam(W(x, y, 2), V(s * 0.8, 0.7, 0.4), { count: 8, size: 0.75 });
      this.sound('steam', { gain: 0.8 });
    });
    at(BEAT.visor, () => {
      const p = c.rigs.darter.worldPos('visor', new THREE.Vector3());
      fx.glint(p.add(V(0, 0, 1)), { size: 3.6, color: 0xaafff0, intensity: 3, life: 0.6 }); fx.light(p, { color: PAL.glow.darter, intensity: 50, range: 16, life: 0.4 });
      post.flash(0.07, 0xbffff0);
    });
    at(BEAT.visor, () => this.sound('powerOn'));
    at(BEAT.pose - 0.12, () => post.speedLines(0));
    // ---- Pose
    at(BEAT.pose, () => {
      this.sound('stab'); this.sound('impact', { size: 1 });
      const o = B.titan.position;
      fx.burst(W(0, 18, -18), { radius: 50, life: BEAT.faceoff - BEAT.pose + 0.05, color: 0xffd97a, color2: 0xff7ad0 });
      fx.ring(_p.set(o.x, 0.2, o.z), { ground: true, radius: 36, life: 1.1, width: 6 });
      fx.dust(_p.set(o.x, 0, o.z), { radius: 10, count: 28 });
      post.flash(0.14, 0xfff0c0); post.chroma(0.5); post.radial(0.25, W(0, 16, 0));
      c.world.slam(o, 1);
    });
    at(BEAT.pose + 0.18, () => c.hud.showCard('Five-Star Titan', 'Vanguard formation', BEAT.faceoff - BEAT.pose - 0.18));
    // the face-off: the giant answers (turns to the Titan, bells up)
    at(BEAT.faceoff, () => { c.giant.lookAt(B.titan.position); (c.giant as unknown as { ringBells?: (d: number) => void }).ringBells?.(1.0); });
    at(BEAT.end, () => this.finish());
    E.sort((a, b) => a.t - b.t);
    this.events = E;
  }

  // ------------------------------------------------------------------ dock + tap ring
  private showTap(step: number, tDock: number, slot: SlotId): void {
    const { c, body } = this;
    if (this.autoPerfect) return; // demo and video: nobody is tapping, so nothing covers the contact
    // where the lock will be on screen at the moment of the dock (camera evaluated at that time)
    const cam = this.tmpCam;
    cam.copy(c.camera);
    cam.aspect = c.camera.aspect;
    cam.fov = fitFov(c.director.evaluate(tDock, cam.position, cam.quaternion), cam.aspect);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const p = body.toWorld(DOCK_AT[slot], _p).project(cam);
    const el = c.renderer.domElement;
    // beside the socket, pushed toward the open middle of the screen, so the gap closing stays visible
    let x = (p.x * 0.5 + 0.5) * el.clientWidth, y = (-p.y * 0.5 + 0.5) * el.clientHeight;
    const off = 0.11 * el.clientHeight;
    x += x < el.clientWidth / 2 ? off : -off;
    y += y < el.clientHeight * 0.45 ? off * 0.6 : -off * 0.6;
    x = THREE.MathUtils.clamp(x, 60, el.clientWidth - 60);
    y = THREE.MathUtils.clamp(y, 80, el.clientHeight - 80);
    c.hud.showTapRing(x, y, realTime(tDock - 0.05) - realTime(tDock - 0.75));
    void step;
  }

  private dock(m: Mover): void {
    const { c, body } = this;
    const fx = c.fx, slot = m.slot, step = m.win.step;
    this.arcs[m.id]?.stop();
    const perfect = this.autoPerfect || Math.abs(this.taps[step] - m.win.tDock) <= 0.15;
    if (perfect) this.judged[step] = true;
    const at = body.toWorld(DOCK_AT[slot], new THREE.Vector3());
    const n = DOCK_N[slot].clone().transformDirection(body.titan.matrixWorld);
    const pan = this.pan(at);
    this.c.cue('dockNote', { step, pan, gain: perfect ? 1.1 : 1 });
    this.dockFx(at, n, PAL.glow[m.id], perfect ? 1 : 0.6, DOCK_BUILD.fx[step], DOCK_BUILD.flash[step]);
    if (slot === 'crest') { fx.post.flash(0.12, 0xe8fff8); fx.post.radial(0.3, at); }
    if (slot === 'legs') {
      fx.impact(body.toWorld(_a.set(0, 0, 1), new THREE.Vector3()), { power: 0.45, radius: 10 });
      for (const f of [-3.6, 3.6]) {
        const g = body.toWorld(_a.set(f, 0, 1.5), new THREE.Vector3());
        fx.dust(g, { radius: 6, count: 18, life: 1.8 }); fx.debris(g, { count: 10, speed: 14 });
        fx.ring(g.setY(0.25), { ground: true, radius: 16, life: 0.7, width: 2.4 });
      }
      c.world.slam(body.titan.position, 1);
      this.c.cue('impact', { size: 1 });
      fx.post.radial(0.35, at);
    } else {
      fx.steam(at, _a.copy(n).add(_b.set(0, 0.6, 0)), { count: 10, size: 0.8 });
    }
    if (perfect) this.onPerfect(step, at, n, m.id);
  }
  /** The lock sound, LOCK_LEAD before contact (a tap may still arrive, so a Perfect is judged on what is known now). */
  private lockCue(m: Mover): void {
    const step = m.win.step;
    const perfect = this.autoPerfect || Math.abs(this.taps[step] - m.win.tDock) <= 0.15;
    const at = this.body.toWorld(DOCK_AT[m.slot], new THREE.Vector3());
    this.c.cue('lock', { pan: this.pan(at), size: 1, gain: DOCK_BUILD.gain[step] * (perfect ? 1.1 : 1) });
  }
  /** The lock: a spray of sparks along the socket normal, a coloured shock ring, short arcs, a small light. */
  private dockFx(at: THREE.Vector3, n: THREE.Vector3, col: number, k: number, s: number, flash: number): void {
    const fx = this.c.fx;
    fx.sparks(at, n, { count: Math.round(50 + 40 * k), speed: 26 + 10 * k, spread: 1.5, size: 0.17 * s, life: 0.8 });
    fx.sparks(at, n, { count: 24, speed: 34, spread: 0.6, size: 0.22 * s, color: PAL.goldHot });
    fx.ring(at, { radius: 7.5 * s, color: col, life: 0.45, width: 1.3 * s, normal: n, intensity: 2.2 + k });
    fx.ring(at, { radius: 4 * s, color: 0xffffff, life: 0.25, width: 0.5 * s, normal: n, intensity: 1.6 });
    fx.glint(at, { size: 1.8 * s, intensity: 1.4 + 0.5 * k, life: 0.3 });
    for (let i = 0; i < 3; i++) {
      const a = _a.set(Math.sin(i * 2.1 + k), Math.cos(i * 1.7), Math.sin(i * 3.3)).normalize();
      fx.arc(_b.copy(at).addScaledVector(a, 0.8 * s), _q.copy(at).addScaledVector(a, 3.6 * s).addScaledVector(n, 1.2), { color: col, life: 0.25, jitter: 0.25, width: 0.24 * s });
    }
    fx.light(_a.copy(at).addScaledVector(n, 5), { color: col, intensity: 22 + 12 * k, range: 16, life: 0.25 });
    fx.post.chroma(0.35 + 0.25 * k);
    fx.post.flash(flash, col);
  }
  private onPerfect(step: number, at: THREE.Vector3, n: THREE.Vector3, id: MachineId): void {
    const fx = this.c.fx;
    this.combo++;
    this.c.hud.showSnapResult(true, this.combo);
    fx.sparks(at, n, { count: 40, speed: 38, spread: 1.8, size: 0.16, color: PAL.glow[id] });
    this.c.cue('ui.perfect', { gain: 0.8 });
    void step;
  }
  /** A tap that arrives just after the dock still counts. */
  private judgeLate(step: number, m: Mover): void {
    if (this.judged[step]) return;
    if (Math.abs(this.taps[step] - m.win.tDock) <= 0.15) {
      this.judged[step] = true;
      const at = this.body.toWorld(DOCK_AT[m.slot], new THREE.Vector3());
      this.onPerfect(step, at, DOCK_N[m.slot].clone().transformDirection(this.body.titan.matrixWorld), m.id);
    } else this.judged[step] = false;
  }
  /** A tap (Enter or Space) at sequence time t: counts for the nearest dock. */
  tap(t: number): void {
    let best = -1, bd = 1e9;
    for (const m of this.movers) { const d = Math.abs(t - m.win.tDock); if (d < bd) { bd = d; best = m.win.step; } }
    if (best >= 0 && bd < 0.6 && Math.abs(this.taps[best] - FOLDS[VANGUARD[best].machine].tDock) > bd) this.taps[best] = t;
  }

  // ------------------------------------------------------------------ the pure evaluation
  /** Pose every machine, the camera, the post levels and the mood for sequence time t (pure). */
  evalAt(t: number): void {
    const { c, body } = this;
    const fx = c.fx, post = fx.post;
    const allDocked = t >= BEAT.crestDock + 0.1;
    if (allDocked) {
      if (!body.docked) body.dock();
      // power up: a lit front up each machine in order, then the visor
      // after the pose lands the glow settles so the paint reads again
      const settle = 1 - 0.9 * smoothstep(span(t, BEAT.pose + 0.5, BEAT.faceoff + 0.2));
      for (const v of VANGUARD) {
        const r = c.rigs[v.machine], [a, b] = PW[v.slot];
        const k = span(t, a, b);
        r.setPower(k);
        powerLevel(r, v.machine, settle);
        r.setGlow((v.machine === 'darter' ? smoothstep(span(t, BEAT.visor - 0.05, BEAT.visor + 0.38)) : 0.35 + 0.65 * k) * (0.55 + 0.45 * settle));
      }
      c.rigs.gantry.setGrip(smoothstep(span(t, BEAT.pose - 0.1, BEAT.pose + 0.2)));
      c.rigs.fathom.setGrip(0);
      // the hero pose: stance lands on the stab with a little overshoot, then the breathing starts
      const p = this.pose;
      p.hero = outBack(span(t, BEAT.pose - 0.16, BEAT.pose + 0.3));
      p.breathe = Math.max(0, t - BEAT.pose); p.breatheK = smoothstep(span(t, BEAT.pose + 0.3, BEAT.pose + 1.2));
      p.walk = 0; p.walkK = 0; p.strike = 0; p.twist = 0;
      // body jolt from the last dock and the stance
      p.swayX = 0.02 * Math.exp(-6 * Math.max(0, t - BEAT.crestDock)) * Math.sin(Math.max(0, t - BEAT.crestDock) * 18);
      p.swayZ = 0;
      body.pose(p);
    } else {
      if (body.docked) body.undock();
      for (const m of this.movers) this.placeMover(m, t);
      // settle jolts: the Titan rocks a little each time something locks on
      this.joltUpper(t);
      body.titan.updateMatrixWorld(true);
      for (const m of this.movers) (m.rig as unknown as { refresh?: () => void }).refresh?.();
    }
    // letterbox, tint, mood
    const lb = smoothstep(span(t, 0, 0.45)) * (1 - smoothstep(span(t, BEAT.end - 0.25, BEAT.end + 0.4)));
    post.letterbox(lb, true);
    const mood = smoothstep(span(t, 0, 0.8));
    c.world.setMood(mood);
    post.tint(0xffb8e8, 0.12 * mood, true);
    post.vignette(0.32 + 0.18 * mood);
    // camera: the shot list, then the shake
    c.director.seek(Math.min(t, BEAT.end));
    this.shake(this.r);
  }

  /** Legs-and-core jolt while the arms and crest arrive (before the joints are handed to the body). */
  private joltUpper(t: number): void {
    const { body } = this;
    let jz = 0, jx = 0;
    const kick = (td: number, ax: number, az: number) => { const d = t - td; if (d > 0 && d < 1) { const e = Math.exp(-5.5 * d) * Math.sin(d * 16); jx += ax * e; jz += az * e; } };
    kick(BEAT.armRDock, 0, -0.012); kick(BEAT.armLDock, 0, 0.012); kick(BEAT.coreDock, 0.012, 0);
    body.upper.rotation.set(jx, 0, jz);
  }

  private placeMover(m: Mover, t: number): void {
    const { body } = this;
    const w = m.win;
    const u = span(t, w.t0, w.t0 + w.dur);
    const rig = m.rig;
    // parent: docked core, arms and crest ride the upper body; flying machines are in titan space
    const wantUpper = m.slot !== 'legs' && t >= w.tDock;
    const parent = wantUpper ? body.upper : body.titan;
    if (rig.root.parent !== parent) parent.add(rig.root);
    m.pos(t, _p);
    if (t >= w.tDock) _p.copy(TITAN.anchor[m.slot]);
    else _p.y += 0.5 * VEHICLE_SIZE[m.id].l * Math.abs(Math.sin(m.pitch(t))) * (1 - u); // pitch about the planted axle
    body.setLocal(rig, _p, t >= w.tDock ? 0 : m.yaw(t), t >= w.tDock ? 0 : m.pitch(t), t >= w.tDock ? 0 : m.roll(t));
    rig.setFold(m.slot, u);
    if (m.slot === 'armR') rig.setGrip(0.4);
    if (m.slot === 'armL') rig.setGrip(0);
  }

  // ------------------------------------------------------------------ the clock
  /** One fixed tick (real dt). Returns the sim time scale (hit-stop) for the rest of the game. */
  update(dt: number): number {
    if (!this.running) return 1;
    const { c } = this;
    const t0 = this.t;
    this.r += dt;
    this.t = seqTime(this.r);
    const t = this.t;
    // input: tap on the click; hold Enter to skip
    const I = c.input;
    if (t > 0.3 && (I.hit('space') || (I.hit('enter') && t > 0.6))) this.tap(t);
    if (t > 0.35 && I.held('enter') > 0.55) { this.skip(); return 1; }
    this.evalAt(t);
    // vehicle life (wheels, treads, rotors) for machines still in vehicle mode, after the fold pose
    for (const m of this.movers) if (t < m.driveUntil) {
      const s = (m.pos(t + 0.02, _a).distanceTo(m.pos(t - 0.02, _b)) / 0.04);
      m.rig.drive(dt, s, c.game.time);
    }
    // fold cues (sound + effect at the part), not the final clank (the lock replaces it)
    for (const m of this.movers) {
      const w = m.win, uA = span(t0, w.t0, w.t0 + w.dur), uB = span(t, w.t0, w.t0 + w.dur);
      if (uB <= uA) continue;
      for (const q of m.rig.foldCues(m.slot)) {
        if (q.u > uA && q.u <= uB && Math.abs(q.u - w.uDock) > 0.005) this.foldCue(m, q.cue, q.opts, q.part, q.fx);
      }
    }
    for (const e of this.events) if (e.t > t0 && e.t <= t) e.fn();
    c.game.focus.copy(this.body.titan.position);
    return dt > 0 ? Math.max(0.02, (t - t0) / dt) : 1;
  }

  private foldCue(m: Mover, cue: SfxCue, opts: SfxOpts | undefined, part: string | undefined, kind: string | undefined): void {
    const fx = this.c.fx;
    const p = m.rig.worldPos(part ?? '', new THREE.Vector3());
    this.sound(cue, { ...(opts ?? {}), gain: (opts?.gain ?? 1) * 0.72 }, p);
    const out = _a.copy(p).sub(m.rig.root.getWorldPosition(_b)).setY(0);
    if (out.lengthSq() < 0.01) out.set(0, 0, 1);
    out.normalize().add(_b.set(0, 0.7, 0)).normalize();
    const col = PAL.glow[m.id];
    if (kind === 'steam' || cue === 'hydraulic') fx.steam(p, out, { count: 7, size: 0.7, speed: 16 });
    else if (kind === 'flash') { fx.glint(p, { size: 2.6, color: col }); fx.light(p, { color: col, intensity: 40, life: 0.18 }); }
    else if (kind === 'sparks' || cue === 'clank') { fx.sparks(p, out, { count: 22, speed: 20, spread: 1.2, size: 0.16 }); fx.light(p, { color: PAL.goldHot, intensity: 40, life: 0.15 }); }
    else if (cue === 'ratchet') fx.sparks(p, out, { count: 10, speed: 14, spread: 0.9, size: 0.12 });
    else if (cue === 'slide') fx.sparks(p, out, { count: 8, speed: 10, spread: 0.5, size: 0.1, color: col });
    else fx.glint(p, { size: 1.4, color: col, intensity: 2, life: 0.25 }); // servo: a motor light blinks
  }

  private pan(p: THREE.Vector3): number { return THREE.MathUtils.clamp(_q.copy(p).project(this.c.camera).x * 0.8, -1, 1); }
  private sound(cue: SfxCue, opts: SfxOpts = {}, at?: THREE.Vector3): void {
    if (at && opts.pan === undefined) opts = { ...opts, pan: this.pan(at) };
    this.c.cue(cue, opts);
  }

  /** Hold Enter: jump to the formed Titan. */
  skip(): void {
    const { c } = this;
    this.stopAll();
    c.hud.hideTapRing();
    this.r = REAL_END - 0.6;
    this.t = seqTime(this.r);
    this.evalAt(this.t);
    c.hud.hideCard();
    this.sound('stab', { gain: 0.8 });
    this.skipped = true;
    this.finish();
  }

  private finish(): void {
    if (!this.running) return;
    this.running = false;
    this.stopAll();
    this.c.hud.hideCard();
    (this.c.audio as unknown as { setBed?: (b: Record<string, number>) => void }).setBed?.({ mood: 0, engine: 0, titan: 1 });
    this.onDone?.();
  }

  private stopAll(): void {
    for (const h of this.handles) h.stop();
    for (const j of this.jets) j.stop();
    for (const m of this.movers) m.trail?.stop();
    for (const a of Object.values(this.arcs)) a?.stop();
    this.handles = []; this.jets = []; this.arcs = {};
  }

  /** Real seconds the whole sequence takes. */
  get realLength(): number { return REAL_END; }
  /** debug: evaluate any sequence time without firing events (scrubbing tests) */
  seek(t: number): void { this.t = t; this.r = realTime(t); this.evalAt(t); }
}
