// Diagnostics for the three reported bugs, driven over the DevTools protocol so
// they run without the Playwright npm package:
//   1. switching Poly Notes notes feels like it loads for 0.4-1s
//   2. a journal with a handwritten page shows "has journal" but opens empty
//   3. notes that live in an older folder are invisible after the spaces update
//
// Run: node verify-bugs3.mjs      (from tools/)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';
import { launch } from './cdp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const { server, port } = await startServer(root);
const base = `http://127.0.0.1:${port}`;
const browser = await launch({ port: 9333 + Math.floor(Math.random() * 200) });

const results = [];
const liveLog = path.join(os.tmpdir(), 'polyhex-bugs3.log');
function report(name, detail) {
  results.push({ name, detail });
  console.log(`${name}  ${detail}`);
  /* Written as it happens: a redirected stdout is block-buffered, so a crash
     half-way would otherwise hide every measurement. */
  try { fs.appendFileSync(liveLog, `${name}  ${detail}\n`); } catch (e) { /* best effort */ }
}
try { fs.writeFileSync(liveLog, ''); } catch (e) { /* best effort */ }

try {
  report('phase', 'browser up on ' + base);
  await browser.goto(base + '/');
  await browser.waitFor('!!document.getElementById("welcome")', 120000);
  report('phase', 'welcome screen rendered');
  // A stale offline shell would measure the old build, not this one.
  await browser.evaluate(async () => {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch (e) { /* no worker yet */ }
  });

  await browser.evaluate(() => { PH.store.createProfile('Bugs', null, 'male'); });
  await browser.goto(base + '/');
  report('phase', 'workspace created');
  await browser.evaluate(async () => {
    if (!PH.storage.state().ready) { try { await PH.storage.connectPrivate(); } catch (e) { /* reported below */ } }
  });
  await browser.waitFor('!document.getElementById("app").hidden', 120000);
  report('phase', 'app booted, storage=' + JSON.stringify(await browser.evaluate(() => PH.storage.state())));

  // -------------------------------------------------------------- bug 1 -----
  const bodies = Array.from({ length: 40 }, (_, n) =>
    Array.from({ length: 6 }, (_, i) => `Paragraph ${i} of note ${n}. ` + 'word '.repeat(40)).join('\n\n'));
  await browser.evaluate(async (bodies) => {
    for (let i = 0; i < bodies.length; i++) {
      await PH.storage.writeFile(
        'Poly Notes/Main/Note ' + String(i).padStart(2, '0') + '.md',
        '---\ntitle: "Note ' + i + '"\n---\n\n' + bodies[i]
      );
    }
    await PH.pages.notes.loadTree();
  }, bodies);

  await browser.evaluate(() => { location.hash = '#/notes'; });
  await browser.waitFor('document.querySelectorAll("#notes-tree [data-open-note]").length > 5', 60000);

  const timing = await browser.evaluate(async () => {
    const marks = { readFile: 0, saveNow: 0, saves: 0, markdown: 0, create: 0 };
    const wrapAsync = (obj, key, slot) => {
      const orig = obj[key];
      obj[key] = async function () {
        const s = performance.now();
        try { return await orig.apply(this, arguments); }
        finally { marks[slot] += performance.now() - s; }
      };
    };
    const wrapSync = (obj, key, slot) => {
      const orig = obj[key];
      obj[key] = function () {
        const s = performance.now();
        try { return orig.apply(this, arguments); }
        finally { marks[slot] += performance.now() - s; marks[slot + 's'] = (marks[slot + 's'] || 0) + 1; }
      };
    };
    wrapAsync(PH.storage, 'readFile', 'readFile');
    wrapSync(PH.store, 'saveNow', 'saveNow');
    wrapSync(PH.editor, 'markdownToHtml', 'markdown');
    wrapSync(PH.editor, 'create', 'create');

    const paths = Array.from(document.querySelectorAll('#notes-tree [data-open-note]')).map((el) => el.dataset.openNote);
    const samples = [];
    for (let i = 0; i < 12; i++) {
      const target = paths[(i + 1) % paths.length];
      const t0 = performance.now();
      await PH.pages.notes.openNote(target, { skipHistory: true });
      const domDone = performance.now() - t0;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      samples.push({ domDone, painted: performance.now() - t0 });
    }
    await new Promise((r) => setTimeout(r, 1500));
    const painted = samples.map((s) => s.painted).sort((a, b) => a - b);
    return {
      median: Math.round(painted[Math.floor(painted.length / 2)]),
      max: Math.round(painted[painted.length - 1]),
      samples: samples.map((s) => Math.round(s.painted)),
      marks,
    };
  });
  report('note switch median/max ms', `${timing.median} / ${timing.max}  samples=${JSON.stringify(timing.samples)}`);
  report('  cost split ms', JSON.stringify({
    readFile: Math.round(timing.marks.readFile),
    saveCalls: timing.marks.saves,
    saveNow: Math.round(timing.marks.saveNow),
    markdownToHtml: Math.round(timing.marks.markdown),
    editorCreate: Math.round(timing.marks.create),
  }));

  // -------------------------------------------------------------- bug 2 -----
  await browser.evaluate(async () => {
    const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
    await PH.storage.writeBinary('Journals/assets/2026-11-20-page.jpg', PH.storage.dataURLToBlob(jpeg));
    await PH.storage.writeFile('Journals/2026-11-20.md',
      '---\ntitle: "A day"\ndate: 2026-11-20\nmoods:\n  - label: "calm"\n    emoji: "•"\n    time: "10:00"\n---\n\nDear diary, this is the entry.\n\n![Handwritten page](<Journals/assets/2026-11-20-page.jpg>)\n');
  });
  await browser.evaluate(() => { location.hash = '#/calendar'; });
  await browser.waitFor('.cal-views', 60000);
  await browser.evaluate(() => { PH.cal.state().view = 'monthly'; PH.cal.state().date = '2026-11-20'; PH.store.commit(); PH.cal.repaint(); });
  await browser.waitFor('!!document.querySelector(\'.cal-cell[data-day="2026-11-20"]\')', 60000);
  await new Promise((r) => setTimeout(r, 1500));
  report('calendar cell 2026-11-20', JSON.stringify(await browser.evaluate(() => document.querySelector('.cal-cell[data-day="2026-11-20"]').innerText.replace(/\n/g, ' | '))));

  const journal = await browser.evaluate(async () => {
    const opened = await PH.editor.openJournal('2026-11-20');
    await new Promise((r) => setTimeout(r, 900));
    const el = document.querySelector('#journal-editor');
    const bodyEl = el ? el.querySelector('.journal-body') : null;
    const imgs = bodyEl ? Array.from(bodyEl.querySelectorAll('img')) : [];
    const out = {
      opened: !!opened,
      text: bodyEl ? (bodyEl.textContent || '').trim().slice(0, 60) : '',
      images: imgs.length,
      src: imgs.map((i) => (i.getAttribute('src') || '').slice(0, 20)),
      loaded: imgs.map((i) => i.complete && i.naturalWidth > 0),
      thumbs: document.querySelectorAll('#journal-images img').length,
      savedFile: await PH.storage.readFile('Journals/2026-11-20.md').then((t) => /data-src|page\.jpg/.test(t)).catch(() => false),
    };
    if (opened && opened.close) opened.close();
    return out;
  });
  report('journal body', JSON.stringify(journal));

  // -------------------------------------------------------------- bug 3 -----
  report('storage layout before reload', JSON.stringify(await browser.evaluate(async () => {
    await PH.storage.writeFile('Poly Notes/A note I wrote in May.md', '---\ntitle: "A note I wrote in May"\n---\n\nStill here.\n');
    await PH.storage.writeFile('Poly Notes/Journals/2026-05-02.md', '---\ntitle: "May journal"\n---\n\nOld words.\n');
    return {
      polyNotes: await PH.storage.readDir('Poly Notes').then((list) => list.map((e) => e.name + (e.kind === 'directory' ? '/' : ''))),
      space: (PH.state.spaces.find((s) => s.id === PH.state.activeSpaceId) || {}).folder,
      layout: PH.state.spaceLayout,
    };
  })));

  await browser.goto(base + '/');
  await browser.waitFor('!document.getElementById("app").hidden', 120000);
  await browser.evaluate(() => { location.hash = '#/notes'; });
  await browser.waitFor('!!document.getElementById("notes-tree")', 60000);
  await new Promise((r) => setTimeout(r, 2500));
  const tree = await browser.evaluate(() => document.getElementById('notes-tree').innerText.replace(/\n/g, ' | ').slice(0, 300));
  report('explorer after reload', JSON.stringify(tree));
  report('old-root note is visible', String(await browser.evaluate(() => /A note I wrote in May/.test(document.getElementById('notes-tree').innerText))));
  report('old journal folder is readable', String(await browser.evaluate(async () => {
    const raw = await PH.storage.readFileDeep('Journals/2026-05-02.md').then((t) => t).catch(() => '');
    return /Old words/.test(raw);
  })));
} catch (error) {
  report('FAILED', String(error.message || error));
} finally {
  if (browser.logs.length) browser.logs.slice(0, 8).forEach((l) => console.log('   ! ' + l));
  await browser.close();
  server.close();
}
