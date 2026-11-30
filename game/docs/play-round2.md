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

## Seventh note from the owner, 29 Nov (their words; about the MILITARY game, `cast=mil`)
19. "The zords mobility needs to be less sluggish"
20. "Chimera bite attack should be discarded. Instead it's a tail whip that strikes opponents and if they are out of hit
    [distance], it whips and throws the grapple around the enemy and pulls them to you and then you can do more [damage]
    by clawing them by spamming the melee button"
21. "The megazord should also have more weapon types to choose from." "When you press an attack button it makes the
    Zord do a mega spin double kick." "I also want the megazord can be a bit nimble and take flight" "Maybe there can
    also be a melee weapon activated that puts the helicopter blades running on the forearm"
22. "Basically I want the standing bots including the megazords to play as if natural for them to fight in hand to hand
    combat and certain blaster are helpful but ancillary. Maybe even make this ... more like a 1st person perspective
    if that'll deliver a better experience"
23. "Each zord and each one [of] their forms as well as the different combinations should each bring unique styles,
    attacks and types of attacks"

Rulings R19 to R23 apply to the military cast (`cast=mil`, "Strike Force"). The teen cast (default, kid rules R16 to R18)
must play exactly as before unless a line says otherwise: both versions are kept.

### R19 Quick on their feet
- Every machine answers the stick at once: vehicles reach top speed in about 0.6 s and stop in about 0.4 s, turn about
  twice as fast as now, and top speeds go up (light machines most; the order stays Kitsune > Phoenix > Ladon > Behemoth
  > Aspidochelone on the ground). Standing forms stride fast, strafe and back-step at near full speed and have a short
  dash / side-step on a button (brief, with a small cooldown; it dodges a telegraphed hit). CHIMERA trots and turns like
  a big cat, not a barge: about 1.6x its current walk and turn, with a pounce dash.
- The camera, the leg solver and the enemies' aim must keep up (no foot sliding beyond what there is now, no camera
  lag that hides where you are going). Ridgebacks get a small speed rise so they are not left harmless.

### R20 CHIMERA: the tail whip replaces the bite
- The bite is gone (no jaw attack, no "BITE NOW" prompt, no bite sound). The melee button is the TAIL WHIP: the tail fan
  sweeps round in a fast arc that hits everything in reach in front (damage, a shove, a crack sound, a trail).
- If the aimed enemy is beyond whip reach (up to about 60 m) the same press throws the grapple line from the tail: it
  wraps the enemy and reels it to CHIMERA's feet (big bodies are dragged and stumble; small ones fly in), leaving it
  stunned in claw range for about 3 s.
- CLAWS: while an enemy is in claw range, every further press of melee is a claw swipe (left, right, left, each press one
  swipe; faster presses, faster swipes, a small damage ramp to a finisher every fifth swipe). Mashing is the point.
- The brace counter's reward becomes a free instant whip + pull instead of the bite.
- The old grapple (hold, wrench, slam, struggle, breaker strike) stays, but as a PAW PIN, not a jaw grab: keep the melee
  button held (0.35 s) on an Ember in claw reach that is reeling (just pulled in, staggered, toppled, or the one a perfect
  brace countered) and both front paws press it down; then the wrench ring, the slam, the bucks and the breaker strike as
  before (built for `cast=mil` this way: a tap is a claw swipe, a hold is the pin, so the mash never pins by accident).
- Built (cast=mil, 29 Nov): F / X melee, X / D-pad down (or Space / A) pounce; numbers in game/rules.ts CHIM_MELEE; see
  play.md "Mobility and the tail whip (R19, R20)".

### R21 The standing giant ("megazord"): spin kick, forearm rotors, flight, more weapons
- The military cast gets its standing combined giant, TITAN, as the step after CHIMERA (same ladder idea as the teen
  Grand Titan). Until a real model exists it is code-built from the five machines' models.
- Moves: MEGA SPIN DOUBLE KICK on an attack button (a jumping spin, two kicks, the second launches); ROTOR BLADES, a
  melee stance with Phoenix's blades spinning on the forearm (a saw: held contact grinds, swings slice); punches and a
  grab-and-throw; a shield bash. Blasters are a short weapon row of four or more distinct types (shoulder cannons,
  mortar rain, tail-launcher salvo, hook shot, beam), useful but weaker per second than the fists.
- Nimble: side-step, jump, and FLIGHT on a button (rotor pack: lift off, fly and strafe, dive kick on landing; a fuel bar).
- Done (cast=mil, 29 Nov): TITAN on the real model (titan-model.glb) after CHIMERA (V / L3 when its meter is full; a 2.6 s
  skippable transition), fists first (hook punch / shield fist / knee, hammer, grab + throw, shield bash, block with a
  perfect-block counter, dash, jump), MEGA SPIN DOUBLE KICK (G / Enter / Y), ROTOR BLADES saw stance (V), flight with fuel and
  the dive kick, five blasters (rotary cannon, tail salvo, hook shot, mortar rain, shield beam); first person on C; see
  play.md "TITAN, military (R21)". Not yet played by a human.

### R22 Hand to hand first; first person
- Every standing form and both giants are built to brawl: light attack chains (3 hits), a heavy, a launcher or grab, a
  dash attack, block. Melee does clearly more than the guns at close range; guns are for the approach, flyers and
  finishing. Enemies have reactions you can read (flinch, stagger, knock-down).
- First person: a cockpit view for standing forms and giants (the machine's fists, forearm and weapons in view, a thin
  canopy frame), toggled with a key and a pad button, with the over-shoulder view kept. Tried on one machine first and
  judged by the owner before it spreads.

### R23 Nobody plays alike
- Each machine, in each of its forms, and each combination has its own style: its own reach, speed, chain, heavy and
  signature (Kitsune fast kicks and tail-launcher flicks; Behemoth slow grabs, headbutt, blade slam; Ladon hook whips and
  throws; Phoenix aerial dives and rotor slashes; Aspidochelone shield bashes and shell spins). No two share a move set.
- Done for the five military STANDING FORMS (R22 brawling + first person polished on Kitsune, R23 move sets): see play.md
  "Standing-form brawling and first person, military (R22, R23)". CHIMERA and TITAN: not in that piece.
- Done (consistency pass, 29 Nov): the owner played Strike Force and wrote "Military mode standing characters still not
  consistent." The five standing forms now share one rule set (reach, refill, armour, block + counter, dash attack), one
  camera rule, a first-person eye that works on all five, toned-down hit effects, elbows and knees on all five, vehicle
  colours, and AI that stands up on all five: play.md "Standing-form consistency pass (military)".
- Done (standing-form models, 29 Nov): the owner said the standing characters were still not consistent, then "Build
  real models". All five military standing forms are now real models from new segmented Tripo meshes (one node tree
  each, about 25-30k triangles, 2.3-2.5 MB), driven by the same Pose channels, so every move, the walk, block, dash and
  first person play as before; a missing file keeps the code-built form: play.md "Military standing-form models".

### R20 for the TEEN cast (owner playtest ruling, 30 Nov; teen CHIMERA only, `cast=mil` keeps its own R20 above)
Owner: "Chimera bite attack should be discarded. Instead it's a tail whip that strikes opponents, and if they are out of
hit distance, it whips and throws the grapple around the enemy and pulls them to you, and then you can do more damage by
clawing them by spamming the melee button." "The mobility needs to be less sluggish." Each form brings its own style;
hand to hand is the natural way to fight, blasters are helpful but ancillary.
- No bite and no charge-and-smash. The main button (left click / RT, also F / X) is the TAIL WHIP: the beast hops and
  spins once with the green dragon tail lashed out long (the blue booms fan out), a bright arc trail, a crack; every
  monster the tail sweeps through is struck (hit-stop, sparks, a short stagger), Scuttlers under it die. About 0.5 s,
  chained left / right by pressing or holding.
- The same button when the monster under the sight is OUT of whip reach (up to 70 m): GRAB. The crane arm's dragon head
  throws the grapple, the cable coils round the monster and yanks it across the ground to CHIMERA's claws (about 1 s).
  A shallow one (a bulge, a dive just begun) is pulled up first; a deep one: "TOO DEEP!". No holding, no tension meter.
- While it is held (3.6 s, cable on): every press is one front-claw swipe, faster presses faster swipes (cap about 6 a
  second), then a two-claw finisher throws it away and the cable lets go. The best damage CHIMERA has.
- POWER = wing-gust pounce (leap onto the monster, stomp ring); GUARD = shell guard; BLAST = wing-pod guns (weak); DASH
  = a short bound (1.2 s refill). CHIMERA reaches its top speed in about 0.3 s and turns to the stick in about 0.3 s.
- Kid HUD: WHIP (GRAB / CLAW!), POWER, GUARD, BLAST, DASH; tips "Too far? WHIP grabs it!" and "Mash to CLAW!".
- Done: see play.md "CHIMERA fighting (R20)".

### R19 for the TEEN cast: robots fight hand to hand, quick on their feet (owner playtest ruling, 30 Nov; the five machines' vehicle and standing robot forms only; `cast=mil` keeps its own R19 above)
Owner: "The zords mobility needs to be less sluggish." "I want the standing bots ... to play as if natural for them to
fight in hand to hand combat and certain blasters are helpful but ancillary." "Each zord and each one of their forms ...
should each bring unique styles, attacks and types of attacks."
- Mobility, for a child: robots run at about 75-85 % of their vehicle's speed (was 42 %), reach it in about 0.25 s, turn
  to the stick in about 0.2 s, move relative to the camera with strafing and back-stepping (legs go where you push, the
  body turns to the monster while fighting), stop at once with a skid. DASH on its own button (Space / pad A): a short
  burst in any direction with brief invulnerability, refills in 1 s; Kitsune and Phoenix jump with the stick centred,
  Phoenix glides holding it. Vehicles: quicker acceleration, braking and steering, a BOOST on the DASH button, and lamps /
  barriers never stop a machine (they shiver and wagons hop as it passes). Animation keeps up: run gait with a flight
  phase, the stride matched to the speed (planted feet stay put), lean into the run, a skid stop.
- Hand to hand first. In robot form the main button (left click / pad RT, also F / pad X) is PUNCH: mashing or holding it
  plays the robot's 3-4 hit combo with a finisher; each strike steps toward the monster in front within a generous cone
  (a lunge on a melee hit; no gun auto-aim, R6 / R11 stand), hit-stop, sparks, knock-back / stagger on the finisher,
  damage pops. POWER (right click / LT) = the robot's signature special on a refill. The third button (Shift / pad B) is
  the blaster, clearly weaker per second than fighting up close (Aspidochelone has GUARD there instead).
- Each robot its own style (moves, rhythm, reach): Kitsune fast (claw flurry, dash-through slash, backflip kick, nine-tail
  spin); Behemoth heavy (shield slam, horn uppercut, ground pound with a shockwave, armour, horn charge that carries the
  monster); Ladon reach (crane jabs, hook swing, grab and throw, chain hook that yanks it in); Phoenix aerial (hover jump,
  glide, wing slashes, rising spin, dive kick, flaming dive bomb); Aspidochelone defender (shield bash, returning shield
  throw, shell slide, GUARD with a timed counter bash, shell cannonball roll). Each vehicle a trick on BOOST: ladder
  swing, plough ram, crane hook swing, strafing run, bow ram.
- Kid HUD: PUNCH, POWER, BLAST (or GUARD), DASH big; DRIVE and SWITCH small; vehicles FIRE, POWER, BOOST, STAND UP,
  SWITCH. Cards "Mash PUNCH!" and "DASH to dodge!". The bot, the scripted first-time player and the AI teammates fight in
  melee with each robot's own moves.
- Done: see play.md "Robot fighting (R19)".

### R21 for the TEEN cast: the Grand Titan fights hand to hand, flies, and has weapons to choose (owner playtest ruling, 30 Nov; the teen Grand Titan only; `cast=mil` keeps its own R21 above)
Owner (the "megazord" is the GRAND TITAN; that word is never used in code or on screen): "The megazord should also have
more weapon types to choose from." "When you press an attack button it can make it do a mega spin double kick." "I also
want the megazord to be a bit nimble and take flight." "Maybe there can also be a melee weapon activated that puts the
helicopter blades running on the forearm." "Basically I want the standing bots including the megazord to play as if
natural for them to fight in hand to hand combat, and certain blasters are helpful but ancillary." "The mobility needs to
be less sluggish."
- Nimble: a 26 m giant that runs (about 15 m/s, full speed in about 0.3 s, turns to the stick in about 0.25 s), strafes
  while facing the monster, a side-step DASH (1 s refill) and a real JUMP; a run cycle with arm drive and lean, a landing
  squash, planted feet that do not slide.
- FLIGHT: hold JUMP (or press it again in the air): the wing blades swing up into a helicopter rotor over the head, heel
  thrusters burn, it hovers, flies fast with a lean, climbs and sinks, strafes, up to a ceiling, on a fuel meter that
  refills on the ground; from the air a DIVE KICK onto the monster and air-to-ground blaster shots; a ground thump on
  landing. The chase camera follows it up.
- Hand to hand first: PUNCH mashed is a combo (crane jab, shield bash, knee, then the MEGA SPIN DOUBLE KICK: a leap, a
  full turn in the air, two kicks, hit-stop, shockwave, the monster flies back). KICK does the spin double kick at once
  (also PUNCH while dashing or jumping). Melee hits lunge onto the monster in front (no gun auto-aim, R11 stands).
- Weapons on a WEAPON button (one press cycles): FISTS (the combo), ROTOR BLADES (the wing blades spin as a disc on the
  right forearm: fast multi-cut slashes, a charged throw that comes back), SHIELD (bash and slam, a returning throw, GUARD
  just before a hit = a counter), CRANE CLAW (long reach grab, lift and slam or throw), DRAGON BLASTER (bolts and a charged
  beam, weaker per second than any melee weapon). POWER stays the wing-blade whirl, the FINISHER stays.
- Kid HUD: a big weapon badge, PUNCH (in the weapon's look and word), KICK, POWER, JUMP / FLY big; GUARD, DASH, WEAPON
  small; cards "Mash PUNCH!", "Hold JUMP to fly!", "WEAPON changes your power". The bot and the scripted first-time player
  use them.
- Done: see play.md "Grand Titan fighting (R21)".

## Order of work
1. Controls, camera and sights (R6, R11): everything else is judged through them.
2. Weapons and impacts (R5, R14) and the squad's readability (R7).
3. Fight rules (R8), the hook, tow and topple (R12), then CHIMERA's moves and the grapple (R9).
4. Horde waves (R15).
5. Standing forms with their attacks and melees (R13).
6. Whole Tripo models in the vehicle phase (R4).
7. Later: CHIMERA and the standing forms from real parts (Blender cut by whole parts), sound.
