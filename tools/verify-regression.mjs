// Final regression: every page renders without errors or overflow on desktop
// and mobile, and a tall cover image cannot resize a challenge card.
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
await page.fill('#welcome-name', 'Final');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

// Seed the data the pages need, including a deliberately tall cover image.
await page.evaluate(async () => {
  await PH.storage.writeFile('Poly Notes/mine/Alpha.md', '---\ntitle: Alpha\n---\n\nSee [[Beta]].\n');
  await PH.storage.writeFile('Poly Notes/mine/Beta.md', '---\ntitle: Beta\n---\n\nBack.\n');
  const now = new Date();
  const plus = (d) => { const x = new Date(now); x.setDate(x.getDate() + d); return x.toISOString(); };
  PH.state.categories.push({ id: 'cat_read', name: 'Reading', section: 'mind', color: '#5b8def' });

  // A 200 x 1400 image: far taller than the card, which must not grow with it.
  const canvas = document.createElement('canvas');
  canvas.width = 200; canvas.height = 1400;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 1400);
  grad.addColorStop(0, '#e8934a'); grad.addColorStop(1, '#4ec97f');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 200, 1400);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const media = await PH.media.put(new File([blob], 'tall.png', { type: 'image/png' }));

  PH.state.challenges.push({
    id: 'ch_1', title: 'Tall cover', description: '', type: 'habit', term: 'short',
    weeks: 1, durationDays: 7, start: plus(-1), end: plus(6),
    categoryId: null, section: 'mind', coverId: media.id, coverPosition: { x: 50, y: 50 },
    status: 'active', createdAt: now.toISOString(),
    weekPlans: { 1: [{ id: 'h1', name: 'Read', hours: 0.5, categoryId: 'cat_read', section: 'mind' }] },
    checks: {},
  });
  PH.store.commit();
});
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

// --- tall cover must not stretch the card ------------------------------------
await page.evaluate(() => PH.go('challenges'));
await page.waitForSelector('.challenge-card', { timeout: 30000 });
await page.waitForTimeout(600);
const card = await page.evaluate(() => {
  const el = document.querySelector('.challenge-card');
  const img = el.querySelector('.challenge-cover img');
  return {
    height: Math.round(el.getBoundingClientRect().height),
    imgPresent: !!img,
    imgHeight: img ? Math.round(img.getBoundingClientRect().height) : null,
    imgNatural: img ? img.naturalHeight : null,
  };
});
console.log('card probe:', JSON.stringify(card));
expect('tall image loaded onto the card', card.imgPresent, true);
expect('a 1400px-tall image does not resize the card', card.height, 188);
/* The card has a 1px border, so its content box is two pixels shorter. */
expect('the image is cropped into the card box', Math.abs(card.imgHeight - card.height) <= 2, true);

// --- profile wording + sidebar spacing --------------------------------------
await page.click('.sidebar .profile-chip');
await page.waitForSelector('#profile-name-input', { timeout: 20000 });
await page.waitForTimeout(300);
const profileText = await page.evaluate(() => document.querySelector('#modal-layer').innerText);
expect('the profile calls it Gender', /Gender/.test(profileText), true);
expect('the profile no longer says Body model', /Body model/i.test(profileText), false);
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
expect('sidebar items have breathing room', await page.evaluate(() => getComputedStyle(document.querySelector('.nav')).gap), '6px');

// --- every page renders ------------------------------------------------------
const routes = ['home', 'challenges', 'notes', 'calendar', 'analysis', 'cashflow', 'history'];
const before = errors.length;
for (const route of routes) {
  await page.evaluate((r) => PH.go(r), route);
  await page.waitForTimeout(900);
  const state = await page.evaluate(() => ({
    nodes: document.querySelector('#view') ? document.querySelector('#view').querySelectorAll('*').length : 0,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
    heading: (document.querySelector('#view h1') || {}).innerText || '',
  }));
  expect(`[desktop] ${route} renders`, state.nodes > 5, true);
  expect(`[desktop] ${route} no overflow`, state.overflow, false);
  console.log(`   ${route}: heading="${state.heading.split('\n')[0]}" nodes=${state.nodes}`);
}
expect('no page errors while visiting every page', errors.length - before, 0);

// --- mobile ------------------------------------------------------------------
await page.setViewportSize({ width: 390, height: 844 });
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
const beforeMobile = errors.length;
for (const route of routes) {
  await page.evaluate((r) => PH.go(r), route);
  await page.waitForTimeout(700);
  const state = await page.evaluate(() => ({
    nodes: document.querySelector('#view').querySelectorAll('*').length,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
  }));
  expect(`[mobile] ${route} renders`, state.nodes > 5, true);
  expect(`[mobile] ${route} no overflow`, state.overflow, false);
}
expect('no page errors on mobile', errors.length - beforeMobile, 0);

if (errors.length) errors.slice(0, 10).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'REGRESSION FAILED' : 'REGRESSION PASSED');
process.exit(failed.length ? 1 : 0);
