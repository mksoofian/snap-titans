/**
 * The level-1 HUD (game + ui owner): DOM and CSS over the canvas, read from ctx.game.state and the game's INFO each
 * tick. Squad list with number keys, HP bars, K cooldowns and the active machine; objective line and a one-line hint;
 * the Ridgeback's name, heat bar, state and core countdown; LINK meter and four trench pips; key prompts for the active
 * machine (and the build's J covering fire and K shell guard with its cooldown, R3 g); world markers (where it will
 * surface, trench markers, the deck, off-screen arrows); tap rings; the strike prompt; damage vignette; name cards
 * (CHIMERA, FIRST KILL, The line broke); the start screen and pause. Writes to the DOM only when a value changes.
 */
import * as THREE from 'three';
import { UNIT_ORDER, type HudLike, type MachineId, type PlayCtx } from '../types';
import { INFO } from '../game/info';
import { CHIMERA_ROW, CHIM_MELEE, GRAPPLE, KEY_NAMES, RULES } from '../game/rules';
import { MELEE } from '../machines/forms';
import { HUD_CSS } from './style';
import { createSights } from './sights';
import { keyName, LAYOUT } from './prompts';
import { TEEN, MODE, STAGE } from '../cast';
import { MT_INFO } from '../game/miltitan';
import { createMtHud } from '../miltitan/hud';
import { FP } from '../fxcam/fpview';
import { createKidHud, glyph, KID_CSS, kidControls } from './kid';

const NAMES: Record<MachineId, string> = { KITSUNE: 'Kitsune', BEHEMOTH: 'Behemoth', LADON: 'Ladon', PHOENIX: 'Phoenix', ASPIDOCHELONE: 'Aspidochelone' };
const STATE_TXT: Record<string, string> = { burrow: 'burrowing', tell: 'surfacing', breach: 'breach', surface: 'surfaced', slam: 'ridge slam', dive: 'diving', dead: 'dead' };

export function createHud(ctx: PlayCtx): HudLike {
  if (!document.getElementById('hud-css')) {
    const s = document.createElement('style'); s.id = 'hud-css'; s.textContent = HUD_CSS; document.head.appendChild(s);
  }
  const root = (document.getElementById('hud') ?? document.body.appendChild(document.createElement('div'))) as HTMLElement;
  root.id = 'hud';
  // R17 (kid-friendly owner): the TEEN cast gets the big, bright kid HUD (ui/kid.ts); the instrument panels are hidden
  if (TEEN && !document.getElementById('hud-kid-css')) {
    const s = document.createElement('style'); s.id = 'hud-kid-css'; s.textContent = KID_CSS; document.head.appendChild(s);
  }
  if (TEEN) root.classList.add('kid');
  const rows = UNIT_ORDER.map((id, i) => `<div class="row" data-id="${id}"><span class="k">${i + 1}</span><span class="n">${NAMES[id]}</span><span class="bar"><i></i></span><span class="w">MOVING</span><span class="cd"></span></div>`).join('');
  root.innerHTML = `
  <div class="vig"></div>
  <div class="mks"></div>
  <div class="squad panel"><h3>Squad</h3>${rows}</div>
  <div class="top"><div class="obj"></div><div class="hint"></div></div>
  <div class="emb panel"><div class="nm"><span><span class="enm">Ridgeback</span><span class="tg"></span></span><b class="es"></b></div><div class="bar heat"><i></i></div>
    <div class="core"><span>Core</span><span class="cv mono"></span></div>
    <div class="lt2"><span>Core health</span><b class="chv mono"></b></div><div class="bar chb"><i></i></div>
    <div class="ftw"><div class="lt2"><span>Footing</span><b class="ftv mono"></b></div><div class="bar ftb"><i></i></div></div>
    <div class="tell"></div></div>
  <div class="tow panel"><div class="lt"><span>CABLE TENSION</span><b class="tv"></b></div><div class="tb"><i></i></div>
    <div class="zl"><span>SLACK: it dives</span><span>TAUT: holds and tows</span><span>SNAP</span></div></div>
  <div class="link panel"><div class="lt"><span>LINK</span><b class="lv mono"></b></div><div class="bar"><i></i><s></s></div>
    <div class="pips"><b>TRENCH</b><span></span><span></span><span></span><span></span></div></div>
  <div class="bld panel"><h3>CHIMERA forming</h3><div class="lt"><span>Integrity</span><b class="iv mono"></b></div><div class="bar integ"><i></i><s></s></div>
    <div class="lt"><span class="bl">Build</span><b class="bv mono"></b></div><div class="bar prog"><i></i></div>
    <div class="chw"><div class="lt"><span>Link charge</span><b class="cgv mono"></b></div><div class="bar chg"><i></i></div></div></div>
  <div class="prompt"></div>
  <div class="call"><kbd>ENTER</kbd>CALL CHIMERA</div>
  <div class="wrow"></div>
  <div class="keys"></div>
  <div class="ring"><div class="o"></div><div class="t"></div><div class="l">SPACE</div></div>
  <div class="tapres"></div>
  <div class="strike"><span>ENTER</span> &middot; BREAKER STRIKE</div>
  <div class="msg"></div>
  <div class="banner"><h1></h1><div class="rule"></div><p></p></div>
  <div class="name"><h1>CHIMERA</h1><div class="rule"></div><p>five machines, one beast</p></div>
  <div class="card"></div>
  <div class="skipc"><kbd>SPACE</kbd> skip</div>
  ${TEEN
    // R17: the sunny harbour's own card: short, friendly, the four buttons and TEAM UP
    ? `<div class="start"><div class="sheet"><h1>SNAP TITANS</h1><h2>${MODE === 'boss' ? 'Boss Battle &middot; King Crag' : STAGE === 'canyon' ? 'Level 2 &middot; Sunny Canyon' : 'Level 1 &middot; Sunny Gull Harbour'}</h2>
    <p class="kbrief">Giant robots vs big monsters!</p><p class="kbrief">Beat the monsters with your team.</p>
    ${kidControls()}<div class="go">Press ENTER or A to play!</div></div></div>
  <div class="pause"><div class="sheet"><h1>PAUSED</h1><h2>P / Esc or Start to play</h2>${kidControls()}</div></div>`
    : `<div class="start"><div class="sheet"><h1>SNAP TITANS</h1><h2>Rubble Slope &middot; Saltmere old quarter</h2>
    <div class="brief"><p>A Ridgeback is burrowing under the rail yard. Empty its core to kill it: the core only takes real damage while it is open.</p>
    <p>It opens when it breaches or slams, when Ladon's hook holds it, when it staggers on Behemoth's trench, and for a long time when you topple it.</p>
    <p>LINK fills as you fight. With the trench dug you may call CHIMERA: bigger guns, the tail whip, the grapple line, claws and the breaker strike.</p></div>
    <div class="ctl">${controls()}</div><div class="go">Press Enter to deploy</div></div></div>
  <div class="pause"><div class="sheet"><h1>PAUSED</h1><h2>P or Esc to resume</h2><div class="ctl">${controls()}</div></div></div>`}`;
  const q = <T extends HTMLElement = HTMLElement>(s: string): T => root.querySelector(s) as T;
  const sights = createSights(ctx, root);
  const kid = TEEN ? createKidHud(ctx, root) : null;
  const el = {
    vig: q('.vig'), obj: q('.obj'), hint: q('.hint'), es: q('.es'), heat: q('.heat i'), core: q('.core'), cv: q('.cv'), tell: q('.tell'),
    link: q('.link'), lv: q('.lv'), lbar: q('.link .bar i'), pips: Array.from(root.querySelectorAll('.pips span')) as HTMLElement[],
    squad: q('.squad'), bld: q('.bld'), iv: q('.iv'), ibar: q('.integ i'), bv: q('.bv'), bbar: q('.prog i'),
    prompt: q('.prompt'), call: q('.call'), keys: q('.keys'), ring: q('.ring'), ringO: q('.ring .o'), tapres: q('.tapres'),
    strike: q('.strike'), msg: q('.msg'), name: q('.name'), card: q('.card'), start: q('.start'), pause: q('.pause'), mks: q('.mks'),
    emb: q('.emb'), bl: q('.bl'), callK: q('.call kbd'), strikeK: q('.strike span'),
    chv: q('.chv'), chb: q('.chb'), chbi: q('.chb i'), ftw: q('.ftw'), ftv: q('.ftv'), ftb: q('.ftb'), ftbi: q('.ftb i'),
    tow: q('.tow'), tv: q('.tv'), tbi: q('.tb i'), wrow: q('.wrow'),
    skipc: q('.skipc'), skipK: q('.skipc kbd'), nameH: q('.name h1'), nameP: q('.name p'),
    enm: q('.enm'), tg: q('.tg'), banner: q('.banner'), bh: q('.banner h1'), bp: q('.banner p'), chw: q('.chw'), cgv: q('.cgv'), cgb: q('.chg i'),
  };
  let bannerT = 0, bannerMax = 1, msgMax = 1;
  // fixer 2: cam=wide is the pass-through check view: no ring or lock text over the forming beast
  const wideCam = ctx.flags.get('cam') === 'wide';
  /** HUD panel rectangles (px, root frame) markers keep out of; re-read when the size changes */
  const panelRects: number[][] = [[0, 0, 0, 0], [0, 0, 0, 0]];
  let rectW = -1, rectH = -1, em = 14, rectTick = 0;
  const placed: number[] = [];
  const rowEls = UNIT_ORDER.map((id) => {
    const r = root.querySelector(`.row[data-id="${id}"]`) as HTMLElement;
    return { r, bar: r.querySelector('.bar i') as HTMLElement, cd: r.querySelector('.cd') as HTMLElement, n: r.querySelector('.n') as HTMLElement, w: r.querySelector('.w') as HTMLElement, wc: 'MOVING' };
  });
  // key prompt slots (built once, text/classes changed only when they differ)
  const keyEls: { box: HTMLElement; kbd: HTMLElement; txt: HTMLElement; fill: HTMLElement }[] = [];
  for (let i = 0; i < (TEEN ? 5 : 8); i++) { // R22 (mil): a standing form shows its brawl buttons too (8 slots)
    const box = document.createElement('div'); box.className = 'key panel';
    const kbd = document.createElement('kbd'); const txt = document.createElement('span'); const fill = document.createElement('div'); fill.className = 'fill';
    box.append(kbd, txt, fill); el.keys.appendChild(box); keyEls.push({ box, kbd, txt, fill });
  }
  // chimera owner 29 Nov (R9): CHIMERA's weapon row, always shown as CHIMERA: picked tool, ready / cooling, ammo
  if (!document.getElementById('hud-wrow-css')) {
    const st = document.createElement('style'); st.id = 'hud-wrow-css';
    st.textContent = `#hud .wrow{position:absolute;left:50%;bottom:3.4em;transform:translateX(-50%);display:none;gap:.35em}
#hud .wc{position:relative;min-width:6.6em;padding:.28em .5em .38em;background:var(--panel);border:1px solid rgba(134,172,217,.35);font-size:.74em;letter-spacing:.04em;overflow:hidden}
#hud .wc b{display:inline-block;min-width:1.2em;margin-right:.35em;text-align:center;background:rgba(134,172,217,.25);color:var(--ice);font-weight:600}
#hud .wc .wa{float:right;color:var(--dim);margin-left:.4em}
#hud .wc i{position:absolute;left:0;bottom:0;height:3px;background:var(--steel)}
#hud .wc.rd i{background:var(--ice);box-shadow:0 0 .4em rgba(200,225,255,.7)}
#hud .wc.cd{color:var(--dim)}
#hud .wc.sel{border-color:var(--ice);box-shadow:0 0 .7em rgba(200,225,255,.45);transform:translateY(-.35em)}
#hud .wc.sel b{background:var(--ice);color:#0b1220}
#hud .wc.on{border-color:#cfc4ff;box-shadow:0 0 .8em rgba(190,170,255,.6)}
#hud .wc.fl{background:rgba(200,225,255,.22)}`;
    document.head.appendChild(st);
  }
  // R16 (cutscene owner): while a transformation cutscene plays the HUD hides except a small skip prompt and the name card
  if (!document.getElementById('hud-cut-css')) {
    const st = document.createElement('style'); st.id = 'hud-cut-css';
    st.textContent = `#hud.cut > *:not(.name):not(.skipc):not(.pause){display:none !important}
#hud .skipc{position:absolute;right:1.4em;bottom:1.2em;display:none;font-size:.78em;letter-spacing:.12em;color:var(--dim);opacity:.85}
#hud .skipc kbd{margin-right:.5em}
#hud.cut .skipc{display:block}`;
    document.head.appendChild(st);
  }
  const wcells = CHIMERA_ROW.map((S, i) => {
    const c = document.createElement('div'); c.className = 'wc';
    const b = document.createElement('b'); b.textContent = String(i + 1);
    const l = document.createElement('span'); l.textContent = S.label;
    const a = document.createElement('span'); a.className = 'wa';
    const f = document.createElement('i');
    c.append(b, l, a, f); el.wrow.appendChild(c);
    return { c, a, f };
  });
  // R21 (cast=mil): TITAN's blaster row (miltitan/hud.ts)
  const mtHud = TEEN ? null : createMtHud(root);
  // world markers: a small pool
  const MK = 8;
  const marks: HTMLElement[] = [];
  for (let i = 0; i < MK; i++) {
    const m = document.createElement('div'); m.className = 'mk'; m.innerHTML = '<span></span><div class="d"></div>';
    el.mks.appendChild(m); marks.push(m);
  }
  const cache = new Map<object, string>();
  const txt = (e: HTMLElement, s: string): void => { if (cache.get(e) !== s) { cache.set(e, s); e.textContent = s; } };
  const sty = (e: HTMLElement, k: string, v: string): void => { const st = e.style as unknown as Record<string, string>; if (st[k] !== v) st[k] = v; };
  const cls = (e: HTMLElement, c: string, on: boolean): void => { if (e.classList.contains(c) !== on) e.classList.toggle(c, on); };
  const show = (e: HTMLElement, on: boolean, disp = 'block'): void => sty(e, 'display', on ? disp : 'none');
  const pct = (x: number): string => `${Math.round(Math.max(0, Math.min(1, x)) * 1000) / 10}%`;

  let msgT = 0, nameT = 0, cardBad = false, dev: 'keys' | 'pad' = 'keys', startLoad = false;
  const K = (a: Parameters<typeof keyName>[0]): string => keyName(a, dev);
  const v = new THREE.Vector3();
  ctx.events.on('phase', (e) => { if (e.phase === 'chimera' && e.prev === 'build') { nameT = RULES.nameCard; nameLen = RULES.nameCard; txt(el.nameH, 'CHIMERA'); txt(el.nameP, 'five machines, one beast'); } });
  let nameLen: number = RULES.nameCard;
  // R7: damage numbers on the Ridgeback in the dealing machine's colour (never orange); rapid hits from one machine add
  // into its latest number
  const DN_COL: Record<string, string> = { KITSUNE: '#5a8cff', BEHEMOTH: '#e03a4e', LADON: '#3fd497', PHOENIX: '#ffd640', ASPIDOCHELONE: '#a585ff', CHIMERA: '#e8f0fa' };
  const DN = 16;
  const dns = Array.from({ length: DN }, () => {
    const e2 = document.createElement('div'); e2.className = 'dn'; root.appendChild(e2);
    return { el: e2, on: false, at: new THREE.Vector3(), age: 0, amt: 0, shown: -1, owner: '', shut: false };
  });
  function damageNumber(at: THREE.Vector3, amount: number, from: string): void {
    const shut = from.endsWith(':shut');
    let owner = from;
    if (shut) { for (const k in DN_COL) if (from.startsWith(k)) owner = k; }
    let d = dns[0];
    for (const x of dns) if (x.on && x.owner === owner && x.shut === shut && x.age < 0.35) { x.amt += amount; x.at.lerp(at, 0.3); return; }
    for (const x of dns) { if (!x.on) { d = x; break; } if (x.age > d.age) d = x; }
    d.on = true; d.at.copy(at); d.age = 0; d.amt = amount; d.owner = owner; d.shut = shut; d.shown = -1;
    d.el.className = shut ? 'dn sh' : 'dn';
    d.el.style.color = DN_COL[owner] ?? '#e8f0fa';
  }
  function updateNumbers(dt: number): void {
    const W = root.clientWidth, H = root.clientHeight;
    for (const d of dns) {
      if (!d.on) continue;
      d.age += dt;
      if (d.age > 0.75) { d.on = false; sty(d.el, 'display', 'none'); continue; }
      v.copy(d.at); v.y += 2 + d.age * 4;
      v.project(ctx.camera);
      if (v.z > 1) { sty(d.el, 'display', 'none'); continue; }
      const n = Math.max(1, Math.round(d.amt));
      if (n !== d.shown) { d.shown = n; d.el.textContent = String(n); }
      sty(d.el, 'display', 'block');
      sty(d.el, 'transform', `translate(${((v.x * 0.5 + 0.5) * W).toFixed(0)}px, ${((-v.y * 0.5 + 0.5) * H).toFixed(0)}px) translate(-50%, -100%)`);
      sty(d.el, 'opacity', (d.age < 0.5 ? 1 : 1 - (d.age - 0.5) / 0.25).toFixed(2));
    }
  }

  function marker(i: number, kind: string, label: string, x: number, y: number, z: number): number {
    if (i >= MK) return i;
    const m = marks[i];
    v.set(x, y, z).project(ctx.camera);
    const behind = v.z > 1;
    let sx = v.x, sy = v.y;
    if (behind) { sx = -sx; sy = -sy; }
    const off = behind || Math.abs(sx) > 0.94 || Math.abs(sy) > 0.9;
    if (off) {
      const k = Math.max(Math.abs(sx) / 0.92, Math.abs(sy) / 0.86, 1e-3);
      sx /= k; sy /= k;
      if (behind && Math.abs(sx) < 0.92 && Math.abs(sy) < 0.86) sy = -0.86;
    }
    const W = root.clientWidth, H = root.clientHeight;
    let px = (sx * 0.5 + 0.5) * W, py = (-sy * 0.5 + 0.5) * H;
    // fixer 2: a marker (drawn above its point, about 7 em wide and 2.4 em tall) never sits under a HUD panel: it is
    // pushed just below the panel; and markers that would stack are spread down the screen
    for (let pass = 0; pass < 2; pass++) {
      for (const r of panelRects) {
        if (r[2] <= r[0]) continue;
        if (px + 3.5 * em > r[0] && px - 3.5 * em < r[2] && py > r[1] && py - 2.4 * em < r[3]) py = r[3] + 2.6 * em;
      }
      for (let j = 0; j < placed.length; j += 2) {
        if (Math.abs(placed[j] - px) < 6 * em && Math.abs(placed[j + 1] - py) < 2.2 * em) py = placed[j + 1] + 2.4 * em;
      }
    }
    py = Math.min(py, H - 0.5 * em);
    placed.push(px, py);
    sty(m, 'display', 'block');
    sty(m, 'transform', `translate(${px.toFixed(0)}px, ${py.toFixed(0)}px) translate(-50%, -100%)`);
    m.className = `mk ${kind}${off ? ' ar' : ''}`;
    if (off) m.style.setProperty('--r', `${(Math.atan2(sx, sy) * 180 / Math.PI).toFixed(0)}deg`);
    txt(m.firstChild as HTMLElement, label);
    return i + 1;
  }

  function keySlot(i: number, key: string, label: string, cd: number, max: number, hot = false): void {
    const k = keyEls[i];
    show(k.box, true, 'flex');
    txt(k.kbd, key); txt(k.txt, label);
    cls(k.kbd, 'pad', dev === 'pad');
    cls(k.box, 'cd', cd > 0.05);
    cls(k.box, 'hot', hot);
    sty(k.fill, 'width', max > 0 && cd > 0 ? pct(1 - cd / max) : '0%');
  }

  return {
    update(dt) {
      const s = ctx.game.state, phase = s.phase, units = ctx.machines.units;
      dev = ctx.controls ? ctx.controls.device : 'keys';
      const playing = phase !== 'start';
      // R16: the cutscene look (everything but the skip prompt and the name card hidden)
      cls(root, 'cut', INFO.cut.on);
      if (INFO.cut.on) txt(el.skipK, dev === 'pad' ? 'A' : 'SPACE');
      show(el.start, phase === 'start', 'flex');
      // R22 (mil): the start card waits for the models ("Loading..." instead of "Press Enter to deploy")
      if (!TEEN && phase === 'start' && INFO.loading !== startLoad) {
        startLoad = INFO.loading;
        const go = el.start.querySelector('.go');
        if (go) go.textContent = startLoad ? 'Loading...' : 'Press Enter to deploy';
      }
      show(el.pause, s.paused && playing, 'flex');
      const vehicles = phase === 'approach' || phase === 'fight' || phase === 'call';
      // squad
      show(el.squad, vehicles);
      if (vehicles) UNIT_ORDER.forEach((id, i) => {
        const u = units[id], r = rowEls[i];
        cls(r.r, 'on', s.active === id);
        cls(r.r, 'down', u.disabled);
        cls(r.r, 'low', !u.disabled && u.hp < 35);
        sty(r.bar, 'width', pct(u.hp / u.maxHp));
        txt(r.n, NAMES[id]);
        const w = INFO.squadWord[id] ?? 'MOVING';
        if (w !== r.wc) { r.w.classList.remove(r.wc); r.w.classList.add(w); r.wc = w; r.w.textContent = w; }
        cls(r.r, 'fl', INFO.squadFlash[id] > 0.12);
        const p = u.specialMax > 0 ? 1 - u.specialCd / u.specialMax : 1;
        cls(r.cd, 'rd', u.specialCd <= 0);
        r.cd.style.setProperty('--p', `${Math.round(p * 360)}deg`);
      });
      // objective
      show(el.obj, playing); show(el.hint, playing);
      txt(el.obj, INFO.objective); txt(el.hint, INFO.hint);
      // ember panel
      const e = ctx.ember;
      const H = s.horde, nLive = H ? H.alive : 1;
      // horde: the panel follows the focus; hidden while no Ember is up (the breather)
      show(el.emb, playing && phase !== 'win' && (e.spawned !== false || e.state !== 'dead' || nLive > 0));
      txt(el.enm, nLive > 1 || (H && H.wave > 1) ? `Ridgeback ${(e.slot ?? 0) + 1}` : 'Ridgeback');
      txt(el.tg, nLive > 1 ? `${K('tnext')}: next` : '');
      txt(el.es, STATE_TXT[e.state] ?? e.state);
      sty(el.heat, 'width', pct(e.heat / 100));
      const open = e.coreOpen > 0;
      cls(el.core, 'open', open);
      txt(el.cv, open ? `OPEN ${e.coreOpen.toFixed(1)} s` : e.state === 'dead' ? 'CRACKED' : 'SHUT');
      txt(el.tell, e.state === 'tell' ? `SURFACING ${INFO.tellLeft.toFixed(1)} s` : e.state === 'slam' ? 'RIDGE SLAM INCOMING' : (e.toppled ?? 0) > 0 ? `TOPPLED ${(e.toppled ?? 0).toFixed(1)} s` : (e.staggered ?? 0) > 0 ? 'STAGGERED' : '');
      // R8 core health; R12 footing while a hook holds; the cable tension meter
      // horde owner (A1): the focus Ember's own core health and maximum
      const cm = Math.max(1, e.coreMax ?? INFO.coreMax), ch = Math.max(0, Math.min(cm, e.coreHp ?? INFO.coreHp));
      txt(el.chv, `${Math.ceil(ch)} / ${Math.round(cm)}`);
      sty(el.chbi, 'width', pct(ch / cm));
      cls(el.chb, 'open', open || (e.toppled ?? 0) > 0);
      const T = INFO.tow, hooked = T.on && (phase === 'fight' || phase === 'approach' || phase === 'call');
      show(el.ftw, hooked);
      show(el.tow, hooked);
      if (hooked) {
        sty(el.ftbi, 'width', pct(T.footing)); cls(el.ftb, 'low', T.footing < 0.3);
        txt(el.ftv, `${Math.round(T.footing * 100)}%`);
        sty(el.tbi, 'left', pct(Math.min(1, T.tension / 1.4)));
        const word = T.tension > 1 ? 'TOO HIGH' : T.tension < 0.22 ? 'SLACK' : T.braced ? 'TAUT, BRACED' : 'TAUT';
        txt(el.tv, word); cls(el.tow, 'bad', T.tension > 1 || T.tension < 0.22);
      }
      // LINK and trench
      show(el.link, vehicles);
      txt(el.lv, `${Math.floor(s.link * 100)}%`);
      sty(el.lbar, 'width', pct(s.link));
      for (let i = 0; i < 4; i++) cls(el.pips[i], 'd', ctx.level.trench[i]?.done ?? false);
      // build panel (R3)
      const building = phase === 'build';
      const chim = phase === 'chimera' || phase === 'strike';
      show(el.bld, building || chim);
      // R21 (cast=mil): as TITAN the panel shows its armour, fuel and link charge
      const mtOn = !TEEN && chim && MT_INFO.on;
      if (mtOn) {
        txt(el.iv, `${MT_INFO.hp} / ${MT_INFO.max}`); sty(el.ibar, 'width', pct(MT_INFO.hp / MT_INFO.max));
        txt(el.bl, 'Fuel'); txt(el.bv, `${Math.round(MT_INFO.fuel * 100)}%`); sty(el.bbar, 'width', pct(MT_INFO.fuel));
        txt(el.bld.firstChild as HTMLElement, 'TITAN');
        show(el.chw, true); txt(el.cgv, `${Math.ceil(MT_INFO.charge * 100)}%`); sty(el.cgb, 'width', pct(MT_INFO.charge));
      } else if (building || chim) {
        const integ = building ? INFO.buildIntegrity : ctx.chimera.integrity;
        txt(el.iv, `${Math.ceil(integ)} / 300`);
        sty(el.ibar, 'width', pct(integ / 300));
        // R16 (TEEN): no tap rings, so no lock score: the row shows the kills instead
        txt(el.bl, building ? 'Build' : TEEN ? 'Kills' : 'Locks');
        txt(el.bv, building ? `${Math.floor(s.combine.progress * 100)}%` : TEEN ? String(H ? H.kills : 0) : `Perfect ${s.combine.perfects}`);
        sty(el.bbar, 'width', building ? pct(s.combine.progress) : '100%');
        txt(el.bld.firstChild as HTMLElement, building ? 'CHIMERA forming' : 'CHIMERA');
        // horde: the link charge drains while CHIMERA holds; at 0 it splits back into the five
        show(el.chw, chim);
        if (chim) { const c = H ? H.charge : 0; txt(el.cgv, `${Math.ceil(c * 100)}%`); sty(el.cgb, 'width', pct(c)); }
      }
      // keys
      let n = 0;
      if (vehicles && phase !== 'call') {
        const u = units[s.active], fireOn = ctx.controls ? ctx.controls.down('fire') : ctx.input.down('j');
        // R13: the standing form's own attacks (alternate fire, melee with its cooldown) and the form key
        const F = INFO.forms[s.active], st = !!F && F.k > 0;
        const M = MELEE[s.active];
        const BR = INFO.brawl;
        if (st && !TEEN) {
          // R22 / R23 (mil): the brawl buttons say this machine's own moves; the main button says what a press does now
          // (fists in reach: the light chain with its step; out of reach: the gun)
          const fists = BR.mode === 'fists';
          keySlot(n++, K('fire'), fists ? (BR.kind === 'light' ? `${BR.btn.light} ${BR.step}/3` : BR.btn.light) : M.alt.kind === 'lance' ? 'out of reach: lance (hold)' : `out of reach: ${M.alt.label}`, 0, 0, fists ? BR.kind === 'light' : fireOn);
          keySlot(n++, K('special'), BR.btn.heavy, 0, 0, BR.kind === 'heavy');
          keySlot(n++, K('grab'), BR.btn.sig, BR.sigCd, BR.sigMax, BR.kind === 'sig');
          keySlot(n++, K('brace'), BR.btn.block, 0, 0, BR.block);
          keySlot(n++, K('dash'), `dash (+${K('fire')} ${BR.btn.dash})`, INFO.mob.dashCd, 0.9, BR.kind === 'dash');
          keySlot(n++, K('camera'), FP.want ? 'over shoulder' : 'first person', 0, 0, FP.k > 0.5);
          keySlot(n++, K('form'), 'vehicle', 0, 0);
          keySlot(n++, K('switch'), 'switch', 0, 0);
        } else {
        keySlot(n++, K('fire'), st ? M.alt.kind === 'lance' ? 'lance: hold, release' : M.alt.label : KEY_NAMES[s.active].j, 0, 0, fireOn);
        if (st) keySlot(n++, K('special'), F.melee >= 0 ? 'MELEE' : M.label, F.melee >= 0 ? 0 : F.cd, M.cd + M.dur, F.melee >= 0);
        else keySlot(n++, K('special'), KEY_NAMES[s.active].k, u.specialCd, u.specialMax);
        keySlot(n++, K('form'), st ? 'vehicle' : 'stand up', 0, 0);
        // R19 (cast=mil): standing, the dash takes the hop's slot (Space / A with a direction dashes too)
        if (st && !TEEN) keySlot(n++, K('dash'), 'dash', INFO.mob.dashCd, 0.9);
        else keySlot(n++, K('hop'), s.active === 'PHOENIX' && !st ? 'climb' : 'hop', 0, 0);
        keySlot(n++, K('switch'), 'switch', 0, 0);
        }
      } else if (building) {
        keySlot(n++, K('fire'), 'hold: cover fire', 0, 0, INFO.covering);
        keySlot(n++, K('special'), INFO.guardT > 0 ? `shell guard ON ${INFO.guardT.toFixed(1)}` : INFO.guardCd > 0 ? `shell guard ${INFO.guardCd.toFixed(1)} s` : 'shell guard', INFO.guardT > 0 ? 0 : INFO.guardCd, INFO.guardMax, INFO.guardT > 0);
        keySlot(n++, K('hop'), 'lock tap', 0, 0);
        keySlot(n++, K('skip'), 'skip', 0, 0, INFO.skipHold > 0);
        sty(keyEls[n - 1].fill, 'width', pct(INFO.skipHold)); // fixer 2: the hold shows as a filling bar
      } else if (phase === 'chimera' && mtOn) {
        // R21 (cast=mil): TITAN's buttons say what a press does now (game/miltitan.ts fills MT_INFO.slots)
        for (const S of MT_INFO.slots) if (n < keyEls.length) keySlot(n++, K(S.a), S.label, S.cd, S.max, S.hot);
      } else if (phase === 'chimera') {
        const C = INFO.chim, ti = 4, gi = 5;
        if (C.hold) {
          keySlot(n++, K('grab'), `wrench ${C.wrench}/${C.wrenchNeed}`, 0, 0, C.ring >= C.ringLo && C.ring <= C.ringHi);
          keySlot(n++, K('special'), 'slam', C.slamCd, GRAPPLE.slamCd);
          keySlot(n++, K('hop'), 'let go', 0, 0);
        } else {
          const sp = C.sel === ti ? gi : ti;
          keySlot(n++, K('special'), CHIMERA_ROW[sp].label.toLowerCase(), C.cd[sp], C.max[sp], C.on[sp] > 0);
          // R20 (cast=mil): the melee button says what a press does now: claws (with the combo), the line, the whip
          const ML = C.mel;
          const mlab = ML.mode === 'claw' ? (ML.combo >= 2 ? `CLAWS x${ML.combo}` : 'claws (mash)') : ML.mode === 'line' ? `grapple line ${Math.round(ML.lineD)} m` : 'tail whip';
          keySlot(n++, K('grab'), mlab, ML.mode === 'line' ? 0 : ML.mode === 'whip' ? ML.whipCd : 0, ML.mode === 'whip' ? CHIM_MELEE.whipCd : 0, ML.mode === 'claw' && ML.combo >= 2);
          keySlot(n++, K('brace'), 'brace', 0, 0, ctx.chimera.bracing);
          sty(keyEls[n - 1].fill, 'width', pct(C.brace));
          keySlot(n++, K('dash'), 'pounce', ML.pounceCd, CHIM_MELEE.pounceCd);
        }
        keySlot(n++, K('call'), 'strike', 0, 0, s.prompt === 'ENTER: BREAKER STRIKE');
        // R16 third stage: the Grand Titan call shows only when its model is present
        if (INFO.titan.present && !INFO.titan.on && n < keyEls.length) keySlot(n++, K('form'), 'GRAND TITAN', 0, 0, false);
        // R21 (cast=mil): the TITAN meter on the call key (V / L3)
        if (!TEEN && MT_INFO.present && n < keyEls.length) keySlot(n++, K('form'), MT_INFO.meter >= 1 ? 'TITAN READY' : `TITAN ${Math.floor(MT_INFO.meter * 100)}%`, MT_INFO.meter >= 1 ? 0 : 1 - MT_INFO.meter, 1, MT_INFO.meter >= 1);
      }
      // the weapon row (R9)
      const chimRow = phase === 'chimera' || phase === 'strike';
      show(el.wrow, chimRow && !mtOn, 'flex');
      mtHud?.update(mtOn);
      if (chimRow && !mtOn) {
        const C = INFO.chim;
        for (let i = 0; i < wcells.length; i++) {
          const w = wcells[i], S = CHIMERA_ROW[i];
          const cool = C.cd[i] > 0.05 && !(S.ammo > 0 && C.ammo[i] > 0 && C.cd[i] <= S.gap + 0.01);
          cls(w.c, 'sel', C.sel === i); cls(w.c, 'cd', cool); cls(w.c, 'rd', !cool); cls(w.c, 'on', C.on[i] > 0); cls(w.c, 'fl', C.flash[i] > 0);
          sty(w.f, 'width', pct(C.on[i] > 0 ? C.on[i] / Math.max(0.1, S.on) : cool ? 1 - C.cd[i] / Math.max(0.1, C.max[i]) : 1));
          txt(w.a, S.ammo > 0 ? (C.ammo[i] > 0 ? String(C.ammo[i]) : 'RELOAD') : C.on[i] > 0 ? 'ON' : cool ? `${Math.ceil(C.cd[i])} s` : '');
        }
      }
      for (let i = n; i < keyEls.length; i++) show(keyEls[i].box, false);
      // prompt line (the old one-liner, kept for the bot and tests), call and strike banners
      const callReady = s.prompt === 'Enter: call CHIMERA';
      show(el.call, callReady);
      txt(el.callK, dev === 'pad' ? 'HOLD Y' : 'ENTER'); txt(el.strikeK, dev === 'pad' ? 'Y' : 'ENTER');
      show(el.strike, s.prompt === 'ENTER: BREAKER STRIKE');
      txt(el.prompt, ''); // fixer 2: the call line said the same as the hint above
      // tap ring (R3 d): closes onto the lock
      const nt = ctx.combine.nextTap;
      const ringOn = building && !wideCam && nt > 0 && nt < 1.0;
      show(el.ring, ringOn);
      if (ringOn) sty(el.ringO, 'transform', `scale(${(0.37 + nt * 1.6).toFixed(3)})`);
      const ta = INFO.tapAge;
      sty(el.tapres, 'opacity', building && !wideCam && ta < 0.7 ? (1 - ta / 0.7).toFixed(2) : '0');
      cls(el.keys, 'kb', building);
      txt(el.tapres, INFO.tapResult > 0 ? 'PERFECT LOCK  x2 FIRE' : 'LOCK');
      // markers
      let m = 0;
      placed.length = 0;
      // panels are hidden in some phases, so the rectangles are re-read twice a second as well as on a resize
      if (root.clientWidth !== rectW || root.clientHeight !== rectH || ++rectTick >= 30) {
        rectTick = 0;
        rectW = root.clientWidth; rectH = root.clientHeight;
        em = parseFloat(getComputedStyle(root).fontSize) || 14;
        const rb = root.getBoundingClientRect();
        [el.squad, el.emb].forEach((pe, i) => { const r = pe.getBoundingClientRect(); const R4 = panelRects[i]; R4[0] = r.left - rb.left; R4[1] = r.top - rb.top; R4[2] = r.right - rb.left; R4[3] = r.bottom - rb.top; });
      }
      if (phase === 'fight' || phase === 'approach') {
        const kit = units.KITSUNE;
        // horde: one marker per live Ember (the focus first); Kitsune shows where each will surface
        for (let k = 0; k < (ctx.embers?.length ?? 1); k++) {
          const x = k === 0 ? e : ctx.embers![(k + (e.slot ?? 0)) % ctx.embers!.length];
          if (k > 0 && x === e) continue;
          if (x.spawned === false || x.state === 'dead') continue;
          const lbl = nLive > 1 ? ` ${(x.slot ?? 0) + 1}` : '';
          if ((x.state === 'burrow' || x.state === 'tell') && !kit.disabled && kit.inVehicle) m = marker(m, 'surf', x.state === 'tell' ? `SURFACING${lbl}` : `WILL SURFACE${lbl}`, x.target.x, ctx.level.groundY(x.target.x, x.target.z) + 1, x.target.z);
          if (x.exposed) m = marker(m, x === e ? 'emb' : 'emb o2', x === e && nLive > 1 ? `TARGET${lbl}` : `RIDGEBACK${lbl}`, x.pos.x, x.root.position.y + 17, x.pos.z);
        }
        // integrator: no dig markers on the approach (four labels stacked on the deck marker read as clutter)
        if (phase === 'fight' && ctx.level.trenchDone < 4) for (const t of ctx.level.trench) if (!t.done) m = marker(m, 'dig', `DIG ${t.side} ${Math.floor(t.progress * 100)}%`, t.pos.x, t.pos.y + 3, t.pos.z);
        if (callReady || phase === 'approach') m = marker(m, 'deck', 'DECK', 0, 2, 0);
        // chimera owner: the Scuttler pack nearest the player gets a marker (they are small at range)
        const sw = ctx.swarm;
        if (sw && sw.alive > 0 && sw.nearest(units[s.active].root.position, 400, v)) m = marker(m, 'emb o2', `SCUTTLERS ${sw.alive}`, v.x, v.y + 6, v.z);
      } else if (building && e.state !== 'dead') {
        if (e.exposed || e.state === 'tell') m = marker(m, 'emb', e.state === 'tell' ? 'ATTACK' : 'RIDGEBACK', e.exposed ? e.pos.x : e.target.x, (e.exposed ? e.root.position.y + 17 : 2), e.exposed ? e.pos.z : e.target.z);
      } else if (phase === 'chimera') {
        for (const x of ctx.embers ?? [e]) {
          if (x.spawned === false || x.state === 'dead') continue;
          if (x.exposed) m = marker(m, 'emb', x.coreOpen > 0 ? 'CORE OPEN' : 'RIDGEBACK', x.pos.x, x.root.position.y + 17, x.pos.z);
          else if (x.state === 'tell' || x.state === 'burrow') m = marker(m, 'surf', 'BELOW', x.target.x, 1, x.target.z);
        }
      }
      for (let i = m; i < MK; i++) sty(marks[i], 'display', 'none');
      // damage vignette
      const h = INFO.hurtAge < 0.8 ? (1 - INFO.hurtAge / 0.8) * Math.min(1, 0.35 + INFO.hurtAmount / 30) : 0;
      const lowHp = vehicles && units[s.active].hp < 30 && !units[s.active].disabled ? 0.25 : 0;
      sty(el.vig, 'opacity', Math.max(h, lowHp).toFixed(2));
      // message and name card
      // A3: one teaching line at a time, small under the objective line, fading out over its last second
      msgT -= dt;
      if (msgT <= 0) txt(el.msg, '');
      sty(el.msg, 'opacity', msgT > 0 ? Math.min(1, msgT / Math.min(1, msgMax * 0.4), (msgMax - msgT) / 0.15 + 0.2).toFixed(2) : '0');
      bannerT = Math.max(0, bannerT - dt);
      const ba = bannerT > 0 ? Math.min(1, (bannerMax - bannerT) / 0.25, bannerT / 0.6) : 0;
      show(el.banner, ba > 0); sty(el.banner, 'opacity', ba.toFixed(2));
      nameT = Math.max(0, nameT - dt);
      const na = nameT > 0 ? Math.min(1, (nameLen - nameT) / 0.25, nameT / 0.5) : 0;
      sty(el.name, 'opacity', na.toFixed(2));
      show(el.name, na > 0); // fixer 2: a hidden name card no longer sits in the page text
      cls(el.card, 'bad', cardBad);
      if (kid) kid.update(dt); else updateNumbers(dt);
    },
    damageNumber(at, amount, from) { if (kid) kid.pop(at, amount, from); else damageNumber(at, amount, from); },
    tip(text, action, seconds = 3.6) { kid?.tip(text, action, seconds); },
    late(dt: number) { sights.draw(dt); },
    message(text, seconds = 2) { txt(el.msg, text); msgT = Math.min(seconds, 4); msgMax = msgT; },
    banner(title, sub, seconds) { txt(el.bh, title); txt(el.bp, sub); bannerT = seconds; bannerMax = seconds; },
    nameCard(title, sub, seconds) { txt(el.nameH, title); txt(el.nameP, sub); nameT = seconds; nameLen = seconds; },
    card(title, lines = []) {
      if (!title) { el.card.style.display = 'none'; el.card.textContent = ''; return; }
      cardBad = title === 'The line broke';
      nameT = 0; // fixer 2: no CHIMERA name card ghosting behind a card
      el.card.style.display = 'block';
      el.card.innerHTML = '';
      const h = document.createElement('h1'); h.textContent = title; el.card.appendChild(h);
      for (const l of lines) {
        const p = document.createElement('p'); p.textContent = l; el.card.appendChild(p);
        // R17 (TEEN): "TRY AGAIN" is one big button with its glyph
        if (kid && (l === 'TRY AGAIN' || l === 'PLAY AGAIN')) { p.className = 'kgo'; p.innerHTML = `${l} ${glyph('call', dev === 'pad')}`; }
      }
    },
    reset() { txt(el.msg, ''); msgT = 0; nameT = 0; bannerT = 0; el.card.style.display = 'none'; kid?.reset(); },
  };
}

function controls(): string {
  const head = '<b>action</b><b>keys + mouse</b><b>gamepad</b>';
  return head + LAYOUT.map(([a, k, p]) => `<span>${a}</span><kbd>${k}</kbd><kbd class="pad">${p}</kbd>`).join('');
}
