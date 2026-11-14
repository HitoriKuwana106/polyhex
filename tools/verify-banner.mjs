import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
let playwright;
try { playwright = await import('playwright'); } catch { playwright = await import('playwright-core'); }
const { chromium } = playwright;
const { server, port } = await startServer(root);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await context.newPage();
await page.route('**/*', (r) => {
  const u = r.request().url();
  if (u.startsWith(base) || u.startsWith('data:') || u.startsWith('blob:')) return r.continue();
  return r.abort();
});
await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
await page.fill('#welcome-name', 'Banner');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.evaluate(() => PH.go('challenges'));
await page.waitForSelector('.challenge-banner', { timeout: 30000 });
await page.waitForTimeout(900);
async function probe(label) {
  const info = await page.evaluate(() => {
    const b = document.querySelector('.challenge-banner').getBoundingClientRect();
    const art = document.querySelector('.challenge-banner .banner-art').getBoundingClientRect();
    const copy = document.querySelector('.challenge-banner .banner-copy');
    const cr = copy.getBoundingClientRect();
    return {
      banner: { w: Math.round(b.width), h: Math.round(b.height) },
      art: { w: Math.round(art.width), h: Math.round(art.height), left: Math.round(art.left) },
      copy: { left: Math.round(cr.left), top: Math.round(cr.top), w: Math.round(cr.width), h: Math.round(cr.height), scrollH: copy.scrollHeight },
      sideBySide: art.right <= cr.left + 1,
      clips: copy.scrollHeight > Math.ceil(cr.height) + 1,
      heading: (document.querySelector('.challenge-banner h2') || {}).innerText,
    };
  });
  console.log(label, JSON.stringify(info));
  return info;
}
const mob = await probe('mobile:');
await page.screenshot({ path: path.join(root, 'artifacts', 'banner-mobile-fixed.png') });
await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(800);
const desk = await probe('desktop:');
await page.screenshot({ path: path.join(root, 'artifacts', 'banner-desktop-fixed.png') });
const bad = [];
if (!desk.sideBySide) bad.push('desktop art and copy are not side by side');
if (desk.clips) bad.push('desktop copy is clipped');
if (mob.clips) bad.push('mobile copy is clipped');
console.log(bad.length ? 'PROBLEMS: ' + bad.join('; ') : 'BANNER OK');
await browser.close();
server.close();
process.exit(bad.length ? 1 : 0);
