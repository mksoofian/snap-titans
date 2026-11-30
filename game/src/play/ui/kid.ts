/**
 * R17 (kid-friendly owner, 29 Nov): the TEEN cast's HUD for children of about 6-10. A few big, bright, rounded
 * elements read at a glance on a TV from the couch or on a small laptop; `cast=mil` keeps the instrument HUD.
 *   top-left      your robot: colour chip, name, a chunky health bar; four team dots (dim and flashing when down)
 *   top-centre    ONE short goal line (from INFO.goal) with the button glyph it asks for
 *   top-right     the monster's name and one big health bar; "HIT IT NOW!" while its core is open
 *   bottom        TEAM POWER (the old LINK) that fills as the team fights, then a big "TEAM UP!" button; under it
 *                 3-4 big rounded buttons (icon + one word + key / pad glyph) that dim and refill, no numbers
 *   world         one bouncing arrow over the monster, a screen-edge arrow when it is off screen, big pops on strong
 *                 hits only, a tutorial card (one sentence + glyph, each shown once), "Getting back up!"
 * Everything is DOM over the canvas, written only when a value changes; sizes in em off the HUD root size.
 */
import * as THREE from 'three';
import { UNIT_ORDER, type MachineId, type PlayCtx } from '../types';
import { INFO } from '../game/info';
import { CF_INFO } from '../game/chimerafight';
import { RF_HUD } from '../game/robotfight';
import { createTitanHud } from './titanhud';
import { FP, toggleFp } from '../fxcam/fpview';

const NAME: Record<MachineId, string> = { KITSUNE: 'KITSUNE', BEHEMOTH: 'BEHEMOTH', LADON: 'LADON', PHOENIX: 'PHOENIX', ASPIDOCHELONE: 'ASPIDO' };
export const KID_COL: Record<string, string> = { KITSUNE: '#4f86ff', BEHEMOTH: '#ff4561', LADON: '#2fd08f', PHOENIX: '#ffc928', ASPIDOCHELONE: '#a77bff', CHIMERA: '#36d6ff' };

/** what each action's button shows on keys + mouse and on a pad */
const KEY: Record<string, string> = { fire: 'CLICK', special: 'R-CLICK', form: 'V', switch: 'Q / E', call: 'ENTER', brace: 'SHIFT', move: 'W A S D', hop: 'SPACE', grab: 'F', next: 'E', view: 'C' };
const PAD: Record<string, string> = { fire: 'RT', special: 'LT', form: 'L3', switch: 'LB / RB', call: 'Y', brace: 'B', move: 'L-STICK', hop: 'A', grab: 'X', next: 'RB', view: 'VIEW' };
const PAD_CLS: Record<string, string> = { call: 'py', brace: 'pb', hop: 'pa', grab: 'px' };

const I = (d: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const ICON: Record<string, string> = {
  fire: I('M12 1.5l2.2 5.6 5.9-1.7-3.3 5.1 4.6 3.9-6 .6.5 6-4-4.5-4 4.5.5-6-6-.6 4.6-3.9L3.9 5.4l5.9 1.7z'),
  special: I('M13.5 1 4 13.5h6.2L9 23l10-13h-6.3z'),
  stand: I('M12 1.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM8 9h8l3 6-2.4 1-1.6-3v10h-2.5v-6h-1v6H9V13l-1.6 3L5 15z'),
  drive: I('M3 13l2-6h14l2 6v5h-2.5a2.5 2.5 0 0 1-5 0h-3a2.5 2.5 0 0 1-5 0H3zM7 9l-1 3h12l-1-3z'),
  switch: I('M7 3l-5 5 5 5V9.5h9V6.5H7zM17 11v3.5H8v3h9V21l5-5z'),
  brace: I('M12 1.5l9 3.5v6.5c0 5.6-3.8 9.6-9 11-5.2-1.4-9-5.4-9-11V5z'),
  star: I('M12 1.5l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.6l-6.4 3.5L7 14l-5.3-5 7.2-.9z'),
  robot: I('M11 1h2v3h5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5zM8.5 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8 18h8v4H8zM1 8h2v6H1zm20 0h2v6h-2z'),
  monster: I('M12 2c5 0 9 3.6 9 8.5 0 3-1.4 5.2-3 6.6V22l-3-2-3 2-3-2-3 2v-4.9C4.4 15.7 3 13.5 3 10.5 3 5.6 7 2 12 2zM8.5 8.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'),
  move: I('M12 1l4 4h-3v6h6V8l4 4-4 4v-3h-6v6h3l-4 4-4-4h3v-6H5v3l-4-4 4-4v3h6V5H8z'),
  titan: I('M12 1l3 4h4v4l3 3-3 3v4h-4l-3 4-3-4H5v-4l-3-3 3-3V5h4z'),
  // round 4: the beast (a fox-headed four-legged machine) for the ladder's middle step
  beast: I('M20.5 3l1.5 4-2 2.5 1 2.5-2.5.5-1.5-1.5-2 1.5v2.5l1.5 6.5h-2.5l-1.5-5h-5l-1.5 5H5l1-6.5-2.5-2L2 10l2.5-.5L7 8h7.5l2-2.5L18 3l1 2z'),
  // round 5 (R20, CHIMERA): the tail whip, the grab hook on its line, claw slashes, the wing-pod blast
  cwhip: I('M3 20c2-6 6-9 11-9 3 0 5 1 6 3l-2 1c-1-1.4-2.4-2-4-2-4 0-7 2.4-9 7.6zM18 4l3 1.5-1.2 2.6L17 7z'),
  cgrab: I('M11 1h2v9.2a5 5 0 1 1-6.9 6.1l1.9-.7A3 3 0 1 0 11 13.5zM15 4l5-2v3l-5 2z'),
  cclaw: I('M5 2l3 1-1 10 7-11 3 1.2-8 14 9-9 2.2 2L9 22l-3.6-1.4z'),
  cblast: I('M2 8h11l3-3h2v14h-2l-3-3H2zm18 1h3v2h-3zm0 4h3v2h-3z'),
  cdash: I('M14 2L4 13h6l-2 9 12-12h-6.5L16 2zM1 9h4v2H1zm0 4h3v2H1z'),
  // round 5 (R19): a fist (PUNCH) and speed lines (DASH / BOOST)
  fist: I('M7 5.5a2 2 0 0 1 4 0V4a2 2 0 0 1 4 0v1.2a2 2 0 0 1 4 .3V13c0 4.6-3 8-7.5 8S5 18 5 14v-3.6a2 2 0 0 1 2-1.9zM3 9.5h2v4H3z'),
  dash: I('M13 3l9 9-9 9v-5.5H9v-7h4zM1 8.5h6v2H1zm1 4h5v2H2zm-1 4h6v2H1z'),
  // round 5 integrator: JUMP (the start sheet) and the first-person view toggle (an eye)
  jump: I('M12 2l7 8h-4.5v5h-5v-5H5zM5 18h14v3H5z'),
  eye: I('M12 5c5 0 9 4.2 10.5 7-1.5 2.8-5.5 7-10.5 7S3 14.8 1.5 12C3 9.2 7 5 12 5zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 2.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z'),
};

export const KID_CSS = `
#hud.kid { --ink:#1b2040; --paper:#ffffff; --sun:#ffd23f; --hot:#ff3b5c; --ok:#3ddc6a; font-family: "Arial Rounded MT Bold", "Nunito", "Varela Round", "Trebuchet MS", system-ui, sans-serif; font-weight:800; letter-spacing:.02em; }
#hud.kid > .squad, #hud.kid > .top, #hud.kid > .emb, #hud.kid > .tow, #hud.kid > .link, #hud.kid > .bld, #hud.kid > .prompt,
#hud.kid > .call, #hud.kid > .wrow, #hud.kid > .keys, #hud.kid > .ring, #hud.kid > .tapres, #hud.kid > .strike, #hud.kid > .msg,
#hud.kid > .mks, #hud.kid > .dn { display:none !important; }
#hud .kui { position:absolute; inset:0; pointer-events:none; }
#hud.kid svg { width:1em; height:1em; fill:currentColor; display:block; }
#hud .k-goal, #hud .k-tip, #hud.kid .kbrief { text-transform:none; }
#hud .kp { background:var(--paper); color:var(--ink); border:.2em solid var(--ink); border-radius:1.1em; box-shadow:0 .3em 0 rgba(27,32,64,.35); }
#hud .k-me { position:absolute; left:1em; top:1em; display:flex; align-items:center; gap:.6em; padding:.45em .9em .45em .45em; }
#hud .k-chip { width:3.2em; height:3.2em; border-radius:50%; border:.2em solid var(--ink); display:flex; align-items:center; justify-content:center; color:#fff; font-size:1em; }
#hud .k-chip svg { width:1.9em; height:1.9em; }
#hud .k-nm { font-size:1.15em; line-height:1.1; }
#hud .k-hp { position:relative; width:11em; height:1.15em; margin-top:.3em; background:#e4e8f2; border:.18em solid var(--ink); border-radius:1em; overflow:hidden; }
#hud .k-hp i { position:absolute; left:0; top:0; bottom:0; border-radius:1em; background:var(--ok); }
#hud .k-hp.mid i { background:var(--sun); } #hud .k-hp.low i { background:var(--hot); }
#hud .k-team { display:flex; gap:.45em; margin-top:.4em; }
#hud .k-dot { width:1.25em; height:1.25em; border-radius:50%; border:.16em solid var(--ink); }
#hud .k-dot.kdn { opacity:.3; animation:kflash .5s steps(2) infinite; }
#hud .k-goal { position:absolute; left:50%; top:.9em; transform:translateX(-50%); display:flex; align-items:center; gap:.5em; padding:.3em 1.1em; font-size:1.75em; white-space:nowrap; }
#hud .k-goal.alert { background:var(--sun); }
#hud .k-mon { position:absolute; right:1em; top:1em; padding:.45em .7em .55em; min-width:14em; }
#hud .k-mon .k-mh { display:flex; align-items:center; gap:.45em; font-size:1.15em; }
#hud .k-mon .k-mh svg { color:var(--hot); width:1.3em; height:1.3em; }
#hud .k-mon .k-cnt { margin-left:auto; font-size:.85em; background:var(--hot); color:#fff; border-radius:1em; padding:0 .5em; }
#hud .k-mbar { position:relative; height:1.25em; margin-top:.35em; background:#e4e8f2; border:.18em solid var(--ink); border-radius:1em; overflow:hidden; }
#hud .k-mbar i { position:absolute; left:0; top:0; bottom:0; border-radius:1em; background:linear-gradient(#ff6a80,#e8294a); }
#hud .k-now { display:none; margin-top:.45em; text-align:center; font-size:1.25em; color:#fff; background:var(--hot); border:.18em solid var(--ink); border-radius:1em; padding:.1em .5em; animation:kpulse .45s ease-in-out infinite alternate; }
#hud .k-mon.open .k-now { display:block; }
#hud .k-mon.open { border-color:var(--hot); }
#hud .k-bottom { position:absolute; left:50%; bottom:1em; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:.6em; }
#hud .k-pow { display:flex; align-items:center; gap:.5em; padding:.3em .8em; }
#hud .k-pow svg { color:var(--sun); width:1.5em; height:1.5em; stroke:var(--ink); stroke-width:1.5px; }
#hud .k-pow .k-pl { font-size:.95em; }
#hud .k-pbar { position:relative; width:15em; height:1.05em; background:#e4e8f2; border:.18em solid var(--ink); border-radius:1em; overflow:hidden; }
#hud .k-pbar i { position:absolute; left:0; top:0; bottom:0; border-radius:1em; background:linear-gradient(90deg,#ffb800,#ffe066); }
#hud .k-up { display:none; align-items:center; gap:.5em; padding:.3em 1.2em; font-size:1.7em; background:var(--sun); animation:kpulse .5s ease-in-out infinite alternate; }
#hud .k-up svg { width:1.2em; height:1.2em; }
#hud .k-btns { display:flex; gap:.7em; }
#hud .k-b { position:relative; display:flex; flex-direction:column; align-items:center; justify-content:center; width:6.4em; height:5.2em; overflow:hidden; }
#hud .k-b .k-ic { font-size:1.9em; color:var(--c, var(--ink)); }
#hud .k-b .k-w { font-size:.95em; margin-top:.1em; }
#hud .k-b .k-f { position:absolute; left:0; right:0; bottom:0; background:rgba(27,32,64,.16); }
#hud .k-b.dim { background:#c9cede; color:#6c7190; }
#hud .k-b.dim .k-ic { color:#8a8fa8; }
#hud .k-b.on { transform:translateY(.2em); box-shadow:0 .1em 0 rgba(27,32,64,.35); background:#fff6cf; }
#hud .k-b.ready { animation:kpop .35s ease-out; }
#hud .k-b.cpulse { background:var(--sun); animation:kpulse .22s ease-in-out infinite alternate; } /* round 5: CHIMERA's CLAW! while it is held */
#hud .k-b.sm { width:4.6em; height:4.2em; font-size:.85em; align-self:flex-end; }
#hud .k-k { display:inline-block; font-size:.72em; line-height:1.2; padding:.08em .45em; border-radius:.5em; background:var(--ink); color:#fff; white-space:nowrap; }
#hud .k-k.pad { border-radius:1em; min-width:1.6em; text-align:center; }
#hud .k-k.py { background:#e8b400; color:var(--ink); } #hud .k-k.pb { background:#e8394f; } #hud .k-k.pa { background:#2fb35a; } #hud .k-k.px { background:#2a7bff; }
#hud.kid .name h1 { white-space:nowrap; letter-spacing:.16em; }
#hud.kid .name { top:80%; } /* round 4 integrator: below the hero's head (the cutscenes frame the head at the middle) */
#hud .k-goal .k-k, #hud .k-up .k-k, #hud .k-tip .k-k { font-size:.62em; }
#hud .k-b .k-k { position:absolute; top:.35em; right:.35em; font-size:.62em; }
#hud .k-tip { position:absolute; left:50%; top:4.6em; transform:translateX(-50%); display:flex; align-items:center; gap:.6em; padding:.45em 1.1em; font-size:1.3em; white-space:nowrap; opacity:0; background:#eaf6ff; }
#hud .k-tip .k-ic { font-size:1.3em; color:#2a7bff; }
#hud .k-down { position:absolute; left:50%; top:42%; transform:translate(-50%,-50%); display:none; flex-direction:column; align-items:center; gap:.4em; padding:.6em 1.4em; font-size:1.6em; }
#hud .k-ring { width:2.4em; height:2.4em; border-radius:50%; background:conic-gradient(var(--ok) var(--p,0deg), #e4e8f2 0); border:.12em solid var(--ink); }
#hud .k-mk { position:absolute; left:0; top:0; display:none; transform:translate(-50%,-100%); color:var(--hot); will-change:transform; }
#hud .k-mk .k-ar { width:2.6em; height:2.6em; animation:kbob .6s ease-in-out infinite alternate; filter:drop-shadow(0 0 0 var(--ink)); }
#hud .k-mk .k-ar svg { width:100%; height:100%; stroke:var(--ink); stroke-width:2px; }
#hud .k-edge { position:absolute; left:0; top:0; display:none; width:3.2em; height:3.2em; margin:-1.6em 0 0 -1.6em; color:var(--hot); will-change:transform; }
#hud .k-edge svg { width:100%; height:100%; stroke:var(--ink); stroke-width:1.6px; }
#hud .k-pop { position:absolute; left:0; top:0; display:none; transform:translate(-50%,-100%); text-align:center; color:#fff; font-size:1.7em; line-height:1; -webkit-text-stroke:.09em var(--ink); paint-order:stroke fill; text-shadow:0 .1em 0 var(--ink); will-change:transform; white-space:nowrap; }
#hud .k-pop b { display:block; font-size:.62em; color:var(--sun); }
/* round 4: the ladder ROBOTS -> CHIMERA -> GRAND TITAN, always on screen in play; the step you are on is big and lit,
   the bar toward the next one fills (TEAM POWER, then TITAN POWER) */
#hud .k-lad { display:flex; align-items:center; gap:.35em; padding:.3em .6em; }
#hud .k-st { display:flex; flex-direction:column; align-items:center; min-width:4.4em; padding:.15em .35em; border:.14em solid transparent; border-radius:.8em; color:#8a8fa8; font-size:.8em; line-height:1.05; }
#hud .k-st .k-si { font-size:1.6em; }
#hud .k-st b { font-size:.82em; white-space:nowrap; }
#hud .k-st.done { color:var(--ink); opacity:.55; }
#hud .k-st.cur { color:#fff; background:var(--c, #2a7bff); border-color:var(--ink); font-size:.95em; }
#hud .k-st.next { color:var(--ink); border-style:dashed; border-color:var(--ink); }
#hud .k-st.next.ready { background:var(--sun); border-style:solid; animation:kpulse .45s ease-in-out infinite alternate; }
#hud .k-st.hop { animation:khop .6s ease-out; }
#hud .k-seg { display:flex; flex-direction:column; align-items:center; gap:.1em; }
#hud .k-sl { font-size:.62em; white-space:nowrap; color:#8a8fa8; }
#hud .k-seg.live .k-sl { color:var(--ink); font-size:.78em; }
#hud .k-sb { position:relative; width:6em; height:.75em; background:#e4e8f2; border:.15em solid var(--ink); border-radius:1em; overflow:hidden; opacity:.6; }
#hud .k-seg.live .k-sb { width:9.5em; height:1.05em; opacity:1; }
#hud .k-sb i { position:absolute; left:0; top:0; bottom:0; border-radius:1em; background:linear-gradient(90deg,#ffb800,#ffe066); }
#hud .k-seg.g1 .k-sb i { background:linear-gradient(90deg,#ff7a1c,#ffc93d); }
#hud .k-seg.full .k-sb { animation:kflash .4s steps(2) infinite; }
#hud .k-big { position:absolute; left:50%; top:58%; transform:translate(-50%,-50%); display:none; flex-direction:column; align-items:center; gap:.15em; padding:.35em 1.4em .5em; background:var(--sun); animation:kbig .42s ease-in-out infinite alternate; }
#hud .k-big .k-bt { display:flex; align-items:center; gap:.3em; font-size:2.6em; letter-spacing:.06em; white-space:nowrap; }
#hud .k-big .k-bt svg { width:1.1em; height:1.1em; }
#hud .k-big .k-bp { display:flex; align-items:center; gap:.4em; font-size:1.25em; }
#hud .k-big .k-k { font-size:.9em; }
@keyframes kbig { from { transform:translate(-50%,-50%) scale(1); } to { transform:translate(-50%,-50%) scale(1.08); } }
@keyframes khop { 0% { transform:scale(1.6); } 60% { transform:scale(.95); } 100% { transform:scale(1); } }
@keyframes kflash { 50% { opacity:.9; } }
@keyframes kpulse { from { transform:scale(1); } to { transform:scale(1.07); } }
#hud .k-goal.alert, #hud .k-up { transform-origin:center; }
#hud .k-goal.alert { animation:kgoal .45s ease-in-out infinite alternate; }
@keyframes kgoal { from { transform:translateX(-50%) scale(1); } to { transform:translateX(-50%) scale(1.06); } }
@keyframes kbob { from { transform:translateY(0); } to { transform:translateY(-.5em); } }
@keyframes kpop { from { transform:scale(1.15); } to { transform:scale(1); } }
/* the shared banner, name card and big card in the kid look */
#hud.kid .banner h1 { font-size:3em; letter-spacing:.08em; color:#fff; -webkit-text-stroke:.07em #1b2040; paint-order:stroke fill; text-shadow:0 .08em 0 #1b2040; }
#hud.kid .banner p { font-size:1.15em; letter-spacing:.04em; color:#fff; text-transform:none; -webkit-text-stroke:.06em #1b2040; paint-order:stroke fill; }
#hud.kid .banner .rule { display:none; }
#hud.kid .card { background:#fff; color:#1b2040; border:.22em solid #1b2040; border-radius:1.4em; box-shadow:0 .4em 0 rgba(27,32,64,.35); padding:1em 2.4em 1.2em; }
#hud.kid .card h1 { letter-spacing:.06em; color:#ff3b5c; font-size:2.6em; margin-bottom:.25em; }
#hud.kid .card p { color:#1b2040; font-size:1.2em; text-transform:none; }
#hud.kid .card p.kgo { display:inline-flex; align-items:center; gap:.5em; margin-top:.8em; padding:.3em 1.2em; font-size:1.5em; background:#ffd23f; border:.18em solid #1b2040; border-radius:1em; letter-spacing:.06em; text-transform:uppercase; animation:kpulse .5s ease-in-out infinite alternate; }
#hud.kid .sheet { width:30em; text-align:center; background:#fff; color:#1b2040; border:.25em solid #1b2040; border-radius:1.6em; padding:1.2em 1.6em 1.4em; box-shadow:0 .5em 0 rgba(27,32,64,.35); }
#hud.kid .sheet h1 { color:#2a7bff; letter-spacing:.06em; font-size:2.8em; white-space:nowrap; -webkit-text-stroke:.04em #1b2040; }
#hud.kid .sheet h2 { color:#ff3b5c; letter-spacing:.08em; font-size:1em; margin:.2em 0 .8em; }
#hud.kid .start, #hud.kid .pause { background:radial-gradient(ellipse at 50% 45%, rgba(120,190,255,.35), rgba(20,60,120,.6)); }
#hud.kid .kbrief { font-size:1.15em; text-transform:none; margin:.2em 0; }
#hud.kid .kctl { display:grid; grid-template-columns:auto 1fr auto auto; gap:.35em .7em; align-items:center; margin:1em auto 0; width:max-content; font-size:1em; text-align:left; }
#hud.kid .kctl .k-ic { font-size:1.4em; color:#2a7bff; }
#hud.kid .kctl .k-k { font-size:.75em; }
#hud.kid .go { animation:kpulse .6s ease-in-out infinite alternate; color:#1b2040; display:inline-block; margin-top:1em; padding:.3em 1.2em; background:#ffd23f; border:.18em solid #1b2040; border-radius:1em; letter-spacing:.06em; }
/* ---- round 5 integrator: a lighter HUD (at most about 22 % of the screen height at 960x540, less at 1080p). The kid
   HUD's size grows slower than the screen (5 px + 1.65 % of the height), ONE top bar (me | goal + ladder | monster),
   ONE bottom row (TEAM UP / GRAND TITAN! / FINISHER call, 3-4 big buttons, the rest small), no centre cards. */
#hud.kid { font-size:min(1.46vw, calc(5px + 1.65vh)); }
#hud .k-me { left:.6em; top:.4em; gap:.45em; padding:.2em .7em .2em .2em; }
#hud .k-chip { width:2.2em; height:2.2em; }
#hud .k-chip svg { width:1.45em; height:1.45em; }
#hud .k-me .k-nr { display:flex; align-items:center; gap:.5em; }
#hud .k-nm { font-size:1em; }
#hud .k-hp { width:10em; height:.85em; margin-top:.2em; }
#hud .k-team { margin-top:0; gap:.3em; }
#hud .k-dot { width:.95em; height:.95em; }
#hud .k-top { position:absolute; left:50%; top:.4em; transform:translateX(-50%); display:flex; align-items:center; gap:.45em; }
#hud .k-top .k-goal { position:static; transform:none; font-size:1.3em; padding:.22em .8em; }
#hud .k-top .k-goal.alert { animation:kpulse .45s ease-in-out infinite alternate; }
#hud .k-mon { right:.6em; top:.4em; padding:.22em .6em .32em; min-width:11.5em; }
#hud .k-mon .k-mh { font-size:1em; }
#hud .k-mbar { height:.85em; margin-top:.2em; }
#hud .k-now { display:none !important; }
#hud .k-mon.open { background:#ffe3e8; animation:kpulse .45s ease-in-out infinite alternate; }
#hud .k-mon .k-open { display:none; color:var(--hot); }
#hud .k-mon.open .k-open { display:inline; }
#hud .k-mon.open .k-mn { display:none; }
#hud .k-lad { padding:.2em .45em; gap:.25em; }
#hud .k-st { min-width:0; padding:.1em .3em; font-size:.75em; }
#hud .k-st .k-si { font-size:1.45em; }
#hud .k-st b { display:none; }
#hud .k-st.cur b { display:block; font-size:.7em; }
#hud .k-st.cur { font-size:.8em; }
#hud .k-sl { display:none; }
#hud .k-sb { width:2.6em; height:.6em; }
#hud .k-seg.live .k-sb { width:4.6em; height:.85em; }
#hud .k-seg.g2 .k-sb i { background:linear-gradient(90deg,#ff3b5c,#ffb800); }
#hud .k-bottom { bottom:.4em; flex-direction:row; align-items:flex-end; gap:.5em; }
#hud .k-btns { gap:.45em; align-items:flex-end; }
#hud .k-b { width:5.2em; height:4em; }
#hud .k-b .k-ic { font-size:1.6em; }
#hud .k-b .k-w { font-size:.85em; }
#hud .k-b.sm { width:3.9em; height:2.9em; font-size:.8em; }
#hud .k-b.sm .k-w { font-size:.72em; }
#hud .k-b.sm .k-ic { font-size:1.35em; }
#hud .k-up { font-size:1.35em; padding:.3em .8em; height:3.2em; align-self:flex-end; }
#hud .k-pow, #hud .k-big { display:none !important; }
#hud .k-tip { top:3.9em; font-size:1.1em; padding:.3em .9em; }
#hud .k-view { position:absolute; right:.6em; bottom:.4em; display:flex; align-items:center; gap:.3em; padding:.25em .5em; font-size:.85em; pointer-events:auto; cursor:pointer; }
#hud .k-view .k-ic { font-size:1.5em; color:#8a8fa8; }
#hud .k-view.on { background:#d9f4ff; }
#hud .k-view.on .k-ic { color:#2a7bff; }
#hud .k-view.na { opacity:.55; }
#hud .k-view .k-k { font-size:.75em; }
`;

export interface KidHud {
  update(dt: number): void;
  pop(at: THREE.Vector3, amount: number, from: string): void;
  tip(text: string, action: string, seconds: number): void;
  reset(): void;
}

/** the glyph chip for an action on the device used last */
export function glyph(action: string, pad: boolean): string {
  const t = (pad ? PAD : KEY)[action] ?? '';
  if (!t) return '';
  return `<span class="k-k${pad ? ` pad ${PAD_CLS[action] ?? ''}` : ''}">${t}</span>`;
}
/** the TEEN start / pause sheet: what each button does, both layouts */
export function kidControls(): string {
  const rows: [string, string, string][] = [
    ['move', 'Move', 'move'], ['fist', 'PUNCH / shoot', 'fire'], ['special', 'POWER', 'special'], ['dash', 'DASH / boost', 'grab'],
    ['jump', 'JUMP / fly', 'hop'], ['brace', 'GUARD / blast', 'brace'], ['stand', 'Stand up / drive', 'form'], ['switch', 'Switch robot / weapon', 'switch'],
    ['star', 'Team up!', 'call'], ['eye', 'First-person view', 'view'],
  ];
  return `<div class="kctl">${rows.map(([ic, w, a]) => `<span class="k-ic">${ICON[ic]}</span><span>${w}</span>${glyph(a, false)}${glyph(a, true)}`).join('')}</div>`;
}

export function createKidHud(ctx: PlayCtx, root: HTMLElement): KidHud {
  const ui = document.createElement('div');
  ui.className = 'kui';
  ui.innerHTML = `
  <div class="k-mk"><div class="k-ar"><svg viewBox="0 0 24 24"><path d="M12 22 3 10h5V2h8v8h5z"/></svg></div></div>
  <div class="k-edge"><svg viewBox="0 0 24 24"><path d="M12 2l9 18-9-5-9 5z"/></svg></div>
  <div class="k-pops"></div>
  <div class="k-me kp"><div class="k-chip">${ICON.robot}</div><div><div class="k-nr"><div class="k-nm"></div><div class="k-team"></div></div><div class="k-hp"><i></i></div></div></div>
  <div class="k-top"><div class="k-goal kp"><span class="k-gt"></span><span class="k-gk"></span></div><div class="k-lad kp"><div class="k-st s0"><span class="k-si">${ICON.robot}</span><b>ROBOTS</b></div><div class="k-seg g0"><div class="k-sl">TEAM POWER</div><div class="k-sb"><i></i></div></div><div class="k-st s1"><span class="k-si">${ICON.beast}</span><b>CHIMERA</b></div><div class="k-seg g1"><div class="k-sl">TITAN POWER</div><div class="k-sb"><i></i></div></div><div class="k-st s2"><span class="k-si">${ICON.titan}</span><b>GRAND TITAN</b></div><div class="k-seg g2"><div class="k-sl">FINISHER</div><div class="k-sb"><i></i></div></div></div></div>
  <div class="k-mon kp"><div class="k-mh">${ICON.monster}<span class="k-mn">RIDGEBACK</span><span class="k-open">HIT IT NOW!</span><span class="k-cnt"></span></div><div class="k-mbar"><i></i></div><div class="k-now">HIT IT NOW!</div></div>
  <div class="k-view kp"><span class="k-ic">${ICON.eye}</span><span class="k-vk"></span></div>
  <div class="k-down kp"><div class="k-ring"></div><div>Getting back up!</div></div>
  <div class="k-tip kp"><span class="k-ic"></span><span class="k-tt"></span><span class="k-tk"></span></div>
  <div class="k-big kp"><div class="k-bt">${ICON.titan}<span>GRAND TITAN!</span></div><div class="k-bp">press <span class="k-bk"></span></div></div>
  <div class="k-bottom">
    <div class="k-pow kp"><span class="k-pi">${ICON.star}</span><span class="k-pl">TEAM POWER</span><div class="k-pbar"><i></i></div></div>
    <div class="k-up kp"><span class="k-ui">${ICON.star}</span><span class="k-ut">TEAM UP!</span><span class="k-uk"></span></div><div class="k-btns"></div></div>`;
  root.appendChild(ui);
  const q = <T extends HTMLElement = HTMLElement>(s: string): T => ui.querySelector(s) as T;
  const el = {
    me: q('.k-me'), chip: q('.k-chip'), nm: q('.k-nm'), hp: q('.k-hp'), hpi: q('.k-hp i'), team: q('.k-team'),
    goal: q('.k-goal'), gt: q('.k-gt'), gk: q('.k-gk'), mon: q('.k-mon'), mn: q('.k-mn'), cnt: q('.k-cnt'), mbi: q('.k-mbar i'),
    down: q('.k-down'), ring: q('.k-ring'), tip: q('.k-tip'), tic: q('.k-tip .k-ic'), tt: q('.k-tt'), tk: q('.k-tk'),
    mk: q('.k-mk'), edge: q('.k-edge'), pow: q('.k-pow'), pbi: q('.k-pbar i'), up: q('.k-up'), uk: q('.k-uk'), btns: q('.k-btns'), bottom: q('.k-bottom'),
    pl: q('.k-pl'), pi: q('.k-pi'), ut: q('.k-ut'), ui: q('.k-ui'),
    lad: q('.k-lad'), big: q('.k-big'), bk: q('.k-bk'), view: q('.k-view'), vk: q('.k-vk'),
  };
  const thud = createTitanHud(el.bottom); // R21: the Grand Titan's weapon badge and two button rows (ui/titanhud.ts)
  const steps = [q('.k-st.s0'), q('.k-st.s1'), q('.k-st.s2')], segs = [q('.k-seg.g0'), q('.k-seg.g1'), q('.k-seg.g2')], segI = [q('.k-seg.g0 i'), q('.k-seg.g1 i'), q('.k-seg.g2 i')];
  // round 5 integrator: the eye button (first-person view), clickable
  el.view.addEventListener('click', (ev) => { ev.stopPropagation(); toggleFp(); });
  const STEP_COL = [KID_COL.KITSUNE, KID_COL.CHIMERA, '#ff9f1c'];
  steps.forEach((e, i) => e.style.setProperty('--c', STEP_COL[i]));
  let ladStep = -1;
  const dots = UNIT_ORDER.map(() => { const d = document.createElement('span'); d.className = 'k-dot'; el.team.appendChild(d); return d; });
  const btns = Array.from({ length: 6 }, () => { // round 5 (R19): 4 big + up to 2 small (DRIVE / STAND UP, SWITCH)
    const b = document.createElement('div'); b.className = 'k-b kp';
    b.innerHTML = '<div class="k-f"></div><span class="k-k"></span><span class="k-ic"></span><span class="k-w"></span>';
    el.btns.appendChild(b);
    return { b, f: b.querySelector('.k-f') as HTMLElement, k: b.querySelector('.k-k') as HTMLElement, ic: b.querySelector('.k-ic') as HTMLElement, w: b.querySelector('.k-w') as HTMLElement, key: '', icon: '', ready: true };
  });
  const POPS = 8;
  const pops = Array.from({ length: POPS }, () => {
    const e = document.createElement('div'); e.className = 'k-pop'; (ui.querySelector('.k-pops') as HTMLElement).appendChild(e);
    return { el: e, on: false, shown: false, at: new THREE.Vector3(), age: 0, amt: 0, owner: '', txt: '' };
  });

  const cache = new Map<object, string>();
  const txt = (e: HTMLElement, s: string): void => { if (cache.get(e) !== s) { cache.set(e, s); e.textContent = s; } };
  const html = (e: HTMLElement, s: string): void => { if (cache.get(e) !== s) { cache.set(e, s); e.innerHTML = s; } };
  const sty = (e: HTMLElement, k: string, v: string): void => { const st = e.style as unknown as Record<string, string>; if (st[k] !== v) st[k] = v; };
  const cls = (e: HTMLElement, c: string, on: boolean): void => { if (e.classList.contains(c) !== on) e.classList.toggle(c, on); };
  const show = (e: HTMLElement, on: boolean, disp = 'block'): void => sty(e, 'display', on ? disp : 'none');
  const pct = (x: number): string => `${(Math.max(0, Math.min(1, x)) * 100).toFixed(1)}%`;
  const v = new THREE.Vector3();
  let pad = false, tipT = 0, tipMax = 1, loadShown = false;

  function button(i: number, icon: string, word: string, action: string, fill: number, on: boolean, dim = false, color = ''): void {
    const B = btns[i];
    show(B.b, true, 'flex');
    if (B.icon !== icon) { B.icon = icon; B.ic.innerHTML = ICON[icon]; }
    txt(B.w, word);
    const key = `${action}:${pad}`;
    if (B.key !== key) { B.key = key; B.k.className = `k-k${pad ? ` pad ${PAD_CLS[action] ?? ''}` : ''}`; B.k.textContent = (pad ? PAD : KEY)[action] ?? ''; }
    // a button just dims and refills (no numbers); it pops once when it is ready again
    const ready = fill >= 0.999 && !dim;
    cls(B.b, 'dim', !ready);
    if (ready && !B.ready) { B.b.classList.remove('ready'); void B.b.offsetWidth; B.b.classList.add('ready'); }
    B.ready = ready;
    cls(B.b, 'on', on);
    sty(B.f, 'height', fill < 0.999 && !dim ? pct(1 - fill) : '0%');
    B.b.style.setProperty('--c', color || 'var(--ink)');
    cls(B.b, 'sm', i >= 4); // round 5: the fifth and sixth buttons are small
  }
  function project(x: number, y: number, z: number): boolean {
    v.set(x, y, z).project(ctx.camera);
    return v.z <= 1;
  }

  function markers(W: number, H: number): void {
    const e = ctx.ember, ph = ctx.game.state.phase;
    const fight = ph === 'fight' || ph === 'approach' || ph === 'chimera';
    const live = e.spawned !== false && e.state !== 'dead';
    const up = fight && live && e.exposed;
    const near = fight && live && (e.exposed || e.state === 'tell');
    let onScreen = false;
    if (up) {
      const ok = project(e.pos.x, e.root.position.y + 19, e.pos.z);
      if (ok && Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.92) {
        onScreen = true;
        sty(el.mk, 'transform', `translate(${((v.x * 0.5 + 0.5) * W).toFixed(0)}px, ${((-v.y * 0.5 + 0.5) * H).toFixed(0)}px) translate(-50%, -100%)`);
      }
    }
    show(el.mk, onScreen);
    // off screen (or behind): a big arrow on the screen edge pointing at it
    let edge = false;
    if (near && !onScreen) {
      const ty = e.exposed ? e.root.position.y + 8 : ctx.level.groundY(e.target.x, e.target.z) + 1;
      const tx = e.exposed ? e.pos.x : e.target.x, tz = e.exposed ? e.pos.z : e.target.z;
      const front = project(tx, ty, tz);
      let sx = v.x, sy = v.y;
      if (!front) { sx = -sx; sy = -sy; }
      const k = Math.max(Math.abs(sx) / 0.86, Math.abs(sy) / 0.74, 1e-3);
      if (k >= 1 || !front) {
        sx /= Math.max(1, k); sy /= Math.max(1, k);
        if (!front && Math.abs(sx) < 0.86 && Math.abs(sy) < 0.74) sy = -0.74;
        edge = true;
        const ang = Math.atan2(sx * W, sy * H) * 180 / Math.PI;
        sty(el.edge, 'transform', `translate(${((sx * 0.5 + 0.5) * W).toFixed(0)}px, ${((-sy * 0.5 + 0.5) * H).toFixed(0)}px) rotate(${ang.toFixed(0)}deg)`);
      }
    }
    show(el.edge, edge);
  }

  function updatePops(dt: number, W: number, H: number): void {
    for (const d of pops) {
      if (!d.on) continue;
      d.age += dt;
      if (d.age > 1.1) { d.on = false; d.shown = false; sty(d.el, 'display', 'none'); continue; }
      // only strong hits pop (rapid small hits from one machine add up first)
      if (d.amt < 22) { if (d.age > 0.45) d.on = false; continue; }
      if (!project(d.at.x, d.at.y + 3 + d.age * 5, d.at.z)) { sty(d.el, 'display', 'none'); continue; }
      const n = Math.round(d.amt);
      const t = `${n >= 90 ? '<b>WOW!</b>' : n >= 45 ? '<b>POW!</b>' : ''}${n}`;
      if (t !== d.txt) { d.txt = t; d.el.innerHTML = t; }
      if (!d.shown) { d.shown = true; d.el.style.color = KID_COL[d.owner] ?? '#ffffff'; }
      const s = d.age < 0.12 ? 0.6 + d.age / 0.12 * 0.6 : Math.max(1, 1.2 - (d.age - 0.12) * 0.8);
      sty(d.el, 'display', 'block');
      sty(d.el, 'transform', `translate(${((v.x * 0.5 + 0.5) * W).toFixed(0)}px, ${((-v.y * 0.5 + 0.5) * H).toFixed(0)}px) translate(-50%, -100%) scale(${(s * Math.min(1.5, 0.85 + n / 120)).toFixed(2)})`);
      sty(d.el, 'opacity', (d.age < 0.8 ? 1 : 1 - (d.age - 0.8) / 0.3).toFixed(2));
    }
  }

  return {
    update(dt) {
      const s = ctx.game.state, ph = s.phase, units = ctx.machines.units;
      pad = ctx.controls?.device === 'pad';
      // round 5 integrator: the start card waits for the models ("Loading..." instead of "Press ENTER")
      if (INFO.kidLoading !== loadShown) {
        loadShown = INFO.kidLoading;
        const go = root.querySelector('.start .go') as HTMLElement | null;
        if (go) go.textContent = loadShown ? 'Loading...' : 'Press ENTER or A to play!';
      }
      const W = root.clientWidth, H = root.clientHeight;
      const playing = ph !== 'start' && !INFO.cut.on;
      if (INFO.cut.on) tipT = 0; // round 4: a tip never waits through a cutscene and pops up after it
      show(ui, playing && !s.paused);
      if (!playing || s.paused) return;
      const vehicles = ph === 'approach' || ph === 'fight' || ph === 'call';
      const chim = ph === 'chimera' || ph === 'strike';
      const lost = ph === 'lose';
      // ---- top-left: me
      show(el.me, (vehicles || chim) && !lost, 'flex');
      const me = units[s.active];
      if (vehicles) {
        txt(el.nm, NAME[s.active]);
        sty(el.chip, 'background', KID_COL[s.active]);
        html(el.chip, ICON.robot);
        const k = me.disabled ? 0 : me.hp / me.maxHp;
        sty(el.hpi, 'width', pct(k)); cls(el.hp, 'mid', k < 0.6 && k >= 0.3); cls(el.hp, 'low', k < 0.3);
        show(el.team, true, 'flex');
        let j = 0;
        for (const id of UNIT_ORDER) {
          const d = dots[j++];
          if (id === s.active) { show(d, false); continue; }
          show(d, true, 'inline-block');
          sty(d, 'background', KID_COL[id]);
          cls(d, 'kdn', units[id].disabled);
        }
      } else if (chim) {
        const T = INFO.titan.on;
        txt(el.nm, T ? 'GRAND TITAN' : 'CHIMERA');
        sty(el.chip, 'background', T ? '#ffb800' : KID_COL.CHIMERA);
        html(el.chip, T ? ICON.titan : ICON.robot);
        const k = T ? Math.max(0, INFO.titan.hp) / Math.max(1, INFO.titan.max) : Math.max(0, ctx.chimera.integrity) / (ctx.chimera.maxIntegrity ?? 300);
        sty(el.hpi, 'width', pct(k)); cls(el.hp, 'mid', k < 0.6 && k >= 0.3); cls(el.hp, 'low', k < 0.3);
        show(el.team, false);
      }
      // ---- top-centre: the goal line
      const g = INFO.goal;
      show(el.goal, !!g, 'flex');
      if (g) {
        txt(el.gt, g);
        html(el.gk, INFO.goalAct ? glyph(INFO.goalAct, pad) : '');
        cls(el.goal, 'alert', g === 'Move away!' || g === 'Look out! Move!' || g === 'Guard!' || g === 'Hit it now!');
      }
      // ---- top-right: the monster
      const e = ctx.ember, Hh = s.horde;
      const live = e.spawned !== false && e.state !== 'dead';
      const nAlive = Hh ? Hh.alive : live ? 1 : 0;
      show(el.mon, (vehicles || chim) && !lost && live, 'block');
      if (live) {
        sty(el.mbi, 'width', pct((e.coreHp ?? 1) / Math.max(1, e.coreMax ?? 1)));
        txt(el.mn, (e.kindName ?? 'Ridgeback').toUpperCase()); // round 6: the monster kind's name (KING CRAG in mode=boss)
        txt(el.cnt, nAlive > 1 ? `x${nAlive}` : '');
        show(el.cnt, nAlive > 1, 'inline-block');
        cls(el.mon, 'open', e.exposed && (e.coreOpen > 0 || (e.staggered ?? 0) > 0 || (e.toppled ?? 0) > 0));
      }
      // ---- bottom: TEAM POWER, TEAM UP, the buttons
      show(el.bottom, (vehicles || chim) && !lost, 'flex');
      // the meter under the goal: TEAM POWER in the vehicles; as CHIMERA the GRAND TITAN meter (round 3); as the giant
      // the FINISHER meter. Full, it becomes one big button
      const T = INFO.titan, titanMeter = chim && T.present && !T.on, finMeter = chim && T.on;
      const meter = vehicles ? s.link : titanMeter ? T.meter : finMeter ? T.fin : 0;
      const full = vehicles ? s.link >= 1 && !INFO.noChimera : titanMeter ? T.meter >= 1 : finMeter ? T.finReady : false;
      // round 4: the ladder holds TEAM POWER and TITAN POWER; the small bar is only the giant's FINISHER now
      const hasMeter = finMeter;
      const step = T.on && chim ? 2 : chim ? 1 : 0;
      show(el.lad, (vehicles || chim) && !lost, 'flex');
      show(steps[2], T.present, 'flex'); show(segs[1], T.present, 'flex');
      for (let i = 0; i < 3; i++) {
        cls(steps[i], 'cur', i === step); cls(steps[i], 'done', i < step); cls(steps[i], 'next', i === step + 1);
        cls(steps[i], 'ready', i === step + 1 && full);
      }
      if (step !== ladStep) { const e2 = steps[step]; e2.classList.remove('hop'); void e2.offsetWidth; e2.classList.add('hop'); ladStep = step; }
      const f0 = step >= 1 ? 1 : INFO.noChimera ? 0 : s.link, f1 = step >= 2 ? 1 : T.meter;
      sty(segI[0], 'width', pct(f0)); sty(segI[1], 'width', pct(f1));
      cls(segs[0], 'live', step === 0); cls(segs[1], 'live', step === 1);
      // round 5 integrator: the giant's FINISHER meter is the ladder's last bar (was a separate bar over the buttons)
      show(segs[2], step === 2, 'flex'); cls(segs[2], 'live', step === 2); cls(segs[2], 'full', step === 2 && T.finReady);
      if (step === 2) sty(segI[2], 'width', pct(T.finReady ? 1 : T.fin));
      cls(segs[0], 'full', step === 0 && f0 >= 1 && !INFO.noChimera); cls(segs[1], 'full', step === 1 && f1 >= 1);
      // full TITAN POWER: one huge pulsing call in the middle of the screen (the same button as TEAM UP)
      // round 5 integrator: no centre card over the fight: GRAND TITAN! is the big pulsing call in the bottom row
      show(el.big, false);
      show(el.pow, hasMeter && !full, 'flex');
      sty(el.pbi, 'width', pct(meter));
      txt(el.pl, vehicles ? 'TEAM POWER' : titanMeter ? 'TITAN POWER' : 'FINISHER');
      html(el.pi, vehicles ? ICON.star : ICON.titan);
      show(el.up, (vehicles || finMeter || titanMeter) && full, 'flex');
      if (full) { html(el.uk, glyph('call', pad)); txt(el.ut, vehicles ? 'TEAM UP!' : titanMeter ? 'GRAND TITAN!' : 'FINISHER!'); html(el.ui, vehicles ? ICON.star : ICON.titan); }
      let n = 0;
      if (vehicles) {
        const F = INFO.forms[s.active], st = !!F && F.k > 0.5;
        const fire = ctx.controls ? ctx.controls.down('fire') : false;
        const col = KID_COL[s.active];
        if (st && RF_HUD.on) {
          // round 5 (R19): the robot fights hand to hand: PUNCH (FIRE slot), POWER, BLAST or GUARD, DASH; DRIVE and SWITCH small
          const R = RF_HUD, dn = me.disabled;
          button(n++, 'fist', R.punch, 'fire', 1, R.punchOn && !dn, dn, col);
          button(n++, 'special', R.power, 'special', R.powerFill, R.powerOn, dn, col);
          if (R.hasThird) button(n++, R.third === 'GUARD' ? 'brace' : 'fire', R.third, 'brace', R.thirdFill, R.thirdOn, dn, col);
          button(n++, 'dash', R.dash, 'grab', R.dashFill, R.dashOn, dn, col); // round 5 integrator: DASH is F / X
          n = 4;
          button(n++, 'drive', 'DRIVE', 'form', 1, false, dn, col);
          button(n++, 'switch', 'SWITCH', 'switch', 1, false, false, col);
          if (!R.hasThird) show(btns[3].b, false);
        } else if (RF_HUD.trick) {
          // round 5 (R19): vehicles: FIRE, POWER, BOOST (with the machine's trick), STAND UP; SWITCH small
          button(n++, 'fire', 'FIRE', 'fire', 1, fire && !me.disabled, me.disabled, col);
          button(n++, 'special', 'POWER', 'special', me.specialMax > 0 ? 1 - me.specialCd / me.specialMax : 1, false, me.disabled, col);
          button(n++, 'dash', 'BOOST', 'grab', RF_HUD.boostFill, RF_HUD.boostOn, me.disabled, col);
          button(n++, 'stand', 'STAND UP', 'form', 1, false, me.disabled, col);
          button(n++, 'switch', 'SWITCH', 'switch', 1, false, false, col);
        } else {
        button(n++, 'fire', 'FIRE', 'fire', 1, fire && !me.disabled, me.disabled, col);
        const pw = st ? (F.melee >= 0 ? 0 : 1 - F.cd / 4) : me.specialMax > 0 ? 1 - me.specialCd / me.specialMax : 1;
        button(n++, 'special', st ? 'PUNCH' : 'POWER', 'special', pw, st && F.melee >= 0, me.disabled, col);
        button(n++, st ? 'drive' : 'stand', st ? 'DRIVE' : 'STAND UP', 'form', 1, false, me.disabled, col);
        button(n++, 'switch', 'SWITCH', 'switch', 1, false, false, col);
        }
      } else if (chim && T.on) {
        // R21: the GRAND TITAN's weapon badge and buttons are drawn by ui/titanhud.ts (thud, below)
      } else if (chim) {
        // round 5 (R20): WHIP (GRAB when the monster under the sight is out of reach, CLAW! pulsing while it is held),
        // POWER (pounce), GUARD, BLAST (wing pods), DASH: all five big
        const col = KID_COL.CHIMERA, C = CF_INFO, cc = ctx.controls, main = !!cc && cc.down('fire');
        const mw = C.main === 'claw' ? ['cclaw', 'CLAW!'] : C.main === 'grab' ? ['cgrab', 'GRAB'] : ['cwhip', 'WHIP'];
        button(n++, mw[0], mw[1], 'fire', C.main === 'busy' ? 0.4 : 1, main, false, col);
        cls(btns[n - 1].b, 'cpulse', C.main === 'claw');
        button(n++, 'special', 'POWER', 'special', C.powerFill, C.pounceOn, false, col);
        button(n++, 'brace', 'GUARD', 'brace', INFO.kidGuardOn > 0 ? 1 : 1 - INFO.kidGuardCd / INFO.kidGuardMax, INFO.kidGuardOn > 0, false, col);
        button(n++, 'cblast', 'BLAST', 'next', 1, C.blastOn, false, col);
        button(n++, 'cdash', 'DASH', 'grab', C.dashFill, false, false, col);
        // round 5 integrator: WHIP, POWER, GUARD big; BLAST and DASH small (a lighter bottom row)
        for (let i = 0; i < n; i++) cls(btns[i].b, 'sm', i >= 3);
      }
      if (!(chim && !INFO.titan.on)) for (const B of btns) cls(B.b, 'cpulse', false);
      for (let i = n; i < btns.length; i++) show(btns[i].b, false);
      thud.update(chim && T.on && !lost, pad); // R21
      // ---- round 5 integrator: the eye button (first-person view on / off; C or the pad's View button)
      show(el.view, (vehicles || chim) && !lost, 'flex');
      cls(el.view, 'on', FP.want); cls(el.view, 'na', FP.want && FP.k <= 0);
      html(el.vk, glyph('view', pad));
      // ---- my robot is down: it gets back up by itself
      const down = vehicles && me.disabled;
      show(el.down, down, 'flex');
      if (down) el.ring.style.setProperty('--p', `${Math.round((INFO.kidDown[s.active] ?? 0) * 360)}deg`);
      // ---- tutorial card
      tipT = Math.max(0, tipT - dt);
      const ta = tipT > 0 ? Math.min(1, (tipMax - tipT) / 0.2, tipT / 0.4) : 0;
      sty(el.tip, 'opacity', ta.toFixed(2));
      show(el.tip, ta > 0 && !lost && !full, 'flex');
      markers(W, H);
      updatePops(dt, W, H);
    },
    pop(at, amount, from) {
      const owner = from.split(':')[0];
      for (const d of pops) if (d.on && d.owner === owner && d.age < 0.4) { d.amt += amount; d.at.lerp(at, 0.3); return; }
      let d = pops[0];
      for (const x of pops) { if (!x.on) { d = x; break; } if (x.age > d.age) d = x; }
      d.on = true; d.shown = false; d.at.copy(at); d.age = 0; d.amt = amount; d.owner = owner; d.txt = '';
      sty(d.el, 'display', 'none');
    },
    tip(text, action, seconds) {
      txt(el.tt, text);
      const icon = action === 'call' ? 'star' : action === 'form' ? 'stand' : action === 'grab' ? 'dash' : ICON[action] ? action : 'fire';
      html(el.tic, ICON[icon]);
      html(el.tk, glyph(action, pad));
      tipT = seconds; tipMax = seconds;
    },
    reset() { tipT = 0; for (const d of pops) { d.on = false; d.el.style.display = 'none'; } },
  };
}
