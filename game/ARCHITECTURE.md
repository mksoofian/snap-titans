# Snap Titans: assembly slice (three.js + Vite + TypeScript)

**What this slice is.** A playable harbour scene where five armoured animal machines drive in formation, fight a
clockwork giant, and on SNAP fold up and lock together into one 30 m robot, the Five-Star Titan, in a cinematic
sequence of about eight seconds with visibly moving parts, camera work, effects and synthesised sound. The owner's
words: "the assembling should be cinematic and last a few seconds ... cool animations and moving parts with sound
effects". The assembly sequence is the star. Everything else exists to frame it.

**Original work only.** The combining-robot genre is the inspiration. Do not use names, logos, designs, catchphrases
or signature sounds from any existing show, film or toy line. Generic mechanical sounds (servos, ratchets, clanks)
are fine; do not imitate a recognisable sound effect from an existing property.

Location: `/Users/mr.soofian/Documents/Games/Unreal01/snap-titans/game` (internal disk). Dependencies are installed.
Design board (names, tone): `../design/board.html`. Reference art (absolute paths, file names predate the renames):

| machine | concept image |
| --- | --- |
| Tremor, rhino bulldozer, coral red | `/Users/mr.soofian/Documents/Games/Unreal01/snap-titans/art/concept/rig-rumble.png` |
| Torrent, elephant rescue truck, cobalt | `.../art/concept/rig-splash.png` |
| Gantry, giraffe crane, yellow | `.../art/concept/rig-stretch.png` |
| Darter, dragonfly helicopter, mint | `.../art/concept/rig-whirl.png` |
| Fathom, whale submarine, violet | `.../art/concept/rig-bloop.png` |
| the Titan, all five docked (Vanguard line-up) | `.../art/concept/titan-highfive.png` |
| target look of a battle and of the assembly | `.../art/concept/mock-battle.png`, `.../art/concept/mock-assembly.png` (may not exist yet) |
| the giant, Alarm-O-Tron 3000 (older, cuter drawing; build it heavier and meaner) | `.../design/img/alarm.jpg` |

Look at the image for your machine before you model it. Models are block-outs built in code, not final art, but they
must read as the same machine: same silhouette, same colours, same signature parts.

## Look
- Cel-shaded armoured machines in the tone of a 1990s animated superhero series: flat saturated armour paint, dark
  gunmetal frame, gold trim, 3-step light ramp, a crisp rim light. Not cute: visor or slit eyes, no cartoon faces.
- Geometry language: bevelled boxes and plates, wedges, cylinders. Layered armour plates over a frame, panel insets,
  vents, visible pistons that really extend, bolts, gold docking sockets (a gold ring with a dark cross inside), one
  gold five-point star per machine. Honest mechanical detail beats smoothness.
- Dusk on a toy-box coastal town: warm low sun, long shadows, violet-gold sky. Emissive only for eyes, visors,
  sockets, lamps, thrusters and effects.
- Budget (Apple M1, integrated GPU, 8 GB): whole frame under ~300 draw calls and ~500k triangles at 60 fps. A machine
  is at most ~40 draw calls and ~40k triangles: every moving part is ONE merged vertex-coloured mesh (see
  `src/gfx/build.ts`), not a pile of separate meshes. No per-frame allocations in update paths.
- Deterministic: no `Math.random()` and no wall-clock time in simulation or effects. Use `src/core/rng.ts`. The same
  inputs must give the same frames, because tests and the video capture step the game with a fixed dt.

## Frame and units
Metres, Y up, ground at y = 0. The boulevard runs along Z; machines drive toward **+Z**. +X is the sea side, -X the
town. All shared numbers are in `src/core/types.ts` (`PAL`, `TITAN`, `VEHICLE_SIZE`, `VANGUARD`). Titan space: origin
on the ground between the feet, the Titan faces +Z, its right arm is at -X.

Slots and anchors (titan space), from `TITAN.anchor`: legs (0, 0, 0) · core (0, 14, 0) · armR (-7.6, 22.4, 0) ·
armL (7.6, 22.4, 0) · crest (0, 24.8, 0). `TITAN.envelope` is the box each folded shape must stay inside.

## Modules and owners
Stay inside your own files. If you need a change in someone else's file, say so in your report; do not edit it.
TypeScript errors in files you do not own are not yours to fix (other people are writing them right now).

| owner | files | what |
| --- | --- | --- |
| director (done) | `src/core/types.ts`, this file | contracts |
| foundation | `src/core/{ease,timeline,rng}.ts`, `src/gfx/{materials,build}.ts`, `src/machines/{rig,fold,index,placeholder}.ts`, `src/machines/tremor.machine.ts`, `rig-test.html`, `src/dev/rigtest.ts`, `tools/shots.mjs`, `docs/foundation.md` | build kit, rig base, the reference machine, the screenshot tool |
| machines-a | `src/machines/torrent.machine.ts`, `src/machines/gantry.machine.ts` | two machines |
| machines-b | `src/machines/darter.machine.ts`, `src/machines/fathom.machine.ts` | two machines |
| world | `src/world/*`, `world-test.html`, `src/dev/worldtest.ts`, `docs/world.md` | harbour, sky, lights, the giant |
| game | `index.html`, `src/main.ts`, `src/core/input.ts`, `src/game/*`, `src/ui/*`, `docs/game.md` | boot, loop, driving, blasters, HUD |
| audio | `src/audio/*`, `audio-test.html`, `src/dev/audiotest.ts`, `tools/audio_render.mjs`, `docs/audio.md` | every sound, synthesised |
| fx-camera | `src/fx/*`, `src/camera/*`, `fx-test.html`, `src/dev/fxtest.ts`, `docs/fx-camera.md` | particles, arcs, rings, trails, post-processing, camera director |
| sequence (last) | `src/titan/*`, `README.md`, plus integration edits anywhere | the assembly choreography, the Titan, wiring it all together |

Each owner writes `docs/<name>.md`: the public API of what they built, in 40 lines or fewer, with one usage example.
The sequence owner reads those instead of guessing.

## Entry points (so modules written at the same time still find each other)
Each module has one `index.ts` with one factory. The game owner loads them through `import.meta.glob` so a module
that does not exist yet falls back to a stub and the game still runs; the sequence owner may switch to direct imports.

| file | export |
| --- | --- |
| `src/machines/index.ts` | `createMachine(id: MachineId): Rig` |
| `src/world/index.ts` | `createWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer): { world: WorldLike; giant: GiantLike }` (adds its own lights, sky and fog to the scene) |
| `src/audio/index.ts` | `createAudio(): { cue: CueSink; unlock(): void; setMuted(m: boolean): void; update(dt: number): void }` |
| `src/fx/index.ts` | `createFx(scene: THREE.Scene, renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): { fx: FxLike & <more>; render(dt: number): void; resize(w: number, h: number): void }` (`render` draws the frame with post-processing) |
| `src/camera/index.ts` | `createDirector(camera: THREE.PerspectiveCamera)`: the shot system, see `docs/fx-camera.md` |
| `src/titan/index.ts` | `createAssembly(ctx)`: the sequence and the Titan, see its own header |

## Rig contract (`Rig` in `src/core/types.ts`)
A machine file `src/machines/<id>.machine.ts` default-exports a `MachineDef`. `src/machines/index.ts` discovers them
with `import.meta.glob('./*.machine.ts', { eager: true })`; a machine that has no file yet gets a labelled
placeholder rig, so the game always runs. Nobody edits `index.ts` to register a machine.

Rules:
1. **Vehicle mode** (`setFold(slot, 0)`): the root's origin is on the ground under the centre, facing +Z, sized per
   `VEHICLE_SIZE`. Hovering machines (Darter, Fathom) float above their own origin by `hover`.
2. **Dock shape** (`setFold(slot, 1)`): the same parts, rearranged into that slot's piece of the Titan, authored in
   the slot's local space: the root origin is the slot anchor, rotation identity, +Z is the Titan's front. With every
   rig at `u = 1` and each root placed at its `TITAN.anchor`, the five shapes must form the robot in
   `titan-highfive.png` without overlapping. Stay inside `TITAN.envelope[slot]`.
3. **The fold is a pure function of u.** `setFold` may be called with any u in any order (scrubbing, reverse for
   Scatter). No internal clock, no state that depends on call order.
4. **The fold is staged.** At least five distinct moves, each with its own window in u, overlapping like real
   machinery: big structural moves first (split, rotate, stand up), then extensions (pistons, telescoping), then small
   closures (clamps, plates, covers). Use anticipation and a little overshoot on the big moves. Parts must not pass
   through each other in a way a viewer would notice. Pistons, hinges and sliders should be visible and do the work.
5. **Joints.** The docked shape exposes plain pivot groups in `parts` for the Titan to pose. At `u = 1` every joint
   has identity rotation; after the fold the Titan controller owns their rotation.
   - legs: `hipR`, `kneeR`, `ankleR`, `hipL`, `kneeL`, `ankleL` (R is at -X). Hips at y ~ 13, knees at y ~ 7.
   - core: `waist` at the anchor (the whole torso turns on it), `chest` above it.
   - arms: `shoulder` at the anchor, `elbow`, `wrist`. `setGrip(k)` opens (0) or closes (1) the hand or claw.
   - crest: `neck` at the anchor.
6. **Sockets.** Where a shape meets its neighbour it shows a gold docking ring. The core has rings at both shoulders,
   at the neck and at the hips; legs have a pelvis block with the hip ring on top; arms and crest end in a plug.
7. **Cues.** `foldCues(slot)` lists the sounds and effects inside the fold (`servo` when a motor move starts,
   `ratchet` on stepped moves, `hydraulic` on pistons, `slide` on telescoping, `clank` when plates land), with the
   part to take the position from. 6 to 12 cues per fold.
8. **Lights.** `setGlow(k)` drives eyes, visor and sockets. `setPower(k)` sweeps a lit front up the docked shape from
   its lowest point to its highest, leaving panel lines and lights glowing behind it.
9. `drive(dt, speed, t)` keeps the vehicle alive: treads and wheels turn with speed, rotors spin, hoverers bob,
   exhausts shimmer. Called only in vehicle mode.

The Vanguard line-up is the only one in this slice: Tremor = legs, Torrent = core, Gantry = armR, Fathom = armL,
Darter = crest. Each machine implements only that slot now, but nothing may assume there will never be another.

How each machine folds (from the design board; improve on it if you find something cooler that still reads):
- **Tremor to legs.** Splits nose to tail down the centreline. Each half stands up: the tread pod swings vertical and
  becomes the shin with the track running down the front, the body half becomes the thigh, half of the dozer blade
  folds down as the toe guard, the big horn slides round to the right knee. A pelvis block with the hip ring bridges
  the two thighs.
- **Torrent to core.** The cab tilts up so the elephant head is the chest. The two armour ears swing open as chest
  plates, tusks point down, wheels tuck in at the hips, the ladder slides up the back as a spine, the trunk cannon
  folds over the left shoulder. Shoulder sockets push out on both sides.
- **Gantry to right arm.** Outriggers retract, the carrier folds into a shoulder block, the boom swings down and
  telescopes into a long forearm (noticeably longer than the left arm), the hook becomes a claw.
- **Fathom to left arm.** Rolls so the grooved throat plates face down, tail flukes open and clamp the shoulder, fins
  fold flat, the bow doors open as a cannon muzzle with a violet glow, and a big armoured hand unfolds from below it.
- **Darter to crest.** The fuselage becomes a helmet, the two canopy halves rotate into a visor, the four wings fold
  back behind the shoulders like a cape of blades, the tail folds up as a crest.

## The assembly sequence (sequence owner; everyone else: build what it needs)
Target length 8 s plus a hold. Times are targets. Every dock has a hit-stop of 60 to 90 ms, a camera shake, a spark
burst, a `lock` sound and its `dockNote`; the five notes build one chord.

| t (s) | beat | what happens | camera | sound |
| --- | --- | --- | --- | --- |
| 0.0 | Call | SNAP pressed. A ring pulses out from the lead machine, the sky tints, the five machines pull into an arrowhead and accelerate, coloured energy trails ignite behind them. | whip from the chase camera to a low tracking side shot | `call`, `engine`, rising bed |
| 0.8 | Legs | Tremor surges ahead, slams its blade down, vaults, splits in mid-air, treads swing vertical, lands feet first. | close on the split, cut to road level for the landing | `servo`, `ratchet`, then `impact` + `lock` + note 1 at **2.4** |
| 2.2 | Core | Torrent brakes, rears up, the cab tilts, ears open, and it rises on its own water jet and drops onto the hips. | three-quarter hero shot rising with it, insert on the hip clamps | `hydraulic`, `clank`, `lock` + note 2 at **3.8** |
| 3.4 | Arms | Gantry folds and slides in from the Titan's right on thrusters; Fathom rolls in from the left on a wave of mist. | orbit round the torso catching the right dock, whip-pan to the left dock | `slide`, `thruster`, `lock` + notes 3 and 4 at **4.6** and **5.0** |
| 4.8 | Crest | Darter spirals up round the body, stalls above it, folds, and drops onto the neck. | follow from above, snap to the face | `whoosh`, `servo`, `lock` + note 5 at **6.2** |
| 6.2 | Power up | A lit front runs from the boots to the visor in each machine's colour. Sockets flash in order. Steam vents at every joint. The visor ignites. | fast crane up the body, ending on the visor | `riser`, `surge`, `spark`, `powerOn` |
| 7.4 | Pose | Knees bend into a wide stance, the hook arm draws back, the left arm thrusts forward with the hand open. Shock ring, burst behind, name card "FIVE-STAR TITAN". | low wide hero angle, slow push in | `stab`, `impact` |
| 8.6 | Control | Gameplay camera behind the Titan. | | |

Also in the sequence: a closing ring on the HUD at each dock ("tap on the click": a press within 0.15 s is a Perfect
Snap, extra sparks and a brighter sound, missing costs nothing), a skip (hold Enter), and Scatter (the fold played
backwards in 1.5 s, machines back in formation).

## Game loop and dev API (game owner)
Modes: `drive` (five machines, the player drives one, the rest hold formation), `assembly` (the sequence owns
machines and camera), `titan` (the player is the Titan). Keys: W A S D move, J blast, K strike, Space hop,
1 to 5 switch machine, Enter SNAP / Scatter, C camera, M mute. Gamepad and touch come later.

`window.__snap` for tests: `ready` (promise), `advance(seconds)` (steps the simulation at 1/60 and renders once),
`state` (mode, time, snap meter), `startAssembly()`, `setCamera(name)`. URL `?manual=1` turns the animation-frame loop
off so tests step it; `?w=1280&h=720&dpr=1` fixes the canvas; `?free=1` fills the SNAP meter. `window.__ready = true`
once everything is loaded.

## Screenshots and tests
`node tools/shots.mjs ...` (foundation owner) starts its own Vite server on a free port, opens a page in headless
Google Chrome, runs small JS steps and writes PNGs to `captures/`. It holds a machine-wide lock so at most two run at
once, and it fails if the page logs an error. Use it for every visual check; its usage is in `docs/foundation.md`.
Rules for everyone on this 8 GB Mac:
- Do not start `npm run dev` yourself, do not use any browser MCP tool or the Browser pane; only `tools/shots.mjs`.
- Capture at 960x540 unless you need more, and look at no more than about six images per round.
- `npx tsc --noEmit` before you report; errors in your own files must be zero.
- No git commands. No new npm packages (the sequence owner may add `mp4-muxer` for video).
- Compare what you built with the reference image side by side before you call it done, and say honestly what does
  not match yet.
