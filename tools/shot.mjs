// Screenshot any route of this app with Playwright + Chromium.
//
//   node shot.mjs                                  -> artifacts/shot.png at 1440x900
//   node shot.mjs --route /#/analysis --width 390 --height 844 --out analysis.png
//   node shot.mjs --full --wait 3000               -> full-page capture
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, waitForAppReady } from './serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const next = process.argv[i + 1];
  if (next === undefined || next.startsWith('--')) return true;
  return next;
}

const route = String(arg('route', '/'));
const width = Number(arg('width', 1440));
const height = Number(arg('height', 900));
const waitMs = Number(arg('wait', 1200));
const fullPage = Boolean(arg('full', false));
const outName = String(arg('out', 'shot.png'));
const out = path.isAbsolute(outName) ? outName : path.join(root, 'artifacts', outName);

let engine = 'playwright';
let playwright;
try {
  playwright = await import('playwright');
} catch {
  engine = 'playwright-core';
  playwright = await import('playwright-core');
}
const { chromium } = playwright;

const { server, port } = await startServer(root);
const base = `http://127.0.0.1:${port}`;
fs.mkdirSync(path.dirname(out), { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
const page = await context.newPage();

const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message).split('\n')[0]));
await page.route('**/*', (r) => {
  const url = r.request().url();
  if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return r.continue();
  return r.abort();
});

await page.goto(base + route, { waitUntil: 'domcontentloaded', timeout: 45000 });
try {
  await waitForAppReady(page);
} catch {
  console.log('note: app readiness signal not found (page may not be the PolyHex shell)');
}
if (waitMs) await page.waitForTimeout(waitMs);

await page.screenshot({ path: out, fullPage });
console.log(`saved ${out} (${width}x${height}${fullPage ? ', fullPage' : ''}) engine=${engine} chromium=${browser.version()} route=${route}`);
console.log(`title="${await page.title()}" pageErrors=${errors.length}`);
errors.slice(0, 5).forEach((e) => console.log(`   ! ${e}`));

await browser.close();
server.close();
