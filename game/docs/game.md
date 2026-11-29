# Game shell: boot, loop, drive mode, blasters, HUD

Files: `index.html`, `src/main.ts`, `src/core/input.ts`, `src/game/{game,squad,chase,blasters,modules,stubs}.ts`, `src/ui/{hud,icons,start}.ts`.
Modules are loaded with `import.meta.glob` on each `index.ts`; a missing or failing one becomes a stub (`stubs.ts`).

**URL:** `?manual=1` no rAF loop (tests step it) and no start overlay · `?w=960&h=540&dpr=1` fixed canvas · `?free=1` SNAP
full · `?cam=chase|low|high` · `?lead=1..5` · `?stubs=all` or `?stubs=world,fx,audio,camera,titan` forces stubs.

**`window.__snap`:** `ready` (promise) · `advance(s)` steps at 1/60 then renders once, returns the state · `state`
{mode, time, snap, lead, speed, pos, yaw, camera, giant, fired, landed, cues} · `startAssembly()` · `setCamera(name)`
· `keys({w:true, j:true})` hold keys (`{}` releases) · `tap('enter')` one press · `cues()` the cue log · `info()`
{calls, tris} · `game` · `hud`. `window.__ready = true` once loaded.
```sh
node tools/shots.mjs "index.html?manual=1&free=1&w=960&h=540" --shot fire="__snap.keys({w:true,j:true}); __snap.advance(3)"
```

**Modes** (`game.mode`): `drive` the game moves machines (Squad), camera (ChaseCam) and blasters. `assembly` and
`titan`: the game only ticks world, giant, blasters in flight, fx, audio and HUD, and calls `assembly.update(dt, t)`.
It never touches machine roots or the camera outside drive. Listen with `game.onMode.push((next, prev) => ...)`.

**For the sequence owner.** Export `createAssembly(ctx: AssemblyCtx): AssemblyLike` (or a promise of one) from
`src/titan/index.ts`. It is created on the first SNAP, then `start(info)` is called on every SNAP.
- `ctx`: `{ game, scene, renderer, camera, world, giant, fx, fxApi, audio, cue, director, rigs, slots, hud, input }`
  (`rigs[id]` all five, `slots[id]` their Vanguard slot, `director` = createDirector(camera) or null, `cue` logs too).
- `start({ lead, leadPos, heading })` when SNAP is pressed; mode is already `assembly`, meter reset, shots cleared.
- `update(dt, t)` every fixed tick in `assembly` and `titan`. Read `input.down('enter')`/`input.held('enter')` for skip.
- `game.endAssembly()` → `titan` mode (HUD shows giant bar + key prompts). Optional `scatter()`: called on Enter in
  titan mode; play it, then `game.backToDrive(at?)` (unfolds every rig to u = 0, re-forms the arrowhead, HUD back).
- `game.focus` (Vector3) is what world.update centres on; set it while you own the scene.

**HUD** (`ctx.hud`): `setMode('drive'|'assembly'|'titan'|'none')` · `setLetterbox(true|false|k)` · `showTapRing(x, y,
seconds)` canvas px, shrinks onto the target in `seconds` · `showSnapResult(perfect, combo)` "PERFECT SNAP" / "SNAP" +
"x3 COMBO" · `showCard(title, subtitle, seconds = 2.6)` · `hideCard()` · `hideTapRing()` · `setMarker(on, x, y, metres)`. The result flash sits in the bottom letterbox bar. All animation runs from
game time in `hud.update(dt)` (the game calls it), so captures are deterministic.

**Drive:** W/S throttle, A/D steer, Space hop, K dash (strike: hits the giant within ~48 m), J fire, 1-5 switch, C
camera, M mute, Enter SNAP at full meter. Wingmen fire in a staggered 3 s rhythm within 340 m of the giant, only while the player
is shooting (1.5 s after the last J).
Blasters (`game.blasters`): one pooled InstancedMesh per kind; muzzles are a rig's `muzzle` part if it has one, else
a per-machine vehicle-space point (`MUZZLE` in game.ts). Hits call `giant.hit`, `fx.sparks`, the `hit` cue (panned).
**Balance** (`game.ts` top): drive hits are weighted (lead per machine `LEAD_W`, wingmen 0.15), meter += pts × w × 0.011
(plus 0.01/s), giant −= pts × w × 0.0055 but never below 0.3 in drive: ~13 s of shooting fills the meter and leaves the
giant at ~55 %. Titan arm weapons: pts × 0.012 (the palm strike is the Titan's own 0.12). At 0 in titan mode: "Giant
down!" card and its groan, then it winds back up after 8 s (or on scatter). The giant rings its bells every 9 s within
230 m; `giant.bell`/`giant.groan` go through `game.cue`, panned. HUD: objective line for the first 12 s of each drive
session, a big "Enter Snap!" call for 2.2 s when the meter fills, a distance marker while the giant is > 130 m away.
Shadows: each machine casts from its 9 largest parts only (`SHADOW_CASTERS_PER_RIG`, main.ts); boot prewarms every
shader with one frame drawn with hidden objects shown.
