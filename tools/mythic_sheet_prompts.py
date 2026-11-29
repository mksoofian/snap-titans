#!/usr/bin/env python3
"""Write the four-view model-sheet prompts for the six level-1 models (Snap Titans mythic line) and the jobs file.

usage: python3 -I tools/mythic_sheet_prompts.py [--version 1] [--only id,id]
Writes art/concept/mythic/models/<id>/sheet-prompt.txt (version 1) or sheet-prompt-v<N>.txt, and
art/concept/mythic/models/jobs-sheets.json (or jobs-sheets-v<N>.json) for tools/image_jobs.py.
Sheet layout = tools/cut_4view.py convention: 2x2, top-left FRONT, top-right BACK, bottom-left LEFT side (nose to the
viewer's left), bottom-right RIGHT side (nose to the viewer's right). Sizes come from src/sandbox/data.ts VEHICLES and
embers-spec.json greybox, so the model can later be cut along the game's module boxes.
"""
import argparse, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MOD = os.path.join(ROOT, 'art/concept/mythic/models')
BAT = os.path.join(ROOT, 'art/concept/mythic/battle')

LAYOUT = """LAYOUT: ONE wide landscape image, 1536 x 1024, a 2x2 grid of four equal 768 x 512 cells with NO borders, lines or frames between them. Top-left cell: FRONT view (the {front} toward the viewer). Top-right cell: BACK view (the rear toward the viewer). Bottom-left cell: LEFT SIDE view, the {front} pointing to the VIEWER'S LEFT. Bottom-right cell: RIGHT SIDE view, the {front} pointing to the VIEWER'S RIGHT. Mirror rule: in the FRONT view the {thing}'s own right side is on the viewer's left; in the BACK view it is on the viewer's right.{mirror}

SAME SCALE IN ALL FOUR CELLS (most important): exactly {s} px per metre in every cell. In every cell a thin straight dark-grey GROUND LINE runs across the cell 470 px below the cell's top edge, and the {feet} stand exactly on it. The highest point is at the same height in all four views (within 1 %), and every feature sits at the same height in every view. Each view is centred left-right in its cell, with clear empty margin all round; nothing touches or crosses a cell edge, nothing is cropped, views never overlap."""

CAMERA = """CAMERA: TRUE ORTHOGRAPHIC elevations, level and square-on, like an engineering drawing rendered in colour: no perspective, no three-quarter angle, no tilt, NO top view, NO underside view. Plain flat very light grey background (#E9E9E9), even soft studio light from the front, no cast shadows, no floor texture, no scenery.

NOT ALLOWED: no text, letters, numbers, labels, logos, insignia text or watermark; no people or crew; no muzzle flash, smoke, fire, flame, sparks, dust, debris, rubble, shell casings or motion blur; no second object; no existing film, show, game or toy design."""

VEH_STYLE = """STYLE: the SAME vehicle as the approved picture, redrawn clean for building a 3D model: grounded military game-asset CG, satin painted armour plates with crisp bevelled edges, readable panel lines, bolts, hatches, grab handles and lamps, light edge wear only (no thick mud, no splatter, no rust streaks), bold readable silhouette. Muted military armour (olive drab, field grey, dark gunmetal steel) with the machine colour {colour} on the big panels and stripes. Small hazard stripes may be yellow-and-black. ABSOLUTELY NO ORANGE OR AMBER anywhere: all marker lamps and headlights are white or pale blue, no orange glow, no warm glow."""

REFS_VEH = """REFERENCE IMAGES: reference image 1 is the approved picture of this vehicle: copy its LOOK exactly (shapes of the parts, armour style, colours, details), but NOT its camera angle, firing pose, smoke, mud or ground. {ref2}The numbers below are the vehicle's real proportions and OVERRIDE the picture wherever they differ: lengths, heights and where the big parts sit must follow them."""

MODELS = {
 'kitsune': dict(colour='cobalt blue', front='nose', thing="vehicle", feet='six tyres', s=80, ref='kitsune-battle-mil-v2.png',
  mirror=" The vehicle is left-right symmetric: the RIGHT SIDE view is an exact horizontal mirror image of the LEFT SIDE view.",
  title="KITSUNE, an original 6x6 armoured fox-scout truck with a rack of nine missile-launcher tails, in VEHICLE (driving) mode",
  body="""PROPORTIONS (metres, at 80 px per metre):
- Total length 7.5 m (600 px): armoured hull 6.0 m long (480 px), the nine tails reach 1.5 m (120 px) behind the hull's rear face.
- HULL: a long fox-wedge armoured body, 3.0 m wide between the wheel sets, its underside 0.6 m and its flat roof 3.1 m above the ground (248 px). The nose is a low angular fox wedge with the cobalt-and-white chevron muzzle plate and two slit windscreens, as in the picture.
- WHEELS: exactly SIX big off-road tyres, THREE on each side, 1.6 m diameter (128 px), all standing on the ground line: one axle near the front, two close together at the rear, spaced as in the picture, under flared armoured fenders. Fenders and tyres make the total width 5.0 m (400 px) in the front and back views.
- FOX MASK on the front of the roof (2.1 m wide, 1 m tall, top 4.1 m = 328 px above ground): two pointed triangular ear sensor fins at the front roof corners with camera lenses, and between them the small remote roof gun turret, barrel pointing straight FORWARD and level (stowed).
- NINE-TAIL RACK: ONE round turntable plate (1.8 m) on the rear half of the roof, centred 1.4 m behind the hull's middle. From this ONE rack rise exactly NINE identical segmented launcher tails, each ending in a square four-tube missile pod, as in the picture. They fan out side to side like a half-open hand fan and sweep backward, all tips at most 5.3 m above the ground (424 px), the rearmost tips 1.5 m behind the hull.
  - FRONT and BACK views: all NINE tails countable and evenly spread like a fan, from the outermost pair leaning far out sideways to the centre tail straight up; tip-to-tip spread 6.0 m (480 px).
  - SIDE views: the tails overlap into one curved bundle rising from the rack and sweeping up and back, pods pointing back and up.
- Side missile bay doors CLOSED (flush cobalt-striped armour panels), roof antennas short and upright, spare wheel and roof basket as in the picture.
COUNT CHECK: exactly 9 tails on 1 rack, exactly 6 wheels (3 per side), 2 ear fins, 1 roof gun. Kitsune is BLUE: no orange anywhere."""),
 'behemoth': dict(colour='brick red', front='blade', thing="vehicle", feet='two crawler tracks', s=60, ref='behemoth-battle-mil-v1.png',
  mirror=" The vehicle is left-right symmetric: the RIGHT SIDE view is an exact horizontal mirror image of the LEFT SIDE view.",
  title="BEHEMOTH, an original twin-cab armoured tracked bulldozer with two up-curving horn rams, in VEHICLE (driving) mode",
  body="""PROPORTIONS (metres, at 60 px per metre):
- Total length 11 m (660 px) from the rear of the tracks to the horn tips.
- TRACKS: two long armoured crawler track pods, each 9 m long (540 px), 2 m wide and 2.5 m tall (150 px), flat on the ground line along their whole length, with big drive sprockets and road wheels and the brick-red side skirts of the picture. They sit far apart: the total width over both tracks is 10 m (600 px) in the front and back views.
- HULL between the tracks: 6 m wide, 5 m long, from 0.8 m to 3.8 m above the ground (top at 228 px), set 0.5 m toward the rear. On its top the TWIN CABS: two identical armoured cab pods side by side with a low saddle gap between them, each with two narrow windscreens and brick-red armour, as in the picture.
- STACKS: two thick vertical exhaust stacks (the mortars, STOWED pointing straight UP, not firing), 1.2 m wide, rising from the engine deck behind the cabs, tops 5.6 m above the ground (336 px), 2.1 m behind the hull's middle, one on each side.
- BLADE: a split dozer blade, two halves each 3 m wide and 1.5 m tall, side by side across the front, lower edge on the ground line, 0.3 m in front of the track fronts.
- HORNS: on the top of each blade half a thick polished hydraulic ram reaches forward and 35 degrees UPWARD, ending in a heavy ribbed steel tine that CURVES UP like a bull's horn, tip about 3.2 m above the ground and 1.2 m ahead of the blade. Both horns curve UP, never down or sideways.
- Rear deck rails, ladder and side ladder as in the picture.
COUNT CHECK: 2 tracks, 2 cabs, 2 stacks, 2 blade halves, 2 up-curving horns. Behemoth's colour is a deep brick red, never orange."""),
 'aspidochelone': dict(colour='muted violet', front='bow', thing="vehicle", feet='road wheels', s=38, ref='aspidochelone-battle-mil-v1.png',
  mirror=" The vehicle is left-right symmetric: the RIGHT SIDE view is an exact horizontal mirror image of the LEFT SIDE view.",
  title="ASPIDOCHELONE, an original armoured submarine carried on a heavy wheeled road cradle, with two big hex-plate shell wings, in VEHICLE (driving) mode",
  body="""PROPORTIONS (metres, at 38 px per metre):
- Total length 18 m (684 px): stern propulsor pods 3 m + pressure hull 12 m + bow cannon pod 3 m.
- PRESSURE HULL: a round armoured submarine hull, 4 m in diameter, 12 m long, centre line 4.2 m above the ground (from 2.2 m to 6.2 m), riveted dark steel with violet bands and portholes as in the picture.
- ROAD CRADLE: two heavy box-girder beams under the hull, 8 m long and centred under it, 4.6 m wide over both, from the ground to 2.2 m, with exactly SIX axles (a group of three at the front, a group of three at the rear) of big off-road tyres, about 1.4 m diameter, all on the ground line, and hydraulic struts holding the hull.
- BOW: the hull's front end holds the bow cannon behind CLOSED armoured bow doors (stowed): a blunt round armoured nose cap 2.4 m wide, 3 m long, centred 4 m above the ground.
- SAIL: a short armoured conning tower on top of the hull just forward of its middle, 2.4 m wide and 3 m long, top 8.3 m above the ground (315 px), with the drum launcher built into it (hatches CLOSED); only a short periscope and two short antennas above it, nothing above 9 m.
- STERN: two ducted propulsor pods side by side at the rear, each 1.8 m wide and 2.4 m tall with a ringed duct, propeller and a violet dive fin with yellow-black hazard stripes, centred 4.2 m above the ground.
- SHELL WINGS: two very large shell wings, each a 10 m long, 5 m wide armoured raft of interlocking violet HEXAGON plates (0.6 m thick). Each hangs from a hinge rail along the top of the hull (6.2 m up) and covers one side of the hull like a huge flared side armour, tilted 15 degrees out from vertical, its lower edge about 1.4 m above the ground, just above the tyres. FRONT and BACK views: the two wings form a wide A-shape over the hull, total width about 7 m (266 px). SIDE views: the near wing's hexagon plates cover most of the hull side.
- All missile hatches CLOSED.
COUNT CHECK: 1 hull, 1 sail, 2 stern pods, 2 hex-plate wings, 12 tyres (6 per side)."""),
 'ladon': dict(colour='jade green', front='cab', thing="vehicle", feet='tyres', s=55, ref='ladon-battle-mil-v1.png',
  mirror=" The vehicle is NOT symmetric: the crane boom sits on its RIGHT half and the grab arm on its LEFT half. In the LEFT SIDE view the grab arm is nearest the viewer with the boom behind it; in the RIGHT SIDE view the boom is nearest the viewer with the grab arm behind it. The OUTLINES of the two side views are mirror images; heights and lengths are identical.",
  title="LADON, an original armoured military crane truck with a telescopic hook boom and a hydraulic grab arm, in VEHICLE (driving) mode",
  body="""PROPORTIONS (metres, at 55 px per metre):
- Total length 12 m (660 px) from the rear outrigger beam to the boom head.
- CARRIAGE: an 8 m long, 3 m wide armoured truck chassis, centred 0.6 m behind the vehicle's middle, on exactly TWO axles of very big off-road tyres (about 1.6 m diameter), one near the front and one near the rear as in the picture, all tyres on the ground line.
- CAB AND WINCH BODY: 3 m wide, 7 m long, from 1.2 m to 4.2 m above the ground: the armoured two-window cab with jade-green panels and the grenade launcher cups at the FRONT, the slewing deck with the big winch drum and engine box behind it, as in the picture.
- OUTRIGGERS STOWED: two outrigger beams (3.5 m across) folded tight across the front bumper and the rear end, 0.8 m above the ground, jack legs pulled UP, foot pads clear of the ground.
- HOOK BOOM, stowed: a big box-section telescopic boom (1.8 m square, 9 m long, jade-green stripes) on the RIGHT half of the deck, root on the slewing deck 2.2 m behind the middle and 5.1 m above the ground, pointing FORWARD and raised only 8 degrees, its head reaching 4 m past the cab front, top of the head about 7 m above the ground (385 px). The hook block hangs short and tight under the boom head, cable taut.
- GRAB ARM, stowed: a hydraulic excavator-like arm on the LEFT half of the deck, folded flat along the deck (6 m long, top about 5.8 m above the ground), its three-claw grab closed and pointing forward beside the boom.
- No cutting torch, no flame, no welding tool anywhere.
COUNT CHECK: 4 tyres (2 per side), 1 boom with 1 hook, 1 grab arm with a 3-claw grab, 2 stowed outrigger beams, NO torch."""),
 'phoenix': dict(colour='gold', front='beak nose', thing="helicopter", feet='landing skids', s=40, ref='phoenix-battle-mil-v2.png',
  mirror=" The helicopter is left-right symmetric: the RIGHT SIDE view is an exact horizontal mirror image of the LEFT SIDE view.",
  title="PHOENIX, an original armoured military helicopter with a gold beak-shaped nose, PARKED on its skids",
  body="""PROPORTIONS (metres, at 40 px per metre):
- Fuselage 13 m long: cockpit and cabin pod 6 m + tail boom 7 m.
- COCKPIT POD: 6 m long, 2.5 m wide, from 0.8 m to 3.4 m above the ground; big framed windscreen and side cabin door as in the picture. The NOSE is a pointed, slightly down-hooked GOLD BEAK with two small round sensor lenses, as in the picture.
- LANDING SKIDS: two straight skids flat on the ground line, on short struts, under the pod.
- CHIN PACK: a small chin gun turret and rocket box under the beak, just clear of the ground, pointing forward (stowed).
- SIDE FANS: two ducted thrust fans (1.2 m diameter) on short stub wings, one each side of the pod 1.85 m from the centre line, 2 m above the ground, axes pointing forward.
- TAIL BOOM: 7 m long, 0.8 m wide, 1.2 m tall, at 2.8 m height, ending in the ducted anti-torque fan with a tall fin and a small horizontal tailplane.
- MAIN ROTOR, stopped and readable: hub on a short mast on the cabin roof, 3.6 m above the ground, 1.2 m forward of the pod's middle. FOUR long slim blades set in a PLUS shape: one pair straight across the helicopter (14 m tip to tip: 560 px wide in the FRONT and BACK views), one pair straight along it (in the SIDE views a long level line reaching 7 m forward and 7 m back from the hub, above the tail boom). Blades plain dark grey with small gold tip bands.
- Gold (#d29c16 deep gold) on the beak, nose panels, cheek stripes and a band on the tail boom; everything else muted olive-grey armour. NO red, NO flame decals, NO fire, NO orange anywhere: Phoenix is gold and never burns.
COUNT CHECK: 4 rotor blades, 2 skids, 2 side fans, 1 tail fan, 1 gold beak, no flame."""),
}

RIDGEBACK = """ORTHOGRAPHIC 4-VIEW 3D MODEL SHEET of the RIDGEBACK, an ORIGINAL giant burrowing monster for a grounded, mature military game: a living alien creature of rock and metal under a hide like cooled black slag, standing still on four legs.

""" + LAYOUT.format(front='head', thing='monster', feet='four feet', s=19,
                    mirror=" The monster is left-right symmetric: the RIGHT SIDE view is an exact horizontal mirror image of the LEFT SIDE view.") + """

PROPORTIONS (metres, at 19 px per metre):
- Total length 35 m (665 px) from the tail tip to the front of the head; 12 m wide (228 px) over the legs; 15 m tall (285 px) to the top of the ridge.
- BODY: a long low heavy MOUND, 10 m wide, 22 m long, from 2 m to 10 m above the ground, covered in overlapping black slag SHINGLES (thick cracked plates like cooled lava crust and basalt) with thin lines of molten ORANGE glow between the shingles.
- RIDGE: a high saw-edged crest of tilted, jagged ROCK PLATES along the whole spine, 4 m wide, from the body's top (10 m) up to 15 m, 20 m long, the plates leaning slightly back like the teeth of a saw. Dark basalt, no glow on the plates' faces.
- HEAD: a BLUNT WEDGE-shaped digging head of rock and fused dark steel, 9 m wide, 6 m long, from 1 m to 7 m above the ground at the front, low and flat-fronted like a plough. It has NO face: only two NARROW horizontal ORANGE SLITS for eyes, no mouth, no jaw, no teeth, no nostrils.
- CORE: ONE round armoured core plate set into the top of the body at the front end of the ridge, just behind the head, glowing the brightest orange through a split in it. Visible in the FRONT view and in both SIDE views.
- LEGS: exactly FOUR short, thick legs (front pair just behind the head, rear pair two thirds back), each ending in a broad flat SPADE-shaped digging foot like a shovel blade, all four feet flat on the ground line.
- TAIL: a short, thick, blunt tail of slag shingles, 5 m wide and 8 m long, at 2 to 6 m height, ending in a blunt rock tip.
- Patches of half-digested dark steel (bent girders, crushed plate) fused into the hide; ash-grey dust in the cracks.

STYLE: grounded game-asset CG with crisp readable shapes: cracked black slag, dull rough basalt, dark steel. Molten orange is the ONLY colour and the only glow: the cracks between shingles, the two eye slits and the one core (brightest). No other colour, no gold, no blue, no green.
NOT A lizard, NOT a dragon, NOT a dinosaur, NOT a turtle: no scales, no wings, no horns, no claws, no clear face, no big round eyes, no teeth, no gore.

""" + CAMERA

def vehicle_prompt(mid, m, greybox):
    ref2 = ("Reference image 2 is the game's grey-box of this vehicle (plain boxes): the vehicle's lengths, heights and the "
            "positions of the big parts MUST follow it exactly; take nothing else from it (no grey boxes, no colours). ") if greybox else ''
    return (f"ORTHOGRAPHIC 4-VIEW 3D MODEL SHEET of {m['title']}, for building a game 3D model.\n\n"
            + REFS_VEH.format(ref2=ref2) + "\n\n"
            + LAYOUT.format(front=m['front'], thing=m['thing'], feet=m['feet'], s=m['s'], mirror=m['mirror']) + "\n\n"
            + m['body'] + "\n\n" + VEH_STYLE.format(colour=m['colour']) + "\n\n" + CAMERA + "\n")

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--version', type=int, default=1); ap.add_argument('--only')
    a = ap.parse_args()
    ids = ['ridgeback', 'kitsune', 'behemoth', 'aspidochelone', 'ladon', 'phoenix']
    if a.only: ids = [i for i in ids if i in a.only.split(',')]
    suf = '' if a.version == 1 else f'-v{a.version}'
    jobs = []
    for mid in ids:
        d = os.path.join(MOD, mid); os.makedirs(d, exist_ok=True)
        refs = []
        if mid == 'ridgeback':
            text = RIDGEBACK + "\n"
        else:
            m = MODELS[mid]
            refs.append(os.path.join(BAT, m['ref']))
            gb = sorted(f for f in os.listdir(d) if f.startswith('greybox-') and f.endswith('.png'))
            gside = [f for f in gb if 'side' in f]
            pick = (gside or gb)[:1]
            refs += [os.path.join(d, f) for f in pick]
            text = vehicle_prompt(mid, m, bool(pick))
        pf = os.path.join(d, f'sheet-prompt{suf}.txt')
        open(pf, 'w').write(text)
        for letter in ('ab' if (a.version == 1 and mid in ('ridgeback', 'kitsune')) else 'a'):
            jobs.append({'id': f'{mid}-sheet-v{a.version}{letter}', 'stage': 1, 'prompt': pf,
                         'out': os.path.join(d, f'{mid}-sheet-v{a.version}{letter}.png'), 'refs': refs, 'orientation': 'landscape'})
    order = {'a': 0, 'b': 1}
    jobs.sort(key=lambda j: order[j['id'][-1]])  # every model's first variant before any second variant
    jf = os.path.join(MOD, f'jobs-sheets{"" if a.version == 1 else "-v%d" % a.version}.json')
    json.dump({'jobs': jobs}, open(jf, 'w'), indent=1)
    print('wrote', jf, len(jobs), 'jobs')
    for j in jobs: print(' ', j['id'], len(open(j['prompt']).read()), 'chars, refs:', [os.path.basename(r) for r in j['refs']])

if __name__ == '__main__':
    main()
