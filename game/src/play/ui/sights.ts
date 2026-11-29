/**
 * Weapon sights (round 2, controls owner: R11). One sight per weapon type, drawn on a 2D canvas over the game at the
 * device pixel ratio (crisp at 960x540 and 1920x1080), sized off the canvas height. World helpers (the mortar's landing
 * ring and dotted arc, the hook's reach line, the melee reach arc) are projected with the live camera, so createSights'
 * draw() runs AFTER the camera (main.ts calls hud.late()).
 *
 * SIGHTS is the table keyed by WeaponKind (types.ts): the weapons module keys into it for muzzle speed, gravity, reach
 * and spread so the sight and the shot agree. MACHINE_WEAPONS gives each machine's [fire, special]; CHIMERA_WEAPONS the
 * beast's list for next / prev weapon. Colours: ice white, steel blue, a cold red for the core. Never orange.
 */
import * as THREE from 'three';
import type { MachineId, PlayCtx, SightKind, WeaponKind } from '../types';
import { WEAPON_SPECS as W } from '../weapons/specs';
import { INFO } from '../game/info';
import { TEEN } from '../cast';

export interface SightSpec {
  sight: SightKind;
  /** muzzle speed m/s (game shots: horizontal speed for arcs) */
  speed: number;
  /** m/s^2 down; 0 = flat */
  gravity: number;
  /** m; 0 = no limit (hook cable, melee reach) */
  reach: number;
  /** spread ring half angle at rest and fully grown (rad) */
  spread0: number;
  spreadMax: number;
  label: string;
}
/** fight integrator 29 Nov: muzzle speed, gravity and cable reach come from the weapons module (one source of truth:
 *  src/play/weapons/specs.ts); rockets accelerate, so their sight speed is the average over a 100 m flight */
export const SIGHTS: Record<WeaponKind, SightSpec> = {
  autocannon: { sight: 'cross', speed: W.autocannon.speed, gravity: W.autocannon.gravity, reach: 0, spread0: 0.008, spreadMax: 0.04, label: 'roof gun' },
  chin: { sight: 'cross', speed: W.chin.speed, gravity: W.chin.gravity, reach: 0, spread0: 0.01, spreadMax: 0.045, label: 'chin gun' },
  gunpod: { sight: 'cross', speed: W.gunpod.speed, gravity: W.gunpod.gravity, reach: 0, spread0: 0.012, spreadMax: 0.05, label: 'gun pods' },
  lance: { sight: 'cross', speed: 3000, gravity: 0, reach: W.lance.reach, spread0: 0.004, spreadMax: 0.012, label: 'chin lance' },
  rocket: { sight: 'lockbox', speed: 110, gravity: 0, reach: 0, spread0: 0.02, spreadMax: 0.02, label: 'rocket' },
  salvo: { sight: 'lockbox', speed: 110, gravity: 0, reach: 0, spread0: 0.02, spreadMax: 0.02, label: 'tail salvo' },
  mortar: { sight: 'ring', speed: W.mortar.speed, gravity: W.mortar.gravity, reach: 0, spread0: 0.02, spreadMax: 0.05, label: 'mortars' },
  drum: { sight: 'ring', speed: W.drum.speed, gravity: W.drum.gravity, reach: 0, spread0: 0.02, spreadMax: 0.04, label: 'drums' },
  bowcannon: { sight: 'ladder', speed: W.bowcannon.speed, gravity: W.bowcannon.gravity, reach: 0, spread0: 0.01, spreadMax: 0.03, label: 'bow cannon' },
  hook: { sight: 'line', speed: W.hook.speed, gravity: W.hook.gravity, reach: W.hook.reach, spread0: 0, spreadMax: 0, label: 'hook' },
  crusher: { sight: 'arc', speed: 0, gravity: 0, reach: 14, spread0: 0, spreadMax: 0, label: 'crusher' },
  ram: { sight: 'arc', speed: 0, gravity: 0, reach: 16, spread0: 0, spreadMax: 0, label: 'ram' },
  drones: { sight: 'none', speed: 0, gravity: 0, reach: 60, spread0: 0, spreadMax: 0, label: 'drones' },
  // R13 standing forms: the sniper tail (a tight cross), the mortar shotgun (a wide fixed cone), thrown rubble and rolled
  // mines (ground ring where it lands), the melee (reach arc)
  tailshot: { sight: 'cross', speed: W.tailshot.speed, gravity: W.tailshot.gravity, reach: 0, spread0: 0.002, spreadMax: 0.006, label: 'tail sniper' },
  shotgun: { sight: 'cross', speed: W.shotgun.speed, gravity: W.shotgun.gravity, reach: 0, spread0: 0.1, spreadMax: 0.1, label: 'mortar shotgun' },
  rubble: { sight: 'ring', speed: W.rubble.speed, gravity: W.rubble.gravity, reach: 0, spread0: 0.02, spreadMax: 0.03, label: 'thrown rubble' },
  mine: { sight: 'ring', speed: W.mine.speed, gravity: W.mine.gravity, reach: 0, spread0: 0.02, spreadMax: 0.03, label: 'rolled mines' },
  claw: { sight: 'arc', speed: 0, gravity: 0, reach: 12, spread0: 0, spreadMax: 0, label: 'melee' },
};
/** R13: each machine's [fire, special] in its STANDING form (special = its melee) */
export const STAND_WEAPONS: Record<MachineId, [WeaponKind, WeaponKind]> = {
  KITSUNE: ['tailshot', 'claw'], BEHEMOTH: ['shotgun', 'claw'], LADON: ['rubble', 'claw'], PHOENIX: ['lance', 'claw'], ASPIDOCHELONE: ['mine', 'claw'],
};
/** each machine's [fire, special] weapon ('' = the special is not a weapon) */
export const MACHINE_WEAPONS: Record<MachineId, [WeaponKind, WeaponKind | '']> = {
  // R17 (TEEN): Ladon's FIRE is the thrown block (ring sight) instead of the 10 m crusher
  KITSUNE: ['autocannon', 'salvo'], BEHEMOTH: ['mortar', 'ram'], LADON: [TEEN ? 'rubble' : 'crusher', 'hook'], PHOENIX: ['chin', 'drones'], ASPIDOCHELONE: ['bowcannon', ''],
};
/** CHIMERA's weapon row (R9, game/rules.ts CHIMERA_ROW order): gun pods, mortars, salvo, lance, tusk charge (the ram's
 *  reach arc), shell guard ('': its own guard sight, drawn by the CHIMERA overlay) */
export const CHIMERA_WEAPONS: readonly (WeaponKind | '')[] = ['gunpod', 'mortar', 'salvo', 'lance', 'ram', ''];

const ICE = '#e8f0fa', STEEL = '#86acd9', LOCKC = '#bfe9ff', CORE = '#ff4058', SHADOW = 'rgba(0,0,0,0.55)', DIMC = 'rgba(232,240,250,0.5)';

export interface Sights { draw(dt: number): void; el: HTMLCanvasElement }

export function createSights(ctx: PlayCtx, parent: HTMLElement): Sights {
  const cv = document.createElement('canvas');
  cv.className = 'sights';
  cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none';
  parent.insertBefore(cv, parent.firstChild);
  const g = cv.getContext('2d')!;
  const v = new THREE.Vector3(), w = new THREE.Vector3(), tmp = new THREE.Vector3();
  let W = 0, H = 0, dpr = 1, u = 1, f = 500, cx = 0, cy = 0;
  let hitFlash = 0, hitCore = false, lastRange = -1, rangeTxt = '', lastTime = -1, timeTxt = '';
  ctx.events.on('hit', (e) => { if (ctx.game && (e.from === ctx.game.active || e.from === 'CHIMERA')) { hitFlash = 0.16; hitCore = e.core; } });

  /** project a world point; returns false when behind the camera. Screen px in v.x / v.y (CSS px) */
  function proj(p: THREE.Vector3): boolean {
    v.copy(p).project(ctx.camera);
    if (v.z > 1 || v.z < -1) return false;
    v.x = (v.x * 0.5 + 0.5) * W; v.y = (-v.y * 0.5 + 0.5) * H;
    return true;
  }
  /** stroke the current path twice: a dark halo, then the colour */
  function stroke(color: string, width = 1.5): void {
    if (TEEN) width *= 1.5; // R17: chunkier sight lines
    g.lineWidth = (width + 2) * u; g.strokeStyle = SHADOW; g.stroke();
    g.lineWidth = width * u; g.strokeStyle = color; g.stroke();
  }
  /** fight integrator: font strings built once per pixel size (no string per label per frame) */
  const fonts: string[] = [];
  function fontOf(px: number): string {
    return fonts[px] ?? (fonts[px] = `600 ${px}px "DIN Alternate","Bahnschrift","Roboto Condensed","Arial Narrow",system-ui,sans-serif`);
  }
  /** cached label strings keyed by an id and an integer state (built only when the state changes) */
  const lblKey: Record<string, number> = {}, lblTxt: Record<string, string> = {};
  /** true when the label `id` must be rebuilt for state `key` (the caller then writes lblTxt[id]) */
  function stale(id: string, key: number): boolean { if (lblKey[id] === key && lblTxt[id] !== undefined) return false; lblKey[id] = key; return true; }
  function label(s: string, x: number, y: number, color = ICE, align: CanvasTextAlign = 'left', size = 11): void {
    if (TEEN) return; // R17: no range, time or reach numbers on the kids' sights
    g.font = fontOf(Math.round(size * u));
    g.textAlign = align; g.textBaseline = 'middle';
    g.lineWidth = 3 * u; g.strokeStyle = SHADOW; g.strokeText(s, x, y);
    g.fillStyle = color; g.fillText(s, x, y);
  }
  function diamond(x: number, y: number, r: number, fill: boolean, color: string): void {
    g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath();
    if (fill) { g.fillStyle = color; g.fill(); }
    stroke(color, 1.3);
  }
  const hitColor = (): string => {
    const h = ctx.aim!.hit;
    return h === 'core' ? CORE : h === 'body' || h === 'plate' ? ICE : DIMC;
  };
  function rangeLabel(x: number, y: number): void {
    const r = Math.round(ctx.aim!.range);
    if (r !== lastRange) { lastRange = r; rangeTxt = `${r} m`; }
    const h = ctx.aim!.hit;
    const hk = h === 'core' ? 1 : h === 'plate' ? 2 : 0;
    if (hk !== 0 && stale('rng', r * 4 + hk)) lblTxt.rng = `${hk === 1 ? 'CORE' : 'PLATE'} ${rangeTxt}`;
    label(hk === 0 ? rangeTxt : lblTxt.rng, x, y, h === 'core' ? CORE : h === 'ground' || h === 'nothing' ? DIMC : ICE);
  }

  // --------------------------------------------------------------------------- sights
  function cross(): void {
    const A = ctx.aim!, c = hitColor();
    const gap = 5 * u, len = 8 * u;
    g.beginPath();
    g.moveTo(cx - gap - len, cy); g.lineTo(cx - gap, cy); g.moveTo(cx + gap, cy); g.lineTo(cx + gap + len, cy);
    g.moveTo(cx, cy - gap - len); g.lineTo(cx, cy - gap); g.moveTo(cx, cy + gap); g.lineTo(cx, cy + gap + len);
    stroke(c, 1.6);
    const r = Math.max(13 * u, A.spread * f);
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); stroke(STEEL, 1);
    g.beginPath(); g.arc(cx, cy, 1.3 * u, 0, Math.PI * 2); g.fillStyle = c; g.fill();
    rangeLabel(cx + r + 8 * u, cy + r * 0.7);
  }
  function lockbox(primary: boolean): void {
    const A = ctx.aim!, L = A.lock;
    const big = 46 * u, small = 20 * u;
    let x = cx, y = cy, s = big;
    if (L.on) {
      ctx.ember.aimPoint(tmp);
      const k = L.t * L.t * (3 - 2 * L.t);
      if (proj(tmp)) { x = cx + (v.x - cx) * k; y = cy + (v.y - cy) * k; }
      s = big + (small - big) * k;
    }
    const col = L.on && L.t >= 1 ? LOCKC : primary ? ICE : DIMC;
    const b = s * 0.38;
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      const sx = i & 1 ? 1 : -1, sy = i & 2 ? 1 : -1;
      g.moveTo(x + sx * s, y + sy * (s - b)); g.lineTo(x + sx * s, y + sy * s); g.lineTo(x + sx * (s - b), y + sy * s);
    }
    if (!L.on) g.setLineDash([4 * u, 3 * u]);
    stroke(col, L.on && L.t >= 1 ? 2 : 1.4);
    g.setLineDash([]);
    // one diamond per rocket locked
    const n = L.max, dw = 7 * u, y0 = y + s + 9 * u, x0 = x - ((n - 1) * dw) / 2;
    for (let i = 0; i < n; i++) diamond(x0 + i * dw, y0, 2.4 * u, i < L.count, i < L.count ? LOCKC : DIMC);
    if (primary && !L.on) label('NO LOCK', cx, cy - big - 9 * u, DIMC, 'center', 10);
  }
  function ring(): void {
    const A = ctx.aim!, arc = A.arc;
    // the sight itself: a small open cross
    const gap = 3 * u, len = 6 * u;
    g.beginPath();
    g.moveTo(cx - gap - len, cy); g.lineTo(cx - gap, cy); g.moveTo(cx + gap, cy); g.lineTo(cx + gap + len, cy);
    g.moveTo(cx, cy + gap); g.lineTo(cx, cy + gap + len);
    stroke(DIMC, 1.2);
    if (!arc.valid) return;
    // dotted arc from the muzzle
    const N = 30;
    g.fillStyle = ICE;
    for (let i = 1; i < N; i++) {
      const t = (i / N) * arc.time;
      w.set(arc.from.x + arc.vel.x * t, arc.from.y + arc.vel.y * t - 0.5 * arc.gravity * t * t, arc.from.z + arc.vel.z * t);
      if (!proj(w)) continue;
      g.beginPath(); g.arc(v.x, v.y, 2.6 * u, 0, Math.PI * 2); g.fillStyle = SHADOW; g.fill();
      g.beginPath(); g.arc(v.x, v.y, 1.6 * u, 0, Math.PI * 2); g.fillStyle = i % 2 ? ICE : STEEL; g.fill();
    }
    // the ground ring where the shell lands (6 m, follows the ground)
    const R = 6, M = 36, L = arc.landing;
    g.beginPath();
    let first = true, ok = true;
    for (let i = 0; i <= M; i++) {
      const a = (i / M) * Math.PI * 2, x = L.x + Math.cos(a) * R, z = L.z + Math.sin(a) * R;
      w.set(x, ctx.level.groundY(x, z) + 0.25, z);
      if (!proj(w)) { ok = false; continue; }
      if (first) { g.moveTo(v.x, v.y); first = false; } else g.lineTo(v.x, v.y);
    }
    const c = hitColor() === DIMC ? ICE : hitColor();
    stroke(c, 1.8);
    // the centre of the ring and the flight time
    if (ok && proj(L)) {
      g.beginPath(); g.arc(v.x, v.y, 2 * u, 0, Math.PI * 2); g.fillStyle = c; g.fill();
      const tt = Math.round(arc.time * 10) / 10;
      if (tt !== lastTime) { lastTime = tt; timeTxt = `${tt.toFixed(1)} s`; }
      label(timeTxt, v.x + 12 * u, v.y - 10 * u, ICE, 'left', 12);
      rangeLabel(v.x + 12 * u, v.y + 4 * u);
    }
  }
  function ladder(): void {
    const A = ctx.aim!, S = SIGHTS[(A.weapon || 'bowcannon') as WeaponKind];
    const c = hitColor();
    // chevron at the centre
    g.beginPath(); g.moveTo(cx - 9 * u, cy + 6 * u); g.lineTo(cx, cy); g.lineTo(cx + 9 * u, cy + 6 * u); stroke(c, 1.7);
    // the ladder: drop marks for 50 m steps (where the shell falls to at that range, aimed level)
    g.beginPath(); g.moveTo(cx, cy + 4 * u);
    let yEnd = cy + 4 * u;
    for (let d = 50; d <= 300; d += 50) {
      const T = d / Math.max(1, S.speed), drop = 0.5 * S.gravity * T * T, off = Math.max(6 * u, (drop / d) * f);
      yEnd = cy + off;
    }
    g.lineTo(cx, yEnd); stroke(DIMC, 1);
    for (let d = 50; d <= 300; d += 50) {
      const T = d / Math.max(1, S.speed), drop = 0.5 * S.gravity * T * T, y = cy + Math.max(6 * u, (drop / d) * f);
      const wdt = (d % 100 === 0 ? 11 : 6) * u;
      g.beginPath(); g.moveTo(cx - wdt, y); g.lineTo(cx + wdt, y); stroke(STEEL, 1.2);
      if (d % 100 === 0) label(String(d), cx + wdt + 4 * u, y, DIMC, 'left', 9);
    }
    // the current range: a caret on the ladder
    const r = Math.min(300, A.range), T = r / Math.max(1, S.speed), drop = 0.5 * S.gravity * T * T;
    const yc = cy + Math.max(6 * u, (drop / Math.max(1, r)) * f);
    g.beginPath(); g.moveTo(cx - 16 * u, yc - 4 * u); g.lineTo(cx - 11 * u, yc); g.lineTo(cx - 16 * u, yc + 4 * u); stroke(ICE, 1.5);
    rangeLabel(cx - 20 * u, yc + 13 * u);
    // lead mark: where to aim so the shell meets a moving Ridgeback
    if (A.leadValid && proj(A.lead)) { diamond(v.x, v.y, 5 * u, false, LOCKC); label('LEAD', v.x + 8 * u, v.y, LOCKC, 'left', 9); }
  }
  function line(primary: boolean): void {
    const A = ctx.aim!;
    if (primary) { g.beginPath(); g.arc(cx, cy, 4 * u, 0, Math.PI * 2); stroke(A.holds ? ICE : DIMC, 1.4); }
    // from the muzzle toward the point, as far as the cable reaches
    tmp.subVectors(A.point, A.muzzle);
    const d = tmp.length(), r = Math.min(d, A.reach || d);
    if (d < 1e-3) return;
    w.copy(A.muzzle).addScaledVector(tmp, r / d);
    if (!proj(A.muzzle)) return;
    const x0 = v.x, y0 = v.y;
    if (!proj(w)) return;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(v.x, v.y);
    if (!A.holds) g.setLineDash([6 * u, 4 * u]);
    stroke(A.holds ? ICE : DIMC, A.holds ? 2 : 1.3);
    g.setLineDash([]);
    g.beginPath(); g.arc(v.x, v.y, (A.holds ? 6 : 4) * u, 0, Math.PI * 2); stroke(A.holds ? ICE : DIMC, 1.5);
    label(A.holds ? 'HOOK HOLDS' : d > A.reach ? (stale('cable', Math.round(A.reach)) ? (lblTxt.cable = `OUT OF CABLE ${Math.round(A.reach)} m`) : lblTxt.cable) : 'NO GRIP', v.x + 10 * u, v.y - 8 * u, A.holds ? ICE : DIMC, 'left', 10);
  }
  function meleeArc(kind: WeaponKind, primary: boolean): void {
    const S = SIGHTS[kind];
    let px = 0, pz = 0, yaw = 0;
    if (ctx.game.phase === 'chimera' && ctx.chimera.active) { ctx.chimera.headPos(tmp); px = tmp.x; pz = tmp.z; yaw = ctx.chimera.yaw; }
    else { const U = ctx.machines.units[ctx.game.active]; px = U.root.position.x; pz = U.root.position.z; yaw = U.yaw; }
    const em = ctx.ember;
    let inReach = false;
    if (em.exposed && em.state !== 'dead') {
      const dx = em.pos.x - px, dz = em.pos.z - pz, d = Math.hypot(dx, dz) - 9;
      const da = Math.atan2(dx, dz) - yaw, ca = Math.cos(da);
      inReach = d <= S.reach && ca > 0.5;
    }
    // the special's reach arc only shows when the Ridgeback is near enough for it to matter
    if (!primary && !(em.exposed && Math.hypot(em.pos.x - px, em.pos.z - pz) - 9 < S.reach * 2)) return;
    const M = 18, half = 0.95;
    g.beginPath();
    let first = true;
    for (let i = 0; i <= M; i++) {
      const a = yaw - half + (i / M) * half * 2, x = px + Math.sin(a) * S.reach, z = pz + Math.cos(a) * S.reach;
      w.set(x, ctx.level.groundY(x, z) + 0.3, z);
      if (!proj(w)) continue;
      if (first) { g.moveTo(v.x, v.y); first = false; } else g.lineTo(v.x, v.y);
    }
    stroke(inReach ? ICE : primary ? STEEL : DIMC, inReach ? 2.4 : 1.4);
    if (primary) {
      g.beginPath(); g.arc(cx, cy, 3 * u, 0, Math.PI * 2); stroke(DIMC, 1.2);
      if (stale(kind, inReach ? 1 : 0)) lblTxt[kind] = inReach ? `${S.label.toUpperCase()}: IN REACH` : `${S.label.toUpperCase()} REACH ${S.reach} m`;
      label(lblTxt[kind], cx, cy + 40 * u, inReach ? ICE : DIMC, 'center', 10);
    }
  }
  function drawSight(kind: SightKind, weapon: WeaponKind | '', primary: boolean): void {
    switch (kind) {
      case 'cross': if (primary) cross(); break;
      case 'lockbox': lockbox(primary); break;
      case 'ring': if (primary) ring(); break;
      case 'ladder': if (primary) ladder(); break;
      case 'line': line(primary); break;
      case 'arc': if (weapon) meleeArc(weapon, primary); break;
      case 'none': break;
    }
  }

  // ------------------------------------------------------------- chimera owner 29 Nov (R9): the CHIMERA overlay
  const ARROW: Record<string, [number, number]> = { L: [-1, 0], R: [1, 0], U: [0, -1], D: [0, 1] };
  const BUCK_KEY: Record<string, [string, string]> = { L: ['A', 'STICK LEFT'], R: ['D', 'STICK RIGHT'], U: ['W', 'STICK UP'], D: ['S', 'STICK DOWN'] };
  /** a fat arrow pointing (dx, dy) at x, y */
  function arrow(x: number, y: number, dx: number, dy: number, r: number, color: string): void {
    const px = -dy, py = dx;
    g.beginPath();
    g.moveTo(x + dx * r, y + dy * r);
    g.lineTo(x + px * r * 0.8, y + py * r * 0.8); g.lineTo(x + px * r * 0.32, y + py * r * 0.32);
    g.lineTo(x + px * r * 0.32 - dx * r * 0.9, y + py * r * 0.32 - dy * r * 0.9); g.lineTo(x - px * r * 0.32 - dx * r * 0.9, y - py * r * 0.32 - dy * r * 0.9);
    g.lineTo(x - px * r * 0.32, y - py * r * 0.32); g.lineTo(x - px * r * 0.8, y - py * r * 0.8); g.closePath();
    g.fillStyle = color; g.fill(); stroke(SHADOW, 1);
  }
  function guardSight(): void {
    const C = INFO.chim, on = C.on[5] > 0;
    const r = 26 * u;
    g.beginPath(); g.arc(cx, cy, r, Math.PI * 0.62, Math.PI * 1.38); stroke(on ? LOCKC : ICE, 2);
    g.beginPath(); g.arc(cx, cy, r, -Math.PI * 0.38, Math.PI * 0.38); stroke(on ? LOCKC : ICE, 2);
    label(on ? 'SHELL GUARD ON: damage halved' : C.cd[5] > 0 ? `SHELL GUARD ${Math.ceil(C.cd[5])} s` : 'SHELL GUARD: halves damage 2.5 s', cx, cy + r + 12 * u, on ? LOCKC : DIMC, 'center', 10);
  }
  function chimOverlay(): void {
    const C = INFO.chim;
    if (!C.hold && C.sel === 5) guardSight();
    // brace stamina: a short arc under the sight while it is not full
    if (!C.hold && (C.brace < 0.999 || ctx.chimera.bracing)) {
      g.beginPath(); g.arc(cx, cy, 34 * u, Math.PI * (0.5 - 0.3 * C.brace), Math.PI * (0.5 + 0.3 * C.brace));
      stroke(ctx.chimera.bracing ? ICE : STEEL, ctx.chimera.bracing ? 3 : 2);
      if (ctx.chimera.bracing) label('BRACED', cx, cy + 44 * u, ICE, 'center', 10);
    }
    if (C.counterT > 0 && !C.hold) {
      const k = Math.min(1, C.counterAge / 0.15);
      label('BRACED: FREE WHIP + LINE', cx, cy - 70 * u, LOCKC, 'center', 20 + 8 * (1 - k));
    }
    // R20 (cast=mil): what the melee button does now, under the sight, and the claw combo counter beside it
    const ML = C.mel;
    if (!C.hold && ML.mode) {
      const t = ML.mode === 'claw' ? 'CLAWS' : ML.mode === 'line' ? `LINE ${Math.round(ML.lineD)} m` : ML.whipCd > 0 ? '' : 'WHIP';
      if (t) label(t, cx, cy + 58 * u, ML.mode === 'claw' ? CORE : ML.mode === 'line' ? LOCKC : DIMC, 'center', 11);
      if (ML.mode === 'line') { g.beginPath(); g.arc(cx, cy, 18 * u, 0, Math.PI * 2); g.setLineDash([4 * u, 4 * u]); stroke(LOCKC, 2); g.setLineDash([]); }
    }
    if (ML.combo >= 2 && !C.hold) {
      const big = ML.combo % 5 === 0;
      label(`x${ML.combo}`, cx + 70 * u, cy - 22 * u, big ? LOCKC : CORE, 'left', big ? 34 : 22 + Math.min(10, ML.combo));
      label(big ? 'FINISHER' : 'CLAWS', cx + 72 * u, cy + 2 * u, big ? LOCKC : ICE, 'left', 11);
    }
    if (!C.hold) return;
    // grip meter (the struggle): drains; empty = it breaks free
    const bw = 220 * u, bh = 8 * u, bx = cx - bw / 2, by = H * 0.78;
    g.fillStyle = 'rgba(8,13,22,0.7)'; g.fillRect(bx - 2 * u, by - 2 * u, bw + 4 * u, bh + 4 * u);
    g.fillStyle = C.struggle < 0.3 ? CORE : ICE; g.fillRect(bx, by, bw * Math.max(0, C.struggle), bh);
    label('GRIP', bx - 8 * u, by + bh / 2, C.struggle < 0.3 ? CORE : ICE, 'right', 11);
    // the buck prompt: an arrow and the key, a shrinking timer ring
    if (C.buck) {
      const a = ARROW[C.buck], bxp = cx - 170 * u, byp = cy + 10 * u, R = 30 * u;
      g.beginPath(); g.arc(bxp, byp, R + 10 * u, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, C.buckLeft / C.buckWin)); stroke(ICE, 3);
      arrow(bxp, byp, a[0], a[1], R, ICE);
      const pad = ctx.controls?.device === 'pad';
      label(`BUCK!  ${pad ? BUCK_KEY[C.buck][1] : BUCK_KEY[C.buck][0]}`, bxp, byp + R + 26 * u, ICE, 'center', 14);
    } else if (C.buckAge < 0.6) {
      label(C.buckRes > 0 ? 'HELD' : 'SLIPPING', cx - 170 * u, cy + 10 * u, C.buckRes > 0 ? LOCKC : CORE, 'center', 16);
    }
    // the wrench ring on the core: press when the moving ring is inside the band
    const e = ctx.ember;
    e.corePos(tmp);
    if (proj(tmp)) {
      const x = v.x, y = v.y, R0 = 22 * u;
      const rOf = (p: number): number => R0 * (3 - 2.4 * p);
      const rIn = rOf(C.ringHi), rOut = rOf(C.ringLo);
      g.beginPath(); g.arc(x, y, (rIn + rOut) / 2, 0, Math.PI * 2);
      g.lineWidth = rOut - rIn; g.strokeStyle = 'rgba(191,233,255,0.22)'; g.stroke();
      g.beginPath(); g.arc(x, y, rIn, 0, Math.PI * 2); stroke(DIMC, 1);
      g.beginPath(); g.arc(x, y, rOut, 0, Math.PI * 2); stroke(DIMC, 1);
      const inBand = C.ring >= C.ringLo && C.ring <= C.ringHi;
      g.beginPath(); g.arc(x, y, Math.max(2, rOf(C.ring)), 0, Math.PI * 2); stroke(inBand ? LOCKC : ICE, inBand ? 3.2 : 2);
      const open = e.coreOpen > 0;
      for (let i = 0; i < C.wrenchNeed; i++) diamond(x - ((C.wrenchNeed - 1) * 9 * u) / 2 + i * 9 * u, y + rOut + 10 * u, 3.4 * u, i < C.wrench, i < C.wrench ? LOCKC : DIMC);
      const pad = ctx.controls?.device === 'pad';
      label(open ? `CORE OPEN ${e.coreOpen.toFixed(1)} s` : `WRENCH  ${pad ? 'X' : 'F'}`, x, y - rOut - 12 * u, open ? CORE : ICE, 'center', 12);
      if (C.wrenchAge < 0.4) label(C.wrenchRes > 0 ? 'GOOD' : 'MISS', x + rOut + 10 * u, y, C.wrenchRes > 0 ? LOCKC : CORE, 'left', 14);
    }
  }

  return {
    el: cv,
    draw(dt) {
      const pr = ctx.renderer.getPixelRatio();
      const cw = parent.clientWidth, ch = parent.clientHeight;
      if (cw !== W || ch !== H || pr !== dpr) {
        W = cw; H = ch; dpr = pr;
        cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr));
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      hitFlash = Math.max(0, hitFlash - dt);
      const A = ctx.aim, s = ctx.game?.state;
      if (!A || !s || s.paused) return;
      const ph = s.phase;
      const vehicle = (ph === 'approach' || ph === 'fight') && !ctx.machines.units[s.active].disabled;
      if (!vehicle && ph !== 'chimera') return;
      u = Math.max(0.75, H / 540) * (TEEN ? 1.4 : 1); // R17: bigger sights
      cx = W / 2; cy = H / 2;
      f = (H / 2) / Math.tan(THREE.MathUtils.degToRad(ctx.camera.fov) / 2);
      g.lineCap = 'round'; g.lineJoin = 'round';
      if (A.sight2 !== 'none' && A.weapon2) drawSight(A.sight2, A.weapon2, false);
      drawSight(A.sight, A.weapon, true);
      if (ph === 'chimera' && ctx.chimera.active) chimOverlay();
      // hit confirm: four short ticks round the centre
      if (hitFlash > 0) {
        const k = 9 * u, e = 5 * u;
        g.beginPath();
        g.moveTo(cx - k - e, cy - k - e); g.lineTo(cx - k, cy - k); g.moveTo(cx + k + e, cy - k - e); g.lineTo(cx + k, cy - k);
        g.moveTo(cx - k - e, cy + k + e); g.lineTo(cx - k, cy + k); g.moveTo(cx + k + e, cy + k + e); g.lineTo(cx + k, cy + k);
        stroke(hitCore ? CORE : ICE, 2);
      }
      if (A.lockOn) label('LOCK-ON', cx, cy - 62 * u, LOCKC, 'center', 10);
    },
  };
}
