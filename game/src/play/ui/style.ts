/** HUD stylesheet (military instrument look: cold white and steel blue, red for danger, orange ONLY for the Ember's
 *  heat and core readouts). Sizes in em off one root size that scales with the canvas, so it is crisp at 960x540 and
 *  1920x1080. */
export const HUD_CSS = `
#hud { --ice:#e8f0fa; --steel:#86acd9; --steel2:#4f739e; --dim:rgba(160,184,214,.62); --panel:rgba(8,13,22,.62);
  --line:rgba(134,172,217,.38); --alarm:#ff3346; --ember:#ff8a2a; --good:#bfe3ff;
  position:absolute; inset:0; pointer-events:none; overflow:hidden; color:var(--ice);
  font: 600 calc(min(1.46vw, 2.6vh)) / 1.25 "DIN Alternate", "Bahnschrift", "Roboto Condensed", "Arial Narrow", system-ui, sans-serif;
  letter-spacing:.04em; text-transform:uppercase; -webkit-font-smoothing:antialiased; }
#hud * { box-sizing:border-box; }
#hud .mono { font-family: ui-monospace, Menlo, monospace; letter-spacing:0; }
#hud .panel { background:var(--panel); border:1px solid var(--line); box-shadow: inset 0 0 0 1px rgba(0,0,0,.35); }
#hud .tick { position:absolute; width:.5em; height:.5em; border-color:var(--steel); border-style:solid; }
#hud .vig { position:absolute; inset:0; opacity:0; background: radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(255,40,60,.55) 100%); }
#hud .squad { position:absolute; left:1.1em; top:1em; width:21.5em; padding:.45em .6em .5em; }
#hud .squad h3, #hud .emb h3, #hud .bld h3 { margin:0 0 .3em; font-size:.72em; color:var(--dim); letter-spacing:.18em; font-weight:600; }
#hud .row { display:grid; grid-template-columns:1.3em 1fr 4.2em 4.6em 1.7em; align-items:center; gap:.35em; height:1.55em; opacity:.82; }
#hud .row.on { opacity:1; }
#hud .row .k { font-size:.8em; text-align:center; border:1px solid var(--line); line-height:1.3em; color:var(--dim); }
#hud .row.on .k { background:var(--ice); color:#0b1220; border-color:var(--ice); }
#hud .row .n { font-size:.82em; white-space:nowrap; overflow:hidden; }
#hud .row.on .n::before { content:'\\25B8 '; color:var(--steel); }
#hud .bar { position:relative; height:.42em; background:rgba(120,150,190,.18); }
#hud .bar i { position:absolute; left:0; top:0; bottom:0; background:var(--ice); }
#hud .row.low .bar i { background:var(--alarm); }
#hud .row.down { opacity:.9; }
#hud .row.down .n { color:var(--alarm); }
#hud .row .cd { width:1.25em; height:1.25em; border-radius:50%; justify-self:center; background:conic-gradient(var(--steel) var(--p,360deg), rgba(120,150,190,.18) 0); }
#hud .row .cd.rd { background:var(--steel); box-shadow:0 0 .4em rgba(134,172,217,.8); }
#hud .top { position:absolute; left:50%; top:1em; transform:translateX(-50%); text-align:center; width:44em; }
#hud .obj { font-size:1.05em; letter-spacing:.12em; text-shadow:0 1px 3px #000; }
#hud .hint { margin-top:.25em; font-size:.82em; color:var(--good); text-transform:none; letter-spacing:.02em; font-weight:500; text-shadow:0 1px 3px #000; }
#hud .emb { position:absolute; right:1.1em; top:1em; width:15em; padding:.45em .6em .55em; }
#hud .emb .nm { display:flex; justify-content:space-between; font-size:.9em; }
#hud .emb .nm b { color:var(--dim); font-weight:600; font-size:.8em; }
#hud .emb .heat { margin-top:.35em; height:.5em; }
#hud .emb .heat i { background:linear-gradient(90deg,#5a2030,var(--alarm)); }
#hud .emb .core { margin-top:.4em; font-size:.8em; color:var(--dim); display:flex; justify-content:space-between; }
#hud .emb .core.open { color:#ff5a6a; text-shadow:0 0 .5em rgba(255,60,80,.6); }
#hud .emb .tell { margin-top:.3em; font-size:.8em; color:var(--alarm); min-height:1.1em; }
#hud .link { position:absolute; left:1.1em; bottom:1em; width:17em; padding:.45em .6em .55em; }
#hud .link .lt { display:flex; justify-content:space-between; font-size:.8em; color:var(--dim); }
#hud .link .lt b { color:var(--ice); }
#hud .link .bar { height:.62em; margin-top:.3em; }
#hud .link .bar i { background:linear-gradient(90deg,var(--steel2),var(--ice)); }
#hud .link .bar s { position:absolute; left:80%; top:-.15em; bottom:-.15em; width:1px; background:var(--dim); }
#hud .pips { display:flex; gap:.35em; margin-top:.45em; align-items:center; font-size:.75em; color:var(--dim); }
#hud .pips b { font-weight:600; margin-right:.3em; }
#hud .pips span { width:1.6em; height:.7em; border:1px solid var(--steel); }
#hud .pips span.d { background:var(--steel); }
#hud .keys { position:absolute; left:50%; bottom:1em; transform:translateX(-50%); display:flex; gap:.5em; }
#hud .key { display:flex; align-items:center; gap:.45em; padding:.3em .6em; font-size:.82em; white-space:nowrap; position:relative; overflow:hidden; }
#hud .key kbd { font:inherit; min-width:1.6em; text-align:center; padding:0 .3em; background:var(--ice); color:#0b1220; }
#hud .key.cd { color:var(--dim); }
#hud .key.cd kbd { background:var(--steel2); color:var(--ice); }
#hud .key.hot { border-color:var(--ice); box-shadow:0 0 .6em rgba(200,225,255,.45); }
#hud .key em { font-style:normal; color:var(--dim); font-size:.9em; }
#hud .key .fill { position:absolute; left:0; bottom:0; height:2px; background:var(--steel); }
#hud .prompt { position:absolute; left:0; right:0; bottom:4.4em; text-align:center; font-size:.9em; color:var(--ice); text-shadow:0 1px 3px #000; text-transform:none; letter-spacing:.02em; }
#hud .call { position:absolute; left:50%; bottom:6.6em; transform:translateX(-50%); padding:.45em 1.1em; font-size:1.25em; letter-spacing:.2em; border:1px solid var(--ice); background:rgba(8,13,22,.7); display:none; }
#hud .call kbd { font:inherit; background:var(--ice); color:#0b1220; padding:0 .4em; margin-right:.4em; }
#hud .strike { position:absolute; left:50%; top:62%; transform:translate(-50%,-50%); font-size:2.1em; letter-spacing:.22em; padding:.25em .8em; border:2px solid var(--ice); background:rgba(8,13,22,.55); display:none; text-shadow:0 0 .4em rgba(200,230,255,.9); }
#hud .bld { position:absolute; right:1.1em; bottom:1em; width:15em; padding:.45em .6em .55em; display:none; }
#hud .bld .bar { height:.55em; margin:.25em 0 .4em; }
#hud .bld .bar s { position:absolute; left:66.6%; top:-.2em; bottom:-.2em; width:1px; background:var(--alarm); }
#hud .bld .lt { display:flex; justify-content:space-between; font-size:.78em; color:var(--dim); }
#hud .bld .lt b { color:var(--ice); }
#hud .bld .prog i { background:var(--steel); }
#hud .ring { position:absolute; left:50%; bottom:3.2em; width:4.2em; height:4.2em; transform:translateX(-50%); display:none; opacity:.7; }
#hud .ring .o { position:absolute; inset:0; border:2px solid var(--ice); border-radius:50%; }
#hud .ring .t { position:absolute; inset:1.3em; border:3px solid var(--steel); border-radius:50%; box-shadow:0 0 .6em rgba(134,172,217,.8); }
#hud .ring .l { position:absolute; left:-2em; right:-2em; top:50%; transform:translateY(-50%); text-align:center; font-size:.62em; letter-spacing:.1em; }
#hud .keys.kb .key { font-size:1em; font-weight:700; }
#hud .tapres { position:absolute; left:0; right:0; bottom:8.2em; text-align:center; font-size:1.3em; letter-spacing:.3em; opacity:0; text-shadow:0 0 .5em rgba(200,230,255,.9); }
#hud .mk { position:absolute; left:0; top:0; transform:translate(-50%,-100%); text-align:center; font-size:.72em; letter-spacing:.12em; white-space:nowrap; display:none; text-shadow:0 1px 2px #000; }
#hud .mk .d { width:.9em; height:.9em; margin:.2em auto 0; border:2px solid currentColor; transform:rotate(45deg); }
#hud .mk.ar .d { border-width:0; width:0; height:0; border-left:.55em solid transparent; border-right:.55em solid transparent; border-bottom:1em solid currentColor; transform:rotate(var(--r,0deg)); }
#hud .mk.dig { color:var(--steel); } #hud .mk.deck { color:var(--ice); } #hud .mk.surf { color:var(--alarm); } #hud .mk.emb { color:var(--alarm); } #hud .mk.o2 { opacity:.65; font-size:.62em; }
#hud .msg { position:absolute; left:50%; top:4.3em; transform:translateX(-50%); width:40em; text-align:center; font-size:.8em; letter-spacing:.04em; text-transform:none; color:var(--ice); text-shadow:0 1px 3px #000, 0 0 2px #000; font-weight:500; }
#hud .banner { position:absolute; left:50%; top:30%; transform:translate(-50%,-50%); text-align:center; opacity:0; display:none; pointer-events:none; }
#hud .banner h1 { margin:0; font-size:2.6em; letter-spacing:.38em; font-weight:700; text-shadow:0 0 .35em rgba(160,200,255,.6), 0 2px 4px #000; }
#hud .banner p { margin:.25em 0 0; font-size:.85em; letter-spacing:.24em; color:var(--dim); text-shadow:0 1px 3px #000; }
#hud .banner .rule { height:1px; margin:.3em auto; width:80%; background:linear-gradient(90deg,transparent,var(--ice),transparent); }
#hud .emb .nm .tg { color:var(--dim); font-size:.72em; letter-spacing:.06em; margin-left:.4em; }
#hud .bld .chg i { background:linear-gradient(90deg,var(--steel2),var(--ice)); }
#hud .name { position:absolute; left:50%; top:40%; transform:translate(-50%,-50%); text-align:center; opacity:0; }
#hud .name h1 { margin:0; font-size:3.6em; letter-spacing:.42em; font-weight:700; text-shadow:0 0 .4em rgba(160,200,255,.65); }
#hud .name p { margin:.2em 0 0; font-size:.85em; letter-spacing:.3em; color:var(--dim); }
#hud .name .rule { height:1px; margin:.3em auto; width:70%; background:linear-gradient(90deg,transparent,var(--ice),transparent); }
#hud .card { display:none; position:absolute; left:50%; top:48%; transform:translate(-50%,-50%); padding:1.2em 2.4em 1.1em; min-width:22em; text-align:center; background:rgba(6,10,18,.84); border:1px solid var(--line); }
#hud .card h1 { margin:0 0 .45em; font-size:2.3em; letter-spacing:.3em; font-weight:700; }
#hud .card.bad h1 { color:var(--alarm); }
#hud .card p { margin:.3em 0; font-size:.9em; color:var(--dim); text-transform:none; letter-spacing:.03em; }
#hud .card p:last-child { margin-top:.8em; color:var(--ice); letter-spacing:.14em; text-transform:uppercase; }
#hud .start, #hud .pause { position:absolute; inset:0; display:none; align-items:center; justify-content:center; background:radial-gradient(ellipse at 50% 45%, rgba(6,10,18,.55), rgba(4,6,12,.92)); }
#hud .sheet { width:34em; text-align:left; }
#hud .sheet h1 { margin:0; font-size:3.3em; letter-spacing:.32em; font-weight:700; }
#hud .sheet h2 { margin:.1em 0 1em; font-size:.85em; letter-spacing:.4em; color:var(--steel); font-weight:600; }
#hud .sheet .brief p { margin:.25em 0; font-size:.92em; text-transform:none; letter-spacing:.02em; font-weight:500; color:var(--ice); }
#hud .sheet .brief p::before { content:''; display:inline-block; width:.45em; height:.45em; background:var(--steel); margin-right:.6em; vertical-align:middle; }
#hud .ctl { display:grid; grid-template-columns:1.3fr 1.2fr 1fr; gap:.18em .8em; margin-top:1em; font-size:.74em; color:var(--dim); text-transform:none; letter-spacing:.02em; }
#hud .ctl b { font-weight:600; color:var(--steel); text-transform:uppercase; letter-spacing:.14em; font-size:.85em; border-bottom:1px solid var(--line); padding-bottom:.15em; }
#hud .key kbd.pad { border-radius:.8em; min-width:2em; background:var(--steel); color:#0b1220; }
#hud .ctl kbd { font:inherit; font-weight:700; color:var(--ice); text-transform:uppercase; letter-spacing:.06em; }
#hud .ctl kbd.pad { color:var(--good); }
#hud .go { margin-top:1.5em; font-size:1em; letter-spacing:.3em; animation: hudblink 1.4s steps(2) infinite; }
@keyframes hudblink { 50% { opacity:.35; } }

#hud .row .w { font-size:.66em; letter-spacing:.08em; text-align:center; color:var(--dim); border:1px solid transparent; line-height:1.5em; }
#hud .row .w.FIRING { color:var(--ice); border-color:var(--line); }
#hud .row .w.HOOKED { color:#0b1220; background:#3fd497; }
#hud .row .w.MELEE { color:#0b1220; background:#e8f0fa; }
#hud .row .w.STANDING { color:#bfe9ff; border-color:#86acd9; }
#hud .row .w.CHANGING { color:#86acd9; border-color:#86acd9; }
#hud .row .w.REPAIRING { color:#0b1220; background:#ffd640; }
#hud .row .w.DIGGING { color:var(--ice); border-color:var(--steel); }
#hud .row .w.DOWN { color:#fff; background:var(--alarm); }
#hud .row.fl .w { box-shadow:0 0 .6em rgba(232,240,250,.95); color:#0b1220; background:var(--ice); }
#hud .emb .lt2 { margin-top:.4em; font-size:.8em; color:var(--dim); display:flex; justify-content:space-between; }
#hud .emb .chb { margin-top:.2em; height:.55em; }
#hud .emb .chb i { background:var(--ice); }
#hud .emb .chb.open i { background:#ff5a6a; box-shadow:0 0 .5em rgba(255,60,80,.8); }
#hud .emb .ftb i { background:#3fd497; }
#hud .emb .ftb.low i { background:var(--alarm); }
#hud .tow { position:absolute; right:1.1em; bottom:4.2em; width:19em; padding:.4em .7em .5em; display:none; }
#hud .tow .lt { display:flex; justify-content:space-between; font-size:.78em; color:var(--dim); letter-spacing:.1em; }
#hud .tow .tb { position:relative; height:.7em; margin-top:.25em; background:linear-gradient(90deg, rgba(120,150,190,.18) 0 18%, rgba(63,212,151,.28) 18% 72%, rgba(255,51,70,.35) 72% 100%); }
#hud .tow .tb i { position:absolute; top:-.2em; bottom:-.2em; width:.25em; margin-left:-.12em; background:var(--ice); box-shadow:0 0 .4em #fff; }
#hud .tow .zl { display:flex; justify-content:space-between; font-size:.62em; color:var(--dim); margin-top:.15em; letter-spacing:.08em; }
#hud .tow.bad .lt b { color:var(--alarm); }
#hud .dn { position:absolute; left:0; top:0; font-weight:700; font-size:.78em; text-shadow:0 1px 2px #000, 0 0 2px #000; display:none; will-change:transform; }
#hud .dn.sh { font-size:.6em; opacity:.7; font-weight:600; }
`;
