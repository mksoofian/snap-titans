# Effects, post and camera director (`src/fx`, `src/camera`)

```ts
const { fx, render, resize } = createFx(scene, renderer, camera);   // src/fx/index.ts
const dir = createDirector(camera);                                  // src/camera/index.ts
// each frame (real dt):  const k = dir.update(dt);  sim(dt * k);  fx.update(dt * k);  render(dt);
```
`render(dt)` uploads the effects and draws scene + effects + post to the screen (do not call renderer.render). It owns
tone mapping (Khronos Neutral, `fx.post.toneMapping()` to change). `resize(w, h)` after `renderer.setSize`.
Deterministic: `fx.reset(seed)` clears everything and reseeds. Whole layer = 7 overlay draw calls + debris (1 + shadow).

**One-shots** (positions are world `Vector3`, copied): `sparks(at, dir, {count, speed, spread 0..2, life, size, color})`,
`ring(at, {radius, ground, normal, width, life, color, intensity})` (faces `normal`, else the camera),
`dust(at, {radius, count, life})`, `debris(at, {count, speed, size})`, `steam(at, dir, {count, speed, size, life})`,
`arc(a, b, {color, life, jitter, width, branches})`, `glint(at, {size, color, intensity, life})`,
`burst(at, {radius, rays, color, color2, life})` (put `at` behind the hero), `light(at, {color, intensity ~90, range, life})`,
`mistWave(at, dir, {width, speed, count})`, `flash(k, color)`.
**Composites**: `dock(at, {color, normal, power 0..1, size})` = sparks + glint + rings + arcs + light + chroma kick;
`impact(at, {power, radius})` = ground rings + dust + debris + sparks + light + radial kick. Shake/hit-stop are the director's.
**Attached** (return a handle with `stop()`, `alive`; objects are read every frame, offsets/dirs in their local frame):
`trail(obj | () => Vector3, {color, width, length s, offset, intensity})`, `thruster(obj, {offset, dir, length, radius,
color})` and `waterJet(obj, {offset, dir, length, radius})` (both also `setThrottle(k)`; water foams where it meets y=0),
`arcLink(a, b, opts)` (a/b: Vector3 read live, Object3D or function), `emitter('mist' | 'embers', obj, {offset, size, rate})`.

**Post** (`fx.post`): kicks decay by themselves: `flash(k, color)`, `chroma(k)`, `radial(k, worldPoint?)`. Levels ease to
the target: `letterbox(0..1, instant?)` (2.39:1 at 1), `tint(color, k)`, `speedLines(k, worldPoint?, color)`,
`vignette(k)`. Also `ink(on | 0..1, color)` (default on: depth silhouettes + creases; effects are drawn after the ink),
`bloomLevel(strength, threshold, radius)` (threshold 1.15: only HDR > ~1 glows), `saturation(k)`, `reset()`, `bench(n)`.
Colours handed to effects are hex; effects use HDR internally so they bloom; scene emissive needs > ~1.2 linear to bloom.

**Director**. A shot: `{ name, at?, dur, from?, to?, ease?, keys?: [{t, pos, look, fov, roll, ease}], orbit?, frame?,
yawOnly?, blend?, blendEase?, handheld?, on? }`. `pos`/`look` are `[x,y,z]`, `Vector3` or `(out, s) => out` (follow
moving things); with `frame: obj` they are in its local frame. `orbit: {center, radius, height, from, to (deg, 0 = +Z),
radius2?, height2?, look?}`. `blend` seconds cross-fades from the previous shot (pos lerp, rotation slerp); else a cut.
Helpers: `follow(obj, offset)`, `onObject(obj, local)`, `mid(a, b, k)`.
Methods: `play(shots, {beats: [{t, shake, hitStop, fn}], onEnd})`, `cut(shot)`, `blendTo(shot, sec)`, `seek(t)` (pure,
no beats), `update(dt) -> timeScale`, `shake(amount ~0.3 dock / 0.7 landing, decay)`, `hitStop(sec, scale)`,
`timeScale`, `release()` (gameplay owns the camera again), `shotName`, `duration`, `handheld`, `shakeScale`.

```ts
// a timed shot list for the assembly (times in seconds from SNAP)
dir.play([
  { name: 'whip',  at: 0,   dur: 0.8, from: { pos: chase, look: follow(lead) , fov: 50 }, to: { pos: [14, 2, -38], fov: 44 } },
  { name: 'split', at: 0.8, dur: 1.5, blend: 0.2, orbit: { center: follow(tremor.root, [0, 7, 0]), radius: 26, height: 1, height2: 4, from: 70, to: 25 }, handheld: 0.4 },
  { name: 'land',  at: 2.3, dur: 1.0, from: { pos: [9, 1.3, 22], look: [0, 9, 0], fov: 48, roll: -4 }, to: { pos: [8, 1.6, 19], roll: 0 }, ease: outCubic },
  { name: 'rise',  at: 3.0, dur: 1.0, blend: 0.25, from: { pos: [30, 6, 40], look: follow(core, [0, 4, 0]) }, to: { pos: [24, 20, 30] } },
], { beats: [{ t: 2.4, shake: 0.75, hitStop: 0.08, fn: () => fx.impact(feet, { power: 1 }) }] });
```
Positions in shots are world space here; wrap the whole list in the Titan's frame with `frame: titanRoot` per shot.
Test page: `fx-test.html` (buttons; `?fx=<name>&t=s`, `?demo=s`, `?manual=1`, `?ink=0`, `?post=0`), `window.__fx`:
`reset() fire(name) step(s) demo(t) view(name) bench(n) fxCalls() info()`. Full mini-assembly demo: `src/dev/fxtest.ts`.
