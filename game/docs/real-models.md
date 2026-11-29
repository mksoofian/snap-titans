# Real models (textured GLBs in place of block-outs)

A machine can swap its code-built meshes for a real model while keeping its rig: pivots, fold tracks, cues,
pistons, sockets and every part name stay the same. Tremor is the first (`src/machines/tremor.machine.ts`).

## Asset contract
- File: `public/assets/machines/<id>/<id>.glb` (served at `/assets/machines/<id>/<id>.glb`), plus an optional
  `<id>.model.json` report (bounds, triangles, atlas tiles; not read by the game).
- One mesh per rig group, named by group (`head`, `guardL`, `shinR` ...). Geometry is already in the rig's ROOT
  space at the VEHICLE pose (u = 0): metres, +x = the machine's left, y up, +z forward, identity node transforms.
- Attributes: position, normal, uv. One material with one base-colour atlas (JPEG). Other material data is ignored.
- Budget: a machine is about 40 draw calls and 40k triangles (Tremor's GLB: 18 meshes, 32,292 triangles after
  `tools/blender/tremor_decimate.py`; about 35-36k with its code parts. The undecimated 46,390-triangle GLB is in
  `.backup-real-models/public/assets/machines/tremor/tremor.undecimated.glb`; `tremor.model.json` still reports it).

## Loader: `src/machines/models.ts`
- `MODEL_IDS`: the machines that ship a model. Only these are fetched (add the id when the GLB lands).
- `preloadModels()`: loads them all once with three's GLTFLoader and caches geometry and texture. It never
  rejects. A missing or broken file logs `console.info` and that machine keeps its block-out (the capture tool
  fails on console errors, so the loader never logs one). It checks the GLB magic, because a missing file under the
  Vite dev server comes back as index.html with status 200.
- `getModel(id, rig.mat.cel, { glow })`: synchronous. It returns `{ meshes, material }` (new meshes that share the
  cached geometry, plus one material for this rig) or null.
- Every page that builds rigs awaits `preloadModels()` before its first `createMachine`: `src/main.ts` (in `boot()`,
  started in parallel with the module loading), `src/dev/rigtest.ts` and `src/dev/fxtest.ts` (top-level await),
  `src/dev/worldtest.ts` (in `loadRigs`). `window.__ready` is still set last, so `tools/shots.mjs` and
  `framepack.mjs` wait for the model with no changes. Loading finishes before the simulation starts and does not
  depend on time, so runs stay deterministic.
- `window.__models`: `{ stats, probe(url) }`. `stats` holds the load time and triangle count per machine.
- URL flag `?blockout=1` turns real models off on every page.

## How groups attach (see `useModel()` in tremor.machine.ts)
Build the block-out as usual, then BEFORE declaring the fold call `useModel()`:
1. `MODEL_ATTACH` maps each group to the rig part it rides on (several groups may share a part: Tremor's rear
   bellies ride the thighs, the front bellies the front hull sections, the belts the shins).
2. Each group mesh is added under its part with the inverse of that part's root-space matrix
   (`inverse(rootInv * part.matrixWorld)`), so at u = 0 it sits exactly as authored and then follows the fold.
3. The block-out meshes that were replaced keep their node (names, worldPos, cue anchors, children) but draw
   nothing: an empty geometry plus an invisible material. `visible = false` would hide the model child too.
4. `MODEL_HIDE` lists block-out parts with no counterpart in the model. They get `visible = false` and stay in the
   rig as anchors (Tremor: the tread loops and sprockets, now the model's belt, and the side flaps). The hidden loops
   and sprockets are taken out of drive(); main.ts never gives a hidden mesh a shadow-caster slot.
5. Parts that only exist in code stay as they are (Tremor: the pelvis block, the blade rams, and `snoutSocket`, a
   horn socket that closes the open snout once the horn has lifted off; it is not drawn at u = 0). With the model the
   blade rams start on the shin (the pod) and end on a small `ramMountL/R` block (not drawn at u = 0).
   Carriers drawn only while folding (both modes): `podStrutL/R` (hull front to pod top, u 0.06-0.52, holds the pods
   while the hull is lifted clear) and `neckRamL/R` (pelvis block to the back of the head, u 0.004-0.87).
6. `useModel()` returns the model meshes, so the fold can also key a model mesh against its part (`dp` in the
   part's frame). Tremor: the tread pod sits 0.6 m higher on its knee than the block-out pod (`shinL/R` dp, model
   only), the front belly retracts into the front hull, the rear belly clamps flush behind the thigh.

## Look: `src/gfx/modelMaterial.ts`
`ModelMaterial` is the RigMaterial cel shader (toon ramp, sun-side rim; the post chain draws the ink outline) with
the atlas as the colour. It binds the rig's own `cel` uniforms, so `setGlow` and `setPower` need no extra code.
- Glow: `getModel(..., { glow: GlowBox[] })` marks root-space boxes (vehicle pose, optionally per group) in the
  `fx` attribute. Inside a box, gold or amber texels dim when the lights are off and glow with setGlow (Tremor:
  eyes and the eight socket rings).
- Power: behind the front, seam texels (much darker than the atlas blurred at mip bias 3, so panel lines on any
  paint) and glow texels light in the machine's glow colour. The travelling band is the same as on the block-outs.
- Belts: `getModel(..., { belt: ['trackL', 'trackR'] })` sets fx.y = 1 on those groups: no seam glow, and a shading
  wave at link pitch runs along the loop with `material.travel.value` (the rig's drive distance).
- `material.sat.value` (default 1.0) scales the atlas saturation.

## Rebuild the asset
`tools/blender/tremor_web_glb.py` (in `snap-titans/`, not in `game/`). Usage is in its header:
```
nice -n 10 /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python tools/blender/tremor_web_glb.py -- <lowpoly.glb> <mapping.json> <out.glb> [--scale 16.27] [--zoff 0.565] [--atlas 2048] [--preview <dir>]
```
The part-to-group table the game uses is `art/models/tremor/tripo/map/mapping_game.json` (mapping_final.json plus
the game-fold cuts below). Scale 16.27 and z offset 0.565 are unchanged. If you change scale or offset, check
`rig-test.html?m=tremor&u=0` against `&blockout=1` and update the glow boxes in tremor.machine.ts.

Builder options added for the fold (backward compatible): a cut may carry `"only": ["chassisL"]` (it then splits
only the pieces that currently carry one of those groups), and `bellyL` / `bellyR` are optional groups (kept when
a mapping assigns them, so the GLB has 16 or 18 meshes).

## Tremor's leg pose with the model (2026-11-20)
- Under-hull: tripo_part_0, 5 and 57 are cut at the front/rear hull seam (glTF z = -0.09, the same seam as parts 1
  and 8). Rear piece = `chassisL/R`, rides the thigh; front piece (the block under the neck) = `bellyL/R`, rides
  the front hull section (`guard`). Uncut, the 10 m belly hung below the knee behind the shin in the leg pose and
  the knee would bend into it when the Titan walks.
- Unsure parts, settled in the leg pose: 31/51 (pod top rear blocks) stay shin, 80 and the tail of 26 (dark strip
  in the hull/pod gap) stay shin (belt and pod both ride the knee, so shin or belt moves the same; on the thigh 80
  would cut through the pod top during the split), 20/42 (front side hubs) stay guard (they read as the guard's
  socket on the upper thigh).
- Docked numbers: hips at x +-3.6 (was 3.4: the model is wider), knees y 7.4, ankles y 0.8, feet flat, the
  front hull slides 6.5 m up the thigh so the star (right) and vent (left) panels show below it. The leg shape is
  inside `TITAN.envelope.legs` (x +-6.13, y 0.02..14.19, z -2.8..5.36), nothing below y = 0 at any u.
