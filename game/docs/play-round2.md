# Snap Titans level 1: round 2 (owner playtest of 29 Nov)

The owner played the live build (https://snap-titans.vercel.app) on 29 Nov. This page is the brief for the next
round. It adds to `play-level1.md`; where the two disagree, this page wins. It is NOT in scope for the
"finish" run of 28 Nov (integration, playtests and fix rounds of the first playable).

## What the owner said (their words)
1. "You still need to upload the Tripo versions of the robots, right? They look like boxy currently."
2. "All the shooting looks the same. Need them to look more like rockets, bombs and real arsenal / weapons."
3. "Controls need to be more natural, maybe designed for an actual gaming controller. Difficult to see shooting
   sometimes when camera positioned directly behind some robots."
4. "Also not really clear Ladon and others really attacking or not."
5. "Round feels like it's about just for you to get chimera and click enter rather than actually defeating him.
   Should be possible without chimera but difficult. Also not understanding the use for bite or brace when we just
   need to click enter."
6. "We need better sound but that can come later."
7. "I also want the mega mech to be operable and for it to feel awesome and fun to grapple with the beast, with
   many weapons at my disposal optionally."

## Rulings (orchestrator, 29 Nov). Final unless the owner says otherwise.

### R4 Real models
- Vehicle phase: each machine shows its WHOLE Tripo low-poly model (`art/concept/mythic/models/<id>/tripo/`),
  uncut, fitted to the machine's footprint with one uniform scale, on top of the same collision and gameplay
  body. The code-built module machine stays as the fallback and as the thing that flies apart at the call.
- At the call the whole model is swapped for the modules under the call flash (one frame, no visible pop in size
  or place: same footprint, same heading).
- CHIMERA from real parts needs a cut by whole parts (loose shells per module, or Tripo segmentation at 40
  credits a model, which needs the owner's OK). That is model work with Blender and comes after this round.
- Design rules still hold: Kitsune blue with nine tails on ONE rack, Phoenix gold and no fire, Behemoth horns
  curve up, molten orange only on the Ember.

### R5 Every weapon looks and behaves like what it is
No two weapons share a projectile. Each has its own muzzle flash, projectile mesh, trail, flight path, impact
and (later) sound. Shots must be easy to follow from the chase camera: bright head, long trail, big impact.
| weapon | look and flight |
| --- | --- |
| Kitsune roof gun | fast autocannon: short blue-white tracer streaks, 8 a second, sparks on hit |
| Kitsune nine-tail salvo | nine rockets leave the rack one after another, fan out, curve in, white smoke trails, nine blasts |
| Behemoth stack mortars | slow thump, a fat shell on a high arc you can watch, ground shadow, heavy blast with dirt |
| Behemoth blade ram | no projectile: dust wedge, shock ring and a shove on contact |
| Ladon grab crusher | the arm reaches and clamps: sparks and chips while it holds; nothing flies |
| Ladon hook | a harpoon on a visible cable that stays taut while it anchors the Ridgeback |
| Phoenix chin gun | gold tracer lines from above (a strafing run reads as a line of hits on the ground) |
| Phoenix repair drones | small gold drones fly out to the target and back; never read as a weapon |
| Aspidochelone bow cannon | one big slow shell, flat path, muzzle blast ring, the hull rocks back, biggest single blast |
| Aspidochelone drum launcher | depth-charge drums lobbed in a short arc, they bounce once, then burst |
Tracers, trails and beams use no orange (white, blue, gold, grey smoke); explosions are real fireballs (see R14). Molten glow stays the Ember's.

### R6 Controls and camera: built for a gamepad, good on keyboard and mouse
- Gamepad (standard mapping, Gamepad API, hot-plug, prompts switch to pad glyphs on first pad input):
  left stick move; right stick camera and aim; RT fire; LT special; RB and LB next and previous machine (as
  CHIMERA: next and previous weapon); A hop (CHIMERA: tap ring and jump back); B brace; X grab or bite, and
  dig when Behemoth is at a trench marker; Y hold to call CHIMERA, tap for the breaker strike; R3 lock the
  camera on the Ridgeback; Start pause; rumble on hits, slams and locks.
- Keyboard and mouse: W A S D move; mouse looks and aims (pointer lock after the first click); left button
  fire; right button special; Q and E switch machine or weapon; Space hop; Shift brace; F grab or bite; Enter
  call and strike; 1 to 5 still pick a machine; the old J and K keep working.
- Movement is relative to the camera (push the stick where you want to go); vehicles turn toward it at their own
  turn rate. Aim is where the camera looks; the player aims every shot (see R11: no auto-aim).
- Camera: over the shoulder, raised and set to one side so the muzzle and the whole flight of a shot are on
  screen for every machine (tuned per machine; the helicopter and the submarine need their own). It pulls back a
  little while firing and when the Ridgeback is up. Lock-on frames the player and the Ridgeback together.
  Nothing of the player's machine may hide its own shots.

### R7 The squad visibly fights
- Every AI machine's attack uses the same weapon effects as the player's (R5), fired at a steady, visible rhythm.
- HUD squad rows show what each machine is doing right now in one word (FIRING, HOOKED, REPAIRING, DIGGING,
  MOVING, DOWN) and flash when it lands a hit; damage numbers on the Ridgeback take the colour of the machine
  that dealt them.
- Ladon is the test case: when it hooks or crushes, the cable or the clamp must be obvious from 80 m.

### R8 The fight is the game; CHIMERA is the best tool, not the win button
- The Ridgeback has core health. It dies when the core reaches zero, by any means.
- Without CHIMERA: possible but hard. Machines damage the core only while it is open (after a breach, after a
  slam, while Ladon's hook holds it up, after a stagger). Aim for a skilled vehicle-only win in 7 to 9 minutes
  with real risk of losing; the HUD line "CORE OPEN: needs CHIMERA" goes away.
- LINK still fills from damage and, with the trench, unlocks the call. Calling CHIMERA is a choice. As CHIMERA
  the fight is faster and bigger (aim 60 to 120 s of real fighting), not a single key press.
- The breaker strike is a finisher, not the win: it needs the core open AND the Ridgeback held (bitten or
  pinned); it takes a large share of core health (about 35 %), has a 10 s cooldown, and the kill comes when the
  core is empty. Pressed at the wrong time it says why ("Core is shut", "Pin it first").
- Teach each move the first time it matters with one short line that says WHY, not only which key.

### R9 CHIMERA is fully operable and fun to fight with
- Moves like a heavy beast under the same controls as R6. Weapons, picked with the bumpers or fired from their
  own inputs, each with its own cooldown shown on a weapon row in the HUD:
  gun pods (steady fire), stack mortars (arc, area), nine-tail salvo (burst, long cooldown), chin gun lance
  (gold, precise, core damage bonus), tusk charge (closes distance, staggers), shell guard (wings flare).
- Grapple: bite or grab at close range starts a hold. In a hold: wrench (timed presses force the core open),
  slam (throws the Ridgeback down, big stagger), or let go. The Ridgeback struggles: a meter drains unless the
  player answers its bucks; if it breaks free it counters.
- Brace has a clear job: braced at the moment of a ridge-slam or tail whip, CHIMERA takes no knock-back and
  gets a counter window (a free bite). The slam has a readable wind-up so brace can be timed.
- The Ridgeback fights back as an equal in this phase: ridge-slam, tail whip, burrow ambush under CHIMERA,
  and a break-out from holds. It must be possible to lose as CHIMERA by playing badly.

### R10 Sound
Better sound comes later (owner). Do not spend this round on it beyond keeping what exists working.

## Second note from the owner, 29 Nov (their words)
8. "There should [be] sights to shoot unique to the weapon type. Auto-aim and only allowing to shoot when nearby is
   lame."
9. "Would be great if we also got unique interactions, e.g. using the grapple hook to pull and tow the ridgeback
   against its will as it fights back and maybe even topples over as my team shoots and digs."
10. "Also needs the individual vehicles' standing modes / forms with alternate attacks for each character and
    unique melees."
11. "Rockets etc. need animations on impact, e.g. large fireball explosions, thuds, and blood or whatever wounding
    the enemy when a grapple lodges into the body etc."
12. On Blender: "Don't ask for blender. You can do [it] yourself." (Blender 5.2 is being installed on this Mac.)

### R11 You aim; every weapon has its own sight (replaces the aim-assist line in R6 and all auto-aim)
- The player aims every shot. No auto-aim and no "in range" gate for the player: any weapon fires at any time,
  at any distance, and the shot goes where the sight says (it may fall short, arc, or miss). On a gamepad a
  light slow-down of the sight over a target is allowed; nothing pulls the sight or bends the shot.
- One sight per weapon type, drawn in the HUD and, where it helps, in the world:
  autocannon and chin gun: a small open cross with a spread ring that grows while firing;
  rockets and the nine-tail salvo: a lock box that takes a moment to close on what you hold it over, one
  diamond per rocket locked (rockets fired without a lock fly straight);
  mortars and drums: a ground ring where the shell will land, with the arc drawn as a dotted line and the
  flight time, moved nearer and farther with the aim stick;
  bow cannon: a range ladder with drop marks, and a lead mark when the target moves;
  hook and harpoon: a line sight that shows cable reach and turns solid on a spot that will hold;
  melee: a short arc in front of the machine showing reach.
- Hits are judged where they land: core, wound, plate (reduced), ground (miss). Plates can be broken off.
- The AI squad still aims by itself, with visible lead and visible misses.

### R12 Things only one machine can do, and that change the fight
- Ladon's hook lodges in the Ridgeback's body and stays. With the cable taut Ladon can PULL and TOW: reverse
  to drag it off its line, keep it from diving, turn its head away from the squad or the wagons. It is a
  tug of war: the Ridgeback heaves back (a tension meter; too much snaps the cable, too little lets it dive
  and drag Ladon; Ladon's stabilisers down give grip but no steering).
- TOPPLE: hooked and pulled sideways while it takes heavy fire, or pulled across the trench the Behemoth dug,
  the Ridgeback loses its footing and rolls over. Toppled = belly and core exposed for a long window, the
  best opening in the vehicle fight. The squad's shooting and digging count toward it; the HUD shows a footing
  meter on the Ridgeback while a hook holds.
- At least one such interaction for each machine: Behemoth's trench trips it and stops burrowing along that
  line, and its blade shoves a toppled Ridgeback; Kitsune paints the spot where it will surface so mortars and
  drums land on the breach; Phoenix lifts a disabled machine out of danger; Aspidochelone's raised shell is
  cover the squad can stand behind, and blocks a ridge-slam.

### R13 Every machine has a standing form
- Each of the five can change between its vehicle form and a STANDING form (a walker / fighter stance built
  from the same modules: no new parts, parts fold and re-seat) with one press (pad: click the left stick or
  D-pad up; keys: V), about 1 s, usable in the fight. Vehicle form: fast, long-range weapons. Standing form:
  slow, tough, a different set of attacks and a melee of its own. The AI squad changes form by itself when the
  Ridgeback is close.
  | machine | standing form | alternate attack | unique melee |
  | --- | --- | --- | --- |
  | Kitsune | upright fox, tails fanned behind | tails fire singly as aimed sniper shots | pounce and claw rake: fast, three hits, leaps clear |
  | Behemoth | horned brawler on its track legs | mortars fire flat as a short-range shotgun blast | horn gore and blade uppercut: lifts plates, big stagger |
  | Ladon | long-armed crane giant | throws wagons and rubble with the grab | crusher grab: clamps a plate and tears it off |
  | Phoenix | winged walker (rotor folded as wings; no fire) | gold lance beam, charged | dive kick from a hop, then wing slash |
  | Aspidochelone | shell-backed turtle on four legs | drums rolled along the ground as mines | shell bash and a spin that knocks the Ridgeback's head aside |
- The standing forms must respect the module boxes and the combine: a machine returns to vehicle form before
  the call drive.

### R14 Hits you can feel (replaces "no orange on machine effects" for explosions only)
- Explosive weapons end in a real blast: a large fireball that rolls into black smoke, a ground shock ring,
  flying debris, a light flash on everything near, a scorch mark, camera shake by distance. Fire colours are
  allowed in explosions and muzzle flashes. Molten orange GLOW stays the Ember's alone (its body, cracks,
  breach and wounds), and no machine is painted or lit orange.
- Solid hits thud: a short freeze of 2 to 4 frames on heavy hits, the Ridgeback flinches toward the hit side,
  plates crack and fall, dust jumps off it.
- Wounds: the Ridgeback bleeds molten slag. A hit on flesh leaves a glowing wound that drips and spurts for a
  few seconds; the hook and harpoon stay lodged with slag running down the cable; torn-off plates leave a raw
  patch that takes extra damage. Wounds stay for the whole fight so the player can read their own work.
- Melee and grapple hits get the same care as shots: sparks, chips, slag, a flinch, a sound slot.

## Third note from the owner, 29 Nov (their words)
13. "Since we are only doing one level for now. Make it into a horde mode where after we learn to kill one, more
    start coming in waves."

### R15 Horde mode: the first kill is the lesson, then the waves come
- Wave 1 is the level as written: one Ridgeback, the prompts teach the tools (aim, hook and tow, trench, topple,
  standing forms, the call, the grapple). Killing it shows "FIRST KILL" for a moment, not an end card.
- Then waves, with no stop: a short breather (about 15 s: Phoenix repairs, the squad re-forms, CHIMERA splits back
  into the five unless the player holds it together), a wave banner, then the next Embers breach.
  Wave 2: one Ridgeback, hotter and faster, no prompts. Wave 3: two at once. Wave 4: two plus a Scuttler swarm.
  From wave 5 on it scales without end: more at once (never more than three Ridgebacks on the field; the rest
  queue), more core health, shorter tells, new mixes. Only Ember types that exist in the game appear; a new
  type joins the table when it is built.
- CHIMERA in the horde: LINK empties when CHIMERA is called and fills again from damage; CHIMERA lasts while its
  integrity and a slowly draining link charge hold, then splits (machines come back at the health they had).
  So the player chooses when to spend it. The trench stays dug; the deck is always the build site.
- Between waves the dead Ridgebacks stay as wrecks on the field (cover, obstacles, something to topple the next
  one over), up to a budget; the oldest sink away.
- Score: waves cleared, kills, time, best wave kept in the browser (localStorage). The end card on a loss shows
  them with "R: again". There is no win card; the goal is the next wave.
- Budget holds with three Ridgebacks, the squad and the effects on screen: under 300 draw calls, 600k triangles.

## Fourth note from the owner, 29 Nov (their words)
14. "Transformation should be simpler as we said and you don't take any damage during transformation. It's more of a
    cutscene while the game stands still."

### R16 Transformation is a cutscene; the world stands still (replaces R1 and R3 of play-level1.md for the teen cast)
- Applies to the default teen cast (`src/play/cast.ts` TEEN). `?cast=mil` keeps R1 / R3 exactly as before (call drive
  under fire, tap rings, covering fire, shell guard, build integrity, the 5 s park deadline).
- The call into CHIMERA is a frozen-world cutscene: enemies, projectiles, damage, timers, the horde clock, AI and player
  control stand still; only the combining machines, the cutscene camera, its effects and sound move. Nobody takes or
  deals damage. The HUD hides except a small skip prompt; one press skips cleanly to the end state.
- No call drive: the five are cut to their marks under a white flash. The build is short (5 to 7 s with the hero pose)
  and readable: a few big beats (the legs lock, the body and shield, the head and tail fan with the guns), each with a
  strong camera angle and a flash on the lock, then a hero pose and the name card, then the game runs again with CHIMERA
  live. Pieces never pass through each other in the shots shown (the baked, clearance-checked paths, played faster).
- No build integrity loss, no covering fire or tap rings, no deadline parking, no distance rule on the call.
- A machine changing form (vehicle and standing, about 1 s) takes no damage; the game keeps running for that one.
- Third stage, later: from CHIMERA a second call turns it into the GRAND TITAN (a standing combined giant) in another
  frozen cutscene. The hook is built and inert until the model `assets/play/teen/grand-titan.glb` exists; the prompt
  shows only when it does.

## Fifth note from the owner, 29 Nov (their words)
15. "change the HUD to be more kid-friendly and simplistic. It shouldn't be so complicated for them to follow. Maybe
    even the game mechanics should also be simpler too."
16. "for the clouds of smoke, maybe you can either make them more transparent or to dissipate pretty quickly."

### R17 Kid-friendly HUD, simpler rules, light smoke (teen cast only; `cast=mil` unchanged)
- Audience of the teen cast: children of about 6-10. The HUD is a few big, bright, rounded elements read at a glance
  (TV from the couch, small laptop): your robot (colour chip, name, chunky health bar, four team dots), ONE goal line of
  at most about five words with the button it asks for, the monster's name and one health bar with "HIT IT NOW!" while
  its core is open, a TEAM POWER meter (the old LINK) that becomes one big "TEAM UP!" button when full, and 3-4 big
  buttons (icon, one word, key or pad glyph) that dim and refill with no numbers. One arrow on the monster, an edge arrow
  when it is off screen, big pops only on strong hits, one-sentence tutorial cards shown once. No squad table, LINK %,
  trench pips, DIG markers, core timers or weapon row.
- Rules: "drive, shoot, punch, team up" with no hidden requirements. The monster can always be hurt; the glowing weak
  spot does more and an open core (breach, slam, stagger) is a bonus window, not a gate. No trench, tow, topple, footing,
  gather or plate-tear prerequisites. Each machine: FIRE, POWER, STAND UP / DRIVE, SWITCH; CHIMERA: FIRE, POWER (charge and
  smash), GUARD (plus the Grand Titan when its model exists). Slow wind-ups with a ground warning, generous hit boxes, a
  downed machine gets up by itself, you lose only when all five are down at once, then "Try again" restarts that wave.
  No auto-aim (R11 stands): sights are bigger and the body and weak spot are bigger targets.
- Smoke (explosions, fireballs, dust): light, see-through (about 0.4), small, gone within about 1-1.5 s; the bright
  fire core stays.
- The level card for the teen cast: "Level 1 · Sunny Gull Harbour".

## Sixth note from the owner, 30 Nov (their words)
17. "the way it transforms is the same as the military one. I thought we were just going to do a simpler, more
    transformer-like one... If it's simple to change, then let's update it."
18. "I don't see the [Grand Titan] or how you turn the Chimera into the full combination."

### R18 A simple combine made of the real models, and a ladder you can see (teen cast only; `cast=mil` unchanged)
- The CHIMERA combine is a short frozen-world cutscene (R16 rules stand: no damage, skippable, HUD hidden but skip) made
  only of the five teen vehicles and the CHIMERA model's parts: the vehicles race in, each leaps to its dock point and,
  under a flash in its colour, becomes ITS part, which snaps on with a clank. Fixed, learnable order: legs (Behemoth),
  body and fox head (Kitsune), crane arm (Ladon), shield (Aspidochelone), rotor and tail fan (Phoenix), the head wakes
  last (eye glint, roar), then the hero pose and the name card. 5-7 s. One sweeping camera, the harbour behind. No
  code-built boxes anywhere in the teen game's combine, CHIMERA or split.
- The reverse (wave won, CHIMERA broken, the giant's health out) is the same idea backwards in under 2 s; from the giant,
  a flash and the five drop out and land round it.
- Which machine brings which part is one table; a new teen CHIMERA model (`teen/chimera-teen.glb`, the same part
  convention) is used when the file is there.
- The forms are a ladder the player always sees: ROBOTS -> CHIMERA -> GRAND TITAN, the current step lit and the meter to
  the next one filling. The Grand Titan uses the same button as TEAM UP ("Team up again!"), is offered within about
  20-30 s of fighting as CHIMERA, and CHIMERA does not split before the player had the chance (it carries over into the
  next wave once). After the giant the ladder visibly goes back to ROBOTS.
- `phase=titan` and `phase=chimera` in the address start there (no version menu).
- Done: see play.md "Simple CHIMERA combine, split and the ladder (round 4)".

## Order of work
1. Controls, camera and sights (R6, R11): everything else is judged through them.
2. Weapons and impacts (R5, R14) and the squad's readability (R7).
3. Fight rules (R8), the hook, tow and topple (R12), then CHIMERA's moves and the grapple (R9).
4. Horde waves (R15).
5. Standing forms with their attacks and melees (R13).
6. Whole Tripo models in the vehicle phase (R4).
7. Later: CHIMERA and the standing forms from real parts (Blender cut by whole parts), sound.
