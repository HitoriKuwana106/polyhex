// Compares the Challenge History card against the live Challenge card at the
// same widths: same height, same 70/30 cover split, same bleed, same button.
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
    : actual === wanted;
  checks.push({ name, actual, wanted, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ' (wanted ' + JSON.stringify(wanted) + (tol ? ' ±' + tol : '') + ')'}`);
}

await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
await page.fill('#welcome-name', 'Hist');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

await page.evaluate(() => {
  const now = new Date();
  const plus = (d) => { const x = new Date(now); x.setDate(x.getDate() + d); return x.toISOString(); };
  const base = {
    description: '', type: 'habit', term: 'short', weeks: 1, durationDays: 7,
    categoryId: null, section: 'mind', coverId: null, coverPosition: { x: 50, y: 50 }, rules: [],
    weekPlans: { 1: [{ id: 'h1', name: 'Read pages', hours: 0.5, categoryId: null, section: 'mind' }] },
    checks: {}, createdAt: now.toISOString(),
  };
  PH.state.challenges.push(Object.assign({}, base, {
    id: 'ch_live', title: 'asasasaa', status: 'active',
    start: plus(-1), end: plus(6),
  }));
  PH.state.challenges.push(Object.assign({}, base, {
    id: 'ch_done', title: 'asasasaa', status: 'completed',
    start: plus(-7), end: plus(-1), endedAt: plus(-1), reason: 'Completed by the user',
  }));
  PH.store.commit();
});

async function measure(selector) {
  return page.evaluate((sel) => {
    const card = document.querySelector(sel);
    if (!card) return null;
    const cover = card.querySelector('.challenge-cover');
    const info = card.querySelector('.challenge-info');
    const label = card.querySelector('.open-label');
    const cr = card.getBoundingClientRect();
    const cvr = cover.getBoundingClientRect();
    return {
      height: Math.round(cr.height),
      width: Math.round(cr.width),
      coverFraction: +(cvr.width / cr.width).toFixed(3),
      bleedLeft: Math.round(cvr.left - cr.left),
      bleedTop: Math.round(cvr.top - cr.top),
      bleedBottom: Math.round(cr.bottom - cvr.bottom),
      infoPadding: getComputedStyle(info).padding,
      gap: getComputedStyle(info).gap,
      labelVisible: !!label && getComputedStyle(label).display !== 'none',
      radius: getComputedStyle(card).borderRadius,
      rows: card.querySelectorAll('.challenge-info > *').length,
    };
  }, selector);
}

async function goTo(route, selector) {
  await page.evaluate((r) => PH.go(r), route);
  await page.waitForSelector(selector, { timeout: 30000 });
  await page.waitForTimeout(400);
}

for (const vp of [{ width: 1280, height: 900 }, { width: 1100, height: 900 }, { width: 390, height: 844 }]) {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

  await goTo('challenges', '.challenge-card');
  const live = await measure('.challenge-card');
  await page.screenshot({ path: path.join(artifacts, `history-vs-live-challenges-${vp.width}.png`) });

  await goTo('history', '.history-card');
  const hist = await measure('.history-card');
  await page.screenshot({ path: path.join(artifacts, `history-vs-live-history-${vp.width}.png`) });

  console.log(`\n--- ${vp.width}px ---`);
  console.log(`  live  ${JSON.stringify(live)}`);
  console.log(`  hist  ${JSON.stringify(hist)}`);
  expect(`[${vp.width}] same card height`, hist.height, live.height, 2);
  expect(`[${vp.width}] same cover fraction`, hist.coverFraction, live.coverFraction, 0.02);
  expect(`[${vp.width}] cover sits where the live card's does`, hist.bleedLeft, live.bleedLeft);
  expect(`[${vp.width}] cover bleeds top`, hist.bleedTop, live.bleedTop, 1);
  expect(`[${vp.width}] same info padding`, hist.infoPadding, live.infoPadding);
  expect(`[${vp.width}] same info gap`, hist.gap, live.gap);
  expect(`[${vp.width}] same corner radius`, hist.radius, live.radius);
  expect(`[${vp.width}] action label visible matches`, hist.labelVisible, live.labelVisible);
  expect(`[${vp.width}] same copy row count`, hist.rows, live.rows);
}

if (errors.length) errors.slice(0, 6).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
fs.writeFileSync(path.join(__dirname, 'history-layout-report.json'), JSON.stringify({ checks, errors }, null, 2));

await browser.close();
server.close();
console.log(failed.length ? 'HISTORY LAYOUT FAILED' : 'HISTORY LAYOUT PASSED');
process.exit(failed.length ? 1 : 0);
