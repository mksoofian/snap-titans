/**
 * The level camera (fx + camera owner). It owns ctx.camera every tick (the src/camera director is used only for
 * hit-stop, never for shots, because it runs before fxcam in the tick and would be overwritten):
 *  - chase: per machine (Phoenix higher, Aspidochelone wider), C toggles near/far, speed widens the view, a gentle
 *    lean toward the Ridgeback during its tells, ground clamp.
 *  - call: one tracking shot over the drive, framing the five machines and the site.
 *  - build: the combine director, five or six shots framed from ctx.planInfo (beats and stage locks as played) and the
 *    Ridgeback's live position: wide and tracking two-shots that keep the Ember in frame, at most two close shots of
 *    0.8 s on stage locks. cam=wide: one fixed wide three-quarter view for the call and the build, no cuts, no shake.
 *  - strike (push in, hit-stop on contact, orbit on the crumble), breach look, win orbit.
 * Every hand-over blends from the live camera pose, so control always comes back cleanly. Shake is our own trauma
 * shake (deterministic noise from src/core/rng). No allocations in update().
 */
import * as THREE from 'three';
import { noise1 } from '../../core/rng';
import type { EmberLike, LevelSolid, MachineId, PlayCtx, Site } from '../types';
import { TITAN_FACE } from '../game/titan';
import { TEEN } from '../cast';
import { FP, FpView } from './fpview';

type Mode = 'chase' | 'call' | 'build' | 'strike' | 'breach' | 'win' | 'cut';
/** round 2 (R6): over-the-shoulder chase per machine. back / up: orbit distance and lift (m); side: shoulder offset to
 *  the right (m) so the machine never hides its own shots; look: pivot height above the root (m); pitch: resting pitch
 *  (rad, the sight lands on the ground ahead). The helicopter sits higher with a steeper rest pitch; the submarine wider. */
/** fight integrator 29 Nov (fix a): the camera orbits the MACHINE so it always sits in the lower third, a little left of
 *  the sight, whatever the aim pitch: mid = the body's centre height above the root (m), alpha = how far below the sight
 *  (rad) it sits on screen. back = distance to it, side = shoulder offset to the right (the shots fly past on the right). */
interface ChaseSpec { back: number; up: number; side: number; look: number; fov: number; pitch: number; mid: number; alpha: number }
type ChaseKind = MachineId | 'CHIMERA' | 'TITAN';
const CHASE: Record<ChaseKind, ChaseSpec> = {
  KITSUNE: { back: 12.5, up: 3.4, side: 3.2, look: 3.6, fov: 60, pitch: -0.1, mid: 1.5, alpha: 0.2 },
  BEHEMOTH: { back: 16, up: 4.4, side: 4.2, look: 4.8, fov: 58, pitch: -0.1, mid: 2.4, alpha: 0.2 },
  LADON: { back: 16, up: 4.8, side: 4.2, look: 5, fov: 58, pitch: -0.1, mid: 2.4, alpha: 0.2 },
  PHOENIX: { back: 19, up: 3.5, side: 6, look: 1.2, fov: 60, pitch: -0.2, mid: 1.8, alpha: 0.27 },
  ASPIDOCHELONE: { back: 19, up: 7.2, side: 5, look: 6.6, fov: 60, pitch: -0.12, mid: 2.8, alpha: 0.19 },
  CHIMERA: { back: 36, up: 6, side: 8, look: 9, fov: 58, pitch: -0.08, mid: 7, alpha: 0.17 },
  // round 3: the 26 m Grand Titan: far back and high, the orbit centre at its chest (15 m) so the sight looks past its
  // right shoulder at the monster; a wide shoulder offset keeps the giant on the left third, never over the target
  TITAN: { back: 50, up: 10, side: 15, look: 15, fov: 58, pitch: -0.1, mid: 15, alpha: 0.16 },
};
// round 3 (TEEN): the teen tug boat is 14.4 m tall (the military submarine 9.9 m): orbit its middle, further back and higher
if (TEEN) CHASE.ASPIDOCHELONE = { back: 28, up: 9, side: 6.5, look: 8, fov: 60, pitch: -0.12, mid: 6.2, alpha: 0.2 };
// round 4 integrator (TEEN): the teen CHIMERA is 15.6 m tall with 23.6 m wings: further back, higher and further to the
// right, so the beast sits on the left and its right wing stays clear of the sight (the HUD buttons cover the bottom)
if (TEEN) CHASE.CHIMERA = { back: 46, up: 12, side: 15, look: 11, fov: 58, pitch: -0.1, mid: 9, alpha: 0.04 };
const FAR = [1, 1.45];
/** R13: how much higher the body of a standing machine is than its vehicle (m): the orbit centre rises by this */
const STAND_MID: Record<MachineId, number> = { KITSUNE: 3.4, BEHEMOTH: 2.8, LADON: 3.8, PHOENIX: 2.2, ASPIDOCHELONE: 1.6 };
/** R13: orbit distance factor when standing (art pass: far enough that the walker sits in the lower third and never hides its shots) */
const STAND_BACK: Record<MachineId, number> = { KITSUNE: 1.55, BEHEMOTH: 1.3, LADON: 1.4, PHOENIX: 1.5, ASPIDOCHELONE: 1.1 };
/** consistency pass (cast=mil): ONE camera rule for the five standing forms, from each form's measured size (m: its
 *  height, or 0.75 x its length / span when that is bigger): orbit distance 1.85 x size, orbit centre at half its height,
 *  shoulder offset 0.42 x size, the orbit never steeper than 0.5 rad down (the old per-machine factors framed Phoenix at
 *  28 m and Aspidochelone's head off the frame) */
const MIL_STAND_SIZE: Record<MachineId, number> = { KITSUNE: 11.8, BEHEMOTH: 11, LADON: 12, PHOENIX: 9.5, ASPIDOCHELONE: 11.5 };
const MIL_STAND_H: Record<MachineId, number> = { KITSUNE: 11.8, BEHEMOTH: 11, LADON: 12, PHOENIX: 9, ASPIDOCHELONE: 9.7 };
const PITCH_MIN = -1.05, PITCH_MAX = 0.42;
/** seconds without look input before the camera eases back behind a moving machine */
const RECENTRE_AFTER = 1.2;
const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** R16 cutscene shot: [t0, t1) cutscene seconds; camera and look points in the site (or beast) frame, eased from a to b */
interface CutShot { t0: number; t1: number; p0: [number, number, number]; p1: [number, number, number]; l0: [number, number, number]; l1: [number, number, number]; fov0: number; fov1: number }
/** one shot of the combine director: [t0, t1) in build seconds; kind picks the framing */
interface BuildShot { t0: number; t1: number; kind: 'two' | 'track' | 'close' | 'crane' | 'rise'; side: number; at: THREE.Vector3; keys: string[] }

export class PlayCam {
  mode: Mode = 'chase';
  wide = false;
  target: THREE.Object3D | null = null;
  kind: ChaseKind = 'KITSUNE';
  /** R13: eased standing-form blend of the chased machine */
  standK = 0;
  far = 0;
  // live pose
  private pos = new THREE.Vector3(0, 10, -190);
  private look = new THREE.Vector3(0, 2, -170);
  private fov = 52;
  // blend from a frozen pose
  private bPos = new THREE.Vector3(); private bLook = new THREE.Vector3(); private bFov = 52; private bT = 0; private bDur = 0;
  // chase state
  private camYaw = 0; private camPitch = -0.1; private snap = true; private lean = 0; private leanT = 0; private leanAt = new THREE.Vector3();
  private idleLook = 9; private liftS = 0; private lockOff = 0; private fireK = 0; private surfK = 0; private lockK = 0;
  private pivot = new THREE.Vector3(); private fwd = new THREE.Vector3(); private near: LevelSolid[] = [];
  // cinematic state
  private clock = 0;
  private site = new THREE.Vector3();
  private shots: BuildShot[] = [];
  private shotIdx = -1;
  private emb = new THREE.Vector3(); private embHas = false;
  private cen = new THREE.Vector3(); private cenHas = false;
  private focus = new THREE.Vector3();
  private orbitA = 0;
  // shake
  private trauma = 0; private shakeClock = 0;
  // chimera owner 29 Nov (R9): the hold camera (close, side-on, both beasts in frame), blended over the chase
  private holdE: EmberLike | null = null; private holdK = 0; private holdSide = 1; private hPos = new THREE.Vector3(); private hLook = new THREE.Vector3();
  // R16 cutscene state: which, its shots, the hero shot and its clock
  private cutKind: 'chimera' | 'titan' | 'teen' | 'split' = 'chimera'; private cutLen = 6; private cutHigh = false; private cutShots: CutShot[] = []; private cutIdx = -1; private cutHeroT = -1;
  private cutYaw = 0; private cutAt = new THREE.Vector3();
  // scratch
  private wPos = new THREE.Vector3(); private wLook = new THREE.Vector3(); private v1 = new THREE.Vector3(); private v2 = new THREE.Vector3(); private v3 = new THREE.Vector3();
  private e = new THREE.Euler(); private q = new THREE.Quaternion();
  // round 5 integrator (TEEN): the first-person view option (fpview.ts), blended over the chase pose
  private fpv: FpView; private fpP = new THREE.Vector3(); private fpL = new THREE.Vector3();

  constructor(private ctx: PlayCtx) {
    this.wide = ctx.flags.get('cam') === 'wide';
    this.fpv = new FpView(ctx);
  }

  /** the first 'wide' framing: fixed three-quarter for the call and the build (R3 h) */
  private widePose(outPos: THREE.Vector3, outLook: THREE.Vector3): number {
    const r = Math.max(46, this.ctx.planInfo.site.radius);
    // fixer 2: about 60 m from the site (was 98 m: the beast was 80 px tall), high enough to look over the parked Ladon
    outPos.set(this.site.x - r * 0.7, this.site.y + r * 0.75, this.site.z - r * 0.82);
    outLook.set(this.site.x, this.site.y + 4, this.site.z);
    return 50;
  }

  private beginBlend(dur: number): void {
    this.bPos.copy(this.pos); this.bLook.copy(this.look); this.bFov = this.fov; this.bT = 0; this.bDur = dur;
  }

  chase(obj: THREE.Object3D, kind: ChaseKind): void {
    const wasCine = this.mode !== 'chase';
    const same = this.target === obj && !wasCine;
    this.target = obj; this.kind = kind; this.mode = 'chase';
    if (same) return;
    const S = CHASE[kind] ?? CHASE.KITSUNE;
    this.pivot.copy(obj.position);
    if (this.snap) { this.camYaw = obj.rotation.y; this.camPitch = S.pitch; return; }
    this.camYaw = obj.rotation.y; this.camPitch = S.pitch; this.idleLook = 0;
    this.beginBlend(wasCine ? 0.9 : 0.45);
  }
  cycle(): void { this.far = (this.far + 1) % FAR.length; }

  call(site: THREE.Vector3): void {
    this.site.copy(site); this.mode = 'call'; this.clock = 0; this.cenHas = false;
    if (this.wide) { this.fov = this.widePose(this.pos, this.look); this.bDur = 0; return; }
    this.beginBlend(1.1);
  }

  /** build the combine director's shot list from the plan as played (ctx.planInfo, rewritten by a retime) */
  build(site: Site, duration: number): void {
    this.site.copy(site.pos); this.mode = 'build'; this.clock = 0; this.shotIdx = -1;
    const P = this.ctx.planInfo, D = Math.max(1, duration || P.duration);
    const beat = (n: string, d: number): number => { const b = P.beats.find((x) => x.name === n); return b ? b.t : d; };
    const tBuild = Math.min(D * 0.6, beat('BUILD', D * 0.35)), tRise = Math.min(D - 0.6, beat('RISE', D * 0.88));
    const locks = P.locks.filter((l) => l.t > 0.5 && l.t < D);
    const closeA = locks[0], closeB = locks.length > 2 ? locks.find((l) => /head|tail/.test(l.stage)) ?? locks[locks.length - 2] : null;
    const S: BuildShot[] = [];
    const add = (t0: number, t1: number, kind: BuildShot['kind'], side: number, keys: string[] = []): void => {
      if (t1 - t0 < 0.25) return;
      S.push({ t0, t1, kind, side, at: new THREE.Vector3(), keys });
    };
    // 1 wide two-shot over the cluster and the burst; 2 a tracking orbit while the parts fly
    add(0, tBuild, 'two', 1);
    let t = tBuild;
    if (closeA && closeA.t - 0.25 > t) { add(t, closeA.t - 0.25, 'track', -1); add(closeA.t - 0.25, closeA.t + 0.55, 'close', 1, closeA.keys); t = closeA.t + 0.55; }
    if (closeB && closeB.t - 0.25 > t + 0.6 && closeB.t + 0.55 < tRise) { add(t, closeB.t - 0.25, 'crane', -1); add(closeB.t - 0.25, closeB.t + 0.55, 'close', -1, closeB.keys); t = closeB.t + 0.55; }
    if (tRise > t + 0.3) add(t, tRise, 'crane', 1);
    add(Math.max(t, tRise), D + 3, 'rise', 1);
    this.shots = S;
    if (this.wide) { this.fov = this.widePose(this.pos, this.look); this.bDur = 0; }
  }

  /** R16: the frozen-world transformation cutscene. 'chimera': a few hard-cut shots on the build at the site, timed from
   *  the stage locks as played (ctx.planInfo after the combine's cutscene clock): the gather and burst wide and high,
   *  the legs from low, the body and shield from high on the side, the head and the tail fan from the front three-quarter.
   *  Every camera stays outside the flight space (modules fly within about 31 m of the site centre, up to 30 m high).
   *  'titan': a slow rising orbit round CHIMERA. Cuts are hard (the opening one is under the call's white flash). */
  cutscene(kind: 'chimera' | 'titan', site: Site, duration: number): void {
    this.mode = 'cut'; this.cutKind = kind; this.clock = 0; this.cutIdx = -1; this.cutHeroT = -1; this.bDur = 0; this.trauma = 0;
    this.site.copy(site.pos);
    if (kind === 'titan') {
      // round 3: the frame of the titan cutscene is the giant's facing (TITAN_FACE: toward the camera, which looks
      // east over the harbour): x right, z toward the camera
      const ch = this.ctx.chimera; this.cutAt.copy(ch.pos); this.cutAt.y = this.ctx.level.groundY(ch.pos.x, ch.pos.z); this.cutYaw = TITAN_FACE.yaw; this.cutShots = [];
      return;
    }
    this.cutAt.copy(site.pos); this.cutYaw = site.yaw;
    const P = this.ctx.planInfo, D = Math.max(1, duration || P.duration);
    const L = P.locks.map((l) => l.t).filter((t) => t > 0.3 && t < D + 0.01).sort((a, b) => a - b);
    const tBuild = Math.min(D * 0.5, P.beats.find((b) => b.name === 'BUILD')?.t ?? D * 0.3);
    const tLegs = L.length >= 2 ? L[1] + 0.25 : D * 0.58, tBody = L.length >= 3 ? L[2] + 0.3 : D * 0.75;
    const S: CutShot[] = [];
    const add = (t0: number, t1: number, p0: CutShot['p0'], p1: CutShot['p1'], l0: CutShot['l0'], l1: CutShot['l1'], fov0: number, fov1: number): void => {
      if (t1 - t0 > 0.2) S.push({ t0, t1, p0, p1, l0, l1, fov0, fov1 });
    };
    // 1 the five at their marks, the cluster and the burst: wide, high, front-left, easing in
    add(0, tBuild + 0.15, [-64, 44, -58], [-52, 36, -48], [0, 8, 0], [0, 11, 2], 50, 48);
    // 2 legs lock (fore, then hind): low on the right flank, looking up the legs, a slow dolly toward the tail
    add(tBuild + 0.15, tLegs, [50, 3, 26], [48, 3.4, 14], [0, 6, 2], [0, 7, -2], 44, 42);
    // 3 belly and shield: high over the left-rear quarter, looking down onto the back
    add(tLegs, tBody, [-44, 34, -34], [-38, 31, -30], [0, 7, 0], [0, 8, 1], 46, 44);
    // 4 head and tail fan, the guns: front three-quarter at head height, the fan rising behind
    add(tBody, 1e9, [-27, 11, 33], [-22, 10, 28], [0, 8.5, 2], [0, 9, 1], 46, 43);
    this.cutShots = S;
  }
  /** round 4 (TEEN): the simple combine ('combine': ONE sweeping orbit in the beast's frame, from high and wide in front
   *  of it, round to a low front three-quarter for the hero pose; the beast faces the camera, which looks east over the
   *  harbour) and the split ('split': one wide front three-quarter shot, a slow pull back). No cuts. */
  teenCut(kind: 'combine' | 'split', beast: Site, duration: number, fromTitan: boolean): void {
    this.mode = 'cut'; this.cutKind = kind === 'combine' ? 'teen' : 'split'; this.clock = 0; this.cutIdx = -1; this.cutHeroT = -1; this.bDur = 0; this.trauma = 0;
    this.site.copy(beast.pos); this.cutAt.copy(beast.pos); this.cutAt.y = this.ctx.level.groundY(beast.pos.x, beast.pos.z); this.cutYaw = beast.yaw;
    this.cutLen = Math.max(1, duration); this.cutHigh = fromTitan; this.cutShots = [];
  }
  /** R16: the finished giant's hero shot (hard cut): low front three-quarter, looking up, a small push in */
  cutHero(): void {
    if (this.mode !== 'cut' || this.cutKind === 'teen' || this.cutKind === 'split') return;
    this.cutHeroT = 0; this.bDur = 0;
    const ch = this.ctx.chimera;
    if (this.cutKind === 'chimera') { this.cutAt.copy(ch.pos); this.cutYaw = ch.yaw; }
  }
  /** site / beast frame point (x right, y up, z forward) to the world */
  private cutPt(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const c = Math.cos(this.cutYaw), s = Math.sin(this.cutYaw), A = this.cutAt;
    return out.set(A.x + x * c + z * s, A.y + y, A.z - x * s + z * c);
  }
  private cutPose(dt: number, P: THREE.Vector3, Lk: THREE.Vector3): number {
    const lerp3 = (a: number[], b: number[], k: number, out: THREE.Vector3): THREE.Vector3 => this.cutPt(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, out);
    if (this.cutKind === 'titan') {
      // round 3: four shots in the giant's frame (it faces the camera; the harbour is behind it): CHIMERA rears (low
      // three-quarter), the five colours burst (wide and high), the giant rises (low, looking up as it stands), the
      // hero pose (a small push in, the cranes and ships behind)
      const t = this.clock;
      if (t < 1.2) { const k = smooth(t / 1.2); lerp3([-30, 4, 40], [-27, 5, 36], k, P); lerp3([0, 8, 0], [0, 10, 0], k, Lk); if (this.cutIdx !== 0) { this.cutIdx = 0; this.bDur = 0; } return 46; }
      if (t < 2.2) { const k = smooth((t - 1.2) / 1.0); lerp3([22, 20, 70], [18, 18, 64], k, P); lerp3([0, 9, 0], [0, 10, 0], k, Lk); if (this.cutIdx !== 1) { this.cutIdx = 1; this.bDur = 0; } return 52; }
      if (t < 4.4) { const k = smooth((t - 2.2) / 2.2); lerp3([-14, 2.2, 52], [-12, 2.6, 48], k, P); lerp3([0, 6, 0], [0, 17, 0], k, Lk); if (this.cutIdx !== 2) { this.cutIdx = 2; this.bDur = 0; } return 52 - 2 * k; }
      const k = smooth((t - 4.4) / 1.0); lerp3([-18, 4, 54], [-16, 4.5, 48], k, P); lerp3([0, 15, 0], [0, 15.5, 0], k, Lk);
      if (this.cutIdx !== 3) { this.cutIdx = 3; this.bDur = 0; }
      return 48 - 2 * k;
    }
    if (this.cutKind === 'teen' || this.cutKind === 'split') {
      const t = this.clock, orbit = (th: number, r: number, y: number, out: THREE.Vector3): THREE.Vector3 => this.cutPt(Math.sin(th) * r, y, Math.cos(th) * r, out);
      if (this.cutIdx !== 0) { this.cutIdx = 0; this.bDur = 0; }
      if (this.cutKind === 'split') {
        const k = smooth(t / Math.max(0.5, this.cutLen)), h = this.cutHigh ? 1.5 : 1;
        // from behind-left of the beast: most of the five land on this side, toward the camera
        orbit(2.75 + 0.1 * k, (68 + 8 * k) * h, (19 + 3 * k) * h, P); this.cutPt(0, 8 * h, 0, Lk);
        return 50;
      }
      // the build sweeps round the front (+40 deg to -10 deg, 66 m to 52 m, 24 m to 9 m up), then the hero pose
      // keeps turning a little, lower and closer, looking up at the head
      const wake = Math.max(1, this.cutLen - 1.5);
      if (t < wake) {
        const u = t / wake, k = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
        orbit((40 - 50 * k) * Math.PI / 180, 66 - 14 * k, 24 - 15 * k, P);
        this.cutPt(0, 6 + 3 * k, k, Lk);
        return 50 - 5 * k;
      }
      const k = smooth((t - wake) / 1.6);
      orbit((-10 - 8 * k) * Math.PI / 180, 52 - 12 * k, 9 - 5.5 * k, P);
      this.cutPt(0, 9 + 2 * k, 1 + 1.5 * k, Lk);
      return 45 - 3 * k;
    }
    if (this.cutHeroT >= 0) {
      this.cutHeroT += dt;
      const k = smooth(this.cutHeroT / 1.6);
      lerp3([25, 2.4, 36], [20, 2.8, 30], k, P);
      lerp3([0, 11, 3], [0, 11.5, 3], k, Lk);
      return 46 - 2 * k;
    }
    const C = this.ctx.combine, t = C.running ? C.time : C.done ? C.duration : this.clock;
    let i = 0;
    while (i < this.cutShots.length - 1 && t >= this.cutShots[i].t1) i++;
    const sh = this.cutShots[i];
    if (!sh) { this.cutPt(-60, 40, -54, P); this.cutPt(0, 9, 0, Lk); return 48; }
    if (i !== this.cutIdx) { this.cutIdx = i; this.bDur = 0; }
    const k = smooth((t - sh.t0) / Math.max(0.3, Math.min(sh.t1, sh.t0 + 3) - sh.t0));
    lerp3(sh.p0, sh.p1, k, P); lerp3(sh.l0, sh.l1, k, Lk);
    return sh.fov0 + (sh.fov1 - sh.fov0) * k;
  }

  strike(target: THREE.Vector3): void { this.mode = 'strike'; this.clock = 0; this.focus.copy(target); this.orbitA = -1; this.beginBlend(0.35); }
  crumble(): void { if (this.mode === 'strike') this.orbitA = this.clock; }
  breach(at: THREE.Vector3): void { this.mode = 'breach'; this.clock = 0; this.focus.copy(at); this.beginBlend(0.5); }
  win(at: THREE.Vector3): void {
    this.mode = 'win'; this.clock = 0; this.focus.copy(at);
    this.orbitA = Math.atan2(this.pos.x - at.x, this.pos.z - at.z);
    this.beginBlend(1.2);
  }
  release(): void { if (this.target) this.chase(this.target, this.kind); else this.mode = 'chase'; }
  /** skip: a hard cut (the white flash covers it) */
  cut(): void { this.bDur = 0; this.snap = true; }

  shake(amount: number): void {
    if (this.wide && (this.mode === 'build' || this.mode === 'call')) return;
    this.trauma = Math.min(1.3, this.trauma + amount);
  }
  /** the Ridgeback is about to come up: lean toward it for `seconds` */
  threat(at: THREE.Vector3, seconds: number): void { this.leanAt.copy(at); this.leanT = seconds + 0.6; }

  /** chimera owner: start / end the hold camera. The side is picked once (the side the camera is already on) */
  hold(e: EmberLike | null): void {
    if (e && !this.holdE) {
      const ch = this.ctx.chimera;
      const ux = e.pos.x - ch.pos.x, uz = e.pos.z - ch.pos.z, L = Math.hypot(ux, uz) || 1;
      this.holdSide = (this.pos.x - ch.pos.x) * (uz / L) + (this.pos.z - ch.pos.z) * (-ux / L) >= 0 ? 1 : -1;
    }
    this.holdE = e;
  }
  /** the two beasts side-on: CHIMERA's head and the held Ridgeback in one frame, outside both bodies */
  private holdPose(P: THREE.Vector3, Lk: THREE.Vector3): void {
    const ch = this.ctx.chimera, e = this.holdE;
    if (!e) return;
    const h = ch.headPos(this.v1);
    const ux0 = e.pos.x - ch.pos.x, uz0 = e.pos.z - ch.pos.z, L = Math.hypot(ux0, uz0) || 1, ux = ux0 / L, uz = uz0 / L;
    const nx = uz * this.holdSide, nz = -ux * this.holdSide;
    const mx = (h.x + e.pos.x) / 2 - ux * 2, mz = (h.z + e.pos.z) / 2 - uz * 2, my = Math.max(h.y, e.root.position.y + 5) - 1;
    P.set(mx + nx * 44 - ux * 6, my + 9, mz + nz * 44 - uz * 6);
    Lk.set(mx, my - 1, mz);
  }
  /** never inside CHIMERA (a 34 m beast: 24 m from its centre) or a live Ridgeback (18 m): pushed out sideways */
  private outOfBeasts(P: THREE.Vector3): void {
    const ch = this.ctx.chimera;
    const push = (x: number, z: number, r: number): void => {
      const dx = P.x - x, dz = P.z - z, d = Math.hypot(dx, dz);
      if (d >= r) return;
      const ux = d > 0.01 ? dx / d : 1, uz = d > 0.01 ? dz / d : 0;
      P.x = x + ux * r; P.z = z + uz * r;
    };
    if (ch.active) push(ch.pos.x, ch.pos.z, ch.bodyR ? ch.bodyR + 6 : 24); // round 4: the teen beast is 21.7 m long
    for (const e of this.ctx.embers ?? [this.ctx.ember]) if (e.spawned !== false && e.state !== 'dead' && e.exposed) push(e.pos.x, e.pos.z, 18);
  }
  /** never inside a building, a prop or a wreck: lift the camera above any solid it stands in */
  private outOfSolids(P: THREE.Vector3): void {
    const L = this.ctx.level;
    if (!L.solidsNear) return;
    L.solidsNear(P.x, P.z, 4, this.near);
    for (let j = 0; j < this.near.length; j++) {
      const sd = this.near[j];
      if (!sd.active || sd.kind === 'berm') continue;
      if (Math.hypot(sd.x - P.x, sd.z - P.z) < sd.r + 3) { const top = L.groundY(sd.x, sd.z) + sd.h + 2.5; if (P.y < top) P.y = top; }
    }
    const W = this.ctx.horde?.wrecks;
    if (W) for (const w of W) {
      if (!w.on) continue;
      const fx = Math.sin(w.yaw), fz = Math.cos(w.yaw), dx = P.x - w.x, dz = P.z - w.z;
      const along = Math.max(-17, Math.min(17, dx * fx + dz * fz)), off = Math.hypot(dx - fx * along, dz - fz * along);
      if (off < 9) { const top = L.groundY(w.x, w.z) + 11; if (P.y < top) P.y = top; }
    }
  }

  reset(): void { this.holdE = null; this.holdK = 0; this.mode = 'chase'; this.snap = true; this.trauma = 0; this.leanT = 0; this.lean = 0; this.bDur = 0; this.shotIdx = -1; this.embHas = false; }

  /** live Ridgeback point the cameras frame (body when up, the bulge in a tell, the burrow head otherwise), smoothed */
  private ember(dt: number): THREE.Vector3 {
    const em = this.ctx.ember;
    if (em.exposed || em.state === 'dead') em.aimPoint(this.v3);
    else if (em.state === 'tell') this.v3.set(em.target.x, 2, em.target.z);
    else this.v3.set(em.pos.x, 2, em.pos.z);
    if (!this.embHas) { this.emb.copy(this.v3); this.embHas = true; } else this.emb.lerp(this.v3, 1 - Math.exp(-dt * 2.5));
    return this.emb;
  }

  /** a two-shot: the forming beast at the site and the Ember both in frame. side swings the camera left/right */
  private twoShot(side: number, height: number, distK: number, drift: number, outPos: THREE.Vector3, outLook: THREE.Vector3): number {
    const S = this.site, E = this.emb;
    let dx = E.x - S.x, dz = E.z - S.z;
    let L = Math.hypot(dx, dz);
    if (L < 1) { dx = 0; dz = 1; L = 1; }
    const ux = dx / L, uz = dz / L;
    const a = side * (0.62 + drift); // radians off the line, behind the site
    const ca = Math.cos(a), sa = Math.sin(a);
    const bx = -(ux * ca - uz * sa), bz = -(ux * sa + uz * ca);
    const R = Math.min(150, Math.max(56, 0.5 * Math.min(L, 160) + 36)) * distK;
    outPos.set(S.x + bx * R, S.y + height, S.z + bz * R);
    const lk = Math.min(L * 0.42, 45);
    outLook.set(S.x + ux * lk, S.y + 5, S.z + uz * lk);
    return L > 110 ? 56 : 50;
  }

  private groundClamp(p: THREE.Vector3, min: number): void {
    const g = this.ctx.level.groundY(p.x, p.z) + min;
    if (p.y < g) p.y = g;
  }

  update(dt: number): void {
    this.clock += dt;
    this.shakeClock += dt;
    this.trauma *= Math.exp(-3.2 * dt); if (this.trauma < 0.002) this.trauma = 0;
    const em = this.ember(dt);
    let fov = 52;
    const P = this.wPos, Lk = this.wLook;
    this.fpv.input();
    if (this.mode !== 'chase') this.fpv.off();
    switch (this.mode) {
      case 'chase': {
        fov = this.chasePose(dt, P, Lk);
        const want = this.holdE && this.kind === 'CHIMERA' ? 1 : 0;
        this.holdK += (want - this.holdK) * (1 - Math.exp(-dt * (want ? 4 : 3)));
        if (this.holdK > 0.002) {
          if (this.holdE) this.holdPose(this.hPos, this.hLook);
          const w = smooth(this.holdK);
          P.lerp(this.hPos, w); Lk.lerp(this.hLook, w); fov += (50 - fov) * w;
          this.outOfBeasts(P); this.outOfSolids(P);
        }
        // round 5 integrator (TEEN): first person for a standing robot, CHIMERA and the Grand Titan (vehicles: chase)
        if (this.target) {
          const ff = this.fpv.pose(this.kind, this.target, this.camYaw, this.camPitch, dt, this.fpP, this.fpL, this.standK);
          if (FP.k > 0) { const w = smooth(FP.k); P.lerp(this.fpP, w); Lk.lerp(this.fpL, w); fov += (ff - fov) * w; }
        }
        break;
      }
      case 'call': {
        if (this.wide) { fov = this.widePose(P, Lk); break; }
        // centroid of the five machines (they converge on the site): high three-quarter tracking shot
        const U = this.ctx.machines.units; let n = 0; this.v1.set(0, 0, 0);
        for (const id in U) { const u = U[id as MachineId]; this.v1.x += u.root.position.x; this.v1.z += u.root.position.z; n++; }
        this.v1.multiplyScalar(1 / Math.max(1, n));
        if (!this.cenHas) { this.cen.copy(this.v1); this.cenHas = true; } else this.cen.lerp(this.v1, 1 - Math.exp(-dt * 1.5));
        const k = smooth(this.clock / 5);
        const r = 70 + 12 * k;
        P.set(this.cen.x - r * 0.55, 30 + 8 * k, this.cen.z - r * 0.85);
        Lk.set(this.cen.x * 0.6 + this.site.x * 0.4, 3, this.cen.z * 0.6 + this.site.z * 0.4);
        fov = 52; break;
      }
      case 'build': fov = this.wide ? this.widePose(P, Lk) : this.buildPose(P, Lk); break;
      case 'cut': fov = this.cutPose(dt, P, Lk); this.outOfSolids(P); break;
      case 'strike': {
        // push in on the core from the side of CHIMERA's head; after contact, a slow orbit on the crumble
        const F = this.focus;
        const head = this.ctx.chimera.headPos(this.v1);
        let dx = F.x - head.x, dz = F.z - head.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
        if (this.orbitA < 0) {
          // fixer 2: beside the head (about 18 m off the head-core line, 6 m up), aimed between head and core, so the
          // lens is never inside the carapace and the five-bank pulse and the core read in one frame
          const k = smooth(this.clock / 1.4);
          // chimera owner: 40 m off the line (21 m put the lens inside the lunging beast's carapace)
          const mx = (head.x + F.x) / 2, mz = (head.z + F.z) / 2, side = (40 - 5 * k) * this.holdSide;
          P.set(mx + dz * side - dx * 8, head.y + 8 - 2 * k, mz - dx * side - dz * 8);
          Lk.set(mx, (head.y + F.y) / 2, mz); fov = 50 - 6 * k;
        } else {
          // the orbit starts on that side and swings round the front of the core, away from the beast's body
          const a0 = Math.atan2(dz, -dx), s = this.clock - this.orbitA;
          const a = a0 - s * 0.35, r = 30 + s * 3;
          P.set(F.x + Math.sin(a) * r, F.y + 8 + s * 1.2, F.z + Math.cos(a) * r);
          Lk.set(F.x, F.y - 1, F.z); fov = 44;
        }
        break;
      }
      case 'breach': {
        const F = this.focus;
        this.v1.copy(this.pos).sub(F); this.v1.y = 0; const L = this.v1.length() || 1; this.v1.multiplyScalar(1 / L);
        const r = Math.max(45, Math.min(70, L));
        P.set(F.x + this.v1.x * r, F.y + 16, F.z + this.v1.z * r);
        Lk.set(F.x, F.y + 8, F.z); fov = 50;
        if (this.clock > 2.2) this.release();
        break;
      }
      case 'win': {
        const F = this.focus, a = this.orbitA + this.clock * 0.09, r = 58;
        P.set(F.x + Math.sin(a) * r, F.y + 16, F.z + Math.cos(a) * r);
        Lk.set(F.x, F.y + 3, F.z); fov = 44; break;
      }
    }
    if (this.mode !== 'win' && this.mode !== 'build' && this.mode !== 'call') this.groundClamp(P, 1.6);
    else this.groundClamp(P, 2.5);
    // chimera owner: the strike, the crumble orbit, the breach look and the win orbit never end up inside a building,
    // CHIMERA's body or a Ridgeback
    if (this.mode === 'strike' || this.mode === 'win' || this.mode === 'breach') { this.outOfBeasts(P); this.outOfSolids(P); }
    // blend from the frozen pose
    if (this.bDur > 0 && this.bT < this.bDur) {
      this.bT += dt;
      const w = smooth(this.bT / this.bDur);
      P.lerpVectors(this.bPos, P, w); Lk.lerpVectors(this.bLook, Lk, w); fov = this.bFov + (fov - this.bFov) * w;
    }
    this.pos.copy(P); this.look.copy(Lk); this.fov = fov;
    // R11: the aim ray is the camera's own (before shake): the sight is the screen centre
    const A = this.ctx.aim;
    if (A) { A.origin.copy(P); A.dir.subVectors(Lk, P).normalize(); }
    this.snap = false;
    // write the camera, then the shake on top
    const cam = this.ctx.camera;
    cam.position.copy(P);
    cam.up.set(0, 1, 0);
    cam.lookAt(Lk);
    // round 5 integrator (TEEN first person): half the shake, and no roll unless the hit is big (the horizon stays level)
    const fpk = FP.k, tr = this.trauma * this.trauma * (1 - 0.5 * fpk), roll = fpk > 0 && this.trauma < 0.6 ? 1 - fpk : 1;
    if (tr > 0) {
      const t = this.shakeClock * 22, a = THREE.MathUtils.degToRad(2.4) * tr;
      this.e.set(noise1(t, 101) * a, noise1(t, 202) * a, noise1(t * 0.8, 303) * a * 1.3 * roll, 'YXZ');
      cam.quaternion.multiply(this.q.setFromEuler(this.e));
      this.v2.set(noise1(t, 404), noise1(t, 505), 0).multiplyScalar(0.6 * tr).applyQuaternion(cam.quaternion);
      cam.position.add(this.v2);
    }
    if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    void em;
  }

  private chasePose(dt: number, P: THREE.Vector3, Lk: THREE.Vector3): number {
    const T = this.target;
    if (!T) { P.copy(this.pos); Lk.copy(this.look); return this.fov; }
    const ctx = this.ctx, C = ctx.controls, A = ctx.aim, em = ctx.ember;
    const S = CHASE[this.kind] ?? CHASE.KITSUNE, far = FAR[this.far];
    const tp = T.position;
    const wrapA = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
    // pivot: eased follow of the machine (the orbit itself turns at once with the mouse / stick)
    // R19 (cast=mil): the machines are quicker: the pivot follows tighter (lag ~ speed / 18 m) so the camera never hides
    // where you are going
    if (this.snap) this.pivot.copy(tp); else this.pivot.lerp(tp, 1 - Math.exp(-dt * (TEEN ? 12 : 18)));
    const mech = this.kind !== 'CHIMERA' && this.kind !== 'TITAN';
    const U = mech ? ctx.machines.units[this.kind as MachineId] : null;
    const spd = U ? Math.abs(U.speed) : 0, sk = Math.min(1, spd / 26);
    // ---- orbit: look input, a bot / test lookAt, lock-on, or a slow recentre behind a moving machine
    const lx = C ? C.lookX : 0, ly = C ? C.lookY : 0, tgt = C ? C.lookTarget : null;
    const lockOn = !!A && A.lockOn && em.state !== 'dead';
    if (lx !== 0 || ly !== 0) this.idleLook = 0; else this.idleLook += dt;
    this.camPitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, this.camPitch + ly));
    if (lockOn) {
      // frame the player and the Ridgeback together: yaw onto the line from me to it (the player keeps pitch and a
      // small yaw offset; nothing bends the sight onto the target)
      if (em.exposed) em.aimPoint(this.v1); else if (em.state === 'tell') this.v1.copy(em.target); else this.v1.copy(em.pos);
      this.lockOff = Math.max(-0.35, Math.min(0.35, this.lockOff - lx));
      const want = Math.atan2(this.v1.x - tp.x, this.v1.z - tp.z) + this.lockOff;
      this.camYaw += wrapA(want - this.camYaw) * (1 - Math.exp(-dt * 5));
      const dist = Math.hypot(this.v1.x - tp.x, this.v1.z - tp.z);
      this.lockK += (Math.min(0.45, Math.max(0, (dist - 30) / 200)) - this.lockK) * (1 - Math.exp(-dt * 2));
    } else {
      this.lockOff = 0; this.lockK *= Math.exp(-dt * 2);
      this.camYaw -= lx;
      if (tgt) {
        // point the screen centre at the target (from where the camera is now; converges in a few ticks)
        const dx = tgt.x - this.pos.x, dy = tgt.y - this.pos.y, dz = tgt.z - this.pos.z;
        const k = 1 - Math.exp(-dt * 10);
        this.camYaw += wrapA(Math.atan2(dx, dz) - this.camYaw) * k;
        this.camPitch += (Math.max(PITCH_MIN, Math.min(PITCH_MAX, Math.atan2(dy, Math.hypot(dx, dz)))) - this.camPitch) * k;
        this.idleLook = 0;
      } else if (this.idleLook > RECENTRE_AFTER && spd > 2 && FP.k <= 0) { // (never in first person: the view is yours)
        const k = 1 - Math.exp(-dt * (TEEN ? 1.4 : 2.2) * Math.min(1, spd / 10));
        this.camYaw += wrapA(T.rotation.y - this.camYaw) * k;
        this.camPitch += (S.pitch - this.camPitch) * k;
      }
    }
    if (this.snap) { this.camYaw = T.rotation.y; this.camPitch = S.pitch; }
    this.camYaw = wrapA(this.camYaw);
    // ---- pull back a little while firing and while the Ridgeback is up nearby
    const firing = !!C && C.down('fire');
    this.fireK += ((firing ? 1 : 0) - this.fireK) * (1 - Math.exp(-dt * 4));
    const up = em.exposed && em.state !== 'dead' && Math.hypot(em.pos.x - tp.x, em.pos.z - tp.z) < 170;
    this.surfK += ((up ? 1 : 0) - this.surfK) * (1 - Math.exp(-dt * 1.5));
    const pull = Math.min(1.3, (1 + 0.1 * this.fireK + 0.1 * this.surfK + 0.6 * this.lockK) * (1 + 0.08 * sk));
    // R13: a standing machine is framed a little closer and lower (looking up at the walker), centred on its body
    const U2 = mech ? ctx.machines : null;
    const fk = U2 && U2.formK ? U2.formK(this.kind as MachineId) : 0;
    this.standK += (fk - this.standK) * (1 - Math.exp(-dt * 3));
    const mk: MachineId = mech ? this.kind as MachineId : 'KITSUNE';
    const milS = !TEEN && mech ? MIL_STAND_SIZE[mk] : 0, sK = this.standK;
    const back = milS ? (S.back * far * (1 - sK) + 1.85 * milS * sK) * pull : S.back * far * pull * (1 + (STAND_BACK[mk] - 1) * this.standK);
    const sideK = milS ? ((1 - sK) * S.side * far + 0.42 * milS * sK) / (S.side * far) : 1 + 0.5 * this.standK;
    const sy = Math.sin(this.camYaw), cy = Math.cos(this.camYaw), sp = Math.sin(this.camPitch), cp = Math.cos(this.camPitch);
    const F = this.fwd.set(sy * cp, sp, cy * cp);
    const px = this.pivot.x, py = this.pivot.y + (milS ? S.mid * (1 - sK) + 0.5 * MIL_STAND_H[mk] * sK : S.mid + this.standK * STAND_MID[mk]), pz = this.pivot.z;
    // the line from the camera to the machine is the sight line turned down by alpha: the machine stays at the same
    // screen spot (lower third) at any pitch; right of the camera = (-cos yaw, 0, sin yaw)
    const pd = Math.max(milS ? -1.2 + 0.7 * sK : -1.2, this.camPitch - S.alpha * (1 + 0.2 * this.standK)), cd = Math.cos(pd), sd = Math.sin(pd);
    P.set(px - sy * cd * back - cy * S.side * far * sideK, py - sd * back, pz - cy * cd * back + sy * S.side * far * sideK);
    if (this.kind === 'TITAN') {
      // round 3: the giant's camera keeps its height (about its chest, rising a little as the sight looks down): an
      // orbit that followed the pitch put the lens 40-60 m up over a 26 m giant and the monster shrank to a blot
      const down = Math.max(0, -this.camPitch);
      P.set(px - sy * back - cy * S.side * far, py + S.up * 0.4 + down * 14, pz - cy * back + sy * S.side * far);
    }
    // lean: rise a touch during a nearby tell
    this.leanT = Math.max(0, this.leanT - dt);
    const want = this.leanT > 0 && this.leanAt.distanceToSquared(tp) < 160 * 160 ? 1 : 0;
    this.lean += (want - this.lean) * (1 - Math.exp(-dt * 2.5));
    P.y += 2 * this.lean;
    this.clearLine(px, py, pz, P, T, dt);
    Lk.copy(P).addScaledVector(F, 60);
    if (A) { A.yaw = this.camYaw; A.pitch = this.camPitch; }
    return S.fov * (far > 1 ? 0.95 : 1) + 6 * sk;
  }

  /** never clip: lift the camera so the line from the pivot to it clears the ground, the props and the other machines
   *  (lifting keeps the orbit's direction, so the sight does not swing) */
  private clearLine(px: number, py: number, pz: number, P: THREE.Vector3, T: THREE.Object3D, dt: number): void {
    const L = this.ctx.level, U = this.ctx.machines.units;
    let need = -Infinity;
    for (let i = 1; i <= 5; i++) {
      const k = i / 5, x = px + (P.x - px) * k, z = pz + (P.z - pz) * k;
      let floor = L.groundY(x, z) + (i === 5 ? 1.8 : 1.0);
      // near the pivot only the ground counts (a prop or a machine beside mine must not throw the camera up); the
      // outer part of the line must clear props and the other machines
      if (k > 0.4 && L.solidsNear) {
        L.solidsNear(x, z, 1.5, this.near);
        for (let j = 0; j < this.near.length; j++) {
          const s = this.near[j];
          if (!s.active || s.kind === 'berm') continue;
          if (Math.hypot(s.x - x, s.z - z) < s.r + 1.2) floor = Math.max(floor, L.groundY(s.x, s.z) + s.h + 1.2);
        }
      }
      if (k > 0.7) for (const id in U) {
        const u = U[id as MachineId];
        if (u.root === T || !u.inVehicle) continue;
        const q = u.root.position;
        if (Math.hypot(q.x - x, q.z - z) < 5) floor = Math.max(floor, q.y + 6);
      }
      // the point at k must be above floor: P.y >= py + (floor - py) / k
      need = Math.max(need, py + (floor - py) / k);
    }
    // up at once (never clip), down gently (no pumping over props); at most 25 m
    const lift = Math.min(25, Math.max(0, need - P.y));
    this.liftS = lift >= this.liftS || this.snap ? lift : this.liftS + (lift - this.liftS) * (1 - Math.exp(-dt * 3));
    P.y += this.liftS;
  }

  private buildPose(P: THREE.Vector3, Lk: THREE.Vector3): number {
    const t = this.ctx.combine.running ? this.ctx.combine.time : this.clock;
    let i = 0;
    while (i < this.shots.length - 1 && t >= this.shots[i].t1) i++;
    const sh = this.shots[i];
    if (!sh) { return this.twoShot(1, 26, 1, 0, P, Lk); }
    if (i !== this.shotIdx) {
      const prev = this.shotIdx; this.shotIdx = i;
      if (sh.kind === 'close') this.closePoint(sh);
      // tracking shots blend in; close shots and the first cut are hard cuts
      if (prev >= 0 && sh.kind !== 'close' && this.shots[prev].kind !== 'close') this.beginBlend(0.6);
      else if (prev < 0) this.beginBlend(0.8);
      else this.bDur = 0;
    }
    const s = t - sh.t0, k = Math.min(1, s / Math.max(0.3, sh.t1 - sh.t0));
    switch (sh.kind) {
      case 'two': return this.twoShot(sh.side, 24 - 4 * k, 1.05, 0.1 * k, P, Lk);
      case 'track': return this.twoShot(sh.side, 14 + 4 * k, 0.85, -0.25 + 0.4 * k, P, Lk);
      case 'crane': return this.twoShot(sh.side, 30 + 10 * k, 1.0, 0.15 - 0.2 * k, P, Lk);
      case 'close': {
        // fixer 2 (R3 f): never a close shot while the Ridgeback attacks: hold a wide two-shot of the beast and the Ember
        const es = this.ctx.ember.state;
        if (es === 'tell' || es === 'breach' || es === 'slam') return this.twoShot(sh.side, 22, 1.0, 0, P, Lk);
        // 0.8 s on the locking modules, from the site-facing side, a small push
        // the camera stays OUTSIDE the forming body (the beast is about 34 m long): on the lock's side of the site,
        // at least 30 m from its centre, a little above the lock, pushing in 3 m
        const A = sh.at;
        this.v1.set(A.x - this.site.x, 0, A.z - this.site.z); const L = this.v1.length();
        if (L < 2) this.v1.set(sh.side, 0, 0.4); this.v1.normalize();
        const side = this.v2.set(this.v1.z, 0, -this.v1.x).multiplyScalar(0.55 * sh.side);
        this.v1.add(side).normalize();
        // telephoto from outside the build circle: flying parts never pass between the lens and close to it
        const r = Math.max(this.ctx.planInfo.site.radius + 8, L + 30) - 3 * k;
        P.set(this.site.x + this.v1.x * r, A.y + 9, this.site.z + this.v1.z * r);
        Lk.copy(A); return 24 - 2 * k;
      }
      case 'rise': {
        // low hero angle on the standing beast, the Ember beyond it
        const S = this.site, E = this.emb;
        let dx = E.x - S.x, dz = E.z - S.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
        const r = 44 - 4 * k;
        P.set(S.x - dx * r + dz * 16, S.y + 4 + 2 * k, S.z - dz * r - dx * 16);
        Lk.set(S.x + dx * 10, S.y + 9, S.z + dz * 10); return 48;
      }
    }
    return 50;
  }

  private closePoint(sh: BuildShot): void {
    const C = this.ctx.combine;
    if (C.nextRing && Number.isFinite(C.nextRing(sh.at))) { sh.at.y = Math.max(sh.at.y, 3); return; }
    // else: where the stage's modules sit in the finished beast (last frame of the baked plan), in the world
    const M = this.ctx.machines.modules, plan = this.ctx.plan;
    sh.at.set(0, 0, 0); let n = 0;
    for (const k of sh.keys) {
      const idx = plan ? plan.header.keys.indexOf(k) : -1;
      if (plan && idx >= 0) {
        const o = ((plan.header.frames - 1) * plan.header.keys.length + idx) * plan.header.stride;
        sh.at.x += plan.data[o] + this.site.x; sh.at.y += plan.data[o + 1] + this.site.y; sh.at.z += plan.data[o + 2] + this.site.z; n++;
        continue;
      }
      const m = M[k]; if (!m) continue; m.obj.getWorldPosition(this.v2); sh.at.add(this.v2); n++;
    }
    if (n) sh.at.multiplyScalar(1 / n); else sh.at.set(this.site.x, this.site.y + 6, this.site.z);
    // aim at where they will be: the locks finish within the shot, so bias toward the beast's body height
    sh.at.y = Math.max(sh.at.y, 3);
  }
}
