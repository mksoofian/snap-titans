# Foundation: kit, rigs, test page, screenshots

Reference machine: `src/machines/tremor.machine.ts`. Read it next to this page; copy its structure.

## Write a machine
One file `src/machines/<id>.machine.ts`, default-exporting a `MachineDef`. It is discovered automatically.
```ts
class Torrent extends BaseRig {
  constructor() {
    super('torrent', ['core']);
    // 1. build the VEHICLE pose (u = 0): pivots (joints/hinges) and baked parts
    const waist = this.pivot('waist', this.root, [0, 2, 0], [-90, 0, 0]);
    const b = new PartBuilder(PAL.paint.torrent);
    b.box([4, 3, 5], { at: [0, 1.5, 0], bevel: 0.3 });
    const cab = this.mesh('cab', b, waist);
    // 2. declare the fold: where each part goes, and when
    this.fold('core', { duration: 1.5, cues: [{ u: 0.05, cue: 'servo', part: 'cab' }] }, (f) => {
      f.to(waist, 0.1, 0.5, { p: [0, 0, 0], r: [0, 0, 0] }, outBack);
    });
    this.finish(); // applies u = 0, settles pistons
  }
}
export default { id: 'torrent', create: () => new Torrent() } satisfies MachineDef;
```
Pattern that worked for Tremor: author each part's geometry in **docked axes** in its parent's frame (+Y up, +Z the
Titan's front). Put joints in a chain (`hipR -> kneeR -> ankleR`), give the joints a vehicle rotation (Tremor's hips
are `[-90, 0, 0]`: the leg lies on its back) and key them to identity at u = 1. Geometry is written once; the joint
rotations make the vehicle. For L/R pairs write one `leg(side, s)` function with `o = (x) => x * s` for outer-side x.

Rules that bite (see ARCHITECTURE.md "Rig contract"): docked shape inside `TITAN.envelope[slot]` (check with
`__rig.partBounds()`), joints identity at u = 1, 6 to 12 cues, at least five staged moves, about 40 draw calls max
(Tremor: ~29 meshes, ~16k triangles). Every moving part is ONE baked mesh; never add raw THREE meshes per detail.

## Kit: `src/gfx/build.ts`
`new PartBuilder(defaultColour)`, then primitives. Common options `O`: `at` (centre), `rot` (Euler **degrees**),
`scale`, `c` (hex colour), `glow` (0..1 emissive: eyes, lamps), `seam` (force panel-line flag).

| call | what |
| --- | --- |
| `box([w,h,d], {bevel, taper:[sx,sz], shiftZ})` | bevelled box; taper/shift reshape the +Y face. Bevels are seams |
| `plate([w,h,t], {inset})` | armour plate in XY facing +Z with a raised inner panel |
| `wedge([w,h,d], {front})` | top slopes down toward +Z (front = kept height fraction) |
| `prism(points2D, depth, {axis, bevel})` | extruded polygon, chamfered. axis z: (x,y); x: (z,y); y: (x,z) |
| `cyl(r, h, {r2, axis, seg})`, `cone`, `sphere`, `capsule(r, len)`, `torus(R, r, {arc})` | round things |
| `tube(points, r)`, `taper(points, r0, r1)` | hoses; horns/tusks/spikes (radius r0 to r1) |
| `star(r, depth)` | gold five-point star facing +Z (one per machine) |
| `socket(r)` | gold docking ring, dark cross, glowing rim, facing +Z (`rot: [0, 90*s, 0]` to face sideways) |
| `vent(w, h, {n})`, `bolts(a, b, n, {r, dir, ring, ringR})` | grille facing +Z; bolt row or ring |
| `tread(len, r, w)`, `wheel(r, w)` | static tread loop (YZ plane) / wheel on X with hub |
| `frame(at, rot, fn)`, `mirrorX(fn(s))` | local frame; build twice mirrored in x (winding fixed for you) |
| `bake(mat)` / `geometry()` | one merged mesh (position, normal, color, fx) |

Moving multi-mesh bits: `new TreadLoop(mat, len, r, w, {at, rot, pitch})` (links really move; register with
`this.tread(t, parent)`), `this.piston(objA, [a], objB, [b], {r, sleeve, rod})` (sleeve at A, rod at B, both ends stay
attached and the rod slides; keep `sleeve + rod` > the longest distance, see Tremor's blade rams),
`this.wheel(obj, radius, 'x')` (spins with travel in `drive`).

## Materials: `src/gfx/materials.ts`
`RigMaterial` (one per rig, `this.mat`): vertex colours, 3-step ramp, crisp rim on the sun side, glow and the power
sweep (`fx` attribute: seams light up behind the front, glow areas brighten). `cel(color)` is the cached plain
version for scenery and the giant; `flat(color)` is unlit. Tuned for one warm low DirectionalLight + a HemisphereLight.

## Fold: `src/machines/fold.ts`
`f.to(part, u0, u1, pose, ease)`: between u0 and u1 the part moves to `pose` = `{ p, dp, r, s }` (p absolute in
the parent, dp relative to the u = 0 pose, r Euler degrees interpolated as Euler so you pick the direction, s scale).
Each channel holds between windows. Windows on the same channel of one part must not overlap (it throws and says
where); different channels may overlap, which is how you stagger. Example from Tremor:
```ts
f.to(g.hip, 0.07, 0.22, { p: [s * 3.4, 4.6, -6.6] }, outBack);   // split: halves slide apart
f.to(g.hip, 0.24, 0.56, { p: [s * 3.4, 13.6, 0] }, outQuad);     // rise ...
f.to(g.hip, 0.26, 0.6, { r: [0, 0, 0] }, backOut(1.3));          // ... while swinging upright, with overshoot
f.to(g.stack, 0.6, 0.76, { dp: [0, 0, -2.3] }, ratchet(4));       // stepped closure -> 'ratchet' cue
```
`f.span(u0, u1, (k, u) => ..., ease)` for any other pure effect of u. Eases (`src/core/ease.ts`): `outBack`,
`backOut(s)`, `backIn(s)` (anticipation), `elasticLite(amp, wobbles)` (plates that slam and ring), `ratchet(n)`,
`delayed(hold, e)`, `smoothstep`, `inOutCubic`, `outQuart` and more. `setFold` is pure: same u, same pose, any order.

`BaseRig` gives you: `parts` registry (every `mesh`/`pivot`/`piston` name), `setGlow`, `setPower` (front from the
slot envelope's bottom to top, in the rig's glow colour), `setGrip` (override for hands), `worldPos`, `drive`
(treads, wheels; override `onDrive(dt, speed, t)` for life, only on fold-tracked parts), `onFold(slot, u)` hook.
`src/core/timeline.ts`: `NumTrack`, `VecTrack`, `QuatTrack` (`.key(t, v, ease)`, `.at(t)`) and `Events` for cues.
`src/core/rng.ts`: `new Rng(seed)`, `noise1(x, seed)`. Never Math.random().

## Test page: `rig-test.html`
URL keys = `__rig.set({...})` keys: `m`, `slot`, `u`, `cam` (threeq front side back top low), `turn`, `zoom`,
`ghost` (envelope box), `titan` (all five at their anchors), `glow`, `power`, `grip`, `fit` (union|now), `drive`
(seconds of vehicle life at `speed`). `set()` renders and returns `{calls, tris, box}`. Also `__rig.partBounds(id)`
(per-part bounds in root space) and `__rig.THREE`.

## Screenshots: `tools/shots.mjs`
```sh
node tools/shots.mjs "rig-test.html?m=tremor" --shot veh="__rig.set({u:0,cam:'threeq'})" \
  --shot dock="__rig.set({u:1,cam:'front',ghost:1})" --out captures/tremor     # -> captures/tremor-veh.png ...
node tools/shots.mjs "rig-test.html?m=tremor&u=1" --no-shots \
  --eval "Object.entries(__rig.partBounds()).filter(([k,v]) => v.max[2] > 5.4)"     # numeric checks, no images
```
It starts its own Vite on a free port, uses headless Chrome on the M1 GPU (ANGLE/Metal; `--gl` prints the renderer),
waits for `window.__ready === true`, runs each snippet (expression or statements, may be async), waits two frames,
saves PNGs. Exit 1 on any console error, page exception or failed request. At most two run at once machine-wide
(lock dirs in the OS temp folder, stale after 10 min); a third waits. Options: `--size 960x540` (default), `--dpr`,
`--wait ms`, `--timeout ms`, `--log` (page console), `--eval js` (runs before shots). Works on any page that sets
`window.__ready`. Never start `npm run dev` or use browser tools; this is the only way to look.
