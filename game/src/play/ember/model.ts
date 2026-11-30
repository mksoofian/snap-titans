/**
 * The Ridgeback's body (ember owner). Two sources, one rig:
 *  - CODE: built here with PartBuilder: a mound of overlapping black slag shingles over a molten under-layer (the glow
 *    between the shingles), a saw-edged ridge of tilted rock plates in three liftable sections, a blunt wedge digging
 *    head with two narrow slits, four short spade legs, a tail, and dark steel scrap fused into the hide.
 *  - GLB: public/assets/play/ridgeback.glb (manifest ember.ridgeback). Its one mesh is split at load by triangle
 *    centroid into the same parts (body, ridge x3, head, legs x4, tail), so the model animates like the code rig.
 * Both keep the code-built emissive parts on top: the core (armour petals that part, a light shaft that pours out),
 * the slits and the crack glow. Molten orange is the Ember's colour: only these glow materials use it.
 * Rig frame = ember root frame: origin on the ground under the centre, faces +Z.
 * URL flags: ember=code forces the code body; blockout=1 also does.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PartBuilder, chamferBoxGeometry, type V2 } from '../../gfx/build';
import { RigMaterial, rampTexture } from '../../gfx/materials';
import { Rng } from '../../core/rng';
import { addLod } from '../machines/lod';

// ---------------------------------------------------------------------------------------------------------------
// Shape numbers (code body). Body mound: length along z, half-ellipse cross sections.
// ---------------------------------------------------------------------------------------------------------------
const BASE = 2.5, ZC = -2.5, HL = 14.2;
const prof = (z: number): number => { const u = (z - ZC) / HL; return u * u >= 1 ? 0 : Math.sqrt(1 - u * u); };
const halfW = (z: number): number => 6.3 * Math.pow(prof(z), 0.55);
const topH = (z: number): number => 8.4 * Math.pow(prof(z), 0.72);
function surf(th: number, z: number, out: THREE.Vector3, inset = 0): THREE.Vector3 {
  const a = Math.max(0.3, halfW(z) - inset), h = Math.max(0.3, topH(z) - inset);
  return out.set(a * Math.sin(th), Math.max(1.0, BASE + h * Math.cos(th)), z);
}
/** top of the code body at z (on the spine) */
export const bodyTop = (z: number): number => BASE + topH(z);

/** Pivots (rig frame) shared by the code body and the split GLB. */
export const PIV = {
  body: [0, 4, 0] as const,
  head: [0, 4.2, 10.6] as const,
  tail: [0, 3.6, -14.6] as const,
  legs: [[4.7, 3.8, 6.2], [-4.7, 3.8, 6.2], [4.6, 3.8, -8.2], [-4.6, 3.8, -8.2]] as const,
  ridge: [[0, 10.2, 2.8], [0, 10.9, -3.2], [0, 9.6, -9.6]] as const,
};

/** Glow colours (linear HDR: above ~1.2 blooms). Heat scales them in index.ts. */
export const GLOW = { crack: new THREE.Color(2.2, 0.62, 0.1), slit: new THREE.Color(3.4, 1.05, 0.16), core: new THREE.Color(5.5, 2.0, 0.35) };

export interface RidgebackRig {
  /** pitch / roll / bob group (child of the ember root) */
  pose: THREE.Group;
  body: THREE.Group;
  ridge: THREE.Group[];
  head: THREE.Group;
  tail: THREE.Group;
  legs: THREE.Group[];
  /** core: group at the core centre; petals hinge outward; shaft = the glow pouring out */
  core: THREE.Group;
  coreMesh: THREE.Mesh;
  petals: THREE.Group[];
  shaft: THREE.Mesh;
  light: THREE.PointLight;
  /** core centre in the rig frame */
  coreLocal: THREE.Vector3;
  crackMat: THREE.MeshBasicMaterial;
  slitMat: THREE.MeshBasicMaterial;
  coreMat: THREE.MeshBasicMaterial;
  shaftMat: THREE.MeshBasicMaterial;
  /** the slag hide material (code: RigMaterial; GLB: toon with emissive map). color is darkened on death. */
  hideMat: THREE.MeshToonMaterial;
  /** GLB only: emissive strength driver (null for code) */
  glbEmissive: THREE.Color | null;
  usesGlb: boolean;
  /** local points over the body volume where death chunks start */
  chunkSeeds: THREE.Vector3[];
  tris: number;
}

const SLAG = [0x141210, 0x1a1715, 0x201c19, 0x262220, 0x17130f];
const ASH = [0x34302b, 0x3b3631];
const STEEL = [0x2c2e31, 0x383a3e, 0x303236, 0x3a3430];

// ---------------------------------------------------------------------------------------------------------------
// Optional GLB, loaded once at import (top-level await: main.ts imports this before boot, so __ready waits for it).
// Never throws, never logs an error (the capture tool fails on console errors).
// ---------------------------------------------------------------------------------------------------------------
interface GlbData { geo: THREE.BufferGeometry; map: THREE.Texture | null; emap: THREE.Texture | null }
async function loadGlb(): Promise<GlbData | null> {
  if (typeof location === 'undefined') return null;
  const q = new URLSearchParams(location.search);
  if (q.get('ember') === 'code' || q.get('blockout') === '1') return null;
  try {
    const mr = await fetch('assets/play/manifest.json');
    if (!mr.ok) return null;
    const txt = await mr.text();
    if (!txt.trim().startsWith('{')) return null;
    const man = JSON.parse(txt) as { ember?: { ridgeback?: { file?: string } } };
    const file = man.ember?.ridgeback?.file;
    if (!file) return null;
    const url = `assets/play/${file}`;
    const r = await fetch(url);
    if (!r.ok) return null;
    const buf = await r.arrayBuffer();
    if (buf.byteLength < 12 || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') { console.info('ember: ridgeback.glb missing, code body'); return null; }
    const gltf = await new GLTFLoader().parseAsync(buf, 'assets/play/');
    gltf.scene.updateMatrixWorld(true);
    const geos: THREE.BufferGeometry[] = [];
    let map: THREE.Texture | null = null, emap: THREE.Texture | null = null;
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      let g = m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      if (g.index) g = g.toNonIndexed();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
      if (!g.attributes.normal) g.computeVertexNormals();
      geos.push(g);
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
      if (!map && mat?.map) map = mat.map;
      if (!emap && mat?.emissiveMap) emap = mat.emissiveMap;
    });
    if (!geos.length) return null;
    return { geo: geos[0], map, emap };
  } catch (e) {
    console.info('ember: ridgeback.glb not used:', String(e));
    return null;
  }
}
const GLB = await loadGlb();

// ---------------------------------------------------------------------------------------------------------------
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function group(name: string, at: readonly [number, number, number], parent: THREE.Object3D): THREE.Group {
  const g = new THREE.Group(); g.name = name; g.position.set(at[0], at[1], at[2]); parent.add(g); return g;
}
function countTris(o: THREE.Object3D): number {
  let n = 0;
  o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { const g = m.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  return n;
}

export function buildRidgeback(): RidgebackRig {
  const rng = new Rng('ridgeback-model');
  const crackMat = new THREE.MeshBasicMaterial({ color: GLOW.crack.clone(), side: THREE.DoubleSide });
  const slitMat = new THREE.MeshBasicMaterial({ color: GLOW.slit.clone() });
  const coreMat = new THREE.MeshBasicMaterial({ color: GLOW.core.clone() });
  const shaftMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.7, 0.1), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const pose = new THREE.Group(); pose.name = 'ridgeback:pose';
  const body = group('body', PIV.body, pose);
  const head = group('head', PIV.head, pose);
  const tail = group('tail', PIV.tail, pose);
  const legs = PIV.legs.map((p, i) => group(`leg${i}`, p, pose));
  const ridge = PIV.ridge.map((p, i) => group(`ridge${i}`, p, pose));

  let hideMat: THREE.MeshToonMaterial;
  let glbEmissive: THREE.Color | null = null;
  const usesGlb = !!GLB;
  const coreLocal = usesGlb ? V(0, 9.6, 8.2) : V(0, 8.2, 8);

  if (GLB) {
    const emissive = new THREE.Color(1.1, 1.1, 1.1);
    glbEmissive = emissive;
    hideMat = new THREE.MeshToonMaterial({ color: 0xa8a4a0, map: GLB.map, emissive, emissiveMap: GLB.emap, gradientMap: rampTexture(), side: THREE.DoubleSide });
    splitGlb(GLB.geo, hideMat, { body, head, tail, legs, ridge }, coreLocal);
  } else {
    const rmat = new RigMaterial(0xff8a2a);
    hideMat = rmat;
    buildCode(rng, rmat, crackMat, { body, head, tail, legs, ridge });
  }

  // ---- slits (code-built emissive on top of either body): two narrow angled slots on the wedge's upper face
  {
    const b = new PartBuilder(0xffffff);
    const front = usesGlb ? [0, -0.2, 5.15] : [0, 0.05, 6.15];
    const tilt = usesGlb ? -30 : -38;
    for (const s of [1, -1]) b.box([2.3, 0.26, 0.4], { at: [s * 1.75 + front[0], front[1] + 0.05, front[2]], rot: [tilt, 0, s * -11], bevel: 0.06 });
    const m = b.bake(slitMat, 'slits'); m.castShadow = false; m.receiveShadow = false;
    head.add(m);
  }

  // ---- core: glowing heart under armour petals, behind the head
  const core = group('core', [coreLocal.x, coreLocal.y, coreLocal.z], body);
  core.position.sub(body.position.clone().set(0, 0, 0)); // body pivot offset handled below
  core.position.set(coreLocal.x - PIV.body[0], coreLocal.y - PIV.body[1], coreLocal.z - PIV.body[2]);
  const coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.45, 1), coreMat);
  coreMesh.name = 'core';
  core.add(coreMesh);
  {
    // dark ring socket the petals sit in
    const b = new PartBuilder(0x1b1816);
    b.torus(2.05, 0.42, { rot: [90, 0, 0], at: [0, 0.35, 0], seg: 14 });
    core.add(b.bake(hideMatFor(usesGlb, hideMat), 'core-socket'));
  }
  const petals: THREE.Group[] = [];
  {
    const b = new PartBuilder(0x1e1b18);
    // one curved armour petal (a quarter of a dome), built around its hinge at the outer rim, closed pose
    // one curved armour petal (a quarter of a low dome): local +z runs from the hinge on the rim to the core centre
    for (let k = 0; k < 3; k++) {
      b.box([2.9 - k * 0.75, 0.42, 1.05], { at: [0, 0.35 + 0.38 * k, 0.35 + 0.72 * k], rot: [-(26 - 13 * k), 0, 0], c: k === 2 ? ASH[0] : SLAG[k + 1], bevel: 0.12, taper: [0.85, 0.9] });
    }
    b.box([0.24, 0.24, 1.7], { at: [0, 0.78, 0.9], rot: [-14, 0, 0], c: STEEL[1], bevel: 0.05 });
    const geo = b.geometry();
    const pm = hideMatFor(usesGlb, hideMat);
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group(); g.name = `petal${i}`;
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      g.position.set(Math.sin(a) * 2.05, 0.35, Math.cos(a) * 2.05);
      g.rotation.set(0, a + Math.PI, 0, 'YXZ');
      const m = new THREE.Mesh(geo, pm); m.castShadow = true; m.receiveShadow = true;
      // petal shape is drawn from the hinge inward (-z local) and up over the core
      m.position.set(0, 0, 0);
      g.add(m);
      core.add(g);
      petals.push(g);
    }
  }
  // fixer 2: the glow pouring out of the open core is a short additive column that fades out upward (vertex alpha),
  // not a 9 m evenly lit cone (it read as a lampshade); the core glint and bloom carry the brightness
  const shaftGeo = new THREE.CylinderGeometry(2.0, 1.1, 6, 14, 8, true);
  {
    const pa = shaftGeo.attributes.position, col = new Float32Array(pa.count * 4);
    for (let i = 0; i < pa.count; i++) {
      const v = (pa.getY(i) + 3) / 6; // 0 at the core, 1 at the top
      const a = Math.pow(1 - v, 2.2);
      col[i * 4] = 1; col[i * 4 + 1] = 1; col[i * 4 + 2] = 1; col[i * 4 + 3] = a;
    }
    shaftGeo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  }
  shaftMat.vertexColors = true;
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);
  shaft.position.set(0, 3.3, 0); shaft.name = 'core-shaft'; shaft.renderOrder = 2;
  core.add(shaft);
  const light = new THREE.PointLight(0xff7a26, 0, 34, 1.6);
  light.position.set(0, 2.5, 0);
  core.add(light);

  // ---- death chunk seeds: points over the body volume (rig frame)
  const chunkSeeds: THREE.Vector3[] = [];
  for (let i = 0; i < 150; i++) {
    const z = -15 + rng.range(0, 26), th = rng.range(-1.7, 1.7);
    const p = surf(th, z, new THREE.Vector3(), rng.range(0.2, 2.5));
    chunkSeeds.push(p);
  }
  for (let i = 0; i < 20; i++) chunkSeeds.push(V(rng.range(-0.6, 0.6), bodyTop(-12 + i) + rng.range(0.5, 3.5), -12 + i * 0.9));
  for (let i = 0; i < 10; i++) chunkSeeds.push(V(rng.range(-3.5, 3.5), rng.range(1.5, 5), 11 + rng.range(0, 6)));

  return { pose, body, ridge, head, tail, legs, core, coreMesh, petals, shaft, light, coreLocal, crackMat, slitMat, coreMat, shaftMat, hideMat, glbEmissive, usesGlb, chunkSeeds, tris: countTris(pose) };
}

/** petals and socket: vertex-coloured, so they need a RigMaterial even when the hide is the GLB */
let sharedRig: RigMaterial | null = null;
function hideMatFor(usesGlb: boolean, hide: THREE.MeshToonMaterial): THREE.MeshToonMaterial {
  if (!usesGlb) return hide;
  if (!sharedRig) sharedRig = new RigMaterial(0xff8a2a);
  return sharedRig;
}

// ---------------------------------------------------------------------------------------------------------------
// Code body
// ---------------------------------------------------------------------------------------------------------------
interface Parts { body: THREE.Group; head: THREE.Group; tail: THREE.Group; legs: THREE.Group[]; ridge: THREE.Group[] }
type R = Rng;

function buildCode(rng: R, mat: RigMaterial, crackMat: THREE.MeshBasicMaterial, P: Parts): void {
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rng.next() * a.length) % a.length];
  const bx = -PIV.body[0], by = -PIV.body[1], bz = -PIV.body[2];
  const shell = new PartBuilder(SLAG[1]);
  const p = new THREE.Vector3(), pT = new THREE.Vector3(), pZ = new THREE.Vector3();
  const T = new THREE.Vector3(), N = new THREE.Vector3(), Z = new THREE.Vector3();
  const basis = new THREE.Matrix4(), rx = new THREE.Matrix4();
  /** a plate on the body surface at (th, z): size [w along the arc, t thick, len along z], tilt lifts its back edge */
  const plateAt = (b: PartBuilder, th: number, z: number, w: number, t: number, len: number, tilt: number, c: number, lift: number, off: readonly number[]) => {
    surf(th, z, p); surf(th + 0.01, z, pT); surf(th, z + 0.05, pZ);
    T.subVectors(pT, p).normalize();
    Z.subVectors(pZ, p).normalize();
    N.crossVectors(T, Z).normalize();
    if (N.dot(pT.set(p.x, p.y - (BASE + 1), 0)) < 0) N.negate();
    Z.crossVectors(T, N).normalize();
    if (Z.z < 0) { T.negate(); Z.crossVectors(T, N).normalize(); }
    basis.makeBasis(T, N, Z);
    basis.setPosition(p.x + N.x * (t * 0.5 + lift) + off[0], p.y + N.y * (t * 0.5 + lift) + off[1], p.z + N.z * (t * 0.5 + lift) + off[2]);
    basis.multiply(rx.makeRotationX(tilt));
    b.add(chamferBoxGeometry(w, t, len, Math.min(t * 0.4, 0.16)), { c }, basis.clone());
  };
  // shingles: rows along z, brick-offset around the arc, overlapping like roof tiles, small gaps that glow
  const zStart = -15.6, zEnd = 10.6, step = 1.55;
  let row = 0;
  for (let z = zStart; z <= zEnd; z += step, row++) {
    const thMax = 1.78;
    // arc length of this row
    let arc = 0; const a0 = new THREE.Vector3(), a1 = new THREE.Vector3();
    for (let i = 0; i < 16; i++) { surf(-thMax + (2 * thMax * i) / 16, z, a0); surf(-thMax + (2 * thMax * (i + 1)) / 16, z, a1); arc += a0.distanceTo(a1); }
    const n = Math.max(3, Math.round(arc / 1.95));
    const dTh = (2 * thMax) / n;
    for (let i = 0; i < n; i++) {
      const th = -thMax + dTh * (i + 0.5 + (row % 2 ? 0.25 : -0.25)) + rng.range(-0.04, 0.04);
      if (Math.abs(th) > thMax) continue;
      const w = (arc / n) * rng.range(0.86, 0.98), len = step * rng.range(1.32, 1.5);
      const top = Math.cos(th) > 0.82;
      const c = top && rng.next() < 0.45 ? pick(ASH) : pick(SLAG);
      plateAt(shell, th, z + rng.range(-0.12, 0.12), w, rng.range(0.38, 0.55), len, rng.range(0.16, 0.3), c, 0.08 + 0.1 * (row % 2), [bx, by, bz]);
    }
  }
  // half-digested steel fused into the hide: bent girders and crushed plate
  for (let i = 0; i < 9; i++) {
    const th = rng.range(-1.5, 1.5), z = rng.range(-12, 8.5);
    surf(th, z, p);
    const yaw = rng.range(-180, 180), c = pick(STEEL);
    shell.frame([p.x + bx, p.y + by, p.z + bz], [rng.range(-25, 25) + (th * 57.3 * 0), yaw, th * -50], () => {
      if (i % 3 === 2) {
        shell.box([2.6, 0.18, 1.8], { at: [0, 0.2, 0], rot: [rng.range(-20, 20), 0, rng.range(-15, 15)], c, bevel: 0.05 });
        shell.box([1.6, 0.16, 1.2], { at: [0.9, 0.45, 0.3], rot: [30, 20, 25], c: STEEL[0], bevel: 0.04 });
      } else {
        // I-beam, bent in the middle, half buried
        const L = rng.range(3.5, 5.5), bend = rng.range(18, 40);
        for (const s of [-1, 1]) {
          shell.frame([s * L * 0.25, 0.25, 0], [0, 0, s * bend * 0.5], () => {
            shell.box([L * 0.52, 0.5, 0.08], { c, bevel: 0.02 });
            shell.box([L * 0.52, 0.08, 0.42], { at: [0, 0.25, 0], c, bevel: 0.02 });
            shell.box([L * 0.52, 0.08, 0.42], { at: [0, -0.25, 0], c, bevel: 0.02 });
          });
        }
      }
    });
  }
  // belly: a dark keel so no light shows from below
  shell.box([7.5, 1.6, 22], { at: [bx, 1.6 + by, -2.5 + bz], c: SLAG[0], bevel: 0.6, taper: [1.2, 1] });
  P.body.add(shell.bake(mat, 'hide'));

  // molten under-layer: a smooth inner skin just under the shingles (shows in the gaps)
  {
    const nTh = 22, nZ = 32, pos: number[] = [], idx: number[] = [];
    for (let j = 0; j <= nZ; j++) for (let i = 0; i <= nTh; i++) {
      const z = zStart - 0.3 + ((zEnd + 0.6 - zStart) * j) / nZ, th = -1.85 + (3.7 * i) / nTh;
      surf(th, z, p, 0.05);
      pos.push(p.x + bx, p.y + by, p.z + bz);
    }
    for (let j = 0; j < nZ; j++) for (let i = 0; i < nTh; i++) {
      const a = j * (nTh + 1) + i, b = a + 1, c = a + nTh + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, crackMat); m.name = 'magma';
    P.body.add(m);
  }

  // ridge: tall saw-edged rock plates, tilted, in three sections that lift and rattle
  const zs: number[] = [];
  for (let z = 4.6; z >= -13.6; z -= 1.45) zs.push(z);
  const sections = [new PartBuilder(SLAG[2]), new PartBuilder(SLAG[2]), new PartBuilder(SLAG[2])];
  zs.forEach((z, i) => {
    const s = z > 0.2 ? 0 : z > -6.4 ? 1 : 2;
    const b = sections[s], piv = PIV.ridge[s];
    const h = 1.8 + 4.0 * Math.pow(prof(z), 1.6) + rng.range(-0.4, 0.5), base = bodyTop(z) - 0.9;
    const w = 2.3 + rng.range(-0.2, 0.3), back = -1.1 - h * 0.12;
    const pts: V2[] = [[-w / 2, 0], [w / 2, 0], [w * 0.38, h * 0.52], [w * 0.22 + back * 0.3, h * 0.66], [w * 0.2 + back * 0.5, h * 0.78],
      [back * 0.6, h * 0.9], [back, h], [back - 0.25, h * 0.84], [-w / 2 - 0.1 + back * 0.4, h * 0.62], [-w / 2 - 0.05, h * 0.3]];
    const c = i % 4 === 1 ? ASH[1] : pick(SLAG.slice(1));
    b.prism(pts, rng.range(0.7, 1.05), { axis: 'x', at: [rng.range(-0.25, 0.25) - piv[0], base - piv[1], z - piv[2]], rot: [0, rng.range(-7, 7), rng.range(-9, 9)], c, bevel: 0.12 });
    // a smaller flanking plate every other one
    if (i % 2 === 0) b.prism([[-0.9, 0], [0.9, 0], [-0.2, h * 0.5], [-0.7, h * 0.42]], 0.5, { axis: 'x', at: [(i % 4 ? 1 : -1) * 1.05 - piv[0], base - 0.4 - piv[1], z - 0.6 - piv[2]], rot: [0, 0, (i % 4 ? 1 : -1) * 18], c: SLAG[3], bevel: 0.08 });
  });
  sections.forEach((b, i) => P.ridge[i].add(b.bake(mat, `ridge${i}`)));

  // head: blunt wedge of rock and fused steel, no face; slits are added by the caller
  {
    const b = new PartBuilder(SLAG[2]);
    const hx = -PIV.head[0], hy = -PIV.head[1], hz = -PIV.head[2];
    b.frame([hx, hy, hz + 10.6], [0, 0, 0], () => {
      // profile in (z, y), local z 0 at the neck
      b.prism([[-0.6, 1.0], [-0.6, 7.6], [2.6, 7.4], [5.6, 5.2], [7.7, 2.2], [7.9, 0.5], [6.6, 0.2], [2.0, 0.6]], 7.6, { axis: 'x', bevel: 0.35, c: SLAG[1] });
      b.prism([[0.4, 1.2], [0.4, 6.6], [4.6, 5.2], [6.8, 1.6], [6.0, 0.6], [2.0, 0.9]], 9.0, { axis: 'x', bevel: 0.3, c: SLAG[0] });
      // shingles over the brow
      for (let i = 0; i < 4; i++) for (const s of [-1, 0, 1]) {
        b.box([2.4, 0.45, 2.0], { at: [s * 2.3, 7.5 - i * 0.75, 0.4 + i * 1.45], rot: [18 + i * 8, 0, s * -14], c: i === 0 && s === 0 ? ASH[0] : SLAG[(i + s + 4) % 5], bevel: 0.12 });
      }
      // digging edge: crushed dark steel blade along the nose
      b.box([8.4, 0.5, 1.2], { at: [0, 0.7, 7.5], rot: [-12, 0, 0], c: STEEL[1], bevel: 0.1 });
      b.box([1.4, 0.35, 0.8], { at: [3.0, 1.2, 7.8], rot: [-30, 20, 10], c: STEEL[3], bevel: 0.06 });
      // cheek plates
      b.mirrorX(() => b.box([0.6, 3.6, 4.2], { at: [4.5, 2.7, 3.6], rot: [0, -12, -8], c: SLAG[3], bevel: 0.14, taper: [0.7, 0.8] }));
    });
    P.head.add(b.bake(mat, 'head'));
  }
  // tail: tapering stack of shingles
  {
    const b = new PartBuilder(SLAG[1]);
    for (let i = 0; i < 6; i++) {
      const w = 5.2 - i * 0.7, z = -0.5 - i * 1.35;
      b.box([w, 2.3 - i * 0.25, 1.9], { at: [0, 0.4 - i * 0.28, z], rot: [-14, 0, 0], c: SLAG[(i + 2) % 5], bevel: 0.2, taper: [0.75, 0.9] });
      b.box([w * 0.45, 0.6, 1.0], { at: [0, 1.6 - i * 0.4, z + 0.3], rot: [-26, 0, 0], c: i % 2 ? ASH[0] : SLAG[3], bevel: 0.1 });
    }
    P.tail.add(b.bake(mat, 'tail'));
  }
  // legs: short, thick, with spade feet
  PIV.legs.forEach((_, i) => {
    const b = new PartBuilder(SLAG[2]), s = i % 2 ? -1 : 1;
    b.box([2.9, 3.0, 3.2], { at: [s * 0.4, -0.9, 0], rot: [0, 0, s * -8], c: SLAG[1], bevel: 0.3, taper: [0.85, 0.9] });
    b.box([2.4, 0.5, 2.6], { at: [s * 0.7, 0.5, 0.2], rot: [-15, 0, s * -20], c: ASH[1], bevel: 0.12 });
    // spade: flat wide plate tipped forward, dark steel edge
    b.box([3.6, 0.55, 3.9], { at: [s * 0.5, -3.35, 0.5], rot: [8, 0, 0], c: SLAG[3], bevel: 0.18, taper: [0.8, 0.7] });
    b.box([3.4, 0.3, 0.6], { at: [s * 0.5, -3.45, 2.5], rot: [20, 0, 0], c: STEEL[1], bevel: 0.08 });
    for (const k of [-1, 0, 1]) b.cone(0.28, 0.9, { at: [s * 0.5 + k * 1.1, -3.55, 2.85], axis: 'z', c: STEEL[0], seg: 5 });
    P.legs[i].add(b.bake(mat, `leg${i}`));
  });
}

// ---------------------------------------------------------------------------------------------------------------
// GLB split by triangle centroid into the rig parts (geometry made relative to each pivot)
// ---------------------------------------------------------------------------------------------------------------
function splitGlb(src: THREE.BufferGeometry, mat: THREE.Material, P: Parts, coreLocal: THREE.Vector3): void {
  const pos = src.attributes.position as THREE.BufferAttribute, nor = src.attributes.normal as THREE.BufferAttribute, uv = src.attributes.uv as THREE.BufferAttribute | undefined;
  const nTri = pos.count / 3;
  // part ids: 0 body, 1 head, 2 tail, 3..6 legs, 7..9 ridge
  const parts: THREE.Group[] = [P.body, P.head, P.tail, ...P.legs, ...P.ridge];
  const pivs = [PIV.body, PIV.head, PIV.tail, ...PIV.legs, ...PIV.ridge];
  const sideTop = (z: number): number => { const t = Math.max(0, 1 - Math.pow((z + 0.5) / 15.5, 2)); return 6.0 + 4.9 * Math.sqrt(t); };
  const buckets: number[][] = parts.map(() => []);
  for (let t = 0; t < nTri; t++) {
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 3; k++) { cx += pos.getX(t * 3 + k); cy += pos.getY(t * 3 + k); cz += pos.getZ(t * 3 + k); }
    cx /= 3; cy /= 3; cz /= 3;
    let id = 0;
    if (cy < 4.0 && Math.abs(cx) > 2.6 && ((cz > 3.5 && cz < 11.5) || (cz > -11.8 && cz < -4.2))) id = 3 + (cz > 0 ? 0 : 2) + (cx > 0 ? 0 : 1);
    else if (Math.abs(cx) < 2.4 && cy > sideTop(cz) + 0.3 && cz > -13 && cz < 10.5) {
      if (Math.abs(cz - coreLocal.z) < 2.6) continue; // clear the ridge over the core hatch
      id = cz > 0.2 ? 7 : cz > -6.4 ? 8 : 9;
    } else if (cz > 11.4) id = 1;
    else if (cz < -12.4) id = 2;
    buckets[id].push(t);
  }
  buckets.forEach((tris, i) => {
    if (!tris.length) return;
    const pv = pivs[i];
    const P3 = new Float32Array(tris.length * 9), N3 = new Float32Array(tris.length * 9), U2 = uv ? new Float32Array(tris.length * 6) : null;
    tris.forEach((t, j) => {
      for (let k = 0; k < 3; k++) {
        const s = t * 3 + k, d = j * 3 + k;
        P3[d * 3] = pos.getX(s) - pv[0]; P3[d * 3 + 1] = pos.getY(s) - pv[1]; P3[d * 3 + 2] = pos.getZ(s) - pv[2];
        N3[d * 3] = nor.getX(s); N3[d * 3 + 1] = nor.getY(s); N3[d * 3 + 2] = nor.getZ(s);
        if (U2 && uv) { U2[d * 2] = uv.getX(s); U2[d * 2 + 1] = uv.getY(s); }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P3, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N3, 3));
    if (U2) g.setAttribute('uv', new THREE.BufferAttribute(U2, 2));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; m.name = `glb-${parts[i].name}`;
    parts[i].add(m);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Horde (29 Nov, R15): several Ridgebacks share ONE body. The first rig is built (and the GLB split) once; every
// further rig is a clone of its scene graph (geometry and the hide material shared) with its own glow materials, so
// each one can heat, open and die on its own. Dead ones are baked into one merged wreck mesh (bakeWreck).
// ---------------------------------------------------------------------------------------------------------------
let BASE_RIG: RidgebackRig | null = null;
export function makeRig(): RidgebackRig {
  const rig = BASE_RIG ? cloneRig(BASE_RIG) : (BASE_RIG = buildRidgeback());
  // budget pass 29 Nov: a far version of each split GLB part (machines/lod.ts), swapped in by camera distance
  rig.pose.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.name.startsWith('glb-')) addLod(m, 0.7, 70, 'ember'); });
  return rig;
}
function cloneRig(b: RidgebackRig): RidgebackRig {
  const pose = b.pose.clone(true) as THREE.Group;
  const crackMat = b.crackMat.clone(), slitMat = b.slitMat.clone(), coreMat = b.coreMat.clone(), shaftMat = b.shaftMat.clone();
  const hideMat = b.usesGlb ? (b.hideMat.clone() as THREE.MeshToonMaterial) : b.hideMat;
  const find = (name: string, mesh = false): THREE.Object3D => {
    let f: THREE.Object3D | null = null;
    pose.traverse((o) => { if (!f && o.name === name && ((o as THREE.Mesh).isMesh === true) === mesh) f = o; });
    return f!;
  };
  let light: THREE.PointLight | null = null;
  pose.traverse((o) => {
    const m = o as THREE.Mesh;
    if ((o as THREE.PointLight).isPointLight) light = o as THREE.PointLight;
    if (!m.isMesh) return;
    if (m.material === b.crackMat) m.material = crackMat;
    else if (m.material === b.slitMat) m.material = slitMat;
    else if (m.material === b.coreMat) m.material = coreMat;
    else if (m.material === b.shaftMat) m.material = shaftMat;
    else if (m.material === b.hideMat) m.material = hideMat;
  });
  return {
    pose, body: find('body') as THREE.Group, head: find('head') as THREE.Group, tail: find('tail') as THREE.Group,
    legs: [0, 1, 2, 3].map((i) => find(`leg${i}`) as THREE.Group), ridge: [0, 1, 2].map((i) => find(`ridge${i}`) as THREE.Group),
    core: find('core') as THREE.Group, coreMesh: find('core', true) as THREE.Mesh, petals: [0, 1, 2, 3].map((i) => find(`petal${i}`) as THREE.Group),
    shaft: find('core-shaft', true) as THREE.Mesh, light: light!, coreLocal: b.coreLocal.clone(), crackMat, slitMat, coreMat, shaftMat, hideMat,
    glbEmissive: b.usesGlb ? hideMat.emissive : null, usesGlb: b.usesGlb, chunkSeeds: b.chunkSeeds, tris: b.tris,
  };
}

/** round 6 (monster kinds, TEEN): the GLB's emissive map in grey (its brightest channel), so a kind can tint the glow
 *  between the hide plates its own colour (the map is orange). Made once, on first use; null when there is no map */
let grayEmap: THREE.Texture | null | undefined;
export function grayEmissiveMap(): THREE.Texture | null {
  if (grayEmap !== undefined) return grayEmap;
  grayEmap = null;
  const src = GLB?.emap;
  const img = src?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!src || !img || !img.width || typeof document === 'undefined') return null;
  try {
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height), a = d.data;
    for (let i = 0; i < a.length; i += 4) { const m = Math.max(a[i], a[i + 1], a[i + 2]); a[i] = m; a[i + 1] = m; a[i + 2] = m; }
    g.putImageData(d, 0, 0);
    const t = new THREE.CanvasTexture(cv);
    t.flipY = src.flipY; t.colorSpace = src.colorSpace; t.wrapS = src.wrapS; t.wrapT = src.wrapT; t.channel = src.channel;
    t.needsUpdate = true;
    grayEmap = t;
  } catch { grayEmap = null; }
  return grayEmap;
}
export const glbEmissiveMap = (): THREE.Texture | null => GLB?.emap ?? null;

let wreckMat: THREE.MeshToonMaterial | null = null;
const wreckByMap = new Map<THREE.Texture, THREE.MeshToonMaterial>();
/** the shared dark, cooled material of every wreck. round 7: `map` = a monster kind model's own texture (one material
 *  per texture, shared by its wrecks) */
export function wreckMaterial(map?: THREE.Texture | null): THREE.MeshToonMaterial {
  if (map && map !== GLB?.map) {
    let m = wreckByMap.get(map);
    if (!m) { m = new THREE.MeshToonMaterial({ color: 0x5a5652, map, gradientMap: rampTexture(), side: THREE.DoubleSide }); wreckByMap.set(map, m); }
    return m;
  }
  if (wreckMat) return wreckMat;
  wreckMat = GLB
    ? new THREE.MeshToonMaterial({ color: 0x4a4642, map: GLB.map, gradientMap: rampTexture(), side: THREE.DoubleSide })
    : new THREE.MeshToonMaterial({ color: 0x7a746e, vertexColors: true, gradientMap: rampTexture() });
  return wreckMat;
}
const _wm = new THREE.Matrix4(), _wn = new THREE.Matrix3(), _wv = new THREE.Vector3();
/** bake the rig's hide (body, ridge, head, tail, legs; no glow, no core) in its current pose into one geometry in
 *  the frame of `root` (called once at a death, not per frame) */
export function bakeWreck(rig: RidgebackRig, root: THREE.Object3D): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const P: number[] = [], N: number[] = [], C: number[] = [], U: number[] = [];
  const uvs = rig.usesGlb;
  rig.pose.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.material !== rig.hideMat || !m.visible) return;
    let g = m.geometry as THREE.BufferGeometry;
    if (g.index) g = g.toNonIndexed();
    _wm.multiplyMatrices(inv, m.matrixWorld);
    _wn.getNormalMatrix(_wm);
    const pa = g.attributes.position, na = g.attributes.normal, ca = g.attributes.color, ua = g.attributes.uv;
    for (let i = 0; i < pa.count; i++) {
      _wv.set(pa.getX(i), pa.getY(i), pa.getZ(i)).applyMatrix4(_wm); P.push(_wv.x, _wv.y, _wv.z);
      if (na) { _wv.set(na.getX(i), na.getY(i), na.getZ(i)).applyMatrix3(_wn).normalize(); N.push(_wv.x, _wv.y, _wv.z); } else N.push(0, 1, 0);
      if (uvs) { if (ua) U.push(ua.getX(i), ua.getY(i)); else U.push(0, 0); }
      else if (ca) C.push(ca.getX(i), ca.getY(i), ca.getZ(i)); else C.push(0.12, 0.11, 0.1);
    }
    if (g !== m.geometry) g.dispose();
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  if (uvs) out.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  else out.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  out.computeBoundingSphere();
  return out;
}
