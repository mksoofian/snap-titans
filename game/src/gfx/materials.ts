/**
 * The cel look. Both materials are MeshToonMaterial with a 3-step light ramp (from every light, mostly the warm low
 * DirectionalLight), plus a crisp rim light on the sun side. Shadows cast and receive as normal.
 *
 * - `RigMaterial`: one per rig. Vertex colours plus the per-vertex `fx` attribute written by PartBuilder:
 *     fx.x = glow (eyes, visor, sockets, lamps: emissive in their own vertex colour when setGlow(k) > 0)
 *     fx.y = seam (bevel chamfers, panel lines: drawn a little darker; lit in the power colour behind the sweep front)
 *   uniforms: glow 0..1, powerY (world height of the sweep front), powerOn 0..1 (front band), powerColor.
 * - `cel(color)`: cached plain toon material for scenery and the giant (no vertex colours, same ramp and rim).
 */
import * as THREE from 'three';

/** Ramp levels for shadow, mid, lit. Index by dot(N, L). Nearest filter gives hard cel bands. */
export const RAMP = [0.34, 0.66, 1.0];

let gradient: THREE.DataTexture | null = null;
export function rampTexture(): THREE.DataTexture {
  if (gradient) return gradient;
  // 6 texels: shadow side covers a bit more than half the sphere, a narrow mid band, then lit.
  const lv = [RAMP[0], RAMP[0], RAMP[0], RAMP[1], RAMP[2], RAMP[2]];
  const data = new Uint8Array(lv.map((v) => Math.round(v * 255)));
  gradient = new THREE.DataTexture(data, lv.length, 1, THREE.RedFormat);
  gradient.minFilter = THREE.NearestFilter;
  gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

export interface CelUniforms {
  glow: { value: number };
  powerY: { value: number };
  powerOn: { value: number };
  powerColor: { value: THREE.Color };
  rim: { value: number };
  rimColor: { value: THREE.Color };
}

const VERT_HEAD = /* glsl */ `
#ifdef CEL_FX
attribute vec2 fx;
varying vec2 vFx;
#endif
varying float vWorldY;
`;
const VERT_BODY = /* glsl */ `
#include <project_vertex>
#ifdef CEL_FX
vFx = fx;
#endif
vWorldY = (modelMatrix * vec4(transformed, 1.0)).y;
`;
const FRAG_HEAD = /* glsl */ `
#ifdef CEL_FX
varying vec2 vFx;
#endif
varying float vWorldY;
uniform float uGlow;
uniform float uPowerY;
uniform float uPowerOn;
uniform vec3 uPowerColor;
uniform float uRim;
uniform vec3 uRimColor;
`;
const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
#ifdef CEL_FX
  // panel lines read darker; glow areas look dull when the lights are off
  diffuseColor.rgb *= mix(1.0, 0.58, vFx.y);
  diffuseColor.rgb *= mix(1.0, 0.55, vFx.x * (1.0 - uGlow));
#endif
`;
const FRAG_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
#ifdef CEL_FX
  totalEmissiveRadiance += diffuseColor.rgb * vFx.x * uGlow * 1.35;
  float lit = smoothstep(uPowerY + 0.05, uPowerY - 0.35, vWorldY);
  totalEmissiveRadiance += uPowerColor * lit * (vFx.y * 0.95 + vFx.x * 0.6);
#endif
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

function patch(mat: THREE.MeshToonMaterial, u: CelUniforms, fx: boolean): void {
  if (fx) mat.defines = { ...(mat.defines ?? {}), CEL_FX: '' };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = u.glow;
    sh.uniforms.uPowerY = u.powerY;
    sh.uniforms.uPowerOn = u.powerOn;
    sh.uniforms.uPowerColor = u.powerColor;
    sh.uniforms.uRim = u.rim;
    sh.uniforms.uRimColor = u.rimColor;
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <project_vertex>', VERT_BODY);
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE)
      .replace('#include <opaque_fragment>', FRAG_RIM);
  };
  mat.customProgramCacheKey = () => (fx ? 'cel-fx-v1' : 'cel-v1');
}

function makeUniforms(): CelUniforms {
  return {
    glow: { value: 0 }, powerY: { value: -1e5 }, powerOn: { value: 0 }, powerColor: { value: new THREE.Color(0xffd97a) },
    rim: { value: 0.55 }, rimColor: { value: new THREE.Color(0xfff0d0) },
  };
}

/** Material for one rig: vertex colours + fx attribute. Share it across all the rig's meshes. */
export class RigMaterial extends THREE.MeshToonMaterial {
  readonly cel: CelUniforms;
  constructor(glowColor: number = 0xffd97a) {
    super({ vertexColors: true, gradientMap: rampTexture(), color: 0xffffff });
    this.cel = makeUniforms();
    this.cel.powerColor.value.set(glowColor);
    patch(this, this.cel, true);
  }
  setGlow(k: number): void { this.cel.glow.value = k; }
  /** frontY: world height of the sweep front (-Infinity: none lit, +Infinity: all lit). on: strength of the travelling band. */
  setPowerFront(frontY: number, on: number): void { this.cel.powerY.value = frontY; this.cel.powerOn.value = on; }
}

const cache = new Map<string, THREE.MeshToonMaterial>();
/** Cached plain cel material for scenery and the giant. Do not mutate the returned material; ask for another key. */
export function cel(color: number, opts: { rim?: number; side?: THREE.Side; transparent?: boolean; opacity?: number } = {}): THREE.MeshToonMaterial {
  const key = `${color}|${opts.rim ?? 0.55}|${opts.side ?? 0}|${opts.opacity ?? 1}`;
  let m = cache.get(key);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color, gradientMap: rampTexture(), side: opts.side ?? THREE.FrontSide, transparent: opts.transparent ?? (opts.opacity ?? 1) < 1, opacity: opts.opacity ?? 1 });
    const u = makeUniforms();
    u.rim.value = opts.rim ?? 0.55;
    patch(m, u, false);
    cache.set(key, m);
  }
  return m;
}

/** Plain unlit material for emissive bits that are their own mesh (lamps, effects). Cached by colour. */
const flatCache = new Map<number, THREE.MeshBasicMaterial>();
export function flat(color: number): THREE.MeshBasicMaterial {
  let m = flatCache.get(color);
  if (!m) { m = new THREE.MeshBasicMaterial({ color }); flatCache.set(color, m); }
  return m;
}
