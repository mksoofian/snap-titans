/**
 * play-titan.html: the GRAND TITAN on its own (src/play/grandtitan). Live: W A S D walk (camera relative to the
 * giant's start), mouse = aim point on the ground, 1 punch, 2 bash, 3 slash, 4 ranged, 5 finisher, hold G guard,
 * T cutscene (transform 0..1 over 3.6 s), V next view.
 * URL flags (stills; every flag also works through __tv.set({...})):
 *   view=front|back|sideL|sideR|threeq|low|top|far|feet|chest|backclose|sideclose     camera, fixed to the giant's facing
 *   act=punch|bash|slash|ranged|finisher  &at=hit|<s>   play the move and step the real update to its (first) hit
 *   guard=1                                             hold the guard (steps 0.6 s)
 *   walk=<s>                                            walk forward at full speed for s seconds (stops mid-stride)
 *   cut=<k>                                             the cutscene pose at k (0..1)
 *   pose=group.x:-40,crouch:1                           extra channels on top (tuning)
 *   aim=x,y,z                                           aim point (world); default 60 m ahead at chest height
 *   cmp=1                                               scale line-up: Behemoth robot (10.4 m), CHIMERA, Ridgeback
 *   fx=0                                                hide the hit / bolt / footfall markers
 *   w, h, dpr                                           canvas size
 * window.__ready once loaded; window.__tv = { titan, set(opts), step(s), render(), info() }.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GRAND_TITAN_URL, TEEN_DIR } from '../cast';
import { GrandTitan, MOVES, type MoveName, type TitanEvent } from '../grandtitan';

declare global { interface Window { __tv: unknown; __ready: boolean } }
window.__ready = false;

const q = new URLSearchParams(location.search);
const W = Number(q.get('w') ?? innerWidth), H = Number(q.get('h') ?? innerHeight);
const info = document.getElementById('info')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Number(q.get('dpr') ?? 1));
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#bcc8d4');
scene.fog = new THREE.Fog('#bcc8d4', 220, 600);
scene.add(new THREE.HemisphereLight('#ffffff', '#6b6458', 1.4));
const sun = new THREE.DirectionalLight('#fff2dc', 2.4);
sun.position.set(-40, 80, 50); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ color: '#9a9488', roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const grid = new THREE.GridHelper(400, 40, '#6f6a60', '#857f74'); (grid.material as THREE.Material).opacity = 0.5;
(grid.material as THREE.Material).transparent = true; grid.position.y = 0.02; scene.add(grid);
const camera = new THREE.PerspectiveCamera(30, W / H, 0.5, 3000);

const titan = new GrandTitan({ url: GRAND_TITAN_URL });
scene.add(titan.group);

// ---- fx markers for events
const showFx = q.get('fx') !== '0';
const fx: { o: THREE.Object3D; life: number }[] = [];
const log: string[] = [];
const fxMat = (c: string, o = 0.45) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false });
function addFx(o: THREE.Object3D, life = 1.2): void { if (!showFx) return; scene.add(o); fx.push({ o, life }); }
const onEv = (e: TitanEvent): void => {
  const f = (v: THREE.Vector3) => `${v.x.toFixed(1)},${v.y.toFixed(1)},${v.z.toFixed(1)}`;
  if (e.type === 'hit') {
    log.push(`hit ${e.move} ${e.shape} at ${f(e.at)} r ${e.radius}`);
    if (e.shape === 'reach') { const m = new THREE.Mesh(new THREE.SphereGeometry(e.radius, 24, 16), fxMat('#ff5a3c', 0.14)); m.position.copy(e.at); addFx(m); }
    else { const m = new THREE.Mesh(new THREE.RingGeometry(e.radius - 1, e.radius, 64), fxMat(e.shape === 'quake' ? '#ffb020' : '#ff3c8c', 0.6)); m.rotation.x = -Math.PI / 2; m.position.copy(e.at).setY(0.1); addFx(m); }
  } else if (e.type === 'fire') {
    log.push(`fire ${e.move} from ${f(e.from)}`);
    const g = new THREE.BufferGeometry().setFromPoints([e.from, e.to]);
    addFx(new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#5fe8ff' })));
    const m = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 8), fxMat('#5fe8ff', 0.9)); m.position.copy(e.from); addFx(m);
  } else if (e.type === 'footfall') {
    log.push(`footfall ${e.foot}`);
    const m = new THREE.Mesh(new THREE.RingGeometry(3.2, 4, 40), fxMat('#e8dcc0', 0.7)); m.rotation.x = -Math.PI / 2; m.position.copy(e.at).setY(0.08); addFx(m, 0.8);
  } else log.push(`${e.type} ${JSON.stringify(e)}`);
  if (log.length > 12) log.shift();
};
for (const t of ['hit', 'fire', 'footfall', 'action', 'guard'] as const) titan.on(t, onEv);

// ---- comparison line-up
async function glb(url: string): Promise<THREE.Group | null> {
  try {
    const r = await fetch(url); if (!r.ok) return null;
    const buf = await r.arrayBuffer();
    if (new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') return null;
    const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder);
    const g = (await l.parseAsync(buf, url.replace(/[^/]*$/, ''))).scene;
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    return g;
  } catch { return null; }
}
async function lineUp(): Promise<void> {
  const b = await glb(`${TEEN_DIR}/behemoth_exo.glb`); if (b) { b.position.set(-16, 0, 6); scene.add(b); }
  const c = await glb('assets/play/chimera-model.glb'); if (c) { c.position.set(34, 0, -6); c.rotation.y = -0.5; scene.add(c); }
  const r = await glb('assets/play/ridgeback.glb'); if (r) { r.position.set(-48, 0, -24); r.rotation.y = 0.6; scene.add(r); }
}

// ---- camera views (relative to the giant's position and facing)
const VIEWS: Record<string, [number, number, number, number]> = {
  // [right-of-facing, up, ahead, look-at height]
  front: [0, 14, 78, 13], back: [0, 14, -78, 13], sideL: [78, 14, 0, 13], sideR: [-78, 14, 0, 13],
  threeq: [48, 24, 60, 12], low: [22, 4, 44, 15], feet: [14, 6, 24, 3.5], chest: [10, 20, 30, 18], backclose: [-14, 20, -36, 15], sideclose: [-40, 18, -6, 15], top: [0.01, 110, 0.01, 0], far: [70, 40, 130, 10],
};
let view = q.get('view') ?? 'threeq';
function placeCam(): void {
  const v = VIEWS[view] ?? VIEWS.threeq;
  const p = titan.group.position, h = titan.heading, c = Math.cos(h), s = Math.sin(h);
  const cmp = q.get('cmp') === '1' ? 1.5 : 1;
  // local +x is the giant's left; "right-of-facing" value is along local +x here (sideL looks from its left)
  const lx = v[0] * cmp, lz = v[2] * cmp;
  camera.position.set(p.x + lx * c + lz * s, v[1] * (cmp > 1 ? 1.3 : 1), p.z - lx * s + lz * c);
  camera.lookAt(p.x, v[3], p.z);
  if (view === 'top') camera.up.set(Math.sin(h), 0, Math.cos(h)); else camera.up.set(0, 1, 0);
  camera.lookAt(p.x, v[3], p.z);
}

function step(s: number): void {
  const n = Math.round(s * 60);
  for (let i = 0; i < n; i++) {
    titan.update(1 / 60);
    for (let j = fx.length - 1; j >= 0; j--) { fx[j].life -= 1 / 60; if (fx[j].life <= 0) { scene.remove(fx[j].o); fx.splice(j, 1); } }
  }
}
function infoText(): string {
  const L = titan.last;
  return [`GRAND TITAN  ${titan.tris} tris  ${titan.height.toFixed(1)} m  view ${view}`,
    `action ${titan.action ?? '-'} t ${titan.actionT.toFixed(2)}  guard ${titan.guarding}  walk ${titan.walkAmount.toFixed(2)} speed ${titan.groundSpeed.toFixed(1)}`,
    `keys: WASD walk, 1 punch 2 bash 3 slash 4 ranged 5 finisher, G guard, T cutscene, V view`,
    ...log, Object.keys(L).length ? '' : ''].join('\n');
}
/** Rough self-intersection check: every skinned vertex goes into a VOX m grid by group; a cell shared by two groups
 *  is a contact. Returns pairs whose shared cells exceed the rest pose's (adjacent parts touch at rest) by > 2. */
const VOX = 0.6;
let restClash: Map<string, number> | null = null;
function contacts(): Map<string, number> {
  const m = titan.mesh!; m.updateMatrixWorld(true); m.skeleton.update();
  const pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex;
  const names = m.skeleton.bones.map((b) => b.name);
  const cell = new Map<string, number>(); // key -> bitmask-ish: first group index + 1, or -1 for many
  const shared = new Map<string, Set<number>>();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i); m.applyBoneTransform(i, v);
    const k = `${Math.floor(v.x / VOX)},${Math.floor(v.y / VOX)},${Math.floor(v.z / VOX)}`;
    const g = si.getX(i), c = cell.get(k);
    if (c === undefined) cell.set(k, g);
    else if (c !== g) { let st = shared.get(k); if (!st) shared.set(k, st = new Set([c])); st.add(g); }
  }
  const out = new Map<string, number>();
  for (const st of shared.values()) {
    const a = [...st].sort((x, y) => x - y);
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) { const k = `${names[a[i]]}/${names[a[j]]}`; out.set(k, (out.get(k) ?? 0) + 1); }
  }
  return out;
}
function clash(): string {
  if (!restClash) { const keep = titan.over; titan.reset(); restClash = contacts(); titan.over = keep; }
  const now = contacts(), bad: string[] = [];
  for (const [k, n] of now) { const r = restClash.get(k) ?? 0; if (n > r + 2) bad.push(`${k} +${n - r}`); }
  return bad.sort().join(', ') || 'none';
}

/** a contact sheet: each cell is a set() still; drawn on a 2D canvas over the page (for shots.mjs) */
function sheet(cells: (SetOpts & { label?: string })[], cols = 4): string {
  const rows = Math.ceil(cells.length / cols), cw = Math.floor(W / cols), ch = Math.floor(H / rows);
  let cv = document.getElementById('sheet') as HTMLCanvasElement | null;
  if (!cv) { cv = document.createElement('canvas'); cv.id = 'sheet'; cv.style.cssText = 'position:absolute;left:0;top:0;'; document.body.appendChild(cv); }
  cv.width = W; cv.height = H;
  const c2 = cv.getContext('2d')!;
  c2.fillStyle = '#222'; c2.fillRect(0, 0, W, H);
  const out: string[] = [];
  cells.forEach((o, i) => {
    set(o);
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    // crop the centre of the frame to the cell's aspect
    const a = cw / ch, sw = Math.min(W, H * a), sh = sw / a;
    c2.drawImage(renderer.domElement, (W - sw) / 2, (H - sh) / 2, sw, sh, x, y, cw, ch);
    c2.fillStyle = '#fff'; c2.font = '13px ui-monospace, Menlo, monospace';
    c2.fillText(o.label ?? `${o.act ?? (o.guard ? 'guard' : o.walk ? `walk ${o.walk}` : o.cut !== undefined ? `cut ${o.cut}` : 'rest')} ${o.view ?? view}${o.at !== undefined ? ' t ' + o.at : ''}`, x + 6, y + 16);
    c2.strokeStyle = '#000'; c2.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
    out.push(`${i} ${o.label ?? o.act ?? (o.guard ? 'guard' : o.walk ? 'walk ' + o.walk : 'rest')}: ${clash()}`);
  });
  info.textContent = '';
  return out.join('\n');
}
function render(): void { placeCam(); renderer.render(scene, camera); info.textContent = infoText(); }

interface SetOpts { view?: string; act?: MoveName; at?: string | number; guard?: boolean; walk?: number; cut?: number; pose?: string; aim?: number[] | null }
function parsePose(s: string | undefined | null): Record<string, number> {
  const o: Record<string, number> = {};
  for (const kv of (s ?? '').split(',')) { const [k, v] = kv.split(':'); if (k && v !== undefined) o[k.trim()] = Number(v); }
  return o;
}
function set(o: SetOpts): string {
  if (o.view) view = o.view;
  titan.group.position.set(0, 0, 0); titan.heading = 0; titan.reset();
  for (const f of fx) scene.remove(f.o); fx.length = 0; log.length = 0;
  titan.over = parsePose(o.pose);
  const aim = o.aim === null ? null : new THREE.Vector3(...(o.aim ?? [0, 14, 60]));
  titan.aimAt(aim);
  step(0.5);
  if (o.cut !== undefined) { titan.transform(o.cut, new THREE.Vector3(), 0); render(); return infoText(); }
  if (o.walk) { titan.setMove(0, 99); step(o.walk); }
  if (o.guard) { titan.guard(true); step(0.6); }
  if (o.act) {
    titan.play(o.act);
    const spec = MOVES[o.act];
    const t = o.at === undefined || o.at === 'hit' ? spec.hits[0].t : Number(o.at);
    step(t + 1 / 120);
  }
  render();
  return infoText();
}

// ---- live controls
const keys = new Set<string>();
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase(); keys.add(k);
  const acts: Record<string, MoveName> = { '1': 'punch', '2': 'bash', '3': 'slash', '4': 'ranged', '5': 'finisher' };
  if (acts[k]) titan.play(acts[k]);
  if (k === 'v') { const n = Object.keys(VIEWS); view = n[(n.indexOf(view) + 1) % n.length]; }
  if (k === 't') cutT = 0;
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
addEventListener('mousemove', (e) => {
  mouse.set((e.clientX / W) * 2 - 1, -(e.clientY / H) * 2 + 1); ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObject(ground)[0]; if (hit) titan.aimAt(hit.point.setY(8));
});
let cutT = -1, live = false, prev = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
  if (cutT >= 0) {
    cutT += dt; const k = cutT / 3.6;
    if (k < 1) titan.transform(k, new THREE.Vector3(), titan.heading); else { titan.begin(titan.group.position.clone(), titan.heading); cutT = -1; }
  } else {
    const f = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0), r = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
    titan.setMove(-r * 6, f * 6);
    titan.guard(keys.has('g'));
    titan.update(dt);
  }
  for (let j = fx.length - 1; j >= 0; j--) { fx[j].life -= dt; if (fx[j].life <= 0) { scene.remove(fx[j].o); fx.splice(j, 1); } }
  render();
  requestAnimationFrame(loop);
}

(async () => {
  const ok = await titan.ready;
  if (q.get('cmp') === '1') await lineUp();
  if (!ok) { info.textContent = `no Grand Titan model at ${GRAND_TITAN_URL}`; window.__ready = true; return; }
  const aim = q.get('aim');
  const hasStill = ['act', 'guard', 'walk', 'cut', 'pose'].some((k) => q.has(k));
  set({ view, act: (q.get('act') as MoveName) ?? undefined, at: q.get('at') ?? undefined, guard: q.get('guard') === '1',
    walk: q.has('walk') ? Number(q.get('walk')) : undefined, cut: q.has('cut') ? Number(q.get('cut')) : undefined,
    pose: q.get('pose') ?? undefined, aim: aim ? aim.split(',').map(Number) : undefined });
  window.__tv = { titan, set, sheet, contacts: (o: SetOpts = {}) => { set(o); return [...contacts()].map(([k, n]) => `${k} ${n}`).join(', '); }, clash: () => clash(), setClash: (o: SetOpts) => { set(o); return clash(); }, step: (s: number) => { step(s); render(); return infoText(); }, render, info: infoText };
  window.__ready = true;
  live = !hasStill && q.get('manual') !== '1';
  if (live) requestAnimationFrame(loop);
})();
