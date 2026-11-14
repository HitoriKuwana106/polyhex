// Verify: hour carry, Create space on first open, mobile drawer open/close,
// compact Soon rows, and note text that cannot overflow.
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
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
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
await page.fill('#welcome-name', 'Mob');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

// --- hour carry -------------------------------------------------------------
const hrs = await page.evaluate(() => ({
  half: PH.util.hours(1800),        // 0.5
  six: PH.util.hours(2160),         // 0.6 -> carries to 1
  one: PH.util.hours(3600),         // 1
  oneSix: PH.util.hours(5760),      // 1.6 -> 2
  oneFive: PH.util.hours(5400),     // 1.5
  none: PH.util.hours(0),
}));
console.log('hours:', JSON.stringify(hrs));
expect('0.5 hrs stays 0.5', hrs.half, '0.5 hrs');
expect('0.6 hrs carries to 1', hrs.six, '1 hr');
expect('1 hour reads 1 hr', hrs.one, '1 hr');
expect('1.6 hrs carries to 2', hrs.oneSix, '2 hrs');
expect('1.5 hrs stays 1.5', hrs.oneFive, '1.5 hrs');
expect('nothing reads 0 hrs', hrs.none, '0 hrs');

// --- first page offers Create space, not Create note ------------------------
await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-canvas', { timeout: 60000 });
await page.waitForTimeout(900);
const empty = await page.evaluate(() => {
  const canvas = document.getElementById('notes-canvas');
  return {
    text: canvas.innerText,
    hasSpaceBtn: !!canvas.querySelector('[data-empty-space]'),
    hasNoteBtn: !!canvas.querySelector('[data-empty-new]'),
    buttonLabels: Array.from(canvas.querySelectorAll('button')).map((b) => b.innerText.trim()).filter(Boolean),
  };
});
console.log('empty state:', JSON.stringify(empty));
expect('empty notes offers Create space', empty.hasSpaceBtn, true);
expect('empty notes no longer offers New note', empty.hasNoteBtn, false);

// --- mobile explorer drawer -------------------------------------------------
await page.click('[data-notes="toggle-side"]');
await page.waitForTimeout(500);
const opened = await page.evaluate(() => {
  const shell = document.getElementById('notes-shell');
  const side = document.querySelector('.notes-side');
  const r = side.getBoundingClientRect();
  return { open: shell.classList.contains('side-open'), onScreen: r.left >= -1 && r.width > 0, closeVisible: !!document.querySelector('.side-close') && getComputedStyle(document.querySelector('.side-close')).display !== 'none' };
});
console.log('drawer opened:', JSON.stringify(opened));
expect('the menu button opens the explorer', opened.open, true);
expect('the explorer is on screen', opened.onScreen, true);
expect('the drawer has a close button', opened.closeVisible, true);
await page.screenshot({ path: path.join(root, 'artifacts', 'mobile-explorer.png') });
await page.click('.side-close');
await page.waitForTimeout(500);
expect('the close button shuts the drawer', await page.evaluate(() => document.getElementById('notes-shell').classList.contains('side-open')), false);

// --- Soon rows are the same height as live ones -----------------------------
await page.click('[data-notes="menu"]');
await page.waitForSelector('[data-menu="modules"]', { timeout: 20000 });
await page.click('[data-menu="modules"]');
await page.waitForSelector('.module-row', { timeout: 20000 });
await page.waitForTimeout(400);
const rows = await page.evaluate(() => {
  const normal = Array.from(document.querySelectorAll('.module-row:not(.soon)')).map((r) => Math.round(r.getBoundingClientRect().height));
  const soon = Array.from(document.querySelectorAll('.module-row.module-soon')).map((r) => Math.round(r.getBoundingClientRect().height));
  return { normalMax: Math.max.apply(null, normal), soonMax: Math.max.apply(null, soon), normalSample: normal[0], soonSample: soon[0] };
});
console.log('module rows:', JSON.stringify(rows));
expect('Soon rows match normal rows in height', rows.soonMax, rows.normalMax);
expect('Soon rows are not stretched', rows.soonMax <= rows.normalMax + 6, true);
await page.screenshot({ path: path.join(root, 'artifacts', 'modules-mobile.png') });
await page.keyboard.press('Escape');

// --- long text cannot overflow ---------------------------------------------
await page.evaluate(async () => {
  const long = 'supercalifragilisticexpialidocious'.repeat(12);
  await PH.storage.writeFile('Poly Notes/mine/Long.md', '---\ntitle: Long\n---\n\n' + long + '\n');
});
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-tree', { timeout: 60000 });
await page.waitForTimeout(700);
await page.click('[data-notes="toggle-side"]');
await page.waitForTimeout(400);
await page.click('[data-toggle-dir="Poly Notes/mine"]');
await page.waitForTimeout(300);
await page.click('[data-open-note="Poly Notes/mine/Long.md"]');
await page.waitForSelector('.note-body', { timeout: 30000 });
await page.waitForTimeout(600);
const overflow = await page.evaluate(() => {
  const body = document.querySelector('.note-body');
  const pageOverflow = document.documentElement.scrollWidth > window.innerWidth + 2;
  return { bodyScroll: body.scrollWidth, bodyClient: body.clientWidth, pageOverflow: pageOverflow };
});
console.log('text overflow:', JSON.stringify(overflow));
expect('long words stay inside the note', overflow.bodyScroll <= overflow.bodyClient + 1, true);
expect('the page does not scroll sideways', overflow.pageOverflow, false);

if (errors.length) errors.slice(0, 8).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'MOBILE FIXES FAILED' : 'MOBILE FIXES PASSED');
process.exit(failed.length ? 1 : 0);
