// Seeds a small note vault, then checks the Poly Notes graph: does it draw,
// is it framed to fit, and does it animate (including under reduced motion)?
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
console.log(`serving=${base} chromium=${browser.version()}`);

const NOTES = {
  'Poly Notes/mine/Alpha.md': '---\ntitle: Alpha\n---\n\nThe start. See [[Beta]] and [[Gamma]].\n',
  'Poly Notes/mine/Beta.md': '---\ntitle: Beta\n---\n\nBuilds on [[Alpha]].\n',
  'Poly Notes/mine/Gamma.md': '---\ntitle: Gamma\n---\n\nLeads to [[Delta]].\n',
  'Poly Notes/mine/Delta.md': '---\ntitle: Delta\n---\n\nThe end of the chain.\n',
  'Poly Notes/work/Plan.md': '---\ntitle: Plan\n---\n\nTies back to [[Alpha]] and [[Delta]].\n',
  'Poly Notes/work/Review.md': '---\ntitle: Review\n---\n\nChecks [[Plan]].\n',
};

async function newSession(options) {
  const context = await browser.newContext(Object.assign({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, options || {}));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).split('\n')[0]));
  await page.route('**/*', (r) => {
    const url = r.request().url();
    if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return r.continue();
    return r.abort();
  });
  await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
  await page.fill('#welcome-name', 'Graph');
  await page.click('.gender-option[data-gender="male"]');
  await page.click('[data-create-workspace]');
  await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
  return { context, page, errors };
}

async function seed(page) {
  return page.evaluate(async (notes) => {
    for (const [p, text] of Object.entries(notes)) await PH.storage.writeFile(p, text);
    return Object.keys(notes).length;
  }, NOTES);
}

async function openGraph(page) {
  await page.click('.nav-item[data-route="notes"]');
  await page.waitForSelector('#notes-canvas', { timeout: 60000 });
  const graphBtn = await page.$('.notes-topbar-view [data-view="graph"]');
  if (graphBtn) await graphBtn.click({ noWaitAfter: true });
  else await page.click('[data-view="graph"]', { noWaitAfter: true });
  await page.waitForSelector('#graph-svg', { timeout: 60000 });
  await page.waitForTimeout(900);
}

async function measure(page) {
  return page.evaluate(async () => {
    const svg = document.querySelector('#graph-svg');
    const vb = svg.getAttribute('viewBox').split(' ').map(Number);
    const nodes = svg.querySelectorAll('.graph-node').length;
    const edges = svg.querySelectorAll('.graph-edge').length;
    const notes = svg.querySelectorAll('.graph-node.note').length;
    const labelsOn = svg.classList.contains('labels-on');
    const firstNote = svg.querySelector('.graph-node.note circle');
    const readR = () => (firstNote ? firstNote.getAttribute('r') : null);
    const r1 = readR();
    const t1 = svg.querySelector('.graph-node.note').getAttribute('transform');
    await new Promise((r) => setTimeout(r, 900));
    const r2 = readR();
    const t2 = svg.querySelector('.graph-node.note').getAttribute('transform');
    const canvas = document.getElementById('notes-canvas').getBoundingClientRect();
    return {
      viewBox: vb, nodes, edges, notes, labelsOn,
      radiusBefore: r1, radiusAfter: r2, transformBefore: t1, transformAfter: t2,
      radiusAnimated: r1 !== r2, positionAnimated: t1 !== t2,
      canvas: { w: Math.round(canvas.width), h: Math.round(canvas.height) },
      zoom: +(canvas.width / vb[2]).toFixed(2),
    };
  });
}

function report(tag, info, errors) {
  console.log(`[${tag}] nodes=${info.nodes} (notes=${info.notes}) edges=${info.edges} labels=${info.labelsOn}`);
  console.log(`   viewBox=${info.viewBox.join(', ')} canvas=${info.canvas.w}x${info.canvas.h} zoom=${info.zoom}`);
  console.log(`   animated: radius ${info.radiusAnimated ? 'YES' : 'no'} (${info.radiusBefore}->${info.radiusAfter})  position ${info.positionAnimated ? 'YES' : 'no'}`);
  if (errors.length) errors.slice(0, 5).forEach((e) => console.log(`   ! ${e}`));
}

// 1. Desktop, normal motion.
const desktop = await newSession();
console.log(`seeded ${await seed(desktop.page)} notes`);
await desktop.page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await desktop.page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await openGraph(desktop.page);
const dInfo = await measure(desktop.page);
report('desktop', dInfo, desktop.errors);
await desktop.page.screenshot({ path: path.join(artifacts, 'notes-graph-desktop.png') });

// 2. Mobile viewport.
await desktop.page.setViewportSize({ width: 390, height: 844 });
await desktop.page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await desktop.page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await openGraph(desktop.page);
const mInfo = await measure(desktop.page);
report('mobile', mInfo, desktop.errors);
await desktop.page.screenshot({ path: path.join(artifacts, 'notes-graph-mobile.png') });
await desktop.context.close();

// 3. Reduced motion: the old build drew nothing at all in this mode.
const reduced = await newSession({ reducedMotion: 'reduce' });
await seed(reduced.page);
await reduced.page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await reduced.page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await openGraph(reduced.page);
const rInfo = await measure(reduced.page);
report('reduced-motion', rInfo, reduced.errors);
await reduced.context.close();

await browser.close();
server.close();
console.log('DONE');
