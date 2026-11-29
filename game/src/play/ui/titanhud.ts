/**
 * R21 (Grand Titan fighting, 30 Nov; TEEN only): the GRAND TITAN's buttons on the kid HUD (ui/kid.ts calls this while
 * the giant plays). Kept small for children: ONE big weapon badge (icon + name, it pops when WEAPON changes it), a
 * primary row of four big buttons (PUNCH in the weapon's look and word, KICK, POWER, JUMP / FLY with the flight fuel)
 * and a secondary row of three small ones (GUARD, DASH, WEAPON). Buttons dim and refill (no numbers), like kid.ts.
 * Reads INFO.titan (game/titanfight.ts writes it). DOM only, written when a value changes.
 */
import { INFO } from '../game/info';
import { ICON, glyph } from './kid';

const I = (d: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
/** weapon and move icons (also put into kid.ts ICON so the tutorial cards can show them) */
export const TICON: Record<string, string> = {
  fists: I('M7 5.5a2 2 0 0 1 4 0V4a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v6.5c0 5-3.2 9-7.6 9H11c-3.9 0-7-3.1-7-7v-4a2 2 0 0 1 3-1.7z'),
  rotor: I('M12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM11 1h2l.6 7.2h-3.2zM23 11v2l-7.2.6v-3.2zM13 23h-2l-.6-7.2h3.2zM1 13v-2l7.2-.6v3.2z'),
  shield: I('M12 1.5l9 3.5v6.5c0 5.6-3.8 9.6-9 11-5.2-1.4-9-5.4-9-11V5z'),
  claw: I('M9 2h6v6l4 3-2 9-3-1 1.5-6.5L12 11l-3.5 1.5L10 19l-3 1-2-9 4-3z'),
  blaster: I('M2 10h11l3-3h3v3h3v4h-3v3h-3l-3-3H2zM6 12a1 1 0 1 0 0 .1z'),
  kick: I('M8 1h5l-.5 9 6.5 4.5c1.6 1.1 2 3.3.9 4.9L18 22H4.5l-.5-3 4-1.5z'),
  jump: I('M12 2l7 8h-4.5v5h-5v-5H5zM5 18h14v3H5z'),
  fly: I('M12 3c1.5 0 2.5 1.2 2.5 2.7V9l7.5 4v2.5l-7.5-2V18l2 1.5V22L12 21l-4.5 1v-2.5l2-1.5v-4.5l-7.5 2V13l7.5-4V5.7C9.5 4.2 10.5 3 12 3z'),
  dash: I('M2 5h4l7 7-7 7H2l7-7zm9 0h4l7 7-7 7h-4l7-7z'),
  weapon: I('M12 2a10 10 0 0 1 9.4 6.6L23 7v6h-6l2.4-2.4A7 7 0 0 0 5.6 9.2L2.8 8A10 10 0 0 1 12 2zM1 11h6l-2.4 2.4a7 7 0 0 0 13.8 1.4l2.8 1.2A10 10 0 0 1 2.6 15.4L1 17z'),
  power: I('M13.5 1 4 13.5h6.2L9 23l10-13h-6.3z'),
};

const CSS = `
#hud .kt { display:none; align-items:flex-end; gap:.8em; }
#hud .kt-wpn { display:flex; flex-direction:column; align-items:center; justify-content:center; min-width:7.6em; height:7.4em; padding:.3em .5em; color:#fff; background:var(--wc,#ff9f1c); }
#hud .kt-wpn .kt-wi { font-size:3.1em; filter:drop-shadow(0 .06em 0 rgba(27,32,64,.6)); }
#hud .kt-wpn .kt-wn { font-size:.95em; line-height:1.05; text-align:center; -webkit-text-stroke:.05em #1b2040; paint-order:stroke fill; }
#hud .kt-wpn .kt-ws { font-size:.62em; margin-top:.15em; opacity:.95; }
#hud .kt-wpn.pop { animation:kpop2 .45s ease-out; }
@keyframes kpop2 { 0% { transform:scale(1.35) rotate(-6deg); } 60% { transform:scale(.95); } 100% { transform:scale(1); } }
#hud .kt-rows { display:flex; flex-direction:column; align-items:center; gap:.45em; }
#hud .kt-main, #hud .kt-sub { display:flex; gap:.6em; }
#hud .kt .k-b.big { width:6.6em; height:5.4em; }
#hud .kt .k-b.big.punch { width:7.6em; background:var(--pc,#fff); color:#1b2040; }
#hud .kt .k-b.big.punch .k-ic { color:#1b2040; }
#hud .kt .k-b.big.punch.dim { background:#c9cede; }
#hud .kt .k-b.small { width:6.4em; height:3.1em; font-size:.74em; flex-direction:row; gap:.3em; }
#hud .kt .k-b.small .k-ic { font-size:1.5em; }
#hud .kt .k-b.small .k-k { top:-.2em; right:-.2em; }
#hud .kt .k-b.small.on { background:#fff6cf; }
/* round 5 integrator: one row (badge | PUNCH POWER JUMP | GUARD DASH WEAPON), about 13 % of the height at 960x540 */
#hud .kt { gap:.45em; }
#hud .kt-wpn { min-width:4.4em; height:4em; padding:.1em .3em; }
#hud .kt-wpn .kt-wi { font-size:1.9em; }
#hud .kt-wpn .kt-wn { font-size:.72em; }
#hud .kt-wpn .kt-ws { font-size:.55em; }
#hud .kt-rows { flex-direction:row; align-items:flex-end; gap:.45em; }
#hud .kt-main, #hud .kt-sub { gap:.45em; align-items:flex-end; }
#hud .kt .k-b.big { width:5.2em; height:4em; }
#hud .kt .k-b.big.punch { width:6em; }
#hud .kt .k-b.small { width:3.9em; height:2.9em; font-size:.8em; flex-direction:column; gap:0; }
#hud .kt .k-b.small .k-w { font-size:.72em; }
#hud .kt .k-b.small .k-ic { font-size:1.35em; }
#hud .kt .k-b.small .k-k { top:.2em; right:.2em; }
`;

export interface TitanHud { update(on: boolean, pad: boolean): void }

export function createTitanHud(parent: HTMLElement): TitanHud {
  // (here, not at module load: kid.ts imports this file, so its ICON is only ready once kid.ts has run)
  for (const k in TICON) if (!ICON[k]) ICON[k] = TICON[k];
  ICON.hop = TICON.fly; // the "Hold JUMP to fly!" card
  if (!document.getElementById('kt-css')) { const st = document.createElement('style'); st.id = 'kt-css'; st.textContent = CSS; document.head.appendChild(st); }
  const box = document.createElement('div');
  box.className = 'kt';
  box.innerHTML = '<div class="kt-wpn kp"><span class="kt-wi"></span><b class="kt-wn"></b><span class="kt-ws"></span></div><div class="kt-rows"><div class="kt-main"></div><div class="kt-sub"></div></div>';
  parent.appendChild(box);
  const wpn = box.querySelector('.kt-wpn') as HTMLElement, wi = box.querySelector('.kt-wi') as HTMLElement, wn = box.querySelector('.kt-wn') as HTMLElement, wsk = box.querySelector('.kt-ws') as HTMLElement;
  const mk = (row: string, cls: string) => {
    const b = document.createElement('div'); b.className = `k-b kp ${cls}`;
    b.innerHTML = '<div class="k-f"></div><span class="k-k"></span><span class="k-ic"></span><span class="k-w"></span>';
    (box.querySelector(row) as HTMLElement).appendChild(b);
    return { b, f: b.querySelector('.k-f') as HTMLElement, k: b.querySelector('.k-k') as HTMLElement, ic: b.querySelector('.k-ic') as HTMLElement, w: b.querySelector('.k-w') as HTMLElement, s: {} as Record<string, string>, ready: true };
  };
  const B = {
    // round 5 integrator: POWER (right click / LT) is the spin kick (the wing whirl with ROTOR BLADES); F / X is DASH
    punch: mk('.kt-main', 'big punch'), kick: mk('.kt-main', 'big'), jump: mk('.kt-main', 'big'),
    guard: mk('.kt-sub', 'small'), dash: mk('.kt-sub', 'small'), weapon: mk('.kt-sub', 'small'),
  };
  type Btn = typeof B.punch;
  const set = (o: Btn, k: string, v: string, f: (v: string) => void): void => { if (o.s[k] !== v) { o.s[k] = v; f(v); } };
  function btn(o: Btn, icon: string, word: string, action: string, fill: number, on: boolean, pad: boolean, color: string): void {
    set(o, 'ic', icon, (v) => { o.ic.innerHTML = TICON[v] ?? ICON[v] ?? ''; });
    set(o, 'w', word, (v) => { o.w.textContent = v; });
    set(o, 'k', `${action}:${pad}`, () => { o.k.outerHTML = glyph(action, pad) || '<span class="k-k"></span>'; o.k = o.b.querySelector('.k-k') as HTMLElement; o.k.style.position = 'absolute'; });
    const ready = fill >= 0.999;
    if (o.b.classList.contains('dim') === ready) o.b.classList.toggle('dim', !ready);
    if (ready && !o.ready) { o.b.classList.remove('ready'); void o.b.offsetWidth; o.b.classList.add('ready'); }
    o.ready = ready;
    if (o.b.classList.contains('on') !== on) o.b.classList.toggle('on', on);
    set(o, 'fill', fill < 0.999 ? `${((1 - Math.max(0, fill)) * 100).toFixed(0)}%` : '0%', (v) => { o.f.style.height = v; });
    set(o, 'c', color, (v) => { o.b.style.setProperty('--c', v); });
  }
  let shown = false, lastW = '';
  return {
    update(on, pad) {
      if (on !== shown) { shown = on; box.style.display = on ? 'flex' : 'none'; }
      if (!on) return;
      const T = INFO.titan, act = T.act, col = T.weaponColor || '#ff9f1c';
      // the weapon badge (pops on change)
      if (T.weapon !== lastW) {
        lastW = T.weapon;
        wi.innerHTML = TICON[T.weapon] ?? ''; wn.textContent = T.weaponName; wpn.style.setProperty('--wc', col);
        B.punch.b.style.setProperty('--pc', col);
        wpn.classList.remove('pop'); void wpn.offsetWidth; wpn.classList.add('pop');
      }
      set(B.weapon, 'wk', `${pad}`, () => { wsk.innerHTML = glyph('switch', pad); });
      const air = !T.grounded || T.flying;
      const punchIcon = air && T.weapon !== 'blaster' ? 'kick' : T.weapon;
      const punchWord = air && T.weapon !== 'blaster' ? 'DIVE' : T.punchWord;
      const busyBig = act === 'finisher' || act === 'slash' || act === 'gslam' || act === 'gthrow' || act === 'divekick';
      btn(B.punch, punchIcon, punchWord, 'fire', busyBig ? 0.4 : 1, !!act && act !== 'land' && !busyBig || T.charge > 0.2, pad, col);
      if (T.weapon === 'rotor') btn(B.kick, 'power', 'WHIRL', 'special', air ? 0.3 : 1 - T.power / Math.max(0.1, T.powerMax), act === 'slash', pad, '#ffc928');
      else btn(B.kick, 'kick', T.flying || T.air > 6 ? 'DIVE' : 'KICK', 'special', T.kick, act === 'spinkick' || act === 'divekick', pad, '#ff9f1c');
      btn(B.jump, T.flying ? 'fly' : 'jump', T.flying ? 'FLY' : 'JUMP', 'hop', T.fuel, T.flying || !T.grounded, pad, '#36d6ff');
      btn(B.guard, 'shield', T.flying ? 'DOWN' : 'GUARD', 'brace', 1, T.guard, pad, '#a77bff');
      btn(B.dash, 'dash', 'DASH', 'grab', T.dash, T.dash < 0.4, pad, '#ff3b5c');
      btn(B.weapon, 'weapon', 'WEAPON', 'switch', 1, false, pad, col);
    },
  };
}
