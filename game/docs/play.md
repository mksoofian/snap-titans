# Level 1 "Rubble Slope": how to play and test it (integrator, 28 Nov)

## Run it
- From `game/`: `npm run dev` (not on the shared Mac: there, only `node tools/shots.mjs`), then open `play.html`.
- Full design: `docs/play-level1.md` (the level, contracts, Rulings of 28 Nov). Engine: `ARCHITECTURE.md`.
- Re-bake the CHIMERA build after any `src/sandbox/data.ts` change: `node tools/bake_combine.mjs --pace spec`, then
  `node tools/combine_clearance.mjs --plan public/assets/play/chimera-plan.json` (exit 0 = R2 passes on the bin).

## Keys (28 Nov; round 2 layout in "Controls (round 2)" below, and these keys still work)
- Vehicles: W A S D drive, J fire (hold), K special, Space hop, 1-5 switch machine, C camera, M mute, P/Esc pause, R restart.
- Enter: start, then "call CHIMERA" once LINK is full and the trench is 4/4.
- Build (about 12 s): hold J covering fire from every gun module, K shell guard (3 s, 6 s cooldown), Space on each tap
  ring (Perfect = 2 s double covering fire), hold Enter 1 s to skip (white flash cut).
- CHIMERA: see "CHIMERA (round 2, R9)" below (the 28 Nov J / K / Space layout is gone).

## Controls (round 2, R6 and R11; controls owner, 29 Nov)
- One action state for every device: `src/play/input/index.ts` (`ctx.controls`: moveX/moveY camera relative, lookX/lookY,
  down/hit/held per action, device). Keyboard + mouse: W A S D move, mouse looks and aims (pointer lock after the first
  click), left button fire, right button special, Q / E machine (CHIMERA: weapon), Space hop (build: tap ring), Shift
  brace, F grab / bite / dig, Enter call / strike (hold 1 s in the build: skip), T or middle button lock-on, C camera
  distance, P / Esc pause, M mute, R restart; 1-5, J, K still work. Gamepad (standard mapping, hot-plug, dead zone 0.18,
  rumble where supported): left stick move, right stick look, RT fire, LT special, LB / RB machine or weapon, A hop,
  B brace, X grab, Y hold 0.45 s call / tap strike, R3 lock-on, L3 or D-pad up form (reserved for R13), Start pause.
  HUD prompts follow the device used last; the pause and start screens list both layouts.
- Movement is camera relative for vehicles and CHIMERA; each keeps its own turn rate, turn radius and speed; pushing
  back past about 140 degrees backs up. The camera eases back behind a moving machine 1.2 s after the last look input.
- Aim: `ctx.aim` (`AimState` in types.ts) is the camera ray (no shake) resolved once per tick (`input/aim.ts`): point,
  hit (core, plate, body, ground, nothing), distance, muzzle and range, rocket lock, spread, arc (`AimArc`: landing,
  flight time for a muzzle speed; `solveArc` for a fixed muzzle speed), lead, hook reach. The player's weapons fire at
  `aim.point` at any distance (no auto-aim, no range gate); the AI squad and the build's covering fire still aim
  themselves. Sights per weapon: `src/play/ui/sights.ts` (`SIGHTS` keyed by `WeaponKind`, `MACHINE_WEAPONS`,
  `CHIMERA_WEAPONS`), drawn after the camera (`hud.late`).
- Tests: the bot writes keys, `controls.moveWorld(x, z)` and `controls.lookAt(p)` (`aimAt` in bot.ts gives lead).
  `__play.keys` still drives everything. A fake pad: override `navigator.getGamepads` in an `--eval` (see
  `.work/round2/controls/pad.js`).

## Fight (round 2, fight integrator, 29 Nov: R5 R7 R8 R12 R14)
- Every vehicle shot, the build's covering fire and CHIMERA's guns go through `src/play/weapons` (game/index.ts `pull`,
  `special`, `coverFire`, `chimeraShoot`); damage, LINK, core and footing come from `weapon.hit` (core / plate / body /
  ground). fxcam draws no tracers any more (sounds only). Hit-stop freezes whole ticks (main.ts, `cam.hitstop`).
- Core health `FIGHT.coreMax` 5600 (game/rules.ts). Hits reach the core only while it is open (breach, slam, taut hook
  x0.55, stagger / trench trip, toppled): core x1, body x0.4, plate x0.15; CHIMERA x3.5. Dies at 0 by any means.
- Breaker strike: core open AND held (bite 3 s or toppled), 35 % of core, 10 s cooldown, says why when refused.
- Ladon's hook lodges and stays; tension meter (slack < 0.22, snap > 1 for 1.1 s), footing meter; sideways pull, fire,
  a dug trench line and digging take footing; at 0 it topples for 8 s (core open). Brace = stabilisers. Special = let go.
- A dug trench segment blocks burrowing across its line: forced up there, it trips (2.6 s stagger, core open).

## Horde (R15, horde owner, 29 Nov)
- Wave 1 = the taught first kill (5600 core). Kill -> FIRST KILL banner, 15 s breather (heal 3 hp/s, downed machines
  revived), WAVE banner. Wave 2: 1 Ridgeback (5000, speed x1.25, tells x0.85, hunts the squad). Wave 3: 2 at once (4000
  each). Wave 4: 2 + 10 Scuttlers. Wave 5+: w-2 Ridgebacks, at most 3 up (rest queue, 6 s apart), core 4000 x (1 + 0.1 (w-4)),
  shorter tells, more damage, Scuttlers on even waves (and 6 on odd waves from 7). Table: game/index.ts `waveSpec`.
- Embers: `ember/index.ts createEmbers` = 3 slots sharing one body (`model.ts makeRig`: the first rig is built / the GLB
  split once, the others are clones with their own glow materials). `ctx.ember` is the FOCUS (HUD panel, lock-on,
  markers; Tab / D-pad right / left cycle it); `ctx.embers`, `ctx.horde`, `ctx.swarm` hold the rest. Every Ember is a
  weapons target (`ridgeback`, `ridgeback1`, `ridgeback2`); wrecks are solid targets (`wreck0..3`, no wounds).
- Attacks (A2): breach 40 (r 17, the breach point follows its victim while burrowed), ridge slam 30 (r 15, also while
  hooked), tail sweep 24 (r 15, machines within 30 m behind / beside it moving under 5 m/s), slag throw 16 (a big drum
  lobbed at a machine 34-120 m out, led by 1.6 s). Wave tuning multiplies speed, tells and damage.
- Wrecks: a dead Ridgeback is baked into one dark mesh (cover: area damage through it x0.35; machines collide; a towed
  Ridgeback stumbles on it like the trench). At most 3; the oldest sinks away.
- Scuttlers (`ember/scuttlers.ts`): one InstancedMesh (+ a glow InstancedMesh sharing its matrices), 9 m/s, bite 7 every
  0.8 s, die to any impact near them (blasts, ground hits); AI Kitsune salvoes a pack within 75 m; CHIMERA stamps them.
- CHIMERA: LINK empties at the call and refills from damage (half rate while CHIMERA fights). Link charge lasts 80 s
  (HUD bar); at 0, or integrity 0, it splits back into the five under a white flash (not a reverse build) at the health
  they had at the call (+1.2 hp/s while combined; x0.6 when broken). The trench stays dug; call again when LINK is full.
- Loss: three machines down. Card: waves cleared, kills, time, best wave (localStorage `snap-titans.bestWave`), R: again.
- Tests: `wave=N` (starts at wave N with the trench dug; implies phase=fight), `__play.state.horde` {wave, cleared, kills,
  alive, queue, breather, best, scuttlers, charge, splits}, `__gameInfo.wave / kills / alive / charge / splits`. Wait for
  `__play.ctx.machines.modelsReady` first. The bot no longer presses R on the loss card.

## CHIMERA (round 2, R9, chimera owner 29 Nov)
- Walk camera relative (heavy: eased speed, leans into turns, footfall dust and shake). Numbers: `game/rules.ts`
  `CHIMERA_ROW` (the weapon row) and `GRAPPLE` (hold, brace, attacks on CHIMERA).
- WEAPON ROW (HUD, always shown as CHIMERA; Q / E or LB / RB pick, LMB / RT fire the picked tool, RMB / LT is always the
  tusk charge, or the shell guard when the tusk is picked). Each tool is taught once in wave 1 when first picked.
  | slot | tool | sight | numbers |
  | --- | --- | --- | --- |
  | 1 | gun pods | cross + spread ring | 8 dmg, 0.2 s, 40 rounds then 2.4 s reload |
  | 2 | stack mortars | ground ring + dotted arc | 30 dmg blast, 1.1 s |
  | 3 | nine-tail salvo | lock box (fly straight without a lock) | 9 x 14, 8 s |
  | 4 | chin lance | cross | 42, 1.4 s, x2 on the core (weapons module) |
  | 5 | tusk charge | reach arc | 2.5 s charge, the first Ember reached is staggered 1.8 s + a ram hit (34), 6 s |
  | 6 | shell guard | guard brackets | wings flare, damage halved 2.5 s, 9 s |
- GRAPPLE: F / X near a surfaced, staggered or toppled Ridgeback (jaw within 25 m; +10 m in a braced counter window)
  starts a HOLD (refused while it winds up a slam or sweep, breaches or dives, and 3 s after it broke free; each refusal
  says why). In a hold the camera goes side-on; CHIMERA cannot walk. WRENCH: F / X when the moving ring is in the band
  (period 1 s, band 0.68-0.92): 3 good presses force the core open 6 s, each further good press keeps it open +2.5 s;
  each good press does 46 (to the core while open). SLAM: RMB / LT (7 s cooldown): throws it (into another Ember if one
  is within 48 m), 60 to it, then it lies toppled 3.2 s; Embers within 24 m of the landing are staggered and take 80;
  Scuttlers there die; 5 frames hit-stop. LET GO: Space / A. STRUGGLE (GRIP bar): drains 0.045/s; a BUCK every 1.5-2.3
  s shows an arrow (W A S D / stick) for 1 s x the wave's tells: right +0.14, wrong or late -0.26 and 5 damage. Empty:
  it breaks free and throws CHIMERA (34 x (wave damage + 0.4), knock-back).
- BREAKER STRIKE (Enter / Y): on the HELD Ridgeback with its core open (or a toppled one with its core open in reach);
  35 % of that Ember's core, 10 s cooldown, the lunge and five-bank pulse; afterwards it is torn out of the jaw (stagger
  1.6 s). Refusals: "Grab it first", "Core is shut: wrench it open", "Strike recharging N s".
- BRACE (Shift / B): a brace pressed at most 0.75 s before a ridge slam, tail whip or the burrow ambush lands is
  PERFECT: no damage, no knock-back, the attacker staggers 2.2 s and "Braced: bite now" opens a 2.2 s free bite (the hold
  starts with one wrench done). A held brace halves damage but drains stamina (0.55/s, refill 0.3/s): no turtling.
  Unbraced heavy hits knock CHIMERA back.
- The Ridgeback vs CHIMERA: its hits on CHIMERA x1.8; ridge slam (1.4 s wind-up x tells), tail whip when CHIMERA is at
  its flank or behind (0.9 s), burrow ambush under CHIMERA (1.6 s bulge); with 2-3 alive the ambushes flank (each slot
  its own side, 13 m out). Other Embers keep attacking during a hold. Integrity 0 = CHIMERA BROKEN (the five split back
  hurt, x0.6 health): the way to lose as CHIMERA.
- Rig for the model swap: `chimera.rig` (types.ts `ChimeraRig`): root, body, head, jaw, tail, foreLegL/R, hindLegL/R,
  carapaceL/R, gunMounts[4]; every pose goes through these groups (pivots at the joints, identity at rest).
- Art pass (29 Nov): `chimera/kit.ts` is the beast's own detail (fox head + biting jaw, collar, one torso, dorsal hump
  with the rotor as crest, shaped legs with dozer-blade paws and clawed hind feet, hex shell shields, tail spine, a
  nine-arm tail fan); one mesh per rig group, grown in over LOCK and RISE (fxcam calls `root.userData.kitTick`), and
  the 17 modules it encloses are hidden until the split. Budget: `machines/lod.ts` far versions (vertex clustering at
  load) of the whole vehicles (> 50 m) and the Ridgeback parts (> 70 m, or all but the closest with three up); wheels,
  treads and spinners cast no shadow. Dev stills: `await import('/src/play/dev/chimshot.ts'); __cs.view('threeq')`.
- Tests: `__gameInfo.chim` (sel, cd, ammo, hold, struggle, buck, wrench, ring, brace, counterT, used{...}, fightT,
  killAt[]). URL `botbad=1` (the bot walks in on gun pods only: never braces or grapples), `botguns=1` (no grapple).

## CHIMERA model (chimera owner, 29 Nov)
- CHIMERA is drawn with the real Tripo model: `public/assets/play/chimera-model.glb` (77.5k triangles on screen, 9 meshes,
  one 2048 px atlas, 4.7 MB) made by `tools/blender/chimera_model.py` (headless; decodes the meshopt source with node,
  turns the body's long axis onto +Z, scale 27, pivots at the joints, decimates, packs the atlas; report and decoded
  source in `.work/round2/chimera-model/`). Loader and leg / surface helpers: `src/play/chimera/model.ts`.
- Parts -> rig: body (with the fox head) on `body` in a holder at the chest that leans a little after the sight; crane
  arm aims with the head and lifts / clamps with the jaw; rotor spins; fan sways with `tail` and flares on a salvo;
  shield in `carapaceL` (pivot moved to its mount; shell guard swings it out and lights it). Legs: the model has three
  (LF, RF, LH); RH is LH mirrored. The leg groups move to the model's hips and the gait plants the model's soles
  (pitch + small roll aimed at the foot target, the rest a slide along the leg's axis, max 1.3 m; ground check on the
  sole's own corners). One shield only (the right flank has the crane and the long front leg). The kit's jaw and eye
  pieces are not used. Gun pods, mortars, the lance and the salvo rack moved onto the model's surface (muzzles).
- Build: the model grows in on the root (legs first, crane last) as a light vertex-cluster version with no shadow while
  the modules shrink into it; full meshes from the first CHIMERA frame. All 35 modules are hidden under the model.
- Fallback: URL `chimerakit=1`, or a missing / broken GLB, draws the code-built kit as before.
- Tests: `ctx.machines.modelsReady` also waits for the model; `chimera.root.userData.kit` ({model, tris, buildTris,
  bytes, stride}), `chimera.root.userData.feet()` (each foot's world point, swinging). Stills scripts:
  `.work/round2/chimera-model/{views,moves,build,budget}.sh`.

## Standing forms (R13, standing forms owner, 29 Nov)
- V / L3 / D-pad up (`form` action) changes form, any time in the vehicle phase: about 1 s, 1.6 s cooldown, refused
  mid-melee. The Tripo whole models are welded skins, so a standing form is the machine's own code-built modules
  re-seated (no new parts; the bogies and tracks bend at their knees): on the press the whole model is swapped for the
  modules under a flash, each module swings to its seat on an arc (eased, overshoot, a clank and sparks as it seats, a
  dust ring at the end); back to the vehicle the same in reverse, ending on the whole model. Seats, poses and melee
  timing: `src/play/machines/forms.ts` (FORMS, POSES, MELEE); the tween: `machines/index.ts` (`setForm`, `snapForm`,
  `formK`, `standing`, `formAnim`; event `machine.form` start / clank / end / step).
- Standing: speed x0.42, damage taken x0.6, blast knock-back x0.35, its own walk with footfalls, the camera centred on
  the body (STAND_MID / STAND_BACK in fxcam/cam.ts). Phoenix lands to walk. Fire = the alternate attack, special = the melee:
  | machine | standing form | fire (weapon kind, sight) | melee (hits, effect) |
  | --- | --- | --- | --- |
  | Kitsune | upright fox, nine tails fanned on the one rack | `tailshot` one tail at a time, 26, 0.75 s (tight cross) | pounce + 3 rakes 24/24/30, the third staggers 0.9 s, leaps clear 13 m |
  | Behemoth | horned brawler on folded track legs | `shotgun` 2 x 9 pellets x 7, 1.15 s, ~45 m (wide cone) | horn gore 42 (head knocked, plate levered, stagger 0.8) + blade uppercut 58 (plate up, stagger 2.4) |
  | Ladon | crane giant, boom raised | `rubble` thrown block 30, splash 6 m, 1.7 s (ground ring) | crusher grab: clamp 20, squeeze 16, TEAR 40: a spine plate comes off (raw patch: plate hits there count as flesh x2.6+) |
  | Phoenix | winged walker (rotor folded as wings) | `lance` gold beam, hold to charge 14 to 54, release (cross) | dive kick 36 (from a hop, stagger 0.6) + wing slash 30 |
  | Aspidochelone | shell-backed turtle | `mine` drums rolled along the ground, burst within 6 m of an Ember or after 8 s, 34 r 8 (ground ring) | shell bash 40 (stagger 0.8) + spin 46 (head knocked aside, wind-up cancelled, stagger 1.6) |
  Melee is the `claw` weapon kind (Ladon's clamp uses `crusher`): contact on the nearest body within reach (11-15 m from
  the chest), sparks, chips, slag, a wound, hit-stop 4 frames; core damage only while the core is open (as every hit).
  Cooldowns: melee 3.2-5 s after the move. Melee range is where it slams and whips.
- AI: stands up when its Ridgeback is up within 42 m (not while digging, towing, repairing, or after LINK 80 %), walks to
  its flank and strikes, fires the alternate attack on the way, back to the vehicle past 75 m or when it burrows. Squad
  rows: MELEE while striking, CHANGING, STANDING. Everyone is sent back to the vehicle at the call (the change plays
  during the drive). Taught once in wave 1: "V: stand up. Slower, tougher, and it can hit".
- Art pass (29 Nov): each standing form also draws its own detail (heads with eyes in the machine's colour, arms with
  claws / fists / hook, thighs, knees, feet, pistons, armour): `src/play/machines/standkit.ts`, one merged mesh per role,
  grown in over the second half of the change; seats may shrink a module (`scale`). Idle breathing, head on the sight.
- Tests: `__gameInfo.forms[id]` {stand, k, melee, cd, hits, alts, changes, melees}; URL `form=stand` starts every machine
  standing and keeps the AI standing (stills); `play-machines.html?view=one&id=X&form=stand` (or `form=0.5` mid-change,
  `melee=<u>`, `alt=<u>`, `walk=<rad>`). Ridgeback: `torn`, `tearPlate(at)`, `liftPlate(s)`, `knockHead(side, k)`.

## URL flags
`wave=N` (horde: start at wave N), `nochimera=1` (the bot never calls CHIMERA; also `__gameInfo.noChimera = true`), `manual=1` (no rAF loop), `w`, `h`, `dpr`, `phase=<start|approach|fight|ready|build|chimera|win|lose>`, `bot=1`,
`seed=<text>`, `form=stand` (R13: machines start standing), `cam=wide` (one fixed three-quarter camera for the call and build), `blockout=1` (code-built machines).

## Test API (`window.__play`)
`ready`, `advance(s)`, `state`, `keys({w:true,...})`, `tap('enter')`, `goto(name)`, `bot(on)`, `info()` (draw calls,
triangles), `until(pred, max, chunk)`, `events(n)`, `record(s, hz)` (module world poses as JSON), `ctx`.
`window.__gameInfo`: callDrive, enterToChimera, parkAt (per machine; -1 = not parked at the deadline), coverHits,
staggers, buildIntegrity. In shots.mjs a snippet with statements must `return` its value to print it.
```sh
node tools/shots.mjs "play.html?manual=1&w=960&h=540&dpr=1" --timeout 300000 --no-shots --eval \
  "__play.bot(true); const s=__play.until(s=>s.result!=='none',900,0.5); return JSON.stringify([s.result, __gameInfo.enterToChimera])"
```
In-page R2 checker (oriented boxes, sink, pops over `record`): `.work/resume/integrator/r2check.js`; play-through
script: `.work/resume/integrator/play.sh` (stills land in `captures/play/`).

## Folders (src/play)
- `main.ts` boot, fixed 1/60 loop, test API; `types.ts`, `events.ts` shared contracts (add only).
- `level/` terrain, deck, trench ring (line 52 m), rail yard, props, sky, lights, ground queries, solids.
- `machines/` the five vehicles as 35 modules, vehicle life, muzzles, GLB swap (manifest has no machines now).
- `ember/` the Ridgeback: burrow, tell, breach, slam, heat, core, build-mode attacks, stagger, death.
- `combine/` plays the baked plan (retime.ts caps module speed at 1.2 m per 1/60 s), tap rings, gunMuzzle, guard.
- `chimera/` the living beast: gait, head, jaw, tail, carapace, charge, brace, strike.
- `game/` phases, squad AI, call drive (A*, steering, deadline), weapons, covering fire, rules, bot.
- `ui/` DOM HUD (prompts, bars, markers, cards). `fxcam/` effects, chase and build cameras, cam=wide, sound wiring.

## Measured (headless Chrome, 960x540, 28 Nov)
- Cold-start bot: win, Enter to first CHIMERA step 14.65 s (drive 2.78 s, build 11.86 s played). From goto('ready'): 14.90 s.
- R2 over call + build + first 3 s of an idle CHIMERA: 0 module pairs over 0.10 m, sink 0.007 m, worst move 1.15 m.
- Budget: at most 205 draw calls and 442k triangles in any phase; 3.4 ms (fight) and 4.5 ms (build/CHIMERA) a frame.

## Known gaps
- A WALKING or charging CHIMERA overlaps itself (phx.fan / asp.cradle up to 0.88 m, beh.track / beh.horn 0.73 m),
  sinks kit.bogie 0.30 m and moves it 1.4 m in a step: gait work for the chimera owner. Idle CHIMERA is clean.
- Shell guard flares only docked wings (late in the build); before that it only halves damage.
- R2 against the Ridgeback and props during the call is checked by distance rules only, not with boxes.
- Nobody has listened to the audio. Difficulty for a first-time human is not tuned (LINK fills in about 2 minutes).
- The real machine GLBs are out of the manifest on purpose (see .work/resume/models/NOTE-cut-machines-not-in-manifest.md).
