/**
 * The harbour at dusk (implements WorldLike). Boulevard along Z with pavements, kerbs, markings, lamp posts, parked
 * cars that hop on slam(), a sea wall with bollards and chains, open animated sea, jetties with cranes, moored boats,
 * the toy-box town with its clock tower, a round plaza on a pier for the giant, sky dome, sun with a following
 * shadow frustum, hemisphere light and fog. Static scenery is merged into a handful of meshes.
 */
import * as THREE from 'three';
import { PartBuilder } from '../gfx/build';
import { RigMaterial } from '../gfx/materials';
import { Rng, noise1 } from '../core/rng';
import { clamp01, type WorldLike } from '../core/types';
import { GIANT_SPOT, LAYOUT, SKY, SUN_DIR, WC } from './layout';
import { Sky } from './sky';
import { Water, seaWave } from './water';
import { SpriteCloud, lightPools } from './sprites';
import { buildTown } from './town';
import { boat, car, cargoShip, crane, lampPost, lighthouse, type BoatKind } from './props';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _v = new THREE.Vector3();
const _c = new THREE.Color();

interface Hopper { base: THREE.Vector3; yaw: number; y: number; vy: number; rx: number; vrx: number; rz: number; vrz: number; active: boolean }
interface Shiver { base: THREE.Vector3; yaw: number; amp: number; phase: number; dirX: number; dirZ: number; active: boolean }

export class Harbour implements WorldLike {
  readonly group = new THREE.Group();
  readonly roadHalfWidth = LAYOUT.roadHalf;
  /** Where the giant stands. */
  readonly giantSpot = GIANT_SPOT.clone();
  readonly plaza = { ...LAYOUT.plaza };
  readonly sunDir = SUN_DIR.clone();
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly fog: THREE.Fog;
  readonly sky: Sky;
  readonly sea: Water;
  readonly towerPos: THREE.Vector3;
  /** scenery material (vertex colours, glow on for windows and lamps) and a rim-less one for the ground */
  readonly mat = new RigMaterial(0xffd08a);
  readonly groundMat = new RigMaterial(0xffd08a);
  mood = 0;

  private cars!: THREE.InstancedMesh;
  private carState: Hopper[] = [];
  private lamps!: THREE.InstancedMesh;
  private lampState: Shiver[] = [];
  private halos!: SpriteCloud;
  private haloBase: number[] = [];
  private pools!: THREE.InstancedMesh;
  private boats: { mesh: THREE.Object3D; x: number; z: number; yaw: number; amp: number }[] = [];
  private rng = new Rng('harbour-slam');
  private shadowHalf = 52;
  private moodCols = {
    fog: [new THREE.Color(SKY.fog[0]), new THREE.Color(SKY.fog[1])],
    sun: [new THREE.Color(SKY.sunLight[0]), new THREE.Color(SKY.sunLight[1])],
    hs: [new THREE.Color(SKY.hemiSky[0]), new THREE.Color(SKY.hemiSky[1])],
    hg: [new THREE.Color(SKY.hemiGround[0]), new THREE.Color(SKY.hemiGround[1])],
    seaSky: [new THREE.Color(0xe6a891), new THREE.Color(0xd8708a)],
  };

  constructor() {
    this.group.name = 'harbour';
    this.mat.setGlow(1);
    this.mat.cel.rim.value = 0.18;
    this.groundMat.setGlow(1);
    this.groundMat.cel.rim.value = 0;

    // ---- lights ----
    this.sun = new THREE.DirectionalLight(SKY.sunLight[0], 2.7);
    this.sun.name = 'sun';
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.06;
    const sc = this.sun.shadow.camera;
    sc.left = -this.shadowHalf; sc.right = this.shadowHalf; sc.top = this.shadowHalf; sc.bottom = -this.shadowHalf;
    sc.near = 1; sc.far = 420;
    this.hemi = new THREE.HemisphereLight(SKY.hemiSky[0], SKY.hemiGround[0], 1.05);
    this.group.add(this.sun, this.sun.target, this.hemi);
    this.fog = new THREE.Fog(SKY.fog[0], 90, 1150);
    this.sky = new Sky(900);
    this.group.add(this.sky);

    // ---- sea ----
    this.sea = new Water(LAYOUT.seaWallX + 1.4, 1500, -900, 1400, LAYOUT.seaY);
    this.group.add(this.sea);

    this.buildGround();
    this.buildProps();
    const { tower } = this.buildTown();
    this.towerPos = tower;
    this.buildLamps();
    this.buildCars();
    this.buildBoats();
    this.setMood(0);
    this.update(0, 0, this.giantSpot);
  }

  // ------------------------------------------------------------------ build
  private bakeStatic(b: PartBuilder, name: string, mat: THREE.Material, cast = true): THREE.Mesh {
    const m = b.bake(mat, name);
    m.castShadow = cast;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    this.group.add(m);
    return m;
  }

  private buildGround(): void {
    const { z0, z1, roadHalf: rh, kerbY: ky, seaWallX: sw, townX: tx, plaza: pz } = LAYOUT;
    const g = new PartBuilder(WC.asphalt);
    const za = z0 - 30, zb = z1 + 30, L = zb - za, zc = (za + zb) / 2;
    g.box([rh * 2, 0.4, L], { at: [0, -0.2, zc], c: WC.asphalt, bevel: 0 });
    // worn darker wheel tracks
    for (const x of [-9, -3, 3, 9]) g.box([2.2, 0.02, L], { at: [x, 0.005, zc], c: WC.asphaltDark, bevel: 0 });
    // centre dashes and edge lines
    for (let z = za; z < zb; z += 10) g.box([0.3, 0.03, 4.2], { at: [0, 0.02, z], c: WC.marking, bevel: 0 });
    for (const x of [-rh + 0.6, rh - 0.6]) g.box([0.22, 0.03, L], { at: [x, 0.02, zc], c: WC.marking, bevel: 0 });
    // repair patches and manhole covers (break up the big flat road)
    const rr = new Rng('road');
    for (let z = za + 5; z < zb; z += rr.range(7, 15)) {
      const x = rr.range(-rh + 2, rh - 2);
      if (rr.chance(0.5)) g.box([rr.range(1.5, 4), 0.012, rr.range(1.5, 5)], { at: [x, 0.006, z], c: rr.chance(0.5) ? 0x5e535c : 0x766a70, bevel: 0 });
      else g.cyl(0.45, 0.025, { at: [x, 0.012, z], c: 0x3c363e, seg: 10 });
    }
    // zebra crossings
    for (const z of [-60, 110, 236, 380]) for (let x = -rh + 1.5; x < rh - 1; x += 1.6) g.box([0.9, 0.03, 4], { at: [x + 0.4, 0.025, z], c: 0xe9e2d6, bevel: 0 });
    // pavements and kerbs
    g.box([sw - rh, ky, L], { at: [(sw + rh) / 2, ky / 2, zc], c: WC.pavement, bevel: 0 });
    g.box([Math.abs(tx) - rh, ky, L], { at: [(tx - rh) / 2, ky / 2, zc], c: WC.pavement, bevel: 0 });
    for (const s of [-1, 1]) g.box([0.5, ky + 0.02, L], { at: [s * (rh + 0.25), ky / 2 + 0.01, zc], c: WC.kerb, bevel: 0 });
    for (let z = za; z < zb; z += 3) {
      g.box([sw - rh - 0.6, 0.01, 0.08], { at: [(sw + rh) / 2 + 0.3, ky + 0.003, z], c: WC.pavementDark, bevel: 0 });
      g.box([Math.abs(tx) - rh - 0.6, 0.01, 0.08], { at: [(tx - rh) / 2, ky + 0.003, z], c: WC.pavementDark, bevel: 0 });
    }
    // town ground (behind the building rows and the side streets)
    g.box([1400, 0.4, 2800], { at: [tx - 700, ky - 0.2, 200], c: 0x5f5a5c, bevel: 0 });
    // the plaza: a raised stone disc with paving rings; the part past the sea wall stands on piles
    g.cyl(pz.r, 2.2, { at: [pz.x, pz.y - 1.1, pz.z], c: WC.stone, seg: 64 });
    g.cyl(pz.r - 2.5, 0.04, { at: [pz.x, pz.y + 0.01, pz.z], c: 0xd8c4a6, seg: 56 });
    g.cyl(pz.r - 7, 0.05, { at: [pz.x, pz.y + 0.015, pz.z], c: 0xbfa588, seg: 48 });
    g.cyl(pz.r - 12, 0.06, { at: [pz.x, pz.y + 0.02, pz.z], c: 0xd8c4a6, seg: 40 });
    g.star(8, 0.08, { at: [pz.x, pz.y + 0.06, pz.z], rot: [-90, 0, 0], c: 0xc79a4a });
    g.torus(pz.r - 0.3, 0.35, { at: [pz.x, pz.y + 0.05, pz.z], rot: [90, 0, 0], c: WC.kerb, seg: 64 });
    // jetty decks
    for (const jz of LAYOUT.jetties) {
      g.box([60, 0.6, 13], { at: [sw + 31, 0.6, jz], c: WC.timber, bevel: 0.05 });
      for (let x = sw + 3; x < sw + 60; x += 1.4) g.box([0.06, 0.02, 12.8], { at: [x, 0.91, jz], c: WC.timberDark, bevel: 0 });
    }
    this.bakeStatic(g, 'ground', this.groundMat, false).receiveShadow = true;
  }

  private buildProps(): void {
    const { z0, z1, seaWallX: sw, seaY, plaza: pz } = LAYOUT;
    const r = new Rng('props');
    const p = new PartBuilder(WC.stone);
    const zEnd0 = z0 - 30, zEnd1 = z1 + 30;
    // sea wall in two runs either side of the plaza
    const gap = Math.sqrt(pz.r * pz.r - (sw - pz.x) ** 2);
    const runs: [number, number][] = [[zEnd0, pz.z - gap], [pz.z + gap, zEnd1]];
    for (const [a, b] of runs) {
      const L = b - a, c = (a + b) / 2;
      p.box([1.6, 4.6, L], { at: [sw + 0.8, -1.3, c], c: WC.wallFace, bevel: 0 });
      p.box([2.0, 0.36, L], { at: [sw + 0.8, 1.1, c], c: WC.kerb, bevel: 0.06 });
      p.box([1.5, 0.75, L], { at: [sw + 0.6, 0.55, c], c: WC.stone, bevel: 0 });
      // bollards with sagging chains
      let prev: THREE.Vector3 | null = null;
      for (let z = a + 4; z < b - 2; z += 9) {
        const at = new THREE.Vector3(sw + 0.8, 1.28, z);
        p.cyl(0.24, 0.75, { at: [at.x, at.y + 0.37, at.z], c: WC.iron, seg: 8 });
        p.sphere(0.32, { at: [at.x, at.y + 0.8, at.z], scale: [1, 0.6, 1], c: WC.iron, seg: 8 });
        if (prev) p.tube([[prev.x, prev.y + 0.6, prev.z], [at.x, at.y + 0.1, (prev.z + at.z) / 2], [at.x, at.y + 0.6, at.z]], 0.045, { c: 0x2e2a2a, seg: 8, radial: 4 });
        prev = at;
      }
      // pale stone bands on the sea face
      p.box([0.1, 0.4, L], { at: [sw + 1.62, seaY + 0.8, c], c: 0x5b4f52, bevel: 0 });
    }
    // plaza rim on the pier: piles, a parapet ring and bollards
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const x = pz.x + Math.cos(a) * (pz.r - 1.5), z = pz.z + Math.sin(a) * (pz.r - 1.5);
      if (x > sw + 1) p.cyl(0.8, 6, { at: [x, seaY - 1.5, z], c: WC.timberDark, seg: 8 });
      p.cyl(0.24, 0.9, { at: [pz.x + Math.cos(a) * (pz.r - 0.6), pz.y + 0.45, pz.z + Math.sin(a) * (pz.r - 0.6)], c: WC.iron, seg: 6 });
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const x = pz.x + Math.cos(a) * (pz.r - 9), z = pz.z + Math.sin(a) * (pz.r - 9);
      if (x > sw) p.cyl(1.0, 6, { at: [x, seaY - 1.0, z], c: WC.timberDark, seg: 8 });
    }
    // jetty piles, cranes, mooring bollards
    for (const [ji, jz] of LAYOUT.jetties.entries()) {
      for (let x = sw + 4; x < sw + 61; x += 6) for (const dz of [-6.2, 6.2]) p.cyl(0.45, 5, { at: [x, seaY + 0.4, jz + dz], c: WC.timberDark, seg: 6 });
      p.frame([sw + 34 + ji * 8, 0.9, jz], [0, ji ? -20 : 15, 0], () => crane(p));
      for (let x = sw + 8; x < sw + 60; x += 12) for (const dz of [-6, 6]) p.cyl(0.3, 0.7, { at: [x, 1.25, jz + dz], c: WC.iron, seg: 6 });
      // stacked crates on the jetty
      for (let k = 0; k < 4; k++) p.box([2.2, 1.6, 2.2], { at: [sw + 12 + k * 2.3, 1.7 + (k === 1 ? 1.6 : 0), jz - 3.5], c: r.pick([0xb07a46, 0x8a5a36, 0x2f7f9a]), bevel: 0.08 });
    }
    // benches facing the sea on the promenade
    for (let z = z0 + 20; z < z1; z += 32) {
      if (Math.abs(z - pz.z) < 40) continue;
      p.box([0.6, 0.12, 2.6], { at: [sw - 1.6, 0.68, z], c: WC.timber, bevel: 0.03 });
      p.box([0.12, 0.6, 2.6], { at: [sw - 1.9, 1.0, z], c: WC.timber, bevel: 0.03 });
      p.box([0.6, 0.45, 0.12], { at: [sw - 1.6, 0.45, z - 1.1], c: WC.iron, bevel: 0 });
      p.box([0.6, 0.45, 0.12], { at: [sw - 1.6, 0.45, z + 1.1], c: WC.iron, bevel: 0 });
    }
    this.bakeStatic(p, 'harbourProps', this.mat, true);

    // far things: lighthouse, cargo ship, hills on both horizons (no shadows)
    const f = new PartBuilder(WC.hill);
    const lamp = new THREE.Vector3();
    f.frame([170, LAYOUT.seaY, 520], undefined, () => { lamp.copy(lighthouse(f)).add(new THREE.Vector3(170, LAYOUT.seaY, 520)); });
    f.frame([330, LAYOUT.seaY, 230], [0, 18, 0], () => cargoShip(f));
    const hr = new Rng('hills');
    for (let z = -900; z < 1500; z += 80) {
      f.sphere(hr.range(110, 180), { at: [hr.range(820, 950), -40, z], scale: [1, hr.range(0.35, 0.6), 1.2], c: WC.hill, seg: 12 });
    }
    for (let z = -500; z < 900; z += 70) {
      f.sphere(hr.range(70, 120), { at: [hr.range(-260, -210), -30, z], scale: [1, hr.range(0.55, 0.85), 1.1], c: WC.hillTown, seg: 12 });
      for (let i = 0; i < 4; i++) f.sphere(hr.range(2.5, 4), { at: [hr.range(-200, -150), 1.5, z + hr.range(-30, 30)], scale: [1, 1.3, 1], c: 0x4f7a52, seg: 7 });
    }
    // a headland closing the bay beyond the far end, sea side
    for (let i = 0; i < 6; i++) f.sphere(hr.range(60, 90), { at: [200 + i * 90, -25, 900 + hr.range(-40, 40)], scale: [1.3, 0.55, 1], c: WC.hill, seg: 12 });
    this.bakeStatic(f, 'far', this.groundMat, false).receiveShadow = false;
    this.lighthouseLamp = lamp;
  }
  private lighthouseLamp = new THREE.Vector3();

  private buildTown(): { tower: THREE.Vector3 } {
    const chunks = new Map<number, PartBuilder>();
    const key = (z: number) => Math.max(0, Math.min(3, Math.floor((z - LAYOUT.z0) / 150)));
    const chunk = (z: number) => { const k = key(z); let b = chunks.get(k); if (!b) { b = new PartBuilder(); chunks.set(k, b); } return b; };
    const out = buildTown(chunk);
    for (const [k, b] of chunks) this.bakeStatic(b, `town${k}`, this.mat, true);
    return out;
  }

  private buildLamps(): void {
    const { z0, z1, roadHalf, plaza: pz } = LAYOUT;
    const b = new PartBuilder();
    const lanterns = lampPost(b);
    const geo = b.geometry();
    const spots: { p: THREE.Vector3; yaw: number }[] = [];
    for (let z = z0; z <= z1; z += 26) {
      if (Math.abs(z - pz.z) > pz.r + 4) spots.push({ p: new THREE.Vector3(roadHalf + 2.2, LAYOUT.kerbY, z + 13), yaw: 0 });
      spots.push({ p: new THREE.Vector3(-roadHalf - 2.4, LAYOUT.kerbY, z), yaw: 0 });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      spots.push({ p: new THREE.Vector3(pz.x + Math.cos(a) * (pz.r - 3), pz.y, pz.z + Math.sin(a) * (pz.r - 3)), yaw: -a });
    }
    this.lamps = new THREE.InstancedMesh(geo, this.mat, spots.length);
    this.lamps.name = 'lamps';
    this.lamps.castShadow = true; this.lamps.receiveShadow = true;
    this.halos = new SpriteCloud(spots.length * 2 + 1, { additive: true, soft: 0.7, color: 0xffb860 });
    this.halos.name = 'lampHalos';
    const poolPts: THREE.Vector3[] = [];
    spots.forEach((s, i) => {
      this.lampState.push({ base: s.p, yaw: s.yaw, amp: 0, phase: 0, dirX: 0, dirZ: 0, active: false });
      this.setLamp(i, 0, 0, 0);
      lanterns.forEach((l, j) => {
        _v.copy(l).applyAxisAngle(THREE.Object3D.DEFAULT_UP, s.yaw).add(s.p);
        const k = i * 2 + j;
        this.halos.pos[k * 3] = _v.x; this.halos.pos[k * 3 + 1] = _v.y; this.halos.pos[k * 3 + 2] = _v.z;
        this.halos.size[k] = 3.2; this.halos.alpha[k] = 0.5; this.haloBase[k] = 0.5;
      });
      poolPts.push(new THREE.Vector3(s.p.x, s.p.y + 0.03, s.p.z));
    });
    // the lighthouse lamp is the last halo
    const L = spots.length * 2;
    this.halos.pos.set([this.lighthouseLamp.x, this.lighthouseLamp.y, this.lighthouseLamp.z], L * 3);
    this.halos.size[L] = 16; this.halos.alpha[L] = 0.7; this.haloBase[L] = 0.7;
    this.halos.commit();
    this.lamps.instanceMatrix.needsUpdate = true;
    this.pools = lightPools(poolPts, 5.5, 0xffa850, 0.32);
    this.pools.name = 'lampPools';
    this.group.add(this.lamps, this.halos, this.pools);
  }

  private setLamp(i: number, tiltX: number, tiltZ: number, _unused: number): void {
    const s = this.lampState[i];
    _e.set(tiltX, s.yaw, tiltZ, 'YXZ');
    _q.setFromEuler(_e);
    _m.compose(s.base, _q, _s);
    this.lamps.setMatrixAt(i, _m);
  }

  private buildCars(): void {
    const { z0, z1, roadHalf, plaza: pz } = LAYOUT;
    const r = new Rng('cars');
    const b = new PartBuilder(0xffffff);
    car(b);
    const spots: { p: THREE.Vector3; yaw: number; col: number }[] = [];
    for (const side of [-1, 1]) {
      let z = z0 + r.range(0, 8);
      while (z < z1 - 6) {
        if (Math.abs(z - pz.z) > pz.r + 12 && r.chance(0.62)) {
          spots.push({ p: new THREE.Vector3(side * (roadHalf - 2.0) + r.range(-0.15, 0.15), 0, z), yaw: (side > 0 ? Math.PI : 0) + r.range(-0.04, 0.04), col: r.pick(WC.cars) });
        }
        z += r.range(6.5, 9);
      }
    }
    this.cars = new THREE.InstancedMesh(b.geometry(), this.mat, spots.length);
    this.cars.name = 'parkedCars';
    // 300 instances: casting would add ~23k triangles to the shadow pass for shadows hidden under the cars
    this.cars.castShadow = false; this.cars.receiveShadow = true;
    spots.forEach((s, i) => {
      this.carState.push({ base: s.p, yaw: s.yaw, y: 0, vy: 0, rx: 0, vrx: 0, rz: 0, vrz: 0, active: false });
      this.cars.setColorAt(i, _c.set(s.col));
      this.setCar(i);
    });
    this.cars.instanceMatrix.needsUpdate = true;
    if (this.cars.instanceColor) this.cars.instanceColor.needsUpdate = true;
    this.group.add(this.cars);
  }

  private setCar(i: number): void {
    const s = this.carState[i];
    _e.set(s.rx, s.yaw, s.rz, 'YXZ');
    _q.setFromEuler(_e);
    _p.copy(s.base); _p.y += s.y;
    _m.compose(_p, _q, _s);
    this.cars.setMatrixAt(i, _m);
  }

  private buildBoats(): void {
    const sw = LAYOUT.seaWallX;
    const list: { kind: BoatKind; x: number; z: number; yaw: number }[] = [
      { kind: 'fishing', x: sw + 30, z: LAYOUT.jetties[0] - 11, yaw: Math.PI / 2 },
      { kind: 'tug', x: sw + 52, z: LAYOUT.jetties[0] + 11, yaw: -Math.PI / 2 },
      { kind: 'sail', x: sw + 7, z: 112, yaw: 0.05 },
      { kind: 'sail', x: sw + 7.5, z: 128, yaw: -0.04 },
      { kind: 'fishing', x: sw + 26, z: LAYOUT.jetties[1] + 11, yaw: Math.PI / 2 + 0.1 },
      { kind: 'ferry', x: sw + 70, z: 250, yaw: 0.35 },
      { kind: 'sail', x: sw + 12, z: 360, yaw: 0.2 },
    ];
    list.forEach((d, i) => {
      const b = new PartBuilder();
      boat(b, d.kind);
      const m = b.bake(this.mat, `boat${i}`);
      m.castShadow = false; // on the water, where shadows barely show
      this.group.add(m);
      this.boats.push({ mesh: m, x: d.x, z: d.z, yaw: d.yaw, amp: 1 });
    });
  }

  // ------------------------------------------------------------------ WorldLike
  update(dt: number, t: number, focus: THREE.Vector3): void {
    this.sky.update(t);
    this.sea.update(t);
    this.followSun(focus);
    // boats bob on the swell
    for (const bt of this.boats) {
      const h = seaWave(bt.x, bt.z, t);
      const hx = seaWave(bt.x + 2, bt.z, t) - seaWave(bt.x - 2, bt.z, t);
      const hz = seaWave(bt.x, bt.z + 3, t) - seaWave(bt.x, bt.z - 3, t);
      bt.mesh.position.set(bt.x, LAYOUT.seaY + 0.15 + h * 0.8, bt.z);
      bt.mesh.rotation.set(-hz * 0.12 * bt.amp, bt.yaw, hx * 0.18 * bt.amp, 'YXZ');
    }
    // parked cars: ballistic hop with a damped settle
    let carsDirty = false;
    for (let i = 0; i < this.carState.length; i++) {
      const s = this.carState[i];
      if (!s.active) continue;
      s.vy -= 22 * dt;
      s.y += s.vy * dt;
      if (s.y <= 0) { s.y = 0; s.vy = s.vy < -1.5 ? -s.vy * 0.28 : 0; }
      const grounded = s.y === 0 ? 1 : 0;
      s.vrx += (-s.rx * 60 * grounded - s.vrx * (grounded ? 7 : 0.3)) * dt;
      s.vrz += (-s.rz * 60 * grounded - s.vrz * (grounded ? 7 : 0.3)) * dt;
      s.rx += s.vrx * dt; s.rz += s.vrz * dt;
      if (grounded && s.vy === 0 && Math.abs(s.rx) + Math.abs(s.rz) + Math.abs(s.vrx) + Math.abs(s.vrz) < 1e-3) { s.rx = s.rz = s.vrx = s.vrz = 0; s.active = false; }
      this.setCar(i); carsDirty = true;
    }
    if (carsDirty) this.cars.instanceMatrix.needsUpdate = true;
    // lamp posts shiver
    let lampsDirty = false;
    for (let i = 0; i < this.lampState.length; i++) {
      const s = this.lampState[i];
      if (!s.active) continue;
      s.phase += dt;
      s.amp *= Math.exp(-2.6 * dt);
      const w = Math.sin(s.phase * 26) * s.amp * 0.07;
      if (s.amp < 0.01) { s.amp = 0; s.active = false; }
      this.setLamp(i, s.active ? w * s.dirZ : 0, s.active ? -w * s.dirX : 0, 0);
      lampsDirty = true;
    }
    if (lampsDirty) this.lamps.instanceMatrix.needsUpdate = true;
    // lamp halos breathe a little (deterministic flicker)
    for (let k = 0; k < this.haloBase.length; k++) this.halos.alpha[k] = this.haloBase[k] * (0.92 + 0.08 * noise1(t * 3 + k * 1.7, 5)) * (1 + this.mood * 0.25);
    const L = this.haloBase.length - 1;
    this.halos.alpha[L] = this.haloBase[L] * (0.55 + 0.45 * Math.max(0, Math.sin(t * 1.2)));
    this.halos.commit();
  }

  /** Something huge hit the ground: cars within reach hop (more when closer), lamp posts shiver. */
  slam(at: THREE.Vector3, power: number): void {
    const P = clamp01(power);
    const R = 14 + 46 * P;
    for (let i = 0; i < this.carState.length; i++) {
      const s = this.carState[i];
      const dx = s.base.x - at.x, dz = s.base.z - at.z, d = Math.hypot(dx, dz);
      if (d > R) continue;
      const k = P * Math.pow(1 - d / R, 1.3);
      if (k < 0.03) continue;
      s.vy = Math.max(s.vy, 2.5 + 9 * k + this.rng.range(-0.6, 0.6) * k);
      s.vrx += this.rng.range(-1, 1) * 3.2 * k + (dz / Math.max(1, d)) * 2.2 * k;
      s.vrz += this.rng.range(-1, 1) * 3.2 * k - (dx / Math.max(1, d)) * 2.2 * k;
      s.active = true;
    }
    const RL = 20 + 70 * P;
    for (let i = 0; i < this.lampState.length; i++) {
      const s = this.lampState[i];
      const dx = s.base.x - at.x, dz = s.base.z - at.z, d = Math.hypot(dx, dz);
      if (d > RL) continue;
      const k = P * (1 - d / RL);
      s.amp = Math.max(s.amp, k);
      s.phase = 0; s.dirX = dx / Math.max(1, d); s.dirZ = dz / Math.max(1, d);
      s.active = true;
    }
    for (const bt of this.boats) {
      const d = Math.hypot(bt.x - at.x, bt.z - at.z);
      if (d < 120) bt.amp = Math.max(bt.amp, 1 + 2.5 * P * (1 - d / 120));
    }
  }

  /** 0 = normal dusk, 1 = deep tinted assembly sky (sky, fog, sun and fill all shift together). */
  setMood(k: number): void {
    this.mood = clamp01(k);
    const c = this.moodCols, m = this.mood;
    this.sky.setMood(m);
    this.fog.color.copy(c.fog[0]).lerp(c.fog[1], m);
    this.sky.setFog(this.fog.color);
    this.sun.color.copy(c.sun[0]).lerp(c.sun[1], m);
    this.sun.intensity = 2.7 + 0.5 * m;
    this.hemi.color.copy(c.hs[0]).lerp(c.hs[1], m);
    this.hemi.groundColor.copy(c.hg[0]).lerp(c.hg[1], m);
    this.hemi.intensity = 1.05 - 0.3 * m;
    this.sea.setSkyTint(_c.copy(c.seaSky[0]).lerp(c.seaSky[1], m));
  }

  /** Ground height at a world point (0 on the road, the kerb on pavements, the plaza deck on the plaza). */
  groundY(x: number, z: number): number {
    const pz = LAYOUT.plaza;
    if (Math.hypot(x - pz.x, z - pz.z) < pz.r) return pz.y;
    return Math.abs(x) > LAYOUT.roadHalf ? LAYOUT.kerbY : 0;
  }

  private _r = new THREE.Vector3();
  private _u = new THREE.Vector3();
  private followSun(focus: THREE.Vector3): void {
    // snap the focus to shadow texels in light space so the shadows do not shimmer as the focus moves
    const d = this.sunDir;
    this._r.set(-d.z, 0, d.x).normalize();
    this._u.crossVectors(d, this._r).normalize();
    const texel = (this.shadowHalf * 2) / this.sun.shadow.mapSize.x;
    const a = focus.dot(this._r), b = focus.dot(this._u);
    _v.copy(focus).addScaledVector(this._r, Math.round(a / texel) * texel - a).addScaledVector(this._u, Math.round(b / texel) * texel - b);
    this.sun.target.position.copy(_v);
    this.sun.position.copy(_v).addScaledVector(d, 200);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
  }
}

