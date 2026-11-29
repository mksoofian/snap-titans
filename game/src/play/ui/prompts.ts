/**
 * Key names and pad glyphs per action (round 2, controls owner: R6). The HUD shows the layout of the device used last
 * (ctx.controls.device); the pause and start screens list both.
 */
import type { ControlAction, InputDevice } from '../types';

export type PromptAction = ControlAction | 'move' | 'look' | 'switch' | 'pick' | 'camera' | 'mute' | 'restart' | 'skip';
const KEYS: Record<PromptAction, string> = {
  fire: 'LMB', special: 'RMB', grab: 'F', brace: 'Shift', hop: 'Space', call: 'Enter', next: 'E', prev: 'Q', form: 'V',
  lock: 'T', pause: 'P', move: 'WASD', look: 'Mouse', switch: 'Q / E', pick: '1-5', camera: 'C', mute: 'M', restart: 'R', skip: 'Hold Enter', tnext: 'Tab', tprev: 'Tab',
};
const PAD: Record<PromptAction, string> = {
  fire: 'RT', special: 'LT', grab: 'X', brace: 'B', hop: 'A', call: 'Y', next: 'RB', prev: 'LB', form: 'L3',
  lock: 'R3', pause: 'Start', move: 'L', look: 'R', switch: 'LB / RB', pick: 'LB / RB', camera: 'C', mute: 'M', restart: 'R', skip: 'Hold Y', tnext: 'D-pad R', tprev: 'D-pad L',
};
export function keyName(a: PromptAction, d: InputDevice): string { return d === 'pad' ? PAD[a] : KEYS[a]; }

/** both layouts for the pause / start screens: [action label, keys + mouse, pad] */
export const LAYOUT: [string, string, string][] = [
  ['move (camera relative)', 'W A S D', 'left stick'],
  ['look / aim', 'mouse (click to lock)', 'right stick'],
  ['fire', 'left button / J', 'RT'],
  ['special', 'right button / K', 'LT'],
  ['machine / CHIMERA weapon', 'Q E  or 1-5', 'LB RB'],
  ['hop (CHIMERA: let go of a hold)', 'Space', 'A'],
  ['brace (CHIMERA: just before a hit lands)', 'Shift', 'B'],
  ['grab / dig (CHIMERA: grab, then wrench on the ring)', 'F', 'X'],
  ['call CHIMERA / strike', 'Enter', 'Y hold / tap'],
  ['lock-on camera', 'T / middle button', 'R3'],
  ['next target Ember', 'Tab', 'D-pad left / right'],
  ['camera distance', 'C', '-'],
  ['pause', 'P / Esc', 'Start'],
  ['mute, restart', 'M, R', '-'],
];
