// Batch 2: challenge history navigation + settings, and exempted = 0.5 credit.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'artifacts');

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
function expect(name, actual, wanted, tol) {
  const ok = typeof tol === 'number' && typeof actual === 'number'
    ? Math.abs(actual - wanted) <= tol
    : JSON.stringify(actual) === JSON.stringify(wanted);
  checks.push({ name, actual, wanted, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ' (wanted ' + JSON.stringify(wanted) + ')'}`);
}

await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
await page.fill('#welcome-name', 'Ex');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

// Two habits today, one excused: expect 0.5 / 2 = 0.25 of the day.
const exempt = await page.evaluate(() => {
  const now = new Date();
  const today = PH.util.todayKey();
  const dow = PH.util.parseKey(today).getDay();
  const start = new Date(now); start.setDate(start.getDate() - 1);
  const end = new Date(now); end.setDate(end.getDate() + 13);
  /* This one must be finished BEFORE today, or it also counts in today's
     average and halves the expected fraction. */
  const start2 = new Date(now); start2.setDate(start2.getDate() - 8);
  const end2 = new Date(now); end2.setDate(end2.getDate() - 2);
  const plan = [
    { id: 'h1', name: 'Read', hours: 1, categoryId: null, section: 'mind' },
    { id: 'h2', name: 'Walk', hours: 1, categoryId: null, section: 'body' },
  ];
  PH.state.challenges.push({
    id: 'ch_ex', title: 'Exempt test', description: '', type: 'habit', term: 'short',
    weeks: 2, durationDays: 14, start: start.toISOString(), end: end.toISOString(),
    categoryId: null, section: 'mind', coverId: null, status: 'active', createdAt: now.toISOString(),
    weekPlans: { 1: plan, 2: plan }, checks: {},
    exempted: { ['1:h1:' + dow]: true },
  });
  PH.state.challenges.push({
    id: 'ch_done2', title: 'Finished thing', description: '', type: 'habit', term: 'short',
    weeks: 1, durationDays: 7, start: start2.toISOString(), end: end2.toISOString(),
    categoryId: null, section: 'mind', coverId: null, status: 'completed',
    endedAt: now.toISOString(), reason: 'Completed by the user',
    createdAt: now.toISOString(), weekPlans: { 1: plan }, checks: {},
  });
  PH.store.commit();
  return {
    today,
    fraction: PH.scoring.tasksFractionForDate(today).fraction,
    exemptCount: PH.scoring.tasksFractionForDate(today).exempt,
    consistency: PH.scoring.dayStats(today).consistency,
    scheduled: PH.scoring.challengeStats(PH.state.challenges[0], today).scheduled,
  };
});
console.log('exempt probe:', JSON.stringify(exempt));
expect('one of two tasks excused gives 0.25', exempt.fraction, 0.25, 0.001);
expect('exempt count is reported', exempt.exemptCount, 1);
expect('consistency sees the half credit', exempt.consistency, 27.5, 0.6);

// --- history page -----------------------------------------------------------
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.evaluate(() => PH.go('history'));
await page.waitForSelector('.history-card', { timeout: 30000 });
await page.waitForTimeout(500);

const head = await page.evaluate(() => ({
  homeButton: !!document.querySelector('[data-back-home]'),
  headButtons: Array.from(document.querySelectorAll('.page-head .head-actions button')).map((b) => b.innerText.trim()),
  topButton: (document.querySelector('[data-top="history"]') || {}).innerText.trim(),
}));
expect('history has no Home button', head.homeButton, false);
expect('history page head has no action buttons', head.headButtons, []);
expect('top button says Challenges', head.topButton, 'Challenges');
await page.screenshot({ path: path.join(artifacts, 'history-nav-desktop.png') });

// Gear must open challenge settings, not customisation.
await page.click('[data-top="gear"]');
await page.waitForTimeout(500);
const gearHeading = await page.evaluate(() => {
  const pop = document.querySelector('#popover-root');
  const h = pop && pop.querySelector('h4');
  return h ? h.textContent.trim() : null;
});
expect('history gear shows challenge settings', gearHeading, 'Challenge settings');
await page.keyboard.press('Escape');

// Top button navigates back to Challenges.
await page.click('[data-top="history"]');
await page.waitForTimeout(700);
const routeNow = await page.evaluate(() => location.hash);
expect('top button goes to Challenges', /#\/challenges/.test(routeNow), true);

// And from Challenges it reads "Challenge History" again.
const backLabel = await page.evaluate(() => (document.querySelector('[data-top="history"]') || {}).innerText.trim());
expect('on Challenges it reads Challenge History', backLabel, 'Challenge History');

// --- mobile -----------------------------------------------------------------
await page.setViewportSize({ width: 390, height: 844 });
await page.evaluate(() => PH.go('history'));
await page.waitForSelector('.history-card', { timeout: 30000 });
await page.waitForTimeout(400);
const mob = await page.evaluate(() => ({
  homeButton: !!document.querySelector('[data-back-home]'),
  topVisible: (() => { const b = document.querySelector('[data-top="history"]'); return !!b && b.getBoundingClientRect().width > 0; })(),
  overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
}));
expect('mobile history has no Home button', mob.homeButton, false);
expect('mobile top button visible', mob.topVisible, true);
expect('mobile no horizontal overflow', mob.overflow, false);
await page.screenshot({ path: path.join(artifacts, 'history-nav-mobile.png') });

if (errors.length) errors.slice(0, 6).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'BATCH 2 FAILED' : 'BATCH 2 PASSED');
process.exit(failed.length ? 1 : 0);
