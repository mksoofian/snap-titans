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
- CHIMERA: W/S walk, A/D turn, J cannons, K charge (the bite opens the core), Space brace, Enter breaker strike.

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

## URL flags
`wave=N` (horde: start at wave N), `nochimera=1` (the bot never calls CHIMERA; also `__gameInfo.noChimera = true`), `manual=1` (no rAF loop), `w`, `h`, `dpr`, `phase=<start|approach|fight|ready|build|chimera|win|lose>`, `bot=1`,
`seed=<text>`, `cam=wide` (one fixed three-quarter camera for the call and build), `blockout=1` (code-built machines).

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
