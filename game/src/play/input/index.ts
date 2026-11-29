/**
 * The unified input layer (round 2, controls owner: R6). createControls(ctx): ControlsLike, set on ctx.controls by
 * main.ts before any factory runs. One action state from:
 *  - keyboard (ctx.input: real keys AND the virtual keys the bot and __play.keys write): W A S D move, J / K (old
 *    fire / special), Space hop, Shift brace, F grab, Enter call / strike, Q / E prev / next, V form, T lock-on, P / Esc
 *    pause. 1-5, C, M, R stay on ctx.input (the game reads them there).
 *  - mouse: pointer lock after the first click on the canvas; movement looks / aims, left fire, right special,
 *    middle lock-on.
 *  - gamepad (Gamepad API, standard mapping, hot-plug by polling): left stick move, right stick look, RT fire, LT special,
 *    RB / LB next / prev, A hop, B brace, X grab, Y call (hold) / strike (tap), R3 lock-on, L3 or D-pad up form, Start
 *    pause, D-pad down dash (R19; keyboard X). Radial dead zone on both sticks, trigger threshold, rumble where the browser supports it.
 * The device used last decides the HUD prompts (key names or pad glyphs). Input sampling may read the wall clock; the
 * simulation only sees the sampled state. No allocations per tick except what navigator.getGamepads returns.
 */
import * as THREE from 'three';
import type { ControlAction, ControlsLike, InputDevice, PlayCtx } from '../types';

const ACTIONS: readonly ControlAction[] = ['fire', 'special', 'grab', 'brace', 'hop', 'call', 'next', 'prev', 'form', 'lock', 'pause', 'tnext', 'tprev', 'dash'];
/** keyboard names (ctx.input lower-case key names) per action; the old J / K / Space / Enter keep working */
const KEYS: Record<ControlAction, readonly string[]> = {
  fire: ['j'], special: ['k'], grab: ['f'], brace: ['shift'], hop: ['space'], call: ['enter'],
  next: ['e'], prev: ['q'], form: ['v'], lock: ['t'], pause: ['p', 'escape'],
  // horde owner (R15): cycle the target Ember (HUD panel, lock-on, markers)
  tnext: ['tab'], tprev: [],
  // R19 (cast=mil): dash / side-step (standing forms), pounce (CHIMERA)
  dash: ['x'],
};
/** standard-mapping button indices per action (6 / 7 are the analog triggers, read with a threshold) */
const PAD: Record<ControlAction, readonly number[]> = {
  fire: [7], special: [6], grab: [2], brace: [1], hop: [0], call: [3],
  next: [5], prev: [4], form: [10, 12], lock: [11], pause: [9],
  tnext: [15], tprev: [14],
  dash: [13],
};
/** mouse buttons per action (0 left, 1 middle, 2 right) */
const MOUSE: Partial<Record<ControlAction, number>> = { fire: 0, lock: 1, special: 2 };

const STICK_DEAD = 0.18, TRIGGER_ON = 0.25, PAD_ACTIVE = 0.35;
/** look rates: mouse radians per pixel; right stick radians per second at full tilt (yaw, pitch) */
const MOUSE_K = 0.0022, PAD_YAW = 3.0, PAD_PITCH = 1.9;

export function createControls(ctx: PlayCtx): ControlsLike {
  const input = ctx.input;
  const canvas = ctx.renderer.domElement;
  let device: InputDevice = 'keys';
  let padConnected = false;
  // horde owner: Tab cycles the target Ember; keep the browser from moving the focus off the game
  addEventListener('keydown', (e) => { if (e.key === 'Tab') e.preventDefault(); });
  // mouse
  let mdx = 0, mdy = 0;
  const mouseDown = [false, false, false];
  const mouseEdge = [false, false, false];
  // pad
  const padDown: Record<ControlAction, boolean> = {} as never;
  const padPrev: Record<ControlAction, boolean> = {} as never;
  const heldT: Record<ControlAction, number> = {} as never;
  const downNow: Record<ControlAction, boolean> = {} as never;
  const edgeNow: Record<ControlAction, boolean> = {} as never;
  for (const a of ACTIONS) { padDown[a] = false; padPrev[a] = false; heldT[a] = 0; downNow[a] = false; edgeNow[a] = false; }
  let padLx = 0, padLy = 0, padRx = 0, padRy = 0;
  let padRef: Gamepad | null = null;
  let rumbleCd = 0;
  // results
  let moveX = 0, moveY = 0, lookX = 0, lookY = 0;
  let worldMx = 0, worldMz = 0, worldSet = false;
  const lookAtV = new THREE.Vector3();
  let lookSet = false;

  if (typeof window !== 'undefined') {
    canvas.addEventListener('click', () => {
      // pointer lock after the first click (never in headless test runs: manual=1)
      if (ctx.flags.get('manual') === '1') return;
      if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
        try { const r = canvas.requestPointerLock() as unknown as Promise<void> | undefined; if (r && typeof r.catch === 'function') r.catch(() => undefined); } catch { /* not allowed here */ }
      }
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas) return;
      mdx += e.movementX; mdy += e.movementY;
      device = 'keys';
    });
    addEventListener('mousedown', (e) => {
      if (e.button > 2) return;
      if (e.target !== canvas && document.pointerLockElement !== canvas) return;
      if (!mouseDown[e.button]) mouseEdge[e.button] = true;
      mouseDown[e.button] = true;
      device = 'keys';
      if (e.button === 1) e.preventDefault();
    });
    addEventListener('mouseup', (e) => { if (e.button <= 2) mouseDown[e.button] = false; });
    addEventListener('blur', () => { mouseDown[0] = mouseDown[1] = mouseDown[2] = false; });
    addEventListener('keydown', () => { device = 'keys'; });
    addEventListener('gamepadconnected', () => { padConnected = true; });
    addEventListener('gamepaddisconnected', () => { padConnected = false; });
  }

  const dz = (x: number, y: number, out: { x: number; y: number }): void => {
    const m = Math.hypot(x, y);
    if (m < STICK_DEAD) { out.x = 0; out.y = 0; return; }
    const k = Math.min(1, (m - STICK_DEAD) / (1 - STICK_DEAD)) / m;
    out.x = x * k; out.y = y * k;
  };
  const tmp = { x: 0, y: 0 };

  function readPad(): void {
    padRef = null;
    let pads: (Gamepad | null)[] | null = null;
    try { pads = typeof navigator !== 'undefined' && navigator.getGamepads ? (navigator.getGamepads() as (Gamepad | null)[]) : null; } catch { pads = null; }
    let found = false;
    if (pads) for (let i = 0; i < pads.length; i++) { const p = pads[i]; if (p && p.connected !== false) { padRef = p; found = true; break; } }
    padConnected = found;
    if (!padRef) { for (const a of ACTIONS) padDown[a] = false; padLx = padLy = padRx = padRy = 0; return; }
    const p = padRef, ax = p.axes, bt = p.buttons;
    dz(ax[0] ?? 0, -(ax[1] ?? 0), tmp); padLx = tmp.x; padLy = tmp.y;
    dz(ax[2] ?? 0, -(ax[3] ?? 0), tmp); padRx = tmp.x; padRy = tmp.y;
    let active = Math.hypot(padLx, padLy) > PAD_ACTIVE || Math.hypot(padRx, padRy) > PAD_ACTIVE;
    for (const a of ACTIONS) {
      let on = false;
      for (const i of PAD[a]) {
        const b = bt[i];
        if (!b) continue;
        const v = typeof b === 'number' ? b : (b.value ?? (b.pressed ? 1 : 0));
        if ((i === 6 || i === 7) ? v > TRIGGER_ON : (typeof b === 'number' ? b > 0.5 : b.pressed)) on = true;
      }
      padDown[a] = on;
      if (on) active = true;
    }
    if (active) device = 'pad';
  }

  const api: ControlsLike = {
    get moveX() { return moveX; },
    get moveY() { return moveY; },
    get lookX() { return lookX; },
    get lookY() { return lookY; },
    get device() { return device; },
    get padConnected() { return padConnected; },
    get lookTarget() { return lookSet ? lookAtV : null; },
    down(a) { return downNow[a]; },
    hit(a) { return edgeNow[a]; },
    held(a) { return heldT[a]; },
    sample(dt) {
      readPad();
      // buttons: keyboard (real + virtual) OR mouse OR pad
      for (const a of ACTIONS) {
        let d = false, e = false;
        for (const k of KEYS[a]) { if (input.down(k)) d = true; if (input.hit(k)) e = true; }
        const mb = MOUSE[a];
        if (mb !== undefined) { if (mouseDown[mb]) d = true; if (mouseEdge[mb]) e = true; }
        if (padDown[a]) { d = true; if (!padPrev[a]) e = true; }
        padPrev[a] = padDown[a];
        if (e) d = true;
        downNow[a] = d; edgeNow[a] = e;
      }
      mouseEdge[0] = mouseEdge[1] = mouseEdge[2] = false;
      // move: keys (8-way) + left stick + the bot's world move (converted by the camera yaw)
      let mx = (input.down('d') ? 1 : 0) - (input.down('a') ? 1 : 0);
      let my = (input.down('w') ? 1 : 0) - (input.down('s') ? 1 : 0);
      mx += padLx; my += padLy;
      if (worldSet) {
        const yaw = ctx.aim ? ctx.aim.yaw : 0, s = Math.sin(yaw), c = Math.cos(yaw);
        // camera forward (s, c), camera right (-c, s)
        mx += worldMx * -c + worldMz * s;
        my += worldMx * s + worldMz * c;
      }
      const m = Math.hypot(mx, my);
      if (m > 1) { mx /= m; my /= m; }
      moveX = mx; moveY = my;
      // look: mouse pixels and the right stick (curved for fine aim)
      lookX = mdx * MOUSE_K + Math.sign(padRx) * padRx * padRx * PAD_YAW * dt;
      lookY = -mdy * MOUSE_K + Math.sign(padRy) * padRy * padRy * PAD_PITCH * dt;
      mdx = 0; mdy = 0;
      rumbleCd = Math.max(0, rumbleCd - dt);
    },
    endTick(dt) {
      for (const a of ACTIONS) { heldT[a] = downNow[a] ? heldT[a] + dt : 0; edgeNow[a] = false; }
      worldSet = false; lookSet = false; worldMx = 0; worldMz = 0;
      lookX = 0; lookY = 0;
    },
    moveWorld(x, z) { worldMx = x; worldMz = z; worldSet = true; },
    lookAt(p) { lookAtV.copy(p); lookSet = true; },
    rumble(strong, weak, seconds) {
      const p = padRef as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } }) | null;
      if (!p || !p.vibrationActuator?.playEffect || rumbleCd > 0) return;
      rumbleCd = 0.08;
      try {
        const r = p.vibrationActuator.playEffect('dual-rumble', { duration: Math.round(seconds * 1000), strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) });
        if (r && typeof r.catch === 'function') r.catch(() => undefined);
      } catch { /* unsupported */ }
    },
  };

  // rumble on hits, slams and locks (R6)
  ctx.events.on('damage', (e) => { if (ctx.game && (e.to === ctx.game.active || e.to === 'CHIMERA')) api.rumble(Math.min(1, 0.3 + e.amount / 40), 0.4, 0.22); });
  ctx.events.on('ember.slam', () => api.rumble(0.8, 0.5, 0.35));
  ctx.events.on('ember.breach', () => api.rumble(0.6, 0.6, 0.3));
  ctx.events.on('special', (e) => { if (ctx.game && e.id === ctx.game.active && e.kind === 'hook') api.rumble(0.5, 0.2, 0.25); });
  ctx.events.on('chimera.pin', () => api.rumble(1, 0.6, 0.4));
  // R20 (cast=mil): the paw pin, each claw swipe (the finisher harder), the line catching, the whip striking
  ctx.events.on('chimera.grab', () => api.rumble(1, 0.6, 0.4));
  ctx.events.on('chimera.claw', (e) => { if (e.hit) api.rumble(e.finisher ? 0.9 : 0.25, e.finisher ? 0.6 : 0.35, e.finisher ? 0.25 : 0.07); });
  ctx.events.on('chimera.pull', (e) => { if (e.stage === 'wrap' || e.stage === 'reel') api.rumble(0.6, 0.3, 0.2); });
  ctx.events.on('chimera.whip', (e) => { if (e.hits) api.rumble(0.5, 0.5, 0.15); });
  ctx.events.on('hit', (e) => { if (ctx.game && e.from === ctx.game.active) api.rumble(0.05, 0.25, 0.06); });
  return api;
}

export { createAimState, resolveAim, solveArc, lobFlight } from './aim';
