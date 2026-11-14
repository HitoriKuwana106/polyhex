// Renders the Analysis 3D hologram for both body models and screenshots each.
// Usage: node verify-hologram.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });

let engine = 'playwright';
let playwright;
try { playwright = await import('playwright'); } catch { engine = 'playwright-core'; playwright = await import('playwright-core'); }
const { chromium } = playwright;

const { server, port } = await startServer(root);
const base = `http://127.0.0.1:${port}`;
console.log(`serving=${base} engine=${engine}`);

const browser = await chromium.launch({ headless: true });
console.log(`chromium=${browser.version()}`);

async function run(gender) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text().slice(0, 200)}`));
  page.on('pageerror', (e) => logs.push(`pageerror: ${String(e.message).split('\n')[0]}`));
  await page.route('**/*', (r) => {
    const url = r.request().url();
    if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return r.continue();
    return r.abort();
  });

  await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 90000 });
  await page.fill('#welcome-name', gender === 'female' ? 'Fem' : 'Masc');
  await page.click(`.gender-option[data-gender="${gender}"]`);
  await page.click('[data-create-workspace]');
  await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 90000 });

  const stored = await page.evaluate(() => (window.PH && PH.store.gender) ? PH.store.gender() : 'n/a');
  console.log(`[${gender}] stored gender=${stored}`);

  await page.click('.nav-item[data-route="analysis"]');
  await page.waitForSelector('[data-enter-3d]', { timeout: 30000 });
  await page.click('[data-enter-3d]', { noWaitAfter: true });
  await page.waitForSelector('#scene-shell canvas', { timeout: 60000 });

  // The loader hides only once the body geometry is in the scene.
  const t0 = Date.now();
  let ready = false;
  for (let i = 0; i < 120; i++) {
    ready = await page.evaluate(() => {
      const el = document.querySelector('.scene-loading');
      return !el || getComputedStyle(el).display === 'none';
    });
    if (ready) break;
    await page.waitForTimeout(500);
  }
  const ms = Date.now() - t0;
  const loaderText = await page.evaluate(() => {
    const el = document.querySelector('.scene-loading');
    return el ? (el.innerText || '').trim() : '(removed)';
  });
  await page.waitForTimeout(1200);

  const out = path.join(artifacts, `hologram-${gender}.png`);
  await page.screenshot({ path: out });
  console.log(`[${gender}] geometryReady=${ready} after=${ms}ms loader="${loaderText}" screenshot=${out}`);

  const problems = logs.filter((l) => /hologram|error|fail|FBX|MISSING/i.test(l));
  problems.slice(0, 8).forEach((l) => console.log(`   ! ${l}`));
  if (!problems.length) console.log('   (no hologram errors logged)');

  await context.close();
  return { gender, ready, ms, out, problems };
}

const want = process.argv[2];
const male = want && want !== 'male' ? null : await run('male');
const female = want && want !== 'female' ? null : await run('female');

await browser.close();
server.close();

fs.writeFileSync(path.join(__dirname, 'hologram-report.json'), JSON.stringify({ male, female }, null, 2));
console.log('DONE');
