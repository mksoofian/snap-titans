/**
 * CHIMERA, the living beast (combine + chimera owner, 28 Nov). The 35 modules sit at their COMBOS.CHIMERA_V2
 * placements (read at run time through placeForm) under one root, split into animated groups:
 *   body  (bob, sway, lunge, crouch)   -> everything not listed below rides it
 *   4 legs (pivot at the hip, two angles solved each tick so a planted paw stays exactly where it landed)
 *       forelegs beh.track + paw kit.bogie, hind legs asp.cradle + foot lad.stab (paired by side, not by inst)
 *   head  (kit.core, kit.mask; yaw toward the Ridgeback, pitch down to charge) -> jaw (lad.grab + chin gun phx.gun)
 *   tail  (lad.boom, phx.tail, kit.tail; yaw sway only, so the faces that touch by design never cross)
 *   per-module touches: carapace wings breathe about their inner edge, tusks lift for the strike, guns recoil.
 * Gait: a heavy lateral-sequence walk (LH LF RH RF), duty 0.75, phase advanced by distance travelled so paws never
 * slide in a straight line; swing paws lift on an arc and land on a point predicted from the body's motion. At rest
 * a foot that is far from its stance point steps back in (settle). The hand-over from the combine starts at the exact
 * placement pose and every amplitude eases in from zero (no pop).
 * Moves: walk/turn, fire (cannons + mortars, recoil, alternating), charge (head low, jaw open, bites shut on
 * chimera.pin), brace (crouch), and the BREAKER STRIKE: a five-step charge-up crouch (1.0 s) then a lunge (0.4 s) that
 * drives the tusks and jaw onto the core; emits strike.start (the game emits the five strike.pulse and strike.hit at
 * the times strike() returns, as the contract says).
 */
import * as THREE from 'three';
import { COMBOS } from '../../sandbox/data';
import { placeForm, worldCorners } from '../../sandbox/measure';
import type { ChimeraLike, ModuleKey, PlayCtx } from '../types';

const DEG = Math.PI / 180;
export const CHIMERA = {
  fwd: 9, back: 5, turn: 40 * DEG, fireGap: 0.5, chargeTime: 2.5, chargeSpeed: 20, chargeCd: 6, integrity: 300,
  head: [0, 6.5, 12.5] as [number, number, number],
  /** strike: wind-up (five steps) then lunge, seconds */
  strikeWind: 1.0, strikeLunge: 0.4,
  /** gait */
  stroke: 3.6, duty: 0.75, lift: 0.9, settle: 0.4,
  /** hand-over: amplitudes ease in over this (s) */
  wake: 0.8,
} as const;

type LegName = 'LF' | 'RF' | 'LH' | 'RH';
interface Member { key: ModuleKey; pos: THREE.Vector3; quat: THREE.Quaternion; knee: number }
interface Leg {
  name: LegName; group: THREE.Group; hip: THREE.Vector3; foot: Member; leg: Member; offset: number;
  footRest: THREE.Vector3; // body frame
  planted: THREE.Vector3;  // world
  swingFrom: THREE.Vector3; swinging: boolean; s: number; cur: THREE.Vector3; lift: number; rise: number; swingTo: THREE.Vector3; aimLocked: boolean;
}

export function createChimera(ctx: PlayCtx): ChimeraLike {
  const root = new THREE.Group();
  root.name = 'chimera';
  root.visible = false;
  ctx.scene.add(root);
  const body = new THREE.Group(); body.name = 'chimera-body'; root.add(body);

  // ---- rest placements from the sandbox (beast frame)
  const wps = placeForm(COMBOS.CHIMERA_V2.placements);
  const rest: Record<ModuleKey, Member> = {};
  const corners: Record<ModuleKey, THREE.Vector3[]> = {};
  for (const wp of wps) {
    const pl = wp.pl;
    rest[wp.key] = {
      key: wp.key,
      pos: new THREE.Vector3(pl.pos[0], pl.pos[1], pl.pos[2]),
      quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(pl.rot[0] * DEG, pl.rot[1] * DEG, pl.rot[2] * DEG, 'YXZ')),
      knee: pl.knee ?? 0,
    };
    corners[wp.key] = worldCorners(wp).map((c) => new THREE.Vector3(c[0], c[1], c[2]));
  }
  const has = (k: ModuleKey): boolean => !!rest[k];
  const maxY = (k: ModuleKey): number => Math.max(...corners[k].map((c) => c.y));
  const minY = (k: ModuleKey): number => Math.min(...corners[k].map((c) => c.y));
  const minAbsX = (k: ModuleKey): number => Math.min(...corners[k].map((c) => Math.abs(c.x)));
  const minZ = (k: ModuleKey): number => Math.min(...corners[k].map((c) => c.z));
  const maxZ = (k: ModuleKey): number => Math.max(...corners[k].map((c) => c.z));

  // ---- groups. Which module rides which group (the rest ride the body)
  const parentOf: Record<ModuleKey, THREE.Object3D> = {};
  const pivotOf = new Map<THREE.Object3D, THREE.Vector3>(); // group -> its pivot in the BODY frame (rest)
  const feet = COMBOS.CHIMERA_V2.feet ?? { front: ['kit.bogie#0', 'kit.bogie#1'], hind: ['lad.stab#0', 'lad.stab#1'] };
  const legKeyFor = (footKey: ModuleKey, front: boolean): ModuleKey => {
    const side = Math.sign(rest[footKey].pos.x);
    const prefix = front ? 'beh.track#' : 'asp.cradle#';
    return Object.keys(rest).find((k) => k.startsWith(prefix) && Math.sign(rest[k].pos.x) === side) ?? footKey;
  };
  const legs: Leg[] = [];
  const addLeg = (footKey: ModuleKey, front: boolean): void => {
    if (!has(footKey)) return;
    const legKey = legKeyFor(footKey, front);
    const side = Math.sign(rest[footKey].pos.x);
    const name = `${side > 0 ? 'L' : 'R'}${front ? 'F' : 'H'}` as LegName;
    const hip = new THREE.Vector3(side * minAbsX(legKey), maxY(legKey) - 0.5, rest[legKey].pos.z);
    const group = new THREE.Group(); group.name = `chimera-leg-${name}`; group.position.copy(hip); body.add(group);
    pivotOf.set(group, hip.clone());
    parentOf[legKey] = group; parentOf[footKey] = group;
    // lateral sequence walk: LH, LF, RH, RF a quarter apart
    const offset = { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 }[name];
    legs.push({
      name, group, hip, foot: rest[footKey], leg: rest[legKey], offset,
      footRest: rest[footKey].pos.clone(), planted: new THREE.Vector3(), swingFrom: new THREE.Vector3(),
      swinging: false, s: 0, cur: new THREE.Vector3(), lift: 0, rise: 0, swingTo: new THREE.Vector3(), aimLocked: false,
    });
  };
  addLeg(feet.front[0], true); addLeg(feet.front[1], true); addLeg(feet.hind[0], false); addLeg(feet.hind[1], false);

  const head = new THREE.Group(); head.name = 'chimera-head'; body.add(head);
  const headPivot = has('kit.core#0') ? new THREE.Vector3(0, minY('kit.core#0'), minZ('kit.core#0')) : new THREE.Vector3(0, 5.2, 6.84);
  head.position.copy(headPivot); pivotOf.set(head, headPivot.clone());
  for (const k of ['kit.core#0', 'kit.mask#0']) if (has(k)) parentOf[k] = head;
  const jaw = new THREE.Group(); jaw.name = 'chimera-jaw'; head.add(jaw);
  const jawPivotB = has('lad.grab#0') ? new THREE.Vector3(0, maxY('lad.grab#0'), minZ('lad.grab#0')) : new THREE.Vector3(0, 5.2, 7.44);
  jaw.position.copy(jawPivotB).sub(headPivot); pivotOf.set(jaw, jawPivotB.clone());
  for (const k of ['lad.grab#0', 'phx.gun#0']) if (has(k)) parentOf[k] = jaw;
  const tail = new THREE.Group(); tail.name = 'chimera-tail'; body.add(tail);
  const tailPivot = has('lad.boom#0') ? new THREE.Vector3(0, rest['lad.boom#0'].pos.y, maxZ('lad.boom#0')) : new THREE.Vector3(0, 11.3, -5.16);
  tail.position.copy(tailPivot); pivotOf.set(tail, tailPivot.clone());
  for (const k of ['lad.boom#0', 'phx.tail#0', 'kit.tail#0']) if (has(k)) parentOf[k] = tail;
  for (const k in rest) if (!parentOf[k]) parentOf[k] = body;
  const keys = Object.keys(rest);
  // local rest pose of each module in its parent group's frame (groups at rest have identity rotation)
  const local: Record<ModuleKey, { pos: THREE.Vector3; quat: THREE.Quaternion }> = {};
  for (const k of keys) {
    const p = parentOf[k];
    const pv = p === body ? null : pivotOf.get(p)!;
    local[k] = { pos: pv ? rest[k].pos.clone().sub(pv) : rest[k].pos.clone(), quat: rest[k].quat.clone() };
  }
  const gunKeys = ['asp.gun#0', 'asp.gun#1', 'beh.mortar#0', 'beh.mortar#1'].filter(has);
  const wingKeys = ['asp.wing#0', 'asp.wing#1'].filter(has);
  const hornKeys = ['beh.horn#0', 'beh.horn#1'].filter(has);
  const recoil: Record<ModuleKey, number> = {};
  for (const k of gunKeys) recoil[k] = 0;
  recoil['phx.gun#0'] = 0;
  // modules that only hold their rest pose in their group (everything not posed by the legs or a special touch)
  const special = new Set<ModuleKey>([...Object.keys(recoil), ...wingKeys, ...hornKeys, 'kit.tail#0']);
  for (const L of legs) { special.add(L.leg.key); special.add(L.foot.key); }
  const plainKeys = keys.filter((k) => !special.has(k));

  // ---- state
  let active = false, wake = 0, t = 0;
  let fireCd = 0, chargeT = 0, chargeCd = 0, bracing = false, strikeT = -1, gunTurn = 0;
  let phase = 0, speed = 0, turnRate = 0, frozen = true;
  let headYaw = 0, headPitch = 0, jawOpen = 0, biteT = 0, crouch = 0, lunge = 0, tusk = 0;
  const strikeTo = new THREE.Vector3();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3();
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), qx = new THREE.Quaternion(), qz = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), invRoot = new THREE.Matrix4();
  const outDir = new THREE.Vector3();

  function pose(k: ModuleKey, p: THREE.Vector3, q: THREE.Quaternion): void {
    ctx.machines.setModulePose(k, p, q, rest[k].knee);
  }
  function restPose(k: ModuleKey): void { pose(k, local[k].pos, local[k].quat); }

  /** solve a leg's pitch (about X) then roll (about Z) at the hip so its foot reaches `target` (body frame) */
  function solveLeg(L: Leg, target: THREE.Vector3): void {
    const dx = L.footRest.x - L.hip.x, dy = L.footRest.y - L.hip.y, dz0 = L.footRest.z - L.hip.z;
    const r = Math.hypot(dy, dz0);
    const z1 = THREE.MathUtils.clamp(target.z - L.hip.z, -0.92 * r, 0.92 * r);
    const y1 = -Math.sqrt(Math.max(1e-6, r * r - z1 * z1));
    const th = Math.atan2(z1, y1) - Math.atan2(dz0, dy);
    // roll (about Z at the hip) carries only the swing lift and the crouch, both slow or airborne, so a planted paw
    // never slides sideways; the rest of the height (the pitch's rise, the body's dip) is a small slide of the hip
    // along the body's vertical (a shoulder in its socket), which moves the paw straight up or down only
    const rho = Math.hypot(dx, dy);
    const y2 = THREE.MathUtils.clamp(dy + L.lift + crouch * wake, -0.98 * rho, 0.98 * rho);
    const x2 = Math.sign(dx || 1) * Math.sqrt(Math.max(1e-6, rho * rho - y2 * y2));
    const ph = Math.atan2(y2, x2) - Math.atan2(dy, dx);
    const yFinal = dx * Math.sin(ph) + y1 * Math.cos(ph);
    L.rise = y1 - dy;
    qx.setFromAxisAngle(X, wrapPi(th));
    qz.setFromAxisAngle(Z, wrapPi(ph));
    L.group.quaternion.copy(qz).multiply(qx);
    L.group.position.set(L.hip.x, L.hip.y + THREE.MathUtils.clamp(target.y - L.hip.y - yFinal, -0.6, 0.35), L.hip.z);
    // the leg module rides the group; the paw is counter-turned so it stays level on the ground
    restPose(L.leg.key);
    q1.copy(L.group.quaternion).invert();
    tmp3.copy(local[L.foot.key].pos);
    q2.copy(q1).multiply(local[L.foot.key].quat);
    pose(L.foot.key, tmp3, q2);
  }

  function gait(dt: number): void {
    const travel = Math.abs(speed) * dt + Math.abs(turnRate) * dt * 7;
    const D = CHIMERA.stroke / CHIMERA.duty;
    // settle at rest: keep stepping until every planted foot is near its stance point and no paw is mid-air
    let worst = 0, airborne = false;
    for (const L of legs) {
      tmp.copy(L.footRest); root.localToWorld(tmp);
      const e = Math.hypot(tmp.x - L.planted.x, tmp.z - L.planted.z);
      if (!L.swinging && e > worst) worst = e;
      if (L.swinging && L.s > 0.03 && L.s < 0.97) airborne = true;
    }
    if (travel > 1e-4) { phase += travel / D; frozen = false; }
    else if (worst > CHIMERA.settle || airborne) { phase += (3 * dt) / D; frozen = false; }
    else frozen = true;
    phase -= Math.floor(phase);
    const dir = speed >= 0 ? 1 : -1;
    const moving = Math.min(1, Math.abs(speed) / 4 + Math.abs(turnRate) * 1.5);
    for (const L of legs) {
      let ph = phase + L.offset; ph -= Math.floor(ph);
      const inSwing = ph >= CHIMERA.duty;
      if (!frozen && inSwing && !L.swinging) { L.swinging = true; L.aimLocked = false; L.swingFrom.copy(L.planted); }
      if (L.swinging) {
        L.s = inSwing ? (ph - CHIMERA.duty) / (1 - CHIMERA.duty) : 1;
        // landing point: the stance point ahead by half a stroke in the direction of travel (now, as the body moves)
        // it follows the body until 60 % of the swing, then stays put so the paw comes down on one spot (no skid)
        if (L.s < 0.6 || !L.aimLocked) {
          tmp.copy(L.footRest); tmp.z += dir * moving * CHIMERA.stroke * 0.5; root.localToWorld(tmp);
          L.swingTo.copy(tmp); L.aimLocked = L.s >= 0.6;
        }
        tmp.copy(L.swingTo);
        const e = smooth01(L.s);
        L.cur.lerpVectors(L.swingFrom, tmp, e);
        const lift = CHIMERA.lift * (0.55 + 0.45 * moving) * Math.sin(Math.PI * L.s);
        L.cur.y = ctx.level.groundY(L.cur.x, L.cur.z) + lift;
        L.lift = lift;
        if (L.s >= 1) {
          L.swinging = false; L.planted.copy(L.cur); L.planted.y = ctx.level.groundY(L.cur.x, L.cur.z);
          ctx.events.emit('chimera.step', { foot: L.foot.key, at: L.planted });
        }
      } else {
        L.cur.copy(L.planted);
        L.lift = 0;
      }
    }
  }

  function placeLegs(): void {
    body.updateMatrixWorld(true);
    invRoot.copy(body.matrixWorld).invert();
    for (const L of legs) {
      // foot centre target in the body frame: the paw rests footRest.y above the ground
      tmp2.set(L.cur.x, L.cur.y + L.footRest.y, L.cur.z).applyMatrix4(invRoot);
      // blend from the rest pose while waking up (hand-over)
      tmp.lerpVectors(L.footRest, tmp2, wake);
      solveLeg(L, tmp);
    }
  }

  function animate(dt: number): void {
    const w = wake;
    const moving = Math.min(1, Math.abs(speed) / 6);
    // body: two dips a cycle, roll toward the swinging side, breathing at rest, crouch for brace and strike wind-up
    // the body dips as the legs angle out (their mean rise), and breathes at rest
    let rise = 0;
    for (const L of legs) rise += L.rise;
    const bob = (legs.length ? -0.85 * (rise / legs.length) : 0) + 0.05 * Math.sin(t * 1.3) * (1 - moving);
    const roll = 0; // no body roll: it would swing the hips sideways over planted paws (a visible slide)
    const chargeK = chargeT > 0 ? 1 : 0;
    crouch += ((bracing ? 0.55 : 0) + (strikeT >= 0 && strikeT < CHIMERA.strikeWind ? 0.12 * Math.ceil((strikeT / CHIMERA.strikeWind) * 5) : 0) - crouch) * Math.min(1, dt * 7);
    const lungeGoal = strikeT >= CHIMERA.strikeWind ? 1.2 : 0;
    lunge += (lungeGoal - lunge) * Math.min(1, dt * (lungeGoal > lunge ? 14 : 4));
    body.position.set(0, (bob - crouch) * w, lunge * w);
    body.rotation.set((-1.5 * chargeK * DEG + (strikeT >= CHIMERA.strikeWind ? 2.5 * DEG : 0)) * w, 0, roll * w);
    // head: turn toward the Ridgeback (limited), low for the charge and the lunge
    let yawGoal = 0;
    if (ctx.ember && ctx.ember.state !== 'dead') {
      ctx.ember.aimPoint(tmp); root.worldToLocal(tmp);
      yawGoal = THREE.MathUtils.clamp(Math.atan2(tmp.x, Math.max(1, tmp.z - 8)), -10 * DEG, 10 * DEG);
    }
    headYaw += (yawGoal - headYaw) * Math.min(1, dt * 2.5);
    const pitchGoal = (chargeK ? 8 : 0) * DEG + (strikeT >= CHIMERA.strikeWind ? 6 * DEG : 0) + 1.2 * DEG * moving * Math.sin(4 * Math.PI * phase + 0.6);
    headPitch += (pitchGoal - headPitch) * Math.min(1, dt * 6);
    // the neck slides forward a little as the head turns, so the head's back corners never cut into the hull
    const hw = has('kit.core#0') ? 1.6 : 1.5;
    head.position.set(headPivot.x, headPivot.y, headPivot.z + hw * Math.abs(Math.sin(headYaw * w)) + 0.02);
    q1.setFromAxisAngle(Y, headYaw * w); q2.setFromAxisAngle(X, headPitch * w);
    head.quaternion.copy(q1).multiply(q2);
    // jaw: open while charging or lunging, clamps on a bite
    biteT = Math.max(0, biteT - dt);
    const jawGoal = biteT > 0 ? 0 : (chargeK || (strikeT >= 0 && strikeT < CHIMERA.strikeWind + 0.25)) ? 20 * DEG : 2 * DEG * (0.5 + 0.5 * Math.sin(t * 0.7));
    jawOpen += (jawGoal - jawOpen) * Math.min(1, dt * (jawGoal < jawOpen ? 18 : 6));
    jaw.quaternion.setFromAxisAngle(X, jawOpen * w);
    // tail: yaw sway only (the boom, the balance tail and the fan touch the deck and rotor on flat faces by design)
    const sway = (2.5 * DEG * Math.sin(t * 0.9) + 4 * DEG * moving * Math.sin(2 * Math.PI * phase + 1.2) - turnRate * 0.15) * w;
    tail.quaternion.setFromAxisAngle(Y, THREE.MathUtils.clamp(sway, -6 * DEG, 6 * DEG));
    for (let i = 0; i < plainKeys.length; i++) restPose(plainKeys[i]);
    // nine-tail fan: a slow roll sway about its own length
    if (has('kit.tail#0')) {
      q1.setFromAxisAngle(Z, (3 * DEG * Math.sin(t * 1.4 + 0.5) + 3 * DEG * moving * Math.sin(2 * Math.PI * phase)) * w);
      quat.copy(local['kit.tail#0'].quat).multiply(q1);
      pose('kit.tail#0', local['kit.tail#0'].pos, quat);
    }
    // carapace: breathe about the inner edge (outer edge up only, away from the guns below)
    for (const k of wingKeys) {
      const side = rest[k].pos.x < 0 ? 1 : -1; // beast right wing: inner edge on its local +X
      const size = ctx.machines.modules[k]?.piece.size ?? [5, 0.6, 10];
      const a = (1.2 + 1.2 * Math.sin(t * 1.1 + (side > 0 ? 0 : 1.7)) + 1.5 * moving * (0.5 + 0.5 * Math.sin(4 * Math.PI * phase))) * DEG * w;
      q1.setFromAxisAngle(Z, -side * a);
      tmp.set(side * size[0] / 2, -size[1] / 2, 0);
      tmp2.copy(tmp).applyQuaternion(q1).sub(tmp).negate().applyQuaternion(local[k].quat);
      pos.copy(local[k].pos).add(tmp2);
      quat.copy(local[k].quat).multiply(q1);
      pose(k, pos, quat);
    }
    // tusks: lift for the strike (about their root end, up and away from the forelegs)
    tusk += ((strikeT >= 0 ? 1 : chargeK * 0.4) - tusk) * Math.min(1, dt * 6);
    for (const k of hornKeys) {
      const len = ctx.machines.modules[k]?.piece.size[2] ?? 2.8;
      q1.setFromAxisAngle(X, -12 * DEG * tusk * w);
      tmp.set(0, 0, -len / 2);
      tmp2.copy(tmp).applyQuaternion(q1).sub(tmp).negate().applyQuaternion(local[k].quat);
      pos.copy(local[k].pos).add(tmp2);
      quat.copy(local[k].quat).multiply(q1);
      pose(k, pos, quat);
    }
    // guns: recoil back along the barrel (asp guns), mortars kick up a little
    for (const k in recoil) {
      recoil[k] = Math.max(0, recoil[k] - dt * 3);
      const r = recoil[k] * recoil[k];
      pos.copy(local[k].pos);
      if (k.startsWith('beh.mortar')) pos.y += 0.12 * r; else { tmp.set(0, 0, -0.3 * r).applyQuaternion(local[k].quat); pos.add(tmp); }
      pose(k, pos, local[k].quat);
    }
  }

  function moveRoot(dt: number, input: { move: number; turn: number }): void {
    let v = 0, turn = 0;
    if (strikeT >= 0) {
      strikeT += dt;
      const dx = strikeTo.x - root.position.x, dz = strikeTo.z - root.position.z;
      const goalYaw = Math.atan2(dx, dz);
      turn = THREE.MathUtils.clamp(wrapPi(goalYaw - api.yaw), -CHIMERA.turn * 2 * dt, CHIMERA.turn * 2 * dt) / Math.max(dt, 1e-6);
      const d = Math.hypot(dx, dz) - (CHIMERA.head[2] + 2);
      if (d > 0) v = Math.min(strikeT >= CHIMERA.strikeWind ? 18 : 8, d / Math.max(dt, CHIMERA.strikeWind + CHIMERA.strikeLunge - strikeT));
      if (strikeT >= CHIMERA.strikeWind + CHIMERA.strikeLunge + 0.6) strikeT = -1;
    } else if (chargeT > 0) {
      chargeT -= dt;
      v = CHIMERA.chargeSpeed;
      turn = -input.turn * CHIMERA.turn * 0.5;
    } else {
      turn = -input.turn * CHIMERA.turn;
      v = input.move > 0 ? input.move * CHIMERA.fwd : input.move * CHIMERA.back;
      if (bracing) { v = 0; turn = 0; }
    }
    // a heavy beast: speed eases in and out
    speed += (v - speed) * Math.min(1, dt * (chargeT > 0 || strikeT >= 0 ? 6 : 2.5));
    turnRate += (turn - turnRate) * Math.min(1, dt * 4);
    api.yaw += turnRate * dt;
    root.position.x += Math.sin(api.yaw) * speed * dt;
    root.position.z += Math.cos(api.yaw) * speed * dt;
    ctx.level.clampToArena(root.position);
    root.position.y = ctx.level.groundY(root.position.x, root.position.z);
    root.rotation.set(0, api.yaw, 0);
    root.updateMatrixWorld(true);
  }

  const api: ChimeraLike = {
    root,
    get active() { return active; },
    pos: root.position,
    yaw: 0,
    integrity: CHIMERA.integrity,
    maxIntegrity: CHIMERA.integrity,
    begin(site) {
      active = true;
      root.visible = true;
      root.position.copy(site.pos);
      root.position.y = ctx.level.groundY(site.pos.x, site.pos.z);
      api.yaw = site.yaw;
      root.rotation.set(0, site.yaw, 0);
      // every group at rest, so attach keeps each module exactly where the combine left it
      body.position.set(0, 0, 0); body.quaternion.identity();
      for (const L of legs) { L.group.quaternion.identity(); L.group.position.copy(L.hip); L.rise = 0; L.lift = 0; }
      head.position.copy(headPivot); head.quaternion.identity(); jaw.quaternion.identity(); tail.quaternion.identity();
      root.updateMatrixWorld(true);
      for (const k of keys) {
        ctx.machines.takeModule(k, parentOf[k]);
        pose(k, local[k].pos, local[k].quat);
      }
      for (const k in ctx.machines.modules) if (!rest[k]) ctx.machines.takeModule(k, body);
      for (const L of legs) {
        L.planted.copy(L.footRest); root.localToWorld(L.planted); L.planted.y = ctx.level.groundY(L.planted.x, L.planted.z);
        L.cur.copy(L.planted); L.swinging = false; L.s = 0;
      }
      wake = 0; phase = 0; speed = 0; turnRate = 0; frozen = true;
      headYaw = 0; headPitch = 0; jawOpen = 0; crouch = 0; lunge = 0; tusk = 0; strikeT = -1; chargeT = 0;
    },
    end() { active = false; root.visible = false; },
    update(dt, input) {
      if (!active) return;
      t += dt;
      wake = Math.min(1, wake + dt / CHIMERA.wake);
      fireCd = Math.max(0, fireCd - dt);
      chargeCd = Math.max(0, chargeCd - dt);
      moveRoot(dt, input);
      gait(dt);
      animate(dt);
      placeLegs();
    },
    headPos(out) {
      const [x, y, z] = CHIMERA.head;
      const c = Math.cos(api.yaw), s = Math.sin(api.yaw);
      const zz = z + lunge;
      return out.set(root.position.x + x * c + zz * s, root.position.y + y, root.position.z - x * s + zz * c);
    },
    fire(target) {
      if (!active || fireCd > 0) return false;
      fireCd = CHIMERA.fireGap;
      const key = gunKeys.length ? gunKeys[gunTurn++ % gunKeys.length] : '';
      if (key) recoil[key] = 1;
      let from = api.headPos(tmp);
      if (key && ctx.combine?.gunMuzzle?.(key, tmp2, outDir)) from = tmp2;
      ctx.events.emit('chimera.fire', { at: from, to: target ?? tmp3.copy(from).addScaledVector(tmp3.set(Math.sin(api.yaw), 0, Math.cos(api.yaw)), 60) });
      return true;
    },
    charge() {
      if (!active || chargeCd > 0 || chargeT > 0 || strikeT >= 0) return false;
      chargeT = CHIMERA.chargeTime;
      chargeCd = CHIMERA.chargeCd;
      ctx.events.emit('chimera.charge', { at: root.position, dir: tmp.set(Math.sin(api.yaw), 0, Math.cos(api.yaw)) });
      return true;
    },
    get charging() { return chargeT > 0; },
    get chargeCd() { return chargeCd; },
    brace(on) {
      if (on === bracing) return;
      bracing = on;
      ctx.events.emit('chimera.brace', { on, at: root.position });
    },
    get bracing() { return bracing; },
    strike(target) {
      strikeTo.copy(target);
      strikeT = 0;
      chargeT = 0;
      ctx.events.emit('strike.start', { at: api.headPos(tmp), to: strikeTo });
      return CHIMERA.strikeWind + CHIMERA.strikeLunge;
    },
    get striking() { return strikeT >= 0; },
    reset() {
      active = false; root.visible = false; fireCd = 0; chargeT = 0; chargeCd = 0; bracing = false; strikeT = -1;
      api.integrity = CHIMERA.integrity;
      speed = 0; turnRate = 0; wake = 0; crouch = 0; lunge = 0;
    },
  };
  // the bite clamps the jaw shut
  ctx.events.on('chimera.pin', () => { biteT = 0.8; });
  return api;
}

function smooth01(x: number): number { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); }
function wrapPi(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }
