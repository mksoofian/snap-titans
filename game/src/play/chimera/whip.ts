/**
 * Round 5 (R20, chimera fighting owner, TEEN): the GRAPPLE CABLE the teen CHIMERA throws when its whip cannot reach.
 * Three small meshes, drawn only while the grapple is out (budget: +3 draw calls, under 2k triangles):
 *   line   a bright green-cyan cable from the crane arm's dragon head to the monster (a stretched open cylinder)
 *   hook   the grapple head flying out (a gold, spiky octahedron), hidden once it has wrapped
 *   coil   two turns of cable cinched round the monster's middle (a tube along a helix), parented to the monster's body
 *          frame so it follows its flinches, rolls and the drag; it tightens from wide to snug as it wraps
 * The game (game/chimerafight.ts) drives it each tick: fly(from, head), wrap(e, k), pull(from, e), off().
 */
import * as THREE from 'three';
import type { EmberLike, PlayCtx } from '../types';

export interface GrappleFx {
  /** the hook is in the air: cable from `from` to the hook head at `head` */
  fly(from: THREE.Vector3, head: THREE.Vector3): void;
  /** the coil round e (k 0 = wide and loose, 1 = snug) and the cable from `from` to it */
  hold(from: THREE.Vector3, e: EmberLike, k: number): void;
  /** the cable reels back in from `to` toward `from` (k 0 = all out, 1 = in) */
  reel(from: THREE.Vector3, to: THREE.Vector3, k: number): void;
  off(): void;
  readonly on: boolean;
  /** where the cable meets the coil (world) */
  anchor(out: THREE.Vector3): THREE.Vector3;
}

const CABLE = 0x9dffd6, HOOK = 0xffd23f;

export function createGrappleFx(ctx: PlayCtx): GrappleFx {
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(CABLE).multiplyScalar(1.6), toneMapped: false });
  const lineGeo = new THREE.CylinderGeometry(0.42, 0.42, 1, 7, 1, true).translate(0, 0.5, 0);
  const line = new THREE.Mesh(lineGeo, mat);
  line.name = 'chimera-grapple-line'; line.frustumCulled = false; line.visible = false;
  const hookMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(HOOK).multiplyScalar(1.5), toneMapped: false });
  const hook = new THREE.Mesh(new THREE.OctahedronGeometry(1.5, 0), hookMat);
  hook.name = 'chimera-grapple-hook'; hook.visible = false;
  // two turns round the body's middle: x half width, y half height about the body centre, z spread along its length
  const pts: THREE.Vector3[] = [];
  const TURNS = 2, N = 64;
  for (let i = 0; i <= N; i++) {
    const u = i / N, a = u * TURNS * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.sin(a), Math.cos(a), (u - 0.5) * 0.9));
  }
  const coilGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 128, 0.055, 5, false);
  const coil = new THREE.Mesh(coilGeo, mat);
  coil.name = 'chimera-grapple-coil'; coil.visible = false;
  ctx.scene.add(line, hook);
  let on = false, coilOn: EmberLike | null = null;
  const up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), c = new THREE.Vector3(), q = new THREE.Quaternion();
  /** coil size in the body frame (m): half width, half height, body centre height, length along the body */
  const HW = 7.4, HH = 6.2, CY = 6.4, LEN = 7;

  function setLine(a: THREE.Vector3, b: THREE.Vector3): void {
    d.subVectors(b, a);
    const L = d.length();
    if (L < 0.05) { line.visible = false; return; }
    line.visible = true;
    line.position.copy(a);
    q.setFromUnitVectors(up, d.multiplyScalar(1 / L));
    line.quaternion.copy(q);
    line.scale.set(1, L, 1);
  }
  function attach(e: EmberLike | null): void {
    if (coilOn === e) return;
    coil.removeFromParent();
    coilOn = e;
    const fr = e?.bodyFrame ?? e?.root;
    if (fr) fr.add(coil);
  }
  const api: GrappleFx = {
    fly(from, head) {
      on = true;
      attach(null); coil.visible = false;
      setLine(from, head);
      hook.visible = true; hook.position.copy(head);
      hook.rotation.set(ctx.game.time * 9, ctx.game.time * 13, 0);
    },
    hold(from, e, k) {
      on = true;
      hook.visible = false;
      attach(e);
      coil.visible = true;
      // wide and loose -> snug (and a little spin as it cinches)
      const s = 1 + 0.9 * (1 - k);
      coil.position.set(0, CY, 0);
      coil.rotation.set(0, 0, (1 - k) * 2.4);
      coil.scale.set(HW * s, HH * s, LEN);
      setLine(from, api.anchor(c));
    },
    reel(from, to, k) {
      on = true;
      attach(null); coil.visible = false;
      d.lerpVectors(to, from, Math.min(1, Math.max(0, k)));
      setLine(from, d);
      hook.visible = true; hook.position.copy(d);
    },
    off() {
      on = false;
      line.visible = false; hook.visible = false; coil.visible = false;
      attach(null);
    },
    get on() { return on; },
    anchor(out) {
      // the side of the coil that faces CHIMERA, at the body centre's height
      const e = coilOn;
      if (!e) return out.copy(hook.position);
      e.aimPoint(out);
      const ch = ctx.chimera.pos;
      d.set(ch.x - out.x, 0, ch.z - out.z);
      const L = d.length() || 1;
      out.addScaledVector(d, Math.min(HW, L * 0.5) / L);
      return out;
    },
  };
  return api;
}
