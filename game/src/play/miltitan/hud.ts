/**
 * R21 (cast=mil): TITAN's blaster row for the military HUD (ui/index.ts calls it; not the kid HUD). Same look as
 * CHIMERA's weapon row (the `#hud .wc` cells): the picked blaster raised, ready / cooling, the cannon's heat, the beam's
 * charge; a small line above says whether the main button is the fists (a body in reach) or the gun, and the stance.
 */
import { MT_INFO, MT_WEAPONS, MTR } from '../game/miltitan';

const LABEL: Record<string, string> = { cannon: 'rotary cannon', salvo: 'tail salvo', hook: 'hook shot', mortar: 'mortar rain', beam: 'shield beam' };

export interface MtHud { update(on: boolean): void }

export function createMtHud(root: HTMLElement): MtHud {
  if (!document.getElementById('hud-mt-css')) {
    const st = document.createElement('style'); st.id = 'hud-mt-css';
    st.textContent = `#hud .mtrow{position:absolute;left:50%;bottom:3.4em;transform:translateX(-50%);display:none;gap:.35em}
#hud .mtmode{position:absolute;left:50%;bottom:7.3em;transform:translateX(-50%);display:none;font-size:.72em;letter-spacing:.14em;color:var(--ice);text-shadow:0 0 .5em rgba(0,0,0,.8)}
#hud .mtmode b{color:#ffc36b;font-weight:600}`;
    document.head.appendChild(st);
  }
  const row = document.createElement('div'); row.className = 'mtrow';
  const mode = document.createElement('div'); mode.className = 'mtmode';
  root.append(row, mode);
  const cells = MT_WEAPONS.map((w, i) => {
    const c = document.createElement('div'); c.className = 'wc';
    const b = document.createElement('b'); b.textContent = String(i + 1);
    const l = document.createElement('span'); l.textContent = LABEL[w];
    const a = document.createElement('span'); a.className = 'wa';
    const f = document.createElement('i');
    c.append(b, l, a, f); row.appendChild(c);
    return { c, a, f };
  });
  const cache = new Map<object, string>();
  const set = (e: HTMLElement, k: string, v: string): void => { const key = `${k}`; const m = (e as unknown as { _c?: Record<string, string> }); m._c ??= {}; if (m._c[key] !== v) { m._c[key] = v; (e.style as unknown as Record<string, string>)[k] = v; } };
  const txt = (e: HTMLElement, s: string): void => { if (cache.get(e) !== s) { cache.set(e, s); e.textContent = s; } };
  const cls = (e: HTMLElement, c: string, on: boolean): void => { if (e.classList.contains(c) !== on) e.classList.toggle(c, on); };
  const MAX: Record<string, number> = { cannon: MTR.wpn.cannon.cool, salvo: MTR.wpn.salvo.cd, hook: MTR.wpn.hook.cd, mortar: MTR.wpn.mortar.cd, beam: MTR.wpn.beam.cd };
  return {
    update(on) {
      set(row, 'display', on ? 'flex' : 'none'); set(mode, 'display', on ? 'block' : 'none');
      if (!on) return;
      const I = MT_INFO;
      txt(mode, `${I.flying ? 'FLYING' : I.mode === 'fists' ? 'FISTS' : 'OUT OF REACH: GUN'}${I.rotor ? '  ·  ROTOR BLADES' : ''}${I.block ? '  ·  BLOCK' : ''}`);
      MT_WEAPONS.forEach((w, i) => {
        const C = cells[i], cd = I.cds[w];
        const cool = cd > 0.05;
        cls(C.c, 'sel', I.weaponI === i); cls(C.c, 'cd', cool); cls(C.c, 'rd', !cool);
        cls(C.c, 'on', (w === 'cannon' && I.heat > 0.05 && !cool) || (w === 'beam' && I.beamT > 0));
        const fill = w === 'cannon' && !cool ? 1 - I.heat : w === 'beam' && I.beamT > 0 ? 1 - I.beamT / MTR.wpn.beam.max : cool ? 1 - cd / MAX[w] : 1;
        set(C.f, 'width', `${Math.round(Math.max(0, Math.min(1, fill)) * 100)}%`);
        txt(C.a, cool ? (w === 'cannon' ? 'HOT' : `${Math.ceil(cd)} s`) : w === 'cannon' && I.heat > 0.05 ? `${Math.round(I.heat * 100)}°` : '');
      });
    },
  };
}
