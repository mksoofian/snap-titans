#!/usr/bin/env node
// Contact sheet of PNG stills (integrator round 3): node tools/sheet.mjs out.png COLS a.png b.png ...
// Each still at half size with its file name; one headless Chrome, closed at the end.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const [out, colsS, ...files] = process.argv.slice(2);
const cols = Number(colsS) || 3;
const imgs = files.map((f) => ({ name: path.basename(f), src: 'data:image/png;base64,' + fs.readFileSync(f).toString('base64') }));
const html = `<html><body style="margin:0;background:#141414;display:grid;grid-template-columns:repeat(${cols},480px);gap:2px">${imgs.map((i) => `<div style="position:relative;width:480px;height:270px"><img src="${i.src}" style="width:480px;height:270px"><span style="position:absolute;left:0;top:0;background:#000;color:#ff0;font:11px monospace;padding:1px 3px">${i.name}</span></div>`).join('')}</body></html>`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: cols * 482, height: Math.ceil(imgs.length / cols) * 272 } });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: out, fullPage: true });
  console.log('sheet', out);
} finally { await browser.close(); }
