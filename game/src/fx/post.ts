/**
 * Post-processing. Three passes:
 *   1. ScenePass: renders the scene into a 4x MSAA half-float target with a depth texture, then writes the colour
 *      with an ink outline drawn from depth (silhouettes) and from the curvature of 1/z (creases). Effects are not in
 *      the depth buffer and bright pixels are spared, so the ink never crosses sparks.
 *   2. UnrealBloomPass with a high threshold: only emissive things (eyes, sockets, effects, HDR > ~1) glow.
 *   3. FinalPass to the screen: radial blur kick, chromatic kick, mood tint, anime speed lines, screen flash, tone
 *      mapping (Khronos Neutral by default: keeps the flat paint colours, rolls off HDR effects), vignette, letterbox.
 * Kicks (flash, chroma, radial) decay by themselves; levels (letterbox, tint, speed lines, vignette) ease toward the
 * value you set. Everything advances in render(dt), never on the wall clock.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const QUAD_VERT = /* glsl */ `
precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
attribute vec3 position;
attribute vec2 uv;
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const INK_VERT = /* glsl */ `
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const INK_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uNear;
uniform float uFar;
uniform float uInk;
uniform vec3 uInkColor;
in vec2 vUv;
out vec4 fragColor;
float vz(vec2 uv) { float d = texture(tDepth, uv).x; return (uNear * uFar) / (uFar - d * (uFar - uNear)); }
void main() {
  vec4 c = texture(tColor, vUv);
  c.rgb = clamp(c.rgb, 0.0, 64.0); // a NaN from any material would otherwise smear through bloom
  float d0 = texture(tDepth, vUv).x;
  if (uInk > 0.0) {
    float z0 = vz(vUv);
    float zl = vz(vUv - vec2(uTexel.x, 0.0)), zr = vz(vUv + vec2(uTexel.x, 0.0));
    float zd = vz(vUv - vec2(0.0, uTexel.y)), zu = vz(vUv + vec2(0.0, uTexel.y));
    float zn = min(min(min(zl, zr), min(zd, zu)), z0);
    // silhouette: a neighbour much nearer than this pixel (the line sits on the far side, hugging the shape)
    float sil = smoothstep(0.035, 0.07, (z0 - zn) / zn);
    // crease: 1/z is affine across a plane, so its second difference is zero on flat panels and spikes at folds
    float w0 = 1.0 / z0;
    float lap = abs(1.0 / zl + 1.0 / zr - 2.0 * w0) + abs(1.0 / zu + 1.0 / zd - 2.0 * w0);
    float crease = smoothstep(0.0035, 0.008, lap / w0);
    float ink = max(sil, crease * 0.75);
    ink *= 1.0 - smoothstep(uFar * 0.25, uFar * 0.5, zn);
    float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    ink *= 1.0 - smoothstep(0.9, 2.2, lum);
    c.rgb = mix(c.rgb, uInkColor, clamp(ink, 0.0, 1.0) * uInk);
  }
  fragColor = c;
  gl_FragDepth = d0; // effects drawn after the ink still depth-test against the scene
}`;

const FINAL_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform vec2 uRes;
uniform float uTime;
uniform float uRadial; uniform vec2 uRadialC;
uniform float uChroma;
uniform vec3 uTint; uniform float uTintK;
uniform float uSpeed; uniform vec2 uSpeedC; uniform vec3 uSpeedCol; uniform float uSpeedEdge; uniform float uSpeedMax;
uniform vec3 uFlashCol; uniform float uFlash;
uniform float uVignette;
uniform float uLetterbox;
uniform float uSat;
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
varying vec2 vUv;
float h11(float n) { return fract(sin(n * 78.233) * 43758.5453); }
void main() {
  vec2 uv = vUv;
  vec2 toC = uv - uRadialC;
  vec3 col;
  if (uRadial > 0.002 || uChroma > 0.002) {
    vec2 ca = (uv - 0.5) * uChroma * 0.018;
    vec3 acc = vec3(0.0);
    float wsum = 0.0;
    for (int i = 0; i < 10; i++) {
      float f = float(i) / 9.0;
      vec2 o = -toC * uRadial * 0.14 * f;
      float w = 1.0 - f * 0.6;
      acc.r += texture2D(tDiffuse, uv + o + ca).r * w;
      acc.g += texture2D(tDiffuse, uv + o).g * w;
      acc.b += texture2D(tDiffuse, uv + o - ca).b * w;
      wsum += w;
      if (uRadial <= 0.002) { wsum = w; break; }
    }
    col = acc / wsum;
  } else {
    col = texture2D(tDiffuse, uv).rgb;
  }
  // assembly mood: multiply toward the tint, lift the darks into it, push saturation a little
  if (uTintK > 0.0) {
    float l = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 graded = col * mix(vec3(1.0), uTint * 1.15, 0.38) + uTint * 0.035 * (1.0 - smoothstep(0.0, 0.4, l));
    graded = mix(vec3(dot(graded, vec3(0.299, 0.587, 0.114))), graded, 1.12);
    col = mix(col, graded, uTintK);
  }
  // anime speed lines rushing toward a screen point
  if (uSpeed > 0.002) {
    vec2 p = (uv - uSpeedC) * vec2(uRes.x / uRes.y, 1.0);
    float r = length(p);
    float ang = atan(p.y, p.x) / 6.2831853 + 0.5;
    float n = 150.0;
    float x = ang * n;
    float id = floor(x);
    float slot = floor(uTime * 24.0);
    float h = h11(id + slot * 13.1);
    float on = step(0.55, h);
    float r0 = 0.32 + 0.38 * h11(id * 3.7 + slot);
    float wdt = 0.18 + 0.3 * h11(id + 5.0);
    float line = (1.0 - smoothstep(wdt * 0.3, wdt, abs(fract(x) - 0.5))) * on * smoothstep(r0, r0 + 0.25, r);
    // optional edge mask (play level: the outer band only, so the centre, the target and the HUD stay clear)
    if (uSpeedEdge > 0.0) { float e = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)); line *= 1.0 - smoothstep(uSpeedEdge * 0.55, uSpeedEdge, e); }
    col = mix(col, uSpeedCol, clamp(line * uSpeed, 0.0, 1.0) * uSpeedMax);
  }
  col = mix(col, uFlashCol, clamp(uFlash, 0.0, 1.0));
  col = max(col, 0.0);
  #ifdef LINEAR_TONE_MAPPING
    col = LinearToneMapping(col);
  #elif defined( REINHARD_TONE_MAPPING )
    col = ReinhardToneMapping(col);
  #elif defined( ACES_FILMIC_TONE_MAPPING )
    col = ACESFilmicToneMapping(col);
  #elif defined( AGX_TONE_MAPPING )
    col = AgXToneMapping(col);
  #elif defined( NEUTRAL_TONE_MAPPING )
    col = NeutralToneMapping(col);
  #endif
  col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, uSat);
  // vignette (after tone mapping so it darkens evenly)
  vec2 vq = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  col *= 1.0 - uVignette * smoothstep(0.35, 1.05, length(vq) * 1.15);
  // letterbox: 2.39:1 at k = 1 on a 16:9 screen
  // (aspect-aware: an ultrawide canvas already is 2.39:1 and gets no bars; portrait gets at most the 16:9 bar)
  float bar = uLetterbox * clamp(0.5 * (1.0 - (uRes.x / uRes.y) / 2.39), 0.0, 0.128);
  col *= step(bar, uv.y) * step(uv.y, 1.0 - bar);
  vec4 o = vec4(clamp(col, 0.0, 1.0), 1.0);
  #ifdef SRGB_TRANSFER
    o = sRGBTransferOETF(o);
  #endif
  gl_FragColor = o;
}`;

class ScenePass extends Pass {
  readonly rt: THREE.WebGLRenderTarget;
  readonly mat: THREE.RawShaderMaterial;
  private quad: FullScreenQuad;
  /** Transparent effects, drawn after the ink so outlines never cross them. */
  overlay: THREE.Object3D | null = null;
  constructor(public scene: THREE.Scene, public camera: THREE.PerspectiveCamera, samples: number) {
    super();
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(4, 4) });
    this.rt.texture.name = 'fx.scene';
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: INK_VERT, fragmentShader: INK_FRAG,
      uniforms: { tColor: { value: this.rt.texture }, tDepth: { value: this.rt.depthTexture }, uTexel: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 1000 }, uInk: { value: 1 }, uInkColor: { value: new THREE.Color(0x1a1420) } },
      depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth,
    });
    this.quad = new FullScreenQuad(this.mat);
    this.needsSwap = true;
  }
  setSize(w: number, h: number): void {
    this.rt.setSize(w, h);
    // keep the line about one pixel at 720p and scale it with the height
    const px = Math.max(1, h / 720);
    this.mat.uniforms.uTexel.value.set(px / w, px / h);
  }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget): void {
    const ov = this.overlay, ovVis = ov ? ov.visible : false;
    if (ov) ov.visible = false;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    if (ov) ov.visible = ovVis;
    this.mat.uniforms.uNear.value = this.camera.near;
    this.mat.uniforms.uFar.value = this.camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
    if (ov && ovVis) {
      const ac = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(ov, this.camera);
      renderer.autoClear = ac;
    }
  }
  dispose(): void { this.rt.dispose(); this.mat.dispose(); this.quad.dispose(); }
}

class FinalPass extends Pass {
  readonly mat: THREE.RawShaderMaterial;
  private quad: FullScreenQuad;
  private tm: THREE.ToneMapping | -1 = -1;
  toneMapping: THREE.ToneMapping = THREE.NeutralToneMapping;
  constructor() {
    super();
    this.mat = new THREE.RawShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: FINAL_FRAG,
      uniforms: {
        tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
        uRadial: { value: 0 }, uRadialC: { value: new THREE.Vector2(0.5, 0.5) }, uChroma: { value: 0 },
        uTint: { value: new THREE.Color(1, 1, 1) }, uTintK: { value: 0 },
        uSpeed: { value: 0 }, uSpeedC: { value: new THREE.Vector2(0.5, 0.5) }, uSpeedCol: { value: new THREE.Color(1, 1, 1) }, uSpeedEdge: { value: 0 }, uSpeedMax: { value: 0.85 },
        uFlashCol: { value: new THREE.Color(1, 1, 1) }, uFlash: { value: 0 }, uVignette: { value: 0.35 }, uLetterbox: { value: 0 },
        uSat: { value: 1 }, toneMappingExposure: { value: 1 },
      },
      depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.mat);
    this.needsSwap = false;
  }
  setSize(w: number, h: number): void { this.mat.uniforms.uRes.value.set(w, h); }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    if (this.tm !== this.toneMapping) {
      this.tm = this.toneMapping;
      const d: Record<string, string> = {};
      if (THREE.ColorManagement.getTransfer(renderer.outputColorSpace) === THREE.SRGBTransfer) d.SRGB_TRANSFER = '';
      const names: Partial<Record<THREE.ToneMapping, string>> = {
        [THREE.LinearToneMapping]: 'LINEAR_TONE_MAPPING', [THREE.ReinhardToneMapping]: 'REINHARD_TONE_MAPPING',
        [THREE.ACESFilmicToneMapping]: 'ACES_FILMIC_TONE_MAPPING', [THREE.AgXToneMapping]: 'AGX_TONE_MAPPING', [THREE.NeutralToneMapping]: 'NEUTRAL_TONE_MAPPING',
      };
      const n = names[this.toneMapping]; if (n) d[n] = '';
      this.mat.defines = d; this.mat.needsUpdate = true;
    }
    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    this.mat.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
  dispose(): void { this.mat.dispose(); this.quad.dispose(); }
}

/** A target-chasing level (letterbox, tint, speed lines, vignette). */
class Level { v = 0; target = 0; rate = 6; step(dt: number) { this.v += (this.target - this.v) * (1 - Math.exp(-dt * this.rate)); } }

export interface PassTimes { scene: number; bloom: number; final: number; total: number }

export class Post {
  readonly composer: EffectComposer;
  readonly scenePass: ScenePass;
  readonly bloom: UnrealBloomPass;
  readonly finalPass: FinalPass;
  private U: Record<string, THREE.IUniform>;
  private time = 0;
  // kicks
  private flashK = 0; private flashRate = 7; private chromaK = 0; private radialK = 0;
  private radialAt: THREE.Vector3 | null = null; private speedAt: THREE.Vector3 | null = null;
  readonly letterboxL = new Level(); readonly tintL = new Level(); readonly speedL = new Level(); readonly vignetteL = new Level();
  private tintTarget = new THREE.Color(1, 1, 1);
  private v = new THREE.Vector3();
  enabled = true;
  private bloomScale = 1;
  private qualityLocked = false;
  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    const size = renderer.getSize(new THREE.Vector2());
    const pr = renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, { type: THREE.HalfFloatType, depthBuffer: true });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(size.x, size.y);
    this.scenePass = new ScenePass(scene, camera, 4);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.7, 0.4, 1.15);
    (this.bloom as unknown as { highPassUniforms: Record<string, THREE.IUniform> }).highPassUniforms.smoothWidth.value = 0.35;
    this.finalPass = new FinalPass();
    const bloomSize = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (w: number, h: number) => bloomSize(Math.max(2, Math.round(w * this.bloomScale)), Math.max(2, Math.round(h * this.bloomScale)));
    this.autoQuality(size.x * pr, size.y * pr);
    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.finalPass);
    this.U = this.finalPass.mat.uniforms;
    this.vignetteL.v = this.vignetteL.target = 0.32;
    this.letterboxL.rate = 5; this.speedL.rate = 10; this.tintL.rate = 3;
  }

  // ---- controls
  /** Whole-screen flash, k 0..1 (decays at `rate` per second). */
  flash(k: number, color = 0xffffff, rate = 7): void { this.flashK = Math.max(this.flashK, k); (this.U.uFlashCol.value as THREE.Color).set(color); this.flashRate = rate; }
  /** Chromatic aberration kick 0..1 (radial RGB split). */
  chroma(k: number): void { this.chromaK = Math.max(this.chromaK, k); }
  /** Radial (zoom) blur kick 0..1 toward a world point, or the screen centre. */
  radial(k: number, at?: THREE.Vector3): void { this.radialK = Math.max(this.radialK, k); this.radialAt = at ? (this.radialAt ?? new THREE.Vector3()).copy(at) : null; }
  /** Letterbox bars 0 (none) .. 1 (2.39:1). Eases there. */
  letterbox(k: number, instant = false): void { this.letterboxL.target = k; if (instant) this.letterboxL.v = k; }
  /** Colour tint of the assembly mood, k 0..1. */
  tint(color: number, k: number, instant = false): void { this.tintTarget.set(color); this.tintL.target = k; if (instant) { this.tintL.v = k; (this.U.uTint.value as THREE.Color).copy(this.tintTarget); } }
  /** Anime speed lines 0..1 rushing toward a world point (or the screen centre). */
  /** additive (play level): confine speed lines to an outer band of the screen (`edge` = band width in uv, 0 = off) at
   *  `max` opacity (default 0.85) */
  speedLineStyle(edge: number, max = 0.85): void { this.U.uSpeedEdge.value = edge; this.U.uSpeedMax.value = max; }
  speedLines(k: number, at?: THREE.Vector3 | null, color = 0xffffff): void { this.speedL.target = k; this.speedAt = at ? (this.speedAt ?? new THREE.Vector3()).copy(at) : null; (this.U.uSpeedCol.value as THREE.Color).set(color); }
  vignette(k: number): void { this.vignetteL.target = k; }
  /** Ink outline on/off (strength 0..1) and colour. */
  ink(k: number | boolean, color?: number): void { this.scenePass.mat.uniforms.uInk.value = typeof k === 'boolean' ? (k ? 1 : 0) : k; if (color !== undefined) this.scenePass.mat.uniforms.uInkColor.value.set(color); }
  bloomLevel(strength: number, threshold?: number, radius?: number): void { this.bloom.strength = strength; if (threshold !== undefined) this.bloom.threshold = threshold; if (radius !== undefined) this.bloom.radius = radius; }
  saturation(k: number): void { this.U.uSat.value = k; }
  toneMapping(t: THREE.ToneMapping): void { this.finalPass.toneMapping = t; }
  /** Clear every kick and level (back to normal). */
  reset(): void {
    this.flashK = this.chromaK = this.radialK = 0;
    for (const l of [this.letterboxL, this.tintL, this.speedL]) l.v = l.target = 0;
    this.vignetteL.v = this.vignetteL.target = 0.32;
  }

  private toScreen(p: THREE.Vector3, out: THREE.Vector2): void {
    this.v.copy(p).project(this.camera);
    out.set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5);
  }

  advance(dt: number): void {
    this.time += dt;
    this.flashK *= Math.exp(-dt * this.flashRate);
    this.chromaK *= Math.exp(-dt * 6);
    this.radialK *= Math.exp(-dt * 7);
    this.letterboxL.step(dt); this.tintL.step(dt); this.speedL.step(dt); this.vignetteL.step(dt);
    (this.U.uTint.value as THREE.Color).lerp(this.tintTarget, 1 - Math.exp(-dt * 4));
  }

  render(dt: number): void {
    this.advance(dt);
    const U = this.U;
    U.uTime.value = this.time;
    U.uFlash.value = this.flashK < 0.003 ? 0 : this.flashK;
    U.uChroma.value = this.chromaK < 0.003 ? 0 : this.chromaK;
    U.uRadial.value = this.radialK < 0.003 ? 0 : this.radialK;
    U.uLetterbox.value = this.letterboxL.v; U.uTintK.value = this.tintL.v; U.uSpeed.value = this.speedL.v < 0.003 ? 0 : this.speedL.v;
    U.uVignette.value = this.vignetteL.v;
    this.camera.updateMatrixWorld();
    if (this.radialAt) this.toScreen(this.radialAt, U.uRadialC.value as THREE.Vector2); else (U.uRadialC.value as THREE.Vector2).set(0.5, 0.5);
    if (this.speedAt) this.toScreen(this.speedAt, U.uSpeedC.value as THREE.Vector2); else (U.uSpeedC.value as THREE.Vector2).set(0.5, 0.5);
    if (!this.enabled) { this.renderer.setRenderTarget(null); this.renderer.render(this.scenePass.scene, this.camera); return; }
    this.composer.render(dt);
  }

  /**
   * Cost knobs. msaa: samples of the scene target (0, 2, 4). bloomScale: bloom resolution relative to the screen (1 =
   * the usual half-res chain, 0.5 = quarter). Without a call they follow the pixel count: above ~1.3 MP, msaa 2 and 0.5.
   */
  quality(o: { msaa?: number; bloomScale?: number }): void {
    this.qualityLocked = true;
    this.applyQuality(o.msaa ?? this.scenePass.rt.samples, o.bloomScale ?? this.bloomScale);
  }
  private autoQuality(pw: number, ph: number): void {
    if (this.qualityLocked) return;
    const big = pw * ph > 1.3e6;
    this.applyQuality(big ? 2 : 4, big ? 0.5 : 1);
  }
  private applyQuality(msaa: number, bloomScale: number): void {
    const rt = this.scenePass.rt;
    if (rt.samples !== msaa) { rt.samples = msaa; rt.dispose(); }
    if (bloomScale !== this.bloomScale) {
      this.bloomScale = bloomScale;
      const sz = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.bloom.setSize(sz.x, sz.y);
    }
  }

  resize(w: number, h: number): void {
    const pr = this.renderer.getPixelRatio();
    this.autoQuality(w * pr, h * pr);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
  }

  /** GPU-synchronised timing of each pass, averaged over n frames (ms). Uses wall-clock time: a dev tool only. */
  bench(n = 30): PassTimes {
    const gl = this.renderer.getContext();
    const px = new Uint8Array(4);
    const sync = () => { this.renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    const time = (fn: () => void) => { sync(); const t0 = performance.now(); for (let i = 0; i < n; i++) fn(); sync(); return (performance.now() - t0) / n; };
    const passes = this.composer.passes;
    const run = (upto: number) => () => {
      for (let i = 0; i < passes.length; i++) passes[i].enabled = i < upto;
      this.composer.render(0);
    };
    const baseline = time(() => { this.renderer.setRenderTarget(null); this.renderer.render(this.scenePass.scene, this.camera); });
    const t1 = time(run(1)), t2 = time(run(2)), t3 = time(run(3));
    for (const p of passes) p.enabled = true;
    const r = (x: number) => Math.round(x * 100) / 100;
    return { scene: r(t1), bloom: r(t2 - t1), final: r(t3 - t2), total: r(t3), ...{ plainRender: r(baseline) } } as PassTimes;
  }
}
