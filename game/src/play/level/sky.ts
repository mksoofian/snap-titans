/**
 * Level sky: a night dome (deep blue gradient, stars, thin moonlit cloud, a low moon disc with a halo), drifting ash
 * (one Points draw, animated in the vertex shader around the camera, no per-frame work but two uniforms), the falling
 * streak (the only orange in the sky: an Ember coming down far away now and then) and the two sweeping searchlights.
 * Deterministic: everything is a function of sim time t and fixed hashes.
 */
import * as THREE from 'three';
import { hash01 } from '../../core/rng';

/** direction TO the moon (low in the north-west, about 17 degrees up) */
export const MOON_DIR = new THREE.Vector3(-0.42, 0.3, 0.86).normalize();

const lin = (hex: number): THREE.Color => new THREE.Color(hex);

export function buildSkyDome(): { mesh: THREE.Mesh; uTime: { value: number } } {
  const uTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uMoon: { value: MOON_DIR },
      uZen: { value: lin(0x03060f) }, uMid: { value: lin(0x0b142b) }, uHor: { value: lin(0x1c2740) },
      uMoonCol: { value: lin(0xe4ebf7) }, uCloud: { value: lin(0x3a4762) },
    },
    vertexShader: /* glsl */`
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uMoon, uZen, uMid, uHor, uMoonCol, uCloud;
      varying vec3 vW;
      float hh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vW - cameraPosition);
        float y = d.y;
        vec3 col = mix(uHor, uMid, smoothstep(-0.02, 0.22, y));
        col = mix(col, uZen, smoothstep(0.22, 0.85, y));
        col *= 0.7 + 0.3 * smoothstep(-0.3, 0.0, y);
        // moon glow and halo
        float md = dot(d, uMoon);
        col += uMoonCol * (pow(max(md, 0.0), 180.0) * 0.35 + pow(max(md, 0.0), 12.0) * 0.045);
        // stars (none near the horizon or the moon)
        vec3 sp = d * 260.0; vec3 ci = floor(sp);
        float sh = hh(ci);
        float star = step(0.986, sh) * smoothstep(0.42, 0.0, length(fract(sp) - 0.5));
        float tw = 0.65 + 0.35 * sin(uTime * (1.5 + sh * 4.0) + sh * 60.0);
        float sky = smoothstep(0.04, 0.25, y) * (1.0 - smoothstep(0.985, 0.999, md));
        // thin cloud streaks, lit from the moon side
        vec2 cp = d.xz / (y + 0.12);
        float c = fbm(vec2(cp.x * 0.9 + uTime * 0.004, cp.y * 2.6)) ;
        float cl = smoothstep(0.52, 0.86, c) * smoothstep(0.0, 0.18, y) * 0.7;
        vec3 ccol = uCloud * (0.55 + 1.3 * pow(max(md, 0.0), 6.0));
        col += vec3(0.75, 0.82, 1.0) * star * tw * sky * (0.6 + 1.6 * fract(sh * 97.0)) * (1.0 - cl);
        // moon disc with soft maria
        float disc = smoothstep(0.99955, 0.99975, md);
        float maria = 0.82 + 0.18 * fbm(d.xy * 900.0);
        col = mix(col, uMoonCol * 2.4 * maria, disc * (1.0 - cl * 0.6));
        col = mix(col, ccol, cl);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), mat);
  mesh.name = 'sky';
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return { mesh, uTime };
}

/** direction TO the sun for the daytime harbour (teen cast): east-south-east over the sea, about 28 degrees up */
export const SUN_DIR = new THREE.Vector3(0.72, 0.47, -0.5).normalize();
/** the daytime haze / horizon colour (fog and background use it so far things melt into the sky) */
export const DAY_HAZE = 0xc4d8e8;

/** The daytime sky (teen cast): saturated blue overhead to a pale haze at the horizon, a visible sun with a warm glow,
 *  and stylised cumulus lit warm on the sun side with cool blue-grey bellies. `sunK` scales the disc (the environment
 *  copy uses a dim one so the sun does not blow out every reflection). */
export interface DaySkyLook { sun: THREE.Vector3; zen: number; mid: number; hor: number; /** cloud threshold (higher = fewer clouds) */ cloud: number }
const HARBOUR_SKY: DaySkyLook = { sun: SUN_DIR, zen: 0x2a6fd0, mid: 0x62a4e6, hor: DAY_HAZE, cloud: 0.5 };
/** `look` (round 6): another stage's sun, sky colours and cloud cover; the default is the harbour's sky */
export function buildDaySky(sunK = 1, look: DaySkyLook = HARBOUR_SKY): { mesh: THREE.Mesh; uTime: { value: number } } {
  const uTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime, uSunK: { value: sunK }, uCloudLo: { value: look.cloud },
      uSun: { value: look.sun },
      uZen: { value: lin(look.zen) }, uMid: { value: lin(look.mid) }, uHor: { value: lin(look.hor) },
      uSunCol: { value: lin(0xfff1d6) },
    },
    vertexShader: /* glsl */`
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uSunK, uCloudLo; uniform vec3 uSun, uZen, uMid, uHor, uSunCol;
      varying vec3 vW;
      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vW - cameraPosition);
        float y = d.y;
        vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.25, y));
        col = mix(col, uZen, smoothstep(0.25, 0.9, y));
        float md = max(dot(d, uSun), 0.0);
        // warm forward scatter around the sun, stronger near the horizon
        col += uSunCol * (pow(md, 6.0) * 0.22 + pow(md, 48.0) * 0.35) * (0.6 + 0.4 * (1.0 - smoothstep(0.0, 0.5, y)));
        // cumulus: a flat cloud layer, fbm shapes, lit from the sun side
        vec2 cp = d.xz / (y + 0.08) * 1.1 + vec2(uTime * 0.004, uTime * 0.0015);
        float c = fbm(cp);
        float cl = smoothstep(uCloudLo, uCloudLo + 0.22, c) * smoothstep(0.02, 0.16, y) * (1.0 - 0.9 * smoothstep(0.95, 0.993, md)); // a clear patch round the sun
        float c2 = fbm(cp + uSun.xz * 0.22);
        float lit = clamp(0.55 + (c - c2) * 5.0, 0.0, 1.0);
        vec3 ccol = mix(vec3(0.56, 0.63, 0.76), vec3(1.05, 0.98, 0.9), lit) * (1.0 + 0.6 * pow(md, 4.0));
        ccol = mix(ccol, uHor, 1.0 - smoothstep(0.03, 0.3, y)); // far clouds fade into the haze
        col = mix(col, ccol, cl * 0.92);
        // sun disc (behind thin cloud it still glows)
        float disc = smoothstep(0.99935, 0.9996, md);
        col += uSunCol * disc * 14.0 * uSunK * (1.0 - cl * 0.7);
        col += uSunCol * pow(md, 900.0) * 3.0 * uSunK;
        if (y < 0.0) col = uHor;
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), mat);
  mesh.name = 'sky';
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return { mesh, uTime };
}

/** drifting ash around the camera */
export function buildAsh(count = 1600): { points: THREE.Points; uTime: { value: number } } {
  const seeds = new Float32Array(count * 3), size = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    seeds[i * 3] = hash01(i, 71); seeds[i * 3 + 1] = hash01(i, 72); seeds[i * 3 + 2] = hash01(i, 73);
    size[i] = 0.03 + 0.07 * hash01(i, 74) ** 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const uTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime, uBox: { value: new THREE.Vector3(90, 36, 90) }, uCol: { value: lin(0x7d838d) } },
    vertexShader: /* glsl */`
      attribute float size; uniform float uTime; uniform vec3 uBox; varying float vA;
      void main() {
        vec3 s = position;
        vec3 drift = vec3(1.4, -0.55, 0.6) * uTime + vec3(sin(uTime * 0.7 + s.x * 30.0), 0.0, cos(uTime * 0.53 + s.z * 30.0)) * 0.8;
        vec3 w = s * uBox + drift;
        vec3 rel = mod(w - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5;
        vec3 wp = cameraPosition + rel;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = -mv.z;
        gl_PointSize = clamp(size * 700.0 / max(dist, 0.5), 1.0, 4.0);
        vA = smoothstep(0.5, 3.0, dist) * (1.0 - smoothstep(26.0, 44.0, dist));
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCol; varying float vA;
      void main() { vec2 p = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.15, length(p)) * vA * 0.32; if (a < 0.01) discard; gl_FragColor = vec4(uCol, a); }`,
    transparent: true, depthWrite: false, fog: false,
  });
  const points = new THREE.Points(g, mat);
  points.name = 'ash';
  points.frustumCulled = false;
  points.renderOrder = 5;
  return { points, uTime };
}

/** The falling streak: far away, every 11 to 19 s, 1.4 s long. Orange is allowed here (an Ember falling). */
export interface Streak { mesh: THREE.Mesh; update(t: number): void }
export function buildStreak(): Streak {
  const pos = new Float32Array(4 * 3), uv = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
  const g = new THREE.BufferGeometry();
  const pa = new THREE.BufferAttribute(pos, 3); pa.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pa); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  const uFade = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: { uFade, uHead: { value: new THREE.Color(0xffd29a).multiplyScalar(5) }, uTail: { value: new THREE.Color(0xff6a12).multiplyScalar(2.2) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      uniform float uFade; uniform vec3 uHead, uTail; varying vec2 vUv;
      void main() {
        float across = 1.0 - abs(vUv.y - 0.5) * 2.0;
        float along = vUv.x;               // 0 tail .. 1 head
        float a = pow(along, 2.2) * across * across * uFade;
        vec3 c = mix(uTail, uHead, smoothstep(0.8, 1.0, along));
        gl_FragColor = vec4(c * a, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'ember-streak';
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;
  mesh.visible = false;
  const head = new THREE.Vector3(), tail = new THREE.Vector3(), side = new THREE.Vector3(), dir = new THREE.Vector3();
  const PERIOD = 15, LIFE = 1.4, R = 1100;
  return {
    mesh,
    update(t) {
      const k = Math.floor(t / PERIOD), start = k * PERIOD + 2 + hash01(k, 81) * (PERIOD - 4 - LIFE);
      const u = (t - start) / LIFE;
      if (u < 0 || u > 1) { mesh.visible = false; return; }
      mesh.visible = true;
      // pick a sky direction, mostly north and east (where the cameras look), 14..34 degrees up, falling down-sideways
      const az = (-0.9 + 2.2 * hash01(k, 82)) , el0 = 0.38 + 0.3 * hash01(k, 83), dx = hash01(k, 84) < 0.5 ? -1 : 1;
      const el = el0 - u * 0.16, a2 = az + dx * u * 0.12;
      head.set(Math.sin(a2) * Math.cos(el), Math.sin(el), Math.cos(a2) * Math.cos(el)).multiplyScalar(R);
      const elT = el0 - Math.max(0, u - 0.35) * 0.16, aT = az + dx * Math.max(0, u - 0.35) * 0.12;
      tail.set(Math.sin(aT) * Math.cos(elT), Math.sin(elT), Math.cos(aT) * Math.cos(elT)).multiplyScalar(R);
      if (tail.distanceToSquared(head) < 1) tail.set(head.x - dx * 4, head.y + 8, head.z);
      dir.subVectors(head, tail).normalize();
      side.crossVectors(dir, head).normalize().multiplyScalar(2.2);
      pos[0] = tail.x - side.x; pos[1] = tail.y - side.y; pos[2] = tail.z - side.z;
      pos[3] = head.x - side.x; pos[4] = head.y - side.y; pos[5] = head.z - side.z;
      pos[6] = tail.x + side.x; pos[7] = tail.y + side.y; pos[8] = tail.z + side.z;
      pos[9] = head.x + side.x; pos[10] = head.y + side.y; pos[11] = head.z + side.z;
      pa.needsUpdate = true;
      uFade.value = Math.min(1, u * 6) * (1 - Math.max(0, (u - 0.8) / 0.2));
    },
  };
}

/** Two searchlight beams sweeping the sky from the edge of the quarter (pale steel blue, never orange). */
export interface Searchlights { group: THREE.Group; update(t: number): void }
export function buildSearchlights(bases: [number, number, number][]): Searchlights {
  const group = new THREE.Group();
  group.name = 'searchlights';
  const LEN = 320;
  const geo = new THREE.CylinderGeometry(0.7, 22, LEN, 24, 1, true);
  geo.translate(0, LEN / 2, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(0xc4d3f0) } },
    vertexShader: /* glsl */`
      varying float vT; varying vec3 vN; varying vec3 vV;
      void main() {
        vT = position.y / ${LEN.toFixed(1)};
        vec4 w = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCol; varying float vT; varying vec3 vN; varying vec3 vV;
      void main() {
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
        float a = edge * (1.0 - smoothstep(0.0, 1.0, vT)) * smoothstep(0.0, 0.02, vT) * 0.16;
        gl_FragColor = vec4(uCol * a, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const beams: THREE.Mesh[] = [];
  for (const b of bases) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(b[0], b[1], b[2]);
    m.frustumCulled = false;
    m.renderOrder = 4;
    group.add(m);
    beams.push(m);
  }
  return {
    group,
    update(t) {
      for (let i = 0; i < beams.length; i++) {
        const m = beams[i];
        const yaw = Math.sin(t * 0.13 + i * 2.1) * 0.9 + i * Math.PI + Math.sin(t * 0.041 + i) * 0.5;
        const tilt = 0.45 + 0.22 * Math.sin(t * 0.21 + i * 1.3);
        m.rotation.set(0, yaw, 0);
        m.rotateX(tilt);
      }
    },
  };
}
