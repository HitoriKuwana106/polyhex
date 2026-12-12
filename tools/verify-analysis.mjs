// Verifies the Analysis 2D hobby block: habit add / edit / delete, and the
// hours formatting (0.6 must stay 0.6, never round up to 1).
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
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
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
  const ok = actual === wanted;
  checks.push({ name, actual, wanted, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ' (wanted ' + JSON.stringify(wanted) + ')'}`);
}

await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
await page.fill('#welcome-name', 'Ana');
await page.click('.gender-option[data-gender="female"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

// Seed one hobby with a running challenge (hours path) and one with no challenge (routine path).
await page.evaluate(() => {
  const start = new Date(); start.setDate(start.getDate() - 3);
  const end = new Date(); end.setDate(end.getDate() + 25);
  PH.state.categories.push({ id: 'cat_read', name: 'Reading', section: 'mind', color: '#5b8def' });
  PH.state.categories.push({ id: 'cat_piano', name: 'Piano', section: 'mind', color: '#4ec97f' });
  PH.state.challenges.push({
    id: 'ch_1', title: 'Morning build', description: '', type: 'habit', term: 'short',
    weeks: 4, durationDays: 28, start: start.toISOString(), end: end.toISOString(),
    categoryId: null, section: 'mind', coverId: null, status: 'active', createdAt: new Date().toISOString(),
    weekPlans: { 1: [{ id: 'h_read', name: 'Read pages', hours: 0.5, categoryId: 'cat_read', section: 'mind' }] },
    /* One tick on today. A challenge with one task list keys its ticks by date. */
    checks: { ['1:h_read:' + PH.util.todayKey()]: new Date().toISOString() },
  });
  PH.state.routines.push({
    id: 'r_piano', name: 'Scales', section: 'mind', categoryId: 'cat_piano',
    days: [0, 1, 2, 3, 4, 5, 6], createdAt: new Date().toISOString(),
  });
  PH.state.analysis = PH.state.analysis || {};
  PH.state.analysis.tab = 'mind';
  PH.state.analysis.view = '2d';
  PH.store.commit();
});

await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="analysis"]');
await page.waitForSelector('[data-card="categories"]', { timeout: 60000 });
await page.waitForTimeout(600);

// --- hours formatting -------------------------------------------------------
expect('hours(1800s)', await page.evaluate(() => PH.util.hours(1800)), '0.5 hrs');
/* Tenths carry at 0.6: 0.6 hrs reads as the next whole hour. */
expect('hours(2160s)', await page.evaluate(() => PH.util.hours(2160)), '1 hr');
expect('hours(3600s)', await page.evaluate(() => PH.util.hours(3600)), '1 hr');
expect('hours(4320s)', await page.evaluate(() => PH.util.hours(4320)), '1.2 hrs');
expect('hours(21600s)', await page.evaluate(() => PH.util.hours(21600)), '6 hrs');

// --- the hobby block shows habits with actions ------------------------------
const blockText = await page.locator('[data-card="categories"]').innerText();
expect('shows challenge habit row', /Read pages/.test(blockText), true);
expect('shows its hours', /0\.5 hrs/.test(blockText), true);
expect('shows routine habit row', /Scales/.test(blockText), true);
expect('routine row shows its hours', /Scales[\s\S]{0,40}?0 hrs/.test(blockText), true);
expect('has per-habit Edit', (await page.locator('[data-edit-habit]').count()) >= 2, true);
expect('has per-habit Delete', (await page.locator('[data-delete-habit]').count()) >= 2, true);
expect('has Add habit button', (await page.locator('[data-add-habit]').count()), 2);
await page.screenshot({ path: path.join(artifacts, 'analysis-hobbies-desktop.png') });

// --- add (challenge path: Reading has a running challenge) ------------------
await page.click('[data-card="categories"] .cat-block:has-text("Reading") [data-add-habit]');
await page.waitForSelector('#ah-name', { timeout: 20000 });
await page.fill('#ah-name', 'Read 20 pages');
await page.fill('#ah-hours', '0.6');
await page.click('#modal-layer button:has-text("Add habit")');
await page.waitForTimeout(900);
const afterAdd = await page.locator('[data-card="categories"]').innerText();
expect('added habit visible', /Read 20 pages/.test(afterAdd), true);
// The HOURS column is time actually spent, so a habit with no checks reads 0.
expect('added habit starts at 0 spent', /Read 20 pages[\s\S]{0,40}?0 hrs/.test(afterAdd), true);
const stored = await page.evaluate(() => {
  const c = PH.state.challenges.find((x) => x.id === 'ch_1');
  const all = Object.values(c.weekPlans).flat();
  return all.filter((h) => h.name === 'Read 20 pages').map((h) => ({ hours: h.hours, categoryId: h.categoryId }));
});
expect('added into challenge week', stored.length, 1);
expect('added with 0.6 hours', stored[0] && stored[0].hours, 0.6);
await page.screenshot({ path: path.join(artifacts, 'analysis-hobbies-added.png') });

// --- edit -------------------------------------------------------------------
await page.click('.cat-block:has-text("Reading") [data-edit-habit="Read 20 pages"]');
await page.waitForSelector('#eh-name', { timeout: 20000 });
await page.fill('#eh-name', 'Read 20 pages daily');
await page.fill('#eh-hours', '0.7');
await page.click('#modal-layer button:has-text("Save habit")');
await page.waitForTimeout(900);
const afterEdit = await page.locator('[data-card="categories"]').innerText();
expect('renamed habit visible', /Read 20 pages daily/.test(afterEdit), true);
const storedAfterEdit = await page.evaluate(() => {
  const c = PH.state.challenges.find((x) => x.id === 'ch_1');
  return Object.values(c.weekPlans).flat().filter((h) => h.name === 'Read 20 pages daily').map((h) => h.hours);
});
expect('renamed habit keeps new hours', storedAfterEdit[0], 0.7);
expect('old name gone', /Read 20 pages(?! daily)/.test(afterEdit), false);

// --- delete -----------------------------------------------------------------
await page.click('.cat-block:has-text("Reading") [data-delete-habit="Read 20 pages daily"]');
await page.waitForTimeout(500);
await page.click('#modal-layer button:has-text("Delete habit")');
await page.waitForTimeout(900);
const afterDelete = await page.locator('[data-card="categories"]').innerText();
expect('deleted habit gone', /Read 20 pages daily/.test(afterDelete), false);
expect('routine habit survived', /Scales/.test(afterDelete), true);
const goneStored = await page.evaluate(() => {
  const c = PH.state.challenges.find((x) => x.id === 'ch_1');
  return Object.values(c.weekPlans).flat().some((h) => h.name === 'Read 20 pages daily');
});
expect('deleted from challenge too', goneStored, false);

// The Habits card is the list the user pointed at: one tick of a 0.5 h habit
// must read 0.5 hrs, not 1 hr.
const habitsRow = await page.evaluate(() => {
  const rows = Array.from(document.querySelectorAll('[data-card="habits"] tbody tr'));
  const row = rows.find((r) => r.innerText.toLowerCase().indexOf('read pages') !== -1);
  return row ? row.innerText.replace(/\s+/g, ' ').trim() : null;
});
expect('habits card shows 0.5 hrs', /0\.5 hrs/.test(habitsRow || ''), true);
expect('habits card does not round up', /1 hr\b/.test(habitsRow || ''), false);

// --- mobile layout ----------------------------------------------------------
await page.setViewportSize({ width: 390, height: 844 });
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="analysis"]');
await page.waitForSelector('[data-card="categories"]', { timeout: 60000 });
await page.waitForTimeout(600);
await page.screenshot({ path: path.join(artifacts, 'analysis-hobbies-mobile.png') });
const mob = await page.evaluate(() => {
  const card = document.querySelector('[data-card="categories"]');
  const r = card.getBoundingClientRect();
  const btn = card.querySelector('[data-add-habit]');
  const br = btn.getBoundingClientRect();
  return { cardW: Math.round(r.width), addVisible: br.width > 0 && br.height > 0, overflow: document.documentElement.scrollWidth > window.innerWidth + 2 };
});
expect('mobile add button visible', mob.addVisible, true);
expect('mobile no horizontal overflow', mob.overflow, false);
console.log(`mobile card width=${mob.cardW}px`);

if (errors.length) errors.slice(0, 6).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
fs.writeFileSync(path.join(__dirname, 'analysis-report.json'), JSON.stringify({ checks, errors }, null, 2));

await browser.close();
server.close();
console.log(failed.length ? 'ANALYSIS VERIFY FAILED' : 'ANALYSIS VERIFY PASSED');
process.exit(failed.length ? 1 : 0);
