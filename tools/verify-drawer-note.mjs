import path from 'node:path';
import { startServer } from './serve.mjs';
const root = path.resolve(process.cwd(), '..');
let playwright;
try { playwright = await import('playwright'); } catch { playwright = await import('playwright-core'); }
const { chromium } = playwright;
const { server, port } = await startServer(root);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.route('**/*', (r) => {
  const u = r.request().url();
  if (u.startsWith(base) || u.startsWith('data:') || u.startsWith('blob:')) return r.continue();
  return r.abort();
});
await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
await page.fill('#welcome-name', 'Drawer');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.evaluate(async () => {
  await PH.storage.writeFile('Poly Notes/mine/Alpha.md', '---\ntitle: Alpha\n---\n\nHello.\n');
});
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-tree', { timeout: 60000 });
await page.waitForTimeout(700);
await page.click('[data-notes="toggle-side"]');
await page.waitForTimeout(500);
await page.click('[data-toggle-dir="Poly Notes/mine"]');
await page.waitForTimeout(300);
await page.click('[data-open-note="Poly Notes/mine/Alpha.md"]');
await page.waitForSelector('.note-body', { timeout: 30000 });
await page.waitForTimeout(900);
const state = await page.evaluate(() => {
  const shell = document.getElementById('notes-shell');
  const body = document.querySelector('.note-body').getBoundingClientRect();
  return {
    drawerOpen: shell.classList.contains('side-open'),
    noteOnScreen: body.width > 200 && body.left >= 0,
    width: Math.round(body.width),
  };
});
console.log(JSON.stringify(state));
await page.screenshot({ path: path.join(root, 'artifacts', 'mobile-note-after-pick.png') });
const ok = state.drawerOpen === false && state.noteOnScreen;
console.log(ok ? 'DRAWER CLOSES OK' : 'FAIL');
await browser.close();
server.close();
process.exit(ok ? 0 : 1);
