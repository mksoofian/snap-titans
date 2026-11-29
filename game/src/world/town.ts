/**
 * Toy-box town (x < -24): rows of colourful buildings 9 to 24 m tall with awnings, shopfronts, lit windows, cornices
 * and varied roofs, a terminus row across the far end, trees on the pavement, and the teal-domed clock tower.
 * Everything is added to PartBuilders (merged by the harbour into a few chunk meshes).
 */
import * as THREE from 'three';
import { PartBuilder, type V2 } from '../gfx/build';
import { Rng } from '../core/rng';
import { PAL } from '../core/types';
import { LAYOUT, WC } from './layout';

const shade = (hex: number, k: number): number => {
  const c = new THREE.Color(hex);
  return new THREE.Color(c.r * k, c.g * k, c.b * k).getHex();
};

export interface BuildingSpec { width: number; depth: number; height: number; awning: boolean; shop: boolean; detail: number }

/**
 * One building in a local frame: facade faces +X at x = 0, spans z in [0, width], extends to x = -depth.
 * detail 1 = front row (shops, awnings, balconies); 0.5 = back row (windows only).
 */
export function building(b: PartBuilder, r: Rng, s: BuildingSpec): void {
  const { width: w, depth: d, height: h } = s;
  const zc = w / 2;
  const paint = r.pick(WC.facades);
  const trim = r.chance(0.5) ? 0xf3e7d2 : shade(paint, 0.72);
  b.box([d, h, w], { at: [-d / 2, h / 2, zc], c: paint, bevel: 0.12 });
  // corner quoins / pilasters on the facade edges
  b.box([0.35, h - 0.6, 0.6], { at: [0.12, h / 2, 0.3], c: trim, bevel: 0 });
  b.box([0.35, h - 0.6, 0.6], { at: [0.12, h / 2, w - 0.3], c: trim, bevel: 0 });
  const groundH = 3.8;
  if (s.shop) {
    const band = r.pick(WC.awnings);
    b.box([0.3, groundH, w - 0.6], { at: [0.05, groundH / 2, zc], c: shade(paint, 0.62), bevel: 0 });
    b.box([0.3, 2.3, w * 0.62], { at: [0.18, 1.55, zc - w * 0.12], c: r.chance(0.8) ? WC.windowLit : WC.windowLit2, glow: 0.85, bevel: 0 });
    b.box([0.34, 2.6, 1.3], { at: [0.18, 1.3, w - 1.6], c: shade(band, 0.5), bevel: 0 }); // door
    b.box([0.4, 0.7, w - 0.4], { at: [0.2, groundH - 0.35, zc], c: band, bevel: 0 }); // sign band
    if (s.awning) {
      const n = Math.max(3, Math.round((w - 1) / 1.3));
      const sw = (w - 1) / n;
      const ca = band, cb = 0xf4ecdc;
      for (let i = 0; i < n; i++) {
        b.wedge([sw, 0.9, 2.4], { at: [1.2, groundH - 0.9, 0.5 + sw * (i + 0.5)], rot: [0, 90, 0], front: 0.18, c: i % 2 ? cb : ca, bevel: 0 });
      }
      b.box([0.08, 0.35, w - 1], { at: [2.4, groundH - 1.42, zc], c: ca, bevel: 0 }); // valance
    }
  } else {
    b.box([0.25, groundH, w - 0.6], { at: [0.05, groundH / 2, zc], c: shade(paint, 0.82), bevel: 0 });
    b.box([0.3, 2.4, 1.3], { at: [0.15, 1.2, zc], c: shade(paint, 0.45), bevel: 0 });
  }
  b.box([0.5, 0.35, w], { at: [0.15, groundH + 0.15, zc], c: trim, bevel: 0 }); // string course
  // upper floors
  const floors = Math.max(1, Math.floor((h - groundH - 1.2) / 3.2));
  const n = Math.max(1, Math.floor((w - 1.2) / 2.6));
  const pitch = (w - 1.2) / n;
  const litBias = r.range(0.35, 0.7);
  for (let f = 0; f < floors; f++) {
    const y = groundH + 1.9 + f * 3.2;
    const balcony = s.detail >= 1 && f === 0 && r.chance(0.35);
    for (let i = 0; i < n; i++) {
      const z = 0.6 + pitch * (i + 0.5);
      const lit = r.chance(litBias);
      b.box([0.22, 2.0, 1.25], { at: [0.08, y, z], c: trim, bevel: 0 });
      b.box([0.26, 1.6, 0.9], { at: [0.1, y, z], c: lit ? (r.chance(0.7) ? WC.windowLit : WC.windowLit2) : WC.windowDark, glow: lit ? 0.8 : 0, bevel: 0 });
      if (s.detail >= 1 && !lit && r.chance(0.3)) { // shutters
        b.box([0.12, 1.7, 0.4], { at: [0.22, y, z - 0.7], c: r.pick(WC.awnings), bevel: 0 });
        b.box([0.12, 1.7, 0.4], { at: [0.22, y, z + 0.7], c: r.pick(WC.awnings), bevel: 0 });
      }
    }
    if (balcony) {
      b.box([1.2, 0.2, w * 0.6], { at: [0.6, y - 1.1, zc], c: trim, bevel: 0 });
      b.box([0.08, 0.8, w * 0.6], { at: [1.15, y - 0.6, zc], c: WC.iron, bevel: 0 });
    }
  }
  // cornice
  b.box([1.0, 0.55, w + 0.3], { at: [0.05, h + 0.05, zc], c: trim, bevel: 0.1 });
  b.box([d, 0.3, w], { at: [-d / 2, h + 0.15, zc], c: trim, bevel: 0 });
  // roof
  const kind = r.next();
  if (kind < 0.42) {
    // gable, ridge along z
    const rh = r.range(2.6, 4.6);
    const pts: V2[] = [[-d / 2 - 0.4, 0], [d / 2 + 0.4, 0], [0, rh]];
    b.prism(pts, w + 0.4, { axis: 'z', at: [-d / 2, h + 0.3, zc], c: r.chance(0.65) ? WC.roofTile : WC.roofSlate, bevel: 0.08 });
    if (r.chance(0.6)) b.box([0.9, 2.2, 0.9], { at: [-d * 0.3, h + rh * 0.7, w * r.range(0.2, 0.8)], c: shade(paint, 0.7), bevel: 0.05 });
  } else if (kind < 0.62) {
    // mansard with dormers
    const rh = 2.8;
    b.box([d + 0.2, rh, w + 0.2], { at: [-d / 2, h + 0.3 + rh / 2, zc], c: WC.roofSlate, taper: [0.62, 0.86], bevel: 0.1 });
    for (let i = 0; i < Math.max(1, n - 1); i++) {
      const z = (w / Math.max(1, n - 1)) * (i + 0.5);
      b.box([1.4, 1.6, 1.1], { at: [0.05 - d * 0.1, h + 1.5, z], c: trim, bevel: 0.05 });
      b.box([0.2, 1.0, 0.7], { at: [0.75 - d * 0.1, h + 1.4, z], c: r.chance(0.6) ? WC.windowLit : WC.windowDark, glow: 0.7, bevel: 0 });
    }
  } else if (kind < 0.8) {
    // flat with parapet, chimneys and a water tank
    b.box([0.4, 0.9, w], { at: [0, h + 0.75, zc], c: trim, bevel: 0 });
    b.box([1.0, 1.8, 1.0], { at: [-d * 0.6, h + 1.2, w * 0.25], c: shade(paint, 0.6), bevel: 0.05 });
    if (r.chance(0.5)) {
      b.cyl(1.2, 2.0, { at: [-d * 0.55, h + 2.4, w * 0.7], c: WC.timber, seg: 10 });
      b.cone(1.35, 0.9, { at: [-d * 0.55, h + 3.85, w * 0.7], c: WC.roofSlate, seg: 10 });
      for (const dx of [-0.8, 0.8]) b.box([0.15, 1.2, 0.15], { at: [-d * 0.55 + dx, h + 0.9, w * 0.7], c: WC.iron, bevel: 0 });
    }
  } else {
    // toy turret: a small teal dome on the corner
    const rh = r.range(2.4, 3.6);
    b.prism([[-d / 2 - 0.3, 0], [d / 2 + 0.3, 0], [0, rh]], w + 0.3, { axis: 'z', at: [-d / 2, h + 0.3, zc], c: WC.roofSlate, bevel: 0.08 });
    b.cyl(1.7, 4.2, { at: [-1.4, h + 1.8, w - 1.6], c: trim, seg: 12 });
    b.add(dome(1.95, 2.6), { at: [-1.4, h + 3.9, w - 1.6], c: WC.roofTeal });
    b.cone(0.18, 1.4, { at: [-1.4, h + 7.1, w - 1.6], c: PAL.gold, seg: 6 });
    b.box([0.2, 1.2, 0.7], { at: [0.25, h + 1.8, w - 1.6], c: WC.windowLit, glow: 0.8, bevel: 0 });
  }
}

/** Cheap filler block for the rows deep in town: body, roof and a few lit windows on the +X face. */
export function block(b: PartBuilder, r: Rng, w: number, d: number, h: number): void {
  const paint = r.pick(WC.facades);
  b.box([d, h, w], { at: [-d / 2, h / 2, w / 2], c: shade(paint, 0.9), bevel: 0 });
  const rows = Math.max(1, Math.floor((h - 3) / 3.4)), cols = Math.max(1, Math.floor(w / 3.2));
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    if (!r.chance(0.45)) continue;
    b.box([0.2, 1.4, 1.0], { at: [0.05, 3 + i * 3.4, (w / cols) * (j + 0.5)], c: r.chance(0.6) ? WC.windowLit : WC.windowLit2, glow: 0.75, bevel: 0 });
  }
  const k = r.next();
  if (k < 0.55) b.prism([[-d / 2 - 0.3, 0], [d / 2 + 0.3, 0], [0, r.range(2.4, 4)]], w + 0.3, { axis: 'z', at: [-d / 2, h, w / 2], c: r.chance(0.6) ? WC.roofTile : WC.roofSlate, bevel: 0 });
  else if (k < 0.9) b.box([d + 0.4, 0.6, w + 0.4], { at: [-d / 2, h + 0.3, w / 2], c: shade(paint, 0.7), bevel: 0 });
  else {
    b.box([d + 0.4, 0.6, w + 0.4], { at: [-d / 2, h + 0.3, w / 2], c: shade(paint, 0.7), bevel: 0 });
    b.cyl(2.6, 3.0, { at: [-d / 2, h + 2.1, w / 2], c: 0xeadcc0, seg: 12 });
    b.add(dome(2.9, 3.2, 12), { at: [-d / 2, h + 3.6, w / 2], c: WC.roofTeal });
    b.cone(0.2, 1.6, { at: [-d / 2, h + 7.5, w / 2], c: PAL.gold, seg: 6 });
  }
}

/** Half-dome (lathe) of radius r and height hgt, base at y = 0. */
export function dome(r: number, hgt: number, seg = 16): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 7; i++) {
    const a = (i / 7) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.max(0.001, Math.cos(a) * r), Math.sin(a) * hgt));
  }
  return new THREE.LatheGeometry(pts, seg);
}

/** The landmark: a teal-domed clock tower about 38 m tall (base centre at the origin). */
export function clockTower(b: PartBuilder): void {
  const stone = 0xe8d4b2, stoneD = 0xc4a888, teal = WC.roofTeal;
  b.box([10.5, 2.2, 10.5], { at: [0, 1.1, 0], c: WC.stoneDark, bevel: 0.15 });
  b.box([8, 18, 8], { at: [0, 11, 0], c: stone, bevel: 0.1 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box([1.3, 18, 1.3], { at: [sx * 3.9, 11, sz * 3.9], c: stoneD, bevel: 0.08 });
  // tall lit windows on all four sides
  for (let k = 0; k < 4; k++) {
    b.frame([0, 0, 0], [0, k * 90, 0], () => {
      for (const y of [6.5, 12, 17]) {
        b.box([1.4, 3.0, 0.3], { at: [0, y, 4.05], c: WC.windowLit, glow: 0.85, bevel: 0 });
        b.box([1.9, 0.35, 0.5], { at: [0, y + 1.7, 4.05], c: stoneD, bevel: 0 });
      }
      b.box([3, 3.4, 0.4], { at: [0, 3.9, 4.2], c: WC.timberDark, bevel: 0.05 }); // door
    });
  }
  b.box([9.4, 0.7, 9.4], { at: [0, 20.3, 0], c: stoneD, bevel: 0.1 });
  // clock stage with four faces
  b.box([8.8, 8, 8.8], { at: [0, 24.6, 0], c: stone, bevel: 0.12 });
  for (let k = 0; k < 4; k++) {
    b.frame([0, 24.8, 0], [0, k * 90, 0], () => {
      b.cyl(3.1, 0.3, { axis: 'z', at: [0, 0, 4.42], c: 0xf6ecd4, glow: 0.55, seg: 28 });
      b.torus(3.2, 0.28, { at: [0, 0, 4.5], c: PAL.gold, seg: 28 });
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        b.box([0.18, 0.55, 0.1], { at: [Math.sin(a) * 2.6, Math.cos(a) * 2.6, 4.6], rot: [0, 0, (-a * 180) / Math.PI], c: 0x3a2a22, bevel: 0 });
      }
      b.box([0.22, 2.4, 0.1], { at: [0.35, 1.0, 4.68], rot: [0, 0, -18], c: 0x2a1c18, bevel: 0 });
      b.box([0.28, 1.6, 0.1], { at: [-0.55, 0.45, 4.7], rot: [0, 0, 58], c: 0x2a1c18, bevel: 0 });
    });
  }
  b.box([10, 0.8, 10], { at: [0, 29, 0], c: stoneD, bevel: 0.12 });
  // corner pinnacles
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.cyl(0.65, 2.0, { at: [sx * 4.4, 30.4, sz * 4.4], c: stone, seg: 8 });
    b.cone(0.9, 2.4, { at: [sx * 4.4, 32.6, sz * 4.4], c: teal, seg: 8 });
  }
  // belfry: columns around a bronze bell
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box([1.2, 3.4, 1.2], { at: [sx * 3.2, 31.1, sz * 3.2], c: stone, bevel: 0.06 });
  b.add(new THREE.LatheGeometry([
    new THREE.Vector2(0.01, 2.2), new THREE.Vector2(0.9, 2.0), new THREE.Vector2(1.3, 1.1), new THREE.Vector2(1.8, 0.1), new THREE.Vector2(0.01, 0.3),
  ], 14), { at: [0, 30, 0], c: 0xb0843a });
  b.add(new THREE.CylinderGeometry(2.2, 2.2, 0.01, 16), { at: [0, 30.2, 0], c: WC.windowLit, glow: 0.6 });
  b.box([8.6, 0.6, 8.6], { at: [0, 33.1, 0], c: stoneD, bevel: 0.08 });
  b.cyl(3.9, 0.8, { at: [0, 33.8, 0], c: stone, seg: 20 });
  b.add(dome(3.9, 4.0, 20), { at: [0, 34.2, 0], c: teal });
  b.torus(3.9, 0.18, { at: [0, 34.25, 0], rot: [90, 0, 0], c: PAL.gold, seg: 24 });
  b.cyl(0.5, 1.0, { at: [0, 38.5, 0], c: PAL.gold, seg: 8 });
  b.sphere(0.45, { at: [0, 39.3, 0], c: PAL.gold, seg: 8 });
  b.cone(0.18, 1.6, { at: [0, 40.3, 0], c: PAL.gold, seg: 6 });
}

/** Toy tree: trunk + two stacked round crowns. */
export function tree(b: PartBuilder, at: readonly [number, number, number], r: Rng): void {
  const s = r.range(0.85, 1.2);
  const g = r.pick([0x5f9a4c, 0x4f8a52, 0x77a24a]);
  b.cyl(0.18 * s, 2.6 * s, { at: [at[0], at[1] + 1.3 * s, at[2]], c: WC.timberDark, seg: 6 });
  b.sphere(1.6 * s, { at: [at[0], at[1] + 3.4 * s, at[2]], c: g, seg: 9 });
  b.sphere(1.1 * s, { at: [at[0] + 0.3, at[1] + 4.6 * s, at[2] - 0.2], c: shade(g, 1.15), seg: 8 });
  b.cyl(0.9, 0.5, { at: [at[0], at[1] + 0.25, at[2]], c: WC.stoneDark, seg: 8 });
}

/**
 * Lay out the whole town into chunk builders by z. Returns tower position for reference.
 * chunk(z) gives the builder for that z.
 */
export function buildTown(chunk: (z: number) => PartBuilder, seed = 'town'): { tower: THREE.Vector3 } {
  const r = new Rng(seed);
  const { townX, z0, z1, kerbY } = LAYOUT;
  const tower = new THREE.Vector3(townX - 6, kerbY, 412);
  // front row
  let z = z0 - 20, k = 0;
  while (z < z1 + 8) {
    const w = r.range(8, 13.5);
    if (z + w > tower.z - 9 && z < tower.z + 9) { z = tower.z + 9; continue; }
    const b = chunk(z);
    if (k > 0 && k % 6 === 0) { z += 9; k++; continue; } // side street
    const h = r.range(9.5, 17.5);
    b.frame([townX, kerbY, z], undefined, () => building(b, r, { width: w, depth: r.range(11, 15), height: h, awning: r.chance(0.72), shop: r.chance(0.85), detail: 1 }));
    z += w; k++;
  }
  // back row (taller, behind an alley)
  z = z0 - 30;
  while (z < z1 + 20) {
    const w = r.range(9, 15);
    const b = chunk(z);
    const x = townX - 19 - r.range(0, 4);
    b.frame([x, kerbY, z], undefined, () => building(b, r, { width: w, depth: 13, height: r.range(14, 24), awning: false, shop: false, detail: 0.5 }));
    z += w + (r.chance(0.2) ? 4 : 0);
  }
  // filler rows deeper in town (seen from above and through side streets)
  for (const [x0, hmin, hmax] of [[-66, 11, 22], [-88, 10, 20], [-110, 9, 26], [-132, 9, 18], [-154, 8, 16], [-176, 8, 14]] as const) {
    z = z0 - 40 + r.range(0, 6);
    while (z < z1 + 130) {
      const w = r.range(10, 17);
      const b = chunk(z);
      b.frame([x0 - r.range(0, 3), kerbY, z], undefined, () => block(b, r, w, 17, r.range(hmin, hmax)));
      z += w + (r.chance(0.25) ? 6 : 0.5);
    }
  }
  // terminus row across the far end of the boulevard, facades facing -Z
  let x = townX + 2;
  while (x < LAYOUT.seaWallX - 4) {
    const w = r.range(8, 12);
    const b = chunk(z1 + 30);
    b.frame([x, kerbY, z1 + 34], [0, 90, 0], () => building(b, r, { width: Math.min(w, LAYOUT.seaWallX - 4 - x), depth: 12, height: r.range(11, 19), awning: r.chance(0.6), shop: true, detail: 1 }));
    x += w;
  }
  // blocks behind the terminus row
  for (const zz of [z1 + 62, z1 + 84, z1 + 106]) {
    let xx = townX + r.range(-4, 2);
    while (xx < LAYOUT.seaWallX + 4) {
      const w = r.range(10, 15);
      const b = chunk(zz);
      b.frame([xx, kerbY, zz], [0, 90, 0], () => block(b, r, w, 16, r.range(9, 20)));
      xx += w + 1;
    }
  }
  // clock tower on its own small square
  const tb = chunk(tower.z);
  tb.frame([tower.x, tower.y, tower.z], undefined, () => clockTower(tb));
  // pavement trees between lamps on the town side
  for (let tz = z0 + 6; tz < z1; tz += 24) {
    if (Math.abs(tz - tower.z) < 12) continue;
    tree(chunk(tz), [townX + 3.2, kerbY, tz], r);
  }
  return { tower };
}
