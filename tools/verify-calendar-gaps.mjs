// Measure the gaps between the stacked calendar cards.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
let playwright;
try { playwright = await import('playwright'); } catch { playwright = await import('playwright-core'); }
const { chromium } = playwright;
const { server, port } = await startServer(root);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
await page.route('**/*', (r) => {
  const u = r.request().url();
  if (u.startsWith(base) || u.startsWith('data:') || u.startsWith('blob:')) return r.continue();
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
await page.fill('#welcome-name', 'Gap');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

async function gaps() {
  return page.evaluate(() => {
    const lower = document.querySelector('.cal-lower').getBoundingClientRect();
    const cards = Array.from(document.querySelectorAll('.cal-analysis > .card')).map((c) => c.getBoundingClientRect());
    const stack = Array.from(document.querySelectorAll('.cal-lower > .card')).map((c) => c.getBoundingClientRect());
    const lastLower = stack.length ? stack[stack.length - 1] : lower;
    return {
      lowerToMonthly: cards.length ? Math.round(cards[0].top - lastLower.bottom) : null,
      monthlyToYearly: cards.length > 1 ? Math.round(cards[1].top - cards[0].bottom) : null,
      cards: cards.length,
    };
  });
}

await page.evaluate(() => PH.go('calendar'));
await page.waitForSelector('.cal-analysis', { timeout: 30000 });
await page.waitForTimeout(900);
const desktop = await gaps();
console.log('desktop gaps:', JSON.stringify(desktop));
expect('monthly and yearly are separate cards', desktop.cards, 2);
expect('there is a gap above Monthly Analysis', desktop.lowerToMonthly >= 12, true);
expect('there is a gap between Monthly and Yearly', desktop.monthlyToYearly >= 12, true);
expect('the two gaps match', Math.abs(desktop.lowerToMonthly - desktop.monthlyToYearly) <= 6, true);
await page.screenshot({ path: path.join(root, 'artifacts', 'calendar-cards-gap.png') });

await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(700);
const mobile = await gaps();
console.log('mobile gaps:', JSON.stringify(mobile));
expect('mobile keeps a gap above Monthly', mobile.lowerToMonthly >= 10, true);
expect('mobile keeps a gap between the cards', mobile.monthlyToYearly >= 10, true);

const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'GAPS FAILED' : 'GAPS PASSED');
process.exit(failed.length ? 1 : 0);
