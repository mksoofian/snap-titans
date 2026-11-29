// Build a labelled contact sheet PNG from images (headless Chrome via the game's playwright-core).
// usage: node tools/contact_sheet.mjs <out.png> "<title>" <cols> <width> <img>=<label> [<img>=<label> ...]
import { chromium } from '../game/node_modules/playwright-core/index.mjs';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [out, title, cols, width, ...items] = process.argv.slice(2);
// a label ending in "|tall" makes that cell span two rows (a portrait image beside two landscape ones)
const cells = items.map(s => {
  const i = s.indexOf('='); let label = i < 0 ? '' : s.slice(i + 1);
  const tall = label.endsWith('|tall'); if (tall) label = label.slice(0, -5);
  return { src: resolve(i < 0 ? s : s.slice(0, i)), label, tall };
});
const esc = t => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}body{width:${width}px;background:#16181c;color:#eee;font:16px -apple-system,Helvetica,Arial,sans-serif;padding:24px}
h1{font-size:30px;margin:0 0 16px}.g{display:grid;grid-template-columns:repeat(${cols},1fr);gap:16px;align-items:start;grid-auto-flow:dense}
figure{background:#22252b;border-radius:10px;overflow:hidden}img{width:100%;height:auto;display:block;background:#ddd}
figcaption{padding:8px 12px;font-size:17px;font-weight:700}</style></head><body><h1>${esc(title)}</h1><div class="g">
${cells.map(c => `<figure${c.tall ? ' style="grid-row:span 2"' : ''}><img src="file://${c.src}"><figcaption>${esc(c.label)}</figcaption></figure>`).join('\n')}</div></body></html>`;
const dir = mkdtempSync(join(tmpdir(), 'contact-'));
const page = join(dir, 'sheet.html'); writeFileSync(page, html);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--allow-file-access-from-files'] });
const p = await b.newPage({ viewport: { width: +width, height: 800 } });
await p.goto('file://' + page);
await p.waitForFunction(() => [...document.images].every(i => i.complete && i.naturalWidth > 0), null, { timeout: 20000 });
await p.screenshot({ path: resolve(out), fullPage: true });
await b.close();
console.log('OK', out);
