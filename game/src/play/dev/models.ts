/**
 * play-models.html: check the real 3D models (tools/blender/mythic_modules.py, mythic_ember.py) against the module boxes.
 *   ?id=KITSUNE           one machine's module nodes at its VEHICLE placements, beside wireframe boxes
 *   ?form=chimera         every machine that has a model, its modules at the CHIMERA v2 placements (placeForm)
 *   ?id=ridgeback         the Ember with a 35 m ruler
 *   ?cam=side|front|top|threeq    ?dir=/assets/play/ (where manifest.json and the GLBs are; e.g. /captures/mythic-dryrun/)
 *   ?boxes=1              wireframe piece boxes over the modules (the default; ?boxes=0 hides them)   ?solo=<node>   one node only
 *   The HUD also prints the FIT check: the largest distance any module vertex lies outside its piece box (rule: <= 0.10 m).
 * The boxes come from the same sandbox data tools/mythic_boxes.mjs writes to boxes.json (vehicle frame: recentred so the
 * origin is under the bounds centre). A missing manifest, entry or GLB is reported in the HUD, never as a console error.
 * window.__ready = true when everything that exists is loaded; window.__models has the loaded node list.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { COMBOS, MACHINES, ORDER, VEHICLES, type MachineId } from '../../sandbox/data';
import { bounds, pieceBoxes, placeForm, type WorldPiece } from '../../sandbox/measure';
import type { Vec3 } from '../../sandbox/math';

declare global { interface Window { __models?: unknown } }

const q = new URLSearchParams(location.search);
const idArg = (q.get('id') ?? 'KITSUNE').toUpperCase();
const form = (q.get('form') ?? '').toLowerCase();
const camArg = q.get('cam') ?? 'threeq';
const dir = (q.get('dir') ?? '/assets/play/').replace(/\/?$/, '/');
const showBoxes = q.get('boxes') !== '0';
const solo = q.get('solo');
const hud = document.getElementById('hud')!;
const lines: string[] = [];
const say = (s: string) => { lines.push(s); hud.textContent = lines.join('\n'); };

const W = Number(q.get('w') ?? innerWidth), H = Number(q.get('h') ?? innerHeight);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Number(q.get('dpr') ?? 1));
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#cfd6dc');
scene.add(new THREE.HemisphereLight('#ffffff', '#6b6458', 1.1));
const key = new THREE.DirectionalLight('#fff4e0', 2.2); key.position.set(-30, 50, 25); scene.add(key);
const fill = new THREE.DirectionalLight('#c8d8ff', 0.8); fill.position.set(30, 20, -30); scene.add(fill);
const grid = new THREE.GridHelper(80, 80, '#8a8f96', '#aab0b6'); scene.add(grid);
const camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 2000);

async function loadGlb(url: string): Promise<THREE.Group | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const buf = await r.arrayBuffer();
    if (buf.byteLength < 12 || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') return null; // Vite gives index.html for a missing file
    const g = await new GLTFLoader().parseAsync(buf, url.replace(/[^/]*$/, ''));
    return g.scene;
  } catch { return null; }
}
async function loadManifest(): Promise<{ machines?: Record<string, { file: string }>; ember?: Record<string, { file: string }> }> {
  try { const r = await fetch(dir + 'manifest.json'); return JSON.parse(await r.text()); } catch { return {}; }
}

/** node name -> mesh, for one machine GLB (nodes are in their piece frame). */
function nodesOf(g: THREE.Group): Map<string, THREE.Mesh> {
  const out = new Map<string, THREE.Mesh>();
  g.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const m = o as THREE.Mesh;
    const mat = m.material as THREE.MeshStandardMaterial;
    m.material = new THREE.MeshStandardMaterial({ map: mat.map ?? null, emissiveMap: mat.emissiveMap ?? null, emissive: mat.emissiveMap ? new THREE.Color('#ffffff') : new THREE.Color('#000000'), roughness: 0.8, metalness: 0, side: q.get('double') === '1' ? THREE.DoubleSide : THREE.FrontSide });
    out.set((m.userData.name as string | undefined) ?? m.name, m); // GLTFLoader strips '.' from names; the original is in userData.name
  });
  return out;
}

const tri = (m: THREE.Mesh) => (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
const matOf = (m: number[]) => new THREE.Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);

function wireBox(c: Vec3, m: number[], s: Vec3, color: string): THREE.LineSegments {
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(s[0], s[1], s[2])), new THREE.LineBasicMaterial({ color }));
  e.matrixAutoUpdate = false;
  e.matrix.copy(new THREE.Matrix4().makeTranslation(c[0], c[1], c[2]).multiply(matOf(m)));
  return e;
}

/** place one piece: its wireframe boxes and (if loaded) its model node(s). offset = recentring for vehicle frame. */
type Stats = { placed: number; tris: number; missing: string[]; maxOver: number; worst: string; over: string[] };

/** largest distance (m) any vertex of mesh m (with local matrix ml in the piece frame) lies outside every sub-box. */
function overflowOf(m: THREE.Mesh, ml: THREE.Matrix4, boxes: { c: Vec3; m: number[]; s: Vec3 }[]): number {
  const pos = m.geometry.attributes.position;
  const v = new THREE.Vector3();
  const inv = boxes.map((b) => new THREE.Matrix4().makeTranslation(b.c[0], b.c[1], b.c[2]).multiply(matOf(b.m)).invert());
  let worst = 0;
  for (let i = 0; i < pos.count; i++) {
    let best = Infinity;
    for (let k = 0; k < boxes.length; k++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(ml).applyMatrix4(inv[k]);
      const s = boxes[k].s;
      const qx = Math.max(Math.abs(v.x) - s[0] / 2, 0), qy = Math.max(Math.abs(v.y) - s[1] / 2, 0), qz = Math.max(Math.abs(v.z) - s[2] / 2, 0);
      best = Math.min(best, Math.hypot(qx, qy, qz));
      if (best === 0) break;
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

function placePiece(wp: WorldPiece, offset: Vec3, nodes: Map<string, THREE.Mesh> | null, color: string, stats: Stats) {
  const root = new THREE.Group();
  root.matrixAutoUpdate = false;
  root.matrix.copy(new THREE.Matrix4().makeTranslation(wp.pos[0] + offset[0], wp.pos[1] + offset[1], wp.pos[2] + offset[2]).multiply(matOf(wp.m)));
  scene.add(root);
  const knee = wp.knee ?? 0;
  const boxes = pieceBoxes(wp.piece, knee);
  if (showBoxes) for (const sb of boxes) root.add(wireBox(sb.c, sb.m, sb.s, color));
  if (!nodes) return;
  const base = wp.key.replace('#', '_');
  const names = wp.piece.hinge === 'mid' ? [base + '_a', base + '_b'] : [base];
  for (const n of names) {
    if (solo && n !== solo) continue;
    const src = nodes.get(n);
    if (!src) { stats.missing.push(n); continue; }
    const m = src.clone();
    if (n.endsWith('_b') && knee) {
      // the +Z half turns about the piece's X axis on the outer face of the bend (measure.ts pieceBoxes)
      const ay = knee > 0 ? wp.piece.size[1] / 2 : -wp.piece.size[1] / 2;
      m.matrixAutoUpdate = false;
      m.matrix.copy(new THREE.Matrix4().makeTranslation(0, ay, 0).multiply(new THREE.Matrix4().makeRotationX(knee * Math.PI / 180)).multiply(new THREE.Matrix4().makeTranslation(0, -ay, 0)));
    }
    root.add(m);
    // the half nodes are checked against their own half box (the _b half against the bent box when the knee turns)
    const own = names.length === 2 ? [boxes[n.endsWith('_a') ? 0 : Math.min(1, boxes.length - 1)]] : boxes;
    const ov = overflowOf(m, m.matrixAutoUpdate ? new THREE.Matrix4() : m.matrix, own);
    if (ov > stats.maxOver) { stats.maxOver = ov; stats.worst = n; }
    if (ov > 0.1) stats.over.push(`${n} ${ov.toFixed(2)}`);
    stats.placed++;
    stats.tris += tri(m);
  }
}

let framed = new THREE.Box3();
function frame(box: THREE.Box3, cam = camArg) {
  framed = box;
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const r = s.length() / 2;
  const half = (camera.fov * Math.PI) / 360;
  const d = r / Math.sin(Math.min(half, Math.atan(Math.tan(half) * camera.aspect))) * 0.95;
  const dirs: Record<string, THREE.Vector3> = {
    side: new THREE.Vector3(-1, 0.02, 0), front: new THREE.Vector3(0, 0.02, 1), top: new THREE.Vector3(0, 1, 0.0001), threeq: new THREE.Vector3(-0.75, 0.45, 0.9).normalize(),
  };
  const v = dirs[cam] ?? dirs.threeq;
  camera.position.copy(c).addScaledVector(v, d);
  camera.lookAt(c);
  renderer.render(scene, camera);
}
(window as unknown as { __cam: (c: string) => void }).__cam = (c: string) => frame(framed, c);

async function main() {
  const man = await loadManifest();
  const all = new THREE.Box3();
  if (idArg === 'RIDGEBACK' && !form) {
    const f = man.ember?.ridgeback?.file;
    const g = f ? await loadGlb(dir + f) : null;
    if (g) { nodesOf(g); scene.add(g); let t = 0; g.traverse((o) => { if ((o as THREE.Mesh).isMesh) t += tri(o as THREE.Mesh); }); say(`ridgeback: ${f}, ${t} tris`); all.expandByObject(g); }
    else say(`ridgeback: no model (${f ? 'missing or not a GLB: ' + f : 'no manifest entry'})`);
    // 35 m ruler beside it, ticks every 5 m
    const pts: number[] = [];
    const x = (all.isEmpty() ? 4 : all.max.x) + 1.5;
    pts.push(x, 0.05, -17.5, x, 0.05, 17.5);
    for (let z = -17.5; z <= 17.51; z += 5) pts.push(x, 0.05, z, x, z % 10 === 2.5 || z === -17.5 || z === 17.5 ? 2 : 1, z);
    const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    scene.add(new THREE.LineSegments(g2, new THREE.LineBasicMaterial({ color: '#b02020' })));
    all.expandByPoint(new THREE.Vector3(x, 2, -17.5)).expandByPoint(new THREE.Vector3(-x, 0, 17.5));
    say('ruler: 35 m, ticks every 5 m');
  } else {
    const ids: MachineId[] = form === 'chimera' ? ORDER : [idArg as MachineId];
    if (!MACHINES[ids[0]]) { say(`unknown id ${idArg}`); window.__ready = true; return; }
    const models: Partial<Record<MachineId, Map<string, THREE.Mesh>>> = {};
    for (const id of ids) {
      const f = man.machines?.[id]?.file;
      const g = f ? await loadGlb(dir + f) : null;
      if (g) models[id] = nodesOf(g);
      say(`${id}: ${g ? f + ', ' + models[id]!.size + ' nodes' : 'no model (' + (f ? 'missing or not a GLB: ' + f : 'no manifest entry') + ')'}`);
    }
    const stats: Stats = { placed: 0, tris: 0, missing: [], maxOver: 0, worst: '', over: [] };
    if (form === 'chimera') {
      for (const wp of placeForm(COMBOS.CHIMERA_V2.placements)) placePiece(wp, [0, 0, 0], models[wp.piece.machine] ?? null, MACHINES[wp.piece.machine].color, stats);
    } else {
      const id = ids[0];
      const wps = placeForm(VEHICLES[id]);
      const b = bounds(wps);
      const off: Vec3 = [-(b.min[0] + b.max[0]) / 2, 0, -(b.min[2] + b.max[2]) / 2];
      for (const wp of wps) placePiece(wp, off, models[id] ?? null, MACHINES[id].color, stats);
    }
    say(`placed ${stats.placed} nodes, ${stats.tris} tris${stats.missing.length ? '; missing nodes: ' + stats.missing.join(', ') : ''}`);
    if (stats.placed) say(`fit: max ${stats.maxOver.toFixed(3)} m outside a box (${stats.worst}); over 0.10 m: ${stats.over.length ? stats.over.join(', ') : 'none'}`);
    window.__models = stats;
    scene.updateMatrixWorld(true);
    scene.traverse((o) => { if ((o as THREE.Mesh).isMesh || (o as THREE.LineSegments).isLineSegments) if (o !== grid) all.expandByObject(o); });
  }
  if (all.isEmpty()) all.set(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 5, 5));
  say(`view: ${form || idArg} / ${camArg}   dir ${dir}`);
  frame(all);
  window.__ready = true;
}
main();
addEventListener('resize', () => { if (q.has('w')) return; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); renderer.render(scene, camera); });
