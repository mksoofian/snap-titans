# Snap Titans, level 1: "Rubble Slope" (the first playable level)

Owner's brief (23 Nov, evening): one playable level tonight, the best quality we can reach, no more decisions from the
owner. Every call below is settled. If something is not covered, pick the simplest thing that keeps the level playable
and write it in your report. Original IP only: no names, designs or sounds from any existing show, film, game or toy.

## The level in one paragraph
Night in the Saltmere old quarter. A Ridgeback (a 35 m burrowing Ember, 340 t) is under the rail yard. The player leads
five piloted military machines, one at a time, switching freely, while the other four follow simple orders. Vehicles
alone cannot crack its core. So: fight it to fill the LINK meter, dig a trench round the concrete deck with Behemoth,
call the five-machine combine CHIMERA on the deck (a 25 s build the player must sit through, with timing taps), then as (replaced: see Rulings of 28 Nov)
CHIMERA bait the Ridgeback into opening its core and land the linked breaker strike. First combine, first kill. Target
play time 5 to 8 minutes. It must be winnable by a first-time player who only reads the on-screen prompts.

## Frames, units, pages
- Metres, Y up, ground y = 0. Arena about 420 x 420 m centred on the origin. +Z is north.
- New page `game/play.html` and new code under `game/src/play/`. The old slice (`index.html`, `src/game`, `src/titan`,
  `src/machines`, `src/world`) and the sandbox (`src/sandbox`, `combine-sandbox.html`) must keep working untouched.
- Reused engine (import, do not copy): `src/fx` (createFx: particles, rings, arcs, post, bloom, ink), `src/camera`
  (createDirector: shots, shake, hit-stop), `src/audio` (createAudio: synth cues and beds), `src/gfx/build.ts`
  (PartBuilder: one merged vertex-coloured mesh per moving part), `src/gfx/materials.ts` (cel materials),
  `src/core/{ease,timeline,rng,input}.ts`. Read `ARCHITECTURE.md` and `docs/*.md` for their APIs.
- Machine data comes from the sandbox, read-only: `src/sandbox/data.ts` (PIECES sizes and masses, VEHICLES socket maps,
  COMBOS.CHIMERA_V2, MACHINES colours) and `src/sandbox/measure.ts` (placeForm, pieceBoxes). The five machine ids are
  `ASPIDOCHELONE`, `BEHEMOTH`, `LADON`, `PHOENIX`, `KITSUNE`; the 35 module instance keys look like `asp.gun#1`.
- Deterministic: no `Math.random()`, no wall clock in simulation or effects (`src/core/rng.ts`). Fixed step 1/60.
- Budget (Apple M1, 8 GB): whole frame under 300 draw calls and 600k triangles at 60 fps. Every moving part is ONE
  merged mesh. No per-frame allocations in update paths.

## Places
- Concrete deck (hard ground): 70 x 70 m slab centred on (0, 0, 0). The Ridgeback cannot dig under it.
- Trench: four segments just outside the deck edges (N, E, S, W), each dug in 4 s by Behemoth. Once all four are dug
  the Ridgeback cannot come up inside the ring; it is forced up at the trench line.
- Rail yard (soft ground, the bait): six wagons and a fuel tank around (70, 0, 45).
- Start: the five machines in an arrowhead at (0, 0, -170), facing +Z.
- Rubble slope: rises to the north from z = 95 (up to about 25 m at z = 200). Ruined blocks west and south as backdrop.
- Level API: `groundY(x, z)`, `isHard(x, z)` (deck or inside a completed trench ring), `clampToArena(pos)`.

## Machines (player drives one, 1 to 5 switches; the others follow in formation and fight by themselves)
| key | machine | speed | J (fire) | K (special, cooldown) |
| --- | --- | --- | --- | --- |
| 1 | KITSUNE, 6x6 fox scout, lead | 24 m/s | roof gun | nine-tail missile salvo (9 s). Passive: shows where the Ridgeback will surface |
| 2 | BEHEMOTH, twin-cab bulldozer | 9 m/s | stack mortars | dig the trench (hold near a trench marker), else blade ram |
| 3 | LADON, crane truck | 14 m/s | grab crusher, close range | fire the hook: anchors a surfaced Ridgeback so it stays up 5 s longer (12 s) |
| 4 | PHOENIX, helicopter (flies at 12 m) | 30 m/s | chin gun | repair drones: heals the nearest damaged machine, revives a disabled one to 50 (15 s) |
| 5 | ASPIDOCHELONE, submarine on a wheeled cradle | 10 m/s | bow cannon and drum launcher, heavy | raise the shell: allies within 20 m take half damage for 6 s (14 s) |
- Each machine has 100 HP. At 0 it is disabled (smoking, stopped) until Phoenix repairs it. Three disabled at once
  loses the level. The AI drives the four the player is not driving: follow in formation, shoot when in range, AI
  Behemoth digs the trench by itself (so the level can never stall), AI Phoenix repairs, AI Ladon hooks.
- LINK meter 0 to 1: fills with damage dealt (about 80 to 100 s of fighting). Full meter AND trench 4 of 4 unlocks the
  call: "Enter: call CHIMERA".

## The Ridgeback (Ember, class Brute; data in `art/concept/mythic/embers-spec.json`, id `ridgeback`)
- 35 m long, 12 m wide, 15 m high. Core 8 m up behind the head. Blind above ground, slow to turn.
- Cycle: BURROWED (moves underground toward a target at about 12 m/s; a line of tremors and a crack runs along the
  ground above it) → TELL (the ground bulges and glows for 1.6 s where it will come up) → BREACH (bursts up; throws and
  damages what is within 14 m, 35 damage; the core flares open for 4 s) → SURFACE (8 to 14 s: feeds on wagons, or lifts
  its spine plates for 1.4 s and RIDGE-SLAMS the nearest machine within 20 m for 30 damage; the slam also opens the
  core for 4 s) → DIVE (2 s) → repeat. Targets: the wagons, or the machine on soft ground that hurt it most.
- Heat 0 to 100 (HUD bar): damage raises it, being left alone cools it 2 per second. Hot means a faster cycle
  (burrow time from 8 s cold to 4 s hot). Heat never opens the core by itself.
- Vehicles can shoot the open core for double LINK, but only a linked breaker strike (CHIMERA) can crack it. While the
  core is open in the vehicle phase the HUD says "CORE OPEN: needs CHIMERA".
- Optional if time allows: a swarm of 8 to 12 Scuttlers (car-sized slag crawlers) harassing the squad in the vehicle
  phase; Kitsune's salvo clears them. One instanced mesh. Skip it rather than ship it half done.

## The combine (the star of the level)
- On Enter the five machines drive themselves to the build's start poses round the deck centre (up to 4 s), five (replaced: see Rulings of 28 Nov)
  consent keys turn on the HUD (2 s), then the build plays for about 25 s: the six beats CALL, CLUSTER, BURST, BUILD, (replaced: see Rulings of 28 Nov)
  LOCK, RISE, with the 35 modules moving along the sandbox planner's paths, a director camera, effects and sound on
  every dock, and five tap rings (one per build stage: a press within 0.15 s of the lock is a Perfect lock: brighter
  sound, extra sparks, +4% strike reach; a miss costs nothing). Hold Enter 1 s to skip. Then a name card: CHIMERA.
- The module paths are BAKED: `game/tools/bake_combine.mjs` runs the sandbox planner
  (`comboPacePlan('CHIMERA_V2', 'game')`, 20 to 60 s in node) and writes `game/public/assets/play/chimera-plan.bin` (replaced: see Rulings of 28 Nov)
  plus `chimera-plan.json` (keys, 30 samples per second of position + quaternion (+ knee angle) per key, beats, each
  key's lock time and stage). The page never runs the planner. Re-run the bake whenever `src/sandbox/data.ts` changes.
- While the build runs the Ridgeback dives at the build, is forced up at the trench line at about build second 12 and (replaced: see Rulings of 28 Nov)
  ridge-slams the berm: a big shake and dust, no damage. This is the "hold the line" moment.

## CHIMERA (the five as one four-legged beast, about 12 m high and 34 m long)
- The form is the sandbox socket map `COMBOS.CHIMERA_V2`: every module sits at its placement under one root. Animate
  by moving module groups: forelegs (`beh.track#0/#1` with knees, paws `kit.bogie#0/#1`), hind legs (`asp.cradle#0/#1`,
  feet `lad.stab#0/#1`), head (`kit.core`, `kit.mask`, jaw `lad.grab`, chin gun `phx.gun`, tusks `beh.horn#0/#1`), tail
  (`lad.boom`, `phx.tail`, nine-tail fan `kit.tail`), carapace (`asp.wing#0/#1`), guns (`asp.gun#0/#1`, `beh.mortar#0/#1`).
- Controls: W/S 9 m/s forward, 5 back; A/D turn 40 deg/s. J cannons and mortars (auto-aim, 2 shots a second). K charge
  (2.5 s at 20 m/s, 6 s cooldown): hitting the surfaced Ridgeback bites and pins it for 3 s and forces its core open
  for 4 s. Space brace (half damage, cannot be thrown). Integrity 300; at 0 the level is lost.
- BREAKER STRIKE: when the core is open and within 22 m of CHIMERA's head the HUD shows "ENTER: BREAKER STRIKE". Press
  it and CHIMERA lunges by itself, the five banks fire as one pulse (five notes, one chord), the core cracks and the
  Ridgeback crumbles to dead rock and scrap. Pressed at the wrong time: a short buzz and "Not yet".
- After the combine the Ridgeback's first breach comes within 8 to 12 s, near CHIMERA. Win within about 20 to 60 s.

## Win, lose, restart
- Win: slow-motion crumble, card "FIRST KILL", stats (time, Perfect locks, damage taken), "R: play again".
- Lose: three machines disabled at once, or CHIMERA integrity 0: card "The line broke", "R: retry" (restarts the phase).
- Keys: W A S D or arrows drive, J fire, K special, Space hop or brace, 1 to 5 switch, Enter call / strike, C camera,
  M mute, P or Esc pause (shows the controls), R restart.

## Look (the owner asked for the best quality we can reach)
- Grounded, mature, military. Night just after dusk: cold blue-grey moonlight, pale work lamps and searchlights, fog,
  drifting ash, wet concrete. Strong silhouettes, bloom on lights, ink outlines, film letterbox in cinematics.
- ORANGE BELONGS TO THE EMBERS. Molten orange appears only on the Ridgeback (cracks, slit eyes, core), its tremor
  line, its breach glow and the falling streak in the sky. Machine effects use white, steel blue or the machine's own
  colour. Kitsune is blue and never orange. Phoenix is gold, never orange. No fire or flame from any Phoenix part.
- Machines: military vehicles as in the approved pictures `art/concept/mythic/battle/kitsune-battle-mil-v2.png`,
  `phoenix-battle-mil-v2.png`, `behemoth-battle-mil-v1.png`, `ladon-battle-mil-v1.png`,
  `aspidochelone-battle-mil-v1.png`: muted armour (olive, grey, dark steel) with each machine's colour on panels and
  markings, fine edgy detail (panel lines, bolts, vents, hazard stripes, antennae, lamps). Design rules: Kitsune has
  nine launcher tails on ONE rack; Behemoth's horns curve up; no torch on Ladon; no bird or helicopter head on the
  combined beast (the Phoenix beak is hidden); the carapace shield is very large.
- Ridgeback: a long low mound of black slag shingles, a high saw-edged ridge of rock plates along the spine, a blunt
  wedge digging head with two narrow orange slits and no face, four spade legs, orange glow between the shingles, one
  core. Not a lizard, not a dragon, no teeth, no gore.

## Real 3D models (a second team is making them tonight; the game must work without them)
- `game/public/assets/play/manifest.json`: `{ "machines": { "KITSUNE": { "file": "kitsune.glb" }, ... },
  "ember": { "ridgeback": { "file": "ridgeback.glb" } } }`. A missing file or entry means: use the code-built model.
- Machine GLB: one mesh node per module, named by its key with `#` written as `_` (`asp.gun_1`, `kit.core_0`). A
  module with a middle hinge (`beh.track`, `kit.bogie`) has two nodes, `<name>_a` (the half toward -Z) and `<name>_b`
  (the half toward +Z, which turns at the knee). Geometry is in the PIECE's own frame: origin at the centre of the
  piece's box, axes as `Piece.size` [x, y, z] in the piece's vehicle orientation, metres, identity node transform. One
  material with one base-colour texture. At most about 14k triangles per machine.
- Ridgeback GLB: origin on the ground under the centre, facing +Z, 35 m long, metres. One mesh, or nodes `body`,
  `head`, `ridge`, `legs`, `tail`. One material with a base-colour texture (emissive optional). At most 25k triangles.
- The game swaps a code-built module or the code-built Ridgeback for the model node when it is present, at load,
  with no console errors when a file is missing (check the GLB magic: a missing file under Vite returns index.html).

## Modules and owners (stay inside your own files; report what you need from others, do not edit their files)
| owner | files | what |
| --- | --- | --- |
| skeleton | `play.html`, `src/play/types.ts`, `src/play/main.ts`, `src/play/game/*`, stub `index.ts` in every folder below, `tools/bake_combine.mjs`, this doc's "Contracts" section | the whole loop end to end with grey boxes, the contracts, the test API and the bot |
| machines | `src/play/machines/*` | the five vehicles as 35 detailed modules, vehicle life (wheels, tracks, rotor), weapons' muzzle points, GLB swap |
| combine + chimera | `src/play/combine/*`, `src/play/chimera/*` | the baked build played in the game with effects and taps; the CHIMERA beast: gait, attacks, strike |
| ember | `src/play/ember/*` | the Ridgeback: model, burrow, breach, slam, heat, core, death; GLB swap; optional Scuttlers |
| level | `src/play/level/*` | terrain, deck, trench, rail yard, ruins, sky, lights, fog, ground queries |
| game + ui | `src/play/game/*`, `src/play/ui/*`, `play.html` | phases, squad AI, weapons and damage, objectives, HUD, start, pause, win and lose |
| fx + camera + audio | `src/play/fxcam/*`, additive edits in `src/audio/*`, `src/fx/*`, new cue names in `src/core/types.ts` | new effects, chase and cinematic cameras, every new sound and the music beds |

## Test API (skeleton owner defines it; everyone uses it)
`play.html?manual=1&w=960&h=540&dpr=1` runs without the animation-frame loop. `window.__play`: `ready` (promise),
`advance(seconds)` (steps at 1/60, renders once, returns the state), `state` (phase, time, active machine, HP, link,
trench, ember state and heat, chimera integrity, result), `keys({...})`, `tap(key)`, `goto(phase)` (jump to a phase
for tests: `fight`, `ready` (meter full and trench dug), `build`, `chimera`, `win`, `lose`), `bot(on)` (a scripted
player that wins the level), `info()` (draw calls, triangles). `window.__ready = true` once loaded. Captures:
`node tools/shots.mjs "play.html?manual=1&w=960&h=540&dpr=1" --shot name="__play.goto('fight'); __play.advance(3)"`.

## Rules for everyone on this Mac (8 GB, often busy)
- Never start `npm run dev`, never touch port 5193, no browser tools except `node tools/shots.mjs` (it takes a lock:
  at most two at once). Capture at 960x540. Pass `--timeout 300000`. Look at every still you take.
- `npx tsc --noEmit` before you report: zero errors in your own files.
- No git commands, no new npm packages, no downloads, no network. Do not run the sandbox planner (only the skeleton
  owner's bake and the CHIMERA finisher do). Keep your scratch files in `snap-titans/.work/tonight/<your name>/`
  (never in /tmp: a reboot wipes it).
- Do not edit `src/sandbox/*`, `art/concept/**`, or the old slice's files unless the owners table gives them to you.

## Contracts
(28 Nov: additions for the rulings are in "Contracts added 28 Nov" at the end of this doc.) Written by the skeleton owner. The exact TypeScript is `src/play/types.ts` (interfaces) and `src/play/events.ts`
(events); this section is the short form. Both files are shared: re-read before editing, only ADD members.

**Folders and factories.** Each folder's `index.ts` exports one factory taking `ctx: PlayCtx`. `src/play/main.ts` calls
them in this order, so a factory may use the modules made before it (read later ones inside `update`):
`createLevel` (level) → `createMachines` (machines) → `createEmber` (ember) → `createChimera` (chimera) →
`createCombine` (combine) → `createHud` (ui) → `createFxCam` (fxcam) → `createGame` (game). Every folder now holds a
grey-box stub that fully works; replace it, keep the factory name and interface. Each factory adds its own objects to
`ctx.scene`. `ctx` also carries `scene renderer camera fx director audio cue rng input events flags plan manifest time`.

**Tick (1/60).** `k = director.update(STEP)` (hit-stop) → `game.update(STEP*k)` (input, AI, rules, and the calls to
`level.update`, `combine.update`, `chimera.update`, `machines.update`, `ember.update`) → `hud.update` → `fxcam.update`
(sets the camera) → `fx.update(STEP*k)` → `audio.update` → `input.endTick`. Render: `createFx`'s `render(dt)` once per
frame (once per `__play.advance` call in manual mode). `ctx.time` is sim time; `ctx.events.now` too.

**Interfaces in short** (all vectors are THREE; getters that return a vector take `out`):
- `LevelLike`: `group, groundY(x,z), isHard(x,z), clampToArena(p), trench[4] {side N|E|S|W, pos, progress, done},
  trenchDone, dig(side, dt), wagons[6] {pos, yaw, alive, obj}, update(dt,t), reset()`. Numbers in `LEVEL` (types.ts):
  deck half 35, trench line 40, dig 4 s within 9 m of the marker, rail yard (70,0,45), start (0,0,-170).
- `MachinesLike`: `units[MachineId]` = `{ id, root (vehicle frame: ground origin, faces +Z), yaw, speed, hp, maxHp 100,
  disabled, specialCd, specialMax, inVehicle, drive(dt, speed, t), muzzle(out) }`; `modules[key]` = `{ key, piece,
  unit, obj, knee, homePos, homeQuat }` (35); `takeModule(key, parent)`, `setModulePose(key, pos, quat, knee?)`,
  `setKnee(key, deg)`, `returnAll()`, `update(dt,t)`, `reset()`. The GAME moves `root` and writes `yaw`/`speed`; the
  machines owner animates inside. Phoenix's flight height is `root.position.y` (12 m, set by the game).
- `EmberLike`: `root, state (burrow tell breach surface slam dive dead), stateTime, mode (hunt build chimera), pos,
  yaw, heat 0..100, coreOpen (s), exposed, target (next breach), corePos(out), aimPoint(out), hit(amount, at, from?),
  pin(s), forceOpen(s), kill(), setMode(mode, site?), update(dt,t), reset()`. The ember does NOT apply damage: it emits
  `ember.breach` / `ember.slam` with `radius` and `damage` (0 in build mode) and the game applies them.
- `CombineLike`: `startPose(id, site, outPos) -> yaw`, `start(site)`, `update(dt)`, `time, duration, progress, done,
  running, nextTap (s to the next ring's lock), perfects, tap(), skip(), reset()`.
- `ChimeraLike`: `root (beast frame: ground origin between the feet, faces +Z), active, pos, yaw, integrity / 300,
  begin(site), end(), update(dt, {move, turn}), headPos(out), fire(target) -> bool, charge() -> bool, charging,
  chargeCd, brace(on), bracing, strike(target) -> seconds to impact, striking, reset()`. The game decides hits.
- `HudLike`: `update(dt)` (reads `ctx.game.state`), `message(text, s)`, `card(title|null, lines)`, `reset()`.
- `FxCamLike`: `chase(obj, 'vehicle'|'chimera'), playCombine(site, dur), playStrike(at), playBreach(at), playWin(at),
  release(), cycle(), update(dt), reset()`.
- `GameLike`: `phase, time, phaseTime, active, link, state (PlayState), site, update, goto, restart, bot`.
  Phases: `start approach fight call build chimera strike win lose`. Site = deck centre (0,0,0), yaw 0.

**Module hand-over.** A module's `obj` origin is its piece box centre, axes = `Piece.size` axes (the same frame as the
GLB nodes). In a vehicle it sits at `homePos/homeQuat` (`VEHICLES`, Euler `rot` in degrees, order 'YXZ'). Combine:
`combine.start(site)` puts a group at the site (position, rotation.y = site.yaw), calls `machines.takeModule(key, group)`
for all 35 (THREE `attach`, world pose kept) and then `setModulePose` each tick from the plan (the plan's frame is the
beast frame, so local = plan). CHIMERA: `chimera.begin(site)` takes every module into `chimera.root` at its
`COMBOS.CHIMERA_V2` placement (with `knee`). Back to vehicles: `chimera.end()` / `combine.reset()` then
`machines.returnAll()` (`machines.reset()` does it too). `unit.inVehicle` is false while a unit's modules are away.
Knee (beh.track, kit.bogie): the +Z half turns about the piece's X axis on the outer face of the bend (sandbox rule).

**Baked plan** (`tools/bake_combine.mjs`, loaded by main.ts into `ctx.plan = { header, data }`, null if missing):
`public/assets/play/chimera-plan.bin` = Float32 LE, `frames x keys x 8` = `px py pz qx qy qz qw knee°` at `rate` 30/s,
beast frame (site origin, faces +Z), quaternions hemisphere-continuous. `chimera-plan.json` = `{ version, combo, pace,
source, total (s), rate, frames, stride 8, keys[] (row order), beats [{name,start,end}] (CALL CLUSTER BURST BUILD LOCK
RISE), riseAt, lockAt{key:s}, leaveAt{key:s}, stage{key:name}, stages[], order[], unitOf{}, units [{id, core, keys,
start {pos,yaw°}, stage, driveT, lockT}], checks? }`. Tap rings (stub): one per stage at the stage's last `lockAt`
(six stages in the current plan). Bake: `node tools/bake_combine.mjs [--sandbox src/sandbox] [--checks]` (about 1 min). (replaced: see Rulings of 28 Nov)
The current files came from `.backup-sandbox-2026-11-23-1850` (two failing clash checks: CLUSTER touch asp.wing#0 /
lad.boom#0 2.5 m at 3.8 s); the integrator re-bakes from `src/sandbox`. (replaced: see Rulings of 28 Nov)

**Events** (`ctx.events.on(name, fn)` / `emit`; payload positions are the emitter's vectors, copy to keep):
- game: `phase, switch, fire, hit, damage, disabled, repair, special (salvo dig ram hook drones shell), link.full,
  combine.call, combine.key (5 in 2 s), chimera.pin, strike.pulse (5), strike.hit, strike.miss, win, lose, ui`. (replaced: see Rulings of 28 Nov)
- level: `trench.dig` (≤ 4/s), `trench.done`.
- ember: `ember.state, ember.tremor (0.4 s), ember.tell (breach 1.6 s | slam 1.4 s), ember.breach, ember.slam (berm:
  true in build), ember.core (open/shut), ember.heat (band 0/1/2), ember.death`.
- combine: `combine.beat, combine.launch, combine.lock, combine.stage, combine.tap, combine.done`.
- chimera: `chimera.step, chimera.fire, chimera.charge, chimera.brace, strike.start`.
The fx + camera + audio owner listens to all of these; nobody else makes effects or sounds.

**URL flags.** `manual=1` (no animation-frame loop; step with `__play.advance`), `w`, `h`, `dpr` (fixed canvas),
`phase=<goto name>` (start there), `bot=1` (bot on from boot), `seed=<text>` (ctx.rng seed, default rubble-slope).

**Test API** (as listed above) plus `__play.until(pred, maxS, chunkS)`, `__play.events(n)`, `__play.ctx`.
`__play.state` is a copy: `{ phase, time, phaseTime, active, hp, disabled, link, trench, ember {state, heat, coreOpen,
mode, pos}, chimera {integrity, active}, combine {progress, perfects}, prompt, result, stats, bot, paused }`.

**Example captures** (from `game/`):
```sh
node tools/shots.mjs "play.html?manual=1&w=960&h=540&dpr=1" --timeout 300000 --out captures/play/me \
  --shot fight="__play.goto('fight'); __play.advance(3)"
node tools/shots.mjs "play.html?manual=1&w=960&h=540&dpr=1" --timeout 300000 --out captures/play/me \
  --shot build="__play.goto('build'); __play.advance(12)" --shot chimera="__play.goto('chimera'); __play.advance(4)"
node tools/shots.mjs "play.html?manual=1&w=960&h=540&dpr=1" --timeout 300000 --no-shots \
  --eval "__play.bot(true); const s = __play.until((s) => s.result !== 'none', 600, 1); if (s.result !== 'win') throw new Error(JSON.stringify(s))"
```

## Rulings of 28 Nov
OWNER FEEDBACK, 28 Nov (the owner played the grey-box level): "the assembly in the game you made still has some components fly through each other" and "we need to speed up the transition or allow some fighting ability from components even during the transition". RULINGS that follow. They are final and they replace anything older in the doc that disagrees:

R1 FAST TRANSITION. From pressing Enter (the call) to the first step as CHIMERA: 16 s or less. (a) The level plays the FAST plan, comboPacePlan("CHIMERA_V2","spec"), about 10 s and never more than 14 s. The 25 s plan stays in the sandbox only. Nothing in src/play may assume 25 s: read the duration, the beats, the stage locks and every time from the baked plan header. (b) The call drive takes 5 s or less: once LINK passes 80 % and the trench is done, the four AI machines move near their start poses by themselves; at the call every machine gets a boost to its start pose; the five consent keys turn by themselves during the drive (no key presses). (c) The scripted pressure move of the Ridgeback comes at 50 % of the build, not at second 12.

R2 NO PASS-THROUGH. From the call until the first step of CHIMERA no part may visibly pass through another part, a machine, the level or the Ridgeback: the five machines driving to their start poses (they steer round each other; the Phoenix flies over), every module flight, every dock, the rise, the hand-over to the living beast, and the skip. THE NUMBER: over the whole baked plan sampled at 120 Hz, no two modules overlap deeper than 0.10 m (oriented piece boxes; the two halves of a hinged piece count as two boxes), except a pair that is within 0.25 m and 5 degrees of the relative pose it has in its own vehicle or in the finished beast (those joints touch by design); no module sinks more than 0.05 m into the ground; no module moves more than 1.2 m in one 1/60 s step (no pops). Module meshes stay INSIDE their piece boxes; thin detail (antennae, bolts, handles) may stick out up to 0.10 m. This replaces the older "box plus 0.15 m".

R3 FIGHT DURING THE BUILD. The build is not a cutscene: the fight goes on. (a) Hold J: covering fire. Every gun module (the Aspidochelone gun pods, the Kitsune roof gun and nine-tail rack, the Phoenix gun, the Behemoth stack mortars; the real keys are in src/sandbox/data.ts and in the plan header) fires at the Ridgeback from wherever it is, in flight or docked, auto-aimed, with tracers from its real position; each hit counts as in the fight at 60 % damage and adds heat. (b) K: shell guard. The two shell wings flare for 3 s (6 s cooldown) and damage to the forming beast is halved. (c) The Ridgeback keeps its cycle during the build and attacks the build site from outside it; a hit takes up to 25 from the starting integrity of CHIMERA (never below 200 of 300); 12 or more covering-fire hits during a tell cancel that attack (a stagger). (d) The five tap rings stay, one per stage lock, on Space (J and K now fire); a Perfect tap doubles covering-fire damage for the next 2 s. (e) Skip stays: hold Enter 1 s; it is a white flash cut to the finished beast, never a fast-forward through parts. (f) Cameras keep the Ridgeback readable: wide and tracking shots that show the forming beast and the Ember together, at most two close shots under 1 s each, and no letterbox over the J and K prompts. (g) The HUD shows "Hold J: covering fire" and "K: shell guard" with its cooldown during the build. (h) URL flag cam=wide: the whole build from one fixed wide three-quarter camera, no cuts and no shake (used to check pass-through). (i) During the call drive the machines keep their normal weapons.

### Prep notes of 28 Nov (prep owner; facts, not rulings)
- The plan in `public/assets/play/chimera-plan.*` was re-baked on 28 Nov from `src/sandbox` at pace spec: duration
  10.17 s, 35 keys, 307 frames at 30/s, planning 9 s. The planner's own 11 checks all pass (including "Vehicles clear
  of each other in CLUSTER" and "Blocks clear of each other", the two that failed in the 23 Nov plan). The old files are
  kept in `snap-titans/.work/resume/prep/old-plan/`.
- The bake's R2 scan (header `r2`, modules and ground only, the plan's exact poses at 120 Hz) says the plan does NOT
  yet meet R2: one overlap over 0.10 m (`asp.gun#1` / `asp.wing#0`, 0.155 m deep, 3.59 to 3.63 s) and 19 modules
  move more than 1.2 m in one 1/60 s step (worst `lad.stab#0` 2.95 m at 3.74 s: the fast BURST kicks and drops reach
  about 180 m/s). No module sinks into the ground. These are planner speeds, not hand-over jumps; fixing them needs a
  sandbox planner change or a game-side retime that keeps the build under 14 s. Re-bake: `node tools/bake_combine.mjs
  --checks` (pace spec is the default; `--pace game` gives the 25 s sandbox plan, never for the level).
- Tap rings: the plan has SIX stage locks (forelegs 6.03, hind legs 6.53, belly 7.17, shield 7.29, head and tail
  8.74, guns 9.22 s). The rulings say five rings, one per stage lock; the prep call: one ring per stage lock (six),
  read from `stageLocks`. Locks 7.17 and 7.29 are 0.12 s apart: the combine owner may merge rings closer than 0.3 s.
- Start poses (site frame, metres, yaw in degrees): ASPIDOCHELONE (0, -31.4) 0, BEHEMOTH (0, 40.0) -180, LADON
  (-20.0, -23.4) 43.4, PHOENIX (29.1, -2.3) 270, KITSUNE (0, 26.8) -180. BEHEMOTH starts ON the north trench line
  (40 m). site_radius = 46.8 m (the start poses set it).
- Gun module keys: `asp.gun#0 asp.gun#1 beh.mortar#0 beh.mortar#1 phx.gun#0 kit.mask#0 kit.tail#0`.
- Game now: the call drive is 4 s with the five keys turning by themselves from 0.5 s to 3 s (RULES.callDrive,
  callKeyStart, callKeys), the build starts when the drive ends, Phoenix descends from 12 m over the drive (it used to
  drop 12 m in one step at the call), `call.boost` is emitted at the call, the bot taps Space on the rings. Bot cold
  start: Enter to CHIMERA 13.8 s, win, six Perfects, no console errors. NOT done (builders): AI pre-positioning at LINK
  80 %, steering round each other in the drive, covering fire, shell guard, ember stagger and attacks during the build,
  the 50 % pressure move (src/play/ember still fires it at build second 10.4, which is after a 10.2 s build ends),
  cam=wide, HUD prompts.

## Contracts added 28 Nov
All additive; the new members are OPTIONAL in TypeScript (`?`), so callers check they exist.
- **Plan header** (bake version 2, `BakedPlanHeader`): `duration` (s, = total), `beatAt {CALL..RISE: s}`,
  `stageLocks [{stage, t, keys}]` (sorted; t = the stage's last lock; one tap ring each), `modules {key: {unit,
  launch, lock, stage|null, size}}`, `startPoses {id: {pos, yaw°}}` (site frame), `site {centre [0,0,0], yaw 0}`,
  `site_radius` (largest horizontal distance of any module box corner from the site centre over the whole plan, + 2 m),
  `gunKeys` (R3 a), `r2` (the bake's R2 scan: overlap / sink / pop with the worst offenders). Binary layout unchanged.
- **`ctx.planInfo`** (`PlanInfo`, set by main.ts before any factory runs, defaults when there is no plan): `duration,
  beats [{name, t}], locks [{stage, t, keys}], site {centre, radius}, gunKeys, launchAt {key}, lockAt {key}`. Read every
  build time from here or from `ctx.plan.header`; never assume 25 s.
- **CombineLike** `gunMuzzle?(key, outPos, outDir) -> boolean`: world muzzle point and unit aim direction of a gun
  module wherever it is (flight or docked); false when it cannot fire now. `guard?(on)`: shell guard flare on/off
  (emits `combine.guard`).
- **MachinesLike** `moduleMuzzle?(key, out) -> boolean`: the muzzle in the MODULE frame (piece box centre, Piece.size
  axes); false for a module with no gun.
- **EmberLike** `stagger?() -> boolean`: cancel the current tell/attack (12+ covering-fire hits in a tell); emits
  `ember.stagger`.
- **Events**: `combine.cover {key, from, to, hit, amount, perfect}` (game: a gun module fired covering fire),
  `combine.guard {on, at, cooldown}`, `ember.stagger {at, hits}`, `call.boost {id, from, to, seconds}` (game, at the
  call, one per machine).
- **URL flag `cam=wide`** (the camera owner implements it): the whole build from one fixed wide three-quarter camera,
  no cuts, no shake; used to check pass-through.
- **Test call `__play.record(seconds, hz = 120)`**: advances the game in 1/hz steps and returns a JSON string `{ hz,
  fields: [key px py pz qx qy qz qw knee sx sy sz], samples: [{ t, phase, m: [[...], ...] }] }`: every visible
  module's WORLD pose (piece frame), knee (deg) and piece size per sample. Example (from `game/`):
  `node tools/shots.mjs "play.html?manual=1&w=960&h=540&dpr=1&cam=wide" --timeout 300000 --no-shots --eval
  "__play.goto('ready'); __play.tap('enter'); const j = JSON.parse(__play.record(16, 120)); console.log(j.samples.length)" --log`
