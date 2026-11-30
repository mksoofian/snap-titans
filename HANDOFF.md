# Snap Titans: current state (29 Nov 2026, on the "homehub" Mac)

Read this part first; everything below it is the older note from the move of 28 Nov and is kept for the setup facts.

- Live build: https://snap-titans.vercel.app (auto-deploys from `main` of github.com/mksoofian/snap-titans; `vercel.json`).
- The brief with the owner's playtest words and rulings R4 to R15: `game/docs/play-round2.md`. How to run, keys, flags, test API: `game/docs/play.md`.
- Since 29 Nov evening the TEEN cast (concept B) is the game's default; `?cast=mil` shows the military cast, which is now placeholder only.
  Teen handoff page (master for teen art): https://claude.ai/artifact/7iaaTorhbU5s4CRQGVx9ye , copy in `art/concept/exo/HANDOFF.md`.
- In the teen game now (round 3, docs in `game/docs/play.md`, rulings R16 R17 in `play-round2.md`): daytime harbour; five teen vehicle
  models (Tripo, single view each; `tools/blender/teen_vehicles.py`); five teen robots as standing forms (`machines/teenrobot.ts`);
  CHIMERA built in a 6 s frozen cutscene; Grand Titan (26 m, `tools/blender/grand_titan.py`, `src/play/grandtitan/`, `game/titan.ts`)
  called from CHIMERA; kid HUD (`ui/kid.ts`) and simple rules (`KID` in `game/rules.ts`); light quick smoke. Assets in `public/assets/play/teen/`.
- Round 4 (29 Nov night, after the owner's first teen playtest; R18 in `play-round2.md`): start page is a version menu (Titan Team / Strike Force;
  keep BOTH versions, never let one replace the other); no military box modules anywhere in the teen game; vehicle-to-robot change is a rear-up +
  colour wipe + unfold (`machines/teenstyle.ts`); combine is the five teen vehicles each becoming its part (`combine/teencut.ts`, `TEEN_DOCKS`);
  teen CHIMERA model from the owner-picked picture A (`art/concept/exo/chimera/`, `tools/blender/chimera_teen.py`, `teen/chimera-teen.glb`);
  ROBOTS -> CHIMERA -> GRAND TITAN ladder on the HUD, Grand Titan about 70 s into a first game. Tripo that night: 100 more credits, balance 1,195.
- Round 5 (30 Nov; owner rulings R19-R21 "for the TEEN cast" and the military session's R19-R23 in `play-round2.md`): melee-first fighting.
  Teen: robots run fast, PUNCH combos and own styles (`game/robotfight.ts`, `machines/styles.ts`); CHIMERA tail whip, grapple pull, claw frenzy,
  no bite (`game/chimerafight.ts`, `chimera/whip.ts`); Grand Titan runs, flies, five weapons, mega spin double kick (`game/titanfight.ts`);
  first-person view as an option (C, `fxcam/fpview.ts`); HUD about 20% of the screen; one control table in `docs/play.md`; start card waits for models.
  TWO sessions share this folder: this one owns the teen cast, "Snap Titans continuation" owns `cast=mil`; coordinate before editing shared files,
  one side commits for both.
- Tripo: 400 credits spent on 29 Nov evening (5 vehicles, Grand Titan, its split); balance 1,295. Owner OK'd credits "as needed" for this build.
- Not done: no person has played it; gamepad labels unseen; sound pass; no teen picture or model of the beast form (CHIMERA is the
  29 Nov model); crane truck far side lumpy; Grand Titan ankle/elbow seams and shoulder guard grazing the wing in the finisher;
  monster reads small and dark next to the giant; `scratch in .work/round3/`.
- MILITARY game (`?cast=mil`, "Strike Force"), 29 Nov evening, owner's seventh note = rulings R19 to R23 in `game/docs/play-round2.md`:
  faster movement and dash; CHIMERA bite replaced by tail whip, grapple pull, claw mash, paw pin (`game/milmelee.ts`); standing-form
  brawling with five move sets and first person (`game/milbrawl.ts`, `machines/milstyles.ts`); TITAN, the standing giant after CHIMERA,
  from a real Tripo model (`public/assets/play/titan-model.glb`, `tools/blender/titan_model.py`, source in
  `art/concept/mythic/models/titan/tripo/`; code `src/play/miltitan/`, `game/miltitan.ts`): spin double kick, forearm rotor saw, flight,
  five blasters. Tripo balance 1,095; no approved credits left. Open: nobody has played it by hand or with a pad; first person is hard
  to read (hit flash fills the view); kicks are washed out by effects; standing forms have no elbows or knees; night scene is dark.
  Two sessions share this checkout (teen and military): tell the other before long edits to game/index.ts, fxcam, ui.
- Military standing-form consistency pass (30 Nov, owner: "Military mode standing characters still not consistent"): one rule set for
  all five (reach, block, armour, signature refill, dash attack), elbows and knees, olive / grey paint with colour only on stripes, one
  third-person camera rule, first person on all five, small hit effects, AI brawls on all five. Audit and before/after sheets in
  `.work/round2/consist/`. Open: feet slide (no foot planting), AI brawl counts still spread about 3x, Behemoth and Phoenix first person
  weak, knee gaps, night scene dark, peak 286 draw calls (limit 300). The standing forms are still code-built; real models would need
  five new pictures and about 500 Tripo credits (owner then said "Build real models": done, see next line).
- Military standing-form MODELS (30 Nov): five real Tripo models replace the code-built standing forms in `cast=mil`
  (`public/assets/play/mil/<m>-stand.glb/.json`, `tools/blender/mil_stand_model.py`, `machines/milrobot.ts`; URL `milstand=0` = old forms).
  Pictures `art/concept/mythic/battle/<m>-stand-mil-v1.png` (Tripo's free image tool), Tripo parts in `art/concept/mythic/models/<m>/stand/`,
  500 credits, balance 355. Open: in-game colour reads khaki/pale; Kitsune has 8 tails not 9; Ladon mirrored (claw on left); Aspidochelone
  is a biped but its moves were written for four legs; feet slide; first-person views not re-checked after fixes; nobody has played it.
- This Mac: Node 22 in `~/.local/node/bin` (not on PATH), `gh` in `~/.local/bin`, Blender 5.2.5 and Chrome in /Applications.
  Scratch in `.work/round2/`. Check with: `npx tsc --noEmit` and the bot run in `game/docs/play.md`.

---

# Snap Titans: moving the work to another computer

Written 2026-11-28 by the Claude session on the laptop. Everything the project needs is on this SSD.
The few files that lived only on the laptop are copied into `.work/handoff/`.

## What the other computer needs

| Need | Why | Must have? |
|---|---|---|
| A Mac (the SSD is APFS), ideally Apple silicon | The installed build tools in `game/node_modules` are for Apple silicon. On an Intel Mac run `npm ci` in `game/` once (needs internet). | Yes |
| Claude desktop app, signed in to the same account | Runs the agents | Yes |
| Node 22 and Python 3 | Build, tests, tools | Yes |
| Google Chrome | `game/tools/shots.mjs` takes its screenshots with it | Yes |
| Blender 5.2 in `/Applications` | Cutting Tripo models into game parts | Only for model work |
| BrowserOS neo, signed in to Tripo | Paid Tripo steps | Only for new Tripo work |
| Codex app | New concept pictures | Only for new pictures |

## Steps

1. On the laptop: wait until Claude says the runs are stopped, then eject "Mac Soofian" in Finder.
2. Plug the SSD into the other Mac. It must mount as `/Volumes/Mac Soofian`.
3. In Terminal on that Mac, make the short link the scripts use (one line):
   `mkdir -p ~/Documents/Games/Unreal01 && ln -s "/Volumes/Mac Soofian/CODING/GAMES/snap-titans" ~/Documents/Games/Unreal01/snap-titans`
4. Open the Claude app, start a Code session in `~/Documents/Games/Unreal01`, and say:
   **"Read snap-titans/HANDOFF.md and continue Snap Titans."**

## For the Claude session that picks this up

- Copy `.work/handoff/memory/*` into your own memory folder first (project notes, the owner's working
  preferences, design rules, credit rules). `project-snap-titans.md` is the full history; its last entries are the current state.
- If this Mac's user name is not `mr.soofian`, the path `/Users/mr.soofian/Documents/Games/Unreal01/snap-titans`
  inside the workflow scripts and reports is wrong: replace it with this Mac's link path (constant `P` at the top of each script).
- Workflow scripts: `.work/handoff/workflow-scripts/`. Run ids from the laptop cannot be resumed here: start new runs.
  The scripts read earlier agent reports from `Unreal01/.claude/snap-titans-resume/`: copy `.work/handoff/reports/*.json` there.
- Preview config: `.work/handoff/laptop-config/launch.json` (entry `snap-titans-play`, port 5195; Vite root must be the
  REAL path `/Volumes/Mac Soofian/...`, not the link). Never use port 5193.
- Skills the model work reads: `.work/handoff/skills/` (copy to `~/.claude/skills/` if they are not there).
- The spec is `game/docs/play-level1.md` (see "Rulings of 28 Nov"). Scratch goes in `.work/`, never `/tmp`.
- Rules that still hold: Tripo credits and deploys need the owner's OK in their own words; original IP only;
  never write into `art/concept/exo/`; work only inside this folder on the SSD.

## State when the laptop stopped (28 Nov 2026, 22:22)

All runs were stopped at a clean point: no agent was mid-edit. Reports of every agent of the day:
`.work/handoff/reports/reports-2026-11-28.json` (claims, not proof).

**Checked by the laptop session itself**
- `npx tsc --noEmit` in `game/`: 0 errors.
- Baked combine plan `game/public/assets/play/chimera-plan.*`: fast pace, 11.73 s, 35 parts.
- `node tools/combine_clearance.mjs --plan public/assets/play/chimera-plan.json`: 0 pairs deeper than 0.10 m
  (deepest 0.057 m), 0 parts in the ground, 0 pops. This is the fixer's own tool; an independent checker agreed
  with it on the earlier bake but has NOT re-checked this one.

**Done on 28 Nov (agent claims)**
- Owner feedback turned into rules: `game/docs/play-level1.md`, section "Rulings of 28 Nov" (R1 fast transition,
  R2 no pass-through, R3 fighting during the build).
- Six builders finished: machines, combine + CHIMERA, Ridgeback, level, game + HUD, effects + camera + sound.
  Two of them report a cold-start bot win (112 s and 125 s game time); Enter to CHIMERA about 15 s.
- Path fixer: the old bake had a shell wing 2.5 m inside the crane boom; the new one passes R2.

**Not done**
- Independent re-check of the new bake (was started, stopped after a minute; it only reads).
- Integration of the six builders' work, the four playtests, the fix rounds. Nobody has opened `play.html`
  in a browser since the builders finished.
- Machines passing through each other during the call drive: not measured.
- No one has listened to the sound.
- The 25 s sandbox plan still fails R2 (not used by the level).

**How to continue**: run `.work/handoff/workflow-scripts/snap-titans-level1-finish.js` (independent clearance
check, integrator, four testers, fix and re-test). Do NOT re-run `snap-titans-level1-resume.js`: it would redo
the prep and the builders. Sandbox snapshot from before the last fix round: `game/.backup-sandbox-2026-11-28-2207/`.

**Real 3D models**
- Tripo models (full and low-poly) for all six are in `art/concept/mythic/models/<id>/tripo/` and are good.
  Tripo balance: 1,795 credits. All paid steps approved so far are finished; nothing is pending in Tripo.
- The cut into game parts failed on looks for all five machines, so `manifest.json` lists only the Ridgeback.
  Read `.work/resume/models/NOTE-cut-machines-not-in-manifest.md` before touching the models. Next step there:
  cut by whole parts instead of slicing (free route first; Tripo segmentation at 40 credits a model needs the owner's OK).
