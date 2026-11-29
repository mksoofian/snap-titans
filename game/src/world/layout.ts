/**
 * Harbour layout and world colours (world owner). World frame per ARCHITECTURE.md: metres, Y up, ground y = 0,
 * boulevard along Z, +X sea, -X town. Every number another module might want is exported from here.
 */
import * as THREE from 'three';

export const LAYOUT = {
  /** boulevard extent along Z */
  z0: -150,
  z1: 420,
  /** drivable half width (asphalt from -16 to +16) */
  roadHalf: 16,
  /** pavement top height (kerb step) */
  kerbY: 0.22,
  /** sea-side promenade runs from roadHalf to the sea wall */
  seaWallX: 22,
  /** town pavement ends here; building fronts start at this x */
  townX: -24,
  /** sea surface height */
  seaY: -2.4,
  /** round plaza on a pier where the giant stands */
  plaza: { x: 6, z: 300, r: 30, y: 0.3 },
  /** jetties with cranes (z centre) */
  jetties: [40, 175] as readonly number[],
} as const;

/** Where the giant stands (on the plaza, facing -Z toward the oncoming machines). */
export const GIANT_SPOT = new THREE.Vector3(LAYOUT.plaza.x, LAYOUT.plaza.y, LAYOUT.plaza.z);

/** Direction TOWARD the sun: low, ahead (+Z) and to the sea side (+X). */
export const SUN_DIR = new THREE.Vector3(0.62, 0.26, 0.74).normalize();

/** World paint (sRGB hex). Toy-box town at dusk: warm, saturated, a little dusty. */
export const WC = {
  asphalt: 0x6c6068,
  asphaltDark: 0x62565f,
  marking: 0xe9cf8e,
  pavement: 0xb89a86,
  pavementDark: 0x9c8172,
  kerb: 0xd9c7b0,
  stone: 0xc9b39a,
  stoneDark: 0x8d7a70,
  wallFace: 0x7a6a66,
  timber: 0x8a6046,
  timberDark: 0x5e3f30,
  iron: 0x26262d,
  lampGlass: 0xffcf7a,
  windowLit: 0xffc15c,
  windowLit2: 0xffe0a0,
  windowDark: 0x36405e,
  roofTile: 0xb0503a,
  roofSlate: 0x5a5d78,
  roofTeal: 0x2f8a86,
  crane: 0x3e7c86,
  craneDark: 0x2a5560,
  hull: 0x2d3a5a,
  hullRed: 0xb4483a,
  hill: 0x6d5d8f,
  hillTown: 0x4f5c5e,
  facades: [0xe7b07a, 0xd9776a, 0x93c2ae, 0xeedcb8, 0x83a3cc, 0xd395b2, 0xdcc25a, 0xe59a5c, 0xb6c97a] as readonly number[],
  awnings: [0xc0392f, 0x2f7f9a, 0x2f8f5f, 0xd98c1f, 0x7a3f9a] as readonly number[],
  cars: [0xd94f45, 0x3f7fc1, 0xf0c24a, 0x5fae8a, 0xece2d0, 0x9a5fb5, 0xf08a3a, 0x48b0c0] as readonly number[],
} as const;

/** Dusk sky and light colours: [normal, assembly mood]. */
export const SKY = {
  zenith: [0x463a8c, 0x241552],
  mid: [0xb27cb6, 0xb84a8e],
  horizon: [0xf5b88a, 0xff8a4e],
  sunGlow: [0xffcf78, 0xffa043],
  sunDisc: [0xfff2cc, 0xffe2a6],
  cloud: [0x8c6aa2, 0x6a3a86],
  cloudLit: [0xffc792, 0xff9a6a],
  fog: [0xc79aa6, 0xa8628e],
  sunLight: [0xffc994, 0xff9c6a],
  hemiSky: [0xb7a6dc, 0x8a6ac0],
  hemiGround: [0x8a6a5a, 0x5a3a52],
} as const;
