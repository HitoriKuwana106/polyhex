/* Verifies the bug-fix and feature pass: challenge states, weeks, the hours
   activity log, challenge states in Analysis, and the shared hour rules.
   Run with: node tools/verify-fix-pass.mjs */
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

const { server, port } = await startServer(root, 0);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message).split('\n')[0]));
page.on('console', (msg) => {
  if (msg.type() !== 'error') return;
  /* Offline test run: the fonts are blocked on purpose. */
  if (/Failed to load resource/.test(msg.text())) return;
  errors.push('console: ' + msg.text().slice(0, 160));
});
await page.route('**/*', (r) => {
  const url = r.request().url();
  if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return r.continue();
  return r.abort();
});

console.log('engine: ' + engine);
const checks = [];
function expect(name, actual, wanted) {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted);
  checks.push({ name, actual, wanted, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ' (wanted ' + JSON.stringify(wanted) + ')'}`);
}

await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
await page.fill('#welcome-name', 'Ana');
await page.click('.gender-option[data-gender="female"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

/* Fonts are blocked in this run, so the font wait in a screenshot can hang.
   A screenshot is proof, never a reason for a check to fail. */
async function shot(name) {
  try {
    await page.screenshot({ path: path.join(artifacts, name), timeout: 8000 });
  } catch (error) {
    console.log('NOTE  screenshot skipped: ' + name);
  }
}

async function reload() {
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
}
async function openRoutinePanel() {
  const closed = await page.evaluate(() => {
    const panel = document.querySelector('.routine-panel');
    return !!panel && !panel.open;
  });
  if (closed) await page.click('.routine-panel summary');
  await page.waitForSelector('.routine-foot', { state: 'visible', timeout: 20000 });
}
async function go(route) {
  await page.evaluate((r) => PH.go(r), route);
  await page.waitForTimeout(400);
}

/* ----------------------------- seed data ---------------------------------- */
const today = await page.evaluate(() => PH.util.todayKey());
const tomorrow = await page.evaluate(() => PH.util.addDays(PH.util.todayKey(), 1));
const yesterday = await page.evaluate(() => PH.util.addDays(PH.util.todayKey(), -1));

await page.evaluate(({ today, tomorrow }) => {
  const U = PH.util;
  PH.state.categories.push({ id: 'cat_mind', name: 'Reading', section: 'mind', color: '#5b8def' });
  PH.state.categories.push({ id: 'cat_body', name: 'Gym', section: 'body', color: '#e8934a' });
  PH.state.routines.push({ id: 'r_read', name: 'Read 10 pages', section: 'mind', categoryId: 'cat_mind', days: [0, 1, 2, 3, 4, 5, 6], hours: 0.5, createdAt: new Date().toISOString() });
  PH.state.routines.push({ id: 'r_walk', name: 'Evening walk', section: 'body', categoryId: 'cat_body', days: [0, 1, 2, 3, 4, 5, 6], hours: 0.4, createdAt: new Date().toISOString() });

  /* A challenge that has not started yet. */
  PH.state.challenges.push({
    id: 'ch_scheduled', title: 'Scheduled build', description: '', type: 'habit', term: 'long',
    weeks: 2, durationDays: 14, splitWeeks: false,
    start: new Date(tomorrow + 'T08:00:00').toISOString(),
    end: new Date(U.addDays(tomorrow, 13) + 'T23:59:00').toISOString(),
    categoryId: null, section: 'mind', coverId: null, status: 'scheduled', createdAt: new Date().toISOString(),
    weekPlans: { 1: [{ id: 'h_sched', name: 'Sketch', hours: 1, categoryId: 'cat_mind', section: 'mind' }] },
    checks: { },
  });

  /* A split challenge with two different weeks. */
  PH.state.challenges.push({
    id: 'ch_split', title: 'Split build', description: '', type: 'habit', term: 'long',
    weeks: 2, durationDays: 14, splitWeeks: true,
    start: new Date(U.addDays(today, -1) + 'T08:00:00').toISOString(),
    end: new Date(U.addDays(today, 12) + 'T23:59:00').toISOString(),
    categoryId: null, section: 'mind', coverId: null, status: 'active', createdAt: new Date().toISOString(),
    weekPlans: {
      1: [{ id: 'h_w1', name: 'Week one habit', hours: 1, categoryId: 'cat_mind', section: 'mind' }],
      2: [{ id: 'h_w2', name: 'Week two habit', hours: 2, categoryId: 'cat_mind', section: 'mind' }],
    },
    checks: {},
  });

  /* A bucket list challenge with hours on one item. */
  PH.state.challenges.push({
    id: 'ch_bucket', title: 'Bucket build', description: '', type: 'bucket', term: 'long',
    weeks: 1, durationDays: 7, splitWeeks: false,
    start: new Date(U.addDays(today, -2) + 'T08:00:00').toISOString(),
    end: new Date(U.addDays(today, 4) + 'T23:59:00').toISOString(),
    categoryId: null, section: 'body', coverId: null, status: 'active', createdAt: new Date().toISOString(),
    weekPlans: {}, checks: {}, progress: [], skills: [],
    bucket: [
      { id: 'b1', text: 'Run 10k', doneAt: null, categoryId: 'cat_body', hoursLog: [{ id: 'bh1', hours: 1.5, date: today }] },
      { id: 'b2', text: 'Swim 1k', doneAt: null, categoryId: 'cat_body', hoursLog: [] },
      { id: 'b3', text: 'Climb a wall', doneAt: null, categoryId: 'cat_body', hoursLog: [] },
    ],
  });

  /* A progress checklist whose task already reached 100%. */
  PH.state.challenges.push({
    id: 'ch_progress', title: 'Progress build', description: '', type: 'progress', term: 'long',
    weeks: 1, durationDays: 7, splitWeeks: false,
    start: new Date(U.addDays(today, -2) + 'T08:00:00').toISOString(),
    end: new Date(U.addDays(today, 4) + 'T23:59:00').toISOString(),
    categoryId: null, section: 'mind', coverId: null, status: 'active', createdAt: new Date().toISOString(),
    weekPlans: {}, checks: {}, bucket: [], skills: [],
    progress: [{
      id: 'p1', name: 'Write the draft', categoryId: 'cat_mind', color: '#5b8def',
      timeHours: 2, value: 100, history: [{ at: new Date().toISOString(), value: 100 }],
    }],
  });

  /* A skill with a tiny goal and an old heartbeat. */
  PH.state.challenges.push({
    id: 'ch_skill', title: 'Skill build', description: '', type: 'skill', term: 'long',
    weeks: 1, durationDays: 7, splitWeeks: false,
    start: new Date(U.addDays(today, -2) + 'T08:00:00').toISOString(),
    end: new Date(U.addDays(today, 4) + 'T23:59:00').toISOString(),
    categoryId: null, section: 'mind', coverId: null, status: 'active', createdAt: new Date().toISOString(),
    weekPlans: {}, checks: {}, bucket: [], progress: [],
    skills: [{
      id: 'sk1', name: 'Piano', categoryId: 'cat_mind', color: '#4ec97f', maxHours: 0.5,
      sessions: [], adjustments: [],
      runningStart: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
      heartbeatAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    }],
  });

  PH.store.commit();
}, { today, tomorrow });

await reload();

/* ------------------------- 1. routine panel collapsed ---------------------- */
await go('challenges');
const panel = await page.evaluate(() => {
  const details = document.querySelector('.routine-panel');
  return { open: details.open, summary: details.querySelector('summary').textContent.replace(/\s+/g, ' ').trim() };
});
expect('Today’s routine starts collapsed', panel.open, false);
expect('the collapsed header shows a done count', /0\/2 done/.test(panel.summary), true);
await shot('fix-routine-collapsed.png');
await openRoutinePanel();
expect('the routine opens when asked', await page.evaluate(() => document.querySelector('.routine-panel').open), true);

/* ----------------- 2. a scheduled challenge does not lock routines --------- */
const lock = await page.evaluate((tomorrow) => {
  /* Only the scheduled challenge is in play for this check. */
  PH.state.challenges.forEach((c) => { c.status = 'scheduled'; });
  PH.store.commit();
  PH.refresh();
  const ch = PH.state.challenges.find((c) => c.id === 'ch_scheduled');
  return {
    tickButtons: document.querySelectorAll('[data-routine-tick]').length,
    lockNote: !!document.querySelector('.routine-disabled'),
    status: ch.status,
    start: PH.util.dateKey(new Date(ch.start)) === tomorrow,
    caption: PH.pages.challenges.caption(ch),
  };
}, tomorrow);
expect('routine ticks stay open while the challenge is only scheduled', lock.tickButtons > 0, true);
expect('no routine lock note before a challenge starts', lock.lockNote, false);
expect('a scheduled challenge keeps its scheduled status', lock.status, 'scheduled');
expect('its caption shows no week', /week/i.test(lock.caption), false);

/* -------------------------- 3. edit only before start --------------------- */
await page.click('[data-edit-challenge="ch_scheduled"]');
await page.waitForTimeout(500);
const editableForm = await page.evaluate(() => ({
  form: !!document.querySelector('#ch-title'),
  split: !!document.querySelector('#ch-split'),
  locked: /plan is locked/i.test(document.querySelector('#modal-layer').textContent),
}));
expect('a scheduled challenge is editable', editableForm.form, true);
expect('the edit form offers the week toggle', editableForm.split, true);
expect('nothing is locked before the start', editableForm.locked, false);
await page.click('#modal-layer .modal-close');
/* Put the running challenges back. */
await page.evaluate(() => {
  PH.state.challenges.forEach((c) => { if (c.id !== 'ch_scheduled') c.status = 'active'; });
  PH.store.commit();
});

/* --------------------------- 4. pause keeps it visible -------------------- */
await page.evaluate(() => {
  const ch = PH.state.challenges.find((c) => c.id === 'ch_split');
  ch.status = 'paused';
  PH.store.commit();
  PH.refresh();
});
await page.waitForTimeout(500);
const paused = await page.evaluate(() => {
  const cards = Array.from(document.querySelectorAll('.challenge-card'));
  const card = cards.find((c) => /Split build/.test(c.textContent));
  return {
    visible: !!card,
    badge: card ? /Paused/.test(card.textContent) : false,
    resume: card ? !!card.querySelector('[data-resume-challenge]') : false,
  };
});
expect('a paused challenge stays on the page', paused.visible, true);
expect('it carries a Paused badge', paused.badge, true);
expect('it offers Resume', paused.resume, true);
await page.click('[data-resume-challenge="ch_split"]');
await page.waitForTimeout(500);
expect('Resume puts it back to active', await page.evaluate(() => PH.state.challenges.find((c) => c.id === 'ch_split').status), 'active');

/* ------------------- 5. a running challenge stays editable ---------------- */
async function challengeCardState() {
  return page.evaluate(() => {
    const card = Array.from(document.querySelectorAll('.challenge-card')).find((c) => /Split build/.test(c.textContent));
    if (!card) return { found: false };
    const buttons = Array.from(card.querySelectorAll('.challenge-actions button'));
    return {
      found: true,
      count: buttons.length,
      labels: buttons.map((b) => b.getAttribute('aria-label') || b.textContent.trim()),
      icons: buttons.map((b) => b.querySelector('.ico') ? 'icon' : 'text'),
      lock: /Locked/.test(card.textContent) || buttons.some((b) => /locked/i.test(b.getAttribute('aria-label') || '')),
      edit: !!card.querySelector('[data-edit-challenge="ch_split"]'),
    };
  });
}
await go('challenges');
await page.waitForTimeout(600);
const cardNow = await challengeCardState();
expect('a running card offers exactly two buttons', cardNow.count, 2);
expect('the card keeps its edit button', cardNow.edit, true);
expect('no lock button is left on the card', cardNow.lock, false);
expect('the second button opens the challenge page', /Open/.test(cardNow.labels[1] || ''), true);

await page.click('[data-edit-challenge="ch_split"]');
await page.waitForTimeout(600);
const activeEditor = await page.evaluate(() => ({
  text: document.querySelector('#modal-layer').textContent,
  form: !!document.querySelector('#ch-title'),
  pause: !!document.querySelector('#ch-pause'),
  save: !!document.querySelector('#modal-layer [data-action="1"]'),
}));
expect('a running challenge says edit, never locked', /Challenge locked/.test(activeEditor.text), false);
expect('its plan fields are open', activeEditor.form, true);
expect('saving stays possible', activeEditor.save, true);
expect('pausing is still possible', activeEditor.pause, true);
await page.click('#modal-layer .modal-close');
await page.waitForTimeout(300);
await page.click('#modal-layer button:has-text("Discard")').catch(() => {});
await page.waitForTimeout(300);

/* --------------------------- 6. weeks per challenge ----------------------- */
await go('challenge/ch_split');
await page.waitForTimeout(600);
const weekOne = await page.locator('.habit-table').innerText().catch(() => '');
expect('week 1 shows its own habit', /Week one habit/.test(weekOne), true);
expect('week 1 hides week 2', /Week two habit/.test(weekOne), false);
await page.selectOption('[data-week-select]', '2');
await page.waitForTimeout(600);
const weekTwo = await page.locator('.habit-table').innerText().catch(() => '');
expect('week 2 shows its own habit', /Week two habit/.test(weekTwo), true);
expect('week 2 hides week 1', /Week one habit/.test(weekTwo), false);

/* The toggle off hides every week label. */
await page.evaluate(() => {
  const ch = PH.state.challenges.find((c) => c.id === 'ch_split');
  ch.splitWeeks = false;
  PH.store.commit();
  PH.refresh();
});
await page.waitForTimeout(700);
const unsplit = await page.evaluate(() => ({
  select: !!document.querySelector('[data-week-select]'),
  text: document.querySelector('#view').textContent,
}));
expect('one task list has no week selector', unsplit.select, false);
expect('one task list shows no week label', /Week \d+ of/.test(unsplit.text), false);
expect('one task list shows the date range', /\d+ days left/.test(unsplit.text), true);

/* ------------------------------ 7. bucket drag ---------------------------- */
await go('challenge/ch_bucket');
await page.waitForTimeout(600);
const orderBefore = await page.evaluate(() => Array.from(document.querySelectorAll('[data-bucket-row]')).map((r) => r.dataset.bucketRow));
await page.evaluate(() => {
  const handles = document.querySelectorAll('[data-drag-handle]');
  const row = handles[2].closest('[data-bucket-row]');
  const box = row.getBoundingClientRect();
  const target = document.querySelector('[data-bucket-row="b1"]').getBoundingClientRect();
  handles[2].dispatchEvent(new PointerEvent('pointerdown', { pointerId: 3, clientX: box.left + 8, clientY: box.top + 8, bubbles: true }));
  document.dispatchEvent(new PointerEvent('pointermove', { pointerId: 3, clientX: target.left + 20, clientY: target.top + 2, bubbles: true }));
  document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 3, clientX: target.left + 20, clientY: target.top + 2, bubbles: true }));
});
await page.waitForTimeout(800);
const orderAfter = await page.evaluate(() => ({
  rows: Array.from(document.querySelectorAll('[data-bucket-row]')).map((r) => r.dataset.bucketRow),
  saved: (PH.state.challenges.find((c) => c.id === 'ch_bucket').bucket || []).map((i) => i.id),
}));
expect('dragging a bucket item changes its place', orderAfter.rows[0] !== orderBefore[0], true);
expect('the new order is saved', JSON.stringify(orderAfter.saved), JSON.stringify(orderAfter.rows));

/* --------------------------- 8. bucket hours go to the hobby -------------- */
const bucketHours = await page.evaluate(() => {
  const entry = PH.hours.entries().find((e) => e.sourceType === 'bucket');
  const total = PH.scoring.categoryTime('cat_body');
  const hobbies = PH.store.allHobbies().map((h) => h.name.toLowerCase());
  return { entry: entry ? { hours: entry.hours, hobby: entry.hobby, name: entry.sourceName } : null, total, habits: hobbies };
});
expect('bucket hours reach the activity log', bucketHours.entry && bucketHours.entry.hours, 1.5);
expect('they are labelled with the item', bucketHours.entry && bucketHours.entry.name, 'Run 10k');
expect('they belong to the hobby', bucketHours.entry && bucketHours.entry.hobby, 'Gym');
expect('bucket hours count in the hobby total', bucketHours.total >= 1.5 * 3600, true);
expect('a bucket item never becomes a habit', bucketHours.habits.indexOf('run 10k'), -1);

/* ---------------------- 9. progress time at 100%, once -------------------- */
const progressEntry = await page.evaluate(() => {
  const rows = PH.hours.entries().filter((e) => e.sourceType === 'progress');
  return rows.map((e) => ({ hours: e.hours, name: e.sourceName, date: e.date }));
});
expect('a finished progress task logs its time', progressEntry.length, 1);
expect('the time is the set time', progressEntry[0] && progressEntry[0].hours, 2);
await page.evaluate(() => {
  const item = PH.state.challenges.find((c) => c.id === 'ch_progress').progress[0];
  item.value = 50;
  item.history.push({ at: new Date().toISOString(), value: 50 });
  PH.store.commit();
});
const progressGone = await page.evaluate(() => PH.hours.entries().filter((e) => e.sourceType === 'progress').length);
expect('dropping below 100% removes the entry', progressGone, 0);

/* ----------------------- 10. skill goal and stale timer ------------------- */
const skill = await page.evaluate(() => {
  const s = PH.state.challenges.find((c) => c.id === 'ch_skill').skills[0];
  return { running: !!s.runningStart, sessions: (s.sessions || []).length, seconds: (s.sessions || []).reduce((sum, x) => sum + x.seconds, 0) };
});
expect('a stale timer is stopped on launch', skill.running, false);
expect('its time stops at the last heartbeat', skill.seconds > 0 && skill.seconds < 3 * 3600, true);
expect('the saved time never exceeds the hour goal', skill.seconds <= 0.5 * 3600, true);

/* ------------------------ 11. activity log from the total ----------------- */
await page.evaluate(() => { PH.state.analysis = PH.state.analysis || {}; PH.state.analysis.tab = 'body'; PH.state.analysis.view = '2d'; PH.store.commit(); });
await go('analysis');
await page.waitForSelector('[data-card="categories"]', { timeout: 60000 });
await page.waitForTimeout(500);
await page.click('[data-hours-log]');
await page.waitForSelector('#hours-log', { timeout: 20000 });
await page.waitForTimeout(400);
const logText = await page.locator('#hours-log').innerText();
expect('the log lists the bucket item', /Run 10k/.test(logText), true);
expect('the log names the source type', /Bucket list/.test(logText), true);
await shot('fix-activity-log.png');
await page.selectOption('#hl-source', 'bucket');
await page.waitForTimeout(400);
const filtered = await page.locator('#hours-log').innerText();
expect('the source filter keeps bucket rows', /Run 10k/.test(filtered), true);
expect('the source filter drops routine rows', /Read 10 pages/.test(filtered), false);
await page.click('#modal-layer .modal-close');
await page.waitForTimeout(350);
expect('closing the log never asks to discard', await page.evaluate(() => !/Discard changes/.test(document.getElementById('modal-layer').textContent)), true);

/* --------------------- 11b. the log total matches the hobby total --------- */
const totals = await page.evaluate(() => {
  const rows = PH.hours.entries();
  const allTime = rows.reduce((sum, e) => sum + e.hours * 3600, 0);
  const hobbyTotal = PH.state.categories.reduce((sum, c) => sum + PH.scoring.categoryTime(c.id), 0);
  return { allTime: Math.round(allTime), hobbyTotal: Math.round(hobbyTotal), diff: Math.abs(allTime - hobbyTotal) };
});
expect('the log all-time total equals the hobby total', totals.diff <= 2, true);

const bucketRow = await page.evaluate(() => {
  PH.go('challenge/ch_bucket');
  return new Promise((resolve) => setTimeout(() => resolve({
    arrows: document.querySelectorAll('[data-bucket-move]').length,
    note: !!document.querySelector('.bucket-note'),
    hours: !!document.querySelector('.bucket-item .bhours'),
  }), 500));
});
expect('the bucket row has no arrow buttons', bucketRow.arrows, 0);
expect('the bucket hint is its own small note', bucketRow.note, true);
expect('an item shows its hours in the larger style', bucketRow.hours, true);

/* --------------------- 12. Analysis survives every type ------------------- */
for (const [id, type] of [['ch_bucket', 'bucket'], ['ch_skill', 'skill'], ['ch_progress', 'progress']]) {
  await go('challenge/' + id);
  await page.waitForTimeout(500);
  const drawn = await page.evaluate(() => ({
    tracker: !!document.querySelector('.card'),
    blank: document.getElementById('view').textContent.trim().length < 40,
  }));
  expect('the ' + type + ' page draws its tracker', drawn.tracker && !drawn.blank, true);
}
await go('analysis');
await page.waitForSelector('[data-card="categories"]', { timeout: 60000 });
expect('Analysis is not blank', await page.evaluate(() => document.getElementById('view').textContent.trim().length > 200), true);

/* --------------------------- 13. streak notice once ----------------------- */
await page.evaluate(() => {
  PH.state.journals = [];
  PH.state.streak.notice = { brokenOn: PH.util.addDays(PH.util.todayKey(), -1), prior: 5, deadline: null, tasks: [], done: [], dismissed: false };
  PH.state.streak.noticesSeen = [];
  PH.store.saveNow();
  PH.store.commit();
});
await go('home');
await page.waitForTimeout(700);
expect('the break notice is on the home page', await page.evaluate(() => /streak broke/i.test(document.body.textContent)), true);
await page.evaluate(() => PH.ui.closeAllModals());
await page.waitForTimeout(300);
await page.click('[data-act="streak-dismiss"]');
await page.waitForTimeout(300);
await page.click('#modal-layer button:has-text("Let it go")');
await page.waitForTimeout(600);
expect('the notice is gone after letting it go', await page.evaluate(() => !document.querySelector('[data-act="streak-dismiss"]')), true);
await reload();
await go('home');
expect('the notice stays gone after a reload', await page.evaluate(() => !document.querySelector('[data-act="streak-dismiss"]')), true);
const seen = await page.evaluate(() => {
  PH.scoring.refreshStreakNotice();
  return { notice: PH.state.streak.notice, seen: PH.state.streak.noticesSeen.length };
});
expect('the break date is remembered', seen.seen >= 1, true);

/* A day can become active after a notice was written. The notice must go then. */
const staleNotice = await page.evaluate((today) => {
  PH.state.journals = [{ date: today, title: 'Today', moods: [], body: '' }];
  PH.state.streak.notice = { brokenOn: today, prior: 12, deadline: null, tasks: [], done: [], dismissed: false };
  PH.store.commit();
  PH.scoring.refreshStreakNotice();
  const after = PH.state.streak.notice;
  PH.state.journals = [];
  PH.store.commit();
  return { cleared: !after };
}, today);
expect('a notice clears when its day is active again', staleNotice.cleared, true);

/* ---------------------------- 14. journals and the streak ----------------- */
const journalStreak = await page.evaluate((yesterday) => {
  PH.state.challenges = [];
  PH.state.categories = [];
  PH.state.routines = [];
  PH.state.routineDone = {};
  PH.state.activity = {};
  PH.state.journals = [
    { date: yesterday, title: 'Yesterday', moods: [], body: '' },
    { date: PH.util.todayKey(), title: 'Today', moods: [], body: '' },
  ];
  PH.store.commit();
  const withJournal = { today: PH.scoring.dayStats(PH.util.todayKey()).journaled, streak: PH.scoring.currentStreak() };
  PH.state.journals = PH.state.journals.filter((j) => j.date !== PH.util.todayKey());
  PH.store.commit();
  const without = { today: PH.scoring.dayStats(PH.util.todayKey()).journaled, streak: PH.scoring.currentStreak() };
  PH.state.journals = [];
  PH.store.commit();
  const none = { journaled: PH.scoring.dayStats(yesterday).journaled, streak: PH.scoring.currentStreak() };
  return { withJournal, without, none };
}, yesterday);
expect('a journal entry counts for its day', journalStreak.withJournal.today, true);
expect('it keeps the streak alive', journalStreak.withJournal.streak, 2);
expect('deleting it drops that day from the streak', journalStreak.without.streak, 1);

/* A challenge closed early leaves no tasks behind on the calendar. */
const closedEarly = await page.evaluate((today) => {
  PH.state.challenges = [{
    id: 'ch_closed', title: 'Closed early', description: '', type: 'habit', term: 'short',
    weeks: 4, durationDays: 28, splitWeeks: false,
    start: PH.util.addDays(today, -3) + 'T08:00:00',
    end: PH.util.addDays(today, 20) + 'T23:59:00',
    endedAt: PH.util.addDays(today, -1) + 'T12:00:00',
    status: 'completed', weekPlans: { 1: [{ id: 'h_x', name: 'Old task', hours: 1, section: 'mind' }] },
    checks: {},
  }];
  PH.store.commit();
  return {
    ran: PH.scoring.includedChallenges(PH.util.addDays(today, -2)).length,
    afterEnd: PH.scoring.includedChallenges(today).length,
    later: PH.scoring.includedChallenges(PH.util.addDays(today, 3)).length,
  };
}, today);
expect('a closed challenge still covers the days it ran', closedEarly.ran, 1);
expect('nothing is scheduled on the day it closed', closedEarly.afterEnd, 0);
expect('it schedules nothing after it ended', closedEarly.later, 0);
expect('with no journals left the streak is zero', journalStreak.none.streak, 0);

/* -------------------------- 15. 3D exit stays visible --------------------- */
await page.evaluate(() => { PH.state.analysis.view = '3d'; PH.store.commit(); });
await go('analysis');
await page.waitForTimeout(1500);
const three = await page.evaluate(() => {
  const exit = document.querySelector('[data-exit-3d]');
  const panel = document.querySelector('.zone-panel');
  if (!exit) return { exit: false };
  const zExit = Number(getComputedStyle(exit).zIndex) || 0;
  const zPanel = panel ? Number(getComputedStyle(panel).zIndex) || 0 : 0;
  const rect = exit.getBoundingClientRect();
  return { exit: true, text: exit.textContent.trim(), zExit, zPanel, visible: rect.width > 0 && rect.height > 0 };
});
expect('Exit 3D is present in the scene', three.exit && /Exit 3D/.test(three.text), true);
expect('Exit 3D sits above the section panel', three.zExit > three.zPanel, true);
expect('Exit 3D stays inside the viewport', three.visible, true);
await shot('fix-3d.png');
await page.evaluate(() => { PH.state.analysis.view = '2d'; PH.store.commit(); });

/* ------------------------------ 16. phone layout ------------------------- */
await page.setViewportSize({ width: 390, height: 844 });
await reload();
for (const route of ['home', 'challenges', 'analysis', 'calendar']) {
  await go(route);
  await page.waitForTimeout(700);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  expect('[phone] ' + route + ' does not scroll sideways', overflow, false);
}
await shot('fix-phone.png');

expect('no page errors', errors.length, 0);
if (errors.length) console.log(errors.slice(0, 6));

await browser.close();
server.close();
const failed = checks.filter((c) => !c.ok);
console.log(failed.length ? `\n${failed.length} failed` : '\nall checks passed');
process.exit(failed.length ? 1 : 0);
