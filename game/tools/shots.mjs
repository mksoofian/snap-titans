#!/usr/bin/env node
/**
 * Snap Titans screenshot tool. Starts its own Vite server on a free port, opens a page in headless Google Chrome,
 * waits for window.__ready === true, runs one JS snippet per shot and saves PNGs. Fails (exit 1) if the page logs
 * any console error or throws. Always shuts Chrome and Vite down. At most two instances run machine-wide.
 *
 *   node tools/shots.mjs "rig-test.html?m=tremor&slot=legs" --size 960x540 \
 *     --shot veh="__rig.set({u:0,cam:'threeq'})" --shot mid="__rig.set({u:0.5})" --out captures/tremor
 *   -> captures/tremor-veh.png, captures/tremor-mid.png
 *
 * Options:
 *   --shot name=JS   repeatable. JS may be an expression or statements, may use await. Runs in page order.
 *   --size WxH       viewport (default 960x540)      --dpr N        device pixel ratio (default 1)
 *   --out PREFIX     output prefix, relative to the game folder (default captures/shot); files are PREFIX-name.png
 *   --eval JS        run once after __ready, before the first shot (repeatable)
 *   --wait MS        extra settle time after each snippet (default 0; two animation frames are always awaited)
 *   --timeout MS     max wait for __ready (default 60000)
 *   --log            also print the page's console.log/info/warn output
 *   --no-shots       just load the page, run --eval steps and report errors (a smoke test)
 *   --gl             print the WebGL renderer string
 */
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_INSTANCES = 2;
const LOCK_STALE_MS = 10 * 60 * 1000;
const LOCK_WAIT_MS = 15 * 60 * 1000;

// ---------- CLI ----------
function parseArgs(argv) {
  const o = { page: null, shots: [], evals: [], size: [960, 540], dpr: 1, out: 'captures/shot', wait: 0, timeout: 60000, log: false, noShots: false, gl: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => { if (i + 1 >= argv.length) die(`missing value after ${a}`); return argv[++i]; };
    if (a === '--shot') {
      const v = next(); const k = v.indexOf('=');
      if (k <= 0) die(`--shot needs name=JS, got: ${v}`);
      o.shots.push({ name: v.slice(0, k).replace(/[^\w.\-]/g, '_'), js: v.slice(k + 1) });
    } else if (a === '--eval') o.evals.push(next());
    else if (a === '--size') { const m = /^(\d+)x(\d+)$/.exec(next()); if (!m) die('--size WxH'); o.size = [+m[1], +m[2]]; }
    else if (a === '--dpr') o.dpr = +next();
    else if (a === '--out') o.out = next();
    else if (a === '--wait') o.wait = +next();
    else if (a === '--timeout') o.timeout = +next();
    else if (a === '--log') o.log = true;
    else if (a === '--no-shots') o.noShots = true;
    else if (a === '--gl') o.gl = true;
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]); process.exit(0); }
    else if (a.startsWith('--')) die(`unknown option ${a}`);
    else if (!o.page) o.page = a;
    else die(`unexpected argument ${a}`);
  }
  if (!o.page) die('usage: node tools/shots.mjs <page?query> [--shot name=JS]... [--size WxH] [--out prefix]');
  if (!o.shots.length && !o.noShots) o.shots.push({ name: 'page', js: 'void 0' });
  return o;
}
function die(msg) { console.error(`shots: ${msg}`); process.exit(2); }

// ---------- machine-wide lock (mkdir is atomic) ----------
const lockDir = (i) => path.join(os.tmpdir(), `snap-titans-shots.lock.${i}`);
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
function tryLock() {
  for (let i = 0; i < MAX_INSTANCES; i++) {
    const d = lockDir(i);
    try {
      fs.mkdirSync(d);
      fs.writeFileSync(path.join(d, 'owner.json'), JSON.stringify({ pid: process.pid, at: Date.now() }));
      return d;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let stale = false;
      try {
        const info = JSON.parse(fs.readFileSync(path.join(d, 'owner.json'), 'utf8'));
        stale = Date.now() - info.at > LOCK_STALE_MS || !pidAlive(info.pid);
      } catch { stale = Date.now() - fs.statSync(d).mtimeMs > 30000; } // half-written lock
      if (stale) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} i--; }
    }
  }
  return null;
}
async function acquireLock() {
  const t0 = Date.now(); let said = false;
  for (;;) {
    const d = tryLock();
    if (d) return d;
    if (!said) { console.log(`shots: ${MAX_INSTANCES} instances already running, waiting for a slot...`); said = true; }
    if (Date.now() - t0 > LOCK_WAIT_MS) die('gave up waiting for a lock slot');
    await new Promise((r) => setTimeout(r, 700));
  }
}

function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.unref(); s.on('error', rej);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
}

// ---------- main ----------
const opts = parseArgs(process.argv.slice(2));
let lock = null, server = null, browser = null, cleaned = false;
const errors = [];

async function cleanup() {
  if (cleaned) return; cleaned = true;
  try { if (browser) await browser.close(); } catch {}
  try { if (server) await server.close(); } catch {}
  try { if (lock) fs.rmSync(lock, { recursive: true, force: true }); } catch {}
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, async () => { await cleanup(); process.exit(130); });

async function run() {
  lock = await acquireLock();
  const port = await freePort();
  server = await createServer({
    root: ROOT, configFile: path.join(ROOT, 'vite.config.ts'), logLevel: 'error', clearScreen: false,
    server: { host: '127.0.0.1', port, strictPort: false, hmr: false, watch: null },
  });
  await server.listen();
  const base = (server.resolvedUrls?.local?.[0] ?? `http://127.0.0.1:${port}/`).replace(/\/$/, '');

  // Apple M1: ANGLE on Metal gives real GPU WebGL2 in new headless Chrome. Fallback is SwiftShader (slow but correct).
  browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  });
  const ctx = await browser.newContext({ viewport: { width: opts.size[0], height: opts.size[1] }, deviceScaleFactor: opts.dpr });
  const page = await ctx.newPage();
  page.on('console', (m) => {
    const t = m.type(); const loc = m.location()?.url ?? '';
    if (t === 'error') {
      if (/favicon\.ico/.test(loc) || /favicon\.ico/.test(m.text())) return;
      errors.push(`console.error: ${m.text()}${loc ? `  (${loc}:${m.location().lineNumber})` : ''}`);
      console.error(`[page error] ${m.text()}`);
    } else if (opts.log) console.log(`[page ${t}] ${m.text()}`);
  });
  page.on('pageerror', (e) => { errors.push(`pageerror: ${e.message}\n${e.stack ?? ''}`); console.error(`[page exception] ${e.message}`); });
  page.on('requestfailed', (r) => { if (!/favicon\.ico/.test(r.url())) { errors.push(`request failed: ${r.url()} ${r.failure()?.errorText ?? ''}`); } });

  const url = `${base}/${opts.page.replace(/^\//, '')}`;
  console.log(`shots: ${url}`);
  await page.goto(url, { waitUntil: 'load', timeout: opts.timeout });
  if (opts.gl) {
    const gl = await page.evaluate(() => {
      const c = document.createElement('canvas'); const g = c.getContext('webgl2');
      if (!g) return 'no webgl2';
      const e = g.getExtension('WEBGL_debug_renderer_info');
      return e ? `${g.getParameter(e.UNMASKED_VENDOR_WEBGL)} | ${g.getParameter(e.UNMASKED_RENDERER_WEBGL)}` : g.getParameter(g.RENDERER);
    });
    console.log(`shots: WebGL2 renderer: ${gl}`);
  }
  try {
    await page.waitForFunction(() => window.__ready === true, null, { timeout: opts.timeout, polling: 100 });
  } catch {
    errors.push(`timed out after ${opts.timeout} ms waiting for window.__ready === true`);
    return;
  }

  const runJs = (js) => page.evaluate(async (src) => {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    let fn; try { fn = new AsyncFunction(`return (${src}\n);`); } catch { fn = new AsyncFunction(src); }
    const r = await fn();
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    return r === undefined ? undefined : (typeof r === 'object' ? JSON.stringify(r) : String(r));
  }, js);

  for (const js of opts.evals) { const r = await runJs(js); if (r !== undefined) console.log(`shots: eval -> ${r}`); }
  if (opts.noShots) return;
  const outPrefix = path.resolve(ROOT, opts.out);
  fs.mkdirSync(path.dirname(outPrefix), { recursive: true });
  for (const s of opts.shots) {
    const t0 = Date.now();
    const r = await runJs(s.js);
    if (opts.wait > 0) await page.waitForTimeout(opts.wait);
    const file = `${outPrefix}-${s.name}.png`;
    await page.screenshot({ path: file, type: 'png' });
    console.log(`shots: ${path.relative(ROOT, file)}  (${Date.now() - t0} ms)${r !== undefined ? `  -> ${r.slice(0, 200)}` : ''}`);
  }
}

let code = 0;
try { await run(); } catch (e) { errors.push(`tool error: ${e?.stack ?? e}`); }
finally { await cleanup(); }
if (errors.length) {
  console.error(`\nshots: FAILED with ${errors.length} error(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  code = 1;
} else console.log('shots: ok');
process.exit(code);
