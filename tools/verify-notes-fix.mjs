// Quick fix check: the tabs button carries no icon, and the note rail never
// overlaps the note (at 921px it steps aside; at 1440px it gets its own room).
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
const context = await browser.newContext({ viewport: { width: 921, height: 584 }, deviceScaleFactor: 1 });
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
await page.fill('#welcome-name', 'Fix');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

await page.evaluate(async () => {
  await PH.storage.writeFile('Poly Notes/mine/Alpha.md', '---\ntitle: Alpha\n---\n\n# Heading one\n\nSome text with [[Beta]].\n\n## Heading two\n\nMore text.\n');
  await PH.storage.writeFile('Poly Notes/mine/Beta.md', '---\ntitle: Beta\n---\n\nLinks [[Alpha]] back.\n');
});
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-tree', { timeout: 60000 });
await page.waitForTimeout(700);

// The tabs button in the bottom bar must show the count only.
const tabBtn = await page.evaluate(() => {
  const btn = document.querySelector('[data-notes="tabs"]');
  return { svgs: btn ? btn.querySelectorAll('svg').length : -1, text: btn ? btn.innerText.trim() : '', square: !!btn.querySelector('.tab-count') };
});
console.log('tabs button:', JSON.stringify(tabBtn));
expect('tabs button has no icon', tabBtn.svgs, 0);
expect('tabs button keeps the numbered square', tabBtn.square, true);

// Open a note, then force the rail open.
await page.click('[data-toggle-dir="Poly Notes/mine"]');
await page.waitForTimeout(300);
await page.click('[data-open-note="Poly Notes/mine/Alpha.md"]');
await page.waitForSelector('.note-editor', { timeout: 30000 });
await page.waitForTimeout(700);
await page.click('[data-notes="toggle-rail"]');
await page.waitForTimeout(500);

function measure() {
  return page.evaluate(() => {
    const el = document.querySelector('.note-editor');
    const editor = el.getBoundingClientRect();
    const rail = document.querySelector('.note-rail');
    const r = rail.getBoundingClientRect();
    const style = getComputedStyle(rail);
    return {
      railShown: style.display !== 'none' && r.width > 0,
      overlapX: r.width > 0 && editor.right > r.left && r.right > editor.left,
      editorRight: Math.round(editor.right),
      railLeft: Math.round(r.left),
      viewport: window.innerWidth,
      computedMax: getComputedStyle(el).maxWidth,
      editorWidth: Math.round(editor.width),
      mainRailOpen: document.querySelector('.notes-main').classList.contains('rail-open'),
      parentClass: el.parentElement.className,
    };
  });
}

const narrow = await measure();
console.log('921px:', JSON.stringify(narrow));
expect('[921] the rail does not overlap the note', narrow.overlapX, false);
await page.screenshot({ path: path.join(root, 'artifacts', 'note-rail-921.png') });

await page.setViewportSize({ width: 1440, height: 900 });
await page.waitForTimeout(700);
const wide = await measure();
console.log('1440px:', JSON.stringify(wide));
expect('[1440] the rail is available', wide.railShown, true);
expect('[1440] the rail does not overlap the note', wide.overlapX, false);
await page.screenshot({ path: path.join(root, 'artifacts', 'note-rail-1440.png') });

if (errors.length) errors.slice(0, 6).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'FIX FAILED' : 'FIX PASSED');
process.exit(failed.length ? 1 : 0);
