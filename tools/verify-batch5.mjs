// Batch 5: fonts table UI + localStorage persistence, and the rebuilt tabs modal.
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
await page.fill('#welcome-name', 'Batch');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

await page.evaluate(async () => {
  await PH.storage.writeFile('Poly Notes/mine/Alpha.md', '---\ntitle: Alpha\n---\n\nOne.\n');
  await PH.storage.writeFile('Poly Notes/mine/Beta.md', '---\ntitle: Beta\n---\n\nTwo.\n');
});
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-tree', { timeout: 60000 });
await page.waitForTimeout(800);

// --- tabs modal -------------------------------------------------------------
await page.evaluate(() => {
  PH.state.notes.tabs = ['Poly Notes/mine/Alpha.md', 'Poly Notes/mine/Beta.md'];
  PH.state.notes.openPath = 'Poly Notes/mine/Alpha.md';
  PH.store.saveNow();
});
await page.click('[data-notes="tabs"]');
await page.waitForSelector('.tab-strip', { timeout: 20000 });
await page.waitForTimeout(300);
const tabs = await page.evaluate(() => {
  const rows = Array.from(document.querySelectorAll('.tab-item'));
  return {
    count: rows.length,
    numbers: rows.map((r) => (r.querySelector('.tab-index') || {}).textContent),
    titles: rows.map((r) => (r.querySelector('.tab-title') || {}).textContent),
    /* Only the tab body counts: the close × is a control, not a tab icon. */
    icons: document.querySelectorAll('.tab-open svg').length,
    nestedButtons: document.querySelectorAll('button button').length,
    closes: document.querySelectorAll('.tab-close').length,
    active: document.querySelectorAll('.tab-item.on').length,
    actions: Array.from(document.querySelectorAll('#modal-layer .modal-actions button')).map((b) => b.innerText.trim()),
  };
});
console.log('tabs probe:', JSON.stringify(tabs));
expect('tabs list both notes', tabs.count, 2);
expect('tabs are numbered', tabs.numbers, ['1', '2']);
expect('tabs show titles', tabs.titles, ['Alpha', 'Beta']);
expect('tabs have no icons', tabs.icons, 0);
expect('tabs have no nested buttons', tabs.nestedButtons, 0);
expect('each tab has a close control', tabs.closes, 2);
expect('the open note is the active tab', tabs.active, 1);
expect('tabs offer close all', tabs.actions, ['Close all', 'Done']);
await page.screenshot({ path: path.join(root, 'artifacts', 'tabs-modal.png') });
await page.click('.tab-close');
await page.waitForTimeout(500);
expect('closing a tab reopens the list with one fewer', await page.locator('.tab-item').count(), 1);
await page.keyboard.press('Escape');

// --- fonts table ------------------------------------------------------------
await page.evaluate(() => {
  localStorage.setItem('polyhex.fonts.v1', JSON.stringify([{ name: 'TestFont', dataUrl: 'data:font/woff2;base64,AAAA' }]));
  localStorage.setItem('polyhex.font.family.v1', '');
});
await page.evaluate(() => PH.settings.openSettings());
await page.waitForSelector('#section-appearance', { timeout: 20000 });
await page.waitForTimeout(500);
const fonts = await page.evaluate(() => {
  const section = document.querySelector('#section-appearance');
  const card = section.querySelector('.notify-card');
  return {
    hasCard: !!card,
    legacyList: section.querySelectorAll('.font-list').length,
    hasInterfaceRow: /Interface font/i.test(section.innerText),
    hasPick: !!section.querySelector('.font-pick #font-file'),
    rowNames: Array.from(section.querySelectorAll('.font-row .notify-copy b')).map((b) => b.textContent),
    useButtons: Array.from(section.querySelectorAll('[data-font-use]')).map((b) => b.textContent),
    resetVisible: !!section.querySelector('[data-font-reset]'),
  };
});
console.log('fonts probe:', JSON.stringify(fonts));
expect('fonts live in a notifications-style card', fonts.hasCard, true);
expect('old ad-hoc font list is gone', fonts.legacyList, 0);
expect('interface font row is present', fonts.hasInterfaceRow, true);
expect('font file picker is present', fonts.hasPick, true);
expect('saved font appears as a table row', fonts.rowNames, ['TestFont']);
expect('saved font has a Use action', fonts.useButtons, ['Use']);
expect('reset action is present', fonts.resetVisible, true);

await page.click('[data-font-use="TestFont"]');
await page.waitForTimeout(800);
expect('using a font persists it in localStorage', await page.evaluate(() => localStorage.getItem('polyhex.font.family.v1')), 'TestFont');
expect('the font file itself is stored locally', await page.evaluate(() => (JSON.parse(localStorage.getItem('polyhex.fonts.v1') || '[]')[0] || {}).dataUrl || ''), 'data:font/woff2;base64,AAAA');

// --- mobile -----------------------------------------------------------------
await page.setViewportSize({ width: 390, height: 844 });
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.evaluate(() => PH.settings.openSettings());
await page.waitForSelector('#section-appearance', { timeout: 20000 });
await page.waitForTimeout(400);
expect('mobile settings have no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2), false);

if (errors.length) errors.slice(0, 8).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'BATCH 5 FAILED' : 'BATCH 5 PASSED');
process.exit(failed.length ? 1 : 0);
