/**
 * The Ridgeback (ember owner): art/concept/mythic/embers-spec.json (id ridgeback) and the doc's cycle
 *   BURROW -> TELL -> BREACH -> SURFACE (feeds, ridge slams) -> DIVE, with heat, core, pin, stagger and death.
 * Body: ./model.ts (code-built slag shingles, saw ridge, wedge head, spade legs, fused steel; or ridgeback.glb split
 * into the same rig) with code-built emissive slits, crack glow and the core on top.
 * Ground: a travelling mound and a glowing crack line while burrowed, a bulge with radial cracks in the tell, rubble at
 * the breach and the dive, slag chunks that fall and settle as dead rock and scrap at death. All one InstancedMesh each.
 *
 * Rulings of 28 Nov:
 *  - R1 c: in build mode the breach (the pressure move) lands at 50 % of ctx.planInfo.duration, then it ridge-slams the
 *    site: a shock wave only (ember.slam berm:true, damage BUILD_HIT; the game caps CHIMERA's starting integrity).
 *  - R2: while the game is in 'call' or the ember is in build mode, the body never comes up inside the site circle
 *    (ctx.planInfo.site.radius) + 6 m: breach points are pushed out to that ring; if it is up inside, it dives fast.
 *    Pinned by CHIMERA: the body is pushed so the jaw (chimera.headPos) only bites its surface, never inside it.
 *  - R3 c: it keeps its cycle in the build; stagger() cancels the current tell (12+ hits in a tell also trigger it in
 *    build mode). Emits ember.stagger.
 * The ember never applies damage: it emits ember.breach / ember.slam with radius and damage; the game applies them.
 * Deterministic (ctx.rng fork, noise1 of sim time); no allocations in update().
 */
import * as THREE from 'three';
import { LEVEL, UNIT_ORDER, type EmberLike, type EmberMode, type EmberState, type EmberTune, type HordeLike, type MachineId, type PlayCtx } from '../types';
import { PartBuilder } from '../../gfx/build';
import { rampTexture } from '../../gfx/materials';
import { noise1 } from '../../core/rng';
import { bakeWreck, GLOW, glbEmissiveMap, grayEmissiveMap, makeRig, PIV, wreckMaterial } from './model';
import { createSwarm } from './scuttlers';
import { TEEN } from '../cast';
import { extraMaterial, kindExtras, KINDS, isKind, type KindSpec, type MonsterKind } from './kinds';
import { kindModel } from './kindModels';
import { addLod } from '../machines/lod';
export { KINDS, type MonsterKind } from './kinds';

export const RIDGEBACK = {
  // R19 (cast=mil): Ridgebacks get a small speed rise (x1.15) so the quicker machines do not leave them harmless
  burrowSpeed: TEEN ? 12 : 13.8, tell: 1.6, breachRadius: 17, breachDamage: 40, coreOpen: 4,
  surfaceMin: 8, surfaceMax: 14, slamRange: 32, slamWindup: 1.4, slamDamage: 30, slamRadius: 15, slamGap: 3,
  /** horde owner 29 Nov (A2): the tail sweep (machines sitting still near its flanks or tail) and the slag throw (a
   *  slab of slag and wreckage flung at a machine standing off at range) */
  sweepRange: 30, sweepWind: 0.9, sweepRadius: 15, sweepDamage: 24, sweepGap: 6, sweepStill: 5,
  throwMin: 34, throwMax: 120, throwGap: 6, throwDamage: 16, throwWind: 0.8,
  dive: 2, fastDive: 0.7, cool: 2, burrowCold: 8, burrowHot: 4, under: -18,
  walk: 2, turn: 0.4,
  /** body half length + margin: the body centre keeps this far beyond the site ring (R2) */
  bodyReach: 18,
  /** R2: metres outside the site circle the body keeps */
  siteGap: 6,
  /** R3 c: damage of a build-site slam (the game takes at most 25 off CHIMERA's starting integrity) */
  buildHit: 25,
  staggerHits: 12, stagger: 0.9,
  core: [0, 8.2, 8] as [number, number, number],
} as const;

const N_CRACK = 72, N_SPOKE = 14, N_DEBRIS = 200;
/** fight integrator 29 Nov (R8): core health; the game applies damage and tunes it (game/rules.ts FIGHT.coreMax) */
export const CORE_MAX = 5600;
const DEAD_DRAIN = 1.6, DEAD_CRUMBLE = 1.9;

/** horde (R15): at most this many Ridgebacks up at once (the rest queue in the game), and wrecks kept */
export const MAX_EMBERS = 3, MAX_WRECKS = 3;
/** wave 1 is the lesson: its attacks hit at this share */
const WAVE1_DAMAGE = 0.6;
interface Shared {
  groundMat: THREE.MeshToonMaterial; domeGeo: THREE.BufferGeometry; crackGeo: THREE.BufferGeometry; crackMat: THREE.MeshBasicMaterial;
  debrisGeo: THREE.BufferGeometry; debrisMat: THREE.MeshToonMaterial;
  /** a dead Ridgeback becomes a wreck (geometry baked in the root frame, placed at the root's pose) */
  addWreck(geo: THREE.BufferGeometry, root: THREE.Object3D, map?: THREE.Texture | null): void;
  /** other live Embers (separation) */
  list: EmberLike[];
}
const DEFAULT_TUNE: EmberTune = { speed: 1, tells: 1, damage: 1, heat: 0, hunt: false };

/** the horde (R15): MAX_EMBERS Ridgeback slots sharing one body, the wrecks, the Scuttler swarm, the player's focus */
export function createEmbers(ctx: PlayCtx): HordeLike {
  const groundMat = new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: rampTexture() });
  const domeGeo = ((): THREE.BufferGeometry => {
    const b = new PartBuilder(0x2a2622);
    const cols = [0x2b2723, 0x332e29, 0x24201d, 0x3a342e];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + (i % 3) * 0.1, r = 2.6 + (i % 4) * 0.9;
      b.box([3.2 - (i % 3) * 0.5, 0.7, 2.4], { at: [Math.sin(a) * r, 0.9 - r * 0.12, Math.cos(a) * r], rot: [-(18 + (i % 5) * 5), (a * 180) / Math.PI, (i % 2 ? 9 : -7)], c: cols[i % 4], bevel: 0.15, taper: [0.8, 0.85] });
    }
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.4; b.box([2.2, 0.8, 1.8], { at: [Math.sin(a) * 1.1, 1.6, Math.cos(a) * 1.1], rot: [-30, (a * 180) / Math.PI, 0], c: cols[(i + 1) % 4], bevel: 0.15 }); }
    return b.geometry();
  })();
  const crackGeo = new THREE.PlaneGeometry(0.42, 2.0).rotateX(-Math.PI / 2);
  const crackMat = new THREE.MeshBasicMaterial({ color: GLOW.crack.clone(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false });
  const debrisGeo = new THREE.IcosahedronGeometry(0.5, TEEN ? 0 : 1); // integrator round 3 (TEEN budget): 20-triangle chunks
  {
    const p = debrisGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const k = 0.75 + 0.5 * (((i * 7919) % 13) / 13); p.setXYZ(i, p.getX(i) * k * 1.25, p.getY(i) * k * 0.7, p.getZ(i) * k); }
    debrisGeo.computeVertexNormals();
  }
  const debrisMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: rampTexture() });
  // ---- wrecks: one merged mesh each, dark and cold; solid cover; the oldest sinks away past MAX_WRECKS
  const wrecks: HordeLike['wrecks'] = [];
  const wreckMeshes: (THREE.Mesh | null)[] = [];
  for (let i = 0; i < MAX_WRECKS + 1; i++) { wrecks.push({ x: 0, z: 0, yaw: 0, on: false, sink: 0 }); wreckMeshes.push(null); }
  let wreckSeq = 0;
  const wreckBorn = new Float64Array(MAX_WRECKS + 1);
  const list: EmberLike[] = [];
  const shared: Shared = {
    groundMat, domeGeo, crackGeo, crackMat, debrisGeo, debrisMat, list,
    addWreck(geo, root, map) {
      // a free slot, else the oldest standing one starts to sink (the free +1 slot carries it while it sinks)
      let slot = -1;
      for (let i = 0; i < wrecks.length; i++) if (!wrecks[i].on && !wreckMeshes[i]) { slot = i; break; }
      let standing = 0, oldest = -1;
      for (let i = 0; i < wrecks.length; i++) if (wrecks[i].on && wrecks[i].sink <= 0) { standing++; if (oldest < 0 || wreckBorn[i] < wreckBorn[oldest]) oldest = i; }
      if (standing >= MAX_WRECKS && oldest >= 0) wrecks[oldest].sink = 0.0001;
      if (slot < 0) { // every slot busy: drop the deepest sinking one now
        let deep = 0;
        for (let i = 0; i < wrecks.length; i++) if (wrecks[i].sink > wrecks[deep].sink) deep = i;
        dropWreck(deep); slot = deep;
      }
      const m = new THREE.Mesh(geo, wreckMaterial(map)); // round 7: a kind model's wreck keeps its own texture
      m.name = `ember:wreck${slot}`; m.receiveShadow = true; m.castShadow = false; // budget: wrecks cast no shadow
      m.position.copy(root.position); m.quaternion.copy(root.quaternion); m.scale.copy(root.scale); // round 6: a kind's size
      ctx.scene.add(m);
      wreckMeshes[slot] = m;
      const w = wrecks[slot];
      w.x = root.position.x; w.z = root.position.z; w.yaw = root.rotation.y; w.on = true; w.sink = 0;
      wreckBorn[slot] = ++wreckSeq;
    },
  };
  function dropWreck(i: number): void {
    const m = wreckMeshes[i];
    if (m) { ctx.scene.remove(m); m.geometry.dispose(); }
    wreckMeshes[i] = null; wrecks[i].on = false; wrecks[i].sink = 0;
  }
  for (let i = 0; i < MAX_EMBERS; i++) list.push(createRidgeback(ctx, i, shared));
  const swarm = createSwarm(ctx);
  let focusI = 0;
  const live = (e: EmberLike): boolean => !!e.spawned && e.state !== 'dead';
  const horde: HordeLike = {
    list, wrecks, swarm,
    get focus() { return list[focusI]; },
    alive() { let n = 0; for (const e of list) if (live(e)) n++; return n; },
    cycle(step, from) {
      // step through the live ones in order of distance from the player
      const n = list.length;
      for (let k = 1; k < n; k++) {
        const j = (focusI + step * k + n * 4) % n;
        if (live(list[j])) { focusI = j; return true; }
      }
      void from;
      return false;
    },
    refocus(from) {
      if (live(list[focusI])) return;
      let best = -1, bd = Infinity;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!live(e)) continue;
        const d = Math.hypot(e.pos.x - from.x, e.pos.z - from.z);
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0) focusI = best;
    },
    update(dt, t) {
      for (const e of list) e.update(dt, t);
      separate(dt);
      // wrecks sink away (the oldest past MAX_WRECKS)
      for (let i = 0; i < wrecks.length; i++) {
        const w = wrecks[i], m = wreckMeshes[i];
        if (!w.on || !m || w.sink <= 0) continue;
        w.sink += dt;
        m.position.y -= dt * 2.4;
        if (w.sink > 1.2) w.on = false; // no longer cover once it is half sunk
        if (w.sink > 9) dropWreck(i);
      }
      swarm.update(dt);
    },
    reset() {
      for (const e of list) e.reset();
      for (let i = 0; i < wrecks.length; i++) dropWreck(i);
      swarm.reset();
      focusI = 0;
    },
  };
  /** surfaced Ridgebacks never stand inside each other: a soft push apart (bodies about 35 m long) */
  function separate(dt: number): void {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!live(a)) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!live(b) || !(a.exposed && b.exposed)) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz) || 0.01, min = 11 * ((a.size ?? 1) + (b.size ?? 1)); // round 6: 22 m for two Ridgebacks
        if (d >= min) continue;
        const f = Math.min(1, dt * 3) * (min - d) * 0.5, ux = dx / d, uz = dz / d;
        if (!ctx.level.isHard(a.pos.x - ux * f, a.pos.z - uz * f)) { a.pos.x -= ux * f; a.pos.z -= uz * f; }
        if (!ctx.level.isHard(b.pos.x + ux * f, b.pos.z + uz * f)) { b.pos.x += ux * f; b.pos.z += uz * f; }
      }
    }
  }
  return horde;
}

/** round 6 (TEEN): the Spitter's glowing blobs: one small instanced mesh per slot (lit by instance colour) */
const N_BLOB = 6;
let blobGeo: THREE.BufferGeometry | null = null, blobMat: THREE.MeshBasicMaterial | null = null;
const ONE3: [number, number, number] = [1, 1, 1];

/** one Ridgeback (dev pages): the horde's first slot */
export function createEmber(ctx: PlayCtx): EmberLike {
  const h = createEmbers(ctx);
  ctx.horde = h; ctx.embers = h.list; ctx.swarm = h.swarm;
  return h.list[0];
}

function createRidgeback(ctx: PlayCtx, slot: number, shared: Shared): EmberLike {
  const rng = ctx.rng.fork(slot === 0 ? 'ember' : `ember${slot}`);
  const root = new THREE.Group();
  root.name = `ember:ridgeback${slot}`;
  ctx.scene.add(root);
  const rig = makeRig();
  root.add(rig.pose);
  rig.pose.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material !== rig.shaftMat) { m.castShadow = true; } });
  const coreLocal = rig.coreLocal;
  const tune: EmberTune = { ...DEFAULT_TUNE };
  let spawned = slot === 0;

  // ---- ground pieces ------------------------------------------------------------------------------------------
  const { groundMat, domeGeo, crackGeo, crackMat, debrisGeo, debrisMat } = shared;
  const mound = new THREE.Mesh(domeGeo, groundMat); mound.name = 'ember:mound'; mound.visible = false; mound.receiveShadow = true;
  ctx.scene.add(mound);
  const bulge = new THREE.Mesh(domeGeo, groundMat); bulge.name = 'ember:bulge'; bulge.visible = false; bulge.castShadow = true;
  ctx.scene.add(bulge);

  // crack line (the burrow trail) + radial spokes (the tell): one additive instanced mesh, faded by instance colour
  const cracks = new THREE.InstancedMesh(crackGeo, crackMat, N_CRACK + N_SPOKE);
  cracks.name = 'ember:cracks'; cracks.frustumCulled = false; cracks.renderOrder = 3;
  cracks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  cracks.setColorAt(0, new THREE.Color(0, 0, 0));
  ctx.scene.add(cracks);
  const crackX = new Float32Array(N_CRACK), crackZ = new Float32Array(N_CRACK), crackY = new Float32Array(N_CRACK);
  const crackYaw = new Float32Array(N_CRACK), crackAge = new Float32Array(N_CRACK).fill(99), crackLen = new Float32Array(N_CRACK);
  let crackNext = 0, crackDist = 0, crackSeq = 0;

  // debris: breach / dive rubble (sinks away) and death slag chunks (stay as dead rock and scrap)
  const debris = new THREE.InstancedMesh(debrisGeo, debrisMat, N_DEBRIS);
  debris.name = 'ember:debris'; debris.frustumCulled = false; debris.castShadow = true; debris.receiveShadow = true;
  debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debris.setColorAt(0, new THREE.Color(0, 0, 0));
  ctx.scene.add(debris);
  const dP = new Float32Array(N_DEBRIS * 3), dV = new Float32Array(N_DEBRIS * 3), dAx = new Float32Array(N_DEBRIS * 3);
  const dAng = new Float32Array(N_DEBRIS), dSpin = new Float32Array(N_DEBRIS), dS = new Float32Array(N_DEBRIS * 3);
  const dLife = new Float32Array(N_DEBRIS), dKind = new Uint8Array(N_DEBRIS); // kind 0 free, 1 rubble, 2 dead rock (moving), 3 dead rock (settled)
  let debrisNext = 0;

  // ---- scratch (no allocations in update) ---------------------------------------------------------------------
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3(), corePosV = new THREE.Vector3();
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), ax = new THREE.Vector3();
  const col = new THREE.Color(), zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
  const siteC = new THREE.Vector3();
  for (let i = 0; i < N_CRACK + N_SPOKE; i++) { cracks.setMatrixAt(i, zeroM); cracks.setColorAt(i, col.setRGB(0, 0, 0)); }
  for (let i = 0; i < N_DEBRIS; i++) { debris.setMatrixAt(i, zeroM); debris.setColorAt(i, col.setRGB(0.1, 0.1, 0.1)); }

  // ---- state --------------------------------------------------------------------------------------------------
  let state: EmberState = 'burrow', st = 0, mode: EmberMode = 'hunt';
  let core = 0, coreAnim = 0, pinT = 0, surfaceDur = 10, surfClock = 0, slamCd = 0, burrowDur = 8, tremorT = 0, heatBand = 0, modeClock = 0;
  let diveDur: number = RIDGEBACK.dive, firstChimera = true, buildStep = 0, cancelled = false, tellHits = 0, staggerT = 0, slamSide = 1, slamAfter = 99;
  let walkPhase = 0, walkAmt = 0, feedAmt = 0, deadT = 0, crumbled = false, clock = 0, heatVis = 0, lastSlamDmg = 0;
  /** horde (R15): this Ember's tell and wind-up lengths (the wave's tuning), tail sweep and slag throw */
  let tellS: number = RIDGEBACK.tell, windS: number = RIDGEBACK.slamWindup;
  let sweepT = 0, sweepCd = 3, sweepSide = 1, sweepAnim = 0, throwT = 0, throwCd = 4;
  const sweepAt = new THREE.Vector3(), throwTo = new THREE.Vector3(), throwFrom = new THREE.Vector3();
  /** fight integrator 29 Nov (R8, R12, R14): cable hold, topple, flinch spring, trench trip */
  let holdT = 0, toppleT = 0, toppleSide = 1, toppleAnim = 0, flinchRoll = 0, flinchYaw = 0, tripNext = false, tripped = false;
  // standing forms owner (R13): melee marks. torn: spine plate sections torn off (hidden; a raw patch the game makes
  // take extra damage); liftT / liftI: a section levered up for a moment; headKnock: the head knocked aside (rad)
  const torn = [false, false, false];
  let tornN = 0, liftT = 0, liftI = 0, headKnock = 0;
  /** chimera owner 29 Nov (R9): thrown by CHIMERA's slam (an arc, then it lands toppled) */
  let tossT = 0, tossDur = 0, tossDx = 0, tossDz = 0, tossSide = 1, tossDown = 0;
  const pos = new THREE.Vector3(), target = new THREE.Vector3(), slamAt = new THREE.Vector3(), site = new THREE.Vector3();
  const hurt: Record<string, number> = {};

  // ---- round 6 (TEEN): this slot's monster KIND (kinds.ts). 'ridgeback' keeps every number exactly as before -------
  let kind: MonsterKind = 'ridgeback', K: KindSpec = KINDS.ridgeback, S = 1;
  /** the glow colours in use (the kind's; GLOW for the Ridgeback) and the GLB emissive tint */
  const G = { crack: GLOW.crack, slit: GLOW.slit, core: GLOW.core };
  const emitC = new THREE.Color(1, 1, 1), shaftBase = rig.shaftMat.color.clone(), lightBase = rig.light.color.getHex();
  const baseEmap = glbEmissiveMap();
  /** walkers: the attack winding up ('' none), its time left and length, cooldowns, the Dasher's run phase
   *  (0 run in, 1 run out, 2 rest), the boss phase (0..2) and the blob targets */
  let atk: '' | 'swipe' | 'pound' | 'spit' = '', atkT = 0, atkDur = 0, poundCd = 3, spitCd = 2, swipeCd = 1, dashPh = 0, dashT = 0, poundAfter = 9, bossPhase = 0, spitN = 0;
  const atkAt = new THREE.Vector3(), runTo = new THREE.Vector3(), spitTo = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const extras: Partial<Record<MonsterKind, THREE.Mesh[]>> = {};
  function kindMeshes(k: MonsterKind): THREE.Mesh[] {
    const had = extras[k];
    if (had) return had;
    const list: THREE.Mesh[] = [], ex = kindExtras(k);
    const add = (geo: THREE.BufferGeometry | undefined, parent: THREE.Object3D, glow: boolean): void => {
      if (!geo) return;
      const m = new THREE.Mesh(geo, glow ? rig.crackMat : extraMaterial());
      m.name = `kind:${k}`; m.castShadow = !glow; m.receiveShadow = !glow; m.visible = false;
      parent.add(m); list.push(m);
    };
    add(ex.head, rig.head, false); add(ex.headGlow, rig.head, true); add(ex.body, rig.body, false); add(ex.bodyGlow, rig.body, true); add(ex.tail, rig.tail, false);
    extras[k] = list;
    return list;
  }
  // ---- round 7 (TEEN): a kind's own model (kindModels.ts), split into the same rig parts. The slot's hide material
  // takes the model's texture and emissive map while that kind is on; the Ridgeback's meshes and slits hide.
  const parts = [rig.body, rig.head, rig.tail, ...rig.legs, ...rig.ridge];
  const baseMeshes: THREE.Mesh[] = [];
  rig.pose.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.name.startsWith('glb-kind-') && (m.material === rig.hideMat || m.name === 'slits')) baseMeshes.push(m); });
  // a rig cloned from the first slot's may carry that slot's kind meshes: keep them hidden for good
  rig.pose.traverse((o) => { if (o.name.startsWith('glb-kind-')) o.visible = false; });
  const basePiv = parts.map((p) => p.position.clone());
  const baseCore = rig.core.position.clone(), baseMap = rig.hideMat.map;
  /** the pivots in use (the Ridgeback's PIV, or the kind model's): legs and ridge y are animated from them */
  const curLeg: number[][] = PIV.legs.map((p) => [p[0], p[1], p[2]]), curRidge: number[][] = PIV.ridge.map((p) => [p[0], p[1], p[2]]);
  let modelOn = false, liftK = 0;
  const models: Partial<Record<MonsterKind, THREE.Mesh[]>> = {};
  function modelMeshes(k: MonsterKind): THREE.Mesh[] {
    const had = models[k];
    if (had) return had;
    const D = kindModel(k)!, list: THREE.Mesh[] = [];
    D.geos.forEach((g, i) => {
      if (!g) return;
      const m = new THREE.Mesh(g, rig.hideMat);
      m.name = `glb-kind-${k}-${parts[i].name}`; m.castShadow = true; m.receiveShadow = true; m.visible = false;
      parts[i].add(m); list.push(m);
      addLod(m, 0.7, 70, 'ember');
    });
    models[k] = list;
    return list;
  }
  /** dress this slot as kind k: size, proportions, hide tint, glow colours, extras (or the kind's own model) */
  function applyKind(k: MonsterKind): void {
    for (const key in extras) for (const m of extras[key as MonsterKind]!) m.visible = false;
    for (const key in models) for (const m of models[key as MonsterKind]!) m.visible = false;
    kind = k; K = KINDS[k]; S = K.size;
    root.scale.setScalar(S);
    const D = k !== 'ridgeback' && rig.usesGlb ? kindModel(k) : null;
    modelOn = !!D; liftK = D ? 0 : K.lift;
    for (const m of baseMeshes) m.visible = !D;
    parts.forEach((p, i) => { if (D) p.position.fromArray(D.pivots[i]); else p.position.copy(basePiv[i]); });
    for (let i = 0; i < 4; i++) { const v = D ? D.pivots[3 + i] : PIV.legs[i]; curLeg[i][0] = v[0]; curLeg[i][1] = v[1]; curLeg[i][2] = v[2]; }
    for (let i = 0; i < 3; i++) { const v = D ? D.pivots[7 + i] : PIV.ridge[i]; curRidge[i][0] = v[0]; curRidge[i][1] = v[1]; curRidge[i][2] = v[2]; }
    if (D) {
      rig.core.position.copy(D.coreAt).sub(rig.body.position); rig.core.rotation.copy(D.coreRot); rig.core.scale.setScalar(D.coreScale);
    } else { rig.core.position.copy(baseCore); rig.core.rotation.set(0, 0, 0); rig.core.scale.setScalar(1); }
    const P = D ? {} : K.parts;
    rig.body.scale.fromArray(P.body ?? ONE3); rig.head.scale.fromArray(P.head ?? ONE3); rig.tail.scale.fromArray(P.tail ?? ONE3);
    for (const L of rig.legs) L.scale.fromArray(P.legs ?? ONE3);
    for (const r of rig.ridge) r.scale.fromArray(P.ridge ?? ONE3);
    G.crack = K.crack; G.slit = K.slit; G.core = K.core;
    if (k === 'ridgeback') { rig.light.color.setHex(lightBase); rig.shaftMat.color.copy(shaftBase); emitC.setRGB(1, 1, 1); }
    else {
      rig.light.color.setHex(K.light); rig.shaftMat.color.copy(K.crack);
      emitC.copy(K.crack).multiplyScalar(1 / Math.max(K.crack.r, K.crack.g, K.crack.b));
    }
    if (D) {
      // the model's emissive map is already in the kind's colour: drive it white
      emitC.setRGB(1, 1, 1);
      rig.hideMat.color.setHex(D.hide);
      const had = !!rig.hideMat.emissiveMap;
      rig.hideMat.map = D.map; rig.hideMat.emissiveMap = D.emap;
      if (had !== !!D.emap) rig.hideMat.needsUpdate = true;
      for (const m of modelMeshes(k)) m.visible = true;
    } else if (rig.usesGlb) {
      rig.hideMat.color.setHex(K.hide);
      const want = k === 'ridgeback' ? baseEmap : grayEmissiveMap() ?? baseEmap;
      const had = !!rig.hideMat.emissiveMap;
      rig.hideMat.map = baseMap;
      if (rig.hideMat.emissiveMap !== want) { rig.hideMat.emissiveMap = want; if (had !== !!want) rig.hideMat.needsUpdate = true; }
    }
    if (k !== 'ridgeback' && !D) for (const m of kindMeshes(k)) m.visible = true;
    atk = ''; atkT = 0; poundCd = 3; spitCd = 2.5; swipeCd = 1; dashPh = 0; dashT = 0; poundAfter = 9; bossPhase = 0;
  }
  // the blobs in flight (start, end, age, flight time, arc height)
  const blobs = TEEN ? new THREE.InstancedMesh(blobGeo ??= new THREE.IcosahedronGeometry(1.7, 1), blobMat ??= new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), N_BLOB) : null;
  const bA = new Float32Array(N_BLOB * 3), bB = new Float32Array(N_BLOB * 3), bAge = new Float32Array(N_BLOB), bDur = new Float32Array(N_BLOB), bH = new Float32Array(N_BLOB), bDmg = new Float32Array(N_BLOB), bR = new Float32Array(N_BLOB);
  const bOn = new Uint8Array(N_BLOB);
  if (blobs) {
    blobs.name = 'ember:blobs'; blobs.frustumCulled = false; blobs.visible = false; blobs.castShadow = false;
    blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < N_BLOB; i++) { blobs.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); blobs.setColorAt(i, new THREE.Color(1, 1, 1)); }
    ctx.scene.add(blobs);
  }

  const setState = (s: EmberState): void => {
    const prev = state;
    state = s; st = 0;
    if (s === 'tell' || s === 'slam') { tellHits = 0; cancelled = false; }
    if (s === 'burrow' && core > 0) shutCore(); // fixer 29 Nov: no 'CORE OPEN' while it is underground
    ctx.events.emit('ember.state', { state: s, prev, at: pos });
  };
  const openCore = (sec: number): void => {
    const was = core > 0;
    core = Math.max(core, sec);
    if (!was) ctx.events.emit('ember.core', { open: true, at: api.corePos(corePosV), seconds: core });
  };
  const shutCore = (): void => {
    if (core <= 0) return;
    core = 0;
    ctx.events.emit('ember.core', { open: false, at: api.corePos(corePosV), seconds: 0 });
  };
  /** push a point on hard ground out to the trench line (outside the ring) */
  const outOfHard = (p: THREE.Vector3): THREE.Vector3 => {
    if (!ctx.level.isHard(p.x, p.z)) return p;
    const r = LEVEL.trenchLine + 4;
    if (Math.abs(p.x) >= Math.abs(p.z)) p.x = (p.x >= 0 ? 1 : -1) * r; else p.z = (p.z >= 0 ? 1 : -1) * r;
    return p;
  };
  /** R2: radius from the site centre the body centre keeps while the call drive and the build run */
  const guardR = (): number => ctx.planInfo.site.radius + RIDGEBACK.siteGap + RIDGEBACK.bodyReach;
  /** fixer 29 Nov: in the build the ember comes up BROADSIDE to the site, so only its half width (6 m + 2) faces the
   *  site: the breach ring is site radius + gap + 8 m (about 61 m, well inside the 70.8 m damage range) */
  const buildR = (): number => ctx.planInfo.site.radius + RIDGEBACK.siteGap + 8;
  const guardOn = (): boolean => mode === 'build' || ctx.game?.phase === 'call';
  const siteCentre = (out: THREE.Vector3): THREE.Vector3 => {
    if (mode === 'build') return out.copy(site);
    const g = ctx.game;
    return g ? out.copy(g.site.pos) : out.set(0, 0, 0);
  };
  /** push p out to the guard ring (along the line from the site centre); returns true when moved */
  const outOfSite = (p: THREE.Vector3): boolean => {
    siteCentre(siteC);
    const dx = p.x - siteC.x, dz = p.z - siteC.z, d = Math.hypot(dx, dz), R = guardR();
    if (d >= R) return false;
    const ux = d > 0.01 ? dx / d : 0, uz = d > 0.01 ? dz / d : 1;
    p.x = siteC.x + ux * R; p.z = siteC.z + uz * R;
    return true;
  };

  /** horde (R15): a breach point never lands inside a wreck or on another Ember (offset sideways out of them) */
  const spreadTarget = (p: THREE.Vector3): void => {
    const H = ctx.horde;
    if (H) for (const w of H.wrecks) {
      if (!w.on) continue;
      const fx = Math.sin(w.yaw), fz = Math.cos(w.yaw), dx = p.x - w.x, dz = p.z - w.z;
      const along = Math.max(-16, Math.min(16, dx * fx + dz * fz)), cx = w.x + fx * along, cz = w.z + fz * along;
      const ox = p.x - cx, oz = p.z - cz, d = Math.hypot(ox, oz);
      if (d < 16) { const ux = d > 0.1 ? ox / d : fz, uz = d > 0.1 ? oz / d : -fx; p.x = cx + ux * 16; p.z = cz + uz * 16; }
    }
    for (const o of shared.list) {
      if (o === api || !o.spawned || o.state === 'dead') continue;
      const q = o.exposed ? o.pos : o.state === 'tell' ? o.target : null;
      if (!q) continue;
      const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz), R = 13 * (S + (o.size ?? 1)); // round 6: 26 m for two Ridgebacks
      if (d < R) { const ux = d > 0.1 ? dx / d : (slot % 2 ? 1 : -1), uz = d > 0.1 ? dz / d : 0; p.x = q.x + ux * R; p.z = q.z + uz * R; }
    }
  };
  /** chimera owner (R9): the burrow ambush comes up UNDER CHIMERA; with two or three alive they flank it (each slot its
   *  own side, 13 m out), so one is always where the player is not looking */
  function flankOf(out: THREE.Vector3): void {
    const ch = ctx.chimera;
    out.copy(ch.pos);
    let n = 0;
    for (const o of shared.list) if (o.spawned && o.state !== 'dead') n++;
    if (n > 1) { const a = ch.yaw + Math.PI * 0.5 + slot * 2.2; out.x += Math.sin(a) * 13; out.z += Math.cos(a) * 13; }
  }
  /** A2: the machine the burrow is going for: the breach point follows it until the tell (no free escape) */
  let victim: MachineId | null = null;
  const chooseTarget = (): void => {
    // round 6: a walker (back under after a dive) comes up again where it is
    if (K.walker) { victim = null; target.set(pos.x, 0, pos.z); burrowDur = 1.2; return; }
    const heatK = api.heat / 100;
    burrowDur = RIDGEBACK.burrowCold + (RIDGEBACK.burrowHot - RIDGEBACK.burrowCold) * heatK;
    if (mode === 'chimera') {
      flankOf(target);
      if (firstChimera) { burrowDur = rng.range(8, 12) - tellS; firstChimera = false; }
    } else {
      let best: MachineId | null = null, bestV = 25;
      for (const id of UNIT_ORDER) {
        const u = ctx.machines.units[id];
        const v = hurt[id] ?? 0;
        if (!u.disabled && u.inVehicle && v > bestV && !ctx.level.isHard(u.root.position.x, u.root.position.z)) { best = id; bestV = v; }
      }
      // horde (R15): from wave 2 it hunts the nearest machine on soft ground when nobody has hurt it yet
      if (!best && tune.hunt) {
        let bd = Infinity;
        for (const id of UNIT_ORDER) {
          const u = ctx.machines.units[id], q = u.root.position;
          if (u.disabled || !u.inVehicle || ctx.level.isHard(q.x, q.z)) continue;
          const d = Math.hypot(q.x - pos.x, q.z - pos.z);
          if (d < bd) { bd = d; best = id; }
        }
      }
      victim = best;
      if (best) target.copy(ctx.machines.units[best].root.position);
      else target.set(LEVEL.railYard[0] - 14 + slot * 9, 0, LEVEL.railYard[2] - slot * 12);
    }
    target.y = 0;
    spreadTarget(target);
    ctx.level.clampToArena(outOfHard(target));
    if (guardOn()) outOfSite(target);
  };

  const api: EmberLike = {
    root,
    slot, targetId: slot === 0 ? 'ridgeback' : `ridgeback${slot}`,
    get spawned() { return spawned; },
    despawn() {
      api.reset();
      spawned = false; state = 'dead'; crumbled = true; rig.pose.visible = false; rig.light.intensity = 0; root.visible = false;
    },
    spawn(at, coreMax, t, k) {
      api.reset();
      // round 6: the monster kind (TEEN only; cast=mil always brings a Ridgeback)
      if (TEEN && k && isKind(k) && k !== 'ridgeback') applyKind(k);
      spawned = true; state = 'burrow'; st = 0; crumbled = false; deadT = 0; rig.pose.visible = true;
      tune.speed = t.speed; tune.tells = t.tells; tune.damage = t.damage; tune.heat = t.heat; tune.hunt = !!t.hunt;
      tellS = RIDGEBACK.tell * t.tells; windS = RIDGEBACK.slamWindup * t.tells;
      api.coreMax = coreMax; api.coreHp = coreMax; api.heat = t.heat;
      pos.set(at.x, 0, at.z); ctx.level.clampToArena(outOfHard(pos));
      api.yaw = Math.atan2(-pos.x, -pos.z);
      chooseTarget();
      burrowDur = 3 + slot * 1.3;
      // round 6: a walker comes up right where it spawned, then walks
      if (K.walker) { target.set(pos.x, 0, pos.z); victim = null; burrowDur = 1.4 + slot * 0.9; }
      root.position.set(pos.x, RIDGEBACK.under, pos.z);
      root.visible = false;
    },
    get kind() { return kind; },
    get kindName() { return K.name; },
    get size() { return S; },
    get bossPhase() { return bossPhase; },
    get state() { return state; },
    get stateTime() { return st; },
    get mode() { return mode; },
    pos, yaw: 0, heat: 0,
    get coreOpen() { return core; },
    get exposed() { return state === 'breach' || state === 'surface' || state === 'slam' || state === 'dive'; },
    get target() { return target; },
    bodyFrame: rig.pose,
    coreHp: CORE_MAX, coreMax: CORE_MAX,
    get toppled() { return toppleT; },
    get staggered() { return staggerT; },
    get tripped() { return tripped; },
    get torn() { return tornN; },
    tearPlate(near) {
      if (state === 'dead' || !api.exposed) return -1;
      // the section nearest to the grab point (body frame z) that is still on
      let best = -1, bd = Infinity;
      root.updateMatrixWorld();
      const lz = near ? near.clone().applyMatrix4(rig.pose.matrixWorld.clone().invert()).z : 0;
      for (let i = 0; i < 3; i++) { if (torn[i]) continue; const d = Math.abs(curRidge[i][2] - lz); if (d < bd) { bd = d; best = i; } }
      if (best < 0) return -1;
      torn[best] = true; tornN++;
      rig.ridge[best].visible = false;
      return best;
    },
    liftPlate(seconds) { if (state === 'dead' || !api.exposed) return; liftT = Math.max(liftT, seconds); liftI = (liftI + 1) % 3; if (torn[liftI]) liftI = (liftI + 1) % 3; },
    knockHead(side, k) { if (state === 'dead' || !api.exposed) return; headKnock = Math.max(-0.7, Math.min(0.7, headKnock + side * 0.55 * k)); },
    flinch(side, k) {
      if (state === 'dead' || !api.exposed) return;
      flinchRoll = Math.max(-0.22, Math.min(0.22, flinchRoll + side * 0.09 * k));
      flinchYaw = Math.max(-0.12, Math.min(0.12, flinchYaw + side * 0.05 * k));
    },
    hold(seconds) {
      holdT = Math.max(holdT, seconds);
      // a dive that has just begun is stopped: it heaves back up onto its legs
      if (state === 'dive' && st < 0.9 && mode === 'hunt') { setState('surface'); surfClock = 0; surfaceDur = 2; }
    },
    tow(dx, dz, dyaw) {
      if (!(state === 'surface' || state === 'slam' || state === 'breach')) return false;
      const nx = pos.x + dx * K.push, nz = pos.z + dz * K.push; // round 6: heavy kinds move less
      api.yaw += dyaw;
      if (ctx.level.isHard(nx, nz)) return false;
      pos.x = nx; pos.z = nz;
      walkAmt = Math.max(walkAmt, Math.min(1, Math.hypot(dx, dz) * 30));
      return true;
    },
    topple(seconds, side) {
      if (state === 'dead' || !api.exposed || toppleT > 0) return;
      if (state === 'slam') { setState('surface'); slamCd = RIDGEBACK.slamGap; }
      if (state === 'dive' || state === 'breach') { setState('surface'); surfClock = 0; }
      toppleT = seconds; toppleSide = side >= 0 ? 1 : -1;
      surfaceDur = Math.max(surfaceDur, surfClock + seconds + 2);
      openCore(seconds + 1);
      ctx.events.emit('ember.topple', { at: pos, seconds, side: toppleSide });
    },
    corePos(out) {
      root.updateMatrixWorld();
      // round 6: a kind's body is scaled round its pivot, so read the core group itself
      if (kind !== 'ridgeback') return out.setFromMatrixPosition(rig.core.matrixWorld);
      return out.copy(coreLocal).applyMatrix4(rig.pose.matrixWorld);
    },
    aimPoint(out) { root.updateMatrixWorld(); return out.set(0, 6, 0).applyMatrix4(root.matrixWorld); },
    hit(amount, _at, from) {
      if (state === 'dead') return;
      api.heat = Math.min(100, api.heat + amount * 0.12);
      if (from) hurt[from] = (hurt[from] ?? 0) + amount;
      if (state === 'tell' || state === 'slam') {
        tellHits++;
        if (mode === 'build' && tellHits >= RIDGEBACK.staggerHits) api.stagger?.();
      }
    },
    pin(seconds) { pinT = Math.max(pinT, seconds); if (state === 'surface' || state === 'slam') surfaceDur += seconds; },
    stun(seconds) {
      if (state === 'dead' || !api.exposed) return;
      if (state === 'slam') { setState('surface'); slamCd = Math.max(slamCd, RIDGEBACK.slamGap); }
      if (state === 'breach' || state === 'dive') { setState('surface'); surfClock = 0; }
      sweepT = 0; throwT = 0; cancelled = true;
      staggerT = Math.max(staggerT, seconds);
      surfaceDur = Math.max(surfaceDur, surfClock + seconds + 2);
      ctx.events.emit('ember.stagger', { at: pos, hits: 0 });
    },
    held(seconds) {
      if (state === 'dead' || !api.exposed) return;
      if (state === 'slam') { setState('surface'); slamCd = Math.max(slamCd, 1.5); }
      if (state === 'breach' || state === 'dive') { setState('surface'); surfClock = 0; }
      sweepT = 0; throwT = 0;
      pinT = Math.max(pinT, seconds); holdT = Math.max(holdT, seconds);
      surfaceDur = Math.max(surfaceDur, surfClock + 3);
    },
    // ---- round 5 (chimera fighting owner, R20): CHIMERA's whip grapple
    grapple(seconds) {
      if (state === 'dead' || !api.exposed) return;
      if (state === 'slam') { setState('surface'); slamCd = Math.max(slamCd, 1.5); }
      if (state === 'dive') { setState('surface'); surfClock = 0; }
      // a breach keeps rising (it was yanked up); no attacks, no move of its own, no dive
      sweepT = 0; throwT = 0;
      pinT = Math.max(pinT, seconds); holdT = Math.max(holdT, seconds);
      surfaceDur = Math.max(surfaceDur, surfClock + seconds + 2.5);
    },
    drag(dx, dz, dyaw) {
      if (state === 'dead' || !api.exposed) return;
      pos.x += dx * K.push; pos.z += dz * K.push; api.yaw += dyaw;
      ctx.level.clampToArena(pos);
      walkAmt = Math.max(walkAmt, Math.min(1, Math.hypot(dx, dz) * 20));
    },
    yank() {
      if (state === 'dead') return 'deep';
      if (api.exposed && state !== 'dive') return 'up';
      // shallow: a dive that has not gone far down, or a tell (it is right under the bulge)
      const shallow = state === 'tell' || (state === 'dive' && st < diveDur * 0.6);
      if (!shallow) return 'deep';
      if (state === 'tell') { pos.x = target.x; pos.z = target.z; }
      setState('breach');
      cancelled = true;
      return 'up';
    },
    toss(dx, dz, side, seconds, down) {
      if (state === 'dead' || !api.exposed) return;
      if (state !== 'surface') { setState('surface'); surfClock = 0; }
      pinT = 0; holdT = 0; sweepT = 0; throwT = 0;
      tossT = seconds; tossDur = seconds; tossDx = dx * K.push; tossDz = dz * K.push; tossSide = side >= 0 ? 1 : -1; tossDown = down;
      surfaceDur = Math.max(surfaceDur, surfClock + seconds + down + 2);
    },
    // round 6: a walker's attacks read as the Ridgeback's (pound = slam, swipe = sweep, spit = throw) for the AI and bot
    get windup() { return atkT > 0 ? (atk === 'pound' ? 'slam' : atk === 'swipe' ? 'sweep' : 'throw') : state === 'slam' ? 'slam' : sweepT > 0 ? 'sweep' : throwT > 0 ? 'throw' : state === 'tell' ? 'breach' : ''; },
    get windLeft() { return atkT > 0 ? atkT : state === 'slam' ? Math.max(0, windS - st) : sweepT > 0 ? sweepT : throwT > 0 ? throwT : state === 'tell' ? Math.max(0, tellS - st) : 0; },
    forceOpen(seconds) { if (state !== 'dead') openCore(seconds); },
    kill() {
      if (state === 'dead') return;
      shutCore();
      deadT = 0; crumbled = false;
      setState('dead');
      ctx.events.emit('ember.death', { at: api.corePos(corePosV) });
    },
    setMode(m, at) {
      if (K.walker && m === 'build') m = 'hunt'; // round 6: walkers never take part in the scripted build slam
      mode = m; modeClock = 0; buildStep = 0;
      if (at) site.copy(at);
      if (state === 'dead') return;
      if (m === 'build') {
        if (api.exposed && state !== 'dive') { diveDur = insideGuard() ? RIDGEBACK.fastDive : RIDGEBACK.dive; setState('dive'); }
        else if (state === 'tell') setState('burrow');
        buildTarget();
      } else if (m === 'chimera') {
        firstChimera = true;
        if (K.walker) { /* round 6: walkers stay up and fight CHIMERA where they stand */ }
        else if (api.exposed) { if (state !== 'dive') { diveDur = RIDGEBACK.dive; setState('dive'); } } else { setState('burrow'); chooseTarget(); }
      }
    },
    stagger() {
      if (state === 'dead' || cancelled) return false;
      if (state === 'tell') { cancelled = true; }
      else if (state === 'slam') { setState('surface'); cancelled = true; slamCd = RIDGEBACK.slamGap; }
      else return false;
      staggerT = RIDGEBACK.stagger;
      ctx.events.emit('ember.stagger', { at: state === 'tell' ? target : pos, hits: tellHits });
      return true;
    },
    update(dt) {
      st += dt; modeClock += dt; clock += dt;
      staggerT = Math.max(0, staggerT - dt);
      updateDebris(dt);
      updateCracks(dt);
      if (blobs) updateBlobs(dt);
      if (state === 'dead') { if (spawned || !crumbled) deadUpdate(dt); return; }
      api.heat = Math.max(0, api.heat - RIDGEBACK.cool * dt);
      const band = api.heat > 66 ? 2 : api.heat > 33 ? 1 : 0;
      if (band !== heatBand) { heatBand = band; ctx.events.emit('ember.heat', { heat: api.heat, band }); }
      for (const k in hurt) hurt[k] *= Math.exp(-dt / 30);
      if (core > 0) { core -= dt; if (core <= 0) { core = 0.0001; shutCore(); } }
      holdT = Math.max(0, holdT - dt);
      if (toppleT > 0) { toppleT = Math.max(0, toppleT - dt); if (toppleT > 0 && core < toppleT) core = toppleT; }
      flinchRoll *= Math.exp(-dt * 7); flinchYaw *= Math.exp(-dt * 7);
      pinT = Math.max(0, pinT - dt);
      slamCd = Math.max(0, slamCd - dt);
      slamAfter += dt;

      if (guardOn()) siteGuard();
      if (tossT > 0) tossStep(dt);
      else if (mode === 'build') buildScript(dt);
      else huntStep(dt);
      if (pinT > 0 && api.exposed && ctx.chimera?.active) pinPose(dt);
      else if (mode === 'chimera' && api.exposed && ctx.chimera?.active) keepOffChimera(dt);
      pose(dt);
    },
    reset() {
      if (kind !== 'ridgeback') applyKind('ridgeback');
      if (blobs) { bOn.fill(0); blobs.visible = false; }
      for (let i = 0; i < 3; i++) { torn[i] = false; rig.ridge[i].visible = true; }
      tornN = 0; liftT = 0; headKnock = 0;
      holdT = 0; tossT = 0; toppleT = 0; toppleAnim = 0; flinchRoll = 0; flinchYaw = 0; tripNext = false; tripped = false; api.coreHp = api.coreMax ?? CORE_MAX;
      state = 'burrow'; st = 0; mode = 'hunt'; core = 0; coreAnim = 0; pinT = 0; slamCd = 0; api.heat = 0; heatBand = 0; firstChimera = true;
      sweepT = 0; sweepCd = 3; sweepAnim = 0; throwT = 0; throwCd = 4;
      tellS = RIDGEBACK.tell; windS = RIDGEBACK.slamWindup; tune.speed = 1; tune.tells = 1; tune.damage = WAVE1_DAMAGE; tune.heat = 0; tune.hunt = false;
      rig.hideMat.color.setHex(rig.usesGlb ? 0xa8a4a0 : 0xffffff);
      cancelled = false; staggerT = 0; slamAfter = 99; deadT = 0; crumbled = false; heatVis = 0; diveDur = RIDGEBACK.dive; walkAmt = 0; feedAmt = 0;
      for (const k in hurt) delete hurt[k];
      pos.set(LEVEL.railYard[0] + 30, 0, LEVEL.railYard[2] + 30);
      api.yaw = Math.PI;
      chooseTarget();
      burrowDur = 10;
      rig.pose.visible = true;
      root.position.set(pos.x, RIDGEBACK.under, pos.z);
      root.visible = false;
      for (let i = 0; i < N_DEBRIS; i++) { dKind[i] = 0; debris.setMatrixAt(i, zeroM); }
      debris.instanceMatrix.needsUpdate = true;
      crackAge.fill(99);
      for (let i = 0; i < N_CRACK + N_SPOKE; i++) cracks.setMatrixAt(i, zeroM);
      cracks.instanceMatrix.needsUpdate = true;
      mound.visible = false; bulge.visible = false;
      // horde: only slot 0 is up at the start (wave 1); the others wait free until the game spawns them
      spawned = slot === 0;
      if (!spawned) { state = 'dead'; crumbled = true; rig.pose.visible = false; rig.light.intensity = 0; }
    },
  };

  /** chimera owner: the slam throw. It flies on an arc (pose lifts it), moved across the ground, then lands toppled */
  function tossStep(dt: number): void {
    const k = dt / Math.max(0.01, tossDur);
    const nx = pos.x + tossDx * k, nz = pos.z + tossDz * k;
    if (!ctx.level.isHard(nx, nz)) { pos.x = nx; pos.z = nz; }
    tossT = Math.max(0, tossT - dt);
    surfClock += dt;
    if (tossT <= 0) {
      toppleT = 0;
      api.topple?.(tossDown, tossSide);
      ctx.events.emit('ember.slam', { at: pos, radius: 0, damage: 0, berm: false, slot });
    }
  }
  function insideGuard(): boolean {
    siteCentre(siteC);
    // build mode: the broadside ring, with 0.5 m of slack so a breach exactly on the ring is not read as inside
    const R = mode === 'build' ? buildR() - 0.5 : guardR();
    return Math.hypot(pos.x - siteC.x, pos.z - siteC.z) < R;
  }
  /** R2 during the call drive and the build: never up inside the site circle + gap */
  function siteGuard(): void {
    if ((state === 'breach' || state === 'surface' || state === 'slam') && insideGuard()) { diveDur = RIDGEBACK.fastDive; setState('dive'); return; }
    if (state === 'tell' && mode !== 'build') { tmp3.copy(target); if (outOfSite(tmp3)) setState('burrow'); }
    if (state === 'burrow' && mode !== 'build') outOfSite(target);
  }

  // ---- hunt / chimera cycle -------------------------------------------------------------------------------------
  function huntStep(dt: number): void {
    switch (state) {
      case 'burrow': {
        if (mode === 'chimera' && !K.walker) { flankOf(target); target.y = 0; ctx.level.clampToArena(outOfHard(target)); }
        else if (mode === 'hunt' && victim && !guardOn()) {
          const u = ctx.machines.units[victim];
          if (!u.disabled && u.inVehicle && !ctx.level.isHard(u.root.position.x, u.root.position.z)) { target.set(u.root.position.x, 0, u.root.position.z); spreadTarget(target); ctx.level.clampToArena(outOfHard(target)); }
        }
        if (guardOn()) outOfSite(target);
        const arrived = burrowMove(target, RIDGEBACK.burrowSpeed * tune.speed * dt);
        if ((arrived && st >= burrowDur) || forcedUp) { forcedUp = false; tripNext = trenchBlocked; trenchBlocked = false; target.set(pos.x, 0, pos.z); startTell(); }
        break;
      }
      case 'tell':
        if (st >= tellS) breach(cancelled || K.walker ? 0 : mode === 'build' ? 0 : RIDGEBACK.breachDamage * tune.damage);
        break;
      case 'breach':
        if (st >= 1) { setState('surface'); surfaceDur = rng.range(RIDGEBACK.surfaceMin, RIDGEBACK.surfaceMax) + pinT; surfClock = 0; }
        break;
      case 'surface': {
        surfClock += dt;
        walkAmt = 0; feedAmt = Math.max(0, feedAmt - dt);
        sweepCd = Math.max(0, sweepCd - dt); throwCd = Math.max(0, throwCd - dt);
        if (K.walker) { walkerStep(dt); break; } // round 6: Dasher, Stomper, Spitter, the boss
        if (staggerT > 0 || toppleT > 0) { sweepT = 0; throwT = 0; break; }
        // A2: a tail sweep in progress, then the slag throw wind-up
        if (sweepT > 0) { sweepT -= dt; if (sweepT <= 0) doSweep(); break; }
        if (throwT > 0) { throwT -= dt; turnToward(throwTo, dt * RIDGEBACK.turn * 2); if (throwT <= 0) doThrow(); break; }
        if (sweepCd <= 0 && pinT <= 0 && stillNearFlank(sweepAt)) { startSweep(); break; }
        // A2: held on a cable it still slams (it only cannot dive); pinned in CHIMERA's jaw it cannot
        if (slamCd <= 0 && pinT <= 0 && nearestVictim(slamAt)) startSlam();
        else if (surfClock >= surfaceDur && pinT <= 0 && holdT <= 0) { diveDur = RIDGEBACK.dive; setState('dive'); }
        else if (mode === 'hunt' && throwCd <= 0 && pinT <= 0 && toppleT <= 0 && rangedVictim(throwTo)) { throwT = RIDGEBACK.throwWind * tune.tells; ctx.events.emit('ember.tell', { kind: 'slam', at: throwTo, seconds: throwT, slot, attack: 'throw' }); }
        else if (pinT <= 0 && holdT <= 0) {
          if (nearestVictim(tmp, 60)) turnToward(tmp, dt * RIDGEBACK.turn);
          else if (mode === 'hunt' && nearestWagon(tmp, 40)) feedOn(tmp, dt);
        }
        break;
      }
      case 'slam':
        surfClock += dt;
        if (st >= windS) {
          lastSlamDmg = RIDGEBACK.slamDamage * tune.damage;
          ctx.events.emit('ember.slam', { at: slamAt, radius: RIDGEBACK.slamRadius * S, damage: lastSlamDmg, berm: false, slot, attack: 'slam' });
          openCore(RIDGEBACK.coreOpen);
          slamCd = RIDGEBACK.slamGap; slamAfter = 0;
          setState('surface');
        }
        break;
      case 'dive':
        if (st >= diveDur) { setState('burrow'); chooseTarget(); }
        break;
    }
  }
  let forcedUp = false, trenchBlocked = false;
  /** a move from (ax, az) to (bx, bz) crosses (or runs within 4 m along) a dug trench segment's line */
  function crossesDugTrench(ax: number, az: number, bx: number, bz: number): boolean {
    const L = LEVEL.trenchLine, T = ctx.level.trench;
    for (let i = 0; i < T.length; i++) {
      const sg = T[i];
      if (!sg.done) continue;
      const ns = sg.side === 'N' || sg.side === 'S';
      const lineC = ns ? (sg.side === 'N' ? L : -L) : (sg.side === 'E' ? L : -L);
      const a = ns ? az : ax, b = ns ? bz : bx, oa = ns ? ax : az, ob = ns ? bx : bz;
      if (Math.abs((oa + ob) * 0.5) > L + 6) continue;
      if ((a - lineC) * (b - lineC) <= 0 || Math.abs(b - lineC) < 4) return true;
    }
    return false;
  }
  function startTell(): void {
    setState('tell');
    ctx.events.emit('ember.tell', { kind: 'breach', at: target, seconds: tellS, slot, attack: 'breach' });
  }
  function startSlam(): void {
    // roll toward the side the victim is on
    const c = Math.cos(api.yaw), s = Math.sin(api.yaw);
    const lx = (slamAt.x - pos.x) * c - (slamAt.z - pos.z) * s;
    slamSide = lx >= 0 ? 1 : -1;
    setState('slam');
    ctx.events.emit('ember.tell', { kind: 'slam', at: slamAt, seconds: windS, slot, attack: 'slam', radius: S === 1 ? undefined : RIDGEBACK.slamRadius * S });
  }
  /** move underground; stops and forces a surfacing where the next step would be hard ground (deck, trench ring) */
  function burrowMove(p: THREE.Vector3, step: number): boolean {
    const dx = p.x - pos.x, dz = p.z - pos.z, d = Math.hypot(dx, dz);
    if (d > 0.5) api.yaw = Math.atan2(dx, dz);
    let nx: number, nz: number, arrived = false;
    if (d <= step) { nx = p.x; nz = p.z; arrived = true; } else { nx = pos.x + (dx / d) * step; nz = pos.z + (dz / d) * step; }
    const ahead = Math.min(6, Math.max(0, d - step)); // never look past the target
    const hx = nx + (d > 0.01 ? (dx / d) * ahead : 0), hz = nz + (d > 0.01 ? (dz / d) * ahead : 0);
    if (ctx.level.isHard(hx, hz)) { if (!guardOn()) forcedUp = true; return false; } // guarded: wait at the edge
    // R12: a dug trench segment blocks burrowing along / across its line: it is forced up there and trips
    if (mode === 'hunt' && !guardOn() && crossesDugTrench(pos.x, pos.z, hx, hz)) { forcedUp = true; trenchBlocked = true; return false; }
    const moved = Math.hypot(nx - pos.x, nz - pos.z);
    pos.x = nx; pos.z = nz;
    crackDist += moved;
    if (crackDist >= 1.35) { crackDist = 0; dropCrack(); }
    return arrived;
  }
  function moveToward(p: THREE.Vector3, step: number): boolean {
    const dx = p.x - pos.x, dz = p.z - pos.z, d = Math.hypot(dx, dz);
    if (d > 0.5) api.yaw = Math.atan2(dx, dz);
    if (d <= step) { pos.x = p.x; pos.z = p.z; return true; }
    pos.x += (dx / d) * step; pos.z += (dz / d) * step;
    crackDist += step;
    if (crackDist >= 1.35) { crackDist = 0; dropCrack(); }
    return false;
  }
  function turnToward(p: THREE.Vector3, maxRad: number): number {
    const want = Math.atan2(p.x - pos.x, p.z - pos.z);
    let d = want - api.yaw;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const step = Math.max(-maxRad, Math.min(maxRad, d));
    api.yaw += step;
    if (maxRad > 0) walkAmt = Math.max(walkAmt, Math.min(1, Math.abs(step) / maxRad));
    return Math.abs(d);
  }
  function nearestWagon(out: THREE.Vector3, range: number): boolean {
    let best = range, found = false;
    for (const w of ctx.level.wagons) {
      if (!w.alive) continue;
      const d = Math.hypot(w.pos.x - pos.x, w.pos.z - pos.z);
      if (d < best) { best = d; out.copy(w.pos); found = true; }
    }
    return found;
  }
  /** surface: walk slowly on the spade legs to a wagon and feed on it */
  function feedOn(w: THREE.Vector3, dt: number): void {
    const off = turnToward(w, dt * RIDGEBACK.turn);
    const d = Math.hypot(w.x - pos.x, w.z - pos.z);
    if (off < 0.5 && d > 19) {
      const step = RIDGEBACK.walk * dt, nx = pos.x + Math.sin(api.yaw) * step, nz = pos.z + Math.cos(api.yaw) * step;
      if (!ctx.level.isHard(nx + Math.sin(api.yaw) * 17, nz + Math.cos(api.yaw) * 17)) { pos.x = nx; pos.z = nz; walkAmt = 1; }
    } else if (d <= 21) feedAmt = Math.min(1, feedAmt + dt * 2);
  }
  /** nearest machine (or CHIMERA) within range of the body; writes its position */
  function nearestVictim(out: THREE.Vector3, range: number = RIDGEBACK.slamRange * S): boolean {
    let best = range + 1e-3, found = false;
    if (ctx.chimera?.active) {
      const d = Math.hypot(ctx.chimera.pos.x - pos.x, ctx.chimera.pos.z - pos.z) - 8 * S;
      if (d < best) { best = d; out.copy(ctx.chimera.pos); found = true; }
    }
    for (const id of UNIT_ORDER) {
      const u = ctx.machines.units[id];
      if (u.disabled || !u.inVehicle) continue;
      const d = Math.hypot(u.root.position.x - pos.x, u.root.position.z - pos.z);
      if (d < best) { best = d; out.copy(u.root.position); out.y = 0; found = true; }
    }
    return found;
  }
  // ---- A2: tail sweep and slag throw --------------------------------------------------------------------------
  /** a machine sitting (almost) still within reach of the flanks or the tail: the sweep's victim point */
  function stillNearFlank(out: THREE.Vector3): boolean {
    const fx = Math.sin(api.yaw), fz = Math.cos(api.yaw);
    // chimera owner (R9): CHIMERA at its flank or behind it gets the tail, moving or not
    const ch = ctx.chimera;
    if (ch?.active && mode === 'chimera') {
      const dx = ch.pos.x - pos.x, dz = ch.pos.z - pos.z, along = dx * fx + dz * fz;
      if (along <= 4 * S && Math.hypot(dx, dz) <= RIDGEBACK.sweepRange * S + 6) { out.set(ch.pos.x, 0, ch.pos.z); return true; }
      return false;
    }
    for (const id of UNIT_ORDER) {
      const u = ctx.machines.units[id];
      if (u.disabled || !u.inVehicle || Math.abs(u.speed) > RIDGEBACK.sweepStill || id === 'PHOENIX') continue;
      const q = u.root.position, dx = q.x - pos.x, dz = q.z - pos.z;
      const along = dx * fx + dz * fz; // + ahead, - behind
      if (along > 6 * S) continue; // the head and slam cover the front
      if (Math.hypot(dx, dz) > RIDGEBACK.sweepRange * S) continue;
      out.set(q.x, 0, q.z);
      return true;
    }
    return false;
  }
  function startSweep(): void {
    sweepT = RIDGEBACK.sweepWind * tune.tells;
    const c = Math.cos(api.yaw), sn = Math.sin(api.yaw);
    sweepSide = (sweepAt.x - pos.x) * c - (sweepAt.z - pos.z) * sn >= 0 ? 1 : -1;
    ctx.events.emit('ember.tell', { kind: 'slam', at: sweepAt, seconds: sweepT, slot, attack: 'sweep', radius: S === 1 ? undefined : RIDGEBACK.sweepRadius * S });
  }
  function doSweep(): void {
    sweepAnim = 1;
    ctx.events.emit('ember.slam', { at: sweepAt, radius: RIDGEBACK.sweepRadius * S, damage: RIDGEBACK.sweepDamage * tune.damage, berm: false, slot, attack: 'sweep' });
    sweepCd = RIDGEBACK.sweepGap;
    slamCd = Math.max(slamCd, 1.2);
  }
  /** a machine standing off at range (the squad's gunline): the throw's target */
  let throwWho: MachineId | null = null;
  function rangedVictim(out: THREE.Vector3): boolean {
    let best = -1, bd = Infinity;
    for (let i = 0; i < UNIT_ORDER.length; i++) {
      const u = ctx.machines.units[UNIT_ORDER[i]];
      if (u.disabled || !u.inVehicle) continue;
      const q = u.root.position, d = Math.hypot(q.x - pos.x, q.z - pos.z);
      if (d < RIDGEBACK.throwMin || d > RIDGEBACK.throwMax) continue;
      // the one that hurt it most, else the nearest
      const score = d - (hurt[UNIT_ORDER[i]] ?? 0) * 0.2;
      if (score < bd) { bd = score; best = i; }
    }
    if (best < 0) return false;
    throwWho = UNIT_ORDER[best];
    out.copy(ctx.machines.units[throwWho].root.position);
    return true;
  }
  function doThrow(): void {
    // lead a moving machine by the flight time (about 2.2 s on the high arc)
    if (throwWho) { const u = ctx.machines.units[throwWho]; throwTo.x += Math.sin(u.yaw) * u.speed * 1.6; throwTo.z += Math.cos(u.yaw) * u.speed * 1.6; }
    root.updateMatrixWorld();
    throwFrom.set(0, 17, 9).applyMatrix4(root.matrixWorld);
    ctx.events.emit('ember.throw', { from: throwFrom, to: throwTo, damage: RIDGEBACK.throwDamage * tune.damage });
    throwCd = RIDGEBACK.throwGap * (0.8 + 0.4 * rng.next());
    slamCd = Math.max(slamCd, 1);
  }
  function breach(damage: number): void {
    pos.x = target.x; pos.z = target.z;
    setState('breach');
    ctx.events.emit('ember.breach', { at: pos, radius: RIDGEBACK.breachRadius * S, damage, slot });
    openCore(RIDGEBACK.coreOpen);
    // R12: forced up at a dug trench segment it trips on the cut: a long stagger with the core open
    tripped = tripNext; tripNext = false;
    if (tripped && mode === 'hunt') { staggerT = 2.6; openCore(RIDGEBACK.coreOpen + 3); ctx.events.emit('ember.stagger', { at: pos, hits: 0 }); }
    // rubble thrown up round the hole
    for (let i = 0; i < 34; i++) {
      const a = rng.range(0, Math.PI * 2), r = rng.range(2, 9), sp = rng.range(6, 15);
      spawnDebris(1, pos.x + Math.sin(a) * r, ctx.level.groundY(pos.x, pos.z) + rng.range(0.2, 2.5), pos.z + Math.cos(a) * r,
        Math.sin(a) * rng.range(2, 7), sp, Math.cos(a) * rng.range(2, 7), rng.range(0.6, 2.0), i % 3 === 0 ? 0x4a453f : i % 3 === 1 ? 0x37322d : 0x2a2522);
    }
  }

  // ---- build mode (R1 c, R2, R3 c) -------------------------------------------------------------------------------
  function buildTarget(): void {
    // a point on the guard ring on the side of the deck the ember is on, body broadside to the site
    const dx = pos.x - site.x, dz = pos.z - site.z, d = Math.hypot(dx, dz);
    const ux = d > 1 ? dx / d : 0.6, uz = d > 1 ? dz / d : 0.8;
    const R = buildR();
    target.set(site.x + ux * R, 0, site.z + uz * R);
    ctx.level.clampToArena(target);
  }
  function buildTime(): number {
    const c = ctx.combine;
    return c && c.running ? c.time : modeClock;
  }
  function buildScript(dt: number): void {
    const c = ctx.combine;
    const D = c && c.running && c.duration > 0 ? c.duration : ctx.planInfo.duration, bt = buildTime();
    const breachAt = 0.5 * D, tellAt = Math.max(0, breachAt - tellS);
    switch (state) {
      case 'dive':
        if (st >= diveDur) setState('burrow');
        break;
      case 'burrow': {
        const left = Math.max(0.25, tellAt - bt);
        const d = Math.hypot(target.x - pos.x, target.z - pos.z);
        const sp = Math.min(60, Math.max(RIDGEBACK.burrowSpeed * 1.5, d / left));
        // fixer 29 Nov (R1 c): underground and unseen, so the build approach ignores hard ground (burrowMove waited at
        // the trench edge forever in cold runs) and, if it is still not there at tellAt, it is snapped to the ring:
        // the pressure move never depends on arrival
        const arrived = buildStep === 0 ? moveToward(target, sp * dt) : true;
        forcedUp = false;
        if (buildStep === 0 && bt >= tellAt && !arrived) { pos.x = target.x; pos.z = target.z; }
        if (buildStep === 0 && bt >= tellAt) {
          buildStep = 1;
          pos.x = target.x; pos.z = target.z;
          // broadside: the site on its side, so the slam rolls toward it
          api.yaw = Math.atan2(site.x - pos.x, site.z - pos.z) + Math.PI / 2;
          startTell();
        }
        break;
      }
      case 'tell':
        if (st >= tellS) breach(0);
        break;
      case 'breach':
        if (st >= 1) { setState('surface'); surfClock = 0; slamCd = 0; }
        break;
      case 'surface':
        surfClock += dt;
        if (staggerT > 0) break;
        if (slamCd <= 0 && bt + windS < D + 0.6) {
          // ridge slam toward the site: the shock wave reaches in, the body stays outside the ring
          const dx = site.x - pos.x, dz = site.z - pos.z, d = Math.hypot(dx, dz) || 1;
          slamAt.set(pos.x + (dx / d) * 12, 0, pos.z + (dz / d) * 12);
          startSlam();
        }
        break;
      case 'slam':
        if (st >= windS) {
          const r = Math.hypot(site.x - slamAt.x, site.z - slamAt.z) + 8;
          lastSlamDmg = RIDGEBACK.buildHit;
          ctx.events.emit('ember.slam', { at: slamAt, radius: r, damage: lastSlamDmg, berm: true });
          openCore(RIDGEBACK.coreOpen);
          slamCd = RIDGEBACK.slamGap; slamAfter = 0;
          setState('surface');
        }
        break;
    }
    if (state === 'burrow') emitTremor(dt);
  }

  // ---- pin (CHIMERA's jaw) and keeping off CHIMERA --------------------------------------------------------------
  function pinPose(dt: number): void {
    ctx.chimera.headPos(tmp);
    // head in the body frame; body footprint ~ ellipse 6.6 x 17 (front) / 16 (back)
    const c = Math.cos(api.yaw), s = Math.sin(api.yaw);
    const dx = tmp.x - pos.x, dz = tmp.z - pos.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const a = 6.6 * S, b = (lz > 0 ? 17 : 16) * S; // round 6: a kind's size
    const d = Math.hypot(lx, lz) || 0.01;
    const k = Math.hypot(lx / a, lz / b); // < 1: head inside
    const bite = 0.9; // the jaw sinks this far into the hide
    if (k < 1) {
      const surfD = d / k - bite;
      const push = Math.max(0, surfD - d);
      const f = Math.min(1, dt * 10);
      pos.x -= (dx / d) * push * f; pos.z -= (dz / d) * push * f;
    }
    keepOffChimera(dt);
  }
  function keepOffChimera(dt: number): void {
    const ch = ctx.chimera;
    if (TEEN) {
      // round 5 integrator: measured to the monster's SPINE (its body is a 28 m capsule), not its centre: 16 m from the
      // centre let the beast stand inside its head or tail end (and whip it from inside)
      const fx = Math.sin(api.yaw), fz = Math.cos(api.yaw);
      const t = Math.max(-12 * S, Math.min(12 * S, (ch.pos.x - pos.x) * fx + (ch.pos.z - pos.z) * fz));
      const ex = pos.x + fx * t - ch.pos.x, ez = pos.z + fz * t - ch.pos.z, e = Math.hypot(ex, ez) || 0.01, m = (ch.bodyR ?? 16) + 6.6 * (S - 1);
      if (e < m) { const f = Math.min(1, dt * 6) * (m - e); pos.x += (ex / e) * f; pos.z += (ez / e) * f; }
      return;
    }
    const dx = pos.x - ch.pos.x, dz = pos.z - ch.pos.z, d = Math.hypot(dx, dz) || 0.01, min = ch.bodyR ?? 19; // round 4: the teen beast's own size
    if (d < min) { const f = Math.min(1, dt * 6) * (min - d); pos.x += (dx / d) * f; pos.z += (dz / d) * f; }
  }

  // ---- round 6 (TEEN): walkers (Dasher, Stomper, Spitter, the boss) ---------------------------------------------
  const wrapA = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  /** walk on the surface toward (tx, tz), or away from it: turn first, then move along the facing; slides along hard
   *  ground (the deck); returns the distance to the point */
  function walkStep(tx: number, tz: number, speed: number, dt: number, away = false): number {
    let dx = tx - pos.x, dz = tz - pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return d;
    if (away) { dx = -dx; dz = -dz; }
    const want = Math.atan2(dx, dz), off = wrapA(want - api.yaw), maxT = K.turn * dt;
    api.yaw += Math.max(-maxT, Math.min(maxT, off));
    const k = Math.abs(off) < 1.3 ? Math.cos(Math.abs(off)) : 0.12;
    const step = Math.min(away ? Infinity : d, speed * dt) * k;
    const nx = pos.x + Math.sin(api.yaw) * step, nz = pos.z + Math.cos(api.yaw) * step;
    if (!ctx.level.isHard(nx, nz)) { pos.x = nx; pos.z = nz; }
    else if (!ctx.level.isHard(nx, pos.z)) pos.x = nx;
    else if (!ctx.level.isHard(pos.x, nz)) pos.z = nz;
    ctx.level.clampToArena(pos);
    walkAmt = Math.max(walkAmt, Math.min(1, 0.35 + step / Math.max(1e-4, K.walk * dt)));
    return d;
  }
  function cancelAtk(): void { atk = ''; atkT = 0; }
  function bossPhaseTick(): void {
    const f = (api.coreHp ?? 1) / Math.max(1, api.coreMax ?? 1), ph = f > 0.66 ? 0 : f > 0.33 ? 1 : 2;
    if (ph <= bossPhase) return;
    // it roars: the wind-up stops, the core opens a moment (a reward), the new moves come soon
    bossPhase = ph; cancelAtk(); sweepT = 0; throwT = 0;
    openCore(2.5); poundCd = 2; spitCd = 3.5; swipeCd = 2;
    ctx.events.emit('ember.stagger', { at: pos, hits: 0 });
  }
  function startSwipe(p: THREE.Vector3): void {
    const sw = K.swipe!;
    atk = 'swipe'; atkT = atkDur = sw.wind * tune.tells; atkAt.set(p.x, 0, p.z);
    const c = Math.cos(api.yaw), sn = Math.sin(api.yaw);
    sweepSide = (atkAt.x - pos.x) * c - (atkAt.z - pos.z) * sn >= 0 ? 1 : -1;
    ctx.events.emit('ember.tell', { kind: 'slam', at: atkAt, seconds: atkT, slot, attack: 'sweep', radius: sw.radius });
  }
  function startPound(): void {
    const pd = K.pound!;
    atk = 'pound'; atkT = atkDur = pd.wind * tune.tells; atkAt.set(pos.x, 0, pos.z);
    ctx.events.emit('ember.tell', { kind: 'slam', at: atkAt, seconds: atkT, slot, attack: 'slam', radius: pd.radius });
  }
  function startSpit(n: number, p: THREE.Vector3): void {
    const sp = K.spit!;
    atk = 'spit'; atkT = atkDur = sp.wind * tune.tells; atkAt.set(p.x, 0, p.z);
    spitN = Math.min(n, spitTo.length);
    // the circles: on the victim, then either side of it across the line of fire (no lead: the circle is the truth)
    const dx = p.x - pos.x, dz = p.z - pos.z, d = Math.hypot(dx, dz) || 1, px = -dz / d, pz = dx / d;
    for (let i = 0; i < spitN; i++) {
      const o = i === 0 ? 0 : (i % 2 ? 1 : -1) * sp.spread * Math.ceil(i / 2);
      spitTo[i].set(p.x + px * o, 0, p.z + pz * o);
      ctx.level.clampToArena(spitTo[i]);
      ctx.events.emit('ember.tell', { kind: 'slam', at: spitTo[i], seconds: atkT + sp.flight, slot, attack: 'throw', radius: sp.radius });
    }
  }
  function landAtk(): void {
    const a = atk; cancelAtk();
    if (a === 'swipe') {
      const sw = K.swipe!;
      sweepAnim = 1; headKnock = sweepSide * 0.5;
      ctx.events.emit('ember.slam', { at: atkAt, radius: sw.radius, damage: sw.damage * tune.damage, berm: false, slot, attack: 'sweep' });
      swipeCd = kind === 'boss' ? 6 : 0.5;
      if (kind === 'dasher') {
        // run out the way it came, then rest (panting, the core open: the moment to hit it)
        const dx = pos.x - atkAt.x, dz = pos.z - atkAt.z, d = Math.hypot(dx, dz) || 1;
        runTo.set(pos.x + (dx / d) * 48, 0, pos.z + (dz / d) * 48);
        ctx.level.clampToArena(runTo);
        dashPh = 1; dashT = sw.out;
      }
    } else if (a === 'pound') {
      const pd = K.pound!;
      ctx.events.emit('ember.slam', { at: atkAt, radius: pd.radius, damage: pd.damage * tune.damage, berm: false, slot, attack: 'slam' });
      openCore(pd.open);
      poundCd = pd.gap + pd.open; poundAfter = 0; slamCd = Math.max(slamCd, 2);
      for (let i = 0; i < 22; i++) {
        const an = (i / 22) * Math.PI * 2, r = 6 * S + rng.range(0, 4);
        spawnDebris(1, pos.x + Math.sin(an) * r, ctx.level.groundY(pos.x, pos.z) + 0.5, pos.z + Math.cos(an) * r, Math.sin(an) * rng.range(4, 9), rng.range(5, 10), Math.cos(an) * rng.range(4, 9), rng.range(0.6, 1.4), i % 2 ? 0x4a453f : 0x37322d);
      }
    } else if (a === 'spit') {
      const sp = K.spit!;
      root.updateMatrixWorld();
      throwFrom.set(0, 7.5, 16).applyMatrix4(root.matrixWorld);
      for (let i = 0; i < spitN; i++) launchBlob(throwFrom, spitTo[i], sp.flight, sp.damage * tune.damage, sp.radius);
      spitCd = sp.gap;
    }
  }
  function walkerStep(dt: number): void {
    poundCd = Math.max(0, poundCd - dt); spitCd = Math.max(0, spitCd - dt); swipeCd = Math.max(0, swipeCd - dt);
    if (kind === 'boss') bossPhaseTick();
    // a pound once begun is heavy: only a topple or a throw stops it (hits, holds and staggers do not), so it always
    // comes, slowly and clearly; everything else stops for a stagger, a hold or a pin
    const down = toppleT > 0 || tossT > 0, held = staggerT > 0 || pinT > 0 || holdT > 0;
    if (atk === 'pound' && !down) { atkT -= dt; if (atkT <= 0) landAtk(); return; }
    if (down || held) { if (atk) cancelAtk(); sweepT = 0; throwT = 0; if (dashPh === 1) { dashPh = 2; dashT = 0.6; } return; }
    if (atk) {
      atkT -= dt;
      if (atk !== 'pound') turnToward(atkAt, dt * K.turn);
      if (atkT <= 0) landAtk();
      return;
    }
    if (sweepT > 0) { sweepT -= dt; if (sweepT <= 0) doSweep(); return; }
    if (throwT > 0) { throwT -= dt; turnToward(throwTo, dt * RIDGEBACK.turn * 2); if (throwT <= 0) doThrow(); return; }
    if (!nearestVictim(tmp, 600)) return;
    const d = Math.hypot(tmp.x - pos.x, tmp.z - pos.z), run = K.walk * tune.speed;
    switch (kind) {
      case 'dasher': {
        const sw = K.swipe!;
        if (dashPh === 1) {
          dashT -= dt;
          if (walkStep(runTo.x, runTo.z, run, dt) < 4 || dashT <= 0) { dashPh = 2; dashT = sw.rest; openCore(sw.rest); }
        } else if (dashPh === 2) {
          dashT -= dt; turnToward(tmp, dt * K.turn);
          if (dashT <= 0) dashPh = 0;
        } else if (d <= sw.reach && swipeCd <= 0) startSwipe(tmp);
        else walkStep(tmp.x, tmp.z, run, dt);
        break;
      }
      case 'stomper': {
        const pd = K.pound!;
        if (poundCd <= 0 && d <= pd.range) startPound();
        else if (sweepCd <= 0 && stillNearFlank(sweepAt)) startSweep();
        else if (d > pd.range * 0.55) walkStep(tmp.x, tmp.z, run, dt);
        else turnToward(tmp, dt * K.turn);
        break;
      }
      case 'spitter': {
        const sp = K.spit!;
        if (d < sp.close) openCore(0.3); // weak up close: its core stays open while a machine is right by it
        if (spitCd <= 0 && d >= sp.min && d <= 130) { startSpit(sp.n, tmp); break; }
        if (d < sp.keepMin) walkStep(tmp.x, tmp.z, run, dt, true);
        else if (d > sp.keepMax) walkStep(tmp.x, tmp.z, run, dt);
        else turnToward(tmp, dt * K.turn);
        break;
      }
      case 'boss': {
        const pd = K.pound!, sp = K.spit!, sw = K.swipe!;
        if (bossPhase >= 1 && poundCd <= 0 && d <= pd.range) startPound();
        else if (bossPhase >= 2 && spitCd <= 0 && d >= sp.min) startSpit(sp.n, tmp);
        else if (bossPhase >= 2 && swipeCd <= 0 && d <= sw.reach) startSwipe(tmp);
        else if (slamCd <= 0 && nearestVictim(slamAt, RIDGEBACK.slamRange * S)) startSlam();
        else if (sweepCd <= 0 && stillNearFlank(sweepAt)) startSweep();
        else if (bossPhase === 0 && mode === 'hunt' && throwCd <= 0 && rangedVictim(throwTo)) { throwT = RIDGEBACK.throwWind * tune.tells; ctx.events.emit('ember.tell', { kind: 'slam', at: throwTo, seconds: throwT, slot, attack: 'throw' }); }
        else if (d > 36) walkStep(tmp.x, tmp.z, run, dt);
        else turnToward(tmp, dt * K.turn);
        break;
      }
    }
  }
  // ---- round 6: the blobs (slow, high, glowing; they land exactly on their marked circle) -------------------------
  function launchBlob(from: THREE.Vector3, to: THREE.Vector3, flight: number, damage: number, radius: number): void {
    let i = 0;
    while (i < N_BLOB && bOn[i]) i++;
    if (i >= N_BLOB) return;
    bOn[i] = 1; bAge[i] = 0; bDur[i] = flight; bDmg[i] = damage; bR[i] = radius;
    bA[i * 3] = from.x; bA[i * 3 + 1] = from.y; bA[i * 3 + 2] = from.z;
    bB[i * 3] = to.x; bB[i * 3 + 1] = ctx.level.groundY(to.x, to.z) + 0.6; bB[i * 3 + 2] = to.z;
    bH[i] = 16 + 0.12 * Math.hypot(to.x - from.x, to.z - from.z);
    blobs?.setColorAt(i, col.copy(G.crack).multiplyScalar(1.3));
    if (blobs?.instanceColor) blobs.instanceColor.needsUpdate = true;
  }
  const blobAt = new THREE.Vector3();
  function updateBlobs(dt: number): void {
    if (!blobs) return;
    let hi = -1;
    for (let i = 0; i < N_BLOB; i++) {
      if (!bOn[i]) { blobs.setMatrixAt(i, zeroM); continue; }
      bAge[i] += dt;
      const u = Math.min(1, bAge[i] / bDur[i]), i3 = i * 3;
      p3.set(bA[i3] + (bB[i3] - bA[i3]) * u, bA[i3 + 1] + (bB[i3 + 1] - bA[i3 + 1]) * u + 4 * bH[i] * u * (1 - u), bA[i3 + 2] + (bB[i3 + 2] - bA[i3 + 2]) * u);
      const w = (1 + 0.12 * Math.sin(clock * 18 + i)) * (kind === 'boss' ? 1.4 : 1);
      m4.compose(p3, q4.identity(), s3.set(w, w * (1 + 0.25 * Math.abs(1 - 2 * u)), w));
      blobs.setMatrixAt(i, m4);
      hi = i;
      if (u >= 1) {
        bOn[i] = 0; blobs.setMatrixAt(i, zeroM);
        blobAt.set(bB[i3], 0, bB[i3 + 2]);
        ctx.events.emit('ember.spit', { at: blobAt, radius: bR[i], damage: bDmg[i], slot });
        for (let k = 0; k < 6; k++) { const a = rng.range(0, 6.28); spawnDebris(1, blobAt.x + Math.sin(a) * 2, ctx.level.groundY(blobAt.x, blobAt.z) + 0.6, blobAt.z + Math.cos(a) * 2, Math.sin(a) * rng.range(3, 7), rng.range(4, 8), Math.cos(a) * rng.range(3, 7), rng.range(0.4, 0.8), 0x6a5a2a); }
      }
    }
    blobs.count = hi + 1;
    blobs.visible = hi >= 0;
    blobs.instanceMatrix.needsUpdate = true;
  }

  function emitTremor(dt: number): void {
    tremorT -= dt;
    if (tremorT <= 0) { tremorT = 0.4; ctx.events.emit('ember.tremor', { at: pos, heat: api.heat }); }
  }

  // ---- cracks ------------------------------------------------------------------------------------------------
  function dropCrack(): void {
    const i = crackNext; crackNext = (crackNext + 1) % N_CRACK;
    crackSeq++;
    const j = noise1(crackSeq * 0.73, 17) * 1.1;
    const c = Math.cos(api.yaw), s = Math.sin(api.yaw);
    crackX[i] = pos.x + c * j; crackZ[i] = pos.z - s * j;
    crackY[i] = ctx.level.groundY(crackX[i], crackZ[i]) + 0.05;
    crackYaw[i] = api.yaw + noise1(crackSeq * 1.37, 5) * 0.55;
    crackLen[i] = 0.8 + 0.35 * noise1(crackSeq * 2.1, 9);
    crackAge[i] = 0;
  }
  function updateCracks(dt: number): void {
    const hk = 0.7 + 0.8 * (api.heat / 100);
    for (let i = 0; i < N_CRACK; i++) {
      if (crackAge[i] > 7) { if (crackAge[i] < 50) { crackAge[i] = 99; cracks.setMatrixAt(i, zeroM); } continue; }
      crackAge[i] += dt;
      const a = crackAge[i];
      const open = Math.min(1, a / 0.35), fade = a < 1.2 ? 1 : Math.max(0, 1 - (a - 1.2) / 5.8);
      q4.setFromAxisAngle(ax.set(0, 1, 0), crackYaw[i]);
      s3.set(1.0 + 1.5 * open, 1, crackLen[i] * (0.6 + 0.8 * open));
      m4.compose(p3.set(crackX[i], crackY[i], crackZ[i]), q4, s3);
      cracks.setMatrixAt(i, m4);
      const g = fade * hk * (0.85 + 0.15 * Math.sin(clock * 9 + i));
      cracks.setColorAt(i, col.setRGB(g, g, g));
    }
    // radial spokes round the tell point
    const tellOn = state === 'tell';
    for (let k = 0; k < N_SPOKE; k++) {
      const i = N_CRACK + k;
      if (!tellOn) { cracks.setMatrixAt(i, zeroM); continue; }
      const u = Math.min(1, st / tellS);
      const a = (k / N_SPOKE) * Math.PI * 2 + noise1(k * 3.1, 2) * 0.25;
      const len = (2 + 3.2 * u) * (0.7 + 0.3 * noise1(k * 1.7, 4)), r = 2.2 + len * 0.5;
      const x = target.x + Math.sin(a) * r, z = target.z + Math.cos(a) * r;
      q4.setFromAxisAngle(ax.set(0, 1, 0), a);
      m4.compose(p3.set(x, ctx.level.groundY(x, z) + 0.07, z), q4, s3.set(1.4 + u, 1, len));
      cracks.setMatrixAt(i, m4);
      const g = (cancelled ? 0.35 : 1) * (0.6 + 0.8 * u) * hk * (0.8 + 0.2 * Math.sin(clock * 23 + k * 2));
      cracks.setColorAt(i, col.setRGB(g, g, g));
    }
    cracks.instanceMatrix.needsUpdate = true;
    if (cracks.instanceColor) cracks.instanceColor.needsUpdate = true;
  }

  // ---- debris --------------------------------------------------------------------------------------------------
  function spawnDebris(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, hex: number): void {
    let i = debrisNext;
    // never recycle settled dead rock
    for (let n = 0; n < N_DEBRIS && dKind[i] === 3; n++) i = (i + 1) % N_DEBRIS;
    debrisNext = (i + 1) % N_DEBRIS;
    dKind[i] = kind;
    dP[i * 3] = x; dP[i * 3 + 1] = y; dP[i * 3 + 2] = z;
    dV[i * 3] = vx; dV[i * 3 + 1] = vy; dV[i * 3 + 2] = vz;
    ax.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize();
    dAx[i * 3] = ax.x; dAx[i * 3 + 1] = ax.y; dAx[i * 3 + 2] = ax.z;
    dAng[i] = rng.range(0, 6.28); dSpin[i] = rng.range(-5, 5);
    dS[i * 3] = size * rng.range(0.8, 1.3); dS[i * 3 + 1] = size * rng.range(0.6, 1.0); dS[i * 3 + 2] = size * rng.range(0.8, 1.4);
    dLife[i] = kind === 1 ? rng.range(3.5, 5.5) : 0;
    debris.setColorAt(i, col.setHex(hex));
    if (debris.instanceColor) debris.instanceColor.needsUpdate = true;
  }
  function updateDebris(dt: number): void {
    let any = false;
    for (let i = 0; i < N_DEBRIS; i++) {
      const k = dKind[i];
      if (k === 0 || k === 3) continue;
      any = true;
      const i3 = i * 3;
      let sink = 0;
      if (k === 1) {
        dLife[i] -= dt;
        if (dLife[i] <= 0) { dKind[i] = 0; debris.setMatrixAt(i, zeroM); continue; }
        if (dLife[i] < 1.2) sink = (1.2 - dLife[i]) * 1.2;
      }
      dV[i3 + 1] -= 22 * dt;
      dP[i3] += dV[i3] * dt; dP[i3 + 1] += dV[i3 + 1] * dt; dP[i3 + 2] += dV[i3 + 2] * dt;
      dAng[i] += dSpin[i] * dt;
      const g = ctx.level.groundY(dP[i3], dP[i3 + 2]) + dS[i3 + 1] * 0.32 - sink;
      if (dP[i3 + 1] < g) {
        dP[i3 + 1] = g;
        if (dV[i3 + 1] < 0) dV[i3 + 1] *= -0.25;
        dV[i3] *= 0.55; dV[i3 + 2] *= 0.55; dSpin[i] *= 0.5;
        if (k === 2 && Math.abs(dV[i3 + 1]) < 1.2 && Math.hypot(dV[i3], dV[i3 + 2]) < 0.6) dKind[i] = 3;
      }
      q4.setFromAxisAngle(ax.set(dAx[i3], dAx[i3 + 1], dAx[i3 + 2]), dAng[i]);
      m4.compose(p3.set(dP[i3], dP[i3 + 1], dP[i3 + 2]), q4, s3.set(dS[i3], dS[i3 + 1], dS[i3 + 2]));
      debris.setMatrixAt(i, m4);
    }
    if (any) debris.instanceMatrix.needsUpdate = true;
    // integrator round 3 (TEEN budget): draw only up to the last chunk in use (all 200 were drawn, with shadows)
    if (TEEN) { let hi = -1; for (let i = N_DEBRIS - 1; i >= 0; i--) if (dKind[i] !== 0) { hi = i; break; } debris.count = hi + 1; }
  }

  // ---- death -----------------------------------------------------------------------------------------------------
  const SLAGC = [0x2a2622, 0x332f2b, 0x3b3631, 0x24201d, 0x45403a], STEELC = [0x4a4e54, 0x55514c, 0x3e4248];
  function deadUpdate(dt: number): void {
    deadT += dt;
    mound.visible = false; bulge.visible = false;
    if (!crumbled) {
      // the glow drains from the cracks, the core cracks and gutters, the body sags
      const drain = Math.max(0, 1 - deadT / DEAD_DRAIN);
      setGlow(drain, 0);
      const flick = deadT < DEAD_DRAIN ? (Math.sin(deadT * 47) > 0.2 ? 1 : 0.25) : 0;
      rig.coreMat.color.copy(G.core).multiplyScalar(0.15 + 0.9 * drain * flick);
      rig.coreMesh.scale.setScalar(1 - 0.25 * Math.min(1, deadT / DEAD_DRAIN) + 0.06 * Math.sin(deadT * 31));
      rig.coreMesh.rotation.y += dt * 4;
      rig.shaftMat.opacity = 0.5 * drain * flick;
      rig.light.intensity = 100 * drain * flick;
      rig.pose.position.y = -0.6 * Math.min(1, deadT / DEAD_CRUMBLE) + 0.05 * Math.sin(deadT * 40) * drain;
      rig.pose.rotation.z = 0.04 * Math.sin(deadT * 23) * drain;
      for (let i = 0; i < rig.ridge.length; i++) rig.ridge[i].rotation.z = 0.08 * Math.sin(deadT * 19 + i * 2) * (1 - drain);
      if (deadT >= DEAD_CRUMBLE) crumble();
    }
    for (let i = 0; i < N_SPOKE; i++) cracks.setMatrixAt(N_CRACK + i, zeroM);
  }
  /** horde (R15): the dead body stays as a dark cooled wreck (one merged mesh, solid cover); a few chunks fall off */
  function crumble(): void {
    crumbled = true;
    root.updateMatrixWorld(true);
    const mw = rig.pose.matrixWorld;
    for (let i = 0; i < rig.chunkSeeds.length; i += 4) {
      tmp.copy(rig.chunkSeeds[i]).applyMatrix4(mw);
      tmp2.set(tmp.x - pos.x, 0, tmp.z - pos.z);
      const L = tmp2.length() || 1;
      const out = rng.range(1, 4) / L;
      const steel = i % 9 === 4;
      spawnDebris(1, tmp.x, tmp.y, tmp.z, tmp2.x * out, rng.range(0, 5), tmp2.z * out,
        steel ? rng.range(0.8, 1.4) : rng.range(1.4, 2.6), steel ? STEELC[i % 3] : SLAGC[i % 5]);
    }
    shared.addWreck(bakeWreck(rig, root), root, modelOn ? rig.hideMat.map : null);
    rig.pose.visible = false;
    rig.light.intensity = 0;
    spawned = false;
  }

  // ---- pose: every visual of the body per tick --------------------------------------------------------------------
  function setGlow(k: number, open: number): void {
    const hk = 0.6 + 0.9 * heatVis;
    const breath = 0.82 + 0.18 * Math.sin(clock * 1.25) + 0.05 * noise1(clock * 3, 11);
    rig.crackMat.color.copy(G.crack).multiplyScalar(k * hk * breath * (1 + 0.5 * open));
    rig.slitMat.color.copy(G.slit).multiplyScalar(k * (0.75 + 0.6 * heatVis) * (0.9 + 0.1 * Math.sin(clock * 2.1)));
    if (rig.glbEmissive) { if (kind === 'ridgeback') rig.glbEmissive.setScalar(1.1 * k * hk * breath); else rig.glbEmissive.copy(emitC).multiplyScalar(1.25 * k * hk * breath); }
  }
  function pose(dt: number): void {
    heatVis += (api.heat / 100 - heatVis) * Math.min(1, dt * 2);
    const ground = ctx.level.groundY(pos.x, pos.z);
    let up = 0, pitch = 0, roll = 0, lift = 0, bob = 0;
    const P = rig.pose;
    switch (state) {
      case 'breach': {
        const u = st;
        if (u < 0.55) { const e = 1 - Math.pow(1 - u / 0.55, 3); up = 1; lift = RIDGEBACK.under * S * (1 - e) + 1.8 * e; pitch = -0.55 * (1 - e) - 0.12; }
        else { const v = Math.min(1, (u - 0.55) / 0.45); up = 1; lift = 1.8 * (1 - v * v) - 0.35 * Math.sin(Math.min(1, v * 1.3) * Math.PI) * (v > 0.6 ? 1 : 0); pitch = -0.12 * (1 - v); }
        break;
      }
      case 'dive': {
        const u = Math.min(1, st / diveDur);
        up = 1; pitch = 0.42 * Math.min(1, u * 3); lift = RIDGEBACK.under * 1.15 * u * u;
        break;
      }
      case 'surface': case 'slam': up = 1; break;
      default: up = 0;
    }
    // breathing weight shift, slow
    bob = 0.12 * Math.sin(clock * 0.9) + 0.05 * Math.sin(clock * 2.3 + 1);
    // ridge slam: lift the plates and rattle (tell), lean away, then roll and slam toward the target side
    let ridgeUp = 0, rattle = 0;
    if (state === 'slam') {
      const u = Math.min(1, st / windS);
      ridgeUp = Math.min(1, u * 1.6);
      rattle = 0.5 + 0.5 * u;
      roll = slamSide * 0.16 * Math.sin(Math.min(1, u * 1.25) * Math.PI * 0.5);
      if (u > 0.85) roll = slamSide * 0.16 - slamSide * 0.7 * ((u - 0.85) / 0.15);
    } else if (slamAfter < 1.6) {
      const v = slamAfter / 1.6;
      roll = -slamSide * 0.54 * Math.pow(1 - v, 2) * (v < 0.08 ? 1 : 1 + 0.15 * Math.sin(v * 30) * (1 - v));
      ridgeUp = Math.max(0, 1 - v * 2.5);
    }
    // stagger: flinch (nose up, shudder), plates clatter down
    if (staggerT > 0) {
      const v = staggerT / RIDGEBACK.stagger;
      pitch -= 0.14 * v * v;
      roll += 0.07 * Math.sin(clock * 37) * v;
      rattle = Math.max(rattle, v);
      ridgeUp *= 1 - v;
    }
    // pinned: thrash in the jaw
    const pinned = pinT > 0 && (state === 'surface' || state === 'slam');
    if (pinned) { roll += 0.12 * Math.sin(clock * 8.5) + 0.05 * Math.sin(clock * 13); pitch += 0.05 * Math.sin(clock * 6.1); }
    if (state === 'surface') pitch += 0.09 * feedAmt;
    // R12 topple: rolls onto its side (belly and core up), legs kick; R14 flinch toward the hit side
    toppleAnim += ((toppleT > 0 ? 1 : 0) - toppleAnim) * Math.min(1, dt * (toppleT > 0 ? 3.2 : 1.6));
    if (toppleAnim > 0.001) { roll += toppleSide * 1.62 * toppleAnim; walkAmt = Math.max(walkAmt, toppleAnim); }
    roll += flinchRoll;
    // chimera owner: thrown by CHIMERA: up on an arc, rolling over toward the side it will land on
    let tossLift = 0;
    if (tossT > 0) { const u = 1 - tossT / Math.max(0.01, tossDur); tossLift = 7 * Math.sin(Math.PI * u); roll += tossSide * 1.4 * u; pitch -= 0.25 * Math.sin(Math.PI * u); walkAmt = 1; }

    root.visible = up > 0;
    root.position.set(pos.x, ground + (up > 0 ? lift + tossLift : RIDGEBACK.under), pos.z);
    root.rotation.y = api.yaw;
    P.rotation.set(pitch, flinchYaw, roll);
    P.position.y = bob * (up > 0 && state !== 'breach' && state !== 'dive' ? 1 : 0) + Math.max(0, 6.6 * Math.abs(Math.sin(roll)) - 1.6);
    if (liftK) P.position.y += liftK; // round 6: long legs (round 7: not for a kind's own model)
    if (atk === 'pound' && atkDur > 0) { const u = 1 - atkT / atkDur; P.rotation.x -= 0.3 * Math.sin(Math.min(1, u * 1.2) * Math.PI * 0.5); P.position.y += 2.2 * u * u; }
    if (poundAfter < 0.9) { const v = poundAfter / 0.9; P.rotation.x += 0.1 * (1 - v) * (1 - v); P.rotation.z += 0.05 * Math.sin(clock * 41) * (1 - v); }
    if (dashPh === 2) P.position.y += 0.25 * Math.sin(clock * 9);
    // ridge sections
    for (let i = 0; i < rig.ridge.length; i++) {
      const r = rig.ridge[i], pv = curRidge[i];
      const settle = 0.015 * noise1(clock * 0.35 + i * 7, 31 + i);
      const lev = i === liftI && liftT > 0 ? Math.min(1, liftT * 2) : 0;
      // round 7: a kind model's fins / crystals / shell plates are cut from one welded hide: they rise less (bigger gaps show)
      r.position.y = pv[1] + (ridgeUp * (1.6 + 0.4 * i) + lev * 2.4) * (modelOn ? 0.35 : 1) + rattle * 0.12 * Math.sin(clock * 41 + i * 2.3);
      r.rotation.set(ridgeUp * (i === 0 ? -0.12 : i === 2 ? 0.12 : 0) + settle, 0, rattle * 0.07 * Math.sin(clock * 33 + i * 1.9) + settle);
    }
    // legs: slow walk cycle on the spade legs, braced in the slam, flailing when pinned
    walkPhase += dt * (0.9 + 1.6 * walkAmt * K.gait);
    for (let i = 0; i < rig.legs.length; i++) {
      const L = rig.legs[i];
      const ph = walkPhase * Math.PI + (i === 0 || i === 3 ? 0 : Math.PI);
      const w = walkAmt * 0.32 * Math.sin(ph), flail = pinned ? 0.35 * Math.sin(clock * 9 + i * 1.7) : 0;
      L.rotation.set(w + flail + (state === 'breach' ? -0.5 * Math.max(0, 1 - st) : 0), 0, (i % 2 ? -1 : 1) * (state === 'slam' ? 0.1 : 0));
      L.position.y = curLeg[i][1] + Math.max(0, Math.cos(ph)) * 0.35 * walkAmt;
    }
    // head: dips to feed, rises in the breach, digs in the dive; tail sways
    liftT = Math.max(0, liftT - dt); headKnock *= Math.exp(-dt * 1.4);
    rig.head.rotation.set(feedAmt * (0.22 + 0.1 * Math.sin(clock * 2.6)) + (state === 'dive' ? 0.2 : 0) + (pinned ? 0.1 * Math.sin(clock * 7) : 0), 0.04 * Math.sin(clock * 0.7) + headKnock, -headKnock * 0.4);
    // A2 tail sweep: cocks away from the victim in the wind-up, then lashes through toward it
    sweepAnim = Math.max(0, sweepAnim - dt * 1.6);
    const cock = sweepT > 0 ? -sweepSide * 0.5 * Math.min(1, 1 - sweepT / (RIDGEBACK.sweepWind * tune.tells) + 0.2) : 0;
    const lash = sweepAnim > 0 ? sweepSide * 1.0 * Math.sin(sweepAnim * Math.PI) : 0;
    rig.tail.rotation.set(0.04 * Math.sin(clock * 0.8), 0.1 * Math.sin(clock * 0.55) + (pinned ? 0.3 * Math.sin(clock * 6) : 0) + cock + lash, 0);
    if (throwT > 0) rig.head.rotation.x -= 0.35 * (1 - throwT / (RIDGEBACK.throwWind * tune.tells));
    if (atk === 'spit' && atkDur > 0) rig.head.rotation.x -= 0.45 * (1 - atkT / atkDur);
    if (atk === 'swipe' && atkDur > 0) rig.head.rotation.y -= sweepSide * 0.4 * (1 - atkT / atkDur);
    // core: petals part and the glow pours out
    coreAnim += ((core > 0 ? 1 : 0) - coreAnim) * Math.min(1, dt * (core > 0 ? 5 : 2.5));
    const o = coreAnim;
    for (let i = 0; i < rig.petals.length; i++) rig.petals[i].rotation.x = -o * (1.85 + 0.05 * Math.sin(clock * 6 + i));
    const pulse = 0.85 + 0.15 * Math.sin(clock * 7.3);
    rig.coreMat.color.copy(G.core).multiplyScalar((0.35 + 0.95 * o) * pulse * (0.8 + 0.5 * heatVis));
    rig.coreMesh.scale.setScalar(0.85 + 0.25 * o * pulse);
    rig.shaftMat.opacity = 0.15 * o * pulse;
    rig.shaft.visible = o > 0.02;
    rig.shaft.scale.set(0.6 + 0.4 * o, 0.3 + 0.7 * o, 0.6 + 0.4 * o);
    rig.light.intensity = (8 + 140 * o) * pulse * (up > 0 ? 1 : 0);
    setGlow(staggerT > 0 ? 0.6 + 0.4 * Math.abs(Math.sin(clock * 25)) : 1, o);

    // ground: travelling mound while burrowed, bulge in the tell
    const burrowVis = state === 'burrow';
    mound.visible = burrowVis;
    if (burrowVis) {
      mound.position.set(pos.x, ground - 0.9 + 0.15 * Math.sin(clock * 5), pos.z);
      mound.rotation.set(0.04 * Math.sin(clock * 3), api.yaw, 0.04 * Math.cos(clock * 2.6));
      mound.scale.set(0.95 * S, (0.75 + 0.1 * Math.sin(clock * 4)) * S, 1.5 * S);
      if (mode !== 'build') emitTremor(dt);
    }
    bulge.visible = state === 'tell';
    if (bulge.visible) {
      const u = Math.min(1, st / tellS), jit = 0.12 * Math.sin(clock * 29) * u;
      bulge.position.set(target.x + jit, ctx.level.groundY(target.x, target.z) - 1.4 + 1.9 * u, target.z - jit);
      bulge.scale.set((1.0 + 0.6 * u) * S, (0.5 + 1.1 * u) * S, (1.0 + 0.6 * u) * S);
      bulge.rotation.set(0, clock * 0.05, 0);
    }
  }

  /** dev only (play-ember.html, tests): force a pose without running the cycle */
  (api as unknown as { debug: unknown }).debug = {
    rig,
    force(s: EmberState, t: number, o: { core?: number; heat?: number; side?: number; stagger?: number; pin?: number; after?: number; feed?: number; walk?: number; phase?: number; sweep?: number; pound?: number } = {}) {
      state = s; st = t; core = o.core ?? 0; coreAnim = core > 0 ? 1 : 0; api.heat = o.heat ?? 0; heatVis = api.heat / 100;
      slamSide = o.side ?? 1; staggerT = o.stagger ?? 0; pinT = o.pin ?? 0; slamAfter = o.after ?? 99; feedAmt = o.feed ?? 0; walkAmt = o.walk ?? 0;
      // round 7 (viewer): the walk cycle's phase, a tail sweep / claw swipe mid-lash (0..1), a pound wind-up (0..1)
      if (o.phase !== undefined) walkPhase = o.phase;
      sweepSide = o.side ?? 1; sweepAnim = o.sweep ?? 0;
      if (o.pound !== undefined) { atk = 'pound'; atkDur = 1; atkT = 1 - o.pound; } else if (atk === 'pound') { atk = ''; atkT = 0; }
      if (s === 'tell') target.set(pos.x, 0, pos.z);
      pose(0); updateCracks(0);
    },
    trail(n: number) { for (let i = 0; i < n; i++) { pos.z += 1.4; dropCrack(); updateCracks(0.12); } updateCracks(0); },
    step(dt: number, n: number) { for (let i = 0; i < n; i++) api.update(dt, 0); },
    tris: rig.tris,
  };

  api.reset();
  return api;
}
