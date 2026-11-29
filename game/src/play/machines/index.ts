/**
 * Machines owner: the five military machines as 35 detailed modules (src/sandbox/data.ts PIECES and VEHICLES).
 * Each module is one Object3D in its PIECE frame (origin at the piece box centre, axes = Piece.size), built by the
 * per-machine files (kitsune.ts, behemoth.ts, ladon.ts, phoenix.ts, aspidochelone.ts) with PartBuilder: one merged
 * vertex-coloured body mesh, plus wheel sets, tread loops and spinners where something turns (rig.ts). Every mesh stays
 * inside its piece box (R2); antennae, skids and the periscope are an `extra` mesh drawn only while in the vehicle.
 *   unit.root (the game moves it) -> chassis (bob, sag; identity when at rest) -> modules at their VEHICLES placements
 * Real models: manifest.json machines[id].file, one GLB node per module (`asp.gun_1`, hinge halves `_a` / `_b`), in the
 * piece frame. Swapped in at load; a node larger than its piece box by more than 0.10 m is scaled down about its origin
 * (one console.info per file). A missing file or entry keeps the code-built module, never a console error.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PIECE_BY_ID, VEHICLES } from '../../sandbox/data';
import { bounds, keyOf, placeForm } from '../../sandbox/measure';
import { RigMaterial } from '../../gfx/materials';
import { ModelMaterial } from '../../gfx/modelMaterial';
import { UNIT_ORDER, type MachineId, type MachineUnit, type MachinesLike, type ModuleKey, type ModuleRef, type PlayCtx } from '../types';
import { BASE } from './kit';
import { ModuleSpec, makeModule, type ModuleRig } from './rig';
import { kitBogie, kitCore, kitMask, kitTail } from './kitsune';
import { behBlade, behCore, behHorn, behMortar, behTrack } from './behemoth';
import { ladBoom, ladCarriage, ladCore, ladGrab, ladStab } from './ladon';
import { phxCore, phxFan, phxGun, phxRotor, phxTail } from './phoenix';
import { aspCore, aspCradle, aspGun, aspStern, aspWing } from './aspidochelone';
import { loadWhole, TEEN_SPOTS, WHOLE_SPOTS, type WholeModel } from './whole';
import { FORMS, POSES, ZERO, samplePose, seatsOf, type Pose, type Role, type SeatRt } from './forms';
import { buildStandKit } from './standkit';
import { TEEN, teenVehicleUrl } from '../cast';
import { loadTeenRobot, TEEN_FAR, TEEN_MID, type TeenIn, type TeenRobot } from './teenrobot';

const DEG = Math.PI / 180;
const BUILD: Record<string, (s: ModuleSpec) => void> = {
  'kit.core': kitCore, 'kit.mask': kitMask, 'kit.tail': kitTail, 'kit.bogie': kitBogie,
  'beh.core': behCore, 'beh.track': behTrack, 'beh.blade': behBlade, 'beh.horn': behHorn, 'beh.mortar': behMortar,
  'lad.core': ladCore, 'lad.carriage': ladCarriage, 'lad.boom': ladBoom, 'lad.grab': ladGrab, 'lad.stab': ladStab,
  'phx.core': phxCore, 'phx.gun': phxGun, 'phx.fan': phxFan, 'phx.rotor': phxRotor, 'phx.tail': phxTail,
  'asp.core': aspCore, 'asp.wing': aspWing, 'asp.gun': aspGun, 'asp.stern': aspStern, 'asp.cradle': aspCradle,
};
const SPECIAL_CD: Record<MachineId, number> = { KITSUNE: 9, BEHEMOTH: 6, LADON: 12, PHOENIX: 15, ASPIDOCHELONE: 14 };
/** each machine's main weapon (unit.muzzle) */
const MAIN_KEY: Record<MachineId, string> = {
  KITSUNE: 'kit.mask#0', BEHEMOTH: 'beh.mortar#0', LADON: 'lad.grab#0', PHOENIX: 'phx.gun#0', ASPIDOCHELONE: 'asp.gun#0',
};
/** fire direction in the module frame for the gun pieces (default +Z) */
const AIM: Record<string, [number, number, number]> = {
  'beh.mortar': [0, Math.cos(17 * DEG), Math.sin(17 * DEG)],
  'kit.tail': [0, Math.sin(41 * DEG), -Math.cos(41 * DEG)],
};
/** cold lamp glow colour per machine (never orange) */
const GLOW = 0xdfe9ff;

interface UnitLife {
  mat: RigMaterial;
  chassis: THREE.Group;
  rigs: ModuleRig[];
  dist: number;
  rotorAng: number;
  rotorFold: number;
  sag: number;
  smokeT: number;
  /** R4 whole model (null: code-built only), shown while wholeOn; at the footprint centre `foot` in the chassis */
  whole: WholeModel | null;
  wholeOn: boolean;
  foot: THREE.Vector3;
  /** main muzzle and anchors of the whole model, chassis frame */
  wMuzzle: THREE.Vector3;
  wAnchors: Record<string, THREE.Vector3>;
  /** round 3: half the spacing of a twin weapon on the model shown (the teen dump truck's two stacks); undefined = 0.9 */
  pair?: number;
  /** R13 standing form: s 0 vehicle .. 1 standing, the target, seats (change order), per-seat last blend (clanks),
   *  animation inputs from the game */
  form: { s: number; want: number; seats: SeatRt[]; refs: ModuleRef[]; last: number[]; wp: number; wa: number; kind: number; u: number; twist: number; stepSin: number; dirty: boolean;
    /** the standing form's own detail meshes (one per role, chassis frame), idle clock, head look (deg) */
    det: { role: Role; mesh: THREE.Mesh; c: THREE.Vector3 }[]; t: number; lookY: number; lookP: number };
  /** round 3 teen robot (TEEN cast): drawn as the standing form once loaded (null: the code-built form), shown while
   *  teenOn (the second half of the change and standing) */
  teen: TeenRobot | null;
  teenOn: boolean;
  teenIn: TeenIn;
}
const FORM_DUR = 1.0;
const ZV = new THREE.Vector3();

export function createMachines(ctx: PlayCtx): MachinesLike {
  const modules: Record<string, ModuleRef> = {};
  const rigs: Record<string, ModuleRig> = {};
  const units = {} as Record<MachineId, MachineUnit>;
  const life = {} as Record<MachineId, UnitLife>;
  const smokeAt = new THREE.Vector3();
  let tris = 0, meshes = 0;

  for (const id of UNIT_ORDER) {
    const root = new THREE.Group();
    root.name = `unit:${id}`;
    ctx.scene.add(root);
    const chassis = new THREE.Group();
    chassis.name = `chassis:${id}`;
    root.add(chassis);
    const mat = new RigMaterial(GLOW);
    mat.setGlow(1);
    const fb = bounds(placeForm(VEHICLES[id]));
    const foot = new THREE.Vector3((fb.min[0] + fb.max[0]) / 2, 0, (fb.min[2] + fb.max[2]) / 2);
    const sp = WHOLE_SPOTS[id];
    const wAnchors: Record<string, THREE.Vector3> = {};
    for (const k in sp.anchors) wAnchors[k] = new THREE.Vector3(...sp.anchors[k]).add(foot);
    const L: UnitLife = {
      mat, chassis, rigs: [], dist: 0, rotorAng: 0, rotorFold: 0, sag: 0, smokeT: 0,
      whole: null, wholeOn: false, foot, wMuzzle: new THREE.Vector3(...sp.muzzle).add(foot), wAnchors,
      form: { s: 0, want: 0, seats: seatsOf(id), refs: [], last: [], wp: 0, wa: 0, kind: -1, u: 0, twist: 0, stepSin: 0, dirty: false, det: [], t: 0, lookY: 0, lookP: 0 },
      teen: null, teenOn: false, teenIn: { t: 0, wp: 0, wa: 0, speed: 0, kind: -1, u: 0, lookY: 0, lookP: 0, fold: 0, twist: 0 },
    };
    life[id] = L;
    for (const pl of VEHICLES[id]) {
      const piece = PIECE_BY_ID[pl.piece];
      const key = keyOf(pl);
      const spec = new ModuleSpec(piece, BASE[id]);
      BUILD[piece.id](spec);
      const rig = makeModule(spec, mat, key);
      // budget pass 29 Nov: wheels, tread loops and spinners cast no shadow (they sit in the body's own shadow; about a
      // third of a module's triangles, drawn again in the shadow pass for nothing)
      for (const w of rig.wheels) w.traverse((o) => { o.castShadow = false; });
      for (const t of rig.treads) t.traverse((o) => { o.castShadow = false; });
      for (const sp of rig.spinners) sp.obj.traverse((o) => { o.castShadow = false; });
      const homePos = new THREE.Vector3(pl.pos[0], pl.pos[1], pl.pos[2]);
      const homeQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pl.rot[0] * DEG, pl.rot[1] * DEG, pl.rot[2] * DEG, 'YXZ'));
      rig.obj.position.copy(homePos);
      rig.obj.quaternion.copy(homeQuat);
      chassis.add(rig.obj);
      modules[key] = { key, piece, unit: id, obj: rig.obj, knee: 0, homePos, homeQuat };
      rigs[key] = rig;
      L.rigs.push(rig);
      tris += rig.tris;
      meshes += 1 + (rig.bodyB ? 1 : 0) + (rig.extra ? 1 : 0) + rig.wheels.length + rig.treads.length + rig.spinners.length;
    }
    for (const st of L.form.seats) { L.form.refs.push(modules[st.key]); L.form.last.push(0); }
    // the standing form's detail: one merged mesh per role, hidden in the vehicle
    const parts = buildStandKit(id, (pid) => PIECE_BY_ID[pid].size, BASE[id]);
    for (const role in parts) {
      const r = role as Role, b = parts[r]!;
      if (!b.count) continue;
      const mesh = b.bake(mat, `stand:${id}:${r}`);
      mesh.visible = false; mesh.castShadow = true; mesh.matrixAutoUpdate = true;
      chassis.add(mesh);
      const pv = r === 'body' ? FORMS[id].hip : FORMS[id].pivots[r] ?? FORMS[id].hip;
      L.form.det.push({ role: r, mesh, c: new THREE.Vector3(pv[0], pv[1], pv[2]) });
      tris += (mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.attributes.position.count) / 3;
      meshes += 1;
    }
    const mainRig = rigs[MAIN_KEY[id]];
    const mainLocal = (mainRig.muzzle ?? mainRig.anchors.jaw ?? new THREE.Vector3()).clone();
    const isPhx = id === 'PHOENIX';
    const core = L.rigs.find((r) => r.piece.kind === 'core');
    const unit: MachineUnit = {
      id, root, yaw: 0, speed: 0, hp: 100, maxHp: 100, disabled: false,
      specialCd: 0, specialMax: SPECIAL_CD[id], inVehicle: true,
      drive(dt, speed, t) {
        const d = speed * dt;
        L.dist += d;
        for (const r of L.rigs) {
          for (const w of r.wheels) w.roll(d);
          for (const tr of r.treads) tr.setOffset(-L.dist);
        }
        // altitude (Phoenix): rotor speed, bob and fold all follow it
        let k = 0;
        if (isPhx) {
          const g = ctx.level ? ctx.level.groundY(root.position.x, root.position.z) : 0;
          k = Math.min(1, Math.max(0, (root.position.y - g) / 12));
        }
        spin(L, dt, isPhx ? k : 1, speed, isPhx);
        // round 3: the teen helicopter's real rotor and tail rotor spin with the flight
        if (L.whole?.spinners.length) for (const s of L.whole.spinners) {
          if (s.name === 'tail_rotor') s.obj.rotation.x = L.rotorAng * 2.7;
          else s.obj.rotation[s.axis] = L.rotorAng;
        }
        if (L.whole?.rotorDisc) {
          const rate = Math.min(1, k / 0.15);
          L.whole.rotorDisc.visible = rate > 0.02;
          (L.whole.rotorDisc.material as THREE.MeshBasicMaterial).opacity = 0.09 * rate;
        }
        // chassis: Phoenix bob and lean; disabled sag
        const target = unit.disabled ? 1 : 0;
        L.sag += Math.max(-dt * 1.5, Math.min(dt * 1.5, target - L.sag));
        const s = L.sag * L.sag * (3 - 2 * L.sag);
        const lean = Math.max(-1, Math.min(1, speed / 30));
        chassis.position.set(0, (isPhx ? Math.sin(t * 1.7) * 0.22 * k : 0) - 0.1 * s, 0);
        chassis.rotation.set((isPhx ? lean * 0.14 * k : 0) + 0.035 * s, 0, (isPhx ? Math.sin(t * 1.1) * 0.03 * k : 0) + 0.06 * s);
        mat.setGlow(1 - 0.85 * s);
        if (unit.disabled) {
          L.smokeT -= dt;
          if (L.smokeT <= 0) {
            L.smokeT = 0.33;
            if (core) {
              core.obj.updateWorldMatrix(true, false);
              smokeAt.set(0, core.piece.size[1] * 0.5, 0);
              core.obj.localToWorld(smokeAt);
              ctx.events.emit('machine.smoke', { id, at: smokeAt, k: s });
            }
          }
        } else L.smokeT = 0;
      },
      muzzle(out) {
        if (L.teenOn && L.teen) return L.teen.point('alt', out, 0);
        if (L.wholeOn) { chassis.updateWorldMatrix(true, false); return chassis.localToWorld(out.copy(L.wMuzzle)); }
        mainRig.obj.updateWorldMatrix(true, false);
        return mainRig.obj.localToWorld(out.copy(mainLocal));
      },
    };
    units[id] = unit;
  }

  /** spinners: rotor (A, and B 90 deg ahead unless folded), fans, props, tail fan. k = Phoenix altitude 0..1. */
  function spin(L: UnitLife, dt: number, k: number, speed: number, phx: boolean): void {
    if (phx) {
      const rate = 15 * Math.min(1, k / 0.15);
      L.rotorAng += rate * dt;
      const fold = k < 0.04 ? 1 : 0;
      L.rotorFold += Math.max(-dt * 1.2, Math.min(dt * 1.2, fold - L.rotorFold));
      if (L.rotorFold > 0 && rate < 1) {
        const near = Math.round(L.rotorAng / Math.PI) * Math.PI;
        L.rotorAng += (near - L.rotorAng) * Math.min(1, dt * 3);
      }
    }
    for (const r of L.rigs) for (const s of r.spinners) {
      if (!s.obj.parent || !s.obj.visible) continue;
      switch (s.kind) {
        case 'rotorA': s.obj.rotation.y = L.rotorAng; break;
        case 'rotorB': s.obj.rotation.y = L.rotorAng + (Math.PI / 2) * (1 - L.rotorFold); break;
        case 'fan': s.obj.rotation.z += (4 + 26 * k) * dt; break;
        case 'tailfan': s.obj.rotation.x += 40 * k * dt; break;
        case 'prop': s.obj.rotation.z += (1.5 + Math.abs(speed) * 0.9) * dt; break;
        case 'roll': s.obj.rotation.x += speed * dt; break;
      }
    }
  }

  const setKnee = (key: ModuleKey, deg: number): void => {
    const m = modules[key];
    m.knee = deg;
    const r = rigs[key];
    if (!r.pivot || !r.bHolder) return;
    const h = m.piece.size[1];
    r.pivot.position.y = deg >= 0 ? h / 2 : -h / 2;
    r.bHolder.position.y = -r.pivot.position.y;
    r.pivot.rotation.x = deg * DEG;
  };

  /** R4: whole model <-> code-built modules for one machine, in one frame (both ride the same chassis) */
  const showWhole = (id: MachineId, on: boolean): void => {
    const L = life[id];
    if (!L || !L.whole) return;
    L.wholeOn = on;
    L.whole.group.visible = on;
    for (const r of L.rigs) r.obj.visible = !on;
  };

  // ---------------------------------------------------------------- R13 standing forms
  const formAt = new THREE.Vector3(), fp = new THREE.Vector3(), fq = new THREE.Quaternion(), rq = new THREE.Quaternion(), bq = new THREE.Quaternion();
  const fe = new THREE.Euler(0, 0, 0, 'YXZ'), piv = new THREE.Vector3(), hipV = new THREE.Vector3(), poseA: Pose = { ...ZERO }, poseB: Pose = { ...ZERO };
  const backOut = (x: number): number => { const c = 1.9; const y = x - 1; return 1 + (c + 1) * y * y * y + c * y * y; };
  /** blend of seat i at change progress s (staggered; overshoot on the side it arrives at) */
  function seatBlend(F: UnitLife['form'], i: number): number {
    const n = F.seats.length, start = n > 1 ? (F.seats[i].order / (n - 1)) * 0.42 : 0;
    const x = Math.max(0, Math.min(1, (F.s - start) / 0.58));
    return F.want === 1 ? backOut(x) : 1 - backOut(1 - x);
  }
  function homeForm(id: MachineId): void {
    const F = life[id].form;
    for (const m of F.refs) { m.obj.position.copy(m.homePos); m.obj.quaternion.copy(m.homeQuat); m.obj.scale.setScalar(1); m.obj.visible = true; if (m.knee !== 0) setKnee(m.key, 0); const r = rigs[m.key]; if (r.extra) r.extra.visible = true; }
    for (const d of F.det) d.mesh.visible = false;
    teenShow(id, false);
  }
  /** the teen robot on / off (the modules and the standing detail are hidden under it) */
  function teenShow(id: MachineId, on: boolean): void {
    const L = life[id];
    if (!L.teen) { L.teenOn = false; return; }
    L.teenOn = on;
    L.teen.root.visible = on;
    for (const m of L.form.refs) m.obj.visible = !on;
    if (on) for (const d of L.form.det) d.mesh.visible = false;
  }
  const tv = new THREE.Vector3(), tq = new THREE.Quaternion(), tq2 = new THREE.Quaternion();
  /** pose the teen robot from the form inputs; it takes over from the modules at the middle of the change */
  function teenPose(id: MachineId): void {
    const L = life[id], F = L.form, R = L.teen;
    if (!R) return;
    const on = F.s > 0.5;
    // round 3: the hand-over at the middle of a change is covered by a burst (fxcam: machine.form 'swap')
    if (on !== L.teenOn && F.s > 0 && F.s < 1 && units[id].inVehicle) {
      L.chassis.updateWorldMatrix(true, false);
      formAt.set(0, FORMS[id].mid * 0.55, 0); L.chassis.localToWorld(formAt);
      ctx.events.emit('machine.form', { id, at: formAt, stand: F.want === 1, beat: 'swap', k: 1 });
    }
    if (on !== L.teenOn || on) teenShow(id, on);
    if (!on) return;
    const I = L.teenIn;
    I.t = F.t; I.wp = F.wp; I.wa = F.wa; I.speed = Math.abs(units[id].speed); I.kind = F.kind; I.u = F.u;
    I.lookY = F.lookY; I.lookP = F.lookP; I.twist = F.twist;
    I.fold = F.s >= 1 ? 0 : 1 - (F.s - 0.5) / 0.5;
    R.root.scale.setScalar(0.82 + 0.18 * (1 - I.fold));
    R.pose(I);
    // the game still fires some alternate attacks from module frames (Kitsune: the tail rack's tips; Behemoth: the
    // stack mortars): the hidden modules ride the robot so those shots leave from its booms / fists
    if (id === 'KITSUNE') {
      const m = modules['kit.tail#0'];
      R.point('ring', tv); L.chassis.worldToLocal(tv);
      m.obj.position.copy(tv); m.obj.scale.setScalar(1);
      L.chassis.getWorldQuaternion(tq).invert(); (R.bones.ring ?? R.bones.torso).getWorldQuaternion(tq2);
      m.obj.quaternion.copy(tq.multiply(tq2));
    } else if (id === 'BEHEMOTH') {
      for (const [key, i] of [['beh.mortar#0', 0], ['beh.mortar#1', 1]] as const) {
        const m = modules[key], r = rigs[key];
        R.point('alt', tv, i); L.chassis.worldToLocal(tv);
        m.obj.quaternion.identity(); m.obj.scale.setScalar(1);
        m.obj.position.copy(tv).sub(r.muzzle ?? ZV);
      }
    }
  }
  function formTick(id: MachineId, dt: number): void {
    const L = life[id], F = L.form;
    if (F.s === F.want && !F.dirty && F.s === 0) return;
    const prev = F.s;
    F.t += dt;
    // head look: toward the sight for the player's machine, toward the nearest Ember for the others (deg, eased)
    {
      const u = units[id], gm = ctx.game as unknown as { active?: string } | undefined;
      const tgt = gm && gm.active === id && ctx.aim ? ctx.aim.point : (ctx.ember ? ctx.ember.pos : null);
      let ly = 0, lp = 0;
      if (tgt && F.s > 0.5) {
        const dx = tgt.x - u.root.position.x, dz = tgt.z - u.root.position.z;
        let a = Math.atan2(dx, dz) - u.yaw; a = Math.atan2(Math.sin(a), Math.cos(a));
        ly = Math.max(-40, Math.min(40, a / DEG));
        lp = Math.max(-18, Math.min(14, -Math.atan2(tgt.y - u.root.position.y - FORMS[id].mid, Math.hypot(dx, dz) + 1) / DEG));
      }
      const k = 1 - Math.exp(-dt * 5);
      F.lookY += (ly - F.lookY) * k; F.lookP += (lp - F.lookP) * k;
    }
    if (F.s < F.want) F.s = Math.min(F.want, F.s + dt / FORM_DUR);
    else if (F.s > F.want) F.s = Math.max(F.want, F.s - dt / FORM_DUR);
    F.dirty = false;
    // clanks: a seat that just arrived (sparks and a clank each), and the end beat
    if (prev !== F.s) {
      for (let i = 0; i < F.seats.length; i++) {
        const b = seatBlend(F, i), was = F.last[i];
        const arrived = F.want === 1 ? (was < 0.97 && b >= 0.97) : (was > 0.03 && b <= 0.03);
        F.last[i] = b;
        if (arrived) {
          const m = F.refs[i];
          m.obj.updateWorldMatrix(true, false); m.obj.getWorldPosition(formAt);
          ctx.events.emit('machine.form', { id, at: formAt, stand: F.want === 1, beat: 'clank', k: Math.min(1, m.piece.mass_t / 10) });
        }
      }
      if (F.s === F.want) {
        L.chassis.updateWorldMatrix(true, false);
        formAt.set(0, F.want ? FORMS[id].mid * 0.5 : 1, 0); L.chassis.localToWorld(formAt);
        ctx.events.emit('machine.form', { id, at: formAt, stand: F.want === 1, beat: 'end', k: 1 });
      }
    }
    if (F.s === 0) { homeForm(id); showWhole(id, true); return; }
    // footfalls: one per half walk cycle
    if (F.s === 1 && F.wa > 0.2) {
      const sn = Math.sin(F.wp);
      if ((sn >= 0) !== (F.stepSin >= 0)) {
        L.chassis.updateWorldMatrix(true, false);
        formAt.set(sn >= 0 ? 1.5 : -1.5, 0, 0.5); L.chassis.localToWorld(formAt);
        ctx.events.emit('machine.form', { id, at: formAt, stand: true, beat: 'step', k: F.wa });
      }
      F.stepSin = sn;
    }
    poseForm(id);
  }
  function rot(out: THREE.Quaternion, p: number, y: number, r: number): THREE.Quaternion { fe.set(p * DEG, y * DEG, r * DEG, 'YXZ'); return out.setFromEuler(fe); }
  /** write every module of a unit: its standing seat (animated by the game's walk / melee inputs) blended from home */
  function poseForm(id: MachineId): void {
    const L = life[id], F = L.form, D = FORMS[id];
    // the animation pose: melee / alternate attack keys plus the walk
    const P = poseA;
    if (F.kind === 0) samplePose(POSES[id].melee, F.u, P);
    else if (F.kind === 2) samplePose(POSES[id].alt, F.u, P);
    else Object.assign(P, ZERO);
    if (D.rest) for (const k in D.rest) { const kk = k as keyof Pose; P[kk] += D.rest[kk] ?? 0; }
    const sw = Math.sin(F.wp) * F.wa;
    P.ll += D.swing * sw; P.lr -= D.swing * sw;
    P.dy += D.bob * Math.abs(Math.cos(F.wp)) * F.wa - D.bob * 0.5 * F.wa;
    P.br += D.sway * sw; P.al -= D.swing * 0.6 * sw; P.ar += D.swing * 0.6 * sw;
    P.by += F.twist;
    // Phoenix: the rotor stays folded in line while it stands (the wing bar)
    if (id === 'PHOENIX' && F.s > 0.3) { L.rotorFold = 1; L.rotorAng = Math.round(L.rotorAng / Math.PI) * Math.PI; for (const r of L.rigs) for (const sp of r.spinners) if (sp.kind === 'rotorA' || sp.kind === 'rotorB') sp.obj.rotation.y = L.rotorAng; }
    // idle life: breathing, the head on the sight, tails / wings swaying
    const br = Math.sin(F.t * 2.1), sw2 = Math.sin(F.t * 1.3 + 0.7);
    P.dy += 0.07 * br * (1 - F.wa); P.bp += 0.8 * br;
    P.al += 2.5 * br; P.ar += 2.5 * br; P.alr += 2 * sw2 * (id === 'PHOENIX' ? 3 : 1); P.tp += 4 * sw2;
    P.hy += F.lookY; P.hp += F.lookP;
    hipV.set(D.hip[0], D.hip[1], D.hip[2]);
    rot(bq, P.bp, P.by, P.br);
    for (let i = 0; i < F.seats.length; i++) {
      const st = F.seats[i], m = F.refs[i];
      fp.copy(st.pos); fq.copy(st.quat);
      roleXf(D, P, st.role, fp, fq);
      const b = seatBlend(F, i);
      m.obj.position.lerpVectors(m.homePos, fp, b);
      m.obj.position.y += Math.sin(Math.PI * Math.max(0, Math.min(1, b))) * (1.2 + 0.08 * m.piece.mass_t);
      m.obj.quaternion.slerpQuaternions(m.homeQuat, fq, b);
      if (st.scale !== 1) m.obj.scale.setScalar(1 + (st.scale - 1) * Math.max(0, Math.min(1, b)));
      if (st.hide) m.obj.visible = b < 0.9;
      const r = rigs[m.key];
      if (r.extra) r.extra.visible = b < 0.5;
      const kn = st.knee * Math.max(0, Math.min(1.08, b));
      if (st.knee !== 0 && kn !== m.knee) setKnee(m.key, kn);
    }
    // the detail: grows out of its pivot over the second half of the change
    let g = Math.max(0, Math.min(1, (F.s - 0.45) / 0.55)); g = g * g * (3 - 2 * g);
    for (const d of F.det) {
      d.mesh.visible = g > 0.02;
      if (!d.mesh.visible) continue;
      fp.set(0, 0, 0); fq.identity();
      roleXf(D, P, d.role, fp, fq);
      // x -> g * q x + q c (1 - g) + t: scaled about the pivot c
      piv.copy(d.c).applyQuaternion(fq).multiplyScalar(1 - g);
      d.mesh.position.copy(fp).add(piv);
      d.mesh.quaternion.copy(fq);
      d.mesh.scale.setScalar(Math.max(0.001, g));
    }
    void poseB;
    teenPose(id);
  }
  /** a role's animated transform applied to (pos, quat): the limb about its pivot, then the upper body about the hip */
  function roleXf(D: (typeof FORMS)[MachineId], P: Pose, role: Role, pos: THREE.Vector3, q: THREE.Quaternion): void {
    const pv = D.pivots[role];
    let lp = 0, ly = 0, lr = 0;
    switch (role) {
      case 'legL': lp = P.ll; break;
      case 'legR': lp = P.lr; break;
      case 'armL': lp = P.al; lr = P.alr; break;
      case 'armR': lp = P.ar; lr = P.arr; break;
      case 'head': lp = P.hp; ly = P.hy; break;
      case 'tail': lp = P.tp; break;
      default: break;
    }
    if (pv && (lp !== 0 || ly !== 0 || lr !== 0)) {
      piv.set(pv[0], pv[1], pv[2]);
      rot(rq, lp, ly, lr);
      pos.sub(piv).applyQuaternion(rq).add(piv);
      q.premultiply(rq);
    }
    if (role !== 'legL' && role !== 'legR' && role !== 'base') {
      pos.sub(hipV).applyQuaternion(bq).add(hipV);
      q.premultiply(bq);
      pos.y += P.dy;
      pos.z += P.dz;
    }
  }

  const api: MachinesLike = {
    units, modules, showWhole,
    wholeShown: (id) => !!life[id]?.wholeOn,
    takeModule(key, parent) {
      const m = modules[key];
      const r = rigs[key];
      if (life[m.unit].form.s > 0 && units[m.unit].inVehicle) { api.snapForm!(m.unit, false); showWhole(m.unit, false); } // a standing machine is in its vehicle seats first
      if (life[m.unit].wholeOn) showWhole(m.unit, false); // the call: the modules take over before the first one moves
      parent.attach(m.obj);
      units[m.unit].inVehicle = false;
      if (r.extra) r.extra.visible = false;
      if (r.spinners.length && m.unit === 'PHOENIX') { // a rotor out of its vehicle is folded into its box
        const L = life.PHOENIX;
        L.rotorFold = 1;
        L.rotorAng = Math.round(L.rotorAng / Math.PI) * Math.PI;
        for (const s of r.spinners) if (s.kind === 'rotorA' || s.kind === 'rotorB') s.obj.rotation.y = L.rotorAng;
      }
      return m;
    },
    setModulePose(key, pos, quat, knee) {
      const m = modules[key];
      m.obj.position.copy(pos);
      m.obj.quaternion.copy(quat);
      if (knee !== undefined && knee !== m.knee) setKnee(key, knee);
    },
    setKnee,
    returnAll() {
      for (const key in modules) {
        const m = modules[key];
        const L = life[m.unit];
        if (m.obj.parent !== L.chassis) L.chassis.add(m.obj);
        m.obj.position.copy(m.homePos);
        m.obj.quaternion.copy(m.homeQuat);
        if (m.knee !== 0) setKnee(key, 0);
        const r = rigs[key];
        if (r.extra) r.extra.visible = true;
      }
      for (const id of UNIT_ORDER) {
        const F = life[id].form; F.s = 0; F.want = 0; F.dirty = false; F.kind = -1; F.wa = 0; F.twist = 0; teenShow(id, false);
        for (let i = 0; i < F.last.length; i++) F.last[i] = 0;
        units[id].inVehicle = true; showWhole(id, true);
      }
    },
    update(dt, t) {
      for (const id of UNIT_ORDER) {
        const u = units[id], F = life[id].form;
        if (u.inVehicle) { u.drive(dt, F.s > 0 ? 0 : u.speed, t); formTick(id, dt); }
        else spin(life[id], dt, 0, 0, id === 'PHOENIX'); // out of the vehicle: rotor stays folded, fans idle
      }
    },
    setForm(id, stand) {
      const L = life[id], F = L.form, u = units[id];
      if (!u.inVehicle || !L.rigs.every((r) => r.obj.parent === L.chassis)) return false;
      const want = stand ? 1 : 0;
      if (F.want === want) return false;
      if (F.s > 0 && F.s < 1) return false; // mid-change: no spam
      F.want = want; F.dirty = true;
      if (stand) { showWhole(id, false); }
      L.chassis.updateWorldMatrix(true, false);
      formAt.set(0, FORMS[id].mid * 0.6, 0); L.chassis.localToWorld(formAt);
      ctx.events.emit('machine.form', { id, at: formAt, stand, beat: 'start', k: 1 });
      return true;
    },
    snapForm(id, stand) {
      const L = life[id], F = L.form;
      if (!units[id].inVehicle) return;
      F.want = F.s = stand ? 1 : 0; F.dirty = true;
      for (let i = 0; i < F.last.length; i++) F.last[i] = F.s;
      if (stand) showWhole(id, false);
      poseForm(id);
      if (!stand) { homeForm(id); showWhole(id, true); }
    },
    formK: (id) => life[id].form.s,
    standing: (id) => life[id].form.want === 1,
    formBusy: (id) => { const F = life[id].form; return F.s !== F.want ? Math.abs(F.want - F.s) * FORM_DUR : 0; },
    formAnim(id, wp, wa, kind, u, twist) { const F = life[id].form; F.wp = wp; F.wa = wa; F.kind = kind; F.u = u; F.twist = twist; },
    reset() {
      api.returnAll();
      for (const id of UNIT_ORDER) {
        const u = units[id], L = life[id];
        u.hp = u.maxHp; u.disabled = false; u.specialCd = 0; u.speed = 0;
        L.sag = 0; L.smokeT = 0; L.chassis.position.set(0, 0, 0); L.chassis.rotation.set(0, 0, 0); L.mat.setGlow(1);
      }
    },
    moduleMuzzle(key, out) {
      const r = rigs[key];
      if (!r || !r.muzzle) return false;
      out.copy(r.muzzle);
      return true;
    },
    moduleAim(key, out) {
      const r = rigs[key];
      if (!r || !r.muzzle) return false;
      const a = AIM[r.piece.id];
      if (a) out.set(a[0], a[1], a[2]); else out.set(0, 0, 1);
      return true;
    },
    anchor(id, name, out) {
      const L = life[id];
      if (!L) return false;
      if (L.teenOn && L.teen && id === 'LADON' && (name === 'jaw' || name === 'hook' || name === 'winch')) { L.teen.point('jaw', out); return true; }
      const wa = L.wholeOn ? L.wAnchors[name] : undefined;
      if (wa) { L.chassis.updateWorldMatrix(true, false); L.chassis.localToWorld(out.copy(wa)); return true; }
      for (const r of L.rigs) {
        const a = r.anchors[name];
        if (!a) continue;
        r.obj.updateWorldMatrix(true, false);
        r.obj.localToWorld(out.copy(a));
        return true;
      }
      return false;
    },
  };

  const stats = { tris, meshes, glb: {} as Record<string, string>, whole: {} as Record<string, string>, wholeTris: 0, teen: {} as Record<string, string>, teenTris: 0 };
  api.modelsReady = loadModels(ctx, rigs, life, stats).catch((e) => { console.info('machines: real models skipped:', String(e)); })
    .then(() => loadWholes(ctx, life, stats, showWhole))
    .catch((e) => { console.info('machines: whole models skipped:', String(e)); })
    .then(() => loadTeens(ctx, life, stats))
    .then(() => { for (const id of UNIT_ORDER) if (life[id].form.s > 0) { life[id].form.dirty = true; poseForm(id); } })
    .catch((e) => { console.info('machines: teen robots skipped:', String(e)); });
  (window as unknown as { __machines: unknown }).__machines = { stats, ready: api.modelsReady, rigs, api, life };
  return api;
}

// ------------------------------------------------------------------------------------------------------------------
// Real-model swap
// ------------------------------------------------------------------------------------------------------------------
async function loadModels(ctx: PlayCtx, rigs: Record<string, ModuleRig>, life: Record<MachineId, UnitLife>, stats: { glb: Record<string, string> }): Promise<void> {
  if (ctx.flags.get('blockout') === '1') return;
  const list = ctx.manifest?.machines ?? {};
  for (const id of UNIT_ORDER) {
    const entry = list[id];
    if (!entry?.file) continue;
    const file = entry.file;
    try {
      const res = await fetch(`assets/play/${file}`);
      if (!res.ok) { console.info(`machines: ${file} missing, code-built ${id}`); stats.glb[id] = 'missing'; continue; }
      const buf = await res.arrayBuffer();
      if (buf.byteLength < 12 || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') {
        console.info(`machines: ${file} missing, code-built ${id}`); stats.glb[id] = 'missing'; continue;
      }
      const gltf = await new GLTFLoader().parseAsync(buf, 'assets/play/');
      gltf.scene.updateMatrixWorld(true);
      const byName = new Map<string, THREE.Mesh>();
      gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) byName.set(o.name, o as THREE.Mesh); });
      // GLTFLoader may name a single-primitive mesh after its node, or its parent node carries the name
      gltf.scene.traverse((o) => { if (!(o as THREE.Mesh).isMesh && o.children.length === 1 && (o.children[0] as THREE.Mesh).isMesh && !byName.has(o.name)) byName.set(o.name, o.children[0] as THREE.Mesh); });
      let material: THREE.Material | null = null;
      const L = life[id];
      const scaled: string[] = [];
      let used = 0;
      const place = (src: THREE.Mesh, parent: THREE.Object3D, size: readonly number[], name: string): void => {
        const g = src.geometry.clone();
        g.applyMatrix4(src.matrixWorld);
        for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
        g.computeBoundingBox();
        const bb = g.boundingBox!;
        let s = 1;
        for (let a = 0; a < 3; a++) {
          const lim = size[a] / 2 + 0.1;
          const mx = Math.max(Math.abs(bb.min.getComponent(a)), Math.abs(bb.max.getComponent(a)));
          if (mx > lim) s = Math.min(s, lim / mx);
        }
        if (s < 1) { g.scale(s, s, s); scaled.push(`${name} x${s.toFixed(3)}`); }
        if (!material) {
          const sm = (Array.isArray(src.material) ? src.material[0] : src.material) as THREE.MeshStandardMaterial;
          if (sm?.map) { sm.map.colorSpace = THREE.SRGBColorSpace; material = new ModelMaterial(sm.map, L.mat.cel); }
          else material = new THREE.MeshToonMaterial({ color: sm?.color ?? 0x777777 });
        }
        const m = new THREE.Mesh(g, material);
        m.name = `glb:${name}`; m.castShadow = true; m.receiveShadow = true;
        parent.add(m);
        used++;
      };
      for (const key in rigs) {
        const r = rigs[key];
        if (r.piece.machine !== id) continue;
        const base = key.replace('#', '_');
        // GLTFLoader sanitises node names ('beh.blade_0' -> 'behblade_0'); look up both spellings
        const get = (n: string): THREE.Mesh | undefined => byName.get(n) ?? byName.get(THREE.PropertyBinding.sanitizeNodeName(n));
        const whole = get(base), a = get(`${base}_a`), b = get(`${base}_b`);
        if (!whole && !a && !b) continue;
        for (const o of r.code) o.visible = false;
        if (r.extra) { r.extra.removeFromParent(); r.extra = null; } // the model carries its own skids / masts
        const rotor = r.spinners.find((sp) => sp.kind === 'rotorA');
        if (rotor && whole) { // the model's rotor spins in flight like the code one (its blades come folded in the box)
          rotor.obj.visible = true;
          for (const c of rotor.obj.children) c.visible = false;
          place(whole, rotor.obj, r.piece.size, base);
        } else if (a || b) {
          if (a) place(a, r.obj, r.piece.size, `${base}_a`);
          if (b) place(b, r.bHolder ?? r.obj, r.piece.size, `${base}_b`);
        } else if (whole) place(whole, r.obj, r.piece.size, base);
      }
      stats.glb[id] = `${file}: ${used} nodes`;
      if (scaled.length) console.info(`machines: ${file}: scaled ${scaled.length} node(s) down to fit their piece boxes (R2): ${scaled.join(', ')}`);
    } catch (e) {
      console.info(`machines: ${file} not used (${String(e)}), code-built ${id}`);
      stats.glb[id] = 'error';
    }
  }
}

// ------------------------------------------------------------------------------------------------------------------
// R4 whole models (manifest.json "whole"): one per machine, on the chassis at the footprint centre
// ------------------------------------------------------------------------------------------------------------------
async function loadWholes(ctx: PlayCtx, life: Record<MachineId, UnitLife>, stats: { whole: Record<string, string>; wholeTris: number }, show: (id: MachineId, on: boolean) => void): Promise<void> {
  if (ctx.flags.get('blockout') === '1' || ctx.flags.get('whole') === '0') return;
  const list = ctx.manifest?.whole ?? {};
  await Promise.all(UNIT_ORDER.map(async (id) => {
    let file = list[id]?.file;
    const L = life[id];
    // TEEN: the teen vehicle model replaces the whole model when its file exists (a miss keeps the current one)
    let tw: WholeModel | null = null;
    if (TEEN) {
      const tf = teenVehicleUrl(id.toLowerCase()).replace(/^assets\/play\//, '');
      tw = await loadWhole(tf, id, L.mat.cel).catch(() => null);
      if (tw) {
        file = tf;
        // round 3: the teen model's own muzzle and anchors (whole.ts TEEN_SPOTS), not the military model's
        const sp = TEEN_SPOTS[id];
        L.wMuzzle.set(...sp.muzzle).add(L.foot);
        for (const k in L.wAnchors) delete L.wAnchors[k];
        for (const k in sp.anchors) L.wAnchors[k] = new THREE.Vector3(...sp.anchors[k]).add(L.foot);
        L.pair = sp.pair;
      }
    }
    if (!file) return;
    try {
      const w = tw ?? await loadWhole(file, id, L.mat.cel);
      if (!w) { console.info(`machines: ${file} missing, code-built ${id}`); stats.whole[id] = 'missing'; return; }
      w.group.position.copy(L.foot);
      L.chassis.add(w.group);
      L.whole = w;
      stats.whole[id] = `${file}: ${w.tris} tris`;
      stats.wholeTris += w.tris;
      // shown only while the machine is whole in its vehicle (a model arriving mid-build waits for returnAll)
      const home = L.rigs.every((r) => r.obj.parent === L.chassis);
      show(id, home);
    } catch (e) {
      console.info(`machines: ${file} not used (${String(e)}), code-built ${id}`);
      stats.whole[id] = 'error';
    }
  }));
}

// ------------------------------------------------------------------------------------------------------------------
// Round 3 teen robots (TEEN cast): the standing form's real model, one skinned mesh per machine
// ------------------------------------------------------------------------------------------------------------------
async function loadTeens(ctx: PlayCtx, life: Record<MachineId, UnitLife>, stats: { teen: Record<string, string>; teenTris: number }): Promise<void> {
  if (!TEEN || ctx.flags.get('blockout') === '1' || ctx.flags.get('teen') === '0') return;
  // one at a time: five 3-4 MB GLBs parsed at once spike memory on small machines
  for (const id of UNIT_ORDER) {
    const L = life[id];
    try {
      const r = await loadTeenRobot(id, L.mat.cel);
      if (!r) { console.info(`machines: teen robot ${id} missing, code-built standing form`); stats.teen[id] = 'missing'; continue; }
      r.root.visible = false;
      L.chassis.add(r.root);
      L.teen = r;
      stats.teen[id] = `${r.tris} tris (mid ${r.midTris} > ${TEEN_MID} m, far ${r.farTris} > ${TEEN_FAR} m)`;
      stats.teenTris += r.tris;
    } catch (e) {
      console.info(`machines: teen robot ${id} not used (${String(e)}), code-built standing form`);
      stats.teen[id] = 'error';
    }
  }
}
