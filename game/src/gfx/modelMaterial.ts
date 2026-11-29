/**
 * Material for a real (textured) machine model: the same cel look as RigMaterial (3-step toon ramp, sun-side rim,
 * glow, power sweep) but the colour comes from the model's base-colour atlas instead of vertex colours.
 *
 * It binds the rig's own CelUniforms objects (rig.mat.cel), so rig.setGlow / rig.setPower drive the block-out meshes
 * and the model together with no extra calls. The per-vertex `fx` attribute is optional on the model:
 *   fx.x = glow region (set by the machine for eyes and sockets); inside a region only gold/amber texels glow.
 *   fx.y = track belt: its texels scroll along the loop with `travel` (metres driven) and get no seam glow.
 * Seams (the panel lines that light behind the power front) are texels clearly darker than their neighbourhood: the
 * atlas sampled again at a blurred mip level gives the local average, so the red hull's own panel lines count and the
 * all-dark rubber of the belts does not.
 */
import * as THREE from 'three';
import { rampTexture, type CelUniforms } from './materials';

const VERT_HEAD = /* glsl */ `
attribute vec2 fx;
varying vec2 vFx;
varying float vWorldY;
varying vec2 vGeo;
`;
const VERT_BODY = /* glsl */ `
#include <project_vertex>
vFx = fx;
vGeo = position.yz;
vWorldY = (modelMatrix * vec4(transformed, 1.0)).y;
`;
const FRAG_HEAD = /* glsl */ `
varying vec2 vFx;
varying float vWorldY;
uniform float uGlow;
uniform float uPowerY;
uniform float uPowerOn;
uniform vec3 uPowerColor;
uniform float uRim;
uniform vec3 uRimColor;
uniform float uSat;
uniform float uTravel;
varying vec2 vGeo;
`;
const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
  // the atlas is the paint; push its saturation toward the flat block-out paint a little
  float mLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = max(mix(vec3(mLum), diffuseColor.rgb, uSat), 0.0);
  float mMax = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
  float mMin = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float mSatv = (mMax - mMin) / max(mMax, 1e-3);
  // gold / amber texels (eyes, socket rings): saturated, bright enough, green well above blue and not pure red
  float mGold = smoothstep(0.35, 0.6, mSatv) * smoothstep(0.06, 0.16, mLum) * smoothstep(0.25, 0.45, diffuseColor.g / max(diffuseColor.r, 1e-3));
  float mGlow = clamp(vFx.x, 0.0, 1.0) * mGold;
  // seams: texels much darker than the blurred atlas around them (panel lines, plate gaps); never the belts
  float mBelt = step(0.5, vFx.y);
  #ifdef USE_MAP
    float mLum0 = dot(texture2D(map, vMapUv).rgb, vec3(0.2126, 0.7152, 0.0722));
    float mLumB = dot(texture2D(map, vMapUv, 3.0).rgb, vec3(0.2126, 0.7152, 0.0722));
    float mSeam = smoothstep(0.35, 0.7, 1.0 - mLum0 / max(mLumB, 1e-3)) * smoothstep(0.02, 0.06, mLumB) * (1.0 - mBelt);
  #else
    float mSeam = 0.0;
  #endif
  diffuseColor.rgb *= mix(1.0, 0.6, mGlow * (1.0 - uGlow));
  // track belts: a link-pitch shading wave runs along the loop (forward on the top run, back underneath) with travel
  if (mBelt > 0.0) {
    float mS = vGeo.y * sign(vGeo.x - 2.0) - uTravel;
    float mK = fract(mS / 0.62);
    diffuseColor.rgb *= 0.78 + 0.32 * smoothstep(0.0, 0.18, mK) * smoothstep(0.62, 0.4, mK);
  }
`;
const FRAG_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * mGlow * uGlow * 1.6 + uPowerColor * mGlow * uGlow * 0.35;
  float lit = smoothstep(uPowerY + 0.05, uPowerY - 0.35, vWorldY);
  totalEmissiveRadiance += uPowerColor * lit * (mSeam * 0.5 + mGlow * 0.6 + mGold * 0.08);
  float band = exp(-abs(vWorldY - uPowerY) * 2.6) * uPowerOn;
  totalEmissiveRadiance += uPowerColor * band * 0.75;
`;
const FRAG_RIM = /* glsl */ `
  {
    vec3 vd = normalize(vViewPosition);
    float ndv = clamp(dot(normal, vd), 0.0, 1.0);
    float rimMask = smoothstep(0.66, 0.70, 1.0 - ndv);
    float sunSide = 1.0;
    #if NUM_DIR_LIGHTS > 0
      sunSide = smoothstep(-0.15, 0.25, dot(normal, directionalLights[0].direction));
    #endif
    outgoingLight += uRimColor * rimMask * sunSide * uRim * diffuseColor.rgb * 1.6 + uRimColor * rimMask * sunSide * uRim * 0.12;
  }
#include <opaque_fragment>
`;

/** One per rig (it shares the rig's glow/power uniforms); shared by every mesh of that rig's model. */
export class ModelMaterial extends THREE.MeshToonMaterial {
  readonly sat = { value: 1.0 };
  /** Metres driven (the rig's drive() distance): scrolls the track belts. */
  readonly travel = { value: 0 };
  constructor(map: THREE.Texture, cel: CelUniforms, side: THREE.Side = THREE.DoubleSide) {
    super({ map, gradientMap: rampTexture(), color: 0xffffff, side });
    this.onBeforeCompile = (sh) => {
      sh.uniforms.uGlow = cel.glow;
      sh.uniforms.uPowerY = cel.powerY;
      sh.uniforms.uPowerOn = cel.powerOn;
      sh.uniforms.uPowerColor = cel.powerColor;
      sh.uniforms.uRim = cel.rim;
      sh.uniforms.uRimColor = cel.rimColor;
      sh.uniforms.uSat = this.sat;
      sh.uniforms.uTravel = this.travel;
      sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <project_vertex>', VERT_BODY);
      sh.fragmentShader = FRAG_HEAD + sh.fragmentShader
        .replace('#include <color_fragment>', FRAG_COLOR)
        .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE)
        .replace('#include <opaque_fragment>', FRAG_RIM);
    };
    this.customProgramCacheKey = () => 'cel-model-v2';
  }
}
