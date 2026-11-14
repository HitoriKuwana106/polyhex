// Verifies the Poly Notes UI cleanup and the new graph interactions:
// no duplicate add controls / sidebar view switch, node drag, wheel zoom,
// background pan, and clicking a node switching the toggle back to Files.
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
function expect(name, actual, wanted) {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted);
  checks.push({ name, actual, wanted, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ' (wanted ' + JSON.stringify(wanted) + ')'}`);
}

await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
await page.fill('#welcome-name', 'Notes');
await page.click('.gender-option[data-gender="male"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

const NOTES = {
  'Poly Notes/mine/Alpha.md': '---\ntitle: Alpha\n---\n\nSee [[Beta]] and [[Gamma]].\n',
  'Poly Notes/mine/Beta.md': '---\ntitle: Beta\n---\n\nBack to [[Alpha]].\n',
  'Poly Notes/mine/Gamma.md': '---\ntitle: Gamma\n---\n\nLeads to [[Delta]].\n',
  'Poly Notes/mine/Delta.md': '---\ntitle: Delta\n---\n\nThe end.\n',
  'Poly Notes/work/Plan.md': '---\ntitle: Plan\n---\n\nTies [[Alpha]].\n',
};
await page.evaluate(async (notes) => {
  for (const [p, text] of Object.entries(notes)) await PH.storage.writeFile(p, text);
}, NOTES);
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-canvas', { timeout: 60000 });

// --- 1. explorer cleanup ----------------------------------------------------
const ui = await page.evaluate(() => {
  const side = document.querySelector('.notes-side');
  const head = side.querySelector('.notes-side-head');
  const toolbar = side.querySelector('.notes-toolbar');
  return {
    sidebarViewSwitch: side.querySelectorAll('[data-view]').length,
    topbarViewSwitch: document.querySelectorAll('.notes-topbar-view [data-view]').length,
    headAdds: Array.from(head.querySelectorAll('[data-notes]')).map((b) => b.dataset.notes),
    toolbarButtons: Array.from(toolbar.querySelectorAll('[data-notes]')).map((b) => b.dataset.notes),
  };
});
expect('no Files/Graph switch in the sidebar', ui.sidebarViewSwitch, 0);
expect('Files/Graph still in the top tabs', ui.topbarViewSwitch, 2);
expect('add note + folder above the tree', ui.headAdds, ['new-folder', 'new-note']);
expect('no duplicate add buttons under the tree', ui.toolbarButtons, ['sort', 'reveal', 'expand']);
await page.screenshot({ path: path.join(artifacts, 'notes-ui-explorer.png') });

// --- 2. graph opens, drag / zoom / pan --------------------------------------
await page.click('.notes-topbar-view [data-view="graph"]', { noWaitAfter: true });
await page.waitForSelector('#graph-svg', { timeout: 60000 });
await page.waitForTimeout(900);

const svgBox = await page.locator('#graph-svg').boundingBox();
const nodeBox = await page.locator('.graph-node.note').first().boundingBox();
const transformBefore = await page.locator('.graph-node.note').first().getAttribute('transform');

// Drag the node by ~90px.
await page.mouse.move(nodeBox.x + nodeBox.width / 2, nodeBox.y + nodeBox.height / 2);
await page.mouse.down();
await page.mouse.move(nodeBox.x + nodeBox.width / 2 + 90, nodeBox.y + nodeBox.height / 2 + 60, { steps: 12 });
await page.mouse.up();
await page.waitForTimeout(700);
const transformAfter = await page.locator('.graph-node.note').first().getAttribute('transform');
expect('node follows the drag', transformAfter !== transformBefore, true);

// The drift should keep running afterwards (animation still alive).
const t1 = await page.locator('.graph-node.note').first().getAttribute('transform');
await page.waitForTimeout(700);
const t2 = await page.locator('.graph-node.note').first().getAttribute('transform');
expect('graph still animating after the drag', t1 !== t2, true);

// Wheel zoom.
const vbBefore = await page.locator('#graph-svg').getAttribute('viewBox');
await page.mouse.move(svgBox.x + svgBox.width / 2, svgBox.y + svgBox.height / 2);
await page.mouse.wheel(0, -240);
await page.waitForTimeout(300);
const vbZoomed = await page.locator('#graph-svg').getAttribute('viewBox');
const wBefore = Number(vbBefore.split(' ')[2]);
const wZoomed = Number(vbZoomed.split(' ')[2]);
expect('wheel zooms in', wZoomed < wBefore, true);

// Pan by dragging empty background.
await page.mouse.move(svgBox.x + 30, svgBox.y + svgBox.height - 30);
await page.mouse.down();
await page.mouse.move(svgBox.x + 130, svgBox.y + svgBox.height - 80, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(300);
const vbPanned = await page.locator('#graph-svg').getAttribute('viewBox');
expect('background drag pans', vbPanned !== vbZoomed, true);
await page.screenshot({ path: path.join(artifacts, 'notes-graph-interactions.png') });

// --- 3. clicking a node returns to Files ------------------------------------
// The node is always drifting, so Playwright's stability check can never settle.
// Click the dot itself: the group's bounding box also covers the label, and its
// centre falls in the empty gap between the two.
await page.locator('.graph-node.note circle').first().click({ force: true });
await page.waitForTimeout(1200);
const afterClick = await page.evaluate(() => ({
  view: PH.state.notes.view,
  filesOn: document.querySelector('.notes-topbar-view [data-view="files"]').classList.contains('on'),
  graphOn: document.querySelector('.notes-topbar-view [data-view="graph"]').classList.contains('on'),
  editorVisible: !!document.querySelector('.note-editor'),
}));
expect('clicking a node switches to Files', afterClick.view, 'note');
expect('Files tab is highlighted', afterClick.filesOn, true);
expect('Graph tab is no longer highlighted', afterClick.graphOn, false);
expect('the note is open', afterClick.editorVisible, true);

// --- 4. mobile ---------------------------------------------------------------
await page.setViewportSize({ width: 390, height: 844 });
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="notes"]');
await page.waitForSelector('#notes-canvas', { timeout: 60000 });
const mobile = await page.evaluate(() => ({
  topbarSwitch: document.querySelectorAll('.notes-topbar-view [data-view]').length,
  isVisible: (() => {
    const el = document.querySelector('.notes-topbar-view');
    return !!el && el.getBoundingClientRect().width > 0;
  })(),
  overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
}));
expect('mobile keeps the top-tab switch visible', mobile.topbarSwitch === 2 && mobile.isVisible, true);
expect('mobile has no horizontal overflow', mobile.overflow, false);
await page.screenshot({ path: path.join(artifacts, 'notes-ui-mobile.png') });

if (errors.length) errors.slice(0, 6).forEach((e) => console.log(`   ! pageerror: ${e}`));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
fs.writeFileSync(path.join(__dirname, 'notes-ui-report.json'), JSON.stringify({ checks, errors }, null, 2));

await browser.close();
server.close();
console.log(failed.length ? 'NOTES UI FAILED' : 'NOTES UI PASSED');
process.exit(failed.length ? 1 : 0);
