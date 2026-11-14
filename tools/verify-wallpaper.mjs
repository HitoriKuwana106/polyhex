// Batch 6: a dark wallpaper must stay visible in light, dark and system modes.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

let engine = 'playwright';
let playwright;
try { playwright = await import('playwright'); } catch { engine = 'playwright-core'; playwright = await import('playwright-core'); }
const { chromium } = playwright;

const { server, port } = await startServer(root);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message).split('\n')[0]));
await page.route('**/*', (r) => {
  const url = r.request().url();
  if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return r.continue();
  return r.abort();
});

const checks = [];
function expect(name, actual, wanted) {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted);
  checks.push({ name, actual, wanted, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ' (wanted ' + JSON.stringify(wanted) + ')'}`);
}

await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
await page.fill('#welcome-name', 'Wall');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

// Two test wallpapers drawn on a canvas: one clearly dark, one clearly light.
await page.evaluate(() => {
  const draw = function (from, to) {
    const canvas = document.createElement('canvas');
    canvas.width = 320; canvas.height = 200;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 320, 200);
    grad.addColorStop(0, from); grad.addColorStop(1, to);
    ctx.fillStyle = grad; ctx.fillRect(0, 0, 320, 200);
    return canvas.toDataURL('image/png');
  };
  window.__darkWall = draw('#0b0a12', '#241a2e');
  window.__lightWall = draw('#f7f4ec', '#e6e2f2');
});

async function useWallpaper(which, mode) {
  await page.evaluate(async ({ which, mode }) => {
    const value = which === 'dark' ? window.__darkWall : window.__lightWall;
    PH.state.theme = PH.state.theme || {};
    PH.state.theme.wallpaper = { kind: 'image', value: value };
    PH.theme.applyMode(mode);
    PH.theme.apply(PH.state.theme.accent, PH.state.theme.wallpaper);
  }, { which, mode });
  await page.waitForTimeout(900);
}

async function probe() {
  return page.evaluate(() => {
    const before = getComputedStyle(document.body, '::before').backgroundImage;
    const alphas = (before.match(/rgba?\([^)]*\)/g) || []).map((c) => {
      const parts = c.replace(/rgba?\(|\)/g, '').split(',').map((n) => parseFloat(n));
      return parts.length === 4 ? parts[3] : 1;
    });
    return {
      tone: document.body.dataset.wallpaperTone,
      painted: /url\(/.test(document.body.style.backgroundImage),
      maxAlpha: alphas.length ? Math.max.apply(null, alphas) : 0,
      veil: before,
      mode: document.documentElement.getAttribute('data-mode'),
    };
  });
}

const results = {};
for (const mode of ['light', 'dark', 'system']) {
  await useWallpaper('dark', mode);
  results[mode] = await probe();
  console.log(`dark wallpaper / ${mode}:`, JSON.stringify(results[mode]));
  await page.screenshot({ path: path.join(root, 'artifacts', `wallpaper-dark-${mode}.png`) });
}

for (const mode of ['light', 'dark', 'system']) {
  const r = results[mode];
  expect(`[${mode}] dark wallpaper is detected as dark`, r.tone, 'dark');
  expect(`[${mode}] the image is actually painted`, r.painted, true);
  /* The old light veil was .82–.94, the dark one .74–.90; either hid the photo. */
  expect(`[${mode}] the veil no longer hides the photo`, r.maxAlpha <= 0.7, true);
}

// A light wallpaper keeps a strong veil so text stays readable.
await useWallpaper('light', 'light');
const lightWall = await probe();
console.log('light wallpaper / light:', JSON.stringify(lightWall));
expect('light wallpaper is detected as light', lightWall.tone, 'light');
expect('light wallpaper keeps a strong veil', lightWall.maxAlpha >= 0.75, true);

// Clearing the wallpaper removes both the image and the tone.
await page.evaluate(() => {
  PH.state.theme.wallpaper = null;
  PH.theme.apply(PH.state.theme.accent, null);
});
await page.waitForTimeout(400);
const cleared = await page.evaluate(() => ({
  tone: document.body.dataset.wallpaperTone || null,
  painted: /url\(/.test(document.body.style.backgroundImage),
}));
expect('clearing the wallpaper removes the image', cleared.painted, false);
expect('clearing the wallpaper removes the tone', cleared.tone, null);

if (errors.length) errors.slice(0, 8).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'BATCH 6 FAILED' : 'BATCH 6 PASSED');
process.exit(failed.length ? 1 : 0);
