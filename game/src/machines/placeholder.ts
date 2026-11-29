/**
 * Labelled stand-in rig for any machine without a `<id>.machine.ts` file, so the game and the sequence always run.
 * Vehicle: a block of the machine's VEHICLE_SIZE in its paint colour. Docked: a block filling its slot envelope.
 * It has every joint its slot needs (empty pivots), and a name label.
 */
import * as THREE from 'three';
import { PAL, TITAN, VANGUARD, VEHICLE_SIZE, type MachineId, type SlotId } from '../core/types';
import { PartBuilder, type V3 } from '../gfx/build';
import { inOutCubic, outBack } from '../core/ease';
import { BaseRig } from './rig';

/** Joint layout per slot (slot space at u = 1): name, parent, position relative to the parent. */
export const SLOT_JOINTS: Record<SlotId, [string, string | null, V3][]> = {
  legs: [['hipR', null, [-3.4, 13, 0]], ['kneeR', 'hipR', [0, -6, 0]], ['ankleR', 'kneeR', [0, -6, 0]],
    ['hipL', null, [3.4, 13, 0]], ['kneeL', 'hipL', [0, -6, 0]], ['ankleL', 'kneeL', [0, -6, 0]]],
  core: [['waist', null, [0, 0, 0]], ['chest', 'waist', [0, 5, 0]]],
  armR: [['shoulder', null, [0, 0, 0]], ['elbow', 'shoulder', [-1.6, -7, 0]], ['wrist', 'elbow', [0, -7, 0]]],
  armL: [['shoulder', null, [0, 0, 0]], ['elbow', 'shoulder', [1.8, -6, 0]], ['wrist', 'elbow', [0, -5.5, 0]]],
  crest: [['neck', null, [0, 0, 0]]],
};

function label(text: string, color: number): THREE.Sprite {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(20,22,30,0.82)'; g.fillRect(0, 0, 256, 64);
  g.fillStyle = `#${color.toString(16).padStart(6, '0')}`; g.fillRect(0, 56, 256, 8);
  g.fillStyle = '#fff'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(`${text.toUpperCase()} (stand-in)`, 128, 30);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  s.scale.set(6, 1.5, 1); s.renderOrder = 10;
  return s;
}

export class PlaceholderRig extends BaseRig {
  constructor(id: MachineId) {
    const slot = VANGUARD.find((v) => v.machine === id)?.slot ?? 'core';
    super(id, [slot]);
    const vs = VEHICLE_SIZE[id];
    const [lo, hi] = TITAN.envelope[slot];
    const b = new PartBuilder(PAL.paint[id]);
    b.box([1, 1, 1], { bevel: 0.06 });
    const block = this.mesh('body', b, this.root);
    block.scale.set(vs.w, vs.h, vs.l);
    block.position.set(0, vs.hover + vs.h / 2, 0);
    const lab = label(id, PAL.paint[id]);
    const tag = this.pivot('label', this.root, [0, vs.hover + vs.h + 1.4, 0]);
    tag.add(lab);
    const joints: Record<string, THREE.Object3D> = {};
    for (const [name, parent, at] of SLOT_JOINTS[slot]) joints[name] = this.pivot(name, parent ? joints[parent] : this.root, at);
    const size: V3 = [(hi.x - lo.x) * 0.9, (hi.y - lo.y) * 0.95, (hi.z - lo.z) * 0.8];
    const centre: V3 = [(hi.x + lo.x) / 2, lo.y + (hi.y - lo.y) * 0.5, (hi.z + lo.z) / 2];
    this.fold(slot, { duration: 1.4, cues: [{ u: 0.05, cue: 'servo', part: 'body' }, { u: 0.9, cue: 'clank', part: 'body', fx: 'sparks' }] }, (f) => {
      f.to(block, 0.0, 0.5, { r: [0, 90, 0] }, inOutCubic);
      f.to(block, 0.5, 0.9, { r: [0, 0, 0] }, outBack);
      f.to(block, 0.1, 0.8, { p: centre, s: size }, outBack);
      f.to(tag, 0.1, 0.8, { p: [centre[0], hi.y + 1.4, centre[2]] });
    });
    this.finish();
  }
}

export const createPlaceholder = (id: MachineId): PlaceholderRig => new PlaceholderRig(id);
