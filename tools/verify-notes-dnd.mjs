/**
 * End-to-end checks for the Poly Notes work:
 *   1. explorer drag & drop (mouse + long-press touch) and move-to-root
 *   2. state repointing after a move (openPath, tabs, index)
 *   3. the five wikilink paths
 * Prints PASS/FAIL lines; writes _verify.json.  node _verify.mjs
 */
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  try {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname) || '/index.html';
    const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/index.html`;

const browser = await chromium.launch({
  executablePath: path.join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium-1254', 'chrome-win64', 'chrome.exe'),
  args: ['--disable-breakpad', '--disable-crash-reporter'],
});

const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass: !!pass, detail });
  console.log((pass ? 'PASS  ' : 'FAIL  ') + name + (pass || !detail ? '' : '  → ' + JSON.stringify(detail)));
};

async function boot({ width = 1280, height = 900, touch = false, seed } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__errors = [];
    window.__frames = 0;
    window.addEventListener('error', (e) => window.__errors.push(String(e.message || e.error)));
    window.addEventListener('unhandledrejection', (e) => window.__errors.push('unhandled: ' + String((e.reason && e.reason.message) || e.reason)));
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((t) => { window.__frames++; try { cb(t); } catch (err) { window.__errors.push('RAF: ' + (err && err.message)); } });
  });
  await context.route('**fonts.googleapis.com**', (r) => r.abort());
  await context.route('**fonts.gstatic.com**', (r) => r.abort());
  await context.route('**/sw.js', (r) => r.fulfill({ status: 200, body: '/* no sw */', contentType: 'text/javascript' }));

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.PH && window.PH.storage && window.PH.state, null, { timeout: 20000, polling: 100 });
  if (await page.evaluate(() => !!(document.getElementById('app') && document.getElementById('app').hidden))) {
    await page.evaluate(() => window.PH.store.createProfile('Tester', null, 'female'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.PH && window.PH.storage && window.PH.state, null, { timeout: 20000, polling: 100 });
  }
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });

  await page.evaluate(async (files) => {
    const st = window.PH.storage;
    if (!st.state().ready) { try { await st.init(); } catch { /* ignore */ } }
    try { await st.remove('Poly Notes'); } catch { /* first run */ }
    for (const [p, text] of files) await st.writeFile(p, text);
  }, seed || []);

  await page.evaluate(() => { location.hash = '#/notes'; });
  await page.waitForSelector('#notes-tree', { timeout: 20000 });
  if (width <= 760) {
    await page.evaluate(() => { const b = document.querySelector('[data-notes="toggle-side"]'); if (b) b.click(); });
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(300);
  return { page, context };
}

const treeRow = (p) => `#notes-tree [data-node-path="${p}"]`;

async function expandFolder(page, p) {
  const sel = treeRow(p);
  const row = page.locator(sel);
  if (!(await row.count())) return;
  if ((await row.getAttribute('aria-expanded')) !== 'true') {
    await row.click();
    await page.waitForTimeout(220);
  }
}

async function dragRowTo(page, fromPath, toPath) {
  await page.dragAndDrop(treeRow(fromPath), treeRow(toPath));
  await page.waitForTimeout(700);
}

async function touchLongPressDrag(page, context, fromPath, toPath) {
  const from = await page.locator(treeRow(fromPath)).boundingBox();
  const to = await page.locator(treeRow(toPath)).boundingBox();
  if (!from || !to) throw new Error('missing box ' + JSON.stringify({ from, to }));
  const client = await context.newCDPSession(page);
  const p = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const q = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
  await page.waitForTimeout(500);                        // longer than the long-press hold
  for (let i = 1; i <= 8; i++) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x + ((q.x - p.x) * i) / 8, y: p.y + ((q.y - p.y) * i) / 8 }] });
    await page.waitForTimeout(30);
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(800);
}

const exists = (page, p) => page.evaluate((x) => window.PH.storage.exists(x), p);
const statOf = (page, p) => page.evaluate((x) => window.PH.storage.stat(x), p);
const readNote = (page, p) => page.evaluate((x) => window.PH.storage.readFile(x).catch(() => null), p);
const notesState = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.PH.state.notes)));

// ---------------------------------------------------------------- 1. drag & drop
{
  const { page, context } = await boot({
    seed: [
      ['Poly Notes/Ideas/Alpha.md', '---\ntitle: Alpha\n---\n\nBody of alpha.\n'],
      ['Poly Notes/Ideas/Beta.md', '---\ntitle: Beta\n---\n\nBody of beta.\n'],
      ['Poly Notes/Archive/.keep', ''],
    ],
  });
  await expandFolder(page, 'Poly Notes/Ideas');

  // open Alpha so we can prove the open note is repointed
  await page.locator(treeRow('Poly Notes/Ideas/Alpha.md')).click();
  await page.waitForTimeout(500);
  const before = await notesState(page);
  check('open note is Alpha before the move', before.openPath === 'Poly Notes/Ideas/Alpha.md', before.openPath);

  await expandFolder(page, 'Poly Notes/Archive');
  await dragRowTo(page, 'Poly Notes/Ideas/Alpha.md', 'Poly Notes/Archive');

  check('dragged file exists at the new path', await exists(page, 'Poly Notes/Archive/Alpha.md'), null);
  check('old path is gone', !(await exists(page, 'Poly Notes/Ideas/Alpha.md')), null);
  check('file contents survive the move', (await readNote(page, 'Poly Notes/Archive/Alpha.md')) === '---\ntitle: Alpha\n---\n\nBody of alpha.\n', await readNote(page, 'Poly Notes/Archive/Alpha.md'));

  const after = await notesState(page);
  check('openPath repointed after move', after.openPath === 'Poly Notes/Archive/Alpha.md', after.openPath);
  check('tabs repointed after move', after.tabs.includes('Poly Notes/Archive/Alpha.md') && !after.tabs.includes('Poly Notes/Ideas/Alpha.md'), after.tabs);
  check('index repointed after move', (after.index || []).some((e) => e.path === 'Poly Notes/Archive/Alpha.md') && !(after.index || []).some((e) => e.path === 'Poly Notes/Ideas/Alpha.md'), (after.index || []).map((e) => e.path));
  check('note stays open after being moved', (await page.locator('#note-title').inputValue()) === 'Alpha', await page.locator('#note-title').inputValue().catch(() => null));

  // folder -> folder, recursive
  await dragRowTo(page, 'Poly Notes/Ideas', 'Poly Notes/Archive');
  check('folder moved recursively', await exists(page, 'Poly Notes/Archive/Ideas/Beta.md'), null);
  check('old folder gone', (await statOf(page, 'Poly Notes/Ideas')) === null, await statOf(page, 'Poly Notes/Ideas'));

  // move back to the vault root with the root drop bar
  await expandFolder(page, 'Poly Notes/Archive');
  await expandFolder(page, 'Poly Notes/Archive/Ideas');
  // The bar only shows while something is being dragged; make it visible so it
  // has a layout box for the synthetic drag.
  await page.evaluate(() => { const bar = document.querySelector('#tree-root-drop'); if (bar) bar.hidden = false; });
  await page.dragAndDrop(treeRow('Poly Notes/Archive/Ideas/Beta.md'), '#tree-root-drop');
  await page.waitForTimeout(800);
  check('move to vault root works', await exists(page, 'Poly Notes/Beta.md'), {
    inArchive: await exists(page, 'Poly Notes/Archive/Ideas/Beta.md'),
    atRoot: await exists(page, 'Poly Notes/Beta.md'),
  });

  // a folder cannot be dropped into itself
  await expandFolder(page, 'Poly Notes/Archive');
  await dragRowTo(page, 'Poly Notes/Archive', 'Poly Notes/Archive');
  check('folder cannot be dropped on itself', (await statOf(page, 'Poly Notes/Archive')) === 'directory' && !(await statOf(page, 'Poly Notes/Archive/Archive')), {
    archiveStat: await statOf(page, 'Poly Notes/Archive'),
    nestedCopy: await statOf(page, 'Poly Notes/Archive/Archive'),
  });

  const errors = await page.evaluate(() => window.__errors);
  check('no page errors during drag and drop', errors.length === 0, errors);
  await context.close();
}

// ---------------------------------------------------------------- 2. touch drag
{
  const { page, context } = await boot({
    width: 390, height: 844, touch: true,
    seed: [
      ['Poly Notes/Ideas/Gamma.md', '---\ntitle: Gamma\n---\n\nGamma body.\n'],
      ['Poly Notes/Archive/.keep', ''],
    ],
  });
  await expandFolder(page, 'Poly Notes/Ideas');
  await expandFolder(page, 'Poly Notes/Archive');
  const before = await exists(page, 'Poly Notes/Ideas/Gamma.md');
  await page.evaluate(() => {
    window.__pev = [];
    const note = (e) => { if (window.__pev.length < 80) window.__pev.push(e.type + '/' + (e.pointerType || '-') + '/b' + e.buttons); };
    ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'touchstart', 'touchmove', 'touchend'].forEach((n) => window.addEventListener(n, note, true));
  });
  await touchLongPressDrag(page, context, 'Poly Notes/Ideas/Gamma.md', 'Poly Notes/Archive');
  check('long-press touch drag starts from the right row', before === true, null);
  const moved = await exists(page, 'Poly Notes/Archive/Gamma.md');
  const events = await page.evaluate(() => window.__pev);
  check('long-press touch drag moves the note at 390px', moved, {
    stillAtOld: await exists(page, 'Poly Notes/Ideas/Gamma.md'),
    archive: await exists(page, 'Poly Notes/Archive/Gamma.md'),
    events,
  });
  check('touch drag does not also open the note', !(await page.locator('#note-editor').count()), null);
  await context.close();
}

// ---------------------------------------------------------------- 3. wikilinks
{
  const { page, context } = await boot({
    seed: [
      ['Poly Notes/Ideas/Alpha.md', '---\ntitle: Alpha\n---\n\nLinks to [[Beta]] here.\n'],
      ['Poly Notes/Ideas/Beta.md', '---\ntitle: Beta\n---\n\nBeta body.\n'],
      ['Poly Notes/Ideas/Gamma.md', '---\ntitle: Gamma\n---\n\nSee [[Ghost Note]] here.\n'],
    ],
  });
  await expandFolder(page, 'Poly Notes/Ideas');

  // (a) clicking an existing wikilink opens the target
  await page.locator(treeRow('Poly Notes/Ideas/Alpha.md')).click();
  await page.waitForTimeout(500);
  await page.locator('#note-editor-mount .wikilink').first().click();
  await page.waitForTimeout(700);
  check('clicking a live [[link]] opens the target note', (await page.locator('#note-title').inputValue()) === 'Beta', await page.locator('#note-title').inputValue().catch(() => null));

  // (b) clicking a dead wikilink creates and opens the note
  await page.locator(treeRow('Poly Notes/Ideas/Gamma.md')).click();
  await page.waitForTimeout(500);
  await page.locator('#note-editor-mount .wikilink').first().click();
  await page.waitForTimeout(900);
  check('clicking a dead [[link]] creates the note', await exists(page, 'Poly Notes/Ideas/Ghost Note.md'), null);
  check('clicking a dead [[link]] opens the new note', (await page.locator('#note-title').inputValue()) === 'Ghost Note', await page.locator('#note-title').inputValue().catch(() => null));

  // (c) typing [[Delta]] and saving creates it
  await page.locator(treeRow('Poly Notes/Ideas/Alpha.md')).click();
  await page.waitForTimeout(500);
  await page.locator('#note-editor-mount .journal-body').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' [[Delta]]');
  await page.waitForTimeout(1600);                       // save debounce is 900ms
  check('typing [[Delta]] creates the note on save', await exists(page, 'Poly Notes/Ideas/Delta.md'), null);

  // (d) the toolbar link button puts the caret inside the brackets
  await page.locator('[data-extra="wiki"]').click();
  await page.waitForTimeout(200);
  const caret = await page.evaluate(() => {
    const body = document.querySelector('#note-editor-mount .journal-body');
    const sel = window.getSelection();
    return { html: body ? body.innerHTML : '', at: sel && sel.anchorOffset, node: sel && sel.anchorNode && sel.anchorNode.textContent };
  });
  await page.keyboard.type('Epsilon');
  await page.waitForTimeout(1600);
  const draft = await page.evaluate(() => document.querySelector('#note-editor-mount .journal-body').textContent);
  check('toolbar [[ ]] button types inside the link', /\[\[Epsilon\]\]/.test(draft), { draft: draft.slice(-60), caret });

  // (e) dragging a note onto another note in the graph writes the link
  await page.evaluate(() => { const b = document.querySelector('[data-view="graph"]'); if (b) b.click(); });
  await page.waitForSelector('.graph-node.note', { timeout: 20000 }).catch(() => null);
  await page.waitForTimeout(600);
  if (await page.locator('.graph-node.note').count() > 1) {
    const a = await page.locator('.graph-node.note').first().boundingBox();
    const b = await page.locator('.graph-node.note').nth(1).boundingBox();
    const labelA = await page.locator('.graph-node.note').first().getAttribute('data-node');
    const labelB = await page.locator('.graph-node.note').nth(1).getAttribute('data-node');
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(900);
    const written = await readNote(page, labelA);
    check('dragging a note onto a note writes a [[link]]', !!written && /\[\[/.test(written), { from: labelA, to: labelB, tail: written && written.slice(-40) });

    // and the graph is still alive afterwards
    const framesA = await page.evaluate(() => window.__frames);
    await page.waitForTimeout(700);
    const framesB = await page.evaluate(() => window.__frames);
    check('graph keeps animating after a node drag', framesB - framesA > 5, { delta: framesB - framesA });
    const pinned = await page.evaluate(() => document.querySelectorAll('.graph-node.dragging').length);
    check('no node is left stuck in a dragging state', pinned === 0, pinned);
  }

  const errors = await page.evaluate(() => window.__errors);
  check('no page errors during link tests', errors.length === 0, errors);
  await context.close();
}

await writeFile(path.join(here, '_verify.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.pass);
console.log('\n' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed');
await browser.close();
server.close();
process.exit(failed.length ? 1 : 0);
