/**
 * Stand-ins used when another owner's module is missing: a small dusk harbour boulevard, a block giant, a silent
 * CueSink, a no-op FxLike and a plain renderer. They implement exactly the interfaces in core/types.ts, so the game
 * runs and can be tested with stubs only. They are intentionally cheap (about 25 draw calls for the whole world).
 */
import * as THREE from 'three';
import { PAL, type CueSink, type FxLike, type GiantLike, type WorldLike } from '../core/types';
import { Rng, noise1 } from '../core/rng';
import { cel, flat } from '../gfx/materials';
import type { AudioApi, FxApi } from './modules';

export const STUB_GIANT_Z = 430;
const ROAD_HALF = 24;

function skyDome(): THREE.Mesh {
  const g = new THREE.SphereGeometry(1200, 32, 16);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const top = new THREE.Color(0x3e3a78), mid = new THREE.Color(0xb98ab4), low = new THREE.Color(0xffc48e), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 1200;
    if (y > 0.18) c.copy(mid).lerp(top, Math.min(1, (y - 0.18) / 0.6));
    else c.copy(low).lerp(mid, Math.max(0, y) / 0.18);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  m.renderOrder = -10;
  return m;
}

/** Instanced cel boxes from a list of [x, y, z, w, h, d, colour]. */
function boxes(list: number[][], castShadow = true): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), cel(0xffffff), list.length);
  const o = new THREE.Object3D(), c = new THREE.Color();
  list.forEach(([x, y, z, w, h, d, col], i) => {
    o.position.set(x, y, z); o.scale.set(w, h, d); o.updateMatrix();
    m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(col));
  });
  m.castShadow = castShadow; m.receiveShadow = true;
  return m;
}

export class StubWorld implements WorldLike {
  readonly group = new THREE.Group();
  readonly roadHalfWidth = ROAD_HALF;
  private sun = new THREE.DirectionalLight(0xffd2a8, 2.6);
  private mood = 0;
  private sky: THREE.Mesh;
  constructor(scene: THREE.Scene) {
    const g = this.group;
    const hemi = new THREE.HemisphereLight(0xc8b8ff, 0x8a6250, 1.1);
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    const sc = s.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400;
    s.shadow.bias = -0.0005; s.shadow.normalBias = 0.05;
    scene.add(s, s.target); // the sun stays directionalLights[0]
    g.add(hemi);
    this.sky = skyDome();
    g.add(this.sky);
    scene.fog = new THREE.Fog(0xd9a7a0, 180, 900);
    // sun disc low over the sea, ahead and to the right
    const disc = new THREE.Mesh(new THREE.CircleGeometry(38, 32), new THREE.MeshBasicMaterial({ color: 0xffe9b8, fog: false }));
    disc.position.set(700, 70, 820); disc.lookAt(0, 0, 0); disc.renderOrder = -9;
    g.add(disc);

    const Z0 = -300, Z1 = 1100, L = Z1 - Z0, ZC = (Z0 + Z1) / 2;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cel(0xc7a68e));
    ground.rotation.x = -Math.PI / 2; ground.scale.set(400, L, 1); ground.position.set(-160, -0.02, ZC); ground.receiveShadow = true;
    const road = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cel(0x6c6372));
    road.rotation.x = -Math.PI / 2; road.scale.set(ROAD_HALF * 2, L, 1); road.position.set(0, 0, ZC); road.receiveShadow = true;
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cel(0x5574b8, { rim: 0 }));
    sea.rotation.x = -Math.PI / 2; sea.scale.set(1400, L + 800, 1); sea.position.set(ROAD_HALF + 14 + 700, -1.4, ZC); sea.receiveShadow = true;
    g.add(ground, road, sea);

    const rng = new Rng('stub-world');
    const bx: number[][] = [];
    // lane dashes, kerbs, quay wall, bollards
    for (let z = Z0; z < Z1; z += 14) { bx.push([-ROAD_HALF / 3, 0.03, z, 0.5, 0.06, 6, 0xe8d9bf], [ROAD_HALF / 3, 0.03, z, 0.5, 0.06, 6, 0xe8d9bf]); }
    bx.push([-ROAD_HALF - 0.6, 0.25, ZC, 1.2, 0.5, L, 0xd9a441], [ROAD_HALF + 0.6, 0.25, ZC, 1.2, 0.5, L, 0xd9a441]);
    bx.push([ROAD_HALF + 7, 0.3, ZC, 12, 0.6, L, 0xb8957c], [ROAD_HALF + 13.3, -0.6, ZC, 0.8, 2.4, L, 0x8a6a58]);
    for (let z = Z0; z < Z1; z += 9) bx.push([ROAD_HALF + 12.4, 1.2, z, 0.9, 1.8, 0.9, 0x5a4440]);
    // the town: rows of tall narrow houses along -X
    const house = [0xf1e3cf, 0xe8b48a, 0xd98b6a, 0xf0cfa0, 0xc96f5a, 0xe9d6b8, 0xa8b6c8];
    for (let row = 0; row < 2; row++) {
      for (let z = Z0; z < Z1;) {
        const w = rng.range(9, 15), d = rng.range(10, 14), h = rng.range(12, 26) + row * 10;
        const x = -ROAD_HALF - 14 - d / 2 - row * 17;
        const col = rng.pick(house);
        bx.push([x, h / 2, z + w / 2, d, h, w - 0.6, col]);
        bx.push([x + d / 2 + 0.2, h * 0.08, z + w / 2, 0.5, h * 0.16, w - 1.6, 0x7a3d3a]); // awning band
        bx.push([x, h + 0.6, z + w / 2, d + 0.8, 1.2, w, 0x8f4a3c]); // roof cap
        z += w;
      }
    }
    // cranes and sheds on the far quay (silhouettes on the horizon)
    for (let z = 120; z < Z1; z += rng.range(90, 160)) {
      const x = ROAD_HALF + 120 + rng.range(0, 140);
      bx.push([x, 18, z, 3, 36, 3, 0xc98a3a], [x - 8, 36, z, 24, 2.4, 2.4, 0xc98a3a], [x + 25, 6, z + 30, 40, 12, 22, 0x9a8aa8]);
    }
    g.add(boxes(bx));
    // lamp posts with lit heads
    const posts: number[][] = [], heads: number[][] = [];
    for (let z = Z0; z < Z1; z += 26) for (const sx of [-1, 1]) {
      const x = sx * (ROAD_HALF + 3);
      posts.push([x, 4, z, 0.4, 8, 0.4, 0x2b2f3a], [x - sx * 1.1, 8, z, 2.6, 0.3, 0.3, 0x2b2f3a]);
      heads.push([x - sx * 2.2, 7.6, z, 0.9, 0.9, 0.9, 0xffe2a0]);
    }
    g.add(boxes(posts));
    const hm = boxes(heads, false); hm.material = flat(0xffffff); g.add(hm);
  }
  update(_dt: number, _t: number, focus: THREE.Vector3): void {
    this.sun.target.position.set(focus.x, 0, focus.z + 20);
    this.sun.position.set(focus.x + 90, 70, focus.z - 10);
    this.sun.target.updateMatrixWorld();
  }
  slam(_at: THREE.Vector3, _power: number): void {}
  setMood(k: number): void {
    if (k === this.mood) return;
    this.mood = k;
    (this.sky.material as THREE.MeshBasicMaterial).color.setRGB(1 - 0.25 * k, 1 - 0.45 * k, 1 - 0.1 * k);
  }
}

/** A heavy red alarm-clock giant, blocked out: legs, clock body, bells, glowing eyes. */
export class StubGiant implements GiantLike {
  readonly group = new THREE.Group();
  readonly name = 'ALARM-O-TRON 3000';
  readonly height = 40;
  readonly radius = 14;
  health01 = 1;
  private body = new THREE.Group();
  private bells = new THREE.Group();
  private recoil = 0;
  private ring = 0;
  private look = new THREE.Vector3(0, 0, -1);
  constructor() {
    const G = this.group, B = this.body;
    G.position.set(0, 0, STUB_GIANT_Z);
    G.rotation.y = Math.PI; // faces -Z, toward the machines
    const red = cel(0xb8322c), dark = cel(PAL.gunmetal), gold = cel(PAL.gold), cream = cel(PAL.cream);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, p: [number, number, number], parent: THREE.Object3D, r?: [number, number, number]) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(...p); if (r) m.rotation.set(...r);
      m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    };
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(5, 14, 6), dark, [s * 7, 7, 0], G);
      add(new THREE.BoxGeometry(8, 3, 11), red, [s * 7, 1.5, 1.5], G);
    }
    G.add(B); B.position.y = 14;
    add(new THREE.CylinderGeometry(13, 13, 9, 28).rotateX(Math.PI / 2), red, [0, 13, 0], B);
    add(new THREE.CylinderGeometry(11, 11, 1, 28).rotateX(Math.PI / 2), cream, [0, 13, 4.8], B);
    add(new THREE.TorusGeometry(11.6, 0.9, 8, 28), gold, [0, 13, 4.9], B);
    add(new THREE.BoxGeometry(1.2, 8, 0.6), dark, [0, 16.5, 5.6], B, [0, 0, 0.5]);
    add(new THREE.BoxGeometry(1.2, 5.5, 0.6), dark, [2.2, 12, 5.6], B, [0, 0, -2.2]);
    // brow and eyes
    add(new THREE.BoxGeometry(16, 2.2, 3), dark, [0, 20.5, 5], B, [0, 0, 0]);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(3.6, 1.1, 0.6), flat(0xff4a3a), [s * 4, 19.2, 6.4], B, [0, 0, s * 0.18]);
    // arms
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(4, 13, 4), dark, [s * 15.5, 7, 0], B, [0, 0, s * 0.35]);
      add(new THREE.BoxGeometry(6, 6, 6), red, [s * 18, 0, 1], B);
    }
    B.add(this.bells); this.bells.position.y = 26;
    for (const s of [-1, 1]) {
      add(new THREE.SphereGeometry(5.5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), gold, [s * 7, 0, 0], this.bells, [0, 0, -s * 0.5]);
      add(new THREE.CylinderGeometry(0.6, 0.6, 4, 8), dark, [s * 4.8, -1.8, 0], this.bells, [0, 0, -s * 0.5]);
    }
    add(new THREE.BoxGeometry(1, 6, 1), dark, [0, 1.5, 0], this.bells);
    add(new THREE.SphereGeometry(1.6, 12, 8), gold, [0, 4.5, 0], this.bells);
  }
  update(dt: number, t: number): void {
    this.recoil = Math.max(0, this.recoil - dt * 3);
    this.ring = Math.max(0, this.ring - dt);
    this.body.rotation.z = noise1(t * 0.6, 7) * 0.04;
    this.body.rotation.x = -this.recoil * 0.12;
    this.bells.rotation.z = Math.sin(t * 40) * 0.08 * this.ring;
    const want = Math.atan2(this.look.x - this.group.position.x, this.look.z - this.group.position.z);
    const d = Math.atan2(Math.sin(want - this.group.rotation.y), Math.cos(want - this.group.rotation.y));
    this.group.rotation.y += d * Math.min(1, dt * 1.5);
  }
  hit(amount: number, _at: THREE.Vector3): void {
    this.health01 = Math.max(0.05, this.health01 - amount * 0.004);
    this.recoil = Math.min(1, this.recoil + amount * 0.08);
    this.ring = Math.min(1.2, this.ring + 0.2);
  }
  aimPoint(out: THREE.Vector3): THREE.Vector3 {
    this.group.updateWorldMatrix(true, false);
    return out.set(0, 27, 3).applyMatrix4(this.group.matrixWorld);
  }
  lookAt(p: THREE.Vector3): void { this.look.copy(p); }
}

export const stubFx: FxLike = {
  update() {}, sparks() {}, ring() {}, dust() {}, arc() {}, steam() {}, flash() {},
};

export function stubFxApi(scene: THREE.Scene, renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): FxApi {
  return { fx: stubFx, render: () => renderer.render(scene, camera), resize: () => {} };
}

export const silentCue: CueSink = () => {};
export function stubAudio(): AudioApi {
  return { cue: silentCue, unlock() {}, setMuted() {}, update() {} };
}
