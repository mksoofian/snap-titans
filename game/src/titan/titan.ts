/**
 * The Titan after the sequence: owns the docked rigs' joints. Idle = the hero stance breathing; W/S walk with a heavy
 * procedural gait (footfalls slam the world, shake the camera, throw dust), A/D turn, K the Five-Star Strike (wind-up,
 * open-hand palm strike, shock ring, the giant flinches), J fires both arm weapons, Enter scatters back to five
 * machines (the folds played backwards in 1.5 s). The camera sits high over the right shoulder (CAM_OFF) and looks
 * past the Titan, so the giant stays in view.
 */
import * as THREE from 'three';
import { PAL, TITAN, VANGUARD, VEHICLE_SIZE, type MachineId } from '../core/types';
import { noise1 } from '../core/rng';
import { inOutCubic, outCubic, smoothstep } from '../core/ease';
import { fitFov } from '../camera';
import type { Fx } from '../fx';
import type { AssemblyCtx } from '../game/game';
import { TitanBody, restPose } from './body';

type Ctx = AssemblyCtx & { fx: Fx };
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _f = new THREE.Vector3();
const _e = new THREE.Euler(), _dq = new THREE.Quaternion(), _m = new THREE.Matrix4(), _g = new THREE.Vector3(), _q = new THREE.Quaternion();
const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);
const span = (t: number, a: number, b: number) => (t <= a ? 0 : t >= b ? 1 : (t - a) / (b - a));

const WALK_MAX = 11, BACK_MAX = 5, TURN = 0.75, STRIDE = 17;
/** Gameplay camera in the Titan's yaw frame: high over the left (palm) shoulder, looking past the Titan at what it
 * fights. The sequence's face-off shot ends exactly here (camLook below), so the hand-off has no jump. */
export const CAM_OFF = [18, 32, -42] as const;
export const CAM_LOOK = [-2, 19, 60] as const;
/** The look point: ahead of the Titan, pulled toward the giant when it is near enough to matter (world space). */
export function camLook(out: THREE.Vector3, T: THREE.Vector3, yaw: number, giantAim: THREE.Vector3): THREE.Vector3 {
  const s = Math.sin(yaw), co = Math.cos(yaw);
  out.set(T.x + CAM_LOOK[0] * co + CAM_LOOK[2] * s, T.y + CAM_LOOK[1], T.z - CAM_LOOK[0] * s + CAM_LOOK[2] * co);
  const d = Math.hypot(giantAim.x - T.x, giantAim.z - T.z);
  const k = 0.45 * (1 - smoothstep(span(d, 120, 260)));
  // only when the giant is in front (never swing the view round to look behind)
  if ((giantAim.x - T.x) * s + (giantAim.z - T.z) * co > 20) out.lerp(giantAim, k);
  return out;
}
/** The palm reaches about this far past the giant's radius (palm-to-plate); within STEP_IN the Titan lunges in first. */
const REACH = 26, STEP_IN = 60;
const FOOT_SIDES = [[0.25, 'R'], [0.75, 'L']] as const;
const QUIET: MachineId[] = ['tremor', 'torrent', 'darter'];
/** scatter: the crest leaves first, the legs last */
const SCATTER_ORDER: Record<MachineId, number> = { darter: 0, gantry: 0.08, fathom: 0.12, torrent: 0.2, tremor: 0.3 };
/** scatter: each machine first bursts out along its slot direction (titan space) before it heads for its spot */
const BURST: Record<MachineId, readonly [number, number, number]> = {
  darter: [0, 4, -10], gantry: [-14, 2, 2], fathom: [14, 2, 2], torrent: [0, 1, 14], tremor: [0, 0, 0],
};
const STRIKE_LEN = 1.35, STRIKE_HIT = 0.36;
const SCATTER_LEN = 1.5;

export class TitanController {
  active = false;
  time = 0;
  yaw = 0;
  speed = 0;
  private yawRate = 0;
  private phase = 0;
  private walkK = 0;
  private strikeT = -1;
  private struck = false;
  private trauma = 0;
  private shakeClock = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camYaw = 0;
  private primed = false;
  /** which shoulder the camera sits over (+1 left, -1 right): the side that keeps the giant clear of the Titan */
  private camSide = 1;
  /** the strike's step-in distance (metres), set when K is pressed */
  private lungeLen = 7;
  private moodK = 1;
  private pose = restPose();
  private swayX = 0; private swayZ = 0;
  // scatter
  private scatterT = -1;
  private from = {} as Record<MachineId, THREE.Vector3>;
  private to = {} as Record<MachineId, THREE.Vector3>;
  private fromQ = {} as Record<MachineId, THREE.Quaternion>;
  private hopUp = {} as Record<MachineId, number>;
  private toYaw = 0;
  private at = new THREE.Vector3();
  onScatterDone: (() => void) | null = null;

  constructor(private c: Ctx, readonly body: TitanBody) {}

  /** Take over from the sequence (the Titan is docked and posed). */
  /** skipped: the sequence was cut short, so the camera starts at its own framing instead of blending from the shot. */
  begin(skipped = false): void {
    this.active = true; this.time = 0; this.speed = 0; this.yawRate = 0; this.walkK = 0; this.phase = 0;
    this.strikeT = -1; this.scatterT = -1; this.trauma = 0; this.primed = false; this.moodK = 1;
    this.yaw = this.body.titan.rotation.y;
    this.camYaw = this.yaw;
    this.camSide = 1;
    this.pose = restPose();
    if (skipped) { this.wantCam(this.camPos, this.camLook); this.primed = true; }
  }

  update(dt: number): void {
    if (!this.active) return;
    const { c, body } = this;
    this.time += dt;
    if (this.scatterT >= 0) { this.stepScatter(dt); return; }
    const I = c.input;
    const fx = c.fx;
    // ---- locomotion
    const thr = I.axis('s', 'w'), steer = I.axis('d', 'a');
    const busy = this.strikeT >= 0;
    const want = busy ? 0 : thr > 0 ? WALK_MAX * thr : thr < 0 ? BACK_MAX * thr : 0;
    this.speed += (want - this.speed) * damp(want === 0 ? 3.2 : 1.6, dt);
    if (Math.abs(this.speed) < 0.05 && want === 0) this.speed = 0;
    this.yawRate += ((busy ? 0 : steer * TURN) - this.yawRate) * damp(3, dt);
    this.yaw += this.yawRate * dt;
    _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const T = body.titan;
    T.position.addScaledVector(_f, this.speed * dt);
    // stay on the boulevard and off the giant's plaza
    const half = c.world.roadHalfWidth + 6;
    T.position.x = THREE.MathUtils.clamp(T.position.x, -half, half);
    const g = c.giant.group.position;
    _a.set(T.position.x - g.x, 0, T.position.z - g.z);
    const minD = c.giant.radius + 22;
    if (_a.length() < minD) { _a.setLength(minD); T.position.set(g.x + _a.x, 0, g.z + _a.z); this.speed = Math.min(this.speed, 0); }
    T.rotation.set(0, this.yaw, 0);
    // ---- gait: the walk amount follows speed (also turning on the spot shuffles the feet)
    const moving = Math.max(Math.abs(this.speed) / 6, Math.abs(this.yawRate) / TURN * 0.6);
    this.walkK += (Math.min(1, moving) - this.walkK) * damp(4, dt);
    const ph0 = this.phase;
    const adv = (Math.abs(this.speed) + Math.abs(this.yawRate) * 6) * dt / STRIDE * (this.speed < -0.1 ? -1 : 1);
    this.phase += adv;
    if (this.walkK > 0.25) for (const [off, side] of FOOT_SIDES) {
      if (Math.floor(ph0 - off) !== Math.floor(this.phase - off)) this.footfall(side);
    }
    // ---- strike
    if (I.hit('k') && this.strikeT < 0) {
      this.strikeT = 0; this.struck = false;
      this.c.cue('servo', { dur: 0.35, pitch: 0.7 }); this.c.cue('hydraulic', { gain: 0.8 }); this.c.cue('whoosh', { dur: 0.4, gain: 0.5, pitch: 1.2 });
      // close to the giant the Titan steps in so the palm meets its plating (never into it)
      const gp = c.giant.group.position;
      const d = Math.hypot(T.position.x - gp.x, T.position.z - gp.z) - c.giant.radius;
      this.lungeLen = d < STEP_IN ? THREE.MathUtils.clamp(d - 22, 7, 24) : 7;
    }
    let lunge = 0;
    if (this.strikeT >= 0) {
      const t0 = this.strikeT;
      this.strikeT += dt / STRIKE_LEN;
      const k = this.strikeT;
      lunge = (smoothstep(span(k, 0.24, 0.42)) - smoothstep(span(t0, 0.24, 0.42))) * this.lungeLen;
      if (!this.struck && k >= STRIKE_HIT) { this.struck = true; this.strikeHit(); }
      if (k >= 1) this.strikeT = -1;
    }
    T.position.addScaledVector(_f, lunge);
    // ---- arm weapons
    const fire = I.down('j') && this.strikeT < 0;
    c.game.blasters.setOrigin('gantry', body.jointPoint('wrR', _a.set(-2.1, -2.5, 1.5), _b));
    c.game.blasters.setOrigin('fathom', c.rigs.fathom.worldPos('cannon', _b));
    c.game.blasters.setTrigger('gantry', fire);
    c.game.blasters.setTrigger('fathom', fire);
    for (const id of QUIET) c.game.blasters.setTrigger(id, false);
    // ---- pose
    const p = this.pose;
    p.hero = 1 - 0.55 * this.walkK;
    p.breathe = this.time + 1.7; p.breatheK = 1 - this.walkK * 0.7;
    p.walk = this.phase; p.walkK = this.walkK;
    p.strike = this.strikeT >= 0 ? this.strikeT : 0;
    p.twist = 0;
    this.swayX *= Math.exp(-5 * dt); this.swayZ *= Math.exp(-5 * dt);
    p.swayX = this.swayX * Math.cos(this.time * 14) - this.speed * 0.004;
    p.swayZ = this.swayZ * Math.sin(this.time * 14) - this.yawRate * 0.04;
    c.rigs.gantry.setGrip(1);
    c.rigs.fathom.setGrip(this.strikeT >= 0 ? 0 : 0.15 + 0.1 * Math.sin(this.time * 1.6));
    body.pose(p);
    c.game.focus.copy(T.position);
    c.giant.lookAt(T.position);
    // ---- mood and letterbox fade back to gameplay
    this.moodK = Math.max(0, this.moodK - dt / 1.2);
    c.world.setMood(smoothstep(this.moodK));
    fx.post.tint(0xffb8e8, 0.32 * smoothstep(this.moodK));
    fx.post.letterbox(0);
    this.camera(dt);
  }

  private footfall(side: 'R' | 'L'): void {
    const { c, body } = this;
    const foot = side === 'R' ? body.footR : body.footL;
    _c.set(foot.x, 0, foot.z);
    const k = this.walkK;
    c.world.slam(_c, 0.45 * k);
    c.cue('footfall', { size: 0.6 + 0.4 * k, pan: THREE.MathUtils.clamp(_a.copy(_c).project(c.camera).x, -1, 1) * 0.6 });
    c.fx.ring(_c.setY(0.2), { ground: true, radius: 11, life: 0.55, width: 1.6, color: 0xffe0b0, intensity: 1.4 });
    c.fx.dust(_c, { radius: 4.5, count: 12, life: 1.3 });
    this.trauma = Math.min(1, this.trauma + 0.32 * k);
    this.swayX += 0.012 * k;
  }

  private strikeHit(): void {
    const { c, body } = this;
    const fx = c.fx;
    _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const palm = c.rigs.fathom.worldPos('palm', _a).addScaledVector(_f, 2);
    c.cue('strike', { size: 1 });
    fx.ring(palm, { radius: 20, normal: _f, life: 0.6, width: 3, color: PAL.goldHot, intensity: 4 });
    fx.ring(palm, { radius: 11, normal: _f, life: 0.35, width: 1.2, color: 0xffffff, intensity: 3 });
    fx.glint(palm, { size: 2.6, intensity: 1.8, life: 0.3 });
    fx.sparks(palm, _f, { count: 70, speed: 40, spread: 0.9, size: 0.2 });
    fx.light(palm, { color: PAL.goldHot, intensity: 30, range: 22, life: 0.25 });
    fx.post.chroma(0.5); fx.post.radial(0.25, palm);
    fx.ring(_c.set(body.titan.position.x, 0.2, body.titan.position.z), { ground: true, radius: 22, life: 0.7, width: 3 });
    c.world.slam(body.titan.position, 0.5);
    this.trauma = Math.min(1.2, this.trauma + 0.7);
    // the giant: in reach of the shock wave?
    const g = c.giant;
    g.aimPoint(_b);
    const d = Math.hypot(_b.x - palm.x, _b.z - palm.z);
    if (d < g.radius + REACH) {
      g.hit(0.12, palm);
      fx.sparks(_b, _c.copy(_f).negate().add(_a.set(0, 0.5, 0)), { count: 60, speed: 30, spread: 1.4, size: 0.25 });
      fx.ring(_b, { radius: 14, normal: _f, life: 0.5, width: 2, color: 0xffb060, intensity: 2.5 });
      c.cue('hit', { size: 1 });
    }
  }

  /** Where the gameplay camera wants to be (world), from the smoothed yaw; kept over the boulevard. */
  private wantCam(pos: THREE.Vector3, look: THREE.Vector3): void {
    const T = this.body.titan.position;
    _m.makeRotationY(this.camYaw);
    pos.set(CAM_OFF[0] * this.camSide, CAM_OFF[1], CAM_OFF[2]).applyMatrix4(_m).add(T);
    camLook(look, T, this.camYaw, this.c.giant.aimPoint(_g));
    // never over the rooftops or out over the harbour: pull in along the street and climb instead
    const lim = this.c.world.roadHalfWidth + 4;
    const over = Math.abs(pos.x) - lim;
    if (over > 0) {
      pos.x = Math.sign(pos.x) * lim; pos.y += over * 0.6;
      // pulled in close (Titan turned toward the harbour or the town): look back at the Titan so it stays in frame
      look.lerp(_g.set(T.x, T.y + 14, T.z), Math.min(0.6, over / 30));
    }
  }

  private camera(dt: number, blendTo?: (pos: THREE.Vector3, look: THREE.Vector3) => number): void {
    const { c, body } = this;
    const cam = c.camera;
    this.camYaw += (this.yaw - this.camYaw) * damp(2.5, dt);
    // the giant's side of the Titan (its x in the Titan's yaw frame): sit over that shoulder so it shows past the body
    const gp = c.giant.group.position, sy = Math.sin(this.camYaw), cy = Math.cos(this.camYaw);
    const gl = (gp.x - body.titan.position.x) * cy - (gp.z - body.titan.position.z) * sy;
    const side = gl > -4 ? 1 : -1;
    this.camSide += (side - this.camSide) * damp(1.2, dt);
    const wantPos = _a, wantLook = _b;
    this.wantCam(wantPos, wantLook);
    if (blendTo) { const k = blendTo(_c, _f); wantPos.lerp(_c, k); wantLook.lerp(_f, k); }
    if (!this.primed) {
      this.primed = true;
      this.camPos.copy(cam.position);
      cam.getWorldDirection(this.camLook).multiplyScalar(40).add(cam.position);
    }
    const k = this.time < 1.6 ? damp(1.4 + this.time * 2, dt) : damp(5, dt);
    this.camPos.lerp(wantPos, k);
    this.camLook.lerp(wantLook, Math.min(1, k * 1.5));
    // never inside the Titan: keep a 15 m horizontal standoff from its axis below head height
    const T = body.titan.position;
    _c.set(this.camPos.x - T.x, 0, this.camPos.z - T.z);
    const dh = _c.length();
    if (this.camPos.y < 34 && dh < 15) { _c.setLength(15 - dh || 15); this.camPos.add(_c); }
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    const fov = fitFov(55 + Math.abs(this.speed) * 0.25, cam.aspect);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * damp(3, dt); cam.updateProjectionMatrix(); }
    // shake
    this.shakeClock += dt;
    this.trauma *= Math.exp(-3.2 * dt);
    const tr = this.trauma;
    if (tr > 0.003) {
      const kk = tr * tr, t = this.shakeClock * 24, a = THREE.MathUtils.degToRad(2) * kk;
      _e.set(noise1(t, 11) * a, noise1(t, 22) * a, noise1(t * 0.8, 33) * a * 1.3, 'YXZ');
      cam.quaternion.multiply(_dq.setFromEuler(_e));
      cam.position.add(_c.set(noise1(t, 44), noise1(t, 55), 0).multiplyScalar(0.5 * kk).applyQuaternion(cam.quaternion));
    }
    cam.updateMatrixWorld();
  }

  // ------------------------------------------------------------------ scatter
  /** Enter in titan mode: burst apart, play the folds backwards and drop back into the arrowhead. */
  scatter(): void {
    if (this.scatterT >= 0 || !this.active) return;
    const { c, body } = this;
    this.scatterT = 0;
    c.game.blasters.clear();
    body.undock(); // the folds own the joints again (no displaced parts in drive mode or the next SNAP)
    (c.audio as unknown as { setBed?: (b: Record<string, number>) => void }).setBed?.({ titan: 0 });
    // where the squad will be placed (same rule as Squad.place): the lead at the Titan's feet, wingmen in the arrowhead
    const T = body.titan;
    const roadHalf = c.world.roadHalfWidth;
    const lead = c.game.squad.leader;
    this.at.set(THREE.MathUtils.clamp(T.position.x, -roadHalf + lead.half, roadHalf - lead.half), 0, T.position.z);
    T.updateMatrixWorld(true);
    // the exact spots backToDrive will use (Squad.place, lane staggering included): place once, read, put the rigs back
    for (const v of VANGUARD) { const r = c.rigs[v.machine]; r.setFold(v.slot, 1); this.from[v.machine] = r.root.position.clone(); _q.copy(r.root.quaternion); this.fromQ[v.machine] = _q.clone(); }
    c.game.squad.place(this.at.x, this.at.z, roadHalf, 0);
    for (const u of c.game.squad.units) this.to[u.id] = T.worldToLocal(u.pos.clone());
    for (const v of VANGUARD) { const r = c.rigs[v.machine]; r.root.position.copy(this.from[v.machine]); r.root.quaternion.copy(this.fromQ[v.machine]); }
    for (const v of VANGUARD) {
      // a machine that crosses the centreline to reach its lane hops high over the others; Darter climbs anyway
      const ax = TITAN.anchor[v.slot].x, tx = this.to[v.machine].x;
      this.hopUp[v.machine] = (Math.abs(ax) > 1 && Math.sign(ax) !== Math.sign(tx) ? 10 : 0) + (v.machine === 'darter' ? 6 : 0);
    }
    this.toYaw = -this.yaw;
    c.cue('scatter');
    const o = T.position;
    c.fx.ring(_a.set(o.x, 20, o.z), { radius: 30, life: 0.7, width: 4, color: PAL.goldHot });
    c.fx.flash(0.12, 0xfff0c0);
    for (const v of VANGUARD) c.fx.steam(c.rigs[v.machine].worldPos('', _a).add(_b.set(0, 2, 0)), _c.set(0, 1, 0.3), { count: 8 });
    this.trauma = 0.6;
  }

  private stepScatter(dt: number): void {
    const { c, body } = this;
    this.scatterT += dt;
    const k = this.scatterT / SCATTER_LEN;
    for (const v of VANGUARD) {
      const r = c.rigs[v.machine];
      // Darter leaves first but lands last, once the machine under its hover lane has finished unfolding
      const s = span(k, SCATTER_ORDER[v.machine], SCATTER_ORDER[v.machine] + (v.machine === 'darter' ? 1 : 0.7));
      const e = inOutCubic(s);
      r.setFold(v.slot, 1 - e);
      const A = this.from[v.machine], B = this.to[v.machine], P = BURST[v.machine];
      // out along the slot direction first (keeps the lanes apart), then over to the formation spot
      const out = Math.sin(Math.PI * Math.min(1, s * 1.6)) * (1 - s);
      _a.lerpVectors(A, B, outCubic(s));
      _a.x += P[0] * out; _a.z += P[2] * out;
      // a hop: up and out, then down onto the road; held up until the fold is mostly undone
      const lift = v.slot === 'legs' ? 4 : 6;
      _a.y = A.y * (1 - smoothstep(span(s, 0.15, 0.85))) + (lift + P[1] + this.hopUp[v.machine]) * Math.sin(Math.PI * s) * (1 - s * 0.3);
      if (s >= 1) _a.y = 0;
      r.root.position.copy(_a);
      r.root.rotation.set(0, this.toYaw * e, 0);
      r.setPower(1 - e);
      r.setGlow(0.35 + 0.65 * (1 - e));
      if (s > 0 && s < 1 && Math.floor((this.scatterT - dt) * 8) !== Math.floor(this.scatterT * 8) && v.machine === 'tremor') c.cue('servo', { dur: 0.25, gain: 0.5 });
    }
    // the camera swings round to the drive camera behind where the lead lands, so drive mode starts without a cut
    // (the same framing ChaseCam.update gives a standing lead: game.ts passes near = (110 - giant distance) / 50)
    this.camera(dt, (pos, look) => {
      const L = this.at, gp = c.giant.group.position;
      const near = THREE.MathUtils.clamp((110 - Math.hypot(gp.x - L.x, gp.z - L.z)) / 50, 0, 1);
      const lift = VEHICLE_SIZE[c.game.squad.leader.id].hover * 0.6;
      pos.set(L.x, 21 + lift + near * 5, L.z - 35 - near * 3); look.set(L.x, 4 + lift * 0.8 + near * 3, L.z + 30);
      return smoothstep(span(k, 0.2, 0.82));
    });
    if (k >= 1) {
      this.scatterT = -1;
      this.active = false;
      for (const v of VANGUARD) c.rigs[v.machine].setGrip(0);
      body.release(c.scene);
      c.fx.post.letterbox(0); c.fx.post.tint(0xffffff, 0);
      for (const v of VANGUARD) c.fx.dust(c.rigs[v.machine].root.getWorldPosition(_a), { radius: 4, count: 8 });
      this.onScatterDone?.();
      c.game.backToDrive(this.at);
    }
  }
}
