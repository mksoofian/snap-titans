/**
 * Dev stills of CHIMERA (art pass, 29 Nov). Loaded on demand from a shots.mjs --eval:
 *   await import('/src/play/dev/chimshot.ts'); __cs.view('threeq'); __play.advance(1/60)
 * Pins the camera (fxcam reads window.__camPin in manual mode) at a fixed view in the beast's frame.
 */
import * as THREE from 'three';

type Play = { ctx: { chimera: { root: THREE.Object3D } }; advance(s: number): unknown };
const VIEWS: Record<string, [number[], number[]]> = {
  threeq: [[21, 10, 23], [0, 6.5, 0.5]],
  side: [[34, 7, 0], [0, 6.5, -0.5]],
  front: [[0, 7.5, 31], [0, 6.5, 2]],
  rear: [[-18, 12, -27], [0, 7, -2]],
  high: [[20, 24, 20], [0, 6, 0]],
  close: [[11, 9, 21], [0, 7, 8]],
};
const w = window as unknown as { __play: Play; __camPin?: { pos: number[]; look: number[] }; __cs: unknown };
const cs = {
  view(name: string, dist = 1): void {
    const v = VIEWS[name];
    const root = w.__play.ctx.chimera.root;
    root.updateMatrixWorld(true);
    const p = new THREE.Vector3(v[0][0] * dist, v[0][1] * (dist > 1 ? dist * 0.8 : 1), v[0][2] * dist);
    const l = new THREE.Vector3(...(v[1] as [number, number, number]));
    // yaw only (the beast's pitch on a slope would tilt the still)
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), new THREE.Euler().setFromQuaternion(root.quaternion, 'YXZ').y);
    p.applyQuaternion(q).add(root.position); l.applyQuaternion(q).add(root.position);
    w.__camPin = { pos: [p.x, p.y, p.z], look: [l.x, l.y, l.z] };
  },
  free(): void { w.__camPin = undefined; },
  /** hide the DOM HUD (stills of the model only) */
  hud(on: boolean): void {
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>('body *'))) {
      if (el.tagName === 'CANVAS' || el.querySelector('canvas')) continue;
      if (el.parentElement && (el.parentElement === document.body || el.parentElement.querySelector(':scope > canvas'))) el.style.visibility = on ? '' : 'hidden';
    }
  },
};
w.__cs = cs;
export default cs;
