// Batch 7: pinned profile, core-module honesty/wiring, and the spacing scale.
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
const context = await browser.newContext({ viewport: { width: 1280, height: 700 }, deviceScaleFactor: 1 });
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
await page.fill('#welcome-name', 'Round5');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

// --- profile stays pinned ---------------------------------------------------
const pin = await page.evaluate(async () => {
  const side = document.querySelector('.sidebar');
  const chip = document.querySelector('.profile-chip');
  side.scrollTop = side.scrollHeight;
  await new Promise((r) => setTimeout(r, 120));
  const rect = chip.getBoundingClientRect();
  return {
    sticky: getComputedStyle(document.querySelector('.sidebar-foot')).position,
    visibleAtBottom: rect.top >= 0 && rect.bottom <= window.innerHeight + 1,
    bottom: Math.round(rect.bottom),
    viewport: window.innerHeight,
  };
});
console.log('profile pin:', JSON.stringify(pin));
expect('profile foot is pinned', pin.sticky, 'sticky');
expect('profile stays visible when the nav scrolls', pin.visibleAtBottom, true);

// --- modules -----------------------------------------------------------------
await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-tree', { timeout: 60000 });
await page.waitForTimeout(600);
await page.click('[data-notes="menu"]');
await page.waitForSelector('[data-menu="modules"]', { timeout: 20000 });
await page.click('[data-menu="modules"]');
await page.waitForSelector('[data-module="graph"]', { timeout: 20000 });
await page.waitForTimeout(300);

const mods = await page.evaluate(() => ({
  enabled: document.querySelectorAll('[data-module]:not([disabled])').length,
  disabled: document.querySelectorAll('[data-module][disabled]').length,
  soonRows: document.querySelectorAll('.module-row.soon').length,
  badges: Array.from(document.querySelectorAll('.module-row .badge')).filter((b) => b.textContent === 'Soon').length,
  enabledNames: Array.from(document.querySelectorAll('[data-module]:not([disabled])')).map((i) => i.dataset.module),
}));
console.log('modules probe:', JSON.stringify(mods));
expect('only built modules are switchable', mods.enabled, 6);
/* 18 modules in total, six of them implemented. */
expect('unbuilt modules are disabled', mods.disabled, 12);
expect('unbuilt modules are marked Soon', mods.badges, 12);
expect('the switchable ones are the implemented set', mods.enabledNames.sort(), ['backlinks', 'dailyNotes', 'graph', 'outline', 'search', 'wordCount']);
await page.screenshot({ path: path.join(root, 'artifacts', 'modules-modal.png') });

// Switch the graph module off: the tab must disappear immediately.
await page.evaluate(() => {
  const box = document.querySelector('[data-module="graph"]');
  box.checked = false;
  box.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForTimeout(900);
expect('graph tab disappears when its module is off', await page.locator('.notes-topbar-view [data-view="graph"]').count(), 0);

// And back on.
await page.click('[data-notes="menu"]');
await page.waitForSelector('[data-menu="modules"]', { timeout: 20000 });
await page.click('[data-menu="modules"]');
await page.waitForSelector('[data-module="graph"]', { timeout: 20000 });
await page.evaluate(() => {
  const box = document.querySelector('[data-module="graph"]');
  box.checked = true;
  box.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForTimeout(900);
expect('graph tab returns when re-enabled', await page.locator('.notes-topbar-view [data-view="graph"]').count(), 1);

// Search module hides the search field.
await page.click('[data-notes="menu"]');
await page.waitForSelector('[data-menu="modules"]', { timeout: 20000 });
await page.click('[data-menu="modules"]');
await page.waitForSelector('[data-module="search"]', { timeout: 20000 });
await page.evaluate(() => {
  const box = document.querySelector('[data-module="search"]');
  box.checked = false;
  box.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForTimeout(900);
expect('search field hides when its module is off', await page.locator('#notes-search').count(), 0);

// --- spacing scale -----------------------------------------------------------
await page.evaluate(() => PH.settings.openSettings());
await page.waitForSelector('#section-appearance', { timeout: 20000 });
await page.waitForTimeout(400);
const spacing = await page.evaluate(() => {
  const field = document.querySelector('#section-appearance .field') || document.querySelector('.field');
  return { fieldGap: field ? getComputedStyle(field).gap : null, fieldBottom: field ? getComputedStyle(field).marginBottom : null };
});
console.log('spacing probe:', JSON.stringify(spacing));
expect('fields share one inner gap', spacing.fieldGap, '8px');
expect('fields share one outer rhythm', spacing.fieldBottom, '16px');

// Page subtitles live on real pages, not in the settings drawer.
await page.keyboard.press('Escape');
await page.evaluate(() => PH.go('challenges'));
await page.waitForTimeout(700);
const subTop = await page.evaluate(() => {
  const sub = document.querySelector('.page-sub');
  return sub ? getComputedStyle(sub).marginTop : null;
});
expect('page subtitles use the same scale', subTop, '8px');

// --- mobile ------------------------------------------------------------------
await page.setViewportSize({ width: 390, height: 844 });
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
const mob = await page.evaluate(() => {
  /* On a phone the sidebar becomes a bottom bar and the profile moves into the
     top bar on Home/Analysis, so reachability means either one being visible. */
  const visible = function (el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight + 1;
  };
  return {
    sidebarChip: visible(document.querySelector('.profile-chip')),
    topbarChip: visible(document.querySelector('.topbar-profile')),
    overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
  };
});
expect('mobile keeps a profile entry reachable', mob.sidebarChip || mob.topbarChip, true);
expect('mobile has no horizontal overflow', mob.overflow, false);

if (errors.length) errors.slice(0, 8).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'BATCH 7 FAILED' : 'BATCH 7 PASSED');
process.exit(failed.length ? 1 : 0);
