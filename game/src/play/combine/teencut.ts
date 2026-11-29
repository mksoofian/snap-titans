/**
 * Round 4 (combine owner, 30 Nov; TEEN cast only, `cast=mil` never builds this): the SIMPLE CHIMERA combine made only of
 * the real teen models, and its reverse. No code-built modules, no baked plan.
 *
 * COMBINE (frozen world, `game/index.ts` drives it from cutFrame with the cutscene clock; about 5 s + the hero pose):
 *   The five teen vehicles (clones of the machines' own whole models, so the look is the game's) race in from five
 *   directions, one after another each leaps to its DOCK POINT; on landing: a flash in the machine's colour, burst rays
 *   and sparks, the vehicle is gone and ITS beast part(s) appear just off their seat and snap on (0.16 s, accelerating)
 *   with a clank, sparks and a camera punch. Order (TEEN_DOCKS, one row per beat): legs (Behemoth) so it stands, body and
 *   fox head (Kitsune), crane arm (Ladon), shield (Aspidochelone), rotor and tail fan on the back (Phoenix); then the head
 *   wakes up (eye glint, roar). The real CHIMERA is already standing there (chimera.begin is called before `start`), with
 *   every one of its part meshes hidden; each snap shows the real part, so the finished beast is exactly the playable one.
 *
 * SPLIT (frozen, SPLIT_LEN s): CHIMERA flashes, its parts fly a few metres off their seats, each turns back into its
 *   vehicle under a flash in its colour, and the five vehicles arc out and land round it. From the Grand Titan: a flash,
 *   the giant is gone, the five drop from its chest and land round it.
 *
 * A NEW TEEN CHIMERA MODEL: drop `public/assets/play/teen/chimera-teen.glb` (chimera/model.ts loads it instead of
 * chimera-model.glb when it exists; same convention: one glTF node per part, named, translation = its joint, beast frame
 * metres +Z forward +Y up +X the beast's left, ground y = 0). The rig needs the eight parts body, crane, legLF, legRF, legLH,
 * shield, fan, rotor; any other named part rides the body. Then list its parts here in TEEN_DOCKS (machine, part names,
 * where the part comes in from); a part name with no mesh is skipped, a part with no row pops in on the head beat.
 */
import * as THREE from 'three';
import type { MachineId, PlayCtx, Site, ChimeraLike } from '../types';
import { addLod } from '../machines/lod';
import { ModelMaterial } from '../../gfx/modelMaterial';
import { RigMaterial } from '../../gfx/materials';

/** one row per beat, in dock order. parts: mesh names of the CHIMERA model (`chimera-model:<name>`; legRH is the mirrored
 *  hind leg); from: where the parts come in from, beast frame (x the beast's left, y up, z forward), metres off the seat;
 *  side: the beast-frame direction (deg, 0 = in front, 90 = its left) the vehicle races in from; air: it flies (m up). */
export interface TeenDock { id: MachineId; parts: string[]; from: [number, number, number]; side: number; air?: number; color: number }
export const TEEN_DOCKS: TeenDock[] = [
  // round 4 integrator: rows for the teen model (chimera-teen.glb); the old chimera-model.glb's names (rotor) are kept
  // in the rows so the old file still docks every part. The fox head is a part of its own: the Kitsune row brings it
  // with the body and the tail fan; the head WAKES last (eyes, roar). A name with no mesh is skipped.
  { id: 'BEHEMOTH', parts: ['legLF', 'legRF', 'legLH', 'legRH'], from: [0, 7, 0], side: 130, color: 0xe03a4e },
  { id: 'KITSUNE', parts: ['body', 'head', 'fan'], from: [0, 13, -2], side: 180, color: 0x5a8cff },
  { id: 'LADON', parts: ['crane', 'dragonTail'], from: [-9, 4, -4], side: -120, color: 0x3fd497 },
  { id: 'ASPIDOCHELONE', parts: ['shield'], from: [10, 6, 0], side: 95, color: 0xa585ff },
  { id: 'PHOENIX', parts: ['wingL', 'wingR', 'rotor'], from: [0, 10, -4], side: -80, air: 16, color: 0xffd640 },
];
/** the split: the side of the beast (deg, beast frame) each machine lands on, 72 deg apart so no two touch */
export const SPLIT_SIDE: Record<MachineId, number> = { KITSUNE: 180, BEHEMOTH: 108, ASPIDOCHELONE: 36, PHOENIX: -36, LADON: -108 };
/** beat times (s from the cutscene start): first dock, gap between docks, the leap before each dock, the snap */
export const TEEN_CUT = { first: 1.15, gap: 0.72, leap: 0.55, snap: 0.16, wake: 0.55 } as const;
/** the head wakes up this long after the last dock; the hero pose starts with it */
export const TEEN_CUT_WAKE = TEEN_CUT.first + TEEN_CUT.gap * (TEEN_DOCKS.length - 1) + TEEN_CUT.snap + TEEN_CUT.wake;
export const SPLIT_LEN = 1.8;

interface PartClone { name: string; mesh: THREE.Mesh | null; clone: THREE.Mesh | null; final: THREE.Matrix4; from: THREE.Vector3 }
interface Lane { dock: TeenDock; veh: THREE.Group | null; start: THREE.Vector3; ring: THREE.Vector3; dockAt: THREE.Vector3; parts: PartClone[]; done: number; trail: { stop(): void } | null; spin: THREE.Object3D[]; yaw: number }

export interface TeenCut {
  /** s from the cutscene start to the head waking (the hero pose starts there) */
  readonly wakeAt: number;
  /** the combine starts: CHIMERA must already stand at `beast` (chimera.begin) */
  start(beast: Site): void;
  /** t: cutscene seconds; returns true once the head has woken up */
  update(t: number, dt: number): boolean;
  /** jump to the finished beast (all parts on, nothing flying) */
  finish(): void;
  /** the split: from CHIMERA (its parts fly off and become the vehicles) or from the giant (a flash, the five drop out),
   *  landing at `to` (world, per machine, yaw). CHIMERA must still be up (it is ended here, under the flash). */
  startSplit(fromTitan: boolean, at: THREE.Vector3, yaw: number, to: Record<MachineId, { pos: THREE.Vector3; yaw: number }>): void;
  /** returns true when the split is over (the game then shows the real machines where the clones landed) */
  updateSplit(t: number, dt: number): boolean;
  /** hide and stop everything (end of a cutscene, a skip, a reset) */
  clear(): void;
  /** tests: what is flying */
  readonly info: { beat: number; partsShown: number; partsFound: number; vehicles: number; split: boolean };
}

const smooth = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

export function createTeenCut(ctx: PlayCtx, chimera: ChimeraLike): TeenCut {
  const group = new THREE.Group(); group.name = 'teen-cut'; ctx.scene.add(group); group.visible = false;
  const vehicles: Partial<Record<MachineId, { holder: THREE.Group; spin: THREE.Object3D[] }>> = {};
  const calm = new RigMaterial(); calm.setGlow(1);
  const mats = new Map<ModelMaterial, ModelMaterial>();
  const lanes: Lane[] = [];
  const beast = { pos: new THREE.Vector3(), yaw: 0 };
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), m4 = new THREE.Matrix4(), m5 = new THREE.Matrix4();
  const q1 = new THREE.Quaternion(), s1 = new THREE.Vector3();
  const info = { beat: -1, partsShown: 0, partsFound: 0, vehicles: 0, split: false };
  let woke = false, splitOn = false, fromTitanS = false;
  const splitTo: Partial<Record<MachineId, { pos: THREE.Vector3; yaw: number }>> = {};

  /** a beast-frame point to the world */
  const bp = (x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 => {
    const c = Math.cos(beast.yaw), s = Math.sin(beast.yaw);
    return out.set(beast.pos.x + x * c + z * s, beast.pos.y + y, beast.pos.z - x * s + z * c);
  };
  const bdir = (x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 => {
    const c = Math.cos(beast.yaw), s = Math.sin(beast.yaw);
    return out.set(x * c + z * s, y, -x * s + z * c);
  };

  /** a copy of the machine's whole (vehicle) model, made once: the same geometry and material as the game draws */
  function vehicle(id: MachineId): { holder: THREE.Group; spin: THREE.Object3D[] } | null {
    const have = vehicles[id];
    if (have) return have;
    const u = ctx.machines.units[id];
    let whole: THREE.Object3D | null = null;
    u.root.traverse((o) => { if (!whole && o.name === `whole:${id}` && !(o as THREE.Mesh).isMesh) whole = o; });
    if (!whole) return null;
    const w = whole as THREE.Object3D;
    u.root.updateMatrixWorld(true);
    const holder = new THREE.Group(); holder.name = `teen-cut:${id}`;
    const c = w.clone(true);
    // its pose relative to the vehicle root (footprint offset in the chassis)
    m4.copy(u.root.matrixWorld).invert().multiply(w.matrixWorld);
    m4.decompose(c.position, c.quaternion, c.scale);
    c.visible = true;
    const spin: THREE.Object3D[] = [];
    c.traverse((o) => {
      const me = o as THREE.Mesh;
      if (o.name === 'whole:rotor-blur') { o.visible = false; return; }
      if (o.name.startsWith(`whole:${id}:`) && !me.isMesh) spin.push(o);
      if (me.isMesh) {
        me.visible = true; me.castShadow = true; addLod(me, 0.32, 1e6, 'machine'); // full geometry on screen (a cutscene is seen from 50-90 m), the light one in the shadow pass
        // its own material on a calm cel (the machine's own cel carries its live state: glow, power sweeps)
        const om = me.material as ModelMaterial;
        if (om instanceof ModelMaterial && om.map) {
          let nm = mats.get(om);
          if (!nm) { nm = new ModelMaterial(om.map, calm.cel, om.side); nm.sat.value = om.sat.value; mats.set(om, nm); }
          me.material = nm;
        }
      }
    });
    holder.add(c);
    group.add(holder);
    const r = { holder, spin };
    vehicles[id] = r;
    return r;
  }

  /** CHIMERA's part meshes by name (the real model's `chimera-model:<part>`; the kit fallback has none) */
  function partMeshes(): Map<string, THREE.Mesh> {
    const out = new Map<string, THREE.Mesh>();
    chimera.root.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh && o.name.startsWith('chimera-model:')) out.set(o.name.slice(14), me); });
    return out;
  }
  function makeClone(pc: PartClone): void {
    if (!pc.mesh) return;
    if (!pc.clone) { pc.clone = new THREE.Mesh(pc.mesh.geometry, pc.mesh.material); pc.clone.matrixAutoUpdate = false; pc.clone.castShadow = true; group.add(pc.clone); }
    pc.clone.geometry = pc.mesh.geometry; pc.clone.material = pc.mesh.material;
  }
  /** put a part clone k of the way from its `from` offset onto its seat (k 1 = seated) */
  function placeClone(pc: PartClone, k: number, wob = 0): void {
    if (!pc.clone) return;
    pc.final.decompose(v1, q1, s1);
    v1.addScaledVector(pc.from, 1 - k);
    if (wob) { q1.multiply(new THREE.Quaternion().setFromAxisAngle(v3.set(1, 0, 0.4).normalize(), wob)); }
    pc.clone.matrix.compose(v1, q1, s1);
    pc.clone.matrixWorldNeedsUpdate = true;
  }
  /** the ground under a point (vehicles), or a flight height */
  function groundAt(p: THREE.Vector3, air = 0): number { return ctx.level.groundY(p.x, p.z) + air; }
  /** a race start this far out along `side`, clear of the level's solids (shorter if something is in the way) */
  function startFor(dock: TeenDock, out: THREE.Vector3): void {
    const a = dock.side * Math.PI / 180, sx = Math.sin(a), sz = Math.cos(a);
    const sol = ctx.level.solids ?? [];
    let R = 72;
    for (; R > 40; R -= 6) {
      let ok = true;
      for (let r = 26; r <= R && ok; r += 4) {
        bp(sx * r, 0, sz * r, v1);
        for (const so of sol) if (so.active && so.kind !== 'berm' && Math.hypot(so.x - v1.x, so.z - v1.z) < so.r + 6 && (dock.air ?? 0) < so.h + 4) { ok = false; break; }
      }
      if (ok) break;
    }
    bp(sx * R, 0, sz * R, out);
  }
  function placeVehicle(L: Lane, p: THREE.Vector3, yaw: number, pitch = 0, roll = 0): void {
    if (!L.veh) return;
    L.veh.position.copy(p);
    L.veh.rotation.set(pitch, yaw, roll, 'YXZ');
    L.veh.visible = true;
  }
  /** the beat: flash in the machine's colour with rays and speed lines, the vehicle gone, its parts in place to snap */
  function dockFlash(L: Lane): void {
    const fx = ctx.fx, c = L.dock.color, at = L.dockAt;
    fx.post.flash(0.2, c);
    fx.post.chroma(0.18);
    fx.burst(at, { radius: 22, color: c, color2: 0xffffff, life: 0.45, rays: 14, intensity: 3 });
    fx.glint(at, { size: 18, color: 0xffffff, intensity: 5, life: 0.3 });
    fx.ring(at, { radius: 12, color: c, life: 0.45, width: 2.5, intensity: 3.2 });
    for (let i = 0; i < 6; i++) {
      // speed lines: a few long fast streaks out of the flash
      const a = i / 6 * Math.PI * 2 + 0.4;
      fx.sparks(at, v2.set(Math.cos(a), 0.25 + 0.2 * (i % 2), Math.sin(a)), { count: 4, speed: 70, spread: 0.08, size: 0.6, life: 0.35, color: 0xffffff, color2: c, gravity: 0 });
    }
    fx.light(v2.copy(at).setY(at.y + 2), { color: c, intensity: 260, range: 60, life: 0.4 });
    ctx.cue('whoosh', { dur: 0.35 });
    if (L.veh) L.veh.visible = false;
    L.trail?.stop(); L.trail = null;
    for (const pc of L.parts) { makeClone(pc); if (pc.clone) { pc.clone.visible = true; placeClone(pc, 0); } }
  }
  /** the clank: the parts are on (the real meshes show), sparks at each seat, a camera punch */
  function dockClank(L: Lane, i: number): void {
    const fx = ctx.fx, c = L.dock.color;
    for (const pc of L.parts) {
      if (pc.clone) pc.clone.visible = false;
      if (pc.mesh) { pc.mesh.visible = true; info.partsShown++; }
      pc.final.decompose(v1, q1, s1);
      fx.sparks(v1, v2.copy(pc.from).normalize().negate().multiplyScalar(-1), { count: 36, speed: 26, spread: 1.4, size: 0.28, life: 0.6, color: 0xffffff, color2: c });
      fx.glint(v1, { size: 9, color: c, intensity: 4, life: 0.22 });
    }
    if (L.dock.id === 'BEHEMOTH') {
      // the legs stomp down: dust and a ground ring under each foot
      for (const pc of L.parts) { pc.final.decompose(v1, q1, s1); v1.y = groundAt(v1); fx.ring(v1, { ground: true, radius: 9, color: 0xd8e2f0, life: 0.6, width: 2.4, intensity: 1.8 }); fx.dust(v1, { radius: 5, count: 8, life: 0.8, color: 0xd9cdb8, height: 0.6 }); }
    }
    fx.ring(L.dockAt, { radius: 15, color: 0xeaf4ff, life: 0.4, width: 2, intensity: 2.4 });
    ctx.cue('clank', { size: 1 }); ctx.cue('lock', { size: 1 }); ctx.cue('dockNote', { step: Math.min(4, i) });
    ctx.events.emit('cam.shake', { amount: 0.75, at: L.dockAt, distance: 0 });
  }

  function clear(): void {
    group.visible = false;
    for (const L of lanes) { L.trail?.stop(); L.trail = null; if (L.veh) L.veh.visible = false; for (const pc of L.parts) if (pc.clone) pc.clone.visible = false; }
    for (const id in vehicles) vehicles[id as MachineId]!.holder.visible = false;
    splitOn = false; info.split = false;
  }
  /** lanes for the current model: each row's parts (meshes found by name), their seats and where they come in from */
  function buildLanes(withVehicles: boolean): void {
    lanes.length = 0;
    const meshes = partMeshes();
    chimera.root.updateMatrixWorld(true);
    const used = new Set<string>();
    info.partsFound = 0; info.partsShown = 0; info.vehicles = 0;
    const firstOf = new Set<MachineId>();
    for (const dock of TEEN_DOCKS) {
      const parts: PartClone[] = [];
      for (const name of dock.parts) {
        const mesh = meshes.get(name) ?? null;
        if (!mesh) continue;
        used.add(name); info.partsFound++;
        parts.push({ name, mesh, clone: null, final: mesh.matrixWorld.clone(), from: bdir(dock.from[0], dock.from[1], dock.from[2], new THREE.Vector3()) });
      }
      const first = !firstOf.has(dock.id); firstOf.add(dock.id);
      const veh = withVehicles && first ? vehicle(dock.id) : null;
      if (veh) info.vehicles++;
      const L: Lane = { dock, veh: veh?.holder ?? null, spin: veh?.spin ?? [], start: new THREE.Vector3(), ring: new THREE.Vector3(), dockAt: new THREE.Vector3(), parts, done: 0, trail: null, yaw: 0 };
      // the dock point: the middle of where the parts appear (their seats + `from`), or over the body
      if (parts.length) { for (const pc of parts) { pc.final.decompose(v1, q1, s1); L.dockAt.add(v1).add(pc.from); } L.dockAt.multiplyScalar(1 / parts.length); }
      else bp(dock.from[0], 8 + dock.from[1], dock.from[2], L.dockAt);
      lanes.push(L);
    }
    // parts with no row (a new model's extra pieces) come on with the last row
    const rest = [...meshes.keys()].filter((n) => !used.has(n));
    if (rest.length && lanes.length) for (const name of rest) { const mesh = meshes.get(name)!; info.partsFound++; lanes[lanes.length - 1].parts.push({ name, mesh, clone: null, final: mesh.matrixWorld.clone(), from: bdir(0, 8, 0, new THREE.Vector3()) }); }
  }

  const api: TeenCut = {
    wakeAt: TEEN_CUT_WAKE,
    info,
    start(b) {
      clear();
      beast.pos.copy(b.pos); beast.pos.y = ctx.level.groundY(b.pos.x, b.pos.z); beast.yaw = b.yaw;
      woke = false; info.beat = -1;
      buildLanes(true);
      group.visible = true;
      // the beast is there but invisible until its parts snap on (the kit fallback: hidden whole until the head beat)
      const any = lanes.some((L) => L.parts.length > 0);
      for (const L of lanes) for (const pc of L.parts) if (pc.mesh) pc.mesh.visible = false;
      if (!any) chimera.root.visible = false;
      for (const L of lanes) {
        const air = L.dock.air ?? 0, a = L.dock.side * Math.PI / 180;
        startFor(L.dock, L.start); L.start.y = groundAt(L.start, air);
        bp(Math.sin(a) * 25, 0, Math.cos(a) * 25, L.ring); L.ring.y = groundAt(L.ring, air);
        L.yaw = Math.atan2(beast.pos.x - L.start.x, beast.pos.z - L.start.z);
        placeVehicle(L, L.start, L.yaw);
        if (L.veh) L.trail = ctx.fx.trail(L.veh, { color: L.dock.color, width: 1.6, length: 0.35, intensity: 2.2, hot: 0.4, offset: new THREE.Vector3(0, 2, 0) });
      }
    },
    update(t, dt) {
      const T = TEEN_CUT;
      for (let i = 0; i < lanes.length; i++) {
        const L = lanes[i], tb = T.first + T.gap * i, air = L.dock.air ?? 0;
        for (const s of L.spin) s.rotation.y += dt * 40;
        if (L.done === 0) {
          if (t < tb - T.leap) {
            // the race in: fast, easing out onto its mark 27 m from the beast
            const u = Math.min(1, t / Math.max(0.3, tb - T.leap)), k = 1 - (1 - u) * (1 - u);
            v1.lerpVectors(L.start, L.ring, k); v1.y = groundAt(v1, air) + (air ? Math.sin(t * 3) * 0.6 : 0);
            placeVehicle(L, v1, L.yaw, air ? 0.12 : 0, 0);
          } else if (t < tb) {
            // the leap: an arc onto the dock point, nose up then down
            const u = (t - (tb - T.leap)) / T.leap, k = smooth(u);
            v1.lerpVectors(L.ring, L.dockAt, k); v1.y += Math.sin(Math.PI * u) * 9;
            const yaw = Math.atan2(L.dockAt.x - L.ring.x, L.dockAt.z - L.ring.z);
            placeVehicle(L, v1, yaw, -0.5 * Math.cos(Math.PI * u), 0);
          } else { L.done = 1; info.beat = i; dockFlash(L); }
        }
        if (L.done === 1) {
          const u = Math.min(1, (t - tb) / T.snap), k = u * u;
          for (const pc of L.parts) placeClone(pc, k, (1 - k) * 0.25);
          if (u >= 1) { L.done = 2; dockClank(L, i); }
        }
      }
      if (!woke && t >= TEEN_CUT_WAKE - 0.001) {
        woke = true;
        chimera.root.visible = true;
        for (const L of lanes) for (const pc of L.parts) { if (pc.mesh) pc.mesh.visible = true; if (pc.clone) pc.clone.visible = false; }
        // the head wakes: an eye glint, a roar and a ring of light
        const fx = ctx.fx;
        chimera.headPos(v1);
        // two eye glints: the model's own eyes when it has them (teen model), else a little in front of the head point
        for (const sx of [-1, 1]) {
          if (!chimera.fxPoint?.(sx > 0 ? 'eyeL' : 'eyeR', v2)) v2.copy(v1).add(bdir(sx * 1.1, 0.5, 1.6, v3));
          fx.glint(v2, { size: 7, color: 0x9fe8ff, intensity: 5, life: 0.45 });
        }
        ctx.cue('pl.voice', { dur: 1.1, size: 1, pitch: 0.75 }); ctx.cue('giant.bell', { gain: 0.6 });
        ctx.events.emit('cam.shake', { amount: 0.9, at: v1, distance: 0 });
      }
      return woke;
    },
    finish() {
      for (const L of lanes) { L.done = 2; L.trail?.stop(); L.trail = null; if (L.veh) L.veh.visible = false; for (const pc of L.parts) { if (pc.clone) pc.clone.visible = false; if (pc.mesh) pc.mesh.visible = true; } }
      chimera.root.visible = true; woke = true;
      group.visible = false;
    },
    startSplit(fromTitan, at, yaw, to) {
      clear();
      fromTitanS = fromTitan; splitOn = true; info.split = true;
      beast.pos.copy(at); beast.pos.y = ctx.level.groundY(at.x, at.z); beast.yaw = yaw;
      for (const id in to) splitTo[id as MachineId] = to[id as MachineId];
      // seats from CHIMERA as it stands now (from the giant: the five drop out of its chest)
      buildLanes(true);
      group.visible = true;
      for (const L of lanes) for (const pc of L.parts) { makeClone(pc); if (pc.clone) { pc.clone.visible = !fromTitan; placeClone(pc, 1); } }
      chimera.end();
      for (const L of lanes) if (L.veh) L.veh.visible = false;
      const fx = ctx.fx;
      fx.post.flash(0.7, 0xffffff);
      bp(0, fromTitan ? 16 : 8, 0, v1);
      fx.burst(v1, { radius: 40, color: 0xffffff, color2: 0x9fe8ff, life: 0.6, rays: 18, intensity: 3 });
      fx.ring(v1, { radius: 26, color: 0xeaf4ff, life: 0.6, width: 3, intensity: 2.6 });
      ctx.cue('scatter', { gain: 1 }); ctx.cue('whoosh', { dur: 0.6 });
    },
    updateSplit(t, dt) {
      if (!splitOn) return true;
      const pop = fromTitanS ? 0.15 : 0.5; // the parts fly off their seats, then each becomes its vehicle
      for (let i = 0; i < lanes.length; i++) {
        const L = lanes[i], to = splitTo[L.dock.id], air = L.dock.air ?? 0;
        for (const s of L.spin) s.rotation.y += dt * 40;
        if (t < pop) { const k = 1 - smooth(t / pop) * 1.6; for (const pc of L.parts) placeClone(pc, k, (1 - k) * 0.3); continue; }
        if (L.done !== 3) {
          L.done = 3;
          for (const pc of L.parts) if (pc.clone) pc.clone.visible = false;
          if (fromTitanS) bp(0, 16, 0, L.dockAt);
          const c = L.dock.color;
          ctx.fx.glint(L.dockAt, { size: 14, color: c, intensity: 4.5, life: 0.3 });
          ctx.fx.ring(L.dockAt, { radius: 9, color: c, life: 0.4, width: 2, intensity: 3 });
          if (L.veh && to) L.trail = ctx.fx.trail(L.veh, { color: c, width: 1.4, length: 0.3, intensity: 2, hot: 0.4, offset: new THREE.Vector3(0, 2, 0) });
        }
        if (!to) continue;
        // arc out and land on its spot, facing out
        const u = Math.min(1, (t - pop) / Math.max(0.3, SPLIT_LEN - 0.25 - pop)), k = smooth(u);
        v1.lerpVectors(L.dockAt, v2.set(to.pos.x, groundAt(to.pos, air), to.pos.z), k);
        v1.y += Math.sin(Math.PI * u) * 10 * (1 - u * 0.3);
        placeVehicle(L, v1, to.yaw, -0.35 * Math.cos(Math.PI * u) * (1 - u), 0);
        if (u >= 1 && L.trail) {
          L.trail.stop(); L.trail = null;
          v3.set(to.pos.x, groundAt(to.pos), to.pos.z);
          ctx.fx.dust(v3, { radius: 6, count: 8, life: 0.8, color: 0xd9cdb8, height: 0.6 });
          ctx.fx.ring(v3, { ground: true, radius: 8, color: 0xd8e2f0, life: 0.5, width: 2, intensity: 1.6 });
          ctx.cue('clank', { size: 0.5, gain: 0.6 });
        }
      }
      if (t >= SPLIT_LEN) { clear(); return true; }
      return false;
    },
    clear,
  };
  void m5;
  return api;
}
