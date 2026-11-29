/**
 * Effects and camera test stage (fx-test.html). A dusk plaza with Tremor (the real rig) as the Titan's legs and
 * coloured blocks standing in for the other four machines. Buttons fire each effect; "demo" plays a mini assembly
 * with the camera director.
 *
 * URL: ?fx=<name>&t=<seconds after firing>  ?demo=<seconds> (jump into the demo)  ?manual=1 (no clock: tests step)
 *      ?ui=0 hides the buttons  ?ink=0 turns the outline off  ?post=0 plain render
 * window.__fx: reset(), fire(name), step(seconds), demo(t), view(name), bench(), info(), fx, director, post
 */
import * as THREE from 'three';
import { PAL, TITAN, type Rig } from '../core/types';
import { cel } from '../gfx/materials';
import { createMachine } from '../machines';
import { preloadModels } from '../machines/models';
import { createFx } from '../fx';
import { createDirector, follow, type Shot } from '../camera';
import { inOutCubic, outCubic, outQuart, inQuad, outBack, smoothstep, inOutQuad, outExpo, linear, inCubic } from '../core/ease';

const q = new URLSearchParams(location.search);
const manual = q.get('manual') === '1';
const DT = 1 / 60;

// ------------------------------------------------------------ renderer, scene
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x8d6f9e, 140, 520);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.5, 1500);

// sky dome: violet overhead, rose and gold at the horizon, warm toward the sun (+X)
const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `varying vec3 vP; void main(){
    float h = clamp(vP.y, -0.1, 1.0);
    vec3 top = vec3(0.16, 0.10, 0.36), mid = vec3(0.55, 0.30, 0.55), hor = vec3(1.0, 0.62, 0.42);
    vec3 c = mix(hor, mid, smoothstep(0.0, 0.18, h)); c = mix(c, top, smoothstep(0.18, 0.7, h));
    float sun = max(0.0, dot(vP, normalize(vec3(0.8, 0.12, -0.55))));
    c += vec3(1.0, 0.7, 0.4) * pow(sun, 24.0) * 0.8 + vec3(1.0, 0.85, 0.6) * pow(sun, 400.0) * 3.0;
    gl_FragColor = vec4(c, 1.0); }`,
}));
sky.renderOrder = -10;
scene.add(sky);

const hemi = new THREE.HemisphereLight(0xc9b2ff, 0x5b4250, 1.05);
const sun = new THREE.DirectionalLight(0xffc690, 2.7);
sun.position.set(70, 34, -48); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 260 });
scene.add(sun, sun.target, hemi);

// ground: plaza, boulevard, lane marks
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), cel(0x6a5a78));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const road = new THREE.Mesh(new THREE.PlaneGeometry(44, 1400), cel(0x433b52));
road.rotation.x = -Math.PI / 2; road.position.y = 0.02; road.receiveShadow = true; scene.add(road);
const marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.5, 5), cel(0xe8d9b0), 120);
for (let i = 0; i < 120; i++) {
  const m = new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(i % 2 ? -11 : 11, 0.04, -300 + Math.floor(i / 2) * 10);
  marks.setMatrixAt(i, m);
}
marks.receiveShadow = true; scene.add(marks);
// a few town blocks for depth
for (let i = 0; i < 14; i++) {
  const h = 10 + ((i * 37) % 23), side = i % 2 ? -1 : 1;
  const b = new THREE.Mesh(new THREE.BoxGeometry(14, h, 12), cel(i % 3 ? 0xd9a8a0 : 0xe8c8a8));
  b.position.set(side * (44 + (i % 3) * 6), h / 2, -160 + i * 26); b.castShadow = true; b.receiveShadow = true; scene.add(b);
}

// ------------------------------------------------------------ the Titan stand-in
const titan = new THREE.Group(); scene.add(titan);
await preloadModels(); // real models before the rig is built (window.__ready is set at the end of this module)
const tremor: Rig = createMachine('tremor');
titan.add(tremor.root);
tremor.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
tremor.setFold('legs', 1); tremor.setGlow(0.8);

function block(color: number, w: number, h: number, d: number, y0: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), cel(color));
  body.position.y = y0 + h / 2; body.castShadow = true; body.receiveShadow = true;
  const trim = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, h * 0.12, 0.3), cel(PAL.gold));
  trim.position.set(0, y0 + h * 0.75, d / 2 + 0.1);
  const eye = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, 0.35, 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9fe8ff).multiplyScalar(3) }));
  eye.position.set(0, y0 + h * 0.55, d / 2 + 0.15);
  g.add(body, trim, eye);
  return g;
}
const core = block(PAL.paint.torrent, 11, 10, 7.4, 0);
const armR = block(PAL.paint.gantry, 4.2, 15, 4.4, -14.5);
const armL = block(PAL.paint.fathom, 4.6, 13, 5, -12.5);
const crest = block(PAL.paint.darter, 6, 4, 5, 0);
const parts = { core, armR, armL, crest } as const;
for (const [k, g] of Object.entries(parts)) { g.name = k; titan.add(g); }
const anchors = { core: TITAN.anchor.core, armR: TITAN.anchor.armR, armL: TITAN.anchor.armL, crest: TITAN.anchor.crest };
function assembled(): void {
  tremor.root.position.set(0, 0, 0); tremor.root.rotation.set(0, 0, 0); tremor.setFold('legs', 1); tremor.setPower(0); tremor.setGlow(0.8);
  for (const [k, g] of Object.entries(parts)) { g.position.copy(anchors[k as keyof typeof anchors]); g.rotation.set(0, 0, 0); g.visible = true; }
}
assembled();

// a small mover for trails and thrusters
const mover = new THREE.Group();
const moverBody = new THREE.Mesh(new THREE.ConeGeometry(1.2, 4, 6).rotateX(Math.PI / 2), cel(PAL.paint.darter));
moverBody.castShadow = true; mover.add(moverBody); mover.visible = false; scene.add(mover);
let moverT = -1;

// ------------------------------------------------------------ fx + director
const bundle = createFx(scene, renderer, camera);
const fx = bundle.fx;
const post = fx.post;
const director = createDirector(camera);
if (q.get('ink') === '0') post.ink(false);
if (q.get('post') === '0') post.enabled = false;

const VIEWS: Record<string, Shot> = {
  wide: { dur: 1, from: { pos: [34, 10, 44], look: [0, 12, 0], fov: 40 } },
  hero: { dur: 1, from: { pos: [16, 4, 34], look: [0, 15, 0], fov: 42 } },
  low: { dur: 1, from: { pos: [10, 1.5, 26], look: [0, 6, 0], fov: 46 } },
  side: { dur: 1, from: { pos: [46, 14, 4], look: [0, 14, 0], fov: 38 } },
  top: { dur: 1, from: { pos: [8, 52, 22], look: [0, 18, 0], fov: 40 } },
  shoulder: { dur: 1, from: { pos: [-16, 26, 22], look: [-7, 21, 0], fov: 38 } },
  far: { dur: 1, from: { pos: [60, 18, 70], look: [0, 10, 0], fov: 36 } },
  front: { dur: 1, from: { pos: [-14, 17, 34], look: [-14, 17, 0], fov: 40 } },
};
function view(name: string): void { director.cut(VIEWS[name] ?? VIEWS.wide); director.update(0); }

// ------------------------------------------------------------ effect catalogue
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const handles: { stop(): void }[] = [];
function stopHandles(): void { while (handles.length) handles.pop()!.stop(); }

const FX: Record<string, () => void> = {
  sparks: () => { view('wide'); fx.sparks(V(0, 13.8, 3.5), V(0, 0.6, 1), { count: 70, spread: 1.2 }); fx.light(V(0, 13.8, 8), { color: PAL.goldHot }); },
  dust: () => { view('wide'); fx.dust(V(10, 0, 14), { radius: 6 }); },
  debris: () => { view('wide'); fx.debris(V(10, 0, 14), { count: 18 }); fx.dust(V(10, 0, 14), { radius: 4, count: 10 }); },
  impact: () => { view('low'); fx.impact(V(4, 0, 8), { power: 1, radius: 8 }); director.shake(0.7); },
  steam: () => { view('shoulder'); fx.steam(V(-4.5, 23.5, 2), V(-0.3, 1, 0.6), { count: 14 }); fx.steam(V(4.5, 23.5, 2), V(0.3, 1, 0.6), { count: 14 }); fx.steam(V(-3, 13, 3), V(-1, 0.1, 0.5), { count: 10, size: 0.6 }); },
  ring: () => { view('wide'); fx.ring(V(0, 0, 0), { ground: true, radius: 22, life: 0.9 }); fx.ring(V(0, 19, 3.8), { radius: 9, normal: V(0, 0, 1), color: PAL.glow.torrent }); },
  arc: () => {
    view('shoulder');
    for (let i = 0; i < 3; i++) fx.arc(V(-5.5, 22.4 - i * 0.8, 2.2), V(-8.5, 21.6 - i * 1.4, 2.4), { color: PAL.glow.gantry, life: 0.6, jitter: 0.18 });
    fx.arc(V(0, 23.5, 3.7), V(0, 25.2, 3), { color: PAL.glow.darter, life: 0.6 });
  },
  trail: () => { view('wide'); mover.visible = true; moverT = 0; handles.push(fx.trail(mover, { color: PAL.glow.darter, width: 2.6, length: 0.6 }), fx.trail(mover, { color: 0xffffff, width: 0.6, length: 0.3, offset: V(0, 0, -1) }), fx.thruster(mover, { offset: V(0, 0, -2), dir: V(0, 0, -1), length: 4, radius: 0.8, color: 0x66ffd9 })); },
  burst: () => { view('hero'); fx.burst(V(0, 18, -14), { radius: 40 }); },
  glint: () => { view('wide'); fx.glint(V(0, 24.8, 3.8), { size: 4 }); fx.glint(V(-6.3, 22.4, 2.3), { size: 3, color: PAL.glow.gantry }); },
  thruster: () => {
    view('front');
    handles.push(fx.thruster(armR, { offset: V(-2.2, -6, 0), dir: V(-1, -0.2, 0), length: 6, radius: 1.1, color: 0xff9a3c }));
    handles.push(fx.thruster(armR, { offset: V(-2.2, -11, 0), dir: V(-1, -0.2, 0), length: 5, radius: 0.9, color: 0xff9a3c }));
  },
  light: () => { view('low'); fx.light(V(0, 12.5, 9), { color: PAL.glow.tremor, intensity: 140, range: 30, life: 1.5 }); },
  water: () => {
    view('wide'); core.position.set(0, 9, 10);
    handles.push(fx.waterJet(core, { offset: V(-2.2, 0, 0), dir: V(0, -1, 0.05), radius: 0.8 }), fx.waterJet(core, { offset: V(2.2, 0, 0), dir: V(0, -1, 0.05), radius: 0.8 }));
  },
  mist: () => { view('wide'); fx.mistWave(V(26, 0, 14), V(-1, 0, 0), { width: 16 }); handles.push(fx.emitter('mist', armL)); },
  dock: () => { view('shoulder'); fx.dock(V(-6.3, 22.4, 0.5), { color: PAL.glow.gantry, normal: V(-1, 0.3, 0.6), power: 1 }); director.shake(0.35); director.hitStop(0.08); },
  flash: () => { view('wide'); post.flash(0.9); },
  chroma: () => { view('wide'); post.chroma(1); post.radial(0.6, V(0, 14, 0)); },
  speed: () => { view('hero'); post.speedLines(1, V(0, 18, 0)); },
  letterbox: () => { view('hero'); post.letterbox(1, true); },
  tint: () => { view('wide'); post.tint(0xff9ad8, 1, true); post.letterbox(1, true); },
  power: () => { view('hero'); powerT = 0; },
};
let powerT = -1;

// ------------------------------------------------------------ demo: a mini assembly with the director
const demo = { on: false, t: 0, fired: new Set<string>() };
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const H = { coreJet: [] as { stop(): void; setThrottle(k: number): void }[], armRJet: null as null | { stop(): void }, mist: null as null | { stop(): void }, trails: [] as { stop(): void }[] };

const TREMOR_START = V(0, 0, -34);
const JUMP_T0 = 0.55, FOLD_T0 = 0.75, FOLD_T1 = 2.35, LAND = 2.4;
const CORE_T0 = 2.5, CORE_DOCK = 3.8, ARMR_DOCK = 4.6, ARML_DOCK = 5.0, CREST_DOCK = 6.2, POWER_T0 = 6.3, POSE_T = 7.4, END = 9.2;

function startDemo(): void {
  fx.reset('demo'); stopHandles(); demo.on = true; demo.t = 0; demo.fired.clear();
  assembled();
  for (const g of Object.values(parts)) g.visible = false;
  tremor.setFold('legs', 0); tremor.setGlow(0.3); tremor.root.position.copy(TREMOR_START);
  post.tint(0xffb0e0, 0.8); post.letterbox(1);
  fx.ring(V(0, 0.2, -34), { ground: true, radius: 26, life: 0.9, color: 0xffd97a });
  H.trails = [fx.trail(() => tremor.worldPos('hipR', tmp), { color: PAL.glow.tremor, width: 2.2, length: 0.5 })];
  director.play(SHOTS, { beats: BEATS });
}

const shotFollowTremor = follow(tremor.root);
const SHOTS: Shot[] = [
  // Call: whip from a chase cam into a low tracking side shot
  { name: 'call', at: 0, dur: 0.6, from: { pos: [0, 7, -62], look: [0, 4, -30], fov: 50 }, to: { pos: [14, 2.2, -38], look: [0, 4, -30], fov: 44 }, ease: inOutCubic },
  // Legs: close orbit on the split, rising with the vault
  { name: 'split', at: 0.6, dur: 1.65, blend: 0.2, orbit: { center: (o) => shotFollowTremor(o).setY(tremor.root.position.y + 7), radius: 26, radius2: 30, height: 1, height2: 4, from: 70, to: 25, ease: inOutQuad }, handheld: 0.4 },
  // landing at road level
  { name: 'land', at: 2.25, dur: 1.0, from: { pos: [9, 1.3, 22], look: [0, 9, 0], fov: 48, roll: -4 }, to: { pos: [8, 1.6, 19], look: [0, 10, 0], fov: 46, roll: 0 }, ease: outCubic },
  // Core: three-quarter rising with it
  { name: 'core', at: 3.0, dur: 1.0, blend: 0.25, from: { pos: [30, 6, 40], look: follow(core, [0, 4, 0]), fov: 42 }, to: { pos: [24, 20, 30], look: follow(core, [0, 4, 0]), fov: 38 }, ease: inOutCubic, handheld: 0.3 },
  // Arms: orbit round the torso, catching the right dock then whip to the left
  { name: 'arms', at: 4.0, dur: 1.25, blend: 0.15, orbit: { center: [0, 19, 0], radius: 46, height: 2, from: -40, to: 40, ease: inOutCubic }, handheld: 0.3 },
  // Crest: from above, snap to the face
  { name: 'crest', at: 5.25, dur: 0.75, blend: 0.2, from: { pos: [10, 46, 22], look: [0, 25, 0], fov: 40 }, to: { pos: [6, 38, 20], look: [0, 25, 0], fov: 38 }, ease: outCubic },
  { name: 'face', at: 6.0, dur: 0.45, from: { pos: [3, 26.5, 15], look: [0, 25.6, 0], fov: 34 }, to: { pos: [2.5, 26.3, 13.5], fov: 32 }, ease: outQuart },
  // Power up: fast crane up the body ending on the visor
  { name: 'crane', at: 6.45, dur: 1.0, from: { pos: [7, 2, 22], look: [0, 6, 0], fov: 44 }, to: { pos: [5, 28, 18], look: [0, 25, 0], fov: 38 }, ease: inOutCubic },
  // Pose: low wide hero angle, slow push in
  { name: 'pose', at: 7.45, dur: 1.75, from: { pos: [20, 1.6, 42], look: [0, 16, 0], fov: 44, roll: 3 }, to: { pos: [15, 2.2, 33], look: [0, 16.5, 0], fov: 42, roll: 0 }, ease: outCubic, handheld: 0.35 },
];
const BEATS = [
  { t: LAND, shake: 0.75, hitStop: 0.08 },
  { t: CORE_DOCK, shake: 0.45, hitStop: 0.075 },
  { t: ARMR_DOCK, shake: 0.4, hitStop: 0.07 },
  { t: ARML_DOCK, shake: 0.4, hitStop: 0.07 },
  { t: CREST_DOCK, shake: 0.35, hitStop: 0.07 },
  { t: POSE_T, shake: 0.6, hitStop: 0.06 },
];

function once(key: string, t: number, fn: () => void): void { if (demo.t >= t && !demo.fired.has(key)) { demo.fired.add(key); fn(); } }
const span = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));

function stepDemo(dt: number): void {
  if (!demo.on) return;
  const t0 = demo.t; demo.t += dt; const t = demo.t;
  // ---- Legs: drive in, vault, fold in the air, land
  const drive = span(t, 0, JUMP_T0);
  const z = TREMOR_START.z + (0 - TREMOR_START.z) * outCubic(span(t, 0, LAND));
  const jump = span(t, JUMP_T0, LAND);
  const y = jump > 0 && jump < 1 ? Math.sin(jump * Math.PI) * 9 * (1 - jump * 0.3) : 0;
  tremor.root.position.set(0, y, z);
  if (t < FOLD_T0) tremor.drive(dt, 20 * (1 - drive * 0.3), t);
  const u = span(t, FOLD_T0, FOLD_T1);
  tremor.setFold('legs', u);
  const cues = tremor.foldCues('legs');
  const uPrev = span(t0, FOLD_T0, FOLD_T1);
  for (const c of cues) if (c.u > uPrev && c.u <= u && u > 0) {
    tremor.worldPos(c.part ?? 'pelvis', tmp);
    if (c.fx === 'steam') fx.steam(tmp, V(0, 1, 0.3), { count: 8, size: 0.9 });
    else if (c.fx === 'sparks') { fx.sparks(tmp, V(0, 0.5, 1), { count: 26, spread: 1.4 }); fx.light(tmp.clone().add(V(0, 1, 4)), { color: PAL.goldHot, intensity: 60, life: 0.2 }); }
    else if (c.cue === 'ratchet' || c.cue === 'clank') fx.sparks(tmp, V(0, 1, 0.5), { count: 10, spread: 1.0, speed: 16 });
  }
  once('jumpdust', JUMP_T0, () => { fx.impact(V(0, 0, tremor.root.position.z), { power: 0.4, radius: 6 }); fx.dust(V(0, 0, tremor.root.position.z - 4), { radius: 5 }); });
  once('land', LAND, () => {
    fx.impact(V(0, 0, 0), { power: 1, radius: 10 }); fx.flash(0.12, 0xffe0a0); post.radial(0.35, V(0, 6, 0));
    fx.dock(tremor.worldPos('pelvis', tmp), { color: PAL.glow.tremor, power: 0.6 });
    H.trails.forEach((h) => h.stop());
  });
  // ---- Core: rises on its own water jet, drops onto the hips
  if (t >= CORE_T0) {
    core.visible = true;
    const k = span(t, CORE_T0, CORE_DOCK);
    const yy = k < 0.75 ? 2 + 21 * outCubic(k / 0.75) : 23 - 9 * inCubic((k - 0.75) / 0.25);
    core.position.set(0, yy, k < 0.65 ? 16 : 16 * (1 - outCubic((k - 0.65) / 0.35)));
    core.rotation.x = -0.35 * (1 - k);
  }
  once('corejet', CORE_T0, () => { H.coreJet = [fx.waterJet(core, { offset: V(-2.4, 0, 0), dir: V(0, -1, 0.1), radius: 0.8 }), fx.waterJet(core, { offset: V(2.4, 0, 0), dir: V(0, -1, 0.1), radius: 0.8 })]; });
  once('corejetoff', CORE_DOCK - 0.5, () => H.coreJet.forEach((h) => h.stop()));
  once('coredock', CORE_DOCK, () => { fx.dock(V(0, 14, 3.6), { color: PAL.glow.torrent, normal: V(0, 0.2, 1), power: 0.8 }); fx.steam(V(-4, 14, 2), V(-1, 0.4, 0.3)); fx.steam(V(4, 14, 2), V(1, 0.4, 0.3)); });
  // ---- Arms: right slides in on thrusters, left rolls in on mist
  if (t >= CORE_DOCK) {
    armR.visible = true; armL.visible = true;
    const kr = outQuart(span(t, CORE_DOCK, ARMR_DOCK)), kl = outQuart(span(t, CORE_DOCK + 0.3, ARML_DOCK));
    armR.position.set(TITAN.anchor.armR.x - 34 * (1 - kr), TITAN.anchor.armR.y + 3 * (1 - kr), 6 * (1 - kr));
    armL.position.set(TITAN.anchor.armL.x + 34 * (1 - kl), TITAN.anchor.armL.y - 6 * (1 - kl), 6 * (1 - kl));
    armL.rotation.z = (1 - kl) * Math.PI * 1.5;
  }
  once('armRjet', CORE_DOCK, () => { H.armRJet = fx.thruster(armR, { offset: V(-2.3, -6, 0), dir: V(-1, 0, 0), length: 7, radius: 1.2, color: 0xff9a3c }); H.trails.push(fx.trail(armR, { color: PAL.glow.gantry, width: 3, length: 0.35, offset: V(0, -6, 0) })); });
  once('armLmist', CORE_DOCK + 0.3, () => { H.mist = fx.emitter('mist', armL, { offset: V(0, -6, 0), size: 3 }); fx.mistWave(V(36, 6, 6), V(-1, 0, 0), { width: 14, speed: 18 }); H.trails.push(fx.trail(armL, { color: PAL.glow.fathom, width: 3, length: 0.35, offset: V(0, -5, 0) })); });
  once('armRdock', ARMR_DOCK, () => { H.armRJet?.stop(); fx.dock(V(-5.8, 22.4, 0.5), { color: PAL.glow.gantry, normal: V(-1, 0.2, 0.5), power: 0.8 }); fx.arc(V(-5.4, 23, 2.4), V(-8.6, 20, 2.4), { color: PAL.glow.gantry, life: 0.4 }); });
  once('armLdock', ARML_DOCK, () => { H.mist?.stop(); fx.dock(V(5.8, 22.4, 0.5), { color: PAL.glow.fathom, normal: V(1, 0.2, 0.5), power: 0.8 }); fx.arc(V(5.4, 23, 2.4), V(8.6, 20, 2.4), { color: PAL.glow.fathom, life: 0.4 }); H.trails.forEach((h) => h.stop()); });
  // ---- Crest: spirals up round the body and drops onto the neck
  if (t >= ARML_DOCK - 0.2) {
    crest.visible = true;
    const k = span(t, ARML_DOCK - 0.2, CREST_DOCK);
    const a = k * Math.PI * 3, r = 16 * (1 - outQuart(k));
    const yy = k < 0.75 ? 10 + 30 * outCubic(k / 0.75) : 40 - 15.2 * inQuad((k - 0.75) / 0.25);
    crest.position.set(Math.sin(a) * r, yy, Math.cos(a) * r);
    crest.rotation.y = a;
    if (k >= 1) crest.rotation.y = 0;
  }
  once('crestTrail', ARML_DOCK - 0.2, () => { H.trails.push(fx.trail(crest, { color: PAL.glow.darter, width: 2.2, length: 0.5, offset: V(0, 2, 0) })); });
  once('crestdock', CREST_DOCK, () => { fx.dock(V(0, 24.8, 2.6), { color: PAL.glow.darter, normal: V(0, 1, 0.4), power: 1 }); H.trails.forEach((h) => h.stop()); });
  // ---- Power up: lit front up the body, sockets flash in order, steam at every joint
  if (t >= POWER_T0) { const k = span(t, POWER_T0, POWER_T0 + 0.9); tremor.setPower(k); tremor.setGlow(0.8 + 0.4 * k); }
  const sockets: [number, number, number, number][] = [[0, 13.6, 4, PAL.glow.tremor], [-5.6, 22.4, 2.4, PAL.glow.gantry], [5.6, 22.4, 2.4, PAL.glow.fathom], [0, 24.6, 3.4, PAL.glow.darter]];
  sockets.forEach(([x, yy, zz, c], i) => once(`sock${i}`, POWER_T0 + 0.2 + i * 0.16, () => { fx.glint(V(x, yy, zz), { size: 3, color: c }); fx.light(V(x, yy, zz + 4), { color: c, intensity: 60, life: 0.3 }); }));
  once('vents', POWER_T0 + 0.5, () => { for (const [x, yy] of [[-3.4, 13], [3.4, 13], [-5.8, 21], [5.8, 21], [-3.4, 7.4], [3.4, 7.4]]) fx.steam(V(x, yy, 2), V(Math.sign(x) * 0.8, 0.6, 0.4), { count: 7, size: 0.7 }); });
  once('speed', POWER_T0, () => post.speedLines(0.8, V(0, 25, 0)));
  once('speedoff', POSE_T - 0.15, () => post.speedLines(0));
  once('visor', POSE_T - 0.25, () => { fx.glint(V(0, 26.2, 3.2), { size: 4.5, color: 0x9fe8ff, intensity: 4, life: 0.6 }); fx.flash(0.06, 0xbfefff); });
  // ---- Pose: shock ring, burst behind, flash
  once('pose', POSE_T, () => {
    fx.burst(V(0, 18, -16), { radius: 46, life: 1.8 });
    fx.ring(V(0, 0, 0), { ground: true, radius: 34, life: 1.1, width: 6 });
    fx.dust(V(0, 0, 0), { radius: 9, count: 26 });
    fx.flash(0.15, 0xfff0c0); post.chroma(0.5); post.radial(0.2, V(0, 16, 0));
  });
  once('end', END, () => { demo.on = false; post.letterbox(0); post.tint(0xffffff, 0); });
  // hip trails follow the machine's energy
  void tmp2; void linear; void outBack; void smoothstep; void outExpo;
}

// ------------------------------------------------------------ simulation step
function simStep(dt: number): void {
  const k = director.update(dt);
  const sdt = dt * k;
  stepDemo(sdt);
  if (moverT >= 0) {
    moverT += sdt;
    const a = moverT * 2.2;
    mover.position.set(Math.sin(a) * 20, 12 + Math.sin(a * 2) * 4, Math.cos(a) * 20 + 4);
    mover.lookAt(Math.sin(a + 0.1) * 20, 12 + Math.sin((a + 0.1) * 2) * 4, Math.cos(a + 0.1) * 20 + 4);
  }
  if (powerT >= 0) { powerT += sdt; tremor.setPower(Math.min(1, powerT / 1.2)); }
  fx.update(sdt);
  post.advance(dt);
}
function step(seconds: number): Record<string, unknown> {
  const n = Math.max(0, Math.round(seconds / DT));
  for (let i = 0; i < n; i++) simStep(DT);
  return frame();
}
function frame(): Record<string, unknown> {
  renderer.info.autoReset = false; renderer.info.reset();
  bundle.render(0);
  renderer.info.autoReset = true;
  return info();
}
function info(): Record<string, unknown> {
  const r = renderer.info.render;
  return { calls: r.calls, tris: r.triangles, shot: director.shotName, t: Math.round(demo.t * 100) / 100, ...fx.stats() };
}
function reset(): void {
  demo.on = false; fx.reset(); director.reset(); stopHandles(); assembled(); mover.visible = false; moverT = -1; powerT = -1;
  view('wide'); director.update(0);
}
function fire(name: string): Record<string, unknown> {
  reset();
  const f = FX[name]; if (!f) throw new Error(`no effect ${name}`);
  f();
  return frame();
}
function demoAt(t: number): Record<string, unknown> { reset(); startDemo(); return step(t); }

/** Draw-call cost of the effects layer: render with every system populated, compare with them hidden. */
function fxCalls(): Record<string, number> {
  reset(); FX.sparks(); FX.dust(); FX.ring(); FX.arc(); FX.trail(); FX.thruster(); FX.water(); FX.burst(); fx.debris(V(10, 0, 14)); step(0.2);
  renderer.info.autoReset = false;
  const count = (vis: boolean) => { fx.group.visible = vis; renderer.info.reset(); renderer.setRenderTarget(null); fx.prepare(); renderer.render(scene, camera); return renderer.info.render.calls; };
  const on = count(true), off = count(false);
  fx.group.visible = true; renderer.info.autoReset = true;
  return { withFx: on, withoutFx: off, fxCalls: on - off };
}

// ------------------------------------------------------------ UI + loop
const ui = document.getElementById('ui')!;
if (q.get('ui') === '0' || manual) ui.style.display = 'none';
for (const name of [...Object.keys(FX), 'demo', 'reset', 'ink']) {
  const b = document.createElement('button'); b.textContent = name;
  b.onclick = () => { if (name === 'demo') { reset(); startDemo(); } else if (name === 'reset') reset(); else if (name === 'ink') post.ink(post.scenePass.mat.uniforms.uInk.value ? false : true); else fire(name); };
  ui.appendChild(b);
}
const hud = document.getElementById('hud')!;
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); bundle.resize(innerWidth, innerHeight); });

reset();
if (q.has('fx')) { fire(q.get('fx')!); step(Number(q.get('t') ?? 0.1)); }
if (q.has('demo')) { demoAt(Number(q.get('demo'))); }

let paused = manual;
renderer.setAnimationLoop(() => {
  if (!paused) { simStep(DT); if (!demo.on && q.has('demo') && !manual) startDemo(); }
  bundle.render(0);
  if (!manual) hud.textContent = `${director.shotName}  t ${demo.t.toFixed(2)}  ${JSON.stringify(fx.stats())}`;
});

(window as unknown as { __fx: unknown }).__fx = {
  reset, fire, step, frame, info, view, demo: demoAt, startDemo, fxCalls, bench: (n?: number) => post.bench(n), fx, post, director, scene, camera, renderer, THREE,
  pause: (p = true) => { paused = p; },
};
(window as unknown as { __ready: boolean }).__ready = true;
