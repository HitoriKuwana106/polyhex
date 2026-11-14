// Verify: calendar consistency cards are separate, the banner matches the
// challenge-card geometry, and long-term duration reaches six years.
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
await page.fill('#welcome-name', 'Cal');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

// --- calendar consistency cards ---------------------------------------------
await page.evaluate(() => PH.go('calendar'));
await page.waitForSelector('.consistency-grid', { timeout: 30000 });
await page.waitForTimeout(700);
const cal = await page.evaluate(() => {
  const grid = document.querySelector('.consistency-grid');
  const cards = Array.from(document.querySelectorAll('.consistency-card'));
  const rects = cards.map((c) => c.getBoundingClientRect());
  const gaps = rects.slice(1).map((r, i) => Math.round(r.left - rects[i].right));
  return {
    count: cards.length,
    gap: getComputedStyle(grid).gap,
    measuredGaps: gaps,
    separate: gaps.every((g) => g > 4),
    legendBorder: getComputedStyle(document.querySelector('.consistency-legend')).borderTopWidth,
    labels: cards.map((c) => (c.querySelector('.cc-label') || {}).textContent),
  };
});
console.log('calendar:', JSON.stringify(cal));
expect('there are three consistency cards', cal.count, 3);
expect('the cards are separated by a gap', cal.separate, true);
expect('the grid gap matches the design', cal.gap.split(' ')[0], '12px');
expect('the legend is set off by a rule', cal.legendBorder, '1px');
await page.screenshot({ path: path.join(root, 'artifacts', 'calendar-consistency.png') });

// --- banner geometry matches the challenge card ------------------------------
await page.evaluate(() => {
  const now = new Date();
  const plus = (d) => { const x = new Date(now); x.setDate(x.getDate() + d); return x.toISOString(); };
  PH.state.challenges.push({
    id: 'ch_long', title: 'Six year plan', description: '', type: 'habit', term: 'long',
    weeks: 8, durationDays: 56, start: plus(-1), end: plus(54),
    categoryId: null, section: 'mind', coverId: null, status: 'active', createdAt: now.toISOString(),
    weekPlans: { 1: [{ id: 'h1', name: 'Read', hours: 0.5, categoryId: null, section: 'mind' }] }, checks: {},
  });
  PH.store.commit();
});
await page.evaluate(() => PH.go('challenges'));
await page.waitForSelector('.challenge-banner', { timeout: 30000 });
await page.waitForTimeout(700);
const banner = await page.evaluate(() => {
  const b = document.querySelector('.challenge-banner').getBoundingClientRect();
  const art = document.querySelector('.challenge-banner .banner-art').getBoundingClientRect();
  const card = document.querySelector('.challenge-card').getBoundingClientRect();
  return {
    bannerHeight: Math.round(b.height),
    cardHeight: Math.round(card.height),
    artFraction: +(art.width / b.width).toFixed(2),
    radius: getComputedStyle(document.querySelector('.challenge-banner')).borderRadius,
    cardRadius: getComputedStyle(document.querySelector('.challenge-card')).borderRadius,
  };
});
console.log('banner:', JSON.stringify(banner));
expect('the banner is the same height as a card', banner.bannerHeight, banner.cardHeight);
expect('the banner art keeps the 70/30 split', Math.abs(banner.artFraction - 0.7) <= 0.02, true);
expect('the banner shares the card corner radius', banner.radius, banner.cardRadius);
await page.screenshot({ path: path.join(root, 'artifacts', 'challenge-banner-desktop.png') });

// --- long-term duration range ------------------------------------------------
await page.click('[data-edit-challenge="ch_long"]');
await page.waitForSelector('#ch-duration', { timeout: 20000 });
await page.waitForTimeout(400);
const dur = await page.evaluate(() => {
  const select = document.querySelector('#ch-duration');
  const custom = document.querySelector('#ch-custom-days');
  return {
    options: Array.from(select.options).map((o) => o.textContent),
    customMax: custom.getAttribute('max'),
    hint: custom.parentElement.querySelector('.hint').textContent,
  };
});
console.log('long duration:', JSON.stringify(dur));
expect('long-term offers six years', dur.options.indexOf('6 years') !== -1, true);
expect('long-term offers years and months', dur.options.indexOf('1 year') !== -1 && dur.options.indexOf('6 months') !== -1, true);
expect('long-term custom days reach 2190', dur.customMax, '2190');
expect('the hint states the range', /2190/.test(dur.hint), true);

if (errors.length) errors.slice(0, 8).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'BATCH FAILED' : 'BATCH PASSED');
process.exit(failed.length ? 1 : 0);
