/**
 * The weapons' own meshes: every kind of thing is ONE InstancedMesh (one draw call however many are alive).
 *   fireball  noisy lobes that burn white -> orange -> dark red and roll into black smoke, then dissolve (opaque, inked);
 *             TEEN (R17): light grey see-through smoke (alpha ~0.4) that is gone within the lobe's ~1.2 s life
 *   wound     a molten-slag blister on the Ember: glowing core and cracks over a dark crust (orange: Ember only)
 *   scorch    a burnt ground mark
 *   shadow    a soft dark disc under a shell in flight
 *   tracer    an additive HDR streak (white, blue, gold; never orange)
 *   rocket / shell / drum / harpoon / drone / cable   cel-lit solid shapes
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cel } from '../../gfx/materials';
import { TEEN } from '../cast';

const NOISE = /* glsl */ `
float h31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm3(vec3 p) { return vn3(p) * 0.55 + vn3(p * 2.1 + 3.1) * 0.3 + vn3(p * 4.3 + 7.7) * 0.15; }
`;

// ------------------------------------------------------------------------------------------------ fireball
const FB_VERT = /* glsl */ `
attribute vec4 iFb; // age01, seed, heat (0..1.4), unused
varying vec3 vN; varying vec3 vP; varying vec4 vFb; varying vec3 vView;
${NOISE}
void main() {
  vFb = iFb;
  vec3 p = position;
  float n = fbm3(p * 1.7 + iFb.y * 13.0 + vec3(0.0, -iFb.x * 2.5, 0.0));
  p += normal * (n - 0.45) * 0.95;
  vP = position * 1.7 + iFb.y * 13.0;
  vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
  vView = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FB_FRAG = /* glsl */ `
varying vec3 vN; varying vec3 vP; varying vec4 vFb; varying vec3 vView;
${NOISE}
void main() {
  float t = vFb.x;
  float n = fbm3(vP * 1.3 + vec3(0.0, -t * 3.0, 0.0));
  float facing = clamp(dot(normalize(vN), vView), 0.0, 1.0);
  // soft billow edge (no polygon silhouette) that erodes as it ages: the smoke thins away and breaks up
  float n2 = fbm3(vP * 2.7 + vec3(0.0, -t * 4.0, 0.0));
  float body = facing * 0.85 + (n2 - 0.5) * 0.9;
  float th = 0.02 + smoothstep(0.3, 1.0, t) * 0.75;
  float alpha = smoothstep(th, th + 0.22, body);
  if (alpha < 0.01) discard;
  // fire burns out from the rim inward; the heart stays hot longest
  float burn = smoothstep(0.0, 0.55, t / max(0.25, vFb.z));
  float fire = smoothstep(burn - 0.15, burn + 0.12, facing * 0.75 + n * 0.45);
  // yellow-white heart, deep orange-red rim; the whole ball reddens and darkens as it cools
  vec3 core = mix(vec3(3.4, 2.6, 1.1), vec3(2.8, 1.25, 0.25), smoothstep(0.0, 0.18, t));
  vec3 rim = mix(vec3(2.2, 0.75, 0.12), vec3(1.1, 0.22, 0.04), smoothstep(0.0, 0.25, t));
  vec3 hot = mix(rim, core, pow(facing, 1.6));
  hot = mix(hot, vec3(0.7, 0.14, 0.03), smoothstep(0.2, 0.45, t));
  // licks of brighter flame across the surface, darker soot in the folds
  hot *= (0.45 + 0.75 * facing) * (0.7 + 0.6 * smoothstep(0.35, 0.75, n));
  float up = clamp(normalize(vN).y * 0.5 + 0.5, 0.0, 1.0);
  vec3 smoke = ${TEEN /* daytime harbour (level owner): sunlit dark-grey smoke, not a black hole in a bright scene */
    ? 'mix(vec3(0.40, 0.40, 0.41), vec3(0.80, 0.79, 0.77), up * (0.3 + 0.7 * n))'
    : 'mix(vec3(0.008, 0.008, 0.01), vec3(0.055, 0.052, 0.056), up * (0.3 + 0.7 * n))'};
  // a warm under-glow on the smoke while the fire is still in it
  smoke += vec3(0.5, 0.12, 0.02) * (1.0 - up) * (1.0 - smoothstep(0.2, 0.5, t));
  float fk = fire * (1.0 - smoothstep(0.35, 0.6, t));
  vec3 col = mix(smoke, hot, fk);
  ${TEEN /* R17 (kid-friendly owner): the fire stays solid and bright, the smoke it rolls into is light, see-through
    (about 0.4) and gone by the end of the lobe's short life */
    ? 'alpha *= mix(0.4, 1.0, fk) * (1.0 - smoothstep(0.45, 1.0, t));'
    : ''}
  gl_FragColor = vec4(col, alpha);
}`;

// ------------------------------------------------------------------------------------------------ wound
const WD_VERT = /* glsl */ `
attribute vec4 iW; // heat 0..1, seed, pulse phase, alpha
varying vec3 vL; varying vec4 vW; varying vec3 vN; varying vec3 vView;
void main() {
  vW = iW; vL = position;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
  vView = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const WD_FRAG = /* glsl */ `
uniform float uTime;
varying vec3 vL; varying vec4 vW; varying vec3 vN; varying vec3 vView;
${NOISE}
void main() {
  float heat = vW.x;
  float r = length(vL.xy);
  float n = fbm3(vL * 3.2 + vW.y * 11.0);
  float cracks = smoothstep(0.08, 0.0, abs(n - 0.5)) ;
  float molten = smoothstep(0.75, 0.05, r + (n - 0.5) * 0.6);
  float pulse = 0.82 + 0.18 * sin(uTime * 7.0 + vW.z * 6.28 + n * 4.0);
  vec3 crust = vec3(0.045, 0.038, 0.036) * (0.6 + 0.8 * clamp(vN.y * 0.5 + 0.5, 0.0, 1.0));
  vec3 glow = vec3(3.4, 1.05, 0.16) * (0.22 + 2.4 * heat) * pulse;
  float m = clamp(molten + cracks * 0.6 * (0.3 + heat), 0.0, 1.0);
  vec3 col = mix(crust, glow, m);
  gl_FragColor = vec4(col, 1.0);
}`;

// ------------------------------------------------------------------------------------------------ scorch and shadow
const DC_VERT = /* glsl */ `
attribute vec4 iD; // alpha, seed, kind (0 scorch, 1 shadow), glow
varying vec2 vUv; varying vec4 vD;
void main() { vUv = uv; vD = iD; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`;
const DC_FRAG = /* glsl */ `
varying vec2 vUv; varying vec4 vD;
${NOISE}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a;
  vec3 col;
  if (vD.z < 0.5) {
    float n = fbm3(vec3(p * 2.6, vD.y * 9.0));
    float ang = atan(p.y, p.x);
    float rays = 0.18 * vn3(vec3(ang * 3.0, vD.y * 5.0, 0.0));
    a = 1.0 - smoothstep(0.25, 0.95, r + (n - 0.5) * 0.45 - rays);
    col = mix(vec3(0.02, 0.018, 0.016), vec3(0.09, 0.075, 0.065), smoothstep(0.2, 0.9, r));
    // embers in the fresh scorch (fire colours: explosions only)
    col += vec3(2.2, 0.7, 0.12) * vD.w * smoothstep(0.62, 0.8, n) * (1.0 - r);
    a *= 0.92;
  } else {
    a = (1.0 - smoothstep(0.0, 1.0, r)) * 0.55;
    col = vec3(0.0);
  }
  a *= vD.x;
  if (a < 0.003) discard;
  gl_FragColor = vec4(col, a);
}`;

export interface WeaponMeshes {
  fireball: THREE.InstancedMesh; fbAttr: THREE.InstancedBufferAttribute;
  wound: THREE.InstancedMesh; woundAttr: THREE.InstancedBufferAttribute; woundTime: { value: number };
  decal: THREE.InstancedMesh; decalAttr: THREE.InstancedBufferAttribute;
  tracer: THREE.InstancedMesh;
  rocket: THREE.InstancedMesh; shell: THREE.InstancedMesh; drum: THREE.InstancedMesh; harpoon: THREE.InstancedMesh;
  drone: THREE.InstancedMesh; cable: THREE.InstancedMesh;
  /** every mesh, for visibility toggles and dispose */
  all: THREE.InstancedMesh[];
}

function inst(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, name: string): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, cap);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; m.name = name;
  return m;
}
function attr(m: THREE.InstancedMesh, name: string, cap: number): THREE.InstancedBufferAttribute {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
  m.geometry.setAttribute(name, a);
  return a;
}
function colorize(m: THREE.InstancedMesh, hex: number): void {
  const c = new THREE.Color(hex);
  for (let i = 0; i < m.instanceMatrix.count; i++) m.setColorAt(i, c);
}

/** solid shapes, each along +Z (nose at +Z), origin at the middle, in metres */
function rocketGeo(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(0.17, 0.17, 1.5, 8); body.rotateX(Math.PI / 2);
  const nose = new THREE.ConeGeometry(0.17, 0.5, 8); nose.rotateX(Math.PI / 2); nose.translate(0, 0, 1.0);
  const parts: THREE.BufferGeometry[] = [body, nose];
  for (let i = 0; i < 4; i++) {
    const f = new THREE.BoxGeometry(0.03, 0.34, 0.4); f.translate(0, 0.28, -0.55); f.rotateZ((i * Math.PI) / 2 + Math.PI / 4);
    parts.push(f);
  }
  const nozzle = new THREE.CylinderGeometry(0.12, 0.16, 0.18, 8); nozzle.rotateX(Math.PI / 2); nozzle.translate(0, 0, -0.84);
  parts.push(nozzle);
  return mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
}
function shellGeo(): THREE.BufferGeometry {
  // a fat ogive: flat base, straight body, round nose, a driving band
  const pts: THREE.Vector2[] = [];
  pts.push(new THREE.Vector2(0, -0.5), new THREE.Vector2(0.24, -0.5), new THREE.Vector2(0.26, -0.44), new THREE.Vector2(0.26, -0.3), new THREE.Vector2(0.29, -0.28), new THREE.Vector2(0.29, -0.22), new THREE.Vector2(0.26, -0.2), new THREE.Vector2(0.26, 0.05));
  for (let i = 1; i <= 7; i++) { const a = (i / 7) * Math.PI / 2; pts.push(new THREE.Vector2(0.26 * Math.cos(a), 0.05 + 0.45 * Math.sin(a))); }
  const g = new THREE.LatheGeometry(pts, 10); g.rotateX(Math.PI / 2);
  return g.toNonIndexed();
}
function drumGeo(): THREE.BufferGeometry {
  const c = new THREE.CylinderGeometry(0.5, 0.5, 1.1, 12);
  const r1 = new THREE.CylinderGeometry(0.55, 0.55, 0.1, 12); r1.translate(0, 0.42, 0);
  const r2 = new THREE.CylinderGeometry(0.55, 0.55, 0.1, 12); r2.translate(0, -0.42, 0);
  const g = mergeGeometries([c.toNonIndexed(), r1.toNonIndexed(), r2.toNonIndexed()])!;
  g.rotateZ(Math.PI / 2); // axis across the flight (it tumbles end over end)
  return g;
}
function harpoonGeo(): THREE.BufferGeometry {
  const shaft = new THREE.CylinderGeometry(0.07, 0.07, 2.4, 6); shaft.rotateX(Math.PI / 2);
  const head = new THREE.ConeGeometry(0.2, 0.7, 6); head.rotateX(Math.PI / 2); head.translate(0, 0, 1.55);
  const parts = [shaft.toNonIndexed(), head.toNonIndexed()];
  for (let i = 0; i < 3; i++) {
    const b = new THREE.BoxGeometry(0.05, 0.42, 0.08); b.rotateX(-0.6); b.translate(0, 0.2, 1.05); b.rotateZ((i * Math.PI * 2) / 3);
    parts.push(b.toNonIndexed());
  }
  const eye = new THREE.TorusGeometry(0.12, 0.035, 4, 8); eye.translate(0, 0, -1.25);
  parts.push(eye.toNonIndexed());
  return mergeGeometries(parts)!;
}
function droneGeo(): THREE.BufferGeometry {
  const body = new THREE.BoxGeometry(0.5, 0.18, 0.6);
  const a1 = new THREE.BoxGeometry(1.2, 0.05, 0.08); a1.rotateY(Math.PI / 4);
  const a2 = new THREE.BoxGeometry(1.2, 0.05, 0.08); a2.rotateY(-Math.PI / 4);
  const parts = [body.toNonIndexed(), a1.toNonIndexed(), a2.toNonIndexed()];
  for (const [x, z] of [[0.42, 0.42], [-0.42, 0.42], [0.42, -0.42], [-0.42, -0.42]]) { const r = new THREE.CylinderGeometry(0.22, 0.22, 0.02, 8); r.translate(x, 0.06, z); parts.push(r.toNonIndexed()); }
  return mergeGeometries(parts)!;
}

export function createWeaponMeshes(caps: { fireball: number; wound: number; decal: number; tracer: number; rocket: number; shell: number; drum: number; harpoon: number; drone: number; cable: number }): WeaponMeshes {
  const fbGeo = new THREE.IcosahedronGeometry(1, 2);
  const fbMat = new THREE.ShaderMaterial({ vertexShader: FB_VERT, fragmentShader: FB_FRAG, transparent: true, depthWrite: false });
  const fireball = inst(fbGeo, fbMat, caps.fireball, 'wpn.fireball');
  fireball.renderOrder = 12;
  const fbAttr = attr(fireball, 'iFb', caps.fireball);

  const wGeo = new THREE.IcosahedronGeometry(1, 2); wGeo.scale(1, 1, 0.32);
  const woundTime = { value: 0 };
  const wMat = new THREE.ShaderMaterial({ vertexShader: WD_VERT, fragmentShader: WD_FRAG, uniforms: { uTime: woundTime }, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const wound = inst(wGeo, wMat, caps.wound, 'wpn.wound');
  const woundAttr = attr(wound, 'iW', caps.wound);

  const dGeo = new THREE.PlaneGeometry(2, 2); dGeo.rotateX(-Math.PI / 2);
  const dMat = new THREE.ShaderMaterial({ vertexShader: DC_VERT, fragmentShader: DC_FRAG, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const decal = inst(dGeo, dMat, caps.decal, 'wpn.decal');
  decal.renderOrder = 2;
  const decalAttr = attr(decal, 'iD', caps.decal);

  const tGeo = new THREE.BoxGeometry(1, 1, 1);
  const tMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const tracer = inst(tGeo, tMat, caps.tracer, 'wpn.tracer');
  tracer.renderOrder = 22;
  colorize(tracer, 0xffffff);

  const rocket = inst(rocketGeo(), cel(0xffffff), caps.rocket, 'wpn.rocket'); colorize(rocket, 0xd8dde4);
  const shell = inst(shellGeo(), cel(0xffffff), caps.shell, 'wpn.shell'); colorize(shell, 0x6b7064);
  const drum = inst(drumGeo(), cel(0xffffff), caps.drum, 'wpn.drum'); colorize(drum, 0x4a5560);
  const harpoon = inst(harpoonGeo(), cel(0xffffff), caps.harpoon, 'wpn.harpoon'); colorize(harpoon, 0xb8c0c8);
  const drone = inst(droneGeo(), cel(0xffffff), caps.drone, 'wpn.drone'); colorize(drone, 0xffd640);
  const cGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true); cGeo.rotateX(Math.PI / 2);
  const cable = inst(cGeo, cel(0xffffff), caps.cable, 'wpn.cable'); colorize(cable, 0x9aa4ae);
  return {
    fireball, fbAttr, wound, woundAttr, woundTime, decal, decalAttr, tracer, rocket, shell, drum, harpoon, drone, cable,
    all: [fireball, wound, decal, tracer, rocket, shell, drum, harpoon, drone, cable],
  };
}
