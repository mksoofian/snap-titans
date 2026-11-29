/** "Click to start" overlay. The click is the user gesture that unlocks audio. Resolves when dismissed. */
const CSS = /* css */ `
.snap-start { position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column; align-items: center; justify-content: center;
  background: radial-gradient(ellipse at 50% 45%, rgba(40,28,70,0.55), rgba(10,8,20,0.88)); cursor: pointer;
  font-family: "Avenir Next", Futura, "Helvetica Neue", Arial, sans-serif; font-weight: 800; font-style: italic; text-transform: uppercase; color: #fff; }
.snap-start .logo { font-size: min(10vw, 17vh); white-space: nowrap; text-align: center; line-height: 0.95; letter-spacing: 0.04em; color: #ffe08a;
  text-shadow: 0 0.06em 0 #7a4b10, 0 0 0.35em rgba(255,190,80,0.45); }
.snap-start .star { color: #e3b04b; font-style: normal; }
.snap-start .sub { margin-top: 0.6em; font-size: min(3vw, 22px); letter-spacing: 0.4em; opacity: 0.85; }
.snap-start .go { margin-top: 1.6em; padding: 0.6em 1.8em; border: 0.14em solid #e3b04b; border-radius: 2em; font-size: min(4vw, 26px); background: rgba(20,18,30,0.6); }
.snap-start .goal { margin-top: 1.4em; font-size: min(2.8vw, 19px); letter-spacing: 0.08em; color: #ffe08a; }
.snap-start .help { margin-top: 1.6em; font-size: min(2.4vw, 15px); letter-spacing: 0.12em; opacity: 0.75; font-style: normal; text-transform: none; font-weight: 600; }
`;

export function showStart(): Promise<void> {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const el = document.createElement('div');
  el.className = 'snap-start';
  el.innerHTML = `<div class="logo">Snap <span class="star">★</span> Titans</div><div class="sub">Five machines. One giant.</div>
    <div class="go">Click to start</div>
    <div class="goal">Blast the giant to charge SNAP, then press Enter to combine</div>
    <div class="help">W A S D drive · J blast · K strike · Space hop · 1-5 switch · Enter SNAP · C camera · M mute</div>`;
  document.body.appendChild(el);
  return new Promise((resolve) => {
    const go = () => { el.remove(); window.removeEventListener('keydown', key); resolve(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') go(); };
    el.addEventListener('pointerdown', go, { once: true });
    window.addEventListener('keydown', key);
  });
}
