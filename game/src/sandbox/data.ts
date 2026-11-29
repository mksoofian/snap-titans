/**
 * Snap Titans combine sandbox, piece 1: typed data (piece catalogue, vehicle socket maps, TITAN v2 socket map).
 * Design source: art/concept/mythic/combine-spec.json ("laws", "docking", "machines", "combos[6]" = TITAN v2).
 *
 * Conventions (ARCHITECTURE.md "Frame and units"): metres, tonnes, Y up, ground y = 0.
 * - Piece.size is [x width, y height, z length] in the piece's own vehicle orientation (its vehicle faces +Z).
 * - Placement.rot is [x, y, z] degrees applied as THREE.Euler(x, y, z, 'YXZ'): R = Ry * Rx * Rz.
 *   +x pitches the piece's +Z end DOWN, +y turns +Z toward +X, z rolls about the piece's own length.
 * - VEHICLES: placements around the machine origin (ground y = 0, faces +Z, right side at -X).
 * - COMBOS.TITAN_V2: Titan space, origin on the ground between the feet, faces +Z, right arm at -X
 *   (so the shield on the left arm is at +X). Feet on y = 0.
 * - COMBOS.CHIMERA_V2: beast space, origin on the ground at the centre of the four feet, faces +Z (head), right side at
 *   -X. Feet on y = 0. See the comment above its map for where it departs from the spec's blocks and why.
 * - A mirrored pair is ONE Piece (count: 2) placed twice (inst 0 and 1). Instance key = `${piece}#${inst}`, and the
 *   same 35 instance keys appear in the vehicles and in TITAN v2, so both forms are built from the same blocks.
 * Sizes the spec does not state are marked "// assumed".
 */
import { at, type Vec3 } from './math';
export type { Vec3 } from './math';

export type MachineId = 'ASPIDOCHELONE' | 'BEHEMOTH' | 'LADON' | 'PHOENIX' | 'KITSUNE';
export type Travel = 'core' | 'fly' | 'drive' | 'crane' | 'hop';

/** The Kitsune tail rack draws its nine tails as thin rods on its one base (still one piece, one mesh). */
export interface TailRack {
  n: number;      // tails on the one rack (law: always nine)
  len: number;    // rod length
  thick: number;  // rod section
  pitch: number;  // degrees the rods rise above the rack plate, pointing to the rack's -Z
  spread: number; // degrees from the centre rod to an outer rod
  base: number;   // spacing of the rod roots across the plate (outer to outer)
}

export interface Piece {
  id: string;
  machine: MachineId;
  kind: 'core' | 'module';
  name: string;   // as the spec words it
  short: string;  // label text
  size: Vec3;     // [x width, y height, z length] in its vehicle orientation
  mass_t: number; // per piece
  travel: Travel;
  collar: 'heavy' | 'light';
  hinge: 'none' | 'root' | 'mid' | 'slide'; // 'mid' = root hinge plus a middle joint (knee or elbow)
  count: 1 | 2;
  cockpit?: Vec3; // cores: local seat point
  tails?: TailRack;
}

export interface Placement {
  piece: string;
  inst?: 0 | 1;
  pos: Vec3;
  rot: Vec3;
  mode: string; // what it is in this form
  tag: string;  // short label
  /** Only for a piece with hinge 'mid' (track pod, bogie): its middle joint (knee or elbow), degrees. The +Z half turns
   *  about the piece's own X axis; + turns its +Z end DOWN (the same sense as rot's +x). The hinge line is on the outer
   *  face of the bend (its +Y face for a + knee), so the two halves stay joined along it. Default 0 (straight, as in
   *  every vehicle and in TITAN v2). Measured in measure.ts pieceBoxes, posed in assemble.ts (Pose.knee). */
  knee?: number;
}

export interface MachineInfo { id: MachineId; length_m: number; mass_t: number; color: string; what: string }

export const MACHINES: Record<MachineId, MachineInfo> = {
  ASPIDOCHELONE: { id: 'ASPIDOCHELONE', length_m: 18, mass_t: 80, color: '#6a4c9c', what: 'submarine on a wheeled cradle' },
  BEHEMOTH: { id: 'BEHEMOTH', length_m: 11, mass_t: 68, color: '#c4533b', what: 'twin-cab tracked bulldozer' },
  LADON: { id: 'LADON', length_m: 12, mass_t: 52, color: '#3a9469', what: 'crane truck, hook boom and grab arm' },
  PHOENIX: { id: 'PHOENIX', length_m: 13, mass_t: 10, color: '#d29c16', what: 'helicopter' },
  KITSUNE: { id: 'KITSUNE', length_m: 7.5, mass_t: 18, color: '#2d4ea6', what: '6x6 fox scout, nine-tail rack' },
};
/** Biggest to smallest (the spec's order). */
export const ORDER: MachineId[] = ['ASPIDOCHELONE', 'BEHEMOTH', 'LADON', 'PHOENIX', 'KITSUNE'];

export const PIECES: Piece[] = [
  // ---------- ASPIDOCHELONE 18 m / 80 t: 32 + 2x10 + 2x3 + 2x3 + 2x8 = 80 ----------
  {
    id: 'asp.core', machine: 'ASPIDOCHELONE', kind: 'core', short: 'pressure hull',
    name: 'Pressure hull with the sail (12 m long, 4 m wide, 32 t), shield hinge rail on both sides',
    size: [4, 4, 12], // height assumed = width (round hull, sail not modelled; the roof drum launcher stands in for it)
    mass_t: 32, travel: 'core', collar: 'heavy', hinge: 'none', count: 1,
    cockpit: [0, 0.8, 0.5], // assumed: control room under the sail, just forward of mid-hull (TITAN v2: 21.5 m up)
  },
  {
    id: 'asp.wing', machine: 'ASPIDOCHELONE', kind: 'module', short: 'shell wing',
    name: 'Shell wing (hex-plate raft, 10 x 5 m, 10 t, spaced composite armour)',
    size: [5, 0.6, 10], // thickness 0.6 m assumed
    mass_t: 10, travel: 'crane', collar: 'heavy', hinge: 'slide', count: 2, // slides on the hull rail, or crane/hop
  },
  {
    id: 'asp.gun', machine: 'ASPIDOCHELONE', kind: 'module', short: 'gun pod',
    name: 'Gun pod (bow cannon / drum launcher, 3 t)',
    size: [2.4, 2.1, 3], // assumed: 2.4 x 2.1 from the TITAN v2 front-view blocks, 3 m long
    mass_t: 3, travel: 'fly', collar: 'light', hinge: 'none', count: 2,
  },
  {
    id: 'asp.stern', machine: 'ASPIDOCHELONE', kind: 'module', short: 'stern pod',
    name: 'Stern pod (ducted propulsor with its dive plane, 3 t)',
    size: [1.8, 2.4, 3], // assumed: 1.8 x 2.4 from the TITAN v2 front-view blocks, 3 m long
    mass_t: 3, travel: 'fly', collar: 'light', hinge: 'none', count: 2,
  },
  {
    id: 'asp.cradle', machine: 'ASPIDOCHELONE', kind: 'module', short: 'cradle half',
    name: 'Cradle half (8 m closed box beam with steering wheels, 8 t, hinge at the root)',
    size: [2.1, 2.2, 8], // section assumed: 2.1 wide (front-view block), 2.2 high including wheels
    mass_t: 8, travel: 'drive', collar: 'heavy', hinge: 'root', count: 2,
  },

  // ---------- BEHEMOTH 11 m / 68 t: 29 + 2x12 + 2x4 + 2x2 + 2x1.5 = 68 ----------
  {
    id: 'beh.core', machine: 'BEHEMOTH', kind: 'core', short: 'twin-cab hull',
    name: 'Centre hull with the twin cab pods and engine deck (6 x 5 x 3 m, 29 t); the gap between the cabs is a saddle',
    size: [6, 3, 5], mass_t: 29, travel: 'core', collar: 'heavy', hinge: 'none', count: 1,
    cockpit: [-1.9, 0.9, 0], // assumed: high in the right cab pod, mid-length (TITAN v2: hip block, 16.4 m up)
  },
  {
    id: 'beh.track', machine: 'BEHEMOTH', kind: 'module', short: 'track pod',
    name: 'Track pod (9 x 2 x 2.5 m, 12 t, root hinge plus a flipper hinge in the middle, rocket bottles)',
    size: [2, 2.5, 9], mass_t: 12, travel: 'drive', collar: 'heavy', hinge: 'mid', count: 2,
  },
  {
    id: 'beh.blade', machine: 'BEHEMOTH', kind: 'module', short: 'blade half',
    name: 'Blade half (3 x 1.5 m, 4 t)',
    size: [3, 1.5, 0.5], // thickness 0.5 m assumed
    mass_t: 4, travel: 'crane', collar: 'heavy', hinge: 'none', count: 2, // crane or hop
  },
  {
    id: 'beh.horn', machine: 'BEHEMOTH', kind: 'module', short: 'horn ram',
    name: 'Horn ram (hydraulic ram with a tine that curves up, 2 t)',
    size: [0.6, 0.6, 2.8], // assumed
    mass_t: 2, travel: 'fly', collar: 'light', hinge: 'none', count: 2,
  },
  {
    id: 'beh.mortar', machine: 'BEHEMOTH', kind: 'module', short: 'stack mortar',
    name: 'Stack mortar (exhaust stack that fires as a mortar, 1.5 t)',
    size: [1.2, 1.8, 1.2], // assumed: 1.2 x 1.8 from the TITAN v2 front-view blocks
    mass_t: 1.5, travel: 'fly', collar: 'light', hinge: 'none', count: 2,
  },

  // ---------- LADON 12 m / 52 t: 21 + 10 + 4 + 2x2.5 + 12 = 52 ----------
  {
    id: 'lad.core', machine: 'LADON', kind: 'core', short: 'cab + winch',
    name: 'Armoured cab with the engine and winch drum (7 x 3 x 3 m, 21 t), 50 t winch cable',
    size: [3, 3, 7], mass_t: 21, travel: 'core', collar: 'heavy', hinge: 'none', count: 1,
    cockpit: [-1.2, 0.5, 2.3], // assumed: cab at the front end, right-hand seat (TITAN v2: x -1.2 faces the hull)
  },
  {
    id: 'lad.boom', machine: 'LADON', kind: 'module', short: 'hook boom',
    name: 'Boom (telescopic, 9 m stowed, 22 m out, 10 t, slewing ring root joint, wedge head and hook)',
    size: [1.8, 1.8, 9], // section 1.8 m assumed (front-view block shows ~2.1)
    mass_t: 10, travel: 'hop', collar: 'heavy', hinge: 'root', count: 1,
  },
  {
    id: 'lad.grab', machine: 'LADON', kind: 'module', short: 'grab arm',
    name: 'Grab arm (crusher pincer, 6 m, 4 t, root hinge)',
    size: [1.4, 1.6, 6], // section assumed
    mass_t: 4, travel: 'hop', collar: 'heavy', hinge: 'root', count: 1,
  },
  {
    id: 'lad.stab', machine: 'LADON', kind: 'module', short: 'stabiliser',
    name: 'Stabiliser beam (outrigger, 2.5 t)',
    size: [0.6, 0.6, 3.5], // assumed
    mass_t: 2.5, travel: 'fly', collar: 'heavy', hinge: 'root', count: 2, // hinge assumed (it plants as a brace)
  },
  {
    id: 'lad.carriage', machine: 'LADON', kind: 'module', short: 'carriage',
    name: 'Carriage (two-axle wheeled chassis, 12 t)',
    size: [3, 1.2, 8], // assumed
    mass_t: 12, travel: 'drive', collar: 'heavy', hinge: 'none', count: 1,
  },

  // ---------- PHOENIX 13 m / 10 t: 6.5 + 1.5 + 2x0.4 + 0.6 + 0.6 = 10 ----------
  {
    id: 'phx.core', machine: 'PHOENIX', kind: 'core', short: 'cockpit pod',
    name: 'Cockpit and rescue cabin pod with the turbines (6 m long, 2.5 m wide, 6.5 t); docks beak-down or beak-aft',
    size: [2.5, 2.6, 6], // height 2.6 m assumed
    mass_t: 6.5, travel: 'core', collar: 'heavy', hinge: 'none', count: 1,
    cockpit: [0, -1.0, 2.2], // assumed: low in the nose (TITAN v2 back block: y -1.0 faces the hull, nose is the bottom)
  },
  {
    id: 'phx.rotor', machine: 'PHOENIX', kind: 'module', short: 'rotor head',
    name: 'Rotor head (hub and four folding blades, 14 m disc, 1.5 t)',
    size: [14, 0.3, 1], // assumed: one box = the 14 m blade span (two blades in line), 0.3 x 1 m section
    mass_t: 1.5, travel: 'fly', collar: 'light', hinge: 'root', count: 1,
  },
  {
    id: 'phx.fan', machine: 'PHOENIX', kind: 'module', short: 'fan pod',
    name: 'Fan pod (plain ducted fan, no flame, 0.4 t)',
    size: [1.2, 1.2, 1.6], // assumed
    mass_t: 0.4, travel: 'fly', collar: 'light', hinge: 'none', count: 2,
  },
  {
    id: 'phx.tail', machine: 'PHOENIX', kind: 'module', short: 'tail boom',
    name: 'Tail boom (with shrouded tail fan, 0.6 t)',
    size: [0.8, 1.2, 7], // assumed: 7 m so pod + tail = the spec's 13 m
    mass_t: 0.6, travel: 'fly', collar: 'light', hinge: 'none', count: 1,
  },
  {
    id: 'phx.gun', machine: 'PHOENIX', kind: 'module', short: 'weapons pack',
    name: 'Weapons pack (chin turret and rocket pod, 0.6 t)',
    size: [1, 0.8, 1.6], // assumed
    mass_t: 0.6, travel: 'fly', collar: 'light', hinge: 'none', count: 1,
  },

  // ---------- KITSUNE 7.5 m / 18 t: 10.5 + 2.5 + 1 + 2x2 = 18 ----------
  {
    id: 'kit.core', machine: 'KITSUNE', kind: 'core', short: 'fox-wedge hull',
    name: 'Armoured hull with the fox-wedge cab and two flank missile bays (6 x 3 x 2.5 m, 10.5 t), lead LATTICE node',
    size: [3, 2.5, 6], mass_t: 10.5, travel: 'core', collar: 'heavy', hinge: 'none', count: 1,
    cockpit: [0, -1.0, 1.6], // assumed: low in the wedge cab (TITAN v2 chest plate: y -1.0 faces the hull)
  },
  {
    id: 'kit.tail', machine: 'KITSUNE', kind: 'module', short: 'nine-tail rack',
    name: 'Tail rack (nine launcher tails on one turntable, 2.5 t). Never split',
    size: [1.8, 0.5, 1.8], // assumed: turntable plate; the nine tails are drawn on it
    mass_t: 2.5, travel: 'fly', collar: 'light', hinge: 'root', count: 1,
    tails: { n: 9, len: 4, thick: 0.18, pitch: 41, spread: 36, base: 1.44 }, // assumed: 4 m tails, 0.18 m section
  },
  {
    id: 'kit.mask', machine: 'KITSUNE', kind: 'module', short: 'fox mask',
    name: 'Mask (fox-ear sensor pods and roof weapon station, 1 t)',
    size: [2.1, 1, 2.1], // assumed: 2.1 m from the TITAN v2 head block, 1 m thick
    mass_t: 1, travel: 'fly', collar: 'light', hinge: 'none', count: 1,
  },
  {
    id: 'kit.bogie', machine: 'KITSUNE', kind: 'module', short: 'bogie',
    name: 'Bogie (5 m three-wheel beam, 2 t, root hinge plus a pivot at the middle wheel)',
    size: [1, 1.6, 5], // section assumed: 1 m wheel width, 1.6 m with wheels
    mass_t: 2, travel: 'drive', collar: 'heavy', hinge: 'mid', count: 2,
  },
];

export const PIECE_BY_ID: Record<string, Piece> = Object.fromEntries(PIECES.map((p) => [p.id, p]));
/** The module that does crane lifts during a combine (Ladon's hook boom); it moves to its own socket last of them. */
export const CRANE = 'lad.boom';

const P = (piece: string, pos: Vec3, rot: Vec3, tag: string, mode: string, inst: 0 | 1 = 0): Placement =>
  ({ piece, inst, pos, rot, tag, mode });
/** A placement with its middle joint bent (see Placement.knee). */
const PK = (piece: string, pos: Vec3, rot: Vec3, knee: number, tag: string, mode: string, inst: 0 | 1 = 0): Placement =>
  ({ piece, inst, pos, rot, tag, mode, knee });
/** Centre of a box whose local +Z axis passes through `root`, `d` metres along that axis. */
const fromRoot = (root: Vec3, rot: Vec3, d: number): Vec3 => at(root, rot, [0, 0, d]);
const Z: Vec3 = [0, 0, 0];

// ---------------------------------------------------------------------------------------------------------------
// Vehicle forms (machine origin, faces +Z). Lengths are checked against the spec in measure.ts (within 0.5 m).
// ---------------------------------------------------------------------------------------------------------------
export const VEHICLES: Record<MachineId, Placement[]> = {
  // 18 m: stern pods (3) + hull (12) + bow gun pod (3); hull rides the two cradle beams; the shell wings hang from the
  // hull's two top hinge rails as flared side armour (15 deg out); the roof drum launcher sits where a sail would be.
  ASPIDOCHELONE: [
    P('asp.cradle', [-1.25, 1.1, 0], Z, 'cradle R', 'Road cradle (right beam)', 0),
    P('asp.cradle', [1.25, 1.1, 0], Z, 'cradle L', 'Road cradle (left beam)', 1),
    P('asp.core', [0, 4.2, 0], Z, 'pressure hull', 'Hull on the road cradle'),
    P('asp.gun', [0, 4, 7.5], Z, 'bow cannon', 'Bow cannon behind the bow doors', 0),
    P('asp.gun', [0, 7.25, 1], Z, 'drum launcher', 'Roof drum launcher', 1),
    P('asp.stern', [-1, 4.2, -7.5], Z, 'stern pod R', 'Stern water drive and depth fin', 0),
    P('asp.stern', [1, 4.2, -7.5], Z, 'stern pod L', 'Stern water drive and depth fin', 1),
    P('asp.wing', at([-2, 6.2, 0], [0, 0, -105], [2.5, -0.3, 0]), [0, 0, -105], 'shell wing R', 'Hinged armour over the hull', 0),
    P('asp.wing', at([2, 6.2, 0], [0, 0, -75], [2.5, 0.3, 0]), [0, 0, -75], 'shell wing L', 'Hinged armour over the hull', 1),
  ],
  // 11 m: tracks (9) + 0.3 m gap + blade (0.5) + the horn rams on the blade reaching ~1.2 m further, tines up.
  BEHEMOTH: [
    P('beh.track', [-4, 1.25, 0], Z, 'track R', 'Crawler track', 0),
    P('beh.track', [4, 1.25, 0], Z, 'track L', 'Crawler track', 1),
    P('beh.core', [0, 2.3, -0.5], Z, 'twin-cab hull', 'Twin cabs and engine deck'),
    P('beh.blade', [-1.5, 0.75, 5.05], Z, 'blade R', 'Split dozer blade', 0),
    P('beh.blade', [1.5, 0.75, 5.05], Z, 'blade L', 'Split dozer blade', 1),
    P('beh.horn', fromRoot([-1.5, 1.6, 4.05], [-35, 0, 0], 1.4), [-35, 0, 0], 'horn R', 'Breaching ram on the blade, tine up', 0),
    P('beh.horn', fromRoot([1.5, 1.6, 4.05], [-35, 0, 0], 1.4), [-35, 0, 0], 'horn L', 'Breaching ram on the blade, tine up', 1),
    P('beh.mortar', [-1.8, 4.7, -2.1], Z, 'stack R', 'Exhaust stack / mortar', 0),
    P('beh.mortar', [1.8, 4.7, -2.1], Z, 'stack L', 'Exhaust stack / mortar', 1),
  ],
  // 12 m: rear outrigger (0.6) + carriage (8) + front outrigger (0.6) + boom overhang. Boom rests raised 8 deg.
  LADON: [
    P('lad.carriage', [0, 0.6, -0.6], Z, 'carriage', 'Road wheels'),
    P('lad.core', [0, 2.7, -1.1], Z, 'cab + winch', 'Cab, engine and winch drum'),
    P('lad.stab', [0, 0.8, 3.7], [0, 90, 0], 'outrigger F', 'Front outrigger', 0),
    P('lad.stab', [0, 0.8, -4.9], [0, 90, 0], 'outrigger R', 'Rear outrigger', 1),
    P('lad.boom', fromRoot([-0.65, 5.1, -2.24], [-8, 0, 0], 4.5), [-8, 0, 0], 'hook boom', 'Crane boom, stowed on its rest'),
    P('lad.grab', [0.95, 5, -1], Z, 'grab arm', 'Second arm for wreck handling'),
  ],
  // 13 m: pod (6) + tail boom (7); the rotor span lies across the roof; chin pack under the nose.
  PHOENIX: [
    P('phx.core', [0, 2.1, 1.5], Z, 'cockpit pod', 'Cockpit and rescue cabin'),
    P('phx.gun', [0, 0.4, 3], Z, 'chin pack', 'Chin gun and rockets'),
    P('phx.fan', [-1.85, 2, 1], Z, 'fan R', 'Side thrust fan', 0),
    P('phx.fan', [1.85, 2, 1], Z, 'fan L', 'Side thrust fan', 1),
    P('phx.rotor', [0, 3.55, 1.2], Z, 'rotor', 'Main rotor'),
    P('phx.tail', [0, 2.8, -5], Z, 'tail boom', 'Tail and anti-torque fan'),
  ],
  // 7.5 m: hull (6) + the nine tails reaching 1.5 m past the stern.
  KITSUNE: [
    P('kit.bogie', [-2, 0.8, 0.3], Z, 'bogie R', '6x6 wheels (right)', 0),
    P('kit.bogie', [2, 0.8, 0.3], Z, 'bogie L', '6x6 wheels (left)', 1),
    P('kit.core', [0, 1.85, 0], Z, 'fox-wedge hull', 'Cab and missile bays'),
    P('kit.mask', [0, 3.6, 1.7], Z, 'mask', 'Sensors and roof gun'),
    P('kit.tail', [0, 3.35, -1.4], Z, 'nine tails', 'Nine missile launchers on the roof'),
  ],
};

// ---------------------------------------------------------------------------------------------------------------
// TITAN v2 (combos[6]). Front-view blocks: 100 x 100 frame, y runs TOP-DOWN, 3.3 units = 1 m, ground at y = 100:
//   X = (x_centre - 50) / 3.3,  Y = (100 - y) / 3.3. Depth (Z) is chosen here (the blocks are front view only).
// Stack: track shins 0-9, cradle thighs 9-17, Behemoth pelvis 14-17, hull 15-27 (stern 2 m into the saddle),
// mask 27-29.1. Arms hang at the blocks' x (boom centre -5.0, bogie arm +4.85).
// Shield 18 x 5 m: NOT at the blocks' x (5.65-10.65 would leave it 3.65 m off the hull, held only by the light arm,
// which breaks the shield law). It hangs from the hull's port rail at the hull's front-left corner (inner edge
// x 2.1, y 9.05-27.05), swung to the front guard over the left arm and leg; the grab hand grips its back face.
// ---------------------------------------------------------------------------------------------------------------
const UP: Vec3 = [-90, 0, 0];      // vehicle +Z (front) turned to point up
const DOWN: Vec3 = [90, 0, 0];     // vehicle +Z turned to point down
/** The eight entries of combine-spec.json "combos", in spec order (ROC is a Phoenix loadout, not a combine). The combo
 *  picker lists these; an entry is "mapped" when COMBOS below has a socket map for it. */
export type ComboId = 'ZARATAN' | 'SERKET' | 'TALOS' | 'ROC' | 'TARASQUE' | 'SATYR' | 'TITAN_V2' | 'CHIMERA_V2';
export interface ComboInfo { id: ComboId; name: string; kind: 'combine' | 'loadout'; machines: MachineId[]; height_m: number }
export const COMBO_LIST: ComboInfo[] = [
  { id: 'ZARATAN', name: 'ZARATAN', kind: 'combine', machines: ['ASPIDOCHELONE', 'PHOENIX'], height_m: 9 },
  { id: 'SERKET', name: 'SERKET', kind: 'combine', machines: ['KITSUNE', 'LADON'], height_m: 9 },
  { id: 'TALOS', name: 'TALOS', kind: 'combine', machines: ['BEHEMOTH', 'LADON'], height_m: 15 },
  { id: 'ROC', name: 'ROC', kind: 'loadout', machines: ['PHOENIX', 'LADON'], height_m: 11 },
  { id: 'TARASQUE', name: 'TARASQUE', kind: 'combine', machines: ['BEHEMOTH', 'ASPIDOCHELONE', 'LADON'], height_m: 13 },
  { id: 'SATYR', name: 'SATYR', kind: 'combine', machines: ['KITSUNE', 'BEHEMOTH', 'PHOENIX'], height_m: 16 },
  { id: 'TITAN_V2', name: 'TITAN v2', kind: 'combine', machines: ['ASPIDOCHELONE', 'BEHEMOTH', 'LADON', 'PHOENIX', 'KITSUNE'], height_m: 29 },
  { id: 'CHIMERA_V2', name: 'CHIMERA v2', kind: 'combine', machines: ['ASPIDOCHELONE', 'BEHEMOTH', 'LADON', 'PHOENIX', 'KITSUNE'], height_m: 13 },
];
/** A combo's socket map: every placement of a taking-part machine's piece that docks (a module with no placement parks
 *  beside the combo as a sentry drone), BUILD stages by piece, and optionally the name the finished-form view goes by
 *  in the checks (default "<name> view") and the build lie (default 'prone'). */
/** A four-legged combo's feet (instance keys, the front pair and the hind pair) and the spec's load on each pair. */
export interface FeetSpec { front: [string, string]; hind: [string, string]; load: { front_t: number; hind_t: number } }
/** buildClip: the strict BUILD clip limit (m) when this combo is a slice form (shown pass/fail; otherwise number only).
 *  decisions: per finished-form check id (measure.ts Check.id), an owner decision or ruling this map waits on; it is
 *  added to that check's note in the panel and in __sb.info().titan.checks. It never changes a check's result: a check
 *  that fails stays a failure (red); one that passes only under the reading the ruling would confirm is shown as pending
 *  (amber, Check.pending) until the owner rules. */
export interface SocketMap {
  name: string; height_m: number; placements: Placement[]; build: Record<string, string[]>; view?: string; lie?: 'prone' | 'stand'; feet?: FeetSpec; buildClip?: number; decisions?: Record<string, string>;
  /** rulings: per check id, an owner ruling already made (added to that check's note as it stands; never pending). */
  rulings?: Record<string, string>;
  /** cockpitLimit: the crew-cluster limit (m) between any two seats; default 6.5 (TITAN v2). */
  cockpitLimit?: number;
  /** starts: pinned start frames on the start ring by machine (planner input.starts), so a machine starts from the same
   *  spot at every pace (a split at pace 'game' plays the fast plan backwards and must end where the build began). */
  starts?: Partial<Record<MachineId, { pos: Vec3; yaw: number }>>;
  /** specCap: pace 'spec' (the fast plan the level plays) holds every move to this peak speed (m/s) and hops to gravity
   *  g (planner input.vcap; Rulings of 28 Nov, R2: no module moves more than 1.2 m in one 1/60 s step). Default none. */
  specCap?: { v: number; g: number };
  /** specWarp: pace 'spec' plays the planned paths on a slower clock wherever a module would move more than this (m per
   *  1/60 s; rulings of 28 Nov R2: 1.2) and at the plan's own speed everywhere else (combine.ts warpPlan). The paths do not
   *  change, so the clash repair and every clearance stay as planned; only the times stretch. Default none. */
  specWarp?: number;
}
export const COMBOS: { TITAN_V2: SocketMap; CHIMERA_V2: SocketMap } & Partial<Record<ComboId, SocketMap>> = {
  TITAN_V2: {
    name: 'TITAN v2',
    view: 'TITAN view',
    height_m: 29,
    placements: [
      // crew cluster: every core on the hull
      P('asp.core', [0, 21, 0], UP, 'hull: torso', 'Torso and spine (upright, stern in the Behemoth saddle)'),
      P('beh.core', [0, 15.5, 0], Z, 'pelvis', 'Pelvis: cab pods are the hip blocks. Crew cluster'),
      P('kit.core', [0, 21.9, 3.25], DOWN, 'chest', 'Chest plate with the chevron and chest launchers (nose down). Command'),
      P('lad.core', [0, 18.8, -3.5], [0, 90, 0], 'lower back', 'Lower-back block and winch, crosswise; cable up to the right shoulder'),
      P('phx.core', [0, 23.3, -3.3], [90, 180, 0], 'back', 'Back block, beak down and tucked; repair drones'),
      // legs
      P('asp.cradle', [-4.05, 13, 0], UP, 'thigh R', 'Thigh, straight under the hull', 0),
      P('asp.cradle', [4.05, 13, 0], UP, 'thigh L', 'Thigh, straight under the hull', 1),
      P('beh.track', [-4.05, 4.5, 0], UP, 'shin R', 'Shin and foot', 0),
      P('beh.track', [4.05, 4.5, 0], UP, 'shin L', 'Shin and foot', 1),
      P('beh.blade', [-4.05, 0.25, 2], UP, 'toe cap R', 'Toe cap that spreads the load (flat)', 0),
      P('beh.blade', [4.05, 0.25, 2], UP, 'toe cap L', 'Toe cap that spreads the load (flat)', 1),
      // knee spikes on the outer face of each knee, angled up and out (as in the front-view blocks); a forward spike on
      // the left knee would run through the shield
      P('beh.horn', fromRoot([-5.1, 9, 0], [-40, -70, 0], 1.4), [-40, -70, 0], 'knee spike R', 'Knee spike, angled up and out', 0),
      P('beh.horn', fromRoot([5.1, 9, 0], [-40, 70, 0], 1.4), [-40, 70, 0], 'knee spike L', 'Knee spike, angled up and out (behind the shield)', 1),
      P('lad.stab', fromRoot([-4.05, 1.45, -1.25], [-20, 30, 0], -1.75), [-20, 30, 0], 'heel brace R', 'Heel brace, planted before a strike', 0),
      P('lad.stab', fromRoot([4.05, 1.45, -1.25], [-20, -30, 0], -1.75), [-20, -30, 0], 'heel brace L', 'Heel brace, planted before a strike', 1),
      P('asp.stern', [-5.95, 5.4, 0], Z, 'wading jet R', 'Calf wading jet with fin', 0),
      P('asp.stern', [5.95, 5.4, 0], Z, 'wading jet L', 'Calf wading jet with fin', 1),
      // back and pelvis rear
      P('lad.carriage', [0, 16.7, -4], [0, 90, 0], 'counterweight', 'Counterweight behind the pelvis (crosswise)'),
      P('kit.tail', [0, 15, -2.75], [-90, 0, 0], 'nine-tail fan', 'Rear nine-tail fan on the pelvis'),
      P('phx.tail', fromRoot([0, 16.7, -5.5], [20, 180, 0], 3.5), [20, 180, 0], 'balance tail', 'Balance tail on the lower spine'),
      P('phx.fan', [-4.1, 18.8, -3.5], Z, 'hip blower R', 'Cooling blower for the hip joints', 0),
      P('phx.fan', [4.1, 18.8, -3.5], Z, 'hip blower L', 'Cooling blower for the hip joints', 1),
      P('phx.rotor', [0, 25.6, -5.1], Z, 'rotor backpack', 'Back pack: blades fanned like wings, slow cooling fan. No flight'),
      P('beh.mortar', [-1.9, 27.9, -1.4], Z, 'mortar R', 'Back mortar behind the shoulder', 0),
      P('beh.mortar', [1.9, 27.9, -1.4], Z, 'mortar L', 'Back mortar behind the shoulder', 1),
      // head and shoulders
      P('kit.mask', [0, 28.05, 0.5], [-90, 180, 0], 'head (mask)', 'Small fox-eared sensor head. No bird head'),
      P('asp.gun', [-3.94, 27.45, 0], Z, 'bow cannon', 'Shoulder cannon (right)', 0),
      P('asp.gun', [3.94, 27.45, 0], Z, 'drum launcher', 'Shoulder cannon (left)', 1),
      // right arm: the boom on the right shoulder collar, hook end down
      P('lad.boom', [-5, 21.9, 0], DOWN, 'boom arm R', 'Right arm: hook fires as a grapple or splits as a pincer; pulse down the cable'),
      // left arm: two bogies end to end (upper arm, forearm), wheels facing forward; grab arm folded behind the forearm
      P('kit.bogie', [4.85, 23.9, 0], [-90, 90, 0], 'upper arm L', 'Light left arm (upper), steers the shield', 0),
      P('kit.bogie', [4.85, 18.9, 0], [-90, 90, 0], 'forearm L', 'Light left arm (forearm), elbow at the middle wheel', 1),
      // grab hand: pincer down, turned so its 1.4 m side is the depth; on the front-outer side of the forearm, its front
      // face on the back of the upper shield wing (the handle), clear of the thigh
      P('lad.grab', [5.95, 17.5, 1.28], [90, 0, 90], 'grab hand L', 'Left hand: folded along the forearm, pincer out, grips the shield handle'),
      P('phx.gun', [6.3, 17.2, -0.6], Z, 'wrist gun', 'Wrist gun on the left wrist, behind the shield'),
      // tower shield: both shell wings end to end, 2 m overlap = 18 x 5 m, on the hull's port (left, +X) hinge rail.
      // Upper wing: inner edge 0.1 m off the hull side, back face flush with the hull front (z 2.0), top at the hull top.
      // Lower wing in front of it (z 2.6-3.2), clear of the Behemoth hip blocks (front at z 2.5).
      P('asp.wing', [4.6, 22.05, 2.3], [90, 0, 0], 'shield upper', 'Tower shield, upper wing: hinged on the hull\'s port rail, swung to the front guard. The hull carries the weight', 0),
      P('asp.wing', [4.6, 14.05, 2.9], [90, 0, 0], 'shield lower', 'Tower shield, lower wing, 2 m overlap, in front of the upper wing', 1),
    ] as Placement[],
    /** BUILD stages in order, by piece (both instances of a pair sit in the same zone here). Spec order is legs, hips,
     *  arms, shield, guns, head; the shield goes before the arms because Ladon's boom (CRANE) lifts the shield plates
     *  before it hops onto the right shoulder. The rotor back pack goes with the guns. */
    build: {
      legs: ['asp.cradle', 'beh.track', 'beh.blade', 'beh.horn', 'lad.stab', 'asp.stern'],
      hips: ['lad.carriage', 'kit.tail', 'phx.tail', 'phx.fan'],
      shield: ['asp.wing'],
      arms: ['lad.boom', 'kit.bogie', 'lad.grab', 'phx.gun'],
      guns: ['phx.rotor', 'asp.gun', 'beh.mortar'],
      head: ['kit.mask'],
    } as Record<string, string[]>,
  },
  // -------------------------------------------------------------------------------------------------------------
  // CHIMERA v2 (combos[7]): the pack beast, four-legged, low and sprawled. Frame: origin on the ground at the centre of
  // the four feet (the mean of the two paws and the two hind feet), faces +Z, right side at -X. Front-view blocks:
  // 100 x 100 frame, y top-down, 5 units = 1 m, ground at y = 100: X = (x_centre - 50) / 5, Y = (100 - y) / 5. Used:
  // hull (body) Y 5-9, Behemoth chest Y 2-5 under it, the Kitsune face Y 5-7.5 (3 m wide) with the fox ears on it, the
  // jaw clamp under the face, the plough low in front of the chest, the paws at X +-6.3, about 13 m high. Depth (Z) is
  // chosen here: head and plough at the front, the hull's front half carries Phoenix, Ladon right behind it, the tail
  // and the nine-tail fan at the rear. Placed by a contact solver (scratch r2/lay.ts: every block within 0.1 m of
  // another, none inside another by more than 0.05 m), numbers rounded to 1 mm. Front/hind load 138/90 t by lever arm
  // (measure.ts quadStats; spec ~135/93). 12.5 m high, 31.5 m long, 17.8 m wide.
  // Where it departs from the blocks or the text, and why:
  // - The whole body sits 0.2 m above the blocks (hull Y 5.2-9.2, chest 2.2-5.2): in the combine the chest slides in
  //   under the hull and rests on the Aspidochelone road cradle (2.2 m high) until its forelegs and paws hold it, so the
  //   hull is never held up with nothing under it (assemble.ts: deferred rise). The legs are solved for that height.
  // - Head: the text sets Kitsune's core back between the horns with only its face showing. Here it lies level, nose
  //   forward, in FRONT of the hull: a 6 m snout whose whole hull shows, 4.5 m past the tusks and 5 m past the plough
  //   (the plough and tusks sit at its root). That reads as a crocodile head; set back, its body would have to be inside
  //   the hull. It breaks the crew-cluster law: Kitsune's seat is 11.5 m from Ladon's, 10.4 from the hull's, 9.7 from
  //   Phoenix's and 7.4 from Behemoth's. No head in front of a 12 m level hull can meet ~6 m: the hull's seat is 5.5 m
  //   behind its front face and a level head's seat 4.6 m ahead of its own rear face (10.1 m at least); only a nose-down
  //   plate against the hull front gets near (round 1: 7.8 m with Ladon behind Phoenix) and it read as a slab. The other
  //   four seats are within 6.3 m of each other. Owner ruling of 23 Nov 2026 (rulings.cockpits, final): keep this level
  //   fox-wedge snout head (it reads well as a crocodile head; a departure from the text's set-back face, kept on
  //   purpose); a four-legged crew cluster is all five cores touching the hull with seats within 14 m (cockpitLimit),
  //   the head being the leader's exposed seat by choice. For the fight on the rubble slope:
  //   the chin gun, 3.4 m up and 4.1 m ahead of the paws, limits the approach angle to about 30 deg.
  // - Phoenix sits 1 m past the hull front (a brow over the head's root) and Ladon right behind it on its side (its
  //   square cab section looks the same; its gimballed seat stays level): that brings Ladon's seat 6.3 m from
  //   Behemoth's (upright and 1.5 m further back it was 8.5 m).
  // - Forelegs: the track pods use their middle hinge (the law: track pods and bogies have a knee): each root half runs
  //   out from the chest side, pitched 4.5 deg down, and the knee bends 85.5 deg so the lower half stands straight down
  //   with its end face level on the paw. Paws at X +-6.44 (blocks +-6.3), hind feet at +-6.88.
  // - Carapace (ruling of 23 Nov 2026, rulings.shield): the ruled form is a ridged roof, the two wings meeting over the
  //   Phoenix and Ladon cores and sloping down to both flanks, carried from the hull rail on their hinge arms. Tried
  //   tonight (25 deg roof resting on the Ladon top, 9.6 m across, 10 m long, rotor moved back off the roof): the form
  //   is clean but it cannot be planned clean. Ladon's boom is the crane that lifts the wings, it rides on the Ladon
  //   core and may only leave once the wings are on (crane law), and the Ladon core may only settle once its boom has
  //   left; so the roof closes over the Ladon core and its boom while they still wait on the spine (BUILD clip 2.3 m).
  //   It needs a fold move the planner does not have (wings parked open on their arms, folded down once the boom has
  //   gone). So the ruling's fallback stands: each wing hinges on the hull's top side rail and slopes 15 deg down over
  //   its flank (14 m across, 10 m long); the Phoenix and Ladon cores ride the spine between the wings.
  // - Gun pods hang under the wing edges on the hull sides (inst 1 on the right, see the placements), the tusks stand outside them on the forelegs' roots (X
  //   +-4.75), so both muzzles see clear ahead.
  // - Rotor: blades folded along the top of the Ladon core and the tail boom (the rear deck; a dorsal ridge of the tail).
  //   One 14 m box behind a 10 m carapace would read as a second tail. The boom therefore runs level aft from Ladon's rear
  //   face, its top flush with the Ladon top (the blocks raise the hook to 14 m); the balance tail runs under it, its
  //   front on Ladon's rear face; the nine-tail fan hangs under the boom tip (the hook end), tilted back 20 deg, its
  //   tails fanning out behind.
  // - The haunch mortars and hip blowers sit on the hind legs' roots; the stabiliser feet turn 40 deg with the leg's splay.
  // - The Behemoth and the Kitsune park facing the hull (turned 180 deg), so inst 0 of their pairs (their right-hand
  //   piece) takes the beast's LEFT socket and no pair crosses on its way in.
  // -------------------------------------------------------------------------------------------------------------
  CHIMERA_V2: {
    name: 'CHIMERA v2',
    view: 'CHIMERA view',
    height_m: 13,
    // specCap: not set yet (28 Nov). Measured: { v: 68, g: 60 } clears every speed spike (worst 1.13 m per 1/60 s) but
    // stretches the fast plan to 13.49 s (fails the planner's 8 to 10.5 s check) and leaves 4 pairs over 0.10 m (worst
    // 0.221 m, all in BURST); { v: 60 } gave 13.66 s and 2 pairs (0.155, 0.129). Re-enable once BURST kicks are clean.
    specWarp: 1.15, // the fast plan: no pops (R2), 0.05 m under the 1.2 m rule (margin for the 30 Hz bake); about 1.8 s longer
    buildClip: 0.2, // the slice form (first fight): no two blocks over 0.2 m into each other at any time in BUILD
    lie: 'stand', // a four-legged form builds on its feet: RISE is a short pause (a prone build would stand it on its nose)
    feet: { front: ['kit.bogie#0', 'kit.bogie#1'], hind: ['lad.stab#0', 'lad.stab#1'], load: { front_t: 135, hind_t: 93 } },
    // owner rulings of 23 Nov 2026 (final): shown in those checks' notes
    // Ladon's start on the ring, pinned (the spot pace 'game' picks itself): left free, pace 'spec' picked another ring
    // slot, so a split at pace 'game' (the spec plan backwards) ended 48 m from where the game build began
    starts: { LADON: { pos: [-19.979, 0, -23.396], yaw: 43.43 } },
    cockpitLimit: 14, // ruling of 23 Nov: four-legged crew cluster (all five cores touch the hull, seats within 14 m)
    rulings: {
      cockpits: 'Ruling of 23 Nov 2026: a four-legged combo\'s crew cluster is all five cores touching the hull (the spine) with every pair of seats within 14 m; the head is the leader\'s exposed seat by choice',
      shield: 'Ruling of 23 Nov 2026: a back shield is measured by its span and by how much of the body\'s length and width it covers, not by its height. The ruled form (a ridged roof over the Phoenix and Ladon cores on hinge arms) could not be planned clean tonight (see the map comment), so the ruling\'s fallback stands: both wings on the hull\'s top rails, sloping 15 deg down over the flanks',
    },
    placements: [
      P('asp.core', [0, 7.2, 0.835], [0, 0, 0], 'hull: body', 'Long level body and spine (the biggest core)'),
      P('beh.core', [0, 3.7, 4.335], [0, 0, 0], 'chest', 'Chest under the front half of the hull, the hull in its saddle. Crew cluster'),
      P('kit.core', [0, 6.45, 9.835], [0, 0, 0], 'head', 'Head: the fox-wedge face forward, cheek launchers. Command'),
      P('phx.core', [0, 10.5, 4.835], [0, 180, 0], 'back block', 'Spine block on the front half of the back, beak aft and tucked; repair drones'),
      P('lad.core', [0, 10.7, -1.665], [0, 0, 90], 'winch block', 'Spine block right behind the Phoenix core, on its side; winch for the tail'),
      P('kit.mask', [0, 8.2, 7.885], [0, 0, 0], 'fox ears', 'Fox ears and sensors on top of the head'),
      // the jaw juts 0.6 m past the face (an underbite): its hop-in beside the socket then clears the right foreleg's
      // front face by 1 m; flush with the head it clipped that foreleg by 0.4 m while landing (BUILD clip)
      P('lad.grab', [0, 4.4, 10.435], [0, 0, 0], 'jaw clamp', 'Jaw clamp under the head, jutting past the face: bites and holds'),
      P('phx.gun', [0, 3.19, 12.035], [0, 0, 0], 'chin gun', 'Chin gun under the jaw'),
      P('beh.blade', [-1.5, 1.95, 7.095], [0, 0, 0], 'plough R', 'Front plough, low in front of the chest', 1),
      P('beh.blade', [1.5, 1.95, 7.095], [0, 0, 0], 'plough L', 'Front plough, low in front of the chest'),
      P('asp.wing', [-4.492, 8.843, 1.835], [0, 0, 15], 'carapace R', 'Carapace: shell wing on the hull\'s own rail, sloping to the flank'),
      P('asp.wing', [4.492, 8.843, 1.835], [0, 0, -15], 'carapace L', 'Carapace: shell wing on the hull\'s own rail, sloping to the flank', 1),
      // gun pods crossed over (inst 1 on the right): both hang on the beast's left in BURST, so the bow cannon (inst 0)
      // takes the left socket and the two do not cross each other on the way in (they clipped 2.3 m in BUILD)
      P('asp.gun', [-3.21, 7.502, 2.835], [0, 0, 0], 'drum launcher', 'Shoulder cannon under the carapace edge', 1),
      P('asp.gun', [3.21, 7.502, 2.835], [0, 0, 0], 'bow cannon', 'Shoulder cannon under the carapace edge'),
      P('lad.boom', [0, 11.3, -9.665], [0, 180, 0], 'tail', 'Tail: boom aft, hook on the cable'),
      P('phx.tail', [0, 9.8, -8.665], [0, 180, 0], 'balance tail', 'Balance tail under the boom'),
      P('phx.rotor', [0, 12.35, -5.165], [0, 90, 0], 'cooling fan', 'Rotor head on the rear deck, blades folded along the tail: cooling fan, no lift'),
      P('kit.tail', [0, 9.856, -14.165], [-20, 0, 0], 'nine-tail fan', 'Nine-tail fan under the tail hook'),
      P('asp.stern', [-0.95, 8, -6.675], [0, 0, 0], 'stern pod R', 'Stern water drive: crawls the bottom when wading'),
      P('asp.stern', [0.95, 8, -6.675], [0, 0, 0], 'stern pod L', 'Stern water drive: crawls the bottom when wading', 1),
      P('lad.carriage', [0, 4.6, -2.175], [0, 0, 0], 'belly weight', 'Belly counterweight under the rear hull'),
      PK('beh.track', [-7.589, 4.854, 5.435], [4.5, -90, 0], 85.5, 'foreleg R', 'Sprawled front leg: elbow at the middle hinge, the lower half straight down on its paw', 1),
      PK('beh.track', [7.589, 4.854, 5.435], [4.5, 90, 0], 85.5, 'foreleg L', 'Sprawled front leg: elbow at the middle hinge, the lower half straight down on its paw'),
      P('kit.bogie', [-6.437, 0.8, 5.435], [0, 0, 0], 'paw R', 'Rolling front paw: wheels down to run, locked to stand', 1),
      P('kit.bogie', [6.437, 0.8, 5.435], [0, 0, 0], 'paw L', 'Rolling front paw: wheels down to run, locked to stand'),
      P('beh.horn', [-4.75, 7.454, 6.938], [-38, 0, 0], 'tusk R', 'Shoulder tusk, curving up', 1),
      P('beh.horn', [4.75, 7.454, 6.938], [-38, 0, 0], 'tusk L', 'Shoulder tusk, curving up'),
      P('asp.cradle', [-5.431, 4.452, -4.791], [52.85, -110, 0], 'hind leg R', 'Sprawled hind leg on its own wheels (hinge at the root)'),
      P('asp.cradle', [5.431, 4.452, -4.791], [52.85, 110, 0], 'hind leg L', 'Sprawled hind leg on its own wheels (hinge at the root)', 1),
      P('lad.stab', [-6.877, 0.3, -5.317], [0, -40, 0], 'hind foot R', 'Hind foot: anchor, dropped to hold a pin'),
      P('lad.stab', [6.877, 0.3, -5.317], [0, 40, 0], 'hind foot L', 'Hind foot: anchor, dropped to hold a pin', 1),
      P('beh.mortar', [-2.65, 8.853, -4.165], [0, 0, 0], 'haunch mortar R', 'Haunch mortar', 1),
      P('phx.fan', [-3.85, 8.957, -4.165], [0, 0, 0], 'hip blower R', 'Cooling blower for the hind hip'),
      P('beh.mortar', [2.65, 8.853, -4.165], [0, 0, 0], 'haunch mortar L', 'Haunch mortar'),
      P('phx.fan', [3.85, 8.957, -4.165], [0, 0, 0], 'hip blower L', 'Cooling blower for the hind hip', 1),
    ] as Placement[],
    /** BUILD stages: heavy parts first, bottom to top. The forelegs and their paws first (the chest, slid in under the
     *  hull and resting on the road cradle, then stands on them), then the hind legs and their feet (the cradle halves
     *  leave from under the chest only once the paws hold it); belly (counterweight, jaw, plough, stern drive); shield
     *  (the carapace, craned by Ladon's boom before the boom itself moves); head and tail (the boom goes after every
     *  crane piece); guns and the rotor last. */
    build: {
      forelegs: ['beh.track', 'kit.bogie'],
      'hind legs': ['asp.cradle', 'lad.stab'],
      belly: ['lad.carriage', 'lad.grab', 'beh.blade', 'asp.stern'],
      shield: ['asp.wing'],
      'head and tail': ['kit.mask', 'beh.horn', 'phx.gun', 'lad.boom', 'phx.tail', 'kit.tail'],
      guns: ['asp.gun', 'beh.mortar', 'phx.fan', 'phx.rotor'],
    } as Record<string, string[]>,
  },
};
