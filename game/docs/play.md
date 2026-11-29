# Level 1 "Rubble Slope": how to play and test it (integrator, 28 Nov)

## Run it
- From `game/`: `npm run dev` (not on the shared Mac: there, only `node tools/shots.mjs`), then open `play.html`.
- Full design: `docs/play-level1.md` (the level, contracts, Rulings of 28 Nov). Engine: `ARCHITECTURE.md`.
- Re-bake the CHIMERA build after any `src/sandbox/data.ts` change: `node tools/bake_combine.mjs --pace spec`, then
  `node tools/combine_clearance.mjs --plan public/assets/play/chimera-plan.json` (exit 0 = R2 passes on the bin).

## Keys
- Vehicles: W A S D drive, J fire (hold), K special, Space hop, 1-5 switch machine, C camera, M mute, P/Esc pause, R restart.
- Enter: start, then "call CHIMERA" once LINK is full and the trench is 4/4.
- Build (about 12 s): hold J covering fire from every gun module, K shell guard (3 s, 6 s cooldown), Space on each tap
  ring (Perfect = 2 s double covering fire), hold Enter 1 s to skip (white flash cut).
- CHIMERA: W/S walk, A/D turn, J cannons, K charge (the bite opens the core), Space brace, Enter breaker strike.

## URL flags
`manual=1` (no rAF loop), `w`, `h`, `dpr`, `phase=<start|approach|fight|ready|build|chimera|win|lose>`, `bot=1`,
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
