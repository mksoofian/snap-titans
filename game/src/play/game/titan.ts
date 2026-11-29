/**
 * The GRAND TITAN in the game (round 3 integrator; TEEN cast only). A thin wrapper round the real giant
 * (src/play/grandtitan, class GrandTitan: one skinned mesh, its own walk, moves, guard and hit / fire events) that
 * the game drives in the titan stage (game/index.ts `titanPlay`). With the model missing it is inert: `present`
 * stays false, the HUD never offers it and the game never enters the titan stage.
 *
 *   present / root / ready   the giant's state, its group (added to the scene, hidden until the cutscene), the load
 *   gt                       the GrandTitan itself (setMove, aimAt, play, guard, damageScale, point, on(...))
 *   transform(k, at, yaw)    the frozen-world cutscene, k 0..1 (hidden below 0.45, folded at 0.5, hero pose at 1)
 *   begin(at, yaw)           the titan stage starts: live at that pose
 *   update(dt)               per tick in the titan stage (its own walk from gt.setMove)
 *   end()                    back out (it splits into the five, a reset): hidden
 * The giant stands at its own size (26 m). Its shadow is drawn with a light copy (machines/lod.ts addShadowLod).
 */
import * as THREE from 'three';
import { RigMaterial } from '../../gfx/materials';
import { GrandTitan } from '../grandtitan';
import { addShadowLod } from '../machines/lod';
import type { PlayCtx } from '../types';

export interface GrandTitanLike {
  readonly present: boolean;
  readonly root: THREE.Group;
  /** resolves true once the model is loaded, false when it is missing or broken (never rejects) */
  readonly ready: Promise<boolean>;
  readonly gt: GrandTitan;
  transform(k: number, at: THREE.Vector3, yaw: number): void;
  begin(at: THREE.Vector3, yaw: number): void;
  update(dt: number): void;
  end(): void;
}

/** the giant forms facing the camera of its cutscene, which looks east over the harbour (cranes and ships behind it):
 *  the facing direction (world x, z) and its yaw (0 = +z). fxcam/cam.ts reads the same numbers. */
export const TITAN_FACE = { x: -0.94, z: -0.34, yaw: Math.atan2(-0.94, -0.34) };

export function createGrandTitan(ctx: PlayCtx, url: string): GrandTitanLike {
  const mat = new RigMaterial(0xdfe9ff); mat.setGlow(1);
  const gt = new GrandTitan({ url, cel: mat.cel, hidden: true });
  ctx.scene.add(gt.group);
  // round 5 integrator (TEEN first-person view, fxcam/fpview.ts): the eye point and the head hidden while the camera is in it
  gt.group.userData.fpEye = (out: THREE.Vector3, hide: boolean): THREE.Vector3 => gt.fpEye(out, hide);
  const ready = gt.ready.then((ok) => {
    if (ok && gt.mesh && gt.shadowGeo) addShadowLod(gt.mesh, gt.shadowGeo);
    if (ok) gt.group.visible = false;
    return ok;
  });
  return {
    get present() { return gt.present; },
    root: gt.group, ready, gt,
    transform(k, at, yaw) { gt.transform(k, at, yaw); gt.update(1 / 60); },
    begin(at, yaw) { gt.reset(); gt.begin(at, yaw); gt.heading = yaw; gt.setMove(0, 0); },
    update(dt) { if (gt.present && gt.group.visible) gt.update(dt); },
    end() { gt.end(); },
  };
}
