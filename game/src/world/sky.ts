/**
 * Dusk sky dome: violet zenith, lilac middle, peach-gold horizon, a low sun with a wide glow, banded cel clouds that
 * drift slowly. It follows the camera (onBeforeRender), so any camera far plane above ~1000 m works.
 * setMood(k) blends toward the deeper, hotter assembly palette.
 */
import * as THREE from 'three';
import { SKY, SUN_DIR } from './layout';

const C = (hex: number) => new THREE.Color(hex);
const pair = (p: readonly [number, number]) => [C(p[0]), C(p[1])] as const;

export class Sky extends THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  private cols = {
    zenith: pair(SKY.zenith), mid: pair(SKY.mid), horizon: pair(SKY.horizon), sunGlow: pair(SKY.sunGlow),
    sunDisc: pair(SKY.sunDisc), cloud: pair(SKY.cloud), cloudLit: pair(SKY.cloudLit),
  };
  readonly u = {
    uZenith: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
    uSunGlow: { value: new THREE.Color() }, uSunDisc: { value: new THREE.Color() }, uCloud: { value: new THREE.Color() },
    uCloudLit: { value: new THREE.Color() }, uFog: { value: new THREE.Color(0xc79aa6) }, uSun: { value: new THREE.Vector3(SUN_DIR.x, 0.13, SUN_DIR.z).normalize() }, uT: { value: 0 }, uMood: { value: 0 },
  };
  constructor(radius = 900) {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
          vec4 p = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
          gl_Position = p.xyww; // on the far plane
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith, uMid, uHorizon, uSunGlow, uSunDisc, uCloud, uCloudLit, uSun, uFog;
        uniform float uT, uMood;
        varying vec3 vDir;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
        }
        float fbm(vec2 p) { return vn(p) * 0.55 + vn(p * 2.03 + 7.1) * 0.28 + vn(p * 4.1 + 3.3) * 0.17; }
        void main() {
          vec3 d = normalize(vDir);
          float el = d.y;
          float s = max(0.0, dot(d, uSun));
          // vertical gradient
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, el));
          col = mix(col, uZenith, smoothstep(0.18, 0.75, el));
          // warm glow around the sun, wide and low
          float glow = pow(s, 8.0) * 0.5 + pow(s, 60.0) * 0.45;
          float horizonBand = exp(-abs(el) * 9.0) * pow(s, 1.5);
          col = mix(col, uSunGlow, clamp(glow + horizonBand * 0.7, 0.0, 1.0));
          // below the horizon (hidden by sea and land) keep a darker haze
          col = mix(col, uFog, smoothstep(0.0, -0.05, el));
          // cloud bands: long streaks along the azimuth, stacked low in the sky
          float az = atan(d.z, d.x);
          vec2 cp = vec2(az * 5.0 + uT * 0.004, el * 26.0);
          float band = smoothstep(0.015, 0.06, el) * (1.0 - smoothstep(0.26, 0.42, el));
          float n = fbm(vec2(cp.x * 1.2, cp.y * 0.55)) + fbm(vec2(cp.x * 3.1 + 2.0, cp.y * 1.1)) * 0.35;
          float cov = smoothstep(0.78, 0.92, n * band + band * 0.22);
          float cov2 = smoothstep(0.92, 1.02, n * band + band * 0.22);
          float lit = clamp(pow(s, 3.0) * 1.3 + 0.15, 0.0, 1.0);
          vec3 cc = mix(uCloud, uCloudLit, lit);
          col = mix(col, cc, cov * 0.85);
          col = mix(col, mix(cc, uSunDisc, lit * 0.6), cov2 * 0.7); // brighter cel cap on the thick parts
          // sun disc with a hard cel edge, sitting just above the horizon
          float disc = smoothstep(0.99978, 0.99984, s);
          col = mix(col, uSunDisc, disc);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
      uniforms: {},
    });
    super(new THREE.SphereGeometry(radius, 48, 24), mat);
    mat.uniforms = this.u;
    this.name = 'sky';
    this.frustumCulled = false;
    this.renderOrder = -10;
    this.onBeforeRender = (_r, _s, cam) => { this.position.copy(cam.position); this.updateMatrixWorld(); };
    this.setMood(0);
  }
  setMood(k: number): void {
    const c = this.cols, u = this.u;
    u.uZenith.value.copy(c.zenith[0]).lerp(c.zenith[1], k);
    u.uMid.value.copy(c.mid[0]).lerp(c.mid[1], k);
    u.uHorizon.value.copy(c.horizon[0]).lerp(c.horizon[1], k);
    u.uSunGlow.value.copy(c.sunGlow[0]).lerp(c.sunGlow[1], k);
    u.uSunDisc.value.copy(c.sunDisc[0]).lerp(c.sunDisc[1], k);
    u.uCloud.value.copy(c.cloud[0]).lerp(c.cloud[1], k);
    u.uCloudLit.value.copy(c.cloudLit[0]).lerp(c.cloudLit[1], k);
    u.uMood.value = k;
  }
  update(t: number): void { this.u.uT.value = t; }
  /** Colour below the horizon (matches the scene fog so distant ground blends in). */
  setFog(c: THREE.Color): void { this.u.uFog.value.copy(c); }
}
