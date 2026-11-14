// Batch 3: spaces (one vault each) plus a working sort / auto-reveal / expand.
import fs from 'node:fs';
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
await page.fill('#welcome-name', 'Space');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

await page.evaluate(async () => {
  await PH.storage.writeFile('Poly Notes/mine/Alpha.md', '---\ntitle: Alpha\n---\n\nOne.\n');
  await PH.storage.writeFile('Poly Notes/mine/Beta.md', '---\ntitle: Beta\n---\n\nTwo.\n');
  await PH.storage.writeFile('Poly Notes/work/Plan.md', '---\ntitle: Plan\n---\n\nThree.\n');
});
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-tree', { timeout: 60000 });
await page.waitForTimeout(800);

// --- default space ----------------------------------------------------------
const initial = await page.evaluate(() => ({
  footer: document.querySelector('#vault-name').textContent.trim(),
  hasSpaceButton: !!document.querySelector('[data-notes="space"]'),
  tree: document.querySelector('#notes-tree').innerText,
  spaces: (PH.state.spaces || []).map((s) => ({ name: s.name, folder: s.folder })),
}));
expect('footer names the default space', initial.footer, 'Poly Notes');
expect('footer is a space switcher', initial.hasSpaceButton, true);
expect('default vault shows existing folders', /mine/.test(initial.tree), true);
expect('default space maps to the original folder', initial.spaces, [{ name: 'Poly Notes', folder: 'Poly Notes' }]);

// --- create a new space -----------------------------------------------------
await page.click('[data-notes="space"]');
await page.waitForSelector('[data-new-space]', { timeout: 20000 });
const rows = await page.locator('[data-pick-space]').count();
expect('spaces list shows the default space', rows, 1);
await page.click('[data-new-space]');
await page.waitForSelector('#prompt-input', { timeout: 20000 });
await page.fill('#prompt-input', 'Work vault');
await page.click('#modal-layer button:has-text("Create space")');
await page.waitForTimeout(1500);

const afterCreate = await page.evaluate(async () => ({
  footer: document.querySelector('#vault-name').textContent.trim(),
  active: (PH.state.spaces.find((s) => s.id === PH.state.activeSpaceId) || {}).folder,
  spaces: PH.state.spaces.length,
  tree: document.querySelector('#notes-tree').innerText,
  oldNoteStillOnDisk: await PH.storage.readFile('Poly Notes/mine/Alpha.md').then(() => true).catch(() => false),
}));
expect('footer follows the new space', afterCreate.footer, 'Work vault');
expect('new space has its own vault folder', afterCreate.active, 'Spaces/Work vault');
expect('two spaces now exist', afterCreate.spaces, 2);
expect('the new vault starts empty', /Empty vault/.test(afterCreate.tree), true);
expect('previous notes are not shown', /mine/.test(afterCreate.tree), false);
expect('previous notes still exist on disk', afterCreate.oldNoteStillOnDisk, true);

// --- switch back ------------------------------------------------------------
await page.click('[data-notes="space"]');
await page.waitForSelector('[data-pick-space]', { timeout: 20000 });
await page.click('[data-pick-space]:has-text("Poly Notes")');
await page.waitForTimeout(1500);
const afterSwitch = await page.evaluate(() => ({
  footer: document.querySelector('#vault-name').textContent.trim(),
  tree: document.querySelector('#notes-tree').innerText,
}));
expect('switching back restores the default space', afterSwitch.footer, 'Poly Notes');
expect('its folders are back', /mine/.test(afterSwitch.tree), true);

// --- sort -------------------------------------------------------------------
await page.click('[data-notes="sort"]');
await page.waitForSelector('[data-sort="updated"]', { timeout: 20000 });
await page.click('[data-sort="updated"]');
await page.waitForTimeout(900);
expect('sort mode is applied', await page.evaluate(() => PH.state.notes.sort), 'updated');

// --- auto-reveal ------------------------------------------------------------
// Point at a nested note with everything collapsed, then turn auto-reveal on:
// the render must open the folders that lead to it.
await page.evaluate(() => {
  PH.state.notes.openPath = 'Poly Notes/mine/Alpha.md';
  PH.state.notes.expanded = [];
  PH.store.saveNow();
});
await page.click('[data-notes="reveal"]');
await page.waitForTimeout(700);
const reveal = await page.evaluate(() => ({
  on: !!PH.state.notes.autoReveal,
  ancestorOpen: (PH.state.notes.expanded || []).indexOf('Poly Notes/mine') !== -1,
}));
expect('auto-reveal toggles on', reveal.on, true);
expect("the open note's folder opens by itself", reveal.ancestorOpen, true);
await page.click('[data-notes="reveal"]');
await page.waitForTimeout(300);
expect('auto-reveal toggles off', await page.evaluate(() => !!PH.state.notes.autoReveal), false);

// --- expand / collapse all --------------------------------------------------
await page.click('[data-notes="expand"]');
await page.waitForTimeout(500);
const expandedAll = await page.evaluate(() => (PH.state.notes.expanded || []).length);
expect('expand all opens folders', expandedAll > 0, true);
await page.click('[data-notes="expand"]');
await page.waitForTimeout(500);
expect('expand all again collapses them', await page.evaluate(() => (PH.state.notes.expanded || []).length), 0);

// --- mobile -----------------------------------------------------------------
await page.setViewportSize({ width: 390, height: 844 });
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-tree', { timeout: 60000 });
await page.waitForTimeout(600);
const mob = await page.evaluate(() => {
  const btn = document.querySelector('[data-notes="space"]');
  const box = btn ? btn.getBoundingClientRect() : null;
  return {
    spaceButtonVisible: !!box && box.width > 0 && box.height > 0,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
  };
});
expect('mobile shows the space switcher', mob.spaceButtonVisible, true);
expect('mobile no horizontal overflow', mob.overflow, false);
await page.screenshot({ path: path.join(root, 'artifacts', 'spaces-mobile.png') });

if (errors.length) errors.slice(0, 8).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'BATCH 3 FAILED' : 'BATCH 3 PASSED');
process.exit(failed.length ? 1 : 0);
