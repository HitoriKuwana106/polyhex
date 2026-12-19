// The routine habit picker must look like the challenge habit picker, repeat days
// kept, and a journal that is on disk must never be called "file not in this folder".
//   node tools/verify-routine-journal.mjs
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

// BASE=https://… checks an already-deployed copy instead of spawning the local server.
const port = 4183 + Math.floor(Math.random() * 200);
const server = process.env.BASE ? null : spawn(process.execPath, ['tools/serve.mjs', String(port)], { stdio: 'ignore' });
const base = process.env.BASE || `http://127.0.0.1:${port}`;
if (!process.env.BASE) {
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 100));
    try { const res = await fetch(base + '/'); if (res.ok) break; } catch (e) { /* not up yet */ }
  }
}
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await context.newPage();
const shots = path.join(os.tmpdir(), 'polyhex-shots');
const results = [];
function report(name, detail) {
  results.push({ name, detail });
  console.log(`${name}  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
}

try {
  await page.goto(base + '/');
  await page.waitForFunction(() => !!document.getElementById('welcome'), null, { timeout: 120000 });
  await page.evaluate(async () => {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch (e) { /* no worker */ }
  });
  await page.evaluate(() => { PH.store.createProfile('Check', null, 'male'); });
  await page.goto(base + '/');
  await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
  await page.evaluate(async () => {
    if (!PH.storage.state().ready) { try { await PH.storage.connectPrivate(); } catch (e) { /* reported */ } }
  });

  // ---------------------------------------------------------------- routine ---
  await page.evaluate(() => {
    PH.state.categories = [
      { id: 'cat-mind', name: 'Debate', section: 'mind', color: '#4c8dff', createdAt: new Date().toISOString() },
      { id: 'cat-body', name: 'Gym and calisthenics', section: 'body', color: '#ff8b3d', createdAt: new Date().toISOString() },
      { id: 'cat-soul', name: 'Piano', section: 'soul', color: '#36d399', createdAt: new Date().toISOString() },
    ];
    PH.state.challenges = [{
      id: 'ch-1', title: 'A challenge', type: 'habit', term: 'long', weeks: 4, section: 'mind',
      startDate: '2026-11-01', status: 'active', checks: {}, weekPlans: {
        1: [
          { id: 'h1', name: 'AI debate', hours: 1, categoryId: 'cat-mind', section: 'mind' },
          { id: 'h2', name: 'Read a paper', hours: 0.5, categoryId: 'cat-mind', section: 'mind' },
          { id: 'h3', name: 'Calisthenics/gym', hours: 1, categoryId: 'cat-body', section: 'body' },
          { id: 'h4', name: 'Play piano', hours: 1, categoryId: 'cat-soul', section: 'soul' },
        ],
      },
    }];
    PH.state.routines = [{ id: 'r1', name: 'AI debate', section: 'mind', categoryId: 'cat-mind', days: [1, 3, 5], createdAt: new Date().toISOString() }];
    PH.store.commit();
  });

  await page.evaluate(() => { PH.pages.challenges.openRoutineModal(null); });
  await page.waitForSelector('#rt-picker .hobby-chip', { timeout: 20000 });
  report('picker shape', await page.evaluate(() => {
    const modal = document.querySelector('.modal');
    return {
      hasOldSelect: !!document.querySelector('#rt-habit'),
      hobbyChips: document.querySelectorAll('#rt-picker .hobby-chip').length,
      activeChip: (document.querySelector('#rt-picker .hobby-chip.on') || {}).innerText,
      habitRows: Array.from(document.querySelectorAll('#rt-picker .habit-picker .check-row')).map((r) => r.innerText.replace(/\n/g, ' ')),
      alreadyAdded: Array.from(document.querySelectorAll('#rt-picker .check-row em')).map((e) => e.innerText),
      repeatLabels: Array.from(document.querySelectorAll('#rt-days .check')).map((c) => c.innerText.trim()),
      hint: (modal ? modal.innerText : '').includes('An existing habit keeps its name'),
    };
  }));

  await page.evaluate(() => {
    const chips = Array.from(document.querySelectorAll('#rt-picker [data-pick-hobby]'));
    const mind = chips.find((c) => c.innerText.trim() === 'Debate');
    mind.click();
  });
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#rt-picker [data-pick-habit]')).filter((i) => !i.disabled);
    if (rows.length) { rows[0].checked = true; rows[0].dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.waitForTimeout(150);
  report('after ticking a habit', await page.evaluate(() => ({
    name: document.querySelector('#rt-name').value,
    section: document.querySelector('#rt-section').value,
    category: document.querySelector('#rt-category').value,
    checked: Array.from(document.querySelectorAll('#rt-picker [data-pick-habit]')).filter((i) => i.checked).length,
  })));
  await page.screenshot({ path: path.join(shots, 'routine-picker.png'), fullPage: false });

  await page.evaluate(() => { PH.ui.closeAllModals(); });

  // ---------------------------------------------------------------- journal ---
  const today = await page.evaluate(() => PH.util.todayKey());
  const yesterday = await page.evaluate((key) => PH.util.addDays(key, -1), today);
  await page.evaluate(async ({ today, yesterday }) => {
    await PH.storage.writeFile('Journals/' + today + '.md', '---\ntitle: "Today note"\n---\n\nToday words.\n');
    await PH.storage.writeFile('Poly Notes/Journals/' + yesterday + '.md', '---\ntitle: "Moved entry"\n---\n\nMoved words.\n');
    PH.store.upsertJournal(today, { title: 'Today note', file: 'Elsewhere/Journals/' + today + '.md', missing: true });
    PH.store.upsertJournal(yesterday, { title: 'Moved entry', file: 'Journals/' + yesterday + '.md', missing: true });
  }, { today, yesterday });
  report('cache before sync', await page.evaluate(() => (PH.state.journals || []).map((j) => j.date + ':' + (j.missing ? 'missing' : 'ok') + ':' + (j.file || '-'))));
  report('cache after sync', await page.evaluate(async () => {
    await PH.editor.syncJournalsFromDisk();
    return (PH.state.journals || []).map((j) => j.date + ':' + (j.missing ? 'missing' : 'ok') + ':' + (j.file || '-'));
  }));

  await page.evaluate(() => { location.hash = '#/calendar'; });
  await page.waitForSelector('.cal-views', { timeout: 20000 });
  await page.evaluate((key) => {
    const cal = PH.cal.state();
    cal.view = 'monthly';
    cal.date = key;
    PH.store.commit();
    PH.cal.repaint();
  }, today);
  await page.waitForSelector('.cal-cell[data-day="' + today + '"]', { timeout: 20000 });
  await page.waitForTimeout(1200);
  report('calendar today cell', await page.evaluate((key) => {
    const cell = document.querySelector('.cal-cell[data-day="' + key + '"]');
    return cell ? cell.innerText.replace(/\n/g, ' | ') : 'no cell';
  }, today));

  await page.evaluate((key) => { document.querySelector('.cal-cell[data-day="' + key + '"]').click(); }, today);
  await page.waitForTimeout(800);
  report('day modal journal row', await page.evaluate(() => {
    const row = document.querySelector('[data-journal-state]');
    return row ? row.innerText.replace(/\n/g, ' ').trim() : 'no row';
  }));
  await page.screenshot({ path: path.join(shots, 'day-modal.png'), fullPage: false });

  const opened = await page.evaluate(async (key) => {
    PH.ui.closeAllModals();
    const modal = await PH.editor.openJournal(key);
    await new Promise((r) => setTimeout(r, 900));
    const body = document.querySelector('#journal-editor .journal-body');
    const out = {
      opened: !!modal,
      body: body ? body.textContent.trim() : '',
      missingToast: Array.from(document.querySelectorAll('.toast')).map((t) => t.innerText).join(' | '),
    };
    if (modal) modal.close();
    return out;
  }, today);
  report('journal opens', opened);
  console.log('screenshots: ' + shots);
} catch (error) {
  report('FAILED', String(error && error.message || error));
} finally {
  await browser.close();
  if (server) server.kill();
}
