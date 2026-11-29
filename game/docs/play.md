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

## Transformation cutscene (R16, cutscene owner, 29 Nov; teen cast only, `cast=mil` unchanged)
- The call (Enter / hold Y, LINK full and trench 4/4; no distance rule) starts a FROZEN-WORLD cutscene: while
  `game.frozen` (`__gameInfo.cut.on`) is true, game.update advances only the cutscene (game/index.ts `cutFrame`): no
  horde clock, Embers, weapons / projectiles, AI, timers, level or player control; every damage path returns early
  (`damageUnit`, `areaDamage`, `dealToEmber`, `hurtChimera`). The call tick itself stops before the horde / weapons
  step. main.ts runs it at full speed (no slow-mo time scale, pending hit-stop dropped). Pause and R still work.
- Shape: white flash, the five cut to their start poses (standing ones snapped to vehicles, downed ones revived, the
  hook released; Embers standing within site radius + 8 m hidden, and kept hidden while they dive away after), then the
  baked plan on a fast clock (combine/retime.ts `buildWarp`, keys from the plan's beats and stage locks in
  combine/index.ts `cutKeys`: flights fast, 0.3 s on each lock group, module travel capped at 3 m per 1/60 s); the stage
  locks merge into four beats (fore legs, hind legs, belly + shield, head and tail + guns), each a flash, shock rings,
  sparks and a thud (fxcam `cutBeat` on `combine.stage`). Then CHIMERA stands (phase 'chimera', still frozen), 1.5 s
  hero shot and the name card, then play. Camera: fxcam/cam.ts mode 'cut' (`cutscene`, `cutHero`): four hard-cut shots
  timed from the played locks (wide high gather, low legs, high body, front three-quarter head), all outside the
  flight space, cinematic bars. HUD: `#hud.cut` hides everything but `.skipc` ("SPACE skip" / "A skip") and the name card.
- Skip: Space / Enter (pad A / Y) after 0.25 s. In the build: cut to the finished CHIMERA under a white flash, no hero
  shot. In the hero shot: straight to play.
- Measured 29 Nov (headless, 960x540): Enter to control back 6.32 s (build 4.82 s, hero 1.5 s). Over the 379 frozen ticks,
  with a Ridgeback mid-breach: Ember position / yaw / core / heat change 0, machine health change 0, game clock change 0,
  zero damage / hit / weapon.fire / weapon.hit / ember.state events. Cold bot: first kill as CHIMERA, no console errors.
- Form change (TEEN): a machine whose `formBusy` > 0 or `formK` is strictly between 0 and 1 takes no damage; the game runs
  on (`__gameInfo.formSaves` counts the hits it shrugged off).
- Removed for TEEN: build integrity loss (`buildAttack`), covering fire / shell guard / tap rings (no inputs in the
  cutscene), the call drive and its deadline parking, `prepos` (squad gathering at LINK 80 %), the call distance rule.
  The CHIMERA panel's "Locks" row shows Kills instead.
- GRAND TITAN: now the game's top form, see "Grand Titan in the game (round 3 integrator)" below. Missing
  `assets/play/teen/grand-titan.glb` (or its `.model.json`) = inert: no meter, no prompt, no key.
- Tests: `__gameInfo.cut` {on, kind, t, stage, len, skipped, count}, `__gameInfo.titan` (see the Grand Titan section),
  `__play.ctx.game.frozen`; events `cut.start`, `cut.hero`, `cut.end`. goto('call' | 'build') lands at the cutscene start;
  goto('chimera') skips it. Scripts and stills: `.work/round3/cutscene/` (cut_eval.js, bot_eval.js, misc_eval.js,
  titan_eval.js, stills/final-f*.png).

## URL flags
`wave=N` (horde: start at wave N), `nochimera=1` (the bot never calls CHIMERA; also `__gameInfo.noChimera = true`), `manual=1` (no rAF loop), `w`, `h`, `dpr`, `phase=<start|approach|fight|ready|build|chimera|win|lose>`, `bot=1`,
`seed=<text>`, `form=stand` (R13: machines start standing), `cam=wide` (one fixed three-quarter camera for the call and build), `blockout=1` (code-built machines).
`cast=mil` (military cast: R1 / R3 call and build), `titanurl=<glb>` (dev: another Grand Titan build; it needs its own
`.model.json` beside it, the GrandTitan class reads both), `teen=0` (code-built standing forms), `chimerakit=1`.

## Test API (`window.__play`)
`ready`, `advance(s)`, `state`, `keys({w:true,...})`, `tap('enter')`, `goto(name)` (round 3: `goto('titan')` = CHIMERA
with the GRAND TITAN meter full, waiting for Enter), `bot(on)`, `info()` (draw calls,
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

## Daytime level (teen cast) (level owner, 29 Nov)
- `TEEN` (the default cast) plays level 1 as a sunny harbour; `cast=mil` keeps the night quarter exactly (every daytime
  change is behind `TEEN`; level-only stills of `cast=mil` are byte-identical to before the change).
- Same playable ground: `groundY`, the 228 solids, the trench ring, the yard, wagons and roads are identical in both casts
  (checked: one hash over every solid and over `groundY` on a 1.7 m grid, x -240..214, z -240..240). The night ruins are
  re-dressed in place (the rng draws are unchanged, so every `building` solid stays where it was): harbour-side blocks
  (x > 60 south of the headland, or x > 196) become container stacks or warehouses, the rest clean town buildings
  (`props.ts dayRuin`). East of x = 214 (outside the arena clamp) the ground becomes a concrete apron, the quay wall at
  x = 240 and the sea floor; north of z = 100 the headland slopes into the sea.
- New file `level/harbour.ts`: the sea (one plane, scrolling normal map, sky reflections from the environment map),
  every container in one InstancedMesh (yard stacks, quay rows, ship decks, truck loads), three ship-to-shore cranes,
  three container ships and a tug, quay wall / bollards / fenders, warehouses, white road lines. Sky: `sky.ts buildDaySky`
  (blue gradient, cumulus lit warm on the sun side, a visible sun ESE about 28 degrees up, `SUN_DIR`, `DAY_HAZE`).
- Light and grade (`level/index.ts DAY`): sun 0xfff0da x3.1 with the same 2048 shadow box that follows the camera, hemi
  sky 0xd2e6ff / ground 0xa39478 x1.05, environment = the day sky over a pale floor x0.55 (shadow sides read sky blue,
  not black), linear fog 220..1500 m in the horizon haze colour, `renderer.toneMappingExposure` 0.92 (Neutral tone
  mapping, unchanged). Removed in daylight: puddles, ash, falling streak, searchlights, the four work spot lights; lamp
  heads are off. Post (`fxcam applyPost`, TEEN only): no cold tint, ink 0x1c1a22, bloom 0.45 threshold 2.2 radius 0.45,
  saturation 1.06. Effects (TEEN only): fxcam dust / spoil / ash / smoke colours lightened; the fireball's smoke in
  `weapons/meshes.ts` is sunlit dark grey instead of near black.
- Budget, level alone (shadow pass included, 960x540): before 30-36 draw calls / 167-171k triangles, now 27-34 /
  144-156k (rubble is a low-poly icosahedron in daylight). Wave 6, 60 s of bot play: peak 206 calls / 486k (teen).
- Stills and scripts: `.work/round3/daytime/` (`run.sh` stills + level-only numbers, `lvlonly.sh` level-only stills).
- Gaps: no foam or shoreline on the sea, ships are static, the skyline is still a box city, the start card still says
  "Saltmere old quarter", horde mode has no win state (the cold bot run survives: wave 8, 21 kills at 900 s).

## Teen robots (teen robots owner, 29 Nov; `cast=mil` unchanged)
- With `TEEN` each machine's STANDING form is its teen robot (`public/assets/play/teen/<id>_exo.glb` + `.model.json`)
  instead of the code-built modules + standkit. Loader and rig: `src/play/machines/teenrobot.ts`; wiring in
  `machines/index.ts` (`loadTeens`, `teenPose`, `teenShow`). A missing or broken file keeps the code-built standing form
  for that machine (one console.info). URL `teen=0` skips the robots (code-built standing forms).
- Rig: the groups are merged into ONE SkinnedMesh per robot (one draw call + one shadow draw), one bone per group at its
  pivot, parented per model.json, every vertex 100 % on its group's bone. Left / right pivots within 0.2 m are averaged
  (Ladon's crane / boom arms are not a pair and keep theirs). Scale 1 (Behemoth 1.04): 10.6-12.1 m, the old standing
  forms' range and about the Ridgeback's ridge height; gameplay reach numbers unchanged. Material: `ModelMaterial` on the
  machine's cel uniforms (same look as the whole models).
- Animation (procedural, from `formAnim` + the unit's speed): breathing, head 70 % / torso 30 % on the sight, a two-leg
  walk with two-bone IK (soles planted and level, pelvis drops just enough for the stride, stride from the ground speed,
  footfalls at the existing `machine.form` step beats: left at walk phase 0, right at PI), arm counter-swing, the
  alternate attack (eases in, its end pose held about 1 s after the last shot) and each melee keyed on `MELEE` (forms.ts):
  Kitsune pounce + 3 rakes with the nine booms fanning; Behemoth horn gore + uppercut; Ladon crane-arm reach / clamp /
  squeeze / tear; Phoenix dive kick (IK leg) + a full-turn wing slash (rotor blades spread on their hubs); Aspidochelone
  shield-side charge (body turns 36 degrees to lead with the shield) + spin. The change: modules swing as before for the
  first half, then the robot takes over folded in a crouch at 0.82 scale and unfolds to standing. (Round 4: replaced in
  TEEN by the two-model change, see "One style (round 4)" below; this path is now only the fallback when a teen vehicle or robot is missing.)
- Muzzles: `unit.muzzle` = Kitsune centre boom tip, Behemoth right fist, Ladon crane clamp, Phoenix right fist, Aspidochelone
  shield's lower rim; Ladon's `jaw` / `hook` / `winch` anchors = the clamp. The game still fires Kitsune's tail shots and
  Behemoth's shotgun from module frames, so the hidden `kit.tail#0` rides the boom ring and `beh.mortar#0/1` sit on the fists.
- Self-intersection limits (all checked, see below): shoulder pads take part or all of the arm swing; Behemoth's shields
  swing BACK on their hinges as the arm comes forward (0.8 per degree past 10, max 72) and OUT as it swings out or back
  (5 degree splay always, max 60), its elbows bend at most 20 degrees, the uppercut tops out at 108 degrees forward
  and swings inward; Aspidochelone's shield turns -6..+28 degrees (measured: toward -6 and past it pushes into the
  left fist from about -15), its left arm moves only with its pod (pod swing-out max 16); Ladon's boom arm moves only with
  its shoulder block, the hip fins swing out with the thighs; Phoenix's tail boom keeps the pelvis' turn, not the torso's.
- Budget (machines/lod.ts): full mesh only for the robot closest to the camera within 32 m; every other one uses a
  middle version (13-20k triangles, UV-aware vertex clusters of 0.16 m) and a far one (6-9k, 0.3 m) past 50 m (75 m for
  the closest). 3-minute bot runs, `form=stand`, 960x540, shadow pass included (two runs, the game changed between them):
  peak 152 calls / 722k triangles (wave 3) and 204 calls / 570k (wave 4); the robots add at most ~190k triangles and
  ~10-25 calls (5 up: about 95-122k in the main pass); everything else peaks at 494-543k triangles on its own, so the
  600k budget is exceeded whenever four or five robots stand close together.
- Dev: `play-machines.html?view=one&id=X&form=stand` (+ `melee=<u>`, `alt=<u>`, `walk=<rad>`, `form=0.7` mid-change);
  `__teen.panels(id, [{cam, melee|alt|walk}], d)` multi-view stills, `__teen.clash(id)` the self-intersection check
  (`dev/teenclash.ts`: edges of one group crossing triangles of another, against the bind pose, over idle, 8 walk phases,
  the alt and the melee every 0.04), `__teen.counts(id, channels, pairFilter)`. Scripts and stills:
  `.work/round3/teen-robots/` (`stills.sh`, `clash.sh`, `bot2.js`; `final-*.png`).
- Teen vehicles: `loadWholes` uses `teenVehicleUrl(id)` (teen/<id>-vehicle.glb) when it exists (all five do now) with its
  own spots (round 3: `whole.ts TEEN_SPOTS`, below); a miss keeps the current whole model silently.
- Gaps: joints still rub where Tripo parts sit into each other (ankles, Behemoth's helm in the gore, Phoenix's kicking
  hip); Kitsune's two outermost booms touch at full fan (under 30 edges); Ladon's hip fins graze the thighs. Not looked at
  by a human in motion. Round 3: the swap at the change midpoint is covered by a burst, and the teen vehicles' muzzles /
  anchors are re-measured on the new models (see "Round 3 integrator fixes").

## Kid-friendly HUD and rules (R17) (kid-friendly owner, 29 Nov; teen cast only, `cast=mil` unchanged)
- Who: children of about 6-10. Everything below is behind `TEEN` (cast.ts); `cast=mil` keeps the instrument HUD, the
  R8 / R12 fight rules, the trench, the call drive and the dark smoke (checked: mil still and a mil cold bot run).
- Controls (teen). Vehicles: move W A S D / left stick, aim mouse / right stick, FIRE left click / RT, POWER right click /
  LT, STAND UP / DRIVE V / L3, SWITCH Q E (1-5) / LB RB, TEAM UP Enter / Y (when TEAM POWER is full). CHIMERA: FIRE, POWER
  (charge and smash) right click / LT, GUARD Shift / B, GRAND TITAN Enter / Y (or V / L3) when TITAN POWER is full. Space /
  A starts the game and skips cutscenes (round 3: no hop and no Tab target cycling in TEEN; the kid HUD never showed
  them); P / Esc / Start pause; Enter / A / click on the "Oh no!" card = Try again.
- What each button is (one tool per slot, the most readable one):
  | machine | FIRE | POWER | standing FIRE / PUNCH |
  | --- | --- | --- | --- |
  | Kitsune | roof autocannon | nine-tail salvo (lock box still helps) | tail sniper / pounce + rakes |
  | Behemoth | stack mortars (ring sight) | blade ram, now a lunge (24 m/s) | shotgun / gore + uppercut |
  | Ladon | thrown block (`rubble`, ring sight; was the 10 m crusher) | harpoon: yanks it (stagger 2.2 s, 30), lets go after 1 s | thrown block / crusher grab |
  | Phoenix | chin gun | repair drones (reach 150 m, revives) | gold lance, one tap (charge 0.7, no hold) / dive kick + slash |
  | Aspidochelone | bow cannon (+ drums) | raise shell (halves damage near it) | rolled mines / shell bash + spin |
  | CHIMERA | gun pods, no reload | tusk charge; the first monster reached: ram 60 + 12 % of its core + stagger 2.4 s, 5 s refill | GUARD: shell guard, a quarter of each hit gets through, 9 s |
- HUD: `src/play/ui/kid.ts` (`createKidHud`, `KID_CSS`, `glyph`, `kidControls`), built by `ui/index.ts` when `TEEN`
  (root class `kid` hides the old panels). Top-left robot chip + name + health bar + four team dots (dim and flashing
  while down); top-centre `INFO.goal` + `INFO.goalAct` (game/index.ts `kidGoal`, at most about five words: "Find the
  monster!", "Beat the monster!", "Watch the ground!", "Move away!", "Look out! Move!", "Team up!", "Getting back up...",
  "Great job! Get ready", "Smash the monster!", "Guard!", "Become the Grand Titan!"); top-right monster name (+ "x2"),
  core bar, "HIT IT NOW!" while its core is open / it is staggered or toppled; bottom TEAM POWER bar -> "TEAM UP!" button;
  3-4 buttons that dim and refill (no numbers). World: one bouncing arrow over the focus monster, an edge arrow when it
  is off screen (also while it is surfacing), pops only when one machine's hits add to 22+ within 0.4 s ("POW!" 45+,
  "WOW!" 90+). Tutorial cards (`hud.tip`, game `kidTip`, each once per page load, 4.2 s apart): move, fire, power, open,
  stand, switch, teamup, chim, guard, titan. "Getting back up!" with a filling ring while your robot is down. The old
  hud.message lines and the R8 lessons are silent in TEEN (`say()`); banners use kid words ("YOU DID IT!", "GREAT JOB!",
  "BACK TO ROBOTS"). Sights: 1.4x bigger, 1.5x thicker lines, no range / time / reach labels.
- Rules (`game/rules.ts` `KID`, `kidWave`): every hit takes core health: core (weak spot) x1.7, body x0.7, plate x0.45,
  x1.6 more while the core is open, CHIMERA x2.4. The weak spot sphere is always hittable (radius 4.2, was 2.6 and only
  while open) and the body box is 15 x 17 x 38 (was 12 x 15 x 35). Core health x0.6 (wave 1: 3360). TEAM POWER fills from
  5000 damage (x2 while open); the call needs only TEAM POWER (no trench, gathering or distance). Ridgeback hits on the
  squad x0.75, on CHIMERA x1.0 (was x1.8). A downed machine gets up by itself after 5 s at 60 hp (`INFO.kidDown`); you
  lose only when all five are down at once; "Try again" (`restartWave`) restarts the wave you were on. Waves (`kidWave`):
  wind-ups x1.6 -> x1.1 (were x1 -> x0.55), damage x0.4 -> x0.8, at most 1 up until wave 4, 2 until wave 7, 3 after;
  Scuttler packs only on odd waves from 5. Wave 1 gets the kid tune by re-spawning slot 0 at its start point. Every
  wind-up marks its ground (fxcam: an orange ring for slams and throws too, not only breaches). Removed in TEEN: trench
  digging (AI and player), the tow / footing / topple meter, the hook's tug of war, LINK gather (already), grab / hold /
  wrench / buck / brace / breaker strike / weapon row as CHIMERA.
- Smoke (TEEN): fireball lobes live 0.85 + 0.04 R s (was 1.7 + 0.12 R), grow x1.35-1.6 (was x2-2.6), the smoke part is
  light grey and alpha x0.4 and fades out over the second half of the lobe's life (the fire stays solid); the black puffs
  are half as many light wisps (alpha 0.7 x 0.6, life 2 x 0.55, rise fast); every weapons puff: life x0.55 (max 1.4 s),
  alpha x0.6 (max 0.45), grows 75 % as far; fxcam dust x0.5 life; a downed machine's steam light grey, 0.9 s.
  Before / after stills of the same blast: `.work/round3/kid/smoke-{before,after}-t{03,08,15,30}.png`.
- Tests: `__gameInfo.goal / goalAct / kidDown / kidPower / kidGuardOn / kidGuardCd / kidSmash / kidRetries`. Scripts and
  stills: `.work/round3/kid/` (`stills.sh WxH` = start, vehicle fight, HIT IT NOW, standing, TEAM UP, downed, CHIMERA,
  try again; `bot_eval.js` cold bot (MAXS = seconds); `retry_eval.js`; `boom.js` the smoke blast; `mil-960x540-*.png`).
- Start card (teen): "SNAP TITANS / Level 1 · Sunny Gull Harbour", two short lines, the six-row button list (keys + pad)
  and "Press ENTER or A to play!"; the pause sheet shows the same list.
- Measured 29 Nov (headless, 960x540, `manual=1`, cold bot from the start card, no console errors): teen 600 s of play
  (553 s game clock, cutscenes excluded): wave 7, 11 kills, 5 CHIMERA cutscenes, 4 splits, 15 POWER smashes landed, never
  lost; first TEAM UP at 34.9 s, first kill 46.4 s (as CHIMERA). Teen `nochimera=1` 240 s: wave 4, 6 kills, first kill
  37.6 s in vehicles, TEAM POWER full at 35.3 s. `cast=mil` 400 s: call 67.6 s, build, CHIMERA 83.6 s, strikes, first kill
  101.6 s, wave 5, 7 kills (the old rules run as before). Try again (`wave=3`, all five downed): "Oh no!" card, Enter ->
  fight, wave 3 again, all five up.
- Gaps: no human (let alone a child) has played it; the bot aims perfectly, so real kids will be slower (TEAM POWER and
  the kill times above are a floor). Pad glyphs are drawn from `ctx.controls.device` but no still was taken with a pad.
  The old HUD still computes its (hidden) panels each tick in teen. (Round 3: CHIMERA no longer has the hidden 80 s link
  charge in TEEN, and hop / Tab are off in TEEN.)

## Grand Titan (round 3, Grand Titan owner, 29 Nov)
- Model: `public/assets/play/teen/grand-titan.glb` (77,899 triangles, 4.03 MB (4,030,208 bytes), one 2048 JPEG atlas, 20 meshes) +
  `grand-titan.model.json`, made by `tools/blender/grand_titan.py` (headless; decodes the meshopt Tripo parts
  `art/concept/exo/grand-titan/tripo/grand_titan_parts_meshopt.glb`, 16 parts identified by position, see the script
  header). Teen robot convention: one mesh per group in root space, metres, faces +z, +x its own left, soles at y = 0.
  26.0 m to the ear tips (single teen robots 10.4-12 m, CHIMERA 15.6 m, Ridgeback 14.6 m). Groups (parent): hips (root),
  torso, head, shoulderL/R, upperArmL/R (torso), forearmL/R, shield (forearmL, pivot = grip), handR (crane claw),
  dragon (upperArmR), wingL/R (torso), thighL/R, shinL/R, footL/R. The elbows (Tripo had whole arms) and ankles (whole
  boots) are cut in the script: overlap past the cut + fan caps on a dark texel; compact open holes Tripo left at the
  joints are fan-capped too. Wing blades (29 Nov fix): Tripo's sagging, curling blades are straightened in the script
  (`straighten_wing`: two blades per wing found by fan angle, each sheared onto its root-to-tip chord, fanned 4.5 deg
  apart, leaning back 14 deg; report in model.json `wings`). model.json `sockets`: eyes, dragonMouth, claw, shieldFace, wingTipL/R, soleL/R.
- Code: `src/play/grandtitan/` (three.js only, no game imports). `index.ts` class `GrandTitan`, `moves.ts` timings and
  key poses. One SkinnedMesh (one draw call), a bone per group at its pivot. Full API in the header of index.ts:
  `new GrandTitan({ url: GRAND_TITAN_URL, cel?, hidden? })`, `group` / `root`, `ready` (Promise<boolean>, never
  rejects), `present`, `update(dt)` (own walk) or `update(dt, at, yaw, move)` (driven), `setMove(vx, vz)`, `heading`,
  `aimAt(p)`, `play('punch'|'bash'|'slash'|'ranged'|'finisher')`, `guard(on)`, `guarding`, `damageScale(from)`,
  `point(socket)`, `on('footfall'|'hit'|'fire'|'action'|'guard', cb)`, `reset()`; game hook (game/titan.ts
  GrandTitanLike, matched structurally): `transform(k, at, yaw)`, `begin(at, yaw)`, `end()`.
  | move | dur s | hit at s | hit |
  | --- | --- | --- | --- |
  | punch (crane, right) | 1.5 | 0.62 | reach sphere r 7 at the claw, power 1, stagger 0.8 |
  | bash (shield) | 1.3 | 0.55 | reach r 9 at the shield face, power 0.9, stagger 1.6 |
  | slash (wing blades, spin) | 1.9 | 1.0 | ring r 17 around the giant, power 0.8 |
  | ranged (dragon bolts) | 1.7 | 0.72 / 0.9 / 1.08 | 3 `fire` events dragonMouth -> aim point, power 0.45 |
  | finisher (titan breaker) | 3.4 | 2.25 | quake ring r 24 under the claw, power 3, stagger 3 |
  | guard (hold) | in 0.28 / out 0.32 | - | x0.15 damage from within 75 deg of the facing (`damageScale`) |
  Walk: 5.5 m/s top, 55 deg/s turn, 7 m stride, 62 % stance (always one foot down), footfall events; IK on hip /
  knee / ankle, boots level when down. Cutscene: hidden below k 0.45, crouched and folded at 0.5, rises to the hero
  pose (crane fist out, shield aside, wings spread) at k 1; `begin` eases from the hero pose to idle in 1.2 s.
- Viewer: `play-titan.html` (`src/play/dev/titan.ts`). Live: W A S D walk, mouse aims, 1-5 moves, hold G guard,
  T cutscene, V view. Flags: `view=front|back|sideL|sideR|threeq|low|top|far|feet|chest`, `act=<move>&at=hit|<s>`,
  `guard=1`, `walk=<s>`, `cut=<k>`, `pose=group.x:-40,crouch:1`, `aim=x,y,z`, `cmp=1` (Behemoth robot, CHIMERA,
  Ridgeback line-up), `fx=0`, `manual=1`, `w`, `h`, `dpr`. Test API `__tv`: `set(opts)`, `sheet([opts...], cols)`
  (contact sheet over the page), `clash()` / `setClash(opts)` (voxel self-contact check against rest), `step(s)`.
  Stills and scripts: `.work/round3/titan/` (stills.sh, sheet.sh, clash.js, clash-final.txt, final-*.png).
- In the game since round 3 (integrator): next section.

## Grand Titan in the game (round 3 integrator, 29 Nov; TEEN only, `cast=mil` unchanged)
- How you get it: as CHIMERA a second meter, TITAN POWER, fills (the kid HUD's bottom bar): 1500 damage dealt as CHIMERA or
  45 s of CHIMERA, whichever comes first (they add up; `KID.titanDamage`, `KID.titanTime`); it keeps its progress between
  CHIMERA calls. Full, the bar becomes one big "GRAND TITAN!" button: Enter / Y (V / L3 also work). Goal line "Become the
  Grand Titan!", one tutorial card.
- The cutscene (frozen world exactly like R16: no damage, no clocks, projectiles and weapon effects hidden, skippable with
  Space / Enter / A / Y after 0.25 s): 5.4 s. 0-1.2 CHIMERA turns to the camera, rears up on its hind feet and flashes
  twice; 1.2-2.2 five columns of light burst round it, one per machine colour (Kitsune blue, Behemoth red, Ladon green,
  Phoenix gold, Aspidochelone violet); 2.2 warm flash, CHIMERA is gone, the giant crouches in five colour rings; 2.2-4.4 it
  rises through colour sparks; 4.4 the hero pose (crane fist up, shield out, wings spread), a light flash and the name
  card "GRAND TITAN" (one line). Camera: four shots in the giant's frame; it forms facing the camera, which looks east, so
  the harbour cranes and ships stand behind the hero pose (`TITAN_FACE` in game/titan.ts, `cutPose` 'titan' in
  fxcam/cam.ts). Monsters within 46 m of the spot are hidden and dive away after; Scuttlers within 34 m step out to the
  ring's edge (`SwarmLike.clearArea`, also used now for the CHIMERA build area).
- Playing it (game/index.ts `titanPlay`; the real `GrandTitan` class from src/play/grandtitan at its own 26 m, cel
  uniforms of a RigMaterial, one skinned mesh, `hidden: true` until the cutscene): walk camera relative (`setMove`,
  5.5 m/s, 55 deg/s turn), aim with the sight. Kid HUD: GRAND TITAN chip and its own health bar (900), four big buttons,
  the FINISHER bar.
  | button | keys / pad | move | hit |
  | --- | --- | --- | --- |
  | FIRE (hold) | left click / RT | dragon bolts: 3 big shells (`bowcannon`, x1.3) from the dragon head to the sight | 60 each, blast |
  | PUNCH | right click / LT | crane punch and shield bash in turn (each press the other one) | 220 (stagger 0.8 s) / 190 (stagger 1.6 s) |
  | POWER | F / X | wing blade slash: a spin, every monster within 17 m (+6) | 160 each, stagger 1 s; refills in 6 s |
  | GUARD (hold) | Shift / B | shield guard | a hit from within 75 deg of its front does x0.15 |
  | FINISHER | Enter / Y (or V / L3) | ground quake under the claw, r 24 (+6) | 420 + 35 % of each struck monster's core, stagger 3 s |
  The FINISHER is offered (the bottom bar turns into a big "FINISHER!" button) when a monster within 70 m is at 32 % core
  or less, or when the finisher bar is full (1300 damage dealt as the titan). Every hit goes through the weapons module
  (the claw contact at the monster's flank: sparks, chips, slag, a wound, hit-stop, the kid damage pop; the bolts are
  real shells), the core takes it like CHIMERA's hits (`KID.share` x `KID.chimera`). Generous (R17): punch / bash land
  on anything within the move's reach + 6 m or right in front of the giant, and a punch, bash or the finisher turns the
  giant onto the monster in front (0.5-0.9 s). Footfalls: dust, a ground ring, a small shake, Scuttlers stamped. The giant
  is never knocked back; it stays in the arena and out of the monsters' bodies. Numbers: `game/rules.ts TITAN`.
- How it ends: its health runs out, or 2.5 s after the wave is won (TEEN: CHIMERA too now; no hidden timer): it splits
  back into the five like CHIMERA (white flash, "BACK TO ROBOTS", machines at the health they had at the call).
- Camera: `fxcam.chaseTitan` (CHASE.TITAN in cam.ts): 50 m back, 15 m to the right, pivot at its chest (15 m); the camera
  keeps that height (it rises a little only when the sight looks down) so the monster is not hidden behind the giant's
  back. The teen tug boat's chase camera (14.4 m tall) orbits its middle (6.2 m) from 28 m back.
- Tests: `goto('titan')`; `__gameInfo.titan` {present, on, calls, meter, hp, max, power, powerMax, fin, finReady, guard,
  act, fightT, kills, moves{punch, bash, slash, ranged, finisher}, hits{...}} (hits count melee / quake contacts, not
  bolts); `window.__titan` {TT, titan (.gt = the GrandTitan), fill()}. The bot reaches it: it calls the titan when the
  meter is full, walks at the focus, guards wind-ups within 42 m, POWER and PUNCH within 28-30 m, FIRE further out, the
  FINISHER when offered; on the TEEN loss card it presses Try again. Scripts and stills: `.work/round3/integrate/`
  (cold_bot.js, budget.js + budget_run.js, titan_moves_setup.js, strips_setup.js, veh_setup.js; `tools/sheet.mjs` makes
  contact sheets).
- Measured 29 Nov (headless, 960x540, manual=1): cold teen bot, 655.8 s game time (760 s with cutscenes), no console
  errors: wave 9, 18 kills, 7 CHIMERA cutscenes, 6 titan calls (first at 115.8 s), 10 kills as the titan (first at
  122.6 s), 0 losses. `cast=mil` (its own bot script, `.work/round3/kid/bot_eval.js`): call 67.6 s, CHIMERA 83.6 s as
  before; a 420 s run: wave 5, 8 kills.

## Round 3 integrator fixes (29 Nov)
- Budget (TEEN): `machines/lod.ts installShadowLod`: the shadow pass draws every registered mesh with its light version
  (vehicles' and Ridgebacks' far versions, the teen robots' far versions, CHIMERA's model parts' 0.32 m clusters, the
  Grand Titan's 0.45 m clusters: 77.9k -> 19.7k): the main render list keeps the geometry it captured before the shadow
  pass, the light's `shadow.updateMatrices` swaps, `scene.onAfterRender` swaps back. Teen robots: at most the TWO closest
  to the camera in full (within 26 m), the rest middle, far past 45 m (60 m for those two). Ridgeback debris: 20-triangle
  chunks and only the chunks in use are drawn (all 200 x 80 triangles were drawn with shadows: 48k + 48k). Peaks (one
  frame per 0.5 s, max of draw calls and max of triangles, shadow pass included, `.work/round3/integrate/budget.js`):
  | phase | draw calls | triangles |
  | --- | --- | --- |
  | vehicle fight (wave 1, 60 s bot) | 177 | 351k |
  | all five standing (`form=stand`, wave 3, 80 s) | 169 | 373k (was 722k) |
  | CHIMERA cutscene | 152 | 327k |
  | CHIMERA fight (40 s) | 118 | 296k |
  | titan cutscene | 72 | 261k |
  | titan fight (50 s) | 106 | 286k |
  | wave 6 (100 s bot) | 197 | 360k |
- Teen vehicles' muzzles and anchors re-measured on the meshes (`whole.ts TEEN_SPOTS`, vertex bands from
  `.work/round3/integrate/glbpts.py`): ladder truck (roof gun at the ladder's front end, the rocket rack's cone tips at
  the rear), dump truck (the two exhaust stacks are the mortars, 0.96 m apart: `pair`; the plough blade), crane truck
  (jaw, hook and winch on the boom's front end), helicopter (chin gun under the beak, drones from the side pod), tug (bow
  cannon at the bow tip, shell on the domes, bridge). The helicopter's `rotor` and `tail_rotor` (named parts with pivots in
  phoenix-vehicle.json) are now separate groups that spin with the flight (`WholeModel.spinners`).
- CHIMERA cutscene (TEEN): projectiles and weapon effects are hidden while `game.frozen`; the real model no longer grows
  in by scaling: it pops in whole on the last stage lock, under that beat's lighter flash (beats 0.2, the last 0.1; the
  hero flash 0.22); Scuttlers in the build area step out.
- Form change (TEEN): the hand-over from the modules to the teen robot at the middle of a change is covered by a burst
  (`machine.form` beat 'swap': white and machine-colour glints, a ring, sparks, dust); a blast no longer shoves a machine
  mid change.
- Still open: no human has played the titan; it is seen from behind most of the time (a chase camera); the ladder
  truck's rockets leave from the rack's rear tips (the model's cones point backward) and curve round; the CHIMERA
  cutscene still shows the boxy code-built modules until the last lock (the model now pops in instead of growing); the
  monster reads small and dark next to the 26 m giant. `game/index.ts` was lost once mid-session (a truncating write)
  and rebuilt from the session transcripts (the kid owner's edits replayed on their 16:34Z full read, then compared line
  by line with a full read taken just before: 0 differences over 2469 lines; tsc and the bot runs pass).

## One style (round 4, style owner, 29 Nov; TEEN only, `cast=mil` unchanged)
- The 35 code-built modules and the standing kit (standkit.ts) are never drawn in the teen cast: hidden from creation
  (not even before the models load), kept hidden by `showWhole` / `homeForm` / `teenShow`, and `machines.update`
  re-hides any module still on its vehicle every tick (`life[id].hideKit`). Fallbacks: a teen vehicle that fails to load
  brings that machine's modules back; a missing teen robot keeps the old module change. The call still takes the
  modules (`takeModule(.., force)`), see "Still military" below. `play-machines.html?view=parts` is `cast=mil` only.
- The change (V), same idea for all five, 1.0 s (`FORM_DUR`, unchanged `formK` / `formBusy` / `standing` /
  `formAnim`, events `machine.form` start / clank / end / step; no 'swap' beat any more), `machines/index.ts teenChange`:
  | s (0 vehicle .. 1 standing) | what |
  | --- | --- |
  | 0 .. 0.12 | the vehicle brakes (nose dips 5 degrees) |
  | 0 .. 0.42 | it rears up about its centre, lowest corner on the ground: trucks to 86-90 degrees on their tails, the helicopter flares to 72 (its rotor stops as it lands), the tug tips up 80 on its stern; it moves onto the robot's folded footprint and scales to the folded robot's height (`kRear`) |
  | 0.36 .. 0.58 | a seam in the machine's colour wipes up through it: below the line the robot (folded tight: deep crouch, hunched, arms tucked, head down, Kitsune's booms laid back), above it what is left of the vehicle (shader clip, no cross-fade); shadows switch at half way; a clank + coloured sparks at the start |
  | 0.56 .. 0.76 | legs straighten and plant (two clanks at the feet) |
  | 0.68 .. 0.86 | arms swing out with an overshoot (clank at the chest) |
  | 0.80 .. 0.96 | head pops up last with an overshoot, clank + eye glint (`EYE_COLOR`) |
  | 1 | 'end': dust ring, shake |
  Back to the vehicle the same timeline runs backward (robot folds head / arms / legs, wipe down, the vehicle tips
  forward) and it lands on its wheels with a 0.5 m bounce. Mid-change invulnerability is the game's (unchanged).
- Numbers (`__machines.stats.teenForm`): vehicle size x y z m / folded robot height / upright vehicle / `kRear`:
  Kitsune 3.1 x 3.9 x 7.5 / 10.0 / 7.5 / 1.30; Behemoth 5.3 x 6.7 x 11.0 / 8.4 / 11.5 / 0.73; Ladon 6.1 x 6.4 x 9.8 /
  9.1 / 10.0 / 0.90; Phoenix 9.7 x 5.1 x 12.8 / 10.3 / 13.7 / 0.75; Aspidochelone (x0.75) 7.6 x 10.8 x 12.2 / 9.0 / 13.9 / 0.65.
- Scale (robot height : vehicle height, game vs the v3 mode sheet): Kitsune 3.1 vs ~3.0, Behemoth 1.6 vs ~2.1, Ladon
  1.9 vs ~2.1, Phoenix 2.2 vs ~2.8, Aspidochelone 0.83 vs ~1.6 -> the tug model is now drawn at x0.75 (`TEEN_VEH_SCALE`,
  muzzle / anchors scaled with it; 1.1 now): it was taller than its robot. Robots unchanged (reach numbers). The tug's
  gameplay body still comes from the module footprint (about 18 x 11 m), so it now stops about 2-3 m short of its
  neighbours' hulls; Behemoth and Phoenix vehicles are a little large for the sheet but match their bodies: left.
- Colour (`machines/teenstyle.ts`): both models already shared one material path (ModelMaterial on the machine's cel
  uniforms: toon ramp, rim, glow, the post's ink outline, the same shadow); the atlases' paint differed. Each model now
  gets a grade after the atlas' saturation push: hue shift inside the paint band, saturation, and a paint-only
  brightness gain (in linear space: x1.23 is about +10 % on screen), `GRADES` per [vehicle, robot]. Rendered paint in
  daylight (hue / sat / val), before -> after: Kitsune truck 237/.87/.36 robot 228/.77/.42 -> 240/.63/.41 and
  237/.67/.41 (the sheet 236/.47/.41); Behemoth 15/.82/.67 vs 14/.92/.69 -> 17/.79/.67 vs 18/.77/.67; Ladon 55/.70/.48 vs
  56/.76/.54 -> 56/.64/.53 vs 55/.70/.53; Phoenix 28/.97/.76 vs 27/.95/.68 -> 27/.90/.74 vs 29/.81/.73; Aspidochelone
  296/.98/.32 vs 297/.95/.41 -> 288/.71/.37 vs 289/.77/.38 (the sheet 280/.48/.45). Measured by frame difference (unit
  shown vs hidden, its shadow removed), `.work/round4/style/stats.js`.
- Checks: 3-minute bot runs (TEEN, 960x540): 32 and 25 form changes, 0 frames with a module or kit mesh visible on a
  machine in its vehicle phase, no console errors, peak 124 calls / 468k triangles. `cast=mil`: modules still change as before.
- Stills and scripts: `.work/round4/style/` (`final-strip-<ID>.png`: 10 frames up, 6 down, daytime level;
  `final-pairs.png`: vehicle | robot | mode sheet; `h.js`, `strip.js`, `pair.js`, `stats.js`, `bot.js`).
- Still military in the teen game (other owners): the call / CHIMERA cutscene flies the 35 modules
  (`combine/index.ts start` -> `takeModule`, the boxy modules until the last lock; `combine/teencut.ts` is in progress),
  CHIMERA's kit and its module hiding (`chimera/index.ts` kit, `hideModules`, `takeModule` in `snap`), fxcam's shell-guard
  shimmer and the build camera read module positions (`fxcam/index.ts wingFx`, `fxcam/cam.ts` plan framing), the game's
  covering fire / tail shots / mortars fire from module frames (`game/index.ts muzzleOf`, `tailTip`, `anchorKey`;
  invisible, positions only), machine bodies come from module boxes (`game/bodies.ts`).


## Simple CHIMERA combine, split and the ladder (round 4, combine owner, 30 Nov; TEEN only, `cast=mil` unchanged)
Owner playtest: "the way it transforms is the same as the military one ... a simpler, more transformer-like one" and "I
don't see ... how you turn the Chimera into the full combination". Brief: R18 in play-round2.md.
- The combine (Enter / Y with TEAM POWER full) is still R16's frozen-world cutscene (no damage, no clocks, skippable after
  0.25 s with Space / Enter / A / Y, HUD hidden but the skip hint), but made ONLY of the real teen models: no modules, no
  baked plan, no kit. `combine/teencut.ts` (driven from `game/index.ts cutFrame`). CHIMERA stands at the site from the
  first frame (`chimera.begin`, facing `TITAN_FACE` like the titan, so the camera looks east over the harbour) with every
  model part hidden; copies of the five machines' own whole vehicle models (same geometry, a calm copy of their material,
  full detail on screen) race in from five sides, each leaps to its dock point, a flash in its colour with burst rays and
  speed lines, the vehicle is gone and ITS parts appear a few metres off their seats and snap on (0.16 s, accelerating)
  with a clank, sparks and a camera punch (Behemoth's legs also stomp: dust and a ring under each foot). Beats (s from
  Enter): legs (Behemoth) 1.15, body + fox head (Kitsune) 1.87, crane arm (Ladon) 2.59, shield (Aspidochelone) 3.31,
  rotor + tail fan (Phoenix) 4.03, the head wakes 4.74 (two eye glints, a roar) and the hero pose and name card follow
  (CUT_HERO 1.5 s). Enter to control back: 6.27 s (376 frozen ticks; game clock, Ember pose and core unchanged over them).
- Camera (`fxcam/cam.ts teenCut`, `FxCamLike.playTeenCut`): ONE sweeping orbit in the beast's frame, from high and wide in
  front (+40 deg, 66 m, 24 m up) round to a low front three-quarter (-18 deg, 40 m, 3.5 m up) for the hero pose; the
  cranes and the sea behind. Race starts are shortened when a level solid is in the way (`startFor`).
- The table (`TEEN_DOCKS` in combine/teencut.ts) is the one place that says which machine brings which part, in which
  order, and where it comes in from: `{ id, parts: [mesh names], from: [x, y, z] beast frame m, side: deg it races in
  from, air?: flight height }`. A machine may have several rows (only its first row has a vehicle); a part name with no
  mesh is skipped; a model part with no row comes on with the last row. Timing: `TEEN_CUT`.
- A NEW TEEN CHIMERA MODEL: drop `public/assets/play/teen/chimera-teen.glb`. `chimera/model.ts` tries it first in the teen
  cast (dev: `chimeraurl=<path under public/>` first), else `chimera-model.glb` (a 404 or a non-GLB answer falls through;
  in production the 404 shows one network line in the console). Convention, the same as chimera-model.glb: one glTF node
  per part, named, node translation = the part's joint, geometry relative to it, beast frame in metres (+Z forward, +Y
  up, +X the beast's LEFT, ground at y = 0, body centred on x = 0, z = 0), one material with a base colour texture. The
  rig needs body, crane, legLF, legRF, legLH, shield, fan, rotor (legRH is legLH mirrored); any other named node is kept
  (`ChimeraModel.extras`) and rides the body at its joint (mesh `chimera-model:<name>`), so it can have its own row in
  TEEN_DOCKS (e.g. a separate `head` row last). Missing required parts = the file is not used.
- The split (wave won, CHIMERA broken, the titan's health out): `requestSplit` -> a 1.8 s frozen cutscene (`SPLIT_LEN`,
  skippable): a white flash and rays, CHIMERA's parts fly off their seats, each turns into its vehicle under a glint in
  its colour, and the five arc out and land 27 m round it (`SPLIT_SIDE`: 72 deg apart, so no two touch), dust and a ring
  each; from the Grand Titan: the flash, the giant is gone and the five drop from its chest (30 m ring). Camera: one wide
  shot from behind-left of the beast. Then `split(broken, landed)`: the real machines stand where the copies landed,
  "BACK TO ROBOTS".
- No teen path shows the 35 modules, the plan or the code-built kit: the teen call never starts the combine
  (`combine.start` / `skip` are military only), goto('chimera' | 'titan') finishes the teen cutscene instead. Checked
  in the 600 s bot run below: 807 samples in the build / CHIMERA / cutscene phases, 0 with a module or kit mesh
  visible. `chimerakit=1` (dev) still draws the kit: the cutscene then flashes without parts and shows it at the wake.
- Getting the Grand Titan (`game/rules.ts KID`): TITAN POWER fills from 900 damage dealt as CHIMERA or 24 s of CHIMERA
  (was 1500 / 45), also in a breather; it keeps its progress. CHIMERA carries over into the next wave once
  (`KID.chimCarry`, banner "GREAT JOB! CHIMERA keeps going") instead of splitting when its first wave is won; a giant
  formed in a breather waits for the next wave and splits only after a wave it fought in is won (`TT.fought`).
- Horde fix (TEEN only): a wave of ONE monster was cleared on the tick its monster came up (the alive count was taken
  before the spawn), so wave 2 never played; `hordeTick` counts again after a spawn. `cast=mil` keeps the old count on
  purpose (it must not change) and still skips its wave 2.
- HUD (`ui/kid.ts`): the LADDER is always on screen in play (bottom centre, above the buttons): ROBOTS -> CHIMERA -> GRAND
  TITAN with icons; the step you are on is lit in its colour (blue / cyan / orange) and pops when it changes (the reset to
  ROBOTS after a split pops too), passed steps are dim, the next one has a dashed outline that turns yellow and pulses when
  its meter is full. Between the steps the meters: TEAM POWER, then TITAN POWER (the live one big and labelled). With
  TITAN POWER full: one huge pulsing "GRAND TITAN! press ENTER" (pad: Y) in the middle of the screen and the goal line
  "Team up again!" - the same button as TEAM UP (V / L3 still work). A tutorial card the first time the bar is there:
  "Fill TITAN POWER for the GRAND TITAN!". As the giant the small bar is its FINISHER. Tips never wait through a cutscene.
  Without grand-titan.glb the last step and its meter are not shown.
- Try it at once: `play.html?phase=titan` (CHIMERA with TITAN POWER full: press Enter) and `play.html?phase=chimera`;
  `phase` already skips the version menu.
- Measured (headless, 960x540, `manual=1`): a scripted FIRST-TIME player (`game/kidsim.ts`, bot off: drives straight at
  the monster, sight wandering 5 m round it and 25 % of the time looking away, fire in bursts, POWER now and then, dodges
  half the bulges, presses ENTER 2.5 s after TEAM UP / GRAND TITAN shows; seeds 1-3, game time without cutscenes):
  | | before | after |
  | --- | --- | --- |
  | TEAM POWER full | 42.3-49.5 s | 42.3-42.8 s |
  | first CHIMERA ends | 2.7-20.2 s in, wave 1 won, TITAN POWER 6-55 % | never before the giant |
  | TITAN POWER full | 117-134 s (second CHIMERA, 16-33 s into it) | 64.7-67.5 s (19.3-22.8 s into the first CHIMERA) |
  | Grand Titan formed | 119.6-136.2 s | 67.3-70.0 s |
  Cold teen bot, 600 s game time, no console errors: wave 8, 17 kills, 7 CHIMERA cutscenes, 6 split cutscenes, 7 titan
  calls, 10 kills as the titan, 0 losses; first CHIMERA 34.9 s, first kill 48.9 s, first titan 54.5 s; peak 179 calls /
  441k triangles. Combine cutscene peak 81 calls / 362k, split 67 / 298k. `cast=mil` bot (300 s): call 67.6 s, build
  71.6, CHIMERA 83.6, first kill 101.6 (as before).
- Tests: `__gameInfo.cut` {kind 'chimera' | 'titan' | 'split', split, splits}; `window.__titan.set(k)` (TITAN POWER),
  `.split(broken)` (the split cutscene now); `globalThis.__tickHook(dt)` runs before the controls sample each tick
  (`game/kidsim.ts installKidSim(ctx, {seed})` uses it). Scripts and stills: `.work/round4/combine/` (`kidsim_eval.js`,
  `bot_eval.js`, `mil_eval.js`, `timings-before.txt`, `timings-after.txt`, `stills/final-cut-sheet.png` 12 frames,
  `final-split-sheet.png` 6 frames, `split-titan-sheet.png`, `final-hud-*.png`).
- Gaps: no human has watched it in motion; the vehicles' copies do not run their wheels / tracks (the helicopter's rotor
  spins); the name card sits over the beast's head in the hero pose; a kid who never presses ENTER as CHIMERA is split
  after the second won wave; the second TEAM UP of a first-time player still takes about 2 minutes of robot fighting.


## The teen CHIMERA model in the game, and round 4 leftovers (round 4 integrator, 30 Nov; TEEN only, `cast=mil` unchanged)
- The file: `public/assets/play/teen/chimera-teen.glb` (+ `.json`), made by `tools/blender/chimera_teen.py` (not re-run:
  see "fan" below). A four-legged beast, 15.6 m tall, 21.7 m long, 23.6 m across the wing tips. `chimera/model.ts` loads
  it in the teen cast; `chimera/index.ts` notices its extras (head, wingL, wingR, dragonTail) and switches to the teen
  rig (`TR`, `animateTeen`); the old `chimera-model.glb` and all its code run as before for `cast=mil` (and as the teen
  fallback when the file is missing).
- Moves (`animateTeen`):
  | part | idle / walk | FIRE (gun pods) | POWER (charge, smash) | GUARD |
  | --- | --- | --- | --- | --- |
  | head (extra, neck pivot) | turns to the sight (x1.25 the rig's yaw, max 24 deg), breathes | | lowers 6 deg on the charge, nods 14 deg on the hit, the eyes flash (two glints + the head material's cyan lines x10) | |
  | wings | slow flap +-3 deg, one beat a stride when walking | | spread up 18 deg | fold back 32 deg and down 14 deg over the shell |
  | crane arm + dragon head | aims with the head | | rears its dragon head 5 deg on the charge, strikes down 9 deg on the hit | |
  | dragon tail | sways 6 deg (more walking, out of turns) | whips | whips | |
  | tail fan | sways with the tail | rears up 7 deg and spreads (each salvo of the pods) | | |
  | shell | stays on (a lifted shell shows the flat dark lid and scraps under it, checked) | | | its cyan hex lines pulse (x4 + 0.45 violet-blue over the whole shell) and the guard shimmer sits on it |
  No rotor (the file's placeholder triangle is not drawn). Positive turn about glTF +Z raises wingL, negative raises wingR
  (checked in stills).
- Fan: the file's nine booms fan out to the beast's right; in the game the fan is turned 55 deg about its own root (the
  long axis) so it stands up behind the shell, roughly centred (`FAN_ROLL`, dev URL `fanroll=<deg>`). The Blender script
  was NOT re-run; the two booms that were said to be still curved read straight enough in game stills.
- Gait: the legs are straight 7.7 m pillars. Teen values: feet travel +-2.4 m by pitch (+-18 deg), stride 3.7 m, swing
  lift 0.55 m, at most 0.6 m of slide in the shoulder (was 1.3: the telescoping). Planted feet: 0 drift during stance
  (one 0.3 m settle on the landing tick), the tilted boot lifts its sole centre up to 0.55 m at the end of a stance.
- Points (`TEEN_PTS`, measured on the mesh with the atlas colours: `.work/round4/integrate/js/probe*.js`): the bite
  point (`headPos`) is the fox's mouth (-0.43, 9.2, 7.9); eyes (-0.43 +-0.5, 10.75, 7.25); FIRE leaves from the two wing
  engine pods (the `asp.gun` mounts ride the wings: (+-6.2, 11.1, 2.3)); the mortar mounts sit on the fan; the guard
  shimmer uses six spots on the shell. `ChimeraLike.fxPoint(name, out, i)` answers 'podL' / 'podR' / 'mouth' / 'eyeL' /
  'eyeR' / 'shell' / 'fan' / 'tail' in the world; `ChimeraLike.bodyR` = 16 m: the Ridgeback keeps that far from the
  root (was 19 m for the 34 m old beast); the camera's keep-out is bodyR + 6. POWER's reach (biteRange + 8 m) is now
  measured from the fox's mouth, 4.6 m further back than the old jaw.
- Colour (`chimera/teenpaint.ts`, the teenstyle idea): paint gain x1.45 (linear) on coloured texels, darks lifted to
  0.035, saturation unchanged; cyan texels glow (`line`): shell (also its lighter-than-around cool texels, so the thin
  hex lines still light from far), head (eyes), body.
- Combine (`TEEN_DOCKS`): Behemoth = four legs, Kitsune = body + fox head + tail fan, Ladon = crane arm + dragon tail,
  Aspidochelone = shell, Phoenix = both wings; the head wakes last (eye glints from the model's eyes). Same 6.27 s. The
  name card (kid HUD) now sits at 80 % of the screen height, under the hero's head. Split and titan cutscenes work with
  the new parts (stills).
- Chase camera (TEEN CHIMERA): back 46, up 12, side 15, mid 9, alpha 0.04: the beast on the left third, the right wing
  clear of the sight and the monster.
- Leftovers fixed:
  - Far teen vehicles: `machines/lod.ts simplify(.., uvq)`: vertices merge only inside the same 1/24 square of the atlas
    and take the mean UV (`whole.ts TEEN_LOD_UVQ`): no more rust and blotches (far 4.9k-11.6k triangles, near 22k).
  - Bodies: `game/index.ts teenBodies` (each tick, TEEN): the capsule from the DRAWN model (`machines.footprint(id,
    'vehicle' | 'robot')`: the teen vehicle at rest, x0.96; the teen robot the first time it stands), swapped by form.
    The tug's body is now 7.3 x 11.7 m (was 7.7 x 18 from the modules).
  - The change (`machines/index.ts teenChange`): the vehicle rears 62 % of REAR_DEG (trucks ~55 deg: less underside),
    the wipe runs 0.22-0.50 (was 0.36-0.58) and the scale to the folded robot's height happens only inside the wipe (no
    shrinking / growing truck before it); the start glint is half size and has no screen flash (TEEN); the helicopter
    comes down with the change and is on the ground at 75 % of it.
  - Optional files: `src/play/optional.ts teenHas(url)` (the teen folder's JSON sidecars, listed by import.meta.glob at
    build time): the chimera, Grand Titan, teen robot and teen vehicle loaders do not request a file the build lacks (no
    404 console line). Cost: the seven sidecar JSONs over 4 KB are also copied into dist/assets (133 KB, never fetched).
  - Module points in TEEN: the gun pods / mortars / lance / salvo mounts are on the drawn model; Kitsune's standing tail
    shots leave from the robot's own boom tips (`machines.teenPoint`); the guard shimmer is on the shell
    (`fxcam wingFx`); Behemoth's standing shotgun already rode the robot's fists (`rideRobot`).
- Measured (headless, 960x540, manual=1): cold teen bot, 600.2 s game time, no console errors: wave 8, 16 kills, 7
  CHIMERA cutscenes, 6 splits, 7 titan calls, 12 kills as the titan, 0 losses; first CHIMERA 41.8 s, first kill 57.0 s,
  first titan 63.5 s; 783 samples in the CHIMERA / cutscene phases with 0 module or kit meshes visible; peak 192 calls /
  506k triangles (was 179 / 441k: the cleaner far vehicles are heavier). Scripted first-time player (`kidsim`, seeds 1-3):
  TEAM POWER full 42.0-43.4 s, Grand Titan formed 70.9 / 71.4 / 71.1 s (was 67.3-70.0). Production build: no console
  error or 404 line, teen and `cast=mil`. `cast=mil` bot (300 s, the old chimera-model.glb really loaded: 9 parts, 77.5k
  triangles; `.work/round4/integrate/js/mil_eval.js` now awaits the model, the old script's loop only tested a Promise
  and ran on the kit): call 75.2, build 77.7, CHIMERA 89.6, first kill 114.2, 5 kills; the SAME script on the code from
  before this pass gives the identical log, times and health to the tick.
- Still wrong / not done: the change's reared vehicle floats up to about 1 m in the first quarter (the lowest corner of
  its bounding box, not of the hull, is put on the ground; it was so before); the tug still shows some dark underside;
  the play camera's kid HUD (ladder + buttons) covers CHIMERA's legs; the head is modelled 0.43 m to the beast's right;
  the bite point is fixed in the beast frame (it does not follow the head's turn, 0.4 m off); no human has played it.
- Tests / stills: `.work/round4/integrate/` (`idle.sh`, `acts.sh`, `poses.sh`, `cuts.sh`, `strips.sh`, `far.sh`,
  `js/gait.js` (foot drift), `js/prodcheck.mjs` (production build console check), `final-*.png`).
