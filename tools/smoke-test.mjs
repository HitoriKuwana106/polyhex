// Proves Playwright + Chromium work against this project.
// Serves the repo, loads it headless at two viewports, and drives a real interaction.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, waitForAppReady } from './serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });

let engine = 'playwright';
let playwright;
try {
  playwright = await import('playwright');
} catch {
  engine = 'playwright-core';
  playwright = await import('playwright-core');
}
const { chromium } = playwright;
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'node_modules', engine, 'package.json'), 'utf8'));

const served = [];
const { server, port } = await startServer(root, (p) => served.push(p));
const base = `http://127.0.0.1:${port}`;
console.log(`engine=${engine}@${pkg.version}`);
console.log(`node=${process.version}`);
console.log(`serving=${base}`);

const browser = await chromium.launch({ headless: true });
console.log(`chromium=${browser.version()}`);

const results = [];

async function capture(name, viewport) {
  const sink = { errors: [], failures: [], external: [] };
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();

  page.on('pageerror', (e) => sink.errors.push(`pageerror: ${String(e.message).split('\n')[0]}`));
  page.on('console', (m) => { if (m.type() === 'error') sink.errors.push(`console: ${m.text().slice(0, 160)}`); });
  page.on('requestfailed', (r) => sink.failures.push(`${r.failure()?.errorText}: ${r.url().slice(0, 90)}`));

  // The app pulls Google Fonts; block anything not local so load can't stall on a third party.
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    sink.external.push(url);
    return route.abort();
  });

  const t0 = Date.now();
  const resp = await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  const status = resp ? resp.status() : null;
  await waitForAppReady(page);
  const bootMs = Date.now() - t0;
  await page.waitForTimeout(1200);

  const out = path.join(artifacts, `playwright-smoke-${name}.png`);
  await page.screenshot({ path: out });

  const info = await page.evaluate(() => ({
    title: document.title,
    welcomeVisible: !document.getElementById('welcome').hidden,
    appVisible: !document.getElementById('app').hidden,
    bodyChars: document.body.innerText.trim().length,
    nodes: document.querySelectorAll('*').length,
    webgl: (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } })(),
  }));

  results.push({ name, viewport, status, bootMs, screenshot: out, ...sink, ...info });
  console.log(`[${name}] status=${status} boot=${bootMs}ms welcome=${info.welcomeVisible} app=${info.appVisible} nodes=${info.nodes} textChars=${info.bodyChars} webgl=${info.webgl} errors=${sink.errors.length} failedReq=${sink.failures.length} blockedExt=${sink.external.length}`);
  sink.errors.slice(0, 5).forEach((e) => console.log(`   ! ${e}`));
  sink.failures.slice(0, 5).forEach((f) => console.log(`   x ${f}`));
  return { page, context };
}

const mobile = await capture('mobile', { width: 390, height: 844 });
await mobile.context.close();

const desktop = await capture('desktop', { width: 1440, height: 900 });
try {
  await desktop.page.fill('#welcome-name', 'Marcus');
  // create() refuses to run unless a body model is explicitly chosen.
  await desktop.page.click('.gender-option[data-gender="male"]');
  console.log(`[workspace] body model aria-checked=${await desktop.page.getAttribute('.gender-option[data-gender="male"]', 'aria-checked')}`);
  await desktop.page.click('[data-create-workspace]');
  await desktop.page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 60000 });
  await desktop.page.waitForTimeout(1500);

  const wsOut = path.join(artifacts, 'playwright-smoke-workspace.png');
  await desktop.page.screenshot({ path: wsOut });
  const ws = await desktop.page.evaluate(() => ({
    hash: location.hash,
    navItems: document.querySelectorAll('.nav-item').length,
    textChars: document.body.innerText.trim().length,
  }));
  console.log(`[workspace] hash="${ws.hash}" navItems=${ws.navItems} textChars=${ws.textChars}`);
  results.push({ name: 'workspace', screenshot: wsOut, ...ws });
} catch (e) {
  console.log(`[workspace] interaction failed: ${String(e.message).split('\n')[0]}`);
  results.push({ name: 'workspace', error: String(e.message).split('\n')[0] });
}
await desktop.context.close();

await browser.close();
server.close();

const failures = results.filter((r) => r.error);
console.log(`server handled ${served.length} requests`);
fs.writeFileSync(path.join(__dirname, 'smoke-report.json'), JSON.stringify(results, null, 2));

if (failures.length) {
  console.log(`SMOKE TEST FAILED (${failures.length} step(s))`);
  process.exit(1);
}
console.log('SMOKE TEST PASSED');
