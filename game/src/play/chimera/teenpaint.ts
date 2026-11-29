/**
 * Round 4 integrator (TEEN only): the teen CHIMERA model's paint correction and its glowing lines, the same idea as
 * machines/teenstyle.ts (a grade after the atlas' saturation push, in the shader, nothing re-baked).
 *   - grade: the atlas' paint (texels with some colour) gets a brightness gain and a saturation factor; greys and
 *     blacks keep their level (a lift of the darks only by `lift`), so the purple shell, the blue chest and the red legs
 *     read as bright as the teen robots and vehicles under the daytime light;
 *   - lines: the cyan texels (the shell's hex lines, the fox's eyes and ear glow, the dragon eyes) glow with `line`
 *     (GUARD pulses the shell's lines; the bite and the charge flash the eyes).
 * Numbers: CHIMERA_PAINT below, measured against the approved picture (art/concept/exo/chimera/chimera-teen-v1.png) in
 * the game's daytime light (.work/round4/integrate).
 */
import * as THREE from 'three';
import type { ModelMaterial } from '../../gfx/modelMaterial';

/** sat: x saturation of the paint; val: x brightness of the paint (linear); lift: darks raised toward this level */
export const CHIMERA_PAINT = { sat: 1.0, val: 1.45, lift: 0.035, line: 0.35 } as const;

export interface ChimeraPaint { line: { value: number }; lineColor: { value: THREE.Color } }

const HEAD = /* glsl */ `
uniform vec3 uChGrade;
uniform float uChLine;
uniform float uChWide;
uniform vec3 uChLineColor;
float mChLine = 0.0;
vec3 chRgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 chHsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
`;
const GRADE = /* glsl */ `
  {
    vec3 hsv = chRgb2hsv(max(diffuseColor.rgb, 0.0));
    // the glowing lines: cyan, saturated, bright (hex lines, eyes, ear glow)
    float dh = abs(fract(hsv.x - 0.515 + 0.5) - 0.5);
    mChLine = (1.0 - smoothstep(0.035, 0.07, dh)) * smoothstep(0.35, 0.55, hsv.y) * smoothstep(0.25, 0.45, hsv.z);
    #ifdef USE_MAP
    if (uChWide > 0.0) {
      // the shell's thin hex lines blur into the purple at a distance: also every cool texel clearly lighter than the
      // atlas round it (the blurred mip), so the lines still light up from far away
      vec3 t0 = texture2D(map, vMapUv).rgb, tb = texture2D(map, vMapUv, 3.0).rgb;
      float l0 = dot(t0, vec3(0.2126, 0.7152, 0.0722)), lb = dot(tb, vec3(0.2126, 0.7152, 0.0722));
      float cool = smoothstep(0.0, 0.08, t0.g - t0.r) * smoothstep(-0.05, 0.05, t0.b - t0.g * 0.8);
      mChLine = max(mChLine, uChWide * smoothstep(1.15, 1.6, l0 / max(lb, 1e-3)) * cool);
    }
    #endif
    float paint = smoothstep(0.12, 0.3, hsv.y);
    hsv.y = clamp(hsv.y * mix(1.0, uChGrade.x, paint), 0.0, 1.0);
    hsv.z = hsv.z * mix(1.0, uChGrade.y, paint);
    hsv.z = max(hsv.z, uChGrade.z + hsv.z * (1.0 - uChGrade.z / 0.25));
    diffuseColor.rgb = chHsv2rgb(hsv);
  }
  float mMax = max(diffuseColor.r`;
const LINES = /* glsl */ `
#include <emissivemap_fragment>
  totalEmissiveRadiance += uChLineColor * mChLine * uChLine;
`;

/** patch one of the teen CHIMERA's materials (call once, before its first render); each material keeps its own line
 *  strength (the shell's, the head's) */
export function paintChimera(mat: ModelMaterial, line: number = CHIMERA_PAINT.line, wide = false): ChimeraPaint {
  const u = {
    uChGrade: { value: new THREE.Vector3(CHIMERA_PAINT.sat, CHIMERA_PAINT.val, CHIMERA_PAINT.lift) },
    uChLine: { value: line },
    uChWide: { value: wide ? 1 : 0 },
    uChLineColor: { value: new THREE.Color(0x7ff4ff) },
  };
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = HEAD + sh.fragmentShader
      .replace('float mMax = max(diffuseColor.r', GRADE)
      .replace('#include <emissivemap_fragment>', LINES);
  };
  mat.customProgramCacheKey = () => 'cel-model-v2-chim4';
  mat.needsUpdate = true;
  return { line: u.uChLine, lineColor: u.uChLineColor };
}
