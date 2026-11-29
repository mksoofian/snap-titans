/**
 * Round 5 integrator (TEEN only): the FIRST-PERSON view option ("maybe even make this more like a 1st person
 * perspective if that'll deliver a better experience", owner; R22). Default stays the third-person chase camera.
 *
 *  - Toggle: C on the keyboard, the pad's View / Back / Select button (standard index 8: free in every layout; R3 stays
 *    lock-on), or the small eye button on the kid HUD. Remembered in localStorage `snap-titans.view` ('fp' | 'tp');
 *    URL `view=fp` / `view=tp` forces it (stills). R22: `cast=mil` uses it for its five standing forms (MIL_SPEC,
 *    machines.cockpit on the code-built head; C toggles it while standing, the chase distance otherwise; stored apart).
 *  - Who: a STANDING teen robot (settled, not mid-change), CHIMERA and the Grand Titan. Vehicles always use the chase
 *    camera; standing up blends back into first person (0.3 s), driving off blends out.
 *  - Where: the eye point of the form (robots: `machines.cockpit`, the teen robot's head; CHIMERA: the fox head's eyes in
 *    the beast frame; Grand Titan: its `eyes` socket), looking where the sight points (the chase camera's own yaw /
 *    pitch: the aim ray is the camera ray as before, no auto-aim). The head mesh is hidden while the camera is in it
 *    (robot: the helm bone shrinks; CHIMERA: the fox head group; titan: the head bone); the arms, claws, shield, weapons,
 *    tail and wings stay in the frame doing the attacks.
 *  - Steady, for children: the eye sits on the body's vertical axis at eye height, pushed forward along the VIEW by the
 *    head's own forward offset (clamped), so full-body spins (the titan's spin kick and wing whirl, CHIMERA's tail whip,
 *    Kitsune's flips and spins) never turn or swing the camera: it keeps looking where the sight points. Choice for the
 *    full-body moves (a flip, a spin kick, the tail whip, CHIMERA's grab throw): the camera eases back to a SHORT
 *    over-the-head view for the move (rises in about 0.1 s, returns in about 0.4 s) because the spinning body would
 *    otherwise pass through the lens; it never spins with the body. The head-over-root height is filtered
 *    (a slow follow plus a small capped residual = the stride bob, about 0.1-0.35 m), jumps / flight / leaps follow the
 *    root at once. The horizon stays level (fxcam/cam.ts keeps up = +Y; its shake is halved in first person and rolls
 *    only on big hits).
 *  - A slim canopy frame (rounded inner edge, two lower struts) in the form's colour over the 3D, under the HUD.
 *  - FOV 72 deg vertical (robots), 74 (CHIMERA, titan): punches land in frame and the monster fits at melee range.
 */
import * as THREE from 'three';
import { TEEN } from '../cast';
import type { MachineId, PlayCtx } from '../types';
import { CF_INFO } from '../game/chimerafight';

export type FpKind = MachineId | 'CHIMERA' | 'TITAN';
/** R22 (cast=mil): the military cast remembers its own choice (it starts over the shoulder) */
const STORE = TEEN ? 'snap-titans.view' : 'snap-titans.view.mil';
const COL: Record<FpKind, string> = { KITSUNE: '#4f86ff', BEHEMOTH: '#ff4561', LADON: '#2fd08f', PHOENIX: '#ffc928', ASPIDOCHELONE: '#a77bff', CHIMERA: '#36d6ff', TITAN: '#ff9f1c' };
/** the eye pushed forward of the head's pivot along the view (m; min, max), the stride-bob cap (m), the fov (deg) */
/** up: the eye raised over the head's eye point (m); back / lift: the short pull-out for full-body moves (m) */
const SPEC: Record<FpKind, { fMin: number; fMax: number; bob: number; fov: number; near: number; up: number; back: number; lift: number; dev: number }> = {
  KITSUNE: { fMin: 0.5, fMax: 1.6, bob: 0.1, fov: 72, near: 0.25, up: 0.4, back: 8, lift: 2.5, dev: 1.2 },
  BEHEMOTH: { fMin: 0.6, fMax: 1.8, bob: 0.1, fov: 72, near: 0.25, up: 0.4, back: 9, lift: 2.5, dev: 1.2 },
  LADON: { fMin: 0.6, fMax: 1.8, bob: 0.1, fov: 72, near: 0.25, up: 0.4, back: 9, lift: 2.5, dev: 1.2 },
  PHOENIX: { fMin: 0.5, fMax: 1.6, bob: 0.1, fov: 72, near: 0.25, up: 0.4, back: 8, lift: 2.5, dev: 1.2 },
  ASPIDOCHELONE: { fMin: 0.6, fMax: 1.8, bob: 0.1, fov: 72, near: 0.25, up: 0.6, back: 10, lift: 3, dev: 1.4 },
  CHIMERA: { fMin: 0, fMax: 0, bob: 0.2, fov: 74, near: 0.4, up: 0, back: 30, lift: 9, dev: 9 },
  TITAN: { fMin: 1.2, fMax: 6, bob: 0.35, fov: 74, near: 0.5, up: 0, back: 20, lift: 6, dev: 2.5 },
};
/** R22 (cast=mil): the military standing forms (code-built, no elbows): the eye follows the head forward further (lunges
 *  and leans keep the fists in frame instead of pulling out), a pull-out only for spins / flips past `dev`; the shell's
 *  head sits far forward of its body */
const MIL_SPEC: Partial<Record<FpKind, (typeof SPEC)[FpKind]>> = {
  KITSUNE: { fMin: -1.2, fMax: 4.5, bob: 0.12, fov: 80, near: 0.2, up: 0, back: 9, lift: 3, dev: 3.5 },
  BEHEMOTH: { fMin: 0.6, fMax: 5, bob: 0.12, fov: 74, near: 0.2, up: 0.5, back: 10, lift: 3, dev: 3.5 },
  LADON: { fMin: 0.5, fMax: 4.5, bob: 0.12, fov: 74, near: 0.2, up: 0.4, back: 10, lift: 3, dev: 3.5 },
  PHOENIX: { fMin: 0.5, fMax: 4.5, bob: 0.12, fov: 74, near: 0.2, up: 0.3, back: 8, lift: 3, dev: 2.0 },
  ASPIDOCHELONE: { fMin: 1, fMax: 10, bob: 0.12, fov: 74, near: 0.2, up: 0.8, back: 11, lift: 4, dev: 2.5 },
};
/** CHIMERA's eye in the beast frame (teen model, TEEN_PTS eyes (-0.43, 10.75, 7.25)): a little forward of the eyes */
const CHIM_EYE = new THREE.Vector3(-0.43, 10.9, 8.2);

/** shared state (the kid HUD's eye button reads and toggles it) */
export const FP = {
  /** the player wants first person */
  want: false,
  /** 0..1: how far the camera is in first person now (blends in and out) */
  k: 0,
  /** first person is possible for what the player controls now */
  ok: false,
  kind: '' as FpKind | '',
  toggles: 0,
};

function readWant(flags: Map<string, string> | URLSearchParams | { get(k: string): string | null | undefined }): boolean {
  const f = flags.get('view');
  if (f === 'fp') return true;
  if (f === 'tp') return false;
  try { return localStorage.getItem(STORE) === 'fp'; } catch { return false; }
}
/** tests: window.__fp (want, k, ok, kind, toggles) */
(globalThis as unknown as { __fp?: typeof FP }).__fp = FP;
export function toggleFp(): void {
  // R22: both casts (cast=mil: the game decides C = first person while standing, else the chase distance)
  FP.want = !FP.want; FP.toggles++;
  try { localStorage.setItem(STORE, FP.want ? 'fp' : 'tp'); } catch { /* private window: not remembered */ }
}

export class FpView {
  private eye = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private v = new THREE.Vector3();
  private hSlow = -1; private fS = 0; private lastKind: FpKind | '' = ''; private pull = 0;
  private hidden: { kind: FpKind | ''; obj: THREE.Object3D | null } = { kind: '', obj: null };
  private padPrev = false;
  private vis: HTMLDivElement | null = null; private visCol = ''; private visOp = -1;
  private near0 = 0.5;

  constructor(private ctx: PlayCtx) {
    FP.want = readWant(ctx.flags as never); // R22: cast=mil too (its own stored choice; default over the shoulder)
    this.near0 = ctx.camera.near;
  }

  /** per tick, before the camera: the toggle (C / pad View / the HUD button) */
  input(): void {
    const inp = this.ctx.input;
    let hit = TEEN && inp.hit('c'); // R22 (cast=mil): C is read by game/index.ts (first person while standing, else distance)
    let pads: (Gamepad | null)[] | null = null;
    try { pads = typeof navigator !== 'undefined' && navigator.getGamepads ? (navigator.getGamepads() as (Gamepad | null)[]) : null; } catch { pads = null; }
    let dn = false;
    if (pads) for (const p of pads) { if (p && p.connected !== false) { const b = p.buttons[8]; dn = !!b && (typeof b === 'number' ? b > 0.5 : b.pressed); break; } }
    if (dn && !this.padPrev) hit = true;
    this.padPrev = dn;
    if (hit && this.ctx.game?.state.phase !== 'start') toggleFp();
  }

  /** the eye point and the view for what the chase camera follows; false = no first person for it now */
  pose(kind: FpKind, target: THREE.Object3D, yaw: number, pitch: number, dt: number, P: THREE.Vector3, Lk: THREE.Vector3, standK: number): number {
    const ctx = this.ctx, S = (!TEEN && MIL_SPEC[kind]) || SPEC[kind];
    const mech = kind !== 'CHIMERA' && kind !== 'TITAN';
    let ok = FP.want && (TEEN || mech || kind === 'TITAN'); // R22 (cast=mil): the five standing forms; R21: and TITAN
    if (ok && mech) {
      const id = kind as MachineId, m = ctx.machines;
      ok = !!m.cockpit && standK > 0.9 && (m.formK?.(id) ?? 0) >= 0.999 && (m.formBusy?.(id) ?? 0) <= 0 && !!m.cockpit(id, this.eye, this.dir);
    } else if (ok && kind === 'CHIMERA') {
      ok = !!ctx.chimera.active && !!ctx.chimera.moves && !!ctx.chimera.root.userData.fpHide;
      if (ok) {
        const c = ctx.chimera, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), r = c.root.position;
        this.eye.set(r.x + CHIM_EYE.x * cy + CHIM_EYE.z * sy, r.y + CHIM_EYE.y, r.z - CHIM_EYE.x * sy + CHIM_EYE.z * cy);
      }
    } else if (ok && kind === 'TITAN') {
      const f = target.userData.fpEye as ((o: THREE.Vector3, h: boolean) => THREE.Vector3) | undefined;
      ok = !!f && target.visible;
      if (ok) f!(this.eye, FP.k > 0.02 && this.pull < 0.5);
    }
    FP.ok = ok && FP.want;
    const want = FP.ok ? 1 : 0;
    FP.k += (want - FP.k) * (1 - Math.exp(-dt * (want ? 9 : 7)));
    if (Math.abs(FP.k - want) < 0.003) FP.k = want;
    FP.kind = FP.k > 0 ? kind : '';
    this.hide(FP.k > 0.02 && this.pull < 0.5 ? kind : '', target);
    this.visor(FP.k * (1 - this.pull), kind);
    if (FP.k <= 0) { this.hSlow = -1; this.lastKind = ''; this.setNear(this.near0); return 0; }
    if (!ok) { // blending out: keep the last eye
      P.copy(this.v); Lk.copy(P).add(this.dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(60));
      return S.fov;
    }
    // steady eye: on the body's axis at a filtered eye height, pushed forward along the view by the head's own offset
    const r = target.position;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let x = this.eye.x, z = this.eye.z;
    const rootY = kind === 'CHIMERA' ? ctx.chimera.root.position.y : r.y;
    const hRaw = this.eye.y - rootY;
    if (mech || kind === 'TITAN') {
      const fwd = (this.eye.x - r.x) * fx + (this.eye.z - r.z) * fz;
      const f = Math.max(S.fMin, Math.min(S.fMax, fwd));
      this.fS = this.lastKind === kind ? this.fS + (f - this.fS) * (1 - Math.exp(-dt * 6)) : f;
      x = r.x + fx * this.fS; z = r.z + fz * this.fS;
    }
    if (this.lastKind !== kind || this.hSlow < 0) this.hSlow = hRaw;
    // a flip or a deep crouch never drops the eye far: at least 75 % of the eye height it had
    const hClamped = Math.max(hRaw, this.hSlow * 0.75);
    this.hSlow += (hClamped - this.hSlow) * (1 - Math.exp(-dt * 3));
    const h = this.hSlow + Math.max(-S.bob, Math.min(S.bob, hClamped - this.hSlow));
    P.set(x, rootY + h + S.up, z);
    // full-body moves (a flip, a spin kick, the tail whip): the body would swing through the lens, so the camera eases
    // back to a short over-the-head view for the move and returns (robots / titan: the head left the steady eye by more
    // than about 1.2 m; CHIMERA: its whip spin or an airborne move)
    let pw = 0;
    if (kind === 'CHIMERA') {
      const ms = (ctx.chimera.root.userData.moves as { state?: { spinA: number; air: string } } | undefined)?.state;
      pw = ms && (ms.spinA !== 0 || ms.air === 'whip') ? 1 : 0;
      // the grab: the monster is yanked to the claws, right under the lens: a little back and up to see both claws on it
      if (CF_INFO.grab) pw = Math.max(pw, CF_INFO.grab === 'hold' ? 0.4 : 0.75); // (the crane arm throwing rears up in front of the eyes)
    } else {
      const dev = Math.hypot(this.eye.x - P.x, this.eye.y + S.up - P.y, this.eye.z - P.z);
      const k = Math.max(0, Math.min(1, (dev - S.dev) / (S.dev * 1.1))); pw = k * k * (3 - 2 * k);
    }
    if (this.lastKind !== kind) this.pull = pw;
    this.pull += (pw - this.pull) * (1 - Math.exp(-dt * (pw > this.pull ? 12 : 3)));
    this.lastKind = kind;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    if (this.pull > 0.001) { const b = S.back * this.pull; P.x -= fx * cp * b; P.z -= fz * cp * b; P.y += S.lift * this.pull - sp * b; }
    this.v.copy(P);
    Lk.set(P.x + fx * cp * 60, P.y + sp * 60, P.z + fz * cp * 60);
    this.setNear(S.near);
    return S.fov;
  }

  /** nothing to follow (cutscene, strike ...): first person off at once */
  off(): void {
    if (FP.k === 0 && !this.hidden.kind) return;
    FP.k = 0; FP.kind = ''; FP.ok = false; this.hSlow = -1; this.lastKind = ''; this.pull = 0;
    this.hide('', null); this.visor(0, 'TITAN'); this.setNear(this.near0);
  }

  private setNear(n: number): void {
    const cam = this.ctx.camera;
    if (Math.abs(cam.near - n) > 1e-4) { cam.near = n; cam.updateProjectionMatrix(); }
  }

  private hide(kind: FpKind | '', obj: THREE.Object3D | null): void {
    const H = this.hidden;
    if (H.kind === kind && H.obj === obj) return;
    // show the old one again
    if (H.kind) {
      if (H.kind === 'CHIMERA') (this.ctx.chimera.root.userData.fpHide as ((on: boolean) => void) | undefined)?.(false);
      else if (H.kind === 'TITAN') { const f = H.obj?.userData.fpEye as ((o: THREE.Vector3, h: boolean) => THREE.Vector3) | undefined; f?.(this.v.clone(), false); }
      else this.ctx.machines.cockpitHide?.(H.kind as MachineId, false);
    }
    H.kind = kind; H.obj = obj;
    if (kind === 'CHIMERA') (this.ctx.chimera.root.userData.fpHide as ((on: boolean) => void) | undefined)?.(true);
    else if (kind && kind !== 'TITAN') this.ctx.machines.cockpitHide?.(kind as MachineId, true);
    // (the titan's head is hidden by fpEye every tick while k > 0)
  }

  /** the slim canopy frame in the form's colour (DOM over the canvas, under the HUD) */
  private visor(k: number, kind: FpKind): void {
    if (typeof document === 'undefined') return;
    if (!this.vis) {
      if (k <= 0) return;
      const d = document.createElement('div');
      d.id = 'fpvis';
      d.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;';
      const hud = document.getElementById('hud');
      const host = hud?.parentElement ?? this.ctx.renderer.domElement.parentElement ?? document.body;
      if (hud && hud.parentElement === host) host.insertBefore(d, hud); else host.appendChild(d);
      this.vis = d;
    }
    const col = COL[kind];
    if (col !== this.visCol) {
      this.visCol = col;
      // outer band (dark, rounded inner edge) + a thin line in the form's colour on the inner edge + two lower struts
      this.vis.innerHTML = `<svg viewBox="0 0 160 90" preserveAspectRatio="none" style="width:100%;height:100%;display:block">
<path fill="rgba(18,22,44,.82)" fill-rule="evenodd" d="M0 0H160V90H0Z M9 4.5 H151 Q156 4.5 156 9.5 V74 Q156 80 150 82 L128 86 H32 L10 82 Q4 80 4 74 V9.5 Q4 4.5 9 4.5Z"/>
<path fill="none" stroke="${col}" stroke-width="0.9" vector-effect="non-scaling-stroke" style="stroke-width:3px" d="M9 4.5 H151 Q156 4.5 156 9.5 V74 Q156 80 150 82 L128 86 H32 L10 82 Q4 80 4 74 V9.5 Q4 4.5 9 4.5Z"/>
<path fill="rgba(18,22,44,.82)" d="M4 70 L22 84 L14 86 L4 80Z M156 70 L138 84 L146 86 L156 80Z"/>
<path fill="none" stroke="${col}" vector-effect="non-scaling-stroke" style="stroke-width:3px" d="M4 70 L22 84 M156 70 L138 84"/>
</svg>`;
    }
    const op = Math.round(Math.max(0, Math.min(1, (k - 0.5) / 0.5)) * 100) / 100;
    if (op !== this.visOp) { this.visOp = op; this.vis.style.opacity = String(op); this.vis.style.display = op > 0 ? 'block' : 'none'; }
  }
}
