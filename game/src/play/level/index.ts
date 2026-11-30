/**
 * The place (level owner): the Saltmere old quarter at night. Terrain, deck, trench ring, rail yard and wagons, ruins
 * and skyline, street furniture, sky, moonlight with a shadow box that follows the action, work lamps and searchlights,
 * fog, ash, the falling streak, ground queries and reactions (slam: wagons hop or are thrown, lamps shiver; breach
 * craters in a small pool).
 * R2 (28 Nov): the build site circle (centre + site_radius from the baked plan header) stays flat at deck height with
 * nothing taller than 0.3 m in it; the trench line is pushed out so the cut and the berm stay outside it.
 * Contract: createLevel(ctx): LevelLike (src/play/types.ts). Deterministic, no per-frame allocations in update.
 */
import * as THREE from 'three';
import { hash01 } from '../../core/rng';
import { LEVEL, TRENCH_SIDES, type LevelLike, type LevelSolid, type PlayCtx, type TrenchSegment, type TrenchSide, type Wagon } from '../types';
import { buildAsh, buildDaySky, buildSearchlights, buildSkyDome, buildStreak, DAY_HAZE, MOON_DIR, SUN_DIR } from './sky';
import { buildProps } from './props';
import { buildSea } from './harbour';
import { TEEN } from '../cast';
import { baseHeight, buildDeck, buildGround, buildPuddles, buildTrenchRing, CANYON, configureRing, dugAt, HALF_SEG, profileY, RING_IN, RING_OUT, ringHit, ringSideFast, TL } from './terrain';
import { buildCanyonWater, CANYON_DAY, CANYON_ENV_FLOOR, CANYON_HAZE, CANYON_SKY, CANYON_SUN } from './canyon';

const FOG = 0x1a2438;
/** Daytime harbour (teen cast). Exposure for the post chain's Neutral tone mapping (renderer.toneMappingExposure,
 *  read by src/fx/post.ts every frame); the military cast keeps the night and exposure 1. */
const HARBOUR_DAY = { exposure: 0.92, fogNear: 220, fogFar: 1500, hemiSky: 0xd2e6ff, hemiGround: 0xa39478, hemi: 1.05, sun: 0xfff0da, sunI: 3.1, env: 0.55 };
/** round 6: the Sunny Canyon stage (TEEN, `?stage=canyon`) has its own sun, haze and grade (level/canyon.ts) */
const DAY = CANYON ? CANYON_DAY : HARBOUR_DAY;
const HAZE = CANYON ? CANYON_HAZE : DAY_HAZE;
const KEY_DIR = TEEN ? (CANYON ? CANYON_SUN : SUN_DIR) : MOON_DIR;

export function createLevel(ctx: PlayCtx): LevelLike {
  // ---------------------------------------------------------------- the build site circle (R2) and the trench line
  const site = ctx.planInfo?.site ?? { centre: [0, 0, 0], radius: 46.8 };
  const siteR = Math.max(10, site.radius || 46.8);
  const siteX = site.centre?.[0] ?? 0, siteZ = site.centre?.[2] ?? 0;
  // the cut starts 2.6 m inside the line; keep it 1 m clear of the circle, and the ring's outer edge on the 4 m grid
  let line = Math.max(LEVEL.trenchLine, siteR + Math.hypot(siteX, siteZ) + 3.6);
  line = Math.ceil((line + 8) / 4) * 4 - 8;
  configureRing(line);

  const group = new THREE.Group();
  group.name = 'level';
  ctx.scene.add(group);
  ctx.scene.background = new THREE.Color(TEEN ? HAZE : FOG);
  ctx.scene.fog = TEEN ? new THREE.Fog(HAZE, DAY.fogNear, DAY.fogFar) : new THREE.Fog(FOG, 70, 720);
  const r = ctx.renderer;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  if (TEEN) r.toneMappingExposure = DAY.exposure;

  // ---------------------------------------------------------------- lights (night: moon + cold sky; day: sun + sky / bounce)
  const hemi = TEEN ? new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemi) : new THREE.HemisphereLight(0x6a7ca3, 0x1d2026, 1.35);
  const moon = TEEN ? new THREE.DirectionalLight(DAY.sun, DAY.sunI) : new THREE.DirectionalLight(0xbfd0ee, 2.7);
  moon.castShadow = true;
  const SH = 70;
  moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 520 });
  moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.04;
  moon.shadow.camera.updateProjectionMatrix();
  group.add(hemi, moon, moon.target);
  const focus = new THREE.Vector3();
  const placeMoon = (x: number, z: number): void => {
    const texel = (SH * 2) / 2048;
    focus.set(Math.round(x / texel) * texel, 0, Math.round(z / texel) * texel);
    moon.target.position.copy(focus);
    moon.position.copy(focus).addScaledVector(KEY_DIR, 260);
    moon.target.updateMatrixWorld();
  };
  placeMoon(0, 0);

  // ---------------------------------------------------------------- ground, deck, trench, puddles
  const ground = buildGround();
  const deck = buildDeck();
  const ring = buildTrenchRing();
  group.add(ground, deck, ring.mesh);
  if (!TEEN) group.add(buildPuddles()); // the daytime harbour is dry

  // ---------------------------------------------------------------- sky
  const sky = TEEN ? (CANYON ? buildDaySky(1, CANYON_SKY) : buildDaySky()) : buildSkyDome();
  const ash = TEEN ? null : buildAsh();
  const streak = TEEN ? null : buildStreak();
  group.add(sky.mesh);
  if (ash && streak) group.add(ash.points, streak.mesh);
  const sea = TEEN && !CANYON ? buildSea() : null;
  if (sea) group.add(sea.mesh);
  const water = CANYON ? buildCanyonWater() : null;
  if (water) group.add(water.group);
  // daytime environment: the day sky (dim sun disc) over a pale ground, so shadow sides pick up sky blue, not black
  if (TEEN) try {
    const envScene = new THREE.Scene();
    const skyCopy = (CANYON ? buildDaySky(0.12, CANYON_SKY) : buildDaySky(0.12)).mesh;
    skyCopy.scale.setScalar(0.1); skyCopy.updateMatrix();
    envScene.add(skyCopy);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(140, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(CANYON ? CANYON_ENV_FLOOR : 0x8a8579) }));
    floor.position.y = -6; envScene.add(floor);
    const pm = new THREE.PMREMGenerator(r);
    ctx.scene.environment = pm.fromScene(envScene, 0, 0.1, 400).texture;
    pm.dispose(); floor.geometry.dispose(); (floor.material as THREE.Material).dispose();
    ctx.scene.environmentIntensity = DAY.env;
  } catch { /* no environment map: the level still renders */ }
  // a night environment map from the sky (once, at load) so wet concrete and puddles pick up the moon and the sky
  else try {
    const envScene = new THREE.Scene();
    const skyCopy = new THREE.Mesh(sky.mesh.geometry, sky.mesh.material);
    skyCopy.scale.setScalar(0.1);
    envScene.add(skyCopy);
    const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3.1, 3.3) });
    const lampGeo = new THREE.SphereGeometry(1.2, 8, 6);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2, b = new THREE.Mesh(lampGeo, lampMat);
      b.position.set(Math.sin(a) * 60, 10, Math.cos(a) * 60);
      envScene.add(b);
    }
    const pm = new THREE.PMREMGenerator(r);
    ctx.scene.environment = pm.fromScene(envScene, 0, 0.1, 400).texture;
    pm.dispose(); lampGeo.dispose(); lampMat.dispose();
    ctx.scene.environmentIntensity = 0.55;
  } catch { /* no environment map: the level still renders */ }

  // ---------------------------------------------------------------- props
  const props = buildProps({ siteR: siteR + Math.hypot(siteX, siteZ) });
  for (const m of props.statics) { m.matrixAutoUpdate = false; m.updateMatrix(); group.add(m); }
  for (const m of props.instanced) { m.matrixAutoUpdate = false; m.updateMatrix(); group.add(m); }
  group.add(props.poles, props.glows);
  const search = TEEN ? null : buildSearchlights(props.searchBases);
  if (search) group.add(search.group);
  // pale work lamps at the ring corners (real spot lights, no shadows)
  for (const [x, y, z, ax, az] of props.workLights) {
    // fixer 2: 40 % dimmer with a softer, wider falloff (the pools clipped to white with bloom, brighter than the Ember)
    const s = new THREE.SpotLight(0xdde6f2, 190, 140, 0.8, 0.95, 1.2);
    s.position.set(x, y + baseHeight(x, z), z);
    s.target.position.set(ax, 0, az);
    group.add(s, s.target);
  }

  // lamps (instanced posts + glow heads): base matrices, and a shiver after a slam
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), E = new THREE.Euler(), HEAD = new THREE.Vector3();
  const lampN = props.lampCount;
  const shiver = new Float32Array(lampN), shAx = new Float32Array(lampN), shAz = new Float32Array(lampN);
  const writeLamp = (i: number, tx: number, tz: number): void => {
    const l = props.lampBase[i];
    E.set(tx, Math.atan2(-l.x, -l.z), tz, 'XYZ');
    Q.setFromEuler(E);
    M.compose(P.set(l.x, l.y, l.z), Q, S.set(l.s, l.s, l.s));
    props.poles.setMatrixAt(i, M);
    HEAD.set(0, 7.72, 1.4).multiplyScalar(l.s).applyQuaternion(Q);
    M.compose(P.set(l.x + HEAD.x, l.y + HEAD.y, l.z + HEAD.z), Q, S.set(0.55 * l.s, 0.3 * l.s, 0.9 * l.s));
    props.glows.setMatrixAt(i, M);
  };
  for (let i = 0; i < lampN; i++) writeLamp(i, 0, 0);
  props.poles.instanceMatrix.needsUpdate = true; props.glows.instanceMatrix.needsUpdate = true;

  // ---------------------------------------------------------------- trench
  const trench: TrenchSegment[] = [];
  const sidePos: Record<TrenchSide, [number, number]> = { N: [0, TL], E: [TL, 0], S: [0, -TL], W: [-TL, 0] };
  for (const side of TRENCH_SIDES) {
    const [x, z] = sidePos[side];
    trench.push({ side, pos: new THREE.Vector3(x, 0, z), progress: 0, done: false });
  }
  const prog = [0, 0, 0, 0];
  const syncTrench = (): void => {
    for (let i = 0; i < 4; i++) prog[i] = trench[i].progress;
    ring.progress.set(prog[0], prog[1], prog[2], prog[3]);
  };

  // ---------------------------------------------------------------- solids (steering): props, wagons, berm
  const solids: LevelSolid[] = props.solids.slice();
  const BERM_STEP = 6, bermStart = solids.length;
  const bermA: number[] = [];
  for (let s = 0; s < 4; s++) for (let a = -HALF_SEG + 3; a <= HALF_SEG - 3; a += BERM_STEP) {
    const d = TL + 4.6, [nx, nz, ax, az] = [[0, 1, 1, 0], [1, 0, 0, 1], [0, -1, 1, 0], [-1, 0, 0, 1]][s];
    solids.push({ x: nx * d + ax * a, z: nz * d + az * a, r: 3.4, h: 1.6, kind: 'berm', active: false });
    bermA.push(a);
  }
  const bermCount = bermA.length;
  const syncBerm = (): void => {
    for (let k = 0; k < bermCount; k++) {
      const s = Math.floor(k / (bermCount / 4));
      solids[bermStart + k].active = dugAt(bermA[k], prog[s]) > 0.5;
    }
  };

  // ---------------------------------------------------------------- wagons
  interface WagonSim { vx: number; vy: number; vz: number; spin: number; roll: number; air: boolean; sink: number; s0: number; s1: number }
  const wagons: Wagon[] = [];
  const wsim: WagonSim[] = [];
  props.wagonSpots.forEach((sp, i) => {
    const obj = props.wagonMeshes[i];
    obj.position.set(sp.x, baseHeight(sp.x, sp.z), sp.z);
    obj.rotation.set(0, sp.yaw, 0);
    group.add(obj);
    wagons.push({ pos: new THREE.Vector3(sp.x, 0, sp.z), yaw: sp.yaw, alive: true, obj });
    const s0 = solids.length;
    solids.push({ x: sp.x, z: sp.z, r: 3.6, h: 4.7, kind: 'wagon', active: true }, { x: sp.x, z: sp.z, r: 3.6, h: 4.7, kind: 'wagon', active: true });
    wsim.push({ vx: 0, vy: 0, vz: 0, spin: 0, roll: 0, air: false, sink: 0, s0, s1: s0 + 1 });
  });
  const syncWagonSolids = (i: number): void => {
    const w = wagons[i], ws = wsim[i];
    const fx = Math.sin(w.yaw) * 3.4, fz = Math.cos(w.yaw) * 3.4;
    const a = solids[ws.s0], b = solids[ws.s1];
    a.x = w.pos.x + fx; a.z = w.pos.z + fz; b.x = w.pos.x - fx; b.z = w.pos.z - fz;
    a.active = b.active = w.alive;
  };
  wagons.forEach((_, i) => syncWagonSolids(i));

  // ---------------------------------------------------------------- crater decals (pool of 8)
  const POOL = 8;
  const craterTex = (() => {
    const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const g = cv.getContext('2d')!;
    const gr = g.createRadialGradient(N / 2, N / 2, 4, N / 2, N / 2, N / 2);
    gr.addColorStop(0, 'rgba(8,8,9,1)'); gr.addColorStop(0.45, 'rgba(18,17,16,0.95)'); gr.addColorStop(0.62, 'rgba(40,38,35,0.75)'); gr.addColorStop(1, 'rgba(30,30,30,0)');
    g.fillStyle = gr; g.fillRect(0, 0, N, N);
    g.strokeStyle = 'rgba(6,6,6,0.9)';
    for (let i = 0; i < 14; i++) {
      let a = hash01(i, 51) * Math.PI * 2, rr = N * 0.2, x = N / 2 + Math.cos(a) * rr, y = N / 2 + Math.sin(a) * rr;
      g.lineWidth = 3; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 7; k++) { a += (hash01(i * 13 + k, 52) - 0.5) * 0.8; rr += N * 0.04; x = N / 2 + Math.cos(a) * rr; y = N / 2 + Math.sin(a) * rr; g.lineWidth = 3 - k * 0.35; g.lineTo(x, y); }
      g.stroke();
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const decalGeo = new THREE.PlaneGeometry(1, 1); decalGeo.rotateX(-Math.PI / 2);
  const craters = new THREE.InstancedMesh(decalGeo, new THREE.MeshStandardMaterial({ map: craterTex, transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), POOL);
  // the breach glow in the cracks cools over 10 s (orange: the Ember's own breach glow)
  const glowTex = (() => {
    const N = 128, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const g = cv.getContext('2d')!;
    g.strokeStyle = '#fff'; g.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      let a = hash01(i, 51) * Math.PI * 2, rr = N * 0.2, x = N / 2 + Math.cos(a) * rr, y = N / 2 + Math.sin(a) * rr;
      g.lineWidth = 2; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 7; k++) { a += (hash01(i * 13 + k, 52) - 0.5) * 0.8; rr += N * 0.04; x = N / 2 + Math.cos(a) * rr; y = N / 2 + Math.sin(a) * rr; g.lineTo(x, y); }
      g.stroke();
    }
    const gr = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N * 0.24); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, N, N);
    return new THREE.CanvasTexture(cv);
  })();
  const craterGlow = new THREE.InstancedMesh(decalGeo, new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true }), POOL);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const glowLife = new Float32Array(POOL), craterMat: THREE.Matrix4[] = [];
  const BLACK = new THREE.Color(0, 0, 0), GLOW = new THREE.Color(0xff6a1a), GC = new THREE.Color();
  for (let i = 0; i < POOL; i++) { craters.setMatrixAt(i, hidden); craterGlow.setMatrixAt(i, hidden); craterGlow.setColorAt(i, BLACK); craterMat.push(new THREE.Matrix4()); }
  craters.name = 'craters'; craterGlow.name = 'crater-glow'; craters.receiveShadow = true;
  craters.frustumCulled = false; craterGlow.frustumCulled = false;
  group.add(craters, craterGlow);
  let nextCrater = 0;
  const N0 = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0);

  // ---------------------------------------------------------------- queries
  const groundAt = (x: number, z: number): number => {
    if (ringSideFast(x, z)) return profileY(ringHit.d) * dugAt(ringHit.a, prog[ringHit.side]);
    if (Math.max(Math.abs(x), Math.abs(z)) < RING_IN) return 0;
    return baseHeight(x, z);
  };
  const insideSite = (x: number, z: number, pad: number): boolean => Math.hypot(x - siteX, z - siteZ) < siteR + pad;

  const shock = (at: THREE.Vector3, power: number, crater: boolean): void => {
    // wagons: hop near, thrown when very close to a breach
    for (let i = 0; i < wagons.length; i++) {
      const w = wagons[i], ws = wsim[i];
      if (!w.alive || power < 0.3) continue;
      const dx = w.pos.x - at.x, dz = w.pos.z - at.z, d = Math.hypot(dx, dz) || 1;
      const reach = 16 + 22 * power;
      if (d > reach) continue;
      const k = (1 - d / reach) * power;
      const throwIt = crater && d < 18;
      ws.vy = Math.max(ws.vy, throwIt ? 7 + 6 * k : 2 + 4 * k);
      const hv = throwIt ? 6 + 8 * k : 0.6 * k;
      ws.vx += (dx / d) * hv; ws.vz += (dz / d) * hv;
      ws.spin += (hash01(i + Math.floor(at.x * 7), 61) - 0.5) * (throwIt ? 1.6 : 0.3);
      ws.roll = (throwIt ? 0.9 : 0.15) * k * (hash01(i, 62) < 0.5 ? -1 : 1);
      ws.air = true;
    }
    // lamps shiver
    for (let i = 0; i < lampN; i++) {
      const l = props.lampBase[i];
      const dx = l.x - at.x, dz = l.z - at.z, d = Math.hypot(dx, dz) || 1, reach = 40 + 60 * power;
      if (d > reach) continue;
      const k = (1 - d / reach) * power;
      if (k * 0.09 > shiver[i]) { shiver[i] = k * 0.09; shAx[i] = dz / d; shAz[i] = -dx / d; }
    }
    if (crater) {
      const i = nextCrater; nextCrater = (nextCrater + 1) % POOL;
      const size = 16 + 10 * Math.min(1, power);
      const y = groundAt(at.x, at.z);
      const e = 1.5;
      N0.set(groundAt(at.x - e, at.z) - groundAt(at.x + e, at.z), 2 * e, groundAt(at.x, at.z - e) - groundAt(at.x, at.z + e)).normalize();
      Q.setFromUnitVectors(UPV, N0);
      const yawQ = new THREE.Quaternion(); // event path, not per frame
      yawQ.setFromAxisAngle(UPV, hash01(i + Math.floor(at.z * 3), 63) * 6.28);
      Q.multiply(yawQ);
      craterMat[i].compose(P.set(at.x, y + 0.06, at.z), Q, S.set(size, 1, size));
      craters.setMatrixAt(i, craterMat[i]); craters.instanceMatrix.needsUpdate = true;
      craterGlow.setMatrixAt(i, craterMat[i]); craterGlow.instanceMatrix.needsUpdate = true;
      glowLife[i] = 1;
    }
  };
  ctx.events.on('ember.breach', (e) => shock(e.at, 1, true));
  ctx.events.on('ember.slam', (e) => shock(e.at, 0.75, false));
  ctx.events.on('ember.tremor', (e) => shock(e.at, 0.12, false));

  // ---------------------------------------------------------------- per tick
  const camFwd = new THREE.Vector3();
  let digEmit: Record<TrenchSide, number> = { N: 0, E: 0, S: 0, W: 0 };
  const level: LevelLike = {
    group,
    get trenchLine() { return TL; },
    siteClear: { x: siteX, z: siteZ, r: siteR },
    solids,
    solidsNear(x, z, range, out) {
      out.length = 0;
      for (let i = 0; i < solids.length; i++) {
        const s = solids[i];
        if (!s.active) continue;
        const dx = s.x - x, dz = s.z - z, rr = range + s.r;
        if (dx * dx + dz * dz <= rr * rr) out.push(s);
      }
      return out.length;
    },
    slam(at, power, crater = false) { shock(at, power, crater); },
    groundY: groundAt,
    isHard(x, z) {
      const ax = Math.abs(x), az = Math.abs(z);
      if (ax <= LEVEL.deckHalf && az <= LEVEL.deckHalf) return true;
      return level.trenchDone === 4 && ax < TL && az < TL;
    },
    clampToArena(p) {
      const h = LEVEL.arenaHalf - 8;
      p.x = Math.max(-h, Math.min(h, p.x));
      p.z = Math.max(-h, Math.min(h, p.z));
      return p;
    },
    trench,
    get trenchDone() { let n = 0; for (const s of trench) if (s.done) n++; return n; },
    dig(side, dt) {
      const s = trench.find((x) => x.side === side)!;
      if (s.done) return 1;
      s.progress = Math.min(1, s.progress + dt / LEVEL.digSeconds);
      syncTrench(); syncBerm();
      digEmit[side] -= dt;
      if (digEmit[side] <= 0) {
        digEmit[side] = 0.25;
        // the dig front moves along the segment
        const a = -HALF_SEG + (HALF_SEG * 2 + 8) * s.progress - 2, i = trench.indexOf(s);
        const [nx, nz, ax, az] = [[0, 1, 1, 0], [1, 0, 0, 1], [0, -1, 1, 0], [-1, 0, 0, 1]][i];
        digAt.set(nx * TL + ax * Math.min(a, HALF_SEG), 0, nz * TL + az * Math.min(a, HALF_SEG));
        ctx.events.emit('trench.dig', { side, at: digAt, progress: s.progress });
      }
      if (s.progress >= 1) { s.done = true; ctx.events.emit('trench.done', { side, at: s.pos, count: level.trenchDone }); }
      return s.progress;
    },
    wagons,
    update(dt, t) {
      sky.uTime.value = t;
      if (ash) ash.uTime.value = t;
      streak?.update(t);
      search?.update(t);
      sea?.update(t);
      water?.update(t);
      // shadow box follows the action: 30 m ahead of the camera on the ground
      const cam = ctx.camera;
      cam.getWorldDirection(camFwd);
      const fl = Math.hypot(camFwd.x, camFwd.z) || 1;
      const ahead = Math.min(45, Math.max(12, cam.position.y * 1.2 + 18));
      placeMoon(cam.position.x + (camFwd.x / fl) * ahead, cam.position.z + (camFwd.z / fl) * ahead);
      // wagons
      for (let i = 0; i < wagons.length; i++) {
        const w = wagons[i], ws = wsim[i], o = w.obj;
        if (!w.alive) {
          if (o.visible) { ws.sink += dt; o.position.y -= dt * 2.2; o.rotation.z += dt * 0.3; if (ws.sink > 2.5) o.visible = false; syncWagonSolids(i); }
          continue;
        }
        if (!ws.air) continue;
        ws.vy -= 22 * dt;
        w.pos.x += ws.vx * dt; w.pos.z += ws.vz * dt;
        // R2: a thrown wagon never comes to rest in the build site: steer it outward while it flies or slides
        if (insideSite(w.pos.x, w.pos.z, 9)) {
          const dx = w.pos.x - siteX, dz = w.pos.z - siteZ, d = Math.hypot(dx, dz) || 1;
          ws.vx += (dx / d) * 40 * dt; ws.vz += (dz / d) * 40 * dt;
        }
        level.clampToArena(w.pos);
        w.yaw += ws.spin * dt;
        o.position.y += ws.vy * dt;
        const gyv = groundAt(w.pos.x, w.pos.z);
        if (o.position.y <= gyv) {
          o.position.y = gyv;
          if (ws.vy < -4) { ws.vy = -ws.vy * 0.25; ws.spin *= 0.5; ws.roll *= 0.4; }
          else {
            ws.vy = 0; ws.vx *= 0.8; ws.vz *= 0.8; ws.spin *= 0.6;
            if (Math.hypot(ws.vx, ws.vz) < 0.3 && !insideSite(w.pos.x, w.pos.z, 9)) { ws.air = false; ws.vx = ws.vz = ws.spin = 0; ws.roll = 0; }
          }
        }
        o.position.x = w.pos.x; o.position.z = w.pos.z; w.pos.y = o.position.y;
        o.rotation.set(0, w.yaw, ws.air ? ws.roll * Math.min(1, (o.position.y - gyv) * 0.5 + 0.2) : 0);
        syncWagonSolids(i);
      }
      // lamp shiver
      let dirty = false;
      for (let i = 0; i < lampN; i++) {
        if (shiver[i] <= 0) continue;
        const a = shiver[i] * Math.sin(t * 19 + i);
        writeLamp(i, shAx[i] * a, shAz[i] * a);
        shiver[i] = shiver[i] < 0.002 ? 0 : shiver[i] * Math.exp(-dt * 2.4);
        if (shiver[i] === 0) writeLamp(i, 0, 0);
        dirty = true;
      }
      if (dirty) { props.poles.instanceMatrix.needsUpdate = true; props.glows.instanceMatrix.needsUpdate = true; }
      // crater glow cools
      let gd = false;
      for (let i = 0; i < POOL; i++) {
        if (glowLife[i] <= 0) continue;
        glowLife[i] = Math.max(0, glowLife[i] - dt / 10);
        GC.copy(GLOW).multiplyScalar(2.5 * glowLife[i] * glowLife[i]);
        craterGlow.setColorAt(i, GC); gd = true;
      }
      if (gd && craterGlow.instanceColor) craterGlow.instanceColor.needsUpdate = true;
    },
    reset() {
      for (const s of trench) { s.progress = 0; s.done = false; }
      syncTrench(); syncBerm();
      props.wagonSpots.forEach((sp, i) => {
        const w = wagons[i], ws = wsim[i];
        w.alive = true; w.yaw = sp.yaw; w.pos.set(sp.x, 0, sp.z);
        w.obj.visible = true; w.obj.position.set(sp.x, baseHeight(sp.x, sp.z), sp.z); w.obj.rotation.set(0, sp.yaw, 0);
        ws.vx = ws.vy = ws.vz = ws.spin = ws.roll = ws.sink = 0; ws.air = false;
        syncWagonSolids(i);
      });
      for (let i = 0; i < POOL; i++) { craters.setMatrixAt(i, hidden); craterGlow.setMatrixAt(i, hidden); glowLife[i] = 0; }
      craters.instanceMatrix.needsUpdate = true; craterGlow.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < lampN; i++) { shiver[i] = 0; writeLamp(i, 0, 0); }
      props.poles.instanceMatrix.needsUpdate = true; props.glows.instanceMatrix.needsUpdate = true;
      digEmit = { N: 0, E: 0, S: 0, W: 0 };
      nextCrater = 0;
    },
  };
  const digAt = new THREE.Vector3();
  syncTrench();
  return level;
}

/** exported for tools and viewers: the ring numbers in use */
export function ringInfo(): { line: number; inner: number; outer: number; halfSeg: number } {
  return { line: TL, inner: RING_IN, outer: RING_OUT, halfSeg: HALF_SEG };
}
