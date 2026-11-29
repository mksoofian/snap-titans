/**
 * World entry point (see ARCHITECTURE.md "Entry points" and docs/world.md).
 *   const { world, giant } = createWorld(scene, renderer);
 *   // every frame: world.update(dt, t, focus); giant.update(dt, t);
 * Adds the harbour (lights, sky, sea, fog) and the giant to the scene and turns on shadow maps.
 */
import * as THREE from 'three';
import { Harbour } from './harbour';
import { AlarmOTron } from './giant';

export { Harbour } from './harbour';
export { AlarmOTron } from './giant';
export { LAYOUT, GIANT_SPOT, SUN_DIR } from './layout';
export { seaWave } from './water';

export function createWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer): { world: Harbour; giant: AlarmOTron } {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const world = new Harbour();
  scene.add(world.group);
  scene.fog = world.fog;
  scene.background = world.fog.color;
  const giant = new AlarmOTron();
  giant.group.position.copy(world.giantSpot);
  giant.setYaw(Math.PI); // face -Z, toward the oncoming machines
  scene.add(giant.group);
  return { world, giant };
}
