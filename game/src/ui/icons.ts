/** Small inline SVG portraits (64x64), one per machine: an armoured animal head in two tones of its paint. */
import { PAL, type MachineId } from '../core/types';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

const ART: Record<MachineId, (p: string, d: string, g: string) => string> = {
  // rhino head in profile, facing right, big gold horn
  tremor: (p, d, g) => `
    <path d="M8 46 L12 26 L26 18 L42 20 L52 30 L56 42 L46 50 L22 52 Z" fill="${p}" stroke="#1b1d24" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M40 22 L50 6 L52 26 Z" fill="${g}" stroke="#1b1d24" stroke-width="2" stroke-linejoin="round"/>
    <path d="M30 20 L33 11 L37 21 Z" fill="${g}" stroke="#1b1d24" stroke-width="1.6"/>
    <path d="M12 26 L20 14 L24 22 Z" fill="${d}" stroke="#1b1d24" stroke-width="2" stroke-linejoin="round"/>
    <path d="M22 52 L46 50 L56 42 L44 44 L24 46 Z" fill="${d}"/>
    <path d="M30 30 L40 31" stroke="#ffd97a" stroke-width="3" stroke-linecap="round"/>`,
  // elephant head from the front: ears, tusks, trunk
  torrent: (p, d, g) => `
    <path d="M6 18 L20 14 L22 42 L8 40 Z" fill="${d}" stroke="#1b1d24" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M58 18 L44 14 L42 42 L56 40 Z" fill="${d}" stroke="#1b1d24" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M20 12 L44 12 L46 34 L38 40 L38 58 L28 58 L28 40 L18 34 Z" fill="${p}" stroke="#1b1d24" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M22 38 L16 52 L24 44 Z M42 38 L48 52 L40 44 Z" fill="#f1e3cf" stroke="#1b1d24" stroke-width="1.6"/>
    <path d="M24 24 L30 26 M40 24 L34 26" stroke="#9fd8ff" stroke-width="3" stroke-linecap="round"/>
    <path d="M28 50 L38 50" stroke="${g}" stroke-width="3"/>`,
  // giraffe: long neck and head with two horns
  gantry: (p, d, g) => `
    <path d="M18 60 L26 26 L36 26 L34 60 Z" fill="${p}" stroke="#1b1d24" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M22 18 L44 14 L56 22 L50 30 L26 30 Z" fill="${p}" stroke="#1b1d24" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M26 16 L24 6 M32 15 L32 5" stroke="#1b1d24" stroke-width="3" stroke-linecap="round"/>
    <circle cx="24" cy="6" r="2.6" fill="${g}"/><circle cx="32" cy="5" r="2.6" fill="${g}"/>
    <rect x="24" y="36" width="6" height="6" fill="${d}"/><rect x="26" y="48" width="6" height="6" fill="${d}"/>
    <path d="M36 20 L42 19" stroke="#ffd866" stroke-width="3" stroke-linecap="round"/>`,
  // dragonfly: four wings and a long tail
  darter: (p, d, g) => `
    <path d="M30 22 L6 12 L4 20 L28 28 Z M34 22 L58 12 L60 20 L36 28 Z" fill="#cfeee2" fill-opacity="0.85" stroke="#1b1d24" stroke-width="2"/>
    <path d="M30 30 L10 34 L12 40 L30 34 Z M34 30 L54 34 L52 40 L34 34 Z" fill="#cfeee2" fill-opacity="0.7" stroke="#1b1d24" stroke-width="2"/>
    <path d="M26 10 L38 10 L40 22 L36 34 L34 60 L30 60 L28 34 L24 22 Z" fill="${p}" stroke="#1b1d24" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M27 14 L37 14 L36 20 L28 20 Z" fill="#66ffd9" stroke="#1b1d24" stroke-width="1.6"/>
    <path d="M30 42 L34 42 M30 50 L34 50" stroke="${d}" stroke-width="2.5"/>
    <circle cx="32" cy="27" r="2.4" fill="${g}"/>`,
  // whale in profile with raised flukes
  fathom: (p, d, g) => `
    <path d="M6 34 Q8 20 30 20 L44 24 L50 30 L58 18 L60 30 L54 38 L44 42 Q20 48 8 42 Z" fill="${p}" stroke="#1b1d24" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M8 40 Q22 46 44 40 L40 44 Q20 50 10 44 Z" fill="#f1e3cf" stroke="#1b1d24" stroke-width="1.6"/>
    <path d="M12 30 L20 29" stroke="#d9a6ff" stroke-width="3" stroke-linecap="round"/>
    <circle cx="28" cy="30" r="2.2" fill="${g}"/><circle cx="35" cy="31" r="2.2" fill="${g}"/>
    <path d="M24 20 L26 12 L30 12 L30 20" fill="${d}" stroke="#1b1d24" stroke-width="1.8"/>`,
};

export function portraitSvg(id: MachineId): string {
  return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${ART[id](hex(PAL.paint[id]), hex(PAL.paintDark[id]), hex(PAL.goldHot))}</svg>`;
}
export const paintCss = (id: MachineId) => hex(PAL.paint[id]);
export const paintDarkCss = (id: MachineId) => hex(PAL.paintDark[id]);
