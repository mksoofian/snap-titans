/**
 * Open sea: a large flat plane with cel-banded waves computed in the fragment shader, a gold sun glitter path and a
 * fresnel blend to the horizon colour. `seaWave(x, z, t)` is the same swell in JS (boats bob on it).
 */
import * as THREE from 'three';
import { SUN_DIR } from './layout';

/** Swell height (m) at a world point; matches the shader's large waves. */
export function seaWave(x: number, z: number, t: number): number {
  return Math.sin(x * 0.11 + t * 0.9) * 0.22 + Math.sin(z * 0.07 - x * 0.04 + t * 0.6) * 0.28 + Math.sin((x + z) * 0.19 + t * 1.4) * 0.08;
}

export class Water extends THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  readonly u: Record<string, THREE.IUniform>;
  constructor(x0: number, x1: number, z0: number, z1: number, y: number) {
    const u = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uT: { value: 0 },
      uDeep: { value: new THREE.Color(0x34457a) },
      uMid: { value: new THREE.Color(0x5867a0) },
      uLight: { value: new THREE.Color(0x8f87b8) },
      uSky: { value: new THREE.Color(0xe6a891) },
      uGlint: { value: new THREE.Color(0xffd890) },
      uSun: { value: SUN_DIR.clone() },
      uWallX: { value: x0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: u, fog: true,
      vertexShader: /* glsl */ `
        varying vec3 vW;
        #include <fog_pars_vertex>
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          vec4 mvPosition = viewMatrix * w;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform float uT, uWallX;
        uniform vec3 uDeep, uMid, uLight, uSky, uGlint, uSun;
        varying vec3 vW;
        #include <fog_pars_fragment>
        vec2 grad(vec2 p, float t) {
          // analytic slope of a few travelling sines (x, z)
          vec2 g = vec2(0.0);
          g += vec2(0.11, 0.0) * cos(p.x * 0.11 + t * 0.9) * 0.22;
          g += vec2(-0.04, 0.07) * cos(p.y * 0.07 - p.x * 0.04 + t * 0.6) * 0.28;
          g += vec2(0.19, 0.19) * cos((p.x + p.y) * 0.19 + t * 1.4) * 0.08;
          g += vec2(0.53, 0.31) * cos(p.x * 0.53 + p.y * 0.31 + t * 2.3) * 0.05;
          g += vec2(-0.37, 0.71) * cos(-p.x * 0.37 + p.y * 0.71 + t * 2.9) * 0.035;
          g += vec2(1.3, -0.9) * cos(p.x * 1.3 - p.y * 0.9 + t * 3.7) * 0.012;
          return g;
        }
        void main() {
          vec2 p = vW.xz;
          vec3 n = normalize(vec3(-grad(p, uT).x * 2.2, 1.0, -grad(p, uT).y * 2.2));
          vec3 v = normalize(cameraPosition - vW);
          float fres = pow(1.0 - max(0.0, dot(n, v)), 4.0);
          // cel bands from the slope facing the sun
          float lam = dot(n, normalize(vec3(uSun.x, 0.9, uSun.z)));
          vec3 col = uDeep;
          col = mix(col, uMid, step(0.955, lam));
          col = mix(col, uLight, step(0.985, lam) * 0.8);
          // horizon / sky reflection at grazing angles
          col = mix(col, uSky, smoothstep(0.25, 0.7, fres));
          // sun glitter path: hard sparkles where the reflected view meets the sun
          vec3 r = reflect(-v, n);
          float sp = max(0.0, dot(r, uSun));
          float glint = step(0.9965, sp) + step(0.985, sp) * 0.35;
          float path = pow(max(0.0, dot(normalize(vec3(r.x, 0.0, r.z)), normalize(vec3(uSun.x, 0.0, uSun.z)))), 60.0);
          col = mix(col, uGlint, clamp(glint, 0.0, 1.0) * (0.4 + 0.6 * path));
          // foam line along the sea wall
          float foam = 1.0 - smoothstep(0.0, 1.6 + sin(p.y * 0.4 + uT * 1.7) * 0.5, vW.x - uWallX);
          col = mix(col, vec3(0.92, 0.88, 0.9), step(0.55, foam) * 0.85);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 1, 1).rotateX(-Math.PI / 2);
    super(g, mat);
    this.u = u;
    this.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    this.receiveShadow = false;
    this.name = 'sea';
  }
  update(t: number): void { this.u.uT.value = t; }
  setSkyTint(c: THREE.Color): void { (this.u.uSky.value as THREE.Color).copy(c); }
}
