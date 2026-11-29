# World: harbour, sky, lights, the giant (`src/world/`)

```ts
import { createWorld } from './world';
const { world, giant } = createWorld(scene, renderer);   // adds lights, sky, sea, fog, giant; turns on PCF soft shadows
// every frame (fixed dt is fine, everything is deterministic):
world.update(dt, t, focus);   // focus: point the 104 m shadow box follows (the action, e.g. the Titan's feet)
giant.update(dt, t);
```
Camera: `far` >= 1000 (sky dome r = 900 follows the camera). The sun is the only DirectionalLight (`world.sun`).

**Harbour (`world`, class `Harbour`, implements WorldLike)**
- `roadHalfWidth` 16. Boulevard z -150..420, machines drive +Z. Pavement top y 0.22 (kerb), plaza deck y 0.3.
- `giantSpot` (6, 0.3, 300): round plaza on a pier, radius 30. `towerPos`: clock tower (-30, 0.22, 412), ~40 m.
- `slam(at, power 0..1)`: parked cars within 14 + 46*power m hop and tumble, lamp posts within 20 + 70*power shiver,
  nearby boats rock. Seeded, so the same calls give the same frames.
- `setMood(k)`: 0 normal dusk, 1 assembly (deeper violet/magenta sky, hotter sun, fog and sea tint). Set it every
  frame while easing; it is cheap.
- `groundY(x, z)`: 0 road, 0.22 pavement, 0.3 plaza. `sunDir`, `sun`, `hemi`, `fog`, `sky`, `sea`, `mood`.
- Layout constants: `LAYOUT`, `GIANT_SPOT`, `SUN_DIR` (exported from `src/world`), `seaWave(x, z, t)` swell height.

**Giant (`giant`, class `AlarmOTron`, implements GiantLike)**: "Alarm-O-Tron 3000", height 29, radius 10, faces -Z.
- `health01` (1..0). At 0 it slumps over ~2.2 s: knees bend, body tips forward, key and gears stop, eyes flicker out.
  `reset()` stands it back up. `defeated` getter.
- `hit(amount, at)`: amount is health lost (e.g. 0.02 per blaster shot); flinch away from `at`, spark-orange flash
  on the body and a burst sprite at the hit point.
- `lookAt(p)`: slow heavy turn (upper body leads by up to ~25 deg, legs follow; ~6 s for 90 deg). `setYaw(r)` snaps.
- `ringBells(dur = 1.4)`: attack telegraph. Hammer rattles between the bells (7.5 Hz), arms rise, eyes flare.
  `ringing` getter. `onCue = (cue, opts) => ...` receives `giant.bell` per hammer strike and `giant.groan` on defeat.
- `aimPoint(out)`: the face centre. `worldPos(part, out)` for effects: `eyes`, `bellL/R`, `hammer`, `key`,
  `shoulderL/R`, `elbowL/R`, `hipL/R`, `kneeL/R`, `ankleL/R`, `torso`, `pelvis` (R is the giant's right, -X local).
- Idle life is automatic: sway, breathing, key turning, gears, eyes scanning, bells trembling, steam from two stacks.

**Viewer** `world-test.html?cam=street|chase|high|giant|ref|town|sea|back&t=3&mood=1&ref=1&rigs=1&health=0`;
`__world.set({cam, t, mood, ref, rigs, health, look:'x,z', ring:1, hit:n, slam:p})` steps to t at 1/60 and returns
`{calls, tris, worldCalls, worldTris}` (main pass). `__world.advance(s)`, `__world.world`, `__world.giant`.
```sh
node tools/shots.mjs "world-test.html?t=3" --shot street="__world.set({cam:'street'})" --shot slam="__world.set({slam:1,t:3.4})" --out captures/world
```
Budget (main pass, world alone): 12 to 18 draw calls, 137k to 186k triangles depending on view; giant ~22 calls, ~26k.
