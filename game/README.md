# Snap Titans: the assembly slice

A harbour town at dusk. Five armoured animal machines (Tremor the rhino dozer, Torrent the elephant rescue truck,
Gantry the giraffe crane, Fathom the whale submarine and Darter the dragonfly helicopter) drive in formation against
a clockwork giant, Alarm-O-Tron 3000. Fill the SNAP meter and they fold up and lock together, in about ten seconds,
into one 30 m robot: the **Five-Star Titan**. Then you play as the Titan.

Built with three.js r170, Vite and TypeScript. Every model is built in code, and every sound is synthesised at run time.

## Run it

```sh
npm install          # once (dependencies are already installed on this machine)
npm run dev          # http://127.0.0.1:5193/  (click to start: the browser needs a gesture before it plays sound)
npm run build        # production build in dist/, then `npm run preview` to serve it
npx tsc --noEmit     # type check
```

## Controls

| key | drive mode (five machines) | Titan mode |
| --- | --- | --- |
| W / S | throttle / brake and reverse | walk forward / back |
| A / D | steer | turn |
| J | fire your machine's blaster (wingmen fire on their own) | fire both arm weapons |
| K | dash and ram | Five-Star Strike: an open-hand palm strike with a shock ring |
| Space | hop | |
| 1 to 5 | switch to another machine | |
| C | cycle the camera (chase, low, high) | |
| Enter | **SNAP** when the meter is full | Scatter back into five machines |
| M | mute | mute |

During the assembly a ring closes beside each socket. Press Enter or Space as it closes (within 0.15 s of the lock)
for a **Perfect Snap**, which gives extra sparks and a chime. Missing costs nothing. The ring is not shown with
`&autosnap=1` (demos and the video), so nothing covers the moment of contact. Hold Enter to skip the sequence.

## What is in the slice

- **Drive mode** (`src/game`): the arrowhead formation, five blasters, the SNAP meter and the HUD.
- **The assembly** (`src/titan/sequence.ts`, beats in `src/titan/plan.ts`):
  1. Call: SNAP sends out a ring, the sky tints, letterbox bars come in and energy trails ignite.
  2. Legs: Tremor vaults, splits in mid-air and lands feet first.
  3. Core: Torrent rears up, rises on its water jets and drops onto the hips.
  4. Arms: Gantry swings in from the right on thrusters, and Fathom rolls in from the left on a wave of mist. Each
     arm has its own shot, so its fold reads from lift-off to the lock.
  5. Crest: Darter spirals down round the head against the sky and drops onto the neck.
  6. Power up: a lit front sweeps up the body from the boots, the sockets flash and the visor ignites.
  7. Hero pose: the whole Titan in frame, a shock ring and the name card (lower left).
  8. Face-off: over the Titan's shoulder toward the giant, rising into the gameplay camera (no cut, no jump).

  Each machine's fold cues play as sound and as an effect at the part. Every dock has a hit-stop, a camera shake,
  sparks, a shock ring, an arc across the closing gap, the lock sound and its note; together the five notes build
  one chord, and the locks hit harder toward the crest. The lock cue leads the contact by 85 ms so its heavy
  CHUNK lands on the contact frame. The camera plays a shot list: whip, orbit on the split, road-level landing,
  rising three-quarter, hip insert, Gantry's three-quarter, Fathom's three-quarter, low shot of the crest spiral,
  face, crane, hero push-in and the face-off. Beats and timings are in `src/titan/plan.ts`.
- **The Titan** (`src/titan/titan.ts`, skeleton in `src/titan/body.ts`):
  - The camera sits high over the shoulder on the giant's side and looks past the Titan, so the giant stays in
    view; it stays over the boulevard (never over the rooftops). The power-up glow settles after the pose.
  - Idle is the hero stance with breathing.
  - The walk is a heavy procedural gait. Each footfall slams the street (parked cars hop), shakes the camera and
    raises a dust ring.
  - The palm strike reaches about 26 m past the giant's radius; within about 60 m the Titan steps in first.
  - The arm weapons are Gantry's hook and Fathom's pressure spheres.
  - Scatter plays every fold backwards in 1.5 s: the machines burst out along their slot directions and land on
    the exact formation spots, while the camera swings round to the drive camera (no cut).
- **World, giant, effects, camera, audio**: `src/world`, `src/fx`, `src/camera`, `src/audio` (see `docs/*.md`).

## For tests and captures

- `index.html?manual=1&w=960&h=540` steps only when told. Drive it through `window.__snap` (see `docs/game.md`):
  `__snap.startAssembly(); __snap.advance(4.6)` gives the frame at 4.6 s after SNAP. The whole sequence is one
  deterministic timeline, so the same steps always give the same frame.
- Add `&autosnap=1` so every dock is a Perfect Snap (for demos).
- `__snap.titan.seek(t)` poses everything at sequence time `t` without firing one-shot events (scrubbing).
- `node tools/framepack.mjs seq/name` captures a frame every 0.25 s through the sequence and makes contact sheets
  (`sheet.html`); by default it runs to 10.8 s, through the face-off and the hand-off.
- Video: `node tools/shots.mjs "index.html?manual=1&w=1280&h=720" --size 1280x720 --timeout 120000 --no-shots --eval "JSON.stringify(await __snap.record({name:'assembly'}))"`
  writes `captures/assembly.mp4`. It runs about 15 s at 60 fps: driving, SNAP, the assembly, then the Titan walking
  and striking. Video is H.264 and audio is AAC, rendered offline from the recorded cues.
