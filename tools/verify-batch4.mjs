// Batch 4: note font independence, quote exit, linked-note auto-create, draft badge.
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
await page.fill('#welcome-name', 'Note');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

await page.evaluate(async () => {
  await PH.storage.writeFile('Poly Notes/mine/Alpha.md', '---\ntitle: Alpha\n---\n\nFirst line.\n');
});
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-tree', { timeout: 60000 });
await page.waitForTimeout(700);

// --- draft badge ------------------------------------------------------------
await page.click('.notes-side-head [data-notes="new-note"]');
await page.waitForSelector('#draft-title', { timeout: 20000 });
await page.waitForTimeout(400);
const draftOpen = await page.evaluate(() => {
  const row = document.querySelector('.tree-row.draft');
  return { exists: !!row, tag: row ? (row.querySelector('.draft-tag') || {}).textContent : null };
});
expect('draft appears in the explorer', draftOpen.exists, true);
expect('draft is marked as a draft', draftOpen.tag, 'draft');
await page.fill('#draft-title', 'Rough idea');
await page.waitForTimeout(300);
expect('draft label follows the title', await page.evaluate(() => document.querySelector('#draft-row-label').textContent), 'Rough idea');
await page.click('[data-draft-cancel]');
await page.waitForTimeout(500);
expect('draft disappears when cancelled', await page.evaluate(() => !!document.querySelector('.tree-row.draft')), false);

// --- open a real note -------------------------------------------------------
await page.click('[data-toggle-dir="Poly Notes/mine"]');
await page.waitForTimeout(300);
await page.click('[data-open-note="Poly Notes/mine/Alpha.md"]');
await page.waitForSelector('.note-body', { timeout: 30000 });
await page.waitForTimeout(700);

// --- note font is independent of the interface font -------------------------
const fonts = await page.evaluate(() => {
  const body = document.querySelector('.note-body');
  const before = getComputedStyle(body).fontFamily;
  document.documentElement.style.setProperty('--font-ui', '"Comic Sans MS", cursive');
  const after = getComputedStyle(body).fontFamily;
  return { before, after };
});
console.log('note font:', JSON.stringify(fonts));
expect('note font survives an interface font change', fonts.before, fonts.after);
expect('note font is a fixed reading stack', /Iowan|Palatino|Georgia|Times|serif/i.test(fonts.after), true);

// --- quote exit -------------------------------------------------------------
await page.click('.note-body');
await page.waitForTimeout(200);
await page.click('.note-format-bar [data-cmd="quote"]');
await page.keyboard.type('A quoted line');
await page.keyboard.press('Enter');
await page.keyboard.press('Enter');
await page.keyboard.type('Normal text again');
await page.waitForTimeout(2500);
const quote = await page.evaluate(() => {
  const body = document.querySelector('.note-body');
  const block = body.querySelector('blockquote');
  /* Find the text node itself: the quote may be nested, so its sibling is not
     where the new paragraph lands. */
  let hit = null;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (/Normal text again/.test(node.nodeValue)) {
      hit = { inQuote: !!node.parentElement.closest('blockquote'), tag: node.parentElement.tagName };
      break;
    }
  }
  return {
    hasQuote: !!block,
    quoteText: block ? block.textContent.trim() : '',
    hit: hit,
    bodyText: body.innerText,
  };
});
console.log('quote probe:', JSON.stringify(quote));
expect('quote is still a quote', quote.hasQuote, true);
expect('the normal line exists in the editor', /Normal text again/.test(quote.bodyText), true);
expect('the normal line is outside any quote', quote.hit && quote.hit.inQuote, false);
expect('the normal line is its own paragraph', quote.hit && quote.hit.tag, 'P');
expect('the normal line is not inside the quote', /Normal text again/.test(quote.quoteText), false);

// --- wikilink auto-creates the missing note ---------------------------------
await page.keyboard.press('End');
await page.keyboard.type(' See [[Fresh Linked Note]] for more.');
await page.waitForTimeout(3000);
const link = await page.evaluate(async () => {
  const path = 'Poly Notes/mine/Fresh Linked Note.md';
  return {
    exists: await PH.storage.readFile(path).then(() => true).catch(() => false),
    inTree: (await PH.storage.readDir('Poly Notes/mine')).some((e) => e.name === 'Fresh Linked Note.md'),
  };
});
expect('linking a missing note creates it', link.exists, true);
expect('the created note lands next to its source', link.inTree, true);

// --- mobile -----------------------------------------------------------------
await page.setViewportSize({ width: 390, height: 844 });
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-tree', { timeout: 60000 });
await page.waitForTimeout(600);
expect('mobile has no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2), false);

if (errors.length) errors.slice(0, 8).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'BATCH 4 FAILED' : 'BATCH 4 PASSED');
process.exit(failed.length ? 1 : 0);
