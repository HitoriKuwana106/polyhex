// Regression check for the "Poly Notes is inaccessible / Spaces could not be
// prepared" report: a space whose folder is missing (interrupted move, folder
// picked again, storage evicted) must still open, and notes that are still at
// the Poly Notes root must stay visible.
//
// Run: node verify-inaccessible.mjs      (from tools/)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';
import { launch } from './cdp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const liveLog = path.join(os.tmpdir(), 'polyhex-inaccessible.log');
try { fs.writeFileSync(liveLog, ''); } catch (e) { /* best effort */ }
function report(name, detail) {
  console.log(`${name}  ${detail}`);
  try { fs.appendFileSync(liveLog, `${name}  ${detail}\n`); } catch (e) { /* best effort */ }
}

const { server, port } = await startServer(root);
const base = `http://127.0.0.1:${port}`;
const browser = await launch({ port: 9600 + Math.floor(Math.random() * 200), cpu: 1 });

let nav = 0;
/* A fresh document every time: navigating to the same URL with only a hash
   change is a same-document jump, so the app would never boot again. */
async function openNotes() {
  nav += 1;
  await browser.goto(`${base}/?run=${nav}#/notes`);
  await browser.waitFor('!!window.PH && !!PH.storage', 120000);
  try { await browser.waitFor('PH.storage.state().ready', 60000); } catch (e) { /* reported by caller */ }
}

let failed = 0;
function check(name, ok, detail) {
  if (!ok) failed += 1;
  report(ok ? 'PASS' : 'FAIL', name + (detail ? '  ' + detail : ''));
}

async function treeState() {
  await browser.waitFor('!!document.querySelector("#notes-shell") || document.body.innerText.includes("could not be")', 60000).catch(() => false);
  await browser.waitFor('document.querySelectorAll("#notes-tree [data-open-note]").length > 0', 20000).catch(() => false);
  return browser.evaluate(() => ({
    wall: document.body.innerText.includes('Spaces could not be prepared') || document.body.innerText.includes('spaces folder could not be set up'),
    shell: !!document.querySelector('#notes-shell'),
    tree: (document.querySelector('#notes-tree') || {}).innerText || '',
    layout: PH.state.spaceLayout,
    space: (PH.state.spaces[0] || {}).folder,
  }));
}

try {
  await browser.goto(base + '/?run=0#/notes');
  await browser.waitFor('!!document.getElementById("welcome")', 120000);
  await browser.evaluate(async () => {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch (e) { /* no worker yet */ }
  });
  await browser.evaluate(() => { PH.store.createProfile('Broken', null, 'male'); });
  await openNotes();
  const boot = await browser.evaluate(() => ({
    app: !document.getElementById('app').hidden,
    ready: PH.storage.state(),
  }));
  report('phase', 'booted ' + JSON.stringify(boot));
  if (!boot.app || !boot.ready.ready) throw new Error('app did not boot: ' + JSON.stringify(boot));

  /* Shape 1 — the reported state: the space points at "Poly Notes/Main", that
     folder is not on the device, and the notes are still at the vault root. */
  await browser.evaluate(async () => {
    await PH.storage.mkdir('Poly Notes');
    await PH.storage.writeFile('Poly Notes/Old note.md', '# Old note\n\nwritten before the update');
    PH.state.spaces = [{ id: 'space_default', name: 'Main', folder: 'Poly Notes/Main' }];
    PH.state.activeSpaceId = 'space_default';
    PH.state.spaceLayout = 'nested';
    PH.store.saveNow();
  });
  await openNotes();
  const first = await treeState();
  check('vault opens instead of the error screen when the space folder is gone', first.shell && !first.wall, JSON.stringify(first));
  check('note still at the root is listed', first.tree.includes('Old note'), 'tree=' + JSON.stringify(first.tree));

  /* Shape 2 — the space folder exists but is empty and the move never finished. */
  await browser.evaluate(async () => {
    await PH.storage.mkdir('Poly Notes/Main');
    PH.state.spaces = [{ id: 'space_default', name: 'Main', folder: 'Poly Notes/Main' }];
    PH.state.spaceLayout = 'nested';
    PH.store.saveNow();
  });
  await openNotes();
  const second = await treeState();
  check('empty space folder with notes at the root still shows them', second.tree.includes('Old note'), JSON.stringify(second));

  /* Shape 3 — the healthy case must not regress. */
  await browser.evaluate(async () => {
    await PH.storage.writeFile('Poly Notes/Main/Inside note.md', '# Inside\n\nnested');
    PH.state.spaceLayout = 'nested';
    PH.state.spaces = [{ id: 'space_default', name: 'Main', folder: 'Poly Notes/Main' }];
    PH.store.saveNow();
  });
  await openNotes();
  const third = await treeState();
  check('nested note still opens normally', third.tree.includes('Inside note'), JSON.stringify(third));
  check('healthy vault stays on the nested layout', third.layout === 'nested' && third.space === 'Poly Notes/Main', JSON.stringify(third));
  report('page errors', JSON.stringify(browser.logs.slice(0, 10)));
} catch (error) {
  report('FAIL', 'harness: ' + (error && error.stack ? error.stack.split('\n')[0] : error));
  failed += 1;
} finally {
  await browser.close();
  server.close();
  report('done', failed ? failed + ' check(s) failed' : 'all checks passed');
  process.exit(failed ? 1 : 0);
}
