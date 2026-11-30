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
  brace, F grab / dig (cast=mil CHIMERA: melee, R20), X dash / pounce (R19), Enter call / strike (hold 1 s in the build: skip), T or middle button lock-on, C camera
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

## CHIMERA fighting (R20) (chimera fighting owner, round 5, 30 Nov; TEEN only, `cast=mil` untouched by this section)
Owner ruling (play-round2.md "R20 for the TEEN cast"): no bite; TAIL WHIP, GRAB when out of reach, mash CLAW!; less
sluggish. Code: `game/chimerafight.ts` (rules + input, `CF` numbers, `CF_INFO` state = `__gameInfo.cf`), the moves in
`chimera/index.ts` (`ChimeraMoves`, `chimera.moves`, only with the teen model), the cable in `chimera/whip.ts`, the
Ember hooks `grapple / drag / yank` (`ember/index.ts`, types.ts). game/index.ts `kidChimera` now only calls it.
| button | move | numbers (raw; the core takes it through KID: x0.7 body, x1.6 staggered, x2.4 CHIMERA) |
| --- | --- | --- |
| WHIP: click / RT (also F / X) | hop + one 360 deg spin (0.5 s, alternate direction, hold to chain), the dragon tail stretched x2.7 and swung straight out, the fan booms flare; trail, crack glint at mid-spin, sparks, hit-stop (claw contact), stagger 0.7 s | 24 each monster swept (about 60-65 core), reach = tail tip (about 26 m from the root) + 8 m to the body surface; Scuttlers under the tip die |
| GRAB: the same button when the sighted monster's body is 34-70 m away | crane arm dragon head rears and throws (hook flies at 210 m/s), "GOT IT!", a two-turn coil cinched on its body frame, a yank across the ground (ease-in, 85 m/s, dust, turned broadside) to 16.5 m; shallow (tell, early dive) is pulled up as a breach, deep = "TOO DEEP!" (0.8 s refill) | 12 on the wrap; fly + wrap + pull about 0.9-1.2 s; refill 2.2 s after the hold |
| CLAW!: presses while held (3.6 s) | alternating front-leg rakes (raise 64 deg, rake down 0.11 s), white slash trail, sparks; a held button swipes every 0.45 s; 12 swipes (or time) = FINISHER: rear up, both claws slam (6 frames hit-stop, flash, rings, "SMASH!"), thrown 36 m, cable off | 26 a swipe (about 70 core), cap one per 0.15 s; finisher 120 (about 320 core) |
| POWER: right click / LT | wing-gust pounce: 0.75 s leap, 8 m high, wings spread, onto the sighted (or nearest) monster within 70 m, else 26 m forward; stomp rings, dust, hit-stop | 70 + stagger 2 s to every body within 20 m of the landing front; refill 5 s |
| GUARD: Shift / B | shell guard (unchanged) | |
| BLAST: E or Q / RB or LB, hold | wing-pod guns at the sight | 4 a round, one per 0.3 s |
| DASH: Space / A | a low bound (1 m) of 15 m in 0.3 s toward the stick (strafe; the beast keeps facing) | refill 1.2 s |
- Airborne moves (whip, pounce, dash) tuck the legs and replant all four feet under the hips on landing: no planted foot
  slides through them. The grapple hold roots CHIMERA (turns only, faces the monster).
- Mobility (teen model, `mobility()`; `.work/round5/chimera/mobility-{before,after}.txt`, headless, stick from rest):
  | | before | after |
  | --- | --- | --- |
  | top speed | 9 m/s | 18 m/s (back 9) |
  | 90 % / 95 % of top speed | 0.90 / 1.17 s | 0.20 / 0.27 s |
  | stop (to 10 %) | 0.90 s | 0.20 s |
  | turn to the stick 45 / 90 deg (within 5 deg) | 1.37 / 2.48 s | 0.30 / 0.52 s |
  | stick behind (179 deg) | backs up, never turns | turns round in 0.90 s |
  | top turn rate | 40 deg/s | 230 deg/s (half at a full run) |
  | planted-foot slide per tick, straight run (median / max) | 0.015 avg / 0.62 max at 9 m/s | 0.05 / 0.09 at 18 m/s |
  | ditto, running in a tight circle | 0.011 avg / 0.63 | 0.07 / 0.41 (still visible) |
  Gait: the same lateral sequence turns into an amble at speed (duty 0.75 -> 0.46, stride 4 -> 5.7 m, pitch range
  +-27 deg), the swing lands ahead by the distance the body still travels, legs may move 1.3 m a tick.
- HUD (`ui/kid.ts`): five big buttons WHIP (GRAB when out of reach, CLAW! yellow and pulsing while held), POWER, GUARD,
  BLAST, DASH; goal line "Whip the monster!" / "Grab it!" / "Mash to CLAW!"; tips "WHIP it with your tail!", "Too far?
  WHIP grabs it!", "Mash to CLAW!".
- Bot (`game/bot.ts`): whips inside 40 m, grabs when the button says GRAB, mashes about 7 a second, pounces from 24-62
  m, dashes over 85 m, blasts while the grab refills; URL `botnotitan=1` keeps it as CHIMERA. `game/kidsim.ts`: holds
  WHIP in bursts, presses GRAB after a reaction, mashes CLAW every 0.15-0.4 s.
- Measured (headless 960x540, cold teen bot, `botnotitan=1`, 300 s game time, no console errors): 175 s as CHIMERA, wave
  5, 8 kills (7 as CHIMERA), 0 losses; 121 whips (140 hits), 4 grabs all held, 36 claw hits, 2 finishers, 5 pounces (6
  hits), 3 dashes; core damage split whip 68.9 %, claw 19.2 %, finisher 5.2 %, pounce 6.2 %, grab 0.6 %, blast 0 %;
  per second of use: claw + finisher about 250 core/s, whip about 140, pounce about 150 per 5 s refill, blast 7-11
  core a round (the bot hardly used it). Bite / charge events in TEEN: 0 (`__gameInfo.cf.bite`). Peak 161 draw calls / 436k triangles.
- Stills (looked at): `.work/round5/chimera/stills/s3-{whip,grab,claw,pounce,guarddash}.png` (+ `top-sheet.png`, the
  tail from above); scripts `strips.sh`, `js/{setup,func,mobility,bot_eval}.js`.
- Not right yet: running in tight circles still slides feet; the held monster is turned broadside and from the play
  camera often shows its dark end; the dragged monster can end up on the hard deck (it may dive into concrete after);
  the whip spins the whole beast and its tail passes through the monster's body on the hit; the "Mash to CLAW!" card can
  arrive late (it waits for the card before it); the bot mostly whips because monsters stay close, so the claw's share
  of damage is low even though it is the best per second; no human has played it.

## Grand Titan fighting (R21) (Grand Titan fighting owner, round 5, 30 Nov; TEEN only, `cast=mil` never builds this giant)
Brief: "R21 for the TEEN cast" in play-round2.md. Code: `src/play/game/titanfight.ts` (movement, air, weapons, combos,
hits; numbers in `TF`), `src/play/grandtitan/` (new moves, stances, run gait, air / flight poses, the rotor and thrown
parts), `src/play/ui/titanhud.ts` (buttons), small hooks in `game/index.ts` (titanPlay calls `tfight.tick / post`,
titanHit -> `tfight.hit`, hurtTitan x `tfight.onHurt`, dealToEmber -> `tfight.dealt`), `ui/kid.ts` (calls the titan HUD),
`game/info.ts` (`INFO.titan` fields), `game/bot.ts titanBot`, `game/kidsim.ts`.
- Mobility (measured in game, `.work/round5/titan/js/mobility.js`, holding W / S / D):
  | | before | after |
  | --- | --- | --- |
  | top ground speed | 5.5 m/s (walk) | 15 m/s (run) |
  | 90 % of top speed from rest | 1.42 s | 0.27 s |
  | turn 180 deg to the stick | 3.1 s | 0.25 s |
  | sideways stick | turns 83 deg toward it, 3.8 m in 1.5 s | runs that way (20.5 m in 1.5 s); next to a monster it keeps facing it (strafe) |
  | dash / jump / flight | none | 36 m/s side-step (1 s refill, 0.3 s safe) / 24 m/s jump, about 6 m / up to 46 m, 30 m/s |
  Gait (`WALK` in grandtitan/index.ts): walk -> run blend above 5.5 m/s: stride 7 -> 7.5 m, ground contact 62 -> 42 %
  (both feet off for a moment), lift 2 -> 3.4 m, hips lower, 9 deg forward lean, arms pump; the step runs along the
  direction of travel (strafe, back-pedal), the planted foot moves back at the body's speed (no sliding; the 0.25 s turns
  do pivot the planted feet). Jump: legs tuck going up, reach down falling; landing = a crouch squash, dust and a shake.
- Buttons (keys / pad): PUNCH left click / RT, KICK right click / LT, POWER F / X, GUARD Shift / B, JUMP / FLY Space / A,
  DASH V / L3 (was a second FINISHER key), WEAPON Q E / LB RB, FINISHER Enter / Y.
- Moves (raw damage before the kid core rules; `TF.dmg`; timings in grandtitan/moves.ts):
  | weapon / button | move | s | hit at | damage, stagger |
  | --- | --- | --- | --- | --- |
  | FISTS (PUNCH mashed) | crane jab -> shield bash -> knee -> MEGA SPIN DOUBLE KICK; a press after a hit cuts into the next | 0.42 / 0.5 / 0.55 / 1.5 | 0.15 / 0.2 / 0.24 / 0.7 + 0.95 (+ 1.18 landing ring) | 110, 130, 150, 170 + 320 (+40), the second kick: hit-stop 6, shockwave, flash, the monster tossed 18 m onto its side |
  | KICK | the spin double kick at once (refill 0.9 s); PUNCH while dashing or in a low jump does it too | 1.5 | | as above |
  | ROTOR BLADES | both wing blades leave the back and spin as a disc on the right forearm (5 turns/s, glow disc, a whirr): forehand / backhand slashes, 3 cuts each | 0.38 | 0.12 / 0.17 / 0.22 | 34 per cut |
  | ROTOR (hold PUNCH 0.55 s) | throw the disc: it flies to the monster, cuts every 0.1 s, comes back to the hand | 0.6 | 0.36 | 40 per cut |
  | SHIELD | bash -> overhead slam | 0.55 / 0.85 | 0.22 / 0.45 | 150 / 260 (stagger 1.6) |
  | SHIELD (hold) | throw the shield (spins flat, comes back) | 0.6 | 0.34 | 200, stagger 1.6 |
  | SHIELD + GUARD pressed under 0.35 s before a hit | the hit does nothing; COUNTER bash at the attacker | 0.6 | 0.16 | 300, stagger 2.2, knock-back |
  | CRANE CLAW | long reach grab (lunge 3.4 m + assist): it clamps, lifts and slams; KICK while holding = throw it 44 m | 0.6 + 1.2 / 1.0 | 0.26, slam 0.75 | 40, slam 380 (+120 round it), throw 300 |
  | DRAGON BLASTER | three bolts (the old shells) / hold: a beam from the dragon head for 1.2 s | 1.05 / 1.6 | 0.35-0.65 / every 0.1 s | 60 per bolt / 20 per tick |
  | air: PUNCH or KICK flying / high | DIVE KICK at the monster under the view (or 40 m ahead) at 58 m/s | | impact | 380 (+120 round it), toss, quake rings, hit-stop 6 |
  | POWER, FINISHER | unchanged (wing-blade whirl, ground quake), on the ground only | | | |
  Raw damage per second: fists combo about 300, rotor about 270, shield about 300, claw about 250, bolts about 170,
  beam about 110 (with its charge). Lunge assist: a melee move turns onto the monster in front (body within 34 m, within
  75 deg or 12 m) and closes the gap to 6 m off its body in about 0.25 s.
- Flight: hold JUMP 0.22 s after take-off, or press it again in the air. The wing blades swing up into a rotor over the
  head (3.2 turns/s, a glow disc), heel thrusters, dust ring at take-off. Flying: faces where the camera looks, stick
  flies and strafes (30 m/s, leans up to 32 deg, banks), JUMP held climbs 14 m/s, GUARD sinks 16 m/s, a slow bob; ceiling
  46 m over the ground; 12 s of fuel, refills x2 on the ground; empty = a slow sink. High (12 m+) the monsters' hits do a
  quarter. The chase camera follows the giant up (its pivot follows the root; cam.ts not edited).
- Kid HUD (`ui/titanhud.ts`): the weapon badge (big icon + name, pops on change), PUNCH (weapon colour, icon and word:
  PUNCH / SLASH / BASH / GRAB / BLAST; DIVE in the air), KICK, POWER, JUMP (FLY while flying, fill = fuel) big; GUARD
  (DOWN while flying), DASH, WEAPON small. Cards: "Mash PUNCH!" at the start, "Hold JUMP to fly!" (7 s), "WEAPON changes
  your power" (14 s). Goal line "Smash the monster!" now asks for CLICK / RT.
- Tests: `__gameInfo.titan` adds weapon, weaponName, fuel, flying, air, grounded, dash, kick, combo, grabbing, charge,
  diving, speed, flights, jumps, dashes, switches, dives, grabs, counters, used{weapon}, dmgMelee, dmgBlaster; moves /
  hits count every new move. Scripts and stills: `.work/round5/titan/` (`js/t5.js` helpers, `js/mobility.js`,
  `js/smoke.js`, `js/botrun.js`, `strips1.sh`, `strips2.sh`; `stills/s2-fists.png` combo strip, `s2-weapons.png`,
  `f2-flight.png`, `f2-dash.png` (with the HUD), `v2-sheet.png` rotor and flight rotor close-ups in play-titan.html).
- Measured 30 Nov (headless 960x540, manual=1): teen bot from `phase=titan`, 300 s, no console errors: 4 titan calls,
  77.8 s as the titan, 5 kills as the titan, wave 6; damage as the titan melee 2238 / blaster 690 (76 % melee); 15 weapon
  switches, 4 weapons used (fists, rotor, claw, blaster), 2 flights, 2 dive kicks (4 dive hits), rotor 26 cuts, 1 spin
  kick started; peak 157 draw calls / 408k triangles. `cast=mil` bot (300 s, round 4's mil_eval.js): runs, no console
  errors (wave 5, 8 kills); its numbers differ from round 4 because another session is changing the military cast now.
- Still wrong / not done: no human has played it; the bot's titan stints are short (the monster dies in 10-30 s), so a
  single run does not show every weapon; the spin kick's legs come from IK targets and were only checked in stills (no
  voxel clash check of the new poses); the rotor disc's blades are thin edge-on (the glow disc carries the look); the
  thrown shield / disc were seen only small in stills; the dash is short on screen; the hit point of the kicks is a
  socket ahead of the giant, not the foot; the HUD's bottom block (ladder + finisher + two rows) covers the lower 40 %
  at 960x540.


## Mobility and the tail whip (R19, R20) (mobility + whip owner, 29 Nov; `cast=mil` only, the teen cast untouched by this section)
Brief: R19 and R20 in play-round2.md. Every change below is behind `!TEEN` (or in code only the military game runs).
- Keys (both layouts on the start / pause sheet, `ui/prompts.ts`): CHIMERA melee F / pad X (tap: claws, tail whip or the
  grapple line; hold 0.35 s: paw pin); DASH = keyboard X / pad D-pad down (new action `dash`, `input/index.ts`): standing
  forms dash / side-step, CHIMERA pounces. Space / A also dashes a standing form when a direction is held (else it hops)
  and pounces as CHIMERA (outside a pin, where it is still "let go").
- R19 numbers (`game/rules.ts MOBILITY`; the call drive still uses the old SPEED, its timings are R1's). Measured
  headless, player machine from rest, holding the stick (`.work/round2/whip/measure.js`; before / after files there):
  | | top m/s before -> after | to 95 % s | stop s (stick let go) | turn deg/s |
  | --- | --- | --- | --- | --- |
  | Kitsune | 24 -> 36 | 1.33 -> 0.57 | 1.48 -> 0.37 | 132 -> 286 |
  | Behemoth | 9 -> 14 | 1.42 -> 0.55 | 1.18 -> 0.25 | 69 -> 138 |
  | Ladon | 14 -> 20 | 1.72 (table 1.75) -> 0.62 | ~1.56 (table) -> 0.22 | 67 -> 163 |
  | Phoenix | 30 -> 33 | 1.27 -> 0.57 | 0.82 -> 0.37 | 126 -> 252 |
  | Aspidochelone | 10 -> 13 | ~2.0 (table) -> 0.55 | ~1.7 (table) -> 0.35 | 30 -> 93 (radius-limited at low speed) |
  | CHIMERA | 9 -> 14.4 | 1.17 -> 0.47 | 1.17 -> 0.47 | 40 -> 64 |
  Standing forms: walk = 0.5 x the new vehicle speed (Kitsune 10.1 -> 18, Behemoth 3.8 -> 7, Ladon 5.9 -> 10, Phoenix
  12.6 -> 16.5, Aspidochelone 4.2 -> 6.5 m/s), 95 % in 0.23-0.32 s; they FACE THE SIGHT (7 rad/s) and strafe at 0.9 /
  back-step at 0.85 of it (before: no strafe, they turned to the stick at 26-126 deg/s). DASH: 11 m in 0.24 s, 0.9 s
  cooldown, no damage taken for 0.3 s (a hit it slips counts in `__gameInfo.mob.dodges`). AI machines use the same
  tables (AI turn 2.2 -> 4.2 rad/s). Ridgebacks burrow at 13.8 m/s (was 12, x1.15; `ember/index.ts RIDGEBACK`).
  CHIMERA (`chimera/index.ts`, the round 5 mobility variables mFwd / mTurn / mAcc set for the old model): x1.6 walk and
  turn, ease 6 / 9 per s (was 2.5 / 4), an amble at speed (duty 0.75 -> 0.55, same stride). Camera (`fxcam/cam.ts`):
  the chase pivot follows at 18/s (was 12: lag ~ speed / 18 m) and recentres at 2.2 (was 1.4). Dev: `oldmob=1` keeps
  CHIMERA's old walk for comparisons.
- R20 melee (`game/milmelee.ts`, numbers `game/rules.ts CHIM_MELEE`, motion `chimera.milMoves` = the round 5
  ChimeraMoves for the old model, effects `chimera/tailfx.ts`: 2 draw calls). Distances are to the Ember's BODY surface
  (capsule: half length 14 m, radius 6.6 m). One press decides by what is in reach:
  | press | when | what |
  | --- | --- | --- |
  | CLAWS | a body within 5 m of the head, in front | one swipe, paws alternating (0.24 s each, so faster presses = faster swipes); 14 + 2.5 per combo step (to +20); every 5th press the two-paw finisher (64, stagger 1.6 s, 1.5 m shove); hit-stop 2 frames (finisher 6); each swipe hooks a drifting body back in up to 0.8 m; the combo resets after 1.1 s |
  | GRAPPLE LINE | the aimed Ember's body 22-60 m from the root (sight on it, or the focus within ~20 deg of the sight); line ready (3.5 s) | the fan rears over the back, the line flies from the fan rim at 160 m/s, wraps it (2.2 coils, 12 damage, stun), reels it at 42 m/s (at most 1.8 s; it turns side-on, stumbles) to the feet (bodyR + 2.5 m in front): stunned 3 s in claw reach. Aimed Scuttlers (none of the above): the pack within 7 m flies in on an arc and is crushed |
  | TAIL WHIP | otherwise (0.8 s cooldown) | a hop and one body spin (0.5 s), the fan swung out; at mid-spin every Ember whose body is within 22 m of the root and in front of the flank line takes 30, a 6 m shove, a 0.5 s stagger; Scuttlers within 30 m die; a trail ribbon from the fan rim out to the reach |
  | PAW PIN (hold 0.35 s) | a reeling Ember in claw reach (pulled in, staggered, toppled, or the countered one) | the R9 hold with the paws: 30 on the pin, then wrench ring, slam (RMB / LT), bucks, let go (Space / A), BREAKER STRIKE (Enter / Y) as before |
  | POUNCE (X / D-pad down, Space / A) | 2.2 s cooldown | a 16 m leap in 0.42 s toward the stick (else ahead); landing with the head within 10 m of a body: 22 to it; Scuttlers within 12 m die |
  A perfect brace (R9 window) = a free instant whip, then the line on the attacker if it is beyond whip reach. The bite
  is gone in `cast=mil`: no jaw snap or clench (the jaw only breathes), no `chimera.pin` event or bite sound, the pin
  starts with `chimera.grab`; the tusk charge keeps its ram (RULES.biteRange is now RULES.tuskRange, same 22 m).
- HUD: the key row shows the melee key's live meaning ("claws (mash)", "CLAWS x7", "grapple line 41 m", "tail whip"
  with its cooldown), "pounce" with its cooldown; standing forms show "dash" in the hop slot. Sights: "CLAWS" / "LINE
  41 m" (+ a dashed ring) / "WHIP" under the cross, the combo "x7 CLAWS" (gold "FINISHER" on every 5th) beside it,
  "BRACED: FREE WHIP + LINE". Taught once in wave 1: pulled in, claws, the pin, the dash. Prompts and hints say claws /
  line / pin, never bite or jaw.
- Sound / effect hooks (fxcam): `chimera.whip` (whoosh, crack on a hit, dust ring), `chimera.pull` (throw / wrap /
  reel / miss), `chimera.claw` (clank by combo, metal, finisher slam + flash + ring), `chimera.pounce` (leap / land),
  `machine.dash` (dodged = a glint). Rumble on the pin, claws, the line and the whip.
- Tests: `__gameInfo.chim.mel` {mode ('claw' | 'line' | 'whip'), lineD, whipCd, lineCd, pounceCd, line (stage), combo,
  comboMax, clawWin, whips, whipHits, pulls, pullsLanded, scuttlersPulled, claws, clawHits, finishers, pounces,
  pounceHits, pins, freeWhips}; `__gameInfo.mob` {dashes, dodges, dashCd}; `swarm.reel` (types SwarmLike). The bot
  (`game/bot.ts`) mashes claws (a press every 0.13 s), pins after a finisher on a reeling Ridgeback (then wrenches and
  strikes as before), throws the line when the mode says so, whips in reach, pounces to close in.
- Measured (headless 960x540, `manual=1`, cold mil bot from the start card, 300 s of loop, no console errors):
  call 43.8 s, CHIMERA 59.3 s, first kill 69.7 s, wave 5, 8 kills, 1 split; melee: 4 whips (1 hit), 9 lines thrown / 9
  reeled in, 222 claw swipes (221 hits, 38 finishers, best combo 49), 11 pins, 5 breaker strikes, 5 pounces (0 hits);
  peak 233 draw calls / 587k triangles (shadow pass included). Teen bot 120 s: boots and plays (3 cutscenes, wave 3, 2
  kills), no console errors, the mil melee counters stay 0.
- Stills and scripts: `.work/round2/whip/` (`stills.sh` -> `stills/s3-*.png`: whip, whip2 (mid-arc), line (wrapped,
  mid-pull), claw, claw2, finisher, *play = the play camera; `func.js` functional check, `bot_eval.js`, `measure.js`).
- Not done / known: the tail fan sweeps at about 13 m from the root, so the whip's 22 m reach is drawn by the trail
  ribbon (a pale, flat sheet more than a lash); the fan does not swing low. Claws dominate the bot's play (the whip
  is mostly for flanks and Scuttlers). Planted-foot drift walking at the new speed: average 0.048 -> 0.064 m a tick, max
  0.28 -> 0.33 m (gait.js, old walk via `oldmob=1`): more sliding than before, not fixed. The standing walk cycle reads
  the strafe speed but the legs still step forward while strafing. The Ridgeback's slag throw leads a standing machine
  by its forward speed only (a strafe is not led). Aspidochelone hit four push-out jumps in the measure (contacts at
  13 m/s). The bot never dashes. No human has played any of it.


## Robot fighting (R19 for the TEEN cast) (robot fighting owner, 30 Nov; TEEN only, `cast=mil` never builds it)
Ruling: play-round2.md "R19 for the TEEN cast". Code: `src/play/game/robotfight.ts` (the controller: player, AI, moves,
dash, guard, blaster, vehicle BOOST and trick, damage tally `__rf.RF_STATS`), `src/play/machines/styles.ts` (every number
and key track, per machine), the rig additions in `machines/teenrobot.ts` (move tracks with a weight, run gait with a
flight phase `gaitOf`, lean / bank, `hx` flip about the pelvis, the shield throw), `machines/index.ts` (`robotAnim`,
`robotGait`, `cockpit`; the teen change is 0.8 s). In `game/index.ts` only `rf` hooks (all null in `cast=mil`).
- Buttons, robot form: PUNCH = left click / RT (also F / pad X), mash or hold = the combo; POWER = right click / LT;
  third = Shift / pad B: BLAST (hold) or, for Aspidochelone, GUARD (hold); DASH = Space / pad A (stick centred:
  Kitsune / Phoenix jump; Phoenix holds it in the air to glide). Vehicle form: FIRE, POWER as before, BOOST = Space / A
  with the trick. Kid HUD: four big buttons PUNCH, POWER, BLAST / GUARD, DASH + small DRIVE and SWITCH; vehicles FIRE,
  POWER, BOOST, STAND UP + small SWITCH. Cards "Mash PUNCH!" (first time standing near it) and "DASH to dodge!" (first
  wind-up or bulge near a standing robot).
- Every strike: lunge assist toward the monster in front (cone about 75 deg, a step of 3-5 m, never closer than 3 m to
  its body), contact through the weapons module's claw (sparks, chips, slag, wound, 4-frame hit-stop, the damage pop);
  finishers add up to 6 frames, a ring and a shake; a stagger only every few seconds per monster (3 s after the last
  one ends), so the robots open it rather than lock it. A move's recovery can be cancelled by DASH.
- Moves (dmg = raw hit damage before the kid core shares; s = seconds):
  | robot | PUNCH combo (finisher last) | POWER (refill) | DASH / extra | blaster |
  | --- | --- | --- | --- | --- |
  | Kitsune (fast) | claw R 20, claw L 20, spin kick 26, backflip kick 55 (flip, stagger 1.3, knock 7); 0.30 / 0.30 / 0.42 / 0.82 s | nine-tail spin: 26 + 26 + 34 all round r 14, stagger (6 s) | 13 m dash; PUNCH in / right after a dash = dash-through slash 34; jump | tail shot 12 / 0.6 s |
  | Behemoth (heavy) | shield slam 42, horn uppercut 52, ground pound 70 + shockwave r 17 (30 each), stagger 1.6; 0.62 / 0.7 / 1.1 s; armour (hits under 20 x0.5, never shoved) | horn charge 24 m/s, carries (tosses) it 13 m, 60, stagger 2 (6 s) | 9 m barge | fist shotgun 2 x 9 pellets x 2 / 1.6 s |
  | Ladon (reach) | crane jab 24 (r 15), boom jab 24, hook swing 34, grab 25 + throw 55 (toss 12, stagger 1.6) | chain hook: within 46 m, yanks it 14 m in, 36, stagger 1.6 (6 s) | 10 m hop | thrown block 26 / 1.7 s |
  | Phoenix (aerial) | wing slash R 20, wing slash L 20, rising spin 22 + 30 (jump, stagger); PUNCH in the air = dive kick 44 + ring r 9 | flaming dive bomb: jumps, dives on it, 80 + ring r 14, stagger 1.5 (7 s) | 14 m dash; jump 20 m/s, glide (fall 4 m/s) | gold lance 12 / 0.6 s |
  | Aspidochelone (defender) | shield bash 32, shield throw 24 out + 24 back (flies 17 m), shell slide 30 + 42 (spin, knock 6) | shell cannonball roll 26 m/s, 70, stagger 1.8 (7 s) | 10 m slide; GUARD (hold): front 80 deg x0.1, raised within 0.35 s before a hit = counter bash 50 | none (GUARD instead) |
  Vehicle tricks on BOOST (0.8-0.9 s, 3 s refill): Kitsune ladder swing (34, 16 m, front), Behemoth plough ram (48 on
  contact), Ladon crane hook swing (32 all round 18 m), Phoenix strafing run (chin gun along its heading, 5 a shot),
  Aspidochelone bow ram (52 on contact). Lamps and barriers never block a machine (they shiver, wagons hop).
- Mobility, measured in the game (headless, `phase=fight&nochimera=1`, `.work/round5/robots/mobility.js`; from rest,
  full stick; turn = 90 deg stick change while moving until within 10 deg; stop = release at top speed to under
  0.5 m/s; +-1 tick). BEFORE is computed from the old numbers (rules.ts SPEED / HANDLING, standing x0.42, same handling):
  | machine | vehicle top m/s before -> after | to 95 % s | turn s | stop s | robot top m/s (share of vehicle) | to 95 % s | turn s | stop s |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | Kitsune | 24 -> 26 | 1.34 -> 0.65 | 0.56 -> 0.47 | 1.57 -> 0.65 | 10.1 (42 %) -> 21 (81 %) | 0.56 -> 0.22 | 1.11 -> 0.23 | 0.66 -> 0.15 |
  | Behemoth | 9 -> 13 | 1.43 -> 0.53 | 1.16 -> 0.57 | 1.25 -> 0.48 | 3.8 -> 10.5 (81 %) | 0.60 -> 0.32 | 1.16 -> 0.32 | 0.53 -> 0.13 |
  | Ladon | 14 -> 17 | 1.66 -> 0.60 | 1.19 -> 0.58 | 1.56 -> 0.55 | 5.9 -> 13.5 (79 %) | 0.70 -> 0.27 | 1.94 -> 0.27 | 0.66 -> 0.13 |
  | Phoenix | 30 -> 32 | 1.78 -> 0.78 | 0.63 -> 0.45 | 3.33 -> 0.72 | 12.6 -> 24 (75 %) | 0.75 -> 0.22 | 0.63 -> 0.23 | 1.40 -> 0.15 |
  | Aspidochelone | 10 -> 14 | 1.90 -> 0.58 | 2.08 -> 0.68 | 1.71 -> 0.53 | 4.2 -> 11 (79 %) | 0.80 -> 0.32 | 3.10 -> 0.32 | 0.72 -> 0.13 |
  Robot DASH: 0.22-0.28 s burst, 9-14 m, invulnerable 0.3 s, 1 s refill (none before). Form change 1.0 s + 1.6 s
  cooldown -> 0.8 s + 1.0 s. Phoenix robot measured at 22 m/s; raised to 24 afterwards (not re-measured).
- Animation: the walk phase advances at `gaitOf`'s rate, so a planted foot moves at body speed at any speed (stride up
  to 0.42 x leg length running, 37 % stance with a flight phase); legs turn to the move, the torso (and head) to the
  monster (strafe), backing away walks backward; lean into the run (9 deg), lean back in a 0.22 s skid with dust, bank in
  turns; moves fade out over 0.18 s. Self-intersection (`dev/robotfight.ts __rf2.clash`, every track every 0.1 of u + the
  run cycle; `.work/round5/robots/clash-final.txt`): left over (crossing edges): Kitsune outer booms 8 at full fan (known);
  Behemoth wheels / shin 230 at two run phases; Ladon hip fins on thighs / forearm up to 116 (fins were already rubbing
  at idle); Phoenix tail boom on thighs 30 in the wing slashes; Aspidochelone shield on its shoulder pad 32 (bash, guard)
  and torso / thigh up to 92 in the run cycle and the counter; ankle / knee joints (parent-child, `~`) grow in most
  stepping poses (Kitsune's right ankle is already at 3x rest when idle).
- Cockpit (for the later first-person option): `machines.cockpit(id, pos, dir)` = eye point and head facing of the
  standing robot.
- Measured 30 Nov (headless, 960x540, `manual=1`, no console errors): cold teen bot, `nochimera=1`, 300.6 s game time,
  the player's robot standing 98 % of the time: wave 6 reached, 9 kills, 0 losses; raw damage melee 19 517 + POWER 4 135
  vs blaster 1 933 (robots: 92.4 % hand to hand, 7.6 % blaster), vehicles 572; 741 moves, 174 finishers, 72 POWERs,
  12 dashes (8 dodged hits), 139 jumps; peak 149 draw calls / 446k triangles. (Before, 240 s `nochimera`: wave 4, 6 kills.)
  Scripted first-time player (`kidsim`, seed 1, 144 s, now stands up and mashes): stood up at 8.8 s, TEAM UP pressed
  27.6 s (was 42-43 s), GRAND TITAN 54.2 s. `cast=mil` bot (280 s): call 44.3 s, CHIMERA 59.3 s, wave 5, 8 kills, no
  console errors, `__rf` undefined (another session is changing the military game, so "identical to before" is not
  claimed).
- Tests / stills: `__rf` {S, RF_STATS, RF_HUD, STYLES, VEHICLES}; strips in the level against a pinned Ridgeback:
  `.work/round5/robots/strip.sh <ID>` + `mksheet.sh <ID>` -> `sheets/<ID>.png` (combo held, POWER, DASH);
  `mobility.js`, `bot5.js`.
- Not done / wrong: no human has played it; the AI Aspidochelone's GUARD and counter were never seen in a bot run (0
  guards: the danger window is short); AI vehicles almost never BOOST (they stand up early); the strip camera sees most
  robots from behind and wound discs on the monster often cover the strike; strafing still slides the feet a little
  while the legs turn; Behemoth AI lands fewer hits than the others (slow to reach the flank).

## Round 5 integrator: one control scheme, first-person view, a lighter HUD (30 Nov; TEEN only, `cast=mil` unchanged by this section)
Brief: join the three round-5 builders (R19 robots, R20 CHIMERA, R21 Grand Titan), add a first-person option (R22,
owner: "maybe even make this more like a 1st person perspective if that'll deliver a better experience"), bring the HUD
down to about a fifth of the screen.

### Controls: one scheme for every form (TEEN)
The clashes were: Space = DASH for robots and CHIMERA but JUMP for the titan; V = STAND UP for robots but DASH for the
titan; F / X = PUNCH (robots) and WHIP (CHIMERA) but POWER (titan). Now each button means the same thing in every form:
| slot | keys + mouse | pad | robot (standing) | vehicle | CHIMERA | GRAND TITAN |
| --- | --- | --- | --- | --- | --- | --- |
| PUNCH | left click (J) | RT | PUNCH combo (mash / hold) | FIRE | WHIP / GRAB / CLAW! | PUNCH (the weapon's move; DIVE in the air) |
| POWER | right click (K) | LT | its signature special | POWER | pounce | MEGA SPIN DOUBLE KICK (with ROTOR BLADES: the wing whirl) |
| BLAST / GUARD | Shift | B | blaster (Aspidochelone: GUARD) | - | GUARD | GUARD (flying: DOWN) |
| DASH | F (also X) | X (also D-pad down) | dash | BOOST + trick | bound | side-step dash |
| JUMP / FLY | Space | A | Kitsune, Phoenix: jump (Phoenix: hold = glide); the others dash | BOOST | bound | jump, hold = fly |
| WEAPON / BLAST | Q / E | LB / RB | (switch robot) | (switch robot) | BLAST (hold) | WEAPON (cycles) |
| STAND / DRIVE | V | L3 / D-pad up | DRIVE | STAND UP | GRAND TITAN (when full) | - |
| SWITCH | Q / E, 1-5 | LB / RB | switch robot | switch robot | - | - |
| TEAM UP | Enter | Y | TEAM UP | TEAM UP | GRAND TITAN | FINISHER |
| VIEW | C | View / Back (button 8) | first person on / off | (chase camera) | first person on / off | first person on / off |
Pause P / Esc / Start; the start and pause sheets list this table (`ui/kid.ts kidControls`). Changes: F / X no longer
doubles PUNCH / WHIP (it is DASH everywhere); the titan's KICK moved from right click / LT to POWER (it IS the titan's
POWER now: KICK and the old POWER were two buttons for two specials), its DASH from V / L3 to F / X; the wing-blade whirl
is POWER while ROTOR BLADES is picked ("WEAPON changes your power"). The bot (`game/bot.ts`) and the scripted child
(`game/kidsim.ts`) press the new keys. `cast=mil` keeps its own layout (`ui/prompts.ts` untouched).
- R3 stays lock-on (shared input map; a child pushing the stick also clicks it by accident), so the view toggle is the
  pad's View / Back / Select button, read by `fxcam/fpview.ts` itself (no new ControlAction).

### First-person view (option; default stays third person)
- Code: `src/play/fxcam/fpview.ts` (`FpView`, `FP` state = `window.__fp`, `toggleFp`), blended over the chase pose in
  `fxcam/cam.ts` (chase mode only; every other camera mode turns it off at once). Hooks: `machines.cockpitHide(id, on)`
  (types.ts, add-only; the helm bone shrinks; `cockpit()` measures the full-size head), `chimera.root.userData.fpHide`
  (the fox head group), `GrandTitan.fpEye(out, hide)` (+ `group.userData.fpEye`, game/titan.ts).
- Toggle: C, pad View, or the eye button at the bottom right of the kid HUD (clickable; lit when on, faded while the
  current form has no first person). Remembered in localStorage `snap-titans.view`; URL `view=fp` / `view=tp` forces it.
  In TEEN, C no longer changes the chase distance (it still does in `cast=mil`).
- Who: a standing teen robot that has finished its change, CHIMERA, the Grand Titan. Vehicles keep the chase camera;
  standing up blends into first person in about 0.3 s, driving off blends out.
- Where: the eye point (robot head / CHIMERA's fox eyes in the beast frame / the titan's `eyes` socket), the head mesh
  hidden; the view is the sight (aim unchanged, no auto-aim). The eye sits on the body's axis at the filtered eye
  height, pushed forward along the view by the head's own forward offset (clamped), so the camera never swings round
  with the body. Stride bob: the head-over-root height follows slowly, plus a capped residual (robots 0.1 m, CHIMERA
  0.2 m, titan 0.35 m); jumps, flight and leaps follow the root at once; horizon level (up = +Y); the trauma shake is
  halved and only rolls on big hits. FOV 72 deg (robots) / 74 deg (CHIMERA, titan) vertical; near plane 0.25-0.5 m.
- Full-body moves (CHOICE: a short pull-out, not a spinning camera and not a cut): when the head leaves the steady eye
  by more than 1.2 m (robots; titan 2.5 m: flips, spins, the spin kick's leap, the dive) or CHIMERA spins its whip, the
  camera eases back and up (robots 8-10 m, titan 20 m, CHIMERA 30 m; in about 0.1 s, back in about 0.4 s) and shows the
  head again; during CHIMERA's grab throw / pull it sits 75 % of the way out, while it holds and claws 40 %. Without this
  Kitsune's backflip and the titan's knee put the lens inside their own torso (stills fp1-KITSUNE, fpb2-titan-c3).
- Canopy: a slim dark frame with a rounded inner edge and two lower struts, its inner line in the form's colour (DOM
  over the canvas, under the HUD), faded out during a pull-out.

### HUD weight (R17 kid HUD)
- `#hud.kid` font is `min(1.46vw, 5px + 1.65vh)` (grows slower than the screen). ONE top bar: me (chip, name, team dots,
  health) | goal line + the ladder (three icons, the current one labelled, the bars between them; as the titan a third
  bar = FINISHER) | the monster (its name turns into a pulsing "HIT IT NOW!" in place, no extra row). ONE bottom row:
  the TEAM UP / GRAND TITAN! / FINISHER! call (inline, pulsing), 3-4 big buttons, the rest small. The centre
  "GRAND TITAN!" card and the separate FINISHER bar are gone. Robot: PUNCH POWER BLAST/GUARD DASH big, DRIVE SWITCH small;
  vehicle: FIRE POWER BOOST STAND UP big, SWITCH small; CHIMERA: WHIP POWER GUARD big, BLAST DASH small; titan: a small
  weapon badge, PUNCH POWER(KICK / WHIRL) JUMP big, GUARD DASH WEAPON small, all in one row (`ui/titanhud.ts`).
- Tutorial cards: one at a time (one element) under the top bar, never over the middle; "Mash to CLAW!" is shown the
  moment the hold starts (it no longer waits out the 4.2 s gap after another card).
- Measured (headless, `ui` at rest, pulses off; `.work/round5/integrate/js/h.js H.hud()`): share of the screen height
  covered by the top band + the bottom band:
  | state | 960x540 before | 960x540 now | 1920x1080 now |
  | --- | --- | --- | --- |
  | robot (standing) | 44.1 % | 20.5 % (9.2 top + 11.3 bottom) | 17.0 % (7.7 + 9.3) |
  | vehicle | 44.1 % | 20.5 % | 17.0 % |
  | CHIMERA | 48.3 % | 20.5 % | 17.0 % |
  | Grand Titan | 65.3 % | 20.5 % | 17.0 % |
  | with the TEAM UP / GRAND TITAN! / FINISHER! call on | - | 21.4 % | 17.7 % |
  The tutorial card (transient, under the top bar) is not counted. Stills: `.work/round5/integrate/stills/hudF-*.png`
  (before: `hud0-*.png`).

### Fixes between the builders' work
- STAND UP was refused for good after a split when TEAM UP came in the middle of a robot move: the combine snapped the
  robot to its vehicle but left `robotfight`'s move state set (`rf.busy()` true). game/index.ts now resets it there.
  The bot's player robot stood 8 % of the robots stage before, 49-62 % after (the rest is driving, breathers and
  burrowed monsters).
- The titan's spin kick hits are measured from the kicking feet (`soleR`, `soleL`; was 'front', a point 11 m ahead at
  12 m + the leap height, over the monster's back): 8 first + 7 second kick hits from 9 spin kicks in the final 600 s
  bot run (the R21 owner's run: 1 spin kick, no hits).
- Titan fights: its core damage x `KID.titanCore` 0.8, and the giant stays into the next wave until it has fought
  `KID.titanStay` 20 s (banner "GRAND TITAN keeps going"): bot titan stints 26-77 s, median about 44 s (were 3-27 s);
  the robots' and CHIMERA's damage is unchanged (the robots stage is not slower).
- CHIMERA in tight turns at a gallop: the turn rate falls to 28 % at full speed (was 50 %, from 4 m/s, was 6): planted
  foot slide running in a circle max 0.41 -> 0.25 m a tick, average 0.12 -> 0.06, straight run 0.09 -> 0.07; the cost:
  90 deg turn to the stick 0.52 -> 0.82 s (`.work/round5/integrate/chim-mobility-after.txt`, the chimera owner's
  mobility.js). Still visible in a hard circle.
- "Mash to CLAW!" shows the moment the hold starts.

### Measured 30 Nov (headless, 960x540, `manual=1`, no console errors in any run)
- Cold teen bot, 600.2 s of game clock (`js/bot10.js`, `bot600-teen.txt`): wave 10, 27 kills, 0 losses, 6 titan calls.
  | stage | loop s | kills | damage melee : blaster | peak calls / triangles |
  | --- | --- | --- | --- | --- |
  | robots (vehicles + standing) | 268 | 1 | 93 % : 7 % (raw, whole squad, POWER counted as melee) | 172 / 446k |
  | CHIMERA | 87 | 3 | 99 % : 1 % (core damage) | 189 / 371k |
  | Grand Titan | 317 | 23 | 92 % : 8 % (raw) | 170 / 363k |
  | cutscenes | 81 | - | - | 152 / 422k |
  (Loop seconds add up past 600 because the game clock stops in cutscenes.) The robots stage kills little because TEAM
  POWER fills before the monster dies (by design since round 3).
- First person on (`view=fp`, 300 s, first person 73 % of the samples): peak 128 calls / 465k triangles; no errors.
- Scripted first-time player (`kidsim`, seeds 1-3, 240 s): TEAM UP full 27.6 / 25.5 / 26.3 s, GRAND TITAN 56.7 / 54.6 /
  55.3 s, titan stints 59 / 65 / 44 s.
- `cast=mil` bot (300 s, round 4's mil_eval.js): call 43.8, build 47.3, CHIMERA 59.3, first kill 69.7, wave 5, 8 kills,
  no console errors. Not proven identical to before: another session changes the military game.
- `npx tsc --noEmit` 0; `vite build --config vite.pages.config.ts` ok.
- Stills (looked at): first person `stills/F-<ROBOT>-sheet.png` (idle, combo, POWER), `F-chim-sheet.png` (whip, grab,
  claw), `F-titan-sheet.png` (combo, spin kick, flight, dive); third vs first person `cmp-robot.png`, `cmp-chim.png`,
  `cmp-titan.png`. Scripts: `fprobots.sh`, `fpbig.sh`, `hud.sh`, `hudx.sh`.

### Third vs first person, for a child (judged from the stills, nobody has played it)
- Robots: third person reads better. First person shows the fist landing big, but the child loses their own robot
  (its colour, its pose, where it is), the monster fills the frame at punch range, and the ground warning rings are
  under the view. Kept as an option.
- CHIMERA: third person reads better; in first person the whip and the grab pull out to an over-the-head view anyway,
  and the claw hold is a 40 % pull-out. The idle first-person view is mostly monster.
- Grand Titan: first person reads at least as well and maybe better: the chase camera is 50 m back and the monster is
  small behind the giant, while first person shows the shield, the crane claw and the monster big; the spin kick and
  the dive pull out and read well.

### Still wrong / not done
- No human, let alone a child, has played any of it; no pad was used (the pad View button is untested on hardware).
- Phoenix's rising spin and Kitsune's tail fan can still fill the first-person frame for a moment (its wings / tails sweep
  past the lens without moving the head far enough to trigger the pull-out); Aspidochelone's shoulder pads fill the
  lower third.
- Kitsune and Phoenix have no JUMP button on the HUD (Space / A works; the start sheet lists it).
- CHIMERA feet still slide in a hard circle (0.25 m a tick at worst).
- Late waves (2-3 monsters) give the titan the longer stints (77 s); a lone monster as the titan takes 10-35 s.
- The robots' blaster share counts the AI squad too (RF_STATS has no player-only split).

### Coordinator repro (round 5 integrator, after the above): CHIMERA drawn with the old kit and never finishing wave 1
- Cause: a load race, not a military hunk. `__play.advance` in a synchronous loop from a cold start never yields, so no
  model ever loaded; the TEAM UP came at about 1 s of wall time, before `chimera-teen.glb` was adopted. CHIMERA was the
  code-built kit (dark body, flat purple plate, old fan) with no teen moves (`chimera.moves` undefined): the main button
  said WHIP but nothing ran, no damage, and the beast walked into the monster (the keep-out measured 16 m to the
  monster's CENTRE). A human on a slow connection could hit the same thing.
- Fixes (TEEN): play starts only once the machines, the teen CHIMERA and the Grand Titan are loaded (`teenLoaded` in
  game/index.ts; `INFO.kidLoading`; the start card reads "Loading..."), and TEAM UP is also refused before that (goto paths
  skip the start card). The Ridgeback keeps CHIMERA 16 m off its SPINE segment (+-12 m along its yaw), not its centre
  (`ember/index.ts keepOffChimera`, TEEN branch; the mil branch unchanged).
- The repro exactly as sent now stays on the start card for its 300 s (the loop never lets the models load). With one
  `await` for the models first, then the same loop: 24 s fight, 49 s CHIMERA with the first kill, 299 s wave 6, 8 kills,
  goal and core moving all the way (`.work/round5/integrate/repro-300.txt`); CHIMERA root to the monster's spine at least
  14.2 m (sampled every 0.5 s). Still `stills/repro-chim-mid2.png`: the teen model clawing the monster. Regression: cold
  teen bot 600 s wave 11, 27 kills, no console errors; `cast=mil` bot identical to the run before the fix.

## Standing-form brawling and first person, military (R22, R23) (brawl owner, 30 Nov; `cast=mil` only, the teen cast untouched by this section)
Ruling: play-round2.md R22 (hand to hand first; first person) and R23 (nobody plays alike), for the five military STANDING
FORMS (CHIMERA and TITAN are other pieces). Code: `src/play/game/milbrawl.ts` (the controller; built only when `!TEEN`,
`brawl` in game/index.ts), `src/play/machines/milstyles.ts` (every number and key track per machine, the first-person eye
`MIL_EYE`, the guard stance). Reused from the teen robot fighting: the `Move` / `Hit` model of `machines/styles.ts` (hits
at u, chainAt buffering, lunge assist, fwd drives, hops, Phoenix's dive, invulnerable windows, armour), its melee contact
through the weapons module's `claw` (and `crusher` for the clamps), its stagger gap per monster, and its key-track idea
(driven here through `machines.robotAnim` onto the military rig's Pose channels: `formAnim` kind 3, machines/index.ts
`poseForm`); the teen first-person view `fxcam/fpview.ts` (now also for `cast=mil`, `MIL_SPEC`). The military mobility
(R19 mil: faces the sight, strafes, its dash) is unchanged.
- Keys, standing (both layouts on the start / pause sheet, `ui/prompts.ts`):
  | slot | keys + mouse | pad | what |
  | --- | --- | --- | --- |
  | LIGHT | left button (J) | RT | a body in reach (in front, within the first light hit's reach + lunge + 4 m): the 3-hit chain, mash or hold; out of reach the same button fires the standing form's gun (Phoenix: hold to charge the lance) |
  | HEAVY | right button (K) | LT | the heavy; pressed during a light hit it comes off that hit |
  | SIGNATURE | F | X | the launcher or grab, on its own refill |
  | BLOCK | Shift (hold) | B | front arc, damage x k; raised within `perfect` s before the hit = no damage (Aspidochelone: and a counter bash); walks at 35 % |
  | DASH | X (or Space + a direction) | D-pad down | the R19 dash; LIGHT during it or within 0.3 s after = the DASH ATTACK; a DASH cancels a move's recovery |
  | VIEW | C | View / Back (button 8) | first person on / off while standing (C still steps the chase distance in a vehicle); remembered in localStorage `snap-titans.view.mil`; URL `view=fp` / `view=tp` |
  The old R13 single melee on special (`MELEE[id]` hits) is no longer used in `cast=mil`; its guns (`MELEE[id].alt`) stay.
- Moves (dmg = raw hit damage; reach = from the chest to the Ember's body surface; s = whole move; chain = seconds per
  3-hit set when held, chaining at each chainAt; dps = chain damage / chain time):
  | machine | LIGHT chain (dmg, s, chainAt) | chain s / dmg / dps, reach | HEAVY | SIGNATURE (refill) | DASH ATTACK | BLOCK arc, k, perfect | gun dps (all hit) |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | Kitsune (fast kicks, tail flicks) | claw jab 16 (0.24, 0.45), snap kick 16 (0.26, 0.45), flying kick 26 + stagger 0.6 (0.42, hop 7) | 0.65 s / 58 / 90, 11-12 m | axe kick 46, stagger 1.0 (0.62 s) | tail flick: the nine tails flick over the shoulders, 30 + knock-down (toss 7 m) (0.75 s, 5 s) | dash kick 30 (24 m/s, invulnerable) | 70 deg, x0.35, 0.2 s | tail shot 35 |
  | Behemoth (slow grabs, headbutt, blade slam) | hook R 34 (0.5, 0.7), hook L 34 (0.5, 0.7), headbutt 56 + stagger 0.8 (0.7, armour) | 1.4 s / 124 / 89, 11 m | blade slam 90 + shockwave r 14 (24), stagger 1.4 (1.1 s, armour) | grab + slam: clamp 20 (pin 1.2) then slam 70 + knock-down (1.6 s, 7 s, armour) | shoulder barge 36, shove 6 m | 80 deg, x0.25, 0.2 s | fist shotgun 47 (pellets 7 -> 3 in `cast=mil`, was 110) |
  | Ladon (hook whips, throws) | hook whip 20 (0.4, 0.55), boom jab 22 (0.42, 0.55), backhand whip 30 + shove 3 (0.55, 0.6) | 1.0 s / 72 / 72, 15-17 m | boom smash 56, stagger 1.0 (0.85 s, reach 16) | grab + throw: clamp 22 (pin 1.0) then throw 50 + knock-down (toss 12 m) (1.4 s, 6 s, reach 16-18) | hook lunge 30 (reach 14) | 70 deg, x0.3, 0.2 s | thrown block 18 |
  | Phoenix (aerial dives, rotor slashes) | rotor slash R 18 (0.3, 0.5), rotor slash L 18 (0.3, 0.5), spin slash 28 all round (0.45, 0.6) | 0.75 s / 64 / 85, 12-13 m | dive kick: jump, dive at the body, 48 + ring r 9 (12), stagger 0.8 (0.85 s); LIGHT in the air = air dive 40 | rising rotor: a spinning jump, 20 + 28 all round + knock-down (0.9 s, 5 s, invulnerable) | strafe slash 28 | 80 deg, x0.35, 0.2 s | lance 36 (charged) |
  | Aspidochelone (shield bashes, shell spin) | shell bash L 26 (0.42, 0.6), shell bash R 26 (0.42, 0.6), head ram 38 + stagger 0.6 (0.55, 0.6) | 1.05 s / 90 / 85, 11-12 m | shell spin: two turns, 30 + 40 all round, shove 5, stagger 1.0 (1.1 s, invulnerable 0.15-0.8) | shell slam: rears up, crashes down, 60 + ring r 12 (20) + knock-down (1.3 s, 6 s, armour) | shell slide 34, shove 5 (invulnerable) | 100 deg, x0.1, 0.35 s + counter bash 40, stagger 1.2 | mines 17 |
  Lunges stop 4.5 m from the body (teen: 3.2). Reactions on the Ember: a flinch on every hit (0.35 + dmg / 40), the head
  knocked by bashes / headbutts / hooks, plates levered by kicks / slams / dives, a stagger (`stun`; then 3.5 s before the
  next brawl stagger on that monster: it is opened, not locked; a stagger opens the core as before), a knock-down (`toss`:
  a short arc, lands toppled 1.4 s; its own 7 s gap per monster), shoves (`tow`). Armoured moves take hits x0.5;
  invulnerable windows take none.
- First person (R22): the existing view (`fxcam/fpview.ts`) for the five military standing forms; over the shoulder stays
  the default. The eye comes from `machines.cockpit` on the code-built head mesh (`MIL_EYE` in the chassis frame), the
  head pieces are hidden while the camera is in them (`cockpitHide`: the head detail mesh and head-role modules). While
  first person is on and nothing plays, the machine holds a guard stance (`fpGuard`: fists up in the lower frame).
  POLISHED ON KITSUNE: its eye sits above the head over the shoulder line (at the head's own eyes the forearms and
  pauldrons filled the frame as blue slabs 1-2 m from the lens; behind the shoulders the nine tails stood in front of the
  lens), FOV 80 deg, the eye follows lunges and leans (fMax 4.5 m, pull-out only past 3.5 m). The other four use the
  same code with first guesses for the eye (not looked at in first person).
- HUD (`ui/index.ts`, 8 key slots standing): the main button says what a press does now (`JAB + KICKS 1/3` in reach, `out
  of reach: tail sniper` outside), HEAVY / SIGNATURE (with its refill) / BLOCK / DASH (+ the dash attack's name) / VIEW /
  VEHICLE / SWITCH, each with this machine's own words (`MilStyle.btn`). Taught once in wave 1: the set the first time a
  body is in reach standing, the block on the first slam / sweep wind-up close by, first person after six moves.
- Bot (`game/bot.ts milBrawlBot`): stands up for an opening and, every other 30 s of game time, whenever a Ridgeback is up
  within 55 m; mashes LIGHT in reach (a press every 0.12 s), HEAVY off every second chain's third hit, SIGNATURE on its
  refill, DASH in from 18-30 m then the dash attack, BLOCK (or dash out, alternating every 7 s) a wind-up close by; the gun
  out of reach. AI squad (`aiStand`): in reach of the body it chains the light set, the heavy every other set, the
  signature every third attack; Aspidochelone and Behemoth block a wind-up close by.
- Start gate (R22 brief, step 5): `cast=mil` now waits for the models like the teen cast: play starts and the call is
  accepted only once `machines.modelsReady` (machines + CHIMERA's model) has settled (`INFO.loading`; the start card reads
  "Loading..."). Tests that loop `__play.advance` synchronously must `await __play.ctx.machines.modelsReady` first.
- Tests: `__gameInfo.brawl` {mode ('fists' | 'gun'), move, kind, step, sigCd, sigMax, block, btn, moves, lights, chains,
  heavies, sigs, dashAtks, airs, counters, hits, whiffs, whiffD (last 40 whiffs' nearest body m), flinches, staggers,
  knockdowns, blocks, blocked, perfect, slipped, dmgMelee, dmgGun (raw, standing machines), player {moves, hits, dmgMelee,
  dmgGun, by (per kind), fpTime, standTime}, by[id] {...}}; `window.__brawl` {S, MIL_STYLES, api}; `__fp` (shared with
  the teen view). Scripts in `.work/round2/brawl/`: `bot_mil.js` (300 s bot), `setup.js` + `func.js` (every machine's
  set as the player), `stills.sh` (stills in `stills/`).
- Measured 30 Nov (headless 960x540, `manual=1`, no console errors in any run):
  - Cold `cast=mil` bot, 300 s of loop (`bot-mil-final.txt`, final code): CHIMERA 58.0 s, first kill 69.2 s, wave 5, 9
    kills, 2 splits. Brawl: 92 moves (72 light, 24 full chains, 14 heavy, 5 signature, 1 dash attack), 87 hits, 7 whiffs,
    3 staggers, 2 knock-downs, 0 blocks this run; raw damage from standing machines melee 1738 : gun 260 (player 1296 :
    143, 90 %); the player stood 31 s (CHIMERA is called at about 42 s). Peak 208 draw calls / 564k triangles (shadow
    pass included; standing: 208 / 524k).
  - `nochimera=1` bot, 258 s (`bot-mil-nochimera.txt`, before the knock-down got its own gap): the player stood 210 s: 506 moves (393 light, 71 heavy, 33
    signature, 9 dash attacks), 444 hits / 62 whiffs, 24 staggers, 8 knock-downs, 21 blocks (6 perfect); melee 9300 :
    gun 1079 (90 % hand to hand); wave 2, 1 kill (the squad alone rarely opens the core). Peak 211 calls / 526k.
  - Every machine as the player (`func.txt`): chain 3/3, heavy and signature (a knock-down each) on all five; the scripted
    dash attack landed on all five in the pass before the knock-down fix, on Ladon only in the final pass (the knock-down
    had thrown the monster out of the scripted 16 m dash, and the press fired the gun instead).
  - Teen bot 300 s (round 5 integrator's `bot10.js`, `bot-teen-300.txt`): wave 6, 11 kills, 3 titan calls, robots 91 %
    melee, `__brawl` undefined, 5 HUD key slots. Every change is behind `!TEEN` / `brawl`; not compared against a run
    from before this change (no baseline kept).
  - `npx tsc --noEmit` 0; `npx vite build` ok.
- Stills (`.work/round2/brawl/stills/s4-*`, looked at): `kit-sig`, `beh-sig`, `lad-sig`, `phx-sig`, `asp-sig` (pinned
  side three-quarter, just before or at the signature's hit), `kit-jab-tp`, `kit-fp-idle` (guard), `kit-fp-jab` (mid
  jab, the claw fist reaching), `kit-fp-jab-hit`, `kit-fp-axe`, `kit-fp-flick`.
- Not done / wrong: no human has played it, no pad was used. The AI Behemoth and Ladon almost never brawl (their trench
  dig and tow jobs keep them in the vehicle; 0 moves in both bot runs); the AI Phoenix and Aspidochelone brawl a little
  (8-12 moves a run). At melee range the monster fills the first-person frame and its glowing wound discs and the hit
  sparks (3-5 m from the lens) cover the middle of it; the axe kick's leg is below the first-person frame (only the arms
  show). In third person the white hit rings / glints cover the pose at the moment of impact. The standing forms are
  rigid pieces (no elbows / knees), so punches are straight-arm swings and kicks straight-leg swings. The other four
  machines' first-person eyes are untested guesses (Aspidochelone's is on its head 7.7 m forward of its body).
  Whiffs: about 1 in 4 bot presses (the monster walks or dives away mid-chain; a held chain keeps swinging).

## Standing-form consistency pass (military) (consistency owner, 29 Nov; `cast=mil` only, the teen cast untouched by this section)
Owner, playing Strike Force: "Military mode standing characters still not consistent." The five standing forms keep
their own move sets (R23) but now play, read and frame by ONE rule set. Audit, stills, contact sheets and scripts:
`.work/round2/consist/` (`audit.md` the table, `stills.sh` / `shotlib.js` the stills, `sheet.mjs` the contact sheets
`stills/sheet-<state>.png`, `audit.js` / `motion.js` / `bot_mil.js` the numbers).
- Rules shared by all five (`machines/milstyles.ts` `shared()`, applied after the per-machine tables):
  - buttons as before (LIGHT in reach = the chain, out of reach = the gun; the switch is the first light hit's reach
    + its lunge + 4 m for everyone); light reach 12 m from the chest on all five (Ladon 13-14 m: the crane arm; was 15-18 m;
    its light hits 24 / 24 / 32 for the shorter reach); dash attacks reach 12 m;
  - signature refill 6 s on all five (was 5-7 s); signature damage 56-70 (Kitsune 30 -> 56, Behemoth 90 -> 70, Phoenix 48 -> 60,
    Ladon 72 -> 66); Behemoth's blade slam 90 -> 80;
  - armour (hits x0.5) on every heavy and every signature, never on a light strike (Behemoth's headbutt lost it); the dash
    attack is invulnerable while it drives, at 22 m/s, never armoured; no other invulnerable windows (Phoenix's rising
    rotor and the shell spin are armoured now);
  - block: front 80 deg, x0.3; raised within 0.25 s before the hit = no damage AND a counter for every machine (its own
    first light strike, 40 + stagger 1.2; Aspidochelone keeps its counter bash). Was: Aspidochelone only, arcs 70-100 deg, x0.1-0.35;
  - key-track body lunge `dz` capped at 1.2 m (the lunge assist moves the machine; dz up to 2.8 m slid the body off its feet and
    snapped back at the end of the move: the Aspidochelone "position jump");
  - stand-up / back to vehicle 0.98 s on all five (unchanged, measured); taking a hit with no move playing: the same 0.32 s flinch
    (body back, head down, elbows / knees bend) on all five (there was no reaction at all).
- Elbows and knees (all five): `machines/forms.ts` `LowRole` (`foreL / foreR / shinL / shinR`), `Joint` (`at`, parent, axis,
  sign), `FORMS[id].joints`, Pose channels `el / er` (elbow; Phoenix: outer-wing flap about mid span; Aspidochelone: hind
  knees) and `kl / kr` (knees). The lower segment bends about its joint, then rides its parent limb (`machines/index.ts`
  `roleXf`). The standing detail (`standkit.ts`) is split per segment; Kitsune's bogies and Behemoth's tracks sit on the
  shin and their far half (the thigh) is counter-bent by the knee channel. `MIL_REST` = the stance bend (elbows 26-30,
  knees 8-12). `articulate()` writes the channels for every move from its hits: the striking limb chambered (80-85)
  before the hit, straight at it (6), half bent after (35); the other arm in guard (40); supporting knees bend with a crouch;
  Phoenix's outer wings dip on the wind-up and fling up through the cut. Walk: the swinging leg lifts its foot (knee 30).
- Legs: `FORMS[id].ground` (Aspidochelone: all four legs, the hind pair included, stand on the ground and never ride the
  shell); a body turn past 45 deg (spins) carries the legs along (it used to spin the torso on planted legs). Stride:
  `MIL_SWING` (Kitsune 22, Behemoth 18, Ladon 18, Phoenix 24, Aspidochelone 16 deg) and `FORMS[id].legLen`: the walk phase runs
  at pi v / (2 L sin(swing)), so a half cycle sweeps the foot back the distance the body walks (game/index.ts formTick).
- Colour: the standing detail uses the machine's BASE armour (olive / grey) on its plates and the machine's colour only on stripes
  and markings (chest chevron or belt, shin and thigh stripes, brow, fist bands, shell rim); the re-seated vehicle modules get a muted
  second colour attribute while the machine stands (`milMute` in machines/index.ts: saturated paint -> BASE; glow and hazard yellow
  kept; swapped back in the vehicle seats, so the combine and CHIMERA keep their paint).
- Third-person camera (`fxcam/cam.ts`, `MIL_STAND_SIZE` / `MIL_STAND_H`): one rule from each form's measured size: orbit
  distance 1.85 x size, orbit centre at half its height, shoulder offset 0.42 x size, the orbit never steeper than 0.5 rad
  down while standing. (Was the vehicle chase x a per-machine factor: Phoenix 28.5 m, Aspidochelone's head cut off.)
- First person (`MIL_EYE`, `MIL_FP_HIDE_HEAD` in milstyles.ts, `milSpec` in fxcam/fpview.ts): the eye rides the BODY mesh
  (leans and lunges with the chest, never swings with the head's look) above and just behind the striking limbs; fov 80 and
  the same follow / pull-out for all five; the head is hidden only where the eye sits over it (Kitsune, Behemoth, Ladon);
  Phoenix looks over its back (both wings in the lower frame), Aspidochelone from its neck over its own head and beak.
  Guards (`fpGuard`) re-tuned so the fists sit in the lower frame.
- Hit effects (milbrawl.ts `fxScale`, fxcam/index.ts `ember.stagger`): a brawl hit's contact effects (sparks, glint, ring,
  chips, wound, shake) at 0.42 of their size in third person, 0.22 in first person (was 1-2: a white-out of the frame); the
  extra finisher ring 2.2 x big, no glint, none in first person; a stagger landed while the player stands draws no screen
  flash and a 0.3 size ring. Block flash 2.5 / ring 4 (was 7 / 7).
- AI (`game/index.ts` aiForm / aiStand, `MIL_AI_NEAR` 55 m): a Ridgeback up within 30 m is fought even by Behemoth on the
  trench, Ladon on a tow (it lets go) and during the LINK 80 % gathering; a brawl turn: a machine that has not stood for 20 s
  takes 15 s off its job when a Ridgeback is up within 55 m; it attacks once its chest is within 14 m of the body.
- Measured 29 Nov (headless 960x540, `manual=1`): see `.work/round2/consist/audit.md` (before / after per machine). Bot
  `cast=mil` (`bot-after.txt`, 210 s game time, CHIMERA at 57 s): AI moves Behemoth 22, Ladon 42, Phoenix 70,
  Aspidochelone 33 (before 0 / 0 / 12 / 7); peak 278 draw calls / 546k triangles. `nochimera=1` (`bot-after-nochim.txt`,
  181 s): Behemoth 53, Ladon 168, Phoenix 153, Aspidochelone 48 moves (before 0 / 0 / 12 / 7), hand-to-hand share of damage
  85-99 % per machine; peak 286 calls / 533k (was 208 / 529k: the four lower-limb meshes per machine; they cast no shadow).
- Not done / still wrong: feet are not planted (no foot IK; on the crude planted-foot measure the stance foot still moves
  at 80-136 % of the walk speed, it no longer dips through the ground); the monster's own glowing wound discs and core glow
  (ember side) still cover the middle of the frame at melee range; Behemoth's fists are only partly in the first-person
  frame at idle (13 % of the forearm on screen; 47 % mid punch); the AI brawl counts still differ about 3x between machines.

## Military standing-form models (standing models owner, 29 Nov; `cast=mil` only, the teen cast untouched by this section)
Owner, after the consistency pass: the standing characters were "still not consistent", then "Build real models". The five
military standing forms (V in the vehicle phase, `form=stand`) are now drawn with real models made from segmented
Tripo meshes instead of the code-built modules + standkit pieces (those stay in the code as the fallback).
- Files: `public/assets/play/mil/<m>-stand.glb` + `<m>-stand.json` (m = kitsune, behemoth, ladon, phoenix,
  aspidochelone). Script: `tools/blender/mil_stand_model.py -- <m> prep|build|ident` (prep: node meshopt decode of
  `art/concept/mythic/models/<m>/stand/<m>-stand-parts-meshopt.glb`, import, first decimation, `.work/round2/standmodels/<m>/prep.blend`,
  heavy: run alone; ident: part-coloured and per-part renders + `ident.json` to fill the PART table; build: face-by-face
  splits, frame, groups, pivots, decimation, one 2048 atlas, export). One Blender at a time. Source pictures:
  `art/concept/mythic/battle/<m>-stand-mil-v1.png`.
- Frame as the TITAN model: metres, +y up, +z forward, +x its own left, soles on y = 0, scaled to the code-built form's
  height (`MIL_STAND_H` in fxcam/cam.ts: 11.8 / 11 / 12 / 9 / 9.7 m), so the camera rule, reach and hit volumes are
  unchanged. Node tree, origin at each joint: pelvis > torso > head, armX_upper > armX_fore; pelvis > legX_upper >
  legX_lower; extras: Kitsune `tail` (8 launcher tails, on the pelvis), Ladon `boom` (torso), Phoenix `wingL` / `wingR`
  (torso) and `tail` (pelvis), Aspidochelone `shell` (torso); Behemoth's mortars are part of the torso.
- PART tables (`MACHINES` in the script; what Tripo fused and how it was split):
  | machine | parts | groups, tris, file | fused / split |
  | --- | --- | --- | --- |
  | Kitsune | 20 | 12, 29.1k, 2.42 MB | nothing across a joint; 8 tails (the picture's ninth did not come through) |
  | Behemoth | 16 | 11, 25.5k, 2.37 MB | head inside the torso part: split (centre strip above the cab line); side tracks split at the knee (upper on the thigh, lower on the shin) |
  | Ladon | 20 | 12, 27.7k, 2.55 MB | nothing across a joint; MIRRORED left / right (Tripo put the grab claw on the left arm; the moves grab with the right, whip the hook with the left); outrigger feet ride the shins |
  | Phoenix | 20 | 14, 30.2k, 2.44 MB | each arm one part: split across its long axis (PCA) at 48 % from the shoulder |
  | Aspidochelone | 29 | 12, 28.7k, 2.30 MB | right leg one part: split at the knee height of the left leg |
  Points (json, model frame): soleL / soleR, fistL / fistR, handL / handR, head, eye, muzzle, chest, fpEye, plus
  Kitsune `tailTips` (one per tail part), Behemoth `mortars` ([right, left] muzzles), Ladon `jaw` / `hook` / `boomTip`.
- Game: `src/play/machines/milrobot.ts` (loader + rig) and `!TEEN` hunks in `machines/index.ts` (`loadMils`, `milShow`,
  `milPose`, `milPoint`, muzzle / anchor / cockpit). The rig is driven by the SAME Pose channels poseForm computes for
  the code-built form (moves of milstyles.ts / milbrawl.ts, walk, idle, look, rest stance, flinch, block, guards):
  bp / by / br turn the torso about its waist (past 45 deg the whole model: spins), dy / dz move the pelvis, the legs
  reach back to the ground by two-bone IK (the target is where ll and the knee bend beyond the crouch's support bend put
  the foot, so planted feet stay put and kicks still swing out), arms al / alr + elbow el, head hp / hy, tail tp (Kitsune
  x2 up so the tail flick goes over the shoulders). Per-machine `TUNE` (A-pose arm correction), `MIL_GRADE` (atlas
  saturation / base: the Tripo atlases read grey-white under the game's light), `FP_HIDE`, `FP_EYE_AT`. Phoenix: both arms
  take the wing bar's al / alr (mirrored), el / er flap `wingL` / `wingR`. Material: one `ModelMaterial` per model, as
  TITAN, with the machine's glow / rim and no power-front seam light; forearms, tails and wings cast no shadow.
- Change (about 1 s, all five): the module tween for the first half, then at s 0.5 the model replaces the modules and
  standing detail under the existing 'swap' burst, unfolding from a crouch (scale 0.82 -> 1, knees bent, hunched, arms
  tucked); reverse on the way down.
- Weapons and points while the model stands: `unit.muzzle` = the model's muzzle (head); Kitsune's tail shots leave from
  the tail tips (`machines.milPoint`, game/index.ts `tailTip`); Behemoth's hidden mortar modules ride the model's mortar
  muzzles; Ladon's `jaw` / `hook` anchors are the claw / hook; first person (`machines.cockpit`) = json `fpEye` (over the
  head, riding the torso; Aspidochelone over its shell lip), facing the torso; hidden in first person: the head (+ Ladon's
  boom, Phoenix's wings).
- Fallbacks / flags: a model the build lacks is never requested (the folder's json sidecars, `import.meta.glob`); a
  missing or broken file keeps the code-built form for that machine (one console.info). URL `milstand=0` forces the
  code-built forms (also `blockout=1`). Tests: `__machines.stats.mil`, `__machines.life[id].mil`.
- Measured 29 Nov (headless 960x540, `manual=1`, 180 s bot `.work/round2/standmodels/bot_mil.js`, no console errors):
  `nochimera=1`: peak 201 draw calls / 558k triangles with the models (code-built forms, same script, `milstand=0`: 286 /
  533k); default run: peak 208 calls / 591k. Teen cast 60 s bot: no console errors, no mil model loaded.
- Stills / contact sheets: `.work/round2/standmodels/stills/sheet-m5-<ID>.png` (turnaround + idle, light, heavy,
  signature, block, walk, first person idle / punch, close idle / light), mid-change `change-0.4|0.6|0.8-row.png`.
- Not done / known wrong: no human has played it. The in-game look is khaki rather than the code-built olive (the grade
  is a compromise). Joints are rigid splits (shoulder pads sink into the torso on big raises, no deformation). Kitsune's
  hips are not quite symmetric (Tripo's mesh). Aspidochelone is now a biped (the picture) while its moves were written
  for a four-legged shell: its hind-leg channels swing its arms. The walk's stride still uses the code-built leg length
  (`FORMS[id].legLen`), the models' legs are longer, so the feet slide a little.

## TITAN, military (R21) (TITAN owner, 29 Nov; `cast=mil` only, the teen cast untouched by this section)
Ruling: play-round2.md R21 (with R22 / R23 as they apply to it). Code: `src/play/miltitan/` (`rig.ts` the rig on the real
model, `moves.ts` key poses, `bot.ts` the bot as TITAN, `hud.ts` the blaster row), `src/play/game/miltitan.ts` (the
controller: meter, call, transition, moves, flight, blasters, numbers in `MTR`, test object `MT_INFO`). Small `!TEEN` /
`mt?.` hooks in `game/index.ts` (built only when `!TEEN`: `mt`), `game/bot.ts`, `ui/index.ts`, `ui/prompts.ts` (start /
pause sheet rows), `fxcam/fpview.ts` (first person allowed for TITAN in `cast=mil`). Grand Titan files (`grandtitan/*`,
`game/titanfight.ts`, `game/titan.ts`, `ui/kid.ts`) are not edited.
- Model: `public/assets/play/titan-model.glb` + `titan-model.json` (29 m, 78,068 triangles, 15 meshes, 5.3 MB). The glTF
  node tree has the pivots at the node origins and identity rotations, so the rig turns the nodes themselves (15 draw
  calls, one shared cel `ModelMaterial`; two extra blur discs only while a rotor spins). Legs: two-bone IK per leg in its
  sagittal plane with the sole as the effector (the boots are part of the shins). The shield is set upright in the world
  every frame (its world turn = body yaw + torso yaw + arm yaw). The arm nodes ride out and up as they rise (sinking
  shoulders). Missing / broken file: `MT_INFO.present` false, no meter, no key, the game is as before.
- Ladder: as CHIMERA the TITAN meter fills (40 s of CHIMERA time; damage dealt adds up to half of it, 1600 for that half,
  so about 20 s at the soonest) and keeps its progress between calls. Full: `V` / pad L3 or D-pad up (refused during a
  paw pin). The call: a frozen-world transition (`mt.frozen`, `game.frozen`): CHIMERA rears up and glows (0.8 s), a
  white flash, five machine-colour rings and lights, TITAN rises from one knee to a hero pose and the name card "TITAN"
  (2.6 s; skip with Space / Enter / fire / V after 0.25 s). TITAN lasts its link charge (75 s) or until its armour
  (650) runs out, then splits back into the five (the game's split: "TITAN SPLITS" / "TITAN BROKEN"). `phase=titan` (or
  `__play.goto('titan')`) starts as TITAN as soon as the model is in, no transition.
- Keys (TITAN; both layouts on the start / pause sheet):
  | slot | keys + mouse | pad | what |
  | --- | --- | --- | --- |
  | LIGHT | left button / J | RT | a body in front within 26 m: the chain hook punch -> shield fist -> knee (mash or hold; a press after a hit's chainAt cuts into the next); ROTOR BLADES: saw swings forehand / backhand / overhead, HOLD on a body = grind; out of reach: the picked blaster |
  | HEAVY | right button / K | LT | the crane hammer (ground ring); ROTOR BLADES: overhead saw; in the air: DIVE KICK |
  | SPIN KICK | G or Enter | Y | MEGA SPIN DOUBLE KICK (2.5 s refill), also from a light hit |
  | GRAB | F | X | grab + throw with the crane hook (6 s refill) |
  | BLOCK | Shift (hold) | B | the shield across the front (80 deg, x0.2); raised under 0.3 s before the hit = PERFECT: no damage, the attacker staggers and a counter bash fires; LIGHT while blocking = SHIELD BASH; flying: sink |
  | JUMP / FLY | Space | A | jump; again in the air or held 0.25 s = flight on the rotor pack; flying: held = climb |
  | DASH | X | D-pad down | side-step / dash (0.3 s safe); LIGHT during it or 0.3 s after = shield-charge bash |
  | ROTOR BLADES | V | L3 / D-pad up | the rotor blade groups move onto the crane forearm as a saw and back (not in the air) |
  | BLASTER | Q / E | LB / RB | pick: rotary cannon, tail salvo, hook shot, mortar rain, shield beam |
  | VIEW | C | View / Back | first person on / off (TITAN's eye 2.6 m in front of and 1.4 m over its eyes) |
- Moves (raw damage before the core rules; hits go through the weapons module's `claw` contact, with a direct hit when
  the contact ray misses a body that is in reach; a lunge assist turns onto the body in front within 34 m and closes to
  6.5 m in about 0.2 s):
  | move | s | hit at | damage, reaction |
  | --- | --- | --- | --- |
  | hook punch / shield fist / knee | 0.42 / 0.42 / 0.56 | 0.17 / 0.17 / 0.24 | 40 / 42 / 62 + stagger 0.6, shove 3 (chain about 144 in 1.4 s, about 100 a second) |
  | hammer (HEAVY) | 0.95 | 0.55 | 110 + stagger 1.2; ring r 12: 40 to the others, Scuttlers die |
  | grab + throw | 1.45 | clamp 0.3, throw 1.08 | 30, then 95 + knock-down (tossed 22 m) |
  | shield bash / counter bash | 0.6 | 0.22 | 70 + stagger 0.8, shove 6 / 120 + stagger 1.4 |
  | MEGA SPIN DOUBLE KICK | 1.3 | 0.45, 0.86 | a hop and two turns; 70 + stagger 0.5, then 130 + knock-down (tossed 20 m), hit-stop 7, a gold ring, a short flash, radial blur, camera shake, a trail off the kicking foot |
  | saw swing / overhead saw | 0.4 / 0.55 | 0.14 + 0.2 / 0.3 | 26 per cut / 60 + stagger 0.8 (sparks, trail) |
  | grind (LIGHT held on a body, ROTOR BLADES) | held | every 0.1 s | 9 (90 a second), sparks, a rasp every 0.3 s |
  | DIVE KICK (HEAVY in the air) | to impact | landing | at the focus within 90 m (else the sight) at 62 m/s: 140 + stagger 1.2, ring r 12: 50 |
  Reactions: a flinch on every hit, a stagger (3.5 s gap per monster) and a knock-down (7 s gap), as the mil brawl.
- Blasters (out of reach; each with its own sight via `aim`):
  | blaster | weapon kind / sight | from | numbers | raw dps |
  | --- | --- | --- | --- | --- |
  | rotary cannon (hold) | `gunpod` / cross | `cannonMuzzle` on the left fist | 5 every 0.1 s; 4 s of fire overheats it for 2 s | 50 |
  | tail salvo | `salvo` / lock box | the nine tubes (eight fan tips + the middle) | 9 x 15, homing with 3+ locks, 7 s | 19 |
  | hook shot | `hook` / line | `hookTip` (crane hook) on its cable | 25; a Ridgeback is yanked off balance (stagger 1.4, pulled 10 m, head knocked, plate lifted); Scuttlers within 9 m of the aim point are reeled to the feet; 4 s | - |
  | mortar rain | `mortar` / ring + arc | the two engine pods by the rotor hubs | 6 shells round the aim point (9 m), 22 each, 4 s | 33 |
  | shield beam (hold) | `lance` / cross | the shield face | 7 every 0.15 s, 3 s then 3 s to recharge | 47 |
- Mobility (R19 feel, `MTR`): 16 m/s, from rest to top in about 0.25 s (70 m/s^2), stops in about 0.2 s, faces the sight at
  7 rad/s (strafe x0.9, back-step x0.8, blocking x0.35); dash 38 m/s for 0.28 s (0.9 s refill); jump 21 m/s (about 5 m);
  flight 28 m/s, climb 13, sink 15, ceiling 45 m, 10 s of fuel (refills on the ground in about 4.5 s), high (12 m+)
  the monsters' hits do 0.4. Gait (`GAIT` in rig.ts): walk -> run blend, stride 5.6 -> 7.2 m, nearly straight knees.
- HUD (mil, `ui/index.ts` + `miltitan/hud.ts`): as CHIMERA a key slot "TITAN 63%" / "TITAN READY" on V; as TITAN eight
  key slots that say what a press does now (punch step, saw, gun name, DIVE KICK in the air, refills), the blaster row
  (picked raised, cooldowns, cannon heat, beam charge), "FISTS / OUT OF REACH: GUN / FLYING · ROTOR BLADES · BLOCK"
  above it, the panel shows armour, fuel and link charge, the objective and hint lines say the keys. One-time lessons
  on the first call, the first rotor stance and the first flight.
- Tests: `__gameInfo.mtitan` (= `MT_INFO`: present, on, cut, meter, calls, starts, hp, charge, fightT, kills, weapon,
  mode ('fists' | 'gun'), reachD, fuel, flying, air, rotor, block, act, step, cds, heat, moves{}, hits{}, kicks, kick1Hits,
  kick2Hits, launches, flights, flightT, dives, diveHits, dashes, dodges, jumps, rotorToggles, sawHits, grindTicks,
  blocks, blocked, perfect, counters, grabs, throws, shots{cannon, salvo, hook, mortar, beam}, hookYanks,
  scuttlersPulled, staggers, knockdowns, whiffs, splits, broken, skips, cutLen, dmgMelee, dmgBlaster, tris, meshes,
  bytes); `window.__mtitan` {rig, MTR, I, S, fill(), start()}. URL `botnotitan=1` keeps the mil bot as CHIMERA. Scripts
  and stills: `.work/round2/titan-game/` (`smoke.js`, `bot_mil.js` + `botrun.sh`, `budget.js`, `setup.js` +
  `stills.sh`, `stills/`).
- Measured 29 Nov (headless 960x540, `manual=1`, no console errors in any run):
  - Cold `cast=mil` bot from the start card, 300 s of loop (`bot-mil-3.txt`): CHIMERA 58.0 s, TITAN 80.1 s (22 s after
    CHIMERA, a breaker strike in between), back into the five at 155.4 s (link spent, armour 539 / 650), TITAN again at
    205.6 s; wave 3, 3 kills (1 as TITAN), 153 s as TITAN. As TITAN: 31 hook punches, 26 shield fists, 25 knees, 14
    spin kicks (13 first-kick hits, 13 launches), 9 grabs / 9 throws, 6 dash bashes, 4 flights (7.7 s flying), 4 dive
    kicks (4 hits), 7 dashes (1 hit dodged), 4 jumps, 10 rotor toggles, 8 saw hits, 78 grind ticks, 9 blocks (3 hits
    blocked, 0 perfect), shots cannon 34 / salvo 4 / hook 3 (2 yanks) / mortar 4 / beam 22; 13 staggers, 13 knock-downs,
    6 whiffs; raw damage melee 6444 : blaster 507 (93 % hand to hand).
  - Budget: TITAN out with three Ridgebacks up (`budget.js`, phase=titan, the two free slots spawned, 40 s of bot): peak
    203 draw calls / 495k triangles (shadow pass included). Main-pass tally at that peak: level 120k, TITAN 78k, Ridgeback
    debris 48k, Ridgebacks 19k + 7k + 7k, fx 12k; the five machines and CHIMERA are not drawn. The cold bot run: 177 /
    519k while TITAN was out (two Ridgebacks), 222 / 525k over the whole run. TITAN casts its shadow with the full mesh
    (the shadow LOD in machines/lod.ts is TEEN-only).
  - Teen bot 150 s (`play.html?manual=1`): boots and plays (wave 3, 4 kills, 3 cutscenes, a Grand Titan call),
    `__mtitan` undefined, `__gameInfo.mtitan.present` false. Not compared against a run from before this change.
  - `npx tsc --noEmit` 0; `npx vite build --config vite.pages.config.ts` ok.
- Stills (`.work/round2/titan-game/stills/s3-*`, looked at): `stand-front`, `stand-side`, `stand-play`, `kick1`, `kick2`,
  `kick2-play`, `saw-on`, `saw-swing`, `saw-play`, `saw-grind`, `fly`, `fly-play`, `dive`, `bash`, `bash-hit`, `w-cannon`,
  `w-salvo`, `w-hook`, `w-mortar`, `w-beam`, `fp`; contact sheets `sheet-s3a.png` (and the earlier rounds s1 / s2).
- Not done / wrong: no human has played it, no pad was used. The kick frames are washed out by the hit glints, the flash
  and the radial blur at the moment of the second kick, and the kicking leg is hard to read from the chase camera (the
  Ridgeback is in front of it); the boots tilt with the shins (no ankle in the model) and the planted feet were not
  measured for sliding; the arms are rigid pieces (the crane forearm is 14 m long: punches are pitch swings of the whole
  arm); no voxel clash check of the new poses (the shoulders, the shield and the saw were only looked at in stills); the
  saw's blur disc is a flat gold ring; the hook's head does not leave the crane arm (a separate projectile on the cable);
  the mortar shells come from the rotor hubs' engine pods; the bot never landed a perfect block; the first-person eye is
  only checked in one still (the left arm and shield are out of frame).

## Round 6: Sunny Canyon stage (canyon owner, round 6; TEEN only, `cast=mil` untouched)
- What: a second teen stage, a red-rock desert quarry canyon in bright daylight. Selected by `?stage=canyon`
  (`cast.ts STAGE`; teen only, anything else plays the harbour; `cast=mil` always plays its night quarter).
- Kept the same: the play footprint and every rule the game reads through `LevelLike`. Inside the 215 m square the
  heights are the harbour's (groundY, trench ring, deck, build site circle, rail yard, wagons, roads, start); every
  harbour steering solid is still there (the town blocks become layered rock buttes in the same footprints, the port
  trucks become dump trucks with the same solids). `src/play/game/*` needed no change. The harbour (`stage` absent) and
  `cast=mil` stills match the ones from before the change (`.work/round6/canyon/shots/before-*` vs `after-*`).
- New file `level/canyon.ts`: rock buttes (stacked low-poly prisms in strata colours, flat pale caps, the odd hoodoo),
  far mesas on the plateau (no shadow pass), a rock arch (x 128, z 168), a plank bridge between two rock pillars
  (x -186, z -12..46), a quarry conveyor with a crusher house and an ore heap (x 168..204, z 96..136), three
  excavators, ore heaps, an oasis pond with five palms under a waterfall (x 222, z -40; outside the arena clamp),
  instanced cacti / boulders (big ones are solids) / scrub, riverbed pebbles, tyre tracks (no depth write, so the ink
  outline never traces them), the pond / waterfall / foam animation (`buildCanyonWater`).
  New solids keep 18 m off the monster spawn spots (`SPAWNS` copied from game/index.ts) and out of the build site.
- `terrain.ts` (behind `CANYON`): outside the 215 m square the ground climbs as terraced red-rock walls to a plateau
  44..70 m up (a pass where the south road leaves, a basin for the pond); a ground shader paints wavy strata bands
  (`ROCK`, 4.5 m) on every steep face; sand / packed-dirt road / dry riverbed / oasis grass colours; warm trench ring.
  `sky.ts buildDaySky` takes an optional look (sun, sky colours, cloud cover; the default is the harbour's sky).
  `level/index.ts`: canyon sun (SE, about 38 degrees up), warm haze 0xe6d6c2 fog 280..1500 m, exposure 0.88, warm
  bounce in the hemisphere light and the environment floor.
- Budget, 5 minutes of bot fight from `goto('fight')` (headless 960x540, shadow pass included, same code for all
  three): canyon peak 141 draw calls / 478k triangles, harbour 136 / 464k, `cast=mil` 222 / 525k.
- Scripts and stills: `.work/round6/canyon/` (`stills.sh`, `close.sh`, `budget.sh`, `shots/`).
- Gaps: rock buttes repeat one recipe (stacked prisms); the waterfall is a scrolling ribbon (no spray); the ink outline
  draws faint scratches on the steep cliff grid; the riverbed is colour only; no human has played it; the start card
  text is unchanged.

## Round 6: monster kinds and boss (monsters owner, round 6; TEEN only, `cast=mil` always spawns the plain Ridgeback)
- What: three new monster kinds and a boss for the teen game, so waves feel different. Every kind is the SAME
  Ridgeback rig, model (`ridgeback.glb`) and code path (`ember/index.ts`): a kind is a parameter of a slot
  (`spawn(at, core, tune, kind)`), set by `applyKind`: one uniform root scale, a scale per rig part (body, head, tail,
  legs, ridge), a hide tint, its glow colour (cracks, slits, core, core light; the GLB's emissive map is greyed once by
  `model.ts grayEmissiveMap` and tinted), a few merged code-built extras per rig part (`ember/kinds.ts kindExtras`: one
  solid mesh and at most one glow mesh, which uses the slot's crack material so it breathes and drains with the glow)
  and its move set. Numbers: `ember/kinds.ts KINDS`. A Ridgeback keeps every number exactly as before.
- Kinds (sizes x the Ridgeback; core = the wave's core x hp):
  | kind | look | moves | numbers |
  | --- | --- | --- | --- |
  | Ridgeback | as before, orange | burrow, breach, ridge slam, tail sweep, slag throw | hp x1 |
  | Dasher | 60 %, lean, long legs, bone horns and fins, teal flank stripes, teal glow | never burrows (comes up where it spawns); runs in at 15 m/s, a quick claw swipe (ring 10 m at the machine, wind-up 0.6 s x tells, 16 dmg x wave damage), runs 48 m out, then rests 1.8 s panting with its core open; comes in pairs | hp x0.45 |
  | Stomper | 140 %, wide, purple-grey armour plates, spiked club tail, brow plate and short horns, purple glow | slow walker (3.6 m/s); GROUND POUND when a machine is within 26 m: rears up for 1.9 s x tells (about 2.8 s in the kid waves) over a 30 m ring on the ground, then a shockwave (32 dmg x wave damage); drive out of the ring or jump (flying / hopping machines are skipped); the core opens 5 s after every pound; club tail sweep as the Ridgeback's (scaled) | hp x1.5, pushes and drags x0.6 |
  | Spitter | 100 %, sand hide, a row of glowing yellow crystals on its back, a glowing throat sac and bone teeth | walks to keep 48..85 m from the nearest machine (or CHIMERA); every 3.2 s lobs 2 slow glowing blobs (wind-up 0.9 s x tells, 2.4 s flight on a high arc) that land EXACTLY on marked ground circles (9 m, shown from the wind-up until they land; one on the machine, one 13 m to the side; 14 dmg x wave damage); weak up close: its core stays open while a machine is within 26 m, and it does not spit then | hp x0.7 |
  | King Crag (boss) | 200 %, red, a crown of bone horns, armour plates, red crystals, club tail | walker; phase 1 (above 66 %): the Ridgeback's slam, sweep and throw (scaled x2); phase 2: + the ground pound (40 m ring); phase 3 (below 33 %): + blob volleys of 3 and a claw swipe; at each phase change it roars (core open 2.5 s) and the banner says "KING CRAG IS ANGRY!" | core = wave-1 core x 7 |
- Everything scales with the kind: weapon hit box and core sphere ride the scaled body frame (`weapons/target.ts`:
  `closest()` answers world metres via the new optional `scale`), slam / sweep / breach radii, CHIMERA pin and
  keep-off distances, separation and spread between monsters, the AI's steering length, the breach rise, wrecks.
  Walkers fight CHIMERA where they stand (no burrow flank); pin, hold, grapple, drag, toss, topple, stun all work on
  them (their wind-up is cancelled). Attack wind-ups report as the Ridgeback's (`windup`: pound = 'slam', swipe =
  'sweep', spit = 'throw') so the AI, the bot and the kid HUD warnings work unchanged. New event `ember.spit`
  (the game applies it as area damage; fxcam draws a splash); `ember.tell` takes an optional `radius` for the ring.
- Teen wave table (`game/rules.ts kidKinds`; speed, tells, damage and core from `kidWave` as before):
  | wave | kinds (spawn order) | at once |
  | --- | --- | --- |
  | 1 | Ridgeback (the lesson) | 1 |
  | 2 | Dasher, Dasher | 2 |
  | 3 | Stomper | 1 |
  | 4 | Spitter, Ridgeback | 2 |
  | 5 | Dasher, Dasher, Stomper | 2 |
  | 6 | Spitter, Stomper, Ridgeback | 2 |
  | 7+ | four mixes in turn (4 to 6 monsters, all kinds) | up to 3 |
  The wave banner names them ("2 Dashers are coming!", "A Spitter and a Ridgeback are coming!") and adds the kind's
  tip the first time it comes ("Drive out of the ring when it stomps!"). The kid HUD's monster panel shows the kind's
  name (KING CRAG in the boss fight).
- Boss mode: `?mode=boss` (cast.ts `MODE`, teen only): the fight starts against King Crag alone ("BOSS FIGHT!"
  banner), the monster panel's health bar is its health; beating it ends the run with the win card ("YOU WON!",
  time, PLAY AGAIN = the big button restarts).
- Flags and test hooks: `kind=<ridgeback|dasher|stomper|spitter|boss>` forces every spawn (wave 1 included) to that
  kind (teen only). `window.__gameInfo`: `kinds` (live monsters' kinds), `waveKinds` (this wave's list),
  `spawnedKinds` (every spawn this run, in order), `forceKind`, `boss`, `bossPhase`. Each `EmberLike` has `kind`,
  `kindName`, `size`, `bossPhase`. The monster viewer `play-ember.html?day=1&kind=stomper` (`__view.set({ kind })`).
- Checked (headless bot runs, `.work/round6/monsters/`): teen 300 s bot (no flag) wave 6, 10 kills (before: wave 6, 8),
  every kind met in order; `kind=dasher` 120 s: 4 Dashers killed, 4 swipes wound up, hit by guns, robot claws and
  CHIMERA; `kind=stomper`: 3 killed, pounds wound up and landed (30-34 m ring); `kind=spitter`: 3 killed, 20 circles
  marked, 12 blobs landed (6 damage taken in all: easy to dodge); `mode=boss`: King Crag beaten in 81 s by the bot
  (phases 66 % / 33 % reached, pound and swipe landed), the win card shows. `cast=mil` 120 s bot is identical with and
  without these changes (first kill 77 s, wave 3 at 110 s, peak 235 calls / 513k triangles; the shift from the round's
  earlier baseline of 78 s / 209 calls came from other owners' concurrent changes, measured on a copy without ours).
  Peak frame: teen 300 s 137 draw calls / 406k triangles; boss 132 / 367k.
- Gaps: no human has played the kinds; extras are blocky code-built pieces (the Stomper's and King Crag's side armour
  reads as boxes); CHIMERA's claw holds keep a Stomper from starting pounds most of the time; the bot beats King Crag
  mostly as the Grand Titan, so its blob phase rarely shows; ground rings stay orange for every kind.

### Round 7: real monster models (TEEN only)
- Files: `public/assets/play/teen/monster-{dasher,stomper,spitter,boss}.glb` (+ a `.json` report each), made by
  `tools/blender/teen_monsters.py <kind|all> [probe|review]` from the Tripo models `art/concept/monsters/tripo/*`
  (node prep with `teen_vehicle_prep.mjs`, then Blender: orient, scale, decimate, fresh UV atlas, base colour baked to
  one 2048 JPEG, plus an emissive JPEG = the atlas masked to the kind's bright glow texels, cracks / core / eyes /
  crystals). Frame = the Ridgeback rig frame; the nose-to-tail length is the Ridgeback's 35 m x the kind's size.
  | kind | size (w x h x l, m) | triangles | file |
  | --- | --- | --- | --- |
  | Dasher | 9.9 x 14.7 x 21.0 | 15.9k | 1.69 MB |
  | Stomper | 25.9 x 28.5 x 49.0 | 15.9k | 1.35 MB |
  | Spitter | 20.1 x 24.0 x 35.0 | 15.9k | 1.75 MB |
  | King Crag | 36.8 x 40.2 x 70.1 | 15.9k | 1.90 MB |
- Game: `ember/kindModels.ts` loads the four in parallel at import (top-level await, TEEN only) and splits each by
  triangle centroid into the rig parts with per-kind regions and pivots (`ember/kinds.ts KIND_MODELS`, GLB metres).
  `applyKind` shows the kind's parts instead of the Ridgeback's (one mesh per rig part, the slot's hide material takes
  the model's texture and emissive map, glow driven white since the map has the kind's colour), moves the part pivots
  and the code-built core (petals, light) onto the model's chest glow, drops the slits, the code add-ons, the part
  scales and the Dasher's leg lift; fins / crystals / shell plates are the three ridge sections (they rise 35 % of the
  Ridgeback's lift). Wrecks keep the kind's own texture (`wreckMaterial(map)`). A missing or broken file: that kind
  silently keeps the round-6 look; `monsters=old` forces it. `cast=mil` and the plain Ridgeback are unchanged.
- Viewer: `play-ember.html?day=1&kind=<kind>`; `__view.set` also takes `phase` (walk cycle), `sweep` (0..1 lash) and
  `pound` (0..1 wind-up).
- Checked (`.work/round7/monsters/`): 90 s bot fight per `kind=` flag, each hit by guns, robot claws and CHIMERA and
  killed (Dasher 3, Stomper 2, Spitter 2, King Crag 1); teen 240 s `stage=canyon` wave 5, 9 kills (as before); `mode=boss`
  won; `cast=mil` 60 s smoke clean. Peak frame: teen 130 calls / 409k triangles, kinds 116-126 / 320-403k, boss mode
  123 / 323k, mil 238 / 543k.
- Rough: the split is by plane / box, so big leg swings or a lifted shell show small torn edges (most on the Stomper's
  shell and King Crag's crystals in the slam); the code core sits over the model's own painted core; no human has played it.
