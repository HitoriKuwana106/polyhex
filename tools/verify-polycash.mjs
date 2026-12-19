/* Verifies Poly Cash: entry types, cards, averages, chart, history, goals,
   settings and saving to the "poly cash" folder.
   Run with: node tools/verify-polycash.mjs */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

let engine = 'playwright';
let playwright;
try { playwright = await import('playwright'); } catch { engine = 'playwright-core'; playwright = await import('playwright-core'); }
const { chromium } = playwright;

const { server, port } = await startServer(root, 0);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message).split('\n')[0]));
page.on('console', (msg) => {
  if (msg.type() !== 'error') return;
  if (/Failed to load resource/.test(msg.text())) return;
  errors.push('console: ' + msg.text().slice(0, 200));
});
await page.route('**/*', (r) => {
  const url = r.request().url();
  if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return r.continue();
  return r.abort();
});

console.log('engine: ' + engine);
const checks = [];
function expect(name, actual, wanted) {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted);
  checks.push({ name, actual, wanted, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ' (wanted ' + JSON.stringify(wanted) + ')'}`);
}
function expectMatch(name, actual, re) {
  const ok = re.test(String(actual));
  checks.push({ name, actual, wanted: String(re), ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ' (wanted ' + re + ')'}`);
}

await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
await page.fill('#welcome-name', 'Ana');
await page.click('.gender-option[data-gender="female"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

async function go(route) {
  await page.evaluate((r) => PH.go(r), route);
  await page.waitForTimeout(500);
}
async function reload() {
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
}
const text = (sel) => page.evaluate((s) => { const el = document.querySelector(s); return el ? el.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
const waitFlush = () => page.waitForTimeout(900);

/* ------------------------------ first run -------------------------------- */
await go('cashflow');
await page.waitForSelector('.cash-page', { timeout: 20000 });
await page.waitForSelector('.modal [data-first-cur]', { timeout: 20000 }).catch(() => {});
const firstOpen = await page.evaluate(() => !!document.querySelector('.modal [data-first-cur]'));
expect('first run dialog opens', firstOpen, true);
await page.fill('#cash-first-savings', '1000');
await page.click('.modal [data-action="0"]');
await page.waitForTimeout(600);
expect('first run dialog closed', await page.evaluate(() => !!document.querySelector('.modal [data-first-cur]')), false);
expect('nav label is Poly Cash', await text('.nav-item[data-route="cashflow"]'), 'Poly Cash');
expect('hero shows empty state', await text('[data-cash-hero-total]'), '—');
expect('savings wallet has starting balance', await text('.cash-wallet[data-cash-goto="savings"] b'), '₱1,000.00');

/* ------------------------------ add expense ------------------------------- */
async function panelAdd(fields) {
  const form = '.cash-quick-panel [data-cash-form]';
  if (fields.type) await page.click(`${form} [data-f-type="${fields.type}"]`);
  if (fields.currency) await page.click(`${form} [data-f-cur="${fields.currency}"]`);
  await page.fill(`${form} [data-f="amount"]`, fields.amount);
  if (fields.name != null) {
    const nameSel = fields.type === 'asset' ? '[data-f="assetName"]' : '.cash-group:not([hidden]) [data-f="name"]';
    await page.fill(`${form} ${nameSel}`, fields.name);
  }
  if (fields.label) await page.click(`${form} [data-f-label="${fields.label}"]`);
  if (fields.assetType) await page.selectOption(`${form} [data-f="assetType"]`, fields.assetType);
  await page.click(`${form} [data-f-submit="panel"]`);
  await page.waitForTimeout(350);
}
await panelAdd({ type: 'expense', amount: '240', name: 'Grocery', label: 'Food' });
expect('hero shows today total', await text('[data-cash-hero-total]'), '₱240.00');
expect('total card', await text('[data-cash-card="total_today"] .cash-stat-value'), '₱240.00');
expect('average card', await text('[data-cash-card="avg_today"] .cash-stat-value'), '₱240.00');
expect('highest card', await text('[data-cash-card="highest_week"] .cash-stat-value'), '₱240.00');
expect('lowest card', await text('[data-cash-card="lowest_today"] .cash-stat-value'), '₱240.00');
expect('history lists starting balance and expense', await page.evaluate(() => document.querySelectorAll('.cash-row').length), 2);
expect('label breakdown shows Food', await text('.cash-label-row .cash-label-name'), 'Food');

/* USD expense uses the saved rate (56.5 offline). */
await panelAdd({ type: 'expense', amount: '10', currency: 'USD', name: 'Spotify' });
expect('USD entry converts at saved rate', await text('[data-cash-hero-total]'), '₱805.00');
const usdRow = await page.evaluate(() => {
  const row = Array.from(document.querySelectorAll('.cash-row')).find((r) => /Spotify/.test(r.textContent));
  return row ? row.querySelector('.cash-row-amt b').textContent : null;
});
expect('history keeps original currency', usdRow, '−$10.00');

/* ---------------------------- savings deposit ----------------------------- */
await panelAdd({ type: 'savings', amount: '500', name: 'Laptop fund' });
expect('savings wallet grows', await text('.cash-wallet[data-cash-goto="savings"] b'), '₱1,500.00');

/* mobile sheet + withdraw with a linked expense */
await page.setViewportSize({ width: 412, height: 880 });
await page.waitForTimeout(300);
expect('Fab is visible on a phone width', await page.evaluate(() => {
  const fab = document.querySelector('.cash-fab');
  return !!fab && getComputedStyle(fab).display !== 'none';
}), true);
await page.click('.cash-fab');
await page.waitForSelector('.modal.cash-sheet [data-cash-form]', { timeout: 10000 });
expect('sheet opens only by user choice (no outside close)', await page.evaluate(() => {
  const wrap = document.querySelector('.modal.cash-sheet').closest('.dialog-layer');
  wrap.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  return !!document.querySelector('.modal.cash-sheet');
}), true);
await page.click('.modal.cash-sheet [data-f-type="savings"]');
await page.click('.modal.cash-sheet [data-f-kind="withdraw"]');
await page.fill('.modal.cash-sheet [data-f="amount"]', '99999');
await page.click('.modal.cash-sheet [data-f-submit="close"]');
await page.waitForTimeout(250);
expectMatch('withdrawal over balance is rejected', await text('.modal.cash-sheet [data-f-err]'), /only have ₱1,500\.00 available/);
await page.fill('.modal.cash-sheet [data-f="amount"]', '300');
await page.check('.modal.cash-sheet [data-f="also"]');
await page.click('.modal.cash-sheet [data-f-submit="close"]');
await page.waitForTimeout(400);
expect('sheet closes on Add and close', await page.evaluate(() => !!document.querySelector('.modal.cash-sheet')), false);
expect('withdraw lowers savings', await text('.cash-wallet[data-cash-goto="savings"] b'), '₱1,200.00');
expect('withdraw with also-expense adds an expense', await text('[data-cash-hero-total]'), '₱1,105.00'); /* 805 + 300 */
await page.setViewportSize({ width: 1440, height: 1000 });
await page.waitForTimeout(300);

/* ------------------------------- assets ----------------------------------- */
await panelAdd({ type: 'asset', amount: '10', currency: 'USD', name: 'AAPL', assetType: 'Stock' });
await page.click('[data-cash-tab="assets"]');
await page.waitForTimeout(250);
expect('latest asset card shows name', await text('[data-cash-card="latest_asset"] .cash-stat-value'), 'AAPL');
expect('total asset placed after one placement', await text('[data-cash-card="total_placed"] .cash-stat-value'), '₱565.00');
expect('assets current value starts at deposited', await text('[data-cash-card="current_value"] .cash-stat-value'), '₱565.00');

/* adding money to the same asset makes a new placement */
await panelAdd({ type: 'asset', amount: '10', currency: 'USD', name: 'AAPL', assetType: 'Stock' });
expect('second placement raises total placed', await text('[data-cash-card="total_placed"] .cash-stat-value'), '₱1,130.00');
expect('same asset name makes one asset with two placements', await page.evaluate(() => PH.cash.data().assets.length), 1);

/* open the asset row menu from the asset list */
await page.click('.cash-asset-row');
await page.waitForSelector('.cash-menu', { timeout: 8000 });
await page.click('[data-cash-menu-act="value"]');
await page.waitForSelector('#cash-uv', { timeout: 8000 });
await page.fill('#cash-uv', '40');
await page.click('.modal [data-action="1"]');
await page.waitForTimeout(500);
expect('update value sets current value', await text('[data-cash-card="current_value"] .cash-stat-value'), '₱2,260.00'); /* 40 USD = 2260 */
expectMatch('gain shows +100%', await text('[data-cash-card="current_value"] .cash-stat-sub'), /\+100%/);

/* close position and send proceeds to savings */
await page.click('.cash-asset-row');
await page.waitForSelector('.cash-menu', { timeout: 8000 });
await page.click('[data-cash-menu-act="close"]');
await page.waitForSelector('#cash-close-to-savings', { timeout: 8000 });
await page.check('#cash-close-to-savings');
await page.click('.modal [data-action="1"]');
await page.waitForTimeout(500);
expect('closed asset sends proceeds to savings', await text('.cash-wallet[data-cash-goto="savings"] b'), '₱3,460.00'); /* 1200 + 2260 */

/* ------------------------------- chart ------------------------------------ */
expect('chart has three series paths', await page.evaluate(() => document.querySelectorAll('.cash-chart path[stroke-width="2"]').length), 3);
expect('chart has a marker on every point', await page.evaluate(() => {
  const n = document.querySelectorAll('.cash-chart .cash-hit').length;
  return n === 12 ? true : n;
}), true);
await page.click('[data-cash-tf="daily"]');
await page.waitForTimeout(250);
expect('daily chart shows seven buckets', await page.evaluate(() => document.querySelectorAll('.cash-chart .cash-hit').length), 7);
await page.click('[data-cash-mode="balance"]');
await page.waitForTimeout(250);
expect('balance mode still renders', await page.evaluate(() => document.querySelectorAll('.cash-chart path[stroke-width="2"]').length), 3);
await page.click('[data-cash-series="savings"]');
await page.waitForTimeout(250);
expect('legend hides a series', await page.evaluate(() => document.querySelectorAll('.cash-chart path[stroke-width="2"]').length), 2);
await page.click('[data-cash-series="savings"]');
await page.click('[data-cash-tf="monthly"]');
await page.click('[data-cash-mode="activity"]');
await page.waitForTimeout(250);
expect('averages row has three chips', await page.evaluate(() => document.querySelectorAll('.cash-avg').length), 3);
expectMatch('monthly average is labelled est.', await text('.cash-avgs'), /est\./);

/* ------------------------------- insights --------------------------------- */
expect('insights are rule based sentences', await page.evaluate(() => document.querySelectorAll('.cash-insight-list li').length) >= 1, true);

/* ------------------------------- history ---------------------------------- */
await page.click('[data-cash-tab="expenses"]');
await page.waitForTimeout(200);
const rowCount = await page.evaluate(() => document.querySelectorAll('.cash-row').length);
expect('history lists all entries', rowCount, 9); /* starting balance, grocery, spotify, deposit, withdraw, linked expense, 2 placements, proceeds */
/* filter chips */
await page.click('[data-cash-filter="asset"]');
await page.waitForTimeout(250);
expect('asset filter shows two placements', await page.evaluate(() => document.querySelectorAll('.cash-row').length), 2);
await page.click('[data-cash-filter="all"]');
await page.waitForTimeout(250);
await page.fill('[data-cash-search]', 'Spotify');
await page.waitForTimeout(250);
expect('search narrows history', await page.evaluate(() => document.querySelectorAll('.cash-row').length), 1);
await page.fill('[data-cash-search]', '');
await page.dispatchEvent('[data-cash-search]', 'input');
await page.waitForTimeout(200);

/* edit an expense */
await page.locator('.cash-row', { hasText: 'Grocery' }).locator('[data-cash-menu]').click();
await page.waitForSelector('.cash-menu', { timeout: 8000 });
await page.click('[data-cash-menu-act="edit"]');
await page.waitForSelector('.modal.cash-sheet [data-f="amount"]', { timeout: 8000 });
await page.fill('.modal.cash-sheet [data-f="amount"]', '250');
await page.click('.modal.cash-sheet [data-f-submit="edit"]');
await page.waitForTimeout(450);
expect('editing recalculates cards', await text('[data-cash-card="total_today"] .cash-stat-value'), '₱1,115.00');

/* delete with undo */
const beforeDelete = await page.evaluate(() => document.querySelectorAll('.cash-row').length);
await page.locator('.cash-row', { hasText: 'Spotify' }).locator('[data-cash-menu]').click();
await page.waitForSelector('.cash-menu', { timeout: 8000 });
await page.click('[data-cash-menu-act="delete"]');
await page.waitForSelector('.modal [data-action="1"]', { timeout: 8000 });
await page.click('.modal [data-action="1"]');
await page.waitForTimeout(500);
expect('delete removes one row', await page.evaluate(() => document.querySelectorAll('.cash-row').length), beforeDelete - 1);
expect('undo bar appears', await page.evaluate(() => !!document.querySelector('.cash-undo [data-cash-undo]')), true);
await page.click('.cash-undo [data-cash-undo]');
await page.waitForTimeout(400);
expect('undo restores the row', await page.evaluate(() => document.querySelectorAll('.cash-row').length), beforeDelete);

/* ------------------------------- goals ------------------------------------ */
await page.click('[data-cash-tab="savings"]');
await page.waitForTimeout(200);
await page.click('[data-cash-goal-add]');
await page.waitForSelector('#cash-goal-name', { timeout: 8000 });
await page.fill('#cash-goal-name', 'Laptop');
await page.fill('#cash-goal-target', '2000');
await page.click('.modal [data-action="1"]');
await page.waitForTimeout(400);
expect('goal appears with a ring', await page.evaluate(() => {
  const g = document.querySelector('.cash-goal');
  return !!g && /Laptop/.test(g.textContent) && !!g.querySelector('.ring-wrap');
}), true);

/* ------------------------------ settings ---------------------------------- */
await page.click('[data-cash-settings]');
await page.waitForSelector('[data-set-habit]', { timeout: 10000 });
await page.check('[data-set-habit]');
await page.selectOption('[data-set-habit-section]', 'body');
await page.click('.modal [data-action="1"]');
await page.waitForTimeout(500);
const habitState = await page.evaluate(() => {
  const r = (PH.state.routines || []).find((x) => x.cashHabit);
  return r ? { name: r.name, section: r.section, today: (PH.state.routineDone[PH.util.todayKey()] || []).indexOf(r.id) !== -1 } : null;
});
expect('habit link adds one routine in the chosen section', habitState, { name: 'Poly Cash', section: 'body', today: true });

/* currency switch from the header */
await page.click('[data-cash-currency]');
await page.waitForTimeout(350);
expectMatch('header currency switch changes display', await text('.cash-wallet[data-cash-goto="savings"] b'), /^\$/);
await page.click('[data-cash-currency]');
await page.waitForTimeout(350);
expectMatch('switching back shows pesos', await text('.cash-wallet[data-cash-goto="savings"] b'), /^₱/);

/* hide amounts */
await page.click('[data-cash-eye]');
await page.waitForTimeout(250);
expect('eye hides amounts', await page.evaluate(() => !!document.querySelector('.cash-page.cash-masked')), true);
await page.click('[data-cash-eye]');
await page.waitForTimeout(250);

/* --------------------------- storage and reload --------------------------- */
await waitFlush();
const files = await page.evaluate(async () => {
  const out = {};
  for (const p of ['poly cash/data/transactions.json', 'poly cash/data/assets.json', 'poly cash/data/goals.json', 'poly cash/data/settings.json']) {
    try { const raw = await PH.storage.readFile(p); out[p] = raw.length; } catch (e) { out[p] = 0; }
  }
  return out;
});
expect('data files exist in poly cash/data', Object.values(files).every((n) => n > 0), true);
const txCount = await page.evaluate(() => JSON.parse(document.querySelector('.cash-save') ? '{}' : '{}'));
void txCount;
const savedTx = await page.evaluate(async () => JSON.parse(await PH.storage.readFile('poly cash/data/transactions.json')).transactions.length);
await reload();
await go('cashflow');
await page.waitForSelector('.cash-page .cash-hero', { timeout: 20000 });
expect('entries persist after reload', await page.evaluate(() => document.querySelectorAll('.cash-row').length), savedTx);
expect('savings balance persists', await text('.cash-wallet[data-cash-goto="savings"] b'), '₱3,460.00');
expect('goal persists', await page.evaluate(() => !!Array.from(document.querySelectorAll('.cash-goal')).find((g) => /Laptop/.test(g.textContent))), true);
await page.click('[data-cash-tab="savings"]');
await page.waitForTimeout(250);
expect('goal persists after switching aspect', await page.evaluate(() => !!Array.from(document.querySelectorAll('.cash-goal')).find((g) => /Laptop/.test(g.textContent))), true);

/* ------------------------- reports and reminders -------------------------- */
const monthNow = await page.evaluate(() => PH.util.todayKey().slice(0, 7));
async function exportReport(fmt) {
  await page.click('[data-cash-export]');
  await page.waitForSelector('#cash-rep-format', { timeout: 8000 });
  await page.selectOption('#cash-rep-format', fmt);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.click('#cash-rep-dl'),
  ]);
  const target = path.join(os.tmpdir(), 'polycash-test-' + fmt + '.' + fmt);
  await download.saveAs(target);
  const buf = fs.readFileSync(target);
  fs.unlinkSync(target);
  await page.click('.modal [data-action="0"]');
  await page.waitForTimeout(200);
  return buf;
}
const xlsxBuf = await exportReport('xlsx');
expect('xlsx report starts with a zip header', xlsxBuf.slice(0, 2).toString('latin1'), 'PK');
expect('xlsx report contains the workbook parts', ['xl/workbook.xml', 'xl/worksheets/sheet1.xml', '[Content_Types].xml'].every((n) => xlsxBuf.toString('latin1').includes(n)), true);
const docxBuf = await exportReport('docx');
expect('docx report starts with a zip header', docxBuf.slice(0, 2).toString('latin1'), 'PK');
expect('docx report contains the document part', docxBuf.toString('latin1').includes('word/document.xml'), true);
const pdfBuf = await exportReport('pdf');
expect('pdf report has a PDF header and trailer', [pdfBuf.slice(0, 5).toString('latin1'), pdfBuf.slice(-6).toString('latin1').trim().slice(0, 5)], ['%PDF-', '%%EOF']);
const reportFiles = await page.evaluate(async (m) => {
  const out = {};
  for (const ext of ['xlsx', 'docx', 'pdf']) {
    try { out[ext] = await PH.storage.stat('poly cash/reports/' + m + '.' + ext); } catch (e) { out[ext] = 'error'; }
  }
  return out;
}, monthNow);
expect('reports are saved into poly cash/reports', reportFiles, { xlsx: 'file', docx: 'file', pdf: 'file' });

/* Zip integrity: the stored entries end with an end-of-central-directory record. */
const zipEnd = xlsxBuf.slice(-22).toString('latin1');
expect('xlsx zip has a central directory end', zipEnd.slice(0, 4), 'PK\x05\x06');

/* report format setting + reminder setting */
await page.click('[data-cash-settings]');
await page.waitForSelector('[data-set-reportformat]', { timeout: 10000 });
await page.selectOption('[data-set-reportformat]', 'pdf');
await page.check('[data-set-reminder]');
await page.fill('[data-set-remindertime]', '21:30');
await page.click('.modal [data-action="1"]');
await page.waitForTimeout(500);
expect('report format and reminder are saved', await page.evaluate(() => ({
  fmt: PH.cash.data().settings.reportFormat, reminder: PH.cash.data().settings.reminder
})), { fmt: 'pdf', reminder: { enabled: true, time: '21:30' } });

/* ------------------------ outside change detection ------------------------- */
await waitFlush();
await page.evaluate(async () => {
  const raw = JSON.parse(await PH.storage.readFile('poly cash/data/transactions.json'));
  raw.transactions.push({ id: 'tx_external', type: 'expense', amount: 777, currency: 'PHP', rate: 56.5, name: 'External edit', label: 'Other', at: PH.util.todayKey() + 'T10:00', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  await PH.storage.writeFile('poly cash/data/transactions.json', JSON.stringify(raw, null, 2));
  window.dispatchEvent(new Event('focus'));
});
await page.waitForSelector('.modal .modal-actions', { timeout: 15000 });
expectMatch('outside change asks before loading', await page.evaluate(() => document.querySelector('.modal-head').textContent), /changed in another window/);
await page.click('.modal [data-action="1"]');
await page.waitForTimeout(700);
const loadedExternal = await page.evaluate(() => !!Array.from(document.querySelectorAll('.cash-row')).find((r) => /External edit/.test(r.textContent)));
expect('Load newer brings in the outside change', loadedExternal, true);

/* ------------------------------- summaries -------------------------------- */
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
if (errors.length) console.log('Errors:\n' + errors.join('\n'));
await browser.close();
server.close();
process.exit(failed.length || errors.length ? 1 : 0);
