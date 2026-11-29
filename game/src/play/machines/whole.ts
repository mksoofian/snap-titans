/**
 * R4 (29 Nov): the WHOLE Tripo low-poly model of each machine, drawn in the vehicle phase on top of the same gameplay
 * body (it rides the unit's chassis group, so heading, position, terrain tilt, hop, bob and the disabled sag all
 * apply). The code-built modules stay simulated underneath (hidden) and are what flies apart at the call.
 *
 * GLBs: public/assets/play/<id>-whole.glb from tools/blender/whole_vehicle.py: origin on the ground under the
 * model's bounding-box centre, facing +Z, metres, one uniform scale (its length = the code-built footprint length,
 * capped so no axis exceeds 1.6x the footprint, 1.25x for the Aspidochelone), one mesh, one material with a 1024 px base-colour atlas.
 * The model is placed at the footprint's XZ centre (bounds of the VEHICLES piece boxes) so the swap to the modules
 * at the call keeps place, heading and length.
 *
 * SPOTS: where the visible guns and gear are on each model, in the MODEL frame above (read off orthographic side /
 * top / back renders of the exported GLBs, .work/round2/models/w-*.png). index.ts adds the footprint offset.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CelUniforms } from '../../gfx/materials';
import { ModelMaterial } from '../../gfx/modelMaterial';
import type { MachineId } from '../types';
import { addLod } from './lod';

type V3 = readonly [number, number, number];
export interface WholeSpots {
  /** main weapon muzzle (unit.muzzle) */
  muzzle: V3;
  /** named anchors that move to the model while it is shown (others keep the module's) */
  anchors: Record<string, V3>;
  /** Phoenix: rotor hub (blur disc centre) and blade radius */
  rotor?: { at: V3; r: number };
}
export const WHOLE_SPOTS: Record<MachineId, WholeSpots> = {
  // roof gun barrel tip; the nine-tube rack's tips (rear roof, tubes curving up and forward)
  KITSUNE: { muzzle: [0, 3.07, 2.93], anchors: { salvo: [0, 4.1, 0.17], cockpit: [0, 2.6, 2.6] } },
  // right exhaust stack / mortar top (the code main gun is beh.mortar#0, the right stack, -X)
  BEHEMOTH: { muzzle: [-1.27, 6.5, -2.33], anchors: { blade: [0, 0.2, 6.6] } },
  // grab arm jaw (main); boom-tip hook; winch at the boom root
  LADON: { muzzle: [0, 3.6, 3.9], anchors: { jaw: [0, 3.6, 3.9], hook: [0, 3.3, 4.67], winch: [0, 4.0, -3.4] } },
  // chin gun under the beak nose
  PHOENIX: { muzzle: [0, 0.73, 5.33], anchors: { cockpit: [0, 2.3, 4.2], drones: [1.4, 1.6, 1.0] }, rotor: { at: [0, 4.68, 1.27], r: 5.0 } },
  // bow cannon at the nose; drum launcher / deck on the conning tower
  ASPIDOCHELONE: { muzzle: [0, 4.15, 8.0], anchors: { shell: [0, 8.65, 0], cockpit: [0, 8.1, 1.35] } },
};
/** per machine paint saturation push in the cel model shader (1 = the atlas as is) */
const SAT: Partial<Record<MachineId, number>> = { PHOENIX: 1.25, KITSUNE: 1.2 };

export interface WholeModel { group: THREE.Group; mat: ModelMaterial; tris: number; rotorDisc: THREE.Mesh | null }

/** load one whole model; null when the file is missing (Vite answers index.html: check the GLB magic) */
export async function loadWhole(file: string, id: MachineId, cel: CelUniforms): Promise<WholeModel | null> {
  const res = await fetch(`assets/play/${file}`);
  if (!res.ok) return null;
  const buf = await res.arrayBuffer();
  if (buf.byteLength < 12 || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') return null;
  const gltf = await new GLTFLoader().parseAsync(buf, 'assets/play/');
  gltf.scene.updateMatrixWorld(true);
  const group = new THREE.Group();
  group.name = `whole:${id}`;
  let mat: ModelMaterial | null = null;
  let tris = 0;
  gltf.scene.traverse((o) => {
    const src = o as THREE.Mesh;
    if (!src.isMesh) return;
    const g = src.geometry.clone();
    g.applyMatrix4(src.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!mat) {
      const sm = (Array.isArray(src.material) ? src.material[0] : src.material) as THREE.MeshStandardMaterial;
      const map = sm?.map;
      if (!map) return;
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      mat = new ModelMaterial(map, cel);
      mat.sat.value = SAT[id] ?? 1;
    }
    const m = new THREE.Mesh(g, mat);
    m.name = `whole:${id}`;
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
    addLod(m, 0.32, 50, 'machine', group); // budget pass 29 Nov: a far version (machines/lod.ts)
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  if (!mat || !group.children.length) return null;
  let rotorDisc: THREE.Mesh | null = null;
  const rot = WHOLE_SPOTS[id].rotor;
  if (rot) { // the model's blades are fixed: a faint blur disc shows them turning in flight (opacity follows rotor rate)
    const dm = new THREE.MeshBasicMaterial({ color: 0x9a9890, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    rotorDisc = new THREE.Mesh(new THREE.CircleGeometry(rot.r, 40), dm);
    rotorDisc.rotation.x = -Math.PI / 2;
    rotorDisc.position.set(rot.at[0], rot.at[1] + 0.05, rot.at[2]);
    rotorDisc.name = 'whole:rotor-blur';
    rotorDisc.visible = false;
    group.add(rotorDisc);
  }
  return { group, mat, tris, rotorDisc };
}
