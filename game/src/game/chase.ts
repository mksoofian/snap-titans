/**
 * Gameplay camera for drive mode: behind and above the lead machine with look-ahead. Three framings cycled by C:
 * chase, low side (road level on the sea side), high. Smoothed, so switching lead or framing glides.
 */
import * as THREE from 'three';

export type ChaseName = 'chase' | 'low' | 'high';
export const CHASE_NAMES: readonly ChaseName[] = ['chase', 'low', 'high'];

const _p = new THREE.Vector3();
const _l = new THREE.Vector3();
const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);

export class ChaseCam {
  mode: ChaseName = 'chase';
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private heading = 0;
  private fov = 50;
  private primed = false;
  constructor(readonly camera: THREE.PerspectiveCamera) {}

  set(name: string): boolean {
    if (!(CHASE_NAMES as readonly string[]).includes(name)) return false;
    this.mode = name as ChaseName;
    return true;
  }
  cycle(): ChaseName { this.mode = CHASE_NAMES[(CHASE_NAMES.indexOf(this.mode) + 1) % CHASE_NAMES.length]; return this.mode; }
  /** Jump to the target framing next update (after a teleport). */
  snap(): void { this.primed = false; }

  /** target: the lead's root position; yaw: its heading; speed m/s (pulls the camera back and widens the lens a touch). */
  /** near: 0..1, how close the squad is to the giant (the chase framing climbs so wingmen do not hide the fight). */
  update(dt: number, target: THREE.Vector3, yaw: number, speed: number, hover: number, near = 0): void {
    // follow half of the lead's heading so steering reads but the boulevard stays framed
    this.heading += (yaw * 0.55 - this.heading) * damp(3, dt);
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const sp = Math.max(0, speed) / 26;
    const lift = hover * 0.6;
    let fov = 50;
    if (this.mode === 'chase') {
      // high enough that the tall crane and the rotor on the outer slots sit below the horizon line, not across it
      const back = 35 + sp * 6 + near * 3;
      _p.set(target.x - fx * back, 21 + lift + sp * 1.5 + near * 5, target.z - fz * back);
      _l.set(target.x + fx * 30, 4 + lift * 0.8 + near * 3, target.z + fz * 30);
      fov = 52 + sp * 6;
    } else if (this.mode === 'low') {
      // low on the sea side, ahead of the lead, looking back across it at the town
      // a long lens from out over the quay compresses the formation into one charging group
      _p.set(target.x + 40, 3 + lift * 0.3, target.z + 22 + sp * 2);
      _l.set(target.x - 2, 5 + lift * 0.5, target.z + 1);
      fov = 30 + sp * 3;
    } else {
      _p.set(target.x - fx * 46, 46 + lift, target.z - fz * 46);
      _l.set(target.x + fx * 40, 0, target.z + fz * 40);
      fov = 48;
    }
    if (!this.primed) { this.pos.copy(_p); this.look.copy(_l); this.fov = fov; this.primed = true; }
    this.pos.lerp(_p, damp(4.5, dt));
    this.look.lerp(_l, damp(7, dt));
    this.fov += (fov - this.fov) * damp(3, dt);
    const c = this.camera;
    c.position.copy(this.pos);
    c.lookAt(this.look);
    if (Math.abs(c.fov - this.fov) > 1e-3) { c.fov = this.fov; c.updateProjectionMatrix(); }
  }
}
