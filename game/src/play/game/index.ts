/**
 * The level-1 loop (game + ui owner): phases start, approach, fight, call, build, chimera, strike, win, lose.
 * - Vehicle play: the player's machine with per-machine handling (accel, brake, turn radius, hop; Phoenix flies), the
 *   four AI machines (formation, standoff from the Ridgeback, fire in range, Behemoth digs, Phoenix repairs, Ladon
 *   hooks, Aspidochelone raises the shell on a slam), pooled projectiles (shots.ts), damage, disable and repair.
 * - R2: every ground machine is a capsule (bodies.ts); machines steer round each other, the Ridgeback and the
 *   level's solids, and a hard push-out after every move keeps bodies apart. The Phoenix flies over.
 * - R1: AI machines move near their start poses once LINK >= 80 % and the trench is dug; at the call every machine is
 *   boosted to its start pose (steering, no lerp through others), the consent keys turn by themselves, and the build
 *   starts when all five are parked (at most 5 s). Every build time comes from ctx.planInfo.
 * - R3: the build is live: hold J for covering fire from every gun module, K shell guard, the Ridgeback's attacks on
 *   the build wear CHIMERA's starting integrity (never below 200), 12 covering hits in a tell stagger it, Space taps.
 * createGame(ctx): GameLike. main.ts calls game.update(dt) once per fixed step.
 */
import * as THREE from 'three';
import { LEVEL, UNIT_ORDER, type EmberLike, type EmberTune, type WeaponKind, type GameLike, type GotoName, type LevelSolid, type MachineId, type MachineUnit, type Phase, type PlayCtx, type PlayState, type Site } from '../types';
import { ARMS, CHIMERA_ROW, DRUM, GRAPPLE, FIGHT, GRAVITY, HANDLING, HOP_COOLDOWN, KEY_NAMES, KID, KID_BOSS, kidKinds, kidWave, MOBILITY, RULES, SLOTS, SPECIAL, SPEED, TITAN, WEAPON } from './rules';
import { createMilMelee } from './milmelee';
import { createBoxTarget, createWeapons, emberTarget, WEAPON_SPECS, type FireOpts, type HookInfo, type WeaponHit, type WeaponTarget } from '../weapons';
import { botTick } from './bot';
import { bodyOf, bodySeg, fitBodies, rectDepth, segSeg, type Body } from './bodies';
import { INFO } from './info';
import { buildGrid, findPath } from './nav';
import { resolveAim } from '../input/aim';
import { CHIMERA_WEAPONS, MACHINE_WEAPONS, SIGHTS, STAND_WEAPONS } from '../ui/sights';
import { FORMS, MELEE, MIL_SWING } from '../machines/forms';
import { TEEN_SPOTS } from '../machines/whole';
import { keyName, type PromptAction } from '../ui/prompts';
import { GRAND_TITAN_URL, MODE, TEEN } from '../cast';
import { isKind, KINDS, type MonsterKind } from '../ember/kinds';
import { createGrandTitan, TITAN_FACE } from './titan';
import { createTitanFight } from './titanfight';
import type { TitanEvent } from '../grandtitan';
import { createTeenCut, SPLIT_LEN, SPLIT_SIDE } from '../combine/teencut';
import { CF_INFO, createChimFight } from './chimerafight';
import { createRobotFight, type RobotFight } from './robotfight';
import { createMilBrawl, type MilBrawl } from './milbrawl';
import { MIL_GUN_DAMAGE } from '../machines/milstyles';
import { FP, toggleFp } from '../fxcam/fpview';
import { createMilTitan, MT_INFO, type MilTitan } from './miltitan';

const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
const smooth = (u: number): number => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };

/** covering fire per gun module family (R3 a): seconds between shots, damage before the 60 % rule, projectile speed, lob */
const COVER: Record<string, { gap: number; damage: number; speed: number; lob: number }> = {
  'asp.gun': { gap: 0.55, damage: 11, speed: 120, lob: 0 },
  'beh.mortar': { gap: 0.9, damage: 12, speed: 60, lob: 16 },
  'phx.gun': { gap: 0.14, damage: 3, speed: 170, lob: 0 },
  'kit.mask': { gap: 0.2, damage: 4, speed: 150, lob: 0 },
  'kit.tail': { gap: 0.45, damage: 6, speed: 90, lob: 8 },
};
const COVER_DEFAULT = { gap: 0.5, damage: 6, speed: 120, lob: 0 };
/** fight integrator: the weapon each gun module family fires in the build (R5 looks; damage from COVER) */
const COVER_KIND: Record<string, WeaponKind> = { 'asp.gun': 'gunpod', 'beh.mortar': 'mortar', 'phx.gun': 'chin', 'kit.mask': 'autocannon', 'kit.tail': 'rocket' };
const BUILD_HIT = 25, BUILD_FLOOR = 200, STAGGER_HITS = 12;
/** the call drive: target time to park everyone, hard limit (R1 b: 5 s or less), boost top speed (m/s; 0.92 m a step) */
const CALL_PARK = 2.4, CALL_MAX = 4.9, CALL_TOP = 62;
/** integrator (R1): Enter to the first CHIMERA step stays under 16 s: the drive ends by R1_LIMIT - the played build */
const R1_LIMIT = 15.85;
/** fixer 2: the call needs the player's machine within this distance (m) of its start pose */
const CALL_FAR = 120;
/** fixer 2: footprint guard pad (m, per side): -0.04 lets two footprints touch up to 0.08 m deep (R2 allows 0.10);
 *  some start poses sit closer than 0.1 m apart, and a positive pad kept the last machine from ever parking */
const GUARD_PAD = -0.04;

export function createGame(ctx: PlayCtx): GameLike {
  const { input, events, machines, level, chimera, combine, hud, fxcam } = ctx;
  // horde owner (R15): several Embers. `ember` is the Ember the code below is working on right now: the player's focus
  // by default, rebound per AI unit (its target), per weapon hit (the one hit), for the cable (the hooked one) and for
  // CHIMERA's bite / strike. update() puts it back on the focus every tick.
  const horde = ctx.horde!, embers = horde.list, swarm = horde.swarm;
  let ember: EmberLike = ctx.ember;
  const live = (e: EmberLike): boolean => e.spawned !== false && e.state !== 'dead';
  /** round 2 (R6, R11): the unified action state and the aim (main.ts sets both before the factories) */
  const controls = ctx.controls!, aim = ctx.aim!;
  let chimeraWeapon = 0;
  const units = machines.units;
  const site: Site = { pos: new THREE.Vector3(0, 0, 0), yaw: 0 };
  const rng = ctx.rng.fork('game');
  const bodies = fitBodies(ctx);
  // round 4 integrator (TEEN): the bodies come from the DRAWN models' footprints (the teen vehicle at rest, the teen robot
  // standing) once known, not the module boxes (the tug drawn at x0.75 stopped 2-3 m short of other hulls). The vehicle
  // footprint is shrunk 4 % (wheel arches, mirrors); swapped each tick by form (teenBodies)
  const footBox = new THREE.Box3(), teenBody: Partial<Record<MachineId, { veh: Body | null; rob: Body | null }>> = {};
  function teenBodies(): void {
    if (!TEEN || !machines.footprint) return;
    for (const id of UNIT_ORDER) {
      const T = teenBody[id] ?? (teenBody[id] = { veh: null, rob: null });
      if (!T.veh && machines.footprint(id, 'vehicle', footBox)) { const c = footBox.getCenter(v0b), h = footBox.getSize(v1b).multiplyScalar(0.48); T.veh = bodyOf(id, c.x - h.x, c.x + h.x, c.z - h.z, c.z + h.z); }
      if (!T.rob && machines.footprint(id, 'robot', footBox)) T.rob = bodyOf(id, footBox.min.x, footBox.max.x, footBox.min.z, footBox.max.z);
      const b = standK(id) > 0.5 ? T.rob ?? T.veh : T.veh;
      if (b) Object.assign(bodies[id], b);
    }
  }
  const v0b = new THREE.Vector3(), v1b = new THREE.Vector3();
  (globalThis as unknown as { __bodies?: unknown }).__bodies = bodies; // tests
  let phase: Phase = 'start', time = 0, phaseTime = 0, active: MachineId = 'KITSUNE', link = 0, botOn = false, paused = false;
  let winCard = false;
  const winLines: string[] = ['', '', '', ''];
  let result: 'none' | 'win' | 'lose' = 'none', linkFull = false, damageTaken = 0, winTime = 0, muted = false;
  let checkpoint: GotoName = 'fight', strikeAt = 0, struck = false, pulses = 0, biteDone = false, keysTurned = 0, shellT = 0;
  let callStartT = 0, tellCancelled = false, skipArmed = false;
  const ck = { link: 0, trench: [false, false, false, false] };
  const fireCd: Record<MachineId, number> = { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 };
  /** R17 (TEEN): seconds each machine has been down (it gets back up by itself at KID.reviveS) */
  const downT: Record<MachineId, number> = { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 };
  /** R17: a wave to restart at after "Try again" (0 = the URL's wave) */
  let waveOverride = 0;
  const hopV: Record<MachineId, number> = { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 };
  const hopCd: Record<MachineId, number> = { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 };
  const coverCd: Record<string, number> = {};
  /** fixer 29 Nov: AI stuck detector. Every 2 s an AI unit that made under 2 m of progress while its goal is more than
   *  12 m away plans an A* route round the solids (nav.ts) and follows it (the Behemoth wedged in a barrier pocket after
   *  goto('fight') / a retry and never dug). Paths are planned only on a stuck event, never per frame. */
  const aiNav: Record<MachineId, { t: number; x: number; z: number; path: number[] | null; wp: number; age: number }> = {
    KITSUNE: { t: 0, x: 0, z: 0, path: null, wp: 0, age: 0 }, BEHEMOTH: { t: 0, x: 0, z: 0, path: null, wp: 0, age: 0 },
    LADON: { t: 0, x: 0, z: 0, path: null, wp: 0, age: 0 }, PHOENIX: { t: 0, x: 0, z: 0, path: null, wp: 0, age: 0 },
    ASPIDOCHELONE: { t: 0, x: 0, z: 0, path: null, wp: 0, age: 0 },
  };
  function aiRoute(u: MachineUnit, goalV: THREE.Vector3, dt: number): void {
    const n = aiNav[u.id], p = u.root.position;
    if (flying(u.id)) { n.path = null; return; }
    const far = Math.hypot(goalV.x - p.x, goalV.z - p.z);
    n.t += dt;
    if (n.t >= 2) {
      const moved = Math.hypot(p.x - n.x, p.z - n.z);
      if (!n.path && moved < 2 && far > 12) {
        buildGrid(level, bodies[u.id].r + 0.8, (sd) => !blocks(sd));
        n.path = findPath(p.x, p.z, goalV.x, goalV.z); n.wp = 0; n.age = 0;
      }
      n.t = 0; n.x = p.x; n.z = p.z;
    }
    if (!n.path) return;
    n.age += dt;
    while (n.wp < n.path.length / 2 - 1 && Math.hypot(n.path[n.wp * 2] - p.x, n.path[n.wp * 2 + 1] - p.z) < 4) n.wp++;
    const last = n.wp >= n.path.length / 2 - 1;
    // the route ends when the last waypoint is near, the real goal moved far from it, or after 25 s
    const ex = n.path[n.path.length - 2], ez = n.path[n.path.length - 1];
    if ((last && Math.hypot(ex - p.x, ez - p.z) < 5) || Math.hypot(ex - goalV.x, ez - goalV.z) > 20 || n.age > 25) { n.path = null; return; }
    goalV.set(n.path[n.wp * 2], 0, n.path[n.wp * 2 + 1]);
  }
  const call: Record<MachineId, { to: THREE.Vector3; toYaw: number; parked: boolean; prep: THREE.Vector3; path: number[]; wp: number }> = {} as never;
  for (const id of UNIT_ORDER) call[id] = { to: new THREE.Vector3(), toYaw: 0, parked: false, prep: new THREE.Vector3(), path: [], wp: 0 };
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), goal = new THREE.Vector3();
  const a1 = new THREE.Vector3(), b1 = new THREE.Vector3(), a2 = new THREE.Vector3(), b2 = new THREE.Vector3(), o1 = new THREE.Vector3(), o2 = new THREE.Vector3();
  const near: LevelSolid[] = [];
  const wagonSolids: LevelSolid[] = [];

  // ------------------------------------------------------------------ weapons (fight integrator 29 Nov: R5, R7, R14)
  // Every shot of the vehicle phase, the build's covering fire and CHIMERA's guns go through src/play/weapons: real
  // muzzle, the player's sight (ctx.aim) or the AI's own aim with lead and misses. Damage, LINK, heat, core and footing
  // come from its hit results (what was hit: core, plate, body, ground).
  const emberTs = embers.map((e) => emberTarget(e, e.targetId ?? 'ridgeback'));
  const byTarget: Record<string, EmberLike> = {};
  embers.forEach((e, i) => { byTarget[emberTs[i].id] = e; });
  const tgtOf = (e: EmberLike): WeaponTarget => emberTs[e.slot ?? 0];
  // wrecks are solid cover: they stop shots (no wounds) and the game ignores hits on them
  const wreckFrames = horde.wrecks.map(() => new THREE.Object3D());
  const wreckTs = horde.wrecks.map((w, i) => {
    const t = createBoxTarget({ id: `wreck${i}`, frame: wreckFrames[i], size: [12, 9, 34], plateAbove: 99, alive: () => w.on });
    return Object.assign(t, { solid: true }) as WeaponTarget;
  });
  const allTargets: WeaponTarget[] = [...emberTs, ...wreckTs];
  const weapons = createWeapons({
    scene: ctx.scene, groundY: (x, z) => level.groundY(x, z), targets: allTargets, fx: ctx.fx, events, listener: ctx.camera,
    seed: `weapons:${ctx.flags.get('seed') ?? 'rubble-slope'}`, onHit: (h) => onWeaponHit(h),
  });
  (ctx as unknown as { weapons: typeof weapons }).weapons = weapons;
  const COVER_OWNER: Record<string, string> = {}, COVER_UNIT: Record<string, MachineId> = {};
  for (const id of UNIT_ORDER) { COVER_OWNER[id] = `cover:${id}`; COVER_UNIT[`cover:${id}`] = id; }
  const aimIn: { point: THREE.Vector3 | null; dir: THREE.Vector3 | null } = { point: null, dir: null };
  const fo: FireOpts = {};
  /** the shared fire options, cleared (no allocation per shot) */
  function fo0(): FireOpts {
    fo.lock = null; fo.anchor = undefined; fo.rack = undefined; fo.up = undefined; fo.damage = undefined; fo.spread = undefined;
    fo.scale = undefined; fo.reach = undefined; fo.hold = undefined; fo.hitStop = undefined;
    return fo;
  }
  const m0 = new THREE.Vector3(), m1 = new THREE.Vector3(), aimPt = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0), hookAnchorV = new THREE.Vector3();
  const lastFire: Record<MachineId, number> = { KITSUNE: -9, BEHEMOTH: -9, LADON: -9, PHOENIX: -9, ASPIDOCHELONE: -9 };
  const repairT: Record<MachineId, number> = { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 };
  const digT: Record<MachineId, number> = { KITSUNE: 0, BEHEMOTH: 0, LADON: 0, PHOENIX: 0, ASPIDOCHELONE: 0 };
  let aspCannonCd = 0, drumCd = 0;
  let chimGun = 0, strikeCd = 0, heldT = 0;
  /** horde: the Ember CHIMERA has in its jaw, and the one the strike is going into; CHIMERA's link charge lasts this long (s) */
  let heldE: EmberLike | null = null, strikeE: EmberLike | null = null;
  const CHARGE_S = 80;
  const POD_KEYS = ['asp.gun#0', 'asp.gun#1'], MORTAR_KEYS = ['beh.mortar#0', 'beh.mortar#1'];
  /** R12: the hook and the tow (one cable: Ladon's) */
  const tow = { on: false, id: 0, L0: 0, tension: 0, footing: 1, over: 0, braced: false, stretch: 0, flying: 0, ember: null as EmberLike | null };
  const hookOut: HookInfo = { state: 'flying', point: new THREE.Vector3(), anchor: new THREE.Vector3(), length: 0, target: null, what: 'nothing' };
  const prevEmberPos = new THREE.Vector3();
  /** teach each move once per run, with one short line that says WHY (R8) */
  const taught: Record<string, boolean> = {};
  function teach(key: string, text: string, sec = 3.4): void { if (taught[key]) return; taught[key] = true; if (H.wave <= 1) say(text, sec); }
  /** R17 (TEEN): the old one-line messages and lessons are off (too much to read); the kid HUD shows a few tutorial
   *  cards instead (kidTip), each once per page load */
  function say(text: string, sec?: number): void { if (!TEEN || text === '') hud.message(text, sec); }
  const tipped: Record<string, boolean> = {};
  const KID_TIPS: Record<string, [string, PromptAction]> = {
    move: ['Drive to the monster!', 'move'],
    fire: ['Press FIRE to shoot it!', 'fire'],
    power: ['POWER does a super move!', 'special'],
    open: ['It is glowing: hit it now!', 'fire'],
    stand: ['STAND UP to punch it!', 'form'],
    punch: ['Mash PUNCH!', 'fire'],
    dash: ['DASH to dodge!', 'grab'], // round 5 integrator: DASH is F / X in every form
    switch: ['SWITCH to drive a friend!', 'switch'],
    teamup: ['Team up into one giant robot!', 'call'],
    chim: ['WHIP it with your tail!', 'fire'],
    whipgrab: ['Too far? WHIP grabs it!', 'fire'],
    claw: ['Mash to CLAW!', 'fire'],
    guard: ['GUARD blocks big hits!', 'brace'],
    titan: ['Become the GRAND TITAN!', 'call'],
    titanbar: ['Fill TITAN POWER for the GRAND TITAN!', 'fire'],
    titanplay: ['Mash PUNCH!', 'fire'], // R21: hand to hand first (game/titanfight.ts)
    titanfly: ['Hold JUMP to fly!', 'hop'],
    titanweapon: ['WEAPON changes your power', 'switch'],
  };
  let tipGap = 0;
  function kidTip(key: string): void {
    // round 5 integrator: "Mash to CLAW!" is shown the moment it applies (the hold lasts 3.6 s), even over another card's gap
    if (!TEEN || tipped[key] || (tipGap > 0 && key !== 'claw') || cut.on || !hud.tip) return;
    tipped[key] = true; tipGap = 4.2;
    const [t, a] = KID_TIPS[key];
    hud.tip(t, a, 3.6);
  }
  function anchorOf(u: MachineUnit, name: string, out: THREE.Vector3): THREE.Vector3 {
    if (!(machines.anchor && machines.anchor(u.id, name, out))) u.muzzle(out);
    return out;
  }
  const hookAnchorFn = (): THREE.Vector3 => anchorOf(units.LADON, 'hook', hookAnchorV);
  /** tests: window.__gameInfo (INFO: callDrive, enterToChimera, buildIntegrity, staggers, coverHits ...) */
  (globalThis as unknown as { __gameInfo?: typeof INFO }).__gameInfo = INFO;
  if (ctx.flags.get('nochimera') === '1') INFO.noChimera = true;

  const st: PlayState = {
    phase, time: 0, phaseTime: 0, active, hp: { KITSUNE: 100, BEHEMOTH: 100, LADON: 100, PHOENIX: 100, ASPIDOCHELONE: 100 },
    disabled: [], link: 0, trench: 0,
    ember: { state: ember.state, heat: 0, coreOpen: 0, mode: 'hunt', pos: [0, 0, 0] },
    chimera: { integrity: chimera.integrity, active: false }, combine: { progress: 0, perfects: 0 },
    prompt: '', result: 'none', stats: { time: 0, perfects: 0, damageTaken: 0 }, bot: false, paused: false,
    horde: { wave: 1, cleared: 0, kills: 0, alive: 1, queue: 0, breather: 0, best: 0, scuttlers: 0, charge: 0, splits: 0 },
  };

  function setPhase(p: Phase): void {
    const prev = phase;
    phase = p; phaseTime = 0;
    events.emit('phase', { phase: p, prev });
  }
  const flying = (id: MachineId): boolean => id === 'PHOENIX' && phxAlt > 4 && (phase !== 'call' || units.PHOENIX.root.position.y - level.groundY(units.PHOENIX.root.position.x, units.PHOENIX.root.position.z) > 4);
  /** R13: the Phoenix's flight height eases down to the ground when it stands and back up when it flies again */
  let phxAlt: number = RULES.phoenixAlt;

  // ------------------------------------------------------------------ R16 transformation cutscene (TEEN cast)
  // "It's more of a cutscene while the game stands still": while `cut.on` the game advances ONLY the cutscene (the
  // combine on its fast clock, CHIMERA's idle in the hero pose, the Grand Titan's transform); Embers, projectiles, the
  // horde clock, timers, AI and the player's control stand still, and nobody takes or deals damage. A press (call or
  // hop) skips to the end state. main.ts reads game.frozen to skip the slow-mo and hit-stop.
  const cut = { on: false, kind: 'chimera' as 'chimera' | 'titan' | 'split', t: 0, stage: 'build' as 'build' | 'hero', heroT: 0 };
  /** hero pose hold after the build (s), presses ignored for the first CUT_SKIP_AFTER s, the titan cutscene length (s) */
  const CUT_HERO = 1.5, CUT_SKIP_AFTER = 0.25, TITAN_LEN = 5.4;
  /** round 3: the titan cutscene's beats (s): CHIMERA rears and flashes, the five colours burst, the giant swaps in
   *  under the flash and rises, the hero pose and its name card */
  const TCUT = { burst: 1.2, swap: 2.2, hero: 4.4 } as const;
  /** Embers standing in the build area are hidden for the cutscene (and while they dive away after it) */
  const hiddenE: EmberLike[] = [];
  /** the Grand Titan hook (titan.ts): TEEN only; inert while assets/play/teen/grand-titan.glb is missing */
  const titan = TEEN ? createGrandTitan(ctx, ctx.flags.get('titanurl') ?? GRAND_TITAN_URL) : null;
  let titanOn = false;
  /** round 4 (TEEN): the simple combine and split made of the real teen models (combine/teencut.ts); the beast forms
   *  facing the camera, which looks east over the harbour (the same frame as the titan cutscene) */
  const teenCut = TEEN ? createTeenCut(ctx, chimera) : null;
  const beastSite: Site = { pos: new THREE.Vector3(), yaw: TITAN_FACE.yaw };
  /** the split cutscene: was it broken, and where the five land (world, per machine) */
  const splitCut = { broken: false, fromTitan: false, to: {} as Record<MachineId, { pos: THREE.Vector3; yaw: number }> };
  for (const id of UNIT_ORDER) splitCut.to[id] = { pos: new THREE.Vector3(), yaw: 0 };
  /** round 4: CHIMERA carries over into the next wave (once per team-up) instead of splitting when a wave is won */
  let chimCarry = 0, wonCall: '' | 'stay' | 'split' = '';
  void titan?.ready.then((ok) => { INFO.titan.present = ok; });
  /** round 3: the titan stage. tmeter: the second meter (fills as CHIMERA fights, keeps its progress between calls) */
  let tmeter = 0;
  const TT = { hp: TITAN.hp as number, power: 0, fin: 0, punchI: 0, turnT: 0, splitT: -1, at: new THREE.Vector3(), yaw: 0, fx: 0, fought: false };
  /** tests and stills: the titan stage's state and the giant (window.__titan) */
  (globalThis as unknown as { __titan?: unknown }).__titan = { TT, get titan() { return titan; }, fill() { tmeter = 1; INFO.titan.meter = 1; }, set(k: number) { tmeter = k; INFO.titan.meter = k; }, split(broken = false) { requestSplit(broken); } };
  // round 5 integrator (TEEN): play starts only once every model is in (machines, the teen CHIMERA, the Grand Titan).
  // A quick start used to TEAM UP before chimera-teen.glb was adopted: the code-built kit stood in for CHIMERA, it has no
  // teen moves (chimera.moves undefined), so the whip did nothing and the beast walked into the monster for good.
  // R22 (cast=mil): the same gate for the military cast: the machine models and CHIMERA's (machines.modelsReady waits
  // for both) before the start card lets play begin or a call can start (INFO.loading; the start card says Loading...)
  let teenLoaded = false;
  INFO.kidLoading = TEEN;
  const gateDone = (): void => { teenLoaded = true; INFO.kidLoading = false; INFO.loading = false; };
  if (TEEN) Promise.all([machines.modelsReady, chimera.root.userData.modelReady, titan ? titan.ready : true]).then(gateDone, gateDone);
  // (cast=mil: the gate is set up below, after TITAN (mt) is made: machines.modelsReady then also waits for its model)
  if (titan) {
    titan.gt.on('hit', (e) => titanHit(e));
    titan.gt.on('fire', (e) => titanBolt(e));
    titan.gt.on('footfall', (e) => titanStep(e.at));
    titan.gt.on('guard', (e) => { if (e.on && titanOn) { titan.gt.point('shieldFace', v3); ctx.fx.glint(v3, { size: 8, color: 0xcfc4ff, intensity: 3, life: 0.25 }); ctx.fx.ring(v3, { radius: 9, color: 0xa585ff, life: 0.45, intensity: 2.2 }); ctx.cue('pl.shell'); } });
  }
  /** R16 (TEEN): a machine mid form change (vehicle <-> standing, about 1 s) takes no damage */
  function formChanging(id: MachineId): boolean {
    const busy = machines.formBusy?.(id) ?? 0, k = machines.formK?.(id) ?? 0;
    return busy > 0 || (k > 0.001 && k < 0.999);
  }

  // ------------------------------------------------------------------ damage
  function damageUnit(u: MachineUnit, amount: number, at: THREE.Vector3): void {
    if (u.disabled || !u.inVehicle || amount <= 0) return;
    // R16: nobody takes damage in a cutscene; TEEN: a machine mid form change (about 1 s) shrugs hits off
    if (cut.on) return;
    if (TEEN && formChanging(u.id)) { INFO.formSaves++; return; }
    // R19 (cast=mil): a standing machine mid-dash slips the hit
    if (!TEEN && mob[u.id].iT > 0) { INFO.mob.dodges++; events.emit('machine.dash', { id: u.id, at: u.root.position, dx: mob[u.id].dx, dz: mob[u.id].dz, dodged: true }); return; }
    if (INFO.hop[u.id] >= RULES.dodgeHeight) return; // hopped clear
    const asp = units.ASPIDOCHELONE;
    if (shellT > 0 && !asp.disabled && u.root.position.distanceTo(asp.root.position) <= SPECIAL.shellRange) amount *= 0.5;
    if (standK(u.id) > 0.5) amount *= STAND.armour; // R13: the standing form is tougher
    if (rf) { amount = rf.hurt(u, amount, at); if (amount <= 0) return; } // R19: dash / roll dodges, GUARD, armour
    if (brawl) { amount = brawl.hurt(u, amount, at); if (amount <= 0) return; } // R22 (mil): block, invulnerable moves, armour
    if (TEEN) amount *= KID.hurtK; // R17: forgiving
    u.hp = Math.max(0, u.hp - amount);
    damageTaken += amount;
    INFO.hurtAge = 0; INFO.hurtAmount = amount;
    events.emit('damage', { to: u.id, at, amount, hp: u.hp });
    if (u.hp <= 0) {
      u.disabled = true; u.speed = 0;
      events.emit('disabled', { id: u.id, at: u.root.position });
      say(`${u.id} disabled: Phoenix can repair it (switch to it, then special)`, 2.5);
      downT[u.id] = 0;
    }
  }
  function areaDamage(at: THREE.Vector3, radius: number, amount: number): void {
    if (cut.on) return; // R16: the world stands still
    if (phase === 'build') { buildAttack(at); return; }
    if (amount <= 0) return;
    if (phase === 'approach' || phase === 'fight' || phase === 'call') {
      for (const id of UNIT_ORDER) {
        const u = units[id];
        if (flying(id)) continue;
        const d = Math.hypot(u.root.position.x - at.x, u.root.position.z - at.z);
        // horde owner: a wreck between the blast and the machine is cover
        if (d <= radius) {
          damageUnit(u, behindWreck(at, u.root.position) ? amount * 0.35 : amount, at);
          // round 3 (TEEN): a machine mid form change is not shoved either (it shrugs the whole hit off)
          if (TEEN && formChanging(id)) continue;
          // R13: the blast throws a machine back; a standing one plants its feet and goes a third as far
          const k = (1 - d / Math.max(1, radius)) * STAND.throwV * (standK(id) > 0.5 ? STAND.throwK : 1) * (rf ? rf.shoveK(id) : 1) / Math.max(1, d);
          kb[id].x += (u.root.position.x - at.x) * k; kb[id].z += (u.root.position.z - at.z) * k;
        }
      }
    } else if ((phase === 'chimera' || phase === 'strike') && chimera.active) {
      // chimera owner (R9): it fights CHIMERA as an equal (x vsChimera); guard and brace halve; unbraced = knock-back
      const d = Math.hypot(chimera.pos.x - at.x, chimera.pos.z - at.z);
      if (d <= radius + (titanOn || mt?.on ? 11 : 8)) hurtChimera(amount * (TEEN ? KID.vsChimera : GRAPPLE.vsChimera), at, true);
    }
  }
  /** a wreck lies across the line from a to b (cover) */
  function behindWreck(a: THREE.Vector3, b: THREE.Vector3): boolean {
    for (const w of horde.wrecks) {
      if (!w.on) continue;
      const fx = Math.sin(w.yaw), fz = Math.cos(w.yaw);
      const d = segSeg(a.x, a.z, b.x, b.z, w.x - fx * 15, w.z - fz * 15, w.x + fx * 15, w.z + fz * 15, o1, o2);
      if (d < 5.5 && Math.hypot(b.x - o1.x, b.z - o1.z) > 2) return true;
    }
    return false;
  }
  /** R3 c: a Ridgeback attack on the build site takes up to 25 from CHIMERA's starting integrity (never below 200) */
  function buildAttack(at: THREE.Vector3): void {
    if (tellCancelled || TEEN) return; // R16: no build integrity loss (the build is a cutscene)
    if (Math.hypot(at.x - site.pos.x, at.z - site.pos.z) > ctx.planInfo.site.radius + 24) return;
    const a = Math.min(BUILD_HIT * (INFO.guardT > 0 ? 0.5 : 1), INFO.buildIntegrity - BUILD_FLOOR);
    if (a <= 0) return;
    INFO.buildIntegrity -= a;
    damageTaken += a;
    INFO.hurtAge = 0; INFO.hurtAmount = a;
    events.emit('damage', { to: 'CHIMERA', at, amount: a, hp: INFO.buildIntegrity });
  }
  events.on('ember.breach', (e) => { if (!braceCounter(e.at, e.radius, e.damage, e.slot)) areaDamage(e.at, e.radius, e.damage); if (phase === 'approach') setPhase('fight'); });
  events.on('ember.slam', (e) => { if (!braceCounter(e.at, e.radius, e.damage, e.slot)) areaDamage(e.at, e.radius, e.damage); });
  events.on('ember.tell', (e) => {
    INFO.tellKind = e.kind; INFO.tellLeft = e.seconds;
    INFO.tellHits = 0; tellCancelled = false;
    // AI Aspidochelone raises the shell when a slam is coming and allies are near it
    if (e.kind === 'slam' && (phase === 'fight' || phase === 'approach') && active !== 'ASPIDOCHELONE') {
      const asp = units.ASPIDOCHELONE;
      if (!asp.disabled && asp.specialCd <= 0 && Math.hypot(asp.root.position.x - e.at.x, asp.root.position.z - e.at.z) < 60) special(asp);
    }
  });
  events.on('combine.tap', (e) => { INFO.tapResult = e.perfect ? 1 : -1; INFO.tapAge = 0; if (e.perfect) INFO.perfectT = 2; });

  // ------------------------------------------------------------------ weapons
  /** R8: the core takes damage only while it is open (breach, slam, a taut hook, a stagger or trip, toppled) */
  const towHeld = (): boolean => tow.on && tow.ember === ember && tow.tension >= FIGHT.slackAt;
  function coreOpenNow(): boolean { return ember.coreOpen > 0 || (ember.toppled ?? 0) > 0 || (ember.staggered ?? 0) > 0 || towHeld(); }
  function dealToEmber(from: MachineId | 'CHIMERA', amount: number, at: THREE.Vector3, what: string = 'body', kind = ''): void {
    if (ember.state === 'dead' || amount <= 0 || cut.on) return;
    const open = coreOpenNow();
    ember.hit(amount, at, from);
    events.emit('hit', { from, at, amount, core: open && what === 'core' });
    const fightPh = phase === 'approach' || phase === 'fight' || phase === 'call';
    // horde: LINK empties at the call and fills again from damage, also while CHIMERA fights (at half rate)
    const LD = TEEN ? KID.linkDamage : RULES.linkDamage;
    if (titanOn) tfight?.dealt(amount, kind); // R21: the titan's damage split, melee vs blaster
    if (mt && from === 'CHIMERA' && phase === 'chimera') mt.dealt(amount, kind); // R21 (cast=mil): the TITAN meter / its damage split
    // round 3 (TEEN): as CHIMERA the damage fills the GRAND TITAN meter instead; as the titan, the finisher meter
    if (phase === 'chimera' && TEEN && titan?.present) { if (titanOn) TT.fin = Math.min(1, TT.fin + amount / TITAN.finDamage); else tmeter = Math.min(1, tmeter + amount / KID.titanDamage); }
    else if (phase === 'chimera') link = Math.min(1, link + (amount / LD) * 0.5);
    if (fightPh) {
      link = Math.min(1, link + (amount / LD) * (open ? 2 : 1));
      if (link >= 1 && !linkFull) {
        linkFull = true; events.emit('link.full', { link }); events.emit('ui', { kind: 'ready' });
        teach('link', 'LINK full: CHIMERA is ready when the trench is dug. Calling it is your choice: the squad can finish it too', 4);
        kidTip('teamup');
      }
      if (link >= ck.link + 0.25) ck.link = Math.floor(link * 4) / 4;
    }
    if (from !== 'CHIMERA') INFO.squadFlash[from] = 0.3;
    let coreDmg = 0;
    if (TEEN && (fightPh || phase === 'chimera' || phase === 'strike')) {
      // R17: the monster can always be hurt; the glowing weak spot does more, and an open core more again
      coreDmg = amount * (KID.share[what] ?? KID.share.body) * (open ? KID.openBonus : 1) * (from === 'CHIMERA' ? KID.chimera * (titanOn ? KID.titanCore : 1) : 1);
      damageCore(coreDmg);
    } else if (open && (fightPh || phase === 'chimera' || phase === 'strike')) {
      coreDmg = amount * (FIGHT.coreShare[what] ?? FIGHT.coreShare.body);
      if (!(ember.coreOpen > 0) && !((ember.toppled ?? 0) > 0) && !((ember.staggered ?? 0) > 0)) coreDmg *= FIGHT.hookShare;
      if (from === 'CHIMERA') coreDmg *= FIGHT.chimeraShare;
      damageCore(coreDmg);
    }
    hud.damageNumber?.(at, coreDmg > 0 ? coreDmg : amount, coreDmg > 0 ? from : `${from === 'CHIMERA' ? 'CHIMERA' : from}:shut`);
    if (tow.on && tow.ember === ember) tow.footing -= amount * FIGHT.footFire + (kind === 'ram' ? FIGHT.footRam : 0);
    // R14: heavy hits make it flinch toward the hit side
    if (amount >= 12 && ember.flinch) {
      const c = Math.cos(ember.yaw), sn = Math.sin(ember.yaw);
      const lx = (at.x - ember.pos.x) * c - (at.z - ember.pos.z) * sn;
      ember.flinch(lx >= 0 ? 1 : -1, Math.min(1, amount / 40));
    }
  }
  function damageCore(d: number): void {
    if (d <= 0 || ember.state === 'dead') return;
    ember.coreHp = Math.max(0, (ember.coreHp ?? FIGHT.coreMax) - d);
    if (ember.coreHp <= 0) emberDown();
  }
  /** the core is empty: it dies, whatever killed it (R8). Horde: a kill, not the end */
  function emberDown(): void {
    if (ember.state === 'dead') return;
    if (tow.on && tow.ember === ember) { weapons.release(tow.id); tow.on = false; }
    if (phase === 'strike') return; // the strike's own beat kills it
    ember.kill();
    onKill(ember);
  }
  function onWeaponHit(h: WeaponHit): void {
    // horde owner: the Ridgeback's thrown slag lands on the squad; every other impact kills Scuttlers near it
    if (h.owner === 'EMBER') { if (h.what !== 'body' && h.what !== 'core' && h.what !== 'plate') areaDamage(h.at, Math.max(10, h.radius), h.damage); return; }
    // (a shot that struck an Ember's body only kills a crawler with its blast)
    if (swarm.alive > 0 && (h.explosive || !h.target)) swarm.blast(h.at, Math.max(1.2, h.radius * 0.9));
    const cu = COVER_UNIT[h.owner];
    const hitE = h.target ? byTarget[h.target] : undefined;
    if (cu) { ember = hitE ?? focusE(); coverHit(h, cu); return; }
    if (h.kind === 'claw' || h.kind === 'crusher') { clawHit.e = hitE ?? null; clawHit.at.copy(h.at); }
    if (!hitE || h.damage <= 0) return;
    ember = hitE;
    // R13 / R14: a torn-off plate leaves a raw patch: hits on the spine there count as flesh, and harder
    let what = h.what, dmg = h.damage;
    if (what === 'plate' && (hitE.torn ?? 0) > 0) { what = 'body'; dmg *= 2.6 * (1 + 0.15 * (hitE.torn ?? 0)); }
    dealToEmber(h.owner as MachineId | 'CHIMERA', dmg, h.at, what, h.kind);
    ember = focusE();
  }
  /** covering fire (R3 a): counts as in the fight at 60 % (doubled for 2 s after a Perfect tap), adds heat; shells
   *  that land on the bulge of a tell count toward the stagger */
  function coverHit(h: WeaponHit, unit: MachineId): void {
    const onBody = !!h.target && byTarget[h.target] === ember && h.damage > 0;
    const nearTell = ember.state === 'tell' && (h.what === 'ground' || h.what === 'nothing') && Math.hypot(h.at.x - ember.target.x, h.at.z - ember.target.z) < 10 + h.radius;
    if (!onBody && !nearTell) return;
    const dmg = onBody ? h.damage : WEAPON_SPECS[h.kind].damage * 0.5;
    ember.hit(dmg, h.at, unit);
    events.emit('hit', { from: unit, at: h.at, amount: dmg, core: false });
    hud.damageNumber?.(h.at, dmg, unit);
    INFO.coverHits++;
    if (ember.state === 'tell' || ember.state === 'slam') {
      INFO.tellHits++;
      if (INFO.tellHits >= STAGGER_HITS && !tellCancelled) {
        tellCancelled = true; INFO.staggers++;
        const did = ember.stagger ? ember.stagger() : false;
        if (!did && !ember.stagger) events.emit('ember.stagger', { at: ember.pos, hits: INFO.tellHits });
        say('STAGGERED', 1.2);
      }
    }
  }
  const ownerOf = (key: string): MachineId => (machines.modules[key]?.unit ?? 'KITSUNE');

  /** pull a machine's trigger at a world point (player: the sight; AI: its own aim). One source for every machine. */
  function pull(u: MachineUnit, point: THREE.Vector3, spread: number | undefined): boolean {
    if (u.disabled || !u.inVehicle || fireCd[u.id] > 0) return false;
    if (standK(u.id) > 0) return altPull(u, point, spread, 0.7);
    const A = ARMS[u.id];
    fireCd[u.id] = A.gap;
    u.muzzle(m0);
    aimIn.point = point; aimIn.dir = null;
    const o = fo0(); o.damage = A.damage; o.spread = spread;
    switch (u.id) {
      case 'BEHEMOTH': {
        // the two stack mortars, side by side
        const c = Math.cos(u.yaw), sn = Math.sin(u.yaw);
        // round 3: the teen dump truck's two exhaust stacks sit 0.96 m apart (whole.ts TEEN_SPOTS)
        const pr = TEEN && machines.wholeShown?.('BEHEMOTH') ? TEEN_SPOTS.BEHEMOTH.pair ?? 0.9 : 0.9;
        for (let i = -1; i <= 1; i += 2) { m1.set(m0.x + c * pr * i, m0.y, m0.z - sn * pr * i); weapons.fire('mortar', m1, aimIn, u.id, o); }
        break;
      }
      case 'LADON': {
        anchorOf(u, 'jaw', m0);
        if (TEEN) {
          // R17: Ladon's FIRE is the thrown block (big, slow, easy to see; splash) instead of the 10 m crusher
          const AL = MELEE.LADON.alt;
          fireCd[u.id] = AL.gap; o.damage = AL.damage; o.spread = undefined;
          weapons.fire('rubble', m0, aimIn, u.id, o);
          break;
        }
        m1.subVectors(point, m0); if (m1.lengthSq() < 1e-6) m1.set(Math.sin(u.yaw), 0, Math.cos(u.yaw)); m1.normalize();
        o.reach = 10; o.spread = undefined;
        weapons.fire('crusher', m0, m1, u.id, o);
        break;
      }
      case 'ASPIDOCHELONE': {
        // the bow cannon when it is loaded, drums lobbed in between
        if (aspCannonCd <= 0) { aspCannonCd = A.gap; weapons.fire('bowcannon', m0, aimIn, u.id, o); }
        else if (drumCd <= 0) { drumCd = DRUM.gap; o.damage = DRUM.damage; m1.copy(m0); m1.y += 1.2; weapons.fire('drum', m1, aimIn, u.id, o); }
        else { fireCd[u.id] = 0.05; return false; }
        fireCd[u.id] = 0.3;
        break;
      }
      default: weapons.fire(A.fire, m0, aimIn, u.id, o);
    }
    lastFire[u.id] = time;
    events.emit('fire', { from: u.id, at: m0, to: point, power: WEAPON[u.id].power });
    return true;
  }
  /** the AI's own aim: the body, led by its velocity for the flight time, with a miss that grows with range (R7, R11) */
  function aiAim(u: MachineUnit, speed: number, out: THREE.Vector3): THREE.Vector3 {
    ember.aimPoint(out);
    const d = u.root.position.distanceTo(out);
    if (speed > 0) out.addScaledVector(aim.targetVel, Math.min(6, d / speed));
    const miss = FIGHT.aiMiss0 + d * FIGHT.aiMissPerM;
    out.x += rng.gauss() * miss; out.y += rng.gauss() * miss * 0.5; out.z += rng.gauss() * miss;
    return out;
  }
  function tryFire(u: MachineUnit): void {
    if (u.disabled || fireCd[u.id] > 0 || !u.inVehicle) return;
    // horde owner: a Scuttler close by is shot first (they die to any hit)
    if (swarm.alive > 0 && u.id !== 'LADON' && swarm.nearest(u.root.position, 40, aimPt)) { pull(u, aimPt, undefined); return; }
    if (!ember.exposed || ember.state === 'dead') return;
    const A = ARMS[u.id];
    if (Math.hypot(u.root.position.x - ember.pos.x, u.root.position.z - ember.pos.z) > (TEEN && u.id === 'LADON' ? 70 : A.aiRange) + 18) return;
    // a steady, visible rhythm: rapid guns fire 1.2 s bursts with 0.6 s pauses
    if (A.gap < 0.3 && ((time + UNIT_ORDER.indexOf(u.id) * 0.37) % 1.8) > 1.2) return;
    aiAim(u, WEAPON_SPECS[TEEN && u.id === 'LADON' ? 'rubble' : A.fire].speed, aimPt);
    pull(u, aimPt, undefined);
  }
  /** R11: the player's weapon fires where the sight points, at any distance, any time (no auto-aim, no range gate) */
  function fireAimed(u: MachineUnit): void {
    const S = SIGHTS[standK(u.id) > 0 ? STAND_WEAPONS[u.id][0] : MACHINE_WEAPONS[u.id][0]];
    aimPt.copy(aim.point);
    if (pull(u, aimPt, Math.max(S.spread0, aim.spread))) aim.spread = Math.min(S.spreadMax, aim.spread + S.spreadMax * 0.12);
  }
  function nearestMarker(u: MachineUnit): number {
    let best = -1, bd = Infinity;
    for (let i = 0; i < level.trench.length; i++) {
      const s = level.trench[i];
      if (s.done) continue;
      const d = Math.hypot(s.pos.x - u.root.position.x, s.pos.z - u.root.position.z);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  function special(u: MachineUnit): void {
    if (u.disabled || u.specialCd > 0) return;
    const p = u.root.position;
    const mine = u.id === active && (phase === 'fight' || phase === 'approach' || phase === 'call');
    switch (u.id) {
      case 'KITSUNE': {
        // R11: a salvo locked by the lock box curves onto the Ridgeback; without a lock the nine fly straight
        // horde owner: the AI clears a Scuttler pack near the squad first (one salvo, nine blasts)
        const pack = !mine && swarm.alive > 0 && swarm.nearest(p, 75, v2);
        if (!mine && !pack && (!ember.exposed || p.distanceTo(ember.pos) > SPECIAL.salvoRange)) return;
        u.specialCd = u.specialMax;
        anchorOf(u, 'salvo', m0);
        const o = fo0(); o.damage = SPECIAL.salvoDamage / SPECIAL.salvoCount; o.up = UPV;
        if (mine) {
          aimPt.copy(aim.point);
          const se = (aim.emberSlot ?? -1) >= 0 ? embers[aim.emberSlot!] : ember;
          o.lock = aim.lock.count >= 3 && se.exposed ? tgtOf(se) : null;
          // nothing locked but the sight is on the ground: the nine fly to that spot (clears a pack under the sight)
          if (!o.lock && aim.hit === 'ground') { m1.copy(aim.point); o.lock = m1; }
          aim.lock.count = 0; aim.lock.t = 0;
        } else if (pack) { aimPt.copy(v2); m1.copy(v2); o.lock = m1; }
        else { aiAim(u, 120, aimPt); o.lock = tgtOf(ember); }
        aimIn.point = aimPt; aimIn.dir = null;
        weapons.fire('salvo', m0, aimIn, u.id, o);
        lastFire[u.id] = time;
        events.emit('special', { id: u.id, kind: 'salvo', at: p, to: aimPt });
        break;
      }
      case 'BEHEMOTH': {
        u.specialCd = u.specialMax;
        anchorOf(u, 'blade', m0);
        m1.set(Math.sin(u.yaw), 0, Math.cos(u.yaw));
        const o = fo0(); o.damage = SPECIAL.ramDamage; o.reach = 12;
        weapons.fire('ram', m0, m1, u.id, o);
        if (TEEN) u.speed = Math.max(u.speed, KID.ramLunge); // R17: POWER is a charge you can see
        lastFire[u.id] = time;
        events.emit('special', { id: u.id, kind: 'ram', at: p });
        break;
      }
      case 'LADON': {
        // R12: a second press lets the cable go
        if (tow.on) { if (mine) { weapons.release(tow.id); tow.on = false; u.specialCd = 2; say('Hook released', 1); } return; }
        if (tow.flying > 0) return;
        if (!mine && !ember.exposed) return;
        u.specialCd = u.specialMax;
        anchorOf(u, 'hook', m0);
        if (mine) aimPt.copy(aim.point); else aiAim(u, WEAPON_SPECS.hook.speed, aimPt);
        aimIn.point = aimPt; aimIn.dir = null;
        const o = fo0(); o.anchor = hookAnchorFn; o.reach = WEAPON_SPECS.hook.reach;
        weapons.fire('hook', m0, aimIn, u.id, o);
        tow.flying = 3;
        lastFire[u.id] = time;
        events.emit('special', { id: u.id, kind: 'hook', at: p, to: aimPt });
        break;
      }
      case 'PHOENIX': {
        let best: MachineUnit | null = null, bestScore = -1;
        for (const id of UNIT_ORDER) {
          const o = units[id];
          if (o === u || !o.inVehicle || o.hp >= o.maxHp) continue;
          if (o.root.position.distanceTo(p) > (TEEN ? KID.droneRange : SPECIAL.droneRange)) continue;
          const score = (o.disabled ? 200 : 0) + (o.maxHp - o.hp);
          if (score > bestScore) { bestScore = score; best = o; }
        }
        if (!best) { if (u.id === active) say('No damaged machine in range', 1.2); return; }
        u.specialCd = u.specialMax;
        const revived = best.disabled;
        best.hp = revived ? SPECIAL.droneRevive : Math.min(best.maxHp, best.hp + SPECIAL.droneHeal);
        best.disabled = false;
        // the gold drones fly out to it and back (never read as a weapon)
        anchorOf(u, 'drones', m0);
        aimIn.point = best.root.position; aimIn.dir = null;
        const o = fo0(); o.anchor = u.root;
        weapons.fire('drones', m0, aimIn, u.id, o);
        repairT.PHOENIX = 3.5;
        events.emit('special', { id: u.id, kind: 'drones', at: p, to: best.root.position });
        events.emit('repair', { from: u.id, to: best.id, at: best.root.position, revived });
        break;
      }
      case 'ASPIDOCHELONE':
        u.specialCd = u.specialMax;
        shellT = SPECIAL.shellTime;
        events.emit('special', { id: u.id, kind: 'shell', at: p });
        break;
    }
  }
  // ------------------------------------------------------------------ R13 standing forms (standing forms owner, 29 Nov)
  // V / L3 / D-pad up changes form (about 1 s, a cooldown so it cannot be spammed). Standing: slower, tougher, thrown a
  // third as far, its own walk with footfalls; fire = the alternate attack (MELEE[id].alt through the weapons module),
  // special = the melee (wind-up, hits, recovery; the effects on the Ridgeback below). The AI stands up by itself when a
  // Ridgeback is up close and strikes; everyone is back in the vehicle before the CHIMERA call drive.
  const STAND = { speed: 0.42, armour: 0.6, throwV: 16, throwK: 0.35, formCd: 1.6, aiNear: 42, aiFar: 75, contact: 4 } as const;
  /** consistency pass (mil): an AI machine stands up for a Ridgeback that is up within this (m), the same for all five */
  const MIL_AI_NEAR = 55;
  const milTurn = {} as Record<MachineId, { last: number; until: number }>;
  for (const id of UNIT_ORDER) milTurn[id] = { last: -99, until: -1 };
  const ALL_STAND = ctx.flags.get('form') === 'stand';
  /** R19 (cast=mil): standing walk share of the (quicker) vehicle speed; dash / strafe state per machine */
  const STAND_MUL: number = TEEN ? STAND.speed : MOBILITY.stand;
  const mob = {} as Record<MachineId, { vx: number; vz: number; lat: number; dashT: number; dashCd: number; iT: number; dx: number; dz: number }>;
  for (const id of UNIT_ORDER) mob[id] = { vx: 0, vz: 0, lat: 0, dashT: 0, dashCd: 0, iT: 0, dx: 0, dz: 1 };
  const kb = {} as Record<MachineId, THREE.Vector3>;
  const fs = {} as Record<MachineId, { cd: number; mel: number; melCd: number; hitI: number; altT: number; charge: number; wp: number; sx: number; sz: number; down: boolean }>;
  for (const id of UNIT_ORDER) {
    kb[id] = new THREE.Vector3();
    fs[id] = { cd: 0, mel: -1, melCd: 0, hitI: 0, altT: -1, charge: 0, wp: 0, sx: 0, sz: 0, down: false };
    INFO.forms[id] = { stand: false, k: 0, melee: -1, cd: 0, hits: 0, alts: 0, changes: 0, melees: 0 };
  }
  const clawHit = { e: null as EmberLike | null, at: new THREE.Vector3() };
  const fv1 = new THREE.Vector3(), fv2 = new THREE.Vector3(), chestV = new THREE.Vector3();
  const standK = (id: MachineId): number => machines.formK?.(id) ?? 0;
  const isStanding = (id: MachineId): boolean => machines.standing?.(id) ?? false;
  // round 5 (R19, robot fighting owner): TEEN only. The standing robots fight hand to hand (combos, POWER, DASH, the
  // blaster as a side tool) and move quickly; the vehicles get quicker handling, BOOST and a trick. game/robotfight.ts,
  // machines/styles.ts. `cast=mil` never builds it (rf stays null and every line below falls back to the old code).
  const rf: RobotFight | null = TEEN ? createRobotFight({
    ctx, units, embers, standK, live, active: () => active, time: () => time, hop: INFO.hop, hopV, fireCd,
    bodyDist: (e, p, out) => tgtOf(e).closest(p, out),
    aiAim: (u, speed, out) => aiAim(u, speed, out),
    strike(u, at, dir, dmg, scale) {
      clawHit.e = null;
      const o = fo0(); o.damage = dmg; o.reach = 4; o.scale = scale;
      weapons.fire('claw', at, dir, u.id, o);
      lastFire[u.id] = time;
      events.emit('special', { id: u.id, kind: 'ram', at: u.root.position });
      const e = clawHit.e as EmberLike | null;
      if (e) INFO.forms[u.id].hits++;
      return e;
    },
  }) : null;
  // R22 / R23 (cast=mil): the five standing forms brawl, each its own move set (game/milbrawl.ts, machines/milstyles.ts).
  // TEEN never builds it (brawl stays null and every line below falls back to the old code).
  const brawl: MilBrawl | null = TEEN ? null : createMilBrawl({
    ctx, units, embers, standK, live, time: () => time, active: () => active, hop: INFO.hop, hopV,
    bodyDist: (e, p, out) => tgtOf(e).closest(p, out),
    dashT: (id) => mob[id].dashT,
    endDash: (id) => { const S = mob[id]; if (S.dashT > 0) { S.dashT = 0; S.vx *= 0.3; S.vz *= 0.3; } },
    teach: (k, t, sec) => teach(k, t, sec),
    key: (a) => keyName(a, controls.device),
    strike(u, at, dir, dmg, scale, crusher) {
      clawHit.e = null;
      const o = fo0(); o.damage = dmg; o.reach = 4; o.scale = scale;
      if (crusher) { o.hold = 0.8; weapons.fire('crusher', at, dir, u.id, o); } else weapons.fire('claw', at, dir, u.id, o);
      lastFire[u.id] = time;
      const e = clawHit.e as EmberLike | null;
      if (e) INFO.forms[u.id].hits++;
      return e;
    },
  });
  /** change form (true = stand); refused while it cools down, mid-melee, disabled or flying high */
  function changeForm(u: MachineUnit, stand: boolean, quiet = false): boolean {
    const F = fs[u.id];
    if (!machines.setForm || F.cd > 0 || F.mel >= 0 || (u.disabled && stand) || isStanding(u.id) === stand || rf?.busy(u.id) || brawl?.busy(u.id)) return false;
    if (!machines.setForm(u.id, stand)) return false;
    F.cd = rf ? 1.0 : STAND.formCd; INFO.forms[u.id].changes++;
    rf?.reset(u.id); brawl?.reset(u.id);
    if (!quiet && u.id === active && !brawl) teach('formWhy', stand ? `STANDING: slower and tougher. ${keyName('fire', controls.device)} ${MELEE[u.id].alt.label}, ${keyName('special', controls.device)} ${MELEE[u.id].label}` : 'Back in the vehicle: fast, long-range weapons', 3.4);
    return true;
  }
  /** the tail tips of Kitsune's rack (module frame), one per shot in turn */
  let tailI = 0;
  function tailTip(out: THREE.Vector3): THREE.Vector3 {
    // round 4 integrator (TEEN): the drawn robot's own boom tips (the hidden rack only approximates them)
    if (TEEN && machines.teenPoint?.('KITSUNE', 'alt', out, tailI % 9)) { tailI += 4; return out; }
    if (!TEEN && machines.milPoint?.('KITSUNE', 'tail', out, tailI % 9)) { tailI += 3; return out; } // cast=mil standing model's tail tips
    const m = machines.modules['kit.tail#0'];
    const f = (tailI % 9) / 8 - 0.5, yaw = f * 2 * 36 * Math.PI / 180, pitch = 41 * Math.PI / 180;
    tailI += 4; // jump across the fan so the shots alternate sides
    out.set(f * 1.44 + Math.sin(yaw) * Math.cos(pitch) * 4, 0.25 + Math.sin(pitch) * 4, -Math.cos(yaw) * Math.cos(pitch) * 4);
    m.obj.updateWorldMatrix(true, false);
    return m.obj.localToWorld(out);
  }
  /** the standing form's alternate attack at a world point (player: the sight; AI: its own aim). charge 0..1 (lance) */
  function altPull(u: MachineUnit, point: THREE.Vector3, spread: number | undefined, charge: number): boolean {
    if (standK(u.id) < 1) return false; // still changing
    const A = MELEE[u.id].alt;
    if (fs[u.id].mel >= 0) return false;
    fireCd[u.id] = A.gap;
    aimIn.point = point; aimIn.dir = null;
    const o = fo0(); o.damage = A.damage; o.spread = spread;
    switch (u.id) {
      case 'KITSUNE': tailTip(m0); o.spread = Math.min(spread ?? 0.002, 0.004); weapons.fire('tailshot', m0, aimIn, u.id, o); break;
      case 'BEHEMOTH': {
        o.spread = undefined;
        if (brawl) o.damage = MIL_GUN_DAMAGE.BEHEMOTH ?? A.damage; // R22 (mil): the fists clearly out-damage the fist shotgun
        for (const k of MORTAR_KEYS) { anchorKey(k, m0); weapons.fire('shotgun', m0, aimIn, u.id, o); }
        break;
      }
      case 'LADON': anchorOf(u, 'jaw', m0); o.spread = undefined; weapons.fire('rubble', m0, aimIn, u.id, o); break;
      case 'PHOENIX': {
        u.muzzle(m0);
        m1.subVectors(point, m0).normalize();
        o.damage = A.damage + 40 * charge; o.scale = 0.7 + 0.5 * charge; o.reach = 260;
        weapons.fire('lance', m0, m1, u.id, o);
        break;
      }
      case 'ASPIDOCHELONE': u.muzzle(m0); m0.y -= 1.2; o.spread = undefined; weapons.fire('mine', m0, aimIn, u.id, o); break;
    }
    fs[u.id].altT = 0; INFO.forms[u.id].alts++;
    lastFire[u.id] = time;
    events.emit('fire', { from: u.id, at: m0, to: point, power: WEAPON[u.id].power });
    return true;
  }
  function anchorKey(key: string, out: THREE.Vector3): THREE.Vector3 {
    const m = machines.modules[key];
    if (!(machines.moduleMuzzle && machines.moduleMuzzle(key, out))) out.set(0, 0, 0);
    m.obj.updateWorldMatrix(true, false);
    return m.obj.localToWorld(out);
  }
  /** start the melee (special in the standing form) */
  function startMelee(u: MachineUnit): boolean {
    const F = fs[u.id], M = MELEE[u.id];
    if (standK(u.id) < 1 || F.mel >= 0 || F.melCd > 0 || u.disabled) return false;
    F.mel = 0; F.hitI = 0; F.melCd = M.cd + M.dur; INFO.forms[u.id].melees++;
    // lunge toward the nearest live Ember's body (else straight ahead)
    const e = aiTarget(u);
    if (live(e) && e.exposed) { F.sx = e.pos.x - u.root.position.x; F.sz = e.pos.z - u.root.position.z; const d = Math.hypot(F.sx, F.sz) || 1; F.sx /= d; F.sz /= d; }
    else { F.sx = Math.sin(u.yaw); F.sz = Math.cos(u.yaw); }
    if (M.hop > 0 && INFO.hop[u.id] <= 0) { hopV[u.id] = M.hop; hopCd[u.id] = HOP_COOLDOWN; }
    if (u.id === active) teach('meleeRisk', 'Melee range is where it slams and whips: strike, then get out', 3);
    return true;
  }
  /** one melee hit: the contact strike through the weapons module, then what it does to the Ridgeback */
  function meleeHit(u: MachineUnit, h: (typeof MELEE)['KITSUNE']['hits'][number]): void {
    const M = MELEE[u.id], p = u.root.position;
    const fx = Math.sin(u.yaw), fz = Math.cos(u.yaw);
    fv1.set(p.x + fx * STAND.contact, p.y + (h.fx === 'kick' ? 2 : 5), p.z + fz * STAND.contact);
    fv2.set(fx, 0, fz);
    clawHit.e = null;
    const o = fo0(); o.damage = h.dmg; o.reach = M.reach; o.scale = h.fx === 'uppercut' || h.fx === 'spin' || h.fx === 'tear' ? 1.4 : 1;
    if (h.fx === 'clamp' || h.fx === 'squeeze') { anchorOf(u, 'jaw', fv1); o.hold = 0.8; weapons.fire('crusher', fv1, fv2, u.id, o); }
    else weapons.fire('claw', fv1, fv2, u.id, o);
    const e = clawHit.e as EmberLike | null; // set by onWeaponHit during fire()
    events.emit('special', { id: u.id, kind: 'ram', at: p });
    lastFire[u.id] = time;
    if (!e || !live(e)) return;
    INFO.forms[u.id].hits++;
    const c = Math.cos(e.yaw), sn = Math.sin(e.yaw);
    const side = ((clawHit.at.x - e.pos.x) * c - (clawHit.at.z - e.pos.z) * sn) >= 0 ? 1 : -1;
    switch (h.fx) {
      case 'rake': e.flinch?.(side, 0.8); if (fs[u.id].hitI === 2) e.stun?.(0.9); break;
      case 'gore': e.knockHead?.(-side, 0.8); e.liftPlate?.(1.6); e.stun?.(0.8); break;
      case 'uppercut': e.liftPlate?.(2.6); e.stun?.(2.4); e.flinch?.(side, 1); break;
      case 'clamp': e.pin(1.2); break;
      case 'squeeze': e.flinch?.(side, 0.6); break;
      case 'tear': {
        const i = e.tearPlate?.(clawHit.at) ?? -1;
        e.stun?.(1.2);
        if (i >= 0) { say('PLATE TORN OFF: that raw patch takes extra damage', 2); ctx.fx.debris(clawHit.at, { count: 18, speed: 16, size: 1.1, color: 0x2a2630 }); }
        break;
      }
      case 'kick': e.flinch?.(side, 1); e.stun?.(0.6); break;
      case 'slash': e.flinch?.(-side, 0.8); break;
      case 'bash': e.stun?.(0.8); e.flinch?.(side, 1); break;
      case 'spin': e.knockHead?.(side, 1); e.stun?.(1.6); break;
    }
  }
  /** per tick for every machine in the vehicle phase: cooldowns, the melee (lunge, hits, leap clear), walk animation */
  function formTick(u: MachineUnit, dt: number): void {
    const F = fs[u.id], M = MELEE[u.id], I = INFO.forms[u.id];
    if (!TEEN) { const S = mob[u.id]; S.dashCd = Math.max(0, S.dashCd - dt); S.iT = Math.max(0, S.iT - dt); if (standK(u.id) <= 0) { S.vx = 0; S.vz = 0; S.lat = 0; S.dashT = 0; } }
    F.cd = Math.max(0, F.cd - dt); F.melCd = Math.max(0, F.melCd - dt);
    const k = standK(u.id);
    let kind = -1, uu = 0;
    if (F.mel >= 0) {
      const prevU = F.mel / M.dur;
      F.mel += dt;
      const t = Math.min(1, F.mel / M.dur);
      // lunge over the wind-up, leap back clear at the end
      const ln = t > 0.15 && t < 0.42 ? M.lunge / (0.27 * M.dur) : 0, bk = t > 0.72 && t < 0.95 ? -M.back / (0.23 * M.dur) : 0;
      u.root.position.x += F.sx * (ln + bk) * dt; u.root.position.z += F.sz * (ln + bk) * dt;
      u.speed *= Math.exp(-dt * 8);
      const want = Math.atan2(F.sx, F.sz);
      u.yaw = wrap(u.yaw + clamp(wrap(want - u.yaw), -4 * dt, 4 * dt));
      if (M.back > 0 && prevU < 0.72 && t >= 0.72 && INFO.hop[u.id] <= 0) hopV[u.id] = 7;
      while (F.hitI < M.hits.length && t >= M.hits[F.hitI].u) { meleeHit(u, M.hits[F.hitI]); F.hitI++; }
      kind = 0; uu = t;
      if (t >= 1 || u.disabled) F.mel = -1;
    } else if (F.altT >= 0) {
      F.altT += dt; kind = 2; uu = Math.min(1, F.altT / 0.6);
      if (F.altT >= 0.6) F.altT = -1;
    }
    const sp = Math.abs(u.speed);
    if (rf && k > 0) rf.anim(u, dt); // R19: the robot's moves, run, lean, skid (it writes I.melee / I.cd)
    else {
      // R19 (cast=mil): the strafe counts as walking too; longer strides at the quicker walk
      const spw = TEEN ? sp : Math.hypot(u.speed, mob[u.id].lat);
      // consistency pass (mil): the stride follows the leg: over a half cycle the planted foot sweeps back exactly the distance the body walks (no slide)
      if (k > 0) F.wp += dt * (TEEN ? 1.2 + spw * 0.9 : spw > 0.3 ? Math.max(1.2, Math.PI * spw / (2 * (FORMS[u.id].legLen ?? 4.5) * Math.sin(MIL_SWING[u.id] * Math.PI / 180))) : 1.2);
      const wa = k >= 1 && F.mel < 0 ? Math.min(1, spw / 3) : 0;
      // R22 / R23 (mil): a brawl move, the block or the first-person guard plays its own key track
      if (!(brawl && k > 0 && brawl.anim(u, F.wp, wa))) machines.formAnim?.(u.id, F.wp, wa, kind, uu, 0);
    }
    const kv = kb[u.id];
    if (kv.lengthSq() > 1e-4) { u.root.position.x += kv.x * dt; u.root.position.z += kv.z * dt; kv.multiplyScalar(Math.exp(-dt * 4)); }
    I.stand = isStanding(u.id); I.k = k;
    if (!rf || k <= 0) { I.melee = F.mel; I.cd = F.melCd; }
  }
  /** AI: stand up when a Ridgeback is up close, strike it, back to the vehicle when it is far or burrowed */
  function aiForm(u: MachineUnit): void {
    const e = ember, p = u.root.position;
    const d = live(e) ? Math.hypot(e.pos.x - p.x, e.pos.z - p.z) : 999;
    const stand = isStanding(u.id);
    // consistency pass (mil): the trench no longer keeps Behemoth in its vehicle while the Ridgeback is up within 30 m of
    // it (it stands and brawls, then digs on), so all five AI machines stand up and brawl at comparable rates
    // the same for Ladon's tow and for the squad's gathering at LINK 80 % (prepos): a Ridgeback up within 30 m is fought
    // and a brawl turn: a machine that has not stood for 20 s takes 15 s off its job when a Ridgeback is up within 55 m
    if (brawl && !stand && e.exposed && d < MIL_AI_NEAR && time - milTurn[u.id].last > 20 && time >= milTurn[u.id].until) milTurn[u.id].until = time + 15;
    if (stand) milTurn[u.id].last = time;
    const close = !!brawl && (d <= 30 || time < milTurn[u.id].until), prepos = INFO.prepos && !close;
    const busyJob = (u.id === 'BEHEMOTH' && !TEEN && level.trenchDone < 4 && !close) || (u.id === 'LADON' && (tow.on || tow.flying > 0) && !close) || (u.id === 'PHOENIX' && units.PHOENIX.specialCd <= 0 && UNIT_ORDER.some((id) => units[id].disabled));
    if (close && !stand && u.id === 'LADON' && tow.on && active !== 'LADON') { weapons.release(tow.id); tow.on = false; } // (it lets go to stand up)
    // R19 (TEEN): the robots are quick and fight best up close: they stand up from further out and stay standing longer
    if (!stand && !busyJob && !prepos && e.exposed && d < (rf ? 75 : brawl ? MIL_AI_NEAR : STAND.aiNear) && !u.disabled) changeForm(u, true, true);
    else if (stand && !ALL_STAND && (busyJob || prepos || (!e.exposed && (!rf || d > 60)) || d > (rf ? 115 : STAND.aiFar)) && fs[u.id].mel < 0 && !rf?.busy(u.id)) changeForm(u, false, true);
  }

  events.on('weapon.hook', (e) => {
    if (e.owner !== 'LADON') return;
    if (e.state === 'lodged') {
      tow.flying = 0;
      const he = e.target ? byTarget[e.target] : undefined;
      if (TEEN) {
        // R17: no towing or footing: the harpoon yanks it (a stagger: its core opens) and lets go by itself
        if (he && he.exposed && live(he)) {
          he.stun?.(KID.hookStun); he.flinch?.(1, 1);
          const keep = ember; ember = he; dealToEmber('LADON', KID.hookDamage, e.at, 'body', 'hook'); ember = keep;
          INFO.squadFlash.LADON = 0.4;
        }
        kidHook.id = e.id; kidHook.t = KID.hookHold;
        units.LADON.specialCd = Math.min(units.LADON.specialCd, 4);
        return;
      }
      if (he && he.exposed && live(he)) {
        tow.on = true; tow.id = e.id; tow.over = 0; tow.tension = 0.4; tow.ember = he;
        tow.L0 = Math.max(6, hookAnchorFn().distanceTo(e.at) - 1);
        INFO.squadFlash.LADON = 0.4;
        teach('hook', active === 'LADON' ? 'HOOKED: back away to pull it. Drag it sideways or across the trench to topple it. Too hard snaps the cable'
          : 'Ladon hooked it: a taut cable holds it up and keeps the core open. Pull it sideways to topple it', 4);
      } else { weapons.release(e.id); if (active === 'LADON') say('Hook: no grip there', 1.2); units.LADON.specialCd = Math.min(units.LADON.specialCd, 3); }
    } else if (e.state === 'missed') {
      tow.flying = 0; units.LADON.specialCd = Math.min(units.LADON.specialCd, 3);
      if (active === 'LADON') say(`Hook: out of cable (${WEAPON_SPECS.hook.reach} m)`, 1.2);
    } else if (e.id === tow.id) {
      if (e.state === 'snapped' && tow.on) say('The cable SNAPPED: too much tension', 1.6);
      tow.on = false; tow.id = 0;
    }
  });
  events.on('ember.topple', () => {
    if (H.wave <= 1) say('TOPPLED! Belly up: its core is open for a long time. Everyone fire', 3);
    taught.topple = true;
  });
  /** a dug trench segment's line within r metres of (x, z) */
  function nearDugTrench(x: number, z: number, r: number): boolean {
    const L = LEVEL.trenchLine;
    for (const sg of level.trench) {
      if (!sg.done) continue;
      const ns = sg.side === 'N' || sg.side === 'S';
      const c = ns ? (sg.side === 'N' ? L : -L) : (sg.side === 'E' ? L : -L);
      const a = ns ? z : x, o = ns ? x : z;
      if (Math.abs(o) <= L + 6 && Math.abs(a - c) < r) return true;
    }
    return false;
  }
  /** a wreck's body line within r metres of (x, z) */
  function nearWreck(x: number, z: number, r: number): boolean {
    for (const w of horde.wrecks) {
      if (!w.on) continue;
      const fx = Math.sin(w.yaw), fz = Math.cos(w.yaw), dx = x - w.x, dz = z - w.z;
      const along = Math.max(-15, Math.min(15, dx * fx + dz * fz));
      if (Math.hypot(dx - fx * along, dz - fz * along) < r) return true;
    }
    return false;
  }
  /** R17 (TEEN): the lodged harpoon lets go by itself */
  const kidHook = { id: 0, t: 0 };
  function towTick(dt: number): void {
    tow.flying = Math.max(0, tow.flying - dt);
    if (kidHook.t > 0) { kidHook.t -= dt; if (kidHook.t <= 0) { weapons.release(kidHook.id); kidHook.id = 0; } }
    const L = units.LADON;
    if (tow.on && tow.ember) ember = tow.ember;
    INFO.tow.on = tow.on;
    if (!tow.on) {
      tow.footing = Math.min(1, tow.footing + FIGHT.footRegain * dt);
      tow.tension += (0 - tow.tension) * (1 - Math.exp(-dt * 4));
      INFO.tow.tension = tow.tension; INFO.tow.footing = tow.footing; INFO.tow.braced = false;
      prevEmberPos.copy(ember.pos);
      return;
    }
    const info = weapons.hookInfo(tow.id, hookOut);
    if (!info || info.state !== 'lodged' || ember.state === 'dead' || L.disabled || !L.inVehicle) {
      if (info) weapons.release(tow.id);
      tow.on = false; tow.id = 0; INFO.tow.on = false; return;
    }
    // it went under with the cable slack: the harpoon tears out
    if (!ember.exposed) { weapons.release(tow.id); tow.on = false; tow.id = 0; INFO.tow.on = false; say('It dived: the hook tore out', 1.4); return; }
    const ax = info.anchor.x, az = info.anchor.z, px = info.point.x, pz = info.point.z;
    const dist = Math.hypot(ax - px, az - pz);
    tow.stretch = dist - tow.L0;
    // the Ridgeback heaves back against the cable (a tug of war); braced (stabilisers down) Ladon holds its ground
    const heave = Math.max(0, Math.sin(time * 1.9) * 0.6 + Math.sin(time * 0.7 + 1) * 0.4);
    tow.braced = active === 'LADON' && controls.down('brace');
    const want = Math.max(0, (tow.stretch + FIGHT.slack) / FIGHT.span) + heave * (tow.braced ? 0.35 : 0.2);
    tow.tension += (want - tow.tension) * (1 - Math.exp(-dt * 6));
    if (tow.tension > FIGHT.snapAt) tow.over += dt; else tow.over = Math.max(0, tow.over - dt * 0.6);
    if (tow.over >= FIGHT.snapHold) { weapons.release(tow.id, true); tow.on = false; tow.id = 0; INFO.tow.on = false; return; }
    const ux = dist > 0.01 ? (ax - px) / dist : 0, uz = dist > 0.01 ? (az - pz) / dist : 0;
    if (tow.tension >= FIGHT.slackAt) {
      // taut: it cannot dive, and the pull drags it off its line and turns its head toward the pull
      ember.hold?.(0.4);
      const m = Math.min(FIGHT.towMax * dt, Math.max(0, tow.stretch) * FIGHT.towRate * dt);
      const want2 = Math.atan2(ux, uz);
      let dy = want2 - ember.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      const moved = ember.tow ? ember.tow(ux * m, uz * m, Math.max(-0.35 * dt, Math.min(0.35 * dt, dy)) * tow.tension) : false;
      if (!moved && m > 0.01 && level.isHard(ember.pos.x + ux * 3, ember.pos.z + uz * 3)) tow.footing -= FIGHT.footTrench * dt;
      // the heave drags an unbraced Ladon back toward it
      if (!tow.braced) { const k = heave * tow.tension * 1.4 * dt; L.root.position.x -= ux * k; L.root.position.z -= uz * k; }
      // footing: a sideways pull (across its heading) under fire, or across a dug trench, takes its legs away
      const fx = Math.sin(ember.yaw), fz = Math.cos(ember.yaw);
      const lateral = Math.abs(fx * uz - fz * ux);
      tow.footing -= dt * FIGHT.footPull * Math.min(1, tow.tension) * lateral;
    } else if (ember.state === 'dive') {
      // slack while it dives: Ladon is dragged after it
      L.root.position.x -= ux * 6 * dt; L.root.position.z -= uz * 6 * dt;
    }
    if (nearDugTrench(ember.pos.x, ember.pos.z, 6)) tow.footing -= FIGHT.footTrench * dt * Math.max(0.3, Math.min(1, tow.tension));
    // horde owner (R15): dragged against a wreck it stumbles over it, like the trench
    if (nearWreck(ember.pos.x, ember.pos.z, 13)) tow.footing -= FIGHT.footTrench * 0.8 * dt * Math.max(0.3, Math.min(1, tow.tension));
    // the squad's digging near it counts too
    if (digT.BEHEMOTH > 0 && units.BEHEMOTH.root.position.distanceTo(ember.pos) < 45) tow.footing -= FIGHT.footDig * dt;
    if (tow.footing <= 0 && ember.topple && ember.exposed) {
      const c = Math.cos(ember.yaw), sn = Math.sin(ember.yaw);
      const side = (ux * c - uz * sn) >= 0 ? 1 : -1;
      ember.topple(FIGHT.toppleTime, side);
      tow.footing = 1;
    }
    tow.footing = Math.max(0, tow.footing);
    INFO.tow.tension = tow.tension; INFO.tow.footing = tow.footing; INFO.tow.braced = tow.braced; INFO.tow.over = tow.over;
    prevEmberPos.copy(ember.pos);
  }

  // ------------------------------------------------------------------ movement and contact (R2)
  function rideY(u: MachineUnit): number {
    const p = u.root.position;
    let y = level.groundY(p.x, p.z) + INFO.hop[u.id];
    if (u.id === 'PHOENIX' && phase !== 'call' && phase !== 'build') y += phxAlt;
    return y;
  }
  /** integrator 28 Nov (R2): a ground machine rides on the HIGHEST ground under its footprint (and a little ahead of it),
   *  so it bridges the trench cut and rides up over the berm instead of sinking its corners into them. It rises at most
   *  0.35 m and settles at most 0.3 m per 1/60 s beyond what the ground under it forces. */
  const rideAt: Record<MachineId, number> = { KITSUNE: NaN, BEHEMOTH: NaN, LADON: NaN, PHOENIX: NaN, ASPIDOCHELONE: NaN };
  function footY(u: MachineUnit, ahead: number): number {
    const b = bodies[u.id], p = u.root.position, s = Math.sin(u.yaw), c = Math.cos(u.yaw);
    // the capsule radius is 0.92 x the half width + 0.3: undo that for the real box footprint, plus a margin
    const hw0 = (b.r - 0.3) / 0.92, hw = hw0 + 0.35, hlen = b.hl + hw0 + 0.35;
    let m = -Infinity, lo = Infinity;
    for (let i = -4; i <= 4; i++) {
      const lz = b.cz + (i / 4) * hlen + ahead;
      for (let j = -2; j <= 2; j++) {
        const lx = b.cx + (j / 2) * hw;
        const g = level.groundY(p.x + lx * c + lz * s, p.z - lx * s + lz * c);
        if (g > m) m = g;
        if (g < lo) lo = g;
      }
    }
    // on uneven ground (berm crest, trench rim) ride a little higher: the crest can fall between two samples
    return m + 0.18 * Math.min(1, (m - lo) / 0.5);
  }
  function groundRide(u: MachineUnit): number {
    const now = footY(u, 0);
    const fwd = u.speed > 0.5 ? footY(u, Math.min(6, u.speed * 0.12)) : now;
    const prev = rideAt[u.id];
    let y = Number.isFinite(prev) && Math.abs(prev - now) < 6 ? prev + clamp(Math.max(now, fwd) - prev, -0.3, 0.35) : now;
    if (y < now) y = now;
    rideAt[u.id] = y;
    return y;
  }
  function place(u: MachineUnit): void {
    level.clampToArena(u.root.position);
    if (u.id !== 'PHOENIX') u.root.position.y = groundRide(u) + INFO.hop[u.id];
    else if (phase !== 'call') u.root.position.y = rideY(u);
    u.root.rotation.set(0, u.yaw, 0);
  }
  function hopTick(u: MachineUnit, dt: number): void {
    hopCd[u.id] = Math.max(0, hopCd[u.id] - dt);
    if (INFO.hop[u.id] > 0 || hopV[u.id] > 0) {
      INFO.hop[u.id] += hopV[u.id] * dt;
      hopV[u.id] -= GRAVITY * dt;
      if (INFO.hop[u.id] <= 0) { INFO.hop[u.id] = 0; hopV[u.id] = 0; }
    }
  }
  function solidsNear(x: number, z: number, range: number): LevelSolid[] {
    if (level.solidsNear) { level.solidsNear(x, z, range, near); return near; }
    near.length = 0;
    if (level.solids) { for (const s of level.solids) if (s.active && Math.hypot(s.x - x, s.z - z) < range + s.r) near.push(s); return near; }
    // fallback: the wagons as three circles each
    if (!wagonSolids.length) for (let i = 0; i < level.wagons.length * 3; i++) wagonSolids.push({ x: 0, z: 0, r: 2.4, h: 4, kind: 'wagon', active: true });
    for (let i = 0; i < level.wagons.length; i++) {
      const w = level.wagons[i];
      for (let k = 0; k < 3; k++) {
        const s = wagonSolids[i * 3 + k];
        s.x = w.pos.x + Math.sin(w.yaw) * (k - 1) * 4.8; s.z = w.pos.z + Math.cos(w.yaw) * (k - 1) * 4.8; s.active = w.alive;
        if (s.active && Math.hypot(s.x - x, s.z - z) < range + s.r) near.push(s);
      }
    }
    return near;
  }
  /** a solid blocks this unit now? (in the call the berm is skipped inside the build site: the drive crosses it) */
  const blocks = (s: LevelSolid): boolean => !(phase === 'call' && s.kind === 'berm') && !(rf && rf.passes(s)); // R19 (TEEN): lamps and barriers never stop a machine
  /** avoidance for unit u heading along the unit vector (gx, gz): for every body, the Ridgeback and solid ahead of it,
   *  a slide along it (the side nearer the goal) plus a little push away; capped. Written into out (x, z). */
  let avoidSide = 1;
  function avoidAdd(out: THREE.Vector3, nx: number, nz: number, s: number, gx: number, gz: number): void {
    if (s <= 0) return;
    const ahead = -(nx * gx + nz * gz);
    if (ahead < -0.25) return; // behind me: ignore
    let tx = -nz, tz = nx;
    const tg = tx * gx + tz * gz;
    if (tg < -0.05 || (Math.abs(tg) <= 0.05 && avoidSide < 0)) { tx = -tx; tz = -tz; }
    const w = s * (0.4 + 0.6 * Math.max(0, ahead));
    out.x += (tx + nx * 0.45) * w; out.z += (tz + nz * 0.45) * w;
  }
  function avoid(u: MachineUnit, gx: number, gz: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(0, 0, 0);
    if (flying(u.id)) return out;
    avoidSide = UNIT_ORDER.indexOf(u.id) % 2 ? 1 : -1;
    const b = bodies[u.id], p = u.root.position;
    bodySeg(b, p.x, p.z, u.yaw, a1, b1);
    for (const id of UNIT_ORDER) {
      if (id === u.id || flying(id)) continue;
      const o = units[id], ob = bodies[id];
      if (!o.inVehicle) continue;
      bodySeg(ob, o.root.position.x, o.root.position.z, o.yaw, a2, b2);
      const d = segSeg(a1.x, a1.z, b1.x, b1.z, a2.x, a2.z, b2.x, b2.z, o1, o2);
      const room = b.r + ob.r + 6;
      if (d < room && d > 1e-4) avoidAdd(out, (o1.x - o2.x) / d, (o1.z - o2.z) / d, (room - d) / 6, gx, gz);
    }
    // every surfaced Ember and every wreck (horde owner)
    for (let k = 0; k < embers.length + horde.wrecks.length; k++) {
      let ex: number, ez: number, ey: number, hl: number;
      if (k < embers.length) { const e = embers[k]; if (!e.exposed || !live(e)) continue; ex = e.pos.x; ez = e.pos.z; ey = e.yaw; hl = 11 * (e.size ?? 1); }
      else { const w = horde.wrecks[k - embers.length]; if (!w.on) continue; ex = w.x; ez = w.z; ey = w.yaw; hl = 13; }
      const s = Math.sin(ey), c = Math.cos(ey);
      const d = segSeg(a1.x, a1.z, b1.x, b1.z, ex - s * hl, ez - c * hl, ex + s * hl, ez + c * hl, o1, o2);
      const room = b.r + 7 + 10;
      if (d < room && d > 1e-4) avoidAdd(out, (o1.x - o2.x) / d, (o1.z - o2.z) / d, 1.5 * (room - d) / 10, gx, gz);
    }
    for (const sd of solidsNear(p.x, p.z, b.reach + 6)) {
      if (!blocks(sd)) continue;
      const d = segSeg(a1.x, a1.z, b1.x, b1.z, sd.x, sd.z, sd.x, sd.z, o1, o2);
      const room = b.r + sd.r + 4;
      if (d < room && d > 1e-4) avoidAdd(out, (o1.x - o2.x) / d, (o1.z - o2.z) / d, (room - d) / 4, gx, gz);
    }
    const l = Math.hypot(out.x, out.z);
    if (l > 1.6) out.multiplyScalar(1.6 / l);
    return out;
  }
  /** hard push-out: no two ground machines, no machine and a solid, overlap after the move (two passes) */
  function resolveContacts(): void {
    teenBodies();
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < UNIT_ORDER.length; i++) {
        const ui = units[UNIT_ORDER[i]];
        if (!ui.inVehicle || flying(ui.id)) continue;
        const bi = bodies[ui.id];
        for (let j = i + 1; j < UNIT_ORDER.length; j++) {
          const uj = units[UNIT_ORDER[j]];
          if (!uj.inVehicle || flying(uj.id)) continue;
          const bj = bodies[uj.id];
          bodySeg(bi, ui.root.position.x, ui.root.position.z, ui.yaw, a1, b1);
          bodySeg(bj, uj.root.position.x, uj.root.position.z, uj.yaw, a2, b2);
          const d = segSeg(a1.x, a1.z, b1.x, b1.z, a2.x, a2.z, b2.x, b2.z, o1, o2);
          const over = bi.r + bj.r - d;
          if (over <= 0) continue;
          let nx = o1.x - o2.x, nz = o1.z - o2.z;
          const n = Math.hypot(nx, nz);
          if (n < 1e-4) { nx = 1; nz = 0; } else { nx /= n; nz /= n; }
          // a parked machine (call) or the player's machine gives way less
          const pi = phase === 'call' && call[ui.id].parked, pj = phase === 'call' && call[uj.id].parked;
          let wi = 0.5;
          if (pi && !pj) wi = 0; else if (pj && !pi) wi = 1;
          else if (phase !== 'call') wi = ui.id === active ? 0.25 : uj.id === active ? 0.75 : 0.5;
          const ov = phase === 'call' ? Math.min(over, 0.3) : over;
          ui.root.position.x += nx * ov * wi; ui.root.position.z += nz * ov * wi;
          uj.root.position.x -= nx * ov * (1 - wi); uj.root.position.z -= nz * ov * (1 - wi);
        }
        // the Ridgeback's body (only while it is up), smooth push (a breach under a machine throws it, see damage)
        for (let k = 0; k < embers.length + horde.wrecks.length; k++) {
          let ex: number, ez: number, ey: number, hl: number;
          if (k < embers.length) { const e = embers[k]; if (!e.exposed || !live(e)) continue; ex = e.pos.x; ez = e.pos.z; ey = e.yaw; hl = 11 * (e.size ?? 1); }
          else { const w = horde.wrecks[k - embers.length]; if (!w.on) continue; ex = w.x; ez = w.z; ey = w.yaw; hl = 13; }
          const s = Math.sin(ey), c = Math.cos(ey);
          bodySeg(bi, ui.root.position.x, ui.root.position.z, ui.yaw, a1, b1);
          const d = segSeg(a1.x, a1.z, b1.x, b1.z, ex - s * hl, ez - c * hl, ex + s * hl, ez + c * hl, o1, o2);
          const over = bi.r + 6.5 - d;
          if (over > 0) {
            const nx = (o1.x - o2.x) / Math.max(1e-4, d), nz = (o1.z - o2.z) / Math.max(1e-4, d);
            const m = Math.min(over, 0.9);
            ui.root.position.x += nx * m; ui.root.position.z += nz * m;
          }
        }
        for (const sd of solidsNear(ui.root.position.x, ui.root.position.z, bi.reach + 2)) {
          if (!blocks(sd)) continue;
          bodySeg(bi, ui.root.position.x, ui.root.position.z, ui.yaw, a1, b1);
          const d = segSeg(a1.x, a1.z, b1.x, b1.z, sd.x, sd.z, sd.x, sd.z, o1, o2);
          const over = bi.r + sd.r - d;
          if (over > 0) {
            const nx = (o1.x - o2.x) / Math.max(1e-4, d), nz = (o1.z - o2.z) / Math.max(1e-4, d);
            const mm = Math.min(over, phase === 'call' ? 0.25 : 1);
            ui.root.position.x += nx * mm; ui.root.position.z += nz * mm;
          }
        }
      }
    }
  }
  /** AI steering toward a goal with avoidance (R2). Returns the distance left. */
  function steer(u: MachineUnit, target: THREE.Vector3, dt: number, maxSpeed = rf ? rf.speed(u.id) : SPD(u.id), turnRate = rf ? rf.handling(u.id).turn * 1.15 : TEEN ? RULES.aiTurnRate : MOBILITY.aiTurn): number {
    const p = u.root.position;
    let dx = target.x - p.x, dz = target.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.5) { u.speed *= Math.exp(-dt * 6); return d; }
    dx /= d; dz /= d;
    avoid(u, dx, dz, v3);
    dx += v3.x; dz += v3.z;
    const diff = wrap(Math.atan2(dx, dz) - u.yaw);
    const h = rf ? rf.handling(u.id) : HND(u.id); // R19 (TEEN): the quicker teen vehicle handling; cast=mil: MOBILITY
    const turn = Math.min(turnRate, h.turn * 1.15) * dt;
    u.yaw = wrap(u.yaw + clamp(diff, -turn, turn));
    const face = Math.max(0, Math.cos(diff));
    const want = Math.min(maxSpeed, d * 0.9) * face * face;
    u.speed += clamp(want - u.speed, -h.brake * dt, h.accel * 1.3 * dt);
    p.x += Math.sin(u.yaw) * u.speed * dt;
    p.z += Math.cos(u.yaw) * u.speed * dt;
    return d;
  }
  /** push a goal out of the Ridgeback's reach (standoff while it is up, flee a tell) */
  function safeGoal(out: THREE.Vector3, standoff: number = RULES.standoff): THREE.Vector3 {
    // horde owner: away from every live Ember (its own target gets the given standoff, the others the usual one)
    for (const e of embers) {
      if (!live(e)) continue;
      // round 6: a walker's pound wind-up reads 'slam' too (for a Ridgeback windup 'slam' is exactly state 'slam')
      if (e.exposed) pushOut(out, e.pos, e.state === 'slam' || e.windup === 'slam' ? RULES.slamFlee : e === ember ? standoff : RULES.standoff);
      if (e.state === 'tell') pushOut(out, e.target, RULES.tellFlee);
    }
    return out;
  }
  /** the AI's target: an open-core Ember near it, else the nearest surfaced one, else the nearest live one */
  function aiTarget(u: MachineUnit): EmberLike {
    let best: EmberLike | null = null, bd = Infinity;
    const p = u.root.position;
    for (const e of embers) {
      if (!live(e)) continue;
      let d = Math.hypot(e.pos.x - p.x, e.pos.z - p.z);
      if (!e.exposed) d += 400;
      else if (e.coreOpen > 0 || (e.toppled ?? 0) > 0) d -= 60;
      if (d < bd) { bd = d; best = e; }
    }
    return best ?? focusE();
  }
  function focusE(): EmberLike { return ctx.ember; }
  function pushOut(out: THREE.Vector3, c: THREE.Vector3, r: number): void {
    const dx = out.x - c.x, dz = out.z - c.z, d = Math.hypot(dx, dz);
    if (d >= r) return;
    if (d < 0.01) { out.x = c.x + r; return; }
    out.x = c.x + (dx / d) * r; out.z = c.z + (dz / d) * r;
  }
  function slotOf(i: number, out: THREE.Vector3): THREE.Vector3 {
    const L = units[active];
    const [lx, lz] = SLOTS[i];
    const c = Math.cos(L.yaw), s = Math.sin(L.yaw);
    return out.set(L.root.position.x + lx * c + lz * s, 0, L.root.position.z - lx * s + lz * c);
  }
  function aiUnit(u: MachineUnit, slot: number, dt: number): void {
    if (u.disabled) { u.speed *= Math.exp(-dt * 4); if (isStanding(u.id) && !ALL_STAND) changeForm(u, false, true); return; }
    ember = aiTarget(u);
    if (phase === 'fight') aiForm(u);
    if (standK(u.id) > 0) { if (rf) rf.ai(u, dt, ember); else aiStand(u, dt); return; } // R19: each robot's own style
    slotOf(slot, goal);
    let standoff: number = RULES.standoff;
    if (INFO.prepos && !(ember.exposed && Math.hypot(ember.pos.x, ember.pos.z) < 75)) {
      // R1 b: LINK >= 80 % and the trench dug: wait near my start pose (fight integrator: unless the Ridgeback is up
      // near the deck, since calling CHIMERA is a choice now and the squad must keep fighting)
      goal.copy(call[u.id].prep);
    }
    if (u.id === 'BEHEMOTH' && phase === 'fight' && !TEEN && level.trenchDone < 4) {
      const i = nearestMarker(u);
      if (i >= 0) {
        const s = level.trench[i];
        goal.copy(s.pos);
        if (Math.hypot(s.pos.x - u.root.position.x, s.pos.z - u.root.position.z) <= LEVEL.digRange && !(ember.state === 'tell' && ember.target.distanceTo(u.root.position) < RULES.tellFlee)) {
          u.speed *= Math.exp(-dt * 6);
          level.dig(s.side, dt); digT.BEHEMOTH = 0.3;
          tryFire(u);
          return;
        }
      }
    }
    if (u.id === 'PHOENIX' && u.specialCd <= 0) {
      for (const id of UNIT_ORDER) {
        const o = units[id];
        if (o !== u && (o.disabled || o.hp < 60)) { goal.copy(o.root.position); if (o.root.position.distanceTo(u.root.position) < SPECIAL.droneRange * 0.5) special(u); break; }
      }
    }
    if (u.id === 'LADON' && TEEN) {
      if (ember.exposed && u.specialCd <= 0 && tow.flying <= 0 && Math.hypot(ember.pos.x - u.root.position.x, ember.pos.z - u.root.position.z) <= 70) special(u);
    } else if (u.id === 'LADON') {
      // R12: AI Ladon hooks from up to 80 m, then tows it sideways (across its heading) to take its footing
      standoff = u.specialCd <= 0 ? 40 : RULES.ladonStandoff;
      // calling CHIMERA is near (LINK 80 %, trench dug): no towing it away from the deck
      const farOff = INFO.prepos && Math.hypot(ember.pos.x, ember.pos.z) > 75;
      if (farOff && tow.on && active !== 'LADON') { weapons.release(tow.id); tow.on = false; }
      if (tow.on && weapons.hookInfo(tow.id, hookOut)) {
        const fx = Math.sin(ember.yaw), fz = Math.cos(ember.yaw);
        let sx = fz, sz = -fx;
        if ((u.root.position.x - hookOut.point.x) * sx + (u.root.position.z - hookOut.point.z) * sz < 0) { sx = -sx; sz = -sz; }
        const r = tow.L0 + FIGHT.aiTowStretch;
        goal.set(hookOut.point.x + sx * r, 0, hookOut.point.z + sz * r);
        level.clampToArena(goal);
        steer(u, goal, dt, SPEED.LADON * 0.6);
        if (Math.hypot(ember.pos.x - u.root.position.x, ember.pos.z - u.root.position.z) < 26) tryFire(u);
        return;
      }
      if (!farOff && ember.exposed && u.specialCd <= 0 && tow.flying <= 0 && Math.hypot(ember.pos.x - u.root.position.x, ember.pos.z - u.root.position.z) <= FIGHT.aiHookRange) special(u);
    }
    if (u.id === 'KITSUNE' && ember.exposed) special(u);
    if (u.id === 'ASPIDOCHELONE' && ember.exposed && ember.state === 'slam') special(u);
    if (u.id === 'BEHEMOTH' && ember.exposed && Math.hypot(ember.pos.x - u.root.position.x, ember.pos.z - u.root.position.z) < SPECIAL.ramRange + 8) special(u);
    safeGoal(goal, standoff);
    v2.copy(u.root.position);
    safeGoal(v2, standoff);
    if (v2.distanceToSquared(u.root.position) > 0.01) goal.copy(v2);
    aiRoute(u, goal, dt);
    steer(u, goal, dt);
    rf?.vehicle(u, dt, false, ember); // R19 (TEEN): BOOST and the vehicle's trick
    tryFire(u);
  }
  /** AI in the standing form: walk in to melee reach of its Ridgeback and strike; shoot the alternate attack on the way;
   *  run from a bulge or a slam wind-up like everyone */
  function aiStand(u: MachineUnit, dt: number): void {
    const F = fs[u.id];
    if (F.mel >= 0) return;
    if (brawl && brawl.drive(u, dt)) return; // R22 (mil): a brawl move drives the machine
    const e = ember, p = u.root.position;
    if (!live(e) || !e.exposed) { slotOf(UNIT_ORDER.indexOf(u.id) % 4, goal); steer(u, goal, dt, SPD(u.id) * STAND_MUL); return; }
    // the near side of its body, a few metres off (the Ridgeback is 35 m long: aim at its flank)
    const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
    const along = clamp((p.x - e.pos.x) * fx + (p.z - e.pos.z) * fz, -12, 12);
    const side = ((p.x - e.pos.x) * fz - (p.z - e.pos.z) * fx) >= 0 ? 1 : -1;
    goal.set(e.pos.x + fx * along + fz * side * 11, 0, e.pos.z + fz * along - fx * side * 11);
    if (e.state === 'tell') pushOut(goal, e.target, RULES.tellFlee);
    if (e.state === 'slam' || (e.windup ?? '') === 'slam') pushOut(goal, e.pos, RULES.slamFlee);
    const d = steer(u, goal, dt, SPD(u.id) * STAND_MUL);
    const close = Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < 17;
    if (brawl) {
      // R22 / R23 (mil): in reach of its body: brawl (the chain, the heavy every other set, the signature on its refill);
      // the shell and the blades block a wind-up close by; the gun only on the way in
      const danger = (e.state === 'slam' || (e.windup ?? '') === 'slam' || (e.windup ?? '') === 'sweep') && (e.windLeft ?? 9) < 0.7;
      chestV.set(p.x, p.y + 6, p.z);
      const bd = tgtOf(e).closest(chestV, fv1);
      if (bd < 14 && d < 9) brawl.aiAttack(u, e, danger); // consistency pass: in the light chain's reach (12 m + lunge)
      else if (fireCd[u.id] <= 0 && bd > 22) { aiAim(u, u.id === 'KITSUNE' ? 900 : u.id === 'BEHEMOTH' ? 340 : 60, aimPt); pull(u, aimPt, undefined); }
      return;
    }
    if (close && d < 6 && F.melCd <= 0 && e.state !== 'slam') { u.yaw = wrap(u.yaw + clamp(wrap(Math.atan2(e.pos.x - p.x, e.pos.z - p.z) - u.yaw), -0.5, 0.5)); startMelee(u); return; }
    if (fireCd[u.id] <= 0 && !close) { aiAim(u, u.id === 'KITSUNE' ? 900 : u.id === 'BEHEMOTH' ? 340 : 60, aimPt); pull(u, aimPt, undefined); }
  }
  /** R19 (cast=mil): speeds and handling (rules.ts MOBILITY); the teen cast keeps SPEED / HANDLING */
  function SPD(id: MachineId): number { return TEEN ? SPEED[id] : MOBILITY.speed[id]; }
  function HND(id: MachineId): (typeof HANDLING)[MachineId] { return TEEN ? HANDLING[id] : MOBILITY.handling[id]; }
  /** R19 (cast=mil): standing movement: faces the sight (MOBILITY.standTurn), moves camera relative with strafe and
   *  back-step, eased in about 0.25 s; u.speed = the forward share (the walk, the camera and the Ridgeback's sweep read
   *  it), mob.lat = the side share (the walk); the dash overrides the velocity for its short burst */
  function milStandMove(u: MachineUnit, dt: number): void {
    const S = mob[u.id], top = SPD(u.id) * STAND_MUL * (brawl?.blocking(u.id) ? 0.35 : 1); // R22: blocking walks slowly
    u.yaw = wrap(u.yaw + clamp(wrap(aim.yaw - u.yaw), -MOBILITY.standTurn * dt, MOBILITY.standTurn * dt));
    const planted = u.id === 'LADON' && tow.on && controls.down('brace');
    const mx = planted ? 0 : controls.moveX, my = planted ? 0 : controls.moveY, mag = Math.min(1, Math.hypot(mx, my));
    let wx = 0, wz = 0;
    if (mag > 0.08) {
      const cy = Math.cos(aim.yaw), sy = Math.sin(aim.yaw);
      const fw = my >= 0 ? my : my * MOBILITY.back, sd = mx * MOBILITY.strafe;
      wx = (sy * fw - cy * sd) * top; wz = (cy * fw + sy * sd) * top;
    }
    const k = 1 - Math.exp((-dt * 3) / MOBILITY.standAccel);
    S.vx += (wx - S.vx) * k; S.vz += (wz - S.vz) * k;
    if (S.dashT > 0) {
      const D = MOBILITY.dash, uu = 1 - S.dashT / D.time, v = (D.dist / D.time) * 2 * (1 - uu);
      S.vx = S.dx * v; S.vz = S.dz * v;
      S.dashT = Math.max(0, S.dashT - dt);
      if (S.dashT <= 0) { S.vx = S.dx * top * 0.5; S.vz = S.dz * top * 0.5; }
    }
    u.root.position.x += S.vx * dt; u.root.position.z += S.vz * dt;
    const fx = Math.sin(u.yaw), fz = Math.cos(u.yaw);
    u.speed = S.vx * fx + S.vz * fz; S.lat = -S.vx * fz + S.vz * fx;
  }
  /** R19 (cast=mil): the standing dash / side-step toward the stick (camera relative), a back-step with no stick.
   *  needDir: Space / A, which only dashes with a direction held (true = handled, no hop) */
  function dashTry(u: MachineUnit, needDir: boolean): boolean {
    const S = mob[u.id], mx = controls.moveX, my = controls.moveY, mag = Math.hypot(mx, my);
    if (needDir && mag < 0.3) return false;
    if (S.dashCd > 0 || S.dashT > 0 || fs[u.id].mel >= 0 || INFO.hop[u.id] > 0.5) { events.emit('ui', { kind: 'buzz' }); return true; }
    let dx = -Math.sin(u.yaw), dz = -Math.cos(u.yaw);
    if (mag >= 0.3) { const cy = Math.cos(aim.yaw), sy = Math.sin(aim.yaw); dx = sy * my - cy * mx; dz = cy * my + sy * mx; }
    const l = Math.hypot(dx, dz) || 1;
    S.dx = dx / l; S.dz = dz / l; S.dashT = MOBILITY.dash.time; S.dashCd = MOBILITY.dash.cd; S.iT = MOBILITY.dash.iframe;
    INFO.mob.dashes++;
    events.emit('machine.dash', { id: u.id, at: u.root.position, dx: S.dx, dz: S.dz, dodged: false });
    teach('dash', `DASH: ${keyName('dash', controls.device)} (or ${keyName('hop', controls.device)} with a direction) side-steps; it slips a hit`, 3);
    return true;
  }
  /** R6: movement relative to the camera. The stick / keys say where to go; the machine turns toward it at its own
   *  turn rate (and turn radius at speed) and drives at its own speed; pushing back past about 140 degrees backs up. */
  function playerUnit(u: MachineUnit, dt: number): void {
    if (u.disabled) { u.speed *= Math.exp(-dt * 4); return; }
    if (controls.hit('form')) { if (!changeForm(u, !isStanding(u.id))) events.emit('ui', { kind: 'buzz' }); }
    const sk = standK(u.id), F = fs[u.id];
    if (rf && sk > 0) { rf.player(u, dt); return; } // R19 (TEEN): the robot moves and fights (robotfight.ts)
    if (F.mel >= 0) return; // the melee drives the machine
    if (brawl && sk > 0) { INFO.brawl.player.standTime += dt; if (FP.k > 0.5) INFO.brawl.player.fpTime += dt; }
    if (brawl && sk > 0 && brawl.player(u, dt)) { INFO.mob.dashCd = mob[u.id].dashCd; return; } // R22 (mil): a brawl move drives it
    const spdMul = sk > 0 ? STAND_MUL : 1;
    const h = rf ? rf.handling(u.id) : HND(u.id);
    const topSpeed = rf ? rf.speed(u.id) : SPD(u.id);
    // R19 (cast=mil): a standing machine faces the sight and walks, strafes and back-steps at near full speed
    const milStand = !TEEN && sk > 0;
    if (milStand) milStandMove(u, dt);
    else {
    // R12: Ladon's stabilisers (brace) while hooked: grip, but no driving or steering
    const planted = u.id === 'LADON' && tow.on && controls.down('brace');
    const mx = planted ? 0 : controls.moveX, my = planted ? 0 : controls.moveY, mag = Math.min(1, Math.hypot(mx, my));
    if (planted) u.speed *= Math.exp(-dt * 10);
    let want = 0, diff = 0;
    if (mag > 0.08) {
      const cy = Math.cos(aim.yaw), sy = Math.sin(aim.yaw);
      // camera forward (sin, cos), right (-cos, sin)
      const wx = sy * my - cy * mx, wz = cy * my + sy * mx;
      diff = wrap(Math.atan2(wx, wz) - u.yaw);
      if (Math.abs(diff) > 2.45 && u.speed < 2) { want = -mag * topSpeed * spdMul * h.reverse; diff = wrap(diff - Math.PI); }
      else want = mag * topSpeed * spdMul * Math.max(0.15, Math.cos(Math.min(Math.abs(diff), 1.5)));
    }
    const speeding = want !== 0 && Math.sign(want) === Math.sign(u.speed || want) && Math.abs(want) > Math.abs(u.speed);
    // R19 (cast=mil): the full brake also when the stick is let go (stops in about 0.4 s)
    const rate = speeding ? h.accel : (want === 0 ? h.brake * (TEEN ? 0.45 : 1) : h.brake);
    u.speed += clamp(want - u.speed, -rate * dt, rate * dt);
    let tr = h.turn;
    if (h.radius > 0) tr = Math.min(h.turn, Math.max(h.turn * 0.45, Math.abs(u.speed) / h.radius));
    if (mag > 0.08) u.yaw = wrap(u.yaw + clamp(diff, -tr * dt, tr * dt));
    u.root.position.x += Math.sin(u.yaw) * u.speed * dt;
    u.root.position.z += Math.cos(u.yaw) * u.speed * dt;
    }
    if (rf) rf.vehicle(u, dt, true, ember); // R19 (TEEN): BOOST (DASH button) and the vehicle's trick
    // R19 (cast=mil): standing, X / D-pad down dashes; Space / A with a direction held dashes too (else it hops)
    if (milStand && controls.hit('dash')) dashTry(u, false);
    if (!TEEN && controls.hit('hop') && !(milStand && dashTry(u, true)) && hopCd[u.id] <= 0 && INFO.hop[u.id] <= 0) { hopV[u.id] = h.hop; hopCd[u.id] = HOP_COOLDOWN; events.emit('ui', { kind: 'tick' }); }
    if (!TEEN) INFO.mob.dashCd = mob[u.id].dashCd;
    if (sk > 0) {
      // R13 standing: fire = the alternate attack (the Phoenix's lance charges while held, fires on release), special = melee
      if (u.id === 'PHOENIX' && TEEN) {
        if (controls.down('fire') && fireCd[u.id] <= 0) { aimPt.copy(aim.point); altPull(u, aimPt, undefined, KID.lanceCharge); }
      } else if (brawl && !brawl.gunOk(u)) {
        // R22 (mil): a body in reach: the main button is the fists (game/milbrawl.ts); the lance charge drops
        F.charge = 0; F.down = false;
      } else if (u.id === 'PHOENIX') {
        const dn = controls.down('fire');
        if (dn && fireCd[u.id] <= 0) F.charge = Math.min(1, F.charge + dt);
        if (!dn && F.down && F.charge > 0.08 && fireCd[u.id] <= 0) { aimPt.copy(aim.point); altPull(u, aimPt, undefined, F.charge); F.charge = 0; }
        if (!dn) F.charge = 0;
        F.down = dn;
      } else if (controls.down('fire')) fireAimed(u);
      if (brawl) { /* R22 (mil): heavy / signature / block are read by game/milbrawl.ts */ }
      else if (controls.hit('special')) { if (!startMelee(u)) events.emit('ui', { kind: 'buzz' }); }
      else if (controls.hit('grab') && u.id === 'BEHEMOTH') { /* no digging while standing */ }
      return;
    }
    if (controls.down('fire')) fireAimed(u);
    if (u.id === 'BEHEMOTH' && !TEEN) {
      const i = nearestMarker(u);
      const s = i >= 0 ? level.trench[i] : null;
      const nearM = s && Math.hypot(s.pos.x - u.root.position.x, s.pos.z - u.root.position.z) <= LEVEL.digRange;
      if (nearM && s && (controls.down('special') || controls.down('grab'))) { level.dig(s.side, dt); digT.BEHEMOTH = 0.3; u.speed *= Math.exp(-dt * 8); }
      else if (controls.hit('special')) special(u);
    } else if (controls.hit('special')) special(u);
  }

  // ------------------------------------------------------------------ phases
  function placeArrowhead(cx: number, cz: number): void {
    const off: Record<MachineId, [number, number]> = { KITSUNE: [0, 14], BEHEMOTH: [-17, 0], LADON: [17, 0], PHOENIX: [-32, -14], ASPIDOCHELONE: [32, -14] };
    for (const id of UNIT_ORDER) {
      const u = units[id];
      u.root.position.set(cx + off[id][0], 0, cz + off[id][1]);
      u.yaw = 0; u.speed = 0; INFO.hop[id] = 0; hopV[id] = 0; hopCd[id] = 0;
      place(u);
    }
  }
  function computeCallPoses(): void {
    for (const id of UNIT_ORDER) {
      const c = call[id];
      c.toYaw = combine.startPose(id, site, c.to);
      // where the AI waits once LINK passes 80 %: a little further out than the start pose, inside the clear site
      const dx = c.to.x - site.pos.x, dz = c.to.z - site.pos.z, d = Math.hypot(dx, dz) || 1;
      const clearR = level.siteClear?.r ?? ctx.planInfo.site.radius;
      const out = clamp(clearR - d - 4, 0, 10);
      c.prep.set(c.to.x + (dx / d) * out, 0, c.to.z + (dz / d) * out);
    }
  }
  function resetAll(): void {
    level.reset(); machines.reset(); horde.reset(); chimera.reset(); combine.reset(); hud.reset(); fxcam.reset(); weapons.reset();
    cut.on = false; INFO.cut.on = false; INFO.cut.stage = ''; INFO.cut.kind = ''; hiddenE.length = 0; endTitan(); INFO.formSaves = 0;
    teenCut?.clear(); chimCarry = 0; wonCall = '';
    rf?.reset(); // R19: no move, dash or knock-back carries over
    brawl?.reset();
    for (const id of UNIT_ORDER) milTurn[id] = { last: -99, until: -1 }; // (mil brawl turns)
    mt?.reset();
    ember = focusE();
    embers[0].coreMax = FIGHT.coreMax; embers[0].coreHp = FIGHT.coreMax; INFO.coreHp = FIGHT.coreMax; INFO.coreMax = FIGHT.coreMax;
    if (TEEN && embers[0].spawn) {
      // R17: wave 1 with the kid tune (slow wind-ups, light hits) and a smaller core
      // round 6: mode=boss brings KING CRAG instead (one giant, lots of health); kind=<name> forces every spawn's kind
      const k = kidWave(1), kd: MonsterKind = BOSS ? 'boss' : FORCE_KIND || 'ridgeback';
      const c = Math.round(FIGHT.coreMax * KID.coreScale * (BOSS ? KID_BOSS.hpK : KINDS[kd].hp));
      embers[0].spawn(v1.copy(embers[0].pos), c, BOSS ? { speed: KID_BOSS.speed, tells: KID_BOSS.tells, damage: KID_BOSS.damage, heat: 0, hunt: true } : { speed: k.speed, tells: k.tells, damage: k.damage, heat: k.heat, hunt: false }, kd);
      INFO.coreHp = c; INFO.coreMax = c;
      kindQ.length = 0; seenKinds.clear(); seenKinds.add(kd); INFO.spawnedKinds.length = 0; INFO.spawnedKinds.push(kd); INFO.waveKinds = [kd];
      lastBossPh = 0; INFO.bossPhase = 0; bossIntro = BOSS;
    }
    for (const id of UNIT_ORDER) { downT[id] = 0; INFO.kidDown[id] = 0; }
    kidHook.t = 0; kidHook.id = 0; tipGap = 0;
    tmeter = 0; TT.hp = TITAN.hp; TT.power = 0; TT.fin = 0; TT.splitT = -1; INFO.titan.meter = 0; chimera.root.rotation.x = 0;
    for (const m of weapons.meshes) m.visible = true;
    // horde: wave 1, the taught first kill
    H.wave = 1; H.cleared = 0; H.kills = 0; H.queue = 0; H.cap = 1; H.inWave = true; H.breather = 0; H.firstKill = 0; H.spawnT = 0;
    H.pendingSwarm = 0; H.charge = 0; H.splits = 0; H.spawnIdx = 0; H.endTime = 0; H.best = readBest(); heldE = null; strikeE = null;
    INFO.wave = 1; INFO.kills = 0; INFO.alive = 1; INFO.splits = 0;
    tow.on = false; tow.id = 0; tow.tension = 0; tow.footing = 1; tow.over = 0; tow.flying = 0; INFO.tow.on = false;
    aspCannonCd = 0; drumCd = 0; strikeCd = 0; heldT = 0; chimGun = 0; resetChim();
    for (const k in taught) delete taught[k];
    for (const id of UNIT_ORDER) { lastFire[id] = -9; repairT[id] = 0; digT[id] = 0; INFO.squadFlash[id] = 0; INFO.squadWord[id] = 'MOVING'; }
    ctx.fx.reset('play'); ctx.director.release(); ctx.director.reset();
    winCard = false;
    link = 0; linkFull = false; damageTaken = 0; result = 'none'; struck = false; pulses = 0; shellT = 0;
    INFO.guardT = 0; INFO.guardCd = 0; INFO.perfectT = 0; INFO.buildIntegrity = 300; INFO.coverHits = 0; INFO.tellHits = 0; INFO.staggers = 0;
    INFO.tapResult = 0; INFO.tapAge = 9; INFO.prepos = false; INFO.hurtAge = 9; INFO.tellKind = ''; INFO.tellLeft = 0;
    for (const id of UNIT_ORDER) { fireCd[id] = 0; const n = aiNav[id]; n.t = 0; n.path = null; n.wp = 0; n.age = 0; }
    for (const id of UNIT_ORDER) { const F = fs[id]; F.cd = 0; F.mel = -1; F.melCd = 0; F.altT = -1; F.charge = 0; kb[id].set(0, 0, 0); }
    phxAlt = RULES.phoenixAlt;
    if (ALL_STAND) { phxAlt = 0; for (const id of UNIT_ORDER) machines.snapForm?.(id, true); }
    for (const k in coverCd) coverCd[k] = 0;
    active = 'KITSUNE'; chimeraWeapon = 0; aim.lockOn = false;
    placeArrowhead(LEVEL.start[0], LEVEL.start[2]);
    computeCallPoses();
    fxcam.chase(units[active].root, 'vehicle');
    hud.card(null);
  }
  /** fixer 2: the player's machine is too far from its start pose to make the call drive in time */
  function callFar(): boolean {
    const p = units[active].root.position, c = call[active].to;
    return !units[active].disabled && Math.hypot(p.x - c.x, p.z - c.z) > CALL_FAR;
  }
  function enterCall(): void {
    setPhase('call');
    callStartT = time;
    // horde (R15): LINK empties at the call and fills again from damage; the machines' health is kept for the split
    link = 0; linkFull = false;
    for (const id of UNIT_ORDER) H.hpAt[id] = units[id].disabled ? 35 : units[id].hp;
    // R13: everyone back in the vehicle before the drive (the change plays during the drive; the build waits for it)
    for (const id of UNIT_ORDER) { fs[id].mel = -1; fs[id].cd = 0; if (isStanding(id)) machines.setForm?.(id, false); }
    INFO.callDrive = -1; INFO.enterToChimera = -1;
    for (const k in INFO.parkAt) delete INFO.parkAt[k];
    events.emit('combine.call', { site: site.pos });
    events.emit('ui', { kind: 'ready' });
    keysTurned = 0;
    for (let i = 0; i < UNIT_ORDER.length; i++) { callBlockT[i] = 0; callYieldT[i] = 0; callYieldTo[i] = -1; }
    computeCallPoses();
    for (const id of UNIT_ORDER) {
      const u = units[id], c = call[id];
      if (u.disabled) { u.disabled = false; u.hp = Math.max(u.hp, 50); }
      c.parked = false;
      INFO.hop[id] = 0; hopV[id] = 0;
      // a route round the level's solids (the Phoenix flies straight over)
      c.wp = 0;
      if (id === 'PHOENIX') c.path = [c.to.x, c.to.z];
      else { buildGrid(level, bodies[id].r + 0.6, (sd) => sd.kind === 'berm'); c.path = findPath(u.root.position.x, u.root.position.z, c.to.x, c.to.z); }
      const d = Math.hypot(c.to.x - u.root.position.x, c.to.z - u.root.position.z);
      events.emit('call.boost', { id, from: u.root.position, to: c.to, seconds: Math.min(CALL_PARK, Math.max(0.8, d / CALL_TOP)) });
    }
  }
  /** R1 b + R2: every machine is boosted to its start pose, steering round the others; the Phoenix flies over */
  const callPrev = UNIT_ORDER.map(() => new THREE.Vector3());
  const callPrevYaw = UNIT_ORDER.map(() => 0);
  /** fixer 2 (R2): the hard footprint guard of the call drive. The capsules sit inside the footprints, so two machines
   *  whose paths crossed could still put a corner 1.09 m into each other (scenario C). After every move, a pair of
   *  ground machines whose oriented footprints overlap is pulled apart by undoing the move of the one that was closing
   *  in faster (a parked machine never gives way): it stops for that tick and steers round next tick. */
  /** unit index k's footprint overlaps any other ground machine's now */
  function overlapsAny(k: number): boolean {
    const uk = units[UNIT_ORDER[k]], pk = uk.root.position;
    for (let j = 0; j < UNIT_ORDER.length; j++) {
      if (j === k) continue;
      const uj = units[UNIT_ORDER[j]];
      if (!uj.inVehicle || flying(uj.id)) continue;
      if (rectDepth(bodies[uk.id], pk.x, pk.z, uk.yaw, bodies[uj.id], uj.root.position.x, uj.root.position.z, uj.yaw, GUARD_PAD) > 0) return true;
    }
    return false;
  }
  function footprintGuard(): void {
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      for (let i = 0; i < UNIT_ORDER.length; i++) {
        const ui = units[UNIT_ORDER[i]];
        if (!ui.inVehicle || flying(ui.id)) continue;
        for (let j = i + 1; j < UNIT_ORDER.length; j++) {
          const uj = units[UNIT_ORDER[j]];
          if (!uj.inVehicle || flying(uj.id)) continue;
          const pi = ui.root.position, pj = uj.root.position;
          const depthNow = rectDepth(bodies[ui.id], pi.x, pi.z, ui.yaw, bodies[uj.id], pj.x, pj.z, uj.yaw, GUARD_PAD);
          if (depthNow <= 0) continue;
          // fight integrator (fix b): two machines that already touched when the call began (the fight's capsules let
          // footprint corners meet) froze for the whole drive, since every move was undone. A move that does not
          // deepen the overlap is allowed, so they come apart.
          if (depthNow <= rectDepth(bodies[ui.id], callPrev[i].x, callPrev[i].z, callPrevYaw[i], bodies[uj.id], callPrev[j].x, callPrev[j].z, callPrevYaw[j], GUARD_PAD) + 1e-4) continue;
          any = true;
          const dx = pj.x - pi.x, dz = pj.z - pi.z, dl = Math.hypot(dx, dz) || 1;
          const appI = ((pi.x - callPrev[i].x) * dx + (pi.z - callPrev[i].z) * dz) / dl;
          const appJ = -((pj.x - callPrev[j].x) * dx + (pj.z - callPrev[j].z) * dz) / dl;
          const parkI = call[ui.id].parked, parkJ = call[uj.id].parked;
          let first = parkI ? j : parkJ ? i : appI >= appJ ? i : j;
          for (let tries = 0; tries < 2; tries++) {
            const k = first, uk = units[UNIT_ORDER[k]];
            if (!call[uk.id].parked) {
              // first keep the sliding part of the move (it steers round), drop only the part that closes in
              const sg = k === i ? -1 : 1, nx = (sg * dx) / dl, nz = (sg * dz) / dl, p = uk.root.position;
              const mx = p.x - callPrev[k].x, mz = p.z - callPrev[k].z, into = mx * nx + mz * nz;
              if (into < 0) { p.x -= into * nx; p.z -= into * nz; }
              if (rectDepth(bodies[ui.id], pi.x, pi.z, ui.yaw, bodies[uj.id], pj.x, pj.z, uj.yaw, GUARD_PAD) > 0) {
                // head-on: side-step along the contact (away from the other's centre line) at the move's length;
                // else stop for this tick
                p.x = callPrev[k].x; p.z = callPrev[k].z; uk.yaw = callPrevYaw[k];
                let tx = -nz, tz = nx;
                const ox = k === i ? pj.x : pi.x, oz = k === i ? pj.z : pi.z;
                if (tx * (p.x - ox) + tz * (p.z - oz) < 0) { tx = -tx; tz = -tz; }
                const m = Math.max(0.3, Math.hypot(mx, mz));
                p.x += tx * m; p.z += tz * m;
                if (rectDepth(bodies[ui.id], pi.x, pi.z, ui.yaw, bodies[uj.id], pj.x, pj.z, uj.yaw, GUARD_PAD) > 0 || overlapsAny(k)) {
                  p.x = callPrev[k].x; p.z = callPrev[k].z; uk.speed *= 0.5;
                }
              }
            }
            if (rectDepth(bodies[ui.id], pi.x, pi.z, ui.yaw, bodies[uj.id], pj.x, pj.z, uj.yaw, GUARD_PAD) <= 0) break;
            first = first === i ? j : i;
          }
        }
      }
      if (!any) break;
    }
  }
  /** fight integrator 29 Nov (fix b): in cold runs two machines whose call routes cross (Kitsune and Aspidochelone side
   *  by side east of the deck), or a machine whose route runs over a machine already parked (Ladon over the Phoenix's
   *  spot), jammed in the footprint guard and never parked, so the build started at the deadline under the white flash.
   *  Now a machine blocked for 0.25 s gives way: to a lower-numbered machine still driving it steps aside, perpendicular
   *  to that machine's route; round a parked one it slides along its edge toward its own spot; for 0.7 s, then drives on. */
  const callBlockT = UNIT_ORDER.map(() => 0), callYieldT = UNIT_ORDER.map(() => 0), callYieldTo = UNIT_ORDER.map(() => -1);
  function callYield(i: number, dt: number): boolean {
    const u = units[UNIT_ORDER[i]], p = u.root.position;
    if (callYieldT[i] <= 0 && callBlockT[i] > 0.25) {
      let best = -1, bd = Infinity;
      for (let j = 0; j < UNIT_ORDER.length; j++) {
        const o = units[UNIT_ORDER[j]];
        if (j === i || !o.inVehicle || flying(o.id)) continue;
        if (!call[o.id].parked && j > i) continue;
        const d = Math.hypot(o.root.position.x - p.x, o.root.position.z - p.z) - bodies[o.id].reach - bodies[u.id].reach;
        if (d < 4 && d < bd) { bd = d; best = j; }
      }
      if (best >= 0) { callYieldT[i] = 0.7; callYieldTo[i] = best; callBlockT[i] = 0; }
    }
    if (callYieldT[i] <= 0) return false;
    callYieldT[i] -= dt;
    const o = units[UNIT_ORDER[callYieldTo[i]]], oc = call[o.id], me = call[u.id];
    let sx: number, sz: number;
    if (oc.parked) {
      let nx = p.x - o.root.position.x, nz = p.z - o.root.position.z;
      const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
      sx = -nz; sz = nx;
      if ((me.to.x - p.x) * sx + (me.to.z - p.z) * sz < 0) { sx = -sx; sz = -sz; }
      sx += nx * 0.4; sz += nz * 0.4;
      const l = Math.hypot(sx, sz) || 1; sx /= l; sz /= l;
    } else {
      let gx = oc.to.x - o.root.position.x, gz = oc.to.z - o.root.position.z;
      const gl = Math.hypot(gx, gz) || 1; gx /= gl; gz /= gl;
      sx = -gz; sz = gx;
      if ((p.x - o.root.position.x) * sx + (p.z - o.root.position.z) * sz < 0) { sx = -sx; sz = -sz; }
    }
    u.speed = 10;
    p.x += sx * 10 * dt; p.z += sz * 10 * dt;
    // face along the side-step (a machine does not crab sideways)
    const want = Math.atan2(sx, sz);
    u.yaw = wrap(u.yaw + clamp(wrap(want - u.yaw), -3 * dt, 3 * dt));
    return true;
  }
  function callDrive(dt: number): void {
    const left = Math.max(0.6, CALL_PARK - phaseTime);
    for (let i = 0; i < UNIT_ORDER.length; i++) { callPrev[i].copy(units[UNIT_ORDER[i]].root.position); callPrevYaw[i] = units[UNIT_ORDER[i]].yaw; }
    for (let ui = 0; ui < UNIT_ORDER.length; ui++) {
      const id = UNIT_ORDER[ui];
      const u = units[id], c = call[id], p = u.root.position;
      if (c.parked) { u.speed = 0; continue; }
      if (id !== 'PHOENIX' && callYield(ui, dt)) continue;
      // next waypoint of the route; the last one is the start pose
      while (c.wp < c.path.length / 2 - 1 && Math.hypot(c.path[c.wp * 2] - p.x, c.path[c.wp * 2 + 1] - p.z) < 5) c.wp++;
      const last = c.wp >= c.path.length / 2 - 1;
      let rest = 0;
      for (let i = c.wp; i < c.path.length / 2 - 1; i++) rest += Math.hypot(c.path[i * 2 + 2] - c.path[i * 2], c.path[i * 2 + 3] - c.path[i * 2 + 1]);
      const gx = last ? c.to.x : c.path[c.wp * 2], gz = last ? c.to.z : c.path[c.wp * 2 + 1];
      const dx = gx - p.x, dz = gz - p.z, d = Math.hypot(dx, dz) + rest;
      const yawErr = wrap(c.toYaw - u.yaw);
      if (id === 'PHOENIX') {
        // flies at altitude straight over everything, then settles onto its spot
        const spGoal = Math.min(Math.max(SPEED.PHOENIX, (d / left) * 1.3), CALL_TOP, 1 + d * 2.5);
        // integrator (R2): ease the speed (the chassis leans with it; a jump in speed swung the tail 1.5 m in a step)
        const sp = u.speed + clamp(spGoal - u.speed, -160 * dt, 150 * dt);
        const m = Math.min(d, Math.max(0, sp) * dt);
        if (d > 1e-3) { p.x += (dx / d) * m; p.z += (dz / d) * m; }
        const travel = d > 2 ? Math.atan2(dx, dz) : c.toYaw;
        const blend = smooth(1 - d / 16);
        const want = wrap(travel + wrap(c.toYaw - travel) * blend);
        u.yaw = wrap(u.yaw + clamp(wrap(want - u.yaw), -3 * dt, 3 * dt));
        const g = level.groundY(p.x, p.z);
        // fight integrator (fix b): it hovers over its spot while a ground machine is still driving past it (its spot is
        // on Ladon's route from the east), then settles
        let busy = false;
        if (phaseTime < 2.6) for (const oid of UNIT_ORDER) { if (oid === 'PHOENIX' || call[oid].parked) continue; const q = units[oid].root.position; if (Math.hypot(q.x - c.to.x, q.z - c.to.z) < 22) busy = true; }
        const alt = busy ? Math.max(RULES.phoenixAlt * 0.6, RULES.phoenixAlt * smooth(d / 18)) : RULES.phoenixAlt * smooth(d / 18);
        const curAlt = p.y - g;
        p.y = g + Math.max(alt, curAlt - 9 * dt); // never drops faster than 9 m/s
        u.speed = sp;
        if (d < 0.05 && Math.abs(yawErr) < 0.02 && p.y - g < 0.05) { p.set(c.to.x, g, c.to.z); u.yaw = c.toYaw; c.parked = true; INFO.parkAt[id] = phaseTime; }
        u.root.rotation.set(0, u.yaw, 0);
        continue;
      }
      if (last && d < 3) {
        // docking: slide the last metres and turn onto the start heading (no pop)
        const k = 1 - Math.exp(-dt * 14);
        const m = Math.min(d, Math.max(d * k, 3 * dt));
        if (d > 1e-4) { p.x += (dx / d) * m; p.z += (dz / d) * m; }
        u.yaw = wrap(u.yaw + clamp(yawErr * k * 1.6, -3 * dt, 3 * dt));
        u.speed = m / dt;
        if (d < 0.04 && Math.abs(yawErr) < 0.02) { p.x = c.to.x; p.z = c.to.z; u.yaw = c.toYaw; c.parked = true; u.speed = 0; INFO.parkAt[id] = phaseTime; }
        continue;
      }
      // boosted drive: speed to make the park time, steering with avoidance; the heading turns onto the start
      // heading over the last 14 m while the machine keeps sliding toward its spot
      const sp = clamp((d / left) * 1.3, SPEED[id] * 1.2, CALL_TOP);
      const cap = 4 + d * 4;
      const dl = Math.hypot(dx, dz) || 1;
      avoid(u, dx / dl, dz / dl, v3);
      let mx = dx / dl + v3.x, mz = dz / dl + v3.z;
      const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
      const travel = Math.atan2(mx, mz);
      const blend = last ? smooth(1 - (d - 3) / 14) : 0;
      const want = wrap(travel + wrap(c.toYaw - travel) * blend);
      const turn = 3.2 * dt;
      u.yaw = wrap(u.yaw + clamp(wrap(want - u.yaw), -turn, turn));
      const face = blend > 0.01 ? 1 : Math.max(0.2, Math.cos(wrap(travel - u.yaw)));
      const target = Math.min(sp, cap) * face;
      u.speed += clamp(target - u.speed, -60 * dt, 40 * dt);
      // move along the steering direction (crab allowed while turning onto the start heading)
      p.x += mx * u.speed * dt; p.z += mz * u.speed * dt;
    }
    resolveContacts();
    // R2: no machine moves more than 1.2 m in one 1/60 s step, push-outs included
    for (let i = 0; i < UNIT_ORDER.length; i++) {
      const p = units[UNIT_ORDER[i]].root.position, q0 = callPrev[i];
      const mx = p.x - q0.x, mz = p.z - q0.z, m = Math.hypot(mx, mz), lim = 1.1 * dt * 60;
      if (m > lim) { p.x = q0.x + (mx / m) * lim; p.z = q0.z + (mz / m) * lim; }
    }
    footprintGuard();
    for (const id of UNIT_ORDER) if (id !== 'PHOENIX') place(units[id]);
    // blocked: barely moved this tick while not parked and not yet at its spot
    for (let i = 0; i < UNIT_ORDER.length; i++) {
      const id = UNIT_ORDER[i], c = call[id], p = units[id].root.position;
      const moved = Math.hypot(p.x - callPrev[i].x, p.z - callPrev[i].z), far = Math.hypot(c.to.x - p.x, c.to.z - p.z);
      if (!c.parked && far > 3 && moved < 0.05 && callYieldT[i] <= 0) callBlockT[i] += dt; else callBlockT[i] = Math.max(0, callBlockT[i] - dt);
    }
  }
  function startBuild(): void {
    setPhase('build');
    INFO.callDrive = time - callStartT;
    let snapped = false;
    for (const id of UNIT_ORDER) {
      const u = units[id], c = call[id];
      // any machine not parked by the hard limit is placed (rare; logged in the state for the R2 testers)
      // integrator (R1): a machine not parked by the deadline is NOT snapped (a pop): its modules leave from where they
      // are and the combine's start blend carries them into the plan's first frame. parkAt -1 marks it for testers.
      // fixer 29 Nov (R2): a machine still far out at the deadline (a player machine 135 to 270 m away blended in
      // through the others and the ground) is cut to its start pose under a white flash, like the skip
      if (!c.parked) { INFO.parkAt[id] = -1; snapped = true; }
      u.root.position.copy(c.to); u.yaw = c.toYaw; u.speed = 0; INFO.hop[id] = 0;
      place(u);
      u.root.updateMatrixWorld(true);
    }
    if (snapped) ctx.fx.post.flash(1, 0xffffff, 2.5);
    INFO.guardT = 0; INFO.guardCd = 0; INFO.perfectT = 0; INFO.buildIntegrity = 300; INFO.tellHits = 0; tellCancelled = false;
    skipArmed = false; INFO.skipHold = 0;
    combine.start(site);
    for (const e of embers) if (live(e)) e.setMode('build', site.pos);
    fxcam.playCombine(site, combine.duration || ctx.planInfo.duration);
  }
  /** R3: the live build. J covering fire from every gun module, K shell guard, Space taps, hold Enter skips */
  function buildPlay(dt: number): void {
    INFO.perfectT = Math.max(0, INFO.perfectT - dt);
    INFO.guardCd = Math.max(0, INFO.guardCd - dt);
    if (INFO.guardT > 0) { INFO.guardT -= dt; if (INFO.guardT <= 0) { INFO.guardT = 0; setGuard(false); } }
    if (controls.hit('hop')) combine.tap();
    // fixer 2: the skip counts only a press that began during the build (holding Enter through the call skipped it all)
    if (controls.hit('call')) skipArmed = true;
    if (!controls.down('call')) skipArmed = false;
    INFO.skipHold = skipArmed ? Math.min(1, controls.held('call') / RULES.skipHold) : 0;
    if (skipArmed && controls.held('call') >= RULES.skipHold) combine.skip();
    if (controls.hit('special')) {
      if (INFO.guardCd <= 0) { INFO.guardT = INFO.guardOn; INFO.guardCd = INFO.guardMax; setGuard(true); }
      else events.emit('ui', { kind: 'buzz' });
    }
    INFO.covering = controls.down('fire');
    if (INFO.covering && ember.state !== 'dead') coverFire(dt);
    else for (const k of ctx.planInfo.gunKeys) coverCd[k] = Math.max(0, (coverCd[k] ?? 0) - dt);
  }
  function setGuard(on: boolean): void {
    if (combine.guard) combine.guard(on);
    else events.emit('combine.guard', { on, at: site.pos, cooldown: INFO.guardCd });
  }
  function coverFire(dt: number): void {
    // aim: the body when up, the bulge in a tell, the tremor head while burrowed
    const up = ember.exposed;
    if (up) ember.aimPoint(v1);
    else if (ember.state === 'tell') v1.set(ember.target.x, level.groundY(ember.target.x, ember.target.z) + 0.5, ember.target.z);
    else v1.set(ember.pos.x, level.groundY(ember.pos.x, ember.pos.z) + 0.5, ember.pos.z);
    const mult = 0.6 * (INFO.perfectT > 0 ? 2 : 1);
    for (const key of ctx.planInfo.gunKeys) {
      coverCd[key] = (coverCd[key] ?? 0) - dt;
      if (coverCd[key] > 0) continue;
      const fam = key.split('#')[0];
      const spec = COVER[fam] ?? COVER_DEFAULT;
      if (!muzzleOf(key, v2, v3)) { coverCd[key] = 0.1; continue; }
      coverCd[key] = spec.gap;
      o1.set(v1.x + rng.gauss() * 1.2, v1.y + rng.gauss() * 0.8, v1.z + rng.gauss() * 1.2);
      const unit = ownerOf(key), kind = COVER_KIND[fam] ?? 'gunpod';
      aimIn.point = o1; aimIn.dir = null;
      const o = fo0(); o.damage = spec.damage * mult; o.lock = kind === 'rocket' && up ? tgtOf(ember) : null;
      weapons.fire(kind, v2, aimIn, COVER_OWNER[unit], o);
      events.emit('combine.cover', { key, from: v2, to: o1, hit: true, amount: spec.damage * mult, perfect: INFO.perfectT > 0 });
    }
  }
  /** a gun module's world muzzle: the combine's answer, else the module's own muzzle point, else its box centre */
  function muzzleOf(key: string, outPos: THREE.Vector3, outDir: THREE.Vector3): boolean {
    if (combine.gunMuzzle) return combine.gunMuzzle(key, outPos, outDir);
    const m = machines.modules[key];
    if (!m) return false;
    m.obj.updateWorldMatrix(true, false);
    if (!(machines.moduleMuzzle && machines.moduleMuzzle(key, outPos))) outPos.set(0, 0, m.piece.size[2] * 0.5);
    outPos.applyMatrix4(m.obj.matrixWorld);
    outDir.subVectors(v1, outPos).normalize();
    return true;
  }
  /** R16: the call (TEEN): no drive under fire, no build integrity: the five are cut to their start poses under a white
   *  flash and the build plays as a short frozen-world cutscene, then a hero pose and the name card */
  function startCutChimera(): void {
    callStartT = time;
    link = 0; linkFull = false;
    for (const id of UNIT_ORDER) H.hpAt[id] = units[id].disabled ? 35 : units[id].hp;
    if (tow.on) { weapons.release(tow.id); tow.on = false; INFO.tow.on = false; }
    INFO.callDrive = 0; INFO.enterToChimera = -1;
    for (const k in INFO.parkAt) delete INFO.parkAt[k];
    setPhase('build');
    computeCallPoses();
    for (const id of UNIT_ORDER) {
      const u = units[id], c = call[id];
      fs[id].mel = -1; fs[id].cd = 0; kb[id].set(0, 0, 0);
      if (u.disabled) { u.disabled = false; u.hp = Math.max(u.hp, 50); }
      machines.snapForm?.(id, false);
      brawl?.reset(id);
      rf?.reset(id); // round 5 integrator: a robot snapped out mid-move kept rs.move: rf.busy() refused STAND UP for good after the split
      u.root.position.copy(c.to); u.yaw = c.toYaw; u.speed = 0; INFO.hop[id] = 0; hopV[id] = 0; rideAt[id] = NaN;
      c.parked = true; INFO.parkAt[id] = 0;
      place(u);
      u.root.updateMatrixWorld(true);
    }
    // an Ember standing where the beast forms would clip into it: hidden for the cutscene (it dives away after)
    hiddenE.length = 0;
    for (const e of embers) {
      if (!live(e) || !e.root.visible) continue;
      if (Math.hypot(e.pos.x - site.pos.x, e.pos.z - site.pos.z) < ctx.planInfo.site.radius + 8) { e.root.visible = false; hiddenE.push(e); }
    }
    // round 3: Scuttlers standing in the build area step out of it (they clipped into the forming beast)
    swarm.clearArea?.(site.pos, ctx.planInfo.site.radius + 10);
    INFO.guardT = 0; INFO.guardCd = 0; INFO.perfectT = 0; INFO.buildIntegrity = 300; INFO.tellHits = 0; tellCancelled = false;
    skipArmed = false; INFO.skipHold = 0; shellT = 0; aim.lockOn = false;
    ctx.fx.post.flash(1, 0xffffff, 2.5);
    events.emit('combine.call', { site: site.pos });
    chimCarry = 0; wonCall = '';
    if (teenCut) {
      // round 4: no modules and no baked plan: CHIMERA stands at the site (every part hidden) and the five teen vehicles
      // race in and become its parts (combine/teencut.ts)
      beastSite.pos.copy(site.pos); beastSite.yaw = TITAN_FACE.yaw;
      chimera.begin(beastSite);
      chimera.integrity = INFO.buildIntegrity;
      teenCut.start(beastSite);
      beginCut('chimera');
      if (fxcam.playTeenCut) fxcam.playTeenCut('combine', beastSite, teenCut.wakeAt + CUT_HERO);
      return;
    }
    combine.start(site);
    beginCut('chimera');
    if (fxcam.playCut) fxcam.playCut('chimera', site, combine.duration || ctx.planInfo.duration);
    else fxcam.playCombine(site, combine.duration || ctx.planInfo.duration);
  }
  function beginCut(kind: 'chimera' | 'titan' | 'split'): void {
    cut.on = true; cut.kind = kind; cut.t = 0; cut.stage = 'build'; cut.heroT = 0;
    // round 3: frozen fireballs, tracers and smoke would hang in the shots: the weapons module is hidden until play
    for (const m of weapons.meshes) m.visible = false;
    const C = INFO.cut; C.on = true; C.kind = kind; C.t = 0; C.stage = 'build'; C.skipped = false;
    say('', 0);
    events.emit('cut.start', { kind, at: kind === 'chimera' ? site.pos : chimera.pos });
    INFO.cut.split = kind === 'split';
  }
  /** the build is done: CHIMERA stands (the world still frozen), hero shot and name card */
  function cutHeroChimera(skipped: boolean): void {
    setPhase('chimera');
    checkpoint = 'chimera';
    // round 4 (TEEN): CHIMERA has stood at the site since the call (its parts snapped on one by one)
    if (!teenCut) chimera.begin(site);
    chimera.integrity = INFO.buildIntegrity;
    resetChim();
    cut.stage = 'hero'; cut.heroT = 0; INFO.cut.stage = 'hero';
    if (!skipped) {
      events.emit('cut.hero', { kind: 'chimera', at: chimera.pos });
      fxcam.cutHero?.();
      hud.nameCard?.('CHIMERA', 'five machines, one beast', CUT_HERO + 1);
    }
  }
  function startCutTitan(): void {
    if (!titan) return;
    INFO.titan.calls++; tmeter = 0; INFO.titan.meter = 0;
    TT.at.copy(chimera.pos); TT.at.y = level.groundY(TT.at.x, TT.at.z); TT.yaw = TITAN_FACE.yaw; TT.fx = 0;
    chimera.guard?.(false);
    // the beast turns to face the cutscene camera (a hard cut hides it); the giant forms facing the same way
    chimera.yaw = TT.yaw; chimera.root.rotation.y = TT.yaw;
    // nothing may stand inside the giant as it forms: monsters near the spot are hidden (they dive away after it),
    // crawlers step out of the ring
    hiddenE.length = 0;
    for (const e of embers) {
      if (!live(e) || !e.root.visible) continue;
      if (Math.hypot(e.pos.x - TT.at.x, e.pos.z - TT.at.z) < 46) { e.root.visible = false; hiddenE.push(e); }
    }
    swarm.clearArea?.(TT.at, 34);
    beginCut('titan');
    if (fxcam.playCut) fxcam.playCut('titan', site, TITAN_LEN);
  }
  /** the five machine colours (Kitsune blue, Behemoth red, Ladon green, Phoenix gold, Aspidochelone violet) */
  const FIVE = [0x5a8cff, 0xe03a4e, 0x3fd497, 0xffd640, 0xa585ff];
  /** round 3: the titan cutscene (frozen world, about 5.4 s, skippable): CHIMERA rears up and flashes, a burst of light
   *  in the five machine colours, the giant rises through it (folded, then up) into the hero pose with its wings spread,
   *  the name card. The giant forms facing the camera, which looks east over the harbour. */
  function titanCutTick(dt: number, skip: boolean): void {
    if (!titan) { endCut(skip); return; }
    const t = skip ? TITAN_LEN : cut.t, fx = ctx.fx, A = TT.at;
    const beat = (at: number): boolean => { if (TT.fx < at * 100 && t >= at) { TT.fx = at * 100; return !skip; } return false; };
    if (t < TCUT.swap) {
      chimera.update(dt, { move: 0, turn: 0 });
      // it rears up (front end up on the hind feet), shaking, and flashes twice
      const r = smooth(t / 0.7);
      chimera.root.rotation.x = -0.32 * r + 0.02 * Math.sin(t * 40) * r;
      chimera.root.position.y = A.y + 4.2 * r;
      titan.transform(0.3, A, TT.yaw);
      for (const fl of [0.35, 0.85]) if (beat(fl)) {
        fx.post.flash(0.16, 0xeaf4ff, 5);
        chimera.headPos(v1); fx.glint(v1, { size: 16, color: 0xffffff, intensity: 4, life: 0.25 });
        fx.ring(v1, { radius: 14, color: 0xcfe4ff, life: 0.5, width: 2, intensity: 2.6 });
        ctx.cue('stab', { gain: 0.7 });
      }
      // the five colours burst out of it, one after another, as tall columns of light round the beast
      for (let i = 0; i < 5; i++) if (beat(TCUT.burst + i * 0.17)) {
        const a = TT.yaw + (i - 2) * 1.0, c = FIVE[i];
        v1.set(A.x + Math.sin(a) * 13, A.y, A.z + Math.cos(a) * 13);
        fx.ring(v1, { ground: true, radius: 14, color: c, life: 1.0, width: 3.5, intensity: 3.5 });
        for (let h = 0; h < 8; h++) { v2.set(v1.x, v1.y + 2 + h * 4, v1.z); fx.glint(v2, { size: 14 - h, color: c, intensity: 4.5, life: 0.7 + h * 0.06 }); }
        v2.set(v1.x, v1.y + 10, v1.z); fx.light(v2, { color: c, intensity: 300, range: 70, life: 0.9 });
        fx.sparks(v1, v3.set(0, 1, 0), { count: 70, speed: 40, spread: 0.35, size: 0.45, life: 1.0, color: c, color2: 0xffffff });
        fx.ring(v2.set(v1.x, v1.y + 16, v1.z), { radius: 8, color: c, life: 0.6, width: 2, intensity: 3.5 });
        ctx.cue('lock', { size: 1 });
      }
    } else {
      if (beat(TCUT.swap)) {
        // the swap, under a warm flash: CHIMERA gone, the giant crouched in a ring of the five colours
        fx.post.flash(0.55, 0xfff4dc, 3);
        for (let i = 0; i < 5; i++) fx.ring(A, { ground: true, radius: 18 + i * 7, color: FIVE[i], life: 1.1, width: 3, intensity: 3 });
        v1.set(A.x, A.y + 10, A.z); fx.light(v1, { color: 0xffffff, intensity: 260, range: 80, life: 0.8 });
        ctx.cue('surge', { dur: 1.4, gain: 0.9 });
      }
      chimera.root.visible = false; chimera.root.rotation.x = 0;
      const k = 0.5 + 0.5 * clamp((t - TCUT.swap) / (TCUT.hero - TCUT.swap), 0, 1);
      titan.transform(k, A, TT.yaw);
      // the light the giant rises through: colour sparks streaming up its body
      if (!skip && t < TCUT.hero && Math.floor(t * 12) !== Math.floor((t - dt) * 12)) {
        const i = Math.floor(t * 12) % 5, a = t * 7 + i * 1.3, rr = 4 + (i % 3) * 2;
        v1.set(A.x + Math.sin(a) * rr, A.y + 2 + (k - 0.5) * 40, A.z + Math.cos(a) * rr);
        fx.glint(v1, { size: 5, color: FIVE[i], intensity: 4, life: 0.4 });
      }
      if (t >= TCUT.hero && cut.stage !== 'hero') {
        cut.stage = 'hero'; INFO.cut.stage = 'hero';
        if (!skip) { events.emit('cut.hero', { kind: 'titan', at: A }); fxcam.cutHero?.(); hud.nameCard?.('GRAND TITAN', 'five machines, one giant', 2.4); }
      }
    }
    if (t >= TITAN_LEN) endCut(skip);
  }
  function endCut(skipped: boolean): void {
    const kind = cut.kind, len = cut.t;
    cut.on = false;
    const C = INFO.cut; C.on = false; C.len = len; C.skipped = skipped; C.count++; C.stage = ''; C.split = false;
    teenCut?.clear();
    if (kind === 'split') {
      // round 4: the five stand where their copies landed; the game goes on from here
      for (const m of weapons.meshes) m.visible = true;
      split(splitCut.broken, splitCut.to);
      events.emit('cut.end', { kind, skipped, seconds: len });
      return;
    }
    if (kind === 'chimera') {
      INFO.enterToChimera = len;
      kidTip('chim');
      teach('chimrow', `CHIMERA: six tools on the row. ${keyName('next', controls.device)} pick, ${keyName('fire', controls.device)} fire, ${keyName('special', controls.device)} tusk charge, ${keyName('grab', controls.device)} grab, ${keyName('brace', controls.device)} brace on the hit`, 4);
      for (const e of embers) if (live(e)) e.setMode('chimera', site.pos);
      H.charge = 1; biteDone = false;
    } else if (titan) {
      if (skipped) ctx.fx.post.flash(0.8, 0xffffff, 2.5);
      startTitan();
    }
    for (const m of weapons.meshes) m.visible = true;
    if (kind === 'titan' && titan && titanOn) { if (fxcam.chaseTitan) fxcam.chaseTitan(titan.root); else fxcam.chase(titan.root, 'chimera'); }
    else fxcam.chase(chimera.root, 'chimera');
    events.emit('cut.end', { kind, skipped, seconds: len });
  }
  function endTitan(): void {
    if (!titanOn) return;
    titanOn = false; INFO.titan.on = false; INFO.titan.act = ''; INFO.titan.guard = false;
    tfight?.end();
    titan?.end();
  }
  /** one tick while a cutscene plays: pause and restart still work; everything else stands still */
  function cutFrame(dt: number): void {
    if (controls.hit('pause')) { paused = !paused; events.emit('ui', { kind: 'pause' }); }
    if (input.hit('r')) { api.goto('approach'); return; }
    if (paused) { syncState(); return; }
    cut.t += dt; phaseTime += dt;
    INFO.cut.t = cut.t;
    const skip = cut.t > CUT_SKIP_AFTER && (controls.hit('call') || controls.hit('hop'));
    if (cut.kind === 'split') {
      if (teenCut!.updateSplit(cut.t, dt) || skip) endCut(skip);
    } else if (cut.kind === 'chimera') {
      if (cut.stage === 'build') {
        if (teenCut) {
          // round 4: the teen combine (the five vehicles become the parts); skip = the finished beast at once
          if (skip) { teenCut.finish(); cutHeroChimera(true); endCut(true); }
          else if (teenCut.update(cut.t, dt)) cutHeroChimera(false);
        } else if (skip) { combine.skip(); cutHeroChimera(true); endCut(true); }
        else {
          combine.update(dt);
          if (combine.done) cutHeroChimera(false);
        }
      } else {
        cut.heroT += dt;
        chimera.update(dt, { move: 0, turn: 0 });
        if (skip) ctx.fx.post.flash(0.8, 0xffffff, 2.5);
        if (skip || cut.heroT >= CUT_HERO) endCut(skip);
      }
    } else titanCutTick(dt, skip);
    for (const e of hiddenE) e.root.visible = false;
    syncState();
  }

  function enterChimera(): void {
    setPhase('chimera');
    INFO.enterToChimera = time - callStartT;
    checkpoint = 'chimera';
    INFO.guardT = 0; setGuard(false);
    chimera.begin(site);
    chimera.integrity = INFO.buildIntegrity;
    resetChim();
    kidTip('chim');
    teach('chimrow', `CHIMERA: six tools on the row. ${keyName('next', controls.device)} pick, ${keyName('fire', controls.device)} fire, ${keyName('special', controls.device)} tusk charge, ${keyName('grab', controls.device)} grab, ${keyName('brace', controls.device)} brace on the hit`, 4);
    for (const e of embers) if (live(e)) e.setMode('chimera', site.pos);
    H.charge = 1;
    fxcam.chase(chimera.root, 'chimera');
    biteDone = false;
  }
  function lose(reason: string): void {
    result = 'lose';
    say('', 0); // fixer 2: no stale 'X DISABLED' line behind the card
    setPhase('lose');
    events.emit('lose', { reason });
    // horde (R15): the score. The best wave reached is kept in this browser
    H.endTime = time;
    H.best = Math.max(readBest(), H.wave);
    writeBest(H.best);
    const m = Math.floor(time / 60), sc = Math.floor(time % 60);
    if (TEEN) { hud.card('Oh no!', ['The monsters won this time.', `Monsters beaten: ${H.kills}`, 'TRY AGAIN']); return; }
    hud.card('The line broke', [reason, `Waves cleared ${H.cleared}   |   Kills ${H.kills}   |   Time ${m}:${String(sc).padStart(2, '0')}`, `Best wave ${H.best}`, 'R: again']);
  }
  function win(): void {
    result = 'win'; winTime = time;
    setPhase('win');
    events.emit('win', { time, perfects: combine.perfects, damageTaken });
    const m = Math.floor(time / 60), s = Math.floor(time % 60);
    // fixer 29 Nov: the card waits 2.5 s so the slow-motion crumble reads first (shown from the 'win' tick below)
    winLines[0] = `Level time ${m}:${String(s).padStart(2, '0')}`; winLines[1] = `Perfect locks ${combine.perfects} of ${ctx.planInfo.locks.length}`;
    winLines[2] = `Damage taken ${damageTaken.toFixed(0)}`; winLines[3] = 'R: play again';
    winCard = true;
    fxcam.playWin(ember.corePos(v1));
  }

  // ------------------------------------------------------------------ horde (R15, horde owner 29 Nov)
  // Wave 1 is the taught first kill; then a 15 s breather, a wave banner and the next wave, without end. Never more
  // than MAX_ON Ridgebacks on the field (the rest queue); Scuttlers from wave 4 on alternate waves. Deterministic.
  const BEST_KEY = 'snap-titans.bestWave', BREATHER = 15, MAX_ON = 3, SPAWN_GAP = 6;
  const H = {
    wave: 1, cleared: 0, kills: 0, queue: 0, cap: 1, core: FIGHT.coreMax as number, inWave: true, breather: 0, firstKill: 0,
    spawnT: 0, pendingSwarm: 0, best: 0, charge: 0, splits: 0, spawnIdx: 0, endTime: 0, startWave: 1,
    tune: { speed: 1, tells: 1, damage: 1, heat: 0, hunt: false } as EmberTune,
    hpAt: { KITSUNE: 100, BEHEMOTH: 100, LADON: 100, PHOENIX: 100, ASPIDOCHELONE: 100 } as Record<MachineId, number>,
  };
  /** breach spots for new Embers: soft ground round the deck, away from the trench ring */
  const SPAWNS: [number, number][] = [[105, 95], [-120, 75], [135, -35], [-135, -40], [55, 140], [-50, -130], [125, 40], [-95, 125]];
  const spawnV = new THREE.Vector3();
  /** round 6 (TEEN): the kinds still to come this wave (spawn order), the kinds met so far (their tip shows once), the
   *  kind=<name> test flag, mode=boss (KING CRAG), the boss phase last announced */
  const kindQ: string[] = [], seenKinds = new Set<string>();
  const KF = ctx.flags.get('kind'), FORCE_KIND: MonsterKind | '' = TEEN && isKind(KF) ? KF : '';
  const BOSS = TEEN && MODE === 'boss';
  let lastBossPh = 0, bossIntro = false;
  INFO.forceKind = FORCE_KIND; INFO.boss = BOSS;
  /** the TEEN wave banner line: "2 Dashers are coming!" plus the tip of a kind met for the first time */
  function kidWaveLine(): string {
    const order: string[] = [], n: Record<string, number> = {};
    for (const k of kindQ) { if (!n[k]) { n[k] = 0; order.push(k); } n[k]++; }
    const part = (k: string): string => { const nm = isKind(k) ? KINDS[k].name : 'Ridgeback'; return n[k] === 1 ? `a ${nm}` : `${n[k]} ${nm}s`; };
    const parts = order.map(part);
    const list = parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
    let line = `${list.charAt(0).toUpperCase()}${list.slice(1)} ${kindQ.length === 1 ? 'is' : 'are'} coming!`;
    for (const k of order) if (!seenKinds.has(k)) { seenKinds.add(k); if (isKind(k)) { line += ` ${KINDS[k].tip}`; break; } }
    for (const k of order) seenKinds.add(k);
    return line;
  }
  function readBest(): number { try { return Number(localStorage.getItem(BEST_KEY) ?? 0) || 0; } catch { return 0; } }
  function writeBest(v: number): void { try { localStorage.setItem(BEST_KEY, String(v)); } catch { /* private window: no score kept */ } }
  /** the wave table: total Ridgebacks, how many at once, core health each, tuning, Scuttlers */
  function waveSpec(w: number, out: typeof H): number {
    const t = out.tune;
    t.hunt = w >= 2;
    if (TEEN) {
      // R17: gentle waves (slow wind-ups, light hits, smaller cores; at most 2 up until wave 8)
      const k = kidWave(w);
      out.queue = k.queue; out.cap = k.cap; t.speed = k.speed; t.tells = k.tells; t.damage = k.damage; t.heat = k.heat; t.hunt = w >= 3;
      out.core = Math.round((w <= 1 ? FIGHT.coreMax : w === 2 ? 5000 : 4000 * (1 + 0.06 * Math.max(0, w - 4))) * KID.coreScale);
      // round 6: the wave's monster kinds (kind=<name> forces them all); the queue is their count
      const kk = kidKinds(w);
      kindQ.length = 0; for (const x of kk.kinds) kindQ.push(FORCE_KIND || x);
      out.queue = kindQ.length; out.cap = kk.cap; INFO.waveKinds = kindQ.slice();
      return k.swarm;
    }
    if (w <= 1) { out.queue = 1; out.cap = 1; out.core = FIGHT.coreMax; t.speed = 1; t.tells = 1; t.damage = 0.6; t.heat = 0; return 0; }
    if (w === 2) { out.queue = 1; out.cap = 1; out.core = 5000; t.speed = 1.25; t.tells = 0.85; t.damage = 0.8; t.heat = 55; return 0; }
    if (w === 3) { out.queue = 2; out.cap = 2; out.core = 4000; t.speed = 1.15; t.tells = 0.85; t.damage = 0.8; t.heat = 30; return 0; }
    if (w === 4) { out.queue = 2; out.cap = 2; out.core = 4000; t.speed = 1.15; t.tells = 0.82; t.damage = 0.85; t.heat = 30; return 10; }
    const k = w - 4;
    out.queue = w - 2; out.cap = Math.min(MAX_ON, 2 + Math.floor((w - 5) / 2));
    out.core = Math.round(4000 * (1 + 0.1 * k));
    t.speed = Math.min(1.6, 1.15 + 0.05 * k); t.tells = Math.max(0.55, 0.82 - 0.04 * k); t.damage = 0.85 + 0.06 * k; t.heat = Math.min(80, 30 + 6 * k);
    return w % 2 === 0 ? Math.min(12, 8 + k) : (w >= 7 ? 6 : 0);
  }
  function startWave(w: number): void {
    H.wave = w; H.inWave = true;
    H.pendingSwarm = waveSpec(w, H);
    H.spawnT = SPAWN_GAP;
    const sub = TEEN ? kidWaveLine() : H.queue === 1 ? (w === 2 ? 'one Ridgeback, hotter and faster' : 'one Ridgeback') : `${H.queue} Ridgebacks${H.cap < H.queue ? `, ${H.cap} at a time` : ' at once'}`;
    hud.banner?.(`WAVE ${w}`, H.pendingSwarm && !TEEN ? `${sub} + a Scuttler swarm` : sub, 2.8);
    events.emit('horde.wave', { wave: w, kind: 'start', embers: H.queue, scuttlers: H.pendingSwarm });
    INFO.wave = w;
  }
  /** bring the next queued Ridgeback up in a free slot, at a spawn spot away from the player's machine */
  function spawnNext(): boolean {
    let e: EmberLike | null = null;
    for (const x of embers) if (x.spawned === false) { e = x; break; }
    if (!e || !e.spawn || H.queue <= 0) return false;
    const pp = units[active].root.position;
    for (let k = 0; k < SPAWNS.length; k++) {
      const sp = SPAWNS[(H.spawnIdx + k) % SPAWNS.length];
      let ok = Math.hypot(sp[0] - pp.x, sp[1] - pp.z) > 70;
      for (const o of embers) if (live(o) && Math.hypot(o.pos.x - sp[0], o.pos.z - sp[1]) < 50) ok = false;
      if (ok || k === SPAWNS.length - 1) { spawnV.set(sp[0], 0, sp[1]); H.spawnIdx = (H.spawnIdx + k + 1) % SPAWNS.length; break; }
    }
    weapons.clearWounds?.(e.targetId ?? '');
    if (TEEN) {
      // round 6: the next kind in the wave's order, with its share of the wave's core health
      const q = kindQ.shift(), kd: MonsterKind = isKind(q) ? q : 'ridgeback';
      e.spawn(spawnV, Math.round(H.core * KINDS[kd].hp), H.tune, kd);
      INFO.spawnedKinds.push(kd);
    } else e.spawn(spawnV, H.core, H.tune);
    if (phase === 'chimera' || phase === 'strike') e.setMode('chimera', site.pos);
    H.queue--; H.spawnT = 0;
    return true;
  }
  function onKill(e: EmberLike): void {
    H.kills++; INFO.kills = H.kills;
    if (titanOn) INFO.titan.kills++;
    if (mt?.on) MT_INFO.kills++;
    if (chimera.active) { CH.killAt.push(CH.fightT); if (holdE === e) releaseHold('dead'); }
    if (H.wave <= 1 && H.kills === 1) { H.firstKill = 3; hud.banner?.(TEEN ? 'YOU DID IT!' : 'FIRST KILL', TEEN ? 'more monsters are coming' : 'more are coming', 3); }
    if (tow.on && tow.ember === e) { weapons.release(tow.id); tow.on = false; }
    // round 6 (mode=boss): KING CRAG beaten: the win card
    if (BOSS && e.kind === 'boss') { H.queue = 0; kindQ.length = 0; win(); }
  }
  events.on('ember.breach', (e) => { if (H.pendingSwarm > 0 && phase !== 'build') { swarm.spawn(H.pendingSwarm, e.at); H.pendingSwarm = 0; } });
  swarm.onBite = (id, dmg, at) => { if (phase === 'fight' || phase === 'approach' || phase === 'call') damageUnit(units[id], dmg, at); };
  events.on('ember.throw', (e) => {
    // a slab of slag and wreckage on a high arc (the drum's tumbling barrel, scaled up); lands with a blast
    aimIn.point = e.to; aimIn.dir = null;
    const o = fo0(); o.damage = e.damage; o.scale = 2.4;
    weapons.fire('drum', e.from, aimIn, 'EMBER', o);
  });
  // round 6 (TEEN): a Spitter's blob lands on its marked circle
  events.on('ember.spit', (e) => areaDamage(e.at, e.radius, e.damage));
  function hordeTick(dt: number): void {
    H.firstKill = Math.max(0, H.firstKill - dt);
    if (TEEN) {
      // round 6: the live kinds for tests; the boss intro and its phase banners
      INFO.kinds.length = 0;
      for (const e of embers) if (live(e)) {
        INFO.kinds.push(e.kind ?? 'ridgeback');
        if (e.kind === 'boss') {
          const ph = e.bossPhase ?? 0; INFO.bossPhase = ph;
          if (ph > lastBossPh) { lastBossPh = ph; hud.banner?.('KING CRAG IS ANGRY!', ph === 1 ? 'Watch out for the big STOMP!' : 'Dodge the glowing blobs!', 2.8); }
        }
      }
      if (bossIntro && (phase === 'fight' || phase === 'approach')) { bossIntro = false; hud.banner?.('BOSS FIGHT!', 'King Crag is coming! Beat the giant!', 3.2); }
    }
    H.spawnT += dt;
    const busy = phase === 'call' || phase === 'build' || phase === 'strike';
    let n = horde.alive();
    INFO.alive = n;
    if (H.inWave) {
      // round 4 (TEEN): count again after a spawn (a wave of one was cleared on the tick its monster came up: wave 2 never
      // played). cast=mil keeps the old count (it must not change; the same skip happens there)
      if (H.queue > 0 && n < H.cap && H.spawnT >= SPAWN_GAP && !busy && spawnNext() && TEEN) { n = horde.alive(); INFO.alive = n; }
      if (n === 0 && H.queue === 0 && (phase === 'fight' || phase === 'chimera')) {
        H.inWave = false; H.cleared = H.wave; H.breather = BREATHER;
        events.emit('horde.wave', { wave: H.wave, kind: 'clear', embers: 0, scuttlers: swarm.alive });
        if (H.wave > 1) hud.banner?.(TEEN ? 'GREAT JOB!' : `WAVE ${H.wave} CLEARED`, TEEN ? `wave ${H.wave} beaten` : `${BREATHER} s to re-form`, 2.4);
        // Phoenix's drones bring the downed machines back for the next wave
        for (const id of UNIT_ORDER) {
          const u = units[id];
          if (u.disabled && u.inVehicle) { u.disabled = false; u.hp = SPECIAL.droneRevive * 0.7; events.emit('repair', { from: 'PHOENIX', to: id, at: u.root.position, revived: true }); }
        }
      }
    } else if (!busy) {
      H.breather -= dt;
      // the breather: Phoenix repairs, the squad re-forms
      for (const id of UNIT_ORDER) { const u = units[id]; if (!u.disabled && u.inVehicle) u.hp = Math.min(u.maxHp, u.hp + 3 * dt); }
      if (H.breather <= 0) startWave(H.wave + 1);
    }
  }
  /** CHIMERA (horde): lasts while its integrity and the link charge hold, then splits back into the five machines at
   *  the health they had at the call (half of it when it was broken). A white-flash cut, not a reverse of the build. */
  /** round 4 (TEEN): the split is a short frozen cutscene (combine/teencut.ts): CHIMERA's parts fly off and turn back
   *  into the five vehicles, which land round it (from the giant: a flash and the five drop out); then split() */
  function requestSplit(broken: boolean): void {
    if (!teenCut || cut.on) { if (!cut.on) split(broken); return; }
    releaseHold('split'); chimera.guard?.(false); slamLand.t = -1; fxcam.hold?.(null);
    const fromTitan = titanOn;
    splitCut.broken = broken; splitCut.fromTitan = fromTitan;
    const at = fromTitan && titan ? titan.root.position : chimera.pos, yaw = fromTitan ? TT.yaw : chimera.yaw;
    v1.copy(at);
    // landing spots: round it on each machine's side of the beast, 24 m out (28 m from the giant), facing out
    const R = fromTitan ? 30 : 27;
    for (const id of UNIT_ORDER) {
      const a = yaw + SPLIT_SIDE[id] * Math.PI / 180;
      const T = splitCut.to[id];
      T.pos.set(v1.x + Math.sin(a) * R, 0, v1.z + Math.cos(a) * R);
      level.clampToArena(T.pos);
      T.yaw = Math.atan2(T.pos.x - v1.x, T.pos.z - v1.z);
    }
    endTitan();
    teenCut.startSplit(fromTitan, v1, yaw, splitCut.to);
    beginCut('split');
    INFO.cut.splits++;
    fxcam.playTeenCut?.('split', { pos: v1.clone(), yaw }, SPLIT_LEN, fromTitan);
  }
  function split(broken: boolean, landed?: Record<MachineId, { pos: THREE.Vector3; yaw: number }>): void {
    releaseHold('split'); chimera.guard?.(false); slamLand.t = -1; fxcam.hold?.(null); endTitan();
    mt?.end(); // R21 (cast=mil): TITAN splits back into the five like CHIMERA
    mel?.reset(); // R20 (cast=mil): no line or whip trail left in the air
    if (broken) CH.used.broken = (CH.used.broken ?? 0) + 1;
    if (!landed) ctx.fx.post.flash(1, 0xffffff, 2.5);
    v1.copy(chimera.pos); const cy = chimera.yaw, cs = Math.cos(cy), sn = Math.sin(cy);
    chimera.end(); combine.reset(); machines.returnAll();
    for (const id of UNIT_ORDER) {
      const u = units[id], c = call[id];
      const ox = (c.to.x - site.pos.x) * 0.8, oz = (c.to.z - site.pos.z) * 0.8;
      u.root.position.set(v1.x + ox * cs + oz * sn, 0, v1.z - ox * sn + oz * cs);
      u.yaw = wrap(c.toYaw + cy); u.speed = 0; INFO.hop[id] = 0; hopV[id] = 0; rideAt[id] = NaN;
      if (landed) { u.root.position.copy(landed[id].pos); u.yaw = landed[id].yaw; }
      u.hp = broken ? Math.max(30, H.hpAt[id] * 0.6) : Math.max(20, H.hpAt[id]); u.disabled = false;
      place(u);
    }
    resolveContacts(); for (const id of UNIT_ORDER) place(units[id]);
    for (const e of embers) if (live(e)) e.setMode('hunt');
    H.splits++; H.charge = 0; INFO.splits = H.splits;
    setPhase('fight');
    fxcam.chase(units[active].root, 'vehicle');
    chimCarry = 0; wonCall = '';
    if (TEEN) hud.banner?.('BACK TO ROBOTS', 'fill TEAM POWER to team up again', 2.4);
    else if (broken) hud.banner?.('CHIMERA BROKEN', 'it beat you: the machines come back hurt', 2.6);
    say(broken ? 'CHIMERA broke apart: brace on its wind-ups and grab it, do not stand and trade' : 'Link spent: CHIMERA splits back into the five', 2.6);
  }

  /** R7: one live word per machine for the squad rows, and a flash when it lands a hit */
  function squadWords(dt: number): void {
    for (const id of UNIT_ORDER) {
      const u = units[id];
      repairT[id] = Math.max(0, repairT[id] - dt); digT[id] = Math.max(0, digT[id] - dt);
      INFO.squadFlash[id] = Math.max(0, INFO.squadFlash[id] - dt);
      const fk = standK(id), stand = isStanding(id);
      const w = u.disabled ? 'DOWN' : fs[id].mel >= 0 ? 'MELEE' : fk > 0 && fk < 1 ? 'CHANGING' : id === 'LADON' && tow.on ? 'HOOKED' : repairT[id] > 0 ? 'REPAIRING' : digT[id] > 0 ? 'DIGGING'
        : time - lastFire[id] < 0.9 ? 'FIRING' : stand ? 'STANDING' : 'MOVING';
      if (INFO.squadWord[id] !== w) { INFO.squadWord[id] = w; events.emit('squad.word', { id, word: w }); }
    }
  }
  /** R8: teach each move the first time it matters, with WHY */
  function teachTick(): void {
    if (TEEN) { kidTeach(); return; }
    if (phase !== 'fight') return;
    if (ember.exposed && ember.coreOpen > 0 && !taught.core) teach('core', 'CORE OPEN: only an open core takes real damage. Hit it now', 3.2);
    else if (taught.core && ember.exposed && !tow.on && units.LADON.specialCd <= 0 && active !== 'LADON' && !taught.hookTip) teach('hookTip', "Ladon's hook (3) holds it up and keeps the core open longer", 3.2);
    else if (level.trenchDone >= 1 && !taught.trench) teach('trench', 'Trench dug: it cannot burrow across that line. It trips on it and comes up staggered', 3.6);
    else if (taught.core && ember.exposed && !isStanding(active) && !taught.form && Math.hypot(ember.pos.x - units[active].root.position.x, ember.pos.z - units[active].root.position.z) < 70)
      teach('form', `${keyName('form', controls.device)}: stand up. Slower, tougher, and it can hit`, 3.6);
  }
  /** R17 (TEEN): the few tutorial cards, each the first time it matters */
  function kidTeach(): void {
    const u = units[active];
    if (phase === 'approach' || (phase === 'fight' && !ember.exposed)) kidTip('move');
    if (phase !== 'fight' || u.disabled) return;
    const d = Math.hypot(ember.pos.x - u.root.position.x, ember.pos.z - u.root.position.z);
    if (ember.exposed && live(ember)) {
      if (coreOpenNow() && tipped.fire) kidTip('open');
      if (!(rf && standK(active) > 0)) kidTip('fire'); // R19: a standing robot gets "Mash PUNCH!" instead
      if (tipped.fire && u.specialCd <= 0) kidTip('power');
      if (tipped.power && d < 60 && !isStanding(active)) kidTip('stand');
      // R19: standing, the two robot cards: mash PUNCH, then DASH out of the way of a big hit
      if (rf && standK(active) >= 1) {
        kidTip('punch');
        const wu = ember.windup ?? '';
        if (tipped.punch && (wu === 'slam' || wu === 'sweep' || (ember.state === 'tell' && Math.hypot(ember.target.x - u.root.position.x, ember.target.z - u.root.position.z) < 30)) && d < 40) kidTip('dash');
      }
    }
  }
  function vehiclePlay(dt: number): void {
    shellT = Math.max(0, shellT - dt);
    rf?.tick(dt); // R19: POWER refills, monsters knocked back, props bumped
    brawl?.tick(dt); // R22 (mil): monsters knocked back by brawl hits
    INFO.prepos = !TEEN && phase === 'fight' && link >= 0.8 && level.trenchDone >= 4; // R16: no gathering for a drive
    let ai = 0;
    for (const id of UNIT_ORDER) {
      const u = units[id];
      fireCd[id] = Math.max(0, fireCd[id] - dt);
      u.specialCd = Math.max(0, u.specialCd - dt);
      ember = focusE();
      if (id === active) playerUnit(u, dt); else aiUnit(u, ai++, dt);
      formTick(u, dt);
      hopTick(u, dt);
    }
    // round 4 integrator (TEEN): the helicopter comes down WITH the change and is on the ground by 75 % of it, so the
    // robot finishes standing on the ground (it eased down 3.2/s and was still 0.5 m up when the change ended)
    if (TEEN && machines.formK) { const k = Math.min(1, machines.formK('PHOENIX') / 0.75); phxAlt = Math.min(phxAlt + dt * RULES.phoenixAlt * 1.2, RULES.phoenixAlt * (1 - k * k * (3 - 2 * k))); }
    else phxAlt += ((isStanding('PHOENIX') ? 0 : RULES.phoenixAlt) - phxAlt) * Math.min(1, dt * 3.2);
    ember = focusE();
    aspCannonCd = Math.max(0, aspCannonCd - dt); drumCd = Math.max(0, drumCd - dt);
    towTick(dt);
    squadWords(dt);
    teachTick();
    resolveContacts();
    for (const id of UNIT_ORDER) place(units[id]);
    let pick = -1;
    for (let i = 0; i < 5; i++) if (input.hit(String(i + 1))) pick = i;
    // R6: Q / E and LB / RB step through the machines
    const step = (controls.hit('next') ? 1 : 0) - (controls.hit('prev') ? 1 : 0);
    if (step !== 0) pick = (UNIT_ORDER.indexOf(active) + step + 5) % 5;
    if (pick >= 0) {
      const id = UNIT_ORDER[pick];
      if (id !== active) { const prev = active; active = id; events.emit('switch', { id, prev }); fxcam.chase(units[id].root, 'vehicle'); events.emit('ui', { kind: 'select' }); }
    }
    let down = 0;
    for (const id of UNIT_ORDER) if (units[id].disabled) down++;
    if (TEEN) {
      // R17: you lose only when all five are down at once; a downed machine gets back up by itself
      if (down >= 5) { lose('All five machines are down.'); return; }
      for (const id of UNIT_ORDER) {
        const u = units[id];
        if (!u.disabled) { downT[id] = 0; INFO.kidDown[id] = 0; continue; }
        downT[id] += dt; INFO.kidDown[id] = Math.min(1, downT[id] / KID.reviveS);
        if (downT[id] >= KID.reviveS) {
          u.disabled = false; u.hp = KID.reviveHp; downT[id] = 0; INFO.kidDown[id] = 0;
          events.emit('repair', { from: id, to: id, at: u.root.position, revived: true });
        }
      }
      if (units[active].disabled) kidTip('switch');
    } else if (down >= RULES.loseDisabled) lose('Three machines are down.');
  }

  // ------------------------------------------------------------------ CHIMERA fight (chimera owner 29 Nov: R9)
  // A weapon row of six tools (each its own cooldown / ammo, damage, sight and effect through src/play/weapons), the
  // HOLD (grab -> wrench the core open on a ring, slam, let go; it struggles and bucks), BRACE with a job (a brace that
  // lands just before a hit: no damage, no knock-back, the attacker staggers, a free bite window), and the breaker
  // strike as a finisher on a held Ridgeback with its core open. State for the HUD and tests: INFO.chim.
  const CH = INFO.chim;
  const crng = ctx.rng.fork('chimera-fight');
  let holdE: EmberLike | null = null, regrabT = 0, buckNext = 0, braceAt = -9, braceOn = false, braceLock = 0;
  let counterE: EmberLike | null = null, holdFresh = false;
  const slamLand = { t: -1, e: null as EmberLike | null, slot: 0 };
  const BUCKS = ['L', 'R', 'U', 'D'];
  const iSlot = (id: string): number => CHIMERA_ROW.findIndex((r) => r.id === id);
  const GUARD_I = iSlot('guard'), TUSK_I = iSlot('tusk');
  if (ctx.flags.get('botbad') === '1') CH.botBad = true;
  if (ctx.flags.get('botguns') === '1') CH.botGuns = true;
  /** R20 (cast=mil): the melee button (F / X): tail whip, grapple line, claws, and the pounce (game/milmelee.ts); the
   *  hold below is now the PAW PIN (held melee on a reeling Ember in claw reach). There is no bite */
  const mel = TEEN ? null : createMilMelee({
    ctx, embers, live,
    hit: (e, amount, at, what, kind) => { ember = e; dealToEmber('CHIMERA', amount, at, what, kind); ember = focusE(); },
    claw: (at, dir, damage, reach, scale, hitStop) => {
      clawHit.e = null;
      const o = fo0(); o.damage = damage; o.reach = reach; o.scale = scale; o.hitStop = hitStop;
      weapons.fire('claw', at, dir, 'CHIMERA', o);
      return clawHit.e as EmberLike | null;
    },
    focusOn, pin: (e, c) => startHold(e, c), countered: () => (CH.counterT > 0 ? counterE : null),
    say, teach, key: (a) => keyName(a, controls.device),
  });
  /** R21 / R22 / R23 (cast=mil): the standing giant TITAN, the step after CHIMERA (game/miltitan.ts); TEEN never builds it */
  const mt: MilTitan | null = TEEN ? null : createMilTitan({
    ctx, controls, aim: () => aim, embers, live, tgtOf, weapons,
    claw: (at, dir, damage, reach, scale, hitStop) => {
      clawHit.e = null;
      const o = fo0(); o.damage = damage; o.reach = reach; o.scale = scale; o.hitStop = hitStop;
      weapons.fire('claw', at, dir, 'CHIMERA', o);
      return clawHit.e as EmberLike | null;
    },
    hit: (e, amount, at) => { ember = e; dealToEmber('CHIMERA', amount, at, 'body', 'claw'); ember = focusE(); },
    fire: (kind, muzzle, a, o) => { const f = fo0(); Object.assign(f, o); return weapons.fire(kind, muzzle, a, 'CHIMERA', f); },
    focus: () => focusE(), focusOn, groundY: (x, z) => level.groundY(x, z), clampToArena: (p) => { level.clampToArena(p); },
    split: (broken) => { split(broken); hud.banner?.(broken ? 'TITAN BROKEN' : 'TITAN SPLITS', broken ? 'the machines come back hurt' : 'link spent: back into the five', 2.4); },
    onStart: () => { releaseHold('titan'); mel?.reset(); chimera.brace(false); braceOn = false; chimera.guard?.(false); CH.on[GUARD_I] = 0; fxcam.hold?.(null); for (const e of embers) if (live(e)) e.setMode('chimera', chimera.pos); },
    onHurt: (a, at) => { damageTaken += a; INFO.hurtAge = 0; INFO.hurtAmount = a; events.emit('damage', { to: 'CHIMERA', at, amount: a, hp: MT_INFO.hp }); },
    say, teach, key: (a) => keyName(a, controls.device),
  });
  (INFO as unknown as { mtitan: typeof MT_INFO }).mtitan = MT_INFO;
  // R21 (cast=mil): the start gate also waits for the TITAN model (a missing file settles false: TITAN is not offered);
  // machines.modelsReady itself includes it, so tests that await it keep working
  if (!TEEN) {
    if (mt) machines.modelsReady = Promise.all([machines.modelsReady, mt.ready]).then(() => undefined);
    Promise.resolve(machines.modelsReady).then(gateDone, gateDone);
  }
  function resetChim(): void {
    CH.sel = 0; CH.hold = false; CH.holdT = 0; CH.struggle = 1; CH.buck = ''; CH.buckLeft = 0; CH.buckRes = 0; CH.buckAge = 9;
    CH.wrench = 0; CH.wrenchNeed = GRAPPLE.need; CH.ring = 0; CH.ringLo = 0.68; CH.ringHi = 0.92; CH.wrenchRes = 0; CH.wrenchAge = 9; CH.slamCd = 0;
    CH.brace = 1; CH.counterT = 0; CH.counterAge = 9; CH.fightT = 0; CH.killAt.length = 0;
    for (let i = 0; i < CHIMERA_ROW.length; i++) { CH.cd[i] = 0; CH.max[i] = CHIMERA_ROW[i].gap; CH.ammo[i] = CHIMERA_ROW[i].ammo; CH.on[i] = 0; CH.flash[i] = 0; }
    for (const k in CH.used) CH.used[k] = 0;
    holdE = null; regrabT = 0; buckNext = 0; braceAt = -9; braceOn = false; braceLock = 0; counterE = null; slamLand.t = -1; slamLand.e = null;
    chimeraWeapon = 0;
    mel?.reset();
  }
  /** point the player's focus (HUD panel, head turn) at e, as Tab would */
  function focusOn(e: EmberLike): void { for (let k = 0; k < 3 && horde.focus !== e; k++) horde.cycle(1, chimera.pos); }
  /** every hit on CHIMERA: shell guard and brace halve it; unbraced heavy hits knock it back */
  function hurtChimera(amount: number, at: THREE.Vector3, knock: boolean): void {
    if (amount <= 0 || cut.on) return;
    if (titanOn) { hurtTitan(amount, at); return; } // round 3: the giant has its own health
    if (mt?.on) { mt.hurt(amount, at); return; } // R21 (cast=mil): TITAN's armour, block, dash and air
    let a = amount;
    if (CH.on[GUARD_I] > 0) a *= TEEN ? KID.guardK : 0.5;
    if (chimera.bracing) a *= 0.5;
    chimera.integrity = Math.max(0, chimera.integrity - a);
    damageTaken += a;
    INFO.hurtAge = 0; INFO.hurtAmount = a;
    events.emit('damage', { to: 'CHIMERA', at, amount: a, hp: chimera.integrity });
    if (knock && !chimera.bracing) {
      let dx = chimera.pos.x - at.x, dz = chimera.pos.z - at.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
      const k = Math.min(1, a / 30);
      chimera.knock?.(dx * GRAPPLE.knockBack * k, dz * GRAPPLE.knockBack * k, k);
      events.emit('chimera.thrown', { at: chimera.pos, amount: a });
      // a heavy hit shakes the grip
      if (holdE) CH.struggle -= 0.12 * k;
    }
  }
  /** R9 brace: a Ridgeback attack is about to land on CHIMERA at `at`. A brace pressed at most braceWindow s before it
   *  lands is perfect: no damage, no knock-back, the attacker staggers; R20 (cast=mil): a free instant tail whip, then the
   *  grapple line on the attacker if it is beyond whip reach (a paw pin on it starts with one wrench done). True = countered */
  function braceCounter(at: THREE.Vector3, radius: number, damage: number, slot: number | undefined): boolean {
    if (phase !== 'chimera' || !chimera.active || damage <= 0 || radius <= 0) return false;
    if (Math.hypot(chimera.pos.x - at.x, chimera.pos.z - at.z) > radius + 8) return false;
    if (!chimera.bracing || time - braceAt > GRAPPLE.braceWindow) return false;
    const E = slot !== undefined ? embers[slot] : null;
    if (E && live(E)) { E.stun?.(GRAPPLE.counterStun); counterE = E; focusOn(E); }
    CH.counterT = GRAPPLE.counterS; CH.counterAge = 0; CH.used.counter++;
    CH.brace = Math.min(1, CH.brace + 0.4);
    events.emit('chimera.counter', { at: chimera.pos, slot: slot ?? -1 });
    if (mel) { mel.counter(E && live(E) ? E : null); say('BRACED: free tail whip and line', 1.6); }
    return true;
  }
  function chimeraFireGun(kind: WeaponKind, damage: number, head: THREE.Vector3): void {
    const S = SIGHTS[kind];
    let key = '';
    if (kind === 'gunpod') { key = POD_KEYS[chimGun & 1]; chimGun++; chimera.fire(aim.point); }
    else if (kind === 'mortar') { key = MORTAR_KEYS[chimGun & 1]; chimGun++; }
    else if (kind === 'salvo') key = 'kit.tail#0';
    else if (kind === 'lance') key = 'phx.gun#0';
    if (!(key && combine.gunMuzzle && combine.gunMuzzle(key, m0, m1))) { m0.copy(head); m0.y += 1.5; }
    aimIn.point = aim.point; aimIn.dir = null;
    const o = fo0(); o.damage = damage; o.spread = Math.max(S.spread0, aim.spread);
    if (kind === 'salvo') { o.lock = aim.lock.count >= 3 && ember.exposed ? tgtOf((aim.emberSlot ?? -1) >= 0 ? embers[aim.emberSlot!] : ember) : null; o.up = UPV; aim.lock.count = 0; aim.lock.t = 0; }
    if (kind === 'lance') m1.subVectors(aim.point, m0).normalize();
    weapons.fire(kind, m0, kind === 'lance' ? m1 : aimIn, 'CHIMERA', o);
    aim.spread = Math.min(S.spreadMax, aim.spread + S.spreadMax * 0.15);
  }
  /** fire / use weapon-row slot i (R9) */
  function useSlot(i: number, head: THREE.Vector3): void {
    const S = CHIMERA_ROW[i];
    if (CH.cd[i] > 0 || CH.on[i] > 0) return;
    if (S.id === 'tusk') {
      if (holdE || !chimera.charge()) return;
      biteDone = false; CH.cd[i] = TEEN ? KID.powerCd : S.gap; CH.max[i] = CH.cd[i]; CH.used.tusk++; CH.flash[i] = 0.25;
      return;
    }
    if (S.id === 'guard') {
      chimera.guard?.(true); CH.on[i] = S.on; CH.cd[i] = S.gap; CH.max[i] = S.gap; CH.used.guard++; CH.flash[i] = 0.25;
      return;
    }
    if (S.ammo > 0 && CH.ammo[i] <= 0 && !TEEN) return;
    chimeraFireGun(S.id as WeaponKind, S.damage, head);
    CH.used[S.id]++; CH.flash[i] = 0.15;
    if (S.ammo > 0 && !TEEN) { // R17 (TEEN): FIRE never runs dry

      CH.ammo[i]--;
      if (CH.ammo[i] <= 0) { CH.cd[i] = S.reload; CH.max[i] = S.reload; return; }
    }
    CH.cd[i] = S.gap; CH.max[i] = S.gap;
  }
  /** the strike target: the held one, else a toppled one with its core open in reach of the head */
  function strikeTry(head: THREE.Vector3): void {
    const reach = RULES.strikeReach * (1 + RULES.perfectReach * combine.perfects);
    let T: EmberLike | null = holdE;
    if (!T) for (const e of embers) if (live(e) && e.exposed && (e.toppled ?? 0) > 0 && head.distanceTo(e.corePos(v2)) <= reach + 6) T = e;
    const open = !!T && (T.coreOpen > 0 || (T.toppled ?? 0) > 0);
    const why = !T ? `Pin it first (hold ${keyName('grab', controls.device)} on a reeling Ridgeback): the strike needs it held` : !open ? `Core is shut: wrench it open (${keyName('grab', controls.device)} on the ring)` : strikeCd > 0 ? `Strike recharging ${Math.ceil(strikeCd)} s` : '';
    if (why) {
      events.emit('strike.miss', { reason: why }); events.emit('ui', { kind: 'buzz' });
      say(why, 1.4); INFO.strikeWhy = why; INFO.strikeWhyT = 1.4;
      return;
    }
    T!.corePos(v2);
    setPhase('strike');
    strikeE = T; heldE = T; heldT = 3;
    strikeAt = chimera.strike(v2);
    struck = false; pulses = 0; CH.used.strike++;
    fxcam.playStrike(v2);
  }
  function startHold(e: EmberLike, countered: boolean): void {
    holdE = e; holdFresh = true; heldE = e; heldT = 999;
    CH.hold = true; CH.holdT = 0; CH.struggle = countered ? 1 : 0.85; CH.wrench = countered ? 1 : 0; CH.ring = 0; CH.buck = ''; CH.buckAge = 9; CH.wrenchAge = 9;
    buckNext = countered ? 1.8 : 1.1;
    e.held?.(0.3); focusOn(e);
    chimera.grip?.(true);
    CH.used.grab++;
    // R20 (cast=mil): a PAW PIN (both front paws press it down), no jaw
    const head = chimera.headPos(v3);
    ember = e; dealToEmber('CHIMERA', GRAPPLE.pinDamage, head, 'body', 'claw'); ember = focusE();
    events.emit('chimera.grab', { at: head, slot: e.slot ?? 0 });
    fxcam.hold?.(e);
    CH.counterT = 0; counterE = null;
    teach('hold', `PAW PIN: push the arrow when it bucks. ${keyName('grab', controls.device)} on the ring wrenches the core open. ${keyName('special', controls.device)} slam, ${keyName('hop', controls.device)} let go`, 4);
  }
  function releaseHold(why: string): void {
    if (!holdE) return;
    const e = holdE;
    holdE = null; heldT = 0; CH.hold = false; CH.buck = '';
    chimera.grip?.(false);
    // the slam keeps the hold camera on the throw until it lands
    if (why !== 'slam') fxcam.hold?.(null);
    events.emit('chimera.release', { at: chimera.pos, slot: e.slot ?? 0, why });
  }
  function doSlam(): void {
    const e = holdE!;
    // throw it INTO another Ember when one is near, else down to the side
    let tx = 0, tz = 0, best = 48;
    for (const o of embers) {
      if (o === e || !live(o) || !o.exposed) continue;
      const d = Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z);
      if (d < best) { best = d; tx = (o.pos.x - e.pos.x) / (d || 1); tz = (o.pos.z - e.pos.z) / (d || 1); }
    }
    const lx = Math.cos(chimera.yaw), lz = -Math.sin(chimera.yaw); // CHIMERA's left
    if (best >= 48) { const sd = (e.pos.x - chimera.pos.x) * lx + (e.pos.z - chimera.pos.z) * lz >= 0 ? 1 : -1; tx = lx * sd; tz = lz * sd; }
    const throwM = best < 48 ? Math.max(4, Math.min(GRAPPLE.slamThrow + 6, best - 12)) : GRAPPLE.slamThrow;
    // which way it rolls: the side of its own body the throw goes toward
    const rs = (tx * Math.cos(e.yaw) - tz * Math.sin(e.yaw)) >= 0 ? 1 : -1;
    const csd = tx * lx + tz * lz >= 0 ? 1 : -1;
    releaseHold('slam');
    e.toss?.(tx * throwM, tz * throwM, rs, 0.75, GRAPPLE.slamDown);
    chimera.slam?.(csd);
    slamLand.t = 0.75; slamLand.e = e; slamLand.slot = e.slot ?? 0;
    CH.slamCd = GRAPPLE.slamCd; CH.used.slam++;
    regrabT = 0.6;
  }
  function slamLands(): void {
    const e = slamLand.e!; slamLand.t = -1; slamLand.e = null;
    if (!holdE) fxcam.hold?.(null);
    if (!live(e)) return;
    v3.set(e.pos.x, level.groundY(e.pos.x, e.pos.z), e.pos.z);
    ember = e; dealToEmber('CHIMERA', GRAPPLE.slamDamage, v3, 'body', 'ram'); ember = focusE();
    let hits = 0;
    for (const o of embers) {
      if (o === e || !live(o) || !o.exposed) continue;
      if (Math.hypot(o.pos.x - v3.x, o.pos.z - v3.z) > GRAPPLE.slamR) continue;
      o.stun?.(1.8); ember = o; dealToEmber('CHIMERA', GRAPPLE.slamArea, o.pos, 'body', 'ram'); ember = focusE();
      hits++;
    }
    if (swarm.alive > 0) swarm.blast(v3, 16);
    CH.used.slamHits += hits;
    events.emit('chimera.slam', { at: v3, slot: e.slot ?? 0, hits });
    events.emit('cam.hitstop', { frames: 5, at: v3 });
  }
  function breakFree(): void {
    const e = holdE!;
    CH.used.breakFree++;
    releaseHold('broke');
    regrabT = GRAPPLE.regrab;
    e.flinch?.(1, 1);
    hurtChimera(GRAPPLE.breakDamage * (H.tune.damage + 0.4), e.pos, true);
    say('It broke free and threw you: answer its bucks (push the arrow)', 2.2);
  }
  /** one tick of the hold: bucks, struggle, wrench ring, slam, let go */
  function holdTick(dt: number): void {
    const e = holdE!;
    if (!live(e) || !e.exposed) { releaseHold('dead'); return; }
    e.held?.(0.25);
    CH.holdT += dt;
    CH.struggle -= GRAPPLE.drain * dt;
    // bucks: a direction to push within the window
    CH.buckAge += dt; CH.wrenchAge += dt;
    if (!CH.buck) {
      buckNext -= dt;
      if (buckNext <= 0) {
        CH.buck = BUCKS[crng.int(0, 3)]; CH.buckWin = GRAPPLE.window * H.tune.tells; CH.buckLeft = CH.buckWin;
        e.flinch?.(CH.buck === 'L' ? -1 : 1, 1);
        events.emit('chimera.buck', { at: e.pos, dir: CH.buck, answered: null });
      }
    } else {
      CH.buckLeft -= dt;
      const mx = controls.moveX, my = controls.moveY;
      const want = CH.buck === 'L' ? -mx : CH.buck === 'R' ? mx : CH.buck === 'U' ? my : -my;
      const other = Math.max(CH.buck === 'L' || CH.buck === 'R' ? Math.abs(my) : Math.abs(mx), CH.buck === 'L' ? mx : CH.buck === 'R' ? -mx : CH.buck === 'U' ? -my : my);
      let res = 0;
      if (want > 0.5 && want >= other) res = 1; else if (other > 0.6 && CH.buckLeft < CH.buckWin - 0.12) res = -1; else if (CH.buckLeft <= 0) res = -1;
      if (res !== 0) {
        CH.buckRes = res; CH.buckAge = 0;
        if (res > 0) { CH.struggle = Math.min(1, CH.struggle + GRAPPLE.good); CH.used.buckGood++; chimera.wrench?.(true); }
        else { CH.struggle -= GRAPPLE.bad; CH.used.buckBad++; hurtChimera(5, e.pos, false); }
        events.emit('chimera.buck', { at: e.pos, dir: CH.buck, answered: res > 0 });
        CH.buck = ''; buckNext = crng.range(GRAPPLE.buckGap0, GRAPPLE.buckGap1);
      }
    }
    // the wrench ring: a press while the ring is in the band
    CH.ring += dt / GRAPPLE.ringPeriod; if (CH.ring >= 1) CH.ring -= 1;
    if (controls.hit('grab') && !holdFresh) {
      const good = CH.ring >= CH.ringLo && CH.ring <= CH.ringHi;
      CH.used.wrench++; CH.wrenchRes = good ? 1 : -1; CH.wrenchAge = 0;
      let opened = false;
      if (good) {
        CH.used.wrenchGood++;
        CH.wrench = Math.min(GRAPPLE.need, CH.wrench + 1);
        if (CH.wrench >= GRAPPLE.need) {
          const was = e.coreOpen > 0;
          e.forceOpen(was ? Math.min(9, e.coreOpen + GRAPPLE.keepS) : GRAPPLE.openS);
          opened = true;
          if (!was) teach('wrenched', `CORE FORCED OPEN: ${keyName('call', controls.device)} breaker strike, or keep wrenching to hold it open`, 3);
        }
        e.corePos(v3);
        ember = e; dealToEmber('CHIMERA', GRAPPLE.pressDamage, v3, e.coreOpen > 0 ? 'core' : 'body', 'crusher'); ember = focusE();
      } else { CH.wrench = Math.max(0, CH.wrench - 1); CH.struggle -= 0.08; }
      chimera.wrench?.(good);
      CH.ring = 0;
      events.emit('chimera.wrench', { at: e.corePos(v3), good, open: opened });
    }
    holdFresh = false;
    if (controls.hit('special') && CH.slamCd <= 0 && CH.holdT > 0.4) { doSlam(); return; }
    if (controls.hit('hop')) { releaseHold('let'); return; }
    if (CH.struggle <= 0) breakFree();
  }
  /** R20 (TEEN, round 5): no bite and no charge-and-smash any more. CHIMERA fights hand to hand in its own module
   *  (game/chimerafight.ts): WHIP (main button) / GRAB (the same button when the target is out of reach) / CLAW! (mash
   *  while it is held), POWER (wing-gust pounce), GUARD (shell guard, the slot below), BLAST (wing pods), DASH */
  const chimFight = TEEN ? createChimFight({
    ctx, embers, live, tgtOf, fo0, focusOn, kidTip,
    fireGun: (raw) => { chimeraFireGun('gunpod', raw, chimera.headPos(v1)); },
    guard: () => { if (CH.cd[GUARD_I] > 0 || CH.on[GUARD_I] > 0) events.emit('ui', { kind: 'buzz' }); else useSlot(GUARD_I, chimera.headPos(v1)); },
    claw: (from, dir, o) => { weapons.fire('claw', from, dir, 'CHIMERA', o); },
  }) : null;
  (INFO as unknown as { cf: typeof CF_INFO }).cf = CF_INFO;
  function kidChimera(head: THREE.Vector3, dt: number): void {
    void head;
    CH.sel = 0;
    chimFight?.tick(dt);
    // the guard tip when something big is coming at CHIMERA
    for (const e of embers) {
      if (!live(e)) continue;
      const wu = e.windup ?? '';
      if ((wu === 'slam' || wu === 'sweep') && Math.hypot(e.pos.x - chimera.pos.x, e.pos.z - chimera.pos.z) < 50) kidTip('guard');
    }
    if (titan?.present && !titanOn && tmeter >= 1) kidTip('titan');
    // round 4: the first time the TITAN POWER bar is there, say what it is for
    if (titan?.present && !titanOn && tmeter < 1) kidTip('titanbar');
    INFO.kidPower = CH.cd[TUSK_I]; INFO.kidPowerMax = Math.max(0.1, CH.max[TUSK_I]);
    INFO.kidGuardOn = CH.on[GUARD_I]; INFO.kidGuardCd = CH.cd[GUARD_I]; INFO.kidGuardMax = Math.max(0.1, CH.max[GUARD_I]);
  }
  // ------------------------------------------------------------------ round 3: the GRAND TITAN stage (TEEN)
  // The giant walks with its own walk (GrandTitan.setMove, camera relative), aims with the sight and has four big
  // buttons: FIRE (dragon bolts, hold), PUNCH (crane punch and shield bash in turn), POWER (wing blade slash, refills)
  // and GUARD (shield guard, hold); the FINISHER (ground quake) is offered when a monster is nearly beaten or the
  // finisher meter is full. Its hit / fire events become real hits through the weapons module (claw contact, a big
  // bolt), so sparks, chips, wounds, hit-stop, pops and shake all come from the same systems. CHIMERA's root stays
  // hidden at the giant's pose (the Embers and the split read chimera.pos). It splits back into the five when its
  // health runs out or the wave is won.
  const tv1 = new THREE.Vector3(), tv2 = new THREE.Vector3(), tv3 = new THREE.Vector3();
  /** R21: the titan's movement, weapons, combos, kicks, jump and flight (game/titanfight.ts) */
  const tfight = titan ? createTitanFight({
    ctx, titan, controls, aim: () => aim, embers: () => embers, live, closest: (e, q, out) => tgtOf(e).closest(q, out),
    target: titanTarget, strike: titanStrike, groundY: (x, z) => level.groundY(x, z),
    swarmBlast: (at, r) => { if (swarm.alive > 0) swarm.blast(at, r); }, tip: kidTip, buzz: () => events.emit('ui', { kind: 'buzz' }),
  }) : null;
  function startTitan(): void {
    if (!titan) return;
    titanOn = true; const I = INFO.titan; I.on = true; I.fightT = 0; I.act = ''; I.guard = false;
    TT.hp = TITAN.hp; TT.power = 0; TT.fin = 0; TT.punchI = 0; TT.turnT = 0; TT.splitT = -1; TT.fought = H.inWave;
    chimera.root.visible = false; chimera.root.rotation.x = 0;
    titan.begin(TT.at, TT.yaw);
    tfight?.reset();
    chimera.pos.copy(TT.at); chimera.yaw = TT.yaw;
    // the monsters hidden for the cutscene dive away and come up again somewhere else (never inside the giant)
    for (const e of hiddenE) if (live(e)) e.setMode('chimera', TT.at);
    kidTip('titanplay');
  }
  /** a monster's hit on the giant: GUARD blocks most of a hit from the front; the giant is never knocked back */
  function hurtTitan(amount: number, at: THREE.Vector3): void {
    if (!titan || amount <= 0 || cut.on) return;
    const k = titan.gt.damageScale(at) * (tfight ? tfight.onHurt(at) : 1), a = amount * TITAN.hurtK * k; // R21: dash, counter, air
    TT.hp = Math.max(0, TT.hp - a);
    damageTaken += a; INFO.hurtAge = 0; INFO.hurtAmount = a;
    events.emit('damage', { to: 'CHIMERA', at, amount: a, hp: TT.hp });
    if (k < 1) { titan.gt.point('shieldFace', tv1); ctx.fx.sparks(tv1, tv2.subVectors(at, tv1).normalize(), { count: 40, speed: 24, spread: 1.2, size: 0.3, life: 0.6, color: 0xe8e0ff, color2: 0xa585ff }); ctx.fx.glint(tv1, { size: 10, color: 0xcfc4ff, intensity: 4, life: 0.2 }); }
  }
  /** the nearest live, surfaced monster whose body is within r of p (writes its closest body point to out) */
  function titanTarget(p: THREE.Vector3, r: number, out: THREE.Vector3): EmberLike | null {
    let best: EmberLike | null = null, bd = r;
    for (const e of embers) {
      if (!live(e) || !e.exposed) continue;
      const d = tgtOf(e).closest(p, tv3);
      if (d < bd) { bd = d; best = e; out.copy(tv3); }
    }
    return best;
  }
  /** one landed strike on monster e at its body point pt (dir: the blow's direction): the claw contact through the
   *  weapons module (sparks, chips, slag, a wound, hit-stop, the hit and its damage), then the stagger */
  function titanStrike(e: EmberLike, pt: THREE.Vector3, dir: THREE.Vector3, damage: number, stagger: number, scale: number, move: string): void {
    m0.copy(pt).addScaledVector(dir, -1.5);
    m1.copy(dir); if (m1.lengthSq() < 1e-6) m1.set(0, 0, 1); m1.normalize();
    clawHit.e = null;
    const o = fo0(); o.damage = damage; o.reach = 5; o.scale = scale;
    weapons.fire('claw', m0, m1, 'CHIMERA', o);
    if (!live(e)) return;
    if (stagger > 0) e.stun?.(stagger);
    const c = Math.cos(e.yaw), sn = Math.sin(e.yaw);
    e.flinch?.(((pt.x - e.pos.x) * c - (pt.z - e.pos.z) * sn) >= 0 ? 1 : -1, 1);
    INFO.titan.hits[move] = (INFO.titan.hits[move] ?? 0) + 1;
  }
  /** the giant's hit moments (GrandTitan 'hit' events): punch / bash (reach), slash (ring), finisher (quake) */
  function titanHit(h: Extract<TitanEvent, { type: 'hit' }>): void {
    if (!titanOn || !titan) return;
    if (tfight?.hit(h)) return; // R21: the new weapons' and kicks' hits
    const gt = titan.gt, p = gt.group.position, fx = ctx.fx;
    const fwx = Math.sin(gt.heading), fwz = Math.cos(gt.heading);
    v1.set(h.at.x, level.groundY(h.at.x, h.at.z), h.at.z);
    if (h.move === 'punch' || h.move === 'bash') {
      // forgiving (R17): the move's reach sphere plus a pad, or a monster right in front of the giant
      let e = titanTarget(h.at, h.radius + TITAN.reachPad, tv2);
      if (!e) {
        tv1.set(p.x + fwx * 12, h.at.y, p.z + fwz * 12);
        e = titanTarget(tv1, 16, tv2);
      }
      fx.ring(v1, { ground: true, radius: h.move === 'bash' ? 12 : 9, color: 0xd8e2f0, life: 0.5, width: 1.6, intensity: 1.4 });
      if (e) {
        // strike its flank at body height (the claw comes in high; the side of the body is flesh, not spine plate)
        tgtOf(e).closest(tv1.set(h.at.x, e.pos.y + 5, h.at.z), tv2);
        tv3.subVectors(tv2, h.at); tv3.y *= 0.3;
        titanStrike(e, tv2, tv3, h.move === 'punch' ? TITAN.punch : TITAN.bash, h.stagger, 2.4, h.move);
        if (h.move === 'bash') { fx.ring(tv2, { radius: 12, color: 0xa585ff, life: 0.4, width: 2, intensity: 3 }); fx.glint(tv2, { size: 12, color: 0xcfc4ff, intensity: 4, life: 0.2 }); }
        else { fx.ring(tv2, { radius: 10, color: 0x3fd497, life: 0.4, width: 2, intensity: 3 }); fx.glint(tv2, { size: 12, color: 0xffffff, intensity: 4, life: 0.2 }); }
        events.emit('cam.shake', { amount: 0.6, at: tv2, distance: 0 });
      } else ctx.cue('whoosh', { dur: 0.4, gain: 0.6 });
    } else if (h.move === 'slash') {
      // the wing blades sweep a gold ring: every monster in it is cut
      v2.set(p.x, level.groundY(p.x, p.z), p.z);
      fx.ring(v2, { ground: true, radius: h.radius + 2, color: 0xffd640, life: 0.6, width: 3.5, intensity: 3 });
      fx.ring(v3.set(p.x, p.y + 12, p.z), { radius: h.radius, color: 0xfff1b8, life: 0.4, width: 2, intensity: 3.5, normal: v1.set(0, 1, 0) });
      let n = 0;
      for (const e of embers) {
        if (!live(e) || !e.exposed) continue;
        tv1.set(p.x, e.pos.y + 6, p.z);
        if (tgtOf(e).closest(tv1, tv2) > h.radius + TITAN.reachPad) continue;
        tv3.subVectors(tv2, tv1);
        titanStrike(e, tv2, tv3, TITAN.slash, h.stagger, 2.2, 'slash'); n++;
      }
      events.emit('cam.shake', { amount: n ? 0.8 : 0.4, at: v2, distance: 0 });
      ctx.cue('whoosh', { dur: 0.7 });
    } else if (h.move === 'finisher') {
      // the ground quake: rings, a dust wall, rubble, a flash; every monster in it takes the quake and a share of its core
      fx.ring(v1, { ground: true, radius: h.radius + 16, color: 0xd8e2f0, life: 1.0, width: 6, intensity: 2.6 });
      fx.ring(v1, { ground: true, radius: h.radius, color: 0xffd640, life: 0.8, width: 4, intensity: 3 });
      fx.dust(v1, { radius: h.radius * 0.6, count: 30, life: 1.2, color: 0xc9c0b1, height: 2 });
      fx.debris(v1, { count: 40, speed: 26, size: 1.3, life: 2, color: 0x6a5f52 });
      fx.light(v2.set(v1.x, v1.y + 6, v1.z), { color: 0xfff1b8, intensity: 260, range: 70, life: 0.5 });
      fx.post.flash(0.12, 0xfff4dc, 6); fx.post.radial(0.3, v1);
      events.emit('cam.shake', { amount: 1.4, at: v1, distance: 0 }); events.emit('cam.hitstop', { frames: 6, at: v1 });
      ctx.cue('pl.slam', { size: 1 });
      for (const e of embers) {
        if (!live(e) || !e.exposed) continue;
        tv1.set(h.at.x, e.pos.y + 4, h.at.z);
        if (tgtOf(e).closest(tv1, tv2) > h.radius + TITAN.reachPad) continue;
        tv3.subVectors(tv2, tv1);
        titanStrike(e, tv2, tv3, TITAN.quake, h.stagger, 3, 'finisher');
        if (live(e)) { ember = e; damageCore(TITAN.finShare * (e.kind === 'boss' ? 0.4 : 1) * (e.coreMax ?? FIGHT.coreMax)); ember = focusE(); } // round 6: the boss resists the share
      }
      TT.fin = 0;
    }
    if (swarm.alive > 0) swarm.blast(h.move === 'slash' || h.move === 'finisher' ? v1 : h.at, h.radius + 4);
  }
  /** each dragon bolt (GrandTitan 'fire' events): a big, bright shell from the dragon head to the sight's point */
  function titanBolt(f: Extract<TitanEvent, { type: 'fire' }>): void {
    if (!titanOn) return;
    aimIn.point = f.to; aimIn.dir = null;
    const o = fo0(); o.damage = TITAN.bolt; o.scale = 1.3;
    weapons.fire('bowcannon', f.from, aimIn, 'CHIMERA', o);
    ctx.fx.glint(f.from, { size: 7, color: 0x8fe8ff, intensity: 4, life: 0.15 });
  }
  /** each heavy footfall: dust and a ground ring (CHIMERA's step effects), a small shake; crawlers under it are stamped */
  function titanStep(at: THREE.Vector3): void {
    if (!titanOn) return;
    events.emit('chimera.step', { foot: 'titan', at });
    events.emit('cam.shake', { amount: 0.16, at, distance: 0 });
    if (swarm.alive > 0) swarm.blast(at, 6);
  }
  /** the FINISHER is offered when a monster near the giant is nearly beaten, or the finisher meter is full */
  function titanFinReady(): boolean {
    if (TT.fin >= 1) return true;
    const p = chimera.pos;
    for (const e of embers) {
      if (!live(e) || !e.exposed) continue;
      if (Math.hypot(e.pos.x - p.x, e.pos.z - p.z) > 70) continue;
      if ((e.coreHp ?? 1) / Math.max(1, e.coreMax ?? 1) <= TITAN.finAt) return true;
    }
    return false;
  }
  /** TEEN: a few seconds after the wave is won the giant (or CHIMERA) splits back into the five */
  /** round 4 (TEEN): CHIMERA is not split by the first wave it wins: it carries over into the next wave (the TITAN POWER
   *  meter keeps filling there), so the Grand Titan is always reachable; a second won wave splits it as before */
  function chimWaveWon(dt: number): boolean {
    if (H.inWave) { wonCall = ''; TT.splitT = -1; return false; }
    if (wonCall === '') {
      wonCall = chimCarry < KID.chimCarry ? 'stay' : 'split';
      if (wonCall === 'stay') { chimCarry++; hud.banner?.('GREAT JOB!', 'CHIMERA keeps going: the next monster is coming', 2.6); }
    }
    return wonCall === 'split' && waveWonSplit(dt);
  }
  function waveWonSplit(dt: number): boolean {
    if (H.inWave) { TT.splitT = -1; if (titanOn) TT.fought = true; return false; }
    // round 4: the giant formed in a breather waits for the next wave (it splits after a wave it fought in)
    if (titanOn && !TT.fought) return false;
    // round 5 integrator (TEEN): the giant usually forms when CHIMERA has the monster nearly beaten, so its stint was a few
    // seconds; it stays into the next wave until it has fought KID.titanStay seconds (a whole fight as the giant)
    if (TEEN && titanOn && INFO.titan.fightT < KID.titanStay) { if (TT.fought) hud.banner?.('GREAT JOB!', 'GRAND TITAN keeps going: the next monster is coming', 2.6); TT.fought = false; TT.splitT = -1; return false; }
    if (TT.splitT < 0) TT.splitT = TITAN.splitDelay;
    TT.splitT -= dt;
    if (TT.splitT > 0) return false;
    TT.splitT = -1;
    return true;
  }
  function titanPlay(dt: number): void {
    if (!titan) return;
    const gt = titan.gt, I = INFO.titan, p = gt.group.position;
    I.fightT += dt; CH.fightT += dt;
    TT.power = Math.max(0, TT.power - dt);
    // R21: run / strafe / dash / jump / fly, the weapon wheel, PUNCH combos, the KICK, GUARD: game/titanfight.ts
    // (the old 5.5 m/s walk, FIRE = dragon bolts and PUNCH = crane punch / shield bash in turn are replaced)
    gt.aimAt(aim.point);
    tfight?.tick(dt);
    // POWER (wing blade whirl) and the FINISHER stay here (on the ground; Enter / Y the FINISHER). Round 5 integrator: the
    // whirl is POWER (right click / LT) with ROTOR BLADES picked (else POWER is the spin kick, titanfight.ts); F / X is DASH
    if (tfight ? controls.hit('special') && INFO.titan.weapon === 'rotor' : controls.hit('grab')) {
      if (TT.power <= 0 && tfight?.canPower() !== false && gt.play('slash', !!gt.action && gt.action !== 'finisher')) { TT.power = TITAN.powerCd; I.moves.slash++; } else events.emit('ui', { kind: 'buzz' });
    }
    const fin = titanFinReady();
    if (controls.hit('call')) {
      if (fin && tfight?.canPower() !== false && gt.play('finisher', !!gt.action)) { I.moves.finisher++; TT.turnT = 0.9; TT.fin = 0; } else events.emit('ui', { kind: 'buzz' });
    }
    titan.update(dt);
    // the giant stands on the ground at its centre, inside the arena, and never inside a monster
    level.clampToArena(p);
    for (const e of embers) {
      if (!live(e) || !e.exposed || (tfight?.height ?? 0) > 9) continue;
      const d = tgtOf(e).closest(tv1.set(p.x, e.pos.y + 4, p.z), tv2), R = 8;
      if (d < R) { const dx = p.x - tv2.x, dz = p.z - tv2.z, l = Math.hypot(dx, dz); if (l > 1e-3) { p.x += (dx / l) * (R - d); p.z += (dz / l) * (R - d); } }
    }
    if (tfight) tfight.post(dt); else p.y += (level.groundY(p.x, p.z) - p.y) * Math.min(1, dt * 8); // R21: jump / flight height
    // CHIMERA's (hidden) pose follows the giant: the Embers hunt it there and the split starts from it
    chimera.pos.copy(p); chimera.yaw = gt.heading;
    if (swarm.alive > 0) swarm.blast(p, 8);
    I.hp = TT.hp; I.max = TITAN.hp; I.power = TT.power; I.powerMax = TITAN.powerCd; I.fin = TT.fin; I.finReady = fin;
    I.guard = gt.guarding; I.act = gt.action ?? '';
    kidTip('titanplay');
    if (TT.hp <= 0) requestSplit(true);
    else if (waveWonSplit(dt)) requestSplit(false);
    ember = focusE();
  }
  function chimeraPlay(dt: number): void {
    const head = chimera.headPos(v1);
    CH.fightT += dt;
    // timers
    for (let i = 0; i < CHIMERA_ROW.length; i++) {
      const S = CHIMERA_ROW[i];
      CH.cd[i] = Math.max(0, CH.cd[i] - dt); CH.flash[i] = Math.max(0, CH.flash[i] - dt);
      if (S.ammo > 0 && CH.ammo[i] <= 0 && CH.cd[i] <= 0) CH.ammo[i] = S.ammo;
      if (CH.on[i] > 0) { CH.on[i] = Math.max(0, CH.on[i] - dt); if (CH.on[i] <= 0 && i === GUARD_I) chimera.guard?.(false); }
    }
    regrabT = Math.max(0, regrabT - dt); CH.slamCd = Math.max(0, CH.slamCd - dt);
    CH.counterT = Math.max(0, CH.counterT - dt); CH.counterAge += dt;
    if (CH.counterT <= 0) counterE = null;
    if (slamLand.t >= 0) { slamLand.t -= dt; if (slamLand.t <= 0) slamLands(); }
    // brace (R9): stamina drains while braced, so it is a timed answer, not a turtle
    braceLock = Math.max(0, braceLock - dt);
    const wantBrace = !TEEN && controls.down('brace') && !holdE && braceLock <= 0; // R17 (TEEN): the brace key is GUARD
    if (wantBrace && !braceOn && CH.brace >= GRAPPLE.braceMin) { braceOn = true; braceAt = time; }
    else if (!wantBrace) braceOn = false;
    if (braceOn) { CH.brace -= GRAPPLE.braceDrain * dt; if (CH.brace <= 0) { CH.brace = 0; braceOn = false; braceLock = 0.6; say('Brace spent: time it to the hit', 1.2); } }
    else CH.brace = Math.min(1, CH.brace + GRAPPLE.braceFill * dt);
    chimera.brace(braceOn);
    // R6: camera-relative walking; the beast turns toward the stick at its own turn rate (not while it holds)
    const mx = controls.moveX, my = controls.moveY, mag = Math.min(1, Math.hypot(mx, my));
    let move = 0, turn = 0;
    if (mag > 0.08 && !holdE) {
      const cy = Math.cos(aim.yaw), sy = Math.sin(aim.yaw);
      const wx = sy * my - cy * mx, wz = cy * my + sy * mx;
      let diff = wrap(Math.atan2(wx, wz) - chimera.yaw);
      if (Math.abs(diff) > 2.45 && !TEEN) { move = -mag * 0.7; diff = wrap(diff - Math.PI); } // R20 (TEEN): it turns round, it does not back up
      else move = mag * Math.max(0, Math.cos(Math.min(Math.abs(diff), 1.57)));
      turn = clamp(-diff * 2.5, -1, 1);
    }
    chimera.update(dt, { move, turn });
    // R9: the weapon row. Q / E (LB / RB) pick; RT / LMB fires the picked tool; LT / RMB is the tusk charge (the shell
    // guard when the tusk is picked; the slam in a hold)
    const ws = TEEN ? 0 : (controls.hit('next') ? 1 : 0) - (controls.hit('prev') ? 1 : 0);
    if (ws !== 0) {
      CH.sel = (CH.sel + ws + CHIMERA_ROW.length) % CHIMERA_ROW.length; chimeraWeapon = CH.sel;
      events.emit('chimera.weapon', { slot: CH.sel, id: CHIMERA_ROW[CH.sel].id }); events.emit('ui', { kind: 'select' });
      if (!taught[`slot${CH.sel}`] && H.wave <= 1) teach(`slot${CH.sel}`, CHIMERA_ROW[CH.sel].why, 3.4); else say(CHIMERA_ROW[CH.sel].label, 0.8);
    }
    strikeCd = Math.max(0, strikeCd - dt); heldT = holdE ? 999 : Math.max(0, heldT - dt);
    if (TEEN) kidChimera(head, dt);
    else if (controls.down('fire')) useSlot(CH.sel, head);
    if (TEEN) { /* R17: no grab, hold, brace or strike for the kids */ }
    else if (holdE) holdTick(dt);
    else {
      if (controls.hit('special')) useSlot(CH.sel === TUSK_I ? GUARD_I : TUSK_I, head);
      // the tusk charge: the first Ember it reaches is staggered and shoved (the ram's dust wedge and shock ring)
      if (chimera.charging && !biteDone) {
        for (const e of embers) {
          if (!live(e) || !e.exposed) continue;
          if (Math.hypot(e.pos.x - head.x, e.pos.z - head.z) > RULES.tuskRange) continue;
          biteDone = true;
          m1.set(Math.sin(chimera.yaw), 0, Math.cos(chimera.yaw));
          const o = fo0(); o.damage = CHIMERA_ROW[TUSK_I].damage; o.reach = 16; o.scale = 1.6;
          weapons.fire('ram', head, m1, 'CHIMERA', o);
          e.stun?.(1.8); focusOn(e);
          teach('tusk', `STAGGERED: claw it (${keyName('grab', controls.device)}), or hold ${keyName('grab', controls.device)} to pin it`, 2.4);
          break;
        }
      }
      // R20 (cast=mil): the melee button: claws / tail whip / grapple line, held = paw pin; the pounce (game/milmelee.ts)
      mel?.tick(dt);
    }
    mel?.fxTick(dt);
    // horde: it stamps Scuttlers flat
    if (swarm.alive > 0) swarm.blast(chimera.pos, 9);
    if (heldT > 0 && heldE && live(heldE)) ember = heldE;
    if (controls.hit('call') && !TEEN) strikeTry(head);
    // horde: the link charge drains while CHIMERA holds together; at 0 (or integrity 0) it splits
    // R17 / round 3 (TEEN): no hidden timer: CHIMERA lasts until the wave is won (or it is broken)
    if (!TEEN) H.charge = Math.max(0, H.charge - dt / CHARGE_S);
    // round 3 (TEEN): the GRAND TITAN meter also fills with time as CHIMERA fights
    if (TEEN && titan?.present) { tmeter = Math.min(1, tmeter + dt / KID.titanTime); INFO.titan.meter = tmeter; }
    // the five rest inside the beast: their own armour is patched while CHIMERA fights (they split at this health)
    for (const id of UNIT_ORDER) H.hpAt[id] = Math.min(100, H.hpAt[id] + 1.2 * dt);
    if (phase === 'chimera') {
      if (chimera.integrity <= 0) { if (TEEN) requestSplit(true); else split(true); }
      else if (!TEEN && H.charge <= 0) split(false);
      else if (TEEN && chimWaveWon(dt)) requestSplit(false);
      // R21 (cast=mil): the TITAN meter (time and damage as CHIMERA) and the call (V / L3), not during a pin
      else if (mt) mt.chimTick(dt, !holdE);
      // R16 third stage (TEEN): from CHIMERA, with the GRAND TITAN meter full, TEAM UP again (Enter / Y, or V / L3)
      else if (TEEN && titan?.present && !titanOn && (controls.hit('call') || controls.hit('form'))) {
        if (tmeter >= 1 && !holdE) startCutTitan(); else events.emit('ui', { kind: 'buzz' });
      }
    }
    ember = focusE();
  }

  /** R17 (TEEN): "Try again": the wave the squad lost on starts over (wave 1 from the fight, no drive) */
  function restartWave(w: number): void {
    waveOverride = Math.max(1, w);
    INFO.kidRetries++;
    api.goto('fight');
    waveOverride = 0;
  }
  function again(): void {
    const w = Number(ctx.flags.get('wave') ?? 1);
    api.goto(w > 1 ? 'fight' : 'approach');
  }
  function retry(): void {
    if (checkpoint === 'chimera') { api.goto('chimera'); return; }
    const keep = { link: ck.link, trench: ck.trench.slice() };
    api.goto('fight');
    link = keep.link; linkFull = link >= 1;
    for (let i = 0; i < 4; i++) if (keep.trench[i]) level.dig(level.trench[i].side, 999);
    ck.link = keep.link; ck.trench = keep.trench;
    say('Retry: LINK and trench kept', 2);
    syncState();
  }

  /** R11: resolve what is under the sight for the player's current weapon (once per tick, before anything fires) */
  function updateAim(dt: number): void {
    const chim = phase === 'chimera' || phase === 'strike';
    let w1: WeaponKind | '' = '', w2: WeaponKind | '' = '';
    if (chim && titanOn && titan) { w1 = 'gunpod'; titan.gt.point('dragonMouth', aim.muzzle); }
    else if (chim && mt?.on) w1 = mt.sight(aim.muzzle); // R21 (cast=mil): fists in reach, else the picked blaster
    else if (chim) { w1 = CHIMERA_WEAPONS[chimeraWeapon]; chimera.headPos(aim.muzzle); }
    else { const mw = standK(active) > 0 ? STAND_WEAPONS[active] : MACHINE_WEAPONS[active]; w1 = mw[0]; w2 = mw[1]; units[active].muzzle(aim.muzzle); }
    resolveAim(ctx, aim, dt, w1, w2, controls.down('fire'));
  }
  function update(dt: number): void {
    ember = focusE();
    if (botOn) botTick(ctx, api, dt);
    // round 4 (tests): a scripted first-time player (game/kidsim.ts) writes its inputs here, like the bot
    (globalThis as unknown as { __tickHook?: (dt: number) => void }).__tickHook?.(dt);
    controls.sample(dt);
    // R16: the world stands still while a transformation cutscene plays
    if (cut.on) { cutFrame(dt); return; }
    // R21 (cast=mil): the short CHIMERA -> TITAN transition also stands the world still
    if (mt?.frozen) { mt.cutTick(dt); syncState(); return; }
    // horde: the HUD panel, lock-on and markers follow the focus; Tab / D-pad cycle it; a dead focus moves on
    horde.refocus(units[active].root.position);
    const tstep = (controls.hit('tnext') ? 1 : 0) - (controls.hit('tprev') ? 1 : 0);
    if (tstep !== 0 && phase !== 'start' && !TEEN) { // round 3: no target cycling for the kids (the HUD never shows it)
      if (horde.cycle(tstep, units[active].root.position)) { events.emit('ui', { kind: 'select' }); say(`Target: Ridgeback ${(ctx.ember.slot ?? 0) + 1}`, 0.9); }
      else events.emit('ui', { kind: 'buzz' });
    }
    ember = focusE();
    if (input.hit('m')) { muted = !muted; ctx.audio.setMuted(muted); }
    // round 5 integrator (TEEN): C toggles the first-person view (fxcam/fpview.ts). R22 (cast=mil): C toggles it while
    // the player's machine stands (or first person is on), else it still steps the chase distance
    if (input.hit('c') && !TEEN) { if (phase !== 'start' && ((phase === 'approach' || phase === 'fight') && standK(active) > 0 || FP.want || mt?.on)) toggleFp(); else fxcam.cycle(); }
    if (controls.hit('lock')) { aim.lockOn = !aim.lockOn; say(aim.lockOn ? 'Camera locked on the Ridgeback' : 'Lock-on off', 0.9); }
    if (!live(ember)) aim.lockOn = false;
    updateAim(dt);
    if (controls.hit('pause') && phase !== 'start') {
      paused = !paused;
      events.emit('ui', { kind: 'pause' });
    }
    if (input.hit('r') && phase !== 'start') {
      // horde: R on the loss card starts the run again (from wave 1, or from the wave=N test flag)
      if (phase === 'lose') again(); else api.goto('approach');
      return;
    }
    tipGap = Math.max(0, tipGap - dt);
    INFO.hurtAge += dt; INFO.tapAge += dt; INFO.tellLeft = Math.max(0, INFO.tellLeft - dt); INFO.strikeWhyT = Math.max(0, INFO.strikeWhyT - dt);
    if (paused) { syncState(); return; }
    time += dt; phaseTime += dt;
    level.update(dt, time);
    for (let i = 0; i < 4; i++) if (level.trench[i].done) ck.trench[i] = true;

    switch (phase) {
      case 'start':
        if (!teenLoaded) break; // round 5 integrator (TEEN): the start card says "Loading..." until the models are in
        if (controls.hit('call') || controls.hit('hop')) { hud.card(null); setPhase('approach'); checkpoint = 'fight'; }
        break;
      case 'approach':
        vehiclePlay(dt);
        if (phase === 'approach' && units[active].root.position.z > -110) setPhase('fight');
        break;
      case 'fight':
        vehiclePlay(dt);
        // R6: Enter, or hold Y on the pad for half a second
        const hy = controls.held('call');
        if (phase === 'fight' && (input.hit('enter') || (controls.down('call') && hy >= 0.45 && hy < 0.45 + dt * 1.5))) {
          // fixer 2: the call needs LINK full, the trench dug and the player's machine near the deck (a machine 200 m out
          // could not reach its start pose in the drive and was cut there under a white flash)
          // R16 (TEEN): no call drive, so no distance rule: the call is a cutscene
          // round 5 integrator (TEEN): never TEAM UP before the teen CHIMERA model is in (goto paths skip the start card)
          const ready = link >= 1 && (TEEN || level.trenchDone >= 4) && teenLoaded, far = !TEEN && callFar();
          if (ready && !far) { if (TEEN) startCutChimera(); else enterCall(); }
          else {
            events.emit('ui', { kind: 'buzz' });
            say(!ready ? `Not yet: LINK ${Math.floor(link * 100)}%, trench ${level.trenchDone}/4` : `Too far: bring ${active} within ${CALL_FAR} m of the deck`, 1.6);
          }
        }
        break;
      case 'call': {
        // weapons keep working during the drive (R3 i): the AI and the player's J
        for (const id of UNIT_ORDER) {
          fireCd[id] = Math.max(0, fireCd[id] - dt);
          units[id].specialCd = Math.max(0, units[id].specialCd - dt);
          if (id !== active) tryFire(units[id]);
          else if (controls.down('fire')) fireAimed(units[id]);
        }
        callDrive(dt);
        const keyT = phaseTime - RULES.callKeyStart;
        while (keyT >= 0 && keysTurned < 5 && keyT >= keysTurned * (RULES.callKeys / 5)) {
          events.emit('combine.key', { id: UNIT_ORDER[keysTurned], index: keysTurned });
          keysTurned++;
        }
        let parked = 0;
        for (const id of UNIT_ORDER) if (call[id].parked) parked++;
        if ((parked === 5 && keysTurned >= 5) || phaseTime >= Math.min(CALL_MAX, R1_LIMIT - combine.duration)) startBuild();
        break;
      }
      case 'build':
        buildPlay(dt);
        combine.update(dt);
        if (combine.done) enterChimera();
        break;
      case 'chimera':
        if (titanOn) titanPlay(dt); else if (mt?.on) mt.tick(dt); else chimeraPlay(dt);
        break;
      case 'strike':
        ember = strikeE ?? focusE();
        if (holdE && live(holdE)) holdE.held?.(0.25);
        CH.fightT += dt;
        chimera.update(dt, { move: 0, turn: 0 });
        while (!struck && pulses < 5 && phaseTime >= strikeAt - 0.4 + pulses * 0.08) {
          events.emit('strike.pulse', { index: pulses, at: chimera.headPos(v1) });
          pulses++;
        }
        if (!struck && phaseTime >= strikeAt) {
          struck = true;
          events.emit('strike.hit', { at: ember.corePos(v1) });
          // R8: a finisher, not the win: it tears out a share of the core; the kill comes when the core is empty
          damageCore(FIGHT.strikeShare * (ember.coreMax ?? FIGHT.coreMax));
          strikeCd = FIGHT.strikeCd;
          if ((ember.coreHp ?? 1) <= 0) { if (tow.on) { weapons.release(tow.id); tow.on = false; } ember.kill(); onKill(ember); }
          else say(`BREAKER STRIKE: core ${Math.ceil(100 * (ember.coreHp ?? 0) / (ember.coreMax ?? FIGHT.coreMax))}% left`, 2);
        }
        if (struck && ember.state === 'dead' && phaseTime >= strikeAt + RULES.winHold) { releaseHold('dead'); setPhase('chimera'); fxcam.chase(chimera.root, 'chimera'); }
        else if (struck && ember.state !== 'dead' && phaseTime >= strikeAt + 0.8) {
          // the finisher tears it out of the jaw: it reels (staggered) and CHIMERA can take it again
          const e = holdE; releaseHold('strike'); if (e && live(e)) e.stun?.(1.6);
          setPhase('chimera'); fxcam.chase(chimera.root, 'chimera');
        }
        break;
      case 'win':
        if (winCard && phaseTime >= 2.5) {
          winCard = false;
          // round 6 (mode=boss): the kid win card
          if (TEEN) { const m = Math.floor(time / 60), sc = Math.floor(time % 60); hud.card('YOU WON!', ['You beat King Crag!', `Time ${m}:${String(sc).padStart(2, '0')}`, 'PLAY AGAIN']); }
          else hud.card('FIRST KILL', winLines);
        }
        if (TEEN && BOSS && !winCard && phaseTime > 3 && (controls.hit('call') || controls.hit('hop') || controls.hit('fire'))) { api.goto('approach'); return; }
        break;
      case 'lose':
        // R17 (TEEN): one press of the big button starts the same wave again
        if (TEEN && phaseTime > 0.6 && (controls.hit('call') || controls.hit('hop') || controls.hit('fire'))) { restartWave(H.wave); return; }
        break;
    }
    // R16: the call started a cutscene this tick: from here on the world stands still (no horde, shots or Ember step)
    if (cut.on || mt?.frozen) { syncState(); return; }
    if (phase === 'fight' || phase === 'approach' || phase === 'chimera' || phase === 'strike' || phase === 'call' || phase === 'build') hordeTick(dt);
    // the wreck targets follow the wreck meshes (they sink)
    for (let i = 0; i < horde.wrecks.length; i++) {
      const w = horde.wrecks[i], f = wreckFrames[i];
      if (!w.on) continue;
      f.position.set(w.x, level.groundY(w.x, w.z) - w.sink * 2.4, w.z); f.rotation.set(0, w.yaw, 0); f.updateMatrixWorld();
    }
    weapons.update(dt);
    machines.update(dt, time);
    if (phase !== 'start') horde.update(dt, time);
    for (let i = hiddenE.length - 1; i >= 0; i--) { const e = hiddenE[i]; if (live(e) && e.state === 'dive') e.root.visible = false; else hiddenE.splice(i, 1); }
    ember = focusE();
    syncState();
  }

  function syncState(): void {
    if ((phase === 'chimera' || phase === 'strike') && heldT > 0 && heldE && live(heldE)) ember = heldE;
    st.phase = phase; st.time = time; st.phaseTime = phaseTime; st.active = active; st.link = link;
    st.disabled.length = 0;
    for (const id of UNIT_ORDER) { st.hp[id] = units[id].hp; if (units[id].disabled) st.disabled.push(id); }
    st.trench = level.trenchDone;
    st.ember.state = ember.state; st.ember.heat = ember.heat; st.ember.coreOpen = ember.coreOpen; st.ember.mode = ember.mode;
    st.ember.pos[0] = ember.pos.x; st.ember.pos[1] = ember.pos.y; st.ember.pos[2] = ember.pos.z;
    st.chimera.integrity = phase === 'build' ? INFO.buildIntegrity : chimera.integrity; st.chimera.active = chimera.active;
    st.combine.progress = combine.progress; st.combine.perfects = combine.perfects;
    st.result = result; st.bot = botOn; st.paused = paused;
    st.stats.time = result === 'win' ? winTime : time; st.stats.perfects = combine.perfects; st.stats.damageTaken = damageTaken;
    st.prompt = promptText();
    objective();
    const hs = st.horde!;
    hs.wave = H.wave; hs.cleared = H.cleared; hs.kills = H.kills; hs.alive = horde.alive(); hs.queue = H.queue;
    hs.breather = H.inWave ? 0 : Math.max(0, H.breather); hs.best = Math.max(H.best, readBestCached); hs.scuttlers = swarm.alive;
    hs.charge = H.charge; hs.splits = H.splits;
    INFO.coreHp = ember.coreHp ?? 0; INFO.coreMax = ember.coreMax ?? FIGHT.coreMax;
    INFO.charge = H.charge; INFO.breather = hs.breather; INFO.queue = H.queue; INFO.banner = H.firstKill;
    ember = focusE();
  }
  const readBestCached = readBest();
  function promptText(): string {
    if (cut.on) return 'Cutscene: press to skip';
    switch (phase) {
      case 'start': return 'Enter: start';
      case 'approach': return 'Drive north to the deck (move, Q / E switch)';
      case 'fight':
        if (link >= 1 && (TEEN || level.trenchDone >= 4) && !INFO.noChimera) return !TEEN && callFar() ? 'Drive back to the deck to call CHIMERA' : 'Enter: call CHIMERA';
        if (ember.exposed && coreOpenNow()) return 'CORE OPEN: hit it now';
        if (level.trenchDone < 4) return `Fight to fill LINK. Behemoth digs the trench (${level.trenchDone}/4): hold special at a marker`;
        return 'Fight to fill LINK (aim and fire, special)';
      case 'call': return 'CHIMERA: turning keys';
      case 'build': return 'Hold J: covering fire. K: shell guard. Tap Space on each lock. Hold Enter to skip';
      case 'chimera': {
        if (mt?.on) return 'TITAN';
        const T = holdE;
        if (T && (T.coreOpen > 0 || (T.toppled ?? 0) > 0) && strikeCd <= 0) return 'ENTER: BREAKER STRIKE';
        if (T) return 'PIN: answer the bucks, wrench the core open, slam or let go';
        if (CH.counterT > 0) return 'Braced: free whip and line';
        return 'Pick a tool and fire, tusk charge, melee: tail whip, line, claws; brace on the hit';
      }
      case 'strike': return '';
      case 'win': return '';
      case 'lose': return '';
    }
  }
  /** the objective line and the one-line hint (always says what to do next) */
  let objTick = 0, objPhase: Phase | '' = '';
  function objective(): void {
    // fight integrator (fix c): the hint strings are rebuilt ten times a second (and on a phase change), not every tick
    if (++objTick < 6 && phase === objPhase) return;
    objTick = 0; objPhase = phase;
    if (cut.on) { INFO.objective = ''; INFO.hint = ''; INFO.goal = ''; INFO.goalAct = ''; return; }
    if (TEEN) kidGoal();
    const u = units[active];
    const K = (a: PromptAction): string => keyName(a, controls.device);
    let o = '', h = '';
    switch (phase) {
      case 'start': o = 'Briefing'; h = 'Press Enter to deploy'; break;
      case 'approach': o = 'Reach the rail yard deck'; h = 'Drive north with W. The squad follows you'; break;
      case 'fight': {
        if (link >= 1 && level.trenchDone >= 4 && !INFO.noChimera && !(ember.exposed && coreOpenNow()) && H.wave <= 1 && H.kills === 0) { o = 'CALL CHIMERA (or finish it with the squad)'; h = !TEEN && callFar() ? `Too far out: bring ${active} back within ${CALL_FAR} m of the deck` : `Press ${controls.device === 'pad' ? 'and hold Y' : 'Enter'}: the five machines combine on the deck`; break; }
        o = H.wave <= 1 && H.kills === 0 ? `Kill the Ridgeback  |  LINK ${Math.floor(link * 100)}%  |  Trench ${level.trenchDone}/4`
          : !H.inWave ? `WAVE ${H.wave} CLEARED  |  next wave in ${Math.ceil(Math.max(0, H.breather))} s  |  Kills ${H.kills}  |  LINK ${Math.floor(link * 100)}%`
          : `WAVE ${H.wave}  |  Ridgebacks ${horde.alive()}${H.queue ? ` (+${H.queue})` : ''}${swarm.alive ? `  |  Scuttlers ${swarm.alive}` : ''}  |  Kills ${H.kills}  |  LINK ${Math.floor(link * 100)}%`;
        if (!H.inWave) h = 'Breather: Phoenix repairs the squad. Re-form and get ready';
        else if (u.disabled) h = `Your machine is down: switch with ${K('switch')} (Phoenix repairs with ${K('special')})`;
        else if (ember.state === 'tell' && Math.hypot(ember.target.x - u.root.position.x, ember.target.z - u.root.position.z) < RULES.tellFlee + 6) h = `The ground is bulging under you: drive away or hop (${K('hop')})`;
        else if (ember.state === 'slam' && Math.hypot(ember.pos.x - u.root.position.x, ember.pos.z - u.root.position.z) < RULES.slamFlee) h = `Spine plates up: back off or hop (${K('hop')})`;
        else if (active === 'LADON' && tow.on) h = tow.braced ? 'Stabilisers down: grip, no steering. Release brace to tow' : `Back away to pull, sideways or across the trench to topple. ${K('brace')} stabilisers, ${K('special')} let go`;
        else if (ember.exposed && coreOpenNow()) h = `Core open: put the sight on the core and fire (${K('fire')}): this is when it gets hurt`;
        else if (ember.exposed) h = `It is up: aim with the sight, ${K('fire')} fire, ${K('special')} ${KEY_NAMES[active].k}`;
        else if (link >= 1) h = `LINK full. Behemoth is digging: help it, or hold ${K('special')} at a marker`;
        else if (INFO.prepos) h = 'Squad moving to the deck. Keep firing to finish LINK';
        else h = 'It is burrowing: watch the tremor line, wait for it to surface';
        break;
      }
      case 'call': o = 'CHIMERA: the call'; h = 'Machines moving to their start poses. Keys turning'; break;
      case 'build': {
        o = `Hold the line  |  Build ${Math.floor(combine.progress * 100)}%`;
        if (ember.state === 'tell' || ember.state === 'slam') h = INFO.guardCd <= 0 ? `It is attacking: ${K('special')} shell guard, hold ${K('fire')} to stagger it` : `It is attacking: hold ${K('fire')} to stagger it`;
        else if (combine.nextTap > 0 && combine.nextTap < 0.9) h = `Tap ${K('hop')} as the ring closes`;
        else h = `Hold ${K('fire')}: every gun fires at the Ridgeback`;
        break;
      }
      case 'chimera': {
        if (mt?.on) { [o, h] = mt.objective(); break; }
        o = H.wave <= 1 && H.kills === 0 ? `Kill it as CHIMERA  |  core ${Math.ceil(100 * (ember.coreHp ?? 0) / (ember.coreMax ?? FIGHT.coreMax))}%  |  Link charge ${Math.ceil(H.charge * 100)}%` : !H.inWave ? `WAVE ${H.wave} CLEARED  |  next wave in ${Math.ceil(Math.max(0, H.breather))} s` : `WAVE ${H.wave}  |  Ridgebacks ${horde.alive()}${H.queue ? ` (+${H.queue})` : ''}  |  Kills ${H.kills}  |  Link charge ${Math.ceil(H.charge * 100)}%`;
        const T = holdE, wu = ember.windup ?? '';
        if (T) h = T.coreOpen > 0 ? (strikeCd <= 0 ? `Core open under your paws: ${K('call')} BREAKER STRIKE` : `Core open: keep wrenching (${K('grab')} on the ring), strike in ${Math.ceil(strikeCd)} s`) : `Wrench: ${K('grab')} when the ring is in the band (${CH.wrench}/${GRAPPLE.need}). ${K('special')} slam it, ${K('hop')} let go`;
        else if (CH.counterT > 0) h = `Braced! It is reeling: mash ${K('grab')} claws, hold ${K('grab')} to pin it`;
        else if (CH.mel.combo >= 2) h = `CLAWS x${CH.mel.combo}: keep pressing ${K('grab')}, every fifth swipe is a finisher`;
        else if (wu === 'slam' || wu === 'sweep' || (wu === 'breach' && Math.hypot(ember.target.x - chimera.pos.x, ember.target.z - chimera.pos.z) < 30)) h = `${wu === 'sweep' ? 'Tail whip' : wu === 'breach' ? 'It is coming up under you' : 'Ridge slam'} coming: ${K('brace')} brace just before it lands`;
        else if (ember.exposed && ((ember.staggered ?? 0) > 0 || (ember.toppled ?? 0) > 0)) h = CH.mel.mode === 'claw' ? `It is reeling: mash ${K('grab')} claws, hold ${K('grab')} to pin it` : `It is reeling: ${K('grab')} line it in, or ${K('dash')} pounce on it`;
        else if (mt?.present && MT_INFO.meter >= 1) h = `TITAN READY: ${K('form')} stands CHIMERA up as TITAN (fists, spin kick, rotor blades, flight)`;
        else if (titan?.present && !titanOn) h = `${K('form')}: GRAND TITAN. Or ${K('special')} tusk charge, ${K('grab')} grab, ${K('next')} weapons`;
        else if (ember.exposed) h = CH.mel.mode === 'line' ? `${K('grab')} GRAPPLE LINE: reel it to your claws (${Math.round(CH.mel.lineD)} m). ${K('special')} tusk charge, ${K('next')} weapons` : CH.mel.mode === 'claw' ? `${K('grab')} CLAWS: mash it. Hold ${K('grab')} on a reeling one to pin it` : `${K('grab')} TAIL WHIP in reach, line beyond it (aim at it). ${K('dash')} pounce, ${K('next')} weapons`;
        else h = `It is burrowing: it will come up under you. ${K('brace')} brace when the ground bulges`;
        break;
      }
      case 'strike': o = 'BREAKER STRIKE'; h = ''; break;
      case 'win': o = 'Ridgeback destroyed'; h = winCard ? 'R: play again' : ''; break;
      case 'lose': o = 'The line broke'; h = ''; break;
    }
    INFO.objective = o; INFO.hint = h;
  }

  /** R17 (TEEN): ONE short goal line (at most about five words) and the button it asks for */
  function kidGoal(): void {
    let g = '', a = '';
    const u = units[active];
    const up = live(ember) && ember.exposed;
    switch (phase) {
      case 'start': g = 'Press start!'; a = 'call'; break;
      case 'approach': g = 'Find the monster!'; break;
      case 'fight':
        if (!H.inWave) { g = 'Great job! Get ready'; break; }
        if (link >= 1 && !INFO.noChimera) { g = 'Team up!'; a = 'call'; break; }
        if (u.disabled) { g = 'Getting back up...'; break; }
        if (ember.state === 'tell' && Math.hypot(ember.target.x - u.root.position.x, ember.target.z - u.root.position.z) < RULES.tellFlee + 6) { g = 'Move away!'; break; }
        if ((ember.state === 'slam' || (ember.windup ?? '') !== '') && up && Math.hypot(ember.pos.x - u.root.position.x, ember.pos.z - u.root.position.z) < RULES.slamFlee + 4) { g = 'Look out! Move!'; break; }
        g = up ? 'Beat the monster!' : 'Watch the ground!';
        if (up) a = 'fire';
        break;
      case 'call': case 'build': g = ''; break;
      case 'chimera': case 'strike': {
        if (!H.inWave) { g = 'Great job! Get ready'; break; }
        const wu = ember.windup ?? '';
        if (!titanOn && (wu === 'slam' || wu === 'sweep') && Math.hypot(ember.pos.x - chimera.pos.x, ember.pos.z - chimera.pos.z) < 50 && CH.cd[GUARD_I] <= 0) { g = 'Guard!'; a = 'brace'; break; }
        if (titanOn) {
          const near = (wu === 'slam' || wu === 'sweep') && Math.hypot(ember.pos.x - chimera.pos.x, ember.pos.z - chimera.pos.z) < 50;
          if (near) { g = 'Guard!'; a = 'brace'; break; }
          g = up ? 'Smash the monster!' : 'Watch the ground!'; a = up ? 'fire' : ''; // R21: PUNCH is on FIRE now
          break;
        }
        if (titan?.present && tmeter >= 1) { g = 'Team up again!'; a = 'call'; break; }
        // R20 (round 5): the main button says what it does now (whip / grab / claw)
        g = CF_INFO.main === 'claw' ? 'Mash to CLAW!' : CF_INFO.main === 'grab' ? 'Grab it!' : up ? 'Whip the monster!' : 'Watch the ground!';
        if (up || CF_INFO.main === 'claw' || CF_INFO.main === 'grab') a = 'fire';
        break;
      }
      case 'lose': g = ''; break;
      case 'win': g = 'You did it!'; break;
    }
    INFO.goal = g; INFO.goalAct = a;
  }
  const api: GameLike = {
    get phase() { return phase; },
    get time() { return time; },
    get phaseTime() { return phaseTime; },
    get active() { return active; },
    set active(id: MachineId) { active = id; },
    get link() { return link; },
    set link(v: number) { link = v; },
    get state() { return st; },
    site,
    update,
    goto(name) {
      resetAll();
      paused = false;
      time = 0;
      ck.link = 0; ck.trench = [false, false, false, false];
      if (name === 'start') { setPhase('start'); syncState(); return; }
      if (name === 'approach') { setPhase('approach'); checkpoint = 'fight'; syncState(); return; }
      placeArrowhead(0, -75);
      fxcam.chase(units[active].root, 'vehicle');
      checkpoint = 'fight';
      setPhase('fight');
      if (name === 'fight') {
        // horde test flag wave=N: start at wave N (trench dug, no first Ridgeback, the wave comes in 2 s)
        const w = waveOverride || Number(ctx.flags.get('wave') ?? 1);
        if (w > 1) {
          for (const sg of level.trench) level.dig(sg.side, 999);
          embers[0].despawn?.();
          H.wave = w - 1; H.cleared = w - 1; H.inWave = false; H.breather = 2;
          for (const k of ['core', 'hookTip', 'trench', 'link', 'hook', 'topple', 'bite']) taught[k] = true;
        }
        syncState(); return;
      }
      link = 1; linkFull = true;
      for (const s of level.trench) level.dig(s.side, 999);
      // as after R1 b: the AI machines wait near their start poses, the player's machine south of the deck
      computeCallPoses();
      for (const id of UNIT_ORDER) {
        const u = units[id];
        if (id === active) { u.root.position.set(0, 0, -62); u.yaw = 0; }
        else { u.root.position.copy(call[id].prep); u.yaw = call[id].toYaw; }
        place(u);
      }
      resolveContacts(); for (const id of UNIT_ORDER) place(units[id]);
      if (name === 'ready') { syncState(); return; }
      if (TEEN) {
        // R16: the call is the cutscene; 'call' and 'build' land at its start, later names skip it
        startCutChimera();
        if (name === 'call' || name === 'build') { syncState(); return; }
        teenCut?.finish(); cutHeroChimera(true); endCut(true);
      } else {
        enterCall();
        if (name === 'call') { syncState(); return; }
        // jump straight to the parked start poses
        for (const id of UNIT_ORDER) call[id].parked = true;
        startBuild();
        if (name === 'build') { syncState(); return; }
        combine.skip();
        enterChimera();
      }
      if (name === 'chimera' || name === 'strike') { syncState(); return; }
      // round 3 (tests): 'titan' = CHIMERA with the GRAND TITAN meter full, the titan cutscene starting now
      // round 4: also from the URL (phase=titan), before the giant's file has loaded: the meter is full either way
      // R21 (cast=mil): phase=titan starts as TITAN (as soon as its model is in; no transition)
      if (name === 'titan') { if (TEEN) { tmeter = 1; INFO.titan.meter = 1; } else mt?.request(); syncState(); return; }
      if (name === 'win') { ember.kill(); win(); syncState(); return; }
      if (name === 'lose') { lose('CHIMERA has fallen.'); syncState(); return; }
      syncState();
    },
    restart() { api.goto('approach'); },
    bot(on) { botOn = on; if (!on) input.setVirtual({}); syncState(); },
    get frozen() { return cut.on || !!mt?.frozen; },
  };
  return api;
}

