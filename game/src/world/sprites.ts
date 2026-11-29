/**
 * Soft round point sprites sized in metres (lamp halos, steam puffs, hit flashes) and additive ground light pools.
 * One draw call each. No textures: the falloff is computed in the shader.
 */
import * as THREE from 'three';

const _v2 = new THREE.Vector2();

const VS = /* glsl */ `
attribute float size;
attribute float alpha;
attribute vec3 tint;
uniform float uScale;
varying float vAlpha;
varying vec3 vTint;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(size * uScale / max(0.1, -mv.z), 0.0, 480.0);
  vAlpha = alpha;
  vTint = tint;
}`;
const FS = /* glsl */ `
uniform float uSoft;
uniform float uGain;
varying float vAlpha;
varying vec3 vTint;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = mix(1.0 - d, pow(1.0 - d, 2.2), uSoft) * vAlpha;
  gl_FragColor = vec4(vTint * uGain, a);
  #include <colorspace_fragment>
}`;

/** A fixed-size pool of round sprites. Write pos/size/alpha/tint arrays, then call commit(). */
export class SpriteCloud extends THREE.Points {
  readonly pos: Float32Array;
  readonly size: Float32Array;
  readonly alpha: Float32Array;
  readonly tint: Float32Array;
  readonly uniforms: { uScale: { value: number }; uSoft: { value: number }; uGain: { value: number } };
  constructor(readonly count: number, opts: { additive?: boolean; soft?: number; gain?: number; color?: number } = {}) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3), size = new Float32Array(count), alpha = new Float32Array(count), tint = new Float32Array(count * 3);
    const c = new THREE.Color(opts.color ?? 0xffffff);
    for (let i = 0; i < count; i++) { tint[i * 3] = c.r; tint[i * 3 + 1] = c.g; tint[i * 3 + 2] = c.b; }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('tint', new THREE.BufferAttribute(tint, 3).setUsage(THREE.DynamicDrawUsage));
    const uniforms = { uScale: { value: 500 }, uSoft: { value: opts.soft ?? 0.5 }, uGain: { value: opts.gain ?? 1 } };
    const m = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, uniforms, transparent: true, depthWrite: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    super(g, m);
    this.pos = pos; this.size = size; this.alpha = alpha; this.tint = tint; this.uniforms = uniforms;
    this.frustumCulled = false;
    this.onBeforeRender = (r, _s, cam) => {
      const pc = cam as THREE.PerspectiveCamera;
      r.getDrawingBufferSize(_v2);
      uniforms.uScale.value = _v2.y * 0.5 * pc.projectionMatrix.elements[5];
    };
  }
  setTint(i: number, c: THREE.Color): void { this.tint[i * 3] = c.r; this.tint[i * 3 + 1] = c.g; this.tint[i * 3 + 2] = c.b; }
  commit(): void {
    const a = this.geometry.attributes;
    a.position.needsUpdate = true; a.size.needsUpdate = true; a.alpha.needsUpdate = true; a.tint.needsUpdate = true;
  }
}

/** Additive warm discs on the ground under lamps (instanced quads with a radial falloff). */
export function lightPools(points: readonly THREE.Vector3[], radius: number, color: number, strength: number): THREE.InstancedMesh {
  const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uK: { value: strength } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uK; varying vec2 vUv;
      void main() { float d = length(vUv); float a = pow(max(0.0, 1.0 - d), 1.8) * uK; gl_FragColor = vec4(uColor * a, 1.0);
      #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const im = new THREE.InstancedMesh(geo, mat, points.length);
  const m = new THREE.Matrix4();
  points.forEach((p, i) => { m.makeScale(radius, 1, radius).setPosition(p); im.setMatrixAt(i, m); });
  im.instanceMatrix.needsUpdate = true;
  im.frustumCulled = false;
  im.renderOrder = 1;
  return im;
}
