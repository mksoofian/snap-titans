/**
 * R16 third stage hook (TEEN): the GRAND TITAN, a standing combined giant that CHIMERA turns into on a second call.
 * The model is not delivered yet (cast.ts GRAND_TITAN_URL = assets/play/teen/grand-titan.glb). With the file missing
 * this is inert: `present` stays false, the HUD never offers it and the game never enters the titan stage.
 *
 * What the giant must provide (the contract a real implementation replaces this placeholder with):
 *   present            true once the model loaded (the HUD shows the call prompt only then)
 *   root               its THREE.Group, added to the scene, hidden until the cutscene
 *   transform(k, at, yaw)  the frozen-world cutscene, k 0..1: CHIMERA (at / yaw = its root pose) becomes the giant.
 *                      The game hides CHIMERA at k >= 0.5 (under the cutscene's flash) and shows root from then on.
 *   begin(at, yaw)     the titan stage starts: root live at CHIMERA's pose
 *   update(dt, at, yaw, move)  per tick in the titan stage. For now the game keeps CHIMERA's walk, weapons and rules
 *                      running underneath (hidden) and the giant follows its pose (move 0..1 = walk amount). A real giant
 *                      brings its own controller later (types.ts GameLike.titan* when it lands).
 *   end()              back out (CHIMERA splits, a reset): root hidden
 * Dev flag to exercise the plumbing with any GLB: `titanurl=assets/play/chimera-model.glb`.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { PlayCtx } from '../types';

export interface GrandTitanLike {
  readonly present: boolean;
  readonly root: THREE.Group;
  /** resolves true once the model is loaded, false when it is missing or broken (never rejects) */
  readonly ready: Promise<boolean>;
  transform(k: number, at: THREE.Vector3, yaw: number): void;
  begin(at: THREE.Vector3, yaw: number): void;
  update(dt: number, at: THREE.Vector3, yaw: number, move: number): void;
  end(): void;
}

/** the giant stands about this tall (m); CHIMERA is about 13 m at the shoulder */
const HEIGHT = 46;

export function createGrandTitan(ctx: PlayCtx, url: string): GrandTitanLike {
  const root = new THREE.Group();
  root.name = 'grand-titan';
  root.visible = false;
  ctx.scene.add(root);
  let present = false, t = 0;
  const ready = (async (): Promise<boolean> => {
    try {
      // a missing file in the dev server comes back as index.html (200, text/html): not a model
      const r = await fetch(url);
      const type = r.headers.get('content-type') ?? '';
      if (!r.ok || type.includes('html')) return false;
      const buf = await r.arrayBuffer();
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.parseAsync(buf, '');
      const model = gltf.scene;
      // stand it on the ground at the origin, HEIGHT tall, facing +Z (the model's own facing is kept)
      const box = new THREE.Box3().setFromObject(model), size = new THREE.Vector3(), c = new THREE.Vector3();
      box.getSize(size); box.getCenter(c);
      const k = HEIGHT / Math.max(0.01, size.y);
      model.scale.setScalar(k);
      model.position.set(-c.x * k, -box.min.y * k, -c.z * k);
      model.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      root.add(model);
      present = true;
      return true;
    } catch (e) {
      console.warn('[titan] no grand titan model', e);
      return false;
    }
  })();
  return {
    get present() { return present; },
    root, ready,
    transform(k, at, yaw) {
      if (!present) return;
      // placeholder: it grows up out of CHIMERA's pose with a slow turn
      const g = Math.max(0, Math.min(1, (k - 0.45) / 0.55)), e = g * g * (3 - 2 * g);
      root.visible = g > 0.001;
      root.position.copy(at);
      root.rotation.set(0, yaw + (1 - e) * 0.6, 0);
      root.scale.set(0.35 + 0.65 * e, Math.max(0.001, e), 0.35 + 0.65 * e);
    },
    begin(at, yaw) { if (!present) return; t = 0; root.visible = true; root.scale.setScalar(1); root.position.copy(at); root.rotation.set(0, yaw, 0); },
    update(dt, at, yaw, move) {
      if (!present || !root.visible) return;
      t += dt * (0.6 + move);
      root.position.copy(at);
      root.position.y += Math.abs(Math.sin(t * 2.2)) * 0.4 * move;
      root.rotation.set(0, yaw, 0);
    },
    end() { root.visible = false; },
  };
}
