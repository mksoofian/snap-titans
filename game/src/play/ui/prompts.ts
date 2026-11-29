/**
 * Key names and pad glyphs per action (round 2, controls owner: R6). The HUD shows the layout of the device used last
 * (ctx.controls.device); the pause and start screens list both.
 */
import type { ControlAction, InputDevice } from '../types';

export type PromptAction = ControlAction | 'move' | 'look' | 'switch' | 'pick' | 'camera' | 'mute' | 'restart' | 'skip';
const KEYS: Record<PromptAction, string> = {
  fire: 'LMB', special: 'RMB', grab: 'F', brace: 'Shift', hop: 'Space', call: 'Enter', next: 'E', prev: 'Q', form: 'V',
  lock: 'T', pause: 'P', move: 'WASD', look: 'Mouse', switch: 'Q / E', pick: '1-5', camera: 'C', mute: 'M', restart: 'R', skip: 'Hold Enter', tnext: 'Tab', tprev: 'Tab', dash: 'X',
};
const PAD: Record<PromptAction, string> = {
  fire: 'RT', special: 'LT', grab: 'X', brace: 'B', hop: 'A', call: 'Y', next: 'RB', prev: 'LB', form: 'L3',
  lock: 'R3', pause: 'Start', move: 'L', look: 'R', switch: 'LB / RB', pick: 'LB / RB', camera: 'View', mute: 'M', restart: 'R', skip: 'Hold Y', tnext: 'D-pad R', tprev: 'D-pad L', dash: 'D-pad down',
};
export function keyName(a: PromptAction, d: InputDevice): string { return d === 'pad' ? PAD[a] : KEYS[a]; }

/** both layouts for the pause / start screens: [action label, keys + mouse, pad] */
export const LAYOUT: [string, string, string][] = [
  ['move (camera relative)', 'W A S D', 'left stick'],
  ['look / aim', 'mouse (click to lock)', 'right stick'],
  ['fire (standing, a body in reach: LIGHT 3-hit chain; out of reach: the gun)', 'left button / J', 'RT'],
  ['special (standing: HEAVY)', 'right button / K', 'LT'],
  ['machine / CHIMERA weapon', 'Q E  or 1-5', 'LB RB'],
  ['hop (standing + a direction: dash; CHIMERA: pounce, let go of a pin)', 'Space', 'A'],
  ['dash / side-step (standing), pounce (CHIMERA)', 'X', 'D-pad down'],
  ['brace (CHIMERA: just before a hit lands); standing: BLOCK (hold)', 'Shift', 'B'],
  ['dig (CHIMERA melee: tail whip, line, claws; hold: paw pin, then wrench); standing: SIGNATURE', 'F', 'X'],
  ['standing: DASH then fire = DASH ATTACK', 'X then left button', 'D-pad down then RT'],
  ['call CHIMERA / strike', 'Enter', 'Y hold / tap'],
  ['CHIMERA, TITAN meter full: stand up as TITAN; TITAN: rotor blades on / off', 'V', 'L3 / D-pad up'],
  ['TITAN: mega spin double kick', 'G / Enter', 'Y'],
  ['TITAN: jump; again or hold: fly (Space climbs, Shift sinks; right button: dive kick)', 'Space', 'A'],
  ['TITAN: block (hold; + fire: shield bash), grab + throw', 'Shift, F', 'B, X'],
  ['lock-on camera', 'T / middle button', 'R3'],
  ['next target Ember', 'Tab', 'D-pad left / right'],
  ['camera distance (standing: first person on / off)', 'C', 'View / Back'],
  ['pause', 'P / Esc', 'Start'],
  ['mute, restart', 'M, R', '-'],
];
