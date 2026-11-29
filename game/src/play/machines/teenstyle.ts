/**
 * Round 4 "one style" (TEEN cast): the teen vehicle and the teen robot of a machine read as the same toy.
 *
 * Both models already share the material path (ModelMaterial on the machine's own cel uniforms: same toon ramp, rim,
 * glow, shadow, the post's ink outline). What differed was the PAINT in their atlases (e.g. Kitsune: the truck dark
 * navy, the robot a brighter cobalt). `styleModel` patches one model's ModelMaterial with
 *   - a per-model colour grade (after the atlas' own saturation push): hue shift inside the paint's hue band, saturation
 *     and (the paint only) brightness gain in linear space (x1.23 is about +10 % on screen), so the pair matches each other and the approved mode sheets (art/concept/exo/<id>/<id>-modes-v3.png);
 *     numbers measured in the game's daytime light (.work/round4/style/stats.js), not re-baked;
 *   - the form-change WIPE: a horizontal line at world height `wipeY`; dir +1 keeps the part below it, -1 the part
 *     above, 0 off; a bright seam in the machine's colour rides the line (the vehicle -> robot reveal).
 */
import * as THREE from 'three';
import type { ModelMaterial } from '../../gfx/modelMaterial';
import type { MachineId } from '../types';

/** grade: hue (deg, the paint band's centre), band (deg, half width), shift (deg), sat (x), val (x) */
export interface Grade { hue: number; band: number; shift: number; sat: number; val: number }
const G = (hue: number, shift: number, sat: number, val: number, band = 40): Grade => ({ hue, band, shift, sat, val });
/** per machine: [vehicle, robot]. Rendered paint (hue / sat / val, daytime, before -> target), see docs/play.md */
export const GRADES: Record<MachineId, { vehicle: Grade; robot: Grade }> = {
  KITSUNE: { vehicle: G(236, 0, 0.84, 1.38), robot: G(228, 8, 0.93, 0.79) },
  BEHEMOTH: { vehicle: G(15, 0, 0.98, 1.0), robot: G(14, 0, 0.88, 0.97) },
  LADON: { vehicle: G(52, 4, 1.0, 1.75), robot: G(56, 0, 0.93, 0.78) },
  PHOENIX: { vehicle: G(27, 0, 0.9, 0.87), robot: G(29, 0, 0.95, 1.4) },
  ASPIDOCHELONE: { vehicle: G(293, -11, 0.79, 1.67), robot: G(290, -9, 0.89, 0.86) },
};
/** the machine's own colour (wipe seam, sparks, the eye glint) */
export const MACHINE_COLOR: Record<MachineId, number> = {
  KITSUNE: 0x5d8cff, BEHEMOTH: 0xff6a2a, LADON: 0x7dffb0, PHOENIX: 0xffc030, ASPIDOCHELONE: 0xc68bff,
};
/** the eyes' colour (glint when the head pops up) */
export const EYE_COLOR: Record<MachineId, number> = {
  KITSUNE: 0x7fc8ff, BEHEMOTH: 0xffd060, LADON: 0x6ff8ff, PHOENIX: 0xffe070, ASPIDOCHELONE: 0x6ffff0,
};

export interface Styled {
  /** world height of the wipe line */ wipeY: { value: number };
  /** +1 keep below the line, -1 keep above, 0 off */ wipeDir: { value: number };
  /** seam brightness 0..1 */ seam: { value: number };
}

const HEAD = /* glsl */ `
uniform vec3 uGradeA;
uniform vec2 uGradeB;
uniform float uWipeY;
uniform float uWipeDir;
uniform float uSeam;
uniform vec3 uSeamColor;
vec3 stRgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 stHsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
`;
// after the atlas' saturation push (ModelMaterial: the line that starts the gold mask)
const GRADE = /* glsl */ `
  if (uWipeDir != 0.0 && (vWorldY - uWipeY) * uWipeDir > 0.0) discard;
  {
    vec3 hsv = stRgb2hsv(max(diffuseColor.rgb, 0.0));
    float dh = abs(fract(hsv.x - uGradeA.x / 360.0 + 0.5) - 0.5) * 360.0;
    float inBand = (1.0 - smoothstep(uGradeA.y * 0.6, uGradeA.y, dh)) * smoothstep(0.08, 0.22, hsv.y);
    hsv.x = fract(hsv.x + uGradeA.z / 360.0 * inBand + 1.0);
    hsv.y = clamp(hsv.y * uGradeB.x, 0.0, 1.0);
    hsv.z = hsv.z * mix(1.0, uGradeB.y, inBand); // the paint only (whites and blacks keep their level)
    diffuseColor.rgb = stHsv2rgb(hsv);
  }
  float mMax = max(diffuseColor.r`;
const SEAM = /* glsl */ `
#include <emissivemap_fragment>
  if (uWipeDir != 0.0) {
    float sd = abs(vWorldY - uWipeY);
    totalEmissiveRadiance += uSeamColor * uSeam * (exp(-sd * 3.2) * 2.2 + exp(-sd * 0.7) * 0.25);
  }
`;

/** patch a teen model's material (call once, before its first render) */
export function styleModel(mat: ModelMaterial, id: MachineId, kind: 'vehicle' | 'robot'): Styled {
  const g = GRADES[id][kind];
  const u = {
    uGradeA: { value: new THREE.Vector3(g.hue, g.band, g.shift) },
    uGradeB: { value: new THREE.Vector2(g.sat, g.val) },
    uWipeY: { value: 0 }, uWipeDir: { value: 0 }, uSeam: { value: 0 },
    uSeamColor: { value: new THREE.Color(MACHINE_COLOR[id]) },
  };
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = HEAD + sh.fragmentShader
      .replace('float mMax = max(diffuseColor.r', GRADE)
      .replace('#include <emissivemap_fragment>', SEAM);
  };
  mat.customProgramCacheKey = () => 'cel-model-v2-teen4';
  mat.needsUpdate = true;
  return { wipeY: u.uWipeY, wipeDir: u.uWipeDir, seam: u.uSeam };
}
