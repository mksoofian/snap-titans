/**
 * R21 / R22 / R23 (cast=mil): the military standing giant TITAN, the step after CHIMERA. Built only when `!TEEN`
 * (game/index.ts `mt`); the teen cast never creates it. The rig is src/play/miltitan (the real titan-model.glb); this
 * file is the controller: the TITAN meter as CHIMERA and the call (V / L3), the short frozen transition (CHIMERA rears
 * up, a flash, TITAN rises; about 2.6 s, skippable), hand-to-hand (LIGHT chain hook punch / shield fist / knee, HEAVY
 * crane hammer, GRAB + THROW with the hook, SHIELD BASH, BLOCK with a perfect-block counter, DASH, JUMP), the MEGA SPIN
 * DOUBLE KICK, the ROTOR BLADES saw stance (swings slice, held contact grinds), FLIGHT on the rotor pack with a fuel bar and
 * the DIVE KICK, and a row of five blasters (rotary cannon, nine-tube tail salvo, hook shot, mortar rain, shield beam),
 * each weaker per second than the fists up close. Every hit goes through the game's weapons module (deps.claw / fire).
 * Numbers: MTR below. Tests: window.__gameInfo.mtitan (MT_INFO), window.__mtitan.
 * Reused from the teen Grand Titan (grandtitan/, game/titanfight.ts): the key-pose move model, the gait / leg IK idea,
 * the rotor-on-the-forearm and flight-rotor ideas, the hit-moment -> weapons-module contact path, the lunge assist,
 * and from the mil brawl (milbrawl.ts): fists in reach / gun out of reach, the stagger and knock-down gaps per monster.
 */
import * as THREE from 'three';
import { RigMaterial } from '../../gfx/materials';
import { MilTitanRig } from '../miltitan/rig';
import { MOVES } from '../miltitan/moves';
import { createTailFx } from '../chimera/tailfx';
import type { AimState, ControlsLike, EmberLike, PlayCtx, WeaponKind } from '../types';
import type { FireOpts, HookInfo, WeaponTarget, Weapons } from '../weapons';
import type { PromptAction } from '../ui/prompts';

export const MT_URL = 'assets/play/titan-model.glb';
export const MT_JSON = 'assets/play/titan-model.json';

/** every number (raw damage before the core rules; distances to the Ember's body surface from the chest) */
export const MTR = {
  /** the TITAN meter as CHIMERA: time fills it in meterTime s; damage dealt adds up to meterDamageMax of it (so at least about 20 s) */
  hp: 650, life: 75, meterDamage: 1600, meterTime: 40, meterDamageMax: 0.5, hurtK: 0.8, airK: 0.4,
  speed: 16, strafe: 0.9, back: 0.8, accel: 70, brake: 95, turn: 7, blockWalk: 0.35,
  dash: { speed: 38, time: 0.28, cd: 0.9, safe: 0.3 },
  jump: { vy: 21, g: 42, hop: 15 },
  fly: { speed: 28, climb: 13, sink: 15, ceiling: 45, fuel: 10, refill: 0.22, hold: 0.25, min: 0.12 },
  dive: { speed: 62, dmg: 140, ring: 12, ringDmg: 50, stun: 1.2 },
  jab: 40, cross: 42, knee: 62, kneeStun: 0.6, chainIdle: 0.7,
  heavy: 110, heavyStun: 1.2, heavyRing: 12, heavyRingDmg: 40,
  grab: { clamp: 30, throw: 95, toss: 22, cd: 6, reach: 20 },
  bash: 70, bashStun: 0.8, bashShove: 6, counter: 120, counterStun: 1.4,
  kick: { k1: 70, k2: 130, toss: 20, cd: 2.5 },
  saw: 26, saw3: 60, grind: 9, grindGap: 0.1, grindReach: 9,
  reach: { light: 14, heavy: 16, lunge: 34, stop: 6.5, inReach: 26 },
  block: { arc: 80, k: 0.2, perfect: 0.3 },
  stunGap: 3.5, downGap: 7,
  wpn: {
    cannon: { kind: 'gunpod' as WeaponKind, dmg: 5, gap: 0.1, heat: 4, cool: 2 },
    salvo: { kind: 'salvo' as WeaponKind, dmg: 15, cd: 7 },
    hook: { kind: 'hook' as WeaponKind, dmg: 25, cd: 4, reach: 90, yank: 1.4, pull: 10 },
    mortar: { kind: 'mortar' as WeaponKind, dmg: 22, n: 6, ring: 9, cd: 4 },
    beam: { kind: 'lance' as WeaponKind, dmg: 7, gap: 0.15, max: 3, cd: 3 },
  },
};
export const MT_WEAPONS = ['cannon', 'salvo', 'hook', 'mortar', 'beam'] as const;
export type MtWeapon = (typeof MT_WEAPONS)[number];
const WNAME: Record<MtWeapon, string> = { cannon: 'rotary cannon', salvo: 'tail salvo', hook: 'hook shot', mortar: 'mortar rain', beam: 'shield beam' };

export interface MtSlot { a: PromptAction; label: string; cd: number; max: number; hot: boolean }
/** tests and the HUD (window.__gameInfo.mtitan) */
export const MT_INFO = {
  present: false, on: false, cut: false, meter: 0, calls: 0, starts: 0, hp: MTR.hp, max: MTR.hp, charge: 0, fightT: 0, kills: 0,
  weapon: 'cannon' as MtWeapon, weaponI: 0, weaponName: WNAME.cannon, mode: 'fists' as 'fists' | 'gun', heat: 0, beamT: 0,
  cds: { cannon: 0, salvo: 0, hook: 0, mortar: 0, beam: 0 } as Record<MtWeapon, number>,
  fuel: 1, flying: false, air: 0, grounded: true, rotor: false, block: false, act: '', step: 0, kickCd: 0, grabCd: 0, dashCd: 0, diving: false, grinding: false,
  speed: 0, reachD: -1,
  slots: [] as MtSlot[],
  moves: {} as Record<string, number>, hits: {} as Record<string, number>,
  kicks: 0, kick1Hits: 0, kick2Hits: 0, launches: 0, flights: 0, flightT: 0, dives: 0, diveHits: 0, dashes: 0, dodges: 0, jumps: 0,
  rotorToggles: 0, sawHits: 0, grindTicks: 0, grindDmg: 0, blocks: 0, blocked: 0, perfect: 0, counters: 0, grabs: 0, throws: 0,
  shots: { cannon: 0, salvo: 0, hook: 0, mortar: 0, beam: 0 } as Record<MtWeapon, number>, hookPulls: 0, hookYanks: 0, scuttlersPulled: 0,
  dmgMelee: 0, dmgBlaster: 0, staggers: 0, knockdowns: 0, whiffs: 0, splits: 0, broken: 0, fpTime: 0, skips: 0, cutLen: 0,
  /** budget while TITAN is out (game/index.ts fills from the renderer, the dev budget script reads it) */
  tris: 0, meshes: 0, bytes: 0,
};

export interface MilTitanDeps {
  ctx: PlayCtx;
  controls: ControlsLike;
  aim: () => AimState;
  embers: EmberLike[];
  live(e: EmberLike): boolean;
  tgtOf(e: EmberLike): WeaponTarget;
  weapons: Weapons;
  /** a melee contact through the weapons module ('claw': sparks, chips, a wound, hit-stop, the damage); the Ember hit */
  claw(at: THREE.Vector3, dir: THREE.Vector3, damage: number, reach: number, scale: number, hitStop: number): EmberLike | null;
  /** damage straight to e (when the contact ray missed the body) */
  hit(e: EmberLike, amount: number, at: THREE.Vector3): void;
  /** a blaster shot (owner CHIMERA: the game's damage path) */
  fire(kind: WeaponKind, muzzle: THREE.Vector3, aim: THREE.Vector3 | { point: THREE.Vector3 | null; dir: THREE.Vector3 | null }, o: Partial<FireOpts>): number;
  focus(): EmberLike;
  focusOn(e: EmberLike): void;
  groundY(x: number, z: number): number;
  clampToArena(p: THREE.Vector3): void;
  /** back into the five (the game's split) */
  split(broken: boolean): void;
  /** the game starts TITAN: CHIMERA's pin / line / brace let go */
  onStart(): void;
  onHurt(amount: number, at: THREE.Vector3): void;
  say(text: string, sec?: number): void;
  teach(key: string, text: string, sec?: number): void;
  key(a: PromptAction): string;
}

export interface MilTitan {
  readonly ready: Promise<boolean>;
  readonly present: boolean;
  readonly on: boolean;
  /** the transition plays (the world stands still) */
  readonly frozen: boolean;
  readonly root: THREE.Group;
  readonly rig: MilTitanRig;
  /** as CHIMERA, each tick: the meter's time fill and the call (V / L3); canCall false while a pin holds */
  chimTick(dt: number, canCall: boolean): void;
  /** damage dealt by the player's giant (CHIMERA fills the meter; TITAN: the melee / blaster split) */
  dealt(amount: number, kind: string): void;
  /** tests (phase=titan): start as TITAN as soon as the model is in, no transition */
  request(): void;
  cutTick(dt: number): void;
  tick(dt: number): void;
  hurt(amount: number, at: THREE.Vector3): void;
  /** the sight's weapon now (fists in reach: the melee arc) and its muzzle */
  sight(out: THREE.Vector3): WeaponKind;
  objective(): [string, string];
  end(): void;
  reset(): void;
}

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export function createMilTitan(D: MilTitanDeps): MilTitan {
  const { ctx, controls } = D;
  const fx = ctx.fx, events = ctx.events;
  const cel = new RigMaterial(0xffc36b).cel; cel.glow.value = 1;
  const rig = new MilTitanRig({ url: MT_URL, jsonUrl: MT_JSON, cel });
  ctx.scene.add(rig.group);
  const tfx = createTailFx(ctx);
  const I = MT_INFO;
  (globalThis as unknown as { __mtitan?: unknown }).__mtitan = { rig, MTR, I, get S() { return S; }, fill() { meterT = 1; meter = 1; I.meter = 1; }, start() { pending = true; } };
  const ready = rig.ready.then((ok) => { I.present = ok; if (ok) { I.tris = rig.tris; I.meshes = rig.meshes; I.bytes = rig.bytes; } return ok; });

  let meter = 0, meterT = 0, meterD = 0, pending = false, on = false;
  const cut = { on: false, t: 0, swapped: false };
  const CUT_LEN = 2.6, CUT_SWAP = 0.8, CUT_SKIP = 0.25;
  // motion
  const pos = rig.group.position, vel = new THREE.Vector2(), want = new THREE.Vector2();
  const S = {
    hp: MTR.hp, life: 1, air: 0, vy: 0, flying: false, fuel: 1, hopT: 0, airT: 0, dashT: 0, dashCd: 0, iT: 0, sinceDash: 9,
    dashV: new THREE.Vector2(), lungeT: 0, lungeV: new THREE.Vector2(),
    step: 0, chainT: 9, buffered: false, sawI: 0, kickCd: 0, grabCd: 0, grabbed: null as EmberLike | null,
    block: false, blockT: 0, rotor: false, grindT: 0, grinding: false,
    diving: false, diveV: new THREE.Vector3(), wI: 0, heat: 0, overheat: 0, cannonT: 0, beamT: 0, beamCd: 0, beamGap: 0,
    cds: { salvo: 0, hook: 0, mortar: 0 } as Record<string, number>,
    hook: { id: 0, t: 0, yanked: false, e: null as EmberLike | null },
    mortarQ: [] as { t: number; p: THREE.Vector3 }[],
    hitSet: new Set<EmberLike>(), counterE: null as EmberLike | null,
    kickTrail: 0, flyDust: 0, thump: 0,
  };
  const stunAt = new Map<EmberLike, number>(), downAt = new Map<EmberLike, number>();
  const shoves: { e: EmberLike; vx: number; vz: number; t: number }[] = [];
  let clock = 0;
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const aimIn: { point: THREE.Vector3 | null; dir: THREE.Vector3 | null } = { point: null, dir: null };
  const hookAnchor = (): THREE.Vector3 => rig.point('hookTip', hookAnchorV);
  const hookAnchorV = new THREE.Vector3();
  const hookInfo: HookInfo = { state: 'flying', point: new THREE.Vector3(), anchor: new THREE.Vector3(), length: 0, target: null, what: 'nothing' };
  const count = (o: Record<string, number>, k: string): void => { o[k] = (o[k] ?? 0) + 1; };
  /** each lesson once per run (the game's teach() only speaks in wave 1; TITAN comes later) */
  const taught = new Set<string>();
  const once = (k: string, text: string, sec: number): void => { if (taught.has(k)) return; taught.add(k); D.say(text, sec); };

  rig.onFoot = (side, at) => {
    if (!on) return;
    events.emit('chimera.step', { foot: 'titan' as never, at });
    events.emit('cam.shake', { amount: 0.14 + 0.12 * Math.min(1, vel.length() / MTR.speed), at, distance: 0 });
    ctx.swarm?.blast(at, 6);
    void side;
  };

  // ------------------------------------------------------------------ targets
  const fwdX = (): number => Math.sin(rig.baseYaw), fwdZ = (): number => Math.cos(rig.baseYaw);
  /** the nearest live surfaced Ember whose body is within r of p (writes the body point) */
  function bodyNear(p: THREE.Vector3, r: number, out: THREE.Vector3): EmberLike | null {
    let best: EmberLike | null = null, bd = r;
    for (const e of D.embers) {
      if (!D.live(e) || !e.exposed) continue;
      const d = D.tgtOf(e).closest(p, v4);
      if (d < bd) { bd = d; best = e; out.copy(v4); }
    }
    return best;
  }
  /** the body in front: within `reach` of the chest, inside 75 deg or 12 m (for lunges and the fists / gun switch) */
  function inFront(reach: number, out: THREE.Vector3): { e: EmberLike; d: number } | null {
    rig.point('chest', v3);
    let best: EmberLike | null = null, bd = reach;
    for (const e of D.embers) {
      if (!D.live(e) || !e.exposed) continue;
      const d = D.tgtOf(e).closest(v3, v4);
      if (d >= bd) continue;
      const a = Math.abs(wrap(Math.atan2(v4.x - pos.x, v4.z - pos.z) - rig.yaw));
      if (a > 75 * Math.PI / 180 && d > 12) continue;
      bd = d; best = e; out.copy(v4);
    }
    return best ? { e: best, d: bd } : null;
  }
  /** the lunge assist: turn onto the body in front and close the gap to MTR.reach.stop in about 0.2 s */
  function lunge(): void {
    const f = inFront(MTR.reach.lunge, v1);
    if (!f) return;
    D.focusOn(f.e);
    rig.yaw = Math.atan2(v1.x - pos.x, v1.z - pos.z);
    const gap = f.d - MTR.reach.stop;
    if (gap > 0.5 && S.air < 2) { const dx = v1.x - pos.x, dz = v1.z - pos.z, l = Math.hypot(dx, dz) || 1; const sp = Math.min(40, gap / 0.2); S.lungeV.set(dx / l * sp, dz / l * sp); S.lungeT = Math.min(0.25, gap / sp); }
  }
  /** one landed strike: the claw contact (sparks, wound, hit-stop, damage), then the reactions (flinch, stagger with
   *  its gap, knock-down with its gap, a shove) */
  const sP = new THREE.Vector3(), sD = new THREE.Vector3(), sF = new THREE.Vector3();
  function strike(e: EmberLike, pt: THREE.Vector3, dir: THREE.Vector3, dmg: number, o: { stun?: number; toss?: number; shove?: number; head?: boolean; plate?: boolean; hitStop?: number; scale?: number; tag: string }): void {
    if (S.hitSet.has(e)) return;
    S.hitSet.add(e);
    sP.copy(pt); sD.copy(dir); sD.y *= 0.3; if (sD.lengthSq() < 1e-6) sD.set(fwdX(), 0, fwdZ()); sD.normalize();
    sF.copy(sP).addScaledVector(sD, -2.5);
    const got = D.claw(sF, sD, dmg, 6, o.scale ?? 2.2, o.hitStop ?? 3);
    if (!got && D.live(e)) D.hit(e, dmg, sP);
    count(I.hits, o.tag);
    if (!D.live(e)) return;
    const c = Math.cos(e.yaw), sn = Math.sin(e.yaw);
    const side = ((sP.x - e.pos.x) * c - (sP.z - e.pos.z) * sn) >= 0 ? 1 : -1;
    e.flinch?.(side, Math.min(1, 0.4 + dmg / 60));
    if (o.head) e.knockHead?.(side, 0.8);
    if (o.plate) e.liftPlate?.(1.2);
    if (o.toss && (downAt.get(e) ?? -99) <= clock && !((e.toppled ?? 0) > 0)) {
      e.toss?.(sD.x * o.toss, sD.z * o.toss, side, 0.9, 1.6); downAt.set(e, clock + 2.5 + MTR.downGap); stunAt.set(e, clock + 2.5 + MTR.stunGap); I.knockdowns++;
    } else if (o.stun && (stunAt.get(e) ?? -99) <= clock) { e.stun?.(o.stun); stunAt.set(e, clock + o.stun + MTR.stunGap); I.staggers++; }
    if (!o.toss && o.shove) shoves.push({ e, vx: sD.x * o.shove / 0.3, vz: sD.z * o.shove / 0.3, t: 0.3 });
  }
  /** a hit moment at point p (radius r); falls back to the body right in front of the chest */
  function hitAt(p: THREE.Vector3, r: number, dmg: number, o: Parameters<typeof strike>[4]): EmberLike | null {
    let e = bodyNear(p, r, v1);
    if (!e) { rig.point('chest', v2); v2.x += fwdX() * 10; v2.z += fwdZ() * 10; e = bodyNear(v2, 12, v1); }
    if (!e) { I.whiffs++; ctx.cue('whoosh', { dur: 0.35, gain: 0.5 }); return null; }
    D.focusOn(e);
    v4.subVectors(v1, rig.point('chest', v3));
    strike(e, v1, v4, dmg, o);
    return e;
  }

  // ------------------------------------------------------------------ the call and the transition
  function startCut(): void {
    cut.on = true; cut.t = 0; cut.swapped = false; I.cut = true; I.calls++; meter = 0; meterT = 0; meterD = 0; I.meter = 0;
    pos.copy(ctx.chimera.pos); pos.y = D.groundY(pos.x, pos.z); rig.yaw = ctx.chimera.yaw;
    ctx.swarm?.clearArea?.(pos, 34);
    fx.post.flash(0.35, 0xfff1d0, 3);
    ctx.cue('pl.key');
    events.emit('cam.shake', { amount: 0.4, at: pos, distance: 0 });
  }
  function cutTick(dt: number): void {
    const skip = cut.t > CUT_SKIP && (controls.hit('hop') || controls.hit('call') || controls.hit('fire') || controls.hit('form'));
    if (skip) { I.skips++; }
    cut.t = skip ? CUT_LEN : cut.t + dt;
    const t = cut.t, ch = ctx.chimera;
    if (!cut.swapped) {
      // CHIMERA rears up on its hind legs and glows
      const k = Math.min(1, t / CUT_SWAP);
      ch.root.rotation.x = -0.45 * Math.sin(Math.min(1, k * 1.2) * Math.PI / 2);
      if (Math.floor(t / 0.2) !== Math.floor((t - dt) / 0.2)) { ch.headPos(v1); fx.glint(v1, { size: 10 + 10 * k, color: 0xffd28a, intensity: 3, life: 0.25 }); }
    }
    if (!cut.swapped && t >= CUT_SWAP) {
      cut.swapped = true;
      ch.root.rotation.x = 0; ch.root.visible = false;
      rig.group.visible = true; rig.cut = 0;
      fx.post.flash(1, 0xffffff, 2.2);
      const cols = [0x4f86ff, 0xff4561, 0x2fd08f, 0xffc928, 0xa77bff];
      for (let i = 0; i < 5; i++) {
        const a = rig.yaw + i * Math.PI * 2 / 5;
        v1.set(pos.x + Math.sin(a) * 14, pos.y + 2, pos.z + Math.cos(a) * 14);
        fx.ring(v1, { ground: true, radius: 6, color: cols[i], life: 1.2, width: 2, intensity: 3 });
        fx.light(v1.setY(pos.y + 8), { color: cols[i], intensity: 160, range: 40, life: 1.2 });
      }
      fx.ring(v1.set(pos.x, pos.y + 0.5, pos.z), { ground: true, radius: 30, color: 0xfff1d0, life: 1, width: 4, intensity: 3 });
      fx.dust(v1, { radius: 18, count: 30, life: 1.4, color: 0xc9c0b1, height: 3 });
      ctx.fxcam.chaseTitan?.(rig.group);
      ctx.cue('pl.slam', { size: 1 });
    }
    if (cut.swapped) {
      rig.cut = clamp((t - CUT_SWAP) / (CUT_LEN - 0.3 - CUT_SWAP), 0, 1);
      if (rig.cut >= 1 && (t - dt) < CUT_LEN - 0.3) ctx.hud.nameCard?.('TITAN', 'five machines, one standing giant', 2.2);
      vel.set(0, 0); rig.drive(dt, { vel, air: 0, vy: 0, flying: false }); rig.pose(dt);
    }
    if (t >= CUT_LEN) { cut.on = false; I.cut = false; I.cutLen = t; rig.cut = -1; startPlay(); }
  }
  function startPlay(): void {
    D.onStart();
    on = true; I.on = true; I.starts++; I.fightT = 0;
    const ch = ctx.chimera;
    ch.root.visible = false; ch.root.rotation.x = 0;
    pos.copy(ch.pos); pos.y = D.groundY(pos.x, pos.z); rig.yaw = ch.yaw; rig.cut = -1;
    rig.group.visible = true;
    S.hp = MTR.hp; S.life = 1; S.air = 0; S.vy = 0; S.flying = false; S.fuel = 1; S.rotor = false; rig.setRotor(false);
    S.dashT = 0; S.dashCd = 0; S.iT = 0; S.kickCd = 0; S.grabCd = 0; S.grabbed = null; S.step = 0; S.heat = 0; S.overheat = 0;
    S.beamT = 0; S.beamCd = 0; S.diving = false; S.lungeT = 0; S.hook.id = 0; S.mortarQ.length = 0;
    for (const k in S.cds) S.cds[k] = 0;
    vel.set(0, 0);
    ctx.fxcam.chaseTitan?.(rig.group);
    once('mtitan', `TITAN: ${D.key('fire')} fists (chain), ${D.key('special')} hammer, ${D.key('grab')} grab + throw, ${controls.device === 'pad' ? D.key('call') : 'G / Enter'} spin kick, ${D.key('brace')} block, ${D.key('hop')} jump / fly, ${D.key('form')} rotor blades`, 5);
  }

  // ------------------------------------------------------------------ hits
  function onTag(tag: string): void {
    const fd = v3.set(fwdX(), 0, fwdZ());
    switch (tag) {
      case 'jab': hitAt(rig.point('hookTip', v2.set(0, 0, 0)), 8, MTR.jab, { tag, head: true, scale: 2.2 }); events.emit('cam.shake', { amount: 0.25, at: pos, distance: 0 }); break;
      case 'cross': hitAt(rig.point('fistL', v2.set(0, 0, 0)), 8, MTR.cross, { tag, head: true, scale: 2.2 }); events.emit('cam.shake', { amount: 0.25, at: pos, distance: 0 }); break;
      case 'knee': {
        rig.point('chest', v2); v2.y -= 9; v2.addScaledVector(fd, 8);
        hitAt(v2, 10, MTR.knee, { tag, stun: MTR.kneeStun, plate: true, shove: 3, scale: 2.6, hitStop: 4 });
        events.emit('cam.shake', { amount: 0.4, at: pos, distance: 0 });
        break;
      }
      case 'heavy': {
        const hp = rig.point('hookTip', new THREE.Vector3()); const gy = D.groundY(hp.x, hp.z); hp.y = Math.max(hp.y, gy + 1);
        const main = hitAt(v2.copy(hp), 10, MTR.heavy, { tag, stun: MTR.heavyStun, plate: true, scale: 3, hitStop: 6 });
        v1.set(hp.x, gy + 0.3, hp.z);
        fx.ring(v1, { ground: true, radius: MTR.heavyRing + 4, color: 0xd8e2f0, life: 0.7, width: 3, intensity: 2.4 });
        fx.dust(v1, { radius: 8, count: 18, life: 1, color: 0xc9c0b1, height: 2 });
        fx.debris(v1, { count: 16, speed: 18, size: 1, life: 1.4, color: 0x6a5f52 });
        events.emit('cam.shake', { amount: 0.9, at: v1, distance: 0 });
        ctx.cue('pl.slam', { size: 0.7 });
        for (const e of D.embers) {
          if (e === main || !D.live(e) || !e.exposed) continue;
          if (D.tgtOf(e).closest(v1, v4) > MTR.heavyRing) continue;
          strike(e, v4.clone(), v4.clone().sub(v1), MTR.heavyRingDmg, { tag: 'heavyRing', shove: 4 });
        }
        ctx.swarm?.blast(v1, MTR.heavyRing + 2);
        break;
      }
      case 'clamp': {
        rig.point('hookTip', v2);
        const e = bodyNear(v2, MTR.grab.reach * 0.6, v1) ?? inFront(MTR.grab.reach, v1)?.e ?? null;
        if (e) { S.grabbed = e; I.grabs++; strike(e, v1, v4.subVectors(v1, pos), MTR.grab.clamp, { tag, head: true, hitStop: 4 }); ctx.cue('pl.grab'); fx.glint(v1, { size: 10, color: 0xffffff, intensity: 4, life: 0.2 }); }
        else { I.whiffs++; rig.cancel(); ctx.cue('whoosh', { dur: 0.4, gain: 0.5 }); }
        break;
      }
      case 'throw': {
        const e = S.grabbed; S.grabbed = null;
        if (e && D.live(e)) {
          // thrown out to the shield side and forward
          const a = rig.yaw + 0.9;
          v2.set(Math.sin(a), 0, Math.cos(a));
          S.hitSet.delete(e);
          e.aimPoint(v1);
          stunAt.delete(e); downAt.delete(e);
          strike(e, v1, v2, MTR.grab.throw, { tag, toss: MTR.grab.toss, plate: true, scale: 3, hitStop: 6 });
          I.throws++;
          fx.ring(v1, { radius: 14, color: 0xffd640, life: 0.5, width: 2.5, intensity: 3 });
          events.emit('cam.shake', { amount: 1, at: v1, distance: 0 });
        }
        break;
      }
      case 'bash': {
        rig.point('shieldCentre', v2);
        const counter = S.counterE;
        const e = hitAt(v2, 10, counter ? MTR.counter : MTR.bash, { tag: counter ? 'counter' : 'bash', stun: counter ? MTR.counterStun : MTR.bashStun, head: true, shove: MTR.bashShove, scale: 2.6, hitStop: counter ? 6 : 4 });
        if (e) { fx.ring(v2, { radius: 12, color: 0xa585ff, life: 0.4, width: 2, intensity: 3 }); fx.glint(v2, { size: 12, color: 0xcfc4ff, intensity: 4, life: 0.2 }); events.emit('cam.shake', { amount: 0.6, at: v2, distance: 0 }); ctx.cue('pl.shell'); }
        if (counter) { I.counters++; S.counterE = null; }
        break;
      }
      case 'kick1': case 'kick2': {
        const second = tag === 'kick2';
        rig.point(second ? 'soleL' : 'soleR', v2);
        const e = hitAt(v2, 11, second ? MTR.kick.k2 : MTR.kick.k1, second ? { tag, toss: MTR.kick.toss, plate: true, scale: 3.2, hitStop: 7 } : { tag, head: true, stun: 0.5, scale: 2.6, hitStop: 4 });
        if (e) {
          if (second) { I.kick2Hits++; I.launches++; } else I.kick1Hits++;
          fx.ring(v2, { radius: second ? 18 : 11, color: second ? 0xffd640 : 0xffffff, life: 0.5, width: second ? 3 : 2, intensity: 3.5, normal: up });
          if (second) { fx.burst(v2, { radius: 9, color: 0xfff1b8, life: 0.3, rays: 10, intensity: 1.6 }); fx.post.flash(0.08, 0xfff4dc, 1.2); fx.post.radial?.(0.3, v2); events.emit('cam.shake', { amount: 1.3, at: v2, distance: 0 }); }
          else events.emit('cam.shake', { amount: 0.6, at: v2, distance: 0 });
        }
        S.hitSet.clear();
        break;
      }
      case 'saw': case 'saw3': {
        rig.point('saw', v2);
        const e = hitAt(v2, 9, tag === 'saw3' ? MTR.saw3 : MTR.saw, { tag, stun: tag === 'saw3' ? 0.8 : 0, plate: tag === 'saw3', scale: 2, hitStop: tag === 'saw3' ? 4 : 2 });
        if (e) { I.sawHits++; fx.sparks(v2, v4.set(fwdX(), 0.6, fwdZ()), { count: 40, speed: 30, spread: 1.4, size: 0.3, life: 0.5, color: 0xfff1b8, color2: 0xffa040 }); }
        if (tag === 'saw') S.hitSet.clear();
        break;
      }
      case 'salvo': fireSalvo(); break;
      case 'mortar': fireMortar(); break;
      case 'hookshot': fireHook(); break;
    }
  }

  // ------------------------------------------------------------------ blasters
  function aimPoint(): THREE.Vector3 { return D.aim().point; }
  function fireCannon(dt: number): void {
    S.cannonT -= dt;
    if (S.overheat > 0 || S.cannonT > 0) return;
    S.cannonT = MTR.wpn.cannon.gap;
    rig.point('cannonMuzzle', v1);
    aimIn.point = aimPoint(); aimIn.dir = null;
    D.fire('gunpod', v1, aimIn, { damage: MTR.wpn.cannon.dmg, spread: 0.02, scale: 1.3 });
    fx.glint(v1, { size: 3, color: 0xfff0c0, intensity: 3, life: 0.05 });
    S.heat += MTR.wpn.cannon.gap / MTR.wpn.cannon.heat;
    if (S.heat >= 1) { S.heat = 1; S.overheat = MTR.wpn.cannon.cool; D.say('Rotary cannon overheated', 1.2); }
    I.shots.cannon++;
    rig.extra['armL_fore.x'] = (rig.extra['armL_fore.x'] ?? 0) + 3 * Math.sin(clock * 60);
  }
  function fireSalvo(): void {
    const A = D.aim(), rack: THREE.Vector3[] = [];
    for (let i = 0; i < 9; i++) rack.push(rig.point(`tail${i}`, new THREE.Vector3()));
    const f = D.focus();
    const lock = A.lock.count >= 3 && f.exposed && D.live(f) ? D.tgtOf(f) : null;
    aimIn.point = A.point; aimIn.dir = null;
    D.fire('salvo', rack[4], aimIn, { rack, lock, up, damage: MTR.wpn.salvo.dmg });
    A.lock.count = 0; A.lock.t = 0;
    I.shots.salvo++;
    for (const r of [rack[0], rack[4], rack[8]]) fx.glint(r, { size: 5, color: 0xfff0c0, intensity: 3, life: 0.15 });
  }
  function fireMortar(): void {
    const c = aimPoint();
    for (let i = 0; i < MTR.wpn.mortar.n; i++) {
      const a = i * Math.PI * 2 / MTR.wpn.mortar.n + clock;
      const rr = i === 0 ? 0 : MTR.wpn.mortar.ring * (0.6 + 0.4 * ((i * 37) % 10) / 10);
      S.mortarQ.push({ t: i * 0.09, p: new THREE.Vector3(c.x + Math.sin(a) * rr, c.y, c.z + Math.cos(a) * rr) });
    }
    I.shots.mortar++;
  }
  function fireHook(): void {
    rig.point('hookTip', v1);
    aimIn.point = aimPoint(); aimIn.dir = null;
    const id = D.fire('hook', v1, aimIn, { anchor: hookAnchor, reach: MTR.wpn.hook.reach, damage: MTR.wpn.hook.dmg });
    if (id > 0) { S.hook.id = id; S.hook.t = 0; S.hook.yanked = false; S.hook.e = null; }
    I.shots.hook++;
    // small things come in: the Scuttlers round the aim point fly to the giant's feet
    if (ctx.swarm && ctx.swarm.alive > 0 && ctx.swarm.reel) {
      v2.set(pos.x + fwdX() * 10, pos.y, pos.z + fwdZ() * 10);
      const n = ctx.swarm.reel(aimPoint(), 9, v2, 0.8);
      if (n > 0) { I.scuttlersPulled += n; I.hookPulls++; }
    }
  }
  function hookTick(dt: number): void {
    const H = S.hook;
    if (!H.id) return;
    H.t += dt;
    const info = D.weapons.hookInfo(H.id, hookInfo);
    if (!info || H.t > 3) { if (info) D.weapons.release(H.id); H.id = 0; return; }
    if (info.state === 'lodged') {
      let e: EmberLike | null = null;
      for (const x of D.embers) if (D.live(x) && info.target && D.tgtOf(x).id === info.target) e = x;
      if (e && !H.yanked) {
        // a Ridgeback is too big to reel in: it is yanked off balance (stagger, a lurch toward the giant)
        H.yanked = true; H.e = e; I.hookYanks++;
        if ((stunAt.get(e) ?? -99) <= clock) { e.stun?.(MTR.wpn.hook.yank); stunAt.set(e, clock + MTR.wpn.hook.yank + MTR.stunGap); I.staggers++; }
        e.flinch?.(1, 1); e.knockHead?.(1, 0.7); e.liftPlate?.(1);
        v2.set(pos.x - e.pos.x, 0, pos.z - e.pos.z).normalize();
        shoves.push({ e, vx: v2.x * MTR.wpn.hook.pull / 0.5, vz: v2.z * MTR.wpn.hook.pull / 0.5, t: 0.5 });
        D.focusOn(e);
        events.emit('cam.shake', { amount: 0.5, at: info.point, distance: 0 });
        ctx.cue('pl.hook');
      }
      if (H.yanked ? H.t > 0.9 : H.t > 0.35) { D.weapons.release(H.id); H.id = 0; }
    }
  }
  function beamTick(dt: number, firing: boolean): void {
    S.beamCd = Math.max(0, S.beamCd - dt);
    if (!firing || S.beamCd > 0) { if (S.beamT > 0 && !firing) { S.beamCd = MTR.wpn.beam.cd * Math.min(1, S.beamT / MTR.wpn.beam.max); S.beamT = 0; } return; }
    S.beamT += dt; S.beamGap -= dt;
    if (S.beamGap <= 0) {
      S.beamGap = MTR.wpn.beam.gap;
      rig.point('shieldCentre', v1); rig.point('shieldOut', v2); v1.addScaledVector(v2, 2);
      v3.subVectors(aimPoint(), v1).normalize();
      D.fire('lance', v1, v3, { damage: MTR.wpn.beam.dmg, scale: 1.4 });
      I.shots.beam++;
    }
    if (S.beamT >= MTR.wpn.beam.max) { S.beamT = 0; S.beamCd = MTR.wpn.beam.cd; D.say('Shield beam recharging', 1); }
  }

  // ------------------------------------------------------------------ the tick
  function tick(dt: number): void {
    if (!on) return;
    clock += dt; I.fightT += dt;
    const A = D.aim();
    // timers
    S.dashCd = Math.max(0, S.dashCd - dt); S.iT = Math.max(0, S.iT - dt); S.kickCd = Math.max(0, S.kickCd - dt); S.grabCd = Math.max(0, S.grabCd - dt);
    S.sinceDash += dt; S.chainT += dt; S.overheat = Math.max(0, S.overheat - dt);
    if (S.overheat <= 0) S.heat = Math.max(0, S.heat - dt * (controls.down('fire') && I.mode === 'gun' && I.weapon === 'cannon' ? 0 : 0.5));
    for (const k in S.cds) S.cds[k] = Math.max(0, S.cds[k] - dt);
    S.life = Math.max(0, S.life - dt / MTR.life);
    for (let i = S.mortarQ.length - 1; i >= 0; i--) {
      const m = S.mortarQ[i]; m.t -= dt;
      if (m.t > 0) continue;
      rig.point(i % 2 ? 'rotorHubL' : 'rotorHubR', v1); v1.y += 1.5;
      aimIn.point = m.p; aimIn.dir = null;
      D.fire('mortar', v1, aimIn, { damage: MTR.wpn.mortar.dmg });
      fx.glint(v1, { size: 5, color: 0xfff0c0, intensity: 3, life: 0.12 });
      S.mortarQ.splice(i, 1);
    }
    hookTick(dt);
    const grounded = S.air <= 0.05 && !S.flying;
    // ---- the fists / gun switch (R22): a body in front within reach = fists; else the picked blaster
    const f = inFront(MTR.reach.inReach, v1);
    I.reachD = f ? Math.round(f.d * 10) / 10 : -1;
    const fists = !!f;
    I.mode = fists ? 'fists' : 'gun';
    // ---- weapon pick
    const ws = (controls.hit('next') ? 1 : 0) - (controls.hit('prev') ? 1 : 0);
    if (ws) { S.wI = (S.wI + ws + MT_WEAPONS.length) % MT_WEAPONS.length; events.emit('ui', { kind: 'select' }); D.say(WNAME[MT_WEAPONS[S.wI]], 0.8); }
    const W = MT_WEAPONS[S.wI];
    // ---- block (hold): the shield across the front; a perfect block window
    const wantBlock = controls.down('brace') && grounded && !S.diving && (!rig.act || rig.act === 'flinch');
    if (wantBlock && !S.block) { S.blockT = 0; I.blocks++; }
    S.block = wantBlock; if (S.block) S.blockT += dt;
    rig.stance('block', S.block);
    // ---- rotor blades toggle
    if (controls.hit('form')) {
      if (S.flying || S.air > 1) events.emit('ui', { kind: 'buzz' });
      else { S.rotor = !S.rotor; rig.setRotor(S.rotor); I.rotorToggles++; ctx.cue('pl.metal'); D.say(S.rotor ? 'ROTOR BLADES: the saw is on the forearm' : 'Rotor blades back on the shoulders', 1.2); once('mtsaw', `ROTOR BLADES: ${D.key('fire')} swings slice, hold ${D.key('fire')} against it to grind`, 3); }
    }
    // ---- moves
    const busy = rig.act && rig.act !== 'flinch';
    const light = controls.hit('fire'), lightHeld = controls.down('fire');
    const kickHit = controls.hit('call') || ctx.input.hit('g');
    // the chain buffer: a press during a light hit before its chainAt waits for it
    if (rig.act && MOVES[rig.act].chainAt !== undefined && S.buffered && rig.actT >= (MOVES[rig.act].chainAt ?? 9)) { S.buffered = false; nextLight(true); }
    if (kickHit) {
      if (S.kickCd <= 0 && !S.diving && (!busy || rig.act === 'jab' || rig.act === 'cross' || rig.act === 'knee' || rig.act === 'sawF' || rig.act === 'sawB')) startKick();
      else events.emit('ui', { kind: 'buzz' });
    }
    if (controls.hit('grab') && !S.diving) {
      if (S.grabCd <= 0 && grounded && !busy) { S.hitSet.clear(); lunge(); rig.play('grab', true); S.grabCd = MTR.grab.cd; count(I.moves, 'grab'); }
      else events.emit('ui', { kind: 'buzz' });
    }
    if (controls.hit('special') && !S.diving) {
      if (!grounded) startDive();
      else if (!busy || (rig.act && MOVES[rig.act].chainAt !== undefined && rig.actT > 0.15)) { S.hitSet.clear(); if (fists) lunge(); rig.play(S.rotor ? 'sawO' : 'heavy', true); count(I.moves, S.rotor ? 'sawO' : 'heavy'); }
    }
    // LIGHT: in reach the chain (or the saw), the bash from a block or a dash; out of reach the blaster
    S.grinding = false;
    if (S.diving) { /* no */ }
    else if (S.block && light) { S.counterE = S.counterE && D.live(S.counterE) ? S.counterE : null; S.hitSet.clear(); lunge(); rig.play('bash', true); count(I.moves, 'bash'); S.block = false; rig.stance('block', false); }
    else if (fists || busy) {
      if (light && (S.dashT > 0 || S.sinceDash < 0.3) && grounded) { S.hitSet.clear(); lunge(); rig.play('bash', true); count(I.moves, 'dashBash'); }
      else if (S.rotor && lightHeld && fists && !rig.act && sawContact()) grind(dt);
      else if (light || (lightHeld && !rig.act && fists)) {
        if (!rig.act || rig.act === 'flinch') nextLight(false);
        else if (MOVES[rig.act].chainAt !== undefined) { if (rig.actT >= (MOVES[rig.act].chainAt ?? 9)) nextLight(true); else S.buffered = true; }
      }
    } else if (!busy) {
      // the blasters (R22: helpful, ancillary)
      if (W === 'cannon') { if (lightHeld) fireCannon(dt); }
      else if (W === 'beam') beamTick(dt, lightHeld);
      else if (light) {
        const cd = S.cds[W] ?? 0;
        if (cd > 0) events.emit('ui', { kind: 'buzz' });
        else if (W === 'salvo') { rig.play('salvo', true); S.cds.salvo = MTR.wpn.salvo.cd; }
        else if (W === 'hook') { rig.play('hookshot', true); S.cds.hook = MTR.wpn.hook.cd; }
        else if (W === 'mortar') { rig.play('mortar', true); S.cds.mortar = MTR.wpn.mortar.cd; }
      }
    }
    if (W !== 'beam' || fists) beamTick(dt, false);
    rig.stance('saw', S.rotor && !S.grinding);
    rig.stance('grind', S.grinding);
    rig.stance('cannon', !fists && W === 'cannon' && lightHeld && !rig.act);
    rig.stance('hook', !fists && W === 'hook' && !rig.act && S.cds.hook <= 0);
    rig.stance('beam', !fists && W === 'beam' && lightHeld && S.beamCd <= 0);
    // ---- dash / jump / flight
    const mx = controls.moveX, my = controls.moveY, mag = Math.min(1, Math.hypot(mx, my));
    const cy = Math.cos(A.yaw), sy = Math.sin(A.yaw);
    let wx = 0, wz = 0;
    if (mag > 0.08) { wx = sy * my - cy * mx; wz = cy * my + sy * mx; const l = Math.hypot(wx, wz) || 1; wx = wx / l * mag; wz = wz / l * mag; }
    if (controls.hit('dash') && grounded && S.dashCd <= 0 && !S.diving) {
      let dx = wx, dz = wz;
      if (Math.hypot(dx, dz) < 0.1) { dx = -Math.sin(rig.yaw); dz = -Math.cos(rig.yaw); }
      const l = Math.hypot(dx, dz) || 1;
      S.dashV.set(dx / l * MTR.dash.speed, dz / l * MTR.dash.speed); S.dashT = MTR.dash.time; S.dashCd = MTR.dash.cd; S.iT = MTR.dash.safe; S.sinceDash = 0; I.dashes++;
      if (rig.act && rig.act !== 'grab') rig.cancel();
      fx.dust(v1.set(pos.x, pos.y, pos.z), { radius: 6, count: 12, life: 0.6, color: 0xc9c0b1, height: 1.5 });
      ctx.cue('whoosh', { dur: 0.35, gain: 0.6 });
    }
    if (controls.hit('hop') && !S.diving) {
      if (grounded && (!busy || rig.act === 'jab' || rig.act === 'cross')) { if (rig.act) rig.cancel(); S.vy = MTR.jump.vy; S.air = 0.06; S.airT = 0; S.hopT = 0; I.jumps++; fx.dust(v1.copy(pos), { radius: 7, count: 14, life: 0.7, color: 0xc9c0b1, height: 1.5 }); }
      else if (!grounded && !S.flying) startFlight();
    }
    if (!grounded && !S.flying && controls.down('hop') && !S.diving) { S.hopT += dt; if (S.hopT >= MTR.fly.hold) startFlight(); } else if (!controls.down('hop')) S.hopT = 0;
    // ---- motion
    const spec = rig.act ? MOVES[rig.act] : null;
    const walkK = (spec ? spec.walk : 1) * (S.block ? MTR.blockWalk : 1);
    if (S.diving) {
      vel.set(S.diveV.x, S.diveV.z);
      S.vy = S.diveV.y;
    } else if (S.flying) {
      const sp = MTR.fly.speed;
      want.set(wx * sp, wz * sp);
      const k = Math.min(1, dt * 3.5);
      vel.x += (want.x - vel.x) * k; vel.y += (want.y - vel.y) * k;
      const vyW = controls.down('hop') ? MTR.fly.climb : controls.down('brace') ? -MTR.fly.sink : Math.sin(clock * 2) * 0.6;
      S.vy += (vyW - S.vy) * Math.min(1, dt * 4);
      S.fuel = Math.max(0, S.fuel - dt / MTR.fly.fuel); I.flightT += dt;
      if (S.fuel <= 0) { S.flying = false; D.say('Out of fuel', 1); }
    } else if (S.dashT > 0) {
      S.dashT -= dt; vel.copy(S.dashV);
    } else if (S.lungeT > 0) {
      S.lungeT -= dt; vel.copy(S.lungeV);
    } else {
      // camera-relative; faces the sight; strafe / back-step a little slower
      let cap = MTR.speed * walkK;
      const lf = (wx * Math.sin(rig.yaw) + wz * Math.cos(rig.yaw));
      if (lf < -0.3) cap *= MTR.back; else if (Math.abs(lf) < 0.5) cap *= MTR.strafe;
      want.set(wx * cap, wz * cap);
      if (!grounded) want.multiplyScalar(0.7);
      const dvx = want.x - vel.x, dvz = want.y - vel.y, dl = Math.hypot(dvx, dvz);
      const a = (want.lengthSq() < vel.lengthSq() ? MTR.brake : MTR.accel) * dt;
      if (dl > a) { vel.x += dvx / dl * a; vel.y += dvz / dl * a; } else vel.copy(want);
    }
    pos.x += vel.x * dt; pos.z += vel.y * dt;
    // facing: to the sight (not in a spin or a held move)
    if (!rig.spinning && !(spec && spec.lock) && !S.diving) {
      const d = wrap(A.yaw - rig.yaw), st = MTR.turn * dt;
      rig.yaw += clamp(d, -st, st);
    }
    // vertical
    const gy = D.groundY(pos.x, pos.z);
    if (!grounded || S.vy > 0) {
      if (!S.flying && !S.diving) S.vy -= MTR.jump.g * dt;
      S.air += S.vy * dt; S.airT += dt;
      if (S.flying && S.air > MTR.fly.ceiling) { S.air = MTR.fly.ceiling; S.vy = Math.min(0, S.vy); }
      if (S.diving) diveCheck();
      if (S.air <= 0) land();
    }
    if (grounded) S.fuel = Math.min(1, S.fuel + dt * MTR.fly.refill);
    pos.y = gy + Math.max(0, S.air);
    // grab: the clamped monster is held in front, dragged along
    if (S.grabbed && D.live(S.grabbed)) {
      const e = S.grabbed; e.held?.(0.2);
      rig.point('hookTip', v2);
      const dx = v2.x - e.pos.x, dz = v2.z - e.pos.z, l = Math.hypot(dx, dz);
      if (l > 6) { const m = Math.min(l - 6, 30 * dt); if (e.drag) e.drag(dx / l * m, dz / l * m, 0); else e.tow?.(dx / l * m, dz / l * m, 0); }
      if (rig.act !== 'grab') S.grabbed = null;
    }
    // shoves
    for (let i = shoves.length - 1; i >= 0; i--) {
      const s = shoves[i]; s.t -= dt;
      if (D.live(s.e) && s.e.exposed) { if (s.e.drag) s.e.drag(s.vx * dt, s.vz * dt, 0); else s.e.tow?.(s.vx * dt, s.vz * dt, 0); }
      if (s.t <= 0) shoves.splice(i, 1);
    }
    // ---- the move clock: hit tags
    if (rig.act) {
      const name = rig.act, spec2 = MOVES[name];
      const { prev, now } = rig.advance(dt);
      for (const h of spec2.hits) if (h.t > prev && h.t <= now) onTag(h.tag);
      if (name === 'spinkick' && (prev < 0.3 && now >= 0.3)) S.kickTrail = 0.9;
      if (!rig.act && name.startsWith('saw')) S.hitSet.clear();
    }
    // ---- aim: head and arms follow the sight
    const ap = A.point;
    rig.point('head', v1);
    const ly = clamp(wrap(Math.atan2(ap.x - v1.x, ap.z - v1.z) - rig.yaw), -1.1, 1.1), lp = Math.atan2(ap.y - v1.y, Math.hypot(ap.x - v1.x, ap.z - v1.z));
    rig.extra['head.y'] = ly * 40; rig.extra['head.x'] = clamp(-lp * 50, -25, 30);
    if (!fists && !rig.act) {
      if (W === 'cannon' || W === 'beam') rig.extra['armL_upper.x'] = clamp(-lp * 57, -40, 40) * rig.stanceK(W === 'cannon' ? 'cannon' : 'beam');
      if (W === 'hook') rig.extra['armR_upper.x'] = clamp(-lp * 57, -40, 40) * rig.stanceK('hook');
    }
    // ---- pose
    rig.drive(dt, { vel, air: S.air, vy: S.vy, flying: S.flying });
    rig.pose(dt);
    // the giant stays in the arena and out of the monsters' bodies (not high in the air)
    D.clampToArena(pos);
    if (S.air < 9) for (const e of D.embers) {
      if (!D.live(e) || !e.exposed) continue;
      const d = D.tgtOf(e).closest(v1.set(pos.x, e.pos.y + 4, pos.z), v2), R = 8;
      if (d < R) { const dx = pos.x - v2.x, dz = pos.z - v2.z, l = Math.hypot(dx, dz); if (l > 1e-3) { pos.x += dx / l * (R - d); pos.z += dz / l * (R - d); } }
    }
    ctx.chimera.pos.set(pos.x, pos.y - Math.max(0, S.air), pos.z); ctx.chimera.yaw = rig.yaw;
    ctx.swarm?.blast(pos, 7);
    effects(dt);
    // ---- the end: health out (broken) or the link spent
    sync(f !== null, W);
    if (S.hp <= 0) { I.broken++; D.split(true); }
    else if (S.life <= 0) D.split(false);
  }
  function nextLight(chained: boolean): void {
    if (S.chainT > MTR.chainIdle && !chained) S.step = 0;
    S.hitSet.clear();
    lunge();
    let name: string;
    if (S.rotor) { name = S.sawI % 3 === 2 ? 'sawO' : S.sawI % 2 ? 'sawB' : 'sawF'; S.sawI++; count(I.moves, 'saw'); }
    else { name = S.step === 0 ? 'jab' : S.step === 1 ? 'cross' : 'knee'; S.step = (S.step + 1) % 3; count(I.moves, name); }
    rig.play(name, true);
    S.chainT = 0; S.buffered = false;
  }
  function startKick(): void {
    S.hitSet.clear();
    lunge();
    rig.play('spinkick', true);
    if (S.air <= 0.05 && !S.flying) { S.vy = MTR.jump.hop; S.air = 0.06; }
    S.kickCd = MTR.kick.cd; I.kicks++; count(I.moves, 'spinkick');
    ctx.cue('whoosh', { dur: 0.8, gain: 0.8 });
  }
  function startFlight(): void {
    if (S.fuel < MTR.fly.min) { D.say('Fuel low: land to refill', 1); return; }
    if (S.rotor) { S.rotor = false; rig.setRotor(false); }
    S.flying = true; I.flights++; S.vy = Math.max(S.vy, 6);
    fx.dust(v1.set(pos.x, pos.y - S.air, pos.z), { radius: 22, count: 30, life: 1.2, color: 0xc9c0b1, height: 3 });
    fx.ring(v1, { ground: true, radius: 24, color: 0xd8e2f0, life: 0.8, width: 3, intensity: 1.6 });
    ctx.cue('whoosh', { dur: 1.2, gain: 0.8 });
    once('mtfly', `FLYING: ${D.key('hop')} climbs, ${D.key('brace')} sinks, ${D.key('special')} DIVE KICK. Fuel refills on the ground`, 3.2);
  }
  function startDive(): void {
    // the focus monster if it is up within 90 m, else the sight's point
    const f = D.focus();
    if (f && D.live(f) && f.exposed && Math.hypot(f.pos.x - pos.x, f.pos.z - pos.z) < 90) f.aimPoint(v1); else v1.copy(aimPoint());
    v1.y = Math.min(v1.y, D.groundY(v1.x, v1.z) + 6);
    v2.subVectors(v1, v3.set(pos.x, pos.y + 4, pos.z));
    if (v2.y > -2) v2.y = -Math.max(6, S.air);
    v2.normalize().multiplyScalar(MTR.dive.speed);
    S.diveV.copy(v2); S.diving = true; S.flying = false;
    rig.yaw = Math.atan2(v2.x, v2.z);
    rig.play('dive', true); I.dives++; count(I.moves, 'dive');
    ctx.cue('whoosh', { dur: 0.9, gain: 1 });
  }
  function diveCheck(): void {
    rig.point('soleR', v1);
    const e = bodyNear(v1, 7, v2);
    if (e) diveImpact(e, v2);
  }
  function diveImpact(e: EmberLike | null, at: THREE.Vector3 | null): void {
    S.diving = false; rig.cancel();
    const gy = D.groundY(pos.x, pos.z);
    v1.set(pos.x, gy + 0.3, pos.z);
    if (e && at) { S.hitSet.clear(); strike(e, at.clone(), v2.set(S.diveV.x, 0, S.diveV.z), MTR.dive.dmg, { tag: 'dive', stun: MTR.dive.stun, plate: true, scale: 3.2, hitStop: 7 }); I.diveHits++; }
    for (const x of D.embers) {
      if (x === e || !D.live(x) || !x.exposed) continue;
      if (D.tgtOf(x).closest(v1, v4) > MTR.dive.ring) continue;
      strike(x, v4.clone(), v4.clone().sub(v1), MTR.dive.ringDmg, { tag: 'diveRing', shove: 5 });
      I.diveHits++;
    }
    fx.ring(v1, { ground: true, radius: MTR.dive.ring + 8, color: 0xffd640, life: 0.8, width: 4, intensity: 3 });
    fx.dust(v1, { radius: 14, count: 30, life: 1.2, color: 0xc9c0b1, height: 3 });
    fx.debris(v1, { count: 30, speed: 24, size: 1.2, life: 1.6, color: 0x6a5f52 });
    fx.post.flash(0.15, 0xfff4dc, 4);
    events.emit('cam.shake', { amount: 1.4, at: v1, distance: 0 });
    ctx.cue('pl.slam', { size: 1 });
    ctx.swarm?.blast(v1, MTR.dive.ring + 3);
    S.vy = 8; S.diveV.set(0, 0, 0); vel.set(0, 0);
  }
  function land(): void {
    const hard = S.vy < -18 || S.airT > 0.9;
    if (S.diving) diveImpact(null, null);
    S.air = 0; S.vy = 0; S.flying = false; S.airT = 0;
    if (hard) {
      v1.set(pos.x, D.groundY(pos.x, pos.z) + 0.3, pos.z);
      fx.dust(v1, { radius: 10, count: 18, life: 0.9, color: 0xc9c0b1, height: 2 });
      events.emit('cam.shake', { amount: 0.5, at: v1, distance: 0 });
      ctx.swarm?.blast(v1, 9);
    }
  }
  function sawContact(): boolean { rig.point('saw', v1); return !!bodyNear(v1, MTR.grindReach, v2); }
  function grind(dt: number): void {
    S.grinding = true; I.grinding = true;
    S.grindT -= dt;
    if (S.grindT > 0) return;
    S.grindT = MTR.grindGap;
    rig.point('saw', v1);
    const e = bodyNear(v1, MTR.grindReach, v2);
    if (!e) return;
    S.hitSet.clear();
    strike(e, v2, v3.subVectors(v2, v1), MTR.grind, { tag: 'grind', scale: 1.4, hitStop: 0 });
    I.grindTicks++; I.grindDmg += MTR.grind;
    fx.sparks(v2, v3.set(-fwdZ(), 0.8, fwdX()), { count: 22, speed: 34, spread: 0.9, size: 0.28, life: 0.45, color: 0xfff1b8, color2: 0xff8a30 });
    if (Math.floor(clock / 0.3) !== Math.floor((clock - dt) / 0.3)) { ctx.cue('pl.metal'); events.emit('cam.shake', { amount: 0.2, at: v2, distance: 0 }); }
  }
  /** trails, rotor wash, thrusters */
  function effects(dt: number): void {
    if (S.kickTrail > 0) {
      S.kickTrail -= dt;
      const second = rig.actT > 0.62;
      rig.point(second ? 'soleL' : 'soleR', v1); rig.point('chest', v2);
      v3.subVectors(v1, v2).multiplyScalar(0.15).add(v1);
      tfx.trail(v1, v3);
    }
    if (S.rotor && rig.sawReady && (rig.act === 'sawF' || rig.act === 'sawB' || rig.act === 'sawO')) {
      rig.point('saw', v1); v2.set(fwdX(), 0, fwdZ());
      tfx.trail(v1, v3.copy(v1).addScaledVector(v2, 5.5));
    }
    if (S.flying || (S.air > 0 && rig.act !== 'dive' && S.airT > 0.3)) {
      S.flyDust -= dt;
      const gy = D.groundY(pos.x, pos.z);
      if (S.flyDust <= 0 && S.air < 30 && S.flying) { S.flyDust = 0.25; fx.dust(v1.set(pos.x, gy + 0.3, pos.z), { radius: 16 - S.air * 0.3, count: 8, life: 0.8, color: 0xc9c0b1, height: 1.5 }); }
    }
    tfx.update(dt);
  }
  function sync(fists: boolean, W: MtWeapon): void {
    I.hp = Math.max(0, Math.round(S.hp)); I.max = MTR.hp; I.charge = S.life; I.fuel = S.fuel; I.flying = S.flying; I.air = Math.round(S.air * 10) / 10;
    I.grounded = S.air <= 0.05 && !S.flying; I.rotor = S.rotor; I.block = S.block; I.act = rig.act ?? ''; I.step = S.step;
    I.kickCd = S.kickCd; I.grabCd = S.grabCd; I.dashCd = S.dashCd; I.diving = S.diving; I.grinding = S.grinding; I.speed = Math.round(vel.length() * 10) / 10;
    I.weapon = W; I.weaponI = S.wI; I.weaponName = WNAME[W]; I.heat = S.overheat > 0 ? 1 : S.heat; I.beamT = S.beamT;
    I.cds.cannon = S.overheat; I.cds.salvo = S.cds.salvo; I.cds.hook = S.cds.hook; I.cds.mortar = S.cds.mortar; I.cds.beam = S.beamCd;
    // the HUD's key slots (ui/index.ts draws them)
    const sl = I.slots; sl.length = 0;
    const lightWord = S.rotor ? 'saw (hold: grind)' : ['hook punch', 'shield fist', 'knee'][S.step] + ` ${S.step + 1}/3`;
    sl.push({ a: 'fire', label: S.flying ? '-' : fists ? (S.block ? 'shield bash' : lightWord) : `gun: ${WNAME[W]}`, cd: 0, max: 0, hot: fists && !!rig.act });
    sl.push({ a: 'special', label: I.grounded ? (S.rotor ? 'overhead saw' : 'hammer') : 'DIVE KICK', cd: 0, max: 0, hot: rig.act === 'heavy' || S.diving });
    sl.push({ a: 'call', label: controls.device === 'pad' ? 'spin kick' : 'spin kick (G)', cd: S.kickCd, max: MTR.kick.cd, hot: rig.act === 'spinkick' });
    sl.push({ a: 'grab', label: 'grab', cd: S.grabCd, max: MTR.grab.cd, hot: rig.act === 'grab' });
    sl.push({ a: 'brace', label: S.flying ? 'sink' : 'block', cd: 0, max: 0, hot: S.block });
    sl.push({ a: 'hop', label: S.flying ? `climb ${Math.round(S.fuel * 100)}%` : I.grounded ? 'jump / fly' : 'fly', cd: 1 - S.fuel, max: 1, hot: S.flying });
    sl.push({ a: 'dash', label: 'dash', cd: S.dashCd, max: MTR.dash.cd, hot: S.dashT > 0 });
    sl.push({ a: 'form', label: S.rotor ? 'blades off' : 'rotor blades', cd: 0, max: 0, hot: S.rotor });
  }

  // ------------------------------------------------------------------ hurt
  function hurt(amount: number, at: THREE.Vector3): void {
    if (!on || amount <= 0 || cut.on) return;
    if (S.iT > 0) { I.dodges++; fx.glint(rig.point('chest', v1), { size: 8, color: 0xcfe6ff, intensity: 3, life: 0.2 }); return; }
    let k = MTR.hurtK;
    if (S.air > 12) k *= MTR.airK;
    if (S.block) {
      const a = Math.abs(wrap(Math.atan2(at.x - pos.x, at.z - pos.z) - rig.yaw));
      if (a <= MTR.block.arc * Math.PI / 180) {
        rig.point('shieldCentre', v1);
        fx.sparks(v1, v2.subVectors(at, v1).normalize(), { count: 40, speed: 24, spread: 1.2, size: 0.3, life: 0.6, color: 0xe8e0ff, color2: 0xa585ff });
        fx.glint(v1, { size: 12, color: 0xcfc4ff, intensity: 4, life: 0.2 });
        ctx.cue('pl.shell');
        I.blocked++;
        if (S.blockT <= MTR.block.perfect) {
          // perfect: nothing gets through; the attacker reels and the counter bash comes at once
          I.perfect++;
          let att: EmberLike | null = null, bd = 60;
          for (const e of D.embers) { if (!D.live(e)) continue; const d = Math.hypot(e.pos.x - at.x, e.pos.z - at.z); if (d < bd) { bd = d; att = e; } }
          if (att) { att.stun?.(MTR.counterStun); stunAt.set(att, clock + MTR.counterStun + MTR.stunGap); S.counterE = att; D.focusOn(att); }
          S.block = false; rig.stance('block', false); S.hitSet.clear(); lunge(); rig.play('bash', true); count(I.moves, 'counter');
          D.say('PERFECT BLOCK: counter bash', 1.2);
          return;
        }
        k *= MTR.block.k;
      }
    }
    const a = amount * k;
    S.hp = Math.max(0, S.hp - a);
    D.onHurt(a, at);
    if (a > 25) { rig.hurtK = 1; events.emit('cam.shake', { amount: 0.5, at, distance: 0 }); }
  }

  return {
    ready, rig,
    get present() { return rig.present; },
    get on() { return on; },
    get frozen() { return cut.on; },
    get root() { return rig.group; },
    chimTick(dt, canCall) {
      if (!rig.present) return;
      if (pending) { pending = false; startPlay(); return; }
      meterT = Math.min(1, meterT + dt / MTR.meterTime); meter = Math.min(1, meterT + meterD); I.meter = meter;
      if (meter >= 1) once('mtcall', `TITAN READY: ${D.key('form')} stands CHIMERA up as TITAN`, 3);
      if (controls.hit('form')) {
        if (meter >= 1 && canCall) startCut(); else { events.emit('ui', { kind: 'buzz' }); D.say(meter < 1 ? `TITAN ${Math.floor(meter * 100)}%: keep fighting as CHIMERA` : 'Let go of the pin first', 1.2); }
      }
    },
    dealt(amount, kind) {
      if (on) { if (kind === 'claw' || kind === 'crusher') I.dmgMelee += amount; else I.dmgBlaster += amount; return; }
      if (!cut.on) { meterD = Math.min(MTR.meterDamageMax, meterD + amount / MTR.meterDamage); meter = Math.min(1, meterT + meterD); I.meter = meter; }
    },
    request() { pending = true; meterT = 1; meter = 1; I.meter = 1; },
    cutTick, tick, hurt,
    sight(out) {
      if (MT_INFO.mode === 'fists' || S.flying) { rig.point('chest', out); return 'claw'; }
      const W = MT_WEAPONS[S.wI];
      if (W === 'cannon') rig.point('cannonMuzzle', out);
      else if (W === 'salvo') rig.point('tail4', out);
      else if (W === 'hook') rig.point('hookTip', out);
      else if (W === 'mortar') { rig.point('rotorHubL', out); out.y += 1.5; }
      else { rig.point('shieldCentre', out); }
      return MTR.wpn[W].kind;
    },
    objective() {
      const o = `TITAN  |  armour ${Math.ceil(S.hp)} / ${MTR.hp}  |  link ${Math.ceil(S.life * 100)}%  |  fuel ${Math.round(S.fuel * 100)}%`;
      const K = D.key;
      let h: string;
      if (S.flying) h = `Flying: ${K('hop')} climb, ${K('brace')} sink, ${K('special')} DIVE KICK onto it`;
      else if (MT_INFO.mode === 'fists') h = S.rotor ? `ROTOR BLADES: ${K('fire')} swing, hold ${K('fire')} on it to grind, ${K('special')} overhead saw, ${K('form')} blades back` : `Fists: mash ${K('fire')}, ${K('special')} hammer, ${K('grab')} grab + throw, ${controls.device === 'pad' ? K('call') : 'G / Enter'} spin kick, ${K('brace')} block (+${K('fire')} bash)`;
      else h = `Out of reach: ${K('fire')} ${WNAME[MT_WEAPONS[S.wI]]} (${K('next')} next blaster). ${K('dash')} dash in, ${K('hop')} jump / fly`;
      return [o, h];
    },
    end() {
      if (!on && !cut.on) return;
      on = false; cut.on = false; I.on = false; I.cut = false; I.splits++;
      rig.group.visible = false; rig.cancel(); rig.setRotor(false); rig.cut = -1;
      for (const n of ['block', 'saw', 'grind', 'cannon', 'hook', 'beam']) rig.stance(n, false);
      if (S.hook.id) { D.weapons.release(S.hook.id); S.hook.id = 0; }
      S.mortarQ.length = 0; shoves.length = 0; S.grabbed = null;
      tfx.reset();
      ctx.chimera.root.rotation.x = 0;
    },
    reset() {
      if (on || cut.on) this.end();
      I.splits = 0;
      meter = 0; meterT = 0; meterD = 0; I.meter = 0; pending = false; clock = 0;
      stunAt.clear(); downAt.clear(); taught.clear();
      for (const k of Object.keys(I.moves)) delete I.moves[k];
      for (const k of Object.keys(I.hits)) delete I.hits[k];
      I.calls = 0; I.starts = 0; I.kicks = 0; I.kick1Hits = 0; I.kick2Hits = 0; I.launches = 0; I.flights = 0; I.flightT = 0; I.dives = 0; I.diveHits = 0;
      I.dashes = 0; I.dodges = 0; I.jumps = 0; I.rotorToggles = 0; I.sawHits = 0; I.grindTicks = 0; I.grindDmg = 0; I.blocks = 0; I.blocked = 0; I.perfect = 0;
      I.counters = 0; I.grabs = 0; I.throws = 0; I.hookPulls = 0; I.hookYanks = 0; I.scuttlersPulled = 0; I.dmgMelee = 0; I.dmgBlaster = 0;
      I.staggers = 0; I.knockdowns = 0; I.whiffs = 0; I.broken = 0; I.fpTime = 0; I.skips = 0; I.kills = 0;
      for (const k of MT_WEAPONS) I.shots[k] = 0;
    },
  };
}
