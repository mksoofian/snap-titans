/**
 * Snap Titans combine sandbox (combine-sandbox.html). Piece 1: the five machines at true size as grey boxes, and
 * TITAN v2 built from exactly the same 35 blocks. Piece 2: view 'combine' plays the burst-and-relock assembly from the
 * vehicles to the picked combo (assemble.ts: one routine, six beats CALL, CLUSTER, BURST, BUILD, LOCK, RISE).
 * Combo picker piece: the panel lists the spec's eight combos (unmapped ones greyed, "not mapped yet"); Split and
 * Combine buttons in the combine view. Only the machines the combo names are drawn there (combine.ts TAKING_PART_ONLY);
 * their modules with no socket park beside the combo as drones (combine.ts parkSpots / withParking).
 *
 * URL params and window.__sb.set({...}) take the same keys:
 *   view      vehicles | titan | combine   cam   front | side | top | threeq
 *             (vehicles face +X in a row, so 'front' shows their profiles and 'side' looks down the row)
 *   labels    0 | 1  piece labels           com   0 | 1  centre of mass, drop line and footprint
 *   colossus  0 | 1  50 m Colossus box      ref   0 | 1  approved TITAN picture beside the titan view
 *   focus     '' | KITSUNE ...  frame one vehicle in the vehicles view (also: click its row in the panel)
 *   t         seconds into the combine (clamped to 0..total)    play  0 | 1    slow  0 | 1 (0.25x)
 *   pace      game | spec | real  combine timing (default game): game = the real speed caps times one factor so the
 *             run lasts GAME_TARGET_S (combine.ts, 25 s); spec = fast, ~10 s; real = true speed caps (assemble.ts REAL)
 *   panel     0 | 1  0 hides the panel and every label (clean captures; the framing then uses the whole width)
 *   mpp       metres per pixel for the front, side and top cameras (default 0 = fit the content). With mpp > 0 the
 *             ground sits 12 % above the bottom edge in the front and side views, so two combos captured with the same
 *             mpp and viewport are drawn at the same scale and camera distance (e.g. TITAN v2 and CHIMERA v2 side-on)
 *   combo     a combo id from data.ts COMBO_LIST (default TITAN_V2): ZARATAN SERKET TALOS ROC TARASQUE SATYR TITAN_V2
 *             CHIMERA_V2. Only a mapped id (a socket map in data.ts COMBOS) is picked; an unmapped or unknown id is
 *             ignored (no throw, the current pick stays). The finished-form view (view=titan) shows the pick.
 *   phase     build | split   combine view: build = vehicles to the combo (t 0..total of the pace's plan); split = the
 *             combo back to its vehicles, the build played backwards (t 0..split total; the plan of SPLIT_PACE[pace]
 *             in combine.ts: game -> spec, spec -> spec, real -> real). Changing phase without t starts it at t = 0.
 * Exact calls (combo picker piece):
 *   pick a combo           __sb.set({combo: 'TITAN_V2'})          or ?combo=TITAN_V2
 *   start a split          __sb.set({view: 'combine', phase: 'split', t: 0, play: true})   or ?view=combine&phase=split
 *   a split frame          __sb.set({view: 'combine', phase: 'split', t: 5})
 *   build again (fast)     __sb.set({phase: 'build', pace: 'spec', t: 0, play: true})
 *   read the split check   __sb.info().anim.split   -> {pace, total, keys, maxPosErr, maxRotErr, ok}
 *   picker state           __sb.info().combo, __sb.info().combos [{id, name, kind, mapped, machines, height_m}],
 *                          __sb.info().anim.phase, __sb.info().anim.parked (keys parked as drones)
 * set() renders synchronously and returns the new state: __sb.set({view:'combine', t: 4.2}) draws exactly that frame.
 * Combine view, 3/4 camera: a DIRECTOR camera, a pure function of (pace, t, viewport): wide on the start ring, tight on
 * the build site and the burst cloud, then it eases out with RISE to frame the standing TITAN head to feet. Orbiting or
 * zooming stops it until Restart or a camera button. Front, side and top stay fixed cameras.
 * Finished-form checks (titan view panel, __sb.info().titan.checks): TITAN v2 keeps its own; a four-legged map (data.ts
 * SocketMap.feet: CHIMERA v2) gets measure.ts quadChecks (four feet, support polygon and CoM margin, loads, pressure,
 * cockpits, carapace, tails, beak, horns, size); every combo also gets the overlap and floating checks (report only
 * for TITAN v2). A check with info: true is shown as information (an 'i', neither pass nor fail); its ok field still says
 * whether the condition holds (TITAN v2's overlap and floating lines: false, the saddle is by design), so a script that
 * counts failures skips info entries. An owner ruling a map carries (data.ts SocketMap.rulings, by check id: CHIMERA
 * v2's crew cluster and carapace, rulings of 23 Nov 2026) or a call it still waits on (SocketMap.decisions: shown
 * pending) is added to that check's note; the check's result stays as measured.
 * The combine panel adds the strict BUILD clip readout (assemble.ts buildClip):
 * pass/fail for a map with buildClip (CHIMERA v2), the number only for others; __sb.info().anim.buildClip = {depth, a, b,
 * t, limit, ok, samples, pairs: every pair over the limit [{a, b, depth, t, t0, t1, dur}], deepest first}.
 * A placement may bend a piece's middle joint (data.ts Placement.knee: CHIMERA v2's forelegs): the block is drawn as its
 * two halves, and in the combine it bends from straight (its vehicle) to the socket's knee as it docks (PoseOut.knee).
 * window.__sb.info() gives draw calls, stats and checks (.anim: pace, total, beats, lie, checks of the current pace,
 * directed, peakSpeeds {game, spec, real} per travel mode, paces {game, spec, real}: total, beats, checks, k, caps, g,
 * pacing {gap, gapAt, jackOnly, jackOnlyAt} (BUILD), clashes (worst ten block clashes: pieces, depth, duration, time));
 * window.__sb.anim.sample(t) lists every block's {key, pos, travel, state} at phase time t; window.__sb.caption() gives
 * the current {combo, beat, t, total, text, pace, phase, planPace, k, beats} (combo: the pick's display name) (beat and beats in phase time; a split's beats
 * read LOWER, UNLOCK, UNBUILD, REFORM, PART, CLEAR).
 * Each pace is planned (with its checks) on first use only: the vehicles and titan views load without any planning;
 * opening the combine plans the current pace first (a few seconds, with a 'Computing...' note when done from the page),
 * and the pace buttons plan theirs when pressed. set() and the __sb calls plan synchronously; info().anim fields plan on
 * first read, so serializing the whole of info() plans all three paces (about 10 s, once).
 * window.__ready = true after the first render. It renders on change (orbit, hover, set); a RAF loop runs only while
 * the combine plays and stops at the end.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COMBO_LIST, COMBOS, MACHINES, ORDER, PIECE_BY_ID, PIECES, VEHICLES, type ComboId, type MachineId, type Piece, type Placement } from './data';
import type { Mat3, Vec3 } from './math';
import { buildClip, clashScan, lowestOf, MOVE_MODES, pacing, peakSpeeds, type AnimCheck, type BeatName, type BuildClip, type ClashReport, type Pace, type Pacing, type PeakReport, type Plan, type PoseOut } from './assemble';
import { comboChecks, comboInfo, comboPacePlan, isMapped, parkedOf, REAL_TWEAKS, SPLIT_PACE, TAKING_PART_ONLY } from './combine';
import {
  boxCorners, boxesOf, bounds, comOf, EDGE_PAIRS, formChecks, formStats, pieceBoxes, worldCorners, placeForm, supportHull, validate,
  vehicleStat, type Bounds, type Check, type FormStats, type VehicleStat, type WorldPiece,
} from './measure';

type View = 'vehicles' | 'titan' | 'combine';
type CamName = 'front' | 'side' | 'top' | 'threeq';
type Phase = 'build' | 'split';
interface State { view: View; cam: CamName; labels: boolean; com: boolean; colossus: boolean; ref: boolean; focus: '' | MachineId; t: number; play: boolean; slow: boolean; pace: Pace; panel: boolean; combo: ComboId; phase: Phase; mpp: number }
type Patch = Partial<Record<keyof State, unknown>>;

const VIEWS: View[] = ['vehicles', 'titan', 'combine'];
const CAMS: CamName[] = ['front', 'side', 'top', 'threeq'];
const PACES: Pace[] = ['game', 'spec', 'real'];
const DEFAULT_COMBO: ComboId = 'TITAN_V2'; // the default pick (the only place main.ts names a combo)
const state: State = { view: 'vehicles', cam: 'threeq', labels: false, com: false, colossus: false, ref: false, focus: '', t: 0, play: false, slow: false, pace: 'game', panel: true, combo: DEFAULT_COMBO, phase: 'build', mpp: 0 };
const REF_COMBO: ComboId = DEFAULT_COMBO; // the approved reference picture (Ref picture) shows the default pick
const comboName = () => COMBOS[state.combo]!.name;
const COLOSSUS: Vec3 = [16, 50, 10]; // assumed footprint for the 50 m Colossus scale box
const PAD_LEFT = 316;                // px kept clear for the panel when framing

// ---------- DOM ----------
const stage = document.getElementById('stage')!;
const labelLayer = document.getElementById('labels')!;
const panel = document.getElementById('panel')!;
const refBox = document.getElementById('ref')!;
const refImg = refBox.querySelector('img')!;

// ---------- renderer, scene, lights ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.insertBefore(renderer.domElement, labelLayer);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#e9ebee');
scene.fog = new THREE.Fog('#e9ebee', 200, 600); // distances set when framing
scene.add(new THREE.HemisphereLight('#ffffff', '#b3ad9f', 1.9));
const sun = new THREE.DirectionalLight('#fff3df', 2.3);
const SUN_DIR = new THREE.Vector3(-0.5, 1, 0.8).normalize();
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshLambertMaterial({ color: '#dde0e3' }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
function grid(size: number, step: number, color: string, opacity: number, y: number): void {
  const pts: number[] = [], h = size / 2;
  for (let v = -h; v <= h + 1e-6; v += step) pts.push(-h, y, v, h, y, v, v, y, -h, v, y, h);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })));
}
grid(240, 1, '#a3a9b1', 0.32, 0.004); // 1 m minor
grid(400, 10, '#6a717b', 0.6, 0.008); // 10 m major

// ---------- pieces: one mesh per instance, geometry shared by a mirrored pair ----------
const toMat4 = (m: Mat3, t: Vec3) => new THREE.Matrix4().set(m[0], m[1], m[2], t[0], m[3], m[4], m[5], t[1], m[6], m[7], m[8], t[2], 0, 0, 0, 1);
const matCache = new Map<string, THREE.MeshLambertMaterial>();
function matFor(p: Piece): THREE.MeshLambertMaterial {
  const k = `${p.machine}:${p.kind}`;
  let m = matCache.get(k);
  if (!m) {
    const c = new THREE.Color(MACHINES[p.machine].color);
    if (p.kind === 'core') c.multiplyScalar(0.62); // cores slightly darker (linear space)
    m = new THREE.MeshLambertMaterial({ color: c });
    matCache.set(k, m);
  }
  return m;
}
const hiCache = new Map<string, THREE.MeshLambertMaterial>();
function hiMatFor(p: Piece): THREE.MeshLambertMaterial {
  const k = `${p.machine}:${p.kind}`;
  let m = hiCache.get(k);
  if (!m) { m = matFor(p).clone(); m.emissive.set('#3a3a3a'); hiCache.set(k, m); }
  return m;
}
function geomFor(p: Piece, knee = 0): THREE.BufferGeometry {
  const parts = pieceBoxes(p, knee).map((sb) => new THREE.BoxGeometry(sb.s[0], sb.s[1], sb.s[2]).applyMatrix4(toMat4(sb.m, sb.c)));
  return parts.length === 1 ? parts[0] : mergeGeometries(parts)!;
}
// a piece with a middle joint (hinge 'mid') draws its knee: one geometry per knee angle (0.1 deg steps), made on use
const kneeGeo = new Map<string, THREE.BufferGeometry>();
function geomAt(p: Piece, knee = 0): THREE.BufferGeometry {
  if (!knee || p.hinge !== 'mid') return baseGeo.get(p.id)!;
  const k = Math.round(knee * 10) / 10, id = `${p.id}|${k}`;
  let g = kneeGeo.get(id);
  if (!g) { g = geomFor(p, k); kneeGeo.set(id, g); }
  return g;
}
/** Draw a block with its knee at `knee` degrees (swaps the mesh geometry; no-op for other pieces). */
function setKnee(key: string, knee = 0): void {
  const mesh = meshes.get(key)!, p = pieceOf(key);
  if (p.hinge !== 'mid') return;
  const g = geomAt(p, knee);
  if (mesh.geometry !== g) mesh.geometry = g;
}
const meshes = new Map<string, THREE.Mesh>();
const baseGeo = new Map<string, THREE.BufferGeometry>();
for (const p of PIECES) {
  const g = geomFor(p);
  baseGeo.set(p.id, g);
  for (let i = 0; i < p.count; i++) {
    const mesh = new THREE.Mesh(g, matFor(p));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.userData.key = `${p.id}#${i}`;
    meshes.set(mesh.userData.key, mesh);
    scene.add(mesh);
  }
}
const meshList = [...meshes.values()];

// ---------- forms ----------
interface Group { id: string; wps: WorldPiece[]; b: Bounds; machine?: MachineId }
interface Form {
  view: View; wps: WorldPiece[]; byKey: Map<string, WorldPiece>; groups: Group[]; stats: FormStats;
  ruler: { x: number; z: number; h: number; zBack?: number }; soldier: Vec3; colossus: Vec3;
}
function makeForm(view: View, groups: Group[], ruler: Form['ruler'], soldier: Vec3, colossus: Vec3): Form {
  const wps = groups.flatMap((g) => g.wps);
  return { view, wps, byKey: new Map(wps.map((w) => [w.key, w])), groups, stats: formStats(wps), ruler, soldier, colossus };
}
function buildVehicles(): Form {
  const GAP = 4;
  let cursor = 0;
  const slots: { id: MachineId; ox: number; oz: number }[] = [];
  for (const id of ORDER) {
    const lb = bounds(placeForm(VEHICLES[id])); // local: faces +Z; the row turns them to face +X (yaw 90: z -> x, x -> -z)
    const ox = cursor - lb.min[2];
    slots.push({ id, ox, oz: (lb.max[0] + lb.min[0]) / 2 });
    cursor = ox + lb.max[2] + GAP;
  }
  const shift = -(cursor - GAP) / 2;
  const groups = slots.map(({ id, ox, oz }) => {
    const wps = placeForm(VEHICLES[id], [ox + shift, 0, oz], 90);
    return { id, wps, b: bounds(wps), machine: id };
  });
  const b = bounds(groups.flatMap((g) => g.wps));
  const rx = b.min[0] - 3;
  return makeForm('vehicles', groups, { x: rx, z: b.max[2] + 2, h: 10 }, [b.max[0] + 2.5, 0, 1], [rx - 4 - COLOSSUS[0] / 2, COLOSSUS[1] / 2, b.min[2] - 2 - COLOSSUS[2] / 2]);
}
function buildTitan(): Form {
  const wps = placeForm(COMBOS[state.combo]!.placements);
  const b = bounds(wps);
  // ruler front-left and soldier front-right stay clear of the body in the front, side and 3/4 views
  const rx = b.min[0] - 4;
  // ruler: 30 m for TITAN v2 (as before), 15 m for a combo under 20 m (so it does not shrink the form in the frame)
  return makeForm('titan', [{ id: comboName(), wps, b }], { x: rx, z: b.max[2] + 3, h: COMBOS[state.combo]!.height_m > 20 ? 30 : 15, zBack: b.min[2] - 2 }, [b.max[0] + 2.5, 0, b.max[2] + 1.5],
    [rx - 4 - COLOSSUS[0] / 2, COLOSSUS[1] / 2, b.min[2] - 2 - COLOSSUS[2] / 2]);
}
// combine: the plans (pure, assemble.ts), one per pace; the form only frames the run and places the scale references.
// Lazy: a pace is planned (with its checks, peaks, pacing and clash scan) on first use only, so the vehicles and titan
// views load without any of it. Pace 'game' starts its clash repair from what pace 'real' found, shipped as
// TITAN_REAL_TWEAKS (combine.ts), so it does not plan pace 'real' first.
interface PaceData { plan: Plan; checks: AnimCheck[]; peaks: PeakReport; pacing: Pacing; clashes: ClashReport; clip: BuildClip }
const PACE_DATA_ALL = new Map<string, PaceData>(); // by "combo:pace"
const planned = (p: Pace, combo: ComboId = state.combo) => PACE_DATA_ALL.get(`${combo}:${p}`);
/** Sorted-key JSON with numbers rounded to 1e-6, so two tweak sets compare equal whatever order their keys were written
 *  in and whatever float noise the browser's maths adds (avoid boxes differ by ~3e-12 m between Chrome and node). */
const canonJSON = (x: unknown): string => JSON.stringify(x, (_k, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 + 0 : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
function paceData(p: Pace): PaceData {
  let d = planned(p);
  if (!d) {
    const plan = comboPacePlan(state.combo, p);
    d = { plan, checks: comboChecks(state.combo, plan), peaks: peakSpeeds(plan), pacing: pacing(plan), clashes: clashScan(plan), clip: buildClip(plan, COMBOS[state.combo]!.buildClip) };
    PACE_DATA_ALL.set(`${state.combo}:${p}`, d);
    const seed = REAL_TWEAKS[state.combo];
    if (p === 'real' && seed && canonJSON(plan.tweaks) !== canonJSON(seed)) {
      console.warn(`combine.ts REAL_TWEAKS.${state.combo} is out of date (pace game no longer starts from what pace real found); regenerate it from comboPlan('${state.combo}', 'real').tweaks`);
    }
  }
  return d;
}
let PLAN!: Plan;              // the plan on show: set by useCombine() before anything in the combine view runs
let planPace: Pace | null = null;
const VEH_PL = new Map<string, Placement>(ORDER.flatMap((id) => VEHICLES[id].map((pl) => [`${pl.piece}#${pl.inst ?? 0}`, pl] as [string, Placement])));
const plMap = (id: ComboId) => new Map<string, Placement>(COMBOS[id]!.placements.map((pl) => [`${pl.piece}#${pl.inst ?? 0}`, pl]));
let COMBO_PL = plMap(state.combo); // the picked combo's socket map by key (pickCombo replaces it)
/** A parked module's label and mode once the combo has locked. */
const parkedPl = (key: string): Placement => ({ ...VEH_PL.get(key)!, mode: 'Sentry drone, parked beside the combo', tag: `${VEH_PL.get(key)!.tag} (drone)` });
function buildCombine(): Form {
  const wps: WorldPiece[] = PLAN.keys.map((key) => { const p = PLAN.pose(key, 0); return { key, piece: PIECE_BY_ID[key.split('#')[0]], pl: VEH_PL.get(key)!, pos: p.pos, m: p.m, knee: p.knee }; });
  // ruler and soldier beside the right foot, clear of the start ring, the parking spots and the lying build
  return makeForm('combine', [{ id: 'combine', wps, b: bounds(wps) }], { x: -10.5, z: 3, h: 30 }, [-9, 0, -2], [-30, COLOSSUS[1] / 2, -14]);
}
/** The combine form's bounds (they place the sun and its shadow box) follow the plan on show: its whole frame. */
function frameBounds(plan: Plan): Bounds {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const q of plan.frame) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], q[k]); max[k] = Math.max(max[k], q[k]); }
  return { min, max };
}
const FORMS = { vehicles: buildVehicles(), titan: buildTitan() } as Record<View, Form>; // combine: added by useCombine()
/** The ruler stands front-left; in the titan 3/4 view it moves back-left so it does not cross the body. */
function rulerAt(form: Form): { x: number; z: number; h: number } {
  const r = form.ruler;
  return { x: r.x, z: state.cam === 'threeq' && r.zBack !== undefined ? r.zBack : r.z, h: state.colossus ? 50 : r.h };
}
let TITAN_CHECKS: Check[] = formChecks(COMBOS[state.combo]!, FORMS.titan.wps); // checks of the picked combo's finished form
const VSTATS: VehicleStat[] = ORDER.map(vehicleStat);
const ISSUES = validate();
if (ISSUES.length) console.warn('combine sandbox data issues:', ISSUES);

// ---------- edges (one merged line set per form) and hover outline ----------
function edgePositions(wps: WorldPiece[]): Float32Array {
  const pts: number[] = [];
  for (const wp of wps) for (const sb of boxesOf(wp)) {
    const cs = boxCorners(wp, sb);
    for (const [a, b] of EDGE_PAIRS) pts.push(cs[a][0], cs[a][1], cs[a][2], cs[b][0], cs[b][1], cs[b][2]);
  }
  return new Float32Array(pts);
}
const edges = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#1b1e23', transparent: true, opacity: 0.62 }));
scene.add(edges);
const hoverLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }));
hoverLines.renderOrder = 40;
hoverLines.visible = false;
scene.add(hoverLines);
function setLines(obj: THREE.LineSegments, pos: Float32Array): void {
  obj.geometry.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  obj.geometry = g;
}

// ---------- centre of mass: marker, drop line, footprint ----------
const COM_COLOR = '#d6116d';
const comMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: COM_COLOR, depthTest: false, transparent: true }));
const comLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: COM_COLOR, depthTest: false, transparent: true }));
comMesh.renderOrder = comLines.renderOrder = 30;
scene.add(comMesh, comLines);
function buildCom(form: Form): void {
  const gs: THREE.BufferGeometry[] = [];
  const pts: number[] = [];
  for (const g of form.groups) {
    const c = comOf(g.wps);
    const r = form.view === 'titan' ? 0.75 : 0.45;
    gs.push(new THREE.OctahedronGeometry(r).translate(c[0], c[1], c[2]));
    gs.push(new THREE.OctahedronGeometry(r * 0.6).scale(1, 0.25, 1).translate(c[0], 0.06, c[2]));
    pts.push(c[0], c[1], c[2], c[0], 0.05, c[2]);
    const hull = supportHull(g.wps);
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i], b = hull[(i + 1) % hull.length];
      pts.push(a[0], 0.05, a[1], b[0], 0.05, b[1]);
    }
  }
  comMesh.geometry.dispose();
  comMesh.geometry = mergeGeometries(gs.map((g) => (g.index ? g.toNonIndexed() : g)))!; // octahedra are already non-indexed
  setLines(comLines, new Float32Array(pts));
}

// ---------- scale references ----------
const soldierGeo = mergeGeometries([
  new THREE.BoxGeometry(0.55, 1.72, 0.32).translate(0, 0.86, 0),
  new THREE.BoxGeometry(0.26, 0.28, 0.26).translate(0, 1.86, 0),
])!;
const soldier = new THREE.Mesh(soldierGeo, new THREE.MeshLambertMaterial({ color: '#373c44' }));
soldier.castShadow = true;
scene.add(soldier);
const colossus = new THREE.Group();
const colossusBox = new THREE.BoxGeometry(COLOSSUS[0], COLOSSUS[1], COLOSSUS[2]);
colossus.add(new THREE.Mesh(colossusBox, new THREE.MeshLambertMaterial({ color: '#8790a0', transparent: true, opacity: 0.16, depthWrite: false })));
colossus.add(new THREE.LineSegments(new THREE.EdgesGeometry(colossusBox), new THREE.LineBasicMaterial({ color: '#545b68', transparent: true, opacity: 0.75 })));
scene.add(colossus);
const ruler = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#2a2e34' }));
scene.add(ruler);
function buildRuler(x: number, z: number, h: number): void {
  const pts: number[] = [x, 0, z, x, h, z];
  for (let t = 0; t <= h + 1e-6; t += 1) {
    const w = t % 10 === 0 ? 1.8 : t % 5 === 0 ? 1.2 : 0.35;
    pts.push(x, t, z, x + w, t, z, x, t, z, x, t, z - w); // ticks toward +X and -Z: readable from the front and the side
  }
  setLines(ruler, new Float32Array(pts));
}

// ---------- labels (DOM, positioned on render) ----------
interface Label { el: HTMLDivElement; p: THREE.Vector3; align: 'c' | 'r' | 'l'; on: boolean; key?: string; w?: number; h?: number }
const labels: Label[] = [];
function addLabel(cls: string, html: string, align: 'c' | 'r' | 'l' = 'c', border?: string): Label {
  const el = document.createElement('div');
  el.className = cls;
  el.innerHTML = html;
  if (border) el.style.borderColor = border;
  labelLayer.appendChild(el);
  const l: Label = { el, p: new THREE.Vector3(), align, on: false };
  labels.push(l);
  return l;
}
const pieceLabels = new Map<string, Label>();
for (const p of PIECES) for (let i = 0; i < p.count; i++) {
  const l = addLabel('lbl', '', 'c', MACHINES[p.machine].color);
  l.key = `${p.id}#${i}`;
  pieceLabels.set(l.key, l);
}
const vehicleLabels = new Map<MachineId, Label>();
for (const id of ORDER) {
  const m = MACHINES[id];
  vehicleLabels.set(id, addLabel('vlbl', `${cap(id)} <small>${m.length_m} m · ${m.mass_t} t</small>`, 'c', m.color));
}
const soldierLabel = addLabel('slbl', '2 m soldier');
const colossusLabel = addLabel('slbl', 'Colossus 50 m');
const rulerLabels: Label[] = [];
for (let t = 0; t <= 50; t += 5) rulerLabels.push(addLabel('slbl', `${t} m`, 'r'));

// ---------- cameras ----------
const persp = new THREE.PerspectiveCamera(30, 1, 0.5, 3000);
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 3000);
const ctlP = new OrbitControls(persp, renderer.domElement);
const ctlO = new OrbitControls(ortho, renderer.domElement);
for (const c of [ctlP, ctlO]) c.addEventListener('change', () => render());
let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = persp;

function camDir(name: CamName, view: View): THREE.Vector3 {
  switch (name) {
    case 'front': return new THREE.Vector3(0, 0, 1);
    // titan: from its right (the shield is on the far side); vehicles: from the head of the row, smallest in front
    case 'side': return new THREE.Vector3(view === 'vehicles' ? 1 : -1, 0, 0);
    case 'top': return new THREE.Vector3(0, 1, 0.002).normalize(); // +X right, front (+Z) at the bottom
    // combine: from the front right and higher, so the start ring reads around the lying build and the standing TITAN
    default: return (view === 'titan' ? new THREE.Vector3(-0.62, 0.4, 0.68) : view === 'combine' ? new THREE.Vector3(-0.56, 0.6, 0.58) : new THREE.Vector3(0.4, 0.32, 0.86)).normalize();
  }
}
/** Points the camera must frame: every block corner, the scale references and room for the name tags. */
function contentPoints(form: Form): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const add = (x: number, y: number, z: number) => pts.push(new THREE.Vector3(x, y, z));
  const boxPts = (min: Vec3, max: Vec3) => { for (let i = 0; i < 8; i++) add(i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]); };
  const focus = form.view === 'vehicles' && state.focus ? form.groups.find((g) => g.machine === state.focus) : undefined;
  if (focus) {
    for (const wp of focus.wps) for (const c of worldCorners(wp)) add(c[0], c[1], c[2]);
    add((focus.b.min[0] + focus.b.max[0]) / 2, focus.b.max[1] + 2.2, (focus.b.min[2] + focus.b.max[2]) / 2);
    return pts;
  }
  if (form.view === 'combine') for (const q of PLAN.frame) add(q[0], q[1], q[2]); // start ring, parking, cloud, lying and standing
  else for (const wp of form.wps) for (const c of worldCorners(wp)) add(c[0], c[1], c[2]);
  if (form.view === 'vehicles') for (const g of form.groups) add((g.b.min[0] + g.b.max[0]) / 2, g.b.max[1] + 2.4, (g.b.min[2] + g.b.max[2]) / 2);
  const r = rulerAt(form);
  boxPts([r.x - 3, 0, r.z - 1.8], [r.x + 1.8, r.h + 1, r.z + 3]); // with room for the tick labels
  const s = form.soldier;
  boxPts([s[0] - 0.5, 0, s[2] - 0.5], [s[0] + 0.5, 3, s[2] + 0.5]);
  if (state.colossus) { const c = form.colossus; boxPts([c[0] - COLOSSUS[0] / 2, 0, c[2] - COLOSSUS[2] / 2], [c[0] + COLOSSUS[0] / 2, COLOSSUS[1] + 2.5, c[2] + COLOSSUS[2] / 2]); }
  return pts;
}
function fitCamera(): void {
  const form = FORMS[state.view];
  const W = Math.max(1, stage.clientWidth), H = Math.max(1, stage.clientHeight);
  const pad = W > 760 && state.panel ? PAD_LEFT : 0;
  const corners = contentPoints(form);
  const box = new THREE.Box3().setFromPoints(corners);
  const dir = camDir(state.cam, state.view);
  const target = box.getCenter(new THREE.Vector3());
  camera = state.cam === 'threeq' ? persp : ortho;
  camera.up.set(0, 1, 0);
  camera.position.copy(target).addScaledVector(dir, 100);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const r = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const u = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const f = dir.clone().negate();
  // recentre on the projected extents
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const c of corners) { const d = c.clone().sub(target); x0 = Math.min(x0, d.dot(r)); x1 = Math.max(x1, d.dot(r)); y0 = Math.min(y0, d.dot(u)); y1 = Math.max(y1, d.dot(u)); }
  target.addScaledVector(r, (x0 + x1) / 2).addScaledVector(u, (y0 + y1) / 2);
  const radius = box.getSize(new THREE.Vector3()).length() / 2;
  if (camera instanceof THREE.PerspectiveCamera) {
    const tanV = Math.tan((camera.fov / 2) * THREE.MathUtils.DEG2RAD), tanH = tanV * (W - pad) / H;
    let D = 1;
    for (const c of corners) {
      const d = c.clone().sub(target);
      D = Math.max(D, Math.abs(d.dot(r)) / tanH - d.dot(f), Math.abs(d.dot(u)) / tanV - d.dot(f));
    }
    camera.aspect = (W + pad) / H;
    camera.setViewOffset(W + pad, H, 0, 0, W, H);
    // refine: project, then re-centre on the free area right of the panel and scale to fill it
    const fill = state.focus && state.view === 'vehicles' ? 0.78 : 0.94;
    const p = new THREE.Vector3();
    for (let it = 0; it < 6; it++) {
      camera.near = Math.max(0.1, D * 0.05); camera.far = D * 4 + radius * 4;
      camera.position.copy(target).addScaledVector(dir, D);
      camera.lookAt(target); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
      let nx0 = Infinity, nx1 = -Infinity, ny0 = Infinity, ny1 = -Infinity;
      for (const c of corners) { p.copy(c).project(camera); nx0 = Math.min(nx0, p.x); nx1 = Math.max(nx1, p.x); ny0 = Math.min(ny0, p.y); ny1 = Math.max(ny1, p.y); }
      const ax = pad / W; // centre of the free area in NDC
      target.addScaledVector(r, ((nx0 + nx1) / 2 - ax) * D * tanV * (W / H)).addScaledVector(u, ((ny0 + ny1) / 2) * D * tanV);
      D *= Math.max((nx1 - nx0) / (2 * (W - pad) / W * fill), (ny1 - ny0) / (2 * fill));
    }
    camera.near = Math.max(0.1, D * 0.05);
    camera.far = D * 4 + radius * 4;
    camera.position.copy(target).addScaledVector(dir, D);
  } else {
    // metres per pixel: fitted to the content, or fixed by state.mpp (then the ground sits 12 % above the bottom edge in
    // the front and side views, so two combos captured with the same mpp compare in size)
    const s = state.mpp > 0 ? state.mpp : Math.max((x1 - x0) / (W - pad), (y1 - y0) / H) * 1.1;
    if (state.mpp > 0 && state.cam !== 'top') target.addScaledVector(u, 0.38 * H * s - target.dot(u));
    camera.left = (-s * (W + pad)) / 2; camera.right = (s * (W + pad)) / 2;
    camera.top = (s * H) / 2; camera.bottom = (-s * H) / 2;
    camera.zoom = 1;
    camera.setViewOffset(W + pad, H, 0, 0, W, H);
    camera.near = 1; camera.far = 400 + radius * 3;
    camera.position.copy(target).addScaledVector(dir, 200 + radius);
  }
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  const fog = scene.fog as THREE.Fog;
  const camDist = camera.position.distanceTo(target);
  fog.near = camera instanceof THREE.PerspectiveCamera ? camDist + radius + 40 : 2000;
  fog.far = fog.near + 350;
  const ctl = camera === persp ? ctlP : ctlO;
  ctl.target.copy(target);
  ctl.update();
  ctlP.enabled = camera === persp;
  ctlO.enabled = camera === ortho;
}
function fitSun(form: Form): void {
  const b = form.stats.bounds;
  const c = new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
  const radius = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2 + 6;
  sun.target.position.copy(c);
  sun.position.copy(c).addScaledVector(SUN_DIR, radius + 80);
  const sc = sun.shadow.camera;
  sc.left = -radius; sc.right = radius; sc.top = radius; sc.bottom = -radius;
  sc.near = 1; sc.far = radius * 2 + 160;
  sc.updateProjectionMatrix();
  sun.target.updateMatrixWorld();
}

// ---------- applying a form ----------
let shown: View | null = null;
function applyForm(form: Form): void {
  showCombine(form.view === 'combine');
  for (const [key, mesh] of meshes) mesh.visible = form.view === 'combine' ? drawnInCombine(key) : form.byKey.has(key);
  if (form.view !== 'combine') for (const [key, mesh] of meshes) {
    const wp = form.byKey.get(key);
    if (!wp) { pieceLabels.get(key)!.on = false; continue; }
    mesh.matrix.copy(toMat4(wp.m, wp.pos));
    mesh.matrixWorldNeedsUpdate = true;
    setKnee(key, wp.knee);
    const l = pieceLabels.get(key)!;
    l.p.set(wp.pos[0], wp.pos[1], wp.pos[2]);
    l.el.textContent = wp.pl.tag;
    l.w = undefined;
  }
  if (form.view !== 'combine') setLines(edges, edgePositions(form.wps));
  if (form.view !== 'combine') buildCom(form); // the combine view has no CoM overlay
  for (const id of ORDER) {
    const l = vehicleLabels.get(id)!, g = form.groups.find((q) => q.machine === id);
    l.on = form.view === 'vehicles' && !!g;
    if (g) l.p.set((g.b.min[0] + g.b.max[0]) / 2, g.b.max[1] + 1.4, (g.b.min[2] + g.b.max[2]) / 2);
  }
  soldier.position.set(...form.soldier);
  soldierLabel.p.set(form.soldier[0], 2.6, form.soldier[2]);
  colossus.position.set(...form.colossus);
  colossusLabel.p.set(form.colossus[0], COLOSSUS[1] + 1.5, form.colossus[2]);
  fitSun(form);
  setHoverTint(hover, false);
  hover = null;
  hoverLines.visible = false;
  shown = form.view;
  scene.updateMatrixWorld();
}
function applyScale(form: Form): void {
  const rp = rulerAt(form), h = rp.h;
  buildRuler(rp.x, rp.z, h);
  const side = state.cam === 'side';
  rulerLabels.forEach((l, i) => {
    const t = i * 5;
    l.on = t <= h + 1e-6 && (state.cam !== 'top' || t === h);
    l.align = side && state.view === 'titan' ? 'l' : 'r';
    l.p.set(rp.x - (side ? 0 : 0.5), t, rp.z + (side ? 0.5 : 0));
  });
  colossus.visible = state.colossus;
  colossusLabel.on = state.colossus;
  soldierLabel.on = true;
  comMesh.visible = comLines.visible = state.com && state.view !== 'combine';
  for (const [key, l] of pieceLabels) l.on = state.labels && meshes.get(key)!.visible;
}

// ---------- render ----------
const tmp = new THREE.Vector3();
const labelRay = new THREE.Raycaster();
let lastCalls = 0;
/** A piece label sits on a visible part of its block: the centre if not hidden, else a visible face centre. */
function pieceAnchor(key: string, out: THREE.Vector3): boolean {
  const wp = wpOf(key);
  const mesh = meshes.get(key);
  if (!wp || !mesh) return false;
  const s = wp.piece.size;
  const cands: Vec3[] = [[0, 0, 0], [0, s[1] / 2, 0], [0, 0, s[2] / 2], [0, 0, -s[2] / 2], [s[0] / 2, 0, 0], [-s[0] / 2, 0, 0], [0, -s[1] / 2, 0]];
  for (const c of cands) {
    const m = wp.m;
    out.set(wp.pos[0] + m[0] * c[0] + m[1] * c[1] + m[2] * c[2], wp.pos[1] + m[3] * c[0] + m[4] * c[1] + m[5] * c[2], wp.pos[2] + m[6] * c[0] + m[7] * c[1] + m[8] * c[2]);
    tmp.copy(out).project(camera);
    if (Math.abs(tmp.x) > 1 || Math.abs(tmp.y) > 1 || tmp.z > 1) continue;
    labelRay.setFromCamera(new THREE.Vector2(tmp.x, tmp.y), camera);
    const t = out.clone().sub(labelRay.ray.origin).dot(labelRay.ray.direction);
    const hit = labelRay.intersectObjects(meshList, false)[0];
    if (!hit || hit.object === mesh || hit.distance > t - 0.05) return true;
  }
  return false;
}
function render(): void {
  renderer.render(scene, camera);
  lastCalls = renderer.info.render.calls;
  const W = stage.clientWidth, H = stage.clientHeight;
  const placed: [number, number, number, number][] = []; // label rects already placed, to avoid overlaps
  const anchor = new THREE.Vector3();
  for (const l of labels) {
    let on = l.on;
    if (on && l.key) on = pieceAnchor(l.key, anchor);
    if (on) tmp.copy(l.key ? anchor : l.p).project(camera);
    if (!on || tmp.z > 1 || tmp.z < -1) { if (l.el.style.display !== 'none') l.el.style.display = 'none'; continue; }
    l.el.style.display = '';
    if (l.w === undefined) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
    const w = l.w, h = l.h ?? 12;
    const x = ((tmp.x + 1) / 2) * W, y0 = ((1 - tmp.y) / 2) * H;
    const left = l.align === 'r' ? x - w : l.align === 'l' ? x : x - w / 2;
    let y = y0;
    if (l.key) {
      // nudge piece labels off the ones already placed (vehicle tags and scale labels come later and may overlap)
      const free = (yy: number) => placed.every(([a, b, c, d]) => left + w <= a || left >= c || yy - h / 2 >= d || yy + h / 2 <= b);
      const tries = [0, h + 1, -(h + 1), 2 * (h + 1), -2 * (h + 1)];
      const ok = tries.find((dy) => free(y0 + dy));
      if (ok === undefined) { l.el.style.display = 'none'; continue; }
      y = y0 + ok;
      placed.push([left, y - h / 2, left + w, y + h / 2]);
    }
    l.el.style.transform = `translate(${left.toFixed(1)}px, ${(y - h / 2).toFixed(1)}px)`;
  }
  const ft = document.getElementById('ft');
  if (ft) ft.innerHTML = `${lastCalls} draw calls · drag to orbit, wheel to zoom${ISSUES.length ? ` · <span style="color:#c62f2f">${ISSUES.length} data issue(s), see console</span>` : ''}`;
}

// ---------- combine view (piece 2): blocks posed by the plan, socket ghosts, lock flashes, bus, cable, hop puffs ----------
function pieceOf(key: string): Piece { return PIECE_BY_ID[key.split('#')[0]]; }
const beatOf = (plan: Plan, name: string) => plan.beats.find((b) => b.name === name)!;
// ---------- split: the build played backwards (SPLIT_PACE picks whose plan) ----------
/** The plan a split plays at the current pace (planned on first use). */
const splitPlan = (): Plan => paceData(SPLIT_PACE[state.pace]).plan;
/** Length of the current phase. */
const phaseTotal = (): number => (state.phase === 'split' ? splitPlan().total : PLAN.total);
/** The plan and its own time that draw phase time t: a split at t shows its plan at total - t. */
function showAt(t: number): { plan: Plan; tt: number } {
  if (state.phase === 'split') { const sp = splitPlan(); return { plan: sp, tt: Math.max(0, sp.total - t) }; }
  return { plan: PLAN, tt: t };
}
/** Split beats, in split order, named so they read backwards. */
const SPLIT_NAME: Record<BeatName, string> = { RISE: 'LOWER', LOCK: 'UNLOCK', BUILD: 'UNBUILD', BURST: 'REFORM', CLUSTER: 'PART', CALL: 'CLEAR' };
/** The beats of the current phase in phase time (a split's run backwards, with their split names). */
function phaseBeats(): { name: string; start: number; end: number }[] {
  if (state.phase !== 'split') return PLAN.beats;
  const sp = splitPlan();
  return [...sp.beats].reverse().map((b) => ({ name: SPLIT_NAME[b.name], start: sp.total - b.end, end: sp.total - b.start }));
}
const phaseBeatAt = (t: number): string => { const { plan, tt } = showAt(t), b = plan.beatAt(tt); return state.phase === 'split' ? SPLIT_NAME[b] : b; };
/** The machines a combo does not name (TAKING_PART_ONLY = false: drawn as vehicles in a row behind the start ring). */
let IDLE = new Map<string, WorldPiece>();
const drawnInCombine = (key: string) => !!PLAN && (PLAN.keys.includes(key) || IDLE.has(key));
function buildIdle(): void {
  IDLE = new Map();
  if (TAKING_PART_ONLY || !PLAN) return;
  const taking = new Set(Object.values(PLAN.unitOf));
  const b = frameBounds(PLAN);
  let x = b.min[0];
  for (const id of ORDER) if (!taking.has(id)) {
    const lb = bounds(placeForm(VEHICLES[id]));
    const wps = placeForm(VEHICLES[id], [x - lb.min[0], 0, b.min[2] - 12], 0);
    for (const w of wps) IDLE.set(w.key, w);
    x += lb.max[0] - lb.min[0] + 4;
  }
}
const cur = new Map<string, WorldPiece>(); // combine: where every block is now (labels, hover)
function wpOf(key: string): WorldPiece | undefined { return state.view === 'combine' ? cur.get(key) : FORMS[state.view].byKey.get(key); }
// socket targets of the lying build: faint boxes until their block locks in
const ghostMats = new Map<MachineId, [THREE.MeshBasicMaterial, THREE.LineBasicMaterial]>();
const ghosts = new Map<string, THREE.Group>();
const flashes = new Map<string, THREE.Mesh>();
let animEdges!: THREE.LineSegments, busLines!: THREE.LineSegments, linkLines!: THREE.LineSegments, cableLines!: THREE.LineSegments;
const puffs: THREE.Mesh[] = [];
let SKID = '';
let combineBuilt = false;
/** The combine view's own scene objects, made on its first use (the keys and the lying build are the same at every pace). */
function buildCombineScene(): void {
  // a new pick: the old pick's ghosts, flashes and lines go
  for (const o of [...ghosts.values(), ...flashes.values()]) scene.remove(o);
  ghosts.clear(); flashes.clear();
  for (const l of [animEdges, busLines, linkLines, cableLines]) if (l) { scene.remove(l); l.geometry.dispose(); }
  for (const key of PLAN.keys) {
    const p = pieceOf(key);
    let mats = ghostMats.get(p.machine);
    if (!mats) {
      const c = MACHINES[p.machine].color;
      mats = [new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.12, depthWrite: false }), new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.6, depthWrite: false })];
      ghostMats.set(p.machine, mats);
    }
    const L = PLAN.lying[key], g = new THREE.Group(), geo = geomAt(p, L.knee);
    g.add(new THREE.Mesh(geo, mats[0]), new THREE.LineSegments(new THREE.EdgesGeometry(geo), mats[1]));
    g.matrixAutoUpdate = false; g.matrix.copy(toMat4(L.m, L.pos)); g.visible = false;
    ghosts.set(key, g); scene.add(g);
  }
  // a pale flash on a block when it locks (and on all of them at LOCK)
  for (const key of PLAN.keys) {
    const f = new THREE.Mesh(geomAt(pieceOf(key), PLAN.lying[key].knee), new THREE.MeshBasicMaterial({ color: '#fff3bf', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    f.matrixAutoUpdate = false; f.visible = false; f.renderOrder = 20;
    flashes.set(key, f); scene.add(f);
  }
  animEdges = dynLines('#1b1e23', 0.62, PIECES.reduce((s, p) => s + Math.max(2, pieceBoxes(p).length) * 12 * p.count, 0)); // a bent knee: 2 boxes
  busLines = dynLines('#14a650', 0.4, PLAN.keys.length, false);    // LOCK: power bus from every block to the spine
  linkLines = dynLines('#d98c10', 0.9, PLAN.units.length, false);  // a core locked to the spine before its socket
  cableLines = dynLines('#2b2f36', 0.85, 4);                       // crane cable from the boom's hook end
  // the belly skid: the block lowest in the lying build
  SKID = PLAN.keys.reduce((a, k) => (lowestOf(pieceOf(k), PLAN.lying[k]) < lowestOf(pieceOf(a), PLAN.lying[a]) ? k : a));
  combineBuilt = true;
}
function dynLines(color: string, opacity: number, segs: number, depthTest = true): THREE.LineSegments {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segs * 6), 3));
  g.setDrawRange(0, 0);
  const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest }));
  l.frustumCulled = false; l.visible = false; l.renderOrder = depthTest ? 0 : 30;
  scene.add(l);
  return l;
}
function writeLines(l: THREE.LineSegments, pts: number[]): void {
  const a = l.geometry.getAttribute('position') as THREE.BufferAttribute, arr = a.array as Float32Array, n = Math.min(pts.length, arr.length);
  for (let i = 0; i < n; i++) arr[i] = pts[i];
  a.needsUpdate = true;
  l.geometry.setDrawRange(0, n / 3);
}
const EDGE_DARK = new THREE.Color('#1b1e23'), EDGE_GREEN = new THREE.Color('#12a24c');
// rocket puffs: only under 'hop' pieces, small and pale; the pool grows to the most hops of any pace planned so far
const puffGeo = new THREE.SphereGeometry(1, 14, 8);
function growPuffs(n: number): void {
  while (puffs.length < n) { const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: '#f3f0e8', transparent: true, opacity: 0, depthWrite: false })); m.visible = false; scene.add(m); puffs.push(m); }
}
/** Put the plan of pace p on show (planning it on first use), building the combine form and scene objects the first time.
 *  Switching from another pace's plan keeps the same beat and the same share of it. */
function useCombine(p: Pace): void {
  if (planPace === p) return;
  const next = paceData(p).plan;
  if (state.phase === 'build') state.t = PLAN ? mapT(state.t, PLAN, next) : Math.min(next.total, state.t);
  else state.t = Math.min(paceData(SPLIT_PACE[p]).plan.total, state.t);
  PLAN = next; planPace = p;
  if (!combineBuilt) { buildCombineScene(); FORMS.combine = buildCombine(); buildIdle(); }
  growPuffs(Math.max(PLAN.hops.length, planned(SPLIT_PACE[p])?.plan.hops.length ?? 0));
  FORMS.combine.stats = { ...FORMS.combine.stats, bounds: frameBounds(PLAN) };
}

function showCombine(on: boolean): void {
  edges.visible = !on;
  if (!combineBuilt) return;
  for (const o of [animEdges, ...ghosts.values(), ...flashes.values(), busLines, linkLines, cableLines, ...puffs]) o.visible = false;
  if (on) for (const [key, w] of IDLE) { const mesh = meshes.get(key)!; mesh.matrix.copy(toMat4(w.m, w.pos)); mesh.matrixWorldNeedsUpdate = true; setKnee(key, w.knee); cur.set(key, w); }
  animEdges.visible = on;
  if (!on) cur.clear();
}
function applyAnim(phaseT: number): void {
  const { plan: PLAN, tt: t } = showAt(phaseT); // a split draws its plan backwards
  for (const [key, mesh] of meshes) mesh.visible = drawnInCombine(key);
  const LOCK_T = beatOf(PLAN, 'LOCK').start, BURST_T = beatOf(PLAN, 'BURST').start, CALL_END = beatOf(PLAN, 'CALL').end;
  const ps = PLAN.poses(t), locked = t >= LOCK_T, spineP = ps.get(PLAN.spine)!.pos;
  const ep: number[] = [], bus: number[] = [], links: number[] = [], cable: number[] = [];
  const kLock = (t - LOCK_T) >= 0 && (t - LOCK_T) < 0.45 ? Math.sin((Math.PI * (t - LOCK_T)) / 0.45) : 0;
  for (const key of PLAN.keys) {
    const p = ps.get(key)!, piece = pieceOf(key), mesh = meshes.get(key)!;
    mesh.matrix.copy(toMat4(p.m, p.pos)); mesh.matrixWorldNeedsUpdate = true;
    setKnee(key, p.knee);
    const pl = locked ? COMBO_PL.get(key) ?? parkedPl(key) : VEH_PL.get(key)!; // labels switch to the docked mode at LOCK
    const wp: WorldPiece = { key, piece, pl, pos: p.pos, m: p.m, knee: p.knee };
    cur.set(key, wp);
    const l = pieceLabels.get(key)!;
    if (l.el.textContent !== pl.tag) { l.el.textContent = pl.tag; l.w = undefined; }
    for (const sb of boxesOf(wp)) { const cs = boxCorners(wp, sb); for (const [a, b] of EDGE_PAIRS) ep.push(cs[a][0], cs[a][1], cs[a][2], cs[b][0], cs[b][1], cs[b][2]); }
    ghosts.get(key)!.visible = t < PLAN.lockAt[key] - 1e-6;
    const dl = t - PLAN.lockAt[key], k = Math.max(dl >= 0 && dl < 0.35 ? 1 - dl / 0.35 : 0, kLock);
    const fl = flashes.get(key)!;
    fl.visible = k > 0.01;
    if (fl.visible) { (fl.material as THREE.MeshBasicMaterial).opacity = 0.45 * k; fl.matrix.copy(mesh.matrix); fl.matrixWorldNeedsUpdate = true; }
    if (locked && key !== PLAN.spine) bus.push(p.pos[0], p.pos[1], p.pos[2], spineP[0], spineP[1], spineP[2]);
  }
  writeLines(animEdges, ep);
  (animEdges.material as THREE.LineBasicMaterial).color.copy(EDGE_DARK).lerp(EDGE_GREEN, locked ? Math.min(1, (t - LOCK_T) / 0.3) : 0);
  const gf = Math.min(1, t / CALL_END); // sockets light up during CALL
  for (const [m, e] of ghostMats.values()) { m.opacity = 0.12 * gf; e.opacity = 0.6 * gf; }
  for (const lk of PLAN.links) if (t >= lk.t0 && t < lk.t1) { const c = ps.get(lk.key)!.pos; links.push(c[0], c[1], c[2], spineP[0], spineP[1], spineP[2]); }
  for (const c of PLAN.cranes) if (t >= c.t0 && t < c.t1 && c.carrier) {
    const b = ps.get(c.carrier)!, half = pieceOf(c.carrier).size[2] / 2, q = ps.get(c.key)!.pos;
    cable.push(b.pos[0] + b.m[2] * half, b.pos[1] + b.m[5] * half, b.pos[2] + b.m[8] * half, q[0], q[1] + 0.3, q[2]);
  }
  writeLines(busLines, bus); busLines.visible = bus.length > 0;
  (busLines.material as THREE.LineBasicMaterial).opacity = 0.4 * Math.min(1, Math.max(0, (t - LOCK_T) / 0.3));
  writeLines(linkLines, links); linkLines.visible = links.length > 0;
  writeLines(cableLines, cable); cableLines.visible = cable.length > 0;
  for (const m of puffs) m.visible = false;
  PLAN.hops.forEach((h, i) => {
    const u = (t - h.t0) / 0.4, m = puffs[i];
    m.visible = u >= 0 && u <= 1;
    if (!m.visible) return;
    const r = 0.6 + 2 * u;
    m.position.set(h.from[0], Math.max(0.3, h.from[1] - pieceOf(h.key).size[1] / 2 - 0.4 - 0.6 * u), h.from[2]);
    m.scale.set(r, r * 0.45, r);
    (m.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - u);
  });
  // vehicle name tags until the burst
  for (const u of PLAN.units) {
    const l = vehicleLabels.get(u.id as MachineId)!, c = ps.get(u.core)!.pos;
    l.on = t < BURST_T;
    l.p.set(c[0], c[1] + (u.rel === 'flyer' ? 3.2 : 4.6), c[2]);
  }
  scene.updateMatrixWorld();
}

// ---------- director camera (combine view, 3/4 camera): a pure function of (pace, t, viewport) ----------
// Before RISE it frames the box around every block and the socket map, dilated and then blurred over a short window
// (so the camera eases instead of jumping, and nothing leaves the frame): wide on the start ring, closing in as the
// vehicles converge, tight on the build site and the burst cloud. During RISE it eases onto the rising body and ends
// head to feet on the standing TITAN. The view direction eases from a high 3/4 (ring) to a lower side 3/4 (lying
// build) through CLUSTER, then to the TITAN view's front 3/4 through RISE.
let directed = true; // false once the viewer orbits or zooms, until Restart or a camera button
const directing = () => directed && state.view === 'combine' && state.cam === 'threeq';
const DIR_WIDE = new THREE.Vector3(-0.56, 0.6, 0.58).normalize();
const DIR_BUILD = new THREE.Vector3(-0.8, 0.42, 0.42).normalize();
const DIR_STAND = new THREE.Vector3(-0.62, 0.3, 0.72).normalize();
const DIRECTOR_FILL = 0.92;
const DIRECTOR_WINDOW = [0.6, 2.5]; // smoothing half-width (s): 6 % of the run, clamped to this range
type Box6 = [number, number, number, number, number, number]; // min, max of (right, up, view) in a camera frame
interface Track { dt: number; n: number; box: Float64Array }
const tracks = new WeakMap<Plan, Track>(); // by plan (a split's plan is the same object as that pace's build)
const smoothstep = (u: number) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
const mixDir = (a: THREE.Vector3, b: THREE.Vector3, u: number) => a.clone().lerp(b, u).normalize();
/** View direction (from the target to the camera) at t. */
function dirAt(plan: Plan, t: number): THREE.Vector3 {
  if (t < plan.riseAt) { const cl = plan.beats.find((b) => b.name === 'CLUSTER')!; return mixDir(DIR_WIDE, DIR_BUILD, smoothstep((t - cl.start) / (cl.end - cl.start))); }
  const s = smoothstep((t - plan.riseAt) / (plan.total - plan.riseAt));
  return mixDir(DIR_BUILD, DIR_STAND, s * s * (3 - 2 * s));
}
/** The camera's own frame for a view direction: right (screen x, horizontal), up (screen y) and the view axis, so a
 *  box in this frame projects to about the same rectangle front and back (a tight fit). */
function camFrame(dir: THREE.Vector3): { r: THREE.Vector3; u: THREE.Vector3; d: THREE.Vector3 } {
  const d = dir.clone().normalize(), r = new THREE.Vector3(-d.z, 0, d.x).normalize();
  return { r, u: new THREE.Vector3().crossVectors(d, r).normalize(), d };
}
/** Every block corner at t (and the socket map when asked), as a box in the camera frame of dir. */
function cornersBox(plan: Plan, t: number, dir: THREE.Vector3, withSockets: boolean): Box6 {
  const { r, u, d } = camFrame(dir), b: Box6 = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const addPt = (c: Vec3) => {
    const x = c[0] * r.x + c[2] * r.z, y = c[0] * u.x + c[1] * u.y + c[2] * u.z, z = c[0] * d.x + c[1] * d.y + c[2] * d.z;
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.min(b[2], z);
    b[3] = Math.max(b[3], x); b[4] = Math.max(b[4], y); b[5] = Math.max(b[5], z);
  };
  const ps = plan.poses(t);
  for (const k of plan.keys) {
    const p = ps.get(k)!, piece = pieceOf(k), pl = VEH_PL.get(k)!;
    for (const c of worldCorners({ key: k, piece, pl, pos: p.pos, m: p.m, knee: p.knee })) addPt(c);
    if (withSockets) for (const c of worldCorners({ key: k, piece, pl, pos: plan.lying[k].pos, m: plan.lying[k].m, knee: plan.lying[k].knee })) addPt(c);
  }
  return b;
}
function trackOf(plan: Plan): Track {
  const had = tracks.get(plan);
  if (had) return had;
  const dt = 1 / 30, n = Math.ceil(plan.total / dt) + 1, raw = new Float64Array(n * 6);
  const tOf = (i: number) => Math.min(plan.total, i * dt);
  // the socket map is framed until RISE (at RISE the blocks fill it exactly, so the box does not jump)
  for (let i = 0; i < n; i++) raw.set(cornersBox(plan, tOf(i), dirAt(plan, tOf(i)), tOf(i) < plan.riseAt), i * 6);
  // per sample: window max over d samples, then a smooth bump of half-width w, so the result still holds every block at
  // every t. w = W, shrinking at a quarter speed over the end (0 at the last frame: the standing TITAN exactly, head to
  // feet); d = min(ceil(w / 0.75), W) keeps that guarantee while w shrinks; the bump (1 - (k/w)^2)^2 is continuous in w
  const W = Math.max(1, Math.round(Math.min(DIRECTOR_WINDOW[1], Math.max(DIRECTOR_WINDOW[0], plan.total * 0.06)) / dt));
  const wOf = (i: number) => Math.min(W, (0.25 * (plan.total - tOf(i))) / dt);
  const at = (i: number) => Math.min(n - 1, Math.max(0, i));
  const dil = new Float64Array(n * 6);
  for (let i = 0; i < n; i++) {
    const d = Math.min(Math.ceil(wOf(i) / 0.75 - 1e-9), W);
    for (let j = 0; j < 6; j++) {
      let v = j < 3 ? Infinity : -Infinity;
      for (let k = -d; k <= d; k++) { const x = raw[at(i + k) * 6 + j]; v = j < 3 ? Math.min(v, x) : Math.max(v, x); }
      dil[i * 6 + j] = v;
    }
  }
  const box = new Float64Array(n * 6);
  for (let i = 0; i < n; i++) {
    const w = wOf(i), m = Math.floor(w);
    let gs = 0; const g: number[] = [];
    for (let k = -m; k <= m; k++) { const x = w > 0 ? (1 - (k / w) ** 2) ** 2 : 1; g.push(x); gs += x; }
    for (let j = 0; j < 6; j++) { let v = 0; for (let k = -m; k <= m; k++) v += g[k + m] * dil[at(i + k) * 6 + j]; box[i * 6 + j] = v / gs; }
  }
  const tr = { dt, n, box };
  tracks.set(plan, tr);
  return tr;
}
/** The director's 8 corners to frame and the view direction at t. */
function shotAt(plan: Plan, t: number): { corners: THREE.Vector3[]; dir: THREE.Vector3 } {
  const tr = trackOf(plan), dir = dirAt(plan, t);
  const x = Math.min(tr.n - 1, Math.max(0, t / tr.dt)), i = Math.min(tr.n - 2, Math.floor(x)), f = Math.min(1, x - i), box = [0, 0, 0, 0, 0, 0] as Box6;
  for (let j = 0; j < 6; j++) box[j] = tr.box[i * 6 + j] * (1 - f) + tr.box[(i + 1) * 6 + j] * f;
  const { r, u, d } = camFrame(dir), corners: THREE.Vector3[] = [];
  for (let k = 0; k < 8; k++) {
    const bx = box[k & 1 ? 3 : 0], by = box[k & 2 ? 4 : 1], bz = box[k & 4 ? 5 : 2];
    corners.push(r.clone().multiplyScalar(bx).addScaledVector(u, by).addScaledVector(d, bz));
  }
  return { corners, dir };
}
const fitCamP = new THREE.PerspectiveCamera(30, 1, 0.5, 3000);
/** Perspective framing (same method as fitCamera): target and distance so the points fill the free area. */
function fitShot(corners: THREE.Vector3[], dir: THREE.Vector3, W: number, H: number, pad: number, fill: number): { target: THREE.Vector3; D: number } {
  const cam = fitCamP, target = new THREE.Box3().setFromPoints(corners).getCenter(new THREE.Vector3());
  cam.up.set(0, 1, 0);
  cam.position.copy(target).addScaledVector(dir, 100);
  cam.lookAt(target); cam.updateMatrixWorld();
  const r = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), u = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), f = dir.clone().negate();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const c of corners) { const d = c.clone().sub(target); x0 = Math.min(x0, d.dot(r)); x1 = Math.max(x1, d.dot(r)); y0 = Math.min(y0, d.dot(u)); y1 = Math.max(y1, d.dot(u)); }
  target.addScaledVector(r, (x0 + x1) / 2).addScaledVector(u, (y0 + y1) / 2);
  const tanV = Math.tan((cam.fov / 2) * THREE.MathUtils.DEG2RAD), tanH = (tanV * (W - pad)) / H;
  let D = 1;
  for (const c of corners) { const d = c.clone().sub(target); D = Math.max(D, Math.abs(d.dot(r)) / tanH - d.dot(f), Math.abs(d.dot(u)) / tanV - d.dot(f)); }
  cam.aspect = (W + pad) / H;
  cam.setViewOffset(W + pad, H, 0, 0, W, H);
  const p = new THREE.Vector3();
  for (let it = 0; it < 8; it++) {
    cam.near = Math.max(0.1, D * 0.05); cam.far = D * 8 + 500;
    cam.position.copy(target).addScaledVector(dir, D);
    cam.lookAt(target); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    let nx0 = Infinity, nx1 = -Infinity, ny0 = Infinity, ny1 = -Infinity;
    for (const c of corners) { p.copy(c).project(cam); nx0 = Math.min(nx0, p.x); nx1 = Math.max(nx1, p.x); ny0 = Math.min(ny0, p.y); ny1 = Math.max(ny1, p.y); }
    const ax = pad / W;
    target.addScaledVector(r, ((nx0 + nx1) / 2 - ax) * D * tanV * (W / H)).addScaledVector(u, ((ny0 + ny1) / 2) * D * tanV);
    D *= Math.max((nx1 - nx0) / (((2 * (W - pad)) / W) * fill), (ny1 - ny0) / (2 * fill));
  }
  return { target, D };
}
function applyDirector(t: number): void {
  const W = Math.max(1, stage.clientWidth), H = Math.max(1, stage.clientHeight), pad = W > 760 && state.panel ? PAD_LEFT : 0;
  const { plan, tt } = showAt(t);
  const { corners, dir } = shotAt(plan, tt);
  const { target, D } = fitShot(corners, dir, W, H, pad, DIRECTOR_FILL);
  const radius = corners[0].distanceTo(corners[7]) / 2;
  camera = persp;
  persp.up.set(0, 1, 0);
  persp.aspect = (W + pad) / H;
  persp.setViewOffset(W + pad, H, 0, 0, W, H);
  persp.near = Math.max(0.1, D * 0.05);
  persp.far = D * 4 + radius * 4;
  persp.position.copy(target).addScaledVector(dir, D);
  persp.lookAt(target);
  persp.updateProjectionMatrix();
  persp.updateMatrixWorld();
  const fog = scene.fog as THREE.Fog;
  fog.near = D + radius + 40; fog.far = fog.near + 350;
  ctlP.target.copy(target);
  ctlP.enabled = true; ctlO.enabled = false;
}
ctlP.addEventListener('start', () => { if (directing()) directed = false; }); // the viewer took the camera

// ---------- play loop: only while playing, stops at the end ----------
let raf = 0, lastNow = 0;
function loop(): void {
  if (!raf && state.play && state.view === 'combine') { lastNow = performance.now(); raf = requestAnimationFrame(tick); }
}
function tick(now: number): void {
  raf = 0;
  if (!state.play || state.view !== 'combine') return;
  const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
  lastNow = now;
  const T = phaseTotal();
  state.t = Math.min(T, state.t + dt * (state.slow ? 0.25 : 1));
  if (state.t >= T) state.play = false;
  applyAnim(state.t);
  if (directing()) applyDirector(state.t);
  render();
  updateAnimPanel();
  if (state.play) raf = requestAnimationFrame(tick);
  else updatePanel();
}

// ---------- combine panel ----------
const UNIT_NAME = (id: string) => cap(id);
const VERB: Record<string, string> = { drive: 'rolls in', crane: "craned by Ladon's boom", hop: 'rocket-hops', fly: 'flies in' };
const VERB_SPLIT: Record<string, string> = { drive: 'rolls out', crane: "craned off by Ladon's boom", hop: 'rocket-hops out', fly: 'flies out' };
function captionAt(phaseT: number): string {
  const { plan: PLAN, tt: t } = showAt(phaseT), name = comboName();
  if (state.phase === 'split') {
    const beat = PLAN.beatAt(t);
    if (beat === 'RISE') return PLAN.lie === 'stand' ? `${name} eases its weight off its four feet.` : `${name} lowers itself onto its belly, the stand-up run backwards.`;
    if (beat === 'LOCK') return 'Twistlocks release, the power bus goes dark; labels switch back to the vehicle modes.';
    if (beat === 'BUILD') {
      const moving = PLAN.arrivals.filter((a) => t >= a.depart && t < a.t);
      const seen = new Set<string>(), parts: string[] = [];
      for (const a of moving) { const p = pieceOf(a.key), s = `${p.short} ${VERB_SPLIT[a.travel] ?? 'moves out'}`; if (!seen.has(s)) { seen.add(s); parts.push(s); } }
      const stage = (moving[0] ?? [...PLAN.arrivals].reverse().find((a) => a.t <= t))?.stage ?? '';
      return `Unbuilding the ${stage}${parts.length ? ': ' : ''}${parts.slice(0, 3).join(', ')}${parts.length > 3 ? ' ...' : ''}`;
    }
    if (beat === 'BURST') return 'Light modules come back out of the cloud and re-seat on their vehicles.';
    if (beat === 'CLUSTER') return 'Cores unlock from the spine and the vehicles drive apart to the start ring.';
    return 'Five vehicles back on the start ring; the operators turn their keys back.';
  }
  const beat = PLAN.beatAt(t), names = (rel: string) => PLAN.units.filter((u) => u.rel === rel).map((u) => UNIT_NAME(u.id));
  const spineName = UNIT_NAME(PLAN.unitOf[PLAN.spine]);
  if (beat === 'CALL') return `LATTICE lights the ${name} socket map (faint boxes); the operators turn their keys.`;
  if (beat === 'CLUSTER') {
    // (a flyer lands on the spine's deck, or beside the build when the deck has no room for it)
    const flyer = PLAN.units.filter((u) => u.rel === 'flyer').map((u) => `${UNIT_NAME(u.id)} lands ${u.stage.pos[1] > 0.5 ? 'on the deck' : 'beside the build'}`);
    return `Vehicles drive in; the ${spineName} hull is the spine. Cores lock first: ${[...names('beside'), ...names('under'), ...names('ahead')].join(' and ')} on their own wheels, ${names('over').join(', ')} cab lifted onto the deck, ${flyer.join(', ')}.`;
  }
  if (beat === 'BURST') return 'Crew cluster sealed. Light modules kick off on short rams and hang in a cloud.';
  if (beat === 'BUILD') {
    const moving = PLAN.arrivals.filter((a) => t >= a.depart && t < a.t);
    const cores = PLAN.units.filter((u) => u.rel !== 'spine' && PLAN.pose(u.core, t).state === 'moving').map((u) => `${UNIT_NAME(u.id)} core settles`);
    const stage = (moving[0] ?? PLAN.arrivals.find((a) => a.t >= t))?.stage ?? '';
    const seen = new Set<string>(), parts: string[] = [];
    for (const a of moving) { const p = pieceOf(a.key), s = `${p.short} ${VERB[a.travel] ?? 'moves'}`; if (!seen.has(s)) { seen.add(s); parts.push(s); } }
    if (!stage) return cores.length ? `Cores settle into their sockets: ${cores.join(', ')}.` : 'Every block is in its socket; the last twistlocks close.';
    return `Building the ${stage}${parts.length || cores.length ? ': ' : ''}${[...parts.slice(0, 3), ...cores].join(', ')}${parts.length > 3 ? ' ...' : ''}`;
  }
  if (beat === 'LOCK') return 'Twistlocks turn, every socket flashes, the power bus goes green; labels switch to the docked mode.';
  if (PLAN.lie === 'stand') return `Built standing on its four feet, ${name} takes its full weight and stands ready.`;
  return `Built lying low on the ${UNIT_NAME(pieceOf(SKID).machine)} belly skid, ${name} stands up like a crane boom being raised.`;
}
function combineReadout(): string {
  const T = phaseTotal();
  const ticks = phaseBeats().map((b, i) => `<i style="left:${((b.start / T) * 100).toFixed(2)}%"></i><span class="${i % 2 ? 'lo' : ''}" style="left:${(((b.start + b.end) / 2 / T) * 100).toFixed(2)}%">${b.name}</span>`).join('');
  const keys = ORDER.filter((id) => Object.values(PLAN.unitOf).includes(id)).map((id) => `<span class="key" title="${cap(id)} key"><b style="background:${MACHINES[id].color}"></b><em>${cap(id).slice(0, 3)}</em></span>`).join('');
  const checks = paceData(state.pace).checks, nOk = checks.filter((c) => c.ok).length, allOk = nOk === checks.length;
  const cks = checks.map((c) => {
    const long = c.value.length > 70;
    return `<div class="ck ${c.ok ? 'ok' : 'bad'}" ${long ? `title="${c.value}"` : ''}><i>${c.ok ? '✓' : '✗'}</i><span>${c.name}</span><span class="n">${long ? `${c.value.slice(0, 68)}…` : c.value}</span></div>`;
  }).join('');
  const pk = paceData(state.pace).peaks.modes;
  // a pace not planned yet shows no length: it is planned when its button is pressed
  // in a split the length shown is the split's (the plan of SPLIT_PACE[p] played backwards: Game -> the fast plan)
  const shownPlan = (p: Pace) => planned(state.phase === 'split' ? SPLIT_PACE[p] : p);
  const paceBtn = (p: Pace, name: string) => {
    const b = btn('pace', p, shownPlan(p) ? `${name}${state.phase === 'split' ? ' split' : ''} ~${Math.round(shownPlan(p)!.plan.total)} s` : name);
    return state.phase === 'split' ? b.replace('<button ', `<button title="Split at ${PACE_NAME[p]} pace plays the ${PACE_NAME[SPLIT_PACE[p]]} plan backwards" `) : b;
  };
  const peaks = MOVE_MODES.filter((m) => pk[m].moves).map((m) => `${m} ${pk[m].peak < 3 ? pk[m].peak.toFixed(1) : Math.round(pk[m].peak)}`).join(' · ');
  const nPark = Object.keys(parkedOf(PLAN)).length;
  return `<div class="big">${comboName()} ${state.phase === 'split' ? 'split' : 'combine'} · <b id="cb-beat"></b> <span id="cb-t" class="v"></span></div>
    <div id="cb-cap"></div>
    <div class="row">${btn('play', '', 'Play')}<button data-act="restart">Restart</button>${btn('slow', '', 'Slow 0.25x')}</div>
    <div class="row"><b>Form</b><button data-act="split" class="${state.phase === 'split' ? 'on' : ''}" title="Back to the vehicles: the build played backwards (${PACE_NAME[SPLIT_PACE[state.pace]]} pace)">Split</button><button data-act="combine" class="${state.phase === 'build' ? 'on' : ''}" title="Build the combo from the vehicles">Combine</button>${nPark ? `<span class="v">${nPark} parked as drones</span>` : ''}</div>
    <div class="scrub"><input type="range" id="cb-scrub" min="0" max="${T}" step="0.01" value="${state.t}"><div class="ticks">${ticks}</div></div>
    <div class="keys">${keys}</div>
    <div class="row"><b>Pace</b>${paceBtn('game', 'Game')}${paceBtn('spec', 'Fast')}${paceBtn('real', 'Real')}</div>
    <div class="peaks">peak m/s: ${peaks}</div>
    <button class="cktoggle ${allOk ? 'ok' : 'bad'}" data-act="checks" aria-expanded="${checksOpen}">Checks ${nOk}/${checks.length} ${allOk ? '✓' : '✗'} <span class="car">${checksOpen ? '▾' : '▸'}</span></button>
    <div class="cks"${checksOpen ? '' : ' hidden'}>${cks}</div>
    ${clipLine()}`;
}
let checksOpen = false; // the combine check list, collapsed by default
/** The strict BUILD clip readout (slice check): pass or fail for a combo whose map sets buildClip (the slice form,
 *  CHIMERA v2), the number only for the others. */
function clipLine(): string {
  const c = paceData(state.pace).clip, strict = COMBOS[state.combo]!.buildClip !== undefined;
  // every pair over the limit is counted and the deepest ones named (the whole list: __sb.info().anim.buildClip.pairs)
  const over = c.pairs.length ? `; ${c.pairs.length} pair${c.pairs.length > 1 ? 's' : ''} over ${c.limit} m: ${c.pairs.slice(0, 3).map((p) => `${p.a} / ${p.b} ${p.depth.toFixed(2)} m`).join(', ')}${c.pairs.length > 3 ? ' ...' : ''}` : '';
  const v = (c.depth > 0 ? `deepest ${c.depth.toFixed(2)} m (${c.a} / ${c.b} at ${c.t.toFixed(2)} s)` : 'no touch') + over;
  return strict
    ? `<div class="ck ${c.ok ? 'ok' : 'bad'}" title="${v}"><i>${c.ok ? '✓' : '✗'}</i><span>BUILD clip <= ${c.limit} m (slice)</span><span class="n">${v}</span></div>`
    : `<div class="ck" title="${v}"><i>i</i><span>BUILD clip (number only)</span><span class="n">${v}</span></div>`;
}
function updateAnimPanel(): void {
  if (state.view !== 'combine') return;
  const t = state.t, $ = (id: string) => document.getElementById(id);
  const beat = $('cb-beat'), tt = $('cb-t'), capEl = $('cb-cap'), scrub = $('cb-scrub') as HTMLInputElement | null;
  if (beat) beat.textContent = phaseBeatAt(t);
  if (tt) tt.textContent = `${t.toFixed(2)} / ${phaseTotal().toFixed(2)} s${state.slow ? ' · 0.25x' : ''}`;
  if (capEl) capEl.textContent = captionAt(t);
  if (scrub && document.activeElement !== scrub) scrub.value = String(t);
  const pb = panel.querySelector<HTMLButtonElement>('button[data-k="play"]');
  if (pb) { pb.textContent = state.play ? 'Pause' : 'Play'; pb.classList.toggle('on', state.play); }
  panel.querySelectorAll<HTMLElement>('.key b').forEach((b, i) => {
    const kt = showAt(t).tt, a = 90 * Math.min(1, Math.max(0, (kt - (0.06 + 0.11 * i)) / 0.2));
    b.style.transform = `rotate(${a.toFixed(1)}deg)`;
    b.parentElement!.classList.toggle('on', a >= 90);
  });
}

// ---------- panel ----------
function cap(s: string): string { return s.charAt(0) + s.slice(1).toLowerCase(); }
const f1 = (v: number) => v.toFixed(1);
const mark = (ok: boolean) => (ok ? '<span style="color:#1f8a4c">✓</span>' : '<span style="color:#c62f2f">✗</span>');
const btn = (k: string, v: string, t: string) => `<button data-k="${k}" data-v="${v}">${t}</button>`;
panel.innerHTML = `
  <h1>SNAP TITANS · COMBINE SANDBOX <span>true size</span></h1>
  <div class="combos" id="combos"></div>
  <div class="row"><b>View</b>${btn('view', 'vehicles', 'Vehicles')}<button data-k="view" data-v="titan" id="formbtn"></button>${btn('view', 'combine', 'Combine')}</div>
  <div class="row"><b>Camera</b>${btn('cam', 'front', 'Front')}${btn('cam', 'side', 'Side')}${btn('cam', 'top', 'Top')}${btn('cam', 'threeq', '3/4')}</div>
  <div class="row"><b>Show</b>${btn('labels', '', 'Labels')}${btn('com', '', 'CoM')}${btn('colossus', '', 'Colossus')}${btn('ref', '', 'Ref picture')}</div>
  <hr><div id="readout"></div><hr><div id="hover"></div><div id="ft"></div>`;
panel.addEventListener('click', (e) => {
  const row = (e.target as HTMLElement).closest('tr[data-m]') as HTMLElement | null;
  if (row) { set({ focus: state.focus === row.dataset.m ? '' : row.dataset.m }); return; }
  const b = (e.target as HTMLElement).closest('button');
  if (!b || b.getAttribute('aria-disabled') === 'true') return; // an unmapped combo cannot be picked
  if (b.dataset.act === 'restart') { directed = true; set({ t: 0, play: true }); return; }
  if (b.dataset.act === 'split' || b.dataset.act === 'combine') { directed = true; setSoon({ phase: b.dataset.act === 'split' ? 'split' : 'build', t: 0, play: true }); return; }
  if (b.dataset.act === 'checks') {
    checksOpen = !checksOpen;
    b.setAttribute('aria-expanded', String(checksOpen));
    b.querySelector('.car')!.textContent = checksOpen ? '▾' : '▸';
    (b.nextElementSibling as HTMLElement).hidden = !checksOpen;
    return;
  }
  const k = b.dataset.k as keyof State, v = b.dataset.v;
  if (k === 'view' || k === 'pace' || k === 'combo') setSoon({ [k]: v });
  else if (k === 'cam') set({ [k]: v });
  else set({ [k]: !state[k] });
});
// planning a pace takes a few seconds: a note first, then the (blocking) plan on the next task
const busy = document.createElement('div');
busy.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);padding:8px 14px;border-radius:6px;background:rgba(42,46,52,0.88);color:#fff;font-size:13px;z-index:50;display:none;pointer-events:none';
document.body.appendChild(busy);
const PACE_NAME: Record<Pace, string> = { game: 'game', spec: 'fast', real: 'real' };
/** The pace a patch would plan first, or null when nothing needs planning. */
function needsPlan(patch: Patch): Pace | null {
  const v = VIEWS.includes(patch.view as View) ? (patch.view as View) : state.view;
  const p = PACES.includes(patch.pace as Pace) ? (patch.pace as Pace) : state.pace;
  const c = typeof patch.combo === 'string' && isMapped(patch.combo) ? patch.combo : state.combo;
  const ph = patch.phase === 'split' || patch.phase === 'build' ? patch.phase : state.phase;
  if (v !== 'combine') return null;
  if (!planned(p, c)) return p;
  return ph === 'split' && !planned(SPLIT_PACE[p], c) ? SPLIT_PACE[p] : null;
}
function showBusy(p: Pace | null): void {
  busy.textContent = p ? `Computing the combine (${PACE_NAME[p]} pace)...` : '';
  busy.style.display = p ? 'block' : 'none';
}
const nextTask = () => new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(res, 0))));
let pending = false;
function setSoon(patch: Patch): void {
  const p = needsPlan(patch);
  if (!p) { set(patch); return; }
  if (pending) return;
  pending = true;
  showBusy(p);
  void nextTask().then(() => { try { set(patch); } finally { pending = false; showBusy(null); } });
}
panel.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id === 'cb-scrub') set({ t: Number(el.value), play: false });
});
function vehiclesReadout(): string {
  const st = FORMS.vehicles.stats;
  const tallest = Math.max(...VSTATS.map((v) => v.height));
  const rows = VSTATS.map((v) => {
    const m = MACHINES[v.id];
    return `<tr data-m="${v.id}" class="${state.focus === v.id ? 'foc' : ''}"><td><span class="sw" style="background:${m.color}"></span>${cap(v.id)}</td><td>${f1(v.length)} ${mark(v.lenOk)}</td><td>${f1(v.height)}</td><td>${f1(v.width)}</td><td>${f1(v.mass)} ${mark(v.massOk)}</td><td>${f1(v.com[1])}</td></tr>`;
  }).join('');
  return `<div class="big">Vehicles · height <b>${f1(tallest)} m</b> (tallest) · mass <b>${f1(st.mass)} t</b></div>
    <table><tr><th>machine</th><th>L m</th><th>H m</th><th>W m</th><th>t</th><th>CoM m</th></tr>${rows}</table>
    <div class="ck"><span></span><span class="n">L and t checked against the spec (±0.5 m, ±1 t). Row faces +X, 4 m gaps, ${FORMS.vehicles.wps.length} blocks. Click a row to frame one vehicle.</span></div>`;
}
function titanReadout(): string {
  const st = FORMS.titan.stats;
  const cks = TITAN_CHECKS.map((c) => `<div class="ck ${c.info ? '' : c.pending ? 'pend' : c.ok ? 'ok' : 'bad'}"><i>${c.info ? 'i' : c.pending ? '?' : c.ok ? '✓' : '✗'}</i><span>${c.label} · <span class="v">${c.value}</span></span>${c.note ? `<span class="n">${c.note}</span>` : ''}</div>`).join('');
  return `<div class="big">${comboName()} · height <b>${f1(st.height)} m</b> · mass <b>${f1(st.mass)} t</b> · CoM <b>${f1(st.com[1])} m</b> up</div>
    <div style="margin-top:4px">${cks}</div>`;
}
/** The combo picker: the spec's eight entries; only mapped ones can be picked. */
function comboList(): string {
  return `<div class="ch">Combo</div>` + COMBO_LIST.map((c) => {
    const mapped = isMapped(c.id), on = c.id === state.combo;
    const ms = c.machines.map((m) => `<b style="background:${MACHINES[m].color}" title="${cap(m)}"></b>`).join('');
    // unmapped rows are aria-disabled (not disabled) so their machine-name tooltip still shows; picking one is a no-op
    return `<button class="cb${on ? ' on' : ''}${mapped ? '' : ' un'}" data-k="combo" data-v="${c.id}"${mapped ? '' : ' aria-disabled="true"'} title="${c.name}: ${c.machines.map(cap).join(', ')}${mapped ? '' : ' (not mapped yet)'}">`
      + `<span class="nm">${c.name}${c.kind === 'loadout' ? ' <small>loadout</small>' : ''}</span><span class="ms">${ms}</span><span class="h">${c.height_m} m</span>`
      + `<span class="st">${mapped ? 'mapped' : 'not mapped yet'}</span></button>`;
  }).join('');
}
const HOVER_HINT = '<span style="color:#8a8f97">Hover a block: machine, name, mode, mass.</span>';
function updatePanel(): void {
  const cl = document.getElementById('combos')!;
  if (cl.dataset.combo !== state.combo) { cl.innerHTML = comboList(); cl.dataset.combo = state.combo; }
  document.getElementById('formbtn')!.textContent = comboName();
  panel.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    const k = b.dataset.k as keyof State;
    if (!k) return;
    const on = k === 'view' || k === 'cam' || k === 'pace' || k === 'combo' ? state[k] === b.dataset.v : !!state[k];
    b.classList.toggle('on', on);
    if (k === 'ref') b.title = 'Approved TITAN picture, shown in the TITAN v2 view';
  });
  const ro = document.getElementById('readout')!;
  const sig = `${state.combo}|${state.pace}|${state.phase}`;
  if (state.view === 'combine') { if (ro.dataset.view !== 'combine' || ro.dataset.sig !== sig) ro.innerHTML = combineReadout(); updateAnimPanel(); }
  else ro.innerHTML = state.view === 'titan' ? titanReadout() : vehiclesReadout();
  ro.dataset.view = state.view;
  ro.dataset.sig = sig;
  showHover();
}

// ---------- hover ----------
let hover: string | null = null;
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function showHover(): void {
  const el = document.getElementById('hover')!;
  const wp = hover ? wpOf(hover) : undefined;
  if (!wp) { el.innerHTML = HOVER_HINT; return; }
  const p = wp.piece, m = MACHINES[p.machine];
  el.innerHTML = `<span class="m" style="color:${m.color}">${p.machine}</span> · ${p.kind} · <b>${p.mass_t} t</b><br>${p.name}<br><b>Mode:</b> ${wp.pl.mode}<br><span style="color:#6b7079">travel ${p.travel} · ${p.collar} collar · hinge ${p.hinge}</span>`;
}
renderer.domElement.addEventListener('pointermove', (e) => {
  const rect = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(meshList, false)[0];
  const key = hit ? (hit.object.userData.key as string) : null;
  if (key === hover) return;
  setHoverTint(hover, false);
  hover = key;
  setHoverTint(hover, true);
  if (key) {
    const wp = wpOf(key)!;
    setLines(hoverLines, edgePositions([wp]));
  }
  hoverLines.visible = !!key;
  showHover();
  render();
});
renderer.domElement.addEventListener('pointerleave', () => { if (!hover) return; setHoverTint(hover, false); hover = null; hoverLines.visible = false; showHover(); render(); });
function setHoverTint(key: string | null, on: boolean): void {
  const mesh = key ? meshes.get(key) : undefined;
  if (mesh && key) mesh.material = on ? hiMatFor(pieceOf(key)) : matFor(pieceOf(key));
}

// ---------- layout and state ----------
function layout(): void {
  document.body.classList.toggle('nopanel', !state.panel);
  const withRef = state.ref && state.view === 'titan' && state.combo === REF_COMBO;
  refBox.classList.toggle('show', withRef);
  stage.classList.toggle('withref', withRef);
  renderer.setSize(Math.max(1, stage.clientWidth), Math.max(1, stage.clientHeight));
}
const truthy = (v: unknown) => v === true || v === 1 || v === '1' || v === 'true' || v === 'on' || v === 'yes';
/** Put a mapped combo on show: its finished form, checks and socket labels; its plans are made on first use. */
function pickCombo(id: ComboId): void {
  state.combo = id;
  COMBO_PL = plMap(id);
  FORMS.titan = buildTitan();
  TITAN_CHECKS = formChecks(COMBOS[id]!, FORMS.titan.wps);
  // the old pick's combine objects (block edges, ghosts, flashes, lines) are hidden now: once combineBuilt is false,
  // showCombine(false) no longer reaches them, so a pick made together with a view change left them drawn there
  if (combineBuilt) for (const o of [animEdges, ...ghosts.values(), ...flashes.values(), busLines, linkLines, cableLines, ...puffs]) o.visible = false;
  PLAN = undefined as unknown as Plan; planPace = null; combineBuilt = false; IDLE = new Map();
  delete (FORMS as Partial<Record<View, Form>>).combine;
  shown = null; state.phase = 'build'; state.t = 0;
}
function set(patch: Patch): State {
  const prev = { ...state };
  // combo: only a mapped id is picked; an unmapped or unknown id leaves the current pick in place (no throw)
  if (typeof patch.combo === 'string' && patch.combo !== state.combo && isMapped(patch.combo)) pickCombo(patch.combo);
  if ((patch.phase === 'build' || patch.phase === 'split') && patch.phase !== state.phase) { state.phase = patch.phase; if (patch.t === undefined) state.t = 0; }
  if (patch.view !== undefined && VIEWS.includes(patch.view as View)) state.view = patch.view as View;
  if (patch.cam !== undefined && CAMS.includes(patch.cam as CamName)) state.cam = patch.cam as CamName;
  for (const k of ['labels', 'com', 'colossus', 'ref', 'play', 'slow', 'panel'] as const) if (patch[k] !== undefined) state[k] = truthy(patch[k]);
  if (patch.cam !== undefined || patch.view !== undefined) directed = true; // a camera (or view) button hands the camera back
  if (patch.pace !== undefined && PACES.includes(patch.pace as Pace)) state.pace = patch.pace as Pace;
  if (patch.mpp !== undefined) { const v = Number(patch.mpp); state.mpp = Number.isFinite(v) && v > 0 ? v : 0; }
  if (patch.focus !== undefined) { const f = String(patch.focus ?? '').toUpperCase() as MachineId; state.focus = ORDER.includes(f) ? f : ''; }
  if (state.view === 'combine') useCombine(state.pace); // plans the pace on first use; same beat, same share of it
  const total = state.view === 'combine' ? phaseTotal() : Infinity; // other views: clamped when the combine opens
  if (patch.t !== undefined) { const v = Number(patch.t); state.t = Math.min(total, Math.max(0, Number.isFinite(v) ? v : 0)); }
  else if (patch.play !== undefined && state.play && state.t >= total - 1e-6) state.t = 0; // play at the end restarts
  const form = FORMS[state.view];
  if (shown !== state.view) applyForm(form);
  else if (state.view === 'combine' && prev.pace !== state.pace) fitSun(form); // the sun follows the plan's frame
  if (state.view === 'combine') applyAnim(state.t);
  applyScale(form);
  layout();
  const reframe = prev.view !== state.view || prev.cam !== state.cam || prev.colossus !== state.colossus || prev.ref !== state.ref || prev.focus !== state.focus
    || prev.pace !== state.pace || prev.panel !== state.panel || prev.combo !== state.combo || prev.mpp !== state.mpp || !framed;
  if (directing()) { applyDirector(state.t); framed = true; }
  else if (reframe) { fitCamera(); framed = true; }
  updatePanel();
  render();
  loop();
  return { ...state };
}
let framed = false;
function mapT(t: number, a: Plan, b: Plan): number {
  if (t >= a.total - 1e-9) return b.total;
  const i = a.beats.findIndex((x) => t >= x.start && t < x.end);
  if (i < 0) return 0;
  const x = a.beats[i], y = b.beats[i], f = x.end > x.start ? (t - x.start) / (x.end - x.start) : 0;
  return y.start + f * (y.end - y.start);
}

declare global {
  interface Window {
    __sb: {
      set: (p: Patch) => State; state: () => State; info: () => unknown;
      anim: { sample: (t: number) => { key: string; pos: Vec3; travel: string; state: string }[] };
      caption: () => { combo: string; beat: string; t: number; total: number; text: string; pace: Pace; phase: Phase; planPace: Pace; k: number | null; beats: { name: string; start: number; end: number }[] };
    };
    __ready: boolean;
  }
}
window.__sb = {
  set,
  state: () => ({ ...state }),
  info: () => ({
    calls: lastCalls, view: state.view, issues: ISSUES,
    combo: state.combo,
    combos: COMBO_LIST.map((c) => ({ id: c.id, name: c.name, kind: c.kind, mapped: isMapped(c.id), machines: c.machines, height_m: c.height_m })),
    camera: { pos: camera.position.toArray(), target: (camera === persp ? ctlP : ctlO).target.toArray(), directed: directing() },
    titan: { height: FORMS.titan.stats.height, mass: FORMS.titan.stats.mass, com: FORMS.titan.stats.com, checks: TITAN_CHECKS },
    vehicles: VSTATS,
    // lazy: each field plans what it needs on first read (a pace takes seconds once); serializing all of it plans all three
    anim: lazyObj({
      pace: () => state.pace, total: () => paceData(state.pace).plan.total, beats: () => paceData(state.pace).plan.beats,
      lie: () => paceData(state.pace).plan.lie, checks: () => paceData(state.pace).checks, directed: () => directing(),
      // per pace: modes {fly, drive, jack, crane, hop, dock, rise}: {peak m/s, key, t, cap, moves}, hopG
      peakSpeeds: () => lazyObj(Object.fromEntries(PACES.map((p) => [p, () => paceData(p).peaks]))),
      paces: () => lazyObj(Object.fromEntries(PACES.map((p) => [p, () => {
        const { plan, checks, pacing: pc, clashes } = paceData(p);
        return {
          total: plan.total, beats: plan.beats, checks, k: plan.speed, caps: plan.caps, g: plan.g, pacing: pc, repairs: plan.repairs, buildClip: paceData(p).clip,
          clashes: clashes.clashes.slice(0, 10).map((c) => ({ a: c.a, b: c.b, depth: +c.depth.toFixed(3), dur: +c.dur.toFixed(3), t: +c.t.toFixed(2), deep: +c.deep.toFixed(3) })),
        };
      }]))),
      pacing: () => paceData(state.pace).pacing,
      // strict BUILD clip readout of the current pace {depth, a, b, t, limit, ok, samples}; a pass/fail check only for a
      // combo whose map sets buildClip (CHIMERA v2), the number only for TITAN v2
      buildClip: () => paceData(state.pace).clip,
      strictClip: () => COMBOS[state.combo]!.buildClip !== undefined,
      phase: () => state.phase,
      // the end of a split (phase time = split total) against the vehicle poses (the build's t = 0), by key
      split: () => splitInfo(),
      parked: () => Object.keys(parkedOf(paceData(state.pace).plan)),
    }),
  }),
  caption: () => {
    useCombine(state.pace);
    const { plan } = showAt(state.t);
    return { combo: comboName(), beat: phaseBeatAt(state.t), t: state.t, total: phaseTotal(), text: captionAt(state.t), pace: state.pace, phase: state.phase, planPace: plan.pace, k: plan.speed, beats: phaseBeats() };
  },
  anim: {
    // t in the current phase (a split runs backwards through its plan)
    sample: (t: number) => { useCombine(state.pace); const ps = posesAt(t); return [...ps.keys()].map((key) => { const p = ps.get(key)!; return { key, pos: p.pos, travel: showAt(t).plan.travel[key], state: p.state }; }); },
  },
};
/** Every block's pose at phase time t (what applyAnim draws). */
function posesAt(t: number): Map<string, PoseOut> { const { plan, tt } = showAt(t); return plan.poses(tt); }
/** The split check: the split's last frame against the vehicle poses of the build on show (its t = 0), by key. */
function splitInfo(): { pace: Pace; total: number; keys: number; maxPosErr: number; maxRotErr: number; ok: boolean } {
  useCombine(state.pace);
  const sp = splitPlan(), build = PLAN, ph = state.phase;
  state.phase = 'split';
  const end = posesAt(sp.total);
  state.phase = ph;
  let pe = 0, re = 0, n = 0;
  for (const k of build.keys) {
    const a = end.get(k), b = build.pose(k, 0);
    if (!a) { pe = Infinity; continue; }
    n++;
    pe = Math.max(pe, Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]));
    for (let i = 0; i < 9; i++) re = Math.max(re, Math.abs(a.m[i] - b.m[i]));
  }
  return { pace: sp.pace, total: sp.total, keys: n, maxPosErr: pe, maxRotErr: re, ok: n === build.keys.length && pe < 1e-6 && re < 1e-6 };
}
/** An object whose fields are computed on first read (enumerable getters, cached), so JSON and Playwright still see them all. */
function lazyObj<T extends Record<string, () => unknown>>(o: T): { [K in keyof T]: ReturnType<T[K]> } {
  const r = {} as { [K in keyof T]: ReturnType<T[K]> };
  for (const k of Object.keys(o) as (keyof T & string)[]) {
    let done = false, v: unknown;
    Object.defineProperty(r, k, { enumerable: true, get: () => { if (!done) { v = o[k](); done = true; } return v; } });
  }
  return r;
}
addEventListener('resize', () => { layout(); if (directing()) applyDirector(state.t); else fitCamera(); render(); });

// ---------- boot ----------
const q = new URLSearchParams(location.search);
const initial: Patch = {};
for (const k of ['view', 'cam', 'labels', 'com', 'colossus', 'ref', 'focus', 'pace', 't', 'play', 'slow', 'panel', 'combo', 'phase', 'mpp'] as const) if (q.has(k)) initial[k] = q.get(k);
try { await refImg.decode(); } catch { /* the picture is optional */ }
const firstPace = needsPlan(initial);
if (firstPace) { showBusy(firstPace); await nextTask(); } // opening on the combine: its plan is computed first
set(initial);
showBusy(null);
window.__ready = true;
